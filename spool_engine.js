// PartVault Studio: motore di riconoscimento delle bobine.
// Solo calcoli, niente interfaccia: le stesse funzioni girano nell'app e nelle prove automatiche.
//   1. trovaEtichetta / raddrizza   dove sta il testo e com'è ruotato, anche a testa in giù
//   2. leggiFatti                   dal testo letto a marca, materiale, colore, codice
//   3. coloriAttorno                il colore del filo, corretto con il bianco dell'etichetta
//   4. abbina                       tutte le prove insieme contro il magazzino, con una probabilità vera
window.PVSpoolEngine = (() => {
  'use strict';

  const limita = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ===========================================================================
  // 1. Immagine
  // ===========================================================================
  function grigio(img) {
    const { data, width, height } = img;
    const g = new Float32Array(width * height);
    for (let i = 0, p = 0; p < g.length; i += 4, p++) g[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    return g;
  }

  // Media su un quadrato di lato 2r+1, con l'immagine integrale: costa uguale per qualunque raggio.
  function media(src, w, h, r) {
    const W = w + 1;
    const I = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = 0; x < w; x++) {
        s += src[y * w + x];
        I[(y + 1) * W + x + 1] = I[y * W + x + 1] + s;
      }
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(w, x + r + 1);
        out[y * w + x] = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
      }
    }
    return out;
  }

  // Quanto le righe di testo diventano orizzontali girando i punti di un certo angolo.
  function profilo(pt, gradi) {
    const t = (gradi * Math.PI) / 180;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const h = new Float32Array(1601);
    for (let i = 0; i < pt.length; i += 2) {
      // il peso si divide tra le due righe vicine: contare a scatti premierebbe 0 e 90 gradi
      const f = pt[i + 1] * c - pt[i] * s + 800;
      const k = Math.floor(f);
      if (k < 0 || k >= 1600) continue;
      h[k] += 1 - (f - k);
      h[k + 1] += f - k;
    }
    let v = 0;
    for (let i = 3; i < 1600; i++) { const d = h[i] + h[i - 1] - h[i - 2] - h[i - 3]; v += d * d; }
    return v / (pt.length / 2);
  }

  // Cerca la zona fitta di segni piccoli e contrastati (testo) e le sue possibili direzioni.
  // img: immagine ridotta, lato lungo circa 760 px. Le coordinate restituite sono in 0..1.
  function trovaEtichetta(img) {
    const { width: w, height: h } = img;
    const g = grigio(img);
    const fondo = media(g, w, h, Math.max(4, Math.round(w / 126)));
    const segno = new Int8Array(w * h);
    const segni = new Float32Array(w * h);
    for (let i = 0; i < segno.length; i++) {
      const d = g[i] - fondo[i];
      if (Math.abs(d) > 8 + fondo[i] * 0.12) { segno[i] = d > 0 ? 1 : -1; segni[i] = 1; }
    }
    // Il testo alterna chiaro e scuro sia in orizzontale sia in verticale. Un bordo lo fa una volta sola,
    // le spire del filo e i codici a barre in una direzione sola: contano le alternanze in tutte e due.
    const alt = (a, b, pa, pb) => {
      const t = new Float32Array(w * h);
      for (let u = 0; u < a; u++) {
        let ult = 0;
        let dove = -99;
        for (let v = 0; v < b; v++) {
          const i = u * pa + v * pb;
          if (!segno[i]) continue;
          if (ult && segno[i] !== ult && v - dove < 9) t[i] = 1;
          ult = segno[i];
          dove = v;
        }
      }
      return media(t, w, h, Math.max(7, Math.round(w / 48)));
    };
    const oriz = alt(h, w, w, 1);
    const vert = alt(w, h, 1, w);
    const fitto = new Float32Array(w * h);
    for (let i = 0; i < fitto.length; i++) fitto[i] = Math.min(oriz[i], vert[i]);

    // Zone connesse su una griglia larga 6 px
    const P = 6;
    const SOGLIA = 0.03;
    const gw = Math.floor(w / P);
    const gh = Math.floor(h / P);
    const zona = new Int32Array(gw * gh);
    const pila = [];
    const zone = [];
    const at = (k) => fitto[Math.min(h - 1, Math.floor(k / gw) * P + 3) * w + (k % gw) * P + 3];
    for (let i = 0; i < zona.length; i++) {
      if (zona[i]) continue;
      if (at(i) < SOGLIA) { zona[i] = -1; continue; }
      const id = zone.length + 1;
      let peso = 0;
      let n = 0;
      let x0 = gw, x1 = 0, y0 = gh, y1 = 0;
      pila.push(i);
      zona[i] = id;
      while (pila.length) {
        const k = pila.pop();
        const x = k % gw;
        const y = (k - x) / gw;
        n++;
        const dx = x / gw - 0.5;
        const dy = y / gh - 0.5;
        peso += at(k) * Math.exp(-(dx * dx + dy * dy) / 0.16);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + ax;
          const yy = y + ay;
          if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
          const j = yy * gw + xx;
          if (zona[j]) continue;
          if (at(j) < SOGLIA) { zona[j] = -1; continue; }
          zona[j] = id;
          pila.push(j);
        }
      }
      zone.push({ id, peso, n, x0, x1, y0, y1 });
    }
    if (!zone.length) return null;
    zone.sort((a, b) => b.peso - a.peso);
    const prima = zone[0];
    if (prima.n < 16) return null;
    // Dalla zona di testo più forte si allarga la "carta": le celle vicine dello stesso colore di fondo.
    // Così si prende tutta l'etichetta anche se il testo è rado, e ci si ferma al suo bordo.
    const rgb = [new Float32Array(gw * gh), new Float32Array(gw * gh), new Float32Array(gw * gh)];
    const vuota = new Uint8Array(gw * gh);
    for (let cy = 0; cy < gh; cy++) {
      for (let cx = 0; cx < gw; cx++) {
        let n = 0;
        const t = [0, 0, 0];
        for (let y = cy * P; y < cy * P + P; y++) for (let x = cx * P; x < cx * P + P; x++) {
          const i = y * w + x;
          if (segni[i]) continue;
          n++;
          for (let k = 0; k < 3; k++) t[k] += img.data[i * 4 + k];
        }
        const c = cy * gw + cx;
        if (n < 5) { vuota[c] = 1; continue; }
        for (let k = 0; k < 3; k++) rgb[k][c] = t[k] / n;
      }
    }
    const semi = [];
    for (let c = 0; c < zona.length; c++) if (zona[c] === prima.id) semi.push(c);
    const med = (l) => { l.sort((a, b) => a - b); return l[l.length >> 1]; };
    const carta = [0, 1, 2].map((k) => med(semi.filter((c) => !vuota[c]).map((c) => rgb[k][c]))).map((v) => v || 0);
    const lumC = 0.299 * carta[0] + 0.587 * carta[1] + 0.114 * carta[2] + 8;
    const presa = new Uint8Array(gw * gh);
    const coda = [];
    const somiglia = (a, b) => {
      let d = 0;
      let dc = 0;
      const la = 0.299 * rgb[0][a] + 0.587 * rgb[1][a] + 0.114 * rgb[2][a] + 8;
      for (let k = 0; k < 3; k++) {
        const v = rgb[k][a] + 8;
        d = Math.max(d, Math.abs(rgb[k][a] - rgb[k][b]));
        dc = Math.max(dc, Math.abs(v / la - (carta[k] + 8) / lumC)); // stessa tinta, anche se in ombra
      }
      return d < 7 + lumC * 0.055 && dc < 0.13 && la > lumC * 0.6 && la < lumC * 1.9 + 14;
    };
    for (const c of semi) { presa[c] = 1; coda.push(c); }
    while (coda.length) {
      const c = coda.pop();
      const x = c % gw;
      const y = (c - x) / gw;
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + ax;
        const yy = y + ay;
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
        const j = yy * gw + xx;
        if (presa[j]) continue;
        if (vuota[j]) { if (at(j) > 0.006 && !vuota[c]) { presa[j] = 1; coda.push(j); } continue; }
        if (vuota[c] ? somiglia(j, j) : somiglia(j, c)) { presa[j] = 1; coda.push(j); }
      }
    }
    let nPresa = 0;
    for (let c = 0; c < presa.length; c++) nPresa += presa[c];

    const pt = [];
    for (let y = 1; y < h - 1; y++) {
      const gy = Math.min(gh - 1, (y / P) | 0);
      for (let x = 1; x < w - 1; x++) {
        if (segni[y * w + x] && presa[gy * gw + Math.min(gw - 1, (x / P) | 0)]) pt.push(x, y);
      }
    }
    if (pt.length < 240) return null;
    // Lettere chiare su fondo scuro? Si guarda da che parte stanno i segni rispetto alla carta.
    let verso = 0;
    for (let i = 0; i < pt.length; i += 2) { const dd = g[pt[i + 1] * w + pt[i]] + 8 - lumC; if (Math.abs(dd) > 14) verso += limita(dd, -90, 90); }
    const scura = verso > 0;
    let mx = 0, my = 0;
    for (let i = 0; i < pt.length; i += 2) { mx += pt[i]; my += pt[i + 1]; }
    mx /= pt.length / 2;
    my /= pt.length / 2;
    const passo = Math.max(1, Math.floor(pt.length / 2 / 14000));
    const q = [];
    for (let i = 0; i < pt.length; i += 2 * passo) q.push(pt[i] - mx, pt[i + 1] - my);

    const giri = [];
    for (let a = -90; a < 90; a += 2) giri.push([a, profilo(q, a)]);
    const cima = (evita) => {
      let m = null;
      for (const [a, v] of giri) {
        if (evita !== null) {
          const d = Math.abs(((a - evita + 270) % 180) - 90);
          if (d < 24) continue;
        }
        if (!m || v > m[1]) m = [a, v];
      }
      let fine = m;
      for (let a = m[0] - 2; a <= m[0] + 2; a += 0.4) { const v = profilo(q, a); if (v > fine[1]) fine = [a, v]; }
      return fine;
    };
    const uno = cima(null);
    const due = cima(uno[0]);
    const angoli = [uno[0]];
    if (due[1] > uno[1] * 0.4) angoli.push(due[0]);

    const riquadro = (gradi) => {
      const t = (gradi * Math.PI) / 180;
      const s = Math.sin(t);
      const c = Math.cos(t);
      const X = [];
      const Y = [];
      for (let i = 0; i < q.length; i += 2) { X.push(q[i] * c + q[i + 1] * s); Y.push(q[i + 1] * c - q[i] * s); }
      X.sort((a, b) => a - b);
      Y.sort((a, b) => a - b);
      const pc = (v, k) => v[limita(Math.round((v.length - 1) * k), 0, v.length - 1)];
      const x0 = pc(X, 0.004), x1 = pc(X, 0.996), y0 = pc(Y, 0.004), y1 = pc(Y, 0.996);
      const ux = (x0 + x1) / 2;
      const uy = (y0 + y1) / 2;
      return { gradi, scura, cx: mx + ux * c - uy * s, cy: my + ux * s + uy * c, w: x1 - x0, h: y1 - y0 };
    };
    return {
      lato: w,
      viste: angoli.map(riquadro),
      sicurezza: limita(uno[1] / Math.max(1e-6, due[1]) - 1, 0, 3)
    };
  }

  // Ritaglia l'etichetta raddrizzata dalla foto intera. Uscita in toni di grigio, testo scuro su chiaro.
  function raddrizza(img, vista, lato, larghezza, capovolta) {
    const k = img.width / lato;
    const t = ((vista.gradi + (capovolta ? 180 : 0)) * Math.PI) / 180;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const bw = vista.w * 1.08 + 10;
    const bh = vista.h * 1.12 + 10;
    const W = Math.round(larghezza);
    const H = limita(Math.round((W * bh) / bw), 80, 1500);
    const pas = (bw * k) / W;
    const { data, width: iw, height: ih } = img;
    const g = new Float32Array(W * H);
    const cx = vista.cx * k;
    const cy = vista.cy * k;
    const sotto = Math.max(1, Math.min(3, Math.round(pas)));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let v = 0;
        for (let u = 0; u < sotto; u++) {
          const dx = (x - W / 2 + (u + 0.5) / sotto - 0.5) * pas;
          const dy = (y - H / 2 + (u + 0.5) / sotto - 0.5) * pas;
          const fx = limita(cx + dx * c - dy * s, 0, iw - 1.01);
          const fy = limita(cy + dx * s + dy * c, 0, ih - 1.01);
          const ix = fx | 0;
          const iy = fy | 0;
          const ax = fx - ix;
          const ay = fy - iy;
          const o = (iy * iw + ix) * 4;
          const o2 = o + iw * 4;
          const L = (z) => 0.299 * data[z] + 0.587 * data[z + 1] + 0.114 * data[z + 2];
          v += (L(o) * (1 - ax) + L(o + 4) * ax) * (1 - ay) + (L(o2) * (1 - ax) + L(o2 + 4) * ax) * ay;
        }
        g[y * W + x] = v / sotto;
      }
    }
    return pulisci(g, W, H, !!vista.scura);
  }

  // Toglie ombre e riflessi larghi, mette il testo scuro su chiaro, tira il contrasto. Resta in grigio:
  // il lettore lavora meglio così che con il bianco e nero secco.
  // Il fondo si stima saltando le lettere, altrimenti attorno al testo grande resta un alone.
  function pulisci(g0, W, H, chiaroSuScuro) {
    const g = media(g0, W, H, 1);
    const r = Math.max(14, Math.round(W / 15));
    const f1 = media(g, W, H, r);
    const segno = chiaroSuScuro ? 1 : -1;
    const m = new Float32Array(g.length);
    const gm = new Float32Array(g.length);
    for (let i = 0; i < g.length; i++) { m[i] = segno * (g[i] - f1[i]) > 3 + f1[i] * 0.05 ? 0 : 1; gm[i] = g[i] * m[i]; }
    const a = media(gm, W, H, r);
    const b = media(m, W, H, r);
    const d = new Float32Array(g.length);
    const isto = new Uint32Array(1024);
    const piede = chiaroSuScuro ? 60 : 12;
    let n = 0;
    for (let i = 0; i < g.length; i++) {
      const fondo = b[i] > 0.06 ? a[i] / b[i] : f1[i];
      d[i] = Math.max(0, (segno * (g[i] - fondo)) / (fondo + piede));
      if (d[i] > 0.04) { isto[limita((d[i] * 256) | 0, 0, 1023)]++; n++; }
    }
    let c = 0;
    let k = 1023;
    while (k > 0 && (c += isto[k]) < n * 0.14) k--;
    const forza = Math.max(0.12, k / 256);
    const px = new Uint8ClampedArray(W * H * 4);
    for (let i = 0, p = 0; i < d.length; i++, p += 4) {
      px[p] = px[p + 1] = px[p + 2] = 255 * (1 - limita((d[i] / forza) * 1.2 - 0.14, 0, 1));
      px[p + 3] = 255;
    }
    return { data: px, width: W, height: H };
  }

  function riduci(img, lato) {
    const k = Math.max(img.width, img.height) / lato;
    if (k <= 1) return img;
    const W = Math.round(img.width / k);
    const H = Math.round(img.height / k);
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const y0 = Math.floor(y * k);
      const y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * k)));
      for (let x = 0; x < W; x++) {
        const x0 = Math.floor(x * k);
        const x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * k)));
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const o = (yy * img.width + xx) * 4; r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2]; n++; }
        const o = (y * W + x) * 4;
        out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      }
    }
    return { data: out, width: W, height: H };
  }

  // Quanto una lettura sembra testo vero di un'etichetta
  function valore(let1, marcheNote) {
    const f = leggiFatti(let1.testo, { marcheNote });
    const buone = (let1.parole || []).filter((p) => p.conf > 55 && /[a-z0-9]{3,}/i.test(p.t));
    let v = buone.reduce((s, p) => s + Math.min(8, p.t.length) * (p.conf / 100), 0);
    if (f.marca) v += 26 * f.marca.q;
    if (f.materiale && !f.materiale.daTemperatura) v += 22 * f.materiale.q;
    if (f.colore) v += 10 * f.colore.q;
    if (f.codice) v += 24 * f.codice.q;
    return { v, f };
  }

  const vere = (l) => (l || []).filter((p) => p.box && p.conf > 52 && p.t.replace(/[^a-z0-9]/gi, '').length >= 3);
  function altezzaTesto(l) {
    const h = vere(l).filter((p) => p.t.length >= 4).map((p) => p.box.y1 - p.box.y0).sort((a, b) => a - b);
    return h.length >= 2 ? limita(h[Math.floor(h.length * 0.4)], 9, 60) : 0;
  }
  // Il riquadro delle parole lette, riportato sulla foto ridotta
  function stringi(g, lato) {
    const t = ((g.v.gradi + (g.giu ? 180 : 0)) * Math.PI) / 180;
    const base = { gradi: g.v.gradi + (g.giu ? 180 : 0), scura: g.v.scura, cx: g.v.cx, cy: g.v.cy, w: g.v.w, h: g.v.h };
    const p = vere(g.r.parole);
    if (p.length < 3) return base;
    const pc = (l, k) => { l.sort((a, b) => a - b); return l[limita(Math.round((l.length - 1) * k), 0, l.length - 1)]; };
    const e = altezzaTesto(p) || 20;
    const x0 = pc(p.map((q) => q.box.x0), 0.02) - e * 1.6;
    const x1 = pc(p.map((q) => q.box.x1), 0.98) + e * 2.4;
    const y0 = pc(p.map((q) => q.box.y0), 0.02) - e * 2.2;
    const y1 = pc(p.map((q) => q.box.y1), 0.98) + e * 2.2;
    if (x1 - x0 < 120 || y1 - y0 < 40) return base;
    const k = (g.v.w * 1.08 + 10) / g.im.width; // punti della foto ridotta per punto del ritaglio
    const u = ((x0 + x1) / 2 - g.im.width / 2) * k;
    const v = ((y0 + y1) / 2 - g.im.height / 2) * k;
    return { gradi: base.gradi, scura: base.scura, cx: g.v.cx + u * Math.cos(t) - v * Math.sin(t), cy: g.v.cy + u * Math.sin(t) + v * Math.cos(t), w: (x1 - x0) * k, h: (y1 - y0) * k };
  }

  /**
   * Legge l'etichetta di una foto. leggi(immagine, modo) è il lettore di testo (Tesseract nell'app);
   * modo 'blocco' o 'sparso'. passo(frazione) serve alla barra di avanzamento.
   */
  async function leggiEtichetta(img, leggi, { marcheNote = [], passo = () => {} } = {}) {
    const piccola = riduci(img, 760);
    const et = trovaEtichetta(piccola);
    const viste = et ? et.viste : [{ gradi: 0, cx: piccola.width / 2, cy: piccola.height / 2, w: piccola.width * 0.9, h: piccola.height * 0.9 }];
    // Prima una lettura veloce nei versi possibili: dice da che parte è il testo e dove sono le parole vere.
    const giri = [];
    let n = 0;
    for (const v of viste) {
      for (const giu of [false, true]) {
        const im = raddrizza(img, v, piccola.width, 1000, giu);
        const r = await leggi(im, 'blocco');
        giri.push({ v, giu, im, r, s: valore(r, marcheNote) });
        passo(0.08 + (0.47 * ++n) / (viste.length * 2));
      }
      if (Math.max(...giri.map((x) => x.s.v)) > 70) break;
    }
    giri.sort((a, b) => b.s.v - a.s.v);
    const uno = giri[0];
    // Poi una lettura buona, ingrandita sulle sole parole: via sfondo, codici a barre e bordi.
    const vista = stringi(uno, piccola.width);
    const alto = altezzaTesto(uno.r.parole);
    const largo = alto ? limita((1000 * (vista.w / uno.v.w) * 36) / alto, 900, 2000) : 1500;
    const grande = raddrizza(img, vista, piccola.width, largo, false);
    const due = await leggi(grande, 'blocco');
    passo(0.75);
    const testi = [due.testo, uno.r.testo];
    let tutto = leggiFatti(testi.join('\n'), { marcheNote });
    if (!tutto.marca || !tutto.materiale || tutto.materiale.daTemperatura || !tutto.colore) {
      const tre = await leggi(grande, 'sparso');
      testi.push(tre.testo);
      tutto = leggiFatti(testi.join('\n'), { marcheNote });
    }
    passo(1);
    return { fatti: tutto, testo: due.testo, etichetta: et ? { ...et, viste: [uno.v] } : null, vista, piccola };
  }

  // ===========================================================================
  // 2. Dal testo ai fatti
  // ===========================================================================
  const secco = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9+]+/g, '');
  const parole = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9+]+/).filter(Boolean);

  function distanza(a, b, max = 9) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let r = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const n = [i];
      for (let j = 1; j <= b.length; j++) n[j] = Math.min(r[j] + 1, n[j - 1] + 1, r[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      r = n;
    }
    return r[b.length];
  }

  // Marca -> scritte che la rivelano (anche i nomi di linea)
  const MARCHE = {
    'Bambu Lab': ['bambulab', 'bambu'], Sunlu: ['sunlu'], eSUN: ['esun'], Polymaker: ['polymaker', 'polyterra', 'polylite', 'polymax', 'polysonic', 'panchroma', 'fiberon'],
    Prusament: ['prusament'], Elegoo: ['elegoo'], Creality: ['creality'], Overture: ['overture'], Eryone: ['eryone'], Anycubic: ['anycubic'], Geeetech: ['geeetech'],
    Hatchbox: ['hatchbox'], '3DJake': ['3djake'], FormFutura: ['formfutura'], Fiberlogy: ['fiberlogy'], Spectrum: ['spectrum'], AzureFilm: ['azurefilm'], QIDI: ['qidi'],
    Flashforge: ['flashforge'], Fillamentum: ['fillamentum'], Kingroon: ['kingroon'], Tinmorry: ['tinmorry'], Sovol: ['sovol'], Jayo: ['jayo'], Amolen: ['amolen'], Ziro: ['ziro'],
    ColorFabb: ['colorfabb'], 'Rosa3D': ['rosa3d'], Devil: ['devildesign'], Extrudr: ['extrudr'], TreeD: ['treedfilaments', 'treed'], FiloAlfa: ['filoalfa'], Winkle: ['winkle'], Recreus: ['recreus', 'filaflex'],
    BASF: ['ultrafuse'], Inland: ['inland'], Siraya: ['sirayatech'], 'Amazon Basics': ['amazonbasics'], Gembird: ['gembird'], Voxelab: ['voxelab'], Artillery: ['artillery'], Snapmaker: ['snapmaker']
  };

  // Varianti di materiale: come si riconoscono nel testo e come si scrivono
  const VARIANTI = [
    ['HF', /\b(hf|highflow|high\s*flow)\b/], ['CF', /(^|[^a-z])(cf|carbon\s*fib(er|re)|fibra\s*(di\s*)?carbonio)\b/], ['GF', /(^|[^a-z])(gf|glass\s*fib(er|re)|fibra\s*(di\s*)?vetro)\b/],
    ['Matte', /\b(matte?|matt|opac[oa]|polyterra)\b/], ['Silk', /\b(silk|seta)\b/], ['Basic', /\bbasic\b/], ['Tough', /\btough\+?/], ['Translucent', /\b(translucent|traslucid[oa])\b/],
    ['Galaxy', /\bgalaxy\b/], ['Marble', /\b(marble|marmo)\b/], ['Sparkle', /\b(sparkle|glitter)\b/], ['Metal', /\bmetal\b/], ['Glow', /\bglow\b/], ['Wood', /\b(wood|legno)\b/], ['Aero', /\baero\b/], ['Lite', /\blite\b/],
    ['95A', /\b95\s*a\b/], ['90A', /\b90\s*a\b/], ['85A', /\b85\s*a\b/], ['75A', /\b75\s*a\b/]
  ];
  const BASI = ['PETG', 'PCTG', 'PET', 'PLA', 'ASA', 'ABS', 'TPU', 'TPE', 'PAHT', 'PA6', 'PA12', 'PA', 'PPA', 'PPS', 'PC', 'PVA', 'HIPS', 'PP'];
  // Letture sbagliate frequenti delle sigle
  const STORPI = { PETG: ['petg', 'pet6', 'petc', 'pe1g', 'pe7g', 'peto', 'fetg', 'petq', 'peig', 'pstg', 'pet9'], PLA: ['pla', 'p1a', 'pia', 'pl4', 'fla', 'pla1', 'ptla', 'p1a1'], ASA: ['asa', 'a5a', 'as4', 'asa1'], ABS: ['abs', 'ab5', 'a8s', 'ab8'], TPU: ['tpu', 'tpv', '1pu', 'ipu'] };

  function materiale(testo) {
    const s = ' ' + String(testo || '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ') + ' ';
    const tok = s.trim().split(' ').filter(Boolean);
    let base = '';
    let q = 0;
    const metti = (b, k) => { if (k > q) { base = b; q = k; } };
    for (let i = 0; i < tok.length; i++) {
      const t = tok[i];
      const nudo = t.replace(/\+$/, '');
      for (const b of BASI) {
        const x = b.toLowerCase();
        if (nudo === x) metti(b, x.length >= 3 ? 1 : 0.7);
        // "petgcf", "plamatte", "petg" attaccato al resto
        else if (x.length >= 3 && nudo.startsWith(x) && /^(cf|gf|hf|matte|silk|basic|plus|fdm|filament|pro|aero|tough)/.test(nudo.slice(x.length))) metti(b, 0.95);
      }
      for (const b of Object.keys(STORPI)) if (STORPI[b].includes(nudo)) metti(b, 0.72);
      if (t === 'nylon') metti('PA', 0.9);
      if (t === 'polycarbonate' || t === 'policarbonato') metti('PC', 0.9);
    }
    if (!base && /\b(polyterra|polylite|hyper\s*pla|ecopla)\b/.test(s)) { base = 'PLA'; q = 0.7; }
    if (!base) return null;
    const v = VARIANTI.filter(([, rx]) => rx.test(s)).map(([n]) => n);
    const piu = new RegExp(`\\b${base.toLowerCase()}\\s?(\\+|plus\\b)`).test(s) || tok.some((t) => t === base.toLowerCase() + '+');
    if (piu) v.push('+');
    return { base, varianti: [...new Set(v)], q };
  }

  function nomeMateriale(m) {
    if (!m) return '';
    const v = m.varianti.filter((x) => x !== 'Basic' || m.base === 'PLA' || m.base === 'PETG');
    let s = m.base;
    if (v.includes('+')) s += '+';
    if (v.includes('CF')) s += '-CF';
    if (v.includes('GF')) s += '-GF';
    for (const x of v) if (!['+', 'CF', 'GF', 'Basic'].includes(x)) s += ' ' + x;
    return s;
  }

  // Famiglie di colore: parole in più lingue e un colore di riferimento
  const FAMIGLIE = {
    nero: ['nero', 'nera', 'black', 'schwarz', 'noir', 'negro', 'carbone', 'onyx', 'obsidian'],
    antracite: ['antracite', 'anthracite', 'charcoal', 'graphite', 'grafite', 'titan', 'titanium', 'titanio', 'gunmetal', 'carbone'],
    bianco: ['bianco', 'bianca', 'white', 'weiss', 'blanc', 'blanco', 'ivory', 'avorio', 'snow', 'bone', 'osso', 'giada', 'jade'],
    grigio: ['grigio', 'grigia', 'grey', 'gray', 'grau', 'gris', 'ash', 'slate', 'nardo'],
    argento: ['argento', 'silver', 'silber', 'argent', 'aluminium', 'alluminio'],
    rosso: ['rosso', 'rossa', 'red', 'rot', 'rouge', 'rojo', 'scarlet', 'scarlatto', 'crimson', 'maroon', 'bordeaux', 'burgundy', 'ruby', 'rubino'],
    rosa: ['rosa', 'pink', 'fucsia', 'fuchsia', 'magenta', 'sakura'],
    arancione: ['arancione', 'arancio', 'orange', 'naranja', 'mandarin', 'mandarino', 'pumpkin', 'zucca'],
    giallo: ['giallo', 'gialla', 'yellow', 'gelb', 'jaune', 'amarillo', 'lemon', 'limone', 'sunflower', 'girasole'],
    oro: ['oro', 'gold', 'golden', 'dorato'],
    verde: ['verde', 'green', 'grun', 'vert', 'olive', 'oliva', 'lime', 'mint', 'menta', 'forest', 'foresta', 'army', 'vischio', 'mela', 'bambu'],
    acqua: ['teal', 'turquoise', 'turchese', 'acqua', 'aqua', 'petrolio', 'petrol'],
    azzurro: ['azzurro', 'azzurra', 'cyan', 'ciano', 'celeste', 'sky', 'cielo', 'ice', 'ghiaccio', 'lake'],
    blu: ['blu', 'blue', 'blau', 'bleu', 'azul', 'navy', 'cobalt', 'cobalto', 'marine', 'sapphire', 'zaffiro'],
    viola: ['viola', 'purple', 'violet', 'lila', 'lilla', 'lilac', 'indigo', 'indaco', 'plum', 'prugna', 'lavender', 'lavanda'],
    marrone: ['marrone', 'brown', 'braun', 'marron', 'chocolate', 'cioccolato', 'cocoa', 'cacao', 'coffee', 'caffe', 'peanut', 'terracotta'],
    bronzo: ['bronzo', 'bronze', 'copper', 'rame', 'kupfer', 'brass', 'ottone'],
    beige: ['beige', 'sand', 'sabbia', 'desert', 'deserto', 'khaki', 'cream', 'crema', 'tan', 'latte', 'caffelatte', 'skin'],
    trasparente: ['trasparente', 'transparent', 'clear', 'natural', 'naturale', 'crystal', 'glass']
  };
  const VICINE = { nero: ['antracite'], antracite: ['nero', 'grigio'], grigio: ['antracite', 'argento'], argento: ['grigio'], acqua: ['azzurro', 'verde', 'blu'], azzurro: ['acqua', 'blu'], blu: ['azzurro', 'acqua'], oro: ['giallo', 'bronzo'], bronzo: ['marrone', 'oro'], marrone: ['bronzo', 'beige'], beige: ['bianco', 'marrone'], bianco: ['beige', 'trasparente'], trasparente: ['bianco'], giallo: ['oro'], rosa: ['rosso', 'viola'], rosso: ['rosa'], verde: ['acqua'], viola: ['rosa'], arancione: [] };
  const PAROLA_COLORE = new Map();
  for (const f of Object.keys(FAMIGLIE)) for (const p of FAMIGLIE[f]) { if (!PAROLA_COLORE.has(p)) PAROLA_COLORE.set(p, []); PAROLA_COLORE.get(p).push(f); }
  const TONI = { dark: 'scuro', scuro: 'scuro', deep: 'scuro', light: 'chiaro', chiaro: 'chiaro', bright: 'brillante', brillante: 'brillante' };
  const NOME_IT = { nero: 'Nero', antracite: 'Antracite', bianco: 'Bianco', grigio: 'Grigio', argento: 'Argento', rosso: 'Rosso', rosa: 'Rosa', arancione: 'Arancione', giallo: 'Giallo', oro: 'Oro', verde: 'Verde', acqua: 'Turchese', azzurro: 'Azzurro', blu: 'Blu', viola: 'Viola', marrone: 'Marrone', bronzo: 'Bronzo', beige: 'Beige', trasparente: 'Trasparente' };

  // Un colore scritto: famiglie, tono e quanto bene è stato letto
  function coloreScritto(testo, stretto = false) {
    const fam = [];
    const viste = [];
    let q = 0;
    let tono = '';
    for (const t of parole(testo)) {
      if (TONI[t]) { tono = TONI[t]; continue; }
      let f = PAROLA_COLORE.get(t);
      let k = 1;
      if (!f && !stretto && t.length >= 5) {
        for (const [p, ff] of PAROLA_COLORE) {
          if (p.length >= 5 && Math.abs(p.length - t.length) <= 1 && distanza(p, t, 1) <= 1) { f = ff; k = 0.7; break; }
        }
      }
      if (!f) continue;
      viste.push(t);
      for (const x of f) if (!fam.includes(x)) fam.push(x);
      q = Math.max(q, k);
    }
    // "Bambu" e "Lab" sono la marca, non un verde
    return fam.length ? { famiglie: fam, tono, parole: viste, q } : null;
  }

  // Cifre lette come lettere: 3310Z, IO1O1
  const CIFRE = { o: '0', q: '0', d: '0', i: '1', l: '1', z: '2', s: '5', b: '8', g: '6' };
  function codiciNelTesto(testo) {
    const out = [];
    const C = window.PVBambuCodes;
    if (!C) return out;
    for (const m of String(testo || '').matchAll(/[0-9A-Za-z]{5,7}/g)) {
      const grezzo = m[0];
      const cifre = grezzo.replace(/\D/g, '').length;
      const prova = (s, q) => { if (s.length === 5 && C.has(s)) out.push({ code: s, q }); };
      if (/^\d{5}$/.test(grezzo)) prova(grezzo, 1);
      else if (cifre >= 3 && grezzo.length === 5) prova(grezzo.toLowerCase().replace(/[oqdilzsbg]/g, (c) => CIFRE[c]), 0.75);
    }
    return out;
  }

  // Parole che stanno su ogni etichetta: "FILAMENT" somiglia a "Fillamentum", "NOZZLE" a niente di utile
  const PAROLE_COMUNI = /^(filament[sio]?|filamento|printing|printer|print|diameter|diametro|weight|nozzle|length|colou?r|material[ei]?|recommended|temp|temperature|speed|drying|spool|bobina|made|china|net|gross|batch|date)$/;

  // Marca, materiale, colore e parole di ogni etichetta: non distinguono una bobina da un'altra
  let paroleMarca = null;
  function parolaGenerica(t) {
    if (!paroleMarca) {
      paroleMarca = new Set();
      for (const m of Object.keys(MARCHE)) for (const s of [m, ...MARCHE[m]]) { paroleMarca.add(secco(s)); for (const w of parole(s)) paroleMarca.add(w); }
    }
    if (t.length < 4 || /^\d+$/.test(t) || PAROLE_COMUNI.test(t) || paroleMarca.has(t) || TONI[t]) return true;
    return !!(materiale(t) || coloreScritto(t));
  }

  // Testo dell'etichetta -> fatti. marcheNote: marche del magazzino, così si riconoscono anche quelle non in elenco.
  function leggiFatti(testo, { marcheNote = [] } = {}) {
    const grezzo = String(testo || '');
    const tok = parole(grezzo);
    const fatti = { testo: grezzo, marca: null, materiale: null, colore: null, codice: null, peso: null, temp: '', letti: tok };

    // marca: confronto tollerante su una, due o tre parole attaccate
    const elenco = [];
    for (const m of Object.keys(MARCHE)) for (const s of MARCHE[m]) elenco.push([m, s]);
    for (const m of marcheNote) { const s = secco(m); if (s.length >= 3) elenco.push([m, s]); }
    let best = null;
    for (let i = 0; i < tok.length; i++) {
      let u = '';
      for (let n = 0; n < 3 && i + n < tok.length; n++) {
        u += tok[i + n];
        if (u.length < 3 || u.length > 18 || PAROLE_COMUNI.test(u)) continue;
        for (const [m, s] of elenco) {
          const tol = s.length >= 9 ? 3 : s.length >= 6 ? 2 : s.length >= 4 ? 1 : 0;
          const d = distanza(u, s, tol);
          if (d > tol) continue;
          // le parole corte con un errore si accettano solo se la prima o l'ultima lettera torna
          if (d && s.length <= 5 && u[0] !== s[0] && u[u.length - 1] !== s[s.length - 1]) continue;
          const q = (1 - d / (s.length + 1)) * (s.length <= 4 && d ? 0.7 : 1);
          if (!best || q > best.q + 0.01 || (q > best.q - 0.01 && s.length > best.s.length)) best = { v: m, s, q };
        }
      }
    }
    if (best) fatti.marca = { v: best.v, q: best.q };

    fatti.materiale = materiale(grezzo);
    if (!fatti.materiale) {
      const t = temperatura(grezzo);
      if (t) fatti.materiale = { base: t, varianti: [], q: 0.25, daTemperatura: true };
    }

    const senzaMarca = grezzo.replace(/bamb[uùo]\s*l?a?b?/gi, ' ');
    const riga = /col(?:or|ore|our)\s*[:/.\-]?\s*([A-Za-z' ]{3,28})/i.exec(senzaMarca);
    let col = riga ? coloreScritto(riga[1]) : null;
    if (!col) col = coloreScritto(senzaMarca);
    if (col) fatti.colore = col;

    // codice Bambu: vince quello che va d'accordo con il resto dell'etichetta
    let cod = null;
    for (const c of codiciNelTesto(grezzo)) {
      const r = window.PVBambuCodes.get(c.code);
      let q = c.q;
      const mr = materiale(r.type);
      if (fatti.materiale && !fatti.materiale.daTemperatura && mr) q *= mr.base === fatti.materiale.base ? 1 : 0.35;
      if (fatti.marca) q *= fatti.marca.v === 'Bambu Lab' ? 1 : 0.4;
      else if (!/filament\s*code|codice/i.test(grezzo)) q *= mr && fatti.materiale && mr.varianti.some((v) => fatti.materiale.varianti.includes(v)) ? 0.85 : 0.5;
      if (!cod || q > cod.q) cod = { ...r, q };
    }
    if (cod && cod.q >= 0.55) {
      fatti.codice = cod;
      const mr = materiale(cod.type);
      if (mr) fatti.materiale = { ...mr, q: Math.max(0.9, cod.q) };
      if (!fatti.marca || fatti.marca.q < 0.95) fatti.marca = { v: 'Bambu Lab', q: Math.max(0.9, cod.q) };
      const cs = coloreScritto(cod.it, true) || coloreScritto(cod.en, true);
      if (cs) fatti.colore = { ...cs, q: Math.max(0.9, cod.q) };
    }

    const kg = /(\d(?:[.,]\d{1,2})?)\s*kg/i.exec(grezzo);
    const gr = /\b(200|250|500|750|800|850|1000|2000|3000|5000)\s*g\b/i.exec(grezzo);
    if (kg) { const v = Math.round(parseFloat(kg[1].replace(',', '.')) * 1000); if (v >= 200 && v <= 5000) fatti.peso = v; } else if (gr) fatti.peso = +gr[1];
    const tm = /(1[89]\d|2\d\d)\s*[-–~]\s*(2\d\d|3[0-3]\d)/.exec(grezzo);
    if (tm) fatti.temp = `${tm[1]}-${tm[2]} °C`;
    return fatti;
  }

  function temperatura(testo) {
    const m = /(1[89]\d|2\d\d)\s*[-–~]\s*(2\d\d|3[0-3]\d)/.exec(String(testo || ''));
    if (!m) return '';
    const c = (+m[1] + +m[2]) / 2;
    if (c <= 218) return 'PLA';
    if (c >= 232 && c <= 252) return 'PETG';
    return '';
  }

  // ===========================================================================
  // 3. Colore del filo
  // ===========================================================================
  const lin = (c) => { const u = c / 255; return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4); };
  const comp = (u) => limita(Math.round((u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(u, 1 / 2.4) - 0.055) * 255), 0, 255);
  function linLab(r, g, b) {
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  function hexLab(hex) {
    const m = /^#?([0-9a-f]{6})/i.exec(String(hex || ''));
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return linLab(lin(n >> 16), lin((n >> 8) & 255), lin(n & 255));
  }
  const linHex = (r, g, b) => '#' + [r, g, b].map((v) => comp(v).toString(16).padStart(2, '0')).join('').toUpperCase();

  // Distanza tra il colore visto e quello dichiarato. La luminosità pesa meno (ombre, riflessi).
  function distColore(a, b) {
    if (!a || !b) return 60;
    const ca = Math.hypot(a[1], a[2]);
    const cb = Math.hypot(b[1], b[2]);
    const dL = (a[0] - b[0]) / 2;
    const dC = (ca - cb) / (1 + 0.03 * (ca + cb) / 2);
    const dH2 = Math.max(0, (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 - (ca - cb) ** 2);
    const dH = Math.sqrt(dH2) / (1 + 0.012 * (ca + cb) / 2);
    return Math.sqrt(dL * dL + dC * dC + dH * dH);
  }

  // Colori dominanti attorno all'etichetta, corretti con la carta bianca dell'etichetta.
  // img: la stessa immagine ridotta passata a trovaEtichetta.
  function coloriAttorno(img, et, punto = null) {
    const { data, width: w, height: h } = img;
    const v = et && et.viste[0];
    const L = [];
    let guad = [1, 1, 1];
    let carta = false;
    const dentroEt = (x, y, k) => {
      if (!v) return false;
      const t = (v.gradi * Math.PI) / 180;
      const dx = x - v.cx;
      const dy = y - v.cy;
      return Math.abs(dx * Math.cos(t) + dy * Math.sin(t)) < (v.w / 2) * k + 6 * k && Math.abs(dy * Math.cos(t) - dx * Math.sin(t)) < (v.h / 2) * k + 6 * k;
    };
    if (v) {
      const px = [];
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (dentroEt(x, y, 1)) { const o = (y * w + x) * 4; px.push([lin(data[o]), lin(data[o + 1]), lin(data[o + 2])]); }
      if (px.length > 60) {
        const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
        px.sort((a, b) => lum(a) - lum(b));
        const fascia = px.slice(Math.floor(px.length * 0.6), Math.floor(px.length * 0.9));
        const m = [0, 1, 2].map((k) => fascia.reduce((s, p) => s + p[k], 0) / fascia.length);
        const y = lum(m);
        const scuro = lum(px[Math.floor(px.length * 0.04)]);
        const max = Math.max(...m);
        const min = Math.min(...m);
        // Carta: chiara rispetto al testo e senza una tinta forte (una dominante della lampada è ammessa)
        if (y > 0.035 && y > scuro * 2.4 && min / max > 0.28) {
          carta = true;
          guad = m.map((c) => limita(0.86 / Math.max(0.02, c), 0.6, 14));
        }
      }
    }
    const cx = punto ? punto.x * w : v ? v.cx : w / 2;
    const cy = punto ? punto.y * h : v ? v.cy : h / 2;
    const portata = punto ? 16 : (v ? Math.max(v.w, v.h) : w * 0.4) * 1.05;
    for (let y = 2; y < h - 2; y += punto ? 1 : 3) {
      for (let x = 2; x < w - 2; x += punto ? 1 : 3) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > portata || (!punto && dentroEt(x, y, 1.14))) continue;
        const o = (y * w + x) * 4;
        const r = Math.min(1, lin(data[o]) * guad[0]);
        const g = Math.min(1, lin(data[o + 1]) * guad[1]);
        const b = Math.min(1, lin(data[o + 2]) * guad[2]);
        L.push({ lab: linLab(r, g, b), rgb: [r, g, b], k: punto ? 1 : 1 - 0.5 * (d / portata) });
      }
    }
    if (L.length < 30) return { colori: [], carta };
    // Raggruppamento semplice nello spazio Lab (k-medie con partenze lontane tra loro)
    const K = punto ? 1 : 4;
    const centri = [L[Math.floor(L.length / 2)].lab.slice()];
    while (centri.length < K) {
      let far = null;
      for (let i = 0; i < L.length; i += 7) {
        const m = Math.min(...centri.map((c) => distColore(c, L[i].lab)));
        if (!far || m > far[0]) far = [m, L[i].lab];
      }
      if (!far || far[0] < 6) break;
      centri.push(far[1].slice());
    }
    let gruppi = [];
    for (let giro = 0; giro < 9; giro++) {
      gruppi = centri.map(() => ({ n: 0, lab: [0, 0, 0], rgb: [0, 0, 0] }));
      for (const p of L) {
        let j = 0;
        let bd = 1e9;
        for (let i = 0; i < centri.length; i++) { const dd = distColore(centri[i], p.lab); if (dd < bd) { bd = dd; j = i; } }
        const G = gruppi[j];
        G.n += p.k;
        for (let z = 0; z < 3; z++) { G.lab[z] += p.lab[z] * p.k; G.rgb[z] += p.rgb[z] * p.k; }
      }
      gruppi.forEach((G, i) => { if (G.n) centri[i] = G.lab.map((z) => z / G.n); });
    }
    const tot = gruppi.reduce((s, G) => s + G.n, 0) || 1;
    const colori = gruppi.map((G, i) => ({ quota: G.n / tot, lab: centri[i], hex: G.n ? linHex(...G.rgb.map((z) => z / G.n)) : '#000000' }))
      .filter((c) => c.quota > 0.07).sort((a, b) => b.quota - a.quota);
    return { colori, carta, scelto: !!punto };
  }

  function famigliaDaLab(lab) {
    if (!lab) return '';
    const [Lx, a, b] = lab;
    const c = Math.hypot(a, b);
    if (c < 9) return Lx < 24 ? 'nero' : Lx < 38 ? 'antracite' : Lx < 80 ? 'grigio' : 'bianco';
    const t = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    if (Lx < 22 && c < 14) return 'nero';
    if (t < 20 || t >= 345) return Lx > 60 ? 'rosa' : 'rosso';
    if (t < 47) return Lx < 38 ? 'marrone' : Lx > 72 ? 'rosa' : 'rosso';
    if (t < 72) return Lx < 48 ? 'marrone' : c < 26 ? 'beige' : 'arancione';
    if (t < 105) return c < 28 ? 'beige' : Lx < 55 ? 'oro' : 'giallo';
    if (t < 170) return 'verde';
    if (t < 215) return 'acqua';
    if (t < 258) return Lx > 55 ? 'azzurro' : 'blu';
    if (t < 295) return 'blu';
    return 'viola';
  }

  // ===========================================================================
  // 4. Confronto con il magazzino
  // ===========================================================================
  const chiaveFil = (f) => [secco(f.model), secco(f.type), secco(f.colorName) || String(f.colorHex || '').toLowerCase()].join('|');

  function haCodice(f, codice) {
    const c = String(codice || '').trim().toLowerCase();
    if (!c || !f) return false;
    const cifre = c.replace(/\D/g, '');
    const uguale = (v) => {
      const s = String(v || '').trim().toLowerCase();
      return !!s && (s === c || (cifre.length >= 8 && s.replace(/\D/g, '') === cifre));
    };
    return uguale(f.barcode) || uguale(f.code) || uguale(f.codicePrima) || (Array.isArray(f.aliases) && f.aliases.some(uguale));
  }

  // Una prova: quanto sposta la probabilità (logaritmo) e la frase da mostrare
  const prova = (tipo, peso, testo) => ({ tipo, peso, testo });

  // I codici Bambu che possono corrispondere a una bobina salvata (materiale + nome o colore)
  const ricordo = new Map();
  function codiciDi(f) {
    const C = window.PVBambuCodes;
    if (!C || !/bambu/i.test(f.model || '')) return null;
    const k = chiaveFil(f) + f.colorHex;
    if (ricordo.has(k)) return ricordo.get(k);
    const mio = materiale(f.type);
    const nome = secco(f.colorName);
    const lab = hexLab(f.colorHex);
    const out = new Set();
    if (mio) {
      for (const c of C.all()) {
        const m = materiale(c.type);
        if (!m || m.base !== mio.base) continue;
        // una bobina salvata come "PLA" o "PETG" senza altro può essere qualsiasi linea
        if (mio.varianti.length && !(m.varianti.length === mio.varianti.length && m.varianti.every((v) => mio.varianti.includes(v)))) continue;
        const stessoNome = nome && (nome === secco(c.it) || nome === secco(c.en));
        const d = lab && c.hex ? distColore(lab, hexLab(c.hex)) : 99;
        if (stessoNome || d < 1.2) out.add(c.code);
      }
    }
    const v = out.size ? out : null;
    ricordo.set(k, v);
    return v;
  }

  function prove(f, fatti, colore, memoria) {
    const P = [];
    const mio = materiale(f.type) || { base: String(f.type || '').toUpperCase(), varianti: [], q: 1 };
    const lab = hexLab(f.colorHex);

    if (fatti.marca) {
      const q = fatti.marca.q;
      const a = secco(f.model);
      const b = secco(fatti.marca.v);
      const alias = MARCHE[fatti.marca.v] || [];
      const si = a && (a === b || a.includes(b) || b.includes(a) || alias.some((x) => a.includes(x)));
      if (si) P.push(prova('marca', 2.3 * q, `Marca ${fatti.marca.v}`));
      else P.push(prova('marca', (a ? (fatti.codice ? -6 : -3.6) : -0.6) * q * q, ''));
    }
    if (fatti.materiale) {
      const m = fatti.materiale;
      const q = m.q;
      const fibra = (x) => ['CF', 'GF'].filter((v) => x.varianti.includes(v)).join();
      if (m.base === mio.base) {
        let p = 2 * q;
        const val = (x) => x.varianti.filter((v) => v !== 'Basic');
        const solo = (x, y) => val(x).filter((v) => !val(y).includes(v));
        if (fibra(m) !== fibra(mio)) p -= 2.6 * q;
        else if (m.varianti.length && mio.varianti.length && !m.varianti.some((v) => mio.varianti.includes(v))) p -= 4.4 * q; // "Matte" letto, "Basic" dichiarato: due prodotti diversi
        else {
          p -= Math.min(2, solo(m, mio).length) * 0.75 * q; // letto qualcosa che la bobina non dichiara
          p -= Math.min(2, solo(mio, m).length) * 1.0 * q; // la bobina dichiara qualcosa che non si legge
          if (!solo(m, mio).length && !solo(mio, m).length && val(m).length) p += 0.9 * q;
        }
        P.push(prova('materiale', p, p > 0 ? nomeMateriale(m) : ''));
      } else P.push(prova('materiale', -4.2 * q * q, ''));
    }
    if (fatti.colore) {
      const c = fatti.colore;
      const mieiNomi = coloreScritto(f.colorName, true);
      const mie = mieiNomi ? mieiNomi.famiglie : lab ? [famigliaDaLab(lab)] : [];
      const comuni = c.famiglie.filter((x) => mie.includes(x));
      const vicine = c.famiglie.some((x) => (VICINE[x] || []).some((y) => mie.includes(y)));
      if (comuni.length) {
        let p = 1.9 * c.q;
        if (c.tono && mieiNomi && mieiNomi.tono && c.tono !== mieiNomi.tono) p -= 1.4;
        else if ((c.tono || '') === ((mieiNomi && mieiNomi.tono) || '')) p += 0.35;
        // tutte le parole combaciano ("Nero antracite" contro "Charcoal black")
        if (mie.length > 1 && comuni.length === mie.length) p += 0.4;
        P.push(prova('nome colore', p, `Colore ${NOME_IT[comuni[0]] || comuni[0]}`));
      } else if (mie.length) P.push(prova('nome colore', (vicine ? -0.9 : -3.4) * c.q, ''));
    }
    const possibili = fatti.codice ? codiciDi(f) : null;
    if (possibili) {
      // la bobina è una Bambu di cui si conosce il codice: o è quello, o è un'altra bobina
      const si = possibili.has(fatti.codice.code);
      P.push(prova('codice', si ? 3 * fatti.codice.q : -5.5 * fatti.codice.q, si ? `Codice ${fatti.codice.code}` : ''));
    } else if (fatti.codice && lab && fatti.codice.hex) {
      const d = distColore(lab, hexLab(fatti.codice.hex));
      P.push(prova('codice', d < 4 ? 1.6 : d < 9 ? 0.7 : -Math.min(2.2, (d - 9) / 9), d < 9 ? `Codice ${fatti.codice.code}` : ''));
    }
    if (colore && colore.colori.length && lab) {
      let best = null;
      for (const c of colore.colori) {
        const d = distColore(c.lab, lab) + (colore.scelto ? 0 : (1 - Math.min(1, c.quota / 0.4)) * 7);
        if (!best || d < best.d) best = { d, c };
      }
      const larghezza = colore.scelto ? 8 : colore.carta ? 10 : 15;
      let p = 1.25 - 0.5 * (best.d / larghezza) ** 2;
      // Nessuna tinta domina attorno all'etichetta (filo bianco su etichetta bianca, sfondo colorato): conta meno
      if (p < 0 && !colore.scelto) p *= Math.min(1, colore.colori[0].quota / 0.5);
      // Il nome scritto sull'etichetta vale più di un colore misurato con una luce qualsiasi
      const minimo = colore.scelto ? -2.6 : fatti.colore && fatti.colore.q >= 0.85 ? -0.9 : colore.carta ? -2.6 : -1.5;
      P.push(prova('colore visto', Math.max(minimo, p), best.d < larghezza * 0.9 ? 'Il colore del filo combacia' : ''));
    }
    const proprie = (memoria || []).filter((t) => !parolaGenerica(t));
    if (proprie.length && fatti.letti.length) {
      // parole viste su un'etichetta già confermata a mano, solo quelle che la distinguono
      const comuni = proprie.filter((t) => fatti.letti.includes(t)).length;
      const quota = comuni / Math.min(proprie.length, 12);
      if (comuni >= 2 && quota > 0.3) P.push(prova('memoria', Math.min(3.2, quota * 3.6), 'Etichetta già vista'));
    }
    return P;
  }

  /**
   * Confronta le prove con il magazzino.
   * bobine: elenco dei filamenti (una riga per bobina); le bobine dello stesso filamento contano come una scelta sola.
   * memorie: { chiave filamento: [parole viste] }
   * Restituisce { esito: 'certa' | 'scegli' | 'nuova' | 'niente', candidati, pNuova }
   */
  function abbina({ fatti, colore = null, codici = [], bobine, memorie = {} }) {
    const gruppi = new Map();
    for (const f of bobine) {
      if (!f || f.deleted) continue;
      const k = chiaveFil(f);
      if (!gruppi.has(k)) gruppi.set(k, { chiave: k, f, bobine: [] });
      gruppi.get(k).bobine.push(f);
    }
    // Un codice già salvato su una bobina decide da solo.
    for (const g of gruppi.values()) {
      for (const f of g.bobine) {
        const c = codici.find((x) => haCodice(f, x));
        if (c) return { esito: 'certa', perCodice: c, pNuova: 0, candidati: [{ ...g, bobina: f, p: 0.995, prove: [prova('codice', 9, `Codice ${String(c).length > 22 ? 'QR' : c} già salvato su questa bobina`)] }] };
      }
    }
    const F = fatti || { letti: [] };
    // Una parola ricordata per due filamenti non dice quale dei due è
    const quante = new Map();
    for (const l of Object.values(memorie)) for (const t of new Set(l)) quante.set(t, (quante.get(t) || 0) + 1);
    const letto = [F.marca, F.materiale && !F.materiale.daTemperatura ? F.materiale : null, F.colore].filter(Boolean).length;
    const lista = [...gruppi.values()].map((g) => {
      const P = prove(g.f, F, colore, (memorie[g.chiave] || []).filter((t) => quante.get(t) === 1));
      let punti = P.reduce((s, x) => s + x.peso, 0);
      if (g.bobine.every((b) => b.availability === 'Esaurito')) punti -= 0.8;
      if (g.bobine.some((b) => b.inUse)) punti += 0.15;
      // Senza nulla che parli del colore, la memoria da sola può proporre ma non decidere
      const soloMemoria = P.some((x) => x.tipo === 'memoria') && !P.some((x) => x.peso > 0.2 && ['nome colore', 'colore visto', 'codice'].includes(x.tipo));
      return { ...g, punti, soloMemoria, prove: P.filter((x) => x.testo && x.peso > 0.2).sort((a, b) => b.peso - a.peso), contro: P.filter((x) => x.peso < -1.2).map((x) => x.tipo) };
    }).sort((a, b) => b.punti - a.punti);
    if (!letto && !(colore && colore.scelto)) {
      // Nessuna parola utile: il solo colore non basta mai per dire "è questa".
      return { esito: 'niente', pNuova: 0, candidati: lista.slice(0, 4).map((x) => ({ ...x, p: 0, bobina: migliore(x.bobine) })) };
    }
    // "Bobina nuova" vince quando nessuna del magazzino spiega bene quello che si è letto.
    const nuova = 0.9 + letto * 0.75;
    const max = Math.max(nuova, lista.length ? lista[0].punti : -9);
    const e = (x) => Math.exp(x - max);
    const tot = e(nuova) + lista.reduce((s, x) => s + e(x.punti), 0);
    const cand = lista.slice(0, 5).map((x) => ({ ...x, p: e(x.punti) / tot, bobina: migliore(x.bobine) }));
    const pNuova = e(nuova) / tot;
    const [a, b] = cand;
    let esito;
    if (!a || (pNuova > 0.6 && letto >= 2)) esito = 'nuova';
    else if (a.p >= 0.86 && letto >= 2 && !a.contro.length && !a.soloMemoria && a.p > (b ? b.p * 6 : 0)) esito = 'certa';
    else esito = 'scegli';
    return { esito, pNuova, candidati: cand.filter((x) => x.p > 0.03 || x === a) };
  }

  // Tra le bobine dello stesso filamento: quella in uso, poi quella aperta più vuota.
  function migliore(l) {
    const v = (b) => (b.inUse ? 0 : b.availability === 'Esaurito' ? 1e7 : 1e3 + (Number(b.remainingGrams) || 0));
    return [...l].sort((x, y) => v(x) - v(y))[0];
  }

  return { riduci, leggiEtichetta, grigio, media, trovaEtichetta, raddrizza, pulisci, leggiFatti, materiale, nomeMateriale, coloreScritto, parolaGenerica, codiciNelTesto, coloriAttorno, distColore, hexLab, famigliaDaLab, abbina, chiaveFil, haCodice, secco, NOME_IT, MARCHE };
})();
