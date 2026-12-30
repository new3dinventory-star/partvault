// PartVault Studio — aggiorna il numero di versione in tutti i file in un colpo solo.
// Uso:  npm run bump -- 9.3.17
//
// La versione deve crescere a ogni release: l'Auto-Updater installa solo versioni più nuove
// di quella presente sul PC. Dopo il bump: commit, tag v9.3.17, push del tag.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const next = String(process.argv[2] || '').trim().replace(/^v/i, '');
if (!/^\d+\.\d+\.\d+$/.test(next)) {
  console.error('Uso: npm run bump -- X.Y.Z   (es. npm run bump -- 9.3.17)');
  process.exit(1);
}

const pkgPath = path.join(root, 'package.json');
const current = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
if (current === next) {
  console.log(`La versione è già ${next}.`);
  process.exit(0);
}
const cmp = (a, b) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
};
if (cmp(next, current) < 0) {
  console.error(`La nuova versione (${next}) è più vecchia di quella attuale (${current}): l'Auto-Updater non la installerebbe.`);
  process.exit(1);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cur = esc(current);

// [file, regex, sostituzione, occorrenze minime attese]
const rules = [
  ['package.json', new RegExp(`("version"\\s*:\\s*")${cur}(")`), `$1${next}$2`, 1],
  ['package-lock.json', new RegExp(`("name": "partvault-studio-desktop",\\s*"version": ")${cur}(")`, 'g'), `$1${next}$2`, 2],
  ['src-tauri/Cargo.lock', new RegExp(`(name = "partvault-studio"\\r?\\nversion = ")${cur}(")`), `$1${next}$2`, 1],
  ['src-tauri/tauri.conf.json', new RegExp(`("version"\\s*:\\s*")${cur}(")`), `$1${next}$2`, 1],
  ['src-tauri/Cargo.toml', new RegExp(`^(version\\s*=\\s*")${cur}(")`, 'm'), `$1${next}$2`, 1],
  ['index.html', new RegExp(`\\?v=${cur}(?=["'])`, 'g'), `?v=${next}`, 1],
  ['index.html', new RegExp(`(class="ver-pill">v)${cur}(<)`, 'g'), `$1${next}$2`, 1],
  ['catalogo.html', new RegExp(`\\?v=${cur}(?=["'])`, 'g'), `?v=${next}`, 1],
  ['platform.js', new RegExp(`(const APP_VER = ')${cur}(')`), `$1${next}$2`, 1],
  ['archivio.js', new RegExp(`(version: ')${cur}(',)`), `$1${next}$2`, 1],
  ['sw.js', new RegExp(`(service worker v)${cur}`), `$1${next}`, 1],
  ['sw.js', new RegExp(`(const VERSION = 'pv-studio-)${cur}-app\\d+(')`), `$1${next}-app1$2`, 1],
  ['pwa.js', new RegExp(`^(// PartVault Studio v)${cur}`), `$1${next}`, 0]
];

const contents = new Map();
const problems = [];
for (const [file, re, repl, min] of rules) {
  const abs = path.join(root, file);
  if (!fs.existsSync(abs)) {
    problems.push(`${file}: file mancante`);
    continue;
  }
  const src = contents.has(file) ? contents.get(file) : fs.readFileSync(abs, 'utf8');
  const flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
  const count = (src.match(new RegExp(re.source, flags)) || []).length;
  if (count < min) problems.push(`${file}: versione ${current} non trovata (${re})`);
  contents.set(file, src.replace(re, repl));
}

if (problems.length) {
  console.error('Bump annullato, nessun file modificato:\n  - ' + problems.join('\n  - '));
  process.exit(1);
}
for (const [file, src] of contents) fs.writeFileSync(path.join(root, file), src);
console.log(`Versione aggiornata ${current} → ${next} in: ${[...contents.keys()].join(', ')}`);
console.log(`Prossimi passi:  git commit -am "PartVault ${next}"  &&  git tag -a v${next} -m "Novità..."  &&  git push --follow-tags`);
