/*
 * PartVault Studio — impostazioni: lettura, tema, collegamento a Drive, logo, Gemini. Pagine e campi sono in impostazioni_vista.js.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, Accesso, DEFAULT_SETTINGS, getDeviceLabel, markPendingSync, showToast
  } = A;

  // ---------- Settings, Folder Link Validation & Sync Status ----------
  function controllaCartella() {
    const raw = $('s-drive-folder-url').value.trim();
    const el = $('folder-url-validation');
    if (!raw) {
      el.textContent = '';
      el.className = 'link-status-badge';
      return '';
    }
    const fid = DriveSync.parseFolderId(raw);
    if (fid) {
      el.textContent = '✓ Il link è giusto.';
      el.className = 'link-status-badge ok';
      return fid;
    }
    el.textContent = '✗ Non sembra il link di una cartella. Aprila su Google Drive e copia l\'indirizzo dalla barra del browser.';
    el.className = 'link-status-badge err';
    return '';
  }

  function resolveEffectiveDarkTheme() {
    const pref = state.settings.theme || 'auto';
    if (pref === 'light') return false;
    if (pref === 'dark') return true;
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function applyThemeAndBrand() {
    const isDark = resolveEffectiveDarkTheme();
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    $('theme-toggle-label').textContent = isDark ? 'Chiaro' : 'Scuro';

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0B1520' : '#E9EEF3');

    const isCompact = state.settings.density === 'compact';
    document.body.classList.toggle('density-compact', isCompact);
    $('btn-density-toggle').textContent = isCompact ? 'Densità vista: Comoda' : 'Densità vista: Compatta';
    $('btn-density-toggle').title = isCompact ? 'Passa a densità Comoda' : 'Passa a densità Compatta (più elementi su schermo)';

    const isCollapsed = !!state.settings.sidebarCollapsed && !state.clientMode;
    document.body.classList.toggle('sidebar-collapsed', isCollapsed);

    const company = state.settings.companyName || 'PartVault Studio';
    $('brand-name-display').textContent = company;
    $('client-brand-display').textContent = company;
    $('sidebar-operator-label').textContent = state.settings.operatorName || 'Operatore';

    const customLogo = state.settings.customLogo || '';
    const applyLogoImg = (el, fallbackSrc) => {
      if (el) el.src = customLogo || fallbackSrc;
    };
    applyLogoImg($('brand-logo-img'), 'icons/icon48.png');
    applyLogoImg($('client-logo-img'), 'icons/icon48.png');
    applyLogoImg($('lock-logo-img'), 'icons/icon128.png');
    applyLogoImg($('s-logo-preview'), 'icons/icon48.png');
    const pwaBarLogo = document.querySelector('#pv-appbar .pv-logo');
    if (pwaBarLogo) pwaBarLogo.src = customLogo || 'icons/icon-192.png';
    if ($('btn-reset-logo')) $('btn-reset-logo').classList.toggle('hidden', !customLogo);

    updateSyncStatusUI();
  }

  function appendPrintBrandBlock(headerEl, companyName) {
    const brandWrap = headerEl.querySelector('.print-company');
    if (!brandWrap) return;
    brandWrap.innerHTML = '';
    const logoSrc = state.settings.customLogo || 'icons/icon48.png';
    const im = document.createElement('img');
    im.className = 'print-logo';
    im.src = logoSrc;
    im.alt = '';
    const span = document.createElement('span');
    span.textContent = companyName;
    brandWrap.append(im, span);
  }

  async function processAndSaveCustomLogo(file) {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      showToast('Seleziona un file immagine valido (PNG, JPG, WebP, SVG).', 'error');
      return;
    }
    try {
      const imgUrl = URL.createObjectURL(file);
      let img;
      try {
        img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = imgUrl;
        });
      } finally {
        URL.revokeObjectURL(imgUrl);
      }
      const maxDim = 160;
      const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const tw = Math.max(1, Math.round((img.width || 160) * ratio));
      const th = Math.max(1, Math.round((img.height || 160) * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, tw, th);
      const dataUrl = canvas.toDataURL('image/png');
      state.settings.customLogo = dataUrl;
      state.settings.customLogoUpdatedAt = new Date().toISOString();
      await saveSettings();
      applyThemeAndBrand();
      await markPendingSync();
      A.segnaSalvato($('btn-upload-logo'));
    } catch {
      showToast("Impossibile elaborare l'immagine selezionata.", 'error');
    }
  }

  function updateSyncStatusUI() {
    const hasFolder = !!DriveSync.parseFolderId(state.settings.driveFolderUrl);
    const ready = DriveSync.isConfigured(state.settings);
    const pending = !!state.settings.hasPendingSync;
    const activeSync = state.syncInFlight || state.mediaQueueActive;
    const autoOn = state.settings.autoSyncEnabled !== false && ready;

    const dot = $('sync-dot');
    dot.classList.toggle('syncing', activeSync);
    dot.classList.toggle('connected', !activeSync && ready && !pending);
    dot.classList.toggle('pending', !activeSync && pending && hasFolder);

    $('sync-auto-badge').classList.toggle('hidden', !autoOn);
    $('team-config-active-badge').classList.toggle('hidden', !state.teamConfigApplied);

    if (state.syncInFlight) {
      $('sync-status-text').textContent = 'Sincronizzazione...';
      $('btn-sync-label').textContent = 'Sync in corso...';
    } else if (state.mediaQueueActive) {
      $('sync-status-text').textContent = 'Invio media in coda...';
      $('btn-sync-label').textContent = 'Sync Google Drive';
    } else if (ready) {
      const last = state.settings.lastSyncAt
        ? 'Sync ' + new Date(state.settings.lastSyncAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
        : 'Drive pronto';
      $('sync-status-text').textContent = pending ? `${last} · Invio...` : last;
      $('btn-sync-label').textContent = autoOn ? 'Sync Ora' : 'Sync Google Drive';
    } else if (hasFolder) {
      $('sync-status-text').textContent = state.settings.syncEngine === 'oauth' ? 'Drive: accedi Google' : 'Drive: da finire';
      $('btn-sync-label').textContent = 'Configura Drive';
    } else {
      $('sync-status-text').textContent = 'Archivio Locale';
      $('btn-sync-label').textContent = 'Sync Google Drive';
    }
    A.statiImpostazioni();
  }

  async function loadSettings() {
    const saved = await Platform.getStorage('settings', null);
    state.settings = Object.assign({}, DEFAULT_SETTINGS, saved || {});
    Accesso.adatta(state.settings, saved);

    if (!['dec-seq', 'alnum-rand'].includes(state.settings.idFormat)) {
      state.settings.idFormat = 'dec-seq';
    }
    state.settings.syncMedia = DriveSync.normalizeSyncMediaMode(state.settings.syncMedia);
    if (typeof DriveSync.normalizeGeminiModel === 'function') {
      state.settings.geminiModel = DriveSync.normalizeGeminiModel(state.settings.geminiModel);
    }
    if (!state.settings.driveFolderUrl && state.settings.driveFolderId) {
      state.settings.driveFolderUrl = state.settings.driveFolderId;
    }

    if (typeof TEAM_CONFIG !== 'undefined' && TEAM_CONFIG && TEAM_CONFIG.enabled === true) {
      state.teamConfigApplied = true;
      const localUnconfigured = !DriveSync.parseFolderId(state.settings.driveFolderUrl);
      if (localUnconfigured && TEAM_CONFIG.driveFolderUrl) {
        if (TEAM_CONFIG.companyName) state.settings.companyName = TEAM_CONFIG.companyName;
        state.settings.driveFolderUrl = TEAM_CONFIG.driveFolderUrl;
        state.settings.syncEngine = TEAM_CONFIG.syncEngine === 'oauth' ? 'oauth' : 'bridge';
        if (TEAM_CONFIG.bridgeUrl) state.settings.bridgeUrl = TEAM_CONFIG.bridgeUrl;
        if (TEAM_CONFIG.bridgeSecret) state.settings.bridgeSecret = TEAM_CONFIG.bridgeSecret;
        if (TEAM_CONFIG.driveClientId) state.settings.driveClientId = TEAM_CONFIG.driveClientId;
        state.settings.autoSyncEnabled = TEAM_CONFIG.autoSyncEnabled !== false;
        if (typeof TEAM_CONFIG.pollIntervalSeconds === 'number') {
          state.settings.pollIntervalSeconds = TEAM_CONFIG.pollIntervalSeconds;
        }
        state.settings.syncMedia = Platform.isExtension ? DriveSync.normalizeSyncMediaMode(TEAM_CONFIG.syncMedia) : 'cover';
        await Platform.setStorage('settings', state.settings);
      }
    }

    const savedDels = await Platform.getStorage('pendingDriveDeletions', []);
    state.pendingDriveDeletions = Array.isArray(savedDels) ? savedDels : [];
    if (state.settings.preferredCatalogView === 'table' || state.settings.preferredCatalogView === 'grid') {
      state.viewMode = state.settings.preferredCatalogView;
    }
    if (state.settings.preferredSortBy) {
      state.sortBy = state.settings.preferredSortBy;
    }
    await DriveSync.loadCachedToken();
    applyThemeAndBrand();
  }

  async function queueDriveFileDeletions(items) {
    if (!Array.isArray(items) || items.length === 0) return;
    for (const it of items) {
      if (!it || (!it.driveFileId && !it.name)) continue;
      state.pendingDriveDeletions.push({
        driveFileId: it.driveFileId || '',
        brandFolder: it.brandFolder || '',
        modelFolder: it.modelFolder || '',
        projectFolder: it.projectFolder || '',
        subfolder: it.subfolder || DriveSync.getSubfolderForKind(it.kind),
        name: it.name || '',
        partId: it.partId || '',
        itemId: it.itemId || ''
      });
    }
    await Platform.setStorage('pendingDriveDeletions', state.pendingDriveDeletions);
  }

  async function saveSettings() {
    await Platform.setStorage('settings', state.settings);
    applyThemeAndBrand();
  }

  function eventiDrive() {
    // Settings: Google Drive Link Sync
    $('s-drive-folder-url').addEventListener('input', controllaCartella);
    $('btn-open-drive-folder').addEventListener('click', () => {
      const fid = DriveSync.parseFolderId(state.settings.driveFolderUrl);
      if (fid) window.open(`https://drive.google.com/drive/folders/${fid}`, '_blank', 'noopener');
    });

    $('btn-copy-apps-script').addEventListener('click', async () => {
      // Il link scritto adesso, anche se non è ancora salvato: lo script si lega a quella cartella e non ne apre altre
      const link = $('s-drive-folder-url').value.trim();
      if (!DriveSync.parseFolderId(link)) {
        A.vaiImpostazione('s-drive-folder-url');
        showToast('Incolla prima il link della cartella di Drive: lo script funzionerà solo lì dentro.', 'error');
        return;
      }
      const scriptSrc = DriveSync.buildAppsScriptForSettings(Object.assign({}, state.settings, { driveFolderUrl: link }));
      await navigator.clipboard.writeText(scriptSrc);
      const versione = (/BRIDGE_VERSION = '([\d.]+)'/.exec(scriptSrc) || ['', ''])[1];
      showToast(`Script v${versione} copiato. Incollalo su script.google.com e salva. ${state.settings.bridgeSecret ? 'Poi esegui "autorizzaEmail" e pubblica la nuova versione.' : 'Scrivi la tua SECRET_KEY, poi pubblicalo come app web.'}`, 'success');
    });

    $('s-autosync-enabled').addEventListener('change', async (e) => {
      state.settings.autoSyncEnabled = e.target.checked;
      await saveSettings();
      A.setupAutoSyncScheduler();
    });
    $('s-poll-interval').addEventListener('change', async (e) => {
      state.settings.pollIntervalSeconds = parseInt(e.target.value, 10) || 0;
      await saveSettings();
      A.setupAutoSyncScheduler();
    });
    $('s-drive-sync-media').addEventListener('change', async (e) => {
      const servono = A.fileDaTenere(e.target.value);
      await saveSettings();
      if (servono) await markPendingSync();
    });

    $('btn-copy-invite').addEventListener('click', async () => {
      if (!DriveSync.isConfigured(state.settings)) { showToast('Prima collega Google Drive: il codice invito serve a entrare lì.', 'info', { label: 'Apri', onClick: () => A.switchSettingsTab('drive') }); return; }
      try {
        const code = DriveSync.encodeTeamInvite(state.settings);
        await navigator.clipboard.writeText(code);
        showToast(DriveSync.isDeviceKey(state.settings.bridgeSecret) ? 'Invito copiato. Chi lo riceve scrive la password del team: mandagliela a parte.' : 'Codice invito copiato: mandalo ai colleghi.', 'success');
      } catch (err) { showToast(err.message, 'error'); }
    });

    $('btn-export-team-config').addEventListener('click', async () => {
      if (!DriveSync.parseFolderId(state.settings.driveFolderUrl) || !(state.settings.bridgeUrl || '').trim()) {
        showToast('Prima collega Google Drive.', 'error', { label: 'Apri', onClick: () => A.switchSettingsTab('drive') });
        return;
      }
      if (!state.settings.teamPwdAt) {
        showToast('Prima crea la password del team, qui sopra.', 'error');
        return;
      }
      const src = DriveSync.generateTeamConfigSource(state.settings);
      const blob = new Blob([src], { type: 'application/javascript;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'team_config.js';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      showToast('team_config.js scaricato: caricalo sul sito. I colleghi entrano con la password del team.', 'success');
    });

    $('btn-apply-invite').addEventListener('click', async () => {
      const code = $('s-invite-code-input').value.trim();
      if (!code) { showToast('Incolla prima il codice invito. Comincia con PVTEAM-1.', 'info'); return; }
      try {
        const cfg = DriveSync.decodeTeamInvite(code);
        if (!Platform.isExtension && cfg.syncEngine === 'oauth') {
          showToast('Questo codice viene dalla vecchia estensione. Fattene mandare uno nuovo.', 'error');
          return;
        }
        const prevFolderId = DriveSync.parseFolderId(state.settings.driveFolderUrl);
        const nextFolderId = DriveSync.parseFolderId(cfg.driveFolderUrl);
        const prima = Object.assign({}, state.settings);
        const stessoTeam = cfg.bridgeUrl === (state.settings.bridgeUrl || '').trim() && prevFolderId === nextFolderId;
        if (!cfg.bridgeSecret && stessoTeam) cfg.bridgeSecret = state.settings.bridgeSecret || '';
        Object.assign(state.settings, cfg);
        if (!stessoTeam) Object.assign(state.settings, { teamPwdAt: '', teamPwdRemoto: '' });
        if (!Platform.isExtension && DriveSync.normalizeSyncMediaMode(state.settings.syncMedia) === 'all') {
          // Su PWA/mobile evita di scaricare automaticamente GB di .3mf/.stl/.f3d: usa Solo Copertine (modificabile in Impostazioni)
          state.settings.syncMedia = 'cover';
        }
        if (prevFolderId && nextFolderId && prevFolderId !== nextFolderId) {
          state.settings.lastRemoteModifiedTime = '';
          state.settings.sheetsSpreadsheetId = '';
          state.settings.sheetsLastSyncAt = null;
          state.pendingDriveDeletions = [];
          await Platform.setStorage('pendingDriveDeletions', []);
          await DriveSync.resetLocalDriveFileLinks().catch((err) => window.PVRegistro.scrivi('Sincronizzazione', err));
        }
        await saveSettings();
        A.populateSettingsForm({ forza: true });
        A.setupAutoSyncScheduler();
        $('s-invite-code-input').value = '';
        if (Accesso.inSospeso()) { Accesso.collega(prima); return; }
        showToast('Codice accettato. Scarico i dati del team…', 'success');
        await A.runDriveSyncFlow({ forcedEngine: cfg.syncEngine, silent: false, checkMetaFirst: false });
      } catch (err) { showToast(err.message, 'error'); }
    });

    // Salva cartella, indirizzo e chiave, prova che rispondano e, la prima volta, scarica subito i dati
    $('btn-test-bridge').addEventListener('click', async () => {
      const b = $('btn-test-bridge');
      const primaVolta = !DriveSync.isConfigured(state.settings);
      const manca = !DriveSync.parseFolderId($('s-drive-folder-url').value) ? ['s-drive-folder-url', 'Manca il link della cartella di Drive.']
        : !/^https:\/\/script\.google\.com\//.test($('s-bridge-url').value.trim()) ? ['s-bridge-url', 'Manca l\'indirizzo dello script: comincia con https://script.google.com.']
          : !$('s-bridge-secret').value.trim() ? ['s-bridge-secret', 'Manca la chiave dello script.'] : null;
      if (manca) { showToast(manca[1], 'error'); $(manca[0]).focus(); return; }
      A.readSyncFieldsIntoSettings();
      state.settings.syncEngine = 'bridge';
      await saveSettings();
      A.populateSettingsForm({ forza: true });
      A.setupAutoSyncScheduler();
      b.disabled = true;
      try {
        A.setSyncProgress('Provo il collegamento…', 40);
        const res = await DriveSync.testBridge(state.settings);
        A.setSyncProgress(`Collegato alla cartella "${res.folderName}".`, 100);
        setTimeout(() => { $('sync-progress-wrap').classList.add('hidden'); A.statiImpostazioni(); }, 1800);
        const bInfo = DriveSync.describeBridgeInfo(res);
        A.renderBridgeVersionStatus(bInfo);
        Accesso.dopoSync(bInfo).catch((err) => console.warn('[PartVault] Chiave del dispositivo:', err));
        showToast(`Collegato alla cartella "${res.folderName}".${bInfo.upToDate ? '' : ` C'è uno script più recente, il ${bInfo.requiredVersion}: copialo da qui e pubblicalo.`}`, bInfo.upToDate ? 'success' : 'info');
        if (primaVolta) await A.runDriveSyncFlow({ forcedEngine: 'bridge', silent: true, checkMetaFirst: false });
      } catch (err) {
        A.setSyncProgress('Errore: ' + err.message, null);
        showToast(err.message, 'error');
      } finally { b.disabled = false; A.statiImpostazioni(); }
    });

    if ($('btn-rebuild-revisions')) {
      $('btn-rebuild-revisions').addEventListener('click', () => { A.rebuildRevisionsFromDrive().catch((err) => showToast(err.message || String(err), 'error')); });
    }
    if ($('s-device-label')) {
      $('s-device-label').addEventListener('change', () => {
        const v = $('s-device-label').value.replace(/[\r\n]+/g, ' ').trim().slice(0, 40);
        try {
          if (v) localStorage.setItem('pv_device_label', v);
          else localStorage.removeItem('pv_device_label');
        } catch (e) {}
        $('s-device-label').value = getDeviceLabel();
        if (DriveSync.isDeviceKey(state.settings.bridgeSecret)) DriveSync.renameDevice(state.settings, getDeviceLabel()).catch((err) => console.warn('[PartVault] Nome del dispositivo non inviato:', err.message));
        A.statiImpostazioni();
      });
    }
    if ($('btn-show-relabels')) {
      $('btn-show-relabels').addEventListener('click', () => { A.showRelabelNotices(true).catch((err) => window.PVRegistro.scrivi('Etichette', err)); });
    }

    $('btn-run-bridge-sync').addEventListener('click', () => A.runDriveSyncFlow({ forcedEngine: 'bridge', silent: false, checkMetaFirst: false }));
  }

  function eventiPreferenze() {
    // Settings: General, Security, Backup
    if ($('btn-upload-logo') && $('s-logo-input')) {
      $('btn-upload-logo').addEventListener('click', () => $('s-logo-input').click());
      $('s-logo-input').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (f) await processAndSaveCustomLogo(f);
      });
    }
    if ($('btn-reset-logo')) {
      $('btn-reset-logo').addEventListener('click', async () => {
        state.settings.customLogo = '';
        state.settings.customLogoUpdatedAt = new Date().toISOString();
        await saveSettings();
        applyThemeAndBrand();
        await markPendingSync();
        A.segnaSalvato($('btn-upload-logo'));
      });
    }

    if ($('btn-test-gemini')) {
      $('btn-test-gemini').addEventListener('click', async () => {
        const key = ($('s-gemini-api-key') && $('s-gemini-api-key').value.trim()) || '';
        const model = 'gemini-3.8-flash';
        if (!key) {
          if (DriveSync.hasBridgeConfigured && DriveSync.hasBridgeConfigured(state.settings)) {
            const btn = $('btn-test-gemini');
            const stEl = $('s-gemini-status');
            btn.disabled = true;
            btn.textContent = 'Provo…';
            try {
              const pingRes = await DriveSync.testBridge(state.settings);
              state.settings.geminiModel = model;
              await saveSettings();
              if (pingRes && pingRes.geminiEnabled) {
                if (stEl) stEl.textContent = 'Attivo per tutto il team: la chiave sta nello script Google.';
                showToast('Gemini attivo per tutto il team.', 'success');
              } else {
                if (stEl) stEl.textContent = 'Script Google collegato, ma GEMINI_API_KEY non è ancora impostata.';
                showToast('Imposta GEMINI_API_KEY nelle proprietà dello script Google e pubblica una nuova versione.', 'info');
              }
            } catch (err) {
              showToast('Errore test Bridge Team: ' + (err && err.message ? err.message : String(err)), 'error');
            } finally {
              btn.disabled = false;
              btn.textContent = 'Prova la chiave';
            }
            return;
          }
          showToast('Inserisci la chiave API Gemini qui oppure configurala nel Bridge Apps Script per tutto il team.', 'error');
          return;
        }
        const btn = $('btn-test-gemini');
        const stEl = $('s-gemini-status');
        btn.disabled = true;
        btn.textContent = 'Provo…';
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify({
              contents: [{ parts: [{ text: 'Rispondi solo OK' }] }],
              generationConfig: { maxOutputTokens: 64, temperature: 0 }
            })
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            const errMsg = (errJson && errJson.error && errJson.error.message) || ('HTTP ' + res.status);
            throw new Error(errMsg);
          }
          state.settings.geminiApiKey = key;
          state.settings.geminiModel = model;
          await saveSettings();
          if (stEl) stEl.textContent = 'Chiave funzionante, salvata su questo dispositivo.';
          showToast('Chiave Gemini funzionante.', 'success');
        } catch (err) {
          if (stEl) stEl.textContent = 'Errore verifica Gemini API: ' + (err && err.message ? err.message : String(err));
          showToast('Verifica Gemini fallita: ' + (err && err.message ? err.message : String(err)), 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Prova la chiave';
        }
      });
    }
  }

  // Per gli altri file
  Object.assign(A, {
    appendPrintBrandBlock, applyThemeAndBrand, controllaCartella, eventiDrive, eventiPreferenze, loadSettings, queueDriveFileDeletions, saveSettings,
    updateSyncStatusUI
  });
})();
