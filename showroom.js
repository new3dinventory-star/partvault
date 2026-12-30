// PartVault Studio v9.1.0 — Vista Cliente "Vetrina"
// Quando la Vista Cliente è attiva, l'app lascia il posto a un catalogo pensato per chi compra:
// foto, compatibilità, materiale, misure, prezzo e disponibilità. Niente codici interni di stato,
// costi, margini, giacenze in pezzi, note d'officina, revisioni o file CAD.
// Il cliente può comporre una richiesta e inviarla (condivisione, WhatsApp o copia).
// Si esce solo con la password, dal pulsante "Esci" (stessa procedura di sempre).
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ui = { brand: '', model: '', q: '', basket: new Map(), openId: null, built: false };

  const A = () => window.PVApp;

  function material(p) { return p.material || p.recommendedMaterial || ''; }
  function availability(p) {
    const a = A();
    if (a.hasStockTracking(p) && (Number(p.stock) || 0) > 0) return { key: 'now', label: 'Disponibile subito' };
    return { key: 'order', label: 'Su ordinazione' };
  }
  function price(p) {
    const v = p.price;
    return v !== '' && v !== null && v !== undefined && !isNaN(Number(v)) && Number(v) > 0 ? A().formatMoney(v) : 'Prezzo su richiesta';
  }
  const T = window.PVAttrezzi;
  // L'attrezzo che il cliente sta cercando viene per primo; gli altri si contano
  function compat(p, n = 1) {
    const { primo, altri } = T.inTesta(p, ui.brand, ui.model);
    return primo ? T.testo([primo].concat(altri), n) : '';
  }
  async function coverUrl(p) {
    const photos = (p.photos || []).slice().sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));
    for (const ph of photos) {
      const u = await A().getPhotoUrl(ph.id);
      if (u) return u;
    }
    return '';
  }
  function company() {
    const s = A().state.settings || {};
    return { name: s.companyName || 'PartVault Studio', logo: s.customLogo || 'icons/icon-192.png' };
  }

  // ---------- Struttura ----------
  function build() {
    if (ui.built) return;
    ui.built = true;
    const el = document.createElement('div');
    el.id = 'pv-showroom';
    el.className = 'hidden';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Catalogo');
    el.innerHTML = `
      <header class="sr-bar">
        <div class="sr-brand"><img id="sr-logo" alt=""><strong id="sr-company"></strong></div>
        <label class="sr-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="sr-q" type="search" placeholder="Cerca un prodotto o una marca" autocomplete="off" aria-label="Cerca nel catalogo">
        </label>
        <button type="button" class="sr-basket-btn" id="sr-basket-open" aria-label="La tua richiesta">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11l-1.5 9h-11z"/><path d="M9 6 8 3H4"/><circle cx="10" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/></svg>
          <span>Richiesta</span><b id="sr-basket-count">0</b>
        </button>
        <button type="button" class="sr-exit" id="sr-exit" title="Torna all'officina (serve la password)">Esci</button>
      </header>
      <main class="sr-main">
        <section class="sr-intro">
          <h1>Ricambi stampati in 3D</h1>
          <p id="sr-intro-sub"></p>
        </section>
        <nav class="sr-chips" id="sr-brands" aria-label="Filtra per marca"></nav>
        <nav class="sr-chips sr-chips-sub" id="sr-models" aria-label="Filtra per modello"></nav>
        <p class="sr-count" id="sr-count" aria-live="polite"></p>
        <div class="sr-grid" id="sr-grid"></div>
        <div class="sr-empty hidden" id="sr-empty">
          <h2>Nessun ricambio trovato</h2>
          <p>Prova con un'altra parola o togli il filtro marca. Se il pezzo non c'è, chiedilo: lo possiamo progettare.</p>
        </div>
      </main>

      <div class="sr-sheet-back hidden" id="sr-detail" role="dialog" aria-modal="true" aria-labelledby="sr-d-name">
        <article class="sr-detail">
          <button type="button" class="sr-close" data-sr-close aria-label="Chiudi">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
          <div class="sr-d-media">
            <div class="sr-d-photo" id="sr-d-photo"></div>
            <div class="sr-d-thumbs" id="sr-d-thumbs"></div>
          </div>
          <div class="sr-d-info">
            <p class="sr-d-compat" id="sr-d-compat"></p>
            <h2 id="sr-d-name"></h2>
            <p class="sr-d-avail" id="sr-d-avail"></p>
            <p class="sr-d-price" id="sr-d-price"></p>
            <p class="sr-d-desc" id="sr-d-desc"></p>
            <dl class="sr-d-specs" id="sr-d-specs"></dl>
            <div class="sr-d-add">
              <div class="sr-qty" role="group" aria-label="Quantità">
                <button type="button" data-sr-qty="-1" aria-label="Uno in meno">−</button>
                <output id="sr-d-qty">1</output>
                <button type="button" data-sr-qty="1" aria-label="Uno in più">+</button>
              </div>
              <button type="button" class="sr-btn sr-btn-primary" id="sr-d-add">Aggiungi alla richiesta</button>
            </div>
            <div class="sr-d-more">
              <button type="button" class="sr-btn" id="sr-d-3d">Vedi in 3D</button>
              <button type="button" class="sr-btn" id="sr-d-pdf">Scheda PDF</button>
              <button type="button" class="sr-btn" id="sr-d-share">Condividi</button>
            </div>
          </div>
        </article>
      </div>

      <div class="sr-sheet-back hidden" id="sr-basket" role="dialog" aria-modal="true" aria-labelledby="sr-b-title">
        <aside class="sr-basket">
          <header><h2 id="sr-b-title">La tua richiesta</h2>
            <button type="button" class="sr-close" data-sr-close aria-label="Chiudi"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
          </header>
          <ul id="sr-b-list"></ul>
          <p class="sr-b-empty" id="sr-b-empty">Non hai ancora scelto nessun ricambio. Aprine uno e premi "Aggiungi alla richiesta".</p>
          <footer>
            <p class="sr-b-total" id="sr-b-total"></p>
            <p class="sr-b-note">Prezzi indicativi, confermati dall'officina con il preventivo.</p>
            <button type="button" class="sr-btn sr-btn-primary" id="sr-b-send">Invia la richiesta</button>
            <button type="button" class="sr-btn" id="sr-b-copy">Copia il testo</button>
          </footer>
        </aside>
      </div>`;
    document.body.appendChild(el);
    bind(el);
  }

  // ---------- Elenco ----------
  function visibleParts() {
    const q = ui.q.trim().toLowerCase();
    return A().clientParts().filter((p) => {
      if (!T.vaBene(p, ui.brand, ui.model)) return false;
      if (!q) return true;
      return [p.name, p.brand, p.model, T.ricerca(p), p.dimensions, p.clientNotes].filter(Boolean).join(' ').toLowerCase().includes(q);
    }).sort((a, b) => String(a.brand || '').localeCompare(String(b.brand || '')) || String(a.name || '').localeCompare(String(b.name || '')));
  }

  function renderChips() {
    const all = A().clientParts();
    const brands = T.marche(all);
    $('sr-brands').innerHTML = [`<button type="button" class="sr-chip${!ui.brand ? ' is-on' : ''}" data-brand="">Tutte le marche</button>`]
      .concat(brands.map((b) => `<button type="button" class="sr-chip${ui.brand === b ? ' is-on' : ''}" data-brand="${esc(b)}">${esc(b)}</button>`)).join('');
    const models = ui.brand ? T.modelli(all, ui.brand) : [];
    $('sr-models').innerHTML = models.length > 1
      ? [`<button type="button" class="sr-chip${!ui.model ? ' is-on' : ''}" data-model="">Tutti i modelli</button>`]
        .concat(models.map((m) => `<button type="button" class="sr-chip${ui.model === m ? ' is-on' : ''}" data-model="${esc(m)}">${esc(m)}</button>`)).join('')
      : '';
  }

  let renderSeq = 0;
  async function renderGrid() {
    const seq = ++renderSeq;
    const list = visibleParts();
    const n = A().clientParts().length;
    const customSub = (A().state.settings && A().state.settings.catalogSubtitle || '').trim();
    $('sr-intro-sub').textContent = customSub || `${n} ${n === 1 ? 'prodotto' : 'prodotti'} progettati e stampati in 3D su misura.`;
    $('sr-count').textContent = ui.q || ui.brand ? `${list.length} ${list.length === 1 ? 'risultato' : 'risultati'}` : '';
    $('sr-empty').classList.toggle('hidden', list.length > 0);
    const grid = $('sr-grid');
    grid.innerHTML = list.map((p) => {
      const av = availability(p);
      const specs = p.dimensions || '';
      return `<article class="sr-card" data-id="${esc(p.id)}">
        <button type="button" class="sr-card-hit" data-open="${esc(p.id)}" aria-label="${esc(p.name)}"></button>
        <div class="sr-card-photo" data-photo="${esc(p.id)}"><span class="sr-card-ph" aria-hidden="true"></span></div>
        <div class="sr-card-body">
          ${compat(p) ? `<p class="sr-card-compat">Per ${esc(compat(p))}</p>` : ''}
          <h3>${esc(p.name)}</h3>
          ${specs ? `<p class="sr-card-specs">${esc(specs)}</p>` : ''}
          <div class="sr-card-foot">
            <strong class="sr-card-price">${esc(price(p))}</strong>
            <span class="sr-avail is-${av.key}">${esc(av.label)}</span>
          </div>
        </div>
      </article>`;
    }).join('');
    for (const p of list) {
      const u = await coverUrl(p);
      if (seq !== renderSeq) return;
      const box = grid.querySelector(`[data-photo="${CSS.escape(p.id)}"]`);
      if (box && u) box.innerHTML = `<img src="${esc(u)}" alt="" loading="lazy">`;
    }
  }

  function render() {
    if (!document.body.classList.contains('client-mode')) return;
    const c = company();
    $('sr-logo').src = c.logo;
    $('sr-company').textContent = c.name;
    renderChips();
    renderGrid();
    renderBasket();
  }

  // ---------- Scheda prodotto ----------
  async function openDetail(id) {
    const p = A().clientParts().find((x) => x.id === id);
    if (!p) return;
    ui.openId = id;
    const av = availability(p);
    $('sr-d-compat').textContent = compat(p) ? `Va bene per ${compat(p, 9)}` : '';
    $('sr-d-name').textContent = p.name || 'Ricambio';
    $('sr-d-avail').className = `sr-d-avail sr-avail is-${av.key}`;
    $('sr-d-avail').textContent = av.label;
    $('sr-d-price').textContent = price(p);
    $('sr-d-desc').textContent = p.clientNotes || '';
    $('sr-d-desc').classList.toggle('hidden', !p.clientNotes);
    const rows = [
      ['Marca', p.brand],
      ['Modello / linea', p.model],
      ['Va bene anche per', T.testo(T.altri(p))],
      ['Dimensioni', p.dimensions]
    ].filter((r) => r[1]);
    $('sr-d-specs').innerHTML = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    $('sr-d-qty').textContent = String(ui.basket.get(id) || 1);
    $('sr-d-add').textContent = ui.basket.has(id) ? 'Aggiorna la richiesta' : 'Aggiungi alla richiesta';
    $('sr-d-3d').classList.toggle('hidden', !A().getFirst3DFileRef(p));
    $('sr-d-share').classList.toggle('hidden', !window.PVClientCardShare);

    const photoBox = $('sr-d-photo');
    const thumbs = $('sr-d-thumbs');
    photoBox.innerHTML = '<span class="sr-card-ph" aria-hidden="true"></span>';
    thumbs.innerHTML = '';
    showSheet('sr-detail');
    const photos = (p.photos || []).slice().sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));
    const urls = [];
    for (const ph of photos) { const u = await A().getPhotoUrl(ph.id); if (u) urls.push(u); }
    if (ui.openId !== id) return;
    if (urls.length) photoBox.innerHTML = `<img src="${esc(urls[0])}" alt="${esc(p.name)}">`;
    if (urls.length > 1) {
      thumbs.innerHTML = urls.map((u, i) => `<button type="button" class="${i === 0 ? 'is-on' : ''}" data-src="${esc(u)}" aria-label="Foto ${i + 1}"><img src="${esc(u)}" alt=""></button>`).join('');
    }
  }

  // ---------- Richiesta ----------
  function basketText() {
    const parts = A().clientParts();
    const lines = [...ui.basket.entries()].map(([id, qty]) => {
      const p = parts.find((x) => x.id === id);
      if (!p) return '';
      return `• ${qty} × ${p.name}${compat(p) ? ' (' + compat(p) + ')' : ''}${p.dimensions ? ' · ' + p.dimensions : ''} — ${price(p)}`;
    }).filter(Boolean);
    return `Richiesta ricambi a ${company().name}\n\n${lines.join('\n')}\n\nGrazie, attendo il preventivo.`;
  }

  function renderBasket() {
    const parts = A().clientParts();
    let count = 0, total = 0, allPriced = true;
    const items = [...ui.basket.entries()].map(([id, qty]) => {
      const p = parts.find((x) => x.id === id);
      if (!p) return '';
      count += qty;
      const v = Number(p.price);
      if (v > 0) total += v * qty; else allPriced = false;
      return `<li>
        <div><strong>${esc(p.name)}</strong><small>${esc([compat(p), price(p)].filter(Boolean).join(' · '))}</small></div>
        <div class="sr-qty sr-qty-sm" role="group" aria-label="Quantità ${esc(p.name)}">
          <button type="button" data-b-qty="-1" data-id="${esc(id)}" aria-label="Uno in meno">−</button>
          <output>${qty}</output>
          <button type="button" data-b-qty="1" data-id="${esc(id)}" aria-label="Uno in più">+</button>
        </div>
      </li>`;
    }).join('');
    $('sr-b-list').innerHTML = items;
    $('sr-b-empty').classList.toggle('hidden', ui.basket.size > 0);
    $('sr-b-send').disabled = ui.basket.size === 0;
    $('sr-b-copy').disabled = ui.basket.size === 0;
    $('sr-b-total').textContent = ui.basket.size ? `Totale indicativo ${A().formatMoney(total)}${allPriced ? '' : ' + voci su richiesta'}` : '';
    $('sr-basket-count').textContent = String(count);
    $('sr-basket-open').classList.toggle('has-items', count > 0);
  }

  async function sendBasket() {
    const text = basketText();
    const waDigits = String((A().state.settings && A().state.settings.whatsappNumber) || '').replace(/[^0-9]/g, '');
    if (waDigits) {
      window.open('https://wa.me/' + waDigits + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
      return;
    }
    if (navigator.share) {
      try { await navigator.share({ title: 'Richiesta ricambi', text }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
    }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }

  async function copyBasket() {
    try {
      await navigator.clipboard.writeText(basketText());
      $('sr-b-copy').textContent = 'Testo copiato';
      setTimeout(() => { $('sr-b-copy').textContent = 'Copia il testo'; }, 1800);
    } catch { /* clipboard negata */ }
  }

  // ---------- Fogli ----------
  let lastFocus = null;
  function showSheet(id) {
    lastFocus = document.activeElement;
    $(id).classList.remove('hidden');
    const f = $(id).querySelector('[data-sr-close]');
    if (f) setTimeout(() => f.focus(), 30);
  }
  function hideSheets() {
    ['sr-detail', 'sr-basket'].forEach((id) => $(id).classList.add('hidden'));
    ui.openId = null;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function bind(el) {
    let t = null;
    $('sr-q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { ui.q = e.target.value; renderGrid(); }, 120); });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button, [data-open]');
      if (!b) {
        if (e.target.classList.contains('sr-sheet-back')) hideSheets();
        return;
      }
      if (b.hasAttribute('data-brand')) { ui.brand = b.dataset.brand; ui.model = ''; renderChips(); renderGrid(); }
      else if (b.hasAttribute('data-model')) { ui.model = b.dataset.model; renderChips(); renderGrid(); }
      else if (b.dataset.open) openDetail(b.dataset.open);
      else if (b.hasAttribute('data-sr-close')) hideSheets();
      else if (b.dataset.srQty) {
        const o = $('sr-d-qty');
        o.textContent = String(Math.max(1, Math.min(999, (Number(o.textContent) || 1) + Number(b.dataset.srQty))));
      } else if (b.id === 'sr-d-add') {
        ui.basket.set(ui.openId, Number($('sr-d-qty').textContent) || 1);
        renderBasket();
        b.textContent = 'Aggiunto alla richiesta';
        setTimeout(() => hideSheets(), 450);
      } else if (b.dataset.bQty) {
        const id = b.dataset.id;
        const next = (ui.basket.get(id) || 0) + Number(b.dataset.bQty);
        if (next <= 0) ui.basket.delete(id); else ui.basket.set(id, next);
        renderBasket();
      } else if (b.dataset.src) {
        $('sr-d-photo').innerHTML = `<img src="${esc(b.dataset.src)}" alt="">`;
        $('sr-d-thumbs').querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x === b));
      }
      else if (b.id === 'sr-d-3d') A().open3D(ui.openId);
      else if (b.id === 'sr-d-pdf') A().printClientSheet(ui.openId);
      else if (b.id === 'sr-d-share') { if (window.PVClientCardShare) window.PVClientCardShare.open(ui.openId); }
      else if (b.id === 'sr-basket-open') { renderBasket(); showSheet('sr-basket'); }
      else if (b.id === 'sr-b-send') sendBasket();
      else if (b.id === 'sr-b-copy') copyBasket();
      else if (b.id === 'sr-exit') A().exitClientMode();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !document.body.classList.contains('client-mode')) return;
      if (!$('sr-detail').classList.contains('hidden') || !$('sr-basket').classList.contains('hidden')) {
        const overlayAbove = document.querySelector('.modal-backdrop:not(.hidden), .lightbox:not(.hidden)');
        if (overlayAbove) return;
        e.stopPropagation();
        hideSheets();
      }
    }, true);
  }

  function sync() {
    const on = document.body.classList.contains('client-mode');
    build();
    $('pv-showroom').classList.toggle('hidden', !on);
    // L'app sotto la vetrina non deve ricevere né focus né tocchi.
    const shell = document.querySelector('.app-shell');
    if (shell) shell.inert = on;
    if (on) render();
    else { hideSheets(); ui.basket.clear(); ui.q = ''; ui.brand = ''; ui.model = ''; const q = $('sr-q'); if (q) q.value = ''; }
  }

  function init() {
    let was = null;
    new MutationObserver(() => {
      const on = document.body.classList.contains('client-mode');
      if (on !== was) { was = on; sync(); }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const wait = () => {
      if (!window.PVApp) { setTimeout(wait, 50); return; }
      window.PVApp.onChange(() => { if (document.body.classList.contains('client-mode')) render(); });
      was = document.body.classList.contains('client-mode');
      sync();
    };
    wait();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
