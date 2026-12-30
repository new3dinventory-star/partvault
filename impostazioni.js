/*
 * PartVault Studio — impostazioni: lettura, salvataggio, Drive, preferenze.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, Accesso, DEFAULT_SETTINGS, formatBytes, getDeviceLabel, markPendingSync, renderPrintersSettingsList, showToast
  } = A;

  function switchSettingsTab(tabName = 'general') {
    const valid = ['general', 'printers', 'cloud', 'security'].includes(tabName) ? tabName : 'general';
    state.activeSettingsTab = valid;
    const tabsWrap = $('settings-tabs');
    if (tabsWrap) {
      tabsWrap.querySelectorAll('[data-settings-tab]').forEach((b) => {
        const isAct = b.dataset.settingsTab === valid;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-selected', isAct ? 'true' : 'false');
      });
      requestAnimationFrame(() => A.syncSlidingTabInk(tabsWrap, '.settings-tab-btn.active'));
    }
    const viewEl = $('view-settings');
    if (viewEl) {
      viewEl.querySelectorAll('[data-settings-panel]').forEach((panel) => {
        panel.classList.toggle('hidden', panel.dataset.settingsPanel !== valid);
      });
    }
    if (valid === 'security') Accesso.mostraDispositivi();
  }

  function updateSettingsStatusStrip() {
    const s = state.settings || {};
    const hasCustomStudio = !!(s.companyName && s.companyName.trim() && s.companyName.trim() !== 'PartVault Studio');
    const activePrinters = (state.printers || []).filter((p) => p && !p.deleted);
    const hasDrive = typeof DriveSync !== 'undefined' && DriveSync.isConfigured(s);
    const conPassword = Accesso.protetto();

    const setPill = (id, text, ok) => {
      const el = $(id);
      if (!el) return;
      el.textContent = text;
      el.classList.toggle('is-ok', !!ok);
    };
    setPill('st-pill-studio', hasCustomStudio ? `Studio: ${s.companyName}` : 'Studio: predefinito', hasCustomStudio);
    setPill('st-pill-printers', `Stampanti: ${activePrinters.length}`, activePrinters.length > 0);
    setPill('st-pill-drive', hasDrive ? 'Drive: collegato' : 'Drive: solo locale', hasDrive);
    setPill('st-pill-pin', s.pwd ? 'Password: attiva' : conPassword ? 'PIN: da sostituire' : 'Password: da creare', !!s.pwd);
  }

  function renderOnboardingBanner() {
    const banner = $('onboarding-banner');
    if (!banner) return;
    const s = state.settings || {};
    if (state.clientMode || s.onboardingDismissed === true) {
      banner.classList.add('hidden');
      return;
    }
    const stepStudioDone = !!(s.companyName && s.companyName.trim() && s.companyName.trim() !== 'PartVault Studio');
    const stepPrinterDone = (state.printers || []).some((p) => p && !p.deleted && p.name && p.name !== 'Stampante 3D Standard');
    const stepDriveDone = typeof DriveSync !== 'undefined' && DriveSync.isConfigured(s);
    const doneCount = [stepStudioDone, stepPrinterDone, stepDriveDone].filter(Boolean).length;

    if (doneCount === 3 || (state.parts.length >= 5 && stepDriveDone)) {
      banner.classList.add('hidden');
      return;
    }

    const mark = (id, num, done) => {
      const el = $(id);
      if (!el) return;
      el.classList.toggle('is-done', done);
      const c = el.querySelector('.onb-check');
      if (c) c.textContent = done ? '✓' : String(num);
    };
    mark('onb-step-studio', 1, stepStudioDone);
    mark('onb-step-printer', 2, stepPrinterDone);
    mark('onb-step-drive', 3, stepDriveDone);
    const pt = $('onboarding-progress-txt');
    if (pt) pt.textContent = `${doneCount} / 3 completati`;
    banner.classList.remove('hidden');
  }

  // ---------- Settings, Folder Link Validation & Sync Status ----------
  function validateFolderUrlField() {
    const raw = $('s-drive-folder-url').value.trim();
    const el = $('folder-url-validation');
    if (!raw) {
      el.textContent = '';
      el.className = 'link-status-badge';
      return '';
    }
    const fid = DriveSync.parseFolderId(raw);
    if (fid) {
      el.textContent = `✓ Link cartella valido · ID: ${fid}`;
      el.className = 'link-status-badge ok';
      return fid;
    }
    el.textContent = '✗ Link non riconosciuto. Copia l\'URL dalla barra di Google Drive (es. .../folders/1AbC...)';
    el.className = 'link-status-badge err';
    return '';
  }

  function switchSyncEngineUI() {
    const tabs = $('sync-engine-tabs');
    if (tabs) {
      tabs.querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.engine === 'bridge');
      });
    }
    if ($('sync-panel-bridge')) $('sync-panel-bridge').classList.remove('hidden');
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
      showToast('Logo Studio aggiornato! Visibile in testata, accesso, Side Panel e PDF.', 'success');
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
      $('sync-status-text').textContent = state.settings.syncEngine === 'oauth' ? 'Drive: accedi Google' : 'Drive: completa Bridge';
      $('btn-sync-label').textContent = 'Configura Drive';
    } else {
      $('sync-status-text').textContent = 'Archivio Locale';
      $('btn-sync-label').textContent = 'Sync Google Drive';
    }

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

  function populateSettingsForm() {
    $('s-autosync-enabled').value = String(state.settings.autoSyncEnabled !== false);
    $('s-poll-interval').value = String(state.settings.pollIntervalSeconds ?? 60);
    $('s-drive-folder-url').value = state.settings.driveFolderUrl || '';
    validateFolderUrlField();
    $('s-drive-sync-media').value = DriveSync.normalizeSyncMediaMode(state.settings.syncMedia);
    $('s-bridge-url').value = state.settings.bridgeUrl || '';
    if ($('s-device-label')) $('s-device-label').value = getDeviceLabel();
    $('s-bridge-secret').value = state.settings.bridgeSecret || '';
    switchSyncEngineUI('bridge');

    $('s-company').value = state.settings.companyName || '';
    $('s-operator').value = state.settings.operatorName || '';
    $('s-id-format').value = state.settings.idFormat || 'dec-seq';
    $('s-default-rate').value = state.settings.defaultFilamentRate ?? 22;
    $('s-printer-wear').value = (state.settings.defaultPrinterWear ?? 1.2).toFixed(2);
    $('s-printer-watts').value = state.settings.defaultPrinterWatts ?? 150;
    $('s-energy-rate').value = (state.settings.defaultEnergyRate ?? 0.30).toFixed(2);
    if (!$('s-work-from').options.length) {
      for (let h = 0; h <= 24; h++) {
        if (h < 24) $('s-work-from').add(new Option(`${h}:00`, String(h)));
        if (h > 0) $('s-work-to').add(new Option(`${h}:00`, String(h)));
      }
    }
    $('s-work-from').value = String(state.settings.workFrom ?? 8);
    $('s-work-to').value = String(state.settings.workTo ?? 20);
    $('s-theme').value = ['light', 'dark', 'auto'].includes(state.settings.theme) ? state.settings.theme : 'auto';
    if ($('s-sound-feedback')) $('s-sound-feedback').value = String(state.settings.soundFeedback !== false);
    if ($('s-qr-label-format')) $('s-qr-label-format').value = state.settings.qrLabelFormat || '50x30';
    $('s-compress-photos').value = String(state.settings.compressPhotos !== false);
    $('s-hide-wip-client').value = String(state.settings.hideWipInClientMode !== false);
    if ($('s-gemini-api-key')) $('s-gemini-api-key').value = state.settings.geminiApiKey || '';
    if ($('s-gemini-model')) $('s-gemini-model').value = (typeof DriveSync.normalizeGeminiModel === 'function' ? DriveSync.normalizeGeminiModel(state.settings.geminiModel) : (state.settings.geminiModel || 'gemini-3.5-flash-lite'));
    if ($('s-whatsapp-number')) $('s-whatsapp-number').value = state.settings.whatsappNumber || '';
    if ($('s-catalog-subtitle')) $('s-catalog-subtitle').value = state.settings.catalogSubtitle || '';
    if ($('s-public-catalog-token')) $('s-public-catalog-token').value = state.settings.publicCatalogToken || '';

    Accesso.aggiornaPannello();

    renderPrintersSettingsList();
    $('drive-progress').textContent = state.settings.lastSyncAt
      ? 'Ultimo sync: ' + new Date(state.settings.lastSyncAt).toLocaleString('it-IT')
      : '';
    updateSyncStatusUI();
    updateSettingsStatusStrip();
    refreshStorageQuotaInfo();
  }

  async function refreshStorageQuotaInfo() {
    const box = $('settings-storage-quota');
    if (!box || typeof Platform.getStorageEstimate !== 'function') return;
    const est = await Platform.getStorageEstimate();
    if (!est || !est.quota) {
      box.classList.add('hidden');
      return;
    }
    const pct = Math.min(100, Math.round((est.usage / est.quota) * 1000) / 10);
    const persistLbl = est.persisted === true ? ' · Persistente' : est.persisted === false ? ' · Temporaneo' : '';
    box.textContent = `Spazio dispositivo: ${formatBytes(est.usage)} usati su ${formatBytes(est.quota)} (${pct}%)${persistLbl}`;
    box.classList.remove('hidden');
  }

  function eventiSchedeImpostazioni() {
    const sTabs = $('settings-tabs');
    if (sTabs) {
      sTabs.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-settings-tab]');
        if (b) switchSettingsTab(b.dataset.settingsTab);
      });
    }

    const onb = $('onboarding-banner');
    if (onb) {
      onb.addEventListener('click', (e) => {
        const step = e.target.closest('button[data-onb-tab]');
        if (step) {
          A.switchView('settings');
          switchSettingsTab(step.dataset.onbTab);
        }
      });
    }
    const onbDismiss = $('btn-onboarding-dismiss');
    if (onbDismiss) {
      onbDismiss.addEventListener('click', async () => {
        state.settings.onboardingDismissed = true;
        await saveSettings();
        renderOnboardingBanner();
      });
    }
  }

  function eventiDrive() {
    // Settings: Google Drive Link Sync
    $('s-drive-folder-url').addEventListener('input', validateFolderUrlField);
    $('btn-open-drive-folder').addEventListener('click', () => {
      const fid = DriveSync.parseFolderId($('s-drive-folder-url').value.trim());
      if (fid) window.open(`https://drive.google.com/drive/folders/${fid}`, '_blank', 'noopener');
      else showToast('Incolla prima un link valido di una cartella Google Drive.', 'info');
    });

    $('sync-engine-tabs').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-engine]');
      if (!btn) return;
      state.settings.syncEngine = btn.dataset.engine;
      switchSyncEngineUI(btn.dataset.engine);
      await saveSettings();
    });

    $('btn-copy-apps-script').addEventListener('click', async () => {
      const scriptSrc = typeof DriveSync.buildAppsScriptForSettings === 'function'
        ? DriveSync.buildAppsScriptForSettings(state.settings)
        : DriveSync.APPS_SCRIPT_TEMPLATE;
      await navigator.clipboard.writeText(scriptSrc);
      const hasPinned = !!DriveSync.parseFolderId(state.settings && state.settings.driveFolderUrl);
      showToast(
        hasPinned
          ? 'Script v9.8.0 copiato con ALLOWED_FOLDER_ID precompilato! Incollalo su script.google.com.'
          : 'Script v9.8.0 copiato! Imposta SECRET_KEY e ALLOWED_FOLDER_ID su script.google.com.',
        'success'
      );
    });

    const onAutoSyncSettingChange = async () => {
      state.settings.autoSyncEnabled = $('s-autosync-enabled').value === 'true';
      state.settings.pollIntervalSeconds = parseInt($('s-poll-interval').value, 10) || 0;
      await saveSettings();
      A.setupAutoSyncScheduler();
      showToast(state.settings.autoSyncEnabled ? 'Auto-Sync in background attivato.' : 'Auto-Sync disattivato (solo manuale).', 'info');
    };
    $('s-autosync-enabled').addEventListener('change', onAutoSyncSettingChange);
    $('s-poll-interval').addEventListener('change', onAutoSyncSettingChange);

    $('btn-copy-invite').addEventListener('click', async () => {
      A.readSyncFieldsIntoSettings();
      await saveSettings();
      try {
        const code = DriveSync.encodeTeamInvite(state.settings);
        await navigator.clipboard.writeText(code);
        showToast(DriveSync.isDeviceKey(state.settings.bridgeSecret) ? 'Invito copiato. Chi lo riceve scrive la password del team: mandagliela a parte.' : 'Codice invito copiato: mandalo ai colleghi.', 'success');
      } catch (err) { showToast(err.message, 'error'); }
    });

    $('btn-export-team-config').addEventListener('click', async () => {
      A.readSyncFieldsIntoSettings();
      await saveSettings();
      if (!DriveSync.parseFolderId(state.settings.driveFolderUrl) || !(state.settings.bridgeUrl || '').trim()) {
        showToast('Configura prima link Google Drive e URL Bridge Apps Script.', 'error');
        return;
      }
      if (!state.settings.teamPwdAt) {
        showToast('Prima crea la password del team, qui sopra in Accesso. Serve lo script Google v9.8.0.', 'error');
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
      if (!code) { showToast('Incolla prima un Codice Invito Team (PVTEAM-1-...).', 'info'); return; }
      try {
        const cfg = DriveSync.decodeTeamInvite(code);
        if (!Platform.isExtension && cfg.syncEngine === 'oauth') {
          showToast('Questo codice usa Google OAuth (solo estensione PC). Dal PC passa a Bridge Apps Script e genera un nuovo Codice Invito Team.', 'error');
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
        populateSettingsForm();
        A.setupAutoSyncScheduler();
        $('s-invite-code-input').value = '';
        if (Accesso.inSospeso()) { Accesso.collega(prima); return; }
        showToast('Codice Invito applicato! Sincronizzazione immediata in corso...', 'success');
        await A.runDriveSyncFlow({ forcedEngine: cfg.syncEngine, silent: false, checkMetaFirst: false });
      } catch (err) { showToast(err.message, 'error'); }
    });

    $('btn-save-sync-config').addEventListener('click', async () => {
      A.readSyncFieldsIntoSettings();
      state.settings.syncEngine = 'bridge';
      await saveSettings();
      A.setupAutoSyncScheduler();
      showToast('Configurazione Drive Bridge salvata.', 'success');
    });

    $('btn-test-bridge').addEventListener('click', async () => {
      A.readSyncFieldsIntoSettings();
      state.settings.syncEngine = 'bridge';
      await saveSettings();
      try {
        A.setSyncProgress('Test connessione alla cartella Google Drive...', 40);
        const res = await DriveSync.testBridge(state.settings);
        A.setSyncProgress(`✓ Connesso alla cartella "${res.folderName}"!`, 100);
        setTimeout(() => $('sync-progress-wrap').classList.add('hidden'), 1800);
        const bInfo = DriveSync.describeBridgeInfo(res);
        A.renderBridgeVersionStatus(bInfo);
        Accesso.dopoSync(bInfo).catch((err) => console.warn('[PartVault] Chiave del dispositivo:', err));
        showToast(`Connessione riuscita! Cartella: "${res.folderName}" · Bridge v${bInfo.version}${res.geminiEnabled ? ' · Gemini AI' : ''}${res.publicCatalogEnabled ? ' · Vetrina Clienti' : ''}`, 'success');
        if (!bInfo.upToDate) {
          setTimeout(() => showToast(`Lo script Bridge è alla v${bInfo.version}: copia e pubblica lo script v${bInfo.requiredVersion} ${bInfo.hasSecurityHardening ? 'per usare la password del team' : 'per usare la password del team e "Ricostruisci revisioni da Drive"'}.`, 'info'), 900);
        }
      } catch (err) {
        A.setSyncProgress('Errore: ' + err.message, null);
        showToast(err.message, 'error');
      }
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
        showToast(`Nome dispositivo: ${getDeviceLabel()}`, 'success');
      });
    }
    if ($('btn-show-relabels')) {
      $('btn-show-relabels').addEventListener('click', () => { A.showRelabelNotices(true).catch((err) => window.PVRegistro.scrivi('Etichette', err)); });
    }

    $('btn-run-bridge-sync').addEventListener('click', async () => {
      A.readSyncFieldsIntoSettings();
      state.settings.syncEngine = 'bridge';
      await saveSettings();
      await A.runDriveSyncFlow({ forcedEngine: 'bridge', silent: false, checkMetaFirst: false });
    });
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
        showToast('Logo predefinito PartVault ripristinato.', 'info');
      });
    }

    $('btn-save-general').addEventListener('click', async () => {
      state.settings.companyName = $('s-company').value.trim() || 'PartVault Studio';
      state.settings.operatorName = $('s-operator').value.trim() || 'Operatore';
      state.settings.idFormat = $('s-id-format').value;
      const wearVal = parseFloat($('s-printer-wear').value);
      const wattsVal = parseFloat($('s-printer-watts').value);
      const energyVal = parseFloat($('s-energy-rate').value);
      const daOra = Number($('s-work-from').value);
      const aOra = Number($('s-work-to').value);
      if (daOra >= aOra) { showToast('L\'orario di officina deve finire dopo l\'inizio.', 'error'); $('s-work-to').focus(); return; }
      state.settings.workFrom = daOra;
      state.settings.workTo = aOra;
      state.settings.defaultFilamentRate = parseFloat($('s-default-rate').value) || 22;
      state.settings.defaultPrinterWear = !isNaN(wearVal) && wearVal >= 0 ? wearVal : 1.2;
      state.settings.defaultPrinterWatts = !isNaN(wattsVal) && wattsVal >= 0 ? wattsVal : 150;
      state.settings.defaultEnergyRate = !isNaN(energyVal) && energyVal >= 0 ? energyVal : 0.30;
      state.settings.theme = $('s-theme').value;
      if ($('s-qr-label-format')) state.settings.qrLabelFormat = $('s-qr-label-format').value || '50x30';
      state.settings.compressPhotos = $('s-compress-photos').value === 'true';
      state.settings.hideWipInClientMode = $('s-hide-wip-client').value === 'true';
      if ($('s-sound-feedback')) state.settings.soundFeedback = $('s-sound-feedback').value === 'true';
      if ($('s-gemini-api-key')) state.settings.geminiApiKey = $('s-gemini-api-key').value.trim();
      if ($('s-gemini-model')) state.settings.geminiModel = (typeof DriveSync.normalizeGeminiModel === 'function' ? DriveSync.normalizeGeminiModel($('s-gemini-model').value) : ($('s-gemini-model').value || 'gemini-3.5-flash-lite'));
      if ($('s-whatsapp-number')) state.settings.whatsappNumber = $('s-whatsapp-number').value.trim();
      if ($('s-catalog-subtitle')) state.settings.catalogSubtitle = $('s-catalog-subtitle').value.trim();
      if ($('s-public-catalog-token')) state.settings.publicCatalogToken = $('s-public-catalog-token').value.trim();
      state.settings.studioSettingsUpdatedAt = new Date().toISOString();
      await saveSettings();
      await markPendingSync();
      A.pvNotify(); // tariffe e orari cambiano anche i conti in Dashboard e Ordini
      showToast('Preferenze e tariffe salvate e sincronizzate con il team.', 'success');
    });

    if ($('btn-test-gemini')) {
      $('btn-test-gemini').addEventListener('click', async () => {
        const key = ($('s-gemini-api-key') && $('s-gemini-api-key').value.trim()) || '';
        const model = 'gemini-3.8-flash';
        if (!key) {
          if (DriveSync.hasBridgeConfigured && DriveSync.hasBridgeConfigured(state.settings)) {
            const btn = $('btn-test-gemini');
            const stEl = $('s-gemini-status');
            btn.disabled = true;
            btn.textContent = 'Verifica Team…';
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
        btn.textContent = 'Verifica…';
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
    appendPrintBrandBlock, applyThemeAndBrand, eventiDrive, eventiPreferenze, eventiSchedeImpostazioni, loadSettings, populateSettingsForm,
    queueDriveFileDeletions, renderOnboardingBanner, saveSettings, switchSettingsTab, updateSettingsStatusStrip, updateSyncStatusUI
  });
})();
