// PartVault Studio: crea le immagini della vetrina fuori dalla finestra. Un pezzo grande chiede secondi di calcolo
// e di scheda video: qui la finestra resta libera.
/* global importScripts */
self.window = self;
{
  const v = self.location.search;
  importScripts('parser3mf.js' + v, 'viewer3d.js' + v, 'giro.js' + v, 'resa3d.js' + v);
}

self.onmessage = async (e) => {
  const { id, blob, nome, opzioni } = e.data;
  try {
    self.postMessage({ id, r: await self.PVResa.dalFile(blob, nome, opzioni) });
  } catch (err) {
    self.postMessage({ id, errore: String((err && err.message) || err), lento: !!(err && err.lento), senza: !!(err && err.senza) });
  }
};
