// PartVault Studio — prepara la configurazione di release per GitHub Actions.
//
// Scrive src-tauri/tauri.release.conf.json, che il workflow passa a `tauri build --config`.
// - Se nei Secrets ci sono TAURI_SIGNING_PRIVATE_KEY e TAURI_UPDATER_PUBKEY: attiva l'Auto-Updater
//   (pacchetti firmati + latest.json) puntando alle Release di questo repository.
// - Se mancano: build normale senza updater (l'app funziona, ma non si aggiorna da sola).
// - Su un tag vX.Y.Z controlla che la versione nei file coincida con il tag.
//
// Uscite per il workflow (GITHUB_OUTPUT): updater=enabled|disabled, notes=<note di rilascio>.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const outFile = path.join(root, 'src-tauri', 'tauri.release.conf.json');
const env = process.env;

function fail(msg) {
  console.log(`::error::${msg}`);
  process.exit(1);
}
function warn(msg) {
  console.log(`::warning::${msg}`);
}
function setOutput(name, value) {
  if (!env.GITHUB_OUTPUT) {
    console.log(`[output] ${name}=${value}`);
    return;
  }
  const delim = `PV_EOF_${Date.now()}`;
  fs.appendFileSync(env.GITHUB_OUTPUT, `${name}<<${delim}\n${value}\n${delim}\n`);
}

// --- 1) Versione: il tag deve coincidere con i file -----------------------------
const pkgVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const confVersion = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
const cargoMatch = fs.readFileSync(path.join(root, 'src-tauri', 'Cargo.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m);
const cargoVersion = cargoMatch ? cargoMatch[1] : '';

if (pkgVersion !== confVersion || pkgVersion !== cargoVersion) {
  fail(`Versioni non allineate: package.json=${pkgVersion}, tauri.conf.json=${confVersion}, Cargo.toml=${cargoVersion}. Esegui "npm run bump -- X.Y.Z".`);
}

const isTag = env.GITHUB_REF_TYPE === 'tag' || String(env.GITHUB_REF || '').startsWith('refs/tags/');
const tagName = isTag ? String(env.GITHUB_REF_NAME || '').trim() : '';
if (isTag) {
  const tagVersion = tagName.replace(/^v/i, '');
  if (tagVersion !== pkgVersion) {
    fail(`Il tag ${tagName} non corrisponde alla versione dell'app (${pkgVersion}). Esegui "npm run bump -- ${tagVersion}", fai commit e ricrea il tag.`);
  }
}

// --- 2) Updater: chiave pubblica e chiave privata ------------------------------
const pubkey = String(env.TAURI_UPDATER_PUBKEY || '').trim();
const hasPrivate = String(env.TAURI_SIGNING_PRIVATE_KEY || '').trim().length > 0;
const repo = String(env.GITHUB_REPOSITORY || '').trim();

function decodeKey(b64) {
  try {
    return Buffer.from(b64, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

let updaterEnabled = false;
if (pubkey && hasPrivate && repo) {
  const decoded = decodeKey(pubkey);
  if (/secret key/i.test(decoded)) {
    fail('Il Secret TAURI_UPDATER_PUBKEY contiene la chiave PRIVATA. Incolla lì il contenuto del file .key.pub e cambia subito la chiave privata, generandone una nuova.');
  }
  if (!/^untrusted comment: minisign public key/i.test(decoded)) {
    fail('Il Secret TAURI_UPDATER_PUBKEY non sembra una chiave pubblica Tauri: copia l\'intero contenuto del file .key.pub (una sola riga).');
  }
  updaterEnabled = true;
} else if (pubkey || hasPrivate) {
  fail('Auto-Updater configurato a metà: servono sia TAURI_SIGNING_PRIVATE_KEY sia TAURI_UPDATER_PUBKEY nei Secrets del repository.');
} else {
  warn('Auto-Updater non attivo: aggiungi i Secrets TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD e TAURI_UPDATER_PUBKEY (vedi README → Auto-Updater). La build prosegue senza aggiornamenti automatici.');
}

const conf = updaterEnabled
  ? {
      bundle: { createUpdaterArtifacts: true },
      plugins: {
        updater: {
          pubkey,
          endpoints: [`https://github.com/${repo}/releases/latest/download/latest.json`],
          // La firma contiene la versione: rifiuta pacchetti vecchi spacciati per nuovi
          requireSignedVersion: true
        }
      }
    }
  : {};
fs.writeFileSync(outFile, JSON.stringify(conf, null, 2) + '\n');
console.log(`[release-config] ${path.relative(root, outFile)} scritto — Auto-Updater ${updaterEnabled ? 'ATTIVO' : 'non attivo'} (versione ${pkgVersion})`);
setOutput('updater', updaterEnabled ? 'enabled' : 'disabled');

// --- 3) Note di rilascio: messaggio del tag annotato, se presente ---------------
let notes = '';
if (isTag && tagName) {
  try {
    execFileSync('git', ['fetch', '--force', '--quiet', 'origin', `refs/tags/${tagName}:refs/tags/${tagName}`], { stdio: 'ignore' });
  } catch {
    /* il tag potrebbe già essere presente */
  }
  try {
    const quiet = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    const type = execFileSync('git', ['cat-file', '-t', tagName], quiet).trim();
    if (type === 'tag') {
      notes = execFileSync('git', ['tag', '-l', '--format=%(contents)', tagName], quiet)
        .replace(/-----BEGIN PGP SIGNATURE-----[\s\S]*$/, '')
        .trim();
    }
  } catch {
    /* nessuna nota */
  }
}
if (!notes) notes = `PartVault Studio Desktop ${pkgVersion}: installer nativi Windows e macOS con monitoraggio live Bambu Lab LAN.`;
setOutput('notes', notes);
