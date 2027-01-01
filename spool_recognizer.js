// PartVault Studio: "Riconosci bobina" (rifatto nella 9.4.0).
// Questo file è l'interfaccia: fotocamera, guida, esito. I calcoli stanno in spool_engine.js,
// i codici Bambu in spool_codes.js.
// Percorso: si inquadra, l'app dice che cosa correggere e scatta da sola; l'etichetta viene
// raddrizzata e letta sul telefono (e, se c'è una chiave Gemini, anche dall'AI: vale la prima
// risposta sicura); i fatti letti e il colore si confrontano con il magazzino.
// L'esito è uno di quattro: è questa, quale di queste, bobina nuova, non si legge.
window.PVSpoolRecognizer = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const E = window.PVSpoolEngine;
  const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const IC = {
    chiudi: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
    torcia: SVG('<path d="M13 2L4 14h7l-1 8 10-12h-7z"/>'),
    foto: SVG('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 16l-5-5-9 9"/>'),
    scrivi: SVG('<path d="M4 7h16M4 12h10M4 17h7"/>'),
    mic: SVG('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
    nfc: SVG('<path d="M6 8.5a7 7 0 0 1 0 7M9.5 6a11 11 0 0 1 0 12M13 3.5a15 15 0 0 1 0 17"/>'),
    ok: SVG('<path d="M20 6L9 17l-5-5"/>'),
    matita: SVG('<path d="M4 20h4L19 9l-4-4L4 16z"/>')
  };

  const st = {
    aperto: false, fase: '', tab: 'local', stream: null, torcia: false, giro: null, quieto: 0, autoScatto: true, ultimoCodice: '',
    foto: null, piccola: null, lettura: null, fatti: null, colore: null, codici: [], esito: null, memorie: null, bobine: [],
    onClose: null, ocr: null, ocrModo: '', turno: 0, nfc: null, voce: null, wake: null, detector: null, liveCodice: '', liveVolte: 0,
    impronta: null, giaVista: null, scritto: false
  };

  const azioni = () => window.PartVaultSpoolActions || {};
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const attendi = (ms) => new Promise((r) => setTimeout(r, ms));
  function vibra(p = 8) { try { if (navigator.vibrate) navigator.vibrate(p); } catch { /* non disponibile */ } }
  function avviso(msg, tipo = '') {
    const box = $('toast-container');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast' + (tipo ? ' ' + tipo : '');
    const s = document.createElement('span');
    s.textContent = msg;
    t.appendChild(s);
    box.appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  // ===========================================================================
  // Struttura
  // ===========================================================================
  function costruisci() {
    if ($('pv-spool-rec')) return;
    const w = document.createElement('div');
    w.id = 'pv-spool-rec';
    w.className = 'rb hidden';
    w.setAttribute('role', 'dialog');
    w.setAttribute('aria-modal', 'true');
    w.setAttribute('aria-label', 'Riconosci bobina');
    w.innerHTML = `
      <div class="rb-scena" id="rb-scena">
        <video id="rb-video" playsinline muted autoplay></video>
        <canvas id="rb-foto" class="hidden"></canvas>
        <div class="rb-mirino" id="rb-mirino" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <svg class="rb-riquadro" id="rb-riquadro" aria-hidden="true"><polygon points=""/></svg>
        <div class="rb-filo" aria-hidden="true"></div>
        <div class="rb-senza hidden" id="rb-senza">
          <strong>Fotocamera non disponibile</strong>
          <p id="rb-senza-testo"></p>
        </div>
      </div>
      <header class="rb-alto">
        <button type="button" class="rb-tondo" id="rb-chiudi" aria-label="Chiudi">${IC.chiudi}</button>
        <p class="rb-consiglio" id="rb-consiglio" role="status">Inquadra l'etichetta della bobina</p>
        <button type="button" class="rb-tondo hidden" id="rb-torcia" aria-label="Torcia" aria-pressed="false">${IC.torcia}</button>
      </header>
      <ol class="rb-passi" id="rb-passi" aria-live="polite">
        <li data-p="1">Leggo l'etichetta</li>
        <li data-p="2">Guardo il colore del filo</li>
        <li data-p="3">Cerco nel magazzino</li>
      </ol>
      <footer class="rb-basso" id="rb-basso">
        <button type="button" class="rb-lato" id="rb-galleria">${IC.foto}<span>Galleria</span></button>
        <button type="button" class="rb-scatto" id="rb-scatto" aria-label="Riconosci la bobina inquadrata"><i></i></button>
        <button type="button" class="rb-lato" id="rb-scrivi">${IC.scrivi}<span>A mano</span></button>
        <input type="file" id="rb-file" accept="image/*" class="hidden" tabindex="-1" aria-hidden="true">
      </footer>
      <section class="rb-foglio" id="rb-foglio" aria-live="polite" tabindex="-1"></section>`;
    document.body.appendChild(w);

    $('rb-chiudi').addEventListener('click', () => (st.fase === 'esito' || st.fase === 'mano' ? ricomincia() : close()));
    $('rb-torcia').addEventListener('click', cambiaTorcia);
    $('rb-scatto').addEventListener('click', () => { vibra(12); scatta(); });
    $('rb-galleria').addEventListener('click', () => $('rb-file').click());
    $('rb-file').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) daFile(f); });
    $('rb-scrivi').addEventListener('click', aMano);
    $('rb-foglio').addEventListener('click', clicFoglio);
    $('rb-foglio').addEventListener('submit', inviaFoglio);
    $('rb-foto').addEventListener('click', toccaFilo);
    w.addEventListener('dragover', (e) => { e.preventDefault(); w.classList.add('trascina'); });
    w.addEventListener('dragleave', () => w.classList.remove('trascina'));
    w.addEventListener('drop', (e) => { e.preventDefault(); w.classList.remove('trascina'); const f = [...(e.dataTransfer.files || [])].find((x) => x.type.startsWith('image/')); if (f) daFile(f); });
    document.addEventListener('paste', (e) => {
      if (!st.aperto) return;
      const it = [...((e.clipboardData && e.clipboardData.items) || [])].find((x) => x.type.startsWith('image/'));
      if (it) { e.preventDefault(); daFile(it.getAsFile()); }
    });
    window.addEventListener('keydown', (e) => {
      if (!st.aperto || e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      if (st.fase === 'esito' || st.fase === 'mano') ricomincia(); else close();
    }, true);
    if ('BarcodeDetector' in window) {
      try { st.detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'data_matrix'] }); } catch {
        try { st.detector = new window.BarcodeDetector(); } catch { st.detector = null; }
      }
    }
  }

  function fase(f) {
    st.fase = f;
    const w = $('pv-spool-rec');
    if (w) w.dataset.fase = f;
  }
  function consiglio(testo, tono = '') {
    const c = $('rb-consiglio');
    if (c.textContent !== testo) c.textContent = testo;
    c.dataset.tono = tono;
  }
  function passo(n) {
    document.querySelectorAll('#rb-passi li').forEach((li) => {
      const p = Number(li.dataset.p);
      li.className = p < n ? 'fatto' : p === n ? 'ora' : '';
    });
  }

  // ===========================================================================
  // Fotocamera e guida
  // ===========================================================================
  async function accendi() {
    fase('mira');
    const senza = $('rb-senza');
    senza.classList.add('hidden');
    $('rb-foto').classList.add('hidden');
    $('rb-video').classList.remove('hidden');
    st.autoScatto = true;
    st.scritto = false;
    st.quieto = 0;
    const niente = (t) => {
      senza.classList.remove('hidden');
      $('rb-senza-testo').textContent = t;
      $('pv-spool-rec').classList.add('senza-camera');
      consiglio('Scegli una foto della bobina');
    };
    $('pv-spool-rec').classList.remove('senza-camera');
    if (st.stream) { guida(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { niente('Scegli una foto dalla galleria, trascinala qui oppure incollala con Ctrl+V.'); return; }
    const mio = ++st.turno;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
      if (!st.aperto || mio !== st.turno) { s.getTracks().forEach((t) => t.stop()); return; }
      st.stream = s;
    } catch {
      if (st.aperto) niente('Consenti la fotocamera nelle impostazioni del browser, oppure scegli una foto, trascinala qui o incollala con Ctrl+V.');
      return;
    }
    const tr = st.stream.getVideoTracks()[0];
    try {
      const cap = tr.getCapabilities ? tr.getCapabilities() : {};
      $('rb-torcia').classList.toggle('hidden', !cap.torch);
      if (Array.isArray(cap.focusMode) && cap.focusMode.includes('continuous')) tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    } catch { /* capacità non leggibili */ }
    const v = $('rb-video');
    v.srcObject = st.stream;
    try { await v.play(); } catch { /* parte al primo tocco */ }
    guida();
  }

  function spegni() {
    clearTimeout(st.giro);
    st.giro = null;
    if (st.stream) st.stream.getTracks().forEach((t) => t.stop());
    st.stream = null;
    st.torcia = false;
    const v = $('rb-video');
    if (v) v.srcObject = null;
    const b = $('rb-torcia');
    if (b) { b.classList.remove('acceso'); b.setAttribute('aria-pressed', 'false'); }
  }

  async function cambiaTorcia() {
    const tr = st.stream && st.stream.getVideoTracks()[0];
    if (!tr) return;
    try {
      await tr.applyConstraints({ advanced: [{ torch: !st.torcia }] });
      st.torcia = !st.torcia;
      $('rb-torcia').classList.toggle('acceso', st.torcia);
      $('rb-torcia').setAttribute('aria-pressed', String(st.torcia));
      vibra(8);
    } catch { avviso('La torcia non è disponibile su questo dispositivo.'); }
  }

  // La parte di video che si vede davvero sullo schermo, alla risoluzione piena
  function fotogramma(latoMax) {
    const v = $('rb-video');
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    const s = $('rb-scena').getBoundingClientRect();
    const k = Math.max(s.width / v.videoWidth, s.height / v.videoHeight);
    const w = Math.min(v.videoWidth, s.width / k);
    const h = Math.min(v.videoHeight, s.height / k);
    const r = Math.min(1, latoMax / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * r);
    c.height = Math.round(h * r);
    c.getContext('2d', { willReadFrequently: true }).drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, c.width, c.height);
    return c;
  }
  const dati = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);

  function nitidezza(im) {
    const g = E.grigio(im);
    const w = im.width;
    let s = 0;
    let n = 0;
    for (let y = 2; y < im.height - 2; y += 2) {
      for (let x = 2; x < w - 2; x += 2) {
        const i = y * w + x;
        const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
        s += l * l;
        n++;
      }
    }
    return n ? s / n : 0;
  }

  // L'inquadratura in 12 x 12 quadretti di luce, per capire se è ancora la stessa di prima
  function impronta(im) {
    const N = 12;
    const s = new Float32Array(N * N);
    const n = new Float32Array(N * N);
    for (let y = 0; y < im.height; y += 4) {
      for (let x = 0; x < im.width; x += 4) {
        const o = (y * im.width + x) * 4;
        const q = Math.floor((y * N) / im.height) * N + Math.floor((x * N) / im.width);
        s[q] += im.data[o] * 0.3 + im.data[o + 1] * 0.59 + im.data[o + 2] * 0.11;
        n[q]++;
      }
    }
    return s.map((v, i) => v / Math.max(1, n[i]));
  }
  const cambiata = (a, b) => a.reduce((t, v, i) => t + Math.abs(v - b[i]), 0) / a.length > 14;

  // Ogni mezzo secondo guarda l'inquadratura e dice una cosa sola da correggere.
  // Tre inquadrature buone di fila: scatta da sola. L'anello del pulsante mostra a che punto è.
  async function guida() {
    clearTimeout(st.giro);
    if (!st.aperto || st.fase !== 'mira' || !st.stream) return;
    const c = fotogramma(520);
    if (c) {
      const im = dati(c);
      let lum = 0;
      for (let i = 0; i < im.data.length; i += 64) lum += im.data[i + 1];
      lum /= im.data.length / 64;
      const et = await fuori('trovaEtichetta', { width: im.width, height: im.height, data: im.data });
      if (!st.aperto || st.fase !== 'mira' || !st.stream) return;
      const v = et && et.viste[0];
      const quota = v ? v.w / Math.max(im.width, im.height) : 0;
      const centro = v ? Math.hypot(v.cx / im.width - 0.5, v.cy / im.height - 0.5) : 1;
      st.impronta = impronta(im);
      // Dopo "Altra bobina" aspetta che cambi l'inquadratura, altrimenti rifotografa quella di prima
      if (st.giaVista && (!v || cambiata(st.impronta, st.giaVista))) st.giaVista = null;
      let bene = false;
      if (lum < 34) consiglio(st.torcia || $('rb-torcia').classList.contains('hidden') ? 'Serve più luce' : 'Troppo buio: accendi la torcia', 'male');
      else if (!v) consiglio("Inquadra l'etichetta della bobina");
      else if (quota < 0.24) consiglio('Avvicinati un po\'', 'quasi');
      else if (quota > 1.05) consiglio('Allontanati un po\'', 'quasi');
      else if (centro > 0.3) consiglio("Porta l'etichetta al centro", 'quasi');
      else if (st.giaVista) consiglio('Inquadra la prossima bobina, oppure scatta tu', 'quasi');
      else { bene = true; consiglio('Fermo così', 'bene'); }
      disegnaRiquadro(v, im.width, im.height);
      st.quieto = bene && st.autoScatto ? st.quieto + 1 : 0;
      $('rb-scatto').style.setProperty('--giro', String(Math.min(1, st.quieto / 3)));
      if (st.quieto >= 3) { st.quieto = 0; scatta(); return; }
      cercaCodiceDalVivo(c, im);
    }
    st.giro = setTimeout(guida, 420);
  }

  function disegnaRiquadro(v, w, h) {
    const s = $('rb-riquadro');
    const p = s.querySelector('polygon');
    if (!v) { p.setAttribute('points', ''); s.classList.remove('visto'); return; }
    s.setAttribute('viewBox', `0 0 ${w} ${h}`);
    s.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    const t = (v.gradi * Math.PI) / 180;
    const cs = Math.cos(t);
    const sn = Math.sin(t);
    const mw = v.w / 2 + 7;
    const mh = v.h / 2 + 7;
    p.setAttribute('points', [[-mw, -mh], [mw, -mh], [mw, mh], [-mw, mh]].map(([x, y]) => `${(v.cx + x * cs - y * sn).toFixed(1)},${(v.cy + x * sn + y * cs).toFixed(1)}`).join(' '));
    s.classList.add('visto');
  }

  // Un codice già salvato su una bobina la identifica subito, senza scattare.
  async function cercaCodiceDalVivo(c, im) {
    if (st.cercando) return;
    st.cercando = true;
    try {
      const l = await codiciIn(c, im, false);
      for (const x of l) {
        const cod = interpreta(x);
        const f = st.bobine.find((b) => E.haCodice(b, cod));
        if (!f || st.fase !== 'mira') continue;
        // due letture uguali di fila: niente falsi riconoscimenti
        st.liveVolte = st.liveCodice === cod ? st.liveVolte + 1 : 1;
        st.liveCodice = cod;
        if (st.liveVolte >= 2) { scatta([cod]); return; }
      }
    } finally { st.cercando = false; }
  }

  // ===========================================================================
  // Codici a barre e QR
  // ===========================================================================
  function interpreta(raw) {
    const s = String(raw || '').trim();
    const m = /^PV:FIL:([A-Z0-9._-]+)$/i.exec(s);
    return m ? m[1].toUpperCase() : s;
  }
  async function codiciIn(canvas, im, aFondo) {
    const out = [];
    if (st.detector) {
      try { for (const h of await st.detector.detect(canvas)) if (h.rawValue) out.push(h.rawValue); } catch { /* si passa ai lettori interni */ }
    }
    if (!out.length && im) out.push(...await fuori('codici', im, aFondo));
    return [...new Set(out)];
  }

  // ===========================================================================
  // I calcoli pesanti girano in spool_worker.js: lo schermo resta libero.
  // Dove i worker non ci sono si fanno qui, come prima.
  // ===========================================================================
  const VERSIONE = (() => { try { return new URL(document.currentScript.src).search; } catch { return ''; } })();
  const operaio = { w: null, rotto: false, attese: new Map(), n: 0, foto: null };
  const QUI = {
    foto: () => {},
    riduci: (lato) => E.riduci(operaio.foto, lato),
    trovaEtichetta: (im) => E.trovaEtichetta(im),
    coloriAttorno: (im, et) => E.coloriAttorno(im, et),
    leggiEtichetta: (opz) => E.leggiEtichetta(operaio.foto, leggi, opz),
    codici: (im, aFondo) => {
      const out = [];
      try { const q = window.QRCodeDecoder && window.QRCodeDecoder.decode(im.data, im.width, im.height); if (q && q.data) out.push(q.data); } catch { /* nessun QR */ }
      if (aFondo) { try { const b = window.Barcode1DDecoder && window.Barcode1DDecoder.decodeImageData(im.data, im.width, im.height, null); if (b && b.code) out.push(b.code); } catch { /* nessun codice a barre */ } }
      return out;
    }
  };
  function licenzia(rotto) {
    if (rotto) operaio.rotto = true;
    if (operaio.w) operaio.w.terminate();
    operaio.w = null;
    for (const a of operaio.attese.values()) { if (rotto) a.rifai(); else a.no(new Error('chiuso')); }
    operaio.attese.clear();
  }
  function assumi() {
    if (operaio.w || operaio.rotto || typeof Worker !== 'function') return operaio.w;
    try {
      const w = new Worker('spool_worker.js' + VERSIONE);
      w.onmessage = async (ev) => {
        const m = ev.data;
        if (m.leggi) {
          try { w.postMessage({ letto: m.leggi, r: await leggi(m.im, m.modo) }); } catch (e) { w.postMessage({ letto: m.leggi, errore: (e && e.message) || String(e) }); }
          return;
        }
        const a = operaio.attese.get(m.id);
        operaio.attese.delete(m.id);
        if (a) { if (m.errore) a.no(new Error(m.errore)); else a.ok(m.r); }
      };
      w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); if (operaio.w === w) licenzia(true); };
      operaio.w = w;
      if (operaio.foto) w.postMessage({ id: 0, op: 'foto', args: [operaio.foto] });
    } catch { operaio.rotto = true; }
    return operaio.w;
  }
  async function fuori(op, ...args) {
    if (op === 'foto') operaio.foto = args[0];
    const w = assumi();
    if (!w) return QUI[op](...args);
    return new Promise((ok, no) => {
      const id = ++operaio.n;
      // se il worker si rompe a metà, il calcolo si rifà qui
      operaio.attese.set(id, { ok, no, rifai: () => { Promise.resolve().then(() => QUI[op](...args)).then(ok, no); } });
      w.postMessage({ id, op, args });
    });
  }

  // ===========================================================================
  // Lettore di testo sul dispositivo (file in ocr/, caricati solo la prima volta)
  // ===========================================================================
  async function lettore() {
    if (st.ocr) return st.ocr;
    if (!window.Tesseract) {
      await new Promise((ok, no) => {
        const s = document.createElement('script');
        s.src = 'ocr/tesseract.min.js';
        s.onload = ok;
        s.onerror = () => no(new Error('Il lettore di etichette non si è caricato. Serve internet solo la prima volta.'));
        document.head.appendChild(s);
      });
    }
    const base = new URL('ocr/', document.baseURI).href;
    st.ocr = await window.Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base + 'tesseract-core-simd-lstm.wasm.js', langPath: base.replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none' });
    st.ocrModo = '';
    return st.ocr;
  }
  async function leggi(im, modo) {
    const w = await lettore();
    if (modo !== st.ocrModo) {
      await w.setParameters({ tessedit_pageseg_mode: modo === 'sparso' ? '11' : '6', user_defined_dpi: '200' });
      st.ocrModo = modo;
    }
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0);
    const r = await w.recognize(c);
    return { testo: r.data.text || '', conf: r.data.confidence || 0, parole: (r.data.words || []).map((x) => ({ t: x.text, conf: x.confidence, box: x.bbox })) };
  }

  // ===========================================================================
  // Lettura con Gemini (facoltativa: chiave personale o del team)
  // L'AI legge soltanto. A quale bobina corrisponda lo decide il confronto con il magazzino:
  // prima glielo si chiedeva insieme, e tendeva a scegliere una bobina dell'elenco anche quando non c'era.
  // ===========================================================================
  const RICHIESTA = [
    'Le foto mostrano la stessa bobina di filamento per stampa 3D: la prima è l\'etichetta raddrizzata, la seconda la bobina intera.',
    'Trascrivi quello che è scritto sull\'etichetta. Non dedurre e non completare: se una cosa non si legge lascia la stringa vuota.',
    'testo: tutte le parole e i numeri leggibili, riga per riga.',
    'marca: il produttore scritto sull\'etichetta.',
    'linea: il nome del prodotto così come è scritto (per esempio "PETG HF", "PolyTerra PLA", "Hyper PLA").',
    'materiale: la sigla del polimero con la variante (PLA, PLA Matte, PETG HF, PETG-CF, ASA, TPU 95A).',
    'colore: il nome del colore come è scritto sull\'etichetta, nella lingua originale.',
    'codice: il codice a 5 cifre del filamento Bambu Lab, se c\'è.',
    'peso: i grammi di filamento, solo il numero.',
    'filo: il colore esadecimale del filo avvolto visto nella seconda foto, corretto per la luce.',
    'leggibile: da 0 a 100, quanto l\'etichetta è leggibile.'
  ].join('\n');
  const SCHEMA = {
    type: 'OBJECT',
    properties: { testo: { type: 'STRING' }, marca: { type: 'STRING' }, linea: { type: 'STRING' }, materiale: { type: 'STRING' }, colore: { type: 'STRING' }, codice: { type: 'STRING' }, peso: { type: 'STRING' }, filo: { type: 'STRING' }, leggibile: { type: 'NUMBER' } },
    required: ['testo', 'marca', 'materiale', 'colore']
  };
  const MODELLO = 'gemini-3.8-flash';
  const RISERVA = 'gemini-3.5-flash-lite';

  function impostazioniAi() {
    const s = azioni().getSettings ? azioni().getSettings() : {};
    const chiave = String(s.geminiApiKey || '').trim();
    const ponte = typeof DriveSync !== 'undefined' && DriveSync.hasBridgeConfigured && DriveSync.hasBridgeConfigured(s);
    return { s, chiave, ponte, attiva: (!!chiave || (!!ponte && !st.ponteSenzaChiave)) && navigator.onLine !== false };
  }

  async function chiediGemini(chiave, modello, immagini, semplice = false) {
    const parti = [{ text: RICHIESTA + (semplice ? '\nRispondi solo con un oggetto JSON con queste chiavi.' : '') }];
    for (const b of immagini) parti.push({ inline_data: { mime_type: 'image/jpeg', data: b } });
    // Il ragionamento del modello consuma lo stesso limite della risposta: con 1280 (fino alla 9.3.22)
    // la risposta arrivava spesso tagliata o vuota.
    const gen = { maxOutputTokens: 8192, responseMimeType: 'application/json' };
    if (!semplice) { gen.responseSchema = SCHEMA; gen.thinkingConfig = { thinkingLevel: 'low' }; }
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 25000);
    let res;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modello)}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chiave }, body: JSON.stringify({ contents: [{ parts: parti }], generationConfig: gen }), signal: ctl.signal
      });
    } finally { clearTimeout(t); }
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      const e = new Error((j.error && j.error.message) || `HTTP ${res.status}`);
      e.http = res.status;
      throw e;
    }
    const j = await res.json();
    const cand = (j.candidates || [])[0] || {};
    const testo = ((cand.content || {}).parts || []).filter((p) => p && !p.thought).map((p) => p.text || '').join('');
    const a = testo.indexOf('{');
    const b = testo.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error(cand.finishReason === 'MAX_TOKENS' ? "Risposta dell'AI tagliata" : "Risposta dell'AI vuota");
    return JSON.parse(testo.slice(a, b + 1));
  }

  async function leggiConAi(immagini) {
    const { s, chiave, ponte } = impostazioniAi();
    if (chiave) {
      try { return await chiediGemini(chiave, MODELLO, immagini); } catch (e) {
        if (e.http === 400) return chiediGemini(chiave, MODELLO, immagini, true); // opzioni non accettate da questo modello
        if (e.http === 404 || e.http === 429 || e.http === 503) return chiediGemini(chiave, RISERVA, immagini, true);
        throw e;
      }
    }
    if (!ponte) return null;
    // Il ponte aggiornato usa "lettura"; quello vecchio ignora il campo e risponde con le chiavi di prima.
    // A quello vecchio si chiede il modello che ragiona poco, l'unico che sta nel suo limite.
    let r;
    try { r = await DriveSync.analyzeSpoolWithBridge(s, immagini[1], RISERVA, { labelCropBase64: immagini[0], allowEscalate: false, lettura: true }); } catch (e) {
      if (/GEMINI_API_KEY/.test((e && e.message) || '')) st.ponteSenzaChiave = true; // inutile richiederlo a ogni foto
      throw e;
    }
    const x = r && r.result;
    if (!x) return null;
    if (x.testo !== undefined) return x;
    return { testo: x.rawLabelText || '', marca: x.brand || '', linea: x.line || '', materiale: x.material || '', colore: x.colorName || '', codice: x.barcodeOrSku || '', peso: x.weightGrams || '', filo: x.colorHex || '', leggibile: x.confidence || 0 };
  }

  // La risposta dell'AI passa dallo stesso interprete del testo letto sul telefono
  function testoAi(x) {
    if (!x) return '';
    return [x.testo, [x.marca, x.linea, x.materiale].filter(Boolean).join(' '), x.colore ? 'Color: ' + x.colore : '', /^\d{5}$/.test(String(x.codice || '').trim()) ? 'Filament code: ' + String(x.codice).trim() : '', x.peso ? `${x.peso} g` : ''].filter(Boolean).join('\n');
  }

  // ===========================================================================
  // Riconoscimento
  // ===========================================================================
  async function scatta(codiciNoti = []) {
    if (st.fase !== 'mira') return;
    // Tra quattro fotogrammi si tiene il più nitido
    let best = null;
    for (let i = 0; i < 4; i++) {
      const c = fotogramma(2400);
      if (!c) break;
      const p = document.createElement('canvas');
      p.width = 420;
      p.height = Math.round((420 * c.height) / c.width);
      p.getContext('2d', { willReadFrequently: true }).drawImage(c, 0, 0, p.width, p.height);
      const n = nitidezza(dati(p));
      if (!best || n > best.n) best = { c, n };
      if (i < 3) await attendi(60);
    }
    if (!best) { avviso('La fotocamera non è ancora pronta.'); return; }
    vibra(14);
    riconosci(best.c, codiciNoti);
  }

  function daFile(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(40, Math.round(img.naturalWidth * k));
      c.height = Math.max(40, Math.round(img.naturalHeight * k));
      c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
      riconosci(c);
    };
    img.onerror = () => { URL.revokeObjectURL(url); avviso('Questa immagine non si apre: prova con una foto JPG o PNG.', 'error'); };
    img.src = url;
  }

  const base64 = (c, lato, q) => {
    const k = Math.min(1, lato / Math.max(c.width, c.height));
    const o = document.createElement('canvas');
    o.width = Math.round(c.width * k);
    o.height = Math.round(c.height * k);
    o.getContext('2d').drawImage(c, 0, 0, o.width, o.height);
    return o.toDataURL('image/jpeg', q).split(',')[1] || '';
  };
  // L'etichetta ritagliata e raddrizzata, a colori, per l'AI
  function ritaglio(c, v, lato) {
    const k = Math.max(c.width, c.height) / lato;
    const t = (v.gradi * Math.PI) / 180;
    const w = (v.w * 1.12 + 14) * k;
    const h = (v.h * 1.16 + 14) * k;
    const z = Math.min(2, 1400 / Math.max(w, h));
    const o = document.createElement('canvas');
    o.width = Math.round(w * z);
    o.height = Math.round(h * z);
    const g = o.getContext('2d');
    g.translate(o.width / 2, o.height / 2);
    g.rotate(-t);
    g.scale(z, z);
    g.drawImage(c, -v.cx * k, -v.cy * k);
    return o;
  }

  async function riconosci(c, codiciNoti = []) {
    const mio = ++st.turno;
    const valido = () => st.aperto && mio === st.turno;
    clearTimeout(st.giro);
    st.foto = c;
    Object.assign(st, { lettura: null, fatti: null, colore: null, esito: null, codici: codiciNoti.slice() });
    mostraFoto(c);
    fase('legge');
    consiglio('Un momento');
    passo(1);
    $('rb-foglio').innerHTML = '';
    await attendi(30); // la foto ferma si vede subito
    try {
      const im = dati(c);
      await fuori('foto', { width: im.width, height: im.height, data: im.data });
      const piccola = await fuori('riduci', 760);
      const et = await fuori('trovaEtichetta', piccola);
      if (!valido()) return;
      disegnaRiquadro(et && et.viste[0], piccola.width, piccola.height);

      // 1. codici: se uno è già su una bobina non serve altro
      const trovati = [...codiciNoti, ...(await codiciIn(c, await fuori('riduci', 1100), true)).map(interpreta)];
      if (et && !trovati.length) {
        const r = ritaglio(c, et.viste[0], Math.max(piccola.width, piccola.height));
        trovati.push(...(await codiciIn(r, dati(r), true)).map(interpreta));
      }
      st.codici = [...new Set(trovati)];
      if (!valido()) return;
      if (st.codici.some((x) => st.bobine.some((b) => E.haCodice(b, x)))) {
        passo(4);
        confronta();
        return;
      }

      // 2. testo: telefono e AI insieme, vale la prima risposta sicura
      const marche = [...new Set(st.bobine.map((b) => b.model).filter(Boolean))];
      let locale = null;
      let ai = null;
      let errore = null;
      const daAi = impostazioniAi().attiva
        ? (async () => {
          const v = et && et.viste[0];
          const a = v ? ritaglio(c, v, Math.max(piccola.width, piccola.height)) : c;
          try { ai = await leggiConAi([base64(a, 1400, 0.88), base64(c, 1280, 0.82)]); } catch (e) { errore = e; }
        })()
        : Promise.resolve();
      const daTelefono = (async () => {
        try { locale = await fuori('leggiEtichetta', { marcheNote: marche }); } catch (e) { errore = errore || e; }
      })();
      const valuta = () => {
        const testo = [testoAi(ai), locale ? locale.fatti.testo : ''].filter(Boolean).join('\n');
        st.lettura = locale;
        st.fatti = E.leggiFatti(testo, { marcheNote: marche });
        if (ai && ai.marca && !st.fatti.marca) st.fatti.marca = { v: String(ai.marca).trim(), q: 0.85 };
      };
      daTelefono.then(() => { if (valido()) passo(2); });
      const colore = daTelefono.then(async () => {
        const visto = await fuori('coloriAttorno', piccola, (locale && locale.etichetta) || et);
        if (!valido()) return;
        st.piccola = piccola;
        st.colore = visto;
      });
      await colore;
      if (!valido()) return;
      valuta();
      let r = esitoOra();
      if (r.esito !== 'certa') {
        // il telefono non basta: si aspetta l'AI, ma non all'infinito
        await Promise.race([daAi, attendi(26000)]);
        if (!valido()) return;
        valuta();
        r = esitoOra();
      }
      passo(3);
      await attendi(180);
      if (!valido()) return;
      passo(4);
      if (r.esito === 'niente' && errore && !locale && !ai) { st.errore = errore.message || ''; } else st.errore = '';
      confronta();
    } catch (e) {
      if (!valido()) return;
      st.errore = (e && e.message) || '';
      st.esito = { esito: 'niente', candidati: [], pNuova: 0 };
      mostraEsito();
    }
  }

  function mostraFoto(c) {
    const o = $('rb-foto');
    o.width = c.width;
    o.height = c.height;
    o.getContext('2d').drawImage(c, 0, 0);
    o.classList.remove('hidden');
    $('rb-video').classList.add('hidden');
    $('rb-senza').classList.add('hidden');
  }

  function esitoOra() {
    return E.abbina({ fatti: st.fatti || { letti: [] }, colore: st.colore, codici: st.codici, bobine: st.bobine, memorie: st.memorie || {} });
  }
  function confronta() {
    st.esito = esitoOra();
    mostraEsito();
  }

  // Il colore del filo si può indicare con il dito sulla foto
  function toccaFilo(e) {
    if (st.fase !== 'esito' || !st.piccola) return;
    const s = $('rb-foto').getBoundingClientRect();
    const k = Math.max(s.width / st.foto.width, s.height / st.foto.height);
    const x = (e.clientX - s.left - (s.width - st.foto.width * k) / 2) / (st.foto.width * k);
    const y = (e.clientY - s.top - (s.height - st.foto.height * k) / 2) / (st.foto.height * k);
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    const et = st.lettura && st.lettura.etichetta;
    const col = E.coloriAttorno(st.piccola, et, { x, y });
    if (!col.colori.length) return;
    vibra(10);
    st.colore = col;
    if (st.fatti && st.fatti.colore && !st.fatti.codice) st.fatti.colore.q *= 0.6;
    confronta();
  }

  // ===========================================================================
  // Esito
  // ===========================================================================
  const grammi = (g) => { const n = Math.max(0, Number(g) || 0); return n >= 1000 ? `${(n / 1000).toLocaleString('it-IT', { maximumFractionDigits: 2 })} kg` : `${Math.round(n)} g`; };
  const quota = (f) => Math.max(0, Math.min(100, Math.round(((Number(f.remainingGrams) || 0) / Math.max(1, Number(f.initialGrams) || 1000)) * 100)));
  const nomeBobina = (f) => [f.model, f.type].filter(Boolean).join(' ') || f.code || 'Bobina';
  const bobina = (hex, q, cls = '') => `<span class="pv-bobina ${cls}" style="--c:${esc(/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#6b7280')};--q:${q}" aria-hidden="true"></span>`;

  // Tinta da mostrare accanto al nome: quella ufficiale del codice, quella misurata se va d'accordo
  // con il nome letto, altrimenti una tinta tipica di quel nome
  const TINTE = { nero: '#15181c', antracite: '#3a4047', bianco: '#f2f2ee', grigio: '#8d949b', argento: '#b9bfc5', rosso: '#c62828', rosa: '#ee8fb0', arancione: '#f0701c', giallo: '#f5c518', oro: '#c79a3b', verde: '#2f9e52', acqua: '#1fa7a0', azzurro: '#58b4ea', blu: '#1f55b5', viola: '#7a4bb8', marrone: '#7a4a2a', bronzo: '#8c6239', beige: '#d9c6a3', trasparente: '#dfe7ec' };
  function tinta() {
    const f = st.fatti || {};
    if (f.codice && f.codice.hex) return f.codice.hex;
    const c = st.colore && st.colore.colori[0];
    if (st.colore && st.colore.scelto && c) return c.hex;
    if (f.colore) {
      const m = st.colore && st.colore.carta ? st.colore.colori.find((x) => f.colore.famiglie.includes(E.famigliaDaLab(x.lab))) : null;
      return m ? m.hex : TINTE[f.colore.famiglie[0]] || '';
    }
    return st.colore && st.colore.carta && c ? c.hex : '';
  }

  function letto() {
    const f = st.fatti || {};
    const col = tinta();
    const r = [];
    r.push(['marca', 'Marca', f.marca && f.marca.v]);
    r.push(['materiale', 'Materiale', f.codice ? f.codice.type : f.materiale && !f.materiale.daTemperatura ? E.nomeMateriale(f.materiale) : '']);
    r.push(['colore', 'Colore', f.codice ? f.codice.it : f.colore ? f.colore.scritto || E.NOME_IT[f.colore.famiglie[0]] : '']);
    return `<div class="rb-letto" role="group" aria-label="Quello che ho letto">${r.map(([k, n, v]) => `
      <button type="button" data-correggi="${k}"${v ? '' : ' class="manca"'}><span><small>${n}${k === 'colore' && col ? `<i style="background:${col}"></i>` : ''}</small>${esc(v || 'non letto')}</span></button>`).join('')}</div>`;
  }

  function schedaCerta(x) {
    const f = x.bobina;
    const altre = x.bobine.length - 1;
    const nuova = st.tab === 'register';
    return `
      <div class="rb-trovata">
        ${bobina(f.colorHex, quota(f), 'rb-grande')}
        <div>
          <h2>${esc(nomeBobina(f))}</h2>
          <p>${esc([f.colorName, f.code].filter(Boolean).join(', '))}</p>
        </div>
      </div>
      <dl class="rb-dati">
        <div><dt>Rimasti</dt><dd>${f.remainingGrams === '' || f.remainingGrams === undefined ? '—' : esc(grammi(f.remainingGrams))}</dd></div>
        <div><dt>Posto</dt><dd>${esc(f.location || '—')}</dd></div>
        <div><dt>Bobine uguali</dt><dd>${altre > 0 ? altre + 1 : 'solo questa'}</dd></div>
      </dl>
      ${altre > 0 ? `<div class="rb-gemelle" role="group" aria-label="Quale delle bobine uguali">${[...x.bobine].sort((a, b) => (Number(a.remainingGrams) || 0) - (Number(b.remainingGrams) || 0)).slice(0, 8).map((b) => `<button type="button" data-gemella="${esc(b.id)}" aria-pressed="${b.id === f.id}">${esc(b.code)}<small>${esc(grammi(b.remainingGrams))}</small></button>`).join('')}</div>` : ''}
      ${x.prove.length ? `<ul class="rb-prove">${x.prove.slice(0, 4).map((p) => `<li>${IC.ok}${esc(p.testo)}</li>`).join('')}</ul>` : ''}
      <div class="rb-azioni">
        ${nuova ? '<button type="button" class="btn btn-primary" data-fai="copia">Aggiungi un\'altra uguale</button>' : '<button type="button" class="btn btn-primary" data-fai="pesa">Pesa</button>'}
        <button type="button" class="btn" data-fai="apri">Apri scheda</button>
        ${f.inUse || nuova ? '' : '<button type="button" class="btn" data-fai="uso">Metti in uso</button>'}
        ${nuova ? '' : '<button type="button" class="btn" data-fai="copia">Un\'altra uguale</button>'}
      </div>`;
  }

  const corpoCerta = (x) => schedaCerta(x) + '<div class="rb-coda"><button type="button" class="btn btn-ghost" data-fai="altre">Non è questa</button><button type="button" class="btn btn-ghost" data-fai="ancora">Altra bobina</button></div>';

  function riga(x, i) {
    const f = x.bobina;
    const perche = x.prove.slice(0, 2).map((p) => p.testo).join(', ');
    return `<li><button type="button" class="rb-scelta" data-scegli="${i}">
      ${bobina(f.colorHex, quota(f))}
      <span><strong>${esc(nomeBobina(f))}</strong><small>${esc([f.colorName, f.code].filter(Boolean).join(', '))}</small>${perche ? `<em>${esc(perche)}</em>` : ''}</span>
      ${x.p >= 0.02 ? `<b>${Math.min(99, Math.round(x.p * 100))}%</b>` : ''}
    </button></li>`;
  }

  function mostraEsito() {
    fase('esito');
    const r = st.esito;
    const box = $('rb-foglio');
    const testa = (h, p = '') => `<div class="rb-testa"><h2>${h}</h2>${p ? `<p>${p}</p>` : ''}</div>`;
    let h = '';
    if (r.esito === 'certa') {
      consiglio('Trovata', 'bene');
      h = corpoCerta(r.candidati[0]);
      vibra([12, 40, 18]);
      if (window.PVWorkshopFeedback) window.PVWorkshopFeedback.beep('ok');
    } else if (r.esito === 'scegli') {
      const una = r.candidati.length === 1;
      consiglio(una ? 'Quasi: conferma tu' : 'Quasi: scegli tu', 'quasi');
      h = testa(una ? 'È questa?' : 'Quale di queste?', 'Toccala: la prossima volta la riconosco da sola.') + letto()
        + `<ul class="rb-elenco">${r.candidati.slice(0, 4).map(riga).join('')}</ul>
        <div class="rb-coda"><button type="button" class="btn" data-fai="nuova">${una ? 'No, è nuova' : 'Nessuna: è nuova'}</button><button type="button" class="btn btn-ghost" data-fai="ancora">Riprova</button></div>`;
      vibra(20);
    } else if (r.esito === 'nuova') {
      consiglio('Non è in magazzino');
      h = testa('Bobina nuova', 'Non ne hai una uguale in magazzino. Tocca un dato per correggerlo.') + letto()
        + `<div class="rb-azioni"><button type="button" class="btn btn-primary" data-fai="nuova">Aggiungi al magazzino</button></div>
        <div class="rb-coda">${r.candidati.length ? '<button type="button" class="btn btn-ghost" data-fai="altre">Ce l\'ho già</button>' : ''}<button type="button" class="btn btn-ghost" data-fai="ancora">Altra bobina</button></div>`;
      vibra(20);
    } else {
      consiglio('Non riesco a leggerla', 'male');
      const mossa = st.foto && !st.errore ? "Avvicinati finché l'etichetta riempie il riquadro, tieni fermo ed evita i riflessi." : esc(st.errore || 'Riprova con un\'altra foto.');
      h = testa("Etichetta non leggibile", mossa)
        + (st.fatti && (st.fatti.marca || st.fatti.materiale || st.fatti.colore) ? letto() : '')
        + `<div class="rb-azioni"><button type="button" class="btn btn-primary" data-fai="ancora">Riprova</button><button type="button" class="btn" data-fai="mano">Scrivi a mano</button></div>`
        + (r.candidati.length && st.colore && st.colore.colori.length ? `<h3>Dal solo colore potrebbe essere</h3><ul class="rb-elenco">${r.candidati.slice(0, 3).map(riga).join('')}</ul>` : '');
      vibra([30, 40, 30]);
    }
    foglio(h);
    box.focus({ preventScroll: true });
    // la bobina trovata si riempie e gira fino a fermarsi
    const g = box.querySelector('.rb-grande');
    if (g && window.PVMotion && window.PVMotion.pieno() && g.animate) {
      const q = parseFloat(g.style.getPropertyValue('--q')) || 0;
      g.animate([{ '--q': 0, rotate: '-300deg', scale: '.6' }, { '--q': q, rotate: '0deg', scale: '1' }], { duration: 950, easing: 'cubic-bezier(.2,.75,.2,1)' });
    }
  }

  function foglio(h) {
    const box = $('rb-foglio');
    box.classList.remove('ferma');
    box.innerHTML = h;
    box.scrollTop = 0;
    // la foto si stringe nello spazio che resta sopra
    $('pv-spool-rec').style.setProperty('--foglio', box.offsetHeight + 'px');
  }

  function elencoCompleto(titolo) {
    const r = E.abbina({ fatti: st.fatti || { letti: [] }, colore: st.colore, codici: [], bobine: st.bobine, memorie: st.memorie || {} });
    const visti = new Set();
    const l = [...r.candidati, ...st.bobine.map((b) => ({ bobina: b, bobine: [b], chiave: E.chiaveFil(b), prove: [], p: 0 }))].filter((x) => (visti.has(x.chiave) ? false : visti.add(x.chiave)));
    st.esito = { ...st.esito, esito: 'scegli', candidati: l };
    foglio(`<div class="rb-testa"><h2>${titolo}</h2></div><ul class="rb-elenco">${l.slice(0, 60).map(riga).join('')}</ul>
      <div class="rb-coda"><button type="button" class="btn" data-fai="nuova">È una bobina nuova</button><button type="button" class="btn btn-ghost" data-fai="ancora">Riprova</button></div>`);
  }

  async function clicFoglio(e) {
    const s = e.target.closest('[data-scegli]');
    if (s) {
      const x = st.esito.candidati[Number(s.dataset.scegli)];
      if (!x) return;
      await impara(x);
      st.esito = { esito: 'certa', pNuova: 0, candidati: [{ ...x, prove: x.prove.length ? x.prove : [{ testo: 'Scelta da te' }] }] };
      mostraEsito();
      return;
    }
    const u = e.target.closest('[data-gemella]');
    if (u) {
      const x = st.esito.candidati[0];
      x.bobina = x.bobine.find((b) => b.id === u.dataset.gemella) || x.bobina;
      vibra(8);
      foglio(corpoCerta(x));
      $('rb-foglio').classList.add('ferma');
      const b = document.querySelector(`[data-gemella="${CSS.escape(u.dataset.gemella)}"]`);
      if (b) b.focus({ preventScroll: true });
      return;
    }
    const c = e.target.closest('[data-correggi]');
    if (c) { correggi(c.dataset.correggi); return; }
    const v = e.target.closest('[data-valore]');
    if (v) { applica(v.closest('[data-campo]').dataset.campo, v.dataset.valore); return; }
    const b = e.target.closest('[data-fai]');
    if (!b) return;
    const x = st.esito && st.esito.candidati[0];
    const f = x && x.bobina;
    const A = azioni();
    const fai = b.dataset.fai;
    if (fai === 'ancora') ricomincia();
    else if (fai === 'altre') elencoCompleto('Qual è?');
    else if (fai === 'mano') aMano();
    else if (fai === 'indietro') mostraEsito();
    else if (fai === 'voce') detta();
    else if (fai === 'nfc') leggiNfc();
    else if (fai === 'nuova') { const d = await datiNuova(); close(); if (A.openNewPrefilled) A.openNewPrefilled(d); }
    else if (!f) return;
    else if (fai === 'pesa') { close(); if (A.openWeigh) A.openWeigh(f.id); }
    else if (fai === 'apri') { close(); if (A.openFilament) A.openFilament(f.id); }
    else if (fai === 'uso') { if (A.setInUse) await A.setInUse(f.id); close(); }
    else if (fai === 'copia') {
      close();
      if (A.openNewPrefilled) A.openNewPrefilled({ model: f.model || '', type: f.type || '', colorName: f.colorName || '', colorHex: f.colorHex || '#1a1d22', initialGrams: f.initialGrams || 1000, tareGrams: f.tareGrams, pricePerKg: f.pricePerKg, barcode: f.barcode || '', purchaseUrl: f.purchaseUrl || '', location: f.location || '', lowThresholdGrams: f.lowThresholdGrams, notes: '' });
    }
  }

  // Quello che si conferma a mano resta: il codice a barre va sulla bobina (e si sincronizza con gli
  // altri dispositivi), le parole dell'etichetta restano su questo.
  const COMUNI = new Set('the and for with from filament filaments diameter weight net gross color colour temp temperature printing print nozzle bed length made china mm kg code batch date material recommended speed drying'.split(' '));
  const MEMORIA = 'pv_etichette_viste_v2'; // la prima versione teneva anche marca e materiale: si riparte
  async function impara(x) {
    const bar = st.codici.find((c) => /^\d{8,14}$/.test(c));
    if (bar && !E.haCodice(x.bobina, bar) && azioni().bindBarcodeToSpool) {
      try { await azioni().bindBarcodeToSpool(x.bobina.id, bar); await caricaBobine(); } catch { /* si può rifare */ }
    }
    // Si impara da un'etichetta fotografata, non da una ricerca scritta o dettata
    const parole = st.scritto ? [] : [...new Set(((st.fatti && st.fatti.letti) || []).filter((t) => !COMUNI.has(t) && !E.parolaGenerica(t)))].slice(0, 26);
    if (parole.length >= 2) {
      const m = st.memorie || {};
      const gia = m[x.chiave] || [];
      const insieme = gia.filter((t) => parole.includes(t));
      m[x.chiave] = (insieme.length >= 4 ? insieme : [...new Set([...insieme, ...parole])]).slice(0, 26);
      st.memorie = m;
      if (typeof PartDB !== 'undefined' && PartDB.setCache) PartDB.setCache(MEMORIA, m);
    }
    vibra([10, 30, 10]);
  }

  // ---------------------------------------------------------------------------
  // Correggere un dato letto
  // ---------------------------------------------------------------------------
  function correggi(campo) {
    const conta = new Map();
    const di = { marca: (b) => b.model, materiale: (b) => b.type, colore: (b) => b.colorName }[campo];
    for (const b of st.bobine) { const v = String(di(b) || '').trim(); if (v) conta.set(v, (conta.get(v) || 0) + 1); }
    const miei = [...conta.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
    const altri = { marca: ['Bambu Lab', 'Sunlu', 'eSUN', 'Polymaker', 'Prusament', 'Elegoo', 'Creality', 'Overture'], materiale: ['PLA', 'PLA Matte', 'PLA+', 'PETG', 'PETG HF', 'PETG-CF', 'ASA', 'ABS', 'TPU 95A', 'PA6-CF', 'PC'], colore: Object.values(E.NOME_IT) }[campo];
    const v = [...new Set([...miei.slice(0, 14), ...altri])];
    const titolo = { marca: 'Che marca è?', materiale: 'Che materiale è?', colore: 'Di che colore è?' }[campo];
    foglio(`
      <div class="rb-testa"><h2>${titolo}</h2></div>
      <div class="rb-valori" data-campo="${campo}">${v.map((x) => `<button type="button" class="pv-pillola" data-valore="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <form class="rb-scrivi" data-campo="${campo}"><input class="form-control" name="v" autocomplete="off" placeholder="Altro…" aria-label="${titolo}"><button class="btn btn-primary" type="submit">Usa</button></form>
      <div class="rb-coda"><button type="button" class="btn btn-ghost" data-fai="indietro">Annulla</button></div>`);
  }
  function applica(campo, valore) {
    const v = String(valore || '').trim();
    if (!v) return;
    const f = st.fatti || (st.fatti = { letti: [], testo: '' });
    f.codice = null; // un dato corretto a mano vale più del codice letto
    if (campo === 'marca') f.marca = { v, q: 1 };
    else if (campo === 'materiale') { const m = E.materiale(v); f.materiale = m ? { ...m, q: 1 } : { base: v.toUpperCase(), varianti: [], q: 1 }; }
    else {
      const c = E.coloreScritto(v);
      f.colore = c ? { ...c, q: 1, scritto: v } : null;
      f.coloreScritto = v;
    }
    confronta();
  }

  // ---------------------------------------------------------------------------
  // A mano, a voce, con il tag NFC
  // ---------------------------------------------------------------------------
  function aMano() {
    clearTimeout(st.giro);
    st.turno++;
    fase('mano');
    consiglio('Cosa c\'è scritto?');
    const voce = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    foglio(`
      <div class="rb-testa"><h2>Cerca a mano</h2><p>Marca, materiale e colore, oppure il codice. Per esempio: bambu petg hf nero.</p></div>
      <form class="rb-scrivi" data-campo="tutto"><input class="form-control" name="v" id="rb-testo" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Testo dell'etichetta"><button class="btn btn-primary" type="submit">Cerca</button></form>
      <div class="rb-azioni">
        ${voce ? `<button type="button" class="btn" data-fai="voce">${IC.mic}<span>Detta</span></button>` : ''}
        ${'NDEFReader' in window ? `<button type="button" class="btn" data-fai="nfc">${IC.nfc}<span>Tag NFC</span></button>` : ''}
      </div>
      <div class="rb-coda"><button type="button" class="btn btn-ghost" data-fai="ancora">Torna alla fotocamera</button></div>`);
    const i = $('rb-testo');
    if (i && window.matchMedia('(hover: hover)').matches) i.focus();
  }
  function inviaFoglio(e) {
    e.preventDefault();
    const campo = e.target.dataset.campo;
    const v = String(new FormData(e.target).get('v') || '').trim();
    if (!v) return;
    if (campo === 'tutto') cercaTesto(v); else applica(campo, v);
  }
  function cercaTesto(v) {
    st.codici = [interpreta(v)];
    st.colore = null;
    st.scritto = true;
    st.fatti = E.leggiFatti(v, { marcheNote: [...new Set(st.bobine.map((b) => b.model).filter(Boolean))] });
    confronta();
  }
  function detta() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    if (st.voce) { try { st.voce.stop(); } catch { /* già ferma */ } st.voce = null; return; }
    const r = new SR();
    r.lang = 'it-IT';
    r.onresult = (e) => { const t = e.results[0][0].transcript; const i = $('rb-testo'); if (i) i.value = t; cercaTesto(t); };
    r.onend = r.onerror = () => { st.voce = null; if (st.fase === 'mano') consiglio('Cosa c\'è scritto?'); };
    st.voce = r;
    consiglio('Ti ascolto: marca, materiale, colore', 'bene');
    try { r.start(); } catch { st.voce = null; }
  }
  async function leggiNfc() {
    if (!('NDEFReader' in window)) return;
    fermaNfc();
    try {
      const n = new window.NDEFReader();
      st.nfc = new AbortController();
      await n.scan({ signal: st.nfc.signal });
      consiglio('Avvicina il telefono al tag', 'bene');
      n.addEventListener('reading', ({ message, serialNumber }) => {
        const d = new TextDecoder();
        const rec = (message.records || []).find((x) => x.recordType === 'text' || x.recordType === 'url');
        const v = rec ? d.decode(rec.data) : serialNumber ? 'NFC:' + serialNumber.toUpperCase() : '';
        if (!v) return;
        fermaNfc();
        st.codici = [interpreta(v)];
        st.colore = null;
        st.fatti = E.leggiFatti(v);
        confronta();
      });
    } catch (e) {
      fermaNfc();
      avviso('NFC non attivo: ' + ((e && e.message) || 'controlla che sia acceso.'), 'error');
    }
  }
  function fermaNfc() { if (st.nfc) { try { st.nfc.abort(); } catch { /* già fermo */ } st.nfc = null; } }

  async function writeNfcSpoolTag(codice) {
    if (!('NDEFReader' in window)) { avviso('I tag NFC si scrivono solo da Chrome su Android.'); return false; }
    const c = String(codice || '').trim().toUpperCase();
    if (!c) return false;
    try {
      avviso(`Avvicina un tag NFC per scrivere ${c}.`);
      await new window.NDEFReader().write({ records: [{ recordType: 'text', data: `PV:FIL:${c}` }] });
      vibra([15, 35, 20]);
      avviso(`Tag scritto: ${c}`, 'success');
      return true;
    } catch (e) {
      avviso('Tag non scritto: ' + ((e && e.message) || 'riprova avvicinando il tag.'), 'error');
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Dati per una bobina nuova: dal codice Bambu, dal catalogo o da quello che si è letto
  // ---------------------------------------------------------------------------
  async function datiNuova() {
    const f = st.fatti || {};
    const marca = f.marca ? f.marca.v : '';
    const tipo = f.codice ? f.codice.type : f.materiale ? E.nomeMateriale(f.materiale) : '';
    const nome = f.codice ? f.codice.it : f.coloreScritto || (f.colore ? E.NOME_IT[f.colore.famiglie[0]] + (f.colore.tono ? ' ' + f.colore.tono : '') : '');
    let hex = f.codice ? f.codice.hex : '';
    const vista = tinta();
    const S = typeof SpoolmanDB !== 'undefined' ? SpoolmanDB : null;
    let note = f.temp ? `Ugello ${f.temp}` : '';
    if (S && !f.codice && marca && tipo) {
      try {
        await Promise.race([S.ensureLoaded({ forceRefresh: false }), attendi(2500)]);
        const m = S.matchSmart({ text: `${marca} ${tipo} ${nome}`, brand: marca, material: tipo, colorName: nome }, { limit: 1 });
        if (m && m.best && m.confidence >= 82 && m.best.colorHex) { hex = m.best.colorHex; note = (S.formatSpecsNote && S.formatSpecsNote(m.best)) || note; }
      } catch { /* si usano i dati letti */ }
    }
    if (!hex) hex = vista;
    const bar = st.codici.find((c) => /^\d{8,14}$/.test(c)) || '';
    return {
      model: marca || 'Generico', type: tipo || 'PLA', colorName: nome, colorHex: hex || '#6B7280', initialGrams: f.peso || 1000,
      tareGrams: S && S.inferTareGrams ? S.inferTareGrams(marca, tipo, '') : null, barcode: bar, notes: note
    };
  }

  // ===========================================================================
  // Apertura e chiusura
  // ===========================================================================
  async function caricaBobine() {
    const A = azioni();
    const l = A.getFilaments ? A.getFilaments() : (typeof Platform !== 'undefined' ? await Platform.getStorage('filaments_v1', []) : []);
    st.bobine = (l || []).filter((f) => f && !f.deleted);
  }

  function ricomincia() {
    st.turno++;
    st.giaVista = st.impronta || null;
    fermaNfc();
    $('rb-foglio').innerHTML = '';
    disegnaRiquadro(null);
    $('rb-scatto').style.setProperty('--giro', '0');
    accendi();
  }

  async function open({ tab = 'local', onClose = null } = {}) {
    costruisci();
    st.aperto = true;
    st.tab = tab === 'register' ? 'register' : 'local';
    st.onClose = typeof onClose === 'function' ? onClose : null;
    st.liveCodice = '';
    st.impronta = null;
    st.giaVista = null;
    $('rb-foglio').innerHTML = '';
    disegnaRiquadro(null);
    $('pv-spool-rec').classList.remove('hidden');
    if (window.PVSyncThemeColor) window.PVSyncThemeColor();
    if ('wakeLock' in navigator && !st.wake) navigator.wakeLock.request('screen').then((w) => { if (st.aperto) st.wake = w; else w.release(); }).catch(() => {});
    await caricaBobine();
    if (!st.memorie) {
      const m = typeof PartDB !== 'undefined' && PartDB.getCache ? await PartDB.getCache(MEMORIA) : null;
      st.memorie = (m && m.value) || {};
    }
    lettore().catch(() => { /* si riprova allo scatto, con il messaggio giusto */ });
    await accendi();
  }

  function close() {
    if (!st.aperto) return;
    st.aperto = false;
    st.turno++;
    fase('');
    spegni();
    fermaNfc();
    if (st.voce) { try { st.voce.stop(); } catch { /* già ferma */ } st.voce = null; }
    if (st.wake) { st.wake.release().catch(() => {}); st.wake = null; }
    st.foto = null;
    st.piccola = null;
    operaio.foto = null;
    $('pv-spool-rec').classList.add('hidden');
    if (window.PVSyncThemeColor) window.PVSyncThemeColor();
    // Il lettore tiene occupata parecchia memoria: dopo un po' si libera.
    setTimeout(() => { if (!st.aperto) licenzia(false); if (!st.aperto && st.ocr) { const w = st.ocr; st.ocr = null; w.terminate().catch(() => {}); } }, 90000);
    if (st.onClose) { try { st.onClose(); } catch { /* gestito da chi ha aperto */ } }
  }

  // Schermo bloccato: fotocamera spenta. Quello che si stava già scrivendo resta, e si ritrova dopo la password.
  document.addEventListener('pv:bloccato', () => { if (st.fase === 'esito' || st.fase === 'mano') spegni(); else close(); });

  if (window.__pvProva) window.__pvStato = st;
  return { open, close, isOpen: () => st.aperto, writeNfcSpoolTag };
})();
