// =========================================================================
// PartVault v9.8.0: Google Apps Script Bridge (password del team e una chiave per ogni dispositivo)
// =========================================================================
// STRUTTURA SU GOOGLE DRIVE:
//   [Cartella Root]/
//     ├── Asset/                                       -> partvault_catalog.json, catalogo_partvault.csv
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
// 3. Imposta la tua chiave segreta personale qui sotto in SECRET_KEY.
// 4. Clicca "Esegui il deployment" -> "Gestisci deployment" -> Modifica (matita)
//    -> Versione: "Nuova versione" -> "Esegui il deployment"
//    (oppure "Nuovo deployment": App web | Esegui come: Me | Accesso: Chiunque).
// 5. Verifica URL Web App + SECRET_KEY in PartVault -> Impostazioni.
//
// PASSWORD DIMENTICATA: scegli "azzeraPasswordTeam" nel menu in alto e premi Esegui, poi crea
// la password nuova da un dispositivo gia collegato (oppure entra con la SECRET_KEY).
// =========================================================================

var SECRET_KEY = 'CAMBIA_QUESTA_CHIAVE_SEGRETA';

// SICUREZZA (v9.3.4 — Folder Pinning obbligatorio per l'accesso con password e la Vetrina):
// Incolla qui l'ID della tua cartella Google Drive PartVault (oppure impostalo in
// Proprieta script -> ALLOWED_FOLDER_ID). Se copi lo script da Impostazioni -> Sync,
// questo campo viene precompilato automaticamente. Se lasciato vuoto, il Bridge si
// vincolera automaticamente al primo Sync autenticato con SECRET_KEY (PINNED_FOLDER_ID).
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

function getPublicCatalogToken_() {
  try {
    var propTok = PropertiesService.getScriptProperties().getProperty('PUBLIC_CATALOG_TOKEN');
    if (propTok && String(propTok).trim()) return String(propTok).trim();
  } catch (e) {}
  var t = String(PUBLIC_CATALOG_TOKEN || '').trim();
  if (!t || t === 'CAMBIA_TOKEN_VETRINA') return '';
  return t;
}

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
  try {
    var propId = PropertiesService.getScriptProperties().getProperty('ALLOWED_FOLDER_ID');
    var cleanProp = cleanFolderId_(propId);
    if (cleanProp) return cleanProp;
  } catch (e) {}
  return cleanFolderId_(ALLOWED_FOLDER_ID);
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
var MAX_DEVICES_ = 60;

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

// Da chiamare dentro withScriptLock. bucket: tentativi contati a parte per ogni dispositivo gia
// collegato, cosi chi prova da fuori non blocca chi lavora.
function checkTeamPassword_(authKey, bucket) {
  var pwd = getTeamPassword_();
  if (!pwd) return { ok: false, noTeamPassword: true, error: 'Il team non ha ancora una password.' };
  if (!isAuthKey_(authKey)) return { ok: false, wrongPassword: true, error: 'Password mancante.' };
  var rlKey = 'pv_pwd_fail_' + String(bucket || 'nuovi').slice(0, 64);
  var fail = readPinFailState_(rlKey);
  var now = Date.now();
  if (fail.until && now < fail.until) {
    var min = Math.max(1, Math.ceil((fail.until - now) / 60000));
    return { ok: false, locked: true, error: 'Troppi tentativi. Riprova tra ' + min + (min === 1 ? ' minuto.' : ' minuti.') };
  }
  if (fail.until && now >= fail.until) fail = { count: 0, until: 0 };
  if (!constTimeEq_(sha256Hex_(pwd.p + ':' + authKey), pwd.h)) {
    var n = (Number(fail.count) || 0) + 1;
    writePinFailState_(rlKey, { count: n, until: n >= 8 ? now + 15 * 60 * 1000 : 0 });
    if (n >= 8) return { ok: false, locked: true, error: 'Troppi tentativi. Riprova tra 15 minuti.' };
    return { ok: false, wrongPassword: true, error: 'Password errata.' };
  }
  if (fail.count) clearPinFailState_(rlKey);
  return { ok: true, at: pwd.at };
}

function listDevices_() {
  var all = PropertiesService.getScriptProperties().getProperties();
  var out = [];
  for (var k in all) {
    if (k.indexOf(DEVICE_PROP_) !== 0) continue;
    try {
      var d = JSON.parse(all[k]);
      out.push({ id: k.slice(DEVICE_PROP_.length), name: d.n || 'Dispositivo', createdAt: d.c || '', lastSeenAt: d.s || d.c || '' });
    } catch (e) {}
  }
  out.sort(function(a, b) { return a.lastSeenAt < b.lastSeenAt ? 1 : -1; });
  return out;
}

function issueDevice_(name) {
  var props = PropertiesService.getScriptProperties();
  var list = listDevices_();
  // Oltre il limite esce quello che non si vede da piu tempo
  for (var i = MAX_DEVICES_ - 1; i < list.length; i++) props.deleteProperty(DEVICE_PROP_ + list[i].id);
  var id = randomHex_().slice(0, 12);
  var key = randomHex_();
  var now = new Date().toISOString();
  props.setProperty(DEVICE_PROP_ + id, JSON.stringify({ h: sha256Hex_(key), n: cleanDeviceName_(name), c: now, s: now }));
  return { id: id, secret: DEVICE_KEY_PREFIX_ + id + '.' + key };
}

// Chi sta chiamando: { master: true } con la SECRET_KEY, { id: ... } con la chiave di un dispositivo.
function authCaller_(secret) {
  var s = String(secret || '');
  if (!s) return null;
  if (s.indexOf(DEVICE_KEY_PREFIX_) !== 0) return constTimeEq_(s, String(SECRET_KEY)) ? { master: true, id: '' } : null;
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
    return { master: false, id: m[1] };
  } catch (e) { return null; }
}

// Da eseguire a mano dall'editor di Apps Script se la password e andata persa.
function azzeraPasswordTeam() {
  PropertiesService.getScriptProperties().deleteProperty(TEAM_PWD_PROP_);
  clearPinFailState_('pv_pwd_fail_nuovi');
}

// Da eseguire a mano: toglie l'accesso a tutti i dispositivi. Per rientrare serve la password.
function scollegaTuttiIDispositivi() {
  var props = PropertiesService.getScriptProperties();
  listDevices_().forEach(function(d) { props.deleteProperty(DEVICE_PROP_ + d.id); });
}

function getPubCacheKeys_(folderId) {
  var clean = String(folderId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return {
    meta: 'pv_pub_v3_meta_' + clean,
    chunkPrefix: 'pv_pub_v3_c_' + clean + '_',
    logo: 'pv_pub_logo_v3_' + clean,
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

function buildSanitizedPublicPayload_(rawCat, modifiedTime) {
  var ss = (rawCat && rawCat.studioSettings && typeof rawCat.studioSettings === 'object') ? rawCat.studioSettings : {};
  var sb = (rawCat && rawCat.studioBrand && typeof rawCat.studioBrand === 'object') ? rawCat.studioBrand : {};
  var hideWip = ss.hideWipInClientMode !== false;
  var parts = (rawCat && Array.isArray(rawCat.parts)) ? rawCat.parts : [];
  var publicItems = [];
  var allowedPhotoIds = {};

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
    var availableNow = (p.stock !== '' && p.stock !== null && p.stock !== undefined && !isNaN(stockVal) && stockVal > 0);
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
      photos: pubPhotos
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
      items: publicItems
    }
  };
}

function getGeminiApiKey_() {
  try {
    var propKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
    if (propKey && String(propKey).trim()) return String(propKey).trim();
  } catch (e) {}
  var k = String(GEMINI_API_KEY || '').trim();
  if (!k || k === 'INSERISCI_CHIAVE_GEMINI') return '';
  return k;
}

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

var BRIDGE_VERSION = '9.8.0';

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
    if (!SECRET_KEY || SECRET_KEY === 'CAMBIA_QUESTA_CHIAVE_SEGRETA') {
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
        var siKey = (siCaller && siCaller.id) ? String(req.secret) : issueDevice_(req.deviceName).secret;
        return jsonOut({ ok: true, secret: siKey, passwordAt: siRes.at });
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
    if (action === 'readPublicCatalog' || action === 'downloadPublicPhoto' || action === 'downloadPublicPhotosBatch') {
      var pubToken = getPublicCatalogToken_();
      if (!pubToken) {
        return jsonOut({ ok: false, error: 'Vetrina pubblica non attivata (imposta PUBLIC_CATALOG_TOKEN nello script Bridge).' });
      }
      if (!req.publicToken || !constTimeEq_(String(req.publicToken).trim(), pubToken)) {
        return jsonOut({ ok: false, error: 'Token vetrina non valido.' });
      }
      var pubFolderClean = cleanFolderId_(req.folderId);
      if (!pubFolderClean) {
        return jsonOut({ ok: false, error: 'ID cartella Google Drive mancante o non valido.' });
      }
      var pubAllowedId = getPinnedFolderId_();
      if (pubAllowedId && !constTimeEq_(pubFolderClean, pubAllowedId)) {
        return jsonOut({ ok: false, error: 'Cartella vetrina non autorizzata per questo Bridge.' });
      }

      var pubRes = loadPublicCatalogCached_(pubFolderClean);
      if (!pubRes.ok) {
        return jsonOut({ ok: false, error: pubRes.error || 'Catalogo non ancora pubblicato.' });
      }

      if (action === 'readPublicCatalog') {
        var outPayload = pubRes.payload;
        outPayload.fromCache = !!pubRes.cached;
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

    var caller = authCaller_(req.secret);
    if (!caller) {
      if (String(req.secret || '').indexOf(DEVICE_KEY_PREFIX_) === 0) {
        return jsonOut({ ok: false, revoked: true, error: 'Questo dispositivo è stato scollegato dal team. Per rientrare serve la password.' });
      }
      return jsonOut({ ok: false, badSecret: true, error: 'Chiave segreta non valida.' });
    }
    var authFolderClean = cleanFolderId_(req.folderId);
    if (!authFolderClean) {
      return jsonOut({ ok: false, error: 'ID cartella Google Drive mancante o non valido.' });
    }
    var explicitAllowedId = getConfiguredAllowedFolderId_();
    if (explicitAllowedId && !constTimeEq_(authFolderClean, explicitAllowedId)) {
      return jsonOut({ ok: false, error: 'Cartella Google Drive non autorizzata (ALLOWED_FOLDER_ID).' });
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
        capabilities: ['listProjectFiles', 'fileMeta', 'uploadFilesBatch', 'folderPinning', 'pathConfinement', 'geminiVisionV2', 'geminiVisionV3', 'geminiVisionHighRes', 'geminiLettura', 'deviceKeys'],
        folderPinned: !!getPinnedFolderId_(),
        geminiEnabled: !!getGeminiApiKey_(),
        publicCatalogEnabled: !!getPublicCatalogToken_(),
        pinUnlockEnabled: !!ALLOW_PASSWORD_SIGNIN,
        teamPasswordSet: !!getTeamPassword_(),
        passwordAt: (getTeamPassword_() || {}).at || '',
        deviceId: caller.id
      });
    }

    // Un dispositivo configurato con la SECRET_KEY riceve una chiave sua e smette di usarla
    if (action === 'registerDevice') {
      if (!caller.master) return jsonOut({ ok: true, secret: String(req.secret), deviceId: caller.id });
      return withScriptLock(function() {
        var reg = issueDevice_(req.deviceName);
        return jsonOut({ ok: true, secret: reg.secret, deviceId: reg.id });
      });
    }

    if (action === 'listDevices') {
      return jsonOut({ ok: true, devices: listDevices_(), currentId: caller.id });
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
    if (action === 'revokeDevices') {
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
          PropertiesService.getScriptProperties().deleteProperty(DEVICE_PROP_ + d.id);
          rvCount++;
        });
        return jsonOut({ ok: true, revoked: rvCount });
      });
    }

    if (action === 'setTeamPassword') {
      return withScriptLock(function() {
        if (!isAuthKey_(req.newAuthKey)) return jsonOut({ ok: false, error: 'Password nuova mancante.' });
        if (getTeamPassword_() && !caller.master) {
          var spRes = checkTeamPassword_(req.authKey, caller.id);
          if (!spRes.ok) return jsonOut(spRes);
        }
        var spRec = saveTeamPassword_(String(req.newAuthKey));
        updateCatalogSecurity_(root, dirCache, spRec);
        var spCount = 0;
        if (req.revokeOthers) {
          listDevices_().forEach(function(d) {
            if (d.id === caller.id) return;
            PropertiesService.getScriptProperties().deleteProperty(DEVICE_PROP_ + d.id);
            spCount++;
          });
        }
        return jsonOut({ ok: true, passwordAt: spRec.at, revoked: spCount });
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
      if (!f0) return jsonOut({ ok: true, exists: false, modifiedTime: '' });
      return jsonOut({
        ok: true,
        exists: true,
        modifiedTime: f0.getLastUpdated().toISOString()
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
        catalog: parsedCat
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
        return jsonOut({
          ok: true,
          modifiedTime: targetFile.getLastUpdated().toISOString()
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
        try { old.setTrashed(true); } catch (trashErr) {}
      }
      return jsonOut({ ok: true, fileId: created.getId(), url: created.getUrl() });
    }

    if (action === 'uploadFilesBatch') {
      var batch = Array.isArray(req.files) ? req.files : [];
      var results = [];
      for (var bi = 0; bi < batch.length; bi++) {
        var item = batch[bi];
        try {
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
            try { bOld.setTrashed(true); } catch (bTrashErr) {}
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
      return withScriptLock(function() {
      var items = Array.isArray(req.files) ? req.files : [];
      var trashedCount = 0;
      var dirsToCheckEmpty = [];

      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var trashed = false;
        if (it.fileId) {
          try {
            var byId = DriveApp.getFileById(it.fileId);
            if (byId && !byId.isTrashed() && isFileInsideRoot_(byId, rootId, folderInsideCache)) {
              var parents = byId.getParents();
              while (parents.hasNext()) dirsToCheckEmpty.push(parents.next());
              byId.setTrashed(true);
              trashed = true;
              trashedCount++;
            }
          } catch (errId) {
            // fallback by name below
          }
        }
        if (!trashed && it.name) {
          var dirs = [];
          if (it.projectFolder) {
            var pj = resolveProjectFolder(root, it.brandFolder || '', it.modelFolder || '', it.projectFolder, '', false, dirCache, false);
            if (pj) dirs.push(pj);
            var pjLeg = resolveProjectFolder(root, it.brandFolder || '', it.modelFolder || '', it.projectFolder, '', false, dirCache, true);
            if (pjLeg) dirs.push(pjLeg);
          }
          if (it.brandFolder) {
            var lb = resolveProjectFolder(root, it.brandFolder, '', '', it.subfolder || 'File', false, dirCache, true);
            if (lb) dirs.push(lb);
          }
          var lr = findSubfolder(root, it.subfolder || 'File', dirCache);
          if (lr) dirs.push(lr);

          for (var d = 0; d < dirs.length; d++) {
            var fIt = dirs[d].getFilesByName(it.name);
            while (fIt.hasNext()) {
              var candidate = fIt.next();
              // v9.3.2: mai cestinare per nome un file che appartiene a un altro elemento PartVault
              if (it.itemId) {
                var cMeta = readFileMeta_(candidate);
                if (cMeta && cMeta.itemId && String(cMeta.itemId) !== String(it.itemId)) continue;
              }
              if (!candidate.isTrashed()) {
                candidate.setTrashed(true);
                trashedCount++;
                dirsToCheckEmpty.push(dirs[d]);
              }
            }
          }
        }
      }

      var partIds = Array.isArray(req.deletedPartIds) ? req.deletedPartIds : [];
      if (partIds.length > 0) {
        var matchesPartId = function(nameStr) {
          for (var p = 0; p < partIds.length; p++) {
            var pid = String(partIds[p]);
            if (nameStr === pid || nameStr.indexOf(pid + '_') === 0) return true;
          }
          return false;
        };

        var sweepFilesInFolder = function(folderObj) {
          if (!folderObj) return;
          var allFiles = folderObj.getFiles();
          while (allFiles.hasNext()) {
            var cur = allFiles.next();
            var curName = cur.getName();
            if (curName === 'partvault_catalog.json' || curName === 'catalogo_partvault.csv') continue;
            if (matchesPartId(curName) && !cur.isTrashed()) {
              cur.setTrashed(true);
              trashedCount++;
            }
          }
        };

        var sweepBrandContainer = function(containerFolder) {
          if (!containerFolder) return;
          var brandFolders = containerFolder.getFolders();
          while (brandFolders.hasNext()) {
            var bf = brandFolders.next();
            var bfName = bf.getName();
            if (bfName === 'Foto' || bfName === 'File' || bfName === 'Asset' || bfName === 'Progetti') continue;

            var level2 = bf.getFolders();
            while (level2.hasNext()) {
              var mf = level2.next();
              var mfName = mf.getName();
              if (mfName === 'Foto' || mfName === 'File' || mfName === 'Asset') {
                sweepFilesInFolder(mf);
                continue;
              }
              var projFolders = mf.getFolders();
              while (projFolders.hasNext()) {
                var pf = projFolders.next();
                var pfName = pf.getName();
                if (matchesPartId(pfName) && !pf.isTrashed()) {
                  pf.setTrashed(true);
                  trashedCount++;
                } else {
                  sweepFilesInFolder(pf);
                  dirsToCheckEmpty.push(pf);
                }
              }
            }
          }
        };

        var subNames = ['Foto', 'File', 'Asset'];
        for (var s = 0; s < subNames.length; s++) {
          sweepFilesInFolder(findSubfolder(root, subNames[s], dirCache));
        }

        // Sweep new /Progetti/[Marca]/[Modello]/[Progetto] + legacy /[Marca]/[Modello]/[Progetto]
        sweepBrandContainer(findSubfolder(root, 'Progetti', dirCache));
        sweepBrandContainer(root);
      }

      for (var c = 0; c < dirsToCheckEmpty.length; c++) {
        trashFolderIfEmpty(dirsToCheckEmpty[c], rootId);
      }

      return jsonOut({ ok: true, trashedCount: trashedCount });
      });
    }

    return jsonOut({ ok: false, error: 'Azione non riconosciuta: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
