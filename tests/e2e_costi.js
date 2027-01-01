#!/usr/bin/env node
/*
 * PartVault Studio v11.6.1 — il costo di un progetto conta sempre il filamento, comunque si compili la scheda, e i
 * prezzi nati prima da un costo senza filamento si ritrovano e si correggono con un sì.
 *
 * Esecuzione:  node tests/e2e_costi.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { openApp } = require('./archivio_prova.js');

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
  try { await fn(apri); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n').slice(0, 2).join(' ')); }
  const errs = aperte.flatMap((x) => x.page.errors);
  if (errs.length) check(false, 'errori JavaScript: ' + errs.slice(0, 3).join(' | '));
  for (const x of aperte) await x.ctx.close().catch(() => {});
}
const pausa = (p, ms) => p.waitForTimeout(ms);
const nuova = async (p, id = null) => {
  await p.evaluate((x) => window.PVInterno.openEditor(x), id);
  await pausa(p, 500);
  await p.evaluate(() => { const t = document.querySelector('#editor-main-tabs [data-edtab="print"]'); if (t && t.offsetParent) t.click(); });
  await pausa(p, 250);
};
const scheda = (p) => p.evaluate(() => {
  const v = (id) => document.getElementById(id).value;
  return { mat: v('f-cost'), corr: v('f-power-cost'), usura: v('f-wear-cost'), prezzo: v('f-price'), tot: document.getElementById('editor-total-cost-display').textContent, conto: document.getElementById('editor-conto').textContent };
});

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ executablePath: process.env.PV_CHROME || process.env.CHROME_BIN || undefined, headless: !process.env.PV_HEADED, args: ['--no-sandbox'] });

  await section('1. In qualunque ordine si scriva', async (apri) => {
    const p = await apri();
    for (const [nome, campi] of [['peso e poi tempo', [['#f-weight', '85'], ['#f-print-h', '3']]], ['tempo e poi peso', [['#f-print-h', '3'], ['#f-weight', '85']]]]) {
      await nuova(p);
      for (const [c, v] of campi) await p.fill(c, v);
      await p.click('[data-mult="4"]');
      const s = await scheda(p);
      check(/3,21/.test(s.tot) && s.prezzo === '12.84', `${nome}: 85 g e 3 ore costano 3,21 €, a ×4 12,84 € (${s.tot}, ${s.prezzo})`);
      check(/Filamento 1,87.*corrente 0,14.*usura 1,20/.test(s.conto), 'e sotto c\'è scritto cosa c\'è dentro, anche nella vista rapida');
      await p.evaluate(() => window.PVInterno.closeModal('editor-modal'));
      await pausa(p, 300);
    }
  });

  await section('2. Quello che manca e quello che è scritto a mano si vedono', async (apri) => {
    const p = await apri();
    await nuova(p);
    await p.fill('#f-print-h', '3');
    check(/Manca il peso/.test((await scheda(p)).conto), 'senza peso lo dice accanto al prezzo');
    await p.click('[data-mult="4"]');
    await pausa(p, 200);
    check(/filamento/.test((await p.toasts()).join()), 'e avvisa chi calcola il prezzo lo stesso');
    await p.fill('#f-weight', '85');
    if (!await p.isVisible('#f-cost')) await p.click('#btn-editor-mode-toggle');
    await p.fill('#f-cost', '5');
    await p.fill('#f-weight', '100');
    let s = await scheda(p);
    check(s.mat === '5' && /scritto a mano: con 100 g sarebbero 2,20/.test(s.conto), 'un costo scritto a mano non si tocca, e si vede quanto sarebbe');
    await p.click('#editor-conto button');
    s = await scheda(p);
    check(s.mat === '2.20' && !/a mano/.test(s.conto), 'un tocco per tornare al calcolo');
    await p.fill('#f-cost', '0');
    await p.fill('#f-weight', '120');
    check(Number((await scheda(p)).mat) === 0, 'zero è una scelta: filamento regalato');
  });

  await section('3. Una scheda salvata', async (apri) => {
    const p = await apri();
    await p.evaluate(async () => {
      const t = new Date().toISOString();
      await PartDB.savePartsBatch([{ ...PVApp.state.parts[0], id: 'PRV-AUT-001', name: 'Calcolata', weight: 85, printTimeMin: 180, filamentId: '', cost: 1.87, powerCost: 0.14, wearCost: 1.2, hardwareCost: '', laborCost: '', price: 12.84, updatedAt: t },
        { ...PVApp.state.parts[0], id: 'PRV-MAN-001', name: 'A mano', weight: 85, printTimeMin: 180, filamentId: '', cost: 4, powerCost: 0.14, wearCost: 1.2, hardwareCost: '', laborCost: '', price: 20, updatedAt: t }]);
      await window.PVInterno.reloadData();
    });
    await nuova(p, 'PRV-AUT-001');
    await p.fill('#f-weight', '170');
    check((await scheda(p)).mat === '3.74', 'cambiando il peso il costo lo segue');
    await p.evaluate(() => document.getElementById('editor-modal').classList.add('hidden'));
    await nuova(p, 'PRV-MAN-001');
    await p.fill('#f-weight', '170');
    const s = await scheda(p);
    check(Number(s.mat) === 4 && /a mano/.test(s.conto), 'se era stato scritto a mano resta com\'è');
  });

  await section('4. I prezzi già sbagliati', async (apri) => {
    const p = await apri();
    const metti = () => p.evaluate(async () => {
      const t = new Date().toISOString();
      const m = (i, name, x) => ({ ...PVApp.state.parts[0], id: `PRV-PRZ-00${i}`, name, weight: 85, printTimeMin: 180, filamentId: '', cost: '', powerCost: 0.14, wearCost: 1.2, hardwareCost: '', laborCost: '', updatedAt: t, ...x });
      await PartDB.savePartsBatch([m(1, 'Da quattro', { price: 5.36 }), m(2, 'Da due e mezzo', { price: 3.35 }), m(3, 'Deciso a voce', { price: 20 }), m(4, 'Materiale scritto', { price: 5.36, cost: 1.87 }), m(5, 'Senza peso', { price: 5.36, weight: '' })]);
      await window.PVInterno.reloadData();
      PVApp.notify();
    });
    check(!await p.locator('[data-go="prezzi"]').count(), 'di solito non c\'è niente da controllare');
    await metti();
    await pausa(p, 500);
    check(/2 prezzi da controllare/.test(await p.textContent('#view-dashboard')), 'la Dashboard trova solo quelli nati da quel conto');
    const costo = await p.evaluate(() => window.PVInterno.getPartTotalProductionCost(PVApp.state.parts.find((x) => x.id === 'PRV-PRZ-003')));
    check(Math.abs(costo - 3.21) < 0.01, `il costo è giusto da subito, senza riaprire la scheda (${costo})`);
    await p.click('[data-go="prezzi"]');
    await pausa(p, 350);
    const t = await p.textContent('#prezzi-lista');
    check(/Da quattro.*×4.*5,36.*12,84/.test(t) && /Da due e mezzo.*×2,5.*3,35.*8,03/.test(t) && !/Deciso a voce|Materiale scritto|Senza peso/.test(t), 'si vede il prezzo di adesso e quello giusto');
    await p.click('.prezzi-riga >> text=Da due e mezzo');
    check(/Correggi 1 prezzo/.test(await p.textContent('#btn-prezzi-ok')), 'si sceglie quali cambiare');
    await p.click('#btn-prezzi-ok');
    await pausa(p, 600);
    const l = await p.evaluate(async () => Object.fromEntries((await PartDB.getAllParts(true)).filter((x) => /PRV-PRZ/.test(x.id)).map((x) => [x.id.slice(-1), [x.price, x.cost]])));
    check(l[1][0] === 12.84 && l[2][0] === 3.35 && l[3][0] === 20 && l[4][0] === 5.36, `cambia solo quello scelto (${JSON.stringify(l)})`);
    check(!await p.locator('[data-go="prezzi"]').count() && Number(l[2][1]) === 1.87, 'e gli altri non vengono chiesti di nuovo');
    check(await p.evaluate(() => !!PVApp.state.settings.hasPendingSync), 'le correzioni partono per Drive');
  });

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('  ✓')).length}/${log.filter((l) => /^ {2}[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.log(log.join('\n')); console.error(err); process.exit(1); });
