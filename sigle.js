/*
 * PartVault Studio — sigle delle bobine e degli ordini
 * ------------------------------------------------------------------
 * Funzioni PURE. Fino alla 9.8 il codice di una bobina era marca-tipo-colore (BAM-PLA-ROS): Rosso e Rosa
 * antico davano lo stesso, e due dispositivi scollegati potevano darne uno uguale a due bobine diverse.
 * Ora è una sigla a caso di quattro caratteri (K7M3), e per gli ordini ORD-7FQ2.
 *
 *   - niente caratteri che si confondono a voce o a mano: 0/O, 1/I/L, 2/Z, 5/S, 6/G, 8/B, U/V, Q
 *   - comincia con una lettera (un foglio di calcolo leggerebbe 4E77 come un numero) e ha almeno una cifra
 *   - è diversa da tutte le altre in almeno due caratteri: sbagliandone uno non si prende un'altra bobina
 *   - non torna mai: si guardano anche le bobine eliminate e gli ordini archiviati
 *
 * I codici vecchi restano validi, sono già sulle etichette. Cambia solo chi ne aveva uno in comune.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PVSigle = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const LETTERE = 'ACDEFHJKMNPRTVWXY';
  const CIFRE = '3479';
  const TUTTI = LETTERE + CIFRE;
  const ORDINE = 'ORD-';

  const pulito = (v) => String(v === null || v === undefined ? '' : v).trim().toUpperCase();

  function impronta(testo) {
    let h = 0x811c9dc5;
    for (let i = 0; i < testo.length; i++) h = Math.imul(h ^ testo.charCodeAt(i), 0x01000193) >>> 0;
    return h;
  }
  // Numeri a caso "ripetibili": due dispositivi che cambiano lo stesso doppione scelgono la stessa sigla
  function dado(seme) {
    let s = impronta(String(seme)) || 1;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function caso() {
    const c = typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto : null;
    return c ? c.getRandomValues(new Uint32Array(1))[0] / 4294967296 : Math.random();
  }

  const pezzoDi = (codice) => (codice.startsWith(ORDINE) ? codice.slice(ORDINE.length) : codice);
  const diversi = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };

  /** Una sigla libera. `usate` è l'elenco di tutti i codici mai dati, di qualunque forma. */
  function nuova(usate, opz) {
    const o = opz || {};
    const tira = o.rnd || caso;
    const prefisso = o.prefisso || '';
    const occupate = new Set();
    for (const u of usate || []) { const p = pulito(u); if (p) occupate.add(p); }
    const vicine = Array.from(occupate).map(pezzoDi);
    for (let lunga = o.lunga || 4; lunga < 9; lunga++) {
      const pari = vicine.filter((v) => v.length === lunga);
      for (let n = 0; n < 400; n++) {
        let s = LETTERE[Math.floor(tira() * LETTERE.length)];
        for (let i = 1; i < lunga; i++) s += TUTTI[Math.floor(tira() * TUTTI.length)];
        if (!/\d/.test(s)) { const i = 1 + Math.floor(tira() * (lunga - 1)); s = s.slice(0, i) + CIFRE[Math.floor(tira() * CIFRE.length)] + s.slice(i + 1); }
        if (occupate.has(prefisso + s) || pari.some((v) => diversi(v, s) < 2)) continue;
        return prefisso + s;
      }
    }
    return prefisso + LETTERE[0] + Date.now().toString(36).toUpperCase();
  }

  const bobina = (bobine) => nuova((bobine || []).filter(Boolean).flatMap((f) => [f.code, f.codicePrima]));
  const ordine = (righe) => nuova((righe || []).filter(Boolean).map((j) => j.orderRef), { prefisso: ORDINE });

  /** Il codice scritto a mano è già di un'altra bobina? Restituisce quella bobina. */
  function occupata(codice, bobine, saltaId) {
    const c = pulito(codice);
    return c ? (bobine || []).find((f) => f && !f.deleted && f.id !== saltaId && pulito(f.code) === c) || null : null;
  }

  /**
   * Bobine diverse con lo stesso codice: lo tiene la più vecchia (è quella che ha più probabilità di avere
   * già l'etichetta), le altre prendono una sigla. Il codice di prima resta scritto in `codicePrima` finché
   * non si ristampa l'etichetta: finché c'è, l'app lo ricorda.
   */
  function separaDoppioni(bobine, adesso) {
    const lista = Array.isArray(bobine) ? bobine : [];
    const per = new Map();
    for (const f of lista) {
      if (!f || f.deleted) continue;
      const c = pulito(f.code);
      if (!per.has(c)) per.set(c, []);
      per.get(c).push(f);
    }
    const daCambiare = [];
    for (const [c, stesse] of per) {
      if (!c) { daCambiare.push(...stesse); continue; }
      if (stesse.length < 2) continue;
      stesse.sort((a, b) => (Date.parse(a.createdAt || 0) || 0) - (Date.parse(b.createdAt || 0) || 0) || (String(a.id) < String(b.id) ? -1 : 1));
      daCambiare.push(...stesse.slice(1));
    }
    if (!daCambiare.length) return { bobine: lista, cambiate: [] };
    daCambiare.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
    const usate = lista.filter(Boolean).flatMap((f) => [f.code, f.codicePrima]).filter(Boolean);
    const quando = adesso || new Date().toISOString();
    const nuove = new Map();
    for (const f of daCambiare) {
      const code = nuova(usate, { rnd: dado(f.id) });
      usate.push(code);
      nuove.set(f, Object.assign({}, f, { code, codicePrima: f.code || '', updatedAt: quando }));
    }
    return {
      bobine: lista.map((f) => nuove.get(f) || f),
      cambiate: daCambiare.map((f) => ({ id: f.id, da: f.code || '', a: nuove.get(f).code }))
    };
  }

  return { LETTERE, CIFRE, ORDINE, nuova, bobina, ordine, occupata, separaDoppioni, diversi, dado };
});
