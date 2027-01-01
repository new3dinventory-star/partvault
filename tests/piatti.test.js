#!/usr/bin/env node
/* Prove di attrezzi.js e piatti.js (senza browser):  node tests/piatti.test.js */
'use strict';
const assert = require('assert');
const A = require('../attrezzi.js');
const P = require('../piatti.js');
let n = 0;
const t = (nome, fn) => { try { fn(); n++; console.log('  ✓ ' + nome); } catch (e) { console.log('  ✗ ' + nome + '\n    ' + e.message.split('\n').slice(0, 6).join('\n    ')); process.exitCode = 1; } };

console.log('\nSu quali attrezzi va bene');
const boccola = { brand: 'Panatta', model: 'Fit Evo', compat: [{ brand: 'Technogym', model: 'Selection' }, { brand: 'Matrix', model: '' }] };
t('trova il ricambio anche dagli altri attrezzi', () => {
  assert.equal(A.vaBene(boccola, 'panatta', ''), true);
  assert.equal(A.vaBene(boccola, 'Technogym', 'selection'), true);
  assert.equal(A.vaBene(boccola, 'Technogym', 'Element'), false);
  assert.equal(A.vaBene(boccola, 'Technogym', 'Fit Evo'), false, 'marca di una riga e modello di un\'altra non fanno coppia');
  assert.equal(A.vaBene(boccola, 'Life Fitness', ''), false);
});
t('senza modello vale per tutta la marca', () => {
  assert.equal(A.vaBene(boccola, 'Matrix', 'Ultra'), true);
  assert.equal(A.vaBene({ brand: 'Panatta', model: '' }, 'Panatta', 'Fit Evo'), false, 'la riga principale resta com\'era');
});
t('niente doppioni, righe vuote o l\'attrezzo principale ripetuto', () => {
  assert.deepEqual(A.pulisci([{ brand: ' technogym ', model: 'Selection' }, { brand: 'Technogym', model: 'selection' }, { brand: '', model: 'X' }, null, { brand: 'PANATTA', model: 'fit evo' }], 'Panatta', 'Fit Evo'), [{ brand: 'technogym', model: 'Selection' }]);
});
t('in testa c\'è l\'attrezzo cercato', () => {
  assert.equal(A.nome(A.inTesta(boccola, 'Technogym', '').primo), 'Technogym Selection');
  assert.equal(A.nome(A.inTesta(boccola, '', '').primo), 'Panatta Fit Evo');
  assert.equal(A.inTesta(boccola, 'Technogym', '').altri.length, 2);
  assert.equal(A.testo(A.altri(boccola), 1), 'Matrix e un altro');
});
t('le marche dei menu comprendono quelle compatibili', () => {
  assert.deepEqual(A.marche([boccola]), ['Matrix', 'Panatta', 'Technogym']);
  assert.deepEqual(A.modelli([boccola], 'technogym'), ['Selection']);
});
t('schede senza elenco: come prima', () => {
  assert.deepEqual(A.tutti({ brand: 'Panatta', model: 'X' }), [{ brand: 'Panatta', model: 'X' }]);
  assert.deepEqual(A.tutti({}), []);
});

console.log('\nPiatti');
const uno = { printTimeMinutes: 40 };
const quattro = { printTimeMinutes: 40, platePieces: 4, plateMinutes: 100 };
t('scheda senza pezzi per piatto: stesso conto di prima', () => {
  const p = P.piano(uno, 5, 0);
  assert.deepEqual([p.contati, p.piatti, p.minuti, p.restanti], [false, 1, 200, 200]);
});
t('10 pezzi, 4 per piatto: 3 piatti, l\'ultimo più corto', () => {
  const p = P.piano(quattro, 10, 0);
  assert.deepEqual(p.pezzi, [4, 4, 2]);
  assert.deepEqual(p.durate, [100, 100, 60]);
  assert.equal(p.minuti, 260);
});
t('con un piatto già fatto resta il tempo degli altri', () => {
  const p = P.piano(quattro, 10, 1);
  assert.deepEqual([p.attuale, p.restanti, p.minutiAttuale, p.pezziFatti], [2, 160, 100, 4]);
  const fine = P.piano(quattro, 10, 9);
  assert.deepEqual([fine.fatti, fine.restanti, fine.attuale], [3, 0, 3]);
});
t('solo pezzi per piatto, senza il tempo pieno', () => {
  const p = P.piano({ printTimeMinutes: 40, platePieces: 4 }, 6, 0);
  assert.deepEqual([p.piatti, p.minuti], [2, 240]);
});
t('solo il tempo del piatto pieno, senza quello di un pezzo', () => {
  assert.equal(P.piano({ platePieces: 4, plateMinutes: 100 }, 6, 0).minuti, 150);
  assert.equal(P.perPezzo({ platePieces: 4, plateMinutes: 100 }), 25);
});
t('quanti ce ne stanno sul letto', () => {
  const a1 = { x: 256, y: 256, z: 256 };
  assert.equal(P.quantiCiStanno({ x: 90, y: 90, z: 24 }, a1), 4);
  assert.equal(P.quantiCiStanno({ x: 40, y: 40, z: 20 }, a1), 25);
  assert.equal(P.quantiCiStanno({ x: 300, y: 40, z: 20 }, a1), 0);
  assert.equal(P.quantiCiStanno({ x: 200, y: 40, z: 300 }, a1), 0);
  assert.equal(P.quantiCiStanno({ x: 240, y: 60, z: 10 }, a1), P.quantiCiStanno({ x: 60, y: 240, z: 10 }, a1));
});

console.log('\nOrari');
const h = (g, o, m) => new Date(2027, 0, g, o, m || 0).getTime();
const or = P.orario(8, 20);
t('il piatto finisce di notte, il successivo parte la mattina', () => {
  const f = P.programma([300, 60], h(12, 18), or); // 18:00 + 5 h = 23:00, poi 8:00 + 1 h
  assert.equal(f[0].a, h(12, 23));
  assert.deepEqual(f[1], { da: h(13, 8), a: h(13, 9) });
});
t('dentro l\'orario i piatti si susseguono', () => {
  assert.equal(P.programma([60, 60], h(12, 9), or)[1].a, h(12, 11));
});
t('avvio prima dell\'apertura: aspetta l\'apertura', () => {
  assert.equal(P.primaPartenza(h(12, 5, 30), or), h(12, 8));
});
t('senza orario si stampa a tutte le ore', () => {
  assert.equal(P.orario(0, 24), null);
  assert.equal(P.orario('', ''), null);
  assert.equal(P.orario(8, 8), null);
  assert.equal(P.programma([300, 60], h(12, 18), null)[1].a, h(13, 0));
});

t('un turno di notte finisce il giorno dopo', () => {
  const notte = P.orario(22, 6);
  assert.deepEqual(notte, { da: 22, a: 6 });
  assert.equal(P.primaPartenza(h(12, 23), notte), h(12, 23));
  assert.equal(P.primaPartenza(h(12, 3), notte), h(12, 3));
  assert.equal(P.primaPartenza(h(12, 6), notte), h(12, 22));
  assert.equal(P.primaPartenza(h(12, 15, 30), notte), h(12, 22));
  // 5:00 + 2 h = 7:00: il turno è finito, il piatto dopo lo mette chi arriva alle 22
  assert.deepEqual(P.programma([120, 60], h(12, 5), notte)[1], { da: h(12, 22), a: h(12, 23) });
});

console.log('\nStampe fallite');
t('costo: filamento e corrente', () => {
  assert.equal(P.costoScarto(100, 60, { kg: 22, watt: 150, kwh: 0.3 }), 2.25);
});
t('riepilogo per ricambio', () => {
  const r = P.riepilogo([
    { status: 'Completato', scarti: [{ i: 'a', t: 1, g: 10, e: 0.2, w: 'Filamento' }, { i: 'b', t: 5, g: 5.5, e: 0.1, w: 'Staccata dal piatto' }, { i: 'z', t: 9, g: 99, x: 1 }] },
    { status: 'Pronto', scarti: [{ i: 'c', t: 3, g: 4, e: 0.1, w: 'Staccata dal piatto' }] },
    { status: 'In coda' },
    { status: 'Completato', eliminato: true, scarti: [{ i: 'd', t: 9, g: 50 }] }
  ]);
  assert.deepEqual([r.fallite, r.stampe, r.grammi, r.euro, r.motivi[0][0], r.ultima.i], [3, 5, 19.5, 0.4, 'Staccata dal piatto', 'b']);
});
t('segnate su due dispositivi: ci sono tutte, e un annullamento resta', () => {
  const a = { id: 'j', updatedAt: '2', scarti: [{ i: 'a', t: 1 }, { i: 'c', t: 3 }] };
  const b = { id: 'j', updatedAt: '1', scarti: [{ i: 'a', t: 1, x: 1 }, { i: 'b', t: 2 }] };
  const u = P.unisciOrdine(a, b);
  assert.deepEqual(u.scarti.map((s) => s.i + (s.x ? 'x' : '')), ['ax', 'b', 'c']);
  assert.equal(P.unisciOrdine(u, b), u, 'già unito: stesso oggetto');
  assert.equal(P.unisciOrdine(a, {}), a);
});
console.log(`\n${n} prove superate`);
