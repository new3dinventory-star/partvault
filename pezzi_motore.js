// PartVault Studio: costruisce i pezzi su misura fuori dallo schermo, così scrivere una misura non lo blocca.
/* global importScripts */
self.window = self;
importScripts('pezzi_ricette.js' + self.location.search);

let motore = null;
const carica = () => {
  if (!motore) {
    motore = import('./cad/manifold.js').then(async (m) => { const w = await m.default(); w.setup(); return w; });
    motore.catch(() => { motore = null; });
  }
  return motore;
};

self.onmessage = async (e) => {
  const { id, tipo, valori } = e.data;
  try {
    const w = await carica();
    const s = self.PVRicette.costruisci(w, tipo, valori);
    self.postMessage({ id, s }, s.ok ? [s.vertici.buffer, s.triangoli.buffer] : []);
  } catch (err) {
    self.postMessage({ id, errore: String((err && err.message) || err), motore: !motore });
  }
};
