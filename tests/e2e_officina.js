#!/usr/bin/env node
/*
 * PartVault Studio v9.6 — un ricambio per più attrezzi, pezzi per piatto, stampe fallite
 *
 * Esecuzione:  node tests/e2e_officina.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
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
const scheda = (p, id) => p.evaluate((x) => JSON.parse(JSON.stringify(PVApp.state.parts.find((q) => q.id === x))), id);
const annulla = async (p) => { await p.evaluate(() => [...document.querySelectorAll('.toast-action-btn')].pop().click()); await pausa(p, 500); };
const carte = (p) => p.evaluate(() => [...document.querySelectorAll('#catalog-grid .part-card')].map((c) => c.querySelector('.card-title').textContent + ' | ' + c.querySelector('.card-brand-row').textContent.trim()));
const apriEditor = async (p, id) => {
  await p.view('catalog');
  await p.evaluate((x) => PVApp.openPart(x), id);
  await pausa(p, 400);
  await p.evaluate(() => document.getElementById('btn-psm-edit').click());
  await pausa(p, 700);
};
const salva = async (p) => { await p.evaluate(() => document.getElementById('part-form').requestSubmit()); await pausa(p, 900); };
const scrivi = (p, valori) => p.evaluate((v) => { for (const [id, x] of Object.entries(v)) { const e = document.getElementById(id); e.focus(); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.blur(); } }, valori);

// Un .3mf minimo: zip senza compressione
function zip(files) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const out = [];
  const dir = [];
  let off = 0;
  for (const [nome, testo] of Object.entries(files)) {
    const n = Buffer.from(nome);
    const d = Buffer.from(testo);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc(d), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc(d), 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    out.push(h, n, d); dir.push(c, n);
    off += 30 + n.length + d.length;
  }
  const dl = dir.reduce((a, b) => a + b.length, 0);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 8); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(dl, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...out, ...dir, e]).toString('base64');
}

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. Va bene anche per altri attrezzi', async (apri) => {
    const p = await apri({ viewport: PHONE });
    await apriEditor(p, 'PAN-MON-001');
    await p.click('#btn-anche-nuovo');
    await p.fill('#f-anche-marca', 'Technogym');
    await p.keyboard.press('Tab');
    await p.fill('#f-anche-modello', 'Selection');
    await p.keyboard.press('Tab');
    await p.evaluate(() => document.getElementById('btn-anche-ok').click());
    await pausa(p, 300);
    await p.evaluate(() => document.getElementById('btn-anche-nuovo').click());
    await p.fill('#f-anche-marca', 'Matrix');
    await p.keyboard.press('Tab');
    await salva(p); // la seconda riga è ancora aperta: non deve perdersi
    const s = await scheda(p, 'PAN-MON-001');
    check(JSON.stringify(s.compat) === JSON.stringify([{ brand: 'Matrix', model: '' }, { brand: 'Technogym', model: 'Selection' }]), `due attrezzi salvati, anche quello scritto e non confermato (${JSON.stringify(s.compat)})`);
    check(s.id === 'PAN-MON-001' && s.brand === 'Panatta', 'codice e marca principale non cambiano');
    await p.view('catalog');
    check((await carte(p)).some((x) => x === 'Boccola | Panatta · Monolith +2'), 'sulla card si vede che ce ne sono altri due');
    const filtra = async (id, v) => { await p.evaluate(([i, x]) => { const s = document.getElementById(i); s.value = x; s.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]); await pausa(p, 500); };
    await filtra('brand-filter', 'Technogym');
    check((await carte(p)).join() === 'Boccola | Technogym · Selection +2', `filtrando per Technogym esce, con quell'attrezzo per primo (${(await carte(p)).join()})`);
    await filtra('model-filter', 'Selection');
    check((await carte(p)).length === 1, 'anche filtrando per modello');
    await filtra('brand-filter', '');
    await p.click('#search-input');
    await p.fill('#search-input', 'matrix');
    await pausa(p, 700);
    check((await carte(p)).length === 1 && (await carte(p))[0].startsWith('Boccola'), 'e cercando "matrix"');
    await p.fill('#search-input', '');
    await p.evaluate(() => PVApp.openPart('PAN-MON-001'));
    await pausa(p, 400);
    check(/Va bene anche per Matrix, Technogym Selection/.test(await p.textContent('#psm-anche')), 'la scheda li elenca tutti');
    // vista cliente
    await p.evaluate(() => document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden')));
    await p.evaluate(() => { document.getElementById('btn-showroom-enter').click(); });
    await pausa(p, 700);
    if (await p.evaluate(() => document.body.classList.contains('client-mode'))) {
      await p.evaluate(() => document.querySelector('.vt-marche [data-marca="Technogym"]').click());
      await pausa(p, 400);
      const c = await p.evaluate(() => [...document.querySelectorAll('.vt-pezzo')].map((x) => x.querySelector('h3').textContent + ' | ' + x.querySelector('.vt-etichetta p').textContent));
      check(c.join() === 'Boccola | Per Technogym Selection e altri 2', `Vista Cliente: scegliendo Technogym esce la boccola (${c.join()})`);
    } else check(false, 'Vista Cliente non si apre');
  });

  await section('2. Vetrina pubblica', async () => {
    // Il pezzo dello script Google che prepara i dati pubblici, eseguito così com'è
    const gs = fs.readFileSync(path.join(H.APP_DIR, 'apps_script_bridge.gs'), 'utf8');
    const ctxGs = vm.createContext({});
    vm.runInContext(gs, ctxGs);
    const dati = vm.runInContext('buildSanitizedPublicPayload_', ctxGs)({
      parts: [
        { id: 'A', name: 'Boccola', brand: 'Panatta', model: 'Monolith', status: 'Definitivo', price: 10, notes: 'segreto', compat: [{ brand: 'Technogym', model: 'Selection', costo: 3 }, { brand: '', model: 'x' }, null] },
        { id: 'B', name: 'Perno', brand: 'Panatta', model: 'Fit', status: 'Definitivo', price: 5 }
      ]
    }, '2027-01-01').payload;
    check(JSON.stringify(dati.items[0].compat) === JSON.stringify([{ brand: 'Technogym', model: 'Selection' }]) && !JSON.stringify(dati).includes('segreto'), 'lo script pubblica marca e modello, niente altro');
    const ctx = await browser.newContext({ viewport: PHONE, locale: 'it-IT', serviceWorkers: 'block' });
    await ctx.route('**/catalogo_config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.CATALOGO_CONFIG={enabled:true,bridgeUrl:'${H.BRIDGE_URL}',folderId:'${'f'.repeat(28)}',publicToken:'t',companyName:'Prova'};` }));
    const servi = (d) => ctx.route(H.BRIDGE_URL + '**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) }));
    await servi(dati);
    const p = await ctx.newPage();
    const errori = [];
    p.on('pageerror', (e) => errori.push(e.message));
    const leggi = () => p.evaluate(() => [...document.querySelectorAll('.vt-pezzo')].map((x) => x.querySelector('h3').textContent + ' | ' + x.querySelector('.vt-etichetta p').textContent).join(' ; '));
    await p.goto(baseUrl + 'catalogo.html');
    await p.waitForSelector('.vt-pezzo', { timeout: 6000 });
    await p.click('.vt-marche [data-marca="Technogym"]');
    await pausa(p, 300);
    check(await leggi() === 'Boccola | Per Technogym Selection e un altro', `il cliente che sceglie Technogym trova la boccola (${await leggi()})`);
    await p.click('.vt-pezzo .vt-tocca');
    await pausa(p, 400);
    check((await p.evaluate(() => [...document.querySelectorAll('.vt-monta li')].map((x) => x.textContent).join())) === 'Technogym Selection,Panatta Monolith', 'la scheda dice tutti gli attrezzi');
    // script vecchio: i dati arrivano senza elenco
    await ctx.unroute(H.BRIDGE_URL + '**');
    for (const it of dati.items) delete it.compat;
    await servi(dati);
    await p.goto('about:blank');
    await p.goto(baseUrl + 'catalogo.html');
    await p.waitForSelector('.vt-pezzo', { timeout: 6000 });
    await pausa(p, 500);
    check((await leggi()).includes('Boccola | Per Panatta Monolith'), 'con lo script precedente la vetrina funziona come prima');
    check(!errori.length, `nessun errore nella pagina ${errori.join()}`);
    await ctx.close();
  });

  await section('3. Pezzi per piatto: scheda e costi', async (apri) => {
    const p = await apri({ edit: (d) => { d.parts[0].dimensions = 'Ø 90×24 mm'; Object.assign(d.parts[0], { powerCost: 0.05, powerKwh: 0.16, wearCost: 1.2 }); } });
    await apriEditor(p, 'PAN-MON-001');
    const v = (id) => p.evaluate((x) => document.getElementById(x).value, id);
    check(await p.evaluate(() => { const b = document.getElementById('btn-plate-stima'); return !b.classList.contains('hidden') && b.textContent; }) === 'Circa 4', 'dalle misure propone quanti pezzi ci stanno');
    await p.evaluate(() => document.getElementById('btn-plate-stima').click());
    await scrivi(p, { 'f-plate-h': '2', 'f-plate-m': '0' });
    check(await v('f-plate-pieces') === '4' && await v('f-wear-cost') === '0.30' && await v('f-power-cost') === '0.02', `4 pezzi in 2 h: usura 1,20 → 0,30 e corrente 0,05 → 0,02 al pezzo (${await v('f-wear-cost')}, ${await v('f-power-cost')})`);
    check(/30 min al pezzo invece di 1 h/.test(await p.textContent('#f-plate-conto')), 'e lo dice a parole');
    await salva(p);
    const s = await scheda(p, 'PAN-MON-001');
    check(s.platePieces === 4 && s.plateMinutes === 120 && s.printTimeMinutes === 60, 'salvati');
    // costi scritti a mano: non si toccano
    await apriEditor(p, 'PAN-MON-002');
    await scrivi(p, { 'f-power-cost': '0.90', 'f-wear-cost': '2.00' });
    await scrivi(p, { 'f-plate-pieces': '5', 'f-plate-h': '3' });
    check(await v('f-power-cost') === '0.90' && await v('f-wear-cost') === '2.00', 'corrente e usura scritte a mano restano');
    await p.evaluate(() => document.getElementById('btn-calc-cost').click());
    check(await v('f-power-cost') !== '0.90', '"Calcola" le rifà');
    // un .3mf con sei copie uguali
    const info = (nomi) => `<?xml version="1.0"?><config><plate><metadata key="index" value="1"/><metadata key="prediction" value="9000"/><metadata key="weight" value="120.00"/>${nomi.map((n, i) => `<object identify_id="${i}" name="${n}" skipped="false"/>`).join('')}<filament id="1" type="PETG" used_g="120"/></plate></config>`;
    const leggi = (nomi) => p.evaluate(async (b64) => {
      const b = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const m = await Parser3MF.parseMetadata(new File([b], 'x.gcode.3mf'));
      return [m.platePieces || 0, m.plateMinutes || 0, m.printTimeMinutes || 0, m.weightGrams].join();
    }, zip({ 'Metadata/slice_info.config': info(nomi), '3D/3dmodel.model': '<model/>' }));
    check(await leggi(Array(6).fill('boccola.stl')) === '6,150,0,20', `un .3mf con 6 boccole: 6 pezzi, 2 h 30 a piatto, 20 g l'una (${await leggi(Array(6).fill('boccola.stl'))})`);
    check(await leggi(['puleggia 90.stl', 'puleggia 120.stl']) === '0,0,150,120', 'pezzi diversi sullo stesso piatto: si legge come prima');
  });

  const conPiatti = (d) => { Object.assign(d.parts[3], { platePieces: 4, plateMinutes: 120 }); d.queue.find((j) => j.id === 'normale').qty = 10; };

  await section('4. Un ordine in più piatti', async (apri) => {
    const p = await apri({ edit: conPiatti, viewport: PHONE });
    const daStampare = async () => { await p.view('queue'); await p.click('#view-queue [data-scheda="stampa"]'); await pausa(p, 300); };
    await daStampare();
    const testo = (sel) => p.evaluate((s) => { const c = document.querySelector('#view-queue [data-job-id="normale"]'); const e = c && c.querySelector(s); return e ? [...e.childNodes].map((x) => x.textContent).join(' ') : ''; }, sel);
    check(/5 h 20 min 3 piatti/.test(await testo('.lavoro-testo small')), `10 pezzi, 4 per piatto: 3 piatti, 5 h 20 (${await testo('.lavoro-testo small')})`);
    const prima = await p.evaluate(() => PVApp.state.printers.find((x) => x.id === 'prn_bambu_x1c').totalPrintMinutes || 0);
    await p.evaluate(() => PVApp.setJobStatus('normale', 'In stampa'));
    await pausa(p, 500);
    const premi = async (t) => { await p.evaluate((x) => [...document.querySelectorAll('#view-queue [data-job-id="normale"] .queue-actions button')].find((b) => b.textContent === x).click(), t); await pausa(p, 500); };
    await premi('Piatto 1 finito');
    let j = await p.job('normale');
    check(j.status === 'In stampa' && j.platesDone === 1 && /piatto 2 di 3/.test(await testo('.stampa-nome')), 'finito il primo, l\'ordine resta in stampa sul secondo');
    check(await p.evaluate(() => { const c = document.querySelector('#view-queue [data-job-id="normale"]').getBoundingClientRect(); return [...document.querySelectorAll('#view-queue [data-job-id="normale"] button')].every((b) => b.getBoundingClientRect().right <= c.right); }), 'sul telefono i pulsanti stanno dentro la scheda');
    await annulla(p);
    check(!(await p.job('normale')).platesDone, '"Annulla" torna al primo');
    await premi('Piatto 1 finito');
    await p.view('dashboard');
    check(await p.textContent('[data-pronta="normale"]') === 'Piatto finito', 'in Dashboard il pulsante è lo stesso');
    await p.click('[data-pronta="normale"]');
    await pausa(p, 700);
    await daStampare();
    await premi('Finita');
    j = await p.job('normale');
    check(j.status === 'Pronto' && j.platesDone === 3, 'dopo il terzo passa a Pronto');
    await p.evaluate(() => PVApp.closeJob('normale', false));
    await pausa(p, 600);
    const min = await p.evaluate(() => PVApp.state.printers.find((x) => x.id === 'prn_bambu_x1c').totalPrintMinutes || 0) - prima;
    check(await p.grams('verde') === 700 && min === 320, `alla consegna 200 g e le ore vere sulla stampante (${await p.grams('verde')}, ${min} min)`);
    // un ordine di una scheda senza pezzi per piatto resta com'era
    const s = await p.evaluate(() => { const q = PVApp.pianoOrdine({ partId: 'PAN-MON-001', qty: 3 }); return [q.contati, q.piatti, q.minuti].join(); });
    check(s === 'false,1,180', `schede senza pezzi per piatto: stesso conto di prima (${s})`);
  });

  await section('5. Quando sarà pronto', async (apri) => {
    const p = await apri({ edit: (d) => { conPiatti(d); d.queue.find((j) => j.id === 'normale').qty = 60; }, viewport: PHONE });
    await p.view('queue');
    await p.evaluate(() => PVApp.openJob('normale'));
    await pausa(p, 400);
    await p.evaluate(() => [...document.querySelectorAll('#ord-banco .lato button')].find((b) => b.textContent === 'Modifica').click());
    await pausa(p, 500);
    const somma = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#ord-somma > div')].map((x) => [x.querySelector('dt').textContent, x.querySelector('dd').textContent])));
    const s0 = await somma();
    check(/15 piatti/.test(s0['Da stampare']) && !/—/.test(s0.Pronto), `dice quanti piatti e quando (${s0['Da stampare']}; ${s0.Pronto})`);
    check(!await p.isOpen('ord-tardi'), 'senza data di consegna nessun avviso');
    await p.fill('#ord-data', await p.evaluate(() => { const d = new Date(Date.now() + 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }));
    await pausa(p, 200);
    check(await p.isOpen('ord-tardi') && /dopo la consegna richiesta/.test(await p.textContent('#ord-tardi')), '30 ore di stampa per domani: avvisa');
    check(/Con priorità Urgente: .*comunque tardi/.test(await p.textContent('#ord-tardi')), `e dice se farlo passare avanti basterebbe (${await p.textContent('#ord-tardi')})`);
    await p.evaluate(() => document.getElementById('ordine-modal').classList.add('hidden'));
    await p.evaluate(() => PVApp.dettagliRiga('normale'));
    await pausa(p, 400);
    check(await p.textContent('#jq-est-time-et') === '15 piatti' && !/—/.test(await p.textContent('#jq-est-fine')), 'lo stesso conto nei dettagli di stampa');
    // piatti solo in orario: con 24 ore finisce prima
    const fine = (da, a) => p.evaluate(([x, y]) => { Object.assign(PVApp.state.settings, { workFrom: x, workTo: y }); return PVDashboard.finePrevista(Object.assign({}, PVApp.state.printQueue.find((j) => j.id === 'normale'))); }, [da, a]);
    const giorno = await fine(8, 20);
    const sempre = await fine(0, 24);
    const inizio = await p.evaluate(() => PVApp.state.printQueue.filter((j) => j.id !== 'normale').reduce((s, j) => s + PVApp.pianoOrdine(j).restanti, 0));
    check(giorno > sempre && Math.abs(sempre - Date.now() - (inizio + 1800) * 60000) < 120000, 'chi cambia i piatti dorme: con l\'orario 8-20 finisce più tardi');
    await fine(8, 20);
    await p.evaluate(() => document.getElementById('jq-qty').value = '1');
    await p.evaluate(() => document.getElementById('queue-form').requestSubmit());
    await pausa(p, 500);
    // impostazioni
    await p.view('dashboard');
    await p.evaluate(() => document.querySelector('.pv-tl-ore').click());
    await pausa(p, 900);
    await p.selectOption('#s-work-from', '9');
    await p.selectOption('#s-work-to', '18');
    check(await p.evaluate(() => /Salvato/.test(document.getElementById('s-work-to').closest('.imp-riga').textContent)), 'e si salva da solo, dicendolo');
    await pausa(p, 400);
    await p.view('dashboard');
    check(/dalle 9 alle 18/.test(await p.textContent('.pv-tl-ore')), `l'orario si cambia nelle Impostazioni (${await p.textContent('.pv-tl-ore')}, ${(await p.toasts()).join()})`);
  });

  await section('6. Stampe fallite', async (apri) => {
    const p = await apri({ edit: conPiatti, viewport: PHONE });
    await p.evaluate(() => PVApp.setJobStatus('normale', 'In stampa'));
    await p.evaluate(() => PVApp.piattoFinito('normale'));
    await p.view('queue');
    await p.click('#view-queue [data-scheda="stampa"]');
    await pausa(p, 300);
    await p.evaluate(() => [...document.querySelectorAll('#view-queue [data-job-id="normale"] .queue-actions button')].find((b) => b.textContent === 'Fallita').click());
    await pausa(p, 400);
    check(await p.isOpen('fallita-modal') && /piatto 2 di 3, 4 pezzi/.test(await p.textContent('#fal-nome')), 'dice quale piatto');
    await p.evaluate(() => { const r = document.getElementById('fal-pct'); r.value = '50'; r.dispatchEvent(new Event('input')); });
    check(await p.inputValue('#fal-g') === '40', 'a metà di un piatto da 80 g propone 40 g');
    await p.click('#fal-ristampa');
    await pausa(p, 300);
    check(await p.isOpen('fallita-modal') && await p.grams('verde') === 900, 'senza il motivo non segna niente');
    await p.click('.mov-voce:has-text("Staccata dal piatto")');
    await p.fill('#fal-g', '35');
    await p.fill('#fal-nota', 'brim da 5 mm');
    await p.click('#fal-ristampa');
    await pausa(p, 600);
    let j = await p.job('normale');
    check(await p.grams('verde') === 865 && j.status === 'In stampa' && j.platesDone === 1 && j.scarti.length === 1, `35 g tolti, si riparte dallo stesso piatto (${await p.grams('verde')} g)`);
    check(j.scarti[0].m === 60 && j.scarti[0].e > 0.6 && j.scarti[0].e < 0.8, `minuti e costo della stampa persa (${j.scarti[0].m} min, ${j.scarti[0].e} €)`);
    check(await p.evaluate(() => PVMovimenti.elenco(PVApp.findFilamentById('verde'), 'bobina')[0].perche) === 'Stampa fallita, Ordine Marco', 'si vede nei movimenti della bobina');
    await annulla(p);
    j = await p.job('normale');
    check(await p.grams('verde') === 900 && await p.evaluate(() => PVPiatti.scarti(PVApp.state.printQueue.find((x) => x.id === 'normale')).length) === 0 && j.platesDone === 1, '"Annulla" rimette i grammi');
    // di nuovo, rimettendo in coda
    await p.evaluate(() => PVApp.registraFallita('normale', { pct: 25, g: 20, w: 'Staccata dal piatto', n: 'brim da 5 mm', ristampa: false }));
    await pausa(p, 400);
    j = await p.job('normale');
    check(j.status === 'In coda' && j.platesDone === 1, 'rimesso in coda, il primo piatto resta fatto');
    await p.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); return PVApp.setJobStatus('normale', 'In stampa'); });
    await pausa(p, 300);
    check(/Da cambiare: brim da 5 mm/.test((await p.toasts()).join()), 'al nuovo avvio ricorda cosa cambiare');
    await p.evaluate(() => PVApp.openPart('PAN-MON-004'));
    await pausa(p, 400);
    check(/^1 su 2 · 20 g buttati, .*staccata dal piatto$/.test((await p.textContent('#psm-spec-fallite')).replace(/\s/g, ' ')), `la scheda del ricambio tiene il conto (${await p.textContent('#psm-spec-fallite')})`);
    await p.evaluate(() => document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden')));
    // pezzo venuto male dopo essere finito
    await p.evaluate(() => PVApp.setJobStatus('normale', 'Pronto'));
    await p.evaluate(() => PVApp.apriFallita('normale', 100));
    await pausa(p, 300);
    check(await p.textContent('#fal-titolo') === 'Stampa da rifare' && await p.inputValue('#fal-g') === '40', 'anche da "Pronto": l\'ultimo piatto, da 2 pezzi');
    await p.click('.mov-voce:has-text("File o misure")');
    await p.click('#fal-coda');
    await pausa(p, 400);
    j = await p.job('normale');
    check(j.status === 'In coda' && j.platesDone === 2, 'torna in coda solo quel piatto');
    // storico
    await p.evaluate(() => PVApp.closeJob('normale', false));
    await pausa(p, 500);
    await p.evaluate(() => PVApp.mostraStorico());
    await pausa(p, 500);
    const fallite = await p.evaluate(() => { const x = [...document.querySelectorAll('#ord-numeri .numero')].find((n) => /fallite/.test(n.textContent)); return x ? x.innerText.replace(/\s+/g, ' ').trim() : ''; });
    check(/^2 fallite, \d/.test(fallite), `nello storico si vede quante e quanto sono costate (${fallite})`);
    const copia = await p.evaluate(async () => { await PVApp.riordina(['normale']); const x = PVApp.state.printQueue[PVApp.state.printQueue.length - 1]; return [x.scarti, x.platesDone].join(); });
    check(copia === ',', 'il riordino parte pulito');
  });

  await section('7. Due dispositivi', async (apri) => {
    const bridge = H.createFakeBridge({ delay: 10 });
    const a = await apri({ bridge, edit: conPiatti });
    const b = await apri({ bridge, edit: conPiatti });
    for (const p of [a, b]) { await sync(p); await senzaAuto(p); }
    for (const p of [a, b]) await p.evaluate(() => PVApp.setJobStatus('normale', 'In stampa', { skipPreCheck: true }));
    for (const p of [a, b, a]) await sync(p);
    await a.evaluate(() => PVApp.registraFallita('normale', { pct: 25, g: 10, w: 'Filamento', n: '', ristampa: true }));
    await b.evaluate(() => PVApp.registraFallita('normale', { pct: 50, g: 30, w: 'Corrente', n: '', ristampa: true }));
    for (const p of [a, b, a, b]) await sync(p);
    for (const [chi, p] of [['A', a], ['B', b]]) {
      const n = (await p.job('normale')).scarti.map((s) => s.w).sort().join();
      check(n === 'Corrente,Filamento' && await p.grams('verde') === 860, `dispositivo ${chi}: tutte e due le stampe fallite, 900 → 860 (${n}, ${await p.grams('verde')})`);
    }
    // un dispositivo con una versione precedente salva la scheda senza i campi nuovi
    await a.evaluate(async () => { const q = await PartDB.getPart('PAN-MON-004'); q.compat = [{ brand: 'Technogym', model: '' }]; q.updatedAt = new Date().toISOString(); await PartDB.savePart(q); PVApp.state.parts.splice(PVApp.state.parts.findIndex((x) => x.id === q.id), 1, q); });
    await sync(a);
    const r = bridge.drive.catalog.parts.find((x) => x.id === 'PAN-MON-004');
    for (const k of ['compat', 'platePieces', 'plateMinutes']) delete r[k];
    Object.assign(r, { notes: 'scritto dal vecchio', updatedAt: new Date(Date.now() + 2000).toISOString() });
    bridge.drive.modifiedTime = new Date(Date.now() + 3000).toISOString();
    for (const p of [a, b]) await sync(p);
    for (const [chi, p] of [['A', a], ['B', b]]) {
      const s = await scheda(p, 'PAN-MON-004');
      check(s.notes === 'scritto dal vecchio' && s.platePieces === 4 && (s.compat || []).length === 1, `dispositivo ${chi}: la nota arriva, attrezzi e pezzi per piatto non si perdono`);
    }
    const n0 = bridge.drive.log.filter((x) => x === 'writeCatalog').length;
    for (const p of [a, b, a, b]) await sync(p);
    check(bridge.drive.log.filter((x) => x === 'writeCatalog').length === n0, 'a riposo la sync non riscrive il catalogo');
    // togliere tutti gli attrezzi è una scelta, non una perdita
    await a.evaluate(async () => { const q = await PartDB.getPart('PAN-MON-004'); q.compat = []; q.updatedAt = new Date(Date.now() + 5000).toISOString(); await PartDB.savePart(q); PVApp.state.parts.splice(PVApp.state.parts.findIndex((x) => x.id === q.id), 1, q); });
    for (const p of [a, b]) await sync(p);
    check((await scheda(b, 'PAN-MON-004')).compat.length === 0, 'svuotare l\'elenco resta svuotato');
  });

  await section('8. Stampante Bambu collegata', async (apri) => {
    const p = await apri({ tauri: true, edit: (d) => { conPiatti(d); d.queue.find((j) => j.id === 'normale').dueDate = isoDay(9); } });
    await H.waitFor(() => p.evaluate(() => !!window.__cb['bambu://telemetry']), { what: 'ascolto telemetria' });
    const snap = async (st, pct) => { await p.evaluate(([s, x]) => window.__cb['bambu://telemetry']({ payload: { printerId: 'prn_bambu_x1c', name: 'X1C', connected: true, gcodeState: s, mcPercent: x, subtaskName: 'PAN-MON-004_distanziale', remainingMinutes: 10, layerNum: 1, totalLayerNum: 9, amsTrays: [], hmsErrors: [] } }), [st, pct]); await pausa(p, 500); };
    await snap('RUNNING', 10);
    await snap('FINISH', 100);
    let j = await p.job('normale');
    check(j.status === 'In stampa' && j.platesDone === 1, `finito il primo piatto l'ordine non passa a Pronto (${j.status}, ${j.platesDone})`);
    check(/avvia il piatto 2/.test((await p.evaluate(() => window.__notes)).join()), 'la notifica dice di avviare il secondo');
    await snap('RUNNING', 43);
    await snap('FAILED', 43);
    await p.evaluate(() => [...document.querySelectorAll('.toast-action-btn')].pop().click());
    await pausa(p, 400);
    check(await p.isOpen('fallita-modal') && await p.textContent('#fal-pct-val') === '43%', 'se la stampante si ferma, la finestra si apre con la percentuale vera');
    await p.evaluate(() => document.getElementById('fallita-modal').classList.add('hidden'));
    for (const n of [2, 3]) { await snap('RUNNING', 50); await snap('FINISH', 100); j = await p.job('normale'); log.push(`    piatto ${n}: ${j.status}, ${j.platesDone}`); }
    check(j.status === 'Pronto' && j.platesDone === 3, 'dopo l\'ultimo passa a Pronto');
  });

  await browser.close();
  server.close();
  const tot = log.filter((l) => /^ {2}[✓✗]/.test(l)).length;
  console.log(log.join('\n'));
  console.log(`\n${tot - failures}/${tot} verifiche superate`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(log.join('\n')); console.error(err); process.exit(1); });
