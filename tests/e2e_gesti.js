#!/usr/bin/env node
/*
 * PartVault Studio v11.1.0 — animazioni e gesti: i fogli seguono il dito, si chiudono con uno scatto e rientrano se
 * serve una conferma; chi esce da un elenco non resta in giro; con le animazioni spente cambia tutto subito.
 *
 * Esecuzione:  node tests/e2e_gesti.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { openApp } = require('./archivio_prova.js');

const log = [];
let failures = 0;
let browser;
let baseUrl;
const TEL = { viewport: { width: 390, height: 844 }, tocco: true };
function check(cond, msg) { log.push(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; }
async function section(name, fn) {
  if (process.argv[2] && !name.toLowerCase().includes(process.argv[2].toLowerCase())) return;
  log.push(`\n${name}`);
  const aperte = [];
  const apri = async (opts) => {
    const x = await openApp(browser, baseUrl, opts);
    const cdp = await x.ctx.newCDPSession(x.page);
    // un dito vero: gli eventi passano dal compositore come su un telefono
    x.page.dito = async (da, a, { passi = 12, ms = 200, lascia = true, ferma = 0 } = {}) => {
      const punto = (p) => [{ x: Math.round(p[0]), y: Math.round(p[1]) }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: punto(da) });
      for (let i = 1; i <= passi; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: punto([da[0] + (a[0] - da[0]) * i / passi, da[1] + (a[1] - da[1]) * i / passi]) });
        await x.page.waitForTimeout(ms / passi);
      }
      if (ferma) await x.page.waitForTimeout(ferma);
      if (lascia) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    x.page.su = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    aperte.push(x);
    return x.page;
  };
  try { await fn(apri); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n').slice(0, 2).join(' ')); }
  const errs = aperte.flatMap((x) => x.page.errors);
  if (errs.length) check(false, 'errori JavaScript: ' + errs.slice(0, 3).join(' | '));
  for (const x of aperte) await x.ctx.close().catch(() => {});
}
const chiuso = (p, id) => p.evaluate((x) => document.getElementById(x).classList.contains('hidden'), id);
const alto = (p, sel) => p.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), sel);
const sinistra = (p, sel) => p.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().left), sel);
const pausa = (p, ms) => p.waitForTimeout(ms);

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  browser = await chromium.launch(launch);

  await section('1. Le finestre seguono il dito', async (apri) => {
    const p = await apri(TEL);
    await p.evaluate(() => window.PVInterno.apriOrdine());
    await pausa(p, 700);
    const M = '#ordine-modal > .modal';
    const su = await alto(p, M);
    await p.dito([200, su + 30], [200, su + 100], { lascia: false });
    check(Math.abs(await alto(p, M) - (su + 70)) < 6, 'la finestra sta sotto il dito');
    await pausa(p, 200);
    await p.su();
    await pausa(p, 600);
    check(!await chiuso(p, 'ordine-modal') && Math.abs(await alto(p, M) - su) < 3, 'lasciata presto, torna al suo posto');
    await p.dito([200, su + 30], [200, su + 240], { ms: 60, passi: 4 });
    await pausa(p, 700);
    check(await chiuso(p, 'ordine-modal'), 'uno scatto la chiude');

    // con qualcosa di scritto l'app chiede conferma: la finestra rientra
    await p.evaluate(() => window.PVInterno.apriOrdine());
    await pausa(p, 600);
    await p.fill('#ord-client', 'Palestra Olimpia');
    await p.dito([200, su + 30], [200, su + 480], { ms: 160 });
    await pausa(p, 700);
    const chiede = await p.evaluate(() => !document.getElementById('confirm-modal').classList.contains('hidden'));
    check(chiede && !await chiuso(p, 'ordine-modal') && Math.abs(await alto(p, M) - su) < 6, 'con dati non salvati chiede prima, e la finestra è ancora lì');
    await p.evaluate(() => [...document.querySelectorAll('#confirm-modal .btn')].forEach((b, i, l) => { if (i === l.length - 1) b.click(); }));
    await pausa(p, 700);
    check(await p.evaluate(() => { const m = document.querySelector('#ordine-modal > .modal'); return !m.style.transform && !m.classList.contains('pv-preso'); }), 'e non resta niente fuori posto');
  });

  await section('2. Dal contenuto e dal bordo', async (apri) => {
    const p = await apri(TEL);
    await p.evaluate(() => PVApp.openPart('PAN-MON-001'));
    await pausa(p, 900);
    const M = '#part-summary-modal > .modal';
    const scorre = await p.evaluate((s) => { const m = document.querySelector(s); const b = [m, ...m.querySelectorAll('*')].find((x) => x.scrollHeight > x.clientHeight + 30 && /auto|scroll/.test(getComputedStyle(x).overflowY)); if (!b) return false; b.id = b.id || 'prova-scorre'; b.scrollTop = 120; return b.id; }, M);
    if (scorre) {
      await p.dito([200, 420], [200, 640]);
      await pausa(p, 500);
      check(!await chiuso(p, 'part-summary-modal'), 'se il contenuto è a metà il dito lo scorre, non chiude');
      await p.evaluate((id) => { document.getElementById(id).scrollTop = 0; }, scorre);
    }
    await p.dito([6, 500], [150, 510], { lascia: false });
    const x = await sinistra(p, M);
    check(x > 110 && x < 170, `dal bordo la finestra segue il dito (${x} px)`);
    await p.su();
    await pausa(p, 800);
    check(await chiuso(p, 'part-summary-modal'), 'e si chiude');
  });

  await section('3. Pannelli e menu', async (apri) => {
    const p = await apri(TEL);
    await p.evaluate(() => { PVApp.vaiOrdini('ordini'); });
    await pausa(p, 700);
    const largaPrima = await p.evaluate(() => document.querySelector('.ord-riga').getBoundingClientRect().height);
    await p.evaluate(() => document.querySelector('.ord-riga').click());
    await pausa(p, 700);
    const L = '#ord-banco > .lato';
    check(await p.evaluate(() => document.querySelector('.ord-riga').getBoundingClientRect().height) === largaPrima, 'aprendo il dettaglio le righe dietro non si stringono');
    const su = await alto(p, L);
    await p.dito([180, su + 24], [180, su + 260], { ms: 90, passi: 6 });
    await pausa(p, 700);
    check(await p.evaluate((s) => document.querySelector(s).classList.contains('hidden'), L), 'il dettaglio dell\'ordine si tira giù');
    check(await p.evaluate(() => document.getElementById('ord-banco-velo').classList.contains('hidden') && !document.querySelector('.pv-uscente')), 'il velo se ne va con lui, senza copie rimaste');
    await p.evaluate(() => document.getElementById('pv-act-more').click());
    await pausa(p, 600);
    const m = await alto(p, '#pv-menu > .pv-sheet');
    await p.dito([200, m + 20], [200, m + 240], { ms: 90, passi: 6 });
    await pausa(p, 700);
    check(await p.evaluate(() => !document.getElementById('pv-menu').classList.contains('pv-open')), 'anche il menu');
  });

  await section('4. La vetrina sul telefono', async (apri) => {
    const p = await apri(TEL);
    await p.evaluate(() => document.getElementById('btn-showroom-enter').click());
    await p.waitForSelector('.vt-pezzo');
    await p.evaluate(() => document.querySelector('.vt-corpo').scrollIntoView());
    await pausa(p, 500);
    const scorso = await p.evaluate(() => document.getElementById('pv-showroom').scrollTop);
    await p.evaluate(() => document.querySelector('.vt-tocca').click());
    await pausa(p, 900);
    await p.dito([200, 260], [200, 420], { lascia: false });
    check(await p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.vt-scheda')).transform).f) > 60, 'la scheda del pezzo segue il dito');
    await p.su();
    await pausa(p, 700);
    check(await p.evaluate(() => document.querySelector('.vt-scheda').classList.contains('hidden') || new DOMMatrix(getComputedStyle(document.querySelector('.vt-scheda')).transform).isIdentity), 'e poi si chiude o torna a posto');
    await p.evaluate(() => { const s = document.querySelector('.vt-scheda'); if (s.classList.contains('hidden')) document.querySelector('.vt-tocca').click(); });
    await pausa(p, 800);
    await p.dito([200, 260], [200, 560], { ms: 90, passi: 6 });
    await pausa(p, 700);
    check(await p.evaluate(() => document.querySelector('.vt-scheda').classList.contains('hidden')) && await p.evaluate(() => document.body.classList.contains('client-mode')), 'uno scatto la chiude e si resta nella vetrina');
    check(Math.abs(await p.evaluate(() => document.getElementById('pv-showroom').scrollTop) - scorso) < 3, 'la griglia è dove era');
    await p.evaluate(() => document.querySelector('.vt-tocca').click());
    await pausa(p, 700);
    await p.evaluate(() => document.querySelector('.vt-compra [data-fai="metti"]').click());
    await pausa(p, 1300);
    check(await p.evaluate(() => { const c = document.querySelector('.vt-cesta'); return !c.classList.contains('hidden') && c.querySelector('b').textContent === '1' && !document.querySelector('.vt-lancio'); }), 'aggiunto un pezzo, la richiesta compare in basso');
    await p.tap('.vt-cesta');
    await pausa(p, 600);
    const f = await alto(p, '.vt-foglio');
    check(f > 60, 'la richiesta sale dal basso');
    await p.dito([200, f + 24], [200, f + 260], { ms: 90, passi: 6 });
    await pausa(p, 700);
    check(await p.evaluate(() => document.querySelector('.vt-foglio').classList.contains('hidden') && document.querySelector('.vt-velo').classList.contains('hidden')), 'e si chiude tirandola giù');
  });

  await section('5. Elenchi e pannelli sul computer', async (apri) => {
    const p = await apri({});
    await p.view('catalog');
    await pausa(p, 600);
    await p.evaluate(() => document.querySelector('#catalog-grid .part-card .card-title').click());
    await pausa(p, 700);
    await p.evaluate(() => PVApp.closeQuickPanel());
    check(await p.evaluate(() => document.getElementById('catalog-detail-panel').classList.contains('hidden') && !!document.querySelector('.pv-uscente[inert]')), 'il pannello è già chiuso mentre una copia esce, e la copia non si tocca');
    await pausa(p, 500);
    check(await p.evaluate(() => !document.querySelector('.pv-uscente')), 'poi la copia sparisce');
    await p.click('#search-input');
    await p.fill('#search-input', 'tappo');
    await pausa(p, 900);
    const n = await p.evaluate(() => [document.querySelectorAll('#catalog-grid .part-card').length, document.querySelectorAll('.pv-fantasmi').length]);
    check(n[1] === 0 && n[0] < 4, `chi non c'entra con la ricerca se ne va davvero (${n[0]})`);
  });

  await section('6. Animazioni spente', async (apri) => {
    const p = await apri(Object.assign({ initScript: () => localStorage.setItem('pv_animazioni', 'spente') }, TEL));
    await p.evaluate(() => { PVApp.vaiOrdini('ordini'); document.querySelector('.ord-riga').click(); });
    await pausa(p, 60);
    check(await p.evaluate(() => document.getAnimations().filter((a) => a.effect.getComputedTiming().endTime > 5 && a.playState === 'running').length) === 0, 'niente si muove');
    const su = await alto(p, '#ord-banco > .lato');
    await p.dito([180, su + 24], [180, su + 260], { ms: 90, passi: 6 });
    await pausa(p, 100);
    check(await p.evaluate(() => document.querySelector('#ord-banco > .lato').classList.contains('hidden')), 'i gesti funzionano lo stesso');
    await p.evaluate(() => document.getElementById('btn-showroom-enter').click());
    await p.waitForSelector('.vt-pezzo');
    await p.evaluate(() => document.querySelector('.vt-tocca').click());
    await pausa(p, 80);
    await p.evaluate(() => document.querySelector('.vt-chiudi').click());
    await pausa(p, 30);
    check(await p.evaluate(() => document.querySelector('.vt-scheda').classList.contains('hidden') && !document.querySelector('.vt-ripiano img[style*="hidden"]')), 'e la vetrina apre e chiude all\'istante');
  });

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('  ✓')).length}/${log.filter((l) => /^ {2}[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.log(log.join('\n')); console.error(err); process.exit(1); });
