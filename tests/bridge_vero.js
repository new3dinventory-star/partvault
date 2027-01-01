'use strict';
/*
 * Esegue apps_script_bridge.gs così com'è, con i servizi di Google simulati (Drive, proprietà, lucchetto).
 * Serve a provare lo script vero e non una sua imitazione.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const CARTELLA = '1PvE2eFakeFolderId_abcdefghijk';
const SECRET = 'chiave-dello-script';

// drive: un altro bridge con cui condividere la cartella (un secondo progetto Apps Script dello stesso account)
function creaBridge({ vincolata = true, codice = null, drive = null, secret = SECRET } = {}) {
  const props = new Map();
  const cache = new Map();
  let n = drive ? 100000 : 0;
  let orologio = Date.now();
  const files = drive ? drive.files : new Map();
  const posta = [];
  const stato = { giu: false, senzaEmail: false };

  const iter = (l) => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const creaFile = (dir, name, content, mime) => {
    const f = {
      id: 'file_' + (++n), name, content: Buffer.isBuffer(content) ? content : String(content), mime: mime || 'text/plain', at: ++orologio, trashed: false, dir, desc: '',
      getId: () => f.id, getName: () => f.name, setName: (x) => { f.name = x; return f; }, getMimeType: () => f.mime, isTrashed: () => f.trashed,
      setTrashed: (v) => { f.trashed = v; }, getLastUpdated: () => new Date(f.at), getDateCreated: () => new Date(f.at), getSize: () => f.content.length,
      getBlob: () => ({ getDataAsString: () => String(f.content), getBytes: () => (Buffer.isBuffer(f.content) ? f.content : Buffer.from(f.content)), getContentType: () => f.mime }),
      setContent: (x) => { f.content = String(x); f.at = ++orologio; return f; }, getDescription: () => f.desc, setDescription: (x) => { f.desc = x; }, getParents: () => iter([f.dir]),
      getUrl: () => 'https://drive.google.com/file/d/' + f.id, moveTo: (x) => { f.dir.files.splice(f.dir.files.indexOf(f), 1); x.files.push(f); f.dir = x; return f; }
    };
    dir.files.push(f);
    files.set(f.id, f);
    return f;
  };
  const creaCartella = (name, padre, id) => {
    const d = {
      id: id || 'dir_' + (++n), name, files: [], dirs: [], trashed: false, desc: '', padre, nata: new Date(++orologio),
      getId: () => d.id, getName: () => d.name, setName: (x) => { d.name = x; return d; }, getDescription: () => d.desc, setDescription: (x) => { d.desc = x; return d; },
      getUrl: () => 'https://drive.google.com/drive/folders/' + d.id, getDateCreated: () => d.nata,
      moveTo: (x) => { d.padre.dirs.splice(d.padre.dirs.indexOf(d), 1); x.dirs.push(d); d.padre = x; return d; }, isTrashed: () => d.trashed, setTrashed: (v) => { d.trashed = v; },
      getFolders: () => iter(d.dirs.filter((x) => !x.trashed)), getFiles: () => iter(d.files.filter((x) => !x.trashed)),
      getFoldersByName: (x) => iter(d.dirs.filter((y) => y.name === x && !y.trashed)), getFilesByName: (x) => iter(d.files.filter((y) => y.name === x && !y.trashed)),
      createFolder: (x) => { const c = creaCartella(x, d); d.dirs.push(c); return c; },
      createFile: (a, b, c) => (typeof a === 'string' ? creaFile(d, a, b, c) : creaFile(d, a.nome, a.dati, a.mime)), getParents: () => iter(d.padre ? [d.padre] : [])
    };
    return d;
  };
  const root = drive ? drive.root : creaCartella('PartVault', null, CARTELLA);

  const ctx = vm.createContext({
    console,
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ testo: t, setMimeType() { return this; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => { if (String(v).length > 9216) throw new Error('Proprietà troppo grande'); props.set(k, String(v)); },
      deleteProperty: (k) => { props.delete(k); }, getProperties: () => Object.fromEntries(props)
    }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) || null, put: (k, v) => { cache.set(k, v); }, remove: (k) => { cache.delete(k); }, removeAll: (l) => l.forEach((k) => cache.delete(k)), putAll: (o) => Object.entries(o).forEach(([k, v]) => cache.set(k, v)), getAll: () => ({}) }) },
    DriveApp: { getFolderById: (id) => { if (id !== CARTELLA) throw new Error('Cartella non trovata'); return root; }, getFileById: (id) => { if (!files.has(id)) throw new Error('File non trovato'); return files.get(id); } },
    MailApp: {
      getRemainingDailyQuota: () => stato.quota ?? 100,
      sendEmail: (m) => { if (stato.senzaEmail) throw new Error('You do not have permission to call MailApp.sendEmail'); posta.push(m); }
    },
    Session: { getScriptTimeZone: () => 'Europe/Rome' },
    MimeType: { PLAIN_TEXT: 'text/plain', CSV: 'text/csv' },
    UrlFetchApp: { fetch: () => { throw new Error('Rete non disponibile nel test'); } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }, getUuid: () => crypto.randomUUID(),
      formatDate: (d) => new Date(d).toISOString().slice(0, 16).replace('T', ' ').replace(':', '.'),
      computeDigest: (_, t) => [...crypto.createHash('sha256').update(String(t), 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)), // byte con segno, come Apps Script
      base64Encode: (b) => Buffer.from(b).toString('base64'), base64Decode: (s) => [...Buffer.from(s, 'base64')], newBlob: (b, mime, nome) => ({ nome, mime, dati: Buffer.from(b) })
    }
  });
  // L'orologio dello script si può mandare avanti
  vm.runInContext('var __sposta = 0; (function (D) { Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + __sposta); } static now() { return D.now() + __sposta; } }; })(Date);', ctx);
  let src = codice || fs.readFileSync(path.join(__dirname, '..', 'apps_script_bridge.gs'), 'utf8');
  src = src.replace('CAMBIA_QUESTA_CHIAVE_SEGRETA\';\n', secret + '\';\n');
  if (vincolata) src = src.replace("var ALLOWED_FOLDER_ID = '';", `var ALLOWED_FOLDER_ID = '${CARTELLA}';`);
  vm.runInContext(src, ctx);

  const log = [];
  const chiama = (req) => {
    const r = Object.assign({ folderId: CARTELLA }, req);
    log.push(r);
    return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(r) } }).testo);
  };
  return {
    posta, files,
    avanti: (minuti) => vm.runInContext(`__sposta += ${minuti * 60000}`, ctx),
    // fa sembrare creati mesi fa i file con quel nome
    invecchia: (rx, mesi) => files.forEach((f) => { if (rx.test(f.name)) f.at -= mesi * 31 * 864e5; }),
    chiama, props, cache, root,
    // tutti i file vivi: "Progetti/Panatta/Monolith/PAN-1_Boccola/foto.jpg"
    percorsi: () => { const out = []; const giu = (d, su) => { d.files.filter((f) => !f.trashed).forEach((f) => out.push(su + f.name)); d.dirs.filter((x) => !x.trashed).forEach((x) => giu(x, su + x.name + '/')); }; giu(root, ''); return out.sort(); },
    cestino: () => [...files.values()].filter((f) => f.trashed).map((f) => f.name), log, stato, SECRET, CARTELLA,
    esegui: (nome) => vm.runInContext(nome + '()', ctx),
    cambiaSecret: (s) => vm.runInContext(`SECRET_KEY = ${JSON.stringify(s)}`, ctx),
    catalogo: () => { const a = root.dirs.find((d) => d.name === 'Asset'); const f = a && a.files.find((x) => x.name === 'partvault_catalog.json' && !x.trashed); return f ? JSON.parse(f.content) : null; },
    scriviCatalogo: (o) => { let a = root.dirs.find((d) => d.name === 'Asset'); if (!a) a = root.createFolder('Asset'); creaFile(a, 'partvault_catalog.json', JSON.stringify(o)); },
    dispositivi: () => [...props.keys()].filter((k) => k.startsWith('PV_DEV_')),
    attacca: (ctxBrowser, url) => ctxBrowser.route(url + '**', async (route) => {
      if (stato.giu) { await route.abort('internetdisconnected'); return; }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chiama(JSON.parse(route.request().postData() || '{}'))) });
    })
  };
}

module.exports = { creaBridge, CARTELLA, SECRET };
