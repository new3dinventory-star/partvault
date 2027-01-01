'use strict';
/* PartVault Studio — strumenti comuni ai test nel browser (server locale, accesso, Bridge e Bambu finti). */
const http = require('http');
const fs = require('fs');
const path = require('path');

// PV_APP_DIR permette di provare un'altra versione, es. PV_APP_DIR=../PartVault-9.3.21
const APP_DIR = path.resolve(process.env.PV_APP_DIR || path.join(__dirname, '..'));
const BRIDGE_URL = 'https://script.google.com/macros/s/PV-E2E-FAKE-DEPLOYMENT-0000/exec';
const FOLDER_URL = 'https://drive.google.com/drive/folders/1PvE2eFakeFolderId_abcdefghijk';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Il sito. scambia(percorso, testo) può cambiare un file al volo: serve a pubblicare una versione nuova durante una prova. */
function startServer(scambia = null) {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(APP_DIR, u === '/' ? 'index.html' : u);
    if (!file.startsWith(APP_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    if (scambia && u.endsWith('/sw.js')) { res.end(scambia(u, fs.readFileSync(file, 'utf8'))); return; }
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

const PASSWORD = 'boccola verde 12';

// Senza password non si entra (dalla 11.7). Qui se ne mette una già pronta, con pochi giri perché sia svelta, e poi si scrive.
const IMPRONTA = (() => {
  const sale = '00112233445566778899aabbccddeeff';
  const hash = require('crypto').pbkdf2Sync(PASSWORD.normalize('NFKC').trim(), Buffer.from(sale, 'hex'), 1000, 32, 'sha256').toString('hex');
  return { v: 1, sale, giri: 1000, hash, id: 'prova0000000', dal: '2026-01-01T00:00:00.000Z' };
})();
async function unlock(page, password = PASSWORD) {
  await page.waitForFunction(() => document.body.dataset.pvAppReady === '1', null, { timeout: 20000 });
  await page.waitForTimeout(150);
  await page.evaluate(async ({ pwd, impronta }) => {
    const prima = document.getElementById('pwd-dopo'); // fino alla 11.6 si poteva rimandare, con PV_APP_DIR
    const invito = document.getElementById('pwd-modal');
    const porta = document.getElementById('lock-porta');
    if (!porta && invito && !invito.classList.contains('hidden')) prima.click();
    const ls = document.getElementById('lock-screen');
    if (!ls || ls.classList.contains('hidden')) return;
    if (porta && !porta.classList.contains('hidden')) {
      window.PVInterno.closeModal('pwd-modal');
      window.PVApp.state.settings.pwd = impronta;
      await window.PVInterno.saveSettings();
      window.PVAccesso.mostra('avvio');
    }
    const vecchio = document.getElementById('lock-pin-input'); // versioni fino alla 9.7, con PV_APP_DIR
    const campo = vecchio || document.getElementById('lock-pwd-input');
    campo.readOnly = false;
    campo.value = vecchio ? '1234' : pwd;
    document.getElementById('lock-form').requestSubmit();
  }, { pwd: password, impronta: IMPRONTA });
  await page.waitForFunction(() => document.getElementById('lock-screen').classList.contains('hidden'), null, { timeout: 8000 });
}

// Bridge Apps Script finto: lento come quello vero, con controllo di versione su writeCatalog
function createFakeBridge({ delay = 0 } = {}) {
  const drive = { catalog: null, modifiedTime: '', log: [], delay, seq: 0, files: new Map() };
  const cartella = (r) => [r.brandFolder, r.modelFolder, r.projectFolder].filter(Boolean).join('/') + (r.projectFolder ? '' : '/' + (r.subfolder || 'File'));
  const metti = (f) => {
    const id = 'drv' + (drive.files.size + 1);
    for (const v of drive.files.values()) if (v.dir === cartella(f) && v.name === f.name) v.trashed = true;
    drive.files.set(id, { fileId: id, dir: cartella(f), name: f.name, mime: f.mime, base64: f.base64, size: f.base64.length, modifiedTime: new Date().toISOString(), trashed: false });
    return id;
  };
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
      case 'uploadFile': return { ok: true, fileId: metti(r) };
      case 'uploadFilesBatch': return { ok: true, results: r.files.map((f) => ({ id: f.id, ok: true, fileId: metti(f) })) };
      case 'listProjectFiles': return { ok: true, found: true, files: [...drive.files.values()].filter((f) => f.dir === cartella(r) && !f.trashed).map(({ fileId, name, size, mime, modifiedTime }) => ({ fileId, name, size, mime, modifiedTime })) };
      case 'downloadFile': { // come DriveApp.getFileById: legge anche dal cestino
        const f = drive.files.get(r.fileId);
        return f ? { ok: true, fileId: f.fileId, mime: f.mime, base64: f.base64 } : { ok: false, error: 'File non trovato su Drive.' };
      }
      case 'deleteFiles': {
        let n = 0;
        for (const x of r.files || []) { const f = drive.files.get(x.fileId); if (f && !f.trashed) { f.trashed = true; n++; } }
        return { ok: true, trashedCount: n };
      }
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

module.exports = { APP_DIR, BRIDGE_URL, FOLDER_URL, startServer, waitFor, unlock, sleep, createFakeBridge, PASSWORD, IMPRONTA };
