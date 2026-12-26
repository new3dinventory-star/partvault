#!/usr/bin/env node
/* PartVault Studio — prove dei movimenti di magazzino (movimenti.js, funzioni pure) */
'use strict';
const assert = require('assert');
const path = require('path');
const V = require(path.join(__dirname, '..', 'movimenti.js'));
const S = require(path.join(__dirname, '..', 'sync_merge.js'));

let ok = 0;
const righe = [];
function prova(nome, fn) {
  try { fn(); ok++; righe.push('  ✓ ' + nome); } catch (e) { righe.push('  ✗ ' + nome + '\n      ' + String(e.message).split('\n').slice(0, 6).join('\n      ')); process.exitCode = 1; }
}
const T0 = Date.parse('2026-12-01T08:00:00Z');
const iso = (m) => new Date(T0 + m * 60000).toISOString();
const at = (m) => ({ adesso: T0 + m * 60000 });
const copia = (x) => JSON.parse(JSON.stringify(x));
const pezzo = (extra) => Object.assign({ id: 'PAN-MON-001', name: 'Boccola', stock: 5, stockUpdatedAt: iso(0), updatedAt: iso(0), photos: [], attachments: [], assets: [], revisionHistory: [], revision: 'Rev. A' }, extra);
const bobina = (extra) => Object.assign({ id: 'f1', remainingGrams: 640, initialGrams: 1000, lowThresholdGrams: 150, availability: 'Disponibile', updatedAt: iso(0) }, extra);

prova('due dispositivi scalano 20 g ciascuno: ne risultano tolti 40', () => {
  const a = bobina(); const b = bobina();
  V.muovi(a, 'bobina', -20, { w: 'Ordine A' }, at(1)); a.updatedAt = iso(1);
  V.muovi(b, 'bobina', -20, { w: 'Ordine B' }, at(2)); b.updatedAt = iso(2);
  assert.strictEqual(V.unisciIn(b, a, b, 'bobina').remainingGrams, 600);
  assert.strictEqual(V.unisciIn(a, a, b, 'bobina').remainingGrams, 600, 'stesso totale qualunque copia vinca');
});
prova('unire due volte, o in ordine diverso, non cambia nulla', () => {
  const o = pezzo(); const a = copia(o); const b = copia(o); const c = copia(o);
  V.muovi(a, 'ricambio', 2, {}, at(1)); V.muovi(b, 'ricambio', -1, {}, at(2)); V.muovi(c, 'ricambio', 4, {}, at(3));
  const ab = V.unisciIn(a, a, b, 'ricambio'); const abc = V.unisciIn(ab, ab, c, 'ricambio');
  const cb = V.unisciIn(c, c, b, 'ricambio'); const cba = V.unisciIn(cb, cb, a, 'ricambio');
  assert.strictEqual(abc.stock, 10); assert.strictEqual(cba.stock, 10);
  assert.deepStrictEqual(abc.mov, cba.mov);
  assert.strictEqual(V.unisciIn(abc, abc, cba, 'ricambio'), abc, 'copie uguali: nessuna riscrittura');
});
prova('lo stesso ordine chiuso su due dispositivi conta una volta sola', () => {
  const a = pezzo(); const b = pezzo();
  V.muovi(a, 'ricambio', 1, { i: 'o:job1:1' }, at(1)); V.muovi(b, 'ricambio', 1, { i: 'o:job1:1' }, at(5));
  assert.strictEqual(V.unisciIn(b, a, b, 'ricambio').stock, 6);
  V.muovi(a, 'ricambio', 1, { i: 'o:job1:1' }, at(6));
  assert.strictEqual(a.stock, 6, 'nemmeno due volte sullo stesso');
});
prova('una pesata vale più degli scarichi di prima, non di quelli di dopo', () => {
  const a = bobina(); const b = bobina();
  V.imposta(a, 'bobina', 500, { w: 'Pesata' }, at(10));
  V.muovi(b, 'bobina', -20, {}, at(5)); V.muovi(b, 'bobina', -30, {}, at(15));
  assert.strictEqual(V.unisciIn(a, a, b, 'bobina').remainingGrams, 470);
});
prova('non si scende sotto zero; "non contato" resta vuoto finché non si muove', () => {
  const a = pezzo({ stock: 1 });
  assert.strictEqual(V.muovi(a, 'ricambio', -3, {}, at(1)).dopo, 0);
  const v = pezzo({ stock: '' });
  assert.strictEqual(V.totale(V.registro(v, 'ricambio'), 'ricambio'), '');
  V.muovi(v, 'ricambio', 2, {}, at(1)); assert.strictEqual(v.stock, 2);
  V.imposta(v, 'ricambio', '', {}, at(2)); assert.strictEqual(v.stock, '');
});
prova('un dispositivo con la versione vecchia cambia solo il totale: diventa una riga', () => {
  const a = pezzo(); V.muovi(a, 'ricambio', 2, {}, at(1)); // 7
  const vecchio = Object.assign(copia(a), { stock: 6, stockUpdatedAt: iso(5), updatedAt: iso(5) });
  V.muovi(a, 'ricambio', 1, {}, at(9)); // 8 qui, dopo
  const u = V.unisciIn(a, a, vecchio, 'ricambio');
  assert.strictEqual(u.stock, 7, 'contati 6, poi +1');
  const senza = copia(vecchio); delete senza.mov; // la vecchia scheda, salvando, perde il registro
  assert.strictEqual(V.unisciIn(a, a, senza, 'ricambio').stock, 7);
});
prova('un totale fermo a prima dei movimenti non li cancella', () => {
  const a = pezzo(); V.muovi(a, 'ricambio', 2, {}, at(1)); V.muovi(a, 'ricambio', 1, {}, at(2)); // 8
  const strano = Object.assign(copia(a), { stock: 5 });
  assert.strictEqual(V.totale(V.registro(strano, 'ricambio'), 'ricambio'), 8);
});
prova('più tocchi di fila su + e - fanno una riga sola, anche dopo una sync', () => {
  const a = pezzo(); const o = { w: 'A mano', o: 'Banco' };
  V.muovi(a, 'ricambio', 1, o, { ...at(1), unisciTocchi: true });
  const remoto = copia(a);
  V.muovi(a, 'ricambio', 1, o, { ...at(1.5), unisciTocchi: true });
  assert.strictEqual(V.elenco(a, 'ricambio').length, 1);
  assert.strictEqual(V.unisciIn(a, a, remoto, 'ricambio').stock, 7);
  V.muovi(a, 'ricambio', -2, o, { ...at(2), unisciTocchi: true });
  assert.strictEqual(a.stock, 5); assert.strictEqual(V.elenco(a, 'ricambio').length, 0);
});
prova('gli orologi sfasati non rimescolano le righe della stessa scheda', () => {
  const a = pezzo(); V.imposta(a, 'ricambio', 10, {}, at(600)); // orologio avanti di 10 ore
  V.muovi(a, 'ricambio', -3, {}, at(1));
  assert.strictEqual(a.stock, 7);
});
prova('il registro non cresce all\'infinito e il totale resta giusto', () => {
  const a = pezzo({ stock: 0 });
  for (let i = 0; i < 400; i++) V.muovi(a, 'ricambio', i % 3 ? 2 : -1, {}, at(i * 24 * 60));
  assert.ok(a.mov.e.length <= 61, 'righe ' + a.mov.e.length);
  let atteso = 0; for (let i = 0; i < 400; i++) atteso = Math.max(0, atteso + (i % 3 ? 2 : -1));
  assert.strictEqual(a.stock, atteso);
  assert.strictEqual(V.totale(V.registro(copia(a), 'ricambio'), 'ricambio'), atteso);
});
prova('la disponibilità della bobina segue i grammi sommati', () => {
  const a = bobina({ remainingGrams: 170, inUse: true }); const b = copia(a);
  V.muovi(a, 'bobina', -90, {}, at(1)); V.muovi(b, 'bobina', -90, {}, at(2));
  const u = V.unisciIn(b, a, b, 'bobina');
  assert.deepStrictEqual([u.remainingGrams, u.availability, u.inUse], [0, 'Esaurito', false]);
});
prova('la sync dei ricambi somma i movimenti e tiene le altre modifiche', () => {
  const a = pezzo(); const b = pezzo();
  V.muovi(a, 'ricambio', 2, {}, at(1)); a.updatedAt = iso(1);
  V.muovi(b, 'ricambio', -1, {}, at(2)); b.notes = 'nota di B'; b.updatedAt = iso(3);
  const r = S.mergePartRecords(a, b, { nowMs: T0 + 6e6 });
  assert.deepStrictEqual([r.part.stock, r.part.notes, r.changedVsLocal, r.changedVsRemote], [6, 'nota di B', true, true]);
  const di_nuovo = S.mergePartRecords(r.part, copia(r.part), { nowMs: T0 + 6e6 });
  assert.deepStrictEqual([di_nuovo.changedVsLocal, di_nuovo.changedVsRemote], [false, false]);
});
prova('un dispositivo vecchio che perde le righe non fa riscrivere il catalogo a turno', () => {
  const a = pezzo(); V.muovi(a, 'ricambio', 2, {}, at(1)); a.updatedAt = iso(1);
  const vecchio = Object.assign(copia(a), { stock: 10, stockUpdatedAt: iso(5), updatedAt: iso(5) }); // +3 dal vecchio, con le righe ferme
  let r = S.mergePartRecords(a, vecchio, { nowMs: T0 + 6e6 });
  assert.deepStrictEqual([r.part.stock, r.changedVsRemote], [10, false]);
  const senza = copia(vecchio); delete senza.mov;
  r = S.mergePartRecords(r.part, senza, { nowMs: T0 + 6e6 });
  assert.deepStrictEqual([r.part.stock, r.changedVsRemote], [10, false]);
  V.muovi(r.part, 'ricambio', 1, {}, at(9)); // un movimento vero invece si scrive
  assert.strictEqual(S.mergePartRecords(r.part, senza, { nowMs: T0 + 6e6 }).changedVsRemote, true);
});
prova('senza movimenti la sync si comporta come prima', () => {
  const r = S.mergePartRecords(pezzo({ stock: 9, stockUpdatedAt: iso(9) }), pezzo({ notes: 'x', updatedAt: iso(5) }), { nowMs: T0 + 6e6 });
  assert.deepStrictEqual([r.part.stock, r.part.notes, 'mov' in r.part], [9, 'x', false]);
});

console.log('PartVault — movimenti di magazzino');
console.log(righe.join('\n'));
console.log(`\n${ok}/${righe.length} test superati`);
