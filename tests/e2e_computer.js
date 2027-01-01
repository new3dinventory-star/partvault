#!/usr/bin/env node
/*
 * PartVault Studio v11.5.0 — il computer: niente si sposta cambiando sezione, niente si copre o esce dal suo posto,
 * le frecce in ogni elenco, il filo d'oro che scorre, lo sfondo sotto il mouse, i formati uguali ovunque.
 *
 * Esecuzione:  node tests/e2e_computer.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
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
const SEZIONI = ['dashboard', 'catalog', 'queue', 'magazzino', 'filaments', 'assets', 'settings'];

// Un'officina piena: più pezzi, stampe in corso, una bobina quasi finita
const t0 = Date.now();
const piena = (stampe) => (d) => {
  const j0 = d.queue[0];
  d.parts.forEach((p, i) => Object.assign(p, { weight: i ? 40 + i : 100, printTimeMinutes: 200 + i * 130, price: 300 + i, stock: 2 + i, filamentId: i === 0 ? 'rosso' : 'verde' }));
  d.queue.length = 0;
  for (let i = 0; i < 9; i++) {
    const p = d.parts[i % 4];
    d.queue.push(Object.assign({}, j0, { id: 'j' + i, partId: p.id, partName: p.name, client: 'Cliente ' + i, orderId: 'o' + i, orderRef: 'ORD-AAA' + i, qty: 1 + (i % 3), unitMinutes: p.printTimeMinutes, filamentId: p.filamentId,
      status: i < stampe ? 'In stampa' : i === 8 ? 'Pronto' : 'In coda', startedAt: i < stampe ? new Date(t0 - 18e5).toISOString() : '', priority: i === 4 ? 'urgente' : 'normale', dueDate: '', createdAt: new Date(t0 - (20 - i) * 36e5).toISOString() }));
  }
};

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ executablePath: process.env.PV_CHROME || process.env.CHROME_BIN || undefined, headless: !process.env.PV_HEADED, args: ['--no-sandbox'] });

  await section('1. Niente si sposta, si copre o esce dal suo posto', async (apri) => {
    for (const [w, h] of [[1200, 720], [1440, 900], [1920, 1080]]) {
      const p = await apri({ viewport: { width: w, height: h }, edit: piena(4) });
      const cerca = new Set();
      const schede = new Set();
      const larghe = [];
      for (const v of SEZIONI) {
        await p.view(v);
        await pausa(p, 450);
        const m = await p.evaluate(() => {
          const x = (s) => { const e = [...document.querySelectorAll(s)].find((y) => y.offsetParent); return e ? e.getBoundingClientRect() : null; };
          const a = x('#search-input'); const b = x('.view-section:not(.hidden) .barra-sez > .segmented') || x('#mag-schede');
          return { cerca: a ? Math.round(a.left) : null, schede: b ? Math.round(b.top) : null, oltre: document.documentElement.scrollWidth - innerWidth };
        });
        cerca.add(m.cerca);
        if (m.schede !== null) schede.add(m.schede);
        if (m.oltre > 0) larghe.push(v);
      }
      check(cerca.size === 1, `${w} px: la ricerca sta ferma in tutte le sezioni (${[...cerca].join(', ')})`);
      check(schede.size === 1, `le schede stanno alla stessa altezza (${[...schede].join(', ')})`);
      check(!larghe.length, `nessuna sezione esce dallo schermo${larghe.length ? ': ' + larghe.join(', ') : ''}`);
      await p.view('dashboard');
      await pausa(p, 600);
      const d = await p.evaluate(() => {
        const r = (e) => e.getBoundingClientRect();
        const tocca = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const testo = (e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
        const coperti = [...document.querySelectorAll('.pv-piatto')].filter((x) => tocca(testo(x.querySelector('.pv-piatto-tempo b')), r(x.querySelector('.pv-piatto-azioni')))).length;
        const fuori = [...document.querySelectorAll('.pv-tl-seg')].filter((s) => r(s).right > r(s.parentElement).right + 1 || r(s).left < r(s.parentElement).left - 1).length;
        const col = [...document.querySelectorAll('.pv-dash-grid > .pv-dash-col')].map((c) => [...c.children].filter((x) => x.offsetParent).map(r));
        const buchi = col.flatMap((c) => c.slice(1).map((x, i) => Math.round(x.top - c[i].bottom))).filter((g) => g > 24);
        const barra = r(document.querySelector('.sidebar')); const lucchetto = r(document.getElementById('btn-lock-now'));
        return { piatti: document.querySelectorAll('.pv-piatto').length, coperti, blocchi: document.querySelectorAll('.pv-tl-seg').length, fuori, buchi, basso: lucchetto.bottom <= barra.bottom && lucchetto.bottom <= innerHeight };
      });
      check(d.piatti === 4 && !d.coperti, `quattro stampe insieme: il tempo non finisce sotto i pulsanti (${d.coperti} coperti)`);
      check(d.blocchi > 4 && !d.fuori, `coda per stampante: ${d.blocchi} blocchi, tutti dentro la riga`);
      check(!d.buchi.length, `nessun vuoto in mezzo alla Dashboard${d.buchi.length ? ': ' + d.buchi.join(', ') : ''}`);
      check(d.basso, 'il menu a sinistra ci sta tutto');
    }
  });

  await section('2. Frecce in ogni elenco, e il filo d\'oro le segue', async (apri) => {
    const p = await apri({ edit: piena(1) });
    const prova = async (vista, apre, scelta, tasti) => {
      await p.view(vista);
      if (vista === 'magazzino') await p.click('#mag-schede [data-scheda="pezzi"]');
      await pausa(p, 500);
      await p.click(`${apre} >> visible=true >> nth=0`, { position: { x: 70, y: 12 } });
      await pausa(p, 500);
      const chi = () => p.evaluate((s) => { const l = [...document.querySelectorAll(s)].filter((x) => x.offsetParent); return l.length === 1 ? Object.values(l[0].dataset).join('|') : `sono ${l.length}`; }, scelta);
      const visti = [await chi()];
      for (const k of tasti) { await p.keyboard.press(k); await pausa(p, 380); visti.push(await chi()); }
      return visti;
    };
    for (const [v, a, s, k] of [
      ['queue', '.ord-riga', '.ord-riga.is-aperta', ['ArrowDown', 'ArrowDown', 'ArrowUp']],
      ['magazzino', '.riga-pezzo', '.riga-pezzo.is-aperta', ['ArrowDown', 'ArrowDown', 'ArrowUp']],
      ['filaments', '.fs-card', '.fs-card.is-selected', ['ArrowRight', 'ArrowRight', 'ArrowLeft']],
      ['catalog', '.part-card .card-title', '.part-card.is-detail-active', ['ArrowRight', 'ArrowRight', 'ArrowLeft']]
    ]) {
      const l = await prova(v, a, s, k);
      check(new Set(l.slice(0, 3)).size === 3 && l[3] === l[1] && !/sono/.test(l.join()), `${v}: avanti due e indietro uno, un dettaglio alla volta (${l.join(' → ')})`);
    }
    // anche nella tabella dei progetti: prima la riga scelta non era nemmeno segnata
    await p.view('catalog');
    await p.evaluate(() => [...document.querySelectorAll('#view-catalog .seg-btn')].find((x) => x.textContent === 'Tabella').click());
    await pausa(p, 400);
    const tab = await prova('catalog', '#catalog-table-body tr', '#catalog-table-body tr.is-aperta', ['ArrowDown', 'ArrowDown', 'ArrowUp']);
    check(new Set(tab.slice(0, 3)).size === 3 && tab[3] === tab[1] && !/sono/.test(tab.join()), `tabella dei progetti: la riga scelta è segnata e le frecce la spostano (${tab.join(' → ')})`);

    // scrivendo in un campo le frecce restano del campo
    await p.view('magazzino');
    await p.click('#mag-schede [data-scheda="pezzi"]');
    await pausa(p, 400);
    const prima = await p.evaluate(() => { const r = document.querySelector('.riga-pezzo.is-aperta') || document.querySelector('.riga-pezzo'); if (!r.classList.contains('is-aperta')) r.click(); return document.querySelector('.riga-pezzo.is-aperta').dataset.partId; });
    await p.focus('#mag-banco .lato input');
    await p.keyboard.press('ArrowDown');
    await pausa(p, 300);
    check(await p.evaluate(() => document.querySelector('.riga-pezzo.is-aperta').dataset.partId) === prima, 'scrivendo in un campo non si cambia riga');

    await p.view('queue');
    await pausa(p, 400);
    await p.evaluate(() => { const r = document.querySelectorAll('.ord-riga'); if (!r[0].classList.contains('is-aperta')) r[0].click(); });
    await pausa(p, 600);
    const mosse = await p.evaluate(() => new Promise((ok) => {
      document.querySelectorAll('.ord-riga')[2].click();
      setTimeout(() => ok(document.getAnimations().filter((a) => a.effect.pseudoElement === '::before' && a.effect.target.matches('.ord-riga')).length), 40);
    }));
    check(mosse === 1, 'il filo d\'oro scorre dalla riga vecchia alla nuova');
    await pausa(p, 700);
    check(await p.evaluate(() => !document.querySelector('.ord-riga[style*="z-index"]')), 'e non lascia niente dietro');

    // menu con la tastiera
    await p.evaluate(() => document.querySelector('.ord-riga .tasto-altro').click());
    await pausa(p, 300);
    const voce = () => p.evaluate(() => document.activeElement.firstChild.textContent);
    const v1 = await voce();
    await p.keyboard.press('ArrowDown');
    const v2 = await voce();
    await p.keyboard.press('ArrowUp');
    await p.keyboard.press('ArrowUp');
    const v3 = await voce();
    check(v1 !== v2 && v3 !== v1 && /Elimina/.test(v3), `nei menu le frecce scorrono le voci e fanno il giro (${v1}, ${v2}, ${v3})`);
    check(await p.evaluate(() => getComputedStyle(document.activeElement).color !== getComputedStyle(document.querySelector('.pv-fil-menu-item')).color), 'quello che elimina è in rosso');
    await p.keyboard.press('Escape');
    await pausa(p, 300);
    check(await p.evaluate(() => !document.querySelector('.pv-fil-menu')), 'chiudendo il menu non resta niente');
    check(await p.evaluate(() => document.activeElement.matches('.ord-riga .tasto-altro') && !!document.querySelector('.ord-riga.is-aperta')), 'Esc chiude solo il menu, e la tastiera torna sul suo pulsante');
    await p.focus('#btn-topbar-more');
    await p.keyboard.press('Enter');
    await pausa(p, 150);
    const aperto = await p.isVisible('#topbar-more-menu');
    await p.keyboard.press('Escape');
    await pausa(p, 300);
    check(aperto && !await p.isVisible('#topbar-more-menu') && await p.evaluate(() => document.activeElement.id === 'btn-topbar-more'), 'anche per il menu in alto');

    // una riga non è un pulsante con dentro altri pulsanti: il pulsante è il nome
    await p.evaluate(() => Object.assign(PVApp.state.printQueue.find((j) => j.id === 'j8'), { status: 'Completato', completedAt: new Date().toISOString() }));
    for (const s of ['ordini', 'storico']) {
      await p.evaluate((x) => PVApp.vaiOrdini(x), s);
      await pausa(p, 400);
      const r = await p.evaluate(() => { const l = [...document.querySelectorAll('.ord-riga')]; return { n: l.length, ruoli: l.filter((x) => x.getAttribute('role') || x.tabIndex >= 0).length, nomi: l.filter((x) => /^Ordine /.test(x.querySelector('button.ord-apri').getAttribute('aria-label'))).length }; });
      check(r.n > 0 && !r.ruoli && r.nomi === r.n, `${s}: il pulsante che apre è il nome (${JSON.stringify(r)})`);
      await p.evaluate(() => { const x = document.querySelector('.ord-riga.is-aperta .ord-apri'); if (x) x.click(); });
      await pausa(p, 300);
      await p.focus('.ord-riga .ord-apri');
      await p.keyboard.press('Enter');
      await pausa(p, 400);
      check(await p.evaluate(() => document.querySelector('.ord-riga').matches('.is-aperta') && document.activeElement.getAttribute('aria-expanded') === 'true'), 'Invio apre il dettaglio e lo dice');
      await p.keyboard.press('Enter');
      await pausa(p, 300);
      check(await p.evaluate(() => !document.querySelector('.ord-riga.is-aperta') && document.activeElement.getAttribute('aria-expanded') === 'false'), 'e di nuovo lo chiude');
    }
  });

  await section('3. Lo sfondo segue il mouse, un ordine consegnato va nello Storico', async (apri) => {
    const p = await apri({ edit: piena(1) });
    await p.view('queue');
    await pausa(p, 600);
    const c = await p.evaluate(() => [...document.querySelectorAll('.ord-riga')].slice(0, 3).map((r) => { const q = r.getBoundingClientRect(); return [q.left + 300, q.top + q.height / 2]; }));
    await p.mouse.move(c[0][0], c[0][1]);
    await pausa(p, 250);
    await p.mouse.move(c[1][0], c[1][1]);
    await pausa(p, 350);
    const s = await p.evaluate(() => {
      const l = [...document.querySelectorAll('.pv-scia:not(.spenta)')];
      const a = l[0] && l[0].getBoundingClientRect(); const b = document.querySelectorAll('.ord-riga')[1].getBoundingClientRect();
      return { quante: l.length, sopra: !!a && Math.abs(a.top - b.top) < 1.5 && Math.abs(a.height - b.height) < 1.5 && Math.abs(a.width - b.width) < 1.5 };
    });
    check(s.quante === 1 && s.sopra, 'una lastra sola, esattamente sulla riga sotto il mouse');
    await p.click('.ord-riga:nth-of-type(2) .ord-chi');
    await pausa(p, 400);
    check(await p.evaluate(() => !!document.querySelector('.ord-riga.is-aperta')), 'e non si prende i clic');
    // col mouse fermo: la riga si stringe per far posto al dettaglio, e la lastra con lei (fino alla 11.6.0 lo copriva)
    const dopo = await p.evaluate(() => {
      const q = (s) => document.querySelector(s).getBoundingClientRect();
      const a = q('.ord-elenco > .pv-scia'); const r = q('.ord-riga:hover'); const l = q('#ord-banco .lato');
      return { uguale: Math.abs(a.width - r.width) < 1.5 && Math.abs(a.left - r.left) < 1.5 && Math.abs(a.top - r.top) < 1.5, oltre: Math.round(a.right - l.left) };
    });
    check(dopo.uguale && dopo.oltre <= 0, `aperto il dettaglio la lastra non ci finisce sopra (${JSON.stringify(dopo)})`);
    await p.mouse.move(5, 5);
    await pausa(p, 250);
    check(await p.evaluate(() => !document.querySelector('.pv-scia:not(.spenta)')), 'fuori dall\'elenco si spegne');
    await p.evaluate(() => { const x = document.querySelector('.lato-chiudi'); if (x && x.offsetParent) x.click(); });
    await pausa(p, 500);
    await p.evaluate(() => {
      window.__voli = 0;
      new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => { if (n.classList && n.classList.contains('pv-verso-storico')) window.__voli++; }))).observe(document.body, { childList: true });
      document.querySelector('.ord-azioni .btn-ok').click();
    });
    await H.waitFor(() => p.evaluate(() => window.__voli === 1), { what: 'ordine verso lo storico', timeout: 6000 });
    await pausa(p, 1100);
    check(await p.evaluate(() => !document.querySelector('.pv-verso-storico')), 'la foto vola sullo Storico e sparisce');
    // con le animazioni spente niente di tutto questo
    await p.evaluate(() => { document.documentElement.dataset.anim = 'spente'; });
    await pausa(p, 100);
    await p.mouse.move(c[0][0], c[0][1]);
    await pausa(p, 200);
    check(await p.evaluate(() => !document.documentElement.classList.contains('con-scia') && !document.querySelector('.pv-scia:not(.spenta)')), 'con le animazioni spente resta lo sfondo normale');
  });

  await section('4. Stesso formato ovunque, e il pulsante d\'oro dove serve', async (apri) => {
    const p = await apri({ edit: piena(1) });
    await p.view('queue');
    await p.click('[data-scheda="stampa"]');
    await pausa(p, 500);
    const righe = await p.evaluate(() => [...document.querySelectorAll('.lavoro')].map((r) => ({ manca: !!r.querySelector('.filo-di.is-err'), oro: getComputedStyle(r.querySelector('.queue-actions .btn-primary')).backgroundImage !== 'none' })));
    check(righe.length > 1 && righe[0].manca, 'il primo lavoro non ha filamento');
    check(righe.filter((r) => r.oro).length === 1 && !righe.find((r) => r.oro).manca, 'l\'oro sta sul primo che si può avviare davvero');
    const inizi = await p.evaluate(() => [...new Set([...document.querySelectorAll('.lavoro-chi')].map((x) => Math.round(x.getBoundingClientRect().left)))]);
    check(inizi.length === 1, `la colonna dei clienti è allineata (${inizi.join(', ')})`);
    const testo = await p.evaluate(() => document.getElementById('view-queue').innerText);
    check(/\d h \d+ min/.test(testo) && !/\d+h\b|\d+h \d+m\b/.test(testo) && !/\d\.\d+ kg/.test(testo), 'ore e chili scritti in un modo solo');
    await p.view('magazzino');
    await p.click('#mag-schede [data-scheda="pezzi"]');
    await pausa(p, 400);
    check(/\d\.\d{3},\d{2}/.test(await p.textContent('#mag-numeri')), `migliaia con il punto (${(await p.textContent('#mag-numeri')).slice(-22)})`);
  });

  await section('5. Impostazioni e scheda del progetto', async (apri) => {
    const p = await apri({ edit: piena(1) });
    await p.view('settings');
    await pausa(p, 500);
    const m = await p.evaluate(() => { const a = document.getElementById('settings-tabs').getBoundingClientRect(); const b = document.querySelector('.settings-grid').getBoundingClientRect(); return { fianco: a.right < b.left, pari: Math.abs(a.top - b.top) < 2 }; });
    check(m.fianco && m.pari, 'l\'indice sta di fianco ai moduli');
    for (const t of ['printers', 'drive', 'vetrina', 'accesso', 'officina', 'dispositivo']) await p.click(`[data-settings-tab="${t}"]`);
    check(await p.isVisible('#s-animazioni'), 'e le voci funzionano');
    await p.view('catalog');
    await p.evaluate(() => window.PVInterno.openEditor(window.PVApp.state.parts[0].id));
    await pausa(p, 700);
    const x = await p.evaluate(() => ['.drawer-title-group', '.ed-tabs-bar', '.editor-main-col > .studio-panel', '.drawer-footer > :first-child'].map((s) => Math.round([...document.querySelectorAll('#editor-modal ' + s)].find((e) => e.offsetParent).getBoundingClientRect().left)));
    check(Math.max(...x) - Math.min(...x) <= 2, `testata, schede, campi e piede partono dallo stesso punto (${x.join(', ')})`);
  });

  await section('6. Sul telefono non cambia niente', async (apri) => {
    const p = await apri({ viewport: { width: 390, height: 844 }, tocco: true, edit: piena(1) });
    await p.view('queue');
    await pausa(p, 500);
    check(await p.evaluate(() => !document.documentElement.classList.contains('con-scia') && !document.querySelector('.pv-scia')), 'niente sfondo che insegue il dito');
    await p.tap('.ord-riga .ord-chi');
    await pausa(p, 600);
    check(await p.evaluate(() => getComputedStyle(document.querySelector('#ord-banco .lato')).position === 'fixed'), 'il dettaglio sale ancora dal basso');
    await p.view('settings');
    await pausa(p, 400);
    check(await p.isVisible('#settings-tabs') && !await p.isVisible('.settings-grid'), 'le Impostazioni sono un elenco, e ogni voce apre la sua pagina');
  });

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('  ✓')).length}/${log.filter((l) => /^ {2}[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.log(log.join('\n')); console.error(err); process.exit(1); });
