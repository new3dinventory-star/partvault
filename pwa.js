// PartVault Studio v9.7.0 — Desktop App (Tauri v2), Orders Redesign & Instant PWA
// Non modifica app.js: mantiene 100% compatibilità con l'estensione Chrome.
// Novità v4.3.7-app:
//  - Condivisione nativa Foto + Scheda su WhatsApp (navigator.share con File)
//  - Swipe rapido sulle card della Coda (In coda -> In stampa -> Pronto) con feedback aptico
//  - Scanner QR con Torcia (torch) + Decoder JS locale (QRCodeDecoder) per iPhone/Safari
//  - Gesto Indietro nativo Android (popstate) per chiudere overlay senza uscire dalla PWA
//  - Memoria scroll per tab + tap su tab attivo per tornare in cima
//  - Bottom-sheet Filtri con badge conteggio + Editor a 3 sotto-schede (Dati / Costi / Media)
//  - Card Catalogo snelle (tap per aprire + Condividi + Coda + menu ⋯) + Screen Wake Lock
//  - Fix audit: lightbox/cmd-palette in anyModalOpen, tastiera iOS su PIN keypad, observer snellito
(() => {
  const isExtension = typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;
  if (isExtension) return;

  const $ = (id) => document.getElementById(id);
  const PENDING_INVITE = 'pv_pending_invite';
  const PENDING_SHARE = 'pv_pending_share';
  const PENDING_ACTION = 'pv_pending_action';
  const PENDING_PROTOCOL = 'pv_pending_protocol';
  const PENDING_SHARE_FLAG = 'pv_incoming_share_flag';
  const SHARE_CACHE_NAME = 'pv-share-incoming-v1';
  const BIO_STORAGE_KEY = 'pv_biometric_v1';
  const NOTIF_ENABLED_KEY = 'pv_notif_enabled_v1';
  const NOTIF_SEEN_KEY = 'pv_notif_seen_v1';
  const INSTALL_DISMISSED = 'pv_install_dismissed_v436';
  let scanStream = null;
  let scanTimer = null;
  let scanTorchOn = false;
  let scanCanvas = null;
  let scanCtx = null;
  let deferredInstallPrompt = null;
  let swReloading = false;
  let wakeLockSentinel = null;
  let wakeLockWanted = false;

  function isStandaloneMode() {
    return (
      (window.matchMedia && (
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches
      )) ||
      window.navigator.standalone === true
    );
  }

  function isIOSDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  // ---------------------------------------------------------------------------
  // Cattura parametri in ingresso (Invite, Android Share Target, Shortcuts)
  // ---------------------------------------------------------------------------
  function captureIncoming() {
    const mInv = /invite=([^&]+)/.exec(location.hash || '');
    if (mInv) {
      try { sessionStorage.setItem(PENDING_INVITE, decodeURIComponent(mInv[1])); } catch { /* ignore */ }
      history.replaceState(null, '', location.pathname + location.search);
    }
    const qs = new URLSearchParams(location.search);
    if (qs.has('title') || qs.has('text') || qs.has('url')) {
      const share = { title: qs.get('title') || '', text: qs.get('text') || '', url: qs.get('url') || '' };
      try { sessionStorage.setItem(PENDING_SHARE, JSON.stringify(share)); } catch { /* ignore */ }
      history.replaceState(null, '', location.pathname);
    } else if (qs.has('incoming-share')) {
      try { sessionStorage.setItem(PENDING_SHARE_FLAG, '1'); } catch { /* ignore */ }
      history.replaceState(null, '', location.pathname);
    } else if (qs.has('from-file-handler')) {
      history.replaceState(null, '', location.pathname);
    } else if (qs.has('protocol')) {
      const rawProto = qs.get('protocol') || '';
      if (rawProto) {
        try { sessionStorage.setItem(PENDING_PROTOCOL, rawProto); } catch { /* ignore */ }
      }
      history.replaceState(null, '', location.pathname);
    } else if (qs.has('view') || qs.has('action')) {
      const act = { view: qs.get('view') || '', action: qs.get('action') || '' };
      try { sessionStorage.setItem(PENDING_ACTION, JSON.stringify(act)); } catch { /* ignore */ }
      history.replaceState(null, '', location.pathname);
    }
  }

  function toast(msg, kind = '') {
    const box = $('toast-container');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3600);
  }

  function waitUntil(predicate, maxWaitMs = 4000, stepMs = 40) {
    return new Promise((resolve) => {
      const started = Date.now();
      const check = () => {
        try { if (predicate()) { resolve(true); return; } } catch { /* ignore */ }
        if (Date.now() - started >= maxWaitMs) { resolve(false); return; }
        setTimeout(check, stepMs);
      };
      check();
    });
  }

  function isUnlocked() {
    const lock = $('lock-screen');
    return !lock || lock.classList.contains('hidden');
  }

  async function whenAppReadyAndUnlocked(fn) {
    await waitUntil(() => document.body.dataset.pvAppReady === '1', 6000, 35);
    if (isUnlocked()) { fn(); return; }
    const lock = $('lock-screen');
    const obs = new MutationObserver(() => {
      if (lock.classList.contains('hidden')) {
        obs.disconnect();
        requestAnimationFrame(() => fn());
      }
    });
    obs.observe(lock, { attributes: true, attributeFilter: ['class'] });
  }

  function goView(view) {
    const btn = document.querySelector(`#main-nav-tabs [data-view="${view}"]`);
    if (btn) btn.click();
  }

  function setField(id, value) {
    const el = $(id);
    if (!el || value === undefined || value === null || value === '') return;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ---------------------------------------------------------------------------
  // Installazione: avviso dentro la pagina, rimandabile 14 giorni
  // ---------------------------------------------------------------------------
  const INSTALL_SNOOZE_MS = 14 * 24 * 3600 * 1000;

  function installSnoozed() {
    try { return Date.now() - Number(localStorage.getItem(INSTALL_DISMISSED) || 0) < INSTALL_SNOOZE_MS; } catch { return false; }
  }

  function dismissInstallBanner() {
    const el = $('pwa-install-banner');
    if (el) el.remove();
    try { localStorage.setItem(INSTALL_DISMISSED, String(Date.now())); } catch { /* ignore */ }
  }

  async function promptInstall() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      try { await deferredInstallPrompt.userChoice; } catch { /* ignore */ }
      deferredInstallPrompt = null;
      dismissInstallBanner();
      refreshMenu();
      return;
    }
    toast(isIOSDevice()
      ? 'In Safari tocca Condividi → "Aggiungi alla schermata Home", poi apri PartVault dall\'icona.'
      : 'Dal menu del browser scegli "Installa app" o "Aggiungi a schermata Home".');
  }

  function renderInstallBanner(mode) {
    if (isStandaloneMode() || installSnoozed() || $('pwa-install-banner')) return;
    const bar = document.createElement('div');
    bar.id = 'pwa-install-banner';
    bar.className = 'pwa-install-banner';
    bar.setAttribute('role', 'note');

    const txt = document.createElement('div');
    txt.className = 'pwa-install-text';
    const acts = document.createElement('div');
    acts.className = 'pwa-install-acts';

    if (mode === 'prompt' && deferredInstallPrompt) {
      txt.textContent = 'Installa PartVault: si apre dall\'icona come un\'app, a schermo intero e anche senza rete.';
      const bInst = document.createElement('button');
      bInst.type = 'button';
      bInst.className = 'btn btn-sm btn-primary';
      bInst.textContent = 'Installa';
      bInst.addEventListener('click', promptInstall);
      acts.appendChild(bInst);
    } else if (mode === 'ios') {
      txt.textContent = 'Per usarla come app: tocca Condividi, poi "Aggiungi alla schermata Home" e apri dall\'icona.';
    } else {
      txt.textContent = 'Per usarla come app: menu del browser → "Installa app" o "Aggiungi a schermata Home".';
    }
    const bClose = document.createElement('button');
    bClose.type = 'button';
    bClose.className = 'btn btn-sm';
    bClose.textContent = 'Non ora';
    bClose.addEventListener('click', dismissInstallBanner);
    acts.appendChild(bClose);
    bar.append(txt, acts);

    const hero = $('pv-hero');
    const stage = document.querySelector('.main-stage');
    if (hero && hero.parentElement) hero.parentElement.insertBefore(bar, hero.nextSibling);
    else if (stage) stage.insertBefore(bar, stage.firstChild);
    else document.body.appendChild(bar);
  }

  function setupNativeDisplaySupport() {
    const syncStandaloneClass = () => {
      const standalone = isStandaloneMode();
      document.body.classList.toggle('is-standalone', standalone);
      if (standalone) {
        const b = $('pwa-install-banner');
        if (b) b.remove();
      }
      refreshMenu();
    };
    syncStandaloneClass();
    if (window.matchMedia) {
      const mq = window.matchMedia('(display-mode: standalone)');
      if (mq && mq.addEventListener) mq.addEventListener('change', syncStandaloneClass);
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      refreshMenu();
      renderInstallBanner('prompt');
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      const b = $('pwa-install-banner');
      if (b) b.remove();
      refreshMenu();
      toast('PartVault installata: aprila dall\'icona sulla schermata Home.', 'success');
    });
    if (!isStandaloneMode()) {
      setTimeout(() => {
        if (isStandaloneMode() || $('pwa-install-banner') || !isUnlocked()) return;
        if (isIOSDevice()) renderInstallBanner('ios');
        else if (window.innerWidth <= 900) renderInstallBanner('generic');
      }, 2500);
    }
  }

  // ---------------------------------------------------------------------------
  // Aggiornamenti SW: sicuri, mai distruttivi durante il lavoro
  // ---------------------------------------------------------------------------
  let pinInteracted = false;

  function hasWorkInProgress() {
    if (!isUnlocked()) {
      const pinInp = $('lock-pin-input');
      if (pinInteracted || (pinInp && pinInp.value.length > 0)) return true;
      return false;
    }
    const ed = $('editor-modal');
    if (ed && !ed.classList.contains('hidden')) return true;
    const isDockedSummary = document.body.classList.contains('pv-detail-open');
    if (document.querySelector(isDockedSummary ? '.modal-backdrop:not(.hidden):not(#part-summary-modal), .lightbox:not(.hidden), .cmd-backdrop:not(.hidden)' : '.modal-backdrop:not(.hidden), .lightbox:not(.hidden), .cmd-backdrop:not(.hidden)')) return true;
    const scan = $('pwa-scan');
    if (scan && !scan.classList.contains('hidden')) return true;
    const cm = $('pv-color-matcher');
    if (cm && !cm.classList.contains('hidden')) return true;
    const sr = $('pv-spool-rec');
    if (sr && !sr.classList.contains('hidden')) return true;
    return !!document.querySelector('.pv-sheet-backdrop.pv-open');
  }

  let waitingSwWorker = null;
  let updateDismissedForWorker = null;

  function applyWaitingUpdate() {
    if (swReloading) return;
    swReloading = true;
    const bar = $('pwa-update');
    if (bar) bar.remove();
    if (waitingSwWorker && waitingSwWorker.state === 'installed') {
      try { waitingSwWorker.postMessage({ type: 'SKIP_WAITING' }); } catch { /* ignore */ }
      setTimeout(() => location.reload(), 900);
    } else {
      location.reload();
    }
  }

  function showUpdateBanner(worker = null) {
    if (worker) {
      if (worker.state === 'activated' || worker.state === 'redundant') return;
      if (updateDismissedForWorker === worker) return;
      waitingSwWorker = worker;
    }
    if (swReloading || $('pwa-update')) return;
    const bar = document.createElement('div');
    bar.id = 'pwa-update';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>Nuova versione pronta.</span>' +
      '<button type="button" class="btn btn-sm" id="pwa-update-later">Dopo</button>' +
      '<button type="button" class="btn btn-sm btn-primary" id="pwa-update-go">Aggiorna</button>';
    document.body.appendChild(bar);
    $('pwa-update-go').addEventListener('click', applyWaitingUpdate);
    $('pwa-update-later').addEventListener('click', () => {
      updateDismissedForWorker = waitingSwWorker;
      bar.remove();
    });
  }

  function handleWaitingWorker(worker) {
    if (!worker || worker.state !== 'installed') return;
    if (!navigator.serviceWorker.controller || worker === navigator.serviceWorker.controller) return;
    waitingSwWorker = worker;
    if (performance.now() < 12000 && !hasWorkInProgress()) {
      applyWaitingUpdate();
    } else {
      showUpdateBanner(worker);
    }
  }

  function registerServiceWorker() {
    if (window.__TAURI__ || window.__TAURI_INTERNALS__) return;
    if (!('serviceWorker' in navigator)) return;
    const isSecure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isSecure) return;

    const hadController = !!navigator.serviceWorker.controller;
    let reloadedOnCtrl = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloadedOnCtrl) return;
      if (swReloading || !hasWorkInProgress()) {
        reloadedOnCtrl = true;
        swReloading = true;
        location.reload();
        return;
      }
      showUpdateBanner();
    });

    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      if (reg.waiting && reg.waiting.state === 'installed') handleWaitingWorker(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            handleWaitingWorker(nw);
          }
        });
      });
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    }).catch((err) => console.warn('Service worker non registrato:', err));
  }

  // ---------------------------------------------------------------------------
  // Link d'invito, Shortcuts e Condivisione in ingresso da Android
  // ---------------------------------------------------------------------------
  async function applyPendingInvite() {
    let code = '';
    try { code = sessionStorage.getItem(PENDING_INVITE) || ''; } catch { /* ignore */ }
    if (!code) return;
    try { sessionStorage.removeItem(PENDING_INVITE); } catch { /* ignore */ }
    goView('settings');
    await waitUntil(() => !$('view-settings').classList.contains('hidden') && !!$('s-invite-code-input'), 2500, 40);
    const secTab = document.querySelector('#settings-tabs [data-settings-tab="security"]');
    if (secTab) secTab.click();
    setField('s-invite-code-input', code);
    const btn = $('btn-apply-invite');
    if (btn) {
      btn.scrollIntoView({ block: 'center' });
      btn.click();
    }
  }

  async function applyPendingAction() {
    let act = null;
    try { act = JSON.parse(sessionStorage.getItem(PENDING_ACTION) || 'null'); } catch { act = null; }
    if (!act) return;
    try { sessionStorage.removeItem(PENDING_ACTION); } catch { /* ignore */ }
    if (act.action === 'new-part') {
      const btn = $('btn-new-part');
      if (btn) btn.click();
    } else if (act.view && ['dashboard', 'catalog', 'queue', 'filaments', 'assets', 'settings'].includes(act.view)) {
      goView(act.view);
    }
  }

  async function applyPendingProtocol() {
    let raw = '';
    try { raw = sessionStorage.getItem(PENDING_PROTOCOL) || ''; } catch { raw = ''; }
    if (!raw) return;
    try { sessionStorage.removeItem(PENDING_PROTOCOL); } catch { /* ignore */ }
    const cleaned = String(raw).trim().replace(/^web\+partvault:\/\//i, '').replace(/^\/+/, '');
    if (!cleaned) return;
    const segs = cleaned.split('/').map((s) => {
      try { return decodeURIComponent(s); } catch { return s; }
    });
    const kind = (segs[0] || '').toLowerCase();
    const target = segs.slice(1).join('/');
    if (kind === 'part' && target && window.PVApp && typeof window.PVApp.openPart === 'function') {
      const exists = (window.PVApp.parts() || []).some((p) => p.id === target);
      if (exists) {
        window.PVApp.openPart(target);
      } else {
        toast(`Ricambio "${target}" non trovato in archivio.`, 'info');
      }
    } else if (kind === 'view' && ['dashboard', 'catalog', 'queue', 'filaments', 'assets', 'settings'].includes(target.toLowerCase())) {
      goView(target.toLowerCase());
    } else if (kind === 'new') {
      const btn = $('btn-new-part');
      if (btn) btn.click();
    }
  }

  const BRANDS = [
    ['Bambu Lab', /bambu\s*lab|bambulab/i], ['Sunlu', /\bsunlu\b/i], ['eSUN', /\besun\b/i],
    ['Polymaker', /\bpolymaker|polylite|polyterra|polymax|fiberon\b/i], ['Prusament', /\bprusament|prusa\b/i],
    ['Elegoo', /\belegoo\b/i], ['Eryone', /\beryone\b/i], ['Creality', /\bcreality|hyper\s*pla\b/i],
    ['Overture', /\boverture\b/i], ['Anycubic', /\banycubic\b/i], ['Jayo', /\bjayo\b/i],
    ['Geeetech', /\bgeeetech\b/i], ['Fiberlogy', /\bfiberlogy\b/i]
  ];
  const MATERIALS = [
    ['PAHT-CF', /paht[\s-]*cf/i], ['PA6-CF', /pa6[\s-]*cf/i], ['PA-CF', /pa[\s-]*cf|nylon[\s-]*cf/i],
    ['PETG-CF', /petg[\s-]*cf/i], ['PETG-GF', /petg[\s-]*gf/i], ['PLA-CF', /pla[\s-]*cf/i],
    ['PLA Matte', /pla[\s-]*matte|matte[\s-]*pla/i], ['PLA Silk', /pla[\s-]*silk|silk[\s-]*pla/i],
    ['PLA+', /pla\+|pla\s*plus|pla\s*pro/i], ['PETG', /\bpetg\b/i], ['ASA', /\basa\b/i],
    ['ABS+', /\babs\+/i], ['ABS', /\babs\b/i], ['TPU 95A', /\btpu\b/i],
    ['PC', /\bpolycarbonate\b|\bpc[\s-]*blend\b/i], ['PLA', /\bpla\b/i]
  ];
  const COLORS = [
    ['Nero', '#1a1d22', /\b(black|nero|charcoal|jet\s*black|obsidian)\b/i],
    ['Bianco', '#f3f4f6', /\b(white|bianco|jade\s*white|ivory|avorio)\b/i],
    ['Antracite', '#374151', /\b(anthracite|antracite|dark\s*gr[ae]y|titan\s*gr[ae]y|graphite)\b/i],
    ['Grigio', '#6b7280', /\b(gr[ae]y|grigio|silver|argento)\b/i],
    ['Rosso', '#dc2626', /\b(red|rosso|scarlet|crimson|ruby)\b/i],
    ['Arancione', '#ea580c', /\b(orange|arancione)\b/i],
    ['Giallo', '#eab308', /\b(yellow|giallo|gold|oro)\b/i],
    ['Verde', '#16a34a', /\b(green|verde|lime|olive)\b/i],
    ['Blu', '#2563eb', /\b(blue|blu|navy|cobalt|cyan|azzurro)\b/i],
    ['Viola', '#7c3aed', /\b(purple|viola|violet|lilac)\b/i],
    ['Rosa', '#f472b6', /\b(pink|rosa|magenta)\b/i],
    ['Marrone', '#6b4423', /\b(brown|marrone|wood|legno|bronze|bronzo)\b/i],
    ['Trasparente', '#e2e8f0', /\b(transparent|trasparente|clear|natural)\b/i]
  ];
  const TARES = { 'Bambu Lab': 250, 'Sunlu': 135, 'eSUN': 160, 'Polymaker': 140, 'Prusament': 201 };

  async function applyPendingShare() {
    let share = null;
    try { share = JSON.parse(sessionStorage.getItem(PENDING_SHARE) || 'null'); } catch { share = null; }
    if (!share) return;
    try { sessionStorage.removeItem(PENDING_SHARE); } catch { /* ignore */ }

    let url = share.url || '';
    if (!url) {
      const mm = /(https?:\/\/[^\s]+)/i.exec(share.text || '');
      if (mm) url = mm[1];
    }
    const hay = `${share.title} ${share.text} ${url}`;
    const brand = (BRANDS.find(([, rx]) => rx.test(hay)) || [''])[0];
    const mat = (MATERIALS.find(([, rx]) => rx.test(hay)) || [''])[0];
    const col = COLORS.find(([, , rx]) => rx.test(hay));

    goView('filaments');
    await waitUntil(() => !$('view-filaments').classList.contains('hidden') && !!$('btn-new-filament'), 2500, 40);
    $('btn-new-filament').click();
    await waitUntil(() => !$('filament-modal').classList.contains('hidden') && !!$('fil-model'), 2500, 40);
    setField('fil-model', brand);
    setField('fil-type', mat);
    if (col) { setField('fil-color-name', col[0]); setField('fil-color-hex', col[1]); }
    setField('fil-purchase-url', url);
    if (brand && TARES[brand]) setField('fil-tare-g', String(TARES[brand]));
    const regen = $('btn-fil-regen-code');
    if (regen && brand && mat && col) regen.click();
    toast(brand || mat || col ? 'Dati prodotto letti dal link: controlla e salva.' : 'Link salvato: completa marca, materiale e colore.');
  }

  // ---------------------------------------------------------------------------
  // 1) CONDIVISIONE NATIVA FOTO + SCHEDA SU WHATSAPP (navigator.share con File)
  // ---------------------------------------------------------------------------
  function formatMoneyIT(val) {
    if (val === '' || val === null || val === undefined || isNaN(Number(val))) return 'Su richiesta';
    return '€ ' + Number(val).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function buildWhatsAppPartText(part) {
    const brandModel = part.model ? `${part.brand || ''} — ${part.model}`.trim() : (part.brand || '');
    const lines = [
      `*${part.name || 'Prodotto'}*`,
      brandModel,
      PVAttrezzi.altri(part).length ? `Va bene anche per ${PVAttrezzi.testo(PVAttrezzi.altri(part))}` : '',
      part.dimensions ? `Dimensioni: ${part.dimensions}` : '',
      `Prezzo: *${formatMoneyIT(part.price)}*`
    ].filter(Boolean);
    const clientDesc = String(part.clientNotes || '').trim();
    if (clientDesc) {
      lines.push('', clientDesc);
    }
    return lines.join('\n');
  }

  async function sharePartNative(partId, triggerBtn = null) {
    if (!partId) return;
    if (window.PVClientCardShare && typeof window.PVClientCardShare.open === 'function') {
      buzz(8);
      await window.PVClientCardShare.open(partId);
      return;
    }
    if (typeof PartDB === 'undefined') return;
    buzz(8);
    const prevHtml = triggerBtn ? triggerBtn.innerHTML : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.classList.add('pv-btn-loading');
    }
    try {
      const part = await PartDB.getPart(partId);
      if (!part) { toast('Scheda articolo non trovata.'); return; }

      const text = buildWhatsAppPartText(part);
      const title = `${part.name || part.id} (${part.id})`;
      const photos = Array.isArray(part.photos) ? part.photos : [];
      const cover = photos.find((p) => p && p.isCover) || photos[0] || null;
      let shareFile = null;

      if (cover && cover.id) {
        const rec = await PartDB.getFile(cover.id).catch(() => null);
        if (rec && rec.blob) {
          const mime = rec.mime || rec.blob.type || 'image/jpeg';
          const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
          const safeName = (cover.name || `${part.id}.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');
          try {
            shareFile = new File([rec.blob], safeName, { type: mime });
          } catch { shareFile = null; }
        }
      }

      if (navigator.share) {
        if (shareFile && navigator.canShare && navigator.canShare({ files: [shareFile] })) {
          await navigator.share({ title, text, files: [shareFile] });
          return;
        }
        await navigator.share({ title, text });
        return;
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        toast('Scheda copiata negli appunti per WhatsApp!', 'success');
      } else {
        toast('Condivisione non supportata su questo browser.');
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      console.warn('Condivisione nativa:', err);
      toast('Impossibile condividere: riprova o usa Copia riepilogo.');
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.classList.remove('pv-btn-loading');
        if (prevHtml) triggerBtn.innerHTML = prevHtml;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2) SCANNER QR CON TORCIA (torch) + DECODER JS LOCALE PER IPHONE/SAFARI
  // ---------------------------------------------------------------------------
  function buildScanner() {
    const bar = document.querySelector('.command-bar-right');
    if (bar && !$('pwa-btn-scan')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'pwa-btn-scan';
      b.className = 'btn btn-xs pwa-scan-btn staff-only';
      b.title = 'Scansiona etichetta QR';
      b.setAttribute('aria-label', 'Scansiona etichetta QR');
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>';
      b.addEventListener('click', openScanner);
      bar.insertBefore(b, bar.firstChild);
    }

    const wrap = document.createElement('div');
    wrap.id = 'pwa-scan';
    wrap.className = 'pwa-scan hidden';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Scansiona etichetta QR');
    wrap.innerHTML = `
      <div class="pwa-scan-top">
        <strong>Scansiona</strong>
        <div class="pwa-scan-top-acts">
          <button type="button" class="btn btn-sm pwa-torch-btn hidden" id="pwa-scan-torch" aria-label="Accendi o spegni torcia" aria-pressed="false">${ICON.torch}<span>Torcia</span></button>
          <button type="button" class="btn btn-sm" id="pwa-scan-close">Chiudi</button>
        </div>
      </div>
      <div class="pv-scan-hub-tabs" role="tablist" aria-label="Modalità scansione">
        <button type="button" class="pv-scan-hub-tab active" data-hub="qr">${ICON.scan}<span>Codice</span></button>
        <button type="button" class="pv-scan-hub-tab" data-hub="spool">${ICON.spool}<span>Bobina</span></button>
        <button type="button" class="pv-scan-hub-tab" data-hub="color">${ICON.pipette}<span>Colore</span></button>
      </div>
      <div class="pwa-scan-stage">
        <video id="pwa-scan-video" playsinline muted autoplay></video>
        <div class="pwa-scan-frame" aria-hidden="true"><span class="pwa-scan-laser"></span></div>
        <div id="pwa-scan-engine" class="pwa-scan-engine hidden"></div>
        <div id="pwa-scan-msg" class="pwa-scan-msg hidden"></div>
      </div>
      <form id="pwa-scan-form" class="pwa-scan-form" autocomplete="off">
        <label for="pwa-scan-code">Oppure scrivi il codice</label>
        <div class="pwa-scan-row">
          <input id="pwa-scan-code" class="form-control" type="text" placeholder="PAN-MON-001" autocapitalize="characters" enterkeyhint="go">
          <button type="submit" class="btn btn-primary">Apri</button>
        </div>
      </form>`;
    document.body.appendChild(wrap);
    $('pwa-scan-close').addEventListener('click', closeScanner);
    wrap.querySelectorAll('.pv-scan-hub-tab').forEach((tb) => {
      tb.addEventListener('click', () => {
        const mode = tb.dataset.hub;
        if (mode === 'spool') {
          closeScanner();
          if (window.PVSpoolRecognizer) window.PVSpoolRecognizer.open({ tab: 'local', onClose: updateModalState });
        } else if (mode === 'color') {
          closeScanner();
          openColorMatcher({ mode: 'match' });
        }
      });
    });
    $('pwa-scan-torch').addEventListener('click', toggleScanTorch);
    $('pwa-scan-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('pwa-scan-code').value;
      closeScanner();
      openCode(v);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('pwa-scan').classList.contains('hidden')) {
        e.stopPropagation();
        closeScanner();
      }
    }, true);
  }

  function scanMsg(text) {
    const el = $('pwa-scan-msg');
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
  }

  async function toggleScanTorch() {
    if (!scanStream) return;
    const track = scanStream.getVideoTracks()[0];
    if (!track) return;
    const next = !scanTorchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      scanTorchOn = next;
      const btn = $('pwa-scan-torch');
      if (btn) {
        btn.classList.toggle('pv-torch-on', scanTorchOn);
        btn.setAttribute('aria-pressed', String(scanTorchOn));
      }
      buzz(8);
    } catch {
      toast('Torcia non supportata da questa fotocamera.');
    }
  }

  let scanSessionId = 0;

  async function openScanner() {
    const mySession = ++scanSessionId;
    $('pwa-scan').classList.remove('hidden');
    lockPortraitOrientation(true);
    if ('wakeLock' in navigator && !wakeLockSentinel) { navigator.wakeLock.request('screen').then((s) => { wakeLockSentinel = s; s.addEventListener('release', () => { wakeLockSentinel = null; }); }).catch(() => {}); }
    $('pwa-scan-code').value = '';
    scanTorchOn = false;
    const tBtn = $('pwa-scan-torch');
    if (tBtn) { tBtn.classList.add('hidden'); tBtn.classList.remove('pv-torch-on'); tBtn.setAttribute('aria-pressed', 'false'); }
    const engEl = $('pwa-scan-engine');
    if (engEl) engEl.classList.add('hidden');
    scanMsg('');
    updateModalState();

    let useNativeDetector = false;
    let supportedNativeFormats = ['qr_code'];
    const wantedFormats = ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];
    if ('BarcodeDetector' in window) {
      try {
        const avail = await window.BarcodeDetector.getSupportedFormats();
        const filtered = wantedFormats.filter((f) => avail.includes(f));
        if (filtered.length > 0) {
          supportedNativeFormats = filtered;
          useNativeDetector = true;
        }
      } catch { useNativeDetector = false; }
    }
    if (!useNativeDetector && !window.QRCodeDecoder && window.PVLazy) {
      try { await window.PVLazy.load(['qr_decoder.js', 'barcode1d.js']); } catch { /* ignore */ }
    }
    const useJsFallback = !useNativeDetector && typeof window.QRCodeDecoder === 'object' && typeof window.QRCodeDecoder.decode === 'function';

    if (!useNativeDetector && !useJsFallback) {
      scanMsg('Lettura automatica non disponibile su questo browser. Scrivi il codice dell\'etichetta qui sotto.');
      requestAnimationFrame(() => $('pwa-scan-code').focus());
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      scanMsg('Fotocamera non disponibile (verifica connessione HTTPS). Scrivi il codice qui sotto.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });
    } catch {
      if (mySession === scanSessionId) {
        scanMsg('Permesso fotocamera negato. Consentilo dalle impostazioni del browser, oppure scrivi il codice qui sotto.');
      }
      return;
    }
    if (mySession !== scanSessionId || $('pwa-scan').classList.contains('hidden')) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    scanStream = stream;

    const track = scanStream.getVideoTracks()[0];
    if (track && typeof track.getCapabilities === 'function') {
      try {
        const caps = track.getCapabilities();
        if (caps && caps.torch && tBtn) tBtn.classList.remove('hidden');
      } catch { /* ignore */ }
    }

    const video = $('pwa-scan-video');
    video.srcObject = scanStream;
    try { await video.play(); } catch { /* ignore */ }

    if (engEl) {
      const has1D = useNativeDetector && supportedNativeFormats.some((f) => f !== 'qr_code');
      engEl.textContent = has1D ? 'Inquadra un QR o un codice a barre' : 'Inquadra un codice QR';
      engEl.classList.remove('hidden');
    }

    if (useNativeDetector) {
      const detector = new window.BarcodeDetector({ formats: supportedNativeFormats });
      const tickNative = async () => {
        if (!scanStream) return;
        try {
          if (video.readyState >= 2) {
            const codes = await detector.detect(video);
            if (codes && codes[0] && codes[0].rawValue) {
              buzz([15, 35, 25]);
              const val = codes[0].rawValue;
              const frm = document.querySelector('#pwa-scan .pwa-scan-frame');
              if (frm) frm.classList.add('pv-scan-ok');
              setTimeout(() => {
                if (frm) frm.classList.remove('pv-scan-ok');
                closeScanner();
                openCode(val);
              }, 180);
              return;
            }
          }
        } catch { /* fotogramma non leggibile */ }
        scanTimer = setTimeout(tickNative, 190);
      };
      tickNative();
    } else {
      if (!scanCanvas) {
        scanCanvas = document.createElement('canvas');
        scanCanvas.width = 360;
        scanCanvas.height = 360;
        scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
      }
      const tickJs = () => {
        if (!scanStream) return;
        try {
          if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && scanCtx) {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            const side = Math.floor(Math.min(vw, vh) * 0.78);
            const sx = Math.floor((vw - side) / 2);
            const sy = Math.floor((vh - side) / 2);
            scanCtx.drawImage(video, sx, sy, side, side, 0, 0, 360, 360);
            const img = scanCtx.getImageData(0, 0, 360, 360);
            const decoded = window.QRCodeDecoder.decode(img.data, 360, 360);
            if (decoded) {
              buzz([15, 35, 25]);
              const frm = document.querySelector('#pwa-scan .pwa-scan-frame');
              if (frm) frm.classList.add('pv-scan-ok');
              setTimeout(() => {
                if (frm) frm.classList.remove('pv-scan-ok');
                closeScanner();
                openCode(decoded);
              }, 180);
              return;
            }
          }
        } catch { /* ignore frame error */ }
        scanTimer = setTimeout(tickJs, 210);
      };
      tickJs();
    }
  }

  function closeScanner() {
    scanSessionId++;
    if (scanTimer) { clearTimeout(scanTimer); scanTimer = null; }
    if (scanStream) {
      const track = scanStream.getVideoTracks()[0];
      if (track && scanTorchOn) {
        try { track.applyConstraints({ advanced: [{ torch: false }] }); } catch { /* ignore */ }
      }
      scanStream.getTracks().forEach((t) => t.stop());
      scanStream = null;
    }
    scanTorchOn = false;
    const v = $('pwa-scan-video');
    if (v) v.srcObject = null;
    $('pwa-scan').classList.add('hidden');
    lockPortraitOrientation(false);
    if (!wakeLockWanted && wakeLockSentinel) { try { wakeLockSentinel.release(); } catch {} wakeLockSentinel = null; }
    updateModalState();
  }

  async function openCode(raw) {
    const code = String(raw || '').trim();
    if (!code) return;
    if (window.PVWorkshopFeedback) window.PVWorkshopFeedback.beep('ok');
    let isFilament = false;
    let isKnownBarcode = false;
    try {
      const fils = (await Platform.getStorage('filaments_v1', [])) || [];
      const low = code.toLowerCase();
      isFilament = fils.some((f) => f && !f.deleted && String(f.code || '').toLowerCase() === low);
      isKnownBarcode = fils.some((f) => f && !f.deleted && String(f.barcode || '').trim().toLowerCase() === low);
    } catch { /* ignore */ }

    if ((isKnownBarcode || /^[0-9]{8,14}$/.test(code)) && typeof window.PartVaultBarcodeLookup === 'function') {
      await window.PartVaultBarcodeLookup(code, { openModalIfNew: true });
      return;
    }

    const targetView = isFilament ? 'filaments' : 'catalog';
    goView(targetView);
    await waitUntil(() => !$('view-' + targetView).classList.contains('hidden'), 2000, 35);
    const input = $('search-input');
    input.readOnly = false;
    input.dataset.pvAllowSearchProgrammatic = '1';
    input.value = code;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(() => { delete input.dataset.pvAllowSearchProgrammatic; }, 300);
    await new Promise((r) => setTimeout(r, 140));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }

  // ---------------------------------------------------------------------------
  // 3) SHELL APP NATIVA (Barra, Hero, FAB, Menu ⋯, WakeLock, Back Stack, Swipe)
  // ---------------------------------------------------------------------------
  const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICON = {
    sync: SVG('<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>'),
    more: SVG('<circle cx="12" cy="5" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="12" cy="19" r="1.1"/>'),
    plus: SVG('<path d="M12 5v14M5 12h14"/>'),
    db: SVG('<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3"/>'),
    spool: SVG('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>'),
    eye: SVG('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
    theme: SVG('<path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"/>'),
    lock: SVG('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    cmd: SVG('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
    scan: SVG('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>'),
    pipette: SVG('<path d="M2 22l1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z"/>'),
    install: SVG('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
    share: SVG('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>'),
    torch: SVG('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'),
    sun: SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'),
    gloves: SVG('<path d="M18 11V6a2 2 0 0 0-4 0v4M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.3 16a2 2 0 0 1 2.9-2.8L6 13.5"/>'),
    filter: SVG('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>'),
    kit: SVG('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'),
    edit: SVG('<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>'),
    queue: SVG('<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'),
    qr: SVG('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2"/>'),
    del: SVG('<path d="M21 5H9l-7 7 7 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="M17 9l-6 6M11 9l6 6"/>'),
    ok: SVG('<path d="M20 6L9 17l-5-5"/>')
  };

  const VIEWS = {
    dashboard: { title: 'Dashboard' },
    catalog: { title: 'Ricambi', fab: ['btn-new-part', 'Nuovo ricambio'] },
    queue: { title: 'Ordini', fab: ['btn-new-job', 'Nuovo ordine'] },
    filaments: { title: 'Filamenti', fab: ['btn-new-filament', 'Nuova bobina'] },
    assets: { title: 'Archivio' },
    settings: { title: 'Impostazioni' }
  };
  const mqShell = window.matchMedia('(max-width: 1180px)');
  const mqPhone = window.matchMedia('(max-width: 760px)');
  let fabTarget = null;
  let lastClientMode = false;
  const scrollByView = {};

  let iosHapticLabel = null;
  function triggerIosTaptic() {
    if (!isIOSDevice()) return;
    try {
      if (!iosHapticLabel && document.body) {
        const lbl = document.createElement('label');
        lbl.className = 'pv-ios-haptic';
        lbl.setAttribute('aria-hidden', 'true');
        const inp = document.createElement('input');
        inp.type = 'checkbox';
        inp.setAttribute('switch', '');
        inp.tabIndex = -1;
        lbl.appendChild(inp);
        document.body.appendChild(lbl);
        iosHapticLabel = lbl;
      }
      if (iosHapticLabel) iosHapticLabel.click();
    } catch { /* ignore */ }
  }
  const buzz = (p = 8) => {
    try {
      if (navigator.vibrate) {
        navigator.vibrate(p);
      } else {
        triggerIosTaptic();
      }
    } catch { /* ignore */ }
  };
  const anyModalOpen = () => !!document.querySelector(
    '.modal-backdrop:not(.hidden), .drawer-backdrop:not(.hidden), .lightbox:not(.hidden), .cmd-backdrop:not(.hidden), #pwa-scan:not(.hidden), #pv-color-matcher:not(.hidden), #pv-spool-rec:not(.hidden), .pv-sheet-backdrop.pv-open'
  );
  const textOf = (id) => (($(id) && $(id).textContent) || '').trim();

  async function toggleWakeLock() {
    if (!('wakeLock' in navigator)) {
      toast('Schermo sempre acceso non supportato su questo browser.');
      return;
    }
    if (wakeLockWanted && wakeLockSentinel) {
      wakeLockWanted = false;
      try { await wakeLockSentinel.release(); } catch { /* ignore */ }
      wakeLockSentinel = null;
      refreshMenu();
      toast('Schermo sempre acceso disattivato.');
      return;
    }
    wakeLockWanted = true;
    try {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; refreshMenu(); });
      refreshMenu();
      toast('Schermo sempre acceso attivo (ideale per inventario e pesatura).', 'success');
    } catch {
      wakeLockWanted = false;
      toast('Impossibile attivare Schermo sempre acceso.');
    }
  }

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && wakeLockWanted && !wakeLockSentinel && 'wakeLock' in navigator) {
      try {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; refreshMenu(); });
        refreshMenu();
      } catch { /* ignore */ }
    }
  });

  // ---- Gesto Indietro Android (history.pushState / popstate) ----
  let backSentinelPushed = false;
  let suppressPopHandler = false;

  // Sul telefono il pannello rapido di un ricambio copre lo schermo: Indietro chiude lui, non l'app
  const pannelloRapido = () => {
    const el = $('catalog-detail-panel');
    return !!el && !el.classList.contains('hidden') && getComputedStyle(el).position === 'fixed';
  };
  const menuPiu = () => !!document.querySelector('.pv-fab-voci.aperto');
  const qualcosaAperto = () => anyModalOpen() || pannelloRapido() || menuPiu();
  // Rimandato: chi chiude una finestra per aprirne un'altra lo fa nello stesso istante
  const aggiornaIndietro = () => { setTimeout(syncBackHistory, 0); };

  function syncBackHistory() {
    const open = qualcosaAperto();
    if (open && !backSentinelPushed) {
      try {
        history.pushState({ pvOverlay: true }, '', location.href);
        backSentinelPushed = true;
      } catch { /* ignore */ }
    } else if (!open && backSentinelPushed) {
      backSentinelPushed = false;
      if (history.state && history.state.pvOverlay) {
        suppressPopHandler = true;
        try { history.back(); } catch { suppressPopHandler = false; }
        setTimeout(() => { suppressPopHandler = false; }, 120);
      }
    }
  }

  function closeTopmostOverlay() {
    if (window.PVClientCardShare && window.PVClientCardShare.isOpen()) { window.PVClientCardShare.close(); return true; }
    if (window.PVSpoolRecognizer && window.PVSpoolRecognizer.isOpen()) { window.PVSpoolRecognizer.close(); return true; }
    if (window.PVColorMatcher && window.PVColorMatcher.isOpen()) { window.PVColorMatcher.close(); return true; }
    if ($('pv-incoming-files-modal') && !$('pv-incoming-files-modal').classList.contains('hidden')) { closeIncomingFilesModal(); return true; }
    if ($('pwa-scan') && !$('pwa-scan').classList.contains('hidden')) { closeScanner(); return true; }
    if ($('pv-card-sheet') && $('pv-card-sheet').classList.contains('pv-open')) { closeCardSheet(); return true; }
    if ($('pv-filters-sheet') && $('pv-filters-sheet').classList.contains('pv-open')) { closeFiltersSheet(); return true; }
    if ($('pv-menu') && $('pv-menu').classList.contains('pv-open')) { closeMenu(); return true; }
    if (anyModalOpen()) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return true;
    }
    if (menuPiu()) { toggleFabMenu(false); return true; }
    if (pannelloRapido()) {
      if (window.PVApp && window.PVApp.closeQuickPanel) window.PVApp.closeQuickPanel();
      return true;
    }
    return false;
  }

  window.addEventListener('popstate', () => {
    if (suppressPopHandler) { suppressPopHandler = false; return; }
    backSentinelPushed = false;
    if (qualcosaAperto()) {
      closeTopmostOverlay();
      setTimeout(() => {
        if (qualcosaAperto()) syncBackHistory();
      }, 60);
    }
  });

  // ---- Build Native Shell ----
  function buildShell() {
    const bar = document.createElement('header');
    bar.id = 'pv-appbar';
    const brandImgEl = $('brand-logo-img');
    const initLogoSrc = (brandImgEl && brandImgEl.getAttribute('src') && brandImgEl.getAttribute('src').startsWith('data:'))
      ? brandImgEl.getAttribute('src')
      : 'icons/icon-192.png';
    bar.innerHTML = `
      <img class="pv-logo" src="${initLogoSrc}" alt="">
      <div class="pv-bar-title" id="pv-bar-title" role="heading" aria-level="1">Ricambi</div>
      <button type="button" class="pv-icon-btn" id="pv-act-sync" aria-label="Sincronizza con Google Drive">${ICON.sync}<span class="pv-dot"></span></button>
      <button type="button" class="pv-icon-btn" id="pv-act-more" aria-label="Altre azioni" aria-haspopup="dialog">${ICON.more}</button>
      <button type="button" class="pv-icon-btn" id="pv-act-exit">Esci</button>`;
    document.body.appendChild(bar);

    const hero = document.createElement('div');
    hero.id = 'pv-hero';
    hero.innerHTML = '<h1 id="pv-hero-title">Ricambi</h1><div class="pv-hero-sub" id="pv-hero-sub"><i></i><span id="pv-hero-status"></span></div>';
    const stage = document.querySelector('.main-stage');
    const cmd = document.querySelector('.command-bar');
    if (stage) stage.insertBefore(hero, cmd || stage.firstChild);

    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'pv-fab';
    fab.className = 'hidden';
    fab.innerHTML = `${ICON.plus}<span class="pv-fab-label"></span>`;
    document.body.appendChild(fab);
    buildFabMenu();

    const ptr = document.createElement('div');
    ptr.id = 'pv-ptr';
    ptr.setAttribute('aria-hidden', 'true');
    ptr.innerHTML = ICON.sync;
    document.body.appendChild(ptr);

    const back = document.createElement('div');
    back.className = 'pv-sheet-backdrop';
    back.id = 'pv-menu';
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-label', 'Altre azioni');
    back.innerHTML = `
      <div class="pv-sheet">
        <div class="pv-sheet-head"><img src="icons/icon-192.png" alt=""><div><strong id="pv-menu-company"></strong><small id="pv-menu-meta"></small></div></div>
        <button type="button" class="pv-sheet-item" data-pv="scan">${ICON.scan}<span>Scansiona etichetta QR</span></button>
        <button type="button" class="pv-sheet-item" data-pv="colormatch">${ICON.pipette}<span>Campiona colore</span></button>
        <button type="button" class="pv-sheet-item" data-pv="spoolrec">${ICON.spool}<span>Riconosci bobina</span></button>
        <button type="button" class="pv-sheet-item" data-pv="assets">${ICON.db}<span>Archivio file e media</span></button>
        <button type="button" class="pv-sheet-item" data-pv="settings">${ICON.theme}<span>Impostazioni</span></button>
        <button type="button" class="pv-sheet-item" data-pv="gloves">${ICON.gloves}<span>Modalità guanti</span><small id="pv-menu-gloves">Spenta</small></button>
        <button type="button" class="pv-sheet-item" data-pv="client">${ICON.eye}<span>Vista Cliente</span></button>
        <button type="button" class="pv-sheet-item" data-pv="wakelock">${ICON.sun}<span>Schermo sempre acceso</span><small id="pv-menu-wake">Spento</small></button>
        <button type="button" class="pv-sheet-item" data-pv="theme">${ICON.theme}<span>Tema</span><small id="pv-menu-theme"></small></button>
        <button type="button" class="pv-sheet-item" data-pv="cmd">${ICON.cmd}<span>Comandi rapidi</span></button>
        <button type="button" class="pv-sheet-item" data-pv="install">${ICON.install}<span>Installa l'app</span></button>
        <button type="button" class="pv-sheet-item" data-pv="lock">${ICON.lock}<span>Blocca con PIN</span></button>
      </div>`;
    document.body.appendChild(back);

    const cardSheet = document.createElement('div');
    cardSheet.className = 'pv-sheet-backdrop';
    cardSheet.id = 'pv-card-sheet';
    cardSheet.setAttribute('role', 'dialog');
    cardSheet.setAttribute('aria-modal', 'true');
    cardSheet.setAttribute('aria-label', 'Azioni ricambio');
    cardSheet.innerHTML = `
      <div class="pv-sheet">
        <div class="pv-sheet-head pv-card-sheet-head"><div><strong id="pv-cs-title">Ricambio</strong><small id="pv-cs-code"></small></div></div>
        <button type="button" class="pv-sheet-item" data-cs="share">${ICON.share}<span>Condividi foto e scheda</span></button>
        <button type="button" class="pv-sheet-item" data-cs="edit">${ICON.edit}<span>Modifica</span></button>
        <button type="button" class="pv-sheet-item" data-cs="client">${ICON.eye}<span>Scheda cliente e PDF</span></button>
        <button type="button" class="pv-sheet-item" data-cs="queue">${ICON.queue}<span>Metti in coda di stampa</span></button>
        <button type="button" class="pv-sheet-item" data-cs="qr">${ICON.qr}<span>Stampa etichetta QR</span></button>
      </div>`;
    document.body.appendChild(cardSheet);

    const filtSheet = document.createElement('div');
    filtSheet.className = 'pv-sheet-backdrop';
    filtSheet.id = 'pv-filters-sheet';
    filtSheet.setAttribute('role', 'dialog');
    filtSheet.setAttribute('aria-modal', 'true');
    filtSheet.setAttribute('aria-label', 'Filtri e ordinamento');
    filtSheet.innerHTML = `
      <div class="pv-sheet pv-filters-inner">
        <div class="pv-filters-head">
          <strong id="pv-fs-title">Filtri e ordinamento</strong>
          <button type="button" class="btn btn-xs" id="pv-fs-reset">Azzera</button>
        </div>
        <div id="pv-fs-body" class="pv-filters-body"></div>
        <button type="button" class="btn btn-primary pv-fs-done" id="pv-fs-done">Mostra risultati</button>
      </div>`;
    document.body.appendChild(filtSheet);

    // Pulsante "Condividi Foto & Scheda" dentro Scheda Cliente (#client-modal)
    const copyWaBtn = $('btn-copy-whatsapp');
    if (copyWaBtn && copyWaBtn.parentElement && !$('pwa-cm-share') && !$('btn-send-whatsapp-card')) {
      const bShare = document.createElement('button');
      bShare.type = 'button';
      bShare.id = 'pwa-cm-share';
      bShare.className = 'btn btn-sm btn-primary pv-share-btn';
      bShare.innerHTML = `${ICON.share}<span>Condividi Foto &amp; Scheda</span>`;
      bShare.addEventListener('click', () => {
        const pid = textOf('cm-id');
        if (pid) sharePartNative(pid, bShare);
      });
      copyWaBtn.parentElement.insertBefore(bShare, copyWaBtn);
    }

    $('pv-act-sync').addEventListener('click', () => { buzz(); const b = $('btn-sync-now'); if (b) b.click(); });
    $('pv-act-exit').addEventListener('click', () => { const b = $('btn-exit-showroom'); if (b) b.click(); });
    $('pv-act-more').addEventListener('click', openMenu);
    if ($('btn-desktop-scan-hub')) $('btn-desktop-scan-hub').addEventListener('click', () => { buzz(8); openScanner(); });
    if ($('btn-force-pwa-refresh')) {
      $('btn-force-pwa-refresh').addEventListener('click', async () => {
        toast('Aggiornamento interfaccia in corso…', 'info');
        try {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.filter((k) => k.startsWith('pv-studio-')).map((k) => caches.delete(k)));
          }
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.unregister()));
          }
        } catch { /* ignore */ }
        location.reload();
      });
    }
    fab.addEventListener('click', () => {
      buzz(10);
      // Negli Ordini il "+" apre due scelte (ordine o kit); altrove crea subito.
      if (mqPhone.matches && currentView() === 'queue') { toggleFabMenu(); return; }
      const b = fabTarget && $(fabTarget);
      if (b) b.click();
    });
    back.addEventListener('click', (e) => { if (e.target === back) closeMenu(); });
    back.querySelectorAll('[data-pv]').forEach((item) => item.addEventListener('click', () => {
      const act = item.dataset.pv;
      closeMenu();
      setTimeout(() => {
        if (act === 'scan') openScanner();
        else if (act === 'colormatch') openColorMatcher({ mode: 'match' });
        else if (act === 'spoolrec') { if (window.PVSpoolRecognizer) window.PVSpoolRecognizer.open({ tab: 'local', onClose: updateModalState }); updateModalState(); }
        else if (act === 'assets') { const b = document.querySelector('#main-nav-tabs [data-view="assets"]'); if (b) b.click(); }
        else if (act === 'settings') { const b = document.querySelector('#main-nav-tabs [data-view="settings"]'); if (b) b.click(); }
        else if (act === 'gloves') { if (window.PVGloves) window.PVGloves.toggle(); }
        else if (act === 'client') $('btn-showroom-enter') && $('btn-showroom-enter').click();
        else if (act === 'wakelock') toggleWakeLock();
        else if (act === 'theme') $('btn-theme-toggle') && $('btn-theme-toggle').click();
        else if (act === 'cmd') $('btn-open-cmd-palette') && $('btn-open-cmd-palette').click();
        else if (act === 'install') promptInstall();
        else if (act === 'lock') $('btn-lock-now') && $('btn-lock-now').click();
      }, 130);
    }));

    cardSheet.addEventListener('click', (e) => { if (e.target === cardSheet) closeCardSheet(); });
    cardSheet.querySelectorAll('[data-cs]').forEach((btn) => btn.addEventListener('click', () => {
      const act = btn.dataset.cs;
      const pid = activeCardSheetPartId;
      closeCardSheet();
      if (!pid) return;
      setTimeout(() => {
        if (act === 'share') { sharePartNative(pid); return; }
        const map = { edit: 'edit', client: 'client-view', queue: 'add-queue', qr: 'print-qr' };
        const orig = document.querySelector(`#catalog-grid [data-part-id="${CSS.escape(pid)}"][data-action="${map[act]}"]`);
        if (orig) orig.click();
      }, 110);
    }));

    filtSheet.addEventListener('click', (e) => { if (e.target === filtSheet) closeFiltersSheet(); });
    $('pv-fs-done').addEventListener('click', closeFiltersSheet);
    $('pv-fs-reset').addEventListener('click', () => {
      const rBtn = $('btn-reset-filters');
      if (rBtn && !rBtn.classList.contains('hidden')) rBtn.click();
      else if (activeFilterSlot) {
        activeFilterSlot.selects.forEach((s) => {
          if (s.id === 'sort-select' || s.id === 'fil-sort-select') return;
          if (s.value !== '') { s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); }
        });
      }
      setTimeout(updateAllFilterBadges, 40);
    });
    const globalResetBtn = $('btn-reset-filters');
    if (globalResetBtn) {
      globalResetBtn.addEventListener('click', () => setTimeout(updateAllFilterBadges, 40));
    }

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (cardSheet.classList.contains('pv-open')) { e.stopPropagation(); closeCardSheet(); }
      else if (filtSheet.classList.contains('pv-open')) { e.stopPropagation(); closeFiltersSheet(); }
      else if (back.classList.contains('pv-open')) { e.stopPropagation(); closeMenu(); }
    }, true);

    document.querySelectorAll('#main-nav-tabs .nav-item').forEach((n) => {
      n.addEventListener('click', () => {
        buzz(6);
        const cur = document.body.dataset.pvView;
        if (cur && n.dataset.view === cur && window.scrollY > 10) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else if (cur) {
          scrollByView[cur] = window.scrollY || 0;
        }
      }, true);
    });

    const nav = $('main-nav-tabs');
    if (nav && !$('pv-nav-scan-center')) {
      const scanNavBtn = document.createElement('button');
      scanNavBtn.type = 'button';
      scanNavBtn.id = 'pv-nav-scan-center';
      scanNavBtn.className = 'nav-item pv-nav-scan-btn';
      scanNavBtn.title = 'Scansiona QR / Bobina / Colore (tieni premuto per + Nuovo ricambio)';
      scanNavBtn.setAttribute('aria-label', 'Scansiona QR, Bobina o Colore');
      scanNavBtn.innerHTML = `<span class="nav-item-left">${ICON.scan}<span>Scansiona</span></span>`;
      const filNav = nav.querySelector('[data-view="filaments"]');
      if (filNav) nav.insertBefore(scanNavBtn, filNav);
      else nav.appendChild(scanNavBtn);

      let lpTimer = null;
      let lpFired = false;
      scanNavBtn.addEventListener('pointerdown', () => {
        lpFired = false;
        lpTimer = setTimeout(() => {
          lpFired = true;
          buzz([12, 30, 12]);
          const bNew = $('btn-new-part');
          if (bNew) bNew.click();
        }, 520);
      });
      const clearLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
      scanNavBtn.addEventListener('pointerup', clearLp);
      scanNavBtn.addEventListener('pointercancel', clearLp);
      scanNavBtn.addEventListener('pointerleave', clearLp);
      scanNavBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (lpFired) { lpFired = false; return; }
        buzz(8);
        openScanner();
      });
    }
    if ($('queue-empty')) {
      new MutationObserver(updateView).observe($('queue-empty'), { attributes: true, attributeFilter: ['class'] });
    }
    // La vista cambia solo quando cambia la voce attiva: le altre classi dentro il menu non contano
    if (nav) new MutationObserver(() => { if (currentView() !== document.body.dataset.pvView) updateView(); }).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });

    lastClientMode = document.body.classList.contains('client-mode');
    new MutationObserver(() => {
      const cm = document.body.classList.contains('client-mode');
      if (cm !== lastClientMode) {
        lastClientMode = cm;
        updateView();
        updateAppBadge();
      }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

    const dot = $('sync-dot');
    if (dot) new MutationObserver(updateSync).observe(dot, { attributes: true, attributeFilter: ['class'] });
    const st = $('sync-status-text');
    if (st) new MutationObserver(updateSync).observe(st, { childList: true, characterData: true, subtree: true });

    document.querySelectorAll('.modal-backdrop, .drawer-backdrop, .lightbox, .cmd-backdrop, #pwa-scan').forEach((m) => {
      new MutationObserver(updateModalState).observe(m, { attributes: true, attributeFilter: ['class'] });
    });

    if ($('catalog-detail-panel')) new MutationObserver(aggiornaIndietro).observe($('catalog-detail-panel'), { attributes: true, attributeFilter: ['class'] });

    window.addEventListener('scroll', onScroll, { passive: true });
    setupPullToRefresh();
    setupSheetDrag();
    setupEditorBarAndTabs();
    setupCatalogCardsEnhancer();
    setupQueueSwipeAdvance();
    setupMobileFilterSheets();
    updateView();
    updateSync();
    refreshMenu();
  }

  // Scelte del pulsante "+" negli Ordini (telefono): nuovo ordine o nuovo kit.
  function buildFabMenu() {
    const velo = document.createElement('div');
    velo.className = 'pv-fab-velo';
    const box = document.createElement('div');
    box.className = 'pv-fab-voci';
    box.id = 'pv-fab-voci';
    box.innerHTML = `
      <button type="button" data-fab="btn-new-bundle">${ICON.kit}<span>Nuovo kit</span></button>
      <button type="button" data-fab="btn-new-job">${ICON.queue}<span>Nuovo ordine</span></button>`;
    document.body.append(velo, box);
    velo.addEventListener('click', () => toggleFabMenu(false));
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fab]');
      if (!b) return;
      toggleFabMenu(false);
      const target = $(b.dataset.fab);
      if (target) target.click();
    });
  }
  function toggleFabMenu(force) {
    const box = $('pv-fab-voci');
    const velo = document.querySelector('.pv-fab-velo');
    const fab = $('pv-fab');
    if (!box || !velo || !fab) return;
    const open = force === undefined ? !box.classList.contains('aperto') : force;
    box.classList.toggle('aperto', open);
    velo.classList.toggle('aperto', open);
    fab.setAttribute('aria-expanded', open ? 'true' : 'false');
    aggiornaIndietro();
  }

  function currentView() {
    const a = document.querySelector('#main-nav-tabs .nav-item.active');
    return (a && a.dataset.view) || 'dashboard';
  }

  function updateView() {
    const view = currentView();
    const meta = VIEWS[view] || VIEWS.catalog;
    const client = document.body.classList.contains('client-mode');
    const prev = document.body.dataset.pvView;
    if (prev !== view) {
      if (prev) scrollByView[prev] = window.scrollY || 0;
      document.body.dataset.pvView = view;
      const savedY = scrollByView[view] || 0;
      requestAnimationFrame(() => window.scrollTo(0, savedY));
      toggleFabMenu(false);
    }
    const title = client ? (textOf('client-brand-display') || 'Catalogo') : meta.title;
    if ($('pv-bar-title')) $('pv-bar-title').textContent = title;
    if ($('pv-hero-title')) $('pv-hero-title').textContent = meta.title;
    const fab = $('pv-fab');
    if (fab) {
      fabTarget = meta.fab ? meta.fab[0] : null;
      const isQueueEmpty = view === 'queue' && $('queue-empty') && !$('queue-empty').classList.contains('hidden');
      fab.classList.toggle('hidden', !meta.fab || isQueueEmpty);
      fab.querySelector('.pv-fab-label').textContent = meta.fab ? meta.fab[1] : '';
      fab.setAttribute('aria-label', meta.fab ? meta.fab[1] : '');
      if (fab.classList.contains('hidden')) toggleFabMenu(false);
    }
    updateAllFilterBadges();
  }

  function updateSync() {
    const dot = $('sync-dot');
    const state = !dot ? '' : dot.classList.contains('syncing') ? 'syncing'
      : dot.classList.contains('pending') ? 'pending' : dot.classList.contains('connected') ? 'connected' : '';
    const label = textOf('sync-status-text') || 'Archivio locale';
    const b = $('pv-act-sync');
    if (b) { b.dataset.state = state; b.title = label; }
    const sub = $('pv-hero-sub');
    if (sub) sub.dataset.state = state;
    if ($('pv-hero-status')) $('pv-hero-status').textContent = label;
    if (state !== 'syncing') finishPull();
  }

  function updateModalState() {
    const open = anyModalOpen();
    document.body.classList.toggle('pv-modal-open', open);
    syncBackHistory();
    if (typeof syncDynamicThemeColor === 'function') syncDynamicThemeColor();
  }

  let lastY = 0;
  function onScroll() {
    const y = window.scrollY || 0;
    document.body.classList.toggle('pv-scrolled', y > 28);
    if (y > 140 && y > lastY + 4) document.body.classList.add('pv-fab-mini');
    else if (y < lastY - 4 || y < 60) document.body.classList.remove('pv-fab-mini');
    lastY = y;
  }

  function refreshMenu() {
    const inst = document.querySelector('#pv-menu [data-pv="install"]');
    if (inst) inst.classList.toggle('hidden', isStandaloneMode());
    const wake = document.querySelector('#pv-menu [data-pv="wakelock"]');
    if (wake) wake.classList.toggle('hidden', !('wakeLock' in navigator));
    if ($('pv-menu-wake')) $('pv-menu-wake').textContent = wakeLockSentinel ? 'Attivo' : 'Spento';
  }

  function openMenu() {
    buzz(6);
    refreshMenu();
    $('pv-menu-company').textContent = textOf('brand-name-display') || 'PartVault Studio';
    const ver = (document.querySelector('.ver-pill') || {}).textContent || '';
    const op = textOf('sidebar-operator-label');
    $('pv-menu-meta').textContent = [op, ver].filter(Boolean).join(' · ');
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    $('pv-menu-theme').textContent = dark ? 'Scuro' : 'Chiaro';
    $('pv-menu').classList.add('pv-open');
    updateModalState();
  }

  function closeMenu() {
    $('pv-menu').classList.remove('pv-open');
    updateModalState();
  }

  let activeCardSheetPartId = '';

  function openCardSheet(partId, title) {
    activeCardSheetPartId = partId;
    $('pv-cs-title').textContent = title || partId;
    $('pv-cs-code').textContent = partId;
    $('pv-card-sheet').classList.add('pv-open');
    buzz(6);
    updateModalState();
  }

  function closeCardSheet() {
    $('pv-card-sheet').classList.remove('pv-open');
    updateModalState();
  }

  function enhanceCatalogCards() {
    const grid = $('catalog-grid');
    if (!grid) return;
    grid.querySelectorAll('.part-card').forEach((card) => {
      const acts = card.querySelector('.card-actions');
      if (!acts || acts.dataset.pvEnhanced === '1') return;
      const anyBtn = acts.querySelector('[data-part-id]');
      const partId = anyBtn ? anyBtn.dataset.partId : '';
      if (!partId) return;
      acts.dataset.pvEnhanced = '1';

      if (!document.body.classList.contains('client-mode')) {
        const bShare = document.createElement('button');
        bShare.type = 'button';
        bShare.className = 'btn btn-xs pv-card-share';
        bShare.title = 'Condividi foto e scheda su WhatsApp';
        bShare.dataset.pvShareId = partId;
        bShare.innerHTML = `${ICON.share}<span>Condividi</span>`;
        acts.insertBefore(bShare, acts.firstChild);

        const bMore = document.createElement('button');
        bMore.type = 'button';
        bMore.className = 'btn btn-xs pv-card-more';
        bMore.setAttribute('aria-label', 'Altre azioni');
        bMore.dataset.pvMoreId = partId;
        bMore.innerHTML = ICON.more;
        acts.appendChild(bMore);
      }
    });
  }

  function setupCatalogCardsEnhancer() {
    const grid = $('catalog-grid');
    if (!grid) return;
    new MutationObserver(enhanceCatalogCards).observe(grid, { childList: true });
    enhanceCatalogCards();

    grid.addEventListener('click', (e) => {
      const shareBtn = e.target.closest('[data-pv-share-id]');
      if (shareBtn) {
        e.preventDefault();
        e.stopPropagation();
        sharePartNative(shareBtn.dataset.pvShareId, shareBtn);
        return;
      }
      const moreBtn = e.target.closest('[data-pv-more-id]');
      if (moreBtn) {
        e.preventDefault();
        e.stopPropagation();
        const card = moreBtn.closest('.part-card');
        const t = card && card.querySelector('.card-title') ? card.querySelector('.card-title').textContent.trim() : '';
        openCardSheet(moreBtn.dataset.pvMoreId, t);
        return;
      }
      if (!mqPhone.matches) return;
      if (e.target.closest('button, a, input, select, .quote-check, .stock-step-btn, .card-3d-pill')) return;
      const card = e.target.closest('.part-card');
      if (card) buzz(5); // app.js handleCatalogClick apre automaticamente la Scheda Riassuntiva (o Vista Cliente)
    });
  }

  function setupQueueSwipeAdvance() {
    const qList = $('queue-list');
    if (!qList) return;
    let sw = null;

    const decorateSwipeHint = () => {
      try { if (localStorage.getItem('pv_qswipe_seen') === '1') return; } catch { /* ignore */ }
      if (!mqShell.matches) return;
      if (qList.querySelector('.pv-swipe-hint')) return;
      const first = qList.querySelector('.queue-card.st-queued, .queue-card.st-printing');
      if (!first) return;
      const hint = document.createElement('div');
      hint.className = 'pv-swipe-hint';
      hint.textContent = 'Scorri verso destra per avanzare stato →';
      first.appendChild(hint);
    };
    new MutationObserver(decorateSwipeHint).observe(qList, { childList: true });
    decorateSwipeHint();

    qList.addEventListener('touchstart', (e) => {
      if (!mqShell.matches || e.touches.length !== 1) return;
      if (e.target.closest('button, a, input, select')) return;
      const card = e.target.closest('.queue-card.st-queued, .queue-card.st-printing');
      if (!card) return;
      const nextBtn = card.querySelector('.queue-actions .btn-primary');
      if (!nextBtn) return;

      const isQueued = card.classList.contains('st-queued');
      sw = {
        card,
        nextBtn,
        isQueued,
        x0: e.touches[0].clientX,
        y0: e.touches[0].clientY,
        locked: false,
        dx: 0,
        armed: false,
        pill: null
      };
    }, { passive: true });

    qList.addEventListener('touchmove', (e) => {
      if (!sw) return;
      const dx = e.touches[0].clientX - sw.x0;
      const dy = e.touches[0].clientY - sw.y0;
      if (!sw.locked) {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { sw = null; return; }
        if (dx > 12 && dx > Math.abs(dy) * 1.35) {
          sw.locked = true;
          sw.card.classList.add('pv-qswipe-active');
          // Anchored inside viewport left gap so it is NEVER clipped by overflow-x: clip
          const rect = sw.card.getBoundingClientRect();
          const pill = document.createElement('div');
          pill.className = 'pv-qswipe-indicator ' + (sw.isQueued ? 'to-printing' : 'to-ready');
          pill.textContent = sw.isQueued ? '▶ Avvia Stampa' : '✓ Segna Pronto';
          pill.style.left = Math.max(12, Math.round(rect.left + 4)) + 'px';
          pill.style.top = Math.round(rect.top + rect.height / 2) + 'px';
          document.body.appendChild(pill);
          sw.pill = pill;
        } else {
          return;
        }
      }
      e.preventDefault();
      sw.dx = Math.max(0, Math.min(156, dx));
      sw.card.style.transform = `translateX(${sw.dx}px)`;
      const armed = sw.dx >= 84;
      if (armed && !sw.armed) buzz(14);
      sw.armed = armed;
      if (sw.pill) {
        sw.pill.style.opacity = String(Math.min(1, sw.dx / 46));
        sw.pill.classList.toggle('pv-armed', armed);
      }
    }, { passive: false });

    const finishSwipe = () => {
      if (!sw) return;
      const { card, nextBtn, locked, armed, pill } = sw;
      sw = null;
      if (!locked) return;
      card.classList.remove('pv-qswipe-active');
      card.classList.add('pv-qswipe-snap');
      if (armed) {
        try { localStorage.setItem('pv_qswipe_seen', '1'); } catch { /* ignore */ }
        qList.querySelectorAll('.pv-swipe-hint').forEach((h) => h.remove());
        buzz([12, 30, 18]);
        card.style.transform = 'translateX(148px)';
        setTimeout(() => {
          card.style.transform = '';
          card.classList.remove('pv-qswipe-snap');
          if (pill) pill.remove();
          nextBtn.click();
        }, 160);
      } else {
        card.style.transform = '';
        setTimeout(() => {
          card.classList.remove('pv-qswipe-snap');
          if (pill) pill.remove();
        }, 220);
      }
    };

    qList.addEventListener('touchend', finishSwipe, { passive: true });
    qList.addEventListener('touchcancel', finishSwipe, { passive: true });
  }

  const filterSlots = [];
  let activeFilterSlot = null;

  function countActiveSelects(selects) {
    let cnt = 0;
    for (const s of selects) {
      if (!s || s.classList.contains('hidden')) continue;
      if (/sort-select$/.test(s.id)) continue; // l'ordinamento non è un filtro
      if (s.value && s.value !== '') cnt++;
    }
    return cnt;
  }

  function updateAllFilterBadges() {
    let curViewActiveFilters = 0;
    const activeV = currentView();
    for (const slot of filterSlots) {
      const n = countActiveSelects(slot.selects);
      slot.badge.textContent = String(n);
      slot.badge.classList.toggle('hidden', n === 0);
      slot.btn.classList.toggle('pv-has-filters', n > 0);
      if (slot.viewId === 'view-' + activeV) curViewActiveFilters = n;
    }
    // Telefono: il pulsante Filtri sta accanto alla ricerca, uno solo per tutte le viste.
    const cmdF = $('pv-cmd-filter');
    if (cmdF) {
      cmdF.hidden = !filterSlots.some((s) => s.viewId === 'view-' + activeV);
      cmdF.querySelector('b').textContent = curViewActiveFilters > 0 ? String(curViewActiveFilters) : '';
      cmdF.setAttribute('aria-label', curViewActiveFilters > 0 ? `Filtri, ${curViewActiveFilters} attivi` : 'Filtri e ordinamento');
    }
    const swWrap = document.querySelector('.search-wrap');
    if (swWrap) {
      let pill = $('pv-search-filter-pill');
      if (!pill) {
        pill = document.createElement('span');
        pill.id = 'pv-search-filter-pill';
        pill.className = 'pv-search-filter-pill hidden';
        pill.setAttribute('aria-live', 'polite');
        swWrap.appendChild(pill);
      }
      pill.textContent = curViewActiveFilters > 0 ? `${curViewActiveFilters} filtr${curViewActiveFilters === 1 ? 'o' : 'i'}` : '';
      pill.classList.toggle('hidden', curViewActiveFilters === 0);
      placeSearchFilterPill(swWrap, pill, curViewActiveFilters > 0);
    }
  }

  // v9.3.17: la pillola "N filtri" si sovrapponeva al tasto "Ctrl+K" (desktop) e al testo
  // digitato (telefono). Ora si posiziona accanto al tasto, se visibile, e lascia spazio nel campo.
  function placeSearchFilterPill(swWrap, pill, visible) {
    const inp = swWrap.querySelector('input');
    if (!visible) {
      if (inp) inp.style.paddingRight = '';
      return;
    }
    const kbd = swWrap.querySelector('.search-kbd-btn');
    const kbdVisible = !!(kbd && kbd.offsetParent !== null && kbd.offsetWidth > 0);
    const right = kbdVisible ? (swWrap.getBoundingClientRect().right - kbd.getBoundingClientRect().left) + 6 : 8;
    pill.style.right = Math.round(right) + 'px';
    if (inp) inp.style.paddingRight = Math.round(right + pill.offsetWidth + 10) + 'px';
  }
  window.addEventListener('resize', () => {
    const swWrap = document.querySelector('.search-wrap');
    const pill = $('pv-search-filter-pill');
    if (swWrap && pill) placeSearchFilterPill(swWrap, pill, !pill.classList.contains('hidden'));
  });

  function openFiltersSheet(slot) {
    if (activeFilterSlot) closeFiltersSheet();
    activeFilterSlot = slot;
    $('pv-fs-title').textContent = slot.title;
    const body = $('pv-fs-body');
    body.innerHTML = '';

    for (const sel of slot.selects) {
      if (!sel) continue;
      const row = document.createElement('div');
      row.className = 'pv-fs-field';
      if (sel.classList.contains('hidden')) row.classList.add('hidden');
      const lbl = document.createElement('label');
      lbl.htmlFor = sel.id;
      lbl.textContent = sel.getAttribute('aria-label') || 'Filtro';
      row.append(lbl, sel);
      body.appendChild(row);
    }

    $('pv-filters-sheet').classList.add('pv-open');
    buzz(6);
    updateModalState();
  }

  function closeFiltersSheet() {
    if (!activeFilterSlot) {
      $('pv-filters-sheet').classList.remove('pv-open');
      return;
    }
    const slot = activeFilterSlot;
    activeFilterSlot = null;
    for (const sel of slot.selects) {
      if (sel && slot.anchor && slot.anchor.parentElement) {
        slot.anchor.parentElement.insertBefore(sel, slot.anchor);
      }
    }
    $('pv-filters-sheet').classList.remove('pv-open');
    updateAllFilterBadges();
    updateModalState();
  }

  function setupMobileFilterSheets() {
    const configs = [
      { viewId: 'view-catalog', title: 'Filtri Progetti', selectIds: ['brand-filter', 'model-filter', 'sort-select'] },
      { viewId: 'view-filaments', title: 'Filtri Filamenti', selectIds: ['fil-type-filter', 'fil-model-filter', 'fil-color-filter', 'fil-grade-filter', 'fil-location-filter', 'fil-sort-select'] },
      { viewId: 'view-queue', title: 'Filtri Coda', selectIds: ['queue-priority-filter', 'queue-printer-filter', 'queue-sort-select'] }
    ];

    const right = document.querySelector('.command-bar-right');
    if (right && !$('pv-cmd-filter')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'pv-cmd-filter';
      b.innerHTML = `${ICON.filter}<b aria-hidden="true"></b>`;
      b.addEventListener('click', () => {
        const slot = filterSlots.find((s) => s.viewId === 'view-' + currentView());
        if (slot) openFiltersSheet(slot);
      });
      right.appendChild(b);
    }

    for (const cfg of configs) {
      const viewEl = $(cfg.viewId);
      if (!viewEl) continue;
      const controls = viewEl.querySelector('.toolbar-controls');
      if (!controls) continue;
      const selects = cfg.selectIds.map((id) => $(id)).filter(Boolean);
      if (selects.length === 0) continue;

      const anchor = document.createComment('pv-filter-anchor');
      controls.insertBefore(anchor, selects[selects.length - 1].nextSibling);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-xs pv-filters-trigger';
      btn.innerHTML = `${ICON.filter}<span>Filtri</span><span class="pv-fbadge hidden">0</span>`;
      const badge = btn.querySelector('.pv-fbadge');
      controls.insertBefore(btn, controls.firstChild);

      const slot = { viewId: cfg.viewId, title: cfg.title, controls, selects, anchor, btn, badge };
      filterSlots.push(slot);

      btn.addEventListener('click', () => openFiltersSheet(slot));
      for (const s of selects) {
        s.addEventListener('change', () => {
          updateAllFilterBadges();
          if (activeFilterSlot === slot && s.id === 'brand-filter') {
            const mf = $('model-filter');
            if (mf && mf.parentElement && mf.parentElement.classList.contains('pv-fs-field')) {
              mf.parentElement.classList.toggle('hidden', mf.classList.contains('hidden'));
            }
          }
        });
      }
    }

    // Sync badge whenever app.js clears filters programmatically (e.g. clicking × on filter chips or KPI cards)
    ['active-filters-bar', 'fil-active-filters-bar', 'queue-active-filters-bar'].forEach((barId) => {
      const barEl = $(barId);
      if (barEl) new MutationObserver(updateAllFilterBadges).observe(barEl, { childList: true, attributes: true, attributeFilter: ['class'] });
    });
    if (mqPhone.addEventListener) {
      mqPhone.addEventListener('change', () => { if (!mqPhone.matches && activeFilterSlot) closeFiltersSheet(); });
    }
    updateAllFilterBadges();
  }

  let pull = null;
  function setPtr(dist, cls) {
    const el = $('pv-ptr');
    if (!el) return;
    el.style.setProperty('--pv-ptr-y', `${dist}px`);
    el.style.setProperty('--pv-ptr-o', String(Math.min(1, dist / 46)));
    el.style.setProperty('--pv-ptr-r', `${dist * 3}deg`);
    el.className = cls || '';
  }
  function finishPull() {
    const el = $('pv-ptr');
    if (!el || !el.classList.contains('pv-busy')) return;
    setPtr(0, 'pv-release');
  }
  function setupPullToRefresh() {
    document.addEventListener('touchstart', (e) => {
      if (!mqShell.matches || e.touches.length !== 1 || window.scrollY > 0 || anyModalOpen() || !isUnlocked()
        || document.body.classList.contains('client-mode') || ($('pv-ptr') && $('pv-ptr').classList.contains('pv-busy'))) { pull = null; return; }
      if (e.target.closest('input, textarea, select')) { pull = null; return; }
      pull = { y0: e.touches[0].clientY, x0: e.touches[0].clientX, dist: 0, armed: false };
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!pull) return;
      const dy = e.touches[0].clientY - pull.y0;
      const dx = Math.abs(e.touches[0].clientX - pull.x0);
      if (dy <= 0 || window.scrollY > 0 || dx > dy) { setPtr(0, ''); pull = null; return; }
      pull.dist = Math.round(118 * (1 - Math.exp(-dy / 210)));
      const armed = pull.dist >= 72;
      if (armed && !pull.armed) buzz(12);
      pull.armed = armed;
      setPtr(pull.dist, armed ? 'pv-armed' : '');
    }, { passive: true });
    document.addEventListener('touchend', () => {
      if (!pull) return;
      const go = pull.armed;
      pull = null;
      if (!go) { setPtr(0, 'pv-release'); return; }
      setPtr(64, 'pv-armed pv-busy');
      const b = $('btn-sync-now');
      if (b) b.click();
      setTimeout(() => {
        const d = $('sync-dot');
        if (!d || !d.classList.contains('syncing')) setPtr(0, 'pv-release');
      }, 1400);
    }, { passive: true });
    document.addEventListener('touchcancel', () => {
      if (!pull) return;
      pull = null;
      setPtr(0, 'pv-release');
    }, { passive: true });
  }

  function setupSheetDrag() {
    let drag = null;
    document.addEventListener('touchstart', (e) => {
      if (!mqPhone.matches || e.touches.length !== 1) return;
      const head = e.target.closest('.modal-header');
      if (!head || e.target.closest('button, input, select, textarea, a')) return;
      const modal = head.closest('.modal');
      const backdrop = modal && modal.closest('.modal-backdrop');
      // v9.3.9: drag-to-dismiss attivo anche su Scheda Articolo su smartphone (mqPhone)
      const close = modal && modal.querySelector('.modal-header [data-close-modal], .modal-header #btn-close-v3d');
      if (!close) return;
      drag = { modal, backdrop, close, y0: e.touches[0].clientY, dy: 0 };
      modal.classList.remove('pv-snap');
      modal.classList.add('pv-dragging');
      if (backdrop) backdrop.style.transition = 'none';
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!drag) return;
      const rawDy = Math.max(0, e.touches[0].clientY - drag.y0);
      drag.dy = rawDy;
      drag.modal.style.transform = `translateY(${drag.dy}px)`;
      if (drag.backdrop) {
        const alpha = Math.max(0.12, 0.62 * (1 - drag.dy / 360));
        drag.backdrop.style.backgroundColor = `rgba(12, 14, 18, ${alpha.toFixed(3)})`;
      }
    }, { passive: true });
    const end = () => {
      if (!drag) return;
      const { modal, backdrop, close, dy } = drag;
      drag = null;
      modal.classList.remove('pv-dragging');
      modal.classList.add('pv-snap');
      if (backdrop) backdrop.style.transition = '';
      if (dy > 110) {
        modal.style.transform = 'translateY(100%)';
        if (backdrop) backdrop.style.backgroundColor = 'rgba(12, 14, 18, 0)';
        buzz(8);
        setTimeout(() => {
          close.click();
          modal.style.transform = '';
          modal.classList.remove('pv-snap');
          if (backdrop) backdrop.style.backgroundColor = '';
        }, 210);
      } else {
        modal.style.transform = '';
        if (backdrop) backdrop.style.backgroundColor = '';
        setTimeout(() => modal.classList.remove('pv-snap'), 260);
      }
    };
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', end, { passive: true });
  }

  function setupEditorBarAndTabs() {
    const btn = $('btn-editor-close-top');
    const sheet = $('editor-drawer-sheet');
    const header = document.querySelector('.drawer-header');
    if (btn && header) {
      const home = btn.parentElement;
      btn.setAttribute('aria-label', 'Chiudi scheda');
      const place = () => {
        if (mqPhone.matches) { if (btn.parentElement !== header) header.insertBefore(btn, header.firstChild); }
        else if (btn.parentElement !== home) home.insertBefore(btn, home.firstChild);
      };
      place();
      if (mqPhone.addEventListener) mqPhone.addEventListener('change', place);
    }

    // Un campo obbligatorio vuoto in una sezione nascosta: si apre la sezione giusta.
    // (Fino alla 9.3.22 sul telefono c'erano due file di linguette, una dentro l'altra.)
    const form = $('part-form');
    if (!sheet || !form) return;
    form.addEventListener('invalid', (e) => {
      const target = e.target;
      if (!target || !target.closest) return;
      const panel = target.closest('[data-ed-panel]');
      const name = !panel ? 'general' : panel.dataset.edPanel === 'cost' ? 'print' : panel.dataset.edPanel;
      const tab = document.querySelector(`#editor-main-tabs [data-edtab="${name}"]`);
      if (tab && !tab.classList.contains('active')) tab.click();
    }, true);
  }

  function setupKeypad() {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const form = $('lock-form');
    const input = $('lock-pin-input');
    if (!coarse || !form || !input) return;
    document.body.classList.add('pv-touch');
    input.setAttribute('inputmode', 'none');
    input.readOnly = true;

    let fullKeyboardMode = false;
    input.addEventListener('focus', () => {
      if (!fullKeyboardMode && document.body.classList.contains('pv-touch')) {
        input.blur();
      }
    });

    const pad = document.createElement('div');
    pad.id = 'pv-keypad';
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];
    pad.innerHTML = '<div class="pv-pin-dots" id="pv-pin-dots" aria-hidden="true"></div><div class="pv-keys">' +
      keys.map((k) => k === 'del' ? `<button type="button" class="pv-key pv-key-fn" data-k="del" aria-label="Cancella">${ICON.del}</button>`
        : k === 'ok' ? `<button type="button" class="pv-key pv-key-ok" data-k="ok" aria-label="Sblocca">${ICON.ok}</button>`
          : `<button type="button" class="pv-key" data-k="${k}">${k}</button>`).join('') +
      '</div><button type="button" id="pv-pin-kbd-toggle" class="pv-pin-kbd-toggle">PIN con lettere? Usa tastiera completa</button>';
    form.insertBefore(pad, form.querySelector('.btn-primary'));

    $('pv-pin-kbd-toggle').addEventListener('click', () => {
      fullKeyboardMode = true;
      document.body.classList.remove('pv-touch');
      input.readOnly = false;
      input.setAttribute('inputmode', 'text');
      input.focus();
    });

    let keypadLocked = false;
    let errorResetTimer = null;

    const render = () => {
      const n = input.value.length;
      const slots = Math.max(6, n);
      $('pv-pin-dots').innerHTML = Array.from({ length: slots }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    };
    const press = (k) => {
      if (keypadLocked) return;
      pinInteracted = true;
      if (k === 'del') input.value = input.value.slice(0, -1);
      else if (k === 'ok') {
        if (input.value.length >= 1) {
          if (form.requestSubmit) form.requestSubmit();
          else form.querySelector('[type=submit]').click();
        }
        return;
      } else if (input.value.length < 12) {
        input.value += k;
      }
      $('pv-pin-dots').classList.remove('pv-error');
      render();
    };
    pad.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      e.preventDefault();
      buzz(5);
      press(b.dataset.k);
    });
    document.addEventListener('keydown', (e) => {
      if (isUnlocked() || e.target === input || fullKeyboardMode) return;
      if (/^[0-9]$/.test(e.key)) { press(e.key); e.preventDefault(); }
      else if (e.key === 'Backspace') { press('del'); e.preventDefault(); }
      else if (e.key === 'Enter') { press('ok'); e.preventDefault(); }
    });
    input.addEventListener('input', () => {
      if (input.value.length > 0) pinInteracted = true;
      render();
    });
    const err = $('lock-error');
    if (err) new MutationObserver(() => {
      if (!err.textContent.trim()) return;
      keypadLocked = true;
      if (errorResetTimer) clearTimeout(errorResetTimer);
      buzz([30, 40, 30]);
      const dots = $('pv-pin-dots');
      dots.classList.remove('pv-error'); void dots.offsetWidth; dots.classList.add('pv-error');
      errorResetTimer = setTimeout(() => {
        errorResetTimer = null;
        input.value = '';
        keypadLocked = false;
        render();
      }, 360);
    }).observe(err, { childList: true, characterData: true, subtree: true });
    const lock = $('lock-screen');
    if (lock) new MutationObserver(() => {
      if (lock.classList.contains('hidden')) {
        pinInteracted = false;
        keypadLocked = false;
        if (errorResetTimer) { clearTimeout(errorResetTimer); errorResetTimer = null; }
      }
      render();
    }).observe(lock, { attributes: true, attributeFilter: ['class'] });
    render();
  }

  // ---------------------------------------------------------------------------
  // 4) TASTIERA VIRTUALE MOBILE (visualViewport + Auto-Scroll Campo Attivo)
  // ---------------------------------------------------------------------------
  function setupMobileKeyboardUX() {
    const isEditable = (el) => {
      if (!el || el.readOnly || el.disabled) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA') return true;
      if (tag === 'INPUT') {
        const t = (el.type || 'text').toLowerCase();
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'range', 'hidden'].includes(t);
      }
      return false;
    };

    const updateKbdState = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const kbdH = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      const open = kbdH > 120 && (isEditable(document.activeElement) || kbdH > 160);
      document.body.classList.toggle('pv-kbd-open', open);
      document.documentElement.style.setProperty('--pv-kbd-h', open ? `${kbdH}px` : '0px');
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateKbdState, { passive: true });
      window.visualViewport.addEventListener('scroll', updateKbdState, { passive: true });
    }
    try {
      if (navigator.virtualKeyboard) {
        navigator.virtualKeyboard.overlaysContent = false;
        navigator.virtualKeyboard.addEventListener('geometrychange', updateKbdState);
      }
    } catch { /* ignore */ }

    let scrollTimer = null;
    document.addEventListener('focusin', (e) => {
      const el = e.target;
      if (!isEditable(el)) return;
      if (el.id === 'lock-pin-input' && document.body.classList.contains('pv-touch')) return;
      updateKbdState();
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        updateKbdState();
        if (!mqShell.matches || !el.isConnected) return;
        const rect = el.getBoundingClientRect();
        const vvH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        if (rect.bottom > vvH - 24 || rect.top < 64) {
          try {
            el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          } catch {
            el.scrollIntoView();
          }
        }
      }, 260);
    }, { passive: true });

    document.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!isEditable(document.activeElement)) {
          document.body.classList.remove('pv-kbd-open');
          document.documentElement.style.setProperty('--pv-kbd-h', '0px');
        }
      }, 120);
    }, { passive: true });
  }

  // Marchio "Strato" animato: gli strati si depositano dal basso, l'ultimo in ottone.
  function pvMarkSvg(size = 88) {
    const ys = [45, 38.6, 32.2, 25.8, 19.4, 13];
    const segs = [[[17, 28]], [[17, 28]], [[17, 43]], [[17, 28], [38, 47]], [[17, 28], [38, 47]], [[17, 43]]];
    let i = 0;
    const layers = ys.map((y, li) => segs[li].map(([a, b]) => {
      const fill = li === ys.length - 1 ? '#E2A93B' : '#E4E9EC';
      return `<rect class="pv-mark-layer" style="--i:${i++}" x="${a}" y="${y}" width="${b - a}" height="5" rx="1.2" fill="${fill}"/>`;
    }).join('')).join('');
    return `<svg class="pv-mark" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="PartVault">
      <rect width="64" height="64" rx="15" fill="#13212D"/>
      <rect class="pv-mark-plate" x="13" y="52.4" width="38" height="1.6" rx="0.8" fill="#4B6172"/>${layers}</svg>`;
  }
  window.PVMark = { svg: pvMarkSvg };
  window.PVScanActions = { qr: () => openScanner(), color: () => openColorMatcher({ mode: 'match' }), spool: () => { if (window.PVSpoolRecognizer) window.PVSpoolRecognizer.open({ tab: 'local', onClose: updateModalState }); updateModalState(); } };

  function showSplash() {
    if (!isStandaloneMode()) return;
    // v9.3.13 Instant App: zero attesa artificiale — rimuovi lo splash appena la UI è pronta
    if (document.body.dataset.pvAppReady === '1') return;
    const sp = document.createElement('div');
    sp.id = 'pv-splash';
    sp.innerHTML = pvMarkSvg(96) + '<span>PartVault</span>';
    document.body.appendChild(sp);
    waitUntil(() => document.body.dataset.pvAppReady === '1' || !!document.querySelector('#main-nav-tabs .nav-item.active'), 1800, 20).then(() => {
      requestAnimationFrame(() => {
        sp.classList.add('pv-gone');
        setTimeout(() => sp.remove(), 160);
      });
    });
  }


  // ---------------------------------------------------------------------------
  // Color Matcher: accessi rapidi (Barra Comandi, Menu ⋯, Calibra Bobina, Editor)
  // ---------------------------------------------------------------------------
  function openColorMatcher(opts = {}) {
    if (!window.PVColorMatcher) {
      toast('Color Matcher non caricato.');
      return;
    }
    window.PVColorMatcher.open(Object.assign({}, opts, {
      onClose: () => {
        updateModalState();
        if (typeof opts.onClose === 'function') opts.onClose();
      }
    }));
    updateModalState();
  }

  function buildColorMatcherTriggers() {
    if (!window.PVColorMatcher) return;

    // 1) Pulsante nella Command Bar accanto allo Scanner QR
    const bar = document.querySelector('.command-bar-right');
    if (bar && !$('pwa-btn-colormatch')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'pwa-btn-colormatch';
      b.className = 'btn btn-xs pwa-cm-btn staff-only';
      b.title = 'Campiona colore dal vivo (Color Matcher)';
      b.setAttribute('aria-label', 'Campiona colore dal vivo');
      b.innerHTML = ICON.pipette;
      b.addEventListener('click', () => { buzz(6); openColorMatcher({ mode: 'match' }); });
      const scanBtn = $('pwa-btn-scan');
      if (scanBtn && scanBtn.nextSibling) bar.insertBefore(b, scanBtn.nextSibling);
      else bar.insertBefore(b, bar.firstChild);
    }

    // 2) Pulsante "Calibra da pezzo stampato" nel modale Filamento (#filament-modal)
    const filColorRow = $('fil-color-hex') && $('fil-color-hex').closest('.color-input-row');
    if (filColorRow && !$('pwa-btn-cal-spool')) {
      const bCal = document.createElement('button');
      bCal.type = 'button';
      bCal.id = 'pwa-btn-cal-spool';
      bCal.className = 'btn btn-xs pv-cm-inline-btn';
      bCal.title = 'Campiona il colore reale da un pezzo già stampato con questa bobina';
      bCal.innerHTML = `${ICON.pipette}<span>Calibra</span>`;
      bCal.addEventListener('click', () => {
        buzz(6);
        openColorMatcher({
          mode: 'calibrate',
          onSelect: ({ hex, ral }) => {
            setField('fil-color-hex', hex);
            const notesEl = $('fil-notes');
            if (notesEl) {
              const ralTag = ral ? ` ≈ RAL ${ral.code}` : '';
              const tag = `[Colore calibrato da stampa ${hex}${ralTag}]`;
              const cleaned = String(notesEl.value || '').replace(/\[Colore calibrato da stampa[^\]]*\]/gi, '').trim();
              setField('fil-notes', cleaned ? `${cleaned} ${tag}` : tag);
            }
            toast(`Colore bobina calibrato: ${hex}${ral ? ' (≈ RAL ' + ral.code + ')' : ''}`, 'success');
          }
        });
      });
      filColorRow.appendChild(bCal);
    }

    // 3) Pulsante "Abbina" nell'Editor Ricambio (#editor-modal) accanto a #f-filament-id
    const edFilRow = $('f-filament-id') && $('f-filament-id').closest('.input-row');
    if (edFilRow && !$('pwa-btn-editor-cm')) {
      const bAssign = document.createElement('button');
      bAssign.type = 'button';
      bAssign.id = 'pwa-btn-editor-cm';
      bAssign.className = 'btn btn-xs pv-cm-inline-btn';
      bAssign.title = 'Campiona il colore del pezzo e assegna la bobina più vicina';
      bAssign.innerHTML = `${ICON.pipette}<span>Abbina</span>`;
      bAssign.addEventListener('click', () => {
        buzz(6);
        openColorMatcher({
          mode: 'assign',
          onSelect: ({ spool, pin }) => {
            if (spool && spool.id) {
              setField('f-filament-id', spool.id);
              const ralTxt = pin && pin.ral ? ` (≈ RAL ${pin.ral.code})` : '';
              toast(`Bobina assegnata: ${spool.code}${ralTxt}`, 'success');
            }
          }
        });
      });
      edFilRow.appendChild(bAssign);
    }
  }


  // ---------------------------------------------------------------------------
  // v9.3.3 — FUNZIONALITÀ APP NATIVE:
  //   1) Sblocco biometrico (WebAuthn)
  //   2) Share Target con file + File Handlers (.stl/.3mf/.obj)
  //   3) App Badging API (bollino numerico sull'icona)
  //   4) Notifiche di sistema (Notification API, deduplicate 24h)
  //   5) Window Controls Overlay (titlebar desktop)
  // ---------------------------------------------------------------------------

  function bytesToB64Url(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function b64UrlToBytes(b64u) {
    const pad = '='.repeat((4 - (b64u.length % 4)) % 4);
    const b64 = (b64u + pad).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function randomBytes(len) {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return arr;
  }

  // --- 1) SBLOCCO BIOMETRICO (WebAuthn) ---
  let _bioSupported = false;
  let _bioBusy = false;

  function loadBioRecord() {
    try {
      const raw = JSON.parse(localStorage.getItem(BIO_STORAGE_KEY) || 'null');
      return (raw && raw.credId) ? raw : null;
    } catch { return null; }
  }

  function saveBioRecord(rec) {
    try {
      if (rec) localStorage.setItem(BIO_STORAGE_KEY, JSON.stringify(rec));
      else localStorage.removeItem(BIO_STORAGE_KEY);
    } catch { /* ignore */ }
  }

  function isBioValidForCurrentPin() {
    const rec = loadBioRecord();
    if (!rec || !rec.credId) return false;
    const curHash = window.PVApp && window.PVApp.state && window.PVApp.state.settings && window.PVApp.state.settings.pinHash;
    if (curHash && rec.pinHashAtBind && rec.pinHashAtBind !== curHash) return false;
    return true;
  }

  function syncBiometricUI() {
    const lockBtn = $('lock-biometric-btn');
    const toggleBtn = $('btn-bio-toggle');
    const statusBadge = $('bio-status-badge');
    const statusText = $('bio-status-text');
    const pendingRemote = !!(window.PVApp && typeof window.PVApp.isPendingRemotePinBootstrap === 'function' && window.PVApp.isPendingRemotePinBootstrap());
    const rec = loadBioRecord();
    const valid = _bioSupported && isBioValidForCurrentPin();
    const invalidated = _bioSupported && !!rec && !valid;

    if (lockBtn) {
      lockBtn.classList.toggle('hidden', !valid || pendingRemote);
    }
    if (statusBadge && toggleBtn && statusText) {
      if (!_bioSupported) {
        statusBadge.textContent = 'Non supportato';
        statusBadge.className = 'pill-mini';
        statusText.textContent = 'Questo browser o dispositivo non espone un sensore biometrico locale su HTTPS.';
        toggleBtn.disabled = true;
        toggleBtn.textContent = 'Non disponibile';
      } else if (valid) {
        statusBadge.textContent = 'Attivo';
        statusBadge.className = 'pill-mini pill-ok';
        statusText.textContent = 'Impronta / Face ID / Windows Hello attivo su questo dispositivo. Il PIN resta sempre valido come riserva.';
        toggleBtn.disabled = false;
        toggleBtn.textContent = 'Disattiva biometria';
      } else if (invalidated) {
        statusBadge.textContent = 'Da riattivare';
        statusBadge.className = 'pill-mini pill-warn';
        statusText.textContent = 'Il PIN del team è cambiato: riattiva la biometria su questo dispositivo per collegarla al nuovo PIN.';
        toggleBtn.disabled = false;
        toggleBtn.textContent = 'Riattiva biometria';
      } else {
        statusBadge.textContent = 'Disattivo';
        statusBadge.className = 'pill-mini';
        statusText.textContent = 'Usa Impronta, Face ID o Windows Hello al banco al posto del PIN. Il PIN resta sempre attivo come riserva.';
        toggleBtn.disabled = false;
        toggleBtn.textContent = 'Attiva biometria';
      }
    }
  }

  async function enrollBiometric() {
    if (!_bioSupported || _bioBusy) return;
    const pinHash = window.PVApp && window.PVApp.state && window.PVApp.state.settings && window.PVApp.state.settings.pinHash;
    if (!pinHash) { toast('Attendi il caricamento del profilo sicurezza.', 'error'); return; }
    _bioBusy = true;
    try {
      const rpId = location.hostname || undefined;
      const opName = (window.PVApp.state.settings.operatorName || 'Operatore').trim() || 'Operatore';
      const cred = await navigator.credentials.create({
        publicKey: {
          challenge: randomBytes(32),
          rp: rpId ? { name: 'PartVault Studio', id: rpId } : { name: 'PartVault Studio' },
          user: {
            id: randomBytes(16),
            name: opName,
            displayName: `${opName} · PartVault`
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred'
          },
          timeout: 60000,
          attestation: 'none'
        }
      });
      if (!cred || !cred.rawId) throw new Error('Credenziale biometrica non creata.');
      saveBioRecord({
        credId: bytesToB64Url(cred.rawId),
        pinHashAtBind: pinHash,
        createdAt: new Date().toISOString()
      });
      syncBiometricUI();
      toast('Sblocco biometrico attivato su questo dispositivo.', 'success');
    } catch (err) {
      if (err && err.name !== 'NotAllowedError') {
        toast('Impossibile attivare la biometria: ' + (err.message || err.name), 'error');
      } else {
        toast('Attivazione biometrica annullata.', 'info');
      }
    } finally {
      _bioBusy = false;
    }
  }

  async function verifyBiometricUnlock() {
    if (!_bioSupported || _bioBusy) return;
    const rec = loadBioRecord();
    if (!rec || !isBioValidForCurrentPin()) {
      syncBiometricUI();
      return;
    }
    _bioBusy = true;
    const lockBtn = $('lock-biometric-btn');
    const errEl = $('lock-error');
    if (lockBtn) lockBtn.disabled = true;
    if (errEl) errEl.textContent = '';
    try {
      const rpId = location.hostname || undefined;
      const assertion = await navigator.credentials.get({
        publicKey: Object.assign({
          challenge: randomBytes(32),
          allowCredentials: [{ type: 'public-key', id: b64UrlToBytes(rec.credId), transports: ['internal'] }],
          userVerification: 'required',
          timeout: 60000
        }, rpId ? { rpId } : {})
      });
      if (assertion && window.PVApp && typeof window.PVApp.unlockLocallyBiometric === 'function') {
        window.PVApp.unlockLocallyBiometric();
      }
    } catch (err) {
      if (err && err.name === 'NotAllowedError') {
        if (errEl) errEl.textContent = 'Verifica biometrica annullata. Inserisci il PIN o riprova.';
      } else {
        if (errEl) errEl.textContent = 'Biometria non riuscita. Usa il PIN.';
      }
    } finally {
      _bioBusy = false;
      if (lockBtn) lockBtn.disabled = false;
    }
  }

  async function setupBiometricUnlock() {
    try {
      _bioSupported = !!(
        window.isSecureContext &&
        window.PublicKeyCredential &&
        typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function' &&
        await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
      );
    } catch {
      _bioSupported = false;
    }
    syncBiometricUI();

    const lockBtn = $('lock-biometric-btn');
    if (lockBtn) {
      lockBtn.addEventListener('click', () => { verifyBiometricUnlock(); });
    }
    const toggleBtn = $('btn-bio-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', async () => {
        if (!_bioSupported) return;
        if (isBioValidForCurrentPin()) {
          saveBioRecord(null);
          syncBiometricUI();
          toast('Sblocco biometrico disattivato su questo dispositivo.', 'info');
        } else {
          await enrollBiometric();
        }
      });
    }
    const lockEl = $('lock-screen');
    if (lockEl) {
      new MutationObserver(() => {
        syncBiometricUI();
        flushQueuedIncomingFiles();
      }).observe(lockEl, { attributes: true, attributeFilter: ['class'] });
    }
  }

  // --- 2) FILE IN INGRESSO (Share Target con file + File Handlers .stl/.3mf/.obj) ---
  let _queuedIncomingFiles = null;
  let _incomingModalState = null;

  function flushQueuedIncomingFiles() {
    if (_queuedIncomingFiles && _queuedIncomingFiles.files.length && isUnlocked() && window.PVApp) {
      const q = _queuedIncomingFiles;
      _queuedIncomingFiles = null;
      openIncomingFilesModal(q.files, q.meta);
    }
  }

  function formatBytesCompact(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function is3DPreviewableFile(file) {
    const n = String((file && file.name) || '').toLowerCase();
    return /\.(3mf|stl|obj)$/.test(n);
  }

  function ensureIncomingFilesModal() {
    let modal = $('pv-incoming-files-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'pv-incoming-files-modal';
    modal.className = 'modal-backdrop hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div class="modal pv-incoming-modal-card">
        <div class="modal-head">
          <h3 id="pv-inc-title">File ricevuti in PartVault</h3>
          <button type="button" id="pv-inc-close" class="icon-btn" aria-label="Chiudi">&times;</button>
        </div>
        <div class="modal-body">
          <p id="pv-inc-subtitle" class="form-hint" style="margin-top:0;">Scegli come usare i file appena ricevuti.</p>
          <div id="pv-inc-file-list" class="pv-inc-file-list"></div>
          <div class="pv-inc-actions">
            <button type="button" id="pv-inc-open-3d" class="btn btn-copper hidden">Apri nel Viewer 3D</button>
            <button type="button" id="pv-inc-new-part" class="btn btn-primary">Crea nuovo Ricambio</button>
          </div>
          <div class="pv-inc-existing-wrap">
            <label for="pv-inc-search" style="font-size:12px; font-weight:600; display:block; margin-bottom:6px;">Oppure allega a un Ricambio esistente</label>
            <input type="search" id="pv-inc-search" class="form-control" placeholder="Cerca per codice, nome o marca...">
            <div id="pv-inc-parts-list" class="pv-inc-parts-list"></div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);

    $('pv-inc-close').addEventListener('click', closeIncomingFilesModal);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeIncomingFilesModal(); });
    $('pv-inc-open-3d').addEventListener('click', () => {
      if (!_incomingModalState) return;
      const first3d = _incomingModalState.files.find(is3DPreviewableFile);
      closeIncomingFilesModal();
      if (first3d && window.PVApp && typeof window.PVApp.open3DBlob === 'function') {
        window.PVApp.open3DBlob(first3d, first3d.name, null);
      }
    });
    $('pv-inc-new-part').addEventListener('click', async () => {
      if (!_incomingModalState) return;
      const payload = _incomingModalState;
      closeIncomingFilesModal();
      if (window.PVApp && typeof window.PVApp.importIncomingFilesToNewPart === 'function') {
        await window.PVApp.importIncomingFilesToNewPart(payload.files, payload.meta);
      }
    });
    $('pv-inc-search').addEventListener('input', renderIncomingPartsPicker);
    return modal;
  }

  function closeIncomingFilesModal() {
    const modal = $('pv-incoming-files-modal');
    if (modal) modal.classList.add('hidden');
    _incomingModalState = null;
  }

  function renderIncomingPartsPicker() {
    const box = $('pv-inc-parts-list');
    if (!box) return;
    const q = String(($('pv-inc-search') && $('pv-inc-search').value) || '').trim().toLowerCase();
    const parts = (window.PVApp && typeof window.PVApp.parts === 'function') ? window.PVApp.parts() : [];
    const filtered = parts.filter((p) => {
      if (!q) return true;
      const hay = `${p.id || ''} ${p.name || ''} ${p.brand || ''} ${p.model || ''} ${PVAttrezzi.ricerca(p)}`.toLowerCase();
      return hay.includes(q);
    }).slice(0, 20);

    box.innerHTML = '';
    if (!filtered.length) {
      box.innerHTML = '<div class="pv-inc-empty">Nessun ricambio trovato.</div>';
      return;
    }
    for (const p of filtered) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pv-inc-part-row';
      btn.innerHTML = `<span class="pv-inc-part-id"></span><span class="pv-inc-part-name"></span><span class="pv-inc-part-rev"></span>`;
      btn.querySelector('.pv-inc-part-id').textContent = p.id || '';
      btn.querySelector('.pv-inc-part-name').textContent = p.name || 'Senza nome';
      btn.querySelector('.pv-inc-part-rev').textContent = p.revision || 'Rev. A';
      btn.addEventListener('click', async () => {
        if (!_incomingModalState) return;
        const files = _incomingModalState.files;
        closeIncomingFilesModal();
        if (window.PVApp && typeof window.PVApp.importIncomingFilesToPart === 'function') {
          await window.PVApp.importIncomingFilesToPart(p.id, files);
        }
      });
      box.appendChild(btn);
    }
  }

  function openIncomingFilesModal(files, meta = {}) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;
    ensureIncomingFilesModal();
    _incomingModalState = { files: list, meta };

    const isFileHandler = meta && meta.source === 'file-handler';
    $('pv-inc-title').textContent = isFileHandler
      ? (list.length === 1 ? 'File 3D aperto in PartVault' : `${list.length} file 3D aperti in PartVault`)
      : (list.length === 1 ? '1 file ricevuto in PartVault' : `${list.length} file ricevuti in PartVault`);
    $('pv-inc-subtitle').textContent = isFileHandler
      ? 'Puoi ispezionarlo subito nel Viewer 3D oppure salvarlo in un ricambio.'
      : 'Allega subito foto, modelli 3D o documenti a un nuovo ricambio o a uno già in archivio.';

    const fileListEl = $('pv-inc-file-list');
    fileListEl.innerHTML = '';
    for (const f of list) {
      const row = document.createElement('div');
      row.className = 'pv-inc-file-chip';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'pv-inc-file-name';
      nameSpan.textContent = f.name || 'file';
      const metaSpan = document.createElement('span');
      metaSpan.className = 'pv-inc-file-size';
      metaSpan.textContent = formatBytesCompact(f.size);
      row.append(nameSpan, metaSpan);
      fileListEl.appendChild(row);
    }

    const has3D = list.some(is3DPreviewableFile);
    $('pv-inc-open-3d').classList.toggle('hidden', !has3D);
    if ($('pv-inc-search')) $('pv-inc-search').value = '';
    renderIncomingPartsPicker();
    $('pv-incoming-files-modal').classList.remove('hidden');
  }

  async function consumeIncomingShareCache() {
    let flag = '';
    try { flag = sessionStorage.getItem(PENDING_SHARE_FLAG) || ''; } catch { flag = ''; }
    if (!flag) return;
    try { sessionStorage.removeItem(PENDING_SHARE_FLAG); } catch { /* ignore */ }
    if (!('caches' in window)) return;
    try {
      const cache = await caches.open(SHARE_CACHE_NAME);
      const metaRes = await cache.match('./__pv_share_meta.json');
      if (!metaRes) return;
      const meta = await metaRes.json();
      const files = [];
      for (const fm of (meta && Array.isArray(meta.files) ? meta.files : [])) {
        const fRes = await cache.match(fm.key);
        if (!fRes) continue;
        const blob = await fRes.blob();
        const fName = fm.name || decodeURIComponent(fRes.headers.get('X-PV-Filename') || 'file');
        files.push(new File([blob], fName, { type: fm.mime || blob.type || 'application/octet-stream' }));
      }
      const keys = await cache.keys();
      await Promise.all(keys.map((k) => cache.delete(k)));

      if (files.length > 0) {
        openIncomingFilesModal(files, { title: meta.title || '', text: meta.text || '', url: meta.url || '', source: 'share-target' });
      } else if (meta && (meta.title || meta.text || meta.url)) {
        try { sessionStorage.setItem(PENDING_SHARE, JSON.stringify({ title: meta.title || '', text: meta.text || '', url: meta.url || '' })); } catch {}
        await applyPendingShare();
      }
    } catch (err) {
      console.warn('Lettura share cache fallita:', err);
    }
  }

  function setupFileHandlersQueue() {
    if (!('launchQueue' in window) || !window.launchQueue || typeof window.launchQueue.setConsumer !== 'function') return;
    window.launchQueue.setConsumer(async (launchParams) => {
      if (!launchParams || !Array.isArray(launchParams.files) || !launchParams.files.length) return;
      const files = [];
      for (const handle of launchParams.files) {
        try {
          if (handle && typeof handle.getFile === 'function') {
            files.push(await handle.getFile());
          }
        } catch (err) {
          console.warn('Lettura file handler fallita:', err);
        }
      }
      if (!files.length) return;
      if (isUnlocked() && window.PVApp) {
        openIncomingFilesModal(files, { source: 'file-handler' });
      } else {
        _queuedIncomingFiles = { files, meta: { source: 'file-handler' } };
      }
    });
  }

  // --- 3) APP BADGING API (bollino numerico sull'icona PWA) ---
  function updateAppBadge() {
    if (!('setAppBadge' in navigator)) return;
    if (document.body.classList.contains('client-mode') || (window.PVApp && window.PVApp.state && window.PVApp.state.clientMode)) {
      if (typeof navigator.clearAppBadge === 'function') navigator.clearAppBadge().catch(() => {});
      return;
    }
    if (!window.PVApp || typeof window.PVApp.getAttentionMetrics !== 'function') return;
    try {
      const m = window.PVApp.getAttentionMetrics();
      const count = (m.activeQueueCount || 0) + (m.pendingRelabelCount || 0) + ((m.dueMaintenancePrinters && m.dueMaintenancePrinters.length) || 0);
      if (count > 0) navigator.setAppBadge(count).catch(() => {});
      else if (typeof navigator.clearAppBadge === 'function') navigator.clearAppBadge().catch(() => {});
    } catch { /* ignore */ }
  }

  // --- 4) NOTIFICHE DI SISTEMA (Notification API, locali e deduplicate 24h) ---
  const NOTIF_DEDUPE_MS = 24 * 60 * 60 * 1000;

  function isNotifUserEnabled() {
    try { return localStorage.getItem(NOTIF_ENABLED_KEY) === '1'; } catch { return false; }
  }

  function setNotifUserEnabled(on) {
    try { localStorage.setItem(NOTIF_ENABLED_KEY, on ? '1' : '0'); } catch { /* ignore */ }
  }

  function loadNotifSeen() {
    try { return JSON.parse(localStorage.getItem(NOTIF_SEEN_KEY) || '{}') || {}; } catch { return {}; }
  }

  function saveNotifSeen(map) {
    try { localStorage.setItem(NOTIF_SEEN_KEY, JSON.stringify(map)); } catch { /* ignore */ }
  }

  async function dispatchSystemNotification(title, body, { tag = '', view = '' } = {}) {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
    const opts = {
      body,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon128.png',
      tag: tag || undefined,
      renotify: false,
      data: { view }
    };
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, opts);
          return true;
        }
      }
    } catch { /* fallback */ }
    try {
      const n = new Notification(title, opts);
      n.onclick = () => {
        window.focus();
        if (view && window.PVApp) window.PVApp.switchView(view);
        n.close();
      };
      return true;
    } catch {
      return false;
    }
  }

  function syncNotificationsUI() {
    const badge = $('notif-status-badge');
    const text = $('notif-status-text');
    const toggleBtn = $('btn-notif-toggle');
    const testBtn = $('btn-notif-test');
    if (!badge || !toggleBtn || !text) return;
    if (typeof Notification === 'undefined') {
      badge.textContent = 'Non supportate';
      badge.className = 'pill-mini';
      text.textContent = 'Questo browser non supporta le notifiche di sistema (su iPhone installa prima la PWA sulla Home).';
      toggleBtn.disabled = true;
      toggleBtn.textContent = 'Non disponibili';
      if (testBtn) testBtn.classList.add('hidden');
      return;
    }
    const perm = Notification.permission;
    const enabled = isNotifUserEnabled() && perm === 'granted';
    if (perm === 'denied') {
      badge.textContent = 'Bloccate';
      badge.className = 'pill-mini pill-warn';
      text.textContent = 'Le notifiche sono bloccate nelle impostazioni del browser per questo sito.';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Riprova permesso';
      if (testBtn) testBtn.classList.add('hidden');
    } else if (enabled) {
      badge.textContent = 'Attive';
      badge.className = 'pill-mini pill-ok';
      text.textContent = 'Avvisi attivi per manutenzioni stampante, bobine in esaurimento, scorte basse ed etichette da ristampare.';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Disattiva notifiche';
      if (testBtn) testBtn.classList.remove('hidden');
    } else {
      badge.textContent = 'Disattive';
      badge.className = 'pill-mini';
      text.textContent = 'Avvisi nativi per manutenzioni stampante, bobine in esaurimento, scorte basse ed etichette QR da ristampare.';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Attiva notifiche';
      if (testBtn) testBtn.classList.add('hidden');
    }
  }

  function evaluateWorkshopNotifications() {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !isNotifUserEnabled()) return;
    if (!window.PVApp || typeof window.PVApp.getAttentionMetrics !== 'function' || !isUnlocked()) return;
    if (window.PVApp.state && window.PVApp.state.clientMode) return;

    const m = window.PVApp.getAttentionMetrics();
    const seen = loadNotifSeen();
    const now = Date.now();
    let dirty = false;

    const maybeNotify = (key, title, body, view) => {
      const prev = Number(seen[key] || 0);
      if (now - prev < NOTIF_DEDUPE_MS) return;
      seen[key] = now;
      dirty = true;
      dispatchSystemNotification(title, body, { tag: key, view });
    };

    if (m.pendingRelabelCount > 0) {
      const first = m.pendingRelabels[0];
      const key = 'relabel_' + (first ? first.revisionId : m.pendingRelabelCount);
      maybeNotify(
        key,
        'PartVault · Etichetta QR da ristampare',
        m.pendingRelabelCount === 1
          ? `${first.partId}: ${first.from} rinumerata in ${first.to}. Ristampa l'etichetta a scaffale.`
          : `${m.pendingRelabelCount} revisioni rinumerate dopo il sync: controlla le etichette QR.`,
        'settings'
      );
    }

    if (m.dueMaintenancePrinters && m.dueMaintenancePrinters.length > 0) {
      const names = m.dueMaintenancePrinters.map((x) => x.name).join(', ');
      maybeNotify(
        'maint_' + m.dueMaintenancePrinters.map((x) => x.id).sort().join('_'),
        'PartVault · Manutenzione stampante',
        `Intervallo ore raggiunto per: ${names}.`,
        'settings'
      );
    }

    if (m.lowSpools && m.lowSpools.length > 0) {
      const top = m.lowSpools.slice(0, 2).map((s) => s.label).join(', ');
      maybeNotify(
        'spools_low_' + m.lowSpools.length,
        'PartVault · Filamenti in esaurimento',
        m.lowSpools.length === 1
          ? `Filamento sotto soglia: ${top}.`
          : `${m.lowSpools.length} filamenti in esaurimento o finiti (${top}${m.lowSpools.length > 2 ? '…' : ''}).`,
        'filaments'
      );
    }

    if (m.lowStockParts && m.lowStockParts.length > 0) {
      const topP = m.lowStockParts.slice(0, 2).map((p) => `${p.id} (${p.stock} pz)`).join(', ');
      maybeNotify(
        'stock_low_' + m.lowStockParts.length,
        'PartVault · Ricambi sotto scorta minima',
        `${m.lowStockParts.length} ${m.lowStockParts.length === 1 ? 'ricambio sotto scorta' : 'ricambi sotto scorta'}: ${topP}.`,
        'catalog'
      );
    }

    for (const k of Object.keys(seen)) {
      if (now - Number(seen[k] || 0) > 7 * NOTIF_DEDUPE_MS) { delete seen[k]; dirty = true; }
    }
    if (dirty) saveNotifSeen(seen);
  }

  function setupSystemNotifications() {
    syncNotificationsUI();
    const toggleBtn = $('btn-notif-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', async () => {
        if (typeof Notification === 'undefined') return;
        if (isNotifUserEnabled() && Notification.permission === 'granted') {
          setNotifUserEnabled(false);
          syncNotificationsUI();
          toast('Notifiche di sistema disattivate su questo dispositivo.', 'info');
          return;
        }
        try {
          const perm = await Notification.requestPermission();
          if (perm === 'granted') {
            setNotifUserEnabled(true);
            syncNotificationsUI();
            toast('Notifiche di sistema attivate.', 'success');
            evaluateWorkshopNotifications();
          } else {
            setNotifUserEnabled(false);
            syncNotificationsUI();
            toast('Permesso notifiche non concesso dal browser.', 'error');
          }
        } catch {
          toast('Impossibile richiedere il permesso notifiche.', 'error');
        }
      });
    }
    const testBtn = $('btn-notif-test');
    if (testBtn) {
      testBtn.addEventListener('click', async () => {
        const ok = await dispatchSystemNotification(
          'PartVault Studio · Test notifiche',
          'Le notifiche di sistema sono attive su questo dispositivo.',
          { tag: 'pv-test-' + Date.now(), view: 'dashboard' }
        );
        if (ok) toast('Notifica di test inviata.', 'success');
        else toast('Impossibile mostrare la notifica su questo browser.', 'error');
      });
    }
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (!ev.data) return;
        if (ev.data.type === 'PV_NAVIGATE_VIEW' && ev.data.view && window.PVApp) {
          window.PVApp.switchView(ev.data.view);
        } else if (ev.data.type === 'PV_BG_SYNC_REQUEST' && window.PVApp && typeof window.PVApp.syncNow === 'function') {
          if (isUnlocked()) window.PVApp.syncNow({ silent: true, checkMetaFirst: false });
        }
      });
    }
  }

  // --- 5) WINDOW CONTROLS OVERLAY ATTIVA (barra titolo desktop integrata) ---
  function syncWcoBar() {
    const bar = $('pv-wco-bar');
    if (!bar) return;
    const comp = textOf('brand-name-display') || 'PartVault Studio';
    const titleEl = $('pv-wco-title');
    if (titleEl) titleEl.textContent = comp;
    const dot = $('sync-dot');
    const st = !dot ? '' : dot.classList.contains('syncing') ? 'syncing'
      : dot.classList.contains('pending') ? 'pending' : dot.classList.contains('connected') ? 'connected' : '';
    const wcoSync = $('pv-wco-sync');
    if (wcoSync) {
      wcoSync.dataset.state = st;
      const lbl = textOf('sync-status-text') || 'Locale';
      wcoSync.title = lbl;
      const txtEl = wcoSync.querySelector('span');
      if (txtEl) txtEl.textContent = st === 'syncing' ? 'Sync…' : st === 'pending' ? 'Da sincronizzare' : st === 'connected' ? 'Drive OK' : 'Locale';
    }
  }

  function setupWindowControlsOverlay() {
    const wco = navigator.windowControlsOverlay;
    if (!wco) return;
    if (!$('pv-wco-bar')) {
      const bar = document.createElement('div');
      bar.id = 'pv-wco-bar';
      bar.setAttribute('aria-label', 'Barra finestra PartVault');
      bar.innerHTML =
        '<div class="pv-wco-brand">' +
          '<img src="icons/icon48.png" alt="" width="16" height="16">' +
          '<span id="pv-wco-title">PartVault Studio</span>' +
        '</div>' +
        '<button type="button" id="pv-wco-search" class="pv-wco-search" title="Ricerca rapida e comandi (Ctrl+K)">' +
          '<span>Cerca ricambi, quote o comandi…</span><kbd>Ctrl+K</kbd>' +
        '</button>' +
        '<button type="button" id="pv-wco-sync" class="pv-wco-sync" title="Sincronizza con Google Drive">' +
          '<i></i><span>Locale</span>' +
        '</button>';
      document.body.appendChild(bar);
      $('pv-wco-search').addEventListener('click', () => {
        if (!isUnlocked()) return;
        if (window.PVApp && typeof window.PVApp.openCommandPalette === 'function') {
          window.PVApp.openCommandPalette();
        }
      });
      $('pv-wco-sync').addEventListener('click', () => {
        if (!isUnlocked()) return;
        const btn = $('btn-sync-now');
        if (btn) btn.click();
      });
    }
    const apply = () => {
      const visible = !!(wco && wco.visible);
      document.body.classList.toggle('pv-wco', visible);
      if (visible) syncWcoBar();
    };
    apply();
    if (typeof wco.addEventListener === 'function') {
      wco.addEventListener('geometrychange', apply);
    }
    const dot = $('sync-dot');
    if (dot) new MutationObserver(syncWcoBar).observe(dot, { attributes: true, attributeFilter: ['class'] });
    const stTxt = $('sync-status-text');
    if (stTxt) new MutationObserver(syncWcoBar).observe(stTxt, { childList: true, characterData: true, subtree: true });
  }

  // --- 6) DOCUMENT PICTURE-IN-PICTURE (Scheda floating sempre in primo piano per CAD / Slicer) ---
  let activePipWindow = null;

  function escHtmlPip(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function openPartInPip(partId) {
    if (!('documentPictureInPicture' in window) || !window.PVApp) return;
    const part = (window.PVApp.parts() || []).find((p) => p.id === partId);
    if (!part) return;

    try {
      if (activePipWindow && !activePipWindow.closed) {
        try { activePipWindow.close(); } catch { /* ignore */ }
      }
      const pipWin = await window.documentPictureInPicture.requestWindow({ width: 360, height: 520 });
      activePipWindow = pipWin;
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const doc = pipWin.document;
      doc.title = `${part.id} · ${part.name || 'Scheda'}`;

      const style = doc.createElement('style');
      style.textContent =
        `*{box-sizing:border-box;margin:0;padding:0;font-family:"Fira Sans",system-ui,sans-serif}` +
        `body{background:${isDark ? '#0E1821' : '#F4F5F3'};color:${isDark ? '#E7ECEF' : '#13212D'};padding:14px;font-size:13px;line-height:1.45}` +
        `.head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}` +
        `.chips{display:flex;gap:6px;align-items:center;flex-wrap:wrap}` +
        `.chip{background:${isDark ? '#1D2E3C' : '#13212D'};color:#E2A93B;font-weight:700;font-size:11px;padding:3px 7px;border-radius:6px;font-family:ui-monospace,monospace}` +
        `.rev{background:${isDark ? 'rgba(226,169,59,0.16)' : 'rgba(143,95,12,0.14)'};color:${isDark ? '#E8B04A' : '#8F5F0C'};font-weight:700;font-size:11px;padding:3px 7px;border-radius:6px}` +
        `.name{font-size:16px;font-weight:800;margin-bottom:2px}` +
        `.sub{font-size:12px;color:${isDark ? '#8A99A6' : '#55636E'};margin-bottom:10px}` +
        `.photo{width:100%;max-height:145px;object-fit:contain;border-radius:10px;background:${isDark ? '#142029' : '#E6E9E6'};margin-bottom:10px;display:block}` +
        `.card{background:${isDark ? '#142029' : '#FFFFFF'};border:1px solid ${isDark ? 'rgba(196,214,230,0.12)' : 'rgba(19,33,45,0.12)'};border-radius:10px;padding:10px;margin-bottom:10px}` +
        `.row{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid ${isDark ? 'rgba(196,214,230,0.07)' : 'rgba(19,33,45,0.07)'}}` +
        `.row:last-child{border-bottom:none}` +
        `.lbl{color:${isDark ? '#8A99A6' : '#55636E'};font-size:12px}` +
        `.val{font-weight:600;text-align:right}` +
        `.stock-bar{display:flex;align-items:center;justify-content:space-between;gap:8px}` +
        `.stepper{display:flex;align-items:center;gap:8px}` +
        `button{cursor:pointer;border:1px solid ${isDark ? 'rgba(196,214,230,0.18)' : 'rgba(19,33,45,0.18)'};background:${isDark ? '#1A2833' : '#F1F3F0'};color:inherit;border-radius:7px;padding:4px 10px;font-weight:700;font-size:12px}` +
        `button:hover{border-color:#E2A93B}` +
        `.notes{white-space:pre-wrap;font-size:12px;color:${isDark ? '#C5D1DA' : '#2D3C48'}}`;
      doc.head.appendChild(style);

      const renderPip = () => {
        const cur = (window.PVApp.parts() || []).find((p) => p.id === partId) || part;
        const fil = cur.filamentId ? window.PVApp.findFilamentById(cur.filamentId) : null;
        const prn = cur.printerId ? window.PVApp.findPrinterById(cur.printerId) : null;
        const mat = typeof window.PVApp.getPartMaterial === 'function' ? window.PVApp.getPartMaterial(cur) : (cur.material || '');
        const imgEl = $('psm-main-photo');
        const photoSrc = (imgEl && !imgEl.classList.contains('hidden') && imgEl.src) ? imgEl.src : '';
        const stockNum = Number(cur.stock || 0);

        const specRows = [
          ['Misure', cur.dimensions || '—'],
          ['Materiale', mat || '—'],
          ['Filamento', fil ? [fil.code, fil.model, fil.colorName].filter(Boolean).join(' · ') : '—'],
          ['Stampante', prn ? prn.name : '—'],
          ['Tempo stampa', cur.printTime || '—'],
          ['Peso', cur.weight ? `${cur.weight} g` : '—'],
          ['Ubicazione', cur.stockLocation || '—']
        ].filter(([, v]) => v && v !== '—');

        doc.body.innerHTML =
          `<div class="head"><div class="chips"><span class="chip">${escHtmlPip(cur.id)}</span><span class="rev">${escHtmlPip(cur.revision || 'Rev. A')}</span></div>` +
          `${cur.dimensions ? '<button type="button" id="pip-copy-dim">Copia quote</button>' : ''}</div>` +
          `<div class="name">${escHtmlPip(cur.name || cur.id)}</div>` +
          `<div class="sub">${escHtmlPip(cur.model ? `${cur.brand} · ${cur.model}` : (cur.brand || ''))}</div>` +
          `${photoSrc ? `<img class="photo" src="${escHtmlPip(photoSrc)}" alt="">` : ''}` +
          `<div class="card stock-bar"><span class="lbl">Giacenza a scaffale</span><div class="stepper"><button type="button" id="pip-dec">−</button><strong id="pip-stock">${stockNum}</strong><button type="button" id="pip-inc">+</button></div></div>` +
          `<div class="card">${specRows.map(([k, v]) => `<div class="row"><span class="lbl">${escHtmlPip(k)}</span><span class="val">${escHtmlPip(v)}</span></div>`).join('') || '<div class="lbl">Nessuna specifica tecnica</div>'}</div>` +
          `${cur.notes ? `<div class="card"><div class="lbl" style="margin-bottom:4px">Note tecniche officina</div><div class="notes">${escHtmlPip(cur.notes)}</div></div>` : ''}`;

        const btnCopy = doc.getElementById('pip-copy-dim');
        if (btnCopy) {
          btnCopy.addEventListener('click', () => {
            navigator.clipboard.writeText(cur.dimensions || '').then(() => {
              btnCopy.textContent = 'Copiate ✓';
              setTimeout(() => { if (!pipWin.closed) btnCopy.textContent = 'Copia quote'; }, 1200);
            }).catch(() => {});
          });
        }
        const btnDec = doc.getElementById('pip-dec');
        const btnInc = doc.getElementById('pip-inc');
        if (btnDec) btnDec.addEventListener('click', async () => { await window.PVApp.adjustStock(cur.id, -1); renderPip(); });
        if (btnInc) btnInc.addEventListener('click', async () => { await window.PVApp.adjustStock(cur.id, 1); renderPip(); });
      };

      renderPip();
      const unsub = typeof window.PVApp.onChange === 'function' ? window.PVApp.onChange(() => { if (!pipWin.closed) renderPip(); }) : null;
      pipWin.addEventListener('pagehide', () => {
        if (unsub) unsub();
        if (activePipWindow === pipWin) activePipWindow = null;
      });
    } catch (err) {
      toast('Impossibile aprire la finestra floating (PiP): ' + (err && err.message ? err.message : err), 'error');
    }
  }

  function setupDocumentPip() {
    const btn = $('btn-psm-pip');
    if (!btn) return;
    if (!('documentPictureInPicture' in window)) {
      btn.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');
    btn.addEventListener('click', () => {
      const pid = (window.PVApp && typeof window.PVApp.getCurrentSummaryPartId === 'function')
        ? window.PVApp.getCurrentSummaryPartId()
        : textOf('psm-id');
      if (pid) openPartInPip(pid);
    });
  }

  // --- 7) DETTATURA VOCALE OFFICINA (Web Speech API) ---
  function setupVoiceDictation() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    let activeRec = null;
    let activeBtn = null;

    const stopActive = () => {
      if (activeRec) {
        try { activeRec.stop(); } catch { /* ignore */ }
        activeRec = null;
      }
      if (activeBtn) {
        activeBtn.classList.remove('is-recording');
        activeBtn.setAttribute('aria-pressed', 'false');
        activeBtn = null;
      }
    };

    const attachMic = (fieldId, label) => {
      const field = $(fieldId);
      if (!field || field.dataset.pvMicAttached) return;
      field.dataset.pvMicAttached = '1';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pv-mic-btn';
      btn.title = `Detta vocalmente (${label})`;
      btn.setAttribute('aria-label', `Detta vocalmente ${label}`);
      btn.setAttribute('aria-pressed', 'false');
      btn.innerHTML = '<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>';

      if (field.tagName === 'TEXTAREA') {
        const wrap = document.createElement('div');
        wrap.className = 'pv-mic-wrap';
        field.parentNode.insertBefore(wrap, field);
        wrap.appendChild(field);
        wrap.appendChild(btn);
      } else {
        field.insertAdjacentElement('afterend', btn);
      }

      btn.addEventListener('click', () => {
        if (activeBtn === btn) {
          stopActive();
          return;
        }
        stopActive();
        try {
          const rec = new SR();
          rec.lang = 'it-IT';
          rec.continuous = false;
          rec.interimResults = false;
          activeRec = rec;
          activeBtn = btn;
          btn.classList.add('is-recording');
          btn.setAttribute('aria-pressed', 'true');
          buzz(8);

          rec.onresult = (ev) => {
            let chunk = '';
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
              if (ev.results[i].isFinal && ev.results[i][0]) {
                chunk += ev.results[i][0].transcript;
              }
            }
            const clean = chunk.trim();
            if (clean) {
              const prev = field.value.trim();
              field.value = prev ? (prev + (/[.!?]$/.test(prev) ? ' ' : '. ') + clean) : clean;
              field.dispatchEvent(new Event('input', { bubbles: true }));
              toast('Nota dettata inserita.', 'success');
            }
          };
          rec.onerror = (ev) => {
            if (ev && ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
              toast('Dettatura vocale non disponibile: ' + ev.error, 'error');
            }
            stopActive();
          };
          rec.onend = () => {
            if (activeRec === rec) stopActive();
          };
          rec.start();
        } catch {
          stopActive();
          toast('Microfono non accessibile su questo browser.', 'error');
        }
      });
    };

    attachMic('f-notes', 'Note tecniche');
    attachMic('f-client-notes', 'Descrizione cliente');
    attachMic('f-rev-note-input', 'Nota revisione');

    const edModal = $('editor-modal');
    if (edModal) {
      new MutationObserver(() => {
        if (edModal.classList.contains('hidden')) stopActive();
      }).observe(edModal, { attributes: true, attributeFilter: ['class'] });
    }
  }

  // --- 8) CARTELLA DI LAVORO LOCALE PC (File System Access API + PartDB handles) ---
  const LOCAL_DIR_KEY = 'pv_local_workshop_dir';
  let localDirHandle = null;

  function syncLocalFolderUI() {
    const box = $('local-folder-box');
    if (!box) return;
    const supported = typeof window.showDirectoryPicker === 'function';
    box.classList.toggle('hidden', !supported);
    if (!supported) return;

    const badge = $('local-folder-status-badge');
    const txt = $('local-folder-status-text');
    const pickBtn = $('btn-local-folder-pick');
    const clearBtn = $('btn-local-folder-clear');

    if (localDirHandle) {
      if (badge) { badge.textContent = localDirHandle.name || 'Collegata'; badge.classList.add('pill-ok'); }
      if (txt) txt.textContent = `Cartella attiva: "${localDirHandle.name}". I backup .zip e il tasto "Salva 3D in cartella" scrivono direttamente qui.`;
      if (pickBtn) pickBtn.textContent = 'Cambia cartella';
      if (clearBtn) clearBtn.classList.remove('hidden');
    } else {
      if (badge) { badge.textContent = 'Non collegata'; badge.classList.remove('pill-ok'); }
      if (txt) txt.textContent = 'Collega una cartella del PC (es. progetti Bambu Studio o backup) per salvare file 3D e backup .zip con un clic senza passare da Download.';
      if (pickBtn) pickBtn.textContent = 'Scegli cartella';
      if (clearBtn) clearBtn.classList.add('hidden');
    }
    syncPsmSaveLocalButton();
  }

  function syncPsmSaveLocalButton() {
    const btn = $('btn-psm-save-local');
    if (!btn) return;
    if (!localDirHandle || !window.PVApp) {
      btn.classList.add('hidden');
      return;
    }
    const pid = typeof window.PVApp.getCurrentSummaryPartId === 'function' ? window.PVApp.getCurrentSummaryPartId() : textOf('psm-id');
    const part = (window.PVApp.parts() || []).find((p) => p.id === pid);
    const ref = part && typeof window.PVApp.getFirst3DFileRef === 'function' ? window.PVApp.getFirst3DFileRef(part) : null;
    btn.classList.toggle('hidden', !ref);
  }

  async function ensureLocalDirPermission() {
    if (!localDirHandle) return false;
    try {
      const q = await localDirHandle.queryPermission({ mode: 'readwrite' });
      if (q === 'granted') return true;
      const r = await localDirHandle.requestPermission({ mode: 'readwrite' });
      return r === 'granted';
    } catch {
      return false;
    }
  }

  async function saveBlobToLocalFolder(filename, blob, { silent = false } = {}) {
    if (!localDirHandle || !blob) return false;
    const okPerm = await ensureLocalDirPermission();
    if (!okPerm) {
      if (!silent) toast('Permesso scrittura sulla cartella locale negato.', 'error');
      return false;
    }
    try {
      const safeName = String(filename || 'file.bin').replace(/[<>:"/\\|?*]/g, '_');
      const fh = await localDirHandle.getFileHandle(safeName, { create: true });
      const writable = await fh.createWritable();
      await writable.write(blob);
      await writable.close();
      if (!silent) toast(`Salvato in "${localDirHandle.name}/${safeName}".`, 'success');
      return true;
    } catch (err) {
      if (!silent) toast('Errore salvataggio locale: ' + (err && err.message ? err.message : err), 'error');
      return false;
    }
  }

  window.PVLocalFolder = {
    hasFolder: () => !!localDirHandle,
    getName: () => (localDirHandle && localDirHandle.name) || '',
    saveBlob: saveBlobToLocalFolder
  };

  async function setupLocalWorkshopFolder() {
    if (typeof window.showDirectoryPicker !== 'function') {
      syncLocalFolderUI();
      return;
    }
    try {
      if (typeof PartDB !== 'undefined' && typeof PartDB.getCache === 'function') {
        const rec = await PartDB.getCache(LOCAL_DIR_KEY);
        if (rec && rec.value && typeof rec.value.getFileHandle === 'function') {
          localDirHandle = rec.value;
        }
      }
    } catch { /* ignore */ }
    syncLocalFolderUI();

    const pickBtn = $('btn-local-folder-pick');
    if (pickBtn) {
      pickBtn.addEventListener('click', async () => {
        try {
          const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
          if (!handle) return;
          localDirHandle = handle;
          if (typeof PartDB !== 'undefined' && typeof PartDB.setCache === 'function') {
            await PartDB.setCache(LOCAL_DIR_KEY, handle);
          }
          syncLocalFolderUI();
          toast(`Cartella locale "${handle.name}" collegata!`, 'success');
        } catch (err) {
          if (err && err.name !== 'AbortError') {
            toast('Impossibile collegare la cartella locale.', 'error');
          }
        }
      });
    }

    const clearBtn = $('btn-local-folder-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', async () => {
        localDirHandle = null;
        if (typeof PartDB !== 'undefined' && typeof PartDB.deleteCache === 'function') {
          await PartDB.deleteCache(LOCAL_DIR_KEY);
        }
        syncLocalFolderUI();
        toast('Cartella locale scollegata.', 'info');
      });
    }

    const save3dBtn = $('btn-psm-save-local');
    if (save3dBtn) {
      save3dBtn.addEventListener('click', async () => {
        if (!localDirHandle || !window.PVApp) return;
        const pid = typeof window.PVApp.getCurrentSummaryPartId === 'function' ? window.PVApp.getCurrentSummaryPartId() : textOf('psm-id');
        const part = (window.PVApp.parts() || []).find((p) => p.id === pid);
        const ref = part && typeof window.PVApp.getFirst3DFileRef === 'function' ? window.PVApp.getFirst3DFileRef(part) : null;
        if (!ref) { toast('Nessun file 3D allegato a questa scheda.', 'info'); return; }
        const rec = typeof window.PVApp.getPartFileBlob === 'function' ? await window.PVApp.getPartFileBlob(ref.id) : null;
        if (!rec || !rec.blob) {
          toast('File 3D non ancora scaricato su questo dispositivo: aprilo prima nel Viewer 3D.', 'info');
          return;
        }
        await saveBlobToLocalFolder(ref.name || `${part.id}.3mf`, rec.blob, { silent: false });
      });
    }

    const psm = $('part-summary-modal');
    if (psm) {
      new MutationObserver(() => {
        if (!psm.classList.contains('hidden')) syncPsmSaveLocalButton();
      }).observe(psm, { attributes: true, attributeFilter: ['class'] });
    }
  }

  // --- 9) MOBILE NATIVE POLISH (v9.3.9) ---
  let orientationLockedByPwa = false;
  function lockPortraitOrientation(wantLock) {
    if (!mqPhone.matches) return;
    try {
      if (!screen.orientation) return;
      if (wantLock && typeof screen.orientation.lock === 'function') {
        screen.orientation.lock('portrait').then(() => { orientationLockedByPwa = true; }).catch(() => {});
      } else if (!wantLock && orientationLockedByPwa && typeof screen.orientation.unlock === 'function') {
        orientationLockedByPwa = false;
        screen.orientation.unlock();
      }
    } catch { /* ignore */ }
  }

  // 9a. Dynamic <meta name="theme-color"> for immersive full-screen dark/camera/3D overlays
  function syncDynamicThemeColor() {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) return;
    const immersiveOpen = !!(
      ($('lightbox') && !$('lightbox').classList.contains('hidden')) ||
      ($('pwa-scan') && !$('pwa-scan').classList.contains('hidden')) ||
      ($('pv-spool-rec') && !$('pv-spool-rec').classList.contains('hidden')) ||
      ($('pv-color-matcher') && !$('pv-color-matcher').classList.contains('hidden')) ||
      ($('viewer3d-modal') && !$('viewer3d-modal').classList.contains('hidden'))
    );
    if (immersiveOpen) {
      metaTheme.setAttribute('content', '#000000');
    } else {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      metaTheme.setAttribute('content', !isUnlocked() ? '#0C1824' : isDark ? '#0B1520' : '#E9EEF3');
    }
    const camOpen = !!(
      ($('pwa-scan') && !$('pwa-scan').classList.contains('hidden')) ||
      ($('pv-spool-rec') && !$('pv-spool-rec').classList.contains('hidden')) ||
      ($('pv-color-matcher') && !$('pv-color-matcher').classList.contains('hidden'))
    );
    if (camOpen && !orientationLockedByPwa) lockPortraitOrientation(true);
    else if (!camOpen && orientationLockedByPwa) lockPortraitOrientation(false);
  }

  function setupDynamicThemeColorObserver() {
    // v9.3.13 Instant App: eliminato il MutationObserver globale subtree su document.body!
    // Osserviamo SOLO i 3 nodi overlay fissi + data-theme, e esponiamo PVSyncThemeColor per i moduli lazy.
    window.PVSyncThemeColor = () => { syncDynamicThemeColor(); aggiornaIndietro(); };
    const obs = new MutationObserver(() => syncDynamicThemeColor());
    ['lightbox', 'pwa-scan', 'viewer3d-modal', 'lock-screen'].forEach((id) => {
      const el = $(id);
      if (el) obs.observe(el, { attributes: true, attributeFilter: ['class'] });
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    syncDynamicThemeColor();
  }

  // 9b. Block browser contextmenu on UI chrome (keep native menu on inputs/textareas/notes)
  function setupNativeContextMenuGuard() {
    document.addEventListener('contextmenu', (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('input, textarea, [contenteditable="true"], .psm-notes-box, .client-notes, .pv-selectable')) return;
      if (t.closest('#pv-nav, #pv-appbar, .sidebar, .command-bar, button, .btn, .part-card, .queue-card, .fil-card, .pv-dash-tile, .lightbox, .modal-header, .pv-sheet, .pv-fab')) {
        e.preventDefault();
      }
    });
  }

  // 9c. Left-edge swipe back gesture on mobile (iOS/Android native feel)
  function setupEdgeSwipeBack() {
    let edge = null;
    document.addEventListener('touchstart', (e) => {
      if (!mqPhone.matches || e.touches.length !== 1) return;
      if (!anyModalOpen()) return;
      const t0 = e.touches[0];
      if (t0.clientX > 26) return;
      // Do not hijack 3D viewport, camera overlays, lightbox (has its own swipe), or inputs
      if (e.target.closest('#viewer3d-stage, #viewer3d-canvas, #lightbox, #pwa-scan, #pv-spool-rec, #pv-color-matcher, input, textarea, select')) return;
      edge = { x0: t0.clientX, y0: t0.clientY, dx: 0, active: false };
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
      if (!edge || e.touches.length !== 1) { edge = null; return; }
      const dx = e.touches[0].clientX - edge.x0;
      const dy = Math.abs(e.touches[0].clientY - edge.y0);
      if (!edge.active) {
        if (dy > 24 && dy > dx) { edge = null; return; }
        if (dx > 16 && dx > dy * 1.3) edge.active = true;
      }
      if (edge.active) edge.dx = Math.max(0, dx);
    }, { passive: true });

    const finishEdge = () => {
      if (!edge) return;
      const triggered = edge.active && edge.dx > 76;
      edge = null;
      if (triggered && anyModalOpen()) {
        buzz(8);
        closeTopmostOverlay();
      }
    };
    document.addEventListener('touchend', finishEdge, { passive: true });
    document.addEventListener('touchcancel', () => { edge = null; }, { passive: true });
  }

  // 9d. Native Gesture Lightbox (pinch-to-zoom, pan, double-tap, gallery swipe, vertical swipe-down)
  function setupNativeLightbox() {
    const lb = $('lightbox');
    const stage = $('lightbox-stage');
    const img = $('lightbox-img');
    const prevBtn = $('btn-lightbox-prev');
    const nextBtn = $('btn-lightbox-next');
    const counterEl = $('lightbox-counter');
    const dotsEl = $('lightbox-dots');
    if (!lb || !img || !stage) return;

    let gallery = [];
    let gIndex = 0;
    let scale = 1;
    let tx = 0;
    let ty = 0;
    let lastTapAt = 0;
    let lockTimer = null;

    const setGestureLock = () => {
      lb.dataset.pvGestureLock = '1';
      if (lockTimer) clearTimeout(lockTimer);
      lockTimer = setTimeout(() => { lb.dataset.pvGestureLock = ''; }, 320);
    };

    const applyTransform = (animate = false) => {
      img.style.transition = animate ? 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease' : 'none';
      img.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
      lb.classList.toggle('is-zoomed', scale > 1.02);
    };

    const clampPan = () => {
      if (scale <= 1) { tx = 0; ty = 0; return; }
      const rect = img.getBoundingClientRect();
      const baseW = rect.width / scale;
      const baseH = rect.height / scale;
      const maxX = Math.max(0, ((baseW * scale) - window.innerWidth) / 2 + 24);
      const maxY = Math.max(0, ((baseH * scale) - window.innerHeight) / 2 + 24);
      tx = Math.max(-maxX, Math.min(maxX, tx));
      ty = Math.max(-maxY, Math.min(maxY, ty));
    };

    const resetTransform = (animate = false) => {
      scale = 1; tx = 0; ty = 0;
      lb.style.backgroundColor = '';
      applyTransform(animate);
    };

    const renderGalleryChrome = () => {
      const multi = gallery.length > 1;
      if (prevBtn) prevBtn.classList.toggle('hidden', !multi);
      if (nextBtn) nextBtn.classList.toggle('hidden', !multi);
      if (counterEl) {
        counterEl.classList.toggle('hidden', !multi);
        if (multi) counterEl.textContent = `${gIndex + 1} / ${gallery.length}`;
      }
      if (dotsEl) {
        dotsEl.classList.toggle('hidden', !multi);
        dotsEl.innerHTML = '';
        if (multi) {
          gallery.forEach((_, idx) => {
            const d = document.createElement('span');
            d.className = 'lightbox-dot' + (idx === gIndex ? ' active' : '');
            dotsEl.appendChild(d);
          });
        }
      }
    };

    const showIndex = (nextIdx) => {
      if (gallery.length < 2) return;
      gIndex = (nextIdx + gallery.length) % gallery.length;
      img.src = gallery[gIndex];
      resetTransform(false);
      renderGalleryChrome();
      buzz(5);
    };

    const collectGalleryFromContext = () => {
      const curSrc = img.getAttribute('src') || img.src || '';
      const sources = [];
      const pushSrc = (s) => {
        if (!s || sources.includes(s)) return;
        sources.push(s);
      };
      const psmOpen = $('part-summary-modal') && !$('part-summary-modal').classList.contains('hidden');
      const clientOpen = $('client-modal') && !$('client-modal').classList.contains('hidden');
      const editorOpen = $('editor-modal') && !$('editor-modal').classList.contains('hidden');

      if (psmOpen) {
        document.querySelectorAll('#psm-thumbs img').forEach((el) => pushSrc(el.src));
      } else if (clientOpen) {
        document.querySelectorAll('#client-thumbs img').forEach((el) => pushSrc(el.src));
      } else if (editorOpen) {
        document.querySelectorAll('#editor-photos-grid img').forEach((el) => pushSrc(el.src));
      }
      if (curSrc && !sources.includes(curSrc)) sources.unshift(curSrc);
      gallery = sources;
      gIndex = Math.max(0, gallery.indexOf(curSrc));
      renderGalleryChrome();
    };

    if (prevBtn) prevBtn.addEventListener('click', (e) => { e.stopPropagation(); showIndex(gIndex - 1); });
    if (nextBtn) nextBtn.addEventListener('click', (e) => { e.stopPropagation(); showIndex(gIndex + 1); });

    // Keyboard navigation when lightbox is open
    window.addEventListener('keydown', (e) => {
      if (lb.classList.contains('hidden') || gallery.length < 2) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); showIndex(gIndex - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); showIndex(gIndex + 1); }
    });

    // Double-click zoom on desktop
    img.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      setGestureLock();
      if (scale > 1.05) {
        resetTransform(true);
      } else {
        scale = 2.4; tx = 0; ty = 0;
        applyTransform(true);
      }
    });

    // Touch gestures: 2-finger pinch zoom, 1-finger pan (zoomed), horizontal swipe (gallery), vertical swipe-down (close)
    let mode = null; // 'pinch' | 'pan' | 'swipe-x' | 'swipe-y' | 'tap'
    let pStartDist = 0, pStartScale = 1, pStartTx = 0, pStartTy = 0, pMidX = 0, pMidY = 0;
    let sX0 = 0, sY0 = 0, sTx0 = 0, sTy0 = 0, curDx = 0, curDy = 0;

    const touchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    stage.addEventListener('touchstart', (e) => {
      if (lb.classList.contains('hidden')) return;
      if (e.touches.length === 2) {
        e.preventDefault();
        mode = 'pinch';
        pStartDist = Math.max(10, touchDist(e.touches[0], e.touches[1]));
        pStartScale = scale;
        pStartTx = tx;
        pStartTy = ty;
        pMidX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        pMidY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      } else if (e.touches.length === 1) {
        sX0 = e.touches[0].clientX;
        sY0 = e.touches[0].clientY;
        sTx0 = tx;
        sTy0 = ty;
        curDx = 0;
        curDy = 0;
        mode = scale > 1.05 ? 'pan' : 'tap';
      }
    }, { passive: false });

    stage.addEventListener('touchmove', (e) => {
      if (lb.classList.contains('hidden') || !mode) return;
      if (mode === 'pinch' && e.touches.length === 2) {
        e.preventDefault();
        const dist = touchDist(e.touches[0], e.touches[1]);
        scale = Math.max(1, Math.min(4, pStartScale * (dist / pStartDist)));
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        tx = pStartTx + (midX - pMidX);
        ty = pStartTy + (midY - pMidY);
        clampPan();
        applyTransform(false);
        return;
      }
      if (e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - sX0;
      const dy = e.touches[0].clientY - sY0;
      curDx = dx;
      curDy = dy;

      if (mode === 'pan') {
        e.preventDefault();
        tx = sTx0 + dx;
        ty = sTy0 + dy;
        clampPan();
        applyTransform(false);
        return;
      }

      if (mode === 'tap') {
        if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
          if (Math.abs(dx) > Math.abs(dy) * 1.15 && gallery.length > 1) {
            mode = 'swipe-x';
          } else if (dy > 10 && Math.abs(dy) >= Math.abs(dx)) {
            mode = 'swipe-y';
          }
        }
      }

      if (mode === 'swipe-x') {
        e.preventDefault();
        tx = dx;
        ty = 0;
        applyTransform(false);
      } else if (mode === 'swipe-y') {
        e.preventDefault();
        const down = Math.max(0, dy);
        tx = dx * 0.25;
        ty = down;
        const alpha = Math.max(0.18, 0.94 * (1 - down / 340));
        lb.style.backgroundColor = `rgba(12, 14, 18, ${alpha.toFixed(3)})`;
        applyTransform(false);
      }
    }, { passive: false });

    const finishTouch = () => {
      if (!mode) return;
      const prevMode = mode;
      mode = null;

      if (prevMode === 'pinch') {
        setGestureLock();
        if (scale < 1.08) resetTransform(true);
        else { clampPan(); applyTransform(true); }
        return;
      }
      if (prevMode === 'pan') {
        setGestureLock();
        clampPan();
        applyTransform(true);
        return;
      }
      if (prevMode === 'swipe-x') {
        setGestureLock();
        if (curDx < -64) showIndex(gIndex + 1);
        else if (curDx > 64) showIndex(gIndex - 1);
        else resetTransform(true);
        return;
      }
      if (prevMode === 'swipe-y') {
        setGestureLock();
        if (curDy > 110) {
          buzz(8);
          img.style.transition = 'transform 0.18s ease, opacity 0.18s ease';
          img.style.transform = `translate3d(${tx}px, ${window.innerHeight * 0.55}px, 0) scale(0.86)`;
          img.style.opacity = '0';
          lb.style.backgroundColor = 'rgba(12, 14, 18, 0)';
          setTimeout(() => {
            const closeBtn = $('btn-lightbox-close');
            if (closeBtn) closeBtn.click();
            img.style.opacity = '';
            resetTransform(false);
          }, 160);
        } else {
          resetTransform(true);
        }
        return;
      }
      if (prevMode === 'tap') {
        const now = Date.now();
        if (now - lastTapAt < 300) {
          lastTapAt = 0;
          setGestureLock();
          buzz(6);
          if (scale > 1.05) resetTransform(true);
          else { scale = 2.4; tx = 0; ty = 0; applyTransform(true); }
        } else {
          lastTapAt = now;
        }
      }
    };

    stage.addEventListener('touchend', finishTouch, { passive: true });
    stage.addEventListener('touchcancel', () => { mode = null; resetTransform(true); }, { passive: true });

    // Sync gallery whenever lightbox opens or closes
    new MutationObserver(() => {
      if (!lb.classList.contains('hidden')) {
        resetTransform(false);
        collectGalleryFromContext();
      } else {
        gallery = [];
        resetTransform(false);
      }
    }).observe(lb, { attributes: true, attributeFilter: ['class'] });
  }

  // 9e. Offline / Online subtle network pill + auto-sync on reconnect
  function setupNetworkStatusBanner() {
    if ($('pv-net-pill')) return;
    const pill = document.createElement('div');
    pill.id = 'pv-net-pill';
    pill.className = 'pv-net-pill hidden';
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    document.body.appendChild(pill);

    let hideTimer = null;
    let wasOffline = !navigator.onLine;

    const showOffline = () => {
      wasOffline = true;
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      pill.classList.remove('hidden', 'is-online');
      pill.classList.add('is-offline');
      pill.innerHTML = '<i></i><span>Offline · modifiche salvate sul dispositivo</span>';
    };

    const showBackOnline = () => {
      if (!wasOffline) return;
      wasOffline = false;
      pill.classList.remove('hidden', 'is-offline');
      pill.classList.add('is-online');
      const canSync = isUnlocked() && window.PVApp && typeof window.PVApp.syncNow === 'function'
        && typeof DriveSync !== 'undefined' && window.PVApp.state && DriveSync.isConfigured(window.PVApp.state.settings);
      pill.innerHTML = canSync
        ? '<i></i><span>Di nuovo online · sincronizzazione…</span>'
        : '<i></i><span>Di nuovo online</span>';
      if (canSync) {
        setTimeout(() => {
          try { window.PVApp.syncNow({ silent: true, checkMetaFirst: false }); } catch { /* ignore */ }
        }, 700);
      }
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        pill.classList.add('hidden');
      }, 3200);
    };

    window.addEventListener('offline', showOffline);
    window.addEventListener('online', showBackOnline);
    if (!navigator.onLine) showOffline();
  }

  function init() {
    document.documentElement.classList.add('is-pwa-root');
    document.body.classList.add('is-pwa');
    showSplash();
    buildScanner();
    buildShell();
    buildColorMatcherTriggers();
    setupKeypad();
    setupMobileKeyboardUX();
    setupWindowControlsOverlay();
    setupDocumentPip();
    setupVoiceDictation();
    setupLocalWorkshopFolder();
    setupNativeLightbox();
    setupEdgeSwipeBack();
    setupNativeContextMenuGuard();
    setupDynamicThemeColorObserver();
    setupNetworkStatusBanner();
    setupFileHandlersQueue();
    setupBiometricUnlock();
    setupSystemNotifications();
    registerServiceWorker();
    setupNativeDisplaySupport();

    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* ignore */ }

    whenAppReadyAndUnlocked(async () => {
      syncBiometricUI();
      syncNotificationsUI();
      updateAppBadge();
      updateAllFilterBadges();
      if (window.PVApp && typeof window.PVApp.onChange === 'function') {
        window.PVApp.onChange(() => {
          syncBiometricUI();
          updateAppBadge();
          evaluateWorkshopNotifications();
          flushQueuedIncomingFiles();
        });
      }
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          updateAppBadge();
          evaluateWorkshopNotifications();
        }
      });

      await applyPendingInvite();
      await consumeIncomingShareCache();
      await applyPendingShare();
      await applyPendingAction();
      await applyPendingProtocol();
      syncWcoBar();
      flushQueuedIncomingFiles();
      setTimeout(evaluateWorkshopNotifications, 1800);
    });
  }

  captureIncoming();
  document.addEventListener('DOMContentLoaded', init);
})();
