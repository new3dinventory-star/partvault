/*
 * PartVault Studio — catalogo dei ricambi, pannello rapido, scheda di sola lettura e foglio per il cliente.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, ATT, CATALOG_PAGE_SIZE, closeModal, displayProjectStatus, escapeHtml, findFilamentById, findPrinterById, formatMoney,
    getActiveFilaments, getCoverPhotoRef, getFirst3DFileRef, getPartF3DRef, getPartMaterial, getPartTotalProductionCost, getPhotoUrl,
    hasStockTracking, isPartLowStock, observeLazyPhoto, open3DViewerForFileId, openF3DPreviewForFileId, openModal, prefetchPhotoUrlsBatch,
    printWarehouseQrLabels, resetCatalogObservers, sanitizeExternalUrl, scriviAttrezzo, showToast, statusBadgeClass, tempoPezzo, toggleQuoteSelect,
    updateQuoteDockUI
  } = A;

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
    A.updateResetFiltersVisibility();
    A.renderActiveFilterChips();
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
              if (A.catalogPhotoObserver) A.catalogPhotoObserver.unobserve(im);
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
        if (A.catalogSentinelObserver) { A.catalogSentinelObserver.disconnect(); A.catalogSentinelObserver = null; }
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
        if (A.catalogSentinelObserver) A.catalogSentinelObserver.disconnect();
        A.catalogSentinelObserver = new IntersectionObserver((entries) => {
          if (entries.some((e) => e.isIntersecting)) loadNextChunk();
        }, { rootMargin: '320px 0px' });
        A.catalogSentinelObserver.observe(moreWrap);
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
        ${A.testoPiatto(part) ? `<div class="cat-dp-spec-row"><span>Piatto pieno</span><strong>${escapeHtml(A.testoPiatto(part))}</strong></div>` : ''}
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
          try { await navigator.clipboard.writeText(part.id); showToast(`Codice ${part.id} copiato!`, 'success'); } catch { showToast('Il browser non permette di copiare.', 'error'); }
        } else if (act === 'stock-inc') await A.adjustPartStock(part.id, 1);
        else if (act === 'stock-dec') await A.adjustPartStock(part.id, -1);
        else if (act === 'movimenti') window.PVMagazzino.apriMovimenti('ricambio', part.id);
        else if (act === 'edit') A.openEditor(part.id);
        else if (act === 'add-queue') A.openQueueModal(null, part.id);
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
    const g = A.getFilamentGroupOf(filId);
    if (!g) { showToast('Filamento non trovato in magazzino.', 'info'); return; }
    A.switchView('filaments');
    A.openFilamentDetail(g.key);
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
    setSpecRow('psm-row-plate', 'psm-spec-plate', A.testoPiatto(part));
    setSpecRow('psm-row-fallite', 'psm-spec-fallite', A.testoFallite(part.id));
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
      mainImg.onclick = () => A.openLightbox(mainImg.src);

      if (photoUrls.length > 1) {
        photoUrls.forEach((item, idx) => {
          const img = document.createElement('img');
          img.src = item.url;
          img.alt = item.name;
          img.className = 'client-thumb' + (idx === 0 ? ' active' : '');
          img.addEventListener('click', () => {
            mainImg.src = item.url;
            mainImg.onclick = () => A.openLightbox(item.url);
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
      mainImg.onclick = () => A.openLightbox(mainImg.src);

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
    A.appendPrintBrandBlock(header, company);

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

  function eventiCatalogo() {
    // QR & Barcode Scanner / Instant Open on Enter in Search Bar (Parts + Filaments + USB/BT Scanners)
    $('search-input').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const q = $('search-input').value.trim();
      if (!q) return;
      const byBarcode = A.findFilamentByBarcode(q);
      if (byBarcode) {
        e.preventDefault();
        A.switchView('filaments');
        A.openFilamentModal(byBarcode.id, false);
        showToast(`Bobina riconosciuta: ${byBarcode.code} (${byBarcode.model} ${byBarcode.type}).`, 'success');
        return;
      }
      if (state.activeView === 'filaments') {
        const exactFil = getActiveFilaments().find((f) => (f.code || '').toLowerCase() === q.toLowerCase());
        if (exactFil) { e.preventDefault(); A.openFilamentModal(exactFil.id, false); return; }
        const listF = A.getFilteredFilaments();
        if (listF.length === 1) { e.preventDefault(); A.openFilamentModal(listF[0].id, false); return; }
      }
      if (!state.clientMode && A.isLikelyBarcode(q)) {
        e.preventDefault();
        A.resolveBarcodeSmart(q, { openModalIfNew: true });
        return;
      }
      const exact = state.parts.find((p) => p.id.toLowerCase() === q.toLowerCase());
      if (exact) {
        e.preventDefault();
        if (state.clientMode) openClientModal(exact.id);
        else A.openEditor(exact.id);
        return;
      }
      if (state.activeView === 'catalog') {
        const filtered = getFilteredParts();
        if (filtered.length === 1) {
          e.preventDefault();
          if (state.clientMode) openClientModal(filtered[0].id);
          else A.openEditor(filtered[0].id);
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
      A.refreshCatalogModelFilter();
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
        else if (act === 'edit') A.openEditor(pid);
        else if (act === 'open-filament') A.openFilamentModal(actionEl.dataset.filId, false);
        else if (act === 'add-queue') A.openQueueModal(null, pid);
        else if (act === 'duplicate') A.openEditor(null, pid);
        else if (act === 'toggle-quote') toggleQuoteSelect(pid);
        else if (act === 'stock-inc') await A.adjustPartStock(pid, 1);
        else if (act === 'stock-dec') await A.adjustPartStock(pid, -1);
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
  }

  function eventiDettaglioRicambio() {
    // Audit Fix 6: Consistent backdrop click close on remaining modals
    $('btn-psm-edit').addEventListener('click', () => {
      const pid = state.currentSummaryPartId;
      closeModal('part-summary-modal');
      if (pid) A.openEditor(pid);
    });
    $('btn-psm-delete').addEventListener('click', async () => {
      const pid = state.currentSummaryPartId;
      if (pid) await A.deletePartById(pid, { fromEditor: false });
    });
    $('btn-psm-duplicate').addEventListener('click', () => {
      const pid = state.currentSummaryPartId;
      closeModal('part-summary-modal');
      if (pid) A.openEditor(null, pid);
    });
    $('btn-psm-queue').addEventListener('click', () => {
      const pid = state.currentSummaryPartId;
      closeModal('part-summary-modal');
      if (pid) A.openQueueModal(null, pid);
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
      await A.adjustPartStock(pid, 1);
      const p = state.parts.find((x) => x.id === pid);
      if (p) $('psm-stock-val').textContent = String(p.stock || 0);
    });
    $('btn-psm-stock-dec').addEventListener('click', async () => {
      const pid = state.currentSummaryPartId;
      if (!pid) return;
      await A.adjustPartStock(pid, -1);
      const p = state.parts.find((x) => x.id === pid);
      if (p) $('psm-stock-val').textContent = String(p.stock || 0);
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
  }

  function eventiVetrina() {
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
  }

  // Per gli altri file
  Object.assign(A, {
    closeCatalogDetailPanel, eventiCatalogo, eventiDettaglioRicambio, eventiVetrina, getFilteredParts, openClientModal, openPartSummaryModal,
    printClientPdf, renderCatalog, renderCatalogDetailPanel, renderStats
  });
})();
