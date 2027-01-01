/*
 * PartVault Studio — il computer (v11.5.0)
 *
 * Quello che si può fare solo con un mouse, una tastiera e il dettaglio di fianco all'elenco:
 *   - frecce: con un dettaglio aperto scorrono l'elenco, in ogni sezione; nei menu scorrono le voci
 *   - la riga scelta ha un filo d'oro, che scorre dalla vecchia alla nuova; il dettaglio cambia dal lato giusto
 *   - lo sfondo sotto il mouse segue la riga invece di accendersi e spegnersi
 *   - un ordine consegnato va a finire nello Storico, e si vede
 *
 * Non tocca dati: legge quello che gli altri file hanno disegnato. I movimenti passano da moto.js.
 */
(() => {
  'use strict';
  const M = window.PVMoto;
  const largo = window.matchMedia('(min-width: 1181px)');
  const mouse = window.matchMedia('(hover: hover)');
  const $ = (id) => document.getElementById(id);

  // Ogni elenco con il dettaglio di fianco: le righe, quella scelta e il pannello
  const ELENCHI = [
    { righe: '#queue-list .ord-riga', scelta: 'is-aperta', lato: '#ord-banco .lato', chiave: 'ordine' },
    { righe: '#mag-pezzi .riga-pezzo', scelta: 'is-aperta', lato: '#mag-banco .lato', chiave: 'partId' },
    { righe: '#view-filaments .fs-card', scelta: 'is-selected', lato: '#fil-detail', chiave: 'groupKey' },
    { righe: '#catalog-grid .part-card, #catalog-table-body tr[data-part-id]', scelta: 'is-detail-active', lato: '#catalog-detail-panel', chiave: 'partId', progetti: true }
  ];
  const visibile = (el) => !!el && el.getClientRects().length > 0;
  const righeDi = (e) => [...document.querySelectorAll(e.righe)].filter(visibile);

  // ---------------------------------------------------------------- il filo d'oro e il dettaglio che cambia
  function segui(e) {
    const lato = document.querySelector(e.lato);
    if (!lato) return;
    let prima = null; // { chiave, aperto }
    const guarda = () => {
      const aperto = visibile(lato);
      const riga = aperto ? righeDi(e).find((r) => r.classList.contains(e.scelta)) : null;
      const ora = riga ? riga.dataset[e.chiave] : null;
      const era = prima;
      prima = ora ? { chiave: ora } : null;
      if (!ora || !era || era.chiave === ora || !largo.matches || M.fermo()) return;
      const vecchia = righeDi(e).find((r) => r.dataset[e.chiave] === era.chiave);
      const a = riga.getBoundingClientRect();
      const da = vecchia ? vecchia.getBoundingClientRect() : null;
      const verso = !da || a.top > da.top || (a.top === da.top && a.left > da.left) ? 1 : -1;
      // Non riparte da bianco: scorrendo con le frecce il pannello lampeggerebbe. I progetti hanno già la foto che vola.
      if (!e.progetti) [...lato.children].forEach((x, i) => M.anima(x, [{ opacity: 0.3, translate: `0 ${(9 + i * 3) * verso}px` }, { opacity: 1, translate: '0 0' }], { duration: 260 + i * 24, easing: M.ESCE }));
      if (!da || !riga.matches('.ord-riga, tr')) return;
      const dy = da.top - a.top;
      if (Math.abs(dy) > innerHeight) return;
      const chi = riga.matches('tr') ? riga.cells[0] : riga;
      chi.style.zIndex = '3'; // salendo passerebbe sotto alle righe che vengono dopo
      const { punti, ms } = M.molla(1, 0, 0, { k: 300, c: 30 });
      M.finita(chi.animate(punti.map((p) => ({ transform: `translateY(${(dy * p).toFixed(1)}px)` })), { duration: ms, easing: 'linear', pseudoElement: '::before' }), () => { chi.style.zIndex = ''; });
    };
    new MutationObserver(guarda).observe(lato, { childList: true, attributes: true, attributeFilter: ['class'] });
  }

  // ---------------------------------------------------------------- frecce
  const SCRIVE = 'input, textarea, select, [contenteditable="true"]';
  const COPERTO = '.modal-backdrop:not(.hidden), .drawer-backdrop:not(.hidden), .cmd-backdrop:not(.hidden), .lightbox:not(.hidden), #pwa-scan:not(.hidden)';
  /** La riga accanto: su e giù per posto, sinistra e destra una alla volta. In una griglia "giù" è quella sotto. */
  function accanto(righe, ora, tasto) {
    const i = righe.indexOf(ora);
    if (tasto === 'ArrowRight') return righe[i + 1];
    if (tasto === 'ArrowLeft') return righe[i - 1];
    const o = ora.getBoundingClientRect();
    const giu = tasto === 'ArrowDown';
    let meglio = null;
    let dist = Infinity;
    for (const r of righe) {
      if (r === ora) continue;
      const q = r.getBoundingClientRect();
      const dy = giu ? q.top - o.top : o.top - q.top;
      if (dy < 4) continue;
      const d = dy * 4 + Math.abs(q.left - o.left);
      if (d < dist) { dist = d; meglio = r; }
    }
    return meglio;
  }
  function apri(e, r) {
    const t = e.progetti ? r.querySelector('.card-title') || r.querySelector('.cella-pezzo, td') || r : r;
    t.click();
    requestAnimationFrame(() => {
      const nuova = righeDi(e).find((x) => x.classList.contains(e.scelta));
      if (!nuova) return;
      const q = nuova.getBoundingClientRect();
      if (q.top < 96 || q.bottom > innerHeight - 16) nuova.scrollIntoView({ block: 'nearest', behavior: M.fermo() ? 'auto' : 'smooth' });
    });
  }
  function frecce(ev) {
    if (!/^Arrow(Up|Down|Left|Right)$/.test(ev.key) || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.defaultPrevented) return;
    const menu = [$('pv-fil-menu'), ...document.querySelectorAll('.pv-popover-menu:not(.hidden)')].find(visibile);
    if (menu) {
      const voci = [...menu.querySelectorAll('button, a')].filter((x) => visibile(x) && !x.disabled);
      const i = voci.indexOf(document.activeElement);
      const v = ev.key === 'ArrowDown' ? voci[(i + 1) % voci.length] : ev.key === 'ArrowUp' ? voci[(i <= 0 ? voci.length : i) - 1] : null;
      if (v) { ev.preventDefault(); v.focus(); }
      return;
    }
    if (!largo.matches || (ev.target.closest && ev.target.closest(SCRIVE + ', canvas, [role="slider"]' + (/Left|Right/.test(ev.key) ? ', [role="tablist"]' : ''))) || document.querySelector(COPERTO)) return;
    const e = ELENCHI.find((x) => visibile(document.querySelector(x.lato)));
    if (!e) return;
    const righe = righeDi(e);
    const ora = righe.find((r) => r.classList.contains(e.scelta));
    if (!ora) return;
    const griglia = ora.matches('.fs-card, .part-card');
    if (!griglia && /Left|Right/.test(ev.key)) return;
    const r = accanto(righe, ora, ev.key);
    if (!r) return;
    ev.preventDefault();
    apri(e, r);
  }

  // ---------------------------------------------------------------- lo sfondo che segue il mouse
  // Una lastra sola per elenco, sopra le righe e trasparente ai clic. Sta fuori dal conto delle righe.
  const SCIE = [
    ['.ord-riga', '.ord-elenco'], ['.queue-card.lavoro', '.corsia-righe'], ['.mov-voce-r', '.mov-registro'],
    ['.tavola tbody tr:not(.ft-dentro):not(.pv-altri)', '.foglio'], ['.pv-fil-menu-item', '.pv-fil-menu'], ['.pv-popover-item', '.pv-popover-menu']
  ];
  const RIGHE = SCIE.map((x) => x[0]).join(',');
  let scia = null;   // quella accesa
  let sotto = null;  // la riga che copre
  function spegni() {
    if (scia) scia.classList.add('spenta');
    scia = null;
    sotto = null;
    cambia.disconnect();
  }
  function poggia() {
    const box = scia.parentElement;
    const b = box.getBoundingClientRect();
    const r = sotto.getBoundingClientRect();
    scia.style.cssText = `width:${r.width}px;height:${r.height}px;transform:translate(${r.left - b.left - box.clientLeft + box.scrollLeft}px,${r.top - b.top - box.clientTop + box.scrollTop}px);border-radius:${getComputedStyle(sotto).borderRadius}`;
  }
  // Con un clic si apre il dettaglio e la riga si stringe, col mouse fermo: la lastra la segue subito (v11.6.1)
  const cambia = new ResizeObserver(() => {
    if (!scia) return;
    if (!scia.isConnected || !sotto.isConnected) { spegni(); return; }
    scia.classList.add('ferma');
    poggia();
    void scia.offsetWidth;
    scia.classList.remove('ferma');
  });
  function insegui(ev) {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    const riga = ev.target.closest && ev.target.closest(RIGHE);
    if (riga === sotto && scia && scia.isConnected) return;
    if (!riga || !document.documentElement.classList.contains('con-scia')) { spegni(); return; }
    const box = riga.closest(SCIE.find(([r]) => riga.matches(r))[1]);
    if (!box) { spegni(); return; }
    let s = box.querySelector(':scope > .pv-scia');
    if (scia && scia !== s) spegni();
    if (!s) {
      s = document.createElement('span');
      s.className = 'pv-scia spenta';
      s.setAttribute('aria-hidden', 'true');
      box.append(s);
    }
    const nuova = s.classList.contains('spenta');
    scia = s;
    sotto = riga;
    s.classList.toggle('ferma', nuova); // la prima volta compare al suo posto, non arriva da dove era ieri
    poggia();
    if (nuova) void s.offsetWidth;
    s.classList.remove('spenta', 'ferma');
    s.classList.toggle('di-pericolo', riga.classList.contains('is-danger'));
    cambia.disconnect();
    cambia.observe(riga);
    cambia.observe(box);
  }
  const conScia = () => document.documentElement.classList.toggle('con-scia', largo.matches && mouse.matches && M.pieno());

  // ---------------------------------------------------------------- un ordine consegnato va nello Storico
  function versoStorico() {
    const elenco = $('queue-list');
    const meta = document.querySelector('#ordini-schede [data-scheda="storico"]');
    if (!elenco || !meta) return;
    let parte = null;
    elenco.addEventListener('click', (e) => {
      const b = e.target.closest('.ord-azioni .btn-ok');
      const r = b && b.closest('.ord-riga');
      const f = r && r.querySelector('.ord-foto .mini');
      parte = f ? { chiave: r.dataset.ordine, foto: f.cloneNode(true), da: f.getBoundingClientRect(), quando: performance.now() } : null;
    }, true);
    new MutationObserver(() => {
      const p = parte;
      if (!p || performance.now() - p.quando > 6000) return;
      if (elenco.querySelector(`.ord-riga[data-ordine="${CSS.escape(p.chiave)}"]`)) return;
      parte = null;
      if (!M.pieno() || !largo.matches || !visibile(meta)) return;
      const a = meta.getBoundingClientRect();
      const g = p.foto;
      g.classList.add('pv-verso-storico');
      Object.assign(g.style, { left: `${p.da.left}px`, top: `${p.da.top}px`, width: `${p.da.width}px`, height: `${p.da.height}px` });
      document.body.append(g);
      const dx = a.left + a.width / 2 - (p.da.left + p.da.width / 2);
      const dy = a.top + a.height / 2 - (p.da.top + p.da.height / 2);
      M.finita(g.animate([
        { transform: 'none', opacity: 1, easing: 'cubic-bezier(.3,0,.5,1)' },
        { transform: 'translate(0,-10px) scale(1.12)', opacity: 1, offset: 0.2, easing: 'cubic-bezier(.5,0,.3,1)' },
        { transform: `translate(${dx}px,${dy}px) scale(.3)`, opacity: 0.2 }
      ], { duration: 620 }), () => {
        g.remove();
        M.anima(meta, [{ scale: '1' }, { scale: '1.09' }, { scale: '1' }], { duration: 340, easing: 'ease-out' });
      });
    }).observe(elenco, { childList: true });
  }

  function avvia() {
    if (!M) return;
    ELENCHI.forEach(segui);
    versoStorico();
    document.addEventListener('keydown', frecce);
    document.addEventListener('pointerover', insegui, { passive: true });
    document.documentElement.addEventListener('pointerleave', spegni, { passive: true });
    conScia();
    largo.addEventListener('change', () => { conScia(); spegni(); });
    mouse.addEventListener('change', conScia);
    new MutationObserver(conScia).observe(document.documentElement, { attributes: true, attributeFilter: ['data-anim'] });
  }
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', () => setTimeout(avvia, 0));
  else setTimeout(avvia, 0);
})();
