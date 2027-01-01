/*
 * PartVault Studio — le immagini della vetrina (v11.0.0)
 *
 * Da ogni file 3D nascono due immagini uguali per luce e angolo: il pezzo fermo e il pezzo che gira (resa3d.js).
 * Il file 3D resta qui: al cliente arrivano solo queste. Stanno in memoria su questo dispositivo e, con lo script
 * Google, nella cartella del progetto, così colleghi e pagina online le trovano già pronte.
 *
 * part.giro = { da, at, box, n, col, v, fotoDrive, giroDrive } — `da` dice da quale file e colore vengono:
 * se cambia uno dei due, le immagini si rifanno.
 */
window.PVImmagini = (() => {
  'use strict';

  const V = 1;
  const POCHE = 3; // fino a qui si fanno da sole; di più si chiede, perché serve leggere i file da Drive
  // Da sole si fanno solo dove è una cosa svelta. Senza scheda video ci vorrebbero minuti di lavoro a vuoto: lì si
  // aspetta che lo chieda qualcuno, o che le prepari un altro computer del team.
  const tempi = { daSole: 20000 };
  const LENTO = 'pv_resa_lenta';
  const lento = () => { try { return Date.now() - (Number(localStorage.getItem(LENTO)) || 0) < 30 * 86400000; } catch { return false; } };
  const segnaLento = () => { try { localStorage.setItem(LENTO, String(Date.now())); } catch { /* si riprova la volta dopo */ } };
  const app = () => window.PVApp;
  const urls = new Map();    // id del progetto → { da, foto, giro }
  const chieste = new Map(); // scaricamenti in corso
  const fallite = new Set(); // file che non si aprono: non si riprova da soli
  let lavoro = null;
  let ferma = false;
  let attesa = 0;

  const posso = (() => {
    let si = null;
    return () => { if (si === null) { try { si = !!document.createElement('canvas').getContext('webgl2'); } catch { si = false; } } return si; };
  })();
  const colore = (p) => { const f = p.filamentId ? app().findFilamentById(p.filamentId) : null; return (f && f.colorHex) || ''; };
  function provenienza(p) {
    const ref = app().getFirst3DFileRef(p);
    return ref ? [p.id, ref.id, colore(p), V].join('|') : '';
  }
  const daRifare = (p) => { const da = provenienza(p); return !!da && (!p.giro || p.giro.da !== da) && !fallite.has(da); };
  const mancanti = () => (posso() ? app().parts().filter(daRifare) : []);
  const chiave = (id) => `vetrina:${id}`;

  async function fileTre(p) {
    const ref = app().getFirst3DFileRef(p);
    const rec = await PartDB.getFile(ref.id);
    if (rec && rec.blob) return { blob: rec.blob, nome: ref.name || rec.name };
    const s = app().state.settings;
    if (!ref.driveFileId || !DriveSync.isConfigured(s) || navigator.onLine === false) return null;
    return { blob: await DriveSync.leggiFileDrive(s, ref.driveFileId), nome: ref.name };
  }

  // Si riparte sempre dalla scheda com'è adesso: mentre l'immagine nasceva qualcuno può averla cambiata.
  // L'orario avanza di un millesimo, così una modifica vera fatta altrove resta la più recente.
  async function segna(id, da, dati) {
    const p = await PartDB.getPart(id);
    if (!p || p.deleted || provenienza(p) !== da) return null;
    p.giro = Object.assign({}, p.giro && p.giro.da === da ? p.giro : {}, dati, { da, at: new Date().toISOString() });
    p.updatedAt = new Date((Date.parse(p.updatedAt) || Date.now()) + 1).toISOString();
    await PartDB.savePart(p);
    const i = app().state.parts.findIndex((x) => x.id === id);
    if (i >= 0) app().state.parts[i] = p;
    return p;
  }

  async function crea(p, daSola) {
    const da = provenienza(p);
    const f = await fileTre(p);
    if (!f) throw new Error('il file 3D non è su questo dispositivo');
    let r;
    try { r = await window.PVResa.dalFile(f.blob, f.nome, { colore: colore(p), pazienza: daSola ? tempi.daSole : 0 }); } catch (err) { if (err.lento) segnaLento(); else fallite.add(da); throw err; }
    if (!await PartDB.setCache(chiave(p.id), { da, foto: r.foto, giro: r.giro })) throw new Error('non c\'è spazio su questo dispositivo');
    dimentica(p.id);
    return segna(p.id, da, { box: r.box, n: window.PVGiro.N, col: window.PVGiro.COL, v: V, fotoDrive: '', giroDrive: '' });
  }

  // ---------- Drive ----------
  const conScript = () => { const s = app().state.settings; return (s.syncEngine || 'bridge') === 'bridge' && DriveSync.hasBridgeConfigured(s) && navigator.onLine !== false; };
  async function carica(p) {
    if (!p.giro || p.giro.fotoDrive || !conScript()) return false;
    const c = await PartDB.getCache(chiave(p.id));
    if (!c || !c.value || c.value.da !== p.giro.da) return false; // le ha fatte un altro dispositivo: le manda lui
    const dove = DriveSync.getProjectPathSegments(p);
    const invia = async (tipo) => {
      const b = c.value[tipo];
      const nome = `${p.id}_${tipo === 'foto' ? 'vetrina' : 'giro'}.${b.type === 'image/webp' ? 'webp' : 'png'}`;
      const r = await DriveSync.callBridge(app().state.settings, {
        action: 'uploadFile', brandFolder: dove.brandFolder, modelFolder: dove.modelFolder, projectFolder: dove.projectFolder, subfolder: 'Foto', name: nome, mime: b.type,
        meta: { pv: 1, partId: p.id, itemId: `${tipo}-${p.id}`, kind: 'vetrina' }, base64: await window.PVArchivioDrive.daBlob(b)
      });
      return r.fileId;
    };
    const fotoDrive = await invia('foto');
    const giroDrive = await invia('giro');
    return !!await segna(p.id, p.giro.da, { fotoDrive, giroDrive });
  }

  // ---------- Giro di lavoro ----------
  /** Crea e carica. solo = progetti da fare; passo(fatti, tutti, progetto) racconta a che punto è; daSole = nessuno le ha chieste. */
  function fai(solo, passo = () => {}, daSole = false) {
    if (lavoro) return lavoro;
    ferma = false;
    lavoro = (async () => {
      const lista = solo || mancanti();
      const esito = { fatte: 0, tutte: lista.length, fallite: [], fermata: false };
      for (const [i, p] of lista.entries()) {
        if (ferma) { esito.fermata = true; break; }
        passo(i, lista.length, p);
        try { if (await crea(p, daSole)) esito.fatte++; } catch (err) { if (err.lento) break; esito.fallite.push({ id: p.id, perche: (err && err.message) || 'non riuscita' }); window.PVRegistro.scrivi('Immagini vetrina', err); }
      }
      const mandate = await mandaTutte();
      if (esito.fatte || mandate) { app().notify(); await app().segnaDaSincronizzare(); }
      return esito;
    })().finally(() => { lavoro = null; });
    return lavoro;
  }
  async function mandaTutte() {
    if (!conScript()) return 0;
    let n = 0;
    for (const p of app().parts().filter((x) => x.giro && x.giro.box && !x.giro.fotoDrive)) {
      if (ferma) break;
      try { if (await carica(p)) n++; } catch (err) { window.PVRegistro.scrivi('Immagini vetrina', err); break; } // senza rete si riprova dopo
    }
    return n;
  }

  // Da sole: solo su un computer, solo per i progetti appena toccati e mai davanti al cliente
  function daSole() {
    clearTimeout(attesa);
    attesa = setTimeout(async () => {
      const s = app().state;
      if (lavoro || s.clientMode || s.syncInFlight || document.hidden) return;
      const aComputer = matchMedia('(pointer:fine)').matches;
      const l = aComputer && !(tempi.daSole && lento()) ? mancanti() : [];
      if (l.length && l.length <= POCHE) { await fai(l, undefined, true); return; }
      if (conScript() && s.parts.some((x) => x.giro && x.giro.box && !x.giro.fotoDrive)) await fai([]);
    }, 6000);
  }

  // ---------- Leggerle ----------
  function dimentica(id) {
    const u = urls.get(id);
    if (u) { ['foto', 'giro'].forEach((k) => u[k] && URL.revokeObjectURL(u[k])); urls.delete(id); }
  }
  async function blob(p, tipo) {
    if (!p.giro || !p.giro.da) return null;
    const c = await PartDB.getCache(chiave(p.id));
    const v = (c && c.value && c.value.da === p.giro.da && c.value) || {};
    if (v[tipo]) return v[tipo];
    const id = p.giro[tipo + 'Drive'];
    const s = app().state.settings;
    if (!id || !DriveSync.isConfigured(s) || navigator.onLine === false) return null;
    const k = `${p.id}:${tipo}`;
    if (!chieste.has(k)) {
      chieste.set(k, DriveSync.leggiFileDrive(s, id).then(async (b) => {
        const ora = await PartDB.getCache(chiave(p.id));
        const base = ora && ora.value && ora.value.da === p.giro.da ? ora.value : { da: p.giro.da };
        await PartDB.setCache(chiave(p.id), Object.assign({}, base, { [tipo]: b }));
        return b;
      }).finally(() => chieste.delete(k)));
    }
    return chieste.get(k);
  }
  /** Indirizzo dell'immagine ('foto' o 'giro'), o '' se non c'è */
  async function indirizzo(p, tipo) {
    if (!p.giro || !p.giro.da) return '';
    let u = urls.get(p.id);
    if (u && u.da !== p.giro.da) { dimentica(p.id); u = null; }
    if (u && u[tipo]) return u[tipo];
    const b = await blob(p, tipo).catch(() => null);
    if (!b) return '';
    u = urls.get(p.id) || { da: p.giro.da };
    if (!u[tipo]) u[tipo] = URL.createObjectURL(b);
    urls.set(p.id, u);
    return u[tipo];
  }

  function avvio() {
    if (!window.PVApp || !window.PVResa) { setTimeout(avvio, 60); return; }
    app().onChange(daSole);
    daSole();
  }
  document.addEventListener('DOMContentLoaded', avvio);

  return { mancanti, fai, ferma: () => { ferma = true; }, inCorso: () => !!lavoro, blob, indirizzo, provenienza, tempi };
})();
