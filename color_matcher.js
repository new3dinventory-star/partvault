// PartVault Studio v5.3.3 — Color Matcher Industriale Offline
// Funzionalità:
//  - Campionamento live da fotocamera posteriore (+ Torcia 5500K) o da foto WhatsApp/galleria
//  - Scarto automatico riflessi/ombre (media troncata 15% in CIE Lab) + indicatore qualità campione
//  - Calibrazione Bianco 1-tap per neutralizzare neon/LED delle palestre
//  - Distanza percettiva CIEDE2000 (ISO/CIE 11664-6) + riconoscimento 213 codici RAL Classic
//  - Ricerca doppia: In Officina (filaments_v1) + Da Acquistare (SpoolmanDB) con filtri Materiale & Finitura
//  - Sovrapposizione AR "Accosta" senza bordi + Palette multi-punto (fino a 3 pin)
//  - Modalità Calibra Bobina (da pezzo stampato) & Modalità Assegna a Ricambio (dall'Editor)
window.PVColorMatcher = (() => {
  const $ = (id) => document.getElementById(id);

  // 213 codici ufficiali RAL Classic [codice, nome italiano, hex]
  const RAL_RAW = [["1000", "Beige verdastro", "#BEBD7F"], ["1001", "Beige", "#C2B078"], ["1002", "Giallo sabbia", "#C6A664"], ["1003", "Giallo segnale", "#E5BE01"], ["1004", "Giallo oro", "#CDA434"], ["1005", "Giallo miele", "#A98307"], ["1006", "Giallo mais", "#E4A010"], ["1007", "Giallo narciso", "#DC9D00"], ["1011", "Beige marrone", "#8A6642"], ["1012", "Giallo limone", "#C7B446"], ["1013", "Bianco perla", "#EAE6CA"], ["1014", "Avorio", "#E1CC4F"], ["1015", "Avorio chiaro", "#E6D690"], ["1016", "Giallo zolfo", "#EDFF21"], ["1017", "Giallo zafferano", "#F5D033"], ["1018", "Giallo zinco", "#F8F32B"], ["1019", "Beige grigiastro", "#9E9764"], ["1020", "Giallo oliva", "#999950"], ["1021", "Giallo navone", "#F3DA0B"], ["1023", "Giallo traffico", "#FAD201"], ["1024", "Giallo ocra", "#AEA04B"], ["1026", "Giallo brillante", "#FFFF00"], ["1027", "Giallo curry", "#9D9101"], ["1028", "Giallo melone", "#F4A900"], ["1032", "Giallo ginestra", "#D6AE01"], ["1033", "Giallo dalia", "#F3A505"], ["1034", "Giallo pastello", "#EFA94A"], ["1035", "Beige perla", "#6A5D4D"], ["1036", "Oro perla", "#705335"], ["1037", "Giallo sole", "#F39F18"], ["2000", "Arancio giallastro", "#ED760E"], ["2001", "Arancio rossastro", "#C93C20"], ["2002", "Arancio vermiglio", "#CB2821"], ["2003", "Arancio pastello", "#FF7514"], ["2004", "Arancio puro", "#F44611"], ["2005", "Arancio brillante", "#FF2301"], ["2007", "Arancio chiaro brillante", "#FFA420"], ["2008", "Arancio rosso chiaro", "#F75E25"], ["2009", "Arancio traffico", "#F54021"], ["2010", "Arancio segnale", "#D84B20"], ["2011", "Arancio profondo", "#EC7C26"], ["2012", "Arancio salmone", "#E55137"], ["2013", "Arancio perla", "#C35831"], ["3000", "Rosso fuoco", "#AF2B1E"], ["3001", "Rosso segnale", "#A52019"], ["3002", "Rosso carminio", "#A2231D"], ["3003", "Rosso rubino", "#9B111E"], ["3004", "Rosso porpora", "#75151E"], ["3005", "Rosso vino", "#5E2129"], ["3007", "Rosso nerastro", "#412227"], ["3009", "Rosso ossido", "#642424"], ["3011", "Rosso marrone", "#781F19"], ["3012", "Rosso beige", "#C1876B"], ["3013", "Rosso pomodoro", "#A12312"], ["3014", "Rosa antico", "#D36E70"], ["3015", "Rosa chiaro", "#EA899A"], ["3016", "Rosso corallo", "#B32821"], ["3017", "Rosso rosato", "#E63244"], ["3018", "Rosso fragola", "#D53032"], ["3020", "Rosso traffico", "#CC0605"], ["3022", "Rosso salmone", "#D95030"], ["3024", "Rosso brillante", "#F80000"], ["3026", "Rosso chiaro brillante", "#FE0000"], ["3027", "Rosso lampone", "#C51D34"], ["3028", "Rosso puro", "#CB3234"], ["3031", "Rosso oriente", "#B32428"], ["3032", "Rosso rubino perla", "#721422"], ["3033", "Rosa perla", "#B44C43"], ["4001", "Lilla rossastro", "#6D3F5B"], ["4002", "Viola rossastro", "#922B3E"], ["4003", "Viola erica", "#DE4C8A"], ["4004", "Viola bordeaux", "#641C34"], ["4005", "Lilla bluastro", "#6C4675"], ["4006", "Porpora traffico", "#A03472"], ["4007", "Viola porpora", "#4A192C"], ["4008", "Viola segnale", "#924E7D"], ["4009", "Viola pastello", "#A18594"], ["4010", "Telemagenta", "#CF3476"], ["4011", "Viola perla", "#8673A1"], ["4012", "Mora perla", "#6C6874"], ["5000", "Blu violaceo", "#354D73"], ["5001", "Blu verdastro", "#1F3438"], ["5002", "Blu oltremare", "#20214F"], ["5003", "Blu zaffiro", "#1D1E33"], ["5004", "Blu nerastro", "#18171C"], ["5005", "Blu segnale", "#1E2460"], ["5007", "Blu brillante", "#3E5F8A"], ["5008", "Blu grigiastro", "#26252D"], ["5009", "Blu azzurro", "#025669"], ["5010", "Blu genziana", "#0E294B"], ["5011", "Blu acciaio", "#231A24"], ["5012", "Blu chiaro", "#3B83BD"], ["5013", "Blu cobalto", "#1E213D"], ["5014", "Blu colomba", "#606E8C"], ["5015", "Blu cielo", "#2271B3"], ["5017", "Blu traffico", "#063971"], ["5018", "Blu turchese", "#3F888F"], ["5019", "Blu capri", "#1B5583"], ["5020", "Blu oceano", "#1D334A"], ["5021", "Blu acqua", "#256D7B"], ["5022", "Blu notte", "#252850"], ["5023", "Blu distante", "#49678D"], ["5024", "Blu pastello", "#5D9B9B"], ["5025", "Blu genziana perla", "#2A6478"], ["5026", "Blu notte perla", "#102C54"], ["6000", "Verde patina", "#316650"], ["6001", "Verde smeraldo", "#287233"], ["6002", "Verde foglia", "#2D572C"], ["6003", "Verde oliva", "#424632"], ["6004", "Verde bluastro", "#1F3A3D"], ["6005", "Verde muschio", "#2F4538"], ["6006", "Oliva grigiastro", "#3E3B32"], ["6007", "Verde bottiglia", "#343B29"], ["6008", "Verde marrone", "#39352A"], ["6009", "Verde abete", "#31372B"], ["6010", "Verde erba", "#35682D"], ["6011", "Verde reseda", "#587246"], ["6012", "Verde nerastro", "#343E40"], ["6013", "Verde canna", "#6C7156"], ["6014", "Oliva giallastro", "#47402E"], ["6015", "Oliva nerastro", "#3B3C36"], ["6016", "Verde turchese", "#1E5945"], ["6017", "Verde maggio", "#4C9141"], ["6018", "Verde giallastro", "#57A639"], ["6019", "Verde pastello", "#BDECB6"], ["6020", "Verde cromo", "#2E3A23"], ["6021", "Verde pallido", "#89AC76"], ["6022", "Oliva marrone", "#25221B"], ["6024", "Verde traffico", "#308446"], ["6025", "Verde felce", "#3D642D"], ["6026", "Verde opale", "#015D52"], ["6027", "Verde chiaro", "#84C3BE"], ["6028", "Verde pino", "#2C5545"], ["6029", "Verde menta", "#20603D"], ["6032", "Verde segnale", "#317F43"], ["6033", "Turchese menta", "#497E76"], ["6034", "Turchese pastello", "#7FB5B5"], ["6035", "Verde perla", "#1C542D"], ["6036", "Verde opale perla", "#193737"], ["6037", "Verde puro", "#008F39"], ["6038", "Verde brillante", "#00BB2D"], ["7000", "Grigio vaio", "#78858B"], ["7001", "Grigio argento", "#8A9597"], ["7002", "Grigio oliva", "#7E7B52"], ["7003", "Grigio muschio", "#6C7059"], ["7004", "Grigio segnale", "#969992"], ["7005", "Grigio topo", "#646B63"], ["7006", "Grigio beige", "#6D6552"], ["7008", "Grigio kaki", "#6A5F31"], ["7009", "Grigio verdastro", "#4D5645"], ["7010", "Grigio tenda", "#4C514A"], ["7011", "Grigio ferro", "#434B4D"], ["7012", "Grigio basalto", "#4E5754"], ["7013", "Grigio brunastro", "#464531"], ["7015", "Grigio ardesia", "#434750"], ["7016", "Grigio antracite", "#293133"], ["7021", "Grigio nerastro", "#23282B"], ["7022", "Grigio ombra", "#332F2C"], ["7023", "Grigio calcestruzzo", "#686C5E"], ["7024", "Grigio grafite", "#474A51"], ["7026", "Grigio granito", "#2F353B"], ["7030", "Grigio pietra", "#8B8C7A"], ["7031", "Grigio bluastro", "#474B4E"], ["7032", "Grigio ghiaia", "#B8B799"], ["7033", "Grigio cemento", "#7D8471"], ["7034", "Grigio giallastro", "#8F8B66"], ["7035", "Grigio luce", "#D7D7D7"], ["7036", "Grigio platino", "#7F7679"], ["7037", "Grigio polvere", "#7D7F7D"], ["7038", "Grigio agata", "#B5B8B1"], ["7039", "Grigio quarzo", "#6C6960"], ["7040", "Grigio finestra", "#9DA1AA"], ["7042", "Grigio traffico A", "#8D948D"], ["7043", "Grigio traffico B", "#4E5452"], ["7044", "Grigio seta", "#CAC4B0"], ["7045", "Telegrigio 1", "#909090"], ["7046", "Telegrigio 2", "#82898F"], ["7047", "Telegrigio 4", "#D0D0D0"], ["7048", "Grigio topo perla", "#898176"], ["8000", "Marrone verdastro", "#826C34"], ["8001", "Marrone ocra", "#955F20"], ["8002", "Marrone segnale", "#6C3B2A"], ["8003", "Marrone argilla", "#734222"], ["8004", "Marrone rame", "#8E402A"], ["8007", "Marrone capriolo", "#59351F"], ["8008", "Marrone oliva", "#6F4F28"], ["8011", "Marrone noce", "#5B3A29"], ["8012", "Marrone rossastro", "#592321"], ["8014", "Marrone seppia", "#382C1E"], ["8015", "Marrone castagna", "#633A34"], ["8016", "Marrone mogano", "#4C2F27"], ["8017", "Marrone cioccolato", "#45322E"], ["8019", "Marrone grigiastro", "#403A3A"], ["8022", "Marrone nerastro", "#212121"], ["8023", "Marrone arancio", "#A65E2E"], ["8024", "Marrone beige", "#79553D"], ["8025", "Marrone pallido", "#755C48"], ["8028", "Marrone terra", "#4E3B31"], ["8029", "Rame perla", "#763C28"], ["9001", "Bianco crema", "#FDF4E3"], ["9002", "Bianco grigiastro", "#E7EBDA"], ["9003", "Bianco segnale", "#F4F4F4"], ["9004", "Nero segnale", "#282828"], ["9005", "Nero intenso", "#0A0A0A"], ["9006", "Alluminio brillante", "#A5A5A5"], ["9007", "Alluminio grigiastro", "#8F8F8F"], ["9010", "Bianco puro", "#FFFFFF"], ["9011", "Nero grafite", "#1C1C1C"], ["9016", "Bianco traffico", "#F6F6F6"], ["9017", "Nero traffico", "#1E1E1E"], ["9018", "Bianco papiro", "#D7D7D7"], ["9022", "Grigio chiaro perla", "#9C9C9C"], ["9023", "Grigio scuro perla", "#828282"]];

  // ---------------------------------------------------------------------------
  // Motore colorimetrico: sRGB -> XYZ (D65) -> CIE Lab + CIEDE2000
  // ---------------------------------------------------------------------------
  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((c) => clampByte(c).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function hexToRgb(hex) {
    if (!hex) return null;
    let h = String(hex).trim().replace(/^#/, '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16)
    ];
  }

  function rgbToLab(r, g, b) {
    let sr = r / 255;
    let sg = g / 255;
    let sb = b / 255;
    sr = sr <= 0.04045 ? sr / 12.92 : Math.pow((sr + 0.055) / 1.055, 2.4);
    sg = sg <= 0.04045 ? sg / 12.92 : Math.pow((sg + 0.055) / 1.055, 2.4);
    sb = sb <= 0.04045 ? sb / 12.92 : Math.pow((sb + 0.055) / 1.055, 2.4);

    // D65 reference white
    let x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047;
    let y = (sr * 0.2126729 + sg * 0.7151522 + sb * 0.0721750) / 1.00000;
    let z = (sr * 0.0193339 + sg * 0.1191920 + sb * 0.9503041) / 1.08883;

    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const fx = f(x);
    const fy = f(y);
    const fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function hexToLab(hex) {
    const rgb = hexToRgb(hex);
    return rgb ? rgbToLab(rgb[0], rgb[1], rgb[2]) : null;
  }

  const DEG = 180 / Math.PI;
  const RAD = Math.PI / 180;
  const POW25_7 = Math.pow(25, 7);

  function ciede2000(lab1, lab2, kL = 1) {
    const L1 = lab1[0], a1 = lab1[1], b1 = lab1[2];
    const L2 = lab2[0], a2 = lab2[1], b2 = lab2[2];
    const avgL = (L1 + L2) * 0.5;
    const C1 = Math.hypot(a1, b1);
    const C2 = Math.hypot(a2, b2);
    const avgC = (C1 + C2) * 0.5;
    const avgC7 = Math.pow(avgC, 7);
    const G = 0.5 * (1 - Math.sqrt(avgC7 / (avgC7 + POW25_7)));
    const a1p = (1 + G) * a1;
    const a2p = (1 + G) * a2;
    const C1p = Math.hypot(a1p, b1);
    const C2p = Math.hypot(a2p, b2);
    const avgCp = (C1p + C2p) * 0.5;

    const hp = (ap, b) => {
      if (ap === 0 && b === 0) return 0;
      const h = Math.atan2(b, ap) * DEG;
      return h < 0 ? h + 360 : h;
    };
    const h1p = hp(a1p, b1);
    const h2p = hp(a2p, b2);

    let dhp = 0;
    let avgHp = h1p + h2p;
    if (C1p * C2p !== 0) {
      const diff = h2p - h1p;
      if (Math.abs(diff) <= 180) dhp = diff;
      else if (diff > 180) dhp = diff - 360;
      else dhp = diff + 360;

      const s = h1p + h2p;
      if (Math.abs(h1p - h2p) <= 180) avgHp = s * 0.5;
      else if (s < 360) avgHp = (s + 360) * 0.5;
      else avgHp = (s - 360) * 0.5;
    }

    const dLp = L2 - L1;
    const dCp = C2p - C1p;
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * 0.5) * RAD);

    const T = 1
      - 0.17 * Math.cos((avgHp - 30) * RAD)
      + 0.24 * Math.cos((2 * avgHp) * RAD)
      + 0.32 * Math.cos((3 * avgHp + 6) * RAD)
      - 0.20 * Math.cos((4 * avgHp - 63) * RAD);

    const dRo = 30 * Math.exp(-Math.pow((avgHp - 275) / 25, 2));
    const avgCp7 = Math.pow(avgCp, 7);
    const RC = 2 * Math.sqrt(avgCp7 / (avgCp7 + POW25_7));
    const l50 = (avgL - 50) * (avgL - 50);
    const SL = 1 + (0.015 * l50) / Math.sqrt(20 + l50);
    const SC = 1 + 0.045 * avgCp;
    const SH = 1 + 0.015 * avgCp * T;
    const RT = -Math.sin(2 * dRo * RAD) * RC;

    const tL = dLp / ((kL || 1) * SL);
    const tC = dCp / SC;
    const tH = dHp / SH;
    return Math.sqrt(tL * tL + tC * tC + tH * tH + RT * tC * tH);
  }

  // Precompute RAL Lab table once
  const RAL_TABLE = RAL_RAW.map(([code, name, hex]) => ({
    code,
    name,
    hex,
    lab: hexToLab(hex)
  }));

  function findClosestRal(lab) {
    let best = RAL_TABLE[0];
    let bestDe = Infinity;
    for (let i = 0; i < RAL_TABLE.length; i++) {
      const d = ciede2000(lab, RAL_TABLE[i].lab);
      if (d < bestDe) {
        bestDe = d;
        best = RAL_TABLE[i];
      }
    }
    return { code: best.code, name: best.name, hex: best.hex, de: bestDe };
  }

  function deltaEVerdict(de) {
    if (de < 2.5) return { label: 'Identico', cls: 'de-exact' };
    if (de < 6.0) return { label: 'Molto vicino', cls: 'de-close' };
    if (de < 12.0) return { label: 'Simile', cls: 'de-similar' };
    return { label: 'Diverso', cls: 'de-far' };
  }

  function inferFinish(text) {
    const s = String(text || '').toLowerCase();
    if (/\b(matte|opaco|cf|gf|carbon|glass|fibra|asa|abs|paht|pa6|nylon|polyterra|wood)\b/.test(s)) return 'matte';
    if (/\b(silk|seta|satin|satinato|metal|metallic|sparkle|galaxy|glitter|pearl)\b/.test(s)) return 'satin';
    if (/\b(gloss|lucido|petg|tpu|clear|trasparente|crystal|transparent)\b/.test(s)) return 'gloss';
    return 'satin';
  }

  function matchMaterialGroup(typeStr, filterKey) {
    if (!filterKey || filterKey === 'all') return true;
    const t = String(typeStr || '').toUpperCase();
    if (filterKey === 'PETG') return t.includes('PETG');
    if (filterKey === 'PLA') return t.includes('PLA');
    if (filterKey === 'ASA') return t.includes('ASA') || t.includes('ABS');
    if (filterKey === 'PA') return t.includes('PA') || t.includes('NYLON') || t.includes('CF') || t.includes('GF') || t.includes('PC');
    if (filterKey === 'TPU') return t.includes('TPU') || t.includes('TPE') || t.includes('FLEX');
    return true;
  }

  function isLightColor(r, g, b) {
    return (r * 0.299 + g * 0.587 + b * 0.114) > 155;
  }

  // ---------------------------------------------------------------------------
  // Stato del Color Matcher
  // ---------------------------------------------------------------------------
  const st = {
    built: false,
    open: false,
    mode: 'match', // 'match' | 'calibrate' | 'assign'
    onSelectCb: null,
    stream: null,
    rafTimer: null,
    torchOn: false,
    frozen: false,
    photoMode: false,
    // Coordinate normalizzate [0..1] dei pin sul canvas stage
    pins: [{ id: 1, label: 'Telaio', nx: 0.5, ny: 0.5, rgb: [45, 52, 60], hex: '#2D343C', lab: rgbToLab(45, 52, 60), ral: null, quality: null }],
    activePinIdx: 0,
    wbGain: null, // [gr, gg, gb]
    activeTab: 'local', // 'local' | 'spoolmandb'
    matFilter: 'all',
    finishFilter: 'all',
    localSpools: [],
    smdbItems: [],
    smdbLoaded: false,
    arOverlay: null, // { hex, title, sub, nx, ny }
    lastRenderKey: '',
    workCanvas: null,
    workCtx: null,
    displayCanvas: null,
    displayCtx: null,
    loadedImage: null,
    onCloseHook: null
  };

  const PIN_LABELS = ['Telaio', 'Dettagli', 'Imbottitura'];
  const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const IC = {
    torch: SVG('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'),
    freeze: SVG('<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>'),
    play: SVG('<polygon points="6 4 20 12 6 20 6 4"/>'),
    photo: SVG('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>'),
    wb: SVG('<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>'),
    pin: SVG('<path d="M12 5v14M5 12h14"/>'),
    copy: SVG('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
    eye: SVG('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
    check: SVG('<polyline points="20 6 9 17 4 12"/>')
  };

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
    setTimeout(() => t.remove(), 3400);
  }

  // ---------------------------------------------------------------------------
  // Costruzione interfaccia Color Matcher (#pv-color-matcher)
  // ---------------------------------------------------------------------------
  function buildUI() {
    if (st.built) return;
    st.built = true;

    const wrap = document.createElement('div');
    wrap.id = 'pv-color-matcher';
    wrap.className = 'pv-cm hidden';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Color Matcher — Campionatore Colore');

    wrap.innerHTML = `
      <div class="pv-cm-top">
        <div class="pv-cm-title-wrap">
          <strong id="pv-cm-title">Color Matcher</strong>
          <small id="pv-cm-mode-sub">Punta il pezzo o carica una foto</small>
        </div>
        <div class="pv-cm-top-acts">
          <button type="button" id="pv-cm-torch" class="btn btn-sm pv-cm-tbtn hidden" aria-pressed="false" title="Accendi torcia LED (luce neutra ~5500K)">${IC.torch}<span>Torcia</span></button>
          <button type="button" id="pv-cm-close" class="btn btn-sm">Chiudi</button>
        </div>
      </div>

      <div class="pv-cm-stage" id="pv-cm-stage">
        <video id="pv-cm-video" playsinline muted autoplay></video>
        <canvas id="pv-cm-canvas" class="hidden"></canvas>
        <div id="pv-cm-pins-layer" class="pv-cm-pins-layer"></div>
        <div id="pv-cm-ar-patch" class="pv-cm-ar-patch hidden" title="Trascina per accostare il colore al telaio">
          <div class="pv-cm-ar-label">
            <strong id="pv-cm-ar-name"></strong>
            <small id="pv-cm-ar-sub"></small>
          </div>
          <button type="button" id="pv-cm-ar-close" class="pv-cm-ar-close" aria-label="Chiudi confronto AR">✕</button>
        </div>
        <div id="pv-cm-quality" class="pv-cm-quality">Inizializzo fotocamera…</div>
        <div id="pv-cm-cam-err" class="pv-cm-cam-err hidden"></div>
      </div>

      <div class="pv-cm-controls">
        <button type="button" id="pv-cm-freeze" class="pv-cm-ctrl-btn">${IC.freeze}<span>Congela</span></button>
        <button type="button" id="pv-cm-wb" class="pv-cm-ctrl-btn">${IC.wb}<span>Calibra Bianco</span></button>
        <button type="button" id="pv-cm-photo-btn" class="pv-cm-ctrl-btn">${IC.photo}<span>Foto</span></button>
        <button type="button" id="pv-cm-add-pin" class="pv-cm-ctrl-btn">${IC.pin}<span>+ Punto</span></button>
        <input id="pv-cm-file" type="file" accept="image/*" class="hidden">
      </div>

      <div class="pv-cm-panel">
        <!-- Barra Pin Palette (visibile quando hai 2-3 punti o foto congelata) -->
        <div id="pv-cm-palette-bar" class="pv-cm-palette-bar hidden"></div>

        <!-- Riepilogo Colore Campionato + RAL Classic -->
        <div class="pv-cm-sampled-bar">
          <div id="pv-cm-swatch" class="pv-cm-swatch"></div>
          <div class="pv-cm-sampled-info">
            <div class="pv-cm-sampled-row1">
              <code id="pv-cm-hex">#2D343C</code>
              <span id="pv-cm-ral-badge" class="pv-cm-ral-badge">≈ RAL 7016</span>
              <span id="pv-cm-wb-badge" class="pv-cm-wb-badge hidden">WB attivo</span>
            </div>
            <div id="pv-cm-ral-name" class="pv-cm-ral-name">Grigio antracite</div>
          </div>
          <button type="button" id="pv-cm-copy-hex" class="btn btn-xs" title="Copia HEX e codice RAL">${IC.copy}</button>
        </div>

        <!-- CTA dedicata in modalità Calibra Bobina -->
        <div id="pv-cm-cal-bar" class="pv-cm-cal-bar hidden">
          <button type="button" id="pv-cm-cal-apply" class="btn btn-primary pv-cm-cal-apply">${IC.check}<span>Applica questo colore alla bobina</span></button>
        </div>

        <!-- Filtri Materiale, Finitura e Tab Officina / SpoolmanDB -->
        <div id="pv-cm-match-section">
          <div class="pv-cm-tabs">
            <button type="button" class="pv-cm-tab active" data-cm-tab="local">In Officina <span id="pv-cm-cnt-local" class="pv-cm-tcnt">0</span></button>
            <button type="button" class="pv-cm-tab" data-cm-tab="spoolmandb">Da Acquistare (SpoolmanDB) <span id="pv-cm-cnt-smdb" class="pv-cm-tcnt">—</span></button>
          </div>

          <div class="pv-cm-filters">
            <div class="pv-cm-chips" id="pv-cm-mat-chips" aria-label="Filtra per materiale">
              <button type="button" class="pv-cm-chip active" data-mat="all">Tutti</button>
              <button type="button" class="pv-cm-chip" data-mat="PETG">PETG</button>
              <button type="button" class="pv-cm-chip" data-mat="PLA">PLA</button>
              <button type="button" class="pv-cm-chip" data-mat="ASA">ASA/ABS</button>
              <button type="button" class="pv-cm-chip" data-mat="PA">PA/CF</button>
              <button type="button" class="pv-cm-chip" data-mat="TPU">TPU</button>
            </div>
            <div class="pv-cm-chips" id="pv-cm-fin-chips" aria-label="Filtra per finitura">
              <button type="button" class="pv-cm-chip active" data-fin="all">Tutte finiture</button>
              <button type="button" class="pv-cm-chip" data-fin="matte">Opaco / CF</button>
              <button type="button" class="pv-cm-chip" data-fin="satin">Satinato</button>
              <button type="button" class="pv-cm-chip" data-fin="gloss">Lucido</button>
            </div>
          </div>

          <div id="pv-cm-nudge" class="pv-cm-nudge hidden"></div>
          <div id="pv-cm-results" class="pv-cm-results"></div>
        </div>
      </div>`;

    document.body.appendChild(wrap);

    st.workCanvas = document.createElement('canvas');
    st.workCanvas.width = 320;
    st.workCanvas.height = 320;
    st.workCtx = st.workCanvas.getContext('2d', { willReadFrequently: true });
    st.displayCanvas = $('pv-cm-canvas');
    st.displayCtx = st.displayCanvas.getContext('2d', { willReadFrequently: true });

    bindUIEvents();
  }

  function bindUIEvents() {
    $('pv-cm-close').addEventListener('click', close);
    $('pv-cm-torch').addEventListener('click', toggleTorch);
    $('pv-cm-freeze').addEventListener('click', toggleFreeze);
    $('pv-cm-wb').addEventListener('click', handleWhiteBalanceClick);
    $('pv-cm-photo-btn').addEventListener('click', () => {
      $('pv-cm-file').value = '';
      $('pv-cm-file').click();
    });
    $('pv-cm-file').addEventListener('change', handlePhotoUpload);
    $('pv-cm-add-pin').addEventListener('click', handleAddPin);
    $('pv-cm-copy-hex').addEventListener('click', copyCurrentColorOrPalette);
    $('pv-cm-ar-close').addEventListener('click', hideArOverlay);
    $('pv-cm-cal-apply').addEventListener('click', applyCalibrationAndClose);

    // Tab Officina / SpoolmanDB
    document.querySelectorAll('#pv-color-matcher [data-cm-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        buzz(5);
        switchResultsTab(b.dataset.cmTab);
      });
    });

    // Material & Finish chips
    $('pv-cm-mat-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mat]');
      if (!b) return;
      buzz(4);
      st.matFilter = b.dataset.mat;
      $('pv-cm-mat-chips').querySelectorAll('[data-mat]').forEach((x) => x.classList.toggle('active', x === b));
      st.lastRenderKey = '';
      renderMatches();
    });
    $('pv-cm-fin-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-fin]');
      if (!b) return;
      buzz(4);
      st.finishFilter = b.dataset.fin;
      $('pv-cm-fin-chips').querySelectorAll('[data-fin]').forEach((x) => x.classList.toggle('active', x === b));
      st.lastRenderKey = '';
      renderMatches();
    });

    // Drag reticle / pin on stage (pointer events work on touch + mouse!)
    const stage = $('pv-cm-stage');
    let draggingPin = false;
    let draggingAr = false;
    let arOffX = 0, arOffY = 0;

    const arPatch = $('pv-cm-ar-patch');
    arPatch.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#pv-cm-ar-close')) return;
      draggingAr = true;
      const r = arPatch.getBoundingClientRect();
      arOffX = e.clientX - r.left;
      arOffY = e.clientY - r.top;
      try { arPatch.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      e.stopPropagation();
    });
    arPatch.addEventListener('pointermove', (e) => {
      if (!draggingAr) return;
      const sr = stage.getBoundingClientRect();
      const x = Math.max(4, Math.min(sr.width - arPatch.offsetWidth - 4, e.clientX - sr.left - arOffX));
      const y = Math.max(4, Math.min(sr.height - arPatch.offsetHeight - 4, e.clientY - sr.top - arOffY));
      arPatch.style.left = x + 'px';
      arPatch.style.top = y + 'px';
      arPatch.style.right = 'auto';
      arPatch.style.bottom = 'auto';
    });
    const endArDrag = () => { draggingAr = false; };
    arPatch.addEventListener('pointerup', endArDrag);
    arPatch.addEventListener('pointercancel', endArDrag);

    const moveActivePinToEvent = (e) => {
      const sr = stage.getBoundingClientRect();
      if (sr.width < 10 || sr.height < 10) return;
      const nx = Math.max(0.05, Math.min(0.95, (e.clientX - sr.left) / sr.width));
      const ny = Math.max(0.05, Math.min(0.95, (e.clientY - sr.top) / sr.height));
      const pin = st.pins[st.activePinIdx];
      if (!pin) return;
      pin.nx = nx;
      pin.ny = ny;
      positionPinsDom();
      if (st.frozen || st.photoMode) {
        sampleAllPinsFromFrozen();
        updateSampledUI(true);
      }
    };

    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#pv-cm-ar-patch, button')) return;
      const pinEl = e.target.closest('[data-pin-idx]');
      if (pinEl) {
        const idx = parseInt(pinEl.dataset.pinIdx, 10);
        if (!isNaN(idx) && st.pins[idx]) {
          st.activePinIdx = idx;
          renderPaletteBar();
          positionPinsDom();
          updateSampledUI(true);
        }
      }
      draggingPin = true;
      try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      moveActivePinToEvent(e);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!draggingPin) return;
      moveActivePinToEvent(e);
    });
    const endPinDrag = () => { draggingPin = false; };
    stage.addEventListener('pointerup', endPinDrag);
    stage.addEventListener('pointercancel', endPinDrag);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && st.open) {
        e.stopPropagation();
        close();
      }
    }, true);

    // Support Ctrl+V image paste & Drag-and-Drop on PC/Desktop (e.g. from WhatsApp Web)
    window.addEventListener('paste', (e) => {
      if (!st.open) return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
          const f = items[i].getAsFile();
          if (f) {
            e.preventDefault();
            loadImageFile(f);
            return;
          }
        }
      }
    });
    stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('pv-cm-dragover'); });
    stage.addEventListener('dragleave', () => stage.classList.remove('pv-cm-dragover'));
    stage.addEventListener('drop', (e) => {
      e.preventDefault();
      stage.classList.remove('pv-cm-dragover');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) loadImageFile(f);
    });
  }

  // ---------------------------------------------------------------------------
  // Campionamento pixel con scarto riflessi/ombre (Trimmed Mean 15%) + Qualità
  // ---------------------------------------------------------------------------
  function sampleRegion(ctx, W, H, nx, ny, applyWb = true) {
    const cx = Math.round(nx * W);
    const cy = Math.round(ny * H);
    const rad = Math.max(10, Math.min(20, Math.round(Math.min(W, H) * 0.055)));
    const x0 = Math.max(0, cx - rad);
    const y0 = Math.max(0, cy - rad);
    const x1 = Math.min(W, cx + rad + 1);
    const y1 = Math.min(H, cy + rad + 1);
    const rw = x1 - x0;
    const rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return null;

    const data = ctx.getImageData(x0, y0, rw, rh).data;
    const pixels = [];
    const r2 = rad * rad;
    let clippedHi = 0;
    let clippedLo = 0;

    for (let dy = 0; dy < rh; dy++) {
      const py = y0 + dy - cy;
      for (let dx = 0; dx < rw; dx++) {
        const px = x0 + dx - cx;
        if (px * px + py * py > r2) continue;
        const off = (dy * rw + dx) << 2;
        const r = data[off];
        const g = data[off + 1];
        const b = data[off + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 246) clippedHi++;
        if (lum < 18) clippedLo++;
        pixels.push([lum, r, g, b]);
      }
    }
    if (pixels.length < 8) return null;

    // Sort by luminance and trim top 15% (specular glare) & bottom 15% (shadows/texture)
    pixels.sort((a, b) => a[0] - b[0]);
    const trim = Math.floor(pixels.length * 0.15);
    const core = pixels.slice(trim, pixels.length - trim);
    const n = core.length || 1;

    let sr = 0, sg = 0, sb = 0, sLum = 0;
    for (let i = 0; i < n; i++) {
      sLum += core[i][0];
      sr += core[i][1];
      sg += core[i][2];
      sb += core[i][3];
    }
    let mr = sr / n;
    let mg = sg / n;
    let mb = sb / n;
    const mLum = sLum / n;

    // Standard deviation of luminance + RGB spread for homogeneity score
    let varSum = 0;
    for (let i = 0; i < n; i++) {
      const dl = core[i][0] - mLum;
      varSum += dl * dl;
    }
    const stdLum = Math.sqrt(varSum / n);

    const rawRgb = [clampByte(mr), clampByte(mg), clampByte(mb)];
    if (applyWb && st.wbGain) {
      mr = Math.min(255, Math.max(0, mr * st.wbGain[0]));
      mg = Math.min(255, Math.max(0, mg * st.wbGain[1]));
      mb = Math.min(255, Math.max(0, mb * st.wbGain[2]));
    }

    const rgb = [clampByte(mr), clampByte(mg), clampByte(mb)];
    const hex = rgbToHex(rgb[0], rgb[1], rgb[2]);
    const lab = rgbToLab(rgb[0], rgb[1], rgb[2]);
    const ral = findClosestRal(lab);

    const hiPct = clippedHi / pixels.length;
    const loPct = clippedLo / pixels.length;
    let quality;
    if (hiPct > 0.35) quality = { level: 'warn', text: 'Riflesso / sovraesposto — inclina leggermente il pezzo' };
    else if (loPct > 0.55) quality = { level: 'warn', text: 'Troppo buio — accendi la Torcia o avvicina luce' };
    else if (stdLum > 26) quality = { level: 'mid', text: 'Superficie disomogenea — centra una zona uniforme' };
    else quality = { level: 'ok', text: st.wbGain ? 'Campione ottimo · Bianco calibrato' : 'Campione ottimo · Luce stabile' };

    return { rgb, rawRgb, hex, lab, ral, quality };
  }

  function sampleLiveFrame() {
    if (!st.open || st.frozen || st.photoMode || !st.stream) return;
    const video = $('pv-cm-video');
    if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      // Match object-fit: cover crop between video and stage
      const stage = $('pv-cm-stage');
      const sw = stage.clientWidth || 320;
      const sh = stage.clientHeight || 240;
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
      st.workCanvas.width = 320;
      st.workCanvas.height = Math.max(180, Math.round(320 / stageAspect));
      st.workCtx.drawImage(video, sx, sy, sW, sH, 0, 0, st.workCanvas.width, st.workCanvas.height);

      const pin = st.pins[st.activePinIdx];
      if (pin) {
        const res = sampleRegion(st.workCtx, st.workCanvas.width, st.workCanvas.height, pin.nx, pin.ny, true);
        if (res) {
          pin.rgb = res.rgb;
          pin.rawRgb = res.rawRgb;
          pin.hex = res.hex;
          pin.lab = res.lab;
          pin.ral = res.ral;
          pin.quality = res.quality;
          updateSampledUI(false);
        }
      }
    }
    st.rafTimer = setTimeout(sampleLiveFrame, 170);
  }

  function sampleAllPinsFromFrozen() {
    const c = st.displayCanvas;
    if (!c || c.width < 10 || c.height < 10) return;
    for (let i = 0; i < st.pins.length; i++) {
      const pin = st.pins[i];
      const res = sampleRegion(st.displayCtx, c.width, c.height, pin.nx, pin.ny, true);
      if (res) {
        pin.rgb = res.rgb;
        pin.rawRgb = res.rawRgb;
        pin.hex = res.hex;
        pin.lab = res.lab;
        pin.ral = res.ral;
        pin.quality = res.quality;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Controlli fotocamera: Torcia, Congela, Foto, White Balance, Pin Multipli
  // ---------------------------------------------------------------------------
  async function startCamera() {
    st.camSessionId = (st.camSessionId || 0) + 1;
    const mySession = st.camSessionId;
    const errEl = $('pv-cm-cam-err');
    errEl.classList.add('hidden');
    $('pv-cm-video').classList.remove('hidden');
    $('pv-cm-canvas').classList.add('hidden');
    st.photoMode = false;
    st.frozen = false;
    updateFreezeButton();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      errEl.textContent = 'Fotocamera non disponibile: tocca "Foto" qui sotto per campionare da un\'immagine.';
      errEl.classList.remove('hidden');
      $('pv-cm-quality').textContent = 'Usa una foto dalla galleria o WhatsApp';
      return;
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
    } catch {
      if (mySession === st.camSessionId && st.open) {
        errEl.textContent = 'Permesso fotocamera negato: consenti la fotocamera oppure tocca "Foto" qui sotto.';
        errEl.classList.remove('hidden');
        $('pv-cm-quality').textContent = 'Modalità foto pronta';
      }
      return;
    }
    if (mySession !== st.camSessionId || !st.open) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    st.stream = stream;

    const track = st.stream.getVideoTracks()[0];
    const tBtn = $('pv-cm-torch');
    st.torchOn = false;
    tBtn.classList.add('hidden');
    tBtn.classList.remove('pv-torch-on');
    tBtn.setAttribute('aria-pressed', 'false');
    if (track && typeof track.getCapabilities === 'function') {
      try {
        const caps = track.getCapabilities();
        if (caps && caps.torch) tBtn.classList.remove('hidden');
      } catch { /* ignore */ }
    }

    const video = $('pv-cm-video');
    video.srcObject = st.stream;
    try { await video.play(); } catch { /* ignore */ }
    sampleLiveFrame();
  }

  function stopCamera() {
    st.camSessionId = (st.camSessionId || 0) + 1;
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
    const video = $('pv-cm-video');
    if (video) video.srcObject = null;
  }

  async function toggleTorch() {
    if (!st.stream) return;
    const track = st.stream.getVideoTracks()[0];
    if (!track) return;
    const next = !st.torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      st.torchOn = next;
      const btn = $('pv-cm-torch');
      btn.classList.toggle('pv-torch-on', st.torchOn);
      btn.setAttribute('aria-pressed', String(st.torchOn));
      buzz(8);
    } catch {
      toast('Torcia non supportata da questa fotocamera.');
    }
  }

  function updateFreezeButton() {
    const btn = $('pv-cm-freeze');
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
      // Torna alla fotocamera live (riduci a 1 pin attivo)
      st.pins = [st.pins[st.activePinIdx] || st.pins[0]];
      st.pins[0].label = 'Telaio';
      st.activePinIdx = 0;
      st.frozen = false;
      st.photoMode = false;
      $('pv-cm-canvas').classList.add('hidden');
      $('pv-cm-video').classList.remove('hidden');
      updateFreezeButton();
      renderPinsDom();
      renderPaletteBar();
      if (!st.stream) startCamera();
      else sampleLiveFrame();
      return;
    }

    const video = $('pv-cm-video');
    if (!video || video.readyState < 2 || !video.videoWidth) {
      toast('Attendi la fotocamera o carica una foto.');
      return;
    }
    if (st.rafTimer) { clearTimeout(st.rafTimer); st.rafTimer = null; }
    const stage = $('pv-cm-stage');
    const sw = Math.max(240, stage.clientWidth || 360);
    const sh = Math.max(180, stage.clientHeight || 260);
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
    st.displayCanvas.width = sw;
    st.displayCanvas.height = sh;
    st.displayCtx.drawImage(video, sx, sy, sW, sH, 0, 0, sw, sh);
    $('pv-cm-video').classList.add('hidden');
    $('pv-cm-canvas').classList.remove('hidden');
    st.frozen = true;
    updateFreezeButton();
    sampleAllPinsFromFrozen();
    renderPaletteBar();
    updateSampledUI(true);
    toast('Scatto congelato: trascina il mirino o aggiungi punti.');
  }

  function handlePhotoUpload(e) {
    const file = e.target.files && e.target.files[0];
    if (file) loadImageFile(file);
  }

  function loadImageFile(file) {
    if (!file || !String(file.type || '').startsWith('image/')) {
      toast('Seleziona o incolla un file immagine valido.');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      stopCamera();
      $('pv-cm-cam-err').classList.add('hidden');
      $('pv-cm-torch').classList.add('hidden');
      const stage = $('pv-cm-stage');
      const sw = Math.max(260, stage.clientWidth || 360);
      const sh = Math.max(200, stage.clientHeight || 260);
      st.displayCanvas.width = sw;
      st.displayCanvas.height = sh;
      st.displayCtx.fillStyle = '#0f1318';
      st.displayCtx.fillRect(0, 0, sw, sh);

      // Fit image inside stage (contain) so whole gym part is visible
      const scale = Math.min(sw / img.width, sh / img.height);
      const dw = Math.round(img.width * scale);
      const dh = Math.round(img.height * scale);
      const dx = Math.round((sw - dw) / 2);
      const dy = Math.round((sh - dh) / 2);
      st.displayCtx.drawImage(img, dx, dy, dw, dh);

      $('pv-cm-video').classList.add('hidden');
      $('pv-cm-canvas').classList.remove('hidden');
      st.photoMode = true;
      st.frozen = true;
      updateFreezeButton();
      sampleAllPinsFromFrozen();
      renderPaletteBar();
      updateSampledUI(true);
      toast('Foto caricata: sposta il mirino sul pezzo o su un punto bianco per calibrare.');
    };
    img.onerror = () => {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      toast('Impossibile leggere questa immagine.');
    };
    img.src = url;
  }

  function handleWhiteBalanceClick() {
    buzz(10);
    if (st.wbGain) {
      st.wbGain = null;
      $('pv-cm-wb').classList.remove('active');
      $('pv-cm-wb').innerHTML = `${IC.wb}<span>Calibra Bianco</span>`;
      $('pv-cm-wb-badge').classList.add('hidden');
      if (st.frozen || st.photoMode) sampleAllPinsFromFrozen();
      updateSampledUI(true);
      toast('Calibrazione bianco azzerata.');
      return;
    }

    const pin = st.pins[st.activePinIdx];
    const raw = pin && pin.rawRgb;
    if (!raw || (raw[0] < 40 && raw[1] < 40 && raw[2] < 40)) {
      toast('Inquadra prima un foglio bianco o il bordo bianco di un\'etichetta, poi premi Calibra Bianco.');
      return;
    }

    // Von Kries gray-world white reference gain preserving exposure neutrality
    const avg = (raw[0] + raw[1] + raw[2]) / 3;
    const clampG = (g) => Math.max(0.55, Math.min(1.85, g));
    const target = Math.min(248, Math.max(avg, 215));
    st.wbGain = [
      clampG(target / Math.max(1, raw[0])),
      clampG(target / Math.max(1, raw[1])),
      clampG(target / Math.max(1, raw[2]))
    ];
    $('pv-cm-wb').classList.add('active');
    $('pv-cm-wb').innerHTML = `${IC.wb}<span>Reset WB</span>`;
    $('pv-cm-wb-badge').classList.remove('hidden');
    if (st.frozen || st.photoMode) sampleAllPinsFromFrozen();
    updateSampledUI(true);
    toast('Bianco calibrato! Ora punta il pezzo da campionare.', 'success');
  }

  function handleAddPin() {
    if (st.mode === 'calibrate') {
      toast('In modalità calibrazione bobina si usa un solo punto.');
      return;
    }
    if (!st.frozen && !st.photoMode) {
      toggleFreeze();
    }
    if (st.pins.length >= 3) {
      toast('Massimo 3 punti palette (Telaio, Dettagli, Imbottitura).');
      return;
    }
    buzz(8);
    const idx = st.pins.length;
    const offsets = [[0.5, 0.5], [0.68, 0.42], [0.32, 0.58]];
    const [nx, ny] = offsets[idx] || [0.55, 0.55];
    st.pins.push({
      id: idx + 1,
      label: PIN_LABELS[idx] || `Punto ${idx + 1}`,
      nx,
      ny,
      rgb: [80, 80, 80],
      hex: '#505050',
      lab: rgbToLab(80, 80, 80),
      ral: null,
      quality: null
    });
    st.activePinIdx = idx;
    sampleAllPinsFromFrozen();
    renderPinsDom();
    renderPaletteBar();
    updateSampledUI(true);
  }

  // ---------------------------------------------------------------------------
  // Rendering Pin, Palette Bar, AR Overlay & Risultati
  // ---------------------------------------------------------------------------
  function renderPinsDom() {
    const layer = $('pv-cm-pins-layer');
    if (!layer) return;
    layer.innerHTML = '';
    st.pins.forEach((pin, idx) => {
      const el = document.createElement('div');
      el.className = 'pv-cm-reticle' + (idx === st.activePinIdx ? ' active' : '');
      el.dataset.pinIdx = String(idx);
      el.innerHTML = `<span class="pv-cm-reticle-ring"></span><span class="pv-cm-reticle-dot"></span>` +
        (st.pins.length > 1 ? `<span class="pv-cm-reticle-tag">${idx + 1}</span>` : '');
      layer.appendChild(el);
    });
    positionPinsDom();
  }

  function positionPinsDom() {
    const layer = $('pv-cm-pins-layer');
    if (!layer) return;
    layer.querySelectorAll('[data-pin-idx]').forEach((el) => {
      const idx = parseInt(el.dataset.pinIdx, 10);
      const pin = st.pins[idx];
      if (!pin) return;
      el.style.left = (pin.nx * 100).toFixed(2) + '%';
      el.style.top = (pin.ny * 100).toFixed(2) + '%';
      el.classList.toggle('active', idx === st.activePinIdx);
      const qLvl = (pin.quality && pin.quality.level) || 'ok';
      el.dataset.quality = qLvl;
      const dot = el.querySelector('.pv-cm-reticle-dot');
      if (dot && pin.hex) dot.style.background = pin.hex;
    });
  }

  function renderPaletteBar() {
    const bar = $('pv-cm-palette-bar');
    if (!bar) return;
    if (st.pins.length <= 1) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    bar.innerHTML = '';
    st.pins.forEach((pin, idx) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'pv-cm-pal-chip' + (idx === st.activePinIdx ? ' active' : '');
      const sw = document.createElement('span');
      sw.className = 'pv-cm-pal-dot';
      sw.style.background = pin.hex || '#444';
      const tx = document.createElement('span');
      tx.textContent = `${idx + 1}. ${pin.label}`;
      chip.append(sw, tx);
      chip.addEventListener('click', () => {
        buzz(5);
        st.activePinIdx = idx;
        renderPaletteBar();
        positionPinsDom();
        updateSampledUI(true);
      });
      bar.appendChild(chip);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'pv-cm-pal-del';
    delBtn.textContent = 'Reset punti';
    delBtn.addEventListener('click', () => {
      st.pins = [st.pins[st.activePinIdx] || st.pins[0]];
      st.pins[0].label = 'Telaio';
      st.activePinIdx = 0;
      renderPinsDom();
      renderPaletteBar();
      updateSampledUI(true);
    });
    bar.appendChild(delBtn);
  }

  function showArOverlay(hex, title, sub) {
    const patch = $('pv-cm-ar-patch');
    if (!patch) return;
    patch.style.background = hex;
    const rgb = hexToRgb(hex) || [40, 40, 40];
    patch.classList.toggle('pv-ar-light', isLightColor(rgb[0], rgb[1], rgb[2]));
    $('pv-cm-ar-name').textContent = title || hex;
    $('pv-cm-ar-sub').textContent = sub || hex;
    patch.classList.remove('hidden');
    buzz(6);
  }

  function hideArOverlay() {
    const patch = $('pv-cm-ar-patch');
    if (patch) patch.classList.add('hidden');
  }

  function updateSampledUI(forceListRender) {
    const pin = st.pins[st.activePinIdx];
    if (!pin) return;
    $('pv-cm-swatch').style.background = pin.hex;
    $('pv-cm-hex').textContent = pin.hex;
    if (pin.ral) {
      $('pv-cm-ral-badge').textContent = `≈ RAL ${pin.ral.code}`;
      $('pv-cm-ral-name').textContent = `${pin.ral.name} (ΔE ${pin.ral.de.toFixed(1)})`;
    }
    if (pin.quality) {
      const qEl = $('pv-cm-quality');
      qEl.textContent = pin.quality.text;
      qEl.dataset.level = pin.quality.level;
    }
    positionPinsDom();
    if (st.pins.length > 1) {
      const dots = $('pv-cm-palette-bar').querySelectorAll('.pv-cm-pal-dot');
      if (dots[st.activePinIdx]) dots[st.activePinIdx].style.background = pin.hex;
    }
    if (st.mode !== 'calibrate') {
      const key = `${pin.hex}|${st.activeTab}|${st.matFilter}|${st.finishFilter}`;
      if (forceListRender || key !== st.lastRenderKey) {
        st.lastRenderKey = key;
        renderMatches();
      }
    }
  }

  async function switchResultsTab(tab) {
    st.activeTab = tab;
    document.querySelectorAll('#pv-color-matcher [data-cm-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.cmTab === tab);
    });
    if (tab === 'spoolmandb' && !st.smdbLoaded) {
      await loadSpoolmanDbForMatcher();
    }
    st.lastRenderKey = '';
    renderMatches();
  }

  async function loadSpoolmanDbForMatcher() {
    if (typeof SpoolmanDB === 'undefined') return;
    const listEl = $('pv-cm-results');
    if (st.activeTab === 'spoolmandb' && listEl) {
      listEl.innerHTML = '<div class="pv-cm-empty">Carico il catalogo SpoolmanDB…</div>';
    }
    try {
      await SpoolmanDB.ensureLoaded();
      const raw = typeof SpoolmanDB.getAllItems === 'function' ? SpoolmanDB.getAllItems() : [];
      st.smdbItems = [];
      for (let i = 0; i < raw.length; i++) {
        const it = raw[i];
        if (!it || !it.colorHex) continue;
        const lab = hexToLab(it.colorHex);
        if (!lab) continue;
        st.smdbItems.push({
          item: it,
          lab,
          finish: inferFinish(`${it.material} ${it.name} ${it.manufacturer}`)
        });
      }
      st.smdbLoaded = true;
      $('pv-cm-cnt-smdb').textContent = String(st.smdbItems.length);
    } catch {
      st.smdbLoaded = true;
      $('pv-cm-cnt-smdb').textContent = '0';
    }
  }

  async function loadLocalSpools() {
    const raw = (typeof Platform !== 'undefined' ? await Platform.getStorage('filaments_v1', []) : []) || [];
    st.localSpools = [];
    for (let i = 0; i < raw.length; i++) {
      const f = raw[i];
      if (!f || f.deleted || !f.colorHex) continue;
      const lab = hexToLab(f.colorHex);
      if (!lab) continue;
      st.localSpools.push({
        spool: f,
        lab,
        finish: inferFinish(`${f.type} ${f.model} ${f.colorName} ${f.notes}`),
        calibrated: /\[colore calibrato/i.test(String(f.notes || ''))
      });
    }
    $('pv-cm-cnt-local').textContent = String(st.localSpools.length);
  }

  function renderMatches() {
    const pin = st.pins[st.activePinIdx];
    const listEl = $('pv-cm-results');
    const nudgeEl = $('pv-cm-nudge');
    if (!pin || !pin.lab || !listEl) return;

    listEl.innerHTML = '';
    nudgeEl.classList.add('hidden');

    if (st.activeTab === 'local') {
      const scored = [];
      for (let i = 0; i < st.localSpools.length; i++) {
        const entry = st.localSpools[i];
        const f = entry.spool;
        if (!matchMaterialGroup(f.type, st.matFilter)) continue;
        if (st.finishFilter !== 'all' && entry.finish !== st.finishFilter) continue;
        const de = ciede2000(pin.lab, entry.lab);
        const availPen = f.availability === 'Esaurito' ? 3.5 : (f.availability === 'In ordine' ? 2.0 : 0);
        scored.push({ entry, de, rank: de + availPen });
      }
      scored.sort((a, b) => a.rank - b.rank);

      if (scored.length === 0) {
        listEl.innerHTML = '<div class="pv-cm-empty">Nessuna bobina in officina corrisponde ai filtri attivi. Prova la scheda <strong>Da Acquistare (SpoolmanDB)</strong>.</div>';
        return;
      }

      if (scored[0].de >= 6.0) {
        nudgeEl.innerHTML = '<span>Nessuna bobina in officina sotto ΔE 6.</span><button type="button" class="btn btn-xs btn-primary" id="pv-cm-go-smdb">Cerca in SpoolmanDB →</button>';
        nudgeEl.classList.remove('hidden');
        const btn = $('pv-cm-go-smdb');
        if (btn) btn.addEventListener('click', () => switchResultsTab('spoolmandb'));
      }

      const top = scored.slice(0, 12);
      for (const row of top) {
        const f = row.entry.spool;
        const v = deltaEVerdict(row.de);
        const card = document.createElement('div');
        card.className = 'pv-cm-card';

        const split = document.createElement('div');
        split.className = 'pv-cm-split-swatch';
        split.title = 'Sinistra: campione · Destra: bobina';
        const swL = document.createElement('i');
        swL.style.backgroundColor = pin.hex || '#6b7280';
        const swR = document.createElement('i');
        swR.style.backgroundColor = f.colorHex || '#6b7280';
        split.append(swL, swR);

        const info = document.createElement('div');
        info.className = 'pv-cm-card-info';
        const rem = f.remainingGrams !== '' && f.remainingGrams !== undefined && f.remainingGrams !== null ? `${Math.round(Number(f.remainingGrams))} g` : '—';
        const metaBits = [
          f.availability || 'Disponibile',
          rem,
          f.location || '',
          f.reliabilityGrade ? `Target ${f.reliabilityGrade}` : ''
        ].filter(Boolean).join(' · ');

        const h1 = document.createElement('div');
        h1.className = 'pv-cm-card-head';
        const titleEl = document.createElement('strong');
        titleEl.textContent = `${f.model || ''} ${f.type || ''}`.trim() || f.code;
        const verdictEl = document.createElement('span');
        verdictEl.className = `pv-cm-verdict ${v.cls}`;
        verdictEl.textContent = `${v.label} · ΔE ${row.de.toFixed(1)}`;
        h1.append(titleEl, verdictEl);

        const h2 = document.createElement('div');
        h2.className = 'pv-cm-card-sub';
        h2.textContent = `${f.colorName || f.colorHex} · ${f.code || ''}` + (row.entry.calibrated ? ' · ★ Calibrato' : '');

        const h3 = document.createElement('div');
        h3.className = 'pv-cm-card-meta';
        h3.textContent = metaBits;

        info.append(h1, h2, h3);

        const acts = document.createElement('div');
        acts.className = 'pv-cm-card-acts';

        const bAr = document.createElement('button');
        bAr.type = 'button';
        bAr.className = 'btn btn-xs';
        bAr.textContent = 'Accosta';
        bAr.addEventListener('click', () => showArOverlay(f.colorHex, `${f.model} ${f.type}`, `${f.colorName} · ΔE ${row.de.toFixed(1)}`));

        const bMain = document.createElement('button');
        bMain.type = 'button';
        bMain.className = 'btn btn-xs btn-primary';
        if (st.mode === 'assign') {
          bMain.textContent = 'Assegna';
          bMain.addEventListener('click', () => {
            if (typeof st.onSelectCb === 'function') st.onSelectCb({ kind: 'local', spool: f, pin });
            close();
          });
        } else {
          bMain.textContent = 'Apri';
          bMain.addEventListener('click', () => {
            close();
            openLocalFilamentInStudio(f.code);
          });
        }

        acts.append(bAr, bMain);
        card.append(split, info, acts);
        listEl.appendChild(card);
      }
      return;
    }

    // Tab 2: Da Acquistare (SpoolmanDB)
    if (!st.smdbLoaded) {
      loadSpoolmanDbForMatcher().then(() => renderMatches());
      return;
    }
    const scored = [];
    for (let i = 0; i < st.smdbItems.length; i++) {
      const entry = st.smdbItems[i];
      const it = entry.item;
      if (!matchMaterialGroup(it.material, st.matFilter)) continue;
      if (st.finishFilter !== 'all' && entry.finish !== st.finishFilter) continue;
      const de = ciede2000(pin.lab, entry.lab);
      scored.push({ entry, de });
    }
    scored.sort((a, b) => a.de - b.de);

    if (scored.length === 0) {
      listEl.innerHTML = '<div class="pv-cm-empty">Nessun filamento SpoolmanDB trovato con questi filtri.</div>';
      return;
    }

    const top = scored.slice(0, 15);
    for (const row of top) {
      const it = row.entry.item;
      const v = deltaEVerdict(row.de);
      const card = document.createElement('div');
      card.className = 'pv-cm-card';

      const split = document.createElement('div');
      split.className = 'pv-cm-split-swatch';
      const swL = document.createElement('i');
      swL.style.backgroundColor = pin.hex || '#6b7280';
      const swR = document.createElement('i');
      swR.style.backgroundColor = it.colorHex || '#6b7280';
      split.append(swL, swR);

      const info = document.createElement('div');
      info.className = 'pv-cm-card-info';
      const h1 = document.createElement('div');
      h1.className = 'pv-cm-card-head';
      const titleEl = document.createElement('strong');
      titleEl.textContent = `${it.manufacturer} ${it.material}`.trim();
      const verdictEl = document.createElement('span');
      verdictEl.className = `pv-cm-verdict ${v.cls}`;
      verdictEl.textContent = `${v.label} · ΔE ${row.de.toFixed(1)}`;
      h1.append(titleEl, verdictEl);

      const h2 = document.createElement('div');
      h2.className = 'pv-cm-card-sub';
      h2.textContent = it.name;

      const metaBits = [
        it.weight ? `${it.weight} g` : '',
        it.spoolWeight !== null && it.spoolWeight !== undefined ? `Tara ${it.spoolWeight} g` : '',
        it.extruderTemp ? `Ugello ${it.extruderTemp}°C` : ''
      ].filter(Boolean).join(' · ');
      const h3 = document.createElement('div');
      h3.className = 'pv-cm-card-meta';
      h3.textContent = metaBits || 'SpoolmanDB';

      info.append(h1, h2, h3);

      const acts = document.createElement('div');
      acts.className = 'pv-cm-card-acts';

      const bAr = document.createElement('button');
      bAr.type = 'button';
      bAr.className = 'btn btn-xs';
      bAr.textContent = 'Accosta';
      bAr.addEventListener('click', () => showArOverlay(it.colorHex, `${it.manufacturer} ${it.material}`, `${it.name} · ΔE ${row.de.toFixed(1)}`));

      const bAdd = document.createElement('button');
      bAdd.type = 'button';
      bAdd.className = 'btn btn-xs btn-primary';
      bAdd.textContent = '+ Aggiungi';
      bAdd.addEventListener('click', () => {
        close();
        addSpoolmanItemToStudio(it);
      });

      acts.append(bAr, bAdd);
      card.append(split, info, acts);
      listEl.appendChild(card);
    }
  }

  // ---------------------------------------------------------------------------
  // Azioni di integrazione con lo Studio (Apri, Aggiungi, Calibra, Copia)
  // ---------------------------------------------------------------------------
  function openLocalFilamentInStudio(code) {
    if (!code) return;
    const tabBtn = document.querySelector('#main-nav-tabs [data-view="filaments"]');
    if (tabBtn) tabBtn.click();
    setTimeout(() => {
      const inp = $('search-input');
      if (!inp) return;
      inp.value = code;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      setTimeout(() => {
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      }, 150);
    }, 120);
  }

  function setInputVal(id, val) {
    const el = $(id);
    if (!el || val === undefined || val === null || val === '') return;
    el.value = String(val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function addSpoolmanItemToStudio(it) {
    const tabBtn = document.querySelector('#main-nav-tabs [data-view="filaments"]');
    if (tabBtn) tabBtn.click();
    setTimeout(() => {
      const newBtn = $('btn-new-filament');
      if (newBtn) newBtn.click();
      setTimeout(() => {
        setInputVal('fil-model', it.manufacturer);
        setInputVal('fil-type', it.material);
        setInputVal('fil-color-name', it.name);
        setInputVal('fil-color-hex', it.colorHex);
        if (it.spoolWeight !== null && it.spoolWeight !== undefined) setInputVal('fil-tare-g', it.spoolWeight);
        if (it.weight) setInputVal('fil-initial-g', it.weight);
        if (typeof SpoolmanDB !== 'undefined' && SpoolmanDB.formatSpecsNote) {
          const specNote = SpoolmanDB.formatSpecsNote(it);
          if (specNote) setInputVal('fil-notes', specNote);
        }
        const regen = $('btn-fil-regen-code');
        if (regen) regen.click();
        toast(`Compilato da SpoolmanDB: ${it.manufacturer} ${it.name}`, 'success');
      }, 180);
    }, 120);
  }

  function applyCalibrationAndClose() {
    const pin = st.pins[st.activePinIdx];
    if (!pin) return;
    buzz([10, 30, 15]);
    if (typeof st.onSelectCb === 'function') {
      st.onSelectCb({ kind: 'calibrate', hex: pin.hex, ral: pin.ral, rgb: pin.rgb });
    }
    close();
  }

  async function copyCurrentColorOrPalette() {
    buzz(6);
    let text = '';
    if (st.pins.length > 1) {
      text = st.pins.map((p, i) => {
        const ralTxt = p.ral ? `≈ RAL ${p.ral.code} (${p.ral.name})` : '';
        return `${i + 1}. ${p.label}: ${p.hex} ${ralTxt}`.trim();
      }).join('\n');
    } else {
      const p = st.pins[0];
      const ralTxt = p.ral ? `≈ RAL ${p.ral.code} (${p.ral.name})` : '';
      text = `${p.hex} ${ralTxt}`.trim();
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        toast(st.pins.length > 1 ? 'Palette copiata (HEX + RAL)!' : `Copiato: ${text}`, 'success');
      } else {
        toast(text);
      }
    } catch {
      toast(text);
    }
  }

  // ---------------------------------------------------------------------------
  // API pubblica: open({ mode, onSelect, onClose }) / close() / isOpen()
  // ---------------------------------------------------------------------------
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

  async function open({ mode = 'match', onSelect = null, onClose = null } = {}) {
    acquireAutoWakeLock();
    buildUI();
    st.mode = mode;
    st.onSelectCb = typeof onSelect === 'function' ? onSelect : null;
    st.onCloseHook = typeof onClose === 'function' ? onClose : null;
    st.open = true;
    st.wbGain = null;
    st.matFilter = 'all';
    st.finishFilter = 'all';
    st.activeTab = 'local';
    st.lastRenderKey = '';
    st.pins = [{ id: 1, label: 'Telaio', nx: 0.5, ny: 0.5, rgb: [45, 52, 60], hex: '#2D343C', lab: rgbToLab(45, 52, 60), ral: findClosestRal(rgbToLab(45, 52, 60)), quality: null }];
    st.activePinIdx = 0;

    hideArOverlay();
    $('pv-cm-wb').classList.remove('active');
    $('pv-cm-wb').innerHTML = `${IC.wb}<span>Calibra Bianco</span>`;
    $('pv-cm-wb-badge').classList.add('hidden');
    $('pv-cm-mat-chips').querySelectorAll('[data-mat]').forEach((x) => x.classList.toggle('active', x.dataset.mat === 'all'));
    $('pv-cm-fin-chips').querySelectorAll('[data-fin]').forEach((x) => x.classList.toggle('active', x.dataset.fin === 'all'));
    document.querySelectorAll('#pv-color-matcher [data-cm-tab]').forEach((b) => b.classList.toggle('active', b.dataset.cmTab === 'local'));

    const isCal = mode === 'calibrate';
    const isAssign = mode === 'assign';
    $('pv-cm-title').textContent = isCal ? 'Calibra Colore Bobina' : isAssign ? 'Abbina Bobina al Ricambio' : 'Color Matcher';
    $('pv-cm-mode-sub').textContent = isCal
      ? 'Inquadra un pezzo già stampato con questa bobina (usa Torcia per luce neutra)'
      : isAssign
        ? 'Campiona il pezzo originale e assegna la bobina più vicina'
        : 'Punta il pezzo o carica una foto · CIEDE2000 + RAL Classic';

    $('pv-cm-cal-bar').classList.toggle('hidden', !isCal);
    $('pv-cm-match-section').classList.toggle('hidden', isCal);
    $('pv-cm-add-pin').classList.toggle('hidden', isCal);

    $('pv-color-matcher').classList.remove('hidden');
    renderPinsDom();
    renderPaletteBar();
    updateSampledUI(false);

    if (!isCal) {
      await loadLocalSpools();
      if (!st.smdbLoaded) loadSpoolmanDbForMatcher();
      st.lastRenderKey = '';
      renderMatches();
    }

    await startCamera();
  }

  function close() {
    if (!st.open) return;
    releaseAutoWakeLock();
    st.open = false;
    stopCamera();
    hideArOverlay();
    const el = $('pv-color-matcher');
    if (el) el.classList.add('hidden');
    if (typeof st.onCloseHook === 'function') {
      try { st.onCloseHook(); } catch { /* ignore */ }
    }
  }

  function isOpen() {
    return st.open;
  }

  // Auto-wire triggers inside Chrome Extension Studio (when pwa.js is not active)
  function mountExtensionTriggers() {
    const isExt = typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;
    if (!isExt) return;
    const pipetteSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 22l1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z"/></svg>';

    const bar = document.querySelector('.command-bar-right');
    if (bar && !$('ext-btn-colormatch')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'ext-btn-colormatch';
      b.className = 'btn btn-xs ext-cm-btn staff-only';
      b.title = 'Color Matcher — Campiona colore da webcam o immagine incollata (Ctrl+V)';
      b.innerHTML = `${pipetteSvg}<span>Colori</span>`;
      b.addEventListener('click', () => open({ mode: 'match' }));
      bar.insertBefore(b, bar.firstChild);
    }

    const filColorRow = $('fil-color-hex') && $('fil-color-hex').closest('.color-input-row');
    if (filColorRow && !$('pwa-btn-cal-spool')) {
      const bCal = document.createElement('button');
      bCal.type = 'button';
      bCal.id = 'pwa-btn-cal-spool';
      bCal.className = 'btn btn-xs pv-cm-inline-btn';
      bCal.title = 'Campiona il colore reale da un pezzo stampato o da una foto';
      bCal.innerHTML = `${pipetteSvg}<span>Calibra</span>`;
      bCal.addEventListener('click', () => {
        open({
          mode: 'calibrate',
          onSelect: ({ hex, ral }) => {
            setInputVal('fil-color-hex', hex);
            const notesEl = $('fil-notes');
            if (notesEl) {
              const ralTag = ral ? ` ≈ RAL ${ral.code}` : '';
              const tag = `[Colore calibrato da stampa ${hex}${ralTag}]`;
              const cleaned = String(notesEl.value || '').replace(/\[Colore calibrato da stampa[^\]]*\]/gi, '').trim();
              setInputVal('fil-notes', cleaned ? `${cleaned} ${tag}` : tag);
            }
            toast(`Colore bobina calibrato: ${hex}${ral ? ' (≈ RAL ' + ral.code + ')' : ''}`, 'success');
          }
        });
      });
      filColorRow.appendChild(bCal);
    }

    const edFilRow = $('f-filament-id') && $('f-filament-id').closest('.input-row');
    if (edFilRow && !$('pwa-btn-editor-cm')) {
      const bAssign = document.createElement('button');
      bAssign.type = 'button';
      bAssign.id = 'pwa-btn-editor-cm';
      bAssign.className = 'btn btn-xs pv-cm-inline-btn';
      bAssign.title = 'Campiona il colore del pezzo e assegna la bobina più vicina';
      bAssign.innerHTML = `${pipetteSvg}<span>Abbina</span>`;
      bAssign.addEventListener('click', () => {
        open({
          mode: 'assign',
          onSelect: ({ spool, pin }) => {
            if (spool && spool.id) {
              setInputVal('f-filament-id', spool.id);
              const ralTxt = pin && pin.ral ? ` (≈ RAL ${pin.ral.code})` : '';
              toast(`Bobina assegnata: ${spool.code}${ralTxt}`, 'success');
            }
          }
        });
      });
      edFilRow.appendChild(bAssign);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountExtensionTriggers);
  } else {
    mountExtensionTriggers();
  }

  function ciede2000Spool(lab1, lab2) {
    return ciede2000(lab1, lab2, 2.2);
  }

  return { open, close, isOpen, ciede2000, ciede2000Spool, findClosestRal, rgbToLab, hexToLab, hexToRgb, rgbToHex };
})();
