// PartVault Studio v4.3.6 — PWA "app nativa"
// Non modifica app.js: aggiunge la shell da app (barra in alto, menu in basso, + flottante,
// menu ⋯, tirare per sincronizzare, fogli trascinabili, tastierino PIN), lo scanner QR,
// il link d'invito, la condivisione da Android, l'installazione e gli aggiornamenti.
(() => {
  const isExtension = typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;
  if (isExtension) return;

  const $ = (id) => document.getElementById(id);
  const PENDING_INVITE = 'pv_pending_invite';
  const PENDING_SHARE = 'pv_pending_share';
  const PENDING_ACTION = 'pv_pending_action';
  const INSTALL_DISMISSED = 'pv_install_dismissed_v436';
  let scanStream = null;
  let scanTimer = null;
  let deferredInstallPrompt = null;
  let swReloading = false;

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
    } else if (qs.has('view') || qs.has('action')) {
      const act = { view: qs.get('view') || '', action: qs.get('action') || '' };
      try { sessionStorage.setItem(PENDING_ACTION, JSON.stringify(act)); } catch { /* ignore */ }
      history.replaceState(null, '', location.pathname);
    }
  }

  function toast(msg) {
    const box = $('toast-container');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3800);
  }

  function waitUntil(predicate, maxWaitMs = 4000, stepMs = 40) {
    return new Promise((resolve) => {
      const started = Date.now();
      const check = () => {
        try {
          if (predicate()) { resolve(true); return; }
        } catch { /* ignore */ }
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

  // Attende che app.js abbia completato init() e che eventuale schermata PIN sia superata
  async function whenAppReadyAndUnlocked(fn) {
    await waitUntil(() => !!$('main-nav-tabs') && !!$('search-input'), 5000, 50);
    // Breve attesa di 2 frame per lasciare comparire #lock-screen se lockOnStartup e attivo
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 220));
    if (isUnlocked()) {
      fn();
      return;
    }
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
  // Installazione: avviso dentro la pagina (non copre nulla), rimandabile 14 giorni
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

    // Dentro la pagina, sopra il contenuto: non copre menu, pulsanti o notifiche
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
      toast('PartVault installata: aprila dall\'icona sulla schermata Home.');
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
  // Aggiornamenti: subito se non c'è lavoro in corso, altrimenti su richiesta
  // ---------------------------------------------------------------------------
  function hasWorkInProgress() {
    if (!isUnlocked()) return false;
    const ed = $('editor-modal');
    if (ed && !ed.classList.contains('hidden')) return true;
    if (document.querySelector('.modal-backdrop:not(.hidden)')) return true;
    const dot = $('sync-dot');
    if (dot && dot.classList.contains('syncing')) return true;
    const scan = $('pwa-scan');
    return !!(scan && !scan.classList.contains('hidden'));
  }

  function showUpdateBanner() {
    if ($('pwa-update')) return;
    const bar = document.createElement('div');
    bar.id = 'pwa-update';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>Nuova versione pronta.</span>' +
      '<button type="button" class="btn btn-sm" id="pwa-update-later">Dopo</button>' +
      '<button type="button" class="btn btn-sm btn-primary" id="pwa-update-go">Aggiorna</button>';
    document.body.appendChild(bar);
    $('pwa-update-go').addEventListener('click', () => { swReloading = true; location.reload(); });
    $('pwa-update-later').addEventListener('click', () => bar.remove());
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const isSecure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isSecure) return;

    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloading) return;
      if (performance.now() < 8000 || !hasWorkInProgress()) {
        swReloading = true;
        location.reload();
        return;
      }
      showUpdateBanner();
    });

    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    }).catch((err) => console.warn('Service worker non registrato:', err));
  }

  // ---------------------------------------------------------------------------
  // Link d'invito, Shortcuts e Condivisione da Android
  // ---------------------------------------------------------------------------
  async function applyPendingInvite() {
    let code = '';
    try { code = sessionStorage.getItem(PENDING_INVITE) || ''; } catch { /* ignore */ }
    if (!code) return;
    try { sessionStorage.removeItem(PENDING_INVITE); } catch { /* ignore */ }
    goView('settings');
    await waitUntil(() => !$('view-settings').classList.contains('hidden') && !!$('s-invite-code-input'), 2500, 40);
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
    } else if (act.view && ['catalog', 'queue', 'filaments', 'assets', 'settings'].includes(act.view)) {
      goView(act.view);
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
  // Scanner etichette QR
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
        <strong>Inquadra l'etichetta QR</strong>
        <button type="button" class="btn btn-sm" id="pwa-scan-close">Chiudi</button>
      </div>
      <div class="pwa-scan-stage">
        <video id="pwa-scan-video" playsinline muted></video>
        <div class="pwa-scan-frame" aria-hidden="true"></div>
        <div id="pwa-scan-msg" class="pwa-scan-msg hidden"></div>
      </div>
      <form id="pwa-scan-form" class="pwa-scan-form" autocomplete="off">
        <label for="pwa-scan-code">Oppure scrivi il codice</label>
        <div class="pwa-scan-row">
          <input id="pwa-scan-code" class="form-control" type="text" placeholder="PAN-MON-001 o BAM-PETGCF-NER" autocapitalize="characters" enterkeyhint="go">
          <button type="submit" class="btn btn-primary">Apri</button>
        </div>
      </form>`;
    document.body.appendChild(wrap);
    $('pwa-scan-close').addEventListener('click', closeScanner);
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

  async function openScanner() {
    $('pwa-scan').classList.remove('hidden');
    $('pwa-scan-code').value = '';
    scanMsg('');

    let supported = false;
    if ('BarcodeDetector' in window) {
      try { supported = (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code'); } catch { supported = false; }
    }
    if (!supported) {
      scanMsg('La lettura automatica non è disponibile su questo browser (su iPhone usa inserimento manuale). Scrivi il codice dell\'etichetta qui sotto.');
      requestAnimationFrame(() => $('pwa-scan-code').focus());
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      scanMsg('Fotocamera non disponibile. Scrivi il codice qui sotto.');
      return;
    }
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch {
      scanMsg('Permesso fotocamera negato. Consentilo dalle impostazioni del browser, oppure scrivi il codice qui sotto.');
      return;
    }
    const video = $('pwa-scan-video');
    video.srcObject = scanStream;
    try { await video.play(); } catch { /* ignore */ }
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const tick = async () => {
      if (!scanStream) return;
      try {
        if (video.readyState >= 2) {
          const codes = await detector.detect(video);
          if (codes && codes[0] && codes[0].rawValue) {
            if (navigator.vibrate) navigator.vibrate(60);
            const val = codes[0].rawValue;
            closeScanner();
            openCode(val);
            return;
          }
        }
      } catch { /* fotogramma non leggibile */ }
      scanTimer = setTimeout(tick, 220);
    };
    tick();
  }

  function closeScanner() {
    if (scanTimer) { clearTimeout(scanTimer); scanTimer = null; }
    if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
    const v = $('pwa-scan-video');
    if (v) v.srcObject = null;
    $('pwa-scan').classList.add('hidden');
  }

  async function openCode(raw) {
    const code = String(raw || '').trim();
    if (!code) return;
    let isFilament = false;
    try {
      const fils = (await Platform.getStorage('filaments_v1', [])) || [];
      isFilament = fils.some((f) => f && !f.deleted && String(f.code || '').toLowerCase() === code.toLowerCase());
    } catch { /* ignore */ }

    const targetView = isFilament ? 'filaments' : 'catalog';
    goView(targetView);
    await waitUntil(() => !$('view-' + targetView).classList.contains('hidden'), 2000, 35);
    const input = $('search-input');
    input.value = code;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // Attende il debounce di ricerca (100ms in app.js) prima di simulare Invio
    await new Promise((r) => setTimeout(r, 140));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }

  // ---------------------------------------------------------------------------
  // Shell "app nativa": barra app, titolo grande, + flottante, menu ⋯,
  // tirare per sincronizzare, fogli trascinabili, tastierino PIN.
  // I nuovi pulsanti premono quelli originali dello Studio: app.js non cambia.
  // ---------------------------------------------------------------------------
  const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICON = {
    sync: SVG('<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>'),
    more: SVG('<circle cx="12" cy="5" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="12" cy="19" r="1.1"/>'),
    plus: SVG('<path d="M12 5v14M5 12h14"/>'),
    eye: SVG('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
    theme: SVG('<path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"/>'),
    lock: SVG('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    cmd: SVG('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
    scan: SVG('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>'),
    install: SVG('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
    back: SVG('<path d="M15 6l-6 6 6 6"/>'),
    del: SVG('<path d="M21 5H9l-7 7 7 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="M17 9l-6 6M11 9l6 6"/>'),
    ok: SVG('<path d="M20 6L9 17l-5-5"/>')
  };
  const VIEWS = {
    catalog: { title: 'Catalogo', fab: ['btn-new-part', 'Nuovo articolo'] },
    queue: { title: 'Ordini', fab: ['btn-new-job', 'Nuovo ordine'] },
    filaments: { title: 'Filamenti', fab: ['btn-new-filament', 'Nuova bobina'] },
    assets: { title: 'Archivio' },
    settings: { title: 'Impostazioni' }
  };
  const mqShell = window.matchMedia('(max-width: 1180px)');
  const mqPhone = window.matchMedia('(max-width: 760px)');
  let fabTarget = null;

  const buzz = (p = 8) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch { /* ignore */ } };
  const anyModalOpen = () => !!document.querySelector('.modal-backdrop:not(.hidden), .drawer-backdrop:not(.hidden), #pwa-scan:not(.hidden), .pv-sheet-backdrop.pv-open');
  const textOf = (id) => (($(id) && $(id).textContent) || '').trim();

  function buildShell() {
    const bar = document.createElement('header');
    bar.id = 'pv-appbar';
    bar.innerHTML = `
      <img class="pv-logo" src="icons/icon-192.png" alt="">
      <div class="pv-bar-title" id="pv-bar-title" aria-live="polite">Catalogo</div>
      <button type="button" class="pv-icon-btn" id="pv-act-sync" aria-label="Sincronizza con Google Drive">${ICON.sync}<span class="pv-dot"></span></button>
      <button type="button" class="pv-icon-btn" id="pv-act-more" aria-label="Altre azioni" aria-haspopup="dialog">${ICON.more}</button>
      <button type="button" class="pv-icon-btn" id="pv-act-exit">Esci</button>`;
    document.body.appendChild(bar);

    const hero = document.createElement('div');
    hero.id = 'pv-hero';
    hero.innerHTML = '<h1 id="pv-hero-title">Catalogo</h1><div class="pv-hero-sub" id="pv-hero-sub"><i></i><span id="pv-hero-status"></span></div>';
    const stage = document.querySelector('.main-stage');
    const cmd = document.querySelector('.command-bar');
    if (stage) stage.insertBefore(hero, cmd || stage.firstChild);

    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'pv-fab';
    fab.className = 'hidden';
    fab.innerHTML = `${ICON.plus}<span class="pv-fab-label"></span>`;
    document.body.appendChild(fab);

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
        <button type="button" class="pv-sheet-item" data-pv="scan">${ICON.scan}<span>Scansiona etichetta</span></button>
        <button type="button" class="pv-sheet-item" data-pv="client">${ICON.eye}<span>Vista Cliente</span></button>
        <button type="button" class="pv-sheet-item" data-pv="theme">${ICON.theme}<span>Tema</span><small id="pv-menu-theme"></small></button>
        <button type="button" class="pv-sheet-item" data-pv="cmd">${ICON.cmd}<span>Comandi rapidi</span></button>
        <button type="button" class="pv-sheet-item" data-pv="install">${ICON.install}<span>Installa l'app</span></button>
        <button type="button" class="pv-sheet-item" data-pv="lock">${ICON.lock}<span>Blocca con PIN</span></button>
      </div>`;
    document.body.appendChild(back);

    // ---- Azioni ----
    $('pv-act-sync').addEventListener('click', () => { buzz(); const b = $('btn-sync-now'); if (b) b.click(); });
    $('pv-act-exit').addEventListener('click', () => { const b = $('btn-exit-showroom'); if (b) b.click(); });
    $('pv-act-more').addEventListener('click', openMenu);
    fab.addEventListener('click', () => { buzz(10); const b = fabTarget && $(fabTarget); if (b) b.click(); });
    back.addEventListener('click', (e) => { if (e.target === back) closeMenu(); });
    back.querySelectorAll('[data-pv]').forEach((item) => item.addEventListener('click', () => {
      const act = item.dataset.pv;
      closeMenu();
      setTimeout(() => {
        if (act === 'scan') openScanner();
        else if (act === 'client') $('btn-showroom-enter') && $('btn-showroom-enter').click();
        else if (act === 'theme') $('btn-theme-toggle') && $('btn-theme-toggle').click();
        else if (act === 'cmd') $('btn-open-cmd-palette') && $('btn-open-cmd-palette').click();
        else if (act === 'install') promptInstall();
        else if (act === 'lock') $('btn-lock-now') && $('btn-lock-now').click();
      }, 140);
    }));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && back.classList.contains('pv-open')) { e.stopPropagation(); closeMenu(); }
    }, true);
    document.querySelectorAll('#main-nav-tabs .nav-item').forEach((n) => n.addEventListener('click', () => buzz(6)));

    // ---- Specchi dello stato dello Studio ----
    const nav = $('main-nav-tabs');
    if (nav) new MutationObserver(updateView).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
    new MutationObserver(updateView).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const dot = $('sync-dot');
    if (dot) new MutationObserver(updateSync).observe(dot, { attributes: true, attributeFilter: ['class'] });
    const st = $('sync-status-text');
    if (st) new MutationObserver(updateSync).observe(st, { childList: true, characterData: true, subtree: true });
    document.querySelectorAll('.modal-backdrop, .drawer-backdrop, #pwa-scan').forEach((m) => {
      new MutationObserver(updateModalState).observe(m, { attributes: true, attributeFilter: ['class'] });
    });

    window.addEventListener('scroll', onScroll, { passive: true });
    setupPullToRefresh();
    setupSheetDrag();
    setupEditorBar();
    updateView();
    updateSync();
    refreshMenu();
  }

  function currentView() {
    const a = document.querySelector('#main-nav-tabs .nav-item.active');
    return (a && a.dataset.view) || 'catalog';
  }

  function updateView() {
    const view = currentView();
    const meta = VIEWS[view] || VIEWS.catalog;
    const client = document.body.classList.contains('client-mode');
    if (document.body.dataset.pvView !== view) {
      document.body.dataset.pvView = view;
      window.scrollTo(0, 0);
    }
    const title = client ? (textOf('client-brand-display') || 'Catalogo') : meta.title;
    if ($('pv-bar-title')) $('pv-bar-title').textContent = title;
    if ($('pv-hero-title')) $('pv-hero-title').textContent = meta.title;
    const fab = $('pv-fab');
    if (fab) {
      fabTarget = meta.fab ? meta.fab[0] : null;
      fab.classList.toggle('hidden', !meta.fab);
      fab.querySelector('.pv-fab-label').textContent = meta.fab ? meta.fab[1] : '';
      fab.setAttribute('aria-label', meta.fab ? meta.fab[1] : '');
    }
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
    document.body.classList.toggle('pv-modal-open', anyModalOpen());
  }

  let lastY = 0;
  function onScroll() {
    const y = window.scrollY || 0;
    document.body.classList.toggle('pv-scrolled', y > 28);
    if (y > 140 && y > lastY + 4) document.body.classList.add('pv-fab-mini');
    else if (y < lastY - 4 || y < 60) document.body.classList.remove('pv-fab-mini');
    lastY = y;
  }

  // ---- Menu ⋯ ----
  function refreshMenu() {
    const inst = document.querySelector('#pv-menu [data-pv="install"]');
    if (inst) inst.classList.toggle('hidden', isStandaloneMode());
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

  // ---- Tirare verso il basso per sincronizzare ----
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
      pull.dist = Math.min(120, dy * 0.5);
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
      // Se non parte un sync (es. Drive non collegato) l'indicatore si richiude da solo
      setTimeout(() => {
        const d = $('sync-dot');
        if (!d || !d.classList.contains('syncing')) setPtr(0, 'pv-release');
      }, 1400);
    }, { passive: true });
  }

  // ---- Fogli: trascina verso il basso dalla testata per chiudere ----
  function setupSheetDrag() {
    let drag = null;
    document.addEventListener('touchstart', (e) => {
      if (!mqPhone.matches || e.touches.length !== 1) return;
      const head = e.target.closest('.modal-header');
      if (!head || e.target.closest('button, input, select, textarea, a')) return;
      const modal = head.closest('.modal');
      const close = modal && modal.querySelector('.modal-header [data-close-modal], .modal-header #btn-close-v3d');
      if (!close) return;
      drag = { modal, close, y0: e.touches[0].clientY, dy: 0 };
      modal.classList.remove('pv-snap');
      modal.classList.add('pv-dragging');
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!drag) return;
      drag.dy = Math.max(0, e.touches[0].clientY - drag.y0);
      drag.modal.style.transform = `translateY(${drag.dy}px)`;
    }, { passive: true });
    const end = () => {
      if (!drag) return;
      const { modal, close, dy } = drag;
      drag = null;
      modal.classList.remove('pv-dragging');
      modal.classList.add('pv-snap');
      if (dy > 110) {
        modal.style.transform = 'translateY(100%)';
        buzz(8);
        setTimeout(() => { close.click(); modal.style.transform = ''; modal.classList.remove('pv-snap'); }, 200);
      } else {
        modal.style.transform = '';
        setTimeout(() => modal.classList.remove('pv-snap'), 240);
      }
    };
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', end, { passive: true });
  }

  // ---- Editor: "Chiudi" diventa la freccia indietro in alto a sinistra ----
  function setupEditorBar() {
    const btn = $('btn-editor-close-top');
    const header = document.querySelector('.drawer-header');
    if (!btn || !header) return;
    const home = btn.parentElement;
    btn.setAttribute('aria-label', 'Chiudi scheda');
    const place = () => {
      if (mqPhone.matches) { if (btn.parentElement !== header) header.insertBefore(btn, header.firstChild); }
      else if (btn.parentElement !== home) home.appendChild(btn);
    };
    place();
    if (mqPhone.addEventListener) mqPhone.addEventListener('change', place);
  }

  // ---- PIN: tastierino numerico sui dispositivi touch ----
  function setupKeypad() {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const form = $('lock-form');
    const input = $('lock-pin-input');
    if (!coarse || !form || !input) return;
    document.body.classList.add('pv-touch');
    input.setAttribute('inputmode', 'none');

    const pad = document.createElement('div');
    pad.id = 'pv-keypad';
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];
    pad.innerHTML = '<div class="pv-pin-dots" id="pv-pin-dots" aria-hidden="true"></div><div class="pv-keys">' +
      keys.map((k) => k === 'del' ? `<button type="button" class="pv-key pv-key-fn" data-k="del" aria-label="Cancella">${ICON.del}</button>`
        : k === 'ok' ? `<button type="button" class="pv-key pv-key-ok" data-k="ok" aria-label="Sblocca">${ICON.ok}</button>`
          : `<button type="button" class="pv-key" data-k="${k}">${k}</button>`).join('') + '</div>';
    form.insertBefore(pad, form.querySelector('.btn-primary'));

    const render = () => {
      const n = input.value.length;
      const slots = Math.max(4, n);
      $('pv-pin-dots').innerHTML = Array.from({ length: slots }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    };
    const press = (k) => {
      if (k === 'del') input.value = input.value.slice(0, -1);
      else if (k === 'ok') { if (input.value.length >= 1) { if (form.requestSubmit) form.requestSubmit(); else form.querySelector('[type=submit]').click(); } return; }
      else if (input.value.length < 12) input.value += k;
      $('pv-pin-dots').classList.remove('pv-error');
      render();
    };
    pad.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      buzz(5);
      press(b.dataset.k);
    });
    document.addEventListener('keydown', (e) => {
      if (isUnlocked() || e.target === input) return;
      if (/^[0-9]$/.test(e.key)) { press(e.key); e.preventDefault(); }
      else if (e.key === 'Backspace') { press('del'); e.preventDefault(); }
      else if (e.key === 'Enter') { press('ok'); e.preventDefault(); }
    });
    input.addEventListener('input', render);
    const err = $('lock-error');
    if (err) new MutationObserver(() => {
      if (!err.textContent.trim()) return;
      buzz([30, 40, 30]);
      const dots = $('pv-pin-dots');
      dots.classList.remove('pv-error'); void dots.offsetWidth; dots.classList.add('pv-error');
      input.value = '';
      setTimeout(render, 380);
    }).observe(err, { childList: true, characterData: true, subtree: true });
    const lock = $('lock-screen');
    if (lock) new MutationObserver(render).observe(lock, { attributes: true, attributeFilter: ['class'] });
    render();
  }

  // ---- Schermata di avvio ----
  function showSplash() {
    if (!isStandaloneMode()) return;
    const sp = document.createElement('div');
    sp.id = 'pv-splash';
    sp.innerHTML = '<img src="icons/icon-192.png" alt=""><span>PartVault</span>';
    document.body.appendChild(sp);
    const started = Date.now();
    waitUntil(() => !!document.querySelector('#main-nav-tabs .nav-item.active'), 2500, 40).then(() => {
      setTimeout(() => { sp.classList.add('pv-gone'); setTimeout(() => sp.remove(), 320); }, Math.max(0, 450 - (Date.now() - started)));
    });
  }

  // ---------------------------------------------------------------------------
  function init() {
    document.documentElement.classList.add('is-pwa-root');
    document.body.classList.add('is-pwa');
    showSplash();
    buildScanner();
    buildShell();
    setupKeypad();
    registerServiceWorker();
    setupNativeDisplaySupport();

    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* ignore */ }

    const sideBtn = $('btn-open-sidepanel');
    if (sideBtn) sideBtn.setAttribute('aria-hidden', 'true');

    whenAppReadyAndUnlocked(async () => {
      await applyPendingInvite();
      await applyPendingShare();
      await applyPendingAction();
    });
  }

  captureIncoming();
  document.addEventListener('DOMContentLoaded', init);
})();
