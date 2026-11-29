// PartVault mobile — service worker: l'app si apre anche senza rete.
// Per pubblicare un aggiornamento basta cambiare VERSION.
const VERSION = 'pv-studio-4.3.5';
const ASSETS = [
  './',
  './app.js',
  './combobox.js',
  './db.js',
  './drive_sync.js',
  './fonts/FiraSans-Bold.woff',
  './fonts/FiraSans-Light.woff',
  './fonts/FiraSans-Medium.woff',
  './fonts/FiraSans-Regular.woff',
  './fonts/FiraSans-SemiBold.woff',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon128.png',
  './icons/icon16.png',
  './icons/icon48.png',
  './index.html',
  './manifest.webmanifest',
  './parser3mf.js',
  './platform.js',
  './pwa.css',
  './pwa.js',
  './qrcode.js',
  './sheets_sync.js',
  './spoolmandb.js',
  './styles.css',
  './team_config.js',
  './viewer3d.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Solo i file dell'app (stessa origine) passano dalla cache.
// Le chiamate a Google Apps Script e SpoolmanDB vanno sempre in rete.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isPage = req.mode === 'navigate';
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(isPage ? './index.html' : req, { ignoreSearch: isPage });
    const network = fetch(req).then((res) => {
      if (res && res.ok) cache.put(isPage ? './index.html' : req, res.clone());
      return res;
    }).catch(() => null);
    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    const res = await network;
    return res || new Response('Offline', { status: 503, statusText: 'Offline' });
  })());
});
