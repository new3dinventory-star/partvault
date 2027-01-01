// PartVault Studio PWA — service worker v11.7.1
// Per pubblicare un aggiornamento incrementa VERSION.
// L'installazione scarica i file scavalcando la cache HTTP del browser (GitHub Pages
// la tiene 10 minuti): senza { cache: 'reload' } la nuova versione partiva con file vecchi.
const VERSION = 'pv-studio-11.7.1-app1';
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
  './look.css',
  './telefono.css',
  './computer.css',
  './vetrina.css',
  './sezioni.css',
  './print.css',
  './registro.js',
  './platform.js',
  './db.js',
  './combobox.js',
  './parser3mf.js',
  './viewer3d.js',
  './giro.js',
  './resa3d.js',
  './resa_motore.js',
  './qrcode.js',
  './qr_decoder.js',
  './barcode1d.js',
  './color_matcher.js',
  './spool_codes.js',
  './spool_engine.js',
  './spool_recognizer.js',
  './spool_worker.js',
  './client_card_share.js',
  './fuzzy_search.js',
  './movimenti.js',
  './sigle.js',
  './conti_ordini.js',
  './attrezzi.js',
  './pezzi_ricette.js',
  './pezzi_motore.js',
  './pezzi.js',
  './piatti.js',
  './magazzino.js',
  './copie.js',
  './copia_pc.js',
  './sync_merge.js',
  './drive_sync.js',
  './drive_archivio.js',
  './spoolmandb.js',
  './team_config.js',
  './accesso.js',
  './allinea.js',
  './recupero.js',
  './inquadra.js',
  './moto.js',
  './base.js',
  './stampanti.js',
  './studio3d.js',
  './documenti.js',
  './ricambi.js',
  './ordini.js',
  './ordini_vista.js',
  './ordine_modulo.js',
  './filamenti.js',
  './magazzino_vista.js',
  './archivio.js',
  './scheda.js',
  './comandi.js',
  './eliminati.js',
  './richieste.js',
  './invio.js',
  './ingresso.js',
  './costi.js',
  './impostazioni.js',
  './impostazioni_vista.js',
  './impostazioni.css',
  './app.js',
  './indietro.js',
  './pwa.js',
  './layout_v8.js',
  './bambu_bridge.js',
  './updater.js',
  './dashboard.js',
  './immagini.js',
  './vetrina.js',
  './showroom.js',
  './motion.js',
  './computer.js',
  './fonts/Archivo-Variable.woff2',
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

// Precache con file OBBLIGATORI e FACOLTATIVI.
// v9.3.5: un file facoltativo mancante (team_config.js, catalogo_config.js, icone, font) non
// blocca l'aggiornamento. v9.3.17: i file che servono all'app per partire (HTML, JS, CSS)
// sono invece obbligatori: se uno non si scarica (rete ballerina), si riprova una volta e,
// se fallisce ancora, l'aggiornamento viene rimandato e resta attiva la versione precedente,
// completa. Prima la nuova versione si installava senza quel file e offline non partiva più.
const OPTIONAL_ASSETS = new Set([
  './catalogo.html',
  './catalogo.css',
  './catalogo.js',
  './catalogo_config.js',
  './team_config.js',
  './manifest.webmanifest'
]);

function isRequiredAsset(u) {
  if (OPTIONAL_ASSETS.has(u)) return false;
  return u === './' || /\.(html|js|css)$/i.test(u);
}

async function fetchForCache(u) {
  const req = new Request(u, { cache: 'reload' });
  const res = await fetch(req);
  if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'no-res'));
  return { req, res };
}

async function precacheAssetsTolerant(cache, urls) {
  const missingRequired = [];
  await Promise.all(urls.map(async (u) => {
    const required = isRequiredAsset(u);
    for (let attempt = 1; attempt <= (required ? 2 : 1); attempt++) {
      try {
        const { req, res } = await fetchForCache(u);
        await cache.put(req, res);
        return;
      } catch (err) {
        if (attempt === (required ? 2 : 1)) {
          console.warn('[PartVault SW] Precache ' + (required ? 'OBBLIGATORIO fallito' : 'saltato') + ':', u, err && err.message ? err.message : err);
          if (required) missingRequired.push(u);
        }
      }
    }
  }));
  if (missingRequired.length) {
    throw new Error('Aggiornamento rimandato: file non scaricati ' + missingRequired.join(', '));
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
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'pv-ocr-locale-v2' && k !== 'pv-cad-v1' && k !== SHARE_CACHE).map((k) => caches.delete(k))))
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
  if (url.origin !== self.location.origin) return;
  if (req.cache === 'no-store') return; // chi vuole il file di adesso (il controllo di vetrina.html) non passa dalla copia
  // Lettore di etichette (circa 7 MB) e motore dei pezzi su misura (700 KB): si scaricano al primo uso
  // e restano anche dopo gli aggiornamenti
  const aParte = /\/ocr\//.test(url.pathname) ? 'pv-ocr-locale-v2' : /\/cad\//.test(url.pathname) ? 'pv-cad-v1' : '';
  if (aParte) {
    event.respondWith((async () => {
      const c = await caches.open(aParte);
      const gia = await c.match(req, { ignoreSearch: true });
      if (gia) return gia;
      const r = await fetch(req);
      if (r && r.ok) c.put(req, r.clone()).catch(() => {});
      return r;
    })());
    return;
  }

  // Quale pagina: "./" e index.html sono l'officina, catalogo.html la vetrina. Le altre (vetrina.html, che si carica
  // a parte ed è la porta della vetrina) si chiedono alla rete, e senza rete si apre la vetrina: mai l'officina.
  const isPage = req.mode === 'navigate';
  const nome = isPage ? url.pathname.slice(url.pathname.lastIndexOf('/') + 1).toLowerCase() : '';
  if (isPage && /\.html?$/.test(nome) && nome !== 'index.html' && nome !== 'catalogo.html') {
    event.respondWith(fetch(req).catch(async () => (await (await caches.open(VERSION)).match('./catalogo.html', { ignoreSearch: true })) || new Response('Senza rete', { status: 503 })));
    return;
  }
  const pageKey = nome === 'catalogo.html' ? './catalogo.html' : './index.html';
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
