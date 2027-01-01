#!/usr/bin/env node
/*
 * PartVault Studio v11.4.1 — l'app in mano, in officina: si inquadra un'etichetta dopo l'altra e si trovano i pulsanti
 * giusti, un progetto nasce da una foto, gli elenchi cominciano subito e niente copre i pulsanti, la Dashboard è corta.
 * La fotocamera è finta: un video con due etichette vere, che si alternano a un fondo grigio.
 *
 * Esecuzione:  node tests/e2e_telefono.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { openApp } = require('./archivio_prova.js');

const log = [];
let failures = 0;
let baseUrl;
const PHONE = { width: 390, height: 844 };
const PICCOLO = { width: 360, height: 640 };
function check(cond, msg) { log.push(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; }
async function section(browser, name, fn) {
  if (process.argv[2] && !name.toLowerCase().includes(process.argv[2].toLowerCase())) return;
  log.push(`\n${name}`);
  const aperte = [];
  const apri = async (opts) => { const x = await openApp(browser, baseUrl, opts); x.page.ctx = x.ctx; aperte.push(x); return x.page; };
  try { await fn(apri, aperte); } catch (err) { check(false, 'si è interrotta: ' + String((err && err.message) || err).split('\n').slice(0, 2).join(' ')); }
  const errs = aperte.flatMap((x) => x.page.errors);
  if (errs.length) check(false, 'errori JavaScript: ' + errs.slice(0, 3).join(' | '));
  for (const x of aperte) await x.ctx.close().catch(() => {});
}
const pausa = (p, ms) => p.waitForTimeout(ms);
const aperte = (p) => p.evaluate(() => [...document.querySelectorAll('.modal-backdrop:not(.hidden)')].map((x) => x.id).join());
const inquadra = async (p) => { await p.evaluate(() => document.getElementById('pv-nav-scan-center').click()); await p.waitForSelector('#pwa-scan:not(.hidden)'); await pausa(p, 500); };
const scrivi = async (p, codice) => { await p.fill('#pwa-scan-code', codice); await p.keyboard.press('Enter'); await p.waitForSelector('#rapida-modal:not(.hidden)', { timeout: 5000 }); await pausa(p, 450); };
const premi = (p, testo, dove = '#rapida-corpo') => p.evaluate(([t, d]) => [...document.querySelectorAll(`${d} button`)].find((b) => b.textContent.trim() === t).click(), [testo, dove]);
const corpo = (p) => p.evaluate(() => document.getElementById('rapida-corpo').textContent);

/** Un video y4m: ogni etichetta 3 secondi, poi 3 secondi di grigio, da capo. */
function video(testi) {
  const c = { TextEncoder, console };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'qrcode.js'), 'utf8') + '\n;this.QR = QRCodeGen;', c);
  const L = 480; const FPS = 10;
  const colore = Buffer.alloc((L / 2) * (L / 2) * 2, 128);
  const quadro = (testo) => {
    const y = Buffer.alloc(L * L, 176);
    if (testo) {
      const m = c.QR.encodeMatrix(testo);
      const n = m.length; const px = Math.floor(300 / (n + 8)); const da = Math.floor((L - px * (n + 8)) / 2);
      for (let r = 0; r < px * (n + 8); r++) for (let k = 0; k < px * (n + 8); k++) {
        const a = Math.floor(r / px) - 4; const b = Math.floor(k / px) - 4;
        y[(da + r) * L + da + k] = a >= 0 && b >= 0 && a < n && b < n && m[a][b] === 2 ? 20 : 235;
      }
    }
    return Buffer.concat([Buffer.from('FRAME\n'), y, colore]);
  };
  const file = path.join(os.tmpdir(), `pv_etichette_${process.pid}.y4m`);
  const parti = [Buffer.from(`YUV4MPEG2 W${L} H${L} F${FPS}:1 Ip A1:1 C420jpeg\n`)];
  for (const t of testi) for (const q of [quadro(t), quadro('')]) for (let i = 0; i < FPS * 3; i++) parti.push(q);
  fs.writeFileSync(file, Buffer.concat(parti));
  return file;
}

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const launch = { headless: !process.env.PV_HEADED, args: ['--no-sandbox'] };
  if (process.env.PV_CHROME) launch.executablePath = process.env.PV_CHROME;
  const browser = await chromium.launch(launch);

  const file = video(['PAN-MON-001', 'PAN-MON-002']);
  const conCamera = await chromium.launch(Object.assign({}, launch, { args: launch.args.concat('--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${file}`) }));
  await section(conCamera, '1. La fotocamera legge un\'etichetta dopo l\'altra', async (apri) => {
    const p = await apri({ viewport: PHONE });
    await inquadra(p);
    const nome = () => p.evaluate(() => { const m = document.getElementById('rapida-modal'); return m.classList.contains('hidden') ? '' : document.getElementById('rapida-testa').textContent; });
    await H.waitFor(async () => /PAN-MON-00[12]/.test(await nome()), { what: 'prima etichetta', timeout: 20000 });
    const prima = (await nome()).match(/PAN-MON-00[12]/)[0];
    check(await p.evaluate(() => { const v = document.getElementById('pwa-scan-video'); return !document.getElementById('pwa-scan').classList.contains('hidden') && !!v.srcObject && v.srcObject.active; }), `letta ${prima}: la scheda sale e la fotocamera resta accesa`);
    // si chiude quando l'etichetta è ancora davanti
    await p.click('#rapida-prossimo');
    await pausa(p, 900);
    check(!(await nome()).includes(prima), 'chiudendo, la stessa etichetta non si riapre da sola');
    await H.waitFor(async () => /PAN-MON-00[12]/.test(await nome()), { what: 'seconda etichetta', timeout: 20000 });
    const seconda = (await nome()).match(/PAN-MON-00[12]/)[0];
    check(seconda !== prima, `poi legge la prossima senza toccare niente (${seconda})`);
    // l'app si blocca mentre si inquadra
    const blocca = async (video) => {
      await p.evaluate((v) => { window.__traccia = document.getElementById(v).srcObject.getTracks()[0]; PVApp.state.settings.pwd = PVApp.state.settings.pwd || { p: 'x', h: 'y' }; PVAccesso.blocca(); }, video);
      await pausa(p, 400);
      const spenta = await p.evaluate((v) => !document.getElementById('lock-screen').classList.contains('hidden') && window.__traccia.readyState === 'ended' && !document.getElementById(v).srcObject, video);
      await p.evaluate(() => { PVApp.state.settings.pwd = null; document.getElementById('lock-screen').classList.add('hidden'); });
      await pausa(p, 300);
      return spenta;
    };
    check(await blocca('pwa-scan-video'), 'con lo schermo bloccato la fotocamera si spegne');
    await p.click('#rapida-prossimo');
    await H.waitFor(() => p.evaluate(() => { const v = document.getElementById('pwa-scan-video'); return !!v.srcObject && v.srcObject.active; }), { what: 'fotocamera riaccesa' });
    check(true, 'e "Inquadra il prossimo" la riaccende');
    await H.waitFor(async () => /PAN-MON-00[12]/.test(await nome()), { what: 'terza etichetta', timeout: 20000 });
    await p.click('#rapida-fatto');
    await pausa(p, 400);
    check(await p.evaluate(() => document.getElementById('pwa-scan').classList.contains('hidden') && !document.getElementById('pwa-scan-video').srcObject) && !await aperte(p), '"Fatto" chiude tutto e spegne la fotocamera');
    const spente = [];
    for (const [apre, v] of [['color', 'pv-cm-video'], ['spool', 'rb-video']]) {
      await p.evaluate((x) => { window.PVScanActions[x](); }, apre);
      await H.waitFor(() => p.evaluate((x) => { const e = document.getElementById(x); return !!e && !!e.srcObject && e.srcObject.active; }, v), { what: 'fotocamera ' + apre });
      spente.push(await blocca(v));
    }
    check(spente.join() === 'true,true', `e vale anche per il colore e per la bobina nuova (${spente.join()})`);
  });
  await conCamera.close();
  fs.unlinkSync(file);

  await section(browser, '2. Dopo la scansione ci sono i pulsanti, non il modulo', async (apri) => {
    const p = await apri({ viewport: PHONE });
    const stock = () => p.evaluate(() => Number(PVApp.state.parts.find((x) => x.id === 'PAN-MON-001').stock) || 0);
    await inquadra(p);
    check(await p.evaluate(() => {
      const m = document.getElementById('pwa-scan-msg').getBoundingClientRect();
      const c = document.querySelector('.pwa-scan-form').getBoundingClientRect();
      const t = document.querySelector('.pv-scan-hub-tabs').getBoundingClientRect();
      return m.height > 0 && m.bottom < t.top && m.bottom < c.top && getComputedStyle(document.querySelector('.pwa-scan-frame')).display === 'none';
    }), 'senza permesso per la fotocamera il messaggio si legge tutto, sopra il campo');
    const da = await stock();
    await scrivi(p, 'pan-mon-001');
    check(await aperte(p) === 'rapida-modal', `si apre la scheda rapida (${await aperte(p)})`);
    await p.evaluate(() => document.querySelectorAll('.rapida-passo')[1].click());
    await pausa(p, 400);
    await p.evaluate(() => document.querySelectorAll('.rapida-passo')[1].click());
    await pausa(p, 400);
    await p.evaluate(() => document.querySelectorAll('.rapida-passo')[0].click());
    await pausa(p, 400);
    check(await stock() === da + 1 && (await p.textContent('.rapida-quanti b')) === String(da + 1), `+1 +1 −1 si fanno lì (da ${da} a ${await stock()})`);
    check(await p.evaluate(() => [...document.querySelectorAll('#rapida-modal button')].filter((b) => b.offsetWidth).every((b) => { const r = b.getBoundingClientRect(); return r.height >= 42 && r.bottom <= innerHeight; })), 'i pulsanti sono grandi e tutti sullo schermo');
    // di fretta: un tocco dopo l'altro
    const avvisi = () => p.evaluate(() => [...document.querySelectorAll('.toast:not(.is-leaving)')].filter((x) => /Giacenza/.test(x.textContent)).map((x) => x.textContent));
    await p.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 15000 });
    const dita = await p.evaluate(() => { const r = document.querySelectorAll('.rapida-passo')[1].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    const primaDi = await stock();
    for (let i = 0; i < 12; i++) { await p.mouse.click(dita[0], dita[1]); await pausa(p, 70); }
    await pausa(p, 500);
    let av = await avvisi();
    check(await stock() === primaDi + 12 && av.length === 1 && /\(\+12\)/.test(av[0]), `dodici tocchi veloci: +12 e un avviso solo (${av.join(' | ')})`);
    await p.click('.toast-action-btn');
    await pausa(p, 500);
    check(await stock() === primaDi, '"Annulla" li toglie tutti, non solo l\'ultimo');
    await p.evaluate(() => { for (let i = 0; i < 6; i++) window.PVInterno.showToast('Avviso ' + i, 'info'); });
    await pausa(p, 400);
    av = await p.evaluate(() => document.querySelectorAll('.toast:not(.is-leaving)').length);
    check(av === 3, `e di avvisi diversi se ne vedono al massimo tre (${av})`);
    await premi(p, 'Nuovo ordine');
    await p.waitForSelector('#ordine-modal:not(.hidden)');
    await p.fill('#ord-client', 'Palestra Scansione');
    await p.click('#btn-ord-salva');
    await p.waitForSelector('#ordine-modal', { state: 'hidden' });
    await H.waitFor(async () => /Palestra Scansione/.test(await corpo(p)), { what: 'ordine nella scheda' });
    check(await aperte(p) === 'rapida-modal', 'un ordine nuovo si fa sopra, e poi la scheda lo mostra');
    const fai = () => p.evaluate(() => { const r = [...document.querySelectorAll('.rapida-ordine')].find((x) => /Palestra Scansione/.test(x.textContent)); return r && r.querySelector('.btn') ? r.querySelector('.btn').textContent : ''; });
    check(await fai() === 'Consegna', `il pezzo c'è: si consegna da lì (${await fai()})`);
    await p.evaluate(() => [...document.querySelectorAll('.rapida-ordine')].find((x) => /Palestra Scansione/.test(x.textContent)).querySelector('.btn').click());
    await H.waitFor(async () => !/Palestra Scansione/.test(await corpo(p)), { what: 'consegnato' });
    check(await p.evaluate(() => PVApp.state.printQueue.find((j) => j.client === 'Palestra Scansione').status) === 'Completato', 'e sparisce dalla scheda');

    // Indietro: una cosa per volta
    await p.goBack();
    await pausa(p, 500);
    check(!await aperte(p) && await p.evaluate(() => !document.getElementById('pwa-scan').classList.contains('hidden')), 'Indietro chiude la scheda e si torna a inquadrare');
    await p.goBack();
    await pausa(p, 500);
    check(await p.evaluate(() => document.getElementById('pwa-scan').classList.contains('hidden')), 'ancora Indietro chiude la fotocamera');

    // bobina
    const f = await p.evaluate(() => { const x = PVApp.state.filaments.find((y) => !y.deleted); return { id: x.id, code: x.code, tara: x.tareGrams }; });
    await inquadra(p);
    await scrivi(p, f.code);
    check(/ g/.test(await corpo(p)) && !(await aperte(p)).includes('filament-modal'), 'una bobina: quanto resta, non il modulo');
    await premi(p, 'Pesa');
    // appena aperta, l'app porta il cursore sul peso lordo: chi scrive prima (solo una prova ci riesce) finisce nel campo sbagliato
    await p.waitForFunction(() => document.activeElement.id === 'ws-gross-g');
    await p.fill('#ws-tare-g', '200');
    await p.fill('#ws-gross-g', '640');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#weigh-spool-modal', { state: 'hidden' });
    await H.waitFor(async () => /440 g/.test(await corpo(p)), { what: 'peso nella scheda' });
    check(await p.isVisible('#rapida-prossimo'), 'pesata: la scheda si aggiorna e si passa alla prossima');
    await p.click('#rapida-prossimo');
    await scrivi(p, 'ZZZ-NON-001');
    check(/non trovato/i.test(await p.textContent('#rapida-testa')), 'un codice sconosciuto lo dice');
    await premi(p, 'Cerca nei progetti');
    await pausa(p, 600);
    check(await p.inputValue('#search-input') === 'ZZZ-NON-001' && !await aperte(p), 'e si può cercare');

    // un'etichetta stampata prima del cambio di codice
    await p.evaluate(async () => {
      const vecchia = await PartDB.getPart('PAN-MON-002');
      const at = new Date().toISOString();
      await PartDB.savePart(Object.assign({}, vecchia, { id: 'PAN-MON-222', updatedAt: at }));
      await PartDB.savePart({ id: 'PAN-MON-002', deleted: true, movedTo: 'PAN-MON-222', updatedAt: at });
      await window.PVInterno.reloadData();
    });
    await inquadra(p);
    await scrivi(p, 'PAN-MON-002');
    check(/PAN-MON-222/.test(await p.textContent('#rapida-testa')) && /etichetta è vecchia/.test(await corpo(p)), 'un\'etichetta con il codice di prima trova il pezzo giusto e propone di ristamparla');
  });

  await section(browser, '3. Un progetto nuovo comincia dalla foto', async (apri) => {
    const p = await apri({ viewport: PICCOLO });
    await p.evaluate(() => PVApp.switchView('catalog'));
    await p.click('#pv-act-new');
    await p.waitForSelector('#editor-modal:not(.hidden)');
    await pausa(p, 700);
    check(await p.evaluate(() => {
      const v = (id) => document.getElementById(id).getBoundingClientRect();
      const piede = document.querySelector('#editor-modal .drawer-footer').getBoundingClientRect().top;
      return v('btn-editor-camera').height >= 100 && v('f-name').top > v('btn-editor-galleria').bottom && v('f-name').bottom < piede && document.activeElement.id !== 'f-name';
    }), 'la prima cosa è la foto, il nome si vede senza scorrere');
    check(await p.evaluate(() => !/Trascina|Ctrl\+V/.test([...document.querySelectorAll('#editor-modal *')].filter((x) => x.offsetWidth && !x.children.length).map((x) => x.textContent).join(' '))), 'niente istruzioni da computer');
    const foto = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; c.getContext('2d').fillRect(0, 0, 600, 400); return c.toDataURL('image/jpeg').split(',')[1]; });
    await p.setInputFiles('#photo-camera-input', { name: 'scatto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(foto, 'base64') });
    await p.waitForSelector('#editor-photo-list .photo-item');
    await p.fill('#f-name', 'Rullo dalla foto');
    check(await p.inputValue('#f-brand') === '' && !await p.isVisible('#f-id'), 'la marca non è già scritta: entra nel codice, quindi si sceglie');
    await p.click('#editor-modal button[type="submit"]');
    await pausa(p, 400);
    check(await p.isVisible('#editor-modal') && await p.evaluate(() => document.activeElement.id === 'f-brand'), 'senza, salvando si va lì');
    await p.fill('#f-brand', 'Technogym');
    await p.keyboard.press('Tab');
    check(/^TEC-/.test(await p.inputValue('#f-id')) && await p.isVisible('#f-id'), `e il codice viene da quella (${await p.inputValue('#f-id')})`);
    await p.click('#editor-modal button[type="submit"]');
    await H.waitFor(() => p.evaluate(() => PVApp.state.parts.some((x) => x.name === 'Rullo dalla foto')), { what: 'progetto salvato' });
    const r = await p.evaluate(() => { const x = PVApp.state.parts.find((y) => y.name === 'Rullo dalla foto'); return [x.photos.length, x.status, !!x.id]; });
    check(r[0] === 1 && r[1] === 'Da sistemare' && r[2], `salvato con foto e codice, In revisione (${r.join()})`);
    await p.evaluate(() => document.getElementById('btn-showroom-enter').click());
    await p.waitForSelector('#pv-showroom:not(.hidden) .vt-pezzo');
    check(await p.evaluate(() => !/Rullo dalla foto/.test(document.getElementById('pv-showroom').textContent)), 'i clienti non lo vedono finché non è completo');
    const q = await apri({ viewport: PHONE });
    await q.evaluate(() => PVApp.nuovoProgetto());
    await pausa(q, 500);
    await q.click('#btn-ed-intera');
    check(await q.isVisible('#editor-main-tabs') && await q.inputValue('#f-status') === 'Da sistemare' && await q.evaluate(() => document.querySelector('#status-selector .active').textContent) === 'In revisione', '"Aggiungi altro adesso" apre il modulo completo e il progetto resta In revisione');
    await q.keyboard.press('Escape');
    await pausa(q, 500);
    await q.evaluate(() => window.PVInterno.openEditor('PAN-MON-001'));
    await pausa(q, 500);
    check(await q.isVisible('#editor-main-tabs'), 'modificare un progetto resta com\'era');
    const c = await apri({ viewport: { width: 1280, height: 860 } });
    await c.evaluate(() => PVApp.nuovoProgetto());
    await pausa(c, 500);
    check(await c.isVisible('#editor-main-tabs') && await c.isVisible('#photo-dropzone') && await c.evaluate(() => document.activeElement.id === 'f-name') && await c.inputValue('#f-status') === 'Definitivo', 'e su computer non cambia niente');
  });

  await section(browser, '4. Gli elenchi cominciano subito, e niente copre i pulsanti', async (apri) => {
    const p = await apri({ viewport: PICCOLO });
    const conta = (sel) => p.evaluate((s) => {
      const giu = document.getElementById('main-nav-tabs').getBoundingClientRect().top;
      const l = [...document.querySelectorAll(s)].map((x) => x.getBoundingClientRect()).filter((r) => r.height);
      return { da: Math.round(l[0].top), interi: l.filter((r) => r.bottom <= giu + 2).length };
    }, sel);
    const viste = [['queue', '', '.ord-riga', 235], ['magazzino', 'pezzi', '.riga-pezzo', 250], ['magazzino', 'bobine', '.fs-card', 260], ['catalog', '', '.part-card', 205], ['assets', '', '.bundle-card', 290]];
    for (const [vista, scheda, sel, massimo] of viste) {
      await p.evaluate(([v, s]) => { PVApp.switchView(v); if (s) PVApp.vaiMagazzino(s); window.scrollTo(0, 0); }, [vista, scheda]);
      await pausa(p, 650);
      const r = await conta(sel);
      check(r.da <= massimo && r.interi >= 1, `${scheda || vista}: si comincia a ${r.da} px (${r.interi} interi su uno schermo piccolo)`);
    }
    // qualcosa di fermo sullo schermo sopra un pulsante di una riga?
    const coperti = [];
    for (const [vista, scheda] of [['catalog', ''], ['queue', ''], ['magazzino', 'pezzi'], ['magazzino', 'bobine'], ['assets', '']]) {
      await p.evaluate(([v, s]) => { PVApp.switchView(v); if (s) PVApp.vaiMagazzino(s); }, [vista, scheda]);
      for (const y of [0, 180, 420]) {
        await p.evaluate((v) => window.scrollTo(0, v), y);
        await pausa(p, 350);
        coperti.push(...await p.evaluate(() => {
          const giu = document.getElementById('main-nav-tabs').getBoundingClientRect().top - 14;
          const su = document.querySelector('.command-bar').getBoundingClientRect().bottom;
          return [...document.querySelectorAll('.view-section:not(.hidden) button, .view-section:not(.hidden) a')].filter((b) => {
            const r = b.getBoundingClientRect();
            const x = r.left + r.width / 2; const yy = r.top + r.height / 2;
            if (!r.width || r.top < su || r.bottom > giu || x < 0 || x > innerWidth || getComputedStyle(b).visibility === 'hidden') return false;
            const e = document.elementFromPoint(x, yy);
            let n = e; let fermo = false;
            while (n && n !== document.body) { if (getComputedStyle(n).position === 'fixed') { fermo = true; break; } n = n.parentElement; }
            return fermo && !e.contains(b) && !b.contains(e);
          }).map((b) => (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 30));
        }));
      }
    }
    check(!coperti.length, `nessun pulsante coperto, neanche scorrendo ${coperti.join(', ')}`);

    // un ordine in ritardo e uno senza data: l'ora in cui è pronto si legge intera
    await p.evaluate(() => { PVApp.switchView('queue'); window.scrollTo(0, 0); });
    await pausa(p, 500);
    const ore = await p.evaluate(() => [...document.querySelectorAll('.ord-quando.con-pronto')].map((x) => {
      const s = x.querySelector('small'); const a = s.getBoundingClientRect(); const b = x.getBoundingClientRect();
      return { t: s.textContent, intera: a.right <= b.right + 1 && a.bottom <= b.bottom + 1 && s.scrollWidth <= s.clientWidth + 1 };
    }));
    check(ore.length > 0 && ore.every((x) => x.intera && /\d/.test(x.t)), `quando sarà pronto si legge intero (${ore.map((x) => x.t).join(', ')})`);

    // un menu solo: le voci della sezione stanno in quello in alto
    await p.evaluate(() => { PVApp.switchView('catalog'); window.scrollTo(0, 0); });
    await pausa(p, 400);
    check(await p.evaluate(() => [...document.querySelectorAll('#cat-barra .barra-fine > *')].every((x) => !x.offsetWidth)), 'nella barra dei Progetti non c\'è un secondo menu');
    await p.click('#pv-act-more');
    await pausa(p, 500);
    const voci = await p.evaluate(() => [...document.querySelectorAll('#pv-menu-sezione button')].map((b) => b.textContent));
    check(['Listino PDF', 'Invia al cliente', 'Vista Cliente', 'Eliminati'].every((x) => voci.includes(x)), `sono nel menu in alto (${voci.join(', ')})`);
    check(await p.evaluate(() => [...document.querySelectorAll('#pv-menu .pv-sheet-item')].filter((b) => /Vista Cliente/.test(b.textContent) && b.offsetWidth).length) === 0, 'e una voce sola per la Vista Cliente');
    await premi(p, 'Eliminati', '#pv-menu-sezione');
    await p.waitForSelector('#eliminati-modal:not(.hidden)');
    check(true, 'e funzionano');
    await p.keyboard.press('Escape');
    await pausa(p, 400);

    // filtri delle bobine
    await p.evaluate(() => PVApp.vaiMagazzino('bobine'));
    await pausa(p, 500);
    await p.click('#pv-cmd-filter');
    await pausa(p, 500);
    check(await p.isVisible('#pv-fs-body #fil-type-filter'), 'il pulsante dei filtri apre quelli delle bobine');
    await p.click('#pv-fs-done');
    await pausa(p, 400);
    await p.evaluate(() => PVApp.switchView('assets'));
    await pausa(p, 500);
    check(await p.evaluate(() => document.querySelector('#pv-cmd-filter b').textContent) === '', 'in Archivio nessun filtro è segnato attivo');
    await p.click('#pv-cmd-filter');
    await pausa(p, 400);
    await p.selectOption('#asset-type-filter', 'no-media');
    await p.click('#pv-fs-done');
    await pausa(p, 400);
    check(await p.evaluate(() => document.querySelector('#pv-cmd-filter b').textContent) === '1' && await p.isVisible('#assets-empty'), 'e quelli dell\'Archivio filtrano');

    // una riga d'ordine: il dettaglio ha le altre azioni
    await p.evaluate(() => { PVApp.switchView('queue'); window.scrollTo(0, 0); });
    await pausa(p, 500);
    await p.click('.ord-riga .ord-chi');
    await pausa(p, 500);
    check(await p.evaluate(() => /Modifica/.test(document.querySelector('#ord-banco .lato').textContent) && !!document.querySelector('#ord-banco .lato .lato-azioni .tasto-altro').offsetWidth), 'toccando un ordine si trovano Modifica e le altre azioni');
  });

  await section(browser, '5. La Dashboard dice cosa fare adesso', async (apri) => {
    const p = await apri({ viewport: PICCOLO });
    const altezza = await p.evaluate(() => document.documentElement.scrollHeight);
    check(altezza <= 1700, `sta in poco (${altezza} px)`);
    check(await p.evaluate(() => { const d = document.querySelector('.pv-grafici'); return !!d && !d.open && !document.querySelector('#view-dashboard .pv-tl'); }), 'i grafici sono chiusi in fondo, e la linea del tempo non c\'è');
    check(await p.evaluate(() => [...document.querySelectorAll('.pv-adesso > .pv-dash-card .pv-righe, .pv-adesso > .pv-poi .pv-righe')].every((u) => u.children.length <= 3)), 'ogni elenco si ferma a tre');
    await p.evaluate(() => document.querySelector('.pv-grafici summary').click());
    await p.evaluate(() => PVApp.adjustStock('PAN-MON-001', 1));
    await p.evaluate(() => window.PVInterno.reloadData());
    await pausa(p, 500);
    check(await p.evaluate(() => document.querySelector('.pv-grafici').open), 'aperti, restano aperti quando i dati cambiano');
    await p.click('#pv-act-new');
    await pausa(p, 500);
    check(await p.isOpen('ordine-modal'), 'il "+" qui fa un ordine nuovo');
    const c = await apri({ viewport: { width: 1280, height: 860 } });
    check(await c.evaluate(() => !document.querySelector('.pv-grafici') && !!document.querySelector('.pv-numeri').offsetWidth && !!document.querySelector('#view-dashboard h3').offsetWidth), 'su computer resta quella di sempre');
    await c.setViewportSize(PHONE);
    await pausa(c, 500);
    check(await c.evaluate(() => !!document.querySelector('.pv-grafici')), 'stringendo la finestra cambia da sola');
  });

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.includes('✓')).length}/${log.filter((l) => /[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
