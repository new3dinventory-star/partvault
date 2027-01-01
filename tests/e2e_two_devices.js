#!/usr/bin/env node
/*
 * PartVault Studio v9.3.2 — test end-to-end "due dispositivi offline in conflitto"
 *
 * Avvia l'app vera in due browser isolati (IndexedDB separati: "PC Officina" e
 * "iPad Banco") collegati a un finto Bridge Apps Script in memoria che si comporta
 * come quello reale (readCatalog / writeCatalog con controllo modifiedTime,
 * upload, download, deleteFiles, listProjectFiles, ping con versione).
 *
 * Scenario:
 *   1. il ricambio legacy PAN-MON-001 (Rev. B, storico senza id) è su Drive;
 *   2. entrambi i dispositivi, offline, creano "Rev. C" dall'editor, caricano un
 *      file 3D e una foto nuova di copertina;
 *   3. sync del PC, poi dell'iPad, poi di nuovo del PC.
 * Atteso: Rev. C (PC) + Rev. D (iPad), tutti i file presenti su Drive e nel
 * catalogo, nessun file sovrascritto o cestinato, nota "ex Rev. C, creata su
 * iPad Banco", avviso con "Ristampa etichetta" su entrambi i dispositivi.
 * Infine verifica "Ricostruisci revisioni da Drive" (Bridge 9.3.2) e il
 * ripiego ai soli file locali con un Bridge 9.2.0.
 *
 * Requisiti: Node 18+, Playwright (npm i -D playwright && npx playwright install chromium)
 * Esecuzione dalla cartella dell'app:   node tests/e2e_two_devices.js
 * Variabili opzionali: PV_CHROME=/percorso/chrome  PV_HEADED=1
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const APP_DIR = path.resolve(__dirname, '..');
const BRIDGE_URL = 'https://script.google.com/macros/s/PV-E2E-FAKE/exec';
const FOLDER_URL = 'https://drive.google.com/drive/folders/1PvE2eFakeFolderId_abcdefghijk';
const SECRET = 'chiave-e2e';
const PART_ID = 'PAN-MON-001';

// ---------------- server statico ----------------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon' };
function startServer() {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(APP_DIR, u === '/' ? 'index.html' : u);
    if (!file.startsWith(APP_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end(); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---------------- finto Bridge Apps Script ----------------
function createFakeBridge() {
  const drive = { catalog: null, modifiedTime: '', files: new Map(), seq: 0, version: '9.4.0', log: [] };
  const tick = () => new Date(Date.now() + (drive.seq++)).toISOString();
  const folderKey = (r) => [r.brandFolder || 'Generale', r.modelFolder || 'Universale', r.projectFolder || ''].join('/');
  const alive = () => Array.from(drive.files.values()).filter((f) => !f.trashed);
  const findByName = (folder, name) => alive().find((f) => f.folder === folder && f.name === name);
  const isSameLogical = (old, meta) => !old.meta || !old.meta.itemId || (meta && meta.itemId === old.meta.itemId);

  function upload(r) {
    const folder = folderKey(r);
    const old = findByName(folder, r.name);
    const id = 'drv_' + (++drive.seq);
    drive.files.set(id, { id, folder, name: r.name, mime: r.mime, base64: r.base64, meta: r.meta || null, trashed: false, createdTime: tick() });
    if (old && isSameLogical(old, r.meta)) old.trashed = true;
    return { ok: true, fileId: id, url: 'https://drive.google.com/file/d/' + id };
  }

  function handle(req) {
    drive.log.push(req.action);
    if (req.secret !== SECRET) return { ok: false, error: 'Chiave segreta non valida.' };
    switch (req.action) {
      case 'ping': {
        const out = { ok: true, folderName: 'PartVault E2E', version: drive.version, geminiEnabled: false, publicCatalogEnabled: false, pinUnlockEnabled: false };
        if (versionGte(drive.version, '9.3.4')) { out.capabilities = ['listProjectFiles', 'fileMeta', 'uploadFilesBatch', 'folderPinning', 'pathConfinement']; out.folderPinned = true; } else if (versionGte(drive.version, '9.3.2')) out.capabilities = ['listProjectFiles', 'fileMeta', 'uploadFilesBatch'];
        return out;
      }
      case 'checkMeta':
        return { ok: true, exists: !!drive.catalog, modifiedTime: drive.modifiedTime };
      case 'readCatalog':
        if (!drive.catalog) return { ok: true, found: false, catalog: null, modifiedTime: '' };
        return { ok: true, found: true, modifiedTime: drive.modifiedTime, catalog: JSON.parse(JSON.stringify(drive.catalog)) };
      case 'writeCatalog':
        if (drive.catalog && req.expectedModifiedTime && req.expectedModifiedTime !== drive.modifiedTime) {
          return { ok: false, conflict: true, modifiedTime: drive.modifiedTime, error: 'Conflitto di versione' };
        }
        drive.catalog = req.catalog;
        drive.modifiedTime = tick();
        return { ok: true, modifiedTime: drive.modifiedTime };
      case 'uploadFile':
        return upload(req);
      case 'uploadFilesBatch':
        return { ok: true, results: (req.files || []).map((f) => Object.assign({ id: f.id }, upload(f))) };
      case 'downloadFile': {
        let f = req.fileId ? drive.files.get(req.fileId) : null;
        if (!f || f.trashed) f = findByName(folderKey(req), req.name);
        if (!f) return { ok: false, error: 'File non trovato su Drive.' };
        return { ok: true, fileId: f.id, mime: f.mime, base64: f.base64 };
      }
      case 'deleteFiles': {
        let n = 0;
        for (const it of req.files || []) {
          const f = it.fileId ? drive.files.get(it.fileId) : findByName(folderKey(it), it.name);
          if (f && !f.trashed && (!it.itemId || !f.meta || f.meta.itemId === it.itemId)) { f.trashed = true; n++; }
        }
        return { ok: true, trashedCount: n };
      }
      case 'listProjectFiles': {
        if (!versionGte(drive.version, '9.3.2')) return { ok: false, error: 'Azione non riconosciuta: listProjectFiles' };
        const folder = folderKey(req);
        return { ok: true, found: true, files: alive().filter((f) => f.folder === folder).map((f) => ({ fileId: f.id, name: f.name, mime: f.mime, size: Buffer.from(f.base64 || '', 'base64').length, modifiedTime: f.createdTime, createdTime: f.createdTime, meta: f.meta })) };
      }
      default:
        return { ok: false, error: 'Azione non riconosciuta: ' + req.action };
    }
  }
  return { drive, handle };
}

// ---------------- utilità ----------------
const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const stl = (label) => Buffer.from(`solid ${label}\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid ${label}\n`);
// Confronto numerico: come testo "9.3.13" risulterebbe piu' vecchia di "9.3.4"
const versionGte = (a, b) => a.localeCompare(b, undefined, { numeric: true }) >= 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const log = [];
function check(cond, msg) {
  log.push(`  ${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
}

async function waitFor(fn, { timeout = 20000, every = 150, what = 'condizione' } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('Timeout in attesa di: ' + what);
    await sleep(every);
  }
}

async function openDevice(browser, baseUrl, bridge, label) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await ctx.route(BRIDGE_URL + '**', async (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
    const out = bridge.handle(body);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
  await ctx.addInitScript((lbl) => { try { localStorage.setItem('pv_device_label', lbl); } catch (e) {} }, label);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await unlock(page);
  // configurazione Drive Bridge dall'interfaccia, come farebbe l'operatore
  await openSettings(page);
  await page.evaluate(({ folder, url, secret }) => {
    document.getElementById('s-drive-folder-url').value = folder;
    document.getElementById('s-bridge-url').value = url;
    document.getElementById('s-bridge-secret').value = secret;
    const sel = document.getElementById('s-drive-sync-media');
    const cambia = (x) => x.dispatchEvent(new Event('change', { bubbles: true }));
    sel.value = 'all';
    cambia(sel);
    const auto = document.getElementById('s-autosync-enabled');
    auto.checked = false;
    cambia(auto);
    document.getElementById('btn-test-bridge').click();
  }, { folder: FOLDER_URL, url: BRIDGE_URL, secret: SECRET });
  await waitFor(() => page.evaluate(() => !document.getElementById('btn-test-bridge').disabled && !PVApp.state.syncInFlight && !!PVApp.state.settings.lastSyncAt), { what: 'collegamento ' + label });
  await sleep(600);
  page.label = label;
  return { ctx, page };
}

// Il cambio vista e' animato: i campi si compilano un istante dopo
async function openSettings(page) {
  await page.evaluate(() => PVApp.switchView('settings'));
  await page.waitForTimeout(400);
}

const { unlock } = require('./helpers.js');

async function runSync(page, bridge) {
  const before = bridge.drive.log.length;
  await openSettings(page);
  await page.evaluate(() => document.getElementById('btn-run-bridge-sync').click());
  await waitFor(() => bridge.drive.log.slice(before).includes('readCatalog'), { what: 'readCatalog ' + page.label });
  // attende la fine di sync + coda media (nessuna nuova chiamata per 1,5 s)
  let last = -1;
  let stableSince = Date.now();
  await waitFor(() => {
    const n = bridge.drive.log.length;
    if (n !== last) { last = n; stableSince = Date.now(); return false; }
    return Date.now() - stableSince > 1500;
  }, { timeout: 40000, what: 'fine sync ' + page.label });
}

async function bumpRevisionInEditor(page, { note, stlName, stlBody, photoName }) {
  await page.evaluate((id) => PVApp.openPart(id), PART_ID);
  await page.waitForTimeout(400);
  await page.click('#btn-psm-edit');
  await page.waitForSelector('#part-form', { state: 'visible' });
  await page.waitForTimeout(400);
  await page.evaluate((n) => { document.getElementById('f-rev-note-input').value = n; }, note);
  await page.evaluate(() => document.getElementById('btn-bump-revision').click());
  await page.waitForTimeout(200);
  await page.setInputFiles('#attach-input', { name: stlName, mimeType: 'model/stl', buffer: stlBody });
  await page.waitForTimeout(400);
  await page.setInputFiles('#photo-input', { name: photoName, mimeType: 'image/png', buffer: PNG_1x1 });
  await page.waitForTimeout(700);
  // la foto appena caricata diventa copertina
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('.photo-actions button')).filter((b) => b.textContent.trim() === 'Copertina');
    if (btns.length) btns[btns.length - 1].click();
  });
  await page.waitForTimeout(200);
  await page.evaluate(() => document.getElementById('part-form').requestSubmit());
  await page.waitForTimeout(900);
}

async function localPart(page) {
  return page.evaluate((id) => PartDB.getPart(id), PART_ID);
}

async function relabelModalText(page) {
  return page.evaluate(() => {
    const m = document.getElementById('confirm-modal');
    if (!m || m.classList.contains('hidden')) return '';
    return document.getElementById('confirm-title').textContent + '\n' + document.getElementById('confirm-message').textContent + '\n[' + document.getElementById('confirm-ok-btn').textContent + ']';
  });
}

(async () => {
  const server = await startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const bridge = createFakeBridge();
  const launchOpts = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launchOpts.executablePath = process.env.PV_CHROME;
  const browser = await chromium.launch(launchOpts);
  let pc, ipad;
  try {
    pc = await openDevice(browser, baseUrl, bridge, 'PC Officina');
    ipad = await openDevice(browser, baseUrl, bridge, 'iPad Banco');

    // 1) Ricambio legacy v9.3.1 creato sul PC e sincronizzato a entrambi
    await pc.page.evaluate((id) => PartDB.savePart({
      id, name: 'Boccola guida', brand: 'Panatta', model: 'Monolith', status: 'Definitivo',
      revision: 'Rev. B',
      revisionHistory: [
        { rev: 'Rev. A', note: 'Versione precedente', date: '2026-10-01T10:00:00.000Z', by: 'Officina' },
        { rev: 'Rev. B', note: 'Foro +0,2 mm', date: '2026-10-01T10:00:00.000Z', by: 'Officina' }
      ],
      photos: [], attachments: [], assets: [], stock: 3, stockUpdatedAt: '2026-10-01T10:00:00.000Z',
      createdAt: '2026-10-01T10:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z', updatedBy: 'Officina', deleted: false
    }), PART_ID);
    await pc.page.reload({ waitUntil: 'networkidle' });
    await unlock(pc.page);
    await runSync(pc.page, bridge);
    await runSync(ipad.page, bridge);
    check(!!(await localPart(ipad.page)), 'iPad ha ricevuto il ricambio legacy');

    // 2) Offline: entrambi creano Rev. C con file 3D e nuova copertina
    await bumpRevisionInEditor(pc.page, { note: 'Rinforzo nervature', stlName: 'boccola_pc.stl', stlBody: stl('pc'), photoName: 'foto_pc.png' });
    await sleep(1200);
    await bumpRevisionInEditor(ipad.page, { note: 'Smusso ingresso', stlName: 'boccola_ipad.stl', stlBody: stl('ipad'), photoName: 'foto_ipad.png' });
    const pcLocal = await localPart(pc.page);
    const ipadLocal = await localPart(ipad.page);
    check(pcLocal.revision === 'Rev. C' && ipadLocal.revision === 'Rev. C', 'entrambi i dispositivi sono offline su "Rev. C"');
    check(pcLocal.revisionHistory.every((h) => h.id), 'storico con id (legacy normalizzato con hash deterministico)');
    const legacyIds = (p) => p.revisionHistory.filter((h) => h.rev === 'Rev. A' || h.rev === 'Rev. B').map((h) => h.id).join(',');
    check(legacyIds(pcLocal) === legacyIds(ipadLocal), 'ID legacy identici sui due dispositivi senza coordinamento');

    // 3) Sync PC → iPad → PC
    await runSync(pc.page, bridge);
    await runSync(ipad.page, bridge);
    const ipadModal = await waitFor(() => relabelModalText(ipad.page), { timeout: 6000, what: 'avviso rinumerazione su iPad' }).catch(() => '');
    check(/Rev\. C → Rev\. D/.test(ipadModal) && /creata su iPad Banco/.test(ipadModal), 'iPad: avviso "Rev. C → Rev. D, creata su iPad Banco"');
    check(/\[Ristampa etichetta\]/.test(ipadModal), 'iPad: proposta "Ristampa etichetta"');
    if (ipadModal) {
      await ipad.page.click('#confirm-ok-btn');
      await ipad.page.waitForTimeout(500);
      const labelOpen = await ipad.page.evaluate(() => !document.getElementById('label-print-modal').classList.contains('hidden'));
      const labelTxt = await ipad.page.evaluate(() => document.getElementById('lp-preview-top').textContent);
      check(labelOpen && /Rev\. D/.test(labelTxt), 'iPad: "Ristampa etichetta" apre la stampa con Rev. D → "' + labelTxt + '"');
      await ipad.page.evaluate(() => { const m = document.getElementById('label-print-modal'); m.classList.add('hidden'); });
    }
    await runSync(pc.page, bridge);
    const pcModal = await waitFor(() => relabelModalText(pc.page), { timeout: 6000, what: 'avviso rinumerazione su PC' }).catch(() => '');
    check(/Rev\. C → Rev\. D/.test(pcModal), 'PC: avvisato anche il dispositivo che non ha eseguito l\'unione');
    if (pcModal) await pc.page.click('#confirm-cancel-btn');

    // Verifiche su Drive
    const remote = bridge.drive.catalog.parts.find((p) => p.id === PART_ID);
    const labels = remote.revisionHistory.map((h) => h.rev);
    check(JSON.stringify(labels) === JSON.stringify(['Rev. A', 'Rev. B', 'Rev. C', 'Rev. D']), 'Drive: storico Rev. A, B, C, D → ' + labels.join(', '));
    const revC = remote.revisionHistory.find((h) => h.rev === 'Rev. C');
    const revD = remote.revisionHistory.find((h) => h.rev === 'Rev. D');
    check(revC && revC.note === 'Rinforzo nervature' && revC.device === 'PC Officina', 'Rev. C resta quella del PC (creata prima)');
    check(revD && /Smusso ingresso \(ex Rev\. C, creata su iPad Banco\)/.test(revD.note), 'nota di storico: "' + (revD && revD.note) + '"');
    check(remote.revision === 'Rev. D', 'revisione corrente: Rev. D');
    const att = remote.attachments || [];
    const attPc = att.find((a) => /\.stl$/.test(a.name) && a.revisionId === revC.id);
    const attIpad = att.find((a) => /\.stl$/.test(a.name) && a.revisionId === revD.id);
    check(att.length === 2 && attPc && attIpad, 'entrambi i file 3D nel catalogo, ciascuno legato alla propria revisione');
    check(attPc && attPc.revision === 'Rev. C' && attPc.archived === true, 'file 3D del PC: Rev. C, archiviato');
    check(attIpad && attIpad.revision === 'Rev. D' && attIpad.archived === false, 'file 3D dell\'iPad: Rev. D, attivo');
    check(att.every((a) => a.driveFileId && bridge.drive.files.get(a.driveFileId) && !bridge.drive.files.get(a.driveFileId).trashed), 'file 3D presenti su Drive e non cestinati');
    const photos = remote.photos || [];
    check(photos.length === 2 && photos.filter((p) => p.isCover).length === 1, 'due foto, una sola copertina');
    const ipadCoverId = (ipadLocal.photos.find((p) => p.isCover) || {}).id;
    check(ipadCoverId && (photos.find((p) => p.isCover) || {}).id === ipadCoverId, 'copertina: quella scelta per ultima (iPad)');
    const aliveFiles = Array.from(bridge.drive.files.values()).filter((f) => !f.trashed);
    const names = aliveFiles.map((f) => f.name);
    check(new Set(names).size === names.length, 'nomi file univoci su Drive: ' + names.join(' | '));
    // Le immagini per la vetrina si rifanno a ogni file 3D nuovo: quelle vecchie nel cestino sono giuste
    const buttati = Array.from(bridge.drive.files.values()).filter((f) => f.trashed && !(f.meta && f.meta.kind === 'vetrina'));
    check(!buttati.length, 'nessun file sovrascritto o cestinato su Drive' + (buttati.length ? ': ' + buttati.map((f) => f.name).join(', ') : ''));
    check(aliveFiles.filter((f) => f.meta && f.meta.revisionId).length === 2, 'metadati revisionId scritti sui file 3D');

    // Verifiche locali: stesso risultato e file binari presenti
    for (const dev of [pc, ipad]) {
      const p = await localPart(dev.page);
      check(p.revision === 'Rev. D' && p.revisionHistory.length === 4, `${dev.page.label}: locale allineato a Rev. D`);
      const blobs = await dev.page.evaluate(async (ids) => {
        const out = [];
        for (const id of ids) { const f = await PartDB.getFile(id); out.push(!!(f && f.blob && f.blob.size > 0)); }
        return out;
      }, p.attachments.map((a) => a.id));
      check(blobs.length === 2 && blobs.every(Boolean), `${dev.page.label}: entrambi i file 3D disponibili in locale`);
    }

    // 4) Ricostruisci revisioni da Drive (Bridge 9.3.2)
    const lostId = attPc.id;
    const dropFromCatalog = (p) => Object.assign({}, p, { attachments: p.attachments.filter((a) => a.id !== lostId) });
    bridge.drive.catalog.parts = bridge.drive.catalog.parts.map((p) => (p.id === PART_ID ? dropFromCatalog(p) : p));
    await pc.page.evaluate(async ({ id, lost }) => {
      const p = await PartDB.getPart(id);
      p.attachments = p.attachments.filter((a) => a.id !== lost);
      await PartDB.savePart(p);
      await PartDB.deleteFile(lost);
    }, { id: PART_ID, lost: lostId });
    await openSettings(pc.page);
    await pc.page.evaluate(() => document.getElementById('btn-rebuild-revisions').click());
    await pc.page.waitForTimeout(300);
    await pc.page.click('#confirm-ok-btn');
    await waitFor(async () => {
      const p = await localPart(pc.page);
      return p.attachments.some((a) => a.id === lostId);
    }, { timeout: 15000, what: 'ricostruzione da Drive' }).catch(() => null);
    const rebuilt = (await localPart(pc.page)).attachments.find((a) => a.id === lostId);
    check(rebuilt && rebuilt.revision === 'Rev. C' && rebuilt.revisionId === revC.id && rebuilt.driveFileId, 'Ricostruisci da Drive: file 3D ricollegato a Rev. C tramite revisionId');
    check(bridge.drive.log.includes('listProjectFiles'), 'Bridge 9.3.2: usata l\'azione listProjectFiles');
    await pc.page.waitForTimeout(800);
    await pc.page.evaluate(() => { const m = document.getElementById('confirm-modal'); if (m && !m.classList.contains('hidden')) document.getElementById('confirm-cancel-btn').click(); });

    // 5) Bridge vecchio (9.2.0): ripiego sui soli file locali
    bridge.drive.version = '9.2.0';
    const listCalls = bridge.drive.log.filter((a) => a === 'listProjectFiles').length;
    const ipadLostId = attIpad.id;
    await ipad.page.evaluate(async ({ id, lost }) => {
      const p = await PartDB.getPart(id);
      p.attachments = p.attachments.filter((a) => a.id !== lost);
      await PartDB.savePart(p);
    }, { id: PART_ID, lost: ipadLostId });
    await openSettings(ipad.page);
    await ipad.page.evaluate(() => document.getElementById('btn-rebuild-revisions').click());
    await ipad.page.waitForTimeout(300);
    await ipad.page.click('#confirm-ok-btn');
    await waitFor(async () => (await localPart(ipad.page)).attachments.some((a) => a.id === ipadLostId), { timeout: 15000, what: 'ricostruzione locale' }).catch(() => null);
    const rebuiltLocal = (await localPart(ipad.page)).attachments.find((a) => a.id === ipadLostId);
    check(rebuiltLocal && rebuiltLocal.revision === 'Rev. D' && rebuiltLocal.revisionId === revD.id, 'Bridge 9.2.0: ricostruzione dai file locali, file ricollegato a Rev. D');
    check(bridge.drive.log.filter((a) => a === 'listProjectFiles').length === listCalls, 'Bridge 9.2.0: nessuna chiamata listProjectFiles');
    const status = await ipad.page.evaluate(() => document.getElementById('bridge-version-status').textContent);
    check(/9\.2\.0/.test(status) && status.includes(/BRIDGE_REQUIRED_VERSION = '([\d.]+)'/.exec(fs.readFileSync(path.join(__dirname, '..', 'drive_sync.js'), 'utf8'))[1]), 'Impostazioni: avviso versione Bridge → "' + status + '"');

    const errs = [].concat(pc.page.errors, ipad.page.errors);
    check(errs.length === 0, 'nessun errore JavaScript' + (errs.length ? ': ' + errs.join(' | ') : ''));
  } catch (err) {
    failures++;
    log.push('  ✗ Eccezione: ' + (err && err.stack ? err.stack : err));
  } finally {
    await browser.close();
    server.close();
  }
  console.log('PartVault v9.3.2 — e2e due dispositivi offline in conflitto');
  console.log(log.join('\n'));
  const total = log.length;
  console.log(`\n${total - failures}/${total} verifiche superate`);
  process.exit(failures ? 1 : 0);
})();
