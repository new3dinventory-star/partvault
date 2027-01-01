/*
 * PartVault Studio — le pagine delle Impostazioni (v11.6.0)
 *
 * Una pagina per argomento. Nell'indice, sotto ogni voce, c'è scritto com'è messa adesso. Sotto i 900 px l'indice
 * è un elenco e ogni voce apre la sua pagina; sopra, indice e pagina stanno affiancati.
 *
 * Non ci sono pulsanti "Salva": ogni voce si salva quando si esce dal campo e lo dice lì accanto. Fanno eccezione i
 * tre campi del collegamento a Drive: cambiarli a metà staccherebbe il dispositivo, quindi li salva "Collega".
 *
 * Una voce nuova: una .imp-riga in index.html (data-cerca = altre parole con cui trovarla) e una riga in CAMPI.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const { $, state, Accesso, el, formatMoney, getDeviceLabel, markPendingSync } = A;

  const PAGINE = {
    officina: 'Officina', costi: 'Costi', printers: 'Stampanti', vetrina: 'Vetrina', drive: 'Google Drive',
    accesso: 'Accesso', copie: 'Copie di sicurezza', dispositivo: 'Questo dispositivo', assistenza: 'Assistenza'
  };
  const stretto = window.matchMedia('(max-width: 899px)');
  const vista = () => $('view-settings');
  const pannello = (nome) => vista().querySelector(`[data-settings-panel="${nome}"]`);

  // ---------------------------------------------------------------------------
  // Pagine
  // ---------------------------------------------------------------------------
  let indiceA = 0; // dove si era nell'elenco, sul telefono
  /** '' = l'elenco, sugli schermi stretti. Su quelli larghi una pagina è sempre aperta. */
  function switchSettingsTab(nome = '') {
    const prima = state.activeSettingsTab;
    const pagina = PAGINE[nome] ? nome : stretto.matches ? '' : 'officina';
    const aperta = state.activeView === 'settings';
    if (aperta && prima !== pagina) { salvaAperto(); if (!prima) indiceA = window.scrollY; }
    state.activeSettingsTab = pagina;
    if ($('imp-cerca').value) $('imp-cerca').value = '';
    mostraRicerca('');
    vista().classList.toggle('con-pagina', !!pagina);
    vista().querySelectorAll('[data-settings-tab]').forEach((b) => {
      const si = b.dataset.settingsTab === pagina;
      b.classList.toggle('active', si);
      if (si) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    vista().querySelectorAll('[data-settings-panel]').forEach((x) => x.classList.toggle('hidden', x.dataset.settingsPanel !== pagina));
    if (pagina === 'accesso') Accesso.mostraDispositivi();
    if (pagina === 'vetrina') A.mostraVetrina();
    if (pagina === 'costi') esempio();
    if (pagina === 'drive') statoDrive(prima !== pagina);
    if (pagina === 'assistenza' && $('registro').open) window.PVRegistro.mostra();
    statiImpostazioni();
    if (!aperta || prima === pagina) return;
    document.dispatchEvent(new CustomEvent('pv:pagina-impostazioni'));
    if (stretto.matches) {
      window.scrollTo(0, pagina ? 0 : indiceA);
      const M = window.PVMoto;
      if (M) M.entra([pagina ? pannello(pagina) : $('settings-tabs')], { verso: pagina ? 1 : -1, distanza: 26 });
    } else if (window.scrollY > 0) window.scrollTo(0, 0);
  }
  const paginaAperta = () => state.activeView === 'settings' && stretto.matches && !!state.activeSettingsTab;
  const titoloImpostazioni = () => (paginaAperta() ? PAGINE[state.activeSettingsTab] : '');

  /** Porta a una voce precisa: apre la pagina giusta, la piega che la contiene, e la fa notare. */
  function vaiImpostazione(chi, { fuoco = true } = {}) {
    const x = typeof chi === 'string' ? $(chi) : chi;
    const p = x && x.closest('[data-settings-panel]');
    if (!p) return;
    switchSettingsTab(p.dataset.settingsPanel);
    for (let d = x.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    const riga = x.closest('.imp-riga, .imp-piega, .imp-carta') || x;
    requestAnimationFrame(() => {
      riga.scrollIntoView({ block: 'center' });
      riga.classList.remove('trovata');
      void riga.offsetWidth;
      riga.classList.add('trovata');
      setTimeout(() => riga.classList.remove('trovata'), 2200);
      const c = fuoco && (x.matches('input,select,textarea') ? x : riga.querySelector('input:not([type="file"]):not(:disabled),select:not(:disabled),textarea:not(:disabled),button:not(:disabled)'));
      if (c && !stretto.matches) c.focus({ preventScroll: true });
    });
  }

  /** Si esce dalle Impostazioni: quello che si stava scrivendo si salva, e sul telefono si riparte dall'elenco. */
  function lasciaImpostazioni() {
    salvaAperto();
    if (stretto.matches) state.activeSettingsTab = '';
  }

  // ---------------------------------------------------------------------------
  // Com'è messa ogni voce
  // ---------------------------------------------------------------------------
  const ora = (d) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  function quando(t, conOra = true) {
    const d = new Date(t);
    const g = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
    if (g <= 0) return conOra ? `oggi alle ${ora(d)}` : 'oggi';
    if (g === 1) return conOra ? `ieri alle ${ora(d)}` : 'ieri';
    return g < 31 ? `${g} giorni fa` : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
  }
  const prezzo = (v) => Number(v).toLocaleString('it-IT', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 4 });
  const daScrivere = (v) => (v % 1 && Number(v.toFixed(2)) === v ? v.toFixed(2) : String(v)); // 0.3 si legge 0,30
  const conNome = () => { const n = String(state.settings.companyName || '').trim(); return n && n !== 'PartVault Studio' ? n : ''; };
  const collegato = () => DriveSync.isConfigured(state.settings);
  let versioneScript = null;

  function statiImpostazioni() {
    if (!$('imp-stato-officina')) return;
    const s = state.settings || {};
    // Testo, e se c'è qualcosa da fare
    const di = (id, testo, daFare = false) => {
      const x = $('imp-stato-' + id);
      if (x.textContent !== testo) x.textContent = testo;
      x.classList.toggle('da-fare', !!daFare);
    };
    di('officina', conNome() || 'Scrivi il nome', !conNome());
    di('costi', `${prezzo(s.defaultFilamentRate ?? 22)} €/kg, ${prezzo(s.defaultEnergyRate ?? 0.3)} €/kWh`);
    const stampanti = (state.printers || []).filter((p) => p && !p.deleted);
    const ferme = stampanti.filter((p) => A.getPrinterMaintenanceInfo && A.getPrinterMaintenanceInfo(p).due).length;
    di('printers', ferme ? 'Manutenzione da fare' : !stampanti.length ? 'Nessuna' : stampanti.length === 1 ? stampanti[0].name || '1 stampante' : `${stampanti.length} stampanti`, ferme || !stampanti.length);
    di('vetrina', state.postaFerma ? 'Le email non partono' : !s.publicCatalogToken ? 'Non online' : s.vetrinaCorta ? 'Online, con link corto' : 'Online', state.postaFerma);
    const vecchio = versioneScript && !versioneScript.upToDate;
    di('drive', !collegato() ? 'Non collegato' : vecchio ? 'Script da aggiornare' : s.lastSyncAt ? `Aggiornato ${quando(s.lastSyncAt)}` : 'Collegato', !collegato() || vecchio);
    const senzaRecupero = state.recupero && !state.recupero.email && !state.recupero.codici && A.titolare();
    di('accesso', !s.pwd ? (Accesso.protetto() ? 'PIN da sostituire' : 'Nessuna password') : Accesso.soloQui() ? 'Password solo qui' : A.sitoAperto() ? 'Sito da chiudere' : senzaRecupero ? 'Recupero da impostare' : 'Password attiva', !s.pwd || Accesso.soloQui() || A.sitoAperto() || senzaRecupero);
    const spente = s.copieAutomatiche === false;
    di('copie', spente ? 'Spente' : s.ultimaCopiaAuto ? `Ultima ${quando(s.ultimaCopiaAuto, false)}` : 'Ancora nessuna', spente);
    di('dispositivo', [getDeviceLabel(), s.operatorName && !/^Operatore/.test(s.operatorName) ? s.operatorName : ''].filter(Boolean).join(', '));
    const v = versione();
    di('assistenza', `Versione ${v}`);
    $('imp-versione-app').textContent = `PartVault Studio ${v}`;
    if (state.activeSettingsTab === 'drive') statoDrive();
  }
  const versione = () => { const x = document.querySelector('script[src^="app.js?v="]'); return x ? x.getAttribute('src').split('v=').pop() : ''; };

  /** Lo script Google ha risposto: la sua versione si legge in Google Drive e nell'indice. */
  function versioneDelloScript(info) { versioneScript = info; statiImpostazioni(); }

  function statoDrive(appenaAperta = false) {
    const s = state.settings;
    const si = collegato();
    const gira = state.syncInFlight || state.mediaQueueActive;
    const rete = navigator.onLine !== false;
    $('drv-stato').textContent = !si ? 'Non collegato' : gira ? 'Sincronizzo…' : !rete ? 'Collegato, ma adesso non c\'è rete' : s.hasPendingSync ? 'Collegato, c\'è qualcosa da mandare' : 'Collegato';
    $('drv-luce').className = !si ? 'spento' : gira ? 'gira' : !rete || s.hasPendingSync ? 'attesa' : 'acceso';
    if (!gira && $('sync-progress-wrap').classList.contains('hidden')) {
      $('drive-progress').textContent = !si ? 'Per ora i dati stanno solo su questo dispositivo.' : s.lastSyncAt ? `Ultima sincronizzazione: ${quando(s.lastSyncAt)}.` : 'Non ha ancora sincronizzato.';
    }
    $('drv-azioni').classList.toggle('hidden', !si);
    $('drv-script').classList.toggle('hidden', !si || !versioneScript);
    $('btn-script-nuovo').classList.toggle('hidden', !versioneScript || versioneScript.upToDate);
    $('drv-invito').classList.toggle('hidden', si);
    $('drv-come').classList.toggle('hidden', !si);
    $('drv-ogni').classList.toggle('hidden', s.autoSyncEnabled === false);
    $('drv-collegamento-titolo').textContent = si ? 'Cartella, script e chiave' : 'Oppure collegalo per la prima volta';
    $('btn-test-bridge').textContent = si ? 'Salva e prova' : 'Collega';
    if (appenaAperta) $('drv-collegamento').open = !si;
  }

  // Un conto vero con i numeri scritti qui sopra, mentre si scrivono
  function esempio() {
    const v = (id, base) => { const n = parseFloat($(id).value); return n >= 0 ? n : base; };
    const fil = 0.1 * v('s-default-rate', 22);
    const luce = 4 * v('s-printer-watts', 150) / 1000 * v('s-energy-rate', 0.3);
    const usura = v('s-printer-wear', 1.2);
    $('imp-esempio').textContent = `Per esempio, un pezzo da 100 g stampato in 4 ore costa ${formatMoney(fil + luce + usura)}: ${formatMoney(fil)} di filamento, ${formatMoney(luce)} di corrente e ${formatMoney(usura)} di usura.`;
  }

  // ---------------------------------------------------------------------------
  // I campi: dove va ogni valore e come si controlla
  // ---------------------------------------------------------------------------
  const num = (base) => (x) => {
    if (x.value.trim() === '' && !x.validity.badInput) return base;
    const n = parseFloat(x.value);
    if (!(n >= 0) || x.validity.badInput) throw new Error('Scrivi un numero.');
    return n;
  };
  const testo = (vuoto = '') => (x) => x.value.trim() || vuoto;
  const acceso = (x) => x.checked;
  function orario() {
    const da = Number($('s-work-from').value);
    const a = Number($('s-work-to').value);
    if (da === a) throw new Error('Inizio e fine sono uguali.');
    return { workFrom: da, workTo: a };
  }
  /** "alle 6" di un turno di notte è la mattina dopo: meglio dirlo. */
  const giornoDopo = () => $('ore-giorno-dopo').classList.toggle('hidden', Number($('s-work-to').value) >= Number($('s-work-from').value));
  // Quello che vedono i clienti deve funzionare quando lo toccano
  const telefono = (cifre, lettere) => (x) => { // in un telefono ci può stare "int. 2", in WhatsApp no
    const t = x.value.trim();
    if (t && ((!lettere && /[a-z@]/i.test(t)) || t.replace(/\D/g, '').length < cifre)) throw new Error('Questo numero non è valido: scrivilo intero, per esempio +39 333 1234567.');
    return t;
  };
  const email = (x) => {
    const t = x.value.trim();
    if (t && !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(t)) throw new Error('Questo indirizzo email non è valido.');
    return t;
  };
  // comune: vale per tutto il team e viaggia con Drive. conti: cambia anche Dashboard e Ordini
  const CAMPI = {
    's-company': { k: 'companyName', da: testo('PartVault Studio'), comune: true },
    's-work-from': { insieme: orario, comune: true, conti: true },
    's-work-to': { insieme: orario, comune: true, conti: true },
    's-id-format': { k: 'idFormat', da: testo('dec-seq'), comune: true },
    's-qr-label-format': { k: 'qrLabelFormat', da: testo('50x30'), comune: true },
    's-compress-photos': { k: 'compressPhotos', da: acceso, comune: true },
    's-default-rate': { k: 'defaultFilamentRate', da: num(22), comune: true, conti: true },
    's-energy-rate': { k: 'defaultEnergyRate', da: num(0.3), comune: true, conti: true },
    's-printer-watts': { k: 'defaultPrinterWatts', da: num(150), comune: true, conti: true },
    's-printer-wear': { k: 'defaultPrinterWear', da: num(1.2), comune: true, conti: true },
    's-hide-wip-client': { k: 'hideWipInClientMode', da: acceso, comune: true, conti: true },
    's-catalog-subtitle': { k: 'catalogSubtitle', da: testo(), comune: true, vetrina: true },
    's-vetrina-chi': { k: 'vetrinaChi', da: testo(), comune: true, vetrina: true },
    's-whatsapp-number': { k: 'whatsappNumber', da: telefono(8), comune: true, vetrina: true },
    's-vetrina-telefono': { k: 'vetrinaTelefono', da: telefono(5, true), comune: true, vetrina: true },
    's-vetrina-email': { k: 'vetrinaEmail', da: email, comune: true, vetrina: true },
    's-vetrina-citta': { k: 'vetrinaCitta', da: testo(), comune: true, vetrina: true },
    's-vetrina-titolare': { k: 'vetrinaTitolare', da: testo(), comune: true, vetrina: true },
    's-vetrina-privacy': { k: 'vetrinaPrivacy', da: testo(), comune: true, vetrina: true },
    's-richieste-mesi': { k: 'richiesteMesi', da: testo(), comune: true, vetrina: true },
    's-avvisi-email': { k: 'avvisiEmail', da: (x) => A.leggiAvvisi(x.value), comune: true, vetrina: true },
    's-vetrina-indirizzo': { insieme: (x) => A.leggiIndirizzo(x.value), comune: true, vetrina: true },
    's-public-catalog-token': { insieme: (x) => A.leggiPermesso(x.value), comune: true, vetrina: true },
    's-operator': { k: 'operatorName', da: testo('Operatore') },
    's-theme': { k: 'theme', da: testo('auto') },
    's-sound-feedback': { k: 'soundFeedback', da: acceso },
    's-gemini-api-key': { k: 'geminiApiKey', da: testo() }
  };
  // Questi li salva chi li gestisce (accesso, copie, animazioni, Drive): qui si dice solo che è fatto
  const ALTRI = ['s-chiedi-password', 's-animazioni', 's-device-label', 's-autosync-enabled', 's-poll-interval', 's-drive-sync-media', 'copie-attive', 'copia-pc-attiva'];
  // Si salvano solo con "Collega"
  const COLLEGAMENTO = ['s-drive-folder-url', 's-bridge-url', 's-bridge-secret'];

  function segnaSalvato(x) {
    const riga = x.closest('.imp-riga, details, .imp-carta');
    if (!riga) return;
    const vecchio = riga.querySelector('.imp-salvato');
    if (vecchio) vecchio.remove();
    const s = el('span', 'imp-salvato', 'Salvato');
    s.setAttribute('role', 'status');
    (riga.querySelector('.imp-testo > label, .imp-testo > strong') || riga.querySelector('label, summary') || riga).append(s);
    setTimeout(() => { s.classList.add('via'); setTimeout(() => s.remove(), 300); }, 1800);
  }
  function segnaErrore(x, perche) {
    const riga = x.closest('.imp-riga, details');
    const vecchio = riga.querySelector('.imp-errore');
    if (vecchio) vecchio.remove();
    if (!perche) { x.removeAttribute('aria-invalid'); return; }
    x.setAttribute('aria-invalid', 'true');
    const p = el('p', 'imp-errore', perche);
    p.setAttribute('role', 'alert');
    (riga.querySelector('.imp-testo') || riga).append(p);
  }

  const messi = new Map(); // quello che ogni campo mostrava l'ultima volta che l'ha scritto l'app
  const valore = (x) => (x.type === 'checkbox' ? x.checked : x.value);
  /** Scrive un valore in un campo, ma non sopra a quello che qualcuno sta scrivendo. */
  function metti(id, v, forza) {
    const x = $(id);
    const suo = messi.has(id) && valore(x) !== messi.get(id);
    if (!forza && suo && (x === document.activeElement || COLLEGAMENTO.includes(id))) return;
    if (x.type === 'checkbox') x.checked = !!v; else x.value = v;
    messi.set(id, valore(x));
  }

  // Salvare richiede un attimo, e una pagina che si ricarica quell'attimo non lo dà: la voce si segna prima qui, che è
  // immediato, e si toglie a cosa fatta. Se resta, la riprende l'avvio dopo (v11.6.1).
  const A_META = 'pv_voci_a_meta';
  const aMeta = () => { try { return JSON.parse(localStorage.getItem(A_META)) || {}; } catch { return {}; } };
  const scriviAMeta = (l) => { try { if (Object.keys(l).length) localStorage.setItem(A_META, JSON.stringify(l)); else localStorage.removeItem(A_META); } catch { /* memoria bloccata: si salva come prima */ } };
  function segnaAMeta(id) { const at = Date.now(); scriviAMeta({ ...aMeta(), [id]: { v: valore($(id)), at } }); return at; }
  function togliAMeta(id, at) { const l = aMeta(); if (l[id] && l[id].at === at) { delete l[id]; scriviAMeta(l); } }

  async function salvaCampo(id, quando) {
    const at = segnaAMeta(id);
    try { return await salvaVoce(id, quando); } finally { togliAMeta(id, at); }
  }
  /** All'avvio: le voci che la pagina precedente non ha fatto in tempo a salvare. */
  async function riprendiVoci() {
    const l = aMeta();
    if (!Object.keys(l).length) return;
    populateSettingsForm();
    const date = state.settings.studioDate || {};
    for (const [id, { v, at }] of Object.entries(l)) {
      const c = CAMPI[id];
      if (!c || id === 's-public-catalog-token' || !(at > 0) || (c.comune && !A.titolare()) || (c.k && Date.parse(date[c.k] || 0) > at)) continue;
      const x = $(id);
      if (x.type === 'checkbox') x.checked = !!v; else x.value = String(v);
      await salvaCampo(id, at).catch((err) => window.PVRegistro.scrivi('Impostazioni', err));
    }
    scriviAMeta({});
  }

  async function salvaVoce(id, quando) {
    const c = CAMPI[id];
    const x = $(id);
    const s = state.settings;
    let nuovi;
    try { nuovi = c.insieme ? await c.insieme(x) : { [c.k]: c.da(x) }; } catch (err) { segnaErrore(x, err.message); return false; }
    segnaErrore(x, '');
    if (!nuovi) return false; // ci ha ripensato
    // Un campo lasciato vuoto riprende il valore di partenza, e si vede
    if (c.k && typeof nuovi[c.k] !== 'boolean') x.value = typeof nuovi[c.k] === 'number' ? daScrivere(nuovi[c.k]) : nuovi[c.k];
    messi.set(id, valore(x));
    if (Object.keys(nuovi).every((k) => s[k] === nuovi[k])) return true;
    Object.assign(s, nuovi);
    if (c.comune && A.titolare()) DriveSync.toccaComuni(s, Object.keys(nuovi), quando); // le ore di inizio e fine viaggiano insieme
    if (id === 's-theme' && window.PVMotion) { window.PVMotion.tema(A.applyThemeAndBrand); await Platform.setStorage('settings', s); } else await A.saveSettings();
    if (c.comune) await markPendingSync();
    if (c.conti) A.pvNotify();
    if (c.vetrina) A.mostraVetrina();
    statiImpostazioni();
    segnaSalvato(x);
    return true;
  }
  /** Indirizzo e chiave di Drive si salvano solo con "Collega": scritti e non collegati, una ricarica li perde. */
  const scritteDaSalvare = () => COLLEGAMENTO.some((id) => messi.has(id) && valore($(id)) !== messi.get(id));
  // Chi cambia pagina, chiude l'app o la mette da parte mentre scrive non perde niente
  function salvaAperto() {
    const x = document.activeElement;
    if (x && x !== document.body && vista().contains(x) && /^(INPUT|TEXTAREA)$/.test(x.tagName)) x.blur();
  }

  function populateSettingsForm({ forza = false } = {}) {
    const s = state.settings;
    const t = (id, v) => metti(id, v ?? '', forza);
    if (!$('s-work-from').options.length) {
      for (let h = 0; h <= 24; h++) {
        if (h < 24) $('s-work-from').add(new Option(`${h}:00`, String(h)));
        if (h > 0) $('s-work-to').add(new Option(`${h}:00`, String(h)));
      }
    }
    t('s-company', s.companyName);
    t('s-work-from', String(s.workFrom ?? 8));
    t('s-work-to', String(s.workTo ?? 20));
    t('s-id-format', s.idFormat || 'dec-seq');
    t('s-qr-label-format', s.qrLabelFormat || '50x30');
    t('s-compress-photos', s.compressPhotos !== false);
    t('s-default-rate', daScrivere(Number(s.defaultFilamentRate ?? 22)));
    t('s-energy-rate', daScrivere(Number(s.defaultEnergyRate ?? 0.3)));
    t('s-printer-watts', String(s.defaultPrinterWatts ?? 150));
    t('s-printer-wear', daScrivere(Number(s.defaultPrinterWear ?? 1.2)));
    t('s-hide-wip-client', s.hideWipInClientMode !== false);
    giornoDopo();
    for (const [id, c] of Object.entries(CAMPI)) if (c.vetrina && c.k) t(id, s[c.k]);
    // Prima si accettava tutto: quello che è già salvato e non funziona si vede subito
    for (const id of ['s-whatsapp-number', 's-vetrina-telefono', 's-vetrina-email']) {
      if ($(id) === document.activeElement) continue;
      try { CAMPI[id].da($(id)); segnaErrore($(id), ''); } catch (err) { segnaErrore($(id), err.message); }
    }
    t('s-vetrina-indirizzo', s.vetrinaIndirizzo);
    t('s-public-catalog-token', s.publicCatalogToken);
    t('s-operator', s.operatorName);
    t('s-theme', ['light', 'dark', 'auto'].includes(s.theme) ? s.theme : 'auto');
    t('s-sound-feedback', s.soundFeedback !== false);
    t('s-gemini-api-key', s.geminiApiKey);
    t('s-device-label', getDeviceLabel());
    t('s-autosync-enabled', s.autoSyncEnabled !== false);
    t('s-poll-interval', String(s.pollIntervalSeconds ?? 60));
    t('s-drive-sync-media', DriveSync.normalizeSyncMediaMode(s.syncMedia));
    t('s-drive-folder-url', s.driveFolderUrl);
    t('s-bridge-url', s.bridgeUrl);
    t('s-bridge-secret', s.bridgeSecret);
    A.controllaCartella();
    Accesso.aggiornaPannello();
    A.renderPrintersSettingsList();
    A.updateSyncStatusUI();
    statiImpostazioni();
    esempio();
    spazio();
  }

  async function spazio() {
    const e = typeof Platform.getStorageEstimate === 'function' ? await Platform.getStorageEstimate() : null;
    $('settings-storage-quota').textContent = e && e.quota ? `${A.formatBytes(e.usage)} usati su ${A.formatBytes(e.quota)}.` : '';
  }

  // ---------------------------------------------------------------------------
  // Ricerca
  // ---------------------------------------------------------------------------
  const liscio = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, ' ');
  function voci() {
    return [...vista().querySelectorAll('[data-settings-panel] [data-cerca]')].filter((x) => {
      const nascosto = x.closest('.hidden');
      return !nascosto || nascosto.hasAttribute('data-settings-panel');
    }).map((x) => {
      const t = x.querySelector('.imp-testo > label, .imp-testo > strong');
      const nome = x.dataset.titolo || (t ? [...t.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim() : '');
      const pagina = x.closest('[data-settings-panel]').dataset.settingsPanel;
      return { x, nome, pagina, titolo: liscio(nome), resto: liscio(`${x.dataset.cerca} ${PAGINE[pagina]} ${x.querySelector('.imp-testo > p') ? x.querySelector('.imp-testo > p').textContent : ''}`) };
    });
  }
  /** Quanti errori ci sono tra quello che si è scritto e l'inizio di una parola (lettere in più, in meno, sbagliate, scambiate). */
  function errori(p, t) {
    let pp = null;
    let prima = Array.from({ length: t.length + 1 }, (_, j) => j);
    for (let i = 1; i <= p.length; i++) {
      const ora = [i];
      for (let j = 1; j <= t.length; j++) {
        ora[j] = Math.min(prima[j] + 1, ora[j - 1] + 1, prima[j - 1] + (p[i - 1] === t[j - 1] ? 0 : 1));
        if (pp && p[i - 1] === t[j - 2] && p[i - 2] === t[j - 1]) ora[j] = Math.min(ora[j], pp[j - 2] + 1);
      }
      pp = prima;
      prima = ora;
    }
    return Math.min(...prima);
  }
  function somiglia(testo, p) {
    const max = p.length >= 8 ? 2 : p.length >= 4 ? 1 : 0;
    return max > 0 && testo.split(/[^a-z0-9]+/).some((t) => t.length >= p.length - max && t.length > 2 && errori(p, t) <= max);
  }
  function trova(q) {
    const parole = liscio(q).split(/\s+/).filter(Boolean);
    if (!parole.length) return [];
    const inizia = (t, p) => t.startsWith(p) || t.includes(' ' + p);
    const cerca = (conErrori) => voci().map((v) => {
      let punti = 0;
      for (const p of parole) {
        if (inizia(v.titolo, p)) punti += 3;
        else if (inizia(v.resto, p)) punti += 1;
        else if (p.length > 3 && (v.titolo.includes(p) || v.resto.includes(p))) punti += 0.5;
        else if (conErrori && somiglia(v.titolo, p)) punti += 0.4;
        else if (conErrori && somiglia(v.resto, p)) punti += 0.2;
        else return null;
      }
      return { ...v, punti, forse: conErrori };
    }).filter(Boolean).sort((a, b) => b.punti - a.punti).slice(0, 12);
    const esatte = cerca(false);
    return esatte.length ? esatte : cerca(true);
  }
  function mostraRicerca(q) {
    const si = !!q.trim();
    const box = $('imp-risultati');
    vista().classList.toggle('in-ricerca', si);
    box.classList.toggle('hidden', !si);
    if (!si) { box.replaceChildren(); return; }
    const l = trova(q);
    const testa = el('header', 'imp-testata');
    testa.append(el('h2', '', l.length ? (l[0].forse ? 'Forse cercavi' : l.length === 1 ? 'Una voce' : `${l.length} voci`) : 'Nessuna voce'));
    if (!l.length) testa.append(el('p', '', `Niente con "${q.trim()}". Prova con una parola sola, come "orario" o "password".`));
    const carta = el('section', 'imp-carta imp-trovate');
    l.forEach((v) => {
      const b = el('button', 'imp-trovata');
      b.type = 'button';
      b.append(el('strong', '', v.nome), el('small', '', PAGINE[v.pagina]));
      b.addEventListener('click', () => { A.svuotaRicerca(); vaiImpostazione(v.x); });
      carta.append(b);
    });
    box.replaceChildren(testa, ...(l.length ? [carta] : []));
  }

  // ---------------------------------------------------------------------------
  function eventiSchedeImpostazioni() {
    vista().addEventListener('click', (e) => {
      const b = e.target.closest('[data-settings-tab], [data-vai]');
      if (b) switchSettingsTab(b.dataset.settingsTab || b.dataset.vai);
    });
    $('imp-pagine').addEventListener('change', (e) => {
      const id = e.target.id;
      if (id === 's-work-from' || id === 's-work-to') giornoDopo();
      if (CAMPI[id]) salvaCampo(id).catch((err) => { window.PVRegistro.scrivi('Impostazioni', err); segnaErrore(e.target, 'Non salvato: riprova.'); });
      else if (ALTRI.includes(id)) segnaSalvato(e.target);
    });
    $('imp-pagine').addEventListener('input', (e) => {
      if (e.target.getAttribute('aria-invalid')) segnaErrore(e.target, '');
      if (['s-default-rate', 's-energy-rate', 's-printer-watts', 's-printer-wear'].includes(e.target.id)) esempio();
    });
    $('imp-cerca').addEventListener('input', () => mostraRicerca($('imp-cerca').value));
    $('imp-pagine').parentElement.addEventListener('keydown', (e) => {
      if (e.target.id === 'imp-cerca' && e.key === 'Enter') { const b = $('imp-risultati').querySelector('.imp-trovata'); if (b) { e.target.blur(); b.click(); } }
    });
    $('btn-script-nuovo').addEventListener('click', () => $('btn-copy-apps-script').click());
    stretto.addEventListener('change', () => { if (state.activeView === 'settings') switchSettingsTab(state.activeSettingsTab); });
    window.addEventListener('pagehide', () => {
      const x = document.activeElement;
      if (x && CAMPI[x.id] && messi.has(x.id) && valore(x) !== messi.get(x.id)) segnaAMeta(x.id);
      salvaAperto();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) salvaAperto(); });
    ['online', 'offline'].forEach((ev) => window.addEventListener(ev, () => statiImpostazioni()));
  }

  // Per gli altri file
  Object.assign(A, {
    cercaImpostazioni: mostraRicerca, eventiSchedeImpostazioni, lasciaImpostazioni, paginaAperta, populateSettingsForm, riprendiVoci, scritteDaSalvare, segnaSalvato, statiImpostazioni, switchSettingsTab, titoloImpostazioni, vaiImpostazione, versioneDelloScript
  });
})();
