// PartVault v4.3.1 — Chrome Side Panel Companion Controller (condiviso con la PWA mobile)
(() => {
  const $ = (id) => document.getElementById(id);
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('partvault_sync_v1') : null;

  const spState = {
    settings: {},
    parts: [],
    filaments: [],
    printers: [],
    queue: [],
    activeTab: 'catalog',
    selectedGrade: '',
    photoCache: new Map(),
    toastTimer: null
  };

  // Hook opzionali per la versione PWA (mobile.js). Nell'estensione non esistono e non cambia nulla.
  const hooks = () => (window.PVPanelHooks || {});

  function notifyCrossTab(reason) {
    try { if (bc) bc.postMessage({ type: 'pv-data-changed', reason, at: Date.now() }); } catch { /* ignore */ }
    try { if (typeof hooks().onLocalChange === 'function') hooks().onLocalChange(reason); } catch { /* ignore */ }
  }

  function showToast(msg) {
    const el = $('sp-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    if (spState.toastTimer) clearTimeout(spState.toastTimer);
    spState.toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function formatMoney(v) {
    if (v === '' || v === null || v === undefined || isNaN(Number(v))) return 'Su richiesta';
    return '€ ' + Number(v).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  async function getCoverUrl(part) {
    const ph = part && Array.isArray(part.photos) && part.photos.length > 0
      ? (part.photos.find((x) => x.isCover) || part.photos[0])
      : null;
    if (!ph || !ph.id) return null;
    if (spState.photoCache.has(ph.id)) return spState.photoCache.get(ph.id);
    const rec = await PartDB.getFile(ph.id);
    if (!rec || !rec.blob) return null;
    const url = URL.createObjectURL(rec.blob);
    spState.photoCache.set(ph.id, url);
    return url;
  }

  async function isSessionUnlocked() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
      return new Promise((resolve) => {
        chrome.storage.session.get(['pv_unlocked'], (res) => resolve(!!(res && res.pv_unlocked)));
      });
    }
    try { return sessionStorage.getItem('pv_unlocked') === '1'; } catch { return false; }
  }

  async function setSessionUnlocked(val) {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
      chrome.storage.session.set({ pv_unlocked: !!val });
      return;
    }
    try { sessionStorage.setItem('pv_unlocked', val ? '1' : '0'); } catch { /* ignore */ }
  }

  async function checkLockGate() {
    const s = spState.settings || {};
    if (!s.pinHash || s.lockOnStartup === false) {
      $('sp-lock').classList.add('hidden');
      return;
    }
    const unlocked = await isSessionUnlocked();
    $('sp-lock').classList.toggle('hidden', unlocked);
  }

  async function loadAllData() {
    spState.settings = (await Platform.getStorage('settings', {})) || {};
    document.documentElement.dataset.theme = spState.settings.theme === 'light' ? 'light' : 'dark';
    $('sp-company').textContent = spState.settings.companyName || 'Pannello Rapido';

    const [parts, fils, prns, queue] = await Promise.all([
      PartDB.getAllParts(false),
      Platform.getStorage('filaments_v1', []),
      Platform.getStorage('printers_v1', []),
      Platform.getStorage('printQueue_v1', [])
    ]);

    spState.parts = Array.isArray(parts) ? parts : [];
    spState.filaments = Array.isArray(fils) ? fils : [];
    spState.printers = Array.isArray(prns) ? prns : [];
    spState.queue = Array.isArray(queue) ? queue : [];

    $('sp-cnt-parts').textContent = String(spState.parts.length);
    const activeQueueCount = spState.queue.filter((j) => j && !j.deleted && j.status !== 'Completato').length;
    $('sp-cnt-queue').textContent = String(activeQueueCount);

    await checkLockGate();
    renderCatalogTab();
    renderQueueTab();
  }

  function switchTab(tabName) {
    spState.activeTab = tabName;
    $('sp-tabs').querySelectorAll('.sp-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.spTab === tabName);
    });
    $('sp-view-catalog').classList.toggle('hidden', tabName !== 'catalog');
    $('sp-view-filament').classList.toggle('hidden', tabName !== 'filament');
    $('sp-view-queue').classList.toggle('hidden', tabName !== 'queue');
    if (tabName === 'filament' && typeof SpoolmanDB !== 'undefined') {
      SpoolmanDB.ensureLoaded({ forceRefresh: false }).catch(() => {});
    }
  }

  function buildClientSnippet(p) {
    const lines = [
      `*${p.name}* (${p.id})`,
      [p.brand, p.model].filter(Boolean).join(' — '),
      [p.recommendedMaterial || p.material, p.dimensions].filter(Boolean).join(' · '),
      `Prezzo: ${formatMoney(p.price)}`
    ].filter(Boolean);
    if (p.description) lines.push(p.description.trim());
    return lines.join('\n');
  }

  async function adjustStock(partId, delta) {
    const p = await PartDB.getPart(partId);
    if (!p) return;
    const next = Math.max(0, (parseInt(p.stock || 0, 10) || 0) + delta);
    p.stock = next;
    p.updatedAt = new Date().toISOString();
    p.updatedBy = spState.settings.operatorName || 'Side Panel';
    await PartDB.savePart(p);
    spState.settings.hasPendingSync = true;
    await Platform.setStorage('settings', spState.settings);
    const idx = spState.parts.findIndex((x) => x.id === partId);
    if (idx >= 0) spState.parts[idx] = p;
    renderCatalogTab();
    notifyCrossTab('stock');
    showToast(`Giacenza ${p.id}: ${next} pz`);
  }

  async function quickAddToQueue(part) {
    const now = new Date().toISOString();
    const defPrn = spState.printers.find((x) => x && !x.deleted && x.isDefault) || spState.printers.find((x) => x && !x.deleted);
    const job = {
      id: 'job_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      partId: part.id,
      partName: part.name,
      client: '',
      qty: 1,
      filamentId: part.filamentId || '',
      printerId: part.printerId || (defPrn ? defPrn.id : ''),
      status: 'In coda',
      notes: 'Aggiunto da Side Panel',
      createdAt: now,
      updatedAt: now,
      deleted: false
    };
    spState.queue.unshift(job);
    await Platform.setStorage('printQueue_v1', spState.queue);
    spState.settings.hasPendingSync = true;
    await Platform.setStorage('settings', spState.settings);
    $('sp-cnt-queue').textContent = String(spState.queue.filter((j) => j && !j.deleted && j.status !== 'Completato').length);
    renderQueueTab();
    notifyCrossTab('queue');
    showToast(`${part.id} aggiunto alla Coda di Stampa!`);
  }

  function renderCatalogTab() {
    const q = ($('sp-search').value || '').trim().toLowerCase();
    const listEl = $('sp-parts-list');
    const emptyEl = $('sp-parts-empty');

    const filtered = spState.parts.filter((p) => {
      if (!q) return true;
      const hay = [p.id, p.name, p.brand, p.model, p.recommendedMaterial, p.material, p.dimensions, p.stockLocation]
        .filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    }).sort((a, b) => (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0));

    if (filtered.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');

    const frag = document.createDocumentFragment();
    for (const p of filtered.slice(0, 60)) {
      const card = document.createElement('article');
      card.className = 'sp-card';

      const top = document.createElement('div');
      top.className = 'sp-card-top';

      const hasPh = Array.isArray(p.photos) && p.photos.length > 0;
      if (hasPh) {
        const img = document.createElement('img');
        img.className = 'sp-thumb';
        img.alt = p.name;
        img.loading = 'lazy';
        top.appendChild(img);
        getCoverUrl(p).then((u) => { if (u) img.src = u; });
      } else {
        const ph = document.createElement('div');
        ph.className = 'sp-thumb';
        ph.textContent = '3D';
        top.appendChild(ph);
      }

      const info = document.createElement('div');
      info.className = 'sp-card-info';

      const codeRow = document.createElement('div');
      codeRow.className = 'sp-card-code-row';
      const codeEl = document.createElement('span');
      codeEl.className = 'sp-code';
      codeEl.textContent = `${p.id}${p.revision ? ' · ' + p.revision : ''}`;
      const priceEl = document.createElement('span');
      priceEl.className = 'sp-price';
      priceEl.textContent = formatMoney(p.price);
      codeRow.append(codeEl, priceEl);

      const titleEl = document.createElement('div');
      titleEl.className = 'sp-title';
      titleEl.textContent = p.name;

      const subEl = document.createElement('div');
      subEl.className = 'sp-sub';
      subEl.textContent = [p.brand, p.model || 'Universale', p.recommendedMaterial || p.material, p.dimensions].filter(Boolean).join(' · ');

      info.append(codeRow, titleEl, subEl);
      top.appendChild(info);

      const foot = document.createElement('div');
      foot.className = 'sp-card-foot';

      const stepper = document.createElement('div');
      stepper.className = 'sp-stepper';
      const bMin = document.createElement('button');
      bMin.type = 'button';
      bMin.textContent = '−';
      bMin.title = 'Riduci giacenza';
      bMin.addEventListener('click', () => adjustStock(p.id, -1));
      const sVal = document.createElement('span');
      sVal.textContent = `${parseInt(p.stock || 0, 10) || 0} pz`;
      const bPls = document.createElement('button');
      bPls.type = 'button';
      bPls.textContent = '+';
      bPls.title = 'Aumenta giacenza';
      bPls.addEventListener('click', () => adjustStock(p.id, 1));
      stepper.append(bMin, sVal, bPls);

      const acts = document.createElement('div');
      acts.className = 'sp-acts';

      const bCopy = document.createElement('button');
      bCopy.type = 'button';
      bCopy.className = 'sp-btn sp-btn-xs sp-btn-primary';
      bCopy.textContent = 'Copia Scheda';
      bCopy.title = 'Copia testo cliente pulito (senza costi interni) per WhatsApp o Email';
      bCopy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(buildClientSnippet(p));
          showToast(`Scheda ${p.id} copiata per WhatsApp/Email!`);
        } catch { showToast('Impossibile accedere agli appunti.'); }
      });

      const bCopyP = document.createElement('button');
      bCopyP.type = 'button';
      bCopyP.className = 'sp-btn sp-btn-xs';
      bCopyP.textContent = '€';
      bCopyP.title = 'Copia solo il prezzo';
      bCopyP.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(`${p.name} (${p.id}): ${formatMoney(p.price)}`);
          showToast('Prezzo copiato!');
        } catch { /* ignore */ }
      });

      const bQ = document.createElement('button');
      bQ.type = 'button';
      bQ.className = 'sp-btn sp-btn-xs sp-btn-copper';
      bQ.textContent = '+ Coda';
      bQ.addEventListener('click', () => quickAddToQueue(p));

      acts.append(bCopy, bCopyP, bQ);
      if (typeof hooks().cardExtraActions === 'function') {
        try { hooks().cardExtraActions(p, acts); } catch { /* ignore */ }
      }
      foot.append(stepper, acts);
      card.append(top, foot);
      frag.appendChild(card);
    }
    listEl.replaceChildren(frag);
  }

  const BRAND_PATTERNS = [
    ['Bambu Lab', /bambu\s*lab|bambulab/i],
    ['Sunlu', /\bsunlu\b/i],
    ['eSUN', /\besun\b/i],
    ['Polymaker', /\bpolymaker|polylite|polyterra|polymax|fiberon\b/i],
    ['Prusament', /\bprusament|prusa\b/i],
    ['Elegoo', /\belegoo\b/i],
    ['Eryone', /\beryone\b/i],
    ['Creality', /\bcreality|hyper\s*pla\b/i],
    ['Overture', /\boverture\b/i],
    ['Anycubic', /\banycubic\b/i],
    ['Jayo', /\bjayo\b/i],
    ['Geeetech', /\bgeeetech\b/i],
    ['Fiberlogy', /\bfiberlogy\b/i]
  ];

  const MAT_PATTERNS = [
    ['PAHT-CF', /paht[\s-]*cf/i],
    ['PA6-CF', /pa6[\s-]*cf/i],
    ['PA-CF', /pa[\s-]*cf|nylon[\s-]*cf/i],
    ['PETG-CF', /petg[\s-]*cf/i],
    ['PETG-GF', /petg[\s-]*gf/i],
    ['PLA-CF', /pla[\s-]*cf/i],
    ['PLA Matte', /pla[\s-]*matte|matte[\s-]*pla/i],
    ['PLA Silk', /pla[\s-]*silk|silk[\s-]*pla/i],
    ['PLA+', /pla\+|pla\s*plus|pla\s*pro/i],
    ['PETG', /\bpetg\b/i],
    ['ASA', /\basa\b/i],
    ['ABS+', /\babs\+/i],
    ['ABS', /\babs\b/i],
    ['TPU 95A', /\btpu\b/i],
    ['PC', /\bpolycarbonate\b|\bpc[\s-]*blend\b/i],
    ['PLA', /\bpla\b/i]
  ];

  const COLOR_PATTERNS = [
    ['Nero', '#1a1d22', /\b(black|nero|charcoal|jet\s*black|obsidian)\b/i],
    ['Bianco', '#f3f4f6', /\b(white|bianco|jade\s*white|ivory|avorio)\b/i],
    ['Antracite', '#374151', /\b(anthracite|antracite|dark\s*gr[ae]y|titan\s*gr[ae]y|graphite)\b/i],
    ['Grigio', '#6b7280', /\b(gr[ae]y|grigio|silver|argento)\b/i],
    ['Rosso', '#dc2626', /\b(red|rosso|scarlet|crimson|ruby)\b/i],
    ['Arancione', '#ea580c', /\b(orange|arancione)\b/i],
    ['Giallo', '#eab308', /\b(yellow|giallo|gold|oro)\b/i],
    ['Verde', '#16a34a', /\b(green|verde|lime|olive)\b/i],
    ['Blu', '#2563eb', /\b(blue|blu|navy|cobalt|cyan|azzurro)\b/i],
    ['Viola', '#7c3aed', /\b(purple|viola|violet|lilac)\b/i],
    ['Rosa', '#f472b6', /\b(pink|rosa|magenta)\b/i],
    ['Marrone', '#6b4423', /\b(brown|marrone|wood|legno|bronze|bronzo)\b/i],
    ['Trasparente', '#e2e8f0', /\b(transparent|trasparente|clear|natural)\b/i]
  ];

  async function captureActiveTabToFilamentForm() {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      showToast('Lettura scheda disponibile solo come Estensione Chrome.');
      return;
    }
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs && tabs[0];
      if (!tab || !tab.url || !/^https?:\/\//i.test(tab.url)) {
        showToast('Apri una pagina prodotto web (es. Amazon o Bambu Store) prima di catturare.');
        return;
      }
      applyCapturedProduct(String(tab.title || ''), String(tab.url || ''));
    } catch (err) {
      showToast('Errore lettura scheda: ' + err.message);
    }
  }

  // Compila il modulo filamento da titolo + link di una pagina prodotto.
  // Usato dalla lettura scheda Chrome e, nella PWA, dalla condivisione Android.
  function applyCapturedProduct(title, url) {
    {
      title = String(title || '');
      url = String(url || '');
      const hay = `${title} ${url}`;

      if (url) $('sp-fil-url').value = url;

      let brand = '';
      for (const [bName, rx] of BRAND_PATTERNS) {
        if (rx.test(hay)) { brand = bName; break; }
      }
      let mat = '';
      for (const [mName, rx] of MAT_PATTERNS) {
        if (rx.test(hay)) { mat = mName; break; }
      }
      let colName = '', colHex = '';
      for (const [cName, cHex, rx] of COLOR_PATTERNS) {
        if (rx.test(hay)) { colName = cName; colHex = cHex; break; }
      }

      if (brand) $('sp-fil-model').value = brand;
      if (mat) $('sp-fil-type').value = mat;
      if (colName) {
        $('sp-fil-color-name').value = colName;
        $('sp-fil-color-hex').value = colHex;
      }

      const defaultTare = brand === 'Bambu Lab' ? 250 : brand === 'Sunlu' ? 135 : brand === 'eSUN' ? 160 : brand === 'Polymaker' ? 140 : brand === 'Prusament' ? 201 : '';
      if (defaultTare && !$('sp-fil-tare').value) $('sp-fil-tare').value = String(defaultTare);

      $('sp-captured-info').textContent = `Catturato: ${title.slice(0, 75)}${title.length > 75 ? '…' : ''}`;

      const smdbQ = [brand, mat, colName].filter(Boolean).join(' ');
      if (smdbQ) {
        $('sp-smdb-input').value = smdbQ;
        renderSpoolmanSideResults();
      }
      showToast(brand || mat || colName ? 'Dati prodotto rilevati: controlla e salva.' : 'Link salvato: completa marca, materiale e colore.');
    }
  }

  function renderSpoolmanSideResults() {
    if (typeof SpoolmanDB === 'undefined') return;
    const q = ($('sp-smdb-input').value || '').trim();
    const box = $('sp-smdb-results');
    if (!q) {
      box.innerHTML = '';
      box.classList.add('hidden');
      return;
    }
    const hits = SpoolmanDB.search(q, { limit: 10 });
    box.innerHTML = '';
    box.classList.remove('hidden');
    if (hits.length === 0) {
      const d = document.createElement('div');
      d.style.padding = '6px 8px';
      d.style.color = 'var(--text-muted)';
      d.textContent = 'Nessun risultato in SpoolmanDB.';
      box.appendChild(d);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const item of hits) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sp-smdb-row';
      const dot = document.createElement('span');
      dot.className = 'sp-dot';
      dot.style.background = item.colorHex;
      const txt = document.createElement('span');
      txt.style.overflow = 'hidden';
      txt.style.textOverflow = 'ellipsis';
      txt.style.whiteSpace = 'nowrap';
      txt.textContent = `${item.manufacturer} · ${item.material} · ${item.colorName}${item.spoolWeight !== null ? ' (Tara ' + item.spoolWeight + 'g)' : ''}`;
      b.append(dot, txt);
      b.addEventListener('click', () => {
        $('sp-fil-model').value = item.manufacturer;
        $('sp-fil-type').value = item.material;
        $('sp-fil-color-name').value = item.colorName;
        $('sp-fil-color-hex').value = item.colorHex;
        if (item.spoolWeight !== null) $('sp-fil-tare').value = String(item.spoolWeight);
        const note = SpoolmanDB.formatSpecsNote(item);
        if (note) $('sp-fil-notes').value = note;
        box.classList.add('hidden');
        $('sp-smdb-input').value = '';
        showToast(`Compilato da SpoolmanDB: ${item.manufacturer} ${item.material}`);
      });
      frag.appendChild(b);
    }
    box.appendChild(frag);
  }

  function buildFilamentCode(model, type, color) {
    const clean = (s, maxLen) => String(s || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, maxLen) || 'GEN';
    const base = `${clean(model, 3)}-${clean(type, 6)}-${clean(color, 3)}`;
    const used = new Set(spState.filaments.filter((f) => f && !f.deleted).map((f) => String(f.code || '').toUpperCase()));
    if (!used.has(base)) return base;
    for (let i = 2; i < 99; i++) {
      const cand = `${base}${i}`;
      if (!used.has(cand)) return cand;
    }
    return base + Date.now().toString(36).slice(-2).toUpperCase();
  }

  async function saveSideFilament(e) {
    e.preventDefault();
    const model = $('sp-fil-model').value.trim();
    const type = $('sp-fil-type').value.trim();
    const colorName = $('sp-fil-color-name').value.trim();
    const colorHex = $('sp-fil-color-hex').value || '#1a1d22';
    const location = $('sp-fil-location').value.trim() || 'Da posizionare';
    const priceRaw = $('sp-fil-price').value;
    const pricePerKg = priceRaw !== '' && !isNaN(parseFloat(priceRaw)) ? parseFloat(priceRaw) : '';
    const tareRaw = $('sp-fil-tare').value;
    const tareGrams = tareRaw !== '' && !isNaN(parseFloat(tareRaw)) ? Math.max(0, Math.round(parseFloat(tareRaw))) : '';
    const purchaseUrl = $('sp-fil-url').value.trim();
    const notes = $('sp-fil-notes').value.trim();

    if (!model || !type || !colorName) {
      showToast('Compila Marca, Materiale e Colore.');
      return;
    }

    const now = new Date().toISOString();
    const code = buildFilamentCode(model, type, colorName);
    const rec = {
      id: 'fil_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      code,
      model,
      type,
      colorName,
      colorHex,
      availability: 'Disponibile',
      reliabilityGrade: spState.selectedGrade || '',
      initialGrams: 1000,
      remainingGrams: 1000,
      lowThresholdGrams: 150,
      tareGrams,
      location,
      pricePerKg,
      purchaseUrl,
      notes,
      createdAt: now,
      updatedAt: now,
      updatedBy: spState.settings.operatorName || 'Side Panel',
      deleted: false
    };

    spState.filaments.push(rec);
    await Platform.setStorage('filaments_v1', spState.filaments);
    spState.settings.hasPendingSync = true;
    await Platform.setStorage('settings', spState.settings);
    notifyCrossTab('filament');

    $('sp-fil-form').reset();
    $('sp-fil-location').value = 'Da posizionare';
    $('sp-fil-color-hex').value = '#1a1d22';
    spState.selectedGrade = '';
    $('sp-grade-picker').querySelectorAll('.sp-grade-btn').forEach((b) => b.classList.toggle('active', b.dataset.grade === ''));
    $('sp-captured-info').textContent = `Salvato ${code}! Puoi catturarne subito un altro.`;
    showToast(`Filamento ${code} salvato in Libreria!`);
  }

  async function advanceQueueStatus(jobId, nextStatus) {
    const job = spState.queue.find((j) => j.id === jobId);
    if (!job) return;
    job.status = nextStatus;
    job.updatedAt = new Date().toISOString();
    await Platform.setStorage('printQueue_v1', spState.queue);
    spState.settings.hasPendingSync = true;
    await Platform.setStorage('settings', spState.settings);
    renderQueueTab();
    notifyCrossTab('queue');
    showToast(`${job.partId} -> ${nextStatus}`);
  }

  function renderQueueTab() {
    const listEl = $('sp-queue-list');
    const emptyEl = $('sp-queue-empty');
    const active = spState.queue.filter((j) => j && !j.deleted && j.status !== 'Completato');
    const rank = { 'In stampa': 0, 'In coda': 1, 'Pronto': 2 };
    active.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));

    if (active.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');

    const frag = document.createDocumentFragment();
    for (const j of active) {
      const card = document.createElement('article');
      card.className = 'sp-card';

      const top = document.createElement('div');
      top.className = 'sp-card-code-row';
      const code = document.createElement('span');
      code.className = 'sp-code';
      code.textContent = `${j.partId} × ${j.qty || 1}`;
      const badge = document.createElement('span');
      badge.className = 'sp-qbadge ' + (j.status === 'In stampa' ? 'printing' : j.status === 'Pronto' ? 'ready' : 'queued');
      badge.textContent = j.status;
      top.append(code, badge);

      const title = document.createElement('div');
      title.className = 'sp-title';
      title.textContent = j.partName || j.partId;

      const sub = document.createElement('div');
      sub.className = 'sp-sub';
      const prn = spState.printers.find((x) => x && x.id === j.printerId);
      const fil = spState.filaments.find((x) => x && x.id === j.filamentId);
      sub.textContent = [j.client || 'Scorta interna', prn ? prn.name : '', fil ? fil.code : ''].filter(Boolean).join(' · ');

      const foot = document.createElement('div');
      foot.className = 'sp-card-foot';
      const acts = document.createElement('div');
      acts.className = 'sp-acts';

      if (j.status === 'In coda') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sp-btn sp-btn-xs sp-btn-primary';
        b.textContent = '▶ Avvia Stampa';
        b.addEventListener('click', () => advanceQueueStatus(j.id, 'In stampa'));
        acts.appendChild(b);
      } else if (j.status === 'In stampa') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sp-btn sp-btn-xs sp-btn-primary';
        b.textContent = '✓ Segna Pronto';
        b.addEventListener('click', () => advanceQueueStatus(j.id, 'Pronto'));
        acts.appendChild(b);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sp-btn sp-btn-xs sp-btn-copper';
        if (typeof hooks().closeJobLabel === 'string') {
          b.textContent = hooks().closeJobLabel;
          b.disabled = true;
        } else {
          b.textContent = 'Chiudi in Studio ↗';
          b.addEventListener('click', openFullStudio);
        }
        acts.appendChild(b);
      }
      foot.appendChild(acts);
      card.append(top, title, sub, foot);
      frag.appendChild(card);
    }
    listEl.replaceChildren(frag);
  }

  async function openFullStudio() {
    const appUrl = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL)
      ? chrome.runtime.getURL('app.html')
      : 'app.html';
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      const tabs = await chrome.tabs.query({ url: appUrl + '*' });
      if (tabs && tabs.length > 0) {
        await chrome.tabs.update(tabs[0].id, { active: true });
        return;
      }
      await chrome.tabs.create({ url: appUrl });
    } else {
      window.open(appUrl, '_blank');
    }
  }

  $('sp-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sp-tab]');
    if (btn) switchTab(btn.dataset.spTab);
  });

  if ($('sp-btn-refresh')) $('sp-btn-refresh').addEventListener('click', () => { loadAllData(); showToast('Dati aggiornati.'); });
  if ($('sp-btn-open-full')) $('sp-btn-open-full').addEventListener('click', openFullStudio);

  let searchT = null;
  $('sp-search').addEventListener('input', () => {
    if (searchT) clearTimeout(searchT);
    searchT = setTimeout(renderCatalogTab, 90);
  });

  if ($('sp-btn-capture-tab')) $('sp-btn-capture-tab').addEventListener('click', captureActiveTabToFilamentForm);
  let smdbT = null;
  $('sp-smdb-input').addEventListener('input', () => {
    if (smdbT) clearTimeout(smdbT);
    smdbT = setTimeout(renderSpoolmanSideResults, 70);
  });

  $('sp-grade-picker').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-grade]');
    if (!b) return;
    spState.selectedGrade = b.dataset.grade || '';
    $('sp-grade-picker').querySelectorAll('.sp-grade-btn').forEach((x) => {
      x.classList.toggle('active', x === b);
    });
  });

  $('sp-fil-form').addEventListener('submit', saveSideFilament);

  $('sp-lock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = $('sp-lock-pin').value.trim();
    const h = await Platform.sha256(pin);
    if (h === spState.settings.pinHash) {
      await setSessionUnlocked(true);
      $('sp-lock-err').classList.add('hidden');
      $('sp-lock-pin').value = '';
      $('sp-lock').classList.add('hidden');
      notifyCrossTab('unlock');
    } else {
      $('sp-lock-err').classList.remove('hidden');
    }
  });

  if (bc) {
    bc.onmessage = (ev) => {
      if (ev && ev.data && ev.data.type === 'pv-data-changed') {
        loadAllData();
      }
    };
  }
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes.filaments_v1 || changes.printQueue_v1 || changes.printers_v1 || changes.settings)) {
        loadAllData();
      } else if (area === 'session' && changes.pv_unlocked) {
        checkLockGate();
      }
    });
  }

  // API minima per la PWA (mobile.js)
  window.PVPanel = {
    reload: loadAllData,
    toast: showToast,
    state: spState,
    switchTab,
    applyCapturedProduct,
    renderCatalog: renderCatalogTab
  };

  loadAllData();
})();
