// PartVault Studio PWA — service worker v9.2.0
// Per pubblicare un aggiornamento incrementa VERSION.
// L'installazione scarica i file scavalcando la cache HTTP del browser (GitHub Pages
// la tiene 10 minuti): senza { cache: 'reload' } la nuova versione partiva con file vecchi.
const VERSION = 'pv-studio-9.2.0-app1';
const ASSETS = [
  './',
  './index.html',
  './catalogo.html',
  './catalogo.css',
  './catalogo.js',
  './catalogo_config.js',
  './manifest.webmanifest',
  './styles.css',
  './pwa.css',
  './color_matcher.css',
  './spool_recognizer.css',
  './client_card_share.css',
  './partvault.css',
  './features_v9.css',
  './print_v9.css',
  './platform.js',
  './db.js',
  './combobox.js',
  './parser3mf.js',
  './viewer3d.js',
  './qrcode.js',
  './qr_decoder.js',
  './color_matcher.js',
  './spool_recognizer.js',
  './client_card_share.js',
  './drive_sync.js',
  './sheets_sync.js',
  './spoolmandb.js',
  './team_config.js',
  './app.js',
  './pwa.js',
  './layout_v8.js',
  './dashboard.js',
  './showroom.js',
  './fonts/FiraSans-Light.woff2',
  './fonts/FiraSans-Regular.woff2',
  './fonts/FiraSans-Medium.woff2',
  './fonts/FiraSans-SemiBold.woff2',
  './fonts/FiraSans-Bold.woff2',
  './fonts/ArchivoBlack-Regular.woff',
  './icons/apple-touch-icon.png',
  './icons/favicon.svg',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon128.png',
  './icons/icon16.png',
  './icons/icon48.png',
  './icons/logo-mark.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Solo i file statici dell'app (stessa origine) passano dalla cache.
// Tutte le chiamate esterne (Google Apps Script, Drive, SpoolmanDB) vanno sempre in rete.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Cache-first offline persistence for on-demand OCR engine (Tesseract.js + WASM + eng.traineddata)
  if (url.origin === 'https://cdn.jsdelivr.net' || url.origin === 'https://tessdata.projectnaptha.com') {
    event.respondWith((async () => {
      const ocrCache = await caches.open('pv-ocr-offline-v1');
      const hit = await ocrCache.match(req);
      if (hit) return hit;
      const netRes = await fetch(req);
      if (netRes && netRes.ok) {
        ocrCache.put(req, netRes.clone()).catch(() => {});
      }
      return netRes;
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;

  const isPage = req.mode === 'navigate';
  const isPublicCatalogPage = isPage && /\/catalogo\.html$/i.test(url.pathname);
  const pageKey = isPublicCatalogPage ? './catalogo.html' : './index.html';
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // Strict Cache-First for versioned precached assets: keeps index.html (officina)
    // and catalogo.html (vetrina pubblica clienti) completely separate.
    const cached = await cache.match(isPage ? pageKey : req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res && res.status === 200 && res.type === 'basic') {
        cache.put(isPage ? pageKey : req, res.clone()).catch(() => {});
      }
      return res;
    } catch {
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    }
  })());
});
