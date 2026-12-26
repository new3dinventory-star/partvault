#!/usr/bin/env node
/* Prove dei pezzi su misura (senza browser):  node tests/ricette.test.js  */
'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
process.removeAllListeners('warning');
process.on('warning', () => { /* il motore è un modulo ES dentro un progetto CommonJS */ });
const R = require('../pezzi_ricette.js');
let n = 0;
const t = (nome, fn) => { try { fn(); n++; console.log('  ✓ ' + nome); } catch (e) { console.log('  ✗ ' + nome + '\n    ' + String(e.message).split('\n').slice(0, 6).join('\n    ')); process.exitCode = 1; } };
const quasi = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ''} ${a} invece di ${b}`);

// Dove una riga orizzontale all'altezza z attraversa la sezione (sul disegno z va verso l'alto)
function tagli(s, z) {
  const xs = [];
  for (const p of s.sezione) for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const [za, zb] = [-a[1], -b[1]];
    if ((za <= z) !== (zb <= z)) xs.push(a[0] + (b[0] - a[0]) * (z - za) / (zb - za));
  }
  return xs.sort((x, y) => x - y);
}
const foroA = (s, z) => { const x = tagli(s, z); const d = x.filter((q) => q > 0)[0]; const sx = x.filter((q) => q < 0).pop(); return d - sx; };
const fuoriA = (s, z) => { const x = tagli(s, z); return x[x.length - 1] - x[0]; };
// Ogni spigolo del file deve comparire due volte, una per verso
function stagno(s) {
  const m = new Map();
  for (let i = 0; i < s.triangoli.length; i += 3) for (let k = 0; k < 3; k++) { const a = s.triangoli[i + k]; const b = s.triangoli[i + (k + 1) % 3]; m.set(a + ',' + b, (m.get(a + ',' + b) || 0) + 1); }
  for (const [k, v] of m) { const [a, b] = k.split(','); if (v !== 1 || m.get(b + ',' + a) !== 1) return false; }
  return true;
}

(async () => {
  const { default: Module } = await import(pathToFileURL(path.join(__dirname, '..', 'cad', 'manifold.js')).href);
  const w = await Module();
  w.setup();
  const fai = (id, v) => R.costruisci(w, id, v);

  console.log('\nMisure');
  t('boccola: il foro prende il gioco del perno, l\'esterno quello della sede', () => {
    const s = fai('boccola', { perno: 20, pernoG: 's', sede: 25, sedeG: 'p', lunghezza: 30, flangia: 34, spFlangia: 3 });
    quasi(foroA(s, 15), 20.3, 0.02, 'foro');
    quasi(fuoriA(s, 15), 24.85, 0.02, 'esterno');
    quasi(fuoriA(s, 1.5), 34, 0.02, 'flangia');
    assert.deepEqual(s.ingombro, [34, 34, 30]);
  });
  t('boccola senza flangia: volume uguale a quello calcolato a mano', () => {
    const s = fai('boccola', { conFlangia: 'no', perno: 20, pernoG: 'f', sede: 30, sedeG: 'f', lunghezza: 40 });
    const pieno = Math.PI / 4 * (900 - 400) * 40;
    quasi(s.volume, pieno, pieno * 0.012);
  });
  t('distanziale con testa cilindrica, svasata e dado', () => {
    const c = fai('distanziale', { vite: 8, viteG: 'l', esterno: 24, spessore: 12, incasso: 'cilindrica', testa: 14, profondo: 5 });
    quasi(foroA(c, 3), 8.5, 0.02); quasi(foroA(c, 9), 14.4, 0.02); quasi(foroA(c, 7.5), 14.4, 0.02);
    const s = fai('distanziale', { vite: 6, viteG: 'l', esterno: 24, spessore: 8, incasso: 'svasata', testa: 12 });
    quasi(foroA(s, 7.99), 12.4, 0.1); quasi(foroA(s, 2), 6.5, 0.02);
    const d = fai('distanziale', { vite: 10, viteG: 'l', esterno: 30, spessore: 14, incasso: 'dado', chiave: 17, profondo: 8 });
    quasi(d.ingombro[2], 14, 0.01);
    const sotto = tagli(d, 10);
    assert.ok(sotto.length === 4, 'incasso del dado aperto in alto');
  });
  t('puleggia: gola, sede del cuscinetto centrata, spallamento', () => {
    const s = fai('puleggia', {});
    quasi(fuoriA(s, 12), 90 - 18, 0.1, 'fondo gola');
    quasi(fuoriA(s, 0.7), 90, 0.05, 'esterno');
    quasi(foroA(s, 12), 40.15, 0.03, 'sede');
    quasi(foroA(s, 23.5), 40.15, 0.03, 'il cuscinetto entra da sopra');
    quasi(foroA(s, 5.9), 40 - 40 * 0.14, 0.05, 'spallamento sotto il cuscinetto');
    assert.equal(s.buchi, 7, 'foro centrale e sei fori');
  });
  t('puleggia con due cuscinetti: sedi da tutti e due i lati, spallamento in mezzo', () => {
    const s = fai('puleggia', { quanti: '2', sigla: '6001', larghezza: 26 });
    quasi(foroA(s, 2), 28.15, 0.03); quasi(foroA(s, 24), 28.15, 0.03); quasi(foroA(s, 13), 28 - 28 * 0.14, 0.05);
  });
  t('tappo: entra nel tubo, le alette sono un filo più larghe', () => {
    const s = fai('tappo', { a: 60, b: 40, parete: 2, tenuta: '0.4' });
    let max = 0;
    for (let z = 4.05; z < 21.9; z += 0.05) max = Math.max(max, fuoriA(s, z));
    quasi(max, 56.4, 0.06, 'aletta');
    quasi(fuoriA(s, 21.8), 55.2, 0.03, 'corpo in punta');
    assert.deepEqual(s.ingombro, [60, 40, 22]);
    assert.equal(s.corpi, 1);
  });
  t('tappo tondo con foro', () => {
    const s = fai('tappo', { forma: 'tondo', a: 48, parete: 3, foro: 10 });
    quasi(foroA(s, 2), 10.4, 0.02);
    assert.deepEqual(s.ingombro.slice(0, 2), [48, 48]);
    assert.equal(s.buchi, 1);
  });
  t('paracolpo: la testa della vite resta sotto', () => {
    const s = fai('paracolpo', { esterno: 40, altezza: 22, vite: 8, viteG: 'l', testa: 16, sotto: 6 });
    quasi(foroA(s, 3), 8.5, 0.02); quasi(foroA(s, 12), 17, 0.02);
  });
  t('pomello: cieco o passante', () => {
    const c = fai('pomello', {});
    const p = fai('pomello', { passante: 'si' });
    assert.equal(c.buchi, 0); assert.equal(p.buchi, 1);
    quasi(foroA(c, 8), 8.5, 0.05);
    assert.ok(c.sopra.length === 1 && c.sopra[0].length > 50);
  });

  console.log('\nControlli');
  const err = (id, v) => R.controlla(id, v).errori.map((e) => e.k);
  t('misure impossibili: dice quale e non costruisce', () => {
    assert.deepEqual(err('boccola', { perno: 24, sede: 25 }), ['sede']);
    assert.deepEqual(err('boccola', { flangia: 20 }), ['flangia']);
    assert.deepEqual(err('distanziale', { esterno: 11 }), ['esterno']);
    assert.deepEqual(err('puleggia', { larghezza: 8, sigla: '608' }), ['larghezza']);
    assert.ok(err('puleggia', { esterno: 50 }).includes('esterno'));
    assert.deepEqual(err('tappo', { a: 12, b: 10, raggio: 1 }), ['parete']);
    assert.deepEqual(err('paracolpo', { testa: 38 }), ['testa']);
    assert.deepEqual(err('pomello', { esterno: 20, dado: '12' }), ['esterno']);
    assert.equal(fai('boccola', { perno: 24, sede: 25 }).ok, false);
  });
  t('campi vuoti, fuori scala o con la virgola', () => {
    assert.deepEqual(err('boccola', { perno: '' }), ['perno']);
    assert.deepEqual(err('boccola', { perno: 999 }), ['perno']);
    assert.equal(R.controlla('boccola', { perno: '20,5' }).v.perno, 20.5);
    assert.deepEqual(err('boccola', { conFlangia: 'no', flangia: '' }), [], 'un campo nascosto non blocca');
  });

  console.log('\nFile');
  t('.stl binario con la lunghezza giusta', () => {
    const s = fai('distanziale', {});
    const b = R.stl(s);
    assert.equal(b.byteLength, 84 + s.triangoli.length / 3 * 50);
  });
  t('.3mf: vertici, triangoli e caratteri speciali nel nome', () => {
    const s = fai('distanziale', {});
    const f = R.voci3mf(s, 'A & B <"x">', 'prova');
    const m = f['3D/3dmodel.model'];
    assert.equal((m.match(/<vertex /g) || []).length, s.vertici.length / 3);
    assert.equal((m.match(/<triangle /g) || []).length, s.triangoli.length / 3);
    assert.ok(m.includes('A &amp; B &lt;&quot;x&quot;&gt;') && m.includes('unit="millimeter"'));
  });
  t('descrizione e differenze a parole', () => {
    const v = R.controlla('boccola', {}).v;
    assert.match(R.descrivi('boccola', v), /^Ø del perno 20 \(scorrevole\), Ø della sede 25 \(preciso\)/);
    assert.equal(R.differenze('boccola', v, Object.assign({}, v, { perno: 20.4, sedeG: 'f' })), 'Ø del perno 20 → 20,4, Ø della sede 25 preciso → 25 forzato');
  });
  t('stima: più pieno pesa di più, mai più del volume', () => {
    const s = fai('puleggia', {});
    const a = R.stima(s, { materiale: 'PETG', riempimento: 15 });
    const b = R.stima(s, { materiale: 'PETG', riempimento: 100 });
    assert.ok(a.grammi < b.grammi && a.minuti < b.minuti);
    quasi(b.grammi, s.volume / 1000 * 1.27, 0.1);
  });

  console.log('\nA caso');
  // Sempre gli stessi numeri a caso, così un errore si può rifare
  let seme = 7;
  const caso = () => { seme = (seme * 1103515245 + 12345) & 0x7fffffff; return seme / 0x7fffffff; };
  for (const r of R.RICETTE) {
    t(`${r.nome}: 80 combinazioni di misure, sempre un pezzo solo e stagno`, () => {
      let fatti = 0;
      for (let i = 0; i < 6000 && fatti < 80; i++) {
        const v = {};
        for (const c of r.campi) {
          if (c.tipo === 'scelta') v[c.k] = c.voci[Math.floor(caso() * c.voci.length)][0];
          else if (c.tipo === 'num') v[c.k] = Math.floor(caso() * (c.max + 1));
          else v[c.k] = Math.round((c.min + Math.pow(caso(), 1.6) * (Math.min(c.max, c.def ? c.def * 3 : c.max) - c.min)) * 10) / 10;
          if (c.gioco) v[c.gioco] = R.GIOCHI[Math.floor(caso() * 4)][0];
        }
        if (R.controlla(r.id, v).errori.length) continue;
        fatti++;
        const s = fai(r.id, v);
        assert.ok(s.ok && s.corpi === 1 && s.volume > 0 && stagno(s), `corpi ${s.corpi}, stagno ${stagno(s)}: ${JSON.stringify(v)}`);
        assert.ok(s.quote.every((q) => q.da.concat(q.a).every(Number.isFinite)), 'quote ' + JSON.stringify(v));
      }
      assert.ok(fatti >= 60, `solo ${fatti} combinazioni valide`);
    });
  }
  console.log(`\n${n} prove superate`);
})();
