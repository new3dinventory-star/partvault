// PartVault v1.4 - Platform Abstraction Layer
const Platform = (() => {
  const isExtension = typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;

  async function getStorage(key, fallback = null) {
    if (isExtension && chrome.storage && chrome.storage.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([key], (res) => {
          if (chrome.runtime.lastError) {
            resolve(fallback);
            return;
          }
          resolve(res && res[key] !== undefined ? res[key] : fallback);
        });
      });
    }
    // PWA mode — IndexedDB come archivio principale, localStorage solo come ripiego.
    // v9.3.17: una copia in localStorage esiste solo se l'ultimo salvataggio su IndexedDB è
    // fallito (o sono dati legacy mai migrati): quindi è la più RECENTE e va letta per prima.
    // Prima veniva letta la copia vecchia di IndexedDB e le ultime modifiche sparivano.
    let lsRaw = null;
    try { lsRaw = localStorage.getItem('pv_' + key); } catch { lsRaw = null; }
    if (lsRaw !== null) {
      let parsed;
      try { parsed = JSON.parse(lsRaw); } catch { parsed = undefined; }
      if (parsed !== undefined) {
        if (await isIndexedDbUsable()) {
          // Riporta il dato in IndexedDB prima di restituirlo (niente scritture concorrenti in volo)
          const ok = await PartDB.setCache('kv_' + key, parsed).catch((err) => { window.PVRegistro.scrivi('Salvataggio', err); return false; });
          if (ok) {
            try { localStorage.removeItem('pv_' + key); } catch { /* ignore */ }
          }
        }
        return parsed;
      }
    }
    if (!(await isIndexedDbUsable())) return fallback;
    let rec;
    try {
      rec = PartDB.getCacheStrict
        ? await PartDB.getCacheStrict('kv_' + key)
        : await PartDB.getCache('kv_' + key);
    } catch (err) {
      // Un guasto di lettura NON deve diventare "archivio vuoto": l'app salverebbe poi
      // il valore vuoto sopra i dati veri. Meglio fermarsi e chiedere di ricaricare.
      const e = new Error('Archivio locale non leggibile (' + key + '): ' + (err && err.message ? err.message : err));
      e.name = 'PVStorageReadError';
      throw e;
    }
    return rec && rec.value !== undefined ? rec.value : fallback;
  }

  // IndexedDB del tutto assente/disabilitato (rari browser in modalità privata): si lavora solo con localStorage.
  let idbUsablePromise = null;
  function isIndexedDbUsable() {
    if (typeof PartDB === 'undefined' || !PartDB.open || !PartDB.setCache) return Promise.resolve(false);
    if (!idbUsablePromise) {
      idbUsablePromise = PartDB.open().then(() => true).catch((err) => {
        console.warn('[Platform] IndexedDB non disponibile, uso localStorage:', err && err.message ? err.message : err);
        return false;
      });
    }
    return idbUsablePromise;
  }

  let lastStorageFailureAt = 0;
  function reportStorageFailure(key) {
    window.PVRegistro.scrivi('Salvataggio', 'Non riuscito per ' + key + ': spazio pieno o memoria bloccata');
    const now = Date.now();
    if (now - lastStorageFailureAt < 15000) return;
    lastStorageFailureAt = now;
    try {
      window.dispatchEvent(new CustomEvent('pv:storage-failed', { detail: { key } }));
    } catch { /* ignore */ }
  }

  async function setStorage(key, value) {
    if (isExtension && chrome.storage && chrome.storage.local) {
      return new Promise((resolve) => {
        chrome.storage.local.set({ [key]: value }, () => resolve(!chrome.runtime.lastError));
      });
    }
    if (await isIndexedDbUsable()) {
      try {
        const ok = await PartDB.setCache('kv_' + key, value);
        if (ok) {
          try { localStorage.removeItem('pv_' + key); } catch { /* ignore */ }
          return true;
        }
      } catch {
        // fallback to localStorage below
      }
    }
    try {
      localStorage.setItem('pv_' + key, JSON.stringify(value));
      return true;
    } catch (err) {
      console.error('[Platform] Salvataggio locale non riuscito per', key, err);
      reportStorageFailure(key);
      return false;
    }
  }

  async function getStorageEstimate() {
    if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.estimate !== 'function') {
      return null;
    }
    try {
      const est = await navigator.storage.estimate();
      let persisted = null;
      if (typeof navigator.storage.persisted === 'function') {
        try { persisted = await navigator.storage.persisted(); } catch { persisted = null; }
      }
      return {
        usage: typeof est.usage === 'number' ? est.usage : 0,
        quota: typeof est.quota === 'number' ? est.quota : 0,
        persisted
      };
    } catch {
      return null;
    }
  }

  async function listOpenExternalTabs() {
    if (!isExtension || !chrome.tabs) return [];
    const tabs = await chrome.tabs.query({});
    const extOrigin = chrome.runtime.getURL('');
    return tabs
      .filter((t) => t.url && /^https?:\/\//i.test(t.url) && !t.url.startsWith(extOrigin))
      .map((t) => ({
        id: t.id,
        title: t.title || t.url,
        url: t.url,
        favIconUrl: t.favIconUrl || ''
      }));
  }

  function getRedirectUri() {
    if (isExtension && chrome.identity && chrome.identity.getRedirectURL) {
      return chrome.identity.getRedirectURL('oauth2');
    }
    return window.location.origin + window.location.pathname;
  }

  async function authenticateGoogleDrive(clientId) {
    if (!clientId || !clientId.trim()) {
      throw new Error('Inserisci prima il Client ID Google OAuth nelle Impostazioni Drive.');
    }
    const redirectUri = getRedirectUri();
    const scopes = [
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/spreadsheets'
    ].join(' ');

    const authUrl =
      'https://accounts.google.com/o/oauth2/v2/auth' +
      '?client_id=' + encodeURIComponent(clientId.trim()) +
      '&response_type=token' +
      '&redirect_uri=' + encodeURIComponent(redirectUri) +
      '&scope=' + encodeURIComponent(scopes) +
      '&prompt=consent';

    if (isExtension && chrome.identity && chrome.identity.launchWebAuthFlow) {
      return new Promise((resolve, reject) => {
        chrome.identity.launchWebAuthFlow(
          { url: authUrl, interactive: true },
          (responseUrl) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message || 'Autenticazione annullata.'));
              return;
            }
            if (!responseUrl) {
              reject(new Error('Nessuna risposta da Google OAuth.'));
              return;
            }
            const hash = responseUrl.split('#')[1] || '';
            const params = new URLSearchParams(hash);
            const accessToken = params.get('access_token');
            const expiresIn = parseInt(params.get('expires_in') || '3600', 10);
            if (!accessToken) {
              reject(new Error('Token di accesso non trovato nella risposta OAuth.'));
              return;
            }
            resolve({
              accessToken,
              expiresAt: Date.now() + (expiresIn - 60) * 1000,
              hasSheetsScope: true
            });
          }
        );
      });
    }
    throw new Error('Autenticazione OAuth automatica disponibile in modalità Estensione Chrome.');
  }

  function sha256Fallback(bytes) {
    const K = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);
    const H = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    const bitLen = bytes.length * 8;
    const padLen = ((bytes.length + 9 + 63) >> 6) << 6;
    const padded = new Uint8Array(padLen);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padLen - 8, Math.floor(bitLen / 4294967296), false);
    view.setUint32(padLen - 4, bitLen >>> 0, false);

    const W = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < padLen; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return Array.from(H).map((v) => v.toString(16).padStart(8, '0')).join('');
  }

  async function sha256(text) {
    const enc = new TextEncoder().encode(String(text));
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const buf = await crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return sha256Fallback(enc);
  }

  // v9.3.17 — PIN e chiavi NON sono password di un sito: con type="password" il gestore password
  // di Chrome li controllava nelle liste di password rubate ("Cambia la password… violazione dei
  // dati") e proponeva di salvarli. Ora sono campi di testo con caratteri nascosti via CSS
  // (classe .pv-secret-input). Solo dove il CSS non lo supporta si torna a type="password".
  function secureSecretInputs(root) {
    let supported = false;
    try { supported = !!(window.CSS && CSS.supports && CSS.supports('-webkit-text-security', 'disc')); } catch { supported = false; }
    if (supported) return;
    (root || document).querySelectorAll('input.pv-secret-input').forEach((el) => {
      if (el.type !== 'password') el.type = 'password';
    });
  }
  if (typeof document !== 'undefined') {
    if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', () => secureSecretInputs());
    else secureSecretInputs();
  }

  return {
    secureSecretInputs,
    isExtension,
    getStorage,
    setStorage,
    getStorageEstimate,
    listOpenExternalTabs,
    getRedirectUri,
    authenticateGoogleDrive,
    sha256
  };
})();

// PartVault Studio v9.3.13 — Instant App Lazy Loader (carica moduli on-demand dalla cache SW in ~15ms)
window.PVLazy = (() => {
  const APP_VER = '11.7.1';
  const loaded = new Map();
  function loadOne(src) {
    if (loaded.has(src)) return loaded.get(src);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src + (src.includes('?') ? '&' : '?') + 'v=' + APP_VER;
      s.async = false;
      s.onload = () => resolve(true);
      s.onerror = () => {
        loaded.delete(src);
        reject(new Error('Impossibile caricare modulo ' + src));
      };
      document.head.appendChild(s);
    });
    loaded.set(src, p);
    return p;
  }
  async function load(list) {
    const arr = Array.isArray(list) ? list : [list];
    for (let i = 0; i < arr.length; i++) {
      await loadOne(arr[i]);
    }
    return true;
  }
  return { load };
})();

// Transparent lazy stubs so all UI triggers render at 0ms while keeping 254 KB off startup parse
if (!window.PVColorMatcher) {
  window.PVColorMatcher = {
    __lazy: true,
    isOpen: () => false,
    close: () => {},
    open: async (opts) => {
      await window.PVLazy.load(['color_matcher.js']);
      if (window.PVColorMatcher && !window.PVColorMatcher.__lazy) return window.PVColorMatcher.open(opts);
    }
  };
}
if (!window.PVSpoolRecognizer) {
  window.PVSpoolRecognizer = {
    __lazy: true,
    isOpen: () => false,
    close: () => {},
    open: async (opts) => {
      await window.PVLazy.load(['qr_decoder.js', 'barcode1d.js', 'spool_engine.js', 'spool_recognizer.js']);
      if (window.PVSpoolRecognizer && !window.PVSpoolRecognizer.__lazy) return window.PVSpoolRecognizer.open(opts);
    },
    writeNfcSpoolTag: async (code) => {
      await window.PVLazy.load(['spool_engine.js', 'spool_recognizer.js']);
      if (window.PVSpoolRecognizer && !window.PVSpoolRecognizer.__lazy) return window.PVSpoolRecognizer.writeNfcSpoolTag(code);
      return false;
    }
  };
}
if (!window.PVClientCardShare) {
  window.PVClientCardShare = {
    __lazy: true,
    isOpen: () => false,
    close: () => {},
    open: async (partId) => {
      await window.PVLazy.load(['client_card_share.js']);
      if (window.PVClientCardShare && !window.PVClientCardShare.__lazy) return window.PVClientCardShare.open(partId);
    }
  };
}
