/*
 * PartVault Studio — tutti i dispositivi con le stesse credenziali
 *
 *  - Password: a ogni schermata di accesso, all'apertura e tornando sull'app si chiede allo script da quando vale quella
 *    del team. Se è cambiata, accesso.js chiede quella nuova.
 *  - SECRET_KEY: se lo script rifiuta la chiave di questo dispositivo, si rientra con la password.
 *  - Indirizzo dello script: quello del team viaggia nel catalogo (scriptTeam). Lo pubblica un Titolare, gli altri lo
 *    provano e, se risponde, lo adottano. Se è un progetto Google nuovo, che non conosce ancora questo dispositivo, si
 *    chiede la password una volta sola.
 */
(() => {
  'use strict';

  const A = window.PVInterno;
  const { markPendingSync, showToast, state, titolare } = A;
  const Accesso = window.PVAccesso;
  const S = () => state.settings;
  const conScript = () => (S().syncEngine || 'bridge') === 'bridge' && DriveSync.hasBridgeConfigured(S());
  const meglio = (a, b) => DriveSync.compareVersions(a || '0', b || '0') > 0;
  const valido = (u) => /^https:\/\/script\.google\.com\/(macros\/s|a\/macros\/[\w.-]+\/s|a\/[\w.-]+\/macros\/s)\/[\w-]{20,}\/exec$/.test(String(u || ''));
  const versioneApp = () => ((/([\d.]+)/.exec((document.querySelector('.ver-pill') || {}).textContent || '') || [])[1] || '');
  const adesso = () => ({ pwdAt: S().teamPwdAt || '', app: versioneApp() });

  // ---------- Password e chiave ----------
  let inCorso = null;
  let ultima = 0;
  /** Senza `subito` al massimo ogni 5 minuti. Torna quando lo script ha risposto (o non c'è niente da chiedere). */
  function controllaCredenziali(subito = false) {
    if (inCorso) return inCorso;
    if (!conScript() || !navigator.onLine || Date.now() - ultima < (subito ? 3000 : 300000)) return Promise.resolve();
    ultima = Date.now();
    inCorso = chiedi().catch((err) => { if (err.badSecret) return chiaveRifiutata(); console.warn('[PartVault] Credenziali non controllate:', err.message); }).finally(() => { inCorso = null; });
    return inCorso;
  }
  async function chiedi() {
    let r;
    try { r = await DriveSync.deviceStatus(S(), adesso()); } catch (err) {
      if (!/Azione non riconosciuta/.test(err.message)) throw err;
      r = await DriveSync.getBridgeInfo(S(), { force: true }); // script prima della 11.3
    }
    state.recupero = r.recupero && typeof r.recupero === 'object' ? r.recupero : null;
    if ('posta' in r) state.postaFerma = r.posta || null;
    await Accesso.passwordDelTeam(r.passwordAt);
    A.ricordaRecupero();
    postaFerma();
  }

  // Le email dello script non partono più: un Titolare lo sa subito, una volta per ogni guasto. Poi resta nelle Impostazioni
  function postaFerma() {
    A.mostraPosta();
    const k = state.postaFerma;
    if (!k || !titolare() || state.clientMode || !document.getElementById('lock-screen').classList.contains('hidden')) return;
    try {
      if (localStorage.getItem('pv_posta_ferma') === k.at.slice(0, 10)) return;
      localStorage.setItem('pv_posta_ferma', k.at.slice(0, 10));
    } catch { return; }
    showToast('Le email di PartVault non partono: avvisi e codici di recupero non arrivano.', 'error', { label: 'Vedi', onClick: () => { window.PVApp.switchView('settings'); A.switchSettingsTab('vetrina'); } });
  }

  let detto = false;
  async function chiaveRifiutata() {
    if (S().chiaveRifiutata) { Accesso.rinnova(); return; }
    // Si rientra con la password solo se lo script ne conosce una
    const info = await DriveSync.recupero(S(), 'recoveryInfo').catch(() => null);
    if (info && info.password) {
      S().chiaveRifiutata = true;
      await A.saveSettings();
      Accesso.rinnova();
    } else if (!detto) {
      detto = true; // una volta per apertura
      showToast('Lo script Google non accetta più la chiave di questo dispositivo.', 'error', { label: 'Entra con la password', onClick: () => Accesso.rientra() });
    }
  }

  // ---------- Indirizzo dello script ----------
  /** Lo ha scritto a mano chi usa questo dispositivo: da adesso, se è Titolare, vale per tutti. */
  function nuovoIndirizzo(u) {
    const s = S();
    if (u === (s.bridgeUrl || '').trim()) return;
    if (valido(u) && valido(s.bridgeUrl)) s.scriptAt = new Date().toISOString();
    Object.assign(s, { bridgeUrl: u, scriptNuovo: null, chiaveRifiutata: false });
  }

  async function pubblica(v, at) {
    const s = S();
    const cambia = !!(s.scriptTeam && s.scriptTeam.u && s.scriptTeam.u !== s.bridgeUrl);
    s.scriptTeam = { u: s.bridgeUrl, v, at };
    s.scriptAt = at;
    DriveSync.toccaComuni(s, ['scriptTeam']);
    await A.saveSettings();
    await markPendingSync();
    if (cambia) showToast('Gli altri dispositivi passano da soli a questo script. Lascia attivo quello vecchio finché in Impostazioni → Accesso non risultano tutti allineati.', 'success');
    if (cambia && typeof TEAM_CONFIG !== 'undefined' && TEAM_CONFIG && TEAM_CONFIG.enabled === true && TEAM_CONFIG.bridgeUrl !== s.bridgeUrl) showToast('Riesporta anche team_config.js e caricalo sul sito: ha ancora l\'indirizzo di prima.', 'info');
  }

  /** Dopo ogni sincronizzazione riuscita: siamo tutti sullo stesso script? */
  async function allineaScript() {
    const s = S();
    if (!conScript() || !valido(s.bridgeUrl)) return;
    const t = s.scriptTeam && valido(s.scriptTeam.u) ? s.scriptTeam : null;
    const { version } = await DriveSync.getBridgeInfo(s);
    if (t && t.u === s.bridgeUrl) {
      if (titolare() && meglio(version, t.v)) await pubblica(version, t.at);
      else if ((s.scriptAt || '') < t.at) { s.scriptAt = t.at; await A.saveSettings(); }
      return;
    }
    if (!t || (s.scriptAt || '') > t.at || meglio(version, t.v)) {
      if (titolare() && meglio(version, '11.2.9')) await pubblica(version, s.scriptAt || new Date().toISOString());
      return;
    }
    await adotta(t.u, t.at, version);
  }

  const provati = new Map(); // indirizzo → quando: non più di una volta ogni 5 minuti
  async function adotta(u, at, versioneMia) {
    if (Date.now() - (provati.get(u) || 0) < 300000) return false;
    provati.set(u, Date.now());
    const r = await DriveSync.provaScript(S(), u, adesso()).catch(() => null);
    if (!r || meglio(versioneMia, r.version)) return false;
    if (r.conosciuto) {
      Object.assign(S(), { bridgeUrl: u, scriptAt: at, scriptNuovo: null, chiaveRifiutata: false, lastRemoteModifiedTime: '' });
      await A.saveSettings();
      A.populateSettingsForm();
      showToast('Il team usa uno script Google nuovo: questo dispositivo è già passato a quello.', 'success');
      A.runDriveSyncFlow({ silent: true, checkMetaFirst: false });
      return true;
    }
    if (!r.password) return false; // progetto nuovo ancora senza password: chi lo ha creato la deve scrivere
    S().scriptNuovo = { u, at };
    await A.saveSettings();
    Accesso.rinnova();
    return true;
  }

  // La sincronizzazione non è riuscita. Se è l'indirizzo che non risponde più, si prova quello del team.
  let vuoti = 0;
  let dettoCartella = false;
  async function syncNonRiuscita(err) {
    if (err.badSecret) { await chiaveRifiutata(); return; }
    if (err.altraCartella) { if (!dettoCartella) showToast(err.message, 'error'); dettoCartella = true; return; }
    if (err.passwordCambiata || err.revoked || err.locked || err.tanteEliminazioni || !navigator.onLine || !conScript()) return;
    if (!err.nonRisponde && !/fetch|network|risposta/i.test(err.message)) return;
    const s = S();
    const sito = typeof TEAM_CONFIG !== 'undefined' && TEAM_CONFIG && TEAM_CONFIG.enabled === true && DriveSync.parseFolderId(TEAM_CONFIG.driveFolderUrl) === DriveSync.parseFolderId(s.driveFolderUrl) ? TEAM_CONFIG.bridgeUrl : '';
    for (const [u, at] of [[s.scriptTeam && s.scriptTeam.u, s.scriptTeam && s.scriptTeam.at], [sito, new Date().toISOString()]]) {
      if (valido(u) && u !== s.bridgeUrl && await adotta(u, at, '0')) return;
    }
    if (err.nonRisponde && ++vuoti === 3) showToast('Lo script Google non risponde più a questo indirizzo. Se è cambiato, incolla un codice invito nuovo in Impostazioni → Google Drive.', 'error');
  }

  Object.assign(A, { allineaScript, controllaCredenziali, nuovoIndirizzo, syncNonRiuscita });
})();
