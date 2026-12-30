/*
 * PartVault Studio — ordini, coda di stampa, piatti, stampe fallite, storico e Kit.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, aBlocchi, checkPartFitsPrinter, chiudiModulo, closeModal, computeQuoteTotals, escapeHtml, findFilamentById, findPrinterById, formatMoney,
    formatPrinterBed, formatPrintTime, getActiveFilaments, getActivePrinters, getActiveQueueJobs, getCoverPhotoRef, getDefaultPrinter,
    getFilamentSpoolMetrics, getPartMaterial, getPhotoUrl, getPrinterMaintenanceInfo, leggiCampi, normalizeFilamentAvailability, openModal,
    openPartSummaryModal, parseDimensionsString, playWorkshopBeep, PZ, randomFileId, refreshPrinterPickerOptions, renderBedFitBadge,
    renderFilamentAvailabilityAlert, saveKitTemplatesToStorage, savePrintersToStorage, savePrintQueueToStorage, segnaModulo, showConfirm,
    showToast, unaVolta
  } = A;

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
      addItem('Modifica progetto', () => A.openEditor(part.id));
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

  // La scheda di un ordine. previste: quando finisce, per ordine (da dashboard.js)
  function schedaOrdine(job, previste, { hideStatusBadge = false } = {}) {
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
      const spM = A.getFilamentGroupMetrics(fil);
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
  }

  // La scheda di un Kit: tutti i suoi pezzi insieme
  function schedaKit(bEntry) {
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
  }

  // Numeri in alto e riga di riepilogo
  function aggiornaNumeriOrdini(allJobs) {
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
  }

  // Le tre viste: per cliente, tabella, bacheca a colonne
  function disegnaPerCliente(listEl, filtered, buildQueueCard) {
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
  }

  function disegnaTabella(listEl, filtered) {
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
        const spM = A.getFilamentGroupMetrics(fil);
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
  }

  function disegnaBacheca(listEl, filtered, buildQueueCard) {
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
        aBlocchi(colBody, colBundles.concat(colStandalone), (x) => (x.bundleId && x.jobs ? schedaKit(x) : buildQueueCard(x, { hideStatusBadge: true })), 40);
      }

      colEl.append(colHead, colBody);
      boardFrag.appendChild(colEl);
    }

    listEl.replaceChildren(boardFrag);
  }

  function renderQueueView() {
    A.updateResetFiltersVisibility();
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

    aggiornaNumeriOrdini(allJobs);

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
    const buildQueueCard = (job, opz) => schedaOrdine(job, previste, opz);

    const viewMode = state.queueViewMode || 'board';
    listEl.classList.remove('queue-mode-board-3', 'queue-mode-board-4', 'queue-mode-single', 'queue-mode-clients', 'queue-mode-table');

    // === MODE 1: PER CLIENTE / ORDINI RAGGRUPPATI ===
    if (viewMode === 'clients') {
      disegnaPerCliente(listEl, filtered, buildQueueCard);
      if (arrange) arrange();
      return;
    }

    // === MODE 2: TABELLA COMPATTA ===
    if (viewMode === 'table') {
      disegnaTabella(listEl, filtered);
      if (arrange) arrange();
      return;
    }

    // === MODE 3: BACHECA KANBAN (DEFAULT) ===
    const isKanban = state.queueStatusFilter === 'active' || state.queueStatusFilter === 'all';
    if (isKanban) {
      disegnaBacheca(listEl, filtered, buildQueueCard);
    } else {
      listEl.classList.add('queue-mode-single');
      aBlocchi(listEl, filtered, (job) => buildQueueCard(job, { hideStatusBadge: false }), 40);
    }
    if (arrange) arrange();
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
        const gm = A.getFilamentGroupMetrics(fil);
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
    const r = A.muoviStock(part, delta, dati);
    await PartDB.savePart(part);
    return (Number(r.dopo) || 0) - (Number(r.prima) || 0);
  }
  // Ogni chiusura di un ordine ha un numero: la stessa chiusura fatta su due dispositivi è una riga sola
  const movOrdine = (job, storno) => ({ i: `o:${job.id}:${job.giro || 1}${storno ? ':x' : ''}`, w: (storno ? 'Annullato: ' : '') + A.nomeOrdine(job) });

  // Toglie grammi a un filamento: prima dalla bobina "in uso", poi dalle successive.
  function scalaBobine(filId, grammi, dati) {
    const righe = [];
    const note = [];
    const order = filId && grammi > 0 ? A.resolveConsumptionOrder(filId) : [];
    let left = grammi;
    for (let i = 0; i < order.length && left > 0; i++) {
      const fil = order[i];
      const sp = getFilamentSpoolMetrics(fil);
      const take = i === order.length - 1 ? left : Math.min(left, sp.remaining);
      if (take <= 0) continue;
      const wasInUse = !!fil.inUse;
      const nextRem = A.muoviGrammi(fil, -Math.min(take, sp.remaining), dati).dopo;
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
      A.muoviGrammi(fil, Number(d.g) || 0, dati);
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
      w: dati.w, n: String(dati.n || '').trim(), o: A.firmaMovimento(), z: d.pezzi, prn: pr ? pr.id : ''
    };
    const movim = (storno) => ({ i: `f:${s.i}${storno ? ':x' : ''}`, w: `${storno ? 'Annullata: s' : 'S'}tampa fallita, ${A.nomeOrdine(job)}` });
    const tolto = scalaBobine(d.filId, grammi, movim());
    if (tolto.righe.length) { s.fil = tolto.righe; await A.saveFilamentsToStorage(false); }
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
    A.updateNavCounts();
    playWorkshopBeep('warn');
    showToast(`Stampa fallita segnata: ${grammi > 0 && tolto.righe.length ? `${formatGramsShort(grammi)} tolti dalla bobina, ` : ''}ordine ${nuovo === 'In stampa' ? 'di nuovo in stampa' : 'in coda'}.`, 'info', {
      label: 'Annulla',
      onClick: async () => {
        const j = state.printQueue.find((x) => x.id === jobId);
        const voce = j && (j.scarti || []).find((x) => x.i === s.i);
        if (!voce || voce.x) return;
        voce.x = 1; // resta scritta come annullata, così la sync non la riporta da un altro dispositivo
        if (voce.fil) { ridaiBobine(voce.fil, movim(true)); await A.saveFilamentsToStorage(false); }
        const p = findPrinterById(voce.prn);
        if (p && voce.m > 0) {
          p.totalPrintMinutes = Math.max(0, (Number(p.totalPrintMinutes) || 0) - voce.m);
          p.updatedAt = new Date().toISOString();
          await savePrintersToStorage(false);
        }
        Object.assign(j, prima, { updatedAt: new Date().toISOString() });
        await savePrintQueueToStorage(true);
        renderQueueView();
        A.updateNavCounts();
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
    if (mosso) await A.reloadData();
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
        await A.reloadData();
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
    A.updateNavCounts();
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
        A.muoviStock(part, stockDelta, movOrdine(job));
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
        await A.saveFilamentsToStorage(false);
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
    await A.reloadData();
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
            A.muoviStock(freshPart, -stockDelta, movOrdine(job, true));
            await PartDB.savePart(freshPart);
          }
        }
        if (!prevHadFil && job.filamentDeductedGrams && targetFilId) {
          const deds = Array.isArray(job.filamentDeductions) && job.filamentDeductions.length
            ? job.filamentDeductions
            : [{ id: targetFilId, g: job.filamentDeductedGrams, wasInUse: false }];
          ridaiBobine(deds, movOrdine(job, true));
          await A.saveFilamentsToStorage(false);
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
        await A.reloadData();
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
        const spM = A.getFilamentGroupMetrics(fil);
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
    const colors = A.getUniqueFilamentColors();
    if (state.queueFilColorFilter && !colors.some((c) => c.key === state.queueFilColorFilter)) {
      state.queueFilColorFilter = '';
    }

    const filtered = state.queueFilColorFilter
      ? allActive.filter((f) => A.normalizeColorKey(f.colorName) === state.queueFilColorFilter)
      : allActive;

    const activeColorObj = colors.find((c) => c.key === state.queueFilColorFilter);
    const nGroups = A.buildFilamentGroups(filtered).length;
    const placeholder = activeColorObj
      ? `— Solo colore ${activeColorObj.label} (${nGroups} ${nGroups === 1 ? 'filamento' : 'filamenti'}) —`
      : '— Nessun filamento specificato —';

    fSel.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder;
    fSel.appendChild(ph);

    const groups = A.fillFilamentGroupOptions(fSel, filtered, prev);
    if (groups.some((g) => g.rows.some((r) => r.f.id === prev))) {
      fSel.value = prev;
    } else if (autoSelectSingle && state.queueFilColorFilter && groups.length === 1) {
      fSel.value = groups[0].rep.id;
    } else {
      fSel.value = '';
    }

    A.renderFilamentColorFilterBar($('jq-fil-color-bar'), state.queueFilColorFilter, (colorKey) => {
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
    if (state.activeView !== 'queue') A.switchView('queue');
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
    A.updateNavCounts();
    renderQueueView();
    const chi = vecchi[0].client ? ` per ${vecchi[0].client}` : '';
    const euro = computeJobsTotalValueEuro(nuovi);
    showToast(`Di nuovo in coda${chi}${euro > 0 ? `, ${formatMoney(euro)} come l'altra volta` : ''}.`, 'success', {
      label: nuovi.length === 1 ? 'Modifica' : 'Vedi',
      onClick: () => { impostaFiltroOrdini('active'); A.switchView('queue'); renderQueueView(); if (nuovi.length === 1) openQueueModal(nuovi[0].id); }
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
    A.updateNavCounts();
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
            A.muoviStock(part, job.stockDelta, movOrdine(job));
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
    await A.reloadData();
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
      A.switchView('queue');
      showToast(`${count} ${count === 1 ? 'articolo inviato' : 'articoli inviati'} nella Coda di Stampa!`, 'success');
    }
  }

  function eventiOrdini() {
    // Print Job Queue View & Modal Controls
    $('btn-new-job').addEventListener('click', () => openQueueModal(null, null));
    $('btn-queue-empty-new').addEventListener('click', () => openQueueModal(null, null));
    $('btn-queue-empty-reset').addEventListener('click', A.resetActiveFilters);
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
    if ($('jq-printer-id')) {
      $('jq-printer-id').addEventListener('change', updateQueueModalEstimate);
    }
  }

  function eventiKit() {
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
  }

  // Per gli altri file
  Object.assign(A, {
    apriFallita, completeJobOrder, computeJobsTotalValueEuro, datiFallita, eventiKit, eventiOrdini, mostraStorico, openQueueModal, pianoOrdine,
    piattoFinito, registraFallita, renderQueueView, riordina, riportaOrdini, salvaOrdine, sendQuoteDraftToPrintQueue, testoFallite, togliDaStorico,
    updateJobStatus
  });
})();
