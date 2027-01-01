/*
 * PartVault Studio — su Drive, tutto quello che non è la sincronizzazione (v11.0.0)
 *
 * PROGETTI ELIMINATI: eliminare sposta la cartella del progetto in "Progetti eliminati", con scheda.json.
 * Non passa dal cestino di Google, che dopo 30 giorni cancella da solo. Da lì si ripristina.
 * CLIENTI: link personali alla vetrina e richieste arrivate da fuori (cartella "Richieste clienti").
 *
 * Con lo script Google fa tutto lui (apps_script_bridge.gs); con l'accesso diretto a Drive si fa da qui.
 */
window.PVArchivioDrive = (() => {
  'use strict';

  const CARTELLA = 'Progetti eliminati';
  const TOLTI = 'File tolti dai progetti';
  const SCHEDA = 'scheda.json';
  const API = 'https://www.googleapis.com/drive/v3/files';
  const SU = '&supportsAllDrives=true&includeItemsFromAllDrives=true';
  const GRANDE = 34 * 1024 * 1024; // oltre, lo script Google non accetta il file

  const diretto = (s) => (s.syncEngine || 'bridge') === 'oauth';
  const radice = (s) => DriveSync.parseFolderId(s.driveFolderUrl);
  const chiama = (s, action, dati = {}) => DriveSync.callBridge(s, Object.assign({ action }, dati));
  const oraNome = () => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}`; };
  const refs = (p) => ['photos', 'attachments', 'assets'].flatMap((k) => p[k] || []);

  async function daBlob(blob) {
    const b = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /**
   * Prima di eliminare: i file che esistono solo su questo dispositivo salgono nella cartella del progetto,
   * così finiscono in archivio con gli altri. false = non ora, si riprova alla prossima sincronizzazione.
   */
  async function mettiAlSicuro(settings, eng, part, elenco, segs, io) {
    const soli = elenco.filter((e) => !e.r.driveFileId);
    if (!soli.length) return true;
    const recs = await PartDB.getFilesBatch(soli.map((e) => e.r.id));
    for (const { r, kind } of soli) {
      const rec = recs.get(r.id);
      if (!rec || !rec.blob || !rec.blob.size) continue; // non è mai stato qui: è su un altro dispositivo
      if (rec.driveFileId) { r.driveFileId = rec.driveFileId; continue; }
      if (eng !== 'oauth' && rec.blob.size > GRANDE) {
        window.PVRegistro.scrivi('Progetti eliminati', new Error(`${rec.name}: troppo grande per salire su Drive (${Math.round(rec.blob.size / 1048576)} MB).`));
        return false;
      }
      try {
        const brandFolder = DriveSync.sanitizeBrandFolderName(segs.brandFolder);
        const modelFolder = DriveSync.sanitizeModelFolderName(segs.modelFolder);
        const projectFolder = DriveSync.sanitizeFolderSegment(segs.projectFolder, part.id, 80);
        if (eng === 'oauth') {
          const dir = await io.ensureProjectFolder(io.folderId, brandFolder, modelFolder, projectFolder, io.oauthContext);
          r.driveFileId = (await io.uploadMultipart({ folderId: dir, name: rec.name || r.name, mimeType: rec.mime, blob: rec.blob })).id;
        } else {
          r.driveFileId = (await io.callBridge(settings, { action: 'uploadFile', brandFolder, modelFolder, projectFolder, subfolder: DriveSync.getSubfolderForKind(kind), name: rec.name || r.name, mime: rec.mime || '', base64: await daBlob(rec.blob), meta: { partId: part.id, itemId: r.id, kind } })).fileId;
        }
      } catch (err) {
        window.PVRegistro.scrivi('Progetti eliminati', err);
        return false;
      }
    }
    return true;
  }

  // ---------- Accesso diretto a Drive, senza script ----------
  function conAccesso({ apiFetch, ensureSubfolder, uploadMultipart, trashDriveFileById, folderId, schede, tieni, spostati, operatore }) {
    const fatte = new Map(); // codice -> cartella in archivio
    let arch = null;
    let tolti = null;
    const archivio = async () => (arch = arch || await ensureSubfolder(folderId, CARTELLA));
    const sposta = async (id, aId, corpo) => {
      const m = await (await apiFetch(`${API}/${encodeURIComponent(id)}?fields=parents&supportsAllDrives=true`)).json();
      const da = (m.parents || []).filter((x) => x !== aId).join(',');
      await apiFetch(`${API}/${encodeURIComponent(id)}?addParents=${encodeURIComponent(aId)}${da ? '&removeParents=' + encodeURIComponent(da) : ''}&supportsAllDrives=true&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo || {}) });
    };
    const attesa = new Map(); // file di un progetto trovati fuori dalla sua cartella
    async function file(id, pid, progetto) {
      try {
        if (tieni.has(id)) return true;
        if (pid && spostati.has(pid)) return await trashDriveFileById(id);
        if (pid) { if (!attesa.has(pid)) attesa.set(pid, []); attesa.get(pid).push(id); return true; }
        tolti = tolti || await ensureSubfolder(await archivio(), TOLTI);
        await sposta(id, await ensureSubfolder(tolti, DriveSync.sanitizeFolderSegment(progetto, 'Senza progetto', 80)));
        return true;
      } catch (err) { window.PVRegistro.scrivi('Progetti eliminati', err); return false; }
    }
    const nota = (pid, percorso) => {
      const s = schede[pid] || {};
      return JSON.stringify({ pv: 1, id: pid, nome: String(s.name || '').slice(0, 120), marca: String(s.brand || '').slice(0, 80), modello: String(s.model || '').slice(0, 80), quando: new Date().toISOString(), chi: String(operatore || '').slice(0, 60), file: refs(s).length, percorso });
    };
    async function cartella(id, pid, percorso) {
      try {
        if (spostati.has(pid)) {
          const l = await (await apiFetch(`${API}?q=${encodeURIComponent(`'${id}' in parents and trashed = false`)}&fields=files(id)&pageSize=1000${SU}`)).json();
          const altri = (l.files || []).filter((f) => !tieni.has(f.id));
          for (const f of altri) await trashDriveFileById(f.id);
          if (altri.length === (l.files || []).length) await trashDriveFileById(id);
          return true;
        }
        await sposta(id, await archivio(), { name: `${percorso.nome} (${oraNome()})`, description: nota(pid, { marca: percorso.marca, modello: percorso.modello, cartella: percorso.nome }) });
        if (!fatte.has(pid)) fatte.set(pid, id);
        return true;
      } catch (err) { window.PVRegistro.scrivi('Progetti eliminati', err); return false; }
    }
    // Le schede senza cartella e i file rimasti fuori, poi scheda.json per tutti
    async function fine() {
      for (const pid of new Set([...Object.keys(schede), ...attesa.keys()])) {
        let dir = fatte.get(pid);
        if (!dir) {
          dir = await ensureSubfolder(await archivio(), `${DriveSync.sanitizeFolderSegment(pid + '_' + ((schede[pid] || {}).name || ''), pid, 80)} (${oraNome()})`);
          await apiFetch(`${API}/${encodeURIComponent(dir)}?supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ description: nota(pid, {}) }) });
        }
        for (const id of attesa.get(pid) || []) await sposta(id, dir);
        if (schede[pid]) await uploadMultipart({ folderId: dir, name: SCHEDA, mimeType: 'application/json', blob: new Blob([JSON.stringify(schede[pid], null, 1)], { type: 'application/json' }) });
      }
    }
    return { file, cartella, fine };
  }

  async function elencoDiretto(settings, dir, campi) {
    return (await (await DriveSync.apiFetch(`${API}?q=${encodeURIComponent(`'${dir}' in parents and trashed = false`)}&fields=files(${campi})&pageSize=1000${SU}`)).json()).files || [];
  }

  /** Progetti in archivio su Drive: [{ archiveId, id, nome, marca, modello, quando, chi, file, url }] */
  async function elenco(settings) {
    if (!diretto(settings)) return (await chiama(settings, 'listArchive')).progetti || [];
    await DriveSync.loadCachedToken();
    const arch = await DriveSync.findFileInFolder(radice(settings), CARTELLA, 'application/vnd.google-apps.folder');
    if (!arch) return [];
    return (await elencoDiretto(settings, arch.id, 'id,name,description,createdTime,webViewLink')).filter((f) => f.name !== TOLTI).map((f) => {
      let n = {};
      try { n = JSON.parse(f.description || '{}'); } catch { /* cartella messa a mano */ }
      return { archiveId: f.id, id: n.id || '', nome: n.nome || f.name, marca: n.marca || '', modello: n.modello || '', quando: n.quando || f.createdTime, chi: n.chi || '', file: n.file || 0, url: f.webViewLink || '' };
    }).sort((a, b) => (a.quando < b.quando ? 1 : -1));
  }

  async function leggi(settings, archiveId) {
    if (!diretto(settings)) return (await chiama(settings, 'restoreArchived', { archiveId, soloLeggi: true })).scheda;
    const f = await DriveSync.findFileInFolder(archiveId, SCHEDA);
    if (!f) throw new Error('Manca il file scheda.json: i file del progetto sono comunque nella sua cartella su Drive.');
    return (await DriveSync.apiFetch(`${API}/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true`)).json();
  }

  /** Rimette la cartella tra i progetti. La scheda la salva chi chiama. */
  async function ripristina(settings, archiveId, part) {
    const s = DriveSync.getProjectPathSegments(part);
    const dove = { brandFolder: DriveSync.sanitizeBrandFolderName(s.brandFolder), modelFolder: DriveSync.sanitizeModelFolderName(s.modelFolder), projectFolder: DriveSync.sanitizeFolderSegment(s.projectFolder, part.id, 80) };
    if (!diretto(settings)) { await chiama(settings, 'restoreArchived', Object.assign({ archiveId }, dove)); return dove; }
    const progetti = await DriveSync.ensureSubfolder(radice(settings), DriveSync.SUB_PROGETTI);
    const modello = await DriveSync.ensureSubfolder(await DriveSync.ensureSubfolder(progetti, dove.brandFolder), dove.modelFolder);
    const arch = await DriveSync.findFileInFolder(radice(settings), CARTELLA, 'application/vnd.google-apps.folder');
    const scheda = await DriveSync.findFileInFolder(archiveId, SCHEDA);
    const patch = (id, q, corpo) => DriveSync.apiFetch(`${API}/${encodeURIComponent(id)}?${q}supportsAllDrives=true&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    if (scheda) await patch(scheda.id, '', { trashed: true });
    await patch(archiveId, `addParents=${encodeURIComponent(modello)}&removeParents=${encodeURIComponent(arch.id)}&`, { name: dove.projectFolder, description: '' });
    return dove;
  }

  return {
    CARTELLA, mettiAlSicuro, conAccesso, elenco, leggi, ripristina, daBlob,
    // Ruoli
    assegnaRuolo: (s, id, ruolo, authKey) => chiama(s, 'setDeviceRole', { id, ruolo, authKey }),
    // Clienti: solo con lo script Google, perché chi è fuori dal team non entra in Drive
    richieste: async (s) => (await chiama(s, 'listRequests')).richieste || [],
    salvaRichiesta: (s, richiesta) => chiama(s, 'saveRequest', { richiesta }),
    chiudiRichiesta: (s, codice) => chiama(s, 'closeRequest', { codice }),
    creaLink: async (s, dati) => (await chiama(s, 'createShare', dati)).codice,
    link: async (s) => (await chiama(s, 'listShares')).link || [],
    togliLink: (s, codice) => chiama(s, 'deleteShare', { codice }),
    provaAvviso: (s, email) => chiama(s, 'testAlert', { email })
  };
})();
