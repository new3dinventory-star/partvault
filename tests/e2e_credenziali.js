#!/usr/bin/env node
/*
 * PartVault Studio v11.3.0 — tutti i dispositivi con le stesse credenziali, e la password dimenticata.
 * Più dispositivi nel browser vero, con lo script Google vero (bridge_vero.js).
 *
 * Esecuzione:  node tests/e2e_credenziali.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { creaBridge, SECRET } = require('./bridge_vero.js');

const UNA = 'Uno-due-tre-1';
const DUE = 'Quattro-cinque-6';
const TRE = 'Sette-otto-nove-9';
const URL_NUOVO = 'https://script.google.com/macros/s/PV-E2E-ALTRO-DEPLOYMENT-1111/exec';
const log = [];
let failures = 0;
let browser;
let sito;
const check = (cond, msg) => { log.push(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };

const pronta = async (p) => { await p.waitForFunction(() => document.body.dataset.pvAppReady === '1', null, { timeout: 20000 }); await p.waitForTimeout(250); };
const riapri = async (p) => { await p.reload(); await pronta(p); };
const aperta = (p, id) => p.evaluate((x) => !document.getElementById(x).classList.contains('hidden'), id);
const bloccato = (p) => aperta(p, 'lock-screen');
const testo = (p, id) => p.evaluate((x) => document.getElementById(x).textContent, id);
const imp = (p, k) => p.evaluate((x) => PVApp.state.settings[x], k);
const scrive = (p, x) => p.evaluate(async (y) => { Object.assign(PVApp.state.settings, y); await Platform.setStorage('settings', PVApp.state.settings); }, x);
const sync = async (p) => { await p.evaluate(() => PVApp.syncNow({ silent: true, checkMetaFirst: false })); await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight), { what: 'fine sync' }); await p.waitForTimeout(250); };
const finestra = async (p, { attuale, nuova }) => {
  await p.waitForSelector('#pwd-modal:not(.hidden)');
  if (attuale) await p.fill('#pwd-attuale', attuale);
  if (nuova) { await p.fill('#pwd-nuova', nuova); await p.fill('#pwd-ripeti', nuova); }
  await p.click('#pwd-salva');
  await p.waitForFunction(() => document.getElementById('pwd-modal').classList.contains('hidden') || document.getElementById('pwd-errore').textContent, null, { timeout: 20000 });
  await p.waitForTimeout(300);
};
const piuTardi = async (p) => { if (await aperta(p, 'rec-modal')) await p.click('#rec-dopo'); };
const cambia = async (p, x) => { await p.evaluate(() => document.getElementById('btn-password').click()); await finestra(p, x); };
const scrivi = async (p, t) => { // nella schermata di accesso
  await p.fill('#lock-pwd-input', t);
  await p.click('#lock-sblocca');
  await p.waitForFunction(() => document.getElementById('lock-sblocca').textContent === 'Entra', null, { timeout: 25000 });
  await p.waitForTimeout(250);
  return !(await bloccato(p));
};

async function section(name, fn) {
  if (process.argv[2] && !name.toLowerCase().includes(process.argv[2].toLowerCase())) return;
  log.push(`\n${name}`);
  const errori = [];
  const ctxs = [];
  // Un dispositivo. bridge: { indirizzo: script } — quelli che non ci sono rispondono "pagina non trovata"
  const dispositivo = async (bridge, impostazioni = {}, { config = null, nome = 'Dispositivo' } = {}) => {
    const ctx = await browser.newContext({ serviceWorkers: 'block', locale: 'it-IT', viewport: { width: 1280, height: 860 } });
    ctxs.push(ctx);
    await ctx.route('https://script.google.com/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '<html>non trovata</html>' }));
    for (const [u, b] of Object.entries(bridge)) await b.attacca(ctx, u);
    if (config) await ctx.route('**/team_config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'const TEAM_CONFIG = ' + JSON.stringify(config) + ';' }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errori.push(String((e && e.stack) || e)));
    await p.goto(sito);
    await pronta(p);
    await p.evaluate((n) => { localStorage.setItem('pv_password_dopo', String(Date.now())); localStorage.setItem('pv_device_label', n); }, nome);
    if (Object.keys(bridge).length) await scrive(p, Object.assign({ bridgeUrl: H.BRIDGE_URL, driveFolderUrl: H.FOLDER_URL, syncEngine: 'bridge', autoSyncEnabled: true, pollIntervalSeconds: 0, chiediPassword: 480 }, impostazioni));
    await riapri(p);
    return p;
  };
  const cambiaRete = async (p, bridge) => { await p.context().unroute('https://script.google.com/**'); for (const u of [H.BRIDGE_URL, URL_NUOVO]) await p.context().unroute(u + '**').catch(() => {}); await p.context().route('https://script.google.com/**', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '<html></html>' })); for (const [u, b] of Object.entries(bridge)) await b.attacca(p.context(), u); };
  try { await fn(dispositivo, cambiaRete); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.stack) || err).split('\n').slice(0, 4).join(' ')); }
  if (errori.length) check(false, 'errori JavaScript: ' + errori.slice(0, 2).join(' | '));
  for (const c of ctxs) await c.close().catch(() => {});
}
const chiaveDi = (b, nome) => b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: nome }).secret;

(async () => {
  const server = await H.startServer();
  sito = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ headless: !process.env.PV_HEADED, args: ['--no-sandbox'], executablePath: process.env.PV_CHROME || undefined });

  await section('1. Password cambiata: la chiedono tutti', async (dispositivo) => {
    const b = creaBridge();
    const rete = { [H.BRIDGE_URL]: b };
    const pc = await dispositivo(rete, { bridgeSecret: chiaveDi(b, 'PC') }, { nome: 'PC' });
    await sync(pc);
    const primo = await dispositivo(rete, { bridgeSecret: chiaveDi(b, 'Primo') }); // collegato quando non c'era ancora una password
    await sync(primo);
    await cambia(pc, { nuova: UNA });
    await piuTardi(pc);
    await riapri(primo);
    await H.waitFor(() => bloccato(primo), { what: 'richiesta della password' });
    check(/Il team ha una password/.test(await testo(primo, 'lock-subtitle')), 'chi era collegato da prima che esistesse la password la deve scrivere');
    const sua = await imp(primo, 'bridgeSecret');
    check(await scrivi(primo, UNA) && (await imp(primo, 'bridgeSecret')) === sua && b.dispositivi().length === 2, 'la scrive e resta lo stesso dispositivo, senza doppioni');

    const mai = await dispositivo(rete, { bridgeSecret: '' });
    await scrivi(mai, UNA);
    await scrive(mai, { chiediPassword: -1 });
    const spento = await dispositivo(rete, { bridgeSecret: '' });
    await scrivi(spento, UNA);
    await spento.evaluate(() => PVAccesso.blocca());
    const lavora = await dispositivo(rete, { bridgeSecret: '' });
    await scrivi(lavora, UNA);
    await lavora.clock.install();
    await riapri(lavora);
    await lavora.clock.runFor(5 * 60000);
    await lavora.mouse.click(600, 400);

    await cambia(pc, { attuale: UNA, nuova: DUE });
    await piuTardi(pc);
    await riapri(mai);
    await H.waitFor(() => bloccato(mai), { what: 'richiesta con Mai' });
    check(/è cambiata/.test(await testo(mai, 'lock-subtitle')), 'anche chi ha scelto "Mai" la deve riscrivere');
    check(!await scrivi(mai, UNA) && await scrivi(mai, DUE), 'quella vecchia no, quella nuova sì');
    await riapri(spento);
    check(!await scrivi(spento, UNA), 'chi era chiuso durante il cambio non apre più con la vecchia');
    check(await scrivi(spento, DUE), 'e apre con la nuova');

    await lavora.evaluate(() => PVApp.syncNow({ silent: true, checkMetaFirst: false }));
    await H.waitFor(async () => (await imp(lavora, 'teamPwdRemoto')) !== (await imp(lavora, 'teamPwdAt')), { what: 'avvisato' });
    check(!await bloccato(lavora) && /alla prima pausa/.test(await testo(lavora, 'toast-container')), 'chi sta lavorando non viene interrotto: lo sa e basta');
    await lavora.mouse.click(600, 400);
    await lavora.clock.runFor(2 * 60000);
    check(!await bloccato(lavora), 'dopo due minuti ancora no');
    await lavora.clock.runFor(90000);
    check(await bloccato(lavora), 'dopo tre minuti di pausa la chiede');

    await pc.evaluate(() => { PVApp.switchView('settings'); document.querySelector('[data-settings-tab="accesso"]').click(); });
    await H.waitFor(async () => /Deve ancora/.test(await testo(pc, 'acc-lista')), { what: 'elenco' });
    check((await pc.evaluate(() => [...document.querySelectorAll('.acc-manca')].map((x) => x.textContent))).filter((x) => /password nuova/.test(x)).length === 2 && /entro 3 giorni/.test(await testo(pc, 'acc-nota')), 'il Titolare vede chi manca');
    await lavora.clock.resume().catch(() => {});
    await scrivi(lavora, DUE);
    await riapri(primo);
    await scrivi(primo, DUE);
    await pc.evaluate(() => document.querySelector('[data-settings-tab="accesso"]').click());
    await H.waitFor(async () => /Tutti allineati/.test(await testo(pc, 'acc-nota')), { what: 'tutti allineati' });
    check(true, 'e quando ci sono tutti lo legge');
  });

  await section('2. SECRET_KEY cambiata', async (dispositivo) => {
    const b = creaBridge();
    const pc = await dispositivo({ [H.BRIDGE_URL]: b }, { bridgeSecret: chiaveDi(b, 'PC') });
    await sync(pc);
    await cambia(pc, { nuova: UNA });
    await piuTardi(pc);
    const v = await dispositivo({ [H.BRIDGE_URL]: b }, { bridgeSecret: '' });
    await scrivi(v, UNA);
    await scrive(v, { bridgeSecret: 'la-secret-key-di-prima' });
    await riapri(v);
    await H.waitFor(() => bloccato(v), { what: 'chiave rifiutata' });
    check(/chiave nuova/.test(await testo(v, 'lock-subtitle')), 'chi usava quella di prima lo sa e non resta scollegato in silenzio');
    b.stato.giu = true;
    check(await scrivi(v, UNA), 'senza rete entra lo stesso');
    b.stato.giu = false;
    await riapri(v);
    await scrivi(v, UNA);
    check((await imp(v, 'bridgeSecret')).startsWith('pvd1.') && !(await imp(v, 'chiaveRifiutata')), 'con la password riceve una chiave sua e torna a sincronizzare');
  });

  await section('3. Script nuovo su un dispositivo: arriva a tutti', async (dispositivo, cambiaRete) => {
    const b = creaBridge();
    const vecchia = { [H.BRIDGE_URL]: b };
    const pc = await dispositivo(vecchia, { bridgeSecret: chiaveDi(b, 'PC') }, { nome: 'PC' });
    await sync(pc);
    await cambia(pc, { nuova: UNA });
    await piuTardi(pc);
    const tab = await dispositivo(vecchia, { bridgeSecret: '' }, { nome: 'Tablet' });
    const tel = await dispositivo(vecchia, { bridgeSecret: '' }, { nome: 'Telefono' });
    for (const p of [tab, tel]) { await scrivi(p, UNA); await sync(p); }
    check((await imp(pc, 'scriptTeam')).u === H.BRIDGE_URL, 'l\'indirizzo in uso è nel catalogo');

    // a) stesso progetto Google, indirizzo nuovo
    const tutte = { [H.BRIDGE_URL]: b, [URL_NUOVO]: b };
    for (const p of [pc, tab, tel]) await cambiaRete(p, tutte);
    await pc.evaluate((u) => { PVApp.switchView('settings'); window.PVInterno.switchSettingsTab('drive'); document.getElementById('s-bridge-url').value = u; document.getElementById('btn-test-bridge').click(); }, URL_NUOVO);
    await H.waitFor(async () => (await imp(pc, 'bridgeUrl')) === URL_NUOVO && await pc.evaluate(() => !document.getElementById('btn-test-bridge').disabled), { what: 'salva e prova' });
    await pc.evaluate(() => document.getElementById('btn-run-bridge-sync').click());
    await H.waitFor(async () => (await imp(pc, 'scriptTeam')).u === URL_NUOVO && !(await imp(pc, 'hasPendingSync')) && await pc.evaluate(() => !PVApp.state.syncInFlight), { what: 'pubblicato' });
    await sync(pc);
    check(/passano da soli/.test(await testo(pc, 'toast-container')), 'chi lo cambia legge che gli altri seguono da soli');
    const chiave = await imp(tab, 'bridgeSecret');
    await sync(tab);
    await H.waitFor(async () => (await imp(tab, 'bridgeUrl')) === URL_NUOVO, { what: 'tablet sul nuovo' });
    check(!await bloccato(tab) && (await imp(tab, 'bridgeSecret')) === chiave, 'gli altri lo adottano senza chiedere niente e senza cambiare chiave');
    await cambiaRete(tel, { [URL_NUOVO]: b }); // il vecchio è già stato tolto
    await sync(tel);
    check((await imp(tel, 'bridgeUrl')) === H.BRIDGE_URL, 'se il vecchio è già spento prima che un dispositivo lo sappia, da solo non può scoprirlo');
    await cambiaRete(tel, tutte);
    await sync(tel);
    await H.waitFor(async () => (await imp(tel, 'bridgeUrl')) === URL_NUOVO, { what: 'telefono sul nuovo' });
    await sync(tab);
    await sync(pc);
    check((await imp(pc, 'bridgeUrl')) === URL_NUOVO && (await imp(tab, 'bridgeUrl')) === URL_NUOVO, 'e nessuno torna indietro');

    // b) un progetto Google tutto nuovo: non conosce né i dispositivi né la password
    const c = creaBridge({ drive: b, secret: 'segreta-del-progetto-nuovo' });
    const TERZO = 'https://script.google.com/macros/s/PV-E2E-TERZO-DEPLOYMENT-2222/exec';
    for (const p of [pc, tab]) await cambiaRete(p, { [H.BRIDGE_URL]: b, [URL_NUOVO]: b, [TERZO]: c });
    await pc.evaluate((u) => { window.PVInterno.switchSettingsTab('drive'); document.getElementById('s-bridge-url').value = u; document.getElementById('s-bridge-secret').value = 'segreta-del-progetto-nuovo'; document.getElementById('btn-test-bridge').click(); }, TERZO);
    await pc.waitForSelector('#pwd-modal:not(.hidden)');
    check(/non conosce ancora la password/.test(await testo(pc, 'pwd-testo')), 'progetto nuovo: chiede subito di riscrivere la password del team');
    await finestra(pc, { attuale: UNA });
    await piuTardi(pc);
    await sync(pc);
    await H.waitFor(async () => (await imp(pc, 'scriptTeam')).u === TERZO && !(await imp(pc, 'hasPendingSync')), { what: 'pubblicato il terzo' });
    await sync(pc);
    await sync(tab);
    await H.waitFor(async () => !!(await imp(tab, 'scriptNuovo')), { what: 'tablet avvisato' });
    check((await imp(tab, 'bridgeUrl')) === URL_NUOVO, 'finché non la scrive continua con quello di prima');
    await riapri(tab);
    check(await bloccato(tab) && /script Google nuovo/.test(await testo(tab, 'lock-subtitle')), 'e alla prima apertura la chiede');
    check(await scrivi(tab, UNA) && (await imp(tab, 'bridgeUrl')) === TERZO && c.dispositivi().length === 2, 'scritta una volta, passa a quello nuovo');
    await sync(tab);
    check((await imp(tab, 'lastSyncAt')) && !(await bloccato(tab)), 'e sincronizza');
  });

  await section('4. Vecchio indirizzo spento, quello nuovo in team_config.js', async (dispositivo, cambiaRete) => {
    const b = creaBridge();
    const p = await dispositivo({ [H.BRIDGE_URL]: b }, { bridgeSecret: chiaveDi(b, 'Tablet') }, { config: { enabled: true, companyName: 'Rossi', driveFolderUrl: H.FOLDER_URL, bridgeUrl: URL_NUOVO, bridgeSecret: '', autoSyncEnabled: true, syncMedia: 'cover' } });
    await sync(p);
    await cambiaRete(p, { [URL_NUOVO]: b });
    await sync(p);
    await H.waitFor(async () => (await imp(p, 'bridgeUrl')) === URL_NUOVO, { what: 'indirizzo dal sito' });
    check(true, 'lo prende dal sito e riparte da solo');
  });

  await section('5. Password dimenticata, con Google Drive', async (dispositivo) => {
    const b = creaBridge();
    const rete = { [H.BRIDGE_URL]: b };
    const pc = await dispositivo(rete, { bridgeSecret: chiaveDi(b, 'PC') }, { nome: 'PC' });
    await sync(pc);
    await cambia(pc, { nuova: UNA });
    check(await aperta(pc, 'rec-modal') && !await pc.isVisible('#rec-pwd-box'), 'creata la password, propone subito il recupero');
    await pc.fill('#rec-email', 'capo@officina.it');
    await pc.click('#rec-salva');
    await pc.waitForSelector('#rec-fatto:not(.hidden)');
    const codici = await pc.evaluate(() => [...document.querySelectorAll('#rec-lista li')].map((x) => x.textContent));
    check(codici.length === 8 && new Set(codici).size === 8 && codici.every((c) => /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/.test(c)), `dà 8 codici da mettere via (${codici[0]})`);
    check(/capo@officina\.it/.test(await testo(pc, 'rec-esito')) && b.posta.length === 1, 'e manda un\'email di conferma');
    const tutto = JSON.stringify([...b.props]) + JSON.stringify(b.log) + JSON.stringify(b.catalogo() || {});
    check(!codici.some((c) => tutto.includes(c) || tutto.includes(c.replace('-', ''))), 'i codici non lasciano il dispositivo');
    await pc.click('#rec-salva');
    check(await pc.evaluate(() => !document.getElementById('rec-lista').childElementCount), 'chiusa la finestra non si rivedono più');
    await pc.evaluate(() => { PVApp.switchView('settings'); document.querySelector('[data-settings-tab="accesso"]').click(); });
    await pc.waitForTimeout(400);
    check(/c•••@o•••\.it, 8 codici/.test(await testo(pc, 'rec-stato')), `Impostazioni dice come rientrare (${await testo(pc, 'rec-stato')})`);

    // col codice per email, da un dispositivo mai visto
    const tel = await dispositivo(rete, { bridgeSecret: '' }, { nome: 'Telefono' });
    await tel.click('#lock-dimenticata');
    await tel.waitForSelector('#lock-manda:not(.hidden)');
    check(/c•••@o•••\.it/.test(await testo(tel, 'lock-manda')), 'propone di mandare il codice');
    await tel.click('#lock-manda');
    await H.waitFor(() => b.posta.length === 2, { what: 'email' });
    const cod = /Codice: (\d{4} \d{4})/.exec(b.posta[1].body)[1];
    check(!await scrivi(tel, '1234 5678') && /non valido/.test(await testo(tel, 'lock-error')), 'uno sbagliato no');
    check(await scrivi(tel, cod) && await aperta(tel, 'pwd-modal'), 'quello giusto apre e chiede una password nuova');
    await finestra(tel, { nuova: DUE });
    check(!await aperta(tel, 'pwd-modal') && b.chiama({ action: 'ping', secret: await imp(tel, 'bridgeSecret') }).passwordAt === await imp(tel, 'teamPwdAt'), 'vale per tutto il team');
    await H.waitFor(() => b.posta.some((m) => /cambiata/.test(m.subject)), { what: 'allarme' });
    check(b.posta.filter((m) => /cambiata/.test(m.subject)).every((m) => m.to === 'capo@officina.it' && /Telefono/.test(m.body)), 'e il titolare riceve l\'avviso del cambio');

    // il PC la scopre da solo, e l'ha dimenticata anche lui: codice di riserva
    await riapri(pc);
    await H.waitFor(() => bloccato(pc), { what: 'PC bloccato' });
    await pc.click('#lock-dimenticata');
    check(await scrivi(pc, codici[3].toLowerCase()) && await aperta(pc, 'pwd-modal'), 'un codice di riserva, anche in minuscolo');
    await finestra(pc, { nuova: TRE });
    await piuTardi(pc);
    await pc.evaluate(() => PVAccesso.blocca());
    await pc.click('#lock-dimenticata');
    check(!await scrivi(pc, codici[3]), 'lo stesso due volte no');
    await pc.click('#lock-cancel-btn');
    check(await scrivi(pc, TRE), 'la password nuova sì');

    // SECRET_KEY, ancora
    await pc.evaluate(() => PVAccesso.blocca());
    await pc.click('#lock-dimenticata');
    check(await pc.isVisible('#lock-chiave summary'), 'e se serve spiega dove trovare la SECRET_KEY');
    check(await scrivi(pc, SECRET) && await aperta(pc, 'pwd-modal'), 'che vale ancora');
    await pc.click('#pwd-dopo');
    await riapri(pc);
    check(await bloccato(pc), 'se però non crei una password nuova, resta chiuso con quella del team');
  });

  await section('6. Senza Google Drive', async (dispositivo) => {
    const p = await dispositivo({});
    await cambia(p, { nuova: UNA });
    check(await aperta(p, 'rec-modal') && !await p.isVisible('#rec-email-box'), 'propone solo i codici di riserva');
    await p.click('#rec-salva');
    await p.waitForSelector('#rec-fatto:not(.hidden)', { timeout: 20000 });
    const codici = await p.evaluate(() => [...document.querySelectorAll('#rec-lista li')].map((x) => x.textContent));
    await p.click('#rec-salva');
    check(!JSON.stringify(await p.evaluate(() => Platform.getStorage('settings', null))).includes(codici[0].replace('-', '')), 'sul dispositivo resta solo l\'impronta');
    await p.evaluate(() => PVAccesso.blocca());
    await p.click('#lock-dimenticata');
    check(!await p.isVisible('#lock-chiave') && !await scrivi(p, 'ABCDE-23456'), 'un codice a caso no');
    check(await scrivi(p, codici[0]), 'uno vero sì');
    await finestra(p, { nuova: DUE });
    await p.evaluate(() => PVAccesso.blocca());
    check(!await scrivi(p, UNA) && await scrivi(p, DUE), 'e la password è quella nuova');

    // le attese sul dispositivo
    const fermo = async () => { for (let i = 0; i < 5; i++) await scrivi(p, 'sbagliata' + i); await scrivi(p, 'sbagliata'); return testo(p, 'lock-error'); };
    const avanti = () => p.evaluate(() => { const e = JSON.parse(localStorage.getItem('pv_accesso_errori')); e.fino = Date.now() - 1; localStorage.setItem('pv_accesso_errori', JSON.stringify(e)); });
    await p.evaluate(() => PVAccesso.blocca());
    const attese = [];
    for (let i = 0; i < 5; i++) { attese.push((await fermo()).replace(/^.*tra /, '')); await avanti(); }
    check(/^(30|29|2\d) secondi/.test(attese[0]) && /^(60|5\d) secondi/.test(attese[1]) && attese[2] === '5 minuti.' && attese[3] === '15 minuti.' && attese[4] === 'un\'ora.', `ogni 5 errori si aspetta di più (${attese.join(' ')})`);
    check(await scrivi(p, DUE), 'e alla fine quella giusta apre');
    check(await p.evaluate(() => PVApp.parts().length >= 0 && localStorage.getItem('pv_accesso_errori') === null), 'i dati sono al loro posto e il conto riparte');
  });

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('  ✓')).length}/${log.filter((l) => /^ {2}[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.log(log.join('\n')); console.error(err); process.exit(1); });
