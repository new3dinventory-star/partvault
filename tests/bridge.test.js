'use strict';
/* PartVault Studio — lo script Google: password del team, chiavi dei dispositivi, vecchio PIN. */
const crypto = require('crypto');
const { creaBridge, SECRET } = require('./bridge_vero.js');

let ok = 0;
let ko = 0;
const check = (c, t) => { if (c) ok++; else ko++; console.log(`  ${c ? '✓' : '✗'} ${t}`); };
const chiave = (t) => crypto.createHash('sha256').update(t).digest('hex'); // al posto di PBKDF2: allo script basta che siano 64 cifre
const GIUSTA = chiave('giusta');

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

console.log(`\n${ok}/${ok + ko} prove superate`);
process.exit(ko ? 1 : 0);
