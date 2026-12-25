'use strict';
/* PartVault Studio — strumenti comuni ai test nel browser (server locale, sblocco PIN, Bridge e Bambu finti). */
const http = require('http');
const fs = require('fs');
const path = require('path');

// PV_APP_DIR permette di provare un'altra versione, es. PV_APP_DIR=../PartVault-9.3.21
const APP_DIR = path.resolve(process.env.PV_APP_DIR || path.join(__dirname, '..'));
const BRIDGE_URL = 'https://script.google.com/macros/s/PV-E2E-FAKE/exec';
const FOLDER_URL = 'https://drive.google.com/drive/folders/1PvE2eFakeFolderId_abcdefghijk';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(APP_DIR, u === '/' ? 'index.html' : u);
    if (!file.startsWith(APP_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function waitFor(fn, { timeout = 15000, every = 120, what = 'condizione' } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('Timeout in attesa di: ' + what);
    await sleep(every);
  }
}

async function unlock(page) {
  await page.waitForFunction(() => document.body.dataset.pvAppReady === '1', null, { timeout: 20000 });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    const ls = document.getElementById('lock-screen');
    if (!ls || ls.classList.contains('hidden')) return;
    const i = document.getElementById('lock-pin-input');
    i.readOnly = false;
    i.value = '1234';
    document.getElementById('lock-form').requestSubmit();
  });
  await page.waitForFunction(() => document.getElementById('lock-screen').classList.contains('hidden'), null, { timeout: 5000 });
}

// Bridge Apps Script finto: lento come quello vero, con controllo di versione su writeCatalog
function createFakeBridge({ delay = 0 } = {}) {
  const drive = { catalog: null, modifiedTime: '', log: [], delay, seq: 0 };
  const handle = (r) => {
    drive.log.push(r.action);
    switch (r.action) {
      case 'ping': return { ok: true, folderName: 'Prova', version: '9.4.0', capabilities: ['listProjectFiles', 'fileMeta', 'uploadFilesBatch', 'folderPinning'], folderPinned: true };
      case 'checkMeta': return { ok: true, exists: !!drive.catalog, modifiedTime: drive.modifiedTime };
      case 'readCatalog': return drive.catalog
        ? { ok: true, found: true, modifiedTime: drive.modifiedTime, catalog: JSON.parse(JSON.stringify(drive.catalog)) }
        : { ok: true, found: false, catalog: null, modifiedTime: '' };
      case 'writeCatalog':
        if (drive.catalog && r.expectedModifiedTime && r.expectedModifiedTime !== drive.modifiedTime) return { ok: false, conflict: true, error: 'Conflitto di versione' };
        drive.catalog = r.catalog;
        drive.modifiedTime = new Date(Date.now() + drive.seq++).toISOString();
        return { ok: true, modifiedTime: drive.modifiedTime };
      case 'deleteFiles': return { ok: true, trashedCount: 0 };
      default: return { ok: false, error: 'Azione non prevista: ' + r.action };
    }
  };
  const attach = (ctx) => ctx.route(BRIDGE_URL + '**', async (route) => {
    const out = handle(JSON.parse(route.request().postData() || '{}'));
    if (drive.delay) await sleep(drive.delay);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
  return { drive, attach };
}

module.exports = { APP_DIR, BRIDGE_URL, FOLDER_URL, startServer, waitFor, unlock, sleep, createFakeBridge };
