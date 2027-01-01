#!/usr/bin/env node
/*
 * PartVault Studio v11.6.0 — le Impostazioni: una pagina per argomento, tutto si salva da solo e lo dice, si trova
 * con la ricerca, Drive si collega in tre passi, sul telefono si entra e si torna con Indietro, un Collaboratore legge.
 *
 * Esecuzione:  node tests/e2e_impostazioni.js [parola del titolo]      (PV_CHROME=/percorso/chrome  PV_HEADED=1)
 */
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');
const { openApp } = require('./archivio_prova.js');
const { creaBridge, SECRET } = require('./bridge_vero.js');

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
const TEL = { viewport: { width: 390, height: 844 }, tocco: true };
const PAGINE = ['officina', 'costi', 'printers', 'vetrina', 'drive', 'accesso', 'copie', 'dispositivo', 'assistenza'];
const pausa = (p, ms) => p.waitForTimeout(ms);
const imp = (p, k) => p.evaluate((x) => PVApp.state.settings[x], k);
const salvato = (p, k) => p.evaluate(async (x) => ((await Platform.getStorage('settings', {})) || {})[x], k);
const pagina = (p) => p.evaluate(() => { const x = [...document.querySelectorAll('[data-settings-panel]')].filter((y) => y.offsetParent); return x.map((y) => y.dataset.settingsPanel).join(); });
const apriPagina = async (p, n) => { await p.click(`[data-settings-tab="${n}"]`); await pausa(p, 320); };
const riga = (p, id) => p.evaluate((x) => document.getElementById(x).closest('.imp-riga, details, .imp-carta').textContent, id);

(async () => {
  const server = await H.startServer();
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ executablePath: process.env.PV_CHROME || process.env.CHROME_BIN || undefined, headless: !process.env.PV_HEADED, args: ['--no-sandbox'] });

  await section('1. Una pagina per argomento', async (apri) => {
    const p = await apri();
    await p.view('settings');
    await pausa(p, 400);
    check(await pagina(p) === 'officina', 'su computer una pagina è sempre aperta');
    const viste = [];
    const salva = [];
    const gergo = [];
    for (const n of PAGINE) {
      await apriPagina(p, n);
      viste.push(await pagina(p));
      const r = await p.evaluate(() => {
        const x = [...document.querySelectorAll('[data-settings-panel]')].find((y) => y.offsetParent);
        x.querySelectorAll('details').forEach((d) => { d.open = true; });
        return { salva: [...x.querySelectorAll('button')].filter((b) => /^salva/i.test(b.textContent.trim())).map((b) => b.textContent), testo: x.innerText, rosso: [...x.querySelectorAll('.btn-danger')].length };
      });
      salva.push(...r.salva);
      const g = r.testo.match(/zero-setup|cache|auto-sync|bridge|\bmedia da\b|\bLAN\b|sheets|telemetria|token|deployment url/i);
      if (g) gergo.push(`${n}: ${g[0]}`);
      await p.evaluate(() => document.querySelectorAll('[data-settings-panel] details').forEach((d) => { d.open = false; }));
    }
    check(viste.join('|') === PAGINE.join('|'), 'ogni voce dell\'indice apre la sua, e solo quella');
    check(!salva.length, 'nessun pulsante "Salva": non c\'è niente da ricordarsi' + salva.join());
    check(!gergo.length, 'niente parole tecniche nei testi ' + gergo.join(', '));
    const vuoti = await p.evaluate(() => [...document.querySelectorAll('.imp-voce')].filter((b) => !b.querySelector('small').textContent.trim()).map((b) => b.dataset.settingsTab));
    check(!vuoti.length, 'sotto ogni voce c\'è com\'è messa ' + vuoti.join());
    check(/Non collegato/.test(await p.textContent('#imp-stato-drive')) && await p.evaluate(() => document.getElementById('imp-stato-drive').classList.contains('da-fare')), 'quello che manca è segnato');
    await apriPagina(p, 'assistenza');
    check(!await p.isVisible('#btn-wipe-all'), 'i pulsanti che cancellano non sono in vista');
    const doppi = await p.evaluate(() => { const t = [...document.querySelectorAll('#view-settings .imp-riga')].filter((r) => !r.querySelector('.imp-testo > label, .imp-testo > strong')); return t.length; });
    check(doppi === 0, 'ogni voce ha un nome');
    for (const [w, h] of [[1200, 720], [1920, 1080], [1024, 768]]) {
      await p.setViewportSize({ width: w, height: h });
      await pausa(p, 300);
      let fuori = 0;
      for (const n of PAGINE) { await p.evaluate((x) => window.PVInterno.switchSettingsTab(x), n); await pausa(p, 120); if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) fuori++; }
      const x = await p.evaluate(() => { const v = [...document.querySelectorAll('.imp-voce')].pop().getBoundingClientRect(); return v.bottom <= innerHeight + 1; });
      check(!fuori && x, `${w} px: niente esce di lato e l'indice sta tutto sullo schermo`);
    }
  });

  await section('2. Si salva da solo', async (apri) => {
    const p = await apri();
    await p.view('settings');
    await p.fill('#s-company', 'Officina Rossi');
    await p.press('#s-company', 'Tab');
    await H.waitFor(async () => /Salvato/.test(await riga(p, 's-company')), { what: 'Salvato' });
    check(await salvato(p, 'companyName') === 'Officina Rossi' && /Officina Rossi/.test(await p.textContent('#imp-stato-officina')), 'uscendo dal campo è salvato, lo dice lì accanto e si vede nell\'indice');
    check(!(await p.toasts()).length, 'senza avvisi in fondo allo schermo');
    await p.selectOption('#s-work-from', '20');
    check(/sono uguali/.test(await riga(p, 's-work-from')) && await imp(p, 'workFrom') !== 20, 'un orario impossibile lo dice sotto la voce e non si salva');
    await p.selectOption('#s-work-from', '9');
    await pausa(p, 150);
    check(!/sono uguali/.test(await riga(p, 's-work-from')) && await imp(p, 'workFrom') === 9, 'corretto, il messaggio sparisce');

    await apriPagina(p, 'costi');
    check(/3,58\s€/.test(await p.textContent('#imp-esempio')), 'i costi hanno un esempio con i conti fatti');
    await p.fill('#s-default-rate', '30');
    check(/4,38\s€/.test(await p.textContent('#imp-esempio')), 'che si aggiorna mentre scrivi');
    await p.click('[data-settings-tab="vetrina"]');
    await pausa(p, 300);
    check(await salvato(p, 'defaultFilamentRate') === 30 && /30 €\/kg/.test(await p.textContent('#imp-stato-costi')), 'cambiando pagina a metà non si perde niente');
    await apriPagina(p, 'costi');
    await p.fill('#s-energy-rate', '');
    await p.press('#s-energy-rate', 'Enter');
    await pausa(p, 150);
    check(await p.inputValue('#s-energy-rate') === '0.30', 'un costo lasciato vuoto riprende quello di partenza, e si vede');

    await apriPagina(p, 'vetrina');
    await p.fill('#s-vetrina-chi', 'Rispondiamo noi');
    await p.evaluate(() => PVApp.switchView('dashboard'));
    await pausa(p, 500);
    check(await salvato(p, 'vetrinaChi') === 'Rispondiamo noi', 'nemmeno andando in un\'altra sezione');
    await p.view('settings');
    await pausa(p, 300);
    await p.fill('#s-vetrina-indirizzo', 'non un sito');
    await p.press('#s-vetrina-indirizzo', 'Tab');
    check(/non è valido/.test(await riga(p, 's-vetrina-indirizzo')), 'un indirizzo sbagliato lo dice subito');
    await p.fill('#s-vetrina-indirizzo', 'officina.github.io/app/index.html');
    await p.press('#s-vetrina-indirizzo', 'Tab');
    await pausa(p, 200);
    check(await imp(p, 'vetrinaIndirizzo') === 'https://officina.github.io/app/', 'uno giusto lo ripulisce');

    // arriva un aggiornamento dal team mentre si scrive
    await apriPagina(p, 'officina');
    await p.fill('#s-company', 'Officina Ros');
    await p.evaluate(() => { PVApp.state.settings.companyName = 'Da un collega'; window.PVInterno.populateSettingsForm(); });
    check(await p.inputValue('#s-company') === 'Officina Ros', 'una sincronizzazione non cancella quello che stai scrivendo');

    await apriPagina(p, 'dispositivo');
    await p.selectOption('#s-theme', 'dark');
    await H.waitFor(() => p.evaluate(() => document.documentElement.dataset.theme === 'dark'), { what: 'tema' });
    await p.click('#s-sound-feedback');
    await pausa(p, 200);
    check(await salvato(p, 'theme') === 'dark' && await salvato(p, 'soundFeedback') === false, 'tema e interruttori valgono subito');
    const tuo = await p.evaluate(() => PVApp.state.settings.studioSettingsUpdatedAt || '');
    await p.click('#s-sound-feedback');
    await pausa(p, 200);
    check(tuo === await p.evaluate(() => PVApp.state.settings.studioSettingsUpdatedAt || ''), 'quello che è solo di questo dispositivo non parte verso il team');
  });

  await section('3. Cerca', async (apri) => {
    const p = await apri();
    await p.view('catalog');
    await p.click('#search-input');
    await p.keyboard.type('boccola');
    await pausa(p, 300);
    await p.view('settings');
    await pausa(p, 300);
    check(await p.inputValue('#search-input') === '' && /impostazione/.test(await p.getAttribute('#search-input', 'placeholder')), 'nelle Impostazioni la barra cerca le impostazioni');
    const trova = async (q) => { await p.click('#search-input'); await p.fill('#search-input', ''); await p.keyboard.type(q); await pausa(p, 260); return p.evaluate(() => [...document.querySelectorAll('.imp-trovata')].map((b) => b.querySelector('strong').textContent + '/' + b.querySelector('small').textContent)); };
    const prove = [['tema', 'Tema/'], ['scuro', 'Tema/'], ['password', 'Password del team/'], ['dimenticata', null], ['bolletta', 'Corrente/'], ['backup', 'Scarica tutto/'], ['gdpr', 'Richieste già chiuse/'], ['spazio', 'Spazio occupato/'], ['bip', 'Suono di conferma/'], ['notte', null], ['collega', null]];
    const male = [];
    for (const [q, t] of prove) { const r = await trova(q); if (q !== 'dimenticata' && (!r.length || (t && !r.some((x) => x.startsWith(t))))) male.push(`${q}: ${r.join(' ')}`); }
    check(!male.length, 'trova le voci anche con altre parole ' + male.join('; '));
    check((await trova('zzz')).length === 0 && /Niente con "zzz"/.test(await p.textContent('#imp-risultati')), 'se non c\'è lo dice');
    await trova('animazioni');
    await p.click('.imp-trovata');
    await pausa(p, 400);
    check(await pagina(p) === 'dispositivo' && await p.evaluate(() => document.activeElement.id === 's-animazioni' && !!document.querySelector('.imp-riga.trovata')), 'scegliendola si va proprio lì, e si vede quale');
    await trova('azzera marche');
    await p.click('.imp-trovata');
    await pausa(p, 400);
    check(await p.isVisible('#btn-reset-panatta-only'), 'anche dentro una parte piegata, che si apre');
    await p.view('catalog');
    await pausa(p, 400);
    check(await p.inputValue('#search-input') === 'boccola', 'tornando in Progetti c\'è ancora quello che cercavi');
    await p.view('dashboard');
    await p.evaluate(() => { const o = document.querySelector('.pv-tl-ore'); if (o) o.click(); else window.PVApp.impostazioni.vai('s-work-from'); });
    await pausa(p, 300);
    await p.evaluate(() => { if (PVApp.state.activeView !== 'settings') { PVApp.switchView('settings'); window.PVApp.impostazioni.vai('s-work-from'); } });
    await pausa(p, 600);
    check(await p.evaluate(() => document.activeElement.id === 's-work-from'), 'dalla coda si arriva dritti all\'orario di officina');
  });

  await section('4. Google Drive', async (apri) => {
    const finto = H.createFakeBridge();
    const p = await apri();
    await finto.attach(p.ctx);
    await p.view('settings');
    await apriPagina(p, 'drive');
    check(await p.isVisible('#s-invite-code-input') && await p.isVisible('#s-drive-folder-url') && !await p.isVisible('#btn-run-bridge-sync') && !await p.isVisible('#s-autosync-enabled'), 'da scollegato: codice invito o tre passi, e nient\'altro');
    await p.click('#btn-test-bridge');
    check(await p.evaluate(() => document.activeElement.id) === 's-drive-folder-url' && /Manca il link/.test((await p.toasts()).join()), 'se manca qualcosa dice cosa e ci porta');
    await p.fill('#s-drive-folder-url', 'ciao');
    check(/Non sembra/.test(await p.textContent('#folder-url-validation')), 'un link sbagliato si vede mentre lo scrivi');
    await p.fill('#s-drive-folder-url', H.FOLDER_URL);
    await p.fill('#s-bridge-url', H.BRIDGE_URL);
    await p.fill('#s-bridge-secret', 'chiave');
    check(!await imp(p, 'bridgeUrl'), 'i tre campi non si salvano a metà');
    await p.click('#btn-test-bridge');
    await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight && !!PVApp.state.settings.lastSyncAt && !document.getElementById('btn-test-bridge').disabled), { what: 'collegamento', timeout: 20000 });
    await pausa(p, 2200);
    check(finto.drive.log.includes('writeCatalog') && /^Collegato/.test(await p.textContent('#drv-stato')), 'collegato: prova e sincronizza subito');
    check(await p.isVisible('#btn-run-bridge-sync') && await p.isVisible('#s-autosync-enabled') && !await p.isVisible('#s-invite-code-input') && /oggi alle/.test(await p.textContent('#drive-progress')), 'da collegato: com\'è messo, quando ha sincronizzato e come lo fa');
    check(/9\.4\.0/.test(await p.textContent('#bridge-version-status')) && await p.isVisible('#btn-script-nuovo') && /Script da aggiornare/.test(await p.textContent('#imp-stato-drive')), 'uno script vecchio si vede, con il pulsante per copiare quello nuovo');
    await p.click('#drv-collegamento > summary').catch(() => {});
    await p.evaluate(() => { document.getElementById('drv-collegamento').open = true; });
    await p.fill('#s-bridge-url', 'https://script.google.com/macros/s/A-META');
    await p.click('#btn-run-bridge-sync');
    await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight), { what: 'sync' });
    check(await imp(p, 'bridgeUrl') === H.BRIDGE_URL, '"Sincronizza ora" non salva un indirizzo scritto a metà');
    await p.click('#s-autosync-enabled');
    await pausa(p, 200);
    check(await salvato(p, 'autoSyncEnabled') === false && !await p.isVisible('#s-poll-interval'), 'spento l\'automatico, sparisce ogni quanto lo fa');
  });

  await section('5. Telefono', async (apri) => {
    const p = await apri(TEL);
    await p.view('settings');
    await pausa(p, 500);
    check(await p.isVisible('#settings-tabs') && await pagina(p) === '' && await p.textContent('#pv-bar-title') === 'Impostazioni', 'si apre un elenco');
    const alt = await p.evaluate(() => Math.min(...[...document.querySelectorAll('.imp-voce')].map((b) => b.getBoundingClientRect().height)));
    check(alt >= 56, `righe comode per il dito (${Math.round(alt)} px)`);
    await p.tap('[data-settings-tab="copie"]');
    await pausa(p, 450);
    const t = await p.evaluate(() => { const x = document.getElementById('pv-bar-title'); return { testo: x.textContent, tagliato: x.scrollWidth > x.clientWidth + 1 }; });
    check(await pagina(p) === 'copie' && t.testo === 'Copie di sicurezza' && !t.tagliato && !await p.isVisible('#settings-tabs'), 'ogni voce apre la sua pagina, con il nome in alto tutto intero');
    await p.tap('#pv-act-back');
    await pausa(p, 450);
    check(await p.isVisible('#settings-tabs') && await p.textContent('#pv-bar-title') === 'Impostazioni', 'la freccia torna all\'elenco');
    await p.tap('[data-settings-tab="dispositivo"]');
    await pausa(p, 450);
    await p.fill('#s-operator', 'Marco');
    await p.goBack().catch(() => {});
    await pausa(p, 600);
    check(await p.isVisible('#settings-tabs') && await p.evaluate(() => PVApp.state.activeView) === 'settings', 'e anche il tasto Indietro');
    check(await salvato(p, 'operatorName') === 'Marco' && /Marco/.test(await p.textContent('#imp-stato-dispositivo')), 'tornando indietro, quello che stavi scrivendo è salvato');
    await p.goBack().catch(() => {});
    await pausa(p, 700);
    check(await p.evaluate(() => PVApp.state.activeView) === 'dashboard', 'ancora Indietro e si esce dalla sezione, non dall\'app');
    await p.evaluate(() => { PVApp.switchView('settings'); window.PVApp.impostazioni.vai('s-theme'); });
    await pausa(p, 700);
    check(await pagina(p) === 'dispositivo', 'chi ci arriva da un avviso trova la pagina già aperta');
    await p.view('dashboard');
    await p.view('settings');
    await pausa(p, 400);
    check(await pagina(p) === '', 'e la volta dopo si riparte dall\'elenco');
    await p.fill('#imp-cerca', 'tema');
    await pausa(p, 250);
    await p.tap('.imp-trovata');
    await pausa(p, 500);
    check(await pagina(p) === 'dispositivo' && await p.isVisible('#s-theme'), 'la ricerca c\'è anche qui');
    let male = [];
    for (const n of PAGINE) {
      await p.evaluate((x) => window.PVInterno.switchSettingsTab(x), n);
      await pausa(p, 150);
      const r = await p.evaluate(() => {
        const x = [...document.querySelectorAll('[data-settings-panel]')].find((y) => y.offsetParent);
        const b = document.getElementById('pv-bar-title');
        return { lato: document.documentElement.scrollWidth - innerWidth, nome: b.scrollWidth > b.clientWidth + 1, piccoli: [...x.querySelectorAll('button:not(.link-testo),select,input:not([type=file])')].filter((e) => e.offsetParent && !e.classList.contains('interruttore') && e.getBoundingClientRect().height < 43).map((e) => e.id || e.textContent) };
      });
      if (r.lato > 0 || r.nome || r.piccoli.length) male.push(`${n} ${JSON.stringify(r)}`);
    }
    check(!male.length, 'nessuna pagina esce di lato, taglia il nome o ha pulsanti troppo piccoli ' + male.join(' '));
  });

  await section('6. Collaboratore', async (apri) => {
    const p = await apri();
    await p.evaluate(async () => { PVApp.state.settings.ruolo = 'collaboratore'; await Platform.setStorage('settings', PVApp.state.settings); });
    await p.reload();
    await H.unlock(p);
    await p.view('settings');
    await pausa(p, 400);
    const liberi = await p.evaluate(() => [...document.querySelectorAll('[data-comune] :is(input,select,textarea,button):not([data-sempre])')].filter((x) => !x.disabled).map((x) => x.id));
    check(!liberi.length, 'le voci comuni si leggono soltanto, tutte ' + liberi.join());
    check(await p.isVisible('[data-settings-panel="officina"] [data-solo-titolare]'), 'e c\'è scritto perché');
    await apriPagina(p, 'vetrina');
    check(await p.isEnabled('#btn-vetrina-invia'), 'mandare la vetrina a un cliente resta possibile');
    await apriPagina(p, 'dispositivo');
    await p.fill('#s-operator', 'Anna');
    await p.press('#s-operator', 'Tab');
    await pausa(p, 200);
    check(await salvato(p, 'operatorName') === 'Anna', 'quelle del suo dispositivo le cambia');

    // Le stampanti: le vede, segna la manutenzione fatta e mette il codice sul suo computer. Il resto no
    await p.evaluate(async () => {
      const [a, b] = PVApp.state.printers;
      a.totalPrintMinutes = 600;
      Object.assign(b, { bambuEnabled: true, bambuIp: '192.168.1.9', bambuSerial: '01P00A' });
      await window.PVInterno.savePrintersToStorage(false);
    });
    await apriPagina(p, 'printers');
    const tasti = await p.evaluate(() => [...document.querySelectorAll('[data-settings-panel="printers"] .btn')].filter((x) => x.offsetParent).map((x) => x.textContent).sort().join());
    check(tasti === 'Collegamento,Fatta', `sulle stampanti restano due cose (${tasti})`);
    await p.click('.prn-card >> nth=0', { position: { x: 30, y: 60 } });
    await pausa(p, 200);
    check(!await p.isVisible('#printer-modal') && await p.isVisible('[data-settings-panel="printers"] [data-solo-titolare]'), 'la scheda non si apre, e c\'è scritto chi la configura');
    await p.click('.prn-card-foot button:has-text("Collegamento")');
    await pausa(p, 300);
    check(await p.isDisabled('#pm-bambu-ip') && !await p.isVisible('#prnm-tabs') && !await p.isVisible('#btn-pm-delete'), 'del collegamento si scrive solo il codice');
    await p.fill('#pm-bambu-code', '12345678');
    await p.click('#btn-pm-save');
    await pausa(p, 300);
    check(await p.evaluate(() => { const x = PVApp.state.printers[1]; return window.PVBambuBridge.getAccessCode(x.id) === '12345678' && x.bambuIp === '192.168.1.9'; }), 'e resta sul suo dispositivo');
    await p.click('.prn-reset-btn');
    await pausa(p, 300);
    check(await p.evaluate(() => PVApp.state.printers[0].lastMaintenanceMinutes === 600), 'la manutenzione fatta la segna');
  });

  await section('7. Due Titolari', async () => {
    const v = creaBridge();
    const aperti = [];
    const apri = async (nome) => {
      const x = await openApp(browser, baseUrl, { bridge: H.createFakeBridge() });
      aperti.push(x);
      await v.attacca(x.ctx, H.BRIDGE_URL);
      await x.page.evaluate(async (k) => { Object.assign(PVApp.state.settings, { bridgeSecret: k, autoSyncEnabled: false }); await Platform.setStorage('settings', PVApp.state.settings); }, v.chiama({ action: 'registerDevice', secret: SECRET, deviceName: nome }).secret);
      return x.page;
    };
    const sync = async (...l) => { for (const p of l) { await p.evaluate(() => PVApp.syncNow({ silent: true })); await H.waitFor(() => p.evaluate(() => !PVApp.state.syncInFlight), { what: 'fine sincronizzazione' }); await pausa(p, 300); } };
    const scrivi = async (p, pag, id, t) => { await p.view('settings'); await apriPagina(p, pag); await p.fill('#' + id, t); await p.press('#' + id, 'Tab'); await pausa(p, 250); };
    const voci = (p) => p.evaluate(() => { const s = PVApp.state.settings; return [s.companyName, s.defaultFilamentRate, s.whatsappNumber, s.defaultEnergyRate].join(' · '); });
    const pc = await apri('PC');
    const ipad = await apri('iPad');
    await sync(pc, ipad, pc, ipad);
    await scrivi(pc, 'officina', 's-company', 'Officina Uno');
    await sync(pc, ipad);
    check(await voci(ipad) === 'Officina Uno · 22 ·  · 0.3', 'partono uguali');
    await scrivi(pc, 'costi', 's-default-rate', '31');
    await sync(pc);
    await scrivi(ipad, 'vetrina', 's-whatsapp-number', '+39 333 1234567'); // senza aver ancora ricevuto il 31
    await sync(ipad, pc);
    const a = await voci(pc);
    const b = await voci(ipad);
    check(a === 'Officina Uno · 31 · +39 333 1234567 · 0.3' && a === b, `ognuno cambia la sua voce e restano tutte e due (${a} / ${b})`);
    await scrivi(pc, 'costi', 's-default-rate', '29');
    await scrivi(ipad, 'costi', 's-default-rate', '33');
    await sync(pc, ipad, pc);
    check(/· 33 ·/.test(await voci(pc)) && /· 33 ·/.test(await voci(ipad)), 'sulla stessa voce vince l\'ultimo');
    const scritture = () => v.log.filter((x) => x === 'writeCatalog').length;
    const prima = scritture();
    await sync(pc, ipad, pc, ipad);
    check(scritture() === prima, 'a riposo nessuno riscrive niente su Drive');
    // le regole, una per una
    const r = await pc.evaluate(() => {
      const g = (n) => `2026-12-${String(n).padStart(2, '0')}T10:00:00.000Z`;
      const m = DriveSync.mergeStudioSettings;
      const base = { companyName: 'X', defaultFilamentRate: 22, whatsappNumber: '' };
      const nuovo = { ...base, defaultFilamentRate: 31, updatedAt: g(10), date: { companyName: g(1), defaultFilamentRate: g(10) } };
      const vecchia = { ...base, whatsappNumber: '333', updatedAt: g(12), date: nuovo.date }; // l'ha scritta la 11.6.0: lo script le ha lasciato le date
      const dopo = m(nuovo, vecchia);
      const primaVolta = m({ ...base, updatedAt: '' }, { ...base, companyName: 'Y', updatedAt: g(3) });
      const sola = m({ ...base, updatedAt: '' }, null);
      const s = { ...PVApp.state.settings, studioDate: { companyName: '2030-01-01T00:00:00.000Z' }, studioSettingsUpdatedAt: '2030-01-01T00:00:00.000Z' };
      DriveSync.toccaComuni(s, ['companyName']);
      return [dopo.blocco.whatsappNumber === '333' && dopo.blocco.defaultFilamentRate === 22 && !dopo.daQui, primaVolta.blocco.companyName === 'Y' && !primaVolta.daQui && primaVolta.daLi.includes('companyName'), !sola.daQui, s.studioDate.companyName > '2030-01-01T00:00:00.000Z'];
    });
    check(r[0], 'un\'app rimasta alla 11.6.0 non conosce le date: per lei vale ancora l\'ultima modifica, tutta insieme');
    check(r[1] && r[2], 'un dispositivo nuovo prende quello che c\'è e non impone i suoi valori di partenza');
    check(r[3], 'un orologio avanti su un altro dispositivo non blocca la voce');
    // dal catalogo non entrano chiavi e password
    const segreti = () => pc.evaluate(() => { const x = PVApp.state.settings; return [x.bridgeUrl, x.bridgeSecret, JSON.stringify(x.pwd || null), x.companyName].join(' | '); });
    const primaDi = await segreti();
    const c = v.catalogo();
    c.studioSettings = { bridgeUrl: 'https://altrove', bridgeSecret: 'x', pwd: { h: 1 }, companyName: 'Officina Due', updatedAt: '2031-01-01T00:00:00.000Z' };
    v.chiama({ action: 'writeCatalog', secret: await imp(ipad, 'bridgeSecret'), catalog: c });
    await sync(pc);
    const fuori = await segreti();
    check(fuori === primaDi.replace('Officina Uno', 'Officina Due') && fuori !== primaDi, 'da Drive si prendono solo le voci comuni, mai indirizzo, chiave o password');
    const errori = aperti.flatMap((x) => x.page.errors);
    check(!errori.length, 'nessun errore ' + errori.join(' | '));
    for (const x of aperti) await x.ctx.close();
  });

  await section('8. Ricaricare mentre si scrive', async (apri) => {
    const p = await apri();
    let salvi = 0;
    for (let i = 0; i < 6; i++) {
      await p.view('settings');
      await apriPagina(p, 'officina');
      await p.fill('#s-company', `Officina ${i}`);
      if (i % 2) await p.keyboard.press('Tab');
      await p.reload();
      await H.unlock(p);
      if (await imp(p, 'companyName') === `Officina ${i}`) salvi++;
    }
    check(salvi === 6, `F5 con il campo ancora aperto: il testo c'è sempre (${salvi} su 6)`);
    check(await p.evaluate(() => localStorage.getItem('pv_voci_a_meta')) === null && await salvato(p, 'companyName') === 'Officina 5', 'e non resta niente in sospeso');
    // una voce a metà più vecchia di quella arrivata nel frattempo non la sovrascrive
    await p.evaluate(async () => {
      localStorage.setItem('pv_voci_a_meta', JSON.stringify({ 's-company': { v: 'Vecchia', at: Date.now() - 60000 }, 's-whatsapp-number': { v: 'abc', at: Date.now() }, 'btn-wipe': { v: 1, at: Date.now() } }));
      PVApp.state.settings.studioDate = { companyName: new Date().toISOString() };
      await Platform.setStorage('settings', PVApp.state.settings);
    });
    await p.reload();
    await H.unlock(p);
    check(await imp(p, 'companyName') === 'Officina 5' && await imp(p, 'whatsappNumber') === '', 'quello che è vecchio o non valido si lascia perdere');
  });

  await section('9. Un aggiornamento mentre si lavora', async () => {
    let n = 1;
    const sito = await H.startServer((u, t) => t.replace(/const VERSION = '[^']+'/, `const VERSION = 'prova-${n}'`));
    const ctx = await browser.newContext({ locale: 'it-IT', viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    const errori = [];
    p.on('pageerror', (e) => errori.push(e.message));
    const url = `http://127.0.0.1:${sito.address().port}/`;
    await p.goto(url);
    await H.unlock(p);
    await p.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
    await H.waitFor(() => p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r.active && r.active.state === 'activated')), { what: 'prima installazione' });
    await p.reload();
    await H.unlock(p);
    const nuova = () => p.evaluate(() => { window.__stessa = 1; return navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => 1); });
    n = 2;
    await p.click('[data-view="settings"]');
    await p.click('[data-settings-tab="costi"]');
    await p.click('[data-settings-tab="officina"]');
    await p.fill('#s-company', 'Sto scriv');
    await nuova();
    await H.waitFor(() => p.evaluate(() => !!document.getElementById('pwa-update')).catch(() => false), { what: 'avviso della versione nuova' });
    await pausa(p, 1500);
    check(await p.evaluate(() => window.__stessa === 1 && document.getElementById('s-company').value === 'Sto scriv' && performance.now() < 12000), 'nei primi secondi non si ricarica sotto le mani: lo chiede');
    await p.click('#pwa-update-go');
    await H.waitFor(() => p.evaluate(() => !window.__stessa && document.body.dataset.pvAppReady === '1' && !document.getElementById('view-settings').classList.contains('hidden')).catch(() => false), { what: 'ricarica', timeout: 20000 });
    await pausa(p, 500);
    check(await pagina(p) === 'officina' && await imp(p, 'companyName') === 'Sto scriv', 'aggiornando si torna nella pagina di prima, con quello che si era scritto');
    // chi sta solo scrivendo un indirizzo da collegare
    check(await p.evaluate(() => PVApp.impostazioni.daSalvare()) === false, 'niente da salvare');
    await apriPagina(p, 'drive');
    await p.evaluate(() => { const x = document.getElementById('s-bridge-url'); x.value = 'https://script.google.com/x'; });
    check(await p.evaluate(() => PVApp.impostazioni.daSalvare()), 'un collegamento scritto e non salvato conta come lavoro in corso');
    // senza aver toccato niente si aggiorna da sola, come prima
    n = 3;
    await p.evaluate(() => { document.getElementById('s-bridge-url').value = ''; document.getElementById('s-company').blur(); sessionStorage.clear(); });
    await p.reload();
    await p.waitForFunction(() => document.body.dataset.pvAppReady === '1');
    await p.evaluate(() => { window.__stessa = 1; }).catch(() => {});
    await H.waitFor(() => p.evaluate(() => caches.keys().then((k) => k.includes('prova-3') && !k.includes('prova-2'))).catch(() => false), { what: 'versione nuova', timeout: 20000 });
    await pausa(p, 1500);
    check(await p.evaluate(() => !document.getElementById('pwa-update')), 'chi ha appena aperto e non ha toccato niente si trova già la versione nuova');
    check(!errori.length, 'nessun errore ' + errori.join(' | '));
    await ctx.close();
    sito.close();
  });

  await section('10. Errori di battitura e valori che non vanno', async (apri) => {
    const p = await apri();
    await p.view('settings');
    const cerca = (q) => p.evaluate((x) => { const c = document.getElementById('imp-cerca'); c.value = x; c.dispatchEvent(new Event('input', { bubbles: true })); return [(document.querySelector('#imp-risultati h2') || {}).textContent, ...[...document.querySelectorAll('.imp-trovata strong')].map((y) => y.textContent)]; }, q);
    for (const [q, vuole] of [['pasword', 'Password del team'], ['orairo', 'Orario di officina'], ['filamneto', 'Filamento'], ['whatsap', 'WhatsApp'], ['temma', 'Tema']]) {
      const l = await cerca(q);
      check(l[1] === vuole, `"${q}" trova ${vuole} (${l.slice(0, 3).join(', ')})`);
    }
    check((await cerca('pasword'))[0] === 'Forse cercavi' && (await cerca('password'))[0] !== 'Forse cercavi', 'e dice che è un tentativo');
    check((await cerca('xyzk')).length === 1, 'una parola a caso non trova niente');
    await cerca('');
    await apriPagina(p, 'vetrina');
    const prova = async (id, t) => { await p.fill('#' + id, t); await p.press('#' + id, 'Tab'); await pausa(p, 220); return p.evaluate((x) => document.getElementById(x).getAttribute('aria-invalid') === 'true', id); };
    check(await prova('s-whatsapp-number', 'abc') && await prova('s-whatsapp-number', '333') && await imp(p, 'whatsappNumber') === '', 'un WhatsApp che non è un numero non si salva');
    check(await prova('s-vetrina-email', 'mario@') && await prova('s-vetrina-telefono', '12') && await imp(p, 'vetrinaEmail') === '', 'nemmeno un\'email o un telefono a metà');
    check(!await prova('s-whatsapp-number', '+39 333 123 4567') && !await prova('s-vetrina-email', 'info@officina.it') && !await prova('s-vetrina-telefono', '0733 123456 int. 2') && await imp(p, 'whatsappNumber') === '+39 333 123 4567', 'quelli veri sì');
    check(!await prova('s-whatsapp-number', '') && await imp(p, 'whatsappNumber') === '', 'e si possono togliere');
    await p.evaluate(async () => { PVApp.state.settings.whatsappNumber = 'abc'; await window.PVInterno.saveSettings(); window.PVInterno.populateSettingsForm({ forza: true }); });
    check(/non è valido/.test(await riga(p, 's-whatsapp-number')), 'quello sbagliato salvato prima si vede aprendo la pagina');
    await apriPagina(p, 'officina');
    await p.selectOption('#s-work-from', '22');
    await p.selectOption('#s-work-to', '6');
    await pausa(p, 300);
    check(await imp(p, 'workFrom') === 22 && await imp(p, 'workTo') === 6 && /del giorno dopo/.test(await p.innerText('.ore-officina')), 'un turno di notte si può scrivere, e si legge che finisce il giorno dopo');
    await p.view('dashboard');
    await pausa(p, 400);
    check(/dalle 22 alle 6/.test(await p.textContent('.pv-tl-ore')), 'e la coda lo usa');
    const t = await apri({ viewport: { width: 1024, height: 768 }, tocco: true });
    await t.view('settings');
    await apriPagina(t, 'printers');
    const alti = await t.evaluate(() => [...document.querySelectorAll('#printers-settings-list .btn')].filter((x) => x.offsetParent).map((x) => Math.round(x.getBoundingClientRect().height)));
    check(alti.length && Math.min(...alti) >= 44, `su un tablet i pulsanti delle stampanti si toccano bene (${Math.min(...alti)} px)`);
  });

  console.log(log.join('\n'));
  console.log(`\n${log.filter((l) => l.startsWith('  ✓')).length}/${log.filter((l) => /^ {2}[✓✗]/.test(l)).length} controlli superati`);
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.log(log.join('\n')); console.error(err); process.exit(1); });
