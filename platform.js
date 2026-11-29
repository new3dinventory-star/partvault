// PartVault v1.4 - Platform Abstraction Layer
const Platform = (() => {
  const isExtension = typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;

  async function getStorage(key, fallback = null) {
    if (isExtension && chrome.storage && chrome.storage.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([key], (res) => {
          resolve(res && res[key] !== undefined ? res[key] : fallback);
        });
      });
    }
    try {
      const raw = localStorage.getItem('pv_' + key);
      return raw !== null ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  async function setStorage(key, value) {
    if (isExtension && chrome.storage && chrome.storage.local) {
      return new Promise((resolve) => {
        chrome.storage.local.set({ [key]: value }, () => resolve(true));
      });
    }
    try {
      localStorage.setItem('pv_' + key, JSON.stringify(value));
    } catch {
      // ignore quota error
    }
    return true;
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

  async function sha256(text) {
    const enc = new TextEncoder().encode(String(text));
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  return {
    isExtension,
    getStorage,
    setStorage,
    listOpenExternalTabs,
    getRedirectUri,
    authenticateGoogleDrive,
    sha256
  };
})();
