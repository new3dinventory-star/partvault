/*
 * PartVault Studio — archivio di prova comune alle prove nel browser
 * (4 ricambi, 4 bobine, 3 ordini) e apertura dell'app con quei dati.
 */
'use strict';
const H = require('./helpers.js');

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

async function openApp(browser, baseUrl, { bridge = null, tauri = false, viewport = { width: 1440, height: 900 }, colorScheme = 'light', edit = null, initScript = null, tocco = false } = {}) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', colorScheme, locale: 'it-IT', hasTouch: tocco, isMobile: tocco });
  if (initScript) await ctx.addInitScript(initScript);
  if (bridge) await bridge.attach(ctx);
  if (tauri) {
    await ctx.addInitScript(() => {
      window.__cb = {};
      window.__notes = [];
      window.__disco = new Map(); // Documenti/PartVault finto: percorso → byte in base64
      window.__TAURI__ = {
        core: { invoke: async (cmd, a) => {
          if (cmd === 'bambu_sync_printers') return (a.printers || []).map((x) => ({ printerId: x.printerId, name: x.name, connected: true, gcodeState: 'IDLE', mcPercent: 0, amsTrays: [], hmsErrors: [] }));
          if (cmd === 'copia_dove') return '/home/prova/Documenti/PartVault';
          if (cmd === 'copia_elenco') return [...window.__disco].map(([p, d]) => ({ p, b: atob(d).length }));
          if (cmd === 'copia_scrivi') {
            if (window.__discoPieno) throw new Error('spazio su disco esaurito');
            let p = a.percorso.join('/');
            for (let n = 2; !a.sostituisci && window.__disco.has(p) && window.__disco.get(p) !== a.dati; n++) p = a.percorso.join('/').replace(/( \(\d+\))?(\.[^.]+)$/, ` (${n})$2`);
            window.__disco.set(p, a.dati);
            return p;
          }
          if (cmd === 'send_native_notification') window.__notes.push(a.title + ' | ' + a.body);
          return null;
        } },
        event: { listen: async (n, cb) => { window.__cb[n] = cb; return () => {}; } }
      };
    });
  }
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => { page.errors.push(String(e.message || e)); if (process.env.PV_STACK) console.log(e.stack); });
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
  // Un ordine dalla finestra vera: apre (o la trova aperta), cliente, un pezzo per volta scrivendone il codice, salva
  page.ordine = async ({ cliente = 'Cliente di prova', pezzi = [], salva = true } = {}) => {
    if (!await page.isOpen('ordine-modal')) { await page.evaluate(() => document.getElementById('btn-new-job').click()); await page.waitForTimeout(350); }
    if (cliente) await page.fill('#ord-client', cliente);
    for (const id of pezzi) { await page.fill('#ord-cerca', id); await page.press('#ord-cerca', 'Enter'); await page.waitForTimeout(80); }
    if (!salva) return;
    await page.click('#btn-ord-salva');
    await page.waitForTimeout(500);
  };
  page.view = async (v) => { await page.evaluate((x) => PVApp.switchView(x), v); await page.waitForTimeout(500); };
  page.job = (id) => page.evaluate((x) => JSON.parse(JSON.stringify(PVApp.state.printQueue.find((j) => j.id === x) || null)), id);
  page.grams = (id) => page.evaluate((x) => PVApp.state.filaments.find((f) => f.id === x).remainingGrams, id);
  page.stock = (id) => page.evaluate(async (x) => Number((await PartDB.getPart(x)).stock), id);
  page.toasts = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
  page.isOpen = (id) => page.evaluate((x) => !document.getElementById(x).classList.contains('hidden'), id);
  return { ctx, page };
}

module.exports = { DAY, isoDay, seedData, openApp };
