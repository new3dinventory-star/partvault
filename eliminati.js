/*
 * PartVault Studio — progetti eliminati e chi può eliminare (v11.0.0)
 *
 * Eliminare non cancella: la cartella del progetto va in "Progetti eliminati" su Drive (drive_archivio.js) e
 * da qui si rimette com'era. Senza Drive i progetti eliminati restano su questo dispositivo.
 *
 * RUOLI: li assegna un Titolare in Impostazioni → Accesso e li fa rispettare lo script Google. Qui si nasconde
 * soltanto quello che lo script rifiuterebbe comunque.
 */
(() => {
  'use strict';

  const A = window.PVInterno;
  const { $, closeModal, el, openModal, showConfirm, showToast, state, tasto } = A;
  const Drive = window.PVArchivioDrive;

  const titolare = () => state.settings.ruolo !== 'collaboratore';
  const conDrive = () => DriveSync.isConfigured(state.settings);
  const data = (iso) => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });

  // Le impostazioni comuni a tutto il team (data-comune in index.html): per un collaboratore si leggono soltanto
  function applicaRuolo() {
    const si = titolare();
    document.body.classList.toggle('collaboratore', !si);
    document.querySelectorAll('[data-comune] :is(input,select,textarea,button):not([data-sempre])').forEach((x) => { x.disabled = !si; });
    document.querySelectorAll('[data-solo-titolare]').forEach((x) => x.classList.toggle('hidden', si));
    $('btn-add-printer').classList.toggle('hidden', !si);
    A.renderPrintersSettingsList();
  }

  async function daScript(e) {
    const { ruolo, richiesteAt } = e.detail;
    if (ruolo && ruolo !== (state.settings.ruolo || 'titolare')) {
      state.settings.ruolo = ruolo;
      await A.saveSettings();
      applicaRuolo();
      if (ruolo === 'collaboratore') showToast('Questo dispositivo ora è Collaboratore: puoi lavorare su tutto, ma non eliminare progetti né cambiare le impostazioni comuni.', 'info');
    }
    if (richiesteAt) A.nuoveRichieste(richiesteAt);
  }

  function puoEliminare() {
    if (titolare()) return true;
    showToast('I progetti li elimina solo un dispositivo Titolare.', 'info');
    return false;
  }

  /** Dove finisce quello che si elimina adesso: serve a dirlo prima di confermare. */
  async function dovefinisce() {
    if (!conDrive()) return { frase: 'Resta su questo dispositivo, in Progetti → Altro → Eliminati, e lo puoi ripristinare.', archivio: true };
    if ((state.settings.syncEngine || 'bridge') !== 'oauth') {
      const info = await DriveSync.getBridgeInfo(state.settings).catch(() => null);
      if (info && !info.archivio) return { frase: `Attenzione: lo script Google è ancora il ${info.version}, quindi i file vanno nel cestino di Drive e Google li cancella dopo 30 giorni. Con lo script ${info.requiredVersion} restano per sempre in "Progetti eliminati".`, archivio: false };
    }
    return { frase: 'Su Drive la cartella si sposta in "Progetti eliminati" con tutti i file. Da Progetti → Altro → Eliminati lo ripristini quando vuoi.', archivio: true };
  }

  // ---------- Elenco ----------
  let giro = 0;
  async function apriEliminati() {
    openModal('eliminati-modal');
    const mio = ++giro;
    const lista = $('eliminati-lista');
    const nota = $('eliminati-nota');
    lista.replaceChildren();
    nota.textContent = 'Carico l\'elenco…';
    const tutti = await PartDB.getAllParts(true);
    const vivi = new Set(tutti.filter((p) => !p.deleted).map((p) => p.id));
    const qui = tutti.filter((p) => p.deleted && !p.movedTo && !p.driveCleaned)
      .map((p) => ({ qui: true, id: p.id, nome: p.name, marca: p.brand, modello: p.model, quando: p.updatedAt, chi: p.updatedBy, file: ['photos', 'attachments', 'assets'].reduce((n, k) => n + (p[k] || []).length, 0) }));
    let suDrive = [];
    let problema = '';
    if (conDrive()) {
      try { suDrive = await Drive.elenco(state.settings); } catch (err) {
        problema = /non riconosciuta/i.test(err.message) ? `Per tenere l'archivio su Drive pubblica lo script Google v${DriveSync.BRIDGE_REQUIRED_VERSION} (Impostazioni → Google Drive).` : 'Archivio su Drive non raggiungibile: ' + err.message;
      }
    }
    if (mio !== giro) return;
    const voci = qui.concat(suDrive);
    lista.replaceChildren(...voci.map((v) => riga(v, vivi)));
    nota.textContent = problema || (voci.length ? '' : 'Nessun progetto eliminato.');
    nota.classList.toggle('hidden', !nota.textContent);
  }

  function riga(v, vivi) {
    const li = el('li', 'elim-riga');
    const testo = el('div');
    testo.append(el('strong', '', v.nome || v.id), el('small', '', [v.id, [v.marca, v.modello].filter(Boolean).join(' '), `${v.file} file`].filter(Boolean).join(', ')),
      el('small', '', `Eliminato il ${data(v.quando)}${v.chi ? ` da ${v.chi}` : ''}${v.qui && conDrive() ? ', deve ancora salire su Drive' : ''}`));
    const azioni = el('div', 'elim-azioni');
    if (v.url) {
      const a = el('a', 'btn btn-sm', 'Apri su Drive');
      Object.assign(a, { href: v.url, target: '_blank', rel: 'noopener' });
      azioni.append(a);
    }
    if (titolare()) {
      const b = tasto('Ripristina', 'btn btn-sm btn-primary', async () => {
        b.disabled = true;
        b.textContent = 'Ripristino…';
        try { await ripristina(v, vivi); li.remove(); if (!$('eliminati-lista').children.length) { $('eliminati-nota').textContent = 'Nessun progetto eliminato.'; $('eliminati-nota').classList.remove('hidden'); } } catch (err) {
          b.disabled = false;
          b.textContent = 'Ripristina';
          await showConfirm({ title: 'Non ripristinato', message: err.message, okText: 'Ho capito', hideCancel: true, danger: false });
        }
      });
      azioni.append(b);
    }
    li.append(testo, azioni);
    return li;
  }

  async function ripristina(v, vivi) {
    let p;
    if (v.qui) {
      p = await PartDB.getPart(v.id);
      if (!p || !p.deleted || p.driveCleaned) throw new Error('Nel frattempo è salito su Drive: riapri l\'elenco e ripristinalo da lì.');
    } else {
      p = await Drive.leggi(state.settings, v.archiveId);
      if (!p || !p.id) throw new Error('La scheda salvata non è leggibile.');
      const vecchio = p.id;
      if (vivi.has(p.id)) p.id = A.generateReadablePartId(p.brand, p.model); // il codice è di un altro progetto
      const dove = await Drive.ripristina(state.settings, v.archiveId, p);
      for (const r of [...(p.photos || []), ...(p.attachments || []), ...(p.assets || [])]) Object.assign(r, { driveBrandFolder: dove.brandFolder, driveModelFolder: dove.modelFolder, driveProjectFolder: dove.projectFolder });
      if (p.id !== vecchio) showToast(`Il codice ${vecchio} ora è di un altro progetto: questo diventa ${p.id}.`, 'info');
    }
    p.deleted = false;
    p.driveCleaned = false;
    delete p.undoPendingUntil;
    p.updatedAt = new Date().toISOString();
    p.updatedBy = state.settings.operatorName || 'Operatore';
    await PartDB.savePart(p);
    await A.markPendingSync();
    await A.reloadData();
    showToast(`${p.name || p.id} è tornato tra i progetti.`, 'success', { label: 'Apri', onClick: () => { closeModal('eliminati-modal'); A.openEditor(p.id); } });
  }

  // ---------- Freno: molti progetti eliminati in una volta ----------
  let frenato = null;
  async function mostraFreno(err) {
    if (!$('freno-modal').classList.contains('hidden')) return;
    frenato = err;
    const altri = err.tanteEliminazioni - err.nomi.length;
    $('freno-testo').textContent = `Questa sincronizzazione toglie ${err.tanteEliminazioni} progetti in una volta. Mi sono fermato: per ora su Drive non è cambiato niente.`;
    $('freno-lista').replaceChildren(...err.nomi.map((n) => el('li', '', n)), ...(altri > 0 ? [el('li', '', altri === 1 ? 'e un altro' : `e altri ${altri}`)] : []));
    $('freno-password-box').classList.toggle('hidden', !err.serveKey);
    $('freno-password').value = '';
    $('freno-errore').textContent = err.wrongPassword ? 'Password errata.' : '';
    openModal('freno-modal');
  }

  async function confermaFreno() {
    if (frenato.serveKey && !$('freno-password').value) { $('freno-errore').textContent = 'Scrivi la password.'; return; }
    const b = $('freno-elimina');
    b.disabled = true;
    try {
      const chiave = frenato.serveKey ? await A.Accesso.chiaveTeam($('freno-password').value, DriveSync.parseFolderId(state.settings.driveFolderUrl)) : '';
      DriveSync.confermaTanteEliminazioni(frenato.tanteEliminazioni, chiave);
      closeModal('freno-modal');
      await window.PVApp.syncNow({ silent: false });
    } finally {
      DriveSync.confermaTanteEliminazioni(0);
      b.disabled = false;
    }
  }

  async function annullaFreno() {
    const via = (await PartDB.getAllParts(true)).filter((p) => p.deleted && !p.movedTo && !p.driveCleaned);
    const ora = new Date().toISOString();
    for (const p of via) { p.deleted = false; delete p.undoPendingUntil; p.updatedAt = ora; }
    if (via.length) await PartDB.savePartsBatch(via);
    closeModal('freno-modal');
    await A.markPendingSync();
    await A.reloadData();
    showToast(via.length === 1 ? 'Un progetto è tornato al suo posto.' : `${via.length} progetti sono tornati al loro posto.`, 'success');
  }

  function eventiEliminati() {
    window.addEventListener('pv:dallo-script', (e) => { daScript(e).catch((err) => window.PVRegistro.scrivi('Ruolo', err)); });
    $('freno-elimina').addEventListener('click', () => confermaFreno());
    $('freno-form').addEventListener('submit', (e) => { e.preventDefault(); confermaFreno(); });
    $('freno-annulla').addEventListener('click', () => annullaFreno());
    applicaRuolo();
  }

  // Per gli altri file
  Object.assign(A, { apriEliminati, dovefinisce, eventiEliminati, mostraFreno, puoEliminare, titolare });
})();
