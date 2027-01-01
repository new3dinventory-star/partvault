/*
 * PartVault Studio — richieste dei clienti (v11.0.0)
 *
 * Arrivano dalla vetrina online o dalla Vista Cliente in negozio e stanno in cima agli Ordini finché non
 * diventano un ordine o non si chiudono. Online le riceve lo script Google (cartella "Richieste clienti");
 * quelle prese in negozio si salvano prima qui, così non si perdono neanche senza rete, e poi si mandano.
 */
(() => {
  'use strict';

  const A = window.PVInterno;
  const { $, closeModal, el, openModal, showConfirm, showToast, state, tasto } = A;
  const Drive = window.PVArchivioDrive;
  const CHIAVE = 'richieste_v1';
  const LETTERE = 'ACDEFGHJKLMNPQRTUVWXY34679';

  state.richieste = [];
  let at = '';          // ultima novità già letta dallo script
  let leggo = null;
  let mando = null;
  let aperta = '';
  let foto = [];        // indirizzi da liberare quando si chiude

  const conScript = () => (state.settings.syncEngine || 'bridge') === 'bridge' && DriveSync.hasBridgeConfigured(state.settings);
  const salva = () => Platform.setStorage(CHIAVE, { at, elenco: state.richieste });
  const trova = (codice) => state.richieste.find((r) => r.codice === codice);
  const pezziDi = (r) => (r.pezzi || []).map((x) => ({ x, p: state.parts.find((p) => DriveSync.makePublicPartId(p.id) === x.pubId) || null }));

  function quando(iso) {
    const d = new Date(iso);
    const min = Math.round((Date.now() - d) / 60000);
    if (min < 1) return 'adesso';
    if (min < 60) return `${min} min fa`;
    if (d.toDateString() === new Date().toDateString()) return `oggi alle ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
    return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
  }
  const riassunto = (r) => ((r.pezzi || []).length ? r.pezzi.map((x) => `${x.qta > 1 ? `${x.qta} × ` : ''}${x.nome}`).join(', ') : `Su misura: ${r.nota}`);

  // Dal contatto scritto dal cliente ai modi per rispondergli
  function contatti(r) {
    const t = String(r.contatto || '');
    const mail = (t.match(/[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/) || [''])[0];
    let tel = t.replace(mail, '').replace(/[^\d+]/g, '').replace(/^00/, '+');
    if (tel.replace(/\D/g, '').length < 7) tel = '';
    const wa = !tel ? '' : tel.startsWith('+') ? tel.slice(1) : /^3\d{8,9}$/.test(tel) ? '39' + tel : /^39\d{9,10}$/.test(tel) ? tel : '';
    return { mail, tel, wa };
  }

  // ---------- Leggere e mandare ----------
  function unisci(remote) {
    const qui = state.richieste.filter((r) => r.daInviare || r.soloQui);
    const viste = new Set(remote.map((r) => r.codice));
    state.richieste = qui.filter((r) => !viste.has(r.codice)).concat(remote).sort((a, b) => (a.quando < b.quando ? 1 : -1));
  }
  function aggiorna() {
    if (leggo) return leggo;
    if (!conScript() || navigator.onLine === false) return Promise.resolve(false);
    leggo = (async () => {
      const prima = new Set(state.richieste.map((r) => r.codice));
      const remote = await Drive.richieste(state.settings);
      unisci(remote);
      await salva();
      const nuove = remote.filter((r) => !prima.has(r.codice));
      if (nuove.length && !state.clientMode) {
        const una = nuove.length === 1 ? nuove[0] : null;
        showToast(una ? `Nuova richiesta da ${una.nome}.` : `${nuove.length} nuove richieste dai clienti.`, 'success', { label: 'Vedi', onClick: () => (una ? apri(una.codice) : A.vaiOrdini('ordini')) });
      }
      ridisegna();
      return true;
    })().finally(() => { leggo = null; });
    return leggo;
  }
  /** Lo script dice quando è arrivata l'ultima richiesta: si rilegge solo se è cambiato qualcosa. */
  async function nuoveRichieste(novita) {
    if (!novita || novita === at) return;
    try { if (await aggiorna()) { at = novita; await salva(); } } catch (err) { window.PVRegistro.scrivi('Richieste clienti', err); }
  }
  function manda() {
    if (mando) return mando;
    if (!conScript() || navigator.onLine === false) return Promise.resolve();
    mando = (async () => {
      for (const r of state.richieste.filter((x) => x.daInviare)) {
        const esito = await Drive.salvaRichiesta(state.settings, { codice: r.codice, nome: r.nome, contatto: r.contatto, nota: r.nota, macchina: r.macchina, misure: r.misure, pezzi: r.pezzi, foto: r.fotoQui || [] });
        const i = state.richieste.indexOf(r);
        if (i >= 0) state.richieste[i] = esito.richiesta || Object.assign({}, r, { daInviare: false, fotoQui: undefined });
        await salva();
      }
      ridisegna();
    })().catch((err) => window.PVRegistro.scrivi('Richieste clienti', err)).finally(() => { mando = null; });
    return mando;
  }
  /** Dalla Vista Cliente: prima si mette al sicuro qui, poi si manda. */
  async function salvaRichiesta(r) {
    let codice;
    do codice = 'RIC-' + Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => LETTERE[n % LETTERE.length]).join(''); while (trova(codice));
    state.richieste.unshift({
      codice, quando: new Date().toISOString(), origine: 'negozio', nome: String(r.nome || '').trim(), contatto: String(r.contatto || '').trim(), nota: String(r.nota || '').trim(),
      macchina: r.macchina || '', misure: r.misure || '', pezzi: r.pezzi || [], foto: [], fotoQui: r.foto || [], [conScript() ? 'daInviare' : 'soloQui']: true
    });
    if (!await salva()) throw new Error('Non c\'è spazio su questo dispositivo: la richiesta non è stata salvata.');
    ridisegna();
    manda();
    return { codice };
  }

  async function chiudiRichiesta(codice) {
    const r = trova(codice);
    if (!r) return true;
    if (!r.soloQui && !r.daInviare) {
      try { await Drive.chiudiRichiesta(state.settings, codice); } catch (err) { showToast(`La richiesta resta aperta: ${(err && err.message) || 'non riesco a raggiungere Drive'}.`, 'error'); return false; }
    }
    state.richieste = state.richieste.filter((x) => x.codice !== codice);
    await salva();
    ridisegna();
    return true;
  }

  // ---------- In cima agli Ordini ----------
  function ridisegna() {
    disegnaRichieste();
    A.pvNotify();
    A.updateNavCounts();
  }
  function disegnaRichieste() {
    const box = $('ord-richieste');
    const si = state.richieste.length && state.ordScheda === 'ordini';
    box.classList.toggle('hidden', !si);
    if (!si) return;
    const lista = el('ul');
    for (const r of state.richieste) {
      const li = el('li');
      const b = tasto('', 'ric-riga', () => apri(r.codice), `Apri la richiesta di ${r.nome}`);
      const testo = el('span', 'ric-testo');
      testo.append(el('strong', '', r.nome), el('small', '', riassunto(r)));
      const fine = el('span', 'ric-quando', r.daInviare ? 'da inviare' : quando(r.quando));
      b.append(testo, fine);
      li.append(b);
      lista.append(li);
    }
    box.replaceChildren(el('h3', '', state.richieste.length === 1 ? 'Una richiesta da un cliente' : `${state.richieste.length} richieste dai clienti`), lista);
  }

  // ---------- Una richiesta ----------
  const azione = (testo, href) => { const a = el('a', 'btn', testo); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
  function voce(titolo, contenuto) {
    if (!contenuto) return null;
    const d = el('div', 'ric-voce');
    d.append(el('h4', '', titolo), typeof contenuto === 'string' ? el('p', '', contenuto) : contenuto);
    return d;
  }
  function apri(codice) {
    const r = trova(codice);
    if (!r) { showToast('Questa richiesta è già stata chiusa.', 'info'); return; }
    aperta = codice;
    closeModal('invia-modal'); // l'avviso di una richiesta nuova può arrivare mentre se ne manda un'altra
    libera();
    $('richiesta-titolo').textContent = r.nome;
    $('richiesta-sotto').textContent = [r.codice, quando(r.quando), r.origine === 'negozio' ? 'presa in negozio' : r.link ? 'dal link che gli hai mandato' : 'dalla vetrina online'].join(', ');
    const c = contatti(r);
    const saluto = `Ciao ${r.nome.split(' ')[0]}, ti scrivo per la tua richiesta ${r.codice}. `;
    const risp = el('div', 'ric-rispondi');
    risp.append(el('strong', '', r.contatto));
    if (c.wa) risp.append(azione('WhatsApp', `https://wa.me/${c.wa}?text=${encodeURIComponent(saluto)}`));
    if (c.tel) risp.append(azione('Chiama', `tel:${c.tel}`));
    if (c.mail) risp.append(azione('Email', `mailto:${c.mail}?subject=${encodeURIComponent(`Richiesta ${r.codice}`)}&body=${encodeURIComponent(saluto)}`));
    const pezzi = pezziDi(r);
    let lista = null;
    if (pezzi.length) {
      lista = el('ul', 'ric-pezzi');
      for (const { x, p } of pezzi) {
        const li = el('li');
        li.append(el('b', '', `${x.qta} ×`), el('span', '', p ? p.name : x.nome), el('small', '', p ? [p.id, A.hasStockTracking(p) ? `${p.stock} a scaffale` : ''].filter(Boolean).join(', ') : 'non è più tra i progetti'));
        lista.append(li);
      }
    }
    const galleria = el('div', 'ric-foto');
    $('richiesta-corpo').replaceChildren(...[risp, voce('Pezzi', lista), voce(pezzi.length ? 'Messaggio' : 'Che pezzo è', r.nota), voce('Macchina', r.macchina), voce('Misure', r.misure), galleria].filter(Boolean));
    mostraFoto(r, galleria);
    const conPezzi = pezzi.some((y) => y.p);
    $('btn-ric-ordine').classList.toggle('hidden', !conPezzi);
    $('btn-ric-progetto').classList.toggle('hidden', conPezzi);
    openModal('richiesta-modal');
  }
  function libera() { foto.forEach((u) => URL.revokeObjectURL(u)); foto = []; }
  async function fotoDi(r) {
    if (r.fotoQui && r.fotoQui.length) return Promise.all(r.fotoQui.map(async (b, i) => new File([await (await fetch('data:image/jpeg;base64,' + b)).blob()], `${r.codice}_${i + 1}.jpg`, { type: 'image/jpeg' })));
    const out = [];
    for (const f of r.foto || []) out.push(new File([await DriveSync.leggiFileDrive(state.settings, f.fileId)], f.nome, { type: 'image/jpeg' }));
    return out;
  }
  async function mostraFoto(r, box) {
    const n = (r.fotoQui || r.foto || []).length;
    if (!n) return;
    box.append(el('p', 'form-hint', n === 1 ? 'Carico la foto…' : `Carico ${n} foto…`));
    let file;
    try { file = await fotoDi(r); } catch (err) { box.replaceChildren(el('p', 'form-hint', `Non riesco a caricare le foto: ${(err && err.message) || 'riprova'}.`)); return; }
    if (aperta !== r.codice) return;
    box.replaceChildren(...file.map((f, i) => {
      const u = URL.createObjectURL(f);
      foto.push(u);
      const a = tasto('', '', () => A.openLightbox(u), `Ingrandisci la foto ${i + 1}`);
      const im = el('img');
      im.src = u;
      im.alt = `Foto ${i + 1}`;
      a.append(im);
      return a;
    }));
  }

  async function creaOrdine() {
    const r = trova(aperta);
    if (!r) return;
    const buoni = pezziDi(r).filter((y) => y.p);
    const persi = r.pezzi.length - buoni.length;
    closeModal('richiesta-modal');
    A.apriOrdine({
      pezzi: buoni.map(({ x, p }) => ({ partId: p.id, qty: x.qta })), cliente: r.nome, richiesta: r.codice,
      nota: [r.contatto, r.nota, persi ? `Chiesti anche: ${pezziDi(r).filter((y) => !y.p).map(({ x }) => `${x.qta} × ${x.nome}`).join(', ')}` : ''].filter(Boolean).join('\n')
    });
  }
  async function creaProgetto() {
    const r = trova(aperta);
    if (!r) return;
    let file = [];
    try { file = await fotoDi(r); } catch { showToast('Le foto non si caricano: le trovi nella richiesta, che resta aperta.', 'info'); }
    closeModal('richiesta-modal');
    await window.PVApp.importIncomingFilesToNewPart(file, { title: r.nota.split(/[.\n]/)[0].slice(0, 60), text: [`Richiesta ${r.codice} di ${r.nome}, ${r.contatto}`, r.nota, r.macchina && `Macchina: ${r.macchina}`, r.misure && `Misure: ${r.misure}`].filter(Boolean).join('\n') });
  }

  function eventiRichieste() {
    $('btn-ric-ordine').addEventListener('click', creaOrdine);
    $('btn-ric-progetto').addEventListener('click', creaProgetto);
    $('btn-ric-chiudi').addEventListener('click', async () => {
      const r = trova(aperta);
      if (!r) { closeModal('richiesta-modal'); return; }
      const dove = r.soloQui || r.daInviare ? 'Sparisce da questo dispositivo.' : 'Su Drive resta tra le richieste chiuse.';
      if (!await showConfirm({ title: `Chiudere la richiesta di ${r.nome}?`, message: dove, okText: 'Chiudi la richiesta' })) return;
      if (await chiudiRichiesta(r.codice)) { closeModal('richiesta-modal'); showToast('Richiesta chiusa.', 'success'); }
    });
    window.addEventListener('online', () => { manda(); });
    Platform.getStorage(CHIAVE, null).then((v) => {
      if (v && Array.isArray(v.elenco)) { at = v.at || ''; state.richieste = state.richieste.concat(v.elenco); ridisegna(); }
      manda();
    }).catch((err) => window.PVRegistro.scrivi('Richieste clienti', err));
  }

  // Per gli altri file
  Object.assign(A, { apriRichiesta: apri, chiudiRichiesta, disegnaRichieste, eventiRichieste, nuoveRichieste, salvaRichiesta });
})();
