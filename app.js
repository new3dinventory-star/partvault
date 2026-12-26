// PartVault v4.3 — Etichette Termiche, Chrome Side Panel, Affidabilità Filamenti A-F & Audit Fix & Full 3D Workshop Suite (MV3 CSP Compliant)
// - Auto-import .3mf (peso, tempo stampa, materiale, dimensioni, anteprima)
// - Viewer 3D interattivo offline (.stl & .3mf via WebGL nativo)
// - Preventivatore Cliente con Quantità, Sconto % e Consegna (NO IVA)
// - Costo Produzione Reale (Materiale + Macchina/Corrente + Ferramenta + Manodopera)
// - Etichette Magazzino A4 con QR Code offline SVG
// - Storico Revisioni (Rev. A, Rev. B...) + Stock Magazzino con stepper rapido +/-
// - Auto-Sync Google Drive (Foto/File/Asset) + Auto-Delete Drive + Zero-Setup team_config.js

(() => {
  'use strict';

  // v9.3.2: unione per id + tombstone + rinumerazione revisioni (funzioni pure in sync_merge.js)
  const SyncMerge = window.PVSyncMerge;
  const ATT = window.PVAttrezzi; // su quali attrezzi va bene un ricambio
  const PZ = window.PVPiatti;    // piatti, orari e stampe fallite

  function newRevisionId() {
    const arr = new Uint8Array(8);
    crypto.getRandomValues(arr);
    return 'rv_' + Date.now().toString(36) + '_' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Nome leggibile del dispositivo (salvato solo in locale) usato nella nota "creata su [dispositivo]"
  function getDeviceLabel() {
    try {
      let v = localStorage.getItem('pv_device_label');
      if (v && v.trim()) return v.trim();
      const ua = navigator.userAgent || '';
      let kind = 'PC';
      if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) kind = 'iPad';
      else if (/iPhone/i.test(ua)) kind = 'iPhone';
      else if (/Android/i.test(ua)) kind = /Mobile/i.test(ua) ? 'Android' : 'Tablet Android';
      else if (/Mac/i.test(ua)) kind = 'Mac';
      else if (/Windows/i.test(ua)) kind = 'PC Windows';
      else if (/Linux/i.test(ua)) kind = 'PC Linux';
      v = kind + ' ' + Math.random().toString(36).slice(2, 6).toUpperCase();
      localStorage.setItem('pv_device_label', v);
      return v;
    } catch (e) {
      return 'Dispositivo';
    }
  }

  function createPanattaOnlyTaxonomy() {
    return {
      version: 4,
      brands: [{ code: 'PAN', name: 'Panatta', models: [] }],
      materials: []
    };
  }

  const DEFAULT_SETTINGS = {
    companyName: 'PartVault Studio',
    operatorName: 'Operatore Officina',
    idFormat: 'dec-seq',
    defaultFilamentRate: 22,
    defaultPrinterWear: 1.2,
    defaultPrinterWatts: 150,
    defaultEnergyRate: 0.30,
    workFrom: 8, // quando in officina c'è qualcuno per cambiare piatto
    workTo: 20,
    theme: 'auto',
    soundFeedback: true,
    qrLabelFormat: '50x30',
    viewer3dBg: 'studio-dark',
    density: 'comfortable',
    sidebarCollapsed: false,
    preferredCatalogView: 'grid',
    preferredSortBy: 'updated-desc',
    compressPhotos: true,
    hideWipInClientMode: true,
    geminiApiKey: '',
    geminiModel: 'gemini-3.5-flash-lite',
    whatsappNumber: '',
    catalogSubtitle: '',
    publicCatalogToken: '',
    lockOnStartup: true,
    autoLockMinutes: 0,
    pinHash: '',
    pinUpdatedAt: '',
    studioSettingsUpdatedAt: '',
    syncEngine: 'bridge',
    driveFolderUrl: '',
    bridgeUrl: '',
    bridgeSecret: '',
    driveClientId: '',
    syncMedia: Platform.isExtension ? 'all' : 'cover',
    autoSyncEnabled: true,
    pollIntervalSeconds: 60,
    sheetsAutoSync: true,
    sheetsSpreadsheetId: '',
    sheetsLastSyncAt: null,
    lastSyncAt: null,
    lastRemoteModifiedTime: '',
    hasPendingSync: false
  };

  // ---------- Feedback Sonoro & Aptico Officina (v5.5.0) ----------
  let _audioCtx = null;
  function playWorkshopBeep(kind = 'ok') {
    try { if (navigator.vibrate) navigator.vibrate(kind === 'warn' ? [18, 40, 18] : 9); } catch { /* ignore */ }
    if (state.settings && state.settings.soundFeedback === false) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!_audioCtx) _audioCtx = new AC();
      if (_audioCtx.state === 'suspended') _audioCtx.resume().catch(() => {});
      const now = _audioCtx.currentTime;
      const osc = _audioCtx.createOscillator();
      const gain = _audioCtx.createGain();
      osc.type = 'sine';
      const freq = kind === 'warn' ? 320 : kind === 'step' ? 680 : 880;
      osc.frequency.setValueAtTime(freq, now);
      if (kind === 'ok') osc.frequency.exponentialRampToValueAtTime(1180, now + 0.08);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.07, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'warn' ? 0.18 : 0.11));
      osc.connect(gain);
      gain.connect(_audioCtx.destination);
      osc.start(now);
      osc.stop(now + (kind === 'warn' ? 0.19 : 0.12));
    } catch { /* ignore */ }
  }
  window.PVWorkshopFeedback = { beep: playWorkshopBeep };

  const state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    taxonomy: createPanattaOnlyTaxonomy(),
    parts: [],
    filaments: [],
    printers: [],
    printQueue: [],
    kitTemplates: [],
    bundleDraftItems: [],
    expandedBundles: {},
    editingPrinterId: null,
    selectedCatalogPartId: null,
    editorActiveTab: 'general',
    allFiles: [],
    filesMetaDirty: true,
    photoUrlCache: new Map(),
    photoUrlInFlight: new Map(),
    selectedQuoteIds: new Set(),
    quoteDraftItems: [], // { partId, qty, unitPrice, listino }
    moduli: {}, // valori delle finestre appena aperte
    codiciChiusi: new Set(), // codici di schede eliminate o spostate: non si riusano
    activeView: 'dashboard',
    // Catalog filters
    search: '',
    statusFilter: 'all',
    brandFilter: '',
    modelFilter: '',
    sortBy: 'updated-desc',
    viewMode: 'grid',
    // Filament Library filters & editor state
    filTypeFilter: '',
    filModelFilter: '',
    filColorFilter: '',
    filGradeFilter: '',
    filLocationFilter: '',
    editingFilGrade: '',
    pendingLabelPrint: null,
    editorFilColorFilter: '',
    queueFilColorFilter: '',
    smdbColorFilter: null,
    filAvailabilityFilter: 'all',
    filSortBy: 'code-asc',
    filViewMode: 'grid',
    editingFilamentId: null,
    filCodeManuallyEdited: false,
    quickAddFilamentFromEditor: false,
    // Print Job Queue filters & editor state
    queueStatusFilter: 'active',
    queuePrinterFilter: '',
    queuePriorityFilter: '',
    queueSortBy: 'priority',
    queueViewMode: (function () { try { const v = localStorage.getItem('pv_queue_view'); return ['board', 'clients', 'table'].includes(v) ? v : 'board'; } catch { return 'board'; } })(),
    editingJobId: null,
    // Revision attachment filter
    showArchivedFiles: true,
    // v3.6: 3D Viewer active part, Maintenance Banner & Command Palette
    viewer3dPartId: null,
    viewer3dFilename: '',
    maintBannerDismissed: false,
    cmdPaletteItems: [],
    cmdPaletteIndex: 0,
    tempLightboxUrl: null,
    savingEditor: false,
    weighContext: null,
    // Asset DB filters
    assetMode: 'bundles',
    assetView: 'gallery',
    assetTypeFilter: 'all',
    assetBrandFilter: '',
    assetSyncFilter: 'all',
    // Security & client mode
    clientMode: false,
    lockPurpose: 'startup',
    // Editor state
    editingPartId: null,
    editorDirty: false,
    editorPhotos: [],
    editorAttachments: [],
    editorAssets: [],
    editorCompat: [],
    editorMisure: null,
    editorRevision: 'Rev. A',
    editorRevisionHistory: [],
    deletedFileIds: [],
    deletedFileMeta: [],
    pendingDriveDeletions: [],
    currentBundlePartId: null,
    currentClientPart: null,
    tabPickerTargetInputId: null,
    importMode: 'merge',
    lastActivity: Date.now(),
    teamConfigApplied: false,
    syncInFlight: false,
    syncQueuedAfterFlight: false,
    mediaQueueActive: false,
    autoPushTimer: null,
    pollTimerId: null,
    lastVisibilityCheckAt: 0
  };

  let brandCombo = null;
  let modelCombo = null;
  let ancheMarca = null;
  let ancheModello = null;
  let costiPrima = null; // corrente e usura calcolate con i valori di adesso
  let materialCombo = null;
  let confirmResolver = null;

  const $ = (id) => document.getElementById(id);
  const pvBroadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('partvault_sync_v1') : null;

  function broadcastDataChanged(reason = 'update') {
    try { if (pvBroadcast) pvBroadcast.postMessage({ type: 'pv-data-changed', reason, at: Date.now() }); } catch { /* ignore */ }
  }

  let ignoreSelfStorageUntil = 0;
  function markSelfStorageWrite() {
    ignoreSelfStorageUntil = Date.now() + 450;
  }

  function setExtensionSessionUnlocked(flag) {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
        chrome.storage.session.set({ pv_unlocked: !!flag });
      }
    } catch { /* ignore */ }
  }

  async function isExtensionSessionUnlocked() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
      return new Promise((resolve) => {
        chrome.storage.session.get(['pv_unlocked'], (res) => {
          if (chrome.runtime && chrome.runtime.lastError) { resolve(false); return; }
          resolve(!!(res && res.pv_unlocked));
        });
      });
    }
    return false;
  }

  // ---------- Utility Helpers ----------
  function showToast(msg, type = 'info', action = null) {
    const box = $('toast-container');
    const duration = action ? 6500 : 3800;
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' error' : type === 'success' ? ' success' : '');
    el.style.setProperty('--toast-ms', `${duration}ms`);

    const txt = document.createElement('span');
    txt.textContent = msg;
    el.appendChild(txt);

    let dismissTimer = null;
    let remainingMs = duration;
    let startedAt = Date.now();

    const dismiss = () => {
      if (!el.parentNode || el.classList.contains('is-leaving')) return;
      if (dismissTimer) { clearTimeout(dismissTimer); dismissTimer = null; }
      el.classList.add('is-leaving');
      setTimeout(() => { if (el.parentNode) el.remove(); }, 230);
    };

    if (action && action.label && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action-btn';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        dismiss();
        action.onClick();
      });
      el.appendChild(btn);
    }

    const bar = document.createElement('span');
    bar.className = 'toast-progress';
    bar.setAttribute('aria-hidden', 'true');
    el.appendChild(bar);

    const scheduleDismiss = (ms) => {
      startedAt = Date.now();
      dismissTimer = setTimeout(dismiss, Math.max(250, ms));
    };

    el.addEventListener('mouseenter', () => {
      if (dismissTimer) {
        clearTimeout(dismissTimer);
        dismissTimer = null;
        remainingMs = Math.max(400, remainingMs - (Date.now() - startedAt));
      }
    });
    el.addEventListener('mouseleave', () => {
      if (!el.classList.contains('is-leaving')) scheduleDismiss(remainingMs);
    });

    box.appendChild(el);
    scheduleDismiss(remainingMs);
  }

  function showConfirm({ title = 'Conferma', message = 'Procedere?', okText = 'Conferma', danger = true, hideCancel = false, cancelText = 'Annulla' }) {
    return new Promise((resolve) => {
      confirmResolver = resolve;
      $('confirm-title').textContent = title;
      $('confirm-message').textContent = message;
      $('confirm-cancel-btn').classList.toggle('hidden', !!hideCancel);
      $('confirm-cancel-btn').textContent = cancelText || 'Annulla';
      const okBtn = $('confirm-ok-btn');
      okBtn.textContent = okText;
      okBtn.className = danger ? 'btn btn-danger btn-sm' : 'btn btn-primary btn-sm';
      openModal('confirm-modal');
      setTimeout(() => okBtn.focus(), 30);
    });
  }

  function resolveConfirm(answer) {
    closeModal('confirm-modal');
    if (confirmResolver) {
      const fn = confirmResolver;
      confirmResolver = null;
      fn(answer);
    }
  }

  function formatMoney(val) {
    if (val === '' || val === null || val === undefined || isNaN(Number(val))) return '—';
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(Number(val));
  }

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function formatPrintTime(totalMinutes) {
    const mins = parseInt(totalMinutes, 10);
    if (!mins || isNaN(mins) || mins <= 0) return '';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
  }

  function parseEditorPrintMinutes() {
    const h = Math.max(0, parseInt($('f-print-h').value || '0', 10) || 0);
    const m = Math.max(0, parseInt($('f-print-m').value || '0', 10) || 0);
    return h * 60 + m;
  }

  function normalizePrintTimeInputs() {
    const total = parseEditorPrintMinutes();
    if (total <= 0) return;
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (parseInt($('f-print-m').value || '0', 10) >= 60) {
      $('f-print-h').value = String(h);
      $('f-print-m').value = String(m);
    }
  }

  function sanitizeExternalUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^(javascript|data|vbscript|file):/i.test(s)) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return 'https://' + s;
    return '';
  }

  // Marca e modello in una riga. Cercando per un altro attrezzo, è quello a comparire per primo.
  function scriviAttrezzo(el, part) {
    const { primo, altri } = ATT.inTesta(part, state.brandFilter, state.modelFilter);
    el.textContent = primo ? ATT.nome(primo, ' · ') : '';
    if (!altri.length) return;
    const piu = document.createElement('span');
    piu.className = 'att-piu';
    piu.textContent = `+${altri.length}`;
    piu.title = `Va bene anche per ${ATT.testo(altri)}`;
    piu.setAttribute('aria-label', piu.title);
    el.append(' ', piu);
  }

  function getPartMaterial(part) {
    return (part.recommendedMaterial || part.material || '').trim();
  }

  // Tempo da mostrare per un pezzo: quello scritto nella scheda o, se c'è solo il piatto pieno, la sua parte
  function tempoPezzo(part) {
    return part.printTime || formatPrintTime(part.printTimeMinutes) || formatPrintTime(Math.round(PZ.perPezzo(part)));
  }

  function getPartTotalProductionCost(part) {
    const hasSplit = (part.powerCost !== '' && part.powerCost !== null && part.powerCost !== undefined) ||
                     (part.wearCost !== '' && part.wearCost !== null && part.wearCost !== undefined);
    const fields = hasSplit
      ? [part.cost, part.powerCost, part.wearCost, part.hardwareCost, part.laborCost]
      : [part.cost, part.machineCost, part.hardwareCost, part.laborCost];
    const nums = fields.filter((v) => v !== '' && v !== null && v !== undefined && !isNaN(Number(v))).map(Number);
    if (nums.length === 0) return null;
    return Number(nums.reduce((a, b) => a + b, 0).toFixed(2));
  }

  function getActiveFilaments() {
    return (state.filaments || []).filter((f) => f && !f.deleted);
  }

  function findFilamentById(filId) {
    if (!filId) return null;
    return getActiveFilaments().find((f) => f.id === filId) || null;
  }

  const FILAMENT_AVAILABILITY_STATES = ['Disponibile', 'In esaurimento', 'Esaurito', 'In ordine'];

  function normalizeFilamentAvailability(val) {
    return FILAMENT_AVAILABILITY_STATES.includes(val) ? val : 'Disponibile';
  }

  function nextFilamentAvailability(cur) {
    const idx = FILAMENT_AVAILABILITY_STATES.indexOf(normalizeFilamentAvailability(cur));
    return FILAMENT_AVAILABILITY_STATES[(idx + 1) % FILAMENT_AVAILABILITY_STATES.length];
  }

  function filamentAvailabilityBadgeClass(avail) {
    const st = normalizeFilamentAvailability(avail);
    if (st === 'In esaurimento') return 'fstatus-badge fstatus-esaurimento';
    if (st === 'Esaurito') return 'fstatus-badge fstatus-esaurito';
    if (st === 'In ordine') return 'fstatus-badge fstatus-ordine';
    return 'fstatus-badge fstatus-disponibile';
  }

  function displayProjectStatus(status) {
    if (status === 'Da sistemare') return 'In revisione';
    return status || 'Definitivo';
  }

  function filamentToken(raw, maxLen = 3, fallback = 'GEN') {
    const norm = String(raw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/\+/g, 'P')
      .replace(/[^A-Z0-9\s]/g, ' ')
      .trim();
    if (!norm) return fallback;
    const compact = norm.replace(/\s+/g, '');
    return compact.slice(0, maxLen) || fallback;
  }

  function generateFilamentCode(model, type, colorName, excludeId = null) {
    const mTok = filamentToken(model, 3, 'MOD');
    const tTok = filamentToken(type, 6, 'TIP');
    const cTok = filamentToken(colorName, 3, 'COL');
    const base = `${mTok}-${tTok}-${cTok}`;
    const used = new Set(
      getActiveFilaments()
        .filter((f) => f.id !== excludeId)
        .map((f) => String(f.code || '').toUpperCase())
    );
    if (!used.has(base)) return base;
    for (let n = 2; n <= 99; n++) {
      const cand = `${base}-${String(n).padStart(2, '0')}`;
      if (!used.has(cand)) return cand;
    }
    return `${base}-${Math.floor(10 + Math.random() * 89)}`;
  }

  function renderFilamentAvailabilityAlert(el, filId) {
    if (!el) return;
    const f = findFilamentById(filId);
    const g = f ? getFilamentGroupOf(filId) : null;
    if (!f || !g || (g.level === 'ok' && !g.ordered)) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    const cls = g.level === 'err' ? 'err' : g.level === 'warn' ? 'warn' : 'info';
    el.className = 'fil-avail-alert ' + cls;
    el.innerHTML = '';

    const msg = document.createElement('span');
    const nSp = g.active > 1 ? ` su ${g.active} bobine` : '';
    msg.textContent = g.level === 'err'
      ? `Attenzione: filamento ${g.code} FINITO (nessuna bobina con filamento residuo).`
      : g.level === 'warn'
        ? `Scorta ridotta: filamento ${g.code}, restano ${Math.round(g.remaining)} g${nSp}.`
        : `Filamento ${g.code}: bobine in ordine (in arrivo).`;
    el.appendChild(msg);

    const safeUrl = g.purchaseUrl || sanitizeExternalUrl(f.purchaseUrl);
    if (safeUrl && g.level !== 'ok') {
      const a = document.createElement('a');
      a.href = safeUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'btn-restock-link urgent';
      a.textContent = 'Riordina ↗';
      el.appendChild(a);
    }
  }

  function getFilamentSpoolMetrics(f) {
    const initRaw = f && f.initialGrams !== undefined && f.initialGrams !== '' && f.initialGrams !== null
      ? Number(f.initialGrams) : 1000;
    const initial = (!isNaN(initRaw) && initRaw > 0) ? initRaw : 1000;
    const threshRaw = f && f.lowThresholdGrams !== undefined && f.lowThresholdGrams !== '' && f.lowThresholdGrams !== null
      ? Number(f.lowThresholdGrams) : 150;
    const threshold = (!isNaN(threshRaw) && threshRaw >= 0) ? threshRaw : 150;

    let remaining;
    if (f && f.remainingGrams !== undefined && f.remainingGrams !== '' && f.remainingGrams !== null && !isNaN(Number(f.remainingGrams))) {
      remaining = Math.max(0, Number(f.remainingGrams));
    } else {
      const st = normalizeFilamentAvailability(f && f.availability);
      remaining = st === 'Esaurito' ? 0 : st === 'In esaurimento' ? Math.min(threshold, initial) : initial;
    }

    const tareRaw = f && f.tareGrams !== undefined && f.tareGrams !== '' && f.tareGrams !== null
      ? Number(f.tareGrams) : null;
    const tare = (tareRaw !== null && !isNaN(tareRaw) && tareRaw >= 0) ? Math.round(tareRaw) : null;
    const pct = Math.max(0, Math.min(100, Math.round((remaining / initial) * 100)));
    const level = remaining <= 0 ? 'err' : (remaining <= threshold ? 'warn' : 'ok');
    return { initial, remaining: Math.round(remaining * 10) / 10, threshold, tare, pct, level };
  }

  // ---------- v9.3.18 Filamenti raggruppati: FILAMENTO (marca + materiale + colore) → BOBINE ----------
  // Ogni record di state.filaments resta una bobina fisica (dati, sync, QR, pesata, barcode e
  // riconoscimento invariati). Il "filamento" si ricava raggruppando le bobine uguali: così
  // dispositivi non aggiornati continuano a funzionare e non serve migrare i dati.
  function normFilKeyPart(v) {
    return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function filamentGroupKey(f) {
    if (!f) return '';
    return [normFilKeyPart(f.model), normFilKeyPart(f.type), normFilKeyPart(f.colorName) || normFilKeyPart(f.colorHex)].join('|');
  }

  function filamentBaseCode(code) {
    return String(code || '').replace(/-\d{2}$/, '');
  }

  const SPOOL_STATE_RANK = { 'in-uso': 0, 'aperta': 1, 'sigillata': 2, 'esaurita': 3 };
  const SPOOL_STATE_LABEL = { 'in-uso': 'In uso', 'aperta': 'Aperta', 'sigillata': 'Sigillata', 'esaurita': 'Finita' };

  function filamentSpoolState(f, m = null) {
    const met = m || getFilamentSpoolMetrics(f);
    if (met.remaining <= 0) return 'esaurita';
    if (f.inUse) return 'in-uso';
    if (met.remaining < met.initial - 0.5) return 'aperta';
    return 'sigillata';
  }

  function buildFilamentGroups(spools) {
    const map = new Map();
    for (const f of spools || []) {
      if (!f) continue;
      const k = filamentGroupKey(f);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(f);
    }
    const groups = [];
    for (const [key, list] of map) {
      const rows = list.map((f) => {
        const m = getFilamentSpoolMetrics(f);
        return { f, m, state: filamentSpoolState(f, m) };
      });
      rows.sort((a, b) => (SPOOL_STATE_RANK[a.state] - SPOOL_STATE_RANK[b.state])
        || (a.state === 'aperta' ? a.m.remaining - b.m.remaining : 0)
        || String(a.f.code || '').localeCompare(String(b.f.code || ''), 'it'));
      const rep = (rows.find((r) => r.state !== 'esaurita') || rows[0]).f;
      let remaining = 0, initial = 0, threshold = 0, value = 0, priceW = 0, priceSum = 0;
      let sealed = 0, open = 0, empty = 0, ordered = 0;
      const locations = [];
      let purchaseUrl = '';
      for (const r of rows) {
        remaining += r.m.remaining;
        initial += r.m.initial;
        threshold = Math.max(threshold, r.m.threshold);
        const pk = r.f.pricePerKg !== '' && r.f.pricePerKg !== null && r.f.pricePerKg !== undefined && !isNaN(Number(r.f.pricePerKg)) ? Number(r.f.pricePerKg) : null;
        if (pk !== null) {
          value += (r.m.remaining / 1000) * pk;
          priceSum += pk * r.m.initial;
          priceW += r.m.initial;
        }
        if (r.state === 'esaurita') empty++;
        else if (r.state === 'sigillata') sealed++;
        else open++;
        if (normalizeFilamentAvailability(r.f.availability) === 'In ordine') ordered++;
        const loc = String(r.f.location || '').trim();
        if (loc && r.state !== 'esaurita' && !locations.includes(loc)) locations.push(loc);
        if (!purchaseUrl) purchaseUrl = sanitizeExternalUrl(r.f.purchaseUrl) || '';
      }
      remaining = Math.round(remaining * 10) / 10;
      const level = remaining <= 0 ? 'err' : (remaining <= threshold ? 'warn' : 'ok');
      const codes = rows.map((r) => String(r.f.code || '')).filter(Boolean).sort((a, b) => a.length - b.length || a.localeCompare(b));
      groups.push({
        key, rows, rep,
        code: filamentBaseCode(codes[0] || rep.code),
        model: rep.model || '', type: rep.type || '', colorName: rep.colorName || '', colorHex: rep.colorHex || '#6b7280',
        remaining, initial, threshold, level,
        pct: initial > 0 ? Math.max(0, Math.min(100, Math.round((remaining / initial) * 100))) : 0,
        count: rows.length, active: rows.length - empty, sealed, open, empty, ordered,
        inUse: (rows.find((r) => r.state === 'in-uso') || null),
        value: Math.round(value * 100) / 100,
        pricePerKg: priceW > 0 ? Math.round((priceSum / priceW) * 100) / 100 : null,
        purchaseUrl, locations,
        grade: normalizeReliabilityGrade(rep.reliabilityGrade)
      });
    }
    return groups;
  }

  function getFilamentGroups() {
    return buildFilamentGroups(getActiveFilaments());
  }

  // Gruppo a cui appartiene una bobina (anche se quella bobina è stata eliminata: conta il suo filamento)
  function getFilamentGroupOf(filId) {
    if (!filId) return null;
    const f = (state.filaments || []).find((x) => x && x.id === filId);
    if (!f) return null;
    const key = filamentGroupKey(f);
    const spools = getActiveFilaments().filter((x) => filamentGroupKey(x) === key);
    return spools.length ? buildFilamentGroups(spools)[0] : null;
  }

  // Come getFilamentSpoolMetrics, ma sommando tutte le bobine dello stesso filamento
  function getFilamentGroupMetrics(fil) {
    const g = fil ? getFilamentGroupOf(fil.id) : null;
    if (!g) return Object.assign({ code: fil ? fil.code : '', count: 1 }, getFilamentSpoolMetrics(fil));
    return { initial: g.initial, remaining: g.remaining, threshold: g.threshold, tare: null, pct: g.pct, level: g.level, code: g.code, count: g.active || g.count };
  }

  // Ordine di consumo: prima la bobina "in uso" scelta dall'operatore, poi quella collegata,
  // poi le aperte (dalla più vuota) e infine le sigillate. Le bobine finite si saltano.
  function resolveConsumptionOrder(filId) {
    const g = getFilamentGroupOf(filId);
    const own = (state.filaments || []).find((x) => x && x.id === filId && !x.deleted) || null;
    if (!g) return own ? [own] : [];
    const usable = g.rows.filter((r) => r.state !== 'esaurita').map((r) => r.f);
    const out = [];
    const inUse = usable.find((f) => f.inUse);
    if (inUse) out.push(inUse);
    if (own && usable.includes(own) && !out.includes(own)) out.push(own);
    for (const f of usable) if (!out.includes(f)) out.push(f);
    if (!out.length && own) out.push(own);
    return out;
  }

  async function setFilamentSpoolInUse(filId) {
    const f = findFilamentById(filId);
    if (!f) return;
    const key = filamentGroupKey(f);
    const now = new Date().toISOString();
    for (const x of getActiveFilaments()) {
      if (filamentGroupKey(x) !== key) continue;
      const want = x.id === filId;
      if (!!x.inUse !== want) {
        x.inUse = want;
        x.updatedAt = now;
      }
    }
    await saveFilamentsToStorage(true);
    if (state.activeView === 'filaments') renderFilamentsView();
    showToast(`Bobina ${f.code} impostata come "in uso".`, 'success');
  }

  async function loadFilaments() {
    const saved = await Platform.getStorage('filaments_v1', []);
    const list = Array.isArray(saved) ? saved : [];
    for (const f of list) {
      if (!f) continue;
      if (f.initialGrams === undefined) f.initialGrams = 1000;
      if (f.lowThresholdGrams === undefined) f.lowThresholdGrams = 150;
      if (f.remainingGrams === undefined) {
        const st = normalizeFilamentAvailability(f.availability);
        f.remainingGrams = st === 'Esaurito' ? 0 : st === 'In esaurimento' ? 120 : 1000;
      }
    }
    state.filaments = list;
  }

  async function saveFilamentsToStorage(triggerSync = true) {
    markSelfStorageWrite();
    await Platform.setStorage('filaments_v1', state.filaments);
    updateNavCounts();
    refreshFilamentPickerOptions();
    pvNotify();
    if (triggerSync) await markPendingSync();
  }

  // ---------- Multi-Printer Profiles, Build Plate Presets & Fit Check Engine ----------
  const PRINTER_BED_PRESETS = [
    // Camera Chiusa (CoreXY / Enclosed)
    { key: 'bambu-x1c', group: 'Camera Chiusa', name: 'Bambu Lab X1C / X1E / P1S', x: 256, y: 256, z: 256, label: 'Bambu Lab X1C / X1E / P1S (256 × 256 × 256 mm)' },
    { key: 'bambu-h2d', group: 'Camera Chiusa', name: 'Bambu Lab H2D', x: 350, y: 320, z: 325, label: 'Bambu Lab H2D (350 × 320 × 325 mm)' },
    { key: 'prusa-core-one', group: 'Camera Chiusa', name: 'Prusa CORE One', x: 250, y: 220, z: 270, label: 'Prusa CORE One (250 × 220 × 270 mm)' },
    { key: 'creality-k1', group: 'Camera Chiusa', name: 'Creality K1 / K1C', x: 220, y: 220, z: 250, label: 'Creality K1 / K1C (220 × 220 × 250 mm)' },
    { key: 'creality-k1-max', group: 'Camera Chiusa', name: 'Creality K1 Max', x: 300, y: 300, z: 300, label: 'Creality K1 Max (300 × 300 × 300 mm)' },
    { key: 'creality-k2-plus', group: 'Camera Chiusa', name: 'Creality K2 Plus', x: 350, y: 350, z: 350, label: 'Creality K2 Plus (350 × 350 × 350 mm)' },
    { key: 'qidi-q1-pro', group: 'Camera Chiusa', name: 'QIDI Q1 Pro', x: 245, y: 245, z: 240, label: 'QIDI Q1 Pro (245 × 245 × 240 mm)' },
    { key: 'qidi-plus4', group: 'Camera Chiusa', name: 'QIDI Plus4', x: 305, y: 305, z: 280, label: 'QIDI Plus4 (305 × 305 × 280 mm)' },
    { key: 'qidi-xmax3', group: 'Camera Chiusa', name: 'QIDI X-Max 3', x: 325, y: 325, z: 315, label: 'QIDI X-Max 3 (325 × 325 × 315 mm)' },
    { key: 'elegoo-centauri', group: 'Camera Chiusa', name: 'Elegoo Centauri Carbon', x: 256, y: 256, z: 256, label: 'Elegoo Centauri Carbon (256 × 256 × 256 mm)' },
    { key: 'anycubic-kobra-s1', group: 'Camera Chiusa', name: 'Anycubic Kobra S1', x: 250, y: 250, z: 250, label: 'Anycubic Kobra S1 (250 × 250 × 250 mm)' },
    { key: 'flashforge-5m-pro', group: 'Camera Chiusa', name: 'Flashforge Adventurer 5M Pro', x: 220, y: 220, z: 220, label: 'Flashforge Adventurer 5M Pro (220 × 220 × 220 mm)' },
    { key: 'voron-250', group: 'Camera Chiusa', name: 'Voron 2.4 / Trident 250', x: 250, y: 250, z: 250, label: 'Voron 2.4 / Trident 250 (250 × 250 × 250 mm)' },
    { key: 'voron-300', group: 'Camera Chiusa', name: 'Voron 2.4 / Trident 300', x: 300, y: 300, z: 300, label: 'Voron 2.4 / Trident 300 (300 × 300 × 300 mm)' },
    { key: 'voron-350', group: 'Camera Chiusa', name: 'Voron 2.4 / Trident 350', x: 350, y: 350, z: 350, label: 'Voron 2.4 / Trident 350 (350 × 350 × 350 mm)' },
    // Camera Aperta (Bedslinger / Cantilever)
    { key: 'bambu-a1', group: 'Camera Aperta', name: 'Bambu Lab A1 / P1P', x: 256, y: 256, z: 256, label: 'Bambu Lab A1 / P1P (256 × 256 × 256 mm)' },
    { key: 'bambu-a1-mini', group: 'Camera Aperta', name: 'Bambu Lab A1 mini', x: 180, y: 180, z: 180, label: 'Bambu Lab A1 mini (180 × 180 × 180 mm)' },
    { key: 'prusa-mk4', group: 'Camera Aperta', name: 'Prusa MK4 / MK4S / MK3S+', x: 250, y: 210, z: 220, label: 'Prusa MK4 / MK4S / MK3S+ (250 × 210 × 220 mm)' },
    { key: 'prusa-mini', group: 'Camera Aperta', name: 'Prusa MINI+', x: 180, y: 180, z: 180, label: 'Prusa MINI+ (180 × 180 × 180 mm)' },
    { key: 'ender3-v3', group: 'Camera Aperta', name: 'Creality Ender 3 V3 / KE / SE', x: 220, y: 220, z: 250, label: 'Creality Ender 3 V3 / KE / SE (220 × 220 × 250 mm)' },
    { key: 'ender3-s1', group: 'Camera Aperta', name: 'Creality Ender 3 S1 / Pro', x: 220, y: 220, z: 270, label: 'Creality Ender 3 S1 / Pro (220 × 220 × 270 mm)' },
    { key: 'neptune-4', group: 'Camera Aperta', name: 'Elegoo Neptune 4 / 4 Pro', x: 225, y: 225, z: 265, label: 'Elegoo Neptune 4 / 4 Pro (225 × 225 × 265 mm)' },
    { key: 'kobra-3', group: 'Camera Aperta', name: 'Anycubic Kobra 2 / Kobra 3', x: 250, y: 250, z: 260, label: 'Anycubic Kobra 2 / Kobra 3 (250 × 250 × 260 mm)' },
    { key: 'sovol-sv06', group: 'Camera Aperta', name: 'Sovol SV06 / SV07', x: 220, y: 220, z: 250, label: 'Sovol SV06 / SV07 (220 × 220 × 250 mm)' },
    { key: 'artillery-x3', group: 'Camera Aperta', name: 'Artillery Sidewinder X3 Pro', x: 240, y: 240, z: 260, label: 'Artillery Sidewinder X3 Pro (240 × 240 × 260 mm)' },
    // Formato XL / Grande Formato
    { key: 'prusa-xl', group: 'Formato XL / Grande Formato', name: 'Prusa XL', x: 360, y: 360, z: 360, label: 'Prusa XL (360 × 360 × 360 mm)' },
    { key: 'neptune-4-plus', group: 'Formato XL / Grande Formato', name: 'Elegoo Neptune 4 Plus', x: 320, y: 320, z: 385, label: 'Elegoo Neptune 4 Plus (320 × 320 × 385 mm)' },
    { key: 'neptune-4-max', group: 'Formato XL / Grande Formato', name: 'Elegoo Neptune 4 Max', x: 420, y: 420, z: 480, label: 'Elegoo Neptune 4 Max (420 × 420 × 480 mm)' },
    { key: 'kobra-max', group: 'Formato XL / Grande Formato', name: 'Anycubic Kobra 2 Max / 3 Max', x: 420, y: 420, z: 500, label: 'Anycubic Kobra 2 Max / 3 Max (420 × 420 × 500 mm)' },
    { key: 'creality-cr10', group: 'Formato XL / Grande Formato', name: 'Creality CR-10 / Ender 3 Max', x: 300, y: 300, z: 320, label: 'Creality CR-10 / Ender 3 Max (300 × 300 × 320 mm)' },
    { key: 'creality-crm4', group: 'Formato XL / Grande Formato', name: 'Creality CR-M4', x: 450, y: 450, z: 470, label: 'Creality CR-M4 (450 × 450 × 470 mm)' },
    { key: 'sovol-sv08', group: 'Formato XL / Grande Formato', name: 'Sovol SV08', x: 350, y: 350, z: 345, label: 'Sovol SV08 (350 × 350 × 345 mm)' },
    { key: 'artillery-x4-plus', group: 'Formato XL / Grande Formato', name: 'Artillery Sidewinder X4 Plus', x: 300, y: 300, z: 400, label: 'Artillery Sidewinder X4 Plus (300 × 300 × 400 mm)' },
    { key: 'ratrig-400', group: 'Formato XL / Grande Formato', name: 'RatRig V-Core 4 400', x: 400, y: 400, z: 400, label: 'RatRig V-Core 4 400 (400 × 400 × 400 mm)' },
    { key: 'ratrig-500', group: 'Formato XL / Grande Formato', name: 'RatRig V-Core 4 500', x: 500, y: 500, z: 500, label: 'RatRig V-Core 4 500 (500 × 500 × 500 mm)' }
  ];

  function populatePrinterPresetSelect(sel, { includeCustom = true, valuePrefix = '', placeholder = '— Seleziona stampante (opzionale) —' } = {}) {
    if (!sel) return;
    sel.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder;
    sel.appendChild(ph);

    const groups = new Map();
    for (const p of PRINTER_BED_PRESETS) {
      const g = p.group || 'Standard';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(p);
    }
    for (const [gName, list] of groups.entries()) {
      const og = document.createElement('optgroup');
      og.label = gName;
      for (const p of list) {
        const opt = document.createElement('option');
        opt.value = valuePrefix + p.key;
        opt.textContent = p.label;
        og.appendChild(opt);
      }
      sel.appendChild(og);
    }
    if (includeCustom) {
      const oc = document.createElement('option');
      oc.value = 'custom';
      oc.textContent = 'Personalizzato (inserisci X × Y × Z mm)';
      sel.appendChild(oc);
    }
    sel.value = '';
  }

  function inferPrinterBedFromName(name) {
    const n = String(name || '').toLowerCase();
    if (/a1\s*mini|prusa\s*mini|\bmini\b/.test(n)) return { bedX: 180, bedY: 180, bedZ: 180 };
    if (/mk4|mk3|prusa/.test(n) && !/xl/.test(n)) return { bedX: 250, bedY: 210, bedZ: 220 };
    if (/prusa\s*xl|360/.test(n)) return { bedX: 360, bedY: 360, bedZ: 360 };
    if (/h2d|350|voron.*350/.test(n)) return { bedX: 350, bedY: 350, bedZ: 350 };
    if (/k1\s*max|300|cr-10|sidewinder/.test(n)) return { bedX: 300, bedY: 300, bedZ: 300 };
    if (/ender|k1\b|kobra|220/.test(n)) return { bedX: 220, bedY: 220, bedZ: 250 };
    return { bedX: 256, bedY: 256, bedZ: 256 };
  }

  function normalizePrinterBed(pr) {
    if (!pr) return { x: 256, y: 256, z: 256 };
    const inf = inferPrinterBedFromName(pr.name);
    const x = Math.max(50, Math.round(Number(pr.bedX) || inf.bedX));
    const y = Math.max(50, Math.round(Number(pr.bedY) || inf.bedY));
    const z = Math.max(50, Math.round(Number(pr.bedZ) || inf.bedZ));
    return { x, y, z };
  }

  function formatPrinterBed(pr, compact = false) {
    const b = normalizePrinterBed(pr);
    return compact ? `${b.x}×${b.y}×${b.z} mm` : `${b.x} × ${b.y} × ${b.z} mm`;
  }

  function findBedPresetKey(x, y, z) {
    const hit = PRINTER_BED_PRESETS.find((p) => p.x === Number(x) && p.y === Number(y) && p.z === Number(z));
    return hit ? hit.key : 'custom';
  }

  function parseDimensionsString(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const nums = (s.match(/\d+(?:[.,]\d+)?/g) || [])
      .map((n) => parseFloat(n.replace(',', '.')))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length >= 3) {
      return { x: nums[0], y: nums[1], z: nums[2] };
    }
    if (nums.length === 2 && /[øØ]|diam/i.test(s)) {
      return { x: nums[0], y: nums[0], z: nums[1] };
    }
    if (nums.length === 2) {
      return { x: nums[0], y: nums[1], z: 0 };
    }
    return null;
  }

  function checkPartFitsPrinter(dims, pr) {
    if (!dims || !pr) return null;
    const b = normalizePrinterBed(pr);
    const fitNormal = dims.x <= b.x + 0.25 && dims.y <= b.y + 0.25;
    const fitRot = dims.y <= b.x + 0.25 && dims.x <= b.y + 0.25;
    const fitXY = fitNormal || fitRot;
    const fitZ = !dims.z || dims.z <= b.z + 0.25;
    return { fits: fitXY && fitZ, fitXY, fitZ, rotated: !fitNormal && fitRot, bed: b };
  }

  function renderBedFitBadge(el, dims, printerId) {
    if (!el) return;
    const pr = findPrinterById(printerId);
    if (!pr) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    const bedTxt = formatPrinterBed(pr, true);
    if (!dims) {
      el.className = 'bed-fit-badge is-info';
      el.textContent = `Piatto ${pr.name}: ${bedTxt}`;
      el.classList.remove('hidden');
      return;
    }
    const chk = checkPartFitsPrinter(dims, pr);
    const partTxt = dims.z > 0 ? `${dims.x}×${dims.y}×${dims.z} mm` : `${dims.x}×${dims.y} mm`;
    if (chk.fits) {
      el.className = 'bed-fit-badge is-ok';
      el.textContent = chk.rotated
        ? `✓ Entra sul piatto ${pr.name} (${bedTxt}, ruotato 90°)`
        : `✓ Entra sul piatto ${pr.name} (${bedTxt})`;
    } else {
      const alts = getActivePrinters()
        .filter((other) => other.id !== pr.id)
        .filter((other) => {
          const r = checkPartFitsPrinter(dims, other);
          return r && r.fits;
        })
        .map((other) => `${other.name} (${formatPrinterBed(other, true)})`);
      const reason = !chk.fitZ && chk.fitXY ? 'supera altezza Z' : !chk.fitZ ? 'fuori X/Y e Z' : 'fuori area X/Y';
      const altHint = alts.length > 0 ? ` · Compatibile con: ${alts.slice(0, 2).join(', ')}` : '';
      el.className = 'bed-fit-badge is-err';
      el.textContent = `⚠ Fuori piatto ${pr.name} (${bedTxt} · pezzo ${partTxt}, ${reason})${altHint}`;
    }
    el.classList.remove('hidden');
  }

  function createDefaultPrinters() {
    const now = '1970-01-01T00:00:00.000Z';
    return [
      { id: 'prn_bambu_x1c', name: 'Bambu Lab X1C', watts: 160, wearCost: 1.20, bedX: 256, bedY: 256, bedZ: 256, totalPrintMinutes: 0, maintenanceIntervalHours: 300, lastMaintenanceMinutes: 0, isDefault: true, deleted: false, updatedAt: now },
      { id: 'prn_bambu_a1m', name: 'Bambu Lab A1 mini', watts: 110, wearCost: 0.90, bedX: 180, bedY: 180, bedZ: 180, totalPrintMinutes: 0, maintenanceIntervalHours: 250, lastMaintenanceMinutes: 0, isDefault: false, deleted: false, updatedAt: now },
      { id: 'prn_prusa_mk4', name: 'Prusa MK4', watts: 130, wearCost: 1.10, bedX: 250, bedY: 210, bedZ: 220, totalPrintMinutes: 0, maintenanceIntervalHours: 300, lastMaintenanceMinutes: 0, isDefault: false, deleted: false, updatedAt: now }
    ];
  }

  function getPrinterMaintenanceInfo(pr) {
    const totalMins = Math.max(0, Number(pr && pr.totalPrintMinutes) || 0);
    const lastMins = Math.max(0, Number(pr && pr.lastMaintenanceMinutes) || 0);
    const intervalHours = Math.max(0, Number(pr && pr.maintenanceIntervalHours) || 0);
    const sinceMins = Math.max(0, totalMins - lastMins);
    const sinceHours = Math.round((sinceMins / 60) * 10) / 10;
    const totalHours = Math.round((totalMins / 60) * 10) / 10;
    const pct = intervalHours > 0 ? Math.min(100, Math.round((sinceHours / intervalHours) * 100)) : 0;
    const due = intervalHours > 0 && sinceHours >= intervalHours;
    const soon = intervalHours > 0 && !due && sinceHours >= intervalHours * 0.85;
    return { totalMins, lastMins, intervalHours, sinceHours, totalHours, pct, due, soon };
  }

  function renderMaintenanceBanner() {
    const banner = $('maint-reminder-banner');
    if (!banner) return;
    if (state.clientMode || state.maintBannerDismissed) {
      banner.classList.add('hidden');
      return;
    }
    const duePrinters = getActivePrinters()
      .map((pr) => ({ pr, info: getPrinterMaintenanceInfo(pr) }))
      .filter((x) => x.info.due);

    if (duePrinters.length === 0) {
      banner.classList.add('hidden');
      return;
    }
    const summary = duePrinters
      .map((x) => `${x.pr.name} (${x.info.sinceHours} / ${x.info.intervalHours} h)`)
      .join(' · ');
    $('maint-banner-text').textContent = `Promemoria manutenzione ugello / cinghie: ${summary}`;
    banner.classList.remove('hidden');
  }

  function getActivePrinters() {
    return (state.printers || []).filter((p) => p && !p.deleted);
  }

  function findPrinterById(prnId) {
    if (!prnId) return null;
    return getActivePrinters().find((p) => p.id === prnId) || null;
  }

  function getDefaultPrinter() {
    const active = getActivePrinters();
    return active.find((p) => p.isDefault) || active[0] || null;
  }

  async function loadPrinters() {
    const saved = await Platform.getStorage('printers_v1', null);
    if (Array.isArray(saved) && saved.length > 0) {
      for (const pr of saved) {
        if (!pr) continue;
        if (pr.totalPrintMinutes === undefined) pr.totalPrintMinutes = 0;
        if (pr.lastMaintenanceMinutes === undefined) pr.lastMaintenanceMinutes = 0;
        if (pr.maintenanceIntervalHours === undefined) pr.maintenanceIntervalHours = 300;
        if (!pr.bedX || !pr.bedY || !pr.bedZ) {
          const infBed = inferPrinterBedFromName(pr.name);
          pr.bedX = pr.bedX || infBed.bedX;
          pr.bedY = pr.bedY || infBed.bedY;
          pr.bedZ = pr.bedZ || infBed.bedZ;
        }
      }
      state.printers = saved;
    } else {
      state.printers = createDefaultPrinters();
      await Platform.setStorage('printers_v1', state.printers);
    }
  }

  async function savePrintersToStorage(triggerSync = true) {
    markSelfStorageWrite();
    await Platform.setStorage('printers_v1', state.printers);
    refreshPrinterPickerOptions();
    renderPrintersSettingsList();
    renderMaintenanceBanner();
    if (triggerSync) await markPendingSync();
  }

  function refreshPrinterPickerOptions(selectedEditorId = null) {
    const active = getActivePrinters();

    // 1. Part Editor Printer Select
    const edSel = $('f-printer-id');
    if (edSel) {
      const prev = selectedEditorId !== null ? selectedEditorId : edSel.value;
      edSel.innerHTML = '<option value="">— Profilo base Impostazioni —</option>';
      for (const pr of active) {
        const opt = document.createElement('option');
        opt.value = pr.id;
        opt.textContent = `${pr.name} (${formatPrinterBed(pr, true)} · ${pr.watts}W · Usura ${formatMoney(pr.wearCost)})${pr.isDefault ? ' [Predefinita]' : ''}`;
        edSel.appendChild(opt);
      }
      edSel.value = active.some((p) => p.id === prev) ? prev : '';
    }

    // 2. Job Queue Modal Printer Select
    const jqSel = $('jq-printer-id');
    if (jqSel) {
      const prevQ = jqSel.value;
      jqSel.innerHTML = '<option value="">— Qualsiasi stampante —</option>';
      for (const pr of active) {
        const opt = document.createElement('option');
        opt.value = pr.id;
        opt.textContent = `${pr.name} (${formatPrinterBed(pr, true)} · ${pr.watts}W)`;
        jqSel.appendChild(opt);
      }
      jqSel.value = active.some((p) => p.id === prevQ) ? prevQ : '';
    }

    // 2B. Viewer 3D Build Plate Select
    const v3dPlateSel = $('v3d-printer-plate');
    if (v3dPlateSel) {
      const prevP = v3dPlateSel.value;
      v3dPlateSel.innerHTML = '<option value="">Griglia libera (Auto)</option>';
      if (active.length > 0) {
        const grpPrn = document.createElement('optgroup');
        grpPrn.label = 'Le tue stampanti';
        for (const pr of active) {
          const opt = document.createElement('option');
          opt.value = 'prn:' + pr.id;
          opt.textContent = `${pr.name} (${formatPrinterBed(pr, true)})`;
          grpPrn.appendChild(opt);
        }
        v3dPlateSel.appendChild(grpPrn);
      }
      const stdGroups = new Map();
      for (const preset of PRINTER_BED_PRESETS) {
        const g = preset.group || 'Piatti standard';
        if (!stdGroups.has(g)) stdGroups.set(g, []);
        stdGroups.get(g).push(preset);
      }
      for (const [gName, list] of stdGroups.entries()) {
        const grp = document.createElement('optgroup');
        grp.label = gName;
        for (const preset of list) {
          const opt = document.createElement('option');
          opt.value = 'preset:' + preset.key;
          opt.textContent = preset.label;
          grp.appendChild(opt);
        }
        v3dPlateSel.appendChild(grp);
      }
      const hasPrev = Array.from(v3dPlateSel.options).some((o) => o.value === prevP);
      v3dPlateSel.value = hasPrev ? prevP : '';
    }

    // 3. Job Queue View Printer Filter
    const qfSel = $('queue-printer-filter');
    if (qfSel) {
      const prevF = state.queuePrinterFilter;
      qfSel.innerHTML = '<option value="">Tutte le stampanti</option>';
      for (const pr of active) {
        const opt = document.createElement('option');
        opt.value = pr.id;
        opt.textContent = pr.name;
        qfSel.appendChild(opt);
      }
      qfSel.value = active.some((p) => p.id === prevF) ? prevF : '';
      state.queuePrinterFilter = qfSel.value;
    }
  }

  function inferPrinterDefaultPowerAndWear(presetKey) {
    const k = String(presetKey || '').toLowerCase();
    if (k.includes('a1-mini') || k.includes('a1m')) return { watts: 110, wear: 0.90 };
    if (k.includes('bambu-h2d') || k.includes('k2-plus') || k.includes('xmax3') || k.includes('plus4')) return { watts: 220, wear: 1.50 };
    if (k.includes('bambu')) return { watts: 160, wear: 1.20 };
    if (k.includes('prusa')) return { watts: 135, wear: 1.10 };
    return { watts: 150, wear: 1.15 };
  }

  function renderPrintersSettingsList() {
    const box = $('printers-settings-list');
    const sumEl = $('printers-fleet-summary');
    if (!box) return;
    const active = getActivePrinters();
    box.innerHTML = '';

    // Fleet KPI summary bar
    if (sumEl) {
      const isDesk = !!(window.PVBambuBridge && window.PVBambuBridge.isDesktop());
      let connectedCnt = 0;
      let bambuCfgCnt = 0;
      let maintDueCnt = 0;
      let totalHoursAll = 0;
      for (const pr of active) {
        const mi = getPrinterMaintenanceInfo(pr);
        totalHoursAll += mi.totalHours;
        if (mi.due) maintDueCnt++;
        if (pr.bambuEnabled && pr.bambuIp && pr.bambuSerial) {
          bambuCfgCnt++;
          const sn = window.PVBambuBridge ? window.PVBambuBridge.getSnapshot(pr.id) : null;
          if (sn && sn.connected) connectedCnt++;
        }
      }
      const lanTxt = isDesk
        ? (bambuCfgCnt > 0 ? `${connectedCnt}/${bambuCfgCnt} LAN live` : 'Nessuna LAN configurata')
        : (bambuCfgCnt > 0 ? `${bambuCfgCnt} LAN (usa su Desktop)` : 'Modalità browser');
      const maintTxt = maintDueCnt > 0
        ? `<strong class="sum-danger">${maintDueCnt} manutenzione richiesta</strong>`
        : 'Manutenzione OK';

      sumEl.innerHTML = `
        <span class="prn-sum-pill"><strong>${active.length}</strong> ${active.length === 1 ? 'stampante' : 'stampanti'}</span>
        <span class="prn-sum-pill">${lanTxt}</span>
        <span class="prn-sum-pill"><strong>${Math.round(totalHoursAll)} h</strong> stampate totali</span>
        <span class="prn-sum-pill">${maintTxt}</span>`;
    }

    if (active.length === 0) {
      box.innerHTML = `
        <div class="prn-empty-fleet">
          <strong>Nessuna stampante configurata</strong>
          <p>Aggiungi la tua prima stampante 3D per calcolare consumi, verificare gli ingombri del piatto e monitorare le stampe Bambu Lab in LAN.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-prn-empty-add">+ Aggiungi prima stampante</button>
        </div>`;
      const empBtn = $('btn-prn-empty-add');
      if (empBtn) empBtn.addEventListener('click', () => openPrinterModal(null, 'general'));
      return;
    }

    const isDesk = !!(window.PVBambuBridge && window.PVBambuBridge.isDesktop());

    for (const pr of active) {
      const mInfo = getPrinterMaintenanceInfo(pr);
      const bed = normalizePrinterBed(pr);
      const snap = window.PVBambuBridge ? window.PVBambuBridge.getSnapshot(pr.id) : null;
      const nozzle = pr.nozzleMm || '0.4';

      const card = document.createElement('article');
      card.className = 'prn-card' + (pr.isDefault ? ' is-default' : '') + (mInfo.due ? ' is-maint-due' : '');
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('button, .pv-popover-anchor')) return;
        openPrinterModal(pr.id, 'general');
      });

      // Top row: Status dot + Name + Default badge + Live LAN badge
      const top = document.createElement('div');
      top.className = 'prn-card-top';

      const titleSide = document.createElement('div');
      titleSide.className = 'prn-card-title-side';

      const dot = document.createElement('span');
      dot.className = 'prn-status-dot';
      dot.dataset.bambuDot = pr.id;
      if (isDesk && snap && snap.connected) {
        const gs = String(snap.gcodeState || '').toUpperCase();
        dot.classList.add(gs === 'RUNNING' || gs === 'PREPARE' ? 'is-running' : gs === 'PAUSE' ? 'is-pause' : 'is-online');
      } else if (pr.bambuEnabled) {
        dot.classList.add('is-offline');
      }

      const nameEl = document.createElement('h4');
      nameEl.className = 'prn-card-name';
      nameEl.textContent = pr.name;

      titleSide.append(dot, nameEl);
      if (pr.isDefault) {
        const defTag = document.createElement('span');
        defTag.className = 'micro-tag sync-ok';
        defTag.textContent = 'PREDEFINITA';
        titleSide.appendChild(defTag);
      }

      const lanBadge = document.createElement('span');
      lanBadge.className = 'pill-mini';
      lanBadge.dataset.bambuStatusBadge = pr.id;
      if (isDesk) {
        if (snap && snap.connected) { lanBadge.textContent = snap.statusText || 'Connessa LAN'; lanBadge.className = 'pill-mini pill-ok'; }
        else if (pr.bambuEnabled) { lanBadge.textContent = (snap && snap.lastError) || 'In attesa LAN'; lanBadge.className = 'pill-mini pill-warn'; }
        else { lanBadge.textContent = 'Manuale'; }
      } else {
        lanBadge.textContent = pr.bambuEnabled ? 'LAN (Desktop)' : 'Manuale';
      }

      top.append(titleSide, lanBadge);

      // Specs chips row
      const specs = document.createElement('div');
      specs.className = 'prn-card-specs';
      const addSpec = (txt, cls = '') => {
        const s = document.createElement('span');
        s.className = 'q-chip' + (cls ? ' ' + cls : '');
        s.textContent = txt;
        specs.appendChild(s);
      };
      addSpec(`${bed.x}×${bed.y}×${bed.z} mm`);
      addSpec(`Ø ${nozzle} mm`);
      addSpec(`${pr.watts} W`);
      addSpec(`Usura ${formatMoney(pr.wearCost)}`);
      if (pr.bambuEnabled && pr.bambuIp) addSpec(`IP ${pr.bambuIp}`, 'q-chip-client');

      // Maintenance progress block
      const maintBox = document.createElement('div');
      maintBox.className = 'prn-card-maint';

      const mTop = document.createElement('div');
      mTop.className = 'prn-card-maint-top';
      const mLbl = document.createElement('span');
      mLbl.className = 'prn-maint-lbl' + (mInfo.due ? ' is-due' : mInfo.soon ? ' is-soon' : '');
      mLbl.textContent = mInfo.intervalHours > 0
        ? (mInfo.due
          ? `Manutenzione richiesta · ${mInfo.sinceHours} / ${mInfo.intervalHours} h`
          : `Manutenzione · ${mInfo.sinceHours} / ${mInfo.intervalHours} h`)
        : `Promemoria off · ${mInfo.totalHours} h totali`;

      mTop.appendChild(mLbl);
      if (mInfo.sinceHours > 0) {
        const bQuickReset = document.createElement('button');
        bQuickReset.type = 'button';
        bQuickReset.className = 'btn btn-xs btn-ghost prn-reset-btn';
        bQuickReset.textContent = '✓ Reset';
        bQuickReset.title = 'Segna manutenzione eseguita e azzera ore';
        bQuickReset.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          await resetPrinterMaintenance(pr.id);
        });
        mTop.appendChild(bQuickReset);
      }

      maintBox.appendChild(mTop);
      if (mInfo.intervalHours > 0) {
        const track = document.createElement('div');
        track.className = 'printer-maint-track';
        track.style.width = '100%';
        const fill = document.createElement('div');
        fill.className = 'printer-maint-fill' + (mInfo.due ? ' due' : mInfo.soon ? ' soon' : '');
        fill.style.width = `${mInfo.pct}%`;
        track.appendChild(fill);
        maintBox.appendChild(track);
      }

      // Optional notes line
      let noteEl = null;
      if (pr.notes) {
        noteEl = document.createElement('div');
        noteEl.className = 'q2-note';
        noteEl.textContent = pr.notes;
      }

      // Card Footer (Rule of 2+1)
      const foot = document.createElement('div');
      foot.className = 'prn-card-foot';

      const bCfg = document.createElement('button');
      bCfg.type = 'button';
      bCfg.className = 'btn btn-xs btn-primary';
      bCfg.textContent = 'Configura';
      bCfg.addEventListener('click', (ev) => { ev.stopPropagation(); openPrinterModal(pr.id, 'general'); });

      const bLan = document.createElement('button');
      bLan.type = 'button';
      bLan.className = 'btn btn-xs';
      bLan.textContent = pr.bambuEnabled ? 'Bambu LAN' : 'Collega LAN';
      bLan.addEventListener('click', (ev) => { ev.stopPropagation(); openPrinterModal(pr.id, 'bambu'); });

      // ⋯ Popover Menu
      const pop = document.createElement('div');
      pop.className = 'pv-popover-anchor q-card-more';
      const bMore = document.createElement('button');
      bMore.type = 'button';
      bMore.className = 'btn btn-xs pv-more-trigger q-more-btn';
      bMore.textContent = '⋯';
      const menu = document.createElement('div');
      menu.className = 'pv-popover-menu hidden';

      const addMenuItem = (txt, fn, cls = '') => {
        const it = document.createElement('button');
        it.type = 'button';
        it.className = 'pv-popover-item' + (cls ? ' ' + cls : '');
        it.textContent = txt;
        it.addEventListener('click', (ev) => {
          ev.stopPropagation();
          menu.classList.add('hidden');
          card.classList.remove('is-popover-open');
          fn();
        });
        menu.appendChild(it);
      };

      if (!pr.isDefault) {
        addMenuItem('Imposta come predefinita', async () => {
          const now = new Date().toISOString();
          state.printers.forEach((x) => { if (x && !x.deleted) { x.isDefault = (x.id === pr.id); x.updatedAt = now; } });
          await savePrintersToStorage(true);
          showToast(`"${pr.name}" impostata come stampante predefinita.`, 'success');
        });
      }
      addMenuItem('Manutenzione & ore', () => openPrinterModal(pr.id, 'maint'));
      if (isDesk && pr.bambuEnabled) {
        addMenuItem('↻ Riconnetti Bambu LAN', async () => {
          await window.PVBambuBridge.reconnectPrinter(pr.id);
          showToast(`Riconnessione LAN avviata per ${pr.name}.`, 'info');
        });
      }
      addMenuItem('Duplica profilo', async () => {
        const now = new Date().toISOString();
        const copy = Object.assign({}, pr, {
          id: randomFileId('prn'),
          name: `${pr.name} (Copia)`,
          isDefault: false,
          bambuEnabled: false,
          bambuIp: '',
          bambuSerial: '',
          totalPrintMinutes: 0,
          lastMaintenanceMinutes: 0,
          updatedAt: now
        });
        state.printers.push(copy);
        await savePrintersToStorage(true);
        showToast(`Profilo "${copy.name}" duplicato.`, 'success');
      });
      addMenuItem('Elimina stampante', () => deletePrinterById(pr.id), 'is-danger');

      bMore.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const willOpen = menu.classList.contains('hidden');
        document.querySelectorAll('.pv-popover-menu:not(.hidden)').forEach((m) => m.classList.add('hidden'));
        document.querySelectorAll('.is-popover-open').forEach((el) => el.classList.remove('is-popover-open'));
        if (willOpen) {
          menu.classList.remove('hidden');
          card.classList.add('is-popover-open');
        }
      });

      pop.append(bMore, menu);
      foot.append(bCfg, bLan, pop);

      card.append(top, specs, maintBox);
      if (noteEl) card.appendChild(noteEl);
      card.appendChild(foot);
      box.appendChild(card);
    }
  }

  async function resetPrinterMaintenance(prnId) {
    const pr = findPrinterById(prnId);
    if (!pr) return;
    const now = new Date().toISOString();
    pr.lastMaintenanceMinutes = Number(pr.totalPrintMinutes) || 0;
    pr.lastMaintenanceDate = now.slice(0, 10);
    pr.updatedAt = now;
    state.maintBannerDismissed = false;
    await savePrintersToStorage(true);
    if (state.editingPrinterId === prnId) refreshPrinterModalMaintPreview(pr);
    showToast(`Manutenzione registrata per "${pr.name}". Contatore azzerato!`, 'success');
  }

  async function deletePrinterById(prnId) {
    const pr = findPrinterById(prnId);
    if (!pr) return;
    const ok = await showConfirm({
      title: `Elimina stampante "${pr.name}"`,
      message: 'Rimuovere questo profilo stampante? Le schede già salvate mantengono i propri costi.',
      okText: 'Elimina',
      danger: true
    });
    if (!ok) return;
    pr.deleted = true;
    pr.isDefault = false;
    pr.updatedAt = new Date().toISOString();
    const rem = getActivePrinters();
    if (rem.length > 0 && !rem.some((x) => x.isDefault)) rem[0].isDefault = true;
    if (state.editingPrinterId === prnId) closeModal('printer-modal');
    await savePrintersToStorage(true);
    if (window.PVBambuBridge && window.PVBambuBridge.isDesktop()) {
      window.PVBambuBridge.syncPrintersToBackend();
    }
    showToast(`Profilo "${pr.name}" eliminato.`, 'info');
  }

  function switchPrinterModalTab(tabName) {
    const t = ['general', 'maint', 'bambu'].includes(tabName) ? tabName : 'general';
    if ($('prnm-tabs')) {
      $('prnm-tabs').querySelectorAll('[data-pmtab]').forEach((b) => {
        const act = b.dataset.pmtab === t;
        b.classList.toggle('active', act);
        b.setAttribute('aria-selected', act ? 'true' : 'false');
      });
    }
    document.querySelectorAll('#printer-form [data-pmpane]').forEach((p) => {
      p.classList.toggle('hidden', p.dataset.pmpane !== t);
    });
  }

  function refreshPrinterModalMaintPreview(pr) {
    const interval = Math.max(0, parseInt(($('pm-maint-interval') && $('pm-maint-interval').value) || '0', 10) || 0);
    const since = Math.max(0, parseFloat(($('pm-maint-since') && $('pm-maint-since').value) || '0') || 0);
    const totalH = pr ? getPrinterMaintenanceInfo(pr).totalHours : since;
    const pct = interval > 0 ? Math.min(100, Math.round((since / interval) * 100)) : 0;
    const due = interval > 0 && since >= interval;
    const soon = interval > 0 && !due && since >= interval * 0.85;

    const pill = $('pm-maint-status-pill');
    if (pill) {
      pill.className = 'maint-pill ' + (due ? 'due' : soon ? 'soon' : 'ok');
      pill.textContent = interval > 0
        ? (due ? `Manutenzione richiesta (${since} / ${interval} h)` : `${since} / ${interval} h dal tagliando`)
        : 'Promemoria disattivato';
    }
    if ($('pm-maint-total-lbl')) $('pm-maint-total-lbl').textContent = `${totalH} h totali`;
    if ($('pm-maint-bar')) {
      $('pm-maint-bar').style.width = `${pct}%`;
      $('pm-maint-bar').className = 'printer-maint-fill' + (due ? ' due' : soon ? ' soon' : '');
    }
    if ($('pm-maint-last-date')) {
      $('pm-maint-last-date').textContent = (pr && pr.lastMaintenanceDate)
        ? `Ultimo tagliando: ${pr.lastMaintenanceDate}`
        : 'Nessun tagliando registrato';
    }
  }

  function openPrinterModal(prnId = null, initialTab = 'general') {
    state.editingPrinterId = prnId || null;
    const pr = prnId ? findPrinterById(prnId) : null;

    if ($('pm-bed-preset') && $('pm-bed-preset').options.length <= 1) {
      populatePrinterPresetSelect($('pm-bed-preset'), { includeCustom: true, placeholder: '— Seleziona modello stampante (opzionale) —' });
    }

    if (!pr) {
      $('prnm-title').textContent = 'Nuova Stampante';
      $('prnm-default-pill').classList.add('hidden');
      $('btn-pm-delete').classList.add('hidden');
      $('btn-pm-save').textContent = 'Aggiungi stampante';
      if ($('pm-bed-preset')) $('pm-bed-preset').value = '';
      $('pm-name').value = '';
      $('pm-nozzle').value = '0.4';
      $('pm-watts').value = '150';
      $('pm-wear').value = '1.20';
      $('pm-bed-x').value = '256';
      $('pm-bed-y').value = '256';
      $('pm-bed-z').value = '256';
      $('pm-is-default').checked = getActivePrinters().length === 0;
      $('pm-notes').value = '';
      $('pm-maint-interval').value = '300';
      $('pm-maint-since').value = '0';
      document.querySelectorAll('#pm-maint-checklist input[type="checkbox"]').forEach((c) => { c.checked = false; });
      $('pm-bambu-enabled').checked = false;
      $('pm-bambu-ip').value = '';
      $('pm-bambu-serial').value = '';
      $('pm-bambu-code').value = '';
      $('pm-bambu-auto').checked = true;
      $('pm-bambu-stock').checked = true;
      if ($('pm-bambu-status-pill')) {
        $('pm-bambu-status-pill').dataset.bambuStatusBadge = '';
        $('pm-bambu-status-pill').className = 'pill-mini';
        $('pm-bambu-status-pill').textContent = 'Salva prima per collegare';
      }
      refreshPrinterModalMaintPreview(null);
    } else {
      const bed = normalizePrinterBed(pr);
      const mInfo = getPrinterMaintenanceInfo(pr);
      $('prnm-title').textContent = pr.name || 'Configura Stampante';
      $('prnm-default-pill').classList.toggle('hidden', !pr.isDefault);
      $('btn-pm-delete').classList.remove('hidden');
      $('btn-pm-save').textContent = 'Salva modifiche';
      if ($('pm-bed-preset')) $('pm-bed-preset').value = findBedPresetKey(bed.x, bed.y, bed.z);
      $('pm-name').value = pr.name || '';
      $('pm-nozzle').value = String(pr.nozzleMm || '0.4');
      $('pm-watts').value = String(pr.watts ?? 150);
      $('pm-wear').value = String(pr.wearCost ?? 1.2);
      $('pm-bed-x').value = String(bed.x);
      $('pm-bed-y').value = String(bed.y);
      $('pm-bed-z').value = String(bed.z);
      $('pm-is-default').checked = !!pr.isDefault;
      $('pm-notes').value = pr.notes || '';
      $('pm-maint-interval').value = String(mInfo.intervalHours);
      $('pm-maint-since').value = String(Math.round(mInfo.sinceHours));
      const chkState = pr.maintChecklist || {};
      document.querySelectorAll('#pm-maint-checklist input[type="checkbox"]').forEach((c) => {
        c.checked = !!chkState[c.dataset.mchk];
      });
      $('pm-bambu-enabled').checked = !!pr.bambuEnabled;
      $('pm-bambu-ip').value = pr.bambuIp || '';
      $('pm-bambu-serial').value = pr.bambuSerial || '';
      $('pm-bambu-code').value = window.PVBambuBridge ? window.PVBambuBridge.getAccessCode(pr.id) : '';
      $('pm-bambu-auto').checked = pr.bambuAutoComplete !== false;
      $('pm-bambu-stock').checked = pr.bambuAutoToStock !== false;

      const sPill = $('pm-bambu-status-pill');
      if (sPill) {
        sPill.dataset.bambuStatusBadge = pr.id;
        const isDesk = !!(window.PVBambuBridge && window.PVBambuBridge.isDesktop());
        const sn = window.PVBambuBridge ? window.PVBambuBridge.getSnapshot(pr.id) : null;
        if (!isDesk) { sPill.className = 'pill-mini'; sPill.textContent = 'Attivo solo su App Desktop'; }
        else if (sn && sn.connected) { sPill.className = 'pill-mini pill-ok'; sPill.textContent = sn.statusText || 'Connessa LAN'; }
        else if (pr.bambuEnabled) { sPill.className = 'pill-mini pill-warn'; sPill.textContent = (sn && sn.lastError) || 'In attesa LAN'; }
        else { sPill.className = 'pill-mini'; sPill.textContent = 'Non collegata'; }
      }
      refreshPrinterModalMaintPreview(pr);
    }

    switchPrinterModalTab(initialTab);
    openModal('printer-modal');
    if (initialTab === 'general') setTimeout(() => { if ($('pm-name')) $('pm-name').focus(); }, 40);
  }

  async function savePrinterModalForm(e) {
    if (e) e.preventDefault();
    const name = ($('pm-name').value || '').trim();
    const watts = parseFloat($('pm-watts').value);
    const wear = parseFloat($('pm-wear').value);
    if (!name || isNaN(watts) || watts < 0 || isNaN(wear) || wear < 0) {
      switchPrinterModalTab('general');
      showToast('Compila Nome, Potenza (W) e Usura (€/stampa) della stampante.', 'error');
      return;
    }

    const bedX = Math.max(50, Math.min(1500, Math.round(parseFloat($('pm-bed-x').value) || 256)));
    const bedY = Math.max(50, Math.min(1500, Math.round(parseFloat($('pm-bed-y').value) || 256)));
    const bedZ = Math.max(50, Math.min(1500, Math.round(parseFloat($('pm-bed-z').value) || 256)));
    const nozzleMm = ($('pm-nozzle') && $('pm-nozzle').value) || '0.4';
    const notes = ($('pm-notes') && $('pm-notes').value || '').trim();
    const makeDefault = !!($('pm-is-default') && $('pm-is-default').checked);

    const maintInterval = Math.max(0, parseInt($('pm-maint-interval').value || '0', 10) || 0);
    const maintSinceHours = Math.max(0, parseFloat($('pm-maint-since').value || '0') || 0);
    const maintChecklist = {};
    document.querySelectorAll('#pm-maint-checklist input[type="checkbox"]').forEach((c) => {
      if (c.dataset.mchk) maintChecklist[c.dataset.mchk] = !!c.checked;
    });

    const bambuEnabled = !!$('pm-bambu-enabled').checked;
    const bambuIp = ($('pm-bambu-ip').value || '').trim();
    const bambuSerial = ($('pm-bambu-serial').value || '').trim().toUpperCase();
    const bambuCode = ($('pm-bambu-code').value || '').trim();
    const bambuAutoComplete = !!$('pm-bambu-auto').checked;
    const bambuAutoToStock = !!$('pm-bambu-stock').checked;

    const now = new Date().toISOString();
    let savedId = state.editingPrinterId;

    if (makeDefault) {
      state.printers.forEach((x) => { if (x && !x.deleted) { x.isDefault = false; x.updatedAt = now; } });
    }

    if (savedId) {
      const pr = findPrinterById(savedId);
      if (pr) {
        pr.name = name;
        pr.watts = Math.round(watts);
        pr.wearCost = Number(wear.toFixed(2));
        pr.nozzleMm = nozzleMm;
        pr.notes = notes;
        pr.bedX = bedX;
        pr.bedY = bedY;
        pr.bedZ = bedZ;
        pr.maintenanceIntervalHours = maintInterval;
        pr.totalPrintMinutes = (Number(pr.lastMaintenanceMinutes) || 0) + Math.round(maintSinceHours * 60);
        pr.maintChecklist = maintChecklist;
        pr.bambuEnabled = bambuEnabled;
        pr.bambuIp = bambuIp;
        pr.bambuSerial = bambuSerial;
        pr.bambuAutoComplete = bambuAutoComplete;
        pr.bambuAutoToStock = bambuAutoToStock;
        pr.isDefault = makeDefault || (getActivePrinters().length === 1);
        pr.updatedAt = now;
      }
    } else {
      savedId = randomFileId('prn');
      const isFirst = getActivePrinters().length === 0;
      state.printers.push({
        id: savedId,
        name,
        watts: Math.round(watts),
        wearCost: Number(wear.toFixed(2)),
        nozzleMm,
        notes,
        bedX,
        bedY,
        bedZ,
        totalPrintMinutes: Math.round(maintSinceHours * 60),
        maintenanceIntervalHours: maintInterval,
        lastMaintenanceMinutes: 0,
        maintChecklist,
        bambuEnabled,
        bambuIp,
        bambuSerial,
        bambuAutoComplete,
        bambuAutoToStock,
        isDefault: makeDefault || isFirst,
        deleted: false,
        updatedAt: now
      });
    }

    // Ensure at least one default printer exists
    const activeAfter = getActivePrinters();
    if (activeAfter.length > 0 && !activeAfter.some((x) => x.isDefault)) {
      activeAfter[0].isDefault = true;
    }

    if (window.PVBambuBridge && savedId) {
      window.PVBambuBridge.setAccessCode(savedId, bambuCode);
    }

    state.maintBannerDismissed = false;
    await savePrintersToStorage(true);
    closeModal('printer-modal');

    if (window.PVBambuBridge && window.PVBambuBridge.isDesktop()) {
      await window.PVBambuBridge.syncPrintersToBackend();
    }
    showToast(`Stampante "${name}" salvata!`, 'success');
  }

  function getActiveQueueJobs() {
    return (state.printQueue || []).filter((j) => j && !j.deleted);
  }

  async function loadPrintQueue() {
    const saved = await Platform.getStorage('printQueue_v1', []);
    state.printQueue = Array.isArray(saved) ? saved : [];
    const savedTpls = await Platform.getStorage('kitTemplates_v1', []);
    state.kitTemplates = Array.isArray(savedTpls) ? savedTpls : [];
  }

  async function saveKitTemplatesToStorage() {
    await Platform.setStorage('kitTemplates_v1', state.kitTemplates);
  }

  async function savePrintQueueToStorage(triggerSync = true) {
    markSelfStorageWrite();
    await Platform.setStorage('printQueue_v1', state.printQueue);
    updateNavCounts();
    pvNotify();
    if (triggerSync) await markPendingSync();
  }

  function isPartLowStock(part) {
    const hasStock = part.stock !== '' && part.stock !== null && part.stock !== undefined && !isNaN(Number(part.stock));
    const hasMin = part.stockMin !== '' && part.stockMin !== null && part.stockMin !== undefined && !isNaN(Number(part.stockMin));
    if (!hasStock || !hasMin) return false;
    return Number(part.stock) <= Number(part.stockMin);
  }

  function hasStockTracking(part) {
    const s = part.stock !== '' && part.stock !== null && part.stock !== undefined;
    const m = part.stockMin !== '' && part.stockMin !== null && part.stockMin !== undefined;
    return s || m || !!(part.stockLocation && part.stockLocation.trim());
  }

  function is3DPreviewable(filename) {
    return /\.(stl|3mf|gcode)$/i.test(String(filename || ''));
  }

  function isF3DFile(filename) {
    return /\.(f3d|f3z)$/i.test(String(filename || ''));
  }

  function getPartF3DRef(part) {
    const atts = (part.attachments || []).filter((f) => isF3DFile(f.name));
    const curRev = part.revision || 'Rev. A';
    const activeExact = atts.find((f) => !f.archived && (f.revision || curRev) === curRev);
    if (activeExact) return activeExact;
    const anyActive = atts.find((f) => !f.archived);
    if (anyActive) return anyActive;
    if (atts.length > 0) return atts[0];
    return (part.assets || []).find((f) => isF3DFile(f.name)) || null;
  }

  async function openF3DPreviewForBlob(blob, filename) {
    try {
      const meta = await Parser3MF.parseF3DMetadata(blob);
      if (meta.thumbnailBlob) {
        const url = URL.createObjectURL(meta.thumbnailBlob);
        openLightbox(url, true);
        const infoParts = [];
        if (meta.designName) infoParts.push(meta.designName);
        if (meta.brepCount > 0) infoParts.push(`${meta.brepCount} corpi B-Rep Fusion`);
        showToast(
          infoParts.length > 0
            ? `Anteprima Fusion .f3d: ${infoParts.join(' · ')} (per ruotare in 3D esporta .3mf/.stl)`
            : 'Anteprima statica estratta dal file Fusion .f3d (per 3D interattivo allega .3mf o .stl).',
          'info'
        );
      } else {
        const details = [];
        if (meta.designName) details.push(`Progetto: ${meta.designName}`);
        if (meta.appVersion) details.push(`Fusion v${meta.appVersion}`);
        if (meta.brepCount > 0) details.push(`${meta.brepCount} corpi B-Rep (.smb/.smt)`);
        details.push(`${meta.entryCount} elementi nell'archivio`);
        const sampleList = (meta.entriesSample || []).slice(0, 6).join(', ');
        await showConfirm({
          title: `Archivio Fusion: ${filename || '.f3d'}`,
          message:
            `${details.join(' · ')}.

` +
            `Fusion ha esportato questo file .f3d senza alcuna immagine di anteprima integrata (contenuto rilevato: ${sampleList || 'nessun file'}).

` +
            `Per vedere il modello in 3D interattivo e generare la copertina automatica: in Fusion 360 usa File -> Esporta (.3mf o .stl) oppure Salva come mesh e trascinalo qui; in alternativa premi Ctrl+V nella scheda per incollare uno screenshot del modello.`,
          okText: 'Ho capito',
          danger: false,
          hideCancel: true
        });
      }
    } catch (err) {
      showToast("Impossibile leggere l'archivio .f3d: " + err.message, 'error');
    }
  }

  async function openF3DPreviewForFileId(fileId, fallbackName = '') {
    const rec = await PartDB.getFile(fileId);
    if (!rec || !rec.blob) {
      showToast('File .f3d non ancora scaricato in locale. Esegui Sync Drive.', 'error');
      return;
    }
    await openF3DPreviewForBlob(rec.blob, rec.name || fallbackName);
  }

  function getFirst3DFileRef(part) {
    const atts = (part.attachments || []).filter((f) => is3DPreviewable(f.name));
    const curRev = part.revision || 'Rev. A';
    const activeExact = atts.find((f) => !f.archived && (f.revision || curRev) === curRev);
    if (activeExact) return activeExact;
    const anyActive = atts.find((f) => !f.archived);
    if (anyActive) return anyActive;
    if (atts.length > 0) return atts[0];
    return (part.assets || []).find((f) => is3DPreviewable(f.name)) || null;
  }

  function nextRevisionLabel(curRev) {
    const m = /^Rev\.\s*([A-Z])$/i.exec(String(curRev || '').trim());
    if (m) {
      const code = m[1].toUpperCase().charCodeAt(0);
      if (code < 90) return 'Rev. ' + String.fromCharCode(code + 1);
      return 'Rev. Z1';
    }
    const m2 = /^Rev\.\s*(\d+)$/i.exec(String(curRev || '').trim());
    if (m2) return 'Rev. ' + (parseInt(m2[1], 10) + 1);
    return 'Rev. B';
  }

  function getFileExt(name, mime = '') {
    const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    if (m) return m[1].toLowerCase();
    if (mime === 'image/webp') return 'webp';
    if (mime === 'image/jpeg') return 'jpg';
    if (mime === 'image/png') return 'png';
    return 'bin';
  }

  function sanitizeSlug(text, maxLen = 40) {
    const normalized = String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return normalized.slice(0, maxLen);
  }

  // v9.3.2: con uniqId il nome contiene un suffisso breve derivato dall'id dell'elemento
  // (es. PAN-MON-001_boccola_file03-7f3a1c.3mf) così due dispositivi offline non
  // generano mai lo stesso nome nella stessa cartella Drive.
  function buildStandardFilename(partId, partName, kind, index1, origName, mime = '', uniqId = '') {
    const ext = getFileExt(origName, mime);
    const idClean = String(partId || 'GEN-UNI-001').replace(/[^a-zA-Z0-9_-]/g, '');
    const slug = sanitizeSlug(partName);
    const base = slug ? `${idClean}_${slug}` : idClean;
    const tag = kind === 'photo' ? 'foto' : kind === 'asset' ? 'asset' : 'file';
    const num = String(index1).padStart(2, '0');
    const suffix = uniqId ? '-' + SyncMerge.shortId(uniqId) : '';
    return `${base}_${tag}${num}${suffix}.${ext}`;
  }

  // Mantiene i nomi legacy già su Drive (niente ricaricamenti inutili); i nuovi file ricevono il suffisso univoco.
  function editorFilenameFor(item, partId, partName, kind, index1) {
    const legacy = buildStandardFilename(partId, partName, kind, index1, item.origName || item.name, item.mime);
    if (!item.isNew && item.name === legacy) return legacy;
    return buildStandardFilename(partId, partName, kind, index1, item.origName || item.name, item.mime, item.id);
  }

  function statusBadgeClass(status) {
    if (status === 'Definitivo') return 'badge badge-definitivo';
    if (status === 'Adattabile') return 'badge badge-adattabile';
    return 'badge badge-da-sistemare';
  }

  function randomFileId(prefix = 'f') {
    const arr = new Uint8Array(6);
    crypto.getRandomValues(arr);
    return prefix + '_' + Date.now().toString(36) + '_' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function debounce(fn, delayMs) {
    let timer = null;
    return function (...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, delayMs);
    };
  }

  const PHOTO_CACHE_MAX = 96;
  let catalogPhotoObserver = null;
  let catalogSentinelObserver = null;
  const CATALOG_PAGE_SIZE = 24;

  async function prefetchPhotoUrlsBatch(fileIds) {
    if (!Array.isArray(fileIds) || fileIds.length === 0) return;
    if (typeof PartDB === 'undefined' || typeof PartDB.getFilesBatch !== 'function') return;
    const missing = [];
    for (let i = 0; i < fileIds.length; i++) {
      const fid = fileIds[i];
      if (fid && !state.photoUrlCache.has(fid) && !state.photoUrlInFlight.has(fid) && !missing.includes(fid)) {
        missing.push(fid);
      }
    }
    if (missing.length === 0) return;
    try {
      const map = await PartDB.getFilesBatch(missing);
      if (map && typeof map.forEach === 'function') {
        map.forEach((rec, fid) => {
          if (rec && rec.blob && !state.photoUrlCache.has(fid)) {
            state.photoUrlCache.set(fid, URL.createObjectURL(rec.blob));
          }
        });
        prunePhotoUrlCache();
      }
    } catch { /* fallback to single getPhotoUrl */ }
  }

  function prunePhotoUrlCache() {
    if (state.photoUrlCache.size <= PHOTO_CACHE_MAX) return;
    const inUseUrls = new Set();
    document.querySelectorAll('img[src^="blob:"]').forEach((im) => {
      if (im.src) inUseUrls.add(im.src);
    });
    for (const [fid, url] of state.photoUrlCache.entries()) {
      if (state.photoUrlCache.size <= PHOTO_CACHE_MAX) break;
      if (inUseUrls.has(url)) continue;
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      state.photoUrlCache.delete(fid);
    }
  }

  async function getPhotoUrl(fileId) {
    if (!fileId) return null;
    if (state.photoUrlCache.has(fileId)) {
      // LRU promotion: move accessed entry to the end of Map
      const existingUrl = state.photoUrlCache.get(fileId);
      state.photoUrlCache.delete(fileId);
      state.photoUrlCache.set(fileId, existingUrl);
      return existingUrl;
    }
    if (state.photoUrlInFlight.has(fileId)) return state.photoUrlInFlight.get(fileId);
    const p = PartDB.getFile(fileId)
      .then((rec) => {
        state.photoUrlInFlight.delete(fileId);
        if (!rec || !rec.blob) return null;
        const url = URL.createObjectURL(rec.blob);
        state.photoUrlCache.set(fileId, url);
        prunePhotoUrlCache();
        return url;
      })
      .catch(() => {
        state.photoUrlInFlight.delete(fileId);
        return null;
      });
    state.photoUrlInFlight.set(fileId, p);
    return p;
  }

  function resetCatalogObservers() {
    if (catalogPhotoObserver) {
      catalogPhotoObserver.disconnect();
      catalogPhotoObserver = null;
    }
    if (catalogSentinelObserver) {
      catalogSentinelObserver.disconnect();
      catalogSentinelObserver = null;
    }
  }

  function observeLazyPhoto(imgEl, fileId) {
    if (!imgEl || !fileId) return;
    if (state.photoUrlCache.has(fileId)) {
      imgEl.src = state.photoUrlCache.get(fileId);
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      getPhotoUrl(fileId).then((url) => { if (url && imgEl.isConnected) imgEl.src = url; });
      return;
    }
    if (!catalogPhotoObserver) {
      catalogPhotoObserver = new IntersectionObserver((entries, obs) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          const fid = el.dataset.lazyPhotoId;
          obs.unobserve(el);
          if (!fid) continue;
          delete el.dataset.lazyPhotoId;
          getPhotoUrl(fid).then((url) => { if (url && el.isConnected) el.src = url; });
        }
      }, { rootMargin: '280px 0px' });
    }
    imgEl.dataset.lazyPhotoId = fileId;
    catalogPhotoObserver.observe(imgEl);
  }

  function getCoverPhotoRef(part) {
    if (!part.photos || part.photos.length === 0) return null;
    return part.photos.find((ph) => ph.isCover) || part.photos[0];
  }

  // Entrata e uscita delle finestre sono in look.css (transizioni sulla classe .hidden).
  function openModal(id) {
    const el = $(id);
    if (el) el.classList.remove('hidden');
  }
  function closeModal(id) {
    const el = $(id);
    if (el) el.classList.add('hidden');
  }

  function setEditorDirty(flag) {
    state.editorDirty = !!flag;
    $('editor-dirty-badge').classList.toggle('hidden', !state.editorDirty);
  }

  // Un secondo clic mentre il primo sta ancora salvando non deve creare un doppione.
  function unaVolta(fn, modalId) {
    let inCorso = false;
    return async (...args) => {
      if (args[0] && args[0].preventDefault) args[0].preventDefault();
      if (inCorso || (modalId && $(modalId).classList.contains('hidden'))) return;
      inCorso = true;
      try { await fn(...args); } finally { inCorso = false; }
    };
  }

  // I valori di una finestra quando si apre. Al salvataggio si scrive solo quello che l'utente ha
  // cambiato: correggere una nota non deve riportare indietro giacenze, grammi o stati arrivati nel
  // frattempo da un ordine, dalla stampante o da un altro dispositivo.
  function leggiCampi(ids) {
    const o = {};
    for (const id of ids) {
      const el = $(id);
      o[id] = el ? (el.type === 'checkbox' ? el.checked : el.value) : '';
    }
    return o;
  }

  // Finestre con un modulo: chiuderle a metà chiede conferma, come già fa la scheda ricambio.
  const MODULI = {
    'queue-modal': 'Ordine non salvato',
    'filament-modal': 'Bobina non salvata',
    'kit-bundle-modal': 'Kit non salvato'
  };
  function firmaModulo(id) {
    const campi = Array.from($(id).querySelectorAll('input[id], select[id], textarea[id]'))
      .filter((el) => el.type !== 'file' && !/search|tpl-select|add-part/.test(el.id))
      .map((el) => el.id + '=' + (el.type === 'checkbox' ? el.checked : el.value));
    if (id === 'kit-bundle-modal') campi.push(JSON.stringify(state.bundleDraftItems.map((x) => [x.partId, x.qtyPerKit])));
    return campi.join('\n');
  }
  function segnaModulo(id) { state.moduli[id] = firmaModulo(id); }
  async function chiudiModulo(id) {
    if (state.moduli[id] !== undefined && state.moduli[id] !== firmaModulo(id)) {
      const ok = await showConfirm({
        title: MODULI[id],
        message: 'Chiudendo adesso perdi quello che hai scritto.',
        okText: 'Chiudi senza salvare',
        cancelText: 'Continua a scrivere',
        danger: true
      });
      if (!ok) return;
    }
    closeModal(id);
  }

  async function markPendingSync() {
    state.dirtySeq = (state.dirtySeq || 0) + 1;
    state.settings.hasPendingSync = true;
    await Platform.setStorage('settings', state.settings);
    updateSyncStatusUI();
    scheduleAutoSyncPush(900);
    broadcastDataChanged('sync-pending');
    try {
      if ('serviceWorker' in navigator && 'SyncManager' in window) {
        navigator.serviceWorker.ready.then((reg) => {
          if (reg && reg.sync) reg.sync.register('pv-drive-sync').catch(() => {});
        }).catch(() => {});
      }
    } catch { /* ignore */ }
  }

  // ---------- Readable Taxonomy Engine ----------
  function findBrandObj(brandName) {
    const t = String(brandName || '').trim().toLowerCase();
    if (!t) return null;
    return state.taxonomy.brands.find((b) => b.name.toLowerCase() === t) || null;
  }

  function findModelObj(brandObj, modelName) {
    if (!brandObj) return null;
    const t = String(modelName || '').trim().toLowerCase();
    if (!t) return null;
    return (brandObj.models || []).find((m) => m.name.toLowerCase() === t) || null;
  }

  function previewBrandCode(brandName) {
    const bObj = findBrandObj(brandName);
    if (bObj) return bObj.code;
    const used = new Set(state.taxonomy.brands.map((b) => b.code.toUpperCase()));
    return DriveSync.generateReadableCode(brandName, used);
  }

  function previewModelCode(brandName, modelName) {
    const mClean = String(modelName || '').trim();
    if (!mClean) return 'UNI';
    const bObj = findBrandObj(brandName);
    const mObj = findModelObj(bObj, mClean);
    if (mObj) return mObj.code;
    const used = new Set((bObj ? bObj.models : []).map((m) => m.code.toUpperCase()));
    return DriveSync.generateReadableCode(mClean, used);
  }

  function generateReadablePartId(brandName, modelName) {
    const bClean = String(brandName || '').trim();
    const bCode = bClean ? previewBrandCode(bClean) : 'GEN';
    const mCode = previewModelCode(bClean, modelName);
    const prefix = `${bCode}-${mCode}-`;
    // Un codice già usato non torna libero: gli ordini e le etichette stampate lo portano ancora.
    const existingIds = new Set(state.parts.map((p) => p.id.toUpperCase()));
    for (const id of state.codiciChiusi) existingIds.add(id.toUpperCase());
    for (const j of state.printQueue || []) if (j && j.partId) existingIds.add(String(j.partId).toUpperCase());

    if (state.settings.idFormat === 'alnum-rand') {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      for (let attempt = 0; attempt < 200; attempt++) {
        const rnd = new Uint8Array(4);
        crypto.getRandomValues(rnd);
        let code = '';
        for (let i = 0; i < 4; i++) code += chars[rnd[i] % chars.length];
        const candidate = prefix + code;
        if (!existingIds.has(candidate)) return candidate;
      }
    }

    let maxVal = 0;
    const rx = new RegExp('^' + bCode + '-' + mCode + '-(\\d+)$', 'i');
    for (const id of existingIds) {
      const m = rx.exec(id);
      if (m) {
        const parsed = parseInt(m[1], 10);
        if (!isNaN(parsed)) maxVal = Math.max(maxVal, parsed);
      }
    }
    let next = maxVal + 1;
    let candidate = prefix + String(next).padStart(3, '0');
    while (existingIds.has(candidate)) {
      next++;
      candidate = prefix + String(next).padStart(3, '0');
    }
    return candidate;
  }

  async function loadTaxonomy() {
    const saved = await Platform.getStorage('taxonomy_v4', null);
    if (saved && saved.version === 4 && Array.isArray(saved.brands)) {
      state.taxonomy = DriveSync.normalizeTaxonomy(saved);
    } else {
      state.taxonomy = createPanattaOnlyTaxonomy();
      await Platform.setStorage('taxonomy_v4', state.taxonomy);
    }
  }

  async function saveTaxonomy(triggerSyncFlag = true) {
    await Platform.setStorage('taxonomy_v4', state.taxonomy);
    if (triggerSyncFlag) await markPendingSync();
    refreshBrandAndModelControls();
  }

  async function ensureBrandModelMaterialInTaxonomy(brandName, modelName = '', materialName = '') {
    const b = String(brandName || '').trim();
    const m = String(modelName || '').trim();
    const mat = String(materialName || '').trim();
    let changed = false;

    let bObj = findBrandObj(b);
    const nowIso = new Date().toISOString();
    if (!state.taxonomy.addedBrands) state.taxonomy.addedBrands = {};
    if (!state.taxonomy.deletedBrands) state.taxonomy.deletedBrands = {};
    if (!state.taxonomy.addedModels) state.taxonomy.addedModels = {};
    if (!state.taxonomy.deletedModels) state.taxonomy.deletedModels = {};
    if (!state.taxonomy.addedMaterials) state.taxonomy.addedMaterials = {};
    if (!state.taxonomy.deletedMaterials) state.taxonomy.deletedMaterials = {};
    if (b && !bObj) {
      bObj = { code: previewBrandCode(b), name: b, models: [] };
      state.taxonomy.brands.push(bObj);
      state.taxonomy.addedBrands[b.toLowerCase()] = nowIso;
      changed = true;
    }

    if (bObj && m) {
      let mObj = findModelObj(bObj, m);
      if (!mObj) {
        mObj = { code: previewModelCode(bObj.name, m), name: m };
        bObj.models.push(mObj);
        bObj.models.sort((a, b2) => a.name.localeCompare(b2.name, 'it', { sensitivity: 'base' }));
        state.taxonomy.addedModels[`${bObj.name.toLowerCase()}::${m.toLowerCase()}`] = nowIso;
        changed = true;
      }
    }

    if (mat) {
      const exists = (state.taxonomy.materials || []).some((x) => x.toLowerCase() === mat.toLowerCase());
      if (!exists) {
        state.taxonomy.materials.push(mat);
        state.taxonomy.materials.sort((a, b2) => a.localeCompare(b2, 'it', { sensitivity: 'base' }));
        state.taxonomy.addedMaterials[mat.toLowerCase()] = nowIso;
        changed = true;
      }
    }

    if (changed) await saveTaxonomy(true);
    return { brandObj: bObj, modelObj: findModelObj(bObj, m) };
  }

  function getBrandComboItems() {
    const map = new Map();
    for (const b of state.taxonomy.brands) {
      const cnt = state.parts.filter((p) => ATT.vaBene(p, b.name)).length;
      map.set(b.name.toLowerCase(), { label: b.name, code: b.code, count: cnt, removable: true });
    }
    for (const bn of ATT.marche(state.parts)) {
      if (!map.has(bn.toLowerCase())) map.set(bn.toLowerCase(), { label: bn, code: '', count: 1, removable: false });
    }
    return Array.from(map.values());
  }

  function getModelComboItems(brandName) {
    const bObj = findBrandObj(brandName);
    const map = new Map();
    if (bObj) {
      for (const m of bObj.models || []) {
        const cnt = state.parts.filter((p) => ATT.vaBene(p, bObj.name, m.name)).length;
        map.set(m.name.toLowerCase(), { label: m.name, code: m.code, count: cnt, removable: true });
      }
    }
    if (String(brandName || '').trim()) {
      for (const mn of ATT.modelli(state.parts, brandName)) {
        if (!map.has(mn.toLowerCase())) map.set(mn.toLowerCase(), { label: mn, code: '', count: 1, removable: false });
      }
    }
    return Array.from(map.values());
  }

  function getMaterialComboItems() {
    const list = new Set(state.taxonomy.materials || []);
    for (const p of state.parts) {
      const mat = getPartMaterial(p);
      if (mat) list.add(mat);
    }
    return Array.from(list).map((mat) => ({
      label: mat,
      code: '',
      count: state.parts.filter((p) => getPartMaterial(p).toLowerCase() === mat.toLowerCase()).length,
      removable: (state.taxonomy.materials || []).some((x) => x.toLowerCase() === mat.toLowerCase())
    }));
  }

  function refreshBrandAndModelControls() {
    const brandItems = getBrandComboItems().sort((a, b) => a.label.localeCompare(b.label, 'it', { sensitivity: 'base' }));
    if (brandCombo) brandCombo.setOptions(brandItems);

    if (modelCombo && brandCombo) {
      const curBrand = brandCombo.getValue();
      modelCombo.setOptions(getModelComboItems(curBrand));
      modelCombo.setAddPrefix(curBrand ? `Aggiungi modello per ${curBrand}:` : 'Aggiungi modello:');
    }

    if (materialCombo) materialCombo.setOptions(getMaterialComboItems());

    const brandSel = $('brand-filter');
    const prevBrand = brandSel.value;
    brandSel.innerHTML = '<option value="">Tutte le marche</option>';
    for (const b of brandItems) {
      const opt = document.createElement('option');
      opt.value = b.label;
      opt.textContent = b.code ? `[${b.code}] ${b.label}` : b.label;
      brandSel.appendChild(opt);
    }
    brandSel.value = brandItems.some((b) => b.label === prevBrand) ? prevBrand : '';
    state.brandFilter = brandSel.value;
    refreshCatalogModelFilter();

    const aBrandSel = $('asset-brand-filter');
    const prevABrand = aBrandSel.value;
    aBrandSel.innerHTML = '<option value="">Tutte le marche</option>';
    for (const b of brandItems) {
      const opt = document.createElement('option');
      opt.value = b.label;
      opt.textContent = b.code ? `[${b.code}] ${b.label}` : b.label;
      aBrandSel.appendChild(opt);
    }
    aBrandSel.value = brandItems.some((b) => b.label === prevABrand) ? prevABrand : '';
    state.assetBrandFilter = aBrandSel.value;
  }

  function refreshCatalogModelFilter() {
    const modelSel = $('model-filter');
    if (!state.brandFilter) {
      modelSel.classList.add('hidden');
      modelSel.innerHTML = '<option value="">Tutti i modelli</option>';
      state.modelFilter = '';
      return;
    }
    const items = getModelComboItems(state.brandFilter).sort((a, b) => a.label.localeCompare(b.label, 'it', { sensitivity: 'base' }));
    const prev = state.modelFilter;
    modelSel.innerHTML = '<option value="">Tutti i modelli</option>';
    for (const m of items) {
      const opt = document.createElement('option');
      opt.value = m.label;
      opt.textContent = m.code ? `[${m.code}] ${m.label}` : m.label;
      modelSel.appendChild(opt);
    }
    modelSel.value = items.some((m) => m.label === prev) ? prev : '';
    state.modelFilter = modelSel.value;
    modelSel.classList.toggle('hidden', items.length === 0);
  }

  // ---------- Sliding Tab Ink Indicator ----------
  function syncSlidingTabInk(containerEl, activeSelector) {
    if (!containerEl || containerEl.offsetParent === null) return;
    if (containerEl.id === 'main-nav-tabs' && document.body.classList.contains('is-pwa') && window.innerWidth <= 1180) {
      const oldInk = containerEl.querySelector(':scope > .pv-tab-ink');
      if (oldInk) oldInk.remove();
      return;
    }
    const activeEl = containerEl.querySelector(activeSelector);
    if (!activeEl) return;
    let ink = containerEl.querySelector(':scope > .pv-tab-ink');
    if (!ink) {
      ink = document.createElement('span');
      ink.className = 'pv-tab-ink';
      ink.setAttribute('aria-hidden', 'true');
      containerEl.appendChild(ink);
    }
    const left = activeEl.offsetLeft;
    const width = activeEl.offsetWidth;
    if (width <= 0) return;
    ink.style.transform = `translateX(${left}px)`;
    ink.style.width = `${width}px`;
    ink.classList.add('is-ready');
  }

  // ---------- View Navigation ----------
  const viewDirty = { dashboard: true, catalog: true, queue: true, filaments: true, assets: true, settings: true };
  const viewLastSearch = { catalog: null, queue: null, filaments: null, assets: null };
  function markViewsDirty(list) {
    const keys = Array.isArray(list) ? list : ['dashboard', 'catalog', 'queue', 'filaments', 'assets', 'settings'];
    for (let i = 0; i < keys.length; i++) viewDirty[keys[i]] = true;
  }

  function switchView(viewName) {
    if (viewName !== 'filaments' && state.filSelectedGroup) {
      state.filSelectedGroup = null;
      closeFilMenu();
      syncFilamentDetailChrome(false);
    }
    if (state.clientMode && viewName !== 'catalog') return;
    const prevView = state.activeView;
    state.activeView = viewName;

    const labels = { dashboard: 'Dashboard', catalog: 'Ricambi', queue: 'Ordini', filaments: 'Filamenti', assets: 'Archivio', settings: 'Impostazioni' };
    const curSearch = String(state.search || '');
    const needsRender = viewDirty[viewName] !== false
      || (Object.prototype.hasOwnProperty.call(viewLastSearch, viewName) && viewLastSearch[viewName] !== curSearch);

    const applyViewAndContent = () => {
      document.querySelectorAll('#main-nav-tabs .nav-item').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.view === viewName);
      });
      requestAnimationFrame(() => syncSlidingTabInk($('main-nav-tabs'), '.nav-item.active'));

      ['dashboard', 'catalog', 'queue', 'filaments', 'assets', 'settings'].forEach((v) => {
        const sec = $('view-' + v);
        if (sec) sec.classList.toggle('hidden', v !== viewName);
      });

      $('topbar-view-label').textContent = labels[viewName] || 'Studio';
      updateSearchPlaceholder();
      updateResetFiltersVisibility();

      if (needsRender) {
        viewDirty[viewName] = false;
        if (Object.prototype.hasOwnProperty.call(viewLastSearch, viewName)) viewLastSearch[viewName] = curSearch;
        if (viewName === 'dashboard') { if (window.PVDashboard) window.PVDashboard.render(); }
        else if (viewName === 'catalog') renderCatalog();
        else if (viewName === 'queue') renderQueueView();
        else if (viewName === 'filaments') renderFilamentsView();
        else if (viewName === 'assets') renderAssetsView();
        else if (viewName === 'settings') {
          populateSettingsForm();
          switchSettingsTab(state.activeSettingsTab || 'general');
        }
      }
    };

    if (prevView && prevView !== viewName && window.PVMotion) window.PVMotion.cambioVista(prevView, viewName, applyViewAndContent);
    else applyViewAndContent();
  }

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
      requestAnimationFrame(() => syncSlidingTabInk(tabsWrap, '.settings-tab-btn.active'));
    }
    const viewEl = $('view-settings');
    if (viewEl) {
      viewEl.querySelectorAll('[data-settings-panel]').forEach((panel) => {
        panel.classList.toggle('hidden', panel.dataset.settingsPanel !== valid);
      });
    }
  }

  function updateSettingsStatusStrip() {
    const s = state.settings || {};
    const hasCustomStudio = !!(s.companyName && s.companyName.trim() && s.companyName.trim() !== 'PartVault Studio');
    const activePrinters = (state.printers || []).filter((p) => p && !p.deleted);
    const hasDrive = typeof DriveSync !== 'undefined' && DriveSync.isConfigured(s);
    const hasPin = s.lockOnStartup !== false;

    const setPill = (id, text, ok) => {
      const el = $(id);
      if (!el) return;
      el.textContent = text;
      el.classList.toggle('is-ok', !!ok);
    };
    setPill('st-pill-studio', hasCustomStudio ? `Studio: ${s.companyName}` : 'Studio: predefinito', hasCustomStudio);
    setPill('st-pill-printers', `Stampanti: ${activePrinters.length}`, activePrinters.length > 0);
    setPill('st-pill-drive', hasDrive ? 'Drive: collegato' : 'Drive: solo locale', hasDrive);
    setPill('st-pill-pin', hasPin ? 'PIN: attivo' : 'PIN: disattivo', hasPin);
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

  function applyEditorQuickMode(enabled, persist = false) {
    const isQuick = !!enabled;
    state.editorQuickMode = isQuick;
    const form = $('part-form');
    if (form) form.classList.toggle('editor-quick-mode', isQuick);
    const btn = $('btn-editor-mode-toggle');
    if (btn) {
      btn.textContent = isQuick ? 'Mostra tutti i campi' : 'Vista rapida';
      btn.classList.toggle('btn-primary', isQuick);
    }
    const hint = $('editor-quick-hint');
    if (hint) hint.classList.toggle('hidden', !isQuick);
    if (persist) {
      state.settings.editorQuickMode = isQuick;
      Platform.setStorage('settings', state.settings);
    }
  }

  function updateSearchPlaceholder() {
    const inp = $('search-input');
    if (state.clientMode) {
      inp.placeholder = 'Cerca per codice, denominazione, marca, modello o materiale...';
    } else if (state.activeView === 'queue') {
      inp.placeholder = 'Cerca ordine per cliente, codice articolo, filamento o stampante...';
    } else if (state.activeView === 'filaments') {
      inp.placeholder = 'Cerca filamento per codice, modello, tipo, colore, stato o ubicazione...';
    } else if (state.activeView === 'assets') {
      inp.placeholder = 'Cerca articolo, codice (PAN-...), allegato o marca...';
    } else {
      inp.placeholder = 'Cerca per codice, denominazione, marca, modello, materiale, ubicazione o QR...';
    }
    $('btn-search-clear').classList.toggle('hidden', !state.search.trim());
  }

  function updateResetFiltersVisibility() {
    const hasFilter =
      !!state.search.trim() ||
      (state.activeView === 'catalog' && (state.statusFilter !== 'all' || !!state.brandFilter || !!state.modelFilter)) ||
      (state.activeView === 'queue' && (!['active', 'storico'].includes(state.queueStatusFilter) || !!state.queuePrinterFilter || !!state.queuePriorityFilter)) ||
      (state.activeView === 'filaments' && (state.filAvailabilityFilter !== 'all' || !!state.filTypeFilter || !!state.filModelFilter || !!state.filColorFilter || !!state.filGradeFilter || !!state.filLocationFilter)) ||
      (state.activeView === 'assets' && (state.assetTypeFilter !== 'all' || !!state.assetBrandFilter || state.assetSyncFilter !== 'all'));
    $('btn-reset-filters').classList.toggle('hidden', !hasFilter);
  }

  function renderActiveFilterChips() {
    const bar = $('active-filters-bar');
    bar.innerHTML = '';
    const chips = [];

    if (state.statusFilter !== 'all') {
      chips.push({
        label: state.statusFilter === 'low-stock'
          ? 'Filtro: Sotto scorta'
          : state.statusFilter === 'has-3d'
            ? 'Filtro: Con file 3D'
          : state.statusFilter === 'alerts'
            ? 'Filtro: Criticità / In revisione'
            : `Stato: ${displayProjectStatus(state.statusFilter)}`,
        clear: () => {
          state.statusFilter = 'all';
          $('status-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.status === 'all'));
          renderCatalog();
        }
      });
    }
    if (state.brandFilter) {
      chips.push({
        label: `Marca: ${state.brandFilter}`,
        clear: () => {
          state.brandFilter = '';
          state.modelFilter = '';
          $('brand-filter').value = '';
          refreshCatalogModelFilter();
          renderCatalog();
        }
      });
    }
    if (state.modelFilter) {
      chips.push({
        label: `Modello: ${state.modelFilter}`,
        clear: () => {
          state.modelFilter = '';
          $('model-filter').value = '';
          renderCatalog();
        }
      });
    }
    if (state.search.trim()) {
      chips.push({
        label: `Ricerca: "${state.search.trim()}"`,
        clear: () => {
          state.search = '';
          $('search-input').value = '';
          renderCatalog();
        }
      });
    }

    bar.classList.toggle('hidden', chips.length === 0);
    for (const c of chips) {
      const el = document.createElement('span');
      el.className = 'filter-chip';
      const txt = document.createElement('span');
      txt.textContent = c.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '×';
      btn.addEventListener('click', c.clear);
      el.append(txt, btn);
      bar.appendChild(el);
    }
  }

  function resetActiveFilters() {
    state.search = '';
    $('search-input').value = '';
    $('btn-search-clear').classList.add('hidden');
    if (state.activeView === 'catalog') {
      state.statusFilter = 'all';
      state.brandFilter = '';
      state.modelFilter = '';
      $('brand-filter').value = '';
      refreshCatalogModelFilter();
      $('status-filters').querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.status === 'all');
      });
      renderCatalog();
    } else if (state.activeView === 'queue') {
      state.queueStatusFilter = 'active';
      state.queuePrinterFilter = '';
      state.queuePriorityFilter = '';
      $('queue-printer-filter').value = '';
      if ($('queue-priority-filter')) $('queue-priority-filter').value = '';
      $('queue-status-filters').querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.qstatus === 'active');
      });
      renderQueueView();
    } else if (state.activeView === 'filaments') {
      state.filAvailabilityFilter = 'all';
      state.filTypeFilter = '';
      state.filModelFilter = '';
      state.filColorFilter = '';
      state.filGradeFilter = '';
      state.filLocationFilter = '';
      $('fil-type-filter').value = '';
      $('fil-model-filter').value = '';
      if ($('fil-color-filter')) $('fil-color-filter').value = '';
      if ($('fil-grade-filter')) $('fil-grade-filter').value = '';
      $('fil-location-filter').value = '';
      $('fil-availability-filters').querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.favail === 'all');
      });
      renderFilamentsView();
    } else if (state.activeView === 'assets') {
      state.assetTypeFilter = 'all';
      state.assetBrandFilter = '';
      state.assetSyncFilter = 'all';
      $('asset-type-filter').value = 'all';
      $('asset-brand-filter').value = '';
      $('asset-sync-filter').value = 'all';
      renderAssetsView();
    }
    updateResetFiltersVisibility();
  }

  function updateNavCounts() {
    const pBadge = $('nav-count-parts');
    const qBadge = $('nav-count-queue');
    const fBadge = $('nav-count-filaments');
    const aBadge = $('nav-count-assets');

    // Badge solo per elementi che richiedono azione (zero rumore su totali/zeri)
    const alertParts = state.parts.filter((p) => p && !p.deleted && (p.status === 'Da sistemare' || isPartLowStock(p))).length;
    if (pBadge) {
      pBadge.textContent = String(alertParts);
      pBadge.classList.toggle('hidden', alertParts === 0);
      pBadge.classList.toggle('badge-alert', alertParts > 0);
    }

    const readyJobs = getActiveQueueJobs().filter((j) => j.status === 'Pronto').length;
    if (qBadge) {
      qBadge.textContent = String(readyJobs);
      qBadge.classList.toggle('hidden', readyJobs === 0);
      qBadge.classList.toggle('badge-ready', readyJobs > 0);
    }

    // v9.3.22: si conta il filamento (somma delle sue bobine), come nella Dashboard
    const lowSpools = getFilamentGroups().filter((g) => g.level !== 'ok').length;
    if (fBadge) {
      fBadge.textContent = String(lowSpools);
      fBadge.classList.toggle('hidden', lowSpools === 0);
      fBadge.classList.toggle('badge-alert', lowSpools > 0);
    }

    if (aBadge) {
      aBadge.textContent = '';
      aBadge.classList.add('hidden');
    }
  }

  // ---------- Security & PIN Lock ----------
  function isPendingRemotePinBootstrap() {
    const hasEndpoint = !!((state.settings.bridgeUrl || '').trim() && DriveSync.parseFolderId(state.settings.driveFolderUrl));
    const hasSecret = !!(state.settings.bridgeSecret || '').trim();
    return hasEndpoint && !hasSecret && (state.settings.syncEngine || 'bridge') === 'bridge';
  }

  function showLockScreen(purpose = 'startup') {
    state.lockPurpose = purpose;
    $('lock-pin-input').value = '';
    $('lock-error').textContent = '';
    const pendingRemote = isPendingRemotePinBootstrap();
    if (purpose === 'exit-client') {
      $('lock-title').textContent = 'Esci da Modalità Cliente';
      $('lock-subtitle').textContent = 'Inserisci il PIN per tornare allo studio operativo completo.';
      $('lock-cancel-btn').classList.remove('hidden');
    } else if (pendingRemote) {
      $('lock-title').textContent = state.settings.companyName || 'Accesso Team';
      $('lock-subtitle').textContent = 'Inserisci il PIN del team per collegare e sincronizzare questo dispositivo.';
      $('lock-cancel-btn').classList.add('hidden');
    } else {
      $('lock-title').textContent = 'Accesso protetto';
      $('lock-subtitle').textContent = 'Inserisci il PIN per accedere all\'archivio PartVault.';
      $('lock-cancel-btn').classList.add('hidden');
    }
    const defHint = $('lock-default-hint');
    if (defHint) {
      defHint.classList.add('hidden');
      if (!pendingRemote) {
        Platform.sha256('1234').then((h1234) => {
          if (defHint) defHint.classList.toggle('hidden', state.settings.pinHash !== h1234);
        }).catch(() => {});
      }
    }
    $('lock-screen').classList.remove('hidden');
    setExtensionSessionUnlocked(false);
    setTimeout(() => { if (!document.body.classList.contains('pv-touch')) $('lock-pin-input').focus(); }, 40);
  }

  function isSuspiciousAutofillSearch(val) {
    const v = String(val || '').trim();
    if (!v) return false;
    if (/^https?:\/\/script\.google\.com\/macros\//i.test(v)) return true;
    const bUrl = String((state.settings && state.settings.bridgeUrl) || '').trim();
    if (bUrl && v === bUrl) return true;
    const dUrl = String((state.settings && state.settings.driveFolderUrl) || '').trim();
    if (dUrl && v === dUrl) return true;
    return false;
  }

  function scrubGlobalSearchAutofill() {
    const inp = $('search-input');
    if (!inp) return;
    if (!_userTypedGlobalSearch && inp.dataset.pvAllowSearchProgrammatic !== '1') {
      if (inp.value || isSuspiciousAutofillSearch(state.search)) {
        inp.value = '';
        state.search = '';
        if ($('btn-search-clear')) $('btn-search-clear').classList.add('hidden');
        updateResetFiltersVisibility();
        if (state.activeView === 'catalog') renderCatalog();
        else if (state.activeView === 'queue') renderQueueView();
        else if (state.activeView === 'filaments') renderFilamentsView();
        else if (state.activeView === 'assets') renderAssetsView();
      }
    }
  }

  function unlockGlobalSearchForUser() {
    const inp = $('search-input');
    if (!inp) return;
    _userTypedGlobalSearch = true;
    if (inp.readOnly) inp.readOnly = false;
  }

  function hideLockScreen() {
    $('lock-screen').classList.add('hidden');
    setExtensionSessionUnlocked(true);
    $('lock-pin-input').value = '';
    $('lock-error').textContent = '';
    setTimeout(scrubGlobalSearchAutofill, 90);
    setTimeout(scrubGlobalSearchAutofill, 450);
  }

  let _pinUnlockBusy = false;
  async function handlePinSubmit(e) {
    e.preventDefault();
    if (_pinUnlockBusy) return;
    const entered = $('lock-pin-input').value.trim();
    if (!entered) return;
    const enteredHash = await Platform.sha256(entered);
    const pendingRemote = isPendingRemotePinBootstrap();
    const canTryRemote = !!((state.settings.bridgeUrl || '').trim() && DriveSync.parseFolderId(state.settings.driveFolderUrl) && (state.settings.syncEngine || 'bridge') === 'bridge');

    // 1) Dispositivo già collegato: verifica locale istantanea (funziona anche 100% offline)
    if (!pendingRemote && enteredHash === state.settings.pinHash) {
      hideLockScreen();
      if (state.lockPurpose === 'exit-client') {
        setClientMode(false);
        showToast('Modalità Operativa ripristinata.', 'success');
      } else {
        if (state.settings.autoSyncEnabled !== false && DriveSync.isConfigured(state.settings)) {
          runDriveSyncFlow({ silent: true, checkMetaFirst: false });
        }
      }
      state.lastActivity = Date.now();
      return;
    }

    // 2) Nuovo dispositivo (team_config.js solo PIN) oppure fallback se il PIN team è stato cambiato da un collega
    if (canTryRemote && typeof DriveSync !== 'undefined' && typeof DriveSync.unlockWithPin === 'function') {
      _pinUnlockBusy = true;
      const submitBtn = document.querySelector('#lock-form button[type="submit"]');
      const prevBtnTxt = submitBtn ? submitBtn.textContent : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Verifica PIN team…';
      }
      try {
        const res = await DriveSync.unlockWithPin(state.settings, enteredHash);
        if (res && res.ok && res.secret) {
          state.settings.bridgeSecret = String(res.secret).trim();
          state.settings.pinHash = enteredHash;
          state.settings.pinUpdatedAt = res.pinUpdatedAt || new Date().toISOString();
          if (res.companyName) state.settings.companyName = res.companyName;
          if (typeof res.lockOnStartup === 'boolean') state.settings.lockOnStartup = res.lockOnStartup;
          if (res.autoLockMinutes !== undefined && !isNaN(Number(res.autoLockMinutes))) {
            state.settings.autoLockMinutes = Number(res.autoLockMinutes);
          }
          await saveSettings();
          hideLockScreen();
          if (state.lockPurpose === 'exit-client') {
            setClientMode(false);
            showToast('PIN team verificato · Modalità Operativa ripristinata.', 'success');
          } else {
            showToast(pendingRemote ? 'Dispositivo collegato al team! Sincronizzazione in corso…' : 'PIN team aggiornato e accesso sbloccato.', 'success');
            runDriveSyncFlow({ silent: false, checkMetaFirst: false });
          }
          state.lastActivity = Date.now();
          return;
        }
      } catch (err) {
        $('lock-error').textContent = (err && err.message) ? err.message : 'PIN errato. Riprova.';
        if (!document.body.classList.contains('pv-touch')) $('lock-pin-input').select();
        return;
      } finally {
        _pinUnlockBusy = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = prevBtnTxt || 'Sblocca';
        }
      }
    }

    $('lock-error').textContent = 'PIN errato. Riprova.';
    if (!document.body.classList.contains('pv-touch')) $('lock-pin-input').select();
  }

  function setClientMode(enabled) {
    state.clientMode = enabled;
    document.body.classList.toggle('client-mode', enabled);
    $('client-banner').classList.toggle('hidden', !enabled);

    const stockOpt = $('opt-sort-stock');
    if (stockOpt) {
      stockOpt.disabled = enabled;
      stockOpt.hidden = enabled;
    }
    if (enabled) {
      closeModal('editor-modal');
      if (state.sortBy === 'stock-asc') {
        state.sortBy = 'updated-desc';
        $('sort-select').value = 'updated-desc';
      }
      if ((state.statusFilter === 'Da sistemare' && state.settings.hideWipInClientMode !== false) || state.statusFilter === 'low-stock') {
        state.statusFilter = 'all';
        $('status-filters').querySelectorAll('.seg-btn').forEach((p) => {
          p.classList.toggle('active', p.dataset.status === 'all');
        });
      }
      switchView('catalog');
    }
    renderMaintenanceBanner();
    updateSearchPlaceholder();
    renderCatalog();
  }

  function setupAutoLockMonitor() {
    if (state.autoLockTimerId) {
      clearInterval(state.autoLockTimerId);
      state.autoLockTimerId = null;
    }
    if (!state._autoLockEventsBound) {
      state._autoLockEventsBound = true;
      const bump = () => { state.lastActivity = Date.now(); };
      ['mousemove', 'keydown', 'click', 'touchstart'].forEach((ev) => {
        window.addEventListener(ev, bump, { passive: true });
      });
      window.addEventListener('pagehide', () => {
        if (state.autoLockTimerId) { clearInterval(state.autoLockTimerId); state.autoLockTimerId = null; }
        if (state.pollTimerId) { clearInterval(state.pollTimerId); state.pollTimerId = null; }
      });
    }
    state.autoLockTimerId = setInterval(() => {
      const mins = Number(state.settings.autoLockMinutes || 0);
      if (mins <= 0 || state.clientMode) return;
      if (!$('lock-screen').classList.contains('hidden')) return;
      if (Date.now() - state.lastActivity > mins * 60 * 1000) {
        showLockScreen('startup');
      }
    }, 15000);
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
      showToast('Logo Studio aggiornato! Visibile in header, PIN, Side Panel e PDF.', 'success');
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
    const hasLocalSaved = !!(saved && typeof saved === 'object' && Object.keys(saved).length > 0);
    state.settings = Object.assign({}, DEFAULT_SETTINGS, saved || {});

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
        if (!state.settings.bridgeSecret && TEAM_CONFIG.pinUnlockEnabled !== false) {
          state.settings.lockOnStartup = true;
        }
        await Platform.setStorage('settings', state.settings);
      }
      if (!hasLocalSaved && !state.settings.pinHash && TEAM_CONFIG.defaultPin && String(TEAM_CONFIG.defaultPin).trim().length >= 4) {
        state.settings.pinHash = await Platform.sha256(String(TEAM_CONFIG.defaultPin).trim());
        await Platform.setStorage('settings', state.settings);
      }
    }

    if (!state.settings.pinHash) {
      state.settings.pinHash = await Platform.sha256('1234');
      await Platform.setStorage('settings', state.settings);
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

    $('s-lock-startup').value = String(state.settings.lockOnStartup !== false);
    $('s-autolock').value = String(state.settings.autoLockMinutes || 0);
    $('s-new-pin').value = '';
    $('s-new-pin-confirm').value = '';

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

  // ---------- Data Reload ----------
  async function ensureFilesMetaLoaded(force = false) {
    if (!force && !state.filesMetaDirty) return state.allFiles;
    state.allFiles = await PartDB.getAllFilesMeta();
    state.filesMetaDirty = false;
    return state.allFiles;
  }

  // Una scheda che cambia codice lascia al vecchio codice un segno (movedTo). Qui gli ordini, i modelli
  // di Kit e la selezione del preventivo seguono la scheda, anche se arrivano da un altro dispositivo.
  // Per i cambi fatti prima della 9.4.1 il segno manca: si riconosce la stessa scheda da nome e data di creazione.
  async function riallineaCodiciSpostati(tutte) {
    const vive = new Map(tutte.filter((p) => !p.deleted).map((p) => [p.id, p]));
    const chiuse = new Map(tutte.filter((p) => p.deleted).map((p) => [p.id, p]));
    const nuovo = new Map();
    const trova = (id) => {
      if (vive.has(id) || !chiuse.has(id)) return id;
      if (nuovo.has(id)) return nuovo.get(id);
      let cur = chiuse.get(id);
      for (let giro = 0; cur && cur.deleted && cur.movedTo && giro < 12; giro++) cur = vive.get(cur.movedTo) || chiuse.get(cur.movedTo);
      if (cur && cur.deleted) {
        const vecchia = chiuse.get(id);
        const uguali = !vecchia.createdAt ? [] : Array.from(vive.values()).filter((p) => p.createdAt === vecchia.createdAt && p.name === vecchia.name);
        cur = uguali.length === 1 && !vecchia.movedTo ? uguali[0] : null;
      }
      nuovo.set(id, cur ? cur.id : id);
      return nuovo.get(id);
    };
    const now = new Date().toISOString();
    let ordini = 0;
    for (const j of state.printQueue || []) {
      const id = j && j.partId ? trova(j.partId) : '';
      if (id && id !== j.partId) { j.partId = id; j.updatedAt = now; ordini++; }
    }
    if (ordini) await savePrintQueueToStorage(true);
    let kit = 0;
    for (const t of state.kitTemplates || []) {
      for (const it of t.items || []) {
        const id = trova(it.partId);
        if (id !== it.partId) { it.partId = id; kit++; }
      }
    }
    if (kit) await saveKitTemplatesToStorage();
    for (const id of Array.from(state.selectedQuoteIds)) {
      const id2 = trova(id);
      if (id2 !== id) { state.selectedQuoteIds.delete(id); state.selectedQuoteIds.add(id2); }
    }
    for (const it of state.quoteDraftItems) it.partId = trova(it.partId);
  }

  async function reloadData({ skipPartsQuery = false } = {}) {
    markViewsDirty();
    if (!skipPartsQuery) {
      const tutte = await PartDB.getAllParts(true);
      state.parts = tutte.filter((p) => !p.deleted);
      state.codiciChiusi = new Set(tutte.filter((p) => p.deleted).map((p) => p.id));
      await riallineaCodiciSpostati(tutte);
    }
    state.filesMetaDirty = true;
    const validIds = new Set(state.parts.map((p) => p.id));
    for (const qid of Array.from(state.selectedQuoteIds)) {
      if (!validIds.has(qid)) state.selectedQuoteIds.delete(qid);
    }
    updateQuoteDockUI();
    refreshBrandAndModelControls();
    updateNavCounts();
    renderStats();
    refreshFilamentPickerOptions();
    refreshPrinterPickerOptions();
    renderMaintenanceBanner();
    renderOnboardingBanner();
    updateSettingsStatusStrip();
    if (state.activeView === 'catalog') await renderCatalog();
    else if (state.activeView === 'queue') renderQueueView();
    else if (state.activeView === 'filaments') renderFilamentsView();
    else if (state.activeView === 'assets') await renderAssetsView();
    pvNotify();
  }

  // ---------- Quick Stock Stepper (+/- directly on Catalog Card!) ----------
  // Chi firma un movimento: l'operatore, oppure il dispositivo se il nome è quello di fabbrica
  function firmaMovimento() {
    const nome = String(state.settings.operatorName || '').trim();
    return nome && nome !== 'Operatore Officina' ? nome : getDeviceLabel();
  }
  const nomeOrdine = (job) => `Ordine ${String(job.client || '').trim() || job.bundleName || 'per il magazzino'}`;

  // Tutte le giacenze passano da qui: muovi = carico o scarico, conta = nuovo totale
  function muoviStock(part, delta, dati, opz) {
    const r = PVMovimenti.muovi(part, 'ricambio', delta, Object.assign({ o: firmaMovimento() }, dati), opz);
    part.updatedAt = new Date().toISOString();
    part.updatedBy = state.settings.operatorName || 'Operatore';
    return r;
  }
  // Lo stesso per i grammi delle bobine; la disponibilità segue
  function muoviGrammi(fil, delta, dati) {
    const r = PVMovimenti.muovi(fil, 'bobina', delta, Object.assign({ o: firmaMovimento() }, dati), { daSeVuoto: getFilamentSpoolMetrics(fil).remaining });
    fil.updatedAt = new Date().toISOString();
    fil.updatedBy = state.settings.operatorName || 'Operatore';
    return r;
  }
  function contaGrammi(fil, grammi, dati) {
    const r = PVMovimenti.imposta(fil, 'bobina', grammi, Object.assign({ o: firmaMovimento() }, dati), { daSeVuoto: getFilamentSpoolMetrics(fil).remaining });
    fil.updatedAt = new Date().toISOString();
    fil.updatedBy = state.settings.operatorName || 'Operatore';
    return r;
  }

  // Un movimento scritto a mano dalla finestra Movimenti
  async function registraMovimento(tipo, id, { delta, totale, perche = 'A mano', senzaAnnulla = false }) {
    const conta = totale !== undefined;
    let prima;
    if (tipo === 'ricambio') {
      const part = await PartDB.getPart(id);
      if (!part || part.deleted) return false;
      if (conta) {
        prima = PVMovimenti.imposta(part, 'ricambio', totale, { w: perche, o: firmaMovimento() }).prima;
        part.updatedAt = new Date().toISOString();
        part.updatedBy = state.settings.operatorName || 'Operatore';
      } else {
        const c = Number(part.stock) || 0;
        if (delta < 0 && c + delta < 0) { showToast(c ? `A scaffale ce ne sono solo ${c}.` : 'A scaffale non ce ne sono.', 'error'); return false; }
        prima = muoviStock(part, delta, { w: perche }).prima;
      }
      await PartDB.savePart(part);
      await markPendingSync();
      await reloadData();
      aggiornaStockAperto(part);
    } else {
      const fil = findFilamentById(id);
      if (!fil) return false;
      const r = conta ? contaGrammi(fil, totale, { w: perche }) : muoviGrammi(fil, delta, { w: perche });
      prima = r.prima;
      PVMovimenti.disponibilita(fil, prima);
      await saveFilamentsToStorage(true);
      if (state.activeView === 'filaments') renderFilamentsView();
    }
    if (!senzaAnnulla) {
      playWorkshopBeep('ok');
      showToast(conta ? 'Totale corretto.' : delta > 0 ? 'Carico registrato.' : 'Scarico registrato.', 'success', {
        label: 'Annulla',
        onClick: () => registraMovimento(tipo, id, Object.assign(conta ? { totale: prima } : { delta: -delta }, { perche: 'Annullato: ' + perche, senzaAnnulla: true }))
      });
    }
    return true;
  }

  // La giacenza nelle finestre già aperte su questo ricambio
  function aggiornaStockAperto(part) {
    if (state.editingPartId === part.id && !$('editor-modal').classList.contains('hidden') && state.editorBase) {
      $('f-stock').value = part.stock ?? '';
      state.editorBase['f-stock'] = $('f-stock').value;
    }
    if (state.currentSummaryPartId === part.id && $('psm-stock-val')) $('psm-stock-val').textContent = String(part.stock || 0);
    if (state.selectedCatalogPartId === part.id && !$('catalog-detail-panel').classList.contains('hidden')) renderCatalogDetailPanel(part.id);
  }

  async function adjustPartStock(partId, delta, opts = {}) {
    const idx = state.parts.findIndex((p) => p.id === partId);
    const part = idx >= 0 ? state.parts[idx] : await PartDB.getPart(partId);
    if (!part) return;
    const cur = parseInt(part.stock || 0, 10) || 0;
    if (Math.max(0, cur + delta) === cur) return;
    const next = muoviStock(part, Math.max(-cur, delta), { w: opts.perche || 'A mano' }, { unisciTocchi: true }).dopo;
    const appliedDelta = next - cur;
    if (idx >= 0) state.parts[idx] = part;

    renderStats();
    const cardEl = $('catalog-grid').querySelector(`article.part-card[data-part-id="${CSS.escape(partId)}"]`);
    if (cardEl && state.viewMode === 'grid' && state.statusFilter !== 'low-stock' && state.statusFilter !== 'alerts' && state.sortBy !== 'stock-asc') {
      const qtyEl = cardEl.querySelector('.stock-qty-val');
      if (qtyEl) {
        qtyEl.textContent = String(next);
        qtyEl.classList.remove('pv-bump');
        void qtyEl.offsetWidth;
        qtyEl.classList.add('pv-bump');
      }
      const pillEl = cardEl.querySelector('[data-stock-pill]');
      if (pillEl) {
        const lowNow = isPartLowStock(part);
        pillEl.className = 'cat-stock-pill staff-only' + (lowNow ? ' is-low' : next > 0 ? ' is-ok' : ' is-zero');
        pillEl.textContent = `${next} pz`;
        pillEl.title = lowNow ? 'Sotto scorta' : 'Giacenza';
      }
      const sRow = cardEl.querySelector('.card-stock-row');
      if (sRow) {
        const low = isPartLowStock(part);
        sRow.classList.toggle('is-low', low);
        const lbl = sRow.querySelector('span');
        if (lbl) {
          lbl.style.color = low ? 'var(--danger)' : 'var(--text-muted)';
          const loc = part.stockLocation ? ` · ${part.stockLocation}` : '';
          lbl.textContent = (low ? 'Sotto scorta' : 'Giacenza') + loc;
        }
      }
    } else if (state.activeView === 'catalog') {
      renderCatalog();
    }

    await PartDB.savePart(part);
    await markPendingSync();
    pvNotify();
    if (opts && opts.skipUndo) {
      showToast(`Giacenza ${part.id} ripristinata a ${next} pz.`, 'info');
    } else {
      const sign = appliedDelta > 0 ? `+${appliedDelta}` : String(appliedDelta);
      playWorkshopBeep('step');
      showToast(`Giacenza ${part.id}: ${next} pz (${sign})`, 'success', {
        label: 'Annulla',
        onClick: () => adjustPartStock(partId, -appliedDelta, { skipUndo: true })
      });
    }
  }

  // ---------- 3D Interactive Studio Viewer + Live Background + Snapshot Render ----------
  function applyViewer3DBackground(mode, persist = false) {
    const valid = ['studio-dark', 'studio-light', 'transparent'].includes(mode) ? mode : 'studio-dark';
    const stage = $('viewer3d-stage');
    if (stage) stage.dataset.bg = valid;
    const sel = $('v3d-shot-bg');
    if (sel && sel.value !== valid) sel.value = valid;
    Viewer3D.setBackgroundMode(valid);
    if (persist) {
      state.settings.viewer3dBg = valid;
      Platform.setStorage('settings', state.settings);
    }
  }

  function setViewer3DActivePresetButton(preset) {
    const wrap = $('v3d-view-presets');
    if (!wrap) return;
    wrap.querySelectorAll('button[data-v3d-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.v3dView === preset);
    });
  }

  function resolveViewer3DPlateValue(val) {
    const s = String(val || '');
    if (s.startsWith('prn:')) {
      const pr = findPrinterById(s.slice(4));
      if (!pr) return null;
      const b = normalizePrinterBed(pr);
      return { x: b.x, y: b.y, z: b.z, name: pr.name };
    }
    if (s.startsWith('preset:')) {
      const ps = PRINTER_BED_PRESETS.find((p) => p.key === s.slice(7));
      if (!ps) return null;
      return { x: ps.x, y: ps.y, z: ps.z, name: `${ps.x}×${ps.y}×${ps.z}` };
    }
    return null;
  }

  function applyViewer3DBuildPlate(selVal) {
    const plate = resolveViewer3DPlateValue(selVal);
    const res = Viewer3D.setBuildPlate(plate);
    const badge = $('v3d-plate-badge');
    if (!badge) return;
    if (!plate) {
      badge.className = 'viewer3d-badge hidden';
      return;
    }
    const dimLbl = `${plate.x}×${plate.y}×${plate.z} mm`;
    if (res && res.dims) {
      if (res.fits) {
        badge.className = 'viewer3d-badge is-fit-ok';
        badge.textContent = `Piatto ${plate.name || dimLbl} · ✓ OK`;
      } else {
        badge.className = 'viewer3d-badge is-fit-err';
        badge.textContent = `Piatto ${plate.name || dimLbl} · ⚠ Fuori misura`;
      }
    } else {
      badge.className = 'viewer3d-badge';
      badge.textContent = `Piatto ${plate.name} (${dimLbl})`;
    }
  }

  function inferEstimatorMaterialKey(rawStr) {
    const s = String(rawStr || '').toUpperCase();
    if (s.includes('PETG-CF') || s.includes('PETG CF')) return 'PETG-CF';
    if (s.includes('PA-CF') || s.includes('PA6') || s.includes('PAHT') || s.includes('NYLON')) return 'PA-CF';
    if (s.includes('PETG')) return 'PETG';
    if (s.includes('ASA')) return 'ASA';
    if (s.includes('ABS')) return 'ABS';
    if (s.includes('TPU') || s.includes('TPE') || s.includes('FLEX')) return 'TPU';
    if (s.includes('PC')) return 'PC';
    if (s.includes('PLA')) return 'PLA';
    return 'PETG';
  }

  function resolveEstimatorPricePerKg() {
    const editorIsOpen = !$('editor-modal').classList.contains('hidden');
    if (editorIsOpen && $('f-filament-id') && $('f-filament-id').value) {
      const f = findFilamentById($('f-filament-id').value);
      if (f && f.pricePerKg !== '' && !isNaN(Number(f.pricePerKg)) && Number(f.pricePerKg) > 0) return Number(f.pricePerKg);
    }
    if (state.viewer3dPartId) {
      const p = state.parts.find((x) => x.id === state.viewer3dPartId);
      if (p && p.filamentId) {
        const f = findFilamentById(p.filamentId);
        if (f && f.pricePerKg !== '' && !isNaN(Number(f.pricePerKg)) && Number(f.pricePerKg) > 0) return Number(f.pricePerKg);
      }
    }
    const defKg = Number(state.settings.filamentPricePerKg);
    return Number.isFinite(defKg) && defKg > 0 ? defKg : 22;
  }

  function updateViewer3DWeightEstimator() {
    const bar = $('v3d-est-bar');
    if (!bar) return;
    const stats = Viewer3D.getCurrentMeshStats ? Viewer3D.getCurrentMeshStats() : null;
    if (!stats || !stats.volumeCm3 || stats.volumeCm3 <= 0 || state.clientMode) {
      bar.classList.add('hidden');
      state.viewer3dLastEstGrams = null;
      return;
    }
    bar.classList.remove('hidden');
    const mat = ($('v3d-est-mat') && $('v3d-est-mat').value) || 'PETG';
    const infillPct = parseFloat(($('v3d-est-infill') && $('v3d-est-infill').value) || '20');
    const wallMm = parseFloat(($('v3d-est-walls') && $('v3d-est-walls').value) || '1.3');
    const pricePerKg = resolveEstimatorPricePerKg();
    const est = Viewer3D.estimateWeightShellCore({ material: mat, infillPct, wallMm, pricePerKg });
    if (!est) {
      bar.classList.add('hidden');
      state.viewer3dLastEstGrams = null;
      return;
    }
    state.viewer3dLastEstGrams = est.weightGrams;
    $('v3d-est-geom').textContent = `Vol: ${est.volumeCm3.toLocaleString('it-IT', { maximumFractionDigits: 1 })} cm³ · Sup: ${est.surfaceCm2.toLocaleString('it-IT', { maximumFractionDigits: 1 })} cm²`;
    $('v3d-est-weight').textContent = `~${est.weightGrams.toLocaleString('it-IT', { maximumFractionDigits: 1 })} g`;
    $('v3d-est-cost').textContent = est.materialCost !== null ? `· ${formatMoney(est.materialCost)} (${pricePerKg} €/kg)` : '';
    const editorIsOpen = !$('editor-modal').classList.contains('hidden');
    if ($('btn-v3d-apply-weight')) {
      $('btn-v3d-apply-weight').classList.toggle('hidden', !editorIsOpen || state.clientMode);
    }
  }

  async function open3DViewerForBlob(blob, filename, partId = null) {
    state.viewer3dPartId = partId || null;
    state.viewer3dFilename = filename || 'modello_3d';
    $('v3d-filename').textContent = filename || 'Modello 3D';
    $('v3d-dims-badge').textContent = 'Analisi geometria 3D...';
    $('v3d-tris-badge').classList.add('hidden');
    if ($('v3d-est-bar')) $('v3d-est-bar').classList.add('hidden');
    $('btn-v3d-rotate').textContent = 'Pausa';
    $('btn-v3d-wire').textContent = 'Wireframe';
    $('btn-v3d-wire').classList.remove('active');
    if ($('btn-v3d-overhang')) $('btn-v3d-overhang').classList.remove('active');
    if ($('v3d-overhang-angle')) {
      $('v3d-overhang-angle').classList.add('hidden');
      $('v3d-overhang-angle').value = '45';
    }
    Viewer3D.setOverhangMode(false);
    Viewer3D.setOverhangAngle(45);
    $('btn-v3d-grid').classList.add('active');
    setViewer3DActivePresetButton('iso');

    const editorIsOpen = !$('editor-modal').classList.contains('hidden');
    $('btn-v3d-apply-dims').classList.toggle('hidden', !editorIsOpen || state.clientMode);
    $('btn-v3d-snapshot').classList.toggle('hidden', state.clientMode || (!editorIsOpen && !partId));

    applyViewer3DBackground(state.settings.viewer3dBg || 'studio-dark', false);
    Viewer3D.setGridVisible(true);
    Viewer3D.setOnAutoRotateChange((running) => {
      $('btn-v3d-rotate').textContent = running ? 'Pausa' : 'Riprendi';
    });

    openModal('viewer3d-modal');
    const loader = $('viewer3d-loader');
    if (loader) loader.classList.remove('hidden');

    try {
      const info = await Viewer3D.loadBlob($('viewer3d-canvas'), blob, filename);
      $('v3d-dims-badge').textContent = `Ingombro: ${info.dimensionsText}`;
      $('v3d-tris-badge').textContent = info.mode === 'gcode'
        ? `G-code 3D · ${(info.segments || 0).toLocaleString('it-IT')} tratti`
        : `${(info.triangles || 0).toLocaleString('it-IT')} triangoli`;
      $('v3d-tris-badge').classList.remove('hidden');
      if (info.mode === 'mesh' && $('v3d-est-mat')) {
        let matHint = '';
        if (editorIsOpen && $('f-material') && $('f-material').value) matHint = $('f-material').value;
        else if (partId) {
          const partObj = state.parts.find((p) => p.id === partId);
          if (partObj) matHint = getPartMaterial(partObj);
        }
        if (matHint) $('v3d-est-mat').value = inferEstimatorMaterialKey(matHint);
      }
      updateViewer3DWeightEstimator();

      const plateSel = $('v3d-printer-plate');
      if (plateSel) {
        let targetPrnId = '';
        if (editorIsOpen && $('f-printer-id') && $('f-printer-id').value) {
          targetPrnId = $('f-printer-id').value;
        } else if (partId) {
          const partObj = state.parts.find((p) => p.id === partId);
          if (partObj && partObj.printerId) targetPrnId = partObj.printerId;
        }
        if (!targetPrnId) {
          const defPrn = getDefaultPrinter();
          if (defPrn) targetPrnId = defPrn.id;
        }
        const optVal = targetPrnId ? ('prn:' + targetPrnId) : '';
        plateSel.value = Array.from(plateSel.options).some((o) => o.value === optVal) ? optVal : '';
        applyViewer3DBuildPlate(plateSel.value);
      }
    } catch (err) {
      $('v3d-dims-badge').textContent = 'Errore lettura 3D: ' + err.message;
      showToast(err.message, 'error');
    } finally {
      if (loader) loader.classList.add('hidden');
    }
  }

  function findFileRefInCatalog(fileId, partId = null) {
    const inspect = (p) => {
      if (!p) return null;
      const groups = [
        ['attachment', p.attachments || []],
        ['asset', p.assets || []],
        ['photo', p.photos || []]
      ];
      for (const [kind, arr] of groups) {
        const hit = arr.find((x) => x && x.id === fileId);
        if (hit) return { part: p, ref: hit, kind };
      }
      return null;
    };
    if (partId) {
      const direct = inspect(state.parts.find((p) => p.id === partId));
      if (direct) return direct;
    }
    for (const p of state.parts) {
      const hit = inspect(p);
      if (hit) return hit;
    }
    return null;
  }

  function cache3DBlobInRam(fileId, blob, name, partId) {
    if (!state.v3dRamCache) state.v3dRamCache = new Map();
    if (state.v3dRamCache.has(fileId)) state.v3dRamCache.delete(fileId);
    state.v3dRamCache.set(fileId, { blob, name, partId });
    // Keep at most 5 models in session RAM (0 MB persisted on disk)
    while (state.v3dRamCache.size > 5) {
      const oldestKey = state.v3dRamCache.keys().next().value;
      state.v3dRamCache.delete(oldestKey);
    }
  }

  async function open3DViewerForFileId(fileId, fallbackName = '', partId = null) {
    // 1) Local IndexedDB (instant, offline)
    const rec = await PartDB.getFile(fileId);
    if (rec && rec.blob) {
      await open3DViewerForBlob(rec.blob, rec.name || fallbackName, partId || rec.partId || null);
      return;
    }

    // 2) Session RAM cache (already streamed in this session, 0 MB on disk)
    if (state.v3dRamCache && state.v3dRamCache.has(fileId)) {
      const cached = state.v3dRamCache.get(fileId);
      await open3DViewerForBlob(cached.blob, cached.name || fallbackName, partId || cached.partId || null);
      return;
    }

    // 3) On-Demand streaming from Google Drive directly into RAM (no IndexedDB save)
    const found = findFileRefInCatalog(fileId, partId);
    if (!found || !found.ref || !found.ref.driveFileId) {
      showToast('File 3D non ancora sincronizzato su Google Drive.', 'error');
      return;
    }
    if (!DriveSync.isConfigured(state.settings)) {
      showToast('File 3D non presente in locale e Google Drive non configurato.', 'error');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast('Sei offline: questo file 3D non è in locale.', 'error');
      return;
    }

    const fname = found.ref.name || fallbackName || 'modello_3d';
    $('v3d-filename').textContent = fname;
    $('v3d-dims-badge').textContent = 'Caricamento 3D da Google Drive…';
    $('v3d-tris-badge').classList.add('hidden');
    if ($('v3d-est-bar')) $('v3d-est-bar').classList.add('hidden');
    openModal('viewer3d-modal');
    const loader = $('viewer3d-loader');
    const loaderTxt = loader ? loader.querySelector('span') : null;
    if (loader) loader.classList.remove('hidden');
    if (loaderTxt) loaderTxt.textContent = 'Caricamento modello 3D da Drive (in RAM)…';

    try {
      const blob = await DriveSync.downloadFileBlobOnDemand(state.settings, found.part, found.ref, found.kind);
      if (loaderTxt) loaderTxt.textContent = 'Elaborazione geometria 3D…';
      if (!blob || blob.size === 0) throw new Error('File 3D vuoto o non leggibile.');
      cache3DBlobInRam(fileId, blob, fname, found.part ? found.part.id : partId);
      await open3DViewerForBlob(blob, fname, found.part ? found.part.id : partId);
    } catch (err) {
      if (loader) loader.classList.add('hidden');
      if (loaderTxt) loaderTxt.textContent = 'Elaborazione geometria 3D…';
      close3DViewer();
      showToast('Errore caricamento 3D da Drive: ' + (err && err.message ? err.message : String(err)), 'error');
    }
  }

  async function download3DViewerSnapshotPng() {
    const bgMode = ($('v3d-shot-bg') && $('v3d-shot-bg').value) || 'studio-dark';
    try {
      const pngBlob = await Viewer3D.captureSnapshot({ background: bgMode, includeGrid: false });
      const base = (state.viewer3dFilename || 'render_3d').replace(/\.[^.]+$/, '');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(pngBlob);
      a.download = `${base}_render_${bgMode}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2500);
      showToast('Immagine PNG render scaricata.', 'success');
    } catch (err) {
      showToast('Errore export PNG 3D: ' + err.message, 'error');
    }
  }

  async function capture3DViewerSnapshotAsCover() {
    const bgMode = ($('v3d-shot-bg') && $('v3d-shot-bg').value) || 'studio-dark';
    const editorIsOpen = !$('editor-modal').classList.contains('hidden');
    try {
      const pngBlob = await Viewer3D.captureSnapshot({ background: bgMode, includeGrid: false });
      const now = new Date().toISOString();

      if (editorIsOpen) {
        const partId = $('f-id').value.trim();
        const partName = $('f-name').value.trim();
        const id = randomFileId('ph');
        const url = URL.createObjectURL(pngBlob);
        state.editorPhotos.forEach((p) => { p.isCover = false; });
        state.editorPhotos.unshift({
          id,
          name: buildStandardFilename(partId, partName, 'photo', 1, 'render_3d.png', 'image/png'),
          origName: 'render_3d.png',
          mime: 'image/png',
          size: pngBlob.size,
          blob: pngBlob,
          url,
          isCover: true,
          coverAt: now,
          isNew: true,
          driveFileId: null,
          createdAt: now
        });
        setEditorDirty(true);
        recomputeEditorFilenames();
        renderEditorPhotos();
        switchMediaDockTab('photo');
        close3DViewer();
        showToast('Scatto Render 3D impostato come Foto Copertina (salva la scheda per inviarlo su Drive).', 'success');
        return;
      }

      const targetPartId = state.viewer3dPartId;
      if (!targetPartId) {
        showToast('Nessuna scheda associata a questo modello 3D.', 'error');
        return;
      }
      const part = await PartDB.getPart(targetPartId);
      if (!part) {
        showToast('Scheda articolo non trovata.', 'error');
        return;
      }

      const pSegs = DriveSync.getProjectPathSegments(part);
      const prevPhotos = Array.isArray(part.photos) ? part.photos : [];
      const existingNames = new Set(prevPhotos.map((ph) => String(ph.name || '').toLowerCase()));
      let idxCand = prevPhotos.length + 1;
      const fileId = randomFileId('ph');
      let photoName = buildStandardFilename(part.id, part.name, 'photo', idxCand, 'render_3d.png', 'image/png', fileId);
      while (existingNames.has(photoName.toLowerCase())) {
        idxCand++;
        photoName = buildStandardFilename(part.id, part.name, 'photo', idxCand, 'render_3d.png', 'image/png', fileId);
      }

      await PartDB.saveFile({
        id: fileId,
        partId: part.id,
        kind: 'photo',
        name: photoName,
        mime: 'image/png',
        size: pngBlob.size,
        blob: pngBlob,
        driveFileId: null,
        driveBrandFolder: pSegs.brandFolder,
        driveModelFolder: pSegs.modelFolder,
        driveProjectFolder: pSegs.projectFolder,
        createdAt: now
      });
      state.photoUrlCache.set(fileId, URL.createObjectURL(pngBlob));

      for (const ph of prevPhotos) ph.isCover = false;
      prevPhotos.unshift({
        id: fileId,
        name: photoName,
        mime: 'image/png',
        size: pngBlob.size,
        isCover: true,
        coverAt: now,
        driveFileId: null,
        driveBrandFolder: pSegs.brandFolder,
        driveModelFolder: pSegs.modelFolder,
        driveProjectFolder: pSegs.projectFolder,
        createdAt: now
      });
      part.photos = prevPhotos;
      part.updatedAt = now;
      part.updatedBy = state.settings.operatorName || 'Operatore';
      await PartDB.savePart(part);

      close3DViewer();
      await markPendingSync();
      await reloadData();
      if (!$('bundle-modal').classList.contains('hidden') && state.currentBundlePartId === part.id) {
        await openBundleModal(part.id, 'photo');
      }
      showToast(`Render 3D salvato in ${pSegs.displayPath} come copertina di ${part.id}.`, 'success');
    } catch (err) {
      showToast('Errore scatto render 3D: ' + err.message, 'error');
    }
  }

  function close3DViewer() {
    Viewer3D.stop();
    state.viewer3dPartId = null;
    closeModal('viewer3d-modal');
  }

  // ---------- Thermal (50x30 / 62x29 / 57x32mm) & A4 QR Label Printing Engine (v4.3) ----------
  const THERMAL_FORMATS = {
    '50x30': { w: 50, h: 30, name: 'Termica 50 × 30 mm', cls: 'thermal-50x30', prevCls: 'fmt-50x30', qrPx: 92 },
    '62x29': { w: 62, h: 29, name: 'Termica 62 × 29 mm (Brother QL)', cls: 'thermal-62x29', prevCls: 'fmt-62x29', qrPx: 92 },
    '57x32': { w: 57, h: 32, name: 'Termica 57 × 32 mm (Dymo)', cls: 'thermal-57x32', prevCls: 'fmt-57x32', qrPx: 96 },
    'a4':    { w: 210, h: 297, name: 'Foglio A4 (Griglia)', cls: '', prevCls: 'fmt-a4', qrPx: 88 }
  };

  function cleanupDynamicPrintPageStyle() {
    const old = document.getElementById('pv-dynamic-page-style');
    if (old) old.remove();
    const sheet = $('print-sheet');
    if (sheet) sheet.className = '';
  }

  function mapPartToLabelItem(p, company) {
    const metaBits = [
      p.model ? `${p.brand} — ${p.model}` : p.brand,
      [getPartMaterial(p), p.dimensions].filter(Boolean).join(' · '),
      p.stockLocation ? `Pos: ${p.stockLocation}` : ''
    ].filter(Boolean);
    return {
      qrValue: p.id,
      topLine: `${company} · ${p.revision || 'Rev. A'}`,
      codeLine: p.id,
      nameLine: p.name,
      metaLine: metaBits.join(' | ')
    };
  }

  function mapFilamentToLabelItem(f, company) {
    const gradeTag = f.reliabilityGrade ? ` · Target ${f.reliabilityGrade}` : '';
    const sp = getFilamentSpoolMetrics(f);
    const metaBits = [
      f.location ? `Pos: ${f.location}` : '',
      sp.tare !== null ? `Tara ${sp.tare}g` : '',
      f.pricePerKg !== '' && f.pricePerKg !== null && !isNaN(Number(f.pricePerKg)) ? `${formatMoney(f.pricePerKg)}/kg` : ''
    ].filter(Boolean);
    return {
      qrValue: f.code,
      topLine: `${company} · ${normalizeFilamentAvailability(f.availability).toUpperCase()}${gradeTag}`,
      codeLine: f.code,
      nameLine: [f.model, f.type, f.colorName].filter(Boolean).join(' · '),
      metaLine: metaBits.join(' | ')
    };
  }

  function updateLabelPrintModalPreview() {
    const req = state.pendingLabelPrint;
    if (!req || !req.items || req.items.length === 0) return;
    const fmtKey = req.format || '50x30';
    const spec = THERMAL_FORMATS[fmtKey] || THERMAL_FORMATS['50x30'];
    const sample = req.items[0];

    $('lp-format-grid').querySelectorAll('button[data-fmt]').forEach((b) => {
      b.classList.toggle('active', b.dataset.fmt === fmtKey);
    });

    const card = $('lp-preview-card');
    card.className = 'label-preview-card ' + spec.prevCls;
    const qrWrap = $('lp-preview-qr');
    qrWrap.innerHTML = '';
    qrWrap.appendChild(QRCodeGen.createSvgElement(sample.qrValue, spec.qrPx));

    $('lp-preview-top').textContent = sample.topLine;
    $('lp-preview-code').textContent = sample.codeLine;
    $('lp-preview-name').textContent = sample.nameLine;
    $('lp-preview-meta').textContent = sample.metaLine;

    $('lp-hint').textContent = fmtKey === 'a4'
      ? 'Formato A4 standard: griglia a 2 colonne con tratteggio di ritaglio.'
      : `Formato ${spec.name}: seleziona la stampante termica, imposta Carta ${spec.w}×${spec.h} mm, Margini: Nessuno, Scala: 100%.`;
  }

  async function savePendingLabelAsPng() {
    const req = state.pendingLabelPrint;
    if (!req || !req.items || req.items.length === 0) return;
    const fmtKey = req.format && req.format !== 'a4' ? req.format : '50x30';
    const spec = THERMAL_FORMATS[fmtKey] || THERMAL_FORMATS['50x30'];
    const company = state.settings.companyName || 'PartVault Studio';
    const sample = req.kind === 'filament'
      ? mapFilamentToLabelItem(req.items[0], company)
      : mapPartToLabelItem(req.items[0], company);

    const scale = 12; // ~300 DPI (50x30mm -> 600x360px)
    const W = Math.round(spec.w * scale);
    const H = Math.round(spec.h * scale);
    const pad = Math.round(2.4 * scale);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Draw crisp QR matrix on the left
    const mat = QRCodeGen.encodeMatrix(sample.qrValue);
    const qrBox = H - pad * 2;
    const quiet = 2;
    const full = mat.length + quiet * 2;
    const modPx = Math.max(1, Math.floor(qrBox / full));
    const qrReal = modPx * full;
    const qrX = pad;
    const qrY = Math.round((H - qrReal) / 2);

    ctx.fillStyle = '#000000';
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat.length; c++) {
        if (mat[r][c] === 2) {
          ctx.fillRect(qrX + (c + quiet) * modPx, qrY + (r + quiet) * modPx, modPx, modPx);
        }
      }
    }

    // Draw text column on the right
    const tx = qrX + qrReal + Math.round(2.6 * scale);
    const maxW = Math.max(80, W - tx - pad);
    const drawClipped = (text, x, y, maxWidth, font, color = '#000000') => {
      ctx.font = font;
      ctx.fillStyle = color;
      let str = String(text || '');
      while (str.length > 1 && ctx.measureText(str).width > maxWidth) {
        str = str.slice(0, -1);
      }
      if (str !== String(text || '') && str.length > 2) str = str.slice(0, -1) + '…';
      ctx.fillText(str, x, y);
    };

    const drawWrapped = (text, x, y, maxWidth, lineH, maxLines, font, color = '#111111') => {
      ctx.font = font;
      ctx.fillStyle = color;
      const words = String(text || '').split(/\s+/).filter(Boolean);
      const lines = [];
      let cur = '';
      for (const w of words) {
        const test = cur ? cur + ' ' + w : w;
        if (ctx.measureText(test).width <= maxWidth) {
          cur = test;
        } else {
          if (cur) lines.push(cur);
          cur = w;
          if (lines.length >= maxLines - 1) break;
        }
      }
      if (cur && lines.length < maxLines) lines.push(cur);
      lines.forEach((ln, idx) => drawClipped(ln, x, y + idx * lineH, maxWidth, font, color));
      return lines.length;
    };

    ctx.textBaseline = 'top';
    let curY = pad + 2;
    drawClipped(sample.topLine, tx, curY, maxW, '700 22px system-ui, -apple-system, sans-serif', '#444444');
    curY += 32;
    drawClipped(sample.codeLine, tx, curY, maxW, '800 38px ui-monospace, Menlo, Consolas, monospace', '#000000');
    curY += 48;
    const nameLines = drawWrapped(sample.nameLine, tx, curY, maxW, 30, 2, '700 26px system-ui, -apple-system, sans-serif', '#000000');
    curY += nameLines * 30 + 12;
    drawWrapped(sample.metaLine, tx, curY, maxW, 24, 3, '500 20px system-ui, -apple-system, sans-serif', '#333333');

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      showToast('Impossibile generare l\'immagine PNG dell\'etichetta.', 'error');
      return;
    }

    const safeCode = String(sample.codeLine || 'etichetta').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `PartVault_${safeCode}_${fmtKey}.png`;

    // On mobile PWA, prefer native share sheet so the user can send straight to Niimbot / Brother / Phomemo app
    if (!Platform.isExtension && navigator.share) {
      try {
        const pngFile = new File([blob], fileName, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [pngFile] })) {
          await navigator.share({ title: `Etichetta ${sample.codeLine}`, files: [pngFile] });
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2500);
    showToast(`Etichetta PNG (${W}×${H} px) salvata!`, 'success');
  }

  function openLabelPrintModal(kind, items) {
    if (!items || items.length === 0) {
      showToast(kind === 'filament' ? 'Nessun filamento da stampare.' : 'Nessuna scheda selezionata per le etichette QR.', 'info');
      return;
    }
    const defFmt = THERMAL_FORMATS[state.settings.qrLabelFormat] ? state.settings.qrLabelFormat : '50x30';
    state.pendingLabelPrint = { kind, items, format: defFmt };
    $('lp-count-chip').textContent = items.length === 1 ? '1 etichetta' : `${items.length} etichette`;
    $('lp-save-default').checked = true;
    updateLabelPrintModalPreview();
    openModal('label-print-modal');
  }

  async function executePendingLabelPrint() {
    const req = state.pendingLabelPrint;
    if (!req || !req.items || req.items.length === 0) return;
    const fmtKey = req.format || '50x30';
    const spec = THERMAL_FORMATS[fmtKey] || THERMAL_FORMATS['50x30'];

    if ($('lp-save-default').checked && state.settings.qrLabelFormat !== fmtKey) {
      state.settings.qrLabelFormat = fmtKey;
      if ($('s-qr-label-format')) $('s-qr-label-format').value = fmtKey;
      await saveSettings();
    }

    cleanupDynamicPrintPageStyle();
    const sheet = $('print-sheet');
    sheet.innerHTML = '';
    const company = state.settings.companyName || 'PartVault Studio';
    const today = new Date().toLocaleDateString('it-IT');

    if (fmtKey === 'a4') {
      const header = document.createElement('div');
      header.className = 'print-header';
      const titleLbl = req.kind === 'filament' ? 'Etichette Libreria filamenti QR' : 'Etichette Magazzino QR';
      header.innerHTML = `<div class="print-company"></div><div class="print-meta">${titleLbl} · ${today}<br>${req.items.length} etichette</div>`;
      appendPrintBrandBlock(header, company);
      sheet.appendChild(header);

      const grid = document.createElement('div');
      grid.className = 'qr-labels-grid';
      for (const it of req.items) {
        const card = document.createElement('div');
        card.className = 'qr-label-card';
        const qrBox = document.createElement('div');
        qrBox.className = 'qr-label-svg';
        qrBox.appendChild(QRCodeGen.createSvgElement(it.qrValue, 90));
        const info = document.createElement('div');
        info.className = 'qr-label-info';
        const comp = document.createElement('div');
        comp.className = 'qr-label-company';
        comp.textContent = it.topLine;
        const code = document.createElement('div');
        code.className = 'qr-label-code';
        code.textContent = it.codeLine;
        const name = document.createElement('div');
        name.className = 'qr-label-name';
        name.textContent = it.nameLine;
        const meta = document.createElement('div');
        meta.className = 'qr-label-meta';
        meta.textContent = it.metaLine;
        info.append(comp, code, name, meta);
        card.append(qrBox, info);
        grid.appendChild(card);
      }
      sheet.appendChild(grid);
    } else {
      const dynStyle = document.createElement('style');
      dynStyle.id = 'pv-dynamic-page-style';
      dynStyle.textContent = `@media print { @page { size: ${spec.w}mm ${spec.h}mm; margin: 0; } }`;
      document.head.appendChild(dynStyle);
      sheet.className = `thermal-mode ${spec.cls}`;

      for (const it of req.items) {
        const page = document.createElement('div');
        page.className = 'thermal-label-page';
        const qrBox = document.createElement('div');
        qrBox.className = 'thermal-qr';
        qrBox.appendChild(QRCodeGen.createSvgElement(it.qrValue, 120));
        const info = document.createElement('div');
        info.className = 'thermal-info';
        const top = document.createElement('div');
        top.className = 'thermal-top';
        top.textContent = it.topLine;
        const code = document.createElement('div');
        code.className = 'thermal-code';
        code.textContent = it.codeLine;
        const name = document.createElement('div');
        name.className = 'thermal-name';
        name.textContent = it.nameLine;
        const meta = document.createElement('div');
        meta.className = 'thermal-meta';
        meta.textContent = it.metaLine;
        info.append(top, code, name, meta);
        page.append(qrBox, info);
        sheet.appendChild(page);
      }
    }

    closeModal('label-print-modal');
    const onAfterPrint = () => {
      cleanupDynamicPrintPageStyle();
      window.removeEventListener('afterprint', onAfterPrint);
    };
    window.addEventListener('afterprint', onAfterPrint);
    setTimeout(() => window.print(), 130);
  }

  // ---------- v9.3.2: versione Bridge + Ricostruisci revisioni da Drive ----------
  let bridgeVersionWarned = false;

  function renderBridgeVersionStatus(info) {
    const el = $('bridge-version-status');
    if (!el || !info) return;
    if (info.upToDate) {
      el.textContent = info.folderPinned
        ? `Bridge v${info.version}: sicuro (cartella Drive vincolata) e lettura cartelle attiva.`
        : `Bridge v${info.version}: lettura cartelle attiva (esegui un Sync per vincolare la cartella Drive).`;
      const [mag, min] = String(info.version || '').split('.').map(Number);
      if (mag < 9 || (mag === 9 && min < 6)) el.textContent += ' Con lo script v9.6.0 la vetrina pubblica mostra anche gli altri attrezzi di ogni ricambio.';
    } else if (info.hasSecurityHardening) {
      el.textContent = `Script Google v${info.version}: tutto funziona. Con la v${info.requiredVersion} migliora la lettura delle etichette con Gemini.`;
    } else if (info.canListFiles) {
      el.textContent = `Bridge v${info.version}: lettura cartelle attiva, ma aggiorna lo script alla v${info.requiredVersion} per la protezione cartella (ALLOWED_FOLDER_ID).`;
    } else {
      el.textContent = `Bridge v${info.version}: aggiorna lo script alla v${info.requiredVersion}. Fino ad allora la ricostruzione usa solo i file di questo dispositivo.`;
    }
    el.classList.toggle('is-warn', !info.upToDate);
  }

  async function checkBridgeVersionOnce(engine) {
    if (bridgeVersionWarned || engine !== 'bridge' || !DriveSync.hasBridgeConfigured(state.settings)) return;
    bridgeVersionWarned = true;
    try {
      const info = await DriveSync.getBridgeInfo(state.settings);
      renderBridgeVersionStatus(info);
      if (!info.upToDate) {
        // Una volta sola per versione: dopo resta scritto in Impostazioni
        const chiave = 'pv_bridge_avviso';
        let gia = '';
        try { gia = localStorage.getItem(chiave) || ''; } catch (e) { /* memoria non disponibile */ }
        if (gia !== info.requiredVersion) {
          showToast(`C'è uno script Google più recente (v${info.requiredVersion}): copialo da Impostazioni → Sync e pubblicalo.`, 'info');
          try { localStorage.setItem(chiave, info.requiredVersion); } catch (e) { /* memoria non disponibile */ }
        }
      }
    } catch (e) {
      bridgeVersionWarned = false;
    }
  }

  async function rebuildRevisionsFromDrive() {
    if (state.clientMode) return;
    const ok = await showConfirm({
      title: 'Ricostruisci revisioni da Drive',
      message: 'Per ogni ricambio cerco nella cartella del progetto i file 3D, le foto e i documenti che il catalogo non elenca più e li ricollego alla loro revisione (tramite revisionId). I file eliminati di proposito restano esclusi. Non viene eliminato nulla.',
      okText: 'Avvia ricostruzione',
      danger: false
    });
    if (!ok) return;
    const engine = state.settings.syncEngine || 'bridge';
    let info = null;
    if (engine === 'bridge' && DriveSync.hasBridgeConfigured(state.settings)) {
      try {
        info = await DriveSync.getBridgeInfo(state.settings, { force: true });
        renderBridgeVersionStatus(info);
      } catch (err) {
        showToast('Bridge non raggiungibile: uso solo i file salvati su questo dispositivo.', 'info');
      }
    }
    if (info && !info.canListFiles) {
      showToast(`Bridge v${info.version}: per leggere Drive serve lo script v${info.requiredVersion}. Uso solo i file di questo dispositivo.`, 'info');
    } else if (!info) {
      showToast('Uso solo i file salvati su questo dispositivo.', 'info');
    }

    const parts = (await PartDB.getAllParts(false)).filter((p) => p && !p.deleted);
    const device = getDeviceLabel();
    const operator = state.settings.operatorName || 'Operatore';
    let partsChanged = 0;
    let filesAdded = 0;
    let revsCreated = 0;
    let usedDrive = false;
    const toSave = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      setSyncProgress(`Ricostruzione ${i + 1}/${parts.length}: ${part.id}`, Math.round(((i + 1) / Math.max(1, parts.length)) * 100));
      const src = await DriveSync.collectRebuildSources(state.settings, part, engine);
      if (src.source === 'drive') usedDrive = true;
      const ignoreNames = (state.pendingDriveDeletions || []).filter((d) => d.partId === part.id).map((d) => d.name).filter(Boolean);
      const res = SyncMerge.rebuildFromFiles(part, src.files, { device, operator, ignoreNames, nowIso: new Date().toISOString() });
      if (res.added.length > 0) {
        res.part.updatedBy = operator;
        toSave.push(res.part);
        partsChanged++;
        filesAdded += res.added.length;
        revsCreated += res.revisionsCreated.length;
      }
    }
    if (toSave.length) {
      await PartDB.savePartsBatch(toSave);
      await reloadData();
      await markPendingSync();
    }
    setSyncProgress(
      filesAdded > 0
        ? `Ricostruzione completata: ${filesAdded} file ricollegati su ${partsChanged} schede${revsCreated ? `, ${revsCreated} revisioni ricreate` : ''}.`
        : 'Ricostruzione completata: nessun file mancante nel catalogo.',
      100
    );
    setTimeout(() => $('sync-progress-wrap').classList.add('hidden'), 2400);
    showToast(
      filesAdded > 0
        ? `${filesAdded} file ricollegati (${usedDrive ? 'da Drive' : 'da questo dispositivo'}).`
        : `Nessun file da ricollegare (${usedDrive ? 'cartelle Drive controllate' : 'file locali controllati'}).`,
      filesAdded > 0 ? 'success' : 'info'
    );
    if (filesAdded > 0) setTimeout(() => { showRelabelNotices().catch(() => {}); }, 600);
  }

  // ---------- v9.3.2: avviso rinumerazione revisioni + Ristampa etichetta ----------
  const RELABEL_ACK_KEY = 'pv_relabel_ack_v1';
  const relabelShownThisSession = new Set();

  function loadRelabelAcks() {
    try {
      const raw = JSON.parse(localStorage.getItem(RELABEL_ACK_KEY) || '[]');
      return new Set(Array.isArray(raw) ? raw : []);
    } catch (e) {
      return new Set();
    }
  }

  function saveRelabelAcks(set) {
    try {
      localStorage.setItem(RELABEL_ACK_KEY, JSON.stringify(Array.from(set).slice(-500)));
    } catch (e) {}
  }

  function getPendingRelabelNotices() {
    const acks = loadRelabelAcks();
    const out = [];
    const maxAgeMs = 90 * 24 * 60 * 60 * 1000;
    for (const p of state.parts || []) {
      if (!p || p.deleted || !Array.isArray(p.revisionRelabels)) continue;
      for (const n of p.revisionRelabels) {
        if (!n || !n.revisionId || acks.has(n.revisionId)) continue;
        const age = Date.now() - (Date.parse(n.date || 0) || 0);
        if (n.date && age > maxAgeMs) continue;
        const stillCurrentLabel = (p.revisionHistory || []).some((h) => h.id === n.revisionId && h.rev === n.to);
        if (!stillCurrentLabel) continue;
        out.push(Object.assign({}, n, { partId: p.id, partName: p.name || n.partName || '' }));
      }
    }
    return out;
  }

  async function showRelabelNotices(force = false) {
    if (state.clientMode) return false;
    if ($('lock-screen') && !$('lock-screen').classList.contains('hidden')) return false;
    if ($('confirm-modal') && !$('confirm-modal').classList.contains('hidden')) return false;
    const pending = getPendingRelabelNotices().filter((n) => force || !relabelShownThisSession.has(n.revisionId));
    if (pending.length === 0) {
      if (force) showToast('Nessuna etichetta da ristampare.', 'info');
      return false;
    }
    pending.forEach((n) => relabelShownThisSession.add(n.revisionId));
    const lines = pending.slice(0, 8).map((n) => `• ${n.partId} ${n.partName ? '(' + n.partName + ') ' : ''}— ${n.from} → ${n.to}, creata su ${n.device}`);
    if (pending.length > 8) lines.push(`… e altre ${pending.length - 8}`);
    const ok = await showConfirm({
      title: pending.length === 1 ? 'Revisione rinumerata' : `${pending.length} revisioni rinumerate`,
      message: 'Due dispositivi hanno creato offline la stessa revisione. Nessun file è andato perso: la più recente è stata rinumerata e i suoi file 3D sono stati spostati con lei.\n\n'
        + lines.join('\n')
        + '\n\nLe etichette QR già stampate con la vecchia revisione vanno sostituite.',
      okText: 'Ristampa etichetta',
      cancelText: 'Più tardi',
      danger: false
    });
    if (!ok) return false;
    const ids = Array.from(new Set(pending.map((n) => n.partId)));
    const parts = ids.map((id) => (state.parts || []).find((p) => p.id === id)).filter(Boolean);
    const acks = loadRelabelAcks();
    pending.forEach((n) => acks.add(n.revisionId));
    saveRelabelAcks(acks);
    pvNotify();
    printWarehouseQrLabels(parts);
    return true;
  }

  function printWarehouseQrLabels(partList) {
    if (!partList || partList.length === 0) {
      showToast('Nessuna scheda selezionata per le etichette QR.', 'info');
      return;
    }
    const company = state.settings.companyName || 'PartVault Studio';
    openLabelPrintModal('part', partList.map((p) => mapPartToLabelItem(p, company)));
  }

  // ---------- Client Quote Builder (Quantity + Discount % — STRICTLY NO IVA) ----------
  function updateQuoteDockUI() {
    const cnt = state.selectedQuoteIds.size;
    $('quote-dock').classList.toggle('hidden', cnt === 0);
    document.body.classList.toggle('selecting-quote', cnt > 0);
    $('quote-dock-label').textContent = cnt === 1 ? '1 selezionato' : `${cnt} selezionati`;
    if (cnt === 0) state.quoteDraftItems = [];
  }

  function toggleQuoteSelect(partId) {
    const selected = !state.selectedQuoteIds.has(partId);
    if (selected) state.selectedQuoteIds.add(partId);
    else state.selectedQuoteIds.delete(partId);
    updateQuoteDockUI();

    const cardEl = $('catalog-grid').querySelector(`article.part-card[data-part-id="${CSS.escape(partId)}"]`);
    if (cardEl) {
      cardEl.classList.toggle('selected-quote', selected);
      const chk = cardEl.querySelector('.quote-check');
      if (chk) chk.textContent = selected ? '✓' : '';
      const visible = getFilteredParts();
      const allSel = visible.length > 0 && visible.every((p) => state.selectedQuoteIds.has(p.id));
      $('btn-select-all-visible').textContent = allSel ? 'Deseleziona visibili' : 'Seleziona tutti';
    } else {
      renderCatalog();
    }
  }

  function svuotaCampiPreventivo() {
    $('q-client-name').value = '';
    $('q-discount').value = '0';
    $('q-delivery').value = '';
    $('q-notes').value = '';
  }

  function openQuoteBuilderModal() {
    const selectedParts = state.parts.filter((p) => state.selectedQuoteIds.has(p.id));
    if (selectedParts.length === 0) return;

    // Riaprendo lo stesso preventivo restano quantità e prezzi già scritti; uno nuovo parte vuoto,
    // senza cliente, sconto e note di quello prima.
    const prima = new Map(state.quoteDraftItems.map((it) => [it.partId, it]));
    if (!selectedParts.some((p) => prima.has(p.id))) svuotaCampiPreventivo();
    state.quoteDraftItems = selectedParts.map((p) => {
      const listino = p.price !== '' && p.price !== null && !isNaN(Number(p.price)) ? Number(p.price) : '';
      const it = prima.get(p.id);
      if (!it) return { partId: p.id, qty: 1, unitPrice: listino, listino };
      return { partId: p.id, qty: it.qty, unitPrice: it.unitPrice === it.listino ? listino : it.unitPrice, listino };
    });

    renderQuoteBuilderRows();
    openModal('quote-modal');
  }

  function computeQuoteTotals() {
    let subtotal = 0;
    let hasMissingPrice = false;
    for (const item of state.quoteDraftItems) {
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);
      if (item.unitPrice === '' || isNaN(Number(item.unitPrice))) {
        hasMissingPrice = true;
      } else {
        subtotal += qty * Number(item.unitPrice);
      }
    }
    const discPct = Math.max(0, Math.min(100, parseFloat($('q-discount').value) || 0));
    const discountAmount = subtotal * (discPct / 100);
    const finalTotal = Math.max(0, subtotal - discountAmount);
    return { subtotal, discPct, discountAmount, finalTotal, hasMissingPrice };
  }

  function updateQuoteBuilderSummaryUI() {
    const { subtotal, discPct, discountAmount, finalTotal, hasMissingPrice } = computeQuoteTotals();
    $('qm-count-chip').textContent = `${state.quoteDraftItems.length} articoli`;
    const partsTxt = [`Subtotale: ${formatMoney(subtotal)}`];
    if (discPct > 0) partsTxt.push(`Sconto ${discPct}%: -${formatMoney(discountAmount)}`);
    if (hasMissingPrice) partsTxt.push('(alcuni articoli su richiesta)');
    $('q-subtotal-breakdown').textContent = partsTxt.join(' · ');
    $('q-final-total').textContent = formatMoney(finalTotal);
  }

  function renderQuoteBuilderRows() {
    const tbody = $('quote-builder-tbody');
    tbody.innerHTML = '';

    state.quoteDraftItems.forEach((item, idx) => {
      const p = state.parts.find((x) => x.id === item.partId);
      if (!p) return;

      const tr = document.createElement('tr');

      const tdCode = document.createElement('td');
      const sp = document.createElement('span');
      sp.className = 'id-chip';
      sp.textContent = p.id;
      tdCode.appendChild(sp);

      const tdName = document.createElement('td');
      const nm = document.createElement('div');
      nm.style.fontWeight = '700';
      nm.textContent = p.name;
      const sub = document.createElement('div');
      sub.style.fontSize = '11px';
      sub.style.color = 'var(--text-muted)';
      sub.textContent = [p.model ? `${p.brand} · ${p.model}` : p.brand, getPartMaterial(p)].filter(Boolean).join(' · ');
      tdName.append(nm, sub);

      const tdQty = document.createElement('td');
      tdQty.style.textAlign = 'center';
      const inpQty = document.createElement('input');
      inpQty.type = 'number';
      inpQty.min = '1';
      inpQty.step = '1';
      inpQty.value = String(item.qty);
      inpQty.className = 'form-control quote-qty-input';
      inpQty.addEventListener('input', () => {
        item.qty = Math.max(1, parseInt(inpQty.value, 10) || 1);
        tdSub.textContent = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
          ? formatMoney(item.qty * Number(item.unitPrice))
          : 'Su richiesta';
        updateQuoteBuilderSummaryUI();
      });
      tdQty.appendChild(inpQty);

      const tdUnit = document.createElement('td');
      tdUnit.style.textAlign = 'right';
      const inpPrice = document.createElement('input');
      inpPrice.type = 'number';
      inpPrice.min = '0';
      inpPrice.step = '0.01';
      inpPrice.placeholder = 'Su rich.';
      inpPrice.value = item.unitPrice !== '' ? String(item.unitPrice) : '';
      inpPrice.className = 'form-control';
      inpPrice.style.width = '92px';
      inpPrice.style.textAlign = 'right';
      inpPrice.style.marginLeft = 'auto';
      inpPrice.addEventListener('input', () => {
        item.unitPrice = inpPrice.value !== '' ? parseFloat(inpPrice.value) : '';
        tdSub.textContent = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
          ? formatMoney(item.qty * Number(item.unitPrice))
          : 'Su richiesta';
        updateQuoteBuilderSummaryUI();
      });
      tdUnit.appendChild(inpPrice);

      const tdSub = document.createElement('td');
      tdSub.style.textAlign = 'right';
      tdSub.style.fontWeight = '800';
      tdSub.textContent = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
        ? formatMoney(item.qty * Number(item.unitPrice))
        : 'Su richiesta';

      const tdRem = document.createElement('td');
      const bRem = document.createElement('button');
      bRem.type = 'button';
      bRem.className = 'btn btn-xs btn-danger';
      bRem.textContent = '×';
      bRem.addEventListener('click', () => {
        state.quoteDraftItems.splice(idx, 1);
        state.selectedQuoteIds.delete(p.id);
        updateQuoteDockUI();
        renderCatalog();
        if (state.quoteDraftItems.length === 0) closeModal('quote-modal');
        else renderQuoteBuilderRows();
      });
      tdRem.appendChild(bRem);

      tr.append(tdCode, tdName, tdQty, tdUnit, tdSub, tdRem);
      tbody.appendChild(tr);
    });

    updateQuoteBuilderSummaryUI();
  }

  async function copyQuoteBuilderWhatsApp() {
    if (state.quoteDraftItems.length === 0) return;
    const company = state.settings.companyName || 'PartVault Studio';
    const clientName = $('q-client-name').value.trim();
    const delivery = $('q-delivery').value.trim();
    const notes = $('q-notes').value.trim();
    const { subtotal, discPct, discountAmount, finalTotal, hasMissingPrice } = computeQuoteTotals();

    const lines = [`*Preventivo Ricambi — ${company}*`];
    if (clientName) lines.push(`Cliente: ${clientName}`);
    lines.push('');

    state.quoteDraftItems.forEach((item, idx) => {
      const p = state.parts.find((x) => x.id === item.partId);
      if (!p) return;
      const bm = p.model ? `${p.brand} ${p.model}` : p.brand;
      const mat = getPartMaterial(p);
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);
      const lineSub = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
        ? `${qty} × ${formatMoney(item.unitPrice)} = *${formatMoney(qty * Number(item.unitPrice))}*`
        : `${qty} pz — Su richiesta`;
      lines.push(`${idx + 1}. *${p.name}* (${p.id})`);
      const meta = [bm, mat, p.dimensions].filter(Boolean).join(' · ');
      if (meta) lines.push(`   ${meta}`);
      lines.push(`   ${lineSub}`);
    });

    lines.push('');
    if (discPct > 0) {
      lines.push(`Subtotale: ${formatMoney(subtotal)}`);
      lines.push(`Sconto (${discPct}%): -${formatMoney(discountAmount)}`);
    }
    lines.push(`*Totale Preventivo: ${formatMoney(finalTotal)}*${hasMissingPrice ? ' (esclusi articoli su richiesta)' : ''}`);
    if (delivery) lines.push(`Tempi / Validità: ${delivery}`);
    if (notes) lines.push('', notes);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Preventivo WhatsApp copiato negli appunti!', 'success');
    } catch {
      showToast('Impossibile copiare negli appunti.', 'error');
    }
  }

  async function printQuoteBuilderPdf() {
    if (state.quoteDraftItems.length === 0) return;

    const sheet = $('print-sheet');
    sheet.innerHTML = '';
    const company = state.settings.companyName || 'PartVault Studio';
    const clientName = $('q-client-name').value.trim();
    const delivery = $('q-delivery').value.trim();
    const notes = $('q-notes').value.trim();
    const today = new Date().toLocaleDateString('it-IT');
    const { subtotal, discPct, discountAmount, finalTotal } = computeQuoteTotals();

    const header = document.createElement('div');
    header.className = 'print-header';
    header.innerHTML = `<div class="print-company"></div><div class="print-meta">Preventivo Cliente · ${today}${clientName ? '<br>Spett.le <strong></strong>' : ''}</div>`;
    appendPrintBrandBlock(header, company);
    if (clientName) header.querySelector('.print-meta strong').textContent = clientName;
    sheet.appendChild(header);

    const tbl = document.createElement('table');
    tbl.className = 'print-specs';
    tbl.innerHTML = '<thead><tr><th>Foto</th><th>Codice</th><th>Articolo &amp; Specifiche</th><th style="text-align:center;">Qty</th><th style="text-align:right;">Unitario</th><th style="text-align:right;">Totale</th></tr></thead><tbody></tbody>';
    const tbody = tbl.querySelector('tbody');

    for (const item of state.quoteDraftItems) {
      const p = state.parts.find((x) => x.id === item.partId);
      if (!p) continue;
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);

      const tr = document.createElement('tr');
      const tdImg = document.createElement('td');
      const cover = getCoverPhotoRef(p);
      if (cover) {
        const url = await getPhotoUrl(cover.id);
        if (url) {
          const im = document.createElement('img');
          im.src = url;
          im.className = 'print-quote-thumb';
          tdImg.appendChild(im);
        }
      } else {
        tdImg.textContent = '—';
      }

      const tdId = document.createElement('td');
      tdId.style.fontFamily = 'monospace';
      tdId.style.fontWeight = '700';
      tdId.textContent = p.id;

      const tdName = document.createElement('td');
      const strong = document.createElement('div');
      strong.style.fontWeight = '700';
      strong.textContent = p.name;
      const sub = document.createElement('div');
      sub.style.fontSize = '11.5px';
      sub.style.color = '#475569';
      sub.textContent = [p.model ? `${p.brand} — ${p.model}` : p.brand, getPartMaterial(p), p.dimensions].filter(Boolean).join(' · ');
      tdName.append(strong, sub);

      const tdQty = document.createElement('td');
      tdQty.style.textAlign = 'center';
      tdQty.style.fontWeight = '700';
      tdQty.textContent = String(qty);

      const hasPr = item.unitPrice !== '' && !isNaN(Number(item.unitPrice));
      const tdUnit = document.createElement('td');
      tdUnit.style.textAlign = 'right';
      tdUnit.textContent = hasPr ? formatMoney(item.unitPrice) : 'Su richiesta';

      const tdSub = document.createElement('td');
      tdSub.style.textAlign = 'right';
      tdSub.style.fontWeight = '800';
      tdSub.textContent = hasPr ? formatMoney(qty * Number(item.unitPrice)) : 'Su richiesta';

      tr.append(tdImg, tdId, tdName, tdQty, tdUnit, tdSub);
      tbody.appendChild(tr);
    }
    sheet.appendChild(tbl);

    const totBox = document.createElement('div');
    totBox.className = 'print-price-card';
    let subLine = discPct > 0 ? `Subtotale ${formatMoney(subtotal)} · Sconto ${discPct}% (-${formatMoney(discountAmount)})` : 'Totale Complessivo Preventivo';
    totBox.innerHTML = `<div class="lbl">${subLine}</div><div class="val">${formatMoney(finalTotal)}</div>`;
    sheet.appendChild(totBox);

    if (delivery || notes) {
      const desc = document.createElement('div');
      desc.className = 'print-desc';
      desc.textContent = [delivery ? `Consegna / Validità: ${delivery}` : '', notes].filter(Boolean).join('\n\n');
      sheet.appendChild(desc);
    }

    const foot = document.createElement('div');
    foot.className = 'print-footer';
    foot.innerHTML = `<span></span><span>Preventivo cliente — ${today}</span>`;
    foot.firstChild.textContent = company;
    sheet.appendChild(foot);

    setTimeout(() => window.print(), 140);
  }

  // ---------- VIEW 1: Catalogo Pezzi ----------
  function renderStats() {
    const total = state.parts.length;
    const def = state.parts.filter((p) => p.status === 'Definitivo').length;
    const ada = state.parts.filter((p) => p.status === 'Adattabile').length;
    const alerts = state.parts.filter((p) => p.status === 'Da sistemare' || isPartLowStock(p)).length;

    $('stat-total').textContent = total;
    $('stat-definitivo').textContent = def;
    $('stat-adattabile').textContent = ada;
    $('stat-alerts').textContent = alerts;
    $('stat-definitivo').classList.toggle('is-zero', def === 0);
    $('stat-adattabile').classList.toggle('is-zero', ada === 0);
    $('stat-alerts').classList.toggle('is-zero', alerts === 0);
    if ($('catalog-summary-text')) {
      const bits = [`${total} ${total === 1 ? 'ricambio' : 'ricambi'}`];
      if (alerts > 0) bits.push(`<strong class="sum-danger">${alerts} da controllare</strong>`);
      else if (def > 0) bits.push(`${def} definitivi`);
      $('catalog-summary-text').innerHTML = bits.join(' · ');
    }

    const margins = state.parts
      .map((p) => {
        const totCost = getPartTotalProductionCost(p);
        if (p.price === '' || p.price === null || isNaN(Number(p.price)) || totCost === null) return null;
        return Number(p.price) - totCost;
      })
      .filter((v) => v !== null);

    if (margins.length > 0) {
      $('stat-margin').textContent = formatMoney(margins.reduce((a, b) => a + b, 0) / margins.length);
    } else {
      $('stat-margin').textContent = '—';
    }
  }

  function getFilteredParts() {
    const qRaw = state.search.trim();
    const q = qRaw.toLowerCase();
    const pvSearch = window.PVSearch || null;
    const scoreMap = q ? new Map() : null;

    let list = state.parts.filter((p) => {
      if (state.clientMode && state.settings.hideWipInClientMode !== false && p.status === 'Da sistemare') {
        return false;
      }
      if (state.statusFilter === 'low-stock') {
        if (!isPartLowStock(p)) return false;
      } else if (state.statusFilter === 'has-3d') {
        if (!getFirst3DFileRef(p)) return false;
      } else if (state.statusFilter === 'alerts') {
        if (p.status !== 'Da sistemare' && !isPartLowStock(p)) return false;
      } else if (state.statusFilter !== 'all' && p.status !== state.statusFilter) {
        return false;
      }
      if (!ATT.vaBene(p, state.brandFilter, state.modelFilter)) return false;
      if (q) {
        if (pvSearch && typeof pvSearch.scoreFields === 'function') {
          const sc = pvSearch.scoreFields(qRaw, [
            { text: p.id, weight: 4.5 },
            { text: p.name, weight: 3.5 },
            { text: p.brand, weight: 2.2 },
            { text: p.model, weight: 2.2 },
            { text: ATT.ricerca(p), weight: 2.0 },
            { text: getPartMaterial(p), weight: 1.8 },
            { text: p.dimensions, weight: 1.8 },
            { text: p.revision, weight: 1.2 },
            { text: p.clientNotes, weight: 1.1 },
            { text: state.clientMode ? '' : p.stockLocation, weight: 1.6 },
            { text: state.clientMode ? '' : p.printTime, weight: 1.0 },
            { text: state.clientMode ? '' : p.notes, weight: 1.0 }
          ], p.dimensions || '');
          if (sc <= 0) return false;
          scoreMap.set(p.id, sc);
        } else {
          const hay = [
            p.id, p.revision, p.name, p.brand, p.model, ATT.ricerca(p), getPartMaterial(p), p.dimensions, p.clientNotes,
            state.clientMode ? '' : p.printTime,
            state.clientMode ? '' : p.stockLocation,
            state.clientMode ? '' : p.notes
          ].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
      }
      return true;
    });

    list.sort((a, b) => {
      if (scoreMap) {
        const dScore = (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0);
        if (Math.abs(dScore) > 0.5) return dScore;
      }
      switch (state.sortBy) {
        case 'name-asc': return (a.name || '').localeCompare(b.name || '', 'it');
        case 'id-asc': return (a.id || '').localeCompare(b.id || '', 'it');
        case 'price-desc': return (Number(b.price) || 0) - (Number(a.price) || 0);
        case 'price-asc': return (Number(a.price) || 0) - (Number(b.price) || 0);
        case 'stock-asc': return (Number(a.stock ?? 99999)) - (Number(b.stock ?? 99999));
        case 'updated-desc':
        default:
          return (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0);
      }
    });
    return list;
  }

  function syncCatalogKpiActiveUI() {
    const kpiRow = $('catalog-kpi-row');
    if (!kpiRow) return;
    kpiRow.querySelectorAll('[data-kpi-filter]').forEach((btn) => {
      const f = btn.dataset.kpiFilter;
      const isAct = (f === state.statusFilter) || (f === 'alerts' && (state.statusFilter === 'alerts' || state.statusFilter === 'Da sistemare' || state.statusFilter === 'low-stock'));
      btn.classList.toggle('kpi-active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });
  }

  async function renderCatalog() {
    updateResetFiltersVisibility();
    renderActiveFilterChips();
    syncCatalogKpiActiveUI();
    const list = getFilteredParts();
    const totalVisiblePool = state.clientMode && state.settings.hideWipInClientMode !== false
      ? state.parts.filter((p) => p.status !== 'Da sistemare').length
      : state.parts.length;
    $('catalog-results-count').textContent = list.length === totalVisiblePool
      ? `${list.length} ${list.length === 1 ? 'pezzo' : 'pezzi'}`
      : `${list.length} / ${totalVisiblePool} pezzi`;
    const allSel = list.length > 0 && list.every((p) => state.selectedQuoteIds.has(p.id));
    $('btn-select-all-visible').textContent = allSel ? 'Deseleziona visibili' : 'Seleziona tutti';
    $('btn-select-all-visible').classList.toggle('hidden', list.length === 0);
    const gridEl = $('catalog-grid');
    const tableWrap = $('catalog-table-wrap');
    const tbody = $('catalog-table-body');
    const emptyEl = $('empty-state');
    const moreWrap = $('catalog-load-more');
    resetCatalogObservers();
    if (moreWrap) { moreWrap.innerHTML = ''; moreWrap.classList.add('hidden'); }

    if (list.length === 0) {
      state.catalogRenderList = [];
      state.catalogRenderedCount = 0;
      gridEl.innerHTML = '';
      tbody.innerHTML = '';
      gridEl.classList.add('hidden');
      tableWrap.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      const isFilteredEmpty = state.parts.length > 0;
      $('btn-empty-reset-filters').classList.toggle('hidden', !isFilteredEmpty);
      $('btn-empty-new').classList.toggle('hidden', isFilteredEmpty);
      $('btn-load-demo').classList.toggle('hidden', isFilteredEmpty);
      emptyEl.querySelector('h3').textContent = isFilteredEmpty ? 'Nessun ricambio trovato' : 'Ancora nessun ricambio';
      $('empty-state-msg').textContent =
        !isFilteredEmpty
          ? 'Trascina qui un file .3mf: peso, tempo di stampa, materiale e anteprima si compilano da soli.'
          : 'Prova con un\'altra parola o togli i filtri.';
      return;
    }

    emptyEl.classList.add('hidden');

    state.catalogRenderList = list;
    state.catalogRenderedCount = 0;

    const renderCatalogSlice = (slice, append) => {
      // Batch-prefetch cover photo blobs in 1 single IndexedDB transaction for snappy grid hydration
      const slicePhotoIds = [];
      for (let si = 0; si < slice.length; si++) {
        const cr = getCoverPhotoRef(slice[si]);
        if (cr && cr.id) slicePhotoIds.push(cr.id);
      }
      if (slicePhotoIds.length > 0) {
        prefetchPhotoUrlsBatch(slicePhotoIds).then(() => {
          const imgs = gridEl.querySelectorAll('img[data-lazy-photo-id]');
          imgs.forEach((im) => {
            const fid = im.dataset.lazyPhotoId;
            if (fid && state.photoUrlCache.has(fid)) {
              im.src = state.photoUrlCache.get(fid);
              delete im.dataset.lazyPhotoId;
              if (catalogPhotoObserver) catalogPhotoObserver.unobserve(im);
            }
          });
        });
      }
        if (state.viewMode === 'grid') {
      gridEl.classList.remove('hidden');
      tableWrap.classList.add('hidden');
      const frag = document.createDocumentFragment();

      let cardIdx = 0;
      for (const part of slice) {
        const isSel = state.selectedQuoteIds.has(part.id);
        const mat = getPartMaterial(part);
        const ptStr = tempoPezzo(part);
        const totCost = getPartTotalProductionCost(part);
        const ref3D = getFirst3DFileRef(part);

        const card = document.createElement('article');
        card.className = 'part-card' + (isSel ? ' selected-quote' : '') + (cardIdx < 12 ? ' pv-card-enter' : '');
        if (cardIdx < 12) card.style.setProperty('--stagger-i', String(cardIdx));
        cardIdx++;
        card.dataset.partId = part.id;

        const media = document.createElement('div');
        media.className = 'card-media';

        const coverRef = getCoverPhotoRef(part);
        if (coverRef) {
          const img = document.createElement('img');
          img.alt = part.name;
          img.loading = 'lazy';
          img.decoding = 'async';
          media.appendChild(img);
          observeLazyPhoto(img, coverRef.id);
        } else {
          media.classList.add('no-photo');
          const ph = document.createElement('div');
          ph.className = 'card-placeholder';
          ph.innerHTML = '<svg class="ico" style="width:30px; height:30px;" viewBox="0 0 24 24"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg><span>Nessuna foto</span>';
          media.appendChild(ph);
        }

        const topOverlay = document.createElement('div');
        topOverlay.className = 'card-overlay-top';

        const chk = document.createElement('button');
        chk.type = 'button';
        chk.className = 'quote-check';
        chk.title = 'Seleziona per Preventivo Cliente o Etichette QR';
        chk.setAttribute('aria-label', `Seleziona ${part.id}`);
        chk.textContent = isSel ? '✓' : '';
        chk.dataset.action = 'toggle-quote';
        chk.dataset.partId = part.id;
        topOverlay.appendChild(chk);
        media.appendChild(topOverlay);

        if (ref3D || (part.photos && part.photos.length > 1)) {
          const botPills = document.createElement('div');
          botPills.className = 'card-bottom-pills';
          if (ref3D) {
            const b3d = document.createElement('button');
            b3d.type = 'button';
            b3d.className = 'card-3d-pill';
            b3d.textContent = '3D';
            b3d.title = 'Apri Anteprima 3D interattiva';
            b3d.dataset.action = 'view-3d';
            b3d.dataset.partId = part.id;
            botPills.appendChild(b3d);
          } else {
            botPills.appendChild(document.createElement('span'));
          }
          if (part.photos && part.photos.length > 1) {
            const cnt = document.createElement('span');
            cnt.className = 'card-photo-pill';
            cnt.textContent = `${part.photos.length} foto`;
            botPills.appendChild(cnt);
          }
          media.appendChild(botPills);
        }

        const isActiveDetail = !state.clientMode && state.selectedCatalogPartId === part.id;
        if (isActiveDetail) card.classList.add('is-detail-active');

        const body = document.createElement('div');
        body.className = 'card-body card-body-v2';

        // Row 1: Code + Stock pill (only essential badges)
        const headRow = document.createElement('div');
        headRow.className = 'card-head-row';
        const idPill = document.createElement('span');
        idPill.className = 'id-pill';
        idPill.textContent = part.id;
        idPill.title = 'Clicca per copiare il codice';
        idPill.dataset.action = 'copy-code';
        idPill.dataset.partId = part.id;
        headRow.appendChild(idPill);

        if (!state.clientMode) {
          const stkVal = parseInt(part.stock || 0, 10) || 0;
          const low = isPartLowStock(part);
          const stkPill = document.createElement('span');
          stkPill.className = 'cat-stock-pill staff-only' + (low ? ' is-low' : stkVal > 0 ? ' is-ok' : ' is-zero');
          stkPill.dataset.stockPill = part.id;
          stkPill.textContent = `${stkVal} pz`;
          stkPill.title = low ? 'Sotto scorta' : 'Giacenza';
          headRow.appendChild(stkPill);
        } else if (part.status !== 'Da sistemare') {
          const statusBadge = document.createElement('span');
          statusBadge.className = statusBadgeClass(part.status);
          statusBadge.textContent = displayProjectStatus(part.status);
          headRow.appendChild(statusBadge);
        }
        body.appendChild(headRow);

        // Row 2: Brand · Model + Title
        const brandRow = document.createElement('div');
        brandRow.className = 'card-brand-row';
        const bmSpan = document.createElement('span');
        scriviAttrezzo(bmSpan, part);
        brandRow.appendChild(bmSpan);

        const title = document.createElement('h3');
        title.className = 'card-title';
        title.textContent = part.name;

        // Row 3: Minimal Material pill (with linked filament color dot if available)
        const specs = document.createElement('div');
        specs.className = 'card-specs card-specs-min';
        const linkedFil = findFilamentById(part.filamentId);
        if (linkedFil) {
          const matChip = document.createElement('span');
          matChip.className = 'cat-mat-pill';
          const sw = document.createElement('i');
          sw.className = 'spool-swatch-sm';
          sw.style.background = linkedFil.colorHex || '#6b7280';
          const mt = document.createElement('span');
          mt.textContent = mat || linkedFil.type || linkedFil.model || 'Filamento';
          matChip.append(sw, mt);
          specs.appendChild(matChip);
        } else if (mat) {
          const sp = document.createElement('span');
          sp.className = 'micro-tag mat';
          sp.textContent = mat;
          specs.appendChild(sp);
        }

        body.append(brandRow, title, specs);

        // Footer: Price + single quick action
        const footer = document.createElement('div');
        footer.className = 'card-footer card-footer-v2';

        const priceStack = document.createElement('div');
        priceStack.className = 'price-stack';
        const priceMain = document.createElement('span');
        priceMain.className = 'price-main';
        priceMain.textContent = part.price !== '' && part.price !== null ? formatMoney(part.price) : 'Su richiesta';
        priceStack.appendChild(priceMain);

        const actions = document.createElement('div');
        actions.className = 'card-actions';
        if (!state.clientMode) {
          const btnQueue = document.createElement('button');
          btnQueue.type = 'button';
          btnQueue.className = 'btn btn-xs btn-copper';
          btnQueue.textContent = '+ Coda';
          btnQueue.title = 'Metti questo ricambio in coda di stampa';
          btnQueue.dataset.action = 'add-queue';
          btnQueue.dataset.partId = part.id;
          actions.appendChild(btnQueue);
        } else {
          const btnView = document.createElement('button');
          btnView.type = 'button';
          btnView.className = 'btn btn-sm btn-primary';
          btnView.textContent = 'Dettagli';
          btnView.dataset.action = 'client-view';
          btnView.dataset.partId = part.id;
          actions.appendChild(btnView);
        }

        footer.append(priceStack, actions);
        body.appendChild(footer);
        card.append(media, body);
        frag.appendChild(card);
      }
      if (append) gridEl.appendChild(frag);
      else {
        const arrange = window.PVMotion ? window.PVMotion.flip(gridEl, '.part-card', ['partId']) : null;
        gridEl.replaceChildren(frag);
        if (arrange) arrange();
      }
    } else {
      gridEl.classList.add('hidden');
      tableWrap.classList.remove('hidden');
      const fragT = document.createDocumentFragment();

      for (const part of slice) {
        const tr = document.createElement('tr');
        tr.className = 'clickable';
        tr.dataset.partId = part.id;

        const tdThumb = document.createElement('td');
        const coverRef = getCoverPhotoRef(part);
        if (coverRef) {
          const img = document.createElement('img');
          img.className = 'table-thumb';
          img.alt = '';
          tdThumb.appendChild(img);
          observeLazyPhoto(img, coverRef.id);
        } else {
          tdThumb.textContent = '—';
        }

        const tdId = document.createElement('td');
        const chip = document.createElement('span');
        chip.className = 'id-chip';
        chip.textContent = part.id;
        tdId.appendChild(chip);
        if (!state.clientMode && part.revision) {
          const rv = document.createElement('span');
          rv.className = 'rev-pill staff-only';
          rv.style.marginLeft = '4px';
          rv.textContent = part.revision;
          tdId.appendChild(rv);
        }

        const tdName = document.createElement('td');
        tdName.style.fontWeight = '700';
        tdName.textContent = part.name;

        const tdBrand = document.createElement('td');
        scriviAttrezzo(tdBrand, part);

        const tdStatus = document.createElement('td');
        const badge = document.createElement('span');
        badge.className = statusBadgeClass(part.status);
        badge.textContent = displayProjectStatus(part.status);
        tdStatus.appendChild(badge);

        const ptStr = !state.clientMode ? tempoPezzo(part) : '';
        const tdSpecs = document.createElement('td');
        tdSpecs.textContent = [
          getPartMaterial(part),
          ptStr ? ptStr : '',
          part.weight !== '' && part.weight !== null ? part.weight + ' g' : ''
        ].filter(Boolean).join(' · ') || '—';

        const tdStock = document.createElement('td');
        tdStock.className = 'staff-only';
        if (hasStockTracking(part)) {
          const sp = document.createElement('span');
          sp.className = isPartLowStock(part) ? 'micro-tag low-stock' : 'micro-tag att';
          sp.textContent = `${part.stock ?? 0} pz` + (part.stockLocation ? ` · ${part.stockLocation}` : '');
          tdStock.appendChild(sp);
        } else {
          tdStock.textContent = '—';
        }

        const totCost = getPartTotalProductionCost(part);
        const tdCost = document.createElement('td');
        tdCost.className = 'staff-only';
        tdCost.textContent = totCost !== null ? formatMoney(totCost) : '—';

        const tdPrice = document.createElement('td');
        tdPrice.style.fontWeight = '800';
        tdPrice.textContent = formatMoney(part.price);

        const tdAct = document.createElement('td');
        const wrapAct = document.createElement('div');
        wrapAct.style.display = 'flex';
        wrapAct.style.gap = '4px';
        const btnC = document.createElement('button');
        btnC.type = 'button';
        btnC.className = 'btn btn-xs';
        btnC.textContent = state.clientMode ? 'Scheda' : 'Cliente';
        btnC.dataset.action = 'client-view';
        btnC.dataset.partId = part.id;
        wrapAct.appendChild(btnC);

        const ref3D = getFirst3DFileRef(part);
        if (ref3D) {
          const btn3 = document.createElement('button');
          btn3.type = 'button';
          btn3.className = 'btn btn-xs btn-copper';
          btn3.textContent = '3D';
          btn3.dataset.action = 'view-3d';
          btn3.dataset.partId = part.id;
          wrapAct.appendChild(btn3);
        }
        if (!state.clientMode) {
          const btnQ = document.createElement('button');
          btnQ.type = 'button';
          btnQ.className = 'btn btn-xs';
          btnQ.textContent = 'QR';
          btnQ.dataset.action = 'print-qr';
          btnQ.dataset.partId = part.id;
          wrapAct.appendChild(btnQ);

          const btnDup = document.createElement('button');
          btnDup.type = 'button';
          btnDup.className = 'btn btn-xs';
          btnDup.textContent = 'Duplica';
          btnDup.dataset.action = 'duplicate';
          btnDup.dataset.partId = part.id;
          wrapAct.appendChild(btnDup);
        }
        tdAct.appendChild(wrapAct);

        tr.append(tdThumb, tdId, tdName, tdBrand, tdStatus, tdSpecs, tdStock, tdCost, tdPrice, tdAct);
        fragT.appendChild(tr);
      }
      if (append) tbody.appendChild(fragT); else tbody.replaceChildren(fragT);
    }
    };

    const updateLoadMoreBar = () => {
      if (!moreWrap) return;
      const total = state.catalogRenderList.length;
      const shown = state.catalogRenderedCount;
      if (shown >= total) {
        moreWrap.innerHTML = '';
        moreWrap.classList.add('hidden');
        if (catalogSentinelObserver) { catalogSentinelObserver.disconnect(); catalogSentinelObserver = null; }
        return;
      }
      const remaining = total - shown;
      const nextStep = Math.min(CATALOG_PAGE_SIZE, remaining);
      moreWrap.classList.remove('hidden');
      moreWrap.innerHTML = '';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm catalog-load-more-btn';
      btn.textContent = `Carica altri ${nextStep} articoli (${shown} / ${total})`;
      btn.addEventListener('click', loadNextChunk);
      moreWrap.appendChild(btn);

      if (typeof IntersectionObserver !== 'undefined') {
        if (catalogSentinelObserver) catalogSentinelObserver.disconnect();
        catalogSentinelObserver = new IntersectionObserver((entries) => {
          if (entries.some((e) => e.isIntersecting)) loadNextChunk();
        }, { rootMargin: '320px 0px' });
        catalogSentinelObserver.observe(moreWrap);
      }
    };

    const loadNextChunk = () => {
      const total = state.catalogRenderList.length;
      if (state.catalogRenderedCount >= total) return;
      const start = state.catalogRenderedCount;
      const end = Math.min(total, start + CATALOG_PAGE_SIZE);
      const slice = state.catalogRenderList.slice(start, end);
      state.catalogRenderedCount = end;
      renderCatalogSlice(slice, start > 0);
      updateLoadMoreBar();
    };

    loadNextChunk();
  }

  // ---------- VIEW 1A: REGISTRO ORDINI & CODA DI STAMPA (JOB QUEUE) ----------
  function jobStatusBadgeClass(status) {
    if (status === 'In stampa') return 'qbadge qbadge-printing';
    if (status === 'Pronto') return 'qbadge qbadge-ready';
    if (status === 'Completato') return 'qbadge qbadge-done';
    return 'qbadge qbadge-queued';
  }

  function jobCardStatusClass(status) {
    if (status === 'In stampa') return 'st-printing';
    if (status === 'Pronto') return 'st-ready';
    if (status === 'Completato') return 'st-done';
    return 'st-queued';
  }

  function getJobEstimatedMinutes(job) {
    if (job && job.fromStock) return 0;
    return pianoOrdine(job).minuti;
  }

  // L'ordine diviso in piatti, con quelli già fatti
  function pianoOrdine(job) {
    const part = state.parts.find((p) => p.id === job.partId) || { printTimeMinutes: job.unitMinutes };
    return PZ.piano(part, job.qty, job.platesDone);
  }
  // Minuti che restano da stampare
  const minutiRestanti = (job) => (job && !job.fromStock && job.status !== 'Pronto' && job.status !== 'Completato' ? pianoOrdine(job).restanti : 0);

  // Cambiando stato, i piatti fatti seguono: pronto = tutti, di nuovo in stampa = manca l'ultimo, di nuovo in coda = da capo
  function allineaPiatti(job, prima, ora) {
    const pn = pianoOrdine(job);
    const finito = (s) => s === 'Pronto' || s === 'Completato';
    if (!pn.contati) { delete job.platesDone; return; }
    if (finito(ora)) job.platesDone = pn.piatti;
    else if (finito(prima)) job.platesDone = ora === 'In stampa' ? pn.piatti - 1 : 0;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeJobPriority(p) {
    const v = String(p || 'normale').toLowerCase().trim();
    if (v === 'urgente' || v === 'urgent') return 'urgente';
    if (v === 'alta' || v === 'high') return 'alta';
    return 'normale';
  }

  function getJobPriorityRank(job) {
    const p = normalizeJobPriority(job && job.priority);
    if (p === 'urgente') return 0;
    if (p === 'alta') return 1;
    return 2;
  }

  function parseDueDateDaysDiff(dueStr) {
    if (!dueStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dueStr))) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const parts = String(dueStr).split('-').map(Number);
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function formatJobDueMeta(dueStr, status) {
    if (!dueStr) return null;
    const diff = parseDueDateDaysDiff(dueStr);
    if (diff === null) return null;
    const isClosed = status === 'Completato';
    const [y, m, d] = String(dueStr).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const shortDt = dt.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
    if (isClosed) return { text: shortDt, cls: 'due-muted', urgent: false, diff };
    if (diff < 0) return { text: diff === -1 ? 'Scaduto ieri' : `Scaduto da ${Math.abs(diff)} giorni`, cls: 'due-overdue', urgent: true, diff };
    if (diff === 0) return { text: 'Oggi', cls: 'due-today', urgent: true, diff };
    if (diff === 1) return { text: 'Domani', cls: 'due-soon', urgent: false, diff };
    if (diff <= 3) return { text: shortDt, cls: 'due-soon', urgent: false, diff };
    return { text: shortDt, cls: 'due-ok', urgent: false, diff };
  }

  function getJobWeightGrams(job) {
    if (job && job.fromStock) return 0;
    const part = state.parts.find((p) => p.id === job.partId);
    const unitW = part && part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    return Math.round(unitW * qty * 10) / 10;
  }

  function computeJobsTotalValueEuro(jobsList) {
    const seenBundles = new Set();
    let total = 0;
    for (const j of jobsList) {
      if (j.bundleId && j.bundlePrice !== undefined && j.bundlePrice !== '' && !isNaN(Number(j.bundlePrice))) {
        if (!seenBundles.has(j.bundleId)) {
          seenBundles.add(j.bundleId);
          total += Number(j.bundlePrice);
        }
      } else {
        total += getJobValueEuro(j);
      }
    }
    return Number(total.toFixed(2));
  }

  function getBundleAggregateStatus(bundleJobs) {
    if (!bundleJobs || bundleJobs.length === 0) return 'In coda';
    if (bundleJobs.every((j) => j.status === 'Completato')) return 'Completato';
    if (bundleJobs.every((j) => j.status === 'Pronto' || j.status === 'Completato')) return 'Pronto';
    if (bundleJobs.some((j) => j.status === 'In stampa')) return 'In stampa';
    return 'In coda';
  }

  function getJobValueEuro(job) {
    const part = state.parts.find((p) => p.id === job.partId);
    const unitP = (job.unitPrice !== undefined && job.unitPrice !== '' && !isNaN(Number(job.unitPrice)))
      ? Number(job.unitPrice)
      : (part && part.price !== '' && part.price !== null && !isNaN(Number(part.price)) ? Number(part.price) : 0);
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    return Number((unitP * qty).toFixed(2));
  }

  function isJobUrgentOrDue(job) {
    if (!job || job.status === 'Completato') return false;
    if (normalizeJobPriority(job.priority) === 'urgente') return true;
    const diff = parseDueDateDaysDiff(job.dueDate);
    return diff !== null && diff <= 0;
  }

  function sortQueueJobs(list) {
    const statusRank = { 'In stampa': 0, 'In coda': 1, 'Pronto': 2, 'Completato': 3 };
    const mode = state.queueSortBy || 'priority';
    return list.slice().sort((a, b) => {
      if (mode === 'due') {
        const da = parseDueDateDaysDiff(a.dueDate);
        const db = parseDueDateDaysDiff(b.dueDate);
        const ka = da === null ? 99999 : da;
        const kb = db === null ? 99999 : db;
        if (ka !== kb) return ka - kb;
        return getJobPriorityRank(a) - getJobPriorityRank(b);
      }
      if (mode === 'recent') {
        return (Date.parse(b.updatedAt || b.createdAt || 0) || 0) - (Date.parse(a.updatedAt || a.createdAt || 0) || 0);
      }
      if (mode === 'time-desc') {
        return getJobEstimatedMinutes(b) - getJobEstimatedMinutes(a);
      }
      if (mode === 'client') {
        const ca = String(a.client || 'zzz').toLowerCase();
        const cb = String(b.client || 'zzz').toLowerCase();
        if (ca !== cb) return ca.localeCompare(cb, 'it');
      }
      // Default: 'priority' -> active status first, then urgency, then due date, then newest
      const ra = statusRank[a.status] ?? 9;
      const rb = statusRank[b.status] ?? 9;
      if (ra !== rb && state.queueViewMode !== 'board') return ra - rb;
      const pa = getJobPriorityRank(a);
      const pb = getJobPriorityRank(b);
      if (pa !== pb) return pa - pb;
      const da = parseDueDateDaysDiff(a.dueDate);
      const db = parseDueDateDaysDiff(b.dueDate);
      const ka = da === null ? 99999 : da;
      const kb = db === null ? 99999 : db;
      if (ka !== kb) return ka - kb;
      return (Date.parse(b.updatedAt || b.createdAt || 0) || 0) - (Date.parse(a.updatedAt || a.createdAt || 0) || 0);
    });
  }

  function makeJobCopy(job) {
    const now = new Date().toISOString();
    return Object.assign({}, job, {
      id: randomFileId('job'),
      status: 'In coda',
      createdAt: now,
      updatedAt: now,
      createdBy: state.settings.operatorName || 'Operatore',
      deleted: false,
      completedAt: undefined,
      closedResolution: undefined,
      stockDelta: undefined,
      giro: undefined,
      platesDone: undefined,
      scarti: undefined,
      startedAt: undefined,
      filamentDeductedGrams: undefined,
      filamentDeductions: undefined,
      printerMinutesLogged: undefined
    });
  }

  async function duplicateQueueJob(jobId) {
    const src = state.printQueue.find((j) => j.id === jobId);
    if (!src) return;
    state.printQueue.push(makeJobCopy(src));
    await savePrintQueueToStorage(true);
    renderQueueView();
    showToast(`Ordine ${src.partId} duplicato in coda.`, 'success');
  }

  async function deleteQueueJobById(jobId) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return;
    const ok = await showConfirm({
      title: 'Elimina ordine',
      message: `Rimuovere l'ordine per ${job.partId} (×${job.qty}) dalla coda?`,
      okText: 'Elimina',
      danger: true
    });
    if (!ok) return;
    job.deleted = true;
    job.eliminato = true; // eliminato, non archiviato: non compare nello storico
    job.updatedAt = new Date().toISOString();
    await savePrintQueueToStorage(true);
    renderQueueView();
    showToast(`Ordine ${job.partId} eliminato.`, 'info');
  }

  function createJobMorePopover(job, part) {
    const anchor = document.createElement('div');
    anchor.className = 'pv-popover-anchor q-card-more';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-xs pv-more-trigger q-more-btn';
    btn.textContent = '⋯';
    btn.title = 'Altre azioni ordine';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');

    const menu = document.createElement('div');
    menu.className = 'pv-popover-menu hidden';
    menu.setAttribute('role', 'menu');

    const addItem = (label, onClick, cls = '') => {
      const it = document.createElement('button');
      it.type = 'button';
      it.className = 'pv-popover-item' + (cls ? ' ' + cls : '');
      it.setAttribute('role', 'menuitem');
      it.textContent = label;
      it.addEventListener('click', (ev) => {
        ev.stopPropagation();
        menu.classList.add('hidden');
        btn.setAttribute('aria-expanded', 'false');
        const c = anchor.closest('.queue-card, .q-table-row');
        if (c) c.classList.remove('is-popover-open');
        onClick();
      });
      menu.appendChild(it);
    };
    const addSep = () => {
      const sep = document.createElement('div');
      sep.className = 'pv-popover-sep';
      menu.appendChild(sep);
    };

    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    if (job.status === 'In stampa') {
      const pn = pianoOrdine(job);
      if (pn.contati && pn.attuale < pn.piatti) addItem('Tutti i piatti finiti', () => updateJobStatus(job.id, 'Pronto'));
      addItem('Stampa fallita', () => apriFallita(job.id));
      addItem(`+${qty} Stock e chiudi`, () => completeJobOrder(job.id, true));
      addItem('Chiudi come Consegnato', () => completeJobOrder(job.id, false));
      addItem('Rimetti In coda', () => updateJobStatus(job.id, 'In coda'));
      addSep();
    } else if (job.status === 'In coda') {
      addItem('Segna subito Pronto', () => updateJobStatus(job.id, 'Pronto'));
      addSep();
    } else if (job.status === 'Pronto') {
      if (!job.fromStock) addItem('Da rifare: è venuta male', () => apriFallita(job.id, 100));
      addItem('Riporta In stampa', () => updateJobStatus(job.id, 'In stampa'));
      addItem('Rimetti In coda', () => updateJobStatus(job.id, 'In coda'));
      addSep();
    }

    addItem('Modifica ordine', () => openQueueModal(job.id));
    if (part) {
      addItem('Apri scheda ricambio', () => openPartSummaryModal(part.id));
      addItem('Modifica progetto', () => openEditor(part.id));
    }
    addItem('Duplica / Riordina', () => duplicateQueueJob(job.id));
    addSep();
    addItem('Elimina ordine', () => deleteQueueJobById(job.id), 'is-danger');

    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const willOpen = menu.classList.contains('hidden');
      document.querySelectorAll('.pv-popover-menu:not(.hidden)').forEach((m) => m.classList.add('hidden'));
      document.querySelectorAll('.pv-more-trigger[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
      document.querySelectorAll('.is-popover-open').forEach((el) => el.classList.remove('is-popover-open'));
      if (willOpen) {
        menu.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
        const c = anchor.closest('.queue-card, .q-table-row');
        if (c) c.classList.add('is-popover-open');
      }
    });

    anchor.append(btn, menu);
    return anchor;
  }

  function formatGramsShort(g) {
    if (!g || g <= 0) return '';
    return g >= 1000 ? `${(g / 1000).toFixed(2).replace(/\.00$/, '')} kg` : `${Math.round(g)} g`;
  }

  function renderQueueFilterChips() {
    const bar = $('queue-active-filters-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const chips = [];
    if (state.queueStatusFilter !== 'active' && state.queueStatusFilter !== 'storico') {
      chips.push({
        label: `Stato: ${state.queueStatusFilter === 'all' ? 'Tutti' : state.queueStatusFilter}`,
        clear: () => {
          state.queueStatusFilter = 'active';
          $('queue-status-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.qstatus === 'active'));
          renderQueueView();
        }
      });
    }
    if (state.queuePriorityFilter) {
      const pLbl = { urgente: 'Solo Urgenti', alta: 'Alta o Urgente', overdue: 'Scaduti / Oggi' }[state.queuePriorityFilter] || state.queuePriorityFilter;
      chips.push({
        label: `Priorità: ${pLbl}`,
        clear: () => {
          state.queuePriorityFilter = '';
          if ($('queue-priority-filter')) $('queue-priority-filter').value = '';
          renderQueueView();
        }
      });
    }
    if (state.queuePrinterFilter) {
      const prn = findPrinterById(state.queuePrinterFilter);
      chips.push({
        label: `Stampante: ${prn ? prn.name : state.queuePrinterFilter}`,
        clear: () => { state.queuePrinterFilter = ''; $('queue-printer-filter').value = ''; renderQueueView(); }
      });
    }
    if (state.search.trim()) {
      chips.push({
        label: `Ricerca: "${state.search.trim()}"`,
        clear: () => { state.search = ''; $('search-input').value = ''; $('btn-search-clear').classList.add('hidden'); renderQueueView(); }
      });
    }
    bar.classList.toggle('hidden', chips.length === 0);
    for (const c of chips) {
      const el = document.createElement('span');
      el.className = 'filter-chip';
      const txt = document.createElement('span');
      txt.textContent = c.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '×';
      btn.addEventListener('click', c.clear);
      el.append(txt, btn);
      bar.appendChild(el);
    }
  }

  function syncQueueKpiActiveUI() {
    const row = $('queue-kpi-row');
    if (!row) return;
    row.querySelectorAll('[data-q-kpi]').forEach((btn) => {
      const k = btn.dataset.qKpi;
      const isAct = k === 'urgent'
        ? (state.queuePriorityFilter === 'overdue' || state.queuePriorityFilter === 'urgente')
        : (!state.queuePriorityFilter && k === state.queueStatusFilter);
      btn.classList.toggle('kpi-active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });
  }

  function renderQueueView() {
    updateResetFiltersVisibility();
    refreshPrinterPickerOptions();
    renderQueueFilterChips();
    syncQueueKpiActiveUI();

    if ($('queue-view-mode')) {
      $('queue-view-mode').querySelectorAll('[data-qview]').forEach((b) => {
        const active = b.dataset.qview === state.queueViewMode;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    if ($('queue-sort-select')) $('queue-sort-select').value = state.queueSortBy || 'priority';
    if ($('queue-priority-filter')) $('queue-priority-filter').value = state.queuePriorityFilter || '';

    const allJobs = getActiveQueueJobs();
    const q = state.search.trim().toLowerCase();

    const activeJobs = allJobs.filter((j) => j.status !== 'Completato');
    const cntUrgent = activeJobs.filter(isJobUrgentOrDue).length;
    const cntQueued = allJobs.filter((j) => j.status === 'In coda').length;
    const cntPrinting = allJobs.filter((j) => j.status === 'In stampa').length;
    const cntReady = allJobs.filter((j) => j.status === 'Pronto').length;
    const cntDone = allJobs.filter((j) => j.status === 'Completato').length;
    const printAndQueueJobs = allJobs.filter((j) => j.status === 'In coda' || j.status === 'In stampa');
    const activeEstMins = printAndQueueJobs.reduce((acc, j) => acc + minutiRestanti(j), 0);
    const activeGrams = printAndQueueJobs.reduce((acc, j) => acc + getJobWeightGrams(j), 0);
    const activeValue = computeJobsTotalValueEuro(activeJobs);

    if ($('q-stat-urgent')) {
      $('q-stat-urgent').textContent = cntUrgent;
      $('q-stat-urgent').classList.toggle('is-zero', cntUrgent === 0);
      $('q-stat-urgent').classList.toggle('danger', cntUrgent > 0);
    }
    $('q-stat-queued').textContent = cntQueued;
    $('q-stat-printing').textContent = cntPrinting;
    $('q-stat-ready').textContent = cntReady;
    const loadStr = [
      activeEstMins > 0 ? formatPrintTime(activeEstMins) : '0m',
      activeGrams > 0 ? formatGramsShort(activeGrams) : ''
    ].filter(Boolean).join(' · ');
    $('q-stat-time').textContent = loadStr;
    if ($('q-stat-value')) {
      $('q-stat-value').textContent = activeValue > 0 ? formatMoney(activeValue) : '—';
      $('q-stat-value').classList.toggle('is-zero', activeValue <= 0);
    }
    $('q-stat-done').textContent = cntDone;
    $('q-stat-queued').classList.toggle('is-zero', cntQueued === 0);
    $('q-stat-printing').classList.toggle('is-zero', cntPrinting === 0);
    $('q-stat-ready').classList.toggle('is-zero', cntReady === 0);
    if ($('btn-clear-done-jobs')) $('btn-clear-done-jobs').disabled = cntDone === 0;
    if ($('queue-summary-text')) {
      const openCnt = activeJobs.length;
      const bits = [`${openCnt} ${openCnt === 1 ? 'ordine attivo' : 'ordini attivi'}`];
      if (cntUrgent > 0) bits.push(`<strong class="sum-danger">${cntUrgent} urgenti/scad.</strong>`);
      if (cntPrinting > 0) bits.push(`${cntPrinting} in stampa`);
      if (cntReady > 0) bits.push(`<strong class="sum-ok">${cntReady} ${cntReady === 1 ? 'pronto' : 'pronti'}</strong>`);
      if (activeEstMins > 0) bits.push(formatPrintTime(activeEstMins));
      if (activeValue > 0) bits.push(formatMoney(activeValue));
      $('queue-summary-text').innerHTML = bits.join(' · ');
    }

    const storico = state.queueStatusFilter === 'storico';
    $('view-queue').classList.toggle('is-storico', storico);
    if (storico) {
      $('queue-empty').classList.add('hidden');
      $('queue-list').className = 'queue-list';
      window.PVMagazzino.disegnaStorico($('queue-list'));
      return;
    }

    let filtered = allJobs.filter((j) => {
      if (state.queueStatusFilter === 'active' && j.status === 'Completato') return false;
      else if (!['active', 'all'].includes(state.queueStatusFilter) && j.status !== state.queueStatusFilter) return false;
      if (state.queuePrinterFilter && j.printerId !== state.queuePrinterFilter) return false;
      if (state.queuePriorityFilter === 'urgente' && normalizeJobPriority(j.priority) !== 'urgente') return false;
      if (state.queuePriorityFilter === 'alta' && !['urgente', 'alta'].includes(normalizeJobPriority(j.priority))) return false;
      if (state.queuePriorityFilter === 'overdue' && !isJobUrgentOrDue(j)) return false;
      if (q) {
        const part = state.parts.find((p) => p.id === j.partId);
        const fil = findFilamentById(j.filamentId || (part && part.filamentId) || '');
        const prn = findPrinterById(j.printerId || (part && part.printerId) || '');
        const hay = [
          j.client, j.orderRef, j.partId, j.partName, j.notes, j.status, j.priority,
          part ? part.brand : '', part ? part.model : '',
          fil ? `${fil.code} ${fil.model} ${fil.colorName} ${fil.location}` : '',
          prn ? prn.name : ''
        ].filter(Boolean).join(' ');
        if (window.PVSearch && typeof window.PVSearch.matchText === 'function') {
          if (!window.PVSearch.matchText(state.search, hay)) return false;
        } else if (!hay.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    filtered = sortQueueJobs(filtered);
    $('queue-results-count').textContent = `${filtered.length} ${filtered.length === 1 ? 'ordine' : 'ordini'}`;

    const listEl = $('queue-list');
    const emptyEl = $('queue-empty');
    const arrange = window.PVMotion ? window.PVMotion.flip(listEl, '.queue-card', ['jobId', 'bundleId']) : null;
    listEl.innerHTML = '';

    if (filtered.length === 0) {
      listEl.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      const hasFilteredEmpty = allJobs.length > 0;
      $('btn-queue-empty-reset').classList.toggle('hidden', !hasFilteredEmpty);
      $('queue-empty-msg').textContent = !hasFilteredEmpty
        ? 'Crea un ordine di produzione qui oppure accoda un articolo direttamente da Progetti o dal Preventivatore.'
        : 'Nessun ordine corrisponde ai filtri o alla ricerca corrente.';
      return;
    }

    listEl.classList.remove('hidden');
    emptyEl.classList.add('hidden');

    const previste = window.PVDashboard && window.PVDashboard.finiPreviste ? window.PVDashboard.finiPreviste() : new Map();
    const buildQueueCard = (job, { hideStatusBadge = false } = {}) => {
      const part = state.parts.find((p) => p.id === job.partId);
      const fil = findFilamentById(job.filamentId || (part && part.filamentId) || '');
      const prn = findPrinterById(job.printerId || (part && part.printerId) || '');
      const totalMins = getJobEstimatedMinutes(job);
      const totalGrams = getJobWeightGrams(job);
      const totalValue = getJobValueEuro(job);
      const pn = pianoOrdine(job);
      const scarti = PZ.scarti(job);
      const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
      const prio = normalizeJobPriority(job.priority);
      const due = formatJobDueMeta(job.dueDate, job.status);

      const card = document.createElement('article');
      card.className = 'queue-card q-card-v2 ' + jobCardStatusClass(job.status) + (prio !== 'normale' ? ` q-prio-${prio}` : '');
      card.dataset.jobId = job.id;
      card.dataset.jobStatus = job.status;
      if (prn) card.dataset.printerId = prn.id;

      if (job.status !== 'Completato') {
        card.draggable = true;
        card.addEventListener('dragstart', (ev) => {
          state.draggingJobId = job.id;
          card.classList.add('is-dragging');
          try {
            ev.dataTransfer.effectAllowed = 'move';
            ev.dataTransfer.setData('text/plain', job.id);
          } catch { /* ignore */ }
        });
        card.addEventListener('dragend', () => {
          state.draggingJobId = null;
          card.classList.remove('is-dragging');
          document.querySelectorAll('.queue-col.is-drop-target').forEach((c) => c.classList.remove('is-drop-target'));
        });
      }

      // Clicking card surface opens quick edit modal
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('button, a, select, input, .pv-popover-anchor')) return;
        openQueueModal(job.id);
      });

      // Top row: Thumb + Title / Code / Qty + Priority dot
      const top = document.createElement('div');
      top.className = 'q2-top';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'q2-thumb-wrap';
      const cover = part ? getCoverPhotoRef(part) : null;
      if (cover) {
        const img = document.createElement('img');
        img.className = 'queue-thumb q2-thumb';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = job.partName || '';
        thumbWrap.appendChild(img);
        getPhotoUrl(cover.id).then((u) => { if (u && img.isConnected) img.src = u; });
      } else {
        const ph = document.createElement('div');
        ph.className = 'queue-thumb q2-thumb';
        ph.textContent = (job.partId || '3D').slice(0, 6);
        thumbWrap.appendChild(ph);
      }

      const headInfo = document.createElement('div');
      headInfo.className = 'q2-head-info';

      const title = document.createElement('h3');
      title.className = 'queue-title q2-title';
      title.textContent = (part && part.name) || job.partName || 'Pezzo';

      const subLine = document.createElement('div');
      subLine.className = 'q2-sub-line';
      if (prio === 'urgente') {
        const pChip = document.createElement('span');
        pChip.className = 'q-prio-chip is-urgente';
        pChip.textContent = 'Urgente';
        subLine.appendChild(pChip);
      } else if (prio === 'alta') {
        const pChip = document.createElement('span');
        pChip.className = 'q-prio-chip is-alta';
        pChip.textContent = 'Alta';
        subLine.appendChild(pChip);
      }
      if (!hideStatusBadge) {
        const stBadge = document.createElement('span');
        stBadge.className = jobStatusBadgeClass(job.status);
        stBadge.textContent = job.status;
        subLine.appendChild(stBadge);
      }
      const idChip = document.createElement('span');
      idChip.className = 'id-chip';
      idChip.textContent = job.partId || '—';
      subLine.appendChild(idChip);

      if (job.orderRef) {
        const refChip = document.createElement('span');
        refChip.className = 'q-ref-chip';
        refChip.textContent = job.orderRef;
        subLine.appendChild(refChip);
      }

      headInfo.append(title, subLine);

      const qtyBadge = document.createElement('div');
      qtyBadge.className = 'q2-qty-badge';
      qtyBadge.textContent = `×${qty}`;
      qtyBadge.title = `Quantità: ${qty} pz`;

      top.append(thumbWrap, headInfo, qtyBadge);

      // Meta row: compact chips without noisy prefixes
      const metaRow = document.createElement('div');
      metaRow.className = 'queue-meta-row q2-meta';

      if (job.client) {
        const cl = document.createElement('span');
        cl.className = 'q-chip q-chip-client';
        cl.textContent = job.client;
        metaRow.appendChild(cl);
      }
      if (due) {
        const dChip = document.createElement('span');
        dChip.className = 'q-chip q-chip-due ' + due.cls;
        dChip.textContent = due.text;
        metaRow.appendChild(dChip);
      }
      if (due && previste.has(job.id) && previste.get(job.id) > fineGiorno(job.dueDate)) {
        const tChip = document.createElement('span');
        tChip.className = 'q-chip q-chip-tardi';
        tChip.textContent = `Pronto ${quandoBreve(previste.get(job.id))}`;
        tChip.title = 'Con la coda di adesso arriva dopo la consegna richiesta';
        metaRow.appendChild(tChip);
      }
      if (pn.piatti > 1 && pn.fatti > 0 && (job.status === 'In stampa' || job.status === 'In coda')) {
        const pc = document.createElement('span');
        pc.className = 'q-chip';
        pc.textContent = job.status === 'In stampa' ? `Piatto ${pn.attuale} di ${pn.piatti}` : `${pn.fatti} di ${pn.piatti} piatti già fatti`;
        metaRow.appendChild(pc);
      }
      if (scarti.length) {
        const fc = document.createElement('span');
        fc.className = 'q-chip q-chip-fallita';
        fc.textContent = scarti.length === 1 ? 'Fallita una volta' : `Fallita ${scarti.length} volte`;
        fc.title = scarti.map((s) => [s.w, s.n].filter(Boolean).join(': ')).join('\n');
        metaRow.appendChild(fc);
      }
      if (prn) {
        const pt = document.createElement('span');
        pt.className = 'q-chip';
        pt.textContent = prn.name;
        metaRow.appendChild(pt);
      }
      if (fil) {
        const spM = getFilamentGroupMetrics(fil);
        const lowForJob = totalGrams > 0 && spM.remaining < totalGrams;
        const fc = document.createElement('span');
        fc.className = 'filament-chip q-chip-fil' + (lowForJob ? ' is-short' : '');
        const sw = document.createElement('span');
        sw.className = 'spool-swatch-sm';
        sw.style.background = fil.colorHex || '#6b7280';
        const tx = document.createElement('span');
        tx.textContent = lowForJob
          ? `${spM.code} · ${Math.round(spM.remaining)}/${Math.round(totalGrams)}g!`
          : `${spM.code}${totalGrams > 0 ? ' · ' + Math.round(totalGrams) + 'g' : ''}`;
        fc.title = `${fil.model || ''} ${fil.type || ''} ${fil.colorName || ''} — residuo ${Math.round(spM.remaining)} g${spM.count > 1 ? ' su ' + spM.count + ' bobine' : ''} (${fil.location || 'n.d.'})`;
        fc.append(sw, tx);
        metaRow.appendChild(fc);
      } else if (part && getPartMaterial(part)) {
        const mp = document.createElement('span');
        mp.className = 'q-chip';
        mp.textContent = getPartMaterial(part) + (totalGrams > 0 ? ` · ${Math.round(totalGrams)}g` : '');
        metaRow.appendChild(mp);
      }
      if (job.status === 'Completato' && job.closedResolution) {
        const resTag = document.createElement('span');
        resTag.className = 'q-chip q-chip-done';
        resTag.textContent = job.closedResolution;
        metaRow.appendChild(resTag);
      }

      // Live Bambu Lab telemetry bar (only when printing on a connected Bambu printer)
      const bambuSlot = document.createElement('div');
      bambuSlot.className = 'q2-bambu-slot';
      bambuSlot.dataset.jobBambuSlot = prn ? prn.id : '';
      if (job.status === 'In stampa' && prn && window.PVBambuBridge) {
        const snap = window.PVBambuBridge.getSnapshot(prn.id);
        if (snap && snap.connected && (snap.gcodeState === 'RUNNING' || snap.gcodeState === 'PREPARE' || snap.gcodeState === 'PAUSE')) {
          const pct = Math.max(0, Math.min(100, Number(snap.mcPercent) || 0));
          const rem = snap.remainingMinutes > 0 ? ` · rest. ${formatPrintTime(snap.remainingMinutes)}` : '';
          const lyr = snap.totalLayerNum > 0 ? `L${snap.layerNum}/${snap.totalLayerNum}` : '';
          bambuSlot.innerHTML = `<div class="q2-live-bar-head"><span><i class="q2-live-dot"></i>Live ${pct}%${lyr ? ' · ' + lyr : ''}${rem}</span></div><div class="q2-live-bar"><i style="width:${pct}%"></i></div>`;
        }
      }

      // Senza telemetria Bambu l'avanzamento è stimato dal tempo di stampa.
      if (job.status === 'In stampa' && !bambuSlot.innerHTML && window.PVDashboard && window.PVDashboard.progressOf) {
        const pr = window.PVDashboard.progressOf(job);
        if (!pr.unknown) {
          const filo = document.createElement('div');
          filo.className = 'q2-filo';
          filo.style.setProperty('--fatto', pr.pct.toFixed(1));
          filo.appendChild(document.createElement('i'));
          const cap = document.createElement('small');
          cap.textContent = pr.text;
          bambuSlot.append(filo, cap);
        }
      }

      // Optional single-line note
      let noteEl = null;
      if (job.notes) {
        noteEl = document.createElement('div');
        noteEl.className = 'q2-note';
        noteEl.textContent = job.notes;
      }

      // Footer strip: summary metrics (time + value) on left, 2+1 actions on right!
      const foot = document.createElement('div');
      foot.className = 'q2-foot';

      const kpis = document.createElement('div');
      kpis.className = 'q2-metrics';
      const kBits = [];
      if (pn.piatti > 1 && !job.fromStock) kBits.push(`${pn.piatti} piatti`);
      if (totalMins > 0) kBits.push(formatPrintTime(totalMins));
      if (totalValue > 0) kBits.push(formatMoney(totalValue));
      kpis.textContent = kBits.join(' · ') || '—';

      const acts = document.createElement('div');
      acts.className = 'queue-actions q2-actions';

      if (job.status === 'In coda') {
        const bStart = document.createElement('button');
        bStart.type = 'button';
        bStart.className = 'btn btn-xs btn-primary';
        bStart.textContent = 'Avvia';
        bStart.addEventListener('click', (ev) => { ev.stopPropagation(); updateJobStatus(job.id, 'In stampa'); });
        acts.appendChild(bStart);
      } else if (job.status === 'In stampa') {
        const bReady = document.createElement('button');
        bReady.type = 'button';
        bReady.className = 'btn btn-xs btn-primary';
        bReady.textContent = pn.contati && pn.attuale < pn.piatti ? `Piatto ${pn.attuale} finito` : 'Pronto';
        bReady.addEventListener('click', (ev) => { ev.stopPropagation(); piattoFinito(job.id); });
        const bFal = document.createElement('button');
        bFal.type = 'button';
        bFal.className = 'btn btn-xs';
        bFal.textContent = 'Fallita';
        bFal.title = 'Segna la stampa fallita e togli il filamento buttato dalla bobina';
        bFal.addEventListener('click', (ev) => { ev.stopPropagation(); apriFallita(job.id); });
        acts.append(bFal, bReady);
      } else if (job.status === 'Pronto') {
        const bStock = document.createElement('button');
        bStock.type = 'button';
        bStock.className = 'btn btn-xs btn-copper';
        bStock.textContent = `+${qty} Stock`;
        bStock.title = 'Aggiungi i pezzi allo stock a scaffale e chiudi';
        bStock.addEventListener('click', (ev) => { ev.stopPropagation(); completeJobOrder(job.id, true); });

        const bClose = document.createElement('button');
        bClose.type = 'button';
        bClose.className = 'btn btn-xs btn-primary';
        bClose.textContent = 'Consegnato';
        bClose.title = 'Chiudi come consegnato al cliente';
        bClose.addEventListener('click', (ev) => { ev.stopPropagation(); completeJobOrder(job.id, false); });
        acts.append(bStock, bClose);
      } else if (job.status === 'Completato') {
        const bRe = document.createElement('button');
        bRe.type = 'button';
        bRe.className = 'btn btn-xs btn-primary';
        bRe.textContent = 'Riordina';
        bRe.addEventListener('click', (ev) => { ev.stopPropagation(); duplicateQueueJob(job.id); });

        const bReopen = document.createElement('button');
        bReopen.type = 'button';
        bReopen.className = 'btn btn-xs';
        bReopen.textContent = 'Riapri';
        bReopen.addEventListener('click', (ev) => { ev.stopPropagation(); updateJobStatus(job.id, 'Pronto', { skipPreCheck: true }); });
        acts.append(bRe, bReopen);
      }

      acts.appendChild(createJobMorePopover(job, part));
      foot.append(kpis, acts);

      card.append(top, metaRow);
      card.appendChild(bambuSlot);
      if (noteEl) card.appendChild(noteEl);
      card.appendChild(foot);
      return card;
    };

    const viewMode = state.queueViewMode || 'board';
    listEl.classList.remove('queue-mode-board-3', 'queue-mode-board-4', 'queue-mode-single', 'queue-mode-clients', 'queue-mode-table');

    // === MODE 1: PER CLIENTE / ORDINI RAGGRUPPATI ===
    if (viewMode === 'clients') {
      listEl.classList.add('queue-mode-clients');
      const groupsMap = new Map();
      for (const job of filtered) {
        const gKey = (job.orderRef ? `${job.orderRef}::${job.client || ''}` : `cli::${(job.client || 'Senza cliente').toLowerCase()}`);
        if (!groupsMap.has(gKey)) {
          groupsMap.set(gKey, {
            key: gKey,
            client: job.client || 'Senza cliente / Scorta',
            orderRef: job.orderRef || '',
            jobs: []
          });
        }
        groupsMap.get(gKey).jobs.push(job);
      }

      const groups = Array.from(groupsMap.values()).map((g) => {
        const totMins = g.jobs.reduce((s, j) => s + getJobEstimatedMinutes(j), 0);
        const totGrams = g.jobs.reduce((s, j) => s + getJobWeightGrams(j), 0);
        const totVal = g.jobs.reduce((s, j) => s + getJobValueEuro(j), 0);
        const doneOrReady = g.jobs.filter((j) => j.status === 'Pronto' || j.status === 'Completato').length;
        const pct = g.jobs.length > 0 ? Math.round((doneOrReady / g.jobs.length) * 100) : 0;
        const openJobs = g.jobs.filter((j) => j.status !== 'Completato');
        const earliestDue = openJobs
          .map((j) => j.dueDate)
          .filter(Boolean)
          .sort()[0] || '';
        const hasUrgent = openJobs.some(isJobUrgentOrDue);
        return { ...g, totMins, totGrams, totVal, doneOrReady, pct, earliestDue, hasUrgent };
      });

      groups.sort((a, b) => (b.hasUrgent ? 1 : 0) - (a.hasUrgent ? 1 : 0) || a.client.localeCompare(b.client, 'it'));

      const frag = document.createDocumentFragment();
      for (const g of groups) {
        const box = document.createElement('section');
        box.className = 'q-group-card' + (g.hasUrgent ? ' is-urgent' : '');

        const head = document.createElement('div');
        head.className = 'q-group-head';

        const hLeft = document.createElement('div');
        hLeft.className = 'q-group-title-wrap';
        const hTitle = document.createElement('h3');
        hTitle.className = 'q-group-title';
        hTitle.textContent = g.client;
        hLeft.appendChild(hTitle);
        if (g.orderRef) {
          const rf = document.createElement('span');
          rf.className = 'q-ref-chip';
          rf.textContent = g.orderRef;
          hLeft.appendChild(rf);
        }
        const dueMeta = formatJobDueMeta(g.earliestDue, 'In coda');
        if (dueMeta) {
          const dm = document.createElement('span');
          dm.className = 'q-chip q-chip-due ' + dueMeta.cls;
          dm.textContent = 'Consegna: ' + dueMeta.text;
          hLeft.appendChild(dm);
        }

        const hRight = document.createElement('div');
        hRight.className = 'q-group-stats';
        const statsBits = [
          `${g.doneOrReady}/${g.jobs.length} pronti`,
          g.totMins > 0 ? formatPrintTime(g.totMins) : '',
          g.totGrams > 0 ? formatGramsShort(g.totGrams) : '',
          g.totVal > 0 ? formatMoney(g.totVal) : ''
        ].filter(Boolean).join(' · ');
        const stSpan = document.createElement('span');
        stSpan.className = 'q-group-meta';
        stSpan.textContent = statsBits;

        const bWa = document.createElement('button');
        bWa.type = 'button';
        bWa.className = 'btn btn-xs';
        bWa.textContent = 'Copia stato';
        bWa.title = 'Copia riepilogo stato ordine per WhatsApp / Email';
        bWa.addEventListener('click', () => {
          const lines = [`Aggiornamento ordine ${g.orderRef ? g.orderRef + ' ' : ''}— ${g.client}:`];
          for (const j of g.jobs) {
            lines.push(`• ${j.qty}× ${j.partName || j.partId} → ${j.status}`);
          }
          if (g.earliestDue) lines.push(`Consegna prevista: ${g.earliestDue}`);
          navigator.clipboard.writeText(lines.join('\n')).then(
            () => showToast('Riepilogo ordine copiato negli appunti!', 'success'),
            () => showToast('Impossibile copiare automaticamente.', 'error')
          );
        });

        const queuedInGrp = g.jobs.filter((j) => j.status === 'In coda');
        hRight.append(stSpan, bWa);
        if (queuedInGrp.length > 1) {
          const bAll = document.createElement('button');
          bAll.type = 'button';
          bAll.className = 'btn btn-xs btn-primary';
          bAll.textContent = `Avvia (${queuedInGrp.length})`;
          bAll.addEventListener('click', async () => {
            const now = new Date().toISOString();
            for (const qj of queuedInGrp) { qj.status = 'In stampa'; qj.updatedAt = now; qj.startedAt = now; }
            await savePrintQueueToStorage(true);
            renderQueueView();
            showToast(`${queuedInGrp.length} ordini di ${g.client} avviati!`, 'success');
          });
          hRight.appendChild(bAll);
        }

        head.append(hLeft, hRight);

        const prog = document.createElement('div');
        prog.className = 'q-group-prog';
        prog.innerHTML = `<i style="width:${g.pct}%"></i>`;

        const body = document.createElement('div');
        body.className = 'q-group-body';
        for (const job of g.jobs) {
          body.appendChild(buildQueueCard(job, { hideStatusBadge: false }));
        }

        box.append(head, prog, body);
        frag.appendChild(box);
      }
      listEl.replaceChildren(frag);
      if (arrange) arrange();
      return;
    }

    // === MODE 2: TABELLA COMPATTA ===
    if (viewMode === 'table') {
      listEl.classList.add('queue-mode-table');
      const wrap = document.createElement('div');
      wrap.className = 'queue-table-wrap table-wrap';
      const tbl = document.createElement('table');
      tbl.className = 'data-table q-data-table';
      tbl.innerHTML = `<thead><tr>
        <th>Articolo</th>
        <th>Cliente / Rif.</th>
        <th>Qtà</th>
        <th>Filamento</th>
        <th>Stampante</th>
        <th>Tempo</th>
        <th>Valore</th>
        <th>Consegna</th>
        <th>Stato</th>
        <th style="text-align:right;">Azioni</th>
      </tr></thead>`;
      const tb = document.createElement('tbody');
      for (const job of filtered) {
        const part = state.parts.find((p) => p.id === job.partId);
        const fil = findFilamentById(job.filamentId || (part && part.filamentId) || '');
        const prn = findPrinterById(job.printerId || (part && part.printerId) || '');
        const totalMins = getJobEstimatedMinutes(job);
        const totalGrams = getJobWeightGrams(job);
        const totalVal = getJobValueEuro(job);
        const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
        const due = formatJobDueMeta(job.dueDate, job.status);
        const prio = normalizeJobPriority(job.priority);

        const tr = document.createElement('tr');
        tr.className = 'q-table-row' + (prio === 'urgente' ? ' is-urgent' : '');
        tr.addEventListener('click', (ev) => {
          if (ev.target.closest('button, select, .pv-popover-anchor')) return;
          openQueueModal(job.id);
        });

        const tdPart = document.createElement('td');
        tdPart.innerHTML = `<div class="qt-part"><strong>${prio !== 'normale' ? `<span class="q-prio-dot is-${prio}"></span>` : ''}${escapeHtml((part && part.name) || job.partName || 'Pezzo')}</strong><small class="mono">${escapeHtml(job.partId || '—')}</small></div>`;

        const tdCli = document.createElement('td');
        tdCli.innerHTML = `<div>${escapeHtml(job.client || '—')}</div>${job.orderRef ? `<small class="q-ref-chip">${escapeHtml(job.orderRef)}</small>` : ''}`;

        const tdQty = document.createElement('td');
        tdQty.className = 'mono';
        tdQty.style.fontWeight = '700';
        tdQty.textContent = `×${qty}`;

        const tdFil = document.createElement('td');
        if (fil) {
          const spM = getFilamentGroupMetrics(fil);
          const short = totalGrams > 0 && spM.remaining < totalGrams;
          tdFil.innerHTML = `<span class="filament-chip q-chip-fil${short ? ' is-short' : ''}"><span class="spool-swatch-sm" style="background:${escapeHtml(fil.colorHex || '#6b7280')}"></span><span>${escapeHtml(spM.code || fil.code)}${totalGrams > 0 ? ' · ' + Math.round(totalGrams) + 'g' : ''}</span></span>`;
        } else {
          tdFil.textContent = part ? (getPartMaterial(part) || '—') : '—';
        }

        const tdPrn = document.createElement('td');
        tdPrn.textContent = prn ? prn.name : '—';

        const tdTime = document.createElement('td');
        tdTime.className = 'mono';
        const pnT = pianoOrdine(job);
        tdTime.textContent = totalMins > 0 ? (pnT.piatti > 1 ? `${pnT.piatti} piatti · ` : '') + formatPrintTime(totalMins) : '—';

        const tdVal = document.createElement('td');
        tdVal.className = 'mono';
        tdVal.textContent = totalVal > 0 ? formatMoney(totalVal) : '—';

        const tdDue = document.createElement('td');
        if (due) tdDue.innerHTML = `<span class="q-chip q-chip-due ${due.cls}">${escapeHtml(due.text)}</span>`;
        else tdDue.textContent = '—';

        const tdSt = document.createElement('td');
        const stSel = document.createElement('select');
        stSel.className = 'form-control qt-status-sel';
        ['In coda', 'In stampa', 'Pronto', 'Completato'].forEach((s) => {
          const opt = document.createElement('option');
          opt.value = s;
          opt.textContent = s;
          if (s === job.status) opt.selected = true;
          stSel.appendChild(opt);
        });
        stSel.addEventListener('change', (ev) => {
          ev.stopPropagation();
          const next = stSel.value;
          if (next === 'Completato') completeJobOrder(job.id, false);
          else updateJobStatus(job.id, next);
        });
        tdSt.appendChild(stSel);

        const tdAct = document.createElement('td');
        tdAct.style.textAlign = 'right';
        tdAct.appendChild(createJobMorePopover(job, part));

        tr.append(tdPart, tdCli, tdQty, tdFil, tdPrn, tdTime, tdVal, tdDue, tdSt, tdAct);
        tb.appendChild(tr);
      }
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
      listEl.replaceChildren(wrap);
      if (arrange) arrange();
      return;
    }

    // === MODE 3: BACHECA KANBAN (DEFAULT) ===
    const isKanban = state.queueStatusFilter === 'active' || state.queueStatusFilter === 'all';
    if (isKanban) {
      const cols = state.queueStatusFilter === 'active'
        ? [
            { status: 'In coda', label: 'In coda', cls: 'col-queued' },
            { status: 'In stampa', label: 'In stampa', cls: 'col-printing' },
            { status: 'Pronto', label: 'Pronto', cls: 'col-ready' }
          ]
        : [
            { status: 'In coda', label: 'In coda', cls: 'col-queued' },
            { status: 'In stampa', label: 'In stampa', cls: 'col-printing' },
            { status: 'Pronto', label: 'Pronto', cls: 'col-ready' },
            { status: 'Completato', label: 'Completati', cls: 'col-done' }
          ];

      listEl.classList.add(cols.length === 3 ? 'queue-mode-board-3' : 'queue-mode-board-4');
      const boardFrag = document.createDocumentFragment();

      // Group bundled jobs into unified Kit cards on the Kanban board
      const bundleGroupsMap = new Map();
      const standaloneJobs = [];
      for (const j of filtered) {
        if (j.bundleId) {
          if (!bundleGroupsMap.has(j.bundleId)) bundleGroupsMap.set(j.bundleId, []);
          bundleGroupsMap.get(j.bundleId).push(j);
        } else {
          standaloneJobs.push(j);
        }
      }
      const bundleEntries = Array.from(bundleGroupsMap.entries()).map(([bid, bJobs]) => ({
        bundleId: bid,
        jobs: bJobs,
        status: getBundleAggregateStatus(bJobs)
      }));

      const buildBundleCard = (bEntry) => {
        const bJobs = bEntry.jobs;
        const first = bJobs[0];
        const bid = bEntry.bundleId;
        const aggStatus = bEntry.status;
        const prio = normalizeJobPriority(first.priority);
        const due = formatJobDueMeta(first.dueDate, aggStatus);
        const readyCnt = bJobs.filter((j) => j.status === 'Pronto' || j.status === 'Completato').length;
        const pct = bJobs.length > 0 ? Math.round((readyCnt / bJobs.length) * 100) : 0;
        const totMins = bJobs.reduce((s, j) => s + getJobEstimatedMinutes(j), 0);
        const totGrams = bJobs.reduce((s, j) => s + getJobWeightGrams(j), 0);
        const totVal = computeJobsTotalValueEuro(bJobs);
        const kitQty = Math.max(1, parseInt(first.bundleQty || 1, 10) || 1);
        const isExpanded = state.expandedBundles[bid] !== false;

        const card = document.createElement('article');
        card.className = 'queue-card q-card-v2 q-bundle-card ' + jobCardStatusClass(aggStatus) + (prio !== 'normale' ? ` q-prio-${prio}` : '');
        card.dataset.bundleId = bid;

        // Top row: Stacked mini-thumbs + Kit Title + xN Kit badge
        const top = document.createElement('div');
        top.className = 'q2-top qbm-card-top';

        const stack = document.createElement('div');
        stack.className = 'q-kit-thumb-stack';
        bJobs.slice(0, 3).forEach((bj, idxImg) => {
          const p = state.parts.find((x) => x.id === bj.partId);
          const cov = p ? getCoverPhotoRef(p) : null;
          if (cov) {
            const im = document.createElement('img');
            im.className = 'q-kit-mini-thumb';
            im.style.zIndex = String(3 - idxImg);
            im.alt = bj.partName || '';
            stack.appendChild(im);
            getPhotoUrl(cov.id).then((u) => { if (u && im.isConnected) im.src = u; });
          } else {
            const ph = document.createElement('div');
            ph.className = 'q-kit-mini-thumb is-ph';
            ph.style.zIndex = String(3 - idxImg);
            ph.textContent = (bj.partId || '3D').slice(0, 4);
            stack.appendChild(ph);
          }
        });

        const headInfo = document.createElement('div');
        headInfo.className = 'q2-head-info';
        const title = document.createElement('h3');
        title.className = 'queue-title q2-title';
        title.textContent = first.bundleName || 'Ordine Kit';

        const subLine = document.createElement('div');
        subLine.className = 'q2-sub-line';
        const kitBadge = document.createElement('span');
        kitBadge.className = 'q-kit-badge';
        kitBadge.textContent = `KIT · ${bJobs.length} pz`;
        subLine.appendChild(kitBadge);
        if (prio === 'urgente') {
          const pChip = document.createElement('span');
          pChip.className = 'q-prio-chip is-urgente';
          pChip.textContent = 'Urgente';
          subLine.appendChild(pChip);
        } else if (prio === 'alta') {
          const pChip = document.createElement('span');
          pChip.className = 'q-prio-chip is-alta';
          pChip.textContent = 'Alta';
          subLine.appendChild(pChip);
        }
        headInfo.append(title, subLine);

        const qtyBadge = document.createElement('div');
        qtyBadge.className = 'q2-qty-badge q-kit-qty-badge';
        qtyBadge.textContent = `×${kitQty}`;
        qtyBadge.title = `${kitQty} ${kitQty === 1 ? 'Kit' : 'Kit completi'}`;
        top.append(stack, headInfo, qtyBadge);

        // Meta row: client + due + grams
        const metaRow = document.createElement('div');
        metaRow.className = 'queue-meta-row q2-meta';
        if (first.client) {
          const cl = document.createElement('span');
          cl.className = 'q-chip q-chip-client';
          cl.textContent = first.client;
          metaRow.appendChild(cl);
        }
        if (due) {
          const dChip = document.createElement('span');
          dChip.className = 'q-chip q-chip-due ' + due.cls;
          dChip.textContent = due.text;
          metaRow.appendChild(dChip);
        }
        if (totGrams > 0) {
          const gChip = document.createElement('span');
          gChip.className = 'q-chip';
          gChip.textContent = formatGramsShort(totGrams);
          metaRow.appendChild(gChip);
        }

        // Progress strip + toggle components
        const progWrap = document.createElement('div');
        progWrap.className = 'q-kit-prog-wrap';
        const progHead = document.createElement('button');
        progHead.type = 'button';
        progHead.className = 'q-kit-prog-btn';
        progHead.innerHTML = `<span><strong>${readyCnt}/${bJobs.length}</strong> componenti pronti</span><span>${isExpanded ? 'Nascondi ▴' : 'Dettagli ▾'}</span>`;
        progHead.addEventListener('click', (ev) => {
          ev.stopPropagation();
          state.expandedBundles[bid] = !isExpanded;
          renderQueueView();
        });
        const progBar = document.createElement('div');
        progBar.className = 'q-kit-prog-bar';
        progBar.innerHTML = `<i style="width:${pct}%"></i>`;
        progWrap.append(progHead, progBar);

        // Inline Component Checklist
        const itemsBox = document.createElement('div');
        itemsBox.className = 'q-kit-items' + (isExpanded ? '' : ' hidden');
        for (const bj of bJobs) {
          const part = state.parts.find((p) => p.id === bj.partId);
          const row = document.createElement('div');
          row.className = 'q-kit-item-row is-' + (bj.status === 'Completato' ? 'done' : bj.status === 'Pronto' ? 'ready' : bj.status === 'In stampa' ? 'printing' : 'queued');
          const dot = document.createElement('span');
          dot.className = 'q-kit-dot';
          const lbl = document.createElement('span');
          lbl.className = 'q-kit-item-lbl';
          lbl.textContent = `${bj.qty}× ${(part && part.name) || bj.partName || bj.partId}`;
          lbl.title = 'Clicca per modificare questo componente';
          lbl.addEventListener('click', (ev) => { ev.stopPropagation(); openQueueModal(bj.id); });

          const right = document.createElement('div');
          right.className = 'q-kit-item-right';
          if (bj.fromStock) {
            const stTag = document.createElement('span');
            stTag.className = 'q-kit-stock-tag';
            stTag.textContent = 'Da stock';
            right.appendChild(stTag);
          } else if (bj.status === 'In coda') {
            const bGo = document.createElement('button');
            bGo.type = 'button';
            bGo.className = 'btn btn-xs q-kit-mini-btn';
            bGo.textContent = '▶';
            bGo.title = 'Avvia stampa componente';
            bGo.addEventListener('click', (ev) => { ev.stopPropagation(); updateJobStatus(bj.id, 'In stampa'); });
            right.appendChild(bGo);
          } else if (bj.status === 'In stampa') {
            const bOk = document.createElement('button');
            bOk.type = 'button';
            bOk.className = 'btn btn-xs btn-primary q-kit-mini-btn';
            bOk.textContent = '✓';
            bOk.title = 'Segna componente Pronto';
            const pnB = pianoOrdine(bj);
            if (pnB.contati && pnB.attuale < pnB.piatti) { bOk.textContent = `${pnB.attuale}/${pnB.piatti}`; bOk.title = `Piatto ${pnB.attuale} di ${pnB.piatti} finito`; }
            bOk.addEventListener('click', (ev) => { ev.stopPropagation(); piattoFinito(bj.id); });
            right.appendChild(bOk);
          } else if (bj.status === 'Pronto') {
            const okIco = document.createElement('span');
            okIco.className = 'q-kit-ok-ico';
            okIco.textContent = '✓';
            right.appendChild(okIco);
          }

          row.append(dot, lbl, right);
          itemsBox.appendChild(row);
        }

        // Footer: metrics + primary bundle action + ⋯ menu
        const foot = document.createElement('div');
        foot.className = 'q2-foot';
        const kpis = document.createElement('div');
        kpis.className = 'q2-metrics';
        kpis.textContent = [totMins > 0 ? formatPrintTime(totMins) : '', totVal > 0 ? formatMoney(totVal) : ''].filter(Boolean).join(' · ') || '—';

        const acts = document.createElement('div');
        acts.className = 'queue-actions q2-actions';

        const queuedParts = bJobs.filter((j) => j.status === 'In coda');
        if (aggStatus === 'Pronto') {
          const bDeliv = document.createElement('button');
          bDeliv.type = 'button';
          bDeliv.className = 'btn btn-xs btn-primary';
          bDeliv.textContent = 'Consegna kit';
          bDeliv.addEventListener('click', (ev) => { ev.stopPropagation(); completeBundleOrder(bid); });
          acts.appendChild(bDeliv);
        } else if (queuedParts.length > 0 && aggStatus !== 'Completato') {
          const bStartAll = document.createElement('button');
          bStartAll.type = 'button';
          bStartAll.className = 'btn btn-xs btn-primary';
          bStartAll.textContent = `Avvia (${queuedParts.length})`;
          bStartAll.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            const now = new Date().toISOString();
            for (const qj of queuedParts) { qj.status = 'In stampa'; qj.updatedAt = now; qj.startedAt = now; }
            await savePrintQueueToStorage(true);
            renderQueueView();
            showToast(`Avviati ${queuedParts.length} componenti di "${first.bundleName || 'Kit'}".`, 'success');
          });
          acts.appendChild(bStartAll);
        }

        // Bundle ⋯ popover
        const bPop = document.createElement('div');
        bPop.className = 'pv-popover-anchor q-card-more';
        const bMore = document.createElement('button');
        bMore.type = 'button';
        bMore.className = 'btn btn-xs pv-more-trigger q-more-btn';
        bMore.textContent = '⋯';
        const bMenu = document.createElement('div');
        bMenu.className = 'pv-popover-menu hidden';
        const addBItem = (txt, fn, cls = '') => {
          const it = document.createElement('button');
          it.type = 'button';
          it.className = 'pv-popover-item' + (cls ? ' ' + cls : '');
          it.textContent = txt;
          it.addEventListener('click', (ev) => {
            ev.stopPropagation();
            bMenu.classList.add('hidden');
            card.classList.remove('is-popover-open');
            fn();
          });
          bMenu.appendChild(it);
        };
        addBItem('Copia stato per WhatsApp', () => {
          const stTxt = aggStatus === 'Pronto' ? 'Pronto per il ritiro/spedizione' : aggStatus === 'Completato' ? 'Consegnato' : `In lavorazione (${readyCnt}/${bJobs.length} componenti pronti)`;
          const lines = [
            `Aggiornamento ${first.bundleName || 'Kit'}${kitQty > 1 ? ' (×' + kitQty + ')' : ''}${first.client ? ' — ' + first.client : ''}:`,
            `• Stato: ${stTxt}`
          ];
          if (first.dueDate) lines.push(`• Consegna prevista: ${first.dueDate}`);
          navigator.clipboard.writeText(lines.join('\n')).then(
            () => showToast('Stato Kit copiato per WhatsApp!', 'success'),
            () => showToast('Impossibile copiare automaticamente.', 'error')
          );
        });
        addBItem('Salva come modello Kit', () => saveBundleAsTemplate(bid));
        addBItem('Elimina intero Kit', () => deleteBundleOrder(bid), 'is-danger');

        bMore.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const willOpen = bMenu.classList.contains('hidden');
          document.querySelectorAll('.pv-popover-menu:not(.hidden)').forEach((m) => m.classList.add('hidden'));
          document.querySelectorAll('.is-popover-open').forEach((el) => el.classList.remove('is-popover-open'));
          if (willOpen) {
            bMenu.classList.remove('hidden');
            card.classList.add('is-popover-open');
          }
        });
        bPop.append(bMore, bMenu);
        acts.appendChild(bPop);

        foot.append(kpis, acts);
        card.append(top, metaRow, progWrap, itemsBox, foot);
        return card;
      };

      for (const colDef of cols) {
        const colStandalone = standaloneJobs.filter((j) => j.status === colDef.status);
        const colBundles = bundleEntries.filter((b) => b.status === colDef.status);
        const colJobs = colStandalone.concat(...colBundles.map((b) => b.jobs));
        const colCardCount = colStandalone.length + colBundles.length;
        const colMins = colJobs.reduce((s, j) => s + minutiRestanti(j), 0);
        const colGrams = colJobs.reduce((s, j) => s + getJobWeightGrams(j), 0);

        const colEl = document.createElement('div');
        colEl.className = 'queue-col ' + colDef.cls;
        colEl.dataset.colStatus = colDef.status;

        colEl.addEventListener('dragover', (ev) => {
          if (!state.draggingJobId) return;
          ev.preventDefault();
          try { ev.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
          colEl.classList.add('is-drop-target');
        });
        colEl.addEventListener('dragleave', (ev) => {
          if (!colEl.contains(ev.relatedTarget)) {
            colEl.classList.remove('is-drop-target');
          }
        });
        colEl.addEventListener('drop', (ev) => {
          ev.preventDefault();
          colEl.classList.remove('is-drop-target');
          const draggedId = state.draggingJobId || (ev.dataTransfer && ev.dataTransfer.getData('text/plain'));
          state.draggingJobId = null;
          if (!draggedId) return;
          const jobObj = state.printQueue.find((j) => j.id === draggedId);
          if (!jobObj || jobObj.status === colDef.status) return;
          if (colDef.status === 'Completato') completeJobOrder(draggedId, false);
          else updateJobStatus(draggedId, colDef.status);
        });

        const colHead = document.createElement('div');
        colHead.className = 'queue-col-head';
        const colTitleWrap = document.createElement('div');
        colTitleWrap.className = 'q-col-title-wrap';
        const colLbl = document.createElement('span');
        colLbl.textContent = colDef.label;
        const colCnt = document.createElement('span');
        colCnt.className = 'queue-col-count';
        colCnt.textContent = String(colCardCount);
        colTitleWrap.append(colLbl, colCnt);

        const colMeta = document.createElement('div');
        colMeta.className = 'q-col-meta';
        const mParts = [];
        if (colMins > 0) mParts.push(formatPrintTime(colMins));
        if (colGrams > 0) mParts.push(formatGramsShort(colGrams));
        colMeta.textContent = mParts.join(' · ');

        if (colDef.status === 'In coda') {
          const addBtn = document.createElement('button');
          addBtn.type = 'button';
          addBtn.className = 'btn btn-xs btn-ghost q-col-add';
          addBtn.textContent = '+';
          addBtn.title = 'Aggiungi ordine in coda';
          addBtn.addEventListener('click', () => openQueueModal(null, null));
          colMeta.appendChild(addBtn);
        }

        colHead.append(colTitleWrap, colMeta);

        const colBody = document.createElement('div');
        colBody.className = 'queue-col-body';

        if (colCardCount === 0) {
          const emptyCol = document.createElement('div');
          emptyCol.className = 'queue-col-empty';
          emptyCol.textContent = colDef.status === 'In coda' ? 'Trascina qui o premi +' : 'Trascina qui un ordine';
          colBody.appendChild(emptyCol);
        } else {
          for (const bEntry of colBundles) {
            colBody.appendChild(buildBundleCard(bEntry));
          }
          for (const job of colStandalone) {
            colBody.appendChild(buildQueueCard(job, { hideStatusBadge: true }));
          }
        }

        colEl.append(colHead, colBody);
        boardFrag.appendChild(colEl);
      }

      listEl.replaceChildren(boardFrag);
      if (arrange) arrange();
    } else {
      listEl.classList.add('queue-mode-single');
      const qFrag = document.createDocumentFragment();
      for (const job of filtered) {
        qFrag.appendChild(buildQueueCard(job, { hideStatusBadge: false }));
      }
      listEl.replaceChildren(qFrag);
      if (arrange) arrange();
    }
  }

  // Ripristinato dalla v9.3.14 (andato perso nel redesign 9.3.15: "Avvia stampa" andava in errore)
  async function runPrePrintCheck(job) {
    const warnings = [];
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    const part = job.partId ? (state.parts.find((p) => p.id === job.partId) || await PartDB.getPart(job.partId).catch(() => null)) : null;

    // 1) Controllo grammi residui sulla bobina assegnata
    const filId = job.filamentId || (part && part.filamentId) || '';
    const unitWeight = part && part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
    const neededG = Math.round(qty * unitWeight * 10) / 10;
    if (filId) {
      const fil = findFilamentById(filId) || (state.filaments || []).find((x) => x && x.id === filId) || null;
      if (fil) {
        const gm = getFilamentGroupMetrics(fil);
        const nSp = gm.count > 1 ? ` su ${gm.count} bobine` : '';
        if (gm.remaining <= 0) {
          warnings.push(`• Filamento ${gm.code} (${fil.model} ${fil.colorName}) FINITO: nessuna bobina con filamento residuo.`);
        } else if (neededG > 0 && gm.remaining < neededG) {
          warnings.push(`• Filamento insufficiente (${gm.code}): servono ~${neededG} g (${qty}×${unitWeight} g), restano ${Math.round(gm.remaining)} g${nSp}.`);
        }
      }
    }

    // 2) Controllo ingombro del ricambio sul piatto della stampante assegnata
    const prnId = job.printerId || (part && part.printerId) || '';
    const pr = prnId ? findPrinterById(prnId) : null;
    const dims = part && part.dimensions ? parseDimensionsString(part.dimensions) : null;
    if (pr && dims) {
      const chk = checkPartFitsPrinter(dims, pr);
      if (chk && !chk.fits) {
        const partTxt = dims.z > 0 ? `${dims.x}×${dims.y}×${dims.z} mm` : `${dims.x}×${dims.y} mm`;
        warnings.push(`• Fuori piatto su ${pr.name}: il ricambio (${partTxt}) supera il volume di stampa (${formatPrinterBed(pr, true)}).`);
      }
    }
    return warnings;
  }

  // Sposta la giacenza di un ricambio (chiusura di un ordine, o il suo contrario).
  async function spostaStock(partId, delta, dati) {
    const part = partId ? await PartDB.getPart(partId) : null;
    if (!part || part.deleted || !delta) return 0;
    const r = muoviStock(part, delta, dati);
    await PartDB.savePart(part);
    return (Number(r.dopo) || 0) - (Number(r.prima) || 0);
  }
  // Ogni chiusura di un ordine ha un numero: la stessa chiusura fatta su due dispositivi è una riga sola
  const movOrdine = (job, storno) => ({ i: `o:${job.id}:${job.giro || 1}${storno ? ':x' : ''}`, w: (storno ? 'Annullato: ' : '') + nomeOrdine(job) });

  // Toglie grammi a un filamento: prima dalla bobina "in uso", poi dalle successive.
  function scalaBobine(filId, grammi, dati) {
    const righe = [];
    const note = [];
    const order = filId && grammi > 0 ? resolveConsumptionOrder(filId) : [];
    let left = grammi;
    for (let i = 0; i < order.length && left > 0; i++) {
      const fil = order[i];
      const sp = getFilamentSpoolMetrics(fil);
      const take = i === order.length - 1 ? left : Math.min(left, sp.remaining);
      if (take <= 0) continue;
      const wasInUse = !!fil.inUse;
      const nextRem = muoviGrammi(fil, -Math.min(take, sp.remaining), dati).dopo;
      fil.initialGrams = sp.initial;
      fil.lowThresholdGrams = sp.threshold;
      if (nextRem <= 0) {
        fil.availability = 'Esaurito';
        fil.inUse = false;
      } else if (nextRem <= sp.threshold && normalizeFilamentAvailability(fil.availability) === 'Disponibile') {
        fil.availability = 'In esaurimento';
      }
      const realTake = Math.round((sp.remaining - nextRem) * 10) / 10;
      righe.push({ id: fil.id, g: realTake, wasInUse });
      note.push(`Bobina ${fil.code}: -${realTake} g (residui ${nextRem} g${nextRem <= 0 ? ' -> FINITA' : ''})`);
      left = Math.round((left - take) * 10) / 10;
    }
    return { trovate: order.length > 0, righe, note };
  }
  function ridaiBobine(righe, dati) {
    for (const d of righe || []) {
      const fil = (state.filaments || []).find((x) => x && x.id === d.id);
      if (!fil) continue;
      const sp = getFilamentSpoolMetrics(fil);
      muoviGrammi(fil, Number(d.g) || 0, dati);
      if (fil.remainingGrams > sp.threshold) fil.availability = 'Disponibile';
      else if (fil.remainingGrams > 0) fil.availability = 'In esaurimento';
      if (d.wasInUse) fil.inUse = true;
    }
  }

  // ---------- Stampe fallite (v9.6) ----------
  function testoFallite(partId) {
    const r = PZ.riepilogo(state.printQueue.filter((j) => j && j.partId === partId), pianoOrdine);
    if (!r.fallite) return '';
    const perche = r.motivi[0][0].toLowerCase();
    return `${r.fallite} su ${r.stampe} · ${formatGramsShort(r.grammi) || '0 g'} buttati${r.euro > 0 ? `, ${formatMoney(r.euro)}` : ''} · ${r.motivi.length > 1 ? 'soprattutto: ' : ''}${perche}`;
  }

  // Quello che è andato storto l'ultima volta con questo ricambio, da ricordare all'avvio
  function promemoriaFallita(partId) {
    const jobs = state.printQueue.filter((j) => j && j.partId === partId && !j.eliminato);
    const ultima = jobs.flatMap((j) => PZ.scarti(j)).sort((a, b) => b.t - a.t)[0];
    if (!ultima) return '';
    if (ultima.n) return `L'ultima volta è fallita (${String(ultima.w || 'altro').toLowerCase()}). Da cambiare: ${ultima.n}`;
    const riuscitaDopo = jobs.some((j) => (j.status === 'Pronto' || j.status === 'Completato') && (Date.parse(j.completedAt || j.updatedAt || 0) || 0) > ultima.t);
    return riuscitaDopo ? '' : `L'ultima volta è fallita: ${String(ultima.w || 'altro').toLowerCase()}.`;
  }

  // Quanto si butta fermandosi a una certa percentuale del piatto attuale
  function datiFallita(jobId, pct) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return null;
    const part = state.parts.find((p) => p.id === job.partId) || null;
    const pn = pianoOrdine(job);
    const finito = job.status === 'Pronto';
    const i = finito && pn.contati ? pn.piatti - 1 : Math.min(pn.fatti, pn.piatti - 1);
    const pezzi = pn.pezzi[i];
    const filId = job.filamentId || (part && part.filamentId) || '';
    const fil = findFilamentById(filId);
    const peso = part && !isNaN(Number(part.weight)) ? Number(part.weight) || 0 : 0;
    return {
      job, part, piano: pn, indice: i, pezzi, filId, fil,
      grammi: Math.round(peso * pezzi * pct / 10) / 10,
      minuti: Math.round((pn.durate[i] || 0) * pct / 100)
    };
  }

  async function registraFallita(jobId, dati) {
    const d = datiFallita(jobId, dati.pct);
    if (!d) return false;
    const { job } = d;
    const pr = findPrinterById(job.printerId || (d.part && d.part.printerId) || '');
    const kg = d.fil && Number(d.fil.pricePerKg) > 0 ? Number(d.fil.pricePerKg) : (state.settings.defaultFilamentRate ?? 22);
    const grammi = Math.max(0, Math.round((Number(dati.g) || 0) * 10) / 10);
    const prima = { status: job.status, startedAt: job.startedAt, platesDone: job.platesDone };
    const s = {
      i: randomFileId('sc'), t: Date.now(), p: dati.pct, g: grammi, m: d.minuti,
      e: PZ.costoScarto(grammi, d.minuti, { kg, watt: pr ? pr.watts : (state.settings.defaultPrinterWatts ?? 150), kwh: state.settings.defaultEnergyRate ?? 0.30 }),
      w: dati.w, n: String(dati.n || '').trim(), o: firmaMovimento(), z: d.pezzi, prn: pr ? pr.id : ''
    };
    const movim = (storno) => ({ i: `f:${s.i}${storno ? ':x' : ''}`, w: `${storno ? 'Annullata: s' : 'S'}tampa fallita, ${nomeOrdine(job)}` });
    const tolto = scalaBobine(d.filId, grammi, movim());
    if (tolto.righe.length) { s.fil = tolto.righe; await saveFilamentsToStorage(false); }
    if (pr && s.m > 0) {
      pr.totalPrintMinutes = (Number(pr.totalPrintMinutes) || 0) + s.m;
      pr.updatedAt = new Date().toISOString();
      await savePrintersToStorage(false);
    }
    job.scarti = (Array.isArray(job.scarti) ? job.scarti : []).concat(s);
    const nuovo = dati.ristampa ? 'In stampa' : 'In coda';
    if (job.status === 'Pronto') allineaPiatti(job, 'Pronto', 'In stampa');
    job.status = nuovo;
    job.updatedAt = new Date().toISOString();
    if (nuovo === 'In stampa') job.startedAt = job.updatedAt;
    await savePrintQueueToStorage(true);
    renderQueueView();
    updateNavCounts();
    playWorkshopBeep('warn');
    showToast(`Stampa fallita segnata: ${grammi > 0 && tolto.righe.length ? `${formatGramsShort(grammi)} tolti dalla bobina, ` : ''}ordine ${nuovo === 'In stampa' ? 'di nuovo in stampa' : 'in coda'}.`, 'info', {
      label: 'Annulla',
      onClick: async () => {
        const j = state.printQueue.find((x) => x.id === jobId);
        const voce = j && (j.scarti || []).find((x) => x.i === s.i);
        if (!voce || voce.x) return;
        voce.x = 1; // resta scritta come annullata, così la sync non la riporta da un altro dispositivo
        if (voce.fil) { ridaiBobine(voce.fil, movim(true)); await saveFilamentsToStorage(false); }
        const p = findPrinterById(voce.prn);
        if (p && voce.m > 0) {
          p.totalPrintMinutes = Math.max(0, (Number(p.totalPrintMinutes) || 0) - voce.m);
          p.updatedAt = new Date().toISOString();
          await savePrintersToStorage(false);
        }
        Object.assign(j, prima, { updatedAt: new Date().toISOString() });
        await savePrintQueueToStorage(true);
        renderQueueView();
        updateNavCounts();
        showToast('Stampa fallita annullata.', 'info');
      }
    });
    return true;
  }

  // ---------- Un piatto alla volta (v9.6) ----------
  async function piattoFinito(jobId, opts = {}) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return;
    const pn = pianoOrdine(job);
    if (!pn.contati || pn.attuale >= pn.piatti) { await updateJobStatus(jobId, 'Pronto', opts); return; }
    const prima = { platesDone: job.platesDone, startedAt: job.startedAt };
    job.platesDone = pn.fatti + 1;
    job.updatedAt = new Date().toISOString();
    job.startedAt = job.updatedAt;
    await savePrintQueueToStorage(true);
    renderQueueView();
    playWorkshopBeep('ok');
    const poi = pn.durate[pn.fatti + 1];
    showToast(`Piatto ${pn.attuale} di ${pn.piatti} finito. Ora il ${pn.attuale + 1}${poi ? `: circa ${formatPrintTime(Math.round(poi))}` : ''}.`, 'success', {
      label: 'Annulla',
      onClick: async () => {
        const j = state.printQueue.find((x) => x.id === jobId);
        if (!j || j.status !== 'In stampa') return;
        Object.assign(j, prima, { updatedAt: new Date().toISOString() });
        await savePrintQueueToStorage(true);
        renderQueueView();
      }
    });
  }

  const apriFallita = (jobId, pct) => window.PVMagazzino.apriFallita(jobId, pct);

  // Riaprire un ordine chiuso riporta indietro la giacenza che la chiusura aveva mosso: senza questo,
  // richiuderlo la contava due volte. Restituisce i dati della chiusura, per l'eventuale "Annulla".
  async function annullaMovimentoStock(job) {
    if (!job) return null;
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    const esito = String(job.closedResolution || '');
    const m = /^\+(\d+) in Stock$/.exec(esito);
    const mosso = Number.isFinite(job.stockDelta) ? job.stockDelta : m ? Number(m[1]) : /^Prelevato da stock/.test(esito) ? -qty : 0;
    const chiusura = { stockDelta: mosso, closedResolution: job.closedResolution, completedAt: job.completedAt };
    if (mosso) await spostaStock(job.partId, -mosso, movOrdine(job, true));
    delete job.stockDelta;
    delete job.closedResolution;
    delete job.completedAt;
    if (mosso) await reloadData();
    return chiusura;
  }

  async function updateJobStatus(jobId, newStatus, opts = {}) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return;
    const prevStatus = job.status;
    if (prevStatus === newStatus) return;

    // Controllo Pre-Stampa automatico prima di avviare "In stampa"
    if (newStatus === 'In stampa' && !(opts && opts.skipPreCheck)) {
      const warnings = await runPrePrintCheck(job);
      if (warnings.length > 0) {
        playWorkshopBeep('warn');
        const proceed = await showConfirm({
          title: 'Controllo pre-stampa',
          message: `Rilevati avvisi prima di avviare "${job.partName || job.partId}":\n\n${warnings.join('\n')}\n\nVuoi passare comunque a "In stampa"?`,
          okText: 'Avvia comunque',
          danger: true
        });
        if (!proceed) return;
      }
    }

    const chiusura = prevStatus === 'Completato' ? await annullaMovimentoStock(job) : null;
    if (newStatus === 'Completato' && opts.chiusura) {
      Object.assign(job, opts.chiusura);
      if (opts.chiusura.stockDelta) {
        job.giro = (job.giro || 1) + 1;
        await spostaStock(job.partId, opts.chiusura.stockDelta, movOrdine(job));
        await reloadData();
      }
    }
    const piattiPrima = job.platesDone;
    if (opts.piatti !== undefined) job.platesDone = opts.piatti || undefined;
    else allineaPiatti(job, prevStatus, newStatus);
    job.status = newStatus;
    job.updatedAt = new Date().toISOString();
    if (newStatus === 'In stampa') job.startedAt = job.updatedAt; // la Dashboard stima da qui l'avanzamento
    await savePrintQueueToStorage(true);
    renderQueueView();
    updateNavCounts();
    playWorkshopBeep('ok');
    if (newStatus === 'Pronto' && prevStatus === 'In stampa' && window.PVMotion) window.PVMotion.festa();
    if (opts && opts.skipUndo) {
      showToast(`Ordine ${job.partId} ripristinato su ${newStatus}.`, 'info');
    } else {
      const ricorda = newStatus === 'In stampa' && prevStatus === 'In coda' ? promemoriaFallita(job.partId) : '';
      showToast(`Ordine ${job.partId} → ${newStatus}.${ricorda ? ' ' + ricorda : ''}`, ricorda ? 'info' : 'success', {
        label: 'Annulla',
        onClick: () => updateJobStatus(jobId, prevStatus, { skipUndo: true, skipPreCheck: true, chiusura, piatti: piattiPrima || 0 })
      });
    }
  }

  async function completeJobOrder(jobId, incrementStock) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return;
    const prevStatus = job.status;
    const prevHadFil = !!job.filamentDeductedGrams;
    const prevHadPrn = !!job.printerMinutesLogged;
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    const now = new Date().toISOString();
    const part = job.partId ? await PartDB.getPart(job.partId) : null;
    // v9.3.22: componente di un Kit preso "Da stock": cala la giacenza, non il filamento
    const fromStock = !!job.fromStock;
    let stockDelta = 0;
    job.giro = (job.giro || 0) + 1;

    if ((incrementStock || fromStock) && part) {
      const curStock = parseInt(part.stock || 0, 10) || 0;
      if (!fromStock) stockDelta = qty;
      else if (!incrementStock) stockDelta = -Math.min(qty, curStock);
      job.stockDelta = stockDelta;
      if (stockDelta) {
        muoviStock(part, stockDelta, movOrdine(job));
        await PartDB.savePart(part);
      }
      job.closedResolution = !fromStock ? `+${qty} in Stock` : incrementStock ? 'Rimasto a scaffale' : 'Prelevato da stock · Consegnato';
    } else {
      job.closedResolution = 'Consegnato al cliente';
    }

    const notesExtra = [];

    // 1) Scala il filamento consumato (qty × peso pezzo). v9.3.18: dalla bobina "in uso" del
    //    filamento; se finisce, il resto passa alla bobina successiva dello stesso filamento.
    const targetFilId = job.filamentId || (part && part.filamentId) || '';
    const unitWeight = part && part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
    const consumedGrams = Math.round(qty * unitWeight * 10) / 10;
    if (!fromStock && targetFilId && consumedGrams > 0 && !job.filamentDeductedGrams) {
      const tolto = scalaBobine(targetFilId, consumedGrams, movOrdine(job));
      if (tolto.trovate) {
        notesExtra.push(...tolto.note);
        job.filamentDeductedGrams = consumedGrams;
        job.filamentDeductions = tolto.righe;
        await saveFilamentsToStorage(false);
      }
    }

    // 2) Auto-add print duration to assigned printer for Maintenance Reminder (nozzle/belts)
    const targetPrnId = job.printerId || (part && part.printerId) || '';
    const totalJobMins = getJobEstimatedMinutes(job);
    if (targetPrnId && totalJobMins > 0 && !job.printerMinutesLogged) {
      const prn = findPrinterById(targetPrnId);
      if (prn) {
        prn.totalPrintMinutes = (Number(prn.totalPrintMinutes) || 0) + totalJobMins;
        prn.updatedAt = now;
        job.printerMinutesLogged = totalJobMins;
        const mInfo = getPrinterMaintenanceInfo(prn);
        if (mInfo.due) {
          state.maintBannerDismissed = false;
          notesExtra.push(`Promemoria manutenzione ${prn.name} (${mInfo.sinceHours}/${mInfo.intervalHours}h)`);
        }
        await savePrintersToStorage(false);
      }
    }

    const piattiPrima = job.platesDone;
    allineaPiatti(job, prevStatus, 'Completato');
    job.status = 'Completato';
    job.completedAt = now;
    job.updatedAt = now;
    await savePrintQueueToStorage(true);
    await reloadData();
    if (window.PVMotion) window.PVMotion.festa();

    playWorkshopBeep('ok');
    const baseMsg = fromStock
      ? `Ordine ${job.partId} chiuso: ${incrementStock ? 'il pezzo resta a scaffale' : `${qty} pz presi dallo stock`}.`
      : incrementStock
      ? `Ordine completato: +${qty} pz aggiunti allo stock di ${job.partId}.`
      : `Ordine ${job.partId} chiuso come consegnato.`;
    showToast(notesExtra.length > 0 ? `${baseMsg} ${notesExtra.join(' · ')}` : baseMsg, 'success', {
      label: 'Annulla',
      onClick: async () => {
        const job = state.printQueue.find((j) => j.id === jobId); // può essere cambiato con una sync
        if (!job || job.status !== 'Completato') return;
        const undoNow = new Date().toISOString();
        job.status = prevStatus || 'Pronto';
        job.platesDone = piattiPrima;
        delete job.completedAt;
        delete job.closedResolution;
        delete job.stockDelta;
        if (stockDelta !== 0 && part) {
          const freshPart = await PartDB.getPart(part.id);
          if (freshPart) {
            muoviStock(freshPart, -stockDelta, movOrdine(job, true));
            await PartDB.savePart(freshPart);
          }
        }
        if (!prevHadFil && job.filamentDeductedGrams && targetFilId) {
          const deds = Array.isArray(job.filamentDeductions) && job.filamentDeductions.length
            ? job.filamentDeductions
            : [{ id: targetFilId, g: job.filamentDeductedGrams, wasInUse: false }];
          ridaiBobine(deds, movOrdine(job, true));
          await saveFilamentsToStorage(false);
          delete job.filamentDeductedGrams;
          delete job.filamentDeductions;
        }
        if (!prevHadPrn && job.printerMinutesLogged && targetPrnId) {
          const prn = findPrinterById(targetPrnId);
          if (prn) {
            prn.totalPrintMinutes = Math.max(0, (Number(prn.totalPrintMinutes) || 0) - job.printerMinutesLogged);
            prn.updatedAt = undoNow;
            await savePrintersToStorage(false);
          }
          delete job.printerMinutesLogged;
        }
        job.updatedAt = undoNow;
        await savePrintQueueToStorage(true);
        await reloadData();
        showToast(`Chiusura ordine ${job.partId} annullata.`, 'info');
      }
    });
  }

  function syncQueueModalPriorityUI(val) {
    const p = normalizeJobPriority(val);
    if ($('jq-priority')) $('jq-priority').value = p;
    if ($('jq-priority-seg')) {
      $('jq-priority-seg').querySelectorAll('[data-jprio]').forEach((b) => {
        b.classList.toggle('active', b.dataset.jprio === p);
      });
    }
  }

  function refreshQueueClientDatalist() {
    const dl = $('jq-client-datalist');
    if (!dl) return;
    const names = Array.from(new Set(
      getActiveQueueJobs().map((j) => String(j.client || '').trim()).filter(Boolean)
    )).sort((a, b) => a.localeCompare(b, 'it'));
    dl.innerHTML = '';
    for (const nm of names.slice(0, 40)) {
      const o = document.createElement('option');
      o.value = nm;
      dl.appendChild(o);
    }
  }

  // v9.3.22: modificando un ordine il prezzo concordato resta; si torna al listino solo
  // per un ordine nuovo o se si cambia ricambio.
  function resolveJobUnitPrice(job, part) {
    if (job && part && job.partId === part.id && job.unitPrice !== undefined && job.unitPrice !== '' && !isNaN(Number(job.unitPrice))) {
      return Number(job.unitPrice);
    }
    return part && part.price !== '' && part.price !== null && !isNaN(Number(part.price)) ? Number(part.price) : '';
  }

  const fineGiorno = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59).getTime(); };
  function quandoBreve(t) {
    const d = new Date(t);
    const ora = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const giorni = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date().setHours(0, 0, 0, 0)) / 864e5);
    if (giorni === 0) return `oggi ${ora}`;
    if (giorni === 1) return `domani ${ora}`;
    return giorni < 7 ? `${d.toLocaleDateString('it-IT', { weekday: 'short' })} ${ora}` : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  }

  // Quando sarà pronto, con la coda di adesso
  function aggiornaFinePrevista(editedJob, part, qty) {
    const stato = $('jq-status').value;
    const scad = $('jq-due-date') ? $('jq-due-date').value : '';
    const avviso = $('jq-tardi');
    let t = null;
    let bozza = null;
    if (part && (stato === 'In coda' || stato === 'In stampa') && !(editedJob && editedJob.fromStock) && window.PVDashboard && window.PVDashboard.finePrevista) {
      bozza = Object.assign({ createdAt: new Date().toISOString() }, editedJob || {}, {
        id: editedJob ? editedJob.id : '_bozza', partId: part.id, qty, status: stato,
        printerId: $('jq-printer-id').value || part.printerId || '', dueDate: scad, priority: $('jq-priority').value
      });
      t = window.PVDashboard.finePrevista(bozza);
    }
    $('jq-est-fine').textContent = stato === 'Pronto' || stato === 'Completato' ? 'Sì' : t ? quandoBreve(t) : '—';
    const tardi = !!(t && scad && t > fineGiorno(scad));
    $('jq-est-fine').classList.toggle('is-warn', tardi);
    avviso.classList.toggle('hidden', !tardi);
    if (tardi) {
      // Quanto aiuterebbe farlo passare avanti a tutti
      const u = bozza.priority === 'urgente' ? t : window.PVDashboard.finePrevista(Object.assign({}, bozza, { priority: 'urgente' }));
      const aiuto = u >= t - 60000 ? '' : u <= fineGiorno(scad) ? ` Con priorità Urgente: ${quandoBreve(u)}, in tempo.` : ` Con priorità Urgente: ${quandoBreve(u)}, comunque tardi.`;
      avviso.textContent = `Con la coda di adesso sarebbe pronto ${quandoBreve(t)}, dopo la consegna richiesta.${aiuto}`;
    }
  }

  function updateQueueModalEstimate() {
    const pid = $('jq-part-id').value;
    const qty = Math.max(1, parseInt($('jq-qty').value || '1', 10) || 1);
    const part = state.parts.find((p) => p.id === pid);
    const pn = PZ.piano(part || {}, qty, 0);
    const unitW = part && part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
    const editedJob = state.editingJobId ? state.printQueue.find((j) => j.id === state.editingJobId) : null;
    const unitP = Number(resolveJobUnitPrice(editedJob, part)) || 0;

    $('jq-est-time').textContent = pn.minuti > 0 ? formatPrintTime(pn.minuti) : '—';
    $('jq-est-time-et').textContent = pn.piatti > 1 ? `${pn.piatti} piatti` : 'Tempo totale';
    aggiornaFinePrevista(editedJob, part, qty);

    const wEl = $('jq-est-weight');
    if (wEl) {
      const reqG = Math.round(unitW * qty * 10) / 10;
      const fil = findFilamentById($('jq-filament-id') ? $('jq-filament-id').value : '');
      if (reqG > 0 && fil) {
        const spM = getFilamentGroupMetrics(fil);
        const short = spM.remaining < reqG;
        wEl.textContent = `${formatGramsShort(reqG)} / ${Math.round(spM.remaining)}g`;
        wEl.classList.toggle('is-warn', short);
      } else {
        wEl.textContent = reqG > 0 ? formatGramsShort(reqG) : '—';
        wEl.classList.remove('is-warn');
      }
    }

    const vEl = $('jq-est-value');
    if (vEl) {
      vEl.textContent = unitP > 0 ? formatMoney(unitP * qty) : '—';
    }

    // Live part thumbnail preview
    const prevWrap = $('jq-part-preview');
    const prevImg = $('jq-part-thumb');
    if (prevWrap && prevImg) {
      const cover = part ? getCoverPhotoRef(part) : null;
      if (cover) {
        prevWrap.classList.remove('hidden');
        getPhotoUrl(cover.id).then((u) => { if (u && $('jq-part-id').value === pid) prevImg.src = u; });
      } else {
        prevWrap.classList.add('hidden');
        prevImg.removeAttribute('src');
      }
    }

    const dims = part ? parseDimensionsString(part.dimensions) : null;
    renderBedFitBadge($('jq-bed-fit-badge'), dims, $('jq-printer-id') ? $('jq-printer-id').value : '');
  }

  function refreshQueueFilamentPickerOptions(selectedFilId = null, { autoSelectSingle = false } = {}) {
    const fSel = $('jq-filament-id');
    if (!fSel) return;
    const prev = selectedFilId !== null ? selectedFilId : fSel.value;
    const allActive = getActiveFilaments().slice().sort((a, b) => (a.code || '').localeCompare(b.code || '', 'it'));
    const colors = getUniqueFilamentColors();
    if (state.queueFilColorFilter && !colors.some((c) => c.key === state.queueFilColorFilter)) {
      state.queueFilColorFilter = '';
    }

    const filtered = state.queueFilColorFilter
      ? allActive.filter((f) => normalizeColorKey(f.colorName) === state.queueFilColorFilter)
      : allActive;

    const activeColorObj = colors.find((c) => c.key === state.queueFilColorFilter);
    const nGroups = buildFilamentGroups(filtered).length;
    const placeholder = activeColorObj
      ? `— Solo colore ${activeColorObj.label} (${nGroups} ${nGroups === 1 ? 'filamento' : 'filamenti'}) —`
      : '— Nessun filamento specificato —';

    fSel.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder;
    fSel.appendChild(ph);

    const groups = fillFilamentGroupOptions(fSel, filtered, prev);
    if (groups.some((g) => g.rows.some((r) => r.f.id === prev))) {
      fSel.value = prev;
    } else if (autoSelectSingle && state.queueFilColorFilter && groups.length === 1) {
      fSel.value = groups[0].rep.id;
    } else {
      fSel.value = '';
    }

    renderFilamentColorFilterBar($('jq-fil-color-bar'), state.queueFilColorFilter, (colorKey) => {
      state.queueFilColorFilter = colorKey;
      refreshQueueFilamentPickerOptions(null, { autoSelectSingle: true });
    });
    renderFilamentAvailabilityAlert($('jq-filament-alert'), fSel.value);
  }

  function populateQueueModalDropdowns(selectedPartId = '', selectedFilId = '', selectedPrnId = '') {
    const pSel = $('jq-part-id');
    pSel.innerHTML = '<option value="">— Seleziona un pezzo —</option>';
    const sortedParts = state.parts.slice().sort((a, b) => (a.id || '').localeCompare(b.id || '', 'it'));
    for (const p of sortedParts) {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = `[${p.id}] ${p.name}${p.brand ? ' — ' + p.brand : ''}`;
      pSel.appendChild(o);
    }
    pSel.value = sortedParts.some((p) => p.id === selectedPartId) ? selectedPartId : '';

    state.queueFilColorFilter = '';
    refreshQueueFilamentPickerOptions(selectedFilId, { autoSelectSingle: false });

    refreshPrinterPickerOptions();
    const prSel = $('jq-printer-id');
    const activePrns = getActivePrinters();
    prSel.value = activePrns.some((p) => p.id === selectedPrnId) ? selectedPrnId : '';
  }

  const CAMPI_ORDINE = ['jq-part-id', 'jq-client', 'jq-order-ref', 'jq-qty', 'jq-filament-id', 'jq-printer-id', 'jq-status', 'jq-priority', 'jq-due-date', 'jq-notes'];

  function openQueueModal(jobId = null, prefillPartId = null) {
    if (state.parts.length === 0) {
      showToast('Crea prima almeno una scheda pezzo in Progetti.', 'info');
      return;
    }
    state.editingJobId = jobId;

    if (!jobId) {
      const prefPart = prefillPartId ? state.parts.find((p) => p.id === prefillPartId) : null;
      const defPrn = getDefaultPrinter();
      populateQueueModalDropdowns(
        prefPart ? prefPart.id : '',
        prefPart ? (prefPart.filamentId || '') : '',
        prefPart ? (prefPart.printerId || (defPrn ? defPrn.id : '')) : (defPrn ? defPrn.id : '')
      );
      refreshQueueClientDatalist();
      $('jqm-title').textContent = 'Nuovo ordine';
      $('jq-client').value = '';
      if ($('jq-order-ref')) $('jq-order-ref').value = '';
      $('jq-qty').value = '1';
      $('jq-status').value = 'In coda';
      syncQueueModalPriorityUI('normale');
      if ($('jq-due-date')) $('jq-due-date').value = '';
      $('jq-notes').value = '';
      $('jqm-status-chip').className = jobStatusBadgeClass('In coda');
      $('jqm-status-chip').textContent = 'In coda';
      $('btn-jq-delete').classList.add('hidden');
      if ($('btn-jq-duplicate')) $('btn-jq-duplicate').classList.add('hidden');
    } else {
      const job = state.printQueue.find((j) => j.id === jobId);
      if (!job) return;
      refreshQueueClientDatalist();
      populateQueueModalDropdowns(job.partId || '', job.filamentId || '', job.printerId || '');
      $('jqm-title').textContent = 'Modifica ordine';
      $('jq-client').value = job.client || '';
      if ($('jq-order-ref')) $('jq-order-ref').value = job.orderRef || '';
      $('jq-qty').value = String(job.qty || 1);
      $('jq-status').value = job.status || 'In coda';
      syncQueueModalPriorityUI(job.priority || 'normale');
      if ($('jq-due-date')) $('jq-due-date').value = job.dueDate || '';
      $('jq-notes').value = job.notes || '';
      $('jqm-status-chip').className = jobStatusBadgeClass(job.status || 'In coda');
      $('jqm-status-chip').textContent = job.status || 'In coda';
      $('btn-jq-delete').classList.remove('hidden');
      if ($('btn-jq-duplicate')) $('btn-jq-duplicate').classList.remove('hidden');
    }

    updateQueueModalEstimate();
    state.queueBase = leggiCampi(CAMPI_ORDINE);
    segnaModulo('queue-modal');
    openModal('queue-modal');
    if ($('queue-form')) $('queue-form').scrollTop = 0;
    setTimeout(() => ($('jq-part-id').value ? $('jq-client').focus() : $('jq-part-id').focus()), 40);
  }

  async function saveQueueForm(e) {
    if (e) e.preventDefault();
    const editedJob = state.editingJobId ? state.printQueue.find((j) => j.id === state.editingJobId) : null;
    // Il campo dell'ordine se non è stato toccato, altrimenti quello scritto
    const base = state.queueBase || {};
    const scelto = (id, chiave, val) => (editedJob && $(id) && $(id).value === base[id] ? editedJob[chiave] : val);
    const partId = scelto('jq-part-id', 'partId', $('jq-part-id').value) || $('jq-part-id').value;
    const part = state.parts.find((p) => p.id === partId);
    if (!part) {
      showToast('Seleziona un pezzo valido da Progetti.', 'error');
      return;
    }
    const client = scelto('jq-client', 'client', $('jq-client').value.trim()) || '';
    const orderRef = scelto('jq-order-ref', 'orderRef', $('jq-order-ref') ? $('jq-order-ref').value.trim() : '') || '';
    const qty = Math.max(1, parseInt(scelto('jq-qty', 'qty', $('jq-qty').value) || '1', 10) || 1);
    const filamentId = scelto('jq-filament-id', 'filamentId', $('jq-filament-id').value) || '';
    const printerId = scelto('jq-printer-id', 'printerId', $('jq-printer-id').value) || '';
    const chosenStatus = scelto('jq-status', 'status', $('jq-status').value) || 'In coda';
    // v9.3.22: scegliere "Completato" qui segue la stessa chiusura di "Consegnato" (filamento, ore
    // macchina, data di chiusura e Annulla). Prima cambiava solo l'etichetta.
    const closeAfterSave = chosenStatus === 'Completato' && (!editedJob || editedJob.status !== 'Completato');
    const status = closeAfterSave ? (editedJob ? editedJob.status : 'Pronto') : chosenStatus;
    const priority = normalizeJobPriority(scelto('jq-priority', 'priority', $('jq-priority') ? $('jq-priority').value : 'normale'));
    const dueDate = scelto('jq-due-date', 'dueDate', $('jq-due-date') ? $('jq-due-date').value.trim() : '') || '';
    const notes = scelto('jq-notes', 'notes', $('jq-notes').value.trim()) || '';
    const unitPrice = resolveJobUnitPrice(editedJob, part);
    const riaperto = editedJob && editedJob.status === 'Completato' && status !== 'Completato' ? editedJob.id : '';
    const now = new Date().toISOString();
    const savedJobId = state.editingJobId || randomFileId('job');

    if (state.editingJobId) {
      const idx = state.printQueue.findIndex((j) => j.id === state.editingJobId);
      if (idx >= 0) {
        const cambia = state.printQueue[idx].partId !== partId;
        const nuovo = state.printQueue[idx] = Object.assign({}, state.printQueue[idx], {
          partId, partName: part.name, unitMinutes: part.printTimeMinutes || 0,
          unitPrice, client, orderRef, qty, filamentId, printerId, status,
          priority, dueDate, notes, updatedAt: now, deleted: false,
          startedAt: status !== 'In stampa' ? (editedJob && editedJob.startedAt) || ''
            : editedJob && editedJob.status === 'In stampa' ? editedJob.startedAt || editedJob.updatedAt || now : now
        });
        if (cambia) delete nuovo.platesDone;
        if (editedJob && editedJob.status !== status) allineaPiatti(nuovo, editedJob.status, status);
      }
    } else {
      state.printQueue.push({
        id: savedJobId,
        partId,
        partName: part.name,
        unitMinutes: part.printTimeMinutes || 0,
        unitPrice,
        client,
        orderRef,
        qty,
        filamentId,
        printerId,
        status,
        priority,
        dueDate,
        notes,
        createdAt: now,
        updatedAt: now,
        startedAt: status === 'In stampa' ? now : '',
        createdBy: state.settings.operatorName || 'Operatore',
        deleted: false
      });
    }

    if (riaperto) await annullaMovimentoStock(state.printQueue.find((j) => j.id === riaperto));
    await savePrintQueueToStorage(!closeAfterSave);
    closeModal('queue-modal');
    if (closeAfterSave) {
      await completeJobOrder(savedJobId, false);
      return;
    }
    if (state.activeView === 'queue') renderQueueView();
    showToast(`Ordine ${part.id} (×${qty}) salvato in coda.`, 'success');
  }

  const salvaOrdine = unaVolta(saveQueueForm, 'queue-modal');

  async function deleteCurrentJob() {
    if (!state.editingJobId) return;
    const job = state.printQueue.find((j) => j.id === state.editingJobId);
    if (!job) return;
    const ok = await showConfirm({
      title: 'Elimina ordine dalla Coda',
      message: `Rimuovere l'ordine per ${job.partId} (×${job.qty}) dalla coda di stampa?`,
      okText: 'Elimina',
      danger: true
    });
    if (!ok) return;
    job.deleted = true;
    job.eliminato = true;
    job.updatedAt = new Date().toISOString();
    await savePrintQueueToStorage(true);
    closeModal('queue-modal');
    renderQueueView();
    showToast('Ordine rimosso dalla coda.', 'info');
  }

  async function archiveCompletedJobs() {
    const doneJobs = getActiveQueueJobs().filter((j) => j.status === 'Completato');
    if (doneJobs.length === 0) {
      showToast('Nessun ordine completato da archiviare.', 'info');
      return;
    }
    const ok = await showConfirm({
      title: 'Archivia Ordini Completati',
      message: doneJobs.length === 1 ? 'L\'ordine completato passa nello Storico.' : `I ${doneJobs.length} ordini completati passano nello Storico.`,
      okText: 'Archivia',
      danger: false
    });
    if (!ok) return;
    const now = new Date().toISOString();
    for (const j of doneJobs) {
      j.deleted = true;
      j.updatedAt = now;
    }
    await savePrintQueueToStorage(true);
    renderQueueView();
    showToast(`${doneJobs.length === 1 ? 'Ordine spostato' : `${doneJobs.length} ordini spostati`} nello Storico.`, 'success', { label: 'Apri', onClick: () => mostraStorico() });
  }

  function impostaFiltroOrdini(v) {
    state.queueStatusFilter = v;
    $('queue-status-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.qstatus === v));
  }
  function mostraStorico() {
    impostaFiltroOrdini('storico');
    if (state.activeView !== 'queue') switchView('queue');
    renderQueueView();
  }

  // Dallo storico: un ordine nuovo uguale a quello di allora, prezzo compreso
  async function riordina(ids) {
    const vecchi = ids.map((id) => state.printQueue.find((j) => j.id === id)).filter(Boolean);
    const senza = vecchi.filter((j) => !state.parts.some((p) => p.id === j.partId));
    if (!vecchi.length || senza.length) {
      showToast(senza.length ? `La scheda ${senza[0].partId} non c'è più: l'ordine non si può ripetere.` : 'Ordine non trovato.', 'error');
      return;
    }
    const kit = vecchi[0].bundleId ? randomFileId('bnd') : undefined;
    const nuovi = vecchi.map((j) => Object.assign(makeJobCopy(j), { dueDate: '', orderRef: '', priority: 'normale' }, kit ? { bundleId: kit } : {}));
    state.printQueue.push(...nuovi);
    await savePrintQueueToStorage(true);
    updateNavCounts();
    renderQueueView();
    const chi = vecchi[0].client ? ` per ${vecchi[0].client}` : '';
    const euro = computeJobsTotalValueEuro(nuovi);
    showToast(`Di nuovo in coda${chi}${euro > 0 ? `, ${formatMoney(euro)} come l'altra volta` : ''}.`, 'success', {
      label: nuovi.length === 1 ? 'Modifica' : 'Vedi',
      onClick: () => { impostaFiltroOrdini('active'); switchView('queue'); renderQueueView(); if (nuovi.length === 1) openQueueModal(nuovi[0].id); }
    });
  }

  async function riportaOrdini(ids) {
    const now = new Date().toISOString();
    for (const j of state.printQueue) if (ids.includes(j.id)) { j.deleted = false; j.updatedAt = now; }
    await savePrintQueueToStorage(true);
    impostaFiltroOrdini('Completato');
    renderQueueView();
    showToast('Riportato in Completati.', 'success');
  }

  async function togliDaStorico(ids, nome) {
    const ok = await showConfirm({ title: 'Togli dallo storico', message: `"${nome}" non comparirà più nello storico e non conterà nel venduto. La giacenza non cambia.`, okText: 'Togli', danger: true });
    if (!ok) return false;
    const now = new Date().toISOString();
    for (const j of state.printQueue) if (ids.includes(j.id)) { j.deleted = true; j.eliminato = true; j.updatedAt = now; }
    await savePrintQueueToStorage(true);
    updateNavCounts();
    return true;
  }


  // ---------- KIT / BUNDLE ORDER COMPOSER & ACTIONS (v9.3.19) ----------
  async function completeBundleOrder(bundleId) {
    const bJobs = state.printQueue.filter((j) => j && !j.deleted && j.bundleId === bundleId && j.status !== 'Completato');
    if (bJobs.length === 0) return;
    const now = new Date().toISOString();
    let stockPulled = 0;

    for (const job of bJobs) {
      if (job.fromStock) {
        const part = job.partId ? await PartDB.getPart(job.partId) : null;
        if (part) {
          const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
          const curStock = parseInt(part.stock || 0, 10) || 0;
          job.giro = (job.giro || 0) + 1;
          job.stockDelta = -Math.min(qty, curStock);
          if (job.stockDelta) {
            muoviStock(part, job.stockDelta, movOrdine(job));
            await PartDB.savePart(part);
          }
          stockPulled += qty;
        }
        job.status = 'Completato';
        job.closedResolution = 'Prelevato da stock · Consegnato';
        job.completedAt = now;
        job.updatedAt = now;
      } else {
        await completeJobOrder(job.id, false);
      }
    }
    await savePrintQueueToStorage(true);
    await reloadData();
    const bName = (bJobs[0] && bJobs[0].bundleName) || 'Kit';
    showToast(
      stockPulled > 0
        ? `Kit "${bName}" consegnato! (${stockPulled} pz scalati dallo stock + filamenti aggiornati)`
        : `Kit "${bName}" consegnato e chiuso!`,
      'success'
    );
  }

  async function deleteBundleOrder(bundleId) {
    const bJobs = state.printQueue.filter((j) => j && !j.deleted && j.bundleId === bundleId);
    if (bJobs.length === 0) return;
    const bName = bJobs[0].bundleName || 'Kit';
    const ok = await showConfirm({
      title: `Elimina Kit "${bName}"`,
      message: `Rimuovere tutti i ${bJobs.length} componenti di questo Kit dalla coda ordini?`,
      okText: 'Elimina Kit',
      danger: true
    });
    if (!ok) return;
    const now = new Date().toISOString();
    for (const j of bJobs) { j.deleted = true; j.eliminato = true; j.updatedAt = now; }
    await savePrintQueueToStorage(true);
    renderQueueView();
    showToast(`Kit "${bName}" eliminato.`, 'info');
  }

  async function saveBundleAsTemplate(bundleId) {
    const bJobs = state.printQueue.filter((j) => j && !j.deleted && j.bundleId === bundleId);
    if (bJobs.length === 0) return;
    const first = bJobs[0];
    const kitQty = Math.max(1, parseInt(first.bundleQty || 1, 10) || 1);
    const name = first.bundleName || 'Nuovo Kit';
    const tpl = {
      id: randomFileId('kit'),
      name,
      defaultPrice: first.bundlePrice !== undefined && first.bundlePrice !== '' ? Number((Number(first.bundlePrice) / kitQty).toFixed(2)) : '',
      notes: first.notes || '',
      items: bJobs.map((j) => ({
        partId: j.partId,
        qtyPerKit: Math.max(1, Math.round((parseInt(j.qty || 1, 10) || 1) / kitQty)),
        filamentId: j.filamentId || '',
        printerId: j.printerId || ''
      }))
    };
    const existingIdx = state.kitTemplates.findIndex((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existingIdx >= 0) state.kitTemplates[existingIdx] = tpl;
    else state.kitTemplates.push(tpl);
    await saveKitTemplatesToStorage();
    showToast(`Modello Kit "${name}" salvato!`, 'success');
  }

  function syncBundlePriorityUI(val) {
    const p = normalizeJobPriority(val);
    if ($('qbm-priority')) $('qbm-priority').value = p;
    if ($('qbm-priority-seg')) {
      $('qbm-priority-seg').querySelectorAll('[data-bprio]').forEach((b) => {
        b.classList.toggle('active', b.dataset.bprio === p);
      });
    }
  }

  function refreshBundleTemplatePicker() {
    const sel = $('qbm-tpl-select');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="">— Componi nuovo Kit da zero —</option>';
    for (const t of state.kitTemplates || []) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = `${t.name} (${(t.items || []).length} ricambi${t.defaultPrice ? ' · ' + formatMoney(t.defaultPrice) : ''})`;
      sel.appendChild(o);
    }
    sel.value = (state.kitTemplates || []).some((t) => t.id === prev) ? prev : '';
    if ($('btn-qbm-del-tpl')) $('btn-qbm-del-tpl').classList.toggle('hidden', !sel.value);
  }

  function renderBundleDraftItems() {
    const box = $('qbm-items-list');
    if (!box) return;
    const kitQty = Math.max(1, parseInt(($('qbm-kit-qty') && $('qbm-kit-qty').value) || '1', 10) || 1);
    box.innerHTML = '';

    if (state.bundleDraftItems.length === 0) {
      box.innerHTML = '<div class="qbm-empty-items">Aggiungi almeno 2 ricambi dal menu qui sopra per comporre il Kit.</div>';
    } else {
      for (let i = 0; i < state.bundleDraftItems.length; i++) {
        const it = state.bundleDraftItems[i];
        const part = state.parts.find((p) => p.id === it.partId);
        if (!part) continue;
        const totQty = Math.max(1, (parseInt(it.qtyPerKit || 1, 10) || 1) * kitQty);
        const curStock = parseInt(part.stock || 0, 10) || 0;
        const canStock = curStock >= totQty;

        const row = document.createElement('div');
        row.className = 'qbm-item-row' + (it.fromStock ? ' is-from-stock' : '');

        const left = document.createElement('div');
        left.className = 'qbm-item-info';
        left.innerHTML = `<strong>${escapeHtml(part.name)}</strong><small class="mono">${escapeHtml(part.id)} · Stock: ${curStock} pz</small>`;

        const qtyInp = document.createElement('input');
        qtyInp.type = 'number';
        qtyInp.min = '1';
        qtyInp.step = '1';
        qtyInp.className = 'form-control qbm-item-qty';
        qtyInp.value = String(it.qtyPerKit || 1);
        qtyInp.title = 'Quantità per singolo Kit';
        qtyInp.addEventListener('input', () => {
          it.qtyPerKit = Math.max(1, parseInt(qtyInp.value || '1', 10) || 1);
          totLbl.textContent = `×${it.qtyPerKit * kitQty}`;
          updateBundleModalSummary();
        });

        const totLbl = document.createElement('span');
        totLbl.className = 'qbm-item-tot mono';
        totLbl.textContent = `×${totQty}`;

        const modeBtn = document.createElement('button');
        modeBtn.type = 'button';
        modeBtn.className = 'btn btn-xs ' + (it.fromStock ? 'btn-copper' : '');
        modeBtn.textContent = it.fromStock ? 'Da stock' : 'Stampa';
        modeBtn.title = canStock ? 'Alterna tra Stampa e Prelievo da stock' : 'Stock inferiore alla quantità richiesta';
        modeBtn.addEventListener('click', () => {
          it.fromStock = !it.fromStock;
          renderBundleDraftItems();
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-xs btn-ghost';
        delBtn.textContent = '×';
        delBtn.title = 'Rimuovi dal Kit';
        delBtn.addEventListener('click', () => {
          state.bundleDraftItems.splice(i, 1);
          renderBundleDraftItems();
        });

        row.append(left, qtyInp, totLbl, modeBtn, delBtn);
        box.appendChild(row);
      }
    }
    updateBundleModalSummary();
  }

  function updateBundleModalSummary() {
    const kitQty = Math.max(1, parseInt(($('qbm-kit-qty') && $('qbm-kit-qty').value) || '1', 10) || 1);
    let totMins = 0, totGrams = 0, autoPrice = 0, stockCnt = 0, printCnt = 0;
    for (const it of state.bundleDraftItems) {
      const part = state.parts.find((p) => p.id === it.partId);
      if (!part) continue;
      const q = Math.max(1, (parseInt(it.qtyPerKit || 1, 10) || 1) * kitQty);
      const uP = part.price !== '' && part.price !== null && !isNaN(Number(part.price)) ? Number(part.price) : 0;
      autoPrice += uP * q;
      if (it.fromStock) {
        stockCnt += q;
      } else {
        printCnt += q;
        totMins += PZ.piano(part, q, 0).minuti;
        const uW = part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
        totGrams += uW * q;
      }
    }
    if ($('qbm-est-time')) $('qbm-est-time').textContent = totMins > 0 ? formatPrintTime(totMins) : (stockCnt > 0 ? 'Tutto da stock' : '—');
    if ($('qbm-est-mat')) {
      const bits = [];
      if (totGrams > 0) bits.push(formatGramsShort(totGrams));
      if (stockCnt > 0) bits.push(`${stockCnt} pz stock`);
      $('qbm-est-mat').textContent = bits.join(' · ') || '—';
    }
    if ($('qbm-est-value')) {
      const customP = $('qbm-price') && $('qbm-price').value !== '' ? parseFloat($('qbm-price').value) : NaN;
      const showP = !isNaN(customP) && customP >= 0 ? customP * kitQty : autoPrice;
      $('qbm-est-value').textContent = showP > 0 ? formatMoney(showP) : '—';
    }
  }

  // v9.3.22: si chiamava openBundleModal come la finestra dell'Archivio (piu' sotto), che la
  // sovrascriveva: "+ Nuovo Kit / Bundle" non apriva nulla.
  function openKitModal() {
    if (state.parts.length === 0) {
      showToast('Crea prima almeno una scheda pezzo in Progetti.', 'info');
      return;
    }
    refreshQueueClientDatalist();
    refreshBundleTemplatePicker();

    const pSel = $('qbm-add-part');
    if (pSel) {
      pSel.innerHTML = '<option value="">— Seleziona ricambio da aggiungere —</option>';
      const sortedParts = state.parts.slice().sort((a, b) => (a.id || '').localeCompare(b.id || '', 'it'));
      for (const p of sortedParts) {
        const o = document.createElement('option');
        o.value = p.id;
        const st = parseInt(p.stock || 0, 10) || 0;
        o.textContent = `[${p.id}] ${p.name}${st > 0 ? ' (Stock: ' + st + ')' : ''}`;
        pSel.appendChild(o);
      }
    }

    state.bundleDraftItems = [];
    if ($('qbm-tpl-select')) $('qbm-tpl-select').value = '';
    if ($('btn-qbm-del-tpl')) $('btn-qbm-del-tpl').classList.add('hidden');
    if ($('qbm-name')) $('qbm-name').value = '';
    if ($('qbm-client')) $('qbm-client').value = '';
    if ($('qbm-kit-qty')) $('qbm-kit-qty').value = '1';
    if ($('qbm-price')) $('qbm-price').value = '';
    if ($('qbm-due-date')) $('qbm-due-date').value = '';
    if ($('qbm-notes')) $('qbm-notes').value = '';
    if ($('qbm-save-tpl')) $('qbm-save-tpl').checked = false;
    syncBundlePriorityUI('normale');
    renderBundleDraftItems();
    segnaModulo('kit-bundle-modal');
    openModal('kit-bundle-modal');
    setTimeout(() => { if ($('qbm-name')) $('qbm-name').focus(); }, 40);
  }

  async function saveBundleForm(e) {
    if (e) e.preventDefault();
    const name = ($('qbm-name') && $('qbm-name').value || '').trim();
    if (!name) { showToast('Inserisci un nome per il Kit.', 'error'); return; }
    if (state.bundleDraftItems.length === 0) { showToast('Aggiungi almeno un ricambio al Kit.', 'error'); return; }

    const client = ($('qbm-client') && $('qbm-client').value || '').trim();
    const kitQty = Math.max(1, parseInt(($('qbm-kit-qty') && $('qbm-kit-qty').value) || '1', 10) || 1);
    const customPriceRaw = $('qbm-price') ? $('qbm-price').value.trim() : '';
    // Nella finestra si scrive il prezzo di un kit; l'ordine conserva il totale, come prima.
    const bundlePrice = customPriceRaw !== '' && !isNaN(Number(customPriceRaw)) ? Number((Number(customPriceRaw) * kitQty).toFixed(2)) : '';
    const priority = normalizeJobPriority($('qbm-priority') ? $('qbm-priority').value : 'normale');
    const dueDate = ($('qbm-due-date') && $('qbm-due-date').value || '').trim();
    const notes = ($('qbm-notes') && $('qbm-notes').value || '').trim();
    const defPrn = getDefaultPrinter();
    const now = new Date().toISOString();
    const bundleId = randomFileId('bnd');

    for (const it of state.bundleDraftItems) {
      const part = state.parts.find((p) => p.id === it.partId);
      if (!part) continue;
      const qty = Math.max(1, (parseInt(it.qtyPerKit || 1, 10) || 1) * kitQty);
      const unitPrice = part.price !== '' && part.price !== null && !isNaN(Number(part.price)) ? Number(part.price) : '';
      state.printQueue.push({
        id: randomFileId('job'),
        bundleId,
        bundleName: name,
        bundleQty: kitQty,
        bundlePrice,
        fromStock: !!it.fromStock,
        partId: part.id,
        partName: part.name,
        unitMinutes: part.printTimeMinutes || 0,
        unitPrice,
        client,
        orderRef: name.slice(0, 24),
        qty,
        filamentId: it.filamentId || part.filamentId || '',
        printerId: it.printerId || part.printerId || (defPrn ? defPrn.id : ''),
        status: it.fromStock ? 'Pronto' : 'In coda',
        priority,
        dueDate,
        notes,
        createdAt: now,
        updatedAt: now,
        createdBy: state.settings.operatorName || 'Operatore',
        deleted: false
      });
    }

    if ($('qbm-save-tpl') && $('qbm-save-tpl').checked) {
      await saveBundleAsTemplate(bundleId);
    }

    await savePrintQueueToStorage(true);
    closeModal('kit-bundle-modal');
    renderQueueView();
    showToast(`Kit "${name}" (${state.bundleDraftItems.length} ricambi) aggiunto in coda!`, 'success');
  }

  async function sendQuoteDraftToPrintQueue() {
    if (state.quoteDraftItems.length === 0) return;
    const client = $('q-client-name').value.trim();
    const notes = $('q-notes').value.trim();
    const defPrn = getDefaultPrinter();
    const nowDt = new Date();
    const now = nowDt.toISOString();
    const pad2 = (n) => String(n).padStart(2, '0');
    const sharedRef = state.quoteDraftItems.length > 1
      ? `ORD-${String(nowDt.getFullYear()).slice(-2)}${pad2(nowDt.getMonth() + 1)}${pad2(nowDt.getDate())}-${pad2(nowDt.getHours())}${pad2(nowDt.getMinutes())}`
      : '';
    let count = 0;
    const { discPct } = computeQuoteTotals();

    for (const item of state.quoteDraftItems) {
      const part = state.parts.find((p) => p.id === item.partId);
      if (!part) continue;
      // v9.3.22: vale il prezzo del preventivo, sconto compreso (prima tornava quello di listino).
      // 4 decimali: il totale dell'ordine coincide con quello del preventivo.
      const unitPrice = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
        ? Number((Number(item.unitPrice) * (1 - discPct / 100)).toFixed(4))
        : '';
      state.printQueue.push({
        id: randomFileId('job'),
        partId: part.id,
        partName: part.name,
        unitMinutes: part.printTimeMinutes || 0,
        unitPrice,
        client: client || 'Ordine da Preventivo',
        orderRef: sharedRef,
        qty: Math.max(1, parseInt(item.qty || 1, 10) || 1),
        filamentId: part.filamentId || '',
        printerId: part.printerId || (defPrn ? defPrn.id : ''),
        status: 'In coda',
        priority: 'normale',
        dueDate: '',
        notes,
        createdAt: now,
        updatedAt: now,
        createdBy: state.settings.operatorName || 'Operatore',
        deleted: false
      });
      count++;
    }
    if (count > 0) {
      state.quoteDraftItems = []; // il prossimo preventivo parte da zero
      await savePrintQueueToStorage(true);
      closeModal('quote-modal');
      switchView('queue');
      showToast(`${count} ${count === 1 ? 'articolo inviato' : 'articoli inviati'} nella Coda di Stampa!`, 'success');
    }
  }

  // ---------- MULTI-PAGE COMMERCIAL CATALOG PDF GENERATOR ----------
  function refreshCatalogPdfModelFilter() {
    const brand = $('cpdf-brand').value;
    const mSel = $('cpdf-model');
    const prev = mSel.value;
    mSel.innerHTML = '<option value="">Tutti i modelli</option>';
    const models = brand
      ? getModelComboItems(brand).map((x) => x.label)
      : ATT.modelli(state.parts, '');
    for (const m of models) {
      const o = document.createElement('option');
      o.value = m; o.textContent = m;
      mSel.appendChild(o);
    }
    mSel.value = models.includes(prev) ? prev : '';
  }

  function getCatalogPdfParts() {
    const brand = $('cpdf-brand').value;
    const model = $('cpdf-model').value;
    const st = $('cpdf-status').value;

    return state.parts.filter((p) => {
      if (state.clientMode && state.settings.hideWipInClientMode !== false && p.status === 'Da sistemare') return false;
      if (st === 'Definitivo' && p.status !== 'Definitivo') return false;
      if (st === 'def-ada' && p.status !== 'Definitivo' && p.status !== 'Adattabile') return false;
      if (!ATT.vaBene(p, brand, model)) return false;
      return true;
    }).sort((a, b) => (a.brand || '').localeCompare(b.brand || '', 'it') || (a.model || '').localeCompare(b.model || '', 'it') || (a.id || '').localeCompare(b.id || '', 'it'));
  }

  function updateCatalogPdfPreviewCount() {
    const list = getCatalogPdfParts();
    $('cpdf-match-count').textContent = `${list.length} ${list.length === 1 ? 'articolo' : 'articoli'}`;
    $('btn-generate-catalog-pdf').disabled = list.length === 0;
  }

  function openCatalogPdfModal() {
    const bSel = $('cpdf-brand');
    const brands = getBrandComboItems().sort((a, b) => a.label.localeCompare(b.label, 'it'));
    bSel.innerHTML = '<option value="">Tutte le marche</option>';
    for (const b of brands) {
      const o = document.createElement('option');
      o.value = b.label; o.textContent = b.label;
      bSel.appendChild(o);
    }
    bSel.value = state.brandFilter && brands.some((b) => b.label === state.brandFilter) ? state.brandFilter : '';
    refreshCatalogPdfModelFilter();
    if (state.modelFilter) $('cpdf-model').value = state.modelFilter;

    $('cpdf-status').value = state.statusFilter === 'Definitivo' ? 'Definitivo'
      : state.statusFilter === 'Adattabile' ? 'def-ada'
      : 'Definitivo';

    const autoParts = ['Listino Ricambi'];
    if ($('cpdf-brand').value) autoParts.push($('cpdf-brand').value);
    if ($('cpdf-model').value) autoParts.push($('cpdf-model').value);
    $('cpdf-title').value = autoParts.join(' — ');

    updateCatalogPdfPreviewCount();
    openModal('catalog-pdf-modal');
  }

  async function generateCatalogPdf() {
    const list = getCatalogPdfParts();
    if (list.length === 0) {
      showToast('Nessun ricambio corrisponde ai filtri del listino.', 'info');
      return;
    }

    const sheet = $('print-sheet');
    sheet.innerHTML = '';

    const company = state.settings.companyName || 'PartVault Studio';
    const title = $('cpdf-title').value.trim() || `Listino Ricambi ${company}`;
    const recipient = $('cpdf-recipient').value.trim();
    const layout = $('cpdf-layout').value;
    const showFull = $('cpdf-show-specs').value === 'full';
    const footerNote = $('cpdf-footer-note').value.trim();
    const today = new Date().toLocaleDateString('it-IT');

    const cover = document.createElement('div');
    cover.className = 'catpdf-cover-band';
    const leftC = document.createElement('div');
    const h1 = document.createElement('h1');
    h1.textContent = title;
    const sub = document.createElement('p');
    sub.textContent = [company, recipient ? `Riservato a: ${recipient}` : ''].filter(Boolean).join(' · ');
    leftC.append(h1, sub);

    const rightC = document.createElement('div');
    rightC.className = 'catpdf-cover-right';
    rightC.innerHTML = `${today}<br>${list.length} articoli`;
    cover.append(leftC, rightC);
    sheet.appendChild(cover);

    if (layout === 'table') {
      const tbl = document.createElement('table');
      tbl.className = 'print-specs';
      tbl.innerHTML = '<thead><tr><th>Foto</th><th>Codice</th><th>Articolo &amp; Compatibilità</th><th>Specifiche</th><th style="text-align:right;">Prezzo</th></tr></thead><tbody></tbody>';
      const tbody = tbl.querySelector('tbody');

      for (const p of list) {
        const tr = document.createElement('tr');

        const tdImg = document.createElement('td');
        const cov = getCoverPhotoRef(p);
        if (cov) {
          const url = await getPhotoUrl(cov.id);
          if (url) {
            const im = document.createElement('img');
            im.src = url;
            im.className = 'print-quote-thumb';
            tdImg.appendChild(im);
          } else tdImg.textContent = '—';
        } else tdImg.textContent = '—';

        const tdCode = document.createElement('td');
        tdCode.style.fontFamily = 'monospace';
        tdCode.style.fontWeight = '800';
        tdCode.textContent = p.id;

        const tdName = document.createElement('td');
        const nDiv = document.createElement('div');
        nDiv.style.fontWeight = '700';
        nDiv.textContent = p.name;
        const bDiv = document.createElement('div');
        bDiv.style.fontSize = '11px';
        bDiv.style.color = '#64748b';
        bDiv.textContent = ATT.testo(ATT.tutti(p), 4);
        tdName.append(nDiv, bDiv);
        if (showFull && p.clientNotes) {
          const dDiv = document.createElement('div');
          dDiv.style.fontSize = '10.5px';
          dDiv.style.color = '#475569';
          dDiv.textContent = p.clientNotes;
          tdName.appendChild(dDiv);
        }

        const tdSpec = document.createElement('td');
        tdSpec.textContent = showFull
          ? ([getPartMaterial(p), p.dimensions, p.weight !== '' && p.weight !== null ? `${p.weight} g` : ''].filter(Boolean).join(' · ') || '—')
          : (getPartMaterial(p) || '—');

        const tdPr = document.createElement('td');
        tdPr.style.textAlign = 'right';
        tdPr.style.fontWeight = '800';
        tdPr.textContent = p.price !== '' && p.price !== null ? formatMoney(p.price) : 'Su richiesta';

        tr.append(tdImg, tdCode, tdName, tdSpec, tdPr);
        tbody.appendChild(tr);
      }
      sheet.appendChild(tbl);
    } else {
      const grid = document.createElement('div');
      grid.className = 'catpdf-grid';

      for (const p of list) {
        const card = document.createElement('div');
        card.className = 'catpdf-card';

        const imgWrap = document.createElement('div');
        imgWrap.className = 'catpdf-card-img-wrap';
        const cov = getCoverPhotoRef(p);
        let url = null;
        if (cov) url = await getPhotoUrl(cov.id);
        if (url) {
          const im = document.createElement('img');
          im.src = url;
          imgWrap.appendChild(im);
        } else {
          const ph = document.createElement('span');
          ph.className = 'catpdf-card-nophoto';
          ph.textContent = p.id;
          imgWrap.appendChild(ph);
        }

        const body = document.createElement('div');
        body.className = 'catpdf-card-body';

        const top = document.createElement('div');
        top.className = 'catpdf-card-top';
        const cd = document.createElement('span');
        cd.className = 'catpdf-code';
        cd.textContent = p.id;
        const br = document.createElement('span');
        br.className = 'catpdf-brand';
        br.textContent = ATT.testo(ATT.tutti(p), 2);
        top.append(cd, br);

        const nm = document.createElement('div');
        nm.className = 'catpdf-name';
        nm.textContent = p.name;

        body.append(top, nm);

        if (showFull) {
          const specTxt = [getPartMaterial(p), p.dimensions, p.weight !== '' && p.weight !== null ? `${p.weight} g` : ''].filter(Boolean).join(' · ');
          if (specTxt) {
            const sp = document.createElement('div');
            sp.className = 'catpdf-specs';
            sp.textContent = specTxt;
            body.appendChild(sp);
          }
          if (p.clientNotes) {
            const ds = document.createElement('div');
            ds.className = 'catpdf-desc';
            ds.textContent = p.clientNotes;
            body.appendChild(ds);
          }
        }

        const prRow = document.createElement('div');
        prRow.className = 'catpdf-price-row';
        const pl = document.createElement('span');
        pl.className = 'catpdf-price-lbl';
        pl.textContent = 'Prezzo';
        const pv = document.createElement('span');
        pv.className = 'catpdf-price-val';
        pv.textContent = p.price !== '' && p.price !== null ? formatMoney(p.price) : 'Su richiesta';
        prRow.append(pl, pv);
        body.appendChild(prRow);

        card.append(imgWrap, body);
        grid.appendChild(card);
      }
      sheet.appendChild(grid);
    }

    const foot = document.createElement('div');
    foot.className = 'print-footer';
    foot.style.marginTop = '16px';
    const fL = document.createElement('span');
    fL.textContent = footerNote || company;
    const fR = document.createElement('span');
    fR.textContent = `${title} · ${today}`;
    foot.append(fL, fR);
    sheet.appendChild(foot);

    closeModal('catalog-pdf-modal');
    setTimeout(() => window.print(), 180);
  }


  // ---------- VIEW 1B: LIBRERIA FILAMENTI (v3.5: Modello-Tipo-Colore, Stati Disponibilità, Link Acquisto) ----------
  function normalizeColorKey(name) {
    return String(name || '').trim().toLowerCase();
  }

  function getUniqueFilamentColors() {
    const active = getActiveFilaments();
    const map = new Map();
    const seenGroups = new Set();
    for (const f of active) {
      const label = String(f.colorName || '').trim();
      if (!label) continue;
      const key = normalizeColorKey(label);
      const gk = filamentGroupKey(f);
      if (!map.has(key)) {
        map.set(key, { key, label, hex: f.colorHex || '#6b7280', count: 1 });
        seenGroups.add(gk);
      } else if (!seenGroups.has(gk)) {
        seenGroups.add(gk);
        map.get(key).count++;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'it', { sensitivity: 'base' }));
  }

  function renderFilamentColorFilterBar(containerEl, activeColorKey, onSelectColor) {
    if (!containerEl) return;
    const colors = getUniqueFilamentColors();
    containerEl.innerHTML = '';
    if (colors.length < 2) {
      containerEl.classList.add('hidden');
      return;
    }
    containerEl.classList.remove('hidden');
    const frag = document.createDocumentFragment();

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'fil-color-chip' + (!activeColorKey ? ' active' : '');
    allBtn.textContent = 'Tutti i colori';
    allBtn.addEventListener('click', () => onSelectColor(''));
    frag.appendChild(allBtn);

    for (const c of colors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fil-color-chip' + (activeColorKey === c.key ? ' active' : '');
      btn.title = `Mostra solo filamenti colore ${c.label} (${c.count})`;

      const dot = document.createElement('span');
      dot.className = 'chip-dot';
      dot.style.background = c.hex;

      const lbl = document.createElement('span');
      lbl.textContent = c.label;

      const cnt = document.createElement('span');
      cnt.className = 'chip-cnt';
      cnt.textContent = String(c.count);

      btn.append(dot, lbl, cnt);
      btn.addEventListener('click', () => onSelectColor(activeColorKey === c.key ? '' : c.key));
      frag.appendChild(btn);
    }

    containerEl.appendChild(frag);
  }

  // v9.3.18: i selettori elencano un FILAMENTO per riga (non ogni bobina). Il valore resta l'id di
  // una bobina del gruppo: quella già collegata se c'è, altrimenti la bobina di riferimento.
  function fillFilamentGroupOptions(selectEl, spools, prevId) {
    const groups = buildFilamentGroups(spools).sort((a, b) => a.code.localeCompare(b.code, 'it'));
    for (const g of groups) {
      const opt = document.createElement('option');
      const hasPrev = prevId && g.rows.some((r) => r.f.id === prevId);
      opt.value = hasPrev ? prevId : g.rep.id;
      const tPart = g.type ? ` · ${g.type}` : '';
      const nPart = g.active > 1 ? ` · ${g.active} bobine` : '';
      const stPart = g.level === 'err' ? ' [FINITO]' : g.level === 'warn' ? ' [SOTTO SCORTA]' : (g.ordered ? ' [IN ORDINE]' : '');
      opt.textContent = `[${g.code}] ${g.model}${tPart} — ${g.colorName} (${Math.round(g.remaining)} g${nPart})${stPart}`;
      selectEl.appendChild(opt);
    }
    return groups;
  }

  function refreshFilamentPickerOptions(selectedId = null, { autoSelectSingle = false } = {}) {
    const sel = $('f-filament-id');
    if (!sel) return;
    const prev = selectedId !== null ? selectedId : sel.value;
    const allActive = getActiveFilaments().slice().sort((a, b) => (a.code || '').localeCompare(b.code || '', 'it'));

    const colors = getUniqueFilamentColors();
    if (state.editorFilColorFilter && !colors.some((c) => c.key === state.editorFilColorFilter)) {
      state.editorFilColorFilter = '';
    }

    const filtered = state.editorFilColorFilter
      ? allActive.filter((f) => normalizeColorKey(f.colorName) === state.editorFilColorFilter)
      : allActive;

    const activeColorObj = colors.find((c) => c.key === state.editorFilColorFilter);
    const nGroups = buildFilamentGroups(filtered).length;
    const placeholder = activeColorObj
      ? `— Solo colore ${activeColorObj.label} (${nGroups} ${nGroups === 1 ? 'filamento' : 'filamenti'}) —`
      : '— Nessun filamento specifico collegato —';

    sel.innerHTML = '';
    const phOpt = document.createElement('option');
    phOpt.value = '';
    phOpt.textContent = placeholder;
    sel.appendChild(phOpt);

    const groups = fillFilamentGroupOptions(sel, filtered, prev);
    const prevGroup = groups.find((g) => g.rows.some((r) => r.f.id === prev));

    if (prevGroup) {
      sel.value = prev;
    } else if (autoSelectSingle && state.editorFilColorFilter && groups.length === 1) {
      sel.value = groups[0].rep.id;
      applySelectedFilamentToEditor(groups[0].rep.id);
    } else {
      sel.value = '';
    }

    renderFilamentColorFilterBar($('editor-fil-color-bar'), state.editorFilColorFilter, (colorKey) => {
      state.editorFilColorFilter = colorKey;
      refreshFilamentPickerOptions(null, { autoSelectSingle: true });
    });
    updateEditorFilamentBadge();
  }

  function updateEditorFilamentBadge() {
    const badge = $('editor-filament-badge');
    const sel = $('f-filament-id');
    if (!badge || !sel) return;
    const f = findFilamentById(sel.value);
    renderFilamentAvailabilityAlert($('editor-filament-alert'), sel.value);
    if (!f) {
      badge.classList.add('hidden');
      badge.innerHTML = '';
      return;
    }
    badge.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'spool-swatch-sm';
    dot.style.background = f.colorHex || '#6b7280';
    const gm = getFilamentGroupMetrics(f);
    const txt = document.createElement('span');
    txt.textContent = `${f.colorName} · ${Math.round(gm.remaining)} g${gm.count > 1 ? ' su ' + gm.count + ' bobine' : ''}${f.location ? ' · ' + f.location : ''}`;
    badge.append(dot, txt);
    badge.classList.remove('hidden');
  }

  function refreshFilamentFilterDropdowns() {
    const active = getActiveFilaments();
    const types = Array.from(new Set(active.map((f) => (f.type || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
    const models = Array.from(new Set(active.map((f) => (f.model || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
    const locs = Array.from(new Set(active.map((f) => (f.location || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));

    const tSel = $('fil-type-filter');
    if (tSel) {
      const prevT = state.filTypeFilter;
      tSel.innerHTML = '<option value="">Tutti i tipi</option>';
      for (const t of types) {
        const o = document.createElement('option');
        o.value = t; o.textContent = t;
        tSel.appendChild(o);
      }
      tSel.value = types.includes(prevT) ? prevT : '';
      state.filTypeFilter = tSel.value;
    }

    const mSel = $('fil-model-filter');
    const prevM = state.filModelFilter;
    mSel.innerHTML = '<option value="">Tutti i modelli</option>';
    for (const m of models) {
      const o = document.createElement('option');
      o.value = m; o.textContent = m;
      mSel.appendChild(o);
    }
    mSel.value = models.includes(prevM) ? prevM : '';
    state.filModelFilter = mSel.value;

    const lSel = $('fil-location-filter');
    const prevL = state.filLocationFilter;
    lSel.innerHTML = '<option value="">Tutte le ubicazioni</option>';
    for (const l of locs) {
      const o = document.createElement('option');
      o.value = l; o.textContent = l;
      lSel.appendChild(o);
    }
    lSel.value = locs.includes(prevL) ? prevL : '';
    state.filLocationFilter = lSel.value;

    const cSel = $('fil-color-filter');
    if (cSel) {
      const colors = getUniqueFilamentColors();
      const prevC = state.filColorFilter;
      cSel.innerHTML = '<option value="">Tutti i colori</option>';
      for (const c of colors) {
        const o = document.createElement('option');
        o.value = c.key;
        o.textContent = `${c.label} (${c.count})`;
        cSel.appendChild(o);
      }
      cSel.value = colors.some((c) => c.key === prevC) ? prevC : '';
      state.filColorFilter = cSel.value;
    }
  }

  function getFilteredFilaments() {
    const qRaw = state.search.trim();
    const q = qRaw.toLowerCase();
    const pvSearch = window.PVSearch || null;
    const scoreMap = q ? new Map() : null;
    const active = getActiveFilaments();
    const reorderKeys = state.filAvailabilityFilter === 'reorder'
      ? new Set(buildFilamentGroups(active).filter((g) => g.level !== 'ok').map((g) => g.key))
      : null;
    const list = active.filter((f) => {
      const st = normalizeFilamentAvailability(f.availability);
      if (reorderKeys) {
        if (!reorderKeys.has(filamentGroupKey(f))) return false;
      } else if (state.filAvailabilityFilter !== 'all' && st !== state.filAvailabilityFilter) return false;
      if (state.filTypeFilter && (f.type || '').trim() !== state.filTypeFilter) return false;
      if (state.filModelFilter && (f.model || '').trim() !== state.filModelFilter) return false;
      if (state.filColorFilter && normalizeColorKey(f.colorName) !== state.filColorFilter) return false;
      if (state.filGradeFilter) {
        const gVal = normalizeReliabilityGrade(f.reliabilityGrade);
        if (state.filGradeFilter === 'UNRATED' ? !!gVal : gVal !== state.filGradeFilter) return false;
      }
      if (state.filLocationFilter && (f.location || '').trim() !== state.filLocationFilter) return false;
      if (q) {
        if (pvSearch && typeof pvSearch.scoreFields === 'function') {
          const sc = pvSearch.scoreFields(qRaw, [
            { text: f.code, weight: 4.5 },
            { text: f.barcode, weight: 4.0 },
            { text: f.model, weight: 2.8 },
            { text: f.type, weight: 2.5 },
            { text: f.colorName, weight: 2.5 },
            { text: st, weight: 1.5 },
            { text: f.location, weight: 1.8 },
            { text: f.notes, weight: 1.0 },
            { text: f.purchaseUrl, weight: 0.6 }
          ]);
          if (sc <= 0) return false;
          scoreMap.set(f.id, sc);
        } else {
          const hay = [f.code, f.barcode, f.model, f.type, f.colorName, st, f.location, f.purchaseUrl, f.notes]
            .filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
      }
      return true;
    });

    const availRank = { 'Esaurito': 0, 'In esaurimento': 1, 'In ordine': 2, 'Disponibile': 3 };
    list.sort((a, b) => {
      if (scoreMap) {
        const dScore = (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0);
        if (Math.abs(dScore) > 0.5) return dScore;
      }
      switch (state.filSortBy) {
        case 'grade-desc': {
          const ga = normalizeReliabilityGrade(a.reliabilityGrade);
          const gb = normalizeReliabilityGrade(b.reliabilityGrade);
          const sa = ga ? GRADE_META[ga].score : 0;
          const sb = gb ? GRADE_META[gb].score : 0;
          if (sb !== sa) return sb - sa;
          return (a.code || '').localeCompare(b.code || '', 'it');
        }
        case 'avail-asc':
          return (availRank[normalizeFilamentAvailability(a.availability)] ?? 9) -
                 (availRank[normalizeFilamentAvailability(b.availability)] ?? 9) ||
                 (a.code || '').localeCompare(b.code || '', 'it');
        case 'model-asc': return (a.model || '').localeCompare(b.model || '', 'it');
        case 'type-asc': return (a.type || '').localeCompare(b.type || '', 'it');
        case 'color-asc': return (a.colorName || '').localeCompare(b.colorName || '', 'it');
        case 'location-asc': return (a.location || '').localeCompare(b.location || '', 'it');
        case 'updated-desc': return (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0);
        case 'code-asc':
        default:
          return (a.code || '').localeCompare(b.code || '', 'it');
      }
    });
    return list;
  }

  function syncFilamentKpiActiveUI() {
    const row = $('fil-kpi-row');
    if (!row) return;
    row.querySelectorAll('[data-fil-kpi]').forEach((btn) => {
      const isAct = btn.dataset.filKpi === state.filAvailabilityFilter;
      btn.classList.toggle('kpi-active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });
  }

  function renderFilamentFilterChips() {
    const bar = $('fil-active-filters-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const chips = [];
    if (state.filAvailabilityFilter !== 'all') {
      chips.push({
        label: `Stato: ${state.filAvailabilityFilter === 'reorder' ? 'Da riordinare' : state.filAvailabilityFilter}`,
        clear: () => {
          state.filAvailabilityFilter = 'all';
          $('fil-availability-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.favail === 'all'));
          renderFilamentsView();
        }
      });
    }
    if (state.filTypeFilter) {
      chips.push({
        label: `Tipo: ${state.filTypeFilter}`,
        clear: () => { state.filTypeFilter = ''; $('fil-type-filter').value = ''; renderFilamentsView(); }
      });
    }
    if (state.filModelFilter) {
      chips.push({
        label: `Modello: ${state.filModelFilter}`,
        clear: () => { state.filModelFilter = ''; $('fil-model-filter').value = ''; renderFilamentsView(); }
      });
    }
    if (state.filColorFilter) {
      const cObj = getUniqueFilamentColors().find((c) => c.key === state.filColorFilter);
      chips.push({
        label: `Colore: ${cObj ? cObj.label : state.filColorFilter}`,
        clear: () => { state.filColorFilter = ''; if ($('fil-color-filter')) $('fil-color-filter').value = ''; renderFilamentsView(); }
      });
    }
    if (state.filGradeFilter) {
      chips.push({
        label: state.filGradeFilter === 'UNRATED' ? 'Target: Non valutato' : `Target: ${state.filGradeFilter}`,
        clear: () => { state.filGradeFilter = ''; if ($('fil-grade-filter')) $('fil-grade-filter').value = ''; renderFilamentsView(); }
      });
    }
    if (state.filLocationFilter) {
      chips.push({
        label: `Ubicazione: ${state.filLocationFilter}`,
        clear: () => { state.filLocationFilter = ''; $('fil-location-filter').value = ''; renderFilamentsView(); }
      });
    }
    if (state.search.trim()) {
      chips.push({
        label: `Ricerca: "${state.search.trim()}"`,
        clear: () => { state.search = ''; $('search-input').value = ''; $('btn-search-clear').classList.add('hidden'); renderFilamentsView(); }
      });
    }
    bar.classList.toggle('hidden', chips.length === 0);
    for (const c of chips) {
      const el = document.createElement('span');
      el.className = 'filter-chip';
      const txt = document.createElement('span');
      txt.textContent = c.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '×';
      btn.addEventListener('click', c.clear);
      el.append(txt, btn);
      bar.appendChild(el);
    }
  }

  async function cycleFilamentAvailability(filId, forcedVal = null) {
    const f = findFilamentById(filId);
    if (!f) return;
    const prev = f.availability;
    const next = forcedVal || nextFilamentAvailability(f.availability);
    f.availability = next;
    f.updatedAt = new Date().toISOString();
    f.updatedBy = state.settings.operatorName || 'Operatore';
    await saveFilamentsToStorage(true);
    renderFilamentsView();
    if (forcedVal) {
      showToast(`Filamento ${f.code} ripristinato su "${next}".`, 'info');
    } else {
      showToast(`Filamento ${f.code}: "${next}".`, 'success', {
        label: 'Annulla',
        onClick: () => cycleFilamentAvailability(filId, prev)
      });
    }
  }


  // ---------- FILAMENT RELIABILITY TARGET A–F ENGINE (v4.3) ----------
  const RELIABILITY_GRADES = ['A', 'B', 'C', 'D', 'E', 'F'];
  const GRADE_META = {
    'A': { score: 6, label: 'Eccellente', pct: 100 },
    'B': { score: 5, label: 'Ottimo', pct: 84 },
    'C': { score: 4, label: 'Discreto', pct: 68 },
    'D': { score: 3, label: 'Mediocre', pct: 50 },
    'E': { score: 2, label: 'Scarso', pct: 32 },
    'F': { score: 1, label: 'Sconsigliato', pct: 16 }
  };

  function normalizeReliabilityGrade(g) {
    const s = String(g || '').trim().toUpperCase();
    return RELIABILITY_GRADES.includes(s) ? s : '';
  }

  function scoreToReliabilityGrade(avgScore) {
    if (!avgScore || isNaN(avgScore)) return '';
    if (avgScore >= 5.5) return 'A';
    if (avgScore >= 4.5) return 'B';
    if (avgScore >= 3.5) return 'C';
    if (avgScore >= 2.5) return 'D';
    if (avgScore >= 1.5) return 'E';
    return 'F';
  }

  function syncFilamentGradeSelectorUI(gradeVal) {
    const g = normalizeReliabilityGrade(gradeVal);
    state.editingFilGrade = g;
    const wrap = $('fil-grade-selector');
    if (wrap) {
      wrap.querySelectorAll('button[data-grade]').forEach((b) => {
        b.classList.toggle('active', b.dataset.grade === g);
      });
    }
    const desc = $('fil-grade-desc');
    if (desc) {
      desc.textContent = g ? `(Target ${g} — ${GRADE_META[g].label})` : '(Target A–F · opzionale)';
    }
  }

  async function cycleFilamentReliabilityGrade(filId) {
    const f = findFilamentById(filId);
    if (!f) return;
    const cur = normalizeReliabilityGrade(f.reliabilityGrade);
    const seq = ['', 'A', 'B', 'C', 'D', 'E', 'F'];
    const next = seq[(seq.indexOf(cur) + 1) % seq.length];
    f.reliabilityGrade = next;
    f.updatedAt = new Date().toISOString();
    f.updatedBy = state.settings.operatorName || 'Operatore';
    await saveFilamentsToStorage(true);
    renderFilamentsView();
    showToast(
      next ? `Affidabilità ${f.code}: Target ${next} (${GRADE_META[next].label}).` : `Affidabilità ${f.code} rimossa.`,
      'info'
    );
  }

  function renderBrandReliabilityPanel(activeFilaments) {
    const panel = $('fil-reliability-panel');
    const grid = $('fil-reliability-brands');
    const summary = $('fil-reliability-summary');
    if (!panel || !grid) return;

    if (!activeFilaments || activeFilaments.length === 0) {
      panel.classList.add('hidden');
      grid.innerHTML = '';
      return;
    }

    const byBrand = new Map();
    for (const f of activeFilaments) {
      const brand = String(f.model || '').trim() || 'Generico';
      const key = brand.toLowerCase();
      if (!byBrand.has(key)) {
        byBrand.set(key, { brand, count: 0, ratedCount: 0, scoreSum: 0, prices: [] });
      }
      const entry = byBrand.get(key);
      entry.count++;
      const g = normalizeReliabilityGrade(f.reliabilityGrade);
      if (g) {
        entry.ratedCount++;
        entry.scoreSum += GRADE_META[g].score;
      }
      if (f.pricePerKg !== '' && f.pricePerKg !== null && f.pricePerKg !== undefined && !isNaN(Number(f.pricePerKg))) {
        entry.prices.push(Number(f.pricePerKg));
      }
    }

    const brands = Array.from(byBrand.values()).map((b) => {
      const avgScore = b.ratedCount > 0 ? (b.scoreSum / b.ratedCount) : 0;
      const grade = b.ratedCount > 0 ? scoreToReliabilityGrade(avgScore) : '';
      const avgPrice = b.prices.length > 0 ? (b.prices.reduce((x, y) => x + y, 0) / b.prices.length) : null;
      return Object.assign({}, b, { avgScore, grade, avgPrice });
    });

    brands.sort((a, b) => (b.avgScore - a.avgScore) || (b.count - a.count) || a.brand.localeCompare(b.brand, 'it'));

    panel.classList.remove('hidden');
    const totalRated = activeFilaments.filter((f) => !!normalizeReliabilityGrade(f.reliabilityGrade)).length;
    if (summary) {
      summary.textContent = totalRated > 0
        ? `${totalRated}/${activeFilaments.length} bobine valutate · Clicca una marca per filtrare`
        : 'Clicca il badge "—" su una bobina (o nel modale) per assegnare un target da A ad F';
    }

    const frag = document.createDocumentFragment();
    for (const b of brands) {
      const card = document.createElement('button');
      card.type = 'button';
      const isSelected = state.filModelFilter && state.filModelFilter.toLowerCase() === b.brand.toLowerCase();
      card.className = 'reliability-brand-card' + (isSelected ? ' active' : '');
      card.title = `Filtra le bobine ${b.brand}`;

      const top = document.createElement('div');
      top.className = 'reliability-brand-top';
      const name = document.createElement('span');
      name.className = 'reliability-brand-name';
      name.textContent = b.brand;

      const badge = document.createElement('span');
      badge.className = 'grade-pill ' + (b.grade ? `grade-${b.grade}` : 'grade-none');
      badge.textContent = b.grade ? `${b.grade} · ${GRADE_META[b.grade].label}` : 'N/D';

      top.append(name, badge);

      const track = document.createElement('div');
      track.className = 'reliability-bar-track';
      const fill = document.createElement('div');
      fill.className = 'reliability-bar-fill ' + (b.grade ? `grade-${b.grade}` : 'grade-none');
      fill.style.width = b.grade ? `${GRADE_META[b.grade].pct}%` : '8%';
      track.appendChild(fill);

      const meta = document.createElement('div');
      meta.className = 'reliability-brand-meta';
      const leftM = document.createElement('span');
      leftM.textContent = b.ratedCount > 0 ? `${b.ratedCount}/${b.count} valutate` : `${b.count} ${b.count === 1 ? 'bobina' : 'bobine'}`;
      const rightM = document.createElement('span');
      rightM.textContent = b.avgPrice !== null ? `${formatMoney(b.avgPrice)}/kg` : '— €/kg';
      meta.append(leftM, rightM);

      card.append(top, track, meta);
      card.addEventListener('click', () => {
        state.filModelFilter = isSelected ? '' : b.brand;
        if ($('fil-model-filter')) $('fil-model-filter').value = state.filModelFilter;
        renderFilamentsView();
      });
      frag.appendChild(card);
    }
    grid.replaceChildren(frag);
  }

  // ---------- v9.3.18 Card filamento con le sue bobine ----------

  function fgEl(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  function formatFilamentGrams(g) {
    const n = Math.max(0, Number(g) || 0);
    return n >= 1000 ? `${(n / 1000).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg` : `${Math.round(n)} g`;
  }

  function formatPurchaseDate(d) {
    if (!d) return '';
    const dt = new Date(String(d).length <= 10 ? `${d}T00:00:00` : d);
    return isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('it-IT');
  }

  // ---- v9.3.18 "Scaffale": card per filamento + pannello di dettaglio ----
  function isWideFilLayout() {
    return window.matchMedia('(min-width: 1100px)').matches;
  }

  function hexInkIsDark(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 160;
  }

  function buildSpoolDots(g, max = 8) {
    const wrap = fgEl('span', 'fs-dots');
    const rows = g.rows.slice(0, max);
    for (const r of rows) {
      const d = fgEl('span', 'fs-dot is-' + r.state);
      d.style.setProperty('--p', `${r.state === 'esaurita' ? 0 : r.m.pct}%`);
      d.title = `${r.f.code || ''} · ${SPOOL_STATE_LABEL[r.state]} · ${Math.round(r.m.remaining)} g`;
      wrap.appendChild(d);
    }
    if (g.rows.length > max) wrap.appendChild(fgEl('span', 'fs-dots-more', `+${g.rows.length - max}`));
    wrap.setAttribute('aria-label', `${g.active} bobine attive su ${g.count}`);
    return wrap;
  }

  function buildFilamentShelfCard(g, idx) {
    const selected = state.filSelectedGroup === g.key;
    const card = fgEl('button', 'fs-card' + (g.level !== 'ok' ? ' lvl-' + g.level : '') + (selected ? ' is-selected' : '') + (idx < 16 ? ' pv-card-enter' : ''));
    card.type = 'button';
    card.dataset.groupKey = g.key;
    card.setAttribute('aria-pressed', selected ? 'true' : 'false');
    if (idx < 16) card.style.setProperty('--stagger-i', String(idx));
    card.style.setProperty('--c', g.colorHex || '#6b7280');

    const band = fgEl('span', 'fs-band' + (hexInkIsDark(g.colorHex) ? ' ink-dark' : ''));
    band.appendChild(fgEl('span', 'fs-type', g.type || 'Filamento'));
    const flags = fgEl('span', 'fs-flags');
    if (g.level === 'err') flags.appendChild(fgEl('span', 'fs-flag is-err', 'Finito'));
    else if (g.level === 'warn') flags.appendChild(fgEl('span', 'fs-flag is-warn', 'Sotto scorta'));
    if (g.ordered) flags.appendChild(fgEl('span', 'fs-flag is-info', 'In ordine'));
    band.appendChild(flags);
    const reel = fgEl('span', 'fs-reel pv-bobina');
    reel.style.setProperty('--q', String(Math.round(g.pct || 0)));
    reel.setAttribute('aria-hidden', 'true');
    band.appendChild(reel);

    const body = fgEl('span', 'fs-body');
    body.appendChild(fgEl('span', 'fs-name', g.model || 'Senza marca'));
    body.appendChild(fgEl('span', 'fs-color', g.colorName || g.code));
    const foot = fgEl('span', 'fs-foot');
    foot.append(fgEl('strong', 'fs-kg', formatFilamentGrams(g.remaining)), buildSpoolDots(g));
    body.appendChild(foot);
    const subBits = [];
    if (g.active) subBits.push(`${g.active} ${g.active === 1 ? 'bobina' : 'bobine'}`);
    if (g.sealed) subBits.push(`${g.sealed} ${g.sealed === 1 ? 'sigillata' : 'sigillate'}`);
    if (g.empty) subBits.push(`${g.empty} ${g.empty === 1 ? 'finita' : 'finite'}`);
    body.appendChild(fgEl('span', 'fs-sub', subBits.join(' · ')));
    card.append(band, body);
    card.addEventListener('click', () => {
      if (state.filSelectedGroup === g.key) closeFilamentDetail();
      else openFilamentDetail(g.key);
    });
    return card;
  }

  // Menu contestuale leggero (usato da "⋯ Altro" e dalle righe bobina)
  function closeFilMenu() {
    const m = document.getElementById('pv-fil-menu');
    if (m) m.remove();
    document.removeEventListener('pointerdown', filMenuOutside, true);
  }
  function filMenuOutside(e) {
    const m = document.getElementById('pv-fil-menu');
    if (m && !m.contains(e.target) && !(e.target.closest && e.target.closest('[data-fil-menu-anchor]'))) closeFilMenu();
  }
  function openFilMenu(anchor, items) {
    const was = document.getElementById('pv-fil-menu');
    const sameAnchor = was && was.dataset.anchorId === anchor.dataset.filMenuId;
    closeFilMenu();
    if (sameAnchor) return;
    if (!anchor.dataset.filMenuId) anchor.dataset.filMenuId = 'm' + Math.random().toString(36).slice(2, 8);
    anchor.setAttribute('data-fil-menu-anchor', '');
    const m = fgEl('div', 'pv-fil-menu');
    m.id = 'pv-fil-menu';
    m.dataset.anchorId = anchor.dataset.filMenuId;
    m.setAttribute('role', 'menu');
    for (const it of items) {
      if (!it) continue;
      const b = fgEl('button', 'pv-fil-menu-item' + (it.danger ? ' is-danger' : ''), it.label);
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      if (it.hint) b.appendChild(fgEl('small', '', it.hint));
      b.addEventListener('click', () => { closeFilMenu(); it.run(); });
      m.appendChild(b);
    }
    m.dataset.openedAt = String(Date.now());
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    const mw = m.offsetWidth, mh = m.offsetHeight;
    let left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.right - mw));
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    m.style.left = `${left}px`;
    m.style.top = `${top}px`;
    document.addEventListener('pointerdown', filMenuOutside, true);
    const first = m.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  function openFilamentDetail(key) {
    state.filSelectedGroup = key;
    closeFilMenu();
    renderFilamentsView();
    const panel = $('fil-detail');
    if (panel && !isWideFilLayout()) {
      panel.scrollTop = 0;
      const close = panel.querySelector('.fd-close');
      if (close) close.focus({ preventScroll: true });
    }
  }

  function closeFilamentDetail() {
    const key = state.filSelectedGroup;
    state.filSelectedGroup = null;
    closeFilMenu();
    renderFilamentsView();
    if (key) {
      const card = document.querySelector(`.fs-card[data-group-key="${CSS.escape(key)}"]`);
      if (card && !isWideFilLayout()) card.focus({ preventScroll: true });
    }
  }

  function syncFilamentDetailChrome(open) {
    const shelf = $('fil-shelf');
    const panel = $('fil-detail');
    const back = $('fil-detail-backdrop');
    if (!shelf || !panel) return;
    shelf.classList.toggle('has-detail', open);
    panel.classList.toggle('hidden', !open);
    if (back) back.classList.toggle('hidden', !(open && !isWideFilLayout()));
  }

  function renderFilamentDetail(g) {
    const panel = $('fil-detail');
    if (!panel) return;
    const keepScroll = panel.dataset.groupKey === g.key ? panel.scrollTop : 0;
    panel.dataset.groupKey = g.key;
    panel.replaceChildren();
    panel.style.setProperty('--c', g.colorHex || '#6b7280');

    const grip = fgEl('span', 'fd-grip');
    grip.setAttribute('aria-hidden', 'true');
    const head = fgEl('div', 'fd-head');
    const sw = fgEl('span', 'fd-swatch pv-bobina');
    sw.style.setProperty('--c', g.colorHex || '#6b7280');
    sw.style.setProperty('--q', String(Math.round(g.pct || 0)));
    const tt = fgEl('div', 'fd-title');
    tt.append(fgEl('h3', '', `${g.model}${g.type ? ' ' + g.type : ''}`), fgEl('p', '', `${g.colorName} · ${g.code}`));
    const close = fgEl('button', 'fd-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Chiudi dettaglio');
    close.addEventListener('click', closeFilamentDetail);
    head.append(sw, tt, close);
    panel.append(grip, head);

    if (g.level !== 'ok' || g.ordered) {
      const flags = fgEl('div', 'fd-flags');
      if (g.level === 'err') flags.appendChild(fgEl('span', 'fg-badge is-err', 'Finito: nessuna bobina utilizzabile'));
      else if (g.level === 'warn') flags.appendChild(fgEl('span', 'fg-badge is-warn', `Sotto scorta (soglia ${Math.round(g.threshold)} g)`));
      if (g.ordered) flags.appendChild(fgEl('span', 'fg-badge is-info', 'Riordino in arrivo'));
      panel.appendChild(flags);
    }

    const linked = (state.parts || []).filter((p) => !p.deleted && p.filamentId && g.rows.some((r) => r.f.id === p.filamentId));
    const stats = fgEl('div', 'fd-stats');
    const stat = (label, value) => { const d = fgEl('div', 'fd-stat'); d.append(fgEl('small', '', label), fgEl('strong', '', value)); return d; };
    stats.append(
      stat('A scaffale', formatFilamentGrams(g.remaining)),
      stat('Bobine', g.empty ? `${g.active} + ${g.empty} finite` : String(g.active)),
      stat('Costo', g.pricePerKg !== null ? `${formatMoney(g.pricePerKg)}/kg` : '—'),
      stat('Ricambi', String(linked.length))
    );
    panel.appendChild(stats);

    const acts = fgEl('div', 'fd-actions');
    const add = fgEl('button', 'btn btn-sm btn-primary', '+ Bobina');
    add.type = 'button';
    add.title = 'Registra una o più bobine nuove di questo filamento';
    add.addEventListener('click', () => openNewSpoolForGroup(g.key));
    acts.appendChild(add);
    if (g.purchaseUrl) {
      const a = fgEl('a', 'btn btn-sm' + (g.level !== 'ok' ? ' btn-copper' : ''), g.level !== 'ok' ? 'Riordina ↗' : 'Acquista ↗');
      a.href = g.purchaseUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      acts.appendChild(a);
    }
    const gradeBtn = fgEl('button', 'btn btn-sm fd-grade');
    gradeBtn.type = 'button';
    gradeBtn.append(fgEl('span', 'grade-pill ' + (g.grade ? `grade-${g.grade}` : 'grade-none'), g.grade || '—'), fgEl('span', '', 'Affidabilità'));
    gradeBtn.title = g.grade ? `Target ${g.grade} (${GRADE_META[g.grade].label}) — clicca per cambiare` : 'Clicca per assegnare affidabilità (A–F)';
    gradeBtn.addEventListener('click', () => cycleFilamentGroupGrade(g.key));
    acts.appendChild(gradeBtn);
    panel.appendChild(acts);

    panel.appendChild(fgEl('h4', 'fd-sec', 'Bobine'));
    if (g.active > 1 && !g.inUse) panel.appendChild(fgEl('p', 'fd-hint', 'Nessuna bobina segnata "in uso": il consumo parte dalla bobina aperta più vuota. Tocca "Usa" su quella montata in stampante.'));
    const list = fgEl('div', 'fd-spools');
    for (const r of g.rows) list.appendChild(buildDetailSpoolRow(g, r));
    panel.appendChild(list);

    // Storico acquisti (raggruppato per acquisto multiplo)
    const buys = new Map();
    for (const r of g.rows) {
      const f = r.f;
      const paid = f.pricePaid !== '' && f.pricePaid !== null && f.pricePaid !== undefined && !isNaN(Number(f.pricePaid)) ? Number(f.pricePaid) : null;
      if (!f.purchaseDate && !f.supplier && paid === null) continue;
      const k = f.purchaseBatchId || f.id;
      const b = buys.get(k) || { date: f.purchaseDate || '', supplier: f.supplier || '', n: 0, total: 0, hasPrice: false };
      b.n += 1;
      if (paid !== null) { b.total += paid; b.hasPrice = true; }
      buys.set(k, b);
    }
    if (buys.size) {
      panel.appendChild(fgEl('h4', 'fd-sec', 'Acquisti'));
      const ul = fgEl('div', 'fd-buys');
      Array.from(buys.values()).sort((a, b) => String(b.date).localeCompare(String(a.date))).forEach((b) => {
        const row = fgEl('div', 'fd-buy');
        row.append(
          fgEl('span', 'fd-buy-date', b.date ? formatPurchaseDate(b.date) : 'Data n.d.'),
          fgEl('span', 'fd-buy-who', `${b.supplier || 'Fornitore n.d.'} · ${b.n} ${b.n === 1 ? 'bobina' : 'bobine'}`),
          fgEl('strong', 'fd-buy-tot', b.hasPrice ? formatMoney(b.total) : '—')
        );
        ul.appendChild(row);
      });
      panel.appendChild(ul);
    }

    if (linked.length) {
      panel.appendChild(fgEl('h4', 'fd-sec', 'Usato da'));
      const box = fgEl('div', 'fd-parts');
      linked.slice(0, 12).forEach((p) => {
        const b = fgEl('button', 'fd-part');
        b.type = 'button';
        b.append(fgEl('span', 'fd-part-id', p.id), fgEl('span', 'fd-part-name', p.name || ''));
        b.addEventListener('click', () => { if (window.PVApp && window.PVApp.openPart) window.PVApp.openPart(p.id); });
        box.appendChild(b);
      });
      if (linked.length > 12) box.appendChild(fgEl('span', 'fd-more', `e altri ${linked.length - 12}`));
      panel.appendChild(box);
    }

    const notes = String((g.rep && g.rep.notes) || '').trim();
    if (notes) {
      panel.appendChild(fgEl('h4', 'fd-sec', 'Note tecniche'));
      panel.appendChild(fgEl('p', 'fd-notes', notes));
    }
    panel.scrollTop = keepScroll;
  }

  function buildDetailSpoolRow(g, r) {
    const f = r.f;
    const row = fgEl('div', 'fd-spool is-' + r.state);
    const dot = fgEl('span', 'fs-dot is-' + r.state);
    dot.style.setProperty('--p', `${r.state === 'esaurita' ? 0 : r.m.pct}%`);
    const main = fgEl('div', 'fd-spool-main');
    const top = fgEl('div', 'fd-spool-top');
    top.append(fgEl('strong', 'fd-spool-state', SPOOL_STATE_LABEL[r.state]), fgEl('strong', 'fd-spool-grams', `${Math.round(r.m.remaining)} g`));
    main.appendChild(top);
    main.appendChild(fgEl('span', 'fd-spool-code', f.code || '—'));
    const meta = [];
    if (f.location) meta.push(f.location);
    if (f.purchaseDate) meta.push(`acquistata ${formatPurchaseDate(f.purchaseDate)}`);
    const paid = f.pricePaid !== '' && f.pricePaid !== null && f.pricePaid !== undefined && !isNaN(Number(f.pricePaid)) ? Number(f.pricePaid) : null;
    if (paid !== null) meta.push(formatMoney(paid));
    if (meta.length) main.appendChild(fgEl('small', 'fd-spool-meta', meta.join(' · ')));
    const track = fgEl('span', 'fg-spool-track');
    const fill = fgEl('span', 'fg-spool-fill' + (r.m.level !== 'ok' ? ' ' + r.m.level : ''));
    fill.style.width = `${r.m.pct}%`;
    track.appendChild(fill);
    main.appendChild(track);
    const acts = fgEl('div', 'fd-spool-acts');
    if (r.state !== 'in-uso' && r.state !== 'esaurita') {
      const use = fgEl('button', 'btn btn-xs', 'Usa');
      use.type = 'button';
      use.title = 'Segna come bobina montata: i consumi partono da qui';
      use.addEventListener('click', () => setFilamentSpoolInUse(f.id));
      acts.appendChild(use);
    }
    const more = fgEl('button', 'btn btn-xs fd-more-btn', '⋯');
    more.type = 'button';
    more.setAttribute('aria-label', `Altre azioni bobina ${f.code || ''}`);
    more.setAttribute('aria-haspopup', 'menu');
    more.addEventListener('click', () => openFilMenu(more, [
      { label: 'Pesa sulla bilancia', hint: 'Aggiorna i grammi residui', run: () => openWeighSpoolModal({ mode: 'direct', filId: f.id }) },
      { label: 'Movimenti', hint: 'Consumi, pesate, stampe fallite', run: () => window.PVMagazzino.apriMovimenti('bobina', f.id) },
      { label: 'Stampa etichetta QR', run: () => printFilamentQrLabels([f]) },
      { label: 'Modifica bobina', hint: 'Dati, acquisto, ubicazione', run: () => openFilamentModal(f.id, false) }
    ]));
    acts.appendChild(more);
    row.append(dot, main, acts);
    return row;
  }

  function renderFilamentKpis(allGroups, active) {
    const box = $('fil-kpis');
    if (!box) return;
    const totG = allGroups.reduce((a, g) => a + g.remaining, 0);
    const totVal = allGroups.reduce((a, g) => a + g.value, 0);
    const kgVals = allGroups.filter((g) => g.pricePerKg !== null && g.remaining > 0);
    const avgKg = kgVals.length ? kgVals.reduce((a, g) => a + g.pricePerKg * g.remaining, 0) / kgVals.reduce((a, g) => a + g.remaining, 0) : null;
    const nReorder = allGroups.filter((g) => g.level !== 'ok').length;
    const nOrdered = allGroups.filter((g) => g.ordered).length;
    const f = state.filAvailabilityFilter;
    const tiles = [
      { key: 'all', label: 'A scaffale', value: `${(totG / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })} kg`, sub: `${allGroups.length} ${allGroups.length === 1 ? 'filamento' : 'filamenti'} · ${active.length} ${active.length === 1 ? 'bobina' : 'bobine'}` },
      { key: null, label: 'Valore', value: totVal > 0 ? formatMoney(totVal) : '—', sub: avgKg !== null ? `media ${formatMoney(avgKg)}/kg` : 'aggiungi i prezzi' },
      { key: 'reorder', label: 'Da riordinare', value: String(nReorder), sub: nReorder ? 'sotto scorta o finiti' : 'tutto in ordine', tone: nReorder ? 'warn' : '' },
      { key: 'In ordine', label: 'In arrivo', value: String(nOrdered), sub: nOrdered ? 'riordini segnati' : 'nessun riordino', tone: nOrdered ? 'info' : '' }
    ];
    box.replaceChildren(...tiles.map((t) => {
      const el = fgEl(t.key !== null ? 'button' : 'div', 'fil-kpi' + (t.tone ? ' is-' + t.tone : '') + (t.key !== null ? ' is-clickable' : '') + (t.key !== null && t.key !== 'all' && f === t.key ? ' is-active' : ''));
      if (t.key !== null) {
        el.type = 'button';
        el.setAttribute('aria-pressed', f === t.key ? 'true' : 'false');
        el.addEventListener('click', () => setFilAvailabilityFilter(f === t.key && t.key !== 'all' ? 'all' : t.key));
      }
      el.append(fgEl('small', '', t.label), fgEl('strong', '', t.value), fgEl('span', '', t.sub));
      return el;
    }));
  }

  function setFilAvailabilityFilter(v) {
    state.filAvailabilityFilter = v;
    const seg = $('fil-availability-filters');
    if (seg) seg.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.favail === v));
    renderFilamentsView();
  }

  async function cycleFilamentGroupGrade(groupKey) {
    const spools = getActiveFilaments().filter((x) => filamentGroupKey(x) === groupKey);
    if (!spools.length) return;
    const g = buildFilamentGroups(spools)[0];
    const seq = ['', 'A', 'B', 'C', 'D', 'E', 'F'];
    const next = seq[(seq.indexOf(g.grade || '') + 1) % seq.length];
    const now = new Date().toISOString();
    for (const f of spools) {
      f.reliabilityGrade = next;
      f.updatedAt = now;
      f.updatedBy = state.settings.operatorName || 'Operatore';
    }
    await saveFilamentsToStorage(true);
    renderFilamentsView();
    showToast(next ? `Affidabilità ${g.code}: Target ${next} (${GRADE_META[next].label}).` : `Affidabilità ${g.code} rimossa.`, 'info');
  }

  function renderFilamentMaterialChips(allGroups) {
    const box = $('fil-material-chips');
    if (!box) return;
    const counts = new Map();
    for (const g of allGroups) {
      const t = String(g.type || '').trim();
      if (!t) continue;
      counts.set(t, (counts.get(t) || 0) + 1);
    }
    box.replaceChildren();
    if (counts.size < 2) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const mk = (label, val, n) => {
      const b = fgEl('button', 'fil-color-chip' + ((state.filTypeFilter || '') === val ? ' active' : ''));
      b.type = 'button';
      b.appendChild(fgEl('span', '', label));
      if (n !== null) b.appendChild(fgEl('span', 'chip-cnt', String(n)));
      b.addEventListener('click', () => {
        state.filTypeFilter = (state.filTypeFilter || '') === val ? '' : val;
        if ($('fil-type-filter')) $('fil-type-filter').value = state.filTypeFilter;
        renderFilamentsView();
      });
      return b;
    };
    box.appendChild(mk('Tutti i materiali', '', null));
    Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0], 'it')).forEach(([t, n]) => box.appendChild(mk(t, t, n)));
  }

  function openNewSpoolForGroup(groupKey) {
    const spools = getActiveFilaments().filter((x) => filamentGroupKey(x) === groupKey);
    if (!spools.length) return openFilamentModal(null, false);
    const g = buildFilamentGroups(spools)[0];
    const src = g.rep;
    openFilamentModal(null, false);
    state.filAddingToGroup = groupKey;
    $('fm-title').textContent = `Nuova bobina · ${g.model} ${g.type} ${g.colorName}`;
    $('fil-model').value = src.model || '';
    $('fil-type').value = src.type || '';
    $('fil-color-name').value = src.colorName || '';
    $('fil-color-hex').value = src.colorHex || '#1a1d22';
    syncFilamentGradeSelectorUI(src.reliabilityGrade || '');
    const m = getFilamentSpoolMetrics(src);
    $('fil-initial-g').value = String(m.initial);
    $('fil-remaining-g').value = String(m.initial);
    $('fil-tare-g').value = m.tare !== null ? String(m.tare) : '';
    $('fil-low-threshold-g').value = String(m.threshold);
    $('fil-location').value = src.location || '';
    $('fil-price-kg').value = src.pricePerKg ?? '';
    $('fil-purchase-url').value = src.purchaseUrl || '';
    if ($('fil-supplier')) $('fil-supplier').value = src.supplier || '';
    if ($('fil-purchase-date')) $('fil-purchase-date').value = new Date().toISOString().slice(0, 10);
    syncFilamentColorPresetHighlight();
    updateFilamentAutoCode(true);
    setTimeout(() => { if ($('fil-qty')) $('fil-qty').focus(); }, 60);
  }

  function renderFilamentsView() {
    updateResetFiltersVisibility();
    refreshFilamentFilterDropdowns();
    renderFilamentFilterChips();
    syncFilamentKpiActiveUI();
    const active = getActiveFilaments();
    renderBrandReliabilityPanel(active);
    const list = getFilteredFilaments();

    const cntAvail = active.filter((f) => normalizeFilamentAvailability(f.availability) === 'Disponibile').length;
    const cntLow = active.filter((f) => normalizeFilamentAvailability(f.availability) === 'In esaurimento').length;
    const cntOut = active.filter((f) => normalizeFilamentAvailability(f.availability) === 'Esaurito').length;
    const prices = active.map((f) => f.pricePerKg).filter((v) => v !== '' && v !== null && v !== undefined && !isNaN(Number(v))).map(Number);

    $('fil-stat-total').textContent = active.length;
    $('fil-stat-avail').textContent = cntAvail;
    $('fil-stat-low').textContent = cntLow;
    $('fil-stat-out').textContent = cntOut;
    $('fil-stat-avail').classList.toggle('is-zero', cntAvail === 0);
    $('fil-stat-low').classList.toggle('is-zero', cntLow === 0);
    $('fil-stat-out').classList.toggle('is-zero', cntOut === 0);
    const allGroups = buildFilamentGroups(active);
    const groupByKey = new Map(allGroups.map((g) => [g.key, g]));
    if ($('fil-summary-text')) {
      const totKg = allGroups.reduce((a, g) => a + g.remaining, 0) / 1000;
      const totVal = allGroups.reduce((a, g) => a + g.value, 0);
      const nReorder = allGroups.filter((g) => g.level !== 'ok').length;
      const bits = [
        `${allGroups.length} ${allGroups.length === 1 ? 'filamento' : 'filamenti'}`,
        `${active.length} ${active.length === 1 ? 'bobina' : 'bobine'}`,
        `${totKg.toLocaleString('it-IT', { maximumFractionDigits: 1 })} kg a scaffale`
      ];
      if (totVal > 0) bits.push(`valore ${formatMoney(totVal)}`);
      if (nReorder > 0) bits.push(`<strong class="sum-warn">${nReorder} da riordinare</strong>`);
      $('fil-summary-text').innerHTML = bits.join(' · ');
    }
    renderFilamentMaterialChips(allGroups);
    renderFilamentKpis(allGroups, active);
    $('fil-stat-avgprice').textContent = prices.length > 0
      ? formatMoney(prices.reduce((a, b) => a + b, 0) / prices.length)
      : '—';

    const shownKeys = [];
    for (const f of list) {
      const k = filamentGroupKey(f);
      if (!shownKeys.includes(k)) shownKeys.push(k);
    }
    $('fil-results-count').textContent = state.filViewMode === 'grid'
      ? `${shownKeys.length} ${shownKeys.length === 1 ? 'filamento' : 'filamenti'}`
      : (list.length === active.length ? `${list.length} ${list.length === 1 ? 'bobina' : 'bobine'}` : `${list.length} / ${active.length} bobine`);

    const gridEl = $('filaments-grid');
    const tblWrap = $('filaments-table-wrap');
    const tbody = $('filaments-table-body');
    const emptyEl = $('filaments-empty');

    if (list.length === 0) {
      syncFilamentDetailChrome(false);
      gridEl.innerHTML = '';
      tbody.innerHTML = '';
      gridEl.classList.add('hidden');
      tblWrap.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      const isFilFiltered = active.length > 0;
      $('btn-fil-empty-reset').classList.toggle('hidden', !isFilFiltered);
      $('btn-fil-empty-new').classList.toggle('hidden', isFilFiltered);
      $('btn-fil-load-demo').classList.toggle('hidden', isFilFiltered);
      $('filaments-empty-msg').textContent = !isFilFiltered
        ? 'Registra i tuoi filamenti con modello, tipo, colore, stato di disponibilità, ubicazione e link d\'acquisto.'
        : 'Nessun filamento corrisponde ai filtri o alla ricerca corrente.';
      return;
    }

    emptyEl.classList.add('hidden');

    if (state.filViewMode === 'grid') {
      gridEl.classList.remove('hidden');
      tblWrap.classList.add('hidden');
      gridEl.classList.add('fs-grid');
      const fFrag = document.createDocumentFragment();
      shownKeys.forEach((k, idx) => {
        const g = groupByKey.get(k);
        if (g) fFrag.appendChild(buildFilamentShelfCard(g, idx));
      });
      const arrange = window.PVMotion ? window.PVMotion.flip(gridEl, '.fs-card', ['groupKey']) : null;
      gridEl.replaceChildren(fFrag);
      const sel = state.filSelectedGroup ? groupByKey.get(state.filSelectedGroup) : null;
      if (sel) renderFilamentDetail(sel);
      else state.filSelectedGroup = null;
      syncFilamentDetailChrome(!!sel);
      if (arrange) arrange();
    } else {
      syncFilamentDetailChrome(false);
      gridEl.classList.add('hidden');
      tblWrap.classList.remove('hidden');
      const ftFrag = document.createDocumentFragment();

      for (const f of list) {
        const avail = normalizeFilamentAvailability(f.availability);
        const safeBuyUrl = sanitizeExternalUrl(f.purchaseUrl);
        const isUrgent = avail === 'Esaurito' || avail === 'In esaurimento';

        const tr = document.createElement('tr');
        tr.className = 'clickable';
        tr.addEventListener('click', () => openFilamentModal(f.id, false));

        const tdCode = document.createElement('td');
        const spCode = document.createElement('span');
        spCode.className = 'id-chip';
        spCode.textContent = f.code;
        tdCode.appendChild(spCode);

        const tdSt = document.createElement('td');
        const stBtn = document.createElement('button');
        stBtn.type = 'button';
        stBtn.className = filamentAvailabilityBadgeClass(avail) + ' clickable-status';
        stBtn.textContent = avail;
        stBtn.title = 'Clicca per cambiare stato';
        stBtn.addEventListener('click', (e) => { e.stopPropagation(); cycleFilamentAvailability(f.id); });
        tdSt.appendChild(stBtn);

        const tdMod = document.createElement('td');
        const mStrong = document.createElement('span');
        mStrong.style.fontWeight = '700';
        mStrong.textContent = f.model;
        tdMod.appendChild(mStrong);
        if (f.type) {
          const tp = document.createElement('span');
          tp.className = 'filament-type-pill';
          tp.style.marginLeft = '6px';
          tp.textContent = f.type;
          tdMod.appendChild(tp);
        }

        const tdCol = document.createElement('td');
        const cWrap = document.createElement('div');
        cWrap.style.display = 'flex';
        cWrap.style.alignItems = 'center';
        cWrap.style.gap = '7px';
        const sw = document.createElement('span');
        sw.className = 'spool-swatch-sm';
        sw.style.background = f.colorHex || '#6b7280';
        const cn = document.createElement('span');
        cn.textContent = f.colorName;
        cWrap.append(sw, cn);
        tdCol.appendChild(cWrap);

        const spT = getFilamentSpoolMetrics(f);
        const tdRem = document.createElement('td');
        const remBox = document.createElement('div');
        remBox.className = 'spool-table-cell';
        const remTxt = document.createElement('div');
        remTxt.style.fontFamily = 'var(--mono)';
        remTxt.style.fontSize = '11px';
        remTxt.style.fontWeight = '700';
        remTxt.textContent = `${spT.remaining} g (${spT.pct}%)`;
        const remTrk = document.createElement('div');
        remTrk.className = 'spool-meter-track';
        const remFl = document.createElement('div');
        remFl.className = 'spool-meter-fill' + (spT.level !== 'ok' ? ' ' + spT.level : '');
        remFl.style.width = `${spT.pct}%`;
        remTrk.appendChild(remFl);
        remBox.append(remTxt, remTrk);
        tdRem.appendChild(remBox);

        const tdLoc = document.createElement('td');
        tdLoc.textContent = f.location || '—';

        const tdPrice = document.createElement('td');
        tdPrice.textContent = f.pricePerKg !== '' && f.pricePerKg !== null && !isNaN(Number(f.pricePerKg))
          ? `${formatMoney(f.pricePerKg)}/kg`
          : '—';

        const tdBuy = document.createElement('td');
        if (safeBuyUrl) {
          const aBuy = document.createElement('a');
          aBuy.href = safeBuyUrl;
          aBuy.target = '_blank';
          aBuy.rel = 'noopener noreferrer';
          aBuy.className = 'btn-restock-link' + (isUrgent ? ' urgent' : '');
          aBuy.textContent = isUrgent ? 'Riordina ↗' : 'Link ↗';
          aBuy.addEventListener('click', (e) => e.stopPropagation());
          tdBuy.appendChild(aBuy);
        } else {
          tdBuy.style.color = 'var(--text-muted)';
          tdBuy.textContent = '—';
        }

        const tdAct = document.createElement('td');
        const wAct = document.createElement('div');
        wAct.style.display = 'flex';
        wAct.style.gap = '4px';

        const bWeigh = document.createElement('button');
        bWeigh.type = 'button';
        bWeigh.className = 'btn btn-xs btn-copper';
        bWeigh.textContent = 'Pesa';
        bWeigh.title = 'Pesa bobina sulla bilancia';
        bWeigh.addEventListener('click', (e) => { e.stopPropagation(); openWeighSpoolModal({ mode: 'direct', filId: f.id }); });

        const bQr = document.createElement('button');
        bQr.type = 'button';
        bQr.className = 'btn btn-xs';
        bQr.textContent = 'QR';
        bQr.addEventListener('click', (e) => { e.stopPropagation(); printFilamentQrLabels([f]); });

        const bEd = document.createElement('button');
        bEd.type = 'button';
        bEd.className = 'btn btn-xs btn-primary';
        bEd.textContent = 'Modifica';
        bEd.addEventListener('click', (e) => { e.stopPropagation(); openFilamentModal(f.id, false); });

        wAct.append(bWeigh, bQr, bEd);
        tdAct.appendChild(wAct);
        const tdGrade = document.createElement('td');
        const gT = normalizeReliabilityGrade(f.reliabilityGrade);
        const gBtnT = document.createElement('button');
        gBtnT.type = 'button';
        gBtnT.className = 'grade-pill ' + (gT ? `grade-${gT}` : 'grade-none');
        gBtnT.textContent = gT || '—';
        gBtnT.title = 'Clicca per cambiare target affidabilità (A–F)';
        gBtnT.addEventListener('click', (e) => { e.stopPropagation(); cycleFilamentReliabilityGrade(f.id); });
        tdGrade.appendChild(gBtnT);

        tr.append(tdCode, tdSt, tdGrade, tdMod, tdCol, tdRem, tdLoc, tdPrice, tdBuy, tdAct);
        ftFrag.appendChild(tr);
      }
      tbody.replaceChildren(ftFrag);
    }
  }

  function updateFilamentAutoCode(force = false) {
    const model = $('fil-model').value.trim();
    const type = $('fil-type').value.trim();
    const color = $('fil-color-name').value.trim();
    const autoCode = generateFilamentCode(model, type, color, state.editingFilamentId);
    const hint = $('fil-code-hint');

    if (force || !state.filCodeManuallyEdited) {
      $('fil-code').value = autoCode;
      $('fm-code-badge').textContent = autoCode;
      if (force) state.filCodeManuallyEdited = false;
    }
    if (hint) {
      hint.textContent = `Formula: ${filamentToken(model, 3, 'MOD')} (Modello) - ${filamentToken(type, 6, 'TIP')} (Tipo) - ${filamentToken(color, 3, 'COL')} (Colore)`;
    }
  }

  // ---------- SPOOLMANDB LOOKUP & PESA BOBINA CALCULATOR (v4.1) ----------
  function updateSpoolmanColorChipUI() {
    const chip = $('smdb-color-chip');
    if (!chip) return;
    if (!state.smdbColorFilter) {
      chip.classList.add('hidden');
      return;
    }
    $('smdb-color-chip-dot').style.background = state.smdbColorFilter.hex || '#6b7280';
    $('smdb-color-chip-label').textContent = `Solo colore: ${state.smdbColorFilter.name || state.smdbColorFilter.hex}`;
    chip.classList.remove('hidden');
  }

  function setSpoolmanColorFilter(hex, name, triggerRender = true) {
    if (!hex && !name) {
      state.smdbColorFilter = null;
    } else {
      state.smdbColorFilter = {
        hex: hex || '#6b7280',
        name: String(name || '').trim() || hex
      };
    }
    updateSpoolmanColorChipUI();
    if (triggerRender) renderSpoolmanSearchResults();
  }

  function resetSpoolmanSearchUI() {
    state.smdbColorFilter = null;
    updateSpoolmanColorChipUI();
    if ($('smdb-search-input')) $('smdb-search-input').value = '';
    if ($('btn-smdb-clear')) $('btn-smdb-clear').classList.add('hidden');
    if ($('smdb-results')) {
      $('smdb-results').innerHTML = '';
      $('smdb-results').classList.add('hidden');
    }
  }

  function updateSpoolmanStatusLabel() {
    const el = $('smdb-status');
    if (!el || typeof SpoolmanDB === 'undefined') return;
    const st = SpoolmanDB.getStatus();
    if (st.source === 'remote' || st.source === 'cache') {
      el.textContent = `${st.count.toLocaleString('it-IT')} filamenti in cache`;
    } else if (st.source === 'starter') {
      el.textContent = `${st.count} preset offline`;
    } else {
      el.textContent = 'Pronto';
    }
  }

  async function initSpoolmanDbInModal(forceRefresh = false) {
    if (typeof SpoolmanDB === 'undefined') return;
    const el = $('smdb-status');
    if (el) el.textContent = forceRefresh ? 'Aggiornamento da SpoolmanDB...' : 'Caricamento DB...';
    try {
      await SpoolmanDB.ensureLoaded({ forceRefresh });
      updateSpoolmanStatusLabel();
      if (forceRefresh) {
        const st = SpoolmanDB.getStatus();
        showToast(`SpoolmanDB aggiornato (${st.count.toLocaleString('it-IT')} filamenti).`, 'success');
      }
      if (($('smdb-search-input') && $('smdb-search-input').value.trim()) || state.smdbColorFilter) {
        renderSpoolmanSearchResults();
      }
    } catch {
      updateSpoolmanStatusLabel();
    }
  }

  function applySpoolmanSelection(item) {
    if (!item) return;
    $('fil-model').value = item.manufacturer || '';
    $('fil-type').value = item.material || '';
    $('fil-color-name').value = item.colorName || item.name || '';
    $('fil-color-hex').value = item.colorHex || '#1a1d22';

    if (item.weight && item.weight >= 50) {
      $('fil-initial-g').value = String(item.weight);
      if (!state.editingFilamentId) {
        $('fil-remaining-g').value = String(item.weight);
      }
    }
    if (item.spoolWeight !== null && item.spoolWeight !== undefined) {
      $('fil-tare-g').value = String(item.spoolWeight);
    }

    const specLine = SpoolmanDB.formatSpecsNote(item);
    const curNotes = $('fil-notes').value.trim();
    if (specLine) {
      if (!curNotes || /^Ugello \d+°C|^Piatto \d+°C|^Densità |^Bobina |^Tara /i.test(curNotes)) {
        $('fil-notes').value = specLine;
      } else if (!curNotes.includes(specLine)) {
        $('fil-notes').value = `${specLine}\n${curNotes}`;
      }
    }

    syncFilamentColorPresetHighlight();
    if (!state.editingFilamentId) state.filCodeManuallyEdited = false;
    updateFilamentAutoCode(false);
    resetSpoolmanSearchUI();
    showToast(
      `Compilato da SpoolmanDB: ${item.manufacturer} ${item.material} — ${item.colorName}${item.spoolWeight !== null ? ' (Tara ' + item.spoolWeight + 'g)' : ''}.`,
      'success'
    );
  }

  function renderSpoolmanSearchResults() {
    if (typeof SpoolmanDB === 'undefined') return;
    const q = ($('smdb-search-input') ? $('smdb-search-input').value : '').trim();
    const colorFilter = state.smdbColorFilter;
    const box = $('smdb-results');
    if ($('btn-smdb-clear')) $('btn-smdb-clear').classList.toggle('hidden', !q);
    if (!box) return;
    if (!q && !colorFilter) {
      box.innerHTML = '';
      box.classList.add('hidden');
      return;
    }

    const hits = SpoolmanDB.search(q, { limit: 20, colorFilter });
    box.innerHTML = '';
    box.classList.remove('hidden');

    if (hits.length === 0) {
      const em = document.createElement('div');
      em.style.padding = '10px 12px';
      em.style.fontSize = '12px';
      em.style.color = 'var(--text-muted)';
      em.textContent = colorFilter
        ? `Nessun filamento di colore "${colorFilter.name}" trovato in SpoolmanDB${q ? ' per "' + q + '"' : ''}.`
        : `Nessun filamento trovato in SpoolmanDB per "${q}".`;
      box.appendChild(em);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of hits) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'smdb-item';

      const left = document.createElement('div');
      left.className = 'smdb-item-left';

      const sw = document.createElement('span');
      sw.className = 'spool-swatch-sm';
      sw.style.background = item.colorHex;
      left.appendChild(sw);

      const col = document.createElement('div');
      col.style.minWidth = '0';
      const tEl = document.createElement('div');
      tEl.className = 'smdb-item-title';
      tEl.textContent = `${item.manufacturer} · ${item.name}`;

      const subParts = [`${item.weight} g`];
      if (item.spoolWeight !== null) subParts.push(`Tara ${item.spoolWeight} g`);
      if (item.extruderTemp) subParts.push(`${item.extruderTemp}°C${item.bedTemp ? '/' + item.bedTemp + '°C' : ''}`);
      if (item.spoolType) subParts.push(item.spoolType);
      const sEl = document.createElement('div');
      sEl.className = 'smdb-item-sub';
      sEl.textContent = subParts.join(' · ');

      col.append(tEl, sEl);
      left.appendChild(col);

      const tags = document.createElement('div');
      tags.className = 'smdb-item-tags';
      const matP = document.createElement('span');
      matP.className = 'filament-type-pill';
      matP.textContent = item.material;
      tags.appendChild(matP);

      btn.append(left, tags);
      btn.addEventListener('click', () => applySpoolmanSelection(item));
      frag.appendChild(btn);
    }
    box.appendChild(frag);
  }

  function renderWeighTarePresets(activeTare) {
    const wrap = $('ws-tare-presets');
    if (!wrap || typeof SpoolmanDB === 'undefined') return;
    wrap.innerHTML = '';
    for (const preset of SpoolmanDB.TARE_PRESETS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tare-preset-chip' + (Number(activeTare) === preset.grams ? ' active' : '');
      b.textContent = `${preset.label} ${preset.grams}g`;
      b.title = preset.hint;
      b.addEventListener('click', () => {
        $('ws-tare-g').value = String(preset.grams);
        renderWeighTarePresets(preset.grams);
        updateWeighSpoolPreview();
      });
      wrap.appendChild(b);
    }
  }

  function computeWeighSpoolValues() {
    const ctx = state.weighContext;
    if (!ctx) return null;
    const grossRaw = $('ws-gross-g').value;
    const tareRaw = $('ws-tare-g').value;
    const tare = tareRaw !== '' && !isNaN(parseFloat(tareRaw)) ? Math.max(0, Math.round(parseFloat(tareRaw))) : 0;
    if (grossRaw === '' || isNaN(parseFloat(grossRaw))) {
      return { valid: false, tare };
    }
    const gross = Math.max(0, Math.round(parseFloat(grossRaw) * 10) / 10);
    const net = Math.max(0, Math.round((gross - tare) * 10) / 10);
    const initial = Math.max(50, Number(ctx.initial) || 1000);
    const threshold = Math.max(0, Number(ctx.threshold) || 0);
    const pct = Math.max(0, Math.min(100, Math.round((net / initial) * 100)));
    const nextStatus = net <= 0 ? 'Esaurito' : (net <= threshold ? 'In esaurimento' : 'Disponibile');
    const level = net <= 0 ? 'err' : (net <= threshold ? 'warn' : 'ok');
    return { valid: true, gross, tare, net, initial, threshold, pct, nextStatus, level, belowTare: gross < tare };
  }

  function updateWeighSpoolPreview() {
    const res = computeWeighSpoolValues();
    if (!res) return;
    const big = $('ws-net-big');
    const fLine = $('ws-formula-line');
    const rocchetto = $('ws-swatch');
    const stEl = $('ws-next-status');

    big.classList.toggle('is-prima', !res.valid);
    if (!res.valid) {
      big.textContent = rocchetto.dataset.grammi || '— g';
      fLine.textContent = 'Metti la bobina sulla bilancia e scrivi il peso.';
      rocchetto.style.setProperty('--q', rocchetto.dataset.prima || '0');
      stEl.className = 'badge hidden';
      return;
    }

    big.textContent = `${res.net} g`;
    fLine.textContent = res.belowTare
      ? `Pesa meno della bobina vuota (${res.tare} g): controlla il tipo di bobina. Per ora segno 0 g.`
      : `${res.gross} g meno ${res.tare} g di bobina vuota: resta il ${res.pct}% di ${res.initial} g.`;
    fLine.classList.toggle('is-warn', !!res.belowTare);
    rocchetto.style.setProperty('--q', String(Math.max(0, Math.min(100, res.pct))));
    stEl.className = filamentAvailabilityBadgeClass(res.nextStatus);
    stEl.textContent = res.nextStatus;
  }

  function openWeighSpoolModal({ mode = 'direct', filId = null } = {}) {
    let ctx = null;
    if (mode === 'direct') {
      const f = findFilamentById(filId);
      if (!f) return;
      const sp = getFilamentSpoolMetrics(f);
      ctx = {
        mode: 'direct',
        filId: f.id,
        code: f.code,
        title: `${f.model}${f.type ? ' · ' + f.type : ''} — ${f.colorName}`,
        colorHex: f.colorHex || '#6b7280',
        currentRem: sp.remaining,
        initial: sp.initial,
        threshold: sp.threshold,
        tare: sp.tare !== null ? sp.tare : 250
      };
    } else {
      const initG = Math.max(50, parseFloat($('fil-initial-g').value) || 1000);
      const remG = Math.max(0, parseFloat($('fil-remaining-g').value) || 0);
      const thrG = Math.max(0, parseFloat($('fil-low-threshold-g').value) || 150);
      const tareIn = $('fil-tare-g').value;
      const tareG = tareIn !== '' && !isNaN(parseFloat(tareIn)) ? Math.max(0, Math.round(parseFloat(tareIn))) : 250;
      const mod = $('fil-model').value.trim() || 'Bobina';
      const tp = $('fil-type').value.trim();
      const cn = $('fil-color-name').value.trim();
      ctx = {
        mode: 'form',
        filId: state.editingFilamentId,
        code: $('fil-code').value.trim().toUpperCase() || 'MOD-TIP-COL',
        title: `${mod}${tp ? ' · ' + tp : ''}${cn ? ' — ' + cn : ''}`,
        colorHex: $('fil-color-hex').value || '#6b7280',
        currentRem: remG,
        initial: initG,
        threshold: thrG,
        tare: tareG
      };
    }

    state.weighContext = ctx;
    $('ws-code-badge').textContent = ctx.code;
    const rocchetto = $('ws-swatch');
    rocchetto.style.setProperty('--c', ctx.colorHex || '#6b7280');
    rocchetto.dataset.grammi = `${Math.round(Number(ctx.currentRem) || 0)} g`;
    rocchetto.dataset.prima = String(Math.max(0, Math.min(100, Math.round(((Number(ctx.currentRem) || 0) / Math.max(1, Number(ctx.initial) || 1000)) * 100))));
    $('ws-title').textContent = ctx.title;
    $('ws-current-rem').textContent = `Prima: ${ctx.currentRem} g su ${ctx.initial}`;
    $('ws-gross-g').value = '';
    $('ws-tare-g').value = String(ctx.tare);
    renderWeighTarePresets(ctx.tare);
    updateWeighSpoolPreview();

    openModal('weigh-spool-modal');
    setTimeout(() => $('ws-gross-g').focus(), 35);
  }

  async function submitWeighSpoolForm(e) {
    if (e) e.preventDefault();
    const res = computeWeighSpoolValues();
    if (!res || !res.valid) {
      showToast('Inserisci il peso lordo letto sulla bilancia (in grammi).', 'error');
      return;
    }

    const ctx = state.weighContext;
    if (!ctx) return;

    if (ctx.mode === 'form') {
      $('fil-remaining-g').value = String(res.net);
      $('fil-tare-g').value = String(res.tare);
      $('fil-availability').value = res.nextStatus;
      closeModal('weigh-spool-modal');
      showToast(`Calcolato residuo: ${res.net} g (${res.pct}% · ${res.nextStatus}). Salva il filamento per confermare.`, 'success');
      return;
    }

    const f = findFilamentById(ctx.filId);
    if (!f) {
      closeModal('weigh-spool-modal');
      return;
    }
    const prevRem = f.remainingGrams;
    const prevTare = f.tareGrams;
    const prevAvail = f.availability;
    contaGrammi(f, res.net, { w: 'Pesata' });
    f.tareGrams = res.tare;
    f.availability = res.nextStatus;
    await saveFilamentsToStorage(true);
    renderFilamentsView();
    if (!$('editor-modal').classList.contains('hidden')) renderFilamentAvailabilityAlert();
    closeModal('weigh-spool-modal');
    showToast(`Bobina ${f.code} pesata: ${res.net} g residui (${res.pct}% · ${res.nextStatus}).`, 'success', {
      label: 'Annulla',
      onClick: async () => {
        const curF = findFilamentById(f.id);
        if (!curF) return;
        contaGrammi(curF, prevRem, { w: 'Annullata la pesata' });
        curF.tareGrams = prevTare;
        curF.availability = prevAvail;
        await saveFilamentsToStorage(true);
        renderFilamentsView();
        showToast(`Pesatura ${curF.code} annullata (${prevRem} g).`, 'info');
      }
    });
  }


  function syncFilamentColorPresetHighlight() {
    const box = $('fil-color-presets');
    if (!box) return;
    const curHex = String($('fil-color-hex').value || '').toLowerCase();
    const curName = String($('fil-color-name').value || '').trim().toLowerCase();
    box.querySelectorAll('button[data-hex]').forEach((btn) => {
      const matchHex = (btn.dataset.hex || '').toLowerCase() === curHex;
      const matchName = curName && (btn.dataset.name || '').toLowerCase() === curName;
      btn.classList.toggle('active', matchName || (matchHex && !curName));
    });
  }

  function bindFilamentPurchaseFieldsOnce() {
    if (state.filBuyFieldsBound) return;
    state.filBuyFieldsBound = true;
    const upd = () => {
      const paid = parseFloat($('fil-price-paid') ? $('fil-price-paid').value : '');
      const init = parseFloat($('fil-initial-g').value) || 1000;
      const hint = $('fil-price-paid-hint');
      if (!isNaN(paid) && paid > 0 && init > 0) {
        const perKg = Math.round((paid / (init / 1000)) * 100) / 100;
        $('fil-price-kg').value = perKg.toFixed(2);
        if (hint) hint.textContent = `= ${formatMoney(perKg)}/kg`;
      } else if (hint) {
        hint.textContent = '';
      }
    };
    if ($('fil-price-paid')) $('fil-price-paid').addEventListener('input', upd);
    $('fil-initial-g').addEventListener('input', upd);
  }

  function fillSupplierDatalist() {
    const dl = $('fil-supplier-datalist');
    if (!dl) return;
    const names = Array.from(new Set(getActiveFilaments().map((f) => String(f.supplier || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'it'));
    dl.replaceChildren(...names.map((n) => { const o = document.createElement('option'); o.value = n; return o; }));
  }

  function openFilamentModal(filId = null, fromPartEditor = false) {
    state.editingFilamentId = filId;
    state.quickAddFilamentFromEditor = !!fromPartEditor;
    state.filAddingToGroup = null;
    bindFilamentPurchaseFieldsOnce();
    fillSupplierDatalist();
    if ($('fil-qty-group')) $('fil-qty-group').classList.toggle('hidden', !!filId);
    if ($('fil-qty')) $('fil-qty').value = '1';
    if ($('fil-price-paid-hint')) $('fil-price-paid-hint').textContent = '';

    if (!filId) {
      state.filCodeManuallyEdited = false;
      $('fm-title').textContent = 'Nuova bobina';
      if ($('fil-purchase-date')) $('fil-purchase-date').value = new Date().toISOString().slice(0, 10);
      if ($('fil-supplier')) $('fil-supplier').value = '';
      if ($('fil-price-paid')) $('fil-price-paid').value = '';
      $('fil-model').value = '';
      $('fil-type').value = '';
      $('fil-color-name').value = '';
      $('fil-color-hex').value = '#1a1d22';
      $('fil-availability').value = 'Disponibile';
      syncFilamentGradeSelectorUI('');
      $('fil-initial-g').value = '1000';
      $('fil-remaining-g').value = '1000';
      $('fil-tare-g').value = '';
      $('fil-low-threshold-g').value = '150';
      $('fil-location').value = '';
      $('fil-price-kg').value = state.settings.defaultFilamentRate ?? 22;
      if ($('fil-barcode')) $('fil-barcode').value = '';
      $('fil-purchase-url').value = '';
      $('fil-notes').value = '';
      $('btn-fil-delete').classList.add('hidden');
      $('btn-fil-print-qr').classList.add('hidden');
      if ($('btn-fil-write-nfc')) $('btn-fil-write-nfc').classList.add('hidden');
      updateFilamentAutoCode(true);
    } else {
      const f = findFilamentById(filId);
      if (!f) return;
      state.filCodeManuallyEdited = true;
      $('fm-title').textContent = 'Modifica bobina';
      if ($('fil-purchase-date')) $('fil-purchase-date').value = f.purchaseDate || '';
      if ($('fil-supplier')) $('fil-supplier').value = f.supplier || '';
      if ($('fil-price-paid')) $('fil-price-paid').value = f.pricePaid ?? '';
      $('fm-code-badge').textContent = f.code;
      $('fil-code').value = f.code || '';
      $('fil-model').value = f.model || '';
      $('fil-type').value = f.type || '';
      $('fil-color-name').value = f.colorName || '';
      $('fil-color-hex').value = f.colorHex || '#1a1d22';
      const spM = getFilamentSpoolMetrics(f);
      $('fil-availability').value = normalizeFilamentAvailability(f.availability);
      syncFilamentGradeSelectorUI(f.reliabilityGrade || '');
      $('fil-initial-g').value = String(spM.initial);
      $('fil-remaining-g').value = String(spM.remaining);
      $('fil-tare-g').value = spM.tare !== null ? String(spM.tare) : '';
      $('fil-low-threshold-g').value = String(spM.threshold);
      $('fil-location').value = f.location || '';
      $('fil-price-kg').value = f.pricePerKg ?? '';
      if ($('fil-barcode')) $('fil-barcode').value = f.barcode || '';
      $('fil-purchase-url').value = f.purchaseUrl || '';
      $('fil-notes').value = f.notes || '';
      $('btn-fil-delete').classList.remove('hidden');
      $('btn-fil-print-qr').classList.remove('hidden');
      if ($('btn-fil-write-nfc')) $('btn-fil-write-nfc').classList.toggle('hidden', !('NDEFReader' in window));
      updateFilamentAutoCode(false);
    }
    resetSpoolmanSearchUI();
    initSpoolmanDbInModal(false);
    syncFilamentColorPresetHighlight();
    state.filBase = Object.assign(leggiCampi(CASELLE_BOBINA), { grade: state.editingFilGrade });
    segnaModulo('filament-modal');
    openModal('filament-modal');
    if ($('filament-form')) $('filament-form').scrollTop = 0;
    setTimeout(() => $('fil-model').focus(), 40);
  }

  // Campi della bobina e caselle da cui dipendono
  const CAMPI_BOBINA = {
    code: ['fil-code'], barcode: ['fil-barcode'], model: ['fil-model'], type: ['fil-type'],
    colorName: ['fil-color-name'], colorHex: ['fil-color-hex'], availability: ['fil-availability'],
    initialGrams: ['fil-initial-g'], remainingGrams: ['fil-remaining-g'], lowThresholdGrams: ['fil-low-threshold-g'],
    tareGrams: ['fil-tare-g'], location: ['fil-location'], pricePerKg: ['fil-price-kg', 'fil-price-paid', 'fil-initial-g'],
    purchaseUrl: ['fil-purchase-url'], notes: ['fil-notes'], purchaseDate: ['fil-purchase-date'],
    supplier: ['fil-supplier'], pricePaid: ['fil-price-paid']
  };
  const CASELLE_BOBINA = Array.from(new Set(Object.values(CAMPI_BOBINA).flat()));

  async function saveFilamentForm(e) {
    if (e) e.preventDefault();
    const model = $('fil-model').value.trim();
    const type = $('fil-type').value.trim();
    const colorName = $('fil-color-name').value.trim();
    const colorHex = $('fil-color-hex').value || '#1a1d22';
    const initialGrams = Math.max(50, parseFloat($('fil-initial-g').value) || 1000);
    const lowThresholdGrams = Math.max(0, parseFloat($('fil-low-threshold-g').value) || 0);
    const tareInput = $('fil-tare-g').value;
    const tareGrams = tareInput !== '' && !isNaN(parseFloat(tareInput)) ? Math.max(0, Math.round(parseFloat(tareInput))) : '';
    const remInput = $('fil-remaining-g').value;
    const remainingGrams = remInput !== '' && !isNaN(parseFloat(remInput)) ? Math.max(0, Math.round(parseFloat(remInput) * 10) / 10) : initialGrams;
    let availability = normalizeFilamentAvailability($('fil-availability').value);
    if (remainingGrams <= 0 && availability === 'Disponibile') availability = 'Esaurito';
    else if (remainingGrams > 0 && remainingGrams <= lowThresholdGrams && availability === 'Disponibile') availability = 'In esaurimento';
    const location = $('fil-location').value.trim();
    const pricePerKg = $('fil-price-kg').value !== '' ? parseFloat($('fil-price-kg').value) : '';
    const barcode = $('fil-barcode') ? $('fil-barcode').value.trim() : '';
    const purchaseUrl = sanitizeExternalUrl($('fil-purchase-url').value);
    const notes = $('fil-notes').value.trim();
    const purchaseDate = $('fil-purchase-date') ? $('fil-purchase-date').value : '';
    const supplier = $('fil-supplier') ? $('fil-supplier').value.trim() : '';
    const paidRaw = $('fil-price-paid') ? $('fil-price-paid').value : '';
    const pricePaid = paidRaw !== '' && !isNaN(parseFloat(paidRaw)) ? Math.max(0, Math.round(parseFloat(paidRaw) * 100) / 100) : '';
    const effPricePerKg = pricePaid !== '' && pricePaid > 0 ? Math.round((pricePaid / (initialGrams / 1000)) * 100) / 100 : pricePerKg;
    const qty = state.editingFilamentId ? 1 : Math.max(1, Math.min(20, parseInt($('fil-qty') ? $('fil-qty').value : '1', 10) || 1));
    let code = $('fil-code').value.trim().toUpperCase();

    if (!model || !type || !colorName) {
      showToast('Compila Modello / Marca, Tipo materiale e Colore.', 'error');
      return;
    }
    if (!code) code = generateFilamentCode(model, type, colorName, state.editingFilamentId);

    // v9.3.18: avviso se esiste già lo stesso filamento (la nuova bobina si aggiunge al suo gruppo)
    if (!state.editingFilamentId && !state.filAddingToGroup) {
      const key = filamentGroupKey({ model, type, colorName, colorHex });
      const same = getActiveFilaments().filter((x) => filamentGroupKey(x) === key);
      if (same.length) {
        const g = buildFilamentGroups(same)[0];
        const ok = await showConfirm({
          title: 'Filamento già presente',
          message: `Hai già ${g.active || g.count} ${(g.active || g.count) === 1 ? 'bobina' : 'bobine'} di ${g.model} ${g.type} ${g.colorName} (${formatFilamentGrams(g.remaining)} a scaffale).\n\n${qty > 1 ? 'Le nuove bobine verranno aggiunte' : 'La nuova bobina verrà aggiunta'} allo stesso filamento.`,
          okText: qty > 1 ? `Aggiungi ${qty} bobine` : 'Aggiungi bobina'
        });
        if (!ok) return;
      }
    }

    const now = new Date().toISOString();
    const op = state.settings.operatorName || 'Operatore';
    let savedId = state.editingFilamentId;

    if (savedId) {
      const idx = state.filaments.findIndex((f) => f.id === savedId);
      if (idx >= 0) {
        const attuale = state.filaments[idx];
        const scritti = {
          code, barcode, model, type, colorName, colorHex, availability, initialGrams, remainingGrams, lowThresholdGrams, tareGrams, location, pricePerKg: effPricePerKg, purchaseUrl, notes,
          purchaseDate, supplier, pricePaid
        };
        const base = state.filBase || {};
        const toccata = (c) => $(c) && $(c).value !== base[c];
        const nuovi = {};
        for (const [k, caselle] of Object.entries(CAMPI_BOBINA)) if (caselle.some(toccata)) nuovi[k] = scritti[k];
        if (state.editingFilGrade !== base.grade) nuovi.reliabilityGrade = normalizeReliabilityGrade(state.editingFilGrade);
        const grammi = nuovi.remainingGrams;
        delete nuovi.remainingGrams;
        const f = Object.assign({}, attuale, nuovi, { updatedAt: now, updatedBy: op, deleted: false });
        if (grammi !== undefined && grammi !== attuale.remainingGrams) contaGrammi(f, grammi, { w: 'Corretta nella scheda' });
        // Grammi cambiati a mano: la disponibilità li segue (una bobina finita e riempita non resta "Esaurito")
        if (['fil-remaining-g', 'fil-initial-g', 'fil-low-threshold-g'].some(toccata) && !toccata('fil-availability')) {
          const sp = getFilamentSpoolMetrics(f);
          if (['Disponibile', 'In esaurimento', 'Esaurito'].includes(normalizeFilamentAvailability(f.availability))) {
            f.availability = sp.remaining <= 0 ? 'Esaurito' : sp.remaining <= sp.threshold ? 'In esaurimento' : 'Disponibile';
          }
        }
        if (f.availability === 'Esaurito' && f.inUse && !(Number(f.remainingGrams) > 0)) f.inUse = false;
        state.filaments[idx] = f;
      }
    } else {
      const batchId = qty > 1 ? randomFileId('buy') : '';
      for (let n = 0; n < qty; n++) {
        const id = randomFileId('fil');
        if (n === 0) savedId = id;
        const spoolCode = n === 0 ? code : generateFilamentCode(model, type, colorName, null);
        state.filaments.push({
          id, code: spoolCode, barcode, model, type, colorName, colorHex, availability, reliabilityGrade: normalizeReliabilityGrade(state.editingFilGrade), initialGrams, remainingGrams, lowThresholdGrams, tareGrams, location, pricePerKg: effPricePerKg, purchaseUrl, notes,
          purchaseDate, supplier, pricePaid, purchaseBatchId: batchId,
          createdAt: now, updatedAt: now, updatedBy: op, deleted: false
        });
      }
      if (state.filSelectedGroup || isWideFilLayout()) state.filSelectedGroup = filamentGroupKey({ model, type, colorName, colorHex });
    }

    await ensureBrandModelMaterialInTaxonomy('', '', type || model);
    await saveFilamentsToStorage(true);
    closeModal('filament-modal');

    if (state.quickAddFilamentFromEditor && !$('editor-modal').classList.contains('hidden')) {
      refreshFilamentPickerOptions(savedId);
      applySelectedFilamentToEditor(savedId);
    }
    state.quickAddFilamentFromEditor = false;

    if (state.activeView === 'filaments') renderFilamentsView();
    else if (state.activeView === 'catalog') await renderCatalog();
    else if (state.activeView === 'queue') renderQueueView();
    state.filAddingToGroup = null;
    showToast(qty > 1
      ? `${qty} bobine ${model} ${type} — ${colorName} registrate.`
      : `Bobina ${code} (${model} ${type} — ${colorName}) salvata.`, 'success');
  }

  const salvaBobina = unaVolta(saveFilamentForm, 'filament-modal');

  async function deleteCurrentFilament() {
    if (!state.editingFilamentId) return;
    const f = findFilamentById(state.editingFilamentId);
    if (!f) return;
    const ok = await showConfirm({
      title: `Elimina Filamento ${f.code}`,
      message: `Rimuovere "${f.model} ${f.type || ''} — ${f.colorName}" (${f.location}) dalla libreria? Gli articoli già salvati manterranno i propri dati.`,
      okText: 'Elimina Filamento',
      danger: true
    });
    if (!ok) return;

    const idx = state.filaments.findIndex((x) => x.id === f.id);
    if (idx >= 0) {
      state.filaments[idx].deleted = true;
      state.filaments[idx].updatedAt = new Date().toISOString();
      state.filaments[idx].updatedBy = state.settings.operatorName || 'Operatore';
    }
    await saveFilamentsToStorage(true);
    closeModal('filament-modal');
    if (state.activeView === 'filaments') renderFilamentsView();
    else if (state.activeView === 'catalog') await renderCatalog();
    else if (state.activeView === 'queue') renderQueueView();
    showToast(`Filamento ${f.code} eliminato.`, 'info');
  }

  function isLikelyBarcode(raw) {
    const clean = String(raw || '').trim();
    return /^[0-9]{8,14}$/.test(clean);
  }

  function findFilamentByBarcode(codeRaw) {
    const clean = String(codeRaw || '').trim().toLowerCase();
    if (!clean) return null;
    const digitsOnly = clean.replace(/[^0-9]/g, '');
    const hasLongDigits = digitsOnly.length >= 8;
    return getActiveFilaments().find((f) => {
      const bc = String(f.barcode || '').trim().toLowerCase();
      if (bc && (bc === clean || (hasLongDigits && bc.replace(/[^0-9]/g, '') === digitsOnly))) return true;
      if (Array.isArray(f.aliases)) {
        for (let i = 0; i < f.aliases.length; i++) {
          const al = String(f.aliases[i] || '').trim().toLowerCase();
          if (al && (al === clean || (hasLongDigits && al.replace(/[^0-9]/g, '') === digitsOnly))) return true;
        }
      }
      return false;
    }) || null;
  }

  async function resolveBarcodeSmart(rawCode, { openModalIfNew = true } = {}) {
    const clean = String(rawCode || '').trim();
    if (!clean) return false;

    // 1) Instant offline auto-learning match in local Workshop Filaments
    const localHit = findFilamentByBarcode(clean);
    if (localHit) {
      switchView('filaments');
      openFilamentModal(localHit.id, false);
      showToast(`Bobina riconosciuta da barcode: ${localHit.code} (${localHit.model} ${localHit.type} · ${localHit.colorName}).`, 'success');
      return true;
    }

    // 2) Ensure SpoolmanDB is loaded, then query Bridge / OpenProductsFacts
    showToast(`Ricerca barcode ${clean} in corso...`, 'info');
    try {
      if (typeof SpoolmanDB !== 'undefined') await SpoolmanDB.ensureLoaded({ forceRefresh: false });
    } catch { /* ignore */ }

    let remoteInfo = null;
    try {
      if (typeof DriveSync !== 'undefined' && DriveSync.lookupBarcode) {
        remoteInfo = await DriveSync.lookupBarcode(state.settings, clean);
      }
    } catch {
      remoteInfo = null;
    }

    if (openModalIfNew) {
      switchView('filaments');
      openFilamentModal(null, false);
    }
    if ($('fil-barcode')) $('fil-barcode').value = clean;

    if (remoteInfo && remoteInfo.found && (remoteInfo.title || remoteInfo.brand)) {
      const queryText = [remoteInfo.brand, remoteInfo.title, remoteInfo.color, remoteInfo.weight].filter(Boolean).join(' ');
      const smart = typeof SpoolmanDB !== 'undefined' && SpoolmanDB.matchSmart
        ? SpoolmanDB.matchSmart({ text: queryText, brand: remoteInfo.brand || '', colorName: remoteInfo.color || '' }, { limit: 6 })
        : { best: null, confidence: 0, signals: {} };

      if (smart.best && smart.confidence >= 60) {
        applySpoolmanSelection(smart.best);
        if ($('fil-barcode')) $('fil-barcode').value = clean;
        showToast(`Barcode riconosciuto (${remoteInfo.source} + SpoolmanDB ${smart.confidence}%): ${smart.best.manufacturer} ${smart.best.material} — ${smart.best.colorName}.`, 'success');
      } else {
        if (smart.signals && smart.signals.brand) $('fil-model').value = smart.signals.brand;
        else if (remoteInfo.brand) $('fil-model').value = remoteInfo.brand;
        if (smart.signals && smart.signals.material) $('fil-type').value = smart.signals.material;
        if (smart.signals && smart.signals.colorName) $('fil-color-name').value = smart.signals.colorName;
        if ($('smdb-search-input')) {
          $('smdb-search-input').value = [remoteInfo.brand, smart.signals && smart.signals.material, smart.signals && smart.signals.colorName].filter(Boolean).join(' ') || remoteInfo.title.slice(0, 40);
          renderSpoolmanSearchResults();
        }
        updateFilamentAutoCode(false);
        showToast(`Prodotto trovato (${remoteInfo.source}): "${remoteInfo.title.slice(0, 55)}". Conferma il match in SpoolmanDB.`, 'info');
      }
      return true;
    }

    showToast(`Barcode ${clean} non trovato nei database esterni: seleziona il filamento da SpoolmanDB e salva per memorizzarlo automaticamente.`, 'info');
    if ($('smdb-search-input')) $('smdb-search-input').focus();
    return false;
  }

  window.PartVaultClientCardBridge = {
    getSettings: () => state.settings,
    getPart: (partId) => state.parts.find((p) => p.id === partId) || null,
    getPartMaterial: (part) => getPartMaterial(part)
  };

  window.PartVaultBarcodeLookup = resolveBarcodeSmart;

  window.PartVaultSpoolActions = {
    getFilaments: () => getActiveFilaments(),
    getSettings: () => state.settings,
    saveGeminiConfig: async (apiKey, model) => {
      state.settings.geminiApiKey = String(apiKey || '').trim();
      if (model) state.settings.geminiModel = (typeof DriveSync.normalizeGeminiModel === 'function' ? DriveSync.normalizeGeminiModel(model) : String(model));
      if ($('s-gemini-api-key')) $('s-gemini-api-key').value = state.settings.geminiApiKey;
      if ($('s-gemini-model')) $('s-gemini-model').value = state.settings.geminiModel;
      await saveSettings();
    },
    openFilament: (filId) => {
      if (!filId) return;
      switchView('filaments');
      openFilamentModal(filId, false);
    },
    openWeigh: (filId) => {
      if (!filId) return;
      switchView('filaments');
      openWeighSpoolModal({ mode: 'direct', filId });
    },
    openNewPrefilled: (data = {}) => {
      switchView('filaments');
      openFilamentModal(null, false);
      if (data.model !== undefined && data.model !== null) $('fil-model').value = String(data.model);
      if (data.type !== undefined && data.type !== null) $('fil-type').value = String(data.type);
      if (data.colorName !== undefined && data.colorName !== null) $('fil-color-name').value = String(data.colorName);
      if (data.colorHex) $('fil-color-hex').value = String(data.colorHex);
      if (data.initialGrams && Number(data.initialGrams) >= 50) {
        $('fil-initial-g').value = String(Math.round(Number(data.initialGrams)));
        $('fil-remaining-g').value = String(Math.round(Number(data.initialGrams)));
      }
      if (data.tareGrams !== undefined && data.tareGrams !== null && data.tareGrams !== '') {
        $('fil-tare-g').value = String(Math.round(Number(data.tareGrams)));
      }
      if (data.pricePerKg !== undefined && data.pricePerKg !== null && data.pricePerKg !== '') {
        $('fil-price-kg').value = String(data.pricePerKg);
      }
      if (data.barcode && $('fil-barcode')) $('fil-barcode').value = String(data.barcode);
      if (data.purchaseUrl && $('fil-purchase-url')) $('fil-purchase-url').value = String(data.purchaseUrl);
      if (data.notes) $('fil-notes').value = String(data.notes);
      if (data.location) $('fil-location').value = String(data.location);
      if (data.lowThresholdGrams !== undefined && data.lowThresholdGrams !== null && data.lowThresholdGrams !== '') $('fil-low-threshold-g').value = String(data.lowThresholdGrams);
      syncFilamentColorPresetHighlight();
      state.filCodeManuallyEdited = false;
      updateFilamentAutoCode(false);
      segnaModulo('filament-modal');
      showToast('Dati bobina precompilati dal Riconoscimento Intelligente.', 'success');
    },
    bindBarcodeToSpool: async (filId, rawCode) => {
      const clean = String(rawCode || '').trim();
      if (!filId || !clean) return false;
      const idx = state.filaments.findIndex((f) => f && f.id === filId && !f.deleted);
      if (idx < 0) return false;
      const cur = state.filaments[idx];
      const existingPrimary = String(cur.barcode || '').trim();
      const aliases = Array.isArray(cur.aliases) ? cur.aliases.map((x) => String(x || '').trim()).filter(Boolean) : [];
      const lowClean = clean.toLowerCase();
      let nextBarcode = existingPrimary;
      // Put primary barcode if empty (or if incoming is EAN/barcode and existing was NFC)
      if (!existingPrimary || (existingPrimary.toUpperCase().startsWith('NFC:') && !clean.toUpperCase().startsWith('NFC:'))) {
        if (existingPrimary && !aliases.some((a) => a.toLowerCase() === existingPrimary.toLowerCase())) {
          aliases.push(existingPrimary);
        }
        nextBarcode = clean;
      } else if (existingPrimary.toLowerCase() !== lowClean) {
        if (!aliases.some((a) => a.toLowerCase() === lowClean)) {
          aliases.push(clean);
        }
      }
      state.filaments[idx] = {
        ...cur,
        barcode: nextBarcode,
        aliases: aliases.slice(0, 12),
        updatedAt: new Date().toISOString()
      };
      await saveFilamentsToStorage(true);
      if (state.activeView === 'filaments') renderFilamentsView();
      pvNotify();
      return true;
    },
    setInUse: (filId) => setFilamentSpoolInUse(filId),
    quickRefillSpool: async (filId) => {
      if (!filId) return null;
      const idx = state.filaments.findIndex((f) => f && f.id === filId && !f.deleted);
      if (idx < 0) return null;
      const cur = state.filaments[idx];
      const fullG = Math.max(50, Number(cur.initialGrams) || 1000);
      state.filaments[idx] = { ...cur };
      contaGrammi(state.filaments[idx], fullG, { w: 'Bobina nuova' });
      state.filaments[idx].availability = 'Disponibile';
      await saveFilamentsToStorage(true);
      if (state.activeView === 'filaments') renderFilamentsView();
      pvNotify();
      return state.filaments[idx];
    }
  };

  function applySelectedFilamentToEditor(filId) {
    updateEditorFilamentBadge();
    const f = findFilamentById(filId);
    if (!f) return;

    const matPref = f.type || f.model;
    if (matPref && !materialCombo.getValue()) {
      materialCombo.setValue(matPref);
    }
    if (f.pricePerKg !== '' && f.pricePerKg !== null && !isNaN(Number(f.pricePerKg))) {
      $('f-filament-rate').value = String(f.pricePerKg);
      const w = parseFloat($('f-weight').value);
      if (!isNaN(w) && w > 0) {
        $('f-cost').value = ((w / 1000) * Number(f.pricePerKg)).toFixed(2);
      }
    }
    setEditorDirty(true);
    updateEditorEconomics();
  }

  function printFilamentQrLabels(filList) {
    if (!filList || filList.length === 0) {
      showToast('Nessun filamento da stampare.', 'info');
      return;
    }
    const company = state.settings.companyName || 'PartVault Studio';
    openLabelPrintModal('filament', filList.map((f) => mapFilamentToLabelItem(f, company)));
  }

  function exportFilamentsCsv() {
    const active = getActiveFilaments();
    if (active.length === 0) {
      showToast('Nessun filamento da esportare.', 'info');
      return;
    }
    const csvStr = DriveSync.buildFilamentsCsvString(active);
    const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `PartVault_Filamenti_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast('Libreria filamenti esportata in CSV.', 'success');
  }

  async function loadDemoFilaments() {
    const now = new Date().toISOString();
    const op = state.settings.operatorName || 'Operatore';
    const samples = [
      {
        model: 'Bambu Lab', type: 'PETG-CF', colorName: 'Nero Carbonio', colorHex: '#1a1d22',
        availability: 'Disponibile', reliabilityGrade: 'A', initialGrams: 1000, remainingGrams: 780, lowThresholdGrams: 150, tareGrams: 250, location: 'Drybox A1', pricePerKg: 34.9,
        purchaseUrl: 'https://eu.store.bambulab.com/products/petg-cf',
        notes: 'Ugello temprato 0.4 · 255°C / 70°C'
      },
      {
        model: 'Prusament', type: 'ASA', colorName: 'Grigio Antracite', colorHex: '#4b5563',
        availability: 'In esaurimento', reliabilityGrade: 'B', initialGrams: 1000, remainingGrams: 120, lowThresholdGrams: 150, tareGrams: 160, location: 'Scaffale B2', pricePerKg: 29.9,
        purchaseUrl: 'https://www.prusa3d.com/category/prusament-asa/',
        notes: 'Camera chiusa · 260°C / 100°C'
      },
      {
        model: 'eSUN', type: 'TPU 95A', colorName: 'Arancione', colorHex: '#ea580c',
        availability: 'Esaurito', reliabilityGrade: 'C', initialGrams: 1000, remainingGrams: 0, lowThresholdGrams: 150, tareGrams: 135, location: 'Drybox C1', pricePerKg: 31.5,
        purchaseUrl: 'https://www.esun3d.com/etpu-95a-product/',
        notes: 'Flessibile per paracolpi tecnici · 225°C'
      }
    ];
    for (const s of samples) {
      const code = generateFilamentCode(s.model, s.type, s.colorName);
      state.filaments.push(Object.assign({
        id: randomFileId('fil'), code, createdAt: now, updatedAt: now, updatedBy: op, deleted: false
      }, s));
      await ensureBrandModelMaterialInTaxonomy('', '', s.type);
    }
    await saveFilamentsToStorage(true);
    renderFilamentsView();
    showToast('3 filamenti di esempio aggiunti con codifica Modello-Tipo-Colore.', 'success');
  }



  // ---------- VIEW 2: ARCHIVIO DB — ELEMENTI UNIFICATI ----------
  function buildUnifiedBundles() {
    const fileMap = new Map(state.allFiles.map((f) => [f.id, f]));
    const activeReferencedIds = new Set();

    const bundles = state.parts.map((part) => {
      const photos = (part.photos || []).map((ref) => {
        activeReferencedIds.add(ref.id);
        const rec = fileMap.get(ref.id);
        return { ref, rec, kind: 'photo', size: (rec && rec.size) || ref.size || 0, synced: !!ref.driveFileId };
      });
      const files = (part.attachments || []).map((ref) => {
        activeReferencedIds.add(ref.id);
        const rec = fileMap.get(ref.id);
        return { ref, rec, kind: 'attachment', size: (rec && rec.size) || ref.size || 0, synced: !!ref.driveFileId };
      });
      const assets = (part.assets || []).map((ref) => {
        activeReferencedIds.add(ref.id);
        const rec = fileMap.get(ref.id);
        return { ref, rec, kind: 'asset', size: (rec && rec.size) || ref.size || 0, synced: !!ref.driveFileId };
      });

      const allItems = [...photos, ...files, ...assets];
      const totalSize = allItems.reduce((s, it) => s + it.size, 0);
      const syncedCount = allItems.filter((it) => it.synced).length;
      const allSynced = allItems.length === 0 || syncedCount === allItems.length;

      return { part, photos, files, assets, allItems, totalFilesCount: allItems.length, totalSize, syncedCount, allSynced };
    });

    const orphans = state.allFiles.filter((f) => !activeReferencedIds.has(f.id));
    return { bundles, orphans };
  }

  async function renderAssetsView() {
    updateResetFiltersVisibility();
    const gal = $('assets-gallery');
    if (gal && state.filesMetaDirty && gal.children.length === 0) {
      gal.innerHTML = Array.from({ length: 6 }, () => '<div class="pv-skeleton-card"><div class="pv-skeleton pv-sk-line w-60"></div><div class="pv-skeleton pv-sk-line w-40"></div><div class="pv-skeleton pv-sk-box"></div></div>').join('');
    }
    await ensureFilesMetaLoaded(true);
    const { bundles, orphans } = buildUnifiedBundles();

    let photoBytes = 0, fileBytes = 0, assetBytes = 0;
    let totalPhotos = 0, totalFiles = 0, totalAssets = 0, totalSyncedMedia = 0, totalMediaItems = 0;

    for (const b of bundles) {
      totalPhotos += b.photos.length;
      totalFiles += b.files.length;
      totalAssets += b.assets.length;
      totalSyncedMedia += b.syncedCount;
      totalMediaItems += b.totalFilesCount;
      for (const it of b.photos) photoBytes += it.size;
      for (const it of b.files) fileBytes += it.size;
      for (const it of b.assets) assetBytes += it.size;
    }

    const totalBytes = photoBytes + fileBytes + assetBytes;

    $('asset-stat-total').textContent = bundles.length;
    $('asset-stat-photos').textContent = totalPhotos;
    $('asset-stat-files').textContent = totalFiles;
    $('asset-stat-assets').textContent = totalAssets;
    $('asset-stat-size').textContent = formatBytes(totalBytes);
    $('orphan-count-btn').textContent = orphans.length;
    if ($('btn-clean-orphans')) $('btn-clean-orphans').disabled = orphans.length === 0;

    $('leg-photo-size').textContent = formatBytes(photoBytes);
    $('leg-file-size').textContent = formatBytes(fileBytes);
    $('leg-asset-size').textContent = formatBytes(assetBytes);
    $('leg-synced-ratio').textContent = `${totalSyncedMedia} / ${totalMediaItems}`;

    if (totalBytes > 0) {
      $('bar-seg-photo').style.width = ((photoBytes / totalBytes) * 100).toFixed(1) + '%';
      $('bar-seg-file').style.width = ((fileBytes / totalBytes) * 100).toFixed(1) + '%';
      $('bar-seg-asset').style.width = ((assetBytes / totalBytes) * 100).toFixed(1) + '%';
    } else {
      $('bar-seg-photo').style.width = '0%';
      $('bar-seg-file').style.width = '0%';
      $('bar-seg-asset').style.width = '0%';
    }

    const isBundlesMode = state.assetMode !== 'dbtable';
    $('assets-files-wrap').classList.toggle('hidden', !isBundlesMode);
    $('asset-files-controls').classList.toggle('hidden', !isBundlesMode);
    $('assets-dbtable-wrap').classList.toggle('hidden', isBundlesMode);

    if (isBundlesMode) await renderUnifiedBundlesList(bundles);
    else renderRawDbTable();
  }

  async function renderUnifiedBundlesList(bundles) {
    const q = state.search.trim().toLowerCase();
    const filtered = bundles.filter((b) => {
      if (state.assetTypeFilter === 'has-media' && b.totalFilesCount === 0) return false;
      if (state.assetTypeFilter === 'no-media' && b.totalFilesCount > 0) return false;
      if (state.assetTypeFilter === 'photo' && b.photos.length === 0) return false;
      if (state.assetTypeFilter === 'attachment' && b.files.length === 0) return false;
      if (state.assetTypeFilter === 'asset' && b.assets.length === 0) return false;
      if (!ATT.vaBene(b.part, state.assetBrandFilter)) return false;
      if (state.assetSyncFilter === 'synced' && !b.allSynced) return false;
      if (state.assetSyncFilter === 'local' && b.allSynced) return false;
      if (q) {
        const fileNames = b.allItems.map((it) => it.ref.name).join(' ');
        const hay = [b.part.id, b.part.name, b.part.brand, b.part.model, ATT.ricerca(b.part), getPartMaterial(b.part), fileNames].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => (Date.parse(b.part.updatedAt || 0) || 0) - (Date.parse(a.part.updatedAt || 0) || 0));

    const galEl = $('assets-gallery');
    const listWrap = $('assets-list-wrap');
    const tbody = $('assets-list-body');
    const emptyEl = $('assets-empty');

    if (filtered.length === 0) {
      galEl.innerHTML = '';
      tbody.innerHTML = '';
      galEl.classList.add('hidden');
      listWrap.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      return;
    }

    emptyEl.classList.add('hidden');

    if (state.assetView === 'gallery') {
      galEl.classList.remove('hidden');
      listWrap.classList.add('hidden');
      const bFrag = document.createDocumentFragment();

      for (const b of filtered) {
        const card = document.createElement('article');
        card.className = 'bundle-card';
        card.addEventListener('click', () => openBundleModal(b.part.id));

        const media = document.createElement('div');
        media.className = 'bundle-media';

        const coverRef = getCoverPhotoRef(b.part);
        if (coverRef) {
          const img = document.createElement('img');
          img.className = 'bundle-cover';
          img.alt = b.part.name;
          media.appendChild(img);
          getPhotoUrl(coverRef.id).then((url) => { if (url) img.src = url; });

          if (b.photos.length > 1) {
            const strip = document.createElement('div');
            strip.className = 'bundle-mini-strip';
            const others = b.photos.filter((ph) => ph.ref.id !== coverRef.id).slice(0, 3);
            for (const o of others) {
              const ti = document.createElement('img');
              ti.alt = '';
              strip.appendChild(ti);
              getPhotoUrl(o.ref.id).then((u) => { if (u) ti.src = u; });
            }
            if (b.photos.length > 4) {
              const more = document.createElement('span');
              more.className = 'bundle-mini-more';
              more.textContent = `+${b.photos.length - 4}`;
              strip.appendChild(more);
            }
            media.appendChild(strip);
          }
        } else {
          const ph = document.createElement('div');
          ph.className = 'card-placeholder';
          ph.innerHTML = '<svg class="ico" style="width:30px; height:30px;" viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/></svg><span>Nessuna foto</span>';
          media.appendChild(ph);
        }

        const topOverlay = document.createElement('div');
        topOverlay.className = 'card-overlay-top';

        const idPill = document.createElement('span');
        idPill.className = 'id-pill';
        idPill.textContent = b.part.id;
        idPill.addEventListener('click', async (e) => {
          e.stopPropagation();
          await navigator.clipboard.writeText(b.part.id);
          showToast(`Codice ${b.part.id} copiato!`, 'success');
        });
        topOverlay.appendChild(idPill);

        const syncTag = document.createElement('span');
        if (b.totalFilesCount === 0) { syncTag.className = 'micro-tag att'; syncTag.textContent = 'Solo Scheda'; }
        else if (b.allSynced) { syncTag.className = 'micro-tag sync-ok'; syncTag.textContent = 'Drive OK'; }
        else { syncTag.className = 'micro-tag sync-local'; syncTag.textContent = `${b.totalFilesCount - b.syncedCount} locali`; }
        topOverlay.appendChild(syncTag);
        media.appendChild(topOverlay);

        const body = document.createElement('div');
        body.className = 'bundle-body';

        const head = document.createElement('div');
        head.className = 'bundle-head';
        const sub = document.createElement('div');
        sub.className = 'bundle-sub';
        sub.textContent = b.part.model ? `${b.part.brand} · ${b.part.model}` : b.part.brand;
        const title = document.createElement('h3');
        title.className = 'bundle-title';
        title.textContent = b.part.name;
        head.append(sub, title);

        const counters = document.createElement('div');
        counters.className = 'bundle-counters';
        counters.innerHTML = `
          <div class="b-cnt foto ${b.photos.length > 0 ? 'has-items' : ''}"><span class="b-cnt-lbl">Foto</span><span class="b-cnt-val">${b.photos.length}</span></div>
          <div class="b-cnt file ${b.files.length > 0 ? 'has-items' : ''}"><span class="b-cnt-lbl">File 3D</span><span class="b-cnt-val">${b.files.length}</span></div>
          <div class="b-cnt asset ${b.assets.length > 0 ? 'has-items' : ''}"><span class="b-cnt-lbl">Doc/Extra</span><span class="b-cnt-val">${b.assets.length}</span></div>
        `;

        const foot = document.createElement('div');
        foot.className = 'bundle-footer';
        const sizeSpan = document.createElement('span');
        sizeSpan.style.fontFamily = 'var(--mono)';
        sizeSpan.textContent = b.totalFilesCount > 0 ? `${b.totalFilesCount} file · ${formatBytes(b.totalSize)}` : '0 allegati';

        const btns = document.createElement('div');
        btns.style.display = 'flex';
        btns.style.gap = '5px';

        const btnEdit = document.createElement('button');
        btnEdit.type = 'button';
        btnEdit.className = 'btn btn-xs';
        btnEdit.textContent = 'Scheda';
        btnEdit.addEventListener('click', (e) => { e.stopPropagation(); openEditor(b.part.id); });

        const btnInspect = document.createElement('button');
        btnInspect.type = 'button';
        btnInspect.className = 'btn btn-xs btn-primary';
        btnInspect.textContent = 'Ispeziona';
        btnInspect.addEventListener('click', (e) => { e.stopPropagation(); openBundleModal(b.part.id); });

        btns.append(btnEdit, btnInspect);
        foot.append(sizeSpan, btns);
        body.append(head, counters, foot);
        card.append(media, body);
        bFrag.appendChild(card);
      }
      galEl.replaceChildren(bFrag);
    } else {
      galEl.classList.add('hidden');
      listWrap.classList.remove('hidden');
      const blFrag = document.createDocumentFragment();

      for (const b of filtered) {
        const tr = document.createElement('tr');
        tr.className = 'clickable';
        tr.addEventListener('click', () => openBundleModal(b.part.id));

        const tdPrev = document.createElement('td');
        const coverRef = getCoverPhotoRef(b.part);
        if (coverRef) {
          const img = document.createElement('img');
          img.className = 'table-thumb';
          img.alt = '';
          tdPrev.appendChild(img);
          getPhotoUrl(coverRef.id).then((url) => { if (url) img.src = url; });
        } else tdPrev.textContent = '—';

        const tdCode = document.createElement('td');
        const spCode = document.createElement('span');
        spCode.className = 'id-chip';
        spCode.textContent = b.part.id;
        tdCode.appendChild(spCode);

        const tdName = document.createElement('td');
        tdName.style.fontWeight = '700';
        tdName.textContent = b.part.name;

        const tdBrand = document.createElement('td');
        tdBrand.textContent = b.part.model ? `${b.part.brand} — ${b.part.model}` : b.part.brand;

        const tdCont = document.createElement('td');
        tdCont.innerHTML = `<span class="micro-tag cad">${b.photos.length} Foto</span> <span class="micro-tag m3f">${b.files.length} File</span> <span class="micro-tag mat">${b.assets.length} Doc</span>`;

        const tdSize = document.createElement('td');
        tdSize.textContent = formatBytes(b.totalSize);

        const tdSync = document.createElement('td');
        const st = document.createElement('span');
        if (b.totalFilesCount === 0) { st.className = 'micro-tag att'; st.textContent = 'Solo Scheda'; }
        else if (b.allSynced) { st.className = 'micro-tag sync-ok'; st.textContent = 'Su Drive'; }
        else { st.className = 'micro-tag sync-local'; st.textContent = `${b.syncedCount}/${b.totalFilesCount} Drive`; }
        tdSync.appendChild(st);

        const tdAct = document.createElement('td');
        const rowBtns = document.createElement('div');
        rowBtns.style.display = 'flex';
        rowBtns.style.gap = '5px';

        const bEd = document.createElement('button');
        bEd.type = 'button';
        bEd.className = 'btn btn-xs';
        bEd.textContent = 'Scheda';
        bEd.addEventListener('click', (e) => { e.stopPropagation(); openEditor(b.part.id); });

        const bExp = document.createElement('button');
        bExp.type = 'button';
        bExp.className = 'btn btn-xs btn-primary';
        bExp.textContent = 'Ispeziona';
        bExp.addEventListener('click', (e) => { e.stopPropagation(); openBundleModal(b.part.id); });

        rowBtns.append(bEd, bExp);
        tdAct.appendChild(rowBtns);

        tr.append(tdPrev, tdCode, tdName, tdBrand, tdCont, tdSize, tdSync, tdAct);
        blFrag.appendChild(tr);
      }
      tbody.replaceChildren(blFrag);
    }
  }

  function switchBundleModalTab(tabName) {
    $('bundle-modal-tabs').querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bmtab === tabName);
    });
    ['photo', 'attachment', 'asset'].forEach((t) => {
      $('bm-panel-' + t).classList.toggle('hidden', t !== tabName);
    });
  }

  async function openBundleModal(partId, initialTab = null) {
    const { bundles } = buildUnifiedBundles();
    const bundle = bundles.find((b) => b.part.id === partId);
    if (!bundle) return;

    state.currentBundlePartId = partId;
    const p = bundle.part;

    $('bm-title').textContent = p.name;
    $('bm-id').textContent = `${p.id} · ${p.revision || 'Rev. A'}`;
    $('bm-brand-model').textContent = p.model ? `${p.brand} · ${p.model}` : p.brand;
    const pSegsHdr = DriveSync.getProjectPathSegments(p);
    $('bm-summary').textContent = `Drive: ${pSegsHdr.displayPath} · ${bundle.totalFilesCount} file · ${formatBytes(bundle.totalSize)} · ${bundle.allSynced ? 'Sincronizzato' : 'In attesa di sync'}`;

    $('bm-cnt-photo').textContent = bundle.photos.length;
    $('bm-cnt-file').textContent = bundle.files.length;
    $('bm-cnt-asset').textContent = bundle.assets.length;

    const pGrid = $('bm-photos-grid');
    pGrid.innerHTML = '';
    $('bm-photos-empty').classList.toggle('hidden', bundle.photos.length > 0);
    for (const item of bundle.photos) {
      const card = document.createElement('div');
      card.className = 'bundle-photo-card';
      const img = document.createElement('img');
      img.alt = item.ref.name;
      card.appendChild(img);
      getPhotoUrl(item.ref.id).then((url) => {
        if (url) {
          img.src = url;
          img.addEventListener('click', () => openLightbox(url));
        }
      });

      const meta = document.createElement('div');
      meta.className = 'bundle-photo-meta';
      const nm = document.createElement('div');
      nm.className = 'bundle-photo-name';
      nm.title = item.ref.name;
      nm.textContent = item.ref.name;

      const rowBtns = document.createElement('div');
      rowBtns.style.display = 'flex';
      rowBtns.style.gap = '4px';

      const bDl = document.createElement('button');
      bDl.type = 'button';
      bDl.className = 'btn btn-xs';
      bDl.style.flex = '1';
      bDl.textContent = 'Scarica';
      bDl.addEventListener('click', async () => {
        const rec = (item.rec && item.rec.blob) ? item.rec : await PartDB.getFile(item.ref.id);
        downloadAssetFile(rec || { name: item.ref.name, blob: null });
      });

      const bDel = document.createElement('button');
      bDel.type = 'button';
      bDel.className = 'btn btn-xs btn-danger';
      bDel.textContent = '×';
      bDel.title = 'Elimina foto (anche da Drive)';
      bDel.addEventListener('click', () => deleteSingleItemFromBundle(p.id, item));

      rowBtns.append(bDl, bDel);
      meta.append(nm, rowBtns);
      card.appendChild(meta);
      pGrid.appendChild(card);
    }

    const renderBundleRows = (list, listEl, emptyEl) => {
      listEl.innerHTML = '';
      emptyEl.classList.toggle('hidden', list.length > 0);
      for (const item of list) {
        const row = document.createElement('div');
        row.className = 'attach-item';
        const info = document.createElement('div');
        info.className = 'attach-info';
        const nm = document.createElement('span');
        nm.className = 'attach-name';
        nm.title = item.ref.name;
        nm.textContent = item.ref.name;
        const sub = document.createElement('span');
        sub.className = 'attach-meta';
        const curSegs = DriveSync.getProjectPathSegments(p);
        const pathTxt = item.ref.driveProjectFolder
          ? `/${DriveSync.SUB_PROGETTI}/${item.ref.driveBrandFolder || curSegs.brandFolder}/${item.ref.driveModelFolder || curSegs.modelFolder}/${item.ref.driveProjectFolder}/`
          : curSegs.displayPath;
        sub.textContent = `${formatBytes(item.size)} · ${pathTxt}${item.ref.revision ? ' · ' + item.ref.revision + (item.ref.archived ? ' (Archiviato)' : ' (Attivo)') : ''} · ${item.synced ? 'Su Drive' : 'Locale'}`;
        info.append(nm, sub);

        const btns = document.createElement('div');
        btns.style.display = 'flex';
        btns.style.gap = '5px';

        if (is3DPreviewable(item.ref.name)) {
          const b3d = document.createElement('button');
          b3d.type = 'button';
          b3d.className = 'btn btn-xs btn-copper';
          b3d.textContent = '3D';
          b3d.addEventListener('click', () => open3DViewerForFileId(item.ref.id, item.ref.name, p.id));
          btns.appendChild(b3d);
        } else if (isF3DFile(item.ref.name)) {
          const bF3 = document.createElement('button');
          bF3.type = 'button';
          bF3.className = 'btn btn-xs';
          bF3.textContent = 'Anteprima F3D';
          bF3.addEventListener('click', () => openF3DPreviewForFileId(item.ref.id, item.ref.name));
          btns.appendChild(bF3);
        }

        const bDl = document.createElement('button');
        bDl.type = 'button';
        bDl.className = 'btn btn-xs';
        bDl.textContent = 'Scarica';
        bDl.addEventListener('click', async () => {
          const rec = (item.rec && item.rec.blob) ? item.rec : await PartDB.getFile(item.ref.id);
          downloadAssetFile(rec || { name: item.ref.name, blob: null });
        });

        const bDel = document.createElement('button');
        bDel.type = 'button';
        bDel.className = 'btn btn-xs btn-danger';
        bDel.textContent = 'Elimina';
        bDel.addEventListener('click', () => deleteSingleItemFromBundle(p.id, item));

        btns.append(bDl, bDel);
        row.append(info, btns);
        listEl.appendChild(row);
      }
    };

    renderBundleRows(bundle.files, $('bm-files-list'), $('bm-files-empty'));
    renderBundleRows(bundle.assets, $('bm-assets-list'), $('bm-assets-empty'));

    const autoTab = initialTab || (bundle.photos.length > 0 ? 'photo' : bundle.files.length > 0 ? 'attachment' : bundle.assets.length > 0 ? 'asset' : 'photo');
    switchBundleModalTab(autoTab);
    $('bm-btn-download-all').classList.toggle('hidden', bundle.totalFilesCount === 0);
    openModal('bundle-modal');
  }

  async function deleteSingleItemFromBundle(partId, item) {
    const ok = await showConfirm({
      title: 'Elimina File da Locale e Drive',
      message: `Rimuovere "${item.ref.name}" dalla scheda ${partId}? Al prossimo Auto-Sync sarà spostato nel Cestino di Google Drive.`,
      okText: 'Elimina',
      danger: true
    });
    if (!ok) return;

    await PartDB.deleteFile(item.ref.id);
    if (state.photoUrlCache.has(item.ref.id)) {
      URL.revokeObjectURL(state.photoUrlCache.get(item.ref.id));
      state.photoUrlCache.delete(item.ref.id);
    }

    const parentPart = await PartDB.getPart(partId);
    const pSegsDel = parentPart ? DriveSync.getProjectPathSegments(parentPart) : { brandFolder: '', modelFolder: '', projectFolder: '' };
    await queueDriveFileDeletions([{
      itemId: item.ref.id,
      driveFileId: item.ref.driveFileId || '',
      brandFolder: item.ref.driveBrandFolder || pSegsDel.brandFolder,
      modelFolder: item.ref.driveModelFolder || pSegsDel.modelFolder,
      projectFolder: item.ref.driveProjectFolder || pSegsDel.projectFolder,
      kind: item.kind,
      subfolder: DriveSync.getSubfolderForKind(item.kind),
      name: item.ref.name,
      partId
    }]);

    const part = await PartDB.getPart(partId);
    if (part) {
      part.photos = (part.photos || []).filter((ph) => ph.id !== item.ref.id);
      if (part.photos.length > 0 && !part.photos.some((ph) => ph.isCover)) part.photos[0].isCover = true;
      part.attachments = (part.attachments || []).filter((att) => att.id !== item.ref.id);
      part.assets = (part.assets || []).filter((as) => as.id !== item.ref.id);
      part.tombstones = SyncMerge.addTombstones(part, [item.ref.id], item.kind);
      part.updatedAt = new Date().toISOString();
      part.updatedBy = state.settings.operatorName;
      await PartDB.savePart(part);
    }

    await markPendingSync();
    await reloadData();
    await openBundleModal(partId, item.kind);
    showToast('File rimosso e accodato per eliminazione su Drive.', 'info');
  }

  async function downloadAllBundleFiles() {
    if (!state.currentBundlePartId) return;
    const { bundles } = buildUnifiedBundles();
    const bundle = bundles.find((b) => b.part.id === state.currentBundlePartId);
    if (!bundle || bundle.allItems.length === 0) return;

    let count = 0;
    for (const item of bundle.allItems) {
      const rec = (item.rec && item.rec.blob) ? item.rec : await PartDB.getFile(item.ref.id);
      if (rec && rec.blob) {
        downloadAssetFile(rec);
        count++;
        await new Promise((r) => setTimeout(r, 180));
      }
    }
    if (count > 0) showToast(`Download avviato per ${count} file di ${bundle.part.id}.`, 'success');
    else showToast('Nessun file disponibile in locale: esegui Sync Drive.', 'error');
  }

  function renderRawDbTable() {
    const q = state.search.trim().toLowerCase();
    const tbody = $('assets-dbtable-body');
    tbody.innerHTML = '';

    const list = state.parts.filter((p) => {
      if (!q) return true;
      const hay = [p.id, p.revision, p.name, p.brand, p.model, ATT.ricerca(p), getPartMaterial(p), p.printTime, p.status, p.dimensions, p.stockLocation, p.notes].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });

    if (list.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 11;
      td.style.textAlign = 'center';
      td.style.padding = '36px';
      td.style.color = 'var(--text-muted)';
      td.textContent = 'Nessun record nel database.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const p of list) {
      const tr = document.createElement('tr');
      const totCost = getPartTotalProductionCost(p);
      const margin = (p.price !== '' && p.price !== null && totCost !== null)
        ? formatMoney(Number(p.price) - totCost)
        : '—';
      const mediaSummary = `${(p.photos || []).length} / ${(p.attachments || []).length} / ${(p.assets || []).length}`;
      const pt = p.printTime || formatPrintTime(p.printTimeMinutes) || '';
      const matPt = [getPartMaterial(p), pt].filter(Boolean).join(' · ') || '—';
      const stockTxt = hasStockTracking(p) ? `${p.stock ?? 0} pz` : '—';

      const cells = [
        `${p.id} · ${p.revision || 'Rev. A'}`,
        p.name,
        p.model ? `${p.brand} — ${p.model}` : (p.brand || '—'),
        matPt,
        stockTxt,
        p.status,
        totCost !== null ? formatMoney(totCost) : '—',
        formatMoney(p.price),
        margin,
        mediaSummary
      ];

      cells.forEach((val, idx) => {
        const td = document.createElement('td');
        if (idx === 0) {
          const sp = document.createElement('span');
          sp.className = 'id-chip';
          sp.textContent = val;
          td.appendChild(sp);
        } else if (idx === 5) {
          const sp = document.createElement('span');
          sp.className = statusBadgeClass(val);
          sp.textContent = displayProjectStatus(val);
          td.appendChild(sp);
        } else {
          if (idx === 1) td.style.fontWeight = '700';
          td.textContent = val;
        }
        tr.appendChild(td);
      });

      const tdAct = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-xs btn-primary';
      btn.textContent = 'Apri';
      btn.addEventListener('click', () => openEditor(p.id));
      tdAct.appendChild(btn);
      tr.appendChild(tdAct);

      tbody.appendChild(tr);
    }
  }

  function downloadAssetFile(fileRec) {
    if (!fileRec || !fileRec.blob) {
      showToast('Contenuto file non presente in locale.', 'error');
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(fileRec.blob);
    a.download = fileRec.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function cleanOrphanFiles() {
    await ensureFilesMetaLoaded(true);
    const { orphans } = buildUnifiedBundles();
    if (orphans.length === 0) {
      showToast('Database pulito: nessun file orfano rilevato.', 'success');
      return;
    }
    const totalSize = orphans.reduce((s, f) => s + (f.size || 0), 0);
    const ok = await showConfirm({
      title: 'Pulisci File Orfani',
      message: `Trovati ${orphans.length} file orfani (${formatBytes(totalSize)}) non collegati ad alcuna scheda attiva. Rimuoverli?`,
      okText: 'Pulisci Ora',
      danger: true
    });
    if (!ok) return;

    await PartDB.deleteFilesBatch(orphans.map((f) => f.id));
    for (const f of orphans) {
      if (state.photoUrlCache.has(f.id)) {
        URL.revokeObjectURL(state.photoUrlCache.get(f.id));
        state.photoUrlCache.delete(f.id);
      }
    }
    await reloadData();
    showToast(`Rimossi ${orphans.length} file orfani (${formatBytes(totalSize)} liberati).`, 'success');
  }

  function exportPartsCsv() {
    if (state.parts.length === 0) {
      showToast('Nessuna scheda da esportare.', 'info');
      return;
    }
    const csvStr = DriveSync.buildCatalogCsvString(state.parts);
    const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `PartVault_Database_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast('Database esportato in CSV.', 'success');
  }

  // ---------- Part Editor (v3.0: .3mf Auto-Import, Real Cost, Revisions, Stock, 3D) ----------
  function setEditorStatus(val) {
    const valid = ['Definitivo', 'Adattabile', 'Da sistemare'].includes(val) ? val : 'Definitivo';
    $('f-status').value = valid;
    $('status-selector').querySelectorAll('.status-opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.val === valid);
    });
  }

  function switchMediaDockTab(tabName) {
    $('media-dock-tabs').querySelectorAll('.media-tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mtab === tabName);
    });
    ['photo', 'attachment', 'asset'].forEach((t) => {
      $('mpanel-' + t).classList.toggle('hidden', t !== tabName);
    });
  }

  function updateNotesTabDots() {
    if ($('tab-btn-internal')) $('tab-btn-internal').classList.toggle('has-content', !!$('f-notes').value.trim());
    if ($('tab-btn-client')) $('tab-btn-client').classList.toggle('has-content', !!$('f-client-notes').value.trim());
    if ($('tab-btn-revisions')) $('tab-btn-revisions').classList.toggle('has-content', state.editorRevisionHistory.length > 0);
  }

  function switchNotesTab(tabName) {
    if ($('acc-internal')) $('acc-internal').open = tabName === 'internal' || !!$('f-notes').value.trim();
    if ($('acc-client')) $('acc-client').open = tabName === 'client' || !!$('f-client-notes').value.trim();
    if ($('acc-revisions')) $('acc-revisions').open = tabName === 'revisions';
  }

  function captureCurrentEditorSnapshot() {
    const mins = parseEditorPrintMinutes();
    const tot = getEditorTotalProductionCost();
    const curRev = state.editorRevision || 'Rev. A';
    const filesForRev = state.editorAttachments
      .filter((a) => !a.archived && (a.revision || curRev) === curRev)
      .map((a) => a.name);
    return {
      weight: $('f-weight').value !== '' ? parseFloat($('f-weight').value) : '',
      printTimeMinutes: mins,
      printTime: formatPrintTime(mins),
      material: materialCombo ? materialCombo.getValue() : '',
      totalCost: tot,
      price: $('f-price').value !== '' ? parseFloat($('f-price').value) : '',
      files: filesForRev
    };
  }

  function buildRevisionCompareEntries() {
    const map = new Map();
    for (const h of state.editorRevisionHistory) {
      map.set(h.rev, {
        rev: h.rev,
        note: h.note || '',
        date: h.date || '',
        snapshot: h.snapshot || null
      });
    }
    const curRev = state.editorRevision || 'Rev. A';
    const existingCur = map.get(curRev);
    map.set(curRev, {
      rev: curRev,
      note: existingCur ? existingCur.note : 'Versione attuale',
      date: existingCur ? existingCur.date : new Date().toISOString(),
      snapshot: captureCurrentEditorSnapshot()
    });
    return Array.from(map.values());
  }

  function renderRevisionComparison() {
    const box = $('rev-compare-box');
    const selA = $('rev-cmp-a');
    const selB = $('rev-cmp-b');
    const resEl = $('rev-cmp-result');
    if (!box || !selA || !selB || !resEl) return;

    const entries = buildRevisionCompareEntries();
    if (entries.length < 2) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');

    const prevA = selA.value;
    const prevB = selB.value;
    selA.innerHTML = '';
    selB.innerHTML = '';
    for (const en of entries) {
      const oA = document.createElement('option');
      oA.value = en.rev; oA.textContent = en.rev;
      selA.appendChild(oA);
      const oB = document.createElement('option');
      oB.value = en.rev; oB.textContent = en.rev;
      selB.appendChild(oB);
    }

    selA.value = entries.some((e) => e.rev === prevA) ? prevA : entries[entries.length - 2].rev;
    selB.value = entries.some((e) => e.rev === prevB) ? prevB : entries[entries.length - 1].rev;

    const itemA = entries.find((e) => e.rev === selA.value) || entries[0];
    const itemB = entries.find((e) => e.rev === selB.value) || entries[entries.length - 1];
    const sA = itemA.snapshot || {};
    const sB = itemB.snapshot || {};

    const filesForA = (sA.files && sA.files.length > 0)
      ? sA.files.join(', ')
      : state.editorAttachments.filter((f) => (f.revision || 'Rev. A') === itemA.rev).map((f) => f.name).join(', ') || '—';
    const filesForB = (sB.files && sB.files.length > 0)
      ? sB.files.join(', ')
      : state.editorAttachments.filter((f) => (f.revision || 'Rev. A') === itemB.rev).map((f) => f.name).join(', ') || '—';

    const rows = [
      ['Materiale', sA.material || '—', sB.material || '—'],
      ['Peso (g)', sA.weight !== '' && sA.weight !== undefined ? `${sA.weight} g` : '—', sB.weight !== '' && sB.weight !== undefined ? `${sB.weight} g` : '—'],
      ['Tempo Stampa', sA.printTime || '—', sB.printTime || '—'],
      ['Costo Prod.', sA.totalCost !== null && sA.totalCost !== undefined ? formatMoney(sA.totalCost) : '—', sB.totalCost !== null && sB.totalCost !== undefined ? formatMoney(sB.totalCost) : '—'],
      ['Prezzo', sA.price !== '' && sA.price !== undefined ? formatMoney(sA.price) : '—', sB.price !== '' && sB.price !== undefined ? formatMoney(sB.price) : '—'],
      ['File 3D', filesForA, filesForB],
      ['Nota Rev.', itemA.note || '—', itemB.note || '—']
    ];

    const tbl = document.createElement('table');
    tbl.className = 'rev-diff-table';
    const thead = document.createElement('thead');
    const hTr = document.createElement('tr');
    for (const hTxt of ['Campo', itemA.rev, itemB.rev]) {
      const th = document.createElement('th');
      th.textContent = hTxt;
      hTr.appendChild(th);
    }
    thead.appendChild(hTr);
    const tbody = document.createElement('tbody');
    for (const [lbl, vA, vB] of rows) {
      const tr = document.createElement('tr');
      const changed = vA !== vB;
      const td1 = document.createElement('td');
      td1.style.color = 'var(--text-muted)';
      td1.style.fontWeight = '700';
      td1.textContent = lbl;
      const td2 = document.createElement('td');
      td2.textContent = vA;
      const td3 = document.createElement('td');
      td3.textContent = vB;
      if (changed) td3.className = 'rev-diff-changed';
      tr.append(td1, td2, td3);
      tbody.appendChild(tr);
    }
    tbl.append(thead, tbody);
    resEl.innerHTML = '';
    resEl.appendChild(tbl);
  }

  function renderEditorRevisionHistory() {
    $('f-rev-current').value = state.editorRevision;
    $('editor-header-rev').textContent = state.editorRevision;
    $('rev-tab-badge').textContent = state.editorRevision;

    const listEl = $('editor-rev-list');
    listEl.innerHTML = '';
    if (state.editorRevisionHistory.length === 0) {
      const empty = document.createElement('div');
      empty.style.fontSize = '11px';
      empty.style.color = 'var(--text-muted)';
      empty.style.padding = '4px 2px';
      empty.textContent = 'Nessuna modifica registrata. Scrivi una nota e clicca "+ Nuova Rev." per archiviare i vecchi file .3mf e tracciare la nuova revisione.';
      listEl.appendChild(empty);
    } else {
      for (const entry of state.editorRevisionHistory.slice().reverse()) {
        const row = document.createElement('div');
        row.className = 'rev-row';
        const badge = document.createElement('span');
        badge.className = 'rev-pill';
        badge.textContent = entry.rev;
        const note = document.createElement('span');
        note.textContent = entry.note || 'Aggiornamento revisione';
        const meta = document.createElement('span');
        meta.className = 'rev-row-meta';
        const dt = entry.date ? new Date(entry.date).toLocaleDateString('it-IT') : '';
        meta.textContent = [dt, entry.by, entry.device].filter(Boolean).join(' · ');
        if (entry.relabeledFrom) {
          row.classList.add('rev-row-relabeled');
          badge.title = `Rinumerata da ${entry.relabeledFrom} per conflitto tra dispositivi`;
        }
        row.append(badge, note, meta);
        listEl.appendChild(row);
      }
    }
    renderRevisionComparison();
    updateNotesTabDots();
  }

  function bumpEditorRevision() {
    const note = $('f-rev-note-input').value.trim();
    const prevRev = state.editorRevision || 'Rev. A';
    const prevSnap = captureCurrentEditorSnapshot();
    const now = new Date().toISOString();
    const op = state.settings.operatorName || 'Operatore';

    const device = getDeviceLabel();

    let prevEntry = (state.editorRevisionId && state.editorRevisionHistory.find((h) => h.id === state.editorRevisionId))
      || state.editorRevisionHistory.find((h) => h.rev === prevRev);
    if (!prevEntry) {
      prevEntry = {
        id: newRevisionId(),
        kind: 'base',
        rev: prevRev,
        note: 'Versione precedente',
        date: now,
        by: op,
        device,
        snapshot: prevSnap
      };
      state.editorRevisionHistory.push(prevEntry);
    } else if (!prevEntry.snapshot) {
      prevEntry.snapshot = prevSnap;
    }

    let archivedCount = 0;
    for (const att of state.editorAttachments) {
      if (!att.revision) att.revision = prevRev;
      if (!att.revisionId && att.revision === prevRev) att.revisionId = prevEntry.id;
      if (!att.archived) {
        att.archived = true;
        archivedCount++;
      }
    }

    const nextRev = nextRevisionLabel(prevRev);
    const nextId = newRevisionId();
    state.editorRevision = nextRev;
    state.editorRevisionId = nextId;
    state.editorRevisionHistory.push({
      id: nextId,
      kind: 'bump',
      rev: nextRev,
      note: note || 'Aggiornamento progetto',
      date: now,
      by: op,
      device,
      snapshot: captureCurrentEditorSnapshot()
    });
    $('f-rev-note-input').value = '';
    setEditorDirty(true);
    renderEditorRevisionHistory();
    renderEditorFileList('attachment', state.editorAttachments, $('editor-attach-list'));
    showToast(
      archivedCount > 0
        ? `Avanzato a ${nextRev} (${archivedCount} file 3D precedenti archiviati). Carica il nuovo file per ${nextRev}.`
        : `Avanzato a ${nextRev}. Ricorda di salvare la scheda.`,
      'success'
    );
  }

  function updateCodeBreakdownAndAutoId(forceRegen = false) {
    const brand = brandCombo ? brandCombo.getValue() : '';
    const model = modelCombo ? modelCombo.getValue() : '';
    const bCode = brand ? previewBrandCode(brand) : 'GEN';
    const mCode = previewModelCode(brand, model);

    if (!state.editingPartId || forceRegen) {
      $('f-id').value = generateReadablePartId(brand, model);
      $('btn-regen-id').classList.add('hidden');
    } else {
      const currentPrefix = $('f-id').value.split('-').slice(0, 2).join('-').toUpperCase();
      const targetPrefix = `${bCode}-${mCode}`;
      $('btn-regen-id').classList.toggle('hidden', currentPrefix === targetPrefix);
    }

    $('editor-header-code').textContent = $('f-id').value;
    const brandLabel = brand ? `${brand} [${bCode}]` : 'Marca [GEN]';
    const modelLabel = model ? `${model} [${mCode}]` : 'Universale [UNI]';
    $('code-breakdown-hint').textContent = `${brandLabel} · ${modelLabel}`;
    updateEditorDrivePaths();

    recomputeEditorFilenames();
  }

  function getCurrentEditorDriveSegments() {
    return DriveSync.getProjectPathSegments({
      id: $('f-id') ? $('f-id').value.trim() : '',
      name: $('f-name') ? $('f-name').value.trim() : '',
      brand: brandCombo ? brandCombo.getValue() : '',
      model: modelCombo ? modelCombo.getValue() : ''
    });
  }

  function updateEditorDrivePaths() {
    const segs = getCurrentEditorDriveSegments();
    if ($('editor-drive-path-photo')) $('editor-drive-path-photo').textContent = segs.displayPath;
    if ($('editor-drive-path-file')) $('editor-drive-path-file').textContent = segs.displayPath;
    if ($('editor-drive-path-asset')) $('editor-drive-path-asset').textContent = segs.displayPath;
  }

  function recomputeEditorFilenames() {
    const partId = $('f-id').value.trim();
    const partName = $('f-name').value.trim();
    updateEditorDrivePaths();

    state.editorPhotos.forEach((ph, idx) => {
      ph.name = editorFilenameFor(ph, partId, partName, 'photo', idx + 1);
    });
    state.editorAttachments.forEach((att, idx) => {
      att.name = editorFilenameFor(att, partId, partName, 'attachment', idx + 1);
    });
    state.editorAssets.forEach((as, idx) => {
      as.name = editorFilenameFor(as, partId, partName, 'asset', idx + 1);
    });

    const previewEl = $('photo-rename-preview');
    if (state.editorPhotos.length > 0) {
      previewEl.classList.remove('hidden');
      const segsPrev = getCurrentEditorDriveSegments();
      previewEl.textContent = `${segsPrev.displayPath}${state.editorPhotos[0].name}` + (state.editorPhotos.length > 1 ? ` (+${state.editorPhotos.length - 1})` : '');
    } else {
      previewEl.classList.add('hidden');
    }

    renderEditorFileList('attachment', state.editorAttachments, $('editor-attach-list'));
    renderEditorFileList('asset', state.editorAssets, $('editor-asset-list'));
    updateMediaTabCounts();
  }

  function updateMediaTabCounts() {
    $('cnt-tab-photo').textContent = state.editorPhotos.length;
    $('cnt-tab-file').textContent = state.editorAttachments.length;
    $('cnt-tab-asset').textContent = state.editorAssets.length;
  }

  function initComboboxes() {
    brandCombo = new CreatableCombobox({
      inputEl: $('f-brand'),
      toggleEl: $('f-brand-toggle'),
      menuEl: $('f-brand-menu'),
      allowEmpty: false,
      addPrefix: 'Aggiungi marca',
      nextCodeProvider: (q) => previewBrandCode(q),
      onSelect: (val) => {
        setEditorDirty(true);
        syncModelComboboxForBrand(val);
        updateCodeBreakdownAndAutoId(false);
      },
      onAdd: async (val) => {
        const res = await ensureBrandModelMaterialInTaxonomy(val, '', '');
        setEditorDirty(true);
        syncModelComboboxForBrand(val);
        updateCodeBreakdownAndAutoId(false);
        showToast(`Marca "${val}" aggiunta con codice [${res.brandObj.code}].`, 'success');
      },
      onDelete: async (brandLabel) => {
        const bObj = findBrandObj(brandLabel);
        if (!bObj) return;
        const ok = await showConfirm({
          title: `Elimina marca "${bObj.name}" [${bObj.code}]`,
          message: `Rimuovere "${bObj.name}" e i suoi modelli dal menu a tendina? Le schede già salvate restano intatte.`,
          okText: 'Elimina Marca',
          danger: true
        });
        if (!ok) return;
        if (!state.taxonomy.deletedBrands) state.taxonomy.deletedBrands = {};
        state.taxonomy.deletedBrands[bObj.name.toLowerCase()] = new Date().toISOString();
        state.taxonomy.brands = state.taxonomy.brands.filter((b) => b.name.toLowerCase() !== bObj.name.toLowerCase());
        await saveTaxonomy(true);
        if (brandCombo.getValue().toLowerCase() === bObj.name.toLowerCase()) {
          brandCombo.setValue('');
          modelCombo.setValue('');
          syncModelComboboxForBrand('');
          updateCodeBreakdownAndAutoId(false);
        }
        brandCombo.renderMenu();
        showToast(`Marca "${bObj.name}" eliminata dal menu.`, 'info');
      },
      onChange: (val) => {
        setEditorDirty(true);
        syncModelComboboxForBrand(val);
        updateCodeBreakdownAndAutoId(false);
      }
    });

    modelCombo = new CreatableCombobox({
      inputEl: $('f-model'),
      toggleEl: $('f-model-toggle'),
      menuEl: $('f-model-menu'),
      allowEmpty: true,
      emptyLabel: 'Nessun modello / Universale [UNI]',
      addPrefix: 'Aggiungi modello',
      nextCodeProvider: (q) => previewModelCode(brandCombo.getValue(), q),
      onSelect: () => { setEditorDirty(true); updateCodeBreakdownAndAutoId(false); },
      onAdd: async (val) => {
        const curBrand = brandCombo.getValue();
        if (curBrand) {
          const res = await ensureBrandModelMaterialInTaxonomy(curBrand, val, '');
          updateCodeBreakdownAndAutoId(false);
          showToast(`Modello "${val}" [${res.modelObj.code}] aggiunto a ${curBrand}.`, 'success');
        } else showToast('Seleziona o inserisci prima una Marca.', 'info');
        setEditorDirty(true);
      },
      onDelete: async (modelLabel) => {
        const curBrand = brandCombo.getValue();
        const bObj = findBrandObj(curBrand);
        if (!bObj) return;
        const mObj = findModelObj(bObj, modelLabel);
        if (!mObj) return;
        const ok = await showConfirm({
          title: `Elimina modello "${mObj.name}" [${mObj.code}]`,
          message: `Rimuovere "${mObj.name}" dalla marca ${bObj.name}? Le schede già salvate restano intatte.`,
          okText: 'Elimina Modello',
          danger: true
        });
        if (!ok) return;
        if (!state.taxonomy.deletedModels) state.taxonomy.deletedModels = {};
        state.taxonomy.deletedModels[`${bObj.name.toLowerCase()}::${mObj.name.toLowerCase()}`] = new Date().toISOString();
        bObj.models = bObj.models.filter((m) => m.name.toLowerCase() !== mObj.name.toLowerCase());
        await saveTaxonomy(true);
        if (modelCombo.getValue().toLowerCase() === mObj.name.toLowerCase()) {
          modelCombo.setValue('');
          updateCodeBreakdownAndAutoId(false);
        }
        modelCombo.setOptions(getModelComboItems(curBrand));
        modelCombo.renderMenu();
        showToast(`Modello "${mObj.name}" eliminato.`, 'info');
      },
      onChange: () => { setEditorDirty(true); updateCodeBreakdownAndAutoId(false); }
    });

    materialCombo = new CreatableCombobox({
      inputEl: $('f-material'),
      toggleEl: $('f-material-toggle'),
      menuEl: $('f-material-menu'),
      allowEmpty: true,
      emptyLabel: 'Nessun materiale specificato',
      addPrefix: 'Aggiungi materiale',
      onSelect: () => setEditorDirty(true),
      onAdd: async (val) => {
        await ensureBrandModelMaterialInTaxonomy('', '', val);
        setEditorDirty(true);
        showToast(`Materiale "${val}" aggiunto al menu.`, 'success');
      },
      onDelete: async (matLabel) => {
        if (!state.taxonomy.deletedMaterials) state.taxonomy.deletedMaterials = {};
        state.taxonomy.deletedMaterials[matLabel.toLowerCase()] = new Date().toISOString();
        state.taxonomy.materials = (state.taxonomy.materials || []).filter((x) => x.toLowerCase() !== matLabel.toLowerCase());
        await saveTaxonomy(true);
        if (materialCombo.getValue().toLowerCase() === matLabel.toLowerCase()) materialCombo.setValue('');
        materialCombo.renderMenu();
        showToast(`Materiale "${matLabel}" rimosso.`, 'info');
      },
      onChange: () => setEditorDirty(true)
    });
  }

  function syncModelComboboxForBrand(brandName) {
    if (!modelCombo) return;
    modelCombo.setOptions(getModelComboItems(brandName));
    modelCombo.setAddPrefix(brandName ? `Aggiungi modello per ${brandName}:` : 'Aggiungi modello:');
  }

  // Campi della scheda e caselle da cui dipendono (marca, modello e materiale sono menu a parte)
  const CAMPI_SCHEDA = {
    name: ['f-name'], brand: ['marca'], model: ['modello'], compat: ['anche'], misure: ['misure'],
    platePieces: ['f-plate-pieces'], plateMinutes: ['f-plate-h', 'f-plate-m'], recommendedMaterial: ['materiale'], material: ['materiale'],
    printTimeMinutes: ['f-print-h', 'f-print-m'], printTime: ['f-print-h', 'f-print-m'], status: ['f-status'],
    autodeskUrl: ['f-autodesk'], link3mf: ['f-link3mf'], weight: ['f-weight'], dimensions: ['f-dimensions'],
    filamentId: ['f-filament-id'], filamentCode: ['f-filament-id'], printerId: ['f-printer-id'], printerName: ['f-printer-id'],
    cost: ['f-cost'], powerKwh: ['f-power-kwh'], powerCost: ['f-power-cost'], wearCost: ['f-wear-cost'],
    hardwareCost: ['f-hardware-cost'], laborCost: ['f-labor-cost'], price: ['f-price'],
    stock: ['f-stock'], stockMin: ['f-stock-min'], stockLocation: ['f-stock-loc'], notes: ['f-notes'], clientNotes: ['f-client-notes'],
    revision: ['revisione'], revisionId: ['revisione'], revisionHistory: ['revisione']
  };
  const CASELLE_SCHEDA = Array.from(new Set(Object.values(CAMPI_SCHEDA).flat()));

  function fotografaScheda() {
    return Object.assign(leggiCampi(CASELLE_SCHEDA), {
      marca: brandCombo.getValue(),
      modello: modelCombo.getValue(),
      materiale: materialCombo.getValue(),
      anche: JSON.stringify(state.editorCompat),
      misure: JSON.stringify(state.editorMisure || ''),
      revisione: JSON.stringify([state.editorRevision, state.editorRevisionId, state.editorRevisionHistory]),
      file: new Set([...state.editorPhotos, ...state.editorAttachments, ...state.editorAssets].map((x) => x.id))
    });
  }

  async function openEditor(partId = null, duplicateFromId = null) {
    if (state.clientMode) return;
    state.editingPartId = partId;
    state.editorCompat = [];
    state.editorMisure = null;
    $('f-anche-nuovo').classList.add('hidden');
    $('btn-anche-nuovo').classList.remove('hidden');
    state.editorPhotos = [];
    state.editorAttachments = [];
    state.editorAssets = [];
    state.deletedFileIds = [];
    state.deletedFileMeta = [];
    state.editorRevision = 'Rev. A';
    state.editorRevisionId = '';
    state.editorRevisionHistory = [];

    const defPrn = getDefaultPrinter();
    const defWear = defPrn ? defPrn.wearCost : (state.settings.defaultPrinterWear ?? 1.2);
    const defWatts = defPrn ? defPrn.watts : (state.settings.defaultPrinterWatts ?? 150);
    $('f-filament-rate').value = state.settings.defaultFilamentRate ?? 22;
    $('f-printer-watts').value = defWatts;
    $('f-energy-rate').value = (state.settings.defaultEnergyRate ?? 0.30).toFixed(2);
    $('editor-wear-info-tag').textContent = defPrn
      ? `${defPrn.name}: ${defWatts}W · Usura ${formatMoney(defWear)}`
      : `Usura base: ${formatMoney(defWear)} / stampa`;
    $('filament-calc-box').classList.add('hidden');
    state.editorFilColorFilter = '';
    refreshFilamentPickerOptions('');
    refreshPrinterPickerOptions(defPrn ? defPrn.id : '');
    brandCombo.setOptions(getBrandComboItems());
    materialCombo.setOptions(getMaterialComboItems());
    switchNotesTab('internal');
    switchMediaDockTab('photo');

    const sourceId = partId || duplicateFromId;
    const isDuplicate = !partId && !!duplicateFromId;

    if (!sourceId) {
      const defaultBrand = state.taxonomy.brands.length === 1 ? state.taxonomy.brands[0].name : '';
      $('editor-title').textContent = 'Nuovo ricambio';
      $('f-name').value = '';
      brandCombo.setValue(defaultBrand);
      syncModelComboboxForBrand(defaultBrand);
      modelCombo.setValue('');
      materialCombo.setValue('');
      $('f-print-h').value = '';
      $('f-print-m').value = '';
      scriviPiatto({});
      $('f-autodesk').value = '';
      $('f-link3mf').value = '';
      $('f-weight').value = '';
      $('f-dimensions').value = '';
      $('f-cost').value = '';
      $('f-power-kwh').value = '';
      $('f-power-cost').value = '';
      $('f-wear-cost').value = defWear.toFixed(2);
      $('f-hardware-cost').value = '';
      $('f-labor-cost').value = '';
      refreshFilamentPickerOptions('');
      $('f-price').value = '';
      $('f-notes').value = '';
      $('f-client-notes').value = '';
      $('f-stock').value = '';
      $('f-stock-min').value = '';
      $('f-stock-loc').value = '';
      $('f-rev-note-input').value = '';
      setEditorStatus('Definitivo');
      $('btn-delete-part').classList.add('hidden');
      $('btn-duplicate-part').classList.add('hidden');
      $('btn-preview-client').classList.add('hidden');
      $('btn-editor-print-qr').classList.add('hidden');
      $('btn-regen-id').classList.add('hidden');
      updateCodeBreakdownAndAutoId(true);
      setEditorDirty(false);
    } else {
      const part = state.parts.find((p) => p.id === sourceId);
      if (!part) return;

      brandCombo.setValue(part.brand || '');
      syncModelComboboxForBrand(part.brand || '');
      modelCombo.setValue(part.model || '');
      materialCombo.setValue(getPartMaterial(part));

      const totalMin = parseInt(part.printTimeMinutes || 0, 10) || 0;
      $('f-print-h').value = totalMin >= 60 ? Math.floor(totalMin / 60) : (totalMin > 0 ? 0 : '');
      $('f-print-m').value = totalMin > 0 ? (totalMin % 60) : '';
      scriviPiatto(part);
      state.editorCompat = ATT.altri(part);
      state.editorMisure = part.misure || null;

      if (isDuplicate) {
        const newId = generateReadablePartId(part.brand || '', part.model || '');
        $('editor-title').textContent = 'Duplica Scheda';
        $('f-id').value = newId;
        $('f-name').value = part.name + ' (Copia)';
        state.editorRevision = 'Rev. A';
        state.editorRevisionId = '';
        state.editorRevisionHistory = [];
        $('btn-delete-part').classList.add('hidden');
        $('btn-duplicate-part').classList.add('hidden');
        $('btn-preview-client').classList.add('hidden');
        $('btn-editor-print-qr').classList.add('hidden');
        $('btn-regen-id').classList.add('hidden');
      } else {
        $('editor-title').textContent = 'Modifica ricambio';
        $('f-id').value = part.id;
        $('f-name').value = part.name || '';
        state.editorRevision = part.revision || 'Rev. A';
        state.editorRevisionHistory = SyncMerge.normalizeRevisionHistory(part.id, part.revisionHistory);
        {
          const curEntry = state.editorRevisionHistory.filter((h) => h.rev === state.editorRevision && h.kind === 'bump').pop()
            || state.editorRevisionHistory.filter((h) => h.rev === state.editorRevision).pop();
          state.editorRevisionId = part.revisionId || (curEntry ? curEntry.id : '');
        }
        $('btn-delete-part').classList.remove('hidden');
        $('btn-duplicate-part').classList.remove('hidden');
        $('btn-preview-client').classList.remove('hidden');
        $('btn-editor-print-qr').classList.remove('hidden');

        for (const ph of part.photos || []) {
          const url = await getPhotoUrl(ph.id);
          state.editorPhotos.push(Object.assign({}, ph, { origName: ph.name, url, isNew: false }));
        }
        for (const att of part.attachments || []) {
          state.editorAttachments.push(Object.assign({}, att, {
            origName: att.name,
            revision: att.revision || part.revision || 'Rev. A',
            archived: !!att.archived,
            isNew: false
          }));
        }
        for (const as of part.assets || []) {
          state.editorAssets.push(Object.assign({}, as, { origName: as.name, isNew: false }));
        }
      }

      setEditorStatus(part.status || 'Definitivo');
      $('f-autodesk').value = isDuplicate ? '' : (part.autodeskUrl || '');
      $('f-link3mf').value = isDuplicate ? '' : (part.link3mf || '');
      $('f-weight').value = part.weight ?? '';
      $('f-dimensions').value = part.dimensions || '';
      const hasSplitCosts = (part.powerCost !== undefined && part.powerCost !== '') || (part.wearCost !== undefined && part.wearCost !== '');
      $('f-cost').value = part.cost ?? '';
      $('f-power-kwh').value = part.powerKwh ?? '';
      $('f-power-cost').value = hasSplitCosts ? (part.powerCost ?? '') : (part.machineCost ?? '');
      $('f-wear-cost').value = hasSplitCosts
        ? (part.wearCost ?? '')
        : (isDuplicate ? defWear.toFixed(2) : '');
      $('f-hardware-cost').value = part.hardwareCost ?? '';
      $('f-labor-cost').value = part.laborCost ?? '';
      refreshFilamentPickerOptions(part.filamentId || '');
      const linkedFil = findFilamentById(part.filamentId || '');
      if (linkedFil && linkedFil.pricePerKg !== '' && linkedFil.pricePerKg !== null && !isNaN(Number(linkedFil.pricePerKg))) {
        $('f-filament-rate').value = String(linkedFil.pricePerKg);
      }
      const savedPrnId = part.printerId || '';
      refreshPrinterPickerOptions(savedPrnId);
      const savedPrn = findPrinterById(savedPrnId);
      if (savedPrn) {
        $('f-printer-watts').value = String(savedPrn.watts);
        $('editor-wear-info-tag').textContent = `${savedPrn.name}: ${savedPrn.watts}W · Usura ${formatMoney(savedPrn.wearCost)}`;
      }
      $('f-price').value = part.price ?? '';
      $('f-notes').value = part.notes || '';
      $('f-client-notes').value = part.clientNotes || '';
      $('f-stock').value = isDuplicate ? '' : (part.stock ?? '');
      $('f-stock-min').value = part.stockMin ?? '';
      $('f-stock-loc').value = part.stockLocation || '';
      $('f-rev-note-input').value = '';

      updateCodeBreakdownAndAutoId(false);
      setEditorDirty(isDuplicate);
    }

    renderEditorRevisionHistory();
    updateNotesTabDots();
    updateEditorEconomics();
    disegnaAnche();
    disegnaMisure();
    aggiornaContoPiatto();
    renderEditorPhotos();
    recomputeEditorFilenames();
    normalizePrintTimeInputs();
    state.editorBase = partId ? fotografaScheda() : null;
    $('btn-calc-cost').classList.remove('btn-calc-stale');
    updateEditorBedFitBadge();
    // v9.3.10: Creazione rapida automatica in 2 tempi per i nuovi ricambi (modifica = vista completa, salvo preferenza esplicita)
    const isBrandNewPart = !partId && !duplicateFromId;
    const autoQuick = state.settings.editorQuickMode === true || (isBrandNewPart && state.settings.editorQuickMode !== false);
    applyEditorQuickMode(autoQuick, false);
    switchEditorTab('general');
    openModal('editor-modal');
    const drawerBody = $('part-form');
    if (drawerBody) drawerBody.scrollTop = 0;
    setTimeout(() => $('f-name').focus(), 40);
  }

  async function requestCloseEditor() {
    if (state.editorDirty) {
      const ok = await showConfirm({
        title: 'Modifiche non salvate',
        message: 'Hai modificato questa scheda senza salvare. Vuoi chiudere e scartare le modifiche?',
        okText: 'Scarta modifiche',
        danger: true
      });
      if (!ok) return;
    }
    for (const ph of state.editorPhotos) {
      if (ph.isNew && ph.url) {
        try { URL.revokeObjectURL(ph.url); } catch { /* ignore */ }
      }
    }
    // v7.0.0: la variabile "fromEditor" non esisteva in questo scope e la chiusura
    // lanciava ReferenceError. Tutti i chiamanti chiudono l'editor.
    setEditorDirty(false);
    closeModal('editor-modal');
  }

  function getEditorTotalProductionCost() {
    const vals = [$('f-cost').value, $('f-power-cost').value, $('f-wear-cost').value, $('f-hardware-cost').value, $('f-labor-cost').value]
      .filter((s) => s !== '' && !isNaN(parseFloat(s)))
      .map((s) => parseFloat(s));
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0);
  }

  function updateEditorEconomics() {
    const totCost = getEditorTotalProductionCost();
    const price = parseFloat($('f-price').value);
    const totEl = $('editor-total-cost-display');
    const marEl = $('editor-margin-display');
    const hrEl = $('editor-hourly-display');

    totEl.textContent = totCost !== null ? `Costo Prod.: ${formatMoney(totCost)}` : 'Costo Prod.: —';

    // Visual 5-segment cost breakdown bar (Mat + Corr + Usura + Ferr + Manod)
    const cbWrap = $('cost-breakdown-wrap');
    if (totCost !== null && totCost > 0) {
      const cMat = Math.max(0, parseFloat($('f-cost').value) || 0);
      const cPow = Math.max(0, parseFloat($('f-power-cost').value) || 0);
      const cWear = Math.max(0, parseFloat($('f-wear-cost').value) || 0);
      const cHw = Math.max(0, parseFloat($('f-hardware-cost').value) || 0);
      const cLab = Math.max(0, parseFloat($('f-labor-cost').value) || 0);
      $('cb-seg-mat').style.width = ((cMat / totCost) * 100).toFixed(1) + '%';
      $('cb-seg-pow').style.width = ((cPow / totCost) * 100).toFixed(1) + '%';
      $('cb-seg-wear').style.width = ((cWear / totCost) * 100).toFixed(1) + '%';
      $('cb-seg-hw').style.width = ((cHw / totCost) * 100).toFixed(1) + '%';
      $('cb-seg-lab').style.width = ((cLab / totCost) * 100).toFixed(1) + '%';
      const legItems = [];
      if (cMat > 0) legItems.push(`Mat ${Math.round((cMat / totCost) * 100)}%`);
      if (cPow > 0) legItems.push(`Corr ${Math.round((cPow / totCost) * 100)}%`);
      if (cWear > 0) legItems.push(`Usura ${Math.round((cWear / totCost) * 100)}%`);
      if (cHw > 0) legItems.push(`Ferr ${Math.round((cHw / totCost) * 100)}%`);
      if (cLab > 0) legItems.push(`Manod ${Math.round((cLab / totCost) * 100)}%`);
      $('cost-breakdown-legend').textContent = legItems.join(' · ');
      cbWrap.classList.remove('hidden');
    } else {
      cbWrap.classList.add('hidden');
    }

    const hdrPill = $('editor-header-econ');
    if (totCost === null || isNaN(price)) {
      marEl.textContent = 'Margine: —';
      marEl.className = 'margin-val';
      hrEl.classList.add('hidden');
      if (totCost !== null) {
        hdrPill.textContent = `Prod ${formatMoney(totCost)}`;
        hdrPill.classList.remove('hidden');
      } else {
        hdrPill.classList.add('hidden');
      }
      return;
    }

    const diff = price - totCost;
    const pct = price > 0 ? ((diff / price) * 100).toFixed(0) : '0';
    marEl.textContent = `Margine: ${formatMoney(diff)} (${pct}%)`;
    marEl.className = 'margin-val ' + (diff >= 0 ? 'pos' : 'neg');

    hdrPill.innerHTML = '';
    const s1 = document.createElement('span');
    s1.textContent = `Prod ${formatMoney(totCost)} · Vend ${formatMoney(price)} · `;
    const s2 = document.createElement('span');
    s2.className = diff >= 0 ? 'econ-pos' : 'econ-neg';
    s2.textContent = `${diff >= 0 ? '+' : ''}${formatMoney(diff)} (${pct}%)`;
    hdrPill.append(s1, s2);
    hdrPill.classList.remove('hidden');

    const mins = minutiPerPezzo();
    if (mins > 0) {
      const perHour = diff / (mins / 60);
      hrEl.textContent = `${formatMoney(perHour)}/h`;
      hrEl.classList.remove('hidden');
    } else {
      hrEl.classList.add('hidden');
    }
  }

  // ---------- "Va bene anche per" (v9.6) ----------
  function disegnaAnche() {
    const lista = $('f-anche-lista');
    lista.replaceChildren(...state.editorCompat.map((a, i) => {
      const chip = document.createElement('span');
      chip.className = 'att-chip';
      const nome = ATT.nome(a);
      chip.append(a.model ? nome : `${nome}, tutta la marca`);
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '×';
      x.setAttribute('aria-label', `Togli ${nome}`);
      x.addEventListener('click', () => {
        state.editorCompat.splice(i, 1);
        setEditorDirty(true);
        disegnaAnche();
        $('btn-anche-nuovo').focus();
      });
      chip.appendChild(x);
      return chip;
    }));
    lista.classList.toggle('hidden', state.editorCompat.length === 0);
  }

  function apriAnche(apri) {
    $('f-anche-nuovo').classList.toggle('hidden', !apri);
    $('btn-anche-nuovo').classList.toggle('hidden', apri);
    ancheMarca.setValue('');
    ancheModello.setValue('');
    if (apri) {
      ancheMarca.setOptions(getBrandComboItems().map((x) => Object.assign(x, { removable: false })));
      ancheModello.setOptions([]);
      $('f-anche-marca').focus();
    }
  }

  // Restituisce false se c'è qualcosa scritto a metà
  async function aggiungiAnche() {
    const marca = ancheMarca.getValue();
    const modello = ancheModello.getValue();
    if (!marca) {
      showToast('Scrivi almeno la marca.', 'error');
      $('f-anche-marca').focus();
      return false;
    }
    const prima = state.editorCompat.length;
    state.editorCompat = ATT.pulisci(state.editorCompat.concat({ brand: marca, model: modello }), brandCombo.getValue(), modelCombo.getValue());
    if (state.editorCompat.length === prima) showToast(`${ATT.nome({ brand: marca, model: modello })} c'è già.`, 'info');
    else {
      setEditorDirty(true);
      await ensureBrandModelMaterialInTaxonomy(marca, modello, '');
    }
    disegnaAnche();
    apriAnche(false);
    return true;
  }

  // ---------- Pezzi su misura (v9.7) ----------
  function disegnaMisure() {
    const m = state.editorMisure;
    const r = m && window.PVRicette.ricetta(m.t);
    $('f-misure').classList.toggle('hidden', !r);
    if (r) {
      $('f-misure-tipo').textContent = `${r.nome} su misura`;
      $('f-misure-testo').textContent = window.PVRicette.descrivi(m.t, m.v);
    }
    $('btn-mis-nuovo').classList.toggle('hidden', !!state.editingPartId || !!m || state.editorAttachments.length > 0);
  }

  async function immagineDaStl(blob, colorHex) {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1280px;height:800px;pointer-events:none;opacity:0;';
    const cv = document.createElement('canvas');
    cv.width = 1280; cv.height = 800;
    cv.style.cssText = 'width:1280px;height:800px;';
    host.appendChild(cv);
    document.body.appendChild(host);
    try {
      await Viewer3D.loadBlob(cv, blob, 'pezzo.stl');
      Viewer3D.setBuildPlate(null);
      Viewer3D.setGridVisible(false);
      Viewer3D.setPresetView('iso');
      if (!Viewer3D.setCustomColor(colorHex)) Viewer3D.setMaterial('graphite');
      await new Promise((r) => setTimeout(r, 60));
      return await Viewer3D.captureSnapshot({ background: 'studio-light', includeGrid: false });
    } finally {
      Viewer3D.setMaterial('cobalt');
      Viewer3D.stop();
      host.remove();
    }
  }

  // Dalla finestra delle misure alla scheda: nuova, o la stessa con una revisione in più
  async function schedaDaMisure(d) {
    const aperta = !$('editor-modal').classList.contains('hidden');
    if (d.partId) {
      if (!d.cambi) { showToast('Le misure sono le stesse di prima.', 'info'); return false; }
      if (!aperta || state.editingPartId !== d.partId) await openEditor(d.partId);
      const vecchie = state.editorMisure || {};
      $('f-rev-note-input').value = d.cambi;
      bumpEditorRevision();
      // Peso e tempo seguono la stima solo se erano quelli della stima, non se li hai corretti
      if (parseFloat($('f-weight').value) === vecchie.g || $('f-weight').value === '') $('f-weight').value = String(d.grammi);
      if (parseEditorPrintMinutes() === vecchie.m || !parseEditorPrintMinutes()) scriviTempo(d.minuti);
      if (String($('f-name').value).trim() === vecchie.n) $('f-name').value = d.nome;
      $('f-dimensions').value = d.dimensioni;
    } else {
      if (!aperta || state.editingPartId) await openEditor(null);
      if (!$('f-name').value.trim()) $('f-name').value = d.nome;
      if ($('f-weight').value === '') $('f-weight').value = String(d.grammi);
      if (!parseEditorPrintMinutes()) scriviTempo(d.minuti);
      if (!$('f-dimensions').value.trim()) $('f-dimensions').value = d.dimensioni;
      if (!materialCombo.getValue()) materialCombo.setValue(d.materiale);
      if (d.note && !$('f-notes').value.trim()) $('f-notes').value = d.note;
    }
    state.editorMisure = Object.assign({ n: d.nome }, d.misure);
    await addGenericFilesToEditor('attachment', [d.file]);
    if (!state.editorPhotos.length) {
      try {
        const fil = findFilamentById($('f-filament-id').value);
        const png = await immagineDaStl(d.stl, (fil && fil.colorHex) || '#E0A63C');
        await addPhotosToEditor([new File([png], 'render_3d.png', { type: 'image/png' })], '3mf-auto');
      } catch { /* la foto si può aggiungere dopo */ }
    }
    computeAutoFilamentAndEnergyCost(true);
    disegnaMisure();
    aggiornaContoPiatto();
    updateEditorBedFitBadge();
    updateCodeBreakdownAndAutoId(false);
    setEditorDirty(true);
    showToast(d.partId ? `Nuova revisione: ${d.cambi}. Controlla e salva.` : 'Pezzo pronto: scegli la marca e salva la scheda.', 'success');
    return true;
  }
  function scriviTempo(min) {
    $('f-print-h').value = String(Math.floor(min / 60));
    $('f-print-m').value = String(min % 60);
  }
  function cambiaMisure(partId) {
    const p = state.parts.find((x) => x.id === partId);
    const m = state.editingPartId === partId && !$('editor-modal').classList.contains('hidden') ? state.editorMisure : p && p.misure;
    if (m) window.PVPezzi.apri({ tipo: m.t, valori: m.v, partId });
  }

  // ---------- Pezzi per piatto (v9.6) ----------
  function leggiPiatto() {
    const n = parseInt($('f-plate-pieces').value, 10);
    const min = (parseInt($('f-plate-h').value, 10) || 0) * 60 + (parseInt($('f-plate-m').value, 10) || 0);
    return { platePieces: n > 0 ? n : '', plateMinutes: min > 0 ? min : '' };
  }
  function scriviPiatto(p) {
    const min = parseInt(p.plateMinutes || 0, 10) || 0;
    $('f-plate-pieces').value = p.platePieces || '';
    $('f-plate-h').value = min ? Math.floor(min / 60) : '';
    $('f-plate-m').value = min ? min % 60 : '';
  }
  const minutiPerPezzo = () => PZ.perPezzo(Object.assign({ printTimeMinutes: parseEditorPrintMinutes() }, leggiPiatto()));

  // Corrente e usura di un pezzo. L'usura è per stampata: a piatto pieno si divide tra i pezzi.
  function costiDaiTempi() {
    const pr = findPrinterById($('f-printer-id').value);
    const watt = parseFloat($('f-printer-watts').value) || (state.settings.defaultPrinterWatts ?? 150);
    const tariffa = parseFloat($('f-energy-rate').value) || (state.settings.defaultEnergyRate ?? 0.30);
    const kwh = minutiPerPezzo() / 60 * watt / 1000;
    const base = Number(pr ? pr.wearCost : (state.settings.defaultPrinterWear ?? 1.2)) || 0;
    return { kwh, corrente: kwh * tariffa, usura: base / (leggiPiatto().platePieces || 1) };
  }
  // Se corrente e usura erano quelle calcolate, seguono il piatto; se le hai scritte tu, restano le tue.
  function seguiIlPiatto(prima) {
    const ora = costiDaiTempi();
    const eraMio = (id, v) => $(id).value !== '' && Math.abs(parseFloat($(id).value) - v) > 0.011;
    if (ora.kwh > 0 && !eraMio('f-power-cost', prima.corrente)) {
      $('f-power-kwh').value = ora.kwh.toFixed(2);
      $('f-power-cost').value = ora.corrente.toFixed(2);
    }
    if (!eraMio('f-wear-cost', prima.usura)) $('f-wear-cost').value = ora.usura.toFixed(2);
    aggiornaContoPiatto();
    updateEditorEconomics();
  }

  function stimaPezziPiatto() {
    const pr = findPrinterById($('f-printer-id').value) || getActivePrinters()[0];
    const dims = parseDimensionsString($('f-dimensions').value);
    return pr && dims ? { n: PZ.quantiCiStanno(dims, normalizePrinterBed(pr)), pr } : { n: 0, pr };
  }

  function aggiornaContoPiatto() {
    const { platePieces: n, plateMinutes: pieno } = leggiPiatto();
    const uno = parseEditorPrintMinutes();
    const stima = stimaPezziPiatto();
    const btn = $('btn-plate-stima');
    btn.classList.toggle('hidden', !!n || stima.n < 2);
    btn.textContent = `Circa ${stima.n}`;
    btn.title = stima.pr ? `Stima dalle misure sul piatto di ${stima.pr.name}` : '';
    const el = $('f-plate-conto');
    let testo = '';
    let avviso = false;
    if (n > 1 && pieno && uno && pieno < uno) {
      testo = 'Il piatto pieno dura meno di un pezzo solo: controlla i due tempi.';
      avviso = true;
    } else if (n > 1 && pieno) {
      testo = `A piatto pieno sono ${formatPrintTime(Math.round(pieno / n))} al pezzo${uno ? ` invece di ${formatPrintTime(uno)}` : ''}. Corrente e usura si dividono per ${n}.`;
    } else if (n > 1 && uno) {
      testo = `Senza il tempo del piatto pieno conto ${n} × ${formatPrintTime(uno)} = ${formatPrintTime(uno * n)}.`;
    } else if (pieno && !n) {
      testo = 'Scrivi anche quanti pezzi stanno sul piatto.';
      avviso = true;
    }
    el.textContent = testo;
    el.classList.toggle('is-avviso', avviso);
    costiPrima = costiDaiTempi();
  }

  // "4 pezzi in 1h 40m"
  function testoPiatto(part) {
    const n = PZ.perPiatto(part);
    if (n < 1) return '';
    const min = Math.round(PZ.minuti(part, n));
    return `${n} ${n === 1 ? 'pezzo' : 'pezzi'}${min ? ` in ${formatPrintTime(min)}` : ''}`;
  }

  function updatePowerCostFromKwh() {
    const kwh = parseFloat($('f-power-kwh').value);
    const eRate = parseFloat($('f-energy-rate').value) || (state.settings.defaultEnergyRate ?? 0.30);
    if (!isNaN(kwh) && kwh >= 0) {
      $('f-power-cost').value = (kwh * eRate).toFixed(2);
    } else if ($('f-power-kwh').value === '') {
      $('f-power-cost').value = '';
    }
    updateEditorEconomics();
  }

  function updateEditorBedFitBadge() {
    const dims = parseDimensionsString($('f-dimensions') ? $('f-dimensions').value : '');
    const prnId = $('f-printer-id') ? $('f-printer-id').value : '';
    renderBedFitBadge($('editor-bed-fit-badge'), dims, prnId);
  }

  function applySelectedPrinterToEditor(printerId, recalculateEnergy = true) {
    const pr = findPrinterById(printerId);
    const watts = pr ? pr.watts : (state.settings.defaultPrinterWatts ?? 150);
    const wear = pr ? pr.wearCost : (state.settings.defaultPrinterWear ?? 1.2);
    const eRate = parseFloat($('f-energy-rate').value) || (state.settings.defaultEnergyRate ?? 0.30);

    $('f-printer-watts').value = String(watts);
    $('f-wear-cost').value = (Number(wear) / (leggiPiatto().platePieces || 1)).toFixed(2);
    $('editor-wear-info-tag').textContent = pr
      ? `${pr.name} (${formatPrinterBed(pr, true)}): ${watts}W · Usura ${formatMoney(wear)}`
      : `Usura base: ${formatMoney(wear)} / stampa`;
    updateEditorBedFitBadge();

    aggiornaContoPiatto();

    if (recalculateEnergy) {
      const mins = minutiPerPezzo();
      if (mins > 0 && watts > 0) {
        const kwh = (mins / 60) * (watts / 1000);
        $('f-power-kwh').value = kwh.toFixed(2);
        $('f-power-cost').value = (kwh * eRate).toFixed(2);
      }
      setEditorDirty(true);
    }
    updateEditorEconomics();
  }

  function computeAutoFilamentAndEnergyCost(silent = false) {
    const w = parseFloat($('f-weight').value);
    const fRate = parseFloat($('f-filament-rate').value) || (state.settings.defaultFilamentRate ?? 22);
    const watts = parseFloat($('f-printer-watts').value) || (state.settings.defaultPrinterWatts ?? 150);
    const eRate = parseFloat($('f-energy-rate').value) || (state.settings.defaultEnergyRate ?? 0.30);
    const mins = minutiPerPezzo();
    let updated = [];

    if (!isNaN(w) && w > 0 && fRate > 0) {
      const matC = ((w / 1000) * fRate).toFixed(2);
      $('f-cost').value = matC;
      updated.push(`Mat € ${matC}`);
    }
    if (mins > 0 && watts > 0) {
      const kwh = (mins / 60) * (watts / 1000);
      const powC = kwh * eRate;
      $('f-power-kwh').value = kwh.toFixed(2);
      $('f-power-cost').value = powC.toFixed(2);
      updated.push(`Corr ${kwh.toFixed(2)} kWh (€ ${powC.toFixed(2)})`);
    }
    if ($('f-wear-cost').value === '') {
      const defWear = costiDaiTempi().usura;
      $('f-wear-cost').value = defWear.toFixed(2);
      updated.push(`Usura € ${defWear.toFixed(2)}`);
    }
    if (updated.length > 0) {
      setEditorDirty(true);
      updateEditorEconomics();
      if (!silent) showToast('Calcolato: ' + updated.join(' · '), 'success');
    } else if (!silent) {
      showToast('Inserisci Peso (g) o Tempo di stampa per calcolare.', 'info');
    }
  }

  async function addPhotosToEditor(fileList, sourceLabel = '') {
    const files = Array.from(fileList || []).filter((f) => f.type && f.type.startsWith('image/'));
    if (files.length === 0) return;

    const doCompress = state.settings.compressPhotos !== false;
    const processed = await Promise.all(files.map(async (file) => {
      const finalBlob = doCompress ? await PartDB.compressImage(file, 1600, 0.84) : file;
      return { file, finalBlob, saved: Math.max(0, file.size - finalBlob.size) };
    }));

    let savedBytes = 0;
    const partIdNow = $('f-id').value.trim();
    const partNameNow = $('f-name').value.trim();
    const nowIso = new Date().toISOString();

    for (const { file, finalBlob, saved } of processed) {
      savedBytes += saved;
      const id = randomFileId('ph');
      const url = URL.createObjectURL(finalBlob);
      const mime = finalBlob.type || file.type || 'image/jpeg';
      const idx1 = state.editorPhotos.length + 1;
      const renamed = buildStandardFilename(partIdNow, partNameNow, 'photo', idx1, file.name || 'preview.png', mime);
      state.editorPhotos.push({
        id,
        name: renamed,
        origName: file.name || 'preview.png',
        mime,
        size: finalBlob.size,
        blob: finalBlob,
        url,
        isCover: state.editorPhotos.length === 0,
        coverAt: state.editorPhotos.length === 0 ? new Date().toISOString() : undefined,
        isNew: true,
        driveFileId: null,
        createdAt: nowIso
      });
    }
    setEditorDirty(true);
    recomputeEditorFilenames();
    renderEditorPhotos();
    if (sourceLabel !== '3mf-auto') {
      switchMediaDockTab('photo');
      if (sourceLabel === 'paste') showToast('Screenshot incollato come foto del progetto!', 'success');
      else if (savedBytes > 25 * 1024) showToast(`Foto rinominate e ottimizzate (${formatBytes(savedBytes)} risparmiati).`, 'success');
      else showToast('Foto aggiunte e rinominate col codice scheda.', 'success');
    }
  }

  async function autoExtractFrom3MF(file) {
    if (!/\.3mf$/i.test(file.name)) return;
    try {
      const meta = await Parser3MF.parseMetadata(file);
      const filled = [];

      if (meta.weightGrams && (!$('f-weight').value || parseFloat($('f-weight').value) === 0)) {
        $('f-weight').value = String(meta.weightGrams);
        filled.push(`${meta.weightGrams} g`);
      }
      if (meta.platePieces && !leggiPiatto().platePieces) {
        const prima = costiDaiTempi();
        scriviPiatto(meta);
        seguiIlPiatto(prima);
        filled.push(`Piatto da ${testoPiatto(meta)}`);
      }
      if (meta.printTimeMinutes && parseEditorPrintMinutes() === 0) {
        $('f-print-h').value = String(Math.floor(meta.printTimeMinutes / 60));
        $('f-print-m').value = String(meta.printTimeMinutes % 60);
        filled.push(formatPrintTime(meta.printTimeMinutes));
      }
      if (meta.material && !materialCombo.getValue()) {
        materialCombo.setValue(meta.material);
        await ensureBrandModelMaterialInTaxonomy('', '', meta.material);
        filled.push(meta.material);
      }
      if (meta.dimensions && !$('f-dimensions').value.trim()) {
        $('f-dimensions').value = meta.dimensions;
        filled.push(meta.dimensions);
      }
      if (!$('f-name').value.trim()) {
        const cleanTitle = file.name.replace(/\.3mf$/i, '').replace(/[_-]+/g, ' ').trim();
        if (cleanTitle) $('f-name').value = cleanTitle;
      }

      if (meta.thumbnailBlob && state.editorPhotos.length === 0) {
        const thumbFile = new File([meta.thumbnailBlob], meta.thumbnailName || 'preview_3mf.png', { type: meta.thumbnailBlob.type || 'image/png' });
        await addPhotosToEditor([thumbFile], '3mf-auto');
        filled.push('Anteprima PNG');
      }

      // Auto-fill Material, Power (kWh/€) & Printer Wear if currently empty
      if (!$('f-cost').value && !$('f-power-cost').value) {
        computeAutoFilamentAndEnergyCost(true);
      } else {
        updateEditorEconomics();
      }

      if (filled.length > 0) {
        setEditorDirty(true);
        recomputeEditorFilenames();
        showToast(`Estratti da .3mf: ${filled.join(' · ')}`, 'success');
      }
    } catch (err) {
      console.warn('Auto-lettura .3mf parziale:', err);
    }
  }

  async function autoExtractFromF3D(file) {
    if (!isF3DFile(file.name)) return;
    try {
      const meta = await Parser3MF.parseF3DMetadata(file);
      const filled = [];

      if (!$('f-name').value.trim()) {
        const titleCand = meta.designName || file.name.replace(/\.(f3d|f3z)$/i, '').replace(/[_-]+/g, ' ').trim();
        if (titleCand) {
          $('f-name').value = titleCand;
          filled.push('Denominazione');
        }
      }

      if (meta.thumbnailBlob && state.editorPhotos.length === 0) {
        const thumbFile = new File([meta.thumbnailBlob], meta.thumbnailName || 'preview_f3d.png', { type: meta.thumbnailBlob.type || 'image/png' });
        await addPhotosToEditor([thumbFile], '3mf-auto');
        filled.push('Anteprima Fusion PNG');
      }

      if (filled.length > 0) {
        setEditorDirty(true);
        recomputeEditorFilenames();
        showToast(`Estratti da .f3d: ${filled.join(' · ')}`, 'success');
      }
    } catch (err) {
      console.warn('Auto-lettura .f3d parziale:', err);
    }
  }

  async function addGenericFilesToEditor(kind, fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    const targetArr = kind === 'asset' ? state.editorAssets : state.editorAttachments;
    const prefix = kind === 'asset' ? 'as' : 'fl';

    for (const file of files) {
      const idx1 = targetArr.length + 1;
      const renamed = buildStandardFilename($('f-id').value.trim(), $('f-name').value.trim(), kind, idx1, file.name, file.type);
      targetArr.push({
        id: randomFileId(prefix),
        name: renamed,
        origName: file.name,
        mime: file.type || 'application/octet-stream',
        size: file.size,
        blob: file,
        revision: kind === 'attachment' ? (state.editorRevision || 'Rev. A') : '',
        revisionId: kind === 'attachment' ? (state.editorRevisionId || '') : '',
        archived: false,
        isNew: true,
        driveFileId: null,
        createdAt: new Date().toISOString()
      });

      if (kind === 'attachment' && /\.3mf$/i.test(file.name)) {
        await autoExtractFrom3MF(file);
      } else if (kind === 'attachment' && isF3DFile(file.name)) {
        await autoExtractFromF3D(file);
      }
    }
    setEditorDirty(true);
    recomputeEditorFilenames();
    showToast(kind === 'asset' ? 'Documenti aggiunti alla cartella progetto.' : 'File 3D/CAD aggiunti alla cartella progetto.', 'success');
  }

  function renderEditorPhotos() {
    const container = $('editor-photo-list');
    container.innerHTML = '';
    updateMediaTabCounts();

    for (const ph of state.editorPhotos) {
      const item = document.createElement('div');
      item.className = 'photo-item' + (ph.isCover ? ' is-cover' : '');
      item.title = ph.name;

      const img = document.createElement('img');
      img.src = ph.url || '';
      img.alt = ph.name;
      img.addEventListener('click', () => { if (ph.url) openLightbox(ph.url); });
      item.appendChild(img);

      if (ph.isCover) {
        const tag = document.createElement('span');
        tag.className = 'photo-cover-tag';
        tag.textContent = 'Copertina';
        item.appendChild(tag);
      }

      const actions = document.createElement('div');
      actions.className = 'photo-actions';

      if (!ph.isCover) {
        const btnCov = document.createElement('button');
        btnCov.type = 'button';
        btnCov.textContent = 'Copertina';
        btnCov.addEventListener('click', () => {
          const covAt = new Date().toISOString();
          state.editorPhotos.forEach((p) => { p.isCover = (p.id === ph.id); if (p.isCover) p.coverAt = covAt; });
          setEditorDirty(true);
          renderEditorPhotos();
        });
        actions.appendChild(btnCov);
      }

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'del-btn';
      btnDel.textContent = 'Elimina';
      btnDel.addEventListener('click', () => {
        state.editorPhotos = state.editorPhotos.filter((p) => p.id !== ph.id);
        if (!ph.isNew) {
          state.deletedFileIds.push(ph.id);
          const dSegP = getCurrentEditorDriveSegments(); state.deletedFileMeta.push({ itemId: ph.id, driveFileId: ph.driveFileId || '', brandFolder: ph.driveBrandFolder || dSegP.brandFolder, modelFolder: ph.driveModelFolder || dSegP.modelFolder, projectFolder: ph.driveProjectFolder || dSegP.projectFolder, kind: 'photo', subfolder: 'Foto', name: ph.origName || ph.name, partId: state.editingPartId || '' });
        }
        if (ph.isCover && state.editorPhotos.length > 0) {
          state.editorPhotos[0].isCover = true;
          state.editorPhotos[0].coverAt = new Date().toISOString();
        }
        setEditorDirty(true);
        recomputeEditorFilenames();
        renderEditorPhotos();
      });
      actions.appendChild(btnDel);

      item.appendChild(actions);
      container.appendChild(item);
    }
  }

  function renderEditorFileList(kind, items, container) {
    container.innerHTML = '';
    let renderList = items.slice();

    if (kind === 'attachment') {
      const archivedCnt = items.filter((a) => a.archived).length;
      const activeCnt = items.length - archivedCnt;
      const bar = $('attach-archive-bar');
      if (bar) {
        bar.classList.toggle('hidden', archivedCnt === 0);
        $('attach-rev-summary').textContent = `${activeCnt} attivi · ${archivedCnt} archiviati`;
      }
      if (!state.showArchivedFiles) {
        renderList = renderList.filter((a) => !a.archived);
      }
      renderList.sort((a, b) => (a.archived ? 1 : 0) - (b.archived ? 1 : 0));
    }

    for (const item of renderList) {
      const row = document.createElement('div');
      row.className = 'attach-item' + (kind === 'attachment' ? (item.archived ? ' is-archived-rev' : ' is-active-rev') : '');

      const info = document.createElement('div');
      info.className = 'attach-info';

      if (kind === 'attachment') {
        const headRow = document.createElement('div');
        headRow.className = 'attach-head-row';
        const revTag = document.createElement('span');
        revTag.className = 'rev-pill';
        revTag.textContent = item.revision || state.editorRevision || 'Rev. A';
        const stTag = document.createElement('span');
        stTag.className = 'rev-status-pill ' + (item.archived ? 'archived' : 'active');
        stTag.textContent = item.archived ? 'Archiviato' : 'Attivo';
        headRow.append(revTag, stTag);
        info.appendChild(headRow);
      }

      const nameEl = document.createElement('span');
      nameEl.className = 'attach-name';
      nameEl.title = item.name;
      nameEl.textContent = item.name;
      const metaEl = document.createElement('span');
      metaEl.className = 'attach-meta';
      metaEl.textContent = formatBytes(item.size) + (item.driveFileId ? ' · Su Drive' : ' · Locale');
      info.append(nameEl, metaEl);

      const btns = document.createElement('div');
      btns.style.display = 'flex';
      btns.style.gap = '4px';
      btns.style.flexWrap = 'wrap';

      if (kind === 'attachment') {
        const btnRevToggle = document.createElement('button');
        btnRevToggle.type = 'button';
        btnRevToggle.className = 'btn btn-xs';
        btnRevToggle.textContent = item.archived ? 'Attiva' : 'Archivia';
        btnRevToggle.title = item.archived ? `Imposta come file ATTIVO per ${state.editorRevision}` : 'Marca questo file come superato/archiviato';
        btnRevToggle.addEventListener('click', () => {
          if (item.archived) {
            item.archived = false;
            item.revision = state.editorRevision || 'Rev. A';
          } else {
            item.archived = true;
          }
          setEditorDirty(true);
          renderEditorFileList('attachment', state.editorAttachments, $('editor-attach-list'));
          renderRevisionComparison();
        });
        btns.appendChild(btnRevToggle);
      }

      if (is3DPreviewable(item.name)) {
        const btn3d = document.createElement('button');
        btn3d.type = 'button';
        btn3d.className = 'btn btn-xs btn-copper';
        btn3d.textContent = '3D';
        btn3d.title = 'Apri Anteprima 3D interattiva';
        btn3d.addEventListener('click', async () => {
          if (item.blob) await open3DViewerForBlob(item.blob, item.name, state.editingPartId || $('f-id').value.trim());
          else await open3DViewerForFileId(item.id, item.name, state.editingPartId || $('f-id').value.trim());
        });
        btns.appendChild(btn3d);
      } else if (isF3DFile(item.name)) {
        const btnF3 = document.createElement('button');
        btnF3.type = 'button';
        btnF3.className = 'btn btn-xs';
        btnF3.textContent = 'Anteprima F3D';
        btnF3.title = 'Mostra immagine di anteprima integrata nel file Fusion 360';
        btnF3.addEventListener('click', async () => {
          if (item.blob) await openF3DPreviewForBlob(item.blob, item.name);
          else await openF3DPreviewForFileId(item.id, item.name);
        });
        btns.appendChild(btnF3);
      }

      const btnDl = document.createElement('button');
      btnDl.type = 'button';
      btnDl.className = 'btn btn-xs';
      btnDl.textContent = 'Scarica';
      btnDl.addEventListener('click', async () => {
        let blob = item.blob;
        if (!blob) {
          const rec = await PartDB.getFile(item.id);
          blob = rec && rec.blob;
        }
        if (!blob) { showToast('File non presente in locale. Esegui Sync Drive.', 'error'); return; }
        downloadAssetFile({ name: item.name, blob });
      });

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn btn-xs btn-danger';
      btnDel.textContent = '×';
      btnDel.title = 'Rimuovi';
      btnDel.addEventListener('click', () => {
        if (kind === 'asset') state.editorAssets = state.editorAssets.filter((a) => a.id !== item.id);
        else state.editorAttachments = state.editorAttachments.filter((a) => a.id !== item.id);
        if (!item.isNew) {
          state.deletedFileIds.push(item.id);
          const dSegA = getCurrentEditorDriveSegments(); state.deletedFileMeta.push({ itemId: item.id, driveFileId: item.driveFileId || '', brandFolder: item.driveBrandFolder || dSegA.brandFolder, modelFolder: item.driveModelFolder || dSegA.modelFolder, projectFolder: item.driveProjectFolder || dSegA.projectFolder, kind, subfolder: DriveSync.getSubfolderForKind(kind), name: item.origName || item.name, partId: state.editingPartId || '' });
        }
        setEditorDirty(true);
        recomputeEditorFilenames();
      });

      btns.append(btnDl, btnDel);
      row.append(info, btns);
      container.appendChild(row);
    }
  }

  async function saveEditorForm(e, openNextAfterSave = false) {
    if (e) e.preventDefault();
    if (state.savingEditor) return;
    const name = $('f-name').value.trim();
    const brand = brandCombo.getValue();
    const model = modelCombo.getValue();
    const recommendedMaterial = materialCombo.getValue();

    if (!name || !brand) {
      showToast('Compila almeno Denominazione Articolo e Marca.', 'error');
      return;
    }

    state.savingEditor = true;
    try {
    await ensureBrandModelMaterialInTaxonomy(brand, model, recommendedMaterial);

    let id = $('f-id').value.trim();
    if (!state.editingPartId) {
      // Resta il codice mostrato nella scheda, se nel frattempo è rimasto libero
      const fresco = generateReadablePartId(brand, model);
      const prefisso = (x) => x.split('-').slice(0, -1).join('-');
      if (!id || prefisso(id) !== prefisso(fresco) || await PartDB.getPart(id)) id = fresco;
      while (await PartDB.getPart(id)) { state.codiciChiusi.add(id); id = generateReadablePartId(brand, model); }
      $('f-id').value = id;
    }

    let oldId = state.editingPartId;
    let existing = oldId ? await PartDB.getPart(oldId) : null;
    // Il codice è cambiato su un altro dispositivo mentre la scheda era aperta: si salva su quello nuovo
    if (existing && existing.deleted && existing.movedTo) {
      const spostata = await PartDB.getPart(existing.movedTo);
      if (spostata && !spostata.deleted) {
        if (id === oldId) { id = spostata.id; $('f-id').value = id; }
        oldId = spostata.id;
        state.editingPartId = oldId;
        existing = spostata;
      }
    }

    recomputeEditorFilenames();

    const now = new Date().toISOString();

    const targetSegs = DriveSync.getProjectPathSegments({ id, name, brand, model });
    const oldSegs = existing ? DriveSync.getProjectPathSegments(existing) : targetSegs;
    const filesToSaveBatch = [];
    const existingIdsToFetch = [];

    const allEditorItems = [
      ...state.editorPhotos.map((item) => ({ item, kind: 'photo' })),
      ...state.editorAttachments.map((item) => ({ item, kind: 'attachment' })),
      ...state.editorAssets.map((item) => ({ item, kind: 'asset' }))
    ];

    for (const { item, kind } of allEditorItems) {
      if (item.isNew && item.blob) {
        filesToSaveBatch.push({
          id: item.id, partId: id, kind, name: item.name, mime: item.mime,
          size: item.size, blob: item.blob, driveFileId: null,
          revisionId: kind === 'attachment' ? (item.revisionId || '') : '',
          revision: kind === 'attachment' ? (item.revision || '') : '',
          driveBrandFolder: targetSegs.brandFolder,
          driveModelFolder: targetSegs.modelFolder,
          driveProjectFolder: targetSegs.projectFolder,
          createdAt: item.createdAt || now
        });
        if (kind === 'photo' && item.url) state.photoUrlCache.set(item.id, item.url);
      } else {
        const needsCheck =
          item.name !== item.origName ||
          (oldId && oldId !== id) ||
          (item.driveBrandFolder && item.driveBrandFolder !== targetSegs.brandFolder) ||
          (item.driveModelFolder && item.driveModelFolder !== targetSegs.modelFolder) ||
          (item.driveProjectFolder && item.driveProjectFolder !== targetSegs.projectFolder);
        if (needsCheck) existingIdsToFetch.push(item.id);
      }
    }

    if (existingIdsToFetch.length > 0) {
      const existingRecs = await PartDB.getFilesBatch(existingIdsToFetch);
      for (const { item, kind } of allEditorItems) {
        if (item.isNew) continue;
        const rec = existingRecs.get(item.id);
        if (!rec) continue;
        const folderMoved =
          (rec.driveBrandFolder && rec.driveBrandFolder !== targetSegs.brandFolder) ||
          (rec.driveModelFolder && rec.driveModelFolder !== targetSegs.modelFolder) ||
          (rec.driveProjectFolder && rec.driveProjectFolder !== targetSegs.projectFolder);
        if (rec.name !== item.name || rec.partId !== id || rec.kind !== kind || folderMoved) {
          if (rec.driveFileId || rec.name) {
            state.deletedFileMeta.push({
              itemId: rec.id || item.id,
              driveFileId: rec.driveFileId || '',
              brandFolder: rec.driveBrandFolder || oldSegs.brandFolder,
              modelFolder: rec.driveModelFolder || oldSegs.modelFolder,
              projectFolder: rec.driveProjectFolder || oldSegs.projectFolder,
              kind: rec.kind || kind,
              subfolder: DriveSync.getSubfolderForKind(rec.kind || kind),
              name: rec.name,
              partId: rec.partId || oldId || id
            });
          }
          rec.name = item.name;
          rec.partId = id;
          rec.kind = kind;
          rec.driveFileId = null;
          rec.driveBrandFolder = targetSegs.brandFolder;
          rec.driveModelFolder = targetSegs.modelFolder;
          rec.driveProjectFolder = targetSegs.projectFolder;
          item.driveFileId = null;
          item.driveBrandFolder = targetSegs.brandFolder;
          item.driveModelFolder = targetSegs.modelFolder;
          item.driveProjectFolder = targetSegs.projectFolder;
          filesToSaveBatch.push(rec);
        }
      }
    }

    normalizePrintTimeInputs();
    if (filesToSaveBatch.length > 0) await PartDB.saveFilesBatch(filesToSaveBatch);

    if (state.deletedFileIds.length > 0) {
      await PartDB.deleteFilesBatch(state.deletedFileIds);
      for (const delId of state.deletedFileIds) {
        if (state.photoUrlCache.has(delId)) {
          URL.revokeObjectURL(state.photoUrlCache.get(delId));
          state.photoUrlCache.delete(delId);
        }
      }
    }
    if (state.deletedFileMeta.length > 0) {
      await queueDriveFileDeletions(state.deletedFileMeta);
    }

    // Safe Part ID migration: strip local refs from oldId so DriveSync never wipes blobs now owned by the new id!
    if (oldId && oldId !== id) {
      const oldRec = await PartDB.getPart(oldId);
      if (oldRec) {
        const oSegs = DriveSync.getProjectPathSegments(oldRec);
        const oldDriveFiles = [
          ...(oldRec.photos || []).map((r) => ({ driveFileId: r.driveFileId || '', brandFolder: r.driveBrandFolder || oSegs.brandFolder, modelFolder: r.driveModelFolder || oSegs.modelFolder, projectFolder: r.driveProjectFolder || oSegs.projectFolder, kind: 'photo', subfolder: 'Foto', name: r.name, partId: oldId })),
          ...(oldRec.attachments || []).map((r) => ({ driveFileId: r.driveFileId || '', brandFolder: r.driveBrandFolder || oSegs.brandFolder, modelFolder: r.driveModelFolder || oSegs.modelFolder, projectFolder: r.driveProjectFolder || oSegs.projectFolder, kind: 'attachment', subfolder: 'File', name: r.name, partId: oldId })),
          ...(oldRec.assets || []).map((r) => ({ driveFileId: r.driveFileId || '', brandFolder: r.driveBrandFolder || oSegs.brandFolder, modelFolder: r.driveModelFolder || oSegs.modelFolder, projectFolder: r.driveProjectFolder || oSegs.projectFolder, kind: 'asset', subfolder: 'Asset', name: r.name, partId: oldId }))
        ];
        if (oldDriveFiles.length > 0) await queueDriveFileDeletions(oldDriveFiles);
        oldRec.photos = [];
        oldRec.attachments = [];
        oldRec.assets = [];
        oldRec.deleted = true;
        oldRec.movedTo = id; // ordini, Kit e preventivi seguono la scheda
        oldRec.driveCleaned = false;
        delete oldRec.undoPendingUntil;
        oldRec.updatedAt = now;
        oldRec.updatedBy = state.settings.operatorName || 'Operatore';
        await PartDB.savePart(oldRec);
      }
    }

    if (!$('f-anche-nuovo').classList.contains('hidden') && ancheMarca.getValue()) await aggiungiAnche();
    const printTimeMinutes = parseEditorPrintMinutes();
    const printTime = formatPrintTime(printTimeMinutes);
    const cleanAutodesk = sanitizeExternalUrl($('f-autodesk').value);
    const cleanLink3mf = sanitizeExternalUrl($('f-link3mf').value);

    const parseNonNegFloat = (raw) => {
      const s = String(raw ?? '').trim();
      if (!s) return '';
      const v = parseFloat(s.replace(',', '.'));
      return Number.isFinite(v) ? Math.max(0, v) : '';
    };

    const partRecord = {
      id,
      revision: state.editorRevision || 'Rev. A',
      revisionId: state.editorRevisionId || '',
      revisionHistory: state.editorRevisionHistory.slice(),
      name,
      brand,
      model,
      recommendedMaterial,
      material: recommendedMaterial,
      compat: ATT.pulisci(state.editorCompat, brand, model),
      printTimeMinutes,
      printTime,
      ...leggiPiatto(),
      misure: state.editorMisure || '',
      status: $('f-status').value,
      autodeskUrl: cleanAutodesk,
      link3mf: cleanLink3mf,
      weight: parseNonNegFloat($('f-weight').value),
      dimensions: $('f-dimensions').value.trim(),
      filamentId: $('f-filament-id').value || '',
      filamentCode: (findFilamentById($('f-filament-id').value) || {}).code || '',
      printerId: $('f-printer-id').value || '',
      printerName: (findPrinterById($('f-printer-id').value) || {}).name || '',
      cost: parseNonNegFloat($('f-cost').value),
      powerKwh: parseNonNegFloat($('f-power-kwh').value),
      powerCost: parseNonNegFloat($('f-power-cost').value),
      wearCost: parseNonNegFloat($('f-wear-cost').value),
      hardwareCost: parseNonNegFloat($('f-hardware-cost').value),
      laborCost: parseNonNegFloat($('f-labor-cost').value),
      price: parseNonNegFloat($('f-price').value),
      stock: $('f-stock').value !== '' ? Math.max(0, parseInt($('f-stock').value, 10)) : '',
      stockMin: $('f-stock-min').value !== '' ? Math.max(0, parseInt($('f-stock-min').value, 10)) : '',
      stockLocation: $('f-stock-loc').value.trim(),
      notes: $('f-notes').value.trim(),
      clientNotes: $('f-client-notes').value.trim(),
      photos: state.editorPhotos.map((p) => ({
        id: p.id, name: p.name, mime: p.mime, size: p.size,
        isCover: !!p.isCover, coverAt: p.coverAt || undefined, driveFileId: p.driveFileId || null,
        driveBrandFolder: p.driveBrandFolder || targetSegs.brandFolder,
        driveModelFolder: p.driveModelFolder || targetSegs.modelFolder,
        driveProjectFolder: p.driveProjectFolder || targetSegs.projectFolder,
        createdAt: p.createdAt || now
      })),
      attachments: state.editorAttachments.map((a) => ({
        id: a.id, name: a.name, mime: a.mime, size: a.size,
        revision: a.revision || state.editorRevision || 'Rev. A',
        revisionId: a.revisionId || undefined,
        archived: !!a.archived,
        driveFileId: a.driveFileId || null,
        driveBrandFolder: a.driveBrandFolder || targetSegs.brandFolder,
        driveModelFolder: a.driveModelFolder || targetSegs.modelFolder,
        driveProjectFolder: a.driveProjectFolder || targetSegs.projectFolder,
        createdAt: a.createdAt || now
      })),
      assets: state.editorAssets.map((a) => ({
        id: a.id, name: a.name, mime: a.mime, size: a.size,
        driveFileId: a.driveFileId || null,
        driveBrandFolder: a.driveBrandFolder || targetSegs.brandFolder,
        driveModelFolder: a.driveModelFolder || targetSegs.modelFolder,
        driveProjectFolder: a.driveProjectFolder || targetSegs.projectFolder,
        createdAt: a.createdAt || now
      })),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      updatedBy: state.settings.operatorName || 'Operatore',
      deleted: false,
      driveCleaned: false
    };
    if (existing && state.editorBase) {
      const ora = fotografaScheda();
      const base = state.editorBase;
      for (const [k, caselle] of Object.entries(CAMPI_SCHEDA)) {
        if (caselle.every((c) => ora[c] === base[c]) && existing[k] !== undefined) partRecord[k] = existing[k];
      }
      // Foto e file arrivati da un altro dispositivo mentre la scheda era aperta
      const tolti = new Set(state.deletedFileIds);
      for (const k of ['photos', 'attachments', 'assets']) {
        const presenti = new Set(partRecord[k].map((x) => x.id));
        for (const x of existing[k] || []) {
          if (x && x.id && !presenti.has(x.id) && !base.file.has(x.id) && !tolti.has(x.id)) partRecord[k].push(x);
        }
      }
    }
    // Campi aggiunti da una versione più recente su un altro dispositivo: non si perdono salvando da qui
    if (existing) {
      const lasciati = ['machineCost', 'undoPendingUntil', 'movedTo'];
      for (const k of Object.keys(existing)) if (!(k in partRecord) && !lasciati.includes(k)) partRecord[k] = existing[k];
    }
    if (existing) {
      const scritta = partRecord.stock;
      partRecord.stock = existing.stock ?? '';
      partRecord.stockUpdatedAt = existing.stockUpdatedAt || existing.updatedAt || now;
      if (existing.mov) partRecord.mov = existing.mov;
      if (String(partRecord.stock) !== String(scritta)) {
        PVMovimenti.imposta(partRecord, 'ricambio', scritta, { w: 'Corretta nella scheda', o: firmaMovimento() });
      }
    } else {
      partRecord.stockUpdatedAt = now;
    }
    // v9.3.2: tombstone per i file eliminati (impediscono che una sync li riporti in vita)
    {
      const prevTomb = (existing && existing.id === id) ? existing : { tombstones: (existing && existing.tombstones) || [] };
      const tombs = SyncMerge.addTombstones(prevTomb, state.deletedFileIds, 'file', now);
      if (tombs.length) partRecord.tombstones = tombs;
      if (existing && Array.isArray(existing.revisionRelabels) && existing.revisionRelabels.length) {
        partRecord.revisionRelabels = existing.revisionRelabels.slice();
      }
    }

    await PartDB.savePart(partRecord);
    if (oldId && oldId !== id) {
      state.parts = state.parts.filter((p) => p.id !== oldId);
      state.codiciChiusi.add(oldId);
      await riallineaCodiciSpostati(await PartDB.getAllParts(true));
    }
    const existIdx = state.parts.findIndex((p) => p.id === id);
    if (existIdx >= 0) state.parts[existIdx] = partRecord;
    else state.parts.unshift(partRecord);

    setEditorDirty(false);
    if (!openNextAfterSave) closeModal('editor-modal');
    await reloadData({ skipPartsQuery: true });
    markPendingSync();
    showToast(`Scheda ${id} (${partRecord.revision}) salvata.`, 'success');
    if (openNextAfterSave) {
      state.savingEditor = false;
      await openEditor(null);
    }
    } finally {
      state.savingEditor = false;
    }
  }

  async function deleteCurrentPart() {
    if (!state.editingPartId) return;
    await deletePartById(state.editingPartId, { fromEditor: true });
  }

  async function deletePartById(targetId, { fromEditor = false } = {}) {
    if (!targetId) return false;
    const partObj = await PartDB.getPart(targetId);
    const mediaTotal = partObj
      ? (partObj.photos || []).length + (partObj.attachments || []).length + (partObj.assets || []).length
      : 0;

    const aperti = getActiveQueueJobs().filter((j) => j.partId === targetId && j.status !== 'Completato');
    const avvisoOrdini = aperti.length === 0 ? ''
      : aperti.length === 1 ? `\n\nC'è un ordine ancora aperto con questo ricambio${aperti[0].client ? ` (${aperti[0].client})` : ''}: resterà negli Ordini, ma senza scheda.`
      : `\n\nCi sono ${aperti.length} ordini ancora aperti con questo ricambio: resteranno negli Ordini, ma senza scheda.`;
    const ok = await showConfirm({
      title: 'Elimina Scheda e File su Drive',
      message: (mediaTotal > 0
        ? `Eliminare la scheda ${targetId} insieme ai suoi ${mediaTotal} file associati (verranno rimossi automaticamente anche da Google Drive)?`
        : `Eliminare la scheda ${targetId} (verrà rimossa anche dal catalogo su Google Drive)?`) + avvisoOrdini,
      okText: 'Elimina Tutto',
      danger: true
    });
    if (!ok) return;

    if (partObj) {
      partObj.deleted = true;
      partObj.driveCleaned = false;
      partObj.undoPendingUntil = Date.now() + 7000;
      partObj.updatedAt = new Date().toISOString();
      partObj.updatedBy = state.settings.operatorName || 'Operatore';
      await PartDB.savePart(partObj);
    } else {
      await PartDB.softDeletePart(targetId, state.settings.operatorName);
    }

    setEditorDirty(false);
    closeModal('editor-modal');
    state.settings.hasPendingSync = true;
    await Platform.setStorage('settings', state.settings);
    updateSyncStatusUI();
    await reloadData();

    scheduleAutoSyncPush(7400);

    showToast(`Scheda ${targetId} eliminata (pulizia Drive tra 7s).`, 'info', {
      label: 'Annulla',
      onClick: async () => {
        if (state.autoPushTimer) {
          clearTimeout(state.autoPushTimer);
          state.autoPushTimer = null;
        }
        const rec = await PartDB.getPart(targetId);
        if (rec) {
          rec.deleted = false;
          delete rec.undoPendingUntil;
          rec.updatedAt = new Date().toISOString();
          rec.updatedBy = state.settings.operatorName || 'Operatore';
          await PartDB.savePart(rec);
        }
        await markPendingSync();
        await reloadData();
        showToast(`Scheda ${targetId} e relativi file ripristinati!`, 'success');
      }
    });
  }

  // ---------- Client View, Print PDF & WhatsApp ----------

  // ---------- CATALOG QUICK-DETAIL SIDE PANEL (v9.3.21) ----------
  function closeCatalogDetailPanel() {
    state.selectedCatalogPartId = null;
    const panel = $('catalog-detail-panel');
    const layout = $('catalog-shelf-layout');
    if (panel) { panel.classList.add('hidden'); panel.innerHTML = ''; }
    if (layout) layout.classList.remove('has-detail');
    if ($('catalog-grid')) {
      $('catalog-grid').querySelectorAll('article.part-card.is-detail-active').forEach((c) => c.classList.remove('is-detail-active'));
    }
  }

  function renderCatalogDetailPanel(partId) {
    const panel = $('catalog-detail-panel');
    const layout = $('catalog-shelf-layout');
    if (!panel || !layout || state.clientMode) return;
    const part = state.parts.find((p) => p.id === partId);
    if (!part) { closeCatalogDetailPanel(); return; }

    state.selectedCatalogPartId = part.id;
    panel.classList.remove('hidden');
    layout.classList.add('has-detail');

    if ($('catalog-grid')) {
      $('catalog-grid').querySelectorAll('article.part-card').forEach((c) => {
        c.classList.toggle('is-detail-active', c.dataset.partId === part.id);
      });
    }

    const mat = getPartMaterial(part);
    const ptStr = tempoPezzo(part);
    const totCost = getPartTotalProductionCost(part);
    const priceNum = part.price !== '' && part.price !== null && !isNaN(Number(part.price)) ? Number(part.price) : null;
    const marginNum = priceNum !== null && totCost !== null ? Number((priceNum - totCost).toFixed(2)) : null;
    const ref3D = getFirst3DFileRef(part);
    const refF3d = getPartF3DRef(part);
    const linkedFil = findFilamentById(part.filamentId);
    const safeCad = sanitizeExternalUrl(part.autodeskUrl);
    const safe3mf = sanitizeExternalUrl(part.link3mf);
    const stkVal = parseInt(part.stock || 0, 10) || 0;
    const low = isPartLowStock(part);
    const coverRef = getCoverPhotoRef(part);

    const hasBambu3mf = !!(ref3D && window.PVBambuBridge && typeof window.PVBambuBridge.launchPart3mf === 'function');

    panel.innerHTML = `
      <div class="cat-dp-head">
        <div class="cat-dp-head-ids">
          <span class="id-pill" data-dp-act="copy-code" title="Copia codice">${escapeHtml(part.id)}</span>
          ${part.revision ? `<span class="rev-pill">${escapeHtml(part.revision)}</span>` : ''}
          <span class="${statusBadgeClass(part.status)}">${escapeHtml(displayProjectStatus(part.status))}</span>
        </div>
        <button type="button" class="btn btn-xs btn-ghost" data-dp-act="close" title="Chiudi pannello (Esc)">✕</button>
      </div>

      <div class="cat-dp-media" id="cat-dp-media-box">
        ${coverRef ? `<img id="cat-dp-cover-img" alt="${escapeHtml(part.name)}">` : `<div class="cat-dp-no-photo">Nessuna foto</div>`}
        ${ref3D ? `<button type="button" class="card-3d-pill cat-dp-3d-btn" data-dp-act="view-3d">Anteprima 3D</button>` : ''}
      </div>

      <div class="cat-dp-title-block">
        <div class="cat-dp-brand">${escapeHtml(part.model ? `${part.brand} · ${part.model}` : (part.brand || 'Generico'))}</div>
        <h3 class="cat-dp-title">${escapeHtml(part.name)}</h3>
        ${ATT.altri(part).length ? `<p class="cat-dp-anche">Va bene anche per ${escapeHtml(ATT.testo(ATT.altri(part)))}</p>` : ''}
      </div>

      <div class="cat-dp-econ-grid">
        <div class="cat-dp-econ-cell">
          <span>Prezzo</span>
          <strong>${priceNum !== null ? escapeHtml(formatMoney(priceNum)) : 'Su richiesta'}</strong>
        </div>
        <div class="cat-dp-econ-cell">
          <span>Costo prod.</span>
          <strong>${totCost !== null ? escapeHtml(formatMoney(totCost)) : '—'}</strong>
        </div>
        <div class="cat-dp-econ-cell">
          <span>Margine</span>
          <strong class="${marginNum !== null && marginNum >= 0 ? 'is-pos' : ''}">${marginNum !== null ? escapeHtml(formatMoney(marginNum)) : '—'}</strong>
        </div>
      </div>

      <div class="cat-dp-stock-box${low ? ' is-low' : ''}">
        <button type="button" class="cat-dp-stock-apri" data-dp-act="movimenti" title="Carichi e scarichi">
          <span class="cat-dp-stock-lbl">${low ? 'Sotto scorta' : 'Giacenza magazzino'}</span>
          <small>${part.stockLocation ? `Posizione: ${escapeHtml(part.stockLocation)}` : 'Scaffale officina'}</small>
          <span class="cat-dp-stock-mov">Movimenti</span>
        </button>
        <div class="stock-stepper">
          <button type="button" class="stock-step-btn" data-dp-act="stock-dec" aria-label="Riduci stock">−</button>
          <span class="stock-qty-val">${stkVal}</span>
          <button type="button" class="stock-step-btn" data-dp-act="stock-inc" aria-label="Aumenta stock">+</button>
        </div>
      </div>

      <div class="cat-dp-primary-actions">
        <button type="button" class="btn btn-sm btn-primary" data-dp-act="edit">Modifica scheda</button>
        <button type="button" class="btn btn-sm btn-copper" data-dp-act="add-queue">+ Metti in coda</button>
      </div>

      ${hasBambu3mf ? `
        <button type="button" class="btn btn-sm cat-dp-bambu-btn" data-dp-act="open-bambu">
          Apri in Bambu Studio
        </button>` : ''}

      <div class="cat-dp-specs-box">
        ${mat ? `<div class="cat-dp-spec-row"><span>Materiale</span><strong>${escapeHtml(mat)}</strong></div>` : ''}
        ${ptStr ? `<div class="cat-dp-spec-row"><span>Tempo stampa</span><strong>${escapeHtml(ptStr)}</strong></div>` : ''}
        ${testoPiatto(part) ? `<div class="cat-dp-spec-row"><span>Piatto pieno</span><strong>${escapeHtml(testoPiatto(part))}</strong></div>` : ''}
        ${part.weight !== '' && part.weight !== null && part.weight !== undefined ? `<div class="cat-dp-spec-row"><span>Peso</span><strong>${escapeHtml(String(part.weight))} g</strong></div>` : ''}
        ${part.dimensions ? `<div class="cat-dp-spec-row"><span>Dimensioni</span><strong>${escapeHtml(part.dimensions)}</strong></div>` : ''}
        ${linkedFil ? `<div class="cat-dp-spec-row"><span>Filamento</span><button type="button" class="filament-chip clickable-fil" data-dp-act="open-filament" data-fil-id="${escapeHtml(linkedFil.id)}"><span class="spool-swatch-sm" style="background:${escapeHtml(linkedFil.colorHex || '#6b7280')}"></span><span>${escapeHtml(linkedFil.code)} · ${escapeHtml(linkedFil.location || '')}</span></button></div>` : ''}
      </div>

      ${(safeCad || safe3mf || refF3d) ? `
        <div class="cat-dp-links">
          ${safeCad ? `<a class="btn btn-xs" href="${escapeHtml(safeCad)}" target="_blank" rel="noopener noreferrer">CAD ↗</a>` : ''}
          ${safe3mf ? `<a class="btn btn-xs" href="${escapeHtml(safe3mf)}" target="_blank" rel="noopener noreferrer">3MF ↗</a>` : ''}
          ${refF3d ? `<button type="button" class="btn btn-xs" data-dp-act="view-f3d">Anteprima F3D</button>` : ''}
        </div>` : ''}

      ${part.notes ? `<div class="cat-dp-notes"><strong>Note tecniche</strong><p>${escapeHtml(part.notes)}</p></div>` : ''}

      <div class="cat-dp-foot-tools">
        <button type="button" class="btn btn-xs" data-dp-act="print-qr">Etichetta QR</button>
        <button type="button" class="btn btn-xs" data-dp-act="client-view">Scheda Cliente</button>
        <button type="button" class="btn btn-xs btn-ghost" data-dp-act="summary">Riepilogo completo</button>
      </div>
    `;

    if (coverRef) {
      getPhotoUrl(coverRef.id).then((url) => {
        const im = $('cat-dp-cover-img');
        if (url && im && im.isConnected && state.selectedCatalogPartId === part.id) im.src = url;
      });
    }

    panel.querySelectorAll('[data-dp-act]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const act = btn.dataset.dpAct;
        if (act === 'close') closeCatalogDetailPanel();
        else if (act === 'copy-code') {
          try { await navigator.clipboard.writeText(part.id); showToast(`Codice ${part.id} copiato!`, 'success'); } catch {}
        } else if (act === 'stock-inc') await adjustPartStock(part.id, 1);
        else if (act === 'stock-dec') await adjustPartStock(part.id, -1);
        else if (act === 'movimenti') window.PVMagazzino.apriMovimenti('ricambio', part.id);
        else if (act === 'edit') openEditor(part.id);
        else if (act === 'add-queue') openQueueModal(null, part.id);
        else if (act === 'print-qr') printWarehouseQrLabels([part]);
        else if (act === 'client-view') openClientModal(part.id);
        else if (act === 'summary') openPartSummaryModal(part.id);
        else if (act === 'view-3d' && ref3D) await open3DViewerForFileId(ref3D.id, ref3D.name, part.id);
        else if (act === 'view-f3d' && refF3d) await openF3DPreviewForFileId(refF3d.id, refF3d.name);
        else if (act === 'open-filament') openFilamentDetailFromCatalog(btn.dataset.filId || part.filamentId);
        else if (act === 'open-bambu' && ref3D && window.PVBambuBridge) {
          await window.PVBambuBridge.launchPart3mf(part.id, ref3D);
        }
      });
    });
  }

  // v9.3.22: funzione mancante, il pulsante del filamento nel pannello rapido dava errore
  function openFilamentDetailFromCatalog(filId) {
    const g = getFilamentGroupOf(filId);
    if (!g) { showToast('Filamento non trovato in magazzino.', 'info'); return; }
    switchView('filaments');
    openFilamentDetail(g.key);
  }

  // ---------- 4-TAB EDITOR CONTROLLER (v9.3.21) ----------
  function switchEditorTab(tabName) {
    const valid = ['general', 'print', 'files', 'stock'].includes(tabName) ? tabName : 'general';
    state.editorActiveTab = valid;
    const split = $('editor-split-root');
    if (split) split.dataset.edActiveTab = valid;
    const bar = $('editor-main-tabs');
    if (bar) {
      bar.querySelectorAll('[data-edtab]').forEach((b) => {
        const isAct = b.dataset.edtab === valid;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-selected', isAct ? 'true' : 'false');
      });
    }
    if (valid === 'general' && typeof switchMediaDockTab === 'function') {
      switchMediaDockTab('photo');
    } else if (valid === 'files' && typeof switchMediaDockTab === 'function') {
      switchMediaDockTab('attachment');
    }
  }

  async function openPartSummaryModal(partId) {
    const part = state.parts.find((p) => p.id === partId);
    if (!part) return;
    state.currentSummaryPartId = part.id;

    $('psm-id').textContent = part.id;
    $('psm-rev').textContent = part.revision || 'Rev. A';
    $('psm-name').textContent = part.name || part.id;
    $('psm-brand-model').textContent = part.model ? `${part.brand} · ${part.model}` : (part.brand || '');
    $('psm-anche').textContent = ATT.altri(part).length ? `Va bene anche per ${ATT.testo(ATT.altri(part))}` : '';
    $('psm-anche').classList.toggle('hidden', !ATT.altri(part).length);

    const statusWrap = $('psm-status-wrap');
    statusWrap.innerHTML = '';
    const sb = document.createElement('span');
    sb.className = statusBadgeClass(part.status);
    sb.textContent = displayProjectStatus(part.status);
    statusWrap.appendChild(sb);

    const hasPrice = part.price !== '' && part.price !== null && part.price !== undefined && !isNaN(Number(part.price));
    $('psm-price').textContent = hasPrice ? formatMoney(part.price) : 'Su richiesta';

    const totCost = getPartTotalProductionCost(part);
    if (totCost !== null && totCost > 0 && hasPrice) {
      const margin = Number(part.price) - totCost;
      $('psm-cost-margin').textContent = `${formatMoney(totCost)} · ${margin >= 0 ? '+' : ''}${formatMoney(margin)}`;
    } else if (totCost !== null && totCost > 0) {
      $('psm-cost-margin').textContent = formatMoney(totCost);
    } else {
      $('psm-cost-margin').textContent = '—';
    }

    const curStock = part.stock !== '' && part.stock !== null && part.stock !== undefined ? Number(part.stock) : 0;
    $('psm-stock-val').textContent = String(curStock);

    const setSpecRow = (rowId, valId, val) => {
      const has = val !== '' && val !== null && val !== undefined;
      $(rowId).classList.toggle('hidden', !has);
      if (has) $(valId).textContent = String(val);
    };

    const mat = getPartMaterial(part);
    setSpecRow('psm-row-material', 'psm-spec-material', mat);

    const fil = part.filamentId ? findFilamentById(part.filamentId) : null;
    const filLabel = fil ? `${fil.code} (${fil.model} ${fil.type} ${fil.colorName})` : (part.filamentCode || '');
    setSpecRow('psm-row-filament', 'psm-spec-filament', filLabel);

    const prn = part.printerId ? findPrinterById(part.printerId) : null;
    setSpecRow('psm-row-printer', 'psm-spec-printer', prn ? prn.name : (part.printerName || ''));
    setSpecRow('psm-row-time', 'psm-spec-time', tempoPezzo(part));
    setSpecRow('psm-row-plate', 'psm-spec-plate', testoPiatto(part));
    setSpecRow('psm-row-fallite', 'psm-spec-fallite', testoFallite(part.id));
    setSpecRow('psm-row-misure', 'psm-spec-misure', part.misure && window.PVRicette.ricetta(part.misure.t) ? window.PVRicette.ricetta(part.misure.t).nome : '');

    const hasW = part.weight !== '' && part.weight !== null && part.weight !== undefined;
    setSpecRow('psm-row-weight', 'psm-spec-weight', hasW ? `${part.weight} g` : '');
    setSpecRow('psm-row-dims', 'psm-spec-dims', part.dimensions || '');
    setSpecRow('psm-row-loc', 'psm-spec-loc', part.stockLocation || '');

    const nPh = (part.photos || []).length;
    const nAtt = (part.attachments || []).length;
    const nAss = (part.assets || []).length;
    const filesBits = [
      nPh ? `${nPh} foto` : '',
      nAtt ? `${nAtt} file 3D` : '',
      nAss ? `${nAss} doc` : ''
    ].filter(Boolean).join(' · ');
    setSpecRow('psm-row-files', 'psm-spec-files', filesBits);

    const hasNotes = !!(part.notes && String(part.notes).trim());
    $('psm-notes-box').classList.toggle('hidden', !hasNotes);
    if (hasNotes) $('psm-notes-text').textContent = String(part.notes).trim();

    const descText = String(part.clientNotes || part.description || '').trim();
    $('psm-desc-box').classList.toggle('hidden', !descText);
    if (descText) $('psm-desc-text').textContent = descText;

    // 3D button + Desktop 1-click Bambu Connect / Studio launch
    const ref3D = getFirst3DFileRef(part);
    const btn3d = $('psm-btn-3d');
    btn3d.classList.toggle('hidden', !ref3D);
    btn3d.onclick = ref3D ? () => open3DViewerForFileId(ref3D.id, ref3D.name, part.id) : null;

    const bambuRow = $('psm-bambu-launch-row');
    if (bambuRow) {
      const showDesktop3mf = !!(ref3D && window.PVBambuBridge && window.PVBambuBridge.isDesktop());
      bambuRow.classList.toggle('hidden', !showDesktop3mf);
      if (showDesktop3mf) {
        const bcBtn = $('btn-psm-bambu-connect');
        const bsBtn = $('btn-psm-bambu-studio');
        if (bcBtn) bcBtn.onclick = () => window.PVBambuBridge.launchPart3mf(part.id, 'connect');
        if (bsBtn) bsBtn.onclick = () => window.PVBambuBridge.launchPart3mf(part.id, 'studio');
      }
    }

    // Cover photo & thumbnails using getPhotoUrl()
    const mainImg = $('psm-main-photo');
    const thumbsEl = $('psm-thumbs');
    thumbsEl.innerHTML = '';

    const photoUrls = [];
    for (const ph of part.photos || []) {
      const url = await getPhotoUrl(ph.id);
      if (url) photoUrls.push({ url, isCover: !!ph.isCover, name: ph.name || part.name });
    }
    photoUrls.sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));

    if (photoUrls.length > 0) {
      mainImg.classList.remove('hidden');
      mainImg.src = photoUrls[0].url;
      mainImg.onclick = () => openLightbox(mainImg.src);

      if (photoUrls.length > 1) {
        photoUrls.forEach((item, idx) => {
          const img = document.createElement('img');
          img.src = item.url;
          img.alt = item.name;
          img.className = 'client-thumb' + (idx === 0 ? ' active' : '');
          img.addEventListener('click', () => {
            mainImg.src = item.url;
            mainImg.onclick = () => openLightbox(item.url);
            thumbsEl.querySelectorAll('.client-thumb').forEach((x) => x.classList.toggle('active', x === img));
          });
          thumbsEl.appendChild(img);
        });
      }
    } else {
      mainImg.classList.add('hidden');
      mainImg.removeAttribute('src');
      mainImg.onclick = null;
    }

    openModal('part-summary-modal');
  }

  async function openClientModal(partId) {
    const part = state.parts.find((p) => p.id === partId);
    if (!part) return;
    state.currentClientPart = part;

    if ($('cm-id')) $('cm-id').textContent = part.id;
    $('cm-name').textContent = part.name || 'Prodotto';
    $('cm-brand-model').textContent = part.model ? `${part.brand || ''} · ${part.model}`.trim() : (part.brand || '');
    $('cm-price').textContent = part.price !== '' && part.price !== null ? formatMoney(part.price) : 'Su richiesta';

    const statusWrap = $('cm-status-wrap');
    statusWrap.innerHTML = '';
    const hideWip = state.settings.hideWipInClientMode !== false;
    const isInternalStatus = part.status === 'Da sistemare' || (hideWip && (part.status === 'In revisione' || part.status === 'Bozza' || part.status === 'Prototipo'));
    if (part.status && !isInternalStatus) {
      const sb = document.createElement('span');
      sb.className = statusBadgeClass(part.status);
      sb.textContent = displayProjectStatus(part.status);
      statusWrap.appendChild(sb);
    }

    if ($('cm-row-brand')) $('cm-row-brand').classList.toggle('hidden', !part.brand);
    if ($('cm-spec-brand')) $('cm-spec-brand').textContent = part.brand || '—';

    if ($('cm-row-model')) $('cm-row-model').classList.toggle('hidden', !part.model);
    if (part.model && $('cm-spec-model')) $('cm-spec-model').textContent = part.model;
    $('cm-row-anche').classList.toggle('hidden', !ATT.altri(part).length);
    $('cm-spec-anche').textContent = ATT.testo(ATT.altri(part));

    if ($('cm-row-dims')) $('cm-row-dims').classList.toggle('hidden', !part.dimensions);
    if (part.dimensions && $('cm-spec-dims')) $('cm-spec-dims').textContent = part.dimensions;

    if ($('cm-meta-grid')) {
      const hasAnyMeta = !!(part.brand || part.model || part.dimensions);
      $('cm-meta-grid').classList.toggle('hidden', !hasAnyMeta);
    }

    $('cm-desc-wrap').classList.toggle('hidden', !part.clientNotes);
    if (part.clientNotes) $('cm-desc').textContent = part.clientNotes;

    const ref3D = getFirst3DFileRef(part);
    $('cm-btn-3d').classList.toggle('hidden', !ref3D);

    const mainImg = $('cm-main-photo');
    const thumbsEl = $('cm-thumbs');
    thumbsEl.innerHTML = '';

    const photoUrls = [];
    for (const ph of part.photos || []) {
      const url = await getPhotoUrl(ph.id);
      if (url) photoUrls.push({ url, isCover: !!ph.isCover });
    }
    photoUrls.sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));

    if (photoUrls.length > 0) {
      mainImg.classList.remove('hidden');
      mainImg.src = photoUrls[0].url;
      mainImg.onclick = () => openLightbox(mainImg.src);

      if (photoUrls.length > 1) {
        photoUrls.forEach((item, idx) => {
          const t = document.createElement('img');
          t.src = item.url;
          if (idx === 0) t.classList.add('active');
          t.addEventListener('click', () => {
            mainImg.src = item.url;
            thumbsEl.querySelectorAll('img').forEach((im) => im.classList.remove('active'));
            t.classList.add('active');
          });
          thumbsEl.appendChild(t);
        });
      }
    } else {
      mainImg.classList.add('hidden');
    }

    openModal('client-modal');
  }

  async function printClientPdf() {
    const part = state.currentClientPart;
    if (!part) return;

    const sheet = $('print-sheet');
    sheet.innerHTML = '';

    const photoUrls = [];
    for (const ph of (part.photos || []).slice(0, 4)) {
      const url = await getPhotoUrl(ph.id);
      if (url) photoUrls.push(url);
    }

    const company = state.settings.companyName || 'PartVault';
    const today = new Date().toLocaleDateString('it-IT');

    const header = document.createElement('div');
    header.className = 'print-header';
    header.innerHTML = `<div class="print-company"></div><div class="print-meta">Scheda prodotto<br><strong>${today}</strong></div>`;
    appendPrintBrandBlock(header, company);

    const title = document.createElement('h1');
    title.className = 'print-title';
    title.textContent = part.name || 'Prodotto';

    const sub = document.createElement('p');
    sub.className = 'print-sub';
    sub.textContent = part.model ? `${part.brand || ''} — ${part.model}`.trim() : (part.brand || '');

    sheet.append(header, title, sub);

    if (photoUrls.length > 0) {
      const gal = document.createElement('div');
      gal.className = 'print-gallery';
      photoUrls.forEach((url) => {
        const im = document.createElement('img');
        im.src = url;
        if (photoUrls.length === 1) im.classList.add('single');
        gal.appendChild(im);
      });
      sheet.appendChild(gal);
    }

    const priceBox = document.createElement('div');
    priceBox.className = 'print-price-card';
    priceBox.innerHTML = `<div class="lbl">Prezzo</div><div class="val">${part.price !== '' && part.price !== null ? formatMoney(part.price) : 'Su richiesta'}</div>`;
    sheet.appendChild(priceBox);

    const rows = [];
    if (part.brand) rows.push(['Marca', part.brand]);
    if (part.model) rows.push(['Modello / Linea', part.model]);
    if (ATT.altri(part).length) rows.push(['Va bene anche per', ATT.testo(ATT.altri(part))]);
    if (part.dimensions) rows.push(['Dimensioni', part.dimensions]);
    if (rows.length > 0) {
      const tbl = document.createElement('table');
      tbl.className = 'print-specs';
      rows.forEach(([k, v]) => {
        const tr = document.createElement('tr');
        const td1 = document.createElement('td');
        td1.textContent = k;
        const td2 = document.createElement('td');
        td2.textContent = v;
        td2.style.fontWeight = '700';
        tr.append(td1, td2);
        tbl.appendChild(tr);
      });
      sheet.appendChild(tbl);
    }

    if (part.clientNotes) {
      const desc = document.createElement('div');
      desc.className = 'print-desc';
      desc.textContent = part.clientNotes;
      sheet.appendChild(desc);
    }

    const foot = document.createElement('div');
    foot.className = 'print-footer';
    const fLeft = document.createElement('span');
    fLeft.textContent = company;
    const fRight = document.createElement('span');
    fRight.textContent = `Scheda informativa cliente · ${today}`;
    foot.append(fLeft, fRight);
    sheet.appendChild(foot);

    setTimeout(() => window.print(), 120);
  }

  async function copyWhatsAppSummary() {
    const p = state.currentClientPart;
    if (!p) return;
    const company = state.settings.companyName || 'PartVault Studio';
    const lines = [
      `*${p.name || 'Prodotto'}*`,
      p.model ? `${p.brand || ''} — ${p.model}`.trim() : (p.brand || ''),
      ATT.altri(p).length ? `Va bene anche per ${ATT.testo(ATT.altri(p))}` : ''
    ].filter(Boolean);
    if (p.dimensions) lines.push(`Dimensioni: ${p.dimensions}`);
    lines.push(`Prezzo: *${p.price !== '' && p.price !== null ? formatMoney(p.price) : 'Su richiesta'}*`);
    if (p.clientNotes) lines.push('', p.clientNotes);
    lines.push('', `— ${company}`);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Scheda cliente copiata negli appunti!', 'success');
    } catch {
      showToast('Impossibile copiare negli appunti.', 'error');
    }
  }

  // ---------- Two-Speed Background Auto-Sync Coordinator ----------
  function setSyncProgress(msg, pct = null) {
    $('drive-progress').textContent = msg;
    const wrap = $('sync-progress-wrap');
    if (pct === null) wrap.classList.add('hidden');
    else {
      wrap.classList.remove('hidden');
      $('sync-progress-fill').style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
  }

  function setSidebarMediaQueueUI(visible, text = '', pct = 0) {
    $('sidebar-queue-wrap').classList.toggle('hidden', !visible);
    if (visible) {
      $('sidebar-queue-text').textContent = text;
      $('sidebar-queue-fill').style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
  }

  function readSyncFieldsIntoSettings() {
    const prevFolderId = DriveSync.parseFolderId(state.settings.driveFolderUrl);
    const prevMediaMode = DriveSync.normalizeSyncMediaMode(state.settings.syncMedia);
    const nextFolderUrl = $('s-drive-folder-url').value.trim();
    const nextFolderId = DriveSync.parseFolderId(nextFolderUrl);
    const nextMediaMode = DriveSync.normalizeSyncMediaMode($('s-drive-sync-media').value);

    state.settings.autoSyncEnabled = $('s-autosync-enabled').value === 'true';
    state.settings.pollIntervalSeconds = parseInt($('s-poll-interval').value, 10) || 0;
    state.settings.driveFolderUrl = nextFolderUrl;
    state.settings.syncMedia = nextMediaMode;
    state.settings.bridgeUrl = $('s-bridge-url').value.trim();
    state.settings.bridgeSecret = $('s-bridge-secret').value.trim();


    const mediaRank = { none: 0, cover: 1, photos: 2, all: 3 };
    if ((mediaRank[nextMediaMode] || 0) > (mediaRank[prevMediaMode] || 0)) {
      state.settings.lastRemoteModifiedTime = '';
      state.settings.hasPendingSync = true;
    }

    // If switched to a different Google Drive root folder, clear stale remote pointers so files & Sheets migrate cleanly
    if (prevFolderId && nextFolderId && prevFolderId !== nextFolderId) {
      state.settings.lastRemoteModifiedTime = '';
      state.settings.sheetsSpreadsheetId = '';
      state.settings.sheetsLastSyncAt = null;
      state.settings.hasPendingSync = true;
      state.pendingDriveDeletions = [];
      Platform.setStorage('pendingDriveDeletions', []);
      DriveSync.resetLocalDriveFileLinks().catch(() => {});
    }
  }

  function scheduleAutoSyncPush(delayMs = 900) {
    if (state.settings.autoSyncEnabled === false) return;
    if (!DriveSync.isConfigured(state.settings)) return;
    if (state.autoPushTimer) clearTimeout(state.autoPushTimer);
    state.autoPushTimer = setTimeout(() => {
      state.autoPushTimer = null;
      runDriveSyncFlow({ silent: true, checkMetaFirst: false });
    }, delayMs);
  }

  function setupAutoSyncScheduler() {
    if (state.pollTimerId) {
      clearInterval(state.pollTimerId);
      state.pollTimerId = null;
    }
    const secs = Number(state.settings.pollIntervalSeconds || 0);
    if (state.settings.autoSyncEnabled === false || secs <= 0) return;

    state.pollTimerId = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!$('lock-screen').classList.contains('hidden')) return;
      if (!DriveSync.isConfigured(state.settings)) return;
      if (state.syncInFlight || state.mediaQueueActive) return;
      runDriveSyncFlow({ silent: true, checkMetaFirst: true });
    }, secs * 1000);
  }

  function applySyncedTeamMeta(src) {
    if (!src || typeof src !== 'object') return false;
    let changed = false;
    if (src.sheetsSpreadsheetId && !state.settings.sheetsSpreadsheetId) {
      state.settings.sheetsSpreadsheetId = src.sheetsSpreadsheetId;
      changed = true;
    }
    if (src.studioBrand && typeof src.studioBrand === 'object') {
      const bTs = Date.parse(src.studioBrand.customLogoUpdatedAt || 0) || 0;
      const lTs = Date.parse(state.settings.customLogoUpdatedAt || 0) || 0;
      if (bTs > lTs || (!state.settings.customLogo && src.studioBrand.customLogo)) {
        state.settings.customLogo = src.studioBrand.customLogo || '';
        state.settings.customLogoUpdatedAt = src.studioBrand.customLogoUpdatedAt || '';
        applyThemeAndBrand();
        changed = true;
      }
    }
    let teamSettingsUpdated = false;
    if (src.studioSettings && typeof src.studioSettings === 'object') {
      const rTs = Date.parse(src.studioSettings.updatedAt || 0) || 0;
      const lTs = Date.parse(state.settings.studioSettingsUpdatedAt || 0) || 0;
      if (rTs > lTs || (lTs === 0 && rTs > 0)) {
        const ss = src.studioSettings;
        if (ss.companyName) state.settings.companyName = String(ss.companyName);
        if (ss.idFormat) state.settings.idFormat = String(ss.idFormat);
        if (ss.qrLabelFormat) state.settings.qrLabelFormat = String(ss.qrLabelFormat);
        if (ss.defaultFilamentRate !== undefined && !isNaN(Number(ss.defaultFilamentRate))) state.settings.defaultFilamentRate = Number(ss.defaultFilamentRate);
        if (ss.defaultPrinterWear !== undefined && !isNaN(Number(ss.defaultPrinterWear))) state.settings.defaultPrinterWear = Number(ss.defaultPrinterWear);
        if (ss.defaultPrinterWatts !== undefined && !isNaN(Number(ss.defaultPrinterWatts))) state.settings.defaultPrinterWatts = Number(ss.defaultPrinterWatts);
        if (ss.defaultEnergyRate !== undefined && !isNaN(Number(ss.defaultEnergyRate))) state.settings.defaultEnergyRate = Number(ss.defaultEnergyRate);
        if (ss.workFrom !== undefined && ss.workTo !== undefined && !isNaN(Number(ss.workFrom)) && !isNaN(Number(ss.workTo))) {
          state.settings.workFrom = Number(ss.workFrom);
          state.settings.workTo = Number(ss.workTo);
        }
        if (typeof ss.compressPhotos === 'boolean') state.settings.compressPhotos = ss.compressPhotos;
        if (typeof ss.hideWipInClientMode === 'boolean') state.settings.hideWipInClientMode = ss.hideWipInClientMode;
        if (ss.geminiModel) state.settings.geminiModel = (typeof DriveSync.normalizeGeminiModel === 'function' ? DriveSync.normalizeGeminiModel(ss.geminiModel) : String(ss.geminiModel));
        if (ss.whatsappNumber !== undefined) state.settings.whatsappNumber = String(ss.whatsappNumber || '');
        if (ss.catalogSubtitle !== undefined) state.settings.catalogSubtitle = String(ss.catalogSubtitle || '');
        if (ss.publicCatalogToken !== undefined) state.settings.publicCatalogToken = String(ss.publicCatalogToken || '');
        state.settings.studioSettingsUpdatedAt = ss.updatedAt || new Date().toISOString();
        teamSettingsUpdated = true;
      }
    }
    if (src.studioSecurity && typeof src.studioSecurity === 'object' && src.studioSecurity.pinHash) {
      const rSecTs = Date.parse(src.studioSecurity.updatedAt || 0) || 0;
      const lSecTs = Date.parse(state.settings.pinUpdatedAt || 0) || 0;
      if (rSecTs > lSecTs || (lSecTs === 0 && src.studioSecurity.pinHash !== state.settings.pinHash)) {
        state.settings.pinHash = String(src.studioSecurity.pinHash);
        if (typeof src.studioSecurity.lockOnStartup === 'boolean') state.settings.lockOnStartup = src.studioSecurity.lockOnStartup;
        if (src.studioSecurity.autoLockMinutes !== undefined && !isNaN(Number(src.studioSecurity.autoLockMinutes))) {
          state.settings.autoLockMinutes = Number(src.studioSecurity.autoLockMinutes);
        }
        state.settings.pinUpdatedAt = src.studioSecurity.updatedAt || new Date().toISOString();
        teamSettingsUpdated = true;
      }
    }
    if (teamSettingsUpdated) {
      applyThemeAndBrand();
      populateSettingsForm();
      changed = true;
    }
    return changed;
  }

  // v9.3.22: il risultato della sync si UNISCE allo stato attuale (vince il piu' recente per id).
  // Prima lo sostituiva: un ordine, una bobina o una stampante aggiunti mentre la sync scriveva
  // su Drive sparivano dallo schermo, dal dispositivo e da Drive.
  async function applySyncedLists(src) {
    markSelfStorageWrite();
    if (src.taxonomy) {
      state.taxonomy = DriveSync.mergeTaxonomies(state.taxonomy, src.taxonomy);
      await Platform.setStorage('taxonomy_v4', state.taxonomy);
    }
    if (Array.isArray(src.filaments)) {
      state.filaments = DriveSync.mergeFilaments(state.filaments, src.filaments);
      await Platform.setStorage('filaments_v1', state.filaments);
    }
    if (Array.isArray(src.printers) && src.printers.length > 0) {
      state.printers = DriveSync.mergeByIdTimestamp(state.printers, src.printers);
      await Platform.setStorage('printers_v1', state.printers);
    }
    if (Array.isArray(src.printQueue)) {
      state.printQueue = DriveSync.mergeOrders(state.printQueue, src.printQueue);
      await Platform.setStorage('printQueue_v1', state.printQueue);
    }
  }

  // Una scheda di questo dispositivo ha cambiato codice perché il suo era già preso da un collega
  async function applicaRinumerazione(lista) {
    if (!Array.isArray(lista) || !lista.length) return;
    let kit = false;
    for (const r of lista) {
      for (const t of state.kitTemplates || []) for (const it of t.items || []) if (it.partId === r.from) { it.partId = r.to; kit = true; }
      if (state.selectedQuoteIds.delete(r.from)) state.selectedQuoteIds.add(r.to);
      for (const it of state.quoteDraftItems) if (it.partId === r.from) it.partId = r.to;
      if (state.editingPartId === r.from && !$('editor-modal').classList.contains('hidden')) {
        state.editingPartId = r.to;
        $('f-id').value = r.to;
        $('editor-header-code').textContent = r.to;
      }
    }
    if (kit) await saveKitTemplatesToStorage();
    const testo = lista.map((r) => `"${r.name}" ora è ${r.to} (${r.from} era già usato su un altro dispositivo)`).join('; ');
    showToast(`${testo}. Se avevi stampato l'etichetta, ristampala.`, 'info');
  }

  async function runBackgroundMediaQueue(engine, tasks, oauthContext, silent) {
    const total = (tasks.pendingUploads ? tasks.pendingUploads.length : 0) +
                  (tasks.pendingDownloads ? tasks.pendingDownloads.length : 0);
    if (total === 0) return;

    state.mediaQueueActive = true;
    updateSyncStatusUI();
    setSidebarMediaQueueUI(true, `Coda media: 0/${total}`, 5);

    try {
      const mRes = await DriveSync.processMediaQueue(
        state.settings, engine, tasks, oauthContext,
        (msg, pct) => {
          setSidebarMediaQueueUI(true, msg, pct);
          if (!silent) setSyncProgress(msg, pct);
        }
      );

      if (mRes.resynced && mRes.resyncData) {
        await applySyncedLists(mRes.resyncData);
        await applicaRinumerazione(mRes.resyncData.renumbered);
        if (applySyncedTeamMeta(mRes.resyncData)) {
          await Platform.setStorage('settings', state.settings);
        }
      }

      if (mRes.remoteModifiedTime) {
        state.settings.lastRemoteModifiedTime = mRes.remoteModifiedTime;
        state.settings.lastSyncAt = new Date().toISOString();
        await Platform.setStorage('settings', state.settings);
      }

      if (mRes.downloaded > 0 || mRes.uploaded > 0 || mRes.resynced) await reloadData();
      if (Array.isArray(mRes.relabels) && mRes.relabels.length > 0) {
        setTimeout(() => { showRelabelNotices().catch(() => {}); }, 400);
      }
      if (!silent && (mRes.uploaded > 0 || mRes.downloaded > 0)) {
        const msg = `Media sincronizzati (${mRes.uploaded} caricati, ${mRes.downloaded} scaricati).`;
        setSyncProgress(msg, 100);
        setTimeout(() => $('sync-progress-wrap').classList.add('hidden'), 1800);
      }
    } catch (err) {
      console.warn('Errore coda media background:', err);
      if (!silent) showToast('Alcuni file media riproveranno al prossimo sync.', 'info');
    } finally {
      state.mediaQueueActive = false;
      setSidebarMediaQueueUI(false);
      updateSyncStatusUI();
    }
  }

  async function runDriveSyncFlow(opts = {}) {
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request('partvault_drive_sync_v1', { ifAvailable: true }, async (lock) => {
        if (!lock) {
          // v9.3.22: modifica arrivata durante una sync di questa finestra: va ripetuta appena finisce
          if (state.syncInFlight) state.syncQueuedAfterFlight = true;
          if (!opts.silent) showToast("Sincronizzazione già in corso in un'altra finestra di PartVault.", 'info');
          return;
        }
        return runDriveSyncFlowUnlocked(opts);
      });
    }
    return runDriveSyncFlowUnlocked(opts);
  }

  async function runDriveSyncFlowUnlocked({ forcedEngine = null, silent = false, checkMetaFirst = false } = {}) {
    const engine = forcedEngine || state.settings.syncEngine || 'bridge';

    if (!navigator.onLine) {
      if (!silent) showToast('Sei offline: le modifiche sono al sicuro in locale e saliranno appena torna la rete.', 'info');
      return;
    }

    if (!DriveSync.parseFolderId(state.settings.driveFolderUrl)) {
      if (!silent) {
        switchView('settings');
        switchSettingsTab('cloud');
        showToast('Incolla prima il link della cartella Google Drive nelle Impostazioni.', 'info');
      }
      return;
    }

    if (engine === 'oauth' && !DriveSync.isOAuthConnected()) {
      if (silent) return;
      if (!state.settings.driveClientId) {
        switchView('settings');
        switchSettingsTab('cloud');
        showToast('Inserisci il Client ID OAuth nella scheda Google Drive API.', 'error');
        return;
      }
      try { await DriveSync.connectOAuth(state.settings.driveClientId); }
      catch (err) { showToast(err.message, 'error'); return; }
    }

    if (engine === 'bridge' && (!state.settings.bridgeUrl || !state.settings.bridgeSecret)) {
      if (!silent) {
        switchView('settings');
        switchSettingsTab('cloud');
        showToast('Inserisci URL Web App e Chiave Segreta del Bridge Apps Script.', 'info');
      }
      return;
    }

    if (state.syncInFlight) {
      state.syncQueuedAfterFlight = true;
      return;
    }

    state.syncInFlight = true;
    const dirtyAtStart = state.dirtySeq || 0;
    const sentDeletions = state.pendingDriveDeletions.slice();
    updateSyncStatusUI();

    try {
      if (checkMetaFirst && !state.settings.hasPendingSync) {
        const meta = await DriveSync.checkRemoteMeta(state.settings, engine);
        if (meta && meta.exists && meta.modifiedTime && meta.modifiedTime === state.settings.lastRemoteModifiedTime) {
          state.syncInFlight = false;
          updateSyncStatusUI();
          return;
        }
      }

      if (!silent) setSyncProgress('Sync rapido catalogo Google Drive...', 10);

      const res = await DriveSync.syncCatalogFast(
        state.settings, state.taxonomy, state.filaments, state.printers, state.printQueue, engine, sentDeletions,
        (msg, pct) => { if (!silent) setSyncProgress(msg, pct); }
      );

      if (res.deletionsCleared && sentDeletions.length > 0) {
        state.pendingDriveDeletions = state.pendingDriveDeletions.filter((d) => !sentDeletions.includes(d));
        await Platform.setStorage('pendingDriveDeletions', state.pendingDriveDeletions);
      }

      await applySyncedLists(res);
      await applicaRinumerazione(res.renumbered);
      if (Array.isArray(res.printers) && res.printers.length > 0) {
        refreshPrinterPickerOptions();
        renderPrintersSettingsList();
        renderMaintenanceBanner();
      }
      applySyncedTeamMeta(res);
      state.settings.lastSyncAt = res.syncedAt;
      if (res.remoteModifiedTime) state.settings.lastRemoteModifiedTime = res.remoteModifiedTime;
      state.settings.hasPendingSync = (state.dirtySeq || 0) !== dirtyAtStart;
      await saveSettings();
      await reloadData();
      if (Array.isArray(res.relabels) && res.relabels.length > 0) {
        console.info('[PartVault] Revisioni rinumerate durante la sync:', res.relabels);
      }
      setTimeout(() => { showRelabelNotices().catch(() => {}); }, silent ? 1500 : 400);
      checkBridgeVersionOnce(engine).catch(() => {});

      const mediaPending = (res.pendingUploads ? res.pendingUploads.length : 0) +
                           (res.pendingDownloads ? res.pendingDownloads.length : 0);

      if (!silent) {
        const delTxt = res.driveDeletedCount > 0 ? ` · ${res.driveDeletedCount} file eliminati da Drive` : '';
        const summary = mediaPending > 0
          ? `Catalogo sincronizzato (${res.total} schede${delTxt}). Coda per ${mediaPending} media in background...`
          : `Sync Drive OK: ${res.total} schede (${res.uploadedCount} inviate, ${res.downloadedCount} ricevute${delTxt}).`;
        setSyncProgress(summary, 100);
        if (mediaPending === 0) setTimeout(() => $('sync-progress-wrap').classList.add('hidden'), 2000);
        showToast(summary, 'success');
      } else if (res.downloadedCount > 0) {
        showToast(`Auto-Sync: ricevute ${res.downloadedCount} novità dai colleghi.`, 'success');
      } else if (res.driveDeletedCount > 0) {
        showToast(`Auto-Sync: ${res.driveDeletedCount} file rimossi automaticamente da Google Drive.`, 'info');
      }

      if (mediaPending > 0) {
        runBackgroundMediaQueue(engine, res, res.oauthContext, silent);
      }
      if (res.nextUndoExpiryMs && res.nextUndoExpiryMs > Date.now()) {
        const waitMs = Math.max(1200, (res.nextUndoExpiryMs - Date.now()) + 500);
        scheduleAutoSyncPush(waitMs);
      }
    } catch (err) {
      if (!silent) {
        setSyncProgress('Errore: ' + err.message, null);
        showToast(err.message, 'error');
      } else {
        console.warn('Auto-Sync silenzioso rimandato:', err.message);
      }
    } finally {
      state.syncInFlight = false;
      updateSyncStatusUI();
      if (state.syncQueuedAfterFlight) {
        state.syncQueuedAfterFlight = false;
        scheduleAutoSyncPush(800);
      }
    }
  }


  // ---------- Backup ZIP (Binary Anti-OOM) & Legacy JSON Export / Import ----------
  // I dati dell'archivio, senza password né chiavi. Vale per il backup .zip e per le copie automatiche.
  function manifestoBackup(parts, files, format) {
    const st = state.settings;
    const studioPrefs = {
      companyName: st.companyName || 'PartVault Studio',
      operatorName: st.operatorName || 'Operatore',
      customLogo: st.customLogo || '',
      customLogoUpdatedAt: st.customLogoUpdatedAt || '',
      whatsappNumber: st.whatsappNumber || '',
      catalogSubtitle: st.catalogSubtitle || '',
      idFormat: st.idFormat || 'dec-seq',
      defaultFilamentRate: st.defaultFilamentRate ?? 22,
      defaultPrinterWear: st.defaultPrinterWear ?? 1.2,
      defaultPrinterWatts: st.defaultPrinterWatts ?? 150,
      defaultEnergyRate: st.defaultEnergyRate ?? 0.30,
      workFrom: st.workFrom ?? 8,
      workTo: st.workTo ?? 20,
      theme: st.theme || 'dark',
      qrLabelFormat: st.qrLabelFormat || '50x30',
      compressPhotos: st.compressPhotos !== false,
      hideWipInClientMode: st.hideWipInClientMode !== false,
      editorQuickMode: !!st.editorQuickMode
    };
    return {
      app: 'PartVault',
      version: '9.7.0',
      format,
      exportedAt: new Date().toISOString(),
      studioPrefs,
      taxonomy: state.taxonomy,
      filaments: state.filaments,
      printers: state.printers,
      printQueue: state.printQueue,
      kitTemplates: state.kitTemplates,
      parts,
      files
    };
  }

  async function exportFullBackup({ nome = 'PartVault_Backup' } = {}) {
    try {
      showToast('Preparazione archivio backup .zip in corso...', 'info');
      const parts = await PartDB.getAllParts(true);
      const files = await PartDB.getAllFiles();
      const fileMetas = [];
      const zipEntries = [];

      for (const f of files) {
        if (!f || !f.blob) continue;
        const zipPath = `files/${f.id}`;
        fileMetas.push({
          id: f.id, partId: f.partId, kind: f.kind, name: f.name,
          mime: f.mime || f.blob.type || 'application/octet-stream',
          size: f.size || f.blob.size,
          driveFileId: f.driveFileId || null,
          driveBrandFolder: f.driveBrandFolder || '',
          driveModelFolder: f.driveModelFolder || '',
          driveProjectFolder: f.driveProjectFolder || '',
          createdAt: f.createdAt || '',
          zipPath
        });
        zipEntries.push({ name: zipPath, data: f.blob });
      }

      const manifest = manifestoBackup(parts, fileMetas, 'zip-v1');
      zipEntries.unshift({ name: 'backup.json', data: JSON.stringify(manifest) });

      const zipBlob = await Parser3MF.buildZipBlob(zipEntries);
      const fname = `${nome}_${new Date().toISOString().slice(0, 10)}.zip`;
      let savedLocal = false;
      if (window.PVLocalFolder && typeof window.PVLocalFolder.hasFolder === 'function' && window.PVLocalFolder.hasFolder()) {
        savedLocal = await window.PVLocalFolder.saveBlob(fname, zipBlob, { silent: true });
      }
      if (savedLocal) {
        showToast(`Backup .zip salvato nella cartella locale (${formatBytes(zipBlob.size)}).`, 'success');
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(zipBlob);
        a.download = fname;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        showToast(`Backup .zip esportato (${formatBytes(zipBlob.size)}).`, 'success');
      }
      return true;
    } catch (err) {
      showToast('Errore export backup: ' + (err && err.message ? err.message : String(err)), 'error');
      return false;
    }
  }

  // Con "Sostituisci tutto" vale il backup, anche su Drive e sugli altri dispositivi. La sync tiene per
  // ogni scheda la versione più recente: le righe del backup prendono quindi la data di adesso, e ciò
  // che nel backup non c'è viene segnato come eliminato. Prima, con la sync attiva, dopo pochi secondi
  // Drive rimetteva tutto com'era.
  function preparaRipristino(data, fileRecs, attuali) {
    const now = new Date().toISOString();
    const op = state.settings.operatorName || 'Operatore';
    const SM = window.PVSyncMerge;
    const GRUPPI = ['photos', 'attachments', 'assets'];
    const ripristinato = { w: 'Ripristino dal backup', o: firmaMovimento() }; // conta più dei movimenti fatti dopo il backup
    const recPerId = new Map(fileRecs.map((r) => [r.id, r]));
    const oggi = new Map(attuali.map((p) => [p.id, p]));
    const nelBackup = new Set(data.parts.map((p) => p.id));
    const elimina = (p) => {
      const t = Object.assign({}, p, { deleted: true, driveCleaned: false, updatedAt: now, updatedBy: op });
      delete t.undoPendingUntil;
      return t;
    };
    const parts = data.parts.map((b) => {
      const a = oggi.get(b.id);
      if (b.deleted) return a && !a.deleted ? elimina(a) : b;
      const p = Object.assign({}, b, { updatedAt: now });
      delete p.undoPendingUntil;
      PVMovimenti.imposta(p, 'ricambio', b.stock, ripristinato);
      if (!a || SM.schedeDiverse(a, b)) return p;
      const vivi = new Map(a.deleted ? [] : GRUPPI.flatMap((k) => a[k] || []).map((x) => [x.id, x]));
      const eliminati = new Set((a.tombstones || []).map((t) => t.id));
      for (const k of GRUPPI) {
        p[k] = (b[k] || []).map((x) => {
          const it = Object.assign({}, x);
          const rec = recPerId.get(x.id);
          if (eliminati.has(x.id)) it.id = randomFileId('f'); // era stato eliminato: con lo stesso id sparirebbe di nuovo
          const suDrive = vivi.get(x.id);
          if (it.driveFileId && !(suDrive && suDrive.driveFileId)) it.driveFileId = null; // non è più su Drive: si ricarica
          if (rec) { rec.id = it.id; if (!it.driveFileId) rec.driveFileId = null; }
          return it;
        });
      }
      const tieni = new Set([...GRUPPI.flatMap((k) => p[k]), ...(p.revisionHistory || [])].map((x) => x && x.id));
      const via = [...vivi.keys(), ...(a.deleted ? [] : SM.normalizeRevisionHistory(a.id, a.revisionHistory).map((x) => x.id))].filter((id) => !tieni.has(id));
      const tombe = SM.addTombstones({ tombstones: [...(a.tombstones || []), ...(b.tombstones || [])] }, via, 'file', now).filter((t) => !tieni.has(t.id));
      if (tombe.length) p.tombstones = tombe;
      else delete p.tombstones;
      return p;
    });
    for (const a of attuali) if (!nelBackup.has(a.id)) parts.push(a.deleted ? a : elimina(a));

    const righe = (dalBackup, adesso) => {
      const lista = Array.isArray(dalBackup) ? dalBackup.filter((x) => x && x.id) : [];
      const ids = new Set(lista.map((x) => x.id));
      return lista.map((x) => Object.assign({}, x, { updatedAt: now }))
        .concat((adesso || []).filter((x) => x && x.id && !ids.has(x.id)).map((x) => (x.deleted ? x : Object.assign({}, x, { deleted: true, updatedAt: now }))));
    };
    return {
      parts,
      filaments: Array.isArray(data.filaments)
        ? righe(data.filaments, state.filaments).map((f) => {
          if (!f.deleted) PVMovimenti.imposta(f, 'bobina', f.remainingGrams, ripristinato);
          return f;
        })
        : state.filaments,
      printers: Array.isArray(data.printers) && data.printers.length ? righe(data.printers, state.printers) : state.printers,
      printQueue: Array.isArray(data.printQueue) ? righe(data.printQueue, state.printQueue) : state.printQueue
    };
  }

  // Le copie automatiche hanno i dati ma non le foto e i file 3D, e un backup .zip può non averli tutti.
  // Prima di sostituire qualcosa si prendono da qui; quelli eliminati dopo la copia, dal cestino di Drive.
  async function recuperaFileMancanti(parts, recs) {
    const avuti = new Set(recs.map((r) => r.id));
    const attuali = new Map((await PartDB.getAllParts(true)).map((p) => [p.id, p]));
    const servono = [];
    for (const p of parts) {
      if (p.deleted) continue;
      const a = attuali.get(p.id);
      const vivi = new Map(!a || a.deleted ? [] : ['photos', 'attachments', 'assets'].flatMap((k) => a[k] || []).map((x) => [x.id, x]));
      for (const [k, kind] of [['photos', 'photo'], ['attachments', 'attachment'], ['assets', 'asset']]) {
        for (const x of p[k] || []) if (x && x.id && !avuti.has(x.id)) servono.push({ p, k, x, kind, suDrive: !!(vivi.get(x.id) || {}).driveFileId || !a });
      }
    }
    const locali = servono.length ? await PartDB.getFilesBatch(servono.map((s) => s.x.id)) : new Map();
    const conSync = DriveSync.isConfigured(state.settings);
    let persi = 0;
    for (const s of servono) {
      const loc = locali.get(s.x.id);
      if (loc && loc.blob) { recs.push(Object.assign({}, loc, { partId: s.p.id })); continue; }
      if (s.suDrive && s.x.driveFileId) continue; // è su Drive: si scarica quando serve
      let blob = null;
      if (conSync && s.x.driveFileId) {
        try { blob = await DriveSync.leggiFileDrive(state.settings, s.x.driveFileId); } catch { blob = null; }
      }
      if (blob && blob.size) {
        recs.push({ id: s.x.id, partId: s.p.id, kind: s.kind, name: s.x.name, mime: s.x.mime || blob.type, size: blob.size, blob, driveFileId: null, driveBrandFolder: '', driveModelFolder: '', driveProjectFolder: '', createdAt: s.x.createdAt || new Date().toISOString() });
      } else {
        s.p[s.k] = s.p[s.k].filter((y) => y !== s.x);
        persi++;
      }
    }
    return persi;
  }

  // "Recupera solo quello che manca": rimette ciò che nella copia c'è e adesso no
  async function recuperaDallaCopia(data, recs) {
    const now = new Date().toISOString();
    const attuali = await PartDB.getAllParts(true);
    const oggi = new Map(attuali.map((p) => [p.id, p]));
    const perId = (l) => new Map((l || []).filter((x) => x && x.id).map((x) => [x.id, x]));
    const fil = perId(state.filaments);
    const ord = perId(state.printQueue);
    const kit = perId(state.kitTemplates);
    const schede = data.parts.filter((p) => { const a = oggi.get(p.id); return !p.deleted && (!a || (a.deleted && !a.movedTo)); });
    const bobine = (data.filaments || []).filter((f) => f && f.id && !f.deleted && (!fil.has(f.id) || fil.get(f.id).deleted));
    // un ordine archiviato non manca: è nello Storico
    const ordini = (data.printQueue || []).filter((j) => { const a = j && ord.get(j.id); return j && j.id && !j.deleted && (!a || (a.deleted && (a.eliminato || a.status !== 'Completato'))); });
    const modelli = (data.kitTemplates || []).filter((t) => t && t.id && !kit.has(t.id));
    const quante = (n, uno, tanti) => (n ? [`${n} ${n === 1 ? uno : tanti}`] : []);
    const cosa = [...quante(schede.length, 'ricambio', 'ricambi'), ...quante(bobine.length, 'bobina', 'bobine'), ...quante(ordini.length, 'ordine', 'ordini'), ...quante(modelli.length, 'modello di Kit', 'modelli di Kit')];
    if (!cosa.length) { showToast('Nella copia non c\'è niente che adesso manchi.', 'info'); return; }
    const nomi = [...schede.map((p) => `${p.id} ${p.name || ''}`.trim()), ...bobine.map((f) => `Bobina ${f.code || f.model || ''}`), ...ordini.map((j) => `Ordine ${j.client || j.partId}`), ...modelli.map((t) => `Kit ${t.name}`)];
    const ok = await showConfirm({
      title: 'Recupera quello che manca',
      message: `La copia del ${new Date(data.exportedAt || Date.now()).toLocaleDateString('it-IT')} ha ${cosa.join(', ').replace(/, ([^,]*)$/, ' e $1')} che adesso non hai:\n\n${nomi.slice(0, 8).join('\n')}${nomi.length > 8 ? `\ne altri ${nomi.length - 8}` : ''}\n\nIl resto dell'archivio non cambia.`,
      okText: 'Rimetti'
    });
    if (!ok) return;
    const persi = await recuperaFileMancanti(schede, recs);
    const ids = new Set(schede.map((p) => p.id));
    const pronte = preparaRipristino({ parts: schede }, recs, attuali).parts.filter((p) => ids.has(p.id));
    markSelfStorageWrite();
    if (pronte.length) await PartDB.savePartsBatch(pronte);
    const miei = recs.filter((r) => ids.has(r.partId));
    for (let i = 0; i < miei.length; i += 20) await PartDB.saveFilesBatch(miei.slice(i, i + 20));
    const rimessi = (attuale, nuovi) => { const n = new Set(nuovi.map((x) => x.id)); return attuale.filter((x) => !x || !n.has(x.id)).concat(nuovi); };
    if (bobine.length) {
      state.filaments = rimessi(state.filaments, bobine.map((f) => {
        const r = Object.assign({}, f, { updatedAt: now });
        contaGrammi(r, f.remainingGrams, { w: 'Ripristino dal backup' });
        return r;
      }));
      await saveFilamentsToStorage(false);
    }
    if (ordini.length) {
      state.printQueue = rimessi(state.printQueue, ordini.map((j) => Object.assign({}, j, { updatedAt: now })));
      await savePrintQueueToStorage(false);
    }
    if (modelli.length) { state.kitTemplates.push(...modelli); await saveKitTemplatesToStorage(); }
    if (data.taxonomy) {
      state.taxonomy = DriveSync.mergeTaxonomies(state.taxonomy, data.taxonomy);
      await Platform.setStorage('taxonomy_v4', state.taxonomy);
    }
    state.filesMetaDirty = true;
    await markPendingSync();
    await reloadData();
    showToast(`Rimessi al loro posto: ${cosa.join(', ')}.${persi ? ` ${persi === 1 ? 'Un file non era' : `${persi} file non erano`} più recuperabili.` : ''}`, 'success');
  }

  async function importBackupFile(file, mode = 'merge') {
    try {
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      const isZip = head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b;
      let data = null;
      let zipEntriesMap = null;

      if (isZip && typeof Parser3MF.extractAllZipEntries === 'function') {
        zipEntriesMap = await Parser3MF.extractAllZipEntries(file);
        const manifestBytes = zipEntriesMap.get('backup.json');
        if (!manifestBytes) throw new Error('Archivio .zip non valido: backup.json mancante.');
        data = JSON.parse(new TextDecoder('utf-8').decode(manifestBytes));
      } else {
        const text = await file.text();
        data = JSON.parse(text);
      }
      if (!data || !Array.isArray(data.parts)) throw new Error('File backup non valido per PartVault.');

      // Pre-validate every file record BEFORE touching or clearing local IndexedDB!
      const preparedFileRecs = [];
      if (Array.isArray(data.files) && data.files.length > 0) {
        for (const f of data.files) {
          if (!f || !f.id) continue;
          let blob = null;
          if (zipEntriesMap && f.zipPath) {
            const rawBytes = zipEntriesMap.get(f.zipPath);
            if (!rawBytes) {
              throw new Error(`Archivio backup incompleto: file mancante (${f.name || f.zipPath}). Nessun dato locale è stato modificato.`);
            }
            blob = new Blob([rawBytes], { type: f.mime || 'application/octet-stream' });
          } else if (f.dataUrl) {
            blob = await PartDB.dataURLToBlob(f.dataUrl);
          } else {
            continue;
          }
          preparedFileRecs.push({
            id: f.id, partId: f.partId, kind: f.kind || 'attachment',
            name: f.name, mime: f.mime || blob.type, size: f.size || blob.size,
            blob, driveFileId: f.driveFileId || null,
            driveBrandFolder: f.driveBrandFolder || '',
            driveModelFolder: f.driveModelFolder || '',
            driveProjectFolder: f.driveProjectFolder || '',
            createdAt: f.createdAt || new Date().toISOString()
          });
        }
      }

      if (mode === 'recupera') { await recuperaDallaCopia(data, preparedFileRecs); return; }

      let ripristino = null;
      let persi = 0;
      if (mode === 'replace') {
        const attuali = await PartDB.getAllParts(true);
        const eliminate = attuali.filter((p) => !p.deleted && !data.parts.some((b) => b.id === p.id && !b.deleted)).length;
        const pieno = attuali.some((p) => !p.deleted) || getActiveFilaments().length > 0;
        if (pieno) {
          const conSync = !!DriveSync.parseFolderId(state.settings.driveFolderUrl);
          const n = eliminate;
          const nuove = n === 0 ? '' : `\n\n${n === 1 ? 'Una scheda che hai adesso non è' : `${n} schede che hai adesso non sono`} nel backup e ${n === 1 ? 'verrà eliminata' : 'verranno eliminate'}${conSync ? ', anche da Drive e dagli altri dispositivi' : ''}.`;
          const ok = await showConfirm({
            title: 'Ripristina dal backup',
            message: `Backup del ${data.exportedAt ? new Date(data.exportedAt).toLocaleDateString('it-IT') : 'file scelto'}: ${data.parts.filter((p) => !p.deleted).length} schede.${nuove}\n\nPrima salvo una copia dell'archivio di adesso.`,
            okText: 'Salva copia e ripristina',
            danger: true
          });
          if (!ok) return;
          if (!await exportFullBackup({ nome: 'PartVault_Prima-del-ripristino' })) {
            const senza = await showConfirm({
              title: 'Copia non riuscita',
              message: "Non sono riuscito a salvare la copia dell'archivio di adesso. Ripristinare comunque?",
              okText: 'Ripristina comunque',
              danger: true
            });
            if (!senza) return;
          }
        }
        persi = await recuperaFileMancanti(data.parts, preparedFileRecs);
        ripristino = preparaRipristino(data, preparedFileRecs, attuali);
      }

      // Unione: un pezzo del backup con lo stesso codice di un altro pezzo già presente prende un codice libero
      const altroCodice = new Map();
      if (mode === 'merge' && window.PVSyncMerge) {
        const presenti = await PartDB.getAllParts(true);
        const usati = new Set([...presenti, ...data.parts].map((p) => String(p.id).toUpperCase()));
        for (const j of state.printQueue) if (j && j.partId) usati.add(String(j.partId).toUpperCase());
        const perId = new Map(presenti.map((p) => [p.id, p]));
        for (const p of data.parts) {
          if (p.deleted || !window.PVSyncMerge.schedeDiverse(p, perId.get(p.id))) continue;
          const nuovoId = window.PVSyncMerge.codiceLibero(p.id, usati);
          usati.add(nuovoId.toUpperCase());
          altroCodice.set(p.id, nuovoId);
        }
        if (altroCodice.size) {
          const ordiniPresenti = new Set(state.printQueue.map((j) => j.id));
          const cambia = (id) => altroCodice.get(id) || id;
          data.parts = data.parts.map((p) => (altroCodice.has(p.id) ? Object.assign({}, p, { id: cambia(p.id) }) : p));
          for (const r of preparedFileRecs) r.partId = cambia(r.partId);
          if (Array.isArray(data.printQueue)) data.printQueue = data.printQueue.map((j) => (j && !ordiniPresenti.has(j.id) ? Object.assign({}, j, { partId: cambia(j.partId) }) : j));
        }
      }

      markSelfStorageWrite();
      if (mode === 'replace') {
        await PartDB.clearParts();
        state.photoUrlCache.forEach((u) => URL.revokeObjectURL(u));
        state.photoUrlCache.clear();
        state.selectedQuoteIds.clear();
        state.pendingDriveDeletions = [];
        await Platform.setStorage('pendingDriveDeletions', []);
        state.filesMetaDirty = true;
        if (data.taxonomy) {
          state.taxonomy = DriveSync.normalizeTaxonomy(data.taxonomy);
          await Platform.setStorage('taxonomy_v4', state.taxonomy);
        }
        data.parts = ripristino.parts;
        state.filaments = ripristino.filaments;
        await Platform.setStorage('filaments_v1', state.filaments);
        state.printers = ripristino.printers.length ? ripristino.printers : createDefaultPrinters();
        await Platform.setStorage('printers_v1', state.printers);
        state.printQueue = ripristino.printQueue;
        await Platform.setStorage('printQueue_v1', state.printQueue);
        if (Array.isArray(data.kitTemplates)) {
          state.kitTemplates = data.kitTemplates;
          await saveKitTemplatesToStorage();
        }
        state.settings.lastRemoteModifiedTime = '';
        state.settings.sheetsSpreadsheetId = '';
        state.settings.sheetsLastSyncAt = null;
        if (data.studioPrefs && typeof data.studioPrefs === 'object') {
          Object.assign(state.settings, data.studioPrefs);
          state.settings.studioSettingsUpdatedAt = new Date().toISOString();
          if (state.settings.customLogo) state.settings.customLogoUpdatedAt = state.settings.studioSettingsUpdatedAt;
        }
        state.settings.hasPendingSync = true;
        await saveSettings();
        applyThemeAndBrand();
      } else {
        if (data.studioPrefs && typeof data.studioPrefs === 'object') {
          if (!state.settings.customLogo && data.studioPrefs.customLogo) {
            state.settings.customLogo = data.studioPrefs.customLogo;
            state.settings.customLogoUpdatedAt = data.studioPrefs.customLogoUpdatedAt || new Date().toISOString();
            await saveSettings();
            applyThemeAndBrand();
          }
        }
        if (data.taxonomy) {
          state.taxonomy = DriveSync.mergeTaxonomies(state.taxonomy, data.taxonomy);
          await Platform.setStorage('taxonomy_v4', state.taxonomy);
        }
        if (Array.isArray(data.filaments)) {
          state.filaments = DriveSync.mergeFilaments(state.filaments, data.filaments);
          await Platform.setStorage('filaments_v1', state.filaments);
        }
        if (Array.isArray(data.printers)) {
          state.printers = DriveSync.mergeByIdTimestamp(state.printers, data.printers);
          await Platform.setStorage('printers_v1', state.printers);
        }
        if (Array.isArray(data.printQueue)) {
          state.printQueue = DriveSync.mergeOrders(state.printQueue, data.printQueue);
          await Platform.setStorage('printQueue_v1', state.printQueue);
        }
        if (Array.isArray(data.kitTemplates)) {
          const presenti = new Set(state.kitTemplates.map((t) => t.id));
          const nuovi = data.kitTemplates.filter((t) => t && t.id && !presenti.has(t.id));
          if (nuovi.length) { state.kitTemplates.push(...nuovi); await saveKitTemplatesToStorage(); }
        }
      }

      const existingPartsMap = mode === 'merge'
        ? new Map((await PartDB.getAllParts(true)).map((p) => [p.id, p]))
        : new Map();
      const partsBatch = [];
      const importRelabels = [];
      const SyncMerge = window.PVSyncMerge || null;
      const nowMs = Date.now();
      for (const p of data.parts) {
        if (mode === 'merge') {
          const existing = existingPartsMap.get(p.id);
          if (existing) {
            if (!existing.deleted && !p.deleted && SyncMerge && typeof SyncMerge.mergePartRecords === 'function') {
              const merged = SyncMerge.mergePartRecords(existing, p, { nowMs });
              if (merged.changedVsLocal) {
                partsBatch.push(merged.part);
                if (Array.isArray(merged.relabels) && merged.relabels.length) {
                  importRelabels.push(...merged.relabels);
                }
              }
              continue;
            }
            if (Date.parse(existing.updatedAt || 0) > Date.parse(p.updatedAt || 0)) continue;
          }
        }
        partsBatch.push(p);
      }
      const imported = partsBatch.filter((p) => !p.deleted).length;
      if (partsBatch.length > 0) await PartDB.savePartsBatch(partsBatch);

      if (preparedFileRecs.length > 0) {
        const CHUNK = 20;
        for (let i = 0; i < preparedFileRecs.length; i += CHUNK) {
          await PartDB.saveFilesBatch(preparedFileRecs.slice(i, i + CHUNK));
        }
      }
      if (mode === 'replace') {
        // i file delle schede che non ci sono più
        const usati = new Set(data.parts.filter((p) => !p.deleted).flatMap((p) => [...(p.photos || []), ...(p.attachments || []), ...(p.assets || [])]).map((x) => x && x.id));
        await PartDB.deleteFilesBatch((await PartDB.getAllFileKeys()).filter((id) => !usati.has(id)));
      }
      await markPendingSync();
      await reloadData();
      if (importRelabels.length > 0) setTimeout(() => { showRelabelNotices().catch(() => {}); }, 350);
      showToast(mode === 'replace'
        ? `Archivio ripristinato: ${imported} ${imported === 1 ? 'scheda' : 'schede'}.${persi ? ` ${persi === 1 ? 'Un file eliminato dopo la copia non era' : `${persi} file eliminati dopo la copia non erano`} più recuperabili.` : ''}`
        : `Importazione completata (${imported} schede).`, 'success');
    } catch (err) {
      showToast('Errore importazione: ' + err.message, 'error');
    }
  }

  // ---------- Panatta Demo Example (with Real Costs, Revision History & Stock) ----------
  async function loadPanattaDemo() {
    await ensureBrandModelMaterialInTaxonomy('Panatta', 'Monolith', 'PETG-CF');
    const id = generateReadablePartId('Panatta', 'Monolith');
    const now = new Date().toISOString();
    await PartDB.savePart({
      id,
      revision: 'Rev. B',
      revisionHistory: [
        { rev: 'Rev. A', note: 'Prima stampa prototipo da rilievo calibro', date: now, by: state.settings.operatorName },
        { rev: 'Rev. B', note: 'Foro perno allargato +0,2 mm per scorrimento fluido', date: now, by: state.settings.operatorName }
      ],
      name: 'Boccola finecorsa leva carico',
      brand: 'Panatta',
      model: 'Monolith',
      recommendedMaterial: 'PETG-CF',
      material: 'PETG-CF',
      printTimeMinutes: 135,
      printTime: '2h 15m',
      status: 'Definitivo',
      autodeskUrl: 'https://www.autodesk.com/products/fusion-360',
      link3mf: '',
      weight: 54,
      dimensions: 'Ø 48 × 32 mm',
      cost: 1.85,
      powerKwh: 0.34,
      powerCost: 0.10,
      wearCost: 1.20,
      hardwareCost: 0.65,
      laborCost: 1.50,
      price: 22.00,
      stock: 4,
      stockMin: 2,
      stockLocation: 'Scaffale A2',
      notes: '5 perimetri, infill 45% gyroid, inserto filettato M6 ottone.',
      clientNotes: 'Ricambio tecnico rinforzato in fibra di carbonio per finecorsa leve serie Panatta Monolith.',
      photos: [],
      attachments: [],
      assets: [],
      createdAt: now,
      updatedAt: now,
      updatedBy: state.settings.operatorName,
      deleted: false
    });
    await markPendingSync();
    await reloadData();
    showToast(`Esempio Panatta (${id}) caricato.`, 'success');
  }

  function openLightbox(url, isTemporaryUrl = false) {
    if (state.tempLightboxUrl && state.tempLightboxUrl !== url) {
      try { URL.revokeObjectURL(state.tempLightboxUrl); } catch { /* ignore */ }
      state.tempLightboxUrl = null;
    }
    if (isTemporaryUrl) state.tempLightboxUrl = url;
    $('lightbox-img').src = url;
    $('lightbox').classList.remove('hidden');
  }

  function closeLightbox() {
    const lb = $('lightbox');
    lb.classList.add('hidden');
    const urlToRevoke = state.tempLightboxUrl;
    state.tempLightboxUrl = null;
    setTimeout(() => {
      if (lb.classList.contains('hidden')) {
        $('lightbox-img').src = '';
      }
      if (urlToRevoke) {
        try { URL.revokeObjectURL(urlToRevoke); } catch { /* ignore */ }
      }
    }, 230);
  }

  // ---------- COMMAND PALETTE (macOS / Linear Style — Ctrl+K) ----------
  function buildCommandPaletteItems(queryRaw) {
    const q = String(queryRaw || '').trim().toLowerCase();
    const items = [];
    const match = (text) => !q || (window.PVSearch ? window.PVSearch.matchText(queryRaw, text) : String(text || '').toLowerCase().includes(q));

    // 1. Azioni rapide
    const actions = [];
    if (!state.clientMode) {
      actions.push(
        { id: 'act-new-part', group: 'Azioni rapide', title: 'Nuovo ricambio', sub: 'Crea un nuovo ricambio in magazzino', badge: 'N', run: () => openEditor(null) },
        { id: 'act-misura', group: 'Azioni rapide', title: 'Pezzo su misura', sub: 'Boccole, pulegge, tappi: dalle misure al file da stampare', badge: '3D', run: () => window.PVPezzi.apri() },
        { id: 'act-new-job', group: 'Azioni rapide', title: 'Nuovo ordine in coda di stampa', sub: 'Pianifica un pezzo da stampare per un cliente', badge: 'Coda', run: () => openQueueModal(null, null) },
        { id: 'act-smart-spool', group: 'Azioni rapide', title: 'Riconosci bobina', sub: 'Con una foto dell\'etichetta, un codice o un tag NFC', badge: 'Foto', run: () => { if (window.PVSpoolRecognizer) window.PVSpoolRecognizer.open({ tab: 'local' }); } },
        { id: 'act-new-fil', group: 'Azioni rapide', title: 'Nuova bobina in libreria', sub: 'Registra una bobina con codice Modello-Tipo-Colore', badge: 'Bobina', run: () => openFilamentModal(null, false) },
        { id: 'act-cat-pdf', group: 'Azioni rapide', title: 'Esporta Listino Catalogo PDF', sub: 'Genera catalogo commerciale multi-pagina filtrato', badge: 'PDF', run: () => openCatalogPdfModal() },
        { id: 'act-sync', group: 'Azioni rapide', title: 'Sincronizza Google Drive Ora', sub: 'Allinea catalogo, filamenti, coda e file per marca', badge: 'Drive', run: () => runDriveSyncFlow({ silent: false, checkMetaFirst: false }) },
        { id: 'act-client-mode', group: 'Azioni rapide', title: 'Attiva Vista Cliente', sub: 'Oscura costi interni, tempi e note riservate', badge: 'Showroom', run: () => { setClientMode(true); showToast('Vista Cliente attiva.', 'info'); } },
        { id: 'act-nav-dash', group: 'Navigazione', title: 'Vai alla Dashboard', sub: 'Oggi in officina: ordini, scorte, bobine', badge: 'Alt+0', run: () => switchView('dashboard') },
        { id: 'act-nav-cat', group: 'Navigazione', title: 'Vai a Ricambi', sub: 'Vista principale ricambi', badge: 'Alt+1', run: () => switchView('catalog') },
        { id: 'act-nav-queue', group: 'Navigazione', title: 'Vai a Ordini & Stampa', sub: 'Registro ordini e coda di stampa', badge: 'Alt+2', run: () => switchView('queue') },
        { id: 'act-nav-fil', group: 'Navigazione', title: 'Vai a Libreria filamenti', sub: 'Bobine, residui in grammi e link acquisto', badge: 'Alt+3', run: () => switchView('filaments') },
        { id: 'act-nav-assets', group: 'Navigazione', title: 'Vai a Archivio Media', sub: 'Bundle unificati e tabella DB completa', badge: 'Alt+4', run: () => switchView('assets') },
        { id: 'act-nav-set', group: 'Navigazione', title: 'Vai a Impostazioni', sub: 'Drive, Profili Stampante, Manutenzione e PIN', badge: 'Alt+5', run: () => switchView('settings') }
      );
    } else {
      actions.push(
        { id: 'act-cat-pdf', group: 'Azioni rapide', title: 'Esporta Listino Catalogo PDF', sub: 'Genera catalogo commerciale multi-pagina', badge: 'PDF', run: () => openCatalogPdfModal() },
        { id: 'act-exit-cm', group: 'Azioni rapide', title: 'Esci da Vista Cliente (PIN)', sub: 'Torna alla modalità operativa', badge: 'PIN', run: () => showLockScreen('exit-client') }
      );
    }
    actions.push(
      { id: 'act-theme', group: 'Azioni rapide', title: state.settings.theme === 'light' ? 'Passa a tema scuro (Notte)' : 'Passa a tema chiaro (Alluminio)', sub: 'Alterna aspetto interfaccia', badge: 'Tema', run: async () => { state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light'; await saveSettings(); } },
      { id: 'act-density', group: 'Azioni rapide', title: state.settings.density === 'compact' ? 'Passa a Densità Comoda' : 'Passa a Densità Compatta', sub: 'Regola spaziatura schede e tabelle', badge: 'UI', run: async () => { state.settings.density = state.settings.density === 'compact' ? 'comfortable' : 'compact'; await saveSettings(); } }
    );

    for (const a of actions) {
      if (match(`${a.title} ${a.sub} ${a.badge}`)) items.push(a);
    }

    // 2. Articoli del Catalogo
    const visibleParts = state.parts.filter((p) => {
      if (state.clientMode && state.settings.hideWipInClientMode !== false && p.status === 'Da sistemare') return false;
      return match(`${p.id} ${p.name} ${p.brand} ${p.model} ${ATT.ricerca(p)} ${getPartMaterial(p)} ${p.stockLocation}`);
    }).slice(0, q ? 12 : 5);

    for (const p of visibleParts) {
      items.push({
        id: 'part-' + p.id,
        group: 'Progetti',
        code: p.id,
        title: p.name,
        sub: [p.model ? `${p.brand} · ${p.model}` : p.brand, getPartMaterial(p), p.price !== '' && p.price !== null ? formatMoney(p.price) : ''].filter(Boolean).join(' · '),
        badge: displayProjectStatus(p.status),
        secondaryAction: !state.clientMode ? { label: '+ Coda', run: () => openQueueModal(null, p.id) } : null,
        run: () => (state.clientMode ? openClientModal(p.id) : openEditor(p.id))
      });
    }

    // 3. Filamenti (Staff-only)
    if (!state.clientMode) {
      const matchedFils = getActiveFilaments().filter((f) => {
        const st = normalizeFilamentAvailability(f.availability);
        return match(`${f.code} ${f.model} ${f.type} ${f.colorName} ${st} ${f.location}`);
      }).slice(0, q ? 8 : 4);

      for (const f of matchedFils) {
        const sp = getFilamentSpoolMetrics(f);
        const st = normalizeFilamentAvailability(f.availability);
        items.push({
          id: 'fil-' + f.id,
          group: 'Libreria filamenti',
          code: f.code,
          colorHex: f.colorHex || '#6b7280',
          title: `${f.model}${f.type ? ' · ' + f.type : ''} — ${f.colorName}`,
          sub: `${sp.remaining} / ${sp.initial} g (${sp.pct}%) · ${f.location}`,
          badge: st,
          secondaryAction: { label: 'Pesa Bobina', run: () => openWeighSpoolModal({ mode: 'direct', filId: f.id }) },
          run: () => openFilamentModal(f.id, false)
        });
      }

      // 4. Ordini in Coda (Attivi)
      const matchedJobs = getActiveQueueJobs()
        .filter((j) => j.status !== 'Completato')
        .filter((j) => match(`${j.partId} ${j.partName} ${j.client} ${j.status} ${j.notes}`))
        .slice(0, q ? 6 : 3);

      for (const j of matchedJobs) {
        items.push({
          id: 'job-' + j.id,
          group: 'Ordini & Stampa',
          code: j.partId,
          title: `${j.partName || j.partId} (×${j.qty || 1})`,
          sub: [j.client ? `Cliente: ${j.client}` : '', j.status].filter(Boolean).join(' · '),
          badge: j.status,
          run: () => { switchView('queue'); openQueueModal(j.id); }
        });
      }
    }

    return items;
  }

  function renderCommandPalette() {
    const query = $('cmd-palette-input').value;
    const list = buildCommandPaletteItems(query);
    state.cmdPaletteItems = list;
    if (state.cmdPaletteIndex >= list.length) state.cmdPaletteIndex = 0;

    const box = $('cmd-palette-list');
    box.innerHTML = '';
    $('cmd-palette-count').textContent = `${list.length} ${list.length === 1 ? 'risultato' : 'risultati'}`;

    if (list.length === 0) {
      const em = document.createElement('div');
      em.className = 'cmd-empty';
      em.textContent = `Nessun comando o elemento trovato per "${query}".`;
      box.appendChild(em);
      return;
    }

    let lastGroup = '';
    list.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        const gl = document.createElement('div');
        gl.className = 'cmd-group-label';
        gl.textContent = lastGroup;
        box.appendChild(gl);
      }

      const row = document.createElement('div');
      row.className = 'cmd-item' + (idx === state.cmdPaletteIndex ? ' active' : '');
      row.dataset.cmdIdx = String(idx);
      row.setAttribute('role', 'option');

      const left = document.createElement('div');
      left.className = 'cmd-item-left';

      if (item.colorHex) {
        const sw = document.createElement('span');
        sw.className = 'spool-swatch-sm';
        sw.style.background = item.colorHex;
        left.appendChild(sw);
      }
      if (item.code) {
        const cd = document.createElement('span');
        cd.className = 'id-chip';
        cd.textContent = item.code;
        left.appendChild(cd);
      }

      const txtCol = document.createElement('div');
      txtCol.style.minWidth = '0';
      const tEl = document.createElement('div');
      tEl.className = 'cmd-item-title';
      tEl.textContent = item.title;
      const sEl = document.createElement('div');
      sEl.className = 'cmd-item-sub';
      sEl.textContent = item.sub || '';
      txtCol.append(tEl, sEl);
      left.appendChild(txtCol);

      const right = document.createElement('div');
      right.className = 'cmd-item-right';

      if (item.secondaryAction) {
        const secBtn = document.createElement('button');
        secBtn.type = 'button';
        secBtn.className = 'btn btn-xs btn-copper';
        secBtn.textContent = item.secondaryAction.label;
        secBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeCommandPalette();
          item.secondaryAction.run();
        });
        right.appendChild(secBtn);
      }

      if (item.badge) {
        const bd = document.createElement('span');
        bd.className = 'rev-pill';
        bd.textContent = item.badge;
        right.appendChild(bd);
      }

      row.addEventListener('mouseenter', () => {
        state.cmdPaletteIndex = idx;
        box.querySelectorAll('.cmd-item').forEach((el) => el.classList.toggle('active', Number(el.dataset.cmdIdx) === idx));
      });
      row.addEventListener('click', () => executeCommandPaletteItem(idx));

      row.append(left, right);
      box.appendChild(row);
    });
  }

  function executeCommandPaletteItem(idx) {
    const item = state.cmdPaletteItems[idx];
    if (!item) return;
    closeCommandPalette();
    if (typeof item.run === 'function') item.run();
  }

  function openCommandPalette() {
    if (!$('lock-screen').classList.contains('hidden')) return;
    $('cmd-palette-input').value = '';
    state.cmdPaletteIndex = 0;
    renderCommandPalette();
    openModal('cmd-palette-modal');
    setTimeout(() => $('cmd-palette-input').focus(), 25);
  }

  function closeCommandPalette() {
    closeModal('cmd-palette-modal');
  }


  // ---------- Event Binding ----------
  function bindEvents() {
    $('confirm-ok-btn').addEventListener('click', () => resolveConfirm(true));
    $('confirm-cancel-btn').addEventListener('click', () => resolveConfirm(false));
    $('confirm-modal').addEventListener('click', (e) => { if (e.target === $('confirm-modal')) resolveConfirm(false); });

    $('lock-form').addEventListener('submit', handlePinSubmit);
    $('lock-cancel-btn').addEventListener('click', hideLockScreen);
    $('btn-lock-now').addEventListener('click', () => showLockScreen('startup'));

    $('btn-showroom-enter').addEventListener('click', () => {
      setClientMode(true);
      showToast('Modalità Cliente attiva: tutti i dati sensibili sono oscurati.', 'info');
    });
    $('btn-exit-showroom').addEventListener('click', () => showLockScreen('exit-client'));

    $('btn-theme-toggle').addEventListener('click', async () => {
      state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light';
      // Il tema cambia subito, con la luce che parte dal pulsante; poi si salva.
      if (window.PVMotion) window.PVMotion.tema(applyThemeAndBrand);
      await Platform.setStorage('settings', state.settings);
      if (!window.PVMotion) applyThemeAndBrand();
      if (state.activeView === 'settings') $('s-theme').value = state.settings.theme;
    });

    $('btn-sidebar-collapse').addEventListener('click', async () => {
      state.settings.sidebarCollapsed = !state.settings.sidebarCollapsed;
      await saveSettings();
    });

    $('btn-density-toggle').addEventListener('click', async () => {
      state.settings.density = state.settings.density === 'compact' ? 'comfortable' : 'compact';
      await saveSettings();
    });

    $('btn-open-shortcuts').addEventListener('click', () => openModal('shortcuts-modal'));
    $('shortcuts-modal').addEventListener('click', (e) => { if (e.target === $('shortcuts-modal')) closeModal('shortcuts-modal'); });

    $('btn-search-clear').addEventListener('click', () => {
      state.search = '';
      $('search-input').value = '';
      $('btn-search-clear').classList.add('hidden');
      updateResetFiltersVisibility();
      if (state.activeView === 'catalog') renderCatalog();
      else if (state.activeView === 'queue') renderQueueView();
      else if (state.activeView === 'filaments') renderFilamentsView();
      else if (state.activeView === 'assets') renderAssetsView();
      unlockGlobalSearchForUser();
      unlockGlobalSearchForUser(); $('search-input').focus();
    });

    $('btn-empty-reset-filters').addEventListener('click', resetActiveFilters);
    $('btn-fil-empty-reset').addEventListener('click', resetActiveFilters);
    $('btn-save-and-new').addEventListener('click', () => saveEditorForm(null, true));

    $('main-nav-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view]');
      if (btn) switchView(btn.dataset.view);
    });

    $('btn-new-part').addEventListener('click', () => openEditor(null));
    $('btn-empty-new').addEventListener('click', () => openEditor(null));
    $('btn-load-demo').addEventListener('click', loadPanattaDemo);
    $('btn-sync-now').addEventListener('click', () => runDriveSyncFlow({ silent: false, checkMetaFirst: false }));
    $('btn-reset-filters').addEventListener('click', resetActiveFilters);

    const dispatchSearchRender = debounce(() => {
      if (state.activeView === 'catalog') renderCatalog();
      else if (state.activeView === 'queue') renderQueueView();
      else if (state.activeView === 'filaments') renderFilamentsView();
      else if (state.activeView === 'assets') renderAssetsView();
    }, 100);

    $('search-input').addEventListener('input', (e) => {
      const inp = e.target;
      const val = inp.value;
      const allowProg = inp.dataset.pvAllowSearchProgrammatic === '1';
      if (!allowProg && ((!_userTypedGlobalSearch && document.activeElement !== inp) || (!_userTypedGlobalSearch && isSuspiciousAutofillSearch(val)))) {
        inp.value = '';
        state.search = '';
        if ($('btn-search-clear')) $('btn-search-clear').classList.add('hidden');
        updateResetFiltersVisibility();
        return;
      }
      if (!allowProg) _userTypedGlobalSearch = true;
      state.search = val;
      $('btn-search-clear').classList.toggle('hidden', !state.search.trim());
      updateResetFiltersVisibility();
      dispatchSearchRender();
    });

    // QR & Barcode Scanner / Instant Open on Enter in Search Bar (Parts + Filaments + USB/BT Scanners)
    $('search-input').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const q = $('search-input').value.trim();
      if (!q) return;
      const byBarcode = findFilamentByBarcode(q);
      if (byBarcode) {
        e.preventDefault();
        switchView('filaments');
        openFilamentModal(byBarcode.id, false);
        showToast(`Bobina riconosciuta: ${byBarcode.code} (${byBarcode.model} ${byBarcode.type}).`, 'success');
        return;
      }
      if (state.activeView === 'filaments') {
        const exactFil = getActiveFilaments().find((f) => (f.code || '').toLowerCase() === q.toLowerCase());
        if (exactFil) { e.preventDefault(); openFilamentModal(exactFil.id, false); return; }
        const listF = getFilteredFilaments();
        if (listF.length === 1) { e.preventDefault(); openFilamentModal(listF[0].id, false); return; }
      }
      if (!state.clientMode && isLikelyBarcode(q)) {
        e.preventDefault();
        resolveBarcodeSmart(q, { openModalIfNew: true });
        return;
      }
      const exact = state.parts.find((p) => p.id.toLowerCase() === q.toLowerCase());
      if (exact) {
        e.preventDefault();
        if (state.clientMode) openClientModal(exact.id);
        else openEditor(exact.id);
        return;
      }
      if (state.activeView === 'catalog') {
        const filtered = getFilteredParts();
        if (filtered.length === 1) {
          e.preventDefault();
          if (state.clientMode) openClientModal(filtered[0].id);
          else openEditor(filtered[0].id);
        }
      }
    });

    // Interactive Clickable KPI Cards
    $('catalog-kpi-row').addEventListener('click', (e) => {
      const card = e.target.closest('button[data-kpi-filter]');
      if (!card) return;
      const f = card.dataset.kpiFilter;
      state.statusFilter = f;
      $('status-filters').querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.status === f);
      });
      renderCatalog();
    });

    // Select All Visible Toggle (for quick batch Quote or QR Labels)
    $('btn-select-all-visible').addEventListener('click', () => {
      const visible = getFilteredParts();
      if (visible.length === 0) return;
      const allSelected = visible.every((p) => state.selectedQuoteIds.has(p.id));
      if (allSelected) {
        for (const p of visible) state.selectedQuoteIds.delete(p.id);
      } else {
        for (const p of visible) state.selectedQuoteIds.add(p.id);
      }
      updateQuoteDockUI();
      renderCatalog();
    });

    $('status-filters').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-status]');
      if (!btn) return;
      state.statusFilter = btn.dataset.status;
      $('status-filters').querySelectorAll('.seg-btn').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      renderCatalog();
    });

    $('brand-filter').addEventListener('change', (e) => {
      state.brandFilter = e.target.value;
      state.modelFilter = '';
      refreshCatalogModelFilter();
      renderCatalog();
    });
    $('model-filter').addEventListener('change', (e) => { state.modelFilter = e.target.value; renderCatalog(); });
    $('sort-select').addEventListener('change', async (e) => {
      state.sortBy = e.target.value;
      state.settings.preferredSortBy = state.sortBy;
      await Platform.setStorage('settings', state.settings);
      renderCatalog();
    });

    $('btn-view-grid').addEventListener('click', async () => {
      state.viewMode = 'grid';
      state.settings.preferredCatalogView = 'grid';
      await Platform.setStorage('settings', state.settings);
      $('btn-view-grid').classList.add('active');
      $('btn-view-table').classList.remove('active');
      renderCatalog();
    });
    $('btn-view-table').addEventListener('click', async () => {
      state.viewMode = 'table';
      state.settings.preferredCatalogView = 'table';
      await Platform.setStorage('settings', state.settings);
      $('btn-view-table').classList.add('active');
      $('btn-view-grid').classList.remove('active');
      renderCatalog();
    });

    const handleCatalogClick = async (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        e.stopPropagation();
        const pid = actionEl.dataset.partId;
        const act = actionEl.dataset.action;
        if (act === 'client-view') openClientModal(pid);
        else if (act === 'edit') openEditor(pid);
        else if (act === 'open-filament') openFilamentModal(actionEl.dataset.filId, false);
        else if (act === 'add-queue') openQueueModal(null, pid);
        else if (act === 'duplicate') openEditor(null, pid);
        else if (act === 'toggle-quote') toggleQuoteSelect(pid);
        else if (act === 'stock-inc') await adjustPartStock(pid, 1);
        else if (act === 'stock-dec') await adjustPartStock(pid, -1);
        else if (act === 'print-qr') {
          const p = state.parts.find((x) => x.id === pid);
          if (p) printWarehouseQrLabels([p]);
        } else if (act === 'view-3d') {
          const p = state.parts.find((x) => x.id === pid);
          const ref3D = p ? getFirst3DFileRef(p) : null;
          if (ref3D) await open3DViewerForFileId(ref3D.id, ref3D.name, typeof p !== 'undefined' && p ? p.id : (state.currentClientPart ? state.currentClientPart.id : null));
        } else if (act === 'view-f3d') {
          const p = state.parts.find((x) => x.id === pid);
          const refF3d = p ? getPartF3DRef(p) : null;
          if (refF3d) await openF3DPreviewForFileId(refF3d.id, refF3d.name);
        } else if (act === 'copy-code') {
          try {
            await navigator.clipboard.writeText(pid);
            showToast(`Codice ${pid} copiato!`, 'success');
          } catch { /* ignore */ }
        }
        return;
      }
      const item = e.target.closest('[data-part-id]');
      if (!item) return;
      const pid = item.dataset.partId;
      if (state.clientMode) openClientModal(pid);
      else renderCatalogDetailPanel(pid);
    };
    $('catalog-grid').addEventListener('click', handleCatalogClick);
    $('catalog-table-body').addEventListener('click', handleCatalogClick);

    // Floating Multi-Select Dock (Quote Builder + Batch QR Labels)
    $('btn-open-quote-builder').addEventListener('click', openQuoteBuilderModal);
    $('btn-print-qr-batch').addEventListener('click', () => {
      const selected = state.parts.filter((p) => state.selectedQuoteIds.has(p.id));
      printWarehouseQrLabels(selected);
    });
    $('btn-quote-clear').addEventListener('click', () => {
      state.selectedQuoteIds.clear();
      updateQuoteDockUI();
      renderCatalog();
    });

    // Quote Builder Modal controls
    $('q-discount').addEventListener('input', updateQuoteBuilderSummaryUI);
    $('btn-qm-to-queue').addEventListener('click', unaVolta(sendQuoteDraftToPrintQueue, 'quote-modal'));
    $('btn-qm-whatsapp').addEventListener('click', copyQuoteBuilderWhatsApp);
    $('btn-qm-pdf').addEventListener('click', printQuoteBuilderPdf);

    // Multi-Page Commercial Catalog PDF Generator Controls
    $('btn-open-catalog-pdf').addEventListener('click', openCatalogPdfModal);
    $('cpdf-brand').addEventListener('change', () => { refreshCatalogPdfModelFilter(); updateCatalogPdfPreviewCount(); });
    $('cpdf-model').addEventListener('change', updateCatalogPdfPreviewCount);
    $('cpdf-status').addEventListener('change', updateCatalogPdfPreviewCount);
    $('btn-generate-catalog-pdf').addEventListener('click', generateCatalogPdf);
    $('catalog-pdf-modal').addEventListener('click', (e) => { if (e.target === $('catalog-pdf-modal')) closeModal('catalog-pdf-modal'); });

    // Print Job Queue View & Modal Controls
    $('btn-new-job').addEventListener('click', () => openQueueModal(null, null));
    if ($('btn-new-bundle')) $('btn-new-bundle').addEventListener('click', () => openKitModal());
    if ($('bundle-form')) $('bundle-form').addEventListener('submit', unaVolta(saveBundleForm, 'kit-bundle-modal'));
    if ($('kit-bundle-modal')) $('kit-bundle-modal').addEventListener('click', (e) => { if (e.target === $('kit-bundle-modal')) chiudiModulo('kit-bundle-modal'); });
    if ($('btn-qbm-qty-dec')) $('btn-qbm-qty-dec').addEventListener('click', () => {
      $('qbm-kit-qty').value = String(Math.max(1, (parseInt($('qbm-kit-qty').value || '1', 10) || 1) - 1));
      renderBundleDraftItems();
    });
    if ($('btn-qbm-qty-inc')) $('btn-qbm-qty-inc').addEventListener('click', () => {
      $('qbm-kit-qty').value = String(Math.max(1, (parseInt($('qbm-kit-qty').value || '1', 10) || 1) + 1));
      renderBundleDraftItems();
    });
    if ($('qbm-kit-qty')) $('qbm-kit-qty').addEventListener('input', renderBundleDraftItems);
    if ($('qbm-price')) $('qbm-price').addEventListener('input', updateBundleModalSummary);
    if ($('qbm-priority-seg')) $('qbm-priority-seg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-bprio]');
      if (b) syncBundlePriorityUI(b.dataset.bprio);
    });
    if ($('btn-qbm-add-part')) $('btn-qbm-add-part').addEventListener('click', () => {
      const pid = $('qbm-add-part') ? $('qbm-add-part').value : '';
      if (!pid) return;
      const existing = state.bundleDraftItems.find((x) => x.partId === pid);
      if (existing) {
        existing.qtyPerKit = (existing.qtyPerKit || 1) + 1;
      } else {
        const part = state.parts.find((p) => p.id === pid);
        const curStock = part ? (parseInt(part.stock || 0, 10) || 0) : 0;
        const kitQty = Math.max(1, parseInt(($('qbm-kit-qty') && $('qbm-kit-qty').value) || '1', 10) || 1);
        state.bundleDraftItems.push({
          partId: pid,
          qtyPerKit: 1,
          fromStock: curStock >= kitQty,
          filamentId: (part && part.filamentId) || '',
          printerId: (part && part.printerId) || ''
        });
      }
      $('qbm-add-part').value = '';
      renderBundleDraftItems();
    });
    if ($('qbm-tpl-select')) $('qbm-tpl-select').addEventListener('change', () => {
      const tid = $('qbm-tpl-select').value;
      if ($('btn-qbm-del-tpl')) $('btn-qbm-del-tpl').classList.toggle('hidden', !tid);
      const tpl = (state.kitTemplates || []).find((t) => t.id === tid);
      if (!tpl) return;
      $('qbm-name').value = tpl.name || '';
      $('qbm-price').value = tpl.defaultPrice !== undefined && tpl.defaultPrice !== '' ? String(tpl.defaultPrice) : '';
      $('qbm-notes').value = tpl.notes || '';
      const kitQty = Math.max(1, parseInt($('qbm-kit-qty').value || '1', 10) || 1);
      state.bundleDraftItems = (tpl.items || []).map((it) => {
        const part = state.parts.find((p) => p.id === it.partId);
        const curStock = part ? (parseInt(part.stock || 0, 10) || 0) : 0;
        return {
          partId: it.partId,
          qtyPerKit: it.qtyPerKit || 1,
          fromStock: curStock >= (it.qtyPerKit || 1) * kitQty,
          filamentId: it.filamentId || (part && part.filamentId) || '',
          printerId: it.printerId || (part && part.printerId) || ''
        };
      });
      renderBundleDraftItems();
    });
    if ($('btn-qbm-del-tpl')) $('btn-qbm-del-tpl').addEventListener('click', async () => {
      const tid = $('qbm-tpl-select').value;
      if (!tid) return;
      state.kitTemplates = state.kitTemplates.filter((t) => t.id !== tid);
      await saveKitTemplatesToStorage();
      refreshBundleTemplatePicker();
      showToast('Modello Kit eliminato.', 'info');
    });
    $('btn-queue-empty-new').addEventListener('click', () => openQueueModal(null, null));
    $('btn-queue-empty-reset').addEventListener('click', resetActiveFilters);
    $('queue-kpi-row').addEventListener('click', (e) => {
      const card = e.target.closest('button[data-q-kpi]');
      if (!card) return;
      const k = card.dataset.qKpi;
      if (k === 'urgent') {
        state.queuePriorityFilter = state.queuePriorityFilter === 'overdue' ? '' : 'overdue';
        state.queueStatusFilter = 'active';
      } else {
        state.queuePriorityFilter = '';
        state.queueStatusFilter = k;
      }
      $('queue-status-filters').querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.qstatus === state.queueStatusFilter);
      });
      renderQueueView();
    });
    if ($('queue-view-mode')) {
      $('queue-view-mode').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-qview]');
        if (!btn) return;
        state.queueViewMode = btn.dataset.qview;
        try { localStorage.setItem('pv_queue_view', state.queueViewMode); } catch { /* ignore */ }
        renderQueueView();
      });
    }
    if ($('queue-priority-filter')) {
      $('queue-priority-filter').addEventListener('change', (e) => { state.queuePriorityFilter = e.target.value; renderQueueView(); });
    }
    if ($('queue-sort-select')) {
      $('queue-sort-select').addEventListener('change', (e) => { state.queueSortBy = e.target.value; renderQueueView(); });
    }
    $('jq-filament-id').addEventListener('change', (e) => {
      renderFilamentAvailabilityAlert($('jq-filament-alert'), e.target.value);
      updateQueueModalEstimate();
    });
    if ($('btn-jq-qty-dec')) {
      $('btn-jq-qty-dec').addEventListener('click', () => {
        const inp = $('jq-qty');
        inp.value = String(Math.max(1, (parseInt(inp.value || '1', 10) || 1) - 1));
        updateQueueModalEstimate();
      });
    }
    if ($('btn-jq-qty-inc')) {
      $('btn-jq-qty-inc').addEventListener('click', () => {
        const inp = $('jq-qty');
        inp.value = String(Math.max(1, (parseInt(inp.value || '1', 10) || 1) + 1));
        updateQueueModalEstimate();
      });
    }
    if ($('jq-priority-seg')) {
      $('jq-priority-seg').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-jprio]');
        if (b) { syncQueueModalPriorityUI(b.dataset.jprio); updateQueueModalEstimate(); }
      });
    }
    if ($('jq-due-chips')) {
      $('jq-due-chips').addEventListener('click', (e) => {
        const clr = e.target.closest('button[data-due-clear]');
        if (clr && $('jq-due-date')) { $('jq-due-date').value = ''; updateQueueModalEstimate(); return; }
        const btn = e.target.closest('button[data-due-offset]');
        if (btn && $('jq-due-date')) {
          const dt = new Date();
          dt.setDate(dt.getDate() + (parseInt(btn.dataset.dueOffset, 10) || 0));
          const p2 = (n) => String(n).padStart(2, '0');
          $('jq-due-date').value = `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}`;
          updateQueueModalEstimate();
        }
      });
    }
    $('jq-due-date').addEventListener('change', updateQueueModalEstimate);
    if ($('btn-jq-duplicate')) {
      $('btn-jq-duplicate').addEventListener('click', async () => {
        if (!state.editingJobId) return;
        const jid = state.editingJobId;
        closeModal('queue-modal');
        await duplicateQueueJob(jid);
      });
    }
    $('btn-clear-done-jobs').addEventListener('click', archiveCompletedJobs);
    $('queue-status-filters').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-qstatus]');
      if (!btn) return;
      state.queueStatusFilter = btn.dataset.qstatus;
      $('queue-status-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderQueueView();
    });
    $('queue-printer-filter').addEventListener('change', (e) => { state.queuePrinterFilter = e.target.value; renderQueueView(); });
    $('jq-part-id').addEventListener('change', () => {
      const part = state.parts.find((p) => p.id === $('jq-part-id').value);
      if (part) {
        if (part.filamentId) {
          state.queueFilColorFilter = '';
          refreshQueueFilamentPickerOptions(part.filamentId, { autoSelectSingle: false });
        }
        if (part.printerId) $('jq-printer-id').value = part.printerId;
      }
      renderFilamentAvailabilityAlert($('jq-filament-alert'), $('jq-filament-id').value);
      updateQueueModalEstimate();
    });
    $('jq-qty').addEventListener('input', updateQueueModalEstimate);
    $('jq-status').addEventListener('change', () => {
      const st = $('jq-status').value;
      $('jqm-status-chip').className = jobStatusBadgeClass(st);
      $('jqm-status-chip').textContent = st;
      updateQueueModalEstimate();
    });
    $('queue-form').addEventListener('submit', salvaOrdine);
    $('btn-jq-delete').addEventListener('click', deleteCurrentJob);
    $('queue-modal').addEventListener('click', (e) => { if (e.target === $('queue-modal')) chiudiModulo('queue-modal'); });

    // Multi-Printer Fleet & 3-Tab Configuration Modal (v9.3.20)
    if ($('btn-add-printer')) {
      $('btn-add-printer').addEventListener('click', () => openPrinterModal(null, 'general'));
    }
    if ($('printer-form')) {
      $('printer-form').addEventListener('submit', savePrinterModalForm);
    }
    if ($('printer-modal')) {
      $('printer-modal').addEventListener('click', (e) => { if (e.target === $('printer-modal')) closeModal('printer-modal'); });
    }
    if ($('prnm-tabs')) {
      $('prnm-tabs').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-pmtab]');
        if (b) switchPrinterModalTab(b.dataset.pmtab);
      });
    }
    if ($('pm-bed-preset')) {
      populatePrinterPresetSelect($('pm-bed-preset'), { includeCustom: true, placeholder: '— Seleziona modello stampante (opzionale) —' });
      $('pm-bed-preset').addEventListener('change', (e) => {
        const ps = PRINTER_BED_PRESETS.find((p) => p.key === e.target.value);
        if (!ps) return;
        $('pm-bed-x').value = String(ps.x);
        $('pm-bed-y').value = String(ps.y);
        $('pm-bed-z').value = String(ps.z);
        if ($('pm-name') && !$('pm-name').value.trim()) $('pm-name').value = ps.name;
        if (!state.editingPrinterId) {
          const defPW = inferPrinterDefaultPowerAndWear(ps.key);
          $('pm-watts').value = String(defPW.watts);
          $('pm-wear').value = defPW.wear.toFixed(2);
        }
      });
      ['pm-bed-x', 'pm-bed-y', 'pm-bed-z'].forEach((id) => {
        const el = $(id);
        if (el) {
          el.addEventListener('input', () => {
            $('pm-bed-preset').value = findBedPresetKey($('pm-bed-x').value, $('pm-bed-y').value, $('pm-bed-z').value);
          });
        }
      });
    }
    if ($('pm-maint-presets')) {
      $('pm-maint-presets').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-mhours]');
        if (!b) return;
        $('pm-maint-interval').value = b.dataset.mhours;
        refreshPrinterModalMaintPreview(state.editingPrinterId ? findPrinterById(state.editingPrinterId) : null);
      });
    }
    ['pm-maint-interval', 'pm-maint-since'].forEach((id) => {
      if ($(id)) $(id).addEventListener('input', () => {
        refreshPrinterModalMaintPreview(state.editingPrinterId ? findPrinterById(state.editingPrinterId) : null);
      });
    });
    if ($('btn-pm-reset-maint')) {
      $('btn-pm-reset-maint').addEventListener('click', async () => {
        if (state.editingPrinterId) {
          await resetPrinterMaintenance(state.editingPrinterId);
          $('pm-maint-since').value = '0';
        } else {
          $('pm-maint-since').value = '0';
          refreshPrinterModalMaintPreview(null);
        }
      });
    }
    if ($('btn-pm-test-lan')) {
      $('btn-pm-test-lan').addEventListener('click', async () => {
        if (!window.PVBambuBridge || !window.PVBambuBridge.isDesktop()) {
          showToast("La connessione LAN live è attiva nell'App Desktop PartVault.", "info");
          return;
        }
        if (!state.editingPrinterId) {
          showToast('Salva prima la stampante per avviare la connessione LAN.', 'info');
          return;
        }
        await window.PVBambuBridge.reconnectPrinter(state.editingPrinterId);
        showToast('Riconnessione MQTT LAN avviata...', 'info');
      });
    }
    if ($('btn-pm-delete')) {
      $('btn-pm-delete').addEventListener('click', () => {
        if (state.editingPrinterId) deletePrinterById(state.editingPrinterId);
      });
    }
    if ($('f-dimensions')) {
      $('f-dimensions').addEventListener('input', () => { updateEditorBedFitBadge(); aggiornaContoPiatto(); });
    }
    if ($('jq-printer-id')) {
      $('jq-printer-id').addEventListener('change', updateQueueModalEstimate);
    }
    if ($('v3d-printer-plate')) {
      $('v3d-printer-plate').addEventListener('change', (e) => applyViewer3DBuildPlate(e.target.value));
    }
    $('f-printer-id').addEventListener('change', (e) => applySelectedPrinterToEditor(e.target.value, true));
    $('btn-open-printer-settings').addEventListener('click', async () => {
      await requestCloseEditor();
      if ($('editor-modal').classList.contains('hidden')) {
        switchView('settings');
        switchSettingsTab('printers');
      }
    });

    // Revision Comparison & Archived Attachments Toggle
    $('rev-cmp-a').addEventListener('change', renderRevisionComparison);
    $('rev-cmp-b').addEventListener('change', renderRevisionComparison);
    $('f-show-archived-files').addEventListener('change', (e) => {
      state.showArchivedFiles = !!e.target.checked;
      renderEditorFileList('attachment', state.editorAttachments, $('editor-attach-list'));
    });

    // 3D Viewer Modal controls
    $('btn-close-v3d').addEventListener('click', close3DViewer);
    $('viewer3d-modal').addEventListener('click', (e) => { if (e.target === $('viewer3d-modal')) close3DViewer(); });
    $('v3d-shot-bg').addEventListener('change', (e) => applyViewer3DBackground(e.target.value, true));
    $('btn-v3d-grid').addEventListener('click', () => {
      const visible = Viewer3D.toggleGrid();
      $('btn-v3d-grid').classList.toggle('active', visible);
    });
    $('btn-v3d-reset').addEventListener('click', () => {
      Viewer3D.resetCamera();
      setViewer3DActivePresetButton('iso');
    });
    $('btn-v3d-download-png').addEventListener('click', download3DViewerSnapshotPng);
    $('btn-v3d-snapshot').addEventListener('click', capture3DViewerSnapshotAsCover);

    // Command Palette (Ctrl+K) Controls
    $('btn-open-cmd-palette').addEventListener('click', openCommandPalette);
    $('cmd-palette-modal').addEventListener('click', (e) => { if (e.target === $('cmd-palette-modal')) closeCommandPalette(); });
    const debouncedCmdRender = debounce(() => { state.cmdPaletteIndex = 0; renderCommandPalette(); }, 55);
    $('cmd-palette-input').addEventListener('input', debouncedCmdRender);
    $('cmd-palette-input').addEventListener('keydown', (e) => {
      const len = state.cmdPaletteItems.length;
      if (e.key === 'ArrowDown' && len > 0) {
        e.preventDefault();
        state.cmdPaletteIndex = (state.cmdPaletteIndex + 1) % len;
        const rows = $('cmd-palette-list').querySelectorAll('.cmd-item');
        rows.forEach((el) => {
          const act = Number(el.dataset.cmdIdx) === state.cmdPaletteIndex;
          el.classList.toggle('active', act);
          if (act) el.scrollIntoView({ block: 'nearest' });
        });
      } else if (e.key === 'ArrowUp' && len > 0) {
        e.preventDefault();
        state.cmdPaletteIndex = (state.cmdPaletteIndex - 1 + len) % len;
        const rows = $('cmd-palette-list').querySelectorAll('.cmd-item');
        rows.forEach((el) => {
          const act = Number(el.dataset.cmdIdx) === state.cmdPaletteIndex;
          el.classList.toggle('active', act);
          if (act) el.scrollIntoView({ block: 'nearest' });
        });
      } else if (e.key === 'Enter' && len > 0) {
        e.preventDefault();
        executeCommandPaletteItem(state.cmdPaletteIndex);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeCommandPalette();
      }
    });

    // Printer Maintenance Reminder Banner Controls
    $('btn-maint-banner-open').addEventListener('click', () => {
      switchView('settings');
      switchSettingsTab('printers');
    });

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
          switchView('settings');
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

    const edModeBtn = $('btn-editor-mode-toggle');
    if (edModeBtn) {
      edModeBtn.addEventListener('click', () => applyEditorQuickMode(!state.editorQuickMode, true));
    }
    const edExpBtn = $('btn-editor-expand-adv');
    if (edExpBtn) {
      edExpBtn.addEventListener('click', () => applyEditorQuickMode(false, true));
    }
    $('btn-maint-banner-dismiss').addEventListener('click', () => {
      state.maintBannerDismissed = true;
      $('maint-reminder-banner').classList.add('hidden');
    });

    // Filament Spool Quick 100% Refill Button
    $('btn-fil-refill').addEventListener('click', () => {
      const initG = Math.max(50, parseFloat($('fil-initial-g').value) || 1000);
      $('fil-remaining-g').value = String(initG);
      $('fil-availability').value = 'Disponibile';
      showToast(`Bobina ricaricata a ${initG} g (Disponibile).`, 'success');
    });

    // SpoolmanDB Search & Refresh Controls inside #filament-modal
    const debouncedSmdbSearch = debounce(renderSpoolmanSearchResults, 60);
    $('smdb-search-input').addEventListener('input', debouncedSmdbSearch);
    $('btn-smdb-clear').addEventListener('click', () => {
      $('smdb-search-input').value = '';
      renderSpoolmanSearchResults();
      $('smdb-search-input').focus();
    });
    $('btn-smdb-clear-color').addEventListener('click', () => {
      setSpoolmanColorFilter(null, null, true);
    });
    $('btn-smdb-refresh').addEventListener('click', () => initSpoolmanDbInModal(true));
    if ($('btn-fil-lookup-barcode')) {
      $('btn-fil-lookup-barcode').addEventListener('click', async () => {
        const bc = $('fil-barcode') ? $('fil-barcode').value.trim() : '';
        if (!bc || bc.length < 6) {
          showToast('Inserisci o scansiona prima un codice EAN/UPC valido.', 'info');
          return;
        }
        await resolveBarcodeSmart(bc, { openModalIfNew: false });
      });
    }

    // Pesa Bobina Calculator Controls (#weigh-spool-modal)
    $('btn-fil-open-weigh').addEventListener('click', () => openWeighSpoolModal({ mode: 'form' }));
    $('ws-gross-g').addEventListener('input', updateWeighSpoolPreview);
    $('ws-tare-g').addEventListener('input', () => {
      renderWeighTarePresets($('ws-tare-g').value);
      updateWeighSpoolPreview();
    });
    $('weigh-spool-form').addEventListener('submit', submitWeighSpoolForm);
    $('weigh-spool-modal').addEventListener('click', (e) => {
      if (e.target === $('weigh-spool-modal')) closeModal('weigh-spool-modal');
    });
    $('btn-v3d-rotate').addEventListener('click', () => {
      const active = Viewer3D.toggleAutoRotate();
      $('btn-v3d-rotate').textContent = active ? 'Pausa' : 'Riprendi';
    });
    $('btn-v3d-wire').addEventListener('click', () => {
      const wf = Viewer3D.toggleWireframe();
      $('btn-v3d-wire').textContent = wf ? 'Solido' : 'Wireframe';
      $('btn-v3d-wire').classList.toggle('active', wf);
    });
    if ($('btn-v3d-overhang')) {
      $('btn-v3d-overhang').addEventListener('click', () => {
        const on = Viewer3D.toggleOverhang();
        $('btn-v3d-overhang').classList.toggle('active', on);
        if ($('v3d-overhang-angle')) $('v3d-overhang-angle').classList.toggle('hidden', !on);
      });
    }
    if ($('v3d-overhang-angle')) {
      $('v3d-overhang-angle').addEventListener('change', (e) => {
        Viewer3D.setOverhangAngle(parseInt(e.target.value, 10) || 45);
      });
    }
    $('v3d-view-presets').addEventListener('click', (e) => {
      const vBtn = e.target.closest('button[data-v3d-view]');
      if (vBtn) {
        Viewer3D.setPresetView(vBtn.dataset.v3dView);
        setViewer3DActivePresetButton(vBtn.dataset.v3dView);
        $('btn-v3d-rotate').textContent = 'Riprendi';
        return;
      }
      const mBtn = e.target.closest('button[data-v3d-mat]');
      if (mBtn) {
        Viewer3D.setMaterial(mBtn.dataset.v3dMat);
        $('v3d-view-presets').querySelectorAll('.v3d-swatch').forEach((s) => s.classList.toggle('active', s === mBtn));
      }
    });
    $('btn-v3d-apply-dims').addEventListener('click', () => {
      const dims = Viewer3D.getCurrentDimensionsText();
      if (dims) {
        $('f-dimensions').value = dims;
        updateEditorBedFitBadge();
        setEditorDirty(true);
        showToast(`Misure applicate alla scheda: ${dims}`, 'success');
      }
    });
    ['v3d-est-mat', 'v3d-est-infill', 'v3d-est-walls'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('change', updateViewer3DWeightEstimator);
    });
    if ($('btn-v3d-apply-weight')) {
      $('btn-v3d-apply-weight').addEventListener('click', () => {
        const g = state.viewer3dLastEstGrams;
        if (g && g > 0 && $('f-weight')) {
          const rounded = Math.max(1, Math.round(g));
          $('f-weight').value = String(rounded);
          $('f-weight').dispatchEvent(new Event('input', { bubbles: true }));
          setEditorDirty(true);
          showToast(`Peso stimato applicato alla scheda: ${rounded} g`, 'success');
        }
      });
    }
    $('btn-qm-reset').addEventListener('click', () => {
      svuotaCampiPreventivo();
      updateQuoteBuilderSummaryUI();
    });

    // Asset DB controls
    $('asset-mode-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-amode]');
      if (!btn) return;
      state.assetMode = btn.dataset.amode;
      $('asset-mode-tabs').querySelectorAll('.seg-btn').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      renderAssetsView();
    });
    $('asset-type-filter').addEventListener('change', (e) => { state.assetTypeFilter = e.target.value; renderAssetsView(); });
    $('asset-brand-filter').addEventListener('change', (e) => { state.assetBrandFilter = e.target.value; renderAssetsView(); });
    $('asset-sync-filter').addEventListener('change', (e) => { state.assetSyncFilter = e.target.value; renderAssetsView(); });
    $('btn-assets-gallery').addEventListener('click', () => {
      state.assetView = 'gallery';
      $('btn-assets-gallery').classList.add('active');
      $('btn-assets-list').classList.remove('active');
      renderAssetsView();
    });
    $('btn-assets-list').addEventListener('click', () => {
      state.assetView = 'list';
      $('btn-assets-list').classList.add('active');
      $('btn-assets-gallery').classList.remove('active');
      renderAssetsView();
    });
    $('btn-clean-orphans').addEventListener('click', cleanOrphanFiles);
    $('btn-export-csv').addEventListener('click', exportPartsCsv);

    // Bundle Inspector Modal controls
    $('bundle-modal-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-bmtab]');
      if (btn) switchBundleModalTab(btn.dataset.bmtab);
    });
    $('bm-btn-open-editor').addEventListener('click', () => {
      const pid = state.currentBundlePartId;
      closeModal('bundle-modal');
      if (pid) openEditor(pid);
    });
    $('bm-btn-print-qr').addEventListener('click', () => {
      const p = state.parts.find((x) => x.id === state.currentBundlePartId);
      if (p) printWarehouseQrLabels([p]);
    });
    $('bm-btn-download-all').addEventListener('click', downloadAllBundleFiles);

    // Modals close
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => (MODULI[btn.dataset.closeModal] ? chiudiModulo(btn.dataset.closeModal) : closeModal(btn.dataset.closeModal)));
    });
    ['client-modal', 'bundle-modal', 'quote-modal'].forEach((mid) => {
      $(mid).addEventListener('click', (e) => { if (e.target === $(mid)) closeModal(mid); });
    });

    // Editor Drawer controls
    $('btn-editor-close-top').addEventListener('click', requestCloseEditor);
    $('btn-editor-cancel').addEventListener('click', requestCloseEditor);
    $('editor-modal').addEventListener('click', (e) => { if (e.target === $('editor-modal')) requestCloseEditor(); });

    $('btn-editor-print-qr').addEventListener('click', () => {
      const p = state.parts.find((x) => x.id === state.editingPartId);
      if (p) printWarehouseQrLabels([p]);
    });

    const debouncedRecomputeFilenames = debounce(() => recomputeEditorFilenames(), 120);
    $('f-name').addEventListener('input', debouncedRecomputeFilenames);
    $('btn-regen-id').addEventListener('click', () => {
      updateCodeBreakdownAndAutoId(true);
      setEditorDirty(true);
      showToast(`Codice aggiornato a ${$('f-id').value}`, 'info');
    });
    $('btn-copy-id').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('f-id').value);
      showToast('Codice copiato negli appunti!', 'success');
    });

    // Print Time + Real Production Cost listeners (Materiale + Corrente + Usura + Ferramenta + Manodopera)
    ['f-print-h', 'f-print-m', 'f-cost', 'f-power-cost', 'f-wear-cost', 'f-hardware-cost', 'f-labor-cost', 'f-price'].forEach((id) => {
      $(id).addEventListener('input', updateEditorEconomics);
    });
    $('f-power-kwh').addEventListener('input', updatePowerCostFromKwh);
    $('f-energy-rate').addEventListener('input', () => {
      if ($('f-power-kwh').value !== '') updatePowerCostFromKwh();
    });
    $('btn-reset-wear-default').addEventListener('click', () => {
      $('f-wear-cost').value = costiDaiTempi().usura.toFixed(2);
      setEditorDirty(true);
      updateEditorEconomics();
      showToast(`Usura stampante ripristinata a ${formatMoney(costiDaiTempi().usura)}.`, 'info');
    });

    // Filament Picker inside Part Editor
    $('f-filament-id').addEventListener('change', (e) => applySelectedFilamentToEditor(e.target.value));
    $('btn-quick-add-filament').addEventListener('click', () => openFilamentModal(null, true));

    // Filament Library View & Modal Controls (v3.5)
    $('btn-new-filament').addEventListener('click', () => openFilamentModal(null, false));
    if ($('btn-smart-spool-rec')) {
      $('btn-smart-spool-rec').addEventListener('click', () => {
        if (window.PVSpoolRecognizer) window.PVSpoolRecognizer.open({ tab: 'local' });
      });
    }
    if ($('btn-fm-smart-rec')) {
      $('btn-fm-smart-rec').addEventListener('click', () => {
        closeModal('filament-modal');
        if (window.PVSpoolRecognizer) window.PVSpoolRecognizer.open({ tab: 'register' });
      });
    }
    if ($('btn-fil-write-nfc')) {
      $('btn-fil-write-nfc').addEventListener('click', () => {
        const code = ($('fil-code') && $('fil-code').value.trim()) || '';
        if (window.PVSpoolRecognizer && code) window.PVSpoolRecognizer.writeNfcSpoolTag(code);
      });
    }
    $('btn-fil-empty-new').addEventListener('click', () => openFilamentModal(null, false));
    $('btn-fil-load-demo').addEventListener('click', loadDemoFilaments);
    $('btn-export-filaments-csv').addEventListener('click', exportFilamentsCsv);
    $('btn-print-filaments-qr').addEventListener('click', () => printFilamentQrLabels(getFilteredFilaments()));

    $('fil-kpi-row').addEventListener('click', (e) => {
      const card = e.target.closest('button[data-fil-kpi]');
      if (!card) return;
      state.filAvailabilityFilter = card.dataset.filKpi;
      $('fil-availability-filters').querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.favail === state.filAvailabilityFilter);
      });
      renderFilamentsView();
    });
    $('fil-availability-filters').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-favail]');
      if (!btn) return;
      state.filAvailabilityFilter = btn.dataset.favail;
      $('fil-availability-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderFilamentsView();
    });
    $('fil-type-filter').addEventListener('change', (e) => { state.filTypeFilter = e.target.value; renderFilamentsView(); });
    ['btn-fil-more-actions', 'btn-fil-more-actions-m'].filter((id) => $(id)).forEach((id) => {
      $(id).addEventListener('click', (e) => {
        const relOpen = $('view-filaments').classList.contains('fil-show-reliability');
        openFilMenu(e.currentTarget, [
          { label: 'Riconosci bobina', hint: 'Barcode, QR, colore, voce o NFC', run: () => $('btn-smart-spool-rec').click() },
          { label: 'Etichette QR', hint: 'Delle bobine mostrate', run: () => $('btn-print-filaments-qr').click() },
          { label: 'Esporta CSV', run: () => $('btn-export-filaments-csv').click() },
          { label: relOpen ? 'Nascondi affidabilità per marca' : 'Affidabilità per marca', hint: 'Valutazioni A–F', run: () => { $('view-filaments').classList.toggle('fil-show-reliability'); } }
        ]);
      });
    });
    if ($('fil-detail-backdrop')) $('fil-detail-backdrop').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeFilamentDetail(); });
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (document.getElementById('pv-fil-menu')) { closeFilMenu(); e.stopImmediatePropagation(); return; }
      if (state.filSelectedGroup && state.activeView === 'filaments' && !document.querySelector('.modal-backdrop:not(.hidden)')) closeFilamentDetail();
    });
    window.addEventListener('resize', () => {
      closeFilMenu();
      if (state.filSelectedGroup && state.activeView === 'filaments') syncFilamentDetailChrome(true);
    });
    window.addEventListener('scroll', () => {
      const m = document.getElementById('pv-fil-menu');
      if (m && Date.now() - Number(m.dataset.openedAt || 0) > 300) closeFilMenu();
    }, { passive: true });
    if ($('btn-fil-more-filters')) {
      $('btn-fil-more-filters').addEventListener('click', (e) => {
        const tb = e.currentTarget.closest('.toolbar');
        const open = !tb.classList.contains('fil-show-more');
        tb.classList.toggle('fil-show-more', open);
        e.currentTarget.setAttribute('aria-expanded', open ? 'true' : 'false');
        e.currentTarget.textContent = open ? 'Meno filtri' : 'Altri filtri';
      });
    }
    $('fil-model-filter').addEventListener('change', (e) => { state.filModelFilter = e.target.value; renderFilamentsView(); });
    $('fil-color-filter').addEventListener('change', (e) => { state.filColorFilter = e.target.value; renderFilamentsView(); });
    $('fil-grade-filter').addEventListener('change', (e) => { state.filGradeFilter = e.target.value; renderFilamentsView(); });
    $('fil-grade-selector').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-grade]');
      if (btn) syncFilamentGradeSelectorUI(btn.dataset.grade);
    });

    // Thermal & A4 Label Print Modal Controls
    $('lp-format-grid').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-fmt]');
      if (!b || !state.pendingLabelPrint) return;
      state.pendingLabelPrint.format = b.dataset.fmt;
      updateLabelPrintModalPreview();
    });
    $('btn-lp-print-now').addEventListener('click', executePendingLabelPrint);
    $('btn-lp-save-png').addEventListener('click', savePendingLabelAsPng);
    $('label-print-modal').addEventListener('click', (e) => {
      if (e.target === $('label-print-modal')) closeModal('label-print-modal');
    });

    // Audit Fix 6: Consistent backdrop click close on remaining modals
    $('btn-psm-edit').addEventListener('click', () => {
      const pid = state.currentSummaryPartId;
      closeModal('part-summary-modal');
      if (pid) openEditor(pid);
    });
    $('btn-psm-delete').addEventListener('click', async () => {
      const pid = state.currentSummaryPartId;
      if (pid) await deletePartById(pid, { fromEditor: false });
    });
    $('btn-psm-duplicate').addEventListener('click', () => {
      const pid = state.currentSummaryPartId;
      closeModal('part-summary-modal');
      if (pid) openEditor(null, pid);
    });
    $('btn-psm-queue').addEventListener('click', () => {
      const pid = state.currentSummaryPartId;
      closeModal('part-summary-modal');
      if (pid) openQueueModal(null, pid);
    });
    $('btn-psm-client').addEventListener('click', () => {
      const pid = state.currentSummaryPartId;
      closeModal('part-summary-modal');
      if (pid) openClientModal(pid);
    });
    if ($('btn-psm-whatsapp')) {
      $('btn-psm-whatsapp').addEventListener('click', () => {
        const pid = state.currentSummaryPartId;
        if (pid && window.PVClientCardShare) window.PVClientCardShare.open(pid);
      });
    }
    $('btn-psm-qr').addEventListener('click', () => {
      const pid = state.currentSummaryPartId;
      const p = state.parts.find((x) => x.id === pid);
      if (p) printWarehouseQrLabels([p]);
    });
    $('btn-psm-movimenti').addEventListener('click', () => { if (state.currentSummaryPartId) window.PVMagazzino.apriMovimenti('ricambio', state.currentSummaryPartId); });
    $('btn-f-movimenti').addEventListener('click', () => { if (state.editingPartId) window.PVMagazzino.apriMovimenti('ricambio', state.editingPartId); else showToast('Salva la scheda: i movimenti partono da lì.', 'info'); });
    $('btn-psm-stock-inc').addEventListener('click', async () => {
      const pid = state.currentSummaryPartId;
      if (!pid) return;
      await adjustPartStock(pid, 1);
      const p = state.parts.find((x) => x.id === pid);
      if (p) $('psm-stock-val').textContent = String(p.stock || 0);
    });
    $('btn-psm-stock-dec').addEventListener('click', async () => {
      const pid = state.currentSummaryPartId;
      if (!pid) return;
      await adjustPartStock(pid, -1);
      const p = state.parts.find((x) => x.id === pid);
      if (p) $('psm-stock-val').textContent = String(p.stock || 0);
    });

    for (const mid of ['part-summary-modal', 'quote-modal', 'bundle-modal', 'client-modal']) {
      $(mid).addEventListener('click', (e) => { if (e.target === $(mid)) closeModal(mid); });
    }

    // Audit Fix 8: Real-time Cross-Tab Sync (Side Panel <-> Full Studio)
    const handleExternalDataSync = debounce(async () => {
      if (state.syncInFlight) return;
      await loadFilaments();
      await loadPrinters();
      await loadPrintQueue();
      await reloadData();
    }, 150);

    if (pvBroadcast) {
      pvBroadcast.onmessage = (ev) => {
        if (ev && ev.data && ev.data.type === 'pv-data-changed') {
          if (ev.data.reason === 'unlock') {
            $('lock-screen').classList.add('hidden');
          } else {
            handleExternalDataSync();
          }
        }
      };
    }
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && (changes.filaments_v1 || changes.printQueue_v1 || changes.printers_v1)) {
          if (Date.now() < ignoreSelfStorageUntil) return;
          handleExternalDataSync();
        }
      });
    }
    $('fil-location-filter').addEventListener('change', (e) => { state.filLocationFilter = e.target.value; renderFilamentsView(); });
    $('fil-sort-select').addEventListener('change', (e) => { state.filSortBy = e.target.value; renderFilamentsView(); });
    $('btn-fil-view-grid').addEventListener('click', () => {
      state.filViewMode = 'grid';
      $('btn-fil-view-grid').classList.add('active');
      $('btn-fil-view-table').classList.remove('active');
      renderFilamentsView();
    });
    $('btn-fil-view-table').addEventListener('click', () => {
      state.filViewMode = 'table';
      $('btn-fil-view-table').classList.add('active');
      $('btn-fil-view-grid').classList.remove('active');
      renderFilamentsView();
    });

    // Live Modello - Tipo - Colore Auto-Code Generation
    ['fil-model', 'fil-type', 'fil-color-name'].forEach((fid) => {
      $(fid).addEventListener('input', () => updateFilamentAutoCode(false));
    });
    $('fil-code').addEventListener('input', () => {
      state.filCodeManuallyEdited = true;
      $('fm-code-badge').textContent = $('fil-code').value.trim().toUpperCase() || 'MOD-TIP-COL';
    });
    $('btn-fil-regen-code').addEventListener('click', () => {
      updateFilamentAutoCode(true);
      showToast(`Codice rigenerato: ${$('fil-code').value}`, 'info');
    });
    $('fil-color-presets').addEventListener('click', (e) => {
      const dot = e.target.closest('button[data-hex]');
      if (!dot) return;
      $('fil-color-hex').value = dot.dataset.hex;
      $('fil-color-name').value = dot.dataset.name;
      syncFilamentColorPresetHighlight();
      updateFilamentAutoCode(false);
      setSpoolmanColorFilter(dot.dataset.hex, dot.dataset.name, true);
    });
    const debouncedHexSmdbFilter = debounce(() => {
      setSpoolmanColorFilter($('fil-color-hex').value, $('fil-color-name').value.trim() || $('fil-color-hex').value, true);
    }, 120);
    $('fil-color-hex').addEventListener('input', () => {
      syncFilamentColorPresetHighlight();
      debouncedHexSmdbFilter();
    });
    $('fil-color-name').addEventListener('input', syncFilamentColorPresetHighlight);
    $('btn-open-fil-url').addEventListener('click', () => {
      const u = sanitizeExternalUrl($('fil-purchase-url').value);
      if (u) { $('fil-purchase-url').value = u; window.open(u, '_blank', 'noopener,noreferrer'); }
      else showToast('Inserisci un link d\'acquisto valido (es. https://...).', 'info');
    });
    $('filament-form').addEventListener('submit', salvaBobina);
    $('btn-fil-delete').addEventListener('click', deleteCurrentFilament);
    $('btn-fil-print-qr').addEventListener('click', () => {
      const f = findFilamentById(state.editingFilamentId);
      if (f) printFilamentQrLabels([f]);
    });
    $('filament-modal').addEventListener('click', (e) => { if (e.target === $('filament-modal')) chiudiModulo('filament-modal'); });

    $('status-selector').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-val]');
      if (!btn) return;
      setEditorStatus(btn.dataset.val);
      setEditorDirty(true);
    });

    // Notes, Revisions & Stock tabs
    document.querySelectorAll('[data-toggle-kpi]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = $(btn.dataset.toggleKpi);
        if (!target) return;
        const nowExpanded = target.classList.toggle('kpi-collapsed') === false;
        btn.setAttribute('aria-expanded', String(nowExpanded));
        const caret = btn.querySelector('.pv-kpi-strip-caret');
        if (caret) caret.textContent = nowExpanded ? 'Chiudi ▴' : 'Dettagli ▾';
      });
    });
    ['f-notes', 'f-client-notes', 'f-stock', 'f-stock-min', 'f-stock-loc'].forEach((id) => {
      $(id).addEventListener('input', updateNotesTabDots);
    });
    $('btn-bump-revision').addEventListener('click', bumpEditorRevision);

    // 3-Tab Media Dock switcher
    if ($('editor-main-tabs')) {
      $('editor-main-tabs').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-edtab]');
        if (b) switchEditorTab(b.dataset.edtab);
      });
    }
    if ($('part-form')) {
      $('part-form').addEventListener('invalid', (e) => {
        const panel = e.target && e.target.closest && e.target.closest('[data-ed-panel]');
        if (!panel) return;
        const pKey = panel.dataset.edPanel;
        const targetTab = (pKey === 'cost') ? 'print' : pKey;
        if (targetTab && state.editorActiveTab !== targetTab) {
          switchEditorTab(targetTab);
        }
      }, true);
    }
    $('media-dock-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mtab]');
      if (btn) switchMediaDockTab(btn.dataset.mtab);
    });

    // Auto-calculator & multiplier chips (multiplies total production cost!)
    $('btn-toggle-calc').addEventListener('click', () => $('filament-calc-box').classList.toggle('hidden'));
    ancheMarca = new CreatableCombobox({
      inputEl: $('f-anche-marca'), toggleEl: $('f-anche-marca-toggle'), menuEl: $('f-anche-marca-menu'),
      allowEmpty: false, addPrefix: 'Usa', nextCodeProvider: (q) => previewBrandCode(q),
      onSelect: (v) => { ancheModello.setValue(''); ancheModello.setOptions(getModelComboItems(v).map((x) => Object.assign(x, { removable: false }))); },
      onAdd: () => ancheModello.setOptions([]),
      onChange: (v) => ancheModello.setOptions(getModelComboItems(v).map((x) => Object.assign(x, { removable: false })))
    });
    ancheModello = new CreatableCombobox({
      inputEl: $('f-anche-modello'), toggleEl: $('f-anche-modello-toggle'), menuEl: $('f-anche-modello-menu'),
      allowEmpty: true, emptyLabel: 'Tutta la marca', addPrefix: 'Usa', nextCodeProvider: (q) => previewModelCode(ancheMarca.getValue(), q)
    });
    $('btn-mis-nuovo').addEventListener('click', () => window.PVPezzi.apri());
    $('btn-f-misure').addEventListener('click', () => (state.editingPartId ? cambiaMisure(state.editingPartId) : window.PVPezzi.apri({ tipo: state.editorMisure.t, valori: state.editorMisure.v })));
    $('btn-psm-misure').addEventListener('click', () => { const id = state.currentSummaryPartId; closeModal('part-summary-modal'); cambiaMisure(id); });
    $('btn-anche-nuovo').addEventListener('click', () => apriAnche(true));
    $('btn-anche-annulla').addEventListener('click', () => apriAnche(false));
    $('btn-anche-ok').addEventListener('click', aggiungiAnche);

    const campiPiatto = ['f-plate-pieces', 'f-plate-h', 'f-plate-m'];
    campiPiatto.forEach((id) => {
      $(id).addEventListener('focus', () => { costiPrima = costiDaiTempi(); });
      $(id).addEventListener('input', () => seguiIlPiatto(costiPrima || costiDaiTempi()));
      $(id).addEventListener('blur', () => { const p = leggiPiatto(); if (parseInt($('f-plate-m').value, 10) >= 60) scriviPiatto(p); });
    });
    $('btn-plate-stima').addEventListener('click', () => {
      const prima = costiDaiTempi();
      $('f-plate-pieces').value = String(stimaPezziPiatto().n);
      setEditorDirty(true);
      seguiIlPiatto(prima);
      $('f-plate-h').focus();
    });

    $('btn-calc-cost').addEventListener('click', () => {
      $('btn-calc-cost').classList.remove('btn-calc-stale');
      computeAutoFilamentAndEnergyCost(false);
    });
    $('f-weight').addEventListener('input', () => {
      if ($('f-weight').value !== '' && $('f-cost').value !== '') {
        $('btn-calc-cost').classList.add('btn-calc-stale');
      }
    });
    $('price-mult-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('button[data-mult]');
      if (!chip) return;
      const tot = getEditorTotalProductionCost();
      if (tot === null || tot <= 0) {
        showToast('Inserisci prima almeno un costo di produzione.', 'info');
        return;
      }
      $('f-price').value = (tot * parseFloat(chip.dataset.mult)).toFixed(2);
      setEditorDirty(true);
      updateEditorEconomics();
    });

    $('part-form').addEventListener('input', () => setEditorDirty(true));
    $('part-form').addEventListener('change', () => setEditorDirty(true));
    $('part-form').addEventListener('submit', saveEditorForm);

    $('btn-delete-part').addEventListener('click', deleteCurrentPart);
    $('btn-duplicate-part').addEventListener('click', async () => {
      if (!state.editingPartId) return;
      const srcId = state.editingPartId;
      if (state.editorDirty) {
        const ok = await showConfirm({
          title: 'Duplica Scheda',
          message: 'Duplicare l\'ultima versione salvata scartando le modifiche correnti?',
          okText: 'Duplica',
          danger: false
        });
        if (!ok) return;
      }
      openEditor(null, srcId);
    });
    $('btn-preview-client').addEventListener('click', () => {
      if (state.editingPartId) openClientModal(state.editingPartId);
    });

    $('btn-open-autodesk').addEventListener('click', () => {
      const u = sanitizeExternalUrl($('f-autodesk').value);
      if (u) { $('f-autodesk').value = u; window.open(u, '_blank', 'noopener,noreferrer'); }
      else showToast('Inserisci un link Autodesk valido (es. https://a360.co/...).', 'info');
    });
    $('btn-open-3mf').addEventListener('click', () => {
      const u = sanitizeExternalUrl($('f-link3mf').value);
      if (u) { $('f-link3mf').value = u; window.open(u, '_blank', 'noopener,noreferrer'); }
      else showToast('Inserisci un link 3mf valido.', 'info');
    });

    const bindDropzone = (dropEl, inputEl, handler) => {
      dropEl.addEventListener('click', () => inputEl.click());
      inputEl.addEventListener('change', (e) => { handler(e.target.files); inputEl.value = ''; });
      dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('dragover'); });
      dropEl.addEventListener('dragleave', () => dropEl.classList.remove('dragover'));
      dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('dragover'); handler(e.dataTransfer.files); });
    };

    const autoPowerOnTimeBlur = () => {
      normalizePrintTimeInputs();
      aggiornaContoPiatto();
      const mins = minutiPerPezzo();
      if (mins > 0 && $('f-power-kwh').value === '' && $('f-power-cost').value === '') {
        const watts = parseFloat($('f-printer-watts').value) || (state.settings.defaultPrinterWatts ?? 150);
        const eRate = parseFloat($('f-energy-rate').value) || (state.settings.defaultEnergyRate ?? 0.30);
        const kwh = (mins / 60) * (watts / 1000);
        $('f-power-kwh').value = kwh.toFixed(2);
        $('f-power-cost').value = (kwh * eRate).toFixed(2);
      }
      updateEditorEconomics();
    };
    $('f-print-m').addEventListener('blur', autoPowerOnTimeBlur);
    $('f-print-h').addEventListener('blur', autoPowerOnTimeBlur);

    bindDropzone($('photo-dropzone'), $('photo-input'), (files) => addPhotosToEditor(files));
    $('btn-editor-camera').addEventListener('click', () => {
      $('photo-camera-input').value = '';
      $('photo-camera-input').click();
    });
    $('photo-camera-input').addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        addPhotosToEditor(Array.from(e.target.files));
      }
    });
    bindDropzone($('attach-dropzone'), $('attach-input'), (files) => addGenericFilesToEditor('attachment', files));
    bindDropzone($('asset-dropzone'), $('asset-input'), (files) => addGenericFilesToEditor('asset', files));

    // Global Smart Drag & Drop anywhere inside the Editor Drawer!
    let globalDragDepth = 0;
    const drawerSheet = $('editor-drawer-sheet');
    const globalOverlay = $('editor-global-drop');
    drawerSheet.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      globalDragDepth++;
      globalOverlay.classList.remove('hidden');
    });
    drawerSheet.addEventListener('dragover', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
    });
    drawerSheet.addEventListener('dragleave', () => {
      globalDragDepth = Math.max(0, globalDragDepth - 1);
      if (globalDragDepth === 0) globalOverlay.classList.add('hidden');
    });
    drawerSheet.addEventListener('drop', async (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
      // Avoid double handling if dropped directly onto a specific dropzone
      if (e.target.closest('.dropzone')) {
        globalDragDepth = 0;
        globalOverlay.classList.add('hidden');
        return;
      }
      e.preventDefault();
      globalDragDepth = 0;
      globalOverlay.classList.add('hidden');

      const dropped = Array.from(e.dataTransfer.files);
      const imgs = [];
      const cad3d = [];
      const docs = [];
      for (const f of dropped) {
        if (f.type && f.type.startsWith('image/')) imgs.push(f);
        else if (/\.(3mf|stl|step|stp|f3d|f3z|obj|gcode|iges|igs)$/i.test(f.name)) cad3d.push(f);
        else docs.push(f);
      }
      if (imgs.length > 0) await addPhotosToEditor(imgs);
      if (cad3d.length > 0) {
        switchMediaDockTab('attachment');
        await addGenericFilesToEditor('attachment', cad3d);
      }
      if (docs.length > 0) {
        if (cad3d.length === 0 && imgs.length === 0) switchMediaDockTab('asset');
        await addGenericFilesToEditor('asset', docs);
      }
    });

    window.addEventListener('paste', (e) => {
      if ($('editor-modal').classList.contains('hidden')) return;
      if (!e.clipboardData || !e.clipboardData.items) return;
      const imageFiles = [];
      for (const item of e.clipboardData.items) {
        if (item.type && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        addPhotosToEditor(imageFiles, 'paste');
      }
    });

    // Client Modal
    $('cm-btn-3d').addEventListener('click', async () => {
      const ref3D = state.currentClientPart ? getFirst3DFileRef(state.currentClientPart) : null;
      if (ref3D) await open3DViewerForFileId(ref3D.id, ref3D.name, state.currentClientPart ? state.currentClientPart.id : null);
    });
    $('btn-print-pdf').addEventListener('click', printClientPdf);
    $('btn-copy-whatsapp').addEventListener('click', copyWhatsAppSummary);
    if ($('btn-send-whatsapp-card')) {
      $('btn-send-whatsapp-card').addEventListener('click', () => {
        if (state.currentClientPart && window.PVClientCardShare) {
          window.PVClientCardShare.open(state.currentClientPart);
        }
      });
    }
    const copyPublicLinkForPart = async (partId = '') => {
      const folderId = DriveSync.parseFolderId(state.settings.driveFolderUrl);
      const bUrl = (state.settings.bridgeUrl || '').trim();
      const pubTok = (($('s-public-catalog-token') && $('s-public-catalog-token').value.trim()) || state.settings.publicCatalogToken || '').trim();
      if (!folderId || !bUrl) {
        showToast('Configura prima Google Drive e Bridge Apps Script in Impostazioni → Cloud Drive.', 'error');
        return;
      }
      if (!pubTok) {
        showToast('Imposta prima un Token Vetrina Pubblica in Impostazioni → Generale (e in PUBLIC_CATALOG_TOKEN nello script Bridge).', 'info');
        return;
      }
      const tmpSettings = Object.assign({}, state.settings, { publicCatalogToken: pubTok });
      const url = DriveSync.buildPublicCatalogUrl(tmpSettings, partId, true);
      try {
        await navigator.clipboard.writeText(url);
        showToast(partId ? 'Link diretto del prodotto nella Vetrina Clienti copiato!' : 'Link Vetrina Pubblica Clienti copiato negli appunti!', 'success');
      } catch {
        showToast('Impossibile copiare il link negli appunti.', 'error');
      }
    };

    if ($('btn-psm-publink')) {
      $('btn-psm-publink').addEventListener('click', () => {
        const pid = state.currentSummaryPartId;
        if (pid) copyPublicLinkForPart(pid);
      });
    }
    if ($('btn-cm-publink')) {
      $('btn-cm-publink').addEventListener('click', () => {
        if (state.currentClientPart) copyPublicLinkForPart(state.currentClientPart.id);
      });
    }
    if ($('btn-gen-public-token')) {
      $('btn-gen-public-token').addEventListener('click', () => {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let tok = 'VETRINA-';
        for (let i = 0; i < 12; i++) tok += chars[Math.floor(Math.random() * chars.length)];
        if ($('s-public-catalog-token')) $('s-public-catalog-token').value = tok;
        showToast('Token generato: premi "Salva preferenze" e incollalo in PUBLIC_CATALOG_TOKEN nello script Bridge.', 'info');
      });
    }
    if ($('btn-copy-public-catalog-url')) {
      $('btn-copy-public-catalog-url').addEventListener('click', () => copyPublicLinkForPart(''));
    }
    if ($('btn-open-public-catalog')) {
      $('btn-open-public-catalog').addEventListener('click', () => {
        const folderId = DriveSync.parseFolderId(state.settings.driveFolderUrl);
        const bUrl = (state.settings.bridgeUrl || '').trim();
        const pubTok = (($('s-public-catalog-token') && $('s-public-catalog-token').value.trim()) || state.settings.publicCatalogToken || '').trim();
        if (!folderId || !bUrl || !pubTok) {
          showToast('Configura prima Bridge Drive e Token Vetrina Pubblica, poi salva le preferenze.', 'info');
          return;
        }
        const url = DriveSync.buildPublicCatalogUrl(Object.assign({}, state.settings, { publicCatalogToken: pubTok }), '', true);
        window.open(url, '_blank', 'noopener');
      });
    }
    if ($('btn-export-catalogo-config')) {
      $('btn-export-catalogo-config').addEventListener('click', () => {
        const folderId = DriveSync.parseFolderId(state.settings.driveFolderUrl);
        const bUrl = (state.settings.bridgeUrl || '').trim();
        const pubTok = (($('s-public-catalog-token') && $('s-public-catalog-token').value.trim()) || state.settings.publicCatalogToken || '').trim();
        if (!folderId || !bUrl || !pubTok) {
          showToast('Compila prima Drive, Bridge e Token Vetrina Pubblica.', 'error');
          return;
        }
        const src = DriveSync.generateCatalogConfigSource(Object.assign({}, state.settings, { publicCatalogToken: pubTok }));
        const blob = new Blob([src], { type: 'application/javascript;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'catalogo_config.js';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        showToast('catalogo_config.js scaricato! Caricalo accanto a catalogo.html sul tuo hosting.', 'success');
      });
    }
    $('lightbox').addEventListener('click', (e) => {
      const lb = $('lightbox');
      if (lb && lb.dataset.pvGestureLock === '1') return;
      if (e.target === lb || e.target === $('lightbox-stage')) closeLightbox();
    });
    $('btn-lightbox-close').addEventListener('click', (e) => { e.stopPropagation(); closeLightbox(); });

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
          ? 'Script v9.3.7 copiato con ALLOWED_FOLDER_ID precompilato! Incollalo su script.google.com.'
          : 'Script v9.3.7 copiato! Imposta SECRET_KEY e ALLOWED_FOLDER_ID su script.google.com.',
        'success'
      );
    });

    const onAutoSyncSettingChange = async () => {
      state.settings.autoSyncEnabled = $('s-autosync-enabled').value === 'true';
      state.settings.pollIntervalSeconds = parseInt($('s-poll-interval').value, 10) || 0;
      await saveSettings();
      setupAutoSyncScheduler();
      showToast(state.settings.autoSyncEnabled ? 'Auto-Sync in background attivato.' : 'Auto-Sync disattivato (solo manuale).', 'info');
    };
    $('s-autosync-enabled').addEventListener('change', onAutoSyncSettingChange);
    $('s-poll-interval').addEventListener('change', onAutoSyncSettingChange);

    $('btn-copy-invite').addEventListener('click', async () => {
      readSyncFieldsIntoSettings();
      await saveSettings();
      try {
        const code = DriveSync.encodeTeamInvite(state.settings);
        await navigator.clipboard.writeText(code);
        showToast('Codice Invito Team copiato! Invialo ai colleghi.', 'success');
      } catch (err) { showToast(err.message, 'error'); }
    });

    $('btn-export-team-config').addEventListener('click', async () => {
      readSyncFieldsIntoSettings();
      await saveSettings();
      if (!DriveSync.parseFolderId(state.settings.driveFolderUrl) || !(state.settings.bridgeUrl || '').trim()) {
        showToast('Configura prima link Google Drive e URL Bridge Apps Script.', 'error');
        return;
      }
      const h1234 = await Platform.sha256('1234');
      if (!state.settings.pinHash || state.settings.pinHash === h1234) {
        showToast('Cambia prima il PIN predefinito (1234) qui sotto e premi Salva Sicurezza: lo sblocco remoto rifiuta 1234 per sicurezza.', 'error');
        return;
      }
      if (!state.settings.pinUpdatedAt) {
        state.settings.pinUpdatedAt = new Date().toISOString();
        await saveSettings();
        await markPendingSync();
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
      showToast('team_config.js (sicuro, senza chiavi) scaricato! Caricalo sul sito: i colleghi entreranno inserendo solo il PIN.', 'success');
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
        Object.assign(state.settings, cfg);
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
          await DriveSync.resetLocalDriveFileLinks().catch(() => {});
        }
        await saveSettings();
        populateSettingsForm();
        setupAutoSyncScheduler();
        $('s-invite-code-input').value = '';
        showToast('Codice Invito applicato! Sincronizzazione immediata in corso...', 'success');
        await runDriveSyncFlow({ forcedEngine: cfg.syncEngine, silent: false, checkMetaFirst: false });
      } catch (err) { showToast(err.message, 'error'); }
    });

    $('btn-save-sync-config').addEventListener('click', async () => {
      readSyncFieldsIntoSettings();
      state.settings.syncEngine = 'bridge';
      await saveSettings();
      setupAutoSyncScheduler();
      showToast('Configurazione Drive Bridge salvata.', 'success');
    });

    $('btn-test-bridge').addEventListener('click', async () => {
      readSyncFieldsIntoSettings();
      state.settings.syncEngine = 'bridge';
      await saveSettings();
      try {
        setSyncProgress('Test connessione alla cartella Google Drive...', 40);
        const res = await DriveSync.testBridge(state.settings);
        setSyncProgress(`✓ Connesso alla cartella "${res.folderName}"!`, 100);
        setTimeout(() => $('sync-progress-wrap').classList.add('hidden'), 1800);
        const bInfo = DriveSync.describeBridgeInfo(res);
        renderBridgeVersionStatus(bInfo);
        showToast(`Connessione riuscita! Cartella: "${res.folderName}" · Bridge v${bInfo.version}${res.geminiEnabled ? ' · Gemini AI' : ''}${res.publicCatalogEnabled ? ' · Vetrina Clienti' : ''}${res.pinUnlockEnabled ? ' · Sblocco PIN remoto' : ''}`, 'success');
        if (!bInfo.upToDate) {
          setTimeout(() => showToast(`Lo script Bridge è alla v${bInfo.version}: copia e pubblica lo script v${bInfo.requiredVersion} ${bInfo.hasSecurityHardening ? 'per leggere meglio le etichette delle bobine' : 'per proteggere i nomi file e abilitare "Ricostruisci revisioni da Drive"'}.`, 'info'), 900);
        }
      } catch (err) {
        setSyncProgress('Errore: ' + err.message, null);
        showToast(err.message, 'error');
      }
    });

    if ($('btn-rebuild-revisions')) {
      $('btn-rebuild-revisions').addEventListener('click', () => { rebuildRevisionsFromDrive().catch((err) => showToast(err.message || String(err), 'error')); });
    }
    if ($('s-device-label')) {
      $('s-device-label').addEventListener('change', () => {
        const v = $('s-device-label').value.replace(/[\r\n]+/g, ' ').trim().slice(0, 40);
        try {
          if (v) localStorage.setItem('pv_device_label', v);
          else localStorage.removeItem('pv_device_label');
        } catch (e) {}
        $('s-device-label').value = getDeviceLabel();
        showToast(`Nome dispositivo: ${getDeviceLabel()}`, 'success');
      });
    }
    if ($('btn-show-relabels')) {
      $('btn-show-relabels').addEventListener('click', () => { showRelabelNotices(true).catch(() => {}); });
    }

    $('btn-run-bridge-sync').addEventListener('click', async () => {
      readSyncFieldsIntoSettings();
      state.settings.syncEngine = 'bridge';
      await saveSettings();
      await runDriveSyncFlow({ forcedEngine: 'bridge', silent: false, checkMetaFirst: false });
    });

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
      pvNotify(); // tariffe e orari cambiano anche i conti in Dashboard e Ordini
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

    $('btn-save-security').addEventListener('click', async () => {
      const np = $('s-new-pin').value.trim();
      const np2 = $('s-new-pin-confirm').value.trim();
      if (np) {
        if (np.length < 6) { showToast('Il PIN deve avere almeno 6 caratteri.', 'error'); return; }
        if (np !== np2) { showToast('I due PIN non coincidono.', 'error'); return; }
        state.settings.pinHash = await Platform.sha256(np);
      }
      state.settings.lockOnStartup = $('s-lock-startup').value === 'true';
      state.settings.autoLockMinutes = parseInt($('s-autolock').value, 10) || 0;
      state.settings.pinUpdatedAt = new Date().toISOString();
      await saveSettings();
      await markPendingSync();
      $('s-new-pin').value = '';
      $('s-new-pin-confirm').value = '';
      showToast('Sicurezza e PIN aggiornati e sincronizzati con tutto il team.', 'success');
    });

    $('btn-export-json').addEventListener('click', () => exportFullBackup());
    $('btn-import-merge').addEventListener('click', () => { state.importMode = 'merge'; $('import-file-input').click(); });
    $('btn-import-replace').addEventListener('click', async () => {
      const ok = await showConfirm({
        title: 'Sostituisci tutto l\'archivio',
        message: 'Schede, foto, ordini, bobine e stampanti di adesso verranno sostituiti con quelli del file di backup.',
        okText: 'Scegli File e Sostituisci',
        danger: true
      });
      if (!ok) return;
      state.importMode = 'replace';
      $('import-file-input').click();
    });
    $('import-file-input').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) importBackupFile(f, state.importMode);
      e.target.value = '';
    });

    $('btn-reset-panatta-only').addEventListener('click', async () => {
      const ok = await showConfirm({
        title: 'Reset Lista Marche (Solo Panatta [PAN])',
        message: 'Ripristinare i menu a tendina con la sola marca Panatta [PAN] senza modelli? Le schede già salvate non verranno cancellate.',
        okText: 'Ripristina Solo Panatta',
        danger: true
      });
      if (!ok) return;
      state.taxonomy = createPanattaOnlyTaxonomy();
      await saveTaxonomy(true);
      showToast('Lista marche azzerata: presente solo Panatta [PAN].', 'success');
    });

    $('btn-clear-media-cache').addEventListener('click', async () => {
      const ok = await showConfirm({
        title: 'Svuota cache media Locale',
        message: 'Eliminare da questo dispositivo solo foto, file 3D e documenti già sincronizzati su Google Drive? I file non ancora caricati su Drive, il catalogo e le impostazioni restano al sicuro.',
        okText: 'Libera Spazio'
      });
      if (!ok) return;
      const metaList = await PartDB.getAllFilesMeta();
      const syncedIds = metaList.filter((f) => f && f.id && f.driveFileId).map((f) => f.id);
      if (syncedIds.length === 0) {
        showToast('Nessun file in cache già sincronizzato da rimuovere.', 'info');
        return;
      }
      await PartDB.deleteFilesBatch(syncedIds);
      for (const id of syncedIds) {
        if (state.photoUrlCache.has(id)) {
          try { URL.revokeObjectURL(state.photoUrlCache.get(id)); } catch { /* ignore */ }
          state.photoUrlCache.delete(id);
        }
      }
      state.filesMetaDirty = true;
      await reloadData();
      broadcastDataChanged('cache-clear');
      showToast(`Cache liberata: ${syncedIds.length} file locali rimossi (restano su Google Drive).`, 'success');
    });

    $('btn-wipe-all').addEventListener('click', async () => {
      const ok = await showConfirm({
        title: 'Svuota archivio locale',
        message: 'Cancellare schede, foto, file, filamenti, stampanti e coda salvati in locale? (I dati già su Google Drive non vengono toccati.)',
        okText: 'Svuota Tutto',
        danger: true
      });
      if (!ok) return;
      await PartDB.clearAll();
      state.photoUrlCache.forEach((u) => { try { URL.revokeObjectURL(u); } catch { /* ignore */ } });
      state.photoUrlCache.clear();
      state.selectedQuoteIds.clear();
      state.pendingDriveDeletions = [];
      state.filaments = [];
      state.printers = createDefaultPrinters();
      state.printQueue = [];
      state.settings.lastRemoteModifiedTime = '';
      state.settings.sheetsSpreadsheetId = '';
      state.settings.sheetsLastSyncAt = null;
      state.settings.hasPendingSync = false;
      await Platform.setStorage('pendingDriveDeletions', []);
      await Platform.setStorage('filaments_v1', []);
      await Platform.setStorage('printers_v1', state.printers);
      await Platform.setStorage('printQueue_v1', []);
      await saveSettings();
      state.filesMetaDirty = true;
      await reloadData();
      broadcastDataChanged('clear');
      showToast('Archivio locale completamente svuotato.', 'info');
    });

    // Warn before closing tab/window with unsaved Editor changes or active Drive upload
    window.addEventListener('beforeunload', (e) => {
      const editorOpen = !$('editor-modal').classList.contains('hidden');
      if ((editorOpen && state.editorDirty) || state.syncInFlight) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    // Global Keyboard Shortcuts (v3.3 Ergonomic Power Controls)
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      const lockOpen = !$('lock-screen').classList.contains('hidden');
      const editorOpen = !$('editor-modal').classList.contains('hidden');

      if (lockOpen) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!$('cmd-palette-modal').classList.contains('hidden')) closeCommandPalette();
        else openCommandPalette();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (editorOpen) {
          e.preventDefault();
          saveEditorForm(null, false);
        } else if (!$('filament-modal').classList.contains('hidden')) {
          e.preventDefault();
          salvaBobina(null);
        } else if (!$('queue-modal').classList.contains('hidden')) {
          e.preventDefault();
          salvaOrdine(null);
        }
      } else if (!typing && !e.ctrlKey && !e.metaKey && e.altKey && !state.clientMode) {
        const viewMap = { '0': 'dashboard', '1': 'catalog', '2': 'queue', '3': 'filaments', '4': 'assets', '5': 'settings' };
        if (viewMap[e.key]) {
          e.preventDefault();
          switchView(viewMap[e.key]);
        }
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !state.clientMode && e.key !== 'Escape') {
        if (e.key.toLowerCase() === 'n' && !editorOpen && $('filament-modal').classList.contains('hidden') && $('queue-modal').classList.contains('hidden')) {
          e.preventDefault();
          if (state.activeView === 'queue') openQueueModal(null, null);
          else if (state.activeView === 'filaments') openFilamentModal(null, false);
          else openEditor(null);
        } else if (e.key === '[' && !editorOpen) {
          e.preventDefault();
          state.settings.sidebarCollapsed = !state.settings.sidebarCollapsed;
          saveSettings();
        } else if (e.key === '?') {
          e.preventDefault();
          openModal('shortcuts-modal');
        }
      } else if (e.key === 'Escape') {
        if (!$('lightbox').classList.contains('hidden')) closeLightbox();
        else if (!$('confirm-modal').classList.contains('hidden')) resolveConfirm(false);
        else if (!$('cmd-palette-modal').classList.contains('hidden')) closeCommandPalette();
        else if (!$('viewer3d-modal').classList.contains('hidden')) close3DViewer();
        else if (!$('weigh-spool-modal').classList.contains('hidden')) closeModal('weigh-spool-modal');
        else if (!$('label-print-modal').classList.contains('hidden')) closeModal('label-print-modal');
        else if (!$('shortcuts-modal').classList.contains('hidden')) closeModal('shortcuts-modal');
        else if (!$('catalog-pdf-modal').classList.contains('hidden')) closeModal('catalog-pdf-modal');
        else if (!$('mis-modal').classList.contains('hidden')) closeModal('mis-modal');
        else if (!$('fallita-modal').classList.contains('hidden')) closeModal('fallita-modal');
        else if (!$('mov-modal').classList.contains('hidden')) closeModal('mov-modal');
        else if (!$('queue-modal').classList.contains('hidden')) chiudiModulo('queue-modal');
        else if (!$('kit-bundle-modal').classList.contains('hidden')) chiudiModulo('kit-bundle-modal');
        else if (!$('filament-modal').classList.contains('hidden')) chiudiModulo('filament-modal');
        else if (!$('printer-modal').classList.contains('hidden')) closeModal('printer-modal');
        else if (!$('quote-modal').classList.contains('hidden')) closeModal('quote-modal');
        else if (!$('bundle-modal').classList.contains('hidden')) closeModal('bundle-modal');
        else if (!$('part-summary-modal').classList.contains('hidden')) closeModal('part-summary-modal');
        else if (!$('client-modal').classList.contains('hidden')) closeModal('client-modal');
        else if (editorOpen) requestCloseEditor();
        else if (document.activeElement === $('search-input')) {
          if (state.search.trim()) {
            state.search = '';
            $('search-input').value = '';
            $('btn-search-clear').classList.add('hidden');
            updateResetFiltersVisibility();
            if (state.activeView === 'catalog') renderCatalog();
            else if (state.activeView === 'queue') renderQueueView();
            else if (state.activeView === 'filaments') renderFilamentsView();
            else if (state.activeView === 'assets') renderAssetsView();
          } else {
            $('search-input').blur();
          }
        }
      }
    });
  }

  function bindAutoSyncLifecycle() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (state.settings.autoSyncEnabled === false) return;
      if (!$('lock-screen').classList.contains('hidden')) return;
      if (!DriveSync.isConfigured(state.settings)) return;
      const now = Date.now();
      if (now - state.lastVisibilityCheckAt < 15000) return;
      state.lastVisibilityCheckAt = now;
      runDriveSyncFlow({ silent: true, checkMetaFirst: true });
    });

    window.addEventListener('online', () => {
      if (state.settings.autoSyncEnabled === false) return;
      if (!DriveSync.isConfigured(state.settings)) return;
      if (state.settings.hasPendingSync) {
        showToast('Connessione ripristinata: sincronizzazione automatica in corso...', 'info');
        runDriveSyncFlow({ silent: true, checkMetaFirst: false });
      }
    });
  }

  // v9.3.4: evita che il browser ripristini o autocompili filtri/ricerca all'avvio
  let _userTypedGlobalSearch = false;
  function resetAllStartupFilters() {
    state.search = '';
    state.statusFilter = 'all';
    state.brandFilter = '';
    state.modelFilter = '';
    state.queueStatusFilter = 'active';
    state.queuePrinterFilter = '';
    state.filAvailabilityFilter = 'all';
    state.filTypeFilter = '';
    state.filModelFilter = '';
    state.filColorFilter = '';
    state.filGradeFilter = '';
    state.filLocationFilter = '';
    state.assetTypeFilter = 'all';
    state.assetBrandFilter = '';
    state.assetSyncFilter = 'all';

    if ($('search-input')) $('search-input').value = '';
    if ($('btn-search-clear')) $('btn-search-clear').classList.add('hidden');
    const resetSelects = [
      ['brand-filter', ''],
      ['model-filter', ''],
      ['queue-printer-filter', ''],
      ['fil-type-filter', ''],
      ['fil-model-filter', ''],
      ['fil-color-filter', ''],
      ['fil-grade-filter', ''],
      ['fil-location-filter', ''],
      ['asset-type-filter', 'all'],
      ['asset-brand-filter', ''],
      ['asset-sync-filter', 'all']
    ];
    for (const [sid, defVal] of resetSelects) {
      const el = $(sid);
      if (el) el.value = defVal;
    }
    if ($('status-filters')) {
      $('status-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.status === 'all'));
    }
    if ($('queue-status-filters')) {
      $('queue-status-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.qstatus === 'active'));
    }
    if ($('fil-availability-filters')) {
      $('fil-availability-filters').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.favail === 'all'));
    }
    updateResetFiltersVisibility();
  }

  async function init() {
    // v9.3.13 Instant App: parallelizza apertura IndexedDB e tutte le letture di avvio
    await Promise.all([
      PartDB.open(),
      loadSettings(),
      loadTaxonomy(),
      loadFilaments(),
      loadPrinters(),
      loadPrintQueue()
    ]);
    initComboboxes();
    bindEvents();
    resetAllStartupFilters();
    // v9.3.10: Guardia definitiva anti-autocompilazione del browser su #search-input (readonly fino a gesto utente)
    if ($('search-input')) {
      const sInp = $('search-input');
      sInp.readOnly = true;
      sInp.addEventListener('pointerdown', unlockGlobalSearchForUser, { passive: true });
      sInp.addEventListener('touchstart', unlockGlobalSearchForUser, { passive: true });
      sInp.addEventListener('keydown', unlockGlobalSearchForUser, { passive: true });
      sInp.addEventListener('blur', () => {
        if (!sInp.value.trim()) {
          _userTypedGlobalSearch = false;
          sInp.readOnly = true;
        }
      });
      setTimeout(scrubGlobalSearchAutofill, 180);
      setTimeout(scrubGlobalSearchAutofill, 750);
      setTimeout(scrubGlobalSearchAutofill, 1600);
      window.addEventListener('pageshow', scrubGlobalSearchAutofill);
    }

    // v9.3.10: Popover nativi 2+1 (Command Bar ⋯ & Scheda Articolo ⋯ Altro)
    const closeAllPopovers = () => {
      document.querySelectorAll('.pv-popover-menu:not(.hidden)').forEach((m) => m.classList.add('hidden'));
      document.querySelectorAll('.pv-more-trigger[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
      document.querySelectorAll('.is-popover-open').forEach((el) => el.classList.remove('is-popover-open'));
    };
    const wirePopover = (btnId, menuId) => {
      const btn = $(btnId);
      const menu = $(menuId);
      if (!btn || !menu) return;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = menu.classList.contains('hidden');
        closeAllPopovers();
        if (willOpen) {
          menu.classList.remove('hidden');
          btn.setAttribute('aria-expanded', 'true');
        }
      });
      menu.addEventListener('click', (e) => {
        if (e.target.closest('button')) closeAllPopovers();
      });
    };
    wirePopover('btn-topbar-more', 'topbar-more-menu');
    wirePopover('btn-psm-more', 'psm-more-menu');
    wirePopover('btn-editor-more', 'editor-more-menu');
    // Sul telefono alcune azioni della scheda stanno nel menu: premono il pulsante originale.
    document.querySelectorAll('[data-inoltra]').forEach((b) => b.addEventListener('click', () => { const t = $(b.dataset.inoltra); if (t) t.click(); }));
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.pv-popover-anchor')) closeAllPopovers();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllPopovers();
    });
    bindAutoSyncLifecycle();
    setupAutoLockMonitor();
    setupAutoSyncScheduler();
    $('sort-select').value = state.sortBy;
    $('btn-view-grid').classList.toggle('active', state.viewMode === 'grid');
    $('btn-view-table').classList.toggle('active', state.viewMode === 'table');
    await reloadData();
    if (!state.clientMode) switchView(state.activeView || 'dashboard');

    const alreadyUnlockedInSession = await isExtensionSessionUnlocked();
    if (state.settings.lockOnStartup !== false && !alreadyUnlockedInSession) {
      showLockScreen('startup');
    } else if (state.settings.autoSyncEnabled !== false && DriveSync.isConfigured(state.settings)) {
      runDriveSyncFlow({ silent: true, checkMetaFirst: false });
    }
    requestAnimationFrame(() => syncSlidingTabInk($('main-nav-tabs'), '.nav-item.active'));
    window.addEventListener('resize', debounce(() => {
      syncSlidingTabInk($('main-nav-tabs'), '.nav-item.active');
      if (state.activeView === 'settings') syncSlidingTabInk($('settings-tabs'), '.settings-tab-btn.active');
    }, 100), { passive: true });
    document.body.dataset.pvAppReady = '1';
  }

  if (window.matchMedia) {
    try {
      const mqDark = window.matchMedia('(prefers-color-scheme: dark)');
      mqDark.addEventListener('change', () => {
        if ((state.settings.theme || 'auto') === 'auto') applyThemeAndBrand();
      });
    } catch { /* ignore */ }
  }

  // ---------- v9: ponte verso i moduli Dashboard, Vetrina Cliente e Layout ----------
  // I moduli esterni leggono lo stato e chiamano azioni già esistenti: nessuna logica dati duplicata.
  const pvListeners = new Set();
  let pvNotifyTimer = null;
  function pvNotify() {
    markViewsDirty(['dashboard', 'catalog', 'queue', 'filaments', 'assets']);
    if (pvNotifyTimer) return;
    pvNotifyTimer = setTimeout(() => {
      pvNotifyTimer = null;
      pvListeners.forEach((fn) => { try { fn(); } catch (err) { console.error('[PVApp listener]', err); } });
    }, 40);
  }

  function isPartVisibleToClient(part) {
    if (!part || part.deleted) return false;
    const hideWip = state.settings.hideWipInClientMode !== false;
    if (part.status === 'Da sistemare') return false;
    if (hideWip && ['In revisione', 'Bozza', 'Prototipo'].includes(part.status)) return false;
    return true;
  }

  async function renderCoverFrom3D(part) {
    const ref = getFirst3DFileRef(part);
    if (!ref) throw new Error('Nessun file 3D collegato.');
    let blob = null;
    const rec = await PartDB.getFile(ref.id);
    if (rec && rec.blob) blob = rec.blob;
    else if (state.v3dRamCache && state.v3dRamCache.has(ref.id)) blob = state.v3dRamCache.get(ref.id).blob;
    else if (ref.driveFileId && typeof DriveSync !== 'undefined' && DriveSync.isConfigured(state.settings)) {
      const kind = (part.attachments || []).some((a) => a.id === ref.id) ? 'attachment' : 'asset';
      blob = await DriveSync.downloadFileBlobOnDemand(state.settings, part, ref, kind);
    }
    if (!blob || !blob.size) throw new Error('File 3D non disponibile su questo dispositivo.');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1280px;height:800px;pointer-events:none;opacity:0;';
    const cv = document.createElement('canvas');
    cv.width = 1280; cv.height = 800;
    cv.style.cssText = 'width:1280px;height:800px;';
    host.appendChild(cv);
    document.body.appendChild(host);
    const prevMat = 'cobalt';
    try {
      await Viewer3D.loadBlob(cv, blob, ref.name || rec?.name || 'modello.stl');
      Viewer3D.setGridVisible(false);
      Viewer3D.setPresetView('iso');
      // Colore del filamento collegato; altrimenti grafite neutra.
      const fil = part.filamentId ? findFilamentById(part.filamentId) : null;
      if (!(fil && Viewer3D.setCustomColor(fil.colorHex))) Viewer3D.setMaterial('graphite');
      await new Promise((r) => setTimeout(r, 60));
      return await Viewer3D.captureSnapshot({ background: 'studio-light', includeGrid: false });
    } finally {
      Viewer3D.setMaterial(prevMat);
      Viewer3D.stop();
      host.remove();
    }
  }

  async function saveCoverPng(partId, pngBlob) {
    const part = await PartDB.getPart(partId);
    if (!part) throw new Error('Scheda non trovata.');
    const now = new Date().toISOString();
    const pSegs = DriveSync.getProjectPathSegments(part);
    const prevPhotos = Array.isArray(part.photos) ? part.photos : [];
    const existingNames = new Set(prevPhotos.map((ph) => String(ph.name || '').toLowerCase()));
    let idxCand = prevPhotos.length + 1;
    const fileId = randomFileId('ph');
    let photoName = buildStandardFilename(part.id, part.name, 'photo', idxCand, 'render_3d.png', 'image/png', fileId);
    while (existingNames.has(photoName.toLowerCase())) {
      idxCand++;
      photoName = buildStandardFilename(part.id, part.name, 'photo', idxCand, 'render_3d.png', 'image/png', fileId);
    }
    const folders = { driveBrandFolder: pSegs.brandFolder, driveModelFolder: pSegs.modelFolder, driveProjectFolder: pSegs.projectFolder };
    await PartDB.saveFile(Object.assign({ id: fileId, partId: part.id, kind: 'photo', name: photoName, mime: 'image/png', size: pngBlob.size, blob: pngBlob, driveFileId: null, createdAt: now }, folders));
    state.photoUrlCache.set(fileId, URL.createObjectURL(pngBlob));
    for (const ph of prevPhotos) ph.isCover = false;
    prevPhotos.unshift(Object.assign({ id: fileId, name: photoName, mime: 'image/png', size: pngBlob.size, isCover: true, coverAt: now, driveFileId: null, createdAt: now }, folders));
    part.photos = prevPhotos;
    part.updatedAt = now;
    part.updatedBy = state.settings.operatorName || 'Operatore';
    await PartDB.savePart(part);
  }

  function partsMissingCover() {
    return state.parts.filter((p) => !p.deleted && !(p.photos && p.photos.length) && getFirst3DFileRef(p));
  }

  let _cancelCoversFlag = false;
  function cancelCoverGeneration() { _cancelCoversFlag = true; }

  async function generateMissingCovers(onProgress) {
    _cancelCoversFlag = false;
    const todo = partsMissingCover();
    let ok = 0; const failed = []; let cancelled = false;
    for (let i = 0; i < todo.length; i++) {
      if (_cancelCoversFlag) { cancelled = true; break; }
      const part = todo[i];
      if (onProgress) onProgress(i, todo.length, part);
      try {
        const png = await renderCoverFrom3D(part);
        if (_cancelCoversFlag) { cancelled = true; break; }
        await saveCoverPng(part.id, png);
        ok++;
      } catch (err) {
        failed.push({ id: part.id, reason: err && err.message ? err.message : String(err) });
      }
    }
    if (ok) { await markPendingSync(); await reloadData(); }
    return { ok, failed, total: todo.length, cancelled };
  }

  function classifyIncomingFileKind(file) {
    const name = String((file && file.name) || '').toLowerCase();
    const mime = String((file && file.type) || '').toLowerCase();
    if (mime.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|avif)$/.test(name)) return 'photo';
    if (/\.(3mf|stl|step|stp|f3d|f3z|obj|amf|gcode|bgcode|iges|igs|scad)$/.test(name)) return 'attachment';
    return 'asset';
  }

  async function attachIncomingFilesToCurrentEditor(files) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return 0;
    const photos = [];
    const attachments = [];
    const assets = [];
    for (const f of list) {
      const kind = classifyIncomingFileKind(f);
      if (kind === 'photo') photos.push(f);
      else if (kind === 'attachment') attachments.push(f);
      else assets.push(f);
    }
    if (photos.length) await addPhotosToEditor(photos, 'condiviso');
    if (attachments.length) await addGenericFilesToEditor('attachment', attachments);
    if (assets.length) await addGenericFilesToEditor('asset', assets);
    return list.length;
  }

  async function importIncomingFilesToNewPart(files, meta = {}) {
    if (state.clientMode) {
      showToast('Esci dalla Modalità Cliente per creare un nuovo ricambio.', 'error');
      return false;
    }
    if (state.activeView !== 'catalog') switchView('catalog');
    await openEditor(null, null);
    const list = Array.from(files || []).filter(Boolean);
    const rawTitle = String((meta && meta.title) || '').trim();
    const rawText = String((meta && meta.text) || '').trim();
    const rawUrl = String((meta && meta.url) || '').trim();
    if (rawTitle && $('f-name') && !$('f-name').value.trim()) {
      $('f-name').value = rawTitle.slice(0, 120);
    } else if (list.length === 1 && $('f-name') && !$('f-name').value.trim()) {
      const stem = String(list[0].name || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (stem) $('f-name').value = stem.slice(0, 120);
    }
    const noteBits = [rawText, rawUrl].filter(Boolean).join('\n');
    if (noteBits && $('f-notes') && !$('f-notes').value.trim()) {
      $('f-notes').value = noteBits;
    }
    const count = await attachIncomingFilesToCurrentEditor(list);
    if (count > 0) {
      showToast(count === 1 ? '1 file allegato al nuovo ricambio.' : `${count} file allegati al nuovo ricambio.`, 'success');
    }
    return true;
  }

  async function importIncomingFilesToPart(partId, files) {
    if (state.clientMode) {
      showToast('Esci dalla Modalità Cliente per modificare un ricambio.', 'error');
      return false;
    }
    const target = state.parts.find((p) => p && p.id === partId && !p.deleted);
    if (!target) {
      showToast('Ricambio non trovato.', 'error');
      return false;
    }
    if (state.activeView !== 'catalog') switchView('catalog');
    await openEditor(partId, null);
    const count = await attachIncomingFilesToCurrentEditor(files);
    if (count > 0) {
      showToast(count === 1 ? `1 file aggiunto a ${target.id}. Premi Salva per confermare.` : `${count} file aggiunti a ${target.id}. Premi Salva per confermare.`, 'success');
    }
    return true;
  }

  function unlockLocallyBiometric() {
    if (isPendingRemotePinBootstrap()) return false;
    hideLockScreen();
    if (state.lockPurpose === 'exit-client') {
      setClientMode(false);
      showToast('Modalità Operativa ripristinata (biometria).', 'success');
    } else {
      if (state.settings.autoSyncEnabled !== false && DriveSync.isConfigured(state.settings)) {
        runDriveSyncFlow({ silent: true, checkMetaFirst: false });
      }
    }
    state.lastActivity = Date.now();
    pvNotify();
    return true;
  }

  function getAttentionMetrics() {
    const activeJobs = getActiveQueueJobs().filter((j) => j && j.status !== 'Completato');
    const pendingRelabels = getPendingRelabelNotices();
    const dueMaintenancePrinters = getActivePrinters()
      .map((pr) => ({ id: pr.id, name: pr.name || 'Stampante', info: getPrinterMaintenanceInfo(pr) }))
      .filter((x) => x.info && x.info.due);
    const lowSpools = getFilamentGroups().filter((g) => g.level !== 'ok')
      .map((g) => ({ id: g.rep.id, code: g.code || '', label: [g.model, g.type, g.colorName].filter(Boolean).join(' ') || g.code || 'Filamento', availability: g.level === 'err' ? 'Esaurito' : 'In esaurimento' }));
    const lowStockParts = (state.parts || []).filter((p) => p && !p.deleted && isPartLowStock(p))
      .map((p) => ({ id: p.id, name: p.name || p.id, stock: Number(p.stock || 0), minStock: Number(p.stockMin || 0) }));
    return {
      activeQueueCount: activeJobs.length,
      pendingRelabelCount: pendingRelabels.length,
      pendingRelabels,
      dueMaintenancePrinters,
      lowSpools,
      lowStockParts
    };
  }

  window.PVApp = {
    get state() { return state; },
    parts: () => state.parts.filter((p) => !p.deleted),
    clientParts: () => state.parts.filter(isPartVisibleToClient),
    isPartVisibleToClient,
    findFilamentById,
    findPrinterById,
    getFilamentSpoolMetrics,
    getFilamentGroups,
    getPhotoUrl,
    getFirst3DFileRef,
    formatMoney,
    isPartLowStock,
    hasStockTracking,
    displayProjectStatus,
    switchView,
    openPart: (id) => { if (state.activeView !== 'catalog') switchView('catalog'); return openPartSummaryModal(id); },
    getCurrentSummaryPartId: () => state.currentSummaryPartId || '',
    getPartMaterial,
    syncNow: (opts = {}) => runDriveSyncFlow(opts),
    openCommandPalette: () => openCommandPalette(),
    getPartFileBlob: async (fileId) => {
      const rec = await PartDB.getFile(fileId);
      return (rec && rec.blob) ? rec : null;
    },
    openClientPart: (id) => openClientModal(id),
    printClientSheet: async (id) => { const p = state.parts.find((x) => x.id === id); if (!p) return; state.currentClientPart = p; await printClientPdf(); },
    open3D: (id) => { const p = state.parts.find((x) => x.id === id); const ref = p && getFirst3DFileRef(p); if (ref) return open3DViewerForFileId(ref.id, ref.name, id); },
    open3DBlob: (blob, filename, partId = null) => open3DViewerForBlob(blob, filename, partId),
    importIncomingFilesToNewPart,
    importIncomingFilesToPart,
    schedaDaMisure,
    cambiaMisure,
    isPendingRemotePinBootstrap,
    unlockLocallyBiometric,
    getPendingRelabelCount: () => getPendingRelabelNotices().length,
    getAttentionMetrics,
    newJobForPart: (id) => openQueueModal(null, id),
    setJobStatus: (jobId, status, opts) => updateJobStatus(jobId, status, opts),
    pianoOrdine,
    piattoFinito,
    datiFallita,
    registraFallita,
    apriFallita: (jobId, pct) => apriFallita(jobId, pct),
    closeJob: (jobId, toStock) => completeJobOrder(jobId, !!toStock),
    closeQuickPanel: () => closeCatalogDetailPanel(),
    openJob: (jobId) => { switchView('queue'); openQueueModal(jobId); },
    openFilament: (id) => { switchView('filaments'); openFilamentModal(id); },
    adjustStock: (id, delta) => adjustPartStock(id, delta),
    registraMovimento,
    datiPerCopia: async () => manifestoBackup(await PartDB.getAllParts(true), [], 'dati-v1'),
    importaCopia: (file, modo) => importBackupFile(file, modo),
    salvaImpostazione: async (k, v) => { state.settings[k] = v; await saveSettings(); },
    pesaBobina: (id) => openWeighSpoolModal({ mode: 'direct', filId: id }),
    getCoverPhotoRef,
    valoreOrdini: (jobs) => computeJobsTotalValueEuro(jobs),
    riordina,
    riportaOrdini,
    togliDaStorico,
    mostraStorico,
    toast: (msg, tipo, azione) => showToast(msg, tipo, azione),
    openMenu: (da, voci) => openFilMenu(da, voci),
    exitClientMode: () => { showLockScreen('exit-client'); },
    cancelCoverGeneration,
    partsMissingCover,
    generateMissingCovers,
    onChange: (fn) => { pvListeners.add(fn); return () => pvListeners.delete(fn); },
    notify: pvNotify
  };

  // ---------- v9.3.17 Stabilità: errori visibili e avvio protetto ----------
  // Prima un errore imprevisto falliva in silenzio (es. "▶ Avvia" che non faceva nulla) e un
  // errore durante l'avvio lasciava l'app a metà, senza pulsanti funzionanti né spiegazioni.
  let appStarted = false;
  let lastUnexpected = { msg: '', at: 0 };
  const NETWORK_NOISE = /Failed to fetch|NetworkError|Load failed|AbortError|The user aborted|Timeout di rete|cancel+ed/i;

  function reportUnexpectedError(err, source) {
    const msg = String((err && err.message) || err || 'Errore sconosciuto');
    console.error('[PartVault] Errore imprevisto (' + source + '):', err);
    if (!appStarted || NETWORK_NOISE.test(msg)) return;
    const now = Date.now();
    if ((msg === lastUnexpected.msg && now - lastUnexpected.at < 30000) || now - lastUnexpected.at < 4000) return;
    lastUnexpected = { msg, at: now };
    try {
      showToast('Errore imprevisto: ' + msg.slice(0, 160) + '. Se si ripete, ricarica PartVault.', 'error');
    } catch { /* toast non disponibile */ }
  }
  window.addEventListener('error', (ev) => { if (ev && ev.error) reportUnexpectedError(ev.error, 'error'); });
  window.addEventListener('unhandledrejection', (ev) => reportUnexpectedError(ev ? ev.reason : null, 'promise'));

  window.addEventListener('pv:storage-failed', () => {
    try {
      showToast('Salvataggio locale non riuscito: lo spazio del browser potrebbe essere pieno. Sincronizza con Drive e libera spazio in Archivio media.', 'error');
    } catch { /* ignore */ }
  });

  function showStartupFailure(err) {
    console.error('[PartVault] Avvio non riuscito:', err);
    if (document.getElementById('pv-startup-failure')) return;
    const isStorage = err && err.name === 'PVStorageReadError';
    const box = document.createElement('div');
    box.id = 'pv-startup-failure';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-labelledby', 'pv-startup-failure-title');
    const card = document.createElement('div');
    card.className = 'pv-startup-failure-card';
    const h = document.createElement('h2');
    h.id = 'pv-startup-failure-title';
    h.textContent = isStorage ? 'Archivio locale non raggiungibile' : 'PartVault non è riuscito ad avviarsi';
    const p1 = document.createElement('p');
    p1.textContent = isStorage
      ? 'Il browser non ha permesso di leggere i dati salvati su questo dispositivo. I dati non sono stati toccati. Chiudi le altre schede di PartVault e ricarica; su iPhone chiudi del tutto l\'app e riaprila.'
      : 'Si è verificato un errore durante l\'avvio. I dati salvati su questo dispositivo non sono stati modificati. Ricarica la pagina; se il problema continua, comunica il dettaglio qui sotto.';
    const det = document.createElement('pre');
    det.textContent = String((err && (err.stack || err.message)) || err || '').slice(0, 900);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = 'Ricarica PartVault';
    btn.addEventListener('click', () => location.reload());
    card.append(h, p1, btn, det);
    box.appendChild(card);
    document.body.appendChild(box);
    btn.focus();
  }

  async function startApp() {
    try {
      await init();
      appStarted = true;
    } catch (err) {
      showStartupFailure(err);
    }
  }

  document.addEventListener('DOMContentLoaded', startApp);
})();
