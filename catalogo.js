/*
 * PartVault Studio — la vetrina online (v11.0.0)
 *
 * Pagina a sé, in sola lettura: non carica niente dell'app. Quello che si vede sta in vetrina.js, uguale alla
 * Vista Cliente; qui ci sono il collegamento allo script Google, le immagini e l'invio delle richieste.
 *
 * Il collegamento arriva, in ordine: dal link (#k= corto, #c= di prima), da catalogo_config.js, dall'ultima visita.
 * ?v=CODICE è il link personale di un cliente, ?p=P-XXXXXXXX apre un pezzo.
 */
(() => {
  'use strict';

  const CFG_KEY = 'pv_public_catalog_cfg_v1';
  const THEME_KEY = 'pv_public_catalog_theme_v1';
  const st = { cfg: null, dati: null, link: null, vetrina: null, photoUrlCache: new Map(), photoInFlight: new Map() };

  // ---------- Tema ----------
  const scuro = () => document.documentElement.getAttribute('data-theme') === 'dark';
  function tema(si) { document.documentElement.setAttribute('data-theme', si ? 'dark' : 'light'); }
  function temaIniziale() {
    let pref = '';
    try { pref = localStorage.getItem(THEME_KEY) || ''; } catch { /* memoria non disponibile */ }
    tema(pref ? pref === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  }

  // ---------- Collegamento ----------
  function parametro(nome) {
    const h = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    return new URLSearchParams(location.search).get(nome) || h.get(nome) || '';
  }
  function ricorda(cfg) { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch { /* vale solo per ora */ } return cfg; }
  function collegamento() {
    // #k=<id del deployment>.<permesso della vetrina>
    const k = /^([A-Za-z0-9_-]{20,200})\.([A-Za-z0-9_-]{4,120})$/.exec(parametro('k'));
    if (k) return ricorda({ bridgeUrl: `https://script.google.com/macros/s/${k[1]}/exec`, folderId: '', publicToken: k[2] });
    // #c=<base64url JSON {b, f, t}>: i link mandati prima della 11
    const c = parametro('c');
    if (c) {
      try {
        const bin = atob(c.replace(/-/g, '+').replace(/_/g, '/'));
        const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (x) => x.charCodeAt(0))));
        if (o && o.b && o.f && o.t && /^https:\/\/script\.google\.com\//.test(o.b)) return ricorda({ bridgeUrl: String(o.b).trim(), folderId: String(o.f).trim(), publicToken: String(o.t).trim() });
      } catch { /* link rovinato */ }
    }
    const g = window.CATALOGO_CONFIG;
    if (g && g.enabled && g.bridgeUrl && g.publicToken) return { bridgeUrl: String(g.bridgeUrl).trim(), folderId: String(g.folderId || '').trim(), publicToken: String(g.publicToken).trim(), companyName: String(g.companyName || '').trim() };
    try {
      const s = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
      if (s && s.bridgeUrl && s.publicToken) return s;
    } catch { /* memoria non disponibile */ }
    return null;
  }

  // ---------- Chiamate Read-Only al Bridge ----------
  async function callPublicBridge(payload) {
    if (!st.cfg) throw new Error('Catalogo non ancora collegato.');
    const res = await fetch(st.cfg.bridgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({
        folderId: st.cfg.folderId,
        publicToken: st.cfg.publicToken
      }, payload))
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) throw new Error(`Errore di rete (${res.status}).`);
    let data = null;
    try { data = JSON.parse(text.trim()); } catch { throw new Error('Risposta non valida dal server catalogo.'); }
    if (!data || !data.ok) throw new Error((data && data.error) || 'Catalogo non disponibile.');
    return data;
  }

  function base64ToBlob(b64, mime) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime || 'image/jpeg' });
  }

  function getLocalCatalogCacheKey() {
    if (!st.cfg) return '';
    return 'pv_pub_cat_v3_' + String(st.cfg.folderId || st.cfg.publicToken || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  }

  function readLocalCatalogCache() {
    try {
      const k = getLocalCatalogCacheKey();
      if (!k) return null;
      const raw = localStorage.getItem(k);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (obj && Array.isArray(obj.items)) return obj;
    } catch { /* ignore */ }
    return null;
  }

  function writeLocalCatalogCache(data) {
    try {
      const k = getLocalCatalogCacheKey();
      if (!k || !data) return;
      const toSave = {
        updatedAt: data.updatedAt || '',
        companyName: data.companyName || '',
        customLogo: data.customLogo || '',
        whatsappNumber: data.whatsappNumber || '',
        catalogSubtitle: data.catalogSubtitle || '',
        vetrina: data.vetrina || null,
        richieste: !!data.richieste,
        items: Array.isArray(data.items) ? data.items : []
      };
      try {
        localStorage.setItem(k, JSON.stringify(toSave));
      } catch {
        // Retry without customLogo if localStorage quota is tight
        toSave.customLogo = '';
        localStorage.setItem(k, JSON.stringify(toSave));
      }
    } catch { /* ignore */ }
  }

  async function readCachedPhotoBlobUrl(fileId) {
    if (!fileId) return '';
    if (st.photoUrlCache.has(fileId)) return st.photoUrlCache.get(fileId);
    if ('caches' in window) {
      try {
        const c = await caches.open('pv-pub-photos-v1');
        const hit = await c.match(`https://pv-pub-photo.local/${encodeURIComponent(fileId)}`);
        if (hit) {
          const b = await hit.blob();
          const u = URL.createObjectURL(b);
          st.photoUrlCache.set(fileId, u);
          return u;
        }
      } catch { /* ignore */ }
    }
    return '';
  }

  async function storePhotoBlobInCache(fileId, blob) {
    if (!fileId || !blob) return '';
    if ('caches' in window) {
      try {
        const c = await caches.open('pv-pub-photos-v1');
        await c.put(`https://pv-pub-photo.local/${encodeURIComponent(fileId)}`, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } }));
      } catch { /* ignore */ }
    }
    const url = URL.createObjectURL(blob);
    st.photoUrlCache.set(fileId, url);
    return url;
  }

  let _batchSupported = true;
  async function fetchPublicPhotosBatch(fileIds) {
    const out = {};
    if (!fileIds || !fileIds.length) return out;
    if (_batchSupported) {
      try {
        const res = await callPublicBridge({ action: 'downloadPublicPhotosBatch', fileIds });
        const map = (res && res.photos && typeof res.photos === 'object') ? res.photos : {};
        for (const [fid, info] of Object.entries(map)) {
          if (info && info.base64) {
            const blob = base64ToBlob(info.base64, info.mime || 'image/jpeg');
            out[fid] = await storePhotoBlobInCache(fid, blob);
          }
        }
        return out;
      } catch (err) {
        if (/non riconosciuta/i.test(String(err && err.message || ''))) {
          _batchSupported = false;
        }
      }
    }
    // Fallback to single calls if older Bridge
    for (const fid of fileIds) {
      const u = await fetchPublicPhotoUrl(fid);
      if (u) out[fid] = u;
    }
    return out;
  }

  async function fetchPublicPhotoUrl(fileId) {
    if (!fileId) return '';
    if (st.photoUrlCache.has(fileId)) return st.photoUrlCache.get(fileId);
    if (st.photoInFlight.has(fileId)) return st.photoInFlight.get(fileId);

    const p = (async () => {
      // Check Cache API first for instant repeat loads
      const cacheKey = `https://pv-pub-photo.local/${encodeURIComponent(fileId)}`;
      if ('caches' in window) {
        try {
          const c = await caches.open('pv-pub-photos-v1');
          const hit = await c.match(cacheKey);
          if (hit) {
            const b = await hit.blob();
            const u = URL.createObjectURL(b);
            st.photoUrlCache.set(fileId, u);
            return u;
          }
        } catch { /* ignore */ }
      }
      const res = await callPublicBridge({ action: 'downloadPublicPhoto', fileId });
      if (!res || !res.base64) return '';
      const blob = base64ToBlob(res.base64, res.mime || 'image/jpeg');
      if ('caches' in window) {
        try {
          const c = await caches.open('pv-pub-photos-v1');
          await c.put(cacheKey, new Response(blob, { headers: { 'Content-Type': blob.type } }));
        } catch { /* ignore */ }
      }
      const url = URL.createObjectURL(blob);
      st.photoUrlCache.set(fileId, url);
      return url;
    })().catch(() => '').finally(() => {
      st.photoInFlight.delete(fileId);
    });

    st.photoInFlight.set(fileId, p);
    return p;
  }

  // ---------- Quello che la vetrina chiede ----------
  const cercato = (id) => ((st.dati && st.dati.items) || []).find((x) => x.pubId === id);
  const ordinate = (it) => (it.photos || []).slice().sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));

  // Le immagini della griglia si chiedono a gruppi: una chiamata allo script ne porta fino a 6
  let coda = [];
  let attesa = 0;
  function inGruppo(fileId) {
    return new Promise((ok) => { coda.push({ fileId, ok }); clearTimeout(attesa); attesa = setTimeout(svuota, 40); });
  }
  async function svuota() {
    const tutte = coda;
    coda = [];
    const restano = [];
    await Promise.all(tutte.map(async (x) => { const u = await readCachedPhotoBlobUrl(x.fileId); if (u) x.ok(u); else restano.push(x); }));
    const gruppi = [];
    for (let i = 0; i < restano.length; i += 6) gruppi.push(restano.slice(i, i + 6));
    const lavora = async () => {
      while (gruppi.length) {
        const g = gruppi.shift();
        const m = await fetchPublicPhotosBatch([...new Set(g.map((x) => x.fileId))]).catch(() => ({}));
        for (const x of g) x.ok(m[x.fileId] || await fetchPublicPhotoUrl(x.fileId));
      }
    };
    await Promise.all([lavora(), lavora()]);
  }

  const fonte = {
    inApp: false,
    azienda: () => {
      const d = st.dati || {};
      const v = d.vetrina || {};
      return { nome: d.companyName || (st.cfg && st.cfg.companyName) || 'Ricambi su misura', logo: d.customLogo || 'icons/icon-192.png', sottotitolo: d.catalogSubtitle || '', chi: v.chi || '', citta: v.citta || '', telefono: v.telefono || '', email: v.email || '', titolare: v.titolare || '', privacy: v.privacy || '', mesi: Number(v.mesi) || 0, avvisi: !!v.avvisi, whatsapp: String(d.whatsappNumber || '').replace(/[^0-9]/g, '') };
    },
    pezzi: () => ((st.dati && st.dati.items) || []).map((it) => ({
      id: it.pubId, name: it.name, brand: it.brand, model: it.model, compat: it.compat, misure: it.dimensions, prezzo: it.price, pronto: !!it.availableNow,
      descrizione: it.description, foto: (it.photos || []).length, giro: it.giro ? { box: it.giro.box } : null
    })),
    immagine: async (id) => { const it = cercato(id); return it && it.giro ? inGruppo(it.giro.foto) : ''; },
    giro: async (id) => { const it = cercato(id); return it && it.giro && it.giro.giro ? fetchPublicPhotoUrl(it.giro.giro) : ''; },
    foto: async (id, n) => { const it = cercato(id); const f = it && ordinate(it)[n]; return f ? (n ? fetchPublicPhotoUrl(f.fileId) : inGruppo(f.fileId)) : ''; },
    link: () => st.link,
    tema: () => { tema(!scuro()); try { localStorage.setItem(THEME_KEY, scuro() ? 'dark' : 'light'); } catch { /* vale per questa visita */ } },
    async invia(r) {
      if (!st.dati || !st.dati.richieste) {
        // Script non ancora aggiornato: la richiesta parte da WhatsApp come prima
        if (!fonte.azienda().whatsapp) throw new Error('Le richieste non sono ancora attive: contattaci direttamente.');
        const testo = [`Ciao ${fonte.azienda().nome}, sono ${r.nome} (${r.contatto}).`, ...r.pezzi.map((p) => `${p.qta} × ${p.nome}`), r.nota, r.macchina, r.misure].filter(Boolean).join('\n');
        window.open(`https://wa.me/${fonte.azienda().whatsapp}?text=${encodeURIComponent(testo)}`, '_blank', 'noopener');
        return { codice: 'WhatsApp' };
      }
      const { sito, ...richiesta } = r;
      if (st.link) richiesta.link = st.link.codice || '';
      return callPublicBridge({ action: 'sendPublicRequest', sito, richiesta });
    },
    async condividi(id) {
      const it = cercato(id);
      const u = new URL(location.href);
      u.search = '';
      u.searchParams.set('p', id);
      if (navigator.share) { try { await navigator.share({ title: it.name, url: u.toString() }); return; } catch (err) { if (err && err.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(u.toString()); st.vetrina.dillo('Link copiato'); } catch { st.vetrina.dillo('Copia il link dalla barra degli indirizzi'); }
    }
  };

  // ---------- Avvio ----------
  async function carica() {
    st.cfg = collegamento();
    if (!st.cfg) { st.vetrina.disegna(); st.vetrina.stato('La vetrina non è ancora collegata', 'Apri il link completo che ti ha mandato l\'officina.'); return; }
    const codice = parametro('v').toUpperCase();
    const mostra = (d, nuovi) => {
      st.dati = d;
      document.title = `${fonte.azienda().nome}: ricambi stampati in 3D`;
      st.vetrina.disegna({ nuovi });
    };
    const prima = readLocalCatalogCache();
    let aperto = false;
    const daLink = () => { const p = parametro('p').toUpperCase(); if (!aperto && p && cercato(p)) { aperto = true; st.vetrina.apri(p); } };
    if (prima && !codice) { mostra(prima); daLink(); } else { st.vetrina.disegna(); st.vetrina.stato('Preparo la vetrina', 'Un momento.'); }
    try {
      const d = await callPublicBridge(Object.assign({ action: 'readPublicCatalog' }, codice ? { link: codice } : {}));
      st.link = d.link || null;
      delete d.link;
      const firma = (x) => JSON.stringify([x.updatedAt, x.companyName, x.whatsappNumber, x.vetrina, (x.items || []).length]);
      writeLocalCatalogCache(d);
      if (!prima || codice || firma(prima) !== firma(d)) mostra(d, !!prima); else st.dati = d;
      if (!d.items || !d.items.length) st.vetrina.stato('Stiamo preparando i pezzi', 'Torna tra poco, oppure chiedi quello che ti serve qui sotto.');
      daLink();
    } catch (err) {
      if (st.dati) return;
      st.vetrina.stato('Non riesco a caricare i pezzi', (err && err.message) || 'Controlla la connessione.', 'Riprova', carica);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    temaIniziale();
    st.vetrina = window.PVVetrina.monta(document.getElementById('vetrina'), fonte);
    carica();
  });
})();
