// PartVault Studio v5.4.5 — Scheda Cliente Grafica HD per WhatsApp (Zero Dati Sensibili)
// Genera una locandina prodotto ad alta risoluzione (1080px, stile Piano di Stampa / Atelier)
// esattamente come la Vista Cliente (Foto, Galleria miniature, Nome, Marca/Modello, Prezzo,
// Specifiche pubbliche, Dettagli cliente, Logo Studio e QR Code), senza mai esporre costi,
// margini, tempi stampa, giacenza, ubicazione o note interne officina.
window.PVClientCardShare = (() => {
  const $ = (id) => document.getElementById(id);

  const st = {
    built: false,
    open: false,
    partId: null,
    part: null,
    theme: 'light', // 'light' | 'dark'
    showPrice: true,
    lastBlob: null,
    lastUrl: '',
    lastFilename: '',
    lastCaption: '',
    busy: false
  };

  function toast(msg, kind = '') {
    const box = $('toast-container');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3800);
  }

  function formatMoneyIT(val) {
    if (val === '' || val === null || val === undefined || isNaN(Number(val))) return 'Su richiesta';
    return '€ ' + Number(val).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function getStudioInfo() {
    const bridge = window.PartVaultClientCardBridge;
    const settings = (bridge && bridge.getSettings) ? bridge.getSettings() : {};
    return {
      companyName: String(settings.companyName || 'PartVault Studio').trim() || 'PartVault Studio',
      customLogo: String(settings.customLogo || ''),
      hideWipInClientMode: settings.hideWipInClientMode !== false
    };
  }

  function getPublicMaterial(part) {
    const bridge = window.PartVaultClientCardBridge;
    if (bridge && bridge.getPartMaterial) return String(bridge.getPartMaterial(part) || '').trim();
    return String(part.recommendedMaterial || part.material || '').trim();
  }

  function getPublicStatus(part, hideWip) {
    const raw = String(part.status || '').trim();
    if (!raw) return '';
    if (raw === 'Da sistemare') return '';
    if (hideWip && (raw === 'In revisione' || raw === 'Bozza' || raw === 'Prototipo')) return '';
    return raw;
  }

  function buildWhatsAppCaption(part, { showPrice = true } = {}) {
    const studio = getStudioInfo();
    const mat = getPublicMaterial(part);
    const lines = [
      `*${part.name || part.id}*`,
      `Codice: ${part.id}`,
      part.model ? `${part.brand || ''} — ${part.model}`.trim() : (part.brand || '')
    ].filter(Boolean);
    if (mat) lines.push(`Materiale: ${mat}`);
    if (part.dimensions) lines.push(`Misure: ${part.dimensions}`);
    if (part.weight !== '' && part.weight !== null && part.weight !== undefined) lines.push(`Peso: ${part.weight} g`);
    if (showPrice) {
      lines.push(`Prezzo: *${formatMoneyIT(part.price)}*`);
    }
    const desc = String(part.clientNotes || '').trim();
    if (desc) lines.push('', desc);
    lines.push('', `— ${studio.companyName}`);
    return lines.join('\n');
  }

  function loadImageFromSrc(src) {
    return new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function loadImageFromBlob(blob) {
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    try {
      return await loadImageFromSrc(url);
    } finally {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    }
  }

  async function loadPartPhotoImages(part, maxCount = 4) {
    const photos = Array.isArray(part.photos) ? part.photos.slice() : [];
    photos.sort((a, b) => (b && b.isCover ? 1 : 0) - (a && a.isCover ? 1 : 0));
    const imgs = [];
    for (let i = 0; i < photos.length && imgs.length < maxCount; i++) {
      const ph = photos[i];
      if (!ph || !ph.id) continue;
      let blob = null;
      if (typeof PartDB !== 'undefined' && PartDB.getFile) {
        const rec = await PartDB.getFile(ph.id).catch(() => null);
        if (rec && rec.blob) blob = rec.blob;
      }
      if (!blob && ph.driveFileId && typeof DriveSync !== 'undefined' && DriveSync.downloadFileBlobOnDemand) {
        const bridge = window.PartVaultClientCardBridge;
        const settings = bridge && bridge.getSettings ? bridge.getSettings() : null;
        if (settings && DriveSync.isConfigured(settings)) {
          blob = await DriveSync.downloadFileBlobOnDemand(settings, part, ph, 'photo').catch(() => null);
        }
      }
      if (blob) {
        const img = await loadImageFromBlob(blob);
        if (img && img.width > 0 && img.height > 0) imgs.push(img);
      }
    }
    return imgs;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const rawParas = String(text || '').replace(/\r/g, '').split('\n');
    const lines = [];
    for (let p = 0; p < rawParas.length; p++) {
      const words = rawParas[p].trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        if (lines.length > 0 && lines.length < maxLines) lines.push('');
        continue;
      }
      let cur = words[0];
      for (let i = 1; i < words.length; i++) {
        const cand = cur + ' ' + words[i];
        if (ctx.measureText(cand).width <= maxWidth) {
          cur = cand;
        } else {
          lines.push(cur);
          cur = words[i];
          if (lines.length >= maxLines) break;
        }
      }
      if (lines.length < maxLines) lines.push(cur);
      if (lines.length >= maxLines) break;
    }
    if (lines.length > maxLines) lines.length = maxLines;
    const fullClean = String(text || '').replace(/\s+/g, ' ').trim();
    const joinedClean = lines.join(' ').replace(/\s+/g, ' ').trim();
    if (lines.length === maxLines && joinedClean.length < fullClean.length) {
      let last = lines[maxLines - 1];
      while (last.length > 4 && ctx.measureText(last + '…').width > maxWidth) {
        last = last.slice(0, -1).trimEnd();
      }
      lines[maxLines - 1] = last + '…';
    }
    return lines;
  }

  function drawCoverImage(ctx, img, x, y, w, h, radius) {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.clip();
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, x + (w - dw) * 0.5, y + (h - dh) * 0.5, dw, dh);
    ctx.restore();
  }

  function drawContainHeroImage(ctx, img, x, y, w, h, radius, bgFill) {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.clip();

    ctx.fillStyle = bgFill;
    ctx.fillRect(x, y, w, h);
    try {
      ctx.save();
      ctx.filter = 'blur(26px) brightness(0.92)';
      ctx.globalAlpha = 0.28;
      const bgScale = Math.max(w / img.width, h / img.height) * 1.08;
      const bw = img.width * bgScale;
      const bh = img.height * bgScale;
      ctx.drawImage(img, x + (w - bw) * 0.5, y + (h - bh) * 0.5, bw, bh);
      ctx.restore();
    } catch { /* ignore */ }

    const pad = 16;
    const availW = w - pad * 2;
    const availH = h - pad * 2;
    const scale = Math.min(availW / img.width, availH / img.height);
    const dw = Math.round(img.width * scale);
    const dh = Math.round(img.height * scale);
    const dx = Math.round(x + (w - dw) * 0.5);
    const dy = Math.round(y + (h - dh) * 0.5);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    roundRectPath(ctx, dx, dy, dw, dh, 14);
    ctx.fillStyle = bgFill;
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, dx, dy, dw, dh, 14);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();

    ctx.restore();
  }

  function drawDefaultEmblem(ctx, cx, cy, size) {
    ctx.save();
    const r = size * 0.44;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 3) * i - Math.PI / 2;
      const px = cx + r * Math.cos(ang);
      const py = cy + r * Math.sin(ang);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = '#34C3B4';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy + r);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx - r * Math.cos(Math.PI / 6), cy - r * Math.sin(Math.PI / 6));
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + r * Math.cos(Math.PI / 6), cy - r * Math.sin(Math.PI / 6));
    ctx.strokeStyle = '#F5C842';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  function drawQrMatrix(ctx, text, x, y, boxSize) {
    if (typeof QRCodeGen === 'undefined' || !QRCodeGen.encodeMatrix) return;
    try {
      const mat = QRCodeGen.encodeMatrix(String(text || ''));
      const n = mat.length;
      const pad = 8;
      const cell = (boxSize - pad * 2) / n;
      ctx.save();
      roundRectPath(ctx, x, y, boxSize, boxSize, 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.fillStyle = '#11151B';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (mat[r][c] === 2) {
            ctx.fillRect(
              Math.floor(x + pad + c * cell),
              Math.floor(y + pad + r * cell),
              Math.ceil(cell),
              Math.ceil(cell)
            );
          }
        }
      }
      ctx.restore();
    } catch { /* ignore */ }
  }

  async function generateClientCardBlob(part, { theme = 'light', showPrice = true } = {}) {
    if (!part) throw new Error('Articolo non trovato.');
    const studio = getStudioInfo();
    const isDark = theme === 'dark';

    const PAL = isDark ? {
      bg: '#14181F',
      surface: '#1C222B',
      surfaceAlt: '#232B36',
      border: '#2E3847',
      headerBg: '#0F1319',
      headerBorder: '#28313E',
      text: '#F3F6FA',
      textSec: '#BCC6D4',
      textMuted: '#8895A7',
      accent: '#34C3B4',
      copper: '#E39A5C',
      priceBg: 'rgba(52, 195, 180, 0.13)',
      priceBorder: 'rgba(52, 195, 180, 0.42)',
      heroBg: '#0F1319'
    } : {
      bg: '#F4F6F9',
      surface: '#FFFFFF',
      surfaceAlt: '#F8FAFC',
      border: '#E1E7EF',
      headerBg: '#181D24',
      headerBorder: '#2B3340',
      text: '#141921',
      textSec: '#3F4B5B',
      textMuted: '#69778A',
      accent: '#188E82',
      copper: '#B8642B',
      priceBg: '#EEF8F6',
      priceBorder: '#A9DFD9',
      heroBg: '#EBEEF3'
    };

    const FONT = '"Fira Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    const [photos, logoImg] = await Promise.all([
      loadPartPhotoImages(part, 4),
      studio.customLogo ? loadImageFromSrc(studio.customLogo) : Promise.resolve(null)
    ]);

    const W = 1080;
    const M = 48;
    const INNER_W = W - M * 2;

    const mat = getPublicMaterial(part);
    const specs = [
      { label: 'CODICE RIFERIMENTO', value: part.id || '—' },
      { label: 'MARCA', value: part.brand || '—' }
    ];
    if (part.model) specs.push({ label: 'MODELLO / LINEA', value: part.model });
    if (mat) specs.push({ label: 'MATERIALE CONSIGLIATO', value: mat });
    if (part.dimensions) specs.push({ label: 'MISURE', value: part.dimensions });
    if (part.weight !== '' && part.weight !== null && part.weight !== undefined) {
      specs.push({ label: 'PESO INDICATIVO', value: `${part.weight} g` });
    }

    const clientDesc = String(part.clientNotes || '').trim();
    const pubStatus = getPublicStatus(part, studio.hideWipInClientMode);

    const measCanvas = document.createElement('canvas');
    const mctx = measCanvas.getContext('2d');
    const titleMaxW = showPrice ? INNER_W - 310 : INNER_W;
    mctx.font = `700 42px ${FONT}`;
    const titleLines = wrapLines(mctx, part.name || part.id, titleMaxW, 2);
    mctx.font = `400 24px ${FONT}`;
    const descLines = clientDesc ? wrapLines(mctx, clientDesc, INNER_W - 60, 6) : [];

    const headerH = 148;
    const heroH = photos.length > 0 ? 540 : 250;
    const extraThumbsH = photos.length > 1 ? 112 : 0;
    const titleBlockH = Math.max(showPrice ? 124 : 84, 34 + titleLines.length * 52 + 12);
    const specRows = Math.ceil(specs.length / 2);
    const specsH = specRows * 96 + (specRows - 1) * 16;
    const descH = descLines.length > 0 ? (64 + descLines.length * 34 + 26) : 0;
    const footerH = 128;

    const totalH = headerH + 34 + heroH + (extraThumbsH ? extraThumbsH + 18 : 0) + 34 + titleBlockH + 28 + specsH + (descH ? 24 + descH : 0) + 34 + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = PAL.bg;
    ctx.fillRect(0, 0, W, totalH);

    // Header
    ctx.fillStyle = PAL.headerBg;
    ctx.fillRect(0, 0, W, headerH);
    const barGrad = ctx.createLinearGradient(0, 0, W, 0);
    barGrad.addColorStop(0, '#34C3B4');
    barGrad.addColorStop(0.65, '#34C3B4');
    barGrad.addColorStop(1, '#E09156');
    ctx.fillStyle = barGrad;
    ctx.fillRect(0, 0, W, 8);
    ctx.fillStyle = PAL.headerBorder;
    ctx.fillRect(0, headerH - 2, W, 2);

    const logoX = M, logoY = 36, logoS = 78;
    ctx.save();
    roundRectPath(ctx, logoX, logoY, logoS, logoS, 18);
    ctx.fillStyle = '#222933';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.stroke();
    if (logoImg) {
      ctx.clip();
      const lScale = Math.min((logoS - 12) / logoImg.width, (logoS - 12) / logoImg.height);
      const lw = logoImg.width * lScale;
      const lh = logoImg.height * lScale;
      ctx.drawImage(logoImg, logoX + (logoS - lw) * 0.5, logoY + (logoS - lh) * 0.5, lw, lh);
    } else {
      drawDefaultEmblem(ctx, logoX + logoS / 2, logoY + logoS / 2, logoS);
    }
    ctx.restore();

    const brandTextX = logoX + logoS + 22;
    ctx.fillStyle = '#F3F6FA';
    ctx.font = `700 32px ${FONT}`;
    ctx.textBaseline = 'top';
    const compClip = studio.companyName.length > 26 ? studio.companyName.slice(0, 25) + '…' : studio.companyName;
    ctx.fillText(compClip, brandTextX, 43);

    ctx.fillStyle = '#9BA7B8';
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText('SCHEDA TECNICA PRODOTTO', brandTextX, 85);

    ctx.font = `700 23px ${MONO}`;
    const idText = String(part.id || '').toUpperCase();
    const idW = Math.max(130, ctx.measureText(idText).width + 38);
    const idX = W - M - idW;
    const idY = pubStatus ? 34 : 52;
    ctx.save();
    roundRectPath(ctx, idX, idY, idW, 44, 12);
    ctx.fillStyle = 'rgba(52, 195, 180, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 195, 180, 0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#7CEAE0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(idText, idX + idW / 2, idY + 23);
    ctx.restore();

    if (pubStatus) {
      ctx.save();
      ctx.font = `700 15px ${FONT}`;
      const stTxt = pubStatus.toUpperCase();
      const stW = ctx.measureText(stTxt).width + 26;
      const stX = W - M - stW;
      const stY = idY + 54;
      roundRectPath(ctx, stX, stY, stW, 28, 999);
      ctx.fillStyle = 'rgba(245, 200, 66, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 200, 66, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#F5C842';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stTxt, stX + stW / 2, stY + 14.5);
      ctx.restore();
    }

    let y = headerH + 34;

    // Hero photo
    if (photos.length > 0) {
      drawContainHeroImage(ctx, photos[0], M, y, INNER_W, heroH, 24, PAL.heroBg);
      ctx.save();
      roundRectPath(ctx, M, y, INNER_W, heroH, 24);
      ctx.strokeStyle = PAL.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      roundRectPath(ctx, M, y, INNER_W, heroH, 24);
      ctx.fillStyle = PAL.surface;
      ctx.fill();
      ctx.strokeStyle = PAL.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      drawDefaultEmblem(ctx, W / 2, y + heroH * 0.42, 92);
      ctx.fillStyle = PAL.textMuted;
      ctx.font = `500 22px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Immagine prodotto non ancora associata', W / 2, y + heroH * 0.74);
      ctx.restore();
    }
    y += heroH;

    if (photos.length > 1) {
      y += 18;
      const thumbs = photos.slice(1, 4);
      const gap = 16;
      const tw = Math.floor((INNER_W - gap * (thumbs.length - 1)) / thumbs.length);
      const th = extraThumbsH;
      for (let i = 0; i < thumbs.length; i++) {
        const tx = M + i * (tw + gap);
        drawCoverImage(ctx, thumbs[i], tx, y, tw, th, 16);
        ctx.save();
        roundRectPath(ctx, tx, y, tw, th, 16);
        ctx.strokeStyle = PAL.border;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
      y += extraThumbsH;
    }

    y += 34;

    // Title & Price
    const bmText = (part.model ? `${part.brand || ''} · ${part.model}` : (part.brand || '')).trim().toUpperCase();
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = PAL.copper;
    ctx.font = `700 20px ${FONT}`;
    if (bmText) ctx.fillText(bmText, M, y);

    ctx.fillStyle = PAL.text;
    ctx.font = `700 42px ${FONT}`;
    let ty = y + (bmText ? 30 : 2);
    for (const line of titleLines) {
      ctx.fillText(line, M, ty);
      ty += 52;
    }
    ctx.restore();

    if (showPrice) {
      const pW = 286, pH = 114;
      const pX = W - M - pW, pY = y;
      ctx.save();
      roundRectPath(ctx, pX, pY, pW, pH, 20);
      ctx.fillStyle = PAL.priceBg;
      ctx.fill();
      ctx.strokeStyle = PAL.priceBorder;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = PAL.accent;
      ctx.font = `700 15px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('PREZZO', pX + pW - 24, pY + 20);

      const priceStr = formatMoneyIT(part.price);
      const pFontSize = priceStr.length > 10 ? 32 : 42;
      ctx.fillStyle = PAL.text;
      ctx.font = `700 ${pFontSize}px ${FONT}`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(priceStr, pX + pW - 24, pY + pH - 20);
      ctx.restore();
    }

    y += titleBlockH + 28;

    // Specs grid
    const colGap = 18, rowGap = 16;
    const tileW = (INNER_W - colGap) / 2;
    const tileH = 96;

    for (let i = 0; i < specs.length; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const isLastSingle = (i === specs.length - 1) && (specs.length % 2 === 1);
      const tx = M + col * (tileW + colGap);
      const tw = isLastSingle ? INNER_W : tileW;
      const ty2 = y + row * (tileH + rowGap);

      ctx.save();
      roundRectPath(ctx, tx, ty2, tw, tileH, 16);
      ctx.fillStyle = PAL.surface;
      ctx.fill();
      ctx.strokeStyle = PAL.border;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PAL.textMuted;
      ctx.font = `700 14px ${FONT}`;
      ctx.fillText(specs[i].label, tx + 22, ty2 + 18);

      ctx.fillStyle = PAL.text;
      ctx.font = `600 25px ${FONT}`;
      let valStr = String(specs[i].value || '—');
      const maxValW = tw - 44;
      while (valStr.length > 4 && ctx.measureText(valStr).width > maxValW) {
        valStr = valStr.slice(0, -1).trimEnd();
      }
      if (valStr !== String(specs[i].value || '—')) valStr += '…';
      ctx.fillText(valStr, tx + 22, ty2 + 46);
      ctx.restore();
    }

    y += specsH;

    if (descLines.length > 0) {
      y += 24;
      ctx.save();
      roundRectPath(ctx, M, y, INNER_W, descH, 18);
      ctx.fillStyle = PAL.surface;
      ctx.fill();
      ctx.strokeStyle = PAL.border;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      roundRectPath(ctx, M, y, 8, descH, 4);
      ctx.fillStyle = PAL.accent;
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = PAL.accent;
      ctx.font = `700 15px ${FONT}`;
      ctx.fillText('DETTAGLI PRODOTTO', M + 30, y + 22);

      ctx.fillStyle = PAL.textSec;
      ctx.font = `400 24px ${FONT}`;
      let dy = y + 54;
      for (const ln of descLines) {
        ctx.fillText(ln, M + 30, dy);
        dy += 34;
      }
      ctx.restore();
      y += descH;
    }

    // Footer + QR Code
    y += 34;
    ctx.fillStyle = PAL.surfaceAlt;
    ctx.fillRect(0, y, W, footerH);
    ctx.fillStyle = PAL.border;
    ctx.fillRect(0, y, W, 2);

    const qrSize = 90;
    drawQrMatrix(ctx, part.id || studio.companyName, W - M - qrSize, y + (footerH - qrSize) / 2, qrSize);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = PAL.text;
    ctx.font = `700 22px ${FONT}`;
    ctx.fillText(studio.companyName, M, y + 32);

    const todayStr = new Date().toLocaleDateString('it-IT');
    ctx.fillStyle = PAL.textMuted;
    ctx.font = `500 18px ${FONT}`;
    ctx.fillText(`Scheda informativa cliente · Rif. ${part.id} · ${todayStr}`, M, y + 66);
    ctx.restore();

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) reject(new Error('Errore generazione immagine PNG.'));
        else resolve(blob);
      }, 'image/png', 0.96);
    });
  }

  function buildModal() {
    if (st.built) return;
    st.built = true;

    const wrap = document.createElement('div');
    wrap.id = 'pv-wa-card-modal';
    wrap.className = 'modal-backdrop hidden';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Invia Scheda Cliente su WhatsApp');
    wrap.style.zIndex = '410';

    wrap.innerHTML = `
      <div class="modal pv-wa-modal">
        <div class="modal-header">
          <h3 class="modal-title">
            <span>Scheda Cliente WhatsApp</span>
            <span id="pv-wa-id-chip" class="id-chip"></span>
          </h3>
          <button type="button" id="pv-wa-close" class="btn btn-sm">Chiudi</button>
        </div>
        <div class="modal-body pv-wa-body">
          <div class="pv-wa-toolbar">
            <div class="pv-wa-seg" role="group" aria-label="Stile scheda grafica">
              <button type="button" class="pv-wa-seg-btn active" data-wa-theme="light">Stile Chiaro</button>
              <button type="button" class="pv-wa-seg-btn" data-wa-theme="dark">Stile Atelier Scuro</button>
            </div>
            <label class="pv-wa-chk">
              <input type="checkbox" id="pv-wa-show-price" checked>
              <span>Mostra prezzo</span>
            </label>
          </div>
          <div class="pv-wa-preview-wrap">
            <div id="pv-wa-loader" class="pv-wa-loader">Generazione scheda grafica HD…</div>
            <img id="pv-wa-preview-img" class="pv-wa-preview-img hidden" alt="Anteprima scheda cliente">
          </div>
          <div class="pv-wa-safe-note">Solo dati pubblici (foto, codice, materiale, misure, peso, prezzo e dettagli cliente). Costi, margini, stock e note officina sono sempre esclusi.</div>
        </div>
        <div class="modal-footer pv-wa-footer">
          <div class="pv-wa-sec-acts">
            <button type="button" id="pv-wa-copy-img" class="btn btn-sm" title="Copia l'immagine PNG negli appunti">Copia PNG</button>
            <button type="button" id="pv-wa-download" class="btn btn-sm" title="Salva l'immagine PNG sul dispositivo">Scarica PNG</button>
            <button type="button" id="pv-wa-copy-txt" class="btn btn-sm" title="Copia solo il testo formattato per WhatsApp">Solo Testo</button>
          </div>
          <button type="button" id="pv-wa-send" class="btn btn-sm pv-wa-send-btn">Invia su WhatsApp</button>
        </div>
      </div>`;

    document.body.appendChild(wrap);

    $('pv-wa-close').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });

    wrap.querySelectorAll('[data-wa-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st.theme = btn.dataset.waTheme === 'dark' ? 'dark' : 'light';
        wrap.querySelectorAll('[data-wa-theme]').forEach((b) => b.classList.toggle('active', b === btn));
        renderPreview();
      });
    });

    $('pv-wa-show-price').addEventListener('change', (e) => {
      st.showPrice = !!e.target.checked;
      renderPreview();
    });

    $('pv-wa-copy-img').addEventListener('click', copyCardImageToClipboard);
    $('pv-wa-download').addEventListener('click', downloadCardPng);
    $('pv-wa-copy-txt').addEventListener('click', copyCaptionOnly);
    $('pv-wa-send').addEventListener('click', sendCardToWhatsApp);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && st.open) {
        e.stopPropagation();
        close();
      }
    }, true);
  }

  async function renderPreview() {
    if (!st.part) return;
    st.busy = true;
    const loader = $('pv-wa-loader');
    const imgEl = $('pv-wa-preview-img');
    if (loader) {
      loader.textContent = 'Generazione scheda grafica HD…';
      loader.classList.remove('hidden');
    }
    if (imgEl) imgEl.classList.add('hidden');

    try {
      const blob = await generateClientCardBlob(st.part, { theme: st.theme, showPrice: st.showPrice });
      if (st.lastUrl) {
        try { URL.revokeObjectURL(st.lastUrl); } catch { /* ignore */ }
      }
      st.lastBlob = blob;
      st.lastUrl = URL.createObjectURL(blob);
      const safeName = `${st.part.id || 'Scheda'}_${st.part.name || 'Articolo'}`.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 64);
      st.lastFilename = `Scheda_${safeName}.png`;
      st.lastCaption = buildWhatsAppCaption(st.part, { showPrice: st.showPrice });

      if (imgEl) {
        imgEl.src = st.lastUrl;
        imgEl.classList.remove('hidden');
      }
      if (loader) loader.classList.add('hidden');
    } catch (err) {
      if (loader) loader.textContent = 'Errore generazione scheda: ' + (err && err.message ? err.message : String(err));
    } finally {
      st.busy = false;
    }
  }

  async function copyCardImageToClipboard() {
    if (!st.lastBlob) return false;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': st.lastBlob })]);
        toast('Scheda grafica PNG copiata negli appunti! Incollala in WhatsApp con Ctrl+V.', 'success');
        return true;
      } catch { /* fallback below */ }
    }
    toast('Copia immagine non supportata dal browser: uso Scarica PNG.', 'info');
    downloadCardPng();
    return false;
  }

  function downloadCardPng() {
    if (!st.lastBlob || !st.lastUrl) return;
    const a = document.createElement('a');
    a.href = st.lastUrl;
    a.download = st.lastFilename || 'Scheda_Cliente.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Scheda salvata: ${a.download}`, 'success');
  }

  async function copyCaptionOnly() {
    if (!st.lastCaption) return;
    try {
      await navigator.clipboard.writeText(st.lastCaption);
      toast('Testo riepilogo WhatsApp copiato negli appunti!', 'success');
    } catch {
      toast('Impossibile copiare il testo negli appunti.', 'error');
    }
  }

  async function sendCardToWhatsApp() {
    if (!st.part || !st.lastBlob) return;
    const file = new File([st.lastBlob], st.lastFilename || 'Scheda_Cliente.png', { type: 'image/png' });
    const title = `${st.part.name || st.part.id} (${st.part.id})`;
    const text = st.lastCaption;

    // 1) Smartphone / PWA: Native Share Sheet with HD PNG + Caption -> tap WhatsApp!
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title, text, files: [file] });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    // 2) Desktop PC (Chrome Extension / Desktop Browser): Copy HD PNG to clipboard + open WhatsApp!
    let copied = false;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': st.lastBlob })]);
        copied = true;
      } catch { copied = false; }
    }
    if (!copied) downloadCardPng();

    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener');
    toast(
      copied
        ? 'Scheda grafica copiata negli appunti e WhatsApp aperto! Premi Ctrl+V nella chat per allegarla.'
        : 'Scheda PNG scaricata e WhatsApp aperto! Trascina il file nella chat del cliente.',
      'success'
    );
  }

  async function resolvePartById(partOrId) {
    if (partOrId && typeof partOrId === 'object') return partOrId;
    const id = String(partOrId || '').trim();
    if (!id) return null;
    const bridge = window.PartVaultClientCardBridge;
    if (bridge && bridge.getPart) {
      const hit = bridge.getPart(id);
      if (hit) return hit;
    }
    if (typeof PartDB !== 'undefined' && PartDB.getPart) {
      return await PartDB.getPart(id).catch(() => null);
    }
    return null;
  }

  async function open(partOrId) {
    const part = await resolvePartById(partOrId);
    if (!part) {
      toast('Articolo non trovato.', 'error');
      return;
    }
    buildModal();
    st.open = true;
    st.part = part;
    st.partId = part.id;
    $('pv-wa-id-chip').textContent = part.id || '';
    $('pv-wa-show-price').checked = st.showPrice;
    $('pv-wa-card-modal').classList.remove('hidden');
    await renderPreview();
  }

  function close() {
    if (!st.open) return;
    st.open = false;
    const el = $('pv-wa-card-modal');
    if (el) el.classList.add('hidden');
  }

  function isOpen() {
    return st.open;
  }

  return { open, close, isOpen, generateClientCardBlob, buildWhatsAppCaption };
})();
