#!/usr/bin/env node
/*
 * PartVault Studio v9.7 — pezzi su misura: finestra, file, scheda, revisioni, sync
 *
 * Esecuzione:  node tests/e2e_misura.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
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
  const apri = async (opts) => { const x = await openApp(browser, baseUrl, opts); aperte.push(x); x.page.ctx = x.ctx; return x.page; };
  try { await fn(apri); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n')[0]); }
  for (const { ctx, page } of aperte) {
    if (page.errors.length) check(false, 'errori JavaScript: ' + page.errors.join(' | '));
    await ctx.close();
  }
}
const pausa = (p, ms) => p.waitForTimeout(ms);
const sync = async (p) => { await p.evaluate(() => PVApp.syncNow({ silent: true })); await pausa(p, 900); };
const pronto = async (p) => { await p.waitForFunction(() => PVPezzi.stato.solido && !document.getElementById('mis-crea').disabled && document.getElementById('mis-carico').classList.contains('hidden'), null, { timeout: 15000 }); await pausa(p, 350); };
const quote = (p) => p.evaluate(() => [...document.querySelectorAll('#mis-disegno .mis-q text')].map((t) => t.textContent));
const scheda = (p, id) => p.evaluate((x) => { const q = PVApp.state.parts.find((y) => y.id === x); return q ? JSON.parse(JSON.stringify(q)) : null; }, id);
const salva = async (p) => { await p.evaluate(() => document.getElementById('part-form').requestSubmit()); await pausa(p, 1100); };
// Misura il file allegato a una scheda, letto come lo legge il visualizzatore 3D
const ingombro = (p, fileId) => p.evaluate(async (id) => {
  const f = await PartDB.getFile(id);
  const g = await Parser3MF.extractGeometry(f.blob);
  const q = g.positions;
  const m = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < q.length; i += 3) for (let c = 0; c < 3; c++) { m[c] = Math.min(m[c], q[i + c]); m[c + 3] = Math.max(m[c + 3], q[i + c]); }
  return [0, 1, 2].map((c) => Math.round((m[c + 3] - m[c]) * 10) / 10).sort((x, y) => x - y).join('×');
}, fileId);

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. Dalle misure alla scheda', async (apri) => {
    const p = await apri({ viewport: PHONE });
    await p.view('catalog');
    await p.evaluate(() => document.getElementById('btn-new-part').click());
    await pausa(p, 700);
    await p.click('#btn-mis-nuovo');
    await pausa(p, 500);
    check(await p.isOpen('mis-modal') && await p.evaluate(() => document.querySelectorAll('.mis-tipo').length) === 6, 'si apre da "Nuovo ricambio" con sei tipi');
    await p.click('.mis-tipo:has-text("Boccola")');
    await pronto(p);
    check((await quote(p)).join() === 'Ø 20,3,Ø 24,85,30,Ø 34,3', `il disegno ha le quote del pezzo che uscirà, gioco compreso (${(await quote(p)).join()})`);
    await p.fill('#mis-f-perno', '24');
    await pausa(p, 500);
    check(/ne servono almeno 1,2/.test(await p.textContent('#mis-campi [data-campo="sede"]')) && await p.isDisabled('#mis-crea'), 'misure impossibili: lo dice sotto al campo giusto e non fa andare avanti');
    await p.fill('#mis-f-perno', '16,5');
    await pronto(p);
    check((await quote(p)).includes('Ø 16,8'), 'accetta la virgola e ridisegna mentre scrivi');
    await p.click('.mis-seg [data-v="no"]');
    await pronto(p);
    check(!(await quote(p)).includes('Ø 34') && !await p.$('#mis-f-flangia'), 'senza flangia spariscono i suoi campi');
    await p.click('[data-vista="3d"]');
    await pausa(p, 700);
    check(await p.evaluate(() => { const c = document.getElementById('mis-3d'); return !c.classList.contains('hidden') && c.width > 100; }), 'vista 3D');
    await p.click('#mis-crea');
    await p.waitForFunction(() => document.getElementById('mis-modal').classList.contains('hidden'), null, { timeout: 10000 });
    await pausa(p, 800);
    const v = (id) => p.evaluate((x) => document.getElementById(x).value, id);
    check(await v('f-name') === 'Boccola Ø 16,5 in sede 25, lunga 30' && await v('f-dimensions') === 'Ø 24.9×30 mm' && Number(await v('f-weight')) > 3, `la scheda è già compilata (${await v('f-name')}; ${await v('f-dimensions')}; ${await v('f-weight')} g)`);
    await p.evaluate(() => { document.getElementById('f-brand').value = 'Panatta'; });
    await salva(p);
    const s = await p.evaluate(() => JSON.parse(JSON.stringify(PVApp.state.parts.find((x) => /Boccola Ø 16,5/.test(x.name)) || null)));
    check(s && s.misure && s.misure.t === 'boccola' && s.misure.v.perno === 16.5 && s.attachments.length === 1 && s.photos.length === 1 && s.photos[0].isCover, 'salvata con le misure, il file .3mf e la copertina');
    check(await ingombro(p, s.attachments[0].id) === '24.9×24.9×30', `il file allegato ha le misure giuste (${await ingombro(p, s.attachments[0].id)})`);
  });

  await section('2. Cambiare le misure', async (apri) => {
    const p = await apri({ edit: (d) => { d.parts[0].misure = { t: 'distanziale', v: { vite: 10, viteG: 'l', esterno: 24, spessore: 12, incasso: 'no', testa: 16, chiave: 17, profondo: 6 }, g: 20, m: 60, n: 'Boccola' }; } });
    await p.view('catalog');
    await p.evaluate(() => PVApp.openPart('PAN-MON-001'));
    await pausa(p, 500);
    await p.click('#btn-psm-misure');
    await pronto(p);
    check(await p.inputValue('#mis-f-esterno') === '24' && await p.textContent('#mis-crea') === 'Aggiorna la scheda', 'dalla scheda si riaprono le misure di allora');
    await p.click('#mis-crea');
    await pausa(p, 500);
    check(await p.isOpen('mis-modal') && /stesse di prima/.test((await p.toasts()).join()), 'senza cambi non fa una revisione inutile');
    await p.fill('#mis-f-esterno', '28');
    await pronto(p);
    await p.click('#mis-crea');
    await p.waitForFunction(() => document.getElementById('mis-modal').classList.contains('hidden'), null, { timeout: 10000 });
    await pausa(p, 900);
    await salva(p);
    const s = await scheda(p, 'PAN-MON-001');
    const ult = s.revisionHistory[s.revisionHistory.length - 1];
    check(s.revision === 'Rev. B' && ult.note === 'Ø esterno 24 → 28', `revisione nuova con scritto cosa è cambiato (${s.revision}: ${ult.note})`);
    check(s.misure.v.esterno === 28 && s.dimensions === 'Ø 28×12 mm' && s.weight !== 20 && s.price === 10, `misure, ingombro e peso aggiornati, prezzo com'era (${s.dimensions}, ${s.weight} g)`);
    check(s.photos.length === 1 && s.attachments.filter((a) => !a.archived).length === 1, 'foto invariata, un solo file attivo');
    // peso corretto a mano: non si tocca
    await p.evaluate(async () => { const q = PVApp.state.parts.find((x) => x.id === 'PAN-MON-001'); q.weight = 9.9; await PartDB.savePart(q); });
    await p.evaluate(() => PVApp.cambiaMisure('PAN-MON-001'));
    await pronto(p);
    await p.fill('#mis-f-spessore', '14');
    await pronto(p);
    await p.click('#mis-crea');
    await pausa(p, 1500);
    await salva(p);
    const z = await scheda(p, 'PAN-MON-001');
    check(z.revision === 'Rev. C' && z.weight === 9.9 && z.attachments.filter((a) => a.archived).length === 1, `il peso corretto a mano resta, il file di prima va in archivio (${z.weight} g)`);
  });

  await section('3. Tutti i tipi', async (apri) => {
    const p = await apri({ viewport: PHONE });
    for (const t of ['boccola', 'distanziale', 'puleggia', 'tappo', 'paracolpo', 'pomello']) {
      await p.evaluate((x) => PVPezzi.apri({ tipo: x }), t);
      await p.waitForFunction((x) => PVPezzi.stato.solido && PVPezzi.stato.solido.tipo === x, t, { timeout: 15000 });
      await pausa(p, 400);
      const r = await p.evaluate(() => {
        const b = document.getElementById('mis-disegno').getBoundingClientRect();
        const fuori = [...document.querySelectorAll('#mis-disegno rect,#mis-disegno text')].filter((e) => { const x = e.getBoundingClientRect(); return x.left < b.left - 1 || x.right > b.right + 1 || x.top < b.top - 1 || x.bottom > b.bottom + 1; }).length;
        const m = document.querySelector('#mis-modal .modal').getBoundingClientRect();
        const larghi = [...document.querySelectorAll('#mis-modal button,#mis-modal input,#mis-modal select')].filter((e) => e.offsetParent && e.getBoundingClientRect().right > m.right + 1).length;
        return { fuori, larghi, q: document.querySelectorAll('#mis-disegno .mis-q').length };
      });
      check(r.fuori === 0 && r.larghi === 0 && r.q >= 3, `${t}: quote dentro la tavola, niente fuori dallo schermo (${r.q} quote)`);
    }
    await p.evaluate(() => PVPezzi.apri({ tipo: 'tappo' }));
    await pronto(p);
    await p.evaluate(() => document.getElementById('mis-f-b').focus());
    await pausa(p, 400);
    check(await p.evaluate(() => document.querySelector('[data-vista="sopra"]').classList.contains('active') && document.querySelector('.mis-q.attiva text').textContent) === '40', 'toccando il lato corto il disegno passa da sopra e lo evidenzia');
    await p.evaluate(() => history.back());
    await pausa(p, 600);
    check(!await p.isOpen('mis-modal') && p.url().startsWith('http'), 'Indietro chiude la finestra');
  });

  await section('4. Scaricare', async (apri) => {
    const p = await apri();
    await p.evaluate(() => PVPezzi.apri({ tipo: 'puleggia' }));
    await pronto(p);
    for (const [voce, fine] of [['File .3mf', /^Puleggia_D_90x24_cavo_5_cuscinetto_6203\.3mf$/], ['File .stl', /\.stl$/]]) {
      await p.click('#mis-scarica');
      await pausa(p, 250);
      const [d] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click(`#pv-fil-menu >> text=${voce}`)]);
      check(fine.test(d.suggestedFilename()), `${voce}: ${d.suggestedFilename()}`);
    }
  });

  await section('5. Quando qualcosa manca', async (apri) => {
    const p = await apri();
    await p.ctx.route('**/pezzi_motore.js*', (r) => r.abort());
    await p.evaluate(() => PVPezzi.apri({ tipo: 'boccola' }));
    await pronto(p);
    check((await quote(p)).length === 5, 'se il lavoro in disparte non parte, lo fa la pagina');
    const q = await apri();
    await q.ctx.route('**/cad/**', (r) => r.abort());
    await q.evaluate(() => PVPezzi.apri({ tipo: 'boccola' }));
    await q.waitForFunction(() => document.getElementById('mis-avvisi').textContent.length > 10, null, { timeout: 10000 });
    check(/serve internet/.test(await q.textContent('#mis-avvisi')) && await q.isDisabled('#mis-crea'), 'senza motore spiega cosa fare');
    await q.ctx.unroute('**/cad/**');
    await q.fill('#mis-f-perno', '18');
    await pronto(q);
    check((await quote(q)).includes('Ø 18,3'), 'tornata la rete, riprende');
    q.errors.length = 0; // il caricamento interrotto di proposito
    await q.evaluate(() => { PVPezzi.chiudi(); document.getElementById('btn-showroom-enter').click(); });
    await pausa(q, 500);
    await q.evaluate(() => PVPezzi.apri());
    check(!await q.isOpen('mis-modal'), 'nella Vista Cliente non si apre');
  });

  await section('6. Due dispositivi', async (apri) => {
    const bridge = H.createFakeBridge({ delay: 10 });
    const conMisure = (d) => { d.parts[0].misure = { t: 'distanziale', v: { vite: 10, esterno: 24, spessore: 12 }, g: 5, m: 15, n: 'x' }; };
    const a = await apri({ bridge, edit: conMisure });
    const b = await apri({ bridge });
    await sync(a);
    await b.evaluate(async () => { const q = await PartDB.getPart('PAN-MON-001'); q.notes = 'scritta da un dispositivo vecchio'; q.updatedAt = new Date(Date.now() + 1500).toISOString(); await PartDB.savePart(q); PVApp.state.parts.splice(PVApp.state.parts.findIndex((x) => x.id === q.id), 1, q); });
    for (const p of [b, a, b]) await sync(p);
    for (const [chi, p] of [['A', a], ['B', b]]) {
      const s = await scheda(p, 'PAN-MON-001');
      check(s.notes === 'scritta da un dispositivo vecchio' && s.misure && s.misure.v.esterno === 24, `dispositivo ${chi}: le misure non si perdono`);
    }
  });

  await browser.close();
  server.close();
  const tot = log.filter((l) => /^ {2}[✓✗]/.test(l)).length;
  console.log(log.join('\n'));
  console.log(`\n${tot - failures}/${tot} verifiche superate`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(log.join('\n')); console.error(err); process.exit(1); });
