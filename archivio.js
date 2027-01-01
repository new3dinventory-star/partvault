/*
 * PartVault Studio — archivio dei file e backup.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, aBlocchi, ATT, broadcastDataChanged, closeModal, createDefaultPrinters, createPanattaOnlyTaxonomy, displayProjectStatus, formatBytes,
    formatMoney, formatPrintTime, getActiveFilaments, getCoverPhotoRef, getPartMaterial, getPartTotalProductionCost, getPhotoUrl, hasStockTracking,
    is3DPreviewable, isF3DFile, markPendingSync, markSelfStorageWrite, open3DViewerForFileId, openF3DPreviewForFileId, openModal,
    printWarehouseQrLabels, randomFileId, saveFilamentsToStorage, saveKitTemplatesToStorage, savePrintQueueToStorage, showConfirm, showToast,
    statusBadgeClass, SyncMerge
  } = A;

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
    A.updateResetFiltersVisibility();
    const gal = $('assets-gallery');
    if (gal && state.filesMetaDirty && gal.children.length === 0) {
      gal.innerHTML = Array.from({ length: 6 }, () => '<div class="pv-skeleton-card"><div class="pv-skeleton pv-sk-line w-60"></div><div class="pv-skeleton pv-sk-line w-40"></div><div class="pv-skeleton pv-sk-box"></div></div>').join('');
    }
    await A.ensureFilesMetaLoaded(true);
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
      aBlocchi(galEl, filtered, (b) => {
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
        else { syncTag.className = 'micro-tag sync-local'; syncTag.textContent = `${b.totalFilesCount - b.syncedCount} da inviare`; }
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
        btnEdit.addEventListener('click', (e) => { e.stopPropagation(); A.openEditor(b.part.id); });

        const btnInspect = document.createElement('button');
        btnInspect.type = 'button';
        btnInspect.className = 'btn btn-xs btn-primary';
        btnInspect.textContent = 'File';
        btnInspect.addEventListener('click', (e) => { e.stopPropagation(); openBundleModal(b.part.id); });

        btns.append(btnEdit, btnInspect);
        foot.append(sizeSpan, btns);
        body.append(head, counters, foot);
        card.append(media, body);
        return card;
      });
    } else {
      galEl.classList.add('hidden');
      listWrap.classList.remove('hidden');
      aBlocchi(tbody, filtered, (b) => {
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
        bEd.addEventListener('click', (e) => { e.stopPropagation(); A.openEditor(b.part.id); });

        const bExp = document.createElement('button');
        bExp.type = 'button';
        bExp.className = 'btn btn-xs btn-primary';
        bExp.textContent = 'File';
        bExp.addEventListener('click', (e) => { e.stopPropagation(); openBundleModal(b.part.id); });

        rowBtns.append(bEd, bExp);
        tdAct.appendChild(rowBtns);

        tr.append(tdPrev, tdCode, tdName, tdBrand, tdCont, tdSize, tdSync, tdAct);
        return tr;
      }, 60);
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
          img.addEventListener('click', () => A.openLightbox(url));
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
      bDel.className = 'btn btn-xs btn-danger tasto-x';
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
    await A.queueDriveFileDeletions([{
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
    await A.reloadData();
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

    aBlocchi(tbody, list, (p) => {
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
      btn.addEventListener('click', () => A.openEditor(p.id));
      tdAct.appendChild(btn);
      tr.appendChild(tdAct);
      return tr;
    }, 60);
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
    await A.ensureFilesMetaLoaded(true);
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
    await A.reloadData();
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
      vetrinaChi: st.vetrinaChi || '',
      vetrinaCitta: st.vetrinaCitta || '',
      vetrinaTelefono: st.vetrinaTelefono || '',
      vetrinaEmail: st.vetrinaEmail || '',
      vetrinaTitolare: st.vetrinaTitolare || '',
      vetrinaPrivacy: st.vetrinaPrivacy || '',
      richiesteMesi: st.richiesteMesi || '',
      avvisiEmail: st.avvisiEmail || '',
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
      version: '11.6.1',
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
    const ripristinato = { w: 'Ripristino dal backup', o: A.firmaMovimento() }; // conta più dei movimenti fatti dopo il backup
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
    const cosa = [...quante(schede.length, 'progetto', 'progetti'), ...quante(bobine.length, 'bobina', 'bobine'), ...quante(ordini.length, 'ordine', 'ordini'), ...quante(modelli.length, 'modello di Kit', 'modelli di Kit')];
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
        A.contaGrammi(r, f.remainingGrams, { w: 'Ripristino dal backup' });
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
    await A.reloadData();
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
          DriveSync.toccaComuni(state.settings, Object.keys(data.studioPrefs).filter((k) => k in DriveSync.extractTeamStudioSettings(state.settings)));
          if (state.settings.customLogo) state.settings.customLogoUpdatedAt = state.settings.studioSettingsUpdatedAt;
        }
        state.settings.hasPendingSync = true;
        await A.saveSettings();
        A.applyThemeAndBrand();
      } else {
        if (data.studioPrefs && typeof data.studioPrefs === 'object') {
          if (!state.settings.customLogo && data.studioPrefs.customLogo) {
            state.settings.customLogo = data.studioPrefs.customLogo;
            state.settings.customLogoUpdatedAt = data.studioPrefs.customLogoUpdatedAt || new Date().toISOString();
            await A.saveSettings();
            A.applyThemeAndBrand();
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
      await A.reloadData();
      if (importRelabels.length > 0) setTimeout(() => { A.showRelabelNotices().catch((err) => window.PVRegistro.scrivi('Etichette', err)); }, 350);
      showToast(mode === 'replace'
        ? `Archivio ripristinato: ${imported} ${imported === 1 ? 'scheda' : 'schede'}.${persi ? ` ${persi === 1 ? 'Un file eliminato dopo la copia non era' : `${persi} file eliminati dopo la copia non erano`} più recuperabili.` : ''}`
        : `Importazione completata (${imported} schede).`, 'success');
    } catch (err) {
      showToast('Errore importazione: ' + err.message, 'error');
    }
  }

  function eventiArchivio() {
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
      if (pid) A.openEditor(pid);
    });
    $('bm-btn-print-qr').addEventListener('click', () => {
      const p = state.parts.find((x) => x.id === state.currentBundlePartId);
      if (p) printWarehouseQrLabels([p]);
    });
    $('bm-btn-download-all').addEventListener('click', downloadAllBundleFiles);
  }

  function eventiBackup() {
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
      await A.saveTaxonomy(true);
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
      await A.reloadData();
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
      await A.saveSettings();
      state.filesMetaDirty = true;
      await A.reloadData();
      broadcastDataChanged('clear');
      showToast('Archivio locale completamente svuotato.', 'info');
    });
  }

  // Per gli altri file
  Object.assign(A, {
    downloadAssetFile, eventiArchivio, eventiBackup, importBackupFile, manifestoBackup, openBundleModal, renderAssetsView
  });
})();
