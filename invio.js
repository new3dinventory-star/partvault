/*
 * PartVault Studio — mandare la vetrina a un cliente (v11.0.0)
 *
 * Tutta la vetrina, i ricambi di una macchina o qualche pezzo scelto, con il nome del cliente e due righe.
 * Lo script Google tiene il link personale (createShare): nell'indirizzo c'è solo un codice di 8 caratteri.
 * Qui nascono anche la cartolina da mandare o far inquadrare e i due file per il link corto.
 */
(() => {
  'use strict';

  const A = window.PVInterno;
  const { $, closeModal, el, openModal, showConfirm, showToast, state, tasto } = A;
  const Drive = window.PVArchivioDrive;
  const T = window.PVAttrezzi;
  let scelta = null;  // { cosa, pezzi: [id] }
  let fatto = null;   // { url, testo, contatto, cartolina }
  let mioTesto = false;

  // ---------- Il collegamento ----------
  const deployment = () => ((state.settings.bridgeUrl || '').match(/\/s\/([A-Za-z0-9_-]{20,})\/exec/) || [])[1] || '';
  const permesso = () => (deployment() && state.settings.publicCatalogToken ? `${deployment()}.${state.settings.publicCatalogToken}` : '');
  const nelBrowser = () => /^https?:$/.test(location.protocol) && location.hostname !== 'tauri.localhost';
  const locale = () => /^(localhost|127\.|\[::1\])/.test(location.hostname);
  /** L'indirizzo in cui la pagina è pubblicata. L'app sul computer non lo può sapere: lo impara dal sito. */
  const sito = () => (nelBrowser() && !locale() ? new URL('.', location.href).href : state.settings.vetrinaIndirizzo || (nelBrowser() ? new URL('.', location.href).href : ''));
  function pulisci(v) {
    const t = String(v || '').trim();
    if (!t) return '';
    try {
      const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t);
      return u.origin + u.pathname.replace(/[^/]*\.html?$/i, '').replace(/\/?$/, '/');
    } catch { return ''; }
  }
  const corto = () => !!permesso() && state.settings.vetrinaCorta === permesso();
  function indirizzo(codice = '') {
    if (corto()) return `${sito()}vetrina.html${codice ? `?${codice}` : ''}`;
    const u = new URL('catalogo.html', sito());
    if (codice) u.searchParams.set('v', codice);
    u.hash = 'k=' + permesso();
    return u.href;
  }

  /** Fa in modo che la vetrina online risponda. Dice cosa manca, se manca qualcosa. */
  async function accendi() {
    const s = state.settings;
    if ((s.syncEngine || 'bridge') !== 'bridge' || !DriveSync.hasBridgeConfigured(s)) throw new Error('La vetrina online passa dallo script Google: collegalo in Impostazioni → Google Drive.');
    let info = await DriveSync.getBridgeInfo(s);
    if (!info.linkCliente) info = await DriveSync.getBridgeInfo(s, { force: true }); // può essere stato appena ripubblicato
    if (!info.linkCliente) throw new Error(`Lo script Google è ancora il ${info.version}: per i link personali serve ripubblicarlo (Impostazioni → Google Drive).`);
    if (info.vetrina && s.publicCatalogToken && s.vetrinaAccesa === s.publicCatalogToken) return;
    let mio = s.publicCatalogToken;
    if (!/^[A-Za-z0-9_-]{8,60}$/.test(mio || '')) mio = 'v' + Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => 'abcdefghijkmnpqrstuvwxyz23456789'[n % 32]).join('');
    const r = await DriveSync.callBridge(s, { action: 'enableShowcase', token: mio });
    if (s.publicCatalogToken !== r.token) { s.publicCatalogToken = r.token; DriveSync.toccaComuni(s, ['publicCatalogToken']); }
    s.vetrinaAccesa = r.token;
    await A.saveSettings();
    await A.markPendingSync();
    await DriveSync.getBridgeInfo(s, { force: true });
  }
  async function ricordaSito() {
    if (!nelBrowser() || locale() || state.settings.vetrinaIndirizzo === sito() || !A.titolare()) return;
    state.settings.vetrinaIndirizzo = sito();
    DriveSync.toccaComuni(state.settings, ['vetrinaIndirizzo']);
    await A.saveSettings();
    await A.markPendingSync();
  }

  // ---------- La finestra ----------
  const cliente = () => $('inv-nome').value.trim();
  const marca = () => (scelta.cosa === 'macchina' ? $('inv-marca').value : '');
  const modello = () => (scelta.cosa === 'macchina' ? $('inv-modello').value : '');
  const visibili = () => window.PVApp.clientParts();
  const pezziScelti = () => (scelta.cosa === 'pezzi' ? scelta.pezzi.map((id) => state.parts.find((p) => p.id === id)).filter(Boolean) : []);
  function testoPronto() {
    const macchina = [marca(), modello()].filter(Boolean).join(' ');
    if (scelta.cosa === 'macchina' && macchina) return `Ecco i ricambi che abbiamo per ${macchina}.`;
    if (scelta.cosa === 'pezzi' && scelta.pezzi.length) return scelta.pezzi.length === 1 ? `Ecco il pezzo: ${pezziScelti()[0].name}.` : 'Ecco i pezzi che ti ho preparato.';
    return 'Questa è la nostra vetrina: scegli la tua macchina e vedi i ricambi che vanno bene.';
  }

  function disegna() {
    $('inv-cosa').querySelectorAll('[data-cosa]').forEach((b) => { const si = b.dataset.cosa === scelta.cosa; b.classList.toggle('active', si); b.setAttribute('aria-checked', String(si)); });
    $('inv-macchina').classList.toggle('hidden', scelta.cosa !== 'macchina');
    $('inv-scelti').classList.toggle('hidden', scelta.cosa !== 'pezzi');
    if (scelta.cosa === 'macchina') {
      const m = $('inv-marca').value;
      const opz = (l, prima) => [Object.assign(el('option', '', prima), { value: '' })].concat(l.map((x) => Object.assign(el('option', '', x), { value: x })));
      const marche = T.marche(visibili());
      $('inv-marca').replaceChildren(...opz(marche, 'Scegli la marca'));
      $('inv-marca').value = marche.includes(m) ? m : scelta.marca || '';
      const mod = $('inv-marca').value ? T.modelli(visibili(), $('inv-marca').value) : [];
      const v = $('inv-modello').value || scelta.modello;
      $('inv-modello').replaceChildren(...opz(mod, 'Tutti i modelli'));
      $('inv-modello').value = mod.includes(v) ? v : '';
      $('inv-modello').disabled = !mod.length;
    }
    const chip = pezziScelti().map((p) => {
      const li = el('li');
      li.append(el('span', '', p.name || p.id), tasto('×', 'btn btn-sm btn-ghost', () => { scelta.pezzi = scelta.pezzi.filter((x) => x !== p.id); disegna(); }, `Togli ${p.name}`));
      return li;
    });
    $('inv-pezzi').replaceChildren(...chip);
    if (!mioTesto) $('inv-testo').value = testoPronto();
    const quanti = visibili().filter((p) => T.vaBene(p, marca(), modello())).length;
    $('inv-conto').textContent = scelta.cosa === 'macchina' && marca() ? (quanti === 1 ? 'Vedrà 1 pezzo.' : `Vedrà ${quanti} pezzi.`) : scelta.cosa === 'tutto' ? `Vedrà ${quanti === 1 ? 'un pezzo' : `tutti i ${quanti} pezzi`} in vetrina.` : '';
    $('inv-sito-box').classList.toggle('hidden', !!sito());
    passo(false);
  }
  function passo(due) {
    const era = !$('inv-due').classList.contains('hidden');
    if (era === due || !window.PVMotion || $('invia-modal').classList.contains('hidden')) { mostraPasso(due); return; }
    window.PVMotion.cambia($('invia-form').querySelector('.modal-body'), () => mostraPasso(due), due ? '#inv-due' : '#inv-uno', due ? 1 : -1);
  }
  function mostraPasso(due) {
    $('inv-uno').classList.toggle('hidden', due);
    $('inv-due').classList.toggle('hidden', !due);
    $('btn-inv-crea').classList.toggle('hidden', due);
    $('btn-inv-indietro').classList.toggle('hidden', !due);
  }

  function cercaPezzi() {
    const q = $('inv-cerca').value.trim().toLowerCase();
    const box = $('inv-trovati');
    if (!q) { box.classList.add('hidden'); return; }
    const l = visibili().filter((p) => !scelta.pezzi.includes(p.id) && [p.id, p.name, p.brand, p.model, T.ricerca(p)].filter(Boolean).join(' ').toLowerCase().includes(q)).slice(0, 7);
    box.replaceChildren(...l.map((p) => {
      const b = tasto('', 'inv-trovato', () => { scelta.pezzi.push(p.id); $('inv-cerca').value = ''; box.classList.add('hidden'); disegna(); $('inv-cerca').focus(); });
      b.append(el('strong', '', p.name || p.id), el('small', '', [p.brand, p.model].filter(Boolean).join(' ')));
      return b;
    }));
    if (!l.length) box.append(el('p', 'form-hint', 'Nessun pezzo in vetrina con questo nome.'));
    box.classList.remove('hidden');
  }

  function apriInvio({ pezzi = [], marca: m = '', modello: mo = '' } = {}) {
    const buoni = pezzi.filter((id) => visibili().some((p) => p.id === id));
    if (pezzi.length && !buoni.length) { showToast('Questo progetto non è in vetrina: è ancora in lavorazione o segnato "Da sistemare".', 'info'); return; }
    scelta = { cosa: buoni.length ? 'pezzi' : m ? 'macchina' : 'tutto', pezzi: buoni.slice(0, 60), marca: m, modello: mo };
    mioTesto = false;
    fatto = null;
    ['inv-nome', 'inv-contatto', 'inv-cerca', 'inv-marca', 'inv-modello', 'inv-sito'].forEach((id) => { $(id).value = ''; });
    $('inv-errore').textContent = '';
    const nomi = Array.from(new Set(state.printQueue.map((j) => String((j && j.client) || '').trim()).concat(state.richieste.map((r) => r.nome)).filter(Boolean)));
    $('inv-clienti').replaceChildren(...nomi.slice(0, 80).map((n) => Object.assign(el('option'), { value: n })));
    disegna();
    openModal('invia-modal');
    ricordaSito().catch(() => { /* si riprova alla prossima apertura */ });
    mostraLink();
  }

  async function crea() {
    const err = (t) => { $('inv-errore').textContent = t; };
    err('');
    if (scelta.cosa === 'macchina' && !marca()) { err('Scegli la marca della macchina.'); $('inv-marca').focus(); return; }
    if (scelta.cosa === 'pezzi' && !scelta.pezzi.length) { err('Aggiungi almeno un pezzo.'); $('inv-cerca').focus(); return; }
    if (!sito()) {
      const s = pulisci($('inv-sito').value);
      if (!s) { err('Scrivi l\'indirizzo in cui hai pubblicato PartVault.'); $('inv-sito').focus(); return; }
      state.settings.vetrinaIndirizzo = s;
      if (A.titolare()) DriveSync.toccaComuni(state.settings, ['vetrinaIndirizzo']);
      await A.saveSettings();
    }
    const b = $('btn-inv-crea');
    b.disabled = true;
    b.textContent = 'Creo il link…';
    try {
      await accendi();
      const testo = $('inv-testo').value.trim();
      const generico = scelta.cosa === 'tutto' && !cliente() && !mioTesto;
      const codice = generico ? '' : await Drive.creaLink(state.settings, {
        nome: cliente(), marca: marca(), modello: modello(), messaggio: mioTesto ? testo : '', pezzi: pezziScelti().map((p) => DriveSync.makePublicPartId(p.id))
      });
      const url = indirizzo(codice);
      const saluto = cliente() ? `Ciao ${cliente().split(/\s+/)[0]},\n` : '';
      fatto = { url, contatto: $('inv-contatto').value.trim(), testo: `${saluto}${testo}\n${url}` };
      $('inv-url').textContent = url.replace(/^https?:\/\//, '');
      $('inv-corto').classList.toggle('hidden', corto() || !A.titolare());
      passo(true);
      const tela = await cartolina({ url, cliente: cliente(), marca: marca(), modello: modello(), pezzi: pezziScelti() });
      fatto.cartolina = await new Promise((ok) => tela.toBlob(ok, 'image/jpeg', 0.9));
      tela.setAttribute('role', 'img');
      tela.setAttribute('aria-label', 'Cartolina con il QR da inquadrare');
      $('inv-cartolina').replaceChildren(tela);
      $('btn-inv-condividi').classList.toggle('hidden', !(navigator.canShare && navigator.canShare({ files: [file()] })));
      mostraLink();
    } catch (e) { err((e && e.message) || 'Il link non è stato creato. Riprova.'); } finally { b.disabled = false; b.textContent = 'Crea il link'; }
  }
  const file = () => new File([fatto.cartolina], 'Vetrina.jpg', { type: 'image/jpeg' });
  function numeroWa(t) {
    const n = String(t || '').replace(/[^\d+]/g, '').replace(/^00/, '+');
    return n.startsWith('+') ? n.slice(1) : /^3\d{8,9}$/.test(n) ? '39' + n : '';
  }
  async function copia(testo, detto) {
    try { await navigator.clipboard.writeText(testo); showToast(detto, 'success'); } catch { showToast('Non riesco a copiare: seleziona il link e copialo a mano.', 'error'); }
  }

  // ---------- Link già mandati ----------
  async function mostraLink() {
    const box = $('inv-mandati');
    box.classList.add('hidden');
    if ((state.settings.syncEngine || 'bridge') !== 'bridge' || !DriveSync.hasBridgeConfigured(state.settings) || navigator.onLine === false) return;
    let l;
    try {
      const info = await DriveSync.getBridgeInfo(state.settings);
      if (!info.linkCliente || !permesso() || !sito()) return;
      l = await Drive.link(state.settings);
    } catch { return; } // l'elenco è un di più: la finestra funziona anche senza
    box.classList.toggle('hidden', !l.length);
    box.querySelector('summary').textContent = `Link già mandati (${l.length})`;
    box.querySelector('ul').replaceChildren(...l.slice(0, 60).map((x) => {
      const li = el('li');
      const chi = el('span');
      const cosa = x.pezzi.length ? (x.pezzi.length === 1 ? '1 pezzo' : `${x.pezzi.length} pezzi`) : [x.marca, x.modello].filter(Boolean).join(' ') || 'tutta la vetrina';
      chi.append(el('strong', '', x.nome || 'Senza nome'), el('small', '', `${cosa}, ${new Date(x.creato).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`));
      li.append(chi, tasto('Copia', 'btn btn-sm', () => copia(indirizzo(x.codice), 'Link copiato.')), tasto('Togli', 'btn btn-sm btn-ghost', async () => {
        if (!await showConfirm({ title: 'Togliere questo link?', message: `${x.nome || 'Chi lo ha ricevuto'} vedrà ancora la vetrina, ma non più i pezzi scelti per lui.`, okText: 'Togli' })) return;
        try { await Drive.togliLink(state.settings, x.codice); li.remove(); } catch (e) { showToast((e && e.message) || 'Non riesco a toglierlo adesso.', 'error'); }
      }));
      return li;
    }));
  }

  // ---------- Cartolina ----------
  const carica = (src) => new Promise((ok) => { if (!src) { ok(null); return; } const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  async function immagineDi(p) {
    const resa = await carica(await window.PVImmagini.indirizzo(p, 'foto'));
    if (resa) return { img: resa, foto: false };
    const c = A.getCoverPhotoRef(p);
    const f = c ? await carica(await A.getPhotoUrl(c.id)) : null;
    return f ? { img: f, foto: true } : null;
  }
  function righe(x, testo, largo, quante) {
    const out = [''];
    for (const w of testo.split(/\s+/)) {
      const prova = (out[out.length - 1] + ' ' + w).trim();
      if (x.measureText(prova).width <= largo || !out[out.length - 1]) out[out.length - 1] = prova; else out.push(w);
    }
    if (out.length > quante) { out.length = quante; out[quante - 1] = out[quante - 1].replace(/.{0,2}$/, '…'); }
    return out;
  }
  function tondo(x, a, b, w, h, r) { x.beginPath(); x.roundRect(a, b, w, h, r); }

  /** Un'immagine sola da mandare o far inquadrare. Senza url è l'anteprima del link: orizzontale e senza QR. */
  async function cartolina({ url = '', cliente: chi = '', marca: ma = '', modello: mo = '', pezzi = [] }) {
    await Promise.all(['720 40px Archivo', '560 40px Archivo'].map((f) => document.fonts.load(f))).catch(() => { /* si usa quello che c'è */ });
    const largo = !url;
    const W = largo ? 1200 : 1080;
    const H = largo ? 630 : 1350;
    const t = document.createElement('canvas');
    t.width = W;
    t.height = H;
    const x = t.getContext('2d');
    x.fillStyle = '#0b1520';
    x.fillRect(0, 0, W, H);
    const cx = largo ? 860 : W / 2;
    const cy = largo ? 330 : 500;
    const g = x.createRadialGradient(cx, cy, 20, cx, cy, largo ? 460 : 640);
    g.addColorStop(0, '#34506a');
    g.addColorStop(0.45, '#1b3145');
    g.addColorStop(1, 'rgba(11,21,32,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);

    // I pezzi: quelli scelti, altrimenti i primi che vanno bene
    const candidati = (pezzi.length ? pezzi : visibili().filter((p) => T.vaBene(p, ma, mo)).sort((a, b) => (b.giro ? 1 : 0) - (a.giro ? 1 : 0))).slice(0, 12);
    const imm = [];
    for (const p of candidati) { const i = await immagineDi(p); if (i) imm.push(i); if (imm.length === 3) break; }
    const metti = (i, a, b, lato) => {
      if (!i.foto) { x.drawImage(i.img, a - lato / 2, b - lato / 2, lato, lato); return; }
      x.save();
      tondo(x, a - lato * 0.38, b - lato * 0.38, lato * 0.76, lato * 0.76, 36);
      x.clip();
      const k = Math.max(lato * 0.76 / i.img.width, lato * 0.76 / i.img.height);
      x.drawImage(i.img, a - i.img.width * k / 2, b - i.img.height * k / 2, i.img.width * k, i.img.height * k);
      x.restore();
    };
    const lato = largo ? 560 : 760;
    if (imm.length === 1) metti(imm[0], cx, cy, lato);
    else if (imm.length === 2) { metti(imm[1], cx + lato * 0.3, cy - lato * 0.14, lato * 0.6); metti(imm[0], cx - lato * 0.22, cy + lato * 0.1, lato * 0.78); } else if (imm.length) {
      metti(imm[1], cx - lato * 0.36, cy - lato * 0.18, lato * 0.54);
      metti(imm[2], cx + lato * 0.36, cy - lato * 0.18, lato * 0.54);
      metti(imm[0], cx, cy + lato * 0.14, lato * 0.76);
    }

    // Marchio
    const m = largo ? 64 : 72;
    const logo = await carica(state.settings.customLogo || 'icons/icon-192.png');
    x.textBaseline = 'middle';
    if (logo) { x.save(); tondo(x, m, m - 8, 60, 60, 16); x.clip(); x.drawImage(logo, m, m - 8, 60, 60); x.restore(); }
    x.fillStyle = '#eaf0f5';
    x.font = '640 34px Archivo, sans-serif';
    x.fillText(state.settings.companyName || 'PartVault Studio', m + (logo ? 78 : 0), m + 23, largo ? 420 : 760);

    // La larghezza del carattere si dà dopo: scrivere font la riporta a quella normale
    const titoloDa = (px) => { x.font = `720 ${px}px Archivo, sans-serif`; if ('fontStretch' in x) x.fontStretch = 'expanded'; x.letterSpacing = `${(-px * 0.034).toFixed(1)}px`; x.fillStyle = '#eaf0f5'; };
    const testoDa = (peso, px, tinta) => { x.font = `${peso} ${px}px Archivo, sans-serif`; x.letterSpacing = '0px'; x.fillStyle = tinta; };
    const macchina = [ma, mo].filter(Boolean).join(' ');
    const titolo = pezzi.length === 1 ? pezzi[0].name : macchina ? `Ricambi per ${macchina}` : pezzi.length ? 'I pezzi per te' : 'Che macchina hai?';
    if (largo) {
      titoloDa(74);
      righe(x, titolo, 540, 3).forEach((r, i) => x.fillText(r, m, 268 + i * 76));
      testoDa(480, 30, '#a9bac8');
      x.fillText('Ricambi stampati in 3D, anche su misura.', m, H - 74, 620);
      return t;
    }
    const QR = 292;
    const qy = H - 72 - QR;
    x.fillStyle = '#ffffff';
    tondo(x, W - 72 - QR, qy, QR, QR, 32);
    x.fill();
    if (new TextEncoder().encode(url).length <= QRCodeGen.MASSIMO) {
      const q = QRCodeGen.encodeMatrix(url);
      const u = Math.floor((QR - 36) / q.length);
      const o = Math.round((QR - u * q.length) / 2);
      x.fillStyle = '#0b1520';
      q.forEach((r, i) => r.forEach((v, j) => { if (v === 2) x.fillRect(W - 72 - QR + o + j * u, qy + o + i * u, u, u); }));
    }
    const sx = 72;
    const spazio = W - 72 * 2 - QR - 44;
    let corpo = 72;
    let l;
    do { titoloDa(corpo); l = righe(x, titolo, spazio, 4); corpo -= 6; } while ((l.length > 3 || l.some((r) => x.measureText(r).width > spazio)) && corpo > 42);
    const alto = (corpo + 6) * 1.04;
    let y = H - 72 - 46 - (l.length - 0.5) * alto;
    if (chi) {
      testoDa(560, 36, '#e9b44c');
      x.fillText(`Per ${chi}`, sx, y - alto * 0.5 - 34, spazio);
      titoloDa(corpo + 6);
    }
    for (const r of l) { x.fillText(r, sx, y); y += alto; }
    testoDa(480, 30, '#a9bac8');
    x.fillText('Inquadra il codice per vederli.', sx, H - 72 - 15, spazio);
    return t;
  }

  // ---------- Link corto: due file da caricare una volta accanto a catalogo.html ----------
  const html = (v) => String(v || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function paginaCorta() {
    const nome = state.settings.companyName || 'PartVault Studio';
    const titolo = `${nome}: ricambi stampati in 3D`;
    const testo = state.settings.catalogSubtitle || 'Dimmi che macchina hai: ti mostro i ricambi che vanno bene. Quello che manca lo facciamo su misura.';
    return `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${html(titolo)}</title>
<meta name="description" content="${html(testo)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${html(titolo)}">
<meta property="og:description" content="${html(testo)}">
<meta property="og:url" content="${html(sito())}vetrina.html">
<meta property="og:image" content="${html(sito())}vetrina.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0B1520">
<style>html{background:#0b1520}</style>
<script>
// Creato da PartVault Studio. Contiene solo il permesso di guardare la vetrina.
location.replace('catalogo.html' + (/^\\?[A-Z0-9]{8}/.test(location.search) ? '?v=' + location.search.slice(1, 9) : '') + '#k=${permesso()}');
</script>
</head>
<body></body>
</html>
`;
  }
  function scarica(blob, nome) {
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function preparaCorto() {
    try {
      await accendi();
      if (!sito()) { showToast('Scrivi prima l\'indirizzo della vetrina.', 'info'); $('s-vetrina-indirizzo').focus(); return; }
      const t = await cartolina({});
      scarica(new Blob([paginaCorta()], { type: 'text/html;charset=utf-8' }), 'vetrina.html');
      const img = await new Promise((ok) => t.toBlob(ok, 'image/jpeg', 0.88));
      setTimeout(() => scarica(img, 'vetrina.jpg'), 400);
      statoOnline('Caricali su GitHub accanto a catalogo.html, poi premi "Controlla".');
    } catch (err) { statoOnline((err && err.message) || 'Non riesco a preparare i file.', true); }
  }
  async function controllaCorto() {
    const s = state.settings;
    if (!permesso() || !sito()) { statoOnline('Prima attiva la vetrina e scrivi il suo indirizzo.', true); return; }
    try {
      const r = await fetch(`${sito()}vetrina.html?${Date.now()}`, { cache: 'no-store' });
      const si = r.ok && (await r.text()).includes(`#k=${permesso()}`);
      if (!si) { statoOnline(r.ok ? 'C\'è un vetrina.html di un collegamento precedente: carica quello nuovo.' : 'vetrina.html non c\'è ancora. GitHub ci mette un minuto o due dopo il caricamento.', true); return; }
      s.vetrinaCorta = permesso();
      DriveSync.toccaComuni(s, ['vetrinaCorta']);
      await A.saveSettings();
      await A.markPendingSync();
      statoOnline(`Link corto attivo: ${indirizzo()}`);
    } catch { statoOnline('Non riesco a raggiungere la pagina da qui. Se l\'app è quella sul computer, fai il controllo dal sito.', true); }
  }

  // ---------- Impostazioni → Vetrina ----------
  function statoOnline(testo, male = false) { $('vetrina-stato').textContent = testo; $('vetrina-stato').classList.toggle('male', male); }
  function mostraVetrina() {
    const s = state.settings;
    if ($('s-vetrina-indirizzo') !== document.activeElement) $('s-vetrina-indirizzo').value = s.vetrinaIndirizzo || (nelBrowser() && !locale() ? sito() : '');
    statoOnline(corto() ? `Link corto attivo: ${indirizzo()}` : s.publicCatalogToken ? 'Attiva. Senza link corto l\'indirizzo è lungo e su WhatsApp arriva senza immagine.' : 'Non ancora attiva.');
    $('btn-vetrina-accendi').classList.toggle('hidden', !!s.publicCatalogToken && s.vetrinaAccesa === s.publicCatalogToken);
    if ($('s-public-catalog-token') !== document.activeElement) $('s-public-catalog-token').value = s.publicCatalogToken || '';
    immaginiMancanti();
    mostraInformativa();
    mostraPosta();
    A.statiImpostazioni();
  }
  function immaginiMancanti() {
    const n = window.PVImmagini ? window.PVImmagini.mancanti().length : 0;
    const fatte = state.parts.filter((p) => p.giro && p.giro.box).length;
    $('vetrina-immagini').textContent = !n ? (fatte ? `Tutti i progetti con un file 3D hanno le loro immagini (${fatte}).` : 'Aggiungi un file .3mf o .stl a un progetto: le immagini si creano da sole.')
      : n === 1 ? 'A un progetto mancano le immagini.' : `Mancano a ${n} progetti.`;
    $('btn-vetrina-immagini').classList.toggle('hidden', !n || window.PVImmagini.inCorso());
    if (n) $('btn-vetrina-immagini').textContent = n === 1 ? 'Crea le immagini' : `Crea le immagini per ${n} progetti`;
  }
  async function creaImmagini() {
    const b = $('btn-vetrina-immagini');
    const stop = $('btn-vetrina-ferma');
    b.classList.add('hidden');
    stop.classList.remove('hidden');
    stop.disabled = false;
    const r = await window.PVImmagini.fai(null, (i, n, p) => { $('vetrina-immagini').textContent = `${i + 1} di ${n}: ${p.name || p.id}`; });
    stop.classList.add('hidden');
    immaginiMancanti();
    const male = r.fallite.length ? ` Non riuscite: ${r.fallite.slice(0, 4).map((f) => `${f.id} (${f.perche})`).join(', ')}.` : '';
    showToast(`${r.fermata ? 'Fermato. ' : ''}${r.fatte === 1 ? 'Immagini create per 1 progetto.' : `Immagini create per ${r.fatte} progetti.`}${male}`, r.fallite.length ? 'error' : 'success');
  }
  // Uno o più indirizzi, separati da virgola o spazio
  const posta = (t) => String(t || '').split(/[\s,;]+/).filter((x) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(x)).slice(0, 5);
  function statoAvvisi(testo, male = false) { $('avvisi-stato').textContent = testo; $('avvisi-stato').classList.toggle('male', male); }
  /** L'ultima email che lo script non è riuscito a mandare, finché non ne parte un'altra. */
  function mostraPosta() {
    const k = state.postaFerma;
    if (k) statoAvvisi(`Le email non partono dal ${new Date(k.at).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}. ${k.error}`, true);
    else if ($('avvisi-stato').classList.contains('male')) statoAvvisi($('avvisi-stato').dataset.nota);
  }
  async function provaAvvisi() {
    const l = posta($('s-avvisi-email').value);
    if (!l.length) { if (!$('s-avvisi-email').value.trim()) statoAvvisi('Scrivi prima un indirizzo.', true); $('s-avvisi-email').focus(); return; } // se è sbagliato lo dice già il campo
    const b = $('btn-avvisi-prova');
    b.disabled = true;
    statoAvvisi('Mando la prova…');
    try {
      if ((state.settings.syncEngine || 'bridge') !== 'bridge' || !DriveSync.hasBridgeConfigured(state.settings)) throw new Error('Gli avvisi li manda lo script Google: collegalo in Impostazioni → Google Drive.');
      let info = await DriveSync.getBridgeInfo(state.settings);
      if (!info.avvisi) info = await DriveSync.getBridgeInfo(state.settings, { force: true });
      if (!info.avvisi) throw new Error(`Lo script Google è ancora il ${info.version}: per gli avvisi serve ripubblicarlo (Impostazioni → Google Drive).`);
      await window.PVArchivioDrive.provaAvviso(state.settings, l.join(', '));
      state.postaFerma = null;
      statoAvvisi(`Mandata a ${l.join(', ')}. Se non arriva in un minuto, guarda nello spam.`);
    } catch (err) { statoAvvisi((err && err.message) || 'La prova non è partita.', true); } finally { b.disabled = false; }
  }
  /** Sotto i campi si legge l'informativa com'è adesso, prima di salvare. */
  function mostraInformativa() {
    const v = (id) => $(id).value.trim();
    $('vetrina-informativa').innerHTML = window.PVVetrina.informativa({
      nome: state.settings.companyName || '', titolare: v('s-vetrina-titolare'), privacy: v('s-vetrina-privacy'), mesi: Number(v('s-richieste-mesi')) || 0, avvisi: posta(v('s-avvisi-email')).length > 0,
      email: v('s-vetrina-email'), telefono: v('s-vetrina-telefono'), citta: v('s-vetrina-citta')
    });
  }
  // I tre campi che non si salvano così come sono scritti
  function leggiAvvisi(t) {
    const l = posta(t);
    if (String(t).trim() && !l.length) throw new Error('Questo indirizzo email non è valido.');
    return l.join(', ');
  }
  function leggiIndirizzo(t) {
    const ind = pulisci(t);
    if (String(t).trim() && !/\./.test(ind)) throw new Error('Questo indirizzo non è valido.');
    return Object.assign({ vetrinaIndirizzo: ind }, ind !== (state.settings.vetrinaIndirizzo || '') ? { vetrinaCorta: '' } : {});
  }
  async function leggiPermesso(t) {
    const nuovo = String(t).trim();
    const ora = state.settings.publicCatalogToken || '';
    if (nuovo === ora) return null;
    if (ora && !await showConfirm({ title: 'Cambiare il permesso?', message: 'I link già mandati ai clienti smettono di funzionare.', okText: 'Cambia' })) { $('s-public-catalog-token').value = ora; return null; }
    return { publicCatalogToken: nuovo, vetrinaAccesa: '' };
  }

  // Come un link premuto a mano: nell'app sul computer lo raccoglie bambu_bridge.js
  function apriPosta(url) { const a = el('a'); a.href = url; document.body.append(a); a.click(); a.remove(); }

  function eventiInvio() {
    $('avvisi-stato').dataset.nota = $('avvisi-stato').textContent;
    $('inv-cosa').addEventListener('click', (e) => { const b = e.target.closest('[data-cosa]'); if (b) { scelta.cosa = b.dataset.cosa; disegna(); } });
    $('inv-marca').addEventListener('change', () => { scelta.modello = ''; $('inv-modello').value = ''; disegna(); });
    $('inv-modello').addEventListener('change', disegna);
    $('inv-cerca').addEventListener('input', cercaPezzi);
    $('inv-testo').addEventListener('input', () => { mioTesto = !!$('inv-testo').value.trim(); });
    $('invia-form').addEventListener('submit', (e) => { e.preventDefault(); if ($('inv-due').classList.contains('hidden')) crea(); });
    $('btn-inv-indietro').addEventListener('click', () => passo(false));
    $('btn-inv-wa').addEventListener('click', () => window.open(`https://wa.me/${numeroWa(fatto.contatto)}?text=${encodeURIComponent(fatto.testo)}`, '_blank', 'noopener'));
    $('btn-inv-mail').addEventListener('click', () => { apriPosta(`mailto:${/@/.test(fatto.contatto) ? encodeURIComponent(fatto.contatto) : ''}?subject=${encodeURIComponent(`Ricambi ${state.settings.companyName || ''}`.trim())}&body=${encodeURIComponent(fatto.testo)}`); });
    $('btn-inv-copia').addEventListener('click', () => copia(fatto.url, 'Link copiato.'));
    $('btn-inv-salva').addEventListener('click', () => { if (fatto.cartolina) scarica(fatto.cartolina, `Vetrina${cliente() ? ` ${cliente().replace(/[^\p{L}\p{N} ]/gu, '')}` : ''}.jpg`); });
    $('btn-inv-condividi').addEventListener('click', () => { navigator.share({ files: [file()], text: fatto.testo }).catch((err) => { if (!err || err.name !== 'AbortError') showToast('La condivisione non è partita: usa WhatsApp o copia il link.', 'info'); }); });
    $('btn-inv-corto').addEventListener('click', () => { closeModal('invia-modal'); window.PVApp.switchView('settings'); A.vaiImpostazione('btn-vetrina-corto'); });
    $('btn-avvisi-prova').addEventListener('click', provaAvvisi);
    ['s-avvisi-email', 's-vetrina-titolare', 's-vetrina-privacy', 's-richieste-mesi', 's-vetrina-email', 's-vetrina-telefono', 's-vetrina-citta'].forEach((id) => $(id).addEventListener('input', mostraInformativa));
    $('btn-vetrina-invia').addEventListener('click', () => apriInvio());
    $('btn-vetrina-apri').addEventListener('click', async () => { try { await accendi(); if (!sito()) throw new Error('Scrivi prima l\'indirizzo della vetrina.'); window.open(indirizzo(), '_blank', 'noopener'); mostraVetrina(); } catch (err) { statoOnline(err.message, true); } });
    $('btn-vetrina-accendi').addEventListener('click', async () => { statoOnline('Attivo la vetrina…'); try { await accendi(); mostraVetrina(); if (!corto()) $('btn-vetrina-corto').closest('details').open = true; } catch (err) { statoOnline(err.message, true); } });
    $('btn-vetrina-corto').addEventListener('click', preparaCorto);
    $('btn-vetrina-controlla').addEventListener('click', controllaCorto);
    $('btn-vetrina-immagini').addEventListener('click', creaImmagini);
    $('btn-vetrina-ferma').addEventListener('click', () => { window.PVImmagini.ferma(); $('btn-vetrina-ferma').disabled = true; });
  }

  // Per gli altri file
  Object.assign(A, { apriInvio, eventiInvio, leggiAvvisi, leggiIndirizzo, leggiPermesso, mostraPosta, mostraVetrina, sito });
  window.PVInvio = { ultimo: () => (fatto ? fatto.url : '') };
})();
