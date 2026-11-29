// PartVault mobile (PWA) — controller aggiuntivo al pannello laterale.
// Riusa sidepanel.js (interfaccia), db.js (IndexedDB), drive_sync.js (sync con Drive)
// e aggiunge: prima configurazione, sincronizzazione autonoma, foto da fotocamera,
// scanner QR, condivisione da Android, menu impostazioni.
(() => {
  const APP_VERSION = '1.0.1';
  const $ = (id) => document.getElementById(id);

  const m = {
    settings: {},
    syncing: false,
    syncQueued: false,
    lastError: '',
    autoTimer: null,
    pollTimer: null,
    photoTargetId: '',
    changeSeq: 0,
    netError: false,
    scanStream: null,
    scanLoop: null
  };

  // ---------------------------------------------------------------------------
  // Hook letti da sidepanel.js (devono esistere prima che sidepanel.js parta)
  // ---------------------------------------------------------------------------
  window.PVPanelHooks = {
    onLocalChange() {
      // sidepanel.js ha appena salvato: riallineo la mia copia e conto la modifica
      if (window.PVPanel && window.PVPanel.state.settings) m.settings = window.PVPanel.state.settings;
      m.changeSeq++;
      setSyncState();
      scheduleAutoSync(4000);
    },
    cardExtraActions(part, actsEl) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sp-btn sp-btn-xs m-photo-btn';
      b.title = 'Scatta o scegli una foto per questo ricambio';
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg><span>Foto</span>';
      b.addEventListener('click', () => {
        m.photoTargetId = part.id;
        $('m-photo-input').value = '';
        $('m-photo-input').click();
      });
      actsEl.appendChild(b);
    },
    closeJobLabel: 'Chiudi dal PC'
  };

  // ---------------------------------------------------------------------------
  // Utilità
  // ---------------------------------------------------------------------------
  const toast = (msg) => (window.PVPanel ? window.PVPanel.toast(msg) : console.log(msg));
  // Pannello e PWA condividono LO STESSO oggetto impostazioni, così nessuno dei due
  // sovrascrive le modifiche dell'altro con una copia vecchia.
  async function reloadPanel() {
    if (!window.PVPanel) return;
    await window.PVPanel.reload();
    m.settings = window.PVPanel.state.settings;
  }

  async function loadSettings() {
    m.settings = (await Platform.getStorage('settings', {})) || {};
    if (window.PVPanel) window.PVPanel.state.settings = m.settings;
    return m.settings;
  }
  async function saveSettings() {
    await Platform.setStorage('settings', m.settings);
    if (window.PVPanel) window.PVPanel.state.settings = m.settings;
  }
  function isNetworkError(err) {
    const msg = String((err && err.message) || err || '');
    return !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed/i.test(msg);
  }
  function isLinked() {
    return !!(DriveSync.parseFolderId(m.settings.driveFolderUrl) && m.settings.bridgeUrl && m.settings.bridgeSecret);
  }
  function timeLabel(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const t = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    return sameDay ? t : d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }) + ' ' + t;
  }
  function randomId(prefix) {
    const arr = new Uint8Array(6);
    crypto.getRandomValues(arr);
    return prefix + '_' + Date.now().toString(36) + '_' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Stessa convenzione di nomi file dello Studio: [CODICE]_[Nome]_fotoNN.ext
  function sanitizeSlug(text, maxLen = 40) {
    return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, maxLen);
  }
  function photoFilename(partId, partName, index1, mime) {
    const ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
    const idClean = String(partId || 'GEN-UNI-001').replace(/[^a-zA-Z0-9_-]/g, '');
    const slug = sanitizeSlug(partName);
    return `${slug ? idClean + '_' + slug : idClean}_foto${String(index1).padStart(2, '0')}.${ext}`;
  }

  // ---------------------------------------------------------------------------
  // Stato sync nella testata
  // ---------------------------------------------------------------------------
  function setSyncState(progressPct = null) {
    const dot = $('m-sync-dot');
    const btn = $('m-btn-sync');
    const lbl = $('m-sync-status');
    dot.className = 'm-sync-dot';
    btn.classList.toggle('busy', m.syncing);

    if (!isLinked()) {
      lbl.textContent = 'Solo telefono';
    } else if (m.syncing) {
      dot.classList.add('busy');
      lbl.textContent = 'Sincronizzo…';
    } else if (!navigator.onLine || m.netError) {
      dot.classList.add('pending');
      lbl.textContent = m.settings.hasPendingSync ? 'Senza rete · modifiche salvate qui' : 'Senza rete';
    } else if (m.lastError) {
      dot.classList.add('error');
      lbl.textContent = 'Sync non riuscito';
    } else if (m.settings.hasPendingSync) {
      dot.classList.add('pending');
      lbl.textContent = 'Modifiche da inviare';
    } else if (m.settings.lastSyncAt) {
      dot.classList.add('ok');
      lbl.textContent = 'Sync ' + timeLabel(m.settings.lastSyncAt);
    } else {
      lbl.textContent = 'Mai sincronizzato';
    }

    const bar = $('m-sync-bar');
    if (progressPct === null) {
      if (!m.syncing) bar.classList.add('hidden');
    } else {
      bar.classList.remove('hidden');
      $('m-sync-fill').style.width = Math.max(4, Math.min(100, progressPct)) + '%';
    }
  }

  // ---------------------------------------------------------------------------
  // Sincronizzazione con Google Drive (stesso motore dello Studio)
  // ---------------------------------------------------------------------------
  function filterMediaForPhone(tasks, partsList = []) {
    const mode = m.settings.mPhotoMode || 'cover';
    const uploads = tasks.pendingUploads || [];
    let downloads = (tasks.pendingDownloads || []).filter((t) => t.kind === 'photo');
    if (mode === 'none') {
      downloads = [];
    } else if (mode === 'cover') {
      // Stessa logica di sidepanel.js: usa la foto con isCover, altrimenti la prima foto (photos[0])
      const coverIds = new Set();
      for (const p of (partsList || [])) {
        if (!p || !Array.isArray(p.photos) || p.photos.length === 0) continue;
        const cov = p.photos.find((ph) => ph && ph.isCover) || p.photos[0];
        if (cov && cov.id) coverIds.add(cov.id);
      }
      downloads = downloads.filter((t) => t.ref && (t.ref.isCover || coverIds.has(t.ref.id)));
    }
    return { pendingUploads: uploads, pendingDownloads: downloads };
  }

  async function runSync({ silent = false, skipMetaCheck = false } = {}) {
    await loadSettings();
    if (!isLinked()) {
      if (!silent) openMenu();
      return;
    }
    if (!navigator.onLine) {
      if (!silent) toast('Sei offline: le modifiche restano sul telefono e partono appena torna la rete.');
      setSyncState();
      return;
    }
    if (m.syncing) { m.syncQueued = true; return; }

    m.syncing = true;
    m.lastError = '';
    m.netError = false;
    const seqAtStart = m.changeSeq;
    setSyncState(6);

    try {
      // Controllo leggero: se nessuno ha cambiato nulla e non ho modifiche, mi fermo qui.
      if (silent && !skipMetaCheck && !m.settings.hasPendingSync && m.settings.lastRemoteModifiedTime) {
        const meta = await DriveSync.checkRemoteMeta(m.settings, 'bridge');
        if (meta && meta.exists && meta.modifiedTime === m.settings.lastRemoteModifiedTime) {
          return;
        }
      }

      const taxonomy = DriveSync.normalizeTaxonomy(await Platform.getStorage('taxonomy_v4', null));
      const filaments = await Platform.getStorage('filaments_v1', []);
      const printers = await Platform.getStorage('printers_v1', []);
      const queue = await Platform.getStorage('printQueue_v1', []);
      const pendingDel = await Platform.getStorage('pendingDriveDeletions', []);

      const res = await DriveSync.syncCatalogFast(
        m.settings, taxonomy,
        Array.isArray(filaments) ? filaments : [],
        Array.isArray(printers) ? printers : [],
        Array.isArray(queue) ? queue : [],
        'bridge',
        Array.isArray(pendingDel) ? pendingDel : [],
        (msg, pct) => setSyncState(Math.round(pct * 0.7))
      );

      if (res.deletionsCleared) await Platform.setStorage('pendingDriveDeletions', []);
      if (res.taxonomy) await Platform.setStorage('taxonomy_v4', DriveSync.normalizeTaxonomy(res.taxonomy));
      if (Array.isArray(res.filaments)) await Platform.setStorage('filaments_v1', res.filaments);
      if (Array.isArray(res.printers) && res.printers.length > 0) await Platform.setStorage('printers_v1', res.printers);
      if (Array.isArray(res.printQueue)) await Platform.setStorage('printQueue_v1', res.printQueue);

      await loadSettings();
      if (res.sheetsSpreadsheetId && !m.settings.sheetsSpreadsheetId) m.settings.sheetsSpreadsheetId = res.sheetsSpreadsheetId;
      m.settings.lastSyncAt = res.syncedAt;
      if (res.remoteModifiedTime) m.settings.lastRemoteModifiedTime = res.remoteModifiedTime;
      // Se durante il sync hai modificato qualcosa, resta "da inviare" e riparto subito dopo
      m.settings.hasPendingSync = m.changeSeq !== seqAtStart;
      if (m.settings.hasPendingSync) m.syncQueued = true;
      await saveSettings();
      await reloadPanel();

      const currentParts = (window.PVPanel && window.PVPanel.state && Array.isArray(window.PVPanel.state.parts)) ? window.PVPanel.state.parts : await PartDB.getAllParts(false);
      const media = filterMediaForPhone(res, currentParts);
      const mediaCount = media.pendingUploads.length + media.pendingDownloads.length;
      if (mediaCount > 0) {
        setSyncState(72);
        const mr = await DriveSync.processMediaQueue(m.settings, 'bridge', media, res.oauthContext, (msg, pct) => {
          setSyncState(72 + Math.round(pct * 0.28));
        });
        if (mr.remoteModifiedTime) {
          await loadSettings();
          m.settings.lastRemoteModifiedTime = mr.remoteModifiedTime;
          await saveSettings();
        }
        await reloadPanel();
      }

      if (!silent) {
        toast(`Sincronizzato: ${res.total} ricambi (${res.downloadedCount} ricevuti, ${res.uploadedCount} inviati).`);
      } else if (res.downloadedCount > 0) {
        toast(`Ricevute ${res.downloadedCount} novità dal PC.`);
      }
    } catch (err) {
      m.netError = isNetworkError(err);
      m.lastError = m.netError ? '' : String(err && err.message || err);
      if (!silent) toast(m.netError ? 'Nessuna rete: le modifiche restano sul telefono e partono appena torna la connessione.' : 'Sync non riuscito: ' + m.lastError);
      console.warn('Sync mobile:', err);
    } finally {
      m.syncing = false;
      setSyncState(null);
      if (m.syncQueued) {
        m.syncQueued = false;
        scheduleAutoSync(800);
      }
    }
  }

  function scheduleAutoSync(delayMs) {
    if (m.settings.autoSyncEnabled === false || !isLinked()) return;
    if (m.autoTimer) clearTimeout(m.autoTimer);
    m.autoTimer = setTimeout(() => runSync({ silent: true }), delayMs);
  }

  function startPolling() {
    if (m.pollTimer) clearInterval(m.pollTimer);
    const secs = Math.max(60, Number(m.settings.pollIntervalSeconds) || 60);
    m.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && m.settings.autoSyncEnabled !== false) {
        runSync({ silent: true });
      }
    }, secs * 1000);
  }

  // ---------------------------------------------------------------------------
  // Prima configurazione
  // ---------------------------------------------------------------------------
  function showSetup(prefillInvite = '') {
    $('m-setup').classList.remove('hidden');
    $('m-setup-err').classList.add('hidden');
    if (prefillInvite) $('m-invite').value = prefillInvite;
    $('m-operator').value = m.settings.operatorName || '';
  }
  function hideSetup() { $('m-setup').classList.add('hidden'); }
  function setupError(msg) {
    const el = $('m-setup-err');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  async function handleSetupSubmit(e) {
    e.preventDefault();
    const invite = $('m-invite').value.replace(/\s+/g, '').trim();
    let cfg = null;
    try {
      if (invite) {
        cfg = DriveSync.decodeTeamInvite(invite);
        if (cfg.syncEngine === 'oauth') {
          setupError('Questo codice usa l\'accesso Google (OAuth), che sul telefono non è disponibile. Sul PC passa al Bridge Apps Script e genera un nuovo codice invito.');
          return;
        }
      } else {
        const folder = $('m-folder').value.trim();
        const url = $('m-bridge-url').value.trim();
        const secret = $('m-bridge-secret').value.trim();
        if (!folder && !url && !secret) {
          setupError('Incolla il Codice Invito Team, oppure apri "configura a mano" e compila i tre campi.');
          return;
        }
        if (!DriveSync.parseFolderId(folder)) { setupError('Il link della cartella Google Drive non è valido.'); return; }
        if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) { setupError('L\'URL della Web App deve iniziare con https://script.google.com/'); return; }
        if (!secret) { setupError('Inserisci la chiave segreta impostata nello script.'); return; }
        cfg = { driveFolderUrl: folder, syncEngine: 'bridge', bridgeUrl: url, bridgeSecret: secret, syncMedia: true, autoSyncEnabled: true, pollIntervalSeconds: 60 };
      }
    } catch (err) {
      setupError(err.message || 'Codice invito non leggibile: copialo di nuovo per intero.');
      return;
    }

    const pin = $('m-pin').value.trim();
    if (pin && pin.length < 4) { setupError('Il PIN deve avere almeno 4 cifre.'); return; }

    const btn = $('m-setup-submit');
    btn.disabled = true;
    btn.textContent = 'Verifico il collegamento…';

    const candidate = Object.assign({}, m.settings, cfg, { syncMedia: true });
    try {
      await DriveSync.testBridge(candidate);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Collega e scarica il catalogo';
      const offline = !navigator.onLine;
      setupError(offline
        ? 'Il telefono è offline. Collegati a internet e riprova.'
        : 'Il bridge non risponde: ' + (err.message || err) + ' Controlla che lo script sia pubblicato come "App web" con accesso "Chiunque" e che la chiave sia la stessa.');
      return;
    }

    const prevFolderId = DriveSync.parseFolderId(m.settings.driveFolderUrl);
    const nextFolderId = DriveSync.parseFolderId(candidate.driveFolderUrl);
    Object.assign(m.settings, candidate);
    if (prevFolderId && nextFolderId && prevFolderId !== nextFolderId) {
      m.settings.lastRemoteModifiedTime = '';
      m.settings.sheetsSpreadsheetId = '';
      m.settings.hasPendingSync = true;
      await Platform.setStorage('pendingDriveDeletions', []);
      if (DriveSync.resetLocalDriveFileLinks) {
        await DriveSync.resetLocalDriveFileLinks().catch(() => {});
      }
    }
    if (cfg.companyName) m.settings.companyName = cfg.companyName;
    m.settings.operatorName = $('m-operator').value.trim() || m.settings.operatorName || 'Telefono';
    if (pin) {
      m.settings.pinHash = await Platform.sha256(pin);
      m.settings.lockOnStartup = true;
      try { sessionStorage.setItem('pv_unlocked', '1'); } catch { /* ignore */ }
    }
    if (!m.settings.mPhotoMode) m.settings.mPhotoMode = 'cover';
    m.settings.mSetupDone = true;
    await saveSettings();

    btn.disabled = false;
    btn.textContent = 'Collega e scarica il catalogo';
    hideSetup();
    requestPersistentStorage();
    await reloadPanel();
    toast('Collegato. Scarico il catalogo…');
    startPolling();
    await runSync({ silent: false });
  }

  async function useOffline() {
    m.settings.operatorName = $('m-operator').value.trim() || m.settings.operatorName || 'Telefono';
    const pin = $('m-pin').value.trim();
    if (pin && pin.length < 4) { setupError('Il PIN deve avere almeno 4 cifre.'); return; }
    if (pin) {
      m.settings.pinHash = await Platform.sha256(pin);
      m.settings.lockOnStartup = true;
      try { sessionStorage.setItem('pv_unlocked', '1'); } catch { /* ignore */ }
    }
    m.settings.mSetupDone = true;
    await saveSettings();
    hideSetup();
    requestPersistentStorage();
    await reloadPanel();
    setSyncState();
    toast('Pronto. Potrai collegare Drive in seguito dal menu ☰.');
  }

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
    } catch { /* ignore */ }
  }

  // ---------------------------------------------------------------------------
  // Foto dalla fotocamera
  // ---------------------------------------------------------------------------
  async function handlePhotoPicked() {
    const file = $('m-photo-input').files && $('m-photo-input').files[0];
    const partId = m.photoTargetId;
    m.photoTargetId = '';
    if (!file || !partId) return;
    if (!file.type || !file.type.startsWith('image/')) { toast('Il file scelto non è un\'immagine.'); return; }

    try {
      const part = await PartDB.getPart(partId);
      if (!part) { toast('Ricambio non trovato.'); return; }
      toast('Ottimizzo la foto…');
      const blob = await PartDB.compressImage(file, 1600, 0.84);
      const mime = blob.type || file.type || 'image/jpeg';
      const now = new Date().toISOString();
      const photos = Array.isArray(part.photos) ? part.photos : [];
      const segs = DriveSync.getProjectPathSegments(part);
      const id = randomId('ph');
      const name = photoFilename(part.id, part.name, photos.length + 1, mime);

      await PartDB.saveFile({
        id, partId: part.id, kind: 'photo', name, mime, size: blob.size, blob,
        driveFileId: null,
        driveBrandFolder: segs.brandFolder,
        driveModelFolder: segs.modelFolder,
        driveProjectFolder: segs.projectFolder,
        createdAt: now
      });
      part.photos = photos.concat([{
        id, name, mime, size: blob.size,
        isCover: photos.length === 0,
        driveFileId: null,
        driveBrandFolder: segs.brandFolder,
        driveModelFolder: segs.modelFolder,
        driveProjectFolder: segs.projectFolder,
        createdAt: now
      }]);
      part.updatedAt = now;
      part.updatedBy = m.settings.operatorName || 'Telefono';
      await PartDB.savePart(part);

      await loadSettings();
      m.changeSeq++;
      m.settings.hasPendingSync = true;
      await saveSettings();
      await reloadPanel();
      setSyncState();
      toast(`Foto aggiunta a ${part.id}${isLinked() ? ': la invio a Drive.' : '.'}`);
      scheduleAutoSync(1500);
    } catch (err) {
      toast('Foto non salvata: ' + (err.message || err));
    }
  }

  // ---------------------------------------------------------------------------
  // Scanner QR (BarcodeDetector: Chrome su Android; altrove inserimento manuale)
  // ---------------------------------------------------------------------------
  function scanMessage(text) {
    const el = $('m-scan-msg');
    if (!text) { el.classList.add('hidden'); return; }
    el.textContent = text;
    el.classList.remove('hidden');
  }

  async function openScanner() {
    $('m-scan').classList.remove('hidden');
    $('m-scan-code').value = '';
    scanMessage('');

    const hasDetector = 'BarcodeDetector' in window;
    let formatsOk = false;
    if (hasDetector) {
      try {
        const f = await window.BarcodeDetector.getSupportedFormats();
        formatsOk = f.includes('qr_code');
      } catch { formatsOk = false; }
    }
    if (!formatsOk) {
      scanMessage('La lettura automatica non è disponibile su questo browser (su iPhone non c\'è ancora). Scrivi il codice dell\'etichetta qui sotto.');
      setTimeout(() => $('m-scan-code').focus(), 150);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      scanMessage('Fotocamera non disponibile. Scrivi il codice qui sotto.');
      return;
    }

    try {
      m.scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (err) {
      scanMessage('Permesso fotocamera negato. Consentilo dalle impostazioni del browser, oppure scrivi il codice qui sotto.');
      return;
    }
    const video = $('m-scan-video');
    video.srcObject = m.scanStream;
    try { await video.play(); } catch { /* ignore */ }

    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const tick = async () => {
      if (!m.scanStream) return;
      try {
        if (video.readyState >= 2) {
          const codes = await detector.detect(video);
          if (codes && codes.length > 0 && codes[0].rawValue) {
            if (navigator.vibrate) navigator.vibrate(60);
            const val = codes[0].rawValue;
            closeScanner();
            openCode(val);
            return;
          }
        }
      } catch { /* frame non leggibile: riprovo */ }
      m.scanLoop = setTimeout(tick, 220);
    };
    tick();
  }

  function closeScanner() {
    if (m.scanLoop) { clearTimeout(m.scanLoop); m.scanLoop = null; }
    if (m.scanStream) {
      m.scanStream.getTracks().forEach((t) => t.stop());
      m.scanStream = null;
    }
    const video = $('m-scan-video');
    video.srcObject = null;
    $('m-scan').classList.add('hidden');
  }

  async function openCode(raw) {
    const code = String(raw || '').trim();
    if (!code) return;
    const up = code.toUpperCase();
    const st = window.PVPanel ? window.PVPanel.state : null;
    const part = st && st.parts.find((p) => String(p.id).toUpperCase() === up);
    if (part) {
      window.PVPanel.switchTab('catalog');
      $('sp-search').value = part.id;
      window.PVPanel.renderCatalog();
      const card = document.querySelector('#sp-parts-list .sp-card');
      if (card) {
        card.classList.add('m-hit');
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => card.classList.remove('m-hit'), 2500);
      }
      toast(`${part.id} · ${part.name}`);
      return;
    }
    const fils = (await Platform.getStorage('filaments_v1', [])) || [];
    const fil = fils.find((f) => f && !f.deleted && String(f.code || '').toUpperCase() === up);
    if (fil) { showFilamentInfo(fil); return; }

    window.PVPanel.switchTab('catalog');
    $('sp-search').value = code;
    window.PVPanel.renderCatalog();
    toast(`Nessun codice esatto "${code}": mostro i risultati della ricerca.`);
  }

  function showFilamentInfo(f) {
    const initial = Number(f.initialGrams) || 1000;
    const rem = f.remainingGrams !== '' && f.remainingGrams !== undefined && f.remainingGrams !== null ? Number(f.remainingGrams) : initial;
    const pct = Math.max(0, Math.min(100, Math.round((rem / initial) * 100)));
    $('m-info-title').textContent = f.code || 'Bobina';
    const body = $('m-info-body');
    body.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'm-info-spool';
    const dot = document.createElement('span');
    dot.className = 'sp-dot';
    dot.style.background = f.colorHex || '#6b7280';
    const t = document.createElement('div');
    const t1 = document.createElement('div');
    t1.style.fontWeight = '600';
    t1.textContent = `${f.model || ''} ${f.type || ''}`.trim();
    const t2 = document.createElement('div');
    t2.style.color = 'var(--text-muted)';
    t2.textContent = f.colorName || '';
    t.append(t1, t2);
    head.append(dot, t);

    const dl = document.createElement('dl');
    dl.className = 'm-info-grid';
    const rows = [
      ['Stato', f.availability || 'Disponibile'],
      ['Residuo', `${rem} g su ${initial} g (${pct}%)`],
      ['Ubicazione', f.location || '—'],
      ['Affidabilità', f.reliabilityGrade || 'Non valutata'],
      ['Costo', f.pricePerKg !== '' && f.pricePerKg !== undefined ? `${Number(f.pricePerKg).toLocaleString('it-IT', { minimumFractionDigits: 2 })} €/kg` : '—'],
      ['Note', f.notes || '—']
    ];
    for (const [k, v] of rows) {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    }
    body.append(head, dl);

    if (f.purchaseUrl && /^https?:\/\//i.test(f.purchaseUrl)) {
      const a = document.createElement('a');
      a.href = f.purchaseUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'sp-btn m-btn-block';
      a.style.textAlign = 'center';
      a.style.textDecoration = 'none';
      a.style.display = 'inline-flex';
      a.style.alignItems = 'center';
      a.style.justifyContent = 'center';
      a.textContent = 'Apri link di riacquisto ↗';
      body.appendChild(a);
    }
    $('m-info').classList.remove('hidden');
  }

  // ---------------------------------------------------------------------------
  // Menu impostazioni
  // ---------------------------------------------------------------------------
  function openMenu() {
    $('m-menu-drive').textContent = isLinked()
      ? (m.settings.companyName ? m.settings.companyName + ' · ' : '') + 'cartella ' + DriveSync.parseFolderId(m.settings.driveFolderUrl).slice(0, 10) + '…'
      : 'Non collegato';
    $('m-menu-connect').textContent = isLinked() ? 'Ricollega' : 'Collega';
    $('m-photo-mode').value = m.settings.mPhotoMode || 'cover';
    $('m-autosync').value = String(m.settings.autoSyncEnabled !== false);
    $('m-theme').value = m.settings.theme === 'light' ? 'light' : 'dark';
    $('m-menu-operator').value = m.settings.operatorName || '';
    $('m-menu-lock').classList.toggle('hidden', !m.settings.pinHash);
    $('m-menu-version').textContent = `PartVault mobile ${APP_VERSION}` + (m.settings.lastSyncAt ? ` · ultimo sync ${timeLabel(m.settings.lastSyncAt)}` : '');
    $('m-menu').classList.remove('hidden');
  }

  async function closeMenu() {
    await loadSettings();
    const prevTheme = m.settings.theme;
    const prevPhotoMode = m.settings.mPhotoMode || 'cover';
    m.settings.mPhotoMode = $('m-photo-mode').value;
    m.settings.autoSyncEnabled = $('m-autosync').value === 'true';
    m.settings.theme = $('m-theme').value;
    m.settings.operatorName = $('m-menu-operator').value.trim() || m.settings.operatorName || 'Telefono';
    await saveSettings();
    $('m-menu').classList.add('hidden');
    if (prevTheme !== m.settings.theme) {
      document.documentElement.dataset.theme = m.settings.theme === 'light' ? 'light' : 'dark';
      updateThemeColor();
    }
    setSyncState();
    startPolling();

    const photoModeUpgraded =
      prevPhotoMode !== m.settings.mPhotoMode &&
      m.settings.mPhotoMode !== 'none' &&
      !(prevPhotoMode === 'all' && m.settings.mPhotoMode === 'cover');
    if (photoModeUpgraded && isLinked() && navigator.onLine) {
      toast('Aggiorno le foto dal catalogo Drive…');
      runSync({ silent: true, skipMetaCheck: true });
    }
  }

  async function resetDevice() {
    const ok = window.confirm('Cancellare dal telefono catalogo, bobine, coda, foto e collegamento a Drive?\n\nI dati su Google Drive e sul PC NON vengono toccati. Le modifiche fatte qui e non ancora sincronizzate andranno perse.');
    if (!ok) return;
    try {
      await PartDB.clearAll();
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('pv_')) keys.push(k);
      }
      keys.forEach((k) => localStorage.removeItem(k));
      try { sessionStorage.removeItem('pv_unlocked'); } catch { /* ignore */ }
    } catch (err) {
      toast('Errore durante la cancellazione: ' + err.message);
      return;
    }
    location.reload();
  }

  function updateThemeColor() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', '#15191E');
  }

  // ---------------------------------------------------------------------------
  // Condivisione da Android (Web Share Target) e link d'invito (#invite=…)
  // ---------------------------------------------------------------------------
  function handleIncomingShare() {
    const params = new URLSearchParams(location.search);
    if (!params.has('title') && !params.has('text') && !params.has('url')) return false;
    const title = params.get('title') || '';
    const text = params.get('text') || '';
    let url = params.get('url') || '';
    if (!url) {
      const mUrl = /(https?:\/\/[^\s]+)/i.exec(text);
      if (mUrl) url = mUrl[1];
    }
    const label = [title, text.replace(url, '')].filter(Boolean).join(' ').trim();
    history.replaceState(null, '', location.pathname);
    if (window.PVPanel) {
      window.PVPanel.switchTab('filament');
      window.PVPanel.applyCapturedProduct(label, url);
    }
    return true;
  }

  function readInviteFromHash() {
    const h = location.hash || '';
    const mm = /invite=([^&]+)/.exec(h);
    if (!mm) return '';
    history.replaceState(null, '', location.pathname + location.search);
    try { return decodeURIComponent(mm[1]); } catch { return mm[1]; }
  }

  // ---------------------------------------------------------------------------
  // Avvio
  // ---------------------------------------------------------------------------
  async function init() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker non registrato:', err));
    }

    await loadSettings();
    updateThemeColor();

    $('m-setup-form').addEventListener('submit', handleSetupSubmit);
    $('m-setup-offline').addEventListener('click', useOffline);
    $('m-btn-sync').addEventListener('click', () => {
      if (!isLinked()) { showSetup(); return; }
      runSync({ silent: false });
    });
    $('m-btn-scan').addEventListener('click', openScanner);
    $('m-scan-close').addEventListener('click', closeScanner);
    $('m-scan-manual').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('m-scan-code').value;
      closeScanner();
      openCode(v);
    });
    $('m-info-close').addEventListener('click', () => $('m-info').classList.add('hidden'));
    $('m-info').addEventListener('click', (e) => { if (e.target === $('m-info')) $('m-info').classList.add('hidden'); });
    $('m-btn-menu').addEventListener('click', openMenu);
    $('m-menu-close').addEventListener('click', closeMenu);
    $('m-menu').addEventListener('click', (e) => { if (e.target === $('m-menu')) closeMenu(); });
    $('m-menu-connect').addEventListener('click', () => { $('m-menu').classList.add('hidden'); showSetup(); });
    $('m-menu-reset').addEventListener('click', resetDevice);
    $('m-menu-lock').addEventListener('click', () => {
      try { sessionStorage.setItem('pv_unlocked', '0'); } catch { /* ignore */ }
      $('m-menu').classList.add('hidden');
      $('sp-lock').classList.remove('hidden');
    });
    $('m-photo-input').addEventListener('change', handlePhotoPicked);

    window.addEventListener('online', () => { setSyncState(); scheduleAutoSync(1200); });
    window.addEventListener('offline', () => setSyncState());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') scheduleAutoSync(800);
    });

    const invite = readInviteFromHash();
    const shared = handleIncomingShare();

    if (!m.settings.mSetupDone || invite) {
      showSetup(invite);
    } else {
      startPolling();
      if (!shared) scheduleAutoSync(600);
    }
    setSyncState();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
