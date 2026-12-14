// PartVault Studio PWA — service worker v9.3.16
// Per pubblicare un aggiornamento incrementa VERSION.
// L'installazione scarica i file scavalcando la cache HTTP del browser (GitHub Pages
// la tiene 10 minuti): senza { cache: 'reload' } la nuova versione partiva con file vecchi.
const VERSION = 'pv-studio-9.3.16-app1';
const SHARE_CACHE = 'pv-share-incoming-v1';
const ASSETS = [
  './',
  './index.html',
  './catalogo.html',
  './catalogo.css',
  './catalogo.js',
  './catalogo_config.js',
  './manifest.webmanifest',
  './app.css',
  './print.css',
  './platform.js',
  './db.js',
  './combobox.js',
  './parser3mf.js',
  './viewer3d.js',
  './qrcode.js',
  './qr_decoder.js',
  './barcode1d.js',
  './color_matcher.js',
  './spool_recognizer.js',
  './client_card_share.js',
  './fuzzy_search.js',
  './sync_merge.js',
  './drive_sync.js',
  './spoolmandb.js',
  './team_config.js',
  './app.js',
  './pwa.js',
  './layout_v8.js',
  './bambu_bridge.js',
  './updater.js',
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

// v9.3.5: precache tollerante ai file mancanti (404 / temporaneamente irraggiungibili).
// Un singolo file opzionale mancante (es. team_config.js, screenshot, catalogo_config.js)
// non blocca mai più l'installazione e l'aggiornamento del Service Worker.
async function precacheAssetsTolerant(cache, urls) {
  let indexOk = false;
  await Promise.all(urls.map(async (u) => {
    try {
      const req = new Request(u, { cache: 'reload' });
      const res = await fetch(req);
      if (res && res.ok) {
        await cache.put(req, res);
        if (u === './index.html' || u === './') indexOk = true;
      } else {
        console.warn('[PartVault SW] Precache saltato (' + (res ? res.status : 'no-res') + '):', u);
      }
    } catch (err) {
      console.warn('[PartVault SW] Precache errore su:', u, err && err.message ? err.message : err);
    }
  }));
  if (!indexOk) {
    throw new Error('Impossibile scaricare index.html durante l\'installazione del Service Worker.');
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((c) => precacheAssetsTolerant(c, ASSETS))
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
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'pv-ocr-offline-v1' && k !== SHARE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Solo i file statici dell'app (stessa origine) passano dalla cache.
// Tutte le chiamate esterne (Google Apps Script, Drive, SpoolmanDB) vanno sempre in rete.
async function handleIncomingSharePost(request) {
  try {
    const formData = await request.formData();
    const title = String(formData.get('title') || '');
    const text = String(formData.get('text') || '');
    const url = String(formData.get('url') || '');
    const rawFiles = formData.getAll('shared_files') || [];
    const files = rawFiles.filter((f) => f && typeof f === 'object' && typeof f.arrayBuffer === 'function' && f.size >= 0);

    const cache = await caches.open(SHARE_CACHE);
    const existingKeys = await cache.keys();
    await Promise.all(existingKeys.map((k) => cache.delete(k)));

    const MAX_SHARE_FILES = 10;
    const MAX_SHARE_TOTAL_BYTES = 50 * 1024 * 1024;
    const fileMeta = [];
    let totalShareBytes = 0;
    for (let i = 0; i < Math.min(files.length, MAX_SHARE_FILES); i++) {
      const f = files[i];
      if ((Number(f.size) || 0) > MAX_SHARE_TOTAL_BYTES) continue;
      if (totalShareBytes + (Number(f.size) || 0) > MAX_SHARE_TOTAL_BYTES) break;
      const key = `./__pv_share_file_${fileMeta.length}`;
      const mime = f.type || 'application/octet-stream';
      const name = f.name || `file_${i + 1}`;
      const buf = await f.arrayBuffer();
      if (totalShareBytes + buf.byteLength > MAX_SHARE_TOTAL_BYTES) break;
      totalShareBytes += buf.byteLength;
      await cache.put(
        key,
        new Response(buf, {
          headers: {
            'Content-Type': mime,
            'X-PV-Filename': encodeURIComponent(name)
          }
        })
      );
      fileMeta.push({ key, name, mime, size: buf.byteLength });
    }
    await cache.put(
      './__pv_share_meta.json',
      new Response(JSON.stringify({ title, text, url, files: fileMeta, at: Date.now() }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      })
    );
  } catch (err) {
    // fallback silenzioso al redirect
  }
  return Response.redirect('./?incoming-share=1', 303);
}

self.addEventListener('sync', (event) => {
  if (!event || event.tag !== 'pv-drive-sync') return;
  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      try {
        client.postMessage({ type: 'PV_BG_SYNC_REQUEST' });
      } catch (e) {}
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetView = (event.notification && event.notification.data && event.notification.data.view) || '';
  const targetUrl = targetView ? `./?view=${encodeURIComponent(targetView)}` : './';
  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      if (client.url && new URL(client.url).origin === self.location.origin) {
        try {
          if (targetView) client.postMessage({ type: 'PV_NAVIGATE_VIEW', view: targetView });
          return await client.focus();
        } catch (e) {}
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.origin === self.location.origin && /\/share-target\/?$/i.test(url.pathname)) {
    event.respondWith(handleIncomingSharePost(req));
    return;
  }
  if (req.method !== 'GET') return;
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
