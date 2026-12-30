/*
 * PartVault Studio — bobine: scaffale, dettaglio, pesata, SpoolmanDB, codici a barre.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, chiudiModulo, closeModal, debounce, filamentAvailabilityBadgeClass, filamentToken, findFilamentById, formatMoney,
    generateFilamentCode, getActiveFilaments, getFilamentSpoolMetrics, getPartMaterial, leggiCampi, mapFilamentToLabelItem, markPendingSync,
    markSelfStorageWrite, nextFilamentAvailability, normalizeFilamentAvailability, openLabelPrintModal, openModal, randomFileId, renderCatalog,
    renderFilamentAvailabilityAlert, renderQueueView, sanitizeExternalUrl, segnaModulo, setEditorDirty, showConfirm, showToast, unaVolta
  } = A;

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
    A.updateNavCounts();
    refreshFilamentPickerOptions();
    A.pvNotify();
    if (triggerSync) await markPendingSync();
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
    A.updateResetFiltersVisibility();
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
    A.contaGrammi(f, res.net, { w: 'Pesata' });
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
        A.contaGrammi(curF, prevRem, { w: 'Annullata la pesata' });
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
        if (grammi !== undefined && grammi !== attuale.remainingGrams) A.contaGrammi(f, grammi, { w: 'Corretta nella scheda' });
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

    await A.ensureBrandModelMaterialInTaxonomy('', '', type || model);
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
      A.switchView('filaments');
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
      A.switchView('filaments');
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
      await A.saveSettings();
    },
    openFilament: (filId) => {
      if (!filId) return;
      A.switchView('filaments');
      openFilamentModal(filId, false);
    },
    openWeigh: (filId) => {
      if (!filId) return;
      A.switchView('filaments');
      openWeighSpoolModal({ mode: 'direct', filId });
    },
    openNewPrefilled: (data = {}) => {
      A.switchView('filaments');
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
      A.pvNotify();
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
      A.contaGrammi(state.filaments[idx], fullG, { w: 'Bobina nuova' });
      state.filaments[idx].availability = 'Disponibile';
      await saveFilamentsToStorage(true);
      if (state.activeView === 'filaments') renderFilamentsView();
      A.pvNotify();
      return state.filaments[idx];
    }
  };

  function applySelectedFilamentToEditor(filId) {
    updateEditorFilamentBadge();
    const f = findFilamentById(filId);
    if (!f) return;

    const matPref = f.type || f.model;
    if (matPref && !A.materialCombo.getValue()) {
      A.materialCombo.setValue(matPref);
    }
    if (f.pricePerKg !== '' && f.pricePerKg !== null && !isNaN(Number(f.pricePerKg))) {
      $('f-filament-rate').value = String(f.pricePerKg);
      const w = parseFloat($('f-weight').value);
      if (!isNaN(w) && w > 0) {
        $('f-cost').value = ((w / 1000) * Number(f.pricePerKg)).toFixed(2);
      }
    }
    setEditorDirty(true);
    A.updateEditorEconomics();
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
      await A.ensureBrandModelMaterialInTaxonomy('', '', s.type);
    }
    await saveFilamentsToStorage(true);
    renderFilamentsView();
    showToast('3 filamenti di esempio aggiunti con codifica Modello-Tipo-Colore.', 'success');
  }

  function eventiCercaEPesa() {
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
  }

  function eventiScaffale() {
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
  }

  function eventiModuloBobina() {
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
  }

  // Per gli altri file
  Object.assign(A, {
    buildFilamentGroups, closeFilMenu, eventiCercaEPesa, eventiModuloBobina, eventiScaffale, fillFilamentGroupOptions, findFilamentByBarcode,
    getFilamentGroupMetrics, getFilamentGroupOf, getFilamentGroups, getFilteredFilaments, getUniqueFilamentColors, isLikelyBarcode, loadFilaments,
    normalizeColorKey, openFilamentDetail, openFilamentModal, openFilMenu, openWeighSpoolModal, refreshFilamentPickerOptions,
    renderFilamentColorFilterBar, renderFilamentsView, resolveBarcodeSmart, resolveConsumptionOrder, salvaBobina, saveFilamentsToStorage,
    syncFilamentDetailChrome
  });
})();
