#!/usr/bin/env node
/*
 * PartVault Studio v11.0.0 — la vetrina in negozio e online, i link per i clienti, le richieste e le immagini dal 3D,
 * con lo script Google vero
 *
 * Esecuzione:  node tests/e2e_vetrina.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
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
const sync = async (p) => { await p.evaluate(() => PVApp.syncNow({ silent: true })); await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight), { what: 'fine sync' }); await p.waitForTimeout(400); };
const giu = async (p, b, secret) => {
  await b.attacca(p.ctx, H.BRIDGE_URL);
  await p.evaluate(async (s) => { Object.assign(PVApp.state.settings, { bridgeSecret: s, autoSyncEnabled: false, whatsappNumber: '+39 333 1112223', companyName: 'Officina Prova' }); await Platform.setStorage('settings', PVApp.state.settings); }, secret);
};
const vetrina = async (p) => { await p.evaluate(() => document.getElementById('btn-showroom-enter').click()); await p.waitForSelector('#pv-showroom:not(.hidden) .vt-pezzo'); };
const vt = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].map((x) => x.textContent.trim()), sel);
// pagina online, in un altro contesto: il cliente non ha niente dell'officina
async function online(aperte, b, url, opts = {}) {
  const ctx = await browser.newContext(Object.assign({ locale: 'it-IT', viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }, opts));
  if (b) await b.attacca(ctx, H.BRIDGE_URL);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.ctx = ctx;
  aperte.push({ ctx, page });
  await page.goto(url);
  return page;
}
// un cubo di 40 × 30 × 20 mm: basta a provare la resa
function cubo() {
  const v = (x, y, z) => [x * 40, y * 30, z * 20];
  const f = [[[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]];
  const t = f.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);
  return 'solid c\n' + t.map((q) => 'facet normal 0 0 0\nouter loop\n' + q.map((p) => 'vertex ' + v(...p).join(' ')).join('\n') + '\nendloop\nendfacet').join('\n') + '\nendsolid c';
}
const mettiCubo = (p, id) => p.evaluate(async ({ id, stl }) => {
  const blob = new Blob([stl], { type: 'model/stl' });
  await PartDB.saveFilesBatch([{ id: 'stl_' + id, partId: id, kind: 'attachment', name: 'cubo.stl', mime: 'model/stl', size: blob.size, blob, driveFileId: null }]);
  const x = await PartDB.getPart(id);
  x.attachments = [{ id: 'stl_' + id, name: 'cubo.stl', mime: 'model/stl', size: blob.size }];
  await PartDB.savePart(x);
  await window.PVInterno.reloadData();
}, { id, stl: cubo() });

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. In negozio: scegliere, chiedere, farne un ordine', async (apri) => {
    const p = await apri({ edit: (d) => { Object.assign(d.parts[0], { brand: 'Technogym', model: 'Selection', compat: [] }); } });
    await vetrina(p);
    check(!/oscurat|Modalit/i.test((await vt(p, '#toast-container')).join(' ')), 'davanti al cliente non compare nessun avviso interno');
    const tutti = (await vt(p, '.vt-pezzo h3')).length;
    await p.click('.vt-marche [data-marca="Technogym"]');
    await p.waitForTimeout(300); // le carte tolte escono in dissolvenza
    const suoi = await vt(p, '.vt-pezzo h3');
    check(suoi.length > 0 && suoi.length < tutti, `scelta la marca restano i suoi pezzi (${suoi.length} di ${tutti})`);
    check((await vt(p, '.vt-modelli button')).length > 0, 'e compaiono i modelli');
    check(await p.evaluate(() => document.querySelector('.app-shell').inert), 'l\'app sotto non riceve tocchi');
    const codici = await p.evaluate(() => PVApp.state.parts.map((x) => x.id).filter((id) => document.getElementById('pv-showroom').innerHTML.includes(id)));
    check(!codici.length, 'nessun codice interno nella pagina');
    await p.click('.vt-pezzo .vt-tocca');
    await p.waitForSelector('.vt-scheda:not(.hidden)');
    const nome = (await vt(p, '#vt-nome'))[0];
    await p.waitForTimeout(300);
    await p.goBack();
    await p.waitForTimeout(500);
    check(await p.evaluate(() => document.querySelector('.vt-scheda').classList.contains('hidden') && document.body.classList.contains('client-mode')), 'il tasto Indietro chiude il pezzo e resta nella vetrina');
    await p.click('.vt-pezzo .vt-tocca');
    await p.waitForSelector('.vt-scheda:not(.hidden)');
    await p.click('.vt-compra [data-qta="1"]');
    await p.click('.vt-compra [data-fai="metti"]');
    await p.waitForSelector('.vt-scheda', { state: 'hidden' });
    check((await vt(p, '.vt-richiesta b'))[0] === '2', 'due pezzi nella richiesta');
    await p.click('.vt-richiesta');
    await p.fill('[data-modulo="richiesta"] [name="nome"]', 'Marco Rossi');
    await p.fill('[data-modulo="richiesta"] [name="contatto"]', '333 4445556');
    await p.fill('[data-modulo="richiesta"] [name="nota"]', 'Passo venerdì');
    await p.click('[data-modulo="richiesta"] [type="submit"]');
    await p.waitForSelector('.vt-fatto:not(.hidden)');
    const detto = (await vt(p, '.vt-fatto p'))[0];
    const r = await p.evaluate(() => PVApp.richieste()[0]);
    check(r && detto.includes(r.codice) && r.pezzi[0].qta === 2, 'il cliente legge il codice della richiesta, che è salvata');
    check(await p.evaluate(() => !document.querySelector('[data-modulo="richiesta"] [name="nome"]').value), 'il nome non resta scritto per il prossimo cliente');
    await p.reload();
    await H.unlock(p);
    check((await p.evaluate(() => PVApp.richieste().length)) === 1, 'dopo un riavvio la richiesta c\'è ancora');
    await p.evaluate(() => PVApp.vaiOrdini('ordini'));
    await p.click('#ord-richieste .ric-riga');
    check(/wa\.me\/393334445556/.test(await p.getAttribute('#richiesta-corpo a', 'href')), 'si risponde su WhatsApp con un tocco');
    await p.click('#btn-ric-ordine');
    await p.waitForSelector('#ordine-modal:not(.hidden)');
    const o = await p.evaluate(() => ({ cliente: document.getElementById('ord-client').value, nota: document.getElementById('ord-nota').value, pezzi: document.querySelectorAll('#ord-linee .linea').length }));
    check(o.cliente === 'Marco Rossi' && /333 4445556/.test(o.nota) && /venerdì/.test(o.nota) && o.pezzi === 1, 'l\'ordine nasce già compilato');
    await p.click('#btn-ord-salva');
    await p.waitForSelector('#ordine-modal', { state: 'hidden' });
    await p.waitForTimeout(500);
    const fine = await p.evaluate((n) => ({ r: PVApp.richieste().length, j: PVApp.state.printQueue.some((x) => x.client === 'Marco Rossi' && x.partName === n) }), nome);
    check(fine.j && fine.r === 0, 'salvato l\'ordine, la richiesta si chiude da sola');
  });

  await section('2. Il link per un cliente, dalla finestra alla richiesta', async (apri, aperte) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const p = await apri({ bridge: H.createFakeBridge() });
    await giu(p, b, capo);
    await p.evaluate(async () => { const x = await PartDB.getPart('PAN-MON-001'); Object.assign(x, { cost: 1.23, laborCost: 9.87, notes: 'NOTA-INTERNA', clientNotes: 'Con inserto in ottone.' }); await PartDB.savePart(x); await window.PVInterno.reloadData(); });
    await sync(p);
    await p.evaluate(() => window.PVInterno.apriInvio({ pezzi: ['PAN-MON-001', 'PAN-MON-002'] }));
    check((await vt(p, '#inv-pezzi li')).length === 2, 'i pezzi scelti sono già nella finestra');
    await p.fill('#inv-nome', 'Marco Rossi');
    await p.fill('#inv-testo', 'Ti ho messo da parte questi due.');
    await p.click('#btn-inv-crea');
    await p.waitForSelector('#inv-due:not(.hidden) canvas', { timeout: 15000 });
    const url = await p.evaluate(() => PVInvio.ultimo());
    check(/catalogo\.html\?v=[A-Z0-9]{8}#k=/.test(url) && !url.includes(b.CARTELLA), 'il link porta un codice, non l\'identificativo della cartella');
    check(!url.includes(capo) && !url.includes(SECRET), 'e nessuna chiave dell\'officina');

    const c = await online(aperte, b, url);
    await c.waitForSelector('.vt-pezzo');
    check((await vt(c, '.vt-per'))[0] === 'Per Marco Rossi' && /messo da parte/.test((await vt(c, '.vt-sotto'))[0]), 'il cliente trova il suo nome e il messaggio');
    check((await vt(c, '.vt-pezzo h3')).length === 2, 'e i due pezzi scelti');
    await c.click('[data-fai="azzera"]');
    check((await vt(c, '.vt-pezzo h3')).length > 2, 'con un tocco vede anche il resto');
    const dati = await c.evaluate(() => JSON.stringify(localStorage) + document.documentElement.outerHTML);
    check(!/NOTA-INTERNA|9[.,]87|1[.,]23|PAN-MON/.test(dati), 'costi, note interne e codici non arrivano');
    await c.setInputFiles('.vt-carica input', { name: 'rotto.jpg', mimeType: 'image/jpeg', buffer: await c.screenshot({ type: 'jpeg', quality: 40 }) });
    await c.waitForSelector('.vt-foto-nuove img');
    await c.fill('[data-modulo="misura"] [name="nota"]', 'Il pomello della leg press');
    await c.fill('[data-modulo="misura"] [name="nome"]', 'Marco Rossi');
    await c.fill('[data-modulo="misura"] [name="contatto"]', 'marco@palestra.it');
    await c.click('[data-modulo="misura"] [type="submit"]');
    await c.waitForSelector('.vt-fatto:not(.hidden)', { timeout: 15000 });
    check(b.percorsi().some((x) => /^Richieste clienti\/RIC-....\.json$/.test(x)) && b.percorsi().some((x) => /^Richieste clienti\/RIC-...._1\.jpg$/.test(x)), 'la richiesta con la foto è su Drive');

    await sync(p);
    await H.waitFor(() => p.evaluate(() => PVApp.richieste().length === 1), { what: 'la richiesta arriva in app' });
    check(true, 'e arriva in PartVault con la sincronizzazione');
    await p.evaluate(() => PVApp.apriRichiesta(PVApp.richieste()[0].codice));
    await p.waitForSelector('.ric-foto img', { timeout: 8000 });
    check(await p.evaluate(async () => { const i = document.querySelector('.ric-foto img'); await i.decode(); return i.naturalWidth > 100; }), 'la foto si apre');
    check(/dal link che gli hai mandato/.test(await p.textContent('#richiesta-sotto')), 'si vede la foto e che arriva dal suo link');
    await p.click('#btn-ric-progetto', { timeout: 5000 });
    await p.waitForSelector('#editor-modal:not(.hidden)');
    await p.waitForTimeout(600);
    check(/pomello/i.test(await p.inputValue('#f-name')), 'un pezzo su misura diventa un progetto nuovo');

    const cod = new URL(url).searchParams.get('v');
    b.chiama({ action: 'deleteShare', secret: capo, codice: cod });
    const c2 = await online(aperte, b, url);
    await c2.waitForSelector('.vt-pezzo');
    check(!(await vt(c2, '.vt-per'))[0] && (await vt(c2, '.vt-pezzo h3')).length > 2, 'tolto il link, resta la vetrina generale');
  });

  await section('3. Senza rete e con lo script di prima', async (apri, aperte) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const p = await apri({ bridge: H.createFakeBridge() });
    await giu(p, b, capo);
    await sync(p);
    b.stato.giu = true;
    const cod = await p.evaluate(async () => (await PVApp.salvaRichiesta({ nome: 'Anna', contatto: '0733 123456', nota: 'Tappi per il tapis roulant', pezzi: [], foto: [] })).codice);
    await p.waitForTimeout(500);
    check(await p.evaluate(() => PVApp.richieste()[0].daInviare === true), 'senza rete la richiesta resta qui, da inviare');
    b.stato.giu = false;
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    await H.waitFor(() => p.evaluate(() => !PVApp.richieste()[0].daInviare), { what: 'invio della richiesta' });
    check(b.percorsi().includes(`Richieste clienti/${cod}.json`), 'tornata la rete parte con lo stesso codice detto al cliente');
    b.chiama({ action: 'saveRequest', secret: capo, richiesta: { codice: cod, nome: 'Anna', contatto: '0733 123456', nota: 'Tappi' } });
    check(b.percorsi().filter((x) => x.includes(cod)).length === 1, 'se arriva due volte resta una sola');
    // la vetrina online si riapre anche senza rete, con quello che aveva già caricato
    await p.evaluate(() => window.PVInterno.apriInvio());
    await p.click('#btn-inv-crea');
    await p.waitForSelector('#inv-due:not(.hidden) canvas', { timeout: 15000 });
    const url = await p.evaluate(() => PVInvio.ultimo());
    check(!/[?&]v=/.test(url), 'la vetrina intera senza nome non consuma un link personale');
    const c = await online(aperte, b, url);
    await c.waitForSelector('.vt-pezzo');
    b.stato.giu = true;
    await c.reload();
    await c.waitForSelector('.vt-pezzo');
    check(true, 'online, la seconda visita parte da quello che c\'era');
    b.stato.giu = false;
    const vuoto = await online(aperte, b, baseUrl + 'catalogo.html');
    await vuoto.waitForSelector('.vt-stato:not(.hidden)');
    check(/non è ancora collegata/.test((await vt(vuoto, '.vt-stato h3'))[0]), 'senza link la pagina lo dice');
  });

  await section('4. Immagini dal file 3D', async (apri, aperte) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const p = await apri({ bridge: H.createFakeBridge(), initScript: () => Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 }) });
    await giu(p, b, capo);
    await mettiCubo(p, 'PAN-MON-001');
    check((await p.evaluate(() => PVImmagini.mancanti().length)) === 1, 'un progetto con un file 3D aspetta le sue immagini');
    await sync(p);
    // Senza scheda video (come qui) non ci prova a vuoto: se ne accorge, lascia perdere e aspetta che qualcuno lo chieda
    await p.evaluate(() => { PVImmagini.tempi.daSole = 1; PVApp.notify(); });
    await H.waitFor(() => p.evaluate(() => !!localStorage.getItem('pv_resa_lenta') && !PVImmagini.inCorso()), { timeout: 40000, what: 'si accorge che è lento' });
    check((await p.evaluate(() => PVImmagini.mancanti().length)) === 1, 'dove ci vorrebbe troppo non parte da solo, e il progetto resta tra quelli da fare');
    // Chiesto a mano le fa, e intanto la finestra risponde
    const e = await p.evaluate(async () => {
      let u = performance.now();
      let ferma = 0;
      const h = setInterval(() => { const x = performance.now(); ferma = Math.max(ferma, x - u); u = x; }, 20);
      const r = await PVImmagini.fai();
      clearInterval(h);
      return Object.assign(r, { ferma: Math.round(ferma) });
    });
    check(e.fatte === 1 && !e.fallite.length, 'le due immagini nascono dal file 3D' + (e.fallite.length ? ` (${e.fallite[0].perche})` : ''));
    check(e.ferma < 600, `e intanto la finestra non si blocca (al massimo ${e.ferma} ms)`);
    const g = await p.evaluate(() => PVApp.state.parts.find((x) => x.id === 'PAN-MON-001').giro);
    check(g && g.box[0] === 40 && g.box[1] === 30 && g.box[2] === 20, `con le misure vere del pezzo (${g && g.box.slice(0, 3).join(' × ')})`);
    check(b.percorsi().some((x) => x.endsWith('/PAN-MON-001_vetrina.webp')) && b.percorsi().some((x) => x.endsWith('/PAN-MON-001_giro.webp')), 'e vanno nella cartella del progetto su Drive');
    check((await p.evaluate(() => PVImmagini.mancanti().length)) === 0, 'non si rifanno da capo');
    await sync(p);
    await p.evaluate(() => window.PVInterno.apriInvio({ pezzi: ['PAN-MON-001'] }));
    await p.click('#btn-inv-crea');
    await p.waitForSelector('#inv-due:not(.hidden) canvas', { timeout: 15000 });
    const c = await online(aperte, b, await p.evaluate(() => PVInvio.ultimo()));
    await c.waitForSelector('.vt-ripiano:not(.e-foto) > img', { timeout: 15000 });
    await c.click('.vt-pezzo .vt-tocca');
    await c.waitForSelector('.vt-grande .giro.gira', { timeout: 15000 });
    await c.click('.vt-strumenti [data-fai="misure"]');
    await c.waitForFunction(() => { const n = [...document.querySelectorAll(".vt-grande .quota text")].map((x) => x.textContent).join(); const fermo = n && n === window.__quote; window.__quote = n; return fermo; }, null, { polling: 200, timeout: 5000 }); // i numeri salgono, poi si fermano
    const q = await vt(c, '.vt-grande .quota text');
    check(q.some((x) => x === '40 mm') && q.some((x) => x === '20 mm'), `il cliente gira il pezzo e legge le misure (${q.join(', ')})`);
    check(!(await c.evaluate(() => performance.getEntriesByType('resource').some((x) => /\.(stl|3mf)/i.test(x.name)))), 'il file 3D non arriva mai al cliente');
    // colore nuovo, immagini nuove
    await p.evaluate(async () => { const x = await PartDB.getPart('PAN-MON-001'); PVApp.state.filaments[0].colorHex = '#1133cc'; x.filamentId = PVApp.state.filaments[0].id; x.updatedAt = new Date().toISOString(); await PartDB.savePart(x); await window.PVInterno.reloadData(); });
    check((await p.evaluate(() => PVImmagini.mancanti().length)) === 1, 'se cambia il colore del filamento vanno rifatte');
    const prima = await p.evaluate(() => PVApp.state.parts.find((x) => x.id === 'PAN-MON-001').giro.da);
    await p.evaluate(() => { PVImmagini.tempi.daSole = 0; PVApp.notify(); }); // 0 = nessun limite, come su un computer svelto
    await H.waitFor(() => p.evaluate((d) => { const g = PVApp.state.parts.find((x) => x.id === 'PAN-MON-001').giro; return g.da !== d && !!g.fotoDrive; }, prima), { timeout: 90000, what: 'immagini rifatte da sole' });
    check(b.percorsi().filter((x) => x.endsWith('_vetrina.webp')).length === 1, 'su un computer si rifanno da sole, e su Drive restano solo quelle nuove');
    // Un browser che non lascia lavorare fuori dalla finestra le fa lo stesso
    const v = await apri({ bridge: H.createFakeBridge(), initScript: () => Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 }) });
    await v.ctx.route('**/resa_motore.js*', (x) => x.abort());
    await mettiCubo(v, 'PAN-MON-001');
    const f = await v.evaluate(() => PVImmagini.fai());
    check(f.fatte === 1 && !f.fallite.length, 'le crea anche dove il lavoro separato non parte' + (f.fallite.length ? ` (${f.fallite[0].perche})` : ''));
  });

  await section('5. Il link corto', async (apri, aperte) => {
    const b = creaBridge();
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    const p = await apri({ bridge: H.createFakeBridge() });
    await giu(p, b, capo);
    await sync(p);
    await p.evaluate(() => { PVApp.switchView('settings'); window.PVInterno.switchSettingsTab('vetrina'); });
    check(await p.isVisible('#btn-vetrina-accendi'), 'la vetrina si attiva con un pulsante');
    await p.click('#btn-vetrina-accendi');
    await p.waitForSelector('#btn-vetrina-accendi', { state: 'hidden' });
    await p.click('#btn-vetrina-controlla');
    await H.waitFor(async () => /non c'è ancora/.test(await p.textContent('#vetrina-stato')), { what: 'esito del controllo' });
    check(true, 'prima di caricare i file il controllo dice che mancano');
    const scaricati = [];
    p.on('download', (d) => scaricati.push(d));
    await p.click('#btn-vetrina-corto');
    await H.waitFor(() => scaricati.length === 2, { what: 'i due file', timeout: 15000 });
    check(scaricati.map((d) => d.suggestedFilename()).sort().join() === 'vetrina.html,vetrina.jpg', 'si scaricano vetrina.html e vetrina.jpg');
    const html = fs.readFileSync(await scaricati.find((d) => /html$/.test(d.suggestedFilename())).path(), 'utf8');
    check(/og:image" content="http[^"]+vetrina\.jpg"/.test(html) && /Officina Prova/.test(html) && !html.includes(capo) && !html.includes(b.CARTELLA), 'con nome e immagine per WhatsApp, senza chiavi');
    const servi = (ctx) => ctx.route('**/vetrina.html*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
    await servi(p.ctx);
    await p.click('#btn-vetrina-controlla');
    await H.waitFor(async () => /Link corto attivo/.test(await p.textContent('#vetrina-stato')), { what: 'link corto attivo' });
    await p.evaluate(() => window.PVInterno.apriInvio({ pezzi: ['PAN-MON-003'] }));
    await p.fill('#inv-nome', 'Anna');
    await p.click('#btn-inv-crea');
    await p.waitForSelector('#inv-due:not(.hidden) canvas', { timeout: 15000 });
    const url = await p.evaluate(() => PVInvio.ultimo());
    check(/\/vetrina\.html\?[A-Z0-9]{8}$/.test(url), `il link ora è corto (${url.replace(/^.*\//, '')})`);
    const ctx = await browser.newContext({ locale: 'it-IT', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await b.attacca(ctx, H.BRIDGE_URL);
    await servi(ctx);
    const c = await ctx.newPage();
    c.errors = [];
    c.on('pageerror', (e) => c.errors.push(e.message));
    aperte.push({ ctx, page: c });
    await c.goto(url);
    await c.waitForSelector('.vt-pezzo');
    check((await vt(c, '.vt-per'))[0] === 'Per Anna' && (await vt(c, '.vt-pezzo h3')).length === 1, 'e apre la vetrina con il suo pezzo');
  });

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('  ✓')).length}/${log.filter((l) => /^ {2}[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.log(log.join('\n')); console.error(err); process.exit(1); });
