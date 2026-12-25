// Prove del motore che riconosce le bobine: testo -> fatti -> bobina del magazzino. Senza browser.
// node tests/spool_engine.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = vm.createContext({ window: {}, console, Math, Map, Set, Uint8Array, Uint8ClampedArray, Float32Array, Float64Array, Int32Array, Uint32Array });
for (const f of ['spool_codes.js', 'spool_engine.js', 'spoolmandb.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8') + (f === 'spoolmandb.js' ? '\n;window.SpoolmanDB = SpoolmanDB;' : ''), ctx, { filename: f });
}
const E = ctx.window.PVSpoolEngine;
const C = ctx.window.PVBambuCodes;
const S = ctx.window.SpoolmanDB;

let ok = 0;
let ko = 0;
function prova(nome, vero, extra = '') {
  if (vero) { ok++; console.log('  ok  ' + nome); } else { ko++; console.log('  NO  ' + nome + (extra ? '  -> ' + extra : '')); }
}

const magazzino = [
  { id: '1', code: 'BAM-01', model: 'Bambu Lab', type: 'PETG HF', colorName: 'Nero', colorHex: '#000000', remainingGrams: 600, initialGrams: 1000, availability: 'Disponibile' },
  { id: '2', code: 'BAM-02', model: 'Bambu Lab', type: 'PETG HF', colorName: 'Bianco', colorHex: '#ffffff', remainingGrams: 900, initialGrams: 1000, availability: 'Disponibile' },
  { id: '3', code: 'BAM-03', model: 'Bambu Lab', type: 'PLA Matte', colorName: 'Nero antracite', colorHex: '#26282a', remainingGrams: 300, initialGrams: 1000, availability: 'Disponibile' },
  { id: '4', code: 'SUN-01', model: 'Sunlu', type: 'PETG', colorName: 'Nero', colorHex: '#101010', remainingGrams: 700, initialGrams: 1000, availability: 'Disponibile', barcode: '6938936716785' },
  { id: '5', code: 'ESU-01', model: 'eSUN', type: 'PLA+', colorName: 'Grigio', colorHex: '#8a8f94', remainingGrams: 500, initialGrams: 1000, availability: 'Disponibile' },
  { id: '6', code: 'BAM-04', model: 'Bambu Lab', type: 'PETG HF', colorName: 'Nero', colorHex: '#000000', remainingGrams: 1000, initialGrams: 1000, availability: 'Disponibile' }
];
const marche = [...new Set(magazzino.map((b) => b.model))];
const riconosci = (testo, altro = {}) => E.abbina({ fatti: E.leggiFatti(testo, { marcheNote: marche }), bobine: magazzino, ...altro });

console.log('Codici Bambu');
prova('la tabella ha tutti i codici ufficiali', C.all().length >= 340, String(C.all().length));
prova('33102 è PETG HF nero', C.get('33102').type === 'PETG HF' && /nero/i.test(C.get('33102').it));
prova('anche SpoolmanDB usa la stessa tabella', S.decodeSpoolSku('SKU 10101').material === 'PLA Basic' && S.decodeSpoolSku('10101').brand === 'Bambu Lab');
prova('un numero qualsiasi non diventa un codice', S.decodeSpoolSku('00001') === null && S.decodeSpoolSku('') === null);

console.log('Lettura dell\'etichetta');
{
  const f = E.leggiFatti('Bambu Lab\nPETG HF\nBlack\nFilament Code: 33102\nDiameter: 1.75 mm Net Weight: 1 kg\nNozzle 230-260°C');
  prova('marca, materiale, codice, peso e temperatura', f.marca.v === 'Bambu Lab' && E.nomeMateriale(f.materiale) === 'PETG HF' && f.codice.code === '33102' && f.peso === 1000 && f.temp === '230-260 °C', JSON.stringify([f.marca, f.materiale, f.peso, f.temp]));
  const g = E.leggiFatti('8ambu Lab\nPETG HF\nB1ack\nFilament Code: 3310Z');
  prova('regge gli errori di lettura', g.marca && g.marca.v === 'Bambu Lab' && g.codice && g.codice.code === '33102', JSON.stringify([g.marca, g.codice]));
  const h = E.leggiFatti('PETG FILAMENT\nColor: Blue\nDiameter: 1.75mm\nPrinting Temp: 230-250');
  prova('"FILAMENT" non diventa la marca Fillamentum', !h.marca, JSON.stringify(h.marca));
  const k = E.leggiFatti('NC or\na ee\n--');
  prova('i segni a caso non diventano un colore', !k.colore && !k.materiale && !k.marca, JSON.stringify(k.colore));
}

console.log('Confronto con il magazzino');
{
  let r = riconosci('Bambu Lab\nPETG HF\nBlack\nFilament Code: 33102');
  prova('etichetta completa: certa', r.esito === 'certa' && r.candidati[0].bobina.type === 'PETG HF' && r.candidati[0].bobina.colorName === 'Nero', r.esito);
  prova('due bobine uguali contano come una scelta sola', r.candidati[0].bobine.length === 2);
  prova('fra le uguali propone quella già iniziata', r.candidati[0].bobina.code === 'BAM-01', r.candidati[0].bobina.code);
  r = riconosci('SUNLU\nPETG FILAMENT\nColor: Black');
  prova('stesso materiale e colore, marca diversa', r.esito === 'certa' && r.candidati[0].bobina.code === 'SUN-01', r.esito + ' ' + (r.candidati[0] || { bobina: {} }).bobina.code);
  r = riconosci('Bambu Lab\nPLA Basic\nRed\nFilament Code: 10200');
  prova('bobina che non c\'è: nuova, non la più simile', r.esito === 'nuova', r.esito);
  r = riconosci('Bambu Lab\nPLA Basic\nCharcoal');
  prova('PLA Basic non viene spacciato per PLA Matte', r.esito !== 'certa', r.esito);
  r = riconosci('PETG\nBlack');
  prova('senza marca non si dichiara certa', r.esito !== 'certa', r.esito);
  r = E.abbina({ fatti: E.leggiFatti(''), bobine: magazzino });
  prova('niente letto: lo dice', r.esito === 'niente', r.esito);
  r = E.abbina({ fatti: E.leggiFatti(''), codici: ['6938936716785'], bobine: magazzino });
  prova('un codice a barre salvato basta da solo', r.esito === 'certa' && r.candidati[0].bobina.code === 'SUN-01');
  r = E.abbina({ fatti: E.leggiFatti(''), codici: ['BAM-03'], bobine: magazzino });
  prova('anche il codice della bobina (QR e tag NFC)', r.esito === 'certa' && r.candidati[0].bobina.code === 'BAM-03');
  const chiave = E.chiaveFil(magazzino[4]);
  const solo = 'PLA+ sparkling lunar 330m batch';
  const prima = riconosci(solo);
  const dopo = riconosci(solo, { memorie: { [chiave]: ['pla', 'sparkling', 'lunar', '330m', 'batch'] } });
  const p = (x) => (x.candidati.find((c) => c.bobina.code === 'ESU-01') || { p: 0 }).p;
  prova('una conferma a mano aiuta la volta dopo', p(dopo) > p(prima), `${p(prima)} -> ${p(dopo)}`);
  prova('una bobina eliminata non viene proposta', E.abbina({ fatti: E.leggiFatti('eSUN PLA+ Grey'), bobine: magazzino.map((b) => (b.id === '5' ? { ...b, deleted: true } : b)) }).candidati.every((c) => c.bobina.id !== '5'));
}

console.log(`\nMotore bobine: ${ok} ok, ${ko} falliti`);
process.exit(ko ? 1 : 0);
