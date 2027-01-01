#!/usr/bin/env node
/*
 * PartVault Studio v11.0.0 — progetti eliminati, ruoli, freno e dispositivo scollegato, con lo script Google vero
 *
 * Esecuzione:  node tests/e2e_archivio.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { openApp } = require('./archivio_prova.js');
const { creaBridge, SECRET } = require('./bridge_vero.js');

const log = [];
let failures = 0;
let browser;
let baseUrl;
const PWD = 'boccola verde 12';
function check(cond, msg) { log.push(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; }
async function section(name, fn) {
  if (process.argv[2] && !name.toLowerCase().includes(process.argv[2].toLowerCase())) return;
  log.push(`\n${name}`);
  const aperte = [];
  const apri = async (opts) => { const x = await openApp(browser, baseUrl, opts); x.page.ctx = x.ctx; aperte.push(x); return x.page; };
  try { await fn(apri); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n').slice(0, 2).join(' ')); }
  const errs = aperte.flatMap((x) => x.page.errors);
  if (errs.length) check(false, 'errori JavaScript: ' + errs.slice(0, 3).join(' | '));
  for (const x of aperte) await x.ctx.close().catch(() => {});
}
const pausa = (p, ms) => p.waitForTimeout(ms);
const sync = async (p) => { await p.evaluate(() => PVApp.syncNow({ silent: true })); await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight), { what: 'fine sync' }); await pausa(p, 300); };
const senzaAuto = (p) => p.evaluate(() => { PVApp.state.settings.autoSyncEnabled = false; if (PVApp.state.autoPushTimer) { clearTimeout(PVApp.state.autoPushTimer); PVApp.state.autoPushTimer = null; } });
const conferma = async (p) => { await p.waitForSelector('#confirm-modal:not(.hidden)', { timeout: 5000 }); await p.click('#confirm-modal .modal-footer .btn:last-child'); await pausa(p, 400); };
const codici = (p) => p.evaluate(() => PVApp.state.parts.filter((x) => !x.deleted).map((x) => x.id).sort().join());
// elimina e salta i 7 secondi di ripensamento
const elimina = async (p, id) => {
  p.evaluate((x) => window.PVInterno.deletePartById(x), id).catch(() => {});
  await conferma(p);
  await p.evaluate(async (x) => { const r = await PartDB.getPart(x); delete r.undoPendingUntil; await PartDB.savePart(r); }, id);
};
const conPassword = (b, capo) => b.chiama({ action: 'setTeamPassword', secret: capo, newAuthKey: require('crypto').pbkdf2Sync(PWD, 'partvault-team:' + b.CARTELLA, 600000, 32, 'sha256').toString('hex') });
const giu = async (p, b, secret) => { await b.attacca(p.ctx, H.BRIDGE_URL); await p.evaluate(async (s) => { Object.assign(PVApp.state.settings, { bridgeSecret: s }); await Platform.setStorage('settings', PVApp.state.settings); const r = await DriveSync.getBridgeInfo(PVApp.state.settings, { force: true }); PVApp.state.settings.teamPwdAt = r.passwordAt || ''; }, secret); }; // la password del team l'ha già scritta

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. Eliminare e ripristinare con Drive', async (apri) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const p = await apri({ bridge: H.createFakeBridge() });
    await senzaAuto(p);
    await giu(p, b, capo);
    // un file 3D che esiste solo qui
    await p.evaluate(async () => {
      PVApp.state.settings.syncMedia = 'none';
      const blob = new Blob(['solid prova'], { type: 'model/stl' });
      await PartDB.saveFilesBatch([{ id: 'stl1', partId: 'PAN-MON-001', kind: 'attachment', name: 'boccola.stl', mime: 'model/stl', size: 11, blob, driveFileId: null }]);
      const x = await PartDB.getPart('PAN-MON-001');
      x.attachments = [{ id: 'stl1', name: 'boccola.stl', mime: 'model/stl', size: 11 }];
      await PartDB.savePart(x);
      await window.PVInterno.reloadData();
    });
    await sync(p);
    const prima = await codici(p);
    await elimina(p, 'PAN-MON-001');
    await sync(p);
    const arch = b.percorsi().filter((x) => x.startsWith('Progetti eliminati/'));
    check(!(await codici(p)).includes('PAN-MON-001') && arch.some((x) => x.endsWith('/boccola.stl')) && arch.some((x) => x.endsWith('/scheda.json')), `il file che c'era solo qui è salito in archivio (${arch.join(', ')})`);
    check(!b.cestino().includes('boccola.stl'), 'niente nel cestino');
    check(await p.evaluate(async () => !(await PartDB.getFile('stl1'))), 'e il dispositivo si è alleggerito');
    await p.evaluate(() => window.PVInterno.apriEliminati());
    await p.waitForSelector('.elim-riga', { timeout: 5000 });
    check(/Boccola.*PAN-MON-001, Panatta Monolith, 2 file.*Eliminato il/.test((await p.textContent('.elim-riga')).replace(/\s+/g, ' ')), `l'elenco (${(await p.innerText('.elim-riga')).replace(/\s+/g, ' ')})`);
    await p.click('.elim-riga .btn-primary');
    await H.waitFor(() => p.evaluate(() => document.querySelectorAll('.elim-riga').length === 0), { what: 'ripristino' });
    await pausa(p, 400);
    check(await codici(p) === prima && b.percorsi().some((x) => x.startsWith('Progetti/Panatta/Monolith/PAN-MON-001') && x.endsWith('boccola.stl')), 'ripristinato: scheda e cartella al loro posto');
    await sync(p);
    const testo = await p.evaluate(async () => { const x = await PartDB.getPart('PAN-MON-001'); return (await DriveSync.leggiFileDrive(PVApp.state.settings, x.attachments[0].driveFileId)).text(); });
    check(testo === 'solid prova' && b.catalogo().parts.find((x) => x.id === 'PAN-MON-001').deleted === false, 'il file 3D si apre ancora ed è tornato anche nel catalogo');
    // elimina e ci ripensa
    p.evaluate(() => window.PVInterno.deletePartById('PAN-MON-002')).catch(() => {});
    await conferma(p);
    await p.evaluate(() => [...document.querySelectorAll('.toast-action-btn')].pop().click());
    await pausa(p, 400);
    await sync(p);
    check(await codici(p) === prima && !b.percorsi().some((x) => /eliminati.*002/.test(x)), '"Annulla" entro 7 secondi non lascia tracce');
  });

  await section('2. Cambiare codice a un progetto con i file solo su Drive', async (apri) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const id = b.chiama({ action: 'uploadFile', secret: capo, brandFolder: 'Panatta', modelFolder: 'Monolith', projectFolder: 'PAN-MON-001_Boccola', name: 'boccola.stl', base64: Buffer.from('solid prova').toString('base64'), meta: { partId: 'PAN-MON-001', itemId: 'stl1' } }).fileId;
    const p = await apri({ bridge: H.createFakeBridge() });
    await senzaAuto(p);
    await giu(p, b, capo);
    await p.evaluate(async (fid) => {
      PVApp.state.settings.syncMedia = 'none';
      const x = await PartDB.getPart('PAN-MON-001');
      x.attachments = [{ id: 'stl1', name: 'boccola.stl', mime: 'model/stl', size: 11, driveFileId: fid }];
      await PartDB.savePart(x);
      const y = Object.assign({}, x, { id: 'MAT-ULT-009', brand: 'Matrix', model: 'Ultra', updatedAt: new Date().toISOString() });
      Object.assign(x, { deleted: true, movedTo: 'MAT-ULT-009', driveCleaned: false, updatedAt: new Date().toISOString() });
      await PartDB.savePartsBatch([x, y]);
      PVApp.state.pendingDriveDeletions = [{ driveFileId: fid, name: 'boccola.stl', projectFolder: 'PAN-MON-001_Boccola', partId: 'PAN-MON-001' }];
      await window.PVInterno.reloadData();
    }, id);
    await sync(p);
    check(!b.cestino().includes('boccola.stl') && b.percorsi().some((x) => x.startsWith('Progetti/Matrix/Ultra/MAT-ULT-009') && x.endsWith('boccola.stl')), `il file segue il progetto invece di finire nel cestino (${b.percorsi().filter((x) => /stl/.test(x)).join()})`);
  });

  await section('2 bis. Il codice lo cambia un Collaboratore', async (apri) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const tab = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'Tablet' }).secret;
    conPassword(b, capo);
    b.chiama({ action: 'setDeviceRole', secret: capo, id: tab.split('.')[1], ruolo: 'collaboratore', authKey: require('crypto').pbkdf2Sync(PWD, 'partvault-team:' + b.CARTELLA, 600000, 32, 'sha256').toString('hex') });
    const id = b.chiama({ action: 'uploadFile', secret: capo, brandFolder: 'Panatta', modelFolder: 'Monolith', projectFolder: 'PAN-MON-001_Boccola', name: 'boccola.stl', base64: Buffer.from('solid prova').toString('base64'), meta: { partId: 'PAN-MON-001', itemId: 'stl1' } }).fileId;
    const p = await apri({ bridge: H.createFakeBridge() });
    await senzaAuto(p);
    await giu(p, b, tab);
    await p.evaluate(async (fid) => {
      PVApp.state.settings.syncMedia = 'none';
      const x = await PartDB.getPart('PAN-MON-001');
      x.attachments = [{ id: 'stl1', name: 'boccola.stl', mime: 'model/stl', size: 11, driveFileId: fid }];
      x.updatedAt = new Date().toISOString();
      await PartDB.savePart(x);
      await window.PVInterno.reloadData();
    }, id);
    await sync(p);
    // due cambi prima di sincronizzare
    for (const [da, a] of [['PAN-MON-001', 'PAN-MON-101'], ['PAN-MON-101', 'PAN-MON-201']]) {
      await p.evaluate((x) => window.PVInterno.openEditor(x), da);
      await p.waitForSelector('#editor-modal:not(.hidden)');
      await pausa(p, 400);
      await p.evaluate((x) => { const f = document.getElementById('f-id'); f.value = x; f.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('part-form').requestSubmit(); }, a);
      await H.waitFor(() => p.evaluate((x) => PVApp.state.parts.some((y) => y.id === x && !y.deleted), a), { what: a });
      await pausa(p, 500);
    }
    await sync(p);
    check(await p.evaluate(() => PVApp.state.settings.hasPendingSync === true), 'resta in sospeso: i file si spostano al giro dopo');
    await sync(p);
    const vivi = b.catalogo().parts.filter((x) => !x.deleted).map((x) => x.id);
    check(vivi.includes('PAN-MON-201') && !vivi.includes('PAN-MON-001') && !vivi.includes('PAN-MON-101'), `resta solo la scheda nuova (${vivi.join()})`);
    check(b.percorsi().some((x) => /\/PAN-MON-201_[^/]*\/boccola\.stl$/.test(x)) && !b.percorsi().some((x) => /^Progetti eliminati/.test(x)), `il file la segue, senza finti eliminati (${b.percorsi().filter((x) => /stl|eliminati/.test(x)).join()})`);
    const n = b.log.length;
    await sync(p);
    check(!b.log.slice(n).some((x) => x.action === 'deleteFiles') && await p.evaluate(() => !PVApp.state.settings.hasPendingSync), 'poi non ci riprova più');
  });

  await section('3. Collaboratore', async (apri) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    conPassword(b, capo);
    const tab = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'Tablet' }).secret;
    const p = await apri({ bridge: H.createFakeBridge() });
    await senzaAuto(p);
    await giu(p, b, capo);
    await sync(p);
    await p.view('settings');
    await p.click('#settings-tabs [data-settings-tab="accesso"]');
    await p.waitForSelector('#acc-lista .acc-ruolo', { timeout: 6000 });
    await p.evaluate(() => { const li = [...document.querySelectorAll('#acc-lista li')].find((x) => /Tablet/.test(x.textContent)); const s = li.querySelector('select'); s.value = 'collaboratore'; s.dispatchEvent(new Event('change')); });
    await p.waitForSelector('#pwd-modal:not(.hidden)');
    check(/non eliminare progetti/.test(await p.textContent('#pwd-testo')), 'spiega cosa cambia e chiede la password');
    await p.fill('#pwd-attuale', PWD);
    await p.click('#pwd-salva');
    await p.waitForSelector('#pwd-modal', { state: 'hidden', timeout: 15000 });
    await pausa(p, 500);
    check(b.chiama({ action: 'ping', secret: tab }).ruolo === 'collaboratore', 'il Tablet è Collaboratore');

    const q = await apri({ bridge: H.createFakeBridge() });
    await senzaAuto(q);
    await giu(q, b, tab);
    await sync(q);
    check(await q.evaluate(() => PVApp.state.settings.ruolo === 'collaboratore' && document.body.classList.contains('collaboratore') && document.getElementById('s-company').disabled && !document.getElementById('s-operator').disabled), 'il suo dispositivo lo sa: impostazioni comuni in sola lettura');
    await q.evaluate(() => window.PVInterno.deletePartById('PAN-MON-002'));
    check(!await q.isOpen('confirm-modal') && /002/.test(await codici(q)), 'eliminare non parte nemmeno');
    await q.evaluate(() => window.PVInterno.openEditor('PAN-MON-002'));
    await pausa(q, 500);
    check(await q.evaluate(() => getComputedStyle(document.getElementById('btn-delete-part')).display === 'none'), 'e il pulsante non c\'è');
    // se ci prova un'app vecchia, lo script rimette tutto
    await q.evaluate(async () => { const x = await PartDB.getPart('PAN-MON-002'); Object.assign(x, { deleted: true, driveCleaned: true, updatedAt: new Date().toISOString() }); await PartDB.savePart(x); });
    await sync(q);
    await pausa(q, 1200);
    await q.evaluate(() => { PVApp.state.settings.lastRemoteModifiedTime = ''; });
    await sync(q);
    check(/002/.test(await codici(q)) && !b.catalogo().parts.find((x) => x.id === 'PAN-MON-002').deleted, 'un progetto eliminato di forza torna da solo');
  });

  await section('4. Freno', async (apri) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    conPassword(b, capo);
    const p = await apri({ bridge: H.createFakeBridge(), edit: (d) => { for (let i = 10; i < 18; i++) d.parts.push(Object.assign({}, d.parts[0], { id: 'PAN-MON-0' + i, name: 'Pezzo ' + i, photos: [{ ...d.parts[0].photos[0], id: 'fx' + i }] })); } });
    await senzaAuto(p);
    await giu(p, b, capo);
    await sync(p);
    const via = () => p.evaluate(async () => { const l = (await PartDB.getAllParts(true)).filter((x) => /^PAN-MON-01/.test(x.id)).slice(0, 6); for (const x of l) Object.assign(x, { deleted: true, driveCleaned: false, updatedAt: new Date().toISOString() }); await PartDB.savePartsBatch(l); await window.PVInterno.reloadData(); });
    await via();
    await sync(p);
    check(await p.isOpen('freno-modal') && /toglie 6 progetti/.test(await p.textContent('#freno-testo')) && b.catalogo().parts.filter((x) => x.deleted).length === 0, 'sei progetti insieme: si ferma e chiede');
    await p.click('#freno-annulla');
    await pausa(p, 500);
    check((await codici(p)).split(',').filter((x) => /-01\d/.test(x)).length === 8, `"Rimettili" li riporta tutti (${await codici(p)}; ${await p.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.textContent).join('|'))})`);
    await sync(p);
    await via();
    await sync(p);
    await p.fill('#freno-password', 'sbagliata 99');
    await p.click('#freno-elimina');
    await pausa(p, 2500);
    check(await p.isOpen('freno-modal') && /errata/.test(await p.textContent('#freno-errore')) && !b.percorsi().some((x) => /^Progetti eliminati/.test(x)), 'con la password sbagliata non succede niente');
    await p.fill('#freno-password', PWD);
    await p.click('#freno-elimina');
    await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight && document.getElementById('freno-modal').classList.contains('hidden')), { what: 'conferma' });
    await pausa(p, 1500);
    check(b.catalogo().parts.filter((x) => x.deleted).length === 6 && b.chiama({ action: 'listArchive', secret: capo }).progetti.length === 6, 'con quella giusta li elimina, e sono in archivio');
  });

  await section('5. Dispositivo scollegato', async (apri) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    conPassword(b, capo);
    const tab = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'Tablet' }).secret;
    const p = await apri({ bridge: H.createFakeBridge() });
    await senzaAuto(p);
    await giu(p, b, tab);
    await sync(p);
    b.chiama({ action: 'revokeDevices', secret: capo, ids: [tab.split('.')[1]], authKey: require('crypto').pbkdf2Sync(PWD, 'partvault-team:' + b.CARTELLA, 600000, 32, 'sha256').toString('hex'), cancella: true });
    await Promise.all([p.waitForNavigation({ timeout: 8000 }), p.evaluate(() => { PVApp.syncNow({ silent: true }); })]);
    await p.waitForFunction(() => document.body.dataset.pvAppReady === '1', null, { timeout: 15000 });
    await pausa(p, 600);
    const s = await p.evaluate(async () => ({ parti: (await PartDB.getAllParts(true)).length, chiave: PVApp.state.settings.bridgeSecret, filamenti: PVApp.state.filaments.length, ordini: PVApp.state.printQueue.length, testo: document.body.innerText }));
    check(s.parti === 0 && !s.chiave && !s.filamenti && !s.ordini, `alla prima apertura con internet i dati spariscono (${s.parti} progetti, ${s.filamenti} bobine, ${s.ordini} ordini)`);
    check(/scollegato dal team/.test(s.testo), 'e lo dice');
  });

  await section('6. Senza Drive', async (apri) => {
    const p = await apri();
    await elimina(p, 'PAN-MON-001');
    await p.evaluate(() => window.PVInterno.apriEliminati());
    await p.waitForSelector('.elim-riga', { timeout: 5000 });
    await p.click('.elim-riga .btn-primary');
    await pausa(p, 600);
    check(/PAN-MON-001/.test(await codici(p)) && await p.stock('PAN-MON-001') === 5, 'anche senza Drive si ripristina, con le giacenze');
  });

  await section('7. La copia completa sul computer', async (apri) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const p = await apri({ bridge: H.createFakeBridge(), tauri: true });
    await senzaAuto(p);
    await giu(p, b, capo);
    await p.evaluate(async () => {
      const blob = new Blob(['solid prova'], { type: 'model/stl' });
      await PartDB.saveFilesBatch([{ id: 'stl1', partId: 'PAN-MON-001', kind: 'attachment', name: 'boccola.stl', mime: 'model/stl', size: 11, blob, driveFileId: null }]);
      const x = await PartDB.getPart('PAN-MON-001');
      x.attachments = [{ id: 'stl1', name: 'boccola.stl', mime: 'model/stl', size: 11 }];
      await PartDB.savePart(x);
      await window.PVInterno.reloadData();
    });
    const dischi = () => p.evaluate(() => [...window.__disco.keys()].sort());
    const e = await p.evaluate(() => PVCopiaPc.fai());
    const d = await dischi();
    check(!e.errore && d.some((x) => /^Progetti\/PAN-MON-001 [^/]+\/File 3D\/boccola\.stl$/.test(x)) && d.some((x) => /^Progetti\/PAN-MON-001 [^/]+\/scheda\.json$/.test(x)), 'ogni progetto ha la sua cartella con file e scheda' + (e.errore ? `: ${e.errore}` : ''));
    check(d.includes('Dati/Archivio.json') && d.includes('LEGGIMI.txt'), 'più tutto l\'archivio in un file');
    const segreti = await p.evaluate((k) => [...window.__disco.values()].some((x) => { try { return decodeURIComponent(escape(atob(x))).includes(k); } catch { return false; } }), capo);
    check(!segreti, 'la chiave del dispositivo non ci finisce');
    check((await p.evaluate(() => PVCopiaPc.fai())).nuovi === 0, 'la seconda volta non ricopia niente');
    // file sostituito e progetto eliminato: quello di prima resta
    await p.evaluate(async () => {
      const blob = new Blob(['solid prova nuova'], { type: 'model/stl' });
      await PartDB.saveFilesBatch([{ id: 'stl2', partId: 'PAN-MON-001', kind: 'attachment', name: 'boccola.stl', mime: 'model/stl', size: 17, blob, driveFileId: null }]);
      const x = await PartDB.getPart('PAN-MON-001');
      x.name = 'Nome nuovo';
      x.attachments = [{ id: 'stl2', name: 'boccola.stl', mime: 'model/stl', size: 17 }];
      x.updatedAt = new Date().toISOString();
      await PartDB.savePart(x);
      const y = await PartDB.getPart('PAN-MON-002');
      y.deleted = true;
      await PartDB.savePart(y);
      await window.PVInterno.reloadData();
    });
    await p.evaluate(() => PVCopiaPc.fai());
    const d2 = await dischi();
    check(d2.filter((x) => /PAN-MON-001.*boccola( \(2\))?\.stl$/.test(x)).length === 2 && new Set(d2.filter((x) => x.includes('PAN-MON-001')).map((x) => x.split('/')[1])).size === 1, 'un file sostituito si aggiunge accanto a quello di prima, nella stessa cartella');
    check(d.filter((x) => x.includes('PAN-MON-002')).length > 0 && d.filter((x) => x.includes('PAN-MON-002')).every((x) => d2.includes(x)), 'un progetto eliminato qui resta');
    // app reinstallata: l'indice non c'è più, i file sì
    await p.evaluate(() => PartDB.deleteCache('copia_pc_v1'));
    check((await p.evaluate(() => PVCopiaPc.fai())).nuovi === 0, 'reinstallata l\'app, riconosce i file che ci sono già');
    await p.evaluate(() => { window.__discoPieno = true; });
    check(/spazio/.test((await p.evaluate(() => PVCopiaPc.fai())).errore), 'se il disco è pieno lo dice');
    await p.evaluate(() => { PVApp.switchView('settings'); window.PVInterno.switchSettingsTab('copie'); });
    await pausa(p, 500);
    check(/si è fermata/.test(await p.textContent('#copia-pc-stato')) && await p.isVisible('#btn-copia-pc-apri'), 'e si vede nelle Impostazioni');
  });

  await browser.close();
  server.close();
  const tot = log.filter((l) => /^ {2}[✓✗]/.test(l)).length;
  console.log(log.join('\n'));
  console.log(`\n${tot - failures}/${tot} verifiche superate`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(log.join('\n')); console.error(err); process.exit(1); });
