/*
 * PartVault Studio — il pezzo che si gira (v11.0.0)
 *
 * Il cliente non riceve mai il file 3D: vede 24 immagini dello stesso pezzo, una ogni 15 gradi, in un solo
 * file. resa3d.js le crea dal .3mf o dallo .stl; qui ci sono la camera, uguale per tutti e due, e il riquadro
 * che le fa girare con il dito e ci disegna sopra le misure. Lo usano la Vista Cliente e la vetrina online.
 */
window.PVGiro = (() => {
  'use strict';

  const N = 24;
  const COL = 6;
  const ALTEZZA = 24 * Math.PI / 180; // la camera guarda un po' dall'alto
  const PARTENZA = -58 * Math.PI / 180;
  const PIENO = 0.76; // quanto del riquadro occupa il pezzo nel giro completo

  /** La camera dipende solo dalle misure del pezzo: x, y, z in mm e r, quanto sporge dal centro in pianta. */
  function camera([x, y, z, r = Math.hypot(x, y) / 2]) {
    const R = Math.max(0.5, Math.hypot(x, y, z) / 2);
    const d = R * 5.2;
    const ce = Math.cos(ALTEZZA);
    const se = Math.sin(ALTEZZA);
    const base = (a) => ({ D: [ce * Math.cos(a), ce * Math.sin(a), se], X: [-Math.sin(a), Math.cos(a), 0], Y: [-se * Math.cos(a), -se * Math.sin(a), ce] });
    const angolo = (i) => PARTENZA + i * 2 * Math.PI / N;
    const grezzo = (p, b) => {
      const q = [p[0], p[1], p[2] - z / 2];
      const s = (v) => q[0] * v[0] + q[1] * v[1] + q[2] * v[2];
      const f = 1 / (d - s(b.D));
      return [s(b.X) * f, s(b.Y) * f];
    };
    let mx = 0;
    let su = -Infinity;
    let giu = Infinity;
    {
      const b = base(0); // un cilindro è uguale da ogni lato
      for (let i = 0; i < 48; i++) for (const pz of [0, z]) {
        const [u, v] = grezzo([r * Math.cos(i * Math.PI / 24), r * Math.sin(i * Math.PI / 24), pz], b);
        mx = Math.max(mx, Math.abs(u));
        su = Math.max(su, v);
        giu = Math.min(giu, v);
      }
    }
    const scala = PIENO / Math.max(mx, (su - giu) / 2);
    const centro = (su + giu) / 2;
    return {
      R, d, z, scala, centro, base, angolo,
      /** da mm a posizione nel riquadro, 0-1 con l'origine in alto a sinistra */
      proietta: (p, a) => { const [u, v] = grezzo(p, base(a)); return [0.5 + u * scala / 2, 0.5 - (v - centro) * scala / 2]; }
    };
  }

  const cifra = (v) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('it-IT');

  // Le tre quote, sugli spigoli del parallelepipedo che contiene il pezzo rivolti verso chi guarda
  function quote(box, a) {
    const cam = camera(box);
    const [x, y, z] = box.slice(0, 3).map((v) => v / 2);
    const lati = box.slice(0, 3);
    const D = cam.base(a).D;
    const sx = D[0] >= 0 ? 1 : -1;
    const sy = D[1] >= 0 ? 1 : -1;
    const via = Math.max(...lati) * 0.1; // distanza della quota dal pezzo
    const destra = (cam.base(a).X[0] * sx * x + cam.base(a).X[1] * -sy * y) > (cam.base(a).X[0] * -sx * x + cam.base(a).X[1] * sy * y);
    const spigolo = destra ? [sx * (x + via), -sy * y] : [-sx * x, sy * (y + via)];
    return [
      { v: box[0], da: [-x, sy * (y + via), 0], a: [x, sy * (y + via), 0], pezzo: [[-x, sy * y, 0], [x, sy * y, 0]] },
      { v: box[1], da: [sx * (x + via), -y, 0], a: [sx * (x + via), y, 0], pezzo: [[sx * x, -y, 0], [sx * x, y, 0]] },
      { v: box[2], da: [...spigolo, 0], a: [...spigolo, 2 * z], pezzo: [[destra ? sx * x : -sx * x, destra ? -sy * y : sy * y, 0], [destra ? sx * x : -sx * x, destra ? -sy * y : sy * y, 2 * z]] }
    ].map((q) => ({ v: q.v, da: cam.proietta(q.da, a), a: cam.proietta(q.a, a), pezzo: q.pezzo.map((p) => cam.proietta(p, a)) }));
  }

  /** g: quanto è già tracciata la quota, da 0 a 1. Le linee crescono dal centro e il numero sale con loro. */
  function disegnaQuote(svg, box, a, g = 1) {
    const L = 1000;
    const n = (v) => (v * L).toFixed(1);
    // In un riquadro piccolo le scritte crescono, perché restino leggibili
    const k = Math.min(1.8, Math.max(1, 560 / (svg.clientWidth || svg.parentNode?.clientWidth || 560)));
    svg.innerHTML = quote(box, a).map((q) => {
      const dx = q.a[0] - q.da[0];
      const dy = q.a[1] - q.da[1];
      if (Math.hypot(dx, dy) < 0.045) return ''; // vista di taglio: la quota sarebbe un punto
      const mx = (q.a[0] + q.da[0]) / 2;
      const my = (q.a[1] + q.da[1]) / 2;
      const testo = (g < 1 ? cifra(Math.round(q.v * g)) : cifra(q.v)) + ' mm';
      const L1 = (p, c) => (c + (p - c) * g); // dal centro verso l'estremo
      const da = [L1(q.da[0], (q.a[0] + q.da[0]) / 2), L1(q.da[1], (q.a[1] + q.da[1]) / 2)];
      const aa = [L1(q.a[0], (q.a[0] + q.da[0]) / 2), L1(q.a[1], (q.a[1] + q.da[1]) / 2)];
      const larg = (testo.length * 14 + 28) * k;
      const mezza = larg / 2 + 4;
      const cx = Math.min(L + 44 * k - mezza, Math.max(mezza - 44 * k, mx * L)); // può sporgere di poco: attorno c'è margine
      return `<g class="quota"><path d="M${n(q.pezzo[0][0])} ${n(q.pezzo[0][1])}L${n(q.da[0])} ${n(q.da[1])}M${n(q.pezzo[1][0])} ${n(q.pezzo[1][1])}L${n(q.a[0])} ${n(q.a[1])}" class="filo" style="opacity:${(Math.max(0, g - 0.6) * 1.375).toFixed(2)}"/>` +
        `<path d="M${n(da[0])} ${n(da[1])}L${n(aa[0])} ${n(aa[1])}"/><circle cx="${n(da[0])}" cy="${n(da[1])}" r="5"/><circle cx="${n(aa[0])}" cy="${n(aa[1])}" r="5"/>` +
        `<rect x="${(cx - larg / 2).toFixed(1)}" y="${(my * L - 21 * k).toFixed(1)}" width="${larg.toFixed(1)}" height="${(42 * k).toFixed(1)}" rx="${(21 * k).toFixed(1)}"/><text x="${cx.toFixed(1)}" y="${(my * L + 9.5 * k).toFixed(1)}" style="font-size:${(27 * k).toFixed(1)}px">${testo}</text></g>`;
    }).join('');
  }

  /**
   * Il riquadro che gira. foto e giro sono indirizzi di immagini (giro può arrivare dopo, con .carica()).
   * Torna { nodo, carica, misure(si), distruggi }.
   */
  function crea({ foto = '', giro = '', box = null, nome = '', fermo = false } = {}) {
    const nodo = document.createElement('div');
    nodo.className = 'giro';
    const img = new Image();
    img.className = 'giro-foto';
    img.alt = nome;
    img.draggable = false;
    if (foto) img.src = foto;
    const telo = document.createElement('div');
    telo.className = 'giro-telo';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 1000 1000');
    svg.setAttribute('class', 'giro-quote');
    svg.setAttribute('aria-hidden', 'true');
    const velo = document.createElement('div'); // il fotogramma dopo, in dissolvenza: 24 viste sembrano un giro continuo
    velo.className = 'giro-telo giro-dopo';
    nodo.append(img, telo, velo, svg);
    let i = 0; // fotogramma, con la virgola mentre si trascina
    let pronto = false;
    let conMisure = false;
    let anima = 0;
    let vivo = true;
    let crescita = 1;
    let traccia = 0;
    const calmo = () => (window.PVMoto ? window.PVMoto.fermo() : matchMedia('(prefers-reduced-motion: reduce)').matches);

    const posto = (k) => `${(k % COL) * 100 / (COL - 1)}% ${Math.floor(k / COL) * 100 / (Math.ceil(N / COL) - 1)}%`;
    const mostra = () => {
      const base = Math.floor(i + 1e-6);
      const resto = i - base;
      const k = ((base % N) + N) % N;
      telo.style.backgroundPosition = posto(k);
      velo.style.opacity = resto < 0.02 ? '0' : String(resto * resto * (3 - 2 * resto));
      if (resto >= 0.02) velo.style.backgroundPosition = posto((k + 1) % N);
      if (conMisure && box) disegnaQuote(svg, box, PARTENZA + i * 2 * Math.PI / N, crescita);
      if (pronto) nodo.setAttribute('aria-valuenow', String(Math.round((((i % N) + N) % N) * 360 / N) % 360));
    };
    async function carica(url) {
      if (!url || !vivo) return;
      const t = new Image();
      t.src = url;
      try { await t.decode(); } catch { return; }
      if (!vivo) return;
      for (const x of [telo, velo]) {
        x.style.backgroundImage = `url("${url}")`;
        x.style.backgroundSize = `${COL * 100}% ${Math.ceil(N / COL) * 100}%`;
      }
      pronto = true;
      nodo.classList.add('gira');
      nodo.tabIndex = 0;
      nodo.setAttribute('role', 'slider');
      nodo.setAttribute('aria-label', `${nome || 'Pezzo'}: trascina per girarlo`);
      nodo.setAttribute('aria-valuemin', '0');
      nodo.setAttribute('aria-valuemax', '345');
      mostra();
      // Un accenno di giro dice che si può trascinare
      if (!fermo && !calmo()) scivola(N, 2400, true);
    }
    function scivola(passi, ms, dolce) {
      cancelAnimationFrame(anima);
      const da = i;
      const t0 = performance.now();
      const passo = (t) => {
        const k = Math.min(1, (t - t0) / ms);
        i = da + passi * (dolce ? (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2) : 1 - Math.pow(1 - k, 3));
        mostra();
        if (k < 1 && vivo) anima = requestAnimationFrame(passo);
      };
      anima = requestAnimationFrame(passo);
    }

    let presa = null;
    nodo.addEventListener('pointerdown', (e) => {
      if (!pronto || (e.pointerType === 'mouse' && e.button)) return;
      cancelAnimationFrame(anima);
      presa = { x: e.clientX, i, ultimo: e.clientX, t: performance.now(), v: 0 };
      nodo.setPointerCapture(e.pointerId);
      nodo.classList.add('preso');
    });
    nodo.addEventListener('pointermove', (e) => {
      if (!presa) return;
      const largo = nodo.clientWidth || 300;
      i = presa.i - (e.clientX - presa.x) / largo * N * 0.9;
      const ora = performance.now();
      if (ora > presa.t) presa.v = presa.v * 0.6 - (e.clientX - presa.ultimo) / largo * N * 0.9 / (ora - presa.t) * 0.4;
      presa.ultimo = e.clientX;
      presa.t = ora;
      mostra();
    });
    const lascia = () => {
      if (!presa) return;
      const v = presa.v;
      presa = null;
      nodo.classList.remove('preso');
      // Prosegue con lo slancio del dito e si ferma su una vista intera, che è la più nitida
      const slancio = Math.abs(v) > 0.004 ? Math.max(-N * 1.5, Math.min(N * 1.5, v * 300)) : 0;
      const arrivo = Math.round(i + slancio) - i;
      if (calmo()) { i += arrivo; mostra(); } else if (arrivo) scivola(arrivo, slancio ? 700 + Math.min(700, Math.abs(slancio) * 40) : 180);
    };
    nodo.addEventListener('pointerup', lascia);
    nodo.addEventListener('pointercancel', lascia);
    nodo.addEventListener('keydown', (e) => {
      if (!pronto || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      cancelAnimationFrame(anima);
      const verso = Math.round(i) + (e.key === 'ArrowRight' ? 1 : -1);
      if (calmo()) { i = verso; mostra(); } else scivola(verso - i, 160);
    });
    mostra();
    if (giro) carica(giro);
    return {
      nodo, carica,
      raddrizza(ms) { if (pronto && !calmo()) scivola(Math.round(i / N) * N - i, ms); },
misure(si) {
        const prima = conMisure;
        conMisure = !!si && !!box;
        nodo.classList.toggle('con-quote', conMisure);
        cancelAnimationFrame(traccia);
        if (!conMisure) { if (calmo()) svg.replaceChildren(); return conMisure; } // spariscono con la dissolvenza
        if (!pronto) i = 0;
        crescita = calmo() || prima ? 1 : 0;
        mostra();
        if (crescita < 1) {
          const t0 = performance.now();
          const passo = (t) => {
            const x = Math.max(0, Math.min(1, (t - t0) / 620));
            crescita = 1 - Math.pow(1 - x, 3);
            if (x >= 1) crescita = 1;
            mostra();
            if (x < 1 && vivo && conMisure) traccia = requestAnimationFrame(passo);
          };
          traccia = requestAnimationFrame(passo);
        }
        return conMisure;
      },
      distruggi() { vivo = false; cancelAnimationFrame(anima); cancelAnimationFrame(traccia); nodo.remove(); }
    };
  }

  return { N, COL, camera, crea, quote, cifra };
})();
