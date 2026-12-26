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

  const MOLLA = 'linear(0,.045,.152,.289,.434,.572,.694,.796,.877,.938,.981,1.01,1.027,1.036,1.038,1.037,1.033,1.027,1.022,1.017,1.012,1.008,1)';
  const ESCE = 'cubic-bezier(.2,.75,.2,1)';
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
        const tutto = Math.abs(prima.p - p) + lungo;
        filo.getAnimations().forEach((x) => x.cancel());
        anima(filo, [
          { transform: T(prima.p), [lato]: `${lungo}px`, easing: 'cubic-bezier(.4,0,.6,1)' },
          { transform: T(min), [lato]: `${tutto}px`, offset: 0.42, easing: ESCE },
          { transform: T(p), [lato]: `${lungo}px` }
        ], { duration: 460 });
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
  // Cambio di vista: il contenuto arriva dal lato della voce scelta
  // ---------------------------------------------------------------------------
  const ORDINE = ['dashboard', 'catalog', 'queue', 'filaments', 'assets', 'settings'];
  function cambioVista(da, a, applica) {
    applica();
    if (!acceso()) return;
    const sec = $('view-' + a);
    const verso = ORDINE.indexOf(a) >= ORDINE.indexOf(da) ? 1 : -1;
    const passo = 26 * verso;
    const lato = window.innerWidth <= 760 ? `${passo}px 0` : `0 ${passo}px`;
    anima(sec, [{ opacity: 0, translate: lato }, { opacity: 1, translate: '0 0' }], { duration: 320, easing: ESCE });
    for (const id of ['pv-bar-title', 'topbar-view-label']) {
      anima($(id), [{ opacity: 0, translate: `0 ${10 * verso}px` }, { opacity: 1, translate: '0 0' }], { duration: 300, easing: ESCE });
    }
    if (a === 'dashboard') presentaDashboard();
    if (a === 'filaments') requestAnimationFrame(avvolgiBobine);
  }

  // Schede dentro una finestra o una vista: scorre solo il contenuto.
  const CONTENUTO = { 'settings-tabs': '.settings-grid', 'editor-main-tabs': '#editor-split-root', 'media-dock-tabs': '', 'asset-mode-tabs': '#assets-files-wrap' };
  function cambioScheda(box, prima, dopo) {
    const sel = CONTENUTO[box.id];
    if (!sel || !prima || !acceso()) return;
    const verso = prima.compareDocumentPosition(dopo) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1;
    anima(document.querySelector(sel), [{ opacity: 0, translate: `${22 * verso}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 280, easing: ESCE });
  }

  // ---------------------------------------------------------------------------
  // Griglie e bacheche: ogni scheda va dal posto vecchio a quello nuovo
  // ---------------------------------------------------------------------------
  function posizioni(box, sel, chiavi) {
    const m = new Map();
    const giu = window.innerHeight + 160;
    for (const el of box.querySelectorAll(sel)) {
      const k = chiavi.map((c) => el.dataset[c]).find(Boolean);
      if (!k) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < -160) continue;
      if (r.top > giu) { if (box.id === 'catalog-grid') break; continue; }
      m.set(k, { el, r });
      if (m.size > 60) break;
    }
    return m;
  }

  // Si chiama prima di ridisegnare; la funzione restituita, dopo.
  function flip(box, sel, chiavi) {
    if (!box || !acceso() || !box.offsetParent) return () => {};
    const prima = posizioni(box, sel, chiavi);
    if (!prima.size) return () => {};
    return () => {
      const dopo = posizioni(box, sel, chiavi);
      let nuovi = 0;
      for (const [k, { el, r }] of dopo) {
        const v = prima.get(k);
        if (v) {
          const dx = v.r.left - r.left;
          const dy = v.r.top - r.top;
          if (Math.abs(dx) < 2 && Math.abs(dy) < 2) continue;
          const lontano = Math.hypot(dx, dy) > 260;
          el.style.zIndex = lontano ? '3' : '';
          const a = anima(el, [{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: lontano ? 620 : 460, easing: MOLLA });
          if (a) a.finished.then(() => { el.style.zIndex = ''; }).catch(() => { /* interrotta da un ridisegno */ });
        } else {
          anima(el, [{ opacity: 0, scale: '.92' }, { opacity: 1, scale: '1' }], { duration: 380, delay: Math.min(nuovi, 9) * 22, easing: ESCE, fill: 'backwards' });
          nuovi++;
        }
      }
    };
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
    document.body.appendChild(v);
    if (arrivo) arrivo.style.visibility = 'hidden';
    const px = (r, raggio) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: raggio });
    const an = anima(v, [px(da, rDa), px(a, rA)], { duration: ms, easing: 'cubic-bezier(.3,.85,.25,1)', fill: 'both' });
    const fine = () => { if (arrivo) arrivo.style.visibility = ''; v.remove(); };
    if (an) an.finished.then(fine).catch(fine); else fine();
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
      v.className = 'pv-volo';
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
  // PIN: l'ugello stampa il marchio, poi lo schermo si apre sull'officina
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
      if (!err.textContent.trim() || document.body.classList.contains('pv-touch')) return;
      const card = lock.querySelector('.lock-card');
      card.classList.remove('pv-scuoti');
      void card.offsetWidth;
      card.classList.add('pv-scuoti');
    }).observe(err, { childList: true, characterData: true, subtree: true });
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
  window.PVMotion = { pieno, acceso, livello, impostaLivello, cambioVista, flip, festa, tema, agganciaTutti, aggiorna };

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
    presentaDashboard();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(avvia, 0));
  else setTimeout(avvia, 0);
})();
