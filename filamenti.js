/*
 * PartVault Studio — bobine: scaffale, dettaglio, pesata, SpoolmanDB, codici a barre.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, chiudiModulo, closeModal, debounce, filamentAvailabilityBadgeClass, findFilamentById, formatMoney,
    generateFilamentCode, getActiveFilaments, getFilamentSpoolMetrics, getPartMaterial, leggiCampi, mapFilamentToLabelItem, markPendingSync,
    markSelfStorageWrite, nomeFilamento, normalizeFilamentAvailability, openLabelPrintModal, openModal, randomFileId, renderCatalog,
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
      groups.push({
        key, rows, rep,
        nome: nomeFilamento(rep),
        code: rep.code || '',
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
    if (!g) return Object.assign({ code: fil ? fil.code : '', nome: fil ? nomeFilamento(fil) : '', count: 1 }, getFilamentSpoolMetrics(fil));
    return { initial: g.initial, remaining: g.remaining, threshold: g.threshold, tare: null, pct: g.pct, level: g.level, code: g.code, nome: g.nome, count: g.active || g.count };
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
    if (A.vistaBobine()) renderFilamentsView();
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
    const r = window.PVSigle.separaDoppioni(list);
    state.filaments = r.bobine;
    if (r.cambiate.length) await Platform.setStorage('filaments_v1', state.filaments);
  }

  async function saveFilamentsToStorage(triggerSync = true) {
    markSelfStorageWrite();
    state.filaments = window.PVSigle.separaDoppioni(state.filaments).bobine;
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
    const groups = buildFilamentGroups(spools).sort((a, b) => a.type.localeCompare(b.type, 'it') || a.nome.localeCompare(b.nome, 'it'));
    for (const g of groups) {
      const opt = document.createElement('option');
      const hasPrev = prevId && g.rows.some((r) => r.f.id === prevId);
      opt.value = hasPrev ? prevId : g.rep.id;
      const tPart = g.type ? ` · ${g.type}` : '';
      const nPart = g.active > 1 ? ` · ${g.active} bobine` : '';
      const stPart = g.level === 'err' ? ' [FINITO]' : g.level === 'warn' ? ' [SOTTO SCORTA]' : (g.ordered ? ' [IN ORDINE]' : '');
      opt.textContent = `${g.model}${tPart} — ${g.colorName} (${Math.round(g.remaining)} g${nPart})${stPart}`;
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
    mSel.innerHTML = '<option value="">Tutte le marche</option>';
    for (const m of models) {
      const o = document.createElement('option');
      o.value = m; o.textContent = m;
      mSel.appendChild(o);
    }
    mSel.value = models.includes(prevM) ? prevM : '';
    state.filModelFilter = mSel.value;

    const lSel = $('fil-location-filter');
    const prevL = state.filLocationFilter;
    lSel.innerHTML = '<option value="">Ovunque</option>';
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
      if (state.filFamiglia && famiglia(f.type) !== state.filFamiglia) return false;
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
            { text: f.codicePrima, weight: 3 },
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

    if (scoreMap) list.sort((a, b) => (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0));
    return list;
  }

  function renderFilamentFilterChips() {
    const bar = $('fil-active-filters-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const chips = [];
    if (state.filTypeFilter) {
      chips.push({
        label: state.filTypeFilter,
        clear: () => { state.filTypeFilter = ''; $('fil-type-filter').value = ''; renderFilamentsView(); }
      });
    }
    if (state.filModelFilter) {
      chips.push({
        label: state.filModelFilter,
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

  // PLA Basic, PLA Matte e PLA+ sono tutti PLA: per filtrare basta la famiglia
  function famiglia(tipo) {
    const t = String(tipo || '').toUpperCase();
    if (/NYLON|PAHT|^PA\d*\b|^PA-/.test(t)) return 'PA';
    const m = /PETG|PCTG|PET|PLA|ABS|ASA|TPU|TPE|PVA|PVB|BVOH|HIPS|PPS|PP|PEEK|PC/.exec(t);
    return m ? (m[0] === 'TPE' ? 'TPU' : m[0]) : 'Altro';
  }

  const quanteBobine = (g) => [
    g.active ? `${g.active} ${g.active === 1 ? 'bobina' : 'bobine'}` : 'nessuna bobina',
    g.sealed && g.active > 1 ? `${g.sealed} ${g.sealed === 1 ? 'sigillata' : 'sigillate'}` : '',
    g.empty ? `${g.empty} ${g.empty === 1 ? 'finita' : 'finite'}` : ''
  ].filter(Boolean).join(', ');
  const problema = (g) => (g.level === 'err' ? fgEl('span', 'segno is-err', 'Finito') : g.level === 'warn' ? fgEl('span', 'segno is-warn', 'Sotto scorta') : g.ordered ? fgEl('span', 'segno is-info', 'In arrivo') : null);
  function livello(pct, tono) {
    const s = fgEl('span', 'livello' + (tono ? ` is-${tono}` : ''));
    s.style.setProperty('--liv', `${Math.max(0, Math.min(100, pct))}%`);
    return s;
  }
  // La bobina di quel colore: sempre piena, quanto ne resta lo dice la barra
  function disco(g) {
    const s = fgEl('span', 'fs-disco pv-bobina');
    s.style.setProperty('--c', g.colorHex || '#6b7280');
    s.style.setProperty('--q', '100');
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  function buildFilamentShelfCard(g) {
    const selected = state.filSelectedGroup === g.key;
    const card = fgEl('button', 'fs-card' + (selected ? ' is-selected' : ''));
    card.type = 'button';
    card.dataset.groupKey = g.key;
    card.setAttribute('aria-pressed', selected ? 'true' : 'false');
    const nome = fgEl('span', 'fs-nome');
    nome.append(fgEl('strong', '', g.colorName || 'Colore non indicato'), fgEl('span', '', [g.type, g.model].filter(Boolean).join(', ')));
    const su = fgEl('span', 'fs-su');
    su.append(disco(g), nome);
    const giu = fgEl('span', 'fs-giu');
    const seg = problema(g);
    giu.append(fgEl('b', 'fs-kg', formatFilamentGrams(g.remaining)), seg || fgEl('span', 'fs-quante', quanteBobine(g)));
    card.append(su, giu, livello(g.pct, g.level === 'ok' ? '' : g.level));
    card.addEventListener('click', () => {
      if (state.filSelectedGroup === g.key) closeFilamentDetail();
      else openFilamentDetail(g.key);
    });
    return card;
  }

  // ---------- Tabella: una riga per filamento, che si apre sulle sue bobine ----------
  const COLONNE = [
    ['materiale', 'Materiale'], ['colore', 'Colore'], ['quantita', 'Quantità'], ['bobine', 'Bobine'], ['posizione', 'Dove'], ['prezzo', '€/kg'], ['', '']
  ];
  const ORDINI = {
    materiale: (a, b) => famiglia(a.type).localeCompare(famiglia(b.type)) || a.type.localeCompare(b.type, 'it') || a.model.localeCompare(b.model, 'it') || a.colorName.localeCompare(b.colorName, 'it'),
    colore: (a, b) => a.colorName.localeCompare(b.colorName, 'it') || a.type.localeCompare(b.type, 'it'),
    quantita: (a, b) => a.remaining - b.remaining,
    bobine: (a, b) => a.active - b.active,
    posizione: (a, b) => (a.locations[0] || 'zzz').localeCompare(b.locations[0] || 'zzz', 'it', { numeric: true }),
    prezzo: (a, b) => (a.pricePerKg ?? 1e9) - (b.pricePerKg ?? 1e9),
    recenti: (a, b) => ultima(b) - ultima(a),
    affidabilita: (a, b) => voto(b) - voto(a)
  };
  const ultima = (g) => Math.max(...g.rows.map((r) => Date.parse(r.f.updatedAt || 0) || 0));
  const voto = (g) => (g.grade ? GRADE_META[g.grade].score : 0);
  function ordinaFilamenti(gruppi) {
    const f = ORDINI[state.filSortBy] || ORDINI.materiale;
    const l = gruppi.slice().sort((a, b) => f(a, b) || ORDINI.materiale(a, b));
    return state.filSortGiu ? l.reverse() : l;
  }

  function rigaFilamento(g) {
    const aperta = state.filAperte.has(g.key);
    const tr = fgEl('tr', 'ft-riga' + (aperta ? ' is-aperta' : ''));
    tr.dataset.groupKey = g.key;
    const td = (cls, ...x) => { const c = fgEl('td', cls); c.append(...x.filter((y) => y !== null && y !== undefined && y !== '')); return c; };
    const apri = fgEl('button', 'ft-apri');
    apri.type = 'button';
    apri.setAttribute('aria-expanded', aperta ? 'true' : 'false');
    const nome = fgEl('span');
    nome.append(fgEl('strong', '', g.type || 'Filamento'), fgEl('small', '', g.model));
    apri.append(fgEl('i', 'ft-freccia'), nome);
    const colore = fgEl('span', 'ft-colore');
    const c = fgEl('i');
    c.style.background = g.colorHex || '#6b7280';
    colore.append(c, g.colorName || '—');
    const q = fgEl('span', 'ft-quanto');
    q.append(fgEl('b', '', formatFilamentGrams(g.remaining)), livello(g.pct, g.level === 'ok' ? '' : g.level));
    const az = fgEl('span', 'ft-azioni');
    if (g.level !== 'ok' && g.purchaseUrl) {
      const a = fgEl('a', 'btn btn-sm', 'Riordina');
      a.href = g.purchaseUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      az.append(a);
    } else az.append(A.tasto('+ Bobina', 'btn btn-sm al-passaggio', () => openNewSpoolForGroup(g.key)));
    az.append(A.tasto('⋯', 'btn btn-sm btn-ghost tasto-altro', (b) => openFilMenu(b, [
      { label: 'Aggiungi una bobina', run: () => openNewSpoolForGroup(g.key) },
      { label: 'Etichette QR', hint: 'Delle sue bobine', run: () => printFilamentQrLabels(g.rows.map((r) => r.f)) },
      { label: `Affidabilità: ${g.grade || 'non valutata'}`, hint: 'Da A a F, tocca per cambiare', run: () => cycleFilamentGroupGrade(g.key) },
      g.purchaseUrl ? { label: 'Pagina d\'acquisto', run: () => window.open(g.purchaseUrl, '_blank', 'noopener,noreferrer') } : null
    ]), `Altre azioni per ${g.nome}`));
    tr.append(td('', apri), td('', colore), td('ft-num', q), td('ft-bobine', quanteBobine(g)), td('ft-dove', g.locations.join(', ') || '—'), td('ft-num', g.pricePerKg !== null ? formatMoney(g.pricePerKg) : '—'), td('ft-fine', problema(g), az));
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a, .ft-azioni')) return;
      if (state.filAperte.has(g.key)) state.filAperte.delete(g.key); else state.filAperte.add(g.key);
      renderFilamentsView();
    });
    return tr;
  }
  function rigaBobine(g) {
    const tr = fgEl('tr', 'ft-dentro');
    const td = fgEl('td');
    td.colSpan = COLONNE.length;
    const box = fgEl('div', 'fd-spools');
    box.append(...g.rows.map((r) => buildDetailSpoolRow(g, r)));
    td.append(box);
    tr.append(td);
    return tr;
  }
  function disegnaTestata() {
    const tr = fgEl('tr');
    for (const [id, nome] of COLONNE) {
      const th = fgEl('th');
      if (id) {
        const su = state.filSortBy === id;
        const b = A.tasto(nome, 'ordina-per' + (su ? ' active' : '') + (su && state.filSortGiu ? ' giu' : ''), () => {
          if (state.filSortBy === id) state.filSortGiu = !state.filSortGiu; else { state.filSortBy = id; state.filSortGiu = false; }
          renderFilamentsView();
        });
        th.setAttribute('aria-sort', su ? (state.filSortGiu ? 'descending' : 'ascending') : 'none');
        th.append(b);
      }
      tr.append(th);
    }
    $('filaments-table-head').replaceChildren(tr);
  }

  // Menu contestuale leggero (usato da "⋯ Altro" e dalle righe bobina)
  function closeFilMenu() {
    const m = document.getElementById('pv-fil-menu');
    if (m) {
      if (window.PVMoto) window.PVMoto.esce(m, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], 120);
      m.remove();
    }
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
    const sopra = top + mh > window.innerHeight - 8;
    if (sopra) top = Math.max(8, r.top - mh - 6);
    m.style.left = `${left}px`;
    m.style.top = `${top}px`;
    m.style.transformOrigin = `${Math.round(r.left + r.width / 2 - left)}px ${sopra ? '100%' : '0'}`;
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
    if (!open && window.PVMotion) window.PVMotion.pannello(panel, false);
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
    tt.append(fgEl('h3', '', `${g.model}${g.type ? ' ' + g.type : ''}`), fgEl('p', '', g.colorName));
    const close = fgEl('button', 'fd-close tasto-x', '×');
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
      stat('Usato in', linked.length ? `${linked.length} ${linked.length === 1 ? 'progetto' : 'progetti'}` : '—')
    );
    panel.appendChild(stats);

    const acts = fgEl('div', 'fd-actions');
    const add = fgEl('button', 'btn btn-sm', '+ Bobina');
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
    top.append(fgEl('strong', 'fd-spool-code', f.code || '—'), fgEl('span', 'fd-spool-state', SPOOL_STATE_LABEL[r.state]), fgEl('strong', 'fd-spool-grams', `${Math.round(r.m.remaining)} g`));
    main.appendChild(top);
    const meta = [];
    if (f.location) meta.push(f.location);
    const paid = f.pricePaid !== '' && f.pricePaid !== null && f.pricePaid !== undefined && !isNaN(Number(f.pricePaid)) ? Number(f.pricePaid) : null;
    if (paid !== null) meta.push(formatMoney(paid));
    if (meta.length || f.purchaseDate) {
      const m = fgEl('small', 'fd-spool-meta', meta.join(' · '));
      if (f.purchaseDate) m.append(fgEl('span', 'quando', `${meta.length ? ' · ' : ''}acquistata ${formatPurchaseDate(f.purchaseDate)}`));
      main.appendChild(m);
    }
    const track = fgEl('span', 'fg-spool-track');
    const fill = fgEl('span', 'fg-spool-fill' + (r.m.level !== 'ok' ? ' ' + r.m.level : ''));
    fill.style.width = `${r.m.pct}%`;
    track.appendChild(fill);
    main.appendChild(track);
    const acts = fgEl('div', 'fd-spool-acts');
    if (r.state !== 'in-uso' && r.state !== 'esaurita') {
      const use = fgEl('button', 'btn btn-sm', 'Usa');
      use.type = 'button';
      use.title = 'Segna come bobina montata: i consumi partono da qui';
      use.addEventListener('click', () => setFilamentSpoolInUse(f.id));
      acts.appendChild(use);
    }
    if (r.state !== 'esaurita') acts.append(A.tasto('Pesa', 'btn btn-sm', () => openWeighSpoolModal({ mode: 'direct', filId: f.id }), 'Aggiorna i grammi pesando la bobina'));
    const more = fgEl('button', 'btn btn-sm btn-ghost tasto-altro', '⋯');
    more.type = 'button';
    more.setAttribute('aria-label', `Altre azioni bobina ${f.code || ''}`);
    more.setAttribute('aria-haspopup', 'menu');
    more.addEventListener('click', () => openFilMenu(more, [
      { label: 'Movimenti', hint: 'Consumi, pesate, stampe fallite', run: () => window.PVMagazzino.apriMovimenti('bobina', f.id) },
      { label: 'Stampa etichetta QR', run: () => printFilamentQrLabels([f]) },
      { label: 'Modifica bobina', hint: 'Dati, acquisto, ubicazione', run: () => openFilamentModal(f.id, false) }
    ]));
    acts.appendChild(more);
    row.append(dot, main, acts);
    return row;
  }

  function renderFilamentKpis(allGroups) {
    const totG = allGroups.reduce((a, g) => a + g.remaining, 0);
    const totVal = allGroups.reduce((a, g) => a + g.value, 0);
    const nReorder = allGroups.filter((g) => g.level !== 'ok').length;
    const nOrdered = allGroups.filter((g) => g.ordered).length;
    A.disegnaNumeri($('mag-numeri'), [
      { v: String(nReorder), t: 'da riordinare', tono: nReorder ? 'warn' : '', attivo: state.filAvailabilityFilter === 'reorder', fai: nReorder ? () => setFilAvailabilityFilter(state.filAvailabilityFilter === 'reorder' ? 'all' : 'reorder') : null },
      nOrdered ? { v: String(nOrdered), t: 'in arrivo', attivo: state.filAvailabilityFilter === 'In ordine', fai: () => setFilAvailabilityFilter(state.filAvailabilityFilter === 'In ordine' ? 'all' : 'In ordine') } : null,
      { v: `${(totG / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })} kg`, t: 'a scaffale' },
      totVal > 0 ? { v: formatMoney(totVal), t: 'di valore' } : null
    ]);
  }

  function setFilAvailabilityFilter(v) {
    state.filAvailabilityFilter = v;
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
    showToast(next ? `Affidabilità di ${g.nome}: ${next}, ${GRADE_META[next].label.toLowerCase()}.` : `Affidabilità di ${g.nome} tolta.`, 'info');
  }

  function renderFilamentMaterialChips(allGroups) {
    const box = $('fil-material-chips');
    const counts = new Map();
    for (const g of allGroups) counts.set(famiglia(g.type), (counts.get(famiglia(g.type)) || 0) + 1);
    if (state.filFamiglia && !counts.has(state.filFamiglia)) state.filFamiglia = '';
    box.classList.toggle('hidden', counts.size < 2);
    const mk = (label, val, n) => {
      const b = A.tasto(label, 'seg-btn' + (state.filFamiglia === val ? ' active' : ''), () => { state.filFamiglia = val; renderFilamentsView(); });
      b.setAttribute('aria-pressed', state.filFamiglia === val ? 'true' : 'false');
      if (n) b.append(fgEl('span', 'seg-n', String(n)));
      return b;
    };
    // Sul telefono i numeri in alto non ci sono: le bobine da riordinare si trovano da qui
    const poche = allGroups.filter((g) => g.level !== 'ok').length;
    const riordina = poche || state.filAvailabilityFilter === 'reorder' ? A.tasto('Da riordinare', 'seg-btn solo-stretto is-warn' + (state.filAvailabilityFilter === 'reorder' ? ' active' : ''), () => setFilAvailabilityFilter(state.filAvailabilityFilter === 'reorder' ? 'all' : 'reorder')) : null;
    if (riordina) riordina.append(fgEl('span', 'seg-n', String(poche)));
    const nuovi = [mk('Tutti', '', 0), ...(riordina ? [riordina] : []), ...Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, n]) => mk(t, t, n))];
    const firma = nuovi.map((b) => b.textContent + b.className).join();
    if (box.dataset.firma === firma) return; // il cursore del selettore non deve ripartire a ogni disegno
    box.dataset.firma = firma;
    box.querySelectorAll('.seg-btn').forEach((b) => b.remove());
    box.append(...nuovi);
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
    if (state.activeView === 'magazzino' && state.magScheda !== 'bobine') { A.renderMagazzino(); return; }
    A.updateResetFiltersVisibility();
    refreshFilamentFilterDropdowns();
    renderFilamentFilterChips();
    const active = getActiveFilaments();
    renderBrandReliabilityPanel(active);
    const list = getFilteredFilaments();
    const allGroups = buildFilamentGroups(active);
    renderFilamentMaterialChips(allGroups);
    renderFilamentKpis(allGroups);
    disegnaAvvisoEtichette();

    const perKey = new Map(allGroups.map((g) => [g.key, g]));
    const chiavi = Array.from(new Set(list.map(filamentGroupKey)));
    let gruppi = chiavi.map((k) => perKey.get(k)).filter(Boolean);
    if (!state.search.trim()) gruppi = ordinaFilamenti(gruppi);

    const tabella = state.filViewMode === 'table' && !window.matchMedia('(max-width: 760px)').matches; // sul telefono ci sono solo le schede
    $('fil-sort-select').value = ORDINI[state.filSortBy] ? state.filSortBy : 'materiale';
    $('fil-sort-select').classList.toggle('hidden', tabella); // in tabella si ordina dalle colonne
    $('btn-fil-view-grid').classList.toggle('active', !tabella);
    $('btn-fil-view-table').classList.toggle('active', tabella);
    $('filaments-grid').classList.toggle('hidden', tabella || !gruppi.length);
    $('filaments-table-wrap').classList.toggle('hidden', !tabella || !gruppi.length);
    $('filaments-empty').classList.toggle('hidden', gruppi.length > 0);
    if (!gruppi.length) {
      syncFilamentDetailChrome(false);
      const filtrate = active.length > 0;
      $('filaments-empty').querySelector('h3').textContent = filtrate ? 'Nessun risultato' : 'Ancora nessuna bobina';
      $('btn-fil-empty-reset').classList.toggle('hidden', !filtrate);
      $('btn-fil-empty-new').classList.toggle('hidden', filtrate);
      $('btn-fil-load-demo').classList.toggle('hidden', filtrate);
      $('filaments-empty-msg').textContent = filtrate ? 'Nessuna bobina corrisponde ai filtri o alla ricerca.'
        : 'Ogni bobina ha una sigla sua, da stampare sull\'etichetta. Marca, materiale e colore si possono leggere da una foto.';
      return;
    }

    if (tabella) {
      state.filSelectedGroup = null;
      syncFilamentDetailChrome(false);
      disegnaTestata();
      $('filaments-table-body').replaceChildren(...gruppi.flatMap((g) => (state.filAperte.has(g.key) ? [rigaFilamento(g), rigaBobine(g)] : [rigaFilamento(g)])));
      return;
    }
    const grid = $('filaments-grid');
    const arrange = window.PVMotion ? window.PVMotion.flip(grid, '.fs-card', ['groupKey']) : null;
    grid.replaceChildren(...gruppi.map(buildFilamentShelfCard));
    const sel = state.filSelectedGroup ? perKey.get(state.filSelectedGroup) : null;
    if (sel) renderFilamentDetail(sel);
    else state.filSelectedGroup = null;
    syncFilamentDetailChrome(!!sel);
    if (arrange) arrange();
  }

  function disegnaAvvisoEtichette() {
    const da = etichetteDaRifare();
    const box = $('fil-etichette');
    box.classList.toggle('hidden', !da.length);
    if (!da.length) return;
    const t = fgEl('span');
    t.append(fgEl('strong', '', da.length === 1 ? 'Una bobina ha una sigla nuova.' : `${da.length} bobine hanno una sigla nuova.`),
      ` Avevano lo stesso codice di un'altra. Ristampa ${da.length === 1 ? 'l\'etichetta' : 'le etichette'}: ${da.slice(0, 6).map((f) => `${[f.type, f.colorName].filter(Boolean).join(' ')} (${f.codicePrima} → ${f.code})`).join(', ')}${da.length > 6 ? ' e altre' : ''}.`);
    box.replaceChildren(t, A.tasto(da.length === 1 ? 'Stampa' : 'Stampa tutte', 'btn btn-sm', () => printFilamentQrLabels(da)), A.tasto('Già fatto', 'btn btn-sm btn-ghost', () => etichetteFatte(da.map((f) => f.id))));
  }

  // La sigla si sceglie una volta all'apertura e non cambia scrivendo marca e colore
  function updateFilamentAutoCode(force = false) {
    if (force || !$('fil-code').value.trim()) $('fil-code').value = generateFilamentCode();
    $('fm-code-badge').textContent = $('fil-code').value.trim().toUpperCase();
    controllaSigla();
  }
  function controllaSigla() {
    const altra = window.PVSigle.occupata($('fil-code').value, state.filaments, state.editingFilamentId);
    const hint = $('fil-code-hint');
    hint.textContent = altra ? `È già di ${nomeFilamento(altra)}. Ogni bobina ha la sua.` : 'È quella sull\'etichetta. Puoi scriverne una tua, purché non sia già usata.';
    hint.classList.toggle('is-err', !!altra);
    return altra;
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
        code: $('fil-code').value.trim().toUpperCase() || 'Nuova',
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
    if (!code) code = generateFilamentCode();
    const altra = window.PVSigle.occupata(code, state.filaments, state.editingFilamentId);
    if (altra) {
      controllaSigla();
      $('fil-code').focus();
      showToast(`La sigla ${code} è già di ${nomeFilamento(altra)}.`, 'error');
      return;
    }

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
        const spoolCode = n === 0 ? code : generateFilamentCode();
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

    if (A.vistaBobine()) renderFilamentsView();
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
      title: `Elimina la bobina ${f.code}`,
      message: `${nomeFilamento(f)}${f.location ? `, ${f.location}` : ''}. La sua sigla non verrà data a nessun'altra; i progetti che la usano restano come sono.`,
      okText: 'Elimina',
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
    if (A.vistaBobine()) renderFilamentsView();
    else if (state.activeView === 'catalog') await renderCatalog();
    else if (state.activeView === 'queue') renderQueueView();
    showToast(`Bobina ${f.code} eliminata.`, 'info');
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
      if (A.vistaBobine()) renderFilamentsView();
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
      if (A.vistaBobine()) renderFilamentsView();
      A.pvNotify();
      return state.filaments[idx];
    }
  };

  function applySelectedFilamentToEditor(filId) {
    updateEditorFilamentBadge();
    const f = findFilamentById(filId);
    if (!f) { A.tariffaFilamento(Number(state.settings.defaultFilamentRate ?? 22)); return; } // nessuno: torna il costo medio

    const matPref = f.type || f.model;
    if (matPref && !A.materialCombo.getValue()) {
      A.materialCombo.setValue(matPref);
    }
    setEditorDirty(true);
    if (f.pricePerKg !== '' && f.pricePerKg !== null && Number(f.pricePerKg) > 0) A.tariffaFilamento(Number(f.pricePerKg));
    else A.updateEditorEconomics();
  }

  function printFilamentQrLabels(filList) {
    if (!filList || filList.length === 0) {
      showToast('Nessun filamento da stampare.', 'info');
      return;
    }
    const company = state.settings.companyName || 'PartVault Studio';
    openLabelPrintModal('filament', filList.map((f) => mapFilamentToLabelItem(f, company)));
  }

  // Bobine che avevano un codice in comune con un'altra: finché l'etichetta è quella vecchia l'app lo dice
  const etichetteDaRifare = () => getActiveFilaments().filter((f) => f.codicePrima);
  async function etichetteFatte(ids) {
    const fatte = state.filaments.filter((f) => f && f.codicePrima && ids.includes(f.id));
    if (!fatte.length) return;
    const now = new Date().toISOString();
    for (const f of fatte) { delete f.codicePrima; f.updatedAt = now; }
    await saveFilamentsToStorage(true);
    if (A.vistaBobine()) renderFilamentsView();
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
    showToast('Bobine esportate in CSV.', 'success');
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
      const code = generateFilamentCode();
      state.filaments.push(Object.assign({
        id: randomFileId('fil'), code, createdAt: now, updatedAt: now, updatedBy: op, deleted: false
      }, s));
      await A.ensureBrandModelMaterialInTaxonomy('', '', s.type);
    }
    await saveFilamentsToStorage(true);
    renderFilamentsView();
    showToast('3 bobine di esempio aggiunte.', 'success');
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

    $('fil-type-filter').addEventListener('change', (e) => { state.filTypeFilter = e.target.value; renderFilamentsView(); });
    const voci = () => [
      { label: 'Riconosci bobina', hint: 'Barcode, QR, colore, voce o NFC', run: () => $('btn-smart-spool-rec').click() },
      { label: 'Etichette QR', hint: 'Delle bobine mostrate', run: () => $('btn-print-filaments-qr').click() },
      { label: 'Esporta CSV', run: () => $('btn-export-filaments-csv').click() },
      { label: $('view-filaments').classList.contains('fil-show-reliability') ? 'Nascondi affidabilità per marca' : 'Affidabilità per marca', hint: 'Valutazioni A–F', run: () => { $('view-filaments').classList.toggle('fil-show-reliability'); } }
    ];
    A.vociSezione.bobine = voci;
    $('btn-fil-more-actions').addEventListener('click', (e) => openFilMenu(e.currentTarget, voci()));
    if ($('fil-detail-backdrop')) $('fil-detail-backdrop').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeFilamentDetail(); });
    // Esc chiude il menu e basta, non anche il pannello sotto, e la tastiera torna sul pulsante da cui si era partiti
    window.addEventListener('keydown', (e) => {
      const menu = e.key === 'Escape' && document.getElementById('pv-fil-menu');
      if (!menu) return;
      const da = document.querySelector(`[data-fil-menu-id="${menu.dataset.anchorId}"]`);
      closeFilMenu();
      if (da) da.focus({ preventScroll: true });
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (state.filSelectedGroup && A.vistaBobine() && !document.querySelector('.modal-backdrop:not(.hidden)')) closeFilamentDetail();
    });
    window.addEventListener('resize', () => {
      closeFilMenu();
      if (state.filSelectedGroup && A.vistaBobine()) syncFilamentDetailChrome(true);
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
    $('fil-sort-select').addEventListener('change', (e) => { state.filSortBy = e.target.value; state.filSortGiu = false; renderFilamentsView(); });
    const vista = (v) => () => {
      state.filViewMode = v;
      try { localStorage.setItem('pv_bobine_vista', v); } catch { /* preferenza non salvata */ }
      renderFilamentsView();
    };
    $('btn-fil-view-grid').addEventListener('click', vista('grid'));
    $('btn-fil-view-table').addEventListener('click', vista('table'));

    $('fil-code').addEventListener('input', () => {
      $('fm-code-badge').textContent = $('fil-code').value.trim().toUpperCase() || '—';
      controllaSigla();
    });
    $('btn-fil-regen-code').addEventListener('click', () => {
      updateFilamentAutoCode(true);
    });
    $('fil-color-presets').addEventListener('click', (e) => {
      const dot = e.target.closest('button[data-hex]');
      if (!dot) return;
      $('fil-color-hex').value = dot.dataset.hex;
      $('fil-color-name').value = dot.dataset.name;
      syncFilamentColorPresetHighlight();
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
    etichetteDaRifare, etichetteFatte, getFilamentGroupMetrics, getFilamentGroupOf, getFilamentGroups, getFilteredFilaments, getUniqueFilamentColors, isLikelyBarcode, loadFilaments,
    normalizeColorKey, openFilamentDetail, openFilamentModal, openFilMenu, openWeighSpoolModal, refreshFilamentPickerOptions,
    renderFilamentColorFilterBar, renderFilamentsView, resolveBarcodeSmart, resolveConsumptionOrder, salvaBobina, saveFilamentsToStorage, printFilamentQrLabels, setFilamentSpoolInUse,
    syncFilamentDetailChrome
  });
})();
