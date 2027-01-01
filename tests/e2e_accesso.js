'use strict';
/*
 * PartVault Studio — accesso e tasto Indietro nel browser vero, con lo script Google vero (bridge_vero.js).
 * Password, ogni quanto chiederla, passaggio dal PIN, dispositivi del team, Vista Cliente, uscita involontaria.
 */
const { chromium } = require('playwright');
const crypto = require('crypto');
const H = require('./helpers.js');
const A = require('./archivio_prova.js');
const { creaBridge, SECRET } = require('./bridge_vero.js');

const PHONE = { width: 390, height: 844 };
const PWD = H.PASSWORD;
let ko = 0;
let n = 0;
const check = (c, t) => { n++; if (!c) ko++; console.log(`  ${c ? '✓' : '✗'} ${t}`); };
const aperto = (p, id) => p.evaluate((x) => !document.getElementById(x).classList.contains('hidden'), id);
const testo = (p, id) => p.evaluate((x) => document.getElementById(x).textContent, id);
const chiuso = (p) => aperto(p, 'lock-screen');
const imp = (p, k) => p.evaluate((x) => PVApp.state.settings[x], k);

(async () => {
  const server = await H.startServer();
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ headless: !process.env.PV_HEADED, args: ['--no-sandbox'], executablePath: process.env.PV_CHROME || undefined });
  const errori = [];

  // Un dispositivo: contesto a parte, con o senza script Google e team_config.js
  async function dispositivo({ viewport = { width: 1280, height: 860 }, bridge = null, config = null, prima = null } = {}) {
    const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', locale: 'it-IT', hasTouch: viewport === PHONE });
    if (bridge) await bridge.attacca(ctx, H.BRIDGE_URL);
    // senza team_config.js un dispositivo vuoto non può cominciare un archivio: qui lo fa il titolare (e2e_ingresso.js)
    await ctx.route('**/team_config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'const TEAM_CONFIG = ' + JSON.stringify(config || { prima: true }) + ';' }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errori.push(String(e.message || e)));
    await page.goto(url);
    await pronta(page);
    if (prima) { await page.evaluate((s) => Platform.setStorage('settings', s), prima); await page.goto(url + 'print.css'); await page.evaluate(() => localStorage.clear()); await page.goto(url); await pronta(page); }
    return page;
  }
  const pronta = async (p) => { await p.waitForFunction(() => document.body.dataset.pvAppReady === '1', null, { timeout: 20000 }); await p.waitForTimeout(250); };
  const ricarica = async (p) => { await p.reload(); await pronta(p); };
  // Chiudere l'app e riaprirla dopo un po' (minuti). La scheda nuova non eredita sessionStorage.
  const riapri = async (p, minuti = 0) => {
    const q = await p.context().newPage();
    q.on('pageerror', (e) => errori.push(String(e.message || e)));
    await p.close();
    await q.goto(url + 'print.css'); // stesso sito, senza avviare l'app
    await q.evaluate((m) => { const r = JSON.parse(localStorage.getItem('pv_accesso_v1')); if (r.t) r.t -= m * 60000; localStorage.setItem('pv_accesso_v1', JSON.stringify(r)); }, minuti);
    await q.goto(url);
    await pronta(q);
    return q;
  };
  const scrivi = async (p, pwd) => { await p.fill('#lock-pwd-input', pwd); await p.click('#lock-sblocca'); await p.waitForFunction(() => document.getElementById('lock-screen').classList.contains('hidden') || !document.getElementById('lock-porta').classList.contains('hidden') || document.getElementById('lock-error').textContent, null, { timeout: 15000 }); await p.waitForTimeout(200); };
  const porta = async (p) => await chiuso(p) && p.isVisible('#lock-porta'); // nessuna password: si entra solo creandola o con quella del team (e2e_ingresso.js)
  const daZero = async (p) => { await p.click('#porta-nuovo'); await p.waitForTimeout(200); };
  const crea = async (p, pwd, attuale) => {
    if (attuale) await p.fill('#pwd-attuale', attuale);
    await p.fill('#pwd-nuova', pwd);
    await p.fill('#pwd-ripeti', pwd);
    await p.click('#pwd-salva');
    await p.waitForFunction(() => document.getElementById('pwd-modal').classList.contains('hidden') || document.getElementById('pwd-errore').textContent, null, { timeout: 15000 });
    await p.waitForTimeout(200);
    await p.waitForTimeout(300);
    if (await aperto(p, 'rec-modal')) await p.click('#rec-dopo'); // il recupero ha la sua prova: e2e_credenziali.js
    p.esito = await p.evaluate(() => document.getElementById('pwd-errore').textContent + ' | ' + [...document.querySelectorAll('.toast')].map((x) => x.textContent).join(' | '));
  };

  console.log('1. Password su un dispositivo solo');
  {
    let p = await dispositivo();
    check(await porta(p), 'primo avvio: niente PIN 1234, e senza password non si entra');
    await daZero(p);
    for (const [prova, perche] of [['corta1', 'Servono almeno'], ['1234567890', 'Solo numeri'], ['password', 'troppo comune']]) {
      await crea(p, prova);
      check((await testo(p, 'pwd-errore')).includes(perche), `rifiuta "${prova}"`);
    }
    await p.fill('#pwd-nuova', PWD); await p.fill('#pwd-ripeti', 'diversa'); await p.click('#pwd-salva'); await p.waitForTimeout(200);
    check((await testo(p, 'pwd-errore')).includes('non coincidono'), 'le due password devono coincidere');
    await crea(p, PWD);
    check(!await aperto(p, 'pwd-modal'), 'creata');
    const salvate = JSON.stringify(await p.evaluate(() => Platform.getStorage('settings', null)));
    check(!salvate.includes(PWD) && /"giri":600000/.test(salvate), 'sul dispositivo resta solo l\'impronta');
    await p.waitForTimeout(300);
    p = await riapri(p);
    check(!await chiuso(p), 'riaperta subito dopo: non la chiede');
    p = await riapri(p, 9 * 60);
    check(await chiuso(p), 'riaperta dopo 9 ore: la chiede (8 ore di partenza)');
    await scrivi(p, 'sbagliata99');
    check(await chiuso(p) && await testo(p, 'lock-error') === 'Password errata.', 'password sbagliata');
    await scrivi(p, PWD + ' ');
    check(!await chiuso(p), 'quella giusta apre, anche con lo spazio messo dalla tastiera del telefono');

    console.log('2. Ogni quanto chiederla');
    await p.evaluate(() => { PVApp.switchView('settings'); document.querySelector('[data-settings-tab="accesso"]').click(); });
    await p.waitForTimeout(400);
    const scegli = async (v) => { await p.evaluate(() => { PVApp.switchView('settings'); document.querySelector('[data-settings-tab="accesso"]').click(); }); await p.waitForTimeout(350); await p.selectOption('#s-chiedi-password', v); await p.waitForTimeout(150); };
    await scegli('10080');
    p = await riapri(p, 6 * 1440);
    check(!await chiuso(p), '7 giorni: dopo 6 giorni non la chiede');
    p = await riapri(p, 8 * 1440);
    check(await chiuso(p), '7 giorni: dopo 8 sì');
    await scrivi(p, PWD);
    await scegli('-1');
    p = await riapri(p, 90 * 1440);
    check(!await chiuso(p), 'Mai: non la chiede più');
    await p.evaluate(() => document.getElementById('btn-lock-now').click());
    p = await riapri(p);
    check(await chiuso(p), 'ma se premi Blocca la chiede, anche riaprendo');
    await scrivi(p, PWD);
    await scegli('0');
    await ricarica(p);
    check(!await chiuso(p), 'A ogni apertura: ricaricare la pagina non conta');
    p = await riapri(p);
    check(await chiuso(p), 'A ogni apertura: riaprendo la chiede');
    await scrivi(p, PWD);
    await scegli('5');
    await p.evaluate(() => { const r = Date.now; Date.now = () => r() + 4 * 60000; document.dispatchEvent(new Event('visibilitychange')); });
    check(!await chiuso(p), '5 minuti: dopo 4 di pausa è ancora aperta');
    await p.evaluate(() => { const r = Date.now; Date.now = () => r() + 2 * 60000; document.dispatchEvent(new Event('visibilitychange')); });
    check(await chiuso(p), '5 minuti: dopo 6 di pausa si chiude da sola');

    console.log('3. Vista Cliente');
    p = await riapri(p);
    if (await chiuso(p)) await scrivi(p, PWD);
    await scegli('-1');
    await p.evaluate(() => document.getElementById('btn-showroom-enter').click());
    await p.waitForTimeout(400);
    p = await riapri(p);
    check(await chiuso(p), 'chiusa e riaperta in Vista Cliente: serve la password, anche con "Mai"');
    await scrivi(p, PWD);
    await p.evaluate(() => { document.getElementById('btn-showroom-enter').click(); });
    await p.waitForTimeout(300);
    await p.evaluate(() => PVApp.exitClientMode());
    await scrivi(p, 'cliente curioso');
    check(await chiuso(p) && await p.evaluate(() => PVApp.state.clientMode), 'uscire senza password non si può');
    await p.click('#lock-cancel-btn');
    check(!await chiuso(p) && await p.evaluate(() => PVApp.state.clientMode), 'Annulla resta in Vista Cliente');
    await p.evaluate(() => PVApp.exitClientMode());
    await scrivi(p, PWD);
    check(!await chiuso(p) && !await p.evaluate(() => PVApp.state.clientMode), 'con la password si torna in officina');
    await p.evaluate(() => document.getElementById('btn-lock-now').click());
    for (let i = 0; i < 5; i++) await scrivi(p, 'no no no ' + i);
    await scrivi(p, PWD);
    check(await chiuso(p) && (await testo(p, 'lock-error')).includes('Riprova tra'), 'dopo 5 errori si aspetta mezzo minuto');
    await p.click('#lock-dimenticata');
    check((await testo(p, 'lock-error')).includes('non si può recuperare'), 'password dimenticata senza Drive: lo dice chiaramente');
    await p.context().close();
  }

  console.log('4. Dal PIN della 9.7');
  {
    const pin = crypto.createHash('sha256').update('482915').digest('hex');
    let p = await dispositivo({ prima: { pinHash: pin, pinUpdatedAt: '2026-05-01T00:00:00Z', lockOnStartup: true, autoLockMinutes: 15 } });
    check(await chiuso(p) && /PIN di prima.*un'ultima volta/.test(await testo(p, 'lock-subtitle')), 'il vecchio PIN vale un\'ultima volta');
    check(await imp(p, 'chiediPassword') === 15, 'chi aveva il blocco dopo 15 minuti lo ritrova');
    await scrivi(p, '482915');
    check(await porta(p), 'poi ci vuole una password');
    await daZero(p);
    check((await testo(p, 'pwd-testo')).includes('Prende il posto del PIN'), 'che prende il posto del PIN');
    await crea(p, PWD);
    check(await imp(p, 'pinHash') === '' && !!await imp(p, 'pwd'), 'creata la password, il PIN sparisce');
    await p.evaluate(() => document.getElementById('btn-lock-now').click());
    await scrivi(p, '482915');
    check(await chiuso(p), 'il PIN non apre più');
    await p.context().close();
    p = await dispositivo({ prima: { pinHash: crypto.createHash('sha256').update('1234').digest('hex'), lockOnStartup: true, autoLockMinutes: 0 } });
    check(await porta(p), 'chi era rimasto a 1234: chiede subito una password vera');
    await p.context().close();
  }

  console.log('5. Team');
  {
    const b = creaBridge({ vincolata: false });
    const pc = await dispositivo({ bridge: b });
    await pc.evaluate(async ({ d, x }) => {
      Object.assign(PVApp.state.settings, x);
      localStorage.setItem('pv_device_label', 'PC Officina');
      await PartDB.savePartsBatch(d);
      await Platform.setStorage('settings', PVApp.state.settings);
    }, { d: A.seedData().parts, x: { driveFolderUrl: H.FOLDER_URL, bridgeUrl: H.BRIDGE_URL, bridgeSecret: SECRET, syncEngine: 'bridge', autoSyncEnabled: false, companyName: 'Officina Rossi' } });
    await ricarica(pc);
    await pc.waitForSelector('#pwd-modal:not(.hidden)');
    await crea(pc, PWD);
    await pc.evaluate(() => PVApp.syncNow({ silent: true }));
    await H.waitFor(async () => (await imp(pc, 'bridgeSecret')).startsWith('pvd1.') && !!b.catalogo(), { what: 'chiave propria' });
    check(b.dispositivi().length === 1, 'il PC usa una chiave sua, non più la SECRET_KEY');
    check(!!await imp(pc, 'teamPwdAt') && b.chiama({ action: 'ping', secret: SECRET }).teamPasswordSet, `la password creata sul PC vale per il team (${pc.esito})`);
    check(!JSON.stringify(b.log).includes(PWD) && !JSON.stringify(b.catalogo()).includes('"hash"'), 'la password non viaggia e non finisce sul catalogo');
    const invito = await pc.evaluate(() => DriveSync.encodeTeamInvite(PVApp.state.settings));
    check(await pc.evaluate((c) => DriveSync.decodeTeamInvite(c).bridgeSecret === '', invito), 'il codice invito non contiene chiavi');

    const src = await pc.evaluate(() => DriveSync.generateTeamConfigSource(PVApp.state.settings));
    const config = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
    check(!/pvd1|[a-f0-9]{64}/.test(src) && !src.includes(SECRET), 'team_config.js non contiene chiavi');
    let tab = await dispositivo({ bridge: b, config, viewport: PHONE });
    check(await chiuso(tab) && await testo(tab, 'lock-title') === 'Officina Rossi', 'dispositivo nuovo: chiede la password del team');
    await scrivi(tab, 'non la so 77');
    check(await chiuso(tab) && await testo(tab, 'lock-error') === 'Password errata.', 'sbagliata: non entra');
    await scrivi(tab, PWD);
    await H.waitFor(() => tab.evaluate(() => PVApp.parts().length === 4), { what: 'ricambi sul telefono' });
    check(b.dispositivi().length === 2, 'giusta: entra, riceve i 4 ricambi e una chiave sua');

    const tre = await dispositivo({ bridge: b });
    await daZero(tre);
    await crea(tre, 'password di casa 5'); // un dispositivo già in uso per conto suo
    await tre.evaluate((c) => { PVApp.switchView('settings'); document.getElementById('s-invite-code-input').value = c; document.getElementById('btn-apply-invite').click(); }, invito);
    await tre.waitForTimeout(500);
    check(await chiuso(tre) && !await porta(tre), 'con il codice invito: chiede la password');
    await tre.click('#lock-cancel-btn');
    await tre.waitForTimeout(300);
    check(!await chiuso(tre) && await imp(tre, 'bridgeUrl') === '', 'Annulla rimette tutto com\'era');
    await tre.context().close();

    // Scollegare il telefono dal PC
    await pc.evaluate(() => { PVApp.switchView('settings'); document.querySelector('[data-settings-tab="accesso"]').click(); });
    await pc.waitForSelector('#acc-lista li button');
    check((await testo(pc, 'acc-lista')).includes('PC Officina') && (await testo(pc, 'acc-lista')).includes('Questo dispositivo'), 'Impostazioni elenca i dispositivi collegati');
    await pc.click('#acc-lista li button');
    check(await pc.isChecked('#pwd-cancella'), 'scollegando si propone di cancellare anche i dati');
    await pc.uncheck('#pwd-cancella'); // la cancellazione è in e2e_archivio.js
    await pc.fill('#pwd-attuale', PWD);
    await pc.click('#pwd-salva');
    await H.waitFor(() => b.dispositivi().length === 1, { what: 'scollegato' });
    await tab.evaluate(() => PVApp.syncNow({ silent: true, checkMetaFirst: false }));
    await tab.waitForTimeout(500);
    check(await chiuso(tab) && await testo(tab, 'lock-title') === 'Dispositivo scollegato', 'il telefono scollegato si chiude alla prima sync');
    tab = await riapri(tab);
    check(await chiuso(tab), 'e resta chiuso anche riaprendo');
    await scrivi(tab, PWD);
    check(!await chiuso(tab), 'con la password rientra');

    // Password cambiata dal PC
    await pc.evaluate(() => document.getElementById('btn-password').click());
    await crea(pc, 'nuova parola 2027', PWD);
    check(!await aperto(pc, 'pwd-modal'), `password cambiata dal PC (${pc.esito})`);
    await H.waitFor(() => b.catalogo().studioSecurity && b.catalogo().studioSecurity.v === 2, { what: 'catalogo aggiornato' });
    await pc.evaluate(() => PVApp.syncNow({ silent: true, checkMetaFirst: false }));
    await tab.evaluate(() => PVApp.syncNow({ silent: true, checkMetaFirst: false }));
    await H.waitFor(async () => (await imp(tab, 'teamPwdRemoto')) !== (await imp(tab, 'teamPwdAt')), { what: 'telefono avvisato' });
    await tab.waitForTimeout(300);
    check(await chiuso(tab), 'il telefono, appena aperto, la chiede subito (chi sta lavorando: e2e_credenziali.js)');
    check((await testo(tab, 'lock-subtitle')).includes('è cambiata'), 'poi avvisa che la password è cambiata');
    await scrivi(tab, PWD);
    check(await chiuso(tab), 'quella vecchia non vale più');
    b.stato.giu = true;
    await scrivi(tab, PWD);
    check(!await chiuso(tab), 'senza rete invece sì: in officina non si resta fuori');
    b.stato.giu = false;
    await tab.evaluate(() => PVAccesso.blocca());
    await scrivi(tab, 'nuova parola 2027');
    check(!await chiuso(tab), 'quella nuova apre');

    // Dimenticata
    await tab.evaluate(() => PVAccesso.blocca());
    await tab.click('#lock-dimenticata');
    await scrivi(tab, 'chiave sbagliata');
    check(await chiuso(tab) && (await testo(tab, 'lock-error')).includes('non è la SECRET_KEY'), 'recupero: la SECRET_KEY sbagliata non apre');
    await scrivi(tab, SECRET);
    await tab.waitForTimeout(300);
    await crea(tab, 'terza parola 88');
    check(!await chiuso(tab) && !await aperto(tab, 'pwd-modal'), 'recupero: con la SECRET_KEY si mette una password nuova');
    await pc.evaluate(() => PVApp.syncNow({ silent: true, checkMetaFirst: false }));
    await pc.evaluate(() => PVAccesso.blocca());
    await scrivi(pc, 'terza parola 88');
    check(!await chiuso(pc), 'e vale anche sul PC');
    // Cambiata la SECRET_KEY: chi la usava ancora (un'app mai aggiornata) rientra con la password
    b.cambiaSecret('chiave-nuova-dello-script');
    await tab.evaluate(async (s) => { PVApp.state.settings.bridgeSecret = s; await PVApp.syncNow({ silent: true, checkMetaFirst: false }); }, SECRET);
    await H.waitFor(() => chiuso(tab), { what: 'chiave rifiutata' });
    check((await testo(tab, 'lock-subtitle')).includes('chiave nuova'), 'cambiata la SECRET_KEY: lo dice e chiede la password');
    await scrivi(tab, 'terza parola 88');
    check(!await chiuso(tab) && (await imp(tab, 'bridgeSecret')).startsWith('pvd1.'), 'chi la usava rientra con la password e riceve una chiave sua');
    const reg = await tab.evaluate(() => JSON.stringify(PVRegistro.elenco()));
    check(/Sincronizzazione/.test(reg) && !reg.includes(SECRET) && !/pvd1\.[a-f0-9]{12}/.test(reg), 'il registro dei problemi se lo ricorda, senza chiavi dentro');
    await pc.context().close();
    await tab.context().close();
  }

  console.log('6. Team ancora col PIN, script aggiornato');
  {
    const b = creaBridge();
    const pin = crypto.createHash('sha256').update('482915').digest('hex');
    b.scriviCatalogo({ parts: [], studioSecurity: { pinHash: pin, updatedAt: '2026-05-01T00:00:00.000Z' } });
    const p = await dispositivo({ bridge: b, config: { enabled: true, companyName: 'Rossi', driveFolderUrl: H.FOLDER_URL, bridgeUrl: H.BRIDGE_URL, bridgeSecret: '', autoSyncEnabled: false, syncMedia: 'cover' } });
    await scrivi(p, '482915');
    check(await chiuso(p) && await aperto(p, 'pwd-modal'), 'col PIN si arriva subito alla password da creare');
    await crea(p, PWD);
    check(!await chiuso(p), 'creata, si entra');
    check(!b.chiama({ action: 'unlockWithPin', pinHash: pin }).ok, 'da quel momento il PIN è spento per tutti');
    await p.context().close();
  }

  console.log('7. Tasto Indietro');
  for (const [nome, viewport] of [['telefono', PHONE], ['computer', { width: 1280, height: 860 }]]) {
    const { page: p, ctx } = await A.openApp(browser, url, { viewport });
    const vista = () => p.evaluate(() => PVApp.state.activeView);
    const dentro = () => p.url().startsWith(url);
    const indietro = async () => { await p.goBack({ waitUntil: 'commit' }).catch(() => {}); await p.waitForTimeout(450); };
    await p.view('catalog'); await p.view('queue');
    await indietro();
    check(dentro() && await vista() === 'catalog', `${nome}: da Ordini torna a Progetti`);
    await p.evaluate(() => document.querySelector('#catalog-grid .part-card .card-brand-row').click());
    await p.waitForTimeout(500);
    await p.evaluate(() => PVApp.newJobForPart('PAN-MON-001'));
    await p.waitForTimeout(500);
    await p.fill('#ord-client', 'a metà');
    await indietro();
    check(dentro() && await p.isOpen('confirm-modal') && await p.isOpen('ordine-modal'), `${nome}: ordine a metà, chiede prima di chiudere`);
    await indietro();
    check(!await p.isOpen('confirm-modal') && await p.isOpen('ordine-modal'), `${nome}: Indietro sulla domanda vuol dire no`);
    await p.evaluate(() => document.getElementById('ordine-modal').classList.add('hidden'));
    await p.waitForTimeout(400);
    if (nome === 'telefono') {
      await indietro();
      check(dentro() && await vista() === 'catalog' && await p.evaluate(() => document.getElementById('catalog-detail-panel').classList.contains('hidden')), `${nome}: poi chiude il pannello del progetto`);
    }
    await indietro();
    check(dentro() && await vista() === 'dashboard', `${nome}: poi la Dashboard`);
    await indietro();
    check(dentro() && (await p.toasts()).join().includes('Premi ancora Indietro'), `${nome}: dalla Dashboard avvisa e non esce`);
    await p.waitForTimeout(2700);
    await indietro();
    check(dentro(), `${nome}: passato qualche secondo, avvisa di nuovo`);
    await p.view('filaments');
    await indietro();
    check(dentro() && await vista() === 'dashboard', `${nome}: se dopo l'avviso si continua a lavorare, si riparte da capo`);
    await p.reload();
    await pronta(p);
    await indietro();
    check(dentro(), `${nome}: anche dopo aver ricaricato non esce al primo colpo`);
    await indietro();
    check(!dentro(), `${nome}: due volte di fila, esce`);
    await p.goto(url);
    await pronta(p);
    check(!await p.isOpen('lock-screen'), `${nome}: riaprendo si ritrova l'app`);
    errori.push(...p.errors);
    await ctx.close();
  }
  {
    const { page: p, ctx } = await A.openApp(browser, url, { viewport: PHONE });
    await p.evaluate(() => document.getElementById('btn-showroom-enter').click());
    await p.waitForTimeout(500);
    await p.goBack({ waitUntil: 'commit' }).catch(() => {});
    await p.waitForTimeout(400);
    check(p.url().startsWith(url) && await p.evaluate(() => PVApp.state.clientMode), 'in Vista Cliente non torna all\'officina e non esce');
    for (let i = 0; i < 12; i++) { await p.evaluate((v) => PVApp.switchView(v), ['catalog', 'queue'][i % 2]); }
    errori.push(...p.errors);
    await ctx.close();
  }

  console.log('8. Senza crypto.subtle');
  {
    const p = await dispositivo();
    const r = await p.evaluate(async () => {
      const sale = Uint8Array.from({ length: 16 }, (_, i) => i * 7);
      const out = [];
      for (const pw of ['boccola', 'perché no? È lunga ' + 'x'.repeat(30), 'a'.repeat(90)]) out.push(await PVAccesso.pbkdf2(pw, sale, 1500) === await PVAccesso.pbkdf2Js(new TextEncoder().encode(pw.normalize('NFKC')), sale, 1500));
      const t = performance.now();
      await PVAccesso.pbkdf2Js(new TextEncoder().encode('boccola'), sale, 600000);
      return { out, ms: Math.round(performance.now() - t) };
    });
    check(r.out.every(Boolean), `il calcolo di riserva dà lo stesso risultato (${r.ms} ms)`);
    await p.context().close();
  }

  console.log('9. Stampante con un certificato diverso (app desktop)');
  {
    const { page: p, ctx } = await A.openApp(browser, url, { tauri: true });
    const chiamate = await p.evaluate(() => { window.__fatte = []; const prima = window.__TAURI__.core.invoke; window.__TAURI__.core.invoke = async (c, a) => { window.__fatte.push(c); return prima(c, a); }; return 0; });
    const arriva = (certChanged) => p.evaluate((c) => window.__cb['bambu://telemetry']({ payload: { printerId: 'prn_bambu_x1c', name: 'X1C', connected: false, gcodeState: 'OFFLINE', statusText: 'Disconnessa', lastError: 'Certificato diverso', certChanged: c, amsTrays: [], hmsErrors: [] } }), certChanged);
    await arriva(true);
    await p.waitForTimeout(300);
    check(chiamate === 0 && await p.isOpen('confirm-modal') && (await testo(p, 'confirm-title')).includes('è proprio lei'), 'chiede se è proprio la tua stampante');
    await p.click('#confirm-cancel-btn');
    await arriva(true);
    await p.waitForTimeout(300);
    check(!await p.isOpen('confirm-modal') && !await p.evaluate(() => window.__fatte.includes('bambu_trust_certificate')), '"Non collegare": non si fida e non richiede di continuo');
    await p.evaluate(() => window.PVBambuBridge.reconnectPrinter('prn_bambu_x1c'));
    await arriva(true);
    await p.waitForTimeout(300);
    await p.click('#confirm-ok-btn');
    await p.waitForTimeout(200);
    check(await p.evaluate(() => window.__fatte.includes('bambu_trust_certificate')), 'Riconnetti fa tornare la domanda, e la conferma arriva alla parte desktop');
    errori.push(...p.errors);
    await ctx.close();
  }

  check(errori.length === 0, `nessun errore JavaScript${errori.length ? ': ' + errori.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
  server.close();
  console.log(`\n${n - ko}/${n} verifiche superate`);
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
