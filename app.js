/*
 * PartVault Studio — avvio, navigazione, sincronizzazione e collegamento dei pulsanti generali.
 * È l'ultimo file caricato. Le singole parti dell'app stanno nei loro file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, Accesso, addGenericFilesToEditor, addPhotosToEditor, applyThemeAndBrand, apriFallita, ATT, broadcastDataChanged,
    buildStandardFilename, cambiaMisure, chiudiModulo, close3DViewer, closeCatalogDetailPanel, closeCommandPalette, closeFilMenu, closeModal,
    completeJobOrder, computeJobsTotalValueEuro, createPanattaOnlyTaxonomy, datiFallita, debounce, displayProjectStatus, eventiArchivio,
    eventiBackup, eventiCatalogo, eventiCercaEPesa, eventiComandi, eventiDettaglioRicambio, eventiDocumenti, eventiDrive, eventiMagazzino, eventiModuloOrdine,
    eventiModuloBobina, eventiOrdini, eventiPreferenze, eventiRiga, eventiScaffale, eventiSchedaCampi, eventiSchedaCodiceCosti, eventiSchedaFile,
    eventiSchedaStampa, eventiSchedeImpostazioni, eventiStampanti, eventiStudio3D, eventiVetrina, findFilamentById, findPrinterById, formatMoney,
    getActivePrinters, getActiveQueueJobs, getCoverPhotoRef, getDeviceLabel, getFilamentGroups, getFilamentSpoolMetrics, getFirst3DFileRef,
    getPartMaterial, getPhotoUrl, getPrinterMaintenanceInfo, hasStockTracking, importBackupFile, initComboboxes, isExtensionSessionUnlocked,
    isPartLowStock, loadFilaments, loadPrinters, loadPrintQueue, loadSettings, manifestoBackup, markPendingSync, markSelfStorageWrite, MODULI,
    mostraStorico, open3DViewerForBlob, open3DViewerForFileId, openClientModal, openCommandPalette, openEditor, openFilamentModal, openFilMenu,
    openModal, openPartSummaryModal, openWeighSpoolModal, pianoOrdine, piattoFinito, playWorkshopBeep, populateSettingsForm,
    printClientPdf, printWarehouseQrLabels, pvBroadcast, randomFileId, refreshFilamentPickerOptions, refreshPrinterPickerOptions, registraFallita,
    renderAssetsView, renderCatalog, renderCatalogDetailPanel, renderFilamentsView, renderMaintenanceBanner,
    renderPrintersSettingsList, renderQueueView, renderStats, requestCloseEditor, resolveConfirm, riordina, riportaOrdini, salvaBobina,
    salvaOrdine, salvaRiga, saveEditorForm, saveFilamentsToStorage, saveKitTemplatesToStorage, savePrintQueueToStorage, saveSettings, schedaDaMisure,
    setExtensionSessionUnlocked, showConfirm, showToast, switchSettingsTab, syncFilamentDetailChrome, SyncMerge, togliDaStorico, updateJobStatus,
    updateQuoteDockUI, updateSyncStatusUI
  } = A;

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
    if (A.brandCombo) A.brandCombo.setOptions(brandItems);

    if (A.modelCombo && A.brandCombo) {
      const curBrand = A.brandCombo.getValue();
      A.modelCombo.setOptions(getModelComboItems(curBrand));
      A.modelCombo.setAddPrefix(curBrand ? `Aggiungi modello per ${curBrand}:` : 'Aggiungi modello:');
    }

    if (A.materialCombo) A.materialCombo.setOptions(getMaterialComboItems());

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
  const viewDirty = { dashboard: true, catalog: true, queue: true, magazzino: true, assets: true, settings: true };
  const viewLastSearch = { catalog: null, queue: null, filaments: null, assets: null };
  function markViewsDirty(list) {
    const keys = (Array.isArray(list) ? list : ['dashboard', 'catalog', 'queue', 'magazzino', 'assets', 'settings']).map((v) => (v === 'filaments' ? 'magazzino' : v));
    for (let i = 0; i < keys.length; i++) viewDirty[keys[i]] = true;
  }

  // Nelle Impostazioni la barra cerca un'impostazione: quello che si cercava nelle altre sezioni resta da parte
  let daParte = '';
  function scambiaRicerca() {
    const era = state.search;
    state.search = daParte;
    daParte = era;
    $('search-input').value = state.search;
  }

  function switchView(viewName) {
    if (viewName === 'filaments') { // le bobine stanno in Magazzino
      if (state.magScheda !== 'bobine') { state.magScheda = 'bobine'; viewDirty.magazzino = true; }
      viewName = 'magazzino';
    }
    if (viewName !== 'magazzino' && state.filSelectedGroup) {
      state.filSelectedGroup = null;
      closeFilMenu();
      syncFilamentDetailChrome(false);
    }
    if (state.clientMode && viewName !== 'catalog') return;
    const prevView = state.activeView;
    if (prevView !== viewName && prevView === 'settings') A.lasciaImpostazioni();
    if (prevView !== viewName && (prevView === 'settings' || viewName === 'settings')) scambiaRicerca();
    state.activeView = viewName;

    const labels = { dashboard: 'Dashboard', catalog: 'Progetti', queue: 'Ordini', magazzino: 'Magazzino', assets: 'Archivio', settings: 'Impostazioni' };
    const curSearch = String(state.search || '');
    const needsRender = viewDirty[viewName] !== false
      || (Object.prototype.hasOwnProperty.call(viewLastSearch, viewName) && viewLastSearch[viewName] !== curSearch);

    const applyViewAndContent = () => {
      document.querySelectorAll('#main-nav-tabs .nav-item').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.view === viewName);
      });
      requestAnimationFrame(() => syncSlidingTabInk($('main-nav-tabs'), '.nav-item.active'));

      ['dashboard', 'catalog', 'queue', 'magazzino', 'assets', 'settings'].forEach((v) => {
        const sec = $('view-' + v);
        if (sec) sec.classList.toggle('hidden', v !== viewName);
      });

      $('topbar-view-label').textContent = labels[viewName] || 'Studio';
      updateSearchPlaceholder();
      updateResetFiltersVisibility();
      aggiornaNuovo();

      if (needsRender) {
        viewDirty[viewName] = false;
        if (Object.prototype.hasOwnProperty.call(viewLastSearch, viewName)) viewLastSearch[viewName] = curSearch;
        if (viewName === 'dashboard') { if (window.PVDashboard) window.PVDashboard.render(); }
        else if (viewName === 'catalog') renderCatalog();
        else if (viewName === 'queue') renderQueueView();
        else if (viewName === 'magazzino') A.renderMagazzino();
        else if (viewName === 'assets') renderAssetsView();
        else if (viewName === 'settings') {
          populateSettingsForm();
        }
      }
      if (viewName === 'settings') switchSettingsTab(state.activeSettingsTab);
    };

    if (prevView && prevView !== viewName && window.PVMotion) window.PVMotion.cambioVista(prevView, viewName, applyViewAndContent);
    else applyViewAndContent();
  }

  // Il "+" del menu crea quello che serve nella sezione in cui si è
  function cosaNuovo() {
    if (state.activeView === 'queue' || state.activeView === 'dashboard') return ['Nuovo ordine', () => A.apriOrdine()];
    if (A.vistaBobine()) return ['Nuova bobina', () => openFilamentModal(null, false)];
    if (state.activeView === 'magazzino') return ['Stampa per il magazzino', () => A.apriOrdine({ magazzino: true })];
    return ['Nuovo progetto', () => openEditor(null)];
  }
  const nuovoQui = () => cosaNuovo()[1]();
  function aggiornaNuovo() {
    const b = $('btn-new-part');
    const nome = cosaNuovo()[0];
    b.dataset.tip = `${nome} (N)`;
    b.title = `${nome} (N)`;
    b.setAttribute('aria-label', nome);
    b.querySelector('.cta-left > span').textContent = nome;
  }

  function svuotaRicerca() {
    state.search = '';
    $('search-input').value = '';
    $('btn-search-clear').classList.add('hidden');
    updateResetFiltersVisibility();
  }

  function updateSearchPlaceholder() {
    const inp = $('search-input');
    if (state.clientMode) {
      inp.placeholder = 'Cerca per codice, denominazione, marca, modello o materiale...';
    } else if (state.activeView === 'queue') {
      inp.placeholder = 'Cerca per cliente, riferimento, pezzo o stampante';
    } else if (A.vistaBobine()) {
      inp.placeholder = 'Cerca una bobina: sigla, marca, tipo, colore, posizione';
    } else if (state.activeView === 'magazzino') {
      inp.placeholder = 'Cerca un pezzo: nome, codice, macchina, posizione';
    } else if (state.activeView === 'assets') {
      inp.placeholder = 'Cerca un progetto, un codice o un file';
    } else if (state.activeView === 'settings') {
      inp.placeholder = 'Cerca un\'impostazione: tema, password, orario';
    } else {
      inp.placeholder = 'Cerca per nome, codice, marca, macchina, misure';
    }
    $('btn-search-clear').classList.toggle('hidden', !state.search.trim());
  }

  function updateResetFiltersVisibility() {
    const hasFilter =
      (state.activeView !== 'settings' && !!state.search.trim()) ||
      (state.activeView === 'catalog' && (state.statusFilter !== 'all' || !!state.brandFilter || !!state.modelFilter)) ||
      (state.activeView === 'queue' && state.ordScheda === 'stampa' && !!state.queuePrinterFilter) ||
      (A.vistaBobine() && (state.filAvailabilityFilter !== 'all' || !!state.filFamiglia || !!state.filTypeFilter || !!state.filModelFilter || !!state.filColorFilter || !!state.filGradeFilter || !!state.filLocationFilter)) ||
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
          ? 'Sotto scorta'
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
      state.queuePrinterFilter = '';
      state.ordFiltro = '';
      $('queue-printer-filter').value = '';
      renderQueueView();
    } else if (A.vistaBobine()) {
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
      state.filFamiglia = '';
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
    const fBadge = $('nav-count-magazzino');
    const aBadge = $('nav-count-assets');

    // Solo quello che aspetta qualcuno: niente totali, niente zeri
    const segna = (el, n, tipo) => {
      if (!el) return;
      el.textContent = String(n);
      el.classList.toggle('hidden', n === 0);
      el.classList.toggle(tipo, n > 0);
    };
    const parti = state.parts.filter((p) => p && !p.deleted);
    segna(pBadge, parti.filter((p) => p.status === 'Da sistemare').length, 'badge-alert');
    segna(qBadge, window.PVOrdini.raggruppa(state.printQueue).filter((o) => o.stato === 'pronto').length + state.richieste.length, 'badge-ready');
    // v9.3.22: del filamento si conta la somma delle sue bobine, come nella Dashboard
    segna(fBadge, parti.filter((p) => isPartLowStock(p)).length + getFilamentGroups().filter((g) => g.level !== 'ok').length, 'badge-alert');

    if (aBadge) {
      aBadge.textContent = '';
      aBadge.classList.add('hidden');
    }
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
        else if (state.activeView === 'magazzino') A.renderMagazzino();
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
      Accesso.vistaCliente();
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

  function fermaTimer() {
    window.addEventListener('pagehide', () => {
      if (state.pollTimerId) { clearInterval(state.pollTimerId); state.pollTimerId = null; }
    });
    // Tornando indietro nel browser la pagina può riaprirsi dalla memoria, con i timer fermi
    window.addEventListener('pageshow', (e) => { if (e.persisted) setupAutoSyncScheduler(); });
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
    A.statiImpostazioni();
    if (state.activeView === 'catalog') await renderCatalog();
    else if (state.activeView === 'queue') renderQueueView();
    else if (state.activeView === 'magazzino') A.renderMagazzino();
    else if (state.activeView === 'assets') await renderAssetsView();
    document.dispatchEvent(new CustomEvent('pv:dati'));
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
      if (state.activeView === 'magazzino') A.renderMagazzino();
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

  // Tocchi di fila su + e -: un avviso solo per pezzo, e "Annulla" li toglie tutti
  const tocchi = new Map(); // id -> { d: quanto è cambiato da quando c'è l'avviso, fino }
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
      const prima = tocchi.get(partId);
      const somma = (prima && Date.now() < prima.fino ? prima.d : 0) + appliedDelta;
      tocchi.set(partId, { d: somma, fino: Date.now() + 6500 }); // quanto resta in vista un avviso con il pulsante
      const sign = somma > 0 ? `+${somma}` : String(somma);
      playWorkshopBeep('step');
      showToast(`Giacenza ${part.id}: ${next} pz${somma ? ` (${sign})` : ''}`, 'success', {
        label: 'Annulla',
        chiave: `scaffale ${partId}`,
        onClick: somma ? () => { tocchi.delete(partId); adjustPartStock(partId, -somma, { skipUndo: true }); } : null
      });
    }
  }

  // ---------- v9.3.2: versione Bridge + Ricostruisci revisioni da Drive ----------
  let bridgeVersionWarned = false;

  function renderBridgeVersionStatus(info) {
    const el = $('bridge-version-status');
    if (!el || !info) return;
    el.textContent = info.upToDate
      ? `Versione ${info.version}, aggiornato.${info.folderPinned ? '' : ' Alla prossima sincronizzazione si lega alla tua cartella e non ne apre altre.'}`
      : info.hasSecurityHardening ? `Versione ${info.version}: la sincronizzazione funziona. Con la ${info.requiredVersion} ${info.linkCliente ? 'i limiti dei Collaboratori sono più stretti, lo script apre solo la tua cartella e c\'è il recupero della password.' : 'i progetti eliminati restano in archivio e arrivano i link e le richieste dei clienti.'}`
        : `Versione ${info.version}: pubblica la ${info.requiredVersion}.${info.canListFiles ? ' Adesso la tua cartella non è protetta.' : ' Fino ad allora "Ritrova i file" guarda solo quelli di questo dispositivo.'}`;
    el.classList.toggle('is-warn', !info.upToDate);
    A.versioneDelloScript(info);
  }

  async function checkBridgeVersionOnce(engine) {
    if (bridgeVersionWarned || engine !== 'bridge' || !DriveSync.hasBridgeConfigured(state.settings)) return;
    bridgeVersionWarned = true;
    try {
      const info = await DriveSync.getBridgeInfo(state.settings);
      renderBridgeVersionStatus(info);
      Accesso.dopoSync(info).catch((err) => console.warn('[PartVault] Chiave del dispositivo:', err));
      if (!info.upToDate) {
        // Una volta sola per versione: dopo resta scritto in Impostazioni
        const chiave = 'pv_bridge_avviso';
        let gia = '';
        try { gia = localStorage.getItem(chiave) || ''; } catch (e) { /* memoria non disponibile */ }
        if (gia !== info.requiredVersion) {
          showToast(`C'è uno script Google più recente (v${info.requiredVersion}): copialo da Impostazioni → Google Drive e pubblicalo.`, 'info', { label: 'Apri', onClick: () => { switchView('settings'); switchSettingsTab('drive'); } });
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
      message: 'Per ogni progetto cerco nella cartella del progetto i file 3D, le foto e i documenti che il catalogo non elenca più e li ricollego alla loro revisione (tramite revisionId). I file eliminati di proposito restano esclusi. Non viene eliminato nulla.',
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
    if (filesAdded > 0) setTimeout(() => { showRelabelNotices().catch((err) => window.PVRegistro.scrivi('Etichette', err)); }, 600);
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

  // Quali file tenere su questo dispositivo. Torna true se adesso ne mancano e vanno scaricati
  function fileDaTenere(modo) {
    const rango = { none: 0, cover: 1, photos: 2, all: 3 };
    const prima = DriveSync.normalizeSyncMediaMode(state.settings.syncMedia);
    const dopo = DriveSync.normalizeSyncMediaMode(modo);
    state.settings.syncMedia = dopo;
    if ((rango[dopo] || 0) <= (rango[prima] || 0)) return false;
    state.settings.lastRemoteModifiedTime = '';
    return true;
  }

  // Cartella, indirizzo e chiave: li legge solo "Collega"
  function readSyncFieldsIntoSettings() {
    const prevFolderId = DriveSync.parseFolderId(state.settings.driveFolderUrl);
    const nextFolderUrl = $('s-drive-folder-url').value.trim();
    const nextFolderId = DriveSync.parseFolderId(nextFolderUrl);
    state.settings.driveFolderUrl = nextFolderUrl;
    A.nuovoIndirizzo($('s-bridge-url').value.trim());
    state.settings.bridgeSecret = $('s-bridge-secret').value.trim();

    // If switched to a different Google Drive root folder, clear stale remote pointers so files & Sheets migrate cleanly
    if (prevFolderId && nextFolderId && prevFolderId !== nextFolderId) {
      state.settings.lastRemoteModifiedTime = '';
      state.settings.sheetsSpreadsheetId = '';
      state.settings.sheetsLastSyncAt = null;
      state.settings.hasPendingSync = true;
      state.pendingDriveDeletions = [];
      Platform.setStorage('pendingDriveDeletions', []);
      DriveSync.resetLocalDriveFileLinks().catch((err) => window.PVRegistro.scrivi('Sincronizzazione', err));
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

  // Una voce comune arrivata da Drive: solo quelle note, e solo se del tipo giusto. Il catalogo è di tutto il team,
  // quindi da lì non si toccano mai chiave, indirizzo dello script o password di questo dispositivo.
  function prendiComune(k, v) {
    const s = state.settings;
    if (k === 'scriptTeam') {
      if (v && v.u) s.scriptTeam = { u: String(v.u), v: String(v.v || '0'), at: String(v.at || '') };
      return;
    }
    const tipo = typeof DriveSync.extractTeamStudioSettings({})[k];
    if (tipo === 'undefined' || k === 'updatedAt' || v === undefined || v === null) return;
    if (tipo === 'number') { if (Number.isFinite(Number(v))) s[k] = Number(v); return; }
    if (tipo === 'boolean') { if (typeof v === 'boolean') s[k] = v; return; }
    if (!v && ['companyName', 'idFormat', 'qrLabelFormat'].includes(k)) return;
    s[k] = k === 'geminiModel' ? DriveSync.normalizeGeminiModel(v) : String(v);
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
      // Solo le voci più recenti di quelle di qui: le altre possono essere appena cambiate e non ancora partite
      const mie = DriveSync.extractTeamStudioSettings(state.settings);
      const { blocco, daLi } = DriveSync.mergeStudioSettings(mie, src.studioSettings);
      for (const k of daLi) prendiComune(k, src.studioSettings[k]);
      if (blocco.date) {
        state.settings.studioSettingsUpdatedAt = blocco.updatedAt;
        state.settings.studioDate = blocco.date;
      }
      if (JSON.stringify(mie) !== JSON.stringify(DriveSync.extractTeamStudioSettings(state.settings))) teamSettingsUpdated = true;
    }
    if (Accesso.daCatalogo(src.studioSecurity)) teamSettingsUpdated = true;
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
        setTimeout(() => { showRelabelNotices().catch((err) => window.PVRegistro.scrivi('Etichette', err)); }, 400);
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
        switchSettingsTab('drive');
        showToast('Prima collega Google Drive: con un codice invito, o seguendo i tre passi.', 'info');
      }
      return;
    }

    if (engine === 'oauth' && !DriveSync.isOAuthConnected()) {
      if (silent) return;
      if (!state.settings.driveClientId) {
        switchView('settings');
        switchSettingsTab('drive');
        showToast('Inserisci il Client ID OAuth nella scheda Google Drive API.', 'error');
        return;
      }
      try { await DriveSync.connectOAuth(state.settings.driveClientId); }
      catch (err) { showToast(err.message, 'error'); return; }
    }

    if (engine === 'bridge' && (!state.settings.bridgeUrl || !state.settings.bridgeSecret)) {
      if (!silent) {
        switchView('settings');
        switchSettingsTab('drive');
        showToast('Mancano l\'indirizzo dello script e la chiave.', 'info');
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
      state.settings.hasPendingSync = !!res.ripassare || (state.dirtySeq || 0) !== dirtyAtStart;
      await saveSettings();
      await reloadData();
      if (Array.isArray(res.relabels) && res.relabels.length > 0) {
        console.info('[PartVault] Revisioni rinumerate durante la sync:', res.relabels);
      }
      setTimeout(() => { showRelabelNotices().catch((err) => window.PVRegistro.scrivi('Etichette', err)); }, silent ? 1500 : 400);
      if (engine === 'bridge') A.allineaScript().catch((e) => console.warn('[PartVault] Allineamento:', e.message));
      checkBridgeVersionOnce(engine).catch((err) => window.PVRegistro.scrivi('Script Google', err));

      const mediaPending = (res.pendingUploads ? res.pendingUploads.length : 0) +
                           (res.pendingDownloads ? res.pendingDownloads.length : 0);

      if (!silent) {
        const delTxt = res.driveDeletedCount > 0 ? ` · ${res.driveDeletedCount} file spostati in archivio` : '';
        const summary = mediaPending > 0
          ? `Catalogo sincronizzato (${res.total} schede${delTxt}). Coda per ${mediaPending} media in background...`
          : `Sync Drive OK: ${res.total} schede (${res.uploadedCount} inviate, ${res.downloadedCount} ricevute${delTxt}).`;
        setSyncProgress(summary, 100);
        if (mediaPending === 0) setTimeout(() => $('sync-progress-wrap').classList.add('hidden'), 2000);
        showToast(summary, 'success');
      } else if (res.downloadedCount > 0) {
        showToast(`Auto-Sync: ricevute ${res.downloadedCount} novità dai colleghi.`, 'success');
      } else if (res.driveDeletedCount > 0) {
        showToast(`Auto-Sync: ${res.driveDeletedCount} file spostati in "Progetti eliminati" su Drive.`, 'info');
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
        window.PVRegistro.scrivi('Sincronizzazione', err);
      } else {
        console.warn('[Sincronizzazione] Rimandata:', err.message);
      }
      if (err.tanteEliminazioni) A.mostraFreno(err);
      if (engine === 'bridge') A.syncNonRiuscita(err).catch((e) => console.warn('[PartVault] Allineamento:', e.message));
    } finally {
      state.syncInFlight = false;
      updateSyncStatusUI();
      if (state.syncQueuedAfterFlight) {
        state.syncQueuedAfterFlight = false;
        scheduleAutoSyncPush(800);
      }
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

  // ---------- Event Binding ----------
  function bindEvents() {
    $('confirm-ok-btn').addEventListener('click', () => resolveConfirm(true));
    $('confirm-cancel-btn').addEventListener('click', () => resolveConfirm(false));
    $('confirm-modal').addEventListener('click', (e) => { if (e.target === $('confirm-modal')) resolveConfirm(false); });

    Accesso.collegaPulsanti();

    $('btn-showroom-enter').addEventListener('click', () => {
      setClientMode(true);
    });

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
      else if (state.activeView === 'magazzino') A.renderMagazzino();
      else if (state.activeView === 'assets') renderAssetsView();
      else if (state.activeView === 'settings') A.cercaImpostazioni('');
      unlockGlobalSearchForUser(); $('search-input').focus();
    });

    $('btn-empty-reset-filters').addEventListener('click', resetActiveFilters);
    $('btn-fil-empty-reset').addEventListener('click', resetActiveFilters);
    $('btn-save-and-new').addEventListener('click', () => saveEditorForm(null, true));

    $('main-nav-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view]');
      if (btn) switchView(btn.dataset.view);
    });

    $('btn-new-part').addEventListener('click', nuovoQui);
    $('btn-empty-new').addEventListener('click', () => openEditor(null));
    $('btn-load-demo').addEventListener('click', loadPanattaDemo);
    $('btn-sync-now').addEventListener('click', () => runDriveSyncFlow({ silent: false, checkMetaFirst: false }));
    $('btn-reset-filters').addEventListener('click', resetActiveFilters);

    const dispatchSearchRender = debounce(() => {
      if (state.activeView === 'catalog') renderCatalog();
      else if (state.activeView === 'queue') renderQueueView();
      else if (state.activeView === 'magazzino') A.renderMagazzino();
      else if (state.activeView === 'assets') renderAssetsView();
      else if (state.activeView === 'settings') A.cercaImpostazioni(state.search);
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

    // Ogni modulo collega i suoi pulsanti
    eventiCatalogo();
    eventiDocumenti();
    A.eventiEliminati();
    A.eventiRecupero();
    A.eventiRapida();
    A.eventiRichieste();
    A.eventiInvio();
    A.eventiPrezzi();
    A.eventiIngresso();
    eventiOrdini();
    eventiModuloOrdine();
    eventiRiga();
    eventiMagazzino();
    eventiStampanti();
    eventiStudio3D();
    eventiComandi();
    eventiSchedeImpostazioni();
    eventiCercaEPesa();
    eventiScaffale();
    eventiModuloBobina();
    eventiArchivio();
    eventiSchedaStampa();
    eventiSchedaCodiceCosti();
    eventiSchedaCampi();
    eventiSchedaFile();
    eventiDettaglioRicambio();
    eventiVetrina();
    eventiDrive();
    eventiPreferenze();
    eventiBackup();

    // Printer Maintenance Reminder Banner Controls
    $('btn-maint-banner-open').addEventListener('click', () => {
      switchView('settings');
      switchSettingsTab('printers');
    });
    $('btn-maint-banner-dismiss').addEventListener('click', () => {
      state.maintBannerDismissed = true;
      $('maint-reminder-banner').classList.add('hidden');
    });

    // Modals close
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => (MODULI[btn.dataset.closeModal] ? chiudiModulo(btn.dataset.closeModal) : closeModal(btn.dataset.closeModal)));
    });
    ['client-modal', 'bundle-modal', 'quote-modal'].forEach((mid) => {
      $(mid).addEventListener('click', (e) => { if (e.target === $(mid)) closeModal(mid); });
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
          if (ev.data.reason === 'unlock' || ev.data.reason === 'lock') {
            Accesso.daAltraScheda(ev.data.reason);
          } else {
            handleExternalDataSync();
          }
        }
      };
    }
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && (changes.filaments_v1 || changes.printQueue_v1 || changes.printers_v1)) {
          if (Date.now() < A.ignoreSelfStorageUntil) return;
          handleExternalDataSync();
        }
      });
    }
    $('lightbox').addEventListener('click', (e) => {
      const lb = $('lightbox');
      if (lb && lb.dataset.pvGestureLock === '1') return;
      if (e.target === lb || e.target === $('lightbox-stage')) closeLightbox();
    });
    $('btn-lightbox-close').addEventListener('click', (e) => { e.stopPropagation(); closeLightbox(); });

    // Warn before closing tab/window with unsaved Editor changes or active Drive upload
    window.addEventListener('beforeunload', (e) => {
      const editorOpen = !$('editor-modal').classList.contains('hidden');
      if ((editorOpen && state.editorDirty) || state.syncInFlight) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    // Un modulo che il browser non manda per un campo nascosto: di suo non lo direbbe, e "Salva" sembrerebbe rotto
    let campoNonValido = 0;
    document.addEventListener('invalid', (e) => {
      const c = e.target;
      for (let d = c.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
      clearTimeout(campoNonValido);
      campoNonValido = setTimeout(() => {
        if (c.getClientRects().length) return; // si vede: lo dice il browser, accanto al campo
        const nome = String((c.labels && c.labels[0] && c.labels[0].textContent) || c.getAttribute('aria-label') || c.placeholder || c.id).replace(/\s+/g, ' ').trim();
        showToast(`Non ho salvato. Controlla "${nome}": ${c.validationMessage}`, 'error');
      }, 60);
    }, true);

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
        } else if (!$('ordine-modal').classList.contains('hidden')) {
          e.preventDefault();
          salvaOrdine(null);
        } else if (!$('queue-modal').classList.contains('hidden')) {
          e.preventDefault();
          salvaRiga(null);
        }
      } else if (!typing && !e.ctrlKey && !e.metaKey && e.altKey && !state.clientMode) {
        const viewMap = { '0': 'dashboard', '1': 'catalog', '2': 'queue', '3': 'magazzino', '4': 'assets', '5': 'settings' };
        if (viewMap[e.key]) {
          e.preventDefault();
          switchView(viewMap[e.key]);
        }
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !state.clientMode && e.key !== 'Escape') {
        if (e.key.toLowerCase() === 'n' && !document.querySelector('.modal-backdrop:not(.hidden)')) {
          e.preventDefault();
          nuovoQui();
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
        else if (!$('pwd-modal').classList.contains('hidden')) Accesso.chiudiFinestra();
        else if (!$('rec-modal').classList.contains('hidden')) A.chiudiRecupero();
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
        else if (!$('ordine-modal').classList.contains('hidden')) chiudiModulo('ordine-modal');
        else if (!$('filament-modal').classList.contains('hidden')) chiudiModulo('filament-modal');
        else if (!$('printer-modal').classList.contains('hidden')) closeModal('printer-modal');
        else if (!$('quote-modal').classList.contains('hidden')) closeModal('quote-modal');
        else if (!$('bundle-modal').classList.contains('hidden')) closeModal('bundle-modal');
        else if (!$('part-summary-modal').classList.contains('hidden')) closeModal('part-summary-modal');
        else if (!$('client-modal').classList.contains('hidden')) closeModal('client-modal');
        else if (altraFinestra()) altraFinestra().click(); // Eliminati, Richiesta, Invia al cliente, scheda rapida...
        else if (editorOpen) requestCloseEditor();
        else if (document.activeElement === $('search-input')) {
          if (state.search.trim()) {
            state.search = '';
            $('search-input').value = '';
            $('btn-search-clear').classList.add('hidden');
            updateResetFiltersVisibility();
            if (state.activeView === 'catalog') renderCatalog();
            else if (state.activeView === 'queue') renderQueueView();
            else if (state.activeView === 'magazzino') A.renderMagazzino();
            else if (state.activeView === 'assets') renderAssetsView();
            else if (state.activeView === 'settings') A.cercaImpostazioni('');
          } else {
            $('search-input').blur();
          }
        }
      }
    });
  }

  // La croce della finestra più in alto tra quelle che non sono nell'elenco di Esc. Senza, Indietro sul telefono non le chiudeva
  function altraFinestra() {
    const l = [...document.querySelectorAll('.modal-backdrop:not(.hidden)')].filter((x) => x.querySelector('[data-close-modal]'));
    l.sort((a, b) => (Number(getComputedStyle(a).zIndex) || 0) - (Number(getComputedStyle(b).zIndex) || 0));
    return l.length ? l[l.length - 1].querySelector('[data-close-modal]') : null;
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
    state.ordScheda = 'ordini';
    state.ordFiltro = '';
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
    // Esc chiude il menu e basta (non anche la finestra sotto), e la tastiera torna sul suo pulsante
    window.addEventListener('keydown', (e) => {
      const m = e.key === 'Escape' && document.querySelector('.pv-popover-menu:not(.hidden)');
      if (!m) return;
      closeAllPopovers();
      const b = m.parentElement.querySelector('.pv-more-trigger');
      if (b) b.focus({ preventScroll: true });
      e.stopImmediatePropagation();
    }, true);
    bindAutoSyncLifecycle();
    fermaTimer();
    setupAutoSyncScheduler();
    $('sort-select').value = state.sortBy;
    $('btn-view-grid').classList.toggle('active', state.viewMode === 'grid');
    $('btn-view-table').classList.toggle('active', state.viewMode === 'table');
    await reloadData();
    await A.riprendiVoci();
    if (!state.clientMode) switchView(state.activeView || 'dashboard');

    const bloccato = Accesso.avvio(await isExtensionSessionUnlocked());
    if (!bloccato && state.settings.autoSyncEnabled !== false && DriveSync.isConfigured(state.settings)) {
      runDriveSyncFlow({ silent: true, checkMetaFirst: false });
    }
    requestAnimationFrame(() => syncSlidingTabInk($('main-nav-tabs'), '.nav-item.active'));
    window.addEventListener('resize', debounce(() => {
      syncSlidingTabInk($('main-nav-tabs'), '.nav-item.active');
      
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
    // Se c'è già l'immagine della vetrina, la copertina è quella: stessa luce e stesso angolo per tutti
    const pronta = window.PVImmagini ? await window.PVImmagini.blob(part, 'foto') : null;
    if (pronta) {
      const img = await createImageBitmap(pronta);
      const t = document.createElement('canvas');
      t.width = 1280;
      t.height = 960;
      const x = t.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, 960);
      g.addColorStop(0, '#eef2f5');
      g.addColorStop(1, '#cdd6de');
      x.fillStyle = g;
      x.fillRect(0, 0, 1280, 960);
      x.drawImage(img, 160, 0, 960, 960);
      return new Promise((ok, no) => t.toBlob((b) => (b ? ok(b) : no(new Error('Immagine non creata.'))), 'image/png'));
    }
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
      showToast('Esci dalla Modalità Cliente per creare un nuovo progetto.', 'error');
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
      showToast(count === 1 ? '1 file allegato al nuovo progetto.' : `${count} file allegati al nuovo progetto.`, 'success');
    }
    return true;
  }

  async function importIncomingFilesToPart(partId, files) {
    if (state.clientMode) {
      showToast('Esci dalla Modalità Cliente per modificare un progetto.', 'error');
      return false;
    }
    const target = state.parts.find((p) => p && p.id === partId && !p.deleted);
    if (!target) {
      showToast('Progetto non trovato.', 'error');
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
    getPendingRelabelCount: () => getPendingRelabelNotices().length,
    getAttentionMetrics,
    newJobForPart: (id, magazzino) => A.apriOrdine({ pezzi: [{ partId: id, qty: 1 }], magazzino: !!magazzino }),
    nuovoProgetto: () => openEditor(null),
    setJobStatus: (jobId, status, opts) => updateJobStatus(jobId, status, opts),
    pianoOrdine,
    piattoFinito,
    datiFallita,
    registraFallita,
    apriFallita: (jobId, pct) => apriFallita(jobId, pct),
    closeJob: (jobId, toStock) => completeJobOrder(jobId, !!toStock),
    closeQuickPanel: () => closeCatalogDetailPanel(),
    openJob: (jobId) => A.vediOrdine(jobId),
    dettagliRiga: (jobId) => A.apriRiga(jobId),
    vaiOrdini: (scheda, filtro) => A.vaiOrdini(scheda, filtro),
    vaiMagazzino: (scheda, filtro) => A.vaiMagazzino(scheda, filtro),
    codiceInventario: (c) => A.codiceInventario(c),
    schedaRapida: (c) => A.schedaRapida(c),
    vociSezione: () => { const f = A.vociSezione[state.activeView === 'magazzino' ? state.magScheda : state.activeView]; return f ? f() : []; },
    etichetteDaRifare: () => A.etichetteDaRifare(),
    consegnaRighe: (ids) => A.consegnaRighe(ids),
    impegnati: (id) => A.impegnati(id),
    openFilament: (id) => { switchView('filaments'); openFilamentModal(id); },
    adjustStock: (id, delta) => adjustPartStock(id, delta),
    registraMovimento,
    datiPerCopia: async () => manifestoBackup(await PartDB.getAllParts(true), [], 'dati-v1'),
    importaCopia: (file, modo) => importBackupFile(file, modo),
    impostazioni: { apri: (p) => A.switchSettingsTab(p), vai: (id) => A.vaiImpostazione(id), aperta: () => A.paginaAperta(), titolo: () => A.titoloImpostazioni(), daSalvare: () => A.scritteDaSalvare() },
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
    exitClientMode: () => Accesso.esciDaCliente(),
    cancelCoverGeneration,
    partsMissingCover,
    generateMissingCovers,
    onChange: (fn) => { pvListeners.add(fn); return () => pvListeners.delete(fn); },
    notify: pvNotify,
    segnaDaSincronizzare: () => markPendingSync(),
    salvaRichiesta: (r) => A.salvaRichiesta(r),
    richieste: () => state.richieste,
    apriRichiesta: (codice) => A.apriRichiesta(codice)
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

  // Per gli altri file
  Object.assign(A, {
    adjustPartStock, aggiornaNuovo, contaGrammi, ensureBrandModelMaterialInTaxonomy, ensureFilesMetaLoaded, findBrandObj, findModelObj, firmaMovimento,
    generateReadablePartId, getBrandComboItems, getMaterialComboItems, getModelComboItems, muoviGrammi, muoviStock, nomeOrdine, openLightbox,
    previewBrandCode, previewModelCode, pvNotify, readSyncFieldsIntoSettings, rebuildRevisionsFromDrive, refreshCatalogModelFilter, reloadData,
    renderActiveFilterChips, renderBridgeVersionStatus, resetActiveFilters, riallineaCodiciSpostati, runDriveSyncFlow, saveTaxonomy,
    fileDaTenere, scheduleAutoSyncPush, scrubGlobalSearchAutofill, svuotaRicerca, setClientMode, setSyncProgress, setupAutoSyncScheduler, showRelabelNotices, switchView,
    updateNavCounts, updateResetFiltersVisibility, updateSearchPlaceholder
  });

  document.addEventListener('DOMContentLoaded', startApp);
})();
