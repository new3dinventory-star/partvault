/*
 * PartVault Studio — la sezione Ordini: elenco con il dettaglio di fianco, cosa stampare, storico.
 * Cosa sia un ordine lo decide conti_ordini.js, cosa succede toccando un pulsante ordini.js: qui si disegna.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const OR = window.PVOrdini;
  const {
    $, state, aBlocchi, apriFallita, apriRiga, avviaInsieme, completeJobOrder, computeJobsTotalValueEuro, consegnaRighe, disegnaNumeri, el, eliminaRighe,
    fineGiorno, findFilamentById, findPrinterById, formatGramsShort, formatJobDueMeta, formatMoney, formatPrintTime, getActivePrinters,
    getJobEstimatedMinutes, getJobWeightGrams, getPartMaterial, miniatura, mostraLato, nomeFilamento, nomePezzo, openPartSummaryModal,
    pianoOrdine, piattoFinito, PZ, quandoBreve, riordina, salvaComeKit, schermoLargo, showToast, tasto, updateJobStatus
  } = A;

  const SEZIONI = {
    ritardo: { nome: 'In ritardo', tono: 'err' },
    consegnare: { nome: 'Da consegnare', tono: 'ok' },
    lavorazione: { nome: 'In lavorazione', tono: '' },
    iniziare: { nome: 'Da iniziare', tono: '' }
  };
  const parte = (id) => state.parts.find((p) => p.id === id) || null;
  const valore = (o) => computeJobsTotalValueEuro(o.righe);
  const oggi = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const chi = (o) => (o.magazzino ? 'Per il magazzino' : o.cliente || 'Cliente da indicare');
  const pz = (n) => `${n} ${n === 1 ? 'pezzo' : 'pezzi'}`;
  const previste = () => (window.PVDashboard && window.PVDashboard.finiPreviste ? window.PVDashboard.finiPreviste() : new Map());
  const fineOrdine = (o, fini) => Math.max(0, ...o.aperte.map((j) => fini.get(j.id) || 0));

  function trovato(o) {
    const q = state.search.trim();
    if (!q) return true;
    const testo = [o.cliente, o.ref, o.rifCliente, o.nota].concat(o.righe.flatMap((j) => {
      const p = parte(j.partId);
      const f = findFilamentById(j.filamentId || (p && p.filamentId) || '');
      const s = findPrinterById(j.printerId || '');
      return [j.partId, j.partName, j.notes, j.bundleName, p && p.name, p && p.brand, p && p.model, p && window.PVAttrezzi.ricerca(p), f && `${f.code} ${nomeFilamento(f)}`, s && s.name];
    })).filter(Boolean).join(' ');
    return window.PVSearch && window.PVSearch.matchText ? window.PVSearch.matchText(q, testo) : testo.toLowerCase().includes(q.toLowerCase());
  }

  // Cosa contiene, in una riga: "2× Boccola, 1× Perno e altri 2"
  function riassunto(o) {
    const v = OR.voci(o);
    const nomi = v.slice(0, 2).map((x) => `${x.qty}× ${nomePezzo(x.righe[0])}`);
    return nomi.join(', ') + (v.length > 2 ? ` e ${v.length === 3 ? 'un altro' : `altri ${v.length - 2}`}` : '');
  }
  function barra(o) {
    const b = el('span', 'avanza');
    b.style.setProperty('--fatti', `${Math.round((o.fatti / o.pezzi) * 100)}%`);
    b.style.setProperty('--corso', `${Math.round(((o.fatti + o.inStampa) / o.pezzi) * 100)}%`);
    return b;
  }
  const aChePunto = (o) => (o.stato === 'chiuso' ? 'Consegnato' : o.stato === 'pronto' ? (o.consegnati ? `Restano ${o.pronti} da consegnare` : `${pz(o.pezzi)}, pronti`)
    : o.fatti ? `${o.fatti} di ${o.pezzi} pronti` : o.inStampa ? `${pz(o.pezzi)}, in stampa` : pz(o.pezzi));

  function apriDettaglio(o) {
    state.ordAperto = o ? o.righe[0].id : null;
    // L'elenco è già sullo schermo: si segna la riga e si apre il pannello, senza ridisegnare tutto
    const ora = o ? OR.diRiga(state.printQueue, state.ordAperto) : null;
    const righe = $('queue-list').querySelectorAll('.ord-riga');
    if (state.ordScheda !== 'stampa' && righe.length && !!ora === !!o) {
      righe.forEach((r) => {
        const si = !!ora && r.dataset.ordine === ora.chiave;
        r.classList.toggle('is-aperta', si);
        r.querySelector('.ord-apri').setAttribute('aria-expanded', String(si));
      });
      if (ora) disegnaDettaglio(ora, state.ordScheda === 'ordini' ? previste() : new Map());
      mostraLato('ord-banco', !!ora);
    } else renderQueueView();
    if (o && !schermoLargo()) { const l = $('ord-banco').querySelector('.lato'); l.scrollTop = 0; l.focus({ preventScroll: true }); }
  }

  // ================================================================== elenco degli ordini
  function pulsanteOrdine(o) {
    const pronte = o.aperte.filter((j) => j.status === 'Pronto').map((j) => j.id);
    if (o.stato === 'pronto') return tasto(o.magazzino ? 'A scaffale' : 'Consegna', 'btn btn-sm btn-ok', () => consegnaRighe(pronte));
    const coda = o.aperte.filter((j) => j.status === 'In coda');
    if (coda.length === 1 && !o.inStampa) return tasto('Avvia', 'btn btn-sm', () => updateJobStatus(coda[0].id, 'In stampa'), `Avvia la stampa di ${nomePezzo(coda[0])}`);
    const st = o.aperte.filter((j) => j.status === 'In stampa');
    if (st.length === 1 && !coda.length) {
      const pn = pianoOrdine(st[0]);
      return tasto(pn.contati && pn.attuale < pn.piatti ? 'Piatto finito' : 'Finita', 'btn btn-sm', () => piattoFinito(st[0].id), `La stampa di ${nomePezzo(st[0])} è finita`);
    }
    return null;
  }

  function vociMenu(o) {
    const una = o.righe[0];
    const pronte = o.aperte.filter((j) => j.status === 'Pronto').map((j) => j.id);
    return [
      { label: 'Modifica ordine', hint: 'Cliente, consegna, pezzi, prezzi', run: () => A.apriOrdine({ riga: una.id }) },
      pronte.length && o.stato !== 'pronto' ? { label: `Consegna i ${o.pronti} pronti`, hint: 'Il resto dell\'ordine resta aperto', run: () => consegnaRighe(pronte) } : null,
      { label: 'Riordina', hint: 'Un ordine nuovo uguale a questo', run: () => riordina(o.righe.map((j) => j.id)) },
      { label: 'Salva come Kit', hint: 'Per ritrovare questi pezzi insieme', run: () => salvaComeKit(o.righe, (OR.kitDi(o)[0] || {}).nome || `Kit ${o.cliente || nomePezzo(una)}`) },
      { label: 'Elimina ordine', danger: true, run: () => eliminaOrdine(o) }
    ];
  }
  async function eliminaOrdine(o) {
    const stampati = o.righe.filter((j) => !j.fromStock && j.status === 'Pronto').reduce((n, j) => n + OR.pezzi(j), 0);
    const fatto = await eliminaRighe(o.aperte.map((j) => j.id), {
      titolo: `Elimina l'ordine ${o.ref}`.trim(),
      messaggio: `${chi(o)}: ${riassunto(o)}.${stampati ? `\n\n${stampati === 1 ? 'Un pezzo è già stampato' : `${stampati} pezzi sono già stampati`} e non ${stampati === 1 ? 'verrà messo' : 'verranno messi'} a scaffale.` : ''}${o.consegnati ? '\n\nQuello già consegnato resta nello storico.' : ''}`
    });
    if (fatto) { state.ordAperto = null; renderQueueView(); }
  }

  /** Si apre toccando la riga dove si vuole; per tastiera e lettori di schermo il pulsante è il nome. */
  function apribile(r, o) {
    const apri = () => apriDettaglio(r.classList.contains('is-aperta') ? null : o);
    r.addEventListener('click', (e) => { if (!e.target.closest('button, a')) apri(); });
    const b = tasto(chi(o), 'ord-apri', apri);
    b.setAttribute('aria-label', `Ordine ${[o.ref, chi(o)].filter(Boolean).join(', ')}`);
    b.setAttribute('aria-expanded', String(r.classList.contains('is-aperta')));
    return b;
  }

  function rigaOrdine(o, fini) {
    const r = el('article', 'ord-riga' + (state.ordAperto && o.righe.some((j) => j.id === state.ordAperto) ? ' is-aperta' : ''));
    r.dataset.ordine = o.chiave;
    const apri = apribile(r, o);

    const foto = el('span', 'ord-foto');
    const v = OR.voci(o);
    v.slice(0, 3).forEach((x) => foto.append(miniatura(parte(x.partId))));
    foto.dataset.n = String(Math.min(3, v.length));

    const nome = el('div', 'ord-chi');
    const su = el('strong');
    su.append(apri);
    if (o.priorita !== 'normale') su.append(' ', el('span', `segno is-${o.priorita === 'urgente' ? 'err' : 'warn'}`, o.priorita === 'urgente' ? 'Urgente' : 'Alta'));
    if (o.inStampa && o.consegna && o.consegna < oggi()) su.append(' ', el('span', 'segno is-info', 'In stampa')); // il ritardo lo mette in un'altra parte dell'elenco
    const giu = el('small');
    if (o.ref) giu.append(el('span', 'ord-ref', o.ref));
    giu.append(el('span', '', riassunto(o)));
    nome.append(su, giu);

    const av = el('div', 'ord-avanza');
    av.append(el('span', o.stato === 'pronto' ? 'is-ok' : '', aChePunto(o)));
    if (o.stato !== 'pronto') av.append(barra(o));

    const due = formatJobDueMeta(o.consegna, 'In coda');
    const quando = el('div', 'ord-quando');
    const fine = o.stato === 'pronto' ? 0 : fineOrdine(o, fini);
    quando.append(el('strong', due && due.diff < 0 ? 'is-err' : due && due.diff <= 1 ? 'is-warn' : '', due ? due.text : 'Senza data'));
    if (fine && (!due || fine > fineGiorno(o.consegna))) {
      quando.append(el('small', due ? 'is-warn' : '', `pronto ${quandoBreve(fine)}`));
      quando.classList.add('con-pronto', due ? 'con-data' : 'senza-data');
    }
    if (o.ref) quando.append(el('small', 'solo-stretto', o.ref)); // sul telefono la sigla sta qui, e sopra c'è posto per i pezzi

    const euro = valore(o);
    const soldi = el('div', 'ord-euro', euro > 0 && !o.magazzino ? formatMoney(euro) : '');
    const az = el('div', 'ord-azioni');
    const b = pulsanteOrdine(o);
    if (b) az.append(b);
    az.append(tasto('⋯', 'btn btn-sm btn-ghost tasto-altro', (x) => A.openFilMenu(x, vociMenu(o)), 'Altre azioni'));
    r.append(foto, nome, av, quando, soldi, az);
    return r;
  }

  function disegnaElenco(host) {
    const tutti = OR.raggruppa(state.printQueue).filter((o) => o.aperte.length);
    const g = oggi();
    const visti = tutti.filter(trovato);
    const per = Object.fromEntries(OR.SEZIONI.map((s) => [s, []]));
    for (const o of visti) per[OR.sezione(o, g)].push(o);
    // Nell'elenco ogni ordine sta in una parte sola, e il ritardo vince. Il numero "in lavorazione" invece conta tutti
    // quelli avviati, anche in ritardo: altrimenti con una stampa in corso si leggeva 0.
    const nel = (s) => (s === 'lavorazione' ? visti.filter((o) => o.stato === 'lavorazione') : per[s]);
    if (state.ordFiltro && !nel(state.ordFiltro).length) state.ordFiltro = '';

    const euro = visti.filter((o) => !o.magazzino).reduce((n, o) => n + valore(o), 0);
    disegnaNumeri($('ord-numeri'), OR.SEZIONI.map((s) => ({
      v: String(nel(s).length), t: SEZIONI[s].nome.toLowerCase(), tono: nel(s).length ? SEZIONI[s].tono : '', attivo: state.ordFiltro === s,
      fai: nel(s).length ? () => { state.ordFiltro = state.ordFiltro === s ? '' : s; renderQueueView(); } : null
    })).concat(euro > 0 ? { v: formatMoney(euro), t: 'in corso' } : null));

    const fini = previste();
    const scelti = state.ordFiltro ? new Set(nel(state.ordFiltro)) : null;
    const righe = OR.SEZIONI.flatMap((s) => {
      const l = OR.ordina(scelti ? per[s].filter((o) => scelti.has(o)) : per[s], state.ordOrdina, valore);
      return l.length ? [{ s, n: l.length }, ...l] : [];
    });
    host.className = 'queue-list ord-elenco';
    aBlocchi(host, righe, (x) => {
      if (!x.s) return rigaOrdine(x, fini);
      const h = el('h3', `ord-sez${SEZIONI[x.s].tono ? ` is-${SEZIONI[x.s].tono}` : ''}`, SEZIONI[x.s].nome);
      h.append(' ', el('span', '', String(x.n)));
      return h;
    }, 60);

    const aperto = state.ordAperto ? OR.diRiga(state.printQueue, state.ordAperto) : null;
    if (aperto) disegnaDettaglio(aperto, fini); else state.ordAperto = null;
    mostraLato('ord-banco', !!aperto);
    return { quanti: visti.length, prima: tutti.length };
  }

  // ================================================================== dettaglio di un ordine
  // I pulsanti di una riga, uguali nel dettaglio e in "Da stampare"
  function azioniRiga(j) {
    const pn = pianoOrdine(j);
    if (j.status === 'In coda') return [tasto('Avvia', 'btn btn-sm btn-primary', () => updateJobStatus(j.id, 'In stampa'))];
    if (j.status === 'In stampa') {
      return [
        tasto('Fallita', 'btn btn-sm', () => apriFallita(j.id), 'Segna la stampa fallita e togli il filamento buttato dalla bobina'),
        tasto(pn.contati && pn.attuale < pn.piatti ? `Piatto ${pn.attuale} finito` : 'Finita', 'btn btn-sm btn-primary', () => piattoFinito(j.id))
      ];
    }
    if (j.status === 'Pronto') return [tasto(OR.perMagazzino(j) ? 'A scaffale' : 'Consegna', 'btn btn-sm btn-primary', () => consegnaRighe([j.id]))];
    return [];
  }
  function menuRiga(j) {
    const p = parte(j.partId);
    const pn = pianoOrdine(j);
    const n = OR.pezzi(j);
    const aperta = j.status !== 'Completato';
    return [
      aperta ? { label: 'Dettagli di stampa', hint: 'Filamento, stampante, quantità, note', run: () => apriRiga(j.id) } : null,
      j.status === 'In stampa' && pn.contati && pn.attuale < pn.piatti ? { label: 'Tutti i piatti finiti', run: () => updateJobStatus(j.id, 'Pronto') } : null,
      j.status === 'In coda' ? { label: 'Segna subito pronto', hint: 'Stampato fuori dall\'app', run: () => updateJobStatus(j.id, 'Pronto') } : null,
      j.status === 'Pronto' && !j.fromStock ? { label: 'Da rifare: è venuta male', run: () => apriFallita(j.id, 100) } : null,
      j.status === 'Pronto' && !j.fromStock ? { label: 'Rimetti in stampa', run: () => updateJobStatus(j.id, 'In stampa') } : null,
      ['In stampa', 'Pronto'].includes(j.status) && !j.fromStock ? { label: 'Rimetti in coda', run: () => updateJobStatus(j.id, 'In coda') } : null,
      j.status === 'Pronto' && !OR.perMagazzino(j) && !j.fromStock ? { label: `Metti a scaffale (+${n})`, hint: 'Il cliente non li ritira', run: () => completeJobOrder(j.id, true) } : null,
      j.status === 'Pronto' && OR.perMagazzino(j) ? { label: 'Consegnato a un cliente', hint: 'Non passa dallo scaffale', run: () => completeJobOrder(j.id, false) } : null,
      j.status === 'Completato' ? { label: 'Riapri', hint: 'La giacenza torna com\'era', run: () => A.riportaOrdini([j.id]) } : null,
      p ? { label: 'Apri la scheda del pezzo', run: () => openPartSummaryModal(p.id) } : null,
      aperta ? { label: 'Togli dall\'ordine', danger: true, run: () => eliminaRighe([j.id], { titolo: 'Togli dall\'ordine', messaggio: `Togliere ${nomePezzo(j)} (×${n}) dall'ordine?` }) } : null
    ];
  }

  function filoDi(j) {
    const p = parte(j.partId);
    const f = findFilamentById(j.filamentId || (p && p.filamentId) || '');
    const g = getJobWeightGrams(j);
    if (!f) return p && getPartMaterial(p) ? el('span', '', getPartMaterial(p) + (g ? `, ${formatGramsShort(g)}` : '')) : null;
    const m = A.getFilamentGroupMetrics(f);
    const poco = g > 0 && m.remaining < g;
    const s = el('span', 'filo-di' + (poco ? ' is-err' : ''));
    const c = el('i');
    c.style.background = f.colorHex || '#6b7280';
    s.append(c, `${[f.type, f.colorName].filter(Boolean).join(' ')}${g ? `, ${formatGramsShort(g)}` : ''}${poco ? ` (ne restano ${formatGramsShort(m.remaining) || '0 g'})` : ''}`);
    s.title = `${nomeFilamento(f)}: restano ${Math.round(m.remaining)} g${f.location ? `, ${f.location}` : ''}`;
    return s;
  }

  function avanzamento(j) {
    const s = el('div', 'corso');
    const pr = window.PVDashboard && window.PVDashboard.progressOf ? window.PVDashboard.progressOf(j) : null;
    if (!pr || pr.unknown) return null;
    s.style.setProperty('--fatto', pr.pct.toFixed(1));
    s.append(el('i'), el('small', '', pr.text));
    return s;
  }

  const COSA = { 'In coda': 'da stampare', 'In stampa': 'in stampa', Pronto: 'pronti', Completato: 'consegnati' };
  function statoRiga(j) {
    const n = OR.pezzi(j);
    if (j.fromStock) return `${n} ${j.status === 'Completato' ? 'consegnati' : 'dallo scaffale'}`;
    const uno = { pronti: 'pronto', consegnati: 'consegnato' };
    const c = j.status === 'Completato' && /in Stock$/.test(String(j.closedResolution || '')) ? 'a scaffale' : COSA[j.status] || j.status;
    return `${n} ${n === 1 ? uno[c] || c : c}`;
  }

  function rigaDettaglio(j) {
    const r = el('div', `det-riga st-${{ 'In coda': 'coda', 'In stampa': 'corso', Pronto: 'pronto', Completato: 'chiuso' }[j.status] || 'coda'}`);
    r.dataset.jobId = j.id;
    const pn = pianoOrdine(j);
    const t = el('div', 'det-testo');
    t.append(el('b', '', statoRiga(j)));
    const giu = el('small');
    const bit = [];
    if (!j.fromStock && j.status !== 'Completato') {
      const f = filoDi(j);
      if (f) bit.push(f);
      const s = findPrinterById(j.printerId || '');
      if (s) bit.push(el('span', '', s.name));
      if (pn.piatti > 1) bit.push(el('span', '', j.status === 'In stampa' ? `piatto ${pn.attuale} di ${pn.piatti}` : pn.fatti ? `${pn.fatti} di ${pn.piatti} piatti già fatti` : `${pn.piatti} piatti`));
      const min = getJobEstimatedMinutes(j);
      if (min && j.status === 'In coda') bit.push(el('span', '', formatPrintTime(min)));
    }
    if (j.fromStock && j.status !== 'Completato') { const p = parte(j.partId); if (p && p.stockLocation) bit.push(el('span', '', p.stockLocation)); }
    const f = PZ.scarti(j).length;
    if (f) bit.push(el('span', 'is-err', f === 1 ? 'fallita una volta' : `fallita ${f} volte`));
    if (j.status === 'Completato' && j.completedAt) bit.push(el('span', '', new Date(j.completedAt).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })));
    giu.append(...bit);
    if (bit.length) t.append(giu);
    if (j.notes) t.append(el('small', 'det-nota', j.notes));
    if (j.status === 'In stampa') { const c = avanzamento(j); if (c) t.append(c); }
    const a = el('div', 'det-azioni');
    a.append(...azioniRiga(j).map((b) => { b.classList.remove('btn-primary'); return b; }), tasto('⋯', 'btn btn-sm btn-ghost tasto-altro', (x) => A.openFilMenu(x, menuRiga(j)), `Altre azioni per ${nomePezzo(j)}`));
    r.append(t, a);
    return r;
  }

  function disegnaDettaglio(o, fini) {
    const lato = $('ord-banco').querySelector('.lato');
    const su = lato.dataset.ordine === o.chiave ? lato.scrollTop : 0;
    lato.dataset.ordine = o.chiave;

    const testa = el('header', 'lato-testa');
    const t = el('div');
    t.append(el('h3', '', chi(o)), el('p', '', [o.ref, o.creato && isFinite(o.creato) ? `del ${new Date(o.creato).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}` : ''].filter(Boolean).join(', ')));
    testa.append(t, tasto('×', 'lato-chiudi', () => apriDettaglio(null), 'Chiudi il dettaglio'));

    const due = formatJobDueMeta(o.consegna, o.stato === 'chiuso' ? 'Completato' : 'In coda');
    const fine = o.stato === 'pronto' || o.stato === 'chiuso' ? 0 : fineOrdine(o, fini);
    const euro = valore(o);
    const dati = el('dl', 'lato-dati');
    const dato = (k, v, tono) => { const d = el('div'); d.append(el('dt', '', k), el('dd', tono ? `is-${tono}` : '', v)); dati.append(d); };
    dato('Consegna', due ? due.text : 'Senza data', due && due.diff < 0 && o.stato !== 'chiuso' ? 'err' : due && due.diff <= 1 && o.stato !== 'chiuso' ? 'warn' : '');
    dato('Pronto', o.stato === 'pronto' || o.stato === 'chiuso' ? 'Sì' : fine ? quandoBreve(fine) : '—', fine && due && fine > fineGiorno(o.consegna) ? 'warn' : '');
    if (!o.magazzino) dato('Totale', euro > 0 ? formatMoney(euro) : '—');

    const corpo = [testa, dati];
    if (o.stato !== 'chiuso') { const b = el('div', 'lato-avanza'); b.append(barra(o), el('small', '', aChePunto(o))); corpo.push(b); }

    const az = el('div', 'lato-azioni');
    const pronte = o.aperte.filter((j) => j.status === 'Pronto');
    if (pronte.length) az.append(tasto(o.magazzino ? 'Metti a scaffale' : o.stato === 'pronto' ? 'Consegna' : `Consegna ${o.pronti} su ${o.pezzi}`, `btn${o.stato === 'pronto' ? ' btn-primary' : ''}`, () => consegnaRighe(pronte.map((j) => j.id))));
    if (o.stato !== 'chiuso') az.append(tasto('Modifica', 'btn', () => A.apriOrdine({ riga: o.righe[0].id })));
    az.append(tasto('⋯', 'btn btn-ghost tasto-altro', (x) => A.openFilMenu(x, vociMenu(o)), 'Altre azioni'));
    corpo.push(az);

    const kit = new Map(OR.kitDi(o).map((k) => [k.id, k]));
    const elenco = el('div', 'det-pezzi');
    let ultimo = '';
    for (const v of OR.voci(o)) {
      if (v.bundleId && v.bundleId !== ultimo) {
        const k = kit.get(v.bundleId);
        const h = el('div', 'det-kit');
        h.append(el('b', '', `${k.qty > 1 ? `${k.qty}× ` : ''}${k.nome}`), el('span', '', k.prezzo !== undefined && k.prezzo !== '' ? formatMoney(k.prezzo) : ''));
        elenco.append(h);
      }
      ultimo = v.bundleId;
      const p = parte(v.partId);
      const box = el('section', 'det-pezzo' + (v.bundleId ? ' nel-kit' : ''));
      const h = el('button', 'det-nome');
      h.type = 'button';
      const n = el('span');
      const pu = v.righe[0].unitPrice;
      n.append(el('strong', '', nomePezzo(v.righe[0])), el('small', '', [v.partId, !v.bundleId && !o.magazzino && Number(pu) > 0 ? `${formatMoney(pu)} l'uno` : ''].filter(Boolean).join(', ')));
      h.append(miniatura(p), n, el('b', 'det-qta', `×${v.qty}`));
      h.addEventListener('click', () => { if (p) openPartSummaryModal(p.id); });
      box.append(h, ...v.righe.map(rigaDettaglio));
      elenco.append(box);
    }
    corpo.push(elenco);

    if (o.rifCliente || o.nota) {
      const n = el('div', 'lato-note');
      if (o.rifCliente) n.append(el('p', '', `Riferimento del cliente: ${o.rifCliente}`));
      if (o.nota) n.append(el('p', '', o.nota));
      corpo.push(n);
    }
    lato.replaceChildren(...corpo);
    lato.scrollTop = su;
  }

  // ================================================================== cosa stampare
  function cartaStampa(j) {
    const c = el('article', 'queue-card stampa-carta st-printing');
    c.dataset.jobId = j.id;
    const p = parte(j.partId);
    const pn = pianoOrdine(j);
    const s = findPrinterById(j.printerId || '');
    const su = el('div', 'stampa-su');
    const t = el('div', 'stampa-nome');
    t.append(el('strong', '', `${nomePezzo(j)} ×${j.qty}`), el('small', '', [OR.perMagazzino(j) ? 'Magazzino' : j.client || 'Cliente da indicare', s ? s.name : 'Stampante da scegliere', pn.piatti > 1 ? `piatto ${pn.attuale} di ${pn.piatti}` : ''].filter(Boolean).join(', ')));
    su.append(miniatura(p), t, tasto('⋯', 'btn btn-sm btn-ghost tasto-altro', (x) => A.openFilMenu(x, menuRiga(j)), `Altre azioni per ${nomePezzo(j)}`));
    const slot = el('div', 'stampa-corso');
    slot.dataset.jobBambuSlot = s ? s.id : '';
    const av = avanzamento(j);
    if (av) slot.append(av);
    const a = el('div', 'queue-actions');
    a.append(...azioniRiga(j));
    c.append(su, slot, a);
    c.addEventListener('click', (e) => { if (!e.target.closest('button, a')) apriRiga(j.id); });
    return c;
  }

  // Lo stesso pezzo con lo stesso filamento per più clienti è un lavoro solo
  function lavori(righe) {
    const per = new Map();
    for (const j of righe) {
      const p = parte(j.partId);
      const k = [j.partId, j.filamentId || (p && p.filamentId) || ''].join('|');
      if (!per.has(k)) per.set(k, []);
      per.get(k).push(j);
    }
    return Array.from(per.values());
  }

  // Il filamento collegato basta per tutto il lavoro?
  function filoBasta(righe) {
    const f = findFilamentById(righe[0].filamentId || (parte(righe[0].partId) || {}).filamentId || '');
    const g = righe.reduce((n, j) => n + getJobWeightGrams(j), 0);
    return !f || !g || A.getFilamentGroupMetrics(f).remaining >= g;
  }
  function rigaLavoro(righe, fini, primo) {
    const j = righe[0];
    const p = parte(j.partId);
    const tot = righe.reduce((n, x) => n + OR.pezzi(x), 0);
    const soli = righe.reduce((n, x) => n + pianoOrdine(x).piatti, 0);
    const insieme = PZ.piano(p || { printTimeMinutes: j.unitMinutes }, tot, 0);
    const minuti = righe.length > 1 ? insieme.minuti : getJobEstimatedMinutes(j);
    const r = el('article', `queue-card lavoro st-queued${primo ? ' primo' : ''}`);
    r.dataset.jobId = j.id;
    const t = el('div', 'lavoro-testo');
    const su = el('strong', '', `${nomePezzo(j)} ×${tot}`);
    if (righe.some((x) => OR.priorita(x) === 'urgente')) su.append(' ', el('span', 'segno is-err', 'Urgente'));
    const giu = el('small');
    const filo = filoDi(Object.assign({}, j, { qty: tot }));
    if (filo) giu.append(filo);
    if (minuti) giu.append(el('span', '', formatPrintTime(minuti)));
    if (insieme.piatti > 1 || soli > 1) giu.append(el('span', '', righe.length > 1 && insieme.piatti < soli ? `insieme ${insieme.piatti === 1 ? 'un piatto' : `${insieme.piatti} piatti`} invece di ${soli}` : `${righe.length > 1 ? soli : pianoOrdine(j).piatti} piatti`));
    const f = righe.reduce((n, x) => n + PZ.scarti(x).length, 0);
    if (f) giu.append(el('span', 'is-err', f === 1 ? 'fallita una volta' : `fallita ${f} volte`));
    t.append(su, giu);
    r.append(miniatura(p), t);

    const perChi = el('div', 'lavoro-chi');
    for (const x of righe) {
      const due = formatJobDueMeta(x.dueDate, x.status);
      const tardi = due && fini.has(x.id) && fini.get(x.id) > fineGiorno(x.dueDate);
      const l = el('div', 'lavoro-per');
      const c = tasto('', 'lavoro-cliente', () => { state.ordScheda = 'ordini'; state.ordFiltro = ''; state.ordAperto = x.id; renderQueueView(); }, 'Vedi l\'ordine');
      c.append(el('b', '', OR.perMagazzino(x) ? 'Magazzino' : x.client || 'Cliente da indicare'), righe.length > 1 ? ` ×${x.qty}` : '');
      l.append(c);
      if (due) l.append(el('span', due.diff < 0 ? 'is-err' : due.diff <= 1 || tardi ? 'is-warn' : '', due.text + (tardi ? `, pronto ${quandoBreve(fini.get(x.id))}` : '')));
      if (righe.length > 1) l.append(tasto('Solo questo', 'btn btn-xs btn-ghost', () => updateJobStatus(x.id, 'In stampa')));
      perChi.append(l);
    }
    r.append(perChi);
    const a = el('div', 'queue-actions');
    a.append(tasto(righe.length > 1 ? 'Avvia insieme' : 'Avvia', 'btn btn-sm btn-primary', () => avviaInsieme(righe.map((x) => x.id))));
    a.append(tasto('⋯', 'btn btn-sm btn-ghost tasto-altro', (b) => A.openFilMenu(b, righe.length === 1 ? menuRiga(j) : righe.map((x) => ({ label: `Dettagli: ${x.client || 'Magazzino'} ×${x.qty}`, run: () => apriRiga(x.id) }))), `Altre azioni per ${nomePezzo(j)}`));
    r.append(a);
    r.addEventListener('click', (e) => { if (!e.target.closest('button, a') && righe.length === 1) apriRiga(j.id); });
    return r;
  }

  function disegnaStampa(host) {
    const attive = OR.raggruppa(state.printQueue).filter((o) => o.aperte.length && trovato(o)).flatMap((o) => o.aperte).filter((j) => !j.fromStock);
    const stampanti = getActivePrinters();
    const sola = stampanti.length === 1 ? stampanti[0].id : '';
    const di = (j) => (stampanti.some((s) => s.id === j.printerId) ? j.printerId : sola);
    const mie = attive.filter((j) => !state.queuePrinterFilter || di(j) === state.queuePrinterFilter);
    const inCorso = mie.filter((j) => j.status === 'In stampa');
    const ordine = new Map((window.PVDashboard && window.PVDashboard.prossime ? window.PVDashboard.prossime() : []).map((id, i) => [id, i]));
    const coda = mie.filter((j) => j.status === 'In coda').sort((a, b) => (ordine.get(a.id) ?? 1e6) - (ordine.get(b.id) ?? 1e6));
    const fini = previste();

    const minuti = coda.reduce((n, j) => n + pianoOrdine(j).restanti, 0);
    const grammi = coda.reduce((n, j) => n + getJobWeightGrams(j), 0);
    const nCoda = coda.reduce((n, j) => n + OR.pezzi(j), 0);
    disegnaNumeri($('ord-numeri'), [
      { v: String(inCorso.length), t: 'in stampa' }, { v: String(nCoda), t: nCoda === 1 ? 'pezzo in coda' : 'pezzi in coda' },
      minuti ? { v: formatPrintTime(minuti), t: 'di stampa' } : null, grammi ? { v: formatGramsShort(grammi), t: 'di filamento' } : null
    ]);

    host.className = 'queue-list ord-stampa';
    const out = [];
    if (inCorso.length) {
      const g = el('div', 'stampa-griglia');
      g.append(...inCorso.map(cartaStampa));
      out.push(g);
    }
    const corsie = stampanti.map((s) => ({ nome: s.name, righe: coda.filter((j) => di(j) === s.id) })).concat({ nome: 'Stampante da scegliere', righe: coda.filter((j) => !di(j)) }).filter((c) => c.righe.length);
    for (const c of corsie) {
      const sez = el('section', 'corsia');
      const min = c.righe.reduce((n, j) => n + pianoOrdine(j).restanti, 0);
      const h = el('h3', 'ord-sez', corsie.length > 1 || stampanti.length > 1 ? c.nome : 'In coda');
      h.append(' ', el('span', '', formatPrintTime(min) || ''));
      const box = el('div', 'corsia-righe');
      const fatti = lavori(c.righe);
      const primo = fatti.find(filoBasta); // il consigliato: il primo che ha filamento a sufficienza
      aBlocchi(box, fatti, (l) => rigaLavoro(l, fini, l === primo), 40);
      sez.append(h, box);
      out.push(sez);
    }
    host.replaceChildren(...out);
    mostraLato('ord-banco', false);
    return { quanti: mie.length, prima: attive.length };
  }

  // ================================================================== storico
  const storico = { periodo: '90', tipo: 'venduti' };
  try { Object.assign(storico, JSON.parse(localStorage.getItem('pv_storico') || '{}')); } catch { /* preferenza non leggibile */ }
  const finitaIl = (j) => Date.parse(j.completedAt || j.updatedAt || j.createdAt || 0) || 0;
  const aScaffale = (j) => /in Stock$|Rimasto a scaffale/.test(String(j.closedResolution || ''));

  // Di un ordine consegnato a metà conta quello che è uscito; il resto è ancora in Ordini
  function chiusi() {
    return OR.raggruppa(state.printQueue).filter((o) => o.consegnati).map((o) => {
      const righe = o.righe.filter((j) => j.status === 'Completato');
      return { o, righe, t: Math.max(...righe.map(finitaIl)), magazzino: righe.every(aScaffale), valore: computeJobsTotalValueEuro(righe), pezzi: righe.reduce((n, j) => n + OR.pezzi(j), 0) };
    }).sort((a, b) => b.t - a.t);
  }
  function storicoVisto(tutti) {
    const da = storico.periodo === 'tutto' ? 0 : storico.periodo === 'anno' ? new Date(new Date().getFullYear(), 0, 1).getTime() : Date.now() - Number(storico.periodo) * 864e5;
    return tutti.filter((v) => v.t >= da && (storico.tipo === 'tutti' || (storico.tipo === 'magazzino') === v.magazzino) && trovato(v.o));
  }

  function rigaStorico(v) {
    const { o } = v;
    const r = el('article', 'ord-riga riga-storico' + (state.ordAperto && o.righe.some((j) => j.id === state.ordAperto) ? ' is-aperta' : ''));
    r.dataset.ordine = o.chiave;
    const apri = apribile(r, o);
    const foto = el('span', 'ord-foto');
    const vv = OR.voci(o);
    vv.slice(0, 3).forEach((x) => foto.append(miniatura(parte(x.partId))));
    foto.dataset.n = String(Math.min(3, vv.length));
    const nome = el('div', 'ord-chi');
    const su = el('strong');
    su.append(apri);
    if (o.stato !== 'chiuso') su.append(' ', el('span', 'segno', 'in parte'));
    const giu = el('small');
    if (o.ref) giu.append(el('span', 'ord-ref', o.ref));
    const kit = OR.kitDi(o);
    giu.append(el('span', '', kit.length ? kit.map((k) => `${k.qty > 1 ? `${k.qty}× ` : ''}${k.nome}`).join(', ') : riassunto(o)));
    nome.append(su, giu);
    const conto = el('div', 'st-conto', v.magazzino ? `+${v.pezzi} a scaffale` : v.valore > 0 ? formatMoney(v.valore) : '—');
    const az = el('div', 'ord-azioni');
    const ids = v.righe.map((j) => j.id);
    az.append(tasto('Riordina', 'btn btn-sm st-rio', () => riordina(ids), `Un ordine nuovo uguale a quello di ${chi(o)}`), tasto('⋯', 'btn btn-sm btn-ghost tasto-altro', (b) => A.openFilMenu(b, [
      { label: 'Riordina', hint: 'Stesso cliente, stessi pezzi, stesso prezzo', run: () => riordina(ids) },
      { label: 'Riapri', hint: 'Torna da consegnare, la giacenza com\'era', run: () => A.riportaOrdini(ids) },
      { label: 'Salva come Kit', run: () => salvaComeKit(v.righe, (kit[0] || {}).nome || `Kit ${o.cliente || nomePezzo(v.righe[0])}`) },
      { label: 'Togli dallo storico', hint: 'Non conta più nel venduto', danger: true, run: async () => { if (await A.togliDaStorico(ids, [chi(o), o.ref].filter(Boolean).join(', '))) { state.ordAperto = null; renderQueueView(); } } }
    ]), 'Altre azioni'));
    r.append(foto, nome, el('div', 'st-quando', v.t ? new Date(v.t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : ''), conto, az);
    return r;
  }

  function disegnaStorico(host) {
    const tutti = chiusi();
    const l = storicoVisto(tutti);
    const venduti = l.filter((v) => !v.magazzino);
    const buttate = PZ.riepilogo(l.flatMap((v) => v.righe), pianoOrdine);
    const pezzi = l.reduce((n, v) => n + v.pezzi, 0);
    disegnaNumeri($('ord-numeri'), [
      { v: formatMoney(venduti.reduce((n, v) => n + v.valore, 0)), t: 'venduto' }, { v: String(l.length), t: l.length === 1 ? 'ordine' : 'ordini' }, { v: String(pezzi), t: pezzi === 1 ? 'pezzo' : 'pezzi' },
      buttate.fallite ? { v: String(buttate.fallite), t: `${buttate.fallite === 1 ? 'fallita' : 'fallite'}, ${formatMoney(buttate.euro)}`, tono: 'err' } : null
    ]);
    $('st-periodo').value = storico.periodo;
    $('st-tipo').value = storico.tipo;
    $('btn-st-csv').disabled = !l.length;
    host.className = 'queue-list ord-elenco';
    const righe = [];
    let mese = '';
    for (const v of l) {
      const d = new Date(v.t);
      const k = v.t ? `${d.getFullYear()}-${d.getMonth()}` : 'senza';
      if (k !== mese) {
        mese = k;
        const suoi = venduti.filter((x) => { const y = new Date(x.t); return (x.t ? `${y.getFullYear()}-${y.getMonth()}` : 'senza') === k; });
        righe.push({ mese: v.t ? d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase()) : 'Senza data', euro: suoi.reduce((n, x) => n + x.valore, 0) });
      }
      righe.push(v);
    }
    aBlocchi(host, righe, (x) => {
      if (!x.mese) return rigaStorico(x);
      const h = el('h3', 'ord-sez', x.mese);
      if (x.euro > 0) h.append(' ', el('span', '', formatMoney(x.euro)));
      return h;
    }, 60);
    const aperto = state.ordAperto ? OR.diRiga(state.printQueue, state.ordAperto) : null;
    if (aperto) disegnaDettaglio(aperto, new Map()); else state.ordAperto = null;
    mostraLato('ord-banco', !!aperto);
    return { quanti: l.length, prima: tutti.length };
  }

  function csvStorico() {
    // uno spazio davanti a = + - @: altrimenti il foglio di calcolo li prende per formule
    const cella = (x) => '"' + String(x === null || x === undefined ? '' : x).replace(/^(?=[=+\-@])/, ' ').replace(/"/g, '""') + '"';
    const it = (n) => (n === '' || n === undefined || isNaN(Number(n)) ? '' : Number(n).toFixed(2).replace('.', ','));
    const out = [['Chiuso il', 'Cliente', 'Riferimento', 'Riferimento del cliente', 'Codice', 'Pezzo', 'Kit', 'Quantità', 'Prezzo unitario (EUR)', 'Totale (EUR)', 'Esito', 'Note', 'Stampe fallite', 'Filamento buttato (g)', 'Costo delle fallite (EUR)']];
    for (const v of storicoVisto(chiusi())) {
      const visti = new Set();
      for (const j of v.righe) {
        const sc = PZ.scarti(j);
        const somma = (k) => sc.reduce((a, s) => a + (Number(s[k]) || 0), 0);
        const kitFisso = j.bundleId && j.bundlePrice !== undefined && j.bundlePrice !== '';
        const primo = kitFisso && !visti.has(j.bundleId);
        if (kitFisso) visti.add(j.bundleId);
        out.push([new Date(finitaIl(j)).toLocaleDateString('it-IT'), j.client, j.orderRef, j.clientRef, j.partId, nomePezzo(j), j.bundleName, j.qty,
          kitFisso ? '' : it(j.unitPrice), aScaffale(j) ? '' : kitFisso ? (primo ? it(j.bundlePrice) : '') : it(computeJobsTotalValueEuro([j])), aScaffale(j) ? 'A magazzino' : 'Consegnato',
          [j.orderNote, j.notes].filter(Boolean).join(' / '), sc.length || '', sc.length ? String(Math.round(somma('g') * 10) / 10).replace('.', ',') : '', sc.length ? it(somma('e')) : '']);
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + out.map((r) => r.map(cella).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `Storico_Ordini_${oggi()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ==================================================================
  function renderQueueView() {
    A.updateResetFiltersVisibility();
    const scheda = state.ordScheda;
    $('view-queue').dataset.scheda = scheda;
    $('ordini-schede').querySelectorAll('[data-scheda]').forEach((b) => {
      b.classList.toggle('active', b.dataset.scheda === scheda);
      b.setAttribute('aria-selected', b.dataset.scheda === scheda ? 'true' : 'false');
    });
    A.refreshPrinterPickerOptions();
    $('queue-sort-select').value = state.ordOrdina;
    $('queue-sort-select').classList.toggle('hidden', scheda !== 'ordini');
    $('queue-printer-filter').classList.toggle('hidden', scheda !== 'stampa' || getActivePrinters().length < 2);
    ['st-periodo', 'st-tipo', 'btn-st-csv'].forEach((id) => $(id).classList.toggle('hidden', scheda !== 'storico'));
    $('btn-new-job').classList.toggle('hidden', scheda === 'storico');

    A.disegnaRichieste();
    const host = $('queue-list');
    const sposta = window.PVMotion ? window.PVMotion.flip(host, '.ord-riga, .queue-card', ['ordine', 'jobId']) : null;
    const r = scheda === 'storico' ? disegnaStorico(host) : scheda === 'stampa' ? disegnaStampa(host) : disegnaElenco(host);
    host.classList.toggle('hidden', !r.quanti);
    $('queue-empty').classList.toggle('hidden', !!r.quanti);
    $('ord-barra').classList.toggle('hidden', !r.prima && scheda === 'ordini' && !state.printQueue.some((j) => j && j.status === 'Completato' && !j.eliminato));
    if (!r.quanti) {
      $('queue-empty').querySelector('h3').textContent = r.prima ? 'Nessun risultato' : scheda === 'storico' ? 'Ancora niente nello storico' : scheda === 'stampa' ? 'Niente da stampare' : 'Nessun ordine aperto';
      $('queue-empty-msg').textContent = r.prima ? (scheda === 'storico' ? 'Nessun ordine chiuso con questi filtri. Prova ad allargare il periodo.' : 'Nessun ordine corrisponde alla ricerca.')
        : scheda === 'storico' ? 'Qui trovi gli ordini chiusi: cosa hai consegnato, a chi e a quanto. Compaiono da soli quando li consegni.'
        : scheda === 'stampa' ? 'Quello che serve per gli ordini aperti è già pronto o a scaffale.'
          : 'Un ordine può avere più pezzi: quello che c\'è a scaffale si prende da lì, il resto va in coda di stampa.';
      $('btn-queue-empty-reset').classList.toggle('hidden', !r.prima || !state.search.trim());
      $('btn-queue-empty-new').classList.toggle('hidden', !!r.prima || scheda === 'storico');
    }
    if (sposta) sposta();
  }

  // Porta a un ordine da un altro punto dell'app
  function vediOrdine(jobId) {
    const j = state.printQueue.find((x) => x && x.id === jobId);
    if (!j) { showToast('Questo ordine non c\'è più.', 'info'); return; }
    Object.assign(state, { ordScheda: 'ordini', ordFiltro: '', ordAperto: jobId });
    A.switchView('queue');
    renderQueueView();
    const r = document.querySelector('.ord-riga.is-aperta');
    if (r) r.scrollIntoView({ block: 'nearest' });
  }
  function vaiOrdini(scheda, filtro = '') {
    Object.assign(state, { ordScheda: scheda, ordFiltro: filtro, ordAperto: null });
    A.switchView('queue');
    renderQueueView();
  }

  function eventiOrdini() {
    $('btn-new-job').addEventListener('click', () => A.apriOrdine());
    $('btn-queue-empty-new').addEventListener('click', () => A.apriOrdine());
    $('btn-queue-empty-reset').addEventListener('click', A.resetActiveFilters);
    $('ordini-schede').addEventListener('click', (e) => {
      const b = e.target.closest('[data-scheda]');
      if (!b) return;
      if (state.ordScheda !== b.dataset.scheda) state.ordAperto = null;
      state.ordScheda = b.dataset.scheda;
      renderQueueView();
    });
    $('queue-sort-select').addEventListener('change', (e) => {
      state.ordOrdina = e.target.value;
      try { localStorage.setItem('pv_ordini_ordine', state.ordOrdina); } catch { /* preferenza non salvata */ }
      renderQueueView();
    });
    for (const [id, k] of [['st-periodo', 'periodo'], ['st-tipo', 'tipo']]) {
      $(id).addEventListener('change', (e) => {
        storico[k] = e.target.value;
        try { localStorage.setItem('pv_storico', JSON.stringify(storico)); } catch { /* preferenza non salvata */ }
        renderQueueView();
      });
    }
    $('btn-st-csv').addEventListener('click', csvStorico);
    A.vociSezione.queue = () => (state.ordScheda === 'storico' ? [{ label: 'Esporta CSV', run: csvStorico }] : []);
    $('queue-printer-filter').addEventListener('change', (e) => { state.queuePrinterFilter = e.target.value; renderQueueView(); });
    $('ord-banco-velo').addEventListener('click', () => apriDettaglio(null));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.ordAperto && state.activeView === 'queue' && !document.querySelector('.modal-backdrop:not(.hidden)')) apriDettaglio(null);
    });
    window.matchMedia('(min-width: 1181px)').addEventListener('change', () => { if (state.activeView === 'queue' && state.ordAperto) mostraLato('ord-banco', true); });
  }

  // Per gli altri file
  Object.assign(A, { azioniRiga, eventiOrdini, renderQueueView, vaiOrdini, vediOrdine });
})();
