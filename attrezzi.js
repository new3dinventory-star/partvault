/*
 * PartVault Studio — su quali attrezzi va bene un ricambio
 * ------------------------------------------------------------------
 * Funzioni PURE. Marca e modello della scheda restano quelli principali (decidono codice e cartella
 * su Drive). `scheda.compat` elenca gli altri attrezzi che montano lo stesso pezzo:
 *
 *   compat = [{ brand: 'Technogym', model: 'Selection' }, { brand: 'Matrix', model: '' }]
 *
 * Un modello vuoto vuol dire tutta la marca. Lo stesso elenco arriva alla vetrina pubblica.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PVAttrezzi = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const pulita = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const chiave = (s) => pulita(s).toLowerCase();
  const it = (a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' });

  /** Elenco ordinato, senza doppioni, senza righe vuote e senza ripetere l'attrezzo principale. */
  function pulisci(lista, brand, model) {
    const visti = new Set([chiave(brand) + '|' + chiave(model)]);
    const out = [];
    for (const x of Array.isArray(lista) ? lista : []) {
      const r = { brand: pulita(x && x.brand).slice(0, 80), model: pulita(x && x.model).slice(0, 80) };
      const k = chiave(r.brand) + '|' + chiave(r.model);
      if (!r.brand || visti.has(k)) continue;
      visti.add(k);
      out.push(r);
    }
    return out.sort((a, b) => it(a.brand, b.brand) || it(a.model, b.model)).slice(0, 60);
  }

  const altri = (p) => pulisci(p && p.compat, p && p.brand, p && p.model);
  const tutti = (p) => (p && (p.brand || p.model) ? [{ brand: pulita(p.brand), model: pulita(p.model) }] : []).concat(altri(p));

  /** Va bene per questa marca (e, se indicato, per questo modello)? */
  function vaBene(p, brand, model) {
    const b = chiave(brand);
    const m = chiave(model);
    if (!b && !m) return true;
    return tutti(p).some((a, i) => {
      if (b && chiave(a.brand) !== b) return false;
      if (!m) return true;
      // "tutta la marca" vale per ogni suo modello; sulla riga principale vuoto vuol dire universale, come prima
      return chiave(a.model) === m || (!a.model && i > 0 && !!b);
    });
  }

  const nome = (a, sep) => [a.brand, a.model].filter(Boolean).join(sep === undefined ? ' ' : sep);
  /** "Technogym Selection, Matrix" — massimo n nomi, poi "e altri 3" */
  function testo(lista, n) {
    const nomi = lista.map((a) => nome(a));
    if (!n || nomi.length <= n) return nomi.join(', ');
    const resto = nomi.length - n;
    return `${nomi.slice(0, n).join(', ')} e ${resto === 1 ? 'un altro' : 'altri ' + resto}`;
  }

  /** L'attrezzo da scrivere per primo: quello che si sta cercando, altrimenti il principale. */
  function inTesta(p, brand, model) {
    const t = tutti(p);
    if (!t.length) return { primo: null, altri: [] };
    const b = chiave(brand);
    const m = chiave(model);
    let i = 0;
    if (b) {
      i = t.findIndex((a) => chiave(a.brand) === b && (!m || chiave(a.model) === m));
      if (i < 0) i = t.findIndex((a) => chiave(a.brand) === b);
      if (i < 0) i = 0;
    }
    return { primo: t[i], altri: t.filter((_, k) => k !== i) };
  }

  const unici = (lista) => {
    const m = new Map();
    for (const x of lista) if (x && !m.has(chiave(x))) m.set(chiave(x), x);
    return Array.from(m.values()).sort(it);
  };
  const marche = (parti) => unici(parti.flatMap((p) => tutti(p).map((a) => a.brand)));
  const modelli = (parti, brand) => unici(parti.flatMap((p) => tutti(p).filter((a) => !brand || chiave(a.brand) === chiave(brand)).map((a) => a.model)));
  /** Testo in cui cercare. */
  const ricerca = (p) => altri(p).map((a) => nome(a)).join(' ');

  /** Come si confronta quello che scrive il cliente: "32mm", "32 mm", "60x40" e "60 × 40" sono la stessa cosa. */
  const testoDaCercare = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[ø⌀]/g, ' ').replace(/(\d),(?=\d)/g, '$1.').replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1 x ').replace(/(\d)\s*(mm|cm|mt?|kg|gr?|ml)\b/g, '$1 $2')
    .replace(/\s+/g, ' ').trim();

  return { pulisci, altri, tutti, vaBene, testo, nome, inTesta, marche, modelli, ricerca, testoDaCercare };
});
