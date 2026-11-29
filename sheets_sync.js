// PartVault v4.3.6 — Google Sheets API v4 Live Gestionale Engine
// Sincronizza automaticamente un Foglio Google vivo ("PartVault_Gestionale") nella cartella Drive condivisa:
//   1. Dashboard KPI      -> Formule native (Valore stock, Margini, Filamenti residui kg, Ordini, Stampanti)
//   2. Catalogo & Margini -> Articoli, Costo Reale, Prezzo, Margine, Giacenza, Link progetto Drive
//   3. Filamenti & Bobine -> Codice MOD-TIP-COL, Stato, Grammi residui, %, Ubicazione, Link acquisto
//   4. Ordini & Coda      -> Storico produzione, cliente, stampante, stato, totale
//   5. Stampanti          -> Potenza, usura, ore totali, ore da manutenzione, stato manutenzione
// Include inoltre "Importa Prezzi & Stock da Sheets" per recepire modifiche fatte da smartphone.

const SheetsSync = (() => {
  const DEFAULT_TITLE = 'PartVault_Gestionale';
  const TAB_DASH = 'Dashboard KPI';
  const TAB_CAT = 'Catalogo & Margini';
  const TAB_FIL = 'Filamenti & Bobine';
  const TAB_QUEUE = 'Ordini & Coda';
  const TAB_PRN = 'Stampanti';
  const REQUIRED_TABS = [TAB_DASH, TAB_CAT, TAB_FIL, TAB_QUEUE, TAB_PRN];

  function parseSheetsError(status, rawText) {
    let msg = rawText || `Errore Google Sheets API (${status})`;
    try {
      const obj = JSON.parse(rawText);
      if (obj && obj.error && obj.error.message) msg = obj.error.message;
    } catch { /* keep raw */ }

    if (status === 403 && /has not been used in project|is disabled/i.test(msg)) {
      return new Error('Google Sheets API non ancora abilitata sul progetto Google Cloud. Abilitala in Libreria API e riprova tra 10 secondi.');
    }
    if (status === 403 && /insufficient|scope|permission/i.test(msg)) {
      return new Error('Permesso Google Sheets mancante sul token precedente: clicca "Disconnetti" e poi di nuovo "Accedi con Google".');
    }
    if (status === 401) {
      return new Error('Sessione Google scaduta. Clicca "Accedi con Google" per rinnovare il token.');
    }
    return new Error(msg);
  }

  async function sheetsApiJson(path, method = 'GET', bodyObj = null) {
    const url = `https://sheets.googleapis.com/v4/spreadsheets${path}`;
    const opts = { method };
    if (bodyObj !== null) {
      opts.headers = { 'Content-Type': 'application/json' };
      opts.body = JSON.stringify(bodyObj);
    }

    if (!DriveSync.isOAuthConnected()) await DriveSync.loadCachedToken();
    if (!DriveSync.isOAuthConnected()) {
      throw new Error('Sessione Google scaduta. Clicca "Accedi con Google" nelle Impostazioni.');
    }
    const savedTok = await Platform.getStorage('driveToken', null);
    const accessToken = savedTok && savedTok.accessToken;
    if (!accessToken) throw new Error('Token OAuth non trovato. Clicca "Accedi con Google".');

    const headers = Object.assign({}, opts.headers || {}, {
      Authorization: 'Bearer ' + accessToken
    });
    let res;
    if (typeof AbortController !== 'undefined') {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 35000);
      try {
        res = await fetch(url, Object.assign({}, opts, { headers, signal: ctrl.signal }));
      } catch (err) {
        if (err && err.name === 'AbortError') {
          throw new Error('Timeout di rete Google Sheets (35s). Riprova.');
        }
        throw err;
      } finally {
        clearTimeout(tm);
      }
    } else {
      res = await fetch(url, Object.assign({}, opts, { headers }));
    }
    if (res.status === 401) {
      await DriveSync.disconnectOAuth();
      throw parseSheetsError(401, '');
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw parseSheetsError(res.status, txt);
    }
    return res.json();
  }

  async function findOrCreateSpreadsheetInFolder(folderId, existingId = '', title = DEFAULT_TITLE) {
    let spreadsheetId = '';
    let spreadsheetUrl = '';
    let isBrandNew = false;

    // 1) Verify existing saved ID if available
    if (existingId) {
      try {
        const res = await DriveSync.apiFetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existingId)}?fields=id,name,trashed,webViewLink&supportsAllDrives=true`
        );
        const meta = await res.json();
        if (meta && meta.id && !meta.trashed) {
          spreadsheetId = meta.id;
          spreadsheetUrl = meta.webViewLink || `https://docs.google.com/spreadsheets/d/${meta.id}/edit`;
        }
      } catch {
        spreadsheetId = '';
      }
    }

    // 2) Search inside root folder for an existing PartVault_Gestionale spreadsheet
    if (!spreadsheetId && folderId) {
      const found = await DriveSync.findFileInFolder(folderId, title, 'application/vnd.google-apps.spreadsheet');
      if (found && found.id) {
        spreadsheetId = found.id;
        spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${found.id}/edit`;
      }
    }

    // 3) Create inside the user's shared Drive root folder via Drive v3 API
    if (!spreadsheetId) {
      const payload = {
        name: title,
        mimeType: 'application/vnd.google-apps.spreadsheet'
      };
      if (folderId) payload.parents = [folderId];
      const createRes = await DriveSync.apiFetch(
        'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,webViewLink',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );
      const created = await createRes.json();
      spreadsheetId = created.id;
      spreadsheetUrl = created.webViewLink || `https://docs.google.com/spreadsheets/d/${created.id}/edit`;
      isBrandNew = true;
    }

    return { spreadsheetId, spreadsheetUrl, isBrandNew };
  }

  async function ensureTabsAndFormatting(spreadsheetId, forceFormat = false) {
    const meta = await sheetsApiJson(`/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,sheets.properties`);
    const existingSheets = Array.isArray(meta.sheets) ? meta.sheets : [];
    const byTitle = new Map();
    for (const sh of existingSheets) {
      if (sh && sh.properties) byTitle.set(sh.properties.title, sh.properties);
    }

    const requests = [];
    let createdOrRenamed = false;

    if (existingSheets.length === 1 && !byTitle.has(TAB_DASH)) {
      const firstProps = existingSheets[0].properties;
      requests.push({
        updateSheetProperties: {
          properties: { sheetId: firstProps.sheetId, title: TAB_DASH, index: 0 },
          fields: 'title,index'
        }
      });
      byTitle.set(TAB_DASH, { sheetId: firstProps.sheetId, title: TAB_DASH });
      createdOrRenamed = true;
    }

    for (let i = 0; i < REQUIRED_TABS.length; i++) {
      const t = REQUIRED_TABS[i];
      if (!byTitle.has(t)) {
        requests.push({
          addSheet: {
            properties: {
              title: t,
              index: i,
              gridProperties: { frozenRowCount: t === TAB_DASH ? 0 : 1 }
            }
          }
        });
        createdOrRenamed = true;
      }
    }

    if (requests.length > 0) {
      await sheetsApiJson(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`, 'POST', { requests });
    }

    const freshMeta = (requests.length > 0 || forceFormat)
      ? await sheetsApiJson(`/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,sheets.properties`)
      : meta;

    const idMap = {};
    for (const sh of (freshMeta.sheets || [])) {
      if (sh && sh.properties) idMap[sh.properties.title] = sh.properties.sheetId;
    }

    const needDashboardSeed = createdOrRenamed || forceFormat;
    if (needDashboardSeed) {
      await applyExecutiveFormatting(spreadsheetId, idMap);
    }

    return {
      spreadsheetId,
      spreadsheetUrl: freshMeta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
      idMap,
      needDashboardSeed
    };
  }

  function rgb(hex) {
    const h = hex.replace('#', '');
    return {
      red: parseInt(h.slice(0, 2), 16) / 255,
      green: parseInt(h.slice(2, 4), 16) / 255,
      blue: parseInt(h.slice(4, 6), 16) / 255
    };
  }

  async function applyExecutiveFormatting(spreadsheetId, idMap) {
    const reqs = [];
    // Clear existing conditional formatting rules on managed tabs to prevent duplicate rules on re-format
    try {
      const cfMeta = await sheetsApiJson(`/${encodeURIComponent(spreadsheetId)}?fields=sheets(properties.sheetId,conditionalFormats)`);
      const managedIds = new Set(Object.values(idMap));
      for (const sh of (cfMeta.sheets || [])) {
        const sid = sh && sh.properties && sh.properties.sheetId;
        const count = Array.isArray(sh && sh.conditionalFormats) ? sh.conditionalFormats.length : 0;
        if (managedIds.has(sid) && count > 0) {
          for (let i = count - 1; i >= 0; i--) {
            reqs.push({ deleteConditionalFormatRule: { sheetId: sid, index: i } });
          }
        }
      }
    } catch { /* ignore rule cleanup errors */ }
    const headerBg = rgb('#181c24');
    const softBlueBg = rgb('#eef2ff');
    const white = rgb('#ffffff');
    const darkText = rgb('#14161a');

    const styleHeaderRow = (sheetId, colCount) => {
      reqs.push({
        updateSheetProperties: {
          properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
          fields: 'gridProperties.frozenRowCount'
        }
      });
      reqs.push({
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: colCount },
          cell: {
            userEnteredFormat: {
              backgroundColor: headerBg,
              textFormat: { foregroundColor: white, bold: true, fontSize: 10 },
              verticalAlignment: 'MIDDLE'
            }
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)'
        }
      });
      reqs.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 },
          properties: { pixelSize: 32 },
          fields: 'pixelSize'
        }
      });
    };

    const setColWidths = (sheetId, widths) => {
      widths.forEach((px, idx) => {
        reqs.push({
          updateDimensionProperties: {
            range: { sheetId, dimension: 'COLUMNS', startIndex: idx, endIndex: idx + 1 },
            properties: { pixelSize: px },
            fields: 'pixelSize'
          }
        });
      });
    };

    const setColNumberFmt = (sheetId, colIdx, type, pattern) => {
      reqs.push({
        repeatCell: {
          range: { sheetId, startRowIndex: 1, startColumnIndex: colIdx, endColumnIndex: colIdx + 1 },
          cell: { userEnteredFormat: { numberFormat: { type, pattern } } },
          fields: 'userEnteredFormat.numberFormat'
        }
      });
    };

    const addTextEqRule = (sheetId, colIdx, textValue, bgHex, fgHex) => {
      reqs.push({
        addConditionalFormatRule: {
          rule: {
            ranges: [{ sheetId, startRowIndex: 1, startColumnIndex: colIdx, endColumnIndex: colIdx + 1 }],
            booleanRule: {
              condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: textValue }] },
              format: { backgroundColor: rgb(bgHex), textFormat: { foregroundColor: rgb(fgHex), bold: true } }
            }
          },
          index: 0
        }
      });
    };

    if (idMap[TAB_DASH] !== undefined) {
      const sid = idMap[TAB_DASH];
      setColWidths(sid, [310, 175, 290, 175]);
      reqs.push({
        repeatCell: {
          range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 4 },
          cell: {
            userEnteredFormat: {
              backgroundColor: headerBg,
              textFormat: { foregroundColor: white, bold: true, fontSize: 13 },
              verticalAlignment: 'MIDDLE'
            }
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)'
        }
      });
      reqs.push({
        updateDimensionProperties: {
          range: { sheetId: sid, dimension: 'ROWS', startIndex: 0, endIndex: 1 },
          properties: { pixelSize: 38 },
          fields: 'pixelSize'
        }
      });
      for (const rIdx of [3, 14]) {
        reqs.push({
          repeatCell: {
            range: { sheetId: sid, startRowIndex: rIdx, endRowIndex: rIdx + 1, startColumnIndex: 0, endColumnIndex: 4 },
            cell: {
              userEnteredFormat: {
                backgroundColor: softBlueBg,
                textFormat: { foregroundColor: darkText, bold: true, fontSize: 10 },
                verticalAlignment: 'MIDDLE'
              }
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)'
          }
        });
      }
      for (const cIdx of [1, 3]) {
        reqs.push({
          repeatCell: {
            range: { sheetId: sid, startRowIndex: 4, endRowIndex: 22, startColumnIndex: cIdx, endColumnIndex: cIdx + 1 },
            cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 11 } } },
            fields: 'userEnteredFormat.textFormat'
          }
        });
      }
      const fmtCell = (r, c, type, pattern) => {
        reqs.push({
          repeatCell: {
            range: { sheetId: sid, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: c, endColumnIndex: c + 1 },
            cell: { userEnteredFormat: { numberFormat: { type, pattern } } },
            fields: 'userEnteredFormat.numberFormat'
          }
        });
      };
      fmtCell(8, 1, 'CURRENCY', '€ #,##0.00');
      fmtCell(9, 1, 'CURRENCY', '€ #,##0.00');
      fmtCell(11, 1, 'CURRENCY', '€ #,##0.00');
      fmtCell(12, 1, 'PERCENT', '0.0%');
      fmtCell(5, 3, 'NUMBER', '0.00" kg"');
      fmtCell(17, 1, 'CURRENCY', '€ #,##0.00');
      fmtCell(18, 1, 'CURRENCY', '€ #,##0.00');
      fmtCell(16, 3, 'NUMBER', '0.0" h"');
    }

    if (idMap[TAB_CAT] !== undefined) {
      const sid = idMap[TAB_CAT];
      styleHeaderRow(sid, 18);
      setColWidths(sid, [130, 72, 230, 120, 120, 108, 105, 130, 78, 95, 105, 105, 105, 88, 82, 82, 108, 220]);
      setColNumberFmt(sid, 8, 'NUMBER', '0.0');
      setColNumberFmt(sid, 10, 'CURRENCY', '€ #,##0.00');
      setColNumberFmt(sid, 11, 'CURRENCY', '€ #,##0.00');
      setColNumberFmt(sid, 12, 'CURRENCY', '€ #,##0.00');
      setColNumberFmt(sid, 13, 'PERCENT', '0.0%');
      setColNumberFmt(sid, 14, 'NUMBER', '#,##0');
      setColNumberFmt(sid, 15, 'NUMBER', '#,##0');
      addTextEqRule(sid, 16, 'Sotto scorta', '#fee2e2', '#b91c1c');
      addTextEqRule(sid, 5, 'Definitivo', '#dcfce7', '#15803d');
      addTextEqRule(sid, 5, 'Da sistemare', '#fef3c7', '#b45309');
    }

    if (idMap[TAB_FIL] !== undefined) {
      const sid = idMap[TAB_FIL];
      styleHeaderRow(sid, 14);
      setColWidths(sid, [135, 145, 110, 125, 122, 90, 90, 82, 82, 130, 95, 145, 85, 105]);
      setColNumberFmt(sid, 12, 'NUMBER', '0');
      setColNumberFmt(sid, 5, 'NUMBER', '0.0');
      setColNumberFmt(sid, 6, 'NUMBER', '0');
      setColNumberFmt(sid, 7, 'PERCENT', '0%');
      setColNumberFmt(sid, 8, 'NUMBER', '0');
      setColNumberFmt(sid, 10, 'CURRENCY', '€ #,##0.00');
      addTextEqRule(sid, 4, 'Esaurito', '#fee2e2', '#b91c1c');
      addTextEqRule(sid, 4, 'In esaurimento', '#fef3c7', '#b45309');
      addTextEqRule(sid, 4, 'Disponibile', '#dcfce7', '#15803d');
      addTextEqRule(sid, 13, 'A', '#dcfce7', '#15803d');
      addTextEqRule(sid, 13, 'B', '#dbeafe', '#1d4ed8');
      addTextEqRule(sid, 13, 'C', '#fef3c7', '#b45309');
      addTextEqRule(sid, 13, 'D', '#ffedd5', '#c2410c');
      addTextEqRule(sid, 13, 'E', '#fee2e2', '#b91c1c');
      addTextEqRule(sid, 13, 'F', '#fee2e2', '#991b1b');
    }

    if (idMap[TAB_QUEUE] !== undefined) {
      const sid = idMap[TAB_QUEUE];
      styleHeaderRow(sid, 11);
      setColWidths(sid, [105, 155, 125, 200, 68, 125, 135, 110, 95, 105, 220]);
      setColNumberFmt(sid, 4, 'NUMBER', '#,##0');
      setColNumberFmt(sid, 9, 'CURRENCY', '€ #,##0.00');
      addTextEqRule(sid, 7, 'In stampa', '#dbeafe', '#1d4ed8');
      addTextEqRule(sid, 7, 'Pronto', '#dcfce7', '#15803d');
      addTextEqRule(sid, 7, 'In coda', '#fef3c7', '#b45309');
    }

    if (idMap[TAB_PRN] !== undefined) {
      const sid = idMap[TAB_PRN];
      styleHeaderRow(sid, 9);
      setColWidths(sid, [180, 95, 115, 95, 130, 105, 165, 90, 145]);
      setColNumberFmt(sid, 1, 'NUMBER', '#,##0');
      setColNumberFmt(sid, 2, 'CURRENCY', '€ #,##0.00');
      setColNumberFmt(sid, 3, 'NUMBER', '0.0');
      setColNumberFmt(sid, 4, 'NUMBER', '0.0');
      setColNumberFmt(sid, 5, 'NUMBER', '#,##0');
      addTextEqRule(sid, 6, 'Manutenzione richiesta', '#fee2e2', '#b91c1c');
      addTextEqRule(sid, 6, 'In scadenza', '#fef3c7', '#b45309');
      addTextEqRule(sid, 6, 'OK', '#dcfce7', '#15803d');
    }

    if (reqs.length > 0) {
      await sheetsApiJson(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`, 'POST', { requests: reqs });
    }
  }

  function safeFormulaUrl(url) {
    const s = String(url || '').trim();
    if (!/^https?:\/\//i.test(s)) return '';
    return s.replace(/"/g, '%22');
  }

  function safeFormulaText(txt) {
    return String(txt || '').replace(/"/g, "'");
  }

  function formatDuration(mins) {
    const m = Math.round(Number(mins) || 0);
    if (m <= 0) return '';
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h > 0 && rem > 0) return `${h}h ${rem}m`;
    if (h > 0) return `${h}h`;
    return `${rem}m`;
  }

  function computeRealCost(part) {
    if (!part) return null;
    if (part.totalRealCost !== '' && part.totalRealCost !== null && part.totalRealCost !== undefined && !isNaN(Number(part.totalRealCost))) {
      return Number(part.totalRealCost);
    }
    const vals = [part.cost, part.powerCost, part.wearCost, part.hardwareCost, part.laborCost]
      .filter((v) => v !== '' && v !== null && v !== undefined && !isNaN(Number(v)))
      .map(Number);
    if (vals.length === 0) return null;
    return Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100;
  }

  function buildDashboardSeedRows(companyName, timestampStr) {
    return [
      [`${companyName || 'PartVault Studio'} — Cruscotto Gestionale Officina 3D`, '', '', ''],
      ['Ultimo aggiornamento PartVault:', timestampStr, 'Modalità:', 'Live Sync (PartVault -> Sheets)'],
      ['', '', '', ''],
      ['CATALOGO & MAGAZZINO', 'VALORE', 'FILAMENTI & BOBINE', 'VALORE'],
      ['Articoli attivi in catalogo', "=COUNTA('Catalogo & Margini'!A2:A)", 'Bobine registrate', "=COUNTA('Filamenti & Bobine'!A2:A)"],
      ['Articoli Definitivi', '=COUNTIF(\'Catalogo & Margini\'!F2:F, "Definitivo")', 'Filamento residuo totale', "=IFERROR(SUM('Filamenti & Bobine'!F2:F)/1000, 0)"],
      ['Articoli Da sistemare', '=COUNTIF(\'Catalogo & Margini\'!F2:F, "Da sistemare")', 'Bobine in esaurimento', '=COUNTIF(\'Filamenti & Bobine\'!E2:E, "In esaurimento")'],
      ['Pezzi totali a scaffale (Giacenza)', "=SUM('Catalogo & Margini'!O2:O)", 'Bobine esaurite', '=COUNTIF(\'Filamenti & Bobine\'!E2:E, "Esaurito")'],
      ['Valore stock (a Prezzo)', "=IFERROR(SUMPRODUCT(ARRAYFORMULA(IF(ISNUMBER('Catalogo & Margini'!O2:O), 'Catalogo & Margini'!O2:O, 0)), ARRAYFORMULA(IF(ISNUMBER('Catalogo & Margini'!L2:L), 'Catalogo & Margini'!L2:L, 0))), 0)", '', ''],
      ['Costo immobilizzato stock', "=IFERROR(SUMPRODUCT(ARRAYFORMULA(IF(ISNUMBER('Catalogo & Margini'!O2:O), 'Catalogo & Margini'!O2:O, 0)), ARRAYFORMULA(IF(ISNUMBER('Catalogo & Margini'!K2:K), 'Catalogo & Margini'!K2:K, 0))), 0)", '', ''],
      ['Articoli sotto scorta minima', '=COUNTIF(\'Catalogo & Margini\'!Q2:Q, "Sotto scorta")', '', ''],
      ['Margine medio unitario', "=IFERROR(AVERAGE('Catalogo & Margini'!M2:M), 0)", '', ''],
      ['Margine medio (%)', "=IFERROR(AVERAGE('Catalogo & Margini'!N2:N), 0)", '', ''],
      ['', '', '', ''],
      ['ORDINI & CODA DI STAMPA', 'VALORE', 'STAMPANTI & MANUTENZIONE', 'VALORE'],
      ['Ordini attivi (da evadere)', '=MAX(0, COUNTA(\'Ordini & Coda\'!A2:A)-COUNTIF(\'Ordini & Coda\'!H2:H, "Completato"))', 'Stampanti configurate', "=COUNTA('Stampanti'!A2:A)"],
      ['Ordini completati', '=COUNTIF(\'Ordini & Coda\'!H2:H, "Completato")', 'Ore di stampa totali', "=IFERROR(SUM('Stampanti'!D2:D), 0)"],
      ['Valore ordini attivi', '=IFERROR(SUMIFS(\'Ordini & Coda\'!J2:J, \'Ordini & Coda\'!H2:H, "<>Completato"), 0)', 'Manutenzioni richieste', '=COUNTIF(\'Stampanti\'!G2:G, "Manutenzione richiesta")'],
      ['Fatturato ordini completati', '=IFERROR(SUMIFS(\'Ordini & Coda\'!J2:J, \'Ordini & Coda\'!H2:H, "Completato"), 0)', '', ''],
      ['', '', '', ''],
      ['Suggerimento:', 'Puoi modificare Prezzo (col. L) e Giacenza (col. O) in "Catalogo & Margini" anche da smartphone e importarli in PartVault con "Importa Prezzi & Stock da Sheets".', '', '']
    ];
  }

  function buildCatalogRows(parts, filaments) {
    const filMap = new Map((filaments || []).filter((f) => f && !f.deleted).map((f) => [f.id, f]));
    const headers = [
      'Codice', 'Revisione', 'Nome Articolo', 'Marca', 'Modello', 'Stato',
      'Materiale', 'Filamento', 'Peso (g)', 'Tempo Stampa',
      'Costo Reale (€)', 'Prezzo (€)', 'Margine (€)', 'Margine %',
      'Giacenza', 'Scorta Min.', 'Stato Stock', 'Cartella Progetto Drive'
    ];
    const activeParts = (parts || []).filter((p) => p && !p.deleted)
      .slice()
      .sort((a, b) => String(a.id || '').localeCompare(String(b.id || ''), 'it'));

    const rows = [headers];
    for (const p of activeParts) {
      const fil = p.filamentId ? filMap.get(p.filamentId) : null;
      const filLabel = fil ? `${fil.code} (${fil.colorName})` : (p.filamentCode || '');
      const mat = p.recommendedMaterial || p.material || (fil ? fil.type : '') || '';
      const weight = (p.weight !== '' && p.weight !== null && p.weight !== undefined && !isNaN(Number(p.weight))) ? Number(p.weight) : '';
      const pt = p.printTime || formatDuration(p.printTimeMinutes);
      const cost = computeRealCost(p);
      const price = (p.price !== '' && p.price !== null && p.price !== undefined && !isNaN(Number(p.price))) ? Number(p.price) : '';
      const marginEur = (cost !== null && price !== '') ? Math.round((price - cost) * 100) / 100 : '';
      const marginPct = (cost !== null && price !== '' && price > 0) ? Math.round(((price - cost) / price) * 1000) / 1000 : '';

      const hasStock = p.stock !== '' && p.stock !== null && p.stock !== undefined && !isNaN(Number(p.stock));
      const hasMin = p.stockMin !== '' && p.stockMin !== null && p.stockMin !== undefined && !isNaN(Number(p.stockMin));
      const stockNum = hasStock ? parseInt(p.stock, 10) : '';
      const minNum = hasMin ? parseInt(p.stockMin, 10) : '';
      let stockState = '—';
      if (hasStock && hasMin && stockNum <= minNum) stockState = 'Sotto scorta';
      else if (hasStock) stockState = 'OK';

      const segs = DriveSync.getProjectPathSegments(p);
      const searchUrl = `https://drive.google.com/drive/search?q=${encodeURIComponent(segs.projectFolder)}`;
      const driveCell = `=HYPERLINK("${searchUrl}", "${safeFormulaText(segs.displayPath)}")`;

      rows.push([
        p.id || '',
        p.revision || 'Rev. A',
        p.name || '',
        p.brand || '',
        p.model || 'Universale',
        p.status || 'Definitivo',
        mat,
        filLabel,
        weight,
        pt,
        cost !== null ? cost : '',
        price,
        marginEur,
        marginPct,
        stockNum,
        minNum,
        stockState,
        driveCell
      ]);
    }
    return rows;
  }

  function buildFilamentsRows(filaments) {
    const headers = [
      'Codice', 'Modello / Marca', 'Tipo Materiale', 'Colore', 'Stato',
      'Residui (g)', 'Iniziale (g)', '% Rimasta', 'Soglia (g)',
      'Ubicazione', 'Costo €/kg', 'Link Acquisto', 'Tara (g)', 'Affidabilità'
    ];
    const active = (filaments || []).filter((f) => f && !f.deleted)
      .slice()
      .sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), 'it'));

    const rows = [headers];
    for (const f of active) {
      const initG = (f.initialGrams !== undefined && !isNaN(Number(f.initialGrams)) && Number(f.initialGrams) > 0) ? Number(f.initialGrams) : 1000;
      const remG = (f.remainingGrams !== undefined && !isNaN(Number(f.remainingGrams))) ? Math.max(0, Number(f.remainingGrams)) : initG;
      const pct = Math.max(0, Math.min(1, Math.round((remG / initG) * 100) / 100));
      const threshG = (f.lowThresholdGrams !== undefined && !isNaN(Number(f.lowThresholdGrams))) ? Number(f.lowThresholdGrams) : 150;
      const priceKg = (f.pricePerKg !== '' && f.pricePerKg !== null && f.pricePerKg !== undefined && !isNaN(Number(f.pricePerKg))) ? Number(f.pricePerKg) : '';
      const safeBuy = safeFormulaUrl(f.purchaseUrl);
      const buyCell = safeBuy ? `=HYPERLINK("${safeBuy}", "Acquista ↗")` : '';

      rows.push([
        f.code || '',
        f.model || '',
        f.type || '',
        f.colorName || '',
        f.availability || 'Disponibile',
        Math.round(remG * 10) / 10,
        initG,
        pct,
        threshG,
        f.location || '',
        priceKg,
        buyCell,
        (f.tareGrams !== '' && f.tareGrams !== null && f.tareGrams !== undefined && !isNaN(Number(f.tareGrams))) ? Number(f.tareGrams) : '',
        f.reliabilityGrade || ''
      ]);
    }
    return rows;
  }

  function buildQueueRows(printQueue, parts, filaments, printers) {
    const partMap = new Map((parts || []).map((p) => [p.id, p]));
    const filMap = new Map((filaments || []).map((f) => [f.id, f]));
    const prnMap = new Map((printers || []).map((p) => [p.id, p]));
    const headers = [
      'Data', 'Cliente', 'Codice Articolo', 'Nome Articolo', 'Qty',
      'Filamento', 'Stampante', 'Stato', 'Tempo Stimato', 'Totale (€)', 'Risoluzione / Note'
    ];

    const active = (printQueue || []).filter((j) => j && !j.deleted)
      .slice()
      .sort((a, b) => (Date.parse(b.createdAt || b.updatedAt || 0) || 0) - (Date.parse(a.createdAt || a.updatedAt || 0) || 0));

    const rows = [headers];
    for (const j of active) {
      const p = j.partId ? partMap.get(j.partId) : null;
      const fil = j.filamentId ? filMap.get(j.filamentId) : (p && p.filamentId ? filMap.get(p.filamentId) : null);
      const prn = j.printerId ? prnMap.get(j.printerId) : (p && p.printerId ? prnMap.get(p.printerId) : null);
      const qty = Math.max(1, parseInt(j.qty || 1, 10) || 1);
      const unitMins = p ? (Number(p.printTimeMinutes) || 0) : 0;
      const totalMins = unitMins * qty;
      const unitPrice = p && p.price !== '' && p.price !== null && !isNaN(Number(p.price)) ? Number(p.price) : null;
      const totalEur = unitPrice !== null ? Math.round(unitPrice * qty * 100) / 100 : '';
      const dateIso = (j.completedAt || j.createdAt || j.updatedAt || '').slice(0, 10);
      const noteBits = [j.closedResolution || '', j.notes || ''].filter(Boolean).join(' — ');

      rows.push([
        dateIso,
        j.client || '',
        j.partId || '',
        j.partName || (p ? p.name : ''),
        qty,
        fil ? fil.code : '',
        prn ? prn.name : '',
        j.status || 'In coda',
        formatDuration(totalMins),
        totalEur,
        noteBits
      ]);
    }
    return rows;
  }

  function buildPrintersRows(printers) {
    const headers = [
      'Stampante', 'Potenza (W)', 'Usura (€/stampa)', 'Ore Totali',
      'Ore da Manutenzione', 'Intervallo (h)', 'Stato Manutenzione', 'Predefinita', 'Piatto (mm)'
    ];
    const active = (printers || []).filter((p) => p && !p.deleted);
    const rows = [headers];
    for (const pr of active) {
      const totalMins = Math.max(0, Number(pr.totalPrintMinutes) || 0);
      const lastMins = Math.max(0, Number(pr.lastMaintenanceMinutes) || 0);
      const intervalH = Math.max(0, Number(pr.maintenanceIntervalHours) || 0);
      const totalH = Math.round((totalMins / 60) * 10) / 10;
      const sinceH = Math.round((Math.max(0, totalMins - lastMins) / 60) * 10) / 10;
      let st = 'Disattivato';
      if (intervalH > 0) {
        if (sinceH >= intervalH) st = 'Manutenzione richiesta';
        else if (sinceH >= intervalH * 0.85) st = 'In scadenza';
        else st = 'OK';
      }
      const bedStr = (pr.bedX && pr.bedY) ? `${pr.bedX} × ${pr.bedY} × ${pr.bedZ || 250}` : '';
      rows.push([
        pr.name || '',
        Number(pr.watts) || 0,
        Number(pr.wearCost) || 0,
        totalH,
        sinceH,
        intervalH,
        st,
        pr.isDefault ? 'Sì' : 'No',
        bedStr
      ]);
    }
    return rows;
  }

  async function syncAll(settings, parts, filaments, printers, printQueue, { forceDashboardReset = false } = {}) {
    const folderId = DriveSync.parseFolderId(settings.driveFolderUrl);
    if (!folderId) throw new Error('Configura prima il link della cartella Google Drive.');

    const { spreadsheetId, isBrandNew } = await findOrCreateSpreadsheetInFolder(
      folderId,
      settings.sheetsSpreadsheetId || '',
      DEFAULT_TITLE
    );

    const { spreadsheetUrl, needDashboardSeed } = await ensureTabsAndFormatting(
      spreadsheetId,
      isBrandNew || forceDashboardReset
    );

    const ts = new Date().toLocaleString('it-IT', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });

    await sheetsApiJson(`/${encodeURIComponent(spreadsheetId)}/values:batchClear`, 'POST', {
      ranges: [
        `'${TAB_CAT}'!A1:R`,
        `'${TAB_FIL}'!A1:N`,
        `'${TAB_QUEUE}'!A1:K`,
        `'${TAB_PRN}'!A1:I`
      ]
    });

    const dataUpdates = [
      { range: `'${TAB_CAT}'!A1`, values: buildCatalogRows(parts, filaments) },
      { range: `'${TAB_FIL}'!A1`, values: buildFilamentsRows(filaments) },
      { range: `'${TAB_QUEUE}'!A1`, values: buildQueueRows(printQueue, parts, filaments, printers) },
      { range: `'${TAB_PRN}'!A1`, values: buildPrintersRows(printers) }
    ];

    if (needDashboardSeed) {
      dataUpdates.push({
        range: `'${TAB_DASH}'!A1`,
        values: buildDashboardSeedRows(settings.companyName || 'PartVault Studio', ts)
      });
    } else {
      dataUpdates.push({
        range: `'${TAB_DASH}'!B2`,
        values: [[ts]]
      });
    }

    await sheetsApiJson(`/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, 'POST', {
      valueInputOption: 'USER_ENTERED',
      data: dataUpdates
    });

    return {
      spreadsheetId,
      spreadsheetUrl,
      syncedAt: new Date().toISOString(),
      createdNew: isBrandNew
    };
  }

  async function pullPriceAndStockDiff(settings, localParts) {
    const spreadsheetId = settings && settings.sheetsSpreadsheetId;
    if (!spreadsheetId) {
      throw new Error('Nessun Foglio Google collegato: esegui prima "Aggiorna Foglio Google Ora".');
    }
    const range = encodeURIComponent(`'${TAB_CAT}'!A2:O`);
    const res = await sheetsApiJson(`/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`);
    const rows = Array.isArray(res.values) ? res.values : [];
    const partById = new Map((localParts || []).map((p) => [String(p.id || '').trim().toUpperCase(), p]));

    const diffs = [];
    for (const row of rows) {
      const code = String(row[0] || '').trim().toUpperCase();
      if (!code || !partById.has(code)) continue;
      const part = partById.get(code);

      const rawPrice = row[11]; // Col L = Prezzo (€)
      const rawStock = row[14]; // Col O = Giacenza

      let newPrice = part.price;
      let priceChanged = false;
      if (rawPrice !== undefined && rawPrice !== '' && rawPrice !== null && !isNaN(Number(rawPrice))) {
        const numP = Math.round(Number(rawPrice) * 100) / 100;
        const oldP = (part.price !== '' && part.price !== null && part.price !== undefined && !isNaN(Number(part.price)))
          ? Math.round(Number(part.price) * 100) / 100
          : null;
        if (numP >= 0 && numP !== oldP) {
          newPrice = numP;
          priceChanged = true;
        }
      }

      let newStock = part.stock;
      let stockChanged = false;
      if (rawStock !== undefined && rawStock !== '' && rawStock !== null && !isNaN(Number(rawStock))) {
        const numS = Math.max(0, Math.round(Number(rawStock)));
        const oldS = (part.stock !== '' && part.stock !== null && part.stock !== undefined && !isNaN(Number(part.stock)))
          ? Math.round(Number(part.stock))
          : null;
        if (numS !== oldS) {
          newStock = numS;
          stockChanged = true;
        }
      }

      if (priceChanged || stockChanged) {
        diffs.push({
          partId: part.id,
          name: part.name,
          priceChanged,
          oldPrice: part.price,
          newPrice,
          stockChanged,
          oldStock: part.stock,
          newStock
        });
      }
    }

    return diffs;
  }

  return {
    DEFAULT_TITLE,
    syncAll,
    pullPriceAndStockDiff
  };
})();
