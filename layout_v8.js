// PartVault Studio v8.0.0 — Layout "Banco"
// Comportamenti di impaginazione che il CSS da solo non può dare. Non tocca dati né logica:
//  - Desktop (>1180px): la Scheda Articolo diventa un pannello fisso a destra dell'elenco
//    (elenco + dettaglio). La riga aperta resta evidenziata; ↑/↓ scorrono i ricambi.
//  - Telefono (<=760px): sopra l'elenco Ricambi compare il blocco "Scansiona"
//    (etichetta QR, bobina, colore).
//  - Su ogni dispositivo: body[data-view] riflette la vista attiva.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const mqDesk = window.matchMedia('(min-width: 1181px)');
  const mqPhone = window.matchMedia('(max-width: 760px)');

  const SUMMARY_ID = 'part-summary-modal';
  const VIEWS = ['dashboard', 'catalog', 'queue', 'filaments', 'assets', 'settings'];

  function summaryOpen() {
    const m = $(SUMMARY_ID);
    return !!m && !m.classList.contains('hidden');
  }

  function currentSummaryId() {
    const el = $('psm-id');
    return el ? el.textContent.trim() : '';
  }

  function markCurrentRow() {
    const id = summaryOpen() ? currentSummaryId() : '';
    document.querySelectorAll('#catalog-grid .part-card, #catalog-table-body tr[data-part-id]').forEach((el) => {
      const on = !!id && el.dataset.partId === id;
      if (el.classList.contains('is-current') === on) return;
      el.classList.toggle('is-current', on);
      if (on) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    });
  }

  // Ogni titolo di scheda è raggiungibile con Tab e si apre con Invio o Spazio.
  function enhanceCards() {
    document.querySelectorAll('#catalog-grid .part-card .card-title:not([tabindex])').forEach((t) => {
      t.tabIndex = 0;
      t.setAttribute('role', 'button');
      t.setAttribute('aria-label', 'Apri scheda ' + t.textContent.trim());
    });
    // Colore reale del filamento collegato: un anello sulla miniatura.
    const A = window.PVApp;
    if (!A) return;
    document.querySelectorAll('#catalog-grid .part-card').forEach((card) => {
      const media = card.querySelector('.card-media');
      if (!media) return;
      const part = A.state.parts.find((p) => p.id === card.dataset.partId);
      const fil = part && part.filamentId ? A.findFilamentById(part.filamentId) : null;
      let dot = media.querySelector('.pv-fil-dot');
      if (!fil) { if (dot) dot.remove(); return; }
      if (!dot) { dot = document.createElement('span'); dot.className = 'pv-fil-dot'; media.appendChild(dot); }
      dot.style.setProperty('--c', fil.colorHex || '#6b7280');
      dot.title = `${fil.model || ''} ${fil.type || ''} · ${fil.colorName || ''}`.trim();
    });
  }

  // Modalità guanti: tasti e testi più grandi, contrasto massimo. Resta su questo dispositivo.
  const GLOVES_KEY = 'pv_gloves_mode';
  function applyGloves(on) {
    document.documentElement.classList.toggle('pv-gloves', on);
    const lbl = $('pv-menu-gloves');
    if (lbl) lbl.textContent = on ? 'Accesa' : 'Spenta';
  }
  window.PVGloves = {
    toggle() {
      const on = !document.documentElement.classList.contains('pv-gloves');
      try { localStorage.setItem(GLOVES_KEY, on ? '1' : '0'); } catch { /* storage non disponibile */ }
      applyGloves(on);
    }
  };
  try { applyGloves(localStorage.getItem(GLOVES_KEY) === '1'); } catch { /* storage non disponibile */ }

  // Schermata PIN: il marchio si "stampa" strato per strato (solo con il logo predefinito).
  function animateLockMark() {
    const img = $('lock-logo-img');
    if (!img || !window.PVMark || img.dataset.pvMark) return;
    const src = img.getAttribute('src') || '';
    if (src.startsWith('data:')) return;
    img.dataset.pvMark = '1';
    const wrap = document.createElement('span');
    wrap.className = 'pv-lock-mark';
    wrap.innerHTML = window.PVMark.svg(88);
    img.insertAdjacentElement('afterend', wrap);
    img.classList.add('pv-lock-img-hidden');
    // Se l'officina carica il proprio logo, si torna a mostrare quello.
    new MutationObserver(() => {
      const custom = (img.getAttribute('src') || '').startsWith('data:');
      img.classList.toggle('pv-lock-img-hidden', !custom);
      wrap.hidden = custom;
    }).observe(img, { attributes: true, attributeFilter: ['src'] });
  }

  // Pulsanti a sola icona nella rail desktop: nome accessibile ed etichetta al passaggio.
  function labelRail() {
    const tips = {
      'btn-new-part': 'Nuovo ricambio (N)',
      'btn-showroom-enter': 'Vista Cliente',
      'btn-sync-now': 'Sincronizza con Google Drive',
      'btn-theme-toggle': 'Cambia tema chiaro / scuro',
      'btn-lock-now': 'Blocca con PIN',
    };
    Object.entries(tips).forEach(([id, label]) => {
      const el = $(id);
      if (!el) return;
      el.dataset.tip = label;
      el.setAttribute('aria-label', label);
    });
    const close = document.querySelector('#part-summary-modal .modal-header > [data-close-modal]');
    if (close) close.setAttribute('aria-label', 'Chiudi scheda');
  }

  function syncDetailState() {
    const docked = mqDesk.matches && summaryOpen() && !document.body.classList.contains('client-mode');
    if (document.body.classList.contains('pv-detail-open') !== docked) {
      document.body.classList.toggle('pv-detail-open', docked);
    }
    markCurrentRow();
    if (docked) {
      const cur = document.querySelector('#catalog-grid .part-card.is-current');
      if (cur && typeof cur.scrollIntoView === 'function') {
        const r = cur.getBoundingClientRect();
        if (r.top < 120 || r.bottom > window.innerHeight - 20) cur.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function activeView() {
    for (const v of VIEWS) {
      const sec = $('view-' + v);
      if (sec && !sec.classList.contains('hidden')) return v;
    }
    return 'dashboard';
  }

  function syncView() {
    const v = activeView();
    if (document.body.dataset.view !== v) document.body.dataset.view = v;
    // Il pannello dettaglio appartiene al catalogo: uscendo dalla vista si chiude.
    if (v !== 'catalog' && mqDesk.matches && summaryOpen()) {
      $(SUMMARY_ID).classList.add('hidden');
    }
  }

  function stepSelection(dir) {
    const cards = [...document.querySelectorAll('#catalog-grid .part-card')];
    if (!cards.length) return false;
    const idx = cards.findIndex((c) => c.classList.contains('is-current'));
    const next = cards[Math.min(cards.length - 1, Math.max(0, idx + dir))];
    if (!next || next === cards[idx]) return false;
    const target = next.querySelector('.card-title') || next;
    target.click();
    return true;
  }

  function bindKeys() {
    document.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('pv-detail-open')) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"]'))) return;
      const otherOverlay = document.querySelector('.modal-backdrop:not(.hidden):not(#' + SUMMARY_ID + '), .drawer-backdrop:not(.hidden), .cmd-backdrop:not(.hidden), .lightbox:not(.hidden)');
      if (otherOverlay) return;
      if (stepSelection(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
    });
  }

  function buildScanHero() {
    if ($('pv-scan-hero')) return;
    const anchor = $('pv-hero');
    if (!anchor) return;
    const wrap = document.createElement('section');
    wrap.id = 'pv-scan-hero';
    wrap.setAttribute('aria-label', 'Scansione rapida');
    wrap.innerHTML = `
      <button type="button" class="pv-scan-hero-main" data-scan="qr">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/></svg>
        <span class="pv-scan-hero-text"><strong>Scansiona</strong><small>Etichetta QR di un ricambio</small></span>
      </button>
      <button type="button" class="pv-scan-hero-alt" data-scan="spoolrec">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg>
        <span>Bobina</span>
      </button>
      <button type="button" class="pv-scan-hero-alt" data-scan="colormatch">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>
        <span>Colore</span>
      </button>`;
    anchor.insertAdjacentElement('afterend', wrap);
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-scan]');
      if (!b) return;
      const kind = b.dataset.scan;
      if (kind === 'qr') {
        if (window.PVScanActions && window.PVScanActions.qr) window.PVScanActions.qr();
        else { const item = $('pv-nav-scan-center'); if (item) item.click(); }
      } else if (kind === 'spoolrec') {
        if (window.PVScanActions && window.PVScanActions.spool) window.PVScanActions.spool();
        else if (window.PVSpoolRecognizer) window.PVSpoolRecognizer.open({ tab: 'local' });
      } else if (kind === 'colormatch') {
        if (window.PVScanActions && window.PVScanActions.color) window.PVScanActions.color();
      }
    });
  }

  function init() {
    const modal = $(SUMMARY_ID);
    if (modal) new MutationObserver(syncDetailState).observe(modal, { attributes: true, attributeFilter: ['class'] });
    const psmId = $('psm-id');
    if (psmId) new MutationObserver(markCurrentRow).observe(psmId, { childList: true, characterData: true, subtree: true });
    ['catalog-grid', 'catalog-table-body'].forEach((id) => {
      const el = $(id);
      if (el) new MutationObserver(() => { enhanceCards(); markCurrentRow(); }).observe(el, { childList: true });
    });
    const grid = $('catalog-grid');
    if (grid) {
      grid.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const t = e.target.closest('.card-title[role="button"]');
        if (!t) return;
        e.preventDefault();
        t.click();
      });
    }
    labelRail();
    enhanceCards();
    animateLockMark();
    if (window.PVApp) window.PVApp.onChange(enhanceCards);
    else setTimeout(() => { if (window.PVApp) window.PVApp.onChange(enhanceCards); }, 300);
    VIEWS.forEach((v) => {
      const sec = $('view-' + v);
      if (sec) new MutationObserver(syncView).observe(sec, { attributes: true, attributeFilter: ['class'] });
    });
    new MutationObserver(syncDetailState).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const onMq = () => { syncDetailState(); if (mqPhone.matches) buildScanHero(); };
    if (mqDesk.addEventListener) { mqDesk.addEventListener('change', onMq); mqPhone.addEventListener('change', onMq); }
    bindKeys();
    syncView();
    syncDetailState();
    // pwa.js costruisce #pv-hero all'avvio: attende un tick prima di agganciarsi.
    setTimeout(() => { if (mqPhone.matches) buildScanHero(); }, 0);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
