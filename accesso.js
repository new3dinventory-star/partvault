/*
 * PartVault Studio — accesso (v9.8.0)
 * Password, ogni quanto chiederla, blocco schermo, dispositivi collegati al team.
 *
 * Dove sta cosa:
 *  - su questo dispositivo: solo un'impronta della password (PBKDF2, valore casuale diverso per ogni
 *    dispositivo), che serve a sbloccare anche senza rete;
 *  - sullo script Google: l'impronta della password del team, mai nel catalogo su Drive;
 *  - ogni dispositivo ha una chiave sua per parlare con lo script, che si può togliere da sola.
 *
 * Il blocco schermo tiene lontano chi prende in mano il telefono: non cifra i dati sul dispositivo.
 */
window.PVAccesso = (() => {
  'use strict';
  const A = (window.PVInterno = window.PVInterno || {}); // funzioni di app.js, pronte dopo l'avvio
  const $ = (id) => document.getElementById(id);
  const S = () => A.state.settings;

  // ---------------------------------------------------------------------------
  // Impronta della password
  // ---------------------------------------------------------------------------
  const PASSAGGI = 600000;
  const PIN_1234 = '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4';
  const inHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const daHex = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
  // La stessa password scritta da tastiere diverse (accenti, spazio aggiunto dal telefono) è la stessa.
  const pulita = (t) => String(t || '').normalize('NFKC').trim();

  // SHA-256 in JavaScript, solo dove il browser non offre crypto.subtle (es. http in rete locale).
  const K = (() => {
    const k = [];
    for (let n = 2; k.length < 64; n++) {
      let primo = true;
      for (let d = 2; d * d <= n; d++) if (n % d === 0) { primo = false; break; }
      if (primo) k.push(((Math.cbrt(n) % 1) * 4294967296) | 0);
    }
    return new Int32Array(k);
  })();
  const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Int32Array(64);
  function comprimi(h, m) {
    for (let i = 0; i < 16; i++) W[i] = m[i];
    for (let i = 16; i < 64; i++) {
      const x = W[i - 15];
      const y = W[i - 2];
      W[i] = (W[i - 16] + W[i - 7] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, z] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (z + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      z = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + z) | 0;
  }
  function parole(byte, prefisso) { // messaggio + chiusura SHA-256; prefisso = byte già passati
    const len = byte.length;
    const m = new Uint8Array(((len + 72) >> 6) << 6);
    m.set(byte);
    m[len] = 0x80;
    const v = new DataView(m.buffer);
    v.setUint32(m.length - 4, (len + prefisso) * 8);
    const out = [];
    for (let i = 0; i < m.length; i += 64) { const b = new Int32Array(16); for (let j = 0; j < 16; j++) b[j] = v.getInt32(i + j * 4); out.push(b); }
    return out;
  }
  async function pbkdf2Js(chiave, sale, giri) {
    let k = chiave;
    if (k.length > 64) k = daHex(await Platform.sha256(new TextDecoder().decode(k)));
    const stato = (x) => { const b = new Uint8Array(64).fill(x); k.forEach((c, i) => { b[i] ^= c; }); const h = Int32Array.from(H0); comprimi(h, new Int32Array(16).map((_, i) => new DataView(b.buffer).getInt32(i * 4))); return h; };
    const dentro = stato(0x36);
    const fuori = stato(0x5c);
    const blocco = new Int32Array(16);
    blocco[8] = 0x80000000 | 0;
    blocco[15] = 96 * 8;
    const primo = new Uint8Array(sale.length + 4);
    primo.set(sale);
    primo[primo.length - 1] = 1;
    let h = Int32Array.from(dentro);
    parole(primo, 64).forEach((m) => comprimi(h, m));
    blocco.set(h);
    let u = Int32Array.from(fuori);
    comprimi(u, blocco);
    const t = Int32Array.from(u);
    for (let i = 1; i < giri; i++) {
      h = Int32Array.from(dentro); blocco.set(u); comprimi(h, blocco);
      u = Int32Array.from(fuori); blocco.set(h); comprimi(u, blocco);
      for (let j = 0; j < 8; j++) t[j] ^= u[j];
      if (i % 20000 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    const out = new DataView(new ArrayBuffer(32));
    t.forEach((x, i) => out.setInt32(i * 4, x));
    return inHex(new Uint8Array(out.buffer));
  }

  async function pbkdf2(password, sale, giri = PASSAGGI) {
    const chiave = new TextEncoder().encode(pulita(password));
    if (window.crypto && crypto.subtle && crypto.subtle.importKey) {
      const k = await crypto.subtle.importKey('raw', chiave, 'PBKDF2', false, ['deriveBits']);
      return inHex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sale, iterations: giri }, k, 256)));
    }
    return pbkdf2Js(chiave, sale, giri);
  }

  async function creaImpronta(password) {
    const sale = crypto.getRandomValues(new Uint8Array(16));
    return { v: 1, sale: inHex(sale), giri: PASSAGGI, hash: await pbkdf2(password, sale), id: inHex(crypto.getRandomValues(new Uint8Array(6))), dal: new Date().toISOString() };
  }
  // Chiave che si manda allo script Google al posto della password.
  const chiaveTeam = (password, cartella) => pbkdf2(password, new TextEncoder().encode('partvault-team:' + cartella));

  const COMUNI = ['password', 'password1', 'passw0rd', 'qwertyui', 'qwertyuiop', 'qwerty123', 'partvault', 'partvault1', 'officina', 'officina1', 'benvenuto', 'ciaociao', 'abcdefgh', 'abc12345'];
  function difetto(password) {
    const p = pulita(password);
    if (p.length < 8) return 'Servono almeno 8 caratteri.';
    if (/^\d+$/.test(p)) return 'Solo numeri si indovina troppo in fretta: aggiungi delle lettere.';
    if (new Set(p.toLowerCase()).size < 4 || COMUNI.includes(p.toLowerCase())) return 'È una password troppo comune: scegline un\'altra.';
    return '';
  }
  function robustezza(password) { // 0-3, per la barra
    const p = pulita(password);
    if (!p || difetto(p)) return p ? 1 : 0;
    const tipi = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
    return p.length >= 14 || (p.length >= 11 && tipi >= 3) ? 3 : 2;
  }

  // ---------------------------------------------------------------------------
  // Stato
  // ---------------------------------------------------------------------------
  // Protetto anche chi era collegato da prima che il team avesse una password
  const protetto = () => !!(S().pwd || S().pinHash) || passwordCambiata();
  const conPin = () => !S().pwd && !!S().pinHash;
  const collegabile = () => (S().syncEngine || 'bridge') === 'bridge' && !!(S().bridgeUrl || '').trim() && !!DriveSync.parseFolderId(S().driveFolderUrl);
  // Configurato con team_config.js, con un invito o scollegato da un collega: manca la chiave.
  const inSospeso = () => collegabile() && !(S().bridgeSecret || '').trim();
  // Un collega ha cambiato la password del team dopo l'ultimo accesso fatto qui.
  const passwordCambiata = () => collegabile() && !!S().teamPwdRemoto && S().teamPwdRemoto !== S().teamPwdAt;
  // Quella che conosce questo dispositivo non basta più: password cambiata, SECRET_KEY cambiata o script nuovo.
  const daRinnovare = () => passwordCambiata() || (collegabile() && !!(S().chiaveRifiutata || S().scriptNuovo));
  const motivo = () => (S().scriptNuovo ? 'Il team usa uno script Google nuovo: scrivi la password del team e questo dispositivo passa a quello.'
    : S().teamPwdAt && passwordCambiata() ? 'La password del team è cambiata: scrivi quella nuova.'
      : passwordCambiata() ? 'Il team ha una password: scrivila per continuare su questo dispositivo.'
        : 'Lo script Google ha una chiave nuova: scrivi la password del team per ricollegare questo dispositivo.');
  const improntaAttuale = () => (S().pwd ? S().pwd.id : S().pinHash || '');

  // Impostazioni delle versioni con il PIN
  function adatta(settings, salvate) {
    if (settings.chiediPassword === undefined) {
      const prima = salvate || {};
      settings.chiediPassword = Number(prima.autoLockMinutes) > 0 ? Number(prima.autoLockMinutes) : prima.lockOnStartup === false ? -1 : 480;
    }
    delete settings.lockOnStartup;
    delete settings.autoLockMinutes;
    if (settings.pinHash === PIN_1234) settings.pinHash = ''; // il PIN di fabbrica lo conoscevano tutti
  }

  // Dal catalogo su Drive: c'è una password del team? Da quando?
  function daCatalogo(sec) {
    if (!sec || typeof sec !== 'object') return false;
    if (sec.v === 2) {
      if (!sec.passwordAt || S().teamPwdRemoto === sec.passwordAt) return false;
      S().teamPwdRemoto = String(sec.passwordAt);
      rinnova();
      return true;
    }
    // Vecchio PIN condiviso, finché non si crea una password
    if (S().pwd || !sec.pinHash || sec.pinHash === PIN_1234) return false;
    const loro = Date.parse(sec.updatedAt || 0) || 0;
    const mio = Date.parse(S().pinUpdatedAt || 0) || 0;
    if (!(loro > mio || (mio === 0 && sec.pinHash !== S().pinHash))) return false;
    S().pinHash = String(sec.pinHash);
    S().pinUpdatedAt = sec.updatedAt || new Date().toISOString();
    return true;
  }

  // Lo script ha detto da quando vale la password del team. Se è cambiata: chi ha appena aperto l'app la scrive
  // subito, chi sta lavorando alla prima pausa di qualche minuto o alla prossima apertura.
  let entratoAlle = 0;
  let dettoAlle = 0;
  async function passwordDelTeam(at) {
    if (!at || !collegabile() || S().teamPwdRemoto === String(at)) return;
    S().teamPwdRemoto = String(at);
    await A.saveSettings();
    rinnova();
  }
  function rinnova() {
    if (!daRinnovare() || !pronto) return;
    if (chiuso()) {
      if (scopo === 'porta') { A.closeModal('pwd-modal'); mostra('avvio'); } // la password c'è già: si scrive quella
      else if (scopo === 'avvio' || scopo === 'cliente') scritte();
      return;
    }
    if (A.state.clientMode) return;
    if (Date.now() - entratoAlle < 60000 && !A.state.editorDirty) mostra('avvio');
    else if (Date.now() - dettoAlle > 600000) { dettoAlle = Date.now(); A.showToast(`${motivo()} Te la chiedo alla prima pausa.`, 'info'); }
  }

  // ---------------------------------------------------------------------------
  // Ogni quanto chiederla. Si conta da quando si è smesso di usare l'app, quindi non interrompe
  // mai chi sta lavorando. Vale per questo dispositivo: un telefono al banco e il PC di casa
  // possono avere tempi diversi.
  // ---------------------------------------------------------------------------
  const CHIAVE = 'pv_accesso_v1';
  const SESSIONE = 'pv_accesso_aperto';
  const PAUSA = 3 * 60000; // dopo quanto si chiede la password nuova a chi stava lavorando
  let ultimoUso = Date.now();
  let scritto = 0;

  const leggi = () => { try { return JSON.parse(localStorage.getItem(CHIAVE) || 'null'); } catch { return null; } };
  const scrivi = (o) => { try { localStorage.setItem(CHIAVE, JSON.stringify(o)); } catch { /* memoria non disponibile: si richiede all'apertura */ } };
  const apri = () => {
    ultimoUso = scritto = entratoAlle = Date.now();
    scrivi({ t: ultimoUso });
    try { sessionStorage.setItem(SESSIONE, '1'); } catch { /* come sopra */ }
  };
  const chiudi = () => scrivi({ bloccato: 1 });
  const minuti = () => Number(S().chiediPassword);

  function usato() {
    ultimoUso = Date.now();
    if (ultimoUso - scritto > 10000 && !chiuso() && !A.state.clientMode) { scritto = ultimoUso; scrivi({ t: ultimoUso }); }
  }
  function scaduto() {
    if (!protetto()) return false;
    const r = leggi();
    if (r && r.bloccato) return true;
    // Vale anche con "Mai". Senza rete però chi non ne ha mai scritta una non avrebbe modo di entrare
    if (daRinnovare() && (S().pwd || S().pinHash || navigator.onLine)) return true;
    if (minuti() < 0) return false;
    if (!r || !r.t) return true;
    if (minuti() === 0) { try { return sessionStorage.getItem(SESSIONE) !== '1'; } catch { return true; } }
    return Date.now() - r.t > minuti() * 60000 || r.t > Date.now() + 60000;
  }
  function controlla() {
    if (!A.state || A.state.clientMode || !pronto || chiuso()) return;
    if (daRinnovare()) { if (Date.now() - ultimoUso > PAUSA && scaduto()) mostra('avvio'); return; }
    if (minuti() > 0 && scaduto()) mostra('avvio');
  }

  // ---------------------------------------------------------------------------
  // Schermata di accesso
  // ---------------------------------------------------------------------------
  let scopo = 'avvio';
  let occupato = false;
  let annulla = null;
  let pronto = false;
  const chiuso = () => !$('lock-screen').classList.contains('hidden');
  const conMouse = () => window.matchMedia('(pointer: fine)').matches;

  const TESTI = {
    avvio: ['Accesso protetto', 'Scrivi la password per aprire l\'archivio.'],
    cliente: ['Esci dalla Vista Cliente', 'Scrivi la password per tornare all\'officina.'],
    collega: ['Collega questo dispositivo', 'Scrivi la password del team: i dati arrivano da soli.'],
    scollegato: ['Dispositivo scollegato', 'Qualcuno del team ha tolto l\'accesso a questo dispositivo. Per rientrare serve la password del team.'],
    recupero: ['Password dimenticata', ''],
    porta: ['', ''] // nessuna password: la disegna ingresso.js
  };

  // Un telefono rimasto al PIN deve sapere dallo script se il team ha una password, prima di dire cosa scrivere
  let chiedendo = false;
  function scritte() {
    let [titolo, testo] = TESTI[scopo];
    if (scopo === 'collega' && S().companyName && S().companyName !== 'PartVault Studio') titolo = S().companyName;
    let col = 'Password';
    if (scopo === 'avvio' || scopo === 'cliente') {
      if (daRinnovare()) testo = motivo();
      else if (conPin() && chiedendo) testo = 'Controllo la password del team…';
      else if (conPin()) {
        col = 'PIN';
        testo = collegabile() ? 'Scrivi il PIN di prima: poi lo sostituisci con una password.' : 'Questo dispositivo ha ancora il PIN di prima e non è collegato al team. Scrivilo un\'ultima volta: poi entri con la password.';
      }
    }
    if (scopo === 'recupero') col = 'Codice';
    $('lock-title').textContent = titolo;
    $('lock-subtitle').textContent = testo;
    $('lock-pwd-input').placeholder = col;
    $('lock-pwd-input').setAttribute('aria-label', col);
  }

  function mostra(perche = 'avvio', { suAnnulla = null } = {}) {
    const conCodice = perche === 'codice'; // il sito sa di che team è, ma si vuole entrare con un codice più nuovo
    scopo = conCodice ? 'porta' : perche !== 'recupero' && perche !== 'scollegato' && inSospeso() ? 'collega' : perche;
    annulla = suAnnulla;
    if (scopo !== 'recupero') chiudi();
    chiedendo = (scopo === 'avvio' || scopo === 'cliente') && conPin() && collegabile() && navigator.onLine;
    $('lock-error').textContent = '';
    const campo = $('lock-pwd-input');
    campo.value = '';
    campo.type = scopo === 'recupero' ? 'text' : 'password';
    campo.setAttribute('autocomplete', scopo === 'recupero' ? 'one-time-code' : 'current-password');
    $('lock-occhio').classList.toggle('hidden', scopo === 'recupero');
    scritte();
    $('lock-form').classList.toggle('hidden', scopo === 'porta');
    $('lock-porta').classList.toggle('hidden', scopo !== 'porta');
    $('lock-occhio').setAttribute('aria-pressed', 'false');
    $('lock-cancel-btn').classList.toggle('hidden', !(scopo === 'cliente' || scopo === 'recupero' || annulla));
    $('lock-dimenticata').classList.toggle('hidden', scopo === 'recupero');
    $('lock-screen').classList.remove('hidden');
    document.dispatchEvent(new CustomEvent('pv:bloccato')); // chi tiene accesa la fotocamera la spegne
    A.setExtensionSessionUnlocked(false);
    A.mostraRecupero(scopo === 'recupero');
    $('lock-codice').classList.toggle('hidden', scopo !== 'collega' || !!annulla);
    if (scopo === 'porta') { A.disegnaPorta(conCodice); return; }
    if (scopo === 'avvio' || scopo === 'cliente') {
      Promise.race([A.controllaCredenziali(true), new Promise((r) => setTimeout(r, 6000))]).then(() => { chiedendo = false; if (chiuso() && scopo !== 'porta') scritte(); });
    }
    if (conMouse()) setTimeout(() => { if (chiuso() && !$('lock-screen').contains(document.activeElement)) campo.focus(); }, 40);
  }

  function nascondi() {
    A.spegniPorta();
    $('lock-screen').classList.add('hidden');
    $('lock-pwd-input').value = '';
    $('lock-error').textContent = '';
  }

  // Sotto il blocco non si arriva neanche con la tastiera o un lettore di schermo: tutto quello che sta accanto
  // alla schermata della password diventa inerte, anche quello che nasce mentre è chiusa. Gli avvisi si nascondono,
  // perché possono contenere il nome di un cliente.
  function agganciaBlocco() {
    const fermati = new Set();
    const lucchetto = $('lock-screen');
    const ferma = (e) => { if (e !== lucchetto && !(scopo === 'porta' && e.id === 'pwd-modal') && e instanceof HTMLElement && !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(e.tagName) && !e.inert) { e.inert = true; fermati.add(e); } };
    const allinea = () => {
      if (chiuso()) { [...document.body.children].forEach(ferma); if (!lucchetto.contains(document.activeElement) && document.activeElement) document.activeElement.blur(); }
      else { fermati.forEach((e) => { e.inert = false; }); fermati.clear(); }
    };
    new MutationObserver(allinea).observe(lucchetto, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver((l) => { if (chiuso()) l.forEach((m) => m.addedNodes.forEach(ferma)); }).observe(document.body, { childList: true });
    allinea();
  }

  function errore(testo) {
    $('lock-error').textContent = testo;
    if (conMouse()) $('lock-pwd-input').select();
  }

  function attendi(si) {
    occupato = si;
    const b = $('lock-sblocca');
    b.disabled = si;
    b.textContent = si ? 'Controllo…' : 'Entra';
  }

  // Ogni 5 errori si aspetta, sempre di più e anche ricaricando la pagina. Entrando, o dopo un giorno, si riparte.
  const ERRORI = 'pv_accesso_errori';
  const ATTESE = [30, 60, 300, 900, 3600];
  const durata = (s) => (s < 100 ? `${s} secondi` : s <= 3000 ? `${Math.ceil(s / 60)} minuti` : 'un\'ora');
  function pausa() {
    try {
      const e = JSON.parse(localStorage.getItem(ERRORI) || 'null');
      // Il tetto protegge da un orologio spostato indietro
      return e && e.fino > Date.now() ? Math.min(ATTESE[Math.min((e.giri || 1) - 1, ATTESE.length - 1)], Math.ceil((e.fino - Date.now()) / 1000)) : 0;
    } catch { return 0; }
  }
  function sbagliata() {
    try {
      let e = JSON.parse(localStorage.getItem(ERRORI) || 'null') || { n: 0 };
      if (e.dal && Date.now() - e.dal > 86400000) e = { n: 0 };
      e.n += 1;
      e.dal = Date.now();
      if (e.n >= 5) {
        e.giri = (e.giri || 0) + 1;
        e.n = 0;
        e.fino = Date.now() + ATTESE[Math.min(e.giri - 1, ATTESE.length - 1)] * 1000;
      }
      localStorage.setItem(ERRORI, JSON.stringify(e));
    } catch { /* memoria non disponibile */ }
  }

  async function giusta(testo) {
    if (S().pwd) return (await pbkdf2(testo, daHex(S().pwd.sale), S().pwd.giri)) === S().pwd.hash;
    if (S().pinHash) return (await Platform.sha256(String(testo).trim())) === S().pinHash;
    return false;
  }

  async function mettiPassword(testo) {
    const prima = improntaAttuale();
    S().pwd = await creaImpronta(testo);
    S().pinHash = '';
    S().pinUpdatedAt = '';
    // Chi ha appena scritto la password può continuare a usare l'impronta digitale
    try {
      const bio = JSON.parse(localStorage.getItem('pv_biometric_v1') || 'null');
      if (bio && prima && bio.pinHashAtBind === prima) { bio.pinHashAtBind = S().pwd.id; localStorage.setItem('pv_biometric_v1', JSON.stringify(bio)); }
    } catch { /* si riattiva a mano */ }
  }

  // Password del team: la controlla lo script Google, che dà a questo dispositivo una chiave sua.
  async function entraDalTeam(testo) {
    const nome = A.getDeviceLabel();
    let r;
    // Se il team è passato a uno script nuovo si entra da quello, e solo se riesce si cambia indirizzo
    const nuovo = S().scriptNuovo;
    const dove = nuovo ? Object.assign({}, S(), { bridgeUrl: nuovo.u, bridgeSecret: '' }) : S();
    try {
      r = await DriveSync.signIn(dove, await chiaveTeam(testo, DriveSync.parseFolderId(S().driveFolderUrl)), nome);
      if (nuovo) Object.assign(S(), { bridgeUrl: nuovo.u, scriptAt: nuovo.at, lastRemoteModifiedTime: '' });
      await mettiPassword(testo);
      S().teamPwdAt = S().teamPwdRemoto = String(r.passwordAt || '');
    } catch (err) {
      if (!err.senzaPassword) throw err;
      if (!S().pinHash && (S().pwd || S().teamPwdAt)) throw Object.assign(new Error('Questo script Google non ha ancora una password del team. Premi "Password dimenticata?" e scrivi la sua SECRET_KEY.'), { senzaPassword: true });
      // Il team usa ancora il PIN
      const pin = await Platform.sha256(String(testo).trim());
      r = await DriveSync.unlockWithPin(S(), pin, nome);
      S().pwd = null;
      S().pinHash = pin;
      S().pinUpdatedAt = r.pinUpdatedAt || new Date().toISOString();
      if (r.companyName) S().companyName = r.companyName;
    }
    S().bridgeSecret = String(r.secret).trim();
    S().chiaveRifiutata = false;
    S().scriptNuovo = null;
    await A.saveSettings();
    A.populateSettingsForm({ forza: true });
  }

  async function invia(e) {
    e.preventDefault();
    if (occupato) return;
    const testo = $('lock-pwd-input').value;
    if (!testo.trim()) return;
    const ferma = pausa();
    if (ferma) { errore(`Troppi errori. Riprova tra ${durata(ferma)}.`); return; }
    $('lock-error').textContent = '';
    attendi(true);
    try {
      if (scopo === 'recupero') { await A.entraConRecupero(testo.trim()); return; }
      const sospeso = inSospeso();
      // Intanto lo script dice se la password è ancora quella: si aspetta poco, senza rete vale quella di qui
      const [buona] = await Promise.all([sospeso ? false : giusta(testo), Promise.race([A.controllaCredenziali(), new Promise((r) => setTimeout(r, 5000))])]);
      const cambiata = daRinnovare();
      if (!cambiata && buona) { entrato(); perIlTeam(testo).catch((err) => window.PVRegistro.scrivi('Accesso', err)); return; }
      if (!collegabile()) { sbagliata(); errore(conPin() ? 'PIN errato.' : 'Password errata.'); return; }
      try {
        await entraDalTeam(testo);
        entrato({ messaggio: sospeso ? 'Dispositivo collegato. Sto ricevendo i dati…' : '', sync: sospeso });
      } catch (err) {
        if (err.network && !sospeso) {
          // Senza rete vale ancora la password conosciuta da questo dispositivo
          if (cambiata && buona) { entrato({ messaggio: 'Senza rete: per ora va bene la password di prima.' }); entratoAlle = 0; return; }
          if (!S().pwd && !S().pinHash) { errore('Serve internet per controllare la password del team.'); return; }
          sbagliata();
          errore('Password errata.');
          return;
        }
        // Lo script non ha una password del team: la porta di casa resta quella di questo dispositivo
        if (err.senzaPassword && buona) { entrato({ messaggio: 'Sei dentro, ma questo dispositivo non sincronizza: scrivi la SECRET_KEY nuova in Impostazioni → Google Drive.' }); return; }
        if (err.wrongPassword) sbagliata();
        errore(err.message || 'Accesso non riuscito.');
      }
    } catch (err) {
      errore((err && err.message) || 'Accesso non riuscito.');
    } finally {
      attendi(false);
    }
  }

  // Password creata prima di collegare Drive, o con uno script vecchio: gli altri dispositivi non la conoscono e chiedono
  // ancora il PIN, o niente. Appena la si scrive qui diventa quella di tutti (v11.7).
  async function perIlTeam(testo) {
    if (!S().pwd || S().teamPwdAt || !DriveSync.hasBridgeConfigured(S()) || !A.titolare() || !navigator.onLine) return;
    const info = await DriveSync.getBridgeInfo(S(), { force: true });
    if (!info.deviceKeys || info.teamPasswordSet) return;
    await assicuraChiave();
    const team = await DriveSync.setTeamPassword(S(), { newAuthKey: await chiaveTeam(testo, DriveSync.parseFolderId(S().driveFolderUrl)), authKey: '', reset: '', revokeOthers: false });
    S().teamPwdAt = S().teamPwdRemoto = String(team.passwordAt || '');
    await A.saveSettings();
    await A.markPendingSync();
    aggiornaPannello();
    A.showToast('Da adesso la password vale per tutti i dispositivi del team.', 'success');
  }
  const soloQui = () => !!S().pwd && !S().teamPwdAt && DriveSync.hasBridgeConfigured(S());

  function entrato({ messaggio = '', sync = false, invita = true } = {}) {
    try { localStorage.removeItem(ERRORI); } catch { /* memoria non disponibile */ }
    const cliente = scopo === 'cliente' || A.state.clientMode;
    nascondi();
    A.setExtensionSessionUnlocked(true);
    if (cliente) A.setClientMode(false);
    if (invita && conPin()) { mostra('porta'); return; }
    apri();
    A.broadcastDataChanged('unlock');
    A.scrubGlobalSearchAutofill();
    if (messaggio) A.showToast(messaggio, 'success');
    if (sync || (!cliente && S().autoSyncEnabled !== false && DriveSync.isConfigured(S()))) A.runDriveSyncFlow({ silent: !sync, checkMetaFirst: false });
    if (sync) A.setupAutoSyncScheduler();
    A.pvNotify();
    if (invita && !cliente && window.PVImpronta) setTimeout(() => window.PVImpronta.proponi(), 1500);
  }

  // Impronta digitale / Face ID: la verifica l'ha già fatta il dispositivo.
  function entraConImpronta() {
    if (!improntaValida()) return false;
    entrato({ invita: conPin() });
    return true;
  }
  const improntaValida = () => protetto() && !inSospeso() && !daRinnovare();

  // Passati da "Password dimenticata?" (recupero.js): si è dentro, manca solo la password nuova.
  let ripresa = {}; // { maestra } = SECRET_KEY appena scritta, { reset } = permesso di 20 minuti dallo script. Solo in memoria
  async function recuperaConChiave(chiave) {
    const prova = Object.assign({}, S(), { bridgeSecret: chiave });
    if (DriveSync.isDeviceKey(chiave)) throw new Error('Questa è la chiave di un dispositivo: serve la SECRET_KEY dello script.');
    const info = await DriveSync.getBridgeInfo(prova, { force: true }).catch((err) => { throw err.badSecret || /chiave segreta/i.test(err.message) ? Object.assign(new Error('Non è la SECRET_KEY dello script.'), { chiaveErrata: true }) : err; });
    await riprendi(info.deviceKeys ? (await DriveSync.registerDevice(prova, A.getDeviceLabel())).secret : chiave, { maestra: chiave });
  }
  async function riprendi(chiave, con) {
    ripresa = con;
    if (chiave) Object.assign(S(), { bridgeSecret: chiave, chiaveRifiutata: false });
    S().pwd = null;
    S().pinHash = '';
    S().teamPwdAt = ''; // se chiude senza crearne una nuova, questo dispositivo resta protetto da quella del team
    await A.saveSettings();
    entrato({ invita: false });
    entratoAlle = 0; // la password nuova la crea adesso: non richiederla
    apriFinestra('recupero');
  }

  // Entrare in Vista Cliente e uscirne
  function vistaCliente() { if (protetto()) chiudi(); }
  function esciDaCliente() {
    if (protetto()) mostra('cliente');
    else { A.setClientMode(false); A.showToast('Sei tornato all\'officina. Con una password i clienti non possono uscire da soli.', 'info', { label: 'Crea password', onClick: () => apriFinestra('crea') }); }
  }
  function blocca() {
    if (!protetto()) { apriFinestra('crea'); return; }
    mostra('avvio');
    A.broadcastDataChanged('lock');
  }

  // Applicato un invito: serve la password del team. "Annulla" rimette tutto com'era.
  function collega(prima) {
    mostra('collega', { suAnnulla: async () => {
      Object.assign(S(), prima);
      await A.saveSettings();
      A.populateSettingsForm({ forza: true });
      if (!protetto() || conPin()) { mostra('porta'); return; }
      apri();
      nascondi();
      A.setExtensionSessionUnlocked(true);
    } });
  }

  // Lo script non accetta più la chiave di prima (di solito: è stata cambiata la SECRET_KEY)
  function rientra() {
    const prima = Object.assign({}, S());
    S().bridgeSecret = '';
    collega(prima);
  }

  // "Scollega e cancella i dati": alla riapertura db.js svuota tutto prima ancora di aprire l'archivio
  function cancellaDispositivo() {
    try { localStorage.setItem('pv_da_cancellare', '1'); } catch { return false; }
    location.reload();
    return true;
  }

  async function scollegato(cancella = false) {
    if (cancella && cancellaDispositivo()) return;
    if (!S().bridgeSecret || scopo === 'scollegato' && chiuso()) return;
    S().bridgeSecret = '';
    S().teamPwdAt = '';
    await A.saveSettings();
    mostra('scollegato');
  }

  // ---------------------------------------------------------------------------
  // Finestra della password (Impostazioni)
  // ---------------------------------------------------------------------------
  const daPorta = () => chiuso() && scopo === 'porta';
  let modo = 'crea';
  let daScollegare = null;
  let nuovoRuolo = '';
  const FINESTRE = {
    crea: { titolo: 'Crea la password', ok: 'Crea password', nuova: 1, testo: 'Protegge l\'archivio e la Vista Cliente. Tre parole a caso funzionano bene, più sono meglio è.' },
    recupero: { titolo: 'Password nuova', ok: 'Salva password', nuova: 1, testo: 'Vale da subito per tutto il team.' },
    cambia: { titolo: 'Cambia la password', ok: 'Cambia password', attuale: 1, nuova: 1, testo: '' },
    attiva: { titolo: 'Usa la password con tutto il team', ok: 'Attiva per il team', attuale: 1, testo: 'Lo script Google non conosce ancora la password del team. Riscrivila: da ora vale per tutti i dispositivi.' },
    scollega: { titolo: 'Scollega', ok: 'Scollega', attuale: 1, testo: '' },
    ruolo: { titolo: 'Cambia ruolo', ok: 'Conferma', attuale: 1, testo: '' }
  };

  function apriFinestra(come, { ids = null, nome = '', ruolo = '' } = {}) {
    modo = come;
    nuovoRuolo = ruolo;
    daScollegare = ids;
    const f = FINESTRE[come];
    $('pwd-titolo').textContent = f.titolo;
    let testo = f.testo;
    if (come === 'crea' && conPin()) testo = 'Prende il posto del PIN. ' + testo;
    if (come === 'scollega') testo = (ids ? `${nome} non potrà più sincronizzare` : 'Gli altri dispositivi non potranno più sincronizzare') + ' finché qualcuno non scrive di nuovo la password.';
    if (come === 'ruolo') testo = ruolo === 'collaboratore'
      ? `${nome} potrà lavorare su progetti, ordini e magazzino, ma non eliminare progetti, cambiare le impostazioni comuni, la password o i dispositivi. Da adesso anche chi si collega con la password entra come Collaboratore.`
      : `${nome} potrà fare tutto, anche eliminare progetti e scollegare gli altri.`;
    $('pwd-testo').textContent = testo;
    $('pwd-testo').classList.toggle('hidden', !testo);
    $('pwd-attuale-box').classList.toggle('hidden', !f.attuale);
    $('pwd-nuova-box').classList.toggle('hidden', !f.nuova);
    $('pwd-attuale-et').textContent = come === 'cambia' ? 'Password attuale' : 'Password';
    $('pwd-altri-box').classList.toggle('hidden', !(come === 'cambia' && S().teamPwdAt));
    $('pwd-altri').checked = false;
    $('pwd-cancella-box').classList.toggle('hidden', come !== 'scollega');
    $('pwd-cancella').checked = true;
    ['pwd-attuale', 'pwd-nuova', 'pwd-ripeti'].forEach((id) => { $(id).value = ''; $(id).type = 'password'; });
    $('pwd-errore').textContent = '';
    $('pwd-salva').textContent = f.ok;
    // Dalla porta si torna alla scelta; chi è già collegato a Drive può solo crearla
    $('pwd-dopo').textContent = daPorta() ? 'Indietro' : 'Annulla';
    $('pwd-dopo').classList.toggle('hidden', daPorta() && DriveSync.hasBridgeConfigured(S()));
    barra();
    if (daPorta()) $('pwd-modal').inert = false;
    A.openModal('pwd-modal');
    if (conMouse()) setTimeout(() => { if (!$('pwd-modal').contains(document.activeElement)) $(f.attuale ? 'pwd-attuale' : 'pwd-nuova').focus(); }, 40); // se si sta già scrivendo, non si tocca
  }

  function barra() {
    const n = robustezza($('pwd-nuova').value);
    const el = $('pwd-forza');
    el.dataset.livello = String(n);
    el.querySelector('span').textContent = ['', difetto($('pwd-nuova').value) || 'Debole', 'Buona', 'Ottima'][n];
  }

  function chiudiFinestra() {
    if (daPorta() && DriveSync.hasBridgeConfigured(S())) return;
    if (modo === 'recupero') ripresa = {};
    A.closeModal('pwd-modal');
    if (!protetto() && !daPorta()) mostra('porta'); // senza password non si resta dentro
  }

  async function assicuraChiave() {
    if (DriveSync.isDeviceKey(S().bridgeSecret)) return;
    S().bridgeSecret = (await DriveSync.registerDevice(S(), A.getDeviceLabel())).secret;
    await A.saveSettings();
    if ($('s-bridge-secret')) $('s-bridge-secret').value = S().bridgeSecret;
  }

  async function salvaFinestra(e) {
    e.preventDefault();
    if (occupato) return;
    const f = FINESTRE[modo];
    const attuale = $('pwd-attuale').value;
    const nuova = f.nuova ? $('pwd-nuova').value : attuale;
    const err = (t, campo) => { $('pwd-errore').textContent = t; if (campo) $(campo).focus(); };
    err('');
    if (f.attuale && !attuale.trim()) return err('Scrivi la password.', 'pwd-attuale');
    if (f.nuova) {
      const d = difetto(nuova);
      if (d) return err(d, 'pwd-nuova');
      if (S().pinHash && (await Platform.sha256(pulita(nuova))) === S().pinHash) return err('È uguale al PIN di prima: scegline un\'altra.', 'pwd-nuova');
      if (pulita(nuova) !== pulita($('pwd-ripeti').value)) return err('Le due password non coincidono.', 'pwd-ripeti');
    }
    occupato = true;
    $('pwd-salva').disabled = true;
    $('pwd-salva').textContent = 'Un attimo…';
    try {
      if (modo === 'scollega') { await eseguiScollega(attuale); return; }
      if (modo === 'ruolo') { await eseguiRuolo(attuale); return; }
      if (f.attuale && !passwordCambiata() && S().pwd && !(await giusta(attuale))) { err('La password attuale non è giusta.', 'pwd-attuale'); return; }

      let team = null;
      let senzaRete = false;
      if (DriveSync.hasBridgeConfigured(S())) {
        let info = null;
        try {
          info = await DriveSync.getBridgeInfo(S(), { force: true }).catch(async (x) => {
            if (x.revoked || x.badSecret) throw x;
            await new Promise((r) => setTimeout(r, 900)); // un singhiozzo della rete non deve bastare
            return DriveSync.getBridgeInfo(S(), { force: true });
          });
        } catch (x) {
          if (x.revoked) { A.closeModal('pwd-modal'); return; }
          if (S().teamPwdAt || modo !== 'crea') { err('Google Drive non risponde: la password del team si cambia con la rete attiva.'); return; }
          senzaRete = true;
        }
        if (info && info.deviceKeys) {
          await assicuraChiave();
          const cartella = DriveSync.parseFolderId(S().driveFolderUrl);
          const conMaestra = modo === 'recupero' && ripresa.maestra;
          try {
            team = await DriveSync.setTeamPassword(conMaestra ? Object.assign({}, S(), { bridgeSecret: ripresa.maestra }) : S(), {
              reset: modo === 'recupero' ? ripresa.reset : '',
              newAuthKey: await chiaveTeam(nuova, cartella),
              authKey: attuale ? await chiaveTeam(attuale, cartella) : '',
              revokeOthers: modo === 'cambia' && $('pwd-altri').checked
            });
          } catch (x) {
            if (!x.wrongPassword) throw x;
            if (f.attuale) { err('La password attuale non è giusta.', 'pwd-attuale'); return; }
            // Il team ne ha già una: se è questa, va bene così
            try { await entraDalTeam(nuova); } catch (y) { err(y.wrongPassword ? 'Il team ha già una password: scrivi quella in tutti e due i campi.' : y.message, 'pwd-nuova'); return; }
            finito('Password del team riconosciuta.');
            return;
          }
        }
      }
      await mettiPassword(nuova);
      if (team) S().teamPwdAt = S().teamPwdRemoto = String(team.passwordAt || '');
      await A.saveSettings();
      if (team && ripresa.maestra) await DriveSync.signIn(S(), await chiaveTeam(nuova, DriveSync.parseFolderId(S().driveFolderUrl)), A.getDeviceLabel()).catch(() => {}); // anche questo dispositivo risulta allineato
      if (team) await A.markPendingSync();
      const altri = team && team.revoked ? ` ${team.revoked === 1 ? 'Un dispositivo scollegato' : team.revoked + ' dispositivi scollegati'}.` : '';
      finito(team ? `Password attiva per tutto il team.${altri}` : senzaRete ? 'Password attiva su questo dispositivo. Google Drive non rispondeva: per il team la attivi più tardi.' : DriveSync.hasBridgeConfigured(S()) ? 'Password attiva su questo dispositivo. Per usarla con tutto il team aggiorna lo script Google.' : 'Password attiva.');
      A.dopoPassword(modo, team, team ? await chiaveTeam(nuova, DriveSync.parseFolderId(S().driveFolderUrl)) : '');
    } catch (x) {
      err((x && x.message) || 'Non riuscito. Riprova.');
    } finally {
      occupato = false;
      $('pwd-salva').disabled = false;
      $('pwd-salva').textContent = f.ok;
    }
  }

  function finito(messaggio) {
    ripresa = {};
    A.closeModal('pwd-modal');
    if (daPorta()) {
      nascondi();
      A.setExtensionSessionUnlocked(true);
      try { sessionStorage.removeItem('pv_dati_tolti'); } catch { /* memoria non disponibile */ }
      if (S().autoSyncEnabled !== false && DriveSync.isConfigured(S())) A.runDriveSyncFlow({ silent: true, checkMetaFirst: false });
    }
    apri();
    aggiornaPannello();
    A.pvNotify();
    A.showToast(messaggio, 'success');
  }

  // ---------------------------------------------------------------------------
  // Impostazioni → Accesso
  // ---------------------------------------------------------------------------
  function aggiornaPannello() {
    if (!A.state || !$('acc-stato')) return;
    A.mostraStatoRecupero();
    A.statoSito();
    const s = S();
    A.statiImpostazioni();
    $('acc-stato').textContent = s.pwd
      ? (s.teamPwdAt ? 'Attiva per tutto il team' : 'Attiva su questo dispositivo') + `, dal ${new Date(s.teamPwdAt || s.pwd.dal).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}.`
      : conPin() ? 'Usi ancora il PIN: sostituiscilo con una password.' : 'Nessuna password: chiunque apra PartVault qui vede tutto.';
    if (soloQui()) $('acc-stato').textContent = 'Vale solo su questo dispositivo: gli altri non la conoscono. Attivala per tutto il team.';
    $('acc-stato').classList.toggle('acc-manca', soloQui());
    $('btn-password').textContent = soloQui() ? 'Attiva per il team' : s.pwd ? 'Cambia password' : 'Crea password';
    $('s-chiedi-password').value = String(minuti());
    $('s-chiedi-password').disabled = !protetto();
  }

  const quando = (iso) => {
    const g = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
    return !iso ? '' : g <= 0 ? 'oggi' : g === 1 ? 'ieri' : g < 31 ? `${g} giorni fa` : new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  let giro = 0;
  async function mostraDispositivi() {
    aggiornaPannello();
    const box = $('acc-dispositivi');
    if (!box) return;
    const mio = ++giro;
    const lista = $('acc-lista');
    const nota = $('acc-nota');
    if (!DriveSync.hasBridgeConfigured(S())) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    $('btn-scollega-altri').classList.add('hidden');
    nota.textContent = 'Carico l\'elenco…';
    try {
      const info = await DriveSync.getBridgeInfo(S());
      if (mio !== giro) return;
      if (!info.deviceKeys) {
        lista.replaceChildren();
        nota.textContent = `Per dare a ogni dispositivo una chiave sua, e poterla togliere, pubblica lo script Google v${info.requiredVersion} (Impostazioni → Google Drive).`;
        return;
      }
      const r = await DriveSync.listDevices(S());
      if (mio !== giro) return;
      const d = Array.isArray(r.devices) ? r.devices : [];
      let fuori = 0;
      lista.replaceChildren(...d.map((x) => {
        const li = document.createElement('li');
        const chi = document.createElement('span');
        const nome = document.createElement('strong');
        nome.textContent = x.name;
        const q = document.createElement('small');
        q.textContent = x.id === r.currentId ? 'Questo dispositivo' : `Ultimo uso ${quando(x.lastSeenAt)}`;
        chi.append(nome, q);
        const manca = x.daAllineare ? 'Deve ancora scrivere la password nuova'
          : x.via && x.via !== DriveSync.siglaScript(S().bridgeUrl) ? 'Usa ancora lo script di prima'
            : r.recupero && !x.app ? 'Non ancora aperto con la versione nuova' : '';
        if (manca) { const m = document.createElement('small'); m.className = 'acc-manca'; m.textContent = manca; chi.append(m); fuori++; }
        li.append(chi);
        if (r.ruoliAttivi || r.ruolo) {
          const sel = document.createElement('select');
          sel.className = 'form-control acc-ruolo';
          sel.setAttribute('aria-label', `Ruolo di ${x.name}`);
          for (const [v, t] of [['titolare', 'Titolare'], ['collaboratore', 'Collaboratore']]) sel.append(new Option(t, v, false, x.ruolo === v));
          sel.disabled = r.ruolo !== 'titolare' || d.length < 2;
          sel.addEventListener('change', () => { const v = sel.value; sel.value = x.ruolo; apriFinestra('ruolo', { ids: [x.id], nome: x.name, ruolo: v }); });
          li.append(sel);
        }
        if (x.id !== r.currentId && r.ruolo !== 'collaboratore') {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn btn-sm';
          b.textContent = 'Scollega';
          b.setAttribute('aria-label', `Scollega ${x.name}`);
          b.addEventListener('click', () => apriFinestra('scollega', { ids: [x.id], nome: x.name }));
          li.append(b);
        }
        return li;
      }));
      const altri = d.filter((x) => x.id !== r.currentId).length;
      nota.textContent = !altri ? 'Nessun altro dispositivo collegato.' : fuori ? 'Si allineano da soli appena li apri. Chi non scrive la password nuova entro 3 giorni smette di sincronizzare finché non lo fa.' : r.recupero ? 'Tutti allineati: stessa password e stesso script.' : '';
      $('btn-scollega-altri').classList.toggle('hidden', altri < 2);
    } catch (err) {
      if (mio === giro) nota.textContent = 'Elenco non disponibile: ' + err.message;
    }
  }

  async function eseguiRuolo(password) {
    await window.PVArchivioDrive.assegnaRuolo(S(), daScollegare[0], nuovoRuolo, await chiaveTeam(password, DriveSync.parseFolderId(S().driveFolderUrl)))
      .catch((x) => { throw x.noTeamPassword ? new Error('Prima crea la password del team.') : x; });
    A.closeModal('pwd-modal');
    A.showToast(nuovoRuolo === 'collaboratore' ? 'Ora è Collaboratore.' : 'Ora è Titolare.', 'success');
    mostraDispositivi();
  }

  async function eseguiScollega(password) {
    const r = await DriveSync.revokeDevices(S(), { ids: daScollegare || [], others: !daScollegare, cancella: $('pwd-cancella').checked, authKey: await chiaveTeam(password, DriveSync.parseFolderId(S().driveFolderUrl)) })
      .catch((x) => { throw x.noTeamPassword ? new Error('Prima crea la password del team.') : x; });
    A.closeModal('pwd-modal');
    A.showToast(r.revoked === 1 ? 'Dispositivo scollegato.' : `${r.revoked} dispositivi scollegati.`, 'success');
    mostraDispositivi();
  }

  // Dopo ogni prima sync: chiave propria e password del team, se lo script le conosce.
  async function dopoSync(info) {
    if (!info || !info.deviceKeys) return;
    await assicuraChiave();
    if (!info.teamPasswordSet) {
      if (S().teamPwdAt) { // la password c'era, ma nello script di prima: finché non la conosce questo, gli altri non possono passare
        Object.assign(S(), { teamPwdAt: '', teamPwdRemoto: '' });
        await A.saveSettings();
        apriFinestra('attiva');
        return;
      }
      if (S().pwd) A.showToast('Lo script Google è aggiornato: ora la password può valere per tutto il team.', 'info', { label: 'Attiva', onClick: () => apriFinestra('attiva') });
    }
  }

  // ---------------------------------------------------------------------------
  // Avvio
  // ---------------------------------------------------------------------------
  function collegaPulsanti() {
    agganciaBlocco();
    $('lock-form').addEventListener('submit', invia);
    $('lock-cancel-btn').addEventListener('click', () => {
      if (occupato) return;
      if (scopo === 'recupero') { mostra(A.state.clientMode ? 'cliente' : 'avvio', { suAnnulla: annulla }); return; }
      const f = annulla;
      annulla = null;
      if (f) f(); else nascondi();
    });
    $('lock-dimenticata').addEventListener('click', () => {
      const suAnnulla = annulla;
      if (collegabile() || (S().codiciRiserva && S().codiciRiserva.hash.length)) { mostra('recupero'); annulla = suAnnulla; }
      else errore('Questo archivio non è collegato a Google Drive e non ha codici di riserva, quindi la password non si può recuperare. Resta solo svuotare i dati del sito dal browser e ripartire da un backup .zip.');
    });
    document.querySelectorAll('[data-mostra-password]').forEach((b) => b.addEventListener('click', () => {
      const campi = b.dataset.mostraPassword.split(' ').map($);
      const vedi = campi[0].type === 'password';
      campi.forEach((c) => { c.type = vedi ? 'text' : 'password'; });
      b.setAttribute('aria-pressed', String(vedi));
      b.setAttribute('aria-label', vedi ? 'Nascondi la password' : 'Mostra la password');
    }));
    $('btn-lock-now').addEventListener('click', blocca);
    $('btn-exit-showroom').addEventListener('click', esciDaCliente);
    $('pwd-form').addEventListener('submit', salvaFinestra);
    $('pwd-dopo').addEventListener('click', chiudiFinestra);
    $('pwd-nuova').addEventListener('input', barra);
    $('btn-password').addEventListener('click', () => apriFinestra(soloQui() ? 'attiva' : S().pwd ? 'cambia' : 'crea'));
    $('btn-scollega-altri').addEventListener('click', () => apriFinestra('scollega'));
    $('s-chiedi-password').addEventListener('change', async (e) => {
      S().chiediPassword = Number(e.target.value);
      apri();
      await A.saveSettings();
    });
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => window.addEventListener(ev, usato, { passive: true }));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (!chiuso() && !A.state.clientMode) scrivi({ t: ultimoUso }); } else { controlla(); A.controllaCredenziali(); }
    });
    setInterval(controlla, 15000);
    window.addEventListener('pv:dispositivo-scollegato', (e) => { scollegato(!!(e.detail && e.detail.cancella)); });
    window.addEventListener('storage', (e) => { if (e.key === CHIAVE && daPorta()) location.reload(); }); // la password l'ha creata un'altra scheda
    window.addEventListener('pv:password-cambiata', (e) => { if (S().teamPwdRemoto === e.detail.at) rinnova(); else passwordDelTeam(e.detail.at); });
  }

  // Ultimo passo dell'avvio. Torna true se la schermata di accesso è aperta.
  function avvio(giaSbloccato) {
    pronto = true;
    if (inSospeso() || ((!giaSbloccato || daRinnovare()) && scaduto())) { mostra('avvio'); return true; }
    if (!protetto()) { mostra('porta'); A.controllaCredenziali(true); return true; }
    apri();
    A.controllaCredenziali(true);
    return false;
  }

  // Altre schede aperte sullo stesso dispositivo
  function daAltraScheda(perche) {
    if (perche === 'unlock' && chiuso() && scopo === 'avvio') { nascondi(); ultimoUso = Date.now(); } else if (perche === 'lock' && !chiuso() && !A.state.clientMode) mostra('avvio');
  }

  return {
    adatta, apriFinestra, conPin, soloQui, daCatalogo, avvio, collegaPulsanti, daAltraScheda, dopoSync, mostraDispositivi, aggiornaPannello, chiudiFinestra,
    chiaveTeam, mostra, blocca, collega, vistaCliente, esciDaCliente, rientra, rinnova, passwordDelTeam, recuperaConChiave, riprendi, giusta, sbagliata, errore, collegabile, entraConImpronta, improntaValida, improntaAttuale,
    protetto, inSospeso, difetto, robustezza, pbkdf2, pbkdf2Js
  };
})();
