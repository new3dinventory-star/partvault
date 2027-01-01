// PartVault Studio v9.3.14 — Bambu Lab Live LAN Bridge & Tauri Desktop Integration
// Lettura live MQTT/TLS in sola lettura (mantiene Bambu Handy 100% attivo!) + lancio 1-clic su Bambu Connect / Studio
window.PVBambuBridge = (() => {
  'use strict';

  const SECRETS_KEY = 'pv_bambu_secrets_v1';
  const liveMap = new Map();       // printerId -> BambuPrinterSnapshot
  const trackerMap = new Map();    // printerId -> { sawActiveRunning, lastGcodeState, lastSubtask, lastHmsKey, autoClosedKey }
  let initialized = false;
  let unlistenTelemetry = null;

  function isDesktop() {
    return typeof window !== 'undefined' && !!(window.__TAURI__ || window.__TAURI_INTERNALS__);
  }

  function invokeTauri(cmd, args = {}) {
    if (!isDesktop()) return Promise.reject(new Error('Disponibile solo nell\'App Desktop PartVault (Tauri).'));
    if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
      return window.__TAURI__.core.invoke(cmd, args);
    }
    if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function') {
      return window.__TAURI_INTERNALS__.invoke(cmd, args);
    }
    return Promise.reject(new Error('API Tauri non disponibile.'));
  }

  async function listenTauri(eventName, cb) {
    if (window.__TAURI__ && window.__TAURI__.event && typeof window.__TAURI__.event.listen === 'function') {
      return window.__TAURI__.event.listen(eventName, cb);
    }
    return null;
  }

  function loadSecrets() {
    try {
      const raw = localStorage.getItem(SECRETS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveSecrets(map) {
    try {
      localStorage.setItem(SECRETS_KEY, JSON.stringify(map || {}));
    } catch (err) {
      window.PVRegistro.scrivi('Stampante', err);
      window.PVApp.toast('Codice della stampante non salvato: lo spazio del browser è pieno.', 'error');
    }
  }

  function getAccessCode(printerId) {
    if (!printerId) return '';
    const map = loadSecrets();
    return String(map[printerId] || '').trim();
  }

  function setAccessCode(printerId, code) {
    if (!printerId) return;
    const map = loadSecrets();
    const clean = String(code || '').trim();
    if (clean) map[printerId] = clean;
    else delete map[printerId];
    saveSecrets(map);
  }

  function getSnapshot(printerId) {
    return liveMap.get(printerId) || null;
  }

  function getAllSnapshots() {
    return Array.from(liveMap.values());
  }

  function notifyNative(title, body) {
    if (!isDesktop()) return;
    invokeTauri('send_native_notification', { title: String(title || 'PartVault'), body: String(body || '') }).catch(() => {});
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmtMins(m) {
    const mins = Math.max(0, Math.round(Number(m) || 0));
    const h = Math.floor(mins / 60);
    const r = mins % 60;
    if (h > 0) return r ? `${h} h ${r} min` : `${h} h`;
    return `${r}m`;
  }

  async function syncPrintersToBackend() {
    if (!isDesktop() || !window.PVApp || !window.PVApp.state) return;
    const printers = (window.PVApp.state.printers || []).filter((p) => p && !p.deleted);
    const secrets = loadSecrets();
    const payload = printers
      .filter((p) => p.bambuEnabled && String(p.bambuIp || '').trim() && String(p.bambuSerial || '').trim() && String(secrets[p.id] || '').trim())
      .map((p) => ({
        printerId: p.id,
        name: p.name || 'Bambu Lab',
        ip: String(p.bambuIp || '').trim(),
        serial: String(p.bambuSerial || '').trim().toUpperCase(),
        accessCode: String(secrets[p.id] || '').trim(),
        enabled: true
      }));

    try {
      const snaps = await invokeTauri('bambu_sync_printers', { printers: payload });
      const activeIds = new Set(payload.map((x) => x.printerId));
      for (const k of Array.from(liveMap.keys())) {
        if (!activeIds.has(k)) liveMap.delete(k);
      }
      if (Array.isArray(snaps)) {
        snaps.forEach((s) => liveMap.set(s.printerId, s));
      }
      patchLiveUI();
    } catch (err) {
      console.warn('[BambuBridge] sync failed:', err);
    }
  }

  async function reconnectPrinter(printerId) {
    if (!isDesktop()) return false;
    certChiesto.delete(printerId); // "Riconnetti": se serve, la domanda torna
    await syncPrintersToBackend();
    try {
      return await invokeTauri('bambu_reconnect_printer', { printerId });
    } catch {
      return false;
    }
  }

  // La stampante ha un certificato diverso da quello memorizzato: finché non si conferma, l'app desktop
  // non le manda il codice di accesso (src-tauri/src/certificati.rs).
  const certChiesto = new Set();
  async function chiediCertificato(snap) {
    if (certChiesto.has(snap.printerId) || !window.PVAccesso || !document.getElementById('lock-screen').classList.contains('hidden')) return;
    certChiesto.add(snap.printerId);
    const ok = await window.PVInterno.showConfirm({
      title: `${snap.name || 'La stampante'}: è proprio lei?`,
      message: 'Risponde con un certificato diverso da quello del primo collegamento. Succede dopo un ripristino o un cambio di scheda, ma potrebbe essere un altro apparecchio con lo stesso indirizzo.\n\nIl codice di accesso non è stato inviato.',
      okText: 'È la mia stampante',
      cancelText: 'Non collegare',
      danger: false
    });
    if (!ok) return;
    try {
      await invokeTauri('bambu_trust_certificate', { printerId: snap.printerId });
      certChiesto.delete(snap.printerId);
    } catch (err) {
      window.PVRegistro.scrivi('Stampante', err);
      window.PVApp.toast('Conferma non riuscita: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  // Il codice ricambio deve comparire intero nel nome del file: PAN-MON-100 non e' PAN-MON-1001
  function subtaskHasPartCode(subtaskUp, partId) {
    const code = String(partId || '').trim().toUpperCase();
    if (!code || !subtaskUp) return false;
    const safe = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^A-Z0-9])${safe}(?![A-Z0-9])`).test(subtaskUp);
  }

  function isStockJob(job) {
    const c = String((job && job.client) || '').trim().toLowerCase();
    return !c || c === 'magazzino' || c === 'scorta' || c === 'scorta magazzino';
  }

  // v9.3.22: un ordine si collega alla stampa SOLO se il suo codice ricambio e' nel nome del file.
  // Prima, in mancanza del codice, si prendeva il primo ordine assegnato a quella stampante: un
  // file estraneo chiudeva l'ordine di un cliente, aumentava lo stock e scalava la bobina.
  function findMatchingQueueJob(printerId, subtaskName, allowedStatuses) {
    if (!window.PVApp || !window.PVApp.state) return null;
    const jobs = (window.PVApp.state.printQueue || []).filter((j) => j && !j.deleted && allowedStatuses.includes(j.status));
    if (jobs.length === 0) return null;

    const subUp = String(subtaskName || '').toUpperCase();
    const matching = jobs.filter((j) => !j.fromStock && subtaskHasPartCode(subUp, j.partId));
    // A parita' di codice: prima lo stato indicato per primo, poi l'ordine assegnato a questa stampante
    for (const st of allowedStatuses) {
      const same = matching.filter((j) => j.status === st);
      const hit = same.find((j) => j.printerId === printerId) || same[0];
      if (hit) return hit;
    }
    return null;
  }

  // Anti-stale-FINISH state machine: closes queue job ONLY after observing real RUNNING progress!
  async function processStateTransitions(snap) {
    if (!snap || !snap.printerId) return;
    const pid = snap.printerId;
    let tr = trackerMap.get(pid);
    if (!tr) {
      tr = { sawActiveRunning: false, lastGcodeState: '', lastSubtask: '', lastHmsKey: '', autoClosedKey: '' };
      trackerMap.set(pid, tr);
    }

    const gState = String(snap.gcodeState || '').toUpperCase();
    const prevState = tr.lastGcodeState;
    const pr = window.PVApp && window.PVApp.findPrinterById ? window.PVApp.findPrinterById(pid) : null;
    const autoEnabled = !pr || pr.bambuAutoComplete !== false;
    const autoToStock = !pr || pr.bambuAutoToStock !== false;

    // 1) Detect genuine active print session
    if (gState === 'RUNNING' || (gState === 'PREPARE' && snap.mcPercent > 0)) {
      if (!tr.sawActiveRunning) {
        tr.sawActiveRunning = true;
        tr.autoClosedKey = '';
        // If there is a queued job for this printer, auto-move it to "In stampa"
        if (autoEnabled && window.PVApp && typeof window.PVApp.setJobStatus === 'function') {
          const alreadyPrinting = findMatchingQueueJob(pid, snap.subtaskName, ['In stampa']);
          if (!alreadyPrinting) {
            const queuedJob = findMatchingQueueJob(pid, snap.subtaskName, ['In coda']);
            if (queuedJob) {
              try {
                // La stampa e' gia' partita: niente finestra di controllo pre-stampa
                await window.PVApp.setJobStatus(queuedJob.id, 'In stampa', { skipPreCheck: true });
              } catch (err) { window.PVRegistro.scrivi('Stampante', err); }
            }
          }
        }
      }
      if (snap.subtaskName) tr.lastSubtask = snap.subtaskName;
    }

    // 2) Detect genuine completion (RUNNING -> FINISH) — ignores stale FINISH on boot!
    if (gState === 'FINISH' && tr.sawActiveRunning) {
      const closeKey = `${pid}:${snap.subtaskName || tr.lastSubtask}:${Math.floor(Date.now() / 60000)}`;
      if (tr.autoClosedKey !== closeKey) {
        tr.sawActiveRunning = false;
        tr.autoClosedKey = closeKey;
        const job = autoEnabled ? findMatchingQueueJob(pid, snap.subtaskName || tr.lastSubtask, ['In stampa', 'In coda']) : null;
        if (job && window.PVApp && typeof window.PVApp.closeJob === 'function') {
          // v9.3.22: si chiude da solo unicamente l'ordine di magazzino da 1 pezzo. Gli ordini dei
          // clienti e quelli da piu' pezzi (che possono richiedere piu' piatti) passano a "Pronto":
          // stock e filamento si aggiornano quando l'operatore conferma con "+N Stock" o "Consegnato".
          const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
          const label = job.partId || job.partName || '';
          const pn = window.PVApp.pianoOrdine ? window.PVApp.pianoOrdine(job) : null;
          try {
            if (pn && pn.contati && pn.attuale < pn.piatti) {
              await window.PVApp.piattoFinito(job.id);
              notifyNative(`Piatto ${pn.attuale} di ${pn.piatti} finito · ${snap.name}`, `Ordine ${label}: togli i pezzi e avvia il piatto ${pn.attuale + 1}.`);
            } else if (autoToStock && qty === 1 && !job.bundleId && isStockJob(job)) {
              await window.PVApp.closeJob(job.id, true);
              notifyNative(`Stampa completata · ${snap.name}`, `Ordine ${label}: +1 a scaffale e bobina scalata.`);
            } else {
              await window.PVApp.setJobStatus(job.id, 'Pronto', { skipPreCheck: true });
              notifyNative(
                `Stampa completata · ${snap.name}`,
                qty > 1
                  ? `Ordine ${label} in "Pronto": controlla che ci siano tutti i ${qty} pezzi, poi conferma.`
                  : `Ordine ${label} in "Pronto"${job.client ? ` per ${job.client}` : ''}: conferma la consegna.`
              );
            }
          } catch {
            notifyNative(`Stampa completata · ${snap.name}`, snap.subtaskName || 'Piatto pronto da scaricare.');
          }
        } else {
          notifyNative(`Stampa completata · ${snap.name}`, snap.subtaskName || 'Stampa terminata sul piatto.');
        }
      }
    }

    // 3) Pause / Failed alerts
    if (gState === 'PAUSE' && prevState === 'RUNNING') {
      notifyNative(`Stampa in pausa · ${snap.name}`, `${snap.subtaskName || 'Lavoro'} al ${snap.mcPercent}%: controlla filamento o AMS.`);
    } else if (gState === 'FAILED' && tr.sawActiveRunning) {
      tr.sawActiveRunning = false;
      notifyNative(`Stampa interrotta · ${snap.name}`, `${snap.subtaskName || 'Lavoro'} fermato al ${snap.mcPercent}%.`);
      const fermo = findMatchingQueueJob(pid, snap.subtaskName || tr.lastSubtask, ['In stampa']);
      if (fermo && window.PVApp && window.PVApp.apriFallita) {
        const pct = Math.max(1, Math.min(100, Number(snap.mcPercent) || 1));
        window.PVApp.toast(`${fermo.partName || fermo.partId}: stampa fermata al ${pct}%.`, 'error', { label: 'Segna fallita', onClick: () => window.PVApp.apriFallita(fermo.id, pct) });
      }
    }

    // 4) HMS error alerts
    const hmsKey = Array.isArray(snap.hmsErrors) && snap.hmsErrors.length > 0
      ? snap.hmsErrors.map((e) => e.display).join(',')
      : '';
    if (hmsKey && hmsKey !== tr.lastHmsKey) {
      tr.lastHmsKey = hmsKey;
      notifyNative(`Allarme HMS · ${snap.name}`, `Codice: ${hmsKey}`);
    } else if (!hmsKey) {
      tr.lastHmsKey = '';
    }

    tr.lastGcodeState = gState;
  }

  function renderDashboardSectionHtml() {
    const printers = (window.PVApp && window.PVApp.state && window.PVApp.state.printers || [])
      .filter((p) => p && !p.deleted && p.bambuEnabled && p.bambuIp && p.bambuSerial);
    if (!isDesktop() && printers.length === 0) return '';

    if (!isDesktop()) {
      return `
        <section class="pv-dash-card pv-bambu-live-card pv-cr-hero" id="pv-bambu-live-root">
          <div class="pv-bambu-head">
            <div>
              <h3>Stampanti Bambu Lab</h3>
              <small>Avanzamento, temperature e bobine in diretta si vedono nell'app Desktop sul PC dell'officina.</small>
            </div>
          </div>
        </section>`;
    }

    if (printers.length === 0) {
      return `
        <section class="pv-dash-card pv-bambu-live-card pv-bambu-empty-card pv-cr-hero" id="pv-bambu-live-root">
          <div class="pv-bambu-head">
            <h3>Stampanti Bambu Lab</h3>
            <button type="button" class="btn btn-xs btn-primary" data-bambu-open-settings="1">Collega una stampante</button>
          </div>
          <p class="pv-dash-empty">Inserisci IP locale, Seriale e Access Code in <strong>Impostazioni → Stampanti</strong> per monitorare stampe, temperature e slot AMS dal vivo mantenendo <strong>Bambu Handy attivo</strong>.</p>
        </section>`;
    }

    const activePrintingCount = printers.filter((p) => {
      const s = liveMap.get(p.id);
      const gs = (s && s.gcodeState) || '';
      return s && s.connected && (gs === 'RUNNING' || gs === 'PREPARE');
    }).length;

    const cards = printers.map((p) => {
      const s = liveMap.get(p.id);
      const gs = (s && s.gcodeState) || 'OFFLINE';
      const isRun = s && s.connected && (gs === 'RUNNING' || gs === 'PREPARE');
      const isPause = s && s.connected && gs === 'PAUSE';
      const stateCls = isRun ? 'is-running' : isPause ? 'is-pause' : (s && s.connected ? 'is-online' : 'is-offline');
      const pct = s ? Math.max(0, Math.min(100, Number(s.mcPercent) || 0)) : 0;
      const layerTxt = s && s.totalLayerNum > 0 ? `Layer ${s.layerNum}/${s.totalLayerNum}` : '';
      const remTxt = isRun && s.remainingMinutes > 0 ? fmtMins(s.remainingMinutes) : '';

      const tempsHtml = (s && s.connected)
        ? `<div class="pv-cr-temps">
             <span class="pv-cr-temp-pill"><b>Ugello</b> ${Math.round(s.nozzleTemp)}°<small>/${Math.round(s.nozzleTarget)}°</small></span>
             <span class="pv-cr-temp-pill"><b>Piatto</b> ${Math.round(s.bedTemp)}°<small>/${Math.round(s.bedTarget)}°</small></span>
             ${layerTxt ? `<span class="pv-cr-temp-pill"><b>${esc(layerTxt)}</b></span>` : ''}
           </div>`
        : `<div class="pv-bambu-temps">${esc(s && s.lastError ? s.lastError : `IP ${p.bambuIp} · in attesa di connessione...`)}</div>`;

      const traysHtml = (s && Array.isArray(s.amsTrays) && s.amsTrays.length > 0)
        ? `<div class="pv-cr-ams">
            <span class="pv-cr-ams-lbl">AMS</span>
            <div class="pv-cr-ams-slots">${s.amsTrays.map((t) => {
              const mat = t.subBrand || t.material || 'Vuoto';
              const rem = t.remain >= 0 ? `${t.remain}%` : '';
              const bg = t.colorHex || '#3a4652';
              return `<span class="pv-cr-ams-slot${t.isActive ? ' is-active' : ''}" title="Slot ${esc(t.label)}: ${esc(mat)} ${esc(rem)}${t.hasRfid ? ' · RFID Bambu' : ''}">
                <i class="pv-cr-ams-dot" style="background:${esc(bg)}"></i>
                <b>${esc(t.label)}</b>
                <span>${esc(mat)}</span>
                ${rem ? `<small>${esc(rem)}</small>` : ''}
              </span>`;
            }).join('')}</div>
          </div>`
        : '';

      const hmsHtml = (s && Array.isArray(s.hmsErrors) && s.hmsErrors.length > 0)
        ? `<div class="pv-bambu-hms">Allarme HMS: ${esc(s.hmsErrors.map((e) => e.display).join(' · '))}</div>`
        : '';

      return `
        <div class="pv-bambu-prn pv-cr-prn ${stateCls}" data-bambu-prn="${esc(p.id)}">
          <div class="pv-cr-prn-top">
            <div class="pv-bambu-prn-name">
              <span class="pv-bambu-dot ${stateCls}"></span>
              <div>
                <strong class="pv-cr-prn-title">${esc(p.name)}</strong>
                <span class="pv-bambu-state">${esc(s ? s.statusText : 'Inizializzazione...')}</span>
              </div>
            </div>
            <div class="pv-cr-prn-kpi">
              ${isRun ? `
                <div class="pv-cr-pct-wrap">
                  <strong class="pv-cr-pct">${pct}<small>%</small></strong>
                  ${remTxt ? `<span class="pv-cr-rem">−${esc(remTxt)}</span>` : ''}
                </div>` : ''}
              <button type="button" class="btn btn-xs btn-ghost" data-bambu-reconnect="${esc(p.id)}" title="Riconnetti MQTT LAN">↻</button>
            </div>
          </div>

          ${isRun ? `
            <div class="pv-cr-job">
              <span class="pv-bambu-subtask">${esc(s.subtaskName || 'Stampa in corso')}</span>
            </div>
            <div class="pv-bambu-bar pv-cr-bar"><i style="width:${pct}%"></i></div>
          ` : ''}

          ${tempsHtml}
          ${hmsHtml}
          ${traysHtml}
        </div>`;
    }).join('');

    return `
      <section class="pv-dash-card pv-bambu-live-card pv-cr-hero" id="pv-bambu-live-root">
        <div class="pv-bambu-head">
          <div class="pv-cr-head-left">
            <h3>Stampanti Bambu Lab</h3>
            <span class="pv-bambu-badge is-live">${activePrintingCount > 0 ? `${activePrintingCount} in stampa` : 'Collegate'}</span>
          </div>
          <button type="button" class="btn btn-xs btn-ghost" data-bambu-open-settings="1">Gestisci</button>
        </div>
        <div class="pv-bambu-grid pv-cr-grid">${cards}</div>
      </section>`;
  }

  function patchLiveUI() {
    // 1) Patch Dashboard live widget in-place without tearing down other cards
    const root = document.getElementById('pv-bambu-live-root');
    if (root && root.parentElement) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderDashboardSectionHtml().trim();
      const next = tmp.firstElementChild;
      if (next) root.replaceWith(next);
    }
    if (window.PVDashboard && window.PVDashboard.live) window.PVDashboard.live();
    // 2) Patch Settings printer live status dots & badges if visible
    document.querySelectorAll('[data-bambu-dot]').forEach((dot) => {
      const pid = dot.dataset.bambuDot;
      const s = liveMap.get(pid);
      dot.classList.remove('is-online', 'is-running', 'is-pause', 'is-offline');
      if (isDesktop() && s && s.connected) {
        const gs = String(s.gcodeState || '').toUpperCase();
        dot.classList.add(gs === 'RUNNING' || gs === 'PREPARE' ? 'is-running' : gs === 'PAUSE' ? 'is-pause' : 'is-online');
      } else if (s) {
        dot.classList.add('is-offline');
      }
    });
    document.querySelectorAll('[data-bambu-status-badge]').forEach((el) => {
      const pid = el.dataset.bambuStatusBadge;
      if (!pid) return;
      const s = liveMap.get(pid);
      if (!isDesktop()) {
        el.textContent = 'Attivo solo su App Desktop';
        el.className = 'pill-mini';
      } else if (!s) {
        el.textContent = 'Non collegata';
        el.className = 'pill-mini';
      } else if (s.connected) {
        el.textContent = s.statusText || 'Connessa LAN';
        el.className = 'pill-mini pill-ok';
      } else {
        el.textContent = s.lastError || 'Disconnessa';
        el.className = 'pill-mini pill-warn';
      }
    });
    // 3) Patch live progress bar inside matching "In stampa" Orders cards in-place
    document.querySelectorAll('.queue-card.st-printing [data-job-bambu-slot]').forEach((slot) => {
      const pid = slot.dataset.jobBambuSlot;
      if (!pid) return;
      const s = liveMap.get(pid);
      if (s && s.connected && (s.gcodeState === 'RUNNING' || s.gcodeState === 'PREPARE' || s.gcodeState === 'PAUSE')) {
        const pct = Math.max(0, Math.min(100, Number(s.mcPercent) || 0));
        const rem = s.remainingMinutes > 0 ? ` · rest. ${fmtMins(s.remainingMinutes)}` : '';
        const lyr = s.totalLayerNum > 0 ? `L${s.layerNum}/${s.totalLayerNum}` : '';
        slot.innerHTML = `<div class="q2-live-bar-head"><span><i class="q2-live-dot"></i>Live ${pct}%${lyr ? ' · ' + lyr : ''}${rem}</span></div><div class="q2-live-bar"><i style="width:${pct}%"></i></div>`;
      } else {
        slot.innerHTML = '';
      }
    });
  }

  async function blobToPureBase64(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const res = String(fr.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      fr.onerror = () => reject(fr.error || new Error('Errore lettura file 3D'));
      fr.readAsDataURL(blob);
    });
  }

  async function launchPart3mf(partId, target = 'connect') {
    if (!isDesktop()) {
      alert('Il lancio diretto verso Bambu Connect / Bambu Studio è disponibile nell\'App Desktop PartVault.');
      return;
    }
    if (!window.PVApp) return;
    const part = (window.PVApp.parts() || []).find((p) => p.id === partId);
    const ref3D = part ? window.PVApp.getFirst3DFileRef(part) : null;
    if (!ref3D) {
      alert('Questo progetto non ha un file .3mf / 3D allegato.');
      return;
    }
    const rec = await window.PVApp.getPartFileBlob(ref3D.id);
    if (!rec || !rec.blob) {
      alert('File 3D non presente in locale: esegui prima una sincronizzazione Drive.');
      return;
    }
    const dataBase64 = await blobToPureBase64(rec.blob);
    const cmd = target === 'connect' ? 'open_3mf_in_bambu_connect' : 'open_3mf_in_system_app';
    try {
      await invokeTauri(cmd, { filename: ref3D.name || `${part.id}.3mf`, dataBase64 });
      return true;
    } catch (err) {
      if (target === 'connect') {
        // Fallback gracefully to system default app (Bambu Studio)
        try {
          await invokeTauri('open_3mf_in_system_app', { filename: ref3D.name || `${part.id}.3mf`, dataBase64 });
          return true;
        } catch (err2) {
          alert(String(err2 || err));
          return false;
        }
      }
      alert(String(err));
      return false;
    }
  }

  async function init() {
    if (initialized) return;
    initialized = true;
    if (!isDesktop()) return;

    document.body.classList.add('pv-desktop-app');

    // Quello che si apre fuori dall'app (siti, WhatsApp, posta, telefono) passa dal programma di sistema
    const fuori = (u) => /^(https?|mailto|tel):/i.test(u) && new URL(u, location.href).origin !== location.origin;
    const dentro = window.open.bind(window);
    window.open = (u, ...altro) => {
      if (!fuori(String(u || ''))) return dentro(u, ...altro);
      invokeTauri('open_external_url', { url: String(u) }).catch((err) => { if (window.PVApp) window.PVApp.toast(String((err && err.message) || err), 'error'); });
      return null;
    };
    document.addEventListener('click', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (a && fuori(a.href) && (a.target === '_blank' || !/^http/i.test(a.href))) {
        e.preventDefault();
        invokeTauri('open_external_url', { url: a.href }).catch(() => {});
      }
      const recBtn = e.target && e.target.closest ? e.target.closest('[data-bambu-reconnect]') : null;
      if (recBtn) {
        e.stopPropagation();
        reconnectPrinter(recBtn.dataset.bambuReconnect);
      }
      const cfgBtn = e.target && e.target.closest ? e.target.closest('[data-bambu-open-settings]') : null;
      if (cfgBtn && window.PVApp) {
        e.stopPropagation();
        window.PVApp.switchView('settings');
        window.PVApp.impostazioni.apri('printers');
      }
    });

    unlistenTelemetry = await listenTauri('bambu://telemetry', (ev) => {
      const snap = ev && ev.payload;
      if (!snap || !snap.printerId) return;
      liveMap.set(snap.printerId, snap);
      patchLiveUI();
      if (snap.certChanged) chiediCertificato(snap);
      processStateTransitions(snap);
    });

    const waitReady = () => {
      if (!window.PVApp || !window.PVApp.state || document.body.dataset.pvAppReady !== '1') {
        setTimeout(waitReady, 120);
        return;
      }
      syncPrintersToBackend();
      window.PVApp.onChange(() => {
        setTimeout(syncPrintersToBackend, 150);
      });
    };
    waitReady();
  }

  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', init);
  else init();

  return {
    isDesktop,
    getAccessCode,
    setAccessCode,
    getSnapshot,
    getAllSnapshots,
    syncPrintersToBackend,
    reconnectPrinter,
    launchPart3mf,
    renderDashboardSectionHtml,
    patchLiveUI,
    notifyNative
  };
})();
