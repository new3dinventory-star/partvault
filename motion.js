// PartVault Studio: movimento.
// Un'idea sola: un filo d'oro che si deposita strato su strato. Qui dentro c'è tutto ciò che
// si muove e che il CSS da solo non può fare; app.js e pwa.js continuano a decidere che cosa succede.
// Regole: si animano solo transform, opacity e clip-path; ogni animazione risponde a un gesto
// o segnala un cambiamento; con "Animazioni: spente" o con la riduzione del movimento del sistema
// la schermata cambia subito, senza perdere informazioni.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const mqPhone = window.matchMedia('(max-width: 760px)');
  const mqRiduci = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---------------------------------------------------------------------------
  // Quanto movimento: complete, essenziali, spente. Resta su questo dispositivo.
  // ---------------------------------------------------------------------------
  const CHIAVE = 'pv_animazioni';
  const LIVELLI = ['complete', 'essenziali', 'spente'];
  function livello() {
    let v = '';
    try { v = localStorage.getItem(CHIAVE) || ''; } catch { /* storage non disponibile */ }
    if (LIVELLI.includes(v)) return v;
    return mqRiduci.matches ? 'spente' : 'complete';
  }
  function applicaLivello() { root.dataset.anim = livello(); }
  function impostaLivello(v) {
    if (!LIVELLI.includes(v)) return;
    try { localStorage.setItem(CHIAVE, v); } catch { /* storage non disponibile */ }
    applicaLivello();
  }
  applicaLivello();
  if (mqRiduci.addEventListener) mqRiduci.addEventListener('change', applicaLivello);
  const pieno = () => root.dataset.anim === 'complete';
  const acceso = () => root.dataset.anim !== 'spente';

  const M = window.PVMoto; // il motore, lo stesso della vetrina
  const MOLLA = 'linear(0,.045,.152,.289,.434,.572,.694,.796,.877,.938,.981,1.01,1.027,1.036,1.038,1.037,1.033,1.027,1.022,1.017,1.012,1.008,1)';
  const ESCE = M.ESCE;
  function anima(el, frames, opt) {
    if (!el || !el.animate) return null;
    try { return el.animate(frames, opt); } catch {
      return el.animate(frames, { ...opt, easing: 'cubic-bezier(.2,.9,.25,1.05)' });
    }
  }

  // ---------------------------------------------------------------------------
  // Il cursore dei selettori e il filo della navigazione
  // ---------------------------------------------------------------------------
  const ro = 'ResizeObserver' in window ? new ResizeObserver((voci) => { for (const v of voci) aggiorna(v.target); }) : null;
  const cursori = new Map();

  function aggiorna(box) {
    const c = cursori.get(box);
    if (!c || c.attesa) return;
    c.attesa = true;
    requestAnimationFrame(() => { c.attesa = false; c.disegna(); });
  }

  function agganciaSelettore(box) {
    if (cursori.has(box)) return;
    const cur = document.createElement('span');
    cur.className = 'pv-cursore fermo';
    cur.setAttribute('aria-hidden', 'true');
    const stato = { attesa: false, attivo: null, visto: false };
    stato.disegna = () => {
      if (!cur.isConnected) box.prepend(cur);
      const a = box.querySelector('.seg-btn.active, .settings-tab-btn.active, .ed-tab-btn.active, [aria-selected="true"]');
      if (!a || !a.offsetWidth) { cur.style.opacity = '0'; stato.visto = false; return; }
      const salta = !stato.visto || !acceso();
      cur.classList.toggle('fermo', salta);
      cur.style.opacity = '1';
      cur.style.width = `${a.offsetWidth}px`;
      cur.style.height = `${a.offsetHeight}px`;
      cur.style.transform = `translate(${a.offsetLeft}px,${a.offsetTop}px)`;
      if (box.scrollWidth > box.clientWidth + 4 && (stato.attivo !== a || !stato.visto)) {
        const x = a.offsetLeft - (box.clientWidth - a.offsetWidth) / 2;
        box.scrollTo({ left: Math.max(0, x), behavior: salta ? 'auto' : 'smooth' });
      }
      if (stato.visto && stato.attivo && stato.attivo !== a) cambioScheda(box, stato.attivo, a);
      stato.attivo = a;
      if (!stato.visto) { stato.visto = true; void cur.offsetWidth; requestAnimationFrame(() => cur.classList.remove('fermo')); }
    };
    cursori.set(box, stato);
    new MutationObserver((m) => { if (m.some((x) => x.target !== cur)) aggiorna(box); })
      .observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-selected'] });
    if (ro) ro.observe(box);
    aggiorna(box);
  }

  function agganciaNavigazione() {
    const nav = $('main-nav-tabs');
    if (!nav || cursori.has(nav)) return;
    const filo = document.createElement('span');
    filo.className = 'pv-filo fermo';
    filo.setAttribute('aria-hidden', 'true');
    nav.appendChild(filo);
    const stato = { attesa: false, visto: false, da: null };
    stato.disegna = () => {
      const a = nav.querySelector('.nav-item.active');
      if (!a || !a.offsetWidth) { filo.style.opacity = '0'; stato.visto = false; return; }
      const orizz = mqPhone.matches;
      const lungo = orizz ? 26 : 30;
      const p = orizz ? a.offsetLeft + (a.offsetWidth - lungo) / 2 : a.offsetTop + (a.offsetHeight - lungo) / 2;
      const T = (v) => (orizz ? `translate(${v}px,0)` : `translate(0,${v}px)`);
      const lato = orizz ? 'width' : 'height';
      const prima = stato.da;
      filo.style.opacity = '1';
      filo.style.width = orizz ? `${lungo}px` : '3px';
      filo.style.height = orizz ? '3px' : `${lungo}px`;
      filo.style.transform = T(p);
      if (stato.visto && prima && prima.orizz === orizz && Math.abs(prima.p - p) > 1 && acceso()) {
        // Il filo si allunga come se uscisse dall'ugello, poi si raccoglie sulla nuova voce.
        const min = Math.min(prima.p, p);
        const quanto = (Math.abs(prima.p - p) + lungo) / lungo;
        const S = (k) => (orizz ? `scaleX(${k})` : `scaleY(${k})`);
        filo.getAnimations().forEach((x) => x.cancel());
        anima(filo, [
          { transform: `${T(prima.p)} ${S(1)}`, easing: 'cubic-bezier(.4,0,.6,1)' },
          { transform: `${T(min)} ${S(quanto)}`, offset: 0.42, easing: ESCE },
          { transform: `${T(p)} ${S(1)}` }
        ], { duration: 440 });
      }
      stato.da = { p, orizz };
      stato.visto = true;
    };
    cursori.set(nav, stato);
    // Solo le voci del menu: se si guardasse anche il filo, ogni disegno ne chiamerebbe un altro, all'infinito.
    new MutationObserver((l) => { if (l.some((m) => m.target !== filo)) aggiorna(nav); }).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
    if (ro) ro.observe(nav);
    aggiorna(nav);
  }

  function agganciaTutti(base = document) {
    base.querySelectorAll('.segmented, .settings-tabs, .ed-tabs-bar').forEach(agganciaSelettore);
  }

  // ---------------------------------------------------------------------------
  // Cambio di vista: il contenuto arriva riga per riga, dal lato della voce scelta
  // ---------------------------------------------------------------------------
  const ORDINE = ['dashboard', 'catalog', 'queue', 'magazzino', 'assets', 'settings'];
  const BLOCCHI = '.pv-dash-head, .pv-piatto, .pv-poi, .pv-numeri, .pv-dash-card, .barra-sez, .richieste, .ord-sez, .ord-riga, .queue-card, .part-card, .fs-card, .famiglie, tbody tr, .empty-state, .studio-panel, .settings-tabs, .toolbar, .asset-card, .inv-posto';
  // I blocchi più esterni: chi sta dentro un altro blocco si muove con lui
  const blocchi = (box) => [...box.querySelectorAll(BLOCCHI)].slice(0, 90).filter((x) => x.offsetParent && !(x.parentElement.closest(BLOCCHI) && box.contains(x.parentElement.closest(BLOCCHI))));
  let inCambio = false; // mentre si cambia sezione gli elenchi non si animano per conto loro
  function cambioVista(da, a, applica) {
    inCambio = true;
    try { applica(); } finally { inCambio = false; }
    if (!acceso()) return;
    const sec = $('view-' + a);
    const verso = ORDINE.indexOf(a) >= ORDINE.indexOf(da) ? 1 : -1;
    const pezzi = blocchi(sec);
    if (pezzi.length) M.entra(pezzi, { verso, lato: mqPhone.matches ? 'x' : 'y', distanza: mqPhone.matches ? 26 : 16 });
    else anima(sec, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: ESCE });
    for (const id of ['pv-bar-title', 'topbar-view-label']) {
      anima($(id), [{ opacity: 0, translate: `0 ${10 * verso}px` }, { opacity: 1, translate: '0 0' }], { duration: 280, easing: ESCE });
    }
    if (a === 'dashboard') presentaDashboard();
    if (a === 'magazzino') requestAnimationFrame(avvolgiBobine);
  }

  // Schede dentro una finestra o una vista: scorre solo il contenuto. Ordini e bobine lo fanno già ridisegnando l'elenco.
  const CONTENUTO = { 'settings-tabs': '.settings-grid', 'editor-main-tabs': '#editor-split-root', 'media-dock-tabs': '', 'asset-mode-tabs': '#assets-files-wrap', 'mag-schede': '#view-magazzino .mag-pannello:not(.hidden)' };
  function cambioScheda(box, prima, dopo) {
    const sel = CONTENUTO[box.id];
    if (!sel || !prima || !acceso()) return;
    const verso = prima.compareDocumentPosition(dopo) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1;
    const c = document.querySelector(sel);
    const pezzi = c ? blocchi(c) : [];
    if (pezzi.length) M.entra(pezzi, { verso, distanza: 22 });
    else anima(c, [{ opacity: 0, translate: `${22 * verso}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 280, easing: ESCE });
  }

  // ---------------------------------------------------------------------------
  // Griglie ed elenchi: ogni scheda va dal posto vecchio a quello nuovo, chi se ne va esce
  // ---------------------------------------------------------------------------
  // Si chiama prima di ridisegnare; la funzione restituita, dopo.
  let versoScheda = 0; // da che lato arriva l'elenco quando cambia tutto
  function flip(box, sel, chiavi) {
    if (!box || inCambio) return () => {};
    return M.flip(box, sel, (el) => chiavi.map((c) => el.dataset[c]).find(Boolean), { verso: versoScheda || 1 });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#ordini-schede .seg-btn');
    const a = b && b.parentElement.querySelector('.seg-btn.active');
    versoScheda = a && a !== b ? (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1) : 0;
  }, true);

  // ---------------------------------------------------------------------------
  // Pannello a fianco (computer) o foglio dal basso (telefono e tablet)
  // ---------------------------------------------------------------------------
  /** Prima di aprire o chiudere: l'elenco accanto fa posto, il pannello che si chiude esce. Torna la parte da fare dopo. */
  function pannello(panel, apre, box, sel, chiavi) {
    if (!acceso() || !panel) return () => {};
    const aperto = !panel.classList.contains('hidden');
    if (aperto === apre) return () => {};
    const foglio = getComputedStyle(panel).position === 'fixed';
    if (!apre) M.esce(panel, foglio ? [{ transform: 'none', opacity: 1 }, { transform: 'translateY(102%)', opacity: panel.matches('.cat-detail-panel') ? 0 : 1 }] // il velo di quel pannello è la sua ombra
       : [{ transform: 'none', opacity: 1 }, { transform: 'translateX(26px)', opacity: 0 }], foglio ? 240 : 170);
    return box && !foglio ? flip(box, sel, chiavi) : () => {};
  }

  // ---------------------------------------------------------------------------
  // Le foto si stampano: la prima volta che si vedono compaiono a strati, dal basso
  // ---------------------------------------------------------------------------
  const giaStampate = new Set();
  let inStampa = 0;
  function stampaFoto(img) {
    const media = img.closest('#catalog-grid .card-media, .sr-card-photo');
    if (!media || !pieno()) return;
    const card = media.closest('[data-part-id], .sr-card');
    const chiave = (card && card.dataset.partId) || img.alt || '';
    if (!chiave || giaStampate.has(chiave)) return;
    giaStampate.add(chiave);
    const r = media.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > window.innerHeight || inStampa > 14) return;
    inStampa++;
    const dopo = Math.round((r.left / window.innerWidth) * 150 + Math.max(0, r.top / window.innerHeight) * 130);
    const strati = 'steps(16,end)';
    const opt = { duration: 640, delay: dopo, easing: strati, fill: 'backwards' };
    const a = anima(img, [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], opt);
    const filo = document.createElement('span');
    filo.className = 'pv-deposito';
    media.appendChild(filo);
    const b = anima(filo, [{ transform: `translateY(${r.height}px)`, opacity: 1 }, { transform: 'translateY(0)', opacity: 1 }], opt);
    const fine = () => { filo.remove(); inStampa--; };
    if (b) b.finished.then(fine).catch(fine); else fine();
    if (a) a.finished.catch(() => { /* la griglia è stata ridisegnata */ });
  }

  // ---------------------------------------------------------------------------
  // La foto vola dalla griglia alla scheda, e torna al suo posto
  // ---------------------------------------------------------------------------
  let toccata = null; // { id, src, rect, quando }
  let ultimoVolo = null;

  function vola(src, da, a, rDa, rA, arrivo, ms = 420) {
    const v = document.createElement('div');
    v.className = 'pv-volo';
    const im = document.createElement('img');
    im.src = src;
    im.alt = '';
    v.appendChild(im);
    Object.assign(v.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    document.body.appendChild(v);
    if (arrivo) arrivo.style.visibility = 'hidden';
    const fine = () => { if (arrivo) arrivo.style.visibility = ''; v.remove(); };
    M.finita(M.vola(v, da, a, { rDa: parseFloat(rDa) || 0, rA: parseFloat(rA) || 0, ms }), fine);
    setTimeout(fine, ms + 400);
  }

  function dentro(r) { return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight; }
  const raggio = (el) => getComputedStyle(el).borderRadius || '0px';

  function agganciaVoli() {
    const grid = $('catalog-grid');
    if (grid) grid.addEventListener('click', (e) => {
      const card = e.target.closest('.part-card');
      if (!card) return;
      const media = card.querySelector('.card-media');
      const img = media && media.querySelector('img');
      if (e.target.closest('[data-action="toggle-quote"]')) { inPreventivo(card, media, img); return; }
      if (e.target.closest('button, a')) return;
      toccata = img && img.currentSrc ? { id: card.dataset.partId, src: img.currentSrc, rect: media.getBoundingClientRect(), raggio: raggio(media), quando: performance.now() } : null;
    }, true);

    // Telefono e tablet: la scheda è una finestra.
    const psm = $('part-summary-modal');
    if (psm) {
      let aperta = !psm.classList.contains('hidden');
      new MutationObserver(() => {
        const ora = !psm.classList.contains('hidden');
        if (ora === aperta) return;
        aperta = ora;
        const foto = $('psm-main-photo');
        if (ora) {
          const id = ($('psm-id') || {}).textContent || '';
          const t = toccata;
          toccata = null;
          const ok = pieno() && t && t.id === id.trim() && performance.now() - t.quando < 1200 && foto;
          psm.classList.toggle('con-volo', !!ok);
          ultimoVolo = null;
          if (!ok) return;
          const r = foto.getBoundingClientRect();
          if (!r.width || !r.height) return;
          vola(t.src, t.rect, r, t.raggio, raggio(foto), foto);
          ultimoVolo = { id: t.id, src: t.src };
          const testo = psm.querySelector('.psm-info-col');
          anima(testo, [{ opacity: 0, translate: '0 46px' }, { opacity: 1, translate: '0 0' }], { duration: 460, delay: 60, easing: ESCE, fill: 'backwards' });
          anima(psm.querySelector('.modal-footer'), [{ translate: '0 100%' }, { translate: '0 0' }], { duration: 460, delay: 90, easing: MOLLA, fill: 'backwards' });
        } else if (ultimoVolo && pieno() && foto) {
          const u = ultimoVolo;
          ultimoVolo = null;
          const da = foto.getBoundingClientRect();
          const card = document.querySelector(`#catalog-grid .part-card[data-part-id="${CSS.escape(u.id)}"] .card-media`);
          if (!card) return;
          const a = card.getBoundingClientRect();
          if (dentro(da) && da.top > -40 && dentro(a)) vola(u.src, da, a, raggio(foto), raggio(card), card.querySelector('img'), 360);
        }
      }).observe(psm, { attributes: true, attributeFilter: ['class'] });
    }

    // Computer: la scheda è il pannello a fianco.
    const panel = $('catalog-detail-panel');
    if (panel) new MutationObserver(() => {
      const t = toccata;
      const foto = $('cat-dp-cover-img');
      if (!t || !foto || !pieno() || performance.now() - t.quando > 1200) return;
      const pill = panel.querySelector('[data-dp-act="copy-code"]');
      if (!pill || pill.textContent.trim() !== t.id) return;
      toccata = null;
      requestAnimationFrame(() => {
        const box = foto.closest('.cat-dp-media');
        const q = box.getBoundingClientRect();
        // Il pannello sta ancora entrando: si mira al posto in cui si fermerà.
        const m = new DOMMatrixReadOnly(getComputedStyle(panel).transform);
        const r = { left: q.left - m.e, top: q.top - m.f, width: q.width, height: q.height };
        if (r.width) vola(t.src, t.rect, r, t.raggio, raggio(box), foto);
        const pezzi = [...panel.children].filter((x) => !x.matches('.cat-dp-media, .cat-dp-head'));
        pezzi.slice(0, 7).forEach((x, i) => anima(x, [{ opacity: 0, translate: '0 20px' }, { opacity: 1, translate: '0 0' }], { duration: 420, delay: 70 + i * 28, easing: ESCE, fill: 'backwards' }));
      });
    }).observe(panel, { childList: true });
  }

  // Il pezzo scelto salta nella barra del preventivo.
  function inPreventivo(card, media, img) {
    if (!pieno() || card.classList.contains('selected-quote') || !img || !img.currentSrc) return;
    const da = media.getBoundingClientRect();
    setTimeout(() => {
      const dock = $('quote-dock');
      if (!dock || dock.classList.contains('hidden')) return;
      const r = dock.getBoundingClientRect();
      const v = document.createElement('div');
      v.className = 'pv-volo pv-volo-scheda';
      v.innerHTML = '<img alt="">';
      v.firstChild.src = img.currentSrc;
      Object.assign(v.style, { left: `${da.left}px`, top: `${da.top}px`, width: `${da.width}px`, height: `${da.height}px`, borderRadius: '22px' });
      document.body.appendChild(v);
      const dx = r.left + 34 - (da.left + da.width / 2);
      const dy = r.top + r.height / 2 - (da.top + da.height / 2);
      const a = anima(v, [
        { transform: 'none', opacity: 1, offset: 0 },
        { transform: `translate(${dx * 0.35}px,${dy * 0.2 - 40}px) scale(.62)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${dx}px,${dy}px) scale(.12)`, opacity: 0.3, offset: 1 }
      ], { duration: 520, easing: 'cubic-bezier(.5,.1,.3,1)' });
      const fine = () => { v.remove(); anima($('quote-dock-count') || dock.querySelector('.quote-dock-count'), [{ scale: '1' }, { scale: '1.4' }, { scale: '1' }], { duration: 320, easing: ESCE }); };
      if (a) a.finished.then(fine).catch(fine); else fine();
    }, 30);
  }

  // ---------------------------------------------------------------------------
  // Numeri: contano all'apertura, ruotano quando cambiano
  // ---------------------------------------------------------------------------
  function conta(el, fine) {
    if (!pieno() || !fine) { el.textContent = String(fine); return; }
    const ms = 500 + Math.min(500, fine * 24);
    const t0 = performance.now();
    const passo = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      el.textContent = String(Math.round(fine * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && el.isConnected) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }

  function rullo(el, prima, dopo) {
    if (!acceso() || !el.offsetParent) return;
    const su = Number(dopo) >= Number(prima) ? 1 : -1;
    const box = el.parentElement;
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    const via = document.createElement('span');
    via.className = 'pv-rullo-via';
    via.textContent = prima;
    const st = getComputedStyle(el);
    Object.assign(via.style, { left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, font: st.font, lineHeight: st.lineHeight, letterSpacing: st.letterSpacing, color: st.color });
    box.appendChild(via);
    const a = anima(via, [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: `0 ${-70 * su}%` }], { duration: 240, easing: ESCE });
    const fine = () => via.remove();
    if (a) a.finished.then(fine).catch(fine); else fine();
    anima(el, [{ opacity: 0, translate: `0 ${70 * su}%` }, { opacity: 1, translate: '0 0' }], { duration: 380, easing: MOLLA });
  }

  function agganciaContatori() {
    const el = $('psm-stock-val');
    if (el) {
      let prima = el.textContent.trim();
      let id = '';
      new MutationObserver(() => {
        const ora = el.textContent.trim();
        const chi = ($('psm-id') || {}).textContent || '';
        if (ora !== prima && chi === id) rullo(el, prima, ora);
        prima = ora;
        id = chi;
      }).observe(el, { childList: true, characterData: true, subtree: true });
    }
    const panel = $('catalog-detail-panel');
    if (panel) {
      let ult = { id: '', v: '' };
      new MutationObserver(() => {
        const v = panel.querySelector('.stock-qty-val');
        const p = panel.querySelector('[data-dp-act="copy-code"]');
        if (!v || !p) return;
        const ora = { id: p.textContent, v: v.textContent.trim() };
        if (ora.id === ult.id && ora.v !== ult.v) rullo(v, ult.v, ora.v);
        ult = ora;
      }).observe(panel, { childList: true });
    }
  }

  // ---------------------------------------------------------------------------
  // Dashboard: i pezzi in stampa salgono fino al punto in cui sono
  // ---------------------------------------------------------------------------
  let daPresentare = true;
  const bloccato = () => { const l = $('lock-screen'); return !!l && !l.classList.contains('hidden'); };
  function presentaDashboard() {
    if (!daPresentare || bloccato()) return;
    const dash = $('pv-dash');
    if (!dash || !dash.offsetParent || !dash.firstElementChild) return;
    daPresentare = false;
    if (!pieno()) return;
    dash.querySelectorAll('.pv-numero [data-conta]').forEach((b) => conta(b, Number(b.dataset.conta) || 0));
    dash.querySelectorAll('.pv-piatto[data-piatto]').forEach((p, i) => {
      const v = parseFloat(p.style.getPropertyValue('--fatto')) || 0;
      anima(p, [{ '--fatto': 0 }, { '--fatto': v }], { duration: 900 + v * 9, delay: i * 120, easing: 'cubic-bezier(.25,.6,.2,1)', fill: 'backwards' });
    });
    dash.querySelectorAll('.pv-tl-seg').forEach((s, i) => anima(s, [{ clipPath: 'inset(0 100% 0 0 round 9px)' }, { clipPath: 'inset(0 0 0 0 round 9px)' }], { duration: 620, delay: 120 + Math.min(i, 12) * 45, easing: ESCE, fill: 'backwards' }));
    dash.querySelectorAll('.pv-bar-fill').forEach((s, i) => anima(s, [{ width: '0%' }, { width: s.style.width }], { duration: 760, delay: i * 40, easing: ESCE, fill: 'backwards' }));
  }

  // Filamenti: il filo si avvolge sulle bobine la prima volta che si apre lo scaffale.
  let avvolte = false;
  function avvolgiBobine() {
    if (avvolte || !pieno() || bloccato()) return;
    const bob = [...document.querySelectorAll('#filaments-grid .fs-reel')].filter((b) => dentro(b.getBoundingClientRect()));
    if (!bob.length) return;
    avvolte = true;
    bob.slice(0, 16).forEach((b, i) => {
      const q = parseFloat(b.style.getPropertyValue('--q')) || 0;
      anima(b, [{ '--q': 0, rotate: '-240deg' }, { '--q': q, rotate: '0deg' }], { duration: 900 + q * 4, delay: i * 45, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
    });
  }

  // ---------------------------------------------------------------------------
  // Stampa finita: quattro giri di filo d'oro nel punto toccato
  // ---------------------------------------------------------------------------
  let dito = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  document.addEventListener('pointerdown', (e) => { dito = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

  let ultimaFesta = -1e4;
  function festa(x = dito.x, y = dito.y) {
    if (!pieno() || document.hidden || performance.now() - ultimaFesta < 500) return;
    ultimaFesta = performance.now();
    const L = 380;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = document.createElement('canvas');
    c.className = 'pv-festa';
    c.width = c.height = L * dpr;
    Object.assign(c.style, { left: `${x - L / 2}px`, top: `${y - L / 2}px`, width: `${L}px`, height: `${L}px` });
    document.body.appendChild(c);
    const g = c.getContext('2d');
    if (!g) { c.remove(); return; }
    g.scale(dpr, dpr);
    g.lineCap = 'round';
    const ORI = ['#FFE2A6', '#FFD27A', '#E8B04A', '#FFF3D6', '#C98F2E'];
    const fili = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2 + Math.random() * 0.3;
      return { a, v: 5 + Math.random() * 5.5, giro: (Math.random() - 0.5) * 0.17, col: ORI[i % ORI.length], w: 1.4 + Math.random() * 2, pt: [[L / 2, L / 2]] };
    });
    let n = 0;
    const DURATA = 52;
    const passo = () => {
      n++;
      g.clearRect(0, 0, L, L);
      const via = 1 - n / DURATA;
      for (const f of fili) {
        const [px, py] = f.pt[f.pt.length - 1];
        f.a += f.giro;
        f.v *= 0.935;
        f.pt.push([px + Math.cos(f.a) * f.v, py + Math.sin(f.a) * f.v + n * 0.035]);
        if (f.pt.length > 13) f.pt.shift();
        g.globalAlpha = Math.max(0, Math.min(1, via * 1.7));
        g.strokeStyle = f.col;
        g.lineWidth = f.w * (0.45 + via * 0.55);
        g.beginPath();
        f.pt.forEach(([qx, qy], i) => (i ? g.lineTo(qx, qy) : g.moveTo(qx, qy)));
        g.stroke();
      }
      if (n < DURATA) requestAnimationFrame(passo); else c.remove();
    };
    requestAnimationFrame(passo);
  }

  // ---------------------------------------------------------------------------
  // Tema: la luce si allarga dal pulsante premuto
  // ---------------------------------------------------------------------------
  function tema(applica) {
    if (!pieno() || !document.startViewTransition || document.hidden) { applica(); return; }
    const { x, y } = dito;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.classList.add('pv-cambia-tema');
    let vt;
    try { vt = document.startViewTransition(() => { applica(); }); } catch { root.classList.remove('pv-cambia-tema'); applica(); return; }
    vt.ready.then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 620, easing: 'cubic-bezier(.4,.1,.2,1)', pseudoElement: '::view-transition-new(root)' }
    )).catch(() => { /* transizione saltata */ });
    vt.finished.then(() => root.classList.remove('pv-cambia-tema')).catch(() => root.classList.remove('pv-cambia-tema'));
  }

  // ---------------------------------------------------------------------------
  // Sincronizzazione: il filo corre finché si scambiano dati, poi una spunta
  // ---------------------------------------------------------------------------
  function agganciaSync() {
    const dot = $('sync-dot');
    if (!dot) return;
    const filo = document.createElement('div');
    filo.id = 'pv-filo-sync';
    filo.setAttribute('aria-hidden', 'true');
    document.body.appendChild(filo);
    let corre = false;
    let ritardo = null;
    new MutationObserver(() => {
      const ora = dot.classList.contains('syncing');
      if (ora === corre) return;
      corre = ora;
      clearTimeout(ritardo);
      if (ora) {
        // Gli scambi brevissimi non lampeggiano.
        ritardo = setTimeout(() => filo.classList.add('corre'), 260);
        return;
      }
      if (!filo.classList.contains('corre')) return;
      const bene = dot.classList.contains('connected');
      filo.classList.toggle('arriva', bene);
      setTimeout(() => { filo.classList.remove('corre'); setTimeout(() => filo.classList.remove('arriva'), 450); }, bene ? 420 : 0);
      const b = $('pv-act-sync');
      if (bene && b) { b.classList.add('pv-fatto'); setTimeout(() => b.classList.remove('pv-fatto'), 1500); }
    }).observe(dot, { attributes: true, attributeFilter: ['class'] });
  }

  // ---------------------------------------------------------------------------
  // Accesso: l'ugello stampa il marchio, poi lo schermo si apre sull'officina
  // ---------------------------------------------------------------------------
  function stampaMarchio() {
    const svg = document.querySelector('.pv-lock-mark svg.pv-mark');
    if (!svg || !pieno()) return;
    const strati = [...svg.querySelectorAll('.pv-mark-layer')];
    if (!strati.length) return;
    let u = svg.querySelector('.pv-mark-ugello');
    if (!u) {
      u = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      u.setAttribute('class', 'pv-mark-ugello');
      u.setAttribute('r', '1.7');
      svg.appendChild(u);
    }
    const PASSO = 105;
    const INIZIO = 260;
    const tot = INIZIO + strati.length * PASSO + 420;
    const k = [];
    strati.forEach((s, i) => {
      const x = +s.getAttribute('x');
      const y = +s.getAttribute('y') + 0.4;
      const w = +s.getAttribute('width');
      const t = INIZIO + i * PASSO;
      k.push({ offset: t / tot, transform: `translate(${x}px,${y}px)`, opacity: 1 }, { offset: (t + PASSO * 0.9) / tot, transform: `translate(${x + w}px,${y}px)`, opacity: 1 });
    });
    const ult = k[k.length - 1].transform;
    k.push({ offset: 1, transform: ult.replace(/,([\d.]+)px/, (_, y) => `,${+y - 11}px`), opacity: 0 });
    k.unshift({ offset: 0, transform: k[0].transform, opacity: 0 });
    anima(u, k, { duration: tot, easing: 'linear' });
  }

  function agganciaBlocco() {
    const lock = $('lock-screen');
    if (!lock) return;
    let chiuso = !lock.classList.contains('hidden');
    if (chiuso) stampaMarchio();
    new MutationObserver(() => {
      const ora = !lock.classList.contains('hidden');
      if (ora === chiuso) return;
      chiuso = ora;
      if (ora) { setTimeout(stampaMarchio, 0); return; }
      if (!acceso()) return;
      const nav = $('main-nav-tabs');
      if (mqPhone.matches) anima(nav, [{ translate: '0 140%' }, { translate: '0 0' }], { duration: 620, delay: 120, easing: MOLLA, fill: 'backwards' });
      const sec = document.querySelector('.view-section:not(.hidden)');
      anima(sec, [{ opacity: 0, scale: '.965' }, { opacity: 1, scale: '1' }], { duration: 520, delay: 60, easing: ESCE, fill: 'backwards' });
      setTimeout(presentaDashboard, 160);
    }).observe(lock, { attributes: true, attributeFilter: ['class'] });
    const err = $('lock-error');
    if (err) new MutationObserver(() => {
      if (!err.textContent.trim()) return;
      const card = lock.querySelector('.lock-card');
      card.classList.remove('pv-scuoti');
      void card.offsetWidth;
      card.classList.add('pv-scuoti');
    }).observe(err, { childList: true, characterData: true, subtree: true });
  }

  // ---------------------------------------------------------------------------
  // Telefono e tablet: finestre e pannelli seguono il dito
  // ---------------------------------------------------------------------------
  function agganciaFogli() {
    const premi = (el, sel) => { const b = el.querySelector(sel); if (b) b.click(); };
    const foglio = (el) => getComputedStyle(el).position === 'fixed';
    // Le finestre: in basso dall'intestazione o da un contenuto già in cima, a destra dal bordo
    M.foglio({
      sel: '.modal-backdrop > .modal:not(.pv-workspace-sheet)', giu: true, bordo: true, quando: () => mqPhone.matches,
      velo: (el) => el.parentElement, chiudi: (el) => premi(el, '.modal-header [data-close-modal], .modal-header #btn-close-v3d, [data-close-modal], #confirm-cancel-btn')
    });
    // Le pagine intere (scheda del progetto, pezzo su misura) si chiudono solo dal bordo: in basso scorrono
    M.foglio({
      sel: '.drawer-backdrop > .drawer-sheet, .pv-workspace-modal > .modal', bordo: true, quando: () => mqPhone.matches,
      chiudi: (el) => premi(el, '#btn-editor-close-top, .modal-header [data-close-modal], .pv-back-btn')
    });
    M.foglio({ sel: '.pv-sheet-backdrop > .pv-sheet', giu: true, quando: () => mqPhone.matches, chiuso: (el) => !el.parentElement.classList.contains('pv-open'), velo: (el) => el.parentElement, chiudi: (el) => el.parentElement.click() });
    M.foglio({ sel: '.banco > .lato', giu: true, bordo: true, quando: foglio, velo: (el) => $(el.parentElement.id + '-velo'), chiudi: (el) => premi(el, '.lato-chiudi') });
    M.foglio({ sel: '.fil-detail', giu: true, bordo: true, quando: foglio, velo: () => $('fil-detail-backdrop'), chiudi: (el) => premi(el, '.fd-close') });
    M.foglio({ sel: '.cat-detail-panel', giu: true, quando: foglio, chiudi: (el) => premi(el, '[data-dp-act="close"]') });
    document.querySelectorAll('.modal-backdrop, .drawer-backdrop, .pv-sheet-backdrop, .lato, .fil-detail, .cat-detail-panel').forEach(M.ascolta);
  }

  // ---------------------------------------------------------------------------
  // Computer: una finestra nasce dalla parte del pulsante premuto, e ci torna
  // ---------------------------------------------------------------------------
  let premuto = -1e4;
  document.addEventListener('pointerdown', () => { premuto = performance.now(); }, { capture: true, passive: true });
  function agganciaFinestre() {
    const mira = (el) => {
      if (mqPhone.matches || el.classList.contains('hidden')) return;
      const da = performance.now() - premuto < 900 ? dito : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      el.style.setProperty('--da-x', `${Math.round((da.x - window.innerWidth / 2) * 0.09)}px`);
      el.style.setProperty('--da-y', `${Math.round((da.y - window.innerHeight / 2) * 0.09)}px`);
    };
    const mo = new MutationObserver((l) => { for (const m of l) mira(m.target); });
    document.querySelectorAll('.modal-backdrop, .cmd-backdrop').forEach((el) => mo.observe(el, { attributes: true, attributeFilter: ['class'] }));
  }

  /** Una finestra che cambia contenuto: l'altezza accompagna, il contenuto nuovo arriva dal lato giusto. */
  function cambia(box, fai, contenuto, verso = 1) {
    if (!acceso() || !box || !box.offsetHeight) { fai(); return; }
    const prima = box.offsetHeight;
    fai();
    const dopo = box.offsetHeight;
    if (Math.abs(dopo - prima) > 6) anima(box, [{ height: `${prima}px`, overflow: 'hidden' }, { height: `${dopo}px`, overflow: 'hidden' }], { duration: 300, easing: ESCE });
    const c = typeof contenuto === 'string' ? box.querySelector(contenuto) : contenuto;
    anima(c, [{ opacity: 0, translate: `${24 * verso}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 320, easing: ESCE });
  }

  // ---------------------------------------------------------------------------
  // Avvisi: quando uno arriva o se ne va, gli altri scorrono. Bollini del menu: un colpo quando crescono
  // ---------------------------------------------------------------------------
  function agganciaAvvisi() {
    const box = $('toast-container');
    if (!box) return;
    let posti = new Map();
    const misura = () => new Map([...box.children].map((x) => [x, x.offsetTop]));
    new MutationObserver(() => {
      const ora = misura();
      if (acceso()) for (const [x, y] of ora) if (posti.has(x) && Math.abs(posti.get(x) - y) > 1) anima(x, [{ translate: `0 ${posti.get(x) - y}px` }, { translate: '0 0' }], { duration: 300, easing: ESCE });
      posti = ora;
    }).observe(box, { childList: true });
  }
  function agganciaBollini() {
    for (const id of ['nav-count-parts', 'nav-count-queue', 'nav-count-magazzino']) {
      const b = $(id);
      if (!b) continue;
      let prima = Number(b.textContent) || 0;
      new MutationObserver(() => {
        const ora = Number(b.textContent) || 0;
        if (ora > prima && acceso()) anima(b, [{ scale: '1' }, { scale: '1.45' }, { scale: '1' }], { duration: 420, easing: MOLLA });
        prima = ora;
      }).observe(b, { childList: true, characterData: true, subtree: true });
    }
  }

  // Impostazione "Animazioni"
  function agganciaImpostazione() {
    const s = $('s-animazioni');
    if (!s) return;
    s.value = livello();
    s.addEventListener('change', () => { impostaLivello(s.value); if (s.value === 'complete') festa(); });
  }

  // ---------------------------------------------------------------------------
  // Avvio
  // ---------------------------------------------------------------------------
  window.PVMotion = { pieno, acceso, rullo, livello, impostaLivello, cambioVista, flip, pannello, cambia, festa, tema, agganciaTutti, aggiorna };

  document.addEventListener('load', (e) => { if (e.target && e.target.tagName === 'IMG') stampaFoto(e.target); }, true);
  document.addEventListener('pv:dashboard', () => presentaDashboard());

  function avvia() {
    agganciaNavigazione();
    agganciaTutti();
    agganciaVoli();
    agganciaContatori();
    agganciaSync();
    agganciaBlocco();
    agganciaImpostazione();
    agganciaFogli();
    agganciaFinestre();
    agganciaAvvisi();
    agganciaBollini();
    presentaDashboard();
  }
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', () => setTimeout(avvia, 0));
  else setTimeout(avvia, 0);
})();
