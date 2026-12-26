/*
 * PartVault Studio — ricette dei pezzi su misura
 * ------------------------------------------------------------------
 * Ogni ricetta dice quali misure servono, controlla che stiano in piedi, costruisce il solido e
 * indica dove vanno le quote sul disegno. Il motore geometrico (cad/manifold.js) si passa da fuori,
 * così le stesse ricette girano nell'app, in un Worker e nelle prove senza browser.
 *
 * Le misure sono quelle prese col calibro sui pezzi veri (il perno, il foro, il tubo). Il gioco lo
 * aggiunge la ricetta: chi misura non deve pensarci. Tutto in millimetri.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PVRicette = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const GIOCHI = [['f', 'Forzato', 0], ['p', 'Preciso', 0.15], ['s', 'Scorrevole', 0.3], ['l', 'Largo', 0.5]];
  const gioco = (k) => { const g = GIOCHI.find((x) => x[0] === k); return g ? g[2] : 0; };
  const CUSCINETTI = [['608', 8, 22, 7], ['6000', 10, 26, 8], ['6001', 12, 28, 8], ['6200', 10, 30, 9], ['6201', 12, 32, 10], ['6202', 15, 35, 11], ['6203', 17, 40, 12], ['6204', 20, 47, 14]];
  const DADI = [['5', 'M5', 8, 4.7], ['6', 'M6', 10, 5.2], ['8', 'M8', 13, 6.8], ['10', 'M10', 17, 8.4], ['12', 'M12', 19, 10.8]];
  const dado = (k) => DADI.find((d) => d[0] === String(k)) || DADI[2];

  const n1 = (x) => Math.round(x * 100) / 100;
  const it = (x) => n1(x).toLocaleString('it-IT', { maximumFractionDigits: 2 });
  const mm = (k, nome, def, o) => Object.assign({ k, nome, tipo: 'mm', def }, o);
  const scelta = (k, nome, voci, def, o) => Object.assign({ k, nome, tipo: 'scelta', voci, def }, o);
  const conGioco = (k, nome, def, g, o) => mm(k, nome, def, Object.assign({ gioco: k + 'G', giocoDef: g }, o));

  // ---------- mattoni ----------
  const SEG = 128;
  function attrezzi(w) {
    const { Manifold, CrossSection } = w;
    const cil = (d, h, z, d2) => Manifold.cylinder(h, d / 2, (d2 === undefined ? d : d2) / 2, SEG).translate([0, 0, z || 0]);
    const gira = (p) => Manifold.revolve([p], SEG);
    const esagono = (chiave, h, z) => Manifold.cylinder(h, chiave / Math.sqrt(3), chiave / Math.sqrt(3), 6).translate([0, 0, z || 0]);
    const rett = (a, b, r) => { const q = Math.max(0.2, Math.min(r, a / 2 - 0.1, b / 2 - 0.1)); return CrossSection.square([a - 2 * q, b - 2 * q], true).offset(q, 'Round', 2, 48); };
    const tondo = (d) => CrossSection.circle(d / 2, SEG);
    // Da una sagoma convessa a un'altra, in altezza
    const raccordo = (sotto, sopra, h, z) => Manifold.hull([sotto.extrude(0.01), sopra.extrude(0.01).translate([0, 0, h - 0.01])]).translate([0, 0, z || 0]);
    const sagoma = (p) => { const s = new CrossSection([p]); if (cestino) cestino.add(s); return s; };
    return { Manifold, CrossSection, cil, gira, esagono, rett, tondo, raccordo, sagoma };
  }

  // Il motore tiene i solidi in una memoria sua, che JavaScript non libera da solo: ogni solido creato
  // durante una ricetta si segna qui e si butta alla fine. Senza, scrivendo le misure si riempiva.
  const segnati = new WeakSet();
  let cestino = null;
  function segna(w) {
    if (segnati.has(w.Manifold)) return;
    segnati.add(w.Manifold);
    const metti = (x) => { if (cestino && x && typeof x === 'object' && (x instanceof w.Manifold || x instanceof w.CrossSection)) cestino.add(x); return x; };
    for (const K of [w.Manifold, w.CrossSection]) {
      for (const dove of [K, K.prototype, Object.getPrototypeOf(K.prototype)]) {
        if (!dove || dove === Object.prototype) continue;
        for (const nome of Object.getOwnPropertyNames(dove)) {
          const d = Object.getOwnPropertyDescriptor(dove, nome);
          if (nome === 'constructor' || nome === 'delete' || nome === 'prototype' || !d || typeof d.value !== 'function' || !d.writable) continue;
          const f = d.value;
          dove[nome] = function (...a) { const r = f.apply(this, a); if (Array.isArray(r)) r.forEach(metti); return metti(r); };
        }
      }
    }
  }
  function conPulizia(w, fn) {
    segna(w);
    const prima = cestino;
    cestino = new Set();
    try { return fn(); } finally {
      for (const x of cestino) { try { x.delete(); } catch { /* già libero */ } }
      cestino = prima;
    }
  }

  // ================================================================== ricette
  const RICETTE = [
    {
      id: 'boccola', nome: 'Boccola', frase: 'Riveste un foro e fa girare o scorrere un perno',
      campi: [
        conGioco('perno', 'Ø del perno', 20, 's', { min: 2, max: 200, aiuto: 'Quello che ci gira o ci scorre dentro' }),
        conGioco('sede', 'Ø della sede', 25, 'p', { min: 4, max: 240, aiuto: 'Il foro in cui si infila la boccola' }),
        mm('lunghezza', 'Lunghezza', 30, { min: 2, max: 250 }),
        scelta('conFlangia', 'Flangia', [['si', 'Con flangia'], ['no', 'Senza']], 'si'),
        mm('flangia', 'Ø flangia', 34, { min: 5, max: 250, se: (v) => v.conFlangia === 'si' }),
        mm('spFlangia', 'Spessore flangia', 3, { min: 0.8, max: 30, se: (v) => v.conFlangia === 'si', aiuto: 'Compresa nella lunghezza' }),
        scelta('gola', 'Gola per il grasso', [['no', 'No'], ['si', 'Sì']], 'no')
      ],
      calcola(v) {
        const foro = v.perno + gioco(v.pernoG);
        const est = v.sede - gioco(v.sedeG);
        return { foro, est, parete: (est - foro) / 2, F: v.conFlangia === 'si' ? v.flangia : 0 };
      },
      controlla(v, c, no, occhio) {
        if (c.parete < 1.2) no('sede', `Tra perno e sede restano ${it(Math.max(0, c.parete))} mm di parete: ne servono almeno 1,2.`);
        else if (c.parete < 2) occhio(`Parete sottile: ${it(c.parete)} mm. Va bene per scorrere, meno per reggere carichi.`);
        if (c.F && c.F <= c.est + 1) no('flangia', 'La flangia deve essere più larga della sede.');
        if (c.F && v.spFlangia >= v.lunghezza) no('spFlangia', 'La flangia è spessa quanto tutta la boccola.');
        if (v.gola === 'si' && c.parete < 2.4) no('gola', 'Con questa parete la gola per il grasso la indebolirebbe troppo.');
      },
      costruisci(A, v, c) {
        const L = v.lunghezza;
        const s = Math.min(0.8, c.parete / 3, L / 6);
        const ri = c.foro / 2;
        const re = c.est / 2;
        const p = [[ri + s, 0]];
        if (c.F) p.push([c.F / 2 - 0.4, 0], [c.F / 2, 0.4], [c.F / 2, v.spFlangia], [re, v.spFlangia]);
        else p.push([re - s, 0], [re, s]);
        p.push([re, L - s], [re - s, L], [ri + s, L], [ri, L - s]);
        if (v.gola === 'si') { const m = L / 2; const g = Math.min(1, c.parete / 3); p.push([ri, m + 1.5 + g], [ri + g, m + 1.5], [ri + g, m - 1.5], [ri, m - 1.5 - g]); }
        p.push([ri, s]);
        return A.gira(p);
      },
      quote(v, c) {
        const L = v.lunghezza;
        const q = [
          { k: 'perno', da: [-c.foro / 2, L], a: [c.foro / 2, L], lato: 'sopra', t: 'Ø ' + it(c.foro) },
          { k: 'sede', da: [-c.est / 2, L], a: [c.est / 2, L], lato: 'sopra', t: 'Ø ' + it(c.est) },
          { k: 'lunghezza', da: [c.est / 2, 0], a: [c.est / 2, L], lato: 'dx', t: it(L) }
        ];
        if (c.F) q.push({ k: 'flangia', da: [-c.F / 2, 0], a: [c.F / 2, 0], lato: 'sotto', t: 'Ø ' + it(c.F) }, { k: 'spFlangia', da: [-c.F / 2, 0], a: [-c.F / 2, v.spFlangia], lato: 'sx', t: it(v.spFlangia) });
        return q;
      },
      assiale: true,
      titolo: (v) => `Boccola Ø ${it(v.perno)} in sede ${it(v.sede)}, lunga ${it(v.lunghezza)}`
    },
    {
      id: 'distanziale', nome: 'Distanziale', frase: 'Rondella, spessore o tubetto con il foro per la vite',
      campi: [
        conGioco('vite', 'Ø della vite o del perno', 10, 'l', { min: 1.5, max: 150 }),
        mm('esterno', 'Ø esterno', 24, { min: 4, max: 250 }),
        mm('spessore', 'Spessore', 12, { min: 0.6, max: 200 }),
        scelta('incasso', 'Incasso', [['no', 'Nessuno'], ['cilindrica', 'Testa cilindrica'], ['svasata', 'Testa svasata'], ['dado', 'Dado']], 'no'),
        mm('testa', 'Ø della testa', 16, { min: 3, max: 200, se: (v) => v.incasso === 'cilindrica' || v.incasso === 'svasata' }),
        mm('chiave', 'Chiave del dado', 17, { min: 4, max: 80, se: (v) => v.incasso === 'dado', aiuto: 'Distanza tra due lati piatti' }),
        mm('profondo', 'Profondità incasso', 6, { min: 0.5, max: 100, se: (v) => v.incasso === 'cilindrica' || v.incasso === 'dado' })
      ],
      calcola(v) {
        const foro = v.vite + gioco(v.viteG);
        const larga = v.incasso === 'dado' ? (v.chiave + 0.3) * 2 / Math.sqrt(3) : v.incasso === 'no' ? foro : v.testa + 0.4;
        const prof = v.incasso === 'svasata' ? (larga - foro) / 2 : v.incasso === 'no' ? 0 : v.profondo;
        return { foro, larga, prof };
      },
      controlla(v, c, no, occhio) {
        if (v.esterno < c.foro + 2) no('esterno', `Con un foro da ${it(c.foro)} il Ø esterno deve essere almeno ${it(Math.ceil(c.foro + 2))}.`);
        else if (v.esterno < c.foro + 4) occhio('Parete sotto i 2 mm: stringendo la vite può creparsi.');
        if (v.incasso !== 'no') {
          const k = v.incasso === 'dado' ? 'chiave' : 'testa';
          if (c.larga <= c.foro + 0.5) no(k, 'L\'incasso deve essere più largo del foro.');
          if (c.larga > v.esterno - 1.6) no(k, `L'incasso arriva al bordo: serve un Ø esterno di almeno ${it(Math.ceil(c.larga + 1.6))}.`);
          if (c.prof > v.spessore - 1) no(v.incasso === 'svasata' ? 'testa' : 'profondo', 'L\'incasso passa quasi da parte a parte: deve restare almeno 1 mm.');
        }
      },
      costruisci(A, v, c) {
        const S = v.spessore;
        const R = v.esterno / 2;
        const s = Math.min(0.5, S / 4, (R - c.foro / 2) / 3);
        let m = A.gira([[c.foro / 2, 0], [R - s, 0], [R, s], [R, S - s], [R - s, S], [c.foro / 2, S]]);
        if (v.incasso === 'cilindrica') m = m.subtract(A.cil(c.larga, c.prof + 1, S - c.prof));
        if (v.incasso === 'svasata') m = m.subtract(A.cil(c.foro, c.prof + 0.5, S - c.prof, c.larga + 1));
        if (v.incasso === 'dado') m = m.subtract(A.esagono(v.chiave + 0.3, c.prof + 1, S - c.prof));
        return m;
      },
      quote(v, c) {
        const S = v.spessore;
        const q = [
          { k: 'vite', da: [-c.foro / 2, 0], a: [c.foro / 2, 0], lato: 'sotto', t: 'Ø ' + it(c.foro) },
          { k: 'esterno', da: [-v.esterno / 2, 0], a: [v.esterno / 2, 0], lato: 'sotto', t: 'Ø ' + it(v.esterno) },
          { k: 'spessore', da: [v.esterno / 2, 0], a: [v.esterno / 2, S], lato: 'dx', t: it(S) }
        ];
        if (v.incasso !== 'no') q.push({ k: v.incasso === 'dado' ? 'chiave' : 'testa', da: [-c.larga / 2, S], a: [c.larga / 2, S], lato: 'sopra', t: v.incasso === 'dado' ? 'dado ' + it(v.chiave) : 'Ø ' + it(c.larga) });
        if (v.incasso === 'cilindrica' || v.incasso === 'dado') q.push({ k: 'profondo', da: [-v.esterno / 2, S - c.prof], a: [-v.esterno / 2, S], lato: 'sx', t: it(c.prof) });
        return q;
      },
      assiale: true,
      titolo: (v) => `Distanziale Ø ${it(v.vite)}, esterno ${it(v.esterno)}, spesso ${it(v.spessore)}`
    },
    {
      id: 'puleggia', nome: 'Puleggia', frase: 'Per il cavo, su cuscinetto o su perno',
      campi: [
        mm('esterno', 'Ø esterno', 90, { min: 15, max: 350 }),
        mm('larghezza', 'Larghezza', 24, { min: 5, max: 120 }),
        mm('cavo', 'Ø del cavo', 5, { min: 1, max: 20, aiuto: 'Con la guaina, se ce l\'ha' }),
        mm('gola', 'Profondità della gola', 9, { min: 1, max: 60 }),
        scelta('centro', 'Al centro', [['cuscinetto', 'Cuscinetto'], ['perno', 'Perno liscio']], 'cuscinetto'),
        scelta('sigla', 'Cuscinetto', CUSCINETTI.map((c) => [c[0], `${c[0]} (${c[1]}×${c[2]}×${c[3]})`]).concat([['altro', 'Altro']]), '6203', { se: (v) => v.centro === 'cuscinetto' }),
        conGioco('cuscE', 'Ø esterno del cuscinetto', 40, 'p', { min: 8, max: 200, se: (v) => v.centro === 'cuscinetto' && v.sigla === 'altro' }),
        mm('cuscS', 'Spessore del cuscinetto', 12, { min: 2, max: 60, se: (v) => v.centro === 'cuscinetto' && v.sigla === 'altro' }),
        scelta('quanti', 'Quanti cuscinetti', [['1', 'Uno, al centro'], ['2', 'Due, uno per lato']], '1', { se: (v) => v.centro === 'cuscinetto' }),
        conGioco('perno', 'Ø del perno', 12, 's', { min: 2, max: 150, se: (v) => v.centro === 'perno' }),
        mm('fori', 'Fori di alleggerimento', 6, { tipo: 'num', min: 0, max: 16, aiuto: '0 per la puleggia piena' })
      ],
      calcola(v) {
        const cs = CUSCINETTI.find((x) => x[0] === v.sigla);
        const E = v.centro === 'cuscinetto' ? (cs ? cs[2] : v.cuscE) : 0;
        const S = v.centro === 'cuscinetto' ? (cs ? cs[3] : v.cuscS) : 0;
        const sede = E ? E + gioco(cs ? 'p' : v.cuscEG) : 0;
        const foro = E ? E - Math.max(3, E * 0.14) : v.perno + gioco(v.pernoG);
        const R = v.esterno / 2;
        const ra = v.cavo / 2 + 0.25;
        const fondo = R - v.gola;             // raggio sul fondo della gola
        const apre = v.larghezza / 2 - Math.max(1.2, v.larghezza * 0.06);
        const mozzo = (E ? sede / 2 : foro / 2) + 3;
        const spazio = fondo - 3 - mozzo;
        const nf = Math.round(v.fori);
        const rf = (fondo - 3 + mozzo) / 2;
        const df = nf ? Math.min(spazio, 2 * rf * Math.sin(Math.PI / Math.max(3, nf)) - 4) : 0;
        const angolo = Math.atan2(apre - ra, Math.max(0.1, v.gola - ra)) * 180 / Math.PI;
        return { E, S, sede, foro, R, ra, fondo, apre, mozzo, nf, rf, df, angolo };
      },
      controlla(v, c, no, occhio) {
        if (v.gola < v.cavo * 0.6) no('gola', `Gola troppo bassa: il cavo da ${it(v.cavo)} salterebbe fuori.`);
        if (c.apre <= c.ra + 0.2) no('larghezza', `Per un cavo da ${it(v.cavo)} serve una larghezza di almeno ${it(Math.ceil(2 * c.ra + 3.4))}.`);
        if (c.fondo < c.mozzo) no(c.E ? 'esterno' : 'gola', `Tra gola e ${c.E ? 'cuscinetto' : 'perno'} non resta materiale: serve un Ø esterno di almeno ${it(Math.ceil(2 * (c.mozzo + v.gola)))}.`);
        if (c.E) {
          const serve = v.quanti === '2' ? 2 * c.S + 1.5 : c.S + 2;
          if (v.larghezza < serve) no('larghezza', `Con ${v.quanti === '2' ? 'due cuscinetti' : 'questo cuscinetto'} la larghezza deve essere almeno ${it(serve)}.`);
          const ultimo = v.sigla === 'altro' && v.cuscE <= 8.5;
          if (ultimo) no('cuscE', 'Cuscinetto troppo piccolo per avere un appoggio.');
        }
        if (c.nf && c.df < 4) no('fori', 'Non c\'è spazio per i fori di alleggerimento: metti 0.');
        if (c.nf === 1 || c.nf === 2) no('fori', 'Servono almeno 3 fori, altrimenti la puleggia gira sbilanciata. Oppure 0.');
        if (c.apre > c.ra + 0.2 && c.angolo < 38) occhio('Fianchi della gola ripidi: il bordo alto va stampato con i supporti. Con una puleggia più larga non servono.');
        occhio('Va stampata sdraiata, con almeno 4 pareti. Se regge un carico sopra le persone, provala prima con un peso in più.');
      },
      costruisci(A, v, c) {
        const l = v.larghezza / 2;
        const { R, ra, apre } = c;
        const cx = c.fondo + ra;
        // retta dal bordo (R, apre) tangente al fondo tondo della gola
        const dx = cx - R;
        const dz = -apre;
        const d = Math.hypot(dx, dz);
        const beta = Math.atan2(dz, dx) - Math.asin(Math.min(1, ra / d));
        const tl = Math.sqrt(Math.max(0, d * d - ra * ra));
        const tx = R + Math.cos(beta) * tl;
        const tz = apre + Math.sin(beta) * tl;
        const a0 = Math.atan2(tz, tx - cx);
        const p = [[c.foro / 2, -l], [R - 0.6, -l], [R, -l + 0.6], [R, -apre]];
        const N = 24;
        const da = 2 * Math.PI - a0;
        for (let i = 0; i <= N; i++) { const a = da + (a0 - da) * (i / N); p.push([cx + Math.cos(a) * ra, Math.sin(a) * ra]); }
        p.push([R, apre], [R, l - 0.6], [R - 0.6, l], [c.foro / 2, l]);
        let m = A.gira(p).translate([0, 0, l]);
        if (c.E) {
          const L = v.larghezza;
          if (v.quanti === '2') m = m.subtract(A.cil(c.sede, c.S + 1, L - c.S)).subtract(A.cil(c.sede, c.S + 1, -1));
          else m = m.subtract(A.cil(c.sede, (L + c.S) / 2 + 1, (L - c.S) / 2));
        }
        for (let i = 0; i < c.nf; i++) m = m.subtract(A.cil(c.df, v.larghezza + 2, -1).translate([c.rf, 0, 0]).rotate([0, 0, 360 / c.nf * i]));
        return m;
      },
      quote(v, c) {
        const L = v.larghezza;
        const q = [
          { k: 'esterno', da: [-c.R, 0], a: [c.R, 0], lato: 'sotto', t: 'Ø ' + it(v.esterno) },
          { k: 'larghezza', da: [c.R, 0], a: [c.R, L], lato: 'dx', t: it(L) },
          { k: 'gola', da: [-c.R, L], a: [-c.fondo, L], lato: 'sopra', t: it(v.gola) }
        ];
        if (c.E) q.push({ k: v.sigla === 'altro' ? 'cuscE' : 'sigla', da: [-c.sede / 2, L], a: [c.sede / 2, L], lato: 'sopra', t: 'Ø ' + it(c.sede) });
        else q.push({ k: 'perno', da: [-c.foro / 2, L], a: [c.foro / 2, L], lato: 'sopra', t: 'Ø ' + it(c.foro) });
        return q;
      },
      assiale: true,
      consiglio: 'Stampare sdraiata, almeno 4 pareti. Provarla con un peso maggiore prima di montarla.',
      titolo: (v) => `Puleggia Ø ${it(v.esterno)}×${it(v.larghezza)} cavo ${it(v.cavo)}${v.centro === 'cuscinetto' ? (v.sigla === 'altro' ? `, cuscinetto Ø ${it(v.cuscE)}` : `, cuscinetto ${v.sigla}`) : `, perno ${it(v.perno)}`}`
    },
    {
      id: 'tappo', nome: 'Tappo per tubo', frase: 'Chiude un tubolare tondo, quadrato o rettangolare',
      campi: [
        scelta('forma', 'Tubo', [['rett', 'Quadro o rettangolare'], ['tondo', 'Tondo']], 'rett'),
        mm('a', 'Lato lungo', 60, { min: 8, max: 250, nomeSe: (v) => (v.forma === 'tondo' ? 'Ø esterno del tubo' : 'Lato lungo'), aiuto: 'Misura esterna' }),
        mm('b', 'Lato corto', 40, { min: 8, max: 250, se: (v) => v.forma === 'rett', aiuto: 'Uguale al lungo se è quadro' }),
        mm('parete', 'Spessore del tubo', 2, { min: 0.5, max: 15 }),
        mm('raggio', 'Raggio dello spigolo', 4, { min: 0, max: 60, se: (v) => v.forma === 'rett', aiuto: 'Quello esterno, a occhio va bene' }),
        mm('profondita', 'Quanto entra', 18, { min: 4, max: 120 }),
        mm('testa', 'Spessore della testa', 4, { min: 1.2, max: 40 }),
        scelta('tenuta', 'Tenuta', [['0.2', 'Morbida'], ['0.4', 'Normale'], ['0.7', 'Dura']], '0.4'),
        mm('foro', 'Foro passante', 0, { min: 0, max: 100, aiuto: '0 se non serve, oppure il Ø della vite' })
      ],
      calcola(v) {
        const b = v.forma === 'tondo' ? v.a : v.b;
        const x = v.a - 2 * v.parete;
        const y = b - 2 * v.parete;
        const ri = Math.max(0.6, v.raggio - v.parete);
        const nAl = Math.max(2, Math.min(5, Math.round((v.profondita - 3) / 5)));
        return { b, x, y, ri, nAl, muro: Math.max(1.6, Math.min(2.6, Math.min(x, y) * 0.09)), foro: v.foro ? v.foro + 0.4 : 0 };
      },
      controlla(v, c, no, occhio) {
        if (Math.min(c.x, c.y) < 8) no('parete', 'Dentro il tubo restano meno di 8 mm: è troppo piccolo per un tappo ad alette.');
        if (v.forma === 'rett' && v.raggio > Math.min(v.a, v.b) / 2) no('raggio', 'Il raggio è più grande di mezzo lato.');
        if (c.foro && c.foro > Math.min(c.x, c.y) - 2 * c.muro - 3) no('foro', 'Il foro è troppo grande per questo tubo.');
        if (v.profondita < 8) occhio('Entra poco: per un tappo che resta fermo servono almeno 8-10 mm.');
      },
      costruisci(A, v, c) {
        const sag = (dx, r) => (v.forma === 'tondo' ? A.tondo(v.a + dx) : A.rett(v.a + dx, v.b + dx, r));
        const dentro = (dx, r) => (v.forma === 'tondo' ? A.tondo(c.x + dx) : A.rett(c.x + dx, c.y + dx, r));
        const t = v.testa;
        const s = Math.min(1.2, t / 2);
        // testa: si stampa a faccia in giù, con lo spigolo smussato
        let m = A.raccordo(sag(-2 * s, Math.max(0.3, v.raggio - s)), sag(0, v.raggio), s, 0).add(sag(0, v.raggio).extrude(t - s).translate([0, 0, s]));
        const P = v.profondita;
        const anello = (dx, h, z) => dentro(dx, c.ri).subtract(dentro(-0.8 - 2 * c.muro, Math.max(0.3, c.ri - c.muro))).extrude(h).translate([0, 0, z]);
        m = m.add(anello(-0.8, P, t));
        const tn = Number(v.tenuta);
        const passo = (P - 3) / c.nAl;
        const cavo = dentro(-0.8 - 2 * c.muro, Math.max(0.3, c.ri - c.muro)).extrude(P + 2).translate([0, 0, t]);
        for (let i = 0; i < c.nAl; i++) {
          const z = t + 1.5 + i * passo;
          // ogni aletta ha un invito: entra facile, esce a fatica
          m = m.add(A.raccordo(dentro(tn, c.ri), dentro(-0.9, c.ri), Math.min(2.4, passo * 0.7), z).subtract(cavo));
        }
        if (c.foro) m = m.subtract(A.cil(c.foro, t + P + 2, -1));
        return m;
      },
      quote(v, c) {
        const q = [
          { k: 'a', da: [-v.a / 2, 0], a: [v.a / 2, 0], lato: 'sotto', t: (v.forma === 'tondo' ? 'Ø ' : '') + it(v.a) },
          { k: 'parete', da: [-c.x / 2, v.testa + v.profondita], a: [c.x / 2, v.testa + v.profondita], lato: 'sopra', t: 'dentro ' + it(c.x) },
          { k: 'profondita', da: [c.x / 2, v.testa], a: [c.x / 2, v.testa + v.profondita], lato: 'dx', t: it(v.profondita) },
          { k: 'testa', da: [-v.a / 2, 0], a: [-v.a / 2, v.testa], lato: 'sx', t: it(v.testa) }
        ];
        if (c.foro) q.push({ k: 'foro', da: [-c.foro / 2, 0], a: [c.foro / 2, 0], lato: 'sotto', t: 'Ø ' + it(c.foro) });
        return q;
      },
      assiale: (v) => v.forma === 'tondo',
      quoteSopra: (v) => (v.forma === 'tondo' ? null : [
        { k: 'a', da: [-v.a / 2, -v.b / 2], a: [v.a / 2, -v.b / 2], lato: 'sotto', t: it(v.a) },
        { k: 'b', da: [v.a / 2, -v.b / 2], a: [v.a / 2, v.b / 2], lato: 'dx', t: it(v.b) },
        { k: 'raggio', da: [-v.a / 2, v.b / 2], a: [-v.a / 2 + Math.max(0.5, v.raggio), v.b / 2], lato: 'sopra', t: 'R ' + it(v.raggio) }
      ]),
      titolo: (v) => (v.forma === 'tondo' ? `Tappo per tubo Ø ${it(v.a)}×${it(v.parete)}` : `Tappo per tubo ${it(v.a)}×${it(v.b)}×${it(v.parete)}`)
    },
    {
      id: 'paracolpo', nome: 'Paracolpo', frase: 'Finecorsa o piedino in gomma (TPU), con la vite incassata',
      materiale: 'TPU',
      campi: [
        mm('esterno', 'Ø esterno', 40, { min: 8, max: 200 }),
        mm('altezza', 'Altezza', 22, { min: 4, max: 150 }),
        conGioco('vite', 'Ø della vite', 8, 'l', { min: 2, max: 30 }),
        mm('testa', 'Ø della testa', 16, { min: 4, max: 80, aiuto: 'Con la rondella, se la usi' }),
        mm('sotto', 'Gomma sotto la testa', 6, { min: 1.5, max: 100, aiuto: 'Quanto materiale stringe la vite' })
      ],
      calcola: (v) => ({ foro: v.vite + gioco(v.viteG), sede: v.testa + 1 }),
      controlla(v, c, no, occhio) {
        if (c.sede <= c.foro + 1) no('testa', 'La testa deve essere più larga della vite.');
        if (c.sede > v.esterno - 6) no('testa', `Attorno alla testa serve almeno 3 mm di gomma: Ø esterno minimo ${it(Math.ceil(c.sede + 6))}.`);
        if (v.sotto > v.altezza - 2) no('sotto', 'La testa della vite resterebbe in fuori.');
        else if (v.altezza - v.sotto < 8) occhio('La testa della vite è vicina alla superficie: sotto i colpi forti potrebbe toccare.');
      },
      costruisci(A, v, c) {
        const R = v.esterno / 2;
        const H = v.altezza;
        const r = Math.min(R - c.sede / 2 - 1, H / 3, R / 2.5);
        const p = [[c.foro / 2, 0], [R - 0.6, 0], [R, 0.6]];
        for (let i = 0; i <= 14; i++) { const a = Math.PI / 2 * i / 14; p.push([R - r + Math.cos(a) * r, H - r + Math.sin(a) * r]); }
        p.push([c.sede / 2, H], [c.sede / 2, v.sotto], [c.foro / 2, v.sotto]);
        return A.gira(p);
      },
      quote: (v, c) => [
        { k: 'vite', da: [-c.foro / 2, 0], a: [c.foro / 2, 0], lato: 'sotto', t: 'Ø ' + it(c.foro) },
        { k: 'esterno', da: [-v.esterno / 2, 0], a: [v.esterno / 2, 0], lato: 'sotto', t: 'Ø ' + it(v.esterno) },
        { k: 'testa', da: [-c.sede / 2, v.altezza], a: [c.sede / 2, v.altezza], lato: 'sopra', t: 'Ø ' + it(c.sede) },
        { k: 'altezza', da: [v.esterno / 2, 0], a: [v.esterno / 2, v.altezza], lato: 'dx', t: it(v.altezza) },
        { k: 'sotto', da: [-v.esterno / 2, 0], a: [-v.esterno / 2, v.sotto], lato: 'sx', t: it(v.sotto) }
      ],
      assiale: true,
      titolo: (v) => `Paracolpo Ø ${it(v.esterno)}×${it(v.altezza)} vite ${it(v.vite)}`
    },
    {
      id: 'pomello', nome: 'Pomello', frase: 'Per spine di regolazione e viti, con il dado incassato',
      campi: [
        mm('esterno', 'Ø esterno', 45, { min: 18, max: 120 }),
        mm('altezza', 'Altezza', 20, { min: 8, max: 80 }),
        scelta('dado', 'Filetto', DADI.map((d) => [d[0], d[1]]), '8', { aiuto: 'Il dado esagonale normale di quella misura' }),
        mm('lobi', 'Lobi', 6, { tipo: 'num', min: 0, max: 12, aiuto: '0 per un pomello tondo' }),
        scelta('passante', 'Foro', [['no', 'Cieco'], ['si', 'Passante']], 'no', { aiuto: 'Cieco: la vite non sbuca sopra' })
      ],
      calcola(v) {
        const d = dado(v.dado);
        const chiave = d[2] + 0.25;
        const lobi = Math.round(v.lobi);
        return { d, chiave, largo: chiave * 2 / Math.sqrt(3), alto: d[3] + 0.4, foro: Number(d[0]) + 0.5, lobi, incavo: lobi ? Math.min(v.esterno * 0.09, 5) : 0 };
      },
      controlla(v, c, no) {
        if (v.esterno - 2 * c.incavo < c.largo + 6) no('esterno', `Per un dado ${c.d[1]} serve un Ø esterno di almeno ${it(Math.ceil((c.largo + 6) / 0.82))}.`);
        if (v.altezza < c.alto + 4) no('altezza', `Per un dado ${c.d[1]} serve un'altezza di almeno ${it(Math.ceil(c.alto + 4))}.`);
        if (c.lobi === 1 || c.lobi === 2) no('lobi', 'Servono almeno 3 lobi. Oppure 0 per un pomello tondo.');
      },
      costruisci(A, v, c) {
        const R = v.esterno / 2;
        const N = c.lobi ? c.lobi * 24 : SEG;
        const bordo = (dr) => {
          const p = [];
          for (let i = 0; i < N; i++) { const a = 2 * Math.PI * i / N; const r = R - dr - (c.lobi ? c.incavo * (1 - Math.cos(c.lobi * a)) / 2 : 0); p.push([Math.cos(a) * r, Math.sin(a) * r]); }
          return A.sagoma(p);
        };
        const s = Math.min(2, v.altezza / 6);
        const H = v.altezza;
        const giro = bordo(0);
        // lo smusso segue i lobi: la sagoma si restringe salendo
        const smusso = () => giro.extrude(s, 0, 0, [(R - s) / R, (R - s) / R]);
        let m = giro.extrude(H - 2 * s).translate([0, 0, s]).add(smusso().translate([0, 0, H - s])).add(smusso().mirror([0, 0, 1]).translate([0, 0, s]));
        // si stampa con il dado verso l'alto: niente supporti
        const fondo = H - c.alto;
        m = m.subtract(A.esagono(c.chiave, c.alto + 1, fondo));
        const cieco = Math.max(2.4, H * 0.2);
        m = m.subtract(A.cil(c.foro, fondo + 1, v.passante === 'si' ? -1 : cieco));
        return m;
      },
      quote: (v, c) => [
        { k: 'esterno', da: [-v.esterno / 2, 0], a: [v.esterno / 2, 0], lato: 'sotto', t: 'Ø ' + it(v.esterno) },
        { k: 'altezza', da: [v.esterno / 2, 0], a: [v.esterno / 2, v.altezza], lato: 'dx', t: it(v.altezza) },
        { k: 'dado', da: [-c.largo / 2, v.altezza], a: [c.largo / 2, v.altezza], lato: 'sopra', t: 'dado ' + c.d[1] }
      ],
      quoteSopra: (v) => [{ k: 'lobi', da: [-v.esterno / 2, -v.esterno / 2], a: [v.esterno / 2, -v.esterno / 2], lato: 'sotto', t: 'Ø ' + it(v.esterno) }],
      titolo: (v) => `Pomello Ø ${it(v.esterno)} ${dado(v.dado)[1]}`
    }
  ];

  const ricetta = (id) => RICETTE.find((r) => r.id === id) || null;

  // ---------- valori ----------
  function predefiniti(id) {
    const v = {};
    for (const c of ricetta(id).campi) { v[c.k] = c.def; if (c.gioco) v[c.gioco] = c.giocoDef; }
    return v;
  }
  const visibili = (id, v) => ricetta(id).campi.filter((c) => !c.se || c.se(v));

  /** Valori puliti + errori (impediscono di creare) e avvisi (da sapere). */
  function controlla(id, grezzi) {
    const r = ricetta(id);
    const v = Object.assign(predefiniti(id), grezzi);
    const errori = [];
    const avvisi = [];
    const vis = new Set(visibili(id, v).map((c) => c.k));
    for (const c of r.campi) {
      if (c.tipo === 'scelta') { if (!c.voci.some((x) => x[0] === String(v[c.k]))) v[c.k] = c.def; else v[c.k] = String(v[c.k]); continue; }
      const n = typeof v[c.k] === 'number' ? v[c.k] : parseFloat(String(v[c.k]).replace(',', '.'));
      if (!vis.has(c.k)) { v[c.k] = Number.isFinite(n) ? n : c.def; continue; }
      if (!Number.isFinite(n)) { errori.push({ k: c.k, testo: 'Manca la misura.' }); v[c.k] = c.def; continue; }
      if (n < c.min || n > c.max) errori.push({ k: c.k, testo: `Deve stare tra ${it(c.min)} e ${it(c.max)}${c.tipo === 'num' ? '' : ' mm'}.` });
      v[c.k] = n;
      if (c.gioco && !GIOCHI.some((g) => g[0] === v[c.gioco])) v[c.gioco] = c.giocoDef;
    }
    const c = r.calcola(v);
    if (!errori.length) r.controlla(v, c, (k, testo) => { if (!errori.some((e) => e.k === k)) errori.push({ k, testo }); }, (t) => avvisi.push(t));
    return { v, c, errori, avvisi };
  }

  // ---------- solido, disegno, file ----------
  const poligoni = (cs) => cs.toPolygons().map((p) => p.map((q) => [n1(q[0]), n1(q[1])]));

  function costruisci(w, id, grezzi) {
    const k = controlla(id, grezzi);
    if (k.errori.length) return { ok: false, errori: k.errori, avvisi: k.avvisi };
    return conPulizia(w, () => solido(w, id, k));
  }

  function solido(w, id, k) {
    const r = ricetta(id);
    const A = attrezzi(w);
    const m = r.costruisci(A, k.v, k.c);
    const stato = m.status();
    const vol = m.volume();
    if ((typeof stato === 'string' ? stato : stato && stato.value) !== 'NoError' && stato !== 0) throw new Error('Forma non valida con queste misure.');
    if (!(vol > 0)) throw new Error('Con queste misure non resta materiale.');
    const bb = m.boundingBox();
    const mesh = m.getMesh();
    const np = mesh.numProp;
    const nv = mesh.vertProperties.length / np;
    const vertici = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) for (let c = 0; c < 3; c++) vertici[i * 3 + c] = mesh.vertProperties[i * np + c];
    const out = {
      ok: true, errori: [], avvisi: k.avvisi, tipo: id, valori: k.v,
      titolo: r.titolo(k.v),
      ingombro: [0, 1, 2].map((i) => Math.round((bb.max[i] - bb.min[i]) * 10) / 10),
      volume: vol, superficie: m.surfaceArea(), buchi: m.genus(), corpi: m.decompose().length,
      vertici, triangoli: new Uint32Array(mesh.triVerts),
      assiale: !!r.assiale && (!r.assiale.call || r.assiale(k.v)),
      sezione: poligoni(m.rotate([90, 0, 0]).slice(0)),
      profilo: poligoni(m.rotate([90, 0, 0]).project()),
      sopra: r.quoteSopra && r.quoteSopra(k.v, k.c) ? poligoni(m.project()) : null,
      quote: r.quote(k.v, k.c),
      quoteSopra: (r.quoteSopra && r.quoteSopra(k.v, k.c)) || []
    };
    return out;
  }

  /** Peso, tempo e costo a occhio: il conto vero lo fa Bambu Studio. */
  const DENSITA = { PETG: 1.27, PLA: 1.24, ASA: 1.07, ABS: 1.04, TPU: 1.21, 'PA-CF': 1.18, 'PETG-CF': 1.29 };
  function stima(solido, o) {
    const pieno = Math.max(0.05, Math.min(1, (Number(o.riempimento) || 30) / 100));
    const muro = 1.7; // 4 pareti da 0,42
    const guscio = Math.min(solido.volume, solido.superficie * muro * 0.9);
    const plastica = pieno >= 0.99 ? solido.volume : guscio + (solido.volume - guscio) * pieno;
    const grammi = plastica / 1000 * (DENSITA[o.materiale] || 1.27);
    const strati = Math.max(1, solido.ingombro[2] / 0.2);
    const portata = o.materiale === 'TPU' ? 3 : 8; // mm³ al secondo, media con spostamenti e curve
    const minuti = strati * Math.max(6, plastica / strati / portata + 3) / 60 + 5;
    return { grammi: Math.round(grammi * 10) / 10, minuti: Math.max(1, Math.round(minuti / 5) * 5 || 5), euro: Math.round(grammi / 1000 * (Number(o.kg) || 22) * 100) / 100 };
  }

  function stl(s) {
    const n = s.triangoli.length / 3;
    const b = new ArrayBuffer(84 + n * 50);
    const d = new DataView(b);
    d.setUint32(80, n, true);
    const P = s.vertici;
    for (let t = 0, o = 84; t < n; t++, o += 50) {
      const [i, j, k] = [0, 1, 2].map((q) => s.triangoli[t * 3 + q] * 3);
      const u = [P[j] - P[i], P[j + 1] - P[i + 1], P[j + 2] - P[i + 2]];
      const w = [P[k] - P[i], P[k + 1] - P[i + 1], P[k + 2] - P[i + 2]];
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(nn[0], nn[1], nn[2]) || 1;
      for (let c = 0; c < 3; c++) d.setFloat32(o + c * 4, nn[c] / l, true);
      [i, j, k].forEach((q, x) => { for (let c = 0; c < 3; c++) d.setFloat32(o + 12 + x * 12 + c * 4, P[q + c], true); });
    }
    return b;
  }

  const xml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** I file dentro un .3mf (lo zip lo fa chi chiama). */
  function voci3mf(s, nome, descrizione) {
    const f = (x) => String(Math.round(x * 1e4) / 1e4);
    const v = [];
    for (let i = 0; i < s.vertici.length; i += 3) v.push(`<vertex x="${f(s.vertici[i])}" y="${f(s.vertici[i + 1])}" z="${f(s.vertici[i + 2])}"/>`);
    const t = [];
    for (let i = 0; i < s.triangoli.length; i += 3) t.push(`<triangle v1="${s.triangoli[i]}" v2="${s.triangoli[i + 1]}" v3="${s.triangoli[i + 2]}"/>`);
    return {
      '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      '3D/3dmodel.model': `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="it-IT" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${xml(nome)}</metadata><metadata name="Application">PartVault Studio</metadata><metadata name="Description">${xml(descrizione || '')}</metadata><resources><object id="1" name="${xml(nome)}" type="model"><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`
    };
  }

  /** "Ø del perno 20 (scorrevole), Ø della sede 25 (preciso), ..." */
  function descrivi(id, v) {
    return visibili(id, v).filter((c) => !(c.k === 'foro' && !v.foro)).map((c) => {
      const nome = c.nomeSe ? c.nomeSe(v) : c.nome;
      if (c.tipo === 'scelta') return `${nome}: ${(c.voci.find((x) => x[0] === String(v[c.k])) || [0, v[c.k]])[1].toLowerCase()}`;
      const g = c.gioco ? GIOCHI.find((x) => x[0] === v[c.gioco]) : null;
      return `${nome} ${it(v[c.k])}${g ? ` (${g[1].toLowerCase()})` : ''}`;
    }).map((x, i) => (i ? x.charAt(0).toLowerCase().replace('ø', 'Ø') + x.slice(1) : x)).join(', ');
  }
  /** Solo quello che è cambiato, per la nota di revisione. */
  function differenze(id, a, b) {
    return visibili(id, b).filter((c) => String(a[c.k]) !== String(b[c.k]) || (c.gioco && a[c.gioco] !== b[c.gioco])).map((c) => {
      const nome = c.nomeSe ? c.nomeSe(b) : c.nome;
      const dico = (v) => (c.tipo === 'scelta' ? (c.voci.find((x) => x[0] === String(v[c.k])) || [0, v[c.k]])[1] : it(Number(v[c.k])) + (c.gioco && a[c.gioco] !== b[c.gioco] ? ' ' + (GIOCHI.find((x) => x[0] === v[c.gioco]) || ['', ''])[1].toLowerCase() : ''));
      return `${nome} ${dico(a)} → ${dico(b)}`;
    }).join(', ');
  }

  return { RICETTE, GIOCHI, CUSCINETTI, DADI, DENSITA, ricetta, predefiniti, visibili, controlla, costruisci, stima, stl, voci3mf, descrivi, differenze, gioco, it };
});
