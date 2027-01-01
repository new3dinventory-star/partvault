// PartVault v5.3.3 — Two-Speed Auto-Sync Engine (Struttura a Progetto + Auto-Delete)
// Struttura su Google Drive:
//   [Cartella Root]/
//     ├── Asset/                                  -> partvault_catalog.json, catalogo_partvault.csv
//     └── [Marca]/[Modello o Universale]/[Codice_Nome]/
//           -> Tutti i file del progetto (_foto01, _file01, _asset01) in un'unica cartella
//
// Retrocompatibile con file legacy in /[Marca]/[Foto|File|Asset]/ e /[Foto|File|Asset]/.

const DriveSync = (() => {
  const SUB_FOTO = 'Foto';
  const SUB_FILE = 'File';
  const SUB_ASSET = 'Asset';
  const SUB_PROGETTI = 'Progetti';
  const CATALOG_FILENAME = 'partvault_catalog.json';
  const CSV_FILENAME = 'catalogo_partvault.csv';

  const APPS_SCRIPT_TEMPLATE = "// =========================================================================\n// PartVault v11.4.1: Google Apps Script Bridge (archivio, ruoli, vetrina, richieste, avvisi e recupero della password)\n// =========================================================================\n// STRUTTURA SU GOOGLE DRIVE:\n//   [Cartella Root]/\n//     ├── Asset/                                       -> partvault_catalog.json, catalogo_partvault.csv\n//     ├── Progetti eliminati/                          -> quello che elimini finisce qui e non si cancella da solo\n//     ├── Richieste clienti/                           -> le richieste arrivate dalla vetrina\n//     └── Progetti/\n//           ├── Panatta/\n//           │     ├── Monolith/\n//           │     │     └── PAN-MON-001_Boccola/       -> Foto, .3mf, .stl, .f3d, PDF del progetto\n//           │     └── Universale/\n//           │           └── PAN-UNI-001_Perno/         -> File dei ricambi senza modello\n//           └── [Altra Marca]/\n//                 └── [Modello]/\n//                       └── [Codice_Nome]/\n//\n// COME ATTIVARLO / AGGIORNARLO IN 60 SECONDI:\n// 1. Vai su https://script.google.com (nuovo progetto o progetto esistente).\n// 2. Sostituisci il codice con tutto questo file.\n// 3. Imposta la tua chiave segreta personale qui sotto in SECRET_KEY. Dalla v11 si scrive una volta sola:\n//    lo script la ricorda, e agli aggiornamenti successivi puoi lasciare qui il testo di esempio.\n// 4. Clicca \"Esegui il deployment\" -> \"Gestisci deployment\" -> Modifica (matita)\n//    -> Versione: \"Nuova versione\" -> \"Esegui il deployment\"\n//    (oppure \"Nuovo deployment\": App web | Esegui come: Me | Accesso: Chiunque).\n// 5. Verifica URL Web App + SECRET_KEY in PartVault -> Impostazioni.\n//\n// EMAIL (codice di recupero, allarmi, richieste dei clienti): la prima volta, prima del punto 4, scegli\n// \"autorizzaEmail\" nel menu in alto, premi Esegui e dai il permesso a Google.\n//\n// PASSWORD DIMENTICATA: in PartVault premi \"Password dimenticata?\". Serve il codice mandato all'email di recupero,\n// un codice di riserva oppure la SECRET_KEY. Se qui sotto non la leggi, e in Impostazioni progetto -> Proprieta script.\n// =========================================================================\n\nvar SECRET_KEY = 'CAMBIA_QUESTA_CHIAVE_SEGRETA';\n\n// SICUREZZA (v9.3.4 — Folder Pinning obbligatorio per l'accesso con password e la Vetrina):\n// Incolla qui l'ID della tua cartella Google Drive PartVault (oppure impostalo in\n// Proprieta script -> ALLOWED_FOLDER_ID). Se copi lo script da Impostazioni -> Sync,\n// questo campo viene precompilato automaticamente. Se lasciato vuoto, il Bridge si\n// vincolera da solo alla prima cartella con cui si sincronizza (PINNED_FOLDER_ID). Dalla 11.3.1 non ne apre altre:\n// per cambiarla scrivi qui l'ID nuovo e ripubblica.\nvar ALLOWED_FOLDER_ID = '';\n\n// Opzionale (Team Gemini Vision AI — 0 € Free Tier):\n// Incolla qui la tua chiave Google AI Studio (https://aistudio.google.com/apikey)\n// oppure impostala in Impostazioni progetto -> Proprieta script -> GEMINI_API_KEY.\n// La chiave resta SOLO su Google Apps Script: tutti i membri del team (PC e PWA)\n// avranno AI Vision attivo automaticamente senza mai esporre la chiave nel browser.\nvar GEMINI_API_KEY = '';\n\n// Opzionale (Vetrina Pubblica Clienti — catalogo.html, SOLA LETTURA):\n// Imposta un token dedicato (diverso da SECRET_KEY!) qui sotto oppure in\n// Impostazioni progetto -> Proprieta script -> PUBLIC_CATALOG_TOKEN.\n// Consente ai clienti di consultare catalogo.html e le sole foto approvate\n// senza mai esporre costi, margini, codici interni, materiale, peso, stock o password.\nvar PUBLIC_CATALOG_TOKEN = '';\n\n// Un valore scritto a mano qui sopra viene ricordato nelle Proprieta script: incollando una versione\n// nuova dello script non serve riscriverlo. Se ne scrivi uno diverso, vale quello nuovo.\nvar RICORDATI_ = {};\nfunction ricordato_(nome, scritto, esempio) {\n  if (RICORDATI_[nome] && RICORDATI_[nome].scritto === scritto) return RICORDATI_[nome].valore;\n  var qui = String(scritto || '').trim();\n  if (qui === esempio) qui = '';\n  var valore = qui;\n  try {\n    var props = PropertiesService.getScriptProperties();\n    var salvato = String(props.getProperty(nome) || '').trim();\n    if (qui) {\n      var impronta = sha256Hex_(nome + ':' + qui);\n      var vista = props.getProperty('PV_SCRITTO_' + nome);\n      if (vista !== impronta) {\n        // Alla prima volta un valore gia messo a mano nelle Proprieta script ha la precedenza, come prima\n        if (!salvato || vista) { props.setProperty(nome, qui); salvato = qui; }\n        props.setProperty('PV_SCRITTO_' + nome, impronta);\n      }\n    }\n    valore = salvato || qui;\n  } catch (e) {}\n  RICORDATI_[nome] = { scritto: scritto, valore: valore };\n  return valore;\n}\n\nfunction getSecretKey_() { return ricordato_('SECRET_KEY', SECRET_KEY, 'CAMBIA_QUESTA_CHIAVE_SEGRETA'); }\n// Dalla 11 la vetrina si accende dall'app: il suo permesso vale solo se qui sopra non ce n'e uno scritto a mano\nfunction accendiVetrina_(token) {\n  var scritto = String(PUBLIC_CATALOG_TOKEN || '').trim();\n  if (scritto && scritto !== 'CAMBIA_TOKEN_VETRINA') return { ok: true, token: scritto };\n  var ora = getPublicCatalogToken_();\n  if (ora) return { ok: true, token: ora };\n  if (!/^[A-Za-z0-9_-]{8,60}$/.test(String(token || ''))) return { ok: false, error: 'Permesso della vetrina non valido.' };\n  PropertiesService.getScriptProperties().setProperty('PUBLIC_CATALOG_TOKEN', String(token));\n  RICORDATI_ = {};\n  return { ok: true, token: String(token) };\n}\nfunction getPublicCatalogToken_() { return ricordato_('PUBLIC_CATALOG_TOKEN', PUBLIC_CATALOG_TOKEN, 'CAMBIA_TOKEN_VETRINA'); }\n\n// Accesso del team con password (v9.8.0):\n// un dispositivo nuovo inserisce la password del team e riceve una chiave SUA, che si puo\n// togliere da Impostazioni -> Team senza toccare gli altri. La SECRET_KEY non esce mai da qui.\n// La password e salvata solo nelle Proprieta script, mai nel catalogo su Drive.\n// Metti false per accettare soltanto dispositivi configurati a mano con la SECRET_KEY.\nvar ALLOW_PASSWORD_SIGNIN = true;\nvar DEFAULT_PIN_1234_HASH_ = '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4';\n\nfunction constTimeEq_(a, b) {\n  var sa = String(a || '');\n  var sb = String(b || '');\n  if (!sa || sa.length !== sb.length) return false;\n  var diff = 0;\n  for (var i = 0; i < sa.length; i++) {\n    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);\n  }\n  return diff === 0;\n}\n\nfunction cleanFolderId_(raw) {\n  var s = String(raw || '').trim();\n  if (!s || s === 'INSERISCI_ID_CARTELLA_DRIVE') return '';\n  if (!/^[a-zA-Z0-9_-]{10,128}$/.test(s)) return '';\n  return s;\n}\n\nfunction getConfiguredAllowedFolderId_() {\n  return cleanFolderId_(ricordato_('ALLOWED_FOLDER_ID', ALLOWED_FOLDER_ID, 'INSERISCI_ID_CARTELLA_DRIVE'));\n}\n\nfunction getPinnedFolderId_() {\n  var explicitId = getConfiguredAllowedFolderId_();\n  if (explicitId) return explicitId;\n  try {\n    var pinned = PropertiesService.getScriptProperties().getProperty('PINNED_FOLDER_ID');\n    return cleanFolderId_(pinned);\n  } catch (e) {\n    return '';\n  }\n}\n\nfunction ensureFolderPinnedOnAuth_(folderId) {\n  var clean = cleanFolderId_(folderId);\n  if (!clean) return;\n  if (getConfiguredAllowedFolderId_()) return;\n  try {\n    var props = PropertiesService.getScriptProperties();\n    var existing = cleanFolderId_(props.getProperty('PINNED_FOLDER_ID'));\n    if (!existing) {\n      props.setProperty('PINNED_FOLDER_ID', clean);\n    }\n  } catch (e) {}\n}\n\n// Verifica ricorsiva con cache per-richiesta che un file Drive si trovi dentro la cartella root di PartVault\nfunction isFolderInsideRoot_(folder, rootId, cacheMap, depth, visiting) {\n  if (!folder || !rootId || depth > 10) return false;\n  var fid = '';\n  try { fid = folder.getId(); } catch (eId) { return false; }\n  if (!fid) return false;\n  if (fid === rootId) {\n    if (cacheMap) cacheMap[fid] = true;\n    return true;\n  }\n  if (cacheMap && cacheMap.hasOwnProperty(fid)) return !!cacheMap[fid];\n  if (visiting[fid]) return false;\n  visiting[fid] = true;\n  var inside = false;\n  try {\n    var up = folder.getParents();\n    while (up.hasNext()) {\n      if (isFolderInsideRoot_(up.next(), rootId, cacheMap, depth + 1, visiting)) {\n        inside = true;\n        break;\n      }\n    }\n  } catch (eUp) {}\n  if (cacheMap) cacheMap[fid] = inside;\n  return inside;\n}\n\nfunction isFileInsideRoot_(file, rootId, folderCache) {\n  if (!file || !rootId) return false;\n  var cacheMap = folderCache || {};\n  try {\n    var parents = file.getParents();\n    while (parents.hasNext()) {\n      if (isFolderInsideRoot_(parents.next(), rootId, cacheMap, 0, {})) return true;\n    }\n  } catch (e) {\n    return false;\n  }\n  return false;\n}\n\nfunction readPinFailState_(rlKey) {\n  try {\n    var rawProp = PropertiesService.getScriptProperties().getProperty(rlKey);\n    if (rawProp) return JSON.parse(rawProp);\n  } catch (e1) {}\n  try {\n    var rawCache = CacheService.getScriptCache().get(rlKey);\n    if (rawCache) return JSON.parse(rawCache);\n  } catch (e2) {}\n  return { count: 0, until: 0 };\n}\n\nfunction writePinFailState_(rlKey, obj) {\n  var str = JSON.stringify(obj);\n  try { PropertiesService.getScriptProperties().setProperty(rlKey, str); } catch (e1) {}\n  try { CacheService.getScriptCache().put(rlKey, str, 900); } catch (e2) {}\n}\n\nfunction clearPinFailState_(rlKey) {\n  try { PropertiesService.getScriptProperties().deleteProperty(rlKey); } catch (e1) {}\n  try { CacheService.getScriptCache().remove(rlKey); } catch (e2) {}\n}\n\n// ---------- Password del team e chiavi dei dispositivi (v9.8.0) ----------\n// La password non arriva mai fin qui: l'app manda una chiave ricavata dalla password con PBKDF2\n// (600.000 passaggi). Qui se ne conserva solo l'impronta, mescolata a un valore casuale.\nvar TEAM_PWD_PROP_ = 'PV_TEAM_PWD';\nvar DEVICE_PROP_ = 'PV_DEV_';\nvar DEVICE_KEY_PREFIX_ = 'pvd1.';\nvar VIA_PROP_ = 'PV_VIA_'; // dispositivi scollegati a cui chiedere di cancellare i dati\nvar MAX_DEVICES_ = 60;\n\n// Ruoli. Il Titolare puo tutto. Il Collaboratore lavora (ordini, stampe, magazzino, schede) ma non elimina\n// progetti e non tocca impostazioni comuni, password e dispositivi. Finche il titolare non assegna il primo\n// ruolo, tutti sono titolari: aggiornando lo script nessuno resta bloccato.\nvar TITOLARE_ = 'titolare';\nvar COLLABORATORE_ = 'collaboratore';\nvar RUOLI_PROP_ = 'PV_RUOLI';\n\nfunction ruoliAttivi_() {\n  try { return PropertiesService.getScriptProperties().getProperty(RUOLI_PROP_) === '1'; } catch (e) { return false; }\n}\nfunction ruoloDi_(d) { return d && d.r === COLLABORATORE_ ? COLLABORATORE_ : TITOLARE_; }\nfunction soloTitolare_(cosa) {\n  return jsonOut({ ok: false, soloTitolare: true, error: cosa + ' lo può fare solo un dispositivo Titolare.' });\n}\n\nfunction sha256Hex_(text) {\n  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);\n  var out = '';\n  for (var i = 0; i < bytes.length; i++) out += ('0' + (bytes[i] & 255).toString(16)).slice(-2);\n  return out;\n}\n\nfunction randomHex_() {\n  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');\n}\n\nfunction cleanDeviceName_(raw) {\n  return String(raw || '').replace(/[\\x00-\\x1f<>]/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 40) || 'Dispositivo';\n}\n\nfunction getTeamPassword_() {\n  try {\n    var raw = PropertiesService.getScriptProperties().getProperty(TEAM_PWD_PROP_);\n    var o = raw ? JSON.parse(raw) : null;\n    return (o && o.h && o.p) ? o : null;\n  } catch (e) { return null; }\n}\n\nfunction isAuthKey_(v) { return /^[a-f0-9]{64}$/.test(String(v || '')); }\n\nfunction saveTeamPassword_(authKey) {\n  var pepper = randomHex_();\n  var rec = { h: sha256Hex_(pepper + ':' + authKey), p: pepper, at: new Date().toISOString() };\n  PropertiesService.getScriptProperties().setProperty(TEAM_PWD_PROP_, JSON.stringify(rec));\n  return rec;\n}\n\n// Quello che gli altri dispositivi devono sapere: che c'e una password e da quando.\n// updatedAt e lontano nel futuro apposta: le versioni 9.7 e precedenti riscriverebbero il vecchio PIN.\nfunction teamSecurityForCatalog_(pwd) {\n  return { v: 2, pinHash: '', passwordAt: pwd.at, updatedAt: '2099-01-01T00:00:00.000Z' };\n}\n\n// Subito dopo un cambio: il vecchio PIN sparisce dal file e gli altri dispositivi si accorgono della novita.\nfunction updateCatalogSecurity_(root, dirCache, pwd) {\n  try {\n    var dir = findSubfolder(root, 'Asset', dirCache);\n    var file = dir ? findFileByName(dir, 'partvault_catalog.json') : null;\n    if (!file) return;\n    var cat = JSON.parse(file.getBlob().getDataAsString('UTF-8') || 'null');\n    if (!cat) return;\n    cat.studioSecurity = teamSecurityForCatalog_(pwd);\n    file.setContent(JSON.stringify(cat));\n  } catch (e) {\n    console.warn('Catalogo non aggiornato dopo il cambio password: ' + e); // lo fara la prossima sync\n  }\n}\n\n// ---------- Troppi errori (v11.3.0) ----------\n// Raggiunta la soglia ci si ferma: 15 minuti, poi 30, poi un'ora ogni volta. Un giorno senza errori azzera tutto.\nvar ATTESE_ = [15, 30, 60];\nfunction fermo_(rlKey) {\n  var s = readPinFailState_(rlKey);\n  return s.until && Date.now() < s.until ? Math.max(1, Math.ceil((s.until - Date.now()) / 60000)) : 0;\n}\nfunction sbagliato_(rlKey, soglia) {\n  var ora = Date.now();\n  var s = readPinFailState_(rlKey);\n  if (s.at && ora - s.at > 24 * 3600 * 1000) s = {};\n  var giri = Number(s.giri) || 0;\n  var n = (s.until && ora >= s.until ? 0 : Number(s.count) || 0) + 1;\n  var min = 0;\n  if (n >= (giri ? Math.ceil(soglia / 2) : soglia)) {\n    min = ATTESE_[Math.min(giri, ATTESE_.length - 1)];\n    giri++;\n    n = 0;\n  }\n  writePinFailState_(rlKey, { count: n, until: min ? ora + min * 60000 : 0, giri: giri, at: ora });\n  return min;\n}\nfunction troppi_(min) {\n  return { ok: false, locked: true, minuti: min, error: 'Troppi tentativi. Riprova tra ' + (min >= 60 ? 'un\\'ora.' : min + (min === 1 ? ' minuto.' : ' minuti.')) };\n}\nfunction chiProva_(bucket) {\n  try {\n    var d = bucket ? JSON.parse(PropertiesService.getScriptProperties().getProperty(DEVICE_PROP_ + bucket) || 'null') : null;\n    return d ? 'sul dispositivo \"' + d.n + '\"' : 'da un dispositivo non collegato';\n  } catch (e) { return 'da un dispositivo non collegato'; }\n}\n\n// Da chiamare dentro withScriptLock. bucket: tentativi contati a parte per ogni dispositivo gia\n// collegato, cosi chi prova da fuori non blocca chi lavora.\nfunction checkTeamPassword_(authKey, bucket) {\n  var pwd = getTeamPassword_();\n  if (!pwd) return { ok: false, noTeamPassword: true, error: 'Il team non ha ancora una password.' };\n  if (!isAuthKey_(authKey)) return { ok: false, wrongPassword: true, error: 'Password mancante.' };\n  var rlKey = 'pv_pwd_fail_' + String(bucket || 'nuovi').slice(0, 64);\n  var min = fermo_(rlKey);\n  if (min) return troppi_(min);\n  if (!constTimeEq_(sha256Hex_(pwd.p + ':' + authKey), pwd.h)) {\n    min = sbagliato_(rlKey, 8);\n    if (!min) return { ok: false, wrongPassword: true, error: 'Password errata.' };\n    allarme_('Troppe password sbagliate', 'Qualcuno ha sbagliato troppe volte la password di PartVault ' + chiProva_(bucket) + '. Per ' + min + ' minuti da li non si puo piu provare. I dati non sono stati toccati.');\n    return troppi_(min);\n  }\n  clearPinFailState_(rlKey);\n  return { ok: true, at: pwd.at };\n}\n\n// La SECRET_KEY apre tutto: anche qui, dopo 10 chiavi DIVERSE sbagliate, ci si ferma. Un dispositivo rimasto alla\n// chiave di prima ripete sempre la stessa: conta una volta sola e non blocca gli altri.\nvar CHIAVE_FAIL_ = 'pv_chiave_fail';\nfunction chiaveSbagliata_(secret) {\n  return withScriptLock(function() {\n    var k = 'pv_chiavi_viste';\n    var viste = [];\n    try { viste = JSON.parse(PropertiesService.getScriptProperties().getProperty(k) || '[]'); } catch (e) {}\n    var h = sha256Hex_('chiave:' + secret).slice(0, 12);\n    if (viste.indexOf(h) !== -1) return 0;\n    viste.push(h);\n    PropertiesService.getScriptProperties().setProperty(k, JSON.stringify(viste.slice(-40)));\n    var min = sbagliato_(CHIAVE_FAIL_, 10);\n    if (min) allarme_('Troppe SECRET_KEY sbagliate', 'Qualcuno sta provando a indovinare la SECRET_KEY dello script di PartVault. Per ' + min + ' minuti non se ne puo provare un\\'altra. I dispositivi gia collegati continuano a funzionare.');\n    return min;\n  });\n}\n\n// ---------- Allarmi e recupero della password (v11.3.0) ----------\nvar RECUPERO_PROP_ = 'PV_RECUPERO';   // { e: email, at }\nvar CODICI_PROP_ = 'PV_CODICI';       // { p, h: [impronte], at }\nvar COD_EMAIL_PROP_ = 'PV_COD_EMAIL'; // { p, h, fino, n }\nvar RESET_PROP_ = 'PV_RESET';         // { h, fino }\nfunction propJson_(k) { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(k) || 'null'); } catch (e) { return null; } }\nfunction setPropJson_(k, v) { var p = PropertiesService.getScriptProperties(); if (v) p.setProperty(k, JSON.stringify(v)); else p.deleteProperty(k); }\n// Contatore al giorno: true se si puo ancora\nfunction oggiAncora_(k, massimo) {\n  var props = PropertiesService.getScriptProperties();\n  var oggi = new Date().toISOString().slice(0, 10);\n  var c = String(props.getProperty(k) || '').split('|');\n  var n = c[0] === oggi ? Number(c[1]) || 0 : 0;\n  if (n >= massimo) return false;\n  props.setProperty(k, oggi + '|' + (n + 1));\n  return true;\n}\nfunction quandoEOra_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), \"dd/MM/yyyy 'alle' HH:mm\"); }\nfunction emailRecupero_() { return indirizziEmail_((propJson_(RECUPERO_PROP_) || {}).e)[0] || ''; }\n\n// Google manda al massimo 100 email al giorno, una per destinatario. Le ultime 15 restano ai codici di recupero e agli\n// allarmi che contano: chi manda richieste finte o sbaglia apposta non puo consumarle.\nfunction restaPosto_(quanti) {\n  try { return MailApp.getRemainingDailyQuota() - (quanti || 1) >= 15; } catch (e) { return true; }\n}\n\n// Va all'email di recupero; se non c'e, a quella degli avvisi.\n// Due conteggi: i \"troppi errori\" li puo provocare chiunque, anche apposta, e sono al massimo 10 al giorno. Quelli che\n// contano (password cambiata, email di recupero cambiata, codice di riserva usato) non dipendono da loro.\nfunction allarme_(oggetto, testo, conta, a_chi) {\n  try {\n    var dove = a_chi || emailRecupero_() || indirizziEmail_((propJson_('PV_AVVISI') || {}).e).join(',');\n    if (!dove) return false;\n    if (!conta && !restaPosto_(dove.split(',').length)) return false;\n    if (!oggiAncora_(conta ? 'PV_ALLARMI_SERI' : 'PV_ALLARMI', conta ? 20 : 10)) return false;\n    manda_({ to: dove, subject: 'PartVault: ' + oggetto.charAt(0).toLowerCase() + oggetto.slice(1), body: testo + '\\n\\n' + quandoEOra_(), name: 'PartVault Studio' });\n    return true;\n  } catch (e) { console.warn('Allarme non partito: ' + e); return false; }\n}\n\n// \"mario.rossi@gmail.com\" -> \"m•••@g•••.com\": chi e il titolare la riconosce, gli altri no\nfunction maschera_(email) {\n  var m = /^(.)[^@]*@(.)[^@]*?(\\.[^.@]+)$/.exec(String(email || ''));\n  return m ? m[1] + '•••@' + m[2] + '•••' + m[3] : '';\n}\nfunction statoRecupero_() {\n  var c = propJson_(CODICI_PROP_);\n  return { email: maschera_(emailRecupero_()), codici: c && c.h ? c.h.length : 0, creati: (c && c.at) || '' };\n}\n\n// Senza chiave: solo la cartella vincolata, come per l'accesso con password\nfunction cartellaGiusta_(req) {\n  var id = cleanFolderId_(req.folderId);\n  var pin = getPinnedFolderId_();\n  return !!id && !!pin && constTimeEq_(id, pin);\n}\n\nfunction mandaCodice_(req, caller) {\n  var a = emailRecupero_();\n  if (!a) return { ok: false, error: 'Nessuna email di recupero impostata.' };\n  var prima = propJson_(COD_EMAIL_PROP_);\n  if (prima && Date.now() - prima.dal < 60000) return { ok: false, error: 'Ne ho appena mandato uno. Aspetta un minuto prima di chiederne un altro.' };\n  var conto = 'PV_COD_OGGI_' + ((caller && caller.id) || 'nuovi');\n  var contoPrima = PropertiesService.getScriptProperties().getProperty(conto) || '';\n  if (!oggiAncora_(conto, 5)) return { ok: false, error: 'Per oggi basta: usa un codice di riserva o la SECRET_KEY, oppure riprova domani.' };\n  // 8 cifre senza preferenze: si scartano i valori che renderebbero alcune cifre piu probabili\n  var cod = '';\n  while (cod.length < 8) {\n    var h = randomHex_();\n    for (var i = 0; i < h.length && cod.length < 8; i += 2) { var v = parseInt(h.substr(i, 2), 16); if (v < 250) cod += v % 10; }\n  }\n  var nome = caller && caller.nome ? caller.nome : cleanDeviceName_(req.deviceName);\n  try {\n    manda_({\n      to: a, name: 'PartVault Studio', subject: 'Il codice per la password di PartVault',\n      body: 'Codice: ' + cod.slice(0, 4) + ' ' + cod.slice(4) + '\\n\\nVale 10 minuti e una volta sola. Lo ha chiesto \"' + nome + '\", ' + quandoEOra_() + '.\\n\\n' +\n        'Chi lo scrive cambia la password di tutto il team e diventa Titolare: non dettarlo a nessuno.\\n' +\n        'Se non lo hai chiesto tu, ignora questa email: senza il codice non succede niente.'\n    });\n  } catch (e) {\n    PropertiesService.getScriptProperties().setProperty(conto, contoPrima); // non partita: non conta\n    return erroreEmail_(e);\n  }\n  var p = randomHex_();\n  setPropJson_(COD_EMAIL_PROP_, { p: p, h: sha256Hex_(p + ':' + cod), dal: Date.now(), fino: Date.now() + 10 * 60000, n: 0 });\n  return { ok: true, email: maschera_(a) };\n}\n\nfunction entraConCodice_(req, caller) {\n  var rlKey = 'pv_rec_fail_' + ((caller && caller.id) || 'nuovi');\n  var min = fermo_(rlKey);\n  if (min) return troppi_(min);\n  var come = '';\n  var restano = -1;\n  if (/^\\d{8}$/.test(String(req.codice || ''))) {\n    var c = propJson_(COD_EMAIL_PROP_);\n    if (c && Date.now() > c.fino) return { ok: false, scaduto: true, error: 'Il codice è scaduto: fattene mandare un altro.' };\n    if (c && constTimeEq_(sha256Hex_(c.p + ':' + req.codice), c.h)) { come = 'email'; setPropJson_(COD_EMAIL_PROP_, null); }\n    else if (c) { c.n++; setPropJson_(COD_EMAIL_PROP_, c.n >= 5 ? null : c); } // dopo 5 errori quel codice non vale piu\n  } else if (isAuthKey_(req.riserva)) {\n    var r = propJson_(CODICI_PROP_) || { h: [] };\n    var imp = sha256Hex_(r.p + ':' + req.riserva);\n    var resto = r.h.filter(function(x) { return !constTimeEq_(x, imp); });\n    if (resto.length < r.h.length) { come = 'riserva'; r.h = resto; restano = resto.length; setPropJson_(CODICI_PROP_, r); }\n  }\n  if (!come) {\n    min = sbagliato_(rlKey, 8);\n    if (!min) return { ok: false, codiceErrato: true, error: 'Codice non valido.' };\n    allarme_('Troppi codici di recupero sbagliati', 'Qualcuno ha provato troppi codici di recupero ' + chiProva_(caller && caller.id) + '. Per ' + min + ' minuti da li non si puo piu provare.');\n    return troppi_(min);\n  }\n  clearPinFailState_(rlKey);\n  var chiave = String(req.secret || '');\n  if (caller && caller.id) cambiaDispositivo_(caller.id, function(d) { d.r = TITOLARE_; });\n  else chiave = issueDevice_(req.deviceName, TITOLARE_).secret;\n  var gettone = randomHex_();\n  setPropJson_(RESET_PROP_, { h: sha256Hex_(gettone), fino: Date.now() + 20 * 60000 });\n  if (come === 'riserva') allarme_('Usato un codice di riserva', 'Un codice di riserva e stato usato per entrare in PartVault, su \"' + (caller ? caller.nome : cleanDeviceName_(req.deviceName)) + '\". Ne restano ' + restano + '. Se non sei stato tu, cambia subito la password e scollega quel dispositivo.', true);\n  return { ok: true, secret: chiave, reset: gettone, codici: statoRecupero_().codici };\n}\nfunction gettoneValido_(gettone) {\n  var r = propJson_(RESET_PROP_);\n  return !!gettone && !!r && Date.now() < r.fino && constTimeEq_(sha256Hex_(gettone), r.h);\n}\n\n// email: undefined = resta com'e, '' = toglila. codici: le impronte dei codici di riserva nuovi.\nfunction impostaRecupero_(req) {\n  var out = { ok: true };\n  if (req.email !== undefined) {\n    var vecchia = emailRecupero_();\n    var nuova = indirizziEmail_(req.email)[0] || '';\n    if (String(req.email).trim() && !nuova) return { ok: false, error: 'Questo indirizzo email non è valido.' };\n    if (nuova !== vecchia) {\n      setPropJson_(RECUPERO_PROP_, nuova ? { e: nuova, at: new Date().toISOString() } : null);\n      setPropJson_(COD_EMAIL_PROP_, null);\n      if (vecchia) allarme_('Email di recupero cambiata', 'Questo indirizzo non serve piu a recuperare la password di PartVault. Se non sei stato tu, cambia subito la password.', true, vecchia);\n      if (nuova) {\n        try {\n          manda_({ to: nuova, name: 'PartVault Studio', subject: 'Email di recupero di PartVault', body: 'Da ora, se dimentichi la password di PartVault, il codice per crearne una nuova arriva qui.\\nQui arrivano anche gli allarmi: troppi errori, password cambiata.\\n\\n' + quandoEOra_() });\n          out.mandata = true;\n        } catch (e) { out.avviso = erroreEmail_(e).error; }\n      }\n    }\n  }\n  if (Array.isArray(req.codici)) {\n    var l = req.codici.filter(isAuthKey_).slice(0, 12);\n    var p = randomHex_();\n    setPropJson_(CODICI_PROP_, l.length ? { p: p, h: l.map(function(x) { return sha256Hex_(p + ':' + x); }), at: new Date().toISOString() } : null);\n  }\n  out.recupero = statoRecupero_();\n  return out;\n}\n\n// ---------- Dispositivi ----------\nfunction cambiaDispositivo_(id, fai) {\n  var props = PropertiesService.getScriptProperties();\n  var raw = id ? props.getProperty(DEVICE_PROP_ + id) : '';\n  if (!raw) return null;\n  var d = JSON.parse(raw);\n  fai(d);\n  props.setProperty(DEVICE_PROP_ + id, JSON.stringify(d));\n  return d;\n}\n// Dopo un cambio di password gli altri dispositivi hanno 3 giorni per scrivere quella nuova: poi smettono di\n// sincronizzare finche non lo fanno. I dati che hanno gia restano li.\nvar GIORNI_PER_ALLINEARSI_ = 3;\nfunction tuttiDaAllineare_(tranne) {\n  var ora = new Date().toISOString();\n  listDevices_().forEach(function(d) { if (d.id !== tranne) cambiaDispositivo_(d.id, function(x) { if (!x.da) x.da = ora; }); });\n}\n\nfunction listDevices_() {\n  var all = PropertiesService.getScriptProperties().getProperties();\n  var out = [];\n  for (var k in all) {\n    if (k.indexOf(DEVICE_PROP_) !== 0) continue;\n    try {\n      var d = JSON.parse(all[k]);\n      out.push({ id: k.slice(DEVICE_PROP_.length), name: d.n || 'Dispositivo', createdAt: d.c || '', lastSeenAt: d.s || d.c || '', ruolo: ruoloDi_(d), daAllineare: d.da || '', app: d.a || '', via: d.u || '' });\n    } catch (e) {}\n  }\n  out.sort(function(a, b) { return a.lastSeenAt < b.lastSeenAt ? 1 : -1; });\n  return out;\n}\n\nfunction issueDevice_(name, ruolo) {\n  var props = PropertiesService.getScriptProperties();\n  var list = listDevices_();\n  // Oltre il limite esce quello che non si vede da piu tempo\n  for (var i = MAX_DEVICES_ - 1; i < list.length; i++) props.deleteProperty(DEVICE_PROP_ + list[i].id);\n  var id = randomHex_().slice(0, 12);\n  var key = randomHex_();\n  var now = new Date().toISOString();\n  props.setProperty(DEVICE_PROP_ + id, JSON.stringify({ h: sha256Hex_(key), n: cleanDeviceName_(name), c: now, s: now, r: ruolo === COLLABORATORE_ ? COLLABORATORE_ : TITOLARE_ }));\n  return { id: id, secret: DEVICE_KEY_PREFIX_ + id + '.' + key };\n}\n\n// Chi sta chiamando: { master: true } con la SECRET_KEY, { id: ... } con la chiave di un dispositivo.\nfunction authCaller_(secret) {\n  var s = String(secret || '');\n  if (!s) return null;\n  if (s.indexOf(DEVICE_KEY_PREFIX_) !== 0) return constTimeEq_(s, getSecretKey_()) ? { master: true, id: '', ruolo: TITOLARE_ } : null;\n  var m = /^pvd1\\.([a-f0-9]{12})\\.([a-f0-9]{64})$/.exec(s);\n  if (!m) return null;\n  try {\n    var props = PropertiesService.getScriptProperties();\n    var raw = props.getProperty(DEVICE_PROP_ + m[1]);\n    var d = raw ? JSON.parse(raw) : null;\n    if (!d || !constTimeEq_(sha256Hex_(m[2]), String(d.h))) return null;\n    // \"Ultimo uso\" si scrive al massimo due volte al giorno\n    if (Date.now() - (Date.parse(d.s) || 0) > 12 * 3600 * 1000) {\n      d.s = new Date().toISOString();\n      try { props.setProperty(DEVICE_PROP_ + m[1], JSON.stringify(d)); } catch (e1) {}\n    }\n    return { master: false, id: m[1], nome: d.n || '', ruolo: ruoloDi_(d), da: d.da || '', app: d.a || '', via: d.u || '' };\n  } catch (e) { return null; }\n}\n\n// Un dispositivo scollegato con \"cancella anche i dati\" lo scopre alla prima chiamata. L'ordine vale solo\n// per chi presenta la sua vecchia chiave: nessuno puo farlo arrivare a un altro.\nfunction deveCancellare_(secret) {\n  var m = /^pvd1\\.([a-f0-9]{12})\\.([a-f0-9]{64})$/.exec(String(secret || ''));\n  if (!m) return false;\n  try {\n    var v = JSON.parse(PropertiesService.getScriptProperties().getProperty(VIA_PROP_ + m[1]) || 'null');\n    return !!v && constTimeEq_(sha256Hex_(m[2]), String(v.h));\n  } catch (e) { return false; }\n}\n\nfunction scollega_(id, cancella) {\n  var props = PropertiesService.getScriptProperties();\n  if (cancella) {\n    var d = {};\n    try { d = JSON.parse(props.getProperty(DEVICE_PROP_ + id) || '{}'); } catch (e) {}\n    var via = Object.keys(props.getProperties()).filter(function(k) { return k.indexOf(VIA_PROP_) === 0; });\n    if (via.length >= 100) via.slice(0, via.length - 99).forEach(function(k) { props.deleteProperty(k); });\n    if (d.h) props.setProperty(VIA_PROP_ + id, JSON.stringify({ h: d.h, at: new Date().toISOString() }));\n  }\n  props.deleteProperty(DEVICE_PROP_ + id);\n}\n\n// Da eseguire a mano dall'editor di Apps Script se la password e andata persa.\nfunction azzeraPasswordTeam() {\n  PropertiesService.getScriptProperties().deleteProperty(TEAM_PWD_PROP_);\n  ['pv_pwd_fail_nuovi', 'pv_rec_fail_nuovi', CHIAVE_FAIL_].forEach(clearPinFailState_);\n}\n\n// Da eseguire a mano: toglie l'accesso a tutti i dispositivi. Per rientrare serve la password.\nfunction scollegaTuttiIDispositivi() {\n  var props = PropertiesService.getScriptProperties();\n  listDevices_().forEach(function(d) { props.deleteProperty(DEVICE_PROP_ + d.id); });\n}\n\nfunction getPubCacheKeys_(folderId) {\n  var clean = String(folderId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);\n  return {\n    meta: 'pv_pub_v4_meta_' + clean,\n    chunkPrefix: 'pv_pub_v4_c_' + clean + '_',\n    logo: 'pv_pub_logo_v4_' + clean,\n    legacyMain: 'pv_pub_v2_' + clean,\n    legacyLogo: 'pv_pub_logo_v2_' + clean\n  };\n}\n\nfunction invalidatePublicCatalogCache_(folderId) {\n  try {\n    var keys = getPubCacheKeys_(folderId);\n    var cache = CacheService.getScriptCache();\n    var toRemove = [keys.meta, keys.logo, keys.legacyMain, keys.legacyLogo];\n    for (var i = 0; i < 12; i++) toRemove.push(keys.chunkPrefix + i);\n    cache.removeAll(toRemove);\n  } catch (e) {}\n}\n\nfunction loadPublicCatalogCached_(folderId) {\n  var keys = getPubCacheKeys_(folderId);\n  var cache = null;\n  try { cache = CacheService.getScriptCache(); } catch (e) { cache = null; }\n\n  if (cache) {\n    try {\n      var rawMeta = cache.get(keys.meta);\n      if (rawMeta) {\n        var meta = JSON.parse(rawMeta);\n        var nChunks = Number(meta && meta.chunks) || 0;\n        if (nChunks > 0 && nChunks <= 12) {\n          var chunkKeys = [];\n          for (var ci = 0; ci < nChunks; ci++) chunkKeys.push(keys.chunkPrefix + ci);\n          var got = cache.getAll(chunkKeys);\n          var joined = '';\n          var complete = true;\n          for (var cj = 0; cj < nChunks; cj++) {\n            var partStr = got[chunkKeys[cj]];\n            if (typeof partStr !== 'string') { complete = false; break; }\n            joined += partStr;\n          }\n          if (complete && joined) {\n            var jsonStr = joined;\n            if (meta.gzip) {\n              var gzBytes = Utilities.base64Decode(joined);\n              jsonStr = Utilities.ungzip(Utilities.newBlob(gzBytes, 'application/x-gzip')).getDataAsString('UTF-8');\n            }\n            var parsedHit = JSON.parse(jsonStr);\n            if (parsedHit && parsedHit.payload && parsedHit.allowedPhotoIds) {\n              if (meta.hasSeparateLogo) {\n                var cachedLogo = cache.get(keys.logo) || '';\n                if (cachedLogo) parsedHit.payload.customLogo = cachedLogo;\n              }\n              return { ok: true, cached: true, payload: parsedHit.payload, allowedPhotoIds: parsedHit.allowedPhotoIds };\n            }\n          }\n        }\n      }\n    } catch (cErr) {}\n  }\n\n  var pubRoot = DriveApp.getFolderById(folderId);\n  var pubDirCache = {};\n  var pubAssetDir = findSubfolder(pubRoot, 'Asset', pubDirCache);\n  if (!pubAssetDir) return { ok: false, error: 'Catalogo non ancora pubblicato.' };\n  var pubCatFile = findFileByName(pubAssetDir, 'partvault_catalog.json');\n  if (!pubCatFile) return { ok: false, error: 'Catalogo non ancora pubblicato.' };\n  var pubParsed = JSON.parse(pubCatFile.getBlob().getDataAsString('UTF-8') || '{}');\n  var built = buildSanitizedPublicPayload_(pubParsed, pubCatFile.getLastUpdated().toISOString());\n\n  if (cache) {\n    try {\n      var logoStr = built.payload.customLogo || '';\n      var hasSepLogo = false;\n      var payloadForCache = {\n        ok: true,\n        updatedAt: built.payload.updatedAt,\n        companyName: built.payload.companyName,\n        customLogo: '',\n        whatsappNumber: built.payload.whatsappNumber,\n        catalogSubtitle: built.payload.catalogSubtitle,\n        vetrina: built.payload.vetrina,\n        richieste: true,\n        items: built.payload.items\n      };\n      if (logoStr && logoStr.length < 95000) {\n        cache.put(keys.logo, logoStr, 300);\n        hasSepLogo = true;\n      } else if (!logoStr) {\n        cache.remove(keys.logo);\n      }\n      var mainStr = JSON.stringify({\n        payload: payloadForCache,\n        allowedPhotoIds: built.allowedPhotoIds\n      });\n      var isGzip = false;\n      var storeStr = mainStr;\n      try {\n        var gzBlob = Utilities.gzip(Utilities.newBlob(mainStr, 'application/json', 'pub.json'));\n        var gzB64 = Utilities.base64Encode(gzBlob.getBytes());\n        if (gzB64.length < mainStr.length) {\n          storeStr = gzB64;\n          isGzip = true;\n        }\n      } catch (gzErr) {}\n\n      var CHUNK_SIZE = 85000;\n      var totalChunks = Math.ceil(storeStr.length / CHUNK_SIZE);\n      if (totalChunks >= 1 && totalChunks <= 12) {\n        var putMap = {};\n        for (var k = 0; k < totalChunks; k++) {\n          putMap[keys.chunkPrefix + k] = storeStr.slice(k * CHUNK_SIZE, (k + 1) * CHUNK_SIZE);\n        }\n        putMap[keys.meta] = JSON.stringify({\n          chunks: totalChunks,\n          gzip: isGzip,\n          hasSeparateLogo: hasSepLogo\n        });\n        cache.putAll(putMap, 300);\n      }\n    } catch (wErr) {}\n  }\n\n  return { ok: true, cached: false, payload: built.payload, allowedPhotoIds: built.allowedPhotoIds };\n}\n\nfunction makePublicPartId_(rawId) {\n  var s = String(rawId || '');\n  var h = 0x811c9dc5;\n  for (var i = 0; i < s.length; i++) {\n    h ^= s.charCodeAt(i);\n    h = Math.imul ? Math.imul(h, 0x01000193) : ((h * 16777619) >>> 0);\n  }\n  return 'P-' + ((h >>> 0).toString(16).toUpperCase().padStart ? (h >>> 0).toString(16).toUpperCase().padStart(8, '0') : ('00000000' + (h >>> 0).toString(16).toUpperCase()).slice(-8));\n}\n\nfunction isPartPublicVisible_(part, hideWip) {\n  if (!part || part.deleted) return false;\n  var st = String(part.status || '').trim();\n  if (st === 'Da sistemare') return false;\n  if (hideWip && (st === 'In revisione' || st === 'Bozza' || st === 'Prototipo')) return false;\n  return true;\n}\n\n// v9.6.0: gli altri attrezzi su cui va bene lo stesso ricambio (solo marca e modello)\nfunction publicCompat_(lista) {\n  var out = [];\n  var src = Array.isArray(lista) ? lista : [];\n  for (var i = 0; i < src.length && out.length < 60; i++) {\n    var b = String((src[i] && src[i].brand) || '').trim().slice(0, 80);\n    if (b) out.push({ brand: b, model: String(src[i].model || '').trim().slice(0, 80) });\n  }\n  return out;\n}\n\n// Le immagini create dal 3D: l'immagine ferma e il giro. Il file 3D non esce mai da qui.\nfunction giroPubblico_(g) {\n  if (!g || !g.fotoDrive) return null;\n  var box = (Array.isArray(g.box) ? g.box : []).slice(0, 4).map(function(x) { return Math.round((Number(x) || 0) * 10) / 10; });\n  return { foto: String(g.fotoDrive), giro: String(g.giroDrive || ''), n: Number(g.n) || 0, col: Number(g.col) || 0, box: box, v: Number(g.v) || 1 };\n}\n\n// Pezzi a scaffale gia promessi a un ordine: il cliente vede \"Pronto\" solo se ne resta almeno uno libero.\n// Stesso conto di conti_ordini.js nell'app.\nfunction impegnati_(coda) {\n  var out = {};\n  (Array.isArray(coda) ? coda : []).forEach(function(j) {\n    if (!j || j.deleted || !j.fromStock || j.status === 'Completato') return;\n    out['p' + j.partId] = (out['p' + j.partId] || 0) + Math.max(1, parseInt(j.qty || 1, 10) || 1);\n  });\n  return out;\n}\n\nfunction buildSanitizedPublicPayload_(rawCat, modifiedTime) {\n  var ss = (rawCat && rawCat.studioSettings && typeof rawCat.studioSettings === 'object') ? rawCat.studioSettings : {};\n  var sb = (rawCat && rawCat.studioBrand && typeof rawCat.studioBrand === 'object') ? rawCat.studioBrand : {};\n  var hideWip = ss.hideWipInClientMode !== false;\n  var parts = (rawCat && Array.isArray(rawCat.parts)) ? rawCat.parts : [];\n  var publicItems = [];\n  var allowedPhotoIds = {};\n  var impegnati = impegnati_(rawCat && rawCat.printQueue);\n\n  for (var i = 0; i < parts.length; i++) {\n    var p = parts[i];\n    if (!isPartPublicVisible_(p, hideWip)) continue;\n    var photosRaw = Array.isArray(p.photos) ? p.photos : [];\n    var pubPhotos = [];\n    for (var j = 0; j < photosRaw.length; j++) {\n      var ph = photosRaw[j];\n      if (ph && ph.driveFileId) {\n        var fid = String(ph.driveFileId).trim();\n        if (fid) {\n          pubPhotos.push({ fileId: fid, isCover: !!ph.isCover });\n          allowedPhotoIds[fid] = true;\n        }\n      }\n    }\n    var numPrice = (p.price !== '' && p.price !== null && p.price !== undefined && !isNaN(Number(p.price)) && Number(p.price) > 0)\n      ? Number(p.price)\n      : null;\n    var stockVal = Number(p.stock);\n    var availableNow = (p.stock !== '' && p.stock !== null && p.stock !== undefined && !isNaN(stockVal) && stockVal > (impegnati['p' + p.id] || 0));\n    var giro = giroPubblico_(p.giro);\n    if (giro) {\n      allowedPhotoIds[giro.foto] = true;\n      if (giro.giro) allowedPhotoIds[giro.giro] = true;\n    }\n    publicItems.push({\n      pubId: makePublicPartId_(p.id),\n      name: String(p.name || 'Prodotto').trim(),\n      brand: String(p.brand || '').trim(),\n      model: String(p.model || '').trim(),\n      compat: publicCompat_(p.compat),\n      dimensions: String(p.dimensions || '').trim(),\n      price: numPrice,\n      availableNow: availableNow,\n      description: String(p.clientNotes || '').trim(),\n      photos: pubPhotos,\n      giro: giro\n    });\n  }\n\n  var waClean = String(ss.whatsappNumber || '').replace(/[^0-9]/g, '');\n  return {\n    allowedPhotoIds: allowedPhotoIds,\n    payload: {\n      ok: true,\n      updatedAt: String(modifiedTime || ''),\n      companyName: String(ss.companyName || 'PartVault Studio').trim() || 'PartVault Studio',\n      customLogo: (typeof sb.customLogo === 'string' && sb.customLogo.length <= 160000) ? sb.customLogo : '',\n      whatsappNumber: waClean,\n      catalogSubtitle: String(ss.catalogSubtitle || '').trim(),\n      vetrina: {\n        chi: String(ss.vetrinaChi || '').trim().slice(0, 600),\n        citta: String(ss.vetrinaCitta || '').trim().slice(0, 80),\n        telefono: String(ss.vetrinaTelefono || '').trim().slice(0, 40),\n        email: String(ss.vetrinaEmail || '').trim().slice(0, 120),\n        titolare: String(ss.vetrinaTitolare || '').trim().slice(0, 200),\n        privacy: String(ss.vetrinaPrivacy || '').trim().slice(0, 6000),\n        mesi: mesiRichieste_(ss.richiesteMesi),\n        avvisi: indirizziEmail_(ss.avvisiEmail).length > 0 // l'informativa dice che una copia arriva per email\n      },\n      richieste: true,\n      items: publicItems\n    }\n  };\n}\n\nfunction getGeminiApiKey_() { return ricordato_('GEMINI_API_KEY', GEMINI_API_KEY, 'INSERISCI_CHIAVE_GEMINI'); }\n\nfunction parseGeminiJsonServer_(text) {\n  var clean = String(text || '').trim();\n  var fence = clean.match(/```(?:json)?\\s*([\\s\\S]*?)```/i);\n  if (fence && fence[1]) clean = fence[1].trim();\n  var start = clean.indexOf('{');\n  var end = clean.lastIndexOf('}');\n  if (start >= 0 && end > start) clean = clean.slice(start, end + 1);\n  return JSON.parse(clean);\n}\n\nfunction invokeGeminiVisionOnce_(apiKey, model, imageBase64, labelCropBase64, inventoryCatalog, extraImageBase64, colorHint, refPhotos) {\n  var hasCrop = !!(labelCropBase64 && String(labelCropBase64).length > 100);\n  var hasExtra = !!(extraImageBase64 && String(extraImageBase64).length > 100);\n  var refs = Array.isArray(refPhotos) ? refPhotos.filter(function(x) { return x && x.code && x.imageBase64 && String(x.imageBase64).length > 100; }).slice(0, 3) : [];\n  var invText = String(inventoryCatalog || '').trim().slice(0, 9500);\n  var colHintStr = String(colorHint || '').trim().slice(0, 140);\n  var imgDesc = hasCrop && hasExtra\n    ? 'queste TRE foto della stessa bobina (1: ritaglio HD dell\\'etichetta; 2: vista intera angolazione 1; 3: seconda angolazione / retro).'\n    : (hasCrop\n      ? 'queste DUE foto della stessa bobina (1: ritaglio HD dell\\'etichetta; 2: vista intera della bobina per colore reale del filo e tipo di rocchetto).'\n      : (hasExtra\n        ? 'queste DUE angolazioni della stessa bobina di filamento 3D.'\n        : 'questa foto di una bobina / etichetta di filamento 3D.'));\n  var promptLines = [\n    'Sei un esperto di filamenti per stampa 3D. Analizza ' + imgDesc,\n    'PASSO 1 (OBBLIGATORIO): Trascrivi in \"rawLabelText\" tutte le parole, sigle, numeri, SKU a 5 cifre e codici effettivamente leggibili sull\\'etichetta senza inventare nulla.',\n    'PASSO 2: Da quella trascrizione e dall\\'aspetto del filo/rocchetto compila marca, linea, materiale, colore, peso, temperature e barcodeOrSku.'\n  ];\n  if (colHintStr) {\n    promptLines.push('Colore reale campionato dal mirino calibrato sul filo (utile contro dominanti LED): ' + colHintStr + '.');\n  }\n  if (refs.length > 0) {\n    promptLines.push('In fondo alle immagini trovi anche ' + refs.length + ' FOTO DI RIFERIMENTO di bobine gia salvate in officina (ciascuna preceduta dal suo CODICE): confrontale visivamente (etichetta, font, rocchetto, tono colore) con la bobina fotografata.');\n  }\n  if (invText) {\n    promptLines.push(\n      '',\n      'INVENTARIO BOBINE OFFICINA (pre-ordinato per affinita; formato: CODICE | Marca | Materiale | Colore | Posizione | Barcode):',\n      invText,\n      'Confronta la bobina in foto con questo inventario tenendo conto di sinonimi IT/EN (es. Charcoal/Jet Black = Nero/Grigio Scuro, Jade White = Bianco, PETG-HF = PETG HF). Inserisci in \"topCandidates\" fino a 3 possibili corrispondenze dall\\'elenco ordinate per probabilita (usa SOLO codici presenti nell\\'elenco). Se il primo candidato e chiaramente corretto inseriscilo anche in \"matchedSpoolCode\" con \"matchConfidence\" (0-100) e \"matchReason\". Se non corrisponde lascia \"matchedSpoolCode\" vuoto \"\".'\n    );\n  }\n  promptLines.push(\n    '',\n    'Restituisci ESCLUSIVAMENTE un oggetto JSON valido con queste chiavi esatte:',\n    '{',\n    '  \"rawLabelText\": \"trascrizione letterale del testo leggibile sull\\'etichetta\",',\n    '  \"brand\": \"marca esatta es. Bambu Lab, Sunlu, eSUN, Polymaker, Prusament, Elegoo, Creality, Overture, Eryone, QIDI oppure stringa vuota\",',\n    '  \"line\": \"linea/serie es. PLA Basic, PLA Matte, PETG HF, PETG-CF, PAHT-CF, PolyLite PLA oppure stringa vuota\",',\n    '  \"material\": \"materiale normalizzato es. PLA, PLA Matte, PLA Silk, PLA+, PETG, PETG HF, PETG-CF, ASA, ABS, PA6-CF, PAHT-CF, TPU 95A, PC\",',\n    '  \"colorName\": \"nome colore in italiano chiaro es. Nero, Grigio Antracite, Bianco, Rosso, Blu, Verde, Trasparente\",',\n    '  \"colorHex\": \"colore esadecimale stimato del filamento es. #2B2F36 oppure stringa vuota\",',\n    '  \"weightGrams\": 1000,',\n    '  \"spoolType\": \"plastic | cardboard | refill | unknown\",',\n    '  \"nozzleTemp\": \"es. 230-250°C oppure stringa vuota\",',\n    '  \"bedTemp\": \"es. 70-80°C oppure stringa vuota\",',\n    '  \"barcodeOrSku\": \"eventuale codice EAN/UPC o SKU a 5 cifre letto sull\\'etichetta oppure stringa vuota\",',\n    '  \"confidence\": 0-100,',\n    '  \"matchedSpoolCode\": \"CODICE esatto dall\\'inventario officina se corrisponde, altrimenti stringa vuota\",',\n    '  \"matchConfidence\": 0,',\n    '  \"matchReason\": \"breve motivazione del match in italiano oppure stringa vuota\",',\n    '  \"topCandidates\": [{\"code\": \"CODICE\", \"confidence\": 85, \"reason\": \"differenza chiave o motivo\"}]',\n    '}',\n    'Se un campo non e leggibile usa \"\" (o null per weightGrams). Non inventare codici fuori elenco.'\n  );\n  var prompt = promptLines.join('\\n');\n\n  var reqParts = [{ text: prompt }];\n  if (hasCrop) {\n    reqParts.push({ text: 'FOTO 1 — Ritaglio ravvicinato etichetta:' });\n    reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: String(labelCropBase64) } });\n  }\n  reqParts.push({ text: hasCrop ? 'FOTO 2 — Vista intera della bobina:' : 'FOTO — Bobina da riconoscere:' });\n  reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: String(imageBase64) } });\n  if (hasExtra) {\n    reqParts.push({ text: 'FOTO EXTRA — Seconda angolazione della stessa bobina:' });\n    reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: String(extraImageBase64) } });\n  }\n  for (var ri = 0; ri < refs.length; ri++) {\n    reqParts.push({ text: 'RIFERIMENTO OFFICINA ' + String(refs[ri].code) + ':' });\n    reqParts.push({ inline_data: { mime_type: 'image/jpeg', data: String(refs[ri].imageBase64) } });\n  }\n\n  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';\n  var sendReq = function(useHighRes) {\n    var genCfg = {\n      temperature: 0.1,\n      maxOutputTokens: 8192, // il ragionamento del modello conta nel limite: con 1280 la risposta usciva tagliata\n      responseMimeType: 'application/json'\n    };\n    if (useHighRes) genCfg.mediaResolution = 'MEDIA_RESOLUTION_HIGH';\n    return UrlFetchApp.fetch(url, {\n      method: 'post',\n      contentType: 'application/json',\n      headers: { 'x-goog-api-key': apiKey },\n      payload: JSON.stringify({ contents: [{ parts: reqParts }], generationConfig: genCfg }),\n      muteHttpExceptions: true\n    });\n  };\n  var res = sendReq(true);\n  var code = res.getResponseCode();\n  var bodyTxt = res.getContentText() || '';\n  if (code === 400 && /mediaResolution|Unknown name/i.test(bodyTxt)) {\n    res = sendReq(false);\n    code = res.getResponseCode();\n    bodyTxt = res.getContentText() || '';\n  }\n  if (code < 200 || code >= 300) {\n    var errMsg = 'Errore Gemini HTTP ' + code;\n    try {\n      var errObj = JSON.parse(bodyTxt);\n      if (errObj && errObj.error && errObj.error.message) errMsg = errObj.error.message;\n    } catch (pe) {}\n    return { ok: false, httpStatus: code, error: errMsg };\n  }\n  var data = JSON.parse(bodyTxt);\n  var parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];\n  var outTxt = '';\n  for (var i = 0; i < parts.length; i++) {\n    if (parts[i] && parts[i].text && !parts[i].thought) outTxt += parts[i].text + '\\n';\n  }\n  if (!outTxt.trim()) return { ok: false, httpStatus: 500, error: 'Risposta vuota da Gemini Vision.' };\n  var parsed = parseGeminiJsonServer_(outTxt);\n  return { ok: true, result: parsed, modelUsed: model };\n}\n\n// v9.4.0: l'AI legge soltanto l'etichetta. A quale bobina corrisponda lo decide l'app,\n// confrontando i dati letti con il magazzino.\nfunction leggiEtichettaGemini_(apiKey, model, labelBase64, imageBase64, semplice) {\n  var richiesta = [\n    'Le foto mostrano la stessa bobina di filamento per stampa 3D: la prima è l\\'etichetta raddrizzata, la seconda la bobina intera.',\n    'Trascrivi quello che è scritto sull\\'etichetta. Non dedurre e non completare: se una cosa non si legge lascia la stringa vuota.',\n    'testo: tutte le parole e i numeri leggibili, riga per riga.',\n    'marca: il produttore scritto sull\\'etichetta.',\n    'linea: il nome del prodotto così come è scritto (per esempio \"PETG HF\", \"PolyTerra PLA\", \"Hyper PLA\").',\n    'materiale: la sigla del polimero con la variante (PLA, PLA Matte, PETG HF, PETG-CF, ASA, TPU 95A).',\n    'colore: il nome del colore come è scritto sull\\'etichetta, nella lingua originale.',\n    'codice: il codice a 5 cifre del filamento Bambu Lab, se c\\'è.',\n    'peso: i grammi di filamento, solo il numero.',\n    'filo: il colore esadecimale del filo avvolto visto nella seconda foto, corretto per la luce.',\n    'leggibile: da 0 a 100, quanto l\\'etichetta è leggibile.'\n  ].join('\\n');\n  if (semplice) richiesta += '\\nRispondi solo con un oggetto JSON con queste chiavi.';\n  var parti = [{ text: richiesta }];\n  if (labelBase64) parti.push({ inline_data: { mime_type: 'image/jpeg', data: labelBase64 } });\n  parti.push({ inline_data: { mime_type: 'image/jpeg', data: imageBase64 } });\n  var gen = { maxOutputTokens: 8192, responseMimeType: 'application/json' };\n  if (!semplice) {\n    var campi = ['testo', 'marca', 'linea', 'materiale', 'colore', 'codice', 'peso', 'filo'];\n    var prop = { leggibile: { type: 'NUMBER' } };\n    for (var i = 0; i < campi.length; i++) prop[campi[i]] = { type: 'STRING' };\n    gen.responseSchema = { type: 'OBJECT', properties: prop, required: ['testo', 'marca', 'materiale', 'colore'] };\n    gen.thinkingConfig = { thinkingLevel: 'low' };\n  }\n  var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {\n    method: 'post',\n    contentType: 'application/json',\n    headers: { 'x-goog-api-key': apiKey },\n    payload: JSON.stringify({ contents: [{ parts: parti }], generationConfig: gen }),\n    muteHttpExceptions: true\n  });\n  var code = res.getResponseCode();\n  var corpo = res.getContentText() || '';\n  if (code < 200 || code >= 300) {\n    var msg = 'Errore Gemini HTTP ' + code;\n    try { msg = JSON.parse(corpo).error.message || msg; } catch (e1) {}\n    return { ok: false, httpStatus: code, error: msg };\n  }\n  var cand = (JSON.parse(corpo).candidates || [])[0] || {};\n  var pezzi = (cand.content && cand.content.parts) || [];\n  var testo = '';\n  for (var k = 0; k < pezzi.length; k++) if (pezzi[k] && pezzi[k].text && !pezzi[k].thought) testo += pezzi[k].text;\n  var a = testo.indexOf('{');\n  var b = testo.lastIndexOf('}');\n  if (a < 0 || b <= a) return { ok: false, httpStatus: 500, error: 'Risposta di Gemini vuota o tagliata.' };\n  try {\n    return { ok: true, result: JSON.parse(testo.slice(a, b + 1)), modelUsed: model };\n  } catch (e2) {\n    return { ok: false, httpStatus: 500, error: 'Risposta di Gemini non leggibile.' };\n  }\n}\n\nfunction cleanSeg(name, fallback) {\n  var c = String(name || '').replace(/[\\/\\\\:*?\"<>|]/g, '').replace(/\\s+/g, ' ').trim();\n  return c || (fallback || '');\n}\n\nfunction getOrCreateSubfolder(parentFolder, name, cache) {\n  var key = parentFolder.getId() + '::' + name;\n  if (cache && cache[key]) return cache[key];\n  var it = parentFolder.getFoldersByName(name);\n  var dir = it.hasNext() ? it.next() : parentFolder.createFolder(name);\n  if (cache) cache[key] = dir;\n  return dir;\n}\n\nfunction findSubfolder(parentFolder, name, cache) {\n  if (!parentFolder || !name) return null;\n  var key = parentFolder.getId() + '::' + name;\n  if (cache && cache.hasOwnProperty(key)) return cache[key];\n  var it = parentFolder.getFoldersByName(name);\n  var dir = it.hasNext() ? it.next() : null;\n  if (cache) cache[key] = dir;\n  return dir;\n}\n\nfunction resolveProjectFolder(root, brandFolder, modelFolder, projectFolder, legacySub, createIfMissing, cache, useLegacyRoot) {\n  var bClean = cleanSeg(brandFolder, 'Generale');\n  var mClean = cleanSeg(modelFolder, 'Universale');\n  var pClean = cleanSeg(projectFolder, '');\n\n  if (pClean) {\n    var baseParent = root;\n    if (!useLegacyRoot) {\n      baseParent = createIfMissing ? getOrCreateSubfolder(root, 'Progetti', cache) : findSubfolder(root, 'Progetti', cache);\n      if (!baseParent) return null;\n    }\n    var bDir = createIfMissing ? getOrCreateSubfolder(baseParent, bClean, cache) : findSubfolder(baseParent, bClean, cache);\n    if (!bDir) return null;\n    var mDir = createIfMissing ? getOrCreateSubfolder(bDir, mClean, cache) : findSubfolder(bDir, mClean, cache);\n    if (!mDir) return null;\n    return createIfMissing ? getOrCreateSubfolder(mDir, pClean, cache) : findSubfolder(mDir, pClean, cache);\n  }\n\n  var sName = cleanSeg(legacySub, 'File');\n  var parent = root;\n  var rawBrand = cleanSeg(brandFolder, '');\n  if (rawBrand) {\n    parent = createIfMissing ? getOrCreateSubfolder(root, rawBrand, cache) : findSubfolder(root, rawBrand, cache);\n    if (!parent) return null;\n  }\n  return createIfMissing ? getOrCreateSubfolder(parent, sName, cache) : findSubfolder(parent, sName, cache);\n}\n\nfunction findFileByName(folder, name) {\n  if (!folder || !name) return null;\n  var it = folder.getFilesByName(name);\n  return it.hasNext() ? it.next() : null;\n}\n\n// ---------- Archivio: quello che si elimina non va nel cestino (v11.0.0) ----------\n// Un progetto eliminato si sposta intero in \"Progetti eliminati\", con i suoi file e la scheda. Google non lo\n// cancella dopo 30 giorni come fa col cestino, e lo script non svuota mai quella cartella.\nvar ARCHIVIO_ = 'Progetti eliminati';\nvar FILE_TOLTI_ = 'File tolti dai progetti';\nvar COPIE_ = 'Copie di sicurezza';\nvar SCHEDA_ = 'scheda.json';\n\nfunction oraNome_() {\n  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH.mm');\n}\n\n// Un file sostituito o tolto da una scheda. Se quello nuovo e identico (stesso peso) il vecchio e un doppione.\nfunction mettiVia_(root, file, progetto, cache, pesoNuovo) {\n  try {\n    var rifatta = /_(vetrina|giro)\\.(webp|png)$/.test(file.getName()); // le immagini create dal 3D si rifanno quando serve\n    if (rifatta || (pesoNuovo !== undefined && file.getSize() === pesoNuovo)) { file.setTrashed(true); return true; }\n    var dir = getOrCreateSubfolder(getOrCreateSubfolder(getOrCreateSubfolder(root, ARCHIVIO_, cache), FILE_TOLTI_, cache), cleanSeg(progetto, 'Senza progetto'), cache);\n    file.moveTo(dir);\n    return true;\n  } catch (e) {\n    console.warn('File non spostato in archivio, resta dov\\'era: ' + e);\n    return false;\n  }\n}\n\n// Il catalogo si scrive solo con writeCatalog, che controlla ruoli ed eliminazioni. Da qui non si carica e non si toglie,\n// e nelle cartelle che gestisce lo script non si carica niente.\nvar CATALOGO_ = ['partvault_catalog.json', 'catalogo_partvault.csv'];\nfunction vietato_(item) {\n  if (CATALOGO_.indexOf(String((item && item.name) || '').trim().toLowerCase()) !== -1) return 'Il catalogo si aggiorna solo con la sincronizzazione.';\n  if (item && !cleanSeg(item.projectFolder, '')) {\n    var prima = cleanSeg(item.brandFolder, '') || cleanSeg(item.subfolder, 'File');\n    if (prima === ARCHIVIO_ || prima === RICHIESTE_) return 'In questa cartella scrive solo lo script.';\n  }\n  return '';\n}\n\nfunction dentroCartella_(file, nome) {\n  try {\n    var su = file.getParents();\n    for (var liv = 0; liv < 3 && su.hasNext(); liv++) {\n      var c = su.next();\n      if (c.getName() === nome) return true;\n      su = c.getParents();\n    }\n  } catch (e) {}\n  return false;\n}\n\nfunction archiviatiDiRecente_(chiavi) {\n  var props = PropertiesService.getScriptProperties();\n  var l = [];\n  try { l = JSON.parse(props.getProperty('PV_ARCHIVIATI') || '[]'); } catch (e) {}\n  if (chiavi) props.setProperty('PV_ARCHIVIATI', JSON.stringify(l.concat(chiavi).slice(-60)));\n  return l;\n}\n\nfunction leggiCatalogo_(root, cache) {\n  var dir = findSubfolder(root, 'Asset', cache);\n  var f = dir ? findFileByName(dir, 'partvault_catalog.json') : null;\n  try { return f ? JSON.parse(f.getBlob().getDataAsString('UTF-8') || 'null') : null; } catch (e) { return null; }\n}\n\n// \"Spostato\" lo dice l'app: qui si controlla sul catalogo, altrimenti basterebbe dirlo per far sparire dei file.\n// Quello che non torna si conta come un'eliminazione: per un Titolare vale il freno, un Collaboratore non puo.\nfunction controllaSpostati_(catalogo, spostati, ids, caller) {\n  var per = {};\n  ((catalogo && catalogo.parts) || []).forEach(function(p) { if (p && p.id) per[String(p.id)] = p; });\n  var cerca = function(id) { return per.hasOwnProperty(id) ? per[id] : null; };\n  var sua = function(cartella, id) { return cartella === id || cartella.indexOf(id + '_') === 0; };\n  var prese = {};\n  for (var da in spostati) {\n    var c = cleanSeg(spostati[da].projectFolder, '');\n    var p = cerca(da);\n    var a = p && p.deleted ? arrivo_(cerca, p) : null;\n    if (a && sua(c, cleanSeg(a.id, ''))) continue; // il catalogo su Drive lo sa gia\n    if (caller.ruolo !== TITOLARE_) return { ok: false, dopo: true, error: 'Il cambio di codice non è ancora nel catalogo: i file si spostano alla prossima sincronizzazione.' };\n    if (!p || p.deleted) continue;\n    var occupata = Object.keys(per).some(function(id) { return id !== da && !per[id].deleted && sua(c, cleanSeg(id, '')) && !sua(c, cleanSeg(da, '')); });\n    if (!c || prese[c] || occupata) delete spostati[da]; else prese[c] = true;\n  }\n  if (caller.ruolo !== TITOLARE_ && ids.some(function(x) { return !spostati[x]; })) return { ok: false, soloTitolare: true, error: 'Eliminare un progetto lo può fare solo un dispositivo Titolare.' };\n  return null;\n}\n\nfunction eliminaInArchivio_(root, rootId, req, caller, cache) {\n  var items = Array.isArray(req.files) ? req.files : [];\n  var ids = (Array.isArray(req.deletedPartIds) ? req.deletedPartIds : []).map(String);\n  var tieni = {};\n  (Array.isArray(req.tieni) ? req.tieni : []).forEach(function(x) { tieni[String(x)] = true; });\n  var spostati = {};\n  (Array.isArray(req.spostati) ? req.spostati : []).forEach(function(x) { if (x && x.da) spostati[String(x.da)] = x.a || {}; });\n  var catalogo = ids.length ? leggiCatalogo_(root, cache) : null;\n  var esito = controllaSpostati_(catalogo, spostati, ids, caller);\n  if (esito) return esito;\n  // Prima di spostare un solo file: se sono tanti ci vuole la conferma\n  var fermo = freno_(ids.filter(function(x) { return !spostati[x]; }).map(function(x) { return { id: x, name: ((req.schede || {})[x] || {}).name }; }), caller, req);\n  if (fermo) return fermo;\n  var insideCache = {};\n  var daSvuotare = [];\n  var contati = 0;\n  var raccolti = {}; // id del progetto -> file trovati fuori dalla sua cartella\n\n  // Il codice piu lungo che corrisponde, tra tutti quelli del catalogo: eliminando PAN-1 non si toccano\n  // i file di PAN-1_BIS\n  var daTogliere = {};\n  ids.forEach(function(x) { daTogliere[x] = true; });\n  var codici = ids.concat(((catalogo && catalogo.parts) || []).map(function(p) { return String((p && p.id) || ''); }).filter(Boolean));\n  var progettoDi = function(nome) {\n    if (!ids.length) return '';\n    var scelto = '';\n    for (var p = 0; p < codici.length; p++) {\n      if (codici[p].length > scelto.length && (nome === codici[p] || nome.indexOf(codici[p] + '_') === 0)) scelto = codici[p];\n    }\n    return daTogliere[scelto] ? scelto : '';\n  };\n  var togli = function(file, progetto) {\n    if (tieni[file.getId()] || file.isTrashed() || CATALOGO_.indexOf(file.getName()) !== -1) return;\n    var copia = dentroCartella_(file, COPIE_);\n    if (copia && caller.ruolo === COLLABORATORE_) return; // le copie di sicurezza le sfoltisce un Titolare\n    var genitori = file.getParents();\n    while (genitori.hasNext()) daSvuotare.push(genitori.next());\n    if (copia) { file.setTrashed(true); contati++; return; }\n    var pid = progettoDi(String(progetto || '')) || progettoDi(file.getName());\n    if (pid && spostati[pid] && caller.ruolo === TITOLARE_) { file.setTrashed(true); contati++; return; } // ricaricato nella cartella nuova\n    if (pid && spostati[pid]) { if (mettiVia_(root, file, progetto, cache)) contati++; return; }\n    if (pid) { (raccolti[pid] = raccolti[pid] || []).push(file); return; }\n    if (mettiVia_(root, file, progetto, cache)) contati++;\n  };\n\n  for (var i = 0; i < items.length; i++) {\n    var it = items[i];\n    var file = null;\n    if (it.fileId) {\n      try {\n        file = DriveApp.getFileById(it.fileId);\n        if (file.isTrashed() || !isFileInsideRoot_(file, rootId, insideCache)) file = null;\n      } catch (eId) { file = null; }\n    }\n    if (file) { togli(file, it.projectFolder); continue; }\n    if (!it.name) continue;\n    var dirs = [];\n    if (it.projectFolder) {\n      dirs.push(resolveProjectFolder(root, it.brandFolder || '', it.modelFolder || '', it.projectFolder, '', false, cache, false));\n      dirs.push(resolveProjectFolder(root, it.brandFolder || '', it.modelFolder || '', it.projectFolder, '', false, cache, true));\n    }\n    if (it.brandFolder) dirs.push(resolveProjectFolder(root, it.brandFolder, '', '', it.subfolder || 'File', false, cache, true));\n    dirs.push(findSubfolder(root, it.subfolder || 'File', cache));\n    for (var d = 0; d < dirs.length; d++) {\n      if (!dirs[d]) continue;\n      var fIt = dirs[d].getFilesByName(it.name);\n      while (fIt.hasNext()) {\n        var trovato = fIt.next();\n        // v9.3.2: mai per nome un file che appartiene a un altro elemento PartVault\n        var meta = it.itemId ? readFileMeta_(trovato) : null;\n        if (meta && meta.itemId && String(meta.itemId) !== String(it.itemId)) continue;\n        togli(trovato, it.projectFolder);\n      }\n    }\n  }\n\n  var archiviati = [];\n  if (ids.length) {\n    var cartelle = {};\n    var guardaFile = function(dir) {\n      if (!dir) return;\n      var l = dir.getFiles();\n      while (l.hasNext()) {\n        var f = l.next();\n        var nome = f.getName();\n        if (nome === 'partvault_catalog.json' || nome === 'catalogo_partvault.csv') continue;\n        if (progettoDi(nome)) togli(f, nome);\n      }\n    };\n    var FISSE = { Foto: 1, File: 1, Asset: 1, Progetti: 1 };\n    FISSE[ARCHIVIO_] = FISSE[COPIE_] = FISSE[RICHIESTE_] = 1;\n    var guardaMarche = function(contenitore) {\n      if (!contenitore) return;\n      var marche = contenitore.getFolders();\n      while (marche.hasNext()) {\n        var marca = marche.next();\n        if (FISSE[marca.getName()]) continue;\n        var secondo = marca.getFolders();\n        while (secondo.hasNext()) {\n          var mod = secondo.next();\n          if (mod.getName() === 'Foto' || mod.getName() === 'File' || mod.getName() === 'Asset') { guardaFile(mod); continue; }\n          var prog = mod.getFolders();\n          while (prog.hasNext()) {\n            var pf = prog.next();\n            var pid = progettoDi(pf.getName());\n            if (pid) (cartelle[pid] = cartelle[pid] || []).push({ dir: pf, marca: marca.getName(), modello: mod.getName(), su: mod });\n          }\n        }\n      }\n    };\n    ['Foto', 'File', 'Asset'].forEach(function(s) { guardaFile(findSubfolder(root, s, cache)); });\n    guardaMarche(findSubfolder(root, 'Progetti', cache));\n    guardaMarche(root);\n\n    var schede = req.schede && typeof req.schede === 'object' ? req.schede : null;\n    var gia = archiviatiDiRecente_();\n    var chiaviNuove = [];\n    ids.forEach(function(pid) {\n      var trovate = cartelle[pid] || [];\n      if (spostati[pid]) {\n        // Ha cambiato codice o posto: i file ancora in uso seguono il progetto, gli altri sono doppioni\n        trovate.forEach(function(c) {\n          var l = c.dir.getFiles();\n          var a = spostati[pid];\n          while (l.hasNext()) {\n            var f = l.next();\n            if (!tieni[f.getId()]) {\n              if (caller.ruolo === TITOLARE_) f.setTrashed(true); else if (!mettiVia_(root, f, c.dir.getName(), cache)) continue;\n              contati++;\n              continue;\n            }\n            if (a.projectFolder) f.moveTo(resolveProjectFolder(root, a.brandFolder, a.modelFolder, a.projectFolder, '', true, cache, false));\n          }\n          daSvuotare.push(c.dir, c.su);\n        });\n        return;\n      }\n      var scheda = schede && schede[pid];\n      if (!scheda) {\n        scheda = ((catalogo && catalogo.parts) || []).filter(function(p) { return p && String(p.id) === pid; })[0] || null;\n      }\n      var chiave = pid + '|' + String((scheda && scheda.updatedAt) || '');\n      if (!trovate.length && !raccolti[pid] && (!scheda || gia.indexOf(chiave) >= 0)) return;\n      var nomeCartella = trovate.length ? trovate[0].dir.getName() : cleanSeg(pid + '_' + ((scheda && scheda.name) || ''), pid);\n      var archivio = getOrCreateSubfolder(root, ARCHIVIO_, cache);\n      var dest;\n      if (trovate.length) {\n        dest = trovate[0].dir;\n        dest.moveTo(archivio);\n        dest.setName(nomeCartella + ' (' + oraNome_() + ')');\n        daSvuotare.push(trovate[0].su);\n        for (var t = 1; t < trovate.length; t++) {\n          var altri = trovate[t].dir.getFiles();\n          while (altri.hasNext()) altri.next().moveTo(dest);\n          daSvuotare.push(trovate[t].dir, trovate[t].su);\n        }\n      } else {\n        dest = archivio.createFolder(nomeCartella + ' (' + oraNome_() + ')');\n      }\n      (raccolti[pid] || []).forEach(function(f) { if (!dentroDi_(f, dest)) f.moveTo(dest); });\n      var quanti = 0;\n      var conta = dest.getFiles();\n      while (conta.hasNext()) { conta.next(); quanti++; }\n      var nota = {\n        pv: 1, id: pid, nome: String((scheda && scheda.name) || '').slice(0, 120), marca: String((scheda && scheda.brand) || (trovate[0] && trovate[0].marca) || '').slice(0, 80),\n        modello: String((scheda && scheda.model) || '').slice(0, 80), quando: new Date().toISOString(),\n        chi: String(req.operatore || '').slice(0, 60), dispositivo: caller.nome || (caller.master ? 'SECRET_KEY' : ''), file: quanti,\n        percorso: { marca: trovate[0] ? trovate[0].marca : '', modello: trovate[0] ? trovate[0].modello : '', cartella: nomeCartella }\n      };\n      if (scheda) dest.createFile(SCHEDA_, JSON.stringify(scheda, null, 1), MimeType.PLAIN_TEXT);\n      dest.setDescription(JSON.stringify(nota));\n      archiviati.push({ id: pid, archiveId: dest.getId() });\n      chiaviNuove.push(chiave);\n      contati += Math.max(1, quanti);\n    });\n    if (chiaviNuove.length) archiviatiDiRecente_(chiaviNuove);\n  }\n  for (var c = 0; c < daSvuotare.length; c++) trashFolderIfEmpty(daSvuotare[c], rootId);\n  return { ok: true, trashedCount: contati, archiviati: archiviati };\n}\n\nfunction dentroDi_(file, dir) {\n  var su = file.getParents();\n  while (su.hasNext()) if (su.next().getId() === dir.getId()) return true;\n  return false;\n}\n\nfunction elencoArchivio_(root, cache) {\n  var arch = findSubfolder(root, ARCHIVIO_, cache);\n  var out = [];\n  if (!arch) return out;\n  var it = arch.getFolders();\n  while (it.hasNext() && out.length < 1000) {\n    var d = it.next();\n    if (d.getName() === FILE_TOLTI_) continue;\n    var nota = null;\n    try { nota = JSON.parse(d.getDescription() || 'null'); } catch (e) {}\n    if (!nota || !nota.pv) nota = { id: '', nome: d.getName(), quando: d.getDateCreated().toISOString() };\n    out.push({ archiveId: d.getId(), id: nota.id, nome: nota.nome || d.getName(), marca: nota.marca || '', modello: nota.modello || '', quando: nota.quando, chi: nota.chi || nota.dispositivo || '', file: nota.file || 0, url: d.getUrl() });\n  }\n  return out.sort(function(a, b) { return a.quando < b.quando ? 1 : -1; });\n}\n\nfunction ripristina_(root, req, cache) {\n  var arch = findSubfolder(root, ARCHIVIO_, cache);\n  var dir = null;\n  var it = arch ? arch.getFolders() : null;\n  while (it && it.hasNext()) { var d = it.next(); if (d.getId() === String(req.archiveId || '')) { dir = d; break; } }\n  if (!dir || dir.getName() === FILE_TOLTI_) return { ok: false, error: 'Questo progetto non è più in \"' + ARCHIVIO_ + '\".' };\n  var f = findFileByName(dir, SCHEDA_);\n  var scheda = null;\n  try { scheda = f ? JSON.parse(f.getBlob().getDataAsString('UTF-8')) : null; } catch (e) {}\n  if (!scheda) return { ok: false, error: 'Manca il file scheda.json: i file del progetto sono comunque nella sua cartella su Drive.' };\n  if (req.soloLeggi) return { ok: true, scheda: scheda };\n  var marca = cleanSeg(req.brandFolder, 'Generale');\n  var modello = cleanSeg(req.modelFolder, 'Universale');\n  var nome = cleanSeg(req.projectFolder, String(scheda.id || 'Progetto'));\n  var su = getOrCreateSubfolder(getOrCreateSubfolder(getOrCreateSubfolder(root, 'Progetti', cache), marca, cache), modello, cache);\n  var esiste = findSubfolder(su, nome, {});\n  if (esiste) {\n    var l = dir.getFiles();\n    while (l.hasNext()) { var x = l.next(); if (x.getName() !== SCHEDA_) x.moveTo(esiste); else x.setTrashed(true); }\n    dir.setTrashed(true);\n  } else {\n    if (f) f.setTrashed(true);\n    dir.setDescription('');\n    dir.setName(nome);\n    dir.moveTo(su);\n  }\n  return { ok: true, scheda: scheda };\n}\n\n// ---------- Freno e ruoli sul catalogo ----------\nvar SOGLIA_ELIMINAZIONI_ = 5;\n\n// Un catalogo che cancella progetti: a un collaboratore si rimettono, a un titolare che ne toglie molti in\n// una volta si chiede conferma con la password. Vale anche per le app non aggiornate.\n// Dove e finita una scheda che ha cambiato codice, anche piu volte di fila. null = non e uno spostamento\nfunction arrivo_(cerca, scheda) {\n  for (var giri = 0; scheda && scheda.deleted && scheda.movedTo && giri < 20; giri++) scheda = cerca(String(scheda.movedTo));\n  return scheda && !scheda.deleted ? scheda : null;\n}\n\nfunction proteggiCatalogo_(file, nuovo, caller, req) {\n  var vecchio = null;\n  try { vecchio = JSON.parse(file.getBlob().getDataAsString('UTF-8') || 'null'); } catch (e) { return null; }\n  // Un'app piu vecchia non conosce le impostazioni nuove: quello che non manda resta com'era\n  if (vecchio && vecchio.studioSettings && nuovo.studioSettings) {\n    for (var k in vecchio.studioSettings) if (!(k in nuovo.studioSettings)) nuovo.studioSettings[k] = vecchio.studioSettings[k];\n  }\n  if (!vecchio || !Array.isArray(vecchio.parts)) return null;\n  if (!Array.isArray(nuovo.parts)) nuovo.parts = [];\n  var per = {};\n  nuovo.parts.forEach(function(p, i) { if (p && p.id) per[p.id] = i; });\n  var nuova = function(id) { return per.hasOwnProperty(id) ? nuovo.parts[per[id]] : null; };\n  var prese = {};\n  vecchio.parts.forEach(function(p) { if (p && p.id && !p.deleted) prese[p.id] = true; });\n  var via = vecchio.parts.filter(function(p) {\n    if (!p || !p.id || p.deleted) return false;\n    var n = nuova(p.id);\n    if (n && !n.deleted) return false;\n    // Ha solo cambiato codice? Vale verso una scheda nuova, e una scheda nuova ne sostituisce una sola\n    var a = n ? arrivo_(nuova, n) : null;\n    if (!a || prese[a.id]) return true;\n    prese[a.id] = true;\n    return false;\n  });\n  if (caller.ruolo === COLLABORATORE_) {\n    if (vecchio.studioSettings) nuovo.studioSettings = vecchio.studioSettings;\n    if (vecchio.studioBrand) nuovo.studioBrand = vecchio.studioBrand;\n    var rimessi = [];\n    via.forEach(function(p) {\n      var n = nuova(p.id);\n      var quando = Math.max(Date.now(), (n && Date.parse(n.updatedAt)) || 0) + 1000;\n      p.updatedAt = new Date(quando).toISOString();\n      if (n) nuovo.parts[per[p.id]] = p; else nuovo.parts.push(p);\n      rimessi.push(p.id);\n    });\n    return rimessi.length ? { rimessi: rimessi } : null;\n  }\n  return freno_(via, caller, req);\n}\n\n// null = si puo procedere\nfunction freno_(via, caller, req) {\n  if (via.length < SOGLIA_ELIMINAZIONI_) return null;\n  var pwd = getTeamPassword_();\n  var no = {\n    ok: false, tanteEliminazioni: via.length, serveKey: !!pwd && !caller.master,\n    nomi: via.slice(0, 8).map(function(p) { return p.id + (p.name ? ' ' + p.name : ''); }),\n    error: 'Questa sincronizzazione toglie ' + via.length + ' progetti in una volta. Aggiorna PartVault e conferma con la password.'\n  };\n  if (!req.confermaEliminazioni || via.length > Number(req.confermaEliminazioni)) return no;\n  if (!no.serveKey) return null;\n  var esito = checkTeamPassword_(req.authKey, caller.id);\n  if (esito.ok) return null;\n  no.wrongPassword = !!esito.wrongPassword;\n  no.locked = !!esito.locked;\n  no.error = esito.error;\n  return no;\n}\n\n// ---------- Vetrina: link personali e richieste dei clienti ----------\nvar RICHIESTE_ = 'Richieste clienti';\nvar LINK_PROP_ = 'PV_LINK_';\nvar ALFABETO_ = 'ACDEFHJKMNPRTVWXY3479';\n\nfunction siglaCaso_(n) {\n  var hex = randomHex_();\n  var out = '';\n  for (var i = 0; out.length < n; i += 2) {\n    var b = parseInt(hex.substr(i % 60, 2), 16);\n    if (b < 252) out += ALFABETO_.charAt(b % 21);\n    if (i % 60 === 58) hex = randomHex_();\n  }\n  return out;\n}\n\nfunction pulito_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/[\\x00-\\x08\\x0b-\\x1f]/g, ' ').trim().slice(0, max); }\n\nfunction richiesteAt_() {\n  try { return PropertiesService.getScriptProperties().getProperty('PV_RICHIESTE_AT') || ''; } catch (e) { return ''; }\n}\nfunction segnaRichieste_() { PropertiesService.getScriptProperties().setProperty('PV_RICHIESTE_AT', new Date().toISOString()); }\n\nfunction creaLink_(req) {\n  var props = PropertiesService.getScriptProperties();\n  var link = {\n    n: pulito_(req.nome, 80), b: pulito_(req.marca, 80), m: pulito_(req.modello, 80), t: pulito_(req.messaggio, 400),\n    p: (Array.isArray(req.pezzi) ? req.pezzi : []).slice(0, 60).map(function(x) { return pulito_(x, 12); }).filter(function(x) { return /^P-[0-9A-F]{8}$/.test(x); }),\n    at: new Date().toISOString()\n  };\n  var esistenti = elencoLink_();\n  for (var i = 299; i < esistenti.length; i++) props.deleteProperty(LINK_PROP_ + esistenti[i].codice);\n  var codice = siglaCaso_(8);\n  props.setProperty(LINK_PROP_ + codice, JSON.stringify(link));\n  return codice;\n}\nfunction leggiLink_(codice) {\n  if (!/^[A-Z0-9]{8}$/.test(String(codice || ''))) return null;\n  try {\n    var l = JSON.parse(PropertiesService.getScriptProperties().getProperty(LINK_PROP_ + codice) || 'null');\n    return l ? { codice: codice, nome: l.n || '', marca: l.b || '', modello: l.m || '', messaggio: l.t || '', pezzi: l.p || [], creato: l.at || '' } : null;\n  } catch (e) { return null; }\n}\nfunction elencoLink_() {\n  var all = PropertiesService.getScriptProperties().getProperties();\n  var out = [];\n  for (var k in all) if (k.indexOf(LINK_PROP_) === 0) { var l = leggiLink_(k.slice(LINK_PROP_.length)); if (l) out.push(l); }\n  return out.sort(function(a, b) { return a.creato < b.creato ? 1 : -1; });\n}\n\n// Chi scrive da fuori ha un limite: 30 richieste all'ora e 150 al giorno in tutto.\nfunction troppeRichieste_() {\n  var props = PropertiesService.getScriptProperties();\n  var ora = Date.now();\n  var l = [];\n  try { l = JSON.parse(props.getProperty('PV_RICHIESTE_RITMO') || '[]'); } catch (e) {}\n  l = l.filter(function(t) { return ora - t < 86400000; });\n  if (l.length >= 150 || l.filter(function(t) { return ora - t < 3600000; }).length >= 30) return true;\n  l.push(ora);\n  props.setProperty('PV_RICHIESTE_RITMO', JSON.stringify(l));\n  return false;\n}\n\nfunction salvaRichiesta_(root, r, origine, cache) {\n  var pezzi = (Array.isArray(r.pezzi) ? r.pezzi : []).slice(0, 60).map(function(x) {\n    return { pubId: pulito_(x && x.pubId, 12), nome: pulito_(x && x.nome, 120), qta: Math.max(1, Math.min(999, Math.round(Number(x && x.qta) || 1))) };\n  }).filter(function(x) { return x.pubId || x.nome; });\n  // Una richiesta presa in negozio ha gia il suo codice, detto al cliente: se arriva due volte resta una sola\n  var gia = origine === 'negozio' && /^RIC-[A-Z0-9]{4}$/.test(String(r.codice || '')) ? String(r.codice) : '';\n  if (gia) {\n    var qui = findSubfolder(root, RICHIESTE_, cache);\n    if (qui && qui.getFilesByName(gia + '.json').hasNext()) return { ok: true, codice: gia, giaArrivata: true };\n  }\n  var out = {\n    codice: gia || 'RIC-' + siglaCaso_(4), quando: new Date().toISOString(), origine: origine,\n    nome: pulito_(r.nome, 80), contatto: pulito_(r.contatto, 120), nota: pulito_(r.nota, 1500), macchina: pulito_(r.macchina, 160),\n    misure: pulito_(r.misure, 300), link: pulito_(r.link, 8), pezzi: pezzi, foto: []\n  };\n  if (!out.nome || !out.contatto) return { ok: false, error: 'Servono il nome e un contatto per risponderti.' };\n  if (!pezzi.length && !out.nota) return { ok: false, error: 'La richiesta è vuota.' };\n  var dir = getOrCreateSubfolder(root, RICHIESTE_, cache);\n  var foto = (Array.isArray(r.foto) ? r.foto : []).slice(0, 3);\n  for (var i = 0; i < foto.length; i++) {\n    var b64 = String(foto[i] || '');\n    if (!/^\\/9j\\//.test(b64) || b64.length > 1400000) continue; // solo JPEG, circa 1 MB\n    var f = dir.createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', out.codice + '_' + (i + 1) + '.jpg'));\n    out.foto.push({ fileId: f.getId(), nome: f.getName() });\n  }\n  dir.createFile(out.codice + '.json', JSON.stringify(out), MimeType.PLAIN_TEXT);\n  segnaRichieste_();\n  return { ok: true, codice: out.codice, richiesta: out };\n}\n\n// ---------- Avvisi per email e durata delle richieste (v11.2.0) ----------\n// Quello che serve sta anche nelle Proprieta script, cosi per avvisare non si rilegge tutto il catalogo.\nfunction mesiRichieste_(v) { var n = Number(v); return n === 6 || n === 12 || n === 24 ? n : 0; }\nfunction ricordaAvvisi_(cat) {\n  var ss = (cat && cat.studioSettings) || {};\n  var a = { e: pulito_(ss.avvisiEmail, 200), n: pulito_(ss.companyName, 80), m: mesiRichieste_(ss.richiesteMesi) };\n  try { PropertiesService.getScriptProperties().setProperty('PV_AVVISI', JSON.stringify(a)); } catch (e) {}\n  return a;\n}\nfunction avvisi_(root) {\n  try { var a = JSON.parse(PropertiesService.getScriptProperties().getProperty('PV_AVVISI') || 'null'); if (a) return a; } catch (e) {}\n  return ricordaAvvisi_(leggiCatalogo_(root, {}));\n}\n// Tutte le email passano da qui. L'ultima non partita resta segnata, cosi l'app lo dice nelle Impostazioni.\nvar POSTA_KO_ = 'PV_POSTA_KO';\nfunction manda_(m) {\n  try { MailApp.sendEmail(m); } catch (e) {\n    try { setPropJson_(POSTA_KO_, { at: new Date().toISOString(), cosa: String(m.subject || '').slice(0, 80), error: erroreEmail_(e).error.slice(0, 300) }); } catch (e2) {}\n    throw e;\n  }\n  if (propJson_(POSTA_KO_)) setPropJson_(POSTA_KO_, null);\n}\nfunction indirizziEmail_(v) {\n  return String(v || '').split(/[\\s,;]+/).filter(function(x) { return /^[^\\s@<>\"']+@[^\\s@<>\"']+\\.[^\\s@<>\"']+$/.test(x); }).slice(0, 5);\n}\nfunction unaRiga_(v) { return String(v || '').replace(/\\s+/g, ' ').trim(); }\n\n// Da eseguire a mano una volta dall'editor: Google chiede il permesso di mandare email. Non manda niente.\nfunction autorizzaEmail() {\n  var restano = MailApp.getRemainingDailyQuota();\n  setPropJson_(POSTA_KO_, null);\n  console.log('Permesso dato. Oggi si possono ancora mandare ' + restano + ' email. Ora pubblica la nuova versione dello script.');\n}\n\n// Una richiesta non si perde mai per colpa dell'email: se non parte, resta comunque in PartVault.\nfunction avvisaRichiesta_(root, r) {\n  try {\n    var a = avvisi_(root);\n    var a_chi = indirizziEmail_(a.e);\n    if (!a_chi.length) return false;\n    // Al massimo 40 al giorno: chi si divertisse a mandare richieste finte non riempie la posta\n    var props = PropertiesService.getScriptProperties();\n    var oggi = new Date().toISOString().slice(0, 10);\n    var c = String(props.getProperty('PV_EMAIL_OGGI') || '').split('|');\n    var n = c[0] === oggi ? Number(c[1]) || 0 : 0;\n    if (n >= 40 || !restaPosto_(a_chi.length)) return false;\n    var righe = ['Nome: ' + unaRiga_(r.nome), 'Contatto: ' + unaRiga_(r.contatto)];\n    if (r.pezzi.length) righe.push('', 'Pezzi:', r.pezzi.map(function(x) { return '- ' + x.qta + ' x ' + unaRiga_(x.nome || x.pubId); }).join('\\n'));\n    if (r.macchina) righe.push('', 'Macchina: ' + unaRiga_(r.macchina));\n    if (r.misure) righe.push('', 'Misure: ' + unaRiga_(r.misure));\n    if (r.nota) righe.push('', (r.pezzi.length ? 'Messaggio:' : 'Che pezzo gli serve:'), r.nota);\n    if (r.foto.length) righe.push('', r.foto.length === 1 ? 'Ha mandato una foto.' : 'Ha mandato ' + r.foto.length + ' foto.');\n    righe.push('', 'La trovi in PartVault, in cima agli Ordini, con il codice ' + r.codice + '.');\n    if (n === 39 || !restaPosto_(a_chi.length * 2)) righe.push('', 'Per oggi gli avvisi finiscono qui: le altre richieste le vedi in PartVault.');\n    var posta = { to: a_chi.join(','), subject: 'Nuova richiesta da ' + unaRiga_(r.nome) + ' (' + r.codice + ')', body: righe.join('\\n'), name: a.n || 'PartVault Studio' };\n    var suo = indirizziEmail_(r.contatto);\n    if (suo.length) posta.replyTo = suo[0];\n    manda_(posta);\n    props.setProperty('PV_EMAIL_OGGI', oggi + '|' + (n + 1));\n    return true;\n  } catch (e) {\n    console.warn('Avviso email non partito: ' + e);\n    return false;\n  }\n}\n\nfunction erroreEmail_(e) {\n  var t = String(e);\n  return /permission|authoriz|autorizz|permess/i.test(t)\n    ? { ok: false, senzaPermesso: true, error: 'Lo script non ha il permesso di mandare email. Nell\\'editor di Google scegli \"autorizzaEmail\", premi Esegui e accetta.' }\n    : { ok: false, error: 'Google non ha mandato l\\'email: ' + t };\n}\n\nfunction provaAvviso_(root, email) {\n  var a = avvisi_(root);\n  var a_chi = indirizziEmail_(email);\n  if (!a_chi.length) return { ok: false, error: 'Scrivi un indirizzo email valido.' };\n  try {\n    manda_({ to: a_chi.join(','), subject: 'Prova degli avvisi di PartVault', body: 'Se leggi questa email, gli avvisi funzionano: ne arriva una per ogni richiesta dalla vetrina online.', name: a.n || 'PartVault Studio' });\n    return { ok: true, a: a_chi };\n  } catch (e) {\n    return erroreEmail_(e);\n  }\n}\n\n// Le richieste chiuse contengono nome e contatto di un cliente: dopo i mesi scelti vanno nel cestino di Drive\n// (che le cancella dopo 30 giorni). Se non e stato scelto niente, restano. Al massimo una volta al giorno.\nfunction pulisciRichieste_(root, cache) {\n  try {\n    var props = PropertiesService.getScriptProperties();\n    var oggi = new Date().toISOString().slice(0, 10);\n    if (props.getProperty('PV_RICHIESTE_PULITE') === oggi) return 0;\n    var mesi = mesiRichieste_(avvisi_(root).m);\n    props.setProperty('PV_RICHIESTE_PULITE', oggi);\n    if (!mesi) return 0;\n    var dir = findSubfolder(root, RICHIESTE_, cache);\n    var fatte = dir ? findSubfolder(dir, 'Gestite', cache) : null;\n    if (!fatte) return 0;\n    var limite = new Date();\n    limite.setMonth(limite.getMonth() - mesi);\n    var via = [];\n    var it = fatte.getFiles();\n    while (it.hasNext() && via.length < 200) {\n      var f = it.next();\n      if (/^RIC-[A-Z0-9]{4}[._]/.test(f.getName()) && f.getDateCreated().getTime() < limite.getTime()) via.push(f);\n    }\n    via.forEach(function(x) { x.setTrashed(true); });\n    return via.length;\n  } catch (e) { console.warn('Richieste vecchie non tolte: ' + e); return 0; }\n}\n\nfunction elencoRichieste_(root, cache) {\n  var dir = findSubfolder(root, RICHIESTE_, cache);\n  var out = [];\n  if (!dir) return out;\n  var it = dir.getFiles();\n  while (it.hasNext() && out.length < 200) {\n    var f = it.next();\n    if (!/^RIC-[A-Z0-9]{4}\\.json$/.test(f.getName())) continue;\n    try { out.push(JSON.parse(f.getBlob().getDataAsString('UTF-8'))); } catch (e) {}\n  }\n  return out.sort(function(a, b) { return a.quando < b.quando ? 1 : -1; });\n}\n\nfunction chiudiRichiesta_(root, codice, cache) {\n  var dir = findSubfolder(root, RICHIESTE_, cache);\n  if (!dir || !/^RIC-[A-Z0-9]{4}$/.test(codice)) return false;\n  var fatte = getOrCreateSubfolder(dir, 'Gestite', cache);\n  var mossi = 0;\n  var da = [];\n  var it = dir.getFiles();\n  while (it.hasNext()) { var f = it.next(); if (f.getName().indexOf(codice) === 0) da.push(f); }\n  da.forEach(function(x) { x.moveTo(fatte); mossi++; });\n  if (mossi) segnaRichieste_();\n  return mossi > 0;\n}\n\nfunction trashFolderIfEmpty(folder, rootId) {\n  if (!folder) return;\n  try {\n    if (folder.getId() === rootId || folder.isTrashed()) return;\n    var fName = folder.getName();\n    if (fName === 'Asset' || fName === 'Progetti') return;\n    if (!folder.getFiles().hasNext() && !folder.getFolders().hasNext()) {\n      folder.setTrashed(true);\n    }\n  } catch (err) {\n    // ignore permission/trash errors\n  }\n}\n\nvar BRIDGE_VERSION = '11.4.1';\n\n// v9.3.2: metadati PartVault salvati nella descrizione del file Drive\nfunction applyFileMeta_(file, meta) {\n  if (!file || !meta || typeof meta !== 'object') return;\n  try {\n    var clean = {\n      pv: 1,\n      partId: String(meta.partId || '').slice(0, 80),\n      itemId: String(meta.itemId || '').slice(0, 80),\n      kind: String(meta.kind || '').slice(0, 20),\n      revisionId: String(meta.revisionId || '').slice(0, 80),\n      revision: String(meta.revision || '').slice(0, 20),\n      createdAt: String(meta.createdAt || '').slice(0, 40)\n    };\n    file.setDescription(JSON.stringify(clean));\n  } catch (metaErr) {}\n}\n\nfunction readFileMeta_(file) {\n  try {\n    var d = String(file.getDescription() || '');\n    if (!d || d.charAt(0) !== '{') return null;\n    var o = JSON.parse(d);\n    return (o && o.pv) ? o : null;\n  } catch (e) {\n    return null;\n  }\n}\n\n// Sostituisce un file omonimo SOLO se e' lo stesso elemento PartVault (o un file legacy senza metadati)\nfunction isSameLogicalFile_(oldFile, meta) {\n  var oldMeta = readFileMeta_(oldFile);\n  if (!oldMeta || !oldMeta.itemId) return true;\n  if (!meta || !meta.itemId) return false;\n  return String(oldMeta.itemId) === String(meta.itemId);\n}\n\nfunction jsonOut(obj) {\n  return ContentService\n    .createTextOutput(JSON.stringify(obj))\n    .setMimeType(ContentService.MimeType.JSON);\n}\n\nfunction withScriptLock(fn) {\n  var lock = LockService.getScriptLock();\n  if (!lock.tryLock(15000)) {\n    return jsonOut({ ok: false, retryable: true, error: 'Un altro operatore sta salvando il catalogo su Drive. Riprova tra qualche secondo.' });\n  }\n  try {\n    return fn();\n  } finally {\n    try { lock.releaseLock(); } catch (lockErr) {}\n  }\n}\n\nfunction doPost(e) {\n  try {\n    if (!e || !e.postData || !e.postData.contents) {\n      return jsonOut({ ok: false, error: 'Payload richiesta mancante.' });\n    }\n    if (!getSecretKey_()) {\n      return jsonOut({ ok: false, error: 'Configura prima SECRET_KEY nello script Google Apps Script.' });\n    }\n    var req = JSON.parse(e.postData.contents);\n    var action = req.action;\n\n    // --- ACCESSO CON LA PASSWORD DEL TEAM (v9.8.0) ---\n    if (action === 'signIn') {\n      if (!ALLOW_PASSWORD_SIGNIN) {\n        return jsonOut({ ok: false, error: 'Accesso con password disattivato nello script: usa la SECRET_KEY.' });\n      }\n      var siFolder = cleanFolderId_(req.folderId);\n      var siPinned = getPinnedFolderId_();\n      if (!siPinned) {\n        return jsonOut({ ok: false, error: 'Bridge non ancora vincolato a una cartella Drive. Esegui prima un Sync dal dispositivo principale.' });\n      }\n      if (!siFolder || !constTimeEq_(siFolder, siPinned)) {\n        return jsonOut({ ok: false, error: 'Cartella Google Drive non autorizzata per questo Bridge.' });\n      }\n      return withScriptLock(function() {\n        var siCaller = authCaller_(req.secret);\n        var siRes = checkTeamPassword_(req.authKey, siCaller && siCaller.id);\n        if (!siRes.ok) return jsonOut(siRes);\n        if (siCaller && siCaller.id) cambiaDispositivo_(siCaller.id, function(d) { delete d.da; });\n        var siKey = (siCaller && siCaller.id) ? String(req.secret) : issueDevice_(req.deviceName, ruoliAttivi_() ? COLLABORATORE_ : TITOLARE_).secret;\n        return jsonOut({ ok: true, secret: siKey, passwordAt: siRes.at, ruolo: authCaller_(siKey).ruolo });\n      });\n    }\n\n    // --- PASSWORD DIMENTICATA (senza chiave, come l'accesso con password) ---\n    if (action === 'recoveryInfo' || action === 'recoverySend' || action === 'recoveryEnter') {\n      if (!ALLOW_PASSWORD_SIGNIN || !cartellaGiusta_(req)) return jsonOut({ ok: false, error: 'Cartella Google Drive non autorizzata per questo Bridge.' });\n      return withScriptLock(function() {\n        var rcCaller = authCaller_(req.secret);\n        if (rcCaller && !rcCaller.id) rcCaller = null; // la SECRET_KEY ha gia la sua strada\n        if (action === 'recoveryInfo') return jsonOut({ ok: true, version: BRIDGE_VERSION, password: !!getTeamPassword_(), recupero: statoRecupero_() });\n        return jsonOut(action === 'recoverySend' ? mandaCodice_(req, rcCaller) : entraConCodice_(req, rcCaller));\n      });\n    }\n\n    // --- VECCHIO SBLOCCO CON PIN: resta solo finche il team non ha una password ---\n    if (action === 'unlockWithPin') {\n      if (!ALLOW_PASSWORD_SIGNIN) {\n        return jsonOut({ ok: false, error: 'Sblocco rapido disabilitato nello script Bridge.' });\n      }\n      if (getTeamPassword_()) {\n        return jsonOut({ ok: false, error: 'Il team ora usa una password: aggiorna PartVault e inserisci quella.' });\n      }\n      var reqFolderClean = cleanFolderId_(req.folderId);\n      if (!reqFolderClean) {\n        return jsonOut({ ok: false, error: 'ID cartella Google Drive mancante o non valido.' });\n      }\n      // SICUREZZA v9.3.4: rifiuta qualsiasi cartella diversa da quella vincolata al Bridge\n      var pinnedFolderId = getPinnedFolderId_();\n      if (!pinnedFolderId) {\n        return jsonOut({\n          ok: false,\n          error: 'Bridge non ancora vincolato a una cartella Drive. Imposta ALLOWED_FOLDER_ID nello script oppure esegui prima un Sync dal dispositivo principale.'\n        });\n      }\n      if (!constTimeEq_(reqFolderClean, pinnedFolderId)) {\n        return jsonOut({ ok: false, error: 'Cartella Google Drive non autorizzata per questo Bridge.' });\n      }\n      var pinHashIn = String(req.pinHash || '').trim().toLowerCase();\n      if (!/^[a-f0-9]{64}$/.test(pinHashIn)) {\n        return jsonOut({ ok: false, error: 'Formato PIN non valido.' });\n      }\n      if (constTimeEq_(pinHashIn, DEFAULT_PIN_1234_HASH_)) {\n        return jsonOut({\n          ok: false,\n          error: 'Il PIN predefinito (1234) non è consentito per l\\'accesso remoto. Cambia prima il PIN in Impostazioni → Sicurezza sul dispositivo principale.'\n        });\n      }\n\n      return withScriptLock(function() {\n        var rlKey = 'pv_pin_fail_' + pinnedFolderId.slice(0, 64);\n        var failInfo = readPinFailState_(rlKey);\n        var nowMs = Date.now();\n        if (failInfo.until && nowMs < failInfo.until) {\n          var waitMin = Math.max(1, Math.ceil((failInfo.until - nowMs) / 60000));\n          return jsonOut({\n            ok: false,\n            locked: true,\n            error: 'Troppi tentativi PIN errati. Riprova tra ' + waitMin + (waitMin === 1 ? ' minuto.' : ' minuti.')\n          });\n        }\n        if (failInfo.until && nowMs >= failInfo.until) {\n          failInfo = { count: 0, until: 0 };\n        }\n\n        var uRoot = DriveApp.getFolderById(pinnedFolderId);\n        var uDirCache = {};\n        var uAssetDir = findSubfolder(uRoot, 'Asset', uDirCache);\n        if (!uAssetDir) {\n          return jsonOut({ ok: false, error: 'Archivio Drive non ancora inizializzato dal dispositivo principale.' });\n        }\n        var uCatFile = findFileByName(uAssetDir, 'partvault_catalog.json');\n        if (!uCatFile) {\n          return jsonOut({ ok: false, error: 'Catalogo Drive non trovato. Esegui prima un Sync dal dispositivo principale.' });\n        }\n        var uCat = JSON.parse(uCatFile.getBlob().getDataAsString('UTF-8') || '{}');\n        var secObj = (uCat && uCat.studioSecurity && typeof uCat.studioSecurity === 'object') ? uCat.studioSecurity : null;\n        var storedHash = secObj ? String(secObj.pinHash || '').trim().toLowerCase() : '';\n        if (!storedHash || constTimeEq_(storedHash, DEFAULT_PIN_1234_HASH_)) {\n          return jsonOut({\n            ok: false,\n            error: 'Nessun PIN team personalizzato salvato su Drive. Sul dispositivo principale imposta un PIN personale (diverso da 1234) e premi Salva Sicurezza.'\n          });\n        }\n\n        if (!constTimeEq_(pinHashIn, storedHash)) {\n          var nextCount = (Number(failInfo.count) || 0) + 1;\n          var nextObj = { count: nextCount, until: nextCount >= 5 ? (nowMs + 15 * 60 * 1000) : 0 };\n          writePinFailState_(rlKey, nextObj);\n          if (nextCount >= 5) {\n            return jsonOut({ ok: false, locked: true, error: 'Troppi tentativi errati (5/5). Accesso bloccato per 15 minuti.' });\n          }\n          return jsonOut({ ok: false, error: 'PIN errato. Tentativi rimasti: ' + (5 - nextCount) + '.' });\n        }\n\n        // PIN validato: azzera il contatore errori e consegna al dispositivo una chiave sua\n        clearPinFailState_(rlKey);\n        var ssObj = (uCat && uCat.studioSettings && typeof uCat.studioSettings === 'object') ? uCat.studioSettings : {};\n        return jsonOut({\n          ok: true,\n          secret: issueDevice_(req.deviceName).secret,\n          companyName: String(ssObj.companyName || '').trim(),\n          lockOnStartup: secObj.lockOnStartup !== false,\n          autoLockMinutes: Number(secObj.autoLockMinutes || 0),\n          pinUpdatedAt: String(secObj.updatedAt || '')\n        });\n      });\n    }\n\n    // --- ENDPOINT PUBBLICI SOLA LETTURA (Vetrina Clienti catalogo.html + Cache Veloce) ---\n    if (action === 'readPublicCatalog' || action === 'downloadPublicPhoto' || action === 'downloadPublicPhotosBatch' || action === 'sendPublicRequest') {\n      var pubToken = getPublicCatalogToken_();\n      if (!pubToken) {\n        return jsonOut({ ok: false, error: 'Vetrina pubblica non attivata (imposta PUBLIC_CATALOG_TOKEN nello script Bridge).' });\n      }\n      if (!req.publicToken || !constTimeEq_(String(req.publicToken).trim(), pubToken)) {\n        return jsonOut({ ok: false, error: 'Token vetrina non valido.' });\n      }\n      var pubAllowedId = getPinnedFolderId_();\n      var pubFolderClean = cleanFolderId_(req.folderId) || pubAllowedId; // i link corti non la contengono\n      if (!pubFolderClean) {\n        return jsonOut({ ok: false, error: 'ID cartella Google Drive mancante o non valido.' });\n      }\n      if (pubAllowedId && !constTimeEq_(pubFolderClean, pubAllowedId)) {\n        return jsonOut({ ok: false, error: 'Cartella vetrina non autorizzata per questo Bridge.' });\n      }\n\n      if (action === 'sendPublicRequest') {\n        if (!pubAllowedId) return jsonOut({ ok: false, error: 'Vetrina non ancora collegata a una cartella Drive.' });\n        if (req.sito) return jsonOut({ ok: true, codice: 'RIC-0000' }); // casella invisibile: la riempiono solo i programmi\n        return withScriptLock(function() {\n          if (troppeRichieste_()) return jsonOut({ ok: false, piena: true, error: 'Troppe richieste in questo momento. Riprova più tardi o scrivici su WhatsApp.' });\n          var pubCartella = DriveApp.getFolderById(pubAllowedId);\n          var esito = salvaRichiesta_(pubCartella, req.richiesta || {}, 'link', {});\n          if (esito.ok) avvisaRichiesta_(pubCartella, esito.richiesta);\n          return jsonOut(esito.ok ? { ok: true, codice: esito.codice } : esito);\n        });\n      }\n\n      var pubRes = loadPublicCatalogCached_(pubFolderClean);\n      if (!pubRes.ok) {\n        return jsonOut({ ok: false, error: pubRes.error || 'Catalogo non ancora pubblicato.' });\n      }\n\n      if (action === 'readPublicCatalog') {\n        var outPayload = pubRes.payload;\n        outPayload.fromCache = !!pubRes.cached;\n        if (req.link) outPayload.link = leggiLink_(req.link);\n        return jsonOut(outPayload);\n      }\n\n      if (action === 'downloadPublicPhotosBatch') {\n        var reqIds = Array.isArray(req.fileIds) ? req.fileIds.slice(0, 8) : [];\n        var photosMap = {};\n        var pubFolderInsideCache = {};\n        var totalRawBytes = 0;\n        var MAX_BATCH_RAW = 3600000; // ~3.6 MB raw (~4.8 MB base64) per batch HTTP\n        for (var pi = 0; pi < reqIds.length; pi++) {\n          var fid = String(reqIds[pi] || '').trim();\n          if (!fid || !pubRes.allowedPhotoIds[fid]) continue;\n          try {\n            var pFile = DriveApp.getFileById(fid);\n            if (!isFileInsideRoot_(pFile, pubFolderClean, pubFolderInsideCache)) continue;\n            var pBlob = pFile.getBlob();\n            var pBytes = pBlob.getBytes();\n            if (totalRawBytes > 0 && (totalRawBytes + pBytes.length) > MAX_BATCH_RAW) break;\n            totalRawBytes += pBytes.length;\n            photosMap[fid] = {\n              mime: pBlob.getContentType() || 'image/jpeg',\n              base64: Utilities.base64Encode(pBytes)\n            };\n          } catch (pErr) {}\n        }\n        return jsonOut({ ok: true, photos: photosMap });\n      }\n\n      // action === 'downloadPublicPhoto' (singola foto con whitelist server + confinamento cartella)\n      var reqFid = String(req.fileId || '').trim();\n      if (!reqFid || !pubRes.allowedPhotoIds[reqFid]) {\n        return jsonOut({ ok: false, error: 'Immagine non autorizzata nella vetrina pubblica.' });\n      }\n      var imgFile = DriveApp.getFileById(reqFid);\n      if (!isFileInsideRoot_(imgFile, pubFolderClean)) {\n        return jsonOut({ ok: false, error: 'Immagine fuori dalla cartella autorizzata.' });\n      }\n      var imgBlob = imgFile.getBlob();\n      return jsonOut({\n        ok: true,\n        mime: imgBlob.getContentType() || 'image/jpeg',\n        base64: Utilities.base64Encode(imgBlob.getBytes())\n      });\n    }\n\n    var conMaestra = String(req.secret || '').indexOf(DEVICE_KEY_PREFIX_) !== 0;\n    var chiaveFerma = conMaestra && req.secret ? fermo_(CHIAVE_FAIL_) : 0;\n    if (chiaveFerma) return jsonOut(troppi_(chiaveFerma));\n    var caller = authCaller_(req.secret);\n    if (!caller) {\n      if (String(req.secret || '').indexOf(DEVICE_KEY_PREFIX_) === 0) {\n        return jsonOut({ ok: false, revoked: true, cancella: deveCancellare_(req.secret), error: 'Questo dispositivo è stato scollegato dal team. Per rientrare serve la password.' });\n      }\n      if (req.secret) chiaveSbagliata_(String(req.secret));\n      return jsonOut({ ok: false, badSecret: true, error: 'Chiave segreta non valida.' });\n    }\n    var authFolderClean = cleanFolderId_(req.folderId);\n    if (!authFolderClean) {\n      return jsonOut({ ok: false, error: 'ID cartella Google Drive mancante o non valido.' });\n    }\n    // Una cartella sola: quella scritta in ALLOWED_FOLDER_ID oppure, se manca, la prima usata. Senza questo controllo\n    // un dispositivo collegato potrebbe leggere altre cartelle di questo Drive, conoscendone l'ID.\n    var cartellaMia = getPinnedFolderId_();\n    if (cartellaMia && !constTimeEq_(authFolderClean, cartellaMia)) {\n      return jsonOut({ ok: false, altraCartella: true, error: 'Questo script lavora solo con la sua cartella di Drive, e il link in PartVault è di un\\'altra. Se hai cambiato cartella, copia di nuovo lo script da Impostazioni -> Cloud Drive e pubblicalo.' });\n    }\n\n    // Domanda leggera, senza toccare Drive: la password e cambiata? che ruolo ho? Si fa ad ogni schermata di accesso.\n    if (action === 'deviceStatus') {\n      var dsPwd = getTeamPassword_();\n      var dsDopo = !!dsPwd && !!caller.id && !caller.da && String(req.pwdAt || '') !== dsPwd.at; // e rimasto alla password di prima\n      var dsApp = String(req.app || '').replace(/[^0-9.]/g, '').slice(0, 12);\n      var dsVia = String(req.via || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 8); // da quale indirizzo dello script arriva\n      if (caller.id && (dsDopo || dsApp !== caller.app || dsVia !== caller.via)) withScriptLock(function() {\n        cambiaDispositivo_(caller.id, function(d) { if (dsDopo) d.da = new Date().toISOString(); d.a = dsApp; d.u = dsVia; });\n      });\n      return jsonOut({ ok: true, version: BRIDGE_VERSION, passwordAt: dsPwd ? dsPwd.at : '', ruolo: caller.ruolo, ruoliAttivi: ruoliAttivi_(), recupero: statoRecupero_(), posta: propJson_(POSTA_KO_) });\n    }\n    if (caller.da && getTeamPassword_() && action !== 'registerDevice' && Date.now() - Date.parse(caller.da) > GIORNI_PER_ALLINEARSI_ * 24 * 3600 * 1000) {\n      return jsonOut({ ok: false, passwordCambiata: true, passwordAt: getTeamPassword_().at, error: 'La password del team è cambiata: scrivi quella nuova su questo dispositivo per tornare a sincronizzare.' });\n    }\n\n    var root = DriveApp.getFolderById(authFolderClean);\n    var rootId = root.getId();\n    ensureFolderPinnedOnAuth_(rootId);\n    var dirCache = {};\n    var folderInsideCache = {};\n\n    if (action === 'ping') {\n      return jsonOut({\n        ok: true,\n        folderName: root.getName(),\n        version: BRIDGE_VERSION,\n        capabilities: ['listProjectFiles', 'fileMeta', 'uploadFilesBatch', 'folderPinning', 'pathConfinement', 'geminiVisionV2', 'geminiVisionV3', 'geminiVisionHighRes', 'geminiLettura', 'deviceKeys', 'archivio', 'ruoli', 'freno', 'richieste', 'linkCliente', 'avvisi', 'recupero'],\n        folderPinned: !!getPinnedFolderId_(),\n        geminiEnabled: !!getGeminiApiKey_(),\n        publicCatalogEnabled: !!getPublicCatalogToken_(),\n        pinUnlockEnabled: !!ALLOW_PASSWORD_SIGNIN,\n        teamPasswordSet: !!getTeamPassword_(),\n        passwordAt: (getTeamPassword_() || {}).at || '',\n        deviceId: caller.id,\n        ruolo: caller.ruolo,\n        ruoliAttivi: ruoliAttivi_()\n      });\n    }\n\n    // Un dispositivo configurato con la SECRET_KEY riceve una chiave sua e smette di usarla\n    if (action === 'registerDevice') {\n      if (!caller.master) return jsonOut({ ok: true, secret: String(req.secret), deviceId: caller.id });\n      return withScriptLock(function() {\n        var reg = issueDevice_(req.deviceName);\n        // Aveva la SECRET_KEY, non la password: se il team ne ha una, la deve scrivere\n        if (getTeamPassword_()) cambiaDispositivo_(reg.id, function(d) { d.da = new Date().toISOString(); });\n        return jsonOut({ ok: true, secret: reg.secret, deviceId: reg.id });\n      });\n    }\n\n    if (action === 'listDevices') {\n      return jsonOut({ ok: true, devices: listDevices_(), currentId: caller.id, ruolo: caller.ruolo, ruoliAttivi: ruoliAttivi_(), recupero: true });\n    }\n\n    if (action === 'renameDevice') {\n      return withScriptLock(function() {\n        var rnProps = PropertiesService.getScriptProperties();\n        var rnRaw = caller.id ? rnProps.getProperty(DEVICE_PROP_ + caller.id) : '';\n        if (rnRaw) {\n          var rnDev = JSON.parse(rnRaw);\n          rnDev.n = cleanDeviceName_(req.deviceName);\n          rnProps.setProperty(DEVICE_PROP_ + caller.id, JSON.stringify(rnDev));\n        }\n        return jsonOut({ ok: true });\n      });\n    }\n\n    // Togliere un dispositivo o cambiare password chiede sempre la password attuale:\n    // un telefono lasciato sbloccato non basta per chiudere fuori gli altri.\n    if (action === 'setDeviceRole') {\n      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Assegnare i ruoli');\n      return withScriptLock(function() {\n        if (!caller.master) {\n          var srRes = checkTeamPassword_(req.authKey, caller.id);\n          if (!srRes.ok) return jsonOut(srRes);\n        }\n        var srProps = PropertiesService.getScriptProperties();\n        var srId = String(req.id || '');\n        var srRaw = srId ? srProps.getProperty(DEVICE_PROP_ + srId) : '';\n        if (!srRaw) return jsonOut({ ok: false, error: 'Dispositivo non trovato.' });\n        var srNuovo = req.ruolo === COLLABORATORE_ ? COLLABORATORE_ : TITOLARE_;\n        var srAltri = listDevices_().some(function(d) { return d.id !== srId && d.ruolo === TITOLARE_; });\n        if (srNuovo === COLLABORATORE_ && !srAltri) return jsonOut({ ok: false, error: 'Serve almeno un dispositivo Titolare.' });\n        var srDev = JSON.parse(srRaw);\n        srDev.r = srNuovo;\n        srProps.setProperty(DEVICE_PROP_ + srId, JSON.stringify(srDev));\n        srProps.setProperty(RUOLI_PROP_, '1');\n        return jsonOut({ ok: true, devices: listDevices_(), currentId: caller.id, ruoliAttivi: true });\n      });\n    }\n\n    if (action === 'revokeDevices') {\n      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Scollegare un dispositivo');\n      return withScriptLock(function() {\n        if (!caller.master) {\n          var rvRes = checkTeamPassword_(req.authKey, caller.id);\n          if (!rvRes.ok) return jsonOut(rvRes);\n        }\n        var rvIds = Array.isArray(req.ids) ? req.ids.map(String) : [];\n        var rvCount = 0;\n        listDevices_().forEach(function(d) {\n          if (d.id === caller.id) return;\n          if (!req.others && rvIds.indexOf(d.id) < 0) return;\n          scollega_(d.id, !!req.cancella);\n          rvCount++;\n        });\n        return jsonOut({ ok: true, revoked: rvCount });\n      });\n    }\n\n    if (action === 'setTeamPassword') {\n      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Cambiare la password del team');\n      return withScriptLock(function() {\n        if (!isAuthKey_(req.newAuthKey)) return jsonOut({ ok: false, error: 'Password nuova mancante.' });\n        var spPrima = getTeamPassword_();\n        var spGettone = gettoneValido_(req.reset); // arriva da \"Password dimenticata?\"\n        if (req.reset && !spGettone) return jsonOut({ ok: false, resetScaduto: true, error: 'Sono passati più di 20 minuti: ricomincia da \"Password dimenticata?\".' });\n        if (spPrima && !caller.master && !spGettone) {\n          var spRes = checkTeamPassword_(req.authKey, caller.id);\n          if (!spRes.ok) return jsonOut(spRes);\n        }\n        var spRec = saveTeamPassword_(String(req.newAuthKey));\n        updateCatalogSecurity_(root, dirCache, spRec);\n        setPropJson_(RESET_PROP_, null);\n        if (caller.id) cambiaDispositivo_(caller.id, function(d) { delete d.da; });\n        ['pv_pwd_fail_nuovi', 'pv_rec_fail_nuovi'].forEach(clearPinFailState_);\n        var spCount = 0;\n        if (req.revokeOthers) {\n          listDevices_().forEach(function(d) {\n            if (d.id === caller.id) return;\n            PropertiesService.getScriptProperties().deleteProperty(DEVICE_PROP_ + d.id);\n            spCount++;\n          });\n        }\n        tuttiDaAllineare_(caller.id);\n        if (spPrima) allarme_('Password cambiata', 'La password del team e cambiata, da \"' + (caller.nome || 'un dispositivo con la SECRET_KEY') + '\". Gli altri dispositivi la chiederanno da soli.\\n\\nSe non sei stato tu: apri PartVault, premi \"Password dimenticata?\", crea una password nuova e in Impostazioni -> Accesso scollega i dispositivi che non riconosci.', true);\n        return jsonOut({ ok: true, passwordAt: spRec.at, revoked: spCount, recupero: statoRecupero_() });\n      });\n    }\n\n    if (action === 'setRecovery') {\n      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Impostare il recupero della password');\n      return withScriptLock(function() {\n        if (!caller.master) {\n          var srcRes = checkTeamPassword_(req.authKey, caller.id);\n          if (!srcRes.ok) return jsonOut(srcRes);\n        }\n        return jsonOut(impostaRecupero_(req));\n      });\n    }\n\n    if (action === 'geminiVision') {\n      var gKey = getGeminiApiKey_();\n      if (!gKey) {\n        return jsonOut({\n          ok: false,\n          needsKey: true,\n          error: 'GEMINI_API_KEY non configurata nello script Apps Script del Team.'\n        });\n      }\n      var imgB64 = String(req.imageBase64 || '').trim();\n      if (!imgB64 || imgB64.length < 100) {\n        return jsonOut({ ok: false, error: 'Immagine bobina mancante o non valida.' });\n      }\n      if (req.lettura) {\n        var cropL = String(req.labelCropBase64 || '').trim();\n        var let1 = leggiEtichettaGemini_(gKey, 'gemini-3.8-flash', cropL, imgB64, false);\n        if (!let1.ok && let1.httpStatus === 400) let1 = leggiEtichettaGemini_(gKey, 'gemini-3.8-flash', cropL, imgB64, true);\n        if (!let1.ok) {\n          var let2 = leggiEtichettaGemini_(gKey, 'gemini-3.5-flash-lite', cropL, imgB64, true);\n          if (let2.ok) let1 = let2;\n        }\n        if (!let1.ok) return jsonOut({ ok: false, httpStatus: let1.httpStatus || 500, error: let1.error });\n        return jsonOut({ ok: true, lettura: true, result: let1.result, modelUsed: let1.modelUsed });\n      }\n      var rawReqModel = String(req.model || 'gemini-3.8-flash').trim();\n      // v9.3.13: migra modelli dismessi e usa gemini-3.8-flash di default per massima precisione visiva\n      if (rawReqModel === 'gemini-2.5-flash-lite' || rawReqModel === 'gemini-2.5-flash' || rawReqModel === 'gemini-2.0-flash') {\n        rawReqModel = 'gemini-3.8-flash';\n      }\n      var cropB64 = String(req.labelCropBase64 || '').trim();\n      var extraB64 = String(req.extraImageBase64 || '').trim();\n      var invCatalog = String(req.inventoryCatalog || '').trim();\n      var colHint = String(req.colorHint || '').trim();\n      var refPhotos = Array.isArray(req.refPhotos) ? req.refPhotos : [];\n      var allowEsc = req.allowEscalate !== false;\n      var reqModel = /^[a-zA-Z0-9._-]{3,64}$/.test(rawReqModel) ? rawReqModel : 'gemini-3.8-flash';\n      var out = invokeGeminiVisionOnce_(gKey, reqModel, imgB64, cropB64, invCatalog, extraB64, colHint, refPhotos);\n      if (!out.ok && (out.httpStatus === 404 || out.httpStatus === 429)) {\n        var fbModel = reqModel === 'gemini-3.8-flash' ? 'gemini-3.5-flash-lite' : 'gemini-3.8-flash';\n        out = invokeGeminiVisionOnce_(gKey, fbModel, imgB64, cropB64, invCatalog, extraB64, colHint, refPhotos);\n      } else if (out.ok && allowEsc && reqModel === 'gemini-3.5-flash-lite' && out.result) {\n        var r1 = out.result;\n        var c1 = Number(r1.confidence || 0);\n        var weakRead = (c1 > 0 && c1 < 78) || (!r1.brand && !r1.material) || (invCatalog && !r1.matchedSpoolCode && c1 < 85);\n        if (weakRead) {\n          var escOut = invokeGeminiVisionOnce_(gKey, 'gemini-3.8-flash', imgB64, cropB64, invCatalog, extraB64, colHint, refPhotos);\n          if (escOut.ok && escOut.result) {\n            var r2 = escOut.result;\n            var score1 = c1 + (r1.brand ? 15 : 0) + (r1.material ? 15 : 0) + (r1.matchedSpoolCode ? 25 : 0);\n            var score2 = Number(r2.confidence || 0) + (r2.brand ? 15 : 0) + (r2.material ? 15 : 0) + (r2.matchedSpoolCode ? 25 : 0);\n            if (score2 >= score1) {\n              out = escOut;\n              out.escalated = true;\n            }\n          }\n        }\n      }\n      if (!out.ok) {\n        return jsonOut({ ok: false, httpStatus: out.httpStatus || 500, error: out.error || 'Errore Gemini Vision.' });\n      }\n      return jsonOut({ ok: true, result: out.result, modelUsed: out.modelUsed, escalated: !!out.escalated });\n    }\n\n    if (action === 'lookupBarcode') {\n      var rawCode = String(req.code || '').replace(/[^0-9A-Za-z-]/g, '').trim();\n      if (!rawCode || rawCode.length < 6) {\n        return jsonOut({ ok: false, error: 'Codice a barre non valido.' });\n      }\n      // 1) Try Open Products Facts (free, open, no API key)\n      try {\n        var opfUrl = 'https://world.openproductsfacts.org/api/v2/product/' + encodeURIComponent(rawCode) + '.json';\n        var opfRes = UrlFetchApp.fetch(opfUrl, { muteHttpExceptions: true, followRedirects: true });\n        if (opfRes.getResponseCode() === 200) {\n          var opfData = JSON.parse(opfRes.getContentText());\n          if (opfData && opfData.status === 1 && opfData.product) {\n            var p = opfData.product;\n            var pTitle = String(p.product_name || p.product_name_it || p.product_name_en || p.generic_name || '').trim();\n            var pBrand = String(p.brands || '').split(',')[0].trim();\n            if (pTitle || pBrand) {\n              return jsonOut({\n                ok: true,\n                found: true,\n                source: 'OpenProductsFacts',\n                code: rawCode,\n                title: pTitle,\n                brand: pBrand,\n                category: String(p.categories || '').slice(0, 120)\n              });\n            }\n          }\n        }\n      } catch (opfErr) {}\n\n      // 2) Try UPCitemdb trial endpoint (free public lookup)\n      try {\n        var upcUrl = 'https://api.upcitemdb.com/prod/trial/lookup?upc=' + encodeURIComponent(rawCode);\n        var upcRes = UrlFetchApp.fetch(upcUrl, { muteHttpExceptions: true, followRedirects: true });\n        if (upcRes.getResponseCode() === 200) {\n          var upcData = JSON.parse(upcRes.getContentText());\n          if (upcData && Array.isArray(upcData.items) && upcData.items.length > 0) {\n            var it0 = upcData.items[0];\n            return jsonOut({\n              ok: true,\n              found: true,\n              source: 'UPCitemdb',\n              code: rawCode,\n              title: String(it0.title || '').trim(),\n              brand: String(it0.brand || '').trim(),\n              color: String(it0.color || '').trim(),\n              weight: String(it0.weight || '').trim(),\n              category: String(it0.category || '').slice(0, 120)\n            });\n          }\n        }\n      } catch (upcErr) {}\n\n      return jsonOut({ ok: true, found: false, code: rawCode });\n    }\n\n    if (action === 'checkMeta') {\n      var assetDir0 = getOrCreateSubfolder(root, 'Asset', dirCache);\n      var f0 = findFileByName(assetDir0, 'partvault_catalog.json');\n      if (!f0) return jsonOut({ ok: true, exists: false, modifiedTime: '', richiesteAt: richiesteAt_(), ruolo: caller.ruolo });\n      return jsonOut({\n        ok: true,\n        exists: true,\n        modifiedTime: f0.getLastUpdated().toISOString(),\n        richiesteAt: richiesteAt_(),\n        ruolo: caller.ruolo\n      });\n    }\n\n    if (action === 'readCatalog') {\n      var assetDir = getOrCreateSubfolder(root, 'Asset', dirCache);\n      var f = findFileByName(assetDir, 'partvault_catalog.json');\n      if (!f) return jsonOut({ ok: true, found: false, catalog: null, modifiedTime: '' });\n      var rawCat = f.getBlob().getDataAsString('UTF-8');\n      if (!rawCat || !rawCat.trim()) {\n        return jsonOut({ ok: true, found: false, catalog: null, modifiedTime: '' });\n      }\n      var parsedCat;\n      try {\n        parsedCat = JSON.parse(rawCat);\n      } catch (parseErr) {\n        return jsonOut({ ok: false, error: 'Catalogo remoto JSON corrotto: ' + String(parseErr) });\n      }\n      var rcPwd = getTeamPassword_();\n      if (rcPwd && parsedCat) parsedCat.studioSecurity = teamSecurityForCatalog_(rcPwd);\n      return jsonOut({\n        ok: true,\n        found: true,\n        modifiedTime: f.getLastUpdated().toISOString(),\n        catalog: parsedCat,\n        richiesteAt: richiesteAt_(),\n        ruolo: caller.ruolo\n      });\n    }\n\n    if (action === 'writeCatalog') {\n      return withScriptLock(function() {\n        var assetDir2 = getOrCreateSubfolder(root, 'Asset', dirCache);\n        var existing = findFileByName(assetDir2, 'partvault_catalog.json');\n        if (existing && req.expectedModifiedTime) {\n          var currentMod = existing.getLastUpdated().toISOString();\n          if (currentMod !== String(req.expectedModifiedTime)) {\n            return jsonOut({\n              ok: false,\n              conflict: true,\n              modifiedTime: currentMod,\n              error: 'Conflitto di versione: il catalogo su Drive è stato aggiornato da un altro operatore.'\n            });\n          }\n        }\n        // Con la password del team il vecchio PIN sparisce dal file, anche se lo manda un'app non aggiornata\n        var wcPwd = getTeamPassword_();\n        if (wcPwd && req.catalog) req.catalog.studioSecurity = teamSecurityForCatalog_(wcPwd);\n        var wcEsito = existing && req.catalog ? proteggiCatalogo_(existing, req.catalog, caller, req) : null;\n        if (wcEsito && wcEsito.ok === false) return jsonOut(wcEsito);\n        var jsonStr = JSON.stringify(req.catalog);\n        var targetFile;\n        if (existing) {\n          existing.setContent(jsonStr);\n          targetFile = existing;\n        } else {\n          targetFile = assetDir2.createFile('partvault_catalog.json', jsonStr, MimeType.PLAIN_TEXT);\n        }\n\n        if (req.csvText) {\n          var csvExisting = findFileByName(assetDir2, 'catalogo_partvault.csv');\n          if (csvExisting) csvExisting.setContent(req.csvText);\n          else assetDir2.createFile('catalogo_partvault.csv', req.csvText, MimeType.CSV);\n        }\n        invalidatePublicCatalogCache_(req.folderId);\n        ricordaAvvisi_(req.catalog);\n        return jsonOut({\n          ok: true,\n          modifiedTime: targetFile.getLastUpdated().toISOString(),\n          rimessi: (wcEsito && wcEsito.rimessi) || []\n        });\n      });\n    }\n\n    // v9.3.2: elenco dei file presenti nella cartella del progetto (per \"Ricostruisci revisioni da Drive\")\n    if (action === 'listProjectFiles') {\n      var lDir = resolveProjectFolder(root, req.brandFolder || '', req.modelFolder || '', req.projectFolder || '', '', false, dirCache, false);\n      if (!lDir && req.projectFolder) {\n        lDir = resolveProjectFolder(root, req.brandFolder || '', req.modelFolder || '', req.projectFolder, '', false, dirCache, true);\n      }\n      if (!lDir) return jsonOut({ ok: true, found: false, files: [] });\n      var lIt = lDir.getFiles();\n      var lFiles = [];\n      while (lIt.hasNext() && lFiles.length < 500) {\n        var lf = lIt.next();\n        if (lf.isTrashed()) continue;\n        lFiles.push({\n          fileId: lf.getId(),\n          name: lf.getName(),\n          mime: lf.getMimeType(),\n          size: lf.getSize(),\n          modifiedTime: lf.getLastUpdated().toISOString(),\n          createdTime: lf.getDateCreated().toISOString(),\n          meta: readFileMeta_(lf)\n        });\n      }\n      return jsonOut({ ok: true, found: true, folderId: lDir.getId(), files: lFiles });\n    }\n\n    if (action === 'uploadFile') {\n      var ufNo = vietato_(req);\n      if (ufNo) return jsonOut({ ok: false, error: ufNo });\n      var targetDir = resolveProjectFolder(\n        root,\n        req.brandFolder || '',\n        req.modelFolder || '',\n        req.projectFolder || '',\n        req.subfolder || 'File',\n        true,\n        dirCache,\n        false\n      );\n      var bytes = Utilities.base64Decode(req.base64);\n      var blob = Utilities.newBlob(bytes, req.mime || 'application/octet-stream', req.name);\n      var old = findFileByName(targetDir, req.name);\n      var created = targetDir.createFile(blob);\n      applyFileMeta_(created, req.meta);\n      if (old && old.getId() !== created.getId() && isSameLogicalFile_(old, req.meta)) {\n        mettiVia_(root, old, req.projectFolder, dirCache, bytes.length);\n      }\n      return jsonOut({ ok: true, fileId: created.getId(), url: created.getUrl() });\n    }\n\n    if (action === 'uploadFilesBatch') {\n      var batch = Array.isArray(req.files) ? req.files : [];\n      var results = [];\n      for (var bi = 0; bi < batch.length; bi++) {\n        var item = batch[bi];\n        try {\n          var bNo = vietato_(item);\n          if (bNo) { results.push({ id: (item && item.id) || '', ok: false, error: bNo }); continue; }\n          var bTargetDir = resolveProjectFolder(\n            root,\n            item.brandFolder || '',\n            item.modelFolder || '',\n            item.projectFolder || '',\n            item.subfolder || 'File',\n            true,\n            dirCache,\n            false\n          );\n          var bBytes = Utilities.base64Decode(item.base64);\n          var bBlob = Utilities.newBlob(bBytes, item.mime || 'application/octet-stream', item.name);\n          var bOld = findFileByName(bTargetDir, item.name);\n          var bCreated = bTargetDir.createFile(bBlob);\n          applyFileMeta_(bCreated, item.meta);\n          if (bOld && bOld.getId() !== bCreated.getId() && isSameLogicalFile_(bOld, item.meta)) {\n            mettiVia_(root, bOld, item.projectFolder, dirCache, bBytes.length);\n          }\n          results.push({ id: item.id || '', ok: true, fileId: bCreated.getId(), url: bCreated.getUrl() });\n        } catch (bErr) {\n          results.push({ id: item.id || '', ok: false, error: String(bErr) });\n        }\n      }\n      return jsonOut({ ok: true, results: results });\n    }\n\n    if (action === 'downloadFile') {\n      var file = null;\n      if (req.fileId) {\n        try {\n          var candDl = DriveApp.getFileById(req.fileId);\n          if (candDl && isFileInsideRoot_(candDl, rootId, folderInsideCache)) file = candDl;\n        } catch (err) { file = null; }\n      }\n      if (!file && req.name) {\n        if (req.projectFolder) {\n          var pDir = resolveProjectFolder(root, req.brandFolder || '', req.modelFolder || '', req.projectFolder, '', false, dirCache, false);\n          file = findFileByName(pDir, req.name);\n          if (!file) {\n            var legPDir = resolveProjectFolder(root, req.brandFolder || '', req.modelFolder || '', req.projectFolder, '', false, dirCache, true);\n            file = findFileByName(legPDir, req.name);\n          }\n        }\n        if (!file && req.brandFolder) {\n          var legBrandSub = resolveProjectFolder(root, req.brandFolder, '', '', req.subfolder || 'File', false, dirCache, true);\n          file = findFileByName(legBrandSub, req.name);\n        }\n        if (!file) {\n          var legRootSub = findSubfolder(root, req.subfolder || 'File', dirCache);\n          file = findFileByName(legRootSub, req.name);\n        }\n      }\n      if (!file) return jsonOut({ ok: false, error: 'File non trovato su Drive.' });\n      var b = file.getBlob();\n      return jsonOut({\n        ok: true,\n        fileId: file.getId(),\n        mime: b.getContentType(),\n        base64: Utilities.base64Encode(b.getBytes())\n      });\n    }\n\n    if (action === 'deleteFiles') {\n      return withScriptLock(function() { return jsonOut(eliminaInArchivio_(root, rootId, req, caller, dirCache)); });\n    }\n\n    if (action === 'listArchive') return jsonOut({ ok: true, progetti: elencoArchivio_(root, dirCache) });\n\n    if (action === 'restoreArchived') {\n      if (caller.ruolo !== TITOLARE_ && !req.soloLeggi) return soloTitolare_('Ripristinare un progetto');\n      return withScriptLock(function() { return jsonOut(ripristina_(root, req, dirCache)); });\n    }\n\n    if (action === 'enableShowcase' && caller.ruolo !== TITOLARE_) return soloTitolare_('Attivare la vetrina');\n    if (action === 'enableShowcase') return withScriptLock(function() { return jsonOut(accendiVetrina_(req.token)); });\n    if (action === 'testAlert') {\n      if (caller.ruolo !== TITOLARE_) return soloTitolare_('Provare gli avvisi');\n      return withScriptLock(function() { return jsonOut(provaAvviso_(root, req.email)); });\n    }\n    if (action === 'listRequests') {\n      pulisciRichieste_(root, dirCache);\n      return jsonOut({ ok: true, richieste: elencoRichieste_(root, dirCache), at: richiesteAt_() });\n    }\n    if (action === 'saveRequest') return withScriptLock(function() { return jsonOut(salvaRichiesta_(root, req.richiesta || {}, 'negozio', dirCache)); });\n    if (action === 'closeRequest') return withScriptLock(function() { return jsonOut({ ok: true, chiusa: chiudiRichiesta_(root, String(req.codice || ''), dirCache), at: richiesteAt_() }); });\n\n    if (action === 'createShare') return withScriptLock(function() { return jsonOut({ ok: true, codice: creaLink_(req) }); });\n    if (action === 'listShares') return jsonOut({ ok: true, link: elencoLink_() });\n    if (action === 'deleteShare') {\n      if (leggiLink_(req.codice)) PropertiesService.getScriptProperties().deleteProperty(LINK_PROP_ + req.codice);\n      return jsonOut({ ok: true });\n    }\n\n    return jsonOut({ ok: false, error: 'Azione non riconosciuta: ' + action });\n  } catch (err) {\n    return jsonOut({ ok: false, error: String(err) });\n  }\n}\n";

  let tokenCache = null;

  // ---------- Readable Mnemonic Code Generator ----------
  function cleanAlphaNum(text) {
    return String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .trim();
  }

  function generateReadableCode(name, usedSet = new Set()) {
    const cleaned = cleanAlphaNum(name);
    const words = cleaned.split(/\s+/).filter(Boolean);
    const joined = words.join('');

    const candidates = [];
    if (words.length >= 1) {
      if (words[0].length >= 3) candidates.push(words[0].slice(0, 3));
      else if (joined.length >= 3) candidates.push(joined.slice(0, 3));
      if (words.length >= 2) {
        if (words.length >= 3) candidates.push((words[0][0] + words[1][0] + words[2][0]).slice(0, 3));
        candidates.push((words[0].slice(0, 2) + words[1][0]).slice(0, 3));
        candidates.push((words[0][0] + words[1].slice(0, 2)).slice(0, 3));
      }
      if (words[0].length >= 4) {
        candidates.push(words[0][0] + words[0][2] + words[0][3]);
        candidates.push(words[0].slice(0, 2) + words[0][3]);
      }
    }

    const base = (joined.slice(0, 3) || 'GEN').padEnd(3, 'X');
    candidates.push(base);

    const upperUsed = new Set(Array.from(usedSet || []).map((c) => String(c || '').toUpperCase()));
    upperUsed.add('UNI');

    for (const cand of candidates) {
      const c = cand.replace(/[^A-Z0-9]/g, '').slice(0, 3);
      if (c.length >= 2 && !upperUsed.has(c)) return c;
    }

    const prefix2 = base.slice(0, 2);
    for (let n = 2; n <= 99; n++) {
      const c = (n < 10 ? prefix2 + String(n) : base[0] + String(n));
      if (!upperUsed.has(c)) return c;
    }
    return 'X' + Math.floor(10 + Math.random() * 89);
  }

  function cleanTsMap(rawMap) {
    const out = {};
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
    for (const [k, v] of Object.entries(rawMap)) {
      const ck = String(k || '').trim().toLowerCase();
      const cv = String(v || '').trim();
      if (ck && cv) out[ck] = cv;
    }
    return out;
  }

  function mergeTsMaps(a, b) {
    const out = Object.assign({}, cleanTsMap(a));
    const mapB = cleanTsMap(b);
    for (const [k, v] of Object.entries(mapB)) {
      const tA = Date.parse(out[k] || 0) || 0;
      const tB = Date.parse(v || 0) || 0;
      if (!out[k] || tB > tA) out[k] = v;
    }
    return out;
  }

  function normalizeTaxonomy(raw) {
    if (raw && raw.version === 4 && Array.isArray(raw.brands)) {
      const usedB = new Set();
      const brands = [];
      for (const b of raw.brands) {
        const bName = String(b && b.name || '').trim();
        if (!bName) continue;
        let bCode = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        if (!bCode || /^[0-9A-F]{2}$/.test(bCode) || usedB.has(bCode)) {
          bCode = generateReadableCode(bName, usedB);
        }
        usedB.add(bCode);

        const usedM = new Set();
        const models = [];
        for (const m of (Array.isArray(b.models) ? b.models : [])) {
          const mName = String(m && m.name || '').trim();
          if (!mName) continue;
          let mCode = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
          if (!mCode || /^[0-9A-F]{2}$/.test(mCode) || usedM.has(mCode)) {
            mCode = generateReadableCode(mName, usedM);
          }
          usedM.add(mCode);
          models.push({ code: mCode, name: mName });
        }
        brands.push({ code: bCode, name: bName, models });
      }
      if (brands.length === 0) brands.push({ code: 'PAN', name: 'Panatta', models: [] });
      return {
        version: 4,
        brands,
        materials: Array.isArray(raw.materials) ? raw.materials.filter(Boolean) : [],
        addedBrands: cleanTsMap(raw.addedBrands),
        deletedBrands: cleanTsMap(raw.deletedBrands),
        addedModels: cleanTsMap(raw.addedModels),
        deletedModels: cleanTsMap(raw.deletedModels),
        addedMaterials: cleanTsMap(raw.addedMaterials),
        deletedMaterials: cleanTsMap(raw.deletedMaterials)
      };
    }

    const legacyBrands = Array.isArray(raw && raw.brands) ? raw.brands : ['Panatta'];
    const legacyModels = (raw && raw.modelsByBrand && typeof raw.modelsByBrand === 'object') ? raw.modelsByBrand : {};
    const usedB = new Set();
    const brands = [];
    for (const bn of legacyBrands) {
      const bName = String(bn || '').trim();
      if (!bName) continue;
      const bCode = generateReadableCode(bName, usedB);
      usedB.add(bCode);
      const usedM = new Set();
      const models = [];
      for (const mn of (Array.isArray(legacyModels[bName]) ? legacyModels[bName] : [])) {
        const mName = String(mn || '').trim();
        if (!mName) continue;
        const mCode = generateReadableCode(mName, usedM);
        usedM.add(mCode);
        models.push({ code: mCode, name: mName });
      }
      brands.push({ code: bCode, name: bName, models });
    }
    if (brands.length === 0) brands.push({ code: 'PAN', name: 'Panatta', models: [] });
    return {
      version: 4,
      brands,
      materials: Array.isArray(raw && raw.materials) ? raw.materials.filter(Boolean) : [],
      addedBrands: {},
      deletedBrands: {},
      addedModels: {},
      deletedModels: {},
      addedMaterials: {},
      deletedMaterials: {}
    };
  }

  function mergeTaxonomies(localRaw, remoteRaw) {
    const local = normalizeTaxonomy(localRaw);
    const remote = normalizeTaxonomy(remoteRaw);

    const addedBrands = mergeTsMaps(remote.addedBrands, local.addedBrands);
    const deletedBrands = mergeTsMaps(remote.deletedBrands, local.deletedBrands);
    const addedModels = mergeTsMaps(remote.addedModels, local.addedModels);
    const deletedModels = mergeTsMaps(remote.deletedModels, local.deletedModels);
    const addedMaterials = mergeTsMaps(remote.addedMaterials, local.addedMaterials);
    const deletedMaterials = mergeTsMaps(remote.deletedMaterials, local.deletedMaterials);

    const isDeleted = (key, addMap, delMap) => {
      const dTs = Date.parse(delMap[key] || 0) || 0;
      if (!dTs) return false;
      const aTs = Date.parse(addMap[key] || 0) || 0;
      return dTs >= aTs;
    };

    const outBrands = [];
    const byName = new Map();
    const usedB = new Set();

    const ingest = (b) => {
      const key = b.name.toLowerCase();
      if (isDeleted(key, addedBrands, deletedBrands)) return;
      if (!byName.has(key)) {
        let code = b.code;
        if (!code || usedB.has(code)) code = generateReadableCode(b.name, usedB);
        usedB.add(code);
        const entry = { code, name: b.name, models: [], _usedM: new Set(), _mByName: new Map() };
        byName.set(key, entry);
        outBrands.push(entry);
      }
      const target = byName.get(key);
      for (const m of b.models || []) {
        const mKey = m.name.toLowerCase();
        const modFullKey = `${key}::${mKey}`;
        if (isDeleted(modFullKey, addedModels, deletedModels)) continue;
        if (!target._mByName.has(mKey)) {
          let mCode = m.code;
          if (!mCode || target._usedM.has(mCode)) mCode = generateReadableCode(m.name, target._usedM);
          target._usedM.add(mCode);
          const mEntry = { code: mCode, name: m.name };
          target._mByName.set(mKey, mEntry);
          target.models.push(mEntry);
        }
      }
    };

    for (const b of remote.brands) ingest(b);
    for (const b of local.brands) ingest(b);

    const cleanBrands = outBrands.map((b) => ({
      code: b.code,
      name: b.name,
      models: b.models.sort((a, b2) => a.name.localeCompare(b2.name, 'it', { sensitivity: 'base' }))
    }));
    if (cleanBrands.length === 0) cleanBrands.push({ code: 'PAN', name: 'Panatta', models: [] });

    const matMap = new Map();
    for (const m of [...(remote.materials || []), ...(local.materials || [])]) {
      const clean = String(m || '').trim();
      if (!clean) continue;
      const mk = clean.toLowerCase();
      if (isDeleted(mk, addedMaterials, deletedMaterials)) continue;
      if (!matMap.has(mk)) matMap.set(mk, clean);
    }
    const materials = Array.from(matMap.values()).sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));

    return {
      version: 4,
      brands: cleanBrands,
      materials,
      addedBrands,
      deletedBrands,
      addedModels,
      deletedModels,
      addedMaterials,
      deletedMaterials
    };
  }

  function normalizeGeminiModel(raw) {
    const m = String(raw || '').trim();
    if (!m || m === 'gemini-2.5-flash-lite' || m === 'gemini-2.5-flash' || m === 'gemini-2.0-flash') {
      return 'gemini-3.5-flash-lite';
    }
    return m;
  }

  function extractTeamStudioSettings(settings) {
    if (!settings || typeof settings !== 'object') return null;
    return {
      companyName: String(settings.companyName || 'PartVault Studio'),
      idFormat: String(settings.idFormat || 'dec-seq'),
      qrLabelFormat: String(settings.qrLabelFormat || '50x30'),
      defaultFilamentRate: Number(settings.defaultFilamentRate ?? 22),
      defaultPrinterWear: Number(settings.defaultPrinterWear ?? 1.2),
      defaultPrinterWatts: Number(settings.defaultPrinterWatts ?? 150),
      defaultEnergyRate: Number(settings.defaultEnergyRate ?? 0.30),
      workFrom: Number(settings.workFrom ?? 8),
      workTo: Number(settings.workTo ?? 20),
      compressPhotos: settings.compressPhotos !== false,
      hideWipInClientMode: settings.hideWipInClientMode !== false,
      geminiModel: normalizeGeminiModel(settings.geminiModel),
      whatsappNumber: String(settings.whatsappNumber || '').trim(),
      catalogSubtitle: String(settings.catalogSubtitle || '').trim(),
      vetrinaChi: String(settings.vetrinaChi || '').trim(),
      vetrinaCitta: String(settings.vetrinaCitta || '').trim(),
      vetrinaTelefono: String(settings.vetrinaTelefono || '').trim(),
      vetrinaEmail: String(settings.vetrinaEmail || '').trim(),
      vetrinaIndirizzo: String(settings.vetrinaIndirizzo || '').trim(),
      vetrinaCorta: String(settings.vetrinaCorta || '').trim(),
      vetrinaTitolare: String(settings.vetrinaTitolare || '').trim(),
      vetrinaPrivacy: String(settings.vetrinaPrivacy || '').trim(),
      richiesteMesi: String(settings.richiesteMesi || ''),
      avvisiEmail: String(settings.avvisiEmail || '').trim(),
      ...(settings.scriptTeam && settings.scriptTeam.u ? { scriptTeam: settings.scriptTeam } : {}), // l'indirizzo dello script, per gli altri dispositivi
      publicCatalogToken: String(settings.publicCatalogToken || '').trim(),
      updatedAt: String(settings.studioSettingsUpdatedAt || ''),
      ...(settings.studioDate ? { date: settings.studioDate } : {}) // quando è cambiata ogni voce (v11.6.1)
    };
  }

  // Fino alla 11.6.0 c'era una data sola per tutte le impostazioni: due Titolari che cambiavano voci diverse si
  // annullavano a vicenda. Ora ogni voce ha la sua. Un'app vecchia scrive ancora solo la data comune: se è più
  // recente di tutte le altre, vale per l'intero blocco, come prima.
  const ms = (t) => (t ? Date.parse(t) || 0 : 0); // Date.parse(0) è il 2000, non zero
  const quandoComune = (b) => {
    const tutto = ms(b && b.updatedAt);
    const date = (b && b.date && typeof b.date === 'object') ? b.date : null;
    if (!date) return () => tutto;
    const ultima = Math.max(0, ...Object.values(date).map(ms));
    return (k) => (tutto > ultima ? tutto : ms(date[k]));
  };
  const vociComuni = (b) => Object.keys(b || {}).filter((k) => k !== 'updatedAt' && k !== 'date');
  /** Voce per voce vince la più recente; a pari data quella su Drive. daQui = questo dispositivo ha qualcosa di nuovo. */
  function mergeStudioSettings(mio, suo) {
    if (!suo || typeof suo !== 'object') return { blocco: mio, daQui: !!ms(mio && mio.updatedAt), daLi: [] };
    const mia = quandoComune(mio);
    const sua = quandoComune(suo);
    const blocco = {};
    const date = {};
    const daLi = [];
    let daQui = false;
    let ultima = 0;
    for (const k of new Set([...vociComuni(mio), ...vociComuni(suo)])) {
      const a = k in mio ? mia(k) : -1;
      const b = k in suo ? sua(k) : -1;
      const qui = a > b;
      blocco[k] = qui ? mio[k] : suo[k];
      if (qui && a > 0) daQui = true;
      // A pari data, se su Drive c'è già qualcosa di deciso, vale quello: un dispositivo nuovo ha solo valori di partenza
      if (b > a || (b === a && !a && ms(suo.updatedAt) > 0 && JSON.stringify(mio[k]) !== JSON.stringify(suo[k]))) daLi.push(k);
      const t = Math.max(a, b, 0);
      if (t) date[k] = new Date(t).toISOString();
      ultima = Math.max(ultima, t);
    }
    blocco.updatedAt = ultima ? new Date(ultima).toISOString() : '';
    if (ultima) blocco.date = date;
    return { blocco, daQui, daLi };
  }
  /** Queste voci le ha cambiate qualcuno qui (adesso, o in quel momento): prendono quella data, le altre tengono la loro. */
  function toccaComuni(settings, voci, quando = Date.now()) {
    const b = extractTeamStudioSettings(settings);
    const di = quandoComune(b);
    const date = {};
    for (const k of vociComuni(b)) { const t = di(k); if (t) date[k] = new Date(t).toISOString(); }
    for (const k of voci) date[k] = new Date(Math.max(quando, di(k) + 1)).toISOString(); // anche se l'orologio dell'altro va avanti
    settings.studioDate = date;
    settings.studioSettingsUpdatedAt = Object.values(date).sort().pop() || '';
  }

  // La password non finisce mai nel catalogo: la conserva solo lo script Google (v9.8.0).
  // Qui passa ancora il vecchio PIN, e solo finché il team non ha creato una password.
  function extractTeamStudioSecurity(settings) {
    if (!settings || typeof settings !== 'object' || !settings.pinHash || settings.pwd || settings.teamPwdAt) return null;
    return { pinHash: String(settings.pinHash), updatedAt: String(settings.pinUpdatedAt || '') };
  }

  // ---------- Team Invite Code & team_config.js Export ----------
  const INVITE_PREFIX = 'PVTEAM-1-';
  const OBF_KEY = 'PartVaultStudio2026';

  function xorBytes(bytes, keyStr) {
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      out[i] = bytes[i] ^ keyStr.charCodeAt(i % keyStr.length);
    }
    return out;
  }

  function normalizeSyncMediaMode(val) {
    if (val === false || val === 'false' || val === 'none') return 'none';
    if (val === 'cover') return 'cover';
    if (val === 'photos') return 'photos';
    return 'all';
  }

  function makePublicPartId(rawId) {
    const s = String(rawId || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return 'P-' + (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
  }

  function buildPublicCatalogUrl(settings, partId = '', includeHashConfig = true) {
    const base = new URL('catalogo.html', window.location.href);
    base.search = '';
    base.hash = '';
    if (partId) {
      base.searchParams.set('p', makePublicPartId(partId));
    }
    if (includeHashConfig) {
      const folderId = parseFolderId(settings.driveFolderUrl);
      const bridgeUrl = (settings.bridgeUrl || '').trim();
      const publicToken = (settings.publicCatalogToken || '').trim();
      if (folderId && bridgeUrl && publicToken) {
        const cfgObj = { b: bridgeUrl, f: folderId, t: publicToken };
        const rawBytes = new TextEncoder().encode(JSON.stringify(cfgObj));
        let bin = '';
        for (let i = 0; i < rawBytes.length; i++) bin += String.fromCharCode(rawBytes[i]);
        const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        base.hash = 'c=' + b64;
      }
    }
    return base.toString();
  }

  function generateCatalogConfigSource(settings) {
    const cfg = {
      enabled: true,
      bridgeUrl: (settings.bridgeUrl || '').trim(),
      folderId: parseFolderId(settings.driveFolderUrl),
      publicToken: (settings.publicCatalogToken || '').trim(),
      companyName: (settings.companyName || 'PartVault Studio').trim()
    };
    return (
      '// PartVault Studio v9.1.0 — Configurazione Vetrina Pubblica Clienti (catalogo_config.js)\n' +
      '// Carica questo file accanto a catalogo.html sul tuo hosting HTTPS (es. GitHub Pages).\n' +
      '// Contiene SOLO il token pubblico in sola lettura (MAI SECRET_KEY, MAI chiavi AI, MAI password).\n\n' +
      'window.CATALOGO_CONFIG = ' + JSON.stringify(cfg, null, 2) + ';\n'
    );
  }

  function encodeTeamInvite(settings) {
    const folderId = parseFolderId(settings.driveFolderUrl);
    if (!folderId) throw new Error('Incolla prima il link della cartella Google Drive.');
    const engine = settings.syncEngine || 'bridge';
    if (engine === 'bridge' && (!settings.bridgeUrl || !settings.bridgeSecret)) {
      throw new Error('Compila prima URL Web App e Chiave Segreta del Bridge.');
    }
    if (engine === 'oauth' && !settings.driveClientId) {
      throw new Error('Compila prima il Client ID Google OAuth.');
    }

    const payload = {
      v: 1,
      c: settings.companyName || 'PartVault Studio',
      f: settings.driveFolderUrl.trim(),
      e: engine,
      bu: engine === 'bridge' ? (settings.bridgeUrl || '').trim() : '',
      // La chiave di un dispositivo è sua: chi riceve l'invito entra con la password del team
      bs: engine === 'bridge' && !isDeviceKey(settings.bridgeSecret) ? (settings.bridgeSecret || '').trim() : '',
      ci: engine === 'oauth' ? (settings.driveClientId || '').trim() : '',
      sm: normalizeSyncMediaMode(settings.syncMedia),
      as: settings.autoSyncEnabled !== false,
      pi: Number(settings.pollIntervalSeconds ?? 60),
      gk: engine === 'oauth' ? (settings.geminiApiKey || '').trim() : '',
      gm: (settings.geminiModel || '').trim()
    };

    const rawBytes = new TextEncoder().encode(JSON.stringify(payload));
    const mixed = xorBytes(rawBytes, OBF_KEY);
    let bin = '';
    for (let i = 0; i < mixed.length; i++) bin += String.fromCharCode(mixed[i]);
    const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return INVITE_PREFIX + b64;
  }

  // Dalla 11.7: solo cartella e script, senza chiavi, così sta in un QR che si legge bene. Il resto arriva con la prima sync
  const CODICE_BREVE = /PVTEAM-2-([\w-]{10,})\.([\w-]{20,})(?:\.([\w.-]+))?$/;
  function codiceBreve(settings) {
    const m = /^https:\/\/script\.google\.com\/(?:a\/(?:macros\/)?([\w.-]+)\/)?(?:macros\/)?s\/([\w-]+)\/exec$/.exec(String(settings.bridgeUrl || '').trim());
    if (!m) return encodeTeamInvite(settings);
    return `PVTEAM-2-${parseFolderId(settings.driveFolderUrl)}.${m[2]}${m[1] ? `.${m[1]}` : ''}`;
  }

  function decodeTeamInvite(codeStr) {
    const scritto = String(codeStr || '').trim();
    const breve = CODICE_BREVE.exec(scritto);
    if (breve) return { driveFolderUrl: `https://drive.google.com/drive/folders/${breve[1]}`, syncEngine: 'bridge', bridgeUrl: `https://script.google.com/${breve[3] ? `a/macros/${breve[3]}` : 'macros'}/s/${breve[2]}/exec`, bridgeSecret: '' };
    const clean = scritto.slice(Math.max(0, scritto.indexOf(INVITE_PREFIX))); // anche un link intero
    if (!clean.startsWith(INVITE_PREFIX)) {
      throw new Error('Questo non è un codice di PartVault. Comincia con PVTEAM.');
    }
    const b64 = clean.slice(INVITE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    let obj;
    try {
      const bin = atob(b64 + pad);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const unmixed = xorBytes(bytes, OBF_KEY);
      obj = JSON.parse(new TextDecoder().decode(unmixed));
    } catch {
      throw new Error('Il codice è incompleto: copialo di nuovo.');
    }
    if (!obj || !obj.f || !parseFolderId(obj.f)) {
      throw new Error('Il codice è incompleto: copialo di nuovo.');
    }
    return {
      companyName: obj.c || 'PartVault Studio',
      driveFolderUrl: obj.f,
      syncEngine: obj.e === 'oauth' ? 'oauth' : 'bridge',
      bridgeUrl: obj.bu || '',
      bridgeSecret: obj.bs || '',
      driveClientId: obj.ci || '',
      syncMedia: normalizeSyncMediaMode(obj.sm),
      autoSyncEnabled: obj.as !== false,
      pollIntervalSeconds: typeof obj.pi === 'number' ? obj.pi : 60,
      ...(obj.gk ? { geminiApiKey: String(obj.gk).trim() } : {}),
      ...(obj.gm ? { geminiModel: String(obj.gm).trim() } : {})
    };
  }

  function generateTeamConfigSource(settings) {
    const cfg = {
      enabled: true,
      passwordUnlockEnabled: true,
      companyName: settings.companyName || 'PartVault Studio',
      driveFolderUrl: (settings.driveFolderUrl || '').trim(),
      syncEngine: 'bridge',
      bridgeUrl: (settings.bridgeUrl || '').trim(),
      bridgeSecret: '',
      driveClientId: '',
      autoSyncEnabled: settings.autoSyncEnabled !== false,
      pollIntervalSeconds: Number(settings.pollIntervalSeconds ?? 60),
      syncMedia: normalizeSyncMediaMode(settings.syncMedia)
    };
    return (
      '// PartVault Studio — Configurazione del team (accesso con password)\n' +
      '// Carica questo file accanto a index.html (es. GitHub Pages): non contiene chiavi né password.\n' +
      '// I colleghi aprono l\'app, scrivono la password del team e la sincronizzazione parte da sola.\n\n' +
      'const TEAM_CONFIG = ' + JSON.stringify(cfg, null, 2) + ';\n'
    );
  }

  // ---------- Link Parsing & CSV Helper ----------
  function parseFolderId(input) {
    if (!input) return '';
    const trimmed = input.trim();
    const match = trimmed.match(/folders\/([a-zA-Z0-9_-]+)/);
    if (match) return match[1];
    const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (idMatch) return idMatch[1];
    if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) return trimmed;
    return '';
  }

  function computeTotalProductionCost(p) {
    const hasSplit = (p.powerCost !== '' && p.powerCost !== null && p.powerCost !== undefined) ||
                     (p.wearCost !== '' && p.wearCost !== null && p.wearCost !== undefined);
    const list = hasSplit
      ? [p.cost, p.powerCost, p.wearCost, p.hardwareCost, p.laborCost]
      : [p.cost, p.machineCost, p.hardwareCost, p.laborCost];
    const vals = list
      .filter((v) => v !== '' && v !== null && v !== undefined && !isNaN(Number(v)))
      .map(Number);
    if (vals.length === 0) return '';
    return Number(vals.reduce((a, b) => a + b, 0).toFixed(2));
  }

  function sanitizeFolderSegment(raw, fallback = 'Generale', maxLen = 60) {
    const cleaned = String(raw || '')
      .replace(/[\/\\:*?"<>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
    return cleaned || fallback;
  }

  function sanitizeBrandFolderName(brandName) {
    return sanitizeFolderSegment(brandName, 'Generale', 60);
  }

  function sanitizeModelFolderName(modelName) {
    return sanitizeFolderSegment(modelName, 'Universale', 60);
  }

  function buildProjectFolderName(partId, partName) {
    const idClean = String(partId || 'PROGETTO')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .trim()
      .slice(0, 32) || 'PROGETTO';
    const nameClean = String(partName || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[\/\\:*?"<>|]/g, ' ')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42);
    return nameClean ? `${idClean}_${nameClean}` : idClean;
  }

  function getProjectPathSegments(partOrFields) {
    const src = partOrFields || {};
    const brandFolder = sanitizeBrandFolderName(src.brand);
    const modelFolder = sanitizeModelFolderName(src.model);
    const projectFolder = buildProjectFolderName(src.id || src.partId, src.name);
    return {
      brandFolder,
      modelFolder,
      projectFolder,
      projectsFolder: SUB_PROGETTI,
      displayPath: `/${SUB_PROGETTI}/${brandFolder}/${modelFolder}/${projectFolder}/`
    };
  }

  function mergeByIdTimestamp(localList = [], remoteList = []) {
    const map = new Map();
    for (const item of (Array.isArray(remoteList) ? remoteList : [])) {
      if (item && item.id) map.set(item.id, item);
    }
    for (const loc of (Array.isArray(localList) ? localList : [])) {
      if (!loc || !loc.id) continue;
      const rem = map.get(loc.id);
      if (!rem) {
        map.set(loc.id, loc);
      } else {
        const lTime = Date.parse(loc.updatedAt || 0) || 0;
        const rTime = Date.parse(rem.updatedAt || 0) || 0;
        if (lTime >= rTime) map.set(loc.id, loc);
      }
    }
    return Array.from(map.values());
  }

  // Come sopra, ma le stampe fallite segnate sui due dispositivi ci restano tutte
  function mergeOrders(localList = [], remoteList = []) {
    const lista = mergeByIdTimestamp(localList, remoteList);
    const PZ = window.PVPiatti;
    if (!PZ) return lista;
    const perId = (l) => new Map((Array.isArray(l) ? l : []).filter((x) => x && x.id).map((x) => [x.id, x]));
    const L = perId(localList);
    const R = perId(remoteList);
    return lista.map((j) => {
      const l = L.get(j.id);
      const r = R.get(j.id);
      return l && r ? PZ.unisciOrdine(j, j === l ? r : l) : j;
    });
  }

  // Come sopra, ma i grammi delle bobine si sommano: due scarichi su due dispositivi contano tutti e due
  function mergeFilaments(localList = [], remoteList = []) {
    const lista = mergeByIdTimestamp(localList, remoteList);
    const MOV = window.PVMovimenti;
    if (!MOV) return lista;
    const perId = (l) => new Map((Array.isArray(l) ? l : []).filter((f) => f && f.id).map((f) => [f.id, f]));
    const L = perId(localList);
    const R = perId(remoteList);
    const unite = lista.map((f) => (!f.deleted && L.has(f.id) && R.has(f.id) ? MOV.unisciIn(f, L.get(f.id), R.get(f.id), 'bobina') : f));
    // Due dispositivi possono avere dato lo stesso codice a due bobine diverse (fino alla 9.8)
    return window.PVSigle ? window.PVSigle.separaDoppioni(unite).bobine : unite;
  }

  function buildCatalogCsvString(parts) {
    const headers = [
      'Codice', 'Revisione', 'Nome', 'Marca', 'Modello', 'Materiale Consigliato', 'Codice Filamento',
      'Stampante', 'Tempo di Stampa', 'Stato Progetto', 'Giacenza', 'Scorta Minima', 'Posizione Scaffale',
      'Peso (g)', 'Misure', 'Costo Materiale (EUR)', 'Corrente Usata (kWh)', 'Costo Corrente (EUR)',
      'Usura Stampante (EUR)', 'Ferramenta/Inserti (EUR)', 'Manodopera (EUR)', 'Costo Produzione Totale (EUR)',
      'Prezzo (EUR)', 'Margine Netto (EUR)', 'Link Autodesk', 'Link 3mf',
      'N. Foto', 'N. File', 'N. Doc/Extra', 'Note Interne', 'Descrizione Cliente', 'Aggiornato', 'Operatore',
      'Va bene anche per', 'Pezzi per piatto', 'Minuti a piatto pieno'
    ];
    const esc = (v) => '"' + (v === null || v === undefined ? '' : String(v)).replace(/"/g, '""') + '"';
    const rows = [headers.map(esc).join(';')];
    for (const p of parts) {
      if (p.deleted) continue;
      const totCost = computeTotalProductionCost(p);
      const margin = (p.price !== '' && p.price !== null && totCost !== '')
        ? (Number(p.price) - Number(totCost)).toFixed(2)
        : '';
      rows.push([
        p.id, p.revision || 'Rev. A', p.name, p.brand, p.model,
        p.recommendedMaterial || p.material || '', p.filamentCode || '',
        p.printerName || '', p.printTime || '', p.status, p.stock ?? '', p.stockMin ?? '', p.stockLocation || '',
        p.weight, p.dimensions, p.cost ?? '', p.powerKwh ?? '', p.powerCost ?? '',
        p.wearCost ?? '', p.hardwareCost ?? '', p.laborCost ?? '', totCost,
        p.price ?? '', margin, p.autodeskUrl, p.link3mf,
        (p.photos || []).length, (p.attachments || []).length, (p.assets || []).length,
        p.notes, p.clientNotes, p.updatedAt, p.updatedBy,
        window.PVAttrezzi ? window.PVAttrezzi.testo(window.PVAttrezzi.altri(p)) : '', p.platePieces ?? '', p.plateMinutes ?? ''
      ].map(esc).join(';'));
    }
    return '\uFEFF' + rows.join('\r\n');
  }

  function buildFilamentsCsvString(filaments) {
    const headers = [
      'Codice', 'Modello / Marca', 'Tipo Materiale', 'Colore', 'Colore Hex',
      'Stato Disponibilità', 'Affidabilità (A-F)', 'Grammi Residui (g)', 'Peso Iniziale (g)', 'Tara Bobina (g)', 'Soglia Scorta (g)',
      'Ubicazione', 'Costo (EUR/kg)', 'Barcode / EAN', 'Link Acquisto', 'Note', 'Aggiornato', 'Operatore',
      'In Uso', 'Data Acquisto', 'Fornitore', 'Prezzo Pagato (EUR)'
    ];
    const esc = (v) => '"' + (v === null || v === undefined ? '' : String(v)).replace(/"/g, '""') + '"';
    const rows = [headers.map(esc).join(';')];
    for (const f of filaments || []) {
      if (f.deleted) continue;
      rows.push([
        f.code, f.model, f.type || '', f.colorName, f.colorHex || '',
        f.availability || 'Disponibile', f.reliabilityGrade || '', f.remainingGrams ?? '', f.initialGrams ?? '', f.tareGrams ?? '', f.lowThresholdGrams ?? '',
        f.location, f.pricePerKg ?? '', f.barcode || '', f.purchaseUrl || '', f.notes || '', f.updatedAt || '', f.updatedBy || '',
        f.inUse ? 'Sì' : '', f.purchaseDate || '', f.supplier || '', f.pricePaid ?? ''
      ].map(esc).join(';'));
    }
    return '\uFEFF' + rows.join('\r\n');
  }

  function getSubfolderForKind(kind) {
    if (kind === 'photo') return SUB_FOTO;
    if (kind === 'asset') return SUB_ASSET;
    return SUB_FILE;
  }

  function isConfigured(settings) {
    const hasFolder = !!parseFolderId(settings.driveFolderUrl);
    if (!hasFolder) return false;
    const engine = settings.syncEngine || 'bridge';
    if (engine === 'oauth') return isOAuthConnected();
    return !!(settings.bridgeUrl && settings.bridgeSecret);
  }

  // ---------- OAuth Token & Drive API Helpers ----------
  function isOAuthConnected() {
    return !!(tokenCache && tokenCache.accessToken && tokenCache.expiresAt > Date.now());
  }

  function hasSheetsScope() {
    return !!(isOAuthConnected() && tokenCache && tokenCache.hasSheetsScope === true);
  }

  async function loadCachedToken() {
    const saved = await Platform.getStorage('driveToken', null);
    if (saved && saved.accessToken && saved.expiresAt > Date.now()) {
      tokenCache = saved;
      return saved;
    }
    return null;
  }

  async function connectOAuth(clientId) {
    const token = await Platform.authenticateGoogleDrive(clientId);
    tokenCache = token;
    await Platform.setStorage('driveToken', token);
    return token;
  }

  async function disconnectOAuth() {
    tokenCache = null;
    await Platform.setStorage('driveToken', null);
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 35000) {
    if (typeof AbortController === 'undefined') {
      return fetch(url, options);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('Timeout di rete: Google Drive non ha risposto entro ' + Math.round(timeoutMs / 1000) + 's. Riprova.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function apiFetch(url, options = {}, timeoutMs = 35000) {
    if (!isOAuthConnected()) await loadCachedToken();
    if (!isOAuthConnected()) {
      throw new Error('Account Google non connesso. Clicca "Accedi con Google" nelle Impostazioni.');
    }
    const headers = Object.assign({}, options.headers || {}, {
      Authorization: 'Bearer ' + tokenCache.accessToken
    });
    const isMediaOp = url.includes('/upload/drive/') || url.includes('alt=media');
    const effTimeout = isMediaOp ? Math.max(timeoutMs, 90000) : timeoutMs;
    const res = await fetchWithTimeout(url, Object.assign({}, options, { headers }), effTimeout);
    if (res.status === 401) {
      await disconnectOAuth();
      throw new Error('Sessione Google scaduta. Ripeti "Accedi con Google".');
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      if (res.status === 404) {
        throw new Error('Cartella Google Drive non trovata o non condivisa con il tuo account.');
      }
      throw new Error('Errore Google Drive (' + res.status + '): ' + txt.slice(0, 150));
    }
    return res;
  }

  function escapeDriveQuery(val) {
    return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  async function findFileInFolder(folderId, name, mimeType = null) {
    let q = `'${escapeDriveQuery(folderId)}' in parents and name = '${escapeDriveQuery(name)}' and trashed = false`;
    if (mimeType) q += ` and mimeType = '${escapeDriveQuery(mimeType)}'`;
    const url =
      'https://www.googleapis.com/drive/v3/files?q=' +
      encodeURIComponent(q) +
      '&fields=files(id,name,modifiedTime,description)&supportsAllDrives=true&includeItemsFromAllDrives=true';
    const res = await apiFetch(url);
    const data = await res.json();
    return data.files && data.files.length > 0 ? data.files[0] : null;
  }

  async function findFilesByPrefixInFolder(folderId, prefix) {
    const safePref = escapeDriveQuery(prefix);
    const q = `'${escapeDriveQuery(folderId)}' in parents and name contains '${safePref}' and trashed = false`;
    const url =
      'https://www.googleapis.com/drive/v3/files?q=' +
      encodeURIComponent(q) +
      '&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true';
    const res = await apiFetch(url);
    const data = await res.json();
    return (data.files || []).filter((f) => f.name && f.name.startsWith(prefix));
  }

  async function trashDriveFileById(fileId) {
    if (!fileId) return false;
    try {
      await apiFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true })
        }
      );
      return true;
    } catch {
      return false;
    }
  }

  async function trashDriveFolderIfEmpty(dirId, protectedIds) {
    if (!dirId || (protectedIds && protectedIds.has(dirId))) return false;
    try {
      const q = `'${escapeDriveQuery(dirId)}' in parents and trashed=false`;
      const res = await apiFetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`
      );
      const data = await res.json();
      if (!data.files || data.files.length === 0) {
        return await trashDriveFileById(dirId);
      }
    } catch {
      // ignore folder check error
    }
    return false;
  }

  async function ensureSubfolder(parentId, folderName) {
    const existing = await findFileInFolder(parentId, folderName, 'application/vnd.google-apps.folder');
    if (existing) return existing.id;
    const res = await apiFetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId]
      })
    });
    const created = await res.json();
    return created.id;
  }

  async function ensureBrandSubfolder(rootId, brandFolder, subName, oauthContext = null) {
    const bName = sanitizeBrandFolderName(brandFolder);
    const cache = (oauthContext && oauthContext.brandDirs) ? oauthContext.brandDirs : null;
    const cacheKey = `${bName}::${subName}`;
    if (cache && cache[cacheKey]) return cache[cacheKey];

    let brandId = cache && cache[`__brand__${bName}`];
    if (!brandId) {
      brandId = await ensureSubfolder(rootId, bName);
      if (cache) cache[`__brand__${bName}`] = brandId;
    }
    const subId = await ensureSubfolder(brandId, subName);
    if (cache) cache[cacheKey] = subId;
    return subId;
  }

  async function ensureFolderCached(cache, inFlight, key, parentId, name) {
    if (cache && cache[key]) return cache[key];
    if (inFlight && inFlight.has(key)) return inFlight.get(key);
    const p = ensureSubfolder(parentId, name).then((id) => {
      if (cache) cache[key] = id;
      if (inFlight) inFlight.delete(key);
      return id;
    }).catch((err) => {
      if (inFlight) inFlight.delete(key);
      throw err;
    });
    if (inFlight) inFlight.set(key, p);
    return p;
  }

  async function ensureProjectFolder(rootId, brandFolder, modelFolder, projectFolder, oauthContext = null) {
    const bName = sanitizeBrandFolderName(brandFolder);
    const mName = sanitizeModelFolderName(modelFolder);
    const pName = sanitizeFolderSegment(projectFolder, 'Progetto', 80);
    const cache = (oauthContext && oauthContext.brandDirs) ? oauthContext.brandDirs : null;
    if (oauthContext && !oauthContext.inFlightFolders) oauthContext.inFlightFolders = new Map();
    const inFlight = oauthContext ? oauthContext.inFlightFolders : null;

    const projKey = `${SUB_PROGETTI}::${bName}::${mName}::${pName}`;
    if (cache && cache[projKey]) return cache[projKey];

    const progettiId = await ensureFolderCached(cache, inFlight, '__progetti__', rootId, SUB_PROGETTI);
    const brandId = await ensureFolderCached(cache, inFlight, `__brand__${bName}`, progettiId, bName);
    const modelId = await ensureFolderCached(cache, inFlight, `__model__${bName}::${mName}`, brandId, mName);
    return ensureFolderCached(cache, inFlight, projKey, modelId, pName);
  }

  async function migrateRootBrandFoldersToProgetti(rootId, knownBrandNames, oauthContext = null) {
    if (!rootId || !knownBrandNames || knownBrandNames.size === 0) return 0;
    try {
      const rootSubs = await listSubfolders(rootId);
      const reserved = new Set([SUB_ASSET.toLowerCase(), SUB_PROGETTI.toLowerCase(), SUB_FOTO.toLowerCase(), SUB_FILE.toLowerCase()]);
      const candidates = rootSubs.filter((sf) => {
        const low = String(sf.name || '').toLowerCase();
        return !reserved.has(low) && knownBrandNames.has(low);
      });
      if (candidates.length === 0) return 0;

      const cache = (oauthContext && oauthContext.brandDirs) ? oauthContext.brandDirs : null;
      if (oauthContext && !oauthContext.inFlightFolders) oauthContext.inFlightFolders = new Map();
      const progettiId = await ensureFolderCached(cache, oauthContext ? oauthContext.inFlightFolders : null, '__progetti__', rootId, SUB_PROGETTI);
      const existingInProgetti = await listSubfolders(progettiId);
      const existingNames = new Set(existingInProgetti.map((f) => String(f.name || '').toLowerCase()));

      let moved = 0;
      for (const cand of candidates) {
        if (existingNames.has(String(cand.name || '').toLowerCase())) continue;
        try {
          await apiFetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cand.id)}?addParents=${encodeURIComponent(progettiId)}&removeParents=${encodeURIComponent(rootId)}&supportsAllDrives=true&fields=id`,
            { method: 'PATCH' }
          );
          if (cache) cache[`__brand__${sanitizeBrandFolderName(cand.name)}`] = cand.id;
          moved++;
        } catch {
          // ignore move permission error
        }
      }
      return moved;
    } catch {
      return 0;
    }
  }

  async function listSubfolders(parentId) {
    const q = `'${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const url =
      'https://www.googleapis.com/drive/v3/files?q=' +
      encodeURIComponent(q) +
      '&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true';
    const res = await apiFetch(url);
    const data = await res.json();
    return data.files || [];
  }

  // v9.3.2: metadati scritti nella descrizione del file Drive (ripristino per revisionId)
  function buildDriveFileMeta(item) {
    const ref = (item && item.ref) || {};
    return {
      pv: 1,
      partId: String((item && item.partId) || ''),
      itemId: String(ref.id || ''),
      kind: String((item && item.kind) || ''),
      revisionId: String(ref.revisionId || ''),
      revision: String(ref.revision || ''),
      createdAt: String(ref.createdAt || '')
    };
  }

  async function uploadMultipart({ fileId, folderId, name, mimeType, blob, description }) {
    const safeMime = String(mimeType || (blob && blob.type) || 'application/octet-stream')
      .replace(/[\r\n]+/g, ' ')
      .trim() || 'application/octet-stream';
    // Strictly lowercase ASCII boundary: prevents WHATWG Blob.type lowercasing mismatch (HTTP 400: 0 mime parts)
    const boundary = 'pv_boundary_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    const metadata = fileId ? { name, mimeType: safeMime } : { name, mimeType: safeMime, parents: [folderId] };
    if (description) metadata.description = String(description).slice(0, 4000);
    const metaPart =
      `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) +
      `\r\n--${boundary}\r\n` +
      `Content-Type: ${safeMime}\r\n\r\n`;
    const closePart = `\r\n--${boundary}--\r\n`;
    const payloadBlob = blob instanceof Blob ? blob : new Blob([blob || ''], { type: safeMime });
    const body = new Blob([metaPart, payloadBlob, closePart], {
      type: `multipart/related; boundary=${boundary}`
    });
    const url = fileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&supportsAllDrives=true&fields=id,modifiedTime`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,modifiedTime';
    const res = await apiFetch(url, {
      method: fileId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body
    });
    return res.json();
  }

  async function resetLocalDriveFileLinks() {
    const parts = await PartDB.getAllParts(true);
    const touchedParts = [];
    for (const p of parts) {
      let dirty = false;
      for (const arrKey of ['photos', 'attachments', 'assets']) {
        for (const r of (p[arrKey] || [])) {
          if (r && r.driveFileId) {
            r.driveFileId = null;
            dirty = true;
          }
        }
      }
      if (dirty) touchedParts.push(p);
    }
    if (touchedParts.length > 0) await PartDB.savePartsBatch(touchedParts);

    const files = await PartDB.getAllFiles();
    const touchedFiles = [];
    for (const f of files) {
      if (f && f.driveFileId) {
        f.driveFileId = null;
        touchedFiles.push(f);
      }
    }
    if (touchedFiles.length > 0) await PartDB.saveFilesBatch(touchedFiles);
    return { partsReset: touchedParts.length, filesReset: touchedFiles.length };
  }

  // ---------- Bridge Helper ----------
  async function callBridge(settings, payload) {
    const url = (settings.bridgeUrl || '').trim();
    const secret = (settings.bridgeSecret || '').trim();
    const folderId = parseFolderId(settings.driveFolderUrl);

    if (!folderId) throw new Error('Incolla prima il link della cartella Google Drive.');
    if (!url) throw new Error('Incolla l\'URL della Web App di Google Apps Script.');
    if (!secret) throw new Error('Inserisci la Chiave Segreta impostata nello script.');

    const isHeavy = payload && (payload.action === 'uploadFile' || payload.action === 'uploadFilesBatch' || payload.action === 'downloadFile' || payload.action === 'geminiVision');
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ secret, folderId }, payload))
    }, isHeavy ? 90000 : 35000);

    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      throw Object.assign(new Error('Errore Bridge Apps Script (' + res.status + '). Verifica URL e deployment.'), { nonRisponde: true });
    }
    const trimmed = rawText.trim();
    if (!trimmed || trimmed.startsWith('<')) {
      throw Object.assign(new Error('Il Bridge Apps Script ha risposto con una pagina HTML invece di JSON. Verifica che il deployment sia "App web" con accesso "Chiunque" e URL che termina in /exec. Se l\'hai appena aggiornato, apri l\'editor di Google, esegui "autorizzaEmail" e accetta il permesso.'), { nonRisponde: true });
    }
    let data = null;
    try {
      data = JSON.parse(trimmed);
    } catch {
      throw new Error('Risposta non valida dal Bridge Apps Script: ' + trimmed.slice(0, 120));
    }
    if (!data || !data.ok) {
      const err = new Error((data && data.error) || 'Risposta non valida dal Bridge Apps Script.');
      if (data && data.conflict) err.conflict = true;
      if (data && data.retryable) err.retryable = true;
      if (data && data.needsKey) err.needsKey = true;
      if (data && data.httpStatus) err.httpStatus = data.httpStatus;
      if (data && data.wrongPassword) err.wrongPassword = true;
      if (data && data.locked) err.locked = true;
      if (data && data.badSecret) err.badSecret = true;
      if (data && data.altraCartella) err.altraCartella = true;
      if (data && data.senzaPermesso) err.senzaPermesso = true;
      if (data && data.resetScaduto) err.resetScaduto = true;
      if (data && data.passwordCambiata) {
        err.passwordCambiata = true;
        window.dispatchEvent(new CustomEvent('pv:password-cambiata', { detail: { at: data.passwordAt || '' } }));
      }
      if (data && data.soloTitolare) err.soloTitolare = true;
      if (data && data.tanteEliminazioni) Object.assign(err, { tanteEliminazioni: data.tanteEliminazioni, serveKey: !!data.serveKey, nomi: data.nomi || [] });
      if (data && data.revoked) {
        err.revoked = true;
        err.cancella = !!data.cancella;
        window.dispatchEvent(new CustomEvent('pv:dispositivo-scollegato', { detail: { cancella: !!data.cancella } }));
      }
      throw err;
    }
    if (data.ruolo || data.richiesteAt) window.dispatchEvent(new CustomEvent('pv:dallo-script', { detail: { ruolo: data.ruolo || '', richiesteAt: data.richiesteAt || '' } }));
    return data;
  }

  // Chi elimina molti progetti insieme conferma con la password: vale per una sincronizzazione sola
  let confermaEliminazioni = null;
  function confermaTanteEliminazioni(quanti, authKey) { confermaEliminazioni = quanti ? { confermaEliminazioni: quanti, authKey: authKey || '' } : null; }

  function hasBridgeConfigured(settings) {
    return !!(settings && (settings.bridgeUrl || '').trim() && (settings.bridgeSecret || '').trim() && parseFolderId(settings.driveFolderUrl));
  }

  async function testBridge(settings) {
    return callBridge(settings, { action: 'ping' });
  }

  // ---------- v9.3.4: controllo versione Bridge + elenco file progetto + folder pinning ----------
  const BRIDGE_REQUIRED_VERSION = '11.4.1';
  let _bridgeInfoCache = null;

  function buildAppsScriptForSettings(settings) {
    const fid = parseFolderId(settings && settings.driveFolderUrl);
    if (!fid) return APPS_SCRIPT_TEMPLATE;
    return APPS_SCRIPT_TEMPLATE.replace(
      "var ALLOWED_FOLDER_ID = '';",
      "var ALLOWED_FOLDER_ID = '" + fid.replace(/[^a-zA-Z0-9_-]/g, '') + "';"
    );
  }

  function compareVersions(a, b) {
    const pa = String(a || '0').split('.').map((x) => parseInt(x, 10) || 0);
    const pb = String(b || '0').split('.').map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d !== 0) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  function describeBridgeInfo(pingRes) {
    const version = String((pingRes && pingRes.version) || '0');
    const caps = Array.isArray(pingRes && pingRes.capabilities) ? pingRes.capabilities : [];
    const upToDate = compareVersions(version, BRIDGE_REQUIRED_VERSION) >= 0;
    const canListFiles = compareVersions(version, '9.3.2') >= 0 && caps.indexOf('listProjectFiles') >= 0;
    const hasSecurityHardening = compareVersions(version, '9.3.4') >= 0 && caps.indexOf('folderPinning') >= 0;
    return {
      version,
      deviceKeys: caps.indexOf('deviceKeys') >= 0,
      archivio: caps.indexOf('archivio') >= 0,
      ruoli: caps.indexOf('ruoli') >= 0,
      ruoliAttivi: !!(pingRes && pingRes.ruoliAttivi),
      ruolo: String((pingRes && pingRes.ruolo) || ''),
      richieste: caps.indexOf('richieste') >= 0,
      linkCliente: caps.indexOf('linkCliente') >= 0,
      avvisi: caps.indexOf('avvisi') >= 0,
      recupero: caps.indexOf('recupero') >= 0,
      vetrina: !!(pingRes && pingRes.publicCatalogEnabled),
      teamPasswordSet: !!(pingRes && pingRes.teamPasswordSet),
      passwordAt: String((pingRes && pingRes.passwordAt) || ''),
      requiredVersion: BRIDGE_REQUIRED_VERSION,
      upToDate,
      canListFiles,
      hasSecurityHardening,
      folderPinned: !!(pingRes && pingRes.folderPinned),
      folderName: (pingRes && pingRes.folderName) || ''
    };
  }

  async function getBridgeInfo(settings, { force = false } = {}) {
    const key = String((settings && settings.bridgeUrl) || '') + '|' + parseFolderId(settings && settings.driveFolderUrl);
    if (!force && _bridgeInfoCache && _bridgeInfoCache.key === key && (Date.now() - _bridgeInfoCache.at) < 10 * 60 * 1000) {
      return _bridgeInfoCache.info;
    }
    const res = await callBridge(settings, { action: 'ping' });
    const info = describeBridgeInfo(res);
    _bridgeInfoCache = { key, at: Date.now(), info };
    return info;
  }

  async function listProjectFiles(settings, part) {
    const segs = getProjectPathSegments(part);
    const res = await callBridge(settings, {
      action: 'listProjectFiles',
      brandFolder: sanitizeBrandFolderName(segs.brandFolder),
      modelFolder: sanitizeModelFolderName(segs.modelFolder),
      projectFolder: sanitizeFolderSegment(segs.projectFolder, part.id || 'Progetto', 80)
    });
    return Array.isArray(res.files) ? res.files : [];
  }

  /**
   * Raccoglie i file candidati per "Ricostruisci revisioni da Drive".
   * Bridge >= 9.3.2: file reali nella cartella Drive del progetto (+ metadati revisionId).
   * Bridge più vecchio o motore OAuth: solo i file presenti in questo dispositivo.
   */
  async function collectRebuildSources(settings, part, engine) {
    const eng = engine || (settings && settings.syncEngine) || 'bridge';
    const out = { source: 'local', bridgeInfo: null, files: [] };
    const seenItemIds = new Set();
    const seenDriveIds = new Set();
    const segs = getProjectPathSegments(part);
    const driveBrandFolder = sanitizeBrandFolderName(segs.brandFolder);
    const driveModelFolder = sanitizeModelFolderName(segs.modelFolder);
    const driveProjectFolder = sanitizeFolderSegment(segs.projectFolder, (part && part.id) || 'Progetto', 80);

    if (eng === 'bridge' && hasBridgeConfigured(settings)) {
      try {
        out.bridgeInfo = await getBridgeInfo(settings);
        if (out.bridgeInfo.canListFiles) {
          const remote = await listProjectFiles(settings, part);
          out.source = 'drive';
          for (const f of remote) {
            const meta = (f && f.meta) || {};
            const itemId = meta.itemId || '';
            const driveFileId = f.fileId || '';
            if (itemId) seenItemIds.add(itemId);
            if (driveFileId) seenDriveIds.add(driveFileId);
            out.files.push({
              source: 'drive',
              itemId,
              partId: meta.partId || '',
              kind: meta.kind || '',
              revisionId: meta.revisionId || '',
              revision: meta.revision || '',
              name: f.name || '',
              mime: f.mime || '',
              size: f.size || 0,
              driveFileId,
              driveBrandFolder,
              driveModelFolder,
              driveProjectFolder,
              createdAt: meta.createdAt || f.createdTime || f.modifiedTime || ''
            });
          }
        }
      } catch (err) {
        out.error = err && err.message ? err.message : String(err);
      }
    }

    const metas = await PartDB.getAllFilesMeta();
    for (const m of metas || []) {
      if (!m || m.partId !== part.id) continue;
      if (m.id && seenItemIds.has(m.id)) continue;
      if (m.driveFileId && seenDriveIds.has(m.driveFileId)) continue;
      out.files.push({
        source: 'local',
        itemId: m.id || '',
        partId: m.partId || '',
        kind: m.kind || '',
        revisionId: m.revisionId || '',
        revision: m.revision || '',
        name: m.name || '',
        mime: m.mime || '',
        size: m.size || 0,
        driveFileId: m.driveFileId || '',
        driveBrandFolder: m.driveBrandFolder || '',
        driveModelFolder: m.driveModelFolder || '',
        driveProjectFolder: m.driveProjectFolder || '',
        createdAt: m.createdAt || ''
      });
    }
    return out;
  }

  // ---------- Accesso del team: password e chiavi dei dispositivi (v9.8.0) ----------
  function isDeviceKey(secret) {
    return /^pvd1\.[a-f0-9]{12}\.[a-f0-9]{64}$/.test(String(secret || '').trim());
  }

  // Chiamata senza chiave: il dispositivo non è ancora collegato.
  async function chiamaSenzaChiave(settings, payload) {
    const url = (settings && settings.bridgeUrl || '').trim();
    const folderId = parseFolderId(settings && settings.driveFolderUrl);
    if (!url || !folderId) throw new Error('Google Drive non è configurato su questo dispositivo.');
    let res;
    try {
      res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ folderId }, payload))
      }, 25000);
    } catch (e) {
      const err = new Error('Nessuna risposta da Google Drive. Controlla la connessione e riprova.');
      err.network = true;
      throw err;
    }
    const testo = (await res.text().catch(() => '')).trim();
    if (!res.ok || !testo || testo.startsWith('<')) {
      const err = new Error('Lo script Google non risponde come previsto (' + res.status + '). Riprova tra poco.');
      err.network = true;
      throw err;
    }
    let data;
    try { data = JSON.parse(testo); } catch { throw new Error('Risposta non valida dallo script Google.'); }
    return data || {};
  }

  // Entra con la password del team. Torna { secret, passwordAt } oppure lancia un errore con
  // wrongPassword / locked / network / senzaPassword (il team ha ancora il vecchio PIN).
  async function signIn(settings, authKey, deviceName) {
    const mia = String((settings && settings.bridgeSecret) || '').trim();
    const data = await chiamaSenzaChiave(settings, {
      action: 'signIn', authKey, deviceName, ...(isDeviceKey(mia) ? { secret: mia } : {})
    });
    if (data.ok && data.secret) return data;
    const err = new Error(data.error || 'Password errata.');
    // Lo script precedente alla 9.8.0 non conosce signIn: risponde che manca la chiave segreta
    err.senzaPassword = !!data.noTeamPassword || /chiave segreta/i.test(data.error || '');
    err.wrongPassword = !!data.wrongPassword;
    err.locked = !!data.locked;
    throw err;
  }

  async function unlockWithPin(settings, pinHash, deviceName) {
    const data = await chiamaSenzaChiave(settings, { action: 'unlockWithPin', pinHash: String(pinHash || '').trim().toLowerCase(), deviceName });
    if (data.ok && data.secret) return data;
    const err = new Error(data.error || 'PIN errato.');
    err.locked = !!data.locked;
    throw err;
  }

  // Password dimenticata: recoveryInfo, recoverySend, recoveryEnter. Non serve una chiave, ma se c'è si manda:
  // lo script conta gli errori per dispositivo.
  async function recupero(settings, action, dati = {}) {
    const mia = String((settings && settings.bridgeSecret) || '').trim();
    const data = await chiamaSenzaChiave(settings, Object.assign({ action }, isDeviceKey(mia) ? { secret: mia } : {}, dati));
    if (data.ok) return data;
    const vecchio = !!data.badSecret || /chiave segreta|Azione non riconosciuta/i.test(data.error || '');
    const err = new Error(vecchio ? `Lo script Google va aggiornato alla v${BRIDGE_REQUIRED_VERSION}: per ora si può entrare solo con la SECRET_KEY.` : data.error || 'Non riuscito.');
    Object.assign(err, { scriptVecchio: vecchio, locked: !!data.locked, codiceErrato: !!data.codiceErrato, scaduto: !!data.scaduto, senzaPermesso: !!data.senzaPermesso });
    throw err;
  }
  // Di quale indirizzo si parla, senza scriverlo per intero
  const siglaScript = (url) => ((/\/s\/([\w-]+)\/exec/.exec(String(url || '')) || [])[1] || '').slice(-8);
  const deviceStatus = (settings, { pwdAt = '', app = '' } = {}) => callBridge(settings, { action: 'deviceStatus', pwdAt, app, via: siglaScript(settings.bridgeUrl) });
  const setRecovery = (settings, dati) => callBridge(settings, Object.assign({ action: 'setRecovery' }, dati));
  /** Prova un altro indirizzo dello script senza cambiare niente. conosciuto: accetta la chiave di questo dispositivo. */
  async function provaScript(settings, url, dati) {
    const la = Object.assign({}, settings, { bridgeUrl: url });
    const info = await recupero(la, 'recoveryInfo');
    const st = isDeviceKey(settings.bridgeSecret) ? await chiamaSenzaChiave(la, Object.assign({ action: 'deviceStatus', secret: settings.bridgeSecret, via: siglaScript(url) }, dati)) : {};
    return { version: String(info.version || '0'), password: !!info.password, conosciuto: !!st.ok };
  }

  const registerDevice = (settings, deviceName) => callBridge(settings, { action: 'registerDevice', deviceName });
  const renameDevice = (settings, deviceName) => callBridge(settings, { action: 'renameDevice', deviceName });
  const listDevices = (settings) => callBridge(settings, { action: 'listDevices' });
  const revokeDevices = (settings, { ids = [], others = false, cancella = false, authKey }) => callBridge(settings, { action: 'revokeDevices', ids, others, cancella, authKey });
  const setTeamPassword = (settings, { newAuthKey, authKey = '', revokeOthers = false, reset = '' }) => callBridge(settings, Object.assign({ action: 'setTeamPassword', newAuthKey, authKey, revokeOthers }, reset ? { reset } : {})).then((r) => { _bridgeInfoCache = null; return r; }); // da adesso lo script una password ce l'ha

  async function analyzeSpoolWithBridge(settings, imageBase64, model = 'gemini-3.8-flash', extra = {}) {
    const payload = {
      action: 'geminiVision',
      imageBase64: String(imageBase64 || ''),
      model: normalizeGeminiModel(model)
    };
    if (extra && extra.labelCropBase64) payload.labelCropBase64 = String(extra.labelCropBase64);
    if (extra && extra.extraImageBase64) payload.extraImageBase64 = String(extra.extraImageBase64);
    if (extra && extra.inventoryCatalog) payload.inventoryCatalog = String(extra.inventoryCatalog);
    if (extra && extra.colorHint) payload.colorHint = String(extra.colorHint);
    if (extra && Array.isArray(extra.refPhotos) && extra.refPhotos.length > 0) payload.refPhotos = extra.refPhotos;
    if (extra && extra.allowEscalate !== undefined) payload.allowEscalate = !!extra.allowEscalate;
    if (extra && extra.lettura) payload.lettura = true; // dal Bridge 9.4.0: solo lettura dell'etichetta
    return callBridge(settings, payload);
  }

  async function lookupBarcode(settings, code) {
    const clean = String(code || '').replace(/[^0-9A-Za-z-]/g, '').trim();
    if (!clean || clean.length < 6) return { found: false, code: clean };

    // 1) Prefer Google Apps Script Bridge (zero CORS issues, queries OpenProductsFacts + UPCitemdb)
    if (settings && settings.bridgeUrl && settings.bridgeSecret && parseFolderId(settings.driveFolderUrl)) {
      try {
        const res = await callBridge(settings, { action: 'lookupBarcode', code: clean });
        if (res && res.found) return res;
      } catch {
        // fallback below
      }
    }

    // 2) Direct CORS-enabled OpenProductsFacts API fallback (works even without Bridge!)
    try {
      const res = await fetchWithTimeout(
        `https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(clean)}.json`,
        { method: 'GET' },
        9000
      );
      if (res && res.ok) {
        const data = await res.json();
        if (data && data.status === 1 && data.product) {
          const p = data.product;
          const title = String(p.product_name || p.product_name_it || p.product_name_en || p.generic_name || '').trim();
          const brand = String(p.brands || '').split(',')[0].trim();
          if (title || brand) {
            return { ok: true, found: true, source: 'OpenProductsFacts', code: clean, title, brand };
          }
        }
      }
    } catch {
      // offline or not found
    }

    return { ok: true, found: false, code: clean };
  }

  async function checkRemoteMeta(settings, engine = null) {
    const eng = engine || settings.syncEngine || 'bridge';
    const folderId = parseFolderId(settings.driveFolderUrl);
    if (!folderId) return { exists: false, modifiedTime: '' };

    if (eng === 'oauth') {
      const assetDir = await findFileInFolder(folderId, SUB_ASSET, 'application/vnd.google-apps.folder');
      if (!assetDir) return { exists: false, modifiedTime: '' };
      const cat = await findFileInFolder(assetDir.id, CATALOG_FILENAME);
      return { exists: !!cat, modifiedTime: cat ? (cat.modifiedTime || '') : '' };
    }

    const res = await callBridge(settings, { action: 'checkMeta' });
    return { exists: !!res.exists, modifiedTime: res.modifiedTime || '' };
  }

  // ---------- AUTOMATIC DRIVE DELETION ENGINE (Marca/Modello/Progetto + Legacy) ----------
  async function deleteRemoteFiles(settings, engine, filesToDelete = [], deletedPartIds = [], oauthContext = null, { schede = {}, tieni = [], spostati = [] } = {}) {
    if (filesToDelete.length === 0 && deletedPartIds.length === 0) return { trashedCount: 0, success: true };
    const eng = engine || settings.syncEngine || 'bridge';
    const folderId = parseFolderId(settings.driveFolderUrl);

    if (eng === 'oauth') {
      const rootSubs = await listSubfolders(folderId);
      const subMap = {};
      for (const sf of rootSubs) subMap[sf.name] = sf.id;
      const progettiDirObj = rootSubs.find((sf) => sf.name.toLowerCase() === SUB_PROGETTI.toLowerCase());
      const progettiSubs = progettiDirObj ? await listSubfolders(progettiDirObj.id) : [];

      let trashedCount = 0;
      const seenIds = new Set(tieni);
      const inArchivio = window.PVArchivioDrive.conAccesso({ apiFetch, ensureSubfolder, uploadMultipart, folderId, schede, tieni: new Set(tieni), trashDriveFileById, spostati: new Set(spostati.map((x) => x.da)), operatore: settings.operatorName });
      const progettoDi = (nome) => deletedPartIds.map(String).filter((s) => nome === s || nome.startsWith(s + '_')).sort((a, b) => b.length - a.length)[0] || '';
      const dirsToCheckEmpty = new Set();
      const protectedDirs = new Set([
        folderId,
        ...rootSubs.map((sf) => sf.id),
        ...(progettiDirObj ? [progettiDirObj.id] : [])
      ]);

      for (const item of filesToDelete) {
        let ok = false;
        if (item.fileId && !seenIds.has(item.fileId)) {
          try {
            const pRes = await apiFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.fileId)}?fields=parents&supportsAllDrives=true`);
            const pMeta = await pRes.json();
            if (pMeta && Array.isArray(pMeta.parents)) {
              for (const pid of pMeta.parents) dirsToCheckEmpty.add(pid);
            }
          } catch (err) { window.PVRegistro.scrivi('Pulizia Drive', err); }
          ok = await inArchivio.file(item.fileId, progettoDi(item.projectFolder || ''), item.projectFolder);
          if (ok) { seenIds.add(item.fileId); trashedCount++; }
        }
        if (!ok && item.name) {
          const sName = item.subfolder || 'File';
          const candidateDirs = [];
          if (item.brandFolder) {
            const cleanBrandLow = sanitizeBrandFolderName(item.brandFolder).toLowerCase();
            // 1) New structure: /Progetti/[Marca]/[Modello]/[Progetto]
            const bInProj = progettiSubs.find((f) => f.name.toLowerCase() === cleanBrandLow);
            if (bInProj && item.projectFolder) {
              const mName = sanitizeModelFolderName(item.modelFolder);
              const mObj = await findFileInFolder(bInProj.id, mName, 'application/vnd.google-apps.folder');
              if (mObj) {
                const pObj = await findFileInFolder(mObj.id, item.projectFolder, 'application/vnd.google-apps.folder');
                if (pObj) candidateDirs.push(pObj.id);
              }
            }
            // 2) Legacy structure: /[Marca]/[Modello]/[Progetto] or /[Marca]/[Foto|File]
            const bFolder = rootSubs.find((f) => f.name.toLowerCase() === cleanBrandLow);
            if (bFolder) {
              if (item.projectFolder) {
                const mName = sanitizeModelFolderName(item.modelFolder);
                const mObj = await findFileInFolder(bFolder.id, mName, 'application/vnd.google-apps.folder');
                if (mObj) {
                  const pObj = await findFileInFolder(mObj.id, item.projectFolder, 'application/vnd.google-apps.folder');
                  if (pObj) candidateDirs.push(pObj.id);
                }
              }
              const subObj = await findFileInFolder(bFolder.id, sName, 'application/vnd.google-apps.folder');
              if (subObj) candidateDirs.push(subObj.id);
            }
          }
          if (subMap[sName]) candidateDirs.push(subMap[sName]);

          for (const dirId of candidateDirs) {
            const found = await findFileInFolder(dirId, item.name);
            if (found && !seenIds.has(found.id)) {
              if (await inArchivio.file(found.id, progettoDi(item.projectFolder || ''), item.projectFolder)) {
                seenIds.add(found.id);
                dirsToCheckEmpty.add(dirId);
                trashedCount++;
              }
            }
          }
        }
      }

      // Sweep Marca/Modello/Progetto folders + legacy subfolders for deletedPartIds
      if (deletedPartIds.length > 0) {
        const matchesPartId = (nameStr) => deletedPartIds.some((pid) => {
          const s = String(pid);
          return nameStr === s || nameStr.startsWith(s + '_');
        });

        const sweepDirs = [];
        for (const sn of [SUB_FOTO, SUB_FILE, SUB_ASSET]) {
          if (subMap[sn]) sweepDirs.push(subMap[sn]);
        }
        const brandRootsToSweep = [...progettiSubs, ...rootSubs];
        for (const bf of brandRootsToSweep) {
          if ([SUB_FOTO, SUB_FILE, SUB_ASSET, SUB_PROGETTI, 'Progetti eliminati', 'Copie di sicurezza', 'Richieste clienti'].includes(bf.name)) continue;
          try {
            const level2 = await listSubfolders(bf.id);
            for (const mf of level2) {
              if ([SUB_FOTO, SUB_FILE, SUB_ASSET].includes(mf.name)) {
                sweepDirs.push(mf.id);
                continue;
              }
              try {
                const projDirs = await listSubfolders(mf.id);
                for (const pf of projDirs) {
                  if (matchesPartId(pf.name) && !seenIds.has(pf.id)) {
                    if (await inArchivio.cartella(pf.id, progettoDi(pf.name), { nome: pf.name, marca: bf.name, modello: mf.name })) {
                      seenIds.add(pf.id);
                      trashedCount++;
                    }
                  } else {
                    sweepDirs.push(pf.id);
                  }
                }
              } catch (err) { window.PVRegistro.scrivi('Pulizia Drive', err); }
            }
          } catch (err) { window.PVRegistro.scrivi('Pulizia Drive', err); }
        }

        for (const pid of deletedPartIds) {
          const pref = String(pid) + '_';
          for (const dirId of sweepDirs) {
            try {
              const matches = await findFilesByPrefixInFolder(dirId, pref);
              for (const m of matches) {
                if (!seenIds.has(m.id)) {
                  if (await inArchivio.file(m.id, String(pid), '')) {
                    seenIds.add(m.id);
                    trashedCount++;
                  }
                }
              }
            } catch (e) {
              console.warn('Sweep OAuth prefix fallito:', pref, e);
            }
          }
        }
      }
      await inArchivio.fine();
      for (const dId of dirsToCheckEmpty) {
        await trashDriveFolderIfEmpty(dId, protectedDirs);
      }
      return { trashedCount, success: true };
    }

    // Apps Script Bridge batch deletion (with Brand -> Model -> Project support)
    try {
      const res = await callBridge(settings, Object.assign({
        action: 'deleteFiles',
        files: filesToDelete.map((f) => ({
          fileId: f.fileId || f.driveFileId || '',
          brandFolder: f.brandFolder || '',
          modelFolder: f.modelFolder || '',
          projectFolder: f.projectFolder || '',
          subfolder: f.subfolder || 'File',
          name: f.name || '',
          itemId: f.itemId || ''
        })),
        deletedPartIds,
        schede,
        tieni,
        spostati,
        operatore: settings.operatorName || ''
      }, confermaEliminazioni || {}));
      return { trashedCount: res.trashedCount || 0, success: true };
    } catch (err) {
      if (err.tanteEliminazioni || err.wrongPassword || err.revoked) throw err;
      console.warn('deleteFiles su Bridge fallito (aggiorna apps_script_bridge.gs a v3.9):', err);
      return { trashedCount: 0, success: false, error: err.message };
    }
  }

  // ---------- SPEED 1 (FAST LANE): Merge, Auto-Trash Deleted Files, Push Catalog JSON + CSV ----------
  async function collectMediaTasks(mergedParts, mediaMode = 'all') {
    const mode = normalizeSyncMediaMode(mediaMode);
    if (mode === 'none') return { pendingUploads: [], pendingDownloads: [] };

    const pendingUploads = [];
    const pendingDownloads = [];
    const localKeySet = new Set(await PartDB.getAllFileKeys());

    for (const part of mergedParts) {
      if (part.deleted) continue;
      const photosArr = Array.isArray(part.photos) ? part.photos : [];
      const coverObj = photosArr.find((ph) => ph && ph.isCover) || photosArr[0] || null;
      const coverId = coverObj ? coverObj.id : '';

      const groups = [
        { list: photosArr, kind: 'photo' },
        { list: part.attachments || [], kind: 'attachment' },
        { list: part.assets || [], kind: 'asset' }
      ];
      const segs = getProjectPathSegments(part);
      for (const g of groups) {
        for (const ref of g.list) {
          if (!ref || !ref.id) continue;
          const hasLocal = localKeySet.has(ref.id);
          if (hasLocal && !ref.driveFileId) {
            pendingUploads.push({
              partId: part.id,
              brandFolder: segs.brandFolder,
              modelFolder: segs.modelFolder,
              projectFolder: segs.projectFolder,
              ref,
              kind: g.kind
            });
          } else if (!hasLocal && ref.driveFileId) {
            const allowDownload =
              mode === 'all' ||
              (mode === 'photos' && g.kind === 'photo') ||
              (mode === 'cover' && g.kind === 'photo' && (ref.isCover || ref.id === coverId));
            if (allowDownload) {
              pendingDownloads.push({
                partId: part.id,
                brandFolder: ref.driveBrandFolder || segs.brandFolder,
                modelFolder: ref.driveModelFolder || segs.modelFolder,
                projectFolder: ref.driveProjectFolder || segs.projectFolder,
                ref,
                kind: g.kind
              });
            }
          }
        }
      }
    }
    return { pendingUploads, pendingDownloads };
  }

  // Due dispositivi hanno dato lo stesso codice a due pezzi diversi: quello arrivato prima su Drive tiene
  // il codice, quello di questo dispositivo prende il primo libero, con i suoi file e i suoi ordini.
  async function separaOmonime(localParts, remoteParts, localQueue, remoteQueue) {
    const SM = (typeof window !== 'undefined' && window.PVSyncMerge) ? window.PVSyncMerge : null;
    const remote = new Map((remoteParts || []).filter((p) => p && p.id).map((p) => [p.id, p]));
    const doppie = SM ? localParts.filter((p) => SM.schedeDiverse(p, remote.get(p.id))) : [];
    if (!doppie.length) return { parts: localParts, queue: localQueue, renumbered: [] };

    const usati = new Set();
    for (const p of localParts) usati.add(p.id.toUpperCase());
    for (const id of remote.keys()) usati.add(id.toUpperCase());
    for (const j of [...(localQueue || []), ...(remoteQueue || [])]) if (j && j.partId) usati.add(String(j.partId).toUpperCase());
    const ordiniRemoti = new Set((remoteQueue || []).filter((j) => j && j.id).map((j) => j.id));
    const now = new Date().toISOString();
    const renumbered = [];
    const daSalvare = [];
    let parts = localParts;
    let queue = localQueue || [];
    for (const vecchia of doppie) {
      parts = parts.filter((p) => p !== vecchia);
      daSalvare.push(remote.get(vecchia.id));
      parts.push(remote.get(vecchia.id));
      if (vecchia.deleted) continue; // era già eliminata qui: vale quella di Drive

      const nuovoId = SM.codiceLibero(vecchia.id, usati);
      usati.add(nuovoId.toUpperCase());
      const segs = getProjectPathSegments(Object.assign({}, vecchia, { id: nuovoId }));
      const sposta = (x) => (x.driveFileId ? x : Object.assign({}, x, {
        name: String(x.name || '').startsWith(vecchia.id) ? nuovoId + String(x.name).slice(vecchia.id.length) : x.name,
        driveBrandFolder: segs.brandFolder, driveModelFolder: segs.modelFolder, driveProjectFolder: segs.projectFolder
      }));
      const nuova = Object.assign({}, vecchia, { id: nuovoId, updatedAt: now });
      const fileIds = [];
      for (const k of ['photos', 'attachments', 'assets']) {
        nuova[k] = (vecchia[k] || []).map(sposta);
        for (const x of nuova[k]) fileIds.push(x.id);
      }
      const files = Array.from((await PartDB.getFilesBatch(fileIds)).values()).map((f) => Object.assign(sposta(f), { partId: nuovoId }));
      if (files.length) await PartDB.saveFilesBatch(files);
      daSalvare.push(nuova);
      parts.push(nuova);
      queue = queue.map((j) => (j && j.partId === vecchia.id && !ordiniRemoti.has(j.id) ? Object.assign({}, j, { partId: nuovoId, updatedAt: now }) : j));
      renumbered.push({ from: vecchia.id, to: nuovoId, name: vecchia.name || '' });
    }
    await PartDB.savePartsBatch(daSalvare);
    return { parts, queue, renumbered };
  }

  async function syncCatalogFast(settings, localTaxonomy, localFilaments = [], localPrinters = [], localQueue = [], engine = null, pendingDeletions = [], onProgress = () => {}, _retryDepth = 0, _carriedRelabels = [], _carriedRenumbered = []) {
    const eng = engine || settings.syncEngine || 'bridge';
    const folderId = parseFolderId(settings.driveFolderUrl);
    if (!folderId) throw new Error('Incolla un link valido di una cartella Google Drive.');

    let remoteParts = [];
    let remoteTaxonomy = null;
    let remoteFilaments = [];
    let remotePrinters = [];
    let remoteQueue = [];
    let remoteSheetsSpreadsheetId = '';
    let remoteStudioBrand = null;
    let remoteStudioSettings = null;
    let remoteStudioSecurity = null;
    let remoteModifiedTime = '';
    let oauthContext = null;

    if (eng === 'oauth') {
      onProgress('Verifica cartella Asset centrale...', 14);
      const assetDirId = await ensureSubfolder(folderId, SUB_ASSET);
      onProgress('Lettura catalogo remoto...', 32);
      const remoteCatalogMeta = await findFileInFolder(assetDirId, CATALOG_FILENAME);
      if (remoteCatalogMeta) {
        remoteModifiedTime = remoteCatalogMeta.modifiedTime || '';
        const res = await apiFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(remoteCatalogMeta.id)}?alt=media&supportsAllDrives=true`);
        const remoteData = await res.json();
        if (remoteData && Array.isArray(remoteData.parts)) remoteParts = remoteData.parts;
        if (remoteData && remoteData.taxonomy) remoteTaxonomy = remoteData.taxonomy;
        if (remoteData && Array.isArray(remoteData.filaments)) remoteFilaments = remoteData.filaments;
        if (remoteData && Array.isArray(remoteData.printers)) remotePrinters = remoteData.printers;
        if (remoteData && Array.isArray(remoteData.printQueue)) remoteQueue = remoteData.printQueue;
        if (remoteData && remoteData.sheetsSpreadsheetId) remoteSheetsSpreadsheetId = String(remoteData.sheetsSpreadsheetId);
        if (remoteData && remoteData.studioBrand && typeof remoteData.studioBrand === 'object') remoteStudioBrand = remoteData.studioBrand;
        if (remoteData && remoteData.studioSettings && typeof remoteData.studioSettings === 'object') remoteStudioSettings = remoteData.studioSettings;
        if (remoteData && remoteData.studioSecurity && typeof remoteData.studioSecurity === 'object') remoteStudioSecurity = remoteData.studioSecurity;
      }
      oauthContext = { assetDirId, remoteCatalogMeta, brandDirs: {} };
    } else {
      onProgress('Lettura catalogo Drive...', 28);
      const readRes = await callBridge(settings, { action: 'readCatalog' });
      remoteModifiedTime = readRes.modifiedTime || '';
      if (readRes.found && readRes.catalog) {
        if (Array.isArray(readRes.catalog.parts)) remoteParts = readRes.catalog.parts;
        if (readRes.catalog.taxonomy) remoteTaxonomy = readRes.catalog.taxonomy;
        if (Array.isArray(readRes.catalog.filaments)) remoteFilaments = readRes.catalog.filaments;
        if (Array.isArray(readRes.catalog.printers)) remotePrinters = readRes.catalog.printers;
        if (Array.isArray(readRes.catalog.printQueue)) remoteQueue = readRes.catalog.printQueue;
        if (readRes.catalog.sheetsSpreadsheetId) remoteSheetsSpreadsheetId = String(readRes.catalog.sheetsSpreadsheetId);
        if (readRes.catalog.studioBrand && typeof readRes.catalog.studioBrand === 'object') remoteStudioBrand = readRes.catalog.studioBrand;
        if (readRes.catalog.studioSettings && typeof readRes.catalog.studioSettings === 'object') remoteStudioSettings = readRes.catalog.studioSettings;
        if (readRes.catalog.studioSecurity && typeof readRes.catalog.studioSecurity === 'object') remoteStudioSecurity = readRes.catalog.studioSecurity;
      }
    }

    const mergedTaxonomy = remoteTaxonomy
      ? mergeTaxonomies(localTaxonomy, remoteTaxonomy)
      : normalizeTaxonomy(localTaxonomy);

    const separate = await separaOmonime(await PartDB.getAllParts(true), remoteParts, localQueue, remoteQueue);
    const localParts = separate.parts;
    const renumbered = _carriedRenumbered.concat(separate.renumbered);
    localQueue = separate.queue;
    const mergedMap = new Map();
    for (const p of remoteParts) mergedMap.set(p.id, p);

    let uploadedCount = 0;
    let downloadedCount = 0;
    let needsRemoteWrite = false;
    const enrichedIds = new Set();
    const relabelEvents = [];
    const SyncMerge = (typeof window !== 'undefined' && window.PVSyncMerge) ? window.PVSyncMerge : null;

    for (const local of localParts) {
      const remote = mergedMap.get(local.id);
      if (!remote) {
        mergedMap.set(local.id, local);
        uploadedCount++;
        needsRemoteWrite = true;
      } else if (!local.deleted && !remote.deleted && SyncMerge) {
        // v9.3.2: unione per id (revisioni, foto, file 3D, documenti) + tombstone + rinumerazione etichette
        const res = SyncMerge.mergePartRecords(local, remote, { nowMs: Date.now() });
        mergedMap.set(local.id, res.part);
        if (res.relabels && res.relabels.length) relabelEvents.push(...res.relabels);
        if (res.changedVsLocal) {
          enrichedIds.add(local.id);
          downloadedCount++;
        }
        if (res.changedVsRemote) {
          uploadedCount++;
          needsRemoteWrite = true;
        }
      } else {
        const lTime = Date.parse(local.updatedAt || 0) || 0;
        const rTime = Date.parse(remote.updatedAt || 0) || 0;
        const lStockTs = Date.parse(local.stockUpdatedAt || 0) || 0;
        const rStockTs = Date.parse(remote.stockUpdatedAt || 0) || 0;
        if (lTime > rTime) {
          let chosen = local;
          if (!local.deleted && !remote.deleted && rStockTs > lStockTs && remote.stock !== local.stock) {
            chosen = Object.assign({}, local, { stock: remote.stock, stockUpdatedAt: remote.stockUpdatedAt });
            enrichedIds.add(local.id);
          }
          mergedMap.set(local.id, chosen);
          uploadedCount++;
          needsRemoteWrite = true;
        } else if (rTime > lTime) {
          let chosen = remote;
          if (!local.deleted && !remote.deleted && lStockTs > rStockTs && local.stock !== remote.stock) {
            chosen = Object.assign({}, remote, { stock: local.stock, stockUpdatedAt: local.stockUpdatedAt });
            enrichedIds.add(local.id);
            needsRemoteWrite = true;
          }
          mergedMap.set(local.id, chosen);
          downloadedCount++;
        } else {
          // Equal updatedAt: preserve driveFileId & Drive folder metadata from whichever copy already uploaded the file
          const mergedPart = Object.assign({}, local);
          let remoteEnriched = false;
          let localEnriched = false;
          for (const arrKey of ['photos', 'attachments', 'assets']) {
            const locArr = Array.isArray(local[arrKey]) ? local[arrKey] : [];
            const remArr = Array.isArray(remote[arrKey]) ? remote[arrKey] : [];
            if (locArr.length === 0 && remArr.length === 0) continue;
            const remById = new Map(remArr.filter((r) => r && r.id).map((r) => [r.id, r]));
            mergedPart[arrKey] = locArr.map((item) => {
              if (!item || !item.id) return item;
              const remItem = remById.get(item.id);
              if (!remItem) return item;
              if (!item.driveFileId && remItem.driveFileId) {
                localEnriched = true;
                return Object.assign({}, item, {
                  driveFileId: remItem.driveFileId,
                  driveBrandFolder: remItem.driveBrandFolder || item.driveBrandFolder || '',
                  driveModelFolder: remItem.driveModelFolder || item.driveModelFolder || '',
                  driveProjectFolder: remItem.driveProjectFolder || item.driveProjectFolder || ''
                });
              }
              if (item.driveFileId && !remItem.driveFileId) {
                remoteEnriched = true;
              }
              return item;
            });
          }
          mergedMap.set(local.id, mergedPart);
          if (remoteEnriched) needsRemoteWrite = true;
          if (localEnriched) {
            enrichedIds.add(local.id);
            downloadedCount++;
          }
        }
      }
    }

    const localIds = new Set(localParts.map((p) => p.id));
    for (const r of remoteParts) {
      if (!localIds.has(r.id)) downloadedCount++;
    }

    const mergedFilaments = mergeFilaments(localFilaments, remoteFilaments);
    const mergedPrinters = mergeByIdTimestamp(localPrinters, remotePrinters);
    const mergedQueue = mergeOrders(localQueue, remoteQueue);
    if (JSON.stringify(mergedTaxonomy) !== JSON.stringify(remoteTaxonomy || {})) needsRemoteWrite = true;
    const remFil = new Map((remoteFilaments || []).filter((f) => f && f.id).map((f) => [f.id, f]));
    const filConfronto = window.PVMovimenti ? mergedFilaments.map((f) => window.PVMovimenti.perConfronto(f, remFil.get(f.id), 'bobina')) : mergedFilaments;
    const testo = SyncMerge ? SyncMerge.stableStringify : JSON.stringify;
    if (testo(filConfronto) !== testo(remoteFilaments || [])) needsRemoteWrite = true;
    if (JSON.stringify(mergedPrinters) !== JSON.stringify(remotePrinters || [])) needsRemoteWrite = true;
    if (JSON.stringify(mergedQueue) !== JSON.stringify(remoteQueue || [])) needsRemoteWrite = true;
    if ((settings && settings.sheetsSpreadsheetId) && settings.sheetsSpreadsheetId !== remoteSheetsSpreadsheetId) needsRemoteWrite = true;

    // Merge optional shared Studio Logo (data URL <= 160 KB) by timestamp
    const locLogo = (settings && typeof settings.customLogo === 'string' && settings.customLogo.length <= 160000) ? settings.customLogo : '';
    const locLogoTs = Date.parse((settings && settings.customLogoUpdatedAt) || 0) || 0;
    const remLogo = (remoteStudioBrand && typeof remoteStudioBrand.customLogo === 'string' && remoteStudioBrand.customLogo.length <= 160000) ? remoteStudioBrand.customLogo : '';
    const remLogoTs = Date.parse((remoteStudioBrand && remoteStudioBrand.customLogoUpdatedAt) || 0) || 0;
    let mergedStudioBrand = null;
    if (locLogoTs > remLogoTs) {
      mergedStudioBrand = { customLogo: locLogo, customLogoUpdatedAt: settings.customLogoUpdatedAt };
      if (locLogo !== remLogo) needsRemoteWrite = true;
    } else if (remLogoTs > locLogoTs) {
      mergedStudioBrand = { customLogo: remLogo, customLogoUpdatedAt: remoteStudioBrand.customLogoUpdatedAt };
    } else if (locLogo || remLogo) {
      mergedStudioBrand = {
        customLogo: locLogo || remLogo,
        customLogoUpdatedAt: (settings && settings.customLogoUpdatedAt) || (remoteStudioBrand && remoteStudioBrand.customLogoUpdatedAt) || ''
      };
      if (locLogo && !remLogo) needsRemoteWrite = true;
    }

    // Merge shared Team Studio Settings (tariffe, nome studio, formati, regole cliente, modello Gemini)
    const locTeamSet = extractTeamStudioSettings(settings);
    const unite = mergeStudioSettings(locTeamSet, remoteStudioSettings);
    const mergedStudioSettings = unite.blocco;
    if (unite.daQui) needsRemoteWrite = true;

    // Accesso del team: con la password decide lo script Google (v: 2). Il vecchio PIN vale per data.
    const locTeamSec = extractTeamStudioSecurity(settings);
    const locSecTs = Date.parse((locTeamSec && locTeamSec.updatedAt) || 0) || 0;
    const remSecTs = Date.parse((remoteStudioSecurity && remoteStudioSecurity.updatedAt) || 0) || 0;
    let mergedStudioSecurity = null;
    if (remoteStudioSecurity && remoteStudioSecurity.v === 2) {
      mergedStudioSecurity = remoteStudioSecurity;
    } else if (locSecTs > remSecTs) {
      mergedStudioSecurity = locTeamSec;
      needsRemoteWrite = true;
    } else if (remSecTs > locSecTs) {
      mergedStudioSecurity = remoteStudioSecurity;
    } else if (remoteStudioSecurity && remoteStudioSecurity.pinHash) {
      mergedStudioSecurity = remoteStudioSecurity;
    } else if (locTeamSec && locTeamSec.pinHash && locSecTs > 0) {
      mergedStudioSecurity = locTeamSec;
      needsRemoteWrite = true;
    }

    // --- AUTO-CLEANUP: Delete files on Google Drive & local blobs for deleted parts + removed files ---
    const nowMs = Date.now();
    const filesToTrashOnDrive = [];
    const deletedPartIdsToSweep = [];
    const partsCleanedThisRun = [];

    // I file su Drive ancora usati da un progetto vivo non si toccano: cambiando codice a una scheda i cui file
    // stanno solo su Drive, prima finivano nel cestino insieme alla cartella vecchia.
    const tieni = new Set();
    for (const part of mergedMap.values()) {
      if (part.deleted) continue;
      for (const r of [...(part.photos || []), ...(part.attachments || []), ...(part.assets || [])]) if (r.driveFileId) tieni.add(r.driveFileId);
      if (part.giro) { if (part.giro.fotoDrive) tieni.add(part.giro.fotoDrive); if (part.giro.giroDrive) tieni.add(part.giro.giroDrive); }
    }

    for (const d of pendingDeletions || []) {
      if (tieni.has(d.driveFileId || d.fileId)) continue;
      filesToTrashOnDrive.push({
        fileId: d.driveFileId || d.fileId || '',
        brandFolder: d.brandFolder || '',
        modelFolder: d.modelFolder || '',
        projectFolder: d.projectFolder || '',
        subfolder: d.subfolder || getSubfolderForKind(d.kind),
        name: d.name || '',
        itemId: d.itemId || ''
      });
    }

    // Build set of all local file IDs still used by ANY active part (prevents data-loss on part ID rename!)
    const activeFileIds = new Set();
    for (const part of mergedMap.values()) {
      if (part.deleted) continue;
      for (const r of part.photos || []) activeFileIds.add(r.id);
      for (const r of part.attachments || []) activeFileIds.add(r.id);
      for (const r of part.assets || []) activeFileIds.add(r.id);
    }

    const schede = {};
    const spostati = [];
    const localiDaTogliere = [];
    // Lo script lascia spostare i file a un Collaboratore solo quando il catalogo su Drive sa già del codice nuovo
    const saputi = eng === 'bridge' && settings.ruolo === 'collaboratore' ? new Set(remoteParts.filter((p) => p && p.deleted).map((p) => p.id)) : null;
    let ripassare = false;

    let nextUndoExpiryMs = 0;

    for (const part of mergedMap.values()) {
      if (!part.deleted) continue;
      if (part.undoPendingUntil && nowMs < part.undoPendingUntil) {
        if (!nextUndoExpiryMs || part.undoPendingUntil < nextUndoExpiryMs) {
          nextUndoExpiryMs = part.undoPendingUntil;
        }
        continue;
      }

      // Always ensure local binary blobs are removed for finalized deleted parts ONLY if not referenced by an active part
      const allRefs = [
        ...(part.photos || []).map((r) => ({ r, kind: 'photo' })),
        ...(part.attachments || []).map((r) => ({ r, kind: 'attachment' })),
        ...(part.assets || []).map((r) => ({ r, kind: 'asset' }))
      ];

      const batchDelIds = [];
      for (const entry of allRefs) {
        if (!activeFileIds.has(entry.r.id)) batchDelIds.push(entry.r.id);
      }
      if (part.driveCleaned && batchDelIds.length > 0) await PartDB.deleteFilesBatch(batchDelIds);

      if (!part.driveCleaned) {
        const pSegs = getProjectPathSegments(part);
        let nuova = part; // può aver cambiato codice più volte prima di sincronizzare
        for (let giri = 0; nuova && nuova.deleted && giri < 20; giri++) nuova = nuova.movedTo ? mergedMap.get(nuova.movedTo) : null;
        if (nuova && !nuova.deleted) {
          if (saputi && !saputi.has(part.id)) { ripassare = true; continue; }
          const n = getProjectPathSegments(nuova);
          spostati.push({ da: part.id, a: { brandFolder: sanitizeBrandFolderName(n.brandFolder), modelFolder: sanitizeModelFolderName(n.modelFolder), projectFolder: sanitizeFolderSegment(n.projectFolder, nuova.id, 80) } });
        } else {
          // Quello che esiste solo qui (foto appena fatte, sync dei file spenta) sale su Drive prima di sparire
          const pronto = await window.PVArchivioDrive.mettiAlSicuro(settings, eng, part, allRefs, pSegs, { callBridge, ensureProjectFolder, uploadMultipart, folderId, oauthContext });
          if (!pronto) continue;
          schede[part.id] = Object.assign({}, part, { deleted: undefined, driveCleaned: undefined, undoPendingUntil: undefined });
        }
        localiDaTogliere.push(...batchDelIds);
        for (const entry of allRefs) {
          if (tieni.has(entry.r.driveFileId)) continue;
          filesToTrashOnDrive.push({
            fileId: entry.r.driveFileId || '',
            brandFolder: entry.r.driveBrandFolder || pSegs.brandFolder,
            modelFolder: entry.r.driveModelFolder || pSegs.modelFolder,
            projectFolder: entry.r.driveProjectFolder || pSegs.projectFolder,
            subfolder: getSubfolderForKind(entry.kind),
            name: entry.r.name || ''
          });
        }
        // Uno script non aggiornato non sa tenere i file ancora in uso: meglio una cartella vecchia in più
        if (!spostati.some((x) => x.da === part.id) || eng === 'oauth' || (await getBridgeInfo(settings)).archivio) deletedPartIdsToSweep.push(part.id);
        partsCleanedThisRun.push(part);
      }
    }

    let driveDeletedCount = 0;
    let deletionsCleared = false;

    if (filesToTrashOnDrive.length > 0 || deletedPartIdsToSweep.length > 0) {
      onProgress('Pulizia automatica file eliminati su Google Drive...', 58);
      const delRes = await deleteRemoteFiles(
        settings,
        eng,
        filesToTrashOnDrive,
        deletedPartIdsToSweep,
        oauthContext,
        { schede, tieni: [...tieni], spostati }
      );
      if (delRes.success) {
        if (localiDaTogliere.length > 0) await PartDB.deleteFilesBatch(localiDaTogliere);
        driveDeletedCount = delRes.trashedCount || 0;
        deletionsCleared = true;
        for (const part of partsCleanedThisRun) {
          part.driveCleaned = true;
          part.photos = [];
          part.attachments = [];
          part.assets = [];
          delete part.giro;
          delete part.undoPendingUntil;
          needsRemoteWrite = true;
        }
      }
    }

    // Automatic Tombstone Pruning: purge finalized deleted parts older than 6 months (183 days)
    const TOMBSTONE_TTL_MS = (SyncMerge && SyncMerge.TOMBSTONE_RETENTION_MS) || (183 * 24 * 60 * 60 * 1000);
    const prunedPartIds = [];
    for (const [pid, part] of mergedMap.entries()) {
      if (!part || !part.deleted || !part.driveCleaned) continue;
      if (part.undoPendingUntil && nowMs < part.undoPendingUntil) continue;
      const ageMs = nowMs - (Date.parse(part.updatedAt || 0) || 0);
      if (ageMs > TOMBSTONE_TTL_MS) {
        mergedMap.delete(pid);
        prunedPartIds.push(pid);
        needsRemoteWrite = true;
      }
    }
    if (prunedPartIds.length > 0 && typeof PartDB.deletePartsBatch === 'function') {
      await PartDB.deletePartsBatch(prunedPartIds);
    }

    const localPartById = new Map(localParts.map((p) => [p.id, p]));
    const cleanedSet = new Set(partsCleanedThisRun.map((p) => p.id));
    const mergedParts = Array.from(mergedMap.values());
    const partsToPersist = mergedParts.filter((part) => {
      if (cleanedSet.has(part.id) || enrichedIds.has(part.id)) return true;
      const loc = localPartById.get(part.id);
      if (!loc) return true;
      return (Date.parse(part.updatedAt || 0) || 0) > (Date.parse(loc.updatedAt || 0) || 0);
    });
    if (partsToPersist.length > 0) {
      // v9.3.22: se un ricambio e' stato salvato mentre la sync era in corso, si unisce quella
      // versione invece di sovrascriverla con la copia letta all'inizio.
      const freshById = new Map((await PartDB.getAllParts(true)).map((p) => [p.id, p]));
      const stamp = (p) => (p ? `${p.updatedAt || ''}|${p.stockUpdatedAt || ''}|${!!p.deleted}` : '');
      const safeParts = partsToPersist.map((part) => {
        const cur = freshById.get(part.id);
        if (!cur || stamp(cur) === stamp(localPartById.get(part.id))) return part;
        if (!cur.deleted && !part.deleted && SyncMerge) return SyncMerge.mergePartRecords(cur, part, { nowMs }).part;
        return (Date.parse(cur.updatedAt || 0) || 0) >= (Date.parse(part.updatedAt || 0) || 0) ? cur : part;
      });
      await PartDB.savePartsBatch(safeParts);
    }

    const syncedAt = new Date().toISOString();
    let finalModifiedTime = remoteModifiedTime;

    if (needsRemoteWrite || !remoteModifiedTime) {
      onProgress('Salvataggio catalogo su Drive...', 80);
      try {
        finalModifiedTime = await writeCatalogOnly(
          settings, mergedParts, mergedTaxonomy, mergedFilaments, mergedPrinters, mergedQueue,
          eng, oauthContext, syncedAt, remoteModifiedTime, mergedStudioBrand, mergedStudioSettings, mergedStudioSecurity
        );
      } catch (wErr) {
        if (wErr && wErr.conflict && _retryDepth < 1) {
          onProgress('Aggiornamento concorrente rilevato: riallineo catalogo...', 45);
          return syncCatalogFast(settings, mergedTaxonomy, mergedFilaments, mergedPrinters, mergedQueue, eng, pendingDeletions, onProgress, _retryDepth + 1, relabelEvents.concat(_carriedRelabels || []), renumbered);
        }
        throw wErr;
      }
    }

    if (eng === 'oauth') {
      const knownBrands = new Set();
      for (const p of mergedParts) {
        if (p && !p.deleted) knownBrands.add(sanitizeBrandFolderName(p.brand).toLowerCase());
      }
      for (const b of (mergedTaxonomy && mergedTaxonomy.brands) || []) {
        if (b && b.name) knownBrands.add(sanitizeBrandFolderName(b.name).toLowerCase());
      }
      await migrateRootBrandFoldersToProgetti(folderId, knownBrands, oauthContext);
    }

    const syncMediaMode = normalizeSyncMediaMode(settings.syncMedia);
    const mediaTasks = syncMediaMode !== 'none'
      ? await collectMediaTasks(mergedParts, syncMediaMode)
      : { pendingUploads: [], pendingDownloads: [] };

    onProgress('Catalogo sincronizzato!', 100);

    return {
      mode: eng,
      total: mergedParts.filter((p) => !p.deleted).length,
      uploadedCount,
      downloadedCount,
      driveDeletedCount,
      deletionsCleared,
      ripassare,
      nextUndoExpiryMs,
      sheetsSpreadsheetId: remoteSheetsSpreadsheetId || (settings && settings.sheetsSpreadsheetId) || '',
      studioBrand: mergedStudioBrand,
      studioSettings: mergedStudioSettings,
      studioSecurity: mergedStudioSecurity,
      taxonomy: mergedTaxonomy,
      filaments: mergedFilaments,
      printers: mergedPrinters,
      printQueue: mergedQueue,
      syncedAt,
      remoteModifiedTime: finalModifiedTime,
      pendingUploads: mediaTasks.pendingUploads,
      pendingDownloads: mediaTasks.pendingDownloads,
      relabels: relabelEvents.concat(_carriedRelabels || []),
      renumbered,
      oauthContext
    };
  }

  async function writeCatalogOnly(settings, parts, taxonomy, filaments = [], printers = [], printQueue = [], engine = null, oauthContext = null, syncedAt = null, expectedModifiedTime = '', studioBrand = null, studioSettings = null, studioSecurity = null) {
    const eng = engine || settings.syncEngine || 'bridge';
    const folderId = parseFolderId(settings.driveFolderUrl);
    const brandObj = studioBrand || (
      settings && typeof settings.customLogo === 'string' && settings.customLogo.length <= 160000 && (settings.customLogo || settings.customLogoUpdatedAt)
        ? { customLogo: settings.customLogo, customLogoUpdatedAt: settings.customLogoUpdatedAt || '' }
        : null
    );
    const teamSetObj = studioSettings || extractTeamStudioSettings(settings);
    const teamSecObj = studioSecurity || extractTeamStudioSecurity(settings);
    const catalogPayload = {
      schemaVersion: 9,
      app: 'PartVault',
      syncedAt: syncedAt || new Date().toISOString(),
      sheetsSpreadsheetId: (settings && settings.sheetsSpreadsheetId) || '',
      studioBrand: brandObj,
      studioSettings: teamSetObj,
      studioSecurity: teamSecObj,
      taxonomy,
      filaments,
      printers,
      printQueue,
      parts
    };

    if (eng === 'oauth') {
      const assetDirId = (oauthContext && oauthContext.assetDirId)
        ? oauthContext.assetDirId
        : await ensureSubfolder(folderId, SUB_ASSET);
      const remoteCatalogMeta = (oauthContext && oauthContext.remoteCatalogMeta)
        ? oauthContext.remoteCatalogMeta
        : await findFileInFolder(assetDirId, CATALOG_FILENAME);

      const jsonBlob = new Blob([JSON.stringify(catalogPayload)], { type: 'application/json' });
      const resJson = await uploadMultipart({
        fileId: remoteCatalogMeta ? remoteCatalogMeta.id : null,
        folderId: assetDirId,
        name: CATALOG_FILENAME,
        mimeType: 'application/json',
        blob: jsonBlob
      });

      const csvMeta = await findFileInFolder(assetDirId, CSV_FILENAME);
      const csvBlob = new Blob([buildCatalogCsvString(parts)], { type: 'text/csv;charset=utf-8' });
      await uploadMultipart({
        fileId: csvMeta ? csvMeta.id : null,
        folderId: assetDirId,
        name: CSV_FILENAME,
        mimeType: 'text/csv',
        blob: csvBlob
      });
      return resJson.modifiedTime || new Date().toISOString();
    }

    const bridgePayload = {
      action: 'writeCatalog',
      catalog: catalogPayload,
      csvText: buildCatalogCsvString(parts)
    };
    if (expectedModifiedTime) bridgePayload.expectedModifiedTime = expectedModifiedTime;
    if (confermaEliminazioni) Object.assign(bridgePayload, confermaEliminazioni);
    const wRes = await callBridge(settings, bridgePayload);
    return wRes.modifiedTime || new Date().toISOString();
  }

  // ---------- SPEED 2 (HIGH-SPEED PARALLEL BACKGROUND MEDIA QUEUE) ----------
  async function runConcurrentPool(items, concurrency, worker) {
    if (!items || items.length === 0) return;
    let nextIdx = 0;
    const workers = [];
    const limit = Math.min(Math.max(1, concurrency), items.length);
    for (let w = 0; w < limit; w++) {
      workers.push((async () => {
        while (true) {
          const idx = nextIdx++;
          if (idx >= items.length) break;
          await worker(items[idx], idx);
        }
      })());
    }
    await Promise.all(workers);
  }

  async function processMediaQueue(settings, engine, tasks, oauthContext = null, onItemProgress = () => {}) {
    const eng = engine || settings.syncEngine || 'bridge';
    const folderId = parseFolderId(settings.driveFolderUrl);
    const uploads = tasks.pendingUploads || [];
    const downloads = tasks.pendingDownloads || [];
    const total = uploads.length + downloads.length;
    if (total === 0) return { uploaded: 0, downloaded: 0, catalogUpdated: false, remoteModifiedTime: '' };

    const ctx = oauthContext || { brandDirs: {}, inFlightFolders: new Map() };
    if (!ctx.brandDirs) ctx.brandDirs = {};
    if (!ctx.inFlightFolders) ctx.inFlightFolders = new Map();

    let done = 0;
    let uploadedCount = 0;
    let downloadedCount = 0;
    let catalogDirty = false;

    const uploadedFileRecords = [];
    const uploadedRefsByPart = new Map(); // partId -> [{ kind, refId, driveFileId, brandFolder, modelFolder, projectFolder }]
    const downloadedFileRecords = [];

    const recordUploadSuccess = (item, localFile, newDriveId, brandFolder, modelFolder, projectFolder) => {
      localFile.driveFileId = newDriveId;
      localFile.driveBrandFolder = brandFolder;
      localFile.driveModelFolder = modelFolder;
      localFile.driveProjectFolder = projectFolder;
      uploadedFileRecords.push(localFile);

      if (!uploadedRefsByPart.has(item.partId)) uploadedRefsByPart.set(item.partId, []);
      uploadedRefsByPart.get(item.partId).push({
        kind: item.kind,
        refId: item.ref.id,
        driveFileId: newDriveId,
        brandFolder,
        modelFolder,
        projectFolder
      });
      uploadedCount++;
      catalogDirty = true;
    };

    // --- UPLOADS ---
    if (uploads.length > 0) {
      if (eng === 'oauth') {
        // OAuth: 3 parallel multipart uploads with deduplicated folder creation
        await runConcurrentPool(uploads, 3, async (item) => {
          const brandFolder = sanitizeBrandFolderName(item.brandFolder);
          const modelFolder = sanitizeModelFolderName(item.modelFolder);
          const projectFolder = sanitizeFolderSegment(item.projectFolder, item.partId || 'Progetto', 80);
          const localFile = await PartDB.getFile(item.ref.id);
          if (!localFile || !localFile.blob) {
            done++;
            return;
          }
          try {
            const targetDirId = await ensureProjectFolder(folderId, brandFolder, modelFolder, projectFolder, ctx);
            const fileMeta = buildDriveFileMeta(item);
            const existing = await findFileInFolder(targetDirId, item.ref.name);
            let targetFileId = null;
            if (existing) {
              let oldMeta = null;
              try {
                const desc = String(existing.description || '');
                if (desc && desc.charAt(0) === '{') {
                  const parsed = JSON.parse(desc);
                  if (parsed && parsed.pv) oldMeta = parsed;
                }
              } catch { /* descrizione scritta a mano su Drive: non è nostra */ }
              if (!oldMeta || !oldMeta.itemId || String(oldMeta.itemId) === String(fileMeta.itemId || '')) {
                targetFileId = existing.id;
              }
            }
            const up = await uploadMultipart({
              fileId: targetFileId,
              folderId: targetDirId,
              name: item.ref.name,
              mimeType: item.ref.mime || 'application/octet-stream',
              description: JSON.stringify(fileMeta),
              blob: localFile.blob
            });
            if (up && up.id) {
              recordUploadSuccess(item, localFile, up.id, brandFolder, modelFolder, projectFolder);
            }
          } catch (err) {
            console.warn('Upload media OAuth fallito:', item.ref.name, err);
          } finally {
            done++;
            onItemProgress(`Invio ${SUB_PROGETTI}/${brandFolder}/${modelFolder}/${projectFolder}/${item.ref.name} (${done}/${total})`, Math.round((done / total) * 100));
          }
        });
      } else {
        // Bridge: batch smaller files (up to 4 files / 3.5MB raw per HTTP call) + 2 concurrent workers!
        const MAX_BATCH_BYTES = 3.5 * 1024 * 1024;
        const MAX_BATCH_COUNT = 4;
        const batches = [];
        let curBatch = [];
        let curBytes = 0;

        for (const item of uploads) {
          const estSize = (item.ref && item.ref.size) || 0;
          if (estSize > MAX_BATCH_BYTES) {
            if (curBatch.length > 0) { batches.push(curBatch); curBatch = []; curBytes = 0; }
            batches.push([item]);
          } else {
            if (curBatch.length >= MAX_BATCH_COUNT || (curBytes + estSize > MAX_BATCH_BYTES && curBatch.length > 0)) {
              batches.push(curBatch);
              curBatch = [];
              curBytes = 0;
            }
            curBatch.push(item);
            curBytes += estSize;
          }
        }
        if (curBatch.length > 0) batches.push(curBatch);

        let batchSupported = true;

        await runConcurrentPool(batches, 2, async (group) => {
          const prepared = [];
          for (const item of group) {
            const localFile = await PartDB.getFile(item.ref.id);
            if (!localFile || !localFile.blob) { done++; continue; }
            const b64 = await PartDB.blobToBase64(localFile.blob);
            prepared.push({
              item,
              localFile,
              brandFolder: sanitizeBrandFolderName(item.brandFolder),
              modelFolder: sanitizeModelFolderName(item.modelFolder),
              projectFolder: sanitizeFolderSegment(item.projectFolder, item.partId || 'Progetto', 80),
              subfolder: getSubfolderForKind(item.kind),
              b64
            });
          }
          if (prepared.length === 0) return;

          // Try fast uploadFilesBatch when >= 2 files and bridge supports v3.9
          if (batchSupported && prepared.length >= 2) {
            try {
              onItemProgress(`Invio batch (${prepared.length} file)... (${done}/${total})`, Math.round((done / total) * 100));
              const res = await callBridge(settings, {
                action: 'uploadFilesBatch',
                files: prepared.map((p) => ({
                  id: p.item.ref.id,
                  brandFolder: p.brandFolder,
                  modelFolder: p.modelFolder,
                  projectFolder: p.projectFolder,
                  subfolder: p.subfolder,
                  name: p.item.ref.name,
                  mime: p.item.ref.mime || 'application/octet-stream',
                  meta: buildDriveFileMeta(p.item),
                  base64: p.b64
                }))
              });
              const resMap = new Map((res.results || []).map((r) => [r.id, r]));
              for (const p of prepared) {
                const r = resMap.get(p.item.ref.id);
                if (r && r.ok && r.fileId) {
                  recordUploadSuccess(p.item, p.localFile, r.fileId, p.brandFolder, p.modelFolder, p.projectFolder);
                }
                done++;
              }
              onItemProgress(`Batch completato (${done}/${total})`, Math.round((done / total) * 100));
              return;
            } catch (err) {
              if (/non riconosciuta/i.test(String(err.message || ''))) {
                batchSupported = false;
              } else {
                console.warn('uploadFilesBatch fallback a upload singolo:', err);
              }
            }
          }

          // Single upload fallback (or single large file)
          for (const p of prepared) {
            try {
              const up = await callBridge(settings, {
                action: 'uploadFile',
                brandFolder: p.brandFolder,
                modelFolder: p.modelFolder,
                projectFolder: p.projectFolder,
                subfolder: p.subfolder,
                name: p.item.ref.name,
                mime: p.item.ref.mime || 'application/octet-stream',
                meta: buildDriveFileMeta(p.item),
                base64: p.b64
              });
              if (up && up.fileId) {
                recordUploadSuccess(p.item, p.localFile, up.fileId, p.brandFolder, p.modelFolder, p.projectFolder);
              }
            } catch (err) {
              console.warn('Upload media Bridge fallito:', p.item.ref.name, err);
            } finally {
              done++;
              onItemProgress(`Invio ${SUB_PROGETTI}/${p.brandFolder}/${p.modelFolder}/${p.projectFolder}/${p.item.ref.name} (${done}/${total})`, Math.round((done / total) * 100));
            }
          }
        });
      }
    }

    // Persist uploaded file records & updated part refs in single batch transactions!
    if (uploadedFileRecords.length > 0) {
      await PartDB.saveFilesBatch(uploadedFileRecords);
    }
    if (uploadedRefsByPart.size > 0) {
      const partsToUpdate = [];
      for (const [partId, updates] of uploadedRefsByPart.entries()) {
        const latestPart = await PartDB.getPart(partId);
        if (!latestPart || latestPart.deleted) continue;
        let touched = false;
        for (const u of updates) {
          const arrKey = u.kind === 'photo' ? 'photos' : u.kind === 'asset' ? 'assets' : 'attachments';
          const targetRef = (latestPart[arrKey] || []).find((r) => r.id === u.refId);
          if (targetRef) {
            targetRef.driveFileId = u.driveFileId;
            targetRef.driveBrandFolder = u.brandFolder;
            targetRef.driveModelFolder = u.modelFolder;
            targetRef.driveProjectFolder = u.projectFolder;
            touched = true;
          }
        }
        if (touched) partsToUpdate.push(latestPart);
      }
      if (partsToUpdate.length > 0) await PartDB.savePartsBatch(partsToUpdate);
    }

    // --- DOWNLOADS (Concurrent Worker Pool) ---
    if (downloads.length > 0) {
      const dlConcurrency = eng === 'oauth' ? 3 : 2;
      await runConcurrentPool(downloads, dlConcurrency, async (item) => {
        const subfolder = getSubfolderForKind(item.kind);
        const brandFolder = sanitizeBrandFolderName(item.brandFolder);
        const modelFolder = sanitizeModelFolderName(item.modelFolder);
        const projectFolder = sanitizeFolderSegment(item.projectFolder, item.partId || 'Progetto', 80);

        try {
          let blob = null;
          if (eng === 'oauth') {
            const bRes = await apiFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.ref.driveFileId)}?alt=media&supportsAllDrives=true`);
            blob = await bRes.blob();
          } else {
            const dl = await callBridge(settings, {
              action: 'downloadFile',
              brandFolder,
              modelFolder,
              projectFolder,
              subfolder,
              name: item.ref.name,
              fileId: item.ref.driveFileId
            });
            blob = PartDB.base64ToBlob(dl.base64, dl.mime || item.ref.mime);
          }

          if (blob) {
            downloadedFileRecords.push({
              id: item.ref.id,
              partId: item.partId,
              kind: item.kind,
              name: item.ref.name,
              mime: item.ref.mime || blob.type || 'application/octet-stream',
              size: blob.size,
              blob,
              driveFileId: item.ref.driveFileId,
              driveBrandFolder: item.ref.driveBrandFolder || brandFolder,
              driveModelFolder: item.ref.driveModelFolder || modelFolder,
              driveProjectFolder: item.ref.driveProjectFolder || projectFolder,
              createdAt: item.ref.createdAt || new Date().toISOString()
            });
            downloadedCount++;
          }
        } catch (err) {
          console.warn('Download media in coda fallito:', item.ref.name, err);
        } finally {
          done++;
          onItemProgress(`Download ${SUB_PROGETTI}/${brandFolder}/${modelFolder}/${projectFolder}/${item.ref.name} (${done}/${total})`, Math.round((done / total) * 100));
        }
      });

      if (downloadedFileRecords.length > 0) {
        await PartDB.saveFilesBatch(downloadedFileRecords);
      }
    }

    let remoteModifiedTime = '';
    let relabels = [];
    let resynced = false;
    let resyncData = null;
    if (catalogDirty) {
      const freshParts = await PartDB.getAllParts(true);
      const savedTax = await Platform.getStorage('taxonomy_v4', null);
      const savedFil = await Platform.getStorage('filaments_v1', []);
      const savedPrn = await Platform.getStorage('printers_v1', []);
      const savedQ = await Platform.getStorage('printQueue_v1', []);
      const normTax = normalizeTaxonomy(savedTax);
      const filArr = Array.isArray(savedFil) ? savedFil : [];
      const prnArr = Array.isArray(savedPrn) ? savedPrn : [];
      const qArr = Array.isArray(savedQ) ? savedQ : [];
      const expectedMod = (tasks && tasks.remoteModifiedTime) || (settings && settings.lastRemoteModifiedTime) || '';
      try {
        remoteModifiedTime = await writeCatalogOnly(
          settings,
          freshParts,
          normTax,
          filArr,
          prnArr,
          qArr,
          eng,
          ctx,
          null,
          expectedMod
        );
      } catch (wErr) {
        if (wErr && wErr.conflict) {
          const resync = await syncCatalogFast(
            settings,
            normTax,
            filArr,
            prnArr,
            qArr,
            eng,
            [],
            () => {}
          );
          if (resync) {
            remoteModifiedTime = resync.remoteModifiedTime || '';
            if (Array.isArray(resync.relabels)) relabels = resync.relabels;
            resyncData = {
              taxonomy: resync.taxonomy || null,
              filaments: Array.isArray(resync.filaments) ? resync.filaments : null,
              printers: Array.isArray(resync.printers) ? resync.printers : null,
              printQueue: Array.isArray(resync.printQueue) ? resync.printQueue : null,
              renumbered: resync.renumbered || [],
              studioBrand: resync.studioBrand || null,
              studioSettings: resync.studioSettings || null,
              studioSecurity: resync.studioSecurity || null,
              sheetsSpreadsheetId: resync.sheetsSpreadsheetId || ''
            };
            resynced = true;
          }
        } else {
          throw wErr;
        }
      }
    }

    return {
      uploaded: uploadedCount,
      downloaded: downloadedCount,
      catalogUpdated: catalogDirty,
      remoteModifiedTime,
      relabels,
      resynced,
      resyncData
    };
  }

  // ---------- Copie automatiche: file .json nella cartella "Copie di sicurezza" ----------
  const DIR_COPIE = 'Copie di sicurezza';

  function utf8Base64(testo) {
    const b = new TextEncoder().encode(testo);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }

  async function cartellaCopie(settings, crea) {
    const root = parseFolderId(settings.driveFolderUrl);
    const dir = crea ? { id: await ensureSubfolder(root, DIR_COPIE) } : await findFileInFolder(root, DIR_COPIE, 'application/vnd.google-apps.folder');
    if (!dir) return null;
    const sub = crea ? { id: await ensureSubfolder(dir.id, SUB_FILE) } : await findFileInFolder(dir.id, SUB_FILE, 'application/vnd.google-apps.folder');
    return sub ? sub.id : null;
  }

  // [{ fileId, name, size, modifiedTime }], dalla più recente. null = lo script su Drive è troppo vecchio
  async function elencaCopie(settings) {
    if ((settings.syncEngine || 'bridge') === 'oauth') {
      await loadCachedToken();
      const dir = await cartellaCopie(settings, false);
      if (!dir) return [];
      const q = `'${escapeDriveQuery(dir)}' in parents and trashed = false`;
      const res = await apiFetch('https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q) + '&pageSize=100&fields=files(id,name,size,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true');
      return ordinaCopie(((await res.json()).files || []).map((f) => ({ fileId: f.id, name: f.name, size: Number(f.size) || 0, modifiedTime: f.modifiedTime })));
    }
    const info = await getBridgeInfo(settings);
    if (!info || !info.canListFiles) return null;
    const res = await callBridge(settings, { action: 'listProjectFiles', brandFolder: DIR_COPIE, modelFolder: '', projectFolder: '' });
    return ordinaCopie(res.files || []);
  }
  const ordinaCopie = (l) => l.filter((f) => /^PartVault_Copia_.*\.json$/.test(f.name || '')).sort((a, b) => (a.name < b.name ? 1 : -1));

  async function salvaCopia(settings, nome, testo) {
    if ((settings.syncEngine || 'bridge') === 'oauth') {
      await loadCachedToken();
      await uploadMultipart({ folderId: await cartellaCopie(settings, true), name: nome, mimeType: 'application/json', blob: new Blob([testo], { type: 'application/json' }) });
      return;
    }
    await callBridge(settings, { action: 'uploadFile', brandFolder: DIR_COPIE, modelFolder: '', projectFolder: '', subfolder: SUB_FILE, name: nome, mime: 'application/json', base64: utf8Base64(testo) });
  }

  // Legge un file per id, anche se nel frattempo è finito nel cestino di Drive
  async function leggiFileDrive(settings, fileId) {
    return downloadFileBlobOnDemand(settings, {}, { driveFileId: fileId, name: '' });
  }

  async function eliminaCopie(settings, copie) {
    if ((settings.syncEngine || 'bridge') === 'oauth') {
      for (const c of copie) await trashDriveFileById(c.fileId);
      return;
    }
    await callBridge(settings, { action: 'deleteFiles', files: copie.map((c) => ({ fileId: c.fileId })), deletedPartIds: [] });
  }

  async function downloadFileBlobOnDemand(settings, part, ref, kind = 'attachment') {
    if (!ref || !ref.driveFileId) {
      throw new Error('Questo file 3D non è ancora stato sincronizzato su Google Drive.');
    }
    if (!isConfigured(settings)) {
      throw new Error('Google Drive non è configurato nelle Impostazioni.');
    }
    const eng = settings.syncEngine || 'bridge';
    if (eng === 'oauth') {
      await loadCachedToken();
      const bRes = await apiFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(ref.driveFileId)}?alt=media&supportsAllDrives=true`
      );
      return await bRes.blob();
    }
    const segs = part ? getProjectPathSegments(part) : { brandFolder: 'Generico', modelFolder: '', projectFolder: 'Progetto' };
    const brandFolder = sanitizeBrandFolderName(ref.driveBrandFolder || segs.brandFolder);
    const modelFolder = sanitizeModelFolderName(ref.driveModelFolder !== undefined ? ref.driveModelFolder : segs.modelFolder);
    const projectFolder = sanitizeFolderSegment(ref.driveProjectFolder || segs.projectFolder, (part && part.id) || 'Progetto', 80);
    const subfolder = getSubfolderForKind(kind);
    const dl = await callBridge(settings, {
      action: 'downloadFile',
      brandFolder,
      modelFolder,
      projectFolder,
      subfolder,
      name: ref.name || '',
      fileId: ref.driveFileId
    });
    if (!dl || !dl.base64) {
      throw new Error('Risposta vuota da Google Drive durante il caricamento del file 3D.');
    }
    return PartDB.base64ToBlob(dl.base64, dl.mime || ref.mime || 'application/octet-stream');
  }

  return {
    SUB_FOTO,
    SUB_FILE,
    SUB_ASSET,
    SUB_PROGETTI,
    APPS_SCRIPT_TEMPLATE,
    buildAppsScriptForSettings,
    codiceBreve,
    extractTeamStudioSettings,
    mergeStudioSettings,
    normalizeGeminiModel,
    toccaComuni,
    generateReadableCode,
    normalizeTaxonomy,
    mergeTaxonomies,
    makePublicPartId,
    buildPublicCatalogUrl,
    generateCatalogConfigSource,
    encodeTeamInvite,
    decodeTeamInvite,
    generateTeamConfigSource,
    parseFolderId,
    sanitizeFolderSegment,
    sanitizeBrandFolderName,
    sanitizeModelFolderName,
    buildProjectFolderName,
    getProjectPathSegments,
    mergeByIdTimestamp,
    mergeFilaments,
    mergeOrders,
    buildCatalogCsvString,
    buildFilamentsCsvString,
    getSubfolderForKind,
    isConfigured,
    isOAuthConnected,
    hasSheetsScope,
    loadCachedToken,
    connectOAuth,
    disconnectOAuth,
    apiFetch,
    findFileInFolder,
    hasBridgeConfigured,
    testBridge,
    getBridgeInfo,
    describeBridgeInfo,
    compareVersions,
    BRIDGE_REQUIRED_VERSION,
    listProjectFiles,
    collectRebuildSources,
    isDeviceKey,
    recupero,
    deviceStatus,
    setRecovery,
    provaScript,
    siglaScript,
    signIn,
    unlockWithPin,
    registerDevice,
    renameDevice,
    listDevices,
    callBridge,
    confermaTanteEliminazioni,
    ensureSubfolder,
    listSubfolders,
    uploadMultipart,
    SUB_ELIMINATI: 'Progetti eliminati',
    revokeDevices,
    setTeamPassword,
    analyzeSpoolWithBridge,
    lookupBarcode,
    checkRemoteMeta,
    deleteRemoteFiles,
    normalizeSyncMediaMode,
    resetLocalDriveFileLinks,
    syncCatalogFast,
    processMediaQueue,
    downloadFileBlobOnDemand,
    elencaCopie,
    salvaCopia,
    leggiFileDrive,
    eliminaCopie
  };
})();
