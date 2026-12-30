/*
 * PartVault Studio — comandi rapidi (Ctrl+K).
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, Accesso, ATT, closeModal, debounce, displayProjectStatus, formatMoney, getActiveFilaments, getActiveQueueJobs,
    getFilamentSpoolMetrics, getPartMaterial, normalizeFilamentAvailability, openCatalogPdfModal, openClientModal, openEditor, openFilamentModal,
    openModal, openQueueModal, openWeighSpoolModal, showToast
  } = A;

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
        { id: 'act-sync', group: 'Azioni rapide', title: 'Sincronizza Google Drive Ora', sub: 'Allinea catalogo, filamenti, coda e file per marca', badge: 'Drive', run: () => A.runDriveSyncFlow({ silent: false, checkMetaFirst: false }) },
        { id: 'act-client-mode', group: 'Azioni rapide', title: 'Attiva Vista Cliente', sub: 'Oscura costi interni, tempi e note riservate', badge: 'Showroom', run: () => { A.setClientMode(true); showToast('Vista Cliente attiva.', 'info'); } },
        { id: 'act-nav-dash', group: 'Navigazione', title: 'Vai alla Dashboard', sub: 'Oggi in officina: ordini, scorte, bobine', badge: 'Alt+0', run: () => A.switchView('dashboard') },
        { id: 'act-nav-cat', group: 'Navigazione', title: 'Vai a Ricambi', sub: 'Vista principale ricambi', badge: 'Alt+1', run: () => A.switchView('catalog') },
        { id: 'act-nav-queue', group: 'Navigazione', title: 'Vai a Ordini & Stampa', sub: 'Registro ordini e coda di stampa', badge: 'Alt+2', run: () => A.switchView('queue') },
        { id: 'act-nav-fil', group: 'Navigazione', title: 'Vai a Libreria filamenti', sub: 'Bobine, residui in grammi e link acquisto', badge: 'Alt+3', run: () => A.switchView('filaments') },
        { id: 'act-nav-assets', group: 'Navigazione', title: 'Vai a Archivio Media', sub: 'Bundle unificati e tabella DB completa', badge: 'Alt+4', run: () => A.switchView('assets') },
        { id: 'act-nav-set', group: 'Navigazione', title: 'Vai a Impostazioni', sub: 'Drive, stampanti, manutenzione e password', badge: 'Alt+5', run: () => A.switchView('settings') }
      );
    } else {
      actions.push(
        { id: 'act-cat-pdf', group: 'Azioni rapide', title: 'Esporta Listino Catalogo PDF', sub: 'Genera catalogo commerciale multi-pagina', badge: 'PDF', run: () => openCatalogPdfModal() },
        { id: 'act-exit-cm', group: 'Azioni rapide', title: 'Esci dalla Vista Cliente', sub: 'Torna all\'officina', badge: 'Password', run: () => Accesso.esciDaCliente() }
      );
    }
    actions.push(
      { id: 'act-theme', group: 'Azioni rapide', title: state.settings.theme === 'light' ? 'Passa a tema scuro (Notte)' : 'Passa a tema chiaro (Alluminio)', sub: 'Alterna aspetto interfaccia', badge: 'Tema', run: async () => { state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light'; await A.saveSettings(); } },
      { id: 'act-density', group: 'Azioni rapide', title: state.settings.density === 'compact' ? 'Passa a Densità Comoda' : 'Passa a Densità Compatta', sub: 'Regola spaziatura schede e tabelle', badge: 'UI', run: async () => { state.settings.density = state.settings.density === 'compact' ? 'comfortable' : 'compact'; await A.saveSettings(); } }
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
          run: () => { A.switchView('queue'); openQueueModal(j.id); }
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

  function eventiComandi() {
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
  }

  // Per gli altri file
  Object.assign(A, {
    closeCommandPalette, eventiComandi, openCommandPalette
  });
})();
