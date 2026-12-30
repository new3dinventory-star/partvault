// Copia apps_script_bridge.gs dentro drive_sync.js: è il testo del pulsante "Copia script" in Impostazioni.
// Uso: npm run embed-bridge   (con --check controlla soltanto, come fa npm test)
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const gs = fs.readFileSync(path.join(root, 'apps_script_bridge.gs'), 'utf8');
const file = path.join(root, 'drive_sync.js');
const src = fs.readFileSync(file, 'utf8');
const riga = /^( {2}const APPS_SCRIPT_TEMPLATE = )".*";$/m;
if (!riga.test(src)) throw new Error('APPS_SCRIPT_TEMPLATE non trovato in drive_sync.js');
const nuovo = src.replace(riga, (_, prima) => prima + JSON.stringify(gs) + ';');
if (process.argv.includes('--check')) {
  if (nuovo !== src) { console.error('drive_sync.js contiene uno script Bridge vecchio: esegui npm run embed-bridge'); process.exit(1); }
  console.log('Script Bridge allineato.');
} else {
  fs.writeFileSync(file, nuovo);
  console.log('Script Bridge copiato in drive_sync.js');
}
