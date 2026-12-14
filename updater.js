// PartVault Studio — Auto-Updater dell'App Desktop (Tauri v2).
// Nella PWA (browser) questo file non fa nulla: lì gli aggiornamenti li gestisce il Service Worker.
//
// Flusso: controllo silenzioso 20 s dopo l'avvio e poi ogni 6 ore (l'app resta aperta nel tray
// per giorni). Se c'è una versione nuova compare il banner "Aggiornamento disponibile" con
// "Installa ora": download con barra di avanzamento, verifica firma, installazione e riavvio.
// In Impostazioni → Generale c'è la scheda "App Desktop & aggiornamenti" con il controllo manuale.
(() => {
  const T = window.__TAURI__;
  if (!T || !T.core || typeof T.core.invoke !== 'function') return;
  const invoke = T.core.invoke;
  const listen = T.event && T.event.listen;

  const FIRST_CHECK_MS = 20 * 1000;
  const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
  const LS_AUTO = 'pv_updater_auto';
  const LS_SNOOZE = 'pv_updater_snooze';
  const LS_LAST = 'pv_updater_last_check';
  const LS_NOTIFIED = 'pv_updater_notified';

  const st = {
    info: null, // ultimo risultato di updater_check
    checking: false,
    installing: false,
    error: '',
    progress: null // { downloaded, total }
  };

  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage non disponibile */ } };
  const autoEnabled = () => lsGet(LS_AUTO) !== '0';

  function el(tag, attrs, children) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : String(v));
      }
    }
    (children || []).forEach((c) => { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  function fmtMB(bytes) {
    return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
  }

  function fmtWhen(ms) {
    if (!ms) return '';
    try {
      return new Date(ms).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function progressPct() {
    const p = st.progress;
    if (!p || !p.total) return null;
    return Math.max(0, Math.min(100, Math.round((p.downloaded / p.total) * 100)));
  }

  // L'avviso non deve comparire sopra il lucchetto PIN né in modalità vetrina cliente
  function canShowBanner() {
    if (document.body.classList.contains('client-mode')) return false;
    const lock = document.getElementById('lock-screen');
    if (lock && !lock.classList.contains('hidden')) return false;
    return true;
  }

  // ---------- Banner ----------
  function removeBanner() {
    const b = document.getElementById('pv-desktop-update');
    if (b) b.remove();
  }

  function renderBanner() {
    const info = st.info;
    const show = st.installing || (info && info.available && lsGet(LS_SNOOZE) !== info.version);
    if (!show || (!st.installing && !canShowBanner())) {
      removeBanner();
      return;
    }
    let bar = document.getElementById('pv-desktop-update');
    const keepNotesOpen = !!(bar && bar.querySelector('.pv-upd-notes:not([hidden])'));
    if (!bar) {
      bar = el('div', { id: 'pv-desktop-update', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(bar);
    }
    bar.replaceChildren();

    const row = el('div', { class: 'pv-upd-row' });
    const msg = el('span', { class: 'pv-upd-msg' });
    row.appendChild(msg);

    if (st.installing) {
      const pct = progressPct();
      if (st.progress && st.progress.phase === 'installing') {
        msg.textContent = 'Verifica firma e installazione… PartVault si riavvierà da solo.';
      } else if (pct !== null) {
        msg.textContent = `Download aggiornamento ${pct}% (${fmtMB(st.progress.downloaded)} di ${fmtMB(st.progress.total)})`;
      } else {
        msg.textContent = st.progress ? `Download aggiornamento… ${fmtMB(st.progress.downloaded)}` : 'Avvio download aggiornamento…';
      }
      bar.appendChild(row);
      const track = el('div', { class: 'pv-upd-track' + (pct === null ? ' is-indeterminate' : '') });
      const fill = el('div', { class: 'pv-upd-fill' });
      if (pct !== null) fill.style.width = pct + '%';
      track.appendChild(fill);
      bar.appendChild(track);
      return;
    }

    if (st.error) {
      msg.textContent = st.error;
      row.appendChild(el('button', { type: 'button', class: 'btn btn-sm', text: 'Chiudi', onclick: () => { st.error = ''; snooze(); } }));
      row.appendChild(el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: 'Riprova', onclick: installNow }));
      bar.appendChild(row);
      return;
    }

    msg.appendChild(el('strong', { text: 'Aggiornamento disponibile' }));
    msg.appendChild(document.createTextNode(` — PartVault ${info.version}`));
    let notesBox = null;
    if (info.notes) {
      notesBox = el('div', { class: 'pv-upd-notes', text: info.notes });
      notesBox.hidden = !keepNotesOpen;
      row.appendChild(el('button', {
        type: 'button',
        class: 'btn btn-sm',
        text: 'Novità',
        'aria-expanded': keepNotesOpen ? 'true' : 'false',
        onclick: (ev) => {
          notesBox.hidden = !notesBox.hidden;
          ev.currentTarget.setAttribute('aria-expanded', notesBox.hidden ? 'false' : 'true');
        }
      }));
    }
    row.appendChild(el('button', { type: 'button', class: 'btn btn-sm', text: 'Più tardi', onclick: snooze }));
    row.appendChild(el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: 'Installa ora', onclick: installNow }));
    if (notesBox) bar.appendChild(notesBox);
    bar.appendChild(row);
  }

  function snooze() {
    if (st.info && st.info.version) lsSet(LS_SNOOZE, st.info.version);
    removeBanner();
    renderCard();
  }

  // ---------- Scheda in Impostazioni ----------
  function ensureCard() {
    let card = document.getElementById('pv-desktop-update-card');
    if (card) return card;
    const general = document.querySelector('#view-settings [data-settings-panel="general"]');
    if (!general || !general.parentNode) return null;
    card = el('div', { id: 'pv-desktop-update-card', class: 'studio-panel', 'data-settings-panel': 'general' });
    card.style.gridColumn = '1 / -1';
    if (general.classList.contains('hidden')) card.classList.add('hidden');
    general.parentNode.insertBefore(card, general.nextSibling);
    return card;
  }

  function renderCard() {
    const card = ensureCard();
    if (!card) return;
    card.replaceChildren();
    const info = st.info;

    const heading = el('div', { class: 'panel-heading' }, [
      el('span', { class: 'panel-step' }, [el('span', { class: 'step-num', text: 'APP' }), 'App Desktop & aggiornamenti'])
    ]);
    card.appendChild(heading);

    const body = el('div', { class: 'pv-upd-card' });
    const ver = info ? info.currentVersion : '';
    body.appendChild(el('div', { class: 'pv-upd-line' }, [
      'Versione installata: ', el('strong', { text: ver ? 'v' + ver : '—' })
    ]));

    const status = el('div', { class: 'pv-upd-line pv-upd-status' });
    if (st.installing) {
      const pct = progressPct();
      if (st.progress && st.progress.phase === 'installing') status.textContent = 'Verifica firma e installazione… PartVault si riavvierà da solo.';
      else status.textContent = pct !== null ? `Download aggiornamento: ${pct}%` : 'Download aggiornamento in corso…';
    } else if (st.checking) {
      status.textContent = 'Controllo aggiornamenti in corso…';
    } else if (st.error) {
      status.textContent = st.error;
      status.classList.add('is-error');
    } else if (info && !info.configured) {
      status.textContent = 'Aggiornamenti automatici non attivi in questa build: l\'installer è stato creato senza la chiave di firma (vedi README → Auto-Updater).';
    } else if (info && info.available) {
      status.appendChild(el('strong', { text: `Disponibile la versione ${info.version}` }));
      if (info.dateMs) status.appendChild(document.createTextNode(` (pubblicata il ${fmtWhen(info.dateMs)})`));
    } else if (info) {
      status.textContent = 'PartVault è aggiornato all\'ultima versione.';
    } else {
      status.textContent = 'Stato aggiornamenti non ancora controllato.';
    }
    body.appendChild(status);

    const last = Number(lsGet(LS_LAST)) || 0;
    if (last) body.appendChild(el('div', { class: 'pv-upd-line pv-upd-muted', text: `Ultimo controllo: ${fmtWhen(last)}` }));

    const actions = el('div', { class: 'pv-upd-actions' });
    const configured = !info || info.configured;
    actions.appendChild(el('button', {
      type: 'button',
      class: 'btn btn-sm',
      text: st.checking ? 'Controllo…' : 'Controlla aggiornamenti',
      disabled: st.checking || st.installing || !configured,
      onclick: () => checkNow(true)
    }));
    if (info && info.available && !st.installing) {
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: `Installa ${info.version}`, onclick: installNow }));
    }
    const autoId = 'pv-upd-auto';
    const autoBox = el('input', {
      type: 'checkbox',
      id: autoId,
      checked: autoEnabled(),
      onchange: (ev) => {
        lsSet(LS_AUTO, ev.currentTarget.checked ? '1' : '0');
        schedule();
      }
    });
    actions.appendChild(el('label', { class: 'pv-upd-auto', for: autoId }, [autoBox, 'Controlla in automatico all\'avvio e ogni 6 ore']));
    body.appendChild(actions);

    if (info && info.available && info.notes) {
      body.appendChild(el('details', { class: 'pv-upd-details' }, [
        el('summary', { text: 'Novità della versione' }),
        el('div', { class: 'pv-upd-notes-inline', text: info.notes })
      ]));
    }
    card.appendChild(body);
  }

  function refreshUi() {
    renderBanner();
    renderCard();
  }

  // ---------- Azioni ----------
  async function checkNow(manual) {
    if (st.checking || st.installing) return;
    st.checking = true;
    if (manual) st.error = '';
    renderCard();
    try {
      const info = await invoke('updater_check');
      st.info = info;
      st.error = '';
      if (info && info.configured) lsSet(LS_LAST, String(Date.now()));
      if (manual && info && info.available) lsSet(LS_SNOOZE, ''); // il controllo manuale riapre il banner
      if (info && info.available) notifyIfHidden(info);
    } catch (err) {
      // I controlli automatici falliti restano silenziosi (es. PC offline); quelli manuali li mostriamo
      if (manual) st.error = String(err && err.message ? err.message : err);
      else console.warn('[PartVault Updater]', err);
    } finally {
      st.checking = false;
      refreshUi();
    }
  }

  async function installNow() {
    if (st.installing) return;
    st.installing = true;
    st.error = '';
    st.progress = null;
    refreshUi();
    try {
      await invoke('updater_install');
      // Se arriviamo qui l'app non si è riavviata (non dovrebbe succedere): sblocchiamo la UI
      st.installing = false;
      refreshUi();
    } catch (err) {
      st.installing = false;
      st.progress = null;
      st.error = String(err && err.message ? err.message : err);
      lsSet(LS_SNOOZE, '');
      refreshUi();
    }
  }

  // Avviso di sistema una sola volta per versione, se la finestra è nascosta nel tray
  function notifyIfHidden(info) {
    if (!document.hidden || lsGet(LS_NOTIFIED) === info.version) return;
    lsSet(LS_NOTIFIED, info.version);
    invoke('send_native_notification', {
      title: 'Aggiornamento PartVault disponibile',
      body: `È pronta la versione ${info.version}. Apri PartVault e premi "Installa ora".`
    }).catch(() => { /* notifiche disattivate */ });
  }

  // ---------- Pianificazione ----------
  let timer = null;
  function schedule() {
    if (timer) clearInterval(timer);
    timer = null;
    if (autoEnabled()) timer = setInterval(() => checkNow(false), CHECK_EVERY_MS);
  }

  if (listen) {
    listen('updater://progress', (ev) => {
      const p = ev && ev.payload ? ev.payload : {};
      st.progress = { downloaded: Number(p.downloaded) || 0, total: p.total ? Number(p.total) : null };
      refreshUi();
    });
    listen('updater://installing', () => {
      st.progress = Object.assign({}, st.progress || { downloaded: 0, total: null }, { phase: 'installing' });
      refreshUi();
    });
  }

  // Il banner aspetta lo sblocco del PIN o l'uscita dalla modalità vetrina
  setInterval(() => {
    if (st.info && st.info.available && !document.getElementById('pv-desktop-update')) renderBanner();
  }, 15000);

  function start() {
    // Versione installata e stato configurazione subito visibili, senza contattare GitHub
    invoke('updater_status')
      .then((info) => { if (!st.info) st.info = info; renderCard(); })
      .catch(() => renderCard());
    setTimeout(() => { if (autoEnabled()) checkNow(false); else renderCard(); }, FIRST_CHECK_MS);
    schedule();
  }

  window.PVDesktopUpdater = { check: () => checkNow(true), install: installNow };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
