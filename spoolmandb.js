// PartVault v4.3 — SpoolmanDB Live Filament Catalog, Strict Color Filter & Spool Tare Engine
// Fonte pubblica gratuita (zero API key): https://donkie.github.io/SpoolmanDB/filaments.json
// - Cache locale IndexedDB (7 giorni) per ricerche istantanee anche offline
// - Catalogo starter integrato (Bambu Lab, Sunlu, eSUN, Polymaker, Prusament, Elegoo) come fallback offline immediato
// - Preset tara bobine vuote per il calcolatore "Pesa Bobina"

const SpoolmanDB = (() => {
  const REMOTE_URL = 'https://donkie.github.io/SpoolmanDB/filaments.json';
  const CACHE_KEY = 'spoolmandb_filaments_v1';
  const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 giorni

  const TARE_PRESETS = [
    { label: 'Bambu Riutil.', grams: 250, hint: 'Bobina plastica Bambu Lab (grigia/nera)' },
    { label: 'Bambu Alta Temp', grams: 265, hint: 'Bobina plastica Bambu Lab High-Temp' },
    { label: 'Bambu Cartone', grams: 215, hint: 'Bobina cartone Bambu' },
    { label: 'Sunlu Plastica', grams: 135, hint: 'Bobina plastica standard Sunlu / Jayo' },
    { label: 'eSUN Cartone', grams: 160, hint: 'Bobina cartone eSUN' },
    { label: 'Polymaker Cart.', grams: 140, hint: 'Bobina cartone Polymaker' },
    { label: 'Prusament', grams: 201, hint: 'Bobina Prusament (cartone + plastica)' },
    { label: 'Elegoo Cartone', grams: 165, hint: 'Bobina cartone Elegoo' },
    { label: 'Refill / Senza', grams: 0, hint: 'Solo filamento senza bobina' }
  ];

  // Fallback offline immediato con i filamenti da officina più comuni
  const STARTER_FILAMENTS = [
    { id: 'st-bl-pla-blk', manufacturer: 'Bambu Lab', name: 'PLA Basic Black', material: 'PLA', color_hex: '000000', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 220, bed_temp: 55, density: 1.24 },
    { id: 'st-bl-pla-wht', manufacturer: 'Bambu Lab', name: 'PLA Basic Jade White', material: 'PLA', color_hex: 'ffffff', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 220, bed_temp: 55, density: 1.24 },
    { id: 'st-bl-pla-gry', manufacturer: 'Bambu Lab', name: 'PLA Basic Gray', material: 'PLA', color_hex: '8e9089', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 220, bed_temp: 55, density: 1.24 },
    { id: 'st-bl-plam-chr', manufacturer: 'Bambu Lab', name: 'PLA Matte Charcoal', material: 'PLA Matte', color_hex: '1b1d1e', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 220, bed_temp: 55, density: 1.32 },
    { id: 'st-bl-plam-red', manufacturer: 'Bambu Lab', name: 'PLA Matte Scarlet Red', material: 'PLA Matte', color_hex: 'de4343', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 220, bed_temp: 55, density: 1.32 },
    { id: 'st-bl-petgcf-blk', manufacturer: 'Bambu Lab', name: 'PETG-CF Black', material: 'PETG-CF', color_hex: '1e2024', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 255, bed_temp: 70, density: 1.25 },
    { id: 'st-bl-petgcf-tit', manufacturer: 'Bambu Lab', name: 'PETG-CF Titan Gray', material: 'PETG-CF', color_hex: '565656', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 255, bed_temp: 70, density: 1.25 },
    { id: 'st-bl-petghf-blk', manufacturer: 'Bambu Lab', name: 'PETG HF Black', material: 'PETG', color_hex: '1a1a1a', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 245, bed_temp: 70, density: 1.28 },
    { id: 'st-bl-petghf-red', manufacturer: 'Bambu Lab', name: 'PETG HF Red', material: 'PETG', color_hex: 'c12e1f', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 245, bed_temp: 70, density: 1.28 },
    { id: 'st-bl-petghf-blu', manufacturer: 'Bambu Lab', name: 'PETG HF Blue', material: 'PETG', color_hex: '002e96', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 245, bed_temp: 70, density: 1.28 },
    { id: 'st-bl-abs-blk', manufacturer: 'Bambu Lab', name: 'ABS Black', material: 'ABS', color_hex: '000000', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 260, bed_temp: 90, density: 1.05 },
    { id: 'st-bl-asa-blk', manufacturer: 'Bambu Lab', name: 'ASA Black', material: 'ASA', color_hex: '181a1c', weight: 1000, spool_weight: 265, spool_type: 'plastic', extruder_temp: 260, bed_temp: 100, density: 1.05 },
    { id: 'st-bl-asa-gry', manufacturer: 'Bambu Lab', name: 'ASA Gray', material: 'ASA', color_hex: '8a949e', weight: 1000, spool_weight: 265, spool_type: 'plastic', extruder_temp: 260, bed_temp: 100, density: 1.05 },
    { id: 'st-bl-pa6cf-blk', manufacturer: 'Bambu Lab', name: 'PA6-CF Black', material: 'PA6-CF', color_hex: '1c1e21', weight: 1000, spool_weight: 265, spool_type: 'plastic', extruder_temp: 290, bed_temp: 100, density: 1.15 },
    { id: 'st-bl-pahtcf-blk', manufacturer: 'Bambu Lab', name: 'PAHT-CF Black', material: 'PAHT-CF', color_hex: '17191c', weight: 1000, spool_weight: 265, spool_type: 'plastic', extruder_temp: 290, bed_temp: 100, density: 1.16 },
    { id: 'st-bl-tpu-blk', manufacturer: 'Bambu Lab', name: 'TPU 95A HF Black', material: 'TPU 95A', color_hex: '15171a', weight: 1000, spool_weight: 250, spool_type: 'plastic', extruder_temp: 230, bed_temp: 35, density: 1.22 },
    { id: 'st-sun-plap-blk', manufacturer: 'Sunlu', name: 'PLA+ Black', material: 'PLA+', color_hex: '141414', weight: 1000, spool_weight: 135, spool_type: 'plastic', extruder_temp: 215, bed_temp: 60, density: 1.24 },
    { id: 'st-sun-plap-gry', manufacturer: 'Sunlu', name: 'PLA+ Grey', material: 'PLA+', color_hex: '7a7d82', weight: 1000, spool_weight: 135, spool_type: 'plastic', extruder_temp: 215, bed_temp: 60, density: 1.24 },
    { id: 'st-sun-petg-blk', manufacturer: 'Sunlu', name: 'PETG Black', material: 'PETG', color_hex: '1a1c20', weight: 1000, spool_weight: 135, spool_type: 'plastic', extruder_temp: 235, bed_temp: 75, density: 1.27 },
    { id: 'st-sun-petg-clr', manufacturer: 'Sunlu', name: 'PETG Transparent', material: 'PETG', color_hex: 'e2e8f0', weight: 1000, spool_weight: 135, spool_type: 'plastic', extruder_temp: 235, bed_temp: 75, density: 1.27, translucent: true },
    { id: 'st-esun-plap-blk', manufacturer: 'eSUN', name: 'PLA+ Black', material: 'PLA+', color_hex: '1a1a1a', weight: 1000, spool_weight: 160, spool_type: 'cardboard', extruder_temp: 215, bed_temp: 60, density: 1.23 },
    { id: 'st-esun-plap-red', manufacturer: 'eSUN', name: 'PLA+ Fire Engine Red', material: 'PLA+', color_hex: 'c81d25', weight: 1000, spool_weight: 160, spool_type: 'cardboard', extruder_temp: 215, bed_temp: 60, density: 1.23 },
    { id: 'st-esun-petg-blk', manufacturer: 'eSUN', name: 'PETG Solid Black', material: 'PETG', color_hex: '1c1e22', weight: 1000, spool_weight: 160, spool_type: 'cardboard', extruder_temp: 240, bed_temp: 75, density: 1.27 },
    { id: 'st-esun-abs-blk', manufacturer: 'eSUN', name: 'ABS+ Black', material: 'ABS+', color_hex: '181818', weight: 1000, spool_weight: 160, spool_type: 'cardboard', extruder_temp: 250, bed_temp: 100, density: 1.06 },
    { id: 'st-poly-asa-blk', manufacturer: 'Polymaker', name: 'PolyLite ASA Black', material: 'ASA', color_hex: '1d1e20', weight: 1000, spool_weight: 140, spool_type: 'cardboard', extruder_temp: 250, bed_temp: 90, density: 1.12 },
    { id: 'st-poly-petg-blk', manufacturer: 'Polymaker', name: 'PolyLite PETG Black', material: 'PETG', color_hex: '1c1f24', weight: 1000, spool_weight: 140, spool_type: 'cardboard', extruder_temp: 235, bed_temp: 75, density: 1.25 },
    { id: 'st-poly-pa6cf-blk', manufacturer: 'Polymaker', name: 'Fiberon PA6-CF20 Black', material: 'PA6-CF', color_hex: '1c1d1f', weight: 500, spool_weight: 140, spool_type: 'cardboard', extruder_temp: 290, bed_temp: 50, density: 1.17 },
    { id: 'st-pru-petg-blk', manufacturer: 'Prusament', name: 'PETG Jet Black', material: 'PETG', color_hex: '1b1c1e', weight: 1000, spool_weight: 201, spool_type: 'plastic', extruder_temp: 250, bed_temp: 85, density: 1.27 },
    { id: 'st-pru-petg-org', manufacturer: 'Prusament', name: 'PETG Prusa Orange', material: 'PETG', color_hex: 'eb6f1b', weight: 1000, spool_weight: 201, spool_type: 'plastic', extruder_temp: 250, bed_temp: 85, density: 1.27 },
    { id: 'st-pru-asa-blk', manufacturer: 'Prusament', name: 'ASA Jet Black', material: 'ASA', color_hex: '18191b', weight: 850, spool_weight: 201, spool_type: 'plastic', extruder_temp: 260, bed_temp: 105, density: 1.07 },
    { id: 'st-ele-plap-blk', manufacturer: 'Elegoo', name: 'Rapid PLA+ Black', material: 'PLA+', color_hex: '181a1d', weight: 1000, spool_weight: 165, spool_type: 'cardboard', extruder_temp: 220, bed_temp: 60, density: 1.24 },
    { id: 'st-ele-petg-blk', manufacturer: 'Elegoo', name: 'Rapid PETG Black', material: 'PETG', color_hex: '1c1e22', weight: 1000, spool_weight: 165, spool_type: 'cardboard', extruder_temp: 245, bed_temp: 75, density: 1.27 }
  ];

  let items = [];
  let sourceMode = 'unloaded'; // 'unloaded' | 'starter' | 'cache' | 'remote'
  let loadedAt = 0;
  let loadPromise = null;

  function normalizeHex(rawHex, rawHexes) {
    let h = rawHex || (Array.isArray(rawHexes) && rawHexes[0]) || '';
    h = String(h).trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(h)) {
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return '#374151';
    return '#' + h.toLowerCase();
  }

  function extractCleanColorName(name, material) {
    let s = String(name || '').trim();
    if (!s) return 'Nero';
    if (material) {
      const escapedMat = String(material).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      s = s.replace(new RegExp('^' + escapedMat + '\\s*(?:Basic|Matte|HF|Pro|Rapid|Silk|Lite|Plus|\\+)?\\s*', 'i'), '').trim();
    }
    s = s.replace(/^(?:PolyLite|PolyTerra|PolyMax|Prusament|Rapid|Basic|Matte|Silk|Pro|High\s*Speed|HF|CF|GF)\s+/i, '').trim();
    return s || String(name || '').trim();
  }

  function normalizeList(rawArr) {
    if (!Array.isArray(rawArr)) return [];
    const out = [];
    for (let i = 0; i < rawArr.length; i++) {
      const r = rawArr[i];
      if (!r || (!r.name && !r.manufacturer)) continue;
      const manufacturer = String(r.manufacturer || '').trim() || 'Generico';
      const name = String(r.name || '').trim() || 'Standard';
      const material = String(r.material || '').trim() || 'PLA';
      const colorHex = normalizeHex(r.color_hex, r.color_hexes);
      const weight = (r.weight !== undefined && r.weight !== null && !isNaN(Number(r.weight)) && Number(r.weight) > 0)
        ? Math.round(Number(r.weight))
        : 1000;
      const spoolWeight = (r.spool_weight !== undefined && r.spool_weight !== null && !isNaN(Number(r.spool_weight)) && Number(r.spool_weight) >= 0)
        ? Math.round(Number(r.spool_weight))
        : null;
      const spoolType = String(r.spool_type || '').trim();
      const extruderTemp = (r.extruder_temp !== undefined && r.extruder_temp !== null && !isNaN(Number(r.extruder_temp)))
        ? Math.round(Number(r.extruder_temp))
        : null;
      const bedTemp = (r.bed_temp !== undefined && r.bed_temp !== null && !isNaN(Number(r.bed_temp)))
        ? Math.round(Number(r.bed_temp))
        : null;
      const density = (r.density !== undefined && r.density !== null && !isNaN(Number(r.density)))
        ? Math.round(Number(r.density) * 100) / 100
        : null;
      const finish = String(r.finish || '').trim();
      const colorName = extractCleanColorName(name, material);
      const searchText = `${manufacturer} ${material} ${name} ${colorName} ${finish} ${spoolType}`.toLowerCase();

      out.push({
        id: r.id || `smdb_${i}`,
        manufacturer,
        name,
        material,
        colorName,
        colorHex,
        weight,
        spoolWeight,
        spoolType,
        extruderTemp,
        bedTemp,
        density,
        finish,
        translucent: !!r.translucent,
        glow: !!r.glow,
        searchText
      });
    }
    return out;
  }

  function compactForCache(normList) {
    return normList.map((it) => ({
      id: it.id,
      manufacturer: it.manufacturer,
      name: it.name,
      material: it.material,
      color_hex: it.colorHex.replace(/^#/, ''),
      weight: it.weight,
      spool_weight: it.spoolWeight,
      spool_type: it.spoolType,
      extruder_temp: it.extruderTemp,
      bed_temp: it.bedTemp,
      density: it.density,
      finish: it.finish,
      translucent: it.translucent ? 1 : 0,
      glow: it.glow ? 1 : 0
    }));
  }

  async function ensureLoaded({ forceRefresh = false } = {}) {
    if (!forceRefresh && items.length > 0 && (sourceMode === 'remote' || sourceMode === 'cache')) {
      return getStatus();
    }
    if (loadPromise && !forceRefresh) return loadPromise;

    loadPromise = (async () => {
      // 1) Try IndexedDB cache first (instant, works offline)
      if (!forceRefresh && typeof PartDB !== 'undefined' && PartDB.getCache) {
        const cached = await PartDB.getCache(CACHE_KEY);
        if (cached && Array.isArray(cached.value) && cached.value.length > 50) {
          items = normalizeList(cached.value);
          sourceMode = 'cache';
          loadedAt = cached.updatedAt || Date.now();
          // If cache is still fresh (< 7 days), return immediately
          if (Date.now() - loadedAt < CACHE_TTL_MS) {
            return getStatus();
          }
        }
      }

      // 2) Load starter pack immediately if memory is still empty
      if (items.length === 0) {
        items = normalizeList(STARTER_FILAMENTS);
        sourceMode = 'starter';
      }

      // 3) Fetch full live SpoolmanDB JSON when online
      if (navigator.onLine) {
        try {
          let res;
          if (typeof AbortController !== 'undefined') {
            const ctrl = new AbortController();
            const tm = setTimeout(() => ctrl.abort(), 20000);
            try {
              res = await fetch(REMOTE_URL, { cache: 'no-cache', signal: ctrl.signal });
            } finally {
              clearTimeout(tm);
            }
          } else {
            res = await fetch(REMOTE_URL, { cache: 'no-cache' });
          }
          if (res.ok) {
            const raw = await res.json();
            if (Array.isArray(raw) && raw.length > 50) {
              items = normalizeList(raw);
              sourceMode = 'remote';
              loadedAt = Date.now();
              if (typeof PartDB !== 'undefined' && PartDB.setCache) {
                await PartDB.setCache(CACHE_KEY, compactForCache(items));
              }
            }
          }
        } catch (err) {
          console.warn('SpoolmanDB fetch offline/rimandato, uso cache locale:', err);
        }
      }

      return getStatus();
    })();

    try {
      return await loadPromise;
    } finally {
      loadPromise = null;
    }
  }

  function getStatus() {
    return {
      count: items.length,
      source: sourceMode,
      loadedAt
    };
  }


  // ---------- Strict Color Filter Engine (RGB/HSL Perceptual Distance + IT/EN Synonyms) ----------
  function hexToRgb(hex) {
    const h = normalizeHex(hex).slice(1);
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16)
    };
  }

  function rgbToHsl(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
      else if (max === gn) h = ((bn - rn) / d + 2) * 60;
      else h = ((rn - gn) / d + 4) * 60;
    }
    return { h, s, l };
  }

  function redmeanDist(c1, c2) {
    const rMean = (c1.r + c2.r) * 0.5;
    const dr = c1.r - c2.r;
    const dg = c1.g - c2.g;
    const db = c1.b - c2.b;
    return Math.sqrt(
      (2 + rMean / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rMean) / 256) * db * db
    );
  }

  function hueDiff(h1, h2) {
    const d = Math.abs(h1 - h2) % 360;
    return d > 180 ? 360 - d : d;
  }

  // Italian preset names -> English/Italian search keywords for strict color verification
  const COLOR_KEYWORDS = {
    'nero': ['black', 'nero', 'jet', 'obsidian', 'onyx', 'ebony', 'midnight', 'charcoal'],
    'nero carbonio': ['black', 'nero', 'charcoal', 'carbon', 'obsidian', 'matte black', 'jet'],
    'antracite': ['anthracite', 'antracite', 'charcoal', 'dark gray', 'dark grey', 'graphite', 'grafite', 'gunmetal', 'slate', 'titan'],
    'grigio': ['gray', 'grey', 'grigio', 'ash', 'slate', 'stone', 'titan', 'steel', 'silver', 'graphite'],
    'grigio chiaro': ['light gray', 'light grey', 'grigio chiaro', 'ash', 'silver', 'pearl', 'fog', 'mist', 'platinum'],
    'bianco': ['white', 'bianco', 'snow', 'jade', 'pure white', 'cold white', 'polar'],
    'avorio': ['ivory', 'avorio', 'warm white', 'bone', 'cream', 'off-white', 'off white', 'vanilla', 'milk'],
    'beige': ['beige', 'sand', 'sabbia', 'tan', 'khaki', 'desert', 'oat', 'almond', 'linen', 'latte'],
    'legno': ['wood', 'legno', 'oak', 'walnut', 'pine', 'bamboo', 'birch', 'cedar', 'teak', 'cork', 'mahogany'],
    'marrone': ['brown', 'marrone', 'chocolate', 'coffee', 'espresso', 'cocoa', 'chestnut', 'umber', 'terra', 'walnut'],
    'bordeaux': ['bordeaux', 'burgundy', 'maroon', 'wine', 'crimson', 'oxblood', 'dark red', 'ruby', 'plum'],
    'rosso': ['red', 'rosso', 'scarlet', 'crimson', 'ruby', 'cherry', 'vermilion', 'fire', 'carmine'],
    'corallo': ['coral', 'corallo', 'salmon', 'salmone', 'peach', 'terracotta', 'flamingo'],
    'arancione': ['orange', 'arancione', 'tangerine', 'pumpkin', 'apricot', 'sunset', 'prusa orange'],
    'ambra': ['amber', 'ambra', 'honey', 'caramel', 'ochre', 'copper'],
    'giallo': ['yellow', 'giallo', 'lemon', 'sunflower', 'canary', 'butter', 'daffodil', 'banana'],
    'senape': ['mustard', 'senape', 'ochre', 'ocra', 'gold', 'turmeric', 'honey'],
    'giallo fluo': ['neon yellow', 'fluo', 'fluorescent', 'hi-vis', 'highlighter', 'lime yellow', 'chartreuse', 'electric yellow'],
    'verde lime': ['lime', 'chartreuse', 'neon green', 'bright green', 'apple green', 'mint', 'spring green'],
    'verde': ['green', 'verde', 'emerald', 'jade', 'grass', 'leaf', 'kelly', 'bambu green', 'clover'],
    'verde bosco': ['forest', 'bosco', 'dark green', 'pine', 'hunter', 'evergreen', 'british racing', 'spruce'],
    'verde militare': ['olive', 'oliva', 'army', 'military', 'militare', 'khaki', 'sage', 'moss', 'camo'],
    'petrolio': ['teal', 'petrol', 'petrolio', 'ottanio', 'pine', 'dark cyan', 'peacock'],
    'turchese': ['turquoise', 'turchese', 'cyan', 'ciano', 'aqua', 'mint', 'lagoon', 'seafoam'],
    'azzurro': ['sky', 'azzurro', 'light blue', 'baby blue', 'ice blue', 'cyan', 'cerulean', 'powder blue', 'glacier'],
    'blu': ['blue', 'blu', 'royal', 'azure', 'sapphire', 'cobalt', 'ocean', 'marine'],
    'blu cobalto': ['cobalt', 'cobalto', 'royal', 'sapphire', 'ultramarine', 'electric blue', 'blue'],
    'blu navy': ['navy', 'dark blue', 'midnight blue', 'indigo', 'marine', 'deep blue', 'prussian'],
    'viola': ['purple', 'viola', 'violet', 'amethyst', 'grape', 'plum', 'indigo'],
    'lilla': ['lilac', 'lilla', 'lavender', 'lavanda', 'mauve', 'pastel purple', 'orchid', 'periwinkle'],
    'magenta': ['magenta', 'fuchsia', 'fucsia', 'hot pink', 'berry', 'raspberry', 'cerise'],
    'rosa': ['pink', 'rosa', 'rose', 'sakura', 'blush', 'pastel pink', 'bubblegum', 'flamingo'],
    'oro': ['gold', 'oro', 'golden', 'champagne', 'brass'],
    'argento': ['silver', 'argento', 'chrome', 'metallic gray', 'steel', 'platinum', 'titanium'],
    'rame': ['copper', 'rame', 'rose gold', 'metallic orange'],
    'bronzo': ['bronze', 'bronzo', 'antique gold', 'brass', 'brown metallic'],
    'trasparente': ['transparent', 'trasparente', 'clear', 'natural', 'translucent', 'crystal', 'glass', 'ice'],
    'fosforescente': ['glow', 'fosforescente', 'luminous', 'phosphor', 'gitd']
  };

  function scoreColorMatch(item, colorFilter) {
    if (!colorFilter || (!colorFilter.hex && !colorFilter.name)) return { matched: true, dist: 0 };

    const targetName = String(colorFilter.name || '').trim().toLowerCase();
    const textHay = `${item.name} ${item.colorName} ${item.finish}`.toLowerCase();

    // Special physical optical properties: Transparent & Glow-in-the-dark
    if (targetName === 'trasparente' || targetName === 'transparent' || targetName === 'clear') {
      const ok = !!item.translucent || /\b(transparent|trasparente|clear|translucent|natural|crystal)\b/i.test(textHay);
      return { matched: ok, dist: ok ? (item.translucent ? 5 : 20) : 999 };
    }
    if (targetName === 'fosforescente' || targetName.includes('glow')) {
      const ok = !!item.glow || /\b(glow|fosforescente|luminous|gitd)\b/i.test(textHay);
      return { matched: ok, dist: ok ? (item.glow ? 5 : 20) : 999 };
    }

    const tRgb = hexToRgb(colorFilter.hex || '#374151');
    const iRgb = hexToRgb(item.colorHex || '#374151');
    const tHsl = rgbToHsl(tRgb.r, tRgb.g, tRgb.b);
    const iHsl = rgbToHsl(iRgb.r, iRgb.g, iRgb.b);
    const dist = redmeanDist(tRgb, iRgb);

    const kws = COLOR_KEYWORDS[targetName] || (targetName ? [targetName] : []);
    const kwHit = kws.some((k) => textHay.includes(k));

    // Metallic / Wood presets: prefer keyword + compatible color distance
    if (targetName === 'oro' || targetName === 'rame' || targetName === 'bronzo' || targetName === 'legno') {
      const ok = (kwHit && dist < 240) || (dist < 105 && hueDiff(tHsl.h, iHsl.h) <= 24);
      return { matched: ok, dist: ok ? (kwHit ? dist * 0.7 : dist) : 999 };
    }
    if (targetName === 'argento') {
      const ok = (kwHit && iHsl.s < 0.25) || (iHsl.s < 0.14 && iHsl.l >= 0.58 && iHsl.l <= 0.88 && dist < 115);
      return { matched: ok, dist: ok ? (kwHit ? dist * 0.7 : dist) : 999 };
    }

    // Achromatic target colors (Black, Charcoal, Grey, Light Grey, White, Ivory)
    const isTargetBlack = tHsl.l < 0.19 && tHsl.s < 0.30;
    const isTargetWhite = tHsl.l > 0.86 && tHsl.s < 0.25;
    const isTargetGrey = !isTargetBlack && !isTargetWhite && tHsl.s < 0.17;

    if (isTargetBlack) {
      const ok = (iHsl.l < 0.21 && iHsl.s < 0.32 && dist < 125) || (kwHit && iHsl.l < 0.28 && iHsl.s < 0.35);
      return { matched: ok, dist: ok ? dist : 999 };
    }
    if (isTargetWhite) {
      const ok = (iHsl.l > 0.83 && iHsl.s < 0.24 && dist < 115) || (kwHit && iHsl.l > 0.78 && iHsl.s < 0.28);
      return { matched: ok, dist: ok ? dist : 999 };
    }
    if (isTargetGrey) {
      const ok = (iHsl.s < 0.18 && Math.abs(iHsl.l - tHsl.l) <= 0.24 && dist < 125) ||
                 (kwHit && iHsl.s < 0.22 && iHsl.l >= 0.16 && iHsl.l <= 0.86);
      return { matched: ok, dist: ok ? dist : 999 };
    }

    // Chromatic target colors (Red, Orange, Yellow, Green, Cyan, Blue, Purple, Pink, Brown, Beige...)
    // Strictly reject achromatic blacks/whites/greys unless target itself is very muted (like Beige)
    if (tHsl.s >= 0.30 && iHsl.s < 0.18) {
      return { matched: false, dist: 999 };
    }
    if (tHsl.l > 0.24 && iHsl.l < 0.12) {
      return { matched: false, dist: 999 };
    }
    if (tHsl.l < 0.78 && iHsl.l > 0.90) {
      return { matched: false, dist: 999 };
    }

    const hDiff = hueDiff(tHsl.h, iHsl.h);
    const lDiff = Math.abs(tHsl.l - iHsl.l);

    // Strict perceptual match: tight hue window + bounded lightness & redmean distance
    const perceptualOk = (hDiff <= 24 && lDiff <= 0.28 && dist < 155) || (dist < 95 && hDiff <= 32);
    // Synonym-assisted match (only if hue is still in the same broad color neighborhood!)
    const synonymOk = kwHit && hDiff <= 38 && lDiff <= 0.35 && dist < 220;

    if (perceptualOk || synonymOk) {
      return { matched: true, dist: kwHit ? dist * 0.85 : dist };
    }
    return { matched: false, dist: 999 };
  }

  function search(queryRaw, limitOrOpts = 18) {
    if (items.length === 0) {
      items = normalizeList(STARTER_FILAMENTS);
      sourceMode = 'starter';
    }
    const opts = (typeof limitOrOpts === 'object' && limitOrOpts !== null)
      ? limitOrOpts
      : { limit: Number(limitOrOpts) || 18, colorFilter: null };
    const limit = opts.limit || 18;
    const colorFilter = opts.colorFilter || null;
    const q = String(queryRaw || '').trim().toLowerCase();

    if (!q && !colorFilter) {
      return items.slice(0, Math.min(limit, 10));
    }

    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const scored = [];

    for (let i = 0; i < items.length; i++) {
      const it = items[i];

      // 1) Text token filter (if query provided)
      if (tokens.length > 0) {
        const hay = it.searchText;
        let ok = true;
        for (let t = 0; t < tokens.length; t++) {
          if (!hay.includes(tokens[t])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }

      // 2) Strict color filter (if color selected)
      let colorDist = 0;
      if (colorFilter) {
        const cm = scoreColorMatch(it, colorFilter);
        if (!cm.matched) continue;
        colorDist = cm.dist;
      }

      let score = 10;
      if (tokens.length > 0) {
        const mLow = it.manufacturer.toLowerCase();
        const matLow = it.material.toLowerCase();
        const nLow = it.name.toLowerCase();
        if (mLow.startsWith(tokens[0])) score += 30;
        if (matLow === tokens[0] || tokens.some((tk) => matLow === tk)) score += 25;
        if (nLow.includes(q)) score += 20;
      }
      if (colorFilter) {
        // Strong preference for closest exact shade
        score += Math.max(0, 90 - colorDist * 0.55);
      }
      if (it.spoolWeight !== null) score += 8;
      if (it.extruderTemp !== null) score += 4;
      if (it.weight === 1000) score += 3;

      scored.push({ it, score, colorDist });
    }

    scored.sort((a, b) => b.score - a.score || a.colorDist - b.colorDist || a.it.manufacturer.localeCompare(b.it.manufacturer, 'it'));
    return scored.slice(0, limit).map((x) => x.it);
  }

  function formatSpecsNote(it) {
    if (!it) return '';
    const bits = [];
    if (it.extruderTemp) bits.push(`Ugello ${it.extruderTemp}°C`);
    if (it.bedTemp) bits.push(`Piatto ${it.bedTemp}°C`);
    if (it.density) bits.push(`Densità ${it.density} g/cm³`);
    if (it.spoolWeight !== null && it.spoolWeight !== undefined) {
      const stIt = it.spoolType === 'plastic' ? 'plastica'
        : it.spoolType === 'cardboard' ? 'cartone'
        : it.spoolType === 'metal' ? 'metallo'
        : it.spoolType || '';
      bits.push(stIt ? `Bobina ${stIt} (tara ${it.spoolWeight} g)` : `Tara ${it.spoolWeight} g`);
    }
    if (it.finish) bits.push(`Finitura: ${it.finish}`);
    return bits.join(' · ');
  }

  // ---------- Smart Multi-Signal Filament Matcher (Tab JSON-LD / Barcode Lookup -> SpoolmanDB) ----------
  const SMART_SERIES_TOKENS = [
    'matte', 'basic', 'silk', 'hf', 'high speed', 'rapid', 'pro', 'plus', 'pla+',
    'polylite', 'polyterra', 'polymax', 'fiberon', 'prusament', 'galaxy', 'sparkle',
    'marble', 'wood', 'metal', 'cf', 'gf', 'petg-cf', 'pa6-cf', 'paht-cf', 'tpu 95a', 'translucent', 'transparent', 'glow'
  ];

  function levenshtein1(a, b) {
    if (a === b) return 0;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 2) return 3;
    let prev = new Array(lb + 1);
    let curr = new Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
      curr[0] = i;
      let minRow = curr[0];
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        if (curr[j] < minRow) minRow = curr[j];
      }
      if (minRow > 2) return 3;
      const tmp = prev; prev = curr; curr = tmp;
    }
    return prev[lb];
  }

  function inferMaterialFromTemps(rawText) {
    const t = String(rawText || '');
    const mNoz = t.match(/(\d{3})\s*[-–~]\s*(\d{3})\s*°?\s*C/i);
    if (!mNoz) return '';
    const lo = parseInt(mNoz[1], 10);
    const hi = parseInt(mNoz[2], 10);
    if (lo >= 180 && hi <= 228) return 'PLA';
    if (lo >= 220 && hi <= 255) return 'PETG';
    if (lo >= 245 && hi <= 285) return 'ASA';
    if (lo >= 270 && hi <= 320) return 'PA6-CF';
    return '';
  }

  function extractSmartSignals(rawText, hints = {}) {
    const text = String(rawText || '').trim();
    const low = text.toLowerCase();

    let brand = String(hints.brand || '').trim();
    if (!brand) {
      const brandMap = [
        ['Bambu Lab', /bambu\s*lab|bambulab/i],
        ['Sunlu', /\bsunlu\b/i],
        ['Jayo', /\bjayo\b/i],
        ['eSUN', /\besun\b/i],
        ['Polymaker', /\bpolymaker|polylite|polyterra|polymax|fiberon\b/i],
        ['Prusament', /\bprusament\b/i],
        ['Elegoo', /\belegoo\b/i],
        ['Creality', /\bcreality|hyper\s*pla\b/i],
        ['Overture', /\boverture\b/i],
        ['Eryone', /\beryone\b/i],
        ['Anycubic', /\banycubic\b/i],
        ['Geeetech', /\bgeeetech\b/i],
        ['Hatchbox', /\bhatchbox\b/i],
        ['3DJake', /\b3djake\b/i],
        ['FormFutura', /\bformfutura\b/i],
        ['Fiberlogy', /\bfiberlogy\b/i],
        ['Spectrum', /\bspectrum\b/i],
        ['AzureFilm', /\bazurefilm\b/i],
        ['QIDI', /\bqidi\b/i],
        ['Flashforge', /\bflashforge\b/i],
        ['Fillamentum', /\bfillamentum\b/i],
        ['Kingroon', /\bkingroon\b/i],
        ['Tinmorry', /\btinmorry\b/i],
        ['Sovol', /\bsovol\b/i],
        ['Bambu Lab', /\bbambu\b/i]
      ];
      for (const [bName, rx] of brandMap) {
        if (rx.test(text)) { brand = bName; break; }
      }
      if (!brand && text.length >= 4) {
        const fuzzyBrands = [
          ['Bambu Lab', 'bambu'], ['Sunlu', 'sunlu'], ['eSUN', 'esun'], ['Polymaker', 'polymaker'],
          ['Prusament', 'prusament'], ['Elegoo', 'elegoo'], ['Creality', 'creality'],
          ['Overture', 'overture'], ['Eryone', 'eryone'], ['Anycubic', 'anycubic'],
          ['Geeetech', 'geeetech'], ['Hatchbox', 'hatchbox'], ['Spectrum', 'spectrum'],
          ['Fiberlogy', 'fiberlogy'], ['AzureFilm', 'azurefilm'], ['FormFutura', 'formfutura'],
          ['Flashforge', 'flashforge'], ['Kingroon', 'kingroon']
        ];
        const tokens = low.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
        outerFuzzy:
        for (const tok of tokens) {
          for (const [bName, key] of fuzzyBrands) {
            const maxD = key.length >= 7 ? 2 : 1;
            if (levenshtein1(tok, key) <= maxD) { brand = bName; break outerFuzzy; }
          }
        }
      }
    }

    let material = String(hints.material || '').trim();
    if (!material) {
      const matMap = [
        ['PAHT-CF', /\bpaht[\s-]*cf\b/i],
        ['PA6-CF', /\bpa6[\s-]*cf|pa12[\s-]*cf|nylon[\s-]*cf\b/i],
        ['PETG-CF', /\bpetg[\s-]*cf\b/i],
        ['PLA-CF', /\bpla[\s-]*cf\b/i],
        ['PLA Matte', /\bpla[\s-]*matte|\bmatte[\s-]*pla\b/i],
        ['PLA Silk', /\bpla[\s-]*silk|\bsilk[\s-]*pla\b/i],
        ['PLA+', /\bpla\+|pla\s*plus\b/i],
        ['PETG HF', /\bpetg[\s-]*hf\b/i],
        ['PCTG', /\bpctg\b/i],
        ['ASA-CF', /\basa[\s-]*cf\b/i],
        ['PETG', /\bpetg\b/i],
        ['ASA', /\basa\b/i],
        ['ABS+', /\babs\+|abs\s*plus\b/i],
        ['ABS', /\babs\b/i],
        ['TPU 95A', /\btpu\b/i],
        ['PC', /\bpolycarbonate\b|\bpc[\s-]*blend\b/i],
        ['PLA', /\bpla\b/i]
      ];
      for (const [mName, rx] of matMap) {
        if (rx.test(text)) { material = mName; break; }
      }
      if (!material) {
        material = inferMaterialFromTemps(text);
      }
    }

    let colorName = String(hints.colorName || '').trim();
    if (!colorName) {
      for (const [itName, kws] of Object.entries(COLOR_KEYWORDS)) {
        for (const kw of kws) {
          const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const rx = new RegExp('(?:^|[^a-z0-9])' + escaped + '(?:$|[^a-z0-9])', 'i');
          if (rx.test(low)) {
            colorName = itName.charAt(0).toUpperCase() + itName.slice(1);
            break;
          }
        }
        if (colorName) break;
      }
    }

    let weight = Number(hints.weight) || 0;
    if (!weight) {
      const kgM = /\b(\d+(?:[.,]\d+)?)\s*kg\b/i.exec(text);
      const gM = /\b(250|500|750|850|1000|2000|3000|5000)\s*g\b/i.exec(text);
      if (kgM) weight = Math.round(parseFloat(kgM[1].replace(',', '.')) * 1000);
      else if (gM) weight = parseInt(gM[1], 10);
    }

    const series = SMART_SERIES_TOKENS.filter((tk) => low.includes(tk));
    const words = low.replace(/[^a-z0-9+]+/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
    return { brand, material, colorName, weight, series, words, raw: text };
  }

  function matchSmart(input, { limit = 5 } = {}) {
    if (items.length === 0) {
      items = normalizeList(STARTER_FILAMENTS);
      sourceMode = 'starter';
    }
    const opts = typeof input === 'string' ? { text: input } : (input || {});
    const sig = extractSmartSignals(opts.text || [opts.brand, opts.material, opts.colorName, opts.name].filter(Boolean).join(' '), opts);

    if (!sig.brand && !sig.material && !sig.colorName && sig.words.length === 0) {
      return { signals: sig, best: null, confidence: 0, candidates: [] };
    }

    const brandLow = sig.brand.toLowerCase();
    const matLow = sig.material.toLowerCase();
    const matBase = matLow.split(/[\s+-]/)[0];
    const colorKey = sig.colorName.toLowerCase();
    const colorKws = colorKey ? (COLOR_KEYWORDS[colorKey] || [colorKey]) : [];

    const scored = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const itBrand = it.manufacturer.toLowerCase();
      const itMat = it.material.toLowerCase();
      const itName = it.name.toLowerCase();
      const itColor = it.colorName.toLowerCase();
      const hay = it.searchText;

      let pts = 0;
      let maxPts = 0;

      if (brandLow) {
        maxPts += 36;
        if (itBrand === brandLow || itBrand.includes(brandLow) || brandLow.includes(itBrand)) pts += 36;
        else continue;
      }

      if (matLow) {
        maxPts += 28;
        if (itMat === matLow) pts += 28;
        else if (itMat.includes(matLow) || matLow.includes(itMat) || itName.includes(matLow)) pts += 23;
        else if (matBase && (itMat.startsWith(matBase) || itMat.includes(matBase))) pts += 13;
      }

      if (colorKws.length > 0) {
        maxPts += 26;
        const cHay = `${itName} ${itColor} ${it.finish}`.toLowerCase();
        if (colorKws.some((kw) => cHay === kw || cHay.includes(kw))) pts += 26;
        else if (colorKey && itColor.includes(colorKey)) pts += 22;
      }

      if (sig.series.length > 0) {
        maxPts += 10;
        let hitSeries = 0;
        for (const s of sig.series) {
          if (hay.includes(s)) hitSeries++;
        }
        pts += Math.min(10, Math.round((hitSeries / sig.series.length) * 10));
      }

      if (sig.weight > 0) {
        maxPts += 6;
        if (it.weight === sig.weight) pts += 6;
      }

      if (sig.words.length > 0) {
        let matchedW = 0;
        for (const w of sig.words) {
          if (hay.includes(w)) matchedW++;
        }
        pts += Math.min(8, Math.round((matchedW / Math.max(1, Math.min(sig.words.length, 6))) * 8));
        if (maxPts === 0) maxPts = 20;
      }

      if (pts <= 0) continue;
      const denom = Math.max(30, maxPts + 6);
      const confidence = Math.max(5, Math.min(99, Math.round((pts / denom) * 100)));
      const bonus = (it.spoolWeight !== null ? 2 : 0) + (it.extruderTemp !== null ? 1 : 0);
      scored.push({ item: it, confidence, sortScore: pts + bonus });
    }

    if (scored.length === 0 && brandLow && (matLow || colorKws.length > 0)) {
      return matchSmart({ text: sig.raw, brand: '', material: sig.material, colorName: sig.colorName, weight: sig.weight }, { limit });
    }

    scored.sort((a, b) => b.confidence - a.confidence || b.sortScore - a.sortScore || a.item.name.localeCompare(b.item.name, 'it'));
    const candidates = scored.slice(0, limit).map((x) => ({ item: x.item, confidence: x.confidence }));
    const best = candidates.length > 0 ? candidates[0] : null;
    return {
      signals: sig,
      best: best ? best.item : null,
      confidence: best ? best.confidence : 0,
      candidates
    };
  }

  function getAllItems() {
    return items.slice();
  }

  function inferTareGrams(brand = '', material = '', spoolType = '') {
    const b = String(brand || '').toLowerCase();
    const m = String(material || '').toLowerCase();
    const t = String(spoolType || '').toLowerCase();
    if (/refill|spoolless|senza/.test(t) || /refill/.test(m)) return 0;
    if (/bambu/.test(b)) {
      if (/cardboard|cartone/.test(t)) return 215;
      if (/paht|pa6|pa12|pc|abs|asa|cf|gf|high/.test(m) || /high/.test(t)) return 265;
      return 250;
    }
    if (/prusa/.test(b)) return 201;
    if (/sunlu|jayo/.test(b)) return 135;
    if (/esun/.test(b)) return /plastic/.test(t) ? 220 : 160;
    if (/polymaker|panchroma|fiberon/.test(b)) return 140;
    if (/elegoo/.test(b)) return 165;
    if (/overture/.test(b)) return 180;
    if (/creality/.test(b)) return /cardboard|cartone/.test(t) ? 160 : 195;
    if (/anycubic/.test(b)) return 165;
    if (/eryone/.test(b)) return 185;
    if (/qidi/.test(b)) return 225;
    if (/cardboard|cartone/.test(t)) return 155;
    return null;
  }

  function normalizeOcrLabel(rawText) {
    let t = String(rawText || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    // Fix common OCR character confusions on spool labels
    t = t
      .replace(/\bP[3E]T[G6]\b/gi, 'PETG')
      .replace(/\bP[1IL][4A]\b/gi, 'PLA')
      .replace(/\bA[5S]A\b/gi, 'ASA')
      .replace(/\bA[8B]S\b/gi, 'ABS')
      .replace(/\bTP[UV]\b/gi, 'TPU')
      .replace(/\bPA[6G][\s-]*CF\b/gi, 'PA6-CF')
      .replace(/\bPAHT[\s-]*CF\b/gi, 'PAHT-CF')
      .replace(/\bBamb[uù]\s*Lab\b/gi, 'Bambu Lab')
      .replace(/\b[eE][5S]UN\b/gi, 'eSUN')
      .replace(/\bPolyrnaker\b/gi, 'Polymaker')
      .replace(/\bPrusarnent\b/gi, 'Prusament')
      .replace(/1[.,]7[5S]\s*mm/gi, '1.75mm')
      .replace(/(\d{3})\s*[°ºo0]\s*C\b/gi, '$1°C');
    return t;
  }

  function decodeSpoolSku(rawCode) {
    const s = String(rawCode || '').trim();
    if (!s) return null;

    // Bambu Lab 5-digit material/color SKU (e.g. 11101 = PLA Basic Black, 33102 = PETG HF Grey)
    const mBambu = s.match(/\b([1-8]\d)(\d{3})\b/);
    if (mBambu) {
      const prefix = mBambu[1];
      const suffix = mBambu[2];
      const matTable = {
        '10': 'PLA',
        '11': 'PLA',
        '12': 'PLA Matte',
        '13': 'PLA Silk',
        '14': 'PLA-CF',
        '15': 'PLA Aero',
        '16': 'PLA Tough',
        '17': 'PLA Galaxy',
        '18': 'PLA Glow',
        '19': 'PLA Metal',
        '21': 'Support PLA/PETG',
        '31': 'PETG',
        '32': 'PETG-CF',
        '33': 'PETG HF',
        '34': 'PETG Translucent',
        '41': 'ABS',
        '42': 'ABS-GF',
        '45': 'ASA',
        '46': 'ASA-CF',
        '51': 'TPU 95A HF',
        '52': 'TPU for AMS',
        '53': 'TPU 95A',
        '61': 'PAHT-CF',
        '62': 'PA6-CF',
        '63': 'PA6-GF',
        '64': 'PET-CF',
        '71': 'PC',
        '72': 'PC FR',
        '81': 'PPA-CF',
        '82': 'PPS-CF'
      };
      const colTable = {
        '100': 'Bianco',
        '101': 'Nero',
        '102': 'Grigio',
        '103': 'Argento',
        '104': 'Grigio Scuro',
        '105': 'Grigio Chiaro',
        '106': 'Nero Opaco',
        '107': 'Bianco Avorio',
        '200': 'Rosso',
        '201': 'Rosa',
        '202': 'Bordeaux',
        '203': 'Magenta',
        '300': 'Arancione',
        '301': 'Pesca',
        '400': 'Giallo',
        '401': 'Oro',
        '402': 'Giallo Lime',
        '500': 'Verde',
        '501': 'Verde Bosco',
        '502': 'Verde Menta',
        '503': 'Verde Oliva',
        '600': 'Blu',
        '601': 'Azzurro',
        '602': 'Blu Marino',
        '603': 'Ciano',
        '604': 'Turchese',
        '700': 'Viola',
        '701': 'Lavanda',
        '800': 'Marrone',
        '801': 'Beige',
        '802': 'Bronzo',
        '803': 'Rame',
        '900': 'Trasparente'
      };
      if (matTable[prefix]) {
        return {
          brand: 'Bambu Lab',
          material: matTable[prefix],
          colorName: colTable[suffix] || '',
          sku: mBambu[0],
          label: `Bambu Lab ${matTable[prefix]}${colTable[suffix] ? ' ' + colTable[suffix] : ''} (SKU ${mBambu[0]})`
        };
      }
    }
    return null;
  }

  return {
    TARE_PRESETS,
    ensureLoaded,
    getStatus,
    getAllItems,
    extractSmartSignals,
    normalizeOcrLabel,
    decodeSpoolSku,
    inferTareGrams,
    search,
    matchSmart,
    formatSpecsNote
  };
})();
