// PartVault Studio v5.4.6 — Scheda Cliente Grafica HD per WhatsApp (Showroom Editorial)
// Genera una locandina prodotto HD (1080px) pulita ed elegante per il cliente finale:
// espone esclusivamente Foto (Hero + miniature), Marca, Modello/Linea, Nome Prodotto,
// Stato pubblico, Prezzo (opzionale), Dimensioni e Dettagli cliente.
// Esclude sempre: codice di riferimento interno, materiale, peso, QR interno, costi,
// margini, tempi stampa, giacenza, ubicazione e note officina.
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

  function getPublicStatus(part, hideWip) {
    const raw = String(part.status || '').trim();
    if (!raw) return '';
    if (raw === 'Da sistemare') return '';
    if (hideWip && (raw === 'In revisione' || raw === 'Bozza' || raw === 'Prototipo')) return '';
    return raw;
  }

  function buildWhatsAppCaption(part, { showPrice = true } = {}) {
    const studio = getStudioInfo();
    const lines = [
      `*${part.name || 'Prodotto'}*`,
      part.model ? `${part.brand || ''} — ${part.model}`.trim() : (part.brand || ''),
      PVAttrezzi.altri(part).length ? `Va bene anche per ${PVAttrezzi.testo(PVAttrezzi.altri(part))}` : ''
    ].filter(Boolean);
    if (part.dimensions) lines.push(`Dimensioni: ${part.dimensions}`);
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
      ctx.filter = 'blur(28px) brightness(0.92)';
      ctx.globalAlpha = 0.30;
      const bgScale = Math.max(w / img.width, h / img.height) * 1.1;
      const bw = img.width * bgScale;
      const bh = img.height * bgScale;
      ctx.drawImage(img, x + (w - bw) * 0.5, y + (h - bh) * 0.5, bw, bh);
      ctx.restore();
    } catch { /* ignore */ }

    const pad = 18;
    const availW = w - pad * 2;
    const availH = h - pad * 2;
    const scale = Math.min(availW / img.width, availH / img.height);
    const dw = Math.round(img.width * scale);
    const dh = Math.round(img.height * scale);
    const dx = Math.round(x + (w - dw) * 0.5);
    const dy = Math.round(y + (h - dh) * 0.5);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    roundRectPath(ctx, dx, dy, dw, dh, 16);
    ctx.fillStyle = bgFill;
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, dx, dy, dw, dh, 16);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();

    ctx.restore();
  }

  // Marchio PartVault "Strato": P affettata in strati, l'ultimo in ottone (griglia 64).
  function drawDefaultEmblem(ctx, cx, cy, size, bodyColor = '#E4E9EC', plateColor = '#4B6172') {
    ctx.save();
    const s = size / 64;
    const ox = cx - 32 * s;
    const oy = cy - 32 * s;
    const ys = [13, 19.4, 25.8, 32.2, 38.6, 45];
    const segs = [[[17, 43]], [[17, 28], [38, 47]], [[17, 28], [38, 47]], [[17, 43]], [[17, 28]], [[17, 28]]];
    ys.forEach((y, i) => {
      segs[i].forEach(([a, b]) => {
        roundRectPath(ctx, ox + a * s, oy + y * s, (b - a) * s, 5 * s, 1.2 * s);
        ctx.fillStyle = i === 0 ? '#E2A93B' : bodyColor;
        ctx.fill();
      });
    });
    roundRectPath(ctx, ox + 13 * s, oy + 52.4 * s, 38 * s, 1.6 * s, 0.8 * s);
    ctx.fillStyle = plateColor;
    ctx.fill();
    ctx.restore();
  }

  async function generateClientCardBlob(part, { theme = 'light', showPrice = true } = {}) {
    if (!part) throw new Error('Articolo non trovato.');
    const studio = getStudioInfo();
    const isDark = theme === 'dark';

    const PAL = isDark ? {
      bg: '#0E1821',
      surface: '#15222D',
      surfaceAlt: '#1B2A37',
      border: '#26394A',
      headerBg: '#13212D',
      headerBorder: '#26394A',
      text: '#E7ECEF',
      textSec: '#B3C0CA',
      textMuted: '#7F8E9B',
      accent: '#E8B04A',
      accentSoft: 'rgba(232, 176, 74, 0.14)',
      copper: '#E8B04A',
      priceBg: 'rgba(232, 176, 74, 0.12)',
      priceBorder: 'rgba(232, 176, 74, 0.45)',
      heroBg: '#0A131B'
    } : {
      bg: '#E8EAE7',
      surface: '#FBFBFA',
      surfaceAlt: '#F0F2EF',
      border: '#D5DAD6',
      headerBg: '#13212D',
      headerBorder: '#26394A',
      text: '#13212D',
      textSec: '#384957',
      textMuted: '#5F6E7A',
      accent: '#8F5F0C',
      accentSoft: 'rgba(226, 169, 59, 0.16)',
      copper: '#8F5F0C',
      priceBg: 'rgba(226, 169, 59, 0.14)',
      priceBorder: 'rgba(226, 169, 59, 0.6)',
      heroBg: '#E1E5E2'
    };

    const FONT = '"Fira Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

    const [photos, logoImg] = await Promise.all([
      loadPartPhotoImages(part, 4),
      studio.customLogo ? loadImageFromSrc(studio.customLogo) : Promise.resolve(null)
    ]);

    const W = 1080;
    const M = 52;
    const INNER_W = W - M * 2; // 976

    // Strictly commercial public attributes only (NO internal ID, NO material, NO weight)
    const specs = [];
    if (part.brand) specs.push({ label: 'MARCA', value: part.brand });
    if (part.model) specs.push({ label: 'MODELLO / LINEA', value: part.model });
    if (part.dimensions) specs.push({ label: 'DIMENSIONI', value: part.dimensions });

    const anche = PVAttrezzi.altri(part);
    const clientDesc = [anche.length ? `Va bene anche per ${PVAttrezzi.testo(anche, 8)}.` : '', String(part.clientNotes || '').trim()].filter(Boolean).join('\n');
    const pubStatus = getPublicStatus(part, studio.hideWipInClientMode);

    const measCanvas = document.createElement('canvas');
    const mctx = measCanvas.getContext('2d');
    const titleMaxW = showPrice ? INNER_W - 314 : INNER_W;
    mctx.font = `700 44px ${FONT}`;
    const titleLines = wrapLines(mctx, part.name || 'Prodotto', titleMaxW, 2);
    mctx.font = `400 25px ${FONT}`;
    const descLines = clientDesc ? wrapLines(mctx, clientDesc, INNER_W - 64, 8) : [];

    const headerH = 144;
    const heroH = photos.length > 0 ? 600 : 270;
    const extraThumbsH = photos.length > 1 ? 120 : 0;
    const titleBlockH = Math.max(showPrice ? 124 : 88, 34 + titleLines.length * 54 + 10);
    const specsH = specs.length > 0 ? 104 : 0;
    const descH = descLines.length > 0 ? (68 + descLines.length * 36 + 28) : 0;
    const footerH = 104;

    const totalH = headerH
      + 36 + heroH
      + (extraThumbsH ? extraThumbsH + 18 : 0)
      + 36 + titleBlockH
      + (specsH ? 28 + specsH : 0)
      + (descH ? 24 + descH : 0)
      + 38 + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = PAL.bg;
    ctx.fillRect(0, 0, W, totalH);

    // 1) Showroom Header (Logo + Studio Name + Optional Public Status Pill, zero internal IDs)
    ctx.fillStyle = PAL.headerBg;
    ctx.fillRect(0, 0, W, headerH);

    const barGrad = ctx.createLinearGradient(0, 0, W, 0);
    barGrad.addColorStop(0, '#E2A93B');
    barGrad.addColorStop(1, '#E2A93B');
    ctx.fillStyle = barGrad;
    ctx.fillRect(0, 0, W, 8);

    ctx.fillStyle = PAL.headerBorder;
    ctx.fillRect(0, headerH - 2, W, 2);

    const logoX = M, logoY = 34, logoS = 78;
    ctx.save();
    roundRectPath(ctx, logoX, logoY, logoS, logoS, 18);
    ctx.fillStyle = '#13212D';
    ctx.fill();
    ctx.strokeStyle = 'rgba(220,232,242,0.14)';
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
    ctx.fillStyle = '#E4E9EC';
    ctx.font = `700 32px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const compClip = studio.companyName.length > 26 ? studio.companyName.slice(0, 25) + '…' : studio.companyName;
    ctx.fillText(compClip, brandTextX, 42);

    ctx.fillStyle = '#8A9BAA';
    ctx.font = `600 17px ${FONT}`;
    ctx.fillText('Scheda prodotto', brandTextX, 84);

    if (pubStatus) {
      ctx.save();
      ctx.font = `700 16px ${FONT}`;
      const stTxt = pubStatus.toUpperCase();
      const stW = Math.max(132, ctx.measureText(stTxt).width + 36);
      const stX = W - M - stW;
      const stY = 53;
      roundRectPath(ctx, stX, stY, stW, 40, 999);
      ctx.fillStyle = 'rgba(226, 169, 59, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 169, 59, 0.62)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#E8B04A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stTxt, stX + stW / 2, stY + 20.5);
      ctx.restore();
    }

    let y = headerH + 36;

    // 2) Hero Photo Showcase
    if (photos.length > 0) {
      drawContainHeroImage(ctx, photos[0], M, y, INNER_W, heroH, 26, PAL.heroBg);
      ctx.save();
      roundRectPath(ctx, M, y, INNER_W, heroH, 26);
      ctx.strokeStyle = PAL.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      roundRectPath(ctx, M, y, INNER_W, heroH, 26);
      ctx.fillStyle = PAL.surface;
      ctx.fill();
      ctx.strokeStyle = PAL.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      drawDefaultEmblem(ctx, W / 2, y + heroH * 0.42, 94, isDark ? '#E4E9EC' : '#13212D', isDark ? '#4B6172' : '#9AA8B3');
      ctx.fillStyle = PAL.textMuted;
      ctx.font = `500 22px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Immagine prodotto in preparazione', W / 2, y + heroH * 0.75);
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

    y += 36;

    // 3) Product Identity + Price Feature Box
    const bmText = (part.model ? `${part.brand || ''} · ${part.model}` : (part.brand || '')).trim().toUpperCase();
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = PAL.copper;
    ctx.font = `700 20px ${FONT}`;
    if (bmText) ctx.fillText(bmText, M, y);

    ctx.fillStyle = PAL.text;
    ctx.font = `700 44px ${FONT}`;
    let ty = y + (bmText ? 32 : 2);
    for (const line of titleLines) {
      ctx.fillText(line, M, ty);
      ty += 54;
    }
    ctx.restore();

    if (showPrice) {
      const pW = 290, pH = 116;
      const pX = W - M - pW, pY = y;
      ctx.save();
      roundRectPath(ctx, pX, pY, pW, pH, 22);
      ctx.fillStyle = PAL.priceBg;
      ctx.fill();
      ctx.strokeStyle = PAL.priceBorder;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = PAL.accent;
      ctx.font = `700 15px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('PREZZO', pX + pW - 26, pY + 20);

      const priceStr = formatMoneyIT(part.price);
      const pFontSize = priceStr.length > 10 ? 33 : 43;
      ctx.fillStyle = PAL.text;
      ctx.font = `700 ${pFontSize}px ${FONT}`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(priceStr, pX + pW - 26, pY + pH - 20);
      ctx.restore();
    }

    y += titleBlockH;

    // 4) Balanced Single-Row Spec Bar (1, 2, or 3 equal-width cards)
    if (specs.length > 0) {
      y += 28;
      const colGap = 16;
      const tileW = (INNER_W - colGap * (specs.length - 1)) / specs.length;
      const tileH = specsH;

      for (let i = 0; i < specs.length; i++) {
        const tx = M + i * (tileW + colGap);
        ctx.save();
        roundRectPath(ctx, tx, y, tileW, tileH, 18);
        ctx.fillStyle = PAL.surface;
        ctx.fill();
        ctx.strokeStyle = PAL.border;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        roundRectPath(ctx, tx + 22, y + 18, 28, 4, 2);
        ctx.fillStyle = i === specs.length - 1 && specs[i].label === 'DIMENSIONI' ? PAL.accent : PAL.copper;
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = PAL.textMuted;
        ctx.font = `700 13.5px ${FONT}`;
        ctx.fillText(specs[i].label, tx + 22, y + 30);

        ctx.fillStyle = PAL.text;
        ctx.font = `600 25px ${FONT}`;
        let valStr = String(specs[i].value || '—');
        const maxValW = tileW - 44;
        while (valStr.length > 4 && ctx.measureText(valStr).width > maxValW) {
          valStr = valStr.slice(0, -1).trimEnd();
        }
        if (valStr !== String(specs[i].value || '—')) valStr += '…';
        ctx.fillText(valStr, tx + 22, y + 56);
        ctx.restore();
      }
      y += specsH;
    }

    // 5) Client Details Card
    if (descLines.length > 0) {
      y += 24;
      ctx.save();
      roundRectPath(ctx, M, y, INNER_W, descH, 20);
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
      ctx.fillText('DETTAGLI', M + 32, y + 22);

      ctx.fillStyle = PAL.textSec;
      ctx.font = `400 25px ${FONT}`;
      let dy = y + 56;
      for (const ln of descLines) {
        ctx.fillText(ln, M + 32, dy);
        dy += 36;
      }
      ctx.restore();
      y += descH;
    }

    // 6) Clean Showroom Footer (NO internal reference code, NO QR)
    y += 38;
    ctx.fillStyle = PAL.surfaceAlt;
    ctx.fillRect(0, y, W, footerH);
    ctx.fillStyle = PAL.border;
    ctx.fillRect(0, y, W, 2);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PAL.text;
    ctx.font = `700 22px ${FONT}`;
    ctx.fillText(studio.companyName, M, y + footerH * 0.38);

    ctx.fillStyle = PAL.textMuted;
    ctx.font = `500 17.5px ${FONT}`;
    ctx.fillText('Scheda informativa cliente', M, y + footerH * 0.69);

    const todayStr = new Date().toLocaleDateString('it-IT');
    ctx.textAlign = 'right';
    ctx.fillStyle = PAL.textMuted;
    ctx.font = `600 17.5px ${FONT}`;
    ctx.fillText(todayStr, W - M, y + footerH * 0.52);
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
          <div class="pv-wa-safe-note">Solo dati cliente (foto, marca, modello, dimensioni, prezzo e dettagli). Codici interni, materiale, peso, costi, stock e note officina sono sempre esclusi.</div>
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
      const safeName = `${st.part.brand || ''}_${st.part.name || 'Prodotto'}`.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'Prodotto';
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
    const title = st.part.name || 'Scheda Prodotto';
    const text = st.lastCaption;

    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title, text, files: [file] });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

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
