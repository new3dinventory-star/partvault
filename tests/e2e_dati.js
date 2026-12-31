#!/usr/bin/env node
/*
 * PartVault Studio v9.4.1 — prove sui dati e sull'uso da telefono
 *
 * Una verifica per ogni difetto corretto nella 9.4.1. Con la 9.4.0 falliscono:
 *   PV_APP_DIR=../PartVault-9.4.0 node tests/e2e_dati.js
 *
 * Esecuzione:  node tests/e2e_dati.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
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

// ---------- azioni ----------
const pausa = (p, ms) => p.waitForTimeout(ms);
const sync = async (p) => { await p.evaluate(() => PVApp.syncNow({ silent: true })); await pausa(p, 900); };
const conferma = (p) => p.evaluate(() => { if (!document.getElementById('confirm-modal').classList.contains('hidden')) document.getElementById('confirm-ok-btn').click(); });
const schede = (p) => p.evaluate(async () => (await PartDB.getAllParts()).map((x) => `${x.id} ${x.name}`).sort());
const senzaAuto = (p) => p.evaluate(() => { PVApp.state.settings.autoSyncEnabled = false; });

async function creaScheda(p, nome, marca = 'Panatta', modello = 'Monolith') {
  await p.view('catalog');
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('n');
  await pausa(p, 600);
  await p.fill('#f-name', nome);
  await p.fill('#f-brand', marca);
  await p.press('#f-brand', 'Tab');
  await p.fill('#f-model', modello);
  await p.press('#f-model', 'Tab');
  await pausa(p, 200);
  const mostrato = await p.inputValue('#f-id');
  await p.evaluate(() => document.getElementById('part-form').requestSubmit());
  await pausa(p, 800);
  const salvato = await p.evaluate((n) => (PVApp.state.parts.find((x) => x.name === n) || {}).id, nome);
  return { mostrato, salvato };
}
async function apriScheda(p, id) {
  await p.view('catalog');
  await p.evaluate((x) => PVApp.openPart(x), id);
  await pausa(p, 400);
  await p.evaluate(() => document.getElementById('btn-psm-edit').click());
  await pausa(p, 800);
}
async function salvaScheda(p) {
  await p.evaluate(() => document.getElementById('part-form').requestSubmit());
  await pausa(p, 900);
}
async function indietro(p) {
  await p.evaluate(() => history.back());
  await pausa(p, 700);
  return p.url().startsWith('http');
}

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. Telefono: il "+" degli Ordini', async (apri) => {
    const p = await apri({ viewport: PHONE });
    await p.view('queue');
    let aperture = 0;
    for (let i = 0; i < 3; i++) {
      await p.click('#pv-fab', { timeout: 3000 });
      await pausa(p, 600);
      if (!await p.isOpen('ordine-modal')) break;
      aperture++;
      await p.ordine({ cliente: 'Cliente ' + i, pezzi: ['PAN-MON-001'] });
      await pausa(p, 300);
    }
    check(aperture === 3 && new Set(await p.evaluate(() => PVApp.state.printQueue.filter((j) => /^Cliente \d$/.test(j.client)).map((j) => j.orderId))).size === 3, `tre ordini di fila con il "+" (${aperture} riusciti)`);
    for (const viewport of [PHONE, { width: 360, height: 640 }, { width: 820, height: 1180 }]) {
      const q = await apri({ viewport });
      await q.view('queue');
      await q.evaluate(() => PVApp.newJobForPart('PAN-MON-001'));
      await pausa(q, 500);
      await q.fill('#ord-client', 'Cliente');
      await q.click('#btn-ord-salva');
      await pausa(q, 600);
      const libero = await q.evaluate(() => {
        const f = document.getElementById('pv-fab').getBoundingClientRect();
        const t = document.querySelector('.toast').getBoundingClientRect();
        const sopra = document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2);
        return !!sopra.closest('#pv-fab') && (t.bottom < f.top || t.right < f.left);
      });
      check(libero, `${viewport.width} px: l'avviso dell'ordine creato non copre il "+"`);
    }
    check(await p.evaluate(() => !document.getElementById('pv-fab-voci') && !document.querySelector('.pv-fab-voce')), 'nessun menu nascosto in fondo alla pagina');
    const cosa = [];
    for (const [vista, scheda, finestra] of [['catalog', '', 'editor-modal'], ['magazzino', 'bobine', 'filament-modal'], ['magazzino', 'pezzi', '']]) {
      await p.view(vista);
      if (scheda) { await p.evaluate((x) => PVApp.vaiMagazzino(x), scheda); await pausa(p, 300); }
      await p.click('#pv-fab', { timeout: 3000 });
      await pausa(p, 600);
      cosa.push(finestra ? await p.isOpen(finestra) : await p.evaluate(() => [...document.querySelectorAll('.modal-backdrop:not(.hidden)')].map((x) => x.id).join()));
      await p.keyboard.press('Escape');
      await pausa(p, 500);
    }
    check(cosa[0] === true && cosa[1] === true && !!cosa[2], `il "+" fa la cosa giusta in ogni sezione (${cosa.join(', ')})`);
  });

  await section('2. A riposo l\'app non lavora di continuo', async (apri) => {
    for (const viewport of [PHONE, { width: 1440, height: 900 }]) {
      const p = await apri({ viewport });
      const attive = [];
      for (const v of ['dashboard', 'catalog', 'queue', 'magazzino', 'assets', 'settings']) {
        await p.view(v);
        await pausa(p, 1500);
        const n = await p.evaluate(() => new Promise((fine) => {
          let k = 0;
          const o = new MutationObserver((l) => { k += l.length; });
          o.observe(document.body, { subtree: true, attributes: true, childList: true });
          setTimeout(() => { o.disconnect(); fine(k); }, 1000);
        }));
        if (n > 12) attive.push(`${v} ${n}/s`);
      }
      check(!attive.length, `${viewport.width} px: nessuna schermata si aggiorna da sola` + (attive.length ? ` (${attive.join(', ')})` : ''));
    }
  });

  await section('3. Ripristino dal backup con la sync attiva', async (apri) => {
    const bridge = H.createFakeBridge({ delay: 20 });
    const p = await apri({ bridge });
    const altro = await apri({ bridge });
    await sync(p);
    await sync(altro);
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.evaluate(() => document.getElementById('btn-export-json').click())]);
    const file = await dl.path();
    // danni dopo il backup: nomi, prezzi, bobina, una foto in meno e una scheda in più
    await p.evaluate(async () => {
      const now = new Date().toISOString();
      for (const q of PVApp.state.parts) { q.price = 1; q.name = 'ROVINATO'; q.updatedAt = now; await PartDB.savePart(q); }
      const f = PVApp.state.filaments.find((x) => x.id === 'verde');
      f.remainingGrams = 5;
      f.updatedAt = now;
      await Platform.setStorage('filaments_v1', PVApp.state.filaments);
    });
    await apriScheda(p, 'PAN-MON-002');
    await p.evaluate(() => { const b = [...document.querySelectorAll('#editor-photos-grid button, #editor-modal .photo-item button, #editor-modal [title*="limina"], #editor-modal [title="Rimuovi"]')].find((x) => /×|Elimina|Rimuovi/.test(x.textContent + x.title) && x.id !== 'btn-delete-part'); if (b) b.click(); });
    await pausa(p, 300);
    await salvaScheda(p);
    const fotoTolta = await p.evaluate(async () => (await PartDB.getPart('PAN-MON-002')).photos.length) === 0;
    await creaScheda(p, 'Scheda di troppo');
    await sync(p);
    await sync(altro);
    const scarichi = [];
    p.on('download', (d) => scarichi.push(d.suggestedFilename()));
    await p.evaluate(() => document.getElementById('btn-import-replace').click());
    await pausa(p, 300);
    await conferma(p);
    await p.setInputFiles('#import-file-input', file);
    await pausa(p, 700);
    const avviso = await p.textContent('#confirm-message');
    await conferma(p);
    await pausa(p, 3500);
    await sync(p);
    await sync(altro);
    await sync(p);
    const giusto = async (q) => q.evaluate(async () => {
      const l = await PartDB.getAllParts();
      const f = PVApp.state.filaments.find((x) => x.id === 'verde');
      return { nomi: l.map((x) => x.name).sort().join(), prezzi: l.map((x) => x.price).sort((a, b) => a - b).join(), g: f.remainingGrams, foto: l.find((x) => x.id === 'PAN-MON-002').photos.length };
    });
    for (const [chi, q] of [['questo dispositivo', p], ['l\'altro dispositivo', altro]]) {
      const r = await giusto(q);
      check(r.nomi === 'Boccola,Distanziale,Perno,Staffa' && r.prezzi === '10,20,30,40' && r.g === 900, `${chi}: tornano nomi, prezzi e grammi del backup (${r.nomi}; ${r.g} g)`);
      check(fotoTolta && r.foto === 1, `${chi}: torna anche la foto eliminata dopo il backup`);
    }
    check(/Una scheda/.test(avviso) && /Drive/.test(avviso), 'prima di sostituire dice quante schede verranno eliminate, anche da Drive');
    check(scarichi.some((n) => /Prima-del-ripristino/.test(n)), 'prima salva una copia dell\'archivio');
  });

  await section('4. Due dispositivi danno lo stesso codice a pezzi diversi', async (apri) => {
    const bridge = H.createFakeBridge({ delay: 20 });
    const a = await apri({ bridge });
    const b = await apri({ bridge });
    for (const p of [a, b]) { await sync(p); await senzaAuto(p); }
    await creaScheda(a, 'Puleggia grande');
    await creaScheda(b, 'Manopola rossa');
    await b.evaluate(() => PVApp.newJobForPart('PAN-MON-005'));
    await pausa(b, 400);
    await b.ordine({ cliente: 'Cliente manopola' });
    await pausa(b, 500);
    await sync(a);
    await sync(b);
    const avviso = (await b.toasts()).join(' | ');
    await sync(a);
    const attese = ['PAN-MON-005 Puleggia grande', 'PAN-MON-006 Manopola rossa'];
    for (const [n, p] of [['A', a], ['B', b]]) {
      const l = await schede(p);
      check(attese.every((x) => l.includes(x)) && l.length === 6, `dispositivo ${n}: ci sono tutte e due (${l.slice(4).join(', ')})`);
    }
    const ordine = await a.evaluate(() => (PVApp.state.printQueue.find((j) => j.client === 'Cliente manopola') || {}).partId);
    check(ordine === 'PAN-MON-006', `l'ordine della manopola segue il suo pezzo (${ordine})`);
    check(/Manopola rossa.*PAN-MON-006/.test(avviso), 'il dispositivo avvisa del nuovo codice');
  });

  await section('5. Codici: eliminazione, riuso, cambio', async (apri) => {
    let p = await apri();
    await apriScheda(p, 'PAN-MON-004');
    await p.evaluate(() => document.getElementById('btn-delete-part').click());
    await pausa(p, 400);
    check(/ordine ancora aperto/.test(await p.textContent('#confirm-message')), 'eliminando un ricambio avvisa che ha un ordine aperto');
    await conferma(p);
    await pausa(p, 700);
    const nuova = await creaScheda(p, 'Pezzo nuovo');
    check(nuova.salvato === 'PAN-MON-005', `il codice eliminato non si riusa (${nuova.salvato})`);

    p = await apri();
    await p.evaluate(async () => { PVApp.state.kitTemplates.push({ id: 'k1', name: 'Kit', defaultPrice: '', notes: '', items: [{ partId: 'PAN-MON-001', qtyPerKit: 1 }] }); });
    await apriScheda(p, 'PAN-MON-001');
    await p.fill('#f-model', 'Inclusive');
    await p.press('#f-model', 'Tab');
    await pausa(p, 200);
    await p.evaluate(() => document.getElementById('btn-regen-id').click());
    await pausa(p, 200);
    const codice = await p.inputValue('#f-id');
    await salvaScheda(p);
    const j = await p.job('scaduto');
    check(codice !== 'PAN-MON-001' && j.partId === codice, `cambiando codice l'ordine lo segue (${j.partId})`);
    check(await p.evaluate(() => PVApp.state.kitTemplates[0].items[0].partId) === codice, 'lo segue anche il modello di Kit');
    await p.evaluate(() => PVApp.closeJob('scaduto', true));
    await pausa(p, 600);
    check(await p.stock(codice) === 6, '"+1 Stock" sull\'ordine aumenta la giacenza giusta (5 → 6)');

    // ordini rimasti sul vecchio codice da una versione precedente
    p = await apri();
    await p.evaluate(async () => {
      const x = await PartDB.getPart('PAN-MON-002');
      await PartDB.savePart(Object.assign({}, x, { id: 'PAN-INC-001', model: 'Inclusive' }));
      await PartDB.savePart(Object.assign({}, x, { deleted: true, driveCleaned: false, photos: [] }));
    });
    await p.reload();
    await H.unlock(p);
    await pausa(p, 600);
    check((await p.job('oggi')).partId === 'PAN-INC-001', 'gli ordini rimasti indietro con la 9.4.0 si riallineano all\'apertura');

    p = await apri();
    await p.evaluate(() => { PVApp.state.settings.idFormat = 'alnum-rand'; });
    const r = await creaScheda(p, 'Codice casuale');
    check(r.mostrato === r.salvato, `codice alfanumerico: quello mostrato è quello salvato (${r.mostrato} / ${r.salvato})`);
  });

  await section('6. Finestre aperte da prima: si salva solo quello che si cambia', async (apri) => {
    let p = await apri();
    await apriScheda(p, 'PAN-MON-004');
    await p.evaluate(() => PVApp.adjustStock('PAN-MON-004', 7));
    await pausa(p, 400);
    await p.evaluate(() => { document.getElementById('f-notes').value = 'solo una nota'; });
    await salvaScheda(p);
    const s = await p.evaluate(async () => { const x = await PartDB.getPart('PAN-MON-004'); return [Number(x.stock), x.notes]; });
    check(s[0] === 12 && s[1] === 'solo una nota', `scheda ricambio: resta la giacenza nuova, si salva la nota (${s.join(', ')})`);

    p = await apri();
    await p.evaluate(() => PVApp.openFilament('verde'));
    await pausa(p, 500);
    await p.evaluate(() => PVApp.closeJob('normale', false));
    await pausa(p, 600);
    const g = await p.grams('verde');
    await p.evaluate(() => { document.getElementById('fil-notes').value = 'nota bobina'; document.getElementById('filament-form').requestSubmit(); });
    await pausa(p, 500);
    const f = await p.evaluate(() => { const x = PVApp.state.filaments.find((y) => y.id === 'verde'); return [x.remainingGrams, x.notes]; });
    check(g === 880 && f[0] === 880 && f[1] === 'nota bobina', `bobina: restano i grammi scalati dall'ordine (${f.join(', ')})`);

    p = await apri();
    await p.evaluate(() => PVApp.dettagliRiga('oggi'));
    await pausa(p, 500);
    await p.evaluate(() => PVApp.setJobStatus('oggi', 'Pronto'));
    await pausa(p, 300);
    await p.evaluate(() => { document.getElementById('jq-notes').value = 'nota ordine'; document.getElementById('queue-form').requestSubmit(); });
    await pausa(p, 500);
    const o = await p.job('oggi');
    check(o.status === 'Pronto' && o.notes === 'nota ordine', `ordine: resta lo stato arrivato dalla stampante (${o.status})`);

    p = await apri();
    await p.evaluate(() => PVApp.openFilament('nero1'));
    await pausa(p, 500);
    await p.fill('#fil-remaining-g', '900');
    await p.evaluate(() => document.getElementById('filament-form').requestSubmit());
    await pausa(p, 500);
    check(await p.evaluate(() => PVApp.state.filaments.find((x) => x.id === 'nero1').availability) === 'Disponibile', 'una bobina finita e riempita torna "Disponibile"');
  });

  await section('7. Preventivi, Kit, doppio clic', async (apri) => {
    let p = await apri();
    await p.view('catalog');
    const scegli = (id) => p.evaluate((x) => document.querySelector(`#catalog-grid [data-action="toggle-quote"][data-part-id="${x}"]`).click(), id);
    const apriPrev = async () => { await p.click('#btn-open-quote-builder'); await pausa(p, 300); };
    const chiudi = async () => { await p.evaluate(() => document.querySelector('#quote-modal [data-close-modal]').click()); await pausa(p, 300); };
    await scegli('PAN-MON-001');
    await apriPrev();
    await p.fill('#q-client-name', 'Cliente A');
    await p.fill('#q-discount', '30');
    await p.fill('#q-notes', 'Prezzo riservato');
    await p.fill('#quote-builder-tbody .quote-qty-input', '7');
    await chiudi();
    await scegli('PAN-MON-002');
    await apriPrev();
    check(await p.inputValue('#quote-builder-tbody tr:first-child .quote-qty-input') === '7' && await p.inputValue('#q-client-name') === 'Cliente A', 'riaprendo lo stesso preventivo restano quantità e cliente');
    await chiudi();
    await p.click('#btn-quote-clear');
    await scegli('PAN-MON-003');
    await apriPrev();
    const campi = await p.evaluate(() => ['q-client-name', 'q-discount', 'q-notes'].map((x) => document.getElementById(x).value).join('|'));
    check(campi === '|0|', `un preventivo nuovo parte vuoto (${campi})`);
    const n0 = await p.evaluate(() => PVApp.state.printQueue.length);
    await p.locator('#btn-qm-to-queue').dblclick({ delay: 10 });
    await pausa(p, 900);
    check(await p.evaluate(() => PVApp.state.printQueue.length) - n0 === 1, 'doppio clic su "Crea ordine": un ordine solo');

    p = await apri();
    await p.evaluate(() => PVApp.newJobForPart('PAN-MON-001'));
    await pausa(p, 500);
    await p.fill('#ord-client', 'Doppio');
    await p.locator('#btn-ord-salva').dblclick({ delay: 10 });
    await pausa(p, 700);
    check(await p.evaluate(() => PVApp.state.printQueue.filter((x) => x.client === 'Doppio').length) === 1, 'doppio clic su "Salva ordine": un ordine solo');

    p = await apri();
    await p.view('queue');
    await p.evaluate(() => PVApp.state.kitTemplates.push({ id: 'k1', name: 'Kit revisione', defaultPrice: 50, notes: '', items: [{ partId: 'PAN-MON-001', qtyPerKit: 1 }, { partId: 'PAN-MON-002', qtyPerKit: 1 }] }));
    await p.evaluate(() => document.getElementById('btn-new-job').click());
    await pausa(p, 400);
    await p.fill('#ord-client', 'Cliente Kit');
    await p.fill('#ord-cerca', 'Kit revisione');
    await p.press('#ord-cerca', 'Enter');
    await pausa(p, 150);
    await p.fill('.linea-kit .conta input', '3');
    await p.press('.linea-kit .conta input', 'Tab');
    await pausa(p, 200);
    const stima = await p.textContent('#ord-somma');
    await p.click('#btn-ord-salva');
    await pausa(p, 600);
    const prezzo = await p.evaluate(() => PVApp.state.printQueue.find((x) => x.bundleName === 'Kit revisione').bundlePrice);
    check(prezzo === 150 && /150/.test(stima), `3 kit da 50 € fanno 150 € (${stima.trim()}, salvati ${prezzo})`);
  });

  await section('8. Riaprire un ordine già chiuso', async (apri) => {
    let p = await apri();
    await p.evaluate(() => PVApp.closeJob('normale', true));
    await pausa(p, 600);
    await p.evaluate(() => PVApp.setJobStatus('normale', 'Pronto'));
    await pausa(p, 600);
    const riaperto = await p.stock('PAN-MON-004');
    await p.evaluate(() => [...document.querySelectorAll('.toast-action-btn')].pop().click());
    await pausa(p, 600);
    check(riaperto === 5 && await p.stock('PAN-MON-004') === 6, `riaperto: giacenza ${riaperto}; con "Annulla" torna a ${await p.stock('PAN-MON-004')}`);
    await p.evaluate(() => PVApp.setJobStatus('normale', 'Pronto'));
    await pausa(p, 500);
    await p.evaluate(() => PVApp.closeJob('normale', true));
    await pausa(p, 600);
    check(await p.stock('PAN-MON-004') === 6, `richiuso con "+1 Stock": contato una volta sola (${await p.stock('PAN-MON-004')})`);

    p = await apri();
    await p.evaluate(() => PVApp.closeJob('normale', true));
    await pausa(p, 600);
    await p.evaluate(() => PVApp.dettagliRiga('normale'));
    await pausa(p, 500);
    await p.selectOption('#jq-status', 'Pronto');
    await p.evaluate(() => document.getElementById('queue-form').requestSubmit());
    await pausa(p, 700);
    check((await p.job('normale')).status === 'Pronto' && await p.stock('PAN-MON-004') === 5, 'lo stesso riaprendolo dalla sua finestra');
  });

  await section('9. Esc, clic fuori e tasto Indietro', async (apri) => {
    let p = await apri();
    await p.evaluate(() => PVApp.newJobForPart('PAN-MON-001'));
    await pausa(p, 500);
    await p.keyboard.press('Escape');
    await pausa(p, 300);
    check(!await p.isOpen('ordine-modal') && !await p.isOpen('confirm-modal'), 'ordine non toccato: Esc lo chiude e basta');
    for (const [come, fai] of [['Esc', () => p.keyboard.press('Escape')], ['clic fuori', () => p.mouse.click(5, 5)]]) {
      await p.evaluate(() => PVApp.newJobForPart('PAN-MON-001'));
      await pausa(p, 500);
      await p.fill('#ord-client', 'Cliente scritto a metà');
      await fai();
      await pausa(p, 400);
      const chiede = await p.isOpen('confirm-modal');
      if (chiede) await p.click('#confirm-cancel-btn');
      await pausa(p, 300);
      check(chiede && await p.isOpen('ordine-modal') && await p.inputValue('#ord-client') === 'Cliente scritto a metà', `${come} con un ordine a metà: chiede, e si può continuare`);
      await p.evaluate(() => document.getElementById('ordine-modal').classList.add('hidden'));
    }
    await p.view('queue');
    await p.evaluate(() => document.getElementById('btn-new-job').click());
    await pausa(p, 400);
    await p.keyboard.press('Escape');
    await pausa(p, 300);
    check(!await p.isOpen('ordine-modal'), 'Esc chiude la finestra del nuovo ordine');

    for (const [nome, vista, fai, aperto] of [
      ['Riconosci bobina', 'filaments', () => window.PVSpoolRecognizer.open({ tab: 'local' }), () => window.PVSpoolRecognizer.isOpen()],
      ['Trova il colore', 'filaments', () => window.PVColorMatcher.open({ mode: 'match' }), () => window.PVColorMatcher.isOpen()],
      ['il pannello rapido', 'catalog', () => document.querySelector('#catalog-grid .part-card .card-brand-row').click(), () => !document.getElementById('catalog-detail-panel').classList.contains('hidden')],
      ['la finestra del nuovo ordine', 'queue', () => document.getElementById('btn-new-job').click(), () => !document.getElementById('ordine-modal').classList.contains('hidden')]
    ]) {
      p = await apri({ viewport: PHONE });
      await p.view(vista);
      await p.evaluate(async (n) => { if (window.PVLoadSpoolTools && /bobina|colore/.test(n)) await window.PVLoadSpoolTools(); }, nome);
      await p.evaluate(fai);
      await pausa(p, 1200);
      const prima = await p.evaluate(aperto);
      const resta = await indietro(p);
      check(prima && resta && !await p.evaluate(aperto), `telefono: Indietro chiude ${nome} e resta nell'app`);
    }
  });

  await section('10. Riconosci bobina', async (apri) => {
    const p = await apri({ edit: (d) => { d.filaments.push(Object.assign({}, d.filaments[0], { id: 'blu', code: 'BAM-PETG-BLU', colorName: 'Blu', colorHex: '#1f55b5', inUse: false, location: 'B7', lowThresholdGrams: 80 })); } });
    const cerca = async (t) => {
      await p.evaluate(() => window.PVSpoolRecognizer.open({ tab: 'local' }));
      await pausa(p, 500);
      await p.evaluate(() => document.getElementById('rb-scrivi').click());
      await p.fill('#rb-testo', t);
      await p.press('#rb-testo', 'Enter');
      await pausa(p, 400);
      return p.evaluate(() => ({ trovata: !!document.querySelector('.rb-trovata'), titolo: document.querySelector('#rb-foglio h2').textContent }));
    };
    await cerca('bambu lab petg');
    await p.evaluate(() => [...document.querySelectorAll('.rb-scelta')].find((x) => /Blu/.test(x.textContent)).click());
    await pausa(p, 400);
    await p.evaluate(() => window.PVSpoolRecognizer.close());
    await pausa(p, 300);
    const r = await cerca('bambu lab petg');
    check(!r.trovata, `"bambu lab petg" non diventa una certezza dopo una scelta a mano (${r.titolo})`);
    await p.evaluate(() => window.PVSpoolRecognizer.close());
    await pausa(p, 300);
    await cerca('BAM-PETG-BLU');
    await p.evaluate(() => document.querySelector('[data-fai="copia"]').click());
    await pausa(p, 600);
    const campi = await p.evaluate(() => [document.getElementById('fil-location').value, document.getElementById('fil-low-threshold-g').value].join());
    check(campi === 'B7,80', `"Un'altra uguale" copia posizione e soglia (${campi})`);
  });

  await section('11. Fotocamera: scatto automatico', async (apri) => {
    const p = await apri({ viewport: PHONE });
    // fotocamera finta: una bobina con l'etichetta, tenuta in mano (piccoli movimenti)
    await p.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 720;
      c.height = 1280;
      const g = c.getContext('2d');
      window.__scena = { filo: '#c62828', righe: ['SUNLU', 'PLA FILAMENT', 'Color: Red', '1.75 mm  1 kg'], x: 0, y: 0 };
      setInterval(() => {
        const s = window.__scena;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = '#5b5650';
        g.fillRect(0, 0, 720, 1280);
        g.translate(360 + s.x + Math.random() * 6, 640 + s.y + Math.random() * 6);
        g.fillStyle = s.filo;
        g.beginPath();
        g.arc(0, 0, 340, 0, 7);
        g.fill();
        g.fillStyle = '#f4f3ef';
        g.fillRect(-220, -120, 440, 240);
        g.fillStyle = '#111';
        s.righe.forEach((t, i) => { g.font = `${i < 2 ? 700 : 400} ${i < 2 ? 42 : 30}px Arial, Helvetica, sans-serif`; g.fillText(t, -200, -62 + i * 50); });
      }, 60);
      navigator.mediaDevices.getUserMedia = async () => c.captureStream(15);
    });
    await p.evaluate(() => window.PVSpoolRecognizer.open({ tab: 'local' }));
    const fase = () => p.evaluate(() => document.getElementById('pv-spool-rec').dataset.fase);
    const aspettaEsito = async (ms) => { for (let t = 0; t < ms; t += 300) { if (await fase() === 'esito') return true; await pausa(p, 300); } return false; };
    check(await aspettaEsito(60000), 'inquadrata un\'etichetta, scatta da sola');
    await p.evaluate(() => document.querySelector('#rb-foglio [data-fai="ancora"]').click());
    await pausa(p, 5000);
    check(await fase() === 'mira', `"Altra bobina" con la stessa inquadratura: aspetta (${await p.textContent('#rb-consiglio')})`);
    await p.evaluate(() => { Object.assign(window.__scena, { filo: '#1f55b5', righe: ['SUNLU', 'PLA FILAMENT', 'Color: Blue', '1.75 mm  1 kg'], x: 40, y: -60 }); });
    check(await aspettaEsito(60000), 'arrivata la bobina dopo, scatta di nuovo');
  });

  await browser.close();
  server.close();
  console.log('PartVault — prove sui dati e sull\'uso da telefono' + (process.env.PV_APP_DIR ? ` (${H.APP_DIR})` : ''));
  console.log(log.join('\n'));
  const total = log.filter((l) => /^ {2}[✓✗]/.test(l)).length;
  console.log(`\n${total - failures}/${total} verifiche superate`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
