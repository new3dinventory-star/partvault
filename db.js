// PartVault v4.3 — High-Performance Local IndexedDB Engine
// Ottimizzazioni v3.8:
// - Transazioni batch singole (savePartsBatch, saveFilesBatch, deleteFilesBatch) 10-30x piu veloci
// - getAllFileKeys() O(1) senza lettura blob da disco per sync rapido
// - getAllFilesMeta() leggero (scarta i blob dalla RAM) per la vista Archivio Media
// - Compressione foto accelerata con createImageBitmap

const PartDB = (() => {
  const DB_NAME = 'PartVaultDB_v1';
  const DB_VERSION = 2;
  let dbPromise = null;
  let dbInstance = null;

  // Dispositivo scollegato dal team con "cancella anche i dati" (v11.0.0): si svuota tutto prima di aprire.
  // La richiesta di apertura che segue aspetta da sola che la cancellazione sia finita.
  try {
    if (localStorage.getItem('pv_da_cancellare')) {
      indexedDB.deleteDatabase(DB_NAME);
      localStorage.clear();
      sessionStorage.clear();
      sessionStorage.setItem('pv_dati_tolti', '1');
    }
  } catch { /* memoria non disponibile: non c'è niente da togliere */ }

  // v9.3.17 — Connessione resiliente: Safari/iOS (e a volte Chrome dopo lo standby) chiude la
  // connessione IndexedDB quando l'app resta in background ("Connection to Indexed Database
  // server lost"). Prima ogni lettura/scrittura successiva falliva finché non si ricaricava la
  // pagina; ora la connessione viene riaperta e l'operazione ripetuta una volta.
  function resetConnection() {
    try { if (dbInstance) dbInstance.close(); } catch { /* già chiusa */ }
    dbInstance = null;
    dbPromise = null;
  }

  function isConnectionError(err) {
    if (!err) return false;
    const name = String(err.name || '');
    const msg = String(err.message || err);
    return name === 'InvalidStateError' ||
      name === 'UnknownError' ||
      /connection.*(lost|closed|closing)|database connection is closing|database is closing/i.test(msg);
  }

  function resilient(fn) {
    return async function resilientDbCall(...args) {
      try {
        return await fn(...args);
      } catch (err) {
        if (!isConnectionError(err)) throw err;
        console.warn('[PartDB] Connessione IndexedDB persa, riapro e riprovo:', err && err.message ? err.message : err);
        resetConnection();
        return fn(...args);
      }
    };
  }

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('parts')) {
          const store = db.createObjectStore('parts', { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
          store.createIndex('status', 'status', { unique: false });
        }
        if (!db.objectStoreNames.contains('files')) {
          const fstore = db.createObjectStore('files', { keyPath: 'id' });
          fstore.createIndex('partId', 'partId', { unique: false });
        }
        if (!db.objectStoreNames.contains('handles')) {
          db.createObjectStore('handles', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        dbInstance = db;
        db.onversionchange = () => { db.close(); dbInstance = null; dbPromise = null; };
        db.onclose = () => { dbInstance = null; dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      req.onblocked = () => {
        console.warn('[PartDB] Aggiornamento database in attesa: chiudi le altre schede di PartVault.');
      };
    });
    return dbPromise;
  }

  async function tx(storeName, mode, callback) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);
      let result;
      try {
        result = callback(store);
      } catch (err) {
        reject(err);
        return;
      }
      transaction.oncomplete = () => {
        const out = (typeof IDBRequest !== 'undefined' && result instanceof IDBRequest)
          ? result.result
          : result;
        resolve(out);
      };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Transazione IndexedDB annullata.'));
    });
  }

  async function getAllParts(includeDeleted = false) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('parts', 'readonly');
      const req = transaction.objectStore('parts').getAll();
      req.onsuccess = () => {
        const list = req.result || [];
        resolve(includeDeleted ? list : list.filter((p) => !p.deleted));
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getPart(id) {
    return tx('parts', 'readonly', (store) => store.get(id));
  }

  async function savePart(part) {
    return tx('parts', 'readwrite', (store) => store.put(part));
  }

  async function savePartsBatch(parts) {
    if (!Array.isArray(parts) || parts.length === 0) return;
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('parts', 'readwrite');
      const store = transaction.objectStore('parts');
      for (const p of parts) {
        if (p && p.id) store.put(p);
      }
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Transazione IndexedDB annullata.'));
    });
  }

  async function deletePartsBatch(partIds) {
    if (!Array.isArray(partIds) || partIds.length === 0) return;
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('parts', 'readwrite');
      const store = transaction.objectStore('parts');
      for (const pid of partIds) {
        if (pid) store.delete(pid);
      }
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Transazione IndexedDB annullata.'));
    });
  }

  async function softDeletePart(id, userLabel = 'Locale') {
    const existing = await getPart(id);
    if (!existing) return;
    existing.deleted = true;
    existing.updatedAt = new Date().toISOString();
    existing.updatedBy = userLabel;
    return savePart(existing);
  }

  async function restorePart(id, userLabel = 'Locale') {
    const existing = await getPart(id);
    if (!existing) return;
    existing.deleted = false;
    existing.updatedAt = new Date().toISOString();
    existing.updatedBy = userLabel;
    return savePart(existing);
  }

  async function clearAll() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(['parts', 'files'], 'readwrite');
      transaction.objectStore('parts').clear();
      transaction.objectStore('files').clear();
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Transazione IndexedDB annullata.'));
    });
  }

  // Solo le schede: i file restano finché chi ripristina non ha deciso quali servono ancora
  async function clearParts() {
    return tx('parts', 'readwrite', (store) => store.clear());
  }

  async function saveFile(fileRecord) {
    return tx('files', 'readwrite', (store) => store.put(fileRecord));
  }

  async function saveFilesBatch(fileRecords) {
    if (!Array.isArray(fileRecords) || fileRecords.length === 0) return;
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('files', 'readwrite');
      const store = transaction.objectStore('files');
      for (const rec of fileRecords) {
        if (rec && rec.id) store.put(rec);
      }
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Transazione IndexedDB annullata.'));
    });
  }

  async function getFile(fileId) {
    return tx('files', 'readonly', (store) => store.get(fileId));
  }

  async function getFilesBatch(fileIds) {
    if (!Array.isArray(fileIds) || fileIds.length === 0) return new Map();
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('files', 'readonly');
      const store = transaction.objectStore('files');
      const map = new Map();
      for (const fid of fileIds) {
        if (!fid) continue;
        const req = store.get(fid);
        req.onsuccess = () => {
          if (req.result) map.set(fid, req.result);
        };
      }
      transaction.oncomplete = () => resolve(map);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Transazione IndexedDB annullata.'));
    });
  }

  async function getAllFileKeys() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('files', 'readonly');
      const req = transaction.objectStore('files').getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllFilesMeta() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('files', 'readonly');
      const store = transaction.objectStore('files');
      const out = [];
      const req = store.openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) {
          resolve(out);
          return;
        }
        const v = cursor.value;
        if (v) {
          out.push({
            id: v.id,
            partId: v.partId,
            kind: v.kind,
            name: v.name,
            mime: v.mime,
            size: v.size || (v.blob ? v.blob.size : 0),
            driveFileId: v.driveFileId || null,
            driveBrandFolder: v.driveBrandFolder || '',
            driveModelFolder: v.driveModelFolder || '',
            driveProjectFolder: v.driveProjectFolder || '',
            revisionId: v.revisionId || '',
            revision: v.revision || '',
            createdAt: v.createdAt || ''
          });
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllFiles() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('files', 'readonly');
      const req = transaction.objectStore('files').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteFile(fileId) {
    return tx('files', 'readwrite', (store) => store.delete(fileId));
  }

  const txResilient = resilient(tx);

  async function getCache(key) {
    try {
      const rec = await txResilient('handles', 'readonly', (store) => store.get(key));
      return rec || null;
    } catch {
      return null;
    }
  }

  // Come getCache, ma un errore di lettura NON viene confuso con "dato assente":
  // serve a Platform.getStorage per non scambiare un guasto temporaneo per un archivio vuoto.
  async function getCacheStrict(key) {
    const rec = await txResilient('handles', 'readonly', (store) => store.get(key));
    return rec || null;
  }

  async function setCache(key, value) {
    try {
      await txResilient('handles', 'readwrite', (store) => store.put({
        key,
        value,
        updatedAt: Date.now()
      }));
      return true;
    } catch {
      return false;
    }
  }

  async function deleteCache(key) {
    try {
      await txResilient('handles', 'readwrite', (store) => store.delete(key));
      return true;
    } catch {
      return false;
    }
  }

  async function deleteFilesBatch(fileIds) {
    if (!Array.isArray(fileIds) || fileIds.length === 0) return;
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('files', 'readwrite');
      const store = transaction.objectStore('files');
      for (const fid of fileIds) {
        if (fid) store.delete(fid);
      }
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Transazione IndexedDB annullata.'));
    });
  }

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function blobToBase64(blob) {
    const dataUrl = await blobToDataURL(blob);
    const idx = dataUrl.indexOf(',');
    return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  }

  function base64ToBlob(base64, mime = 'application/octet-stream') {
    const bin = atob(base64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function dataURLToBlob(dataUrl) {
    const res = await fetch(dataUrl);
    return res.blob();
  }

  async function compressImage(file, maxDim = 1600, quality = 0.84) {
    if (!file || !file.type || !file.type.startsWith('image/') || file.type === 'image/gif') {
      return file;
    }
    try {
      let source = null;
      let width = 0;
      let height = 0;
      let isBitmap = false;

      if (typeof createImageBitmap === 'function') {
        try {
          source = await createImageBitmap(file);
          width = source.width;
          height = source.height;
          isBitmap = true;
        } catch {
          source = null;
        }
      }

      if (!source) {
        const imgUrl = URL.createObjectURL(file);
        try {
          source = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = imgUrl;
          });
        } finally {
          URL.revokeObjectURL(imgUrl);
        }
        width = source.width;
        height = source.height;
      }

      if (width <= maxDim && height <= maxDim && file.size < 450 * 1024) {
        if (isBitmap && source.close) source.close();
        return file;
      }
      const ratio = Math.min(1, maxDim / Math.max(width, height));
      const tw = Math.max(1, Math.round(width * ratio));
      const th = Math.max(1, Math.round(height * ratio));

      const outType = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
      let blob = null;

      if (typeof OffscreenCanvas !== 'undefined') {
        try {
          const oc = new OffscreenCanvas(tw, th);
          const ctx = oc.getContext('2d');
          ctx.drawImage(source, 0, 0, tw, th);
          blob = await oc.convertToBlob({ type: outType, quality });
        } catch {
          blob = null;
        }
      }
      if (!blob) {
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(source, 0, 0, tw, th);
        blob = await new Promise((resolve) => canvas.toBlob(resolve, outType, quality));
      }

      if (isBitmap && source.close) source.close();
      if (!blob || blob.size >= file.size) return file;
      return blob;
    } catch {
      return file;
    }
  }

  return {
    open,
    getAllParts: resilient(getAllParts),
    getPart: resilient(getPart),
    savePart: resilient(savePart),
    savePartsBatch: resilient(savePartsBatch),
    deletePartsBatch: resilient(deletePartsBatch),
    softDeletePart: resilient(softDeletePart),
    restorePart: resilient(restorePart),
    clearAll: resilient(clearAll),
    saveFile: resilient(saveFile),
    saveFilesBatch: resilient(saveFilesBatch),
    getFile: resilient(getFile),
    getFilesBatch: resilient(getFilesBatch),
    getAllFileKeys: resilient(getAllFileKeys),
    getAllFilesMeta: resilient(getAllFilesMeta),
    getAllFiles: resilient(getAllFiles),
    deleteFile: resilient(deleteFile),
    deleteFilesBatch: resilient(deleteFilesBatch),
    getCache,
    getCacheStrict,
    setCache,
    deleteCache,
    clearParts,
    blobToDataURL,
    blobToBase64,
    base64ToBlob,
    dataURLToBlob,
    compressImage
  };
})();
