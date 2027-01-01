'use strict';
/* PartVault Studio — i file dell'app si trovano l'un l'altro: ogni nome preso da PVInterno esiste e arriva in tempo. */
const fs = require('fs');
const path = require('path');
const espree = require('espree');

const ROOT = path.join(__dirname, '..');
const leggi = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let ok = 0;
const errori = [];
const check = (c, t, d = []) => { if (c) { ok++; console.log('  ✓ ' + t); } else { errori.push(t); console.log('  ✗ ' + t + '\n      ' + d.slice(0, 12).join('\n      ')); } };

const script = [...leggi('index.html').matchAll(/<script(?: defer)? src="([\w.]+\.js)\?v=([\d.]+)"/g)];
// i file del sito di chi usa l'app non stanno nell'archivio: possono mancare
const DEL_SITO = ['team_config.js', 'catalogo_config.js'].filter((f) => !fs.existsSync(path.join(ROOT, f)));
const file = script.map((m) => m[1]).filter((f) => !DEL_SITO.includes(f));
const interni = file.filter((f) => /window\.PVInterno/.test(leggi(f)));
const cammina = (n, fai, padre) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach((x) => cammina(x, fai, padre)); return; } if (n.type) fai(n, padre); for (const k in n) if (k !== 'loc') cammina(n[k], fai, n.type ? n : padre); };

const offre = new Map(); // nome -> file
const prende = [];
const usa = [];
for (const f of interni) {
  const ast = espree.parse(leggi(f), { ecmaVersion: 2024, loc: true });
  const scritture = new Set();
  cammina(ast, (n) => {
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Object' && /^(assign|defineProperties)$/.test(n.callee.property.name) && n.arguments[0].name === 'A') {
      for (const p of n.arguments[1].properties) { if (offre.has(p.key.name)) errori.push(`${p.key.name} offerto due volte`); offre.set(p.key.name, f); }
    }
    if (n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern' && n.init && n.init.name === 'A') n.id.properties.forEach((p) => prende.push([f, p.key.name, n.loc.start.line]));
    if (n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier' && n.object.name === 'A') { usa.push([f, n.property.name, n.loc.start.line]); scritture.add(n.property.name); }
  });
}
console.log('File dell\'app');
check(interni.length >= 12 && file[file.indexOf('app.js') - 1] === 'impostazioni_vista.js', `${interni.length} file, app.js per ultimo`);
check(new Set(script.map((m) => m[2])).size === 1, 'tutti con la stessa versione');
const mancanti = [...prende, ...usa].filter(([, n]) => !offre.has(n)).map(([f, n, l]) => `${f}:${l} usa ${n}, che nessuno offre`);
check(!mancanti.length, `${prende.length + usa.length} nomi usati tra un file e l'altro, tutti presenti`, mancanti);
const tardi = prende.filter(([f, n]) => offre.has(n) && file.indexOf(offre.get(n)) >= file.indexOf(f)).map(([f, n, l]) => `${f}:${l} prende ${n} da ${offre.get(n)}, caricato dopo`);
check(!tardi.length, 'chi prende un nome in cima lo prende da un file già caricato', tardi);
const usati = new Set([...prende, ...usa].map(([, n]) => n));
const inutili = [...offre].filter(([n]) => !usati.has(n)).map(([n, f]) => `${f} offre ${n}, che nessuno usa`);
check(!inutili.length, 'niente nomi offerti a vuoto', inutili);
const sw = leggi('sw.js');
const fuori = file.filter((f) => !sw.includes(`'./${f}'`));
check(!fuori.length, 'il service worker li tiene tutti per l\'uso senza rete', fuori);
// Senza defer si scaricano uno alla volta (il browser non li cerca in anticipo, per via della CSP scritta nella pagina):
// con una rete lenta la prima apertura passa da 5 a 14 secondi
const inFila = ['index.html', 'catalogo.html'].flatMap((f) => [...leggi(f).matchAll(/<script(?![^>]*\bdefer\b)[^>]*src="([^"]+)"/g)].map((m) => `${f}: ${m[1]}`));
check(!inFila.length, 'gli script si scaricano insieme (defer)', inFila);
// Un passo come step="10" fa rifiutare 135: se il campo è nascosto, "Salva" si ferma senza dire niente (successo fino alla 11.4.0)
const passi = [...leggi('index.html').matchAll(/<input\b[^>]*type="number"[^>]*>/g)].map((x) => [(/id="([^"]+)"/.exec(x[0]) || [])[1], (/step="([^"]+)"/.exec(x[0]) || [])[1]]).filter(([, s]) => s && s !== 'any' && s !== '1').map(([i, s]) => `${i}: step="${s}"`);
check(!passi.length, 'nessun campo numerico rifiuta un numero giusto', passi);
const LIMITE = 3000;
const lunghi = interni.map((f) => [f, leggi(f).split('\n').length]).filter(([, n]) => n > LIMITE).map(([f, n]) => `${f}: ${n} righe`);
check(!lunghi.length, `nessun file sopra le ${LIMITE} righe`, lunghi);
console.log(`\n${ok}/${ok + errori.length} prove superate`);
process.exit(errori.length ? 1 : 0);
