// =========================================================================
// PartVault v11.4.1: Google Apps Script Bridge (archivio, ruoli, vetrina, richieste, avvisi e recupero della password)
// =========================================================================
// STRUTTURA SU GOOGLE DRIVE:
//   [Cartella Root]/
//     ├── Asset/                                       -> partvault_catalog.json, catalogo_partvault.csv
//     ├── Progetti eliminati/                          -> quello che elimini finisce qui e non si cancella da solo
//     ├── Richieste clienti/                           -> le richieste arrivate dalla vetrina
//     └── Progetti/
//           ├── Panatta/
//           │     ├── Monolith/
//           │     │     └── PAN-MON-001_Boccola/       -> Foto, .3mf, .stl, .f3d, PDF del progetto
//           │     └── Universale/
//           │           └── PAN-UNI-001_Perno/         -> File dei ricambi senza modello
//           └── [Altra Marca]/
//                 └── [Modello]/
//                       └── [Codice_Nome]/
//
// COME ATTIVARLO / AGGIORNARLO IN 60 SECONDI:
// 1. Vai su https://script.google.com (nuovo progetto o progetto esistente).
// 2. Sostituisci il codice con tutto questo file.
// 3. Imposta la tua chiave segreta personale qui sotto in SECRET_KEY. Dalla v11 si scrive una volta sola:
//    lo script la ricorda, e agli aggiornamenti successivi puoi lasciare qui il testo di esempio.
// 4. Clicca "Esegui il deployment" -> "Gestisci deployment" -> Modifica (matita)
//    -> Versione: "Nuova versione" -> "Esegui il deployment"
//    (oppure "Nuovo deployment": App web | Esegui come: Me | Accesso: Chiunque).
// 5. Verifica URL Web App + SECRET_KEY in PartVault -> Impostazioni.
//
// EMAIL (codice di recupero, allarmi, richieste dei clienti): la prima volta, prima del punto 4, scegli
// "autorizzaEmail" nel menu in alto, premi Esegui e dai il permesso a Google.
//
// PASSWORD DIMENTICATA: in PartVault premi "Password dimenticata?". Serve il codice mandato all'email di recupero,
// un codice di riserva oppure la SECRET_KEY. Se qui sotto non la leggi, e in Impostazioni progetto -> Proprieta script.
// =========================================================================

var SECRET_KEY = 'CAMBIA_QUESTA_CHIAVE_SEGRETA';

// SICUREZZA (v9.3.4 — Folder Pinning obbligatorio per l'accesso con password e la Vetrina):
// Incolla qui l'ID della tua cartella Google Drive PartVault (oppure impostalo in
// Proprieta script -> ALLOWED_FOLDER_ID). Se copi lo script da Impostazioni -> Sync,
// questo campo viene precompilato automaticamente. Se lasciato vuoto, il Bridge si
// vincolera da solo alla prima cartella con cui si sincronizza (PINNED_FOLDER_ID). Dalla 11.3.1 non ne apre altre:
// per cambiarla scrivi qui l'ID nuovo e ripubblica.
var ALLOWED_FOLDER_ID = '';

// Opzionale (Team Gemini Vision AI — 0 € Free Tier):
// Incolla qui la tua chiave Google AI Studio (https://aistudio.google.com/apikey)
// oppure impostala in Impostazioni progetto -> Proprieta script -> GEMINI_API_KEY.
// La chiave resta SOLO su Google Apps Script: tutti i membri del team (PC e PWA)
// avranno AI Vision attivo automaticamente senza mai esporre la chiave nel browser.
var GEMINI_API_KEY = '';

// Opzionale (Vetrina Pubblica Clienti — catalogo.html, SOLA LETTURA):
// Imposta un token dedicato (diverso da SECRET_KEY!) qui sotto oppure in
// Impostazioni progetto -> Proprieta script -> PUBLIC_CATALOG_TOKEN.
// Consente ai clienti di consultare catalogo.html e le sole foto approvate
// senza mai esporre costi, margini, codici interni, materiale, peso, stock o password.
var PUBLIC_CATALOG_TOKEN = '';

// Un valore scritto a mano qui sopra viene ricordato nelle Proprieta script: incollando una versione
// nuova dello script non serve riscriverlo. Se ne scrivi uno diverso, vale quello nuovo.
var RICORDATI_ = {};
function ricordato_(nome, scritto, esempio) {
  if (RICORDATI_[nome] && RICORDATI_[nome].scritto === scritto) return RICORDATI_[nome].valore;
  var qui = String(scritto || '').trim();
  if (qui === esempio) qui = '';
  var valore = qui;
  try {
    var props = PropertiesService.getScriptProperties();
    var salvato = String(props.getProperty(nome) || '').trim();
    if (qui) {
      var impronta = sha256Hex_(nome + ':' + qui);
      var vista = props.getProperty('PV_SCRITTO_' + nome);
      if (vista !== impronta) {
        // Alla prima volta un valore gia messo a mano nelle Proprieta script ha la precedenza, come prima
        if (!salvato || vista) { props.setProperty(nome, qui); salvato = qui; }
        props.setProperty('PV_SCRITTO_' + nome, impronta);
      }
    }
    valore = salvato || qui;
  } catch (e) {}
  RICORDATI_[nome] = { scritto: scritto, valore: valore };
  return valore;
}

function getSecretKey_() { return ricordato_('SECRET_KEY', SECRET_KEY, 'CAMBIA_QUESTA_CHIAVE_SEGRETA'); }
// Dalla 11 la vetrina si accende dall'app: il suo permesso vale solo se qui sopra non ce n'e uno scritto a mano
function accendiVetrina_(token) {
  var scritto = String(PUBLIC_CATALOG_TOKEN || '').trim();
  if (scritto && scritto !== 'CAMBIA_TOKEN_VETRINA') return { ok: true, token: scritto };
  var ora = getPublicCatalogToken_();
  if (ora) return { ok: true, token: ora };
  if (!/^[A-Za-z0-9_-]{8,60}$/.test(String(token || ''))) return { ok: false, error: 'Permesso della vetrina non valido.' };
  PropertiesService.getScriptProperties().setProperty('PUBLIC_CATALOG_TOKEN', String(token));
  RICORDATI_ = {};
  return { ok: true, token: String(token) };
}
function getPublicCatalogToken_() { return ricordato_('PUBLIC_CATALOG_TOKEN', PUBLIC_CATALOG_TOKEN, 'CAMBIA_TOKEN_VETRINA'); }

// Accesso del team con password (v9.8.0):
// un dispositivo nuovo inserisce la password del team e riceve una chiave SUA, che si puo
// togliere da Impostazioni -> Team senza toccare gli altri. La SECRET_KEY non esce mai da qui.
// La password e salvata solo nelle Proprieta script, mai nel catalogo su Drive.
// Metti false per accettare soltanto dispositivi configurati a mano con la SECRET_KEY.
var ALLOW_PASSWORD_SIGNIN = true;
var DEFAULT_PIN_1234_HASH_ = '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4';

function constTimeEq_(a, b) {
  var sa = String(a || '');
  var sb = String(b || '');
  if (!sa || sa.length !== sb.length) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function cleanFolderId_(raw) {
  var s = String(raw || '').trim();
  if (!s || s === 'INSERISCI_ID_CARTELLA_DRIVE') return '';
  if (!/^[a-zA-Z0-9_-]{10,128}$/.test(s)) return '';
  return s;
}

function getConfiguredAllowedFolderId_() {
  return cleanFolderId_(ricordato_('ALLOWED_FOLDER_ID', ALLOWED_FOLDER_ID, 'INSERISCI_ID_CARTELLA_DRIVE'));
}

function getPinnedFolderId_() {
  var explicitId = getConfiguredAllowedFolderId_();
  if (explicitId) return explicitId;
  try {
    var pinned = PropertiesService.getScriptProperties().getProperty('PINNED_FOLDER_ID');
    return cleanFolderId_(pinned);
  } catch (e) {
    return '';
  }
}

function ensureFolderPinnedOnAuth_(folderId) {
  var clean = cleanFolderId_(folderId);
  if (!clean) return;
  if (getConfiguredAllowedFolderId_()) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var existing = cleanFolderId_(props.getProperty('PINNED_FOLDER_ID'));
    if (!existing) {
      props.setProperty('PINNED_FOLDER_ID', clean);
    }
  } catch (e) {}
}

// Verifica ricorsiva con cache per-richiesta che un file Drive si trovi dentro la cartella root di PartVault
function isFolderInsideRoot_(folder, rootId, cacheMap, depth, visiting) {
  if (!folder || !rootId || depth > 10) return false;
  var fid = '';
  try { fid = folder.getId(); } catch (eId) { return false; }
  if (!fid) return false;
  if (fid === rootId) {
    if (cacheMap) cacheMap[fid] = true;
    return true;
  }
  if (cacheMap && cacheMap.hasOwnProperty(fid)) return !!cacheMap[fid];
  if (visiting[fid]) return false;
  visiting[fid] = true;
  var inside = false;
  try {
    var up = folder.getParents();
    while (up.hasNext()) {
      if (isFolderInsideRoot_(up.next(), rootId, cacheMap, depth + 1, visiting)) {
        inside = true;
        break;
      }
    }
  } catch (eUp) {}
  if (cacheMap) cacheMap[fid] = inside;
  return inside;
}

function isFileInsideRoot_(file, rootId, folderCache) {
  if (!file || !rootId) return false;
  var cacheMap = folderCache || {};
  try {
    var parents = file.getParents();
    while (parents.hasNext()) {
      if (isFolderInsideRoot_(parents.next(), rootId, cacheMap, 0, {})) return true;
    }
  } catch (e) {
    return false;
  }
  return false;
}

function readPinFailState_(rlKey) {
  try {
    var rawProp = PropertiesService.getScriptProperties().getProperty(rlKey);
    if (rawProp) return JSON.parse(rawProp);
  } catch (e1) {}
  try {
    var rawCache = CacheService.getScriptCache().get(rlKey);
    if (rawCache) return JSON.parse(rawCache);
  } catch (e2) {}
  return { count: 0, until: 0 };
}

function writePinFailState_(rlKey, obj) {
  var str = JSON.stringify(obj);
  try { PropertiesService.getScriptProperties().setProperty(rlKey, str); } catch (e1) {}
  try { CacheService.getScriptCache().put(rlKey, str, 900); } catch (e2) {}
}

function clearPinFailState_(rlKey) {
  try { PropertiesService.getScriptProperties().deleteProperty(rlKey); } catch (e1) {}
  try { CacheService.getScriptCache().remove(rlKey); } catch (e2) {}
}

// ---------- Password del team e chiavi dei dispositivi (v9.8.0) ----------
// La password non arriva mai fin qui: l'app manda una chiave ricavata dalla password con PBKDF2
// (600.000 passaggi). Qui se ne conserva solo l'impronta, mescolata a un valore casuale.
var TEAM_PWD_PROP_ = 'PV_TEAM_PWD';
var DEVICE_PROP_ = 'PV_DEV_';
var DEVICE_KEY_PREFIX_ = 'pvd1.';
var VIA_PROP_ = 'PV_VIA_'; // dispositivi scollegati a cui chiedere di cancellare i dati
var MAX_DEVICES_ = 60;

// Ruoli. Il Titolare puo tutto. Il Collaboratore lavora (ordini, stampe, magazzino, schede) ma non elimina
// progetti e non tocca impostazioni comuni, password e dispositivi. Finche il titolare non assegna il primo
// ruolo, tutti sono titolari: aggiornando lo script nessuno resta bloccato.
var TITOLARE_ = 'titolare';
var COLLABORATORE_ = 'collaboratore';
var RUOLI_PROP_ = 'PV_RUOLI';

function ruoliAttivi_() {
  try { return PropertiesService.getScriptProperties().getProperty(RUOLI_PROP_) === '1'; } catch (e) { return false; }
}
function ruoloDi_(d) { return d && d.r === COLLABORATORE_ ? COLLABORATORE_ : TITOLARE_; }
function soloTitolare_(cosa) {
  return jsonOut({ ok: false, soloTitolare: true, error: cosa + ' lo può fare solo un dispositivo Titolare.' });
}

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += ('0' + (bytes[i] & 255).toString(16)).slice(-2);
  return out;
}

function randomHex_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function cleanDeviceName_(raw) {
  return String(raw || '').replace(/[\x00-\x1f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Dispositivo';
}

function getTeamPassword_() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(TEAM_PWD_PROP_);
    var o = raw ? JSON.parse(raw) : null;
    return (o && o.h && o.p) ? o : null;
  } catch (e) { return null; }
}

function isAuthKey_(v) { return /^[a-f0-9]{64}$/.test(String(v || '')); }

function saveTeamPassword_(authKey) {
  var pepper = randomHex_();
  var rec = { h: sha256Hex_(pepper + ':' + authKey), p: pepper, at: new Date().toISOString() };
  PropertiesService.getScriptProperties().setProperty(TEAM_PWD_PROP_, JSON.stringify(rec));
  return rec;
}

// Quello che gli altri dispositivi devono sapere: che c'e una password e da quando.
// updatedAt e lontano nel futuro apposta: le versioni 9.7 e precedenti riscriverebbero il vecchio PIN.
function teamSecurityForCatalog_(pwd) {
  return { v: 2, pinHash: '', passwordAt: pwd.at, updatedAt: '2099-01-01T00:00:00.000Z' };
}

// Subito dopo un cambio: il vecchio PIN sparisce dal file e gli altri dispositivi si accorgono della novita.
function updateCatalogSecurity_(root, dirCache, pwd) {
  try {
    var dir = findSubfolder(root, 'Asset', dirCache);
    var file = dir ? findFileByName(dir, 'partvault_catalog.json') : null;
    if (!file) return;
    var cat = JSON.parse(file.getBlob().getDataAsString('UTF-8') || 'null');
    if (!cat) return;
    cat.studioSecurity = teamSecurityForCatalog_(pwd);
    file.setContent(JSON.stringify(cat));
  } catch (e) {
    console.warn('Catalogo non aggiornato dopo il cambio password: ' + e); // lo fara la prossima sync
  }
}

// ---------- Troppi errori (v11.3.0) ----------
// Raggiunta la soglia ci si ferma: 15 minuti, poi 30, poi un'ora ogni volta. Un giorno senza errori azzera tutto.
var ATTESE_ = [15, 30, 60];
function fermo_(rlKey) {
  var s = readPinFailState_(rlKey);
  return s.until && Date.now() < s.until ? Math.max(1, Math.ceil((s.until - Date.now()) / 60000)) : 0;
}
function sbagliato_(rlKey, soglia) {
  var ora = Date.now();
  var s = readPinFailState_(rlKey);
  if (s.at && ora - s.at > 24 * 3600 * 1000) s = {};
  var giri = Number(s.giri) || 0;
  var n = (s.until && ora >= s.until ? 0 : Number(s.count) || 0) + 1;
  var min = 0;
  if (n >= (giri ? Math.ceil(soglia / 2) : soglia)) {
    min = ATTESE_[Math.min(giri, ATTESE_.length - 1)];
    giri++;
    n = 0;
  }
  writePinFailState_(rlKey, { count: n, until: min ? ora + min * 60000 : 0, giri: giri, at: ora });
  return min;
}
function troppi_(min) {
  return { ok: false, locked: true, minuti: min, error: 'Troppi tentativi. Riprova tra ' + (min >= 60 ? 'un\'ora.' : min + (min === 1 ? ' minuto.' : ' minuti.')) };
}
function chiProva_(bucket) {
  try {
    var d = bucket ? JSON.parse(PropertiesService.getScriptProperties().getProperty(DEVICE_PROP_ + bucket) || 'null') : null;
    return d ? 'sul dispositivo "' + d.n + '"' : 'da un dispositivo non collegato';
  } catch (e) { return 'da un dispositivo non collegato'; }
}

// Da chiamare dentro withScriptLock. bucket: tentativi contati a parte per ogni dispositivo gia
// collegato, cosi chi prova da fuori non blocca chi lavora.
function checkTeamPassword_(authKey, bucket) {
  var pwd = getTeamPassword_();
  if (!pwd) return { ok: false, noTeamPassword: true, error: 'Il team non ha ancora una password.' };
  if (!isAuthKey_(authKey)) return { ok: false, wrongPassword: true, error: 'Password mancante.' };
  var rlKey = 'pv_pwd_fail_' + String(bucket || 'nuovi').slice(0, 64);
  var min = fermo_(rlKey);
  if (min) return troppi_(min);
  if (!constTimeEq_(sha256Hex_(pwd.p + ':' + authKey), pwd.h)) {
    min = sbagliato_(rlKey, 8);
    if (!min) return { ok: false, wrongPassword: true, error: 'Password errata.' };
    allarme_('Troppe password sbagliate', 'Qualcuno ha sbagliato troppe volte la password di PartVault ' + chiProva_(bucket) + '. Per ' + min + ' minuti da li non si puo piu provare. I dati non sono stati toccati.');
    return troppi_(min);
  }
  clearPinFailState_(rlKey);
  return { ok: true, at: pwd.at };
}

// La SECRET_KEY apre tutto: anche qui, dopo 10 chiavi DIVERSE sbagliate, ci si ferma. Un dispositivo rimasto alla
// chiave di prima ripete sempre la stessa: conta una volta sola e non blocca gli altri.
var CHIAVE_FAIL_ = 'pv_chiave_fail';
function chiaveSbagliata_(secret) {
  return withScriptLock(function() {
    var k = 'pv_chiavi_viste';
    var viste = [];
    try { viste = JSON.parse(PropertiesService.getScriptProperties().getProperty(k) || '[]'); } catch (e) {}
    var h = sha256Hex_('chiave:' + secret).slice(0, 12);
    if (viste.indexOf(h) !== -1) return 0;
    viste.push(h);
    PropertiesService.getScriptProperties().setProperty(k, JSON.stringify(viste.slice(-40)));
    var min = sbagliato_(CHIAVE_FAIL_, 10);
    if (min) allarme_('Troppe SECRET_KEY sbagliate', 'Qualcuno sta provando a indovinare la SECRET_KEY dello script di PartVault. Per ' + min + ' minuti non se ne puo provare un\'altra. I dispositivi gia collegati continuano a funzionare.');
    return min;
  });
}

// ---------- Allarmi e recupero della password (v11.3.0) ----------
var RECUPERO_PROP_ = 'PV_RECUPERO';   // { e: email, at }
var CODICI_PROP_ = 'PV_CODICI';       // { p, h: [impronte], at }
var COD_EMAIL_PROP_ = 'PV_COD_EMAIL'; // { p, h, fino, n }
var RESET_PROP_ = 'PV_RESET';         // { h, fino }
function propJson_(k) { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(k) || 'null'); } catch (e) { return null; } }
function setPropJson_(k, v) { var p = PropertiesService.getScriptProperties(); if (v) p.setProperty(k, JSON.stringify(v)); else p.deleteProperty(k); }
// Contatore al giorno: true se si puo ancora
function oggiAncora_(k, massimo) {
  var props = PropertiesService.getScriptProperties();
  var oggi = new Date().toISOString().slice(0, 10);
  var c = String(props.getProperty(k) || '').split('|');
  var n = c[0] === oggi ? Number(c[1]) || 0 : 0;
  if (n >= massimo) return false;
  props.setProperty(k, oggi + '|' + (n + 1));
  return true;
}
function quandoEOra_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy 'alle' HH:mm"); }
function emailRecupero_() { return indirizziEmail_((propJson_(RECUPERO_PROP_) || {}).e)[0] || ''; }

// Google manda al massimo 100 email al giorno, una per destinatario. Le ultime 15 restano ai codici di recupero e agli
// allarmi che contano: chi manda richieste finte o sbaglia apposta non puo consumarle.
function restaPosto_(quanti) {
  try { return MailApp.getRemainingDailyQuota() - (quanti || 1) >= 15; } catch (e) { return true; }
}

// Va all'email di recupero; se non c'e, a quella degli avvisi.
// Due conteggi: i "troppi errori" li puo provocare chiunque, anche apposta, e sono al massimo 10 al giorno. Quelli che
// contano (password cambiata, email di recupero cambiata, codice di riserva usato) non dipendono da loro.
function allarme_(oggetto, testo, conta, a_chi) {
  try {
    var dove = a_chi || emailRecupero_() || indirizziEmail_((propJson_('PV_AVVISI') || {}).e).join(',');
    if (!dove) return false;
    if (!conta && !restaPosto_(dove.split(',').length)) return false;
    if (!oggiAncora_(conta ? 'PV_ALLARMI_SERI' : 'PV_ALLARMI', conta ? 20 : 10)) return false;
    manda_({ to: dove, subject: 'PartVault: ' + oggetto.charAt(0).toLowerCase() + oggetto.slice(1), body: testo + '\n\n' + quandoEOra_(), name: 'PartVault Studio' });
    return true;
  } catch (e) { console.warn('Allarme non partito: ' + e); return false; }
}

// "mario.rossi@gmail.com" -> "m•••@g•••.com": chi e il titolare la riconosce, gli altri no
function maschera_(email) {
  var m = /^(.)[^@]*@(.)[^@]*?(\.[^.@]+)$/.exec(String(email || ''));
  return m ? m[1] + '•••@' + m[2] + '•••' + m[3] : '';
}
function statoRecupero_() {
  var c = propJson_(CODICI_PROP_);
  return { email: maschera_(emailRecupero_()), codici: c && c.h ? c.h.length : 0, creati: (c && c.at) || '' };
}

// Senza chiave: solo la cartella vincolata, come per l'accesso con password
function cartellaGiusta_(req) {
  var id = cleanFolderId_(req.folderId);
  var pin = getPinnedFolderId_();
  return !!id && !!pin && constTimeEq_(id, pin);
}

function mandaCodice_(req, caller) {
  var a = emailRecupero_();
  if (!a) return { ok: false, error: 'Nessuna email di recupero impostata.' };
  var prima = propJson_(COD_EMAIL_PROP_);
  if (prima && Date.now() - prima.dal < 60000) return { ok: false, error: 'Ne ho appena mandato uno. Aspetta un minuto prima di chiederne un altro.' };
  var conto = 'PV_COD_OGGI_' + ((caller && caller.id) || 'nuovi');
  var contoPrima = PropertiesService.getScriptProperties().getProperty(conto) || '';
  if (!oggiAncora_(conto, 5)) return { ok: false, error: 'Per oggi basta: usa un codice di riserva o la SECRET_KEY, oppure riprova domani.' };
  // 8 cifre senza preferenze: si scartano i valori che renderebbero alcune cifre piu probabili
  var cod = '';
  while (cod.length < 8) {
    var h = randomHex_();
    for (var i = 0; i < h.length && cod.length < 8; i += 2) { var v = parseInt(h.substr(i, 2), 16); if (v < 250) cod += v % 10; }
  }
  var nome = caller && caller.nome ? caller.nome : cleanDeviceName_(req.deviceName);
  try {
    manda_({
      to: a, name: 'PartVault Studio', subject: 'Il codice per la password di PartVault',
      body: 'Codice: ' + cod.slice(0, 4) + ' ' + cod.slice(4) + '\n\nVale 10 minuti e una volta sola. Lo ha chiesto "' + nome + '", ' + quandoEOra_() + '.\n\n' +
        'Chi lo scrive cambia la password di tutto il team e diventa Titolare: non dettarlo a nessuno.\n' +
        'Se non lo hai chiesto tu, ignora questa email: senza il codice non succede niente.'
    });
  } catch (e) {
    PropertiesService.getScriptProperties().setProperty(conto, contoPrima); // non partita: non conta
    return erroreEmail_(e);
  }
  var p = randomHex_();
  setPropJson_(COD_EMAIL_PROP_, { p: p, h: sha256Hex_(p + ':' + cod), dal: Date.now(), fino: Date.now() + 10 * 60000, n: 0 });
  return { ok: true, email: maschera_(a) };
}

function entraConCodice_(req, caller) {
  var rlKey = 'pv_rec_fail_' + ((caller && caller.id) || 'nuovi');
  var min = fermo_(rlKey);
  if (min) return troppi_(min);
  var come = '';
  var restano = -1;
  if (/^\d{8}$/.test(String(req.codice || ''))) {
    var c = propJson_(COD_EMAIL_PROP_);
    if (c && Date.now() > c.fino) return { ok: false, scaduto: true, error: 'Il codice è scaduto: fattene mandare un altro.' };
    if (c && constTimeEq_(sha256Hex_(c.p + ':' + req.codice), c.h)) { come = 'email'; setPropJson_(COD_EMAIL_PROP_, null); }
    else if (c) { c.n++; setPropJson_(COD_EMAIL_PROP_, c.n >= 5 ? null : c); } // dopo 5 errori quel codice non vale piu
  } else if (isAuthKey_(req.riserva)) {
    var r = propJson_(CODICI_PROP_) || { h: [] };
    var imp = sha256Hex_(r.p + ':' + req.riserva);
    var resto = r.h.filter(function(x) { return !constTimeEq_(x, imp); });
    if (resto.length < r.h.length) { come = 'riserva'; r.h = resto; restano = resto.length; setPropJson_(CODICI_PROP_, r); }
  }
  if (!come) {
    min = sbagliato_(rlKey, 8);
    if (!min) return { ok: false, codiceErrato: true, error: 'Codice non valido.' };
    allarme_('Troppi codici di recupero sbagliati', 'Qualcuno ha provato troppi codici di recupero ' + chiProva_(caller && caller.id) + '. Per ' + min + ' minuti da li non si puo piu provare.');
    return troppi_(min);
  }
  clearPinFailState_(rlKey);
  var chiave = String(req.secret || '');
  if (caller && caller.id) cambiaDispositivo_(caller.id, function(d) { d.r = TITOLARE_; });
  else chiave = issueDevice_(req.deviceName, TITOLARE_).secret;
  var gettone = randomHex_();
  setPropJson_(RESET_PROP_, { h: sha256Hex_(gettone), fino: Date.now() + 20 * 60000 });
  if (come === 'riserva') allarme_('Usato un codice di riserva', 'Un codice di riserva e stato usato per entrare in PartVault, su "' + (caller ? caller.nome : cleanDeviceName_(req.deviceName)) + '". Ne restano ' + restano + '. Se non sei stato tu, cambia subito la password e scollega quel dispositivo.', true);
  return { ok: true, secret: chiave, reset: gettone, codici: statoRecupero_().codici };
}
function gettoneValido_(gettone) {
  var r = propJson_(RESET_PROP_);
  return !!gettone && !!r && Date.now() < r.fino && constTimeEq_(sha256Hex_(gettone), r.h);
}

// email: undefined = resta com'e, '' = toglila. codici: le impronte dei codici di riserva nuovi.
function impostaRecupero_(req) {
  var out = { ok: true };
  if (req.email !== undefined) {
    var vecchia = emailRecupero_();
    var nuova = indirizziEmail_(req.email)[0] || '';
    if (String(req.email).trim() && !nuova) return { ok: false, error: 'Questo indirizzo email non è valido.' };
    if (nuova !== vecchia) {
      setPropJson_(RECUPERO_PROP_, nuova ? { e: nuova, at: new Date().toISOString() } : null);
      setPropJson_(COD_EMAIL_PROP_, null);
      if (vecchia) allarme_('Email di recupero cambiata', 'Questo indirizzo non serve piu a recuperare la password di PartVault. Se non sei stato tu, cambia subito la password.', true, vecchia);
      if (nuova) {
        try {
          manda_({ to: nuova, name: 'PartVault Studio', subject: 'Email di recupero di PartVault', body: 'Da ora, se dimentichi la password di PartVault, il codice per crearne una nuova arriva qui.\nQui arrivano anche gli allarmi: troppi errori, password cambiata.\n\n' + quandoEOra_() });
          out.mandata = true;
        } catch (e) { out.avviso = erroreEmail_(e).error; }
      }
    }
  }
  if (Array.isArray(req.codici)) {
    var l = req.codici.filter(isAuthKey_).slice(0, 12);
    var p = randomHex_();
    setPropJson_(CODICI_PROP_, l.length ? { p: p, h: l.map(function(x) { return sha256Hex_(p + ':' + x); }), at: new Date().toISOString() } : null);
  }
  out.recupero = statoRecupero_();
  return out;
}

// ---------- Dispositivi ----------
function cambiaDispositivo_(id, fai) {
  var props = PropertiesService.getScriptProperties();
  var raw = id ? props.getProperty(DEVICE_PROP_ + id) : '';
  if (!raw) return null;
  var d = JSON.parse(raw);
  fai(d);
  props.setProperty(DEVICE_PROP_ + id, JSON.stringify(d));
  return d;
}
// Dopo un cambio di password gli altri dispositivi hanno 3 giorni per scrivere quella nuova: poi smettono di
// sincronizzare finche non lo fanno. I dati che hanno gia restano li.
var GIORNI_PER_ALLINEARSI_ = 3;
function tuttiDaAllineare_(tranne) {
  var ora = new Date().toISOString();
  listDevices_().forEach(function(d) { if (d.id !== tranne) cambiaDispositivo_(d.id, function(x) { if (!x.da) x.da = ora; }); });
}

function listDevices_() {
  var all = PropertiesService.getScriptProperties().getProperties();
  var out = [];
  for (var k in all) {
    if (k.indexOf(DEVICE_PROP_) !== 0) continue;
    try {
      var d = JSON.parse(all[k]);
      out.push({ id: k.slice(DEVICE_PROP_.length), name: d.n || 'Dispositivo', createdAt: d.c || '', lastSeenAt: d.s || d.c || '', ruolo: ruoloDi_(d), daAllineare: d.da || '', app: d.a || '', via: d.u || '' });
    } catch (e) {}
  }
  out.sort(function(a, b) { return a.lastSeenAt < b.lastSeenAt ? 1 : -1; });
  return out;
}

function issueDevice_(name, ruolo) {
  var props = PropertiesService.getScriptProperties();
  var list = listDevices_();
  // Oltre il limite esce quello che non si vede da piu tempo
  for (var i = MAX_DEVICES_ - 1; i < list.length; i++) props.deleteProperty(DEVICE_PROP_ + list[i].id);
  var id = randomHex_().slice(0, 12);
  var key = randomHex_();
  var now = new Date().toISOString();
  props.setProperty(DEVICE_PROP_ + id, JSON.stringify({ h: sha256Hex_(key), n: cleanDeviceName_(name), c: now, s: now, r: ruolo === COLLABORATORE_ ? COLLABORATORE_ : TITOLARE_ }));
  return { id: id, secret: DEVICE_KEY_PREFIX_ + id + '.' + key };
}

// Chi sta chiamando: { master: true } con la SECRET_KEY, { id: ... } con la chiave di un dispositivo.
function authCaller_(secret) {
  var s = String(secret || '');
  if (!s) return null;
  if (s.indexOf(DEVICE_KEY_PREFIX_) !== 0) return constTimeEq_(s, getSecretKey_()) ? { master: true, id: '', ruolo: TITOLARE_ } : null;
  var m = /^pvd1\.([a-f0-9]{12})\.([a-f0-9]{64})$/.exec(s);
  if (!m) return null;
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props.getProperty(DEVICE_PROP_ + m[1]);
    var d = raw ? JSON.parse(raw) : null;
    if (!d || !constTimeEq_(sha256Hex_(m[2]), String(d.h))) return null;
    // "Ultimo uso" si scrive al massimo due volte al giorno
    if (Date.now() - (Date.parse(d.s) || 0) > 12 * 3600 * 1000) {
      d.s = new Date().toISOString();
      try { props.setProperty(DEVICE_PROP_ + m[1], JSON.stringify(d)); } catch (e1) {}
    }
    return { master: false, id: m[1], nome: d.n || '', ruolo: ruoloDi_(d), da: d.da || '', app: d.a || '', via: d.u || '' };
  } catch (e) { return null; }
}

// Un dispositivo scollegato con "cancella anche i dati" lo scopre alla prima chiamata. L'ordine vale solo
// per chi presenta la sua vecchia chiave: nessuno puo farlo arrivare a un altro.
function deveCancellare_(secret) {
  var m = /^pvd1\.([a-f0-9]{12})\.([a-f0-9]{64})$/.exec(String(secret || ''));
  if (!m) return false;
  try {
    var v = JSON.parse(PropertiesService.getScriptProperties().getProperty(VIA_PROP_ + m[1]) || 'null');
    return !!v && constTimeEq_(sha256Hex_(m[2]), String(v.h));
  } catch (e) { return false; }
}

function scollega_(id, cancella) {
  var props = PropertiesService.getScriptProperties();
  if (cancella) {
    var d = {};
    try { d = JSON.parse(props.getProperty(DEVICE_PROP_ + id) || '{}'); } catch (e) {}
    var via = Object.keys(props.getProperties()).filter(function(k) { return k.indexOf(VIA_PROP_) === 0; });
    if (via.length >= 100) via.slice(0, via.length - 99).forEach(function(k) { props.deleteProperty(k); });
    if (d.h) props.setProperty(VIA_PROP_ + id, JSON.stringify({ h: d.h, at: new Date().toISOString() }));
  }
  props.deleteProperty(DEVICE_PROP_ + id);
}

// Da eseguire a mano dall'editor di Apps Script se la password e andata persa.
function azzeraPasswordTeam() {
  PropertiesService.getScriptProperties().deleteProperty(TEAM_PWD_PROP_);
  ['pv_pwd_fail_nuovi', 'pv_rec_fail_nuovi', CHIAVE_FAIL_].forEach(clearPinFailState_);
}

// Da eseguire a mano: toglie l'accesso a tutti i dispositivi. Per rientrare serve la password.
function scollegaTuttiIDispositivi() {
  var props = PropertiesService.getScriptProperties();
  listDevices_().forEach(function(d) { props.deleteProperty(DEVICE_PROP_ + d.id); });
}

function getPubCacheKeys_(folderId) {
  var clean = String(folderId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return {
    meta: 'pv_pub_v4_meta_' + clean,
    chunkPrefix: 'pv_pub_v4_c_' + clean + '_',
    logo: 'pv_pub_logo_v4_' + clean,
    legacyMain: 'pv_pub_v2_' + clean,
    legacyLogo: 'pv_pub_logo_v2_' + clean
  };
}

function invalidatePublicCatalogCache_(folderId) {
  try {
    var keys = getPubCacheKeys_(folderId);
    var cache = CacheService.getScriptCache();
    var toRemove = [keys.meta, keys.logo, keys.legacyMain, keys.legacyLogo];
    for (var i = 0; i < 12; i++) toRemove.push(keys.chunkPrefix + i);
    cache.removeAll(toRemove);
  } catch (e) {}
}

function loadPublicCatalogCached_(folderId) {
  var keys = getPubCacheKeys_(folderId);
  var cache = null;
  try { cache = CacheService.getScriptCache(); } catch (e) { cache = null; }

  if (cache) {
    try {
      var rawMeta = cache.get(keys.meta);
      if (rawMeta) {
        var meta = JSON.parse(rawMeta);
        var nChunks = Number(meta && meta.chunks) || 0;
        if (nChunks > 0 && nChunks <= 12) {
          var chunkKeys = [];
          for (var ci = 0; ci < nChunks; ci++) chunkKeys.push(keys.chunkPrefix + ci);
          var got = cache.getAll(chunkKeys);
          var joined = '';
          var complete = true;
          for (var cj = 0; cj < nChunks; cj++) {
            var partStr = got[chunkKeys[cj]];
            if (typeof partStr !== 'string') { complete = false; break; }
            joined += partStr;
          }
          if (complete && joined) {
            var jsonStr = joined;
            if (meta.gzip) {
              var gzBytes = Utilities.base64Decode(joined);
              jsonStr = Utilities.ungzip(Utilities.newBlob(gzBytes, 'application/x-gzip')).getDataAsString('UTF-8');
            }
            var parsedHit = JSON.parse(jsonStr);
            if (parsedHit && parsedHit.payload && parsedHit.allowedPhotoIds) {
              if (meta.hasSeparateLogo) {
                var cachedLogo = cache.get(keys.logo) || '';
                if (cachedLogo) parsedHit.payload.customLogo = cachedLogo;
              }
              return { ok: true, cached: true, payload: parsedHit.payload, allowedPhotoIds: parsedHit.allowedPhotoIds };
            }
          }
        }
      }
    } catch (cErr) {}
  }

  var pubRoot = DriveApp.getFolderById(folderId);
  var pubDirCache = {};
  var pubAssetDir = findSubfolder(pubRoot, 'Asset', pubDirCache);
  if (!pubAssetDir) return { ok: false, error: 'Catalogo non ancora pubblicato.' };
  var pubCatFile = findFileByName(pubAssetDir, 'partvault_catalog.json');
  if (!pubCatFile) return { ok: false, error: 'Catalogo non ancora pubblicato.' };
  var pubParsed = JSON.parse(pubCatFile.getBlob().getDataAsString('UTF-8') || '{}');
  var built = buildSanitizedPublicPayload_(pubParsed, pubCatFile.getLastUpdated().toISOString());

  if (cache) {
    try {
      var logoStr = built.payload.customLogo || '';
      var hasSepLogo = false;
      var payloadForCache = {
        ok: true,
        updatedAt: built.payload.updatedAt,
        companyName: built.payload.companyName,
        customLogo: '',
        whatsappNumber: built.payload.whatsappNumber,
        catalogSubtitle: built.payload.catalogSubtitle,
        vetrina: built.payload.vetrina,
        richieste: true,
        items: built.payload.items
      };
      if (logoStr && logoStr.length < 95000) {
        cache.put(keys.logo, logoStr, 300);
        hasSepLogo = true;
      } else if (!logoStr) {
        cache.remove(keys.logo);
      }
      var mainStr = JSON.stringify({
        payload: payloadForCache,
        allowedPhotoIds: built.allowedPhotoIds
      });
      var isGzip = false;
      var storeStr = mainStr;
      try {
        var gzBlob = Utilities.gzip(Utilities.newBlob(mainStr, 'application/json', 'pub.json'));
        var gzB64 = Utilities.base64Encode(gzBlob.getBytes());
        if (gzB64.length < mainStr.length) {
          storeStr = gzB64;
          isGzip = true;
        }
      } catch (gzErr) {}

      var CHUNK_SIZE = 85000;
      var totalChunks = Math.ceil(storeStr.length / CHUNK_SIZE);
      if (totalChunks >= 1 && totalChunks <= 12) {
        var putMap = {};
        for (var k = 0; k < totalChunks; k++) {
          putMap[keys.chunkPrefix + k] = storeStr.slice(k * CHUNK_SIZE, (k + 1) * CHUNK_SIZE);
        }
        putMap[keys.meta] = JSON.stringify({
          chunks: totalChunks,
          gzip: isGzip,
          hasSeparateLogo: hasSepLogo
        });
        cache.putAll(putMap, 300);
      }
    } catch (wErr) {}
  }

  return { ok: true, cached: false, payload: built.payload, allowedPhotoIds: built.allowedPhotoIds };
}

function makePublicPartId_(rawId) {
  var s = String(rawId || '');
  var h = 0x811c9dc5;
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul ? Math.imul(h, 0x01000193) : ((h * 16777619) >>> 0);
  }
  return 'P-' + ((h >>> 0).toString(16).toUpperCase().padStart ? (h >>> 0).toString(16).toUpperCase().padStart(8, '0') : ('00000000' + (h >>> 0).toString(16).toUpperCase()).slice(-8));
}

function isPartPublicVisible_(part, hideWip) {
  if (!part || part.deleted) return false;
  var st = String(part.status || '').trim();
  if (st === 'Da sistemare') return false;
  if (hideWip && (st === 'In revisione' || st === 'Bozza' || st === 'Prototipo')) return false;
  return true;
}

// v9.6.0: gli altri attrezzi su cui va bene lo stesso ricambio (solo marca e modello)
function publicCompat_(lista) {
  var out = [];
  var src = Array.isArray(lista) ? lista : [];
  for (var i = 0; i < src.length && out.length < 60; i++) {
    var b = String((src[i] && src[i].brand) || '').trim().slice(0, 80);
    if (b) out.push({ brand: b, model: String(src[i].model || '').trim().slice(0, 80) });
  }
  return out;
}

// Le immagini create dal 3D: l'immagine ferma e il giro. Il file 3D non esce mai da qui.
function giroPubblico_(g) {
  if (!g || !g.fotoDrive) return null;
  var box = (Array.isArray(g.box) ? g.box : []).slice(0, 4).map(function(x) { return Math.round((Number(x) || 0) * 10) / 10; });
  return { foto: String(g.fotoDrive), giro: String(g.giroDrive || ''), n: Number(g.n) || 0, col: Number(g.col) || 0, box: box, v: Number(g.v) || 1 };
}

// Pezzi a scaffale gia promessi a un ordine: il cliente vede "Pronto" solo se ne resta almeno uno libero.
// Stesso conto di conti_ordini.js nell'app.
function impegnati_(coda) {
  var out = {};
  (Array.isArray(coda) ? coda : []).forEach(function(j) {
    if (!j || j.deleted || !j.fromStock || j.status === 'Completato') return;
    out['p' + j.partId] = (out['p' + j.partId] || 0) + Math.max(1, parseInt(j.qty || 1, 10) || 1);
  });
  return out;
}

function buildSanitizedPublicPayload_(rawCat, modifiedTime) {
  var ss = (rawCat && rawCat.studioSettings && typeof rawCat.studioSettings === 'object') ? rawCat.studioSettings : {};
  var sb = (rawCat && rawCat.studioBrand && typeof rawCat.studioBrand === 'object') ? rawCat.studioBrand : {};
  var hideWip = ss.hideWipInClientMode !== false;
  var parts = (rawCat && Array.isArray(rawCat.parts)) ? rawCat.parts : [];
  var publicItems = [];
  var allowedPhotoIds = {};
  var impegnati = impegnati_(rawCat && rawCat.printQueue);

  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (!isPartPublicVisible_(p, hideWip)) continue;
    var photosRaw = Array.isArray(p.photos) ? p.photos : [];
    var pubPhotos = [];
    for (var j = 0; j < photosRaw.length; j++) {
      var ph = photosRaw[j];
      if (ph && ph.driveFileId) {
        var fid = String(ph.driveFileId).trim();
        if (fid) {
          pubPhotos.push({ fileId: fid, isCover: !!ph.isCover });
          allowedPhotoIds[fid] = true;
        }
      }
    }
    var numPrice = (p.price !== '' && p.price !== null && p.price !== undefined && !isNaN(Number(p.price)) && Number(p.price) > 0)
      ? Number(p.price)
      : null;
    var stockVal = Number(p.stock);
    var availableNow = (p.stock !== '' && p.stock !== null && p.stock !== undefined && !isNaN(stockVal) && stockVal > (impegnati['p' + p.id] || 0));
    var giro = giroPubblico_(p.giro);
    if (giro) {
      allowedPhotoIds[giro.foto] = true;
      if (giro.giro) allowedPhotoIds[giro.giro] = true;
    }
    publicItems.push({
      pubId: makePublicPartId_(p.id),
      name: String(p.name || 'Prodotto').trim(),
      brand: String(p.brand || '').trim(),
      model: String(p.model || '').trim(),
      compat: publicCompat_(p.compat),
      dimensions: String(p.dimensions || '').trim(),
      price: numPrice,
      availableNow: availableNow,
      description: String(p.clientNotes || '').trim(),
      photos: pubPhotos,
      giro: giro
    });
  }

  var waClean = String(ss.whatsappNumber || '').replace(/[^0-9]/g, '');
  return {
    allowedPhotoIds: allowedPhotoIds,
    payload: {
      ok: true,
      updatedAt: String(modifiedTime || ''),
      companyName: String(ss.companyName || 'PartVault Studio').trim() || 'PartVault Studio',
      customLogo: (typeof sb.customLogo === 'string' && sb.customLogo.length <= 160000) ? sb.customLogo : '',
      whatsappNumber: waClean,
      catalogSubtitle: String(ss.catalogSubtitle || '').trim(),
      vetrina: {
        chi: String(ss.vetrinaChi || '').trim().slice(0, 600),
        citta: String(ss.vetrinaCitta || '').trim().slice(0, 80),
        telefono: String(ss.vetrinaTelefono || '').trim().slice(0, 40),
        email: String(ss.vetrinaEmail || '').trim().slice(0, 120),
        titolare: String(ss.vetrinaTitolare || '').trim().slice(0, 200),
        privacy: String(ss.vetrinaPrivacy || '').trim().slice(0, 6000),
        mesi: mesiRichieste_(ss.richiesteMesi),
        avvisi: indirizziEmail_(ss.avvisiEmail).length > 0 // l'informativa dice che una copia arriva per email
      },
      richieste: true,
      items: publicItems
    }
  };
}

function getGeminiApiKey_() { return ricordato_('GEMINI_API_KEY', GEMINI_API_KEY, 'INSERISCI_CHIAVE_GEMINI'); }

function parseGeminiJsonServer_(text) {
  var clean = String(text || '').trim();
  var fence = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) clean = fence[1].trim();
  var start = clean.indexOf('{');
  var end = clean.lastIndexOf('}');
  if (start >= 0 && end > start) clean = clean.slice(start, end + 1);
  return JSON.parse(clean);
}

function invokeGeminiVisionOnce_(apiKey, model, imageBase64, labelCropBase64, inventoryCatalog, extraImageBase64, colorHint, refPhotos) {
  var hasCrop = !!(labelCropBase64 && String(labelCropBase64).length > 100);
  var hasExtra = !!(extraImageBase64 && String(extraImageBase64).length > 100);
  var refs = Array.isArray(refPhotos) ? refPhotos.filter(function(x) { return x && x.code && x.imageBase64 && String(x.imageBase64).length > 100; }).slice(0, 3) : [];
  var invText = String(inventoryCatalog || '').trim().slice(0, 9500);
  var colHintStr = String(colorHint || '').trim().slice(0, 140);
  var imgDesc = hasCrop && hasExtra
    ? 'queste TRE foto della stessa bobina (1: ritaglio HD dell\'etichetta; 2: vista intera angolazione 1; 3: seconda angolazione / retro).'
    : (hasCrop
      ? 'queste DUE foto della stessa bobina (1: ritaglio HD dell\'etichetta; 2: vista intera della bobina per colore reale del filo e tipo di rocchetto).'
      : (hasExtra
        ? 'queste DUE angolazioni della stessa bobina di filamento 3D.'
        : 'questa foto di una bobina / etichetta di filamento 3D.'));
  var promptLines = [
    'Sei un esperto di filamenti per stampa 3D. Analizza ' + imgDesc,
    'PASSO 1 (OBBLIGATORIO): Trascrivi in "rawLabelText" tutte le parole, sigle, numeri, SKU a 5 cifre e codici effettivamente leggibili sull\'etichetta senza inventare nulla.',
    'PASSO 2: Da quella trascrizione e dall\'aspetto del filo/rocchetto compila marca, linea, materiale, colore, peso, temperature e barcodeOrSku.'
  ];
  if (colHintStr) {
    promptLines.push('Colore reale campionato dal mirino calibrato sul filo (utile contro dominanti LED): ' + colHintStr + '.');
  }
  if (refs.length > 0) {
    promptLines.push('In fondo alle immagini trovi anche ' + refs.length + ' FOTO DI RIFERIMENTO di bobine gia salvate in officina (ciascuna preceduta dal suo CODICE): confrontale visivamente (etichetta, font, rocchetto, tono colore) con la bobina fotografata.');
  }
  if (invText) {
    promptLines.push(
      '',
      'INVENTARIO BOBINE OFFICINA (pre-ordinato per affinita; formato: CODICE | Marca | Materiale | Colore | Posizione | Barcode):',
      invText,
      'Confronta la bobina in foto con questo inventario tenendo conto di sinonimi IT/EN (es. Charcoal/Jet Black = Nero/Grigio Scuro, Jade White = Bianco, PETG-HF = PETG HF). Inserisci in "topCandidates" fino a 3 possibili corrispondenze dall\'elenco ordinate per probabilita (usa SOLO codici presenti nell\'elenco). Se il primo candidato e chiaramente corretto inseriscilo anche in "matchedSpoolCode" con "matchConfidence" (0-100) e "matchReason". Se non corrisponde lascia "matchedSpoolCode" vuoto "".'
    );
  }
  promptLines.push(
    '',
    'Restituisci ESCLUSIVAMENTE un oggetto JSON valido con queste chiavi esatte:',
    '{',
    '  "rawLabelText": "trascrizione letterale del testo leggibile sull\'etichetta",',
    '  "brand": "marca esatta es. Bambu Lab, Sunlu, eSUN, Polymaker, Prusament, Elegoo, Creality, Overture, Eryone, QIDI oppure stringa vuota",',
    '  "line": "linea/serie es. PLA Basic, PLA Matte, PETG HF, PETG-CF, PAHT-CF, PolyLite PLA oppure stringa vuota",',
    '  "material": "materiale normalizzato es. PLA, PLA Matte, PLA Silk, PLA+, PETG, PETG HF, PETG-CF, ASA, ABS, PA6-CF, PAHT-CF, TPU 95A, PC",',
    '  "colorName": "nome colore in italiano chiaro es. Nero, Grigio Antracite, Bianco, Rosso, Blu, Verde, Trasparente",',
    '  "colorHex": "colore esadecimale stimato del filamento es. #2B2F36 oppure stringa vuota",',
    '  "weightGrams": 1000,',
    '  "spoolType": "plastic | cardboard | refill | unknown",',
    '  "nozzleTemp": "es. 230-250°C oppure stringa vuota",',
    '  "bedTemp": "es. 70-80°C oppure stringa vuota",',
    '  "barcodeOrSku": "eventuale codice EAN/UPC o SKU a 5 cifre letto sull\'etichetta oppure stringa vuota",',
    '  "confidence": 0-100,',
    '  "matchedSpoolCode": "CODICE esatto dall\'inventario officina se corrisponde, altrimenti stringa vuota",',
    '  "matchConfidence": 0,',
    '  "matchReason": "breve motivazione del match in italiano oppure stringa vuota",',
    '  "topCandidates": [{"code": "CODICE", "confidence": 85, "reason": "differenza chiave o motivo"}]',
    '}',
    'Se un campo non e leggibile usa "" (o null per weightGrams). Non inventare codici fuori elenco.'
  );
  var prompt = promptLines.join('\n');

  var reqParts = [{ text: prompt }];
  if (hasCrop) {
    reqParts.push({ text: 'FOTO 1 — Ritaglio ravvicinato etichetta:' });
    reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: String(labelCropBase64) } });
  }
  reqParts.push({ text: hasCrop ? 'FOTO 2 — Vista intera della bobina:' : 'FOTO — Bobina da riconoscere:' });
  reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: String(imageBase64) } });
  if (hasExtra) {
    reqParts.push({ text: 'FOTO EXTRA — Seconda angolazione della stessa bobina:' });
    reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: String(extraImageBase64) } });
  }
  for (var ri = 0; ri < refs.length; ri++) {
    reqParts.push({ text: 'RIFERIMENTO OFFICINA ' + String(refs[ri].code) + ':' });
    reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: String(refs[ri].imageBase64) } });
  }

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  var sendReq = function(useHighRes) {
    var genCfg = {
      temperature: 0.1,
      maxOutputTokens: 8192, // il ragionamento del modello conta nel limite: con 1280 la risposta usciva tagliata
      responseMimeType: 'application/json'
    };
    if (useHighRes) genCfg.mediaResolution = 'MEDIA_RESOLUTION_HIGH';
    return UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': apiKey },
      payload: JSON.stringify({ contents: [{ parts: reqParts }], generationConfig: genCfg }),
      muteHttpExceptions: true
    });
  };
  var res = sendReq(true);
  var code = res.getResponseCode();
  var bodyTxt = res.getContentText() || '';
  if (code === 400 && /mediaResolution|Unknown name/i.test(bodyTxt)) {
    res = sendReq(false);
    code = res.getResponseCode();
    bodyTxt = res.getContentText() || '';
  }
  if (code < 200 || code >= 300) {
    var errMsg = 'Errore Gemini HTTP ' + code;
    try {
      var errObj = JSON.parse(bodyTxt);
      if (errObj && errObj.error && errObj.error.message) errMsg = errObj.error.message;
    } catch (pe) {}
    return { ok: false, httpStatus: code, error: errMsg };
  }
  var data = JSON.parse(bodyTxt);
  var parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  var outTxt = '';
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] && parts[i].text && !parts[i].thought) outTxt += parts[i].text + '\n';
  }
  if (!outTxt.trim()) return { ok: false, httpStatus: 500, error: 'Risposta vuota da Gemini Vision.' };
  var parsed = parseGeminiJsonServer_(outTxt);
  return { ok: true, result: parsed, modelUsed: model };
}

// v9.4.0: l'AI legge soltanto l'etichetta. A quale bobina corrisponda lo decide l'app,
// confrontando i dati letti con il magazzino.
function leggiEtichettaGemini_(apiKey, model, labelBase64, imageBase64, semplice) {
  var richiesta = [
    'Le foto mostrano la stessa bobina di filamento per stampa 3D: la prima è l\'etichetta raddrizzata, la seconda la bobina intera.',
    'Trascrivi quello che è scritto sull\'etichetta. Non dedurre e non completare: se una cosa non si legge lascia la stringa vuota.',
    'testo: tutte le parole e i numeri leggibili, riga per riga.',
    'marca: il produttore scritto sull\'etichetta.',
    'linea: il nome del prodotto così come è scritto (per esempio "PETG HF", "PolyTerra PLA", "Hyper PLA").',
    'materiale: la sigla del polimero con la variante (PLA, PLA Matte, PETG HF, PETG-CF, ASA, TPU 95A).',
    'colore: il nome del colore come è scritto sull\'etichetta, nella lingua originale.',
    'codice: il codice a 5 cifre del filamento Bambu Lab, se c\'è.',
    'peso: i grammi di filamento, solo il numero.',
    'filo: il colore esadecimale del filo avvolto visto nella seconda foto, corretto per la luce.',
    'leggibile: da 0 a 100, quanto l\'etichetta è leggibile.'
  ].join('\n');
  if (semplice) richiesta += '\nRispondi solo con un oggetto JSON con queste chiavi.';
  var parti = [{ text: richiesta }];
  if (labelBase64) parti.push({ inline_data: { mime_type: 'image/jpeg', data: labelBase64 } });
  parti.push({ inline_data: { mime_type: 'image/jpeg', data: imageBase64 } });
  var gen = { maxOutputTokens: 8192, responseMimeType: 'application/json' };
  if (!semplice) {
    var campi = ['testo', 'marca', 'linea', 'materiale', 'colore', 'codice', 'peso', 'filo'];
    var prop = { leggibile: { type: 'NUMBER' } };
    for (var i = 0; i < campi.length; i++) prop[campi[i]] = { type: 'STRING' };
    gen.responseSchema = { type: 'OBJECT', properties: prop, required: ['testo', 'marca', 'materiale', 'colore'] };
    gen.thinkingConfig = { thinkingLevel: 'low' };
  }
  var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': apiKey },
    payload: JSON.stringify({ contents: [{ parts: parti }], generationConfig: gen }),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var corpo = res.getContentText() || '';
  if (code < 200 || code >= 300) {
    var msg = 'Errore Gemini HTTP ' + code;
    try { msg = JSON.parse(corpo).error.message || msg; } catch (e1) {}
    return { ok: false, httpStatus: code, error: msg };
  }
  var cand = (JSON.parse(corpo).candidates || [])[0] || {};
  var pezzi = (cand.content && cand.content.parts) || [];
  var testo = '';
  for (var k = 0; k < pezzi.length; k++) if (pezzi[k] && pezzi[k].text && !pezzi[k].thought) testo += pezzi[k].text;
  var a = testo.indexOf('{');
  var b = testo.lastIndexOf('}');
  if (a < 0 || b <= a) return { ok: false, httpStatus: 500, error: 'Risposta di Gemini vuota o tagliata.' };
  try {
    return { ok: true, result: JSON.parse(testo.slice(a, b + 1)), modelUsed: model };
  } catch (e2) {
    return { ok: false, httpStatus: 500, error: 'Risposta di Gemini non leggibile.' };
  }
}

function cleanSeg(name, fallback) {
  var c = String(name || '').replace(/[\/\\:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
  return c || (fallback || '');
}

function getOrCreateSubfolder(parentFolder, name, cache) {
  var key = parentFolder.getId() + '::' + name;
  if (cache && cache[key]) return cache[key];
  var it = parentFolder.getFoldersByName(name);
  var dir = it.hasNext() ? it.next() : parentFolder.createFolder(name);
  if (cache) cache[key] = dir;
  return dir;
}

function findSubfolder(parentFolder, name, cache) {
  if (!parentFolder || !name) return null;
  var key = parentFolder.getId() + '::' + name;
  if (cache && cache.hasOwnProperty(key)) return cache[key];
  var it = parentFolder.getFoldersByName(name);
  var dir = it.hasNext() ? it.next() : null;
  if (cache) cache[key] = dir;
  return dir;
}

function resolveProjectFolder(root, brandFolder, modelFolder, projectFolder, legacySub, createIfMissing, cache, useLegacyRoot) {
  var bClean = cleanSeg(brandFolder, 'Generale');
  var mClean = cleanSeg(modelFolder, 'Universale');
  var pClean = cleanSeg(projectFolder, '');

  if (pClean) {
    var baseParent = root;
    if (!useLegacyRoot) {
      baseParent = createIfMissing ? getOrCreateSubfolder(root, 'Progetti', cache) : findSubfolder(root, 'Progetti', cache);
      if (!baseParent) return null;
    }
    var bDir = createIfMissing ? getOrCreateSubfolder(baseParent, bClean, cache) : findSubfolder(baseParent, bClean, cache);
    if (!bDir) return null;
    var mDir = createIfMissing ? getOrCreateSubfolder(bDir, mClean, cache) : findSubfolder(bDir, mClean, cache);
    if (!mDir) return null;
    return createIfMissing ? getOrCreateSubfolder(mDir, pClean, cache) : findSubfolder(mDir, pClean, cache);
  }

  var sName = cleanSeg(legacySub, 'File');
  var parent = root;
  var rawBrand = cleanSeg(brandFolder, '');
  if (rawBrand) {
    parent = createIfMissing ? getOrCreateSubfolder(root, rawBrand, cache) : findSubfolder(root, rawBrand, cache);
    if (!parent) return null;
  }
  return createIfMissing ? getOrCreateSubfolder(parent, sName, cache) : findSubfolder(parent, sName, cache);
}

function findFileByName(folder, name) {
  if (!folder || !name) return null;
  var it = folder.getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}

// ---------- Archivio: quello che si elimina non va nel cestino (v11.0.0) ----------
// Un progetto eliminato si sposta intero in "Progetti eliminati", con i suoi file e la scheda. Google non lo
// cancella dopo 30 giorni come fa col cestino, e lo script non svuota mai quella cartella.
var ARCHIVIO_ = 'Progetti eliminati';
var FILE_TOLTI_ = 'File tolti dai progetti';
var COPIE_ = 'Copie di sicurezza';
var SCHEDA_ = 'scheda.json';

function oraNome_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH.mm');
}

// Un file sostituito o tolto da una scheda. Se quello nuovo e identico (stesso peso) il vecchio e un doppione.
function mettiVia_(root, file, progetto, cache, pesoNuovo) {
  try {
    var rifatta = /_(vetrina|giro)\.(webp|png)$/.test(file.getName()); // le immagini create dal 3D si rifanno quando serve
    if (rifatta || (pesoNuovo !== undefined && file.getSize() === pesoNuovo)) { file.setTrashed(true); return true; }
    var dir = getOrCreateSubfolder(getOrCreateSubfolder(getOrCreateSubfolder(root, ARCHIVIO_, cache), FILE_TOLTI_, cache), cleanSeg(progetto, 'Senza progetto'), cache);
    file.moveTo(dir);
    return true;
  } catch (e) {
    console.warn('File non spostato in archivio, resta dov\'era: ' + e);
    return false;
  }
}

// Il catalogo si scrive solo con writeCatalog, che controlla ruoli ed eliminazioni. Da qui non si carica e non si toglie,
// e nelle cartelle che gestisce lo script non si carica niente.
var CATALOGO_ = ['partvault_catalog.json', 'catalogo_partvault.csv'];
function vietato_(item) {
  if (CATALOGO_.indexOf(String((item && item.name) || '').trim().toLowerCase()) !== -1) return 'Il catalogo si aggiorna solo con la sincronizzazione.';
  if (item && !cleanSeg(item.projectFolder, '')) {
    var prima = cleanSeg(item.brandFolder, '') || cleanSeg(item.subfolder, 'File');
    if (prima === ARCHIVIO_ || prima === RICHIESTE_) return 'In questa cartella scrive solo lo script.';
  }
  return '';
}

function dentroCartella_(file, nome) {
  try {
    var su = file.getParents();
    for (var liv = 0; liv < 3 && su.hasNext(); liv++) {
      var c = su.next();
      if (c.getName() === nome) return true;
      su = c.getParents();
    }
  } catch (e) {}
  return false;
}

function archiviatiDiRecente_(chiavi) {
  var props = PropertiesService.getScriptProperties();
  var l = [];
  try { l = JSON.parse(props.getProperty('PV_ARCHIVIATI') || '[]'); } catch (e) {}
  if (chiavi) props.setProperty('PV_ARCHIVIATI', JSON.stringify(l.concat(chiavi).slice(-60)));
  return l;
}

function leggiCatalogo_(root, cache) {
  var dir = findSubfolder(root, 'Asset', cache);
  var f = dir ? findFileByName(dir, 'partvault_catalog.json') : null;
  try { return f ? JSON.parse(f.getBlob().getDataAsString('UTF-8') || 'null') : null; } catch (e) { return null; }
}

// "Spostato" lo dice l'app: qui si controlla sul catalogo, altrimenti basterebbe dirlo per far sparire dei file.
// Quello che non torna si conta come un'eliminazione: per un Titolare vale il freno, un Collaboratore non puo.
function controllaSpostati_(catalogo, spostati, ids, caller) {
  var per = {};
  ((catalogo && catalogo.parts) || []).forEach(function(p) { if (p && p.id) per[String(p.id)] = p; });
  var cerca = function(id) { return per.hasOwnProperty(id) ? per[id] : null; };
  var sua = function(cartella, id) { return cartella === id || cartella.indexOf(id + '_') === 0; };
  var prese = {};
  for (var da in spostati) {
    var c = cleanSeg(spostati[da].projectFolder, '');
    var p = cerca(da);
    var a = p && p.deleted ? arrivo_(cerca, p) : null;
    if (a && sua(c, cleanSeg(a.id, ''))) continue; // il catalogo su Drive lo sa gia
    if (caller.ruolo !== TITOLARE_) return { ok: false, dopo: true, error: 'Il cambio di codice non è ancora nel catalogo: i file si spostano alla prossima sincronizzazione.' };
    if (!p || p.deleted) continue;
    var occupata = Object.keys(per).some(function(id) { return id !== da && !per[id].deleted && sua(c, cleanSeg(id, '')) && !sua(c, cleanSeg(da, '')); });
    if (!c || prese[c] || occupata) delete spostati[da]; else prese[c] = true;
  }
  if (caller.ruolo !== TITOLARE_ && ids.some(function(x) { return !spostati[x]; })) return { ok: false, soloTitolare: true, error: 'Eliminare un progetto lo può fare solo un dispositivo Titolare.' };
  return null;
}

function eliminaInArchivio_(root, rootId, req, caller, cache) {
  var items = Array.isArray(req.files) ? req.files : [];
  var ids = (Array.isArray(req.deletedPartIds) ? req.deletedPartIds : []).map(String);
  var tieni = {};
  (Array.isArray(req.tieni) ? req.tieni : []).forEach(function(x) { tieni[String(x)] = true; });
  var spostati = {};
  (Array.isArray(req.spostati) ? req.spostati : []).forEach(function(x) { if (x && x.da) spostati[String(x.da)] = x.a || {}; });
  var catalogo = ids.length ? leggiCatalogo_(root, cache) : null;
  var esito = controllaSpostati_(catalogo, spostati, ids, caller);
  if (esito) return esito;
  // Prima di spostare un solo file: se sono tanti ci vuole la conferma
  var fermo = freno_(ids.filter(function(x) { return !spostati[x]; }).map(function(x) { return { id: x, name: ((req.schede || {})[x] || {}).name }; }), caller, req);
  if (fermo) return fermo;
  var insideCache = {};
  var daSvuotare = [];
  var contati = 0;
  var raccolti = {}; // id del progetto -> file trovati fuori dalla sua cartella

  // Il codice piu lungo che corrisponde, tra tutti quelli del catalogo: eliminando PAN-1 non si toccano
  // i file di PAN-1_BIS
  var daTogliere = {};
  ids.forEach(function(x) { daTogliere[x] = true; });
  var codici = ids.concat(((catalogo && catalogo.parts) || []).map(function(p) { return String((p && p.id) || ''); }).filter(Boolean));
  var progettoDi = function(nome) {
    if (!ids.length) return '';
    var scelto = '';
    for (var p = 0; p < codici.length; p++) {
      if (codici[p].length > scelto.length && (nome === codici[p] || nome.indexOf(codici[p] + '_') === 0)) scelto = codici[p];
    }
    return daTogliere[scelto] ? scelto : '';
  };
  var togli = function(file, progetto) {
    if (tieni[file.getId()] || file.isTrashed() || CATALOGO_.indexOf(file.getName()) !== -1) return;
    var copia = dentroCartella_(file, COPIE_);
    if (copia && caller.ruolo === COLLABORATORE_) return; // le copie di sicurezza le sfoltisce un Titolare
    var genitori = file.getParents();
    while (genitori.hasNext()) daSvuotare.push(genitori.next());
    if (copia) { file.setTrashed(true); contati++; return; }
    var pid = progettoDi(String(progetto || '')) || progettoDi(file.getName());
    if (pid && spostati[pid] && caller.ruolo === TITOLARE_) { file.setTrashed(true); contati++; return; } // ricaricato nella cartella nuova
    if (pid && spostati[pid]) { if (mettiVia_(root, file, progetto, cache)) contati++; return; }
    if (pid) { (raccolti[pid] = raccolti[pid] || []).push(file); return; }
    if (mettiVia_(root, file, progetto, cache)) contati++;
  };

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var file = null;
    if (it.fileId) {
      try {
        file = DriveApp.getFileById(it.fileId);
        if (file.isTrashed() || !isFileInsideRoot_(file, rootId, insideCache)) file = null;
      } catch (eId) { file = null; }
    }
    if (file) { togli(file, it.projectFolder); continue; }
    if (!it.name) continue;
    var dirs = [];
    if (it.projectFolder) {
      dirs.push(resolveProjectFolder(root, it.brandFolder || '', it.modelFolder || '', it.projectFolder, '', false, cache, false));
      dirs.push(resolveProjectFolder(root, it.brandFolder || '', it.modelFolder || '', it.projectFolder, '', false, cache, true));
    }
    if (it.brandFolder) dirs.push(resolveProjectFolder(root, it.brandFolder, '', '', it.subfolder || 'File', false, cache, true));
    dirs.push(findSubfolder(root, it.subfolder || 'File', cache));
    for (var d = 0; d < dirs.length; d++) {
      if (!dirs[d]) continue;
      var fIt = dirs[d].getFilesByName(it.name);
      while (fIt.hasNext()) {
        var trovato = fIt.next();
        // v9.3.2: mai per nome un file che appartiene a un altro elemento PartVault
        var meta = it.itemId ? readFileMeta_(trovato) : null;
        if (meta && meta.itemId && String(meta.itemId) !== String(it.itemId)) continue;
        togli(trovato, it.projectFolder);
      }
    }
  }

  var archiviati = [];
  if (ids.length) {
    var cartelle = {};
    var guardaFile = function(dir) {
      if (!dir) return;
      var l = dir.getFiles();
      while (l.hasNext()) {
        var f = l.next();
        var nome = f.getName();
        if (nome === 'partvault_catalog.json' || nome === 'catalogo_partvault.csv') continue;
        if (progettoDi(nome)) togli(f, nome);
      }
    };
    var FISSE = { Foto: 1, File: 1, Asset: 1, Progetti: 1 };
    FISSE[ARCHIVIO_] = FISSE[COPIE_] = FISSE[RICHIESTE_] = 1;
    var guardaMarche = function(contenitore) {
      if (!contenitore) return;
      var marche = contenitore.getFolders();
      while (marche.hasNext()) {
        var marca = marche.next();
        if (FISSE[marca.getName()]) continue;
        var secondo = marca.getFolders();
        while (secondo.hasNext()) {
          var mod = secondo.next();
          if (mod.getName() === 'Foto' || mod.getName() === 'File' || mod.getName() === 'Asset') { guardaFile(mod); continue; }
          var prog = mod.getFolders();
          while (prog.hasNext()) {
            var pf = prog.next();
            var pid = progettoDi(pf.getName());
            if (pid) (cartelle[pid] = cartelle[pid] || []).push({ dir: pf, marca: marca.getName(), modello: mod.getName(), su: mod });
          }
        }
      }
    };
    ['Foto', 'File', 'Asset'].forEach(function(s) { guardaFile(findSubfolder(root, s, cache)); });
    guardaMarche(findSubfolder(root, 'Progetti', cache));
    guardaMarche(root);

    var schede = req.schede && typeof req.schede === 'object' ? req.schede : null;
    var gia = archiviatiDiRecente_();
    var chiaviNuove = [];
    ids.forEach(function(pid) {
      var trovate = cartelle[pid] || [];
      if (spostati[pid]) {
        // Ha cambiato codice o posto: i file ancora in uso seguono il progetto, gli altri sono doppioni
        trovate.forEach(function(c) {
          var l = c.dir.getFiles();
          var a = spostati[pid];
          while (l.hasNext()) {
            var f = l.next();
            if (!tieni[f.getId()]) {
              if (caller.ruolo === TITOLARE_) f.setTrashed(true); else if (!mettiVia_(root, f, c.dir.getName(), cache)) continue;
              contati++;
              continue;
            }
            if (a.projectFolder) f.moveTo(resolveProjectFolder(root, a.brandFolder, a.modelFolder, a.projectFolder, '', true, cache, false));
          }
          daSvuotare.push(c.dir, c.su);
        });
        return;
      }
      var scheda = schede && schede[pid];
      if (!scheda) {
        scheda = ((catalogo && catalogo.parts) || []).filter(function(p) { return p && String(p.id) === pid; })[0] || null;
      }
      var chiave = pid + '|' + String((scheda && scheda.updatedAt) || '');
      if (!trovate.length && !raccolti[pid] && (!scheda || gia.indexOf(chiave) >= 0)) return;
      var nomeCartella = trovate.length ? trovate[0].dir.getName() : cleanSeg(pid + '_' + ((scheda && scheda.name) || ''), pid);
      var archivio = getOrCreateSubfolder(root, ARCHIVIO_, cache);
      var dest;
      if (trovate.length) {
        dest = trovate[0].dir;
        dest.moveTo(archivio);
        dest.setName(nomeCartella + ' (' + oraNome_() + ')');
        daSvuotare.push(trovate[0].su);
        for (var t = 1; t < trovate.length; t++) {
          var altri = trovate[t].dir.getFiles();
          while (altri.hasNext()) altri.next().moveTo(dest);
          daSvuotare.push(trovate[t].dir, trovate[t].su);
        }
      } else {
        dest = archivio.createFolder(nomeCartella + ' (' + oraNome_() + ')');
      }
      (raccolti[pid] || []).forEach(function(f) { if (!dentroDi_(f, dest)) f.moveTo(dest); });
      var quanti = 0;
      var conta = dest.getFiles();
      while (conta.hasNext()) { conta.next(); quanti++; }
      var nota = {
        pv: 1, id: pid, nome: String((scheda && scheda.name) || '').slice(0, 120), marca: String((scheda && scheda.brand) || (trovate[0] && trovate[0].marca) || '').slice(0, 80),
        modello: String((scheda && scheda.model) || '').slice(0, 80), quando: new Date().toISOString(),
        chi: String(req.operatore || '').slice(0, 60), dispositivo: caller.nome || (caller.master ? 'SECRET_KEY' : ''), file: quanti,
        percorso: { marca: trovate[0] ? trovate[0].marca : '', modello: trovate[0] ? trovate[0].modello : '', cartella: nomeCartella }
      };
      if (scheda) dest.createFile(SCHEDA_, JSON.stringify(scheda, null, 1), MimeType.PLAIN_TEXT);
      dest.setDescription(JSON.stringify(nota));
      archiviati.push({ id: pid, archiveId: dest.getId() });
      chiaviNuove.push(chiave);
      contati += Math.max(1, quanti);
    });
    if (chiaviNuove.length) archiviatiDiRecente_(chiaviNuove);
  }
  for (var c = 0; c < daSvuotare.length; c++) trashFolderIfEmpty(daSvuotare[c], rootId);
  return { ok: true, trashedCount: contati, archiviati: archiviati };
}

function dentroDi_(file, dir) {
  var su = file.getParents();
  while (su.hasNext()) if (su.next().getId() === dir.getId()) return true;
  return false;
}

function elencoArchivio_(root, cache) {
  var arch = findSubfolder(root, ARCHIVIO_, cache);
  var out = [];
  if (!arch) return out;
  var it = arch.getFolders();
  while (it.hasNext() && out.length < 1000) {
    var d = it.next();
    if (d.getName() === FILE_TOLTI_) continue;
    var nota = null;
    try { nota = JSON.parse(d.getDescription() || 'null'); } catch (e) {}
    if (!nota || !nota.pv) nota = { id: '', nome: d.getName(), quando: d.getDateCreated().toISOString() };
    out.push({ archiveId: d.getId(), id: nota.id, nome: nota.nome || d.getName(), marca: nota.marca || '', modello: nota.modello || '', quando: nota.quando, chi: nota.chi || nota.dispositivo || '', file: nota.file || 0, url: d.getUrl() });
  }
  return out.sort(function(a, b) { return a.quando < b.quando ? 1 : -1; });
}

function ripristina_(root, req, cache) {
  var arch = findSubfolder(root, ARCHIVIO_, cache);
  var dir = null;
  var it = arch ? arch.getFolders() : null;
  while (it && it.hasNext()) { var d = it.next(); if (d.getId() === String(req.archiveId || '')) { dir = d; break; } }
  if (!dir || dir.getName() === FILE_TOLTI_) return { ok: false, error: 'Questo progetto non è più in "' + ARCHIVIO_ + '".' };
  var f = findFileByName(dir, SCHEDA_);
  var scheda = null;
  try { scheda = f ? JSON.parse(f.getBlob().getDataAsString('UTF-8')) : null; } catch (e) {}
  if (!scheda) return { ok: false, error: 'Manca il file scheda.json: i file del progetto sono comunque nella sua cartella su Drive.' };
  if (req.soloLeggi) return { ok: true, scheda: scheda };
  var marca = cleanSeg(req.brandFolder, 'Generale');
  var modello = cleanSeg(req.modelFolder, 'Universale');
  var nome = cleanSeg(req.projectFolder, String(scheda.id || 'Progetto'));
  var su = getOrCreateSubfolder(getOrCreateSubfolder(getOrCreateSubfolder(root, 'Progetti', cache), marca, cache), modello, cache);
  var esiste = findSubfolder(su, nome, {});
  if (esiste) {
    var l = dir.getFiles();
    while (l.hasNext()) { var x = l.next(); if (x.getName() !== SCHEDA_) x.moveTo(esiste); else x.setTrashed(true); }
    dir.setTrashed(true);
  } else {
    if (f) f.setTrashed(true);
    dir.setDescription('');
    dir.setName(nome);
    dir.moveTo(su);
  }
  return { ok: true, scheda: scheda };
}

// ---------- Freno e ruoli sul catalogo ----------
var SOGLIA_ELIMINAZIONI_ = 5;

// Un catalogo che cancella progetti: a un collaboratore si rimettono, a un titolare che ne toglie molti in
// una volta si chiede conferma con la password. Vale anche per le app non aggiornate.
// Dove e finita una scheda che ha cambiato codice, anche piu volte di fila. null = non e uno spostamento
function arrivo_(cerca, scheda) {
  for (var giri = 0; scheda && scheda.deleted && scheda.movedTo && giri < 20; giri++) scheda = cerca(String(scheda.movedTo));
  return scheda && !scheda.deleted ? scheda : null;
}

function proteggiCatalogo_(file, nuovo, caller, req) {
  var vecchio = null;
  try { vecchio = JSON.parse(file.getBlob().getDataAsString('UTF-8') || 'null'); } catch (e) { return null; }
  // Un'app piu vecchia non conosce le impostazioni nuove: quello che non manda resta com'era
  if (vecchio && vecchio.studioSettings && nuovo.studioSettings) {
    for (var k in vecchio.studioSettings) if (!(k in nuovo.studioSettings)) nuovo.studioSettings[k] = vecchio.studioSettings[k];
  }
  if (!vecchio || !Array.isArray(vecchio.parts)) return null;
  if (!Array.isArray(nuovo.parts)) nuovo.parts = [];
  var per = {};
  nuovo.parts.forEach(function(p, i) { if (p && p.id) per[p.id] = i; });
  var nuova = function(id) { return per.hasOwnProperty(id) ? nuovo.parts[per[id]] : null; };
  var prese = {};
  vecchio.parts.forEach(function(p) { if (p && p.id && !p.deleted) prese[p.id] = true; });
  var via = vecchio.parts.filter(function(p) {
    if (!p || !p.id || p.deleted) return false;
    var n = nuova(p.id);
    if (n && !n.deleted) return false;
    // Ha solo cambiato codice? Vale verso una scheda nuova, e una scheda nuova ne sostituisce una sola
    var a = n ? arrivo_(nuova, n) : null;
    if (!a || prese[a.id]) return true;
    prese[a.id] = true;
    return false;
  });
  if (caller.ruolo === COLLABORATORE_) {
    if (vecchio.studioSettings) nuovo.studioSettings = vecchio.studioSettings;
    if (vecchio.studioBrand) nuovo.studioBrand = vecchio.studioBrand;
    var rimessi = [];
    via.forEach(function(p) {
      var n = nuova(p.id);
      var quando = Math.max(Date.now(), (n && Date.parse(n.updatedAt)) || 0) + 1000;
      p.updatedAt = new Date(quando).toISOString();
      if (n) nuovo.parts[per[p.id]] = p; else nuovo.parts.push(p);
      rimessi.push(p.id);
    });
    return rimessi.length ? { rimessi: rimessi } : null;
  }
  return freno_(via, caller, req);
}

// null = si puo procedere
function freno_(via, caller, req) {
  if (via.length < SOGLIA_ELIMINAZIONI_) return null;
  var pwd = getTeamPassword_();
  var no = {
    ok: false, tanteEliminazioni: via.length, serveKey: !!pwd && !caller.master,
    nomi: via.slice(0, 8).map(function(p) { return p.id + (p.name ? ' ' + p.name : ''); }),
    error: 'Questa sincronizzazione toglie ' + via.length + ' progetti in una volta. Aggiorna PartVault e conferma con la password.'
  };
  if (!req.confermaEliminazioni || via.length > Number(req.confermaEliminazioni)) return no;
  if (!no.serveKey) return null;
  var esito = checkTeamPassword_(req.authKey, caller.id);
  if (esito.ok) return null;
  no.wrongPassword = !!esito.wrongPassword;
  no.locked = !!esito.locked;
  no.error = esito.error;
  return no;
}

// ---------- Vetrina: link personali e richieste dei clienti ----------
var RICHIESTE_ = 'Richieste clienti';
var LINK_PROP_ = 'PV_LINK_';
var ALFABETO_ = 'ACDEFHJKMNPRTVWXY3479';

function siglaCaso_(n) {
  var hex = randomHex_();
  var out = '';
  for (var i = 0; out.length < n; i += 2) {
    var b = parseInt(hex.substr(i % 60, 2), 16);
    if (b < 252) out += ALFABETO_.charAt(b % 21);
    if (i % 60 === 58) hex = randomHex_();
  }
  return out;
}

function pulito_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/[\x00-\x08\x0b-\x1f]/g, ' ').trim().slice(0, max); }

function richiesteAt_() {
  try { return PropertiesService.getScriptProperties().getProperty('PV_RICHIESTE_AT') || ''; } catch (e) { return ''; }
}
function segnaRichieste_() { PropertiesService.getScriptProperties().setProperty('PV_RICHIESTE_AT', new Date().toISOString()); }

function creaLink_(req) {
  var props = PropertiesService.getScriptProperties();
  var link = {
    n: pulito_(req.nome, 80), b: pulito_(req.marca, 80), m: pulito_(req.modello, 80), t: pulito_(req.messaggio, 400),
    p: (Array.isArray(req.pezzi) ? req.pezzi : []).slice(0, 60).map(function(x) { return pulito_(x, 12); }).filter(function(x) { return /^P-[0-9A-F]{8}$/.test(x); }),
    at: new Date().toISOString()
  };
  var esistenti = elencoLink_();
  for (var i = 299; i < esistenti.length; i++) props.deleteProperty(LINK_PROP_ + esistenti[i].codice);
  var codice = siglaCaso_(8);
  props.setProperty(LINK_PROP_ + codice, JSON.stringify(link));
  return codice;
}
function leggiLink_(codice) {
  if (!/^[A-Z0-9]{8}$/.test(String(codice || ''))) return null;
  try {
    var l = JSON.parse(PropertiesService.getScriptProperties().getProperty(LINK_PROP_ + codice) || 'null');
    return l ? { codice: codice, nome: l.n || '', marca: l.b || '', modello: l.m || '', messaggio: l.t || '', pezzi: l.p || [], creato: l.at || '' } : null;
  } catch (e) { return null; }
}
function elencoLink_() {
  var all = PropertiesService.getScriptProperties().getProperties();
  var out = [];
  for (var k in all) if (k.indexOf(LINK_PROP_) === 0) { var l = leggiLink_(k.slice(LINK_PROP_.length)); if (l) out.push(l); }
  return out.sort(function(a, b) { return a.creato < b.creato ? 1 : -1; });
}

// Chi scrive da fuori ha un limite: 30 richieste all'ora e 150 al giorno in tutto.
function troppeRichieste_() {
  var props = PropertiesService.getScriptProperties();
  var ora = Date.now();
  var l = [];
  try { l = JSON.parse(props.getProperty('PV_RICHIESTE_RITMO') || '[]'); } catch (e) {}
  l = l.filter(function(t) { return ora - t < 86400000; });
  if (l.length >= 150 || l.filter(function(t) { return ora - t < 3600000; }).length >= 30) return true;
  l.push(ora);
  props.setProperty('PV_RICHIESTE_RITMO', JSON.stringify(l));
  return false;
}

function salvaRichiesta_(root, r, origine, cache) {
  var pezzi = (Array.isArray(r.pezzi) ? r.pezzi : []).slice(0, 60).map(function(x) {
    return { pubId: pulito_(x && x.pubId, 12), nome: pulito_(x && x.nome, 120), qta: Math.max(1, Math.min(999, Math.round(Number(x && x.qta) || 1))) };
  }).filter(function(x) { return x.pubId || x.nome; });
  // Una richiesta presa in negozio ha gia il suo codice, detto al cliente: se arriva due volte resta una sola
  var gia = origine === 'negozio' && /^RIC-[A-Z0-9]{4}$/.test(String(r.codice || '')) ? String(r.codice) : '';
  if (gia) {
    var qui = findSubfolder(root, RICHIESTE_, cache);
    if (qui && qui.getFilesByName(gia + '.json').hasNext()) return { ok: true, codice: gia, giaArrivata: true };
  }
  var out = {
    codice: gia || 'RIC-' + siglaCaso_(4), quando: new Date().toISOString(), origine: origine,
    nome: pulito_(r.nome, 80), contatto: pulito_(r.contatto, 120), nota: pulito_(r.nota, 1500), macchina: pulito_(r.macchina, 160),
    misure: pulito_(r.misure, 300), link: pulito_(r.link, 8), pezzi: pezzi, foto: []
  };
  if (!out.nome || !out.contatto) return { ok: false, error: 'Servono il nome e un contatto per risponderti.' };
  if (!pezzi.length && !out.nota) return { ok: false, error: 'La richiesta è vuota.' };
  var dir = getOrCreateSubfolder(root, RICHIESTE_, cache);
  var foto = (Array.isArray(r.foto) ? r.foto : []).slice(0, 3);
  for (var i = 0; i < foto.length; i++) {
    var b64 = String(foto[i] || '');
    if (!/^\/9j\//.test(b64) || b64.length > 1400000) continue; // solo JPEG, circa 1 MB
    var f = dir.createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', out.codice + '_' + (i + 1) + '.jpg'));
    out.foto.push({ fileId: f.getId(), nome: f.getName() });
  }
  dir.createFile(out.codice + '.json', JSON.stringify(out), MimeType.PLAIN_TEXT);
  segnaRichieste_();
  return { ok: true, codice: out.codice, richiesta: out };
}

// ---------- Avvisi per email e durata delle richieste (v11.2.0) ----------
// Quello che serve sta anche nelle Proprieta script, cosi per avvisare non si rilegge tutto il catalogo.
function mesiRichieste_(v) { var n = Number(v); return n === 6 || n === 12 || n === 24 ? n : 0; }
function ricordaAvvisi_(cat) {
  var ss = (cat && cat.studioSettings) || {};
  var a = { e: pulito_(ss.avvisiEmail, 200), n: pulito_(ss.companyName, 80), m: mesiRichieste_(ss.richiesteMesi) };
  try { PropertiesService.getScriptProperties().setProperty('PV_AVVISI', JSON.stringify(a)); } catch (e) {}
  return a;
}
function avvisi_(root) {
  try { var a = JSON.parse(PropertiesService.getScriptProperties().getProperty('PV_AVVISI') || 'null'); if (a) return a; } catch (e) {}
  return ricordaAvvisi_(leggiCatalogo_(root, {}));
}
// Tutte le email passano da qui. L'ultima non partita resta segnata, cosi l'app lo dice nelle Impostazioni.
var POSTA_KO_ = 'PV_POSTA_KO';
function manda_(m) {
  try { MailApp.sendEmail(m); } catch (e) {
    try { setPropJson_(POSTA_KO_, { at: new Date().toISOString(), cosa: String(m.subject || '').slice(0, 80), error: erroreEmail_(e).error.slice(0, 300) }); } catch (e2) {}
    throw e;
  }
  if (propJson_(POSTA_KO_)) setPropJson_(POSTA_KO_, null);
}
function indirizziEmail_(v) {
  return String(v || '').split(/[\s,;]+/).filter(function(x) { return /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(x); }).slice(0, 5);
}
function unaRiga_(v) { return String(v || '').replace(/\s+/g, ' ').trim(); }

// Da eseguire a mano una volta dall'editor: Google chiede il permesso di mandare email. Non manda niente.
function autorizzaEmail() {
  var restano = MailApp.getRemainingDailyQuota();
  setPropJson_(POSTA_KO_, null);
  console.log('Permesso dato. Oggi si possono ancora mandare ' + restano + ' email. Ora pubblica la nuova versione dello script.');
}

// Una richiesta non si perde mai per colpa dell'email: se non parte, resta comunque in PartVault.
function avvisaRichiesta_(root, r) {
  try {
    var a = avvisi_(root);
    var a_chi = indirizziEmail_(a.e);
    if (!a_chi.length) return false;
    // Al massimo 40 al giorno: chi si divertisse a mandare richieste finte non riempie la posta
    var props = PropertiesService.getScriptProperties();
    var oggi = new Date().toISOString().slice(0, 10);
    var c = String(props.getProperty('PV_EMAIL_OGGI') || '').split('|');
    var n = c[0] === oggi ? Number(c[1]) || 0 : 0;
    if (n >= 40 || !restaPosto_(a_chi.length)) return false;
    var righe = ['Nome: ' + unaRiga_(r.nome), 'Contatto: ' + unaRiga_(r.contatto)];
    if (r.pezzi.length) righe.push('', 'Pezzi:', r.pezzi.map(function(x) { return '- ' + x.qta + ' x ' + unaRiga_(x.nome || x.pubId); }).join('\n'));
    if (r.macchina) righe.push('', 'Macchina: ' + unaRiga_(r.macchina));
    if (r.misure) righe.push('', 'Misure: ' + unaRiga_(r.misure));
    if (r.nota) righe.push('', (r.pezzi.length ? 'Messaggio:' : 'Che pezzo gli serve:'), r.nota);
    if (r.foto.length) righe.push('', r.foto.length === 1 ? 'Ha mandato una foto.' : 'Ha mandato ' + r.foto.length + ' foto.');
    righe.push('', 'La trovi in PartVault, in cima agli Ordini, con il codice ' + r.codice + '.');
    if (n === 39 || !restaPosto_(a_chi.length * 2)) righe.push('', 'Per oggi gli avvisi finiscono qui: le altre richieste le vedi in PartVault.');
    var posta = { to: a_chi.join(','), subject: 'Nuova richiesta da ' + unaRiga_(r.nome) + ' (' + r.codice + ')', body: righe.join('\n'), name: a.n || 'PartVault Studio' };
    var suo = indirizziEmail_(r.contatto);
    if (suo.length) posta.replyTo = suo[0];
    manda_(posta);
    props.setProperty('PV_EMAIL_OGGI', oggi + '|' + (n + 1));
    return true;
  } catch (e) {
    console.warn('Avviso email non partito: ' + e);
    return false;
  }
}

function erroreEmail_(e) {
  var t = String(e);
  return /permission|authoriz|autorizz|permess/i.test(t)
    ? { ok: false, senzaPermesso: true, error: 'Lo script non ha il permesso di mandare email. Nell\'editor di Google scegli "autorizzaEmail", premi Esegui e accetta.' }
    : { ok: false, error: 'Google non ha mandato l\'email: ' + t };
}

function provaAvviso_(root, email) {
  var a = avvisi_(root);
  var a_chi = indirizziEmail_(email);
  if (!a_chi.length) return { ok: false, error: 'Scrivi un indirizzo email valido.' };
  try {
    manda_({ to: a_chi.join(','), subject: 'Prova degli avvisi di PartVault', body: 'Se leggi questa email, gli avvisi funzionano: ne arriva una per ogni richiesta dalla vetrina online.', name: a.n || 'PartVault Studio' });
    return { ok: true, a: a_chi };
  } catch (e) {
    return erroreEmail_(e);
  }
}

// Le richieste chiuse contengono nome e contatto di un cliente: dopo i mesi scelti vanno nel cestino di Drive
// (che le cancella dopo 30 giorni). Se non e stato scelto niente, restano. Al massimo una volta al giorno.
function pulisciRichieste_(root, cache) {
  try {
    var props = PropertiesService.getScriptProperties();
    var oggi = new Date().toISOString().slice(0, 10);
    if (props.getProperty('PV_RICHIESTE_PULITE') === oggi) return 0;
    var mesi = mesiRichieste_(avvisi_(root).m);
    props.setProperty('PV_RICHIESTE_PULITE', oggi);
    if (!mesi) return 0;
    var dir = findSubfolder(root, RICHIESTE_, cache);
    var fatte = dir ? findSubfolder(dir, 'Gestite', cache) : null;
    if (!fatte) return 0;
    var limite = new Date();
    limite.setMonth(limite.getMonth() - mesi);
    var via = [];
    var it = fatte.getFiles();
    while (it.hasNext() && via.length < 200) {
      var f = it.next();
      if (/^RIC-[A-Z0-9]{4}[._]/.test(f.getName()) && f.getDateCreated().getTime() < limite.getTime()) via.push(f);
    }
    via.forEach(function(x) { x.setTrashed(true); });
    return via.length;
  } catch (e) { console.warn('Richieste vecchie non tolte: ' + e); return 0; }
}

function elencoRichieste_(root, cache) {
  var dir = findSubfolder(root, RICHIESTE_, cache);
  var out = [];
  if (!dir) return out;
  var it = dir.getFiles();
  while (it.hasNext() && out.length < 200) {
    var f = it.next();
    if (!/^RIC-[A-Z0-9]{4}\.json$/.test(f.getName())) continue;
    try { out.push(JSON.parse(f.getBlob().getDataAsString('UTF-8'))); } catch (e) {}
  }
  return out.sort(function(a, b) { return a.quando < b.quando ? 1 : -1; });
}

function chiudiRichiesta_(root, codice, cache) {
  var dir = findSubfolder(root, RICHIESTE_, cache);
  if (!dir || !/^RIC-[A-Z0-9]{4}$/.test(codice)) return false;
  var fatte = getOrCreateSubfolder(dir, 'Gestite', cache);
  var mossi = 0;
  var da = [];
  var it = dir.getFiles();
  while (it.hasNext()) { var f = it.next(); if (f.getName().indexOf(codice) === 0) da.push(f); }
  da.forEach(function(x) { x.moveTo(fatte); mossi++; });
  if (mossi) segnaRichieste_();
  return mossi > 0;
}

function trashFolderIfEmpty(folder, rootId) {
  if (!folder) return;
  try {
    if (folder.getId() === rootId || folder.isTrashed()) return;
    var fName = folder.getName();
    if (fName === 'Asset' || fName === 'Progetti') return;
    if (!folder.getFiles().hasNext() && !folder.getFolders().hasNext()) {
      folder.setTrashed(true);
    }
  } catch (err) {
    // ignore permission/trash errors
  }
}

var BRIDGE_VERSION = '11.4.1';

// v9.3.2: metadati PartVault salvati nella descrizione del file Drive
function applyFileMeta_(file, meta) {
  if (!file || !meta || typeof meta !== 'object') return;
  try {
    var clean = {
      pv: 1,
      partId: String(meta.partId || '').slice(0, 80),
      itemId: String(meta.itemId || '').slice(0, 80),
      kind: String(meta.kind || '').slice(0, 20),
      revisionId: String(meta.revisionId || '').slice(0, 80),
      revision: String(meta.revision || '').slice(0, 20),
      createdAt: String(meta.createdAt || '').slice(0, 40)
    };
    file.setDescription(JSON.stringify(clean));
  } catch (metaErr) {}
}

function readFileMeta_(file) {
  try {
    var d = String(file.getDescription() || '');
    if (!d || d.charAt(0) !== '{') return null;
    var o = JSON.parse(d);
    return (o && o.pv) ? o : null;
  } catch (e) {
    return null;
  }
}

// Sostituisce un file omonimo SOLO se e' lo stesso elemento PartVault (o un file legacy senza metadati)
function isSameLogicalFile_(oldFile, meta) {
  var oldMeta = readFileMeta_(oldFile);
  if (!oldMeta || !oldMeta.itemId) return true;
  if (!meta || !meta.itemId) return false;
  return String(oldMeta.itemId) === String(meta.itemId);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function withScriptLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return jsonOut({ ok: false, retryable: true, error: 'Un altro operatore sta salvando il catalogo su Drive. Riprova tra qualche secondo.' });
  }
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (lockErr) {}
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut({ ok: false, error: 'Payload richiesta mancante.' });
    }
    if (!getSecretKey_()) {
      return jsonOut({ ok: false, error: 'Configura prima SECRET_KEY nello script Google Apps Script.' });
    }
    var req = JSON.parse(e.postData.contents);
    var action = req.action;

    // --- ACCESSO CON LA PASSWORD DEL TEAM (v9.8.0) ---
    if (action === 'signIn') {
      if (!ALLOW_PASSWORD_SIGNIN) {
        return jsonOut({ ok: false, error: 'Accesso con password disattivato nello script: usa la SECRET_KEY.' });
      }
      var siFolder = cleanFolderId_(req.folderId);
      var siPinned = getPinnedFolderId_();
      if (!siPinned) {
        return jsonOut({ ok: false, error: 'Bridge non ancora vincolato a una cartella Drive. Esegui prima un Sync dal dispositivo principale.' });
      }
      if (!siFolder || !constTimeEq_(siFolder, siPinned)) {
        return jsonOut({ ok: false, error: 'Cartella Google Drive non autorizzata per questo Bridge.' });
      }
      return withScriptLock(function() {
        var siCaller = authCaller_(req.secret);
        var siRes = checkTeamPassword_(req.authKey, siCaller && siCaller.id);
        if (!siRes.ok) return jsonOut(siRes);
        if (siCaller && siCaller.id) cambiaDispositivo_(siCaller.id, function(d) { delete d.da; });
        var siKey = (siCaller && siCaller.id) ? String(req.secret) : issueDevice_(req.deviceName, ruoliAttivi_() ? COLLABORATORE_ : TITOLARE_).secret;
        return jsonOut({ ok: true, secret: siKey, passwordAt: siRes.at, ruolo: authCaller_(siKey).ruolo });
      });
    }

    // --- PASSWORD DIMENTICATA (senza chiave, come l'accesso con password) ---
    if (action === 'recoveryInfo' || action === 'recoverySend' || action === 'recoveryEnter') {
      if (!ALLOW_PASSWORD_SIGNIN || !cartellaGiusta_(req)) return jsonOut({ ok: false, error: 'Cartella Google Drive non autorizzata per questo Bridge.' });
      return withScriptLock(function() {
        var rcCaller = authCaller_(req.secret);
        if (rcCaller && !rcCaller.id) rcCaller = null; // la SECRET_KEY ha gia la sua strada
        if (action === 'recoveryInfo') return jsonOut({ ok: true, version: BRIDGE_VERSION, password: !!getTeamPassword_(), recupero: statoRecupero_() });
        return jsonOut(action === 'recoverySend' ? mandaCodice_(req, rcCaller) : entraConCodice_(req, rcCaller));
      });
    }

    // --- VECCHIO SBLOCCO CON PIN: resta solo finche il team non ha una password ---
    if (action === 'unlockWithPin') {
      if (!ALLOW_PASSWORD_SIGNIN) {
        return jsonOut({ ok: false, error: 'Sblocco rapido disabilitato nello script Bridge.' });
      }
      if (getTeamPassword_()) {
        return jsonOut({ ok: false, error: 'Il team ora usa una password: aggiorna PartVault e inserisci quella.' });
      }
      var reqFolderClean = cleanFolderId_(req.folderId);
      if (!reqFolderClean) {
        return jsonOut({ ok: false, error: 'ID cartella Google Drive mancante o non valido.' });
      }
      // SICUREZZA v9.3.4: rifiuta qualsiasi cartella diversa da quella vincolata al Bridge
      var pinnedFolderId = getPinnedFolderId_();
      if (!pinnedFolderId) {
        return jsonOut({
          ok: false,
          error: 'Bridge non ancora vincolato a una cartella Drive. Imposta ALLOWED_FOLDER_ID nello script oppure esegui prima un Sync dal dispositivo principale.'
        });
      }
      if (!constTimeEq_(reqFolderClean, pinnedFolderId)) {
        return jsonOut({ ok: false, error: 'Cartella Google Drive non autorizzata per questo Bridge.' });
      }
      var pinHashIn = String(req.pinHash || '').trim().toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(pinHashIn)) {
        return jsonOut({ ok: false, error: 'Formato PIN non valido.' });
      }
      if (constTimeEq_(pinHashIn, DEFAULT_PIN_1234_HASH_)) {
        return jsonOut({
          ok: false,
          error: 'Il PIN predefinito (1234) non è consentito per l\'accesso remoto. Cambia prima il PIN in Impostazioni → Sicurezza sul dispositivo principale.'
        });
      }

      return withScriptLock(function() {
        var rlKey = 'pv_pin_fail_' + pinnedFolderId.slice(0, 64);
        var failInfo = readPinFailState_(rlKey);
        var nowMs = Date.now();
        if (failInfo.until && nowMs < failInfo.until) {
          var waitMin = Math.max(1, Math.ceil((failInfo.until - nowMs) / 60000));
          return jsonOut({
            ok: false,
            locked: true,
            error: 'Troppi tentativi PIN errati. Riprova tra ' + waitMin + (waitMin === 1 ? ' minuto.' : ' minuti.')
          });
        }
        if (failInfo.until && nowMs >= failInfo.until) {
          failInfo = { count: 0, until: 0 };
        }

        var uRoot = DriveApp.getFolderById(pinnedFolderId);
        var uDirCache = {};
        var uAssetDir = findSubfolder(uRoot, 'Asset', uDirCache);
        if (!uAssetDir) {
          return jsonOut({ ok: false, error: 'Archivio Drive non ancora inizializzato dal dispositivo principale.' });
        }
        var uCatFile = findFileByName(uAssetDir, 'partvault_catalog.json');
        if (!uCatFile) {
          return jsonOut({ ok: false, error: 'Catalogo Drive non trovato. Esegui prima un Sync dal dispositivo principale.' });
        }
        var uCat = JSON.parse(uCatFile.getBlob().getDataAsString('UTF-8') || '{}');
        var secObj = (uCat && uCat.studioSecurity && typeof uCat.studioSecurity === 'object') ? uCat.studioSecurity : null;
        var storedHash = secObj ? String(secObj.pinHash || '').trim().toLowerCase() : '';
        if (!storedHash || constTimeEq_(storedHash, DEFAULT_PIN_1234_HASH_)) {
          return jsonOut({
            ok: false,
            error: 'Nessun PIN team personalizzato salvato su Drive. Sul dispositivo principale imposta un PIN personale (diverso da 1234) e premi Salva Sicurezza.'
          });
        }

        if (!constTimeEq_(pinHashIn, storedHash)) {
          var nextCount = (Number(failInfo.count) || 0) + 1;
          var nextObj = { count: nextCount, until: nextCount >= 5 ? (nowMs + 15 * 60 * 1000) : 0 };
          writePinFailState_(rlKey, nextObj);
          if (nextCount >= 5) {
            return jsonOut({ ok: false, locked: true, error: 'Troppi tentativi errati (5/5). Accesso bloccato per 15 minuti.' });
          }
          return jsonOut({ ok: false, error: 'PIN errato. Tentativi rimasti: ' + (5 - nextCount) + '.' });
        }

        // PIN validato: azzera il contatore errori e consegna al dispositivo una chiave sua
        clearPinFailState_(rlKey);
        var ssObj = (uCat && uCat.studioSettings && typeof uCat.studioSettings === 'object') ? uCat.studioSettings : {};
        return jsonOut({
          ok: true,
          secret: issueDevice_(req.deviceName).secret,
          companyName: String(ssObj.companyName || '').trim(),
          lockOnStartup: secObj.lockOnStartup !== false,
          autoLockMinutes: Number(secObj.autoLockMinutes || 0),
          pinUpdatedAt: String(secObj.updatedAt || '')
        });
      });
    }

    // --- ENDPOINT PUBBLICI SOLA LETTURA (Vetrina Clienti catalogo.html + Cache Veloce) ---
    if (action === 'readPublicCatalog' || action === 'downloadPublicPhoto' || action === 'downloadPublicPhotosBatch' || action === 'sendPublicRequest') {
      var pubToken = getPublicCatalogToken_();
      if (!pubToken) {
        return jsonOut({ ok: false, error: 'Vetrina pubblica non attivata (imposta PUBLIC_CATALOG_TOKEN nello script Bridge).' });
      }
      if (!req.publicToken || !constTimeEq_(String(req.publicToken).trim(), pubToken)) {
        return jsonOut({ ok: false, error: 'Token vetrina non valido.' });
      }
      var pubAllowedId = getPinnedFolderId_();
      var pubFolderClean = cleanFolderId_(req.folderId) || pubAllowedId; // i link corti non la contengono
      if (!pubFolderClean) {
        return jsonOut({ ok: false, error: 'ID cartella Google Drive mancante o non valido.' });
      }
      if (pubAllowedId && !constTimeEq_(pubFolderClean, pubAllowedId)) {
        return jsonOut({ ok: false, error: 'Cartella vetrina non autorizzata per questo Bridge.' });
      }

      if (action === 'sendPublicRequest') {
        if (!pubAllowedId) return jsonOut({ ok: false, error: 'Vetrina non ancora collegata a una cartella Drive.' });
        if (req.sito) return jsonOut({ ok: true, codice: 'RIC-0000' }); // casella invisibile: la riempiono solo i programmi
        return withScriptLock(function() {
          if (troppeRichieste_()) return jsonOut({ ok: false, piena: true, error: 'Troppe richieste in questo momento. Riprova più tardi o scrivici su WhatsApp.' });
          var pubCartella = DriveApp.getFolderById(pubAllowedId);
          var esito = salvaRichiesta_(pubCartella, req.richiesta || {}, 'link', {});
          if (esito.ok) avvisaRichiesta_(pubCartella, esito.richiesta);
          return jsonOut(esito.ok ? { ok: true, codice: esito.codice } : esito);
        });
      }

      var pubRes = loadPublicCatalogCached_(pubFolderClean);
      if (!pubRes.ok) {
        return jsonOut({ ok: false, error: pubRes.error || 'Catalogo non ancora pubblicato.' });
      }

      if (action === 'readPublicCatalog') {
        var outPayload = pubRes.payload;
        outPayload.fromCache = !!pubRes.cached;
        if (req.link) outPayload.link = leggiLink_(req.link);
        return jsonOut(outPayload);
      }

      if (action === 'downloadPublicPhotosBatch') {
        var reqIds = Array.isArray(req.fileIds) ? req.fileIds.slice(0, 8) : [];
        var photosMap = {};
        var pubFolderInsideCache = {};
        var totalRawBytes = 0;
        var MAX_BATCH_RAW = 3600000; // ~3.6 MB raw (~4.8 MB base64) per batch HTTP
        for (var pi = 0; pi < reqIds.length; pi++) {
          var fid = String(reqIds[pi] || '').trim();
          if (!fid || !pubRes.allowedPhotoIds[fid]) continue;
          try {
            var pFile = DriveApp.getFileById(fid);
            if (!isFileInsideRoot_(pFile, pubFolderClean, pubFolderInsideCache)) continue;
            var pBlob = pFile.getBlob();
            var pBytes = pBlob.getBytes();
            if (totalRawBytes > 0 && (totalRawBytes + pBytes.length) > MAX_BATCH_RAW) break;
            totalRawBytes += pBytes.length;
            photosMap[fid] = {
              mime: pBlob.getContentType() || 'image/jpeg',
              base64: Utilities.base64Encode(pBytes)
            };
          } catch (pErr) {}
        }
        return jsonOut({ ok: true, photos: photosMap });
      }

      // action === 'downloadPublicPhoto' (singola foto con whitelist server + confinamento cartella)
      var reqFid = String(req.fileId || '').trim();
      if (!reqFid || !pubRes.allowedPhotoIds[reqFid]) {
        return jsonOut({ ok: false, error: 'Immagine non autorizzata nella vetrina pubblica.' });
      }
      var imgFile = DriveApp.getFileById(reqFid);
      if (!isFileInsideRoot_(imgFile, pubFolderClean)) {
        return jsonOut({ ok: false, error: 'Immagine fuori dalla cartella autorizzata.' });
      }
      var imgBlob = imgFile.getBlob();
      return jsonOut({
        ok: true,
        mime: imgBlob.getContentType() || 'image/jpeg',
        base64: Utilities.base64Encode(imgBlob.getBytes())
      });
    }

    var conMaestra = String(req.secret || '').indexOf(DEVICE_KEY_PREFIX_) !== 0;
    var chiaveFerma = conMaestra && req.secret ? fermo_(CHIAVE_FAIL_) : 0;
    if (chiaveFerma) return jsonOut(troppi_(chiaveFerma));
    var caller = authCaller_(req.secret);
    if (!caller) {
      if (String(req.secret || '').indexOf(DEVICE_KEY_PREFIX_) === 0) {
        return jsonOut({ ok: false, revoked: true, cancella: deveCancellare_(req.secret), error: 'Questo dispositivo è stato scollegato dal team. Per rientrare serve la password.' });
      }
      if (req.secret) chiaveSbagliata_(String(req.secret));
      return jsonOut({ ok: false, badSecret: true, error: 'Chiave segreta non valida.' });
    }
    var authFolderClean = cleanFolderId_(req.folderId);
    if (!authFolderClean) {
      return jsonOut({ ok: false, error: 'ID cartella Google Drive mancante o non valido.' });
    }
    // Una cartella sola: quella scritta in ALLOWED_FOLDER_ID oppure, se manca, la prima usata. Senza questo controllo
    // un dispositivo collegato potrebbe leggere altre cartelle di questo Drive, conoscendone l'ID.
    var cartellaMia = getPinnedFolderId_();
    if (cartellaMia && !constTimeEq_(authFolderClean, cartellaMia)) {
      return jsonOut({ ok: false, altraCartella: true, error: 'Questo script lavora solo con la sua cartella di Drive, e il link in PartVault è di un\'altra. Se hai cambiato cartella, copia di nuovo lo script da Impostazioni -> Cloud Drive e pubblicalo.' });
    }

    // Domanda leggera, senza toccare Drive: la password e cambiata? che ruolo ho? Si fa ad ogni schermata di accesso.
    if (action === 'deviceStatus') {
      var dsPwd = getTeamPassword_();
      var dsDopo = !!dsPwd && !!caller.id && !caller.da && String(req.pwdAt || '') !== dsPwd.at; // e rimasto alla password di prima
      var dsApp = String(req.app || '').replace(/[^0-9.]/g, '').slice(0, 12);
      var dsVia = String(req.via || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 8); // da quale indirizzo dello script arriva
      if (caller.id && (dsDopo || dsApp !== caller.app || dsVia !== caller.via)) withScriptLock(function() {
        cambiaDispositivo_(caller.id, function(d) { if (dsDopo) d.da = new Date().toISOString(); d.a = dsApp; d.u = dsVia; });
      });
      return jsonOut({ ok: true, version: BRIDGE_VERSION, passwordAt: dsPwd ? dsPwd.at : '', ruolo: caller.ruolo, ruoliAttivi: ruoliAttivi_(), recupero: statoRecupero_(), posta: propJson_(POSTA_KO_) });
    }
    if (caller.da && getTeamPassword_() && action !== 'registerDevice' && Date.now() - Date.parse(caller.da) > GIORNI_PER_ALLINEARSI_ * 24 * 3600 * 1000) {
      return jsonOut({ ok: false, passwordCambiata: true, passwordAt: getTeamPassword_().at, error: 'La password del team è cambiata: scrivi quella nuova su questo dispositivo per tornare a sincronizzare.' });
    }

    var root = DriveApp.getFolderById(authFolderClean);
    var rootId = root.getId();
    ensureFolderPinnedOnAuth_(rootId);
    var dirCache = {};
    var folderInsideCache = {};

    if (action === 'ping') {
      return jsonOut({
        ok: true,
        folderName: root.getName(),
        version: BRIDGE_VERSION,
        capabilities: ['listProjectFiles', 'fileMeta', 'uploadFilesBatch', 'folderPinning', 'pathConfinement', 'geminiVisionV2', 'geminiVisionV3', 'geminiVisionHighRes', 'geminiLettura', 'deviceKeys', 'archivio', 'ruoli', 'freno', 'richieste', 'linkCliente', 'avvisi', 'recupero'],
        folderPinned: !!getPinnedFolderId_(),
        geminiEnabled: !!getGeminiApiKey_(),
        publicCatalogEnabled: !!getPublicCatalogToken_(),
        pinUnlockEnabled: !!ALLOW_PASSWORD_SIGNIN,
        teamPasswordSet: !!getTeamPassword_(),
        passwordAt: (getTeamPassword_() || {}).at || '',
        deviceId: caller.id,
        ruolo: caller.ruolo,
        ruoliAttivi: ruoliAttivi_()
      });
    }

    // Un dispositivo configurato con la SECRET_KEY riceve una chiave sua e smette di usarla
    if (action === 'registerDevice') {
      if (!caller.master) return jsonOut({ ok: true, secret: String(req.secret), deviceId: caller.id });
      return withScriptLock(function() {
        var reg = issueDevice_(req.deviceName);
        // Aveva la SECRET_KEY, non la password: se il team ne ha una, la deve scrivere
        if (getTeamPassword_()) cambiaDispositivo_(reg.id, function(d) { d.da = new Date().toISOString(); });
        return jsonOut({ ok: true, secret: reg.secret, deviceId: reg.id });
      });
    }

    if (action === 'listDevices') {
      return jsonOut({ ok: true, devices: listDevices_(), currentId: caller.id, ruolo: caller.ruolo, ruoliAttivi: ruoliAttivi_(), recupero: true });
    }

    if (action === 'renameDevice') {
      return withScriptLock(function() {
        var rnProps = PropertiesService.getScriptProperties();
        var rnRaw = caller.id ? rnProps.getProperty(DEVICE_PROP_ + caller.id) : '';
        if (rnRaw) {
          var rnDev = JSON.parse(rnRaw);
          rnDev.n = cleanDeviceName_(req.deviceName);
          rnProps.setProperty(DEVICE_PROP_ + caller.id, JSON.stringify(rnDev));
        }
        return jsonOut({ ok: true });
      });
    }

    // Togliere un dispositivo o cambiare password chiede sempre la password attuale:
    // un telefono lasciato sbloccato non basta per chiudere fuori gli altri.
    if (action === 'setDeviceRole') {
      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Assegnare i ruoli');
      return withScriptLock(function() {
        if (!caller.master) {
          var srRes = checkTeamPassword_(req.authKey, caller.id);
          if (!srRes.ok) return jsonOut(srRes);
        }
        var srProps = PropertiesService.getScriptProperties();
        var srId = String(req.id || '');
        var srRaw = srId ? srProps.getProperty(DEVICE_PROP_ + srId) : '';
        if (!srRaw) return jsonOut({ ok: false, error: 'Dispositivo non trovato.' });
        var srNuovo = req.ruolo === COLLABORATORE_ ? COLLABORATORE_ : TITOLARE_;
        var srAltri = listDevices_().some(function(d) { return d.id !== srId && d.ruolo === TITOLARE_; });
        if (srNuovo === COLLABORATORE_ && !srAltri) return jsonOut({ ok: false, error: 'Serve almeno un dispositivo Titolare.' });
        var srDev = JSON.parse(srRaw);
        srDev.r = srNuovo;
        srProps.setProperty(DEVICE_PROP_ + srId, JSON.stringify(srDev));
        srProps.setProperty(RUOLI_PROP_, '1');
        return jsonOut({ ok: true, devices: listDevices_(), currentId: caller.id, ruoliAttivi: true });
      });
    }

    if (action === 'revokeDevices') {
      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Scollegare un dispositivo');
      return withScriptLock(function() {
        if (!caller.master) {
          var rvRes = checkTeamPassword_(req.authKey, caller.id);
          if (!rvRes.ok) return jsonOut(rvRes);
        }
        var rvIds = Array.isArray(req.ids) ? req.ids.map(String) : [];
        var rvCount = 0;
        listDevices_().forEach(function(d) {
          if (d.id === caller.id) return;
          if (!req.others && rvIds.indexOf(d.id) < 0) return;
          scollega_(d.id, !!req.cancella);
          rvCount++;
        });
        return jsonOut({ ok: true, revoked: rvCount });
      });
    }

    if (action === 'setTeamPassword') {
      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Cambiare la password del team');
      return withScriptLock(function() {
        if (!isAuthKey_(req.newAuthKey)) return jsonOut({ ok: false, error: 'Password nuova mancante.' });
        var spPrima = getTeamPassword_();
        var spGettone = gettoneValido_(req.reset); // arriva da "Password dimenticata?"
        if (req.reset && !spGettone) return jsonOut({ ok: false, resetScaduto: true, error: 'Sono passati più di 20 minuti: ricomincia da "Password dimenticata?".' });
        if (spPrima && !caller.master && !spGettone) {
          var spRes = checkTeamPassword_(req.authKey, caller.id);
          if (!spRes.ok) return jsonOut(spRes);
        }
        var spRec = saveTeamPassword_(String(req.newAuthKey));
        updateCatalogSecurity_(root, dirCache, spRec);
        setPropJson_(RESET_PROP_, null);
        if (caller.id) cambiaDispositivo_(caller.id, function(d) { delete d.da; });
        ['pv_pwd_fail_nuovi', 'pv_rec_fail_nuovi'].forEach(clearPinFailState_);
        var spCount = 0;
        if (req.revokeOthers) {
          listDevices_().forEach(function(d) {
            if (d.id === caller.id) return;
            PropertiesService.getScriptProperties().deleteProperty(DEVICE_PROP_ + d.id);
            spCount++;
          });
        }
        tuttiDaAllineare_(caller.id);
        if (spPrima) allarme_('Password cambiata', 'La password del team e cambiata, da "' + (caller.nome || 'un dispositivo con la SECRET_KEY') + '". Gli altri dispositivi la chiederanno da soli.\n\nSe non sei stato tu: apri PartVault, premi "Password dimenticata?", crea una password nuova e in Impostazioni -> Accesso scollega i dispositivi che non riconosci.', true);
        return jsonOut({ ok: true, passwordAt: spRec.at, revoked: spCount, recupero: statoRecupero_() });
      });
    }

    if (action === 'setRecovery') {
      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Impostare il recupero della password');
      return withScriptLock(function() {
        if (!caller.master) {
          var srcRes = checkTeamPassword_(req.authKey, caller.id);
          if (!srcRes.ok) return jsonOut(srcRes);
        }
        return jsonOut(impostaRecupero_(req));
      });
    }

    if (action === 'geminiVision') {
      var gKey = getGeminiApiKey_();
      if (!gKey) {
        return jsonOut({
          ok: false,
          needsKey: true,
          error: 'GEMINI_API_KEY non configurata nello script Apps Script del Team.'
        });
      }
      var imgB64 = String(req.imageBase64 || '').trim();
      if (!imgB64 || imgB64.length < 100) {
        return jsonOut({ ok: false, error: 'Immagine bobina mancante o non valida.' });
      }
      if (req.lettura) {
        var cropL = String(req.labelCropBase64 || '').trim();
        var let1 = leggiEtichettaGemini_(gKey, 'gemini-3.8-flash', cropL, imgB64, false);
        if (!let1.ok && let1.httpStatus === 400) let1 = leggiEtichettaGemini_(gKey, 'gemini-3.8-flash', cropL, imgB64, true);
        if (!let1.ok) {
          var let2 = leggiEtichettaGemini_(gKey, 'gemini-3.5-flash-lite', cropL, imgB64, true);
          if (let2.ok) let1 = let2;
        }
        if (!let1.ok) return jsonOut({ ok: false, httpStatus: let1.httpStatus || 500, error: let1.error });
        return jsonOut({ ok: true, lettura: true, result: let1.result, modelUsed: let1.modelUsed });
      }
      var rawReqModel = String(req.model || 'gemini-3.8-flash').trim();
      // v9.3.13: migra modelli dismessi e usa gemini-3.8-flash di default per massima precisione visiva
      if (rawReqModel === 'gemini-2.5-flash-lite' || rawReqModel === 'gemini-2.5-flash' || rawReqModel === 'gemini-2.0-flash') {
        rawReqModel = 'gemini-3.8-flash';
      }
      var cropB64 = String(req.labelCropBase64 || '').trim();
      var extraB64 = String(req.extraImageBase64 || '').trim();
      var invCatalog = String(req.inventoryCatalog || '').trim();
      var colHint = String(req.colorHint || '').trim();
      var refPhotos = Array.isArray(req.refPhotos) ? req.refPhotos : [];
      var allowEsc = req.allowEscalate !== false;
      var reqModel = /^[a-zA-Z0-9._-]{3,64}$/.test(rawReqModel) ? rawReqModel : 'gemini-3.8-flash';
      var out = invokeGeminiVisionOnce_(gKey, reqModel, imgB64, cropB64, invCatalog, extraB64, colHint, refPhotos);
      if (!out.ok && (out.httpStatus === 404 || out.httpStatus === 429)) {
        var fbModel = reqModel === 'gemini-3.8-flash' ? 'gemini-3.5-flash-lite' : 'gemini-3.8-flash';
        out = invokeGeminiVisionOnce_(gKey, fbModel, imgB64, cropB64, invCatalog, extraB64, colHint, refPhotos);
      } else if (out.ok && allowEsc && reqModel === 'gemini-3.5-flash-lite' && out.result) {
        var r1 = out.result;
        var c1 = Number(r1.confidence || 0);
        var weakRead = (c1 > 0 && c1 < 78) || (!r1.brand && !r1.material) || (invCatalog && !r1.matchedSpoolCode && c1 < 85);
        if (weakRead) {
          var escOut = invokeGeminiVisionOnce_(gKey, 'gemini-3.8-flash', imgB64, cropB64, invCatalog, extraB64, colHint, refPhotos);
          if (escOut.ok && escOut.result) {
            var r2 = escOut.result;
            var score1 = c1 + (r1.brand ? 15 : 0) + (r1.material ? 15 : 0) + (r1.matchedSpoolCode ? 25 : 0);
            var score2 = Number(r2.confidence || 0) + (r2.brand ? 15 : 0) + (r2.material ? 15 : 0) + (r2.matchedSpoolCode ? 25 : 0);
            if (score2 >= score1) {
              out = escOut;
              out.escalated = true;
            }
          }
        }
      }
      if (!out.ok) {
        return jsonOut({ ok: false, httpStatus: out.httpStatus || 500, error: out.error || 'Errore Gemini Vision.' });
      }
      return jsonOut({ ok: true, result: out.result, modelUsed: out.modelUsed, escalated: !!out.escalated });
    }

    if (action === 'lookupBarcode') {
      var rawCode = String(req.code || '').replace(/[^0-9A-Za-z-]/g, '').trim();
      if (!rawCode || rawCode.length < 6) {
        return jsonOut({ ok: false, error: 'Codice a barre non valido.' });
      }
      // 1) Try Open Products Facts (free, open, no API key)
      try {
        var opfUrl = 'https://world.openproductsfacts.org/api/v2/product/' + encodeURIComponent(rawCode) + '.json';
        var opfRes = UrlFetchApp.fetch(opfUrl, { muteHttpExceptions: true, followRedirects: true });
        if (opfRes.getResponseCode() === 200) {
          var opfData = JSON.parse(opfRes.getContentText());
          if (opfData && opfData.status === 1 && opfData.product) {
            var p = opfData.product;
            var pTitle = String(p.product_name || p.product_name_it || p.product_name_en || p.generic_name || '').trim();
            var pBrand = String(p.brands || '').split(',')[0].trim();
            if (pTitle || pBrand) {
              return jsonOut({
                ok: true,
                found: true,
                source: 'OpenProductsFacts',
                code: rawCode,
                title: pTitle,
                brand: pBrand,
                category: String(p.categories || '').slice(0, 120)
              });
            }
          }
        }
      } catch (opfErr) {}

      // 2) Try UPCitemdb trial endpoint (free public lookup)
      try {
        var upcUrl = 'https://api.upcitemdb.com/prod/trial/lookup?upc=' + encodeURIComponent(rawCode);
        var upcRes = UrlFetchApp.fetch(upcUrl, { muteHttpExceptions: true, followRedirects: true });
        if (upcRes.getResponseCode() === 200) {
          var upcData = JSON.parse(upcRes.getContentText());
          if (upcData && Array.isArray(upcData.items) && upcData.items.length > 0) {
            var it0 = upcData.items[0];
            return jsonOut({
              ok: true,
              found: true,
              source: 'UPCitemdb',
              code: rawCode,
              title: String(it0.title || '').trim(),
              brand: String(it0.brand || '').trim(),
              color: String(it0.color || '').trim(),
              weight: String(it0.weight || '').trim(),
              category: String(it0.category || '').slice(0, 120)
            });
          }
        }
      } catch (upcErr) {}

      return jsonOut({ ok: true, found: false, code: rawCode });
    }

    if (action === 'checkMeta') {
      var assetDir0 = getOrCreateSubfolder(root, 'Asset', dirCache);
      var f0 = findFileByName(assetDir0, 'partvault_catalog.json');
      if (!f0) return jsonOut({ ok: true, exists: false, modifiedTime: '', richiesteAt: richiesteAt_(), ruolo: caller.ruolo });
      return jsonOut({
        ok: true,
        exists: true,
        modifiedTime: f0.getLastUpdated().toISOString(),
        richiesteAt: richiesteAt_(),
        ruolo: caller.ruolo
      });
    }

    if (action === 'readCatalog') {
      var assetDir = getOrCreateSubfolder(root, 'Asset', dirCache);
      var f = findFileByName(assetDir, 'partvault_catalog.json');
      if (!f) return jsonOut({ ok: true, found: false, catalog: null, modifiedTime: '' });
      var rawCat = f.getBlob().getDataAsString('UTF-8');
      if (!rawCat || !rawCat.trim()) {
        return jsonOut({ ok: true, found: false, catalog: null, modifiedTime: '' });
      }
      var parsedCat;
      try {
        parsedCat = JSON.parse(rawCat);
      } catch (parseErr) {
        return jsonOut({ ok: false, error: 'Catalogo remoto JSON corrotto: ' + String(parseErr) });
      }
      var rcPwd = getTeamPassword_();
      if (rcPwd && parsedCat) parsedCat.studioSecurity = teamSecurityForCatalog_(rcPwd);
      return jsonOut({
        ok: true,
        found: true,
        modifiedTime: f.getLastUpdated().toISOString(),
        catalog: parsedCat,
        richiesteAt: richiesteAt_(),
        ruolo: caller.ruolo
      });
    }

    if (action === 'writeCatalog') {
      return withScriptLock(function() {
        var assetDir2 = getOrCreateSubfolder(root, 'Asset', dirCache);
        var existing = findFileByName(assetDir2, 'partvault_catalog.json');
        if (existing && req.expectedModifiedTime) {
          var currentMod = existing.getLastUpdated().toISOString();
          if (currentMod !== String(req.expectedModifiedTime)) {
            return jsonOut({
              ok: false,
              conflict: true,
              modifiedTime: currentMod,
              error: 'Conflitto di versione: il catalogo su Drive è stato aggiornato da un altro operatore.'
            });
          }
        }
        // Con la password del team il vecchio PIN sparisce dal file, anche se lo manda un'app non aggiornata
        var wcPwd = getTeamPassword_();
        if (wcPwd && req.catalog) req.catalog.studioSecurity = teamSecurityForCatalog_(wcPwd);
        var wcEsito = existing && req.catalog ? proteggiCatalogo_(existing, req.catalog, caller, req) : null;
        if (wcEsito && wcEsito.ok === false) return jsonOut(wcEsito);
        var jsonStr = JSON.stringify(req.catalog);
        var targetFile;
        if (existing) {
          existing.setContent(jsonStr);
          targetFile = existing;
        } else {
          targetFile = assetDir2.createFile('partvault_catalog.json', jsonStr, MimeType.PLAIN_TEXT);
        }

        if (req.csvText) {
          var csvExisting = findFileByName(assetDir2, 'catalogo_partvault.csv');
          if (csvExisting) csvExisting.setContent(req.csvText);
          else assetDir2.createFile('catalogo_partvault.csv', req.csvText, MimeType.CSV);
        }
        invalidatePublicCatalogCache_(req.folderId);
        ricordaAvvisi_(req.catalog);
        return jsonOut({
          ok: true,
          modifiedTime: targetFile.getLastUpdated().toISOString(),
          rimessi: (wcEsito && wcEsito.rimessi) || []
        });
      });
    }

    // v9.3.2: elenco dei file presenti nella cartella del progetto (per "Ricostruisci revisioni da Drive")
    if (action === 'listProjectFiles') {
      var lDir = resolveProjectFolder(root, req.brandFolder || '', req.modelFolder || '', req.projectFolder || '', '', false, dirCache, false);
      if (!lDir && req.projectFolder) {
        lDir = resolveProjectFolder(root, req.brandFolder || '', req.modelFolder || '', req.projectFolder, '', false, dirCache, true);
      }
      if (!lDir) return jsonOut({ ok: true, found: false, files: [] });
      var lIt = lDir.getFiles();
      var lFiles = [];
      while (lIt.hasNext() && lFiles.length < 500) {
        var lf = lIt.next();
        if (lf.isTrashed()) continue;
        lFiles.push({
          fileId: lf.getId(),
          name: lf.getName(),
          mime: lf.getMimeType(),
          size: lf.getSize(),
          modifiedTime: lf.getLastUpdated().toISOString(),
          createdTime: lf.getDateCreated().toISOString(),
          meta: readFileMeta_(lf)
        });
      }
      return jsonOut({ ok: true, found: true, folderId: lDir.getId(), files: lFiles });
    }

    if (action === 'uploadFile') {
      var ufNo = vietato_(req);
      if (ufNo) return jsonOut({ ok: false, error: ufNo });
      var targetDir = resolveProjectFolder(
        root,
        req.brandFolder || '',
        req.modelFolder || '',
        req.projectFolder || '',
        req.subfolder || 'File',
        true,
        dirCache,
        false
      );
      var bytes = Utilities.base64Decode(req.base64);
      var blob = Utilities.newBlob(bytes, req.mime || 'application/octet-stream', req.name);
      var old = findFileByName(targetDir, req.name);
      var created = targetDir.createFile(blob);
      applyFileMeta_(created, req.meta);
      if (old && old.getId() !== created.getId() && isSameLogicalFile_(old, req.meta)) {
        mettiVia_(root, old, req.projectFolder, dirCache, bytes.length);
      }
      return jsonOut({ ok: true, fileId: created.getId(), url: created.getUrl() });
    }

    if (action === 'uploadFilesBatch') {
      var batch = Array.isArray(req.files) ? req.files : [];
      var results = [];
      for (var bi = 0; bi < batch.length; bi++) {
        var item = batch[bi];
        try {
          var bNo = vietato_(item);
          if (bNo) { results.push({ id: (item && item.id) || '', ok: false, error: bNo }); continue; }
          var bTargetDir = resolveProjectFolder(
            root,
            item.brandFolder || '',
            item.modelFolder || '',
            item.projectFolder || '',
            item.subfolder || 'File',
            true,
            dirCache,
            false
          );
          var bBytes = Utilities.base64Decode(item.base64);
          var bBlob = Utilities.newBlob(bBytes, item.mime || 'application/octet-stream', item.name);
          var bOld = findFileByName(bTargetDir, item.name);
          var bCreated = bTargetDir.createFile(bBlob);
          applyFileMeta_(bCreated, item.meta);
          if (bOld && bOld.getId() !== bCreated.getId() && isSameLogicalFile_(bOld, item.meta)) {
            mettiVia_(root, bOld, item.projectFolder, dirCache, bBytes.length);
          }
          results.push({ id: item.id || '', ok: true, fileId: bCreated.getId(), url: bCreated.getUrl() });
        } catch (bErr) {
          results.push({ id: item.id || '', ok: false, error: String(bErr) });
        }
      }
      return jsonOut({ ok: true, results: results });
    }

    if (action === 'downloadFile') {
      var file = null;
      if (req.fileId) {
        try {
          var candDl = DriveApp.getFileById(req.fileId);
          if (candDl && isFileInsideRoot_(candDl, rootId, folderInsideCache)) file = candDl;
        } catch (err) { file = null; }
      }
      if (!file && req.name) {
        if (req.projectFolder) {
          var pDir = resolveProjectFolder(root, req.brandFolder || '', req.modelFolder || '', req.projectFolder, '', false, dirCache, false);
          file = findFileByName(pDir, req.name);
          if (!file) {
            var legPDir = resolveProjectFolder(root, req.brandFolder || '', req.modelFolder || '', req.projectFolder, '', false, dirCache, true);
            file = findFileByName(legPDir, req.name);
          }
        }
        if (!file && req.brandFolder) {
          var legBrandSub = resolveProjectFolder(root, req.brandFolder, '', '', req.subfolder || 'File', false, dirCache, true);
          file = findFileByName(legBrandSub, req.name);
        }
        if (!file) {
          var legRootSub = findSubfolder(root, req.subfolder || 'File', dirCache);
          file = findFileByName(legRootSub, req.name);
        }
      }
      if (!file) return jsonOut({ ok: false, error: 'File non trovato su Drive.' });
      var b = file.getBlob();
      return jsonOut({
        ok: true,
        fileId: file.getId(),
        mime: b.getContentType(),
        base64: Utilities.base64Encode(b.getBytes())
      });
    }

    if (action === 'deleteFiles') {
      return withScriptLock(function() { return jsonOut(eliminaInArchivio_(root, rootId, req, caller, dirCache)); });
    }

    if (action === 'listArchive') return jsonOut({ ok: true, progetti: elencoArchivio_(root, dirCache) });

    if (action === 'restoreArchived') {
      if (caller.ruolo !== TITOLARE_ && !req.soloLeggi) return soloTitolare_('Ripristinare un progetto');
      return withScriptLock(function() { return jsonOut(ripristina_(root, req, dirCache)); });
    }

    if (action === 'enableShowcase' && caller.ruolo !== TITOLARE_) return soloTitolare_('Attivare la vetrina');
    if (action === 'enableShowcase') return withScriptLock(function() { return jsonOut(accendiVetrina_(req.token)); });
    if (action === 'testAlert') {
      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Provare gli avvisi');
      return withScriptLock(function() { return jsonOut(provaAvviso_(root, req.email)); });
    }
    if (action === 'listRequests') {
      pulisciRichieste_(root, dirCache);
      return jsonOut({ ok: true, richieste: elencoRichieste_(root, dirCache), at: richiesteAt_() });
    }
    if (action === 'saveRequest') return withScriptLock(function() { return jsonOut(salvaRichiesta_(root, req.richiesta || {}, 'negozio', dirCache)); });
    if (action === 'closeRequest') return withScriptLock(function() { return jsonOut({ ok: true, chiusa: chiudiRichiesta_(root, String(req.codice || ''), dirCache), at: richiesteAt_() }); });

    if (action === 'createShare') return withScriptLock(function() { return jsonOut({ ok: true, codice: creaLink_(req) }); });
    if (action === 'listShares') return jsonOut({ ok: true, link: elencoLink_() });
    if (action === 'deleteShare') {
      if (leggiLink_(req.codice)) PropertiesService.getScriptProperties().deleteProperty(LINK_PROP_ + req.codice);
      return jsonOut({ ok: true });
    }

    return jsonOut({ ok: false, error: 'Azione non riconosciuta: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
