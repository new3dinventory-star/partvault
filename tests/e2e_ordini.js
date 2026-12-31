#!/usr/bin/env node
/*
 * PartVault Studio v10.0.0 — Ordini con più pezzi, Magazzino, sigle delle bobine
 *
 * Esecuzione:  node tests/e2e_ordini.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { openApp, isoDay } = require('./archivio_prova.js');

const log = [];
let failures = 0;
let browser;
let baseUrl;
const PHONE = { width: 390, height: 844 };

function check(cond, msg) {
  log.push(`  ${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
}
async function section(name, fn) {
  if (process.argv[2] && !name.toLowerCase().includes(process.argv[2].toLowerCase())) return;
  log.push(`\n${name}`);
  const aperte = [];
  const apri = async (opts) => { const x = await openApp(browser, baseUrl, opts); x.page.ctx = x.ctx; aperte.push(x); return x.page; };
  try { await fn(apri); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n')[0]); }
  const errs = aperte.flatMap((x) => x.page.errors);
  if (errs.length) check(false, 'errori JavaScript: ' + errs.slice(0, 3).join(' | '));
  for (const x of aperte) await x.ctx.close().catch(() => {});
}
const pausa = (p, ms) => p.waitForTimeout(ms);
const annulla = async (p) => { await p.evaluate(() => [...document.querySelectorAll('.toast-action-btn')].pop().click()); await pausa(p, 500); };
const sync = async (p) => { await p.evaluate(() => PVApp.syncNow({ silent: true })); await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight), { what: 'fine sync' }); await pausa(p, 300); };
const senzaAuto = (p) => p.evaluate(() => { PVApp.state.settings.autoSyncEnabled = false; if (PVApp.state.autoPushTimer) { clearTimeout(PVApp.state.autoPushTimer); PVApp.state.autoPushTimer = null; } });
// le righe dell'ordine di un cliente, in breve: "PAN-MON-001 ×2 Pronto scaffale"
const righe = (p, cliente) => p.evaluate((c) => PVApp.state.printQueue.filter((j) => j.client === c && !j.eliminato).map((j) => `${j.partId.slice(-3)} ×${j.qty} ${j.status}${j.fromStock ? ' scaffale' : ''}`).sort().join(' ; '), cliente);
const lato = (p, sel) => p.evaluate((s) => { const l = document.querySelector('#ord-banco .lato'); const e = s ? l.querySelector(s) : l; return e ? e.innerText.replace(/\s+/g, ' ') : ''; }, sel);
const premiLato = async (p, t) => { await p.evaluate((x) => { const b = [...document.querySelectorAll('#ord-banco .lato button')].find((y) => y.textContent.trim() === x); if (!b) throw new Error('manca il pulsante ' + x); b.click(); }, t); await pausa(p, 600); };
const rigaMag = (p, id) => p.evaluate((x) => { const r = document.querySelector(`#mag-pezzi tr[data-part-id="${x}"]`); return ['.conta b', '.cella-presi', '.cella-liberi'].map((s) => r.querySelector(s).textContent).join('/'); }, id);

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. Un ordine, più pezzi', async (apri) => {
    const p = await apri();
    await p.view('queue');
    await p.ordine({ cliente: 'FitLab', pezzi: ['PAN-MON-001', 'PAN-MON-001', 'PAN-MON-003', 'PAN-MON-003', 'PAN-MON-003'] });
    check(await righe(p, 'FitLab') === '001 ×2 Pronto scaffale ; 003 ×3 In coda', `quello che c'è si prende dallo scaffale, il resto si stampa (${await righe(p, 'FitLab')})`);
    const o = await p.evaluate(() => { const l = PVApp.state.printQueue.filter((j) => j.client === 'FitLab'); return { ordini: new Set(l.map((j) => j.orderId)).size, ref: [...new Set(l.map((j) => j.orderRef))], prezzi: l.map((j) => j.unitPrice).sort().join() }; });
    check(o.ordini === 1 && o.ref.length === 1 && /^ORD-[A-Z0-9]{4}$/.test(o.ref[0]) && o.prezzi === '10,30', `un ordine solo, con la sua sigla e i prezzi di listino (${o.ref[0]})`);
    check(await p.evaluate((r) => [...document.querySelectorAll('#queue-list .ord-riga')].filter((x) => x.textContent.includes(r)).length, o.ref[0]) === 1, 'nell\'elenco è una riga');
    check(/110,00/.test(await lato(p)) && /FitLab/.test(await lato(p)), 'il dettaglio di fianco mostra il totale (2×10 + 3×30)');
    check(await p.stock('PAN-MON-001') === 5, 'i pezzi impegnati restano sullo scaffale fino alla consegna');

    await p.evaluate(() => PVApp.vaiMagazzino('pezzi'));
    await pausa(p, 400);
    check(await rigaMag(p, 'PAN-MON-001') === '5/2/3', `in Magazzino: a scaffale 5, impegnati 2, liberi 3 (${await rigaMag(p, 'PAN-MON-001')})`);
    await p.view('queue');
    await p.ordine({ cliente: 'Palestra Due', pezzi: Array(4).fill('PAN-MON-001'), salva: false });
    check(/e 1 da stampare/.test(await p.textContent('.linea[data-pezzo="PAN-MON-001"] .linea-da')), 'un altro cliente ne chiede 4: 3 liberi, 1 da stampare');
    await p.click('#btn-ord-salva');
    await pausa(p, 500);
    check(await righe(p, 'Palestra Due') === '001 ×1 In coda ; 001 ×3 Pronto scaffale', 'i pezzi promessi a FitLab non vengono presi');
    const refs = await p.evaluate(() => PVApp.state.printQueue.filter((j) => j.orderId).map((j) => j.orderRef));
    check(new Set(refs).size === 2, `ogni ordine ha la sua sigla (${[...new Set(refs)].join(', ')})`);
    // una sigla scritta a mano e già usata
    await p.ordine({ cliente: 'Terzo', pezzi: ['PAN-MON-002'], salva: false });
    await p.evaluate(() => { document.getElementById('ord-altro').open = true; });
    await p.fill('#ord-ref', refs[0]);
    await p.click('#btn-ord-salva');
    await pausa(p, 300);
    check(await p.isOpen('ordine-modal') && await righe(p, 'Terzo') === '', 'una sigla già di un altro ordine viene rifiutata');
  });

  await section('2. Consegnare in due volte', async (apri) => {
    const p = await apri();
    await p.view('queue');
    await p.ordine({ cliente: 'FitLab', pezzi: ['PAN-MON-001', 'PAN-MON-001', 'PAN-MON-003'] });
    const id = await p.evaluate(() => PVApp.state.printQueue.find((j) => j.client === 'FitLab' && j.fromStock).id);
    const g0 = await p.grams('verde');
    await p.evaluate((x) => PVApp.consegnaRighe([x]), id);
    await pausa(p, 500);
    check(await p.stock('PAN-MON-001') === 3 && await p.grams('verde') === g0, 'consegnati i 2 pezzi pronti: scaffale 5 → 3, filamento invariato');
    check(await righe(p, 'FitLab') === '001 ×2 Completato scaffale ; 003 ×1 In coda' && await p.evaluate(() => /FitLab/.test(document.getElementById('queue-list').textContent)), 'l\'ordine resta aperto per quello che manca');
    await annulla(p);
    check(await p.stock('PAN-MON-001') === 5 && await righe(p, 'FitLab') === '001 ×2 Pronto scaffale ; 003 ×1 In coda', '"Annulla" rimette tutto com\'era');
    await p.evaluate(() => { const j = PVApp.state.printQueue.find((x) => x.client === 'FitLab' && !x.fromStock); return PVApp.setJobStatus(j.id, 'Pronto', { skipPreCheck: true }); });
    await pausa(p, 400);
    await p.evaluate(() => PVApp.consegnaRighe(PVApp.state.printQueue.filter((j) => j.client === 'FitLab').map((j) => j.id)));
    await pausa(p, 600);
    check(await p.stock('PAN-MON-001') === 3 && await p.stock('PAN-MON-003') === 0 && await p.grams('verde') === g0 - 20, 'consegnato tutto insieme: scaffale per uno, 20 g di filamento per l\'altro');
    await p.evaluate(() => PVApp.mostraStorico());
    await pausa(p, 400);
    check(await p.evaluate(() => [...document.querySelectorAll('.riga-storico')].filter((x) => /FitLab/.test(x.textContent) && /50,00/.test(x.textContent)).length) === 1, 'nello Storico è un ordine da 50 €');
    await annulla(p);
    check(await p.stock('PAN-MON-001') === 5 && await p.grams('verde') === g0, 'anche la consegna intera si annulla');
  });

  await section('3. Cambiare un ordine già iniziato', async (apri) => {
    const p = await apri();
    await p.view('queue');
    await p.ordine({ cliente: 'FitLab', pezzi: ['PAN-MON-003', 'PAN-MON-003', 'PAN-MON-002'] });
    const id = await p.evaluate(() => PVApp.state.printQueue.find((j) => j.client === 'FitLab' && j.partId === 'PAN-MON-003').id);
    await p.evaluate((x) => PVApp.setJobStatus(x, 'In stampa', { skipPreCheck: true }), id);
    await pausa(p, 400);
    await premiLato(p, 'Modifica');
    await p.fill('.linea[data-pezzo="PAN-MON-003"] .conta input', '5');
    await p.press('.linea[data-pezzo="PAN-MON-003"] .conta input', 'Tab');
    await p.evaluate(() => [...document.querySelectorAll('.linea[data-pezzo="PAN-MON-002"] button')].find((b) => b.textContent === '×').click());
    await p.fill('#ord-client', 'FitLab Milano');
    await p.fill('#ord-data', isoDay(3));
    // intanto, da un'altra parte, la stampa finisce
    await p.evaluate((x) => PVApp.setJobStatus(x, 'Pronto'), id);
    await pausa(p, 300);
    await p.click('#btn-ord-salva');
    await pausa(p, 600);
    check(await righe(p, 'FitLab Milano') === '003 ×2 Pronto ; 003 ×3 In coda', `i 2 già fatti restano, se ne aggiungono 3 (${await righe(p, 'FitLab Milano')})`);
    check(await righe(p, 'FitLab') === '' && await p.evaluate((d) => PVApp.state.printQueue.filter((j) => j.client === 'FitLab Milano').every((j) => j.dueDate === d), isoDay(3)), 'cliente e data valgono per tutto l\'ordine');
    await p.evaluate(() => PVApp.vaiMagazzino('pezzi'));
    await pausa(p, 300);
    check(await rigaMag(p, 'PAN-MON-002') === '5/—/5', 'il pezzo tolto dall\'ordine torna libero');
  });

  await section('4. Da stampare: lo stesso pezzo per più clienti', async (apri) => {
    const p = await apri({ edit: (d) => { Object.assign(d.parts[2], { platePieces: 4, plateMinutes: 100 }); }, viewport: PHONE });
    await p.view('queue');
    await p.ordine({ cliente: 'Uno', pezzi: ['PAN-MON-003', 'PAN-MON-003'] });
    await p.ordine({ cliente: 'Due', pezzi: ['PAN-MON-003', 'PAN-MON-003'] });
    await p.click('#view-queue [data-scheda="stampa"]');
    await pausa(p, 400);
    const testo = await p.evaluate(() => { const l = [...document.querySelectorAll('.lavoro')].find((x) => /Staffa/.test(x.textContent)); return l.innerText.replace(/\s+/g, ' '); });
    check(/Staffa ×4/.test(testo) && /insieme un piatto invece di 2/.test(testo) && /Uno/.test(testo) && /Due/.test(testo), `un lavoro solo, e dice quanto si risparmia (${testo.slice(0, 120)})`);
    await p.evaluate(() => [...document.querySelectorAll('.lavoro button')].find((b) => b.textContent === 'Avvia insieme').click());
    await pausa(p, 700);
    check(await righe(p, 'Uno') === '003 ×2 In stampa' && await righe(p, 'Due') === '003 ×2 In stampa', '"Avvia insieme" li fa partire tutti e due');
    check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sul telefono niente esce dallo schermo');
  });

  await section('5. Ogni bobina ha la sua sigla', async (apri) => {
    const doppie = (d) => {
      d.filaments[1].code = d.filaments[2].code = 'BAM-PETG-NER';
      d.filaments[1].createdAt = new Date(Date.now() - 90 * 864e5).toISOString();
      d.filaments[1].remainingGrams = 400;
      d.filaments[1].availability = 'Disponibile';
    };
    const bridge = H.createFakeBridge({ delay: 10 });
    const a = await apri({ bridge, edit: doppie });
    const b = await apri({ bridge, edit: doppie });
    for (const p of [a, b]) { await sync(p); await senzaAuto(p); }
    for (const p of [a, b, a]) await sync(p);
    const codici = (p) => p.evaluate(() => PVApp.state.filaments.filter((f) => /^nero/.test(f.id)).sort((x, y) => x.id.localeCompare(y.id)).map((f) => f.code + (f.codicePrima ? ` (era ${f.codicePrima})` : '')).join(' | '));
    const ca = await codici(a);
    check(/^BAM-PETG-NER \| [A-Z0-9]{4,6} \(era BAM-PETG-NER\)$/.test(ca), `due bobine con lo stesso codice: la più vecchia lo tiene, l'altra ha una sigla sua (${ca})`);
    check(ca === await codici(b), 'due dispositivi danno alla stessa bobina la stessa sigla');
    await a.evaluate(() => PVApp.vaiMagazzino('bobine'));
    await pausa(a, 400);
    check(/sigla nuova/.test(await a.textContent('#fil-etichette')), 'in Magazzino dice quale etichetta ristampare');
    await a.evaluate(() => [...document.querySelectorAll('#fil-etichette button')].find((x) => x.textContent === 'Già fatto').click());
    await pausa(a, 400);
    check(!await a.isOpen('fil-etichette'), 'fatta la ristampa l\'avviso sparisce');
    for (const p of [a, b]) await sync(p);
    check(!/era/.test(await codici(b)), 'e sparisce anche sull\'altro dispositivo');
    // una sigla scritta a mano già usata
    await a.evaluate(() => PVApp.openFilament('rosso'));
    await pausa(a, 500);
    await a.fill('#fil-code', 'bam-petg-verde');
    check(/È già di/.test(await a.textContent('#fil-code-hint')), 'scrivendo una sigla già usata lo dice subito');
    await a.evaluate(() => document.getElementById('filament-form').requestSubmit());
    await pausa(a, 400);
    check(await a.evaluate(() => PVApp.state.filaments.find((f) => f.id === 'rosso').code) === 'BAM-PETG-ROSSO', 'e non la salva');
    // bobine nuove, una dopo l'altra
    const nuove = await a.evaluate(async () => { const s = new Set(); for (let i = 0; i < 300; i++) s.add(PVSigle.bobina([...s].map((code) => ({ code })))); return s.size; });
    check(nuove === 300, '300 sigle di fila, tutte diverse');
  });

  await section('6. Inventario', async (apri) => {
    const p = await apri({ edit: (d) => { d.parts[0].stockLocation = 'B2'; d.parts[1].stockLocation = 'B2'; d.parts[3].stockLocation = 'C1'; } });
    await p.evaluate(() => PVApp.vaiMagazzino('inventario'));
    await pausa(p, 300);
    await p.click('.inv-posto:has-text("B2")');
    await pausa(p, 300);
    check(await p.evaluate(() => [...document.querySelectorAll('.inv-riga')].map((r) => r.dataset.partId).join()) === 'PAN-MON-001,PAN-MON-002', 'un posto alla volta: solo i pezzi di B2');
    await p.click('.inv-riga[data-part-id="PAN-MON-002"] .inv-atteso');
    await p.fill('.inv-riga[data-part-id="PAN-MON-001"] input', '7');
    // arriva una sincronizzazione mentre si scrive
    await p.evaluate(() => window.PVInterno.reloadData());
    await pausa(p, 300);
    check(await p.inputValue('.inv-riga[data-part-id="PAN-MON-001"] input') === '7' && await p.evaluate(() => document.activeElement.tagName === 'INPUT'), 'se intanto arrivano dati nuovi, quello che si scrive resta');
    await p.press('.inv-riga[data-part-id="PAN-MON-001"] input', 'Enter');
    await pausa(p, 200);
    // si smette, l'app si chiude, e prima di finire esce un pezzo
    await p.reload();
    await H.unlock(p);
    await pausa(p, 500);
    await p.evaluate(() => PVApp.registraMovimento('ricambio', 'PAN-MON-001', { delta: -2, perche: 'Venduto al banco', senzaAnnulla: true }));
    await p.evaluate(() => PVApp.vaiMagazzino('inventario'));
    await pausa(p, 400);
    check(/2 di 2/.test(await p.textContent('#mag-numeri')) && /1 da correggere/.test(await p.textContent('.inv-testa')), 'riaprendo l\'app il conteggio è dov\'era');
    await p.click('.inv-testa .btn-primary');
    await pausa(p, 600);
    check(await p.stock('PAN-MON-001') === 5, `contati 7, usciti 2 prima di salvare: 5 (${await p.stock('PAN-MON-001')})`);
    const m = await p.evaluate(() => PVMovimenti.elenco(PVApp.state.parts.find((x) => x.id === 'PAN-MON-001'), 'ricambio')[0]);
    check(m.perche === 'Inventario' && m.conteggio && m.totale === 5, 'resta scritto nei movimenti');
    await annulla(p);
    check(await p.stock('PAN-MON-001') === 3 && await p.stock('PAN-MON-002') === 5, `"Annulla" toglie solo la correzione (${await p.stock('PAN-MON-001')})`);
  });

  await section('7. Movimenti', async (apri) => {
    const p = await apri();
    await p.evaluate(async () => {
      await PVApp.registraMovimento('ricambio', 'PAN-MON-001', { delta: -2, perche: 'Venduto al banco', senzaAnnulla: true });
      await PVApp.registraMovimento('ricambio', 'PAN-MON-002', { delta: 3, perche: 'Ritrovato', senzaAnnulla: true });
      await PVApp.registraMovimento('bobina', 'verde', { delta: -40, perche: 'Prova', senzaAnnulla: true });
    });
    await p.evaluate(() => PVApp.vaiMagazzino('movimenti'));
    await pausa(p, 400);
    const quanti = () => p.evaluate(() => document.querySelectorAll('#mov-registro .mov-voce-r').length);
    check(await quanti() === 3, 'pezzi e bobine nello stesso registro');
    await p.click('#mov-di [data-k="ricambio"]');
    check(await quanti() === 2, 'solo i pezzi');
    await p.click('#mov-come [data-k="meno"]');
    check(await quanti() === 1 && /Venduto al banco/.test(await p.textContent('#mov-registro')), 'solo le uscite');
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#btn-mov-csv')]);
    const csv = require('fs').readFileSync(await dl.path(), 'utf8').split('\r\n');
    check(csv.length === 2 && /"Pezzo";"PAN-MON-001";"Boccola";" -2";"pz";"3";"Venduto al banco"/.test(csv[1]), `il CSV rispetta i filtri (${csv[1]})`);
  });

  await section('8. Gli ordini di prima', async (apri) => {
    // righe come le scriveva la 9.8: senza ordine, con il Kit, con lo stesso riferimento
    const p = await apri({ edit: (d) => {
      const base = d.queue[0];
      d.queue = [
        Object.assign({}, base, { id: 'a1', client: 'Olimpia', orderRef: 'PO-7', dueDate: '' }),
        Object.assign({}, base, { id: 'a2', client: 'Olimpia', orderRef: 'PO-7', partId: 'PAN-MON-002', partName: 'Perno', dueDate: '', status: 'Pronto' }),
        Object.assign({}, base, { id: 'k1', client: 'Marco', bundleId: 'B', bundleName: 'Kit revisione', bundlePrice: 50, dueDate: '' }),
        Object.assign({}, base, { id: 'k2', client: 'Marco', bundleId: 'B', bundleName: 'Kit revisione', bundlePrice: 50, partId: 'PAN-MON-004', dueDate: '' }),
        Object.assign({}, base, { id: 's1', client: 'Magazzino', dueDate: '' })
      ];
    } });
    await p.view('queue');
    const l = await p.evaluate(() => [...document.querySelectorAll('#queue-list .ord-riga')].map((x) => x.querySelector('strong').textContent.trim()).sort().join());
    check(l === 'Marco,Olimpia,Per il magazzino', `5 righe, 3 ordini (${l})`);
    await p.evaluate(() => PVApp.openJob('a1'));
    await pausa(p, 400);
    await premiLato(p, 'Modifica');
    await p.evaluate(() => { document.getElementById('ord-altro').open = true; });
    await p.fill('#ord-nota', 'Chiamare prima');
    await p.click('#btn-ord-salva');
    await pausa(p, 600);
    const dopo = await p.evaluate(() => PVApp.state.printQueue.filter((j) => j.client === 'Olimpia').map((j) => [j.id, j.orderRef, j.status, j.orderNote, !!j.orderId].join('/')).sort().join(' '));
    check(dopo === 'a1/PO-7/In coda/Chiamare prima/true a2/PO-7/Pronto/Chiamare prima/true', `si modificano senza perdere niente (${dopo})`);
  });

  await browser.close();
  server.close();
  const tot = log.filter((l) => /^ {2}[✓✗]/.test(l)).length;
  console.log(log.join('\n'));
  console.log(`\n${tot - failures}/${tot} verifiche superate`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(log.join('\n')); console.error(err); process.exit(1); });
