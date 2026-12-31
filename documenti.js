/*
 * PartVault Studio — etichette QR, preventivo e listino PDF.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const {
    $, state, ATT, closeModal, formatMoney, getCoverPhotoRef, getFilamentSpoolMetrics, getPartMaterial, getPhotoUrl, normalizeFilamentAvailability,
    openModal, showToast, unaVolta
  } = A;

  // ---------- Thermal (50x30 / 62x29 / 57x32mm) & A4 QR Label Printing Engine (v4.3) ----------
  const THERMAL_FORMATS = {
    '50x30': { w: 50, h: 30, name: 'Termica 50 × 30 mm', cls: 'thermal-50x30', prevCls: 'fmt-50x30', qrPx: 92 },
    '62x29': { w: 62, h: 29, name: 'Termica 62 × 29 mm (Brother QL)', cls: 'thermal-62x29', prevCls: 'fmt-62x29', qrPx: 92 },
    '57x32': { w: 57, h: 32, name: 'Termica 57 × 32 mm (Dymo)', cls: 'thermal-57x32', prevCls: 'fmt-57x32', qrPx: 96 },
    'a4':    { w: 210, h: 297, name: 'Foglio A4 (Griglia)', cls: '', prevCls: 'fmt-a4', qrPx: 88 }
  };

  function cleanupDynamicPrintPageStyle() {
    const old = document.getElementById('pv-dynamic-page-style');
    if (old) old.remove();
    const sheet = $('print-sheet');
    if (sheet) sheet.className = '';
  }

  function mapPartToLabelItem(p, company) {
    const metaBits = [
      p.model ? `${p.brand} — ${p.model}` : p.brand,
      [getPartMaterial(p), p.dimensions].filter(Boolean).join(' · '),
      p.stockLocation ? `Pos: ${p.stockLocation}` : ''
    ].filter(Boolean);
    return {
      qrValue: p.id,
      topLine: `${company} · ${p.revision || 'Rev. A'}`,
      codeLine: p.id,
      nameLine: p.name,
      metaLine: metaBits.join(' | ')
    };
  }

  function mapFilamentToLabelItem(f, company) {
    const gradeTag = f.reliabilityGrade ? ` · Target ${f.reliabilityGrade}` : '';
    const sp = getFilamentSpoolMetrics(f);
    const metaBits = [
      f.location ? `Pos: ${f.location}` : '',
      sp.tare !== null ? `Tara ${sp.tare}g` : '',
      f.pricePerKg !== '' && f.pricePerKg !== null && !isNaN(Number(f.pricePerKg)) ? `${formatMoney(f.pricePerKg)}/kg` : ''
    ].filter(Boolean);
    return {
      bobina: f.id,
      qrValue: f.code,
      topLine: `${company} · ${normalizeFilamentAvailability(f.availability).toUpperCase()}${gradeTag}`,
      codeLine: f.code,
      nameLine: [f.model, f.type, f.colorName].filter(Boolean).join(' · '),
      metaLine: metaBits.join(' | ')
    };
  }

  function updateLabelPrintModalPreview() {
    const req = state.pendingLabelPrint;
    if (!req || !req.items || req.items.length === 0) return;
    const fmtKey = req.format || '50x30';
    const spec = THERMAL_FORMATS[fmtKey] || THERMAL_FORMATS['50x30'];
    const sample = req.items[0];

    $('lp-format-grid').querySelectorAll('button[data-fmt]').forEach((b) => {
      b.classList.toggle('active', b.dataset.fmt === fmtKey);
    });

    const card = $('lp-preview-card');
    card.className = 'label-preview-card ' + spec.prevCls;
    const qrWrap = $('lp-preview-qr');
    qrWrap.innerHTML = '';
    qrWrap.appendChild(QRCodeGen.createSvgElement(sample.qrValue, spec.qrPx));

    $('lp-preview-top').textContent = sample.topLine;
    $('lp-preview-code').textContent = sample.codeLine;
    $('lp-preview-name').textContent = sample.nameLine;
    $('lp-preview-meta').textContent = sample.metaLine;

    $('lp-hint').textContent = fmtKey === 'a4'
      ? 'Formato A4 standard: griglia a 2 colonne con tratteggio di ritaglio.'
      : `Formato ${spec.name}: seleziona la stampante termica, imposta Carta ${spec.w}×${spec.h} mm, Margini: Nessuno, Scala: 100%.`;
  }

  async function savePendingLabelAsPng() {
    const req = state.pendingLabelPrint;
    if (!req || !req.items || req.items.length === 0) return;
    const fmtKey = req.format && req.format !== 'a4' ? req.format : '50x30';
    const spec = THERMAL_FORMATS[fmtKey] || THERMAL_FORMATS['50x30'];
    const files = [];
    for (const it of req.items.slice(0, 30)) {
      const f = await etichettaPng(it, spec, fmtKey);
      if (!f) { showToast('Impossibile generare l\'immagine PNG dell\'etichetta.', 'error'); return; }
      files.push(f);
    }
    A.etichetteFatte(req.items.map((x) => x.bobina).filter(Boolean));

    // Sul telefono si passano direttamente all'app della stampante di etichette (Niimbot, Brother, Phomemo)
    if (navigator.share && navigator.canShare && navigator.canShare({ files })) {
      try {
        await navigator.share({ title: files.length === 1 ? `Etichetta ${req.items[0].codeLine}` : `${files.length} etichette`, files });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    for (const f of files) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      if (files.length > 1) await new Promise((r) => setTimeout(r, 120));
    }
    showToast(files.length === 1 ? 'Etichetta PNG salvata.' : `${files.length} etichette PNG salvate.`, 'success');
  }

  async function etichettaPng(sample, spec, fmtKey) {

    const scale = 12; // ~300 DPI (50x30mm -> 600x360px)
    const W = Math.round(spec.w * scale);
    const H = Math.round(spec.h * scale);
    const pad = Math.round(2.4 * scale);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Draw crisp QR matrix on the left
    const mat = QRCodeGen.encodeMatrix(sample.qrValue);
    const qrBox = H - pad * 2;
    const quiet = 2;
    const full = mat.length + quiet * 2;
    const modPx = Math.max(1, Math.floor(qrBox / full));
    const qrReal = modPx * full;
    const qrX = pad;
    const qrY = Math.round((H - qrReal) / 2);

    ctx.fillStyle = '#000000';
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat.length; c++) {
        if (mat[r][c] === 2) {
          ctx.fillRect(qrX + (c + quiet) * modPx, qrY + (r + quiet) * modPx, modPx, modPx);
        }
      }
    }

    // Draw text column on the right
    const tx = qrX + qrReal + Math.round(2.6 * scale);
    const maxW = Math.max(80, W - tx - pad);
    const drawClipped = (text, x, y, maxWidth, font, color = '#000000') => {
      ctx.font = font;
      ctx.fillStyle = color;
      let str = String(text || '');
      while (str.length > 1 && ctx.measureText(str).width > maxWidth) {
        str = str.slice(0, -1);
      }
      if (str !== String(text || '') && str.length > 2) str = str.slice(0, -1) + '…';
      ctx.fillText(str, x, y);
    };

    const drawWrapped = (text, x, y, maxWidth, lineH, maxLines, font, color = '#111111') => {
      ctx.font = font;
      ctx.fillStyle = color;
      const words = String(text || '').split(/\s+/).filter(Boolean);
      const lines = [];
      let cur = '';
      for (const w of words) {
        const test = cur ? cur + ' ' + w : w;
        if (ctx.measureText(test).width <= maxWidth) {
          cur = test;
        } else {
          if (cur) lines.push(cur);
          cur = w;
          if (lines.length >= maxLines - 1) break;
        }
      }
      if (cur && lines.length < maxLines) lines.push(cur);
      lines.forEach((ln, idx) => drawClipped(ln, x, y + idx * lineH, maxWidth, font, color));
      return lines.length;
    };

    ctx.textBaseline = 'top';
    let curY = pad + 2;
    drawClipped(sample.topLine, tx, curY, maxW, '700 22px system-ui, -apple-system, sans-serif', '#444444');
    curY += 32;
    drawClipped(sample.codeLine, tx, curY, maxW, '800 38px ui-monospace, Menlo, Consolas, monospace', '#000000');
    curY += 48;
    const nameLines = drawWrapped(sample.nameLine, tx, curY, maxW, 30, 2, '700 26px system-ui, -apple-system, sans-serif', '#000000');
    curY += nameLines * 30 + 12;
    drawWrapped(sample.metaLine, tx, curY, maxW, 24, 3, '500 20px system-ui, -apple-system, sans-serif', '#333333');

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return null;
    const safeCode = String(sample.codeLine || 'etichetta').replace(/[^a-zA-Z0-9_-]/g, '_');
    return new File([blob], `PartVault_${safeCode}_${fmtKey}.png`, { type: 'image/png' });
  }

  function openLabelPrintModal(kind, items) {
    if (!items || items.length === 0) {
      showToast(kind === 'filament' ? 'Nessun filamento da stampare.' : 'Nessuna scheda selezionata per le etichette QR.', 'info');
      return;
    }
    const defFmt = THERMAL_FORMATS[state.settings.qrLabelFormat] ? state.settings.qrLabelFormat : '50x30';
    state.pendingLabelPrint = { kind, items, format: defFmt };
    $('lp-count-chip').textContent = items.length === 1 ? '1 etichetta' : `${items.length} etichette`;
    $('lp-save-default').checked = true;
    updateLabelPrintModalPreview();
    openModal('label-print-modal');
  }

  async function executePendingLabelPrint() {
    const req = state.pendingLabelPrint;
    if (!req || !req.items || req.items.length === 0) return;
    const fmtKey = req.format || '50x30';
    const spec = THERMAL_FORMATS[fmtKey] || THERMAL_FORMATS['50x30'];

    if ($('lp-save-default').checked && state.settings.qrLabelFormat !== fmtKey) {
      state.settings.qrLabelFormat = fmtKey;
      if ($('s-qr-label-format')) $('s-qr-label-format').value = fmtKey;
      await A.saveSettings();
    }

    cleanupDynamicPrintPageStyle();
    const sheet = $('print-sheet');
    sheet.innerHTML = '';
    const company = state.settings.companyName || 'PartVault Studio';
    const today = new Date().toLocaleDateString('it-IT');

    if (fmtKey === 'a4') {
      const header = document.createElement('div');
      header.className = 'print-header';
      const titleLbl = req.kind === 'filament' ? 'Etichette delle bobine' : 'Etichette dei pezzi';
      header.innerHTML = `<div class="print-company"></div><div class="print-meta">${titleLbl} · ${today}<br>${req.items.length} etichette</div>`;
      A.appendPrintBrandBlock(header, company);
      sheet.appendChild(header);

      const grid = document.createElement('div');
      grid.className = 'qr-labels-grid';
      for (const it of req.items) {
        const card = document.createElement('div');
        card.className = 'qr-label-card';
        const qrBox = document.createElement('div');
        qrBox.className = 'qr-label-svg';
        qrBox.appendChild(QRCodeGen.createSvgElement(it.qrValue, 90));
        const info = document.createElement('div');
        info.className = 'qr-label-info';
        const comp = document.createElement('div');
        comp.className = 'qr-label-company';
        comp.textContent = it.topLine;
        const code = document.createElement('div');
        code.className = 'qr-label-code';
        code.textContent = it.codeLine;
        const name = document.createElement('div');
        name.className = 'qr-label-name';
        name.textContent = it.nameLine;
        const meta = document.createElement('div');
        meta.className = 'qr-label-meta';
        meta.textContent = it.metaLine;
        info.append(comp, code, name, meta);
        card.append(qrBox, info);
        grid.appendChild(card);
      }
      sheet.appendChild(grid);
    } else {
      const dynStyle = document.createElement('style');
      dynStyle.id = 'pv-dynamic-page-style';
      dynStyle.textContent = `@media print { @page { size: ${spec.w}mm ${spec.h}mm; margin: 0; } }`;
      document.head.appendChild(dynStyle);
      sheet.className = `thermal-mode ${spec.cls}`;

      for (const it of req.items) {
        const page = document.createElement('div');
        page.className = 'thermal-label-page';
        const qrBox = document.createElement('div');
        qrBox.className = 'thermal-qr';
        qrBox.appendChild(QRCodeGen.createSvgElement(it.qrValue, 120));
        const info = document.createElement('div');
        info.className = 'thermal-info';
        const top = document.createElement('div');
        top.className = 'thermal-top';
        top.textContent = it.topLine;
        const code = document.createElement('div');
        code.className = 'thermal-code';
        code.textContent = it.codeLine;
        const name = document.createElement('div');
        name.className = 'thermal-name';
        name.textContent = it.nameLine;
        const meta = document.createElement('div');
        meta.className = 'thermal-meta';
        meta.textContent = it.metaLine;
        info.append(top, code, name, meta);
        page.append(qrBox, info);
        sheet.appendChild(page);
      }
    }

    closeModal('label-print-modal');
    A.etichetteFatte(req.items.map((x) => x.bobina).filter(Boolean));
    const onAfterPrint = () => {
      cleanupDynamicPrintPageStyle();
      window.removeEventListener('afterprint', onAfterPrint);
    };
    window.addEventListener('afterprint', onAfterPrint);
    setTimeout(() => window.print(), 130);
  }

  function printWarehouseQrLabels(partList) {
    if (!partList || partList.length === 0) {
      showToast('Nessuna scheda selezionata per le etichette QR.', 'info');
      return;
    }
    const company = state.settings.companyName || 'PartVault Studio';
    openLabelPrintModal('part', partList.map((p) => mapPartToLabelItem(p, company)));
  }

  // ---------- Client Quote Builder (Quantity + Discount % — STRICTLY NO IVA) ----------
  function updateQuoteDockUI() {
    const cnt = state.selectedQuoteIds.size;
    $('quote-dock').classList.toggle('hidden', cnt === 0);
    document.body.classList.toggle('selecting-quote', cnt > 0);
    $('quote-dock-label').textContent = cnt === 1 ? '1 selezionato' : `${cnt} selezionati`;
    if (cnt === 0) state.quoteDraftItems = [];
  }

  function toggleQuoteSelect(partId) {
    const selected = !state.selectedQuoteIds.has(partId);
    if (selected) state.selectedQuoteIds.add(partId);
    else state.selectedQuoteIds.delete(partId);
    updateQuoteDockUI();

    const cardEl = $('catalog-grid').querySelector(`article.part-card[data-part-id="${CSS.escape(partId)}"]`);
    if (cardEl) {
      cardEl.classList.toggle('selected-quote', selected);
      const chk = cardEl.querySelector('.quote-check');
      if (chk) chk.textContent = selected ? '✓' : '';
      const visible = A.getFilteredParts();
      const allSel = visible.length > 0 && visible.every((p) => state.selectedQuoteIds.has(p.id));
      $('btn-select-all-visible').textContent = allSel ? 'Deseleziona visibili' : 'Seleziona tutti';
    } else {
      A.renderCatalog();
    }
  }

  function svuotaCampiPreventivo() {
    $('q-client-name').value = '';
    $('q-discount').value = '0';
    $('q-delivery').value = '';
    $('q-notes').value = '';
  }

  function openQuoteBuilderModal() {
    const selectedParts = state.parts.filter((p) => state.selectedQuoteIds.has(p.id));
    if (selectedParts.length === 0) return;

    // Riaprendo lo stesso preventivo restano quantità e prezzi già scritti; uno nuovo parte vuoto,
    // senza cliente, sconto e note di quello prima.
    const prima = new Map(state.quoteDraftItems.map((it) => [it.partId, it]));
    if (!selectedParts.some((p) => prima.has(p.id))) svuotaCampiPreventivo();
    state.quoteDraftItems = selectedParts.map((p) => {
      const listino = p.price !== '' && p.price !== null && !isNaN(Number(p.price)) ? Number(p.price) : '';
      const it = prima.get(p.id);
      if (!it) return { partId: p.id, qty: 1, unitPrice: listino, listino };
      return { partId: p.id, qty: it.qty, unitPrice: it.unitPrice === it.listino ? listino : it.unitPrice, listino };
    });

    renderQuoteBuilderRows();
    openModal('quote-modal');
  }

  function computeQuoteTotals() {
    let subtotal = 0;
    let hasMissingPrice = false;
    for (const item of state.quoteDraftItems) {
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);
      if (item.unitPrice === '' || isNaN(Number(item.unitPrice))) {
        hasMissingPrice = true;
      } else {
        subtotal += qty * Number(item.unitPrice);
      }
    }
    const discPct = Math.max(0, Math.min(100, parseFloat($('q-discount').value) || 0));
    const discountAmount = subtotal * (discPct / 100);
    const finalTotal = Math.max(0, subtotal - discountAmount);
    return { subtotal, discPct, discountAmount, finalTotal, hasMissingPrice };
  }

  function updateQuoteBuilderSummaryUI() {
    const { subtotal, discPct, discountAmount, finalTotal, hasMissingPrice } = computeQuoteTotals();
    $('qm-count-chip').textContent = `${state.quoteDraftItems.length} articoli`;
    const partsTxt = [`Subtotale: ${formatMoney(subtotal)}`];
    if (discPct > 0) partsTxt.push(`Sconto ${discPct}%: -${formatMoney(discountAmount)}`);
    if (hasMissingPrice) partsTxt.push('(alcuni articoli su richiesta)');
    $('q-subtotal-breakdown').textContent = partsTxt.join(' · ');
    $('q-final-total').textContent = formatMoney(finalTotal);
  }

  function renderQuoteBuilderRows() {
    const tbody = $('quote-builder-tbody');
    tbody.innerHTML = '';

    state.quoteDraftItems.forEach((item, idx) => {
      const p = state.parts.find((x) => x.id === item.partId);
      if (!p) return;

      const tr = document.createElement('tr');

      const tdCode = document.createElement('td');
      const sp = document.createElement('span');
      sp.className = 'id-chip';
      sp.textContent = p.id;
      tdCode.appendChild(sp);

      const tdName = document.createElement('td');
      const nm = document.createElement('div');
      nm.style.fontWeight = '700';
      nm.textContent = p.name;
      const sub = document.createElement('div');
      sub.style.fontSize = '11px';
      sub.style.color = 'var(--text-muted)';
      sub.textContent = [p.model ? `${p.brand} · ${p.model}` : p.brand, getPartMaterial(p)].filter(Boolean).join(' · ');
      tdName.append(nm, sub);

      const tdQty = document.createElement('td');
      tdQty.style.textAlign = 'center';
      const inpQty = document.createElement('input');
      inpQty.type = 'number';
      inpQty.min = '1';
      inpQty.step = '1';
      inpQty.value = String(item.qty);
      inpQty.className = 'form-control quote-qty-input';
      inpQty.addEventListener('input', () => {
        item.qty = Math.max(1, parseInt(inpQty.value, 10) || 1);
        tdSub.textContent = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
          ? formatMoney(item.qty * Number(item.unitPrice))
          : 'Su richiesta';
        updateQuoteBuilderSummaryUI();
      });
      tdQty.appendChild(inpQty);

      const tdUnit = document.createElement('td');
      tdUnit.style.textAlign = 'right';
      const inpPrice = document.createElement('input');
      inpPrice.type = 'number';
      inpPrice.min = '0';
      inpPrice.step = '0.01';
      inpPrice.placeholder = 'Su rich.';
      inpPrice.value = item.unitPrice !== '' ? String(item.unitPrice) : '';
      inpPrice.className = 'form-control';
      inpPrice.style.width = '92px';
      inpPrice.style.textAlign = 'right';
      inpPrice.style.marginLeft = 'auto';
      inpPrice.addEventListener('input', () => {
        item.unitPrice = inpPrice.value !== '' ? parseFloat(inpPrice.value) : '';
        tdSub.textContent = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
          ? formatMoney(item.qty * Number(item.unitPrice))
          : 'Su richiesta';
        updateQuoteBuilderSummaryUI();
      });
      tdUnit.appendChild(inpPrice);

      const tdSub = document.createElement('td');
      tdSub.style.textAlign = 'right';
      tdSub.style.fontWeight = '800';
      tdSub.textContent = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
        ? formatMoney(item.qty * Number(item.unitPrice))
        : 'Su richiesta';

      const tdRem = document.createElement('td');
      const bRem = document.createElement('button');
      bRem.type = 'button';
      bRem.className = 'btn btn-xs btn-danger';
      bRem.textContent = '×';
      bRem.addEventListener('click', () => {
        state.quoteDraftItems.splice(idx, 1);
        state.selectedQuoteIds.delete(p.id);
        updateQuoteDockUI();
        A.renderCatalog();
        if (state.quoteDraftItems.length === 0) closeModal('quote-modal');
        else renderQuoteBuilderRows();
      });
      tdRem.appendChild(bRem);

      tr.append(tdCode, tdName, tdQty, tdUnit, tdSub, tdRem);
      tbody.appendChild(tr);
    });

    updateQuoteBuilderSummaryUI();
  }

  async function copyQuoteBuilderWhatsApp() {
    if (state.quoteDraftItems.length === 0) return;
    const company = state.settings.companyName || 'PartVault Studio';
    const clientName = $('q-client-name').value.trim();
    const delivery = $('q-delivery').value.trim();
    const notes = $('q-notes').value.trim();
    const { subtotal, discPct, discountAmount, finalTotal, hasMissingPrice } = computeQuoteTotals();

    const lines = [`*Preventivo Ricambi — ${company}*`];
    if (clientName) lines.push(`Cliente: ${clientName}`);
    lines.push('');

    state.quoteDraftItems.forEach((item, idx) => {
      const p = state.parts.find((x) => x.id === item.partId);
      if (!p) return;
      const bm = p.model ? `${p.brand} ${p.model}` : p.brand;
      const mat = getPartMaterial(p);
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);
      const lineSub = item.unitPrice !== '' && !isNaN(Number(item.unitPrice))
        ? `${qty} × ${formatMoney(item.unitPrice)} = *${formatMoney(qty * Number(item.unitPrice))}*`
        : `${qty} pz — Su richiesta`;
      lines.push(`${idx + 1}. *${p.name}* (${p.id})`);
      const meta = [bm, mat, p.dimensions].filter(Boolean).join(' · ');
      if (meta) lines.push(`   ${meta}`);
      lines.push(`   ${lineSub}`);
    });

    lines.push('');
    if (discPct > 0) {
      lines.push(`Subtotale: ${formatMoney(subtotal)}`);
      lines.push(`Sconto (${discPct}%): -${formatMoney(discountAmount)}`);
    }
    lines.push(`*Totale Preventivo: ${formatMoney(finalTotal)}*${hasMissingPrice ? ' (esclusi articoli su richiesta)' : ''}`);
    if (delivery) lines.push(`Tempi / Validità: ${delivery}`);
    if (notes) lines.push('', notes);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Preventivo WhatsApp copiato negli appunti!', 'success');
    } catch {
      showToast('Impossibile copiare negli appunti.', 'error');
    }
  }

  async function printQuoteBuilderPdf() {
    if (state.quoteDraftItems.length === 0) return;

    const sheet = $('print-sheet');
    sheet.innerHTML = '';
    const company = state.settings.companyName || 'PartVault Studio';
    const clientName = $('q-client-name').value.trim();
    const delivery = $('q-delivery').value.trim();
    const notes = $('q-notes').value.trim();
    const today = new Date().toLocaleDateString('it-IT');
    const { subtotal, discPct, discountAmount, finalTotal } = computeQuoteTotals();

    const header = document.createElement('div');
    header.className = 'print-header';
    header.innerHTML = `<div class="print-company"></div><div class="print-meta">Preventivo Cliente · ${today}${clientName ? '<br>Spett.le <strong></strong>' : ''}</div>`;
    A.appendPrintBrandBlock(header, company);
    if (clientName) header.querySelector('.print-meta strong').textContent = clientName;
    sheet.appendChild(header);

    const tbl = document.createElement('table');
    tbl.className = 'print-specs';
    tbl.innerHTML = '<thead><tr><th>Foto</th><th>Codice</th><th>Articolo &amp; Specifiche</th><th style="text-align:center;">Qty</th><th style="text-align:right;">Unitario</th><th style="text-align:right;">Totale</th></tr></thead><tbody></tbody>';
    const tbody = tbl.querySelector('tbody');

    for (const item of state.quoteDraftItems) {
      const p = state.parts.find((x) => x.id === item.partId);
      if (!p) continue;
      const qty = Math.max(1, parseInt(item.qty, 10) || 1);

      const tr = document.createElement('tr');
      const tdImg = document.createElement('td');
      const cover = getCoverPhotoRef(p);
      if (cover) {
        const url = await getPhotoUrl(cover.id);
        if (url) {
          const im = document.createElement('img');
          im.src = url;
          im.className = 'print-quote-thumb';
          tdImg.appendChild(im);
        }
      } else {
        tdImg.textContent = '—';
      }

      const tdId = document.createElement('td');
      tdId.style.fontFamily = 'monospace';
      tdId.style.fontWeight = '700';
      tdId.textContent = p.id;

      const tdName = document.createElement('td');
      const strong = document.createElement('div');
      strong.style.fontWeight = '700';
      strong.textContent = p.name;
      const sub = document.createElement('div');
      sub.style.fontSize = '11.5px';
      sub.style.color = '#475569';
      sub.textContent = [p.model ? `${p.brand} — ${p.model}` : p.brand, getPartMaterial(p), p.dimensions].filter(Boolean).join(' · ');
      tdName.append(strong, sub);

      const tdQty = document.createElement('td');
      tdQty.style.textAlign = 'center';
      tdQty.style.fontWeight = '700';
      tdQty.textContent = String(qty);

      const hasPr = item.unitPrice !== '' && !isNaN(Number(item.unitPrice));
      const tdUnit = document.createElement('td');
      tdUnit.style.textAlign = 'right';
      tdUnit.textContent = hasPr ? formatMoney(item.unitPrice) : 'Su richiesta';

      const tdSub = document.createElement('td');
      tdSub.style.textAlign = 'right';
      tdSub.style.fontWeight = '800';
      tdSub.textContent = hasPr ? formatMoney(qty * Number(item.unitPrice)) : 'Su richiesta';

      tr.append(tdImg, tdId, tdName, tdQty, tdUnit, tdSub);
      tbody.appendChild(tr);
    }
    sheet.appendChild(tbl);

    const totBox = document.createElement('div');
    totBox.className = 'print-price-card';
    let subLine = discPct > 0 ? `Subtotale ${formatMoney(subtotal)} · Sconto ${discPct}% (-${formatMoney(discountAmount)})` : 'Totale Complessivo Preventivo';
    totBox.innerHTML = `<div class="lbl">${subLine}</div><div class="val">${formatMoney(finalTotal)}</div>`;
    sheet.appendChild(totBox);

    if (delivery || notes) {
      const desc = document.createElement('div');
      desc.className = 'print-desc';
      desc.textContent = [delivery ? `Consegna / Validità: ${delivery}` : '', notes].filter(Boolean).join('\n\n');
      sheet.appendChild(desc);
    }

    const foot = document.createElement('div');
    foot.className = 'print-footer';
    foot.innerHTML = `<span></span><span>Preventivo cliente — ${today}</span>`;
    foot.firstChild.textContent = company;
    sheet.appendChild(foot);

    setTimeout(() => window.print(), 140);
  }

  // ---------- MULTI-PAGE COMMERCIAL CATALOG PDF GENERATOR ----------
  function refreshCatalogPdfModelFilter() {
    const brand = $('cpdf-brand').value;
    const mSel = $('cpdf-model');
    const prev = mSel.value;
    mSel.innerHTML = '<option value="">Tutti i modelli</option>';
    const models = brand
      ? A.getModelComboItems(brand).map((x) => x.label)
      : ATT.modelli(state.parts, '');
    for (const m of models) {
      const o = document.createElement('option');
      o.value = m; o.textContent = m;
      mSel.appendChild(o);
    }
    mSel.value = models.includes(prev) ? prev : '';
  }

  function getCatalogPdfParts() {
    const brand = $('cpdf-brand').value;
    const model = $('cpdf-model').value;
    const st = $('cpdf-status').value;

    return state.parts.filter((p) => {
      if (state.clientMode && state.settings.hideWipInClientMode !== false && p.status === 'Da sistemare') return false;
      if (st === 'Definitivo' && p.status !== 'Definitivo') return false;
      if (st === 'def-ada' && p.status !== 'Definitivo' && p.status !== 'Adattabile') return false;
      if (!ATT.vaBene(p, brand, model)) return false;
      return true;
    }).sort((a, b) => (a.brand || '').localeCompare(b.brand || '', 'it') || (a.model || '').localeCompare(b.model || '', 'it') || (a.id || '').localeCompare(b.id || '', 'it'));
  }

  function updateCatalogPdfPreviewCount() {
    const list = getCatalogPdfParts();
    $('cpdf-match-count').textContent = `${list.length} ${list.length === 1 ? 'articolo' : 'articoli'}`;
    $('btn-generate-catalog-pdf').disabled = list.length === 0;
  }

  function openCatalogPdfModal() {
    const bSel = $('cpdf-brand');
    const brands = A.getBrandComboItems().sort((a, b) => a.label.localeCompare(b.label, 'it'));
    bSel.innerHTML = '<option value="">Tutte le marche</option>';
    for (const b of brands) {
      const o = document.createElement('option');
      o.value = b.label; o.textContent = b.label;
      bSel.appendChild(o);
    }
    bSel.value = state.brandFilter && brands.some((b) => b.label === state.brandFilter) ? state.brandFilter : '';
    refreshCatalogPdfModelFilter();
    if (state.modelFilter) $('cpdf-model').value = state.modelFilter;

    $('cpdf-status').value = state.statusFilter === 'Definitivo' ? 'Definitivo'
      : state.statusFilter === 'Adattabile' ? 'def-ada'
      : 'Definitivo';

    const autoParts = ['Listino Ricambi'];
    if ($('cpdf-brand').value) autoParts.push($('cpdf-brand').value);
    if ($('cpdf-model').value) autoParts.push($('cpdf-model').value);
    $('cpdf-title').value = autoParts.join(' — ');

    updateCatalogPdfPreviewCount();
    openModal('catalog-pdf-modal');
  }

  async function generateCatalogPdf() {
    const list = getCatalogPdfParts();
    if (list.length === 0) {
      showToast('Nessun progetto corrisponde ai filtri del listino.', 'info');
      return;
    }

    const sheet = $('print-sheet');
    sheet.innerHTML = '';

    const company = state.settings.companyName || 'PartVault Studio';
    const title = $('cpdf-title').value.trim() || `Listino Ricambi ${company}`;
    const recipient = $('cpdf-recipient').value.trim();
    const layout = $('cpdf-layout').value;
    const showFull = $('cpdf-show-specs').value === 'full';
    const footerNote = $('cpdf-footer-note').value.trim();
    const today = new Date().toLocaleDateString('it-IT');

    const cover = document.createElement('div');
    cover.className = 'catpdf-cover-band';
    const leftC = document.createElement('div');
    const h1 = document.createElement('h1');
    h1.textContent = title;
    const sub = document.createElement('p');
    sub.textContent = [company, recipient ? `Riservato a: ${recipient}` : ''].filter(Boolean).join(' · ');
    leftC.append(h1, sub);

    const rightC = document.createElement('div');
    rightC.className = 'catpdf-cover-right';
    rightC.innerHTML = `${today}<br>${list.length} articoli`;
    cover.append(leftC, rightC);
    sheet.appendChild(cover);

    if (layout === 'table') {
      const tbl = document.createElement('table');
      tbl.className = 'print-specs';
      tbl.innerHTML = '<thead><tr><th>Foto</th><th>Codice</th><th>Articolo &amp; Compatibilità</th><th>Specifiche</th><th style="text-align:right;">Prezzo</th></tr></thead><tbody></tbody>';
      const tbody = tbl.querySelector('tbody');

      for (const p of list) {
        const tr = document.createElement('tr');

        const tdImg = document.createElement('td');
        const cov = getCoverPhotoRef(p);
        if (cov) {
          const url = await getPhotoUrl(cov.id);
          if (url) {
            const im = document.createElement('img');
            im.src = url;
            im.className = 'print-quote-thumb';
            tdImg.appendChild(im);
          } else tdImg.textContent = '—';
        } else tdImg.textContent = '—';

        const tdCode = document.createElement('td');
        tdCode.style.fontFamily = 'monospace';
        tdCode.style.fontWeight = '800';
        tdCode.textContent = p.id;

        const tdName = document.createElement('td');
        const nDiv = document.createElement('div');
        nDiv.style.fontWeight = '700';
        nDiv.textContent = p.name;
        const bDiv = document.createElement('div');
        bDiv.style.fontSize = '11px';
        bDiv.style.color = '#64748b';
        bDiv.textContent = ATT.testo(ATT.tutti(p), 4);
        tdName.append(nDiv, bDiv);
        if (showFull && p.clientNotes) {
          const dDiv = document.createElement('div');
          dDiv.style.fontSize = '10.5px';
          dDiv.style.color = '#475569';
          dDiv.textContent = p.clientNotes;
          tdName.appendChild(dDiv);
        }

        const tdSpec = document.createElement('td');
        tdSpec.textContent = showFull
          ? ([getPartMaterial(p), p.dimensions, p.weight !== '' && p.weight !== null ? `${p.weight} g` : ''].filter(Boolean).join(' · ') || '—')
          : (getPartMaterial(p) || '—');

        const tdPr = document.createElement('td');
        tdPr.style.textAlign = 'right';
        tdPr.style.fontWeight = '800';
        tdPr.textContent = p.price !== '' && p.price !== null ? formatMoney(p.price) : 'Su richiesta';

        tr.append(tdImg, tdCode, tdName, tdSpec, tdPr);
        tbody.appendChild(tr);
      }
      sheet.appendChild(tbl);
    } else {
      const grid = document.createElement('div');
      grid.className = 'catpdf-grid';

      for (const p of list) {
        const card = document.createElement('div');
        card.className = 'catpdf-card';

        const imgWrap = document.createElement('div');
        imgWrap.className = 'catpdf-card-img-wrap';
        const cov = getCoverPhotoRef(p);
        let url = null;
        if (cov) url = await getPhotoUrl(cov.id);
        if (url) {
          const im = document.createElement('img');
          im.src = url;
          imgWrap.appendChild(im);
        } else {
          const ph = document.createElement('span');
          ph.className = 'catpdf-card-nophoto';
          ph.textContent = p.id;
          imgWrap.appendChild(ph);
        }

        const body = document.createElement('div');
        body.className = 'catpdf-card-body';

        const top = document.createElement('div');
        top.className = 'catpdf-card-top';
        const cd = document.createElement('span');
        cd.className = 'catpdf-code';
        cd.textContent = p.id;
        const br = document.createElement('span');
        br.className = 'catpdf-brand';
        br.textContent = ATT.testo(ATT.tutti(p), 2);
        top.append(cd, br);

        const nm = document.createElement('div');
        nm.className = 'catpdf-name';
        nm.textContent = p.name;

        body.append(top, nm);

        if (showFull) {
          const specTxt = [getPartMaterial(p), p.dimensions, p.weight !== '' && p.weight !== null ? `${p.weight} g` : ''].filter(Boolean).join(' · ');
          if (specTxt) {
            const sp = document.createElement('div');
            sp.className = 'catpdf-specs';
            sp.textContent = specTxt;
            body.appendChild(sp);
          }
          if (p.clientNotes) {
            const ds = document.createElement('div');
            ds.className = 'catpdf-desc';
            ds.textContent = p.clientNotes;
            body.appendChild(ds);
          }
        }

        const prRow = document.createElement('div');
        prRow.className = 'catpdf-price-row';
        const pl = document.createElement('span');
        pl.className = 'catpdf-price-lbl';
        pl.textContent = 'Prezzo';
        const pv = document.createElement('span');
        pv.className = 'catpdf-price-val';
        pv.textContent = p.price !== '' && p.price !== null ? formatMoney(p.price) : 'Su richiesta';
        prRow.append(pl, pv);
        body.appendChild(prRow);

        card.append(imgWrap, body);
        grid.appendChild(card);
      }
      sheet.appendChild(grid);
    }

    const foot = document.createElement('div');
    foot.className = 'print-footer';
    foot.style.marginTop = '16px';
    const fL = document.createElement('span');
    fL.textContent = footerNote || company;
    const fR = document.createElement('span');
    fR.textContent = `${title} · ${today}`;
    foot.append(fL, fR);
    sheet.appendChild(foot);

    closeModal('catalog-pdf-modal');
    setTimeout(() => window.print(), 180);
  }

  function eventiDocumenti() {
    // Floating Multi-Select Dock (Quote Builder + Batch QR Labels)
    $('btn-open-quote-builder').addEventListener('click', openQuoteBuilderModal);
    $('btn-print-qr-batch').addEventListener('click', () => {
      const selected = state.parts.filter((p) => state.selectedQuoteIds.has(p.id));
      printWarehouseQrLabels(selected);
    });
    $('btn-quote-clear').addEventListener('click', () => {
      state.selectedQuoteIds.clear();
      updateQuoteDockUI();
      A.renderCatalog();
    });

    // Quote Builder Modal controls
    $('q-discount').addEventListener('input', updateQuoteBuilderSummaryUI);
    $('btn-qm-to-queue').addEventListener('click', unaVolta(A.sendQuoteDraftToPrintQueue, 'quote-modal'));
    $('btn-qm-whatsapp').addEventListener('click', copyQuoteBuilderWhatsApp);
    $('btn-qm-pdf').addEventListener('click', printQuoteBuilderPdf);

    // Multi-Page Commercial Catalog PDF Generator Controls
    $('btn-open-catalog-pdf').addEventListener('click', openCatalogPdfModal);
    $('cpdf-brand').addEventListener('change', () => { refreshCatalogPdfModelFilter(); updateCatalogPdfPreviewCount(); });
    $('cpdf-model').addEventListener('change', updateCatalogPdfPreviewCount);
    $('cpdf-status').addEventListener('change', updateCatalogPdfPreviewCount);
    $('btn-generate-catalog-pdf').addEventListener('click', generateCatalogPdf);
    $('catalog-pdf-modal').addEventListener('click', (e) => { if (e.target === $('catalog-pdf-modal')) closeModal('catalog-pdf-modal'); });
    $('btn-qm-reset').addEventListener('click', () => {
      svuotaCampiPreventivo();
      updateQuoteBuilderSummaryUI();
    });

    // Thermal & A4 Label Print Modal Controls
    $('lp-format-grid').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-fmt]');
      if (!b || !state.pendingLabelPrint) return;
      state.pendingLabelPrint.format = b.dataset.fmt;
      updateLabelPrintModalPreview();
    });
    $('btn-lp-print-now').addEventListener('click', executePendingLabelPrint);
    $('btn-lp-save-png').addEventListener('click', savePendingLabelAsPng);
    $('label-print-modal').addEventListener('click', (e) => {
      if (e.target === $('label-print-modal')) closeModal('label-print-modal');
    });
  }

  // Per gli altri file
  Object.assign(A, {
    computeQuoteTotals, eventiDocumenti, mapFilamentToLabelItem, openCatalogPdfModal, openLabelPrintModal, printWarehouseQrLabels,
    toggleQuoteSelect, updateQuoteDockUI
  });
})();
