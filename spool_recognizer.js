// PartVault Studio v9.3.13 — Riconosci Bobina AI Vision v3.1 (Full-Res Foto/Congela + 1024px 1D + MEDIA_RESOLUTION_HIGH + Foto-vs-Foto + Top-3)
// Fusione multi-segnale 100% client-side:
//  1) Lettore Barcode & QR live + Zoom Macro 1.8x + Decoder SKU Bambu Lab / Prusament
//  2) OCR Locale Offline sull'etichetta (binarizzazione adattiva + passata 0°/90° + Tesseract.js in cache)
//  3) Campionamento cromatico stabilizzato (media mobile CIE Lab + CIEDE2000 tollerante alle ombre kL=2.2)
//  4) Riduzione automatica peso colore quando il mirino è sull'etichetta bianca + Web NFC Android
window.PVSpoolRecognizer = (() => {
  const $ = (id) => document.getElementById(id);

  const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const IC = {
    torch: SVG('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'),
    freeze: SVG('<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>'),
    play: SVG('<polygon points="6 4 20 12 6 20 6 4"/>'),
    photo: SVG('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>'),
    wb: SVG('<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>'),
    nfc: SVG('<path d="M6 8.32a7.43 7.43 0 0 1 0 7.36"/><path d="M9.46 6.21a11.76 11.76 0 0 1 0 11.58"/><path d="M12.91 4.1a15.91 15.91 0 0 1 .01 15.8"/><path d="M16.37 2a20.16 20.16 0 0 1 0 20"/>'),
    mic: SVG('<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>'),
    scan: SVG('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/>'),
    ocr: SVG('<path d="M4 7V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-2"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="12" x2="15" y2="12"/><line x1="7" y1="15" x2="13" y2="15"/>'),
    zoom: SVG('<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>'),
    spark: SVG('<path d="M12 3l1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7L12 3z"/>')
  };

  const st = {
    built: false,
    open: false,
    tab: 'local', // 'local' | 'register'
    stream: null,
    rafTimer: null,
    scanBusy: false,
    lastScanTick: 0,
    detector: null,
    torchOn: false,
    zoomed: false,
    hwZoomMax: 1,
    frozen: false,
    photoMode: false,
    useColor: true,
    useCalibratedHex: true,
    nx: 0.5,
    ny: 0.68, // Positioned slightly lower so the center frame reads the label while the reticle reads the filament!
    wbGain: null,
    labHistory: [],
    sampled: {
      rgb: [45, 52, 60],
      rawRgb: [45, 52, 60],
      hex: '#2D343C',
      lab: null,
      ral: null,
      chroma: 0,
      isNeutralBg: false,
      quality: null
    },
    detectedCode: '',
    detectedKind: '', // 'pv-code' | 'barcode' | 'url' | 'nfc'
    detectedHintText: '',
    remoteLookup: null,
    remoteLookupCode: '',
    remoteLookupBusy: false,
    ocrBusy: false,
    aiBusy: false,
    aiResult: null,
    lastShotBase64: '',
    lastCropBase64: '',
    extraShotBase64: '',
    barcode1dCandidate: '',
    barcode1dHits: 0,
    hasTorchCap: false,
    lastSceneLum: 120,
    fullSourceCanvas: null,
    allowColorOnlyBrowse: false,
    ocrWorker: null,
    ocrSandboxFrame: null,
    matFilter: 'all',
    labelQuery: '',
    localSpools: [],
    smdbItems: [],
    smdbLoaded: false,
    workCanvas: null,
    workCtx: null,
    displayCanvas: null,
    displayCtx: null,
    nfcAbort: null,
    nfcReading: false,
    speechRec: null,
    lastRenderKey: '',
    onCloseHook: null
  };

  const CM = () => window.PVColorMatcher;
  const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  const rgbToHex = (r, g, b) => (CM() && CM().rgbToHex)
    ? CM().rgbToHex(r, g, b)
    : '#' + [r, g, b].map((c) => clampByte(c).toString(16).padStart(2, '0')).join('').toUpperCase();
  const rgbToLab = (r, g, b) => (CM() && CM().rgbToLab) ? CM().rgbToLab(r, g, b) : [50, 0, 0];
  const hexToLab = (hex) => (CM() && CM().hexToLab) ? CM().hexToLab(hex) : null;
  // Use shadow-tolerant CIEDE2000 (kL = 2.2) specifically calibrated for cylindrical filament spools
  const deltaESpool = (l1, l2) => {
    if (!l1 || !l2 || !CM()) return 99;
    if (CM().ciede2000Spool) return CM().ciede2000Spool(l1, l2);
    if (CM().ciede2000) return CM().ciede2000(l1, l2, 2.2);
    return 99;
  };
  const closestRal = (lab) => (CM() && CM().findClosestRal && lab) ? CM().findClosestRal(lab) : null;

  function buzz(p = 8) {
    try { if (navigator.vibrate) navigator.vibrate(p); } catch { /* ignore */ }
  }

  function toast(msg, kind = '') {
    const box = $('toast-container');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3600);
  }

  function matchMaterialGroup(typeStr, filterKey) {
    if (!filterKey || filterKey === 'all') return true;
    const t = String(typeStr || '').toUpperCase();
    if (filterKey === 'PETG') return t.includes('PETG') || t.includes('PCTG');
    if (filterKey === 'PLA') return t.includes('PLA');
    if (filterKey === 'ASA') return t.includes('ASA') || t.includes('ABS');
    if (filterKey === 'PA') return t.includes('PA') || t.includes('NYLON') || t.includes('CF') || t.includes('GF') || t.includes('PC');
    if (filterKey === 'TPU') return t.includes('TPU') || t.includes('TPE') || t.includes('FLEX');
    return true;
  }

  function parseScannedPayload(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;

    // 1) Native PartVault QR / NFC format: PV:FIL:CODE
    const mPv = s.match(/^PV:FIL:([A-Z0-9._-]+)$/i);
    if (mPv) return { code: mPv[1].toUpperCase(), kind: 'pv-code', hintText: '' };

    // 2) Manufacturer QR URLs (Prusament, Bambu Lab, eSUN, Polymaker, Sunlu, Elegoo, Creality)
    if (/^https?:\/\//i.test(s)) {
      let hint = '';
      if (/prusa3d|prusament/i.test(s)) hint = 'Prusament';
      else if (/bambulab|bambu/i.test(s)) hint = 'Bambu Lab';
      else if (/esun/i.test(s)) hint = 'eSUN';
      else if (/polymaker/i.test(s)) hint = 'Polymaker';
      else if (/sunlu/i.test(s)) hint = 'Sunlu';
      else if (/elegoo/i.test(s)) hint = 'Elegoo';
      else if (/creality/i.test(s)) hint = 'Creality';
      else if (/qidi/i.test(s)) hint = 'QIDI';
      try {
        const u = new URL(s);
        const pathWords = decodeURIComponent(u.pathname + ' ' + u.search).replace(/[\/_?&=+-]+/g, ' ');
        hint = (hint + ' ' + pathWords).trim();
      } catch { /* ignore */ }
      const skuDecoded = typeof SpoolmanDB !== 'undefined' && SpoolmanDB.decodeSpoolSku ? SpoolmanDB.decodeSpoolSku(hint) : null;
      if (skuDecoded) hint = (hint + ' ' + skuDecoded.label).trim();
      return { code: s, kind: 'url', hintText: hint };
    }

    // 3) Check Bambu Lab 5-digit SKU or structured code
    const skuDecoded = typeof SpoolmanDB !== 'undefined' && SpoolmanDB.decodeSpoolSku ? SpoolmanDB.decodeSpoolSku(s) : null;
    if (skuDecoded) {
      return { code: s, kind: 'barcode', hintText: skuDecoded.label };
    }

    // 4) Standard numeric barcode (EAN-13, UPC, Code128)
    if (/^[0-9]{8,14}$/.test(s)) {
      return { code: s, kind: 'barcode', hintText: '' };
    }

    return { code: s, kind: 'barcode', hintText: s.length > 5 ? s : '' };
  }

  function colorScoreFromDe(de) {
    if (!Number.isFinite(de)) return 0;
    return Math.max(0, Math.min(100, Math.round(100 * Math.exp(-Math.pow(de / 18.0, 1.35)))));
  }

  // --- v9.3.11 Riconosci Bobina 2.0: Sinonimi IT/EN, Fuzzy Matching, Inventario AI & Crop Etichetta HD ---
  const COLOR_SYNONYM_GROUPS = [
    ['nero', 'black', 'charcoal', 'jet', 'obsidian', 'onyx', 'carbon', 'graphite', 'antracite', 'ebony', 'midnight', 'dark'],
    ['bianco', 'white', 'jade', 'ivory', 'avorio', 'snow', 'pearl', 'chalk', 'cream', 'crema', 'bone', 'cold white'],
    ['grigio', 'grey', 'gray', 'silver', 'argento', 'slate', 'ash', 'titanium', 'titanio', 'steel', 'acciaio', 'metallic', 'space grey'],
    ['rosso', 'red', 'crimson', 'scarlet', 'ruby', 'bordeaux', 'burgundy', 'maroon', 'fire', 'carmine', 'wine'],
    ['blu', 'blue', 'navy', 'cobalt', 'royal', 'indigo', 'marine', 'marino', 'sapphire', 'denim'],
    ['azzurro', 'cyan', 'ciano', 'sky', 'celeste', 'turquoise', 'turchese', 'teal', 'aqua', 'ice', 'petrol'],
    ['verde', 'green', 'lime', 'olive', 'oliva', 'forest', 'bosco', 'mint', 'menta', 'emerald', 'pine', 'sage', 'army', 'bambu green'],
    ['giallo', 'yellow', 'gold', 'oro', 'sunflower', 'lemon', 'amber', 'ambra', 'mustard'],
    ['arancione', 'orange', 'tangerine', 'pumpkin', 'coral', 'corallo', 'peach', 'pesca', 'copper', 'rame'],
    ['viola', 'purple', 'violet', 'lavender', 'lavanda', 'lilac', 'plum', 'magenta', 'fuchsia', 'fucsia'],
    ['rosa', 'pink', 'rose', 'salmon', 'salmone', 'sakura'],
    ['marrone', 'brown', 'bronze', 'bronzo', 'wood', 'legno', 'chocolate', 'coffee', 'cocoa', 'tan', 'beige', 'sand', 'sabbia', 'khaki', 'terracotta', 'desert'],
    ['trasparente', 'transparent', 'clear', 'natural', 'naturale', 'translucent', 'crystal', 'glass']
  ];

  function expandColorSynonyms(colorRaw) {
    const clean = String(colorRaw || '').toLowerCase().trim();
    if (!clean) return [];
    const tokens = clean.split(/[\s\/_-]+/).filter((w) => w.length >= 2);
    const out = new Set([clean, ...tokens]);
    for (let g = 0; g < COLOR_SYNONYM_GROUPS.length; g++) {
      const grp = COLOR_SYNONYM_GROUPS[g];
      const hit = grp.some((term) => clean.includes(term) || tokens.includes(term));
      if (hit) {
        for (let i = 0; i < grp.length; i++) out.add(grp[i]);
      }
    }
    return Array.from(out);
  }

  function colorTextMatches(colorQuery, hayText) {
    const q = String(colorQuery || '').toLowerCase().trim();
    const hay = String(hayText || '').toLowerCase();
    if (!q || !hay) return 0;
    if (hay.includes(q)) return 1.0;
    const syns = expandColorSynonyms(q);
    let hits = 0;
    for (let i = 0; i < syns.length; i++) {
      if (syns[i].length >= 3 && hay.includes(syns[i])) hits++;
    }
    return hits > 0 ? 0.88 : 0;
  }

  function normalizeMatToken(m) {
    return String(m || '').toLowerCase().replace(/[-_\s]+/g, '').trim();
  }

  function materialTextMatches(matQuery, fType, hayText) {
    const qRaw = String(matQuery || '').toLowerCase().trim();
    const tRaw = String(fType || '').toLowerCase().trim();
    const hay = String(hayText || '').toLowerCase();
    if (!qRaw) return 0;
    const qNorm = normalizeMatToken(qRaw);
    const tNorm = normalizeMatToken(tRaw);
    if (tNorm && (tNorm === qNorm)) return 1.0;
    if (tNorm && (tNorm.includes(qNorm) || qNorm.includes(tNorm))) return 0.85;
    if (hay && (hay.includes(qRaw) || normalizeMatToken(hay).includes(qNorm))) return 0.78;
    // Match base polymer family (e.g. "PETG HF" vs "PETG")
    const baseQ = qRaw.split(/[\s-]+/)[0];
    const baseT = tRaw.split(/[\s-]+/)[0];
    if (baseQ && baseT && baseQ.length >= 2 && baseQ === baseT) return 0.65;
    return 0;
  }

  function spoolHasCode(f, rawCode) {
    const clean = String(rawCode || '').trim().toLowerCase();
    if (!f || !clean) return false;
    const digits = clean.replace(/[^0-9]/g, '');
    const longD = digits.length >= 8;
    const matchOne = (v) => {
      const s = String(v || '').trim().toLowerCase();
      return !!s && (s === clean || (longD && s.replace(/[^0-9]/g, '') === digits));
    };
    if (matchOne(f.barcode) || matchOne(f.code)) return true;
    if (Array.isArray(f.aliases)) {
      for (let i = 0; i < f.aliases.length; i++) {
        if (matchOne(f.aliases[i])) return true;
      }
    }
    return false;
  }

  function getCalibratedColorHint() {
    if (!st.useColor || !st.sampled || st.sampled.isNeutralBg || !st.sampled.hex) return '';
    const bits = [st.sampled.hex];
    if (st.sampled.ral && st.sampled.ral.name) {
      bits.push(`≈ RAL ${st.sampled.ral.code} (${st.sampled.ral.name})`);
    }
    if (st.wbGain) bits.push('bianco calibrato');
    return bits.join(' ');
  }

  // Smart pre-ranking: even with 300+ spools in stock, the most likely candidates always enter the AI prompt
  function buildInventoryCatalogForAi(maxItems = 120) {
    if (!Array.isArray(st.localSpools) || st.localSpools.length === 0) return '';
    const sig = buildCombinedTextSignals();
    const ranked = [];
    for (let i = 0; i < st.localSpools.length; i++) {
      const entry = st.localSpools[i];
      const f = entry.spool;
      if (!f || f.deleted) continue;
      const code = String(f.code || f.id || '').trim();
      if (!code) continue;

      let prio = 0;
      if (st.matFilter !== 'all' && matchMaterialGroup(f.type, st.matFilter)) prio += 35;
      if (st.useColor && !st.sampled.isNeutralBg && st.sampled.lab && entry.lab) {
        const de = deltaESpool(st.sampled.lab, entry.lab);
        prio += Math.max(0, 45 - de * 1.4);
      }
      if (sig.brand && entry.hay.includes(sig.brand.toLowerCase())) prio += 25;
      if (sig.material && materialTextMatches(sig.material, f.type, entry.hay) > 0.5) prio += 20;
      if (sig.colorName && colorTextMatches(sig.colorName, entry.hay) > 0.5) prio += 15;
      if (f.availability !== 'Esaurito') prio += 8;
      ranked.push({ f, code, prio });
    }
    ranked.sort((a, b) => b.prio - a.prio);

    const lines = [];
    for (let i = 0; i < ranked.length && lines.length < maxItems; i++) {
      const { f, code } = ranked[i];
      const allCodes = [String(f.barcode || '').trim(), ...(Array.isArray(f.aliases) ? f.aliases : [])].filter(Boolean).slice(0, 3).join(',');
      lines.push([
        code,
        String(f.model || '').trim(),
        String(f.type || '').trim(),
        String(f.colorName || '').trim(),
        String(f.location || '').trim(),
        allCodes
      ].join(' | '));
    }
    return lines.join('\n');
  }

  function findLocalSpoolByCode(codeRaw) {
    const clean = String(codeRaw || '').trim().toLowerCase();
    if (!clean) return null;
    for (let i = 0; i < st.localSpools.length; i++) {
      const f = st.localSpools[i].spool;
      if (String(f.code || '').trim().toLowerCase() === clean) return f;
      if (String(f.id || '').trim().toLowerCase() === clean) return f;
    }
    return null;
  }

  // Exact normalized rect of the yellow #pv-sr-scan-frame inside #pv-sr-stage (fixes portrait crop mismatch!)
  function getScanFrameNormRect() {
    const stage = $('pv-sr-stage');
    const frame = $('pv-sr-scan-frame');
    if (stage && frame) {
      const srRect = stage.getBoundingClientRect();
      const frRect = frame.getBoundingClientRect();
      if (srRect.width > 40 && srRect.height > 40 && frRect.width > 30 && frRect.height > 30) {
        // Add small 6% safety margin around the scan frame
        const padX = frRect.width * 0.06;
        const padY = frRect.height * 0.06;
        const x = Math.max(0, (frRect.left - srRect.left - padX) / srRect.width);
        const y = Math.max(0, (frRect.top - srRect.top - padY) / srRect.height);
        const w = Math.min(1 - x, (frRect.width + padX * 2) / srRect.width);
        const h = Math.min(1 - y, (frRect.height + padY * 2) / srRect.height);
        if (w > 0.15 && h > 0.15) return { x, y, w, h };
      }
    }
    return { x: 0.12, y: 0.16, w: 0.76, h: 0.56 };
  }

  function buildLabelCropCanvas(sourceCanvas) {
    if (!sourceCanvas || sourceCanvas.width < 120 || sourceCanvas.height < 120) return null;
    try {
      const sw = sourceCanvas.width;
      const sh = sourceCanvas.height;
      const roi = getScanFrameNormRect();
      const cx = Math.max(0, Math.round(sw * roi.x));
      const cy = Math.max(0, Math.round(sh * roi.y));
      const cw = Math.max(120, Math.min(sw - cx, Math.round(sw * roi.w)));
      const ch = Math.max(100, Math.min(sh - cy, Math.round(sh * roi.h)));
      const scale = Math.min(1.6, 1024 / Math.max(cw, ch));
      const ow = Math.round(cw * scale);
      const oh = Math.round(ch * scale);

      const out = document.createElement('canvas');
      out.width = ow;
      out.height = oh;
      const ctx = out.getContext('2d');
      try { ctx.filter = 'contrast(1.18) saturate(1.06)'; } catch { /* ignore */ }
      ctx.drawImage(sourceCanvas, cx, cy, cw, ch, 0, 0, ow, oh);
      try { ctx.filter = 'none'; } catch { /* ignore */ }
      return out;
    } catch {
      return null;
    }
  }

  const SPOOL_REF_PREFIX = 'pv_spool_ref_v1_';

  function buildRefThumbnailBase64(sourceCanvas) {
    if (!sourceCanvas || sourceCanvas.width < 40 || sourceCanvas.height < 40) return '';
    try {
      const maxDim = 320;
      const sc = Math.min(1, maxDim / Math.max(sourceCanvas.width, sourceCanvas.height));
      const c = document.createElement('canvas');
      c.width = Math.max(80, Math.round(sourceCanvas.width * sc));
      c.height = Math.max(80, Math.round(sourceCanvas.height * sc));
      c.getContext('2d').drawImage(sourceCanvas, 0, 0, c.width, c.height);
      const du = c.toDataURL('image/jpeg', 0.72);
      return du.split(',')[1] || '';
    } catch {
      return '';
    }
  }

  async function saveSpoolRefPhoto(filId, b64OrCanvas) {
    if (!filId || typeof PartDB === 'undefined' || typeof PartDB.setCache !== 'function') return false;
    let b64 = typeof b64OrCanvas === 'string' ? b64OrCanvas : buildRefThumbnailBase64(b64OrCanvas);
    if (!b64 || b64.length < 100) return false;
    // Re-shrink if it came from a full 1280px shot
    if (b64.length > 42000) {
      try {
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/jpeg;base64,' + b64; });
        const sc = Math.min(1, 320 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(80, Math.round(img.width * sc));
        c.height = Math.max(80, Math.round(img.height * sc));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        b64 = (c.toDataURL('image/jpeg', 0.72).split(',')[1]) || b64;
      } catch { /* keep b64 */ }
    }
    return PartDB.setCache(SPOOL_REF_PREFIX + filId, b64);
  }

  async function loadCandidateRefPhotosForAi(maxRefs = 2) {
    if (typeof PartDB === 'undefined' || typeof PartDB.getCache !== 'function') return [];
    if (!Array.isArray(st.localSpools) || st.localSpools.length === 0) return [];
    // Rank spools by color closeness & material filter to pick the best visual references
    const ranked = st.localSpools
      .filter((e) => e && e.spool && !e.spool.deleted && e.spool.id && e.spool.code)
      .map((e) => {
        let p = 0;
        if (st.matFilter !== 'all' && matchMaterialGroup(e.spool.type, st.matFilter)) p += 30;
        if (st.useColor && !st.sampled.isNeutralBg && st.sampled.lab && e.lab) {
          p += Math.max(0, 45 - deltaESpool(st.sampled.lab, e.lab) * 1.4);
        }
        return { spool: e.spool, p };
      })
      .sort((a, b) => b.p - a.p)
      .slice(0, 12);

    const refs = [];
    for (let i = 0; i < ranked.length && refs.length < maxRefs; i++) {
      try {
        const rec = await PartDB.getCache(SPOOL_REF_PREFIX + ranked[i].spool.id);
        if (rec && typeof rec.value === 'string' && rec.value.length > 200) {
          refs.push({ code: ranked[i].spool.code, imageBase64: rec.value });
        }
      } catch { /* ignore */ }
    }
    return refs;
  }

  function resetScanSession() {
    st.aiResult = null;
    st.lastShotBase64 = '';
    st.lastCropBase64 = '';
    st.extraShotBase64 = '';
    st.detectedCode = '';
    st.detectedKind = '';
    st.detectedHintText = '';
    st.remoteLookup = null;
    st.remoteLookupCode = '';
    st.barcode1dCandidate = '';
    st.barcode1dHits = 0;
    st.labelQuery = '';
    if ($('pv-sr-label-input')) $('pv-sr-label-input').value = '';
    if ($('pv-sr-label-clear')) $('pv-sr-label-clear').classList.add('hidden');
    if ($('pv-sr-code-pill')) $('pv-sr-code-pill').classList.add('hidden');
    if (st.frozen) toggleFreeze();
    renderAiResultCard();
    st.lastRenderKey = '';
    renderResults();
    toast('Pronto per la prossima bobina.', 'info');
  }

  async function rememberCodeOnSpool(filId, codeStr) {
    const clean = String(codeStr || '').trim();
    if (!filId || !clean) return false;
    if (window.PartVaultSpoolActions && typeof window.PartVaultSpoolActions.bindBarcodeToSpool === 'function') {
      const ok = await window.PartVaultSpoolActions.bindBarcodeToSpool(filId, clean);
      if (ok) {
        buzz([12, 30, 12]);
        await loadLocalSpools();
        st.lastRenderKey = '';
        renderAiResultCard();
        renderResults();
        return true;
      }
    }
    return false;
  }


  // ---------------------------------------------------------------------------
  // Costruzione UI (#pv-spool-rec)
  // ---------------------------------------------------------------------------
  function buildUI() {
    if (st.built) return;
    st.built = true;

    const wrap = document.createElement('div');
    wrap.id = 'pv-spool-rec';
    wrap.className = 'pv-sr hidden';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Riconoscimento Intelligente Bobine');

    const hasNfc = 'NDEFReader' in window;
    const hasSpeech = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

    wrap.innerHTML = `
      <div class="pv-sr-top">
        <div class="pv-sr-title-wrap">
          <strong>${IC.spark}<span>Riconosci Bobina</span></strong>
          <small>Riquadro = Etichetta (Barcode + OCR) · Mirino = Filo avvolto</small>
        </div>
        <div class="pv-sr-top-acts">
          <button type="button" id="pv-sr-zoom" class="btn btn-sm pv-sr-tbtn" aria-pressed="false" title="Zoom Macro 1.8x per barcode ed etichette">${IC.zoom}<span>1.8×</span></button>
          <button type="button" id="pv-sr-torch" class="btn btn-sm pv-sr-tbtn hidden" aria-pressed="false" title="Torcia LED">${IC.torch}<span>Torcia</span></button>
          <button type="button" id="pv-sr-close" class="btn btn-sm">Chiudi</button>
        </div>
      </div>

      <div class="pv-sr-stage" id="pv-sr-stage">
        <video id="pv-sr-video" playsinline muted autoplay></video>
        <canvas id="pv-sr-canvas" class="hidden"></canvas>
        <div class="pv-sr-scan-frame" id="pv-sr-scan-frame" aria-hidden="true">
          <i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i>
          <span class="pv-sr-frame-hint">ETICHETTA / BARCODE</span>
        </div>
        <div id="pv-sr-reticle" class="pv-sr-reticle" title="Trascina sul filamento per campionare il colore reale">
          <span class="pv-sr-reticle-ring"></span>
          <span id="pv-sr-reticle-dot" class="pv-sr-reticle-dot"></span>
        </div>
        <div id="pv-sr-focus-ring" class="pv-sr-focus-ring hidden" aria-hidden="true"></div>
        <button type="button" id="pv-sr-lowlight-btn" class="pv-sr-lowlight-btn hidden">${IC.torch}<span>Poca luce · Accendi Torcia</span></button>
        <div id="pv-sr-quality" class="pv-sr-quality">Centra etichetta nel riquadro e mirino sul filo…</div>
        <div id="pv-sr-cam-err" class="pv-sr-cam-err hidden"></div>
      </div>

      <div class="pv-sr-hero-action">
        <button type="button" id="pv-sr-ai-btn" class="pv-sr-shazam-btn" title="Riconosci subito bobina: doppia foto etichetta+filo, confronto col tuo magazzino (o OCR automatico offline)">
          ${IC.spark}
          <span class="pv-sr-shazam-txt">
            <strong>Scansiona bobina</strong>
            <small>Doppia analisi etichetta HD + confronto magazzino</small>
          </span>
        </button>
        <button type="button" id="pv-sr-photo-btn" class="pv-sr-ctrl-btn pv-sr-quick-photo" title="Carica una foto dalla galleria">${IC.photo}<span>Foto</span></button>
        <input id="pv-sr-file" type="file" accept="image/*" class="hidden">
      </div>
      <details class="pv-sr-tools-drawer" id="pv-sr-tools-drawer">
        <summary>Strumenti manuali (OCR offline, Congela, Bilanciamento bianco)</summary>
        <div class="pv-sr-controls pv-sr-controls-3">
          <button type="button" id="pv-sr-ocr-btn" class="pv-sr-ctrl-btn" title="Legge il testo sull'etichetta 100% offline (Tesseract OCR)">${IC.ocr}<span>OCR Offline</span></button>
          <button type="button" id="pv-sr-freeze" class="pv-sr-ctrl-btn">${IC.freeze}<span>Congela</span></button>
          <button type="button" id="pv-sr-wb" class="pv-sr-ctrl-btn">${IC.wb}<span>Bianco</span></button>
        </div>
      </details>

      <div id="pv-sr-ai-setup" class="pv-sr-ai-setup hidden">
        <div class="pv-sr-ai-setup-head">
          <strong>Attiva Gemini Vision AI (Free Tier 0 €)</strong>
          <button type="button" id="pv-sr-ai-setup-close" class="btn btn-xs">✕</button>
        </div>
        <p><strong>Per tutto il team:</strong> incolla <code>GEMINI_API_KEY</code> una sola volta nello script <strong>Apps Script Bridge</strong> (Impostazioni → Cloud Drive) e aggiorna il deployment.<br>Oppure incolla qui una chiave personale gratuita da <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>:</p>
        <div class="pv-sr-ai-setup-row">
          <input id="pv-sr-ai-key-inp" class="form-control pv-secret-input" type="text" autocomplete="off" spellcheck="false" autocapitalize="off" autocorrect="off" placeholder="Incolla chiave API Gemini (AIzaSy...)">
          <button type="button" id="pv-sr-ai-key-save" class="btn btn-xs btn-primary">Salva &amp; Analizza</button>
        </div>
      </div>

      <div id="pv-sr-ocr-bar" class="pv-sr-ocr-bar hidden">
        <div class="pv-sr-ocr-bar-top">
          <span id="pv-sr-ocr-status">Lettura etichetta in corso…</span>
          <span id="pv-sr-ocr-pct">0%</span>
        </div>
        <div class="pv-sr-ocr-track"><i id="pv-sr-ocr-fill" style="width:0%"></i></div>
      </div>

      <div class="pv-sr-panel">
        <!-- Segnali rilevati in tempo reale -->
        <div class="pv-sr-signals-card">
          <div class="pv-sr-sig-color">
            <div id="pv-sr-swatch" class="pv-sr-swatch"></div>
            <div class="pv-sr-sig-color-meta">
              <div class="pv-sr-sig-row1">
                <code id="pv-sr-hex">#2D343C</code>
                <span id="pv-sr-ral" class="pv-sr-ral">≈ RAL 7016</span>
                <span id="pv-sr-bg-badge" class="pv-sr-bg-badge hidden">Sfondo chiaro</span>
                <label class="pv-sr-col-chk" title="Includi il colore campionato nel punteggio di riconoscimento">
                  <input type="checkbox" id="pv-sr-use-color" checked>
                  <span>Usa colore</span>
                </label>
              </div>
              <div id="pv-sr-ral-name" class="pv-sr-ral-name">Grigio antracite</div>
            </div>
          </div>

          <div id="pv-sr-code-pill" class="pv-sr-code-pill hidden">
            <span class="pv-sr-code-ico">${IC.scan}</span>
            <div class="pv-sr-code-text">
              <strong id="pv-sr-code-val"></strong>
              <small id="pv-sr-code-status"></small>
            </div>
            <button type="button" id="pv-sr-code-clear" class="btn btn-xs" title="Rimuovi codice rilevato">✕</button>
          </div>

          <div class="pv-sr-label-row">
            <input id="pv-sr-label-input" class="form-control" type="text" placeholder="Testo etichetta / OCR / SKU (es. Bambu PETG HF, 33102)…">
            ${hasNfc ? `<button type="button" id="pv-sr-nfc" class="btn btn-xs pv-sr-mic-btn" title="Leggi tag NFC sulla bobina">${IC.nfc}</button>` : ''}
            ${hasSpeech ? `<button type="button" id="pv-sr-mic" class="btn btn-xs pv-sr-mic-btn" title="Detta marca, materiale e colore a voce">${IC.mic}</button>` : ''}
            <button type="button" id="pv-sr-label-clear" class="btn btn-xs hidden" title="Pulisci testo">✕</button>
          </div>
        </div>

        <!-- Tabs: Identifica in Officina vs Registra Nuova Bobina -->
        <div class="pv-sr-tabs">
          <button type="button" class="pv-sr-tab active" data-sr-tab="local">In Officina <span id="pv-sr-cnt-local" class="pv-sr-tcnt">0</span></button>
          <button type="button" class="pv-sr-tab" data-sr-tab="register">Nuova Bobina (SpoolmanDB) <span id="pv-sr-cnt-smdb" class="pv-sr-tcnt">—</span></button>
        </div>

        <div class="pv-sr-mat-row">
          <div class="pv-sr-chips" id="pv-sr-mat-chips" aria-label="Filtra per materiale">
            <button type="button" class="pv-sr-chip active" data-mat="all">Tutti</button>
            <button type="button" class="pv-sr-chip" data-mat="PLA">PLA</button>
            <button type="button" class="pv-sr-chip" data-mat="PETG">PETG</button>
            <button type="button" class="pv-sr-chip" data-mat="ASA">ASA/ABS</button>
            <button type="button" class="pv-sr-chip" data-mat="PA">PA/CF</button>
            <button type="button" class="pv-sr-chip" data-mat="TPU">TPU</button>
          </div>
          <label id="pv-sr-cal-hex-wrap" class="pv-sr-cal-chk hidden" title="Salva sulla nuova bobina il colore reale campionato invece del colore standard di catalogo">
            <input type="checkbox" id="pv-sr-use-cal-hex" checked>
            <span>Colore reale</span>
          </label>
        </div>

        <div id="pv-sr-ai-card" class="pv-sr-ai-card hidden"></div>
        <div id="pv-sr-exact-banner" class="pv-sr-exact-banner hidden"></div>
        <div id="pv-sr-results" class="pv-sr-results"></div>
      </div>`;

    document.body.appendChild(wrap);

    st.workCanvas = document.createElement('canvas');
    st.workCanvas.width = 640;
    st.workCanvas.height = 400;
    st.workCtx = st.workCanvas.getContext('2d', { willReadFrequently: true });
    st.displayCanvas = $('pv-sr-canvas');
    st.displayCtx = st.displayCanvas.getContext('2d', { willReadFrequently: true });

    initBarcodeDetector();
    bindUIEvents();
  }

  function initBarcodeDetector() {
    if (!('BarcodeDetector' in window)) return;
    try {
      st.detector = new window.BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code', 'data_matrix']
      });
    } catch {
      try { st.detector = new window.BarcodeDetector(); } catch { st.detector = null; }
    }
  }

  function bindUIEvents() {
    $('pv-sr-close').addEventListener('click', close);
    $('pv-sr-torch').addEventListener('click', toggleTorch);
    $('pv-sr-zoom').addEventListener('click', toggleMacroZoom);
    $('pv-sr-ai-btn').addEventListener('click', runGeminiVisionScan);
    $('pv-sr-ocr-btn').addEventListener('click', runLocalLabelOcr);
    $('pv-sr-ai-setup-close').addEventListener('click', () => $('pv-sr-ai-setup').classList.add('hidden'));
    $('pv-sr-ai-key-save').addEventListener('click', async () => {
      const key = ($('pv-sr-ai-key-inp') && $('pv-sr-ai-key-inp').value.trim()) || '';
      if (!key) { toast('Incolla prima la tua chiave API Gemini.', 'error'); return; }
      if (window.PartVaultSpoolActions && window.PartVaultSpoolActions.saveGeminiConfig) {
        await window.PartVaultSpoolActions.saveGeminiConfig(key);
      }
      $('pv-sr-ai-setup').classList.add('hidden');
      toast('Chiave Gemini salvata localmente! Avvio scansione…', 'success');
      runGeminiVisionScan();
    });
    $('pv-sr-freeze').addEventListener('click', toggleFreeze);
    $('pv-sr-wb').addEventListener('click', handleWhiteBalance);
    $('pv-sr-photo-btn').addEventListener('click', () => {
      $('pv-sr-file').value = '';
      $('pv-sr-file').click();
    });
    $('pv-sr-file').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) loadImageFile(f);
    });

    if ($('pv-sr-nfc')) {
      $('pv-sr-nfc').addEventListener('click', toggleNfcScan);
    }

    $('pv-sr-use-color').addEventListener('change', (e) => {
      st.useColor = !!e.target.checked;
      st.lastRenderKey = '';
      renderResults();
    });

    $('pv-sr-use-cal-hex').addEventListener('change', (e) => {
      st.useCalibratedHex = !!e.target.checked;
    });

    $('pv-sr-code-clear').addEventListener('click', () => {
      st.detectedCode = '';
      st.detectedKind = '';
      st.detectedHintText = '';
      st.remoteLookup = null;
      st.remoteLookupCode = '';
    st.aiResult = null;
      $('pv-sr-code-pill').classList.add('hidden');
      st.lastRenderKey = '';
      renderResults();
    });

    const lblInp = $('pv-sr-label-input');
    lblInp.addEventListener('input', () => {
      st.labelQuery = lblInp.value.trim();
      $('pv-sr-label-clear').classList.toggle('hidden', !st.labelQuery);
      if (/^[0-9]{8,14}$/.test(st.labelQuery) && st.labelQuery !== st.detectedCode) {
        onCodeDetected(st.labelQuery, 'barcode');
      }
      st.lastRenderKey = '';
      renderResults();
    });
    $('pv-sr-label-clear').addEventListener('click', () => {
      lblInp.value = '';
      st.labelQuery = '';
      $('pv-sr-label-clear').classList.add('hidden');
      st.lastRenderKey = '';
      renderResults();
    });

    if ($('pv-sr-mic')) {
      $('pv-sr-mic').addEventListener('click', toggleVoiceDictation);
    }

    document.querySelectorAll('#pv-spool-rec [data-sr-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        buzz(5);
        switchTab(b.dataset.srTab);
      });
    });

    $('pv-sr-mat-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mat]');
      if (!b) return;
      buzz(4);
      st.matFilter = b.dataset.mat;
      $('pv-sr-mat-chips').querySelectorAll('[data-mat]').forEach((x) => x.classList.toggle('active', x === b));
      st.lastRenderKey = '';
      renderResults();
    });

    // Draggable color reticle on stage (resets temporal Lab history immediately)
    const stage = $('pv-sr-stage');
    let dragging = false;
    const moveReticle = (e) => {
      const r = stage.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;
      st.nx = Math.max(0.06, Math.min(0.94, (e.clientX - r.left) / r.width));
      st.ny = Math.max(0.06, Math.min(0.94, (e.clientY - r.top) / r.height));
      st.labHistory = [];
      positionReticle();
      if (st.frozen || st.photoMode) {
        sampleFromCanvas(st.displayCtx, st.displayCanvas.width, st.displayCanvas.height, false);
        updateSampledUI(true);
      }
    };
    const lowLightBtn = $('pv-sr-lowlight-btn');
    if (lowLightBtn) {
      lowLightBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!st.torchOn) toggleTorch();
        lowLightBtn.classList.add('hidden');
      });
    }

    let downX = 0, downY = 0, movedDist = 0;
    const triggerTapFocus = (clientX, clientY) => {
      const r = stage.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;
      const fx = Math.max(0.05, Math.min(0.95, (clientX - r.left) / r.width));
      const fy = Math.max(0.05, Math.min(0.95, (clientY - r.top) / r.height));
      const ring = $('pv-sr-focus-ring');
      if (ring) {
        ring.style.left = (fx * 100).toFixed(1) + '%';
        ring.style.top = (fy * 100).toFixed(1) + '%';
        ring.classList.remove('hidden', 'anim');
        void ring.offsetWidth;
        ring.classList.add('anim');
        setTimeout(() => ring.classList.add('hidden'), 650);
      }
      if (st.stream && !st.frozen && !st.photoMode) {
        const track = st.stream.getVideoTracks()[0];
        if (track && typeof track.applyConstraints === 'function') {
          try {
            const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
            const adv = {};
            if (caps && Array.isArray(caps.focusMode)) {
              if (caps.focusMode.includes('single-shot')) adv.focusMode = 'single-shot';
              else if (caps.focusMode.includes('continuous')) adv.focusMode = 'continuous';
            }
            if (caps && caps.pointsOfInterest) adv.pointsOfInterest = [{ x: fx, y: fy }];
            if (Object.keys(adv).length > 0) {
              track.applyConstraints({ advanced: [adv] }).then(() => {
                if (adv.focusMode === 'single-shot' && caps.focusMode.includes('continuous')) {
                  setTimeout(() => {
                    if (st.stream) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
                  }, 1400);
                }
              }).catch(() => {});
            }
          } catch { /* ignore */ }
        }
      }
    };

    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      downX = e.clientX; downY = e.clientY; movedDist = 0;
      const hitReticle = !!e.target.closest('#pv-sr-reticle');
      dragging = hitReticle;
      if (hitReticle) {
        try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        moveReticle(e);
      }
    });
    stage.addEventListener('pointermove', (e) => {
      if (e.buttons === 0 && !dragging) return;
      const d = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (d > movedDist) movedDist = d;
      if (!dragging && movedDist > 12) {
        dragging = true;
        try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      if (dragging) moveReticle(e);
    });
    const stopDrag = (e) => {
      const wasTap = !dragging && movedDist <= 12 && e && e.type === 'pointerup' && !e.target.closest('button');
      dragging = false;
      if (wasTap) {
        moveReticle(e);
        triggerTapFocus(e.clientX, e.clientY);
      }
    };
    stage.addEventListener('pointerup', stopDrag);
    stage.addEventListener('pointercancel', () => { dragging = false; });

    window.addEventListener('paste', (e) => {
      if (!st.open) return;
      if (document.activeElement === $('pv-sr-label-input')) return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
          const f = items[i].getAsFile();
          if (f) { e.preventDefault(); loadImageFile(f); return; }
        }
      }
    });
    stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('pv-sr-dragover'); });
    stage.addEventListener('dragleave', () => stage.classList.remove('pv-sr-dragover'));
    stage.addEventListener('drop', (e) => {
      e.preventDefault();
      stage.classList.remove('pv-sr-dragover');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) loadImageFile(f);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && st.open) {
        e.stopPropagation();
        close();
      }
    }, true);
  }

  function positionReticle() {
    const el = $('pv-sr-reticle');
    if (!el) return;
    el.style.left = (st.nx * 100).toFixed(2) + '%';
    el.style.top = (st.ny * 100).toFixed(2) + '%';
    const q = (st.sampled.quality && st.sampled.quality.level) || 'ok';
    el.dataset.quality = q;
    const dot = $('pv-sr-reticle-dot');
    if (dot) dot.style.background = st.sampled.hex;
  }

  // ---------------------------------------------------------------------------
  // Campionamento Colore Stabilizzato (Trimmed Mean 15% + EMA Lab + White-Label Detector)
  // ---------------------------------------------------------------------------
  function labToRgbFallback(L, a, b) {
    let y = (L + 16) / 116;
    let x = a / 500 + y;
    let z = y - b / 200;
    const inv = (t) => (t > 0.20689655 ? t * t * t : (t - 16 / 116) / 7.787);
    x = 0.95047 * inv(x);
    y = 1.00000 * inv(y);
    z = 1.08883 * inv(z);
    let r = x * 3.2406 + y * -1.5372 + z * -0.4986;
    let g = x * -0.9689 + y * 1.8758 + z * 0.0415;
    let bl = x * 0.0557 + y * -0.2040 + z * 1.0570;
    const comp = (u) => (u > 0.0031308 ? 1.055 * Math.pow(u, 1 / 2.4) - 0.055 : 12.92 * u);
    return [clampByte(comp(r) * 255), clampByte(comp(g) * 255), clampByte(comp(bl) * 255)];
  }

  function sampleFromCanvas(ctx, W, H, smoothTemporal = true) {
    const cx = Math.round(st.nx * W);
    const cy = Math.round(st.ny * H);
    const rad = Math.max(10, Math.min(22, Math.round(Math.min(W, H) * 0.055)));
    const x0 = Math.max(0, cx - rad);
    const y0 = Math.max(0, cy - rad);
    const x1 = Math.min(W, cx + rad + 1);
    const y1 = Math.min(H, cy + rad + 1);
    const rw = x1 - x0;
    const rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return;

    const data = ctx.getImageData(x0, y0, rw, rh).data;
    const pixels = [];
    const r2 = rad * rad;
    let hi = 0, lo = 0;

    for (let dy = 0; dy < rh; dy++) {
      const py = y0 + dy - cy;
      for (let dx = 0; dx < rw; dx++) {
        const px = x0 + dx - cx;
        if (px * px + py * py > r2) continue;
        const off = (dy * rw + dx) << 2;
        const r = data[off], g = data[off + 1], b = data[off + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 246) hi++;
        if (lum < 18) lo++;
        pixels.push([lum, r, g, b]);
      }
    }
    if (pixels.length < 8) return;

    pixels.sort((a, b) => a[0] - b[0]);
    const trim = Math.floor(pixels.length * 0.15);
    const core = pixels.slice(trim, pixels.length - trim);
    const n = core.length || 1;
    let sr = 0, sg = 0, sb = 0, sLum = 0;
    for (let i = 0; i < n; i++) {
      sLum += core[i][0]; sr += core[i][1]; sg += core[i][2]; sb += core[i][3];
    }
    let mr = sr / n, mg = sg / n, mb = sb / n;
    const mLum = sLum / n;
    let vSum = 0;
    for (let i = 0; i < n; i++) { const dl = core[i][0] - mLum; vSum += dl * dl; }
    const stdLum = Math.sqrt(vSum / n);

    st.sampled.rawRgb = [clampByte(mr), clampByte(mg), clampByte(mb)];
    if (st.wbGain) {
      mr = Math.min(255, Math.max(0, mr * st.wbGain[0]));
      mg = Math.min(255, Math.max(0, mg * st.wbGain[1]));
      mb = Math.min(255, Math.max(0, mb * st.wbGain[2]));
    }
    let rgb = [clampByte(mr), clampByte(mg), clampByte(mb)];
    let lab = rgbToLab(rgb[0], rgb[1], rgb[2]);

    // Temporal stabilization across last 5 live frames (reset if scene jumps > 14 ΔE)
    if (smoothTemporal && lab) {
      if (st.labHistory.length > 0) {
        const last = st.labHistory[st.labHistory.length - 1];
        if (deltaESpool(last, lab) > 14) st.labHistory = [];
      }
      st.labHistory.push(lab);
      if (st.labHistory.length > 5) st.labHistory.shift();
      let sL = 0, sa = 0, sb2 = 0;
      for (const item of st.labHistory) { sL += item[0]; sa += item[1]; sb2 += item[2]; }
      const k = st.labHistory.length;
      lab = [sL / k, sa / k, sb2 / k];
      rgb = labToRgbFallback(lab[0], lab[1], lab[2]);
    } else {
      st.labHistory = lab ? [lab] : [];
    }

    const hex = rgbToHex(rgb[0], rgb[1], rgb[2]);
    const ral = closestRal(lab);
    const chroma = lab ? Math.hypot(lab[1], lab[2]) : 0;
    // Detect if reticle is sitting on white sticker/paper background
    const isNeutralBg = !!(lab && lab[0] > 83 && chroma < 9.5);

    let quality;
    if (hi / pixels.length > 0.36) quality = { level: 'warn', text: 'Riflesso sul filo — inclina leggermente la bobina' };
    else if (lo / pixels.length > 0.55) quality = { level: 'warn', text: 'Poca luce — accendi la Torcia' };
    else if (isNeutralBg) quality = { level: 'mid', text: 'Mirino su etichetta bianca — trascinalo sul filo' };
    else if (stdLum > 30) quality = { level: 'mid', text: 'Centra il mirino sul filamento avvolto' };
    else quality = { level: 'ok', text: st.wbGain ? 'Campione colore stabilizzato · Bianco calibrato' : 'Campione colore stabilizzato · Scansione attiva' };

    st.sampled = { rgb, rawRgb: st.sampled.rawRgb, hex, lab, ral, chroma, isNeutralBg, quality };
  }

  async function scanCodesInSource(sourceEl, canvasCtx, w, h) {
    if (st.scanBusy) return;
    st.scanBusy = true;
    try {
      if (st.detector && sourceEl) {
        try {
          const hits = await st.detector.detect(sourceEl);
          if (hits && hits.length > 0 && hits[0].rawValue) {
            onCodeDetected(hits[0].rawValue, hits[0].format || 'barcode');
            return;
          }
        } catch { /* fallback below */ }
      }
      if (canvasCtx && w >= 80 && h >= 40) {
        let imgData = null;
        try { imgData = canvasCtx.getImageData(0, 0, w, h); } catch { imgData = null; }
        if (imgData) {
          // 1) Offline 2D QR decoder
          if (typeof window.QRCodeDecoder !== 'undefined') {
            try {
              const decoded = window.QRCodeDecoder.decode(imgData.data, w, h);
              if (decoded && decoded.data) {
                onCodeDetected(decoded.data, 'qr');
                return;
              }
            } catch { /* ignore */ }
          }
          // 2) Offline 1D Barcode decoder (EAN-13 / UPC-A / EAN-8 / Code128 — works on iOS Safari & Firefox!)
          if (typeof window.Barcode1DDecoder !== 'undefined' && typeof window.Barcode1DDecoder.decodeImageData === 'function') {
            try {
              const roi = getScanFrameNormRect();
              const hit1d = window.Barcode1DDecoder.decodeImageData(imgData.data, w, h, roi);
              if (hit1d && hit1d.code) {
                // Require 2 matching reads on live video for zero false positives (instant on frozen/photo)
                if (st.frozen || st.photoMode || st.barcode1dCandidate === hit1d.code) {
                  st.barcode1dCandidate = '';
                  st.barcode1dHits = 0;
                  onCodeDetected(hit1d.code, hit1d.format || 'barcode');
                  return;
                } else {
                  st.barcode1dCandidate = hit1d.code;
                  st.barcode1dHits = 1;
                }
              }
            } catch { /* ignore */ }
          }
        }
      }
    } finally {
      st.scanBusy = false;
    }
  }

  function liveLoop() {
    if (!st.open || st.frozen || st.photoMode || !st.stream) return;
    const video = $('pv-sr-video');
    if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      const stage = $('pv-sr-stage');
      const sw = stage.clientWidth || 360;
      const sh = stage.clientHeight || 220;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const stageAspect = sw / sh;
      const vidAspect = vw / vh;
      let sx = 0, sy = 0, sW = vw, sH = vh;
      if (vidAspect > stageAspect) {
        sW = Math.round(vh * stageAspect);
        sx = Math.round((vw - sW) / 2);
      } else {
        sH = Math.round(vw / stageAspect);
        sy = Math.round((vh - sH) / 2);
      }
      // Apply software 1.8x macro crop if hardware zoom is unavailable
      if (st.zoomed && st.hwZoomMax <= 1.05) {
        const z = 1.8;
        const zW = Math.round(sW / z);
        const zH = Math.round(sH / z);
        sx += Math.round((sW - zW) / 2);
        sy += Math.round((sH - zH) / 2);
        sW = zW;
        sH = zH;
      }

      const scanW = Math.min(1024, Math.max(640, sW));
      st.workCanvas.width = scanW;
      st.workCanvas.height = Math.max(320, Math.round(scanW / stageAspect));
      st.workCtx.drawImage(video, sx, sy, sW, sH, 0, 0, st.workCanvas.width, st.workCanvas.height);

      sampleFromCanvas(st.workCtx, st.workCanvas.width, st.workCanvas.height, true);
      updateSampledUI(false);

      // Live low-light monitor on scan frame -> suggest 1-tap torch if dark
      const llBtn = $('pv-sr-lowlight-btn');
      if (llBtn && st.hasTorchCap && !st.torchOn) {
        const lum = st.sampled && st.sampled.rawRgb
          ? (0.299 * st.sampled.rawRgb[0] + 0.587 * st.sampled.rawRgb[1] + 0.114 * st.sampled.rawRgb[2])
          : 120;
        st.lastSceneLum = lum;
        llBtn.classList.toggle('hidden', lum >= 46);
      } else if (llBtn) {
        llBtn.classList.add('hidden');
      }

      const now = Date.now();
      if (now - st.lastScanTick > 340) {
        st.lastScanTick = now;
        scanCodesInSource(st.workCanvas, st.workCtx, st.workCanvas.width, st.workCanvas.height);
      }
    }
    st.rafTimer = setTimeout(liveLoop, 180);
  }

  function onCodeDetected(rawVal, sourceHint = '') {
    const parsed = parseScannedPayload(rawVal);
    if (!parsed) return;
    if (parsed.code === st.detectedCode) return;

    buzz([12, 35, 16]);
    if (window.PVWorkshopFeedback) window.PVWorkshopFeedback.beep('ok');
    st.detectedCode = parsed.code;
    st.detectedKind = sourceHint === 'nfc' ? 'nfc' : parsed.kind;
    st.detectedHintText = parsed.hintText || '';
    st.remoteLookup = null;
    st.remoteLookupCode = '';

    $('pv-sr-code-pill').classList.remove('hidden');
    $('pv-sr-code-val').textContent = parsed.code.length > 42 ? parsed.code.slice(0, 40) + '…' : parsed.code;

    const exactLocal = findExactLocalMatch(parsed.code);
    if (exactLocal) {
      $('pv-sr-code-status').textContent = `Match 100% in officina: ${exactLocal.code} (${exactLocal.model} ${exactLocal.type})`;
      switchTab('local');
      st.lastRenderKey = '';
      renderResults();
      return;
    }

    if (parsed.hintText) {
      $('pv-sr-code-status').textContent = `Decodificato: ${parsed.hintText}`;
    } else {
      $('pv-sr-code-status').textContent = 'Codice rilevato · Ricerca prodotto in corso…';
    }

    if (parsed.kind === 'barcode' && typeof DriveSync !== 'undefined' && DriveSync.lookupBarcode) {
      triggerRemoteBarcodeLookup(parsed.code);
    }

    if (st.tab === 'local') {
      switchTab('register');
    } else {
      st.lastRenderKey = '';
      renderResults();
    }
  }

  async function triggerRemoteBarcodeLookup(code) {
    if (st.remoteLookupBusy && st.remoteLookupCode === code) return;
    st.remoteLookupBusy = true;
    st.remoteLookupCode = code;
    try {
      const settings = (window.PartVaultSpoolActions && window.PartVaultSpoolActions.getSettings)
        ? window.PartVaultSpoolActions.getSettings()
        : {};
      const info = await DriveSync.lookupBarcode(settings, code);
      if (st.detectedCode !== code) return;
      st.remoteLookup = info;
      if (info && info.found && (info.title || info.brand)) {
        const titleShort = [info.brand, info.title].filter(Boolean).join(' · ').slice(0, 62);
        $('pv-sr-code-status').textContent = `Trovato (${info.source}): ${titleShort}`;
      } else if (!st.detectedHintText) {
        $('pv-sr-code-status').textContent = 'Barcode nuovo: usa "Leggi Etich." o conferma dal colore.';
      }
      st.lastRenderKey = '';
      renderResults();
    } catch {
      if (st.detectedCode === code && !st.detectedHintText) {
        $('pv-sr-code-status').textContent = 'Barcode pronto · Usa "Leggi Etich." o colore.';
      }
    } finally {
      st.remoteLookupBusy = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Cattura Frame più Nitido (Multi-Frame Laplacian Variance Anti-Mosso)
  // ---------------------------------------------------------------------------
  function scoreCanvasSharpness(canvas) {
    const sw = 160;
    const sh = Math.max(80, Math.round(160 * (canvas.height / Math.max(1, canvas.width))));
    const tmp = document.createElement('canvas');
    tmp.width = sw; tmp.height = sh;
    const tctx = tmp.getContext('2d', { willReadFrequently: true });
    tctx.drawImage(canvas, 0, 0, sw, sh);
    const d = tctx.getImageData(0, 0, sw, sh).data;
    const g = new Float32Array(sw * sh);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      g[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    let sumSq = 0, cnt = 0;
    for (let y = 1; y < sh - 1; y++) {
      const off = y * sw;
      for (let x = 1; x < sw - 1; x++) {
        const lap = -4 * g[off + x] + g[off + x - 1] + g[off + x + 1] + g[off - sw + x] + g[off + sw + x];
        sumSq += lap * lap;
        cnt++;
      }
    }
    return cnt > 0 ? sumSq / cnt : 0;
  }

  async function captureSharpestSourceCanvas(maxW = 1600) {
    if (st.frozen || st.photoMode) {
      const src = (st.fullSourceCanvas && st.fullSourceCanvas.width >= 80) ? st.fullSourceCanvas : st.displayCanvas;
      if (!src || src.width < 40) return null;
      const out = document.createElement('canvas');
      const sc = Math.min(1, maxW / Math.max(1, src.width));
      out.width = Math.round(src.width * sc);
      out.height = Math.round(src.height * sc);
      out.getContext('2d').drawImage(src, 0, 0, out.width, out.height);
      return out;
    }
    const video = $('pv-sr-video');
    if (!video || video.readyState < 2 || !video.videoWidth) return null;

    const vw = video.videoWidth, vh = video.videoHeight;
    // Match exact object-fit:cover projection of #pv-sr-stage so HD label crop aligns pixel-for-pixel with #pv-sr-scan-frame!
    const stage = $('pv-sr-stage');
    const sw = (stage && stage.clientWidth) || 360;
    const sh = (stage && stage.clientHeight) || 220;
    const stageAspect = sw / sh;
    const vidAspect = vw / vh;
    let sx = 0, sy = 0, sW = vw, sH = vh;
    if (vidAspect > stageAspect) {
      sW = Math.round(vh * stageAspect);
      sx = Math.round((vw - sW) / 2);
    } else {
      sH = Math.round(vw / stageAspect);
      sy = Math.round((vh - sH) / 2);
    }
    if (st.zoomed && st.hwZoomMax <= 1.05) {
      const zW = Math.round(sW / 1.8), zH = Math.round(sH / 1.8);
      sx += Math.round((sW - zW) / 2);
      sy += Math.round((sH - zH) / 2);
      sW = zW; sH = zH;
    }
    const outW = Math.min(maxW, sW);
    const outH = Math.max(240, Math.round(outW * (sH / Math.max(1, sW))));

    // Grab 5 rapid frames (55ms apart) and pick the sharpest one to eliminate hand/tap shake
    let bestCanvas = null;
    let bestScore = -1;
    for (let k = 0; k < 5; k++) {
      const c = document.createElement('canvas');
      c.width = outW; c.height = outH;
      c.getContext('2d').drawImage(video, sx, sy, sW, sH, 0, 0, outW, outH);
      const sc = scoreCanvasSharpness(c);
      if (sc > bestScore) { bestScore = sc; bestCanvas = c; }
      if (k < 4) await new Promise((r) => setTimeout(r, 55));
    }
    if (bestCanvas) bestCanvas._sharpness = bestScore;
    return bestCanvas;
  }

  // ---------------------------------------------------------------------------
  // Gemini Vision AI (Google AI Studio — Free Tier 0 €)
  // ---------------------------------------------------------------------------
  function normalizeGeminiModelLocal(raw) {
    const m = String(raw || '').trim();
    if (!m || m === 'gemini-2.5-flash-lite' || m === 'gemini-2.5-flash' || m === 'gemini-2.0-flash' || m === 'gemini-3.5-flash-lite') {
      return 'gemini-3.8-flash';
    }
    return m;
  }

  function getGeminiConfig() {
    const settings = (window.PartVaultSpoolActions && window.PartVaultSpoolActions.getSettings)
      ? window.PartVaultSpoolActions.getSettings()
      : {};
    return {
      apiKey: String(settings.geminiApiKey || '').trim(),
      model: normalizeGeminiModelLocal(settings.geminiModel)
    };
  }

  function parseGeminiJsonSafe(text) {
    let clean = String(text || '').trim();
    const fence = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) clean = fence[1].trim();
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) clean = clean.slice(start, end + 1);
    return JSON.parse(clean);
  }

  async function callGeminiVisionOnce(apiKey, model, jpegBase64, labelCropBase64 = '', inventoryCatalog = '', extraImageBase64 = '', colorHint = '', refPhotos = []) {
    const hasCrop = !!(labelCropBase64 && labelCropBase64.length > 100);
    const hasExtra = !!(extraImageBase64 && extraImageBase64.length > 100);
    const refs = Array.isArray(refPhotos) ? refPhotos.filter((x) => x && x.code && x.imageBase64 && x.imageBase64.length > 100).slice(0, 3) : [];
    const invText = String(inventoryCatalog || '').trim().slice(0, 9500);
    const colHintStr = String(colorHint || '').trim().slice(0, 140);
    const imgDesc = hasCrop && hasExtra
      ? 'queste TRE foto della stessa bobina (1: ritaglio HD dell\'etichetta; 2: vista intera angolazione 1; 3: seconda angolazione / retro).'
      : (hasCrop
        ? 'queste DUE foto della stessa bobina (1: ritaglio HD dell\'etichetta; 2: vista intera della bobina per colore reale del filo e tipo di rocchetto).'
        : (hasExtra ? 'queste DUE angolazioni della stessa bobina di filamento 3D.' : 'questa foto di una bobina / etichetta di filamento 3D.'));
    const promptLines = [
      'Sei un esperto di filamenti per stampa 3D. Analizza ' + imgDesc,
      'PASSO 1 (OBBLIGATORIO): Trascrivi in "rawLabelText" tutte le parole, sigle, numeri, SKU a 5 cifre e codici effettivamente leggibili sull\'etichetta senza inventare nulla.',
      'PASSO 2: Da quella trascrizione e dall\'aspetto del filo/rocchetto compila marca, linea, materiale, colore, peso, temperature e barcodeOrSku.'
    ];
    if (colHintStr) {
      promptLines.push('Colore reale campionato dal mirino calibrato sul filo (utile contro dominanti LED): ' + colHintStr + '.');
    }
    if (refs.length > 0) {
      promptLines.push(`In fondo trovi anche ${refs.length} FOTO DI RIFERIMENTO di bobine già salvate in officina (precedute dal CODICE): confrontale visivamente con la bobina fotografata.`);
    }
    if (invText) {
      promptLines.push(
        '',
        'INVENTARIO BOBINE OFFICINA (pre-ordinato per affinità; formato: CODICE | Marca | Materiale | Colore | Posizione | Barcode):',
        invText,
        'Confronta la bobina in foto con questo inventario considerando sinonimi IT/EN (es. Charcoal/Jet Black = Nero/Grigio Scuro, Jade White = Bianco, PETG-HF = PETG HF). Inserisci in "topCandidates" fino a 3 possibili corrispondenze dall\'elenco ordinate per probabilità (usa SOLO codici presenti nell\'elenco). Se il primo candidato è chiaramente corretto inseriscilo anche in "matchedSpoolCode" con "matchConfidence" (0-100) e "matchReason". Se non corrisponde lascia "matchedSpoolCode" vuoto "".'
      );
    }
    promptLines.push(
      '',
      'Restituisci ESCLUSIVAMENTE un oggetto JSON valido con queste chiavi esatte:',
      '{',
      '  "rawLabelText": "trascrizione letterale del testo leggibile sull\'etichetta",',
      '  "brand": "marca esatta es. Bambu Lab, Sunlu, eSUN, Polymaker, Prusament, Elegoo, Creality, Overture, Eryone, QIDI oppure stringa vuota",',
      '  "line": "linea/serie es. PLA Basic, PLA Matte, PETG HF, PETG-CF, PAHT-CF, PolyLite PLA oppure stringa vuota",',
      '  "material": "materiale normalizzato es. PLA, PLA Matte, PLA Silk, PLA+, PETG, PETG HF, PETG-CF, ASA, ABS, PA6-CF, PAHT-CF, TPU 95A, PC",',
      '  "colorName": "nome colore in italiano chiaro es. Nero, Grigio Antracite, Bianco, Rosso, Blu, Verde, Trasparente",',
      '  "colorHex": "colore esadecimale stimato del filamento es. #2B2F36 oppure stringa vuota",',
      '  "weightGrams": 1000,',
      '  "spoolType": "plastic | cardboard | refill | unknown",',
      '  "nozzleTemp": "es. 230-250°C oppure stringa vuota",',
      '  "bedTemp": "es. 70-80°C oppure stringa vuota",',
      '  "barcodeOrSku": "eventuale codice EAN/UPC o SKU a 5 cifre letto sull\'etichetta oppure stringa vuota",',
      '  "confidence": 0-100,',
      '  "matchedSpoolCode": "CODICE esatto dall\'inventario officina se corrisponde, altrimenti stringa vuota",',
      '  "matchConfidence": 0,',
      '  "matchReason": "breve motivazione del match in italiano oppure stringa vuota",',
      '  "topCandidates": [{"code": "CODICE", "confidence": 85, "reason": "differenza chiave o motivo"}]',
      '}',
      'Se un campo non è leggibile usa "" (o null per weightGrams). Non inventare codici fuori elenco.'
    );
    const prompt = promptLines.join('\n');

    const reqParts = [{ text: prompt }];
    if (hasCrop) {
      reqParts.push({ text: 'FOTO 1 — Ritaglio ravvicinato etichetta:' });
      reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: labelCropBase64 } });
    }
    reqParts.push({ text: hasCrop ? 'FOTO 2 — Vista intera della bobina:' : 'FOTO — Bobina da riconoscere:' });
    reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: jpegBase64 } });
    if (hasExtra) {
      reqParts.push({ text: 'FOTO EXTRA — Seconda angolazione della stessa bobina:' });
      reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: extraImageBase64 } });
    }
    for (let ri = 0; ri < refs.length; ri++) {
      reqParts.push({ text: `RIFERIMENTO OFFICINA ${refs[ri].code}:` });
      reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: refs[ri].imageBase64 } });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const sendDirect = (useHighRes) => {
      const genCfg = {
        temperature: 0.1,
        maxOutputTokens: 1280,
        responseMimeType: 'application/json'
      };
      if (useHighRes) genCfg.mediaResolution = 'MEDIA_RESOLUTION_HIGH';
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ parts: reqParts }], generationConfig: genCfg })
      });
    };
    let res = await sendDirect(true);
    if (res.status === 400) {
      const chkTxt = await res.clone().text().catch(() => '');
      if (/mediaResolution|Unknown name/i.test(chkTxt)) {
        res = await sendDirect(false);
      }
    }

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg = (errBody && errBody.error && errBody.error.message) || `Errore HTTP ${res.status}`;
      const err = new Error(msg);
      err.httpStatus = res.status;
      throw err;
    }
    const data = await res.json();
    const parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const txt = parts.filter((p) => p && !p.thought).map((p) => p.text || '').join('\n').trim();
    if (!txt) throw new Error('Risposta vuota da Gemini Vision.');
    return parseGeminiJsonSafe(txt);
  }

  function renderTopCandidatesHtml(r, alreadyShownCode) {
    if (!r || !Array.isArray(r.topCandidates) || r.topCandidates.length === 0) return '';
    const rows = [];
    for (let i = 0; i < r.topCandidates.length && rows.length < 3; i++) {
      const cand = r.topCandidates[i];
      if (!cand || !cand.code) continue;
      const sp = findLocalSpoolByCode(cand.code);
      if (!sp) continue;
      if (alreadyShownCode && sp.code === alreadyShownCode) continue;
      const cPct = Number.isFinite(Number(cand.confidence)) ? Math.max(0, Math.min(100, Math.round(Number(cand.confidence)))) : 0;
      rows.push({ sp, cPct, reason: String(cand.reason || '').trim() });
    }
    if (rows.length === 0) return '';
    const title = alreadyShownCode ? 'Alternative probabili in officina:' : 'Possibili corrispondenze in officina (scegli con 1 tap):';
    return `<div class="pv-sr-top3">
      <div class="pv-sr-top3-title">${title}</div>
      ${rows.map((x) => `
        <div class="pv-sr-top3-row" data-cand-id="${escapeHtml(x.sp.id)}" data-cand-code="${escapeHtml(x.sp.code)}">
          <span class="pv-sr-top3-dot" style="background:${escapeHtml(x.sp.colorHex || '#333')}"></span>
          <div class="pv-sr-top3-info">
            <strong>${escapeHtml(x.sp.code)} · ${escapeHtml(`${x.sp.model || ''} ${x.sp.type || ''}`.trim())}</strong>
            <small>${escapeHtml(x.sp.colorName || '')}${x.reason ? ' — ' + escapeHtml(x.reason) : ''}</small>
          </div>
          <span class="pv-sr-conf ${confidenceClass(x.cPct)}">${x.cPct}%</span>
          <button type="button" class="btn btn-xs btn-primary pv-sr-top3-pick" data-pick-id="${escapeHtml(x.sp.id)}">È questa</button>
        </div>`).join('')}
    </div>`;
  }

  function wireTopCandidatesClicks(box) {
    if (!box) return;
    box.querySelectorAll('.pv-sr-top3-pick').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fid = btn.dataset.pickId;
        const entry = st.localSpools.find((e) => e.spool && e.spool.id === fid);
        if (!entry) return;
        const sp = entry.spool;
        // Learn immediately: save visual ref photo + bind any detected barcode/SKU
        if (st.lastShotBase64) await saveSpoolRefPhoto(sp.id, st.lastShotBase64);
        const bindCode = String(st.detectedCode || (st.aiResult && st.aiResult.barcodeOrSku) || '').trim();
        if (bindCode.length >= 4 && !spoolHasCode(sp, bindCode)) {
          await rememberCodeOnSpool(sp.id, bindCode);
        }
        if (st.aiResult) {
          st.aiResult.matchedSpoolCode = sp.code;
          st.aiResult.matchConfidence = 99;
          st.aiResult.matchReason = "Confermata dall'operatore (riferimento salvato per le prossime scansioni).";
        }
        buzz([12, 30, 12]);
        toast(`Confermata ${sp.code}: salvata in memoria visiva!`, 'success');
        renderAiResultCard();
      });
    });
  }

  function renderAiResultCard() {
    const box = $('pv-sr-ai-card');
    if (!box) return;
    const r = st.aiResult;
    if (!r) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const useReal = st.useColor && !st.sampled.isNeutralBg && st.useCalibratedHex && st.sampled && st.sampled.hex;
    const hexShow = (r.colorHex && /^#[0-9A-F]{6}$/i.test(r.colorHex)) ? r.colorHex.toUpperCase() : (useReal ? st.sampled.hex : '#2D343C');
    const tare = (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.inferTareGrams)
      ? SpoolmanDB.inferTareGrams(r.brand || '', r.material || '', r.spoolType || '')
      : null;
    const title = [r.brand || 'Filamento', r.line || r.material || ''].filter(Boolean).join(' · ');
    const specs = [
      r.colorName || '',
      r.weightGrams ? `${r.weightGrams} g` : '',
      tare !== null ? `Tara ~${tare} g` : '',
      r.nozzleTemp ? `Ugello ${r.nozzleTemp}` : '',
      r.bedTemp ? `Piatto ${r.bedTemp}` : '',
      r.barcodeOrSku ? `Cod: ${r.barcodeOrSku}` : ''
    ].filter(Boolean).join(' · ');
    const conf = Number.isFinite(Number(r.confidence)) ? Math.max(0, Math.min(100, Math.round(Number(r.confidence)))) : 90;

    // Check inventory-aware AI match
    const matchConf = Number.isFinite(Number(r.matchConfidence)) ? Math.max(0, Math.min(100, Math.round(Number(r.matchConfidence)))) : 0;
    const matchedSpool = (r.matchedSpoolCode && matchConf >= 55) ? findLocalSpoolByCode(r.matchedSpoolCode) : null;
    const detectedForBind = String(
      st.detectedCode || r.barcodeOrSku || ''
    ).trim();
    const canBindCode = !!(matchedSpool && detectedForBind.length >= 4 && !spoolHasCode(matchedSpool, detectedForBind));
    const canAddAngle = !!(st.lastShotBase64 && !st.extraShotBase64);

    box.classList.remove('hidden');
    if (matchedSpool) {
      const remTxt = matchedSpool.remainingGrams !== '' && matchedSpool.remainingGrams !== undefined ? `${Math.round(Number(matchedSpool.remainingGrams))} g rimasti` : 'peso n.d.';
      const locTxt = matchedSpool.location ? ` · ${matchedSpool.location}` : '';
      const escTag = r._escalated ? ' · PRO' : '';
      box.innerHTML = `
        <div class="pv-sr-ai-head">
          <span class="pv-sr-exact-dot" style="background:${matchedSpool.colorHex || hexShow}"></span>
          <div class="pv-sr-exact-info">
            <div class="pv-sr-ai-tag is-match">TROVATA IN OFFICINA · ${matchConf}%${r._viaTeamBridge ? ' · TEAM' : ''}${escTag}</div>
            <strong>${escapeHtml(`${matchedSpool.model || ''} ${matchedSpool.type || ''}`.trim() || matchedSpool.code)} · ${escapeHtml(matchedSpool.colorName || '')}</strong>
            <small><code>${escapeHtml(matchedSpool.code)}</code> · ${escapeHtml(remTxt)}${escapeHtml(locTxt)}</small>
            ${r.matchReason ? `<small class="pv-sr-ai-reason">${escapeHtml(r.matchReason)}</small>` : ''}
          </div>
          <button type="button" id="pv-sr-ai-clear" class="btn btn-xs" title="Chiudi scheda AI">✕</button>
        </div>
        <div class="pv-sr-exact-acts">
          <button type="button" id="pv-sr-ai-weigh-match" class="btn btn-xs btn-primary">Pesa ora</button>
          <button type="button" id="pv-sr-ai-refill-match" class="btn btn-xs btn-copper" title="Ricarica al 100% come nuova bobina piena (+1 bobina)">+1 Bobina</button>
          <button type="button" id="pv-sr-ai-open-match" class="btn btn-xs">Modifica</button>
          ${canBindCode ? `<button type="button" id="pv-sr-ai-bind-code" class="btn btn-xs" title="Memorizza ${escapeHtml(detectedForBind)} su questa bobina per match istantaneo offline">Ricorda cod.</button>` : ''}
          ${st.lastShotBase64 ? '<button type="button" id="pv-sr-ai-save-ref" class="btn btn-xs" title="Salva questa foto come riferimento visivo (Foto-vs-Foto) per riconoscerla ancora meglio in futuro">Salva foto ref.</button>' : ''}
          ${canAddAngle ? '<button type="button" id="pv-sr-ai-angle2" class="btn btn-xs" title="Inquadra il retro/lato della bobina per affinare il riconoscimento">+ 2ª Foto</button>' : ''}
          <button type="button" id="pv-sr-ai-next" class="btn btn-xs btn-ghost">Altra bobina</button>
          <button type="button" id="pv-sr-ai-prefill" class="btn btn-xs btn-ghost">Crea nuova</button>
        </div>
        ${renderTopCandidatesHtml(r, matchedSpool.code)}`;

      const saveRefBtn = $('pv-sr-ai-save-ref');
      if (saveRefBtn) {
        saveRefBtn.addEventListener('click', async () => {
          saveRefBtn.disabled = true;
          const ok = await saveSpoolRefPhoto(matchedSpool.id, st.lastShotBase64);
          if (ok) {
            buzz(8);
            saveRefBtn.textContent = 'Foto salvata ✓';
            toast(`Riferimento visivo salvato su ${matchedSpool.code} per confronti Foto-vs-Foto.`, 'success');
          } else {
            saveRefBtn.disabled = false;
          }
        });
      }
      wireTopCandidatesClicks(box);
      $('pv-sr-ai-weigh-match').addEventListener('click', () => { close(); openWeighAction(matchedSpool.id); });
      $('pv-sr-ai-open-match').addEventListener('click', () => { close(); openEditAction(matchedSpool.id); });
      $('pv-sr-ai-refill-match').addEventListener('click', async () => {
        if (window.PartVaultSpoolActions && typeof window.PartVaultSpoolActions.quickRefillSpool === 'function') {
          const upd = await window.PartVaultSpoolActions.quickRefillSpool(matchedSpool.id);
          if (upd) {
            buzz([12, 30, 12]);
            await loadLocalSpools();
            renderAiResultCard();
            st.lastRenderKey = '';
            renderResults();
            toast(`${upd.code} ricaricata a ${upd.remainingGrams} g (Disponibile)!`, 'success');
          }
        }
      });
      $('pv-sr-ai-next').addEventListener('click', resetScanSession);
      const bindBtn = $('pv-sr-ai-bind-code');
      if (bindBtn) {
        bindBtn.addEventListener('click', async () => {
          bindBtn.disabled = true;
          const ok = await rememberCodeOnSpool(matchedSpool.id, detectedForBind);
          if (ok) toast(`Codice "${detectedForBind}" memorizzato su ${matchedSpool.code}: la prossima scansione sarà istantanea!`, 'success');
          else bindBtn.disabled = false;
        });
      }
      const ang2Btn = $('pv-sr-ai-angle2');
      if (ang2Btn) ang2Btn.addEventListener('click', () => runGeminiVisionScan({ secondAngle: true }));
    } else {
      const escTag = r._escalated ? ' · PRO' : '';
      box.innerHTML = `
        <div class="pv-sr-ai-head">
          <span class="pv-sr-exact-dot" style="background:${hexShow}"></span>
          <div class="pv-sr-exact-info">
            <div class="pv-sr-ai-tag">GEMINI VISION AI${r._viaTeamBridge ? ' · TEAM' : ''}${escTag} · ${conf}% · ${escapeHtml(r._modelUsed || '')}</div>
            <strong>${escapeHtml(title)}</strong>
            <small>${escapeHtml(specs || 'Dati estratti dalla foto')}</small>
          </div>
          <button type="button" id="pv-sr-ai-clear" class="btn btn-xs" title="Chiudi scheda AI">✕</button>
        </div>
        <div class="pv-sr-exact-acts">
          <button type="button" id="pv-sr-ai-prefill" class="btn btn-xs btn-primary">Compila Nuova Bobina</button>
          <button type="button" id="pv-sr-ai-match-local" class="btn btn-xs btn-copper">Cerca in Officina</button>
          ${canAddAngle ? '<button type="button" id="pv-sr-ai-angle2" class="btn btn-xs" title="Scatta una 2ª angolazione (es. retro/fianco) per aumentare la precisione">+ 2ª Foto</button>' : ''}
          <button type="button" id="pv-sr-ai-next" class="btn btn-xs btn-ghost">Altra bobina</button>
        </div>
        ${renderTopCandidatesHtml(r, '')}`;
      wireTopCandidatesClicks(box);
      $('pv-sr-ai-match-local').addEventListener('click', () => { switchTab('local'); });
      $('pv-sr-ai-next').addEventListener('click', resetScanSession);
      const ang2Btn = $('pv-sr-ai-angle2');
      if (ang2Btn) ang2Btn.addEventListener('click', () => runGeminiVisionScan({ secondAngle: true }));
    }

    $('pv-sr-ai-clear').addEventListener('click', () => {
      st.aiResult = null;
      renderAiResultCard();
    });
    $('pv-sr-ai-prefill').addEventListener('click', () => {
      const noteBits = [];
      if (r.line && r.line !== r.material) noteBits.push(`Serie: ${r.line}`);
      if (r.nozzleTemp) noteBits.push(`Ugello ${r.nozzleTemp}`);
      if (r.bedTemp) noteBits.push(`Piatto ${r.bedTemp}`);
      if (useReal && st.sampled.ral) noteBits.push(`[Colore calibrato ${st.sampled.hex} ≈ RAL ${st.sampled.ral.code}]`);
      close();
      openNewPrefilledAction({
        model: r.brand || 'Generico',
        type: r.material || r.line || 'PETG',
        colorName: r.colorName || (st.sampled.ral ? st.sampled.ral.name : ''),
        colorHex: useReal ? st.sampled.hex : hexShow,
        initialGrams: (r.weightGrams && Number(r.weightGrams) >= 50) ? Number(r.weightGrams) : 1000,
        tareGrams: tare,
        barcode: r.barcodeOrSku || (st.detectedKind === 'barcode' ? st.detectedCode : ''),
        notes: noteBits.join(' · ')
      });
    });
  }

  async function runGeminiVisionScan(opts = {}) {
    const isSecondAngle = !!(opts && opts.secondAngle && st.lastShotBase64);
    if (st.aiBusy) return;
    const cfg = getGeminiConfig();
    const settings = (window.PartVaultSpoolActions && window.PartVaultSpoolActions.getSettings)
      ? window.PartVaultSpoolActions.getSettings()
      : {};
    const hasBridge = typeof DriveSync !== 'undefined' && DriveSync.hasBridgeConfigured && DriveSync.hasBridgeConfigured(settings);
    const useTeamBridge = !cfg.apiKey && hasBridge;

    // Shazam 1-tap: se offline, lancia subito OCR locale senza bloccare l'utente
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast('Sei offline: avvio automatico OCR locale…', 'info');
      return runLocalLabelOcr();
    }
    if (!cfg.apiKey && !hasBridge) {
      const box = $('pv-sr-ai-setup');
      if (box) {
        box.classList.remove('hidden');
        if ($('pv-sr-ai-key-inp')) $('pv-sr-ai-key-inp').focus();
      }
      return;
    }

    st.aiBusy = true;
    const btn = $('pv-sr-ai-btn');
    if (btn) btn.classList.add('active');
    buzz(10);
    setOcrProgressUI(true, isSecondAngle ? 'Acquisizione 2ª angolazione HD…' : 'Scatto 5-frame anti-mosso + ritaglio etichetta HD…', 0.18);

    try {
      const sharpCanvas = await captureSharpestSourceCanvas(1600);
      if (!sharpCanvas) {
        setOcrProgressUI(false);
        toast('Avvia la fotocamera o carica una Foto della bobina prima di scansionare.');
        return;
      }
      if (sharpCanvas._sharpness !== undefined && sharpCanvas._sharpness < 14) {
        toast('Scatto leggermente mosso: tengo comunque il frame migliore.', 'info');
      }
      const dataUrl = sharpCanvas.toDataURL('image/jpeg', 0.85);
      const shotB64 = dataUrl.split(',')[1] || '';
      if (!shotB64) throw new Error('Impossibile acquisire lo scatto dalla fotocamera.');

      let base64, labelCropBase64, extraImageBase64 = '';
      if (isSecondAngle) {
        base64 = st.lastShotBase64;
        labelCropBase64 = st.lastCropBase64;
        extraImageBase64 = shotB64;
        st.extraShotBase64 = shotB64;
      } else {
        const cropCanvas = buildLabelCropCanvas(sharpCanvas);
        base64 = shotB64;
        labelCropBase64 = cropCanvas ? (cropCanvas.toDataURL('image/jpeg', 0.88).split(',')[1] || '') : '';
        st.lastShotBase64 = base64;
        st.lastCropBase64 = labelCropBase64;
        st.extraShotBase64 = '';
      }

      const inventoryCatalog = buildInventoryCatalogForAi(120);
      const colorHint = getCalibratedColorHint();
      const refPhotos = await loadCandidateRefPhotosForAi(2);

      let parsed = null;
      let modelUsed = cfg.model;
      let escalated = false;

      if (useTeamBridge) {
        setOcrProgressUI(true, `Analisi AI HD${refPhotos.length ? ' + Foto-vs-Foto' : ''} (${cfg.model})…`, 0.55);
        const bridgeRes = await DriveSync.analyzeSpoolWithBridge(settings, base64, cfg.model, {
          labelCropBase64,
          extraImageBase64,
          inventoryCatalog,
          colorHint,
          refPhotos,
          allowEscalate: true
        });
        parsed = bridgeRes && bridgeRes.result ? bridgeRes.result : null;
        modelUsed = (bridgeRes && bridgeRes.modelUsed) || cfg.model;
        escalated = !!(bridgeRes && bridgeRes.escalated);
        if (!parsed) throw new Error('Risposta vuota dal Bridge Team Gemini.');
        parsed._viaTeamBridge = true;
      } else {
        setOcrProgressUI(true, `Analisi AI HD${refPhotos.length ? ' + Foto-vs-Foto' : ''} (${cfg.model})…`, 0.55);
        try {
          parsed = await callGeminiVisionOnce(cfg.apiKey, cfg.model, base64, labelCropBase64, inventoryCatalog, extraImageBase64, colorHint, refPhotos);
        } catch (err) {
          const fallbackModel = cfg.model === 'gemini-3.8-flash' ? 'gemini-3.5-flash-lite' : 'gemini-3.8-flash';
          if (err && (err.httpStatus === 404 || err.httpStatus === 429)) {
            setOcrProgressUI(true, `Passaggio automatico a ${fallbackModel}…`, 0.72);
            modelUsed = fallbackModel;
            parsed = await callGeminiVisionOnce(cfg.apiKey, fallbackModel, base64, labelCropBase64, inventoryCatalog, extraImageBase64, colorHint, refPhotos);
          } else {
            throw err;
          }
        }
        // Self-healing auto-escalation if user forced flash-lite and confidence is weak
        if (parsed && modelUsed === 'gemini-3.5-flash-lite') {
          const c1 = Number(parsed.confidence || 0);
          const weakRead = (c1 > 0 && c1 < 78) || (!parsed.brand && !parsed.material) || (inventoryCatalog && !parsed.matchedSpoolCode && c1 < 85);
          if (weakRead) {
            setOcrProgressUI(true, 'Verifica di precisione con gemini-3.8-flash…', 0.78);
            try {
              const p2 = await callGeminiVisionOnce(cfg.apiKey, 'gemini-3.8-flash', base64, labelCropBase64, inventoryCatalog, extraImageBase64, colorHint, refPhotos);
              if (p2) {
                const s1 = c1 + (parsed.brand ? 15 : 0) + (parsed.material ? 15 : 0) + (parsed.matchedSpoolCode ? 25 : 0);
                const s2 = Number(p2.confidence || 0) + (p2.brand ? 15 : 0) + (p2.material ? 15 : 0) + (p2.matchedSpoolCode ? 25 : 0);
                if (s2 >= s1) {
                  parsed = p2;
                  modelUsed = 'gemini-3.8-flash';
                  escalated = true;
                }
              }
            } catch { /* keep initial parsed result */ }
          }
        }
        parsed._viaTeamBridge = false;
      }

      // Deterministic fusion check: if AI read a barcode/SKU that matches a local spool alias 100%, lock onto it immediately
      if (parsed.barcodeOrSku) {
        const exactByAiCode = findExactLocalMatch(parsed.barcodeOrSku);
        if (exactByAiCode) {
          parsed.matchedSpoolCode = exactByAiCode.code;
          parsed.matchConfidence = 99;
          parsed.matchReason = `Codice ${parsed.barcodeOrSku} presente su questa bobina in officina.`;
        }
      }

      parsed._modelUsed = modelUsed;
      parsed._escalated = escalated;
      st.aiResult = parsed;
      setOcrProgressUI(false);

      const queryLine = [parsed.brand, parsed.line || parsed.material, parsed.colorName].filter(Boolean).join(' ').trim();
      if (queryLine) {
        $('pv-sr-label-input').value = queryLine;
        st.labelQuery = queryLine;
        $('pv-sr-label-clear').classList.remove('hidden');
      }
      if (parsed.barcodeOrSku && String(parsed.barcodeOrSku).trim().length >= 5) {
        const cleanCode = String(parsed.barcodeOrSku).trim();
        st.detectedCode = cleanCode;
        st.detectedKind = 'barcode';
        st.detectedHintText = queryLine;
        $('pv-sr-code-pill').classList.remove('hidden');
        $('pv-sr-code-val').textContent = cleanCode;
        const exact = findExactLocalMatch(cleanCode);
        $('pv-sr-code-status').textContent = exact
          ? `Match 100% in officina: ${exact.code}`
          : `Letto da Gemini Vision${parsed._viaTeamBridge ? ' Team' : ''} · ${queryLine}`;
        if (exact) switchTab('local');
      }

      if (parsed.matchedSpoolCode && Number(parsed.matchConfidence || 0) >= 55 && findLocalSpoolByCode(parsed.matchedSpoolCode)) {
        switchTab('local');
      }
      buzz([12, 30, 18]);
      renderAiResultCard();
      st.lastRenderKey = '';
      renderResults();
      toast(`Bobina riconosciuta${parsed._viaTeamBridge ? ' (Team AI)' : ''}: ${queryLine || 'Dati pronti'}`, 'success');
    } catch (err) {
      setOcrProgressUI(false);
      if (err && err.needsKey) {
        const box = $('pv-sr-ai-setup');
        if (box) box.classList.remove('hidden');
        toast('Imposta GEMINI_API_KEY nello script Apps Script Bridge per abilitare AI Vision a tutto il team.', 'info');
      } else {
        let msg = (err && err.message) ? err.message : 'Errore chiamata Gemini Vision.';
        if (err && (err.httpStatus === 400 || err.httpStatus === 403)) {
          msg = 'Chiave API Gemini non valida o revocata: controllala nello script Bridge o in Impostazioni.';
        } else if (err && err.httpStatus === 429) {
          msg = 'Limite richieste Free Tier raggiunto: riprova tra un minuto oppure usa il tasto OCR offline.';
        }
        toast(msg, 'error');
      }
    } finally {
      st.aiBusy = false;
      if (btn) btn.classList.remove('active');
    }
  }

  // ---------------------------------------------------------------------------
  // OCR Locale Offline sull'Etichetta (Adaptive Bradley + Polarità Invertita + 90°)
  // ---------------------------------------------------------------------------
  async function buildPreprocessedOcrCanvases() {
    const srcCanvas = await captureSharpestSourceCanvas(1100);
    if (!srcCanvas || srcCanvas.width < 40 || srcCanvas.height < 40) return null;

    // Tighter central crop around the label scan frame to avoid background clutter
    const sx = Math.round(srcCanvas.width * 0.12);
    const sy = Math.round(srcCanvas.height * 0.10);
    const sw = Math.round(srcCanvas.width * 0.76);
    const sh = Math.round(srcCanvas.height * 0.68);

    const scale = Math.min(2.2, Math.max(1.2, 920 / Math.max(sw, 1)));
    const w = Math.round(sw * scale);
    const h = Math.round(sh * scale);

    const c0 = document.createElement('canvas');
    c0.width = w; c0.height = h;
    const ctx0 = c0.getContext('2d', { willReadFrequently: true });
    ctx0.imageSmoothingEnabled = true;
    ctx0.imageSmoothingQuality = 'high';
    ctx0.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, w, h);

    const img = ctx0.getImageData(0, 0, w, h);
    const d = img.data;
    const gray = new Float32Array(w * h);
    let meanGray = 0;
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      gray[p] = g;
      meanGray += g;
    }
    meanGray /= Math.max(1, gray.length);

    const intImg = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const yOff = y * w;
      const iPrev = y * (w + 1);
      const iCurr = (y + 1) * (w + 1);
      for (let x = 0; x < w; x++) {
        rowSum += gray[yOff + x];
        intImg[iCurr + x + 1] = intImg[iPrev + x + 1] + rowSum;
      }
    }

    const s = Math.max(12, Math.round(w / 18));
    const half = s >> 1;
    const imgInv = ctx0.createImageData(w, h);
    const dInv = imgInv.data;

    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - half);
      const y2 = Math.min(h - 1, y + half);
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - half);
        const x2 = Math.min(w - 1, x + half);
        const count = (x2 - x1 + 1) * (y2 - y1 + 1);
        const sum = intImg[(y2 + 1) * (w + 1) + (x2 + 1)]
                  - intImg[y1 * (w + 1) + (x2 + 1)]
                  - intImg[(y2 + 1) * (w + 1) + x1]
                  + intImg[y1 * (w + 1) + x1];
        const gVal = gray[y * w + x] * count;
        const binNorm = gVal < (sum * 0.86) ? 0 : 255;     // dark text on light sticker
        const binInv  = gVal > (sum * 1.14) ? 0 : 255;     // light text on dark/black spool!
        const off = (y * w + x) << 2;
        d[off] = d[off + 1] = d[off + 2] = binNorm; d[off + 3] = 255;
        dInv[off] = dInv[off + 1] = dInv[off + 2] = binInv; dInv[off + 3] = 255;
      }
    }

    // If overall label is dark (meanGray < 105), make light-on-dark the primary pass!
    const cInv = document.createElement('canvas');
    cInv.width = w; cInv.height = h;
    if (meanGray < 105) {
      ctx0.putImageData(imgInv, 0, 0);
      cInv.getContext('2d').putImageData(img, 0, 0);
    } else {
      ctx0.putImageData(img, 0, 0);
      cInv.getContext('2d').putImageData(imgInv, 0, 0);
    }

    const c90 = document.createElement('canvas');
    c90.width = h; c90.height = w;
    const ctx90 = c90.getContext('2d');
    ctx90.translate(h, 0);
    ctx90.rotate(Math.PI / 2);
    ctx90.drawImage(c0, 0, 0);

    return {
      dataUrl0: c0.toDataURL('image/png'),
      dataUrlInv: cInv.toDataURL('image/png'),
      dataUrl90: c90.toDataURL('image/png')
    };
  }

  function setOcrProgressUI(visible, text = '', pct = 0) {
    const bar = $('pv-sr-ocr-bar');
    if (!bar) return;
    bar.classList.toggle('hidden', !visible);
    if (visible) {
      $('pv-sr-ocr-status').textContent = text;
      const p = Math.max(0, Math.min(100, Math.round(pct * 100)));
      $('pv-sr-ocr-pct').textContent = `${p}%`;
      $('pv-sr-ocr-fill').style.width = `${p}%`;
    }
  }

  function runOcrViaExtensionSandbox(dataUrl0, dataUrl90, dataUrlInv) {
    return new Promise((resolve, reject) => {
      if (!st.ocrSandboxFrame) {
        const ifr = document.createElement('iframe');
        ifr.src = 'ocr_sandbox.html';
        ifr.style.display = 'none';
        document.body.appendChild(ifr);
        st.ocrSandboxFrame = ifr;
      }
      const reqId = 'ocr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        reject(new Error('Timeout OCR locale (verifica connessione alla 1ª attivazione).'));
      }, 45000);

      const onMsg = (e) => {
        const msg = e.data;
        if (!msg || msg.reqId !== reqId) return;
        if (msg.type === 'ocr-progress') {
          setOcrProgressUI(true, msg.status || 'Elaborazione OCR…', msg.progress || 0.3);
        } else if (msg.type === 'ocr-result') {
          clearTimeout(timer);
          window.removeEventListener('message', onMsg);
          if (msg.ok) resolve({ text: msg.text || '', confidence: msg.confidence || 0 });
          else reject(new Error(msg.error || 'Errore OCR'));
        }
      };
      window.addEventListener('message', onMsg);

      const send = () => {
        if (st.ocrSandboxFrame && st.ocrSandboxFrame.contentWindow) {
          st.ocrSandboxFrame.contentWindow.postMessage({ type: 'pv-ocr-run', reqId, dataUrl0, dataUrl90, dataUrlInv }, '*');
        }
      };
      if (st.ocrSandboxFrame.contentDocument && st.ocrSandboxFrame.contentDocument.readyState === 'complete') {
        send();
      } else {
        st.ocrSandboxFrame.addEventListener('load', send, { once: true });
      }
    });
  }

  async function runOcrDirectPwa(dataUrl0, dataUrl90, dataUrlInv) {
    if (!window.Tesseract) {
      setOcrProgressUI(true, 'Scaricamento motore OCR offline (1ª volta)…', 0.1);
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
        s.crossOrigin = 'anonymous';
        s.async = true;
        s.onload = resolve;
        s.onerror = () => reject(new Error('Motore OCR non scaricabile offline: connettiti una prima volta per salvarlo in cache.'));
        document.head.appendChild(s);
      });
    }
    if (!st.ocrWorker) {
      st.ocrWorker = await window.Tesseract.createWorker('eng', 1, {
        workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
        corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.0/tesseract-core-simd-lstm.wasm.js',
        langPath: 'https://tessdata.projectnaptha.com/4.0.0_fast',
        cacheMethod: 'write',
        logger: (m) => {
          if (m && m.status) setOcrProgressUI(true, m.status, m.progress || 0);
        }
      });
      await st.ocrWorker.setParameters({ tessedit_pageseg_mode: '6' });
    }
    setOcrProgressUI(true, 'Lettura testo etichetta…', 0.55);
    const r0 = await st.ocrWorker.recognize(dataUrl0);
    let bestText = (r0 && r0.data && r0.data.text) || '';
    let bestConf = (r0 && r0.data && r0.data.confidence) || 0;

    if (dataUrlInv && (bestConf < 60 || bestText.trim().length < 6)) {
      setOcrProgressUI(true, 'Controllo testo chiaro su sfondo scuro…', 0.72);
      const rInv = await st.ocrWorker.recognize(dataUrlInv);
      const txtInv = (rInv && rInv.data && rInv.data.text) || '';
      const confInv = (rInv && rInv.data && rInv.data.confidence) || 0;
      if (confInv > bestConf + 4 && txtInv.trim().length >= 4) { bestText = txtInv; bestConf = confInv; }
    }
    if (dataUrl90 && (bestConf < 58 || bestText.trim().length < 6)) {
      setOcrProgressUI(true, 'Controllo etichetta verticale (90°)…', 0.85);
      const r90 = await st.ocrWorker.recognize(dataUrl90);
      const txt90 = (r90 && r90.data && r90.data.text) || '';
      const conf90 = (r90 && r90.data && r90.data.confidence) || 0;
      if (conf90 > bestConf + 5 && txt90.trim().length >= 4) {
        bestText = txt90;
        bestConf = conf90;
      }
    }
    return { text: bestText, confidence: bestConf };
  }

  async function runLocalLabelOcr() {
    if (st.ocrBusy) return;
    const prep = await buildPreprocessedOcrCanvases();
    if (!prep) {
      toast('Avvia prima la fotocamera o carica una foto della bobina.');
      return;
    }
    st.ocrBusy = true;
    const btn = $('pv-sr-ocr-btn');
    if (btn) btn.classList.add('active');
    buzz(10);
    setOcrProgressUI(true, 'Pre-elaborazione contrasto etichetta…', 0.08);

    try {
      // v9.3.7: in modalità PWA usa sempre runOcrDirectPwa (ocr_sandbox.html esiste solo nell'estensione Chrome)
      const isExt = typeof Platform !== 'undefined' && Platform.isExtension && typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;
      const out = isExt
        ? await runOcrViaExtensionSandbox(prep.dataUrl0, prep.dataUrl90, prep.dataUrlInv)
        : await runOcrDirectPwa(prep.dataUrl0, prep.dataUrl90, prep.dataUrlInv);

      const cleaned = (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.normalizeOcrLabel)
        ? SpoolmanDB.normalizeOcrLabel(out.text)
        : String(out.text || '').replace(/\s+/g, ' ').trim();

      setOcrProgressUI(false);
      if (!cleaned || cleaned.length < 2) {
        toast('Nessun testo leggibile trovato: avvicina l\'etichetta al riquadro e riprova.');
        return;
      }

      // Extract relevant filament tokens + keep clean snippet in search box
      const sig = (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.extractSmartSignals)
        ? SpoolmanDB.extractSmartSignals(cleaned)
        : { brand: '', material: '', colorName: '' };
      const skuInfo = (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.decodeSpoolSku)
        ? SpoolmanDB.decodeSpoolSku(cleaned)
        : null;

      const conciseTokens = skuInfo
        ? skuInfo.label
        : [sig.brand, sig.material, sig.colorName].filter(Boolean).join(' ') || cleaned.slice(0, 68);

      $('pv-sr-label-input').value = conciseTokens;
      st.labelQuery = conciseTokens;
      $('pv-sr-label-clear').classList.remove('hidden');

      if (skuInfo && !st.detectedCode) {
        st.detectedCode = skuInfo.sku;
        st.detectedKind = 'barcode';
        st.detectedHintText = skuInfo.label;
        $('pv-sr-code-pill').classList.remove('hidden');
        $('pv-sr-code-val').textContent = `SKU ${skuInfo.sku}`;
        $('pv-sr-code-status').textContent = skuInfo.label;
      }

      buzz([12, 30, 15]);
      toast(`Etichetta letta (${Math.round(out.confidence)}%): "${conciseTokens}"`, 'success');
      st.lastRenderKey = '';
      renderResults();
    } catch (err) {
      setOcrProgressUI(false);
      toast(err && err.message ? err.message : 'Errore durante la lettura OCR.', 'error');
    } finally {
      st.ocrBusy = false;
      if (btn) btn.classList.remove('active');
    }
  }

  // ---------------------------------------------------------------------------
  // Fotocamera, Zoom Macro 1.8x, Torcia, Congela, Foto, Calibra Bianco, NFC, Voce
  // ---------------------------------------------------------------------------
  async function startCamera() {
    const errEl = $('pv-sr-cam-err');
    errEl.classList.add('hidden');
    $('pv-sr-video').classList.remove('hidden');
    $('pv-sr-canvas').classList.add('hidden');
    st.photoMode = false;
    st.frozen = false;
    st.zoomed = false;
    st.hwZoomMax = 1;
    updateZoomBtn();
    updateFreezeBtn();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      errEl.textContent = 'Fotocamera non disponibile: tocca "Foto", incolla un\'immagine (Ctrl+V) o scrivi il testo dell\'etichetta.';
      errEl.classList.remove('hidden');
      $('pv-sr-quality').textContent = 'Modalità foto / etichetta pronta';
      return;
    }
    try {
      st.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });
    } catch {
      errEl.textContent = 'Permesso fotocamera negato: consenti la fotocamera oppure carica una Foto della bobina.';
      errEl.classList.remove('hidden');
      $('pv-sr-quality').textContent = 'Usa Foto o testo etichetta';
      return;
    }

    const track = st.stream.getVideoTracks()[0];
    const tBtn = $('pv-sr-torch');
    st.torchOn = false;
    tBtn.classList.add('hidden');
    tBtn.classList.remove('pv-torch-on');
    tBtn.setAttribute('aria-pressed', 'false');

    if (track && typeof track.getCapabilities === 'function') {
      try {
        const caps = track.getCapabilities();
        st.hasTorchCap = !!(caps && caps.torch);
        if (st.hasTorchCap) tBtn.classList.remove('hidden');
        if (caps && caps.zoom && caps.zoom.max > 1.2) {
          st.hwZoomMax = caps.zoom.max;
        }
        if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
          track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        }
      } catch { /* ignore */ }
    }

    const video = $('pv-sr-video');
    video.style.transform = '';
    video.srcObject = st.stream;
    try { await video.play(); } catch { /* ignore */ }
    liveLoop();
  }

  function stopCamera() {
    if (st.rafTimer) { clearTimeout(st.rafTimer); st.rafTimer = null; }
    if (st.stream) {
      const track = st.stream.getVideoTracks()[0];
      if (track && st.torchOn) {
        try { track.applyConstraints({ advanced: [{ torch: false }] }); } catch { /* ignore */ }
      }
      st.stream.getTracks().forEach((t) => t.stop());
      st.stream = null;
    }
    st.torchOn = false;
    const video = $('pv-sr-video');
    if (video) {
      video.style.transform = '';
      video.srcObject = null;
    }
  }

  function updateZoomBtn() {
    const btn = $('pv-sr-zoom');
    if (!btn) return;
    btn.classList.toggle('active', st.zoomed);
    btn.setAttribute('aria-pressed', String(st.zoomed));
  }

  async function toggleMacroZoom() {
    st.zoomed = !st.zoomed;
    updateZoomBtn();
    buzz(6);
    const video = $('pv-sr-video');
    if (st.stream && st.hwZoomMax > 1.05) {
      const track = st.stream.getVideoTracks()[0];
      if (track) {
        const zVal = st.zoomed ? Math.min(2.0, st.hwZoomMax) : 1;
        try {
          await track.applyConstraints({ advanced: [{ zoom: zVal }] });
          if (video) video.style.transform = '';
          return;
        } catch { /* fallback to CSS preview zoom */ }
      }
    }
    if (video) {
      video.style.transform = st.zoomed ? 'scale(1.8)' : '';
    }
  }

  async function toggleTorch() {
    if (!st.stream) return;
    const track = st.stream.getVideoTracks()[0];
    if (!track) return;
    const next = !st.torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      st.torchOn = next;
      const btn = $('pv-sr-torch');
      btn.classList.toggle('pv-torch-on', st.torchOn);
      btn.setAttribute('aria-pressed', String(st.torchOn));
      buzz(8);
    } catch {
      toast('Torcia non supportata su questo dispositivo.');
    }
  }

  function updateFreezeBtn() {
    const btn = $('pv-sr-freeze');
    if (!btn) return;
    if (st.frozen || st.photoMode) {
      btn.innerHTML = `${IC.play}<span>Live</span>`;
      btn.classList.add('active');
    } else {
      btn.innerHTML = `${IC.freeze}<span>Congela</span>`;
      btn.classList.remove('active');
    }
  }

  function toggleFreeze() {
    buzz(8);
    if (st.frozen || st.photoMode) {
      st.frozen = false;
      st.photoMode = false;
      st.fullSourceCanvas = null;
      st.labHistory = [];
      $('pv-sr-canvas').classList.add('hidden');
      $('pv-sr-video').classList.remove('hidden');
      updateFreezeBtn();
      if (!st.stream) startCamera();
      else liveLoop();
      return;
    }
    const video = $('pv-sr-video');
    if (!video || video.readyState < 2 || !video.videoWidth) {
      toast('Attendi la fotocamera o carica una foto.');
      return;
    }
    if (st.rafTimer) { clearTimeout(st.rafTimer); st.rafTimer = null; }
    const stage = $('pv-sr-stage');
    const sw = Math.max(320, stage.clientWidth || 400);
    const sh = Math.max(200, stage.clientHeight || 240);
    const vw = video.videoWidth, vh = video.videoHeight;
    const stageAspect = sw / sh, vidAspect = vw / vh;
    let sx = 0, sy = 0, sW = vw, sH = vh;
    if (vidAspect > stageAspect) { sW = Math.round(vh * stageAspect); sx = Math.round((vw - sW) / 2); }
    else { sH = Math.round(vw / stageAspect); sy = Math.round((vh - sH) / 2); }
    if (st.zoomed && st.hwZoomMax <= 1.05) {
      const zW = Math.round(sW / 1.8), zH = Math.round(sH / 1.8);
      sx += Math.round((sW - zW) / 2);
      sy += Math.round((sH - zH) / 2);
      sW = zW; sH = zH;
    }
    // Save full-resolution HD frame (up to 1600px) so AI Vision & 1D barcode never read a degraded 360px preview
    const fullW = Math.min(1600, sW);
    const fullH = Math.max(240, Math.round(fullW * (sH / Math.max(1, sW))));
    const fc = document.createElement('canvas');
    fc.width = fullW; fc.height = fullH;
    const fctx = fc.getContext('2d', { willReadFrequently: true });
    fctx.drawImage(video, sx, sy, sW, sH, 0, 0, fullW, fullH);
    st.fullSourceCanvas = fc;

    st.displayCanvas.width = sw;
    st.displayCanvas.height = sh;
    st.displayCtx.drawImage(fc, 0, 0, sw, sh);
    $('pv-sr-video').classList.add('hidden');
    $('pv-sr-canvas').classList.remove('hidden');
    st.frozen = true;
    st.labHistory = [];
    updateFreezeBtn();
    sampleFromCanvas(st.displayCtx, sw, sh, false);
    scanCodesInSource(fc, fctx, fullW, fullH);
    updateSampledUI(true);
    toast('Scatto HD congelato: premi "Scansiona bobina" o sposta il mirino sul filo.');
  }

  function loadImageFile(file) {
    if (!file || !String(file.type || '').startsWith('image/')) {
      toast('Seleziona un file immagine valido.');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      stopCamera();
      $('pv-sr-cam-err').classList.add('hidden');
      $('pv-sr-torch').classList.add('hidden');
      // Preserve crisp high-res photo (up to 1600px) for AI Vision & 1D/2D barcode scanning!
      const maxDim = 1600;
      const fScale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const fullW = Math.max(120, Math.round(img.width * fScale));
      const fullH = Math.max(120, Math.round(img.height * fScale));
      const fc = document.createElement('canvas');
      fc.width = fullW; fc.height = fullH;
      const fctx = fc.getContext('2d', { willReadFrequently: true });
      fctx.drawImage(img, 0, 0, fullW, fullH);
      st.fullSourceCanvas = fc;

      const stage = $('pv-sr-stage');
      const sw = Math.max(320, stage.clientWidth || 400);
      const sh = Math.max(200, stage.clientHeight || 240);
      st.displayCanvas.width = sw;
      st.displayCanvas.height = sh;
      st.displayCtx.fillStyle = '#0f1318';
      st.displayCtx.fillRect(0, 0, sw, sh);
      const scale = Math.min(sw / img.width, sh / img.height);
      const dw = Math.round(img.width * scale);
      const dh = Math.round(img.height * scale);
      const dx = Math.round((sw - dw) / 2);
      const dy = Math.round((sh - dh) / 2);
      st.displayCtx.drawImage(img, dx, dy, dw, dh);

      $('pv-sr-video').classList.add('hidden');
      $('pv-sr-canvas').classList.remove('hidden');
      st.photoMode = true;
      st.frozen = true;
      st.labHistory = [];
      updateFreezeBtn();
      sampleFromCanvas(st.displayCtx, sw, sh, false);
      scanCodesInSource(fc, fctx, fullW, fullH);
      updateSampledUI(true);
      toast('Foto HD caricata: premi "Scansiona bobina" per analisi AI ad alta risoluzione.');
    };
    img.onerror = () => {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      toast('Impossibile leggere questa immagine.');
    };
    img.src = url;
  }

  function handleWhiteBalance() {
    buzz(8);
    st.labHistory = [];
    if (st.wbGain) {
      st.wbGain = null;
      $('pv-sr-wb').classList.remove('active');
      $('pv-sr-wb').innerHTML = `${IC.wb}<span>Bianco</span>`;
      if (st.frozen || st.photoMode) sampleFromCanvas(st.displayCtx, st.displayCanvas.width, st.displayCanvas.height, false);
      updateSampledUI(true);
      toast('Calibrazione bianco azzerata.');
      return;
    }
    const raw = st.sampled.rawRgb;
    if (!raw || (raw[0] < 40 && raw[1] < 40 && raw[2] < 40)) {
      toast('Punta prima la zona bianca dell\'etichetta, poi premi Bianco.');
      return;
    }
    const avg = (raw[0] + raw[1] + raw[2]) / 3;
    const clampG = (g) => Math.max(0.55, Math.min(1.85, g));
    const target = Math.min(248, Math.max(avg, 215));
    st.wbGain = [
      clampG(target / Math.max(1, raw[0])),
      clampG(target / Math.max(1, raw[1])),
      clampG(target / Math.max(1, raw[2]))
    ];
    $('pv-sr-wb').classList.add('active');
    $('pv-sr-wb').innerHTML = `${IC.wb}<span>Reset WB</span>`;
    if (st.frozen || st.photoMode) sampleFromCanvas(st.displayCtx, st.displayCanvas.width, st.displayCanvas.height, false);
    updateSampledUI(true);
    toast('Bianco calibrato! Ora sposta il mirino sul filamento.', 'success');
  }

  async function toggleNfcScan() {
    if (!('NDEFReader' in window)) {
      toast('Web NFC è disponibile solo su Android Chrome.');
      return;
    }
    if (st.nfcReading) {
      stopNfcScan();
      toast('Lettura NFC disattivata.');
      return;
    }
    try {
      const ndef = new window.NDEFReader();
      st.nfcAbort = new AbortController();
      await ndef.scan({ signal: st.nfcAbort.signal });
      st.nfcReading = true;
      if ($('pv-sr-nfc')) $('pv-sr-nfc').classList.add('active');
      toast('Avvicina lo smartphone al tag NFC sulla bobina…', 'info');
      ndef.addEventListener('reading', ({ message, serialNumber }) => {
        const decoder = new TextDecoder();
        for (const rec of message.records || []) {
          if (rec.recordType === 'text' || rec.recordType === 'url') {
            const val = decoder.decode(rec.data);
            if (val) { onCodeDetected(val, 'nfc'); return; }
          }
        }
        if (serialNumber) onCodeDetected('NFC:' + serialNumber.toUpperCase(), 'nfc');
      });
    } catch (err) {
      stopNfcScan();
      toast('Impossibile attivare NFC: ' + (err && err.message ? err.message : 'verifica che NFC sia acceso.'), 'error');
    }
  }

  function stopNfcScan() {
    st.nfcReading = false;
    if (st.nfcAbort) { try { st.nfcAbort.abort(); } catch { /* ignore */ } st.nfcAbort = null; }
    if ($('pv-sr-nfc')) $('pv-sr-nfc').classList.remove('active');
  }

  function toggleVoiceDictation() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast('Dettatura vocale non supportata su questo browser.'); return; }
    if (st.speechRec) {
      try { st.speechRec.stop(); } catch { /* ignore */ }
      st.speechRec = null;
      if ($('pv-sr-mic')) $('pv-sr-mic').classList.remove('active');
      return;
    }
    try {
      const rec = new SR();
      rec.lang = 'it-IT';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      st.speechRec = rec;
      if ($('pv-sr-mic')) $('pv-sr-mic').classList.add('active');
      toast('Parla ora (es. "Bambu Lab PETG Grigio")…');
      rec.onresult = (e) => {
        const txt = e.results && e.results[0] && e.results[0][0] ? e.results[0][0].transcript : '';
        if (txt) {
          $('pv-sr-label-input').value = txt;
          st.labelQuery = txt.trim();
          $('pv-sr-label-clear').classList.remove('hidden');
          st.lastRenderKey = '';
          renderResults();
        }
      };
      rec.onend = () => {
        st.speechRec = null;
        if ($('pv-sr-mic')) $('pv-sr-mic').classList.remove('active');
      };
      rec.onerror = () => {
        st.speechRec = null;
        if ($('pv-sr-mic')) $('pv-sr-mic').classList.remove('active');
      };
      rec.start();
    } catch {
      st.speechRec = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Motore di Fusione: Barcode/SKU + OCR/Etichetta + Colore Shadow-Tolerant
  // ---------------------------------------------------------------------------
  function buildCombinedTextSignals() {
    const parts = [];
    if (st.labelQuery) parts.push(st.labelQuery);
    if (st.detectedHintText) parts.push(st.detectedHintText);
    if (st.remoteLookup && st.remoteLookup.found) {
      if (st.remoteLookup.brand) parts.push(st.remoteLookup.brand);
      if (st.remoteLookup.title) parts.push(st.remoteLookup.title);
      if (st.remoteLookup.color) parts.push(st.remoteLookup.color);
      if (st.remoteLookup.weight) parts.push(st.remoteLookup.weight);
    }
    const rawText = parts.join(' ').trim();
    const skuDecoded = (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.decodeSpoolSku)
      ? SpoolmanDB.decodeSpoolSku(rawText + ' ' + (st.detectedCode || ''))
      : null;
    const enrichedText = skuDecoded ? (rawText + ' ' + skuDecoded.label).trim() : rawText;

    if (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.extractSmartSignals) {
      const sig = SpoolmanDB.extractSmartSignals(enrichedText, {
        brand: (skuDecoded && skuDecoded.brand) || (st.remoteLookup && st.remoteLookup.brand) || '',
        material: (skuDecoded && skuDecoded.material) || '',
        colorName: (skuDecoded && skuDecoded.colorName) || (st.remoteLookup && st.remoteLookup.color) || ''
      });
      return sig;
    }
    return { raw: enrichedText, brand: '', material: '', colorName: '', weight: null, words: enrichedText ? enrichedText.toLowerCase().split(/\s+/) : [] };
  }

  function findExactLocalMatch(codeRaw) {
    const clean = String(codeRaw || '').trim().toLowerCase();
    if (!clean) return null;
    for (const entry of st.localSpools) {
      if (spoolHasCode(entry.spool, clean)) return entry.spool;
    }
    return null;
  }

  async function loadLocalSpools() {
    const raw = (window.PartVaultSpoolActions && window.PartVaultSpoolActions.getFilaments)
      ? window.PartVaultSpoolActions.getFilaments()
      : ((typeof Platform !== 'undefined' ? await Platform.getStorage('filaments_v1', []) : []) || []);
    st.localSpools = [];
    for (let i = 0; i < raw.length; i++) {
      const f = raw[i];
      if (!f || f.deleted) continue;
      st.localSpools.push({
        spool: f,
        lab: f.colorHex ? hexToLab(f.colorHex) : null,
        hay: `${f.code || ''} ${f.model || ''} ${f.type || ''} ${f.colorName || ''} ${f.barcode || ''} ${(Array.isArray(f.aliases) ? f.aliases.join(' ') : '')} ${f.location || ''} ${f.notes || ''}`.toLowerCase()
      });
    }
    $('pv-sr-cnt-local').textContent = String(st.localSpools.length);
  }

  async function loadSpoolmanCatalog() {
    if (typeof SpoolmanDB === 'undefined') return;
    try {
      await SpoolmanDB.ensureLoaded({ forceRefresh: false });
      const raw = typeof SpoolmanDB.getAllItems === 'function' ? SpoolmanDB.getAllItems() : [];
      st.smdbItems = [];
      for (let i = 0; i < raw.length; i++) {
        const it = raw[i];
        if (!it) continue;
        st.smdbItems.push({
          item: it,
          lab: it.colorHex ? hexToLab(it.colorHex) : null
        });
      }
      st.smdbLoaded = true;
      $('pv-sr-cnt-smdb').textContent = String(st.smdbItems.length);
    } catch {
      st.smdbLoaded = true;
      $('pv-sr-cnt-smdb').textContent = '0';
    }
  }

  function updateSampledUI(forceRender) {
    $('pv-sr-swatch').style.background = st.sampled.hex;
    $('pv-sr-hex').textContent = st.sampled.hex;
    if (st.sampled.ral) {
      $('pv-sr-ral').textContent = `≈ RAL ${st.sampled.ral.code}`;
      $('pv-sr-ral-name').textContent = `${st.sampled.ral.name} (ΔE ${st.sampled.ral.de.toFixed(1)})`;
    }
    if ($('pv-sr-bg-badge')) {
      $('pv-sr-bg-badge').classList.toggle('hidden', !st.sampled.isNeutralBg);
    }
    if (st.sampled.quality) {
      const q = $('pv-sr-quality');
      q.textContent = st.sampled.quality.text;
      q.dataset.level = st.sampled.quality.level;
    }
    positionReticle();
    const key = `${st.tab}|${st.useColor ? st.sampled.hex : 'nocol'}|${st.sampled.isNeutralBg ? 'bg' : 'fg'}|${st.matFilter}|${st.labelQuery}|${st.detectedCode}|${st.remoteLookup ? 'r1' : 'r0'}`;
    if (forceRender || key !== st.lastRenderKey) {
      st.lastRenderKey = key;
      renderResults();
    }
  }

  function switchTab(tab) {
    st.tab = tab;
    document.querySelectorAll('#pv-spool-rec [data-sr-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.srTab === tab);
    });
    $('pv-sr-cal-hex-wrap').classList.toggle('hidden', tab !== 'register');
    if (tab === 'register' && !st.smdbLoaded) {
      loadSpoolmanCatalog().then(() => { st.lastRenderKey = ''; renderResults(); });
    }
    st.lastRenderKey = '';
    renderResults();
  }

  function confidenceClass(pct) {
    if (pct >= 84) return 'conf-hi';
    if (pct >= 60) return 'conf-mid';
    return 'conf-lo';
  }

  function effectiveColorWeight(hasTextSig) {
    if (!st.useColor) return 0;
    if (!hasTextSig) return 1.0;
    // If reticle is on white sticker/background while text/OCR/barcode is present, de-weight color automatically!
    if (st.sampled.isNeutralBg) return 0.10;
    return 0.44;
  }

  function renderResults() {
    const listEl = $('pv-sr-results');
    const exactEl = $('pv-sr-exact-banner');
    if (!listEl || !exactEl) return;
    listEl.innerHTML = '';
    exactEl.classList.add('hidden');
    exactEl.innerHTML = '';

    const sig = buildCombinedTextSignals();
    const hasTextSig = !!(sig.brand || sig.material || sig.colorName || (sig.words && sig.words.length > 0));
    const exactLocal = st.detectedCode ? findExactLocalMatch(st.detectedCode) : null;

    if (exactLocal) {
      const rem = exactLocal.remainingGrams !== '' && exactLocal.remainingGrams !== undefined ? `${Math.round(Number(exactLocal.remainingGrams))} g` : '—';
      exactEl.classList.remove('hidden');
      exactEl.innerHTML = `
        <div class="pv-sr-exact-head">
          <span class="pv-sr-exact-dot" style="background:${exactLocal.colorHex || '#333'}"></span>
          <div class="pv-sr-exact-info">
            <div class="pv-sr-exact-tag">MATCH ESATTO 100% · ${st.detectedKind === 'nfc' ? 'NFC' : 'CODICE'}</div>
            <strong>${escapeHtml(`${exactLocal.model || ''} ${exactLocal.type || ''} — ${exactLocal.colorName || ''}`.trim())}</strong>
            <small>${escapeHtml([exactLocal.code, rem, exactLocal.location || ''].filter(Boolean).join(' · '))}</small>
          </div>
        </div>
        <div class="pv-sr-exact-acts">
          <button type="button" class="btn btn-xs btn-primary" id="pv-sr-ex-weigh">Pesa ora</button>
          <button type="button" class="btn btn-xs btn-copper" id="pv-sr-ex-refill" title="Ricarica al 100% come nuova bobina piena">+1 Bobina</button>
          <button type="button" class="btn btn-xs" id="pv-sr-ex-open">Apri Scheda</button>
          <button type="button" class="btn btn-xs" id="pv-sr-ex-copy">+ Copia</button>
          <button type="button" class="btn btn-xs btn-ghost" id="pv-sr-ex-next">Altra bobina</button>
        </div>`;
      $('pv-sr-ex-weigh').addEventListener('click', () => { close(); openWeighAction(exactLocal.id); });
      $('pv-sr-ex-open').addEventListener('click', () => { close(); openEditAction(exactLocal.id); });
      $('pv-sr-ex-copy').addEventListener('click', () => { close(); openCopyAsNewAction(exactLocal); });
      $('pv-sr-ex-next').addEventListener('click', resetScanSession);
      $('pv-sr-ex-refill').addEventListener('click', async () => {
        if (window.PartVaultSpoolActions && typeof window.PartVaultSpoolActions.quickRefillSpool === 'function') {
          const upd = await window.PartVaultSpoolActions.quickRefillSpool(exactLocal.id);
          if (upd) {
            buzz([12, 30, 12]);
            await loadLocalSpools();
            st.lastRenderKey = '';
            renderResults();
            toast(`${upd.code} ricaricata a ${upd.remainingGrams} g (Disponibile)!`, 'success');
          }
        }
      });
    }

    if (st.tab === 'local') {
      renderLocalMatches(listEl, sig, hasTextSig, exactLocal);
    } else {
      renderSpoolmanMatches(listEl, sig, hasTextSig);
    }
  }

  function renderLocalMatches(listEl, sig, hasTextSig, exactLocal) {
    if (st.localSpools.length === 0) {
      listEl.innerHTML = '<div class="pv-sr-empty">Nessuna bobina registrata in officina. Passa alla scheda <strong>Nuova Bobina (SpoolmanDB)</strong> per registrarla in un tap.</div>';
      return;
    }
    if (!hasTextSig && !exactLocal && !st.aiResult && !st.detectedCode && st.matFilter === 'all' && !st.allowColorOnlyBrowse) {
      listEl.innerHTML = `<div class="pv-sr-empty pv-sr-idle-prompt">
        <strong>Pronto al riconoscimento (${st.localSpools.length} bobine in officina)</strong>
        <p>Inquadra l'etichetta e premi <strong>Scansiona bobina</strong>, oppure avvicina un barcode / tag NFC.<br>Nessun risultato casuale finché non scansioniamo davvero.</p>
        <button type="button" id="pv-sr-enable-color-browse" class="btn btn-xs">Cerca solo per colore del mirino</button>
      </div>`;
      const cb = $('pv-sr-enable-color-browse');
      if (cb) cb.addEventListener('click', () => { st.allowColorOnlyBrowse = true; st.lastRenderKey = ''; renderResults(); });
      return;
    }

    const wCol = effectiveColorWeight(hasTextSig);
    const wTxt = 1 - wCol;
    const scored = [];

    for (const entry of st.localSpools) {
      const f = entry.spool;
      if (exactLocal && f.id === exactLocal.id) continue;
      if (!matchMaterialGroup(f.type, st.matFilter)) continue;

      let de = 99;
      let colPct = 0;
      if (st.useColor && st.sampled.lab && entry.lab) {
        de = deltaESpool(st.sampled.lab, entry.lab);
        colPct = colorScoreFromDe(de);
      }

      let txtPts = 0;
      let txtMax = 0;
      if (sig.brand) {
        txtMax += 40;
        const bLow = sig.brand.toLowerCase();
        if (entry.hay.includes(bLow)) txtPts += 40;
        else if (window.PVSearch && window.PVSearch.matchText(bLow, entry.hay)) txtPts += 34;
      }
      if (sig.material) {
        txtMax += 35;
        const mRatio = materialTextMatches(sig.material, f.type, entry.hay);
        txtPts += Math.round(35 * mRatio);
      }
      if (sig.colorName) {
        txtMax += 25;
        const cRatio = colorTextMatches(sig.colorName, `${f.colorName || ''} ${entry.hay}`);
        txtPts += Math.round(25 * cRatio);
      }
      if (sig.words && sig.words.length > 0 && txtMax === 0) {
        if (window.PVSearch && typeof window.PVSearch.scoreFields === 'function') {
          const fSc = window.PVSearch.scoreFields(sig.raw || sig.words.join(' '), [
            { text: f.code, weight: 3.5 },
            { text: f.model, weight: 3.0 },
            { text: f.type, weight: 2.8 },
            { text: f.colorName, weight: 2.8 },
            { text: f.notes, weight: 1.0 }
          ]);
          txtMax = 100;
          txtPts = Math.min(100, Math.round(fSc * 1.4));
        } else {
          txtMax = sig.words.length * 16;
          for (const w of sig.words) { if (entry.hay.includes(w)) txtPts += 16; }
        }
      }
      const txtPct = txtMax > 0 ? Math.round((txtPts / txtMax) * 100) : 0;

      let score;
      if (txtMax > 0 && st.useColor) score = Math.round(colPct * wCol + txtPct * wTxt);
      else if (txtMax > 0) score = txtPct;
      else if (st.useColor) score = colPct;
      else score = 50;

      // Boost if AI Vision specifically matched this workshop spool
      const aiMatchCode = st.aiResult && st.aiResult.matchedSpoolCode ? String(st.aiResult.matchedSpoolCode).trim().toLowerCase() : '';
      if (aiMatchCode && String(f.code || '').trim().toLowerCase() === aiMatchCode) {
        const aiC = Number(st.aiResult.matchConfidence || 85);
        score = Math.max(score, Math.min(99, Math.round(aiC)));
      }

      if (f.availability === 'Esaurito') score = Math.max(0, score - 12);
      scored.push({ entry, score, de });
    }

    scored.sort((a, b) => b.score - a.score || a.de - b.de);
    if (scored.length === 0) {
      listEl.innerHTML = '<div class="pv-sr-empty">Nessuna bobina locale corrisponde ai filtri attivi.</div>';
      return;
    }

    const top = scored.slice(0, 10);
    for (const row of top) {
      const f = row.entry.spool;
      const card = document.createElement('div');
      card.className = 'pv-sr-card';

      const split = document.createElement('div');
      split.className = 'pv-sr-split';
      split.innerHTML = `<i style="background:${st.useColor && !st.sampled.isNeutralBg ? st.sampled.hex : (f.colorHex || '#333')}"></i><i style="background:${f.colorHex || '#333'}"></i>`;

      const info = document.createElement('div');
      info.className = 'pv-sr-info';
      const rem = f.remainingGrams !== '' && f.remainingGrams !== undefined ? `${Math.round(Number(f.remainingGrams))} g` : '—';
      const deTxt = st.useColor && !st.sampled.isNeutralBg && row.de < 90 ? ` · ΔE ${row.de.toFixed(1)}` : '';
      const meta = [f.code, rem, f.availability || 'Disponibile', f.location || ''].filter(Boolean).join(' · ');

      info.innerHTML = `
        <div class="pv-sr-head">
          <strong>${escapeHtml(`${f.model || ''} ${f.type || ''}`.trim() || f.code)}</strong>
          <span class="pv-sr-conf ${confidenceClass(row.score)}">${row.score}%${deTxt}</span>
        </div>
        <div class="pv-sr-sub">${escapeHtml(f.colorName || f.colorHex || '')}</div>
        <div class="pv-sr-meta">${escapeHtml(meta)}</div>`;

      const acts = document.createElement('div');
      acts.className = 'pv-sr-acts';
      const bW = document.createElement('button');
      bW.type = 'button';
      bW.className = 'btn btn-xs btn-copper';
      bW.textContent = 'Pesa';
      bW.addEventListener('click', () => { close(); openWeighAction(f.id); });

      const bO = document.createElement('button');
      bO.type = 'button';
      bO.className = 'btn btn-xs btn-primary';
      bO.textContent = 'Apri';
      bO.addEventListener('click', () => { close(); openEditAction(f.id); });

      const bindableCode = String(
        st.detectedCode || (st.aiResult && st.aiResult.barcodeOrSku) || ''
      ).trim();
      if (bindableCode.length >= 4 && !spoolHasCode(f, bindableCode)) {
        const bBind = document.createElement('button');
        bBind.type = 'button';
        bBind.className = 'btn btn-xs';
        bBind.textContent = '+ Cod.';
        bBind.title = `Ricorda il codice "${bindableCode}" su ${f.code} per match istantaneo futuro`;
        bBind.addEventListener('click', async () => {
          bBind.disabled = true;
          const ok = await rememberCodeOnSpool(f.id, bindableCode);
          if (ok) toast(`Codice "${bindableCode}" associato a ${f.code}!`, 'success');
          else bBind.disabled = false;
        });
        acts.append(bBind);
      }
      acts.append(bW, bO);
      card.append(split, info, acts);
      listEl.appendChild(card);
    }
  }

  function renderSpoolmanMatches(listEl, sig, hasTextSig) {
    if (!st.smdbLoaded) {
      listEl.innerHTML = '<div class="pv-sr-empty">Caricamento catalogo SpoolmanDB…</div>';
      loadSpoolmanCatalog().then(() => { st.lastRenderKey = ''; renderResults(); });
      return;
    }

    const wCol = effectiveColorWeight(hasTextSig);
    const wTxt = 1 - wCol;
    const scored = [];
    const brandLow = (sig.brand || '').toLowerCase();
    const matLow = (sig.material || '').toLowerCase();
    const colLow = (sig.colorName || '').toLowerCase();

    for (let i = 0; i < st.smdbItems.length; i++) {
      const entry = st.smdbItems[i];
      const it = entry.item;
      if (!matchMaterialGroup(it.material, st.matFilter)) continue;

      let de = 99;
      let colPct = 0;
      if (st.useColor && st.sampled.lab && entry.lab) {
        de = deltaESpool(st.sampled.lab, entry.lab);
        colPct = colorScoreFromDe(de);
      }

      let txtPts = 0;
      let txtMax = 0;
      const itBrand = (it.manufacturer || '').toLowerCase();
      const itMat = (it.material || '').toLowerCase();
      const hay = it.searchText || `${itBrand} ${itMat} ${(it.name || '').toLowerCase()}`;

      if (brandLow) {
        txtMax += 40;
        if (itBrand === brandLow || itBrand.includes(brandLow) || brandLow.includes(itBrand)) txtPts += 40;
        else if (window.PVSearch && window.PVSearch.matchText(brandLow, itBrand)) txtPts += 34;
      }
      if (matLow) {
        txtMax += 35;
        txtPts += Math.round(35 * materialTextMatches(matLow, itMat, hay));
      }
      if (colLow) {
        txtMax += 25;
        txtPts += Math.round(25 * colorTextMatches(colLow, `${it.name || ''} ${hay}`));
      }
      if (sig.words && sig.words.length > 0 && txtMax === 0) {
        txtMax = Math.min(4, sig.words.length) * 18;
        for (const w of sig.words.slice(0, 4)) { if (hay.includes(w)) txtPts += 18; }
      }
      const txtPct = txtMax > 0 ? Math.round((txtPts / txtMax) * 100) : 0;

      let score;
      if (txtMax > 0 && st.useColor) score = Math.round(colPct * wCol + txtPct * wTxt);
      else if (txtMax > 0) score = txtPct;
      else if (st.useColor) score = colPct;
      else score = 40;

      if (score < 22 && hasTextSig) continue;
      scored.push({ entry, score, de });
    }

    scored.sort((a, b) => b.score - a.score || a.de - b.de);
    const top = scored.slice(0, 12);

    for (const row of top) {
      const it = row.entry.item;
      const tare = (it.spoolWeight !== null && it.spoolWeight !== undefined)
        ? it.spoolWeight
        : (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.inferTareGrams ? SpoolmanDB.inferTareGrams(it.manufacturer, it.material, it.spoolType) : null);

      const card = document.createElement('div');
      card.className = 'pv-sr-card';

      const split = document.createElement('div');
      split.className = 'pv-sr-split';
      split.innerHTML = `<i style="background:${st.useColor && !st.sampled.isNeutralBg ? st.sampled.hex : (it.colorHex || '#333')}"></i><i style="background:${it.colorHex || '#333'}"></i>`;

      const info = document.createElement('div');
      info.className = 'pv-sr-info';
      const deTxt = st.useColor && !st.sampled.isNeutralBg && row.de < 90 ? ` · ΔE ${row.de.toFixed(1)}` : '';
      const metaBits = [
        it.weight ? `${it.weight} g` : '',
        tare !== null && tare !== undefined ? `Tara ${tare} g` : '',
        it.extruderTemp ? `Ugello ${it.extruderTemp}°C` : ''
      ].filter(Boolean).join(' · ');

      info.innerHTML = `
        <div class="pv-sr-head">
          <strong>${escapeHtml(`${it.manufacturer} ${it.material}`.trim())}</strong>
          <span class="pv-sr-conf ${confidenceClass(row.score)}">${row.score}%${deTxt}</span>
        </div>
        <div class="pv-sr-sub">${escapeHtml(it.name || it.colorName || '')}</div>
        <div class="pv-sr-meta">${escapeHtml(metaBits || 'SpoolmanDB')}</div>`;

      const acts = document.createElement('div');
      acts.className = 'pv-sr-acts';
      const bAdd = document.createElement('button');
      bAdd.type = 'button';
      bAdd.className = 'btn btn-xs btn-primary';
      bAdd.textContent = 'Compila';
      bAdd.addEventListener('click', () => {
        close();
        prefillFromSpoolman(it, tare);
      });
      acts.appendChild(bAdd);
      card.append(split, info, acts);
      listEl.appendChild(card);
    }

    // Fallback card: "Crea da dati rilevati"
    const inferredBrand = sig.brand || (st.remoteLookup && st.remoteLookup.brand) || '';
    const inferredMat = sig.material || (st.matFilter !== 'all' ? st.matFilter : 'PETG');
    const inferredCol = sig.colorName || (st.sampled.ral ? st.sampled.ral.name : 'Personalizzato');
    const inferredTare = (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.inferTareGrams)
      ? SpoolmanDB.inferTareGrams(inferredBrand, inferredMat, '')
      : null;

    const customCard = document.createElement('div');
    customCard.className = 'pv-sr-card pv-sr-card-custom';
    customCard.innerHTML = `
      <div class="pv-sr-split"><i style="background:${st.sampled.hex}"></i><i style="background:${st.sampled.hex}"></i></div>
      <div class="pv-sr-info">
        <div class="pv-sr-head"><strong>Crea da dati rilevati</strong></div>
        <div class="pv-sr-sub">${escapeHtml([inferredBrand || 'Generico', inferredMat, inferredCol].filter(Boolean).join(' · '))}</div>
        <div class="pv-sr-meta">${escapeHtml([st.sampled.hex, st.sampled.ral ? `≈ RAL ${st.sampled.ral.code}` : '', inferredTare !== null ? `Tara stimata ${inferredTare} g` : '', st.detectedCode ? `Cod: ${st.detectedCode.slice(0, 18)}` : ''].filter(Boolean).join(' · '))}</div>
      </div>`;
    const bCust = document.createElement('button');
    bCust.type = 'button';
    bCust.className = 'btn btn-xs btn-copper';
    bCust.textContent = '+ Usa Dati';
    bCust.addEventListener('click', () => {
      close();
      openNewPrefilledAction({
        model: inferredBrand || 'Generico',
        type: inferredMat,
        colorName: inferredCol,
        colorHex: st.sampled.hex,
        initialGrams: sig.weight || 1000,
        tareGrams: inferredTare,
        barcode: st.detectedKind === 'barcode' ? st.detectedCode : '',
        notes: st.sampled.ral ? `[Colore calibrato da bobina ${st.sampled.hex} ≈ RAL ${st.sampled.ral.code}]` : ''
      });
    });
    const aWrap = document.createElement('div');
    aWrap.className = 'pv-sr-acts';
    aWrap.appendChild(bCust);
    customCard.appendChild(aWrap);
    listEl.appendChild(customCard);
  }

  // ---------------------------------------------------------------------------
  // Azioni Studio (Pesa / Apri / Copia / Compila Nuova)
  // ---------------------------------------------------------------------------
  function openWeighAction(filId) {
    if (window.PartVaultSpoolActions && window.PartVaultSpoolActions.openWeigh) {
      window.PartVaultSpoolActions.openWeigh(filId);
    }
  }

  function openEditAction(filId) {
    if (window.PartVaultSpoolActions && window.PartVaultSpoolActions.openFilament) {
      window.PartVaultSpoolActions.openFilament(filId);
    }
  }

  function openNewPrefilledAction(data) {
    if (window.PartVaultSpoolActions && window.PartVaultSpoolActions.openNewPrefilled) {
      window.PartVaultSpoolActions.openNewPrefilled(data);
    }
  }

  function openCopyAsNewAction(f) {
    openNewPrefilledAction({
      model: f.model || '',
      type: f.type || '',
      colorName: f.colorName || '',
      colorHex: f.colorHex || '#1a1d22',
      initialGrams: f.initialGrams || 1000,
      tareGrams: f.tareGrams,
      pricePerKg: f.pricePerKg,
      barcode: f.barcode || '',
      purchaseUrl: f.purchaseUrl || '',
      notes: f.notes || ''
    });
  }

  function prefillFromSpoolman(it, inferredTare) {
    const useReal = st.useColor && !st.sampled.isNeutralBg && st.useCalibratedHex && st.sampled && st.sampled.hex;
    const chosenHex = useReal ? st.sampled.hex : (it.colorHex || '#1a1d22');
    const specNote = (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.formatSpecsNote) ? SpoolmanDB.formatSpecsNote(it) : '';
    const calNote = useReal
      ? `[Colore calibrato da bobina ${st.sampled.hex}${st.sampled.ral ? ' ≈ RAL ' + st.sampled.ral.code : ''}]`
      : '';
    const notes = [specNote, calNote].filter(Boolean).join('\n');

    openNewPrefilledAction({
      model: it.manufacturer || '',
      type: it.material || '',
      colorName: it.colorName || it.name || '',
      colorHex: chosenHex,
      initialGrams: it.weight || 1000,
      tareGrams: inferredTare,
      barcode: st.detectedKind === 'barcode' ? st.detectedCode : '',
      notes
    });
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function writeNfcSpoolTag(spoolCode) {
    if (!('NDEFReader' in window)) {
      toast('Scrittura Tag NFC disponibile solo su Android Chrome.');
      return false;
    }
    const clean = String(spoolCode || '').trim().toUpperCase();
    if (!clean) return false;
    try {
      const ndef = new window.NDEFReader();
      toast(`Avvicina un tag NFC NTAG213 per scrivere ${clean}…`, 'info');
      await ndef.write({
        records: [{ recordType: 'text', data: `PV:FIL:${clean}` }]
      });
      buzz([15, 35, 20]);
      toast(`Tag NFC scritto con successo: PV:FIL:${clean}`, 'success');
      return true;
    } catch (err) {
      toast('Errore scrittura NFC: ' + (err && err.message ? err.message : 'riprova avvicinando il tag.'), 'error');
      return false;
    }
  }

  let _autoWakeLock = null;
  async function acquireAutoWakeLock() {
    if (!('wakeLock' in navigator) || _autoWakeLock) return;
    try {
      _autoWakeLock = await navigator.wakeLock.request('screen');
      _autoWakeLock.addEventListener('release', () => { _autoWakeLock = null; });
    } catch { _autoWakeLock = null; }
  }
  function releaseAutoWakeLock() {
    if (_autoWakeLock) {
      try { _autoWakeLock.release(); } catch { /* ignore */ }
      _autoWakeLock = null;
    }
  }

  async function open({ tab = 'local', onClose = null } = {}) {
    acquireAutoWakeLock();
    buildUI();
    if (typeof Platform !== 'undefined' && Platform.secureSecretInputs) Platform.secureSecretInputs();
    st.open = true;
    st.onCloseHook = typeof onClose === 'function' ? onClose : null;
    st.tab = tab === 'register' ? 'register' : 'local';
    st.wbGain = null;
    st.labHistory = [];
    st.useColor = true;
    st.useCalibratedHex = true;
    st.matFilter = 'all';
    st.labelQuery = '';
    st.detectedCode = '';
    st.detectedKind = '';
    st.detectedHintText = '';
    st.remoteLookup = null;
    st.remoteLookupCode = '';
    st.aiResult = null;
    st.lastShotBase64 = '';
    st.lastCropBase64 = '';
    st.extraShotBase64 = '';
    st.barcode1dCandidate = '';
    st.barcode1dHits = 0;
    st.hasTorchCap = false;
    st.fullSourceCanvas = null;
    st.allowColorOnlyBrowse = false;
    st.nx = 0.5;
    st.ny = 0.68;
    st.lastRenderKey = '';
    renderAiResultCard();
    if ($('pv-sr-lowlight-btn')) $('pv-sr-lowlight-btn').classList.add('hidden');

    const initLab = rgbToLab(45, 52, 60);
    st.sampled = { rgb: [45, 52, 60], rawRgb: [45, 52, 60], hex: '#2D343C', lab: initLab, ral: closestRal(initLab), chroma: 5, isNeutralBg: false, quality: null };

    $('pv-sr-use-color').checked = true;
    $('pv-sr-use-cal-hex').checked = true;
    $('pv-sr-label-input').value = '';
    $('pv-sr-label-clear').classList.add('hidden');
    $('pv-sr-code-pill').classList.add('hidden');
    setOcrProgressUI(false);
    $('pv-sr-wb').classList.remove('active');
    $('pv-sr-wb').innerHTML = `${IC.wb}<span>Bianco</span>`;
    $('pv-sr-mat-chips').querySelectorAll('[data-mat]').forEach((x) => x.classList.toggle('active', x.dataset.mat === 'all'));

    $('pv-spool-rec').classList.remove('hidden');
    if (typeof window.PVSyncThemeColor === 'function') window.PVSyncThemeColor();
    positionReticle();
    switchTab(st.tab);

    await loadLocalSpools();
    if (!st.smdbLoaded) loadSpoolmanCatalog();
    updateSampledUI(true);
    await startCamera();
  }

  function close() {
    if (!st.open) return;
    releaseAutoWakeLock();
    st.open = false;
    stopCamera();
    stopNfcScan();
    setOcrProgressUI(false);
    if (st.speechRec) { try { st.speechRec.stop(); } catch { /* ignore */ } st.speechRec = null; }
    const el = $('pv-spool-rec');
    if (el) el.classList.add('hidden');
    if (typeof window.PVSyncThemeColor === 'function') window.PVSyncThemeColor();
    if (typeof st.onCloseHook === 'function') {
      try { st.onCloseHook(); } catch { /* ignore */ }
    }
  }

  function isOpen() {
    return st.open;
  }

  return { open, close, isOpen, writeNfcSpoolTag };
})();
