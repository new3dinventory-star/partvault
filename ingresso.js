/*
 * PartVault Studio — la porta d'ingresso (v11.7)
 *
 * L'app è privata: la usano il titolare e chi decide lui. Un dispositivo vuoto entra solo nel suo archivio, con il codice
 * di un dispositivo già dentro o, se sul sito c'è team_config.js, con la sola password del team. Cominciare un archivio
 * nuovo si può soltanto se team_config.js dice { prima: true }: lo può scrivere solo chi ha in mano il sito.
 * Qui c'è anche l'altra metà: mostrare il codice a chi deve entrare.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const { $, closeModal, openModal, showToast, state } = A;
  const Accesso = window.PVAccesso;
  const S = () => state.settings;

  const vuoto = () => !state.parts.length && !(state.printQueue || []).length && !(state.filaments || []).length;
  const colDito = () => window.matchMedia('(pointer: coarse)').matches && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  const delSito = () => (typeof TEAM_CONFIG !== 'undefined' && TEAM_CONFIG) || {};
  const primoAvvio = () => delSito().prima === true;
  // Chi ha già dei dati qui, o il PIN di prima, è di casa: gli manca solo la password
  const diCasa = () => primoAvvio() || !vuoto() || Accesso.conPin();

  // ---------------------------------------------------------------- la scelta
  let colCodice = false; // dalla password del team si è chiesto di usare un codice
  function testi(quale) {
    let tolti = false;
    try { tolti = !!sessionStorage.getItem('pv_dati_tolti'); } catch { /* memoria non disponibile */ }
    if (quale === 'entra') {
      const come = colDito() ? 'Inquadra il codice da un dispositivo già autorizzato.' : 'Incolla il link o il codice di un dispositivo già autorizzato.';
      if (tolti) return ['Dispositivo scollegato', 'Questo dispositivo è stato scollegato dal team e i dati sono stati tolti da qui. Per rientrare servono un codice e la password del team.'];
      return diCasa() || colCodice ? ['Entra nel tuo archivio', come] : ['App privata', 'Per entrare serve il codice di un dispositivo già autorizzato.'];
    }
    if (Accesso.conPin()) return ['Crea la password', 'Il PIN non basta più. Scegli una password, oppure entra con quella del team.'];
    return vuoto() ? ['Benvenuto in PartVault', 'Su questo dispositivo non c\'è ancora niente.'] : ['Manca la password', 'PartVault si apre solo con una password. Da adesso vale anche qui.'];
  }

  function passo(quale) {
    $('porta-scelta').classList.toggle('hidden', quale !== 'scelta');
    $('porta-entra').classList.toggle('hidden', quale !== 'entra');
    const [titolo, testo] = testi(quale);
    $('lock-title').textContent = titolo;
    $('lock-subtitle').textContent = testo;
    errore('');
    spegni();
    $('porta-indietro').classList.toggle('hidden', !diCasa() && !colCodice); // da solo un dispositivo vuoto non ha altro da scegliere
    $('porta-inquadra').classList.toggle('hidden', !colDito());
    $('porta-vai').classList.toggle('btn-primary', !colDito());
    $('porta-codice').placeholder = colDito() ? 'Oppure incolla il link o il codice' : 'Link o codice';
    if (quale === 'entra') { $('porta-codice').value = ''; if (!colDito()) setTimeout(() => $('porta-codice').focus(), 40); }
  }
  const indietro = () => { if (flusso || (!diCasa() && !colCodice)) passo('entra'); else if (colCodice) Accesso.mostra('avvio'); else passo('scelta'); };
  const errore = (t) => { $('porta-errore').textContent = t; };

  /** La chiama accesso.js quando apre la schermata. Chi è già collegato a Drive deve solo creare la password. */
  function disegnaPorta(conCodice = false) {
    colCodice = conCodice;
    const ho = vuoto();
    $('porta-ho').classList.toggle('btn-primary', ho);
    $('porta-nuovo').classList.toggle('btn-primary', !ho);
    $('porta-nuovo').querySelector('strong').textContent = ho ? 'Comincio da zero' : 'Crea la password';
    $('porta-nuovo').querySelector('small').textContent = ho ? 'Crei la password e sei dentro' : 'Protegge quello che c\'è già su questo dispositivo';
    $('porta-ho').querySelector('strong').textContent = ho ? 'Ho già un archivio' : 'Entro con il mio team';
    passo(conCodice || !diCasa() ? 'entra' : 'scelta');
    if (DriveSync.hasBridgeConfigured(S())) { Accesso.apriFinestra('crea'); return; }
    let link = '';
    try { link = sessionStorage.getItem('pv_pending_invite') || ''; sessionStorage.removeItem('pv_pending_invite'); } catch { /* memoria non disponibile */ }
    if (link) { passo('entra'); usa(link); }
  }

  let occupato = false;
  async function usa(testo) {
    if (occupato) return;
    const t = String(testo || '').trim();
    if (!t) { errore('Incolla il link o il codice.'); return; }
    occupato = true;
    errore('');
    try {
      await A.usaInvito(t);
      spegni();
      if (!Accesso.inSospeso()) Accesso.mostra('porta'); // codice con la chiave dentro (script vecchi): resta da creare la password
    } catch (err) { errore(err.message); } finally { occupato = false; }
  }

  // ---------------------------------------------------------------- la fotocamera
  let flusso = null;
  let giro = 0;
  const vedi = (si) => { $('porta-indietro').classList.toggle('hidden', !si && !diCasa() && !colCodice); document.querySelector('.lock-card').classList.toggle('con-occhio', si); };
  function spegni() {
    giro++;
    if (flusso) flusso.getTracks().forEach((t) => t.stop());
    flusso = null;
    $('porta-video').srcObject = null;
    $('porta-occhio').classList.add('hidden');
    vedi(false);
  }
  async function inquadra() {
    spegni();
    const mio = giro;
    errore('');
    let leggi = null;
    try {
      if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
        const d = new window.BarcodeDetector({ formats: ['qr_code'] });
        leggi = async (v) => ((await d.detect(v))[0] || {}).rawValue;
      }
    } catch { /* si usa il lettore dell'app */ }
    if (!leggi) {
      await window.PVLazy.load(['qr_decoder.js']).catch(() => {});
      if (!window.QRCodeDecoder) { errore('Qui il codice non si legge. Incolla il link.'); return; }
      const c = document.createElement('canvas');
      c.width = c.height = 420;
      const x = c.getContext('2d', { willReadFrequently: true });
      leggi = async (v) => {
        const lato = Math.min(v.videoWidth, v.videoHeight);
        x.drawImage(v, (v.videoWidth - lato) / 2, (v.videoHeight - lato) / 2, lato, lato, 0, 0, 420, 420);
        return window.QRCodeDecoder.decode(x.getImageData(0, 0, 420, 420).data, 420, 420);
      };
    }
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }); } catch {
      if (mio === giro) errore('Manca il permesso per la fotocamera. Consentilo, oppure incolla il link.');
      return;
    }
    if (mio !== giro) { s.getTracks().forEach((t) => t.stop()); return; }
    flusso = s;
    const v = $('porta-video');
    v.srcObject = s;
    $('porta-occhio').classList.remove('hidden');
    vedi(true);
    await v.play().catch(() => {});
    while (mio === giro) {
      const t = v.readyState >= 2 && v.videoWidth ? await leggi(v).catch(() => '') : '';
      if (mio !== giro) return;
      if (t) {
        if (/PVTEAM-/.test(t)) { usa(t); return; }
        errore('Questo non è il codice di PartVault. È in Impostazioni → Accesso → Aggiungi un dispositivo.');
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  // ---------------------------------------------------------------- far entrare un altro dispositivo
  let codice = '';
  let link = '';
  function aggiungi() {
    if (!DriveSync.hasBridgeConfigured(S())) { showToast('Prima collega Google Drive: gli altri dispositivi entrano da lì.', 'info', { label: 'Apri', onClick: () => A.switchSettingsTab('drive') }); return; }
    if (!S().teamPwdAt) { showToast('Prima crea la password del team: è quella che si scrive sul dispositivo nuovo.', 'info'); return; }
    codice = DriveSync.codiceBreve(S());
    const sito = A.sito();
    link = sito ? `${sito}#invite=${codice}` : '';
    const intero = link || codice;
    const entra = new TextEncoder().encode(intero).length <= QRCodeGen.MASSIMO;
    $('disp-qr').replaceChildren(...(entra ? [QRCodeGen.createSvgElement(intero, 260)] : []));
    $('disp-qr').classList.toggle('hidden', !entra);
    $('btn-disp-link').classList.toggle('hidden', !link);
    openModal('disp-modal');
  }
  const copia = (cosa, detto) => async () => {
    try { await navigator.clipboard.writeText(cosa()); showToast(detto, 'success'); } catch { showToast('Il browser non lascia copiare: inquadra il codice.', 'error'); }
  };

  // ---------------------------------------------------------------- il sito è chiuso sul team?
  /** Con team_config.js sul sito si entra solo in quell'archivio e solo con la sua password. */
  function sito() {
    const c = delSito();
    const nelSito = !Platform.isExtension && !(window.__TAURI__ || window.__TAURI_INTERNALS__) && /^https?:$/.test(location.protocol);
    const suo = c.enabled === true && DriveSync.parseFolderId(c.driveFolderUrl) === DriveSync.parseFolderId(S().driveFolderUrl);
    return { nelSito, suo, giusto: suo && c.bridgeUrl === (S().bridgeUrl || '').trim() };
  }
  /** Da dire al Titolare finché non lo sistema: lo può fare solo lui, caricando il file. */
  function sitoAperto() {
    const s = sito();
    return s.nelSito && !s.giusto && !!S().teamPwdAt && A.titolare() && !/^(localhost|127\.|\[::1\])/.test(location.hostname);
  }
  function statoSito() {
    const { nelSito, suo, giusto } = sito();
    $('sito-stato').textContent = !nelSito ? 'Caricando questo file sul sito, da lì si entra solo nel tuo archivio e solo con la password del team.'
      : giusto ? 'Il sito è chiuso sul tuo archivio: si entra solo con la password del team, anche da un telefono nuovo o dopo aver pulito il browser.'
        : suo ? 'Il sito ha ancora l\'indirizzo dello script di prima. Scarica il file nuovo e caricalo al posto del vecchio.'
          : 'Il sito non sa ancora di chi è. Scarica questo file e caricalo accanto a index.html, una volta sola: da lì si entrerà solo nel tuo archivio e solo con la password del team.';
    $('sito-stato').classList.toggle('acc-manca', nelSito && !giusto && !!S().teamPwdAt);
  }

  function eventiIngresso() {
    $('porta-ho').addEventListener('click', () => passo('entra'));
    $('porta-nuovo').addEventListener('click', () => Accesso.apriFinestra('crea'));
    window.addEventListener('keydown', (e) => { // con la schermata di accesso aperta le scorciatoie dell'app sono ferme
      if (e.key !== 'Escape' || $('lock-porta').classList.contains('hidden') || $('lock-screen').classList.contains('hidden')) return;
      if (!$('pwd-modal').classList.contains('hidden')) Accesso.chiudiFinestra(); else indietro();
    });
    $('porta-indietro').addEventListener('click', indietro);
    $('lock-codice').addEventListener('click', () => Accesso.mostra('codice'));
    $('porta-inquadra').addEventListener('click', inquadra);
    $('porta-entra').addEventListener('submit', (e) => { e.preventDefault(); usa($('porta-codice').value); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) spegni(); });
    $('btn-aggiungi-dispositivo').addEventListener('click', aggiungi);
    $('btn-disp-link').addEventListener('click', copia(() => link, 'Link copiato. Mandalo, e la password a parte.'));
    $('btn-disp-codice').addEventListener('click', copia(() => codice, 'Codice copiato. Mandalo, e la password a parte.'));
  }

  // Per gli altri file
  Object.assign(A, { disegnaPorta, eventiIngresso, sitoAperto, spegniPorta: spegni, statoSito });
  window.PVSito = { aperto: sitoAperto };
})();
