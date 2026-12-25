#!/usr/bin/env node
/*
 * PartVault Studio v9.3.22 — prove d'uso nel browser
 *
 *   1. Kit: si apre, si salva, alla consegna il pezzo "Da stock" cala dallo scaffale
 *   2. Preventivo → coda: stessi prezzi e stesso sconto; modificare l'ordine non li cambia
 *   3. Sync lenta: ordini, bobine, giacenze e schede cambiati mentre scrive arrivano su Drive
 *   4. Bambu: un file estraneo non tocca gli ordini; quello giusto li porta a "Pronto"
 *   5. Schermate: foto del catalogo, urgenze, card ordini, conteggi
 *
 * Esecuzione:  node tests/e2e_flows.js      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 * Confronto con una versione precedente:    PV_APP_DIR=../altra-versione node tests/e2e_flows.js
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');

const log = [];
let failures = 0;
function check(cond, msg) {
  log.push(`  ${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
}
async function section(name, fn) {
  log.push(`\n${name}`);
  try { await fn(); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n')[0]); }
}

// ---------- archivio di prova ----------
const DAY = 86400e3;
const isoDay = (d) => { const x = new Date(Date.now() + d * DAY); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
function seedData() {
  const t = new Date(Date.now() - 3 * DAY).toISOString();
  const fil = (id, color, g, inUse) => ({ id, code: 'BAM-PETG-' + id.toUpperCase(), model: 'Bambu Lab', type: 'PETG', colorName: color, colorHex: '#15803d', availability: g <= 0 ? 'Esaurito' : g <= 150 ? 'In esaurimento' : 'Disponibile', initialGrams: 1000, remainingGrams: g, lowThresholdGrams: 150, pricePerKg: 20, location: 'A1', inUse: !!inUse, createdAt: t, updatedAt: t, deleted: false });
  const part = (n, name, extra) => Object.assign({ id: 'PAN-MON-00' + n, name, brand: 'Panatta', model: 'Monolith', status: 'Definitivo', revision: 'Rev. A', revisionHistory: [], recommendedMaterial: 'PETG', filamentId: 'verde', printerId: 'prn_bambu_x1c', printTimeMinutes: 60, weight: 20, cost: 1, price: 10 * n, stock: 5, stockMin: 1, photos: [{ id: 'ph' + n, name: 'f.png', isCover: true }], attachments: [], assets: [], createdAt: t, updatedAt: t, stockUpdatedAt: t, deleted: false }, extra || {});
  const job = (id, n, extra) => Object.assign({ id, partId: 'PAN-MON-00' + n, partName: 'Pezzo ' + n, unitMinutes: 60, unitPrice: 10 * n, client: 'Palestra Olimpia', orderRef: '', qty: 1, filamentId: 'verde', printerId: 'prn_bambu_x1c', status: 'In coda', priority: 'normale', dueDate: '', notes: '', createdAt: t, updatedAt: t, deleted: false }, extra || {});
  return {
    parts: [part(1, 'Boccola'), part(2, 'Perno'), part(3, 'Staffa', { stock: 0 }), part(4, 'Distanziale')],
    filaments: [fil('verde', 'Verde', 900, true), fil('nero1', 'Nero', 0), fil('nero2', 'Nero', 1000), fil('rosso', 'Rosso', 80)],
    queue: [job('scaduto', 1, { dueDate: isoDay(-2) }), job('oggi', 2, { dueDate: isoDay(0) }), job('normale', 4, { client: 'Marco', unitPrice: 33 })]
  };
}

async function openApp(browser, baseUrl, { bridge = null, tauri = false, viewport = { width: 1440, height: 900 }, colorScheme = 'light', edit = null } = {}) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', colorScheme, locale: 'it-IT' });
  if (bridge) await bridge.attach(ctx);
  if (tauri) {
    await ctx.addInitScript(() => {
      window.__cb = {};
      window.__notes = [];
      window.__TAURI__ = {
        core: { invoke: async (cmd, a) => {
          if (cmd === 'bambu_sync_printers') return (a.printers || []).map((x) => ({ printerId: x.printerId, name: x.name, connected: true, gcodeState: 'IDLE', mcPercent: 0, amsTrays: [], hmsErrors: [] }));
          if (cmd === 'send_native_notification') window.__notes.push(a.title + ' | ' + a.body);
          return null;
        } },
        event: { listen: async (n, cb) => { window.__cb[n] = cb; return () => {}; } }
      };
    });
  }
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e.message || e)));
  await page.goto(baseUrl);
  await H.unlock(page);
  const data = seedData();
  if (edit) edit(data);
  await page.evaluate(async ({ d, cfg }) => {
    const c = document.createElement('canvas');
    c.width = 400; c.height = 300;
    const x = c.getContext('2d');
    x.fillStyle = '#c33'; x.fillRect(0, 0, 400, 300);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await PartDB.savePartsBatch(d.parts);
    await PartDB.saveFilesBatch(d.parts.map((p) => ({ id: p.photos[0].id, partId: p.id, kind: 'photo', name: 'f.png', mime: 'image/png', size: blob.size, blob })));
    await Platform.setStorage('filaments_v1', d.filaments);
    await Platform.setStorage('printQueue_v1', d.queue);
    if (cfg) await Platform.setStorage('settings', Object.assign(PVApp.state.settings, cfg));
  }, { d: data, cfg: bridge ? { driveFolderUrl: H.FOLDER_URL, bridgeUrl: H.BRIDGE_URL, bridgeSecret: 'k', syncEngine: 'bridge', autoSyncEnabled: true, pollIntervalSeconds: 60, syncMedia: 'none' } : null });
  if (tauri) {
    await page.evaluate(async () => {
      localStorage.setItem('pv_bambu_secrets_v1', JSON.stringify({ prn_bambu_x1c: '12345678' }));
      const pr = PVApp.state.printers.find((p) => p.id === 'prn_bambu_x1c');
      Object.assign(pr, { bambuEnabled: true, bambuIp: '192.168.1.50', bambuSerial: '01S00C000000000' });
      await Platform.setStorage('printers_v1', PVApp.state.printers);
    });
  }
  await page.reload();
  await H.unlock(page);
  await page.waitForTimeout(400);
  page.view = async (v) => { await page.evaluate((x) => PVApp.switchView(x), v); await page.waitForTimeout(500); };
  page.job = (id) => page.evaluate((x) => JSON.parse(JSON.stringify(PVApp.state.printQueue.find((j) => j.id === x) || null)), id);
  page.grams = (id) => page.evaluate((x) => PVApp.state.filaments.find((f) => f.id === x).remainingGrams, id);
  page.stock = (id) => page.evaluate(async (x) => Number((await PartDB.getPart(x)).stock), id);
  page.toasts = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
  page.isOpen = (id) => page.evaluate((x) => !document.getElementById(x).classList.contains('hidden'), id);
  return { ctx, page };
}

async function saveOrder(page, { client, partId, status }) {
  await page.evaluate(({ client: c, partId: p, status: s }) => {
    const sel = document.getElementById('jq-part-id');
    if (p) { sel.value = p; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    if (c) document.getElementById('jq-client').value = c;
    if (s) document.getElementById('jq-status').value = s;
    document.getElementById('queue-form').requestSubmit();
  }, { client, partId, status });
  await page.waitForTimeout(350);
}

(async () => {
  const server = await H.startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  const browser = await chromium.launch(launch);

  await section('1. Kit / Bundle', async () => {
    const { ctx, page } = await openApp(browser, baseUrl);
    await page.view('queue');
    await page.click('#btn-new-bundle');
    await page.waitForTimeout(400);
    const opened = await page.isOpen('kit-bundle-modal');
    check(opened, '"+ Nuovo Kit / Bundle" apre la finestra');
    if (opened) {
      await page.fill('#qbm-name', 'Kit prova');
      await page.fill('#qbm-client', 'Palestra Olimpia');
      for (const id of ['PAN-MON-001', 'PAN-MON-003']) {
        await page.selectOption('#qbm-add-part', id);
        await page.click('#btn-qbm-add-part');
      }
      await page.evaluate(() => document.getElementById('bundle-form').requestSubmit());
      await page.waitForTimeout(500);
      const kit = await page.evaluate(() => PVApp.state.printQueue.filter((j) => j.bundleName === 'Kit prova').map((j) => ({ id: j.id, partId: j.partId, fromStock: !!j.fromStock, status: j.status })));
      check(kit.length === 2 && kit[0].fromStock && kit[0].status === 'Pronto' && !kit[1].fromStock && kit[1].status === 'In coda', 'il Kit va in coda: 1 pezzo da stock, 1 da stampare');
      const g0 = await page.grams('verde');
      await page.evaluate((id) => PVApp.closeJob(id, false), kit[0].id);
      await page.waitForTimeout(400);
      check(await page.stock('PAN-MON-001') === 4 && await page.grams('verde') === g0, 'pezzo da stock consegnato: scaffale 5 → 4, filamento invariato');
      await page.evaluate(() => [...document.querySelectorAll('.toast-action-btn')].pop().click());
      await page.waitForTimeout(500);
      check(await page.stock('PAN-MON-001') === 5, '"Annulla" rimette il pezzo a scaffale');
    }
    check(page.errors.length === 0, 'nessun errore JavaScript' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
    await ctx.close();
  });

  await section('2. Prezzi: preventivo, coda, modifica ordine', async () => {
    const { ctx, page } = await openApp(browser, baseUrl);
    await page.view('catalog');
    await page.evaluate(() => ['PAN-MON-001', 'PAN-MON-002'].forEach((id) => document.querySelector(`#catalog-grid [data-action="toggle-quote"][data-part-id="${id}"]`).click()));
    await page.click('#btn-open-quote-builder');
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      const row = [...document.querySelectorAll('#quote-builder-tbody tr')].find((r) => r.textContent.includes('PAN-MON-001'));
      const [qty, price] = row.querySelectorAll('input[type=number]');
      set(qty, '3'); set(price, '9.99');
      set(document.getElementById('q-discount'), '15');
      document.getElementById('q-client-name').value = 'Cliente Preventivo';
    });
    const euro = (s) => Number(String(s).replace(/[^\d,]/g, '').replace(',', '.'));
    const quoteTotal = euro(await page.textContent('#q-final-total'));
    await page.click('#btn-qm-to-queue');
    await page.waitForTimeout(500);
    const jobs = await page.evaluate(() => PVApp.state.printQueue.filter((j) => j.client === 'Cliente Preventivo').map((j) => ({ id: j.id, q: j.qty, u: j.unitPrice, p: j.partId })));
    const queueTotal = Math.round(jobs.reduce((s, j) => s + j.q * j.u, 0) * 100) / 100;
    check(jobs.length === 2 && Math.abs(queueTotal - quoteTotal) < 0.011, `totale in coda uguale al preventivo (${quoteTotal} € → ${queueTotal} €)`);

    const first = jobs.find((j) => j.p === 'PAN-MON-001') || jobs[0];
    await page.evaluate((id) => PVApp.openJob(id), first.id);
    await page.waitForTimeout(400);
    const shown = euro(await page.textContent('#jq-est-value'));
    check(Math.abs(shown - first.q * first.u) < 0.011, 'la finestra ordine mostra il valore concordato');
    await page.evaluate(() => { document.getElementById('jq-notes').value = 'solo una nota'; });
    await saveOrder(page, {});
    const after = await page.job(first.id);
    check(after.unitPrice === first.u && after.notes === 'solo una nota', 'aggiungere una nota non cambia il prezzo');

    await page.evaluate(() => PVApp.openJob('normale'));
    await page.waitForTimeout(400);
    await page.evaluate(() => { document.getElementById('jq-notes').value = 'consegna lunedì'; });
    await saveOrder(page, {});
    check((await page.job('normale')).unitPrice === 33, 'prezzo concordato 33 € (listino 40 €) conservato dopo una modifica');

    const g0 = await page.grams('verde');
    await page.evaluate(() => PVApp.openJob('normale'));
    await page.waitForTimeout(400);
    await saveOrder(page, { status: 'Completato' });
    await page.waitForTimeout(400);
    const closed = await page.job('normale');
    check(closed.status === 'Completato' && !!closed.completedAt && await page.grams('verde') === g0 - 20, '"Completato" dalla finestra ordine scala 20 g e registra la data');
    check(page.errors.length === 0, 'nessun errore JavaScript' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
    await ctx.close();
  });

  await section('3. Modifiche durante una sync lenta', async () => {
    const DELAY = 2500;
    const bridge = H.createFakeBridge({ delay: DELAY });
    const { ctx, page } = await openApp(browser, baseUrl, { bridge });
    const { drive } = bridge;
    const idle = async () => {
      await H.waitFor(() => page.evaluate(() => !PVApp.state.syncInFlight && !PVApp.state.settings.hasPendingSync && !PVApp.state.autoPushTimer), { timeout: 40000, what: 'fine sync' });
    };
    await H.waitFor(() => drive.catalog, { what: 'prima sync' });
    await idle();

    const writes = () => drive.log.filter((a) => a === 'writeCatalog').length;
    const w0 = writes();
    await page.evaluate(() => PVApp.newJobForPart('PAN-MON-001'));
    await page.waitForTimeout(300);
    await saveOrder(page, { client: 'ORDINE A' });
    await H.waitFor(() => writes() > w0, { what: 'scrittura su Drive in corso' });
    // da qui PartVault sta aspettando la risposta di writeCatalog
    await page.evaluate(() => PVApp.newJobForPart('PAN-MON-002'));
    await page.waitForTimeout(200);
    await saveOrder(page, { client: 'ORDINE B' });
    await page.evaluate(async () => {
      await PVApp.adjustStock('PAN-MON-004', 2);
    });
    const during = await page.evaluate(() => PVApp.state.syncInFlight);
    check(during, 'le modifiche cadono davvero durante la scrittura');
    await H.waitFor(() => page.evaluate(() => !PVApp.state.syncInFlight), { what: 'fine prima scrittura' });
    await page.waitForTimeout(1200);
    await idle().catch(() => {});
    const clients = await page.evaluate(() => PVApp.state.printQueue.map((j) => j.client));
    const saved = await page.evaluate(async () => (await Platform.getStorage('printQueue_v1', [])).map((j) => j.client));
    const remote = drive.catalog.printQueue.map((j) => j.client);
    check(clients.includes('ORDINE A') && clients.includes('ORDINE B'), 'ordini A e B visibili');
    check(saved.includes('ORDINE B'), 'ordine B salvato sul dispositivo');
    check(remote.includes('ORDINE A') && remote.includes('ORDINE B'), 'ordini A e B su Drive');
    check(Number(drive.catalog.parts.find((p) => p.id === 'PAN-MON-004').stock) === 7, 'giacenza 5 → 7 arrivata su Drive');

    // Un collega cambia la stessa scheda su Drive mentre qui si modifica la giacenza durante la lettura
    const rp = drive.catalog.parts.find((p) => p.id === 'PAN-MON-002');
    rp.name = 'Perno (nome del collega)';
    rp.updatedAt = new Date(Date.now() + 500).toISOString();
    drive.modifiedTime = new Date(Date.now() + 1000).toISOString();
    const r0 = drive.log.length;
    page.evaluate(() => PVApp.syncNow({ silent: true })).catch(() => {});
    await H.waitFor(() => drive.log.slice(r0).includes('readCatalog'), { what: 'lettura da Drive' });
    await page.waitForTimeout(150);
    await page.evaluate(() => PVApp.adjustStock('PAN-MON-002', 3));
    await page.waitForTimeout(DELAY);
    await H.waitFor(() => page.evaluate(() => !PVApp.state.syncInFlight), { timeout: 20000, what: 'fine sync' });
    await page.waitForTimeout(1200);
    await idle().catch(() => {});
    const lp = await page.evaluate(() => PartDB.getPart('PAN-MON-002'));
    const dp = drive.catalog.parts.find((p) => p.id === 'PAN-MON-002');
    check(lp.name === 'Perno (nome del collega)' && Number(lp.stock) === 8, 'sul dispositivo: nome del collega + giacenza locale (5 → 8)');
    check(dp.name === 'Perno (nome del collega)' && Number(dp.stock) === 8, 'su Drive: nome del collega + giacenza locale');
    check(page.errors.length === 0, 'nessun errore JavaScript' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
    await ctx.close();
  });

  await section('4. Stampante Bambu', async () => {
    const { ctx, page } = await openApp(browser, baseUrl, {
      tauri: true,
      edit: (d) => {
        d.queue[0].qty = 4; d.queue[0].dueDate = '';
        d.queue.push(Object.assign({}, d.queue[2], { id: 'scorta', partId: 'PAN-MON-003', client: '', qty: 1 }));
      }
    });
    await H.waitFor(() => page.evaluate(() => !!window.__cb['bambu://telemetry']), { what: 'ascolto telemetria' });
    const snap = (st, pct, name) => page.evaluate(([s, p, n]) => window.__cb['bambu://telemetry']({ payload: { printerId: 'prn_bambu_x1c', name: 'X1C', connected: true, gcodeState: s, mcPercent: p, remainingMinutes: 5, layerNum: 1, totalLayerNum: 2, subtaskName: n, nozzleTemp: 200, nozzleTarget: 200, bedTemp: 60, bedTarget: 60, statusText: '', amsTrays: [], hmsErrors: [], lastError: '' } }), [st, pct, name]);
    const print = async (name) => {
      await snap('RUNNING', 5, name); await page.waitForTimeout(350);
      const mid = await page.evaluate(() => PVApp.state.printQueue.filter((j) => j.status === 'In stampa').map((j) => j.id));
      await snap('RUNNING', 95, name); await snap('FINISH', 100, name); await page.waitForTimeout(700);
      await snap('IDLE', 0, name);
      return mid;
    };
    const g0 = await page.grams('verde');
    await print('portachiavi_regalo');
    const st = await page.evaluate(() => PVApp.state.printQueue.map((j) => j.status));
    check(st.every((s) => s === 'In coda') && await page.stock('PAN-MON-001') === 5 && await page.grams('verde') === g0, 'file estraneo: nessun ordine, stock o filamento toccato');
    await print('PAN-MON-0011_altro');
    check((await page.job('scaduto')).status === 'In coda', 'PAN-MON-0011 non viene scambiato per PAN-MON-001');

    const mid = await print('PAN-MON-001_Boccola_file01');
    const a = await page.job('scaduto');
    check(mid.includes('scaduto'), 'file giusto: l\'ordine passa a "In stampa" da solo');
    check(a.status === 'Pronto' && await page.stock('PAN-MON-001') === 5 && await page.grams('verde') === g0, 'ordine cliente da 4 pezzi: "Pronto", senza toccare stock e filamento');
    await print('PAN-MON-003_Staffa');
    const b = await page.job('scorta');
    check(b.status === 'Completato' && await page.stock('PAN-MON-003') === 1 && await page.grams('verde') === g0 - 20, 'ordine di magazzino da 1 pezzo: chiuso, +1 a scaffale, 20 g scalati');
    check(page.errors.length === 0, 'nessun errore JavaScript' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
    await ctx.close();
  });

  await section('5. Schermate', async () => {
    for (const [label, viewport, colorScheme, minW] of [['computer', { width: 1440, height: 900 }, 'light', 200], ['telefono', { width: 390, height: 844 }, 'dark', 150]]) {
      const { ctx, page } = await openApp(browser, baseUrl, { viewport, colorScheme });
      await page.view('catalog');
      const m = await page.evaluate(() => { const r = document.querySelector('#catalog-grid .card-media').getBoundingClientRect(); return { w: r.width, h: r.height }; });
      check(m.w >= minW && m.w / m.h > 0.85 && m.w / m.h < 1.5, `${label}: foto del catalogo grande e in proporzione (${Math.round(m.w)}×${Math.round(m.h)})`);
      await page.evaluate(() => document.querySelector('#catalog-grid .part-card .card-brand-row').click());
      await page.waitForTimeout(400);
      check(await page.evaluate(() => { const e = document.querySelector('.cat-dp-media'); return !!e && e.getBoundingClientRect().height > 100; }), `${label}: la foto si vede anche nel pannello rapido`);
      await page.view('queue');
      const gap = await page.evaluate(() => { const c = document.querySelector('.queue-card.q-card-v2'); const b = c.querySelector('.q2-actions'); return c.getBoundingClientRect().right - b.getBoundingClientRect().right; });
      check(gap >= 0 && gap < 24, `${label}: pulsanti della card ordine allineati a destra`);
      await page.view('dashboard');
      const row = await page.evaluate(() => { const e = document.querySelector('.pv-riga:has(.pv-scade)'); const cs = getComputedStyle(e); return { bw: cs.borderTopWidth, bg: cs.backgroundColor, tag: e.querySelector('.pv-scade').textContent.trim(), w: e.getBoundingClientRect().width / e.closest('section').getBoundingClientRect().width }; });
      check(row.bw === '0px' && row.bg === 'rgba(0, 0, 0, 0)' && row.w > 0.8 && /^Scaduto/.test(row.tag), `${label}: urgenze con stile e scadenza leggibile ("${row.tag}")`);
      if (label === 'computer') {
        const [badge, tile] = await page.evaluate(() => [document.getElementById('nav-count-filaments').textContent.trim(), [...document.querySelectorAll('.pv-numero')].find((t) => /Filamenti bassi/.test(t.textContent)).querySelector('b').textContent.trim()]);
        check(badge === '1' && tile === '1', `filamenti bassi: stesso numero nel menu e in Dashboard (${badge} e ${tile})`);
        await page.click('.pv-riga:has(.pv-scade)');
        await page.waitForTimeout(600);
        check(await page.isOpen('queue-modal') && await page.inputValue('#jq-part-id') === 'PAN-MON-001', 'clic su un\'urgenza: apre quell\'ordine');
        await page.evaluate(() => document.querySelector('[data-close-modal="queue-modal"]').click());
        await page.view('dashboard');
        await page.waitForTimeout(3500);
        await page.click('.pv-righe [data-part]');
        await page.waitForTimeout(700);
        const t = await page.toasts();
        check(!t.some((x) => /Errore imprevisto/.test(x)), 'clic su "Sotto scorta": nessun falso errore' + (t.length ? ` (${t.join(' | ').slice(0, 90)})` : ''));
        await page.evaluate(() => document.querySelectorAll('.modal-backdrop').forEach((x) => x.classList.add('hidden')));
        await page.view('catalog');
        await page.evaluate(() => document.querySelector('#catalog-grid .part-card .card-brand-row').click());
        await page.waitForTimeout(300);
        await page.evaluate(() => document.querySelector('[data-dp-act="open-filament"]').click());
        await page.waitForTimeout(600);
        check(await page.evaluate(() => PVApp.state.activeView === 'filaments' && !document.getElementById('fil-detail').classList.contains('hidden')), 'dal pannello rapido si apre il filamento collegato');
      }
      check(page.errors.length === 0, `${label}: nessun errore JavaScript` + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
      await ctx.close();
    }
  });

  await browser.close();
  server.close();
  console.log('PartVault — prove d\'uso nel browser' + (process.env.PV_APP_DIR ? ` (${H.APP_DIR})` : ''));
  console.log(log.join('\n'));
  const total = log.filter((l) => /^ {2}[✓✗]/.test(l)).length;
  console.log(`\n${total - failures}/${total} verifiche superate`);
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
