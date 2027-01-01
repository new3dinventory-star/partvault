#!/usr/bin/env node
/*
 * PartVault Studio v9.3.2 — test delle funzioni pure di unione (sync_merge.js)
 * Esecuzione:  node tests/sync_merge.test.js
 * Nessuna dipendenza esterna.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const M = require(path.join(__dirname, '..', 'sync_merge.js'));

const clone = (o) => JSON.parse(JSON.stringify(o));
const NOW = Date.parse('2026-11-03T00:00:00Z');
let passed = 0;
const results = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    results.push(`  ✓ ${name}`);
  } catch (err) {
    results.push(`  ✗ ${name}\n      ${err && err.stack ? err.stack.split('\n').slice(0, 3).join('\n      ') : err}`);
    process.exitCode = 1;
  }
}

// Ricambio legacy (v9.3.1): storico senza id, allegati solo con etichetta
function legacyPart() {
  return {
    id: 'PAN-MON-001',
    name: 'Boccola',
    revision: 'Rev. B',
    updatedAt: '2026-11-01T10:00:00.000Z',
    stock: 4,
    stockUpdatedAt: '2026-11-01T10:00:00.000Z',
    revisionHistory: [
      { rev: 'Rev. A', note: 'Versione precedente', date: '2026-10-01T10:00:00.000Z', by: 'Op' },
      { rev: 'Rev. B', note: 'Foro +0,2', date: '2026-10-01T10:00:00.000Z', by: 'Op' }
    ],
    photos: [{ id: 'ph1', name: 'PAN-MON-001_boccola_foto01.jpg', isCover: true, driveFileId: 'd-ph1' }],
    attachments: [
      { id: 'f1', name: 'PAN-MON-001_boccola_file01.3mf', revision: 'Rev. A', archived: true, driveFileId: 'd-f1' },
      { id: 'f2', name: 'PAN-MON-001_boccola_file02.3mf', revision: 'Rev. B', archived: false, driveFileId: 'd-f2' }
    ],
    assets: []
  };
}

// Simula "+ Nuova Rev." + caricamento di un nuovo file 3D su un dispositivo offline
function bumpOffline(part, { revId, note, at, by, device, fileId, fileName, photo }) {
  const p = clone(part);
  p.revisionHistory = M.normalizeRevisionHistory(p.id, p.revisionHistory);
  for (const a of p.attachments) a.archived = true;
  const next = M.nextRevisionLabel(p.revision);
  p.revisionHistory.push({ id: revId, kind: 'bump', rev: next, note, date: at, by, device });
  p.revision = next;
  p.revisionId = revId;
  p.attachments.push({ id: fileId, name: fileName, revision: next, revisionId: revId, archived: false, driveFileId: null });
  if (photo) {
    for (const ph of p.photos) ph.isCover = false;
    p.photos.push({ id: photo.id, name: photo.name, isCover: true, coverAt: at, driveFileId: null });
  }
  p.updatedAt = at;
  return p;
}

test('due dispositivi creano entrambi Rev. C offline → Rev. C + Rev. D, file intatti', () => {
  const base = legacyPart();
  const pc = bumpOffline(base, { revId: 'rv_pc', note: 'Rinforzo nervature', at: '2026-11-02T09:00:00.000Z', by: 'Marco', device: 'PC Officina', fileId: 'f_pc', fileName: 'x-pc.3mf', photo: { id: 'ph_pc', name: 'p-pc.jpg' } });
  const ipad = bumpOffline(base, { revId: 'rv_ipad', note: 'Smusso ingresso', at: '2026-11-02T11:00:00.000Z', by: 'Luca', device: 'iPad Banco', fileId: 'f_ipad', fileName: 'x-ipad.3mf', photo: { id: 'ph_ipad', name: 'p-ipad.jpg' } });

  const r = M.mergePartRecords(pc, ipad, { nowMs: NOW });
  const p = r.part;
  const labels = p.revisionHistory.map((e) => e.rev);
  assert.deepStrictEqual(labels, ['Rev. A', 'Rev. B', 'Rev. C', 'Rev. D']);
  const c = p.revisionHistory.find((e) => e.id === 'rv_pc');
  const d = p.revisionHistory.find((e) => e.id === 'rv_ipad');
  assert.strictEqual(c.rev, 'Rev. C', 'la revisione più vecchia conserva la sua etichetta');
  assert.strictEqual(d.rev, 'Rev. D');
  assert.strictEqual(d.relabeledFrom, 'Rev. C');
  assert.ok(d.note.includes('ex Rev. C, creata su iPad Banco'), 'nota di storico: ' + d.note);
  assert.strictEqual(p.revision, 'Rev. D');
  assert.strictEqual(p.revisionId, 'rv_ipad');

  const att = Object.fromEntries(p.attachments.map((a) => [a.id, a]));
  assert.deepStrictEqual(Object.keys(att).sort(), ['f1', 'f2', 'f_ipad', 'f_pc']);
  assert.strictEqual(att.f_pc.revision, 'Rev. C');
  assert.strictEqual(att.f_ipad.revision, 'Rev. D', 'il file 3D segue la propria revisione');
  assert.strictEqual(att.f_ipad.archived, false);
  assert.strictEqual(att.f_pc.archived, true, 'la Rev. C superata resta consultabile ma archiviata');

  assert.strictEqual(p.photos.length, 3);
  assert.strictEqual(p.photos.filter((x) => x.isCover).length, 1, 'una sola copertina');
  assert.strictEqual(p.photos.find((x) => x.isCover).id, 'ph_ipad', 'vince la copertina scelta per ultima');

  assert.strictEqual(r.relabels.length, 1);
  assert.deepStrictEqual(
    { from: r.relabels[0].from, to: r.relabels[0].to, device: r.relabels[0].device },
    { from: 'Rev. C', to: 'Rev. D', device: 'iPad Banco' }
  );
  assert.strictEqual(p.revisionRelabels.length, 1, 'avviso persistito sul ricambio per gli altri dispositivi');
});

test('il risultato non dipende da quale dispositivo sincronizza per primo', () => {
  const base = legacyPart();
  const pc = bumpOffline(base, { revId: 'rv_pc', note: 'A', at: '2026-11-02T09:00:00.000Z', by: 'M', device: 'PC', fileId: 'f_pc', fileName: 'a.3mf' });
  const ipad = bumpOffline(base, { revId: 'rv_ipad', note: 'B', at: '2026-11-02T11:00:00.000Z', by: 'L', device: 'iPad', fileId: 'f_ipad', fileName: 'b.3mf' });
  const ab = M.mergePartRecords(pc, ipad, { nowMs: NOW }).part;
  const ba = M.mergePartRecords(ipad, pc, { nowMs: NOW }).part;
  const key = (p) => M.stableStringify({
    h: p.revisionHistory.map((e) => [e.id, e.rev, e.note]),
    a: p.attachments.map((a) => [a.id, a.revision, a.archived]).sort(),
    rev: p.revision
  });
  assert.strictEqual(key(ab), key(ba));
});

test('idempotenza: rifare la sync sullo stesso risultato non cambia nulla', () => {
  const base = legacyPart();
  const pc = bumpOffline(base, { revId: 'rv_pc', note: 'A', at: '2026-11-02T09:00:00.000Z', by: 'M', device: 'PC', fileId: 'f_pc', fileName: 'a.3mf' });
  const ipad = bumpOffline(base, { revId: 'rv_ipad', note: 'B', at: '2026-11-02T11:00:00.000Z', by: 'L', device: 'iPad', fileId: 'f_ipad', fileName: 'b.3mf' });
  const first = M.mergePartRecords(pc, ipad, { nowMs: NOW }).part;
  const again = M.mergePartRecords(first, first, { nowMs: NOW });
  assert.strictEqual(again.changedVsLocal, false);
  assert.strictEqual(again.relabels.length, 0);
  // il PC (che aveva ancora la vecchia copia) riceve il risultato senza nuove rinumerazioni
  const pcAfter = M.mergePartRecords(pc, first, { nowMs: NOW });
  assert.strictEqual(pcAfter.relabels.length, 0);
  assert.strictEqual(M.stableStringify(pcAfter.part.revisionHistory), M.stableStringify(first.revisionHistory));
});

test('ID deterministici per lo storico legacy (hash partId + rev + date)', () => {
  const a = M.normalizeRevisionHistory('PAN-MON-001', legacyPart().revisionHistory);
  const b = M.normalizeRevisionHistory('PAN-MON-001', clone(legacyPart().revisionHistory));
  assert.deepStrictEqual(a.map((e) => e.id), b.map((e) => e.id));
  assert.strictEqual(a[0].id, M.legacyRevisionId('PAN-MON-001', 'Rev. A', '2026-10-01T10:00:00.000Z'));
  assert.strictEqual(a[0].kind, 'base');
  assert.strictEqual(a[1].kind, 'bump');
  assert.notStrictEqual(a[0].id, a[1].id);
});

test('voci "Versione precedente" duplicate vengono unite (nessuna rinumerazione inutile)', () => {
  const base = legacyPart();
  base.revisionHistory = [];
  base.revision = 'Rev. A';
  base.attachments = [{ id: 'f1', name: 'a.3mf', revision: 'Rev. A', archived: false }];
  const mk = (id, baseId, at, dev) => {
    const p = clone(base);
    p.revisionHistory = [
      { id: baseId, kind: 'base', rev: 'Rev. A', note: 'Versione precedente', date: at, by: dev, device: dev },
      { id, kind: 'bump', rev: 'Rev. B', note: 'mod', date: at, by: dev, device: dev }
    ];
    p.revision = 'Rev. B';
    p.revisionId = id;
    p.attachments = [{ id: 'f1', name: 'a.3mf', revision: 'Rev. A', revisionId: baseId, archived: true }];
    p.updatedAt = at;
    return p;
  };
  const r = M.mergePartRecords(mk('rv1', 'b1', '2026-11-02T09:00:00.000Z', 'PC'), mk('rv2', 'b2', '2026-11-02T10:00:00.000Z', 'iPad'), { nowMs: NOW });
  const labels = r.part.revisionHistory.map((e) => e.rev);
  assert.deepStrictEqual(labels, ['Rev. A', 'Rev. B', 'Rev. C']);
  assert.strictEqual(r.part.revisionHistory.filter((e) => e.kind === 'base').length, 1);
  assert.strictEqual(r.part.attachments[0].revisionId, 'b1', 'allegato ricollegato alla voce base conservata');
});

test('tombstone: un file eliminato non ritorna dalla copia dell\'altro dispositivo', () => {
  const base = legacyPart();
  const a = clone(base);
  a.attachments = a.attachments.filter((x) => x.id !== 'f1');
  a.tombstones = M.addTombstones(a, ['f1'], 'file', '2026-11-02T08:00:00.000Z');
  a.updatedAt = '2026-11-02T08:00:00.000Z';
  const b = clone(base);
  b.stock = 9;
  b.stockUpdatedAt = '2026-11-02T12:00:00.000Z';
  b.updatedAt = '2026-11-02T12:00:00.000Z'; // B è più recente ma non sa dell'eliminazione
  const r = M.mergePartRecords(a, b, { nowMs: NOW });
  assert.ok(!r.part.attachments.some((x) => x.id === 'f1'));
  assert.ok(r.part.tombstones.some((t) => t.id === 'f1'));
  assert.strictEqual(r.part.stock, 9);
});

test('tombstone conservati almeno 6 mesi, poi rimossi', () => {
  const p = legacyPart();
  const young = new Date(NOW - 170 * 864e5).toISOString();
  const old = new Date(NOW - 200 * 864e5).toISOString();
  p.tombstones = [{ id: 'gone1', kind: 'file', at: young }, { id: 'gone2', kind: 'file', at: old }];
  const r = M.mergePartRecords(p, clone(p), { nowMs: NOW });
  const ids = (r.part.tombstones || []).map((t) => t.id);
  assert.deepStrictEqual(ids, ['gone1']);
  assert.ok(M.TOMBSTONE_RETENTION_MS >= 182 * 864e5);
});

test('archived è appiccicoso: un file archiviato su un dispositivo resta archiviato', () => {
  const base = legacyPart();
  const a = clone(base);
  a.attachments[1].archived = true;
  a.updatedAt = '2026-11-02T08:00:00.000Z';
  const b = clone(base);
  b.updatedAt = '2026-11-02T09:00:00.000Z';
  const r = M.mergePartRecords(a, b, { nowMs: NOW });
  assert.strictEqual(r.part.attachments.find((x) => x.id === 'f2').archived, true);
});

test('driveFileId ricevuto dall\'altro dispositivo viene conservato', () => {
  const base = legacyPart();
  const a = clone(base);
  a.assets = [{ id: 'as1', name: 'manuale.pdf', driveFileId: 'd-as1' }];
  const b = clone(base);
  b.assets = [{ id: 'as1', name: 'manuale.pdf', driveFileId: null }];
  b.updatedAt = '2026-11-02T09:00:00.000Z';
  const r = M.mergePartRecords(a, b, { nowMs: NOW });
  assert.strictEqual(r.part.assets[0].driveFileId, 'd-as1');
});

test('nomi file con suffisso univoco per id', () => {
  assert.notStrictEqual(M.shortId('fl_abc_1'), M.shortId('fl_abc_2'));
  assert.strictEqual(M.shortId('fl_abc_1'), M.shortId('fl_abc_1'));
  assert.strictEqual(M.shortId('x').length, 6);
});

test('Ricostruisci revisioni: file su Drive ricollegati per revisionId, revisione mancante ricreata', () => {
  const p = legacyPart();
  p.revisionHistory = M.normalizeRevisionHistory(p.id, p.revisionHistory);
  const revB = p.revisionHistory[1].id;
  const files = [
    { source: 'drive', itemId: 'f2', partId: p.id, kind: 'attachment', name: 'PAN-MON-001_boccola_file02.3mf', driveFileId: 'd-f2' },
    { source: 'drive', itemId: 'f_lost', partId: p.id, kind: 'attachment', revisionId: revB, revision: 'Rev. B', name: 'lost-b.3mf', driveFileId: 'd-lost', createdAt: '2026-10-05T00:00:00.000Z' },
    { source: 'drive', itemId: 'f_c', partId: p.id, kind: 'attachment', revisionId: 'rv_unknown', revision: 'Rev. C', name: 'c.3mf', driveFileId: 'd-c', createdAt: '2026-11-02T00:00:00.000Z' },
    { source: 'drive', itemId: 'f_del', partId: p.id, kind: 'attachment', name: 'deleted.3mf', driveFileId: 'd-del' },
    { source: 'drive', itemId: 'other', partId: 'ALTRO-001', kind: 'attachment', name: 'other.3mf', driveFileId: 'd-o' },
    { source: 'drive', name: 'scheda.pdf', mime: 'application/pdf', driveFileId: 'd-pdf' }
  ];
  p.tombstones = [{ id: 'f_del', kind: 'file', at: '2026-11-01T00:00:00.000Z' }];
  const r = M.rebuildFromFiles(p, files, { nowIso: '2026-11-03T00:00:00.000Z', device: 'PC' });
  const ids = r.added.map((x) => x.id).sort();
  assert.strictEqual(ids.length, 3, JSON.stringify(r.added));
  assert.ok(ids.includes('f_lost') && ids.includes('f_c'));
  const lost = r.part.attachments.find((a) => a.id === 'f_lost');
  assert.strictEqual(lost.revision, 'Rev. B');
  assert.strictEqual(lost.revisionId, revB);
  const c = r.part.attachments.find((a) => a.id === 'f_c');
  assert.strictEqual(c.revision, 'Rev. C');
  assert.strictEqual(r.part.revision, 'Rev. C');
  assert.strictEqual(c.archived, false, 'il file della revisione corrente torna attivo');
  assert.strictEqual(r.revisionsCreated.length, 1);
  assert.strictEqual(r.part.assets.filter((a) => a.name === 'scheda.pdf').length, 1);
});

test('stesso codice, pezzi creati su due dispositivi: sono schede diverse', () => {
  const a = { id: 'PAN-MON-005', name: 'Puleggia grande', createdAt: '2026-12-01T10:00:00.000Z' };
  const b = { id: 'PAN-MON-005', name: 'Manopola rossa', createdAt: '2026-12-01T10:05:00.000Z' };
  assert.ok(M.schedeDiverse(a, b));
  assert.ok(!M.schedeDiverse(a, Object.assign({}, a, { name: 'Puleggia 80 mm' })), 'rinominata: è sempre lei');
  assert.ok(!M.schedeDiverse(a, Object.assign({}, b, { name: ' puleggia  GRANDE ' })), 'lo stesso pezzo inserito due volte');
  assert.ok(!M.schedeDiverse(a, undefined) && !M.schedeDiverse(a, { id: a.id, name: 'x' }), 'senza data di creazione non si separa');
});

test('primo codice libero, numerico e alfanumerico', () => {
  assert.strictEqual(M.codiceLibero('PAN-MON-005', new Set(['PAN-MON-005', 'PAN-MON-006'])), 'PAN-MON-007');
  assert.strictEqual(M.codiceLibero('PAN-MON-999', new Set(['PAN-MON-999'])), 'PAN-MON-1000');
  assert.strictEqual(M.codiceLibero('PAN-MON-A9MQ', new Set(['PAN-MON-A9MQ'])), 'PAN-MON-A9MQ2');
});

test('immagini della vetrina: valgono le ultime create', () => {
  const base = { id: 'PAN-MON-005', name: 'Puleggia', createdAt: '2026-12-01T10:00:00.000Z' };
  const giro = (da, at) => ({ da, at, box: [1, 1, 1, 1] });
  const a = Object.assign({}, base, { updatedAt: '2026-12-31T10:00:00.000Z', price: 12, giro: giro('vecchia', '2026-12-30T09:00:00.000Z') });
  const b = Object.assign({}, base, { updatedAt: '2026-12-31T09:00:00.000Z', price: 10, giro: giro('nuova', '2026-12-31T08:59:00.000Z') });
  const r = M.mergePartRecords(a, b).part;
  assert.ok(r.price === 12 && r.giro.da === 'nuova');
  const c = Object.assign({}, base, { updatedAt: '2026-12-31T11:00:00.000Z', price: 15 }); // salvata con la 10.0
  const q = M.mergePartRecords(c, r).part;
  assert.ok(q.price === 15 && q.giro.da === 'nuova', 'la versione precedente non le fa perdere');
});

console.log('PartVault — sync_merge.test.js');
console.log(results.join('\n'));
console.log(`\n${passed}/${results.length} test superati`);
