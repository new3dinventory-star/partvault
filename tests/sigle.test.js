// Sigle di bobine e ordini: uniche, leggibili, uguali su due dispositivi che correggono lo stesso doppione.
const S = require('../sigle.js');
let ok = 0, ko = 0;
const check = (c, t) => { if (c) { ok++; console.log('  ok  ' + t); } else { ko++; console.log('  NO  ' + t); } };

console.log('\n1. Come sono fatte');
{
  const usate = [];
  for (let i = 0; i < 1500; i++) usate.push(S.nuova(usate));
  check(new Set(usate).size === 1500, '1500 sigle, tutte diverse');
  check(usate.every((s) => /^[ACDEFHJKMNPRTVWXY][ACDEFHJKMNPRTVWXY3479]{3,4}$/.test(s) && /\d/.test(s)), 'cominciano con una lettera, hanno una cifra e nessun carattere ambiguo');
  let vicine = 0;
  for (let i = 0; i < usate.length; i++) for (let k = 0; k < i; k++) if (usate[i].length === usate[k].length && S.diversi(usate[i], usate[k]) < 2) vicine++;
  check(vicine === 0, 'sbagliando un carattere non si finisce mai su un\'altra');
  check(usate.filter((s) => s.length === 4).length > 700, `restano di 4 caratteri finché c'è posto (${usate.filter((s) => s.length === 4).length} su 1500)`);
}

console.log('\n2. Mai due volte la stessa');
{
  const bobine = [{ id: 'a', code: 'K7M3', deleted: true }, { id: 'b', code: 'BAM-PLA-ROS' }];
  let tocca = false;
  for (let i = 0; i < 3000; i++) if (S.diversi(S.bobina(bobine).padEnd(4).slice(0, 4), 'K7M3') < 2) tocca = true;
  check(!tocca, 'la sigla di una bobina eliminata non torna, nemmeno simile');
  check(/^ORD-[A-Z0-9]{4}$/.test(S.ordine([{ orderRef: 'ORD-K7M3' }, { orderRef: 'Rossi 12' }])), 'gli ordini hanno ORD- davanti');
  check(S.occupata(' bam-pla-ros ', bobine) === bobine[1] && !S.occupata('BAM-PLA-ROS', bobine, 'b') && !S.occupata('K7M3', bobine), 'un codice scritto a mano già usato si riconosce, anche in minuscolo');
}

console.log('\n3. I doppioni di prima');
{
  const f = (id, code, giorno, x) => Object.assign({ id, code, createdAt: `2026-01-${giorno}T10:00:00Z`, updatedAt: `2026-01-${giorno}T10:00:00Z` }, x);
  const lista = [f('rosa', 'BAM-PLA-ROS', '09'), f('rosso', 'BAM-PLA-ROS', '02'), f('nero', 'BAM-PLA-NER', '03'), f('via', 'BAM-PLA-ROS', '01', { deleted: true })];
  const r = S.separaDoppioni(lista, '2026-02-01T00:00:00Z');
  const di = (l, id) => l.find((x) => x.id === id);
  check(r.cambiate.length === 1 && r.cambiate[0].id === 'rosa', 'il codice resta alla bobina più vecchia, cambia l\'altra');
  check(di(r.bobine, 'rosa').codicePrima === 'BAM-PLA-ROS' && di(r.bobine, 'rosso') === lista[1] && di(r.bobine, 'nero') === lista[2], 'chi ha cambiato ricorda il codice vecchio, le altre non si toccano');
  const altrove = S.separaDoppioni([lista[2], lista[1], lista[0], lista[3]], '2026-02-02T00:00:00Z');
  check(di(altrove.bobine, 'rosa').code === di(r.bobine, 'rosa').code, 'un altro dispositivo sceglie la stessa sigla');
  const dopo = S.separaDoppioni(r.bobine);
  check(!dopo.cambiate.length && dopo.bobine === r.bobine, 'la seconda volta non cambia più niente');
  check(S.separaDoppioni([f('x', '', '01'), f('y', undefined, '02')]).cambiate.length === 2, 'una bobina senza codice ne riceve uno');
}
console.log(`\n${ok} ok, ${ko} no\n`);
process.exit(ko ? 1 : 0);
