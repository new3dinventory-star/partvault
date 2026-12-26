// PartVault Studio: i calcoli pesanti di "Riconosci bobina" fuori dallo schermo.
// Fino alla 9.4.1 giravano insieme all'interfaccia: su un telefono lento la bloccavano per un paio di secondi.
// Qui dentro ci sono gli stessi file dell'app; la lettura del testo resta al lettore in ocr/, chiamato dalla pagina.
/* global importScripts */
self.window = self;
importScripts('spool_codes.js' + self.location.search, 'spool_engine.js' + self.location.search, 'qr_decoder.js' + self.location.search, 'barcode1d.js' + self.location.search);

(() => {
  'use strict';
  const E = self.PVSpoolEngine;
  let foto = null; // la fotografia intera arriva una volta sola
  const letture = new Map();
  let n = 0;
  const leggi = (im, modo) => new Promise((ok, no) => {
    const l = ++n;
    letture.set(l, { ok, no });
    self.postMessage({ leggi: l, im: { width: im.width, height: im.height, data: im.data }, modo });
  });

  const FAI = {
    foto: (im) => { foto = im; },
    riduci: (lato) => E.riduci(foto, lato),
    trovaEtichetta: (im) => E.trovaEtichetta(im),
    coloriAttorno: (im, et) => E.coloriAttorno(im, et),
    leggiEtichetta: (opz) => E.leggiEtichetta(foto, leggi, opz),
    codici: (im, aFondo) => {
      const out = [];
      try { const q = self.QRCodeDecoder.decode(im.data, im.width, im.height); if (q && q.data) out.push(q.data); } catch { /* nessun QR */ }
      if (aFondo) { try { const b = self.Barcode1DDecoder.decodeImageData(im.data, im.width, im.height, null); if (b && b.code) out.push(b.code); } catch { /* nessun codice a barre */ } }
      return out;
    }
  };

  self.onmessage = async (ev) => {
    const m = ev.data;
    if (m.letto) {
      const l = letture.get(m.letto);
      letture.delete(m.letto);
      if (l) { if (m.errore) l.no(new Error(m.errore)); else l.ok(m.r); }
      return;
    }
    try { self.postMessage({ id: m.id, r: await FAI[m.op](...m.args) }); } catch (e) { self.postMessage({ id: m.id, errore: (e && e.message) || String(e) }); }
  };
})();
