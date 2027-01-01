/*
 * PartVault Studio — cosa succede dopo aver inquadrato un'etichetta
 *
 * Chi inquadra un pezzo o una bobina è in piedi davanti allo scaffale: gli servono i pulsanti, non il modulo per modificare
 * la scheda. Qui c'è una scheda sola, breve, che sale sopra la fotocamera ancora accesa:
 *  - pezzo: −1 / +1, chi lo aspetta (Avvia, Finita, Consegna), Stampa, Nuovo ordine;
 *  - bobina: quanto resta, Pesa, Usa questa.
 * Chiudendola si torna a inquadrare, e si passa al prossimo. La fotocamera la tiene pwa.js.
 */
(() => {
  'use strict';

  const A = window.PVInterno;
  const { $, closeModal, el, getActiveFilaments, hasStockTracking, impegnati, isPartLowStock, miniatura, openModal, state, tasto } = A;
  const OR = window.PVOrdini;
  const n0 = (v) => Math.max(0, parseInt(v || 0, 10) || 0);
  const aperta = () => !$('rapida-modal').classList.contains('hidden');
  let che = null; // { tipo: 'pezzo' | 'bobina' | 'quale' | 'niente', id, ids, codice, prima }

  // ---------- Di chi è il codice ----------
  async function cerca(codice) {
    const c = String(codice).trim();
    const q = c.toLowerCase();
    const pezzo = (id) => state.parts.find((x) => !x.deleted && x.id.toLowerCase() === id.toLowerCase());
    if (pezzo(c)) return { tipo: 'pezzo', id: pezzo(c).id };
    const mie = getActiveFilaments().filter((f) => [f.code, f.codicePrima].some((x) => String(x || '').toLowerCase() === q));
    if (mie.length === 1) return { tipo: 'bobina', id: mie[0].id };
    if (mie.length > 1) return { tipo: 'quale', ids: mie.map((f) => f.id) };
    const conBarre = A.findFilamentByBarcode(c);
    if (conBarre) return { tipo: 'bobina', id: conBarre.id };
    // Un'etichetta stampata prima che il progetto cambiasse codice
    let v = await PartDB.getPart(c.toUpperCase()).catch(() => null);
    for (let giri = 0; v && v.deleted && v.movedTo && giri < 20; giri++) v = await PartDB.getPart(v.movedTo);
    if (v && !v.deleted && pezzo(v.id)) return { tipo: 'pezzo', id: v.id, prima: c.toUpperCase() };
    return null;
  }

  /** true se se ne occupa la scheda rapida. Un codice a barre sconosciuto è di una bobina nuova: lo cerca filamenti.js. */
  async function schedaRapida(codice) {
    if (state.clientMode) return false;
    const trovato = await cerca(codice);
    if (!trovato && /^[0-9]{8,14}$/.test(String(codice).trim())) return false;
    che = Object.assign({ tipo: 'niente' }, trovato, { codice: String(codice).trim() });
    disegna();
    $('rapida-corpo').scrollTop = 0;
    $('rapida-prossimo').classList.toggle('hidden', !inquadrando());
    if (!aperta()) openModal('rapida-modal');
    $('rapida-modal').querySelector('.modal').focus({ preventScroll: true });
    return true;
  }
  const inquadrando = () => { const s = $('pwa-scan'); return !!s && !s.classList.contains('hidden'); };

  // Fine: si lascia anche la fotocamera. Serve pure quando un pulsante porta in un'altra parte dell'app
  function esci(poi) {
    closeModal('rapida-modal');
    if (window.PVScanActions && window.PVScanActions.chiudi) window.PVScanActions.chiudi();
    if (poi) poi();
  }
  const altro = (voci) => tasto('⋯', 'btn btn-ghost tasto-altro', (b) => A.openFilMenu(b, voci), 'Altre azioni');

  // ---------- Pezzo ----------
  const PASSI = { 'In stampa': 0, 'Pronto': 1, 'In coda': 2 };
  function ordiniDi(p) {
    const righe = OR.raggruppa(state.printQueue).flatMap((o) => o.aperte.filter((j) => j.partId === p.id).map((j) => ({ o, j })));
    return righe.sort((a, b) => PASSI[a.j.status] - PASSI[b.j.status] || String(a.o.consegna || '9').localeCompare(String(b.o.consegna || '9')));
  }
  function disegnaPezzo(p) {
    const stock = n0(p.stock);
    const contato = hasStockTracking(p);
    const presi = impegnati(p.id);
    const liberi = Math.max(0, stock - presi);
    const testa = [miniatura(p, 'mini grande'), titolo(p.name || p.id, [p.id, [p.brand, p.model].filter(Boolean).join(' ')].filter(Boolean).join(', '))];

    const corpo = [];
    if (che.prima) corpo.push(nota(`Questa etichetta è vecchia: ora il codice è ${p.id}.`, tasto('Stampa la nuova', 'btn btn-sm', () => A.printWarehouseQrLabels([p]))));

    const dove = String(p.stockLocation || '').trim();
    const conta = el('div', 'rapida-conta');
    const meno = tasto('−', 'rapida-passo', () => A.adjustPartStock(p.id, -1).then(disegna), `Uno in meno di ${p.name}`);
    meno.disabled = stock <= 0;
    const quanti = el('b', stock <= 0 && contato ? 'is-err' : '', contato ? String(stock) : '—');
    quanti.setAttribute('aria-live', 'polite');
    const numero = el('span', 'rapida-quanti');
    numero.append(quanti, el('small', '', 'a scaffale'));
    conta.append(meno, numero, tasto('+', 'rapida-passo', () => A.adjustPartStock(p.id, 1).then(disegna), `Uno in più di ${p.name}`));
    corpo.push(conta);

    const sotto = el('p', 'rapida-sotto');
    if (dove) sotto.append(el('span', 'rapida-dove', dove));
    if (presi) sotto.append(el('span', '', `${presi} ${presi === 1 ? 'impegnato' : 'impegnati'}, ${liberi} ${liberi === 1 ? 'libero' : 'liberi'}`));
    if (isPartLowStock(p)) sotto.append(el('span', liberi <= 0 ? 'is-err' : 'is-warn', 'da rifare'));
    if (sotto.childElementCount) corpo.push(sotto);

    const attesa = ordiniDi(p);
    if (attesa.length) {
      const box = el('div', 'lato-elenco');
      box.append(el('h4', '', 'Ordini con questo pezzo'));
      for (const { o, j } of attesa.slice(0, 4)) {
        const riga = el('div', 'rapida-ordine');
        const due = A.formatJobDueMeta(o.consegna, 'In coda');
        const chi = tasto('', 'lato-voce', () => esci(() => A.vediOrdine(j.id)));
        chi.append(el('span', '', `${o.cliente || (o.magazzino ? 'Per il magazzino' : 'Cliente da indicare')} ×${OR.pezzi(j)}`), el('small', due && due.diff < 0 ? 'is-err' : '', [j.status === 'Pronto' && j.fromStock ? 'Preso dallo scaffale' : j.status, due ? due.text : ''].filter(Boolean).join(', ')));
        riga.append(chi);
        // Un ordine si consegna quando è tutto pronto; prima, il pulsante manda avanti questo pezzo
        if (o.stato === 'pronto') riga.append(tasto(o.magazzino ? 'A scaffale' : 'Consegna', 'btn btn-sm btn-ok', () => A.consegnaRighe(o.aperte.map((x) => x.id))));
        else if (j.status !== 'Pronto') { const b = A.azioniRiga(j).pop(); b.classList.remove('btn-primary'); riga.append(b); }
        box.append(riga);
      }
      if (attesa.length > 4) box.append(el('p', 'rapida-sotto', `e altri ${attesa.length - 4}`));
      corpo.push(box);
    }

    const az = el('div', 'lato-azioni');
    az.append(
      tasto('Stampa', 'btn', () => A.apriOrdine({ magazzino: true, pezzi: [{ partId: p.id, qty: Math.max(1, n0(p.stockMin) * 2 - liberi) }] }), `Un ordine per rifare la scorta di ${p.name}`),
      tasto('Nuovo ordine', 'btn', () => A.apriOrdine({ pezzi: [{ partId: p.id, qty: 1 }] })),
      altro([
        { label: 'Carica o scarica', hint: 'Venduti al banco, scartati, contati', run: () => window.PVMagazzino.apriMovimenti('ricambio', p.id) },
        { label: 'Apri la scheda', hint: 'Prezzo, stampa, file', run: () => A.openPartSummaryModal(p.id) },
        { label: 'Etichetta QR', run: () => A.printWarehouseQrLabels([p]) },
        { label: 'Modifica il progetto', run: () => esci(() => A.openEditor(p.id)) }
      ]));
    corpo.push(az);
    return [testa, corpo];
  }

  // ---------- Bobina ----------
  const STATI = { 'in-uso': 'In uso', 'aperta': 'Aperta', 'sigillata': 'Sigillata', 'esaurita': 'Finita' };
  function disegnaBobina(f) {
    const g = A.buildFilamentGroups(getActiveFilaments()).find((x) => x.rows.some((r) => r.f.id === f.id));
    const r = g.rows.find((x) => x.f.id === f.id);
    const disco = el('span', 'pv-bobina rapida-disco');
    disco.setAttribute('aria-hidden', 'true');
    disco.style.setProperty('--c', f.colorHex || '#6b7280');
    disco.style.setProperty('--q', String(r.m.pct));
    const testa = [disco, titolo(f.colorName || f.type || 'Bobina', [f.type, f.model].filter(Boolean).join(', '))];

    const resta = el('div', 'rapida-resta');
    resta.append(el('b', r.m.remaining <= 0 ? 'is-err' : r.m.level !== 'ok' ? 'is-warn' : '', `${Math.round(r.m.remaining)} g`), el('span', '', `su ${Math.round(r.m.initial)}`));
    const barra = el('span', 'fg-spool-track');
    const piena = el('span', 'fg-spool-fill' + (r.m.level !== 'ok' ? ` ${r.m.level}` : ''));
    piena.style.width = `${r.m.pct}%`;
    barra.append(piena);
    const sotto = el('p', 'rapida-sotto');
    if (f.location) sotto.append(el('span', 'rapida-dove', f.location));
    sotto.append(el('span', r.state === 'in-uso' ? 'is-warn' : '', STATI[r.state]), el('span', '', f.code));
    const altre = g.rows.filter((x) => x.f.id !== f.id && x.state !== 'esaurita');
    if (altre.length) sotto.append(el('span', '', `${altre.length === 1 ? 'ce n\'è un\'altra uguale' : `ce ne sono altre ${altre.length} uguali`}, ${Math.round(altre.reduce((n, x) => n + x.m.remaining, 0))} g`));

    const az = el('div', 'lato-azioni');
    az.append(tasto('Pesa', 'btn', () => A.openWeighSpoolModal({ mode: 'direct', filId: f.id }), 'Aggiorna i grammi pesando la bobina'));
    if (r.state !== 'in-uso' && r.state !== 'esaurita') az.append(tasto('Usa questa', 'btn', () => A.setFilamentSpoolInUse(f.id).then(disegna), 'Segna come bobina montata: i consumi partono da qui'));
    az.append(altro([
      { label: 'Movimenti', hint: 'Consumi, pesate, stampe fallite', run: () => window.PVMagazzino.apriMovimenti('bobina', f.id) },
      { label: 'Etichetta QR', run: () => A.printFilamentQrLabels([f]) },
      { label: 'Tutte le bobine uguali', run: () => esci(() => { A.vaiMagazzino('bobine'); A.openFilamentDetail(g.key); }) },
      { label: 'Modifica la bobina', hint: 'Dati, acquisto, posto', run: () => A.openFilamentModal(f.id, false) }
    ]));
    return [testa, [resta, barra, sotto, az]];
  }

  // ---------- Codice vecchio di due bobine, o di nessuno ----------
  function disegnaQuale() {
    const box = el('div', 'lato-elenco');
    for (const id of che.ids) {
      const f = getActiveFilaments().find((x) => x.id === id);
      if (!f) continue;
      const v = tasto('', 'lato-voce', () => { che = { tipo: 'bobina', id: f.id, codice: che.codice }; disegna(); });
      v.append(el('span', '', `${f.colorName || ''} ${f.type || ''}`.trim()), el('small', '', [f.model, f.location, f.code].filter(Boolean).join(', ')));
      box.append(v);
    }
    return [[titolo('Quale bobina è?', `L'etichetta ${che.codice} vale per più di una`)], [box]];
  }
  function disegnaNiente() {
    const az = el('div', 'lato-azioni');
    az.append(tasto('Cerca nei progetti', 'btn', () => esci(() => {
      A.switchView('catalog');
      const i = $('search-input');
      i.readOnly = false;
      i.dataset.pvAllowSearchProgrammatic = '1'; // la ricerca scarta il testo che non ha scritto una persona
      i.value = che.codice;
      i.dispatchEvent(new Event('input', { bubbles: true }));
      setTimeout(() => { delete i.dataset.pvAllowSearchProgrammatic; }, 300);
    })));
    return [[titolo('Codice non trovato', che.codice)], [el('p', 'rapida-sotto', 'Nessun pezzo e nessuna bobina hanno questo codice. Se è un\'etichetta nuova, sincronizza e riprova.'), az]];
  }

  // ---------- Disegno ----------
  function titolo(nome, sotto) {
    const t = el('div', 'rapida-nome');
    const h = el('h3', '', nome);
    h.id = 'rapida-titolo';
    t.append(h, el('p', '', sotto));
    return t;
  }
  function nota(testo, b) {
    const n = el('div', 'rapida-nota');
    n.append(el('span', '', testo), b);
    return n;
  }
  function disegna() {
    if (!che) return;
    const p = che.tipo === 'pezzo' ? state.parts.find((x) => x.id === che.id && !x.deleted) : null;
    const f = che.tipo === 'bobina' ? getActiveFilaments().find((x) => x.id === che.id) : null;
    const [testa, corpo] = p ? disegnaPezzo(p) : f ? disegnaBobina(f) : che.tipo === 'quale' ? disegnaQuale() : disegnaNiente();
    // Il fuoco resta sul pulsante appena premuto: sotto, l'elenco si ridisegna
    const nome = $('rapida-modal').contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : '';
    $('rapida-testa').replaceChildren(...testa);
    $('rapida-corpo').replaceChildren(...corpo);
    const b = nome && $('rapida-corpo').querySelector(`[aria-label="${CSS.escape(nome)}"]`);
    if (b) b.focus({ preventScroll: true });
  }

  function eventiRapida() {
    $('rapida-fatto').addEventListener('click', () => esci());
    $('rapida-prossimo').addEventListener('click', () => {
      closeModal('rapida-modal');
      if (!inquadrando() && window.PVScanActions) window.PVScanActions.qr(); // spenta dal blocco schermo: si riaccende
    });
    $('rapida-modal').addEventListener('click', (e) => { if (e.target === $('rapida-modal')) closeModal('rapida-modal'); });
    // Una pesata, un ordine avviato, una modifica arrivata da un altro dispositivo: la scheda resta vera
    let t = 0;
    document.addEventListener('pv:dati', () => { clearTimeout(t); if (aperta()) t = setTimeout(() => { if (aperta()) disegna(); }, 60); });
  }

  // Per gli altri file
  Object.assign(A, { eventiRapida, schedaRapida });
})();
