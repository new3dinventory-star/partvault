/*
 * PartVault Studio — finestra 3D: vista, piatto, stima del peso, istantanee e copertine.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, buildStandardFilename, closeModal, findFilamentById, findPrinterById, formatMoney, getDefaultPrinter, getPartMaterial,
    markPendingSync, normalizePrinterBed, openModal, PRINTER_BED_PRESETS, randomFileId, setEditorDirty, showToast
  } = A;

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
        A.recomputeEditorFilenames();
        A.renderEditorPhotos();
        A.switchMediaDockTab('photo');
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
      await A.reloadData();
      if (!$('bundle-modal').classList.contains('hidden') && state.currentBundlePartId === part.id) {
        await A.openBundleModal(part.id, 'photo');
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

  function eventiStudio3D() {
    if ($('v3d-printer-plate')) {
      $('v3d-printer-plate').addEventListener('change', (e) => applyViewer3DBuildPlate(e.target.value));
    }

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
        A.updateEditorBedFitBadge();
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
  }

  // Per gli altri file
  Object.assign(A, {
    close3DViewer, eventiStudio3D, open3DViewerForBlob, open3DViewerForFileId
  });
})();
