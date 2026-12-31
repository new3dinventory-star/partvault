// Righe e ordini: come si raggruppano, cosa è impegnato, cosa resta quando si modifica un ordine già iniziato.
const O = require('../conti_ordini.js');
let ok = 0, ko = 0;
const check = (c, t, d) => { if (c) { ok++; console.log('  ok  ' + t); } else { ko++; console.log('  NO  ' + t + (d === undefined ? '' : ' → ' + JSON.stringify(d))); } };
let n = 0;
const j = (x) => Object.assign({ id: 'j' + (++n), partId: 'A', partName: 'Pezzo A', qty: 1, status: 'In coda', client: 'Rossi', createdAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`, updatedAt: '2026-01-01T00:00:00Z' }, x);
const ORA = '2026-03-01T10:00:00Z';
let k = 0;
const id = () => 'nuova' + (++k);
const testata = { orderId: 'X', client: 'Rossi', forStock: false, orderRef: 'ORD-K7M3', clientRef: '', dueDate: '2026-03-10', priority: 'normale', orderNote: '' };

console.log('\n1. Quali righe sono lo stesso ordine');
{
  const g = O.raggruppa([
    j({ orderId: '1', partId: 'A' }), j({ orderId: '1', partId: 'B', client: 'Rossi srl', updatedAt: '2026-02-01T00:00:00Z' }),
    j({ orderRef: 'ORD-9', partId: 'A' }), j({ orderRef: 'ord-9 ', partId: 'B' }), j({ orderRef: 'ORD-9', client: 'Bianchi' }),
    j({ bundleId: 'B1', orderRef: 'Kit cavi' }), j({ bundleId: 'B2', orderRef: 'Kit cavi' }), j({ client: '' }), j({ client: '' }),
    j({ orderRef: 'ORD-9', status: 'Completato', deleted: true }), j({ deleted: true }), j({ deleted: true, eliminato: true, status: 'Completato' })
  ]);
  check(g.length === 8, 'orderId, oppure Kit, oppure stesso riferimento e cliente; il resto ognuno per sé', g.map((o) => o.chiave));
  check(g[0].righe.length === 2 && g[0].cliente === 'Rossi srl', 'il cliente è quello scritto per ultimo');
  check(g.filter((o) => o.chiave.startsWith('k:')).length === 2, 'lo stesso Kit venduto due volte sono due ordini');
}

console.log('\n2. A che punto è');
{
  const di = (...r) => O.raggruppa(r.map((x) => j(Object.assign({ orderId: 'z' }, x))))[0];
  check(di({}, { status: 'Pronto', fromStock: true }).stato === 'iniziare', 'pezzi presi dallo scaffale e stampa in coda: da iniziare');
  check(di({}, { status: 'In stampa' }).stato === 'lavorazione', 'una stampa partita: in lavorazione');
  check(di({ status: 'Pronto' }, { status: 'Completato' }).stato === 'pronto', 'resta solo da consegnare');
  check(di({ status: 'Completato' }, { status: 'Completato', deleted: true }).stato === 'chiuso', 'tutto consegnato: chiuso');
  const o = di({ qty: 3, status: 'Pronto' }, { qty: 2 }, { qty: 1, status: 'Completato' });
  check(o.pezzi === 6 && o.fatti === 4 && o.consegnati === 1, 'conta i pezzi, non le righe');
  const d = di({ dueDate: '2026-03-09', priority: 'normale' }, { dueDate: '2026-03-04', priority: 'urgente' });
  check(d.consegna === '2026-03-04' && d.priorita === 'urgente', 'se le righe non sono d\'accordo vale la consegna più vicina e la priorità più alta');
  check(O.sezione(d, '2026-03-05') === 'ritardo' && O.sezione(d, '2026-03-04') === 'iniziare', 'in ritardo dal giorno dopo');
  check(O.perMagazzino(j({ client: ' Magazzino ' })) && !O.perMagazzino(j({})) && !O.perMagazzino(j({ client: '', forStock: false })), 'per il magazzino o per un cliente senza nome');
}

console.log('\n3. Impegnati');
{
  const righe = [j({ fromStock: true, status: 'Pronto', qty: 3 }), j({ fromStock: true, status: 'Pronto', qty: 2 }), j({ fromStock: true, status: 'Completato', qty: 9 }), j({ qty: 7 }), j({ fromStock: true, status: 'Pronto', qty: 4, deleted: true })];
  const m = O.impegnati(righe);
  check(m.get('A') === 5, 'solo quelli da prendere allo scaffale e non ancora consegnati');
  check(O.impegnati(righe, new Set([righe[0].id])).get('A') === 2, 'modificando un ordine i suoi non contano');
  check(O.liberi(6, m.get('A')) === 1 && O.liberi(2, 5) === 0 && O.liberi('', undefined) === 0, 'liberi = a scaffale meno impegnati, mai sotto zero');
}

console.log('\n4. Un ordine nuovo');
{
  const r = O.componi({ righe: [], testata, ora: ORA, id, chi: 'Io', linee: [
    { partId: 'A', partName: 'Pezzo A', unitPrice: 10, scaffale: 2, stampa: 3, righe: [] },
    { partId: 'B', partName: 'Pezzo B', unitPrice: 5, scaffale: 0, stampa: 1, righe: [], kit: { id: 'B9', nome: 'Kit', qty: 1, prezzo: 40 } }
  ] });
  check(r.nuove.length === 3 && !r.cambiate.length, 'il pezzo diviso tra scaffale e stampa fa due righe');
  const [s, p, b] = r.nuove;
  check(s.fromStock && s.status === 'Pronto' && s.qty === 2 && !p.fromStock && p.status === 'In coda' && p.qty === 3, 'quella dello scaffale è già pronta');
  check(b.bundleId === 'B9' && b.bundlePrice === 40 && r.nuove.every((x) => x.orderId === 'X' && x.dueDate === '2026-03-10'), 'ognuna porta con sé l\'ordine');
  const o = O.raggruppa(r.nuove)[0];
  const v = O.voci(o);
  check(v.length === 2 && v.find((x) => x.partId === 'A').qty === 5 && v.find((x) => x.partId === 'A').scaffale === 2, 'a video torna una voce sola');
  check(O.kitDi(o).length === 1, 'il Kit resta riconoscibile');
}

console.log('\n5. Modificare un ordine già iniziato');
{
  const righe = [
    j({ id: 'stampata', orderId: 'X', qty: 2, status: 'Pronto', unitPrice: 10 }), j({ id: 'coda', orderId: 'X', qty: 3, unitPrice: 10 }), j({ id: 'scaffale', orderId: 'X', qty: 1, fromStock: true, status: 'Pronto', unitPrice: 10 }),
    j({ id: 'altra', orderId: 'X', partId: 'B', qty: 4 }), j({ id: 'data', orderId: 'X', partId: 'C', status: 'Completato' })
  ];
  const f = O.fermi(righe.slice(0, 3));
  check(f.fissi === 2 && f.scaffale === 1 && f.stampa === 3, 'già stampati, dallo scaffale, ancora in coda');
  const r = O.componi({ righe, testata: Object.assign({}, testata, { client: 'Rossi' }), ora: ORA, id, linee: [{ partId: 'A', partName: 'Pezzo A', unitPrice: 12, scaffale: 0, stampa: 5, filamentId: 'f', righe: ['stampata', 'coda', 'scaffale'] }] });
  const c = (x) => r.cambiate.find((q) => q.id === x);
  check(c('coda').qty === 5 && c('coda').filamentId === 'f' && c('scaffale').eliminato && !r.nuove.length, 'la coda cambia quantità, lo scaffale torna libero');
  check(c('stampata').qty === 2 && c('stampata').status === 'Pronto' && !c('stampata').eliminato && c('stampata').unitPrice === 12, 'quello già stampato resta, con il prezzo nuovo');
  check(c('altra').eliminato && !c('data').eliminato, 'una voce tolta sparisce, quella consegnata no');
  const dopo = righe.map((x) => c(x.id) || x);
  const uguale = O.componi({ righe: dopo.filter(O.valida), testata, ora: '2026-03-02T00:00:00Z', id, linee: [
    { partId: 'A', unitPrice: 12, scaffale: 0, stampa: 5, filamentId: 'f', righe: ['stampata', 'coda'] }, { partId: 'C', righe: ['data'] }] });
  check(!uguale.cambiate.length && !uguale.nuove.length, 'salvare senza cambiare niente non tocca le righe', uguale.cambiate);
}
console.log(`\n${ok} ok, ${ko} no\n`);
process.exit(ko ? 1 : 0);
