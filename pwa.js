// PartVault Studio — funzioni aggiuntive quando gira come app web (PWA) su telefono, tablet o PC.
// Non modifica app.js: lavora solo sull'interfaccia già presente.
//  - registra il service worker (apertura senza rete)
//  - nasconde le funzioni che esistono solo nell'estensione Chrome (via pwa.css)
//  - scanner etichette QR con la fotocamera
//  - collegamento rapido con link d'invito  …/#invite=PVTEAM-1-…
//  - "Condividi → PartVault" da Amazon / Bambu Store (Android) → nuovo filamento precompilato
(() => {
  const isExtension = typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;
  if (isExtension) return;

  const $ = (id) => document.getElementById(id);
  const PENDING_INVITE = 'pv_pending_invite';
  const PENDING_SHARE = 'pv_pending_share';
  let scanStream = null;
  let scanTimer = null;

  // ---------------------------------------------------------------------------
  // Avvio
  // ---------------------------------------------------------------------------
  function captureIncoming() {
    // Link d'invito: il codice resta solo nella memoria della scheda, mai nell'indirizzo
    const mInv = /invite=([^&]+)/.exec(location.hash || '');
    if (mInv) {
      try { sessionStorage.setItem(PENDING_INVITE, decodeURIComponent(mInv[1])); } catch { /* ignore */ }
      history.replaceState(null, '', location.pathname + location.search);
    }
    // Condivisione Android (Web Share Target, metodo GET)
    const qs = new URLSearchParams(location.search);
    if (qs.has('title') || qs.has('text') || qs.has('url')) {
      const share = { title: qs.get('title') || '', text: qs.get('text') || '', url: qs.get('url') || '' };
      try { sessionStorage.setItem(PENDING_SHARE, JSON.stringify(share)); } catch { /* ignore */ }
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

  function isUnlocked() {
    const lock = $('lock-screen');
    return !lock || lock.classList.contains('hidden');
  }

  // Esegue fn appena lo Studio è sbloccato (PIN inserito)
  function whenUnlocked(fn) {
    if (isUnlocked()) { setTimeout(fn, 250); return; }
    const lock = $('lock-screen');
    const obs = new MutationObserver(() => {
      if (lock.classList.contains('hidden')) {
        obs.disconnect();
        setTimeout(fn, 350);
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
  // Link d'invito → Impostazioni → "Applica & Sync"
  // ---------------------------------------------------------------------------
  function applyPendingInvite() {
    let code = '';
    try { code = sessionStorage.getItem(PENDING_INVITE) || ''; } catch { /* ignore */ }
    if (!code) return;
    try { sessionStorage.removeItem(PENDING_INVITE); } catch { /* ignore */ }
    goView('settings');
    setTimeout(() => {
      setField('s-invite-code-input', code);
      const btn = $('btn-apply-invite');
      if (btn) {
        btn.scrollIntoView({ block: 'center' });
        btn.click();
      }
    }, 300);
  }

  // ---------------------------------------------------------------------------
  // Condivisione da Android → nuovo filamento precompilato
  // ---------------------------------------------------------------------------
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

  function applyPendingShare() {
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
    setTimeout(() => {
      const newBtn = $('btn-new-filament');
      if (newBtn) newBtn.click();
      setTimeout(() => {
        setField('fil-model', brand);
        setField('fil-type', mat);
        if (col) { setField('fil-color-name', col[0]); setField('fil-color-hex', col[1]); }
        setField('fil-purchase-url', url);
        if (brand && TARES[brand]) setField('fil-tare-g', String(TARES[brand]));
        const regen = $('btn-fil-regen-code');
        if (regen && brand && mat && col) regen.click();
        toast(brand || mat || col ? 'Dati prodotto letti dal link: controlla e salva.' : 'Link salvato: completa marca, materiale e colore.');
      }, 350);
    }, 250);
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
      scanMsg('La lettura automatica non è disponibile su questo browser (su iPhone non c\'è ancora). Scrivi il codice dell\'etichetta qui sotto.');
      setTimeout(() => $('pwa-scan-code').focus(), 150);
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

  // Apre il codice letto con la stessa logica di "Invio" nella ricerca dello Studio
  async function openCode(raw) {
    const code = String(raw || '').trim();
    if (!code) return;
    let isFilament = false;
    try {
      const fils = (await Platform.getStorage('filaments_v1', [])) || [];
      isFilament = fils.some((f) => f && !f.deleted && String(f.code || '').toLowerCase() === code.toLowerCase());
    } catch { /* ignore */ }

    goView(isFilament ? 'filaments' : 'catalog');
    setTimeout(() => {
      const input = $('search-input');
      input.value = code;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      setTimeout(() => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      }, 160);
    }, 200);
  }

  // ---------------------------------------------------------------------------
  function init() {
    document.body.classList.add('is-pwa');
    buildScanner();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker non registrato:', err));
    }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* ignore */ }

    // Le etichette dei tasti scorciatoia non servono su touch
    const sideBtn = $('btn-open-sidepanel');
    if (sideBtn) sideBtn.setAttribute('aria-hidden', 'true');

    // Lo Studio mostra il PIN poco dopo l'avvio: aspetto che sia comparso e poi superato
    setTimeout(() => whenUnlocked(() => {
      applyPendingInvite();
      applyPendingShare();
    }), 1500);
  }

  captureIncoming();
  document.addEventListener('DOMContentLoaded', init);
})();
