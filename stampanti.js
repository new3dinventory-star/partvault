/*
 * PartVault Studio — parco macchine: profili, piatto di stampa, manutenzione, scheda della stampante.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, closeModal, formatMoney, markPendingSync, markSelfStorageWrite, openModal, randomFileId, showConfirm, showToast
  } = A;

  // ---------- Multi-Printer Profiles, Build Plate Presets & Fit Check Engine ----------
  const PRINTER_BED_PRESETS = [
    // Camera Chiusa (CoreXY / Enclosed)
    { key: 'bambu-x1c', group: 'Camera Chiusa', name: 'Bambu Lab X1C / X1E / P1S', x: 256, y: 256, z: 256, label: 'Bambu Lab X1C / X1E / P1S (256 × 256 × 256 mm)' },
    { key: 'bambu-h2d', group: 'Camera Chiusa', name: 'Bambu Lab H2D', x: 350, y: 320, z: 325, label: 'Bambu Lab H2D (350 × 320 × 325 mm)' },
    { key: 'prusa-core-one', group: 'Camera Chiusa', name: 'Prusa CORE One', x: 250, y: 220, z: 270, label: 'Prusa CORE One (250 × 220 × 270 mm)' },
    { key: 'creality-k1', group: 'Camera Chiusa', name: 'Creality K1 / K1C', x: 220, y: 220, z: 250, label: 'Creality K1 / K1C (220 × 220 × 250 mm)' },
    { key: 'creality-k1-max', group: 'Camera Chiusa', name: 'Creality K1 Max', x: 300, y: 300, z: 300, label: 'Creality K1 Max (300 × 300 × 300 mm)' },
    { key: 'creality-k2-plus', group: 'Camera Chiusa', name: 'Creality K2 Plus', x: 350, y: 350, z: 350, label: 'Creality K2 Plus (350 × 350 × 350 mm)' },
    { key: 'qidi-q1-pro', group: 'Camera Chiusa', name: 'QIDI Q1 Pro', x: 245, y: 245, z: 240, label: 'QIDI Q1 Pro (245 × 245 × 240 mm)' },
    { key: 'qidi-plus4', group: 'Camera Chiusa', name: 'QIDI Plus4', x: 305, y: 305, z: 280, label: 'QIDI Plus4 (305 × 305 × 280 mm)' },
    { key: 'qidi-xmax3', group: 'Camera Chiusa', name: 'QIDI X-Max 3', x: 325, y: 325, z: 315, label: 'QIDI X-Max 3 (325 × 325 × 315 mm)' },
    { key: 'elegoo-centauri', group: 'Camera Chiusa', name: 'Elegoo Centauri Carbon', x: 256, y: 256, z: 256, label: 'Elegoo Centauri Carbon (256 × 256 × 256 mm)' },
    { key: 'anycubic-kobra-s1', group: 'Camera Chiusa', name: 'Anycubic Kobra S1', x: 250, y: 250, z: 250, label: 'Anycubic Kobra S1 (250 × 250 × 250 mm)' },
    { key: 'flashforge-5m-pro', group: 'Camera Chiusa', name: 'Flashforge Adventurer 5M Pro', x: 220, y: 220, z: 220, label: 'Flashforge Adventurer 5M Pro (220 × 220 × 220 mm)' },
    { key: 'voron-250', group: 'Camera Chiusa', name: 'Voron 2.4 / Trident 250', x: 250, y: 250, z: 250, label: 'Voron 2.4 / Trident 250 (250 × 250 × 250 mm)' },
    { key: 'voron-300', group: 'Camera Chiusa', name: 'Voron 2.4 / Trident 300', x: 300, y: 300, z: 300, label: 'Voron 2.4 / Trident 300 (300 × 300 × 300 mm)' },
    { key: 'voron-350', group: 'Camera Chiusa', name: 'Voron 2.4 / Trident 350', x: 350, y: 350, z: 350, label: 'Voron 2.4 / Trident 350 (350 × 350 × 350 mm)' },
    // Camera Aperta (Bedslinger / Cantilever)
    { key: 'bambu-a1', group: 'Camera Aperta', name: 'Bambu Lab A1 / P1P', x: 256, y: 256, z: 256, label: 'Bambu Lab A1 / P1P (256 × 256 × 256 mm)' },
    { key: 'bambu-a1-mini', group: 'Camera Aperta', name: 'Bambu Lab A1 mini', x: 180, y: 180, z: 180, label: 'Bambu Lab A1 mini (180 × 180 × 180 mm)' },
    { key: 'prusa-mk4', group: 'Camera Aperta', name: 'Prusa MK4 / MK4S / MK3S+', x: 250, y: 210, z: 220, label: 'Prusa MK4 / MK4S / MK3S+ (250 × 210 × 220 mm)' },
    { key: 'prusa-mini', group: 'Camera Aperta', name: 'Prusa MINI+', x: 180, y: 180, z: 180, label: 'Prusa MINI+ (180 × 180 × 180 mm)' },
    { key: 'ender3-v3', group: 'Camera Aperta', name: 'Creality Ender 3 V3 / KE / SE', x: 220, y: 220, z: 250, label: 'Creality Ender 3 V3 / KE / SE (220 × 220 × 250 mm)' },
    { key: 'ender3-s1', group: 'Camera Aperta', name: 'Creality Ender 3 S1 / Pro', x: 220, y: 220, z: 270, label: 'Creality Ender 3 S1 / Pro (220 × 220 × 270 mm)' },
    { key: 'neptune-4', group: 'Camera Aperta', name: 'Elegoo Neptune 4 / 4 Pro', x: 225, y: 225, z: 265, label: 'Elegoo Neptune 4 / 4 Pro (225 × 225 × 265 mm)' },
    { key: 'kobra-3', group: 'Camera Aperta', name: 'Anycubic Kobra 2 / Kobra 3', x: 250, y: 250, z: 260, label: 'Anycubic Kobra 2 / Kobra 3 (250 × 250 × 260 mm)' },
    { key: 'sovol-sv06', group: 'Camera Aperta', name: 'Sovol SV06 / SV07', x: 220, y: 220, z: 250, label: 'Sovol SV06 / SV07 (220 × 220 × 250 mm)' },
    { key: 'artillery-x3', group: 'Camera Aperta', name: 'Artillery Sidewinder X3 Pro', x: 240, y: 240, z: 260, label: 'Artillery Sidewinder X3 Pro (240 × 240 × 260 mm)' },
    // Formato XL / Grande Formato
    { key: 'prusa-xl', group: 'Formato XL / Grande Formato', name: 'Prusa XL', x: 360, y: 360, z: 360, label: 'Prusa XL (360 × 360 × 360 mm)' },
    { key: 'neptune-4-plus', group: 'Formato XL / Grande Formato', name: 'Elegoo Neptune 4 Plus', x: 320, y: 320, z: 385, label: 'Elegoo Neptune 4 Plus (320 × 320 × 385 mm)' },
    { key: 'neptune-4-max', group: 'Formato XL / Grande Formato', name: 'Elegoo Neptune 4 Max', x: 420, y: 420, z: 480, label: 'Elegoo Neptune 4 Max (420 × 420 × 480 mm)' },
    { key: 'kobra-max', group: 'Formato XL / Grande Formato', name: 'Anycubic Kobra 2 Max / 3 Max', x: 420, y: 420, z: 500, label: 'Anycubic Kobra 2 Max / 3 Max (420 × 420 × 500 mm)' },
    { key: 'creality-cr10', group: 'Formato XL / Grande Formato', name: 'Creality CR-10 / Ender 3 Max', x: 300, y: 300, z: 320, label: 'Creality CR-10 / Ender 3 Max (300 × 300 × 320 mm)' },
    { key: 'creality-crm4', group: 'Formato XL / Grande Formato', name: 'Creality CR-M4', x: 450, y: 450, z: 470, label: 'Creality CR-M4 (450 × 450 × 470 mm)' },
    { key: 'sovol-sv08', group: 'Formato XL / Grande Formato', name: 'Sovol SV08', x: 350, y: 350, z: 345, label: 'Sovol SV08 (350 × 350 × 345 mm)' },
    { key: 'artillery-x4-plus', group: 'Formato XL / Grande Formato', name: 'Artillery Sidewinder X4 Plus', x: 300, y: 300, z: 400, label: 'Artillery Sidewinder X4 Plus (300 × 300 × 400 mm)' },
    { key: 'ratrig-400', group: 'Formato XL / Grande Formato', name: 'RatRig V-Core 4 400', x: 400, y: 400, z: 400, label: 'RatRig V-Core 4 400 (400 × 400 × 400 mm)' },
    { key: 'ratrig-500', group: 'Formato XL / Grande Formato', name: 'RatRig V-Core 4 500', x: 500, y: 500, z: 500, label: 'RatRig V-Core 4 500 (500 × 500 × 500 mm)' }
  ];

  function populatePrinterPresetSelect(sel, { includeCustom = true, valuePrefix = '', placeholder = '— Seleziona stampante (opzionale) —' } = {}) {
    if (!sel) return;
    sel.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder;
    sel.appendChild(ph);

    const groups = new Map();
    for (const p of PRINTER_BED_PRESETS) {
      const g = p.group || 'Standard';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(p);
    }
    for (const [gName, list] of groups.entries()) {
      const og = document.createElement('optgroup');
      og.label = gName;
      for (const p of list) {
        const opt = document.createElement('option');
        opt.value = valuePrefix + p.key;
        opt.textContent = p.label;
        og.appendChild(opt);
      }
      sel.appendChild(og);
    }
    if (includeCustom) {
      const oc = document.createElement('option');
      oc.value = 'custom';
      oc.textContent = 'Personalizzato (inserisci X × Y × Z mm)';
      sel.appendChild(oc);
    }
    sel.value = '';
  }

  function inferPrinterBedFromName(name) {
    const n = String(name || '').toLowerCase();
    if (/a1\s*mini|prusa\s*mini|\bmini\b/.test(n)) return { bedX: 180, bedY: 180, bedZ: 180 };
    if (/mk4|mk3|prusa/.test(n) && !/xl/.test(n)) return { bedX: 250, bedY: 210, bedZ: 220 };
    if (/prusa\s*xl|360/.test(n)) return { bedX: 360, bedY: 360, bedZ: 360 };
    if (/h2d|350|voron.*350/.test(n)) return { bedX: 350, bedY: 350, bedZ: 350 };
    if (/k1\s*max|300|cr-10|sidewinder/.test(n)) return { bedX: 300, bedY: 300, bedZ: 300 };
    if (/ender|k1\b|kobra|220/.test(n)) return { bedX: 220, bedY: 220, bedZ: 250 };
    return { bedX: 256, bedY: 256, bedZ: 256 };
  }

  function normalizePrinterBed(pr) {
    if (!pr) return { x: 256, y: 256, z: 256 };
    const inf = inferPrinterBedFromName(pr.name);
    const x = Math.max(50, Math.round(Number(pr.bedX) || inf.bedX));
    const y = Math.max(50, Math.round(Number(pr.bedY) || inf.bedY));
    const z = Math.max(50, Math.round(Number(pr.bedZ) || inf.bedZ));
    return { x, y, z };
  }

  function formatPrinterBed(pr, compact = false) {
    const b = normalizePrinterBed(pr);
    return compact ? `${b.x}×${b.y}×${b.z} mm` : `${b.x} × ${b.y} × ${b.z} mm`;
  }

  function findBedPresetKey(x, y, z) {
    const hit = PRINTER_BED_PRESETS.find((p) => p.x === Number(x) && p.y === Number(y) && p.z === Number(z));
    return hit ? hit.key : 'custom';
  }

  function parseDimensionsString(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const nums = (s.match(/\d+(?:[.,]\d+)?/g) || [])
      .map((n) => parseFloat(n.replace(',', '.')))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length >= 3) {
      return { x: nums[0], y: nums[1], z: nums[2] };
    }
    if (nums.length === 2 && /[øØ]|diam/i.test(s)) {
      return { x: nums[0], y: nums[0], z: nums[1] };
    }
    if (nums.length === 2) {
      return { x: nums[0], y: nums[1], z: 0 };
    }
    return null;
  }

  function checkPartFitsPrinter(dims, pr) {
    if (!dims || !pr) return null;
    const b = normalizePrinterBed(pr);
    const fitNormal = dims.x <= b.x + 0.25 && dims.y <= b.y + 0.25;
    const fitRot = dims.y <= b.x + 0.25 && dims.x <= b.y + 0.25;
    const fitXY = fitNormal || fitRot;
    const fitZ = !dims.z || dims.z <= b.z + 0.25;
    return { fits: fitXY && fitZ, fitXY, fitZ, rotated: !fitNormal && fitRot, bed: b };
  }

  function renderBedFitBadge(el, dims, printerId) {
    if (!el) return;
    const pr = findPrinterById(printerId);
    if (!pr) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    const bedTxt = formatPrinterBed(pr, true);
    if (!dims) {
      el.className = 'bed-fit-badge is-info';
      el.textContent = `Piatto ${pr.name}: ${bedTxt}`;
      el.classList.remove('hidden');
      return;
    }
    const chk = checkPartFitsPrinter(dims, pr);
    const partTxt = dims.z > 0 ? `${dims.x}×${dims.y}×${dims.z} mm` : `${dims.x}×${dims.y} mm`;
    if (chk.fits) {
      el.className = 'bed-fit-badge is-ok';
      el.textContent = chk.rotated
        ? `✓ Entra sul piatto ${pr.name} (${bedTxt}, ruotato 90°)`
        : `✓ Entra sul piatto ${pr.name} (${bedTxt})`;
    } else {
      const alts = getActivePrinters()
        .filter((other) => other.id !== pr.id)
        .filter((other) => {
          const r = checkPartFitsPrinter(dims, other);
          return r && r.fits;
        })
        .map((other) => `${other.name} (${formatPrinterBed(other, true)})`);
      const reason = !chk.fitZ && chk.fitXY ? 'supera altezza Z' : !chk.fitZ ? 'fuori X/Y e Z' : 'fuori area X/Y';
      const altHint = alts.length > 0 ? ` · Compatibile con: ${alts.slice(0, 2).join(', ')}` : '';
      el.className = 'bed-fit-badge is-err';
      el.textContent = `⚠ Fuori piatto ${pr.name} (${bedTxt} · pezzo ${partTxt}, ${reason})${altHint}`;
    }
    el.classList.remove('hidden');
  }

  function createDefaultPrinters() {
    const now = '1970-01-01T00:00:00.000Z';
    return [
      { id: 'prn_bambu_x1c', name: 'Bambu Lab X1C', watts: 160, wearCost: 1.20, bedX: 256, bedY: 256, bedZ: 256, totalPrintMinutes: 0, maintenanceIntervalHours: 300, lastMaintenanceMinutes: 0, isDefault: true, deleted: false, updatedAt: now },
      { id: 'prn_bambu_a1m', name: 'Bambu Lab A1 mini', watts: 110, wearCost: 0.90, bedX: 180, bedY: 180, bedZ: 180, totalPrintMinutes: 0, maintenanceIntervalHours: 250, lastMaintenanceMinutes: 0, isDefault: false, deleted: false, updatedAt: now },
      { id: 'prn_prusa_mk4', name: 'Prusa MK4', watts: 130, wearCost: 1.10, bedX: 250, bedY: 210, bedZ: 220, totalPrintMinutes: 0, maintenanceIntervalHours: 300, lastMaintenanceMinutes: 0, isDefault: false, deleted: false, updatedAt: now }
    ];
  }

  function getPrinterMaintenanceInfo(pr) {
    const totalMins = Math.max(0, Number(pr && pr.totalPrintMinutes) || 0);
    const lastMins = Math.max(0, Number(pr && pr.lastMaintenanceMinutes) || 0);
    const intervalHours = Math.max(0, Number(pr && pr.maintenanceIntervalHours) || 0);
    const sinceMins = Math.max(0, totalMins - lastMins);
    const sinceHours = Math.round((sinceMins / 60) * 10) / 10;
    const totalHours = Math.round((totalMins / 60) * 10) / 10;
    const pct = intervalHours > 0 ? Math.min(100, Math.round((sinceHours / intervalHours) * 100)) : 0;
    const due = intervalHours > 0 && sinceHours >= intervalHours;
    const soon = intervalHours > 0 && !due && sinceHours >= intervalHours * 0.85;
    return { totalMins, lastMins, intervalHours, sinceHours, totalHours, pct, due, soon };
  }

  function renderMaintenanceBanner() {
    const banner = $('maint-reminder-banner');
    if (!banner) return;
    if (state.clientMode || state.maintBannerDismissed) {
      banner.classList.add('hidden');
      return;
    }
    const duePrinters = getActivePrinters()
      .map((pr) => ({ pr, info: getPrinterMaintenanceInfo(pr) }))
      .filter((x) => x.info.due);

    if (duePrinters.length === 0) {
      banner.classList.add('hidden');
      return;
    }
    const summary = duePrinters
      .map((x) => `${x.pr.name} (${x.info.sinceHours} / ${x.info.intervalHours} h)`)
      .join(' · ');
    $('maint-banner-text').textContent = `Promemoria manutenzione ugello / cinghie: ${summary}`;
    banner.classList.remove('hidden');
  }

  function getActivePrinters() {
    return (state.printers || []).filter((p) => p && !p.deleted);
  }

  function findPrinterById(prnId) {
    if (!prnId) return null;
    return getActivePrinters().find((p) => p.id === prnId) || null;
  }

  function getDefaultPrinter() {
    const active = getActivePrinters();
    return active.find((p) => p.isDefault) || active[0] || null;
  }

  async function loadPrinters() {
    const saved = await Platform.getStorage('printers_v1', null);
    if (Array.isArray(saved) && saved.length > 0) {
      for (const pr of saved) {
        if (!pr) continue;
        if (pr.totalPrintMinutes === undefined) pr.totalPrintMinutes = 0;
        if (pr.lastMaintenanceMinutes === undefined) pr.lastMaintenanceMinutes = 0;
        if (pr.maintenanceIntervalHours === undefined) pr.maintenanceIntervalHours = 300;
        if (!pr.bedX || !pr.bedY || !pr.bedZ) {
          const infBed = inferPrinterBedFromName(pr.name);
          pr.bedX = pr.bedX || infBed.bedX;
          pr.bedY = pr.bedY || infBed.bedY;
          pr.bedZ = pr.bedZ || infBed.bedZ;
        }
      }
      state.printers = saved;
    } else {
      state.printers = createDefaultPrinters();
      await Platform.setStorage('printers_v1', state.printers);
    }
  }

  async function savePrintersToStorage(triggerSync = true) {
    markSelfStorageWrite();
    await Platform.setStorage('printers_v1', state.printers);
    refreshPrinterPickerOptions();
    renderPrintersSettingsList();
    renderMaintenanceBanner();
    if (triggerSync) await markPendingSync();
  }

  function refreshPrinterPickerOptions(selectedEditorId = null) {
    const active = getActivePrinters();

    // 1. Part Editor Printer Select
    const edSel = $('f-printer-id');
    if (edSel) {
      const prev = selectedEditorId !== null ? selectedEditorId : edSel.value;
      edSel.innerHTML = '<option value="">— Profilo base Impostazioni —</option>';
      for (const pr of active) {
        const opt = document.createElement('option');
        opt.value = pr.id;
        opt.textContent = `${pr.name} (${formatPrinterBed(pr, true)} · ${pr.watts}W · Usura ${formatMoney(pr.wearCost)})${pr.isDefault ? ' [Predefinita]' : ''}`;
        edSel.appendChild(opt);
      }
      edSel.value = active.some((p) => p.id === prev) ? prev : '';
    }

    // 2. Job Queue Modal Printer Select
    const jqSel = $('jq-printer-id');
    if (jqSel) {
      const prevQ = jqSel.value;
      jqSel.innerHTML = '<option value="">— Qualsiasi stampante —</option>';
      for (const pr of active) {
        const opt = document.createElement('option');
        opt.value = pr.id;
        opt.textContent = `${pr.name} (${formatPrinterBed(pr, true)} · ${pr.watts}W)`;
        jqSel.appendChild(opt);
      }
      jqSel.value = active.some((p) => p.id === prevQ) ? prevQ : '';
    }

    // 2B. Viewer 3D Build Plate Select
    const v3dPlateSel = $('v3d-printer-plate');
    if (v3dPlateSel) {
      const prevP = v3dPlateSel.value;
      v3dPlateSel.innerHTML = '<option value="">Griglia libera (Auto)</option>';
      if (active.length > 0) {
        const grpPrn = document.createElement('optgroup');
        grpPrn.label = 'Le tue stampanti';
        for (const pr of active) {
          const opt = document.createElement('option');
          opt.value = 'prn:' + pr.id;
          opt.textContent = `${pr.name} (${formatPrinterBed(pr, true)})`;
          grpPrn.appendChild(opt);
        }
        v3dPlateSel.appendChild(grpPrn);
      }
      const stdGroups = new Map();
      for (const preset of PRINTER_BED_PRESETS) {
        const g = preset.group || 'Piatti standard';
        if (!stdGroups.has(g)) stdGroups.set(g, []);
        stdGroups.get(g).push(preset);
      }
      for (const [gName, list] of stdGroups.entries()) {
        const grp = document.createElement('optgroup');
        grp.label = gName;
        for (const preset of list) {
          const opt = document.createElement('option');
          opt.value = 'preset:' + preset.key;
          opt.textContent = preset.label;
          grp.appendChild(opt);
        }
        v3dPlateSel.appendChild(grp);
      }
      const hasPrev = Array.from(v3dPlateSel.options).some((o) => o.value === prevP);
      v3dPlateSel.value = hasPrev ? prevP : '';
    }

    // 3. Job Queue View Printer Filter
    const qfSel = $('queue-printer-filter');
    if (qfSel) {
      const prevF = state.queuePrinterFilter;
      qfSel.innerHTML = '<option value="">Tutte le stampanti</option>';
      for (const pr of active) {
        const opt = document.createElement('option');
        opt.value = pr.id;
        opt.textContent = pr.name;
        qfSel.appendChild(opt);
      }
      qfSel.value = active.some((p) => p.id === prevF) ? prevF : '';
      state.queuePrinterFilter = qfSel.value;
    }
  }

  function inferPrinterDefaultPowerAndWear(presetKey) {
    const k = String(presetKey || '').toLowerCase();
    if (k.includes('a1-mini') || k.includes('a1m')) return { watts: 110, wear: 0.90 };
    if (k.includes('bambu-h2d') || k.includes('k2-plus') || k.includes('xmax3') || k.includes('plus4')) return { watts: 220, wear: 1.50 };
    if (k.includes('bambu')) return { watts: 160, wear: 1.20 };
    if (k.includes('prusa')) return { watts: 135, wear: 1.10 };
    return { watts: 150, wear: 1.15 };
  }

  function renderPrintersSettingsList() {
    const box = $('printers-settings-list');
    const sumEl = $('printers-fleet-summary');
    if (!box) return;
    const active = getActivePrinters();
    const mio = A.titolare(); // un Collaboratore le vede e segna la manutenzione
    box.innerHTML = '';

    // Fleet KPI summary bar
    if (sumEl) {
      const isDesk = !!(window.PVBambuBridge && window.PVBambuBridge.isDesktop());
      let connectedCnt = 0;
      let bambuCfgCnt = 0;
      let maintDueCnt = 0;
      let totalHoursAll = 0;
      for (const pr of active) {
        const mi = getPrinterMaintenanceInfo(pr);
        totalHoursAll += mi.totalHours;
        if (mi.due) maintDueCnt++;
        if (pr.bambuEnabled && pr.bambuIp && pr.bambuSerial) {
          bambuCfgCnt++;
          const sn = window.PVBambuBridge ? window.PVBambuBridge.getSnapshot(pr.id) : null;
          if (sn && sn.connected) connectedCnt++;
        }
      }
      const lanTxt = isDesk
        ? (bambuCfgCnt > 0 ? `<strong>${connectedCnt}</strong> di ${bambuCfgCnt} ${bambuCfgCnt === 1 ? 'collegata' : 'collegate'}` : '')
        : (bambuCfgCnt > 0 ? 'Il collegamento dal vivo funziona con l\'app per computer' : '');
      const maintTxt = maintDueCnt > 0
        ? `<strong class="sum-danger">${maintDueCnt === 1 ? 'Una manutenzione' : `${maintDueCnt} manutenzioni`} da fare</strong>`
        : 'Manutenzione a posto';

      sumEl.innerHTML = `
        <span class="prn-sum-pill"><strong>${active.length}</strong> ${active.length === 1 ? 'stampante' : 'stampanti'}</span>
        ${lanTxt ? `<span class="prn-sum-pill">${lanTxt}</span>` : ''}
        <span class="prn-sum-pill"><strong>${Math.round(totalHoursAll)} h</strong> stampate</span>
        <span class="prn-sum-pill">${maintTxt}</span>`;
    }

    if (active.length === 0) {
      box.innerHTML = `
        <div class="prn-empty-fleet">
          <strong>Nessuna stampante configurata</strong>
          <p>Con la tua stampante PartVault calcola tempi e costi, controlla che il pezzo stia sul piatto e, se è una Bambu Lab, la segue dal vivo.</p>
          ${mio ? '<button type="button" class="btn btn-primary btn-sm" id="btn-prn-empty-add">Aggiungi la stampante</button>' : ''}
        </div>`;
      const empBtn = $('btn-prn-empty-add');
      if (empBtn) empBtn.addEventListener('click', () => openPrinterModal(null, 'general'));
      return;
    }

    const isDesk = !!(window.PVBambuBridge && window.PVBambuBridge.isDesktop());

    for (const pr of active) {
      const mInfo = getPrinterMaintenanceInfo(pr);
      const bed = normalizePrinterBed(pr);
      const snap = window.PVBambuBridge ? window.PVBambuBridge.getSnapshot(pr.id) : null;
      const nozzle = pr.nozzleMm || '0.4';

      const card = document.createElement('article');
      card.className = 'prn-card' + (pr.isDefault ? ' is-default' : '') + (mInfo.due ? ' is-maint-due' : '');
      card.addEventListener('click', (ev) => {
        if (!mio || ev.target.closest('button, .pv-popover-anchor')) return;
        openPrinterModal(pr.id, 'general');
      });

      // Top row: Status dot + Name + Default badge + Live LAN badge
      const top = document.createElement('div');
      top.className = 'prn-card-top';

      const titleSide = document.createElement('div');
      titleSide.className = 'prn-card-title-side';

      const dot = document.createElement('span');
      dot.className = 'prn-status-dot';
      dot.dataset.bambuDot = pr.id;
      if (isDesk && snap && snap.connected) {
        const gs = String(snap.gcodeState || '').toUpperCase();
        dot.classList.add(gs === 'RUNNING' || gs === 'PREPARE' ? 'is-running' : gs === 'PAUSE' ? 'is-pause' : 'is-online');
      } else if (pr.bambuEnabled) {
        dot.classList.add('is-offline');
      }

      const nameEl = document.createElement('h4');
      nameEl.className = 'prn-card-name';
      nameEl.textContent = pr.name;

      titleSide.append(dot, nameEl);
      if (pr.isDefault) {
        const defTag = document.createElement('span');
        defTag.className = 'micro-tag sync-ok';
        defTag.textContent = 'Predefinita';
        titleSide.appendChild(defTag);
      }

      const lanBadge = document.createElement('span');
      lanBadge.className = 'pill-mini';
      lanBadge.dataset.bambuStatusBadge = pr.id;
      if (isDesk) {
        if (snap && snap.connected) { lanBadge.textContent = snap.statusText || 'Collegata'; lanBadge.className = 'pill-mini pill-ok'; }
        else if (pr.bambuEnabled) { lanBadge.textContent = (snap && snap.lastError) || 'In attesa'; lanBadge.className = 'pill-mini pill-warn'; }
        else { lanBadge.textContent = ''; }
      } else {
        lanBadge.textContent = pr.bambuEnabled ? 'Dal vivo sul computer' : '';
      }

      top.append(titleSide, lanBadge);

      // Specs chips row
      const specs = document.createElement('div');
      specs.className = 'prn-card-specs';
      const addSpec = (txt, cls = '') => {
        const s = document.createElement('span');
        s.className = 'q-chip' + (cls ? ' ' + cls : '');
        s.textContent = txt;
        specs.appendChild(s);
      };
      addSpec(`${bed.x}×${bed.y}×${bed.z} mm`);
      addSpec(`Ø ${nozzle} mm`);
      addSpec(`${pr.watts} W`);
      addSpec(`Usura ${formatMoney(pr.wearCost)}`);
      if (pr.bambuEnabled && pr.bambuIp) addSpec(`IP ${pr.bambuIp}`, 'q-chip-client');

      // Maintenance progress block
      const maintBox = document.createElement('div');
      maintBox.className = 'prn-card-maint';

      const mTop = document.createElement('div');
      mTop.className = 'prn-card-maint-top';
      const mLbl = document.createElement('span');
      mLbl.className = 'prn-maint-lbl' + (mInfo.due ? ' is-due' : mInfo.soon ? ' is-soon' : '');
      mLbl.textContent = mInfo.intervalHours > 0
        ? (mInfo.due
          ? `Manutenzione da fare: ${mInfo.sinceHours} h su ${mInfo.intervalHours}`
          : `Manutenzione: ${mInfo.sinceHours} h su ${mInfo.intervalHours}`)
        : `Nessun promemoria, ${mInfo.totalHours} h in tutto`;

      mTop.appendChild(mLbl);
      if (mInfo.sinceHours > 0) {
        const bQuickReset = document.createElement('button');
        bQuickReset.type = 'button';
        bQuickReset.className = 'btn btn-xs btn-ghost prn-reset-btn';
        bQuickReset.textContent = 'Fatta';
        bQuickReset.title = 'Segna la manutenzione come fatta e riparti da zero';
        bQuickReset.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          await resetPrinterMaintenance(pr.id);
        });
        mTop.appendChild(bQuickReset);
      }

      maintBox.appendChild(mTop);
      if (mInfo.intervalHours > 0) {
        const track = document.createElement('div');
        track.className = 'printer-maint-track';
        track.style.width = '100%';
        const fill = document.createElement('div');
        fill.className = 'printer-maint-fill' + (mInfo.due ? ' due' : mInfo.soon ? ' soon' : '');
        fill.style.width = `${mInfo.pct}%`;
        track.appendChild(fill);
        maintBox.appendChild(track);
      }

      // Optional notes line
      let noteEl = null;
      if (pr.notes) {
        noteEl = document.createElement('div');
        noteEl.className = 'q2-note';
        noteEl.textContent = pr.notes;
      }

      // Card Footer (Rule of 2+1)
      const foot = document.createElement('div');
      foot.className = 'prn-card-foot';

      const bCfg = document.createElement('button');
      bCfg.type = 'button';
      bCfg.className = 'btn btn-xs';
      bCfg.textContent = 'Configura';
      bCfg.addEventListener('click', (ev) => { ev.stopPropagation(); openPrinterModal(pr.id, 'general'); });

      const bLan = document.createElement('button');
      bLan.type = 'button';
      bLan.className = 'btn btn-xs';
      bLan.textContent = pr.bambuEnabled ? 'Collegamento' : 'Collega';
      bLan.addEventListener('click', (ev) => { ev.stopPropagation(); openPrinterModal(pr.id, 'bambu'); });

      // ⋯ Popover Menu
      const pop = document.createElement('div');
      pop.className = 'pv-popover-anchor q-card-more';
      const bMore = document.createElement('button');
      bMore.type = 'button';
      bMore.className = 'btn btn-xs pv-more-trigger q-more-btn';
      bMore.textContent = '⋯';
      const menu = document.createElement('div');
      menu.className = 'pv-popover-menu hidden';

      const addMenuItem = (txt, fn, cls = '') => {
        const it = document.createElement('button');
        it.type = 'button';
        it.className = 'pv-popover-item' + (cls ? ' ' + cls : '');
        it.textContent = txt;
        it.addEventListener('click', (ev) => {
          ev.stopPropagation();
          menu.classList.add('hidden');
          card.classList.remove('is-popover-open');
          fn();
        });
        menu.appendChild(it);
      };

      if (mio && !pr.isDefault) {
        addMenuItem('Imposta come predefinita', async () => {
          const now = new Date().toISOString();
          state.printers.forEach((x) => { if (x && !x.deleted) { x.isDefault = (x.id === pr.id); x.updatedAt = now; } });
          await savePrintersToStorage(true);
          showToast(`"${pr.name}" impostata come stampante predefinita.`, 'success');
        });
      }
      if (mio) addMenuItem('Manutenzione & ore', () => openPrinterModal(pr.id, 'maint'));
      if (isDesk && pr.bambuEnabled) {
        addMenuItem('Ricollega', async () => {
          await window.PVBambuBridge.reconnectPrinter(pr.id);
          showToast(`Ricollego ${pr.name}…`, 'info');
        });
      }
      if (mio) addMenuItem('Duplica profilo', async () => {
        const now = new Date().toISOString();
        const copy = Object.assign({}, pr, {
          id: randomFileId('prn'),
          name: `${pr.name} (Copia)`,
          isDefault: false,
          bambuEnabled: false,
          bambuIp: '',
          bambuSerial: '',
          totalPrintMinutes: 0,
          lastMaintenanceMinutes: 0,
          updatedAt: now
        });
        state.printers.push(copy);
        await savePrintersToStorage(true);
        showToast(`Profilo "${copy.name}" duplicato.`, 'success');
      });
      if (mio) addMenuItem('Elimina stampante', () => deletePrinterById(pr.id), 'is-danger');

      bMore.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const willOpen = menu.classList.contains('hidden');
        document.querySelectorAll('.pv-popover-menu:not(.hidden)').forEach((m) => m.classList.add('hidden'));
        document.querySelectorAll('.is-popover-open').forEach((el) => el.classList.remove('is-popover-open'));
        if (willOpen) {
          menu.classList.remove('hidden');
          card.classList.add('is-popover-open');
        }
      });

      pop.append(bMore, menu);
      bMore.setAttribute('aria-label', `Altre azioni su ${pr.name}`);
      foot.append(...(mio ? [bCfg] : []), ...(mio || pr.bambuEnabled ? [bLan] : []), ...(menu.children.length ? [pop] : []));

      card.append(top, specs, maintBox);
      if (noteEl) card.appendChild(noteEl);
      if (foot.children.length) card.appendChild(foot);
      box.appendChild(card);
    }
  }

  async function resetPrinterMaintenance(prnId) {
    const pr = findPrinterById(prnId);
    if (!pr) return;
    const now = new Date().toISOString();
    pr.lastMaintenanceMinutes = Number(pr.totalPrintMinutes) || 0;
    pr.lastMaintenanceDate = now.slice(0, 10);
    pr.updatedAt = now;
    state.maintBannerDismissed = false;
    await savePrintersToStorage(true);
    if (state.editingPrinterId === prnId) refreshPrinterModalMaintPreview(pr);
    showToast(`Manutenzione registrata per "${pr.name}". Contatore azzerato!`, 'success');
  }

  async function deletePrinterById(prnId) {
    const pr = findPrinterById(prnId);
    if (!pr) return;
    const ok = await showConfirm({
      title: `Elimina stampante "${pr.name}"`,
      message: 'Rimuovere questo profilo stampante? Le schede già salvate mantengono i propri costi.',
      okText: 'Elimina',
      danger: true
    });
    if (!ok) return;
    pr.deleted = true;
    pr.isDefault = false;
    pr.updatedAt = new Date().toISOString();
    const rem = getActivePrinters();
    if (rem.length > 0 && !rem.some((x) => x.isDefault)) rem[0].isDefault = true;
    if (state.editingPrinterId === prnId) closeModal('printer-modal');
    await savePrintersToStorage(true);
    if (window.PVBambuBridge && window.PVBambuBridge.isDesktop()) {
      window.PVBambuBridge.syncPrintersToBackend();
    }
    showToast(`Profilo "${pr.name}" eliminato.`, 'info');
  }

  function switchPrinterModalTab(tabName) {
    const t = ['general', 'maint', 'bambu'].includes(tabName) ? tabName : 'general';
    if ($('prnm-tabs')) {
      $('prnm-tabs').querySelectorAll('[data-pmtab]').forEach((b) => {
        const act = b.dataset.pmtab === t;
        b.classList.toggle('active', act);
        b.setAttribute('aria-selected', act ? 'true' : 'false');
      });
    }
    document.querySelectorAll('#printer-form [data-pmpane]').forEach((p) => {
      p.classList.toggle('hidden', p.dataset.pmpane !== t);
    });
  }

  function refreshPrinterModalMaintPreview(pr) {
    const interval = Math.max(0, parseInt(($('pm-maint-interval') && $('pm-maint-interval').value) || '0', 10) || 0);
    const since = Math.max(0, parseFloat(($('pm-maint-since') && $('pm-maint-since').value) || '0') || 0);
    const totalH = pr ? getPrinterMaintenanceInfo(pr).totalHours : since;
    const pct = interval > 0 ? Math.min(100, Math.round((since / interval) * 100)) : 0;
    const due = interval > 0 && since >= interval;
    const soon = interval > 0 && !due && since >= interval * 0.85;

    const pill = $('pm-maint-status-pill');
    if (pill) {
      pill.className = 'maint-pill ' + (due ? 'due' : soon ? 'soon' : 'ok');
      pill.textContent = interval > 0
        ? (due ? `Manutenzione richiesta (${since} / ${interval} h)` : `${since} / ${interval} h dal tagliando`)
        : 'Promemoria disattivato';
    }
    if ($('pm-maint-total-lbl')) $('pm-maint-total-lbl').textContent = `${totalH} h totali`;
    if ($('pm-maint-bar')) {
      $('pm-maint-bar').style.width = `${pct}%`;
      $('pm-maint-bar').className = 'printer-maint-fill' + (due ? ' due' : soon ? ' soon' : '');
    }
    if ($('pm-maint-last-date')) {
      $('pm-maint-last-date').textContent = (pr && pr.lastMaintenanceDate)
        ? `Ultimo tagliando: ${pr.lastMaintenanceDate}`
        : 'Nessun tagliando registrato';
    }
  }

  function openPrinterModal(prnId = null, initialTab = 'general') {
    const pr = prnId ? findPrinterById(prnId) : null;
    // Un Collaboratore può solo mettere il codice di accesso, che resta sul suo computer
    const mio = A.titolare();
    if (!mio && !(pr && pr.bambuEnabled)) { showToast('Le stampanti le configura un dispositivo Titolare.', 'info'); return; }
    if (!mio) initialTab = 'bambu';
    state.editingPrinterId = prnId || null;
    $('prnm-tabs').parentElement.classList.toggle('hidden', !mio);
    $('printer-form').querySelectorAll('.prnm-tab-pane :is(input, select, textarea, button)').forEach((x) => { x.disabled = !mio && !['pm-bambu-code', 'btn-pm-test-lan'].includes(x.id); });

    if ($('pm-bed-preset') && $('pm-bed-preset').options.length <= 1) {
      populatePrinterPresetSelect($('pm-bed-preset'), { includeCustom: true, placeholder: '— Seleziona modello stampante (opzionale) —' });
    }

    if (!pr) {
      $('prnm-title').textContent = 'Nuova Stampante';
      $('prnm-default-pill').classList.add('hidden');
      $('btn-pm-delete').classList.add('hidden');
      $('btn-pm-save').textContent = 'Aggiungi stampante';
      if ($('pm-bed-preset')) $('pm-bed-preset').value = '';
      $('pm-name').value = '';
      $('pm-nozzle').value = '0.4';
      $('pm-watts').value = '150';
      $('pm-wear').value = '1.20';
      $('pm-bed-x').value = '256';
      $('pm-bed-y').value = '256';
      $('pm-bed-z').value = '256';
      $('pm-is-default').checked = getActivePrinters().length === 0;
      $('pm-notes').value = '';
      $('pm-maint-interval').value = '300';
      $('pm-maint-since').value = '0';
      document.querySelectorAll('#pm-maint-checklist input[type="checkbox"]').forEach((c) => { c.checked = false; });
      $('pm-bambu-enabled').checked = false;
      $('pm-bambu-ip').value = '';
      $('pm-bambu-serial').value = '';
      $('pm-bambu-code').value = '';
      $('pm-bambu-auto').checked = true;
      $('pm-bambu-stock').checked = true;
      if ($('pm-bambu-status-pill')) {
        $('pm-bambu-status-pill').dataset.bambuStatusBadge = '';
        $('pm-bambu-status-pill').className = 'pill-mini';
        $('pm-bambu-status-pill').textContent = 'Salva prima per collegare';
      }
      refreshPrinterModalMaintPreview(null);
    } else {
      const bed = normalizePrinterBed(pr);
      const mInfo = getPrinterMaintenanceInfo(pr);
      $('prnm-title').textContent = pr.name || 'Configura Stampante';
      $('prnm-default-pill').classList.toggle('hidden', !pr.isDefault);
      $('btn-pm-delete').classList.toggle('hidden', !mio);
      $('btn-pm-save').textContent = 'Salva modifiche';
      if ($('pm-bed-preset')) $('pm-bed-preset').value = findBedPresetKey(bed.x, bed.y, bed.z);
      $('pm-name').value = pr.name || '';
      $('pm-nozzle').value = String(pr.nozzleMm || '0.4');
      $('pm-watts').value = String(pr.watts ?? 150);
      $('pm-wear').value = String(pr.wearCost ?? 1.2);
      $('pm-bed-x').value = String(bed.x);
      $('pm-bed-y').value = String(bed.y);
      $('pm-bed-z').value = String(bed.z);
      $('pm-is-default').checked = !!pr.isDefault;
      $('pm-notes').value = pr.notes || '';
      $('pm-maint-interval').value = String(mInfo.intervalHours);
      $('pm-maint-since').value = String(Math.round(mInfo.sinceHours));
      const chkState = pr.maintChecklist || {};
      document.querySelectorAll('#pm-maint-checklist input[type="checkbox"]').forEach((c) => {
        c.checked = !!chkState[c.dataset.mchk];
      });
      $('pm-bambu-enabled').checked = !!pr.bambuEnabled;
      $('pm-bambu-ip').value = pr.bambuIp || '';
      $('pm-bambu-serial').value = pr.bambuSerial || '';
      $('pm-bambu-code').value = window.PVBambuBridge ? window.PVBambuBridge.getAccessCode(pr.id) : '';
      $('pm-bambu-auto').checked = pr.bambuAutoComplete !== false;
      $('pm-bambu-stock').checked = pr.bambuAutoToStock !== false;

      const sPill = $('pm-bambu-status-pill');
      if (sPill) {
        sPill.dataset.bambuStatusBadge = pr.id;
        const isDesk = !!(window.PVBambuBridge && window.PVBambuBridge.isDesktop());
        const sn = window.PVBambuBridge ? window.PVBambuBridge.getSnapshot(pr.id) : null;
        if (!isDesk) { sPill.className = 'pill-mini'; sPill.textContent = 'Attivo solo su App Desktop'; }
        else if (sn && sn.connected) { sPill.className = 'pill-mini pill-ok'; sPill.textContent = sn.statusText || 'Collegata'; }
        else if (pr.bambuEnabled) { sPill.className = 'pill-mini pill-warn'; sPill.textContent = (sn && sn.lastError) || 'In attesa'; }
        else { sPill.className = 'pill-mini'; sPill.textContent = 'Non collegata'; }
      }
      refreshPrinterModalMaintPreview(pr);
    }

    switchPrinterModalTab(initialTab);
    openModal('printer-modal');
    if (initialTab === 'general') setTimeout(() => { if ($('pm-name')) $('pm-name').focus(); }, 40);
  }

  async function savePrinterModalForm(e) {
    if (e) e.preventDefault();
    if (!A.titolare()) {
      const pr = findPrinterById(state.editingPrinterId);
      closeModal('printer-modal');
      if (!pr || !window.PVBambuBridge) return;
      window.PVBambuBridge.setAccessCode(pr.id, ($('pm-bambu-code').value || '').trim());
      if (window.PVBambuBridge.isDesktop()) await window.PVBambuBridge.syncPrintersToBackend();
      showToast('Codice salvato su questo dispositivo.', 'success');
      return;
    }
    const name = ($('pm-name').value || '').trim();
    const watts = parseFloat($('pm-watts').value);
    const wear = parseFloat($('pm-wear').value);
    if (!name || isNaN(watts) || watts < 0 || isNaN(wear) || wear < 0) {
      switchPrinterModalTab('general');
      showToast('Compila Nome, Potenza (W) e Usura (€/stampa) della stampante.', 'error');
      return;
    }

    const bedX = Math.max(50, Math.min(1500, Math.round(parseFloat($('pm-bed-x').value) || 256)));
    const bedY = Math.max(50, Math.min(1500, Math.round(parseFloat($('pm-bed-y').value) || 256)));
    const bedZ = Math.max(50, Math.min(1500, Math.round(parseFloat($('pm-bed-z').value) || 256)));
    const nozzleMm = ($('pm-nozzle') && $('pm-nozzle').value) || '0.4';
    const notes = ($('pm-notes') && $('pm-notes').value || '').trim();
    const makeDefault = !!($('pm-is-default') && $('pm-is-default').checked);

    const maintInterval = Math.max(0, parseInt($('pm-maint-interval').value || '0', 10) || 0);
    const maintSinceHours = Math.max(0, parseFloat($('pm-maint-since').value || '0') || 0);
    const maintChecklist = {};
    document.querySelectorAll('#pm-maint-checklist input[type="checkbox"]').forEach((c) => {
      if (c.dataset.mchk) maintChecklist[c.dataset.mchk] = !!c.checked;
    });

    const bambuEnabled = !!$('pm-bambu-enabled').checked;
    const bambuIp = ($('pm-bambu-ip').value || '').trim();
    const bambuSerial = ($('pm-bambu-serial').value || '').trim().toUpperCase();
    const bambuCode = ($('pm-bambu-code').value || '').trim();
    const bambuAutoComplete = !!$('pm-bambu-auto').checked;
    const bambuAutoToStock = !!$('pm-bambu-stock').checked;

    const now = new Date().toISOString();
    let savedId = state.editingPrinterId;

    if (makeDefault) {
      state.printers.forEach((x) => { if (x && !x.deleted) { x.isDefault = false; x.updatedAt = now; } });
    }

    if (savedId) {
      const pr = findPrinterById(savedId);
      if (pr) {
        pr.name = name;
        pr.watts = Math.round(watts);
        pr.wearCost = Number(wear.toFixed(2));
        pr.nozzleMm = nozzleMm;
        pr.notes = notes;
        pr.bedX = bedX;
        pr.bedY = bedY;
        pr.bedZ = bedZ;
        pr.maintenanceIntervalHours = maintInterval;
        pr.totalPrintMinutes = (Number(pr.lastMaintenanceMinutes) || 0) + Math.round(maintSinceHours * 60);
        pr.maintChecklist = maintChecklist;
        pr.bambuEnabled = bambuEnabled;
        pr.bambuIp = bambuIp;
        pr.bambuSerial = bambuSerial;
        pr.bambuAutoComplete = bambuAutoComplete;
        pr.bambuAutoToStock = bambuAutoToStock;
        pr.isDefault = makeDefault || (getActivePrinters().length === 1);
        pr.updatedAt = now;
      }
    } else {
      savedId = randomFileId('prn');
      const isFirst = getActivePrinters().length === 0;
      state.printers.push({
        id: savedId,
        name,
        watts: Math.round(watts),
        wearCost: Number(wear.toFixed(2)),
        nozzleMm,
        notes,
        bedX,
        bedY,
        bedZ,
        totalPrintMinutes: Math.round(maintSinceHours * 60),
        maintenanceIntervalHours: maintInterval,
        lastMaintenanceMinutes: 0,
        maintChecklist,
        bambuEnabled,
        bambuIp,
        bambuSerial,
        bambuAutoComplete,
        bambuAutoToStock,
        isDefault: makeDefault || isFirst,
        deleted: false,
        updatedAt: now
      });
    }

    // Ensure at least one default printer exists
    const activeAfter = getActivePrinters();
    if (activeAfter.length > 0 && !activeAfter.some((x) => x.isDefault)) {
      activeAfter[0].isDefault = true;
    }

    if (window.PVBambuBridge && savedId) {
      window.PVBambuBridge.setAccessCode(savedId, bambuCode);
    }

    state.maintBannerDismissed = false;
    await savePrintersToStorage(true);
    closeModal('printer-modal');

    if (window.PVBambuBridge && window.PVBambuBridge.isDesktop()) {
      await window.PVBambuBridge.syncPrintersToBackend();
    }
    showToast(`Stampante "${name}" salvata!`, 'success');
  }

  function eventiStampanti() {
    // Multi-Printer Fleet & 3-Tab Configuration Modal (v9.3.20)
    if ($('btn-add-printer')) {
      $('btn-add-printer').addEventListener('click', () => openPrinterModal(null, 'general'));
    }
    if ($('printer-form')) {
      $('printer-form').addEventListener('submit', savePrinterModalForm);
    }
    if ($('printer-modal')) {
      $('printer-modal').addEventListener('click', (e) => { if (e.target === $('printer-modal')) closeModal('printer-modal'); });
    }
    if ($('prnm-tabs')) {
      $('prnm-tabs').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-pmtab]');
        if (b) switchPrinterModalTab(b.dataset.pmtab);
      });
    }
    if ($('pm-bed-preset')) {
      populatePrinterPresetSelect($('pm-bed-preset'), { includeCustom: true, placeholder: '— Seleziona modello stampante (opzionale) —' });
      $('pm-bed-preset').addEventListener('change', (e) => {
        const ps = PRINTER_BED_PRESETS.find((p) => p.key === e.target.value);
        if (!ps) return;
        $('pm-bed-x').value = String(ps.x);
        $('pm-bed-y').value = String(ps.y);
        $('pm-bed-z').value = String(ps.z);
        if ($('pm-name') && !$('pm-name').value.trim()) $('pm-name').value = ps.name;
        if (!state.editingPrinterId) {
          const defPW = inferPrinterDefaultPowerAndWear(ps.key);
          $('pm-watts').value = String(defPW.watts);
          $('pm-wear').value = defPW.wear.toFixed(2);
        }
      });
      ['pm-bed-x', 'pm-bed-y', 'pm-bed-z'].forEach((id) => {
        const el = $(id);
        if (el) {
          el.addEventListener('input', () => {
            $('pm-bed-preset').value = findBedPresetKey($('pm-bed-x').value, $('pm-bed-y').value, $('pm-bed-z').value);
          });
        }
      });
    }
    if ($('pm-maint-presets')) {
      $('pm-maint-presets').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-mhours]');
        if (!b) return;
        $('pm-maint-interval').value = b.dataset.mhours;
        refreshPrinterModalMaintPreview(state.editingPrinterId ? findPrinterById(state.editingPrinterId) : null);
      });
    }
    ['pm-maint-interval', 'pm-maint-since'].forEach((id) => {
      if ($(id)) $(id).addEventListener('input', () => {
        refreshPrinterModalMaintPreview(state.editingPrinterId ? findPrinterById(state.editingPrinterId) : null);
      });
    });
    if ($('btn-pm-reset-maint')) {
      $('btn-pm-reset-maint').addEventListener('click', async () => {
        if (state.editingPrinterId) {
          await resetPrinterMaintenance(state.editingPrinterId);
          $('pm-maint-since').value = '0';
        } else {
          $('pm-maint-since').value = '0';
          refreshPrinterModalMaintPreview(null);
        }
      });
    }
    if ($('btn-pm-test-lan')) {
      $('btn-pm-test-lan').addEventListener('click', async () => {
        if (!window.PVBambuBridge || !window.PVBambuBridge.isDesktop()) {
          showToast("Il collegamento dal vivo funziona con l'app per computer.", "info");
          return;
        }
        if (!state.editingPrinterId) {
          showToast('Salva la stampante, poi si collega.', 'info');
          return;
        }
        await window.PVBambuBridge.reconnectPrinter(state.editingPrinterId);
        showToast('Ricollego…', 'info');
      });
    }
    if ($('btn-pm-delete')) {
      $('btn-pm-delete').addEventListener('click', () => {
        if (state.editingPrinterId) deletePrinterById(state.editingPrinterId);
      });
    }
  }

  // Per gli altri file
  Object.assign(A, {
    checkPartFitsPrinter, createDefaultPrinters, eventiStampanti, findPrinterById, formatPrinterBed, getActivePrinters, getDefaultPrinter,
    getPrinterMaintenanceInfo, loadPrinters, normalizePrinterBed, parseDimensionsString, PRINTER_BED_PRESETS, refreshPrinterPickerOptions,
    renderBedFitBadge, renderMaintenanceBanner, renderPrintersSettingsList, savePrintersToStorage
  });
})();
