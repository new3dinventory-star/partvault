#!/usr/bin/env node
/*
 * PartVault Studio v11.2.0 — quello che è emerso provando l'app da fuori: il blocco dello schermo con la tastiera,
 * il link corto dove l'app è installata, "Pronto" solo se il pezzo è libero, la vetrina che ricomincia da sola,
 * l'informativa, gli avvisi, la ricerca con le unità, il menu con il telefono di traverso.
 *
 * Esecuzione:  node tests/e2e_dettagli.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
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
function check(cond, msg) { log.push(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; }
async function section(name, fn) {
  if (process.argv[2] && !name.toLowerCase().includes(process.argv[2].toLowerCase())) return;
  log.push(`\n${name}`);
  const aperte = [];
  const apri = async (opts) => { const x = await openApp(browser, baseUrl, opts); x.page.ctx = x.ctx; aperte.push(x); return x.page; };
  try { await fn(apri, aperte); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n').slice(0, 2).join(' ')); }
  const errs = aperte.flatMap((x) => x.page.errors);
  if (errs.length) check(false, 'errori JavaScript: ' + errs.slice(0, 3).join(' | '));
  for (const x of aperte) await x.ctx.close().catch(() => {});
}
const bloccato = (p) => p.evaluate(() => !document.getElementById('lock-screen').classList.contains('hidden'));
const vetrina = async (p) => { await p.evaluate(() => document.getElementById('btn-showroom-enter').click()); await p.waitForSelector('#pv-showroom:not(.hidden) .vt-pezzo'); };
const vt = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].map((x) => x.textContent.trim()), sel);

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. Schermo bloccato: non si passa neanche con la tastiera', async (apri) => {
    const p = await apri();
    await p.evaluate(() => document.getElementById('btn-lock-now').click());
    await p.waitForSelector('#pwd-modal:not(.hidden)');
    await p.fill('#pwd-nuova', H.PASSWORD);
    await p.fill('#pwd-ripeti', H.PASSWORD);
    await p.click('#pwd-salva');
    await p.waitForSelector('#pwd-modal', { state: 'hidden', timeout: 15000 });
    await p.waitForTimeout(300);
    if (await p.evaluate(() => !document.getElementById('rec-modal').classList.contains('hidden'))) await p.click('#rec-dopo');
    await p.evaluate(() => { PVApp.switchView('dashboard'); document.getElementById('btn-lock-now').click(); });
    await p.waitForTimeout(400);
    check(await bloccato(p), 'bloccato');
    const visti = new Set();
    for (let i = 0; i < 25; i++) {
      await p.keyboard.press(i % 5 === 4 ? 'Shift+Tab' : 'Tab');
      visti.add(await p.evaluate(() => { const a = document.activeElement; return a === document.body || a.closest('#lock-screen') ? 'dentro' : `fuori: ${a.id || a.textContent.trim().slice(0, 20)}`; }));
    }
    check(visti.size === 1 && visti.has('dentro'), `con Tab si resta nella schermata della password (${[...visti].join(', ')})`);
    check(await p.evaluate(() => { const b = document.querySelector('.nav-item[data-view="queue"]'); b.focus(); return document.activeElement !== b; }), 'i pulsanti sotto non prendono il fuoco');
    await p.evaluate(() => { const d = document.createElement('div'); d.id = 'nato-dopo'; d.innerHTML = '<button>x</button>'; document.body.append(d); });
    await p.waitForTimeout(60);
    check(await p.evaluate(() => document.getElementById('nato-dopo').inert), 'neanche quelli che nascono mentre è bloccato');
    await p.evaluate(() => window.PVInterno.showToast('Nuova richiesta da Mario Rossi.', 'success'));
    check(!await p.isVisible('#toast-container .toast'), 'gli avvisi con i nomi dei clienti non si leggono');
    await p.fill('#lock-pwd-input', H.PASSWORD);
    await p.click('#lock-sblocca');
    await p.waitForFunction(() => document.getElementById('lock-screen').classList.contains('hidden'), null, { timeout: 15000 });
    await p.waitForTimeout(60);
    check(await p.evaluate(() => ![...document.body.children].some((e) => e.inert)), 'sbloccato, torna tutto com\'era');
    await vetrina(p);
    await p.evaluate(() => document.querySelector('.vt-esci').click());
    await p.waitForTimeout(300);
    check(await bloccato(p) && await p.evaluate(() => document.getElementById('pv-showroom').inert && document.querySelector('.app-shell').inert), 'uscendo dalla Vista Cliente vale lo stesso');
    await p.click('#lock-cancel-btn');
    await p.waitForTimeout(100);
    check(await p.evaluate(() => !document.getElementById('pv-showroom').inert && document.querySelector('.app-shell').inert), 'annullando, il cliente torna alla vetrina e l\'app sotto resta ferma');
  });

  await section('2. Il link corto dove PartVault è già installato', async () => {
    const ctx = await browser.newContext({ locale: 'it-IT' });
    const p = await ctx.newPage();
    await p.goto(baseUrl);
    await p.waitForFunction(() => document.body.dataset.pvAppReady === '1', null, { timeout: 20000 });
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.waitForFunction(() => !!navigator.serviceWorker.controller || navigator.serviceWorker.getRegistration().then((r) => !!r.active), null, { timeout: 20000 });
    await p.waitForTimeout(1500);
    const pagina = (nome) => ctx.route(`**/${nome}*`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: `<title>${nome}</title>` }));
    await pagina('vetrina.html');
    const q = await ctx.newPage();
    await q.goto(baseUrl + 'vetrina.html?K7QX2MPA');
    check(await q.title() === 'vetrina.html', `vetrina.html apre la vetrina, non l'officina (${await q.title()})`);
    await q.goto(baseUrl);
    check(/officina/i.test(await q.title()), 'l\'indirizzo dell\'app apre l\'app');
    await q.goto(baseUrl + 'catalogo.html');
    check(!/officina 3D/i.test(await q.title()) && !!await q.$('.vt, #vetrina, main, .vt-scena'), 'catalogo.html apre la vetrina');
    await ctx.unroute('**/vetrina.html*');
    await ctx.route('**/vetrina.html*', (r) => r.abort());
    await q.goto(baseUrl + 'vetrina.html?K7QX2MPA').catch(() => {});
    check(!await q.$('#lock-screen'), 'e senza rete non mostra comunque l\'officina');
    await ctx.close();
  });

  await section('3. Vetrina in negozio: pronto, azzeramento, informativa', async (apri) => {
    const p = await apri({ edit: (d) => {
      Object.assign(d.parts[0], { name: 'Pezzo impegnato', stock: 2 });
      Object.assign(d.parts[1], { name: 'Pezzo libero', stock: 2 });
      const riga = (id, partId, qty) => ({ id, partId, partName: 'x', qty, fromStock: true, status: 'Pronto', client: 'Anna', orderId: 'o' + id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), deleted: false });
      d.queue.push(riga('imp1', d.parts[0].id, 2), riga('imp2', d.parts[1].id, 1));
    } });
    await p.clock.install(); // prima di ricaricare: anche i conti alla rovescia dell'app seguono l'orologio finto
    await p.reload();
    await H.unlock(p);
    await p.evaluate((driveFolderUrl) => Object.assign(PVApp.state.settings, { companyName: 'Officina <b>Prova</b>', vetrinaEmail: 'info@prova.it', richiesteMesi: '12', driveFolderUrl }), H.FOLDER_URL);
    await vetrina(p);
    const pronti = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.vt-pezzo')].map((x) => [x.querySelector('h3').textContent, !!x.querySelector('.vt-si')])));
    check(pronti['Pezzo impegnato'] === false && pronti['Pezzo libero'] === true, 'è pronto solo quello che non aspetta già un altro cliente');

    const testo = (await vt(p, '[data-modulo="misura"] .vt-privacy > div'))[0];
    check(/Officina <b>Prova<\/b>/.test(testo) && /info@prova\.it/.test(testo) && /12 mesi dopo/.test(testo) && /Garante/.test(testo), 'accanto al pulsante c\'è l\'informativa, con i dati dell\'officina');
    check((await p.evaluate(() => document.querySelectorAll('.vt-privacy').length)) === 2, 'in tutti e due i moduli');
    await p.evaluate(() => { PVApp.state.settings.vetrinaPrivacy = 'La mia.\n\nSecondo <i>paragrafo</i>.'; document.body.classList.remove('client-mode'); });
    await vetrina(p);
    check(await p.evaluate(() => { const d = document.querySelector('.vt-privacy > div'); return d.querySelectorAll('p').length === 2 && !d.querySelector('i') && /La mia/.test(d.textContent); }), 'se ne scrivi una tua, si legge quella');

    // un cliente se ne va a metà
    const nome = () => p.evaluate(() => document.querySelector('[data-modulo="misura"] [name="nome"]').value);
    await p.clock.runFor(4 * 60000);
    check(!await p.$('.vt-ancora'), 'se nessuno l\'ha toccata non chiede niente');
    await p.click('.vt-marche button');
    await p.clock.runFor(2 * 60000);
    check(!await p.$('.vt-ancora'), 'dopo due minuti lascia ancora guardare');
    await p.clock.runFor(70000);
    check(!!await p.$('.vt-ancora'), 'dopo tre chiede "Ci sei ancora?"');
    await p.click('.vt-ancora button');
    check(!await p.$('.vt-ancora') && await p.evaluate(() => !!document.querySelector('.vt-marche [aria-pressed="true"]')), 'chi risponde continua da dov\'era');
    await p.fill('[data-modulo="misura"] [name="nome"]', 'Mario Rossi');
    await p.clock.runFor(5 * 60000);
    check(!await p.$('.vt-ancora') && await nome() === 'Mario Rossi', 'a chi sta scrivendo lascia più tempo');
    await p.clock.runFor(3 * 60000 + 45000);
    await p.waitForTimeout(100);
    check(await nome() === '' && await p.evaluate(() => !document.querySelector('.vt-marche [aria-pressed="true"]') && !document.querySelector('.vt-ancora')), 'poi ricomincia da capo, e il nome non resta per il prossimo');
  });

  await section('4. Avvisi per email dalle Impostazioni', async (apri) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const p = await apri({ bridge: H.createFakeBridge() });
    await b.attacca(p.ctx, H.BRIDGE_URL);
    await p.evaluate(async (s) => { Object.assign(PVApp.state.settings, { bridgeSecret: s, autoSyncEnabled: false }); await Platform.setStorage('settings', PVApp.state.settings); PVApp.switchView('settings'); window.PVInterno.switchSettingsTab('vetrina'); }, capo);
    const esito = async (rx) => { await H.waitFor(async () => rx.test(await p.textContent('#avvisi-stato')), { what: String(rx) }); return true; };
    await p.fill('#s-avvisi-email', 'non valido');
    await p.click('#btn-avvisi-prova');
    await p.waitForSelector('.imp-riga:has(#s-avvisi-email) .imp-errore');
    check(!b.posta.length && !await p.evaluate(() => PVApp.state.settings.avvisiEmail), 'un indirizzo sbagliato non parte e non si salva');
    await p.fill('#s-avvisi-email', 'io@officina.it');
    b.stato.senzaEmail = true;
    await p.click('#btn-avvisi-prova');
    check(await esito(/autorizzaEmail/), 'se manca il permesso dice cosa fare');
    b.stato.senzaEmail = false;
    await p.click('#btn-avvisi-prova');
    check(await esito(/Mandata a io@officina\.it/) && b.posta[0].to === 'io@officina.it', 'la prova arriva');
    const informativa = () => p.evaluate(() => document.getElementById('vetrina-informativa').textContent);
    check(/per email/.test(await informativa()) && /non si cancella da sola/.test(await informativa()), 'con gli avvisi accesi l\'informativa dice che una copia resta nella posta');
    await p.fill('#s-avvisi-email', '');
    check(!/per email|nella nostra posta/.test(await informativa()), 'senza avvisi no');
    await p.fill('#s-avvisi-email', 'io@officina.it');
    await p.selectOption('#s-richieste-mesi', '24');
    await p.fill('#s-vetrina-titolare', 'Officina srl, Via Roma 1');
    check(/Officina srl/.test(await p.evaluate(() => document.getElementById('vetrina-informativa').textContent)) && /24 mesi/.test(await p.evaluate(() => document.getElementById('vetrina-informativa').textContent)), 'l\'informativa si aggiorna mentre scrivi');
    await p.locator('#s-vetrina-titolare').blur();
    await p.waitForTimeout(300);
    await p.evaluate(() => PVApp.syncNow({ silent: true }));
    await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight), { what: 'fine sync' });
    const ss = b.catalogo().studioSettings;
    // le email smettono di partire: lo dice l'app
    b.stato.senzaEmail = true;
    b.chiama({ action: 'testAlert', secret: capo, email: 'io@officina.it' });
    await p.evaluate(() => { document.querySelectorAll('.toast').forEach((x) => x.remove()); PVApp.switchView('dashboard'); });
    await p.waitForTimeout(3200); // lo stato si chiede al massimo ogni 3 secondi
    await p.evaluate(() => window.PVInterno.controllaCredenziali(true));
    await H.waitFor(() => p.evaluate(() => /email di PartVault non partono/.test(document.body.textContent)), { what: 'avviso email' });
    await p.evaluate(() => { PVApp.switchView('settings'); window.PVInterno.switchSettingsTab('vetrina'); });
    check(await p.evaluate(() => document.getElementById('avvisi-stato').classList.contains('male') && /non partono.*autorizzaEmail/.test(document.getElementById('avvisi-stato').textContent)), 'se le email si fermano lo dice, e nelle Impostazioni c\'è il motivo');
    check(ss.avvisiEmail === 'io@officina.it' && ss.richiesteMesi === '24' && ss.vetrinaTitolare === 'Officina srl, Via Roma 1', 'e tutto arriva agli altri dispositivi');
  });

  await section('5. Ricerca, ordini, menu di traverso', async (apri) => {
    const ieri = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
    const p = await apri({ tocco: true, viewport: { width: 844, height: 390 }, edit: (d) => {
      Object.assign(d.parts[0], { name: 'Boccola 32 mm', dimensions: '', notes: '' });
      Object.assign(d.parts[1], { name: 'Tappo 60 × 40', dimensions: '', notes: '' });
      d.queue.length = 0;
      d.queue.push({ id: 'tardi', partId: d.parts[0].id, partName: 'x', qty: 1, status: 'In stampa', client: 'Anna', orderId: 'ot', dueDate: ieri, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), startedAt: new Date().toISOString(), deleted: false });
    } });
    const fuori = await p.evaluate(() => [...document.querySelectorAll('.sidebar-nav .nav-item')].filter((e) => e.offsetWidth).map((e) => e.getBoundingClientRect()).filter((r) => r.bottom > innerHeight + 1 || r.height < 44).length);
    check(fuori === 0 && await p.isVisible('.sidebar-nav .nav-item[data-view="settings"]'), 'con il telefono di traverso si vedono tutte le voci del menu');
    const trova = (q, t) => p.evaluate(([a, b]) => window.PVSearch.matchText(a, b), [q, t]);
    for (const [q, t] of [['32mm', 'Boccola 32 mm'], ['32 mm', 'Boccola 32mm'], ['60x40', 'Tappo 60 × 40'], ['28.5', 'Perno 28,5'], ['pan-mon-001', 'PAN-MON-001'], ['1fe014', 'Lat Machine 1FE014']]) check(await trova(q, t), `"${q}" trova "${t}"`);
    check(!await trova('33mm', 'Boccola 32 mm'), '"33mm" non trova "Boccola 32 mm"');
    await vetrina(p);
    await p.fill('.vt-cerca input', '32MM');
    await p.waitForTimeout(700);
    check((await vt(p, '.vt-pezzo h3')).join() === 'Boccola 32 mm', 'vale anche nella vetrina');
    await p.evaluate(() => { PVApp.exitClientMode(); PVApp.vaiOrdini('ordini'); });
    await p.waitForTimeout(400);
    const n = (await p.evaluate(() => document.getElementById('ord-numeri').innerText)).replace(/\s+/g, ' ');
    check(/1 in ritardo/.test(n) && /1 in lavorazione/.test(n), `un ordine in ritardo ma in stampa conta anche tra quelli in lavorazione (${n})`);
    check(/In stampa/.test(await p.textContent('.ord-riga')), 'e la sua riga lo dice');
    await p.evaluate(() => [...document.querySelectorAll('#ord-numeri button')].find((b) => /lavorazione/.test(b.textContent)).click());
    await p.waitForTimeout(400);
    check((await p.evaluate(() => document.querySelectorAll('#queue-list > .ord-riga, #queue-list .ord-blocco .ord-riga').length || document.querySelectorAll('#queue-list .ord-riga').length)) === 1, 'toccando il numero si trova');
  });

  await section('6. Magazzino, script, contenuto principale, foto in vetrina', async (apri) => {
    const p = await apri({ viewport: { width: 390, height: 844 } });
    await p.evaluate(() => PVApp.switchView('magazzino'));
    await p.waitForTimeout(600);
    check(await p.evaluate(() => {
      const b = document.getElementById('pv-act-new').getBoundingClientRect();
      const righe = [...document.querySelectorAll('#mag-pezzi button')].map((x) => x.getBoundingClientRect()).filter((r) => r.width);
      return b.width >= 44 && b.height >= 44 && righe.length > 0 && righe.every((r) => r.top >= b.bottom);
    }), 'nei pezzi il "+" sta nella testata, non sopra una riga');
    await p.click('#pv-act-new');
    await p.waitForTimeout(400);
    check(await p.isOpen('ordine-modal'), 'e apre la stampa per il magazzino');
    const q = await apri({ viewport: { width: 1280, height: 860 } });
    const senza = [];
    for (const v of ['dashboard', 'catalog', 'queue', 'magazzino', 'assets', 'settings']) {
      await q.evaluate((x) => PVApp.switchView(x), v);
      await q.waitForTimeout(250);
      if (!await q.evaluate(() => { const l = [...document.querySelectorAll('main, [role="main"]')].filter((x) => x.offsetWidth); return l.length === 1 && !!l[0].getAttribute('aria-label'); })) senza.push(v);
    }
    check(!senza.length, `ogni sezione ha un contenuto principale con il suo nome ${senza.join()}`);
    await q.evaluate(() => { window.__copiato = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copiato = t; } } }); window.PVInterno.switchSettingsTab('drive'); });
    await q.fill('#s-drive-folder-url', '');
    await q.evaluate(() => document.getElementById('btn-copy-apps-script').click());
    await q.waitForTimeout(200);
    check(await q.evaluate(() => window.__copiato === '' && document.activeElement.id === 's-drive-folder-url'), 'senza il link della cartella lo script non si copia');
    await q.fill('#s-drive-folder-url', 'https://drive.google.com/drive/folders/1AppenaIncollata_1234567');
    await q.evaluate(() => document.getElementById('btn-copy-apps-script').click());
    await q.waitForTimeout(200);
    check(await q.evaluate(() => /ALLOWED_FOLDER_ID = '1AppenaIncollata_1234567'/.test(window.__copiato)), 'con un link appena incollato, anche senza salvare, lo script si lega a quella cartella');
    await q.evaluate(async () => { const c = document.createElement('canvas'); c.width = 80; c.height = 60; c.getContext('2d').fillRect(0, 0, 80, 60); const u = c.toDataURL('image/png'); PVApp.getPhotoUrl = async () => u; });
    await vetrina(q);
    await q.waitForSelector('.vt.palco-foto .vt-quadro img');
    check(await q.evaluate(() => { const r = document.querySelector('.vt-quadro').getBoundingClientRect(); return r.width > 300 && r.left > innerWidth / 2 - 40; }), 'senza immagini dal 3D, su computer in scena c\'è la foto di copertina');
    await q.click('.vt-palco-nome');
    await q.waitForTimeout(700);
    check(await q.evaluate(() => document.getElementById('vt-nome').textContent.length > 0 && !!document.querySelector('.vt-scheda').offsetWidth), 'e da lì si apre la scheda');
  });

  await section('7. "Salva" salva sempre, o dice perché no', async (apri) => {
    for (const largo of [1280, 390]) {
      const p = await apri({ viewport: { width: largo, height: 844 } });
      await p.evaluate(() => { PVApp.state.filaments[0].pricePerKg = 24.9; PVApp.state.printers[0].watts = 135; });
      await p.evaluate(async () => {
        const x = PVApp.state.parts.find((y) => y.id === 'PAN-MON-001');
        Object.assign(x, { filamentId: PVApp.state.filaments[0].id, printerId: PVApp.state.printers[0].id, weight: 12.347 });
        await PartDB.savePart(x);
        window.PVInterno.openEditor('PAN-MON-001');
      });
      await p.waitForSelector('#editor-modal:not(.hidden)');
      await p.waitForTimeout(500);
      check(await p.inputValue('#f-filament-rate') === '24.9' && await p.inputValue('#f-printer-watts') === '135', `${largo} px: bobina da 24,90 €/kg e stampante da 135 W`);
      await p.fill('#f-name', 'Nome nuovo');
      await p.click('#editor-modal button[type="submit"]');
      const ok = await H.waitFor(() => p.evaluate(() => PVApp.state.parts.some((x) => x.name === 'Nome nuovo')), { what: 'salvato', timeout: 6000 }).then(() => true, () => false);
      check(ok, 'il progetto si salva');
      if (!ok) continue;
      // e se un giorno un campo nascosto non andasse bene
      await p.evaluate(() => window.PVInterno.openEditor('PAN-MON-001'));
      await p.waitForTimeout(500);
      await p.evaluate(() => { document.getElementById('f-printer-watts').value = '-5'; });
      await p.click('#editor-modal button[type="submit"]');
      await p.waitForTimeout(500);
      check(await p.evaluate(() => document.getElementById('f-printer-watts').getClientRects().length > 0 && document.activeElement.id === 'f-printer-watts'), 'un campo nascosto che non va si apre da solo');
      await p.evaluate(() => { const i = document.createElement('input'); i.required = true; i.name = 'x'; i.hidden = true; i.setAttribute('aria-label', 'Campo di prova'); document.getElementById('f-printer-watts').value = '5'; document.getElementById('part-form').append(i); });
      await p.click('#editor-modal button[type="submit"]');
      await p.waitForTimeout(400);
      check(/Non ho salvato\. Controlla "Campo di prova"/.test(await p.textContent('#toast-container')), 'e se non si può mostrare, lo dice');
    }
  });

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('  ✓')).length}/${log.filter((l) => /^ {2}[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.log(log.join('\n')); console.error(err); process.exit(1); });
