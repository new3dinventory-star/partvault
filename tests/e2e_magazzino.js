#!/usr/bin/env node
/*
 * PartVault Studio v9.5 — prove di magazzino a movimenti, storico ordini e copie automatiche
 *
 * Esecuzione:  node tests/e2e_magazzino.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { openApp } = require('./archivio_prova.js');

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
  const apri = async (opts) => { const x = await openApp(browser, baseUrl, opts); aperte.push(x); return x.page; };
  try { await fn(apri); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n')[0]); }
  for (const { ctx, page } of aperte) {
    if (page.errors.length) check(false, 'errori JavaScript: ' + page.errors.join(' | '));
    await ctx.close();
  }
}
const pausa = (p, ms) => p.waitForTimeout(ms);
const sync = async (p) => { await p.evaluate(() => PVApp.syncNow({ silent: true })); await pausa(p, 900); };
const senzaAuto = (p) => p.evaluate(() => { PVApp.state.settings.autoSyncEnabled = false; });
const conferma = async (p) => { await p.click('#confirm-ok-btn'); await pausa(p, 300); };
const giorniFa = (n) => new Date(Date.now() - n * 864e5).toISOString();
const righe = (p) => p.evaluate(() => [...document.querySelectorAll('#mov-lista .mov-riga')].map((x) => [x.querySelector('.mov-delta').textContent, x.querySelector('strong').textContent, x.querySelector('.mov-resta').textContent].join(' | ')));

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. Due dispositivi, stesso scaffale', async (apri) => {
    const bridge = H.createFakeBridge({ delay: 20 });
    const a = await apri({ bridge });
    const b = await apri({ bridge });
    for (const p of [a, b]) { await sync(p); await senzaAuto(p); }
    // ognuno chiude un ordine suo che usa la stessa bobina e lo stesso ricambio
    for (const [p, id, chi] of [[a, 'ja', 'Anna'], [b, 'jb', 'Bruno']]) {
      await p.evaluate(async ({ id, chi }) => {
        const now = new Date().toISOString();
        PVApp.state.printQueue.push({ id, partId: 'PAN-MON-004', partName: 'Distanziale', client: chi, qty: 1, filamentId: 'verde', status: 'Pronto', createdAt: now, updatedAt: now });
        await PVApp.closeJob(id, true);
      }, { id, chi });
      await pausa(p, 400);
    }
    // tutti e due chiudono anche lo stesso ordine
    for (const p of [a, b]) { await p.evaluate(() => PVApp.closeJob('normale', true)); await pausa(p, 400); }
    for (const p of [a, b, a, b]) await sync(p);
    for (const [chi, p] of [['A', a], ['B', b]]) {
      const g = await p.grams('verde');
      const s = await p.stock('PAN-MON-004');
      check(g === 840, `dispositivo ${chi}: tre stampe da 20 g tolte dalla bobina, 900 → 840 (${g})`);
      check(s === 8, `dispositivo ${chi}: tre pezzi a scaffale in più, 5 → 8, l'ordine chiuso da entrambi conta una volta (${s})`);
    }
    await a.evaluate(() => PVMagazzino.apriMovimenti('ricambio', 'PAN-MON-004'));
    const l = await righe(a);
    check(l.length === 3 && /Anna/.test(l.join()) && /Bruno/.test(l.join()), `ognuno vede anche i movimenti dell'altro (${l.length} righe)`);
    const n0 = bridge.drive.log.filter((x) => x === 'writeCatalog').length;
    for (const p of [a, b, a, b]) await sync(p);
    check(bridge.drive.log.filter((x) => x === 'writeCatalog').length === n0, 'a riposo la sync non riscrive il catalogo');
  });

  await section('2. Finestra Movimenti', async (apri) => {
    const p = await apri({ viewport: PHONE });
    await p.view('catalog');
    await p.evaluate(() => document.querySelector('#catalog-grid .part-card[data-part-id="PAN-MON-004"] .card-brand-row').click());
    await pausa(p, 700);
    await p.click('[data-dp-act="movimenti"]');
    await pausa(p, 500);
    check(await p.isOpen('mov-modal') && /Ancora nessun movimento/.test(await p.textContent('#mov-vuota')), 'si apre dal pannello rapido');
    await p.click('#mov-modal [data-passo="1"]');
    await p.click('#mov-salva');
    await pausa(p, 600);
    check(await p.stock('PAN-MON-004') === 7 && await p.textContent('#mov-tot') === '7', 'carico di 2: 5 → 7');
    await p.click('[data-verso="meno"]');
    await p.click('.mov-voce:has-text("Venduti al banco")');
    await p.fill('#mov-qta', '3');
    await p.fill('#mov-nota', 'Mario');
    await p.click('#mov-salva');
    await pausa(p, 600);
    const l = await righe(p);
    check(l[0] === '−3 | Venduti al banco: Mario | 4' && l[1] === '+2 | Stampati | 7', `le righe dicono quanto, perché e cosa resta (${l.join(' ; ')})`);
    await p.click('[data-verso="meno"]');
    await p.fill('#mov-qta', '9');
    await p.click('#mov-salva');
    await pausa(p, 400);
    check(await p.stock('PAN-MON-004') === 4 && /solo 4/.test((await p.toasts()).join()), 'non fa scaricare più pezzi di quanti ce ne sono');
    await p.click('[data-verso="conta"]');
    await p.fill('#mov-qta', '10');
    await p.click('#mov-salva');
    await pausa(p, 500);
    check(await p.stock('PAN-MON-004') === 10, 'conteggio: il totale diventa 10');
    await p.evaluate(() => [...document.querySelectorAll('.toast-action-btn')].pop().click());
    await pausa(p, 500);
    check(await p.stock('PAN-MON-004') === 4, '"Annulla" riporta a 4');
    await p.evaluate(() => history.back());
    await pausa(p, 600);
    check(!await p.isOpen('mov-modal') && p.url().startsWith('http'), 'Indietro chiude la finestra');
    // tocchi su + e -
    for (let i = 0; i < 4; i++) await p.evaluate(() => document.querySelector('#catalog-detail-panel [data-dp-act="stock-inc"]').click());
    await pausa(p, 500);
    await p.evaluate(() => PVMagazzino.apriMovimenti('ricambio', 'PAN-MON-004'));
    check((await righe(p))[0].startsWith('+4 | A mano') && await p.stock('PAN-MON-004') === 8, 'quattro tocchi sul + fanno una riga sola');

    await p.evaluate(() => PVMagazzino.apriMovimenti('bobina', 'verde'));
    await pausa(p, 300);
    await p.click('[data-verso="meno"]');
    await p.click('.mov-voce:has-text("Stampa fallita")');
    await p.fill('#mov-qta', '800');
    await p.click('#mov-salva');
    await pausa(p, 500);
    const f = await p.evaluate(() => { const x = PVApp.state.filaments.find((y) => y.id === 'verde'); return [x.remainingGrams, x.availability].join(); });
    check(f === '100,In esaurimento', `bobina: una stampa fallita da 800 g, 900 → 100, e risulta in esaurimento (${f})`);
  });

  await section('3. Giacenza cambiata da scheda, pesata, riapertura', async (apri) => {
    const p = await apri();
    await p.evaluate(() => PVApp.closeJob('normale', true));
    await pausa(p, 500);
    await p.evaluate(() => PVApp.setJobStatus('normale', 'Pronto'));
    await pausa(p, 500);
    await p.evaluate(() => PVApp.closeJob('normale', true));
    await pausa(p, 500);
    await p.view('catalog');
    await p.evaluate(() => PVApp.openPart('PAN-MON-004'));
    await pausa(p, 400);
    await p.evaluate(() => document.getElementById('btn-psm-edit').click());
    await pausa(p, 700);
    await p.evaluate(() => { document.getElementById('f-stock').value = '20'; document.getElementById('part-form').requestSubmit(); });
    await pausa(p, 900);
    const l = await p.evaluate(() => PVMovimenti.elenco(PVApp.state.parts.find((x) => x.id === 'PAN-MON-004'), 'ricambio').map((r) => `${r.delta} ${r.perche} ${r.totale}`));
    check(l.join(' ; ') === '14 Corretta nella scheda 20 ; 1 Ordine Marco 6 ; -1 Annullato: Ordine Marco 5 ; 1 Ordine Marco 6', `chiuso, riaperto, richiuso, corretto a mano (${l.join(' ; ')})`);
  });

  const vendite = (d) => {
    const base = { qty: 1, status: 'Completato', closedResolution: 'Consegnato al cliente' };
    d.queue.push(
      Object.assign({}, base, { id: 'v1', partId: 'PAN-MON-001', partName: 'Boccola', client: 'Palestra Olimpia', qty: 2, unitPrice: 12, completedAt: giorniFa(5), updatedAt: giorniFa(5), deleted: true }), // archiviato con una versione precedente
      Object.assign({}, base, { id: 'v2', partId: 'PAN-MON-002', partName: 'Perno', client: 'FitLab', unitPrice: 20, completedAt: giorniFa(200), updatedAt: giorniFa(200), deleted: true }),
      Object.assign({}, base, { id: 'v3', partId: 'PAN-MON-003', partName: 'Staffa', client: '', qty: 4, unitPrice: 30, closedResolution: '+4 in Stock', completedAt: giorniFa(8), updatedAt: giorniFa(8), deleted: true }),
      Object.assign({}, base, { id: 'v4', partId: 'PAN-MON-003', partName: 'Staffa', client: 'Cancellato', unitPrice: 99, completedAt: giorniFa(3), updatedAt: giorniFa(3), deleted: true, eliminato: true }),
      Object.assign({}, base, { id: 'k1', bundleId: 'B', bundleName: 'Kit revisione', bundlePrice: 50, partId: 'PAN-MON-001', client: 'Olimpia', completedAt: giorniFa(9), updatedAt: giorniFa(9), deleted: true }),
      Object.assign({}, base, { id: 'k2', bundleId: 'B', bundleName: 'Kit revisione', bundlePrice: 50, partId: 'PAN-MON-002', client: 'Olimpia', completedAt: giorniFa(9), updatedAt: giorniFa(9), deleted: true })
    );
  };
  const elenco = (p) => p.evaluate(() => [...document.querySelectorAll('.riga-storico')].map((x) => x.querySelector('strong').textContent + ' ' + x.querySelector('.ord-ref ~ span, .ord-chi small > span').textContent + ' ' + x.querySelector('.st-conto').textContent.replace(/\s/g, ' ')));
  const numeri = (p) => p.evaluate(() => document.getElementById('ord-numeri').innerText.replace(/\s+/g, ' '));

  await section('4. Storico ordini', async (apri) => {
    const p = await apri({ edit: vendite });
    await p.view('queue');
    await p.click('#view-queue [data-scheda="storico"]');
    await pausa(p, 400);
    const l = await elenco(p);
    check(l.join(' ; ') === 'Palestra Olimpia 2× Boccola 24,00 € ; Olimpia Kit revisione 50,00 €', `si vedono anche gli ordini archiviati in passato, il Kit è una riga (${l.join(' ; ')})`);
    check(await numeri(p) === '74,00 € venduto 2 ordini 4 pezzi', `totale del periodo (${await numeri(p)})`);
    await p.selectOption('#st-periodo', 'tutto');
    await p.selectOption('#st-tipo', 'tutti');
    await pausa(p, 300);
    const t = await elenco(p);
    check(t.length === 4 && !t.join().includes('99') && t.join().includes('+4 a scaffale'), `da sempre: 4 righe, senza quelli eliminati (${t.join(' ; ')})`);
    check((await numeri(p)).startsWith('94,00 €'), 'i pezzi fatti per il magazzino non contano nel venduto');
    await p.click('#search-input'); // si sblocca al primo tocco
    await p.fill('#search-input', 'olimpia');
    await pausa(p, 500);
    check((await elenco(p)).length === 2, 'la ricerca in alto filtra anche lo storico');
    await p.fill('#search-input', '');
    await pausa(p, 400);
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#btn-st-csv')]);
    const csv = require('fs').readFileSync(await dl.path(), 'utf8');
    check(csv.split('\r\n').length === 6 && /"Palestra Olimpia".*"12,00";"24,00";"Consegnato"/.test(csv), 'esporta il CSV');
    await p.evaluate(() => document.querySelector('.riga-storico .st-rio').click());
    await pausa(p, 500);
    const j = await p.evaluate(() => { const x = PVApp.state.printQueue[PVApp.state.printQueue.length - 1]; return [x.client, x.partId, x.qty, x.unitPrice, x.status, !!x.fromStock, !!x.deleted, x.completedAt || ''].join(); });
    check(j === 'Palestra Olimpia,PAN-MON-001,2,12,Pronto,true,false,', `"Riordina" ripete cliente, quantità e prezzo di allora, e prende quello che c'è a scaffale (${j})`);
    // un ordine consegnato passa da solo nello storico
    await p.evaluate(() => PVApp.closeJob('normale', false));
    await pausa(p, 500);
    await p.evaluate(() => PVApp.vaiOrdini('ordini'));
    await pausa(p, 300);
    check(await p.evaluate(() => document.querySelectorAll('#queue-list [data-ordine]').length > 0 && !document.querySelector('#queue-list [data-job-id="normale"]') && !/Distanziale/.test(document.getElementById('queue-list').textContent)), 'un ordine consegnato esce dagli Ordini senza doverlo archiviare');
    await p.evaluate(() => PVApp.mostraStorico());
    await pausa(p, 300);
    check((await elenco(p))[0].includes('Distanziale'), 'e compare nello storico');
    await p.click('.riga-storico .tasto-altro');
    await pausa(p, 200);
    await p.click('#pv-fil-menu >> text=Togli dallo storico');
    await pausa(p, 300);
    await conferma(p);
    check(!(await elenco(p)).join().includes('Distanziale'), '"Togli dallo storico" lo toglie');
  });

  await section('5. Copie automatiche', async (apri) => {
    const bridge = H.createFakeBridge({ delay: 10 });
    const a = await apri({ bridge });
    const b = await apri({ bridge });
    for (const p of [a, b]) { await sync(p); await senzaAuto(p); }
    const copie = () => [...bridge.drive.files.values()].filter((f) => /Copie di sicurezza/.test(f.dir) && !f.trashed);
    for (const p of [a, b, a]) { await p.evaluate(() => PVCopie.controlla()); await pausa(p, 300); }
    check(copie().length === 1 && /_4-schede\.json$/.test(copie()[0].name), `una copia sola su Drive anche con due dispositivi (${copie().map((f) => f.name).join()})`);
    check((await a.evaluate(() => PVCopie.tutte())).length === 1, 'e una su questo dispositivo');
    const dentro = Buffer.from(copie()[0].base64, 'base64').toString('utf8');
    check(!/pinHash|bridgeSecret|geminiApiKey/.test(dentro) && JSON.parse(dentro).parts.length === 4, 'dentro ci sono i dati, non PIN e chiavi');
    // una settimana dopo
    await a.evaluate(async () => { await PVApp.registraMovimento('ricambio', 'PAN-MON-001', { delta: 1, senzaAnnulla: true }); await PVApp.salvaImpostazione('ultimaCopiaAuto', Date.now() - 8 * 864e5); });
    const f0 = copie()[0];
    f0.name = f0.name.replace(/\d{4}-\d\d-\d\d/, new Date(Date.now() - 8 * 864e5).toISOString().slice(0, 10));
    await a.evaluate(() => PVCopie.controlla());
    await pausa(a, 400);
    check(copie().length === 2, 'dopo una settimana ne fa un\'altra');
    await a.evaluate(async () => { for (let i = 0; i < 12; i++) { await PVCopie.crea({ forzata: true }); await new Promise((r) => setTimeout(r, 5)); } });
    const qui = await a.evaluate(async () => (await PartDB.getCache('pv_copie_v1')).value.length);
    check(qui === 5 && copie().length <= 10, `tiene le ultime (${qui} qui, ${copie().length} su Drive)`);
  });

  await section('6. Recuperare da una copia', async (apri) => {
    const bridge = H.createFakeBridge({ delay: 10 });
    const p = await apri({ bridge });
    await p.evaluate(() => { PVApp.state.settings.syncMedia = 'all'; });
    await sync(p);
    await pausa(p, 1500);
    await senzaAuto(p);
    const suDrive = await p.evaluate(async () => (await PartDB.getPart('PAN-MON-002')).photos[0].driveFileId);
    await p.evaluate(() => PVCopie.crea({ forzata: true }));
    // qualcuno elimina un ricambio e un ordine, e intanto si lavora
    await p.evaluate(() => PVApp.openPart('PAN-MON-002'));
    await pausa(p, 400);
    await p.evaluate(() => document.getElementById('btn-psm-edit').click());
    await pausa(p, 700);
    await p.evaluate(() => document.getElementById('btn-delete-part').click());
    await pausa(p, 300);
    await conferma(p);
    await pausa(p, 400);
    await p.evaluate(async () => {
      const q = await PartDB.getPart('PAN-MON-002');
      delete q.undoPendingUntil; // passato il tempo per annullare
      await PartDB.savePart(q);
      await PVApp.registraMovimento('ricambio', 'PAN-MON-001', { delta: 3, senzaAnnulla: true });
    });
    await sync(p);
    const via = await p.evaluate(async () => [(await PartDB.getPart('PAN-MON-002')).deleted, (await PartDB.getAllFiles()).filter((f) => f.partId === 'PAN-MON-002').length].join());
    check(!!suDrive && via === 'true,0' && bridge.drive.files.get(suDrive).trashed, 'scheda eliminata, foto tolta dal dispositivo e nel cestino di Drive');
    await p.evaluate(async () => { const c = (await PVCopie.tutte())[0]; PVCopie.usa(c, 'recupera'); });
    await pausa(p, 700);
    const msg = await p.textContent('#confirm-message');
    await conferma(p);
    await pausa(p, 1200);
    await sync(p);
    await pausa(p, 800);
    const dopo = await p.evaluate(async () => {
      const q = await PartDB.getPart('PAN-MON-002');
      const f = q.photos[0] && await PartDB.getFile(q.photos[0].id);
      return { viva: !q.deleted, foto: !!(f && f.blob && f.blob.size), drive: q.photos[0] && q.photos[0].driveFileId, altro: Number((await PartDB.getPart('PAN-MON-001')).stock) };
    });
    check(/1 progetto/.test(msg) && /PAN-MON-002/.test(msg), 'dice prima che cosa rimette');
    check(dopo.viva && dopo.foto, 'la scheda torna con la sua foto, ripresa dal cestino di Drive');
    check(dopo.drive && dopo.drive !== suDrive && !bridge.drive.files.get(dopo.drive).trashed, 'e la foto viene ricaricata su Drive');
    check(dopo.altro === 8, `il lavoro fatto dopo non si tocca (giacenza ${dopo.altro})`);

    // senza Drive: le foto restano quelle del dispositivo
    const q = await apri();
    await q.evaluate(() => PVCopie.crea({ forzata: true }));
    await q.evaluate(async () => { const now = new Date().toISOString(); for (const x of PVApp.state.parts) { x.name = 'ROVINATO'; x.updatedAt = now; await PartDB.savePart(x); } await PVApp.registraMovimento('ricambio', 'PAN-MON-001', { delta: 4, senzaAnnulla: true }); });
    await q.evaluate(async () => { const c = (await PVCopie.tutte())[0]; PVCopie.usa(c, 'replace'); });
    await pausa(q, 600);
    await conferma(q);
    await pausa(q, 1500);
    const r = await q.evaluate(async () => { const l = await PartDB.getAllParts(); const f = await Promise.all(l.map((x) => PartDB.getFile(x.photos[0].id))); return [l.map((x) => x.name).sort().join(), f.filter((x) => x && x.blob && x.blob.size).length, Number(l.find((x) => x.id === 'PAN-MON-001').stock)].join(' | '); });
    check(r === 'Boccola,Distanziale,Perno,Staffa | 4 | 5', `"Torna a questa copia" senza Drive: nomi, foto e giacenze (${r})`);
  });

  await browser.close();
  server.close();
  console.log('PartVault — magazzino, storico e copie' + (process.env.PV_APP_DIR ? ` (${H.APP_DIR})` : ''));
  console.log(log.join('\n'));
  const total = log.filter((l) => /^ {2}[✓✗]/.test(l)).length;
  console.log(`\n${total - failures}/${total} verifiche superate`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
