/*
 * PartVault Studio — password dimenticata
 *
 * Tre strade, tutte dallo stesso campo della schermata di accesso:
 *  - il codice di 8 cifre mandato all'email di recupero (vale 10 minuti, una volta);
 *  - uno dei codici di riserva stampati (XXXXX-XXXXX, ognuno vale una volta);
 *  - la SECRET_KEY dello script Google.
 * I codici li controlla lo script, che ne conserva solo l'impronta. Senza Google Drive restano i codici di riserva, e
 * l'impronta sta su questo dispositivo.
 *
 * Impostazioni → Accesso → Recupero: email, codici nuovi, foglio da stampare.
 */
(() => {
  'use strict';

  const A = window.PVInterno;
  const { $, closeModal, el, getDeviceLabel, openModal, showToast, state, titolare } = A;
  const Accesso = window.PVAccesso;
  const S = () => state.settings;
  const conTeam = () => DriveSync.hasBridgeConfigured(S()) && !!S().teamPwdAt;
  const LETTERE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // senza I, O, 0 e 1, che si confondono
  const QUANTI = 8;

  // ---------- I codici ----------
  function codiceNuovo() {
    const b = crypto.getRandomValues(new Uint8Array(10)); // 256 è multiplo di 32: nessuna lettera è più probabile
    const c = Array.from(b, (x) => LETTERE[x % 32]).join('');
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  }
  const soloLettere = (t) => String(t).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const eRiserva = (t) => soloLettere(t).length === 10 && [...soloLettere(t)].every((c) => LETTERE.includes(c));
  const eCodiceEmail = (t) => /^\d{8}$/.test(String(t).replace(/[\s-]/g, ''));
  const improntaRiserva = (t) => Platform.sha256(`pv-riserva:${DriveSync.parseFolderId(S().driveFolderUrl)}:${soloLettere(t)}`);

  // Senza Google Drive
  async function salvaLocali(codici) {
    const sale = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
    const hash = [];
    for (const c of codici) hash.push(await Accesso.pbkdf2(soloLettere(c), new TextEncoder().encode(sale), 100000));
    S().codiciRiserva = { sale, giri: 100000, hash, dal: new Date().toISOString() };
    await A.saveSettings();
  }
  async function usaLocale(testo) {
    const r = S().codiciRiserva;
    if (!r || !eRiserva(testo)) return false;
    const h = await Accesso.pbkdf2(soloLettere(testo), new TextEncoder().encode(r.sale), r.giri);
    if (!r.hash.includes(h)) return false;
    r.hash = r.hash.filter((x) => x !== h);
    await A.saveSettings();
    return true;
  }

  // ---------- Schermata di accesso ----------
  let offre = null; // { email, codici } secondo lo script
  let aspetta = 0;
  function testo() {
    const vie = [];
    if (offre && offre.email) vie.push('il codice che ti mando per email');
    if (offre ? offre.codici : S().codiciRiserva && S().codiciRiserva.hash.length) vie.push('un codice di riserva');
    if (Accesso.collegabile()) vie.push('la SECRET_KEY dello script Google');
    return `Scrivi ${vie.length > 1 ? `${vie.slice(0, -1).join(', ')} oppure ${vie[vie.length - 1]}` : vie[0]}. Poi crei una password nuova.`;
  }
  function disegna() {
    $('lock-subtitle').textContent = testo();
    const b = $('lock-manda');
    b.classList.toggle('hidden', !(offre && offre.email));
    const s = Math.ceil((aspetta - Date.now()) / 1000);
    b.disabled = s > 0;
    b.textContent = s > 0 ? `Mandane un altro tra ${s} secondi` : offre && offre.email ? `Mandami il codice a ${offre.email}` : '';
    if (s > 0) setTimeout(() => { if (!$('lock-recupero').classList.contains('hidden')) disegna(); }, 1000);
  }
  async function mostraRecupero(si) {
    $('lock-recupero').classList.toggle('hidden', !si);
    if (!si) { $('lock-manda').classList.add('hidden'); return; }
    $('lock-chiave').classList.toggle('hidden', !Accesso.collegabile());
    offre = null;
    disegna();
    if (!Accesso.collegabile()) return;
    try { offre = (await DriveSync.recupero(S(), 'recoveryInfo')).recupero || null; } catch (err) { if (!err.scriptVecchio) Accesso.errore(err.message); }
    if (!$('lock-recupero').classList.contains('hidden')) disegna();
  }
  async function manda() {
    const b = $('lock-manda');
    b.disabled = true;
    b.textContent = 'Lo mando…';
    try {
      const r = await DriveSync.recupero(S(), 'recoverySend', { deviceName: getDeviceLabel() });
      aspetta = Date.now() + 60000;
      $('lock-error').textContent = '';
      disegna();
      $('lock-subtitle').textContent = `Mandato a ${r.email}. Vale 10 minuti: se non lo vedi, guarda nello spam.`;
      $('lock-pwd-input').focus();
    } catch (err) { disegna(); Accesso.errore(err.message); }
  }

  /** Quello che si è scritto nel campo. Si riconosce dalla forma; se non torna, si prova come SECRET_KEY. */
  async function entraConRecupero(t) {
    if (!Accesso.collegabile()) {
      if (await usaLocale(t)) { await Accesso.riprendi('', {}); return; }
      Accesso.sbagliata();
      throw new Error('Codice non valido.');
    }
    let sbaglio = null;
    if (eCodiceEmail(t) || eRiserva(t)) {
      try {
        const r = await DriveSync.recupero(S(), 'recoveryEnter', Object.assign({ deviceName: getDeviceLabel() },
          eCodiceEmail(t) ? { codice: t.replace(/[\s-]/g, '') } : { riserva: await improntaRiserva(t) }));
        state.recupero = Object.assign({}, offre, { codici: r.codici });
        window.dispatchEvent(new CustomEvent('pv:dallo-script', { detail: { ruolo: 'titolare' } })); // chi ha il codice comanda
        S().ruolo = 'titolare';
        await Accesso.riprendi(r.secret, { reset: r.reset });
        return;
      } catch (err) {
        if (!err.codiceErrato && !err.scriptVecchio) throw err;
        if (/-/.test(t) && !err.scriptVecchio) { Accesso.sbagliata(); throw err; } // con il trattino è per forza un codice
        sbaglio = err;
      }
    }
    try { await Accesso.recuperaConChiave(t); } catch (err) {
      if (err.chiaveErrata) Accesso.sbagliata();
      throw err.chiaveErrata && sbaglio ? sbaglio : err.chiaveErrata ? new Error('Non è un codice valido e non è la SECRET_KEY.') : err;
    }
  }

  // ---------- Impostarlo ----------
  let chiave = ''; // password appena scritta, già trasformata per lo script
  let codici = [];
  const quanti = () => (conTeam() ? (state.recupero || {}).codici || 0 : S().codiciRiserva ? S().codiciRiserva.hash.length : 0);
  const conEmail = () => (conTeam() ? (state.recupero || {}).email || '' : '');

  function apriImposta(authKey = '') {
    chiave = authKey;
    codici = [];
    const ho = quanti();
    $('rec-titolo').textContent = 'Se dimentichi la password';
    $('rec-email-box').classList.toggle('hidden', !conTeam());
    $('rec-email').value = '';
    $('rec-email').placeholder = conEmail() || 'nome@esempio.it';
    $('rec-email-ora').textContent = conEmail() ? `Adesso è ${conEmail()}. Lascia vuoto per tenerla.` : 'Se dimentichi la password ti mando lì un codice. Ci arrivano anche gli allarmi: troppi errori, password cambiata.';
    $('rec-codici').checked = !ho;
    $('rec-codici-testo').textContent = ho ? `Crea ${QUANTI} codici di riserva nuovi: quelli di prima smettono di valere` : `Crea ${QUANTI} codici di riserva da stampare: ognuno vale una volta`;
    $('rec-pwd-box').classList.toggle('hidden', !!chiave);
    $('rec-pwd').value = '';
    $('rec-errore').textContent = '';
    $('rec-scelte').classList.remove('hidden');
    $('rec-fatto').classList.add('hidden');
    $('rec-dopo').classList.remove('hidden');
    $('rec-salva').textContent = 'Salva';
    openModal('rec-modal');
  }

  async function salva(e) {
    e.preventDefault();
    if (codici.length || !$('rec-fatto').classList.contains('hidden')) { chiudi(); return; }
    const err = (t, campo) => { $('rec-errore').textContent = t; if (campo) $(campo).focus(); };
    const email = conTeam() ? $('rec-email').value.trim() : '';
    const crea = $('rec-codici').checked;
    err('');
    if (email && !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(email)) { err('Questo indirizzo non è valido.', 'rec-email'); return; }
    if (!email && !crea) { err('Scrivi un\'email o spunta i codici di riserva.', conTeam() ? 'rec-email' : 'rec-codici'); return; }
    if (!chiave && !$('rec-pwd').value.trim()) { err('Scrivi la password.', 'rec-pwd'); return; }
    const b = $('rec-salva');
    b.disabled = true;
    b.textContent = 'Un attimo…';
    try {
      const nuovi = crea ? Array.from({ length: QUANTI }, codiceNuovo) : [];
      const righe = [];
      if (conTeam()) {
        const r = await DriveSync.setRecovery(S(), Object.assign(
          { authKey: chiave || await Accesso.chiaveTeam($('rec-pwd').value, DriveSync.parseFolderId(S().driveFolderUrl)) },
          email ? { email } : {}, crea ? { codici: await Promise.all(nuovi.map(improntaRiserva)) } : {}));
        state.recupero = r.recupero;
        if (r.mandata) righe.push(`Ho mandato una email di conferma a ${email}: controlla che arrivi.`);
        if (r.avviso) righe.push(`Indirizzo salvato, ma per ora non può ricevere codici. ${r.avviso}`);
      } else {
        if (!chiave && S().pwd && !(await Accesso.giusta($('rec-pwd').value))) { err('La password non è giusta.', 'rec-pwd'); return; }
        await salvaLocali(nuovi);
      }
      codici = nuovi;
      $('rec-pwd').value = '';
      chiave = '';
      fatto(righe.join(' '));
      mostraStato();
    } catch (x) { err(x.message || 'Non riuscito. Riprova.', /password/i.test(x.message) ? 'rec-pwd' : ''); } finally {
      b.disabled = false;
      if (b.textContent === 'Un attimo…') b.textContent = 'Salva';
    }
  }
  function fatto(esito) {
    $('rec-scelte').classList.add('hidden');
    $('rec-fatto').classList.remove('hidden');
    $('rec-esito').textContent = esito;
    $('rec-foglio').classList.toggle('hidden', !codici.length);
    $('rec-lista').replaceChildren(...codici.map((c) => el('li', '', c)));
    $('rec-dopo').classList.add('hidden');
    $('rec-salva').textContent = codici.length ? 'Li ho messi via' : 'Fatto';
  }
  function chiudi() {
    codici = [];
    chiave = '';
    $('rec-lista').replaceChildren();
    closeModal('rec-modal');
  }

  const comeTesto = () => ['PartVault Studio: codici di riserva', S().companyName || '', '', 'Servono se dimentichi la password. Ognuno vale una volta sola.',
    'Nella schermata di accesso premi "Password dimenticata?" e scrivine uno.', '', ...codici, '', `Creati il ${new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}. Chi ha questo foglio può entrare: tienilo al sicuro.`].join('\n');
  function stampa() {
    const foglio = $('print-sheet');
    const r = comeTesto().split('\n');
    foglio.replaceChildren(el('h1', 'print-title', 'Codici di riserva'), el('p', 'print-sub', `PartVault Studio, ${S().companyName || ''}`), el('p', 'print-desc', `${r[3]} ${r[4]}`));
    const l = el('ol', 'print-codici');
    codici.forEach((c) => l.append(el('li', '', c)));
    foglio.append(l, el('p', 'print-sub', r[r.length - 1]));
    window.addEventListener('afterprint', () => foglio.replaceChildren(), { once: true }); // non devono restare nella pagina
    setTimeout(() => window.print(), 120);
  }

  // ---------- Impostazioni → Accesso ----------
  function mostraStato() {
    if (!$('rec-stato')) return;
    const si = titolare() && Accesso.protetto();
    $('rec-riga').classList.toggle('hidden', !si);
    if (!si) return;
    const vie = [conEmail() && `email a ${conEmail()}`, quanti() && `${quanti()} ${quanti() === 1 ? 'codice' : 'codici'} di riserva`].filter(Boolean);
    const sa = !conTeam() || !!state.recupero;
    $('rec-stato').textContent = !sa ? 'Con lo script Google v11.3 puoi ricevere un codice per email o stampare dei codici di riserva.'
      : vie.length ? `Se dimentichi la password: ${vie.join(', ')}.` : `Non impostato. ${conTeam() ? 'Se dimentichi la password serve la SECRET_KEY dello script Google.' : 'Se dimentichi la password non c\'è modo di rientrare.'}`;
    if (conEmail() && state.postaFerma) $('rec-stato').textContent += ` Adesso però le email non partono: ${state.postaFerma.error}`;
    $('btn-recupero').textContent = vie.length ? 'Modifica' : 'Imposta';
    $('btn-recupero').disabled = !sa;
  }

  /** Subito dopo aver creato una password: se manca il recupero, è il momento di impostarlo. */
  function dopoPassword(modo, team, authKey) {
    if (team && team.recupero) state.recupero = team.recupero;
    mostraStato();
    if (!titolare() || (team ? !team.recupero : DriveSync.hasBridgeConfigured(S()))) return; // script vecchio o senza rete
    if (conEmail() ? quanti() < 1 && modo === 'recupero' : quanti() < 3) apriImposta(authKey || 'locale');
  }

  // Chi usava già la password lo scopre da un avviso, al massimo ogni 14 giorni
  const RICORDA = 'pv_recupero_dopo';
  function ricordaRecupero() {
    mostraStato();
    const r = state.recupero;
    if (!r || r.email || r.codici || !conTeam() || !titolare() || state.clientMode || !$('lock-screen').classList.contains('hidden')) return;
    try {
      if (Date.now() - (Number(localStorage.getItem(RICORDA)) || 0) < 14 * 86400000) return;
      localStorage.setItem(RICORDA, String(Date.now()));
    } catch { return; }
    showToast('Se dimentichi la password, oggi serve la SECRET_KEY. Imposta un\'email di recupero e i codici di riserva.', 'info', { label: 'Imposta', onClick: () => apriImposta() });
  }

  function eventiRecupero() {
    $('lock-manda').addEventListener('click', manda);
    $('btn-recupero').addEventListener('click', () => apriImposta());
    $('rec-form').addEventListener('submit', salva);
    $('rec-dopo').addEventListener('click', chiudi);
    $('rec-stampa').addEventListener('click', stampa);
    $('rec-copia').addEventListener('click', () => navigator.clipboard.writeText(comeTesto()).then(() => showToast('Codici copiati.', 'success'), () => showToast('Copia non riuscita: usa Stampa o Salva.', 'error')));
    $('rec-scarica').addEventListener('click', () => {
      const a = el('a');
      a.href = URL.createObjectURL(new Blob([comeTesto()], { type: 'text/plain;charset=utf-8' }));
      a.download = 'PartVault codici di riserva.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
    mostraStato();
  }

  Object.assign(A, { chiudiRecupero: chiudi, dopoPassword, entraConRecupero, eventiRecupero, mostraRecupero, mostraStatoRecupero: mostraStato, ricordaRecupero });
})();
