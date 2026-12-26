// PartVault Studio v9.2.0 — Vetrina Pubblica Clienti (Standalone, Read-Only)
// Non carica alcun codice operativo, né PIN, né costi, né codici interni.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CFG_KEY = 'pv_public_catalog_cfg_v1';
  const THEME_KEY = 'pv_public_catalog_theme_v1';

  const st = {
    cfg: null,
    companyName: 'Catalogo Prodotti',
    customLogo: '',
    whatsappNumber: '',
    catalogSubtitle: '',
    updatedAt: '',
    items: [],
    brand: '',
    model: '',
    q: '',
    basket: new Map(),
    openPubId: null,
    photoUrlCache: new Map(),
    photoInFlight: new Map(),
    lastFocus: null
  };

  function toast(msg) {
    const old = document.querySelector('.pub-toast');
    if (old) old.remove();
    const t = document.createElement('div');
    t.className = 'pub-toast';
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  function formatMoney(val) {
    if (val === null || val === undefined || val === '' || isNaN(Number(val)) || Number(val) <= 0) return 'Prezzo su richiesta';
    return Number(val).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }

  const T = window.PVAttrezzi;
  // L'attrezzo che il cliente sta cercando viene per primo; gli altri si contano
  function compat(it, n = 1) {
    const { primo, altri } = T.inTesta(it, st.brand, st.model);
    return primo ? T.testo([primo].concat(altri), n) : '';
  }

  // ---------- La foto passa dalla griglia alla scheda e torna indietro ----------
  function conVolo(pubId, cambia) {
    const card = document.querySelector(`[data-photo-box="${CSS.escape(pubId || '')}"]`);
    const grande = $('pub-d-photo');
    const calmo = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const vista = card && card.querySelector('img') && card.getBoundingClientRect().bottom > 0 && card.getBoundingClientRect().top < innerHeight;
    document.documentElement.classList.remove('volo');
    if (!document.startViewTransition || calmo || !vista) { cambia(); return; }
    const apre = $('pub-detail-back').classList.contains('hidden');
    const da = apre ? card : grande;
    const a = apre ? grande : card;
    da.style.viewTransitionName = 'foto';
    const t = document.startViewTransition(() => {
      da.style.viewTransitionName = '';
      document.documentElement.classList.add('volo'); // la scheda è già animata dal volo
      cambia();
      a.style.viewTransitionName = 'foto';
    });
    t.finished.finally(() => { a.style.viewTransitionName = ''; }).catch(() => {});
  }

  // ---------- Tema Chiaro / Scuro ----------
  function coloreBarra() {
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = document.documentElement.getAttribute('data-theme') === 'dark' ? '#0B1520' : '#E9EEF3';
  }
  function initTheme() {
    let pref = '';
    try { pref = localStorage.getItem(THEME_KEY) || ''; } catch { /* ignore */ }
    const dark = pref ? pref === 'dark' : !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    coloreBarra();
  }
  function toggleTheme() {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    coloreBarra();
    try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
  }

  // ---------- Configurazione (URL #c=... | catalogo_config.js | localStorage) ----------
  function resolveConfig() {
    // 1) URL hash #c=<base64url JSON {b, f, t}>
    const hash = location.hash || '';
    const m = /(?:#|&)c=([A-Za-z0-9_-]+)/.exec(hash);
    if (m && m[1]) {
      try {
        const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
        const bin = atob(b64 + pad);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const obj = JSON.parse(new TextDecoder().decode(bytes));
        if (obj && obj.b && obj.f && obj.t) {
          const cfg = { bridgeUrl: String(obj.b).trim(), folderId: String(obj.f).trim(), publicToken: String(obj.t).trim() };
          try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
          return cfg;
        }
      } catch { /* ignore malformed hash */ }
    }

    // 2) catalogo_config.js (when deployed alongside catalogo.html)
    const gc = window.CATALOGO_CONFIG;
    if (gc && gc.enabled && gc.bridgeUrl && gc.folderId && gc.publicToken) {
      return {
        bridgeUrl: String(gc.bridgeUrl).trim(),
        folderId: String(gc.folderId).trim(),
        publicToken: String(gc.publicToken).trim(),
        companyName: String(gc.companyName || '').trim()
      };
    }

    // 3) Saved config from a previous link visit
    try {
      const saved = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
      if (saved && saved.bridgeUrl && saved.folderId && saved.publicToken) return saved;
    } catch { /* ignore */ }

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
    return 'pv_pub_cat_v2_' + String(st.cfg.folderId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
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

  // ---------- Rendering ----------
  function visibleItems() {
    const q = st.q.trim().toLowerCase();
    return st.items.filter((it) => {
      if (!T.vaBene(it, st.brand, st.model)) return false;
      if (!q) return true;
      return [it.name, it.brand, it.model, T.ricerca(it), it.dimensions, it.description].filter(Boolean).join(' ').toLowerCase().includes(q);
    }).sort((a, b) => String(a.brand || '').localeCompare(String(b.brand || ''), 'it') || String(a.name || '').localeCompare(String(b.name || ''), 'it'));
  }

  function renderChips() {
    const brands = T.marche(st.items);
    $('pub-brands').innerHTML = brands.length > 1
      ? [`<button type="button" class="pub-chip${!st.brand ? ' is-on' : ''}" data-brand="">Tutte le marche</button>`]
        .concat(brands.map((b) => `<button type="button" class="pub-chip${st.brand === b ? ' is-on' : ''}" data-brand="${esc(b)}">${esc(b)}</button>`)).join('')
      : '';
    const models = st.brand
      ? T.modelli(st.items, st.brand)
      : [];
    $('pub-models').innerHTML = models.length > 1
      ? [`<button type="button" class="pub-chip${!st.model ? ' is-on' : ''}" data-model="">Tutti i modelli</button>`]
        .concat(models.map((m) => `<button type="button" class="pub-chip${st.model === m ? ' is-on' : ''}" data-model="${esc(m)}">${esc(m)}</button>`)).join('')
      : '';
  }

  let renderSeq = 0;
  async function renderGrid() {
    const seq = ++renderSeq;
    const list = visibleItems();
    const total = st.items.length;
    const sub = st.catalogSubtitle || `${total} ${total === 1 ? 'prodotto' : 'prodotti'} progettati e stampati in 3D su misura.`;
    $('pub-intro-sub').textContent = sub;
    $('pub-count').textContent = (st.q || st.brand || st.model) ? `${list.length} ${list.length === 1 ? 'risultato' : 'risultati'}` : '';
    $('pub-empty').classList.toggle('hidden', list.length > 0);

    const grid = $('pub-grid');
    grid.innerHTML = list.map((it) => {
      const avClass = it.availableNow ? 'is-now' : 'is-order';
      const avLabel = it.availableNow ? 'Disponibile subito' : 'Su ordinazione';
      return `<article class="pub-card" data-pub-id="${esc(it.pubId)}">
        <button type="button" class="pub-card-hit" data-open="${esc(it.pubId)}" aria-label="${esc(it.name)}"></button>
        <div class="pub-card-photo" data-photo-box="${esc(it.pubId)}"><span class="pub-ph" aria-hidden="true"></span></div>
        <div class="pub-card-body">
          ${compat(it) ? `<p class="pub-card-compat">Per ${esc(compat(it))}</p>` : ''}
          <h3>${esc(it.name)}</h3>
          ${it.dimensions ? `<p class="pub-card-dims">${esc(it.dimensions)}</p>` : ''}
          <div class="pub-card-foot">
            <strong class="pub-card-price">${esc(formatMoney(it.price))}</strong>
            <span class="pub-avail ${avClass}">${avLabel}</span>
          </div>
        </div>
      </article>`;
    }).join('');

    // 1) Instant pass: paint every cover already in RAM / Browser Cache API
    const missingCovers = []; // { pubId, name, fileId }
    await Promise.all(list.map(async (it) => {
      if (!it || !it.photos || !it.photos.length) return;
      const sorted = it.photos.slice().sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));
      const fid = sorted[0].fileId;
      const cachedUrl = await readCachedPhotoBlobUrl(fid);
      if (seq !== renderSeq) return;
      if (cachedUrl) {
        const box = grid.querySelector(`[data-photo-box="${CSS.escape(it.pubId)}"]`);
        if (box) box.innerHTML = `<img src="${esc(cachedUrl)}" alt="${esc(it.name)}" loading="lazy">`;
      } else {
        missingCovers.push({ pubId: it.pubId, name: it.name, fileId: fid });
      }
    }));

    // 2) Fast batch fetch (6 photos per HTTP request, 2 concurrent batches)
    if (seq !== renderSeq || missingCovers.length === 0) return;
    const batches = [];
    for (let i = 0; i < missingCovers.length; i += 6) {
      batches.push(missingCovers.slice(i, i + 6));
    }
    const runBatchWorker = async () => {
      while (batches.length > 0) {
        if (seq !== renderSeq) return;
        const chunk = batches.shift();
        const urlMap = await fetchPublicPhotosBatch(chunk.map((x) => x.fileId));
        if (seq !== renderSeq) return;
        for (const item of chunk) {
          let u = urlMap[item.fileId];
          if (!u) u = await fetchPublicPhotoUrl(item.fileId);
          if (seq !== renderSeq) return;
          if (u) {
            const box = grid.querySelector(`[data-photo-box="${CSS.escape(item.pubId)}"]`);
            if (box) {
              box.innerHTML = `<img src="${esc(u)}" alt="${esc(item.name)}">`;
              box.classList.add('stampa');
              setTimeout(() => box.classList.remove('stampa'), 1100);
            }
          }
        }
      }
    };
    await Promise.all([runBatchWorker(), runBatchWorker()]);
  }

  // ---------- Dettaglio Prodotto ----------
  async function openDetail(pubId) {
    const it = st.items.find((x) => x.pubId === pubId);
    if (!it) return;
    st.openPubId = pubId;

    $('pub-d-compat').textContent = compat(it) ? `Va bene per ${compat(it, 9)}` : '';
    $('pub-d-name').textContent = it.name || 'Prodotto';
    const avEl = $('pub-d-avail');
    avEl.className = `pub-d-avail pub-avail ${it.availableNow ? 'is-now' : 'is-order'}`;
    avEl.textContent = it.availableNow ? 'Disponibile subito' : 'Su ordinazione';
    $('pub-d-price').textContent = formatMoney(it.price);
    $('pub-d-desc').textContent = it.description || '';
    $('pub-d-desc').classList.toggle('hidden', !it.description);

    // Strictly clean public specs ONLY: Marca, Modello/Linea, Dimensioni (NO code, NO material, NO weight)
    const rows = [
      ['Marca', it.brand],
      ['Modello / linea', it.model],
      ['Va bene anche per', T.testo(T.altri(it))],
      ['Dimensioni', it.dimensions]
    ].filter((r) => r[1]);
    $('pub-d-specs').innerHTML = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');

    $('pub-d-qty').textContent = String(st.basket.get(pubId) || 1);
    $('pub-d-add').textContent = st.basket.has(pubId) ? 'Aggiorna richiesta' : 'Aggiungi alla richiesta';

    const photoBox = $('pub-d-photo');
    const thumbs = $('pub-d-thumbs');
    const sorted = (it.photos || []).slice().sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));
    const pronta = sorted.length ? st.photoUrlCache.get(sorted[0].fileId) : '';
    photoBox.innerHTML = pronta ? `<img src="${esc(pronta)}" alt="${esc(it.name)}">` : '<span class="pub-ph" aria-hidden="true"></span>';
    thumbs.innerHTML = '';
    $('pub-detail-back').querySelector('.pub-detail').scrollTop = 0;
    showSheet('pub-detail-back');

    // Reflect ?p= in URL without reloading
    try {
      const u = new URL(location.href);
      u.searchParams.set('p', pubId);
      history.replaceState(null, '', u.toString());
    } catch { /* ignore */ }

    const urls = [];
    for (const ph of sorted) {
      const url = await fetchPublicPhotoUrl(ph.fileId);
      if (st.openPubId !== pubId) return;
      if (url) {
        urls.push(url);
        if (urls.length === 1 && !pronta) {
          photoBox.innerHTML = `<img src="${esc(url)}" alt="${esc(it.name)}">`;
        }
      }
    }
    if (st.openPubId === pubId && urls.length > 1) {
      thumbs.innerHTML = urls.map((u, i) => `<button type="button" class="${i === 0 ? 'is-on' : ''}" data-src="${esc(u)}" aria-label="Foto ${i + 1}"><img src="${esc(u)}" alt=""></button>`).join('');
    }
  }

  // ---------- Carrello Richiesta WhatsApp ----------
  function buildBasketMessage() {
    const lines = [...st.basket.entries()].map(([pubId, qty]) => {
      const it = st.items.find((x) => x.pubId === pubId);
      if (!it) return '';
      const sub = [compat(it), it.dimensions].filter(Boolean).join(' · ');
      return `• ${qty} × ${it.name}${sub ? ' (' + sub + ')' : ''} — ${formatMoney(it.price)}`;
    }).filter(Boolean);
    return `Ciao ${st.companyName}, vorrei informazioni / preventivo per:\n\n${lines.join('\n')}\n\nGrazie!`;
  }

  function renderBasket() {
    let count = 0, total = 0, allPriced = true;
    const html = [...st.basket.entries()].map(([pubId, qty]) => {
      const it = st.items.find((x) => x.pubId === pubId);
      if (!it) return '';
      count += qty;
      if (it.price && Number(it.price) > 0) total += Number(it.price) * qty;
      else allPriced = false;
      const meta = [compat(it), formatMoney(it.price)].filter(Boolean).join(' · ');
      return `<li>
        <div><strong>${esc(it.name)}</strong><small>${esc(meta)}</small></div>
        <div class="pub-qty pub-qty-sm" role="group" aria-label="Quantità ${esc(it.name)}">
          <button type="button" data-b-qty="-1" data-id="${esc(pubId)}" aria-label="Uno in meno">−</button>
          <output>${qty}</output>
          <button type="button" data-b-qty="1" data-id="${esc(pubId)}" aria-label="Uno in più">+</button>
        </div>
      </li>`;
    }).join('');
    $('pub-b-list').innerHTML = html;
    $('pub-b-empty').classList.toggle('hidden', st.basket.size > 0);
    $('pub-b-send').disabled = st.basket.size === 0;
    $('pub-b-copy').disabled = st.basket.size === 0;
    $('pub-b-total').innerHTML = st.basket.size
      ? (total > 0 ? `<small>Totale indicativo${allPriced ? '' : ', più le voci su richiesta'}</small>${esc(formatMoney(total))}` : '<small>Totale</small>Su richiesta')
      : '';
    $('pub-basket-count').textContent = String(count);
    $('pub-basket-open').classList.toggle('has-items', count > 0);
  }

  async function sendBasketWhatsApp() {
    const text = buildBasketMessage();
    if (st.whatsappNumber) {
      window.open(`https://wa.me/${st.whatsappNumber}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      return;
    }
    if (navigator.share) {
      try { await navigator.share({ title: `Richiesta — ${st.companyName}`, text }); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }

  async function shareCurrentProductLink() {
    const it = st.items.find((x) => x.pubId === st.openPubId);
    if (!it) return;
    const url = location.href;
    const title = `${it.name} — ${st.companyName}`;
    if (navigator.share) {
      try { await navigator.share({ title, text: `${it.name} (${formatMoney(it.price)})`, url }); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copiato');
    } catch {
      toast('Impossibile copiare il link.');
    }
  }

  function showSheet(id) {
    st.lastFocus = document.activeElement;
    $(id).classList.remove('hidden');
    const c = $(id).querySelector('[data-pub-close]');
    if (c) setTimeout(() => c.focus(), 30);
  }
  function hideSheets() {
    $('pub-detail-back').classList.add('hidden');
    $('pub-basket-back').classList.add('hidden');
    st.openPubId = null;
    try {
      const u = new URL(location.href);
      if (u.searchParams.has('p')) {
        u.searchParams.delete('p');
        history.replaceState(null, '', u.toString());
      }
    } catch { /* ignore */ }
    if (st.lastFocus && st.lastFocus.focus) st.lastFocus.focus();
  }

  function chiudi() {
    if (st.openPubId && !$('pub-detail-back').classList.contains('hidden')) conVolo(st.openPubId, hideSheets);
    else hideSheets();
  }

  function showErrorState(title, message, showRetry = true) {
    $('pub-grid').innerHTML = '';
    $('pub-empty').classList.add('hidden');
    const box = $('pub-state');
    box.classList.remove('hidden');
    box.innerHTML = `<h2>${esc(title)}</h2><p>${esc(message)}</p>${showRetry ? '<button type="button" class="pub-btn pub-btn-primary" id="pub-retry">Riprova</button>' : ''}`;
    const r = $('pub-retry');
    if (r) r.addEventListener('click', loadCatalog);
  }

  async function loadCatalog() {
    st.cfg = resolveConfig();
    if (!st.cfg) {
      $('pub-intro-sub').textContent = 'Vetrina in attesa di collegamento.';
      showErrorState(
        'Catalogo non ancora collegato',
        'Apri il link completo fornito dall\'officina oppure configura catalogo_config.js accanto a questa pagina.',
        false
      );
      return;
    }

    const applyCatalogData = async (data, openQueryParam = true) => {
      st.companyName = data.companyName || (st.cfg.companyName) || 'Catalogo Prodotti';
      st.customLogo = data.customLogo || '';
      st.whatsappNumber = String(data.whatsappNumber || '').replace(/[^0-9]/g, '');
      st.catalogSubtitle = data.catalogSubtitle || '';
      st.updatedAt = data.updatedAt || '';
      st.items = Array.isArray(data.items) ? data.items : [];

      document.title = `${st.companyName} — Catalogo Prodotti`;
      $('pub-company').textContent = st.companyName;
      $('pub-logo').src = st.customLogo || 'icons/icon-192.png';
      $('pub-foot-company').textContent = st.companyName;
      $('pub-foot-updated').textContent = st.updatedAt
        ? `Aggiornato il ${new Date(st.updatedAt).toLocaleDateString('it-IT')}`
        : 'Catalogo online';

      $('pub-state').classList.add('hidden');
      renderChips();
      renderBasket();
      await renderGrid();

      if (openQueryParam && !st.openPubId) {
        const pParam = new URLSearchParams(location.search).get('p');
        if (pParam) {
          const hit = st.items.find((x) => x.pubId.toUpperCase() === pParam.trim().toUpperCase());
          if (hit) openDetail(hit.pubId);
        }
      }
    };

    // Instant Stale-While-Revalidate paint from localStorage cache (< 50 ms on repeat visits!)
    const cachedSnap = readLocalCatalogCache();
    let paintedFromCache = false;
    if (cachedSnap) {
      paintedFromCache = true;
      await applyCatalogData(cachedSnap, true);
    } else {
      $('pub-state').classList.add('hidden');
      $('pub-grid').innerHTML = Array.from({ length: 6 }, () => '<div class="pub-skeleton"></div>').join('');
    }

    try {
      const data = await callPublicBridge({ action: 'readPublicCatalog' });
      const prevSig = paintedFromCache ? JSON.stringify({ u: cachedSnap.updatedAt, n: cachedSnap.items.length, c: cachedSnap.companyName, w: cachedSnap.whatsappNumber }) : '';
      const nextSig = JSON.stringify({ u: data.updatedAt, n: (data.items || []).length, c: data.companyName, w: data.whatsappNumber });
      writeLocalCatalogCache(data);
      if (!paintedFromCache || prevSig !== nextSig) {
        await applyCatalogData(data, !paintedFromCache);
      }
    } catch (err) {
      if (!paintedFromCache) {
        showErrorState('Catalogo temporaneamente non raggiungibile', err && err.message ? err.message : 'Verifica la connessione e riprova.', true);
      }
    }
  }

  function bindEvents() {
    let qTimer = null;
    $('pub-q').addEventListener('input', (e) => {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { st.q = e.target.value; renderGrid(); }, 120);
    });
    $('pub-theme-btn').addEventListener('click', toggleTheme);
    $('pub-basket-open').addEventListener('click', () => { renderBasket(); showSheet('pub-basket-back'); });

    document.body.addEventListener('click', async (e) => {
      const b = e.target.closest('button, [data-open]');
      if (!b) {
        if (e.target.classList.contains('pub-sheet-back')) chiudi();
        return;
      }
      if (b.hasAttribute('data-brand')) { st.brand = b.dataset.brand; st.model = ''; renderChips(); renderGrid(); }
      else if (b.hasAttribute('data-model')) { st.model = b.dataset.model; renderChips(); renderGrid(); }
      else if (b.dataset.open) conVolo(b.dataset.open, () => openDetail(b.dataset.open));
      else if (b.hasAttribute('data-pub-close')) chiudi();
      else if (b.dataset.dQty) {
        const o = $('pub-d-qty');
        o.textContent = String(Math.max(1, Math.min(999, (Number(o.textContent) || 1) + Number(b.dataset.dQty))));
      } else if (b.id === 'pub-d-add') {
        st.basket.set(st.openPubId, Number($('pub-d-qty').textContent) || 1);
        renderBasket();
        toast('Aggiunto alla richiesta');
        chiudi();
        const cesto = $('pub-basket-open');
        cesto.classList.remove('salta');
        void cesto.offsetWidth;
        cesto.classList.add('salta');
      } else if (b.id === 'pub-d-share') {
        shareCurrentProductLink();
      } else if (b.dataset.bQty) {
        const id = b.dataset.id;
        const next = (st.basket.get(id) || 0) + Number(b.dataset.bQty);
        if (next <= 0) st.basket.delete(id); else st.basket.set(id, next);
        renderBasket();
      } else if (b.dataset.src) {
        $('pub-d-photo').innerHTML = `<img src="${esc(b.dataset.src)}" alt="">`;
        $('pub-d-thumbs').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x === b));
      } else if (b.id === 'pub-b-send') {
        sendBasketWhatsApp();
      } else if (b.id === 'pub-b-copy') {
        try {
          await navigator.clipboard.writeText(buildBasketMessage());
          toast('Richiesta copiata');
        } catch { toast('Impossibile copiare negli appunti.'); }
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('pub-detail-back').classList.contains('hidden') || !$('pub-basket-back').classList.contains('hidden')) {
          chiudi();
        }
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    bindEvents();
    loadCatalog();
  });
})();
