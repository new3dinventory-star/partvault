/*
 * PartVault Studio — modifica di un ricambio: campi, revisioni, costi, foto e file 3D.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, ATT, buildStandardFilename, closeModal, debounce, downloadAssetFile, editorFilenameFor, el, findFilamentById, findPrinterById,
    formatBytes, formatMoney, formatPrinterBed, formatPrintTime, getActivePrinters, getActiveQueueJobs, getDefaultPrinter, getDeviceLabel,
    getPartMaterial, getPhotoUrl, is3DPreviewable, isF3DFile, leggiCampi, markPendingSync, newRevisionId, nextRevisionLabel, normalizePrinterBed,
    normalizePrintTimeInputs, open3DViewerForBlob, open3DViewerForFileId, openClientModal, openF3DPreviewForBlob, openF3DPreviewForFileId,
    openModal, parseDimensionsString, parseEditorPrintMinutes, printWarehouseQrLabels, PZ, randomFileId, refreshFilamentPickerOptions,
    refreshPrinterPickerOptions, renderBedFitBadge, sanitizeExternalUrl, setEditorDirty, showConfirm, showToast, SyncMerge
  } = A;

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

  // Dal telefono un progetto nuovo comincia dalla foto: poi nome e marca, il resto si completa quando si vuole.
  // Resta "In revisione" anche aprendo tutti i campi: in vetrina ci va solo quando qualcuno preme "Definitivo".
  function schedaBreve(si) {
    $('editor-modal').classList.toggle('breve', si);
    if (si) setEditorStatus('Da sistemare');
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
      material: A.materialCombo ? A.materialCombo.getValue() : '',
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
    const brand = A.brandCombo ? A.brandCombo.getValue() : '';
    const model = A.modelCombo ? A.modelCombo.getValue() : '';
    const bCode = brand ? A.previewBrandCode(brand) : 'GEN';
    const mCode = A.previewModelCode(brand, model);

    $('editor-modal').classList.toggle('senza-marca', !brand);
    if (!state.editingPartId || forceRegen) {
      $('f-id').value = A.generateReadablePartId(brand, model);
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
      brand: A.brandCombo ? A.brandCombo.getValue() : '',
      model: A.modelCombo ? A.modelCombo.getValue() : ''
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
    A.brandCombo = new CreatableCombobox({
      inputEl: $('f-brand'),
      toggleEl: $('f-brand-toggle'),
      menuEl: $('f-brand-menu'),
      allowEmpty: false,
      addPrefix: 'Aggiungi marca',
      nextCodeProvider: (q) => A.previewBrandCode(q),
      onSelect: (val) => {
        setEditorDirty(true);
        syncModelComboboxForBrand(val);
        updateCodeBreakdownAndAutoId(false);
      },
      onAdd: async (val) => {
        const res = await A.ensureBrandModelMaterialInTaxonomy(val, '', '');
        setEditorDirty(true);
        syncModelComboboxForBrand(val);
        updateCodeBreakdownAndAutoId(false);
        showToast(`Marca "${val}" aggiunta con codice [${res.brandObj.code}].`, 'success');
      },
      onDelete: async (brandLabel) => {
        const bObj = A.findBrandObj(brandLabel);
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
        await A.saveTaxonomy(true);
        if (A.brandCombo.getValue().toLowerCase() === bObj.name.toLowerCase()) {
          A.brandCombo.setValue('');
          A.modelCombo.setValue('');
          syncModelComboboxForBrand('');
          updateCodeBreakdownAndAutoId(false);
        }
        A.brandCombo.renderMenu();
        showToast(`Marca "${bObj.name}" eliminata dal menu.`, 'info');
      },
      onChange: (val) => {
        setEditorDirty(true);
        syncModelComboboxForBrand(val);
        updateCodeBreakdownAndAutoId(false);
      }
    });

    A.modelCombo = new CreatableCombobox({
      inputEl: $('f-model'),
      toggleEl: $('f-model-toggle'),
      menuEl: $('f-model-menu'),
      allowEmpty: true,
      emptyLabel: 'Nessun modello / Universale [UNI]',
      addPrefix: 'Aggiungi modello',
      nextCodeProvider: (q) => A.previewModelCode(A.brandCombo.getValue(), q),
      onSelect: () => { setEditorDirty(true); updateCodeBreakdownAndAutoId(false); },
      onAdd: async (val) => {
        const curBrand = A.brandCombo.getValue();
        if (curBrand) {
          const res = await A.ensureBrandModelMaterialInTaxonomy(curBrand, val, '');
          updateCodeBreakdownAndAutoId(false);
          showToast(`Modello "${val}" [${res.modelObj.code}] aggiunto a ${curBrand}.`, 'success');
        } else showToast('Seleziona o inserisci prima una Marca.', 'info');
        setEditorDirty(true);
      },
      onDelete: async (modelLabel) => {
        const curBrand = A.brandCombo.getValue();
        const bObj = A.findBrandObj(curBrand);
        if (!bObj) return;
        const mObj = A.findModelObj(bObj, modelLabel);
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
        await A.saveTaxonomy(true);
        if (A.modelCombo.getValue().toLowerCase() === mObj.name.toLowerCase()) {
          A.modelCombo.setValue('');
          updateCodeBreakdownAndAutoId(false);
        }
        A.modelCombo.setOptions(A.getModelComboItems(curBrand));
        A.modelCombo.renderMenu();
        showToast(`Modello "${mObj.name}" eliminato.`, 'info');
      },
      onChange: () => { setEditorDirty(true); updateCodeBreakdownAndAutoId(false); }
    });

    A.materialCombo = new CreatableCombobox({
      inputEl: $('f-material'),
      toggleEl: $('f-material-toggle'),
      menuEl: $('f-material-menu'),
      allowEmpty: true,
      emptyLabel: 'Nessun materiale specificato',
      addPrefix: 'Aggiungi materiale',
      onSelect: () => setEditorDirty(true),
      onAdd: async (val) => {
        await A.ensureBrandModelMaterialInTaxonomy('', '', val);
        setEditorDirty(true);
        showToast(`Materiale "${val}" aggiunto al menu.`, 'success');
      },
      onDelete: async (matLabel) => {
        if (!state.taxonomy.deletedMaterials) state.taxonomy.deletedMaterials = {};
        state.taxonomy.deletedMaterials[matLabel.toLowerCase()] = new Date().toISOString();
        state.taxonomy.materials = (state.taxonomy.materials || []).filter((x) => x.toLowerCase() !== matLabel.toLowerCase());
        await A.saveTaxonomy(true);
        if (A.materialCombo.getValue().toLowerCase() === matLabel.toLowerCase()) A.materialCombo.setValue('');
        A.materialCombo.renderMenu();
        showToast(`Materiale "${matLabel}" rimosso.`, 'info');
      },
      onChange: () => setEditorDirty(true)
    });
  }

  function syncModelComboboxForBrand(brandName) {
    if (!A.modelCombo) return;
    A.modelCombo.setOptions(A.getModelComboItems(brandName));
    A.modelCombo.setAddPrefix(brandName ? `Aggiungi modello per ${brandName}:` : 'Aggiungi modello:');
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
      marca: A.brandCombo.getValue(),
      modello: A.modelCombo.getValue(),
      materiale: A.materialCombo.getValue(),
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
    $('f-energy-rate').value = String(state.settings.defaultEnergyRate ?? 0.30);
    $('editor-wear-info-tag').textContent = defPrn
      ? `${defPrn.name}: ${defWatts}W · Usura ${formatMoney(defWear)}`
      : `Usura base: ${formatMoney(defWear)} / stampa`;
    $('filament-calc-box').classList.add('hidden');
    state.editorFilColorFilter = '';
    refreshFilamentPickerOptions('');
    refreshPrinterPickerOptions(defPrn ? defPrn.id : '');
    A.brandCombo.setOptions(A.getBrandComboItems());
    A.materialCombo.setOptions(A.getMaterialComboItems());
    switchNotesTab('internal');
    switchMediaDockTab('photo');

    const sourceId = partId || duplicateFromId;
    const isDuplicate = !partId && !!duplicateFromId;

    if (!sourceId) {
      const defaultBrand = state.taxonomy.brands.length === 1 ? state.taxonomy.brands[0].name : '';
      $('editor-title').textContent = 'Nuovo progetto';
      $('f-name').value = '';
      A.brandCombo.setValue(defaultBrand);
      syncModelComboboxForBrand(defaultBrand);
      A.modelCombo.setValue('');
      A.materialCombo.setValue('');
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

      A.brandCombo.setValue(part.brand || '');
      syncModelComboboxForBrand(part.brand || '');
      A.modelCombo.setValue(part.model || '');
      A.materialCombo.setValue(getPartMaterial(part));

      const totalMin = parseInt(part.printTimeMinutes || 0, 10) || 0;
      $('f-print-h').value = totalMin >= 60 ? Math.floor(totalMin / 60) : (totalMin > 0 ? 0 : '');
      $('f-print-m').value = totalMin > 0 ? (totalMin % 60) : '';
      scriviPiatto(part);
      state.editorCompat = ATT.altri(part);
      state.editorMisure = part.misure || null;

      if (isDuplicate) {
        const newId = A.generateReadablePartId(part.brand || '', part.model || '');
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
        $('editor-title').textContent = 'Modifica progetto';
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
    riconosciCosti(sourceId ? state.parts.find((x) => x.id === sourceId) : null);
    updateEditorEconomics();
    updateEditorBedFitBadge();
    // v9.3.10: Creazione rapida automatica in 2 tempi per i nuovi ricambi (modifica = vista completa, salvo preferenza esplicita)
    const isBrandNewPart = !partId && !duplicateFromId;
    const autoQuick = state.settings.editorQuickMode === true || (isBrandNewPart && state.settings.editorQuickMode !== false);
    applyEditorQuickMode(autoQuick, false);
    const breve = isBrandNewPart && window.matchMedia('(max-width: 760px)').matches;
    $('editor-modal').classList.remove('breve');
    if (breve) {
      schedaBreve(true);
      // La marca entra nel codice e nell'etichetta: di corsa non ci si accorge che era già scritta, quindi si sceglie
      A.brandCombo.setValue('');
      syncModelComboboxForBrand('');
      updateCodeBreakdownAndAutoId(true);
      setEditorDirty(false);
    }
    switchEditorTab('general');
    openModal('editor-modal');
    const drawerBody = $('part-form');
    if (drawerBody) drawerBody.scrollTop = 0;
    if (!breve) setTimeout(() => $('f-name').focus(), 40); // con la tastiera aperta la foto non si vedrebbe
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

    totEl.textContent = totCost !== null ? `Costo ${formatMoney(totCost)}` : 'Costo —';
    mostraConto();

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
    A.ancheMarca.setValue('');
    A.ancheModello.setValue('');
    if (apri) {
      A.ancheMarca.setOptions(A.getBrandComboItems().map((x) => Object.assign(x, { removable: false })));
      A.ancheModello.setOptions([]);
      $('f-anche-marca').focus();
    }
  }

  // Restituisce false se c'è qualcosa scritto a metà
  async function aggiungiAnche() {
    const marca = A.ancheMarca.getValue();
    const modello = A.ancheModello.getValue();
    if (!marca) {
      showToast('Scrivi almeno la marca.', 'error');
      $('f-anche-marca').focus();
      return false;
    }
    const prima = state.editorCompat.length;
    state.editorCompat = ATT.pulisci(state.editorCompat.concat({ brand: marca, model: modello }), A.brandCombo.getValue(), A.modelCombo.getValue());
    if (state.editorCompat.length === prima) showToast(`${ATT.nome({ brand: marca, model: modello })} c'è già.`, 'info');
    else {
      setEditorDirty(true);
      await A.ensureBrandModelMaterialInTaxonomy(marca, modello, '');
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
      if (!A.materialCombo.getValue()) A.materialCombo.setValue(d.materiale);
      if (d.note && !$('f-notes').value.trim()) $('f-notes').value = d.note;
    }
    state.editorMisure = Object.assign({ n: d.nome }, d.misure);
    schedaBreve(false); // arriva già con misure, file e costi
    await addGenericFilesToEditor('attachment', [d.file]);
    if (!state.editorPhotos.length) {
      try {
        const fil = findFilamentById($('f-filament-id').value);
        const png = await immagineDaStl(d.stl, (fil && fil.colorHex) || '#E0A63C');
        await addPhotosToEditor([new File([png], 'render_3d.png', { type: 'image/png' })], '3mf-auto');
      } catch { /* la foto si può aggiungere dopo */ }
    }
    ricalcolaCosti(true);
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

  // Filamento, corrente e usura di un pezzo con i valori di adesso. L'usura è per stampata: a piatto pieno si divide.
  function costiCalcolati() {
    const pr = findPrinterById($('f-printer-id').value);
    const kg = parseFloat($('f-filament-rate').value) || (state.settings.defaultFilamentRate ?? 22);
    const watt = parseFloat($('f-printer-watts').value) || (state.settings.defaultPrinterWatts ?? 150);
    const tariffa = parseFloat($('f-energy-rate').value) || (state.settings.defaultEnergyRate ?? 0.30);
    const kwh = minutiPerPezzo() / 60 * watt / 1000;
    const base = Number(pr ? pr.wearCost : (state.settings.defaultPrinterWear ?? 1.2)) || 0;
    return { filamento: (parseFloat($('f-weight').value) || 0) / 1000 * kg, kwh, corrente: kwh * tariffa, usura: base / (leggiPiatto().platePieces || 1) };
  }
  // I tre costi che l'app calcola restano calcolati finché non li scrivi tu: seguono peso, filamento, tempi, piatto e
  // stampante. Fino alla 11.6.0 il filamento faceva eccezione, e poteva restare fuori dal totale senza dirlo.
  const aMano = new Set();
  const COSTI = { 'f-cost': 'filamento', 'f-power-cost': 'corrente', 'f-wear-cost': 'usura' };
  const diverso = (id, v) => $(id).value !== '' && Math.abs(parseFloat($(id).value) - v) > 0.011;
  function seguiCosti() {
    const ora = costiCalcolati();
    if (!aMano.has('f-cost')) $('f-cost').value = ora.filamento > 0 ? ora.filamento.toFixed(2) : '';
    if (!aMano.has('f-power-cost')) {
      $('f-power-kwh').value = ora.kwh > 0 ? ora.kwh.toFixed(2) : '';
      $('f-power-cost').value = ora.kwh > 0 ? ora.corrente.toFixed(2) : '';
    }
    if (!aMano.has('f-wear-cost')) $('f-wear-cost').value = ora.usura.toFixed(2);
    aggiornaContoPiatto();
    updateEditorEconomics();
  }
  /** Aprendo una scheda: quello che non torna con il calcolo lo ha scritto qualcuno, e resta com'è. */
  function riconosciCosti(part) {
    aMano.clear();
    if (!part) return;
    const ora = costiCalcolati();
    for (const [id, k] of Object.entries(COSTI)) if (diverso(id, ora[k])) aMano.add(id);
    const scritto = (v) => v !== '' && v !== null && v !== undefined;
    if (!scritto(part.powerCost) && !scritto(part.wearCost)) { // schede vecchie: un costo macchina solo, che ha già dentro l'usura
      if (scritto(part.machineCost)) { aMano.add('f-power-cost'); aMano.add('f-wear-cost'); }
    } else {
      if (!scritto(part.wearCost)) aMano.add('f-wear-cost'); // tolta apposta
      if ($('f-cost').value === '' && ora.filamento > 0) $('f-cost').value = ora.filamento.toFixed(2);
    }
  }
  /** È cambiato il filamento: la sua tariffa vale anche se prima il costo era scritto a mano. */
  function tariffaFilamento(kg) {
    if (kg !== null) $('f-filament-rate').value = String(kg);
    aMano.delete('f-cost');
    seguiCosti();
  }
  // Cosa c'è dentro al costo, sempre in vista: se manca il filamento si legge
  function mostraConto() {
    const box = $('editor-conto');
    const v = (id) => parseFloat($(id).value) || 0;
    const voci = [['filamento', v('f-cost')], ['corrente', v('f-power-cost')], ['usura', v('f-wear-cost')], ['ferramenta', v('f-hardware-cost')], ['manodopera', v('f-labor-cost')]].filter((x) => x[1] > 0);
    const ora = costiCalcolati();
    const manca = $('f-cost').value === '' && !v('f-weight') && (minutiPerPezzo() > 0 || $('f-price').value !== '');
    const suo = aMano.has('f-cost') && ora.filamento > 0 && diverso('f-cost', ora.filamento);
    const testo = voci.map((x) => `${x[0]} ${formatMoney(x[1])}`).join(', ');
    box.replaceChildren();
    if (voci.length > 1 || voci.some((x) => x[0] !== 'usura')) box.append(testo.charAt(0).toUpperCase() + testo.slice(1) + '.');
    if (manca) box.append(el('strong', '', ' Manca il peso: il filamento non è contato.'));
    if (suo) {
      box.append(` Il filamento è scritto a mano: con ${$('f-weight').value} g sarebbero ${formatMoney(ora.filamento)}. `);
      const b = el('button', 'link-testo', 'Usa il calcolo');
      b.type = 'button';
      b.addEventListener('click', () => { setEditorDirty(true); tariffaFilamento(null); });
      box.append(b);
    }
    box.classList.toggle('is-avviso', manca);
    box.classList.toggle('hidden', !box.textContent);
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
    if ($('f-power-kwh').value === '') aMano.delete('f-power-cost'); else aMano.add('f-power-cost');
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

    $('f-printer-watts').value = String(watts);
    $('editor-wear-info-tag').textContent = pr
      ? `${pr.name} (${formatPrinterBed(pr, true)}): ${watts}W · Usura ${formatMoney(wear)}`
      : `Usura base: ${formatMoney(wear)} / stampa`;
    updateEditorBedFitBadge();

    // Cambiare stampante cambia consumo e usura: si ricalcolano tutti e due
    aMano.delete('f-wear-cost');
    if (recalculateEnergy) { aMano.delete('f-power-cost'); setEditorDirty(true); }
    seguiCosti();
  }

  // "Calcola": rimette i valori calcolati al posto di quelli scritti a mano. L'usura scritta a mano resta.
  function ricalcolaCosti(silent = false) {
    const ora = costiCalcolati();
    if (!ora.filamento && !ora.kwh) {
      if (!silent) showToast('Scrivi il peso o il tempo di stampa.', 'info');
      return;
    }
    if (ora.filamento) aMano.delete('f-cost');
    if (ora.kwh) aMano.delete('f-power-cost');
    seguiCosti();
    setEditorDirty(true);
    if (!silent) showToast(`Calcolato: ${[ora.filamento ? `filamento ${formatMoney(ora.filamento)}` : '', ora.kwh ? `corrente ${formatMoney(ora.corrente)}` : ''].filter(Boolean).join(', ')}.`, 'success');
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
        scriviPiatto(meta);
        filled.push(`Piatto da ${testoPiatto(meta)}`);
      }
      if (meta.printTimeMinutes && parseEditorPrintMinutes() === 0) {
        $('f-print-h').value = String(Math.floor(meta.printTimeMinutes / 60));
        $('f-print-m').value = String(meta.printTimeMinutes % 60);
        filled.push(formatPrintTime(meta.printTimeMinutes));
      }
      if (meta.material && !A.materialCombo.getValue()) {
        A.materialCombo.setValue(meta.material);
        await A.ensureBrandModelMaterialInTaxonomy('', '', meta.material);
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

      seguiCosti();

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
    schedaBreve(false);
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
      img.addEventListener('click', () => { if (ph.url) A.openLightbox(ph.url); });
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
    const brand = A.brandCombo.getValue();
    const model = A.modelCombo.getValue();
    const recommendedMaterial = A.materialCombo.getValue();

    if (!name || !brand) {
      showToast('Compila almeno Denominazione Articolo e Marca.', 'error');
      return;
    }

    state.savingEditor = true;
    try {
    await A.ensureBrandModelMaterialInTaxonomy(brand, model, recommendedMaterial);

    let id = $('f-id').value.trim();
    if (!state.editingPartId) {
      // Resta il codice mostrato nella scheda, se nel frattempo è rimasto libero
      const fresco = A.generateReadablePartId(brand, model);
      const prefisso = (x) => x.split('-').slice(0, -1).join('-');
      if (!id || prefisso(id) !== prefisso(fresco) || await PartDB.getPart(id)) id = fresco;
      while (await PartDB.getPart(id)) { state.codiciChiusi.add(id); id = A.generateReadablePartId(brand, model); }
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
      await A.queueDriveFileDeletions(state.deletedFileMeta);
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
        if (oldDriveFiles.length > 0) await A.queueDriveFileDeletions(oldDriveFiles);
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

    if (!$('f-anche-nuovo').classList.contains('hidden') && A.ancheMarca.getValue()) await aggiungiAnche();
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
        PVMovimenti.imposta(partRecord, 'ricambio', scritta, { w: 'Corretta nella scheda', o: A.firmaMovimento() });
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
      await A.riallineaCodiciSpostati(await PartDB.getAllParts(true));
    }
    const existIdx = state.parts.findIndex((p) => p.id === id);
    if (existIdx >= 0) state.parts[existIdx] = partRecord;
    else state.parts.unshift(partRecord);

    setEditorDirty(false);
    if (!openNextAfterSave) closeModal('editor-modal');
    await A.reloadData({ skipPartsQuery: true });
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
    if (!targetId || !A.puoEliminare()) return false;
    const partObj = await PartDB.getPart(targetId);
    const mediaTotal = partObj
      ? (partObj.photos || []).length + (partObj.attachments || []).length + (partObj.assets || []).length
      : 0;

    const aperti = getActiveQueueJobs().filter((j) => j.partId === targetId && j.status !== 'Completato');
    const avvisoOrdini = aperti.length === 0 ? ''
      : aperti.length === 1 ? `\n\nC'è un ordine ancora aperto con questo progetto${aperti[0].client ? ` (${aperti[0].client})` : ''}: resterà negli Ordini, ma senza scheda.`
      : `\n\nCi sono ${aperti.length} ordini ancora aperti con questo progetto: resteranno negli Ordini, ma senza scheda.`;
    const fine = await A.dovefinisce();
    const ok = await showConfirm({
      title: `Eliminare ${partObj && partObj.name ? partObj.name : targetId}?`,
      message: `${targetId}${mediaTotal > 0 ? ` e ${mediaTotal === 1 ? 'il suo file' : `i suoi ${mediaTotal} file`}` : ''} non si vedrà più in PartVault. ${fine.frase}${avvisoOrdini}`,
      okText: 'Elimina',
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
    A.updateSyncStatusUI();
    await A.reloadData();

    A.scheduleAutoSyncPush(7400);

    showToast(`${targetId} eliminato${fine.archivio ? ': resta in Progetti eliminati' : ''}.`, 'info', {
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
        await A.reloadData();
        showToast(`Scheda ${targetId} e relativi file ripristinati!`, 'success');
      }
    });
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

  function eventiSchedaStampa() {
    if ($('f-dimensions')) {
      $('f-dimensions').addEventListener('input', () => { updateEditorBedFitBadge(); aggiornaContoPiatto(); });
    }
    $('f-printer-id').addEventListener('change', (e) => applySelectedPrinterToEditor(e.target.value, true));
    $('btn-open-printer-settings').addEventListener('click', async () => {
      await requestCloseEditor();
      if ($('editor-modal').classList.contains('hidden')) {
        A.switchView('settings');
        A.switchSettingsTab('printers');
      }
    });

    // Revision Comparison & Archived Attachments Toggle
    $('rev-cmp-a').addEventListener('change', renderRevisionComparison);
    $('rev-cmp-b').addEventListener('change', renderRevisionComparison);
    $('f-show-archived-files').addEventListener('change', (e) => {
      state.showArchivedFiles = !!e.target.checked;
      renderEditorFileList('attachment', state.editorAttachments, $('editor-attach-list'));
    });
  }

  function eventiSchedaCodiceCosti() {
    const edModeBtn = $('btn-editor-mode-toggle');
    if (edModeBtn) {
      edModeBtn.addEventListener('click', () => applyEditorQuickMode(!state.editorQuickMode, true));
    }
    const edExpBtn = $('btn-editor-expand-adv');
    if (edExpBtn) {
      edExpBtn.addEventListener('click', () => applyEditorQuickMode(false, true));
    }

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
    ['f-weight', 'f-print-h', 'f-print-m', 'f-filament-rate', 'f-printer-watts'].forEach((id) => $(id).addEventListener('input', seguiCosti));
    ['f-hardware-cost', 'f-labor-cost', 'f-price'].forEach((id) => $(id).addEventListener('input', updateEditorEconomics));
    Object.keys(COSTI).forEach((id) => {
      $(id).addEventListener('input', () => {
        if ($(id).value === '' && !$(id).validity.badInput) aMano.delete(id); else aMano.add(id);
        updateEditorEconomics();
      });
      $(id).addEventListener('change', () => { if ($(id).value === '') seguiCosti(); }); // svuotato: torna quello calcolato. Per non contarlo si scrive 0
    });
    $('f-power-kwh').addEventListener('input', updatePowerCostFromKwh);
    $('f-energy-rate').addEventListener('input', () => {
      if (aMano.has('f-power-cost') && $('f-power-kwh').value !== '') updatePowerCostFromKwh(); else seguiCosti();
    });
    $('btn-reset-wear-default').addEventListener('click', () => {
      aMano.delete('f-wear-cost');
      seguiCosti();
      setEditorDirty(true);
      showToast(`Usura riportata a ${formatMoney(costiCalcolati().usura)}.`, 'info');
    });
  }

  function eventiSchedaCampi() {
    $('status-selector').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-val]');
      if (!btn) return;
      setEditorStatus(btn.dataset.val);
      setEditorDirty(true);
    });

    // Notes, Revisions & Stock tabs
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
        // Un numero che non va bene in un campo che ora non si vede: si apre dove sta, sennò il browser si ferma in silenzio
        if (!e.target.getClientRects().length) {
          schedaBreve(false);
          if (e.target.closest('[data-editor-adv]')) applyEditorQuickMode(false, false);
          if (e.target.closest('#filament-calc-box')) $('filament-calc-box').classList.remove('hidden');
        }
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
    A.ancheMarca = new CreatableCombobox({
      inputEl: $('f-anche-marca'), toggleEl: $('f-anche-marca-toggle'), menuEl: $('f-anche-marca-menu'),
      allowEmpty: false, addPrefix: 'Usa', nextCodeProvider: (q) => A.previewBrandCode(q),
      onSelect: (v) => { A.ancheModello.setValue(''); A.ancheModello.setOptions(A.getModelComboItems(v).map((x) => Object.assign(x, { removable: false }))); },
      onAdd: () => A.ancheModello.setOptions([]),
      onChange: (v) => A.ancheModello.setOptions(A.getModelComboItems(v).map((x) => Object.assign(x, { removable: false })))
    });
    A.ancheModello = new CreatableCombobox({
      inputEl: $('f-anche-modello'), toggleEl: $('f-anche-modello-toggle'), menuEl: $('f-anche-modello-menu'),
      allowEmpty: true, emptyLabel: 'Tutta la marca', addPrefix: 'Usa', nextCodeProvider: (q) => A.previewModelCode(A.ancheMarca.getValue(), q)
    });
    $('btn-mis-nuovo').addEventListener('click', () => window.PVPezzi.apri());
    $('btn-f-misure').addEventListener('click', () => (state.editingPartId ? cambiaMisure(state.editingPartId) : window.PVPezzi.apri({ tipo: state.editorMisure.t, valori: state.editorMisure.v })));
    $('btn-psm-misure').addEventListener('click', () => { const id = state.currentSummaryPartId; closeModal('part-summary-modal'); cambiaMisure(id); });
    $('btn-anche-nuovo').addEventListener('click', () => apriAnche(true));
    $('btn-anche-annulla').addEventListener('click', () => apriAnche(false));
    $('btn-anche-ok').addEventListener('click', aggiungiAnche);

    const campiPiatto = ['f-plate-pieces', 'f-plate-h', 'f-plate-m'];
    campiPiatto.forEach((id) => {
      $(id).addEventListener('input', seguiCosti);
      $(id).addEventListener('blur', () => { const p = leggiPiatto(); if (parseInt($('f-plate-m').value, 10) >= 60) scriviPiatto(p); });
    });
    $('btn-plate-stima').addEventListener('click', () => {
      $('f-plate-pieces').value = String(stimaPezziPiatto().n);
      setEditorDirty(true);
      seguiCosti();
      $('f-plate-h').focus();
    });

    $('btn-calc-cost').addEventListener('click', () => ricalcolaCosti(false));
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
      if ($('f-cost').value === '') showToast(`Questo prezzo non conta il filamento: scrivi il peso e premi di nuovo ${chip.textContent}.`, 'info');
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
  }

  function eventiSchedaFile() {
    const bindDropzone = (dropEl, inputEl, handler) => {
      dropEl.addEventListener('click', () => inputEl.click());
      inputEl.addEventListener('change', (e) => { handler(e.target.files); inputEl.value = ''; });
      dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('dragover'); });
      dropEl.addEventListener('dragleave', () => dropEl.classList.remove('dragover'));
      dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('dragover'); handler(e.dataTransfer.files); });
    };

    const autoPowerOnTimeBlur = () => {
      normalizePrintTimeInputs();
      seguiCosti();
    };
    $('f-print-m').addEventListener('blur', autoPowerOnTimeBlur);
    $('f-print-h').addEventListener('blur', autoPowerOnTimeBlur);

    bindDropzone($('photo-dropzone'), $('photo-input'), (files) => addPhotosToEditor(files));
    $('btn-editor-camera').addEventListener('click', () => {
      $('photo-camera-input').value = '';
      $('photo-camera-input').click();
    });
    $('btn-editor-galleria').addEventListener('click', () => $('photo-input').click());
    $('btn-ed-intera').addEventListener('click', () => schedaBreve(false));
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
  }

  // Per gli altri file
  Object.assign(A, {
    addGenericFilesToEditor, addPhotosToEditor, cambiaMisure, deletePartById, eventiSchedaCampi, eventiSchedaCodiceCosti, eventiSchedaFile,
    eventiSchedaStampa, initComboboxes, openEditor, recomputeEditorFilenames, renderEditorPhotos, requestCloseEditor, saveEditorForm,
    schedaDaMisure, switchMediaDockTab, tariffaFilamento, testoPiatto, updateEditorBedFitBadge, updateEditorEconomics
  });
})();
