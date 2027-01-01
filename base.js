/*
 * PartVault Studio — stato dell'app e funzioni comuni: avvisi, conferme, formati, finestre, foto.
 *
 * COME SI PARLANO I FILE (dalla 9.8, prima era tutto in app.js)
 *  - Ogni file è una parte dell'app: ordini.js, filamenti.js, scheda.js, ricambi.js...
 *  - In fondo mette in `window.PVInterno` (qui chiamato A) quello che serve agli altri.
 *  - In cima prende per nome quello che arriva dai file caricati PRIMA:  const { showToast } = A;
 *  - Quello che sta in un file caricato DOPO, o che cambia valore, si usa come A.nome, al momento.
 *  - L'ordine di caricamento è quello degli <script> in index.html; app.js è l'ultimo e avvia tutto.
 *  - `npm test` controlla che ogni nome usato esista davvero (tests/moduli.test.js).
 * Fuori da questi file si usa window.PVApp, non PVInterno.
 */
(() => {
  'use strict';
  const A = (window.PVInterno = window.PVInterno || {});

  // v9.3.2: unione per id + tombstone + rinumerazione revisioni (funzioni pure in sync_merge.js)
  const SyncMerge = window.PVSyncMerge;
  const ATT = window.PVAttrezzi; // su quali attrezzi va bene un ricambio
  const PZ = window.PVPiatti;    // piatti, orari e stampe fallite
  const Accesso = window.PVAccesso; // password e blocco schermo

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
    vetrinaChi: '',
    vetrinaCitta: '',
    vetrinaTelefono: '',
    vetrinaEmail: '',
    vetrinaIndirizzo: '',
    vetrinaCorta: '',
    vetrinaTitolare: '', // chi tratta i dati dei clienti, nell'informativa
    vetrinaPrivacy: '',  // informativa scritta da voi, al posto di quella pronta
    richiesteMesi: '',   // dopo quanti mesi si cancellano le richieste chiuse; '' = mai
    avvisiEmail: '',     // a chi scrive lo script Google quando arriva una richiesta
    // chiediPassword (minuti senza usare l'app; 0 = a ogni apertura, -1 = mai) lo imposta accesso.js
    pwd: null,         // impronta della password, valida solo su questo dispositivo
    teamPwdAt: '',     // password del team con cui è entrato questo dispositivo
    teamPwdRemoto: '', // password del team attuale, letta dal catalogo
    pinHash: '',       // vecchio PIN (fino alla 9.7), finché non si crea una password
    pinUpdatedAt: '',
    studioSettingsUpdatedAt: '', // l'ultima modifica a una voce comune; quando è cambiata ognuna sta in studioDate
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
    ruolo: '', // lo dice lo script Google: titolare o collaboratore
    scriptTeam: null,   // { u, v, at }: l'indirizzo dello script che usa il team, dal catalogo
    scriptAt: '',       // da quando questo dispositivo usa il suo
    scriptNuovo: null,  // { u, at }: il team ne usa un altro che non conosce ancora questo dispositivo
    chiaveRifiutata: false,
    codiciRiserva: null, // solo senza Google Drive: { sale, giri, hash: [] }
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
    filFamiglia: '',
    filSortBy: 'materiale',
    filSortGiu: false,
    filViewMode: (function () { try { return localStorage.getItem('pv_bobine_vista') === 'table' ? 'table' : 'grid'; } catch { return 'grid'; } })(),
    filAperte: new Set(),       // righe della tabella aperte sulle bobine
    editingFilamentId: null,
    quickAddFilamentFromEditor: false,
    // Print Job Queue filters & editor state
    ordScheda: 'ordini',        // ordini | stampa | storico
    ordFiltro: '',              // una delle sezioni dell'elenco
    ordOrdina: (function () { try { const v = localStorage.getItem('pv_ordini_ordine'); return ['consegna', 'recenti', 'cliente', 'valore'].includes(v) ? v : 'consegna'; } catch { return 'consegna'; } })(),
    ordAperto: null,            // una riga dell'ordine aperto di fianco
    queuePrinterFilter: '',
    magScheda: 'pezzi',         // pezzi | bobine | movimenti | inventario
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
  // `action.chiave`: lo stesso avviso che si aggiorna, invece di uno nuovo a ogni tocco. In tutto se ne vedono al massimo
  // tre: di più, sul telefono, coprono i pulsanti e il dito finisce su "Annulla".
  const AVVISI_INSIEME = 3;
  function showToast(msg, type = 'info', action = null) {
    const box = $('toast-container');
    const inVista = () => [...box.children].filter((x) => !x.classList.contains('is-leaving'));
    const stesso = action && action.chiave && inVista().find((x) => x.dataset.chiave === action.chiave);
    if (stesso) { stesso.aggiorna(msg, action); return; }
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

    let btn = null;
    if (action && action.label && (typeof action.onClick === 'function' || action.chiave)) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action-btn';
      btn.textContent = action.label;
      btn.classList.toggle('hidden', !action.onClick);
      btn.addEventListener('click', () => {
        dismiss();
        action.onClick();
      });
      el.appendChild(btn);
    }
    if (action && action.chiave) el.dataset.chiave = action.chiave;

    let bar = document.createElement('span');
    bar.className = 'toast-progress';
    bar.setAttribute('aria-hidden', 'true');
    el.appendChild(bar);

    const scheduleDismiss = (ms) => {
      startedAt = Date.now();
      dismissTimer = setTimeout(dismiss, Math.max(250, ms));
    };

    el.chiudi = dismiss;
    el.aggiorna = (testo, nuova) => {
      txt.textContent = testo;
      action = nuova;
      if (btn) btn.classList.toggle('hidden', !nuova.onClick);
      if (dismissTimer) clearTimeout(dismissTimer);
      remainingMs = duration;
      scheduleDismiss(duration);
      const daCapo = bar.cloneNode();
      bar.replaceWith(daCapo);
      bar = daCapo;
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

    // Se sono troppi se ne va il più vecchio, prima quelli senza pulsante
    const altri = inVista();
    if (altri.length >= AVVISI_INSIEME) (altri.find((x) => !x.querySelector('.toast-action-btn') && !x.classList.contains('error')) || altri[0]).chiudi();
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
    return EURO.format(Number(val));
  }
  // 1.204,00 € e non 1204,00 €: in italiano il separatore delle migliaia, da solo, parte da 10.000
  const EURO = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' KB';
    return (bytes / (1024 * 1024)).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' MB';
  }

  function formatPrintTime(totalMinutes) {
    const mins = parseInt(totalMinutes, 10);
    if (!mins || isNaN(mins) || mins <= 0) return '';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h} h ${m} min`;
    if (h > 0) return `${h} h`;
    return `${m} min`;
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

  const scritto = (v) => v !== '' && v !== null && v !== undefined;
  /** Fino alla 11.6.0 una scheda poteva salvarsi con corrente e usura ma senza il filamento: qui lo si conta dal peso. */
  function costoFilamento(part) {
    if (scritto(part.cost)) return Number(part.cost) || 0;
    const g = Number(part.weight) || 0;
    if (!g || !(scritto(part.powerCost) || scritto(part.wearCost))) return '';
    const f = findFilamentById(part.filamentId);
    const kg = f && scritto(f.pricePerKg) && Number(f.pricePerKg) > 0 ? Number(f.pricePerKg) : Number(state.settings.defaultFilamentRate ?? 22);
    return Number((g / 1000 * kg).toFixed(2));
  }

  function getPartTotalProductionCost(part) {
    const hasSplit = scritto(part.powerCost) || scritto(part.wearCost);
    const fields = hasSplit
      ? [costoFilamento(part), part.powerCost, part.wearCost, part.hardwareCost, part.laborCost]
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

  // Sigla a caso, mai data prima a nessuna bobina (sigle.js)
  const generateFilamentCode = () => window.PVSigle.bobina(state.filaments);
  const nomeFilamento = (f) => [f.model, f.type, f.colorName].filter(Boolean).join(' ') || f.code || 'Filamento';

  function renderFilamentAvailabilityAlert(el, filId) {
    if (!el) return;
    const f = findFilamentById(filId);
    const g = f ? A.getFilamentGroupOf(filId) : null;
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
      ? `${g.nome} è finito: nessuna bobina con filamento residuo.`
      : g.level === 'warn'
        ? `Scorta ridotta di ${g.nome}: restano ${Math.round(g.remaining)} g${nSp}.`
        : `${g.nome}: bobine in arrivo.`;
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
    A.updateNavCounts();
    A.pvNotify();
    if (triggerSync) await markPendingSync();
  }

  // Pezzi già promessi a un ordine ma ancora a scaffale. Si ricontano una volta per disegno, non per scheda.
  let presi = null;
  function impegnati(partId) {
    if (!presi) {
      presi = window.PVOrdini.impegnati(state.printQueue);
      queueMicrotask(() => { presi = null; });
    }
    return presi.get(partId) || 0;
  }

  // Quello che conta per riordinare sono i pezzi liberi: gli altri hanno già un cliente
  function isPartLowStock(part) {
    const hasStock = part.stock !== '' && part.stock !== null && part.stock !== undefined && !isNaN(Number(part.stock));
    const hasMin = part.stockMin !== '' && part.stockMin !== null && part.stockMin !== undefined && !isNaN(Number(part.stockMin));
    if (!hasStock || !hasMin) return false;
    return Number(part.stock) - impegnati(part.id) <= Number(part.stockMin);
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
        A.openLightbox(url, true);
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
    } catch (err) { window.PVRegistro.scrivi('Foto', err); /* si leggono una alla volta */ }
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
  // Liste lunghe: si disegnano un blocco alla volta mentre si scorre. Con 2000 schede l'Archivio
  // costruiva 60.000 elementi tutti insieme.
  const listeAperte = new WeakMap();
  function el(tag, cls, testo) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (testo !== undefined && testo !== null) e.textContent = testo;
    return e;
  }
  function tasto(testo, cls, fai, titolo) {
    const b = el('button', testo === '×' ? cls + ' tasto-x' : cls, testo); // il segno lo disegna lo stile
    b.type = 'button';
    if (titolo) { b.title = titolo; b.setAttribute('aria-label', titolo); }
    b.addEventListener('click', (e) => { e.stopPropagation(); fai(b, e); });
    return b;
  }
  // La foto di un pezzo, o la sua sagoma
  function miniatura(part, cls = 'mini') {
    const s = el('span', cls);
    s.setAttribute('aria-hidden', 'true');
    const ref = part && getCoverPhotoRef(part);
    if (!ref) { s.classList.add('senza'); s.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>'; return s; }
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    s.append(img);
    const pronta = state.photoUrlCache.get(ref.id);
    if (pronta) img.src = pronta;
    else getPhotoUrl(ref.id).then((u) => { if (u) img.src = u; }).catch(() => { /* foto non ancora scaricata */ });
    return s;
  }

  // I numeri in cima a una sezione. Quelli con `fai` sono anche filtri: un tocco li accende, un altro li spegne.
  function disegnaNumeri(box, lista) {
    box.replaceChildren(...lista.filter(Boolean).map((n) => {
      const cls = `numero${n.tono ? ` is-${n.tono}` : ''}${n.attivo ? ' active' : ''}`;
      const b = n.fai === undefined ? el('span', cls + ' is-fermo') : tasto('', cls, () => n.fai());
      if (n.fai !== undefined) { b.disabled = !n.fai; b.setAttribute('aria-pressed', n.attivo ? 'true' : 'false'); }
      b.append(el('b', '', n.v), el('span', '', n.t));
      return b;
    }));
  }

  // Il dettaglio sta di fianco all'elenco su computer; più in piccolo sale dal basso con un velo dietro
  const schermoLargo = () => window.matchMedia('(min-width: 1181px)').matches;
  function mostraLato(banco, aperto) {
    const box = $(banco);
    const lato = box.querySelector('.lato');
    if (window.PVMotion) window.PVMotion.pannello(lato, aperto);
    box.classList.toggle('con-lato', aperto);
    lato.classList.toggle('hidden', !aperto);
    $(banco + '-velo').classList.toggle('hidden', !(aperto && !schermoLargo()));
    return lato;
  }

  function aBlocchi(box, lista, crea, passo = 48) {
    const prima = listeAperte.get(box);
    if (prima) prima.ferma();
    // Ridisegnata mentre si era più in basso (es. dopo una sync): si riparte da dove si era
    const primo = prima && window.scrollY > 200 ? Math.max(passo, prima.quanti()) : passo;
    const tabella = box.tagName === 'TBODY';
    const fine = document.createElement(tabella ? 'tr' : 'div');
    fine.className = 'pv-altri';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    if (tabella) { const td = document.createElement('td'); td.colSpan = 20; td.append(btn); fine.append(td); } else fine.append(btn);
    let n = 0;
    let osserva = null;
    const ferma = () => { if (osserva) osserva.disconnect(); osserva = null; fine.remove(); };
    const avanti = (quanti = passo) => {
      const frag = document.createDocumentFragment();
      for (const x of lista.slice(n, n + quanti)) frag.append(crea(x));
      n = Math.min(lista.length, n + quanti);
      box.insertBefore(frag, fine);
      if (n >= lista.length) ferma();
      else btn.textContent = `Mostra altri (${n} di ${lista.length})`;
    };
    box.replaceChildren(fine);
    avanti(primo);
    listeAperte.set(box, { ferma, quanti: () => n });
    if (n >= lista.length) return;
    btn.addEventListener('click', () => avanti());
    if (typeof IntersectionObserver === 'undefined') return;
    osserva = new IntersectionObserver((v) => {
      if (!v.some((e) => e.isIntersecting)) return;
      avanti();
      if (osserva) { osserva.unobserve(fine); osserva.observe(fine); } // se è ancora in vista, continua
    }, { rootMargin: '700px 0px' });
    osserva.observe(fine);
  }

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
    'queue-modal': 'Modifica non salvata',
    'filament-modal': 'Bobina non salvata',
    'ordine-modal': 'Ordine non salvato'
  };
  function firmaModulo(id) {
    const campi = Array.from($(id).querySelectorAll('input[id], select[id], textarea[id]'))
      .filter((el) => el.type !== 'file' && !/search|tpl-select|add-part/.test(el.id))
      .map((el) => el.id + '=' + (el.type === 'checkbox' ? el.checked : el.value));
    if (id === 'ordine-modal') campi.push(A.firmaOrdine());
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
    A.updateSyncStatusUI();
    A.scheduleAutoSyncPush(900);
    broadcastDataChanged('sync-pending');
    document.dispatchEvent(new CustomEvent('pv:dati'));
    try {
      if ('serviceWorker' in navigator && 'SyncManager' in window) {
        navigator.serviceWorker.ready.then((reg) => {
          if (reg && reg.sync) reg.sync.register('pv-drive-sync').catch(() => {});
        }).catch(() => {});
      }
    } catch { /* ignore */ }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // In Magazzino si vede una scheda alla volta: qui interessa se sono le bobine
  const vistaBobine = () => state.activeView === 'magazzino' && state.magScheda === 'bobine';

  // Le voci di "Altro" di ogni sezione. Sul telefono stanno nel menu in alto (pwa.js)
  const vociSezione = {};

  // Per gli altri file
  Object.assign(A, {
    vociSezione, disegnaNumeri, el, impegnati, miniatura, mostraLato, schermoLargo, tasto, vistaBobine,
    $, state, aBlocchi, Accesso, ATT, broadcastDataChanged, buildStandardFilename, CATALOG_PAGE_SIZE, chiudiModulo, closeModal, costoFilamento,
    createPanattaOnlyTaxonomy,
    debounce, DEFAULT_SETTINGS, displayProjectStatus, editorFilenameFor, escapeHtml, filamentAvailabilityBadgeClass, nomeFilamento,
    findFilamentById, formatBytes, formatMoney, formatPrintTime, generateFilamentCode, getActiveFilaments, getActiveQueueJobs, getCoverPhotoRef,
    getDeviceLabel, getFilamentSpoolMetrics, getFirst3DFileRef, getPartF3DRef, getPartMaterial, getPartTotalProductionCost, getPhotoUrl,
    hasStockTracking, is3DPreviewable, isExtensionSessionUnlocked, isF3DFile, isPartLowStock, leggiCampi, loadPrintQueue, markPendingSync,
    markSelfStorageWrite, MODULI, newRevisionId, nextRevisionLabel, normalizeFilamentAvailability,
    normalizePrintTimeInputs, observeLazyPhoto, openF3DPreviewForBlob, openF3DPreviewForFileId, openModal, parseEditorPrintMinutes,
    playWorkshopBeep, prefetchPhotoUrlsBatch, pvBroadcast, PZ, randomFileId, renderFilamentAvailabilityAlert, resetCatalogObservers,
    resolveConfirm, sanitizeExternalUrl, saveKitTemplatesToStorage, savePrintQueueToStorage, scriviAttrezzo, segnaModulo, setEditorDirty,
    setExtensionSessionUnlocked, showConfirm, showToast, statusBadgeClass, SyncMerge, tempoPezzo, unaVolta
  });
  Object.defineProperties(A, {
    ancheMarca: { get: () => ancheMarca, set: (v) => { ancheMarca = v; } },
    ancheModello: { get: () => ancheModello, set: (v) => { ancheModello = v; } },
    brandCombo: { get: () => brandCombo, set: (v) => { brandCombo = v; } },
    catalogPhotoObserver: { get: () => catalogPhotoObserver, set: (v) => { catalogPhotoObserver = v; } },
    catalogSentinelObserver: { get: () => catalogSentinelObserver, set: (v) => { catalogSentinelObserver = v; } },
    ignoreSelfStorageUntil: { get: () => ignoreSelfStorageUntil, set: (v) => { ignoreSelfStorageUntil = v; } },
    materialCombo: { get: () => materialCombo, set: (v) => { materialCombo = v; } },
    modelCombo: { get: () => modelCombo, set: (v) => { modelCombo = v; } }
  });
})();
