/*
 * PartVault Studio — piatti di stampa, orari e stampe fallite
 * ------------------------------------------------------------------
 * Funzioni PURE. Prima il tempo di un ordine era "tempo di un pezzo × quantità": dieci boccole che
 * stanno tutte su un piatto risultavano dieci stampe. Con due campi in più nella scheda
 *
 *   platePieces    quanti pezzi stanno su un piatto (vuoto = non indicato, si conta come prima)
 *   plateMinutes   quanto dura il piatto pieno (vuoto = tempo di un pezzo × pezzi)
 *
 * l'ordine diventa un numero di piatti, e ogni piatto ha la sua durata.
 *
 *   ordine.platesDone   piatti già finiti
 *   ordine.scarti       stampe fallite: [{ i, t, p: quanto era avanti %, g, m: minuti, e: euro, w: motivo, n: nota, o, fil }]
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PVPiatti = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const intero = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : 0; };
  const num = (v) => { const n = Number(v); return v !== '' && v !== null && v !== undefined && Number.isFinite(n) && n > 0 ? n : 0; };

  const perPiatto = (p) => intero(p && p.platePieces);

  /** Durata di un piatto con k pezzi. Tra un pezzo solo e il piatto pieno si va in proporzione. */
  function minuti(p, k) {
    const n = perPiatto(p);
    const uno = num(p && p.printTimeMinutes);
    const pieno = num(p && p.plateMinutes);
    if (k <= 0) return 0;
    if (n > 1 && pieno) {
      if (k >= n) return pieno;
      if (uno && uno < pieno) return uno + (pieno - uno) * (k - 1) / (n - 1);
      return pieno * k / n;
    }
    if (n === 1 && pieno && !uno) return pieno * k;
    return uno * k;
  }

  /** Minuti di un pezzo quando il piatto è pieno: è la base per corrente e usura. */
  function perPezzo(p) {
    const n = perPiatto(p) || 1;
    return minuti(p, n) / n;
  }

  /**
   * L'ordine diviso in piatti.
   * contati: false se la scheda non dice quanti pezzi stanno su un piatto (allora è una stampa sola).
   */
  function piano(p, qty, fatti) {
    const q = Math.max(1, intero(qty));
    const n = perPiatto(p);
    const pezzi = [];
    if (!n) pezzi.push(q);
    else for (let r = q; r > 0; r -= n) pezzi.push(Math.min(n, r));
    const f = n ? Math.min(pezzi.length, Math.max(0, intero(fatti))) : 0;
    const durate = pezzi.map((k) => minuti(p, k));
    const somma = (a) => a.reduce((x, y) => x + y, 0);
    return {
      contati: n > 0,
      piatti: pezzi.length,
      fatti: f,
      pezzi,
      durate,
      minuti: Math.round(somma(durate)),
      restanti: Math.round(somma(durate.slice(f))),
      attuale: Math.min(pezzi.length, f + 1),
      minutiAttuale: durate[f] || 0,
      pezziAttuale: pezzi[f] || 0,
      pezziFatti: somma(pezzi.slice(0, f))
    };
  }

  /** Quanti pezzi stanno su un letto, in fila e affiancati (stima: non incastra le forme). */
  function quantiCiStanno(dims, letto, aria) {
    if (!dims || !letto || !(dims.x > 0) || !(dims.y > 0)) return 0;
    const g = aria === undefined ? 5 : aria;
    const L = letto.x - 6; // un bordo dove non si stampa
    const P = letto.y - 6;
    if (dims.z && letto.z && dims.z > letto.z) return 0;
    const griglia = (a, b) => Math.max(0, Math.floor((L + g) / (a + g))) * Math.max(0, Math.floor((P + g) / (b + g)));
    return Math.max(griglia(dims.x, dims.y), griglia(dims.y, dims.x));
  }

  // ---------- quando finisce ----------
  // Un piatto può finire di notte, ma il successivo parte solo quando in officina c'è qualcuno.
  function orario(da, a) {
    const x = Number(da);
    const y = Number(a);
    const ok = da !== '' && da !== null && da !== undefined && a !== '' && a !== null && a !== undefined;
    if (!ok || !(x >= 0 && x < 24) || !(y >= 0 && y <= 24) || x === y) return null;
    return x === 0 && y === 24 ? null : { da: x, a: y }; // 22-6 è un turno di notte: finisce il giorno dopo
  }
  function primaPartenza(t, or) {
    if (!or) return t;
    const d = new Date(t);
    const ora = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    if (or.a < or.da ? ora >= or.da || ora < or.a : ora >= or.da && ora < or.a) return t;
    if (ora >= or.da) d.setDate(d.getDate() + 1);
    d.setHours(Math.floor(or.da), Math.round((or.da % 1) * 60), 0, 0);
    return d.getTime();
  }
  /** Una fila di piatti uno dopo l'altro: [{ da, a }] in ms. */
  function programma(durate, inizio, or) {
    let t = inizio;
    return durate.map((m) => {
      const da = primaPartenza(t, or);
      t = da + m * 60000;
      return { da, a: t };
    });
  }

  // ---------- stampe fallite ----------
  const MOTIVI = ['Staccata dal piatto', 'Filamento', 'Ugello o estrusione', 'Corrente', 'File o misure', 'Altro'];

  function costoScarto(g, m, tariffe) {
    const t = tariffe || {};
    const mat = num(g) / 1000 * num(t.kg);
    const cor = num(m) / 60 * num(t.watt) / 1000 * num(t.kwh);
    return Math.round((mat + cor) * 100) / 100;
  }

  const scarti = (j) => (j && Array.isArray(j.scarti) ? j.scarti.filter((s) => s && s.i && !s.x) : []);

  /** Le stampe fallite di un gruppo di ordini. `stampe` conta anche quelle riuscite. */
  function riepilogo(ordini, pianoDi) {
    const r = { fallite: 0, stampe: 0, grammi: 0, minuti: 0, euro: 0, motivi: [], ultima: null };
    const per = new Map();
    for (const j of ordini) {
      if (!j || j.eliminato || j.fromStock) continue;
      const pn = pianoDi ? pianoDi(j) : null;
      const finito = j.status === 'Pronto' || j.status === 'Completato';
      r.stampe += finito ? (pn ? pn.piatti : 1) : (pn ? pn.fatti : 0);
      for (const s of scarti(j)) {
        r.fallite++;
        r.stampe++;
        r.grammi += num(s.g);
        r.minuti += num(s.m);
        r.euro += num(s.e);
        const w = s.w || 'Altro';
        per.set(w, (per.get(w) || 0) + 1);
        if (!r.ultima || s.t > r.ultima.t) r.ultima = s;
      }
    }
    r.grammi = Math.round(r.grammi * 10) / 10;
    r.euro = Math.round(r.euro * 100) / 100;
    r.motivi = Array.from(per.entries()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    return r;
  }

  /** Due copie dello stesso ordine: le stampe fallite segnate sui due dispositivi si sommano. */
  function unisciOrdine(vince, altro) {
    if (!altro || !Array.isArray(altro.scarti) || !altro.scarti.length) return vince;
    const per = new Map();
    for (const s of altro.scarti.concat(vince.scarti || [])) {
      if (!s || !s.i) continue;
      const c = per.get(s.i);
      per.set(s.i, c && c.x && !s.x ? c : s); // un annullamento resta tale
    }
    const uniti = Array.from(per.values()).sort((a, b) => (a.t || 0) - (b.t || 0) || (a.i < b.i ? -1 : 1));
    if (JSON.stringify(uniti) === JSON.stringify(vince.scarti || [])) return vince;
    // un istante più avanti: un dispositivo con una versione precedente tiene la copia più recente
    const t = Date.parse(vince.updatedAt || 0) || 0;
    return Object.assign({}, vince, { scarti: uniti, updatedAt: t ? new Date(t + 1).toISOString() : vince.updatedAt });
  }

  return { perPiatto, minuti, perPezzo, piano, quantiCiStanno, orario, primaPartenza, programma, MOTIVI, costoScarto, scarti, riepilogo, unisciOrdine };
});
