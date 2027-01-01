/*
 * PartVault Studio — il motore delle animazioni (v11.1.0)
 *
 * Serve sia all'app (motion.js) sia alla vetrina online, che non carica nient'altro dell'app. Quattro cose:
 *   molla    un movimento che parte dalla velocità che ha già: quella del dito, o quella di un gesto interrotto
 *   flip     un elenco ridisegnato si sposta dal posto vecchio al nuovo; chi non c'è più esce, invece di sparire
 *   vola     un elemento passa da un riquadro all'altro senza deformarsi
 *   fogli    finestre e pannelli seguono il dito e si chiudono con uno scatto, verso il basso o dal bordo sinistro
 *
 * Si animano solo transform, opacity e clip-path. Con le animazioni spente il risultato arriva subito.
 */
window.PVMoto = (() => {
  'use strict';

  const root = document.documentElement;
  const mqRiduci = matchMedia('(prefers-reduced-motion: reduce)');
  // L'app dice quanto movimento vuole con data-anim; la pagina online segue il sistema
  const fermo = () => (root.dataset.anim ? root.dataset.anim === 'spente' : mqRiduci.matches);
  const pieno = () => !fermo() && root.dataset.anim !== 'essenziali';
  // Su iPhone e iPad il gesto dal bordo è già del sistema e arriva come tasto Indietro: due insieme chiuderebbero due cose
  const iPhone = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const ESCE = 'cubic-bezier(.2,.75,.2,1)';
  const VIA = 'cubic-bezier(.4,0,.8,.4)';

  function anima(el, frames, opt) {
    if (!el || !el.animate || fermo()) return null;
    return el.animate(frames, opt);
  }
  const finita = (a, fai) => { if (a) a.finished.then(fai, fai); else fai(); };

  // ---------------------------------------------------------------- molla
  /** I valori di una molla da `da` ad `a`, partendo a `v` (unità al secondo), un punto ogni 60esimo. */
  function molla(da, a, v = 0, { k = 330, c = 33 } = {}) {
    const passo = 1 / 240;
    const punti = [da];
    let x = da - a;
    let s = v;
    for (let i = 1; i < 240 * 1.1; i++) {
      s += (-k * x - c * s) * passo;
      x += s * passo;
      if (i % 4 === 0) {
        punti.push(x + a);
        if (Math.abs(x) < 0.35 && Math.abs(s) < 8) break;
      }
    }
    punti.push(a);
    return { punti, ms: (punti.length - 1) * 1000 / 60 };
  }
  /** Muove `el` con una molla: scrivi(valore) dà lo stile di ogni punto. */
  function corri(el, da, a, v, scrivi, forza) {
    const { punti, ms } = molla(da, a, v, forza);
    return anima(el, punti.map(scrivi), { duration: ms, easing: 'linear' });
  }

  // ---------------------------------------------------------------- vola
  /** `el` sta già in `a`: parte da `da` e ci arriva. Il ritaglio copre la differenza di proporzioni. */
  function vola(el, da, a, { rDa = 0, rA = 0, ms = 440, easing = 'cubic-bezier(.3,.9,.25,1)', ritaglia = true, verso = 1 } = {}) {
    const s = ritaglia ? Math.max(da.width / a.width, da.height / a.height) : Math.min(da.width / a.width, da.height / a.height);
    const dx = da.left + da.width / 2 - (a.left + a.width / 2);
    const dy = da.top + da.height / 2 - (a.top + a.height / 2);
    const inizio = { transform: `translate(${dx}px,${dy}px) scale(${s})` };
    const fine = { transform: 'translate(0,0) scale(1)' };
    if (ritaglia) {
      const y = Math.max(0, (a.height - da.height / s) / 2);
      const x = Math.max(0, (a.width - da.width / s) / 2);
      inizio.clipPath = `inset(${y}px ${x}px round ${rDa / s}px)`;
      fine.clipPath = `inset(0px 0px round ${rA}px)`;
    }
    return anima(el, verso > 0 ? [inizio, fine] : [fine, inizio], { duration: ms, easing, fill: 'both' });
  }

  // ---------------------------------------------------------------- flip
  function posizioni(box, sel, chiave) {
    const m = new Map();
    const giu = innerHeight + 160;
    for (const el of box.querySelectorAll(sel)) {
      const k = chiave(el);
      if (!k) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < -160 || r.top > giu) continue;
      m.set(k, { el, r });
      if (m.size > 60) break;
    }
    return m;
  }

  // Chi non c'è più resta un attimo al suo posto e svanisce. Le copie stanno in uno strato accanto all'elenco, vestito
  // come lui (stesse classi, stesso id, ma dopo): così prendono gli stili giusti e chi conta le righe non le trova.
  function fantasmi(box, usciti) {
    if (!usciti.length) return;
    const R = box.getBoundingClientRect();
    const strato = box.cloneNode(false);
    strato.classList.add('pv-fantasmi');
    strato.setAttribute('aria-hidden', 'true');
    strato.inert = true;
    Object.assign(strato.style, { position: 'absolute', left: `${box.offsetLeft}px`, top: `${box.offsetTop}px`, width: `${R.width}px`, height: `${R.height}px` });
    for (const { el, r } of usciti) {
      const g = el.cloneNode(true); // sempre una copia: l'originale ha ancora i suoi comandi attaccati
      g.removeAttribute('id');
      g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
      for (const k of Object.keys(g.dataset)) delete g.dataset[k];
      Object.assign(g.style, { position: 'absolute', margin: '0', left: `${r.left - R.left}px`, top: `${r.top - R.top}px`, width: `${r.width}px`, height: `${r.height}px`, translate: 'none', animation: 'none' });
      strato.append(g);
    }
    box.after(strato);
    for (const g of strato.children) anima(g, [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '.95' }], { duration: 170, easing: 'ease-out', fill: 'forwards' });
    setTimeout(() => strato.remove(), 170);
  }

  /** Si chiama prima di ridisegnare; la funzione che torna, dopo. verso: da che lato arriva un contenuto tutto nuovo. */
  function flip(box, sel, chiave, { verso = 0, lato = 'x' } = {}) {
    if (!box || fermo() || !box.offsetParent) return () => {};
    const prima = posizioni(box, sel, chiave);
    return () => {
      const dopo = posizioni(box, sel, chiave);
      let resta = 0;
      for (const k of dopo.keys()) if (prima.has(k)) resta++;
      if (!resta) { if (prima.size || verso) entra([...dopo.values()].map((x) => x.el), { verso, lato }); return; }
      if (pieno()) fantasmi(box, [...prima].filter(([k]) => !dopo.has(k)).slice(0, 10).map(([, x]) => x));
      let nuovi = 0;
      for (const [k, { el, r }] of dopo) {
        const v = prima.get(k);
        if (!v) {
          anima(el, [{ opacity: 0, scale: '.94' }, { opacity: 1, scale: '1' }], { duration: 340, delay: 50 + Math.min(nuovi++, 8) * 22, easing: ESCE, fill: 'backwards' });
          continue;
        }
        const dx = v.r.left - r.left;
        const dy = v.r.top - r.top;
        const d = Math.hypot(dx, dy);
        if (d < 2) continue;
        if (d > 260) el.style.zIndex = '3';
        const { punti, ms } = molla(1, 0, 0, d > 260 ? { k: 150, c: 22 } : { k: 260, c: 28 });
        finita(anima(el, punti.map((p) => ({ translate: `${(dx * p).toFixed(1)}px ${(dy * p).toFixed(1)}px` })), { duration: ms, easing: 'linear' }), () => { el.style.zIndex = ''; });
      }
    };
  }

  /** Il contenuto di una pagina arriva riga per riga, da un lato. */
  function entra(elementi, { verso = 1, lato = 'x', passo = 13, ritardo = 0, distanza = 18 } = {}) {
    if (fermo()) return;
    const visti = elementi.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width && r.bottom > 0 && r.top < innerHeight + 160).slice(0, 36);
    visti.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
    let riga = -1;
    let alto = -1e6;
    const da = lato === 'x' ? `${distanza * verso}px 0` : `0 ${distanza * verso}px`;
    for (const { el, r } of visti) {
      if (r.top - alto > 12) { riga++; alto = r.top; }
      anima(el, [{ opacity: 0, translate: da }, { opacity: 1, translate: '0 0' }], { duration: 280, delay: ritardo + Math.min(riga, 7) * passo, easing: ESCE, fill: 'backwards' });
    }
  }

  // ---------------------------------------------------------------- uscita di un pannello
  /** Si chiama prima di nascondere `el`: al suo posto resta una copia che esce, la pagina può già cambiare. */
  function esce(el, frames, ms = 200) {
    if (!el || fermo() || !el.offsetWidth) return;
    const r = el.getBoundingClientRect();
    if (r.top > innerHeight || r.left > innerWidth) return;
    const g = el.cloneNode(true);
    const su = el.scrollTop;
    g.removeAttribute('id');
    g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    g.setAttribute('aria-hidden', 'true');
    g.inert = true;
    const st = getComputedStyle(el);
    Object.assign(g.style, { position: 'fixed', inset: 'auto', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, maxHeight: 'none', margin: '0', zIndex: st.zIndex === 'auto' ? '40' : st.zIndex, transition: 'none', animation: 'none', transform: 'none', pointerEvents: 'none', borderRadius: st.borderRadius, padding: st.padding, background: st.background, boxShadow: st.boxShadow, display: st.display });
    g.classList.add('pv-uscente');
    document.body.append(g);
    g.scrollTop = su;
    finita(anima(g, frames, { duration: ms, easing: VIA, fill: 'forwards' }), () => g.remove());
  }

  // ---------------------------------------------------------------- fogli che seguono il dito
  /*
   * Un foglio: { sel, quando(), giu, bordo, chiudi(el), chiuso(el), velo(el), segui(el, y, p), subito }
   *   giu     si trascina in basso: dall'intestazione sempre, dal contenuto solo quando è in cima
   *   bordo   si trascina a destra partendo dal bordo sinistro
   *   subito  non esce dallo schermo da solo: ci pensa chiudi(), che riceve la velocità
   */
  const MANIGLIA = '.modal-header, .pv-sheet-head, .lato-testa, .fd-head, .fd-grip, .cat-dp-head, .vt-foglio > header, .drawer-header';
  const LASCIA = 'input, textarea, select, canvas, [data-non-trascinare], .segmented, .settings-tabs, .vt-miniature';
  const fogli = [];
  let g = null;

  function scorrevoli(da, fino) {
    const out = [];
    for (let e = da; e; e = e.parentElement) {
      if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) out.push(e);
      if (e === fino) break;
    }
    return out;
  }
  const gomma = (d, L) => L * (1 - Math.exp(-d / L)); // oltre il fondo si tira, ma resiste

  function giuDito(e) {
    g = null;
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    for (const f of fogli) {
      const el = e.target.closest(f.sel);
      if (!el || !f.quando(el) || f.chiuso(el)) continue;
      const dalBordo = !!f.bordo && !iPhone && t.clientX <= 26;
      const maniglia = !!e.target.closest(MANIGLIA) && !e.target.closest('input, textarea, select');
      if (!dalBordo && !maniglia && (e.target.closest(LASCIA) || String(getSelection()).length)) return;
      g = { f, el, x0: t.clientX, y0: t.clientY, dalBordo, maniglia, asse: '', d: 0, sc: scorrevoli(e.target, el), tratti: [{ t: e.timeStamp, x: t.clientX, y: t.clientY }] };
      return;
    }
  }
  function muove(e) {
    if (!g) return;
    if (e.touches.length !== 1) { rilascia(true); return; }
    const t = e.touches[0];
    const dx = t.clientX - g.x0;
    const dy = t.clientY - g.y0;
    if (!g.asse) {
      if (g.dalBordo && dx > Math.abs(dy)) g.asse = 'x';
      else if (g.f.giu && dy > Math.abs(dx) && (g.maniglia || g.sc.every((s) => s.scrollTop <= 0))) g.asse = 'y';
      else { if (Math.hypot(dx, dy) > 4) g = null; return; }
      const a = document.activeElement;
      if (a && g.el.contains(a) && a.matches('input, textarea')) a.blur(); // la tastiera scende con il foglio
    }
    if (e.cancelable) e.preventDefault();
    if (!g.preso) {
      if (Math.hypot(dx, dy) < 5) return;
      g.preso = true;
      g.el.getAnimations().forEach((x) => { if (!(x instanceof CSSAnimation)) x.finish(); });
      g.el.style.transition = 'none';
      g.el.classList.add('pv-preso');
      g.lungo = g.asse === 'x' ? innerWidth : g.el.getBoundingClientRect().height;
      g.velo = g.f.velo ? g.f.velo(g.el) : null;
      if (g.velo) g.velo.style.transition = 'none';
    }
    g.tratti.push({ t: e.timeStamp, x: t.clientX, y: t.clientY });
    if (g.tratti.length > 8) g.tratti.shift();
    const v = g.asse === 'x' ? dx : dy;
    g.d = v >= 0 ? v : -gomma(-v, 40);
    disegna(g, g.d);
  }
  const stile = (asse, d) => (asse === 'x' ? `translateX(${d}px)` : `translateY(${d}px)`);
  function disegna(q, d) {
    const p = Math.max(0, Math.min(1, d / q.lungo));
    if (q.f.segui) q.f.segui(q.el, d, p, q.asse); else q.el.style.transform = stile(q.asse, d);
    if (q.velo) q.velo.style.backgroundColor = `color-mix(in srgb, var(--velo, rgba(6,12,19,.55)) ${Math.round(100 * (1 - p * 0.9))}%, transparent)`;
  }
  function pulisci(q) {
    q.el.style.transform = '';
    q.el.style.transition = '';
    q.el.classList.remove('pv-preso');
    if (q.velo) { q.velo.style.backgroundColor = ''; q.velo.style.transition = ''; }
  }
  function torna(q, da, v) {
    if (q.f.segui) { q.f.segui(q.el, 0, 0, q.asse, { da, v }); pulisci(q); return; }
    const a = corri(q.el, da, 0, v, (x) => ({ transform: stile(q.asse, x) }), { k: 380, c: 34 });
    pulisci(q);
    q.el.style.transition = 'none';
    finita(a, () => { if (!g || g.el !== q.el) q.el.style.transition = ''; });
  }
  function rilascia(annulla) {
    const q = g;
    g = null;
    if (!q || !q.preso) return;
    const ora = q.tratti[q.tratti.length - 1];
    const prima = q.tratti.find((x) => ora.t - x.t < 90) || q.tratti[0];
    const dt = Math.max(1, ora.t - prima.t);
    const v = annulla === true ? 0 : (q.asse === 'x' ? ora.x - prima.x : ora.y - prima.y) / dt * 1000; // px al secondo
    const lascia = annulla !== true && ((v > 420 && q.d > 24) || (q.d > Math.min(q.lungo * 0.36, 260) && v > -120));
    if (!lascia) { torna(q, q.d, v); return; }
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch { /* non disponibile */ } }
    if (q.f.subito) { q.f.chiudi(q.el, v); pulisci(q); return; }
    // Esce alla velocità del dito. Fuori dallo schermo si chiude davvero: se l'app chiede conferma, rientra.
    const arrivo = q.lungo + 24;
    const ms = Math.max(110, Math.min(260, (arrivo - q.d) / Math.max(1500, v) * 1000));
    const a = anima(q.el, [{ transform: stile(q.asse, q.d) }, { transform: stile(q.asse, arrivo) }], { duration: ms, easing: v > 1500 ? 'linear' : 'cubic-bezier(.3,.2,.6,1)' });
    q.el.style.transform = stile(q.asse, arrivo);
    if (q.velo) { q.velo.style.transition = `background-color ${ms}ms linear`; q.velo.style.backgroundColor = 'transparent'; }
    finita(a, () => {
      if (q.velo) q.velo.style.transition = 'none'; // è già trasparente: sparisce subito, e il foglio con lui
      q.f.chiudi(q.el, v);
      requestAnimationFrame(() => { if (q.f.chiuso(q.el)) pulisci(q); else torna(q, arrivo, 0); });
    });
  }

  /** Aggiunge un tipo di foglio. Il movimento si ascolta solo sui suoi elementi, così la pagina scorre libera. */
  function foglio(def) { fogli.push(Object.assign({ quando: () => true, chiuso: (el) => !!el.closest('.hidden') }, def)); }
  const agganciati = new WeakSet();
  function ascolta(el) {
    if (!el || agganciati.has(el)) return;
    agganciati.add(el);
    el.addEventListener('touchstart', giuDito, { passive: true });
    el.addEventListener('touchmove', muove, { passive: false });
    el.addEventListener('touchend', () => rilascia(), { passive: true });
    el.addEventListener('touchcancel', () => rilascia(true), { passive: true });
  }

  return { fermo, pieno, anima, finita, molla, corri, vola, flip, entra, esce, foglio, ascolta, ESCE, VIA };
})();
