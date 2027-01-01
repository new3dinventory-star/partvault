#!/usr/bin/env node
/*
 * PartVault Studio v11.7 — l'app è privata e senza password non si entra: dispositivo nuovo o svuotato, codice QR per rientrare,
 * telefoni rimasti al PIN, password che valeva su un dispositivo solo.
 *
 * Esecuzione:  node tests/e2e_ingresso.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { creaBridge, SECRET } = require('./bridge_vero.js');

const PWD = 'Trapano-Blu-77';
const PRIMA = 'const TEAM_CONFIG = { prima: true };'; // il titolare che mette in piedi un sito nuovo
const TEL = { width: 390, height: 844 };
const log = [];
let failures = 0;
function check(cond, msg) { log.push(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; }

(async () => {
  const server = await H.startServer();
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.PV_CHROME || process.env.CHROME_BIN || undefined, headless: !process.env.PV_HEADED, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errori = [];
  let aperti = [];
  const pausa = (p, ms) => p.waitForTimeout(ms);
  const pronta = async (p) => { await p.waitForFunction(() => document.body.dataset.pvAppReady === '1', null, { timeout: 20000 }); await pausa(p, 300); };
  async function dispositivo({ bridge, tel = false, config = null, da = url } = {}) {
    const ctx = await browser.newContext({ locale: 'it-IT', serviceWorkers: 'block', viewport: tel ? TEL : { width: 1280, height: 860 }, hasTouch: tel, isMobile: tel, permissions: ['camera', 'clipboard-read', 'clipboard-write'] });
    aperti.push(ctx);
    if (bridge) await bridge.attacca(ctx, H.BRIDGE_URL);
    if (config) await ctx.route('**/team_config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errori.push(e.message));
    await p.goto(da);
    await pronta(p);
    return p;
  }
  async function section(nome, fn) {
    if (process.argv[2] && !nome.toLowerCase().includes(process.argv[2].toLowerCase())) return;
    log.push(`\n${nome}`);
    try { await fn(); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n').slice(0, 2).join(' ')); }
    for (const c of aperti) await c.close().catch(() => {});
    aperti = [];
  }
  const st = (p) => p.evaluate(() => {
    const v = (id) => { const x = document.getElementById(id); return !!x && !x.classList.contains('hidden'); };
    const t = (id) => document.getElementById(id).textContent;
    return { chiuso: v('lock-screen'), porta: v('lock-porta'), titolo: t('lock-title'), testo: t('lock-subtitle'), campo: document.getElementById('lock-pwd-input').placeholder, pwd: v('pwd-modal'), dentro: [...document.querySelectorAll('.app-shell')].every((x) => x.inert) };
  });
  const crea = async (p, pwd = PWD) => { await p.fill('#pwd-nuova', pwd); await p.fill('#pwd-ripeti', pwd); await p.click('#pwd-salva'); await p.waitForFunction(() => document.getElementById('pwd-modal').classList.contains('hidden') || document.getElementById('pwd-errore').textContent, null, { timeout: 15000 }); await pausa(p, 400); await p.evaluate(() => { const r = document.getElementById('rec-modal'); if (!r.classList.contains('hidden')) document.getElementById('rec-dopo').click(); }); };
  const scrivi = async (p, pwd) => { await p.fill('#lock-pwd-input', pwd); await p.click('#lock-sblocca'); await p.waitForFunction(() => document.getElementById('lock-screen').classList.contains('hidden') || !document.getElementById('lock-porta').classList.contains('hidden') || document.getElementById('lock-error').textContent, null, { timeout: 15000 }); await pausa(p, 300); };
  const imp = (p, k) => p.evaluate((x) => PVApp.state.settings[x], k);
  const collega = (p, chiave = SECRET) => p.evaluate(async ([k, f, w]) => { Object.assign(PVApp.state.settings, { driveFolderUrl: f, bridgeUrl: w, bridgeSecret: k, syncEngine: 'bridge', syncMedia: 'none' }); await Platform.setStorage('settings', PVApp.state.settings); }, [chiave, H.FOLDER_URL, H.BRIDGE_URL]);
  // Il PC dell'officina: collegato, con un progetto e la password del team
  async function officina(bridge) {
    const pc = await dispositivo({ bridge });
    await collega(pc);
    await pc.reload();
    await pronta(pc);
    await crea(pc);
    await pc.evaluate(async () => { const t = new Date().toISOString(); await PartDB.savePartsBatch([{ id: 'PRV-AAA-001', name: 'Boccola', createdAt: t, updatedAt: t }]); await window.PVInterno.reloadData(); await PVApp.syncNow({ silent: true }); });
    await H.waitFor(() => bridge.catalogo() && bridge.catalogo().parts.length === 1, { what: 'catalogo su Drive' });
    return pc;
  }

  await section('1. Un dispositivo vuoto non fa entrare', async () => {
    const e = await dispositivo();
    let s = await st(e);
    check(s.chiuso && s.porta && s.dentro && /App privata/.test(s.titolo), 'chi trova l\'indirizzo vede che è un\'app privata, e non ci entra');
    check(!await e.isVisible('#porta-nuovo') && !await e.isVisible('#porta-indietro') && !/Comincio da zero/.test(await e.innerText('#lock-screen')), 'non può cominciare un archivio suo');
    await e.keyboard.press('Escape');
    await pausa(e, 150);
    check((await st(e)).porta && !await e.isVisible('#porta-nuovo'), 'nemmeno con Esc');

    const p = await dispositivo({ config: PRIMA });
    s = await st(p);
    check(s.porta && await p.isVisible('#porta-nuovo'), 'solo chi ha in mano il sito può farlo partire, con { prima: true }');
    await p.click('#porta-nuovo');
    await pausa(p, 300);
    s = await st(p);
    check(s.pwd && s.chiuso && await p.textContent('#pwd-dopo') === 'Indietro' && await p.evaluate(() => !document.getElementById('pwd-modal').inert), 'da zero si crea la password: non si può rimandare');
    await p.keyboard.press('Escape');
    await pausa(p, 200);
    s = await st(p);
    check(!s.pwd && s.porta, 'Esc torna alla scelta, non dentro l\'app');
    await p.reload();
    await pronta(p);
    check((await st(p)).porta, 'e nemmeno ricaricando');
    await p.click('#porta-nuovo');
    await crea(p);
    s = await st(p);
    check(!s.chiuso && !s.dentro && await imp(p, 'pwd'), 'creata la password si è dentro');
    await p.evaluate(() => window.PVAccesso.blocca());
    await p.reload();
    await pronta(p);
    s = await st(p);
    check(s.chiuso && !s.porta && s.campo === 'Password', 'e da allora la chiede');
  });

  await section('2. Rientrare con il codice', async () => {
    const b = creaBridge();
    const pc = await officina(b);
    await pc.evaluate(() => { PVApp.switchView('settings'); PVApp.impostazioni.apri('accesso'); });
    await pausa(pc, 400);
    await pc.click('#btn-aggiungi-dispositivo');
    await pausa(pc, 300);
    await pc.click('#btn-disp-link');
    const link = await pc.evaluate(() => navigator.clipboard.readText());
    await pc.click('#btn-disp-codice');
    const codice = await pc.evaluate(() => navigator.clipboard.readText());
    check(link === `${url}#invite=${codice}` && /^PVTEAM-2-/.test(codice), `il link porta il codice (${link.length} caratteri)`);
    check(!link.includes(SECRET) && !link.includes(await imp(pc, 'bridgeSecret')) && !/[a-f0-9]{32}/.test(link), 'senza chiavi e senza password');
    // il QR che si vede è proprio quel link, letto dal lettore che l'app usa su iPhone
    const letto = await pc.evaluate(async () => {
      await window.PVLazy.load(['qr_decoder.js']);
      const svg = new XMLSerializer().serializeToString(document.querySelector('#disp-qr svg'));
      const i = new Image();
      i.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
      await i.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 420;
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 420, 420); x.drawImage(i, 20, 20, 380, 380);
      return window.QRCodeDecoder.decode(x.getImageData(0, 0, 420, 420).data, 420, 420);
    });
    check(letto === link, 'e il QR si legge');

    const t = await dispositivo({ bridge: b, tel: true });
    await t.fill('#porta-codice', 'ciao');
    await t.tap('#porta-vai');
    await pausa(t, 200);
    check(/non è un codice/.test(await t.textContent('#porta-errore')), 'un codice qualsiasi lo dice');
    // la fotocamera legge il QR: qui al posto dell'immagine c'è quello del PC
    await t.evaluate((x) => { window.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code']; } async detect() { return [{ rawValue: window.__inquadra || '' }]; } }; window.__link = x; }, link);
    await t.tap('#porta-inquadra');
    await pausa(t, 800);
    check(await t.isVisible('#porta-video'), 'la fotocamera si apre');
    await t.evaluate(() => { window.__inquadra = 'https://altro.it'; });
    await pausa(t, 500);
    check(/Questo non è il codice/.test(await t.textContent('#porta-errore')), 'un altro QR non va bene');
    await t.evaluate(() => { window.__traccia = document.getElementById('porta-video').srcObject.getTracks()[0]; window.__inquadra = window.__link; });
    await H.waitFor(async () => !(await st(t)).porta, { what: 'codice letto' });
    let s = await st(t);
    check(s.chiuso && s.campo === 'Password' && /password del team/.test(s.testo) && await t.evaluate(() => window.__traccia.readyState === 'ended'), 'letto il codice la fotocamera si spegne e si chiede la password del team');
    await scrivi(t, 'sbagliata-9');
    check((await st(t)).chiuso && /errata/.test(await t.textContent('#lock-error')), 'quella sbagliata non passa');
    await t.tap('#lock-cancel-btn');
    await pausa(t, 300);
    s = await st(t);
    check(s.porta && !await imp(t, 'bridgeUrl'), 'annullando si torna alla porta, non nell\'app');
    await t.fill('#porta-codice', link);
    await t.tap('#porta-vai');
    await pausa(t, 300);
    await scrivi(t, PWD);
    await H.waitFor(() => t.evaluate(() => PVApp.state.parts.length === 1), { what: 'dati sul telefono' });
    check(!(await st(t)).chiuso && /^pvd1/.test(await imp(t, 'bridgeSecret')) && b.dispositivi().length === 2, 'con quella giusta si entra, arrivano i dati e il telefono ha una chiave sua');

    const l = await dispositivo({ bridge: b, tel: true, da: link });
    s = await st(l);
    check(s.chiuso && !s.porta && s.campo === 'Password' && !/invite/.test(l.url()), 'aprendo il link si arriva subito alla password');
    // i codici di prima valgono ancora
    const vecchio = await pc.evaluate(() => DriveSync.encodeTeamInvite(PVApp.state.settings));
    const v = await dispositivo({ bridge: b });
    await v.fill('#porta-codice', vecchio);
    await v.click('#porta-vai');
    await pausa(v, 300);
    check(!(await st(v)).porta && await imp(v, 'bridgeUrl') === H.BRIDGE_URL, 'un codice PVTEAM-1 funziona come prima');
  });

  await section('3. Il sito sa di che team è', async () => {
    const b = creaBridge();
    const pc = await officina(b);
    await pc.evaluate(() => { PVApp.switchView('settings'); PVApp.impostazioni.apri('accesso'); });
    await pausa(pc, 400);
    check(/non sa ancora di chi è/.test(await pc.textContent('#sito-stato')) && await pc.evaluate(() => document.getElementById('sito-stato').classList.contains('acc-manca')), 'senza team_config.js la pagina Accesso lo dice');
    const config = await pc.evaluate(() => DriveSync.generateTeamConfigSource(PVApp.state.settings));
    const t = await dispositivo({ bridge: b, tel: true, config });
    let s = await st(t);
    check(s.chiuso && !s.porta && s.campo === 'Password', 'con il file, a cache vuota si chiede subito la password del team');
    await scrivi(t, PWD);
    await H.waitFor(() => t.evaluate(() => PVApp.state.parts.length === 1), { what: 'dati' });
    await t.evaluate(() => { PVApp.switchView('settings'); PVApp.impostazioni.apri('accesso'); });
    check(/chiuso sul tuo archivio/.test(await t.textContent('#sito-stato')), 'e la pagina Accesso dice che è chiuso');
    // si svuota il browser, per davvero
    await t.evaluate(async () => { localStorage.clear(); sessionStorage.clear(); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); });
    await t.reload();
    await pronta(t);
    s = await st(t);
    check(s.chiuso && !s.porta && s.campo === 'Password' && await t.evaluate(() => PVApp.state.parts.length === 0), 'svuotando la cache non si entra: serve la password');
    check(!await t.isVisible('#porta-nuovo') && await t.isVisible('#lock-codice'), 'resta la strada del codice, per quando l\'indirizzo sul sito è vecchio');
    await t.tap('#lock-codice');
    await pausa(t, 200);
    const altro = 'PVTEAM-2-1UnAltraCartellaDiDriveQualsiasi.AKfycbxDiUnAltroScriptQualsiasi000';
    await t.fill('#porta-codice', altro);
    await t.tap('#porta-vai');
    await pausa(t, 200);
    check(/di un altro archivio/.test(await t.textContent('#porta-errore')) && await imp(t, 'bridgeUrl') === H.BRIDGE_URL, 'ma solo di questo archivio: chi ha un suo script non può usare l\'app per sé');
    await t.tap('#porta-indietro');
    await pausa(t, 200);
    check((await st(t)).campo === 'Password' && !(await st(t)).porta, 'e si torna alla password');
    await t.tap('#lock-codice');
    await t.fill('#porta-codice', await pc.evaluate(() => DriveSync.codiceBreve(PVApp.state.settings)));
    await t.tap('#porta-vai');
    await pausa(t, 300);
    await scrivi(t, PWD);
    check(!(await st(t)).chiuso, 'con il codice giusto si entra');
  });

  await section('4. Un telefono rimasto al PIN', async () => {
    const b = creaBridge();
    await officina(b);
    const conPin = async (extra) => {
      const t = await dispositivo({ bridge: b, tel: true });
      await t.evaluate(async (x) => { Object.assign(PVApp.state.settings, x, { pinHash: await Platform.sha256('4821'), pwd: null }); await Platform.setStorage('settings', PVApp.state.settings); localStorage.removeItem('pv_accesso_v1'); }, extra);
      await t.reload();
      await pronta(t);
      return t;
    };
    const t = await conPin({ driveFolderUrl: H.FOLDER_URL, bridgeUrl: H.BRIDGE_URL, bridgeSecret: SECRET, syncMedia: 'none' });
    await H.waitFor(async () => /ha una password/.test((await st(t)).testo), { what: 'risposta dello script' });
    let s = await st(t);
    check(s.campo === 'Password', `collegato: chiede la password del team, non il PIN (${s.campo})`);
    await scrivi(t, '4821');
    check((await st(t)).chiuso, 'il PIN di prima non fa entrare');
    await scrivi(t, PWD);
    check(!(await st(t)).chiuso && !await imp(t, 'pinHash') && !!await imp(t, 'pwd'), 'la password sì, e il PIN sparisce');

    const u = await conPin({ driveFolderUrl: '', bridgeUrl: '', bridgeSecret: '' });
    s = await st(u);
    check(s.campo === 'PIN' && /non è collegato al team/.test(s.testo), 'mai collegato: spiega perché vuole ancora il PIN');
    await scrivi(u, '4821');
    s = await st(u);
    check(s.chiuso && s.porta, 'dopo il PIN serve comunque una password: nuova o quella del team');
  });

  await section('5. Una password che conosceva solo il PC', async () => {
    const b = creaBridge();
    const pc = await dispositivo({ bridge: b, config: PRIMA });
    await pc.click('#porta-nuovo');
    await crea(pc);
    await collega(pc);
    await pc.evaluate(() => { PVApp.switchView('settings'); PVApp.impostazioni.apri('accesso'); });
    await pausa(pc, 500);
    check(/solo su questo dispositivo/.test(await pc.textContent('#acc-stato')) && /Attiva per il team/.test(await pc.textContent('#btn-password')), 'la pagina Accesso dice che gli altri non la conoscono');
    await pc.evaluate(() => window.PVAccesso.blocca());
    await scrivi(pc, PWD);
    await H.waitFor(() => imp(pc, 'teamPwdAt'), { what: 'password del team' });
    check(/Attiva per tutto il team/.test(await pc.textContent('#acc-stato')), 'scrivendola una volta diventa quella di tutti');
    await pc.evaluate(() => PVApp.syncNow({ silent: true }));
    const t = await dispositivo({ bridge: b, tel: true });
    await t.fill('#porta-codice', await pc.evaluate(() => DriveSync.codiceBreve(PVApp.state.settings)));
    await t.tap('#porta-vai');
    await pausa(t, 300);
    await scrivi(t, PWD);
    check(!(await st(t)).chiuso, 'e sul telefono vale');
  });

  await section('6. Chi usava l\'app senza password', async () => {
    const b = creaBridge();
    const p = await dispositivo({ bridge: b });
    await p.evaluate(async () => { const t = new Date().toISOString(); await PartDB.savePartsBatch([{ id: 'PRV-AAA-001', name: 'Boccola', createdAt: t, updatedAt: t }]); });
    await p.reload();
    await pronta(p);
    let s = await st(p);
    check(s.porta && /Manca la password/.test(s.titolo) && /Crea la password/.test(await p.textContent('#porta-nuovo')), 'con dei dati sul dispositivo spiega che ne serve una');
    await collega(p);
    await p.reload();
    await pronta(p);
    s = await st(p);
    check(s.pwd && !await p.isVisible('#pwd-dopo'), 'collegato a Drive può solo crearla');
    await p.keyboard.press('Escape');
    await pausa(p, 150);
    check((await st(p)).pwd, 'e non si scappa con Esc');
    await crea(p);
    check(!(await st(p)).chiuso && !!await imp(p, 'teamPwdAt') && await p.evaluate(() => PVApp.state.parts.length === 1), 'creata, vale per il team e i dati sono ancora lì');
    // un secondo dispositivo collegato e senza password non ne crea un\'altra: gli si chiede quella del team
    const q = await dispositivo({ bridge: b });
    await collega(q);
    await q.reload();
    await pronta(q);
    await H.waitFor(async () => !(await st(q)).porta, { what: 'password del team riconosciuta' });
    s = await st(q);
    check(s.chiuso && !s.pwd && s.campo === 'Password', 'un altro dispositivo collegato e senza password scrive quella del team');
  });

  await section('7. Il Titolare sa se il sito è ancora aperto', async () => {
    const nome = `http://officina.test:${server.address().port}/`;
    const b2 = await chromium.launch({ executablePath: process.env.PV_CHROME || process.env.CHROME_BIN || undefined, args: ['--no-sandbox', '--host-resolver-rules=MAP officina.test 127.0.0.1', `--unsafely-treat-insecure-origin-as-secure=${nome.slice(0, -1)}`] });
    const b = creaBridge();
    const chiave = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const ctx = await b2.newContext({ locale: 'it-IT', serviceWorkers: 'block', viewport: { width: 1280, height: 860 }, acceptDownloads: true });
    await b.attacca(ctx, H.BRIDGE_URL);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errori.push(e.message));
    await p.goto(nome);
    await pronta(p);
    await collega(p, chiave);
    await p.reload();
    await pronta(p);
    await crea(p);
    await H.waitFor(() => imp(p, 'teamPwdAt'), { what: 'password del team' });
    await p.evaluate(() => { PVApp.switchView('dashboard'); PVApp.notify(); });
    await pausa(p, 400);
    check(/Chiudi il sito/.test(await p.textContent('#view-dashboard')), 'la Dashboard glielo dice finché non lo sistema');
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-go="sito"]')]);
    const testo = require('fs').readFileSync(await d.path(), 'utf8');
    check(d.suggestedFilename() === 'team_config.js' && /enabled": true/.test(testo) && !testo.includes(chiave) && !/prima/.test(testo), 'e gli dà il file da caricare');
    await ctx.route('**/team_config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: testo }));
    await p.reload();
    await pronta(p);
    await pausa(p, 300);
    check(!/Chiudi il sito/.test(await p.textContent('#view-dashboard')), 'caricato il file l\'avviso sparisce');
    await ctx.route('**/team_config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
    await p.evaluate(async () => { PVApp.state.settings.ruolo = 'collaboratore'; await window.PVInterno.saveSettings(); PVApp.notify(); });
    check(!/Chiudi il sito/.test(await p.textContent('#view-dashboard')), 'un Collaboratore non lo vede');
    check(/noindex/.test(await p.getAttribute('meta[name="robots"]', 'content')), 'e i motori di ricerca non devono elencarlo');
    await b2.close();
  });

  check(!errori.length, 'nessun errore JavaScript ' + errori.slice(0, 3).join(' | '));
  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('  ✓')).length}/${log.filter((l) => /^ {2}[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.log(log.join('\n')); console.error(err); process.exit(1); });
