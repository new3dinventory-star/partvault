// "Riconosci bobina" nel browser: foto -> etichetta letta sul dispositivo -> esito. Gemini è finto.
// node tests/e2e_bobine.js
'use strict';
const { chromium } = require('playwright');
const H = require('./helpers.js');

let ok = 0;
let ko = 0;
function prova(nome, vero, extra = '') {
  if (vero) { ok++; console.log('  ok  ' + nome); } else { ko++; console.log('  NO  ' + nome + (extra ? '  -> ' + extra : '')); }
}

const BOBINE = [
  { id: 'f1', code: 'BAM-01', model: 'Bambu Lab', type: 'PETG HF', colorName: 'Nero', colorHex: '#000000', remainingGrams: 620, initialGrams: 1000, availability: 'Disponibile', location: 'Scaffale A2' },
  { id: 'f2', code: 'BAM-02', model: 'Bambu Lab', type: 'PETG HF', colorName: 'Nero', colorHex: '#000000', remainingGrams: 1000, initialGrams: 1000, availability: 'Disponibile' },
  { id: 'f3', code: 'SUN-01', model: 'Sunlu', type: 'PLA', colorName: 'Rosso', colorHex: '#c62828', remainingGrams: 400, initialGrams: 1000, availability: 'Disponibile' },
  { id: 'f4', code: 'SUN-02', model: 'Sunlu', type: 'PLA', colorName: 'Blu', colorHex: '#1f55b5', remainingGrams: 700, initialGrams: 1000, availability: 'Disponibile' }
];

// Disegna una bobina con l'etichetta un po' storta
async function foto(page, righe, filo, { sfoca = 0 } = {}) {
  const url = await page.evaluate(([l, c, s]) => {
    const o = document.createElement('canvas');
    o.width = 1500;
    o.height = 1200;
    const g = o.getContext('2d');
    g.fillStyle = '#5b5650';
    g.fillRect(0, 0, 1500, 1200);
    if (s) g.filter = `blur(${s}px)`;
    g.fillStyle = c;
    g.beginPath();
    g.arc(750, 600, 560, 0, 7);
    g.fill();
    g.translate(750, 600);
    g.rotate(-0.13);
    g.fillStyle = '#f4f3ef';
    g.fillRect(-390, -200, 780, 400);
    g.fillStyle = '#111';
    l.forEach((t, i) => { g.font = `${i < 2 ? 700 : 400} ${i === 0 ? 62 : i === 1 ? 72 : 44}px Arial, Helvetica, sans-serif`; g.fillText(t, -350, -115 + i * 82); });
    return o.toDataURL('image/jpeg', 0.92);
  }, [righe, filo, sfoca]);
  return { name: 'bobina.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(url.split(',')[1], 'base64') };
}

async function esito(page, file) {
  await page.evaluate(() => { document.getElementById('pv-spool-rec').dataset.fase = 'attesa'; });
  await page.setInputFiles('#rb-file', file);
  await page.waitForFunction(() => document.getElementById('pv-spool-rec').dataset.fase === 'esito', null, { timeout: 60000 });
  return page.evaluate(() => ({
    titolo: document.querySelector('#rb-foglio h2').textContent,
    sotto: (document.querySelector('.rb-trovata p') || {}).textContent || '',
    letto: [...document.querySelectorAll('.rb-letto button')].map((b) => b.textContent).join(' / '),
    scelte: [...document.querySelectorAll('.rb-scelta small')].map((x) => x.textContent)
  }));
}

(async () => {
  const server = await H.startServer();
  const browser = await chromium.launch({ headless: process.env.PV_HEADED !== '1', executablePath: process.env.PV_CHROME || undefined, args: ['--no-sandbox'] });
  const base = `http://127.0.0.1:${server.address().port}/`;
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'it-IT' });
    const page = await ctx.newPage();
    const errori = [];
    page.on('pageerror', (e) => errori.push(e.message));
    const fuori = [];
    page.on('request', (r) => { if (!r.url().startsWith(base) && /^http/.test(r.url())) fuori.push(r.url()); });
    // Gemini finto: la prima risposta si può cambiare di volta in volta
    let gemini = null;
    const chiamate = [];
    await ctx.route('https://generativelanguage.googleapis.com/**', async (r) => {
      const corpo = JSON.parse(r.request().postData());
      chiamate.push({ url: r.request().url(), corpo });
      const [status, body] = gemini(chiamate.length, corpo);
      await r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    });
    await page.goto(base);
    await H.unlock(page);
    await page.evaluate((l) => Platform.setStorage('filaments_v1', l), BOBINE);
    await page.reload();
    await H.unlock(page);
    await page.waitForTimeout(400);

    console.log('Lettura sul dispositivo');
    await page.evaluate(() => window.PVSpoolRecognizer.open({ tab: 'local' }));
    let r = await esito(page, await foto(page, ['Bambu Lab', 'PETG HF', 'Black', 'Filament Code: 33102'], '#0d0d0f'));
    prova('etichetta completa: la trova', /Bambu Lab PETG HF/.test(r.titolo) && /BAM-01/.test(r.sotto), JSON.stringify(r));
    prova('nessuna foto esce dal dispositivo senza chiave', !fuori.some((u) => /googleapis|jsdelivr|naptha/.test(u)), fuori.join(' '));
    await page.click('[data-gemella="f2"]');
    prova('con due bobine uguali si può indicare l\'altra', /BAM-02/.test(await page.textContent('.rb-trovata p')));
    await page.click('[data-fai="pesa"]');
    await page.waitForTimeout(400);
    prova('"Pesa" chiude la fotocamera e apre la pesata', await page.evaluate(() => !window.PVSpoolRecognizer.isOpen() && !!document.querySelector('.modal-backdrop:not(.hidden)')));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    await page.evaluate(() => window.PVSpoolRecognizer.open({ tab: 'local' }));
    r = await esito(page, await foto(page, ['eSUN', 'PLA+', 'Color: Green', '1.75mm 1.0kg'], '#2f9e52'));
    prova('una bobina che non c\'è viene detta nuova', r.titolo === 'Bobina nuova', JSON.stringify(r));
    await page.click('[data-correggi="materiale"]');
    await page.click('[data-valore="PETG"]');
    prova('un dato letto si corregge con un tocco', /MaterialePETG/.test(await page.textContent('.rb-letto')));
    await page.click('[data-fai="nuova"]');
    await page.waitForTimeout(600);
    const modulo = await page.evaluate(() => [...document.querySelectorAll('.modal-backdrop:not(.hidden) input, .modal-backdrop:not(.hidden) select')].map((i) => i.value).join('|'));
    prova('il modulo si apre già compilato', /eSUN/i.test(modulo) && /PETG/.test(modulo) && /Verde/.test(modulo), modulo.slice(0, 200));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => m.classList.add('hidden')));

    await page.evaluate(() => window.PVSpoolRecognizer.open({ tab: 'local' }));
    await page.evaluate(() => { document.getElementById('rb-scrivi').click(); });
    await page.fill('#rb-testo', 'sunlu pla');
    await page.press('#rb-testo', 'Enter');
    const s1 = await page.evaluate(() => [document.querySelector('#rb-foglio h2').textContent, document.querySelectorAll('.rb-scelta').length]);
    prova('ricerca scritta incompleta: chiede quale', s1[0] === 'Quale di queste?' && s1[1] >= 2, JSON.stringify(s1));
    await page.click('.rb-scelta:has(small:text("SUN-02"))');
    await page.waitForTimeout(200);
    prova('toccandola diventa quella', /SUN-02/.test(await page.textContent('.rb-trovata p')));

    console.log('Lettura con Gemini (finto)');
    const risposta = (o, extra = []) => ({ candidates: [{ content: { parts: [...extra, { text: JSON.stringify(o) }] }, finishReason: 'STOP' }] });
    await page.evaluate(() => window.PVSpoolRecognizer.close());
    await page.evaluate(() => { const s = window.PartVaultSpoolActions.getSettings(); s.geminiApiKey = 'prova-finta'; });
    const chiaveOk = await page.evaluate(() => window.PartVaultSpoolActions.getSettings().geminiApiKey === 'prova-finta');
    if (chiaveOk) {
      const mossa = await foto(page, ['SUNLU', 'PLA', 'Color: Red', '1.75mm 1.0kg'], '#c62828', { sfoca: 16 });
      gemini = () => [200, risposta({ testo: 'SUNLU PLA FILAMENT Color: Red 1.75mm N.W: 1.0KG', marca: 'Sunlu', linea: 'PLA', materiale: 'PLA', colore: 'Red', codice: '', peso: '1000' }, [{ text: 'ragiono {', thought: true }])];
      await page.evaluate(() => window.PVSpoolRecognizer.open({ tab: 'local' }));
      r = await esito(page, mossa);
      prova('foto mossa: la legge Gemini e la trova', /SUN-01/.test(r.sotto), JSON.stringify(r));
      const g = chiamate[0] && chiamate[0].corpo;
      prova('chiede poca riflessione e lascia spazio alla risposta', g && g.generationConfig.maxOutputTokens >= 4096 && g.generationConfig.thinkingConfig.thinkingLevel === 'low');
      prova('manda etichetta e bobina, non l\'elenco del magazzino', g && g.contents[0].parts.filter((p) => p.inline_data).length === 2 && !/SUN-01|BAM-01/.test(JSON.stringify(g.contents[0].parts.filter((p) => p.text))));
      chiamate.length = 0;
      gemini = (n) => (n === 1 ? [400, { error: { message: 'Unknown name "thinkingConfig"' } }] : [200, risposta({ testo: 'SUNLU PLA Blue', marca: 'Sunlu', materiale: 'PLA', colore: 'Blue' })]);
      r = await esito(page, mossa);
      prova('se rifiuta un\'opzione riprova senza', chiamate.length === 2 && /SUN-02/.test(r.sotto + r.scelte.join()), JSON.stringify([chiamate.length, r]));
      gemini = () => [200, { candidates: [{ content: { parts: [] }, finishReason: 'MAX_TOKENS' }] }];
      r = await esito(page, mossa);
      prova('risposta vuota: lo dice e non inventa', r.titolo === 'Etichetta non leggibile', JSON.stringify(r));
      gemini = () => [500, { error: { message: 'guasto' } }];
      r = await esito(page, await foto(page, ['Bambu Lab', 'PETG HF', 'Black', 'Filament Code: 33102'], '#0d0d0f'));
      prova('Gemini guasto: basta la lettura sul dispositivo', /BAM-01/.test(r.sotto), JSON.stringify(r));
    } else prova('chiave di prova impostata', false);

    prova('nessun errore nella pagina', !errori.length, errori.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`\nRiconosci bobina: ${ok} ok, ${ko} falliti`);
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
