/*
 * PartVault Studio — movimenti di magazzino (giacenze dei ricambi e grammi delle bobine)
 * ------------------------------------------------------------------
 * Funzioni PURE. Prima ogni dispositivo salvava solo il totale: se due scalavano 20 g dalla stessa
 * bobina prima di sincronizzarsi, uno dei due scarichi andava perso. Ora ogni carico o scarico è una
 * riga, le righe dei due dispositivi si sommano e il totale si ricava da lì.
 *
 *   scheda.mov = { b: totale di partenza, t: da quando vale (ms), e: [righe] }
 *   riga = { i: id, t: quando (ms), d: quanto (+/-) oppure s: nuovo totale (conteggio, pesata),
 *            w: perché, o: chi }
 *
 * Il totale resta scritto anche in `stock` / `remainingGrams`: chi legge non deve sapere nulla dei
 * movimenti, e un dispositivo con una versione precedente continua a funzionare. Se quello cambia il
 * totale senza scrivere una riga, la riga si ricostruisce qui.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PVMovimenti = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const TIENI = 25;               // righe conservate per scheda (oltre, solo se recenti)
  const RECENTI = 60 * 864e5;     // una riga di meno di 60 giorni non si fonde mai nel totale di partenza
  const MASSIMO = 150;
  const TIPI = {
    ricambio: { valore: 'stock', quando: ['stockUpdatedAt', 'updatedAt'], decimali: 0 },
    bobina: { valore: 'remainingGrams', quando: ['updatedAt'], decimali: 1 }
  };

  const ms = (v) => { const n = v ? Date.parse(v) : 0; return Number.isFinite(n) ? n : 0; };
  // '' vuol dire "non contato": è diverso da zero
  function numero(v, tipo) {
    if (v === '' || v === null || v === undefined || isNaN(Number(v))) return '';
    const k = 10 ** TIPI[tipo].decimali;
    return Math.max(0, Math.round(Number(v) * k) / k);
  }
  function quando(rec, tipo) {
    for (const c of TIPI[tipo].quando) if (rec[c]) return ms(rec[c]);
    return 0;
  }
  function impronta(testo) {
    let h = 0x811c9dc5;
    for (let i = 0; i < testo.length; i++) h = Math.imul(h ^ testo.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(36);
  }
  function riga(e) {
    const r = { i: String(e.i), t: Number(e.t) || 0 };
    if ('s' in e) r.s = e.s; else r.d = Number(e.d) || 0;
    if (e.w) r.w = String(e.w);
    if (e.o) r.o = String(e.o);
    return r;
  }
  // A parità di istante prima i carichi e scarichi, poi i conteggi, che li comprendono già
  const ordine = (a, b) => a.t - b.t || ('s' in a ? 1 : 0) - ('s' in b ? 1 : 0) || (a.i < b.i ? -1 : a.i > b.i ? 1 : 0);
  const applica = (tot, e, tipo) => ('s' in e ? numero(e.s, tipo) : numero(Math.max(0, (Number(tot) || 0) + e.d), tipo));

  function totale(m, tipo) {
    let tot = numero(m.b, tipo);
    for (const e of m.e) if (e.t > m.t) tot = applica(tot, e, tipo);
    return tot;
  }

  function comprimi(m, tipo, adesso) {
    m.e.sort(ordine);
    while (m.e.length > TIENI && (m.e[0].t < adesso - RECENTI || m.e.length > MASSIMO)) {
      const e = m.e.shift();
      if (e.t > m.t) { m.b = applica(m.b, e, tipo); m.t = e.t; }
    }
    return m;
  }

  // Il registro di una scheda, ricostruito se manca o se un'altra versione ha cambiato solo il totale
  function registro(rec, tipo, daSeVuoto) {
    const T = TIPI[tipo];
    const ora = numero(rec[T.valore], tipo);
    const q = quando(rec, tipo);
    if (!rec.mov || !Array.isArray(rec.mov.e)) {
      return { b: ora === '' && daSeVuoto !== undefined ? numero(daSeVuoto, tipo) : ora, t: q, e: [] };
    }
    const m = { b: numero(rec.mov.b, tipo), t: Number(rec.mov.t) || 0, e: rec.mov.e.filter((e) => e && e.i).map(riga).sort(ordine) };
    const ultimo = m.e.length ? m.e[m.e.length - 1].t : m.t;
    if (totale(m, tipo) !== ora && q > Math.max(ultimo, m.t)) {
      m.e.push({ i: 'v' + impronta(q + '|' + ora), t: q, s: ora, w: 'Cambiato da un altro dispositivo' });
    }
    return m;
  }

  function scrivi(rec, tipo, m) {
    const T = TIPI[tipo];
    rec.mov = { b: m.b, t: m.t, e: m.e };
    rec[T.valore] = totale(m, tipo);
    if (tipo === 'ricambio') {
      const t = m.e.length ? Math.max(m.t, m.e[m.e.length - 1].t) : m.t;
      if (t) rec.stockUpdatedAt = new Date(t).toISOString();
    }
    return rec[T.valore];
  }

  function aggiungi(rec, tipo, ev, opz) {
    const o = opz || {};
    const adesso = o.adesso || Date.now();
    const m = registro(rec, tipo, o.daSeVuoto);
    const prima = totale(m, tipo);
    if (ev.i && m.e.some((e) => e.i === ev.i)) return { prima, dopo: scrivi(rec, tipo, m) }; // già contato
    const ultimo = m.e[m.e.length - 1];
    const t = Math.max(adesso, m.t + 1, ultimo ? ultimo.t + 1 : 0);
    // Più tocchi di fila su + e - restano una riga sola
    if (o.unisciTocchi && ultimo && 'd' in ultimo && ultimo.w === ev.w && ultimo.o === ev.o && ultimo.t > m.t && adesso - ultimo.t < 90000) {
      ultimo.d = Math.round((ultimo.d + ev.d) * 10) / 10;
      ultimo.t = t;
    } else {
      m.e.push(riga(Object.assign({}, ev, { i: ev.i || 'm' + t.toString(36) + Math.random().toString(36).slice(2, 7), t })));
    }
    comprimi(m, tipo, adesso);
    return { prima, dopo: scrivi(rec, tipo, m) };
  }

  /** Carico (+) o scarico (-). `i` fisso per gli ordini: lo stesso ordine chiuso su due dispositivi conta una volta. */
  function muovi(rec, tipo, d, dati, opz) {
    return aggiungi(rec, tipo, Object.assign({ d: Number(d) || 0 }, dati), opz);
  }
  /** Conteggio o pesata: da qui in poi il totale è questo. */
  function imposta(rec, tipo, s, dati, opz) {
    return aggiungi(rec, tipo, Object.assign({ s: numero(s, tipo) }, dati), opz);
  }

  /** Unisce i registri di due copie della stessa scheda. */
  function unisci(a, b, tipo, adesso) {
    const A = registro(a, tipo);
    const B = registro(b, tipo);
    const cmp = A.t - B.t || (Number(A.b) || 0) - (Number(B.b) || 0);
    const base = cmp >= 0 ? A : B;
    const per = new Map();
    for (const e of A.e.concat(B.e)) {
      const c = per.get(e.i);
      // la stessa riga aggiornata (più tocchi di fila): vale l'ultima
      if (!c || e.t > c.t || (e.t === c.t && JSON.stringify(e) > JSON.stringify(c))) per.set(e.i, e);
    }
    return comprimi({ b: base.b, t: base.t, e: Array.from(per.values()) }, tipo, adesso || Date.now());
  }

  /** `vince` è la copia scelta dalla sync per gli altri campi: qui prende il registro unito. */
  function unisciIn(vince, a, b, tipo, adesso) {
    if (!a.mov && !b.mov) return vince;
    const m = unisci(a, b, tipo, adesso);
    const uguale = vince.mov && numero(vince[TIPI[tipo].valore], tipo) === totale(m, tipo) &&
      JSON.stringify({ b: vince.mov.b, t: vince.mov.t, e: vince.mov.e }) === JSON.stringify({ b: m.b, t: m.t, e: m.e });
    if (uguale) return vince;
    const out = Object.assign({}, vince);
    scrivi(out, tipo, m);
    if (tipo === 'bobina') disponibilita(out, vince.remainingGrams);
    return out;
  }

  /**
   * La copia su Drive dice già le stesse cose? Un dispositivo con una versione precedente perde le righe
   * per strada: finché il totale è giusto e non manca nessun movimento che lo cambia, non si riscrive.
   * Altrimenti il vecchio e il nuovo riscriverebbero il catalogo a turno, all'infinito.
   */
  function bastaRemoto(rec, remoto, tipo) {
    if (!rec.mov) return true;
    const R = registro(remoto, tipo);
    if (totale(R, tipo) !== numero(rec[TIPI[tipo].valore], tipo)) return false;
    return rec.mov.e.every((e) => e.t <= R.t || R.e.some((x) => x.i === e.i && x.t === e.t));
  }
  /** La scheda da confrontare con quella su Drive per decidere se riscrivere. */
  function perConfronto(rec, remoto, tipo) {
    if (!remoto || !bastaRemoto(rec, remoto, tipo)) return rec;
    return Object.assign({}, rec, { mov: remoto.mov });
  }

  // Lo stato della bobina segue i grammi, se era uno di quelli che dipendono dai grammi
  function disponibilita(f, prima) {
    if (f.remainingGrams === prima || !['Disponibile', 'In esaurimento', 'Esaurito'].includes(f.availability)) return f;
    const soglia = f.lowThresholdGrams === '' || f.lowThresholdGrams === null || f.lowThresholdGrams === undefined || isNaN(Number(f.lowThresholdGrams)) ? 150 : Number(f.lowThresholdGrams);
    f.availability = f.remainingGrams === '' || f.remainingGrams > soglia ? 'Disponibile' : f.remainingGrams > 0 ? 'In esaurimento' : 'Esaurito';
    if (f.availability === 'Esaurito') f.inUse = false;
    return f;
  }

  /** Righe da mostrare, dalla più recente, ognuna con il totale che ha lasciato. */
  function elenco(rec, tipo) {
    const m = registro(rec, tipo);
    let tot = numero(m.b, tipo);
    const out = [];
    for (const e of m.e) {
      const valida = e.t > m.t;
      const prima = tot;
      if (valida) tot = applica(tot, e, tipo);
      if ('d' in e && !e.d) continue; // + e poi -, si annullano
      out.push({ id: e.i, quando: e.t, delta: 's' in e ? (valida && prima !== '' && tot !== '' ? Math.round((tot - prima) * 10) / 10 : null) : e.d, conteggio: 's' in e, totale: valida ? tot : null, perche: e.w || '', chi: e.o || '' });
    }
    return out.reverse();
  }

  return { TIPI, registro, totale, muovi, imposta, unisci, unisciIn, perConfronto, elenco, disponibilita };
});
