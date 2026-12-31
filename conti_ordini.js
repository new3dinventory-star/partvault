/*
 * PartVault Studio — un ordine, più pezzi
 * ------------------------------------------------------------------
 * Funzioni PURE. Nell'archivio ogni riga di `printQueue` è rimasta quello che era: un pezzo, con la sua
 * stampante, i suoi piatti e il suo stato. Dalla 10.0 le righe con lo stesso `orderId` sono un ordine solo.
 * Cliente, riferimento, consegna, priorità e nota dell'ordine sono scritti su ognuna: un dispositivo con
 * una versione precedente vede righe normali e continua a lavorarci.
 *
 * Un pezzo che in parte c'è già e in parte va stampato sono due righe: una `fromStock`, già pronta, e una
 * in coda. A video tornano una voce sola. I pezzi delle righe `fromStock` non ancora consegnate sono
 * "impegnati": sono sullo scaffale, ma hanno già un cliente.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PVOrdini = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const testo = (v) => String(v === null || v === undefined ? '' : v).trim();
  const pezzi = (j) => Math.max(1, parseInt(j.qty || 1, 10) || 1);
  const ms = (v) => Date.parse(v || 0) || 0;
  const chiusa = (j) => j.status === 'Completato';
  // Archiviare un ordine finito lo segnava "deleted": è ancora un ordine consegnato, non uno tolto
  const valida = (j) => !!j && !!j.id && !j.eliminato && (!j.deleted || chiusa(j));
  const avviata = (j) => !j.fromStock && (j.status === 'In stampa' || j.status === 'Pronto' || Number(j.platesDone) > 0);
  const PESO = { urgente: 0, alta: 1, normale: 2 };
  const priorita = (j) => { const p = testo(j.priority).toLowerCase(); return p in PESO ? p : p === 'urgent' ? 'urgente' : p === 'high' ? 'alta' : 'normale'; };

  /** Per il magazzino o per qualcuno? Le righe di prima della 10.0 lo dicono solo con il nome del cliente. */
  function perMagazzino(j) {
    if (typeof j.forStock === 'boolean') return j.forStock;
    return ['', 'magazzino', 'scorta', 'scorta magazzino'].includes(testo(j.client).toLowerCase());
  }

  function chiave(j) {
    if (j.orderId) return 'o:' + j.orderId;
    if (j.bundleId) return 'k:' + j.bundleId;
    const ref = testo(j.orderRef).toLowerCase();
    const chi = testo(j.client).toLowerCase();
    // lo stesso riferimento usato di nuovo mesi dopo non riapre l'ordine archiviato
    return ref && chi ? `r:${ref}|${chi}${j.deleted ? '|archivio' : ''}` : 'j:' + j.id;
  }

  function ordine(k, righe) {
    righe.sort((a, b) => ms(a.createdAt) - ms(b.createdAt) || (a.id < b.id ? -1 : 1));
    const aperte = righe.filter((j) => !chiusa(j));
    const conta = aperte.length ? aperte : righe;
    const ultima = righe.reduce((a, b) => (ms(b.updatedAt) > ms(a.updatedAt) ? b : a));
    const primo = (campo) => testo(ultima[campo]) || testo((righe.find((j) => testo(j[campo])) || {})[campo]);
    const date = conta.map((j) => testo(j.dueDate)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const somma = (f) => righe.reduce((n, j) => n + (f(j) ? pezzi(j) : 0), 0);
    const tutti = somma(() => true);
    const pronti = somma((j) => j.status === 'Pronto');
    const consegnati = somma(chiusa);
    const inStampa = somma((j) => j.status === 'In stampa');
    const iniziato = inStampa || consegnati || righe.some((j) => !j.fromStock && (j.status === 'Pronto' || Number(j.platesDone) > 0));
    return {
      chiave: k, righe, aperte,
      cliente: primo('client'), magazzino: righe.every(perMagazzino),
      ref: primo('orderRef'), rifCliente: primo('clientRef'), nota: primo('orderNote'),
      consegna: date[0] || '', priorita: conta.map(priorita).sort((a, b) => PESO[a] - PESO[b])[0],
      pezzi: tutti, pronti, consegnati, inStampa, fatti: pronti + consegnati,
      stato: !aperte.length ? 'chiuso' : aperte.every((j) => j.status === 'Pronto') ? 'pronto' : iniziato ? 'lavorazione' : 'iniziare',
      creato: Math.min(...righe.map((j) => ms(j.createdAt) || Infinity)), toccato: ms(ultima.updatedAt),
      chiusoIl: aperte.length ? 0 : Math.max(...righe.map((j) => ms(j.completedAt || j.updatedAt)))
    };
  }

  function raggruppa(lista) {
    const per = new Map();
    for (const j of lista || []) {
      if (!valida(j)) continue;
      const k = chiave(j);
      if (!per.has(k)) per.set(k, []);
      per.get(k).push(j);
    }
    return Array.from(per, ([k, righe]) => ordine(k, righe));
  }
  /** L'ordine di cui fa parte una riga. */
  function diRiga(lista, id) {
    const j = (lista || []).find((x) => x && x.id === id);
    if (!j || !valida(j)) return null;
    const k = chiave(j);
    return ordine(k, lista.filter((x) => valida(x) && chiave(x) === k));
  }

  /** Le righe di un ordine come le legge una persona: un pezzo, una voce. I Kit restano insieme. */
  function voci(o) {
    const per = new Map();
    for (const j of o.righe) {
      const k = `${j.bundleId || ''}|${j.partId}`;
      if (!per.has(k)) per.set(k, { chiave: k, partId: j.partId, nome: j.partName || j.partId, bundleId: j.bundleId || '', righe: [], qty: 0, scaffale: 0, inCoda: 0, inStampa: 0, pronti: 0, consegnati: 0 });
      const v = per.get(k);
      const n = pezzi(j);
      v.righe.push(j);
      v.qty += n;
      if (j.fromStock) v.scaffale += n;
      if (chiusa(j)) v.consegnati += n;
      else if (j.status === 'Pronto') v.pronti += n;
      else if (j.status === 'In stampa') v.inStampa += n;
      else v.inCoda += n;
    }
    const out = Array.from(per.values());
    const kit = new Map();
    for (const v of out) if (v.bundleId && !kit.has(v.bundleId)) kit.set(v.bundleId, kit.size);
    return out.sort((a, b) => (kit.get(a.bundleId) ?? 1e6) - (kit.get(b.bundleId) ?? 1e6));
  }
  function kitDi(o) {
    const per = new Map();
    for (const j of o.righe) {
      if (j.bundleId && !per.has(j.bundleId)) per.set(j.bundleId, { id: j.bundleId, nome: j.bundleName || 'Kit', qty: Math.max(1, parseInt(j.bundleQty || 1, 10) || 1), prezzo: j.bundlePrice });
    }
    return Array.from(per.values());
  }

  /** Pezzi che sono ancora sullo scaffale ma hanno già un ordine. partId -> quanti. */
  function impegnati(lista, tranne) {
    const m = new Map();
    for (const j of lista || []) {
      if (!j || j.deleted || !j.fromStock || chiusa(j) || (tranne && tranne.has(j.id))) continue;
      m.set(j.partId, (m.get(j.partId) || 0) + pezzi(j));
    }
    return m;
  }
  const liberi = (stock, presi) => Math.max(0, (parseInt(stock || 0, 10) || 0) - (presi || 0));

  /** Dell'ordine aperto in modifica: quanti pezzi di una voce non si toccano più, e quanti sì. */
  function fermi(righe) {
    const r = { fissi: 0, scaffale: 0, stampa: 0 };
    for (const j of righe) {
      if (chiusa(j) || avviata(j)) r.fissi += pezzi(j);
      else if (j.fromStock) r.scaffale += pezzi(j);
      else r.stampa += pezzi(j);
    }
    return r;
  }

  /**
   * Dalla finestra dell'ordine alle righe da salvare.
   *   righe    quelle che l'ordine ha già ([] per uno nuovo)
   *   testata  { orderId, client, forStock, orderRef, clientRef, dueDate, priority, orderNote }
   *   linee    [{ partId, partName, unitMinutes, unitPrice, scaffale, stampa, filamentId, printerId, notes, kit, righe: [id] }]
   *            `scaffale` e `stampa` sono i pezzi che si possono ancora cambiare: quelli già stampati,
   *            in stampa o consegnati restano nelle loro righe, qualunque cosa ci sia scritta.
   */
  function componi({ righe, testata, linee, ora, id, chi }) {
    const nate = [];
    const per = new Map((righe || []).map((j) => [j.id, j]));
    const cambi = new Map();
    const segna = (j, x) => cambi.set(j.id, Object.assign(cambi.get(j.id) || {}, x));
    const usate = new Set();

    for (const l of linee) {
      const mie = (l.righe || []).map((x) => per.get(x)).filter(Boolean);
      mie.forEach((j) => usate.add(j.id));
      const dati = { unitPrice: l.unitPrice, filamentId: l.filamentId || '', printerId: l.printerId || '', notes: l.notes || '' };
      const nelKit = l.kit ? { bundleId: l.kit.id, bundleName: l.kit.nome, bundleQty: l.kit.qty, bundlePrice: l.kit.prezzo } : {};
      const kit = l.kit ? nelKit : { bundleId: '', bundleName: '', bundleQty: '', bundlePrice: '' }; // tolto dal Kit
      const metti = (vecchie, quanti, extra) => {
        const [prima, ...altre] = vecchie;
        altre.forEach((j) => segna(j, { deleted: true, eliminato: true }));
        if (prima) segna(prima, quanti > 0 ? Object.assign({ qty: quanti }, dati, kit) : { deleted: true, eliminato: true });
        else if (quanti > 0) {
          nate.push(Object.assign({
            id: id(), partId: l.partId, partName: l.partName, unitMinutes: l.unitMinutes || 0, qty: quanti
          }, dati, nelKit, extra, { createdAt: ora, updatedAt: ora, createdBy: chi || '', deleted: false }));
        }
      };
      metti(mie.filter((j) => j.fromStock && !chiusa(j)), Math.max(0, l.scaffale || 0), { fromStock: true, status: 'Pronto' });
      metti(mie.filter((j) => !j.fromStock && !chiusa(j) && !avviata(j)), Math.max(0, l.stampa || 0), { fromStock: false, status: 'In coda' });
      mie.filter((j) => chiusa(j) || avviata(j)).forEach((j) => segna(j, Object.assign({ unitPrice: l.unitPrice }, kit)));
    }
    // Voci tolte dall'ordine: si tolgono anche le righe, ma non quello che è già stato consegnato
    for (const j of per.values()) if (!usate.has(j.id) && !chiusa(j)) segna(j, { deleted: true, eliminato: true });

    const cambiate = [];
    for (const j of per.values()) {
      const x = Object.assign({}, cambi.get(j.id) || {}, testata);
      if (Object.keys(x).some((k) => (x[k] === '' || x[k] === undefined || x[k] === false ? !!j[k] && x[k] !== j[k] : x[k] !== j[k]))) cambiate.push(Object.assign({}, j, x, { updatedAt: ora }));
    }
    return { cambiate, nuove: nate.map((j) => Object.assign(j, testata)) };
  }

  const SEZIONI = ['ritardo', 'consegnare', 'lavorazione', 'iniziare'];
  /** In quale parte dell'elenco sta. `oggi` è AAAA-MM-GG. */
  function sezione(o, oggi) {
    if (o.stato === 'pronto') return 'consegnare';
    if (o.consegna && o.consegna < oggi) return 'ritardo';
    return o.stato === 'lavorazione' ? 'lavorazione' : 'iniziare';
  }
  function ordina(lista, modo, valore) {
    const data = (o) => o.consegna || '9999';
    const consegna = (a, b) => (data(a) < data(b) ? -1 : data(a) > data(b) ? 1 : 0) || PESO[a.priorita] - PESO[b.priorita] || a.creato - b.creato;
    const urgenza = (a, b) => (a.priorita === 'urgente' ? 0 : 1) - (b.priorita === 'urgente' ? 0 : 1) || consegna(a, b);
    const f = modo === 'recenti' ? (a, b) => b.creato - a.creato
      : modo === 'cliente' ? (a, b) => (a.cliente || 'zzz').localeCompare(b.cliente || 'zzz', 'it') || consegna(a, b)
      : modo === 'valore' ? (a, b) => valore(b) - valore(a) || consegna(a, b)
      : urgenza;
    return lista.slice().sort(f);
  }

  return { SEZIONI, PESO, valida, pezzi, chiave, priorita, perMagazzino, raggruppa, diRiga, voci, kitDi, impegnati, liberi, fermi, componi, sezione, ordina };
});
