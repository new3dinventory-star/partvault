'use strict';
/* PartVault Studio — lo script Google: password del team, chiavi dei dispositivi, vecchio PIN. */
const crypto = require('crypto');
const { creaBridge, SECRET } = require('./bridge_vero.js');

let ok = 0;
let ko = 0;
const check = (c, t) => { if (c) ok++; else ko++; console.log(`  ${c ? '✓' : '✗'} ${t}`); };
const chiave = (t) => crypto.createHash('sha256').update(t).digest('hex'); // al posto di PBKDF2: allo script basta che siano 64 cifre
const GIUSTA = chiave('giusta');
const K = chiave;

console.log('Password del team');
{
  const b = creaBridge();
  check(b.chiama({ action: 'signIn', authKey: GIUSTA }).noTeamPassword === true, 'senza password del team non si entra');
  const reg = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC <b>Officina</b>' });
  check(/^pvd1\.[a-f0-9]{12}\.[a-f0-9]{64}$/.test(reg.secret), 'chi ha la SECRET_KEY riceve una chiave sua');
  check(b.chiama({ action: 'ping', secret: reg.secret }).teamPasswordSet === false, 'la chiave del dispositivo vale per le chiamate normali');
  check(b.chiama({ action: 'registerDevice', secret: reg.secret }).secret === reg.secret && b.dispositivi().length === 1, 'registrarsi due volte non crea doppioni');
  check(b.chiama({ action: 'setTeamPassword', newAuthKey: GIUSTA }).badSecret === true, 'la password non si crea senza chiave');
  check(b.chiama({ action: 'setTeamPassword', secret: reg.secret, newAuthKey: GIUSTA }).ok, 'la prima password la crea un dispositivo collegato');
  check(![...b.props.values()].join().includes(GIUSTA) && !JSON.stringify([...b.props.values()]).includes(reg.secret.split('.')[2]), 'nelle proprietà dello script ci sono solo impronte');
  const nuovo = b.chiama({ action: 'signIn', authKey: GIUSTA, deviceName: 'Tablet' });
  check(nuovo.ok && nuovo.secret !== SECRET && nuovo.secret !== reg.secret, 'un dispositivo nuovo riceve una chiave diversa, mai la SECRET_KEY');
  const l = b.chiama({ action: 'listDevices', secret: nuovo.secret });
  check(l.devices.length === 2 && l.devices.some((d) => d.name === 'PC b Officina /b') && l.devices.find((d) => d.id === l.currentId).name === 'Tablet', `elenco con i nomi (${l.devices.map((d) => d.name).join(', ')})`);
  check(!JSON.stringify(l).includes(reg.secret.split('.')[2]), 'l\'elenco non contiene chiavi');

  console.log('Scollegare');
  const idTab = l.currentId;
  check(b.chiama({ action: 'revokeDevices', secret: reg.secret, ids: [idTab] }).wrongPassword === true && b.dispositivi().length === 2, 'senza password non si scollega nessuno');
  check(b.chiama({ action: 'revokeDevices', secret: reg.secret, ids: [idTab], authKey: GIUSTA }).revoked === 1, 'con la password sì');
  const fuori = b.chiama({ action: 'readCatalog', secret: nuovo.secret });
  check(!fuori.ok && fuori.revoked === true, 'il dispositivo scollegato non legge più niente');
  check(b.chiama({ action: 'ping', secret: reg.secret }).ok, 'gli altri continuano');
  const x = b.chiama({ action: 'signIn', authKey: GIUSTA, deviceName: 'Tablet' });
  const cambio = b.chiama({ action: 'setTeamPassword', secret: reg.secret, authKey: GIUSTA, newAuthKey: chiave('nuova'), revokeOthers: true });
  check(cambio.ok && cambio.revoked === 1 && b.chiama({ action: 'ping', secret: x.secret }).revoked, 'cambio password con "scollega gli altri"');
  check(b.chiama({ action: 'signIn', authKey: GIUSTA }).wrongPassword && b.chiama({ action: 'signIn', authKey: chiave('nuova') }).ok, 'vale solo la password nuova');
  check(b.chiama({ action: 'setTeamPassword', secret: reg.secret, newAuthKey: chiave('altra') }).wrongPassword === true, 'per cambiarla serve quella attuale');
  b.cambiaSecret('un-altra-chiave');
  check(b.chiama({ action: 'ping', secret: reg.secret }).ok && b.chiama({ action: 'ping', secret: SECRET }).badSecret, 'cambiata la SECRET_KEY, i dispositivi collegati continuano e la vecchia non vale più');
  check(b.chiama({ action: 'setTeamPassword', secret: 'un-altra-chiave', newAuthKey: chiave('recuperata') }).ok, 'password dimenticata: con la SECRET_KEY se ne mette una nuova');
  b.esegui('azzeraPasswordTeam');
  check(b.chiama({ action: 'ping', secret: reg.secret }).teamPasswordSet === false, 'azzeraPasswordTeam() dall\'editor');
  b.esegui('scollegaTuttiIDispositivi');
  check(b.dispositivi().length === 0, 'scollegaTuttiIDispositivi() dall\'editor');
}

console.log('Tentativi');
{
  const b = creaBridge();
  const d = b.chiama({ action: 'registerDevice', secret: SECRET }).secret;
  b.chiama({ action: 'setTeamPassword', secret: d, newAuthKey: GIUSTA });
  let r;
  for (let i = 0; i < 8; i++) r = b.chiama({ action: 'signIn', authKey: chiave('no' + i) });
  check(r.locked && b.chiama({ action: 'signIn', authKey: GIUSTA }).locked, 'dopo 8 errori si aspetta 15 minuti, anche con la password giusta');
  check(b.chiama({ action: 'signIn', authKey: GIUSTA, secret: d }).ok, 'chi è già collegato non resta fuori per colpa di altri');
  check(b.chiama({ action: 'signIn', authKey: GIUSTA, folderId: 'altra_cartella_qualsiasi' }).error.includes('non autorizzata'), 'un\'altra cartella viene rifiutata');
  for (let i = 0; i < 70; i++) b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'D' + i });
  check(b.dispositivi().length <= 60, `non più di 60 dispositivi (${b.dispositivi().length})`);
}

console.log('Dal PIN alla password');
{
  const b = creaBridge();
  const PIN = chiave('482915');
  b.scriviCatalogo({ parts: [{ id: 'A' }], studioSecurity: { pinHash: PIN, updatedAt: '2026-01-01T00:00:00.000Z' } });
  const v = b.chiama({ action: 'unlockWithPin', pinHash: PIN });
  check(v.ok && v.secret.startsWith('pvd1.'), 'un\'app 9.7 entra ancora col PIN, ma riceve una chiave sua e non la SECRET_KEY');
  check(b.chiama({ action: 'readCatalog', secret: v.secret }).catalog.studioSecurity.pinHash === PIN, 'senza password del team il PIN resta com\'era');
  b.chiama({ action: 'setTeamPassword', secret: v.secret, newAuthKey: GIUSTA });
  check(!b.chiama({ action: 'unlockWithPin', pinHash: PIN }).ok, 'creata la password, il PIN non apre più');
  check(!JSON.stringify(b.catalogo()).includes(PIN), 'e sparisce subito dal file su Drive');
  const letto = b.chiama({ action: 'readCatalog', secret: v.secret }).catalog;
  check(letto.studioSecurity.pinHash === '' && letto.studioSecurity.v === 2 && !!letto.studioSecurity.passwordAt, 'il catalogo dice solo da quando c\'è la password');
  b.chiama({ action: 'writeCatalog', secret: v.secret, catalog: { parts: [], studioSecurity: { pinHash: PIN, updatedAt: '2027-01-01T00:00:00.000Z' } } });
  check(!JSON.stringify(b.catalogo()).includes(PIN), 'non ci torna nemmeno se lo riscrive un\'app vecchia');
}

// ---------- 11.0.0 ----------
const team = () => {
  const b = creaBridge();
  const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
  b.chiama({ action: 'setTeamPassword', secret: capo, newAuthKey: GIUSTA });
  const altro = b.chiama({ action: 'signIn', authKey: GIUSTA, deviceName: 'Tablet' }).secret;
  return { b, capo, altro, id: (s) => s.split('.')[1] };
};
const pezzo = (id, x = {}) => Object.assign({ id, name: 'Boccola', brand: 'Panatta', model: 'Monolith', updatedAt: '2026-12-01T10:00:00.000Z' }, x);
const carica = (b, secret, id, nome, testo = 'dati ' + nome) => b.chiama({ action: 'uploadFile', secret, brandFolder: 'Panatta', modelFolder: 'Monolith', projectFolder: id + '_Boccola', name: nome, mime: 'text/plain', base64: Buffer.from(testo).toString('base64'), meta: { partId: id, itemId: nome } }).fileId;

console.log('Progetti eliminati');
{
  const { b, capo } = team();
  carica(b, capo, 'PAN-1', 'a.stl'); carica(b, capo, 'PAN-1', 'foto.jpg'); carica(b, capo, 'PAN-1_BIS', 'b.stl');
  b.scriviCatalogo({ parts: [pezzo('PAN-1', { price: 12 }), pezzo('PAN-1_BIS')] });
  const r = b.chiama({ action: 'deleteFiles', secret: capo, files: [], deletedPartIds: ['PAN-1'], operatore: 'Marco' });
  check(r.ok && r.archiviati.length === 1 && b.cestino().length === 0, 'eliminare sposta, non butta');
  const dove = b.percorsi().filter((x) => x.startsWith('Progetti eliminati/'));
  check(dove.length === 3 && dove.every((x) => /^Progetti eliminati\/PAN-1_Boccola \(\d{4}-\d\d-\d\d \d\d\.\d\d\)\//.test(x)) && dove.some((x) => x.endsWith('scheda.json')), `la cartella intera, con la scheda (${dove.join(', ')})`);
  check(b.percorsi().includes('Progetti/Panatta/Monolith/PAN-1_BIS_Boccola/b.stl'), 'un codice che comincia uguale non viene toccato');
  check(b.chiama({ action: 'deleteFiles', secret: capo, files: [], deletedPartIds: ['PAN-1'] }).archiviati.length === 0, 'ripetere la stessa eliminazione non crea doppioni');
  const l = b.chiama({ action: 'listArchive', secret: capo }).progetti;
  check(l.length === 1 && l[0].id === 'PAN-1' && l[0].chi === 'Marco' && l[0].file === 2 && !!l[0].quando, 'l\'elenco dice cosa, chi e quando');
  const g = b.chiama({ action: 'restoreArchived', secret: capo, archiveId: l[0].archiveId, brandFolder: 'Panatta', modelFolder: 'Monolith', projectFolder: 'PAN-1_Boccola' });
  check(g.ok && g.scheda.price === 12 && b.percorsi().includes('Progetti/Panatta/Monolith/PAN-1_Boccola/a.stl') && b.chiama({ action: 'listArchive', secret: capo }).progetti.length === 0, 'ripristinare rimette cartella e scheda');

  // file singoli
  const f1 = carica(b, capo, 'PAN-1', 'c.stl', 'prima versione');
  carica(b, capo, 'PAN-1', 'c.stl', 'seconda versione più lunga');
  check(b.percorsi().includes('Progetti eliminati/File tolti dai progetti/PAN-1_Boccola/c.stl') && b.chiama({ action: 'downloadFile', secret: capo, fileId: f1 }).ok, 'un file sostituito resta in archivio');
  carica(b, capo, 'PAN-1', 'c.stl', 'seconda versione più lunga');
  check(b.percorsi().filter((x) => x.endsWith('c.stl')).length === 2, 'ma lo stesso file ricaricato uguale non fa doppioni');
  const f2 = carica(b, capo, 'PAN-1', 'd.pdf');
  b.chiama({ action: 'deleteFiles', secret: capo, files: [{ fileId: f2, name: 'd.pdf', projectFolder: 'PAN-1_Boccola' }], deletedPartIds: [] });
  check(b.percorsi().includes('Progetti eliminati/File tolti dai progetti/PAN-1_Boccola/d.pdf'), 'un file tolto dalla scheda pure');
  const copia = b.chiama({ action: 'uploadFile', secret: capo, brandFolder: 'Copie di sicurezza', subfolder: 'File', name: 'PartVault_Copia_1.json', base64: 'e30=' }).fileId;
  b.chiama({ action: 'deleteFiles', secret: capo, files: [{ fileId: copia }], deletedPartIds: [] });
  check(b.cestino().includes('PartVault_Copia_1.json'), 'le copie automatiche vecchie vanno nel cestino come prima');

  // cambio di codice con un file che sta solo su Drive
  const solo = b.chiama({ action: 'listProjectFiles', secret: capo, brandFolder: 'Panatta', modelFolder: 'Monolith', projectFolder: 'PAN-1_Boccola' }).files.find((f) => f.name === 'a.stl').fileId;
  b.chiama({ action: 'deleteFiles', secret: capo, files: [], deletedPartIds: ['PAN-1'], tieni: [solo], spostati: [{ da: 'PAN-1', a: { brandFolder: 'Matrix', modelFolder: 'Ultra', projectFolder: 'MAT-1_Boccola' } }] });
  check(b.percorsi().includes('Progetti/Matrix/Ultra/MAT-1_Boccola/a.stl') && b.chiama({ action: 'listArchive', secret: capo }).progetti.length === 0, 'cambiando codice i file ancora in uso seguono il progetto');
}

console.log('Titolare e Collaboratore');
{
  const { b, capo, altro, id } = team();
  check(b.chiama({ action: 'ping', secret: altro }).ruolo === 'titolare', 'aggiornando lo script tutti restano titolari');
  check(b.chiama({ action: 'setDeviceRole', secret: capo, id: id(altro), ruolo: 'collaboratore' }).wrongPassword === true, 'per cambiare un ruolo serve la password');
  check(b.chiama({ action: 'setDeviceRole', secret: capo, id: id(altro), ruolo: 'collaboratore', authKey: GIUSTA }).ok && b.chiama({ action: 'ping', secret: altro }).ruolo === 'collaboratore', 'il tablet diventa collaboratore');
  const terzo = b.chiama({ action: 'signIn', authKey: GIUSTA, deviceName: 'Telefono' });
  check(terzo.ruolo === 'collaboratore', 'da quel momento chi entra con la password è collaboratore');
  for (const [a, x] of [['setDeviceRole', { id: id(altro), ruolo: 'titolare' }], ['enableShowcase', { token: 'v2k4m6n8p2q4' }], ['revokeDevices', { others: true }], ['setTeamPassword', { newAuthKey: chiave('mia') }], ['deleteFiles', { files: [], deletedPartIds: ['PAN-1'] }], ['restoreArchived', { archiveId: 'x' }]]) {
    check(b.chiama(Object.assign({ action: a, secret: altro, authKey: GIUSTA }, x)).soloTitolare === true, `un collaboratore non può: ${a}`);
  }
  check(/almeno un/.test(b.chiama({ action: 'setDeviceRole', secret: capo, id: id(capo), ruolo: 'collaboratore', authKey: GIUSTA }).error), 'almeno un titolare resta sempre');
  b.scriviCatalogo({ parts: [pezzo('PAN-1'), pezzo('PAN-2')], studioSettings: { companyName: 'Officina', defaultEnergyRate: 0.3 } });
  const w = b.chiama({ action: 'writeCatalog', secret: altro, catalog: { parts: [pezzo('PAN-1', { deleted: true, updatedAt: '2099-01-01T00:00:00.000Z' }), pezzo('PAN-2', { price: 9 }), pezzo('NUOVO')], studioSettings: { companyName: 'Altro' } } });
  const c = b.catalogo();
  const p1 = c.parts.find((p) => p.id === 'PAN-1');
  check(w.ok && w.rimessi.join() === 'PAN-1' && !p1.deleted && p1.updatedAt > '2099', 'se elimina con un\'app vecchia, il progetto torna e vince anche sul suo dispositivo');
  check(c.parts.find((p) => p.id === 'PAN-2').price === 9 && c.parts.some((p) => p.id === 'NUOVO') && c.studioSettings.companyName === 'Officina', 'il resto del suo lavoro si salva, le impostazioni comuni no');
  const s = b.chiama({ action: 'writeCatalog', secret: altro, catalog: { parts: [pezzo('PAN-1', { deleted: true, movedTo: 'PAN-9' }), pezzo('PAN-9'), pezzo('PAN-2'), pezzo('NUOVO')] } });
  check(s.ok && s.rimessi.length === 0, 'cambiare codice non è eliminare');
}

console.log('Freno');
{
  const { b, capo } = team();
  const tanti = Array.from({ length: 8 }, (_, i) => pezzo('P-' + i));
  b.scriviCatalogo({ parts: tanti });
  const meno = (n) => ({ parts: tanti.map((p, i) => (i < n ? Object.assign({}, p, { deleted: true }) : p)) });
  check(b.chiama({ action: 'writeCatalog', secret: capo, catalog: meno(4) }).ok, 'eliminarne 4 è normale');
  b.scriviCatalogo; b.chiama({ action: 'writeCatalog', secret: capo, catalog: { parts: tanti } });
  const f = b.chiama({ action: 'writeCatalog', secret: capo, catalog: meno(6) });
  check(!f.ok && f.tanteEliminazioni === 6 && f.serveKey === true && f.nomi.length === 6 && b.catalogo().parts.every((p) => !p.deleted), 'sei in una volta: si ferma e non scrive niente');
  check(!b.chiama({ action: 'writeCatalog', secret: capo, catalog: { parts: [] } }).ok, 'anche se il catalogo arriva vuoto');
  check(b.chiama({ action: 'writeCatalog', secret: capo, catalog: meno(6), confermaEliminazioni: 6, authKey: chiave('no') }).wrongPassword === true, 'la conferma vuole la password giusta');
  check(!b.chiama({ action: 'writeCatalog', secret: capo, catalog: meno(8), confermaEliminazioni: 6, authKey: GIUSTA }).ok, 'e vale solo per quel numero');
  check(b.chiama({ action: 'writeCatalog', secret: capo, catalog: meno(6), confermaEliminazioni: 6, authKey: GIUSTA }).ok, 'confermata, passa');
}

{
  const { b, capo } = team();
  for (let i = 0; i < 6; i++) carica(b, capo, 'Q-' + i, 'x' + i + '.stl');
  const ids = [0, 1, 2, 3, 4, 5].map((i) => 'Q-' + i);
  check(b.chiama({ action: 'deleteFiles', secret: capo, files: [], deletedPartIds: ids }).tanteEliminazioni === 6 && !b.percorsi().some((x) => x.startsWith('Progetti eliminati')), 'si ferma prima di spostare i file');
  check(b.chiama({ action: 'deleteFiles', secret: capo, files: [], deletedPartIds: ids, confermaEliminazioni: 6, authKey: GIUSTA }).archiviati.length === 6, 'con la conferma li archivia');
}

console.log('Dispositivo scollegato');
{
  const { b, capo, altro, id } = team();
  b.chiama({ action: 'revokeDevices', secret: capo, ids: [id(altro)], authKey: GIUSTA, cancella: true });
  check(b.chiama({ action: 'checkMeta', secret: altro }).cancella === true, 'riceve l\'ordine di cancellare i dati');
  check(b.chiama({ action: 'checkMeta', secret: `pvd1.${id(altro)}.${'0'.repeat(64)}` }).cancella === false, 'solo se presenta la sua vecchia chiave');
  const x = b.chiama({ action: 'signIn', authKey: GIUSTA }).secret;
  b.chiama({ action: 'setTeamPassword', secret: capo, authKey: GIUSTA, newAuthKey: chiave('n'), revokeOthers: true });
  const y = b.chiama({ action: 'checkMeta', secret: x });
  check(y.revoked && y.cancella === false, 'cambiare password scollega ma non cancella');
}

console.log('SECRET_KEY scritta una volta sola');
{
  const fs = require('fs');
  const src = fs.readFileSync(require('path').join(__dirname, '..', 'apps_script_bridge.gs'), 'utf8');
  const b = creaBridge();
  b.chiama({ action: 'ping', secret: SECRET });
  b.cambiaSecret('CAMBIA_QUESTA_CHIAVE_SEGRETA');
  check(b.chiama({ action: 'ping', secret: SECRET }).ok, 'incollato uno script nuovo senza riscriverla, vale ancora');
  b.cambiaSecret('nuova-chiave');
  check(b.chiama({ action: 'ping', secret: 'nuova-chiave' }).ok && b.chiama({ action: 'ping', secret: SECRET }).badSecret, 'scrivendone una diversa, vale quella');
  check(/var SECRET_KEY = 'CAMBIA_QUESTA_CHIAVE_SEGRETA';/.test(src), 'lo script nello zip non contiene chiavi');
}

console.log('Vetrina: link e richieste');
{
  const { b, capo } = team();
  b.props.set('PUBLIC_CATALOG_TOKEN', 'tok');
  const pub = (x) => b.chiama(Object.assign({ publicToken: 'tok' }, x));
  b.scriviCatalogo({ parts: [pezzo('PAN-1', { price: 12, cost: 3, notes: 'segreto', giro: { foto: 'locale', fotoDrive: 'drvF', giroDrive: 'drvG', n: 24, col: 6, box: [32.04, 18, 9] } })], studioSettings: { vetrinaChi: 'Officina a Lodi' } });
  const cat = pub({ action: 'readPublicCatalog' });
  const pid = cat.items[0].pubId;
  check(cat.items[0].giro.giro === 'drvG' && cat.items[0].giro.box.join() === '32,18,9' && cat.vetrina.chi === 'Officina a Lodi' && !/segreto|cost|locale/.test(JSON.stringify(cat)), 'la vetrina riceve le immagini dal 3D e niente di riservato');
  const cod = b.chiama({ action: 'createShare', secret: capo, nome: 'Palestra <b>Olimpia</b>', marca: 'Panatta', pezzi: [pid, '../x'], messaggio: 'Ecco i pezzi' }).codice;
  const lk = pub({ action: 'readPublicCatalog', link: cod }).link;
  check(/^[A-Z0-9]{8}$/.test(cod) && lk.pezzi.join() === pid && lk.messaggio === 'Ecco i pezzi', `link personale (${cod})`);
  check(pub({ action: 'readPublicCatalog', link: 'AAAAAAAA' }).link === null && pub({ action: 'readPublicCatalog' }).link === undefined, 'un codice inventato non dà niente');
  check(b.chiama({ action: 'listShares', secret: capo }).link.length === 1 && b.chiama({ action: 'listShares' }).badSecret, 'l\'elenco dei link lo vede solo il team');
  const jpg = '/9j/' + 'A'.repeat(100);
  const rich = { nome: 'Anna', contatto: '333 1234567', nota: 'Si è rotto il pomello', pezzi: [{ pubId: pid, nome: 'Boccola', qta: 5000 }], foto: [jpg, 'PHN2Zz4='], altro: 'x' };
  const r = pub({ action: 'sendPublicRequest', richiesta: rich });
  check(r.ok && /^RIC-[A-Z0-9]{4}$/.test(r.codice) && r.richiesta === undefined, `il cliente riceve un codice (${r.codice})`);
  const l = b.chiama({ action: 'listRequests', secret: capo }).richieste;
  check(l.length === 1 && l[0].pezzi[0].qta === 999 && l[0].foto.length === 1 && l[0].altro === undefined, 'la richiesta arriva pulita: quantità nei limiti, solo foto JPEG');
  check(!!b.chiama({ action: 'checkMeta', secret: capo }).richiesteAt, 'e i dispositivi lo sanno alla prima sincronizzazione');
  check(!pub({ action: 'sendPublicRequest', richiesta: { nome: 'Anna' } }).ok && !b.chiama({ action: 'sendPublicRequest', publicToken: 'no', richiesta: rich }).ok, 'senza contatto o senza il permesso della vetrina non passa');
  pub({ action: 'sendPublicRequest', sito: 'http://spam', richiesta: rich });
  check(b.chiama({ action: 'listRequests', secret: capo }).richieste.length === 1, 'quella compilata da un programma viene ignorata');
  let p; for (let i = 0; i < 35; i++) p = pub({ action: 'sendPublicRequest', richiesta: rich });
  check(p.piena === true && b.chiama({ action: 'listRequests', secret: capo }).richieste.length < 31, 'oltre 30 in un\'ora si ferma');
  const mia = { codice: 'RIC-AB3C', nome: 'Ugo', contatto: '0733 1', nota: 'x' };
  check(b.chiama({ action: 'saveRequest', secret: capo, richiesta: mia }).codice === 'RIC-AB3C' && b.chiama({ action: 'saveRequest', secret: capo, richiesta: mia }).giaArrivata, 'quella presa in negozio tiene il suo codice e non si raddoppia');
  check(pub({ action: 'sendPublicRequest', richiesta: Object.assign({}, mia, { codice: 'RIC-ZZZZ' }) }).codice !== 'RIC-ZZZZ', 'da fuori il codice non si sceglie');
  check(b.chiama({ action: 'closeRequest', secret: capo, codice: r.codice }).chiusa && b.percorsi().some((x) => x === `Richieste clienti/Gestite/${r.codice}.json`), 'una richiesta gestita si mette da parte');
}

{
  console.log('\nLa vetrina si accende dall\'app');
  const b = creaBridge();
  const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
  const t = 'v2k4m6n8p2q4';
  check(!b.chiama({ action: 'readPublicCatalog', publicToken: t }).ok, 'prima non risponde a nessuno');
  check(b.chiama({ action: 'enableShowcase', token: t }).badSecret, 'senza chiave non si accende');
  check(b.chiama({ action: 'enableShowcase', secret: capo, token: '<x>' }).ok === false, 'un permesso scritto male si rifiuta');
  check(b.chiama({ action: 'enableShowcase', secret: capo, token: t }).token === t, 'un Titolare la accende');
  check(b.chiama({ action: 'enableShowcase', secret: capo, token: 'altro12345' }).token === t, 'la seconda volta torna lo stesso permesso: i link mandati restano buoni');
  check(!/Token|attivata/.test(b.chiama({ action: 'readPublicCatalog', publicToken: t }).error || ''), 'e risponde a chi ha il link');
}

{
  console.log('\nUn Collaboratore non aggira i suoi limiti');
  const { b, capo, altro, id } = team();
  b.chiama({ action: 'setDeviceRole', secret: capo, id: id(altro), ruolo: 'collaboratore', authKey: GIUSTA });
  const cat = { parts: [pezzo('PAN-1'), pezzo('PAN-2')], studioSettings: { companyName: 'Officina' } };
  b.chiama({ action: 'writeCatalog', secret: capo, catalog: cat });
  const vuoto = Buffer.from('{"parts":[]}').toString('base64');
  const intero = () => { const c = b.catalogo(); return !!c && c.parts.length === 2 && c.studioSettings.companyName === 'Officina'; };
  for (const [come, dove] of [['nella sua cartella', { subfolder: 'Asset' }], ['passando dalla marca', { brandFolder: ' Asset ', subfolder: 'File' }], ['con le maiuscole', { subfolder: 'Asset', name: 'PartVault_Catalog.json ' }]]) {
    const f = Object.assign({ name: 'partvault_catalog.json', base64: vuoto }, dove);
    const uno = b.chiama(Object.assign({ action: 'uploadFile', secret: altro }, f));
    const tanti = b.chiama({ action: 'uploadFilesBatch', secret: altro, files: [f] });
    check(!uno.ok && !tanti.results[0].ok && intero(), `non sostituisce il catalogo caricandolo come file: ${come}`);
  }
  check(!b.chiama({ action: 'uploadFile', secret: capo, subfolder: 'Asset', name: 'partvault_catalog.json', base64: vuoto }).ok, 'neanche un Titolare: il catalogo passa solo dalla sincronizzazione');
  b.chiama({ action: 'deleteFiles', secret: altro, files: [{ name: 'partvault_catalog.json', subfolder: 'Asset' }] });
  check(intero(), 'non lo toglie eliminandolo come file');
  check(!b.chiama({ action: 'uploadFile', secret: altro, brandFolder: 'Progetti eliminati', subfolder: 'x', name: 'scheda.json', base64: vuoto }).ok, 'non scrive nella cartella dei progetti eliminati');
  const copia = b.chiama({ action: 'uploadFile', secret: capo, brandFolder: 'Copie di sicurezza', subfolder: 'File', name: 'PartVault_Copia_2.json', base64: 'e30=' }).fileId;
  b.chiama({ action: 'deleteFiles', secret: altro, files: [{ fileId: copia }] });
  check(copia && !b.cestino().includes('PartVault_Copia_2.json'), 'non butta le copie di sicurezza');
  b.chiama({ action: 'deleteFiles', secret: capo, files: [{ fileId: copia }] });
  check(b.cestino().includes('PartVault_Copia_2.json'), 'un Titolare sì');
  check(b.chiama({ action: 'uploadFile', secret: altro, brandFolder: 'Panatta', modelFolder: 'Monolith', projectFolder: 'PAN-1_Boccola', name: 'nuovo.stl', base64: 'AAAA' }).ok, 'i file dei progetti li carica come sempre');
}

{
  console.log('\nCambiare codice non è un modo per eliminare');
  const { b, capo, altro, id } = team();
  b.chiama({ action: 'setDeviceRole', secret: capo, id: id(altro), ruolo: 'collaboratore', authKey: GIUSTA });
  const dodici = () => [...Array(12)].map((_, i) => pezzo('PAN-' + (i + 1)));
  const via = (p, a) => ({ id: p.id, deleted: true, movedTo: a, updatedAt: new Date().toISOString() });
  const vivi = () => b.catalogo().parts.filter((x) => !x.deleted).map((x) => x.id);
  const scrivi = (secret, parts) => b.chiama({ action: 'writeCatalog', secret, catalog: { parts } });
  scrivi(capo, dodici());
  let r = scrivi(altro, dodici().map((p, i) => (i ? via(p, 'PAN-1') : p)));
  check(r.ok && r.rimessi.length === 11 && vivi().length === 12, `undici schede "spostate" su una che c'era già: tornano tutte (${vivi().length})`);
  r = scrivi(altro, b.catalogo().parts.map((p) => via(p, 'NUOVA')).concat(pezzo('NUOVA')));
  check(r.rimessi.length === 11 && vivi().length === 12, 'dodici sulla stessa scheda nuova: ne vale una sola');
  scrivi(capo, dodici()); // si riparte
  r = scrivi(altro, dodici().map((p) => (p.id === 'PAN-3' ? via(p, 'PAN-33') : p)).concat([via(pezzo('PAN-33'), 'PAN-34'), pezzo('PAN-34')]));
  check(!r.rimessi.length && vivi().includes('PAN-34') && !vivi().includes('PAN-3') && vivi().length === 12, 'cambiare codice davvero si può, anche due volte prima di sincronizzare');
  r = scrivi(capo, b.catalogo().parts.map((p) => (/^PAN-[5-9]$/.test(p.id) ? via(p, 'PAN-1') : p)));
  check(!r.ok && r.tanteEliminazioni === 5, 'anche per un Titolare: cinque spariti così fanno scattare la conferma');

  // i file su Drive
  const carica = (cod) => b.chiama({ action: 'uploadFile', secret: capo, brandFolder: 'Panatta', modelFolder: 'Monolith', projectFolder: cod + '_Boccola', name: cod + '_Boccola_v1.stl', base64: Buffer.from('solid').toString('base64') }).fileId;
  const dove = (cod) => b.percorsi().find((x) => x.endsWith(cod + '_Boccola_v1.stl')) || '';
  const f5 = carica('PAN-5');
  const f3 = carica('PAN-3');
  const muovi = (secret, da, cart, tieni = []) => b.chiama({ action: 'deleteFiles', secret, files: [], deletedPartIds: [da], tieni, spostati: [{ da, a: { brandFolder: 'Panatta', modelFolder: 'Monolith', projectFolder: cart } }] });
  check(muovi(altro, 'PAN-5', 'PAN-55_Boccola').dopo === true && /Progetti\/Panatta\/Monolith\/PAN-5_/.test(dove('PAN-5')) && !b.files.get(f5).trashed, 'un Collaboratore non sposta i file di un progetto che non ha cambiato codice');
  check(b.chiama({ action: 'deleteFiles', secret: altro, files: [], deletedPartIds: ['PAN-5'] }).soloTitolare === true && !b.files.get(f5).trashed, 'e non lo elimina');
  check(muovi(altro, 'PAN-3', 'PAN-1_Boccola').dopo === true, 'quelli di uno che lo ha cambiato vanno solo nella sua cartella nuova');
  check(muovi(altro, 'PAN-3', 'PAN-34_Boccola', [f3]).ok && /PAN-34_Boccola\//.test(dove('PAN-3')), 'e lì ci arrivano');
  carica('PAN-3');
  check(muovi(altro, 'PAN-3', 'PAN-34_Boccola').ok && !b.cestino().includes('PAN-3_Boccola_v1.stl') && b.percorsi().some((x) => /^Progetti eliminati\/.*PAN-3_Boccola_v1/.test(x)), 'un file rimasto indietro lo mette da parte, non lo butta');
}

{
  console.log('\nUna cartella di Drive sola');
  const G = 'c'.repeat(64);
  for (const vincolata of [true, false]) {
    const b = creaBridge({ vincolata });
    const capo = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'PC' }).secret;
    b.chiama({ action: 'setTeamPassword', secret: capo, newAuthKey: G });
    const altra = { folderId: '1UnaCartellaPrivata_1234567890' };
    const r = ['ping', 'readCatalog', 'downloadFile', 'listProjectFiles', 'deviceStatus'].map((action) => b.chiama(Object.assign({ action, secret: capo, fileId: 'x' }, altra)));
    check(r.every((x) => !x.ok && x.altraCartella === true), `${vincolata ? 'scritta nello script' : 'ALLOWED_FOLDER_ID vuoto: vale la prima usata'}, le altre non si aprono`);
    check(b.chiama(Object.assign({ action: 'ping', secret: SECRET }, altra)).altraCartella === true, 'neanche con la SECRET_KEY');
    check(b.chiama({ action: 'ping', secret: capo }).ok, 'la sua sì');
  }
}

{
  console.log('\nVetrina: "Pronto" solo se il pezzo è libero');
  const { b, capo } = team();
  const t = 'v2k4m6n8p2q4';
  b.chiama({ action: 'enableShowcase', secret: capo, token: t });
  const riga = (partId, qty, x) => Object.assign({ id: 'r' + Math.random(), partId, qty, fromStock: true, status: 'Pronto' }, x);
  b.chiama({ action: 'writeCatalog', secret: capo, catalog: {
    parts: ['PRESO', 'LIBERO', 'CHIUSO', 'STAMPA'].map((x) => pezzo(x, { name: x, stock: 2, status: 'Verificato' })),
    printQueue: [riga('PRESO', 1), riga('PRESO', 1), riga('LIBERO', 1), riga('CHIUSO', 2, { status: 'Completato' }), riga('CHIUSO', 2, { deleted: true }), riga('STAMPA', 5, { fromStock: false })]
  } });
  const l = Object.fromEntries(b.chiama({ action: 'readPublicCatalog', publicToken: t }).items.map((x) => [x.name, x.availableNow]));
  check(l.PRESO === false, 'due a scaffale, tutti e due di un ordine: non è pronto');
  check(l.LIBERO === true && l.CHIUSO === true && l.STAMPA === true, 'ne resta uno libero, l\'ordine è chiuso o si stampa apposta: pronto');
}

{
  console.log('\nAvvisi per email e durata delle richieste');
  const { b, capo, altro, id } = team();
  const t = 'v2k4m6n8p2q4';
  b.chiama({ action: 'enableShowcase', secret: capo, token: t });
  const manda = (x) => b.chiama({ action: 'sendPublicRequest', publicToken: t, richiesta: Object.assign({ nome: 'Anna\nBcc: x@y.it', contatto: 'anna@esempio.it', nota: 'Mi serve presto', pezzi: [{ pubId: 'P-00000001', nome: 'Boccola', qta: 2 }] }, x) });
  const salva = (ss) => b.chiama({ action: 'writeCatalog', secret: capo, catalog: { parts: [pezzo('PAN-1')], studioSettings: Object.assign({ companyName: 'Officina' }, ss) } });
  salva({ avvisiEmail: '' });
  check(manda().ok && b.posta.length === 0, 'senza un indirizzo non parte niente');
  salva({ avvisiEmail: 'uno@officina.it, due@officina.it, sbagliato' });
  const r = manda();
  const m = b.posta[0];
  check(r.ok && b.posta.length === 1 && m.to === 'uno@officina.it,due@officina.it' && m.replyTo === 'anna@esempio.it', 'arriva agli indirizzi scritti, e rispondendo si scrive al cliente');
  check(m.subject.includes(r.codice) && !/\n/.test(m.subject) && /2 x Boccola/.test(m.body) && /Mi serve presto/.test(m.body), 'con codice, pezzi e messaggio');
  const pubblico = () => b.chiama({ action: 'readPublicCatalog', publicToken: t });
  check(!JSON.stringify(pubblico()).includes('officina.it') && pubblico().vetrina.avvisi === true, 'l\'indirizzo degli avvisi non arriva alla vetrina: solo che una copia va per email');
  b.stato.senzaEmail = true;
  check(manda().ok && b.posta.length === 1, 'se Google non manda l\'email la richiesta arriva lo stesso');
  const posta = () => b.chiama({ action: 'deviceStatus', secret: capo }).posta;
  check(posta() && /autorizzaEmail/.test(posta().error) && /Nuova richiesta/.test(posta().cosa), 'e l\'app sa che le email non partono, e perché');
  check(b.chiama({ action: 'testAlert', secret: capo, email: 'uno@officina.it' }).senzaPermesso === true, 'la prova dice che manca il permesso');
  b.stato.senzaEmail = false;
  check(b.chiama({ action: 'testAlert', secret: capo, email: 'uno@officina.it' }).ok && b.posta.length === 2 && posta() === null, 'con il permesso la prova parte, e il guasto si dimentica');
  b.chiama({ action: 'setDeviceRole', secret: capo, id: id(altro), ruolo: 'collaboratore', authKey: GIUSTA });
  check(b.chiama({ action: 'testAlert', secret: altro, email: 'x@y.it' }).soloTitolare === true, 'un Collaboratore non manda email dallo script');
  b.props.set('PV_EMAIL_OGGI', new Date().toISOString().slice(0, 10) + '|39');
  manda(); manda();
  check(b.posta.length === 3 && /finiscono qui/.test(b.posta[2].body), 'dopo 40 in un giorno si ferma, e lo dice nell\'ultima');

  const chiudi = (c) => b.chiama({ action: 'closeRequest', secret: capo, codice: c });
  const elenco = () => { b.props.delete('PV_RICHIESTE_PULITE'); return b.chiama({ action: 'listRequests', secret: capo }).richieste; };
  const [aperta, vecchia, nuova] = [manda().codice, manda().codice, manda().codice];
  chiudi(vecchia); chiudi(nuova);
  b.invecchia(new RegExp(`${aperta}|${vecchia}`), 13);
  elenco();
  check(b.cestino().length === 0, 'se non lo scegli, le richieste chiuse restano');
  salva({ avvisiEmail: 'uno@officina.it', richiesteMesi: '12' });
  const dopo = elenco();
  check(b.cestino().join() === `${vecchia}.json` && dopo.some((x) => x.codice === aperta), 'con 12 mesi se ne va solo quella chiusa e vecchia, mai una aperta');

  // un dispositivo rimasto alla 11.0 non conosce le impostazioni nuove
  b.chiama({ action: 'writeCatalog', secret: capo, catalog: { parts: [pezzo('PAN-1')], studioSettings: { companyName: 'Nuovo nome' } } });
  const ss = b.catalogo().studioSettings;
  check(ss.companyName === 'Nuovo nome' && ss.avvisiEmail === 'uno@officina.it' && ss.richiesteMesi === '12', 'un\'app più vecchia salva le sue impostazioni senza cancellare quelle nuove');
}

{
  console.log('\nTroppi errori: ci si ferma sempre di più');
  const { b, capo, altro } = team();
  b.chiama({ action: 'writeCatalog', secret: capo, catalog: { parts: [], studioSettings: { avvisiEmail: 'avvisi@officina.it' } } });
  const sbaglia = (secret) => b.chiama({ action: 'signIn', authKey: 'a'.repeat(64), ...(secret ? { secret } : {}) });
  const finoAlFermo = (secret) => { for (let i = 1; i <= 20; i++) { const r = sbaglia(secret); if (r.locked) return [i, r.minuti]; } return []; };
  check(finoAlFermo().join() === '8,15', 'password: dopo 8 errori ci si ferma 15 minuti');
  check(b.posta.length === 1 && b.posta[0].to === 'avvisi@officina.it' && /non collegato/.test(b.posta[0].body), 'e parte un allarme (senza email di recupero, a quella degli avvisi)');
  check(b.chiama({ action: 'signIn', authKey: GIUSTA }).locked === true, 'da fermi non passa neanche quella giusta');
  check(b.chiama({ action: 'signIn', authKey: GIUSTA, secret: altro }).ok, 'chi è già collegato ha i suoi tentativi');
  b.avanti(16);
  check(finoAlFermo().join() === '4,30', 'poi bastano 4 errori, e sono 30 minuti');
  b.avanti(31);
  check(finoAlFermo().join() === '4,60', 'poi un\'ora');
  b.avanti(61);
  check(finoAlFermo().join() === '4,60', 'e resta un\'ora');
  b.avanti(25 * 60);
  check(finoAlFermo().join() === '8,15', 'un giorno senza errori azzera');
  b.avanti(16);
  check(b.chiama({ action: 'signIn', authKey: GIUSTA }).ok && finoAlFermo().join() === '8,15', 'anche entrare azzera');

  const chiave = (k) => b.chiama({ action: 'ping', secret: k });
  for (let i = 0; i < 60; i++) chiave('quella-di-prima');
  check(chiave(SECRET).ok, 'un dispositivo rimasto alla SECRET_KEY vecchia non blocca gli altri');
  let n = 0;
  while (n < 50 && !chiave('tentativo-' + n).locked) n++;
  check(n === 9 && chiave(SECRET).locked === true, `chi prova a indovinarla si ferma dopo 10 (${n + 1})`);
  check(chiave(capo).ok, 'e i dispositivi collegati continuano');
  check(/SECRET_KEY/.test(b.posta[b.posta.length - 1].subject), 'con un allarme');
  b.avanti(16);
  check(chiave(SECRET).ok, 'passata l\'attesa quella giusta vale di nuovo');
}

{
  console.log('\nChi sbaglia apposta non spegne gli allarmi che contano');
  const { b, capo } = team();
  b.chiama({ action: 'setRecovery', secret: capo, email: 'capo@esempio.it', codici: [K('una')], authKey: GIUSTA });
  const arrivate = (rx) => b.posta.filter((m) => rx.test(m.subject)).length;
  const oggi = new Date().toISOString().slice(0, 10);
  b.props.set('PV_ALLARMI', oggi + '|9');
  const finoAlFermo = () => { for (let i = 0; i < 20; i++) if (b.chiama({ action: 'signIn', authKey: 'a'.repeat(64) }).locked) return; };
  finoAlFermo(); b.avanti(16);
  check(arrivate(/troppe password/i) === 1 && b.props.get('PV_ALLARMI') === oggi + '|10', 'dieci allarmi per errori: quelli di oggi sono finiti');
  finoAlFermo(); b.avanti(31);
  check(arrivate(/troppe password/i) === 1, 'l\'undicesimo non parte');
  b.chiama({ action: 'setTeamPassword', secret: capo, authKey: GIUSTA, newAuthKey: K('cambiata') });
  check(arrivate(/password cambiata/i) === 1, 'ma "password cambiata" arriva');
  b.chiama({ action: 'setRecovery', secret: capo, email: 'ladro@esempio.it', authKey: K('cambiata') });
  check(b.posta.some((m) => /email di recupero cambiata/i.test(m.subject) && m.to === 'capo@esempio.it'), 'e "email di recupero cambiata" arriva all\'indirizzo di prima');
  check(b.chiama({ action: 'recoveryEnter', deviceName: 'Tablet', riserva: K('una') }).ok && arrivate(/codice di riserva/i) === 1, 'e "usato un codice di riserva" pure');

  // La posta di Google ha un tetto: 100 al giorno, contando ogni destinatario
  const t = 'v2k4m6n8p2q4';
  b.chiama({ action: 'enableShowcase', secret: capo, token: t });
  b.chiama({ action: 'writeCatalog', secret: capo, catalog: { parts: [], studioSettings: { avvisiEmail: 'a@o.it, b@o.it, c@o.it' } } });
  const manda = () => b.chiama({ action: 'sendPublicRequest', publicToken: t, richiesta: { nome: 'Anna', contatto: 'anna@esempio.it', nota: 'Ciao' } });
  b.stato.quota = 18;
  manda();
  check(arrivate(/nuova richiesta/i) === 1 && /finiscono qui/.test(b.posta[b.posta.length - 1].body), 'le richieste avvisano finché c\'è posto, e l\'ultima lo dice');
  b.stato.quota = 15;
  check(manda().ok && arrivate(/nuova richiesta/i) === 1, 'le ultime 15 email del giorno non si toccano: la richiesta arriva, l\'avviso no');
  b.chiama({ action: 'setTeamPassword', secret: capo, authKey: K('cambiata'), newAuthKey: K('ancora') });
  check(arrivate(/password cambiata/i) === 2, 'restano per gli allarmi che contano');
}

{
  console.log('\nPassword dimenticata');
  const { b, capo, altro, id } = team();
  const NUOVA = K('nuova');
  const chiedi = (action, x) => b.chiama(Object.assign({ action, deviceName: 'Tablet' }, x));
  check(!b.chiama({ action: 'setRecovery', secret: capo, email: 'capo@esempio.it' }).ok, 'per impostare il recupero serve la password');
  check(!b.chiama({ action: 'setRecovery', secret: capo, email: 'non valida', authKey: GIUSTA }).ok, 'e un indirizzo vero');
  const codici = ['c1', 'c2', 'c3'].map((x) => K('riserva' + x));
  const r = b.chiama({ action: 'setRecovery', secret: capo, email: 'mario.rossi@esempio.it', codici, authKey: GIUSTA });
  check(r.ok && r.mandata && r.recupero.email === 'm•••@e•••.it' && r.recupero.codici === 3 && b.posta[0].to === 'mario.rossi@esempio.it', 'impostato, con una email di conferma');
  const info = chiedi('recoveryInfo');
  check(info.ok && info.password && !JSON.stringify(info).includes('rossi'), 'chi non è collegato vede solo l\'indirizzo mascherato');
  check(!chiedi('recoveryInfo', { folderId: 'unaltracartella12345678901234567' }).ok, 'e deve conoscere la cartella');

  // codice per email
  const manda = () => { const x = chiedi('recoverySend'); return [x, (/Codice: (\d{4}) (\d{4})/.exec(b.posta[b.posta.length - 1].body) || []).slice(1).join('')]; };
  let [x, cod] = manda();
  check(x.ok && /^\d{8}$/.test(cod) && b.posta[b.posta.length - 1].to === 'mario.rossi@esempio.it' && /non dettarlo/.test(b.posta[b.posta.length - 1].body), 'il codice arriva per email');
  check(!JSON.stringify([...b.props]).includes(cod), 'lo script ne tiene solo l\'impronta');
  check(!chiedi('recoverySend').ok, 'un altro solo dopo un minuto');
  const sbagliato = cod[0] === '1' ? '2' + cod.slice(1) : '1' + cod.slice(1);
  for (let i = 0; i < 5; i++) chiedi('recoveryEnter', { codice: sbagliato });
  check(!chiedi('recoveryEnter', { codice: cod }).ok, 'dopo 5 errori quel codice non vale più');
  b.avanti(16);
  [x, cod] = manda();
  b.avanti(11);
  check(chiedi('recoveryEnter', { codice: cod }).scaduto === true, 'dopo 10 minuti è scaduto');
  [x, cod] = manda();
  const e = chiedi('recoveryEnter', { codice: cod });
  check(e.ok && /^pvd1\./.test(e.secret) && /^[a-f0-9]{64}$/.test(e.reset), 'quello giusto collega il dispositivo e permette una password nuova');
  check(!chiedi('recoveryEnter', { codice: cod }).ok, 'vale una volta sola');
  check(!b.chiama({ action: 'setTeamPassword', secret: e.secret, newAuthKey: NUOVA, reset: 'x'.repeat(64) }).ok, 'un permesso inventato non cambia la password');
  const prima = b.posta.length;
  const p = b.chiama({ action: 'setTeamPassword', secret: e.secret, newAuthKey: NUOVA, reset: e.reset });
  check(p.ok && b.chiama({ action: 'signIn', authKey: NUOVA }).ok && !b.chiama({ action: 'signIn', authKey: GIUSTA }).ok, 'password cambiata senza conoscere quella vecchia');
  check(b.posta.length === prima + 1 && /cambiata/.test(b.posta[prima].subject) && /Tablet/.test(b.posta[prima].body), 'e l\'email avvisa, con il nome del dispositivo');
  check(!b.chiama({ action: 'setTeamPassword', secret: e.secret, newAuthKey: GIUSTA, reset: e.reset }).ok, 'il permesso vale una volta');

  // codici di riserva
  const c = chiedi('recoveryEnter', { riserva: codici[1] });
  check(c.ok && c.codici === 2 && /codice di riserva/.test(b.posta[b.posta.length - 1].subject), 'un codice di riserva apre, ne restano 2 e arriva un avviso');
  check(!chiedi('recoveryEnter', { riserva: codici[1] }).ok, 'non vale due volte');
  b.avanti(21);
  check(b.chiama({ action: 'setTeamPassword', secret: c.secret, newAuthKey: GIUSTA, reset: c.reset }).resetScaduto === true, 'dopo 20 minuti si ricomincia');

  // ruoli
  b.chiama({ action: 'setDeviceRole', secret: capo, id: id(altro), ruolo: 'collaboratore', authKey: NUOVA });
  check(b.chiama({ action: 'setRecovery', secret: altro, email: 'io@esempio.it', authKey: NUOVA }).soloTitolare === true, 'un Collaboratore non cambia il recupero');
  const v = chiedi('recoveryEnter', { riserva: codici[0], secret: altro });
  check(v.ok && v.secret === altro && b.chiama({ action: 'ping', secret: altro }).ruolo === 'titolare', 'chi ha un codice comanda: un dispositivo già collegato tiene la sua chiave e diventa Titolare');

  // email cambiata, limiti
  b.chiama({ action: 'setRecovery', secret: capo, email: 'nuova@esempio.it', authKey: NUOVA });
  check(b.posta.slice(-2).map((m) => m.to).join() === 'mario.rossi@esempio.it,nuova@esempio.it', 'cambiando indirizzo si avvisa anche quello di prima');
  b.stato.senzaEmail = true;
  const s = b.chiama({ action: 'setRecovery', secret: capo, email: 'terza@esempio.it', authKey: NUOVA });
  check(s.ok && /autorizzaEmail/.test(s.avviso), 'se Google non manda email lo dice subito');
  b.avanti(2);
  check(chiedi('recoverySend').senzaPermesso === true, 'e anche quando si chiede il codice');
  b.stato.senzaEmail = false;
  let ancora = 0;
  for (let i = 0; i < 12; i++) { b.avanti(2); if (chiedi('recoverySend').ok) ancora++; }
  check(ancora <= 5, `al massimo 5 codici al giorno (${ancora})`);
  check(chiedi('recoverySend', { secret: capo }).ok === true || (b.avanti(2), chiedi('recoverySend', { secret: capo }).ok), 'chi li finisce da fuori non li toglie a un dispositivo collegato');
}

{
  console.log('\nTutti allineati');
  const { b, capo, altro, id } = team();
  const due = b.chiama({ action: 'signIn', authKey: GIUSTA, deviceName: 'Telefono' }).secret;
  const elenco = () => Object.fromEntries(b.chiama({ action: 'listDevices', secret: capo }).devices.map((d) => [d.id, d]));
  const at = b.chiama({ action: 'ping', secret: capo }).passwordAt;
  const st = b.chiama({ action: 'deviceStatus', secret: altro, pwdAt: at, app: '11.3.0', via: 'AbCdEfGh' });
  check(st.ok && st.passwordAt === at && st.ruolo === 'titolare' && elenco()[id(altro)].app === '11.3.0' && elenco()[id(altro)].via === 'AbCdEfGh', 'ogni dispositivo dice a che punto è');
  b.chiama({ action: 'deviceStatus', secret: due, pwdAt: 'una di prima', app: '11.3.0' });
  check(!elenco()[id(altro)].daAllineare && !!elenco()[id(due)].daAllineare, 'chi è rimasto alla password di prima si vede nell\'elenco');
  b.chiama({ action: 'signIn', authKey: GIUSTA, secret: due });
  check(!elenco()[id(due)].daAllineare, 'scrivendola si allinea');
  b.avanti(1);
  b.chiama({ action: 'setTeamPassword', secret: capo, newAuthKey: K('altra'), authKey: GIUSTA });
  check(!elenco()[id(capo)].daAllineare && !!elenco()[id(altro)].daAllineare && !!elenco()[id(due)].daAllineare, 'cambiandola, tutti gli altri la devono scrivere');
  check(b.chiama({ action: 'readCatalog', secret: altro }).ok, 'intanto continuano a sincronizzare');
  b.avanti(3 * 24 * 60 + 5);
  const f = b.chiama({ action: 'readCatalog', secret: altro });
  check(!f.ok && f.passwordCambiata === true && !f.revoked, 'dopo 3 giorni no, finché non la scrivono');
  check(b.chiama({ action: 'deviceStatus', secret: altro }).ok && b.chiama({ action: 'signIn', authKey: K('altra'), secret: altro }).ok && b.chiama({ action: 'readCatalog', secret: altro }).ok, 'scritta quella nuova riprendono, con la stessa chiave');
  const reg = b.chiama({ action: 'registerDevice', secret: SECRET, deviceName: 'Vecchio' }).secret;
  check(!!elenco()[id(reg)].daAllineare, 'chi arriva dalla SECRET_KEY deve scrivere anche la password');
}

console.log(`\n${ok}/${ok + ko} prove superate`);
process.exit(ko ? 1 : 0);
