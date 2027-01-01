/*
 * PartVault Studio — la sezione Magazzino: pezzi a scaffale, movimenti di tutti, inventario.
 * La scheda Bobine è in filamenti.js; la finestra per caricare e scaricare in magazzino.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const OR = window.PVOrdini;
  const {
    $, state, aBlocchi, disegnaNumeri, el, formatMoney, hasStockTracking, impegnati, isPartLowStock, miniatura, mostraLato, nomeFilamento,
    openPartSummaryModal, printWarehouseQrLabels, schermoLargo, showConfirm, showToast, tasto
  } = A;

  const vista = { filtro: '', col: 'nome', giu: false, aperto: null, mov: { tipo: 'tutti', verso: 'tutti' }, senza: false };
  const parti = () => state.parts.filter((p) => p && !p.deleted);
  const n0 = (v) => parseInt(v || 0, 10) || 0;
  const haScorta = (p) => p.stockMin !== '' && p.stockMin !== null && p.stockMin !== undefined;
  const cerca = (testi) => {
    const q = state.search.trim();
    if (!q) return true;
    const testo = testi.filter(Boolean).join(' ');
    return window.PVSearch && window.PVSearch.matchText ? window.PVSearch.matchText(q, testo) : testo.toLowerCase().includes(q.toLowerCase());
  };
  const giorno = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const numero = (n) => Number(n).toLocaleString('it-IT', { maximumFractionDigits: 1 });

  // ================================================================== pezzi
  // Pezzi che qualcuno sta già stampando per il magazzino
  function inArrivo() {
    const m = new Map();
    for (const j of state.printQueue) {
      if (!j || j.deleted || j.fromStock || j.status === 'Completato' || !OR.perMagazzino(j)) continue;
      m.set(j.partId, (m.get(j.partId) || 0) + OR.pezzi(j));
    }
    return m;
  }
  function righePezzi() {
    const arrivo = inArrivo();
    return parti().map((p) => {
      const stock = n0(p.stock);
      const presi = impegnati(p.id);
      return { p, stock, presi, liberi: Math.max(0, stock - presi), min: haScorta(p) ? n0(p.stockMin) : null, arrivo: arrivo.get(p.id) || 0, poco: isPartLowStock(p), contato: hasStockTracking(p), dove: String(p.stockLocation || '').trim() };
    });
  }

  const COL = [['nome', 'Pezzo'], ['dove', 'Dove'], ['stock', 'A scaffale'], ['presi', 'Impegnati'], ['liberi', 'Liberi'], ['min', 'Scorta minima'], ['', '']];
  const CMP = {
    nome: (a, b) => String(a.p.name || a.p.id).localeCompare(String(b.p.name || b.p.id), 'it'),
    dove: (a, b) => (a.dove || 'zzz').localeCompare(b.dove || 'zzz', 'it', { numeric: true }),
    stock: (a, b) => a.stock - b.stock, presi: (a, b) => a.presi - b.presi, liberi: (a, b) => a.liberi - b.liberi, min: (a, b) => (a.min ?? -1) - (b.min ?? -1)
  };
  function testata(colonne, scegli) {
    const tr = el('tr');
    for (const [id, nome, cls] of colonne) {
      const th = el('th', cls || (id && !['nome', 'dove'].includes(id) ? 'num' : ''));
      if (id && scegli) {
        const su = vista.col === id;
        th.setAttribute('aria-sort', su ? (vista.giu ? 'descending' : 'ascending') : 'none');
        th.append(tasto(nome, 'ordina-per' + (su ? ' active' : '') + (su && vista.giu ? ' giu' : ''), () => scegli(id)));
      } else th.textContent = nome;
      tr.append(th);
    }
    const h = el('thead');
    h.append(tr);
    return h;
  }

  function ordinaPezzi(ids) {
    const buoni = ids.filter((r) => r.p);
    A.apriOrdine({ magazzino: true, pezzi: buoni.map((r) => ({ partId: r.p.id, qty: Math.max(1, (r.min || 0) * 2 - r.liberi - r.arrivo) })) });
  }

  function rigaPezzo(r) {
    const { p } = r;
    const tr = el('tr', 'riga-pezzo' + (vista.aperto === p.id ? ' is-aperta' : '') + (r.contato ? '' : ' is-muta'));
    tr.dataset.partId = p.id;
    const td = (cls, ...x) => { const c = el('td', cls); c.append(...x.filter((y) => y !== null && y !== undefined && y !== '')); return c; };
    const nome = el('button', 'cella-pezzo');
    nome.type = 'button';
    const t = el('span');
    t.append(el('strong', '', p.name || p.id), el('small', '', [p.id, [p.brand, p.model].filter(Boolean).join(' ')].filter(Boolean).join(', ')));
    // Sul telefono sta tutto qui: posto, liberi e se va rifatto. Il resto si apre toccando la riga.
    const poche = el('span', 'cella-breve solo-stretto');
    if (r.dove) poche.append(el('span', '', r.dove));
    if (r.presi) poche.append(el('span', '', `${r.liberi} ${r.liberi === 1 ? 'libero' : 'liberi'}`));
    if (r.arrivo) poche.append(el('span', 'is-info', `${r.arrivo} in stampa`)); else if (r.poco) poche.append(el('span', r.liberi <= 0 ? 'is-err' : 'is-warn', 'da rifare'));
    if (poche.childElementCount) t.append(poche);
    nome.append(miniatura(p), t);
    const q = el('span', 'conta piccola');
    const meno = tasto('−', 'conta-t', () => A.adjustPartStock(p.id, -1).then(disegna), `Uno in meno di ${p.name}`);
    meno.disabled = r.stock <= 0;
    q.append(meno, el('b', r.stock <= 0 && r.contato ? 'is-err' : '', r.contato ? String(r.stock) : '—'), tasto('+', 'conta-t', () => A.adjustPartStock(p.id, 1).then(disegna), `Uno in più di ${p.name}`));
    const fine = el('span', 'cella-azioni');
    if (r.arrivo) fine.append(el('span', 'segno is-info', `${r.arrivo} in stampa`));
    else if (r.poco) fine.append(tasto('Stampa', 'btn btn-sm', () => ordinaPezzi([r]), `Un ordine per rifare la scorta di ${p.name}`));
    fine.append(tasto('⋯', 'btn btn-sm btn-ghost tasto-altro', (b) => A.openFilMenu(b, menuPezzo(r)), `Altre azioni per ${p.name}`));
    tr.append(td('', nome), td('cella-dove', r.dove || '—'), td('num', q), td('num cella-presi', r.presi ? String(r.presi) : '—'),
      td(`num cella-liberi${r.poco ? (r.liberi <= 0 ? ' is-err' : ' is-warn') : ''}`, r.contato ? String(r.liberi) : '—'), td('num cella-min', r.min === null ? '—' : String(r.min)), td('fine', fine));
    tr.addEventListener('click', (e) => { if (!e.target.closest('.conta, .cella-azioni')) apri(vista.aperto === p.id ? null : p.id); });
    return tr;
  }
  function menuPezzo(r) {
    const { p } = r;
    return [
      { label: 'Carica o scarica', hint: 'Venduti al banco, scartati, contati', run: () => window.PVMagazzino.apriMovimenti('ricambio', p.id) },
      { label: 'Stampa per il magazzino', run: () => ordinaPezzi([r]) },
      { label: 'Etichetta QR', run: () => printWarehouseQrLabels([p]) },
      { label: 'Apri il progetto', run: () => openPartSummaryModal(p.id) }
    ];
  }
  function apri(id) {
    vista.aperto = id;
    disegna();
    if (id && !schermoLargo()) { const l = $('mag-banco').querySelector('.lato'); l.scrollTop = 0; l.focus({ preventScroll: true }); }
  }

  // Il numero che cambia gira al suo posto, anche se la tabella è stata ridisegnata
  let scaffale = new Map();
  function girano(corpo) {
    const ora = new Map();
    for (const tr of corpo.querySelectorAll('.riga-pezzo')) {
      const b = tr.querySelector('.conta b');
      const v = b.textContent;
      const era = scaffale.get(tr.dataset.partId);
      ora.set(tr.dataset.partId, v);
      if (era !== undefined && era !== v && era !== '—' && v !== '—' && window.PVMotion) window.PVMotion.rullo(b, era, v);
    }
    scaffale = ora;
  }

  const FILTRI = {
    riordinare: (r) => r.poco, impegnati: (r) => r.presi > 0, finiti: (r) => r.contato && r.stock <= 0
  };
  function disegnaPezzi() {
    const tutte = righePezzi();
    const contate = tutte.filter((r) => r.contato);
    const quanti = Object.fromEntries(Object.keys(FILTRI).map((k) => [k, contate.filter(FILTRI[k]).length]));
    if (vista.filtro && !quanti[vista.filtro]) vista.filtro = '';
    const filtra = (k) => (quanti[k] ? () => { vista.filtro = vista.filtro === k ? '' : k; disegna(); } : null);
    const valore = contate.reduce((n, r) => n + (Number(r.p.price) || 0) * r.stock, 0);
    disegnaNumeri($('mag-numeri'), [
      { v: String(quanti.riordinare), t: 'da rifare', tono: quanti.riordinare ? 'warn' : '', attivo: vista.filtro === 'riordinare', fai: filtra('riordinare') },
      { v: String(quanti.impegnati), t: 'con ordini', attivo: vista.filtro === 'impegnati', fai: filtra('impegnati') },
      { v: String(quanti.finiti), t: 'finiti', tono: quanti.finiti ? 'err' : '', attivo: vista.filtro === 'finiti', fai: filtra('finiti') },
      { v: numero(contate.reduce((n, r) => n + r.stock, 0)), t: 'pezzi a scaffale' },
      valore > 0 ? { v: formatMoney(valore), t: 'a listino' } : null
    ]);
    const daRifare = contate.filter(FILTRI.riordinare).filter((r) => !r.arrivo);
    $('btn-mag-stampa').textContent = daRifare.length ? `Rifai le scorte (${daRifare.length})` : 'Stampa per il magazzino';
    $('btn-mag-stampa').onclick = () => (daRifare.length ? ordinaPezzi(daRifare) : A.apriOrdine({ magazzino: true }));

    const cercando = !!state.search.trim();
    let righe = (cercando || vista.senza ? tutte : contate).filter((r) => (!vista.filtro || FILTRI[vista.filtro](r)) && cerca([r.p.id, r.p.name, r.p.brand, r.p.model, r.dove, window.PVAttrezzi.ricerca(r.p)]));
    righe.sort((a, b) => (CMP[vista.col] || CMP.nome)(a, b) || CMP.nome(a, b));
    if (vista.giu) righe = righe.reverse();

    const host = $('mag-pezzi');
    const senza = tutte.length - contate.length;
    if (!righe.length) {
      mostraLato('mag-banco', false);
      const v = el('div', 'empty-state');
      v.append(el('h3', '', cercando || vista.filtro ? 'Nessun risultato' : 'Ancora niente a scaffale'),
        el('p', '', cercando || vista.filtro ? 'Nessun pezzo corrisponde alla ricerca.' : senza ? `Hai ${senza} ${senza === 1 ? 'progetto' : 'progetti'}, ma di nessuno sono stati contati i pezzi. Un inventario li mette a posto tutti insieme.` : 'I pezzi arrivano da Progetti: ogni progetto può avere una giacenza, una posizione e una scorta minima.'));
      if (!cercando && senza) { const b = el('div', 'empty-actions'); b.append(tasto('Fai l\'inventario', 'btn btn-primary', () => vaiMagazzino('inventario')), tasto('Mostra i progetti', 'btn', () => { vista.senza = true; disegna(); })); v.append(b); }
      host.replaceChildren(v);
      return;
    }
    let tav = host.querySelector('table');
    if (!tav) {
      const f = el('div', 'foglio');
      tav = el('table', 'tavola pezzi-tavola');
      f.append(tav);
      host.replaceChildren(f, el('p', 'sotto-tavola'));
    }
    const scegli = (id) => { if (vista.col === id) vista.giu = !vista.giu; else { vista.col = id; vista.giu = false; } disegna(); };
    const corpo = tav.tBodies[0] || el('tbody');
    tav.replaceChildren(testata(COL, scegli), corpo);
    aBlocchi(corpo, righe, rigaPezzo, 60);
    girano(corpo);
    const sotto = host.querySelector('.sotto-tavola');
    sotto.replaceChildren();
    if (senza && !cercando && !vista.filtro) {
      sotto.append(`${senza} ${senza === 1 ? 'progetto non ha' : 'progetti non hanno'} una giacenza. `, tasto(vista.senza ? 'Nascondili' : 'Mostrali', 'btn btn-sm btn-ghost', () => { vista.senza = !vista.senza; disegna(); }));
    }

    const r = vista.aperto ? tutte.find((x) => x.p.id === vista.aperto) : null;
    if (r) dettaglioPezzo(r); else vista.aperto = null;
    mostraLato('mag-banco', !!r);
  }

  async function salvaCampo(id, campo, valore) {
    const part = await PartDB.getPart(id);
    if (!part || part.deleted || String(part[campo] ?? '') === String(valore)) return;
    part[campo] = valore;
    part.updatedAt = new Date().toISOString();
    part.updatedBy = state.settings.operatorName || 'Operatore';
    await PartDB.savePart(part);
    await A.markPendingSync();
    await A.reloadData();
    disegna();
  }

  function dettaglioPezzo(r) {
    const { p } = r;
    const lato = $('mag-banco').querySelector('.lato');
    const su = lato.dataset.pezzo === p.id ? lato.scrollTop : 0;
    if (lato.dataset.pezzo === p.id && lato.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // si sta scrivendo
    lato.dataset.pezzo = p.id;
    const testa = el('header', 'lato-testa');
    const t = el('div');
    t.append(el('h3', '', p.name || p.id), el('p', '', [p.id, [p.brand, p.model].filter(Boolean).join(' ')].filter(Boolean).join(', ')));
    testa.append(miniatura(p, 'mini grande'), t, tasto('×', 'lato-chiudi', () => apri(null), 'Chiudi il dettaglio'));

    const dati = el('dl', 'lato-dati');
    for (const [k, v, c] of [['A scaffale', r.contato ? String(r.stock) : '—'], ['Impegnati', String(r.presi)], ['Liberi', String(r.liberi), r.poco ? (r.liberi <= 0 ? 'is-err' : 'is-warn') : ''], ['In stampa', String(r.arrivo)]]) {
      const d = el('div');
      d.append(el('dt', '', k), el('dd', c || '', v));
      dati.append(d);
    }

    const campi = el('div', 'lato-campi');
    const campo = (nome, valore, tipo, fai, extra = {}) => {
      const l = el('label', 'linea-campo');
      const i = el('input', 'form-control');
      Object.assign(i, { type: tipo, value: valore }, extra);
      i.addEventListener('change', () => fai(i.value.trim()));
      l.append(el('span', '', nome), i);
      return l;
    };
    const posti = el('datalist');
    posti.id = 'mag-posti';
    posti.append(...Array.from(new Set(parti().map((x) => String(x.stockLocation || '').trim()).filter(Boolean))).sort().slice(0, 100).map((x) => { const o = el('option'); o.value = x; return o; }));
    const dove = campo('Dove sta', r.dove, 'text', (v) => salvaCampo(p.id, 'stockLocation', v), { placeholder: 'Es. Scaffale B2' });
    dove.querySelector('input').setAttribute('list', 'mag-posti');
    campi.append(dove, campo('Scorta minima', r.min === null ? '' : String(r.min), 'number', (v) => salvaCampo(p.id, 'stockMin', v === '' ? '' : Math.max(0, n0(v))), { min: '0', inputMode: 'numeric', placeholder: 'Nessuna' }), posti);

    const az = el('div', 'lato-azioni');
    az.append(tasto('Carica o scarica', 'btn', () => window.PVMagazzino.apriMovimenti('ricambio', p.id)), tasto('Stampa', 'btn', () => ordinaPezzi([r])), tasto('⋯', 'btn btn-ghost tasto-altro', (b) => A.openFilMenu(b, menuPezzo(r).slice(2)), 'Altre azioni'));

    const corpo = [testa, dati, az, campi];
    const chi = OR.raggruppa(state.printQueue).filter((o) => o.aperte.some((j) => j.partId === p.id && j.fromStock));
    if (chi.length) {
      const b = el('div', 'lato-elenco');
      b.append(el('h4', '', 'Impegnati per'));
      for (const o of chi) {
        const x = tasto('', 'lato-voce', () => A.vediOrdine(o.righe[0].id));
        const q = o.aperte.filter((j) => j.partId === p.id && j.fromStock).reduce((n, j) => n + OR.pezzi(j), 0);
        const d = A.formatJobDueMeta(o.consegna, 'In coda');
        x.append(el('span', '', o.cliente || 'Cliente da indicare'), el('small', '', [o.ref, d ? d.text : ''].filter(Boolean).join(', ')), el('b', '', `×${q}`));
        b.append(x);
      }
      corpo.push(b);
    }
    const mov = PVMovimenti.elenco(p, 'ricambio').slice(0, 6);
    if (mov.length) {
      const b = el('div', 'lato-elenco');
      b.append(el('h4', '', 'Ultimi movimenti'));
      for (const m of mov) b.append(rigaMov({ m, tipo: 'ricambio', rec: p }, true));
      corpo.push(b);
    }
    lato.replaceChildren(...corpo);
    lato.scrollTop = su;
  }

  // ================================================================== movimenti
  function tuttiMovimenti() {
    const out = [];
    for (const p of parti()) if (p.mov) for (const m of PVMovimenti.elenco(p, 'ricambio')) out.push({ m, tipo: 'ricambio', rec: p });
    for (const f of A.getActiveFilaments()) if (f.mov) for (const m of PVMovimenti.elenco(f, 'bobina')) out.push({ m, tipo: 'bobina', rec: f });
    return out.sort((a, b) => b.m.quando - a.m.quando);
  }
  const chiE = (x) => (x.tipo === 'ricambio' ? x.rec.name || x.rec.id : nomeFilamento(x.rec));
  const siglaDi = (x) => (x.tipo === 'ricambio' ? x.rec.id : x.rec.code);
  const quanto = (x) => {
    const u = x.tipo === 'bobina' ? ' g' : '';
    return x.m.delta === null || (x.m.conteggio && !x.m.delta) ? `= ${x.m.totale === null ? '' : numero(x.m.totale)}${u}` : `${x.m.delta > 0 ? '+' : '−'}${numero(Math.abs(x.m.delta))}${u}`;
  };
  function rigaMov(x, breve) {
    const r = el('div', `mov-voce-r ${x.m.conteggio ? 'is-conta' : x.m.delta > 0 ? 'is-piu' : 'is-meno'}`);
    const ora = new Date(x.m.quando);
    const t = el('span', 'mov-che');
    if (breve) t.append(el('span', '', x.m.perche || (x.m.conteggio ? 'Conteggio' : 'Movimento')), el('small', '', [ora.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }), x.m.chi].filter(Boolean).join(', ')));
    else {
      const n = tasto('', 'mov-nome', () => window.PVMagazzino.apriMovimenti(x.tipo, x.rec.id));
      if (x.tipo === 'ricambio') n.append(miniatura(x.rec));
      else { const c = el('span', 'mini colore'); c.style.background = x.rec.colorHex || '#6b7280'; n.append(c); }
      const s = el('span');
      s.append(el('strong', '', chiE(x)), el('small', '', siglaDi(x) || ''));
      n.append(s);
      t.append(n, el('span', 'mov-perche', x.m.perche || (x.m.conteggio ? 'Conteggio' : 'Movimento')), el('small', 'mov-chi', [ora.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }), x.m.chi].filter(Boolean).join(', ')));
    }
    r.append(el('b', 'mov-quanto', quanto(x)), t, el('span', 'mov-resta', x.m.totale === null || x.m.totale === '' ? '' : `${numero(x.m.totale)}${x.tipo === 'bobina' ? ' g' : ''}`));
    if (!breve && r.lastChild.textContent) r.lastChild.prepend(el('small', 'solo-largo', 'restano '));
    return r;
  }
  const VERSI = { tutti: () => true, piu: (x) => !x.m.conteggio && x.m.delta > 0, meno: (x) => !x.m.conteggio && x.m.delta < 0, conta: (x) => x.m.conteggio };
  function movimentiVisti() {
    return tuttiMovimenti().filter((x) => (vista.mov.tipo === 'tutti' || x.tipo === vista.mov.tipo) && VERSI[vista.mov.verso](x) && cerca([chiE(x), siglaDi(x), x.m.perche, x.m.chi]));
  }
  function disegnaMovimenti() {
    const tutti = tuttiMovimenti();
    const mese = Date.now() - 30 * 864e5;
    const recenti = tutti.filter((x) => x.m.quando > mese && !x.m.conteggio);
    const somma = (tipo, segno) => recenti.filter((x) => x.tipo === tipo && Math.sign(x.m.delta) === segno).reduce((n, x) => n + Math.abs(x.m.delta), 0);
    disegnaNumeri($('mag-numeri'), [
      { v: `+${numero(somma('ricambio', 1))}`, t: 'pezzi in un mese' }, { v: `−${numero(somma('ricambio', -1))}`, t: 'usciti' },
      { v: `${numero(Math.round(somma('bobina', -1) / 100) / 10)} kg`, t: 'di filamento usati' }
    ]);
    for (const [id, k] of [['mov-di', 'tipo'], ['mov-come', 'verso']]) {
      $(id).querySelectorAll('[data-k]').forEach((b) => {
        b.classList.toggle('active', b.dataset.k === vista.mov[k]);
        b.setAttribute('aria-pressed', b.dataset.k === vista.mov[k] ? 'true' : 'false');
      });
    }
    const l = movimentiVisti();
    const reg = $('mov-registro');
    $('btn-mov-csv').disabled = !l.length;
    if (!l.length) {
      const v = el('div', 'empty-state');
      v.append(el('h3', '', tutti.length ? 'Nessun risultato' : 'Ancora nessun movimento'), el('p', '', tutti.length ? 'Nessun movimento corrisponde ai filtri.' : 'Ogni pezzo che entra o esce, e ogni grammo tolto da una bobina, compare qui con il motivo e chi l\'ha fatto.'));
      reg.replaceChildren(v);
      return;
    }
    const oggi = giorno(Date.now());
    const ieri = giorno(Date.now() - 864e5);
    const righe = [];
    let g = '';
    for (const x of l) {
      const k = giorno(x.m.quando);
      if (k !== g) { g = k; righe.push({ g: k === oggi ? 'Oggi' : k === ieri ? 'Ieri' : new Date(x.m.quando).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: new Date(x.m.quando).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) }); }
      righe.push(x);
    }
    aBlocchi(reg, righe, (x) => (x.g ? el('h3', 'ord-sez', x.g.replace(/^./, (c) => c.toUpperCase())) : rigaMov(x)), 80);
  }
  function csvMovimenti() {
    // uno spazio davanti a = + - @: altrimenti il foglio di calcolo li prende per formule
    const cella = (x) => '"' + String(x === null || x === undefined ? '' : x).replace(/^(?=[=+\-@])/, ' ').replace(/"/g, '""') + '"';
    const it = (n) => (n === null || n === '' || n === undefined ? '' : String(n).replace('.', ','));
    const out = [['Quando', 'Cosa', 'Sigla', 'Nome', 'Movimento', 'Unità', 'Totale dopo', 'Motivo', 'Chi']].concat(movimentiVisti().map((x) => [
      new Date(x.m.quando).toLocaleString('it-IT'), x.tipo === 'ricambio' ? 'Pezzo' : 'Bobina', siglaDi(x), chiE(x), x.m.conteggio && x.m.delta === null ? '' : it(x.m.delta), x.tipo === 'ricambio' ? 'pz' : 'g', it(x.m.totale), x.m.perche, x.m.chi
    ]));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + out.map((r) => r.map(cella).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `Movimenti_Magazzino_${giorno(Date.now())}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ================================================================== inventario
  // Si conta un posto alla volta, anche in più riprese: quello che è già contato resta su questo dispositivo
  const CHIAVE = 'pv_inventario_v1';
  let inv = null;
  try { inv = JSON.parse(localStorage.getItem(CHIAVE) || 'null'); } catch { inv = null; }
  const tieni = () => { try { if (inv) localStorage.setItem(CHIAVE, JSON.stringify(inv)); else localStorage.removeItem(CHIAVE); } catch { /* spazio finito: il conteggio resta aperto finché non si chiude l'app */ } };
  // Accanto a quanti se ne sono contati c'è quanti ne risultavano in quel momento: se prima di salvare ne
  // esce o ne entra uno, il conteggio si sposta con lui invece di cancellare quel movimento.
  const contati = (p) => { const c = inv.conti[p.id]; return c ? Math.max(0, n0(p.stock) + c.n - c.su) : undefined; };
  const SENZA = '\u0000senza';
  const TUTTO = '\u0000tutto';
  const nomePosto = (d) => (d === TUTTO ? 'Tutto il magazzino' : d === SENZA ? 'Senza posizione' : d);
  const daContare = (d) => parti().filter((p) => (d === TUTTO ? true : d === SENZA ? !String(p.stockLocation || '').trim() : String(p.stockLocation || '').trim() === d))
    .sort((a, b) => String(a.stockLocation || 'zzz').localeCompare(String(b.stockLocation || 'zzz'), 'it', { numeric: true }) || String(a.name).localeCompare(String(b.name), 'it'));

  function disegnaInventario() {
    const host = $('mag-inventario');
    if (!inv) { disegnaPosti(host); return; }
    // Una sincronizzazione mentre si conta: il campo in cui si sta scrivendo resta com'è, il resto si aggiorna
    const mia = host.contains(document.activeElement) && document.activeElement.closest('.inv-riga');
    if (mia && host.dataset.dove === inv.dove) {
      const per = new Map(parti().map((p) => [p.id, p]));
      host.querySelectorAll('.inv-riga').forEach((r) => { if (r !== mia && per.has(r.dataset.partId)) r.replaceWith(rigaConteggio(per.get(r.dataset.partId))); });
      aggiornaTesta();
      return;
    }
    host.dataset.dove = inv.dove;
    const lista = daContare(inv.dove);
    const fatti = lista.filter((p) => inv.conti[p.id]);
    const diversi = fatti.filter((p) => contati(p) !== n0(p.stock));
    disegnaNumeri($('mag-numeri'), [{ v: `${fatti.length} di ${lista.length}`, t: 'contati' }, { v: String(diversi.length), t: diversi.length === 1 ? 'da correggere' : 'da correggere', tono: diversi.length ? 'warn' : '' }]);
    const testa = el('div', 'inv-testa');
    const t = el('div');
    t.append(el('h3', '', nomePosto(inv.dove)), el('p', '', 'Scrivi quanti ce ne sono davvero, oppure tocca il numero previsto se è giusto.'));
    const salva = tasto(diversi.length ? `Salva, ${diversi.length} da correggere` : 'Salva il conteggio', 'btn btn-primary', chiudiInventario);
    salva.disabled = !fatti.length;
    testa.append(t, tasto('Lascia perdere', 'btn', async () => {
      if (fatti.length && !await showConfirm({ title: 'Lascia perdere il conteggio', message: `${fatti.length === 1 ? 'Il pezzo contato non viene salvato' : `I ${fatti.length} pezzi contati non vengono salvati`}. Le giacenze restano come sono.`, okText: 'Lascia perdere', cancelText: 'Continua a contare', danger: true })) return;
      inv = null; tieni(); disegna();
    }), salva);
    const box = el('div', 'inv-lista');
    host.replaceChildren(testa, box);
    aBlocchi(box, lista.filter((p) => cerca([p.id, p.name, p.brand, p.model])), rigaConteggio, 60);
  }
  function rigaConteggio(p) {
    const c = contati(p);
    const atteso = n0(p.stock);
    const r = el('div', 'inv-riga' + (c === undefined ? '' : c === atteso ? ' is-giusto' : ' is-diverso'));
    r.dataset.partId = p.id;
    const t = el('span', 'inv-nome');
    t.append(el('strong', '', p.name || p.id), el('small', '', [p.id, inv.dove === TUTTO ? p.stockLocation : ''].filter(Boolean).join(', ')));
    const i = el('input', 'form-control');
    i.type = 'number';
    i.inputMode = 'numeric';
    i.min = '0';
    i.placeholder = '—';
    i.value = c === undefined ? '' : String(c);
    i.setAttribute('aria-label', `Quanti ${p.name} ci sono`);
    let nuova = null;
    const segna = (v) => {
      if (nuova) return nuova; // togliere la riga fa uscire dal campo, che chiederebbe di segnare di nuovo
      if (v === '') delete inv.conti[p.id]; else inv.conti[p.id] = { n: Math.max(0, n0(v)), su: atteso };
      tieni();
      nuova = rigaConteggio(parti().find((x) => x.id === p.id) || p);
      r.replaceWith(nuova);
      aggiornaTesta();
      return nuova;
    };
    i.addEventListener('change', () => { if (r.isConnected) segna(i.value.trim()); });
    i.addEventListener('focus', () => i.select());
    i.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const n = segna(i.value.trim());
      const dopo = n.nextElementSibling && n.nextElementSibling.querySelector('input');
      if (dopo) dopo.focus();
    });
    const giusto = tasto(p.stock === '' || p.stock === null || p.stock === undefined ? 'mai contato' : `${atteso} ✓`, 'btn btn-sm inv-atteso', () => segna(String(atteso)), `Sono ${atteso}, giusto`);
    if (p.stock === '' || p.stock === null || p.stock === undefined) giusto.disabled = true;
    const esito = el('span', 'inv-esito', c === undefined ? '' : c === atteso ? 'giusto' : `${c > atteso ? '+' : '−'}${Math.abs(c - atteso)}`);
    r.append(miniatura(p), t, giusto, i, esito);
    return r;
  }
  function aggiornaTesta() {
    // Solo i numeri in alto: chi sta scrivendo non deve perdere il campo
    const lista = daContare(inv.dove);
    const fatti = lista.filter((p) => inv.conti[p.id]);
    const diversi = fatti.filter((p) => contati(p) !== n0(p.stock));
    disegnaNumeri($('mag-numeri'), [{ v: `${fatti.length} di ${lista.length}`, t: 'contati' }, { v: String(diversi.length), t: 'da correggere', tono: diversi.length ? 'warn' : '' }]);
    const b = $('mag-inventario').querySelector('.inv-testa .btn-primary');
    b.disabled = !fatti.length;
    b.textContent = diversi.length ? `Salva, ${diversi.length} da correggere` : 'Salva il conteggio';
  }
  function disegnaPosti(host) {
    const posti = new Map();
    for (const p of parti()) { const d = String(p.stockLocation || '').trim() || SENZA; posti.set(d, (posti.get(d) || 0) + 1); }
    disegnaNumeri($('mag-numeri'), []);
    const box = el('div', 'inv-posti');
    const intro = el('div', 'inv-intro');
    intro.append(el('h3', '', 'Da dove cominci?'), el('p', '', 'Scegli un posto e conta quello che c\'è. Le differenze diventano movimenti "Inventario"; se ti fermi a metà, riprendi da dove eri.'));
    const comincia = (d) => { inv = { dove: d, da: Date.now(), conti: {} }; tieni(); disegna(); window.scrollTo(0, 0); };
    const ultimo = (d) => {
      const date = daContare(d).map((p) => (p.mov ? PVMovimenti.elenco(p, 'ricambio').find((m) => m.conteggio && /^Inventario/.test(m.perche)) : null)).filter(Boolean).map((m) => m.quando);
      return date.length ? `contato il ${new Date(Math.max(...date)).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}` : 'mai contato';
    };
    const scheda = (d, n) => { const b = tasto('', 'inv-posto', () => comincia(d)); b.append(el('strong', '', nomePosto(d)), el('span', '', `${n} ${n === 1 ? 'pezzo' : 'pezzi'}`), el('small', '', ultimo(d))); return b; };
    const g = el('div', 'inv-griglia');
    const veri = Array.from(posti.entries()).filter(([d]) => d !== SENZA).sort((a, b) => a[0].localeCompare(b[0], 'it', { numeric: true }));
    if (parti().length) g.append(...(posti.size > 1 ? [scheda(TUTTO, parti().length)] : []), ...veri.map(([d, n]) => scheda(d, n)), ...(posti.has(SENZA) ? [scheda(SENZA, posti.get(SENZA))] : []));
    else intro.append(el('p', '', 'Prima serve almeno un progetto.'));
    box.append(intro, g);
    host.replaceChildren(box);
  }
  async function chiudiInventario() {
    const lista = daContare(inv.dove).filter((p) => inv.conti[p.id]);
    if (!lista.length) return;
    const prima = new Map();
    let diversi = 0;
    const daSalvare = [];
    for (const q of lista) {
      const p = await PartDB.getPart(q.id);
      if (!p || p.deleted) continue;
      const c = contati(p);
      prima.set(p.id, { s: p.stock, dopo: c });
      if (c !== n0(p.stock)) diversi++;
      PVMovimenti.imposta(p, 'ricambio', c, { w: 'Inventario', o: A.firmaMovimento() });
      p.updatedAt = new Date().toISOString();
      p.updatedBy = state.settings.operatorName || 'Operatore';
      daSalvare.push(p);
    }
    await PartDB.savePartsBatch(daSalvare);
    const dove = nomePosto(inv.dove);
    inv = null;
    tieni();
    await A.markPendingSync();
    await A.reloadData();
    disegna();
    showToast(`${dove}: ${daSalvare.length} ${daSalvare.length === 1 ? 'pezzo contato' : 'pezzi contati'}, ${diversi ? `${diversi} ${diversi === 1 ? 'corretto' : 'corretti'}` : 'tutto giusto'}.`, 'success', diversi ? {
      label: 'Annulla',
      onClick: async () => {
        const via = [];
        for (const [id, { s, dopo }] of prima) {
          const p = await PartDB.getPart(id);
          if (!p || p.deleted) continue;
          PVMovimenti.imposta(p, 'ricambio', n0(p.stock) === dopo ? s ?? '' : Math.max(0, n0(p.stock) - dopo + n0(s)), { w: 'Annullato: Inventario', o: A.firmaMovimento() });
          p.updatedAt = new Date().toISOString();
          via.push(p);
        }
        await PartDB.savePartsBatch(via);
        await A.markPendingSync();
        await A.reloadData();
        disegna();
      }
    } : undefined);
  }
  // Durante un conteggio, inquadrare l'etichetta di un pezzo porta alla sua riga
  function codiceInventario(codice) {
    if (!inv || state.activeView !== 'magazzino' || state.magScheda !== 'inventario') return false;
    const p = parti().find((x) => x.id.toLowerCase() === String(codice).trim().toLowerCase());
    if (!p) return false;
    if (!daContare(inv.dove).includes(p)) { showToast(`${p.name} dovrebbe stare in: ${p.stockLocation || 'nessuna posizione'}.`, 'info'); return true; }
    let r = $('mag-inventario').querySelector(`.inv-riga[data-part-id="${CSS.escape(p.id)}"]`);
    if (!r) { r = rigaConteggio(p); $('mag-inventario').querySelector('.inv-lista').prepend(r); }
    r.scrollIntoView({ block: 'center' });
    r.querySelector('input').focus();
    return true;
  }

  // ==================================================================
  function disegna() {
    if (state.activeView !== 'magazzino') return;
    const s = state.magScheda;
    A.updateResetFiltersVisibility();
    A.updateSearchPlaceholder();
    A.aggiornaNuovo();
    $('view-magazzino').dataset.scheda = s;
    $('mag-schede').querySelectorAll('[data-scheda]').forEach((b) => {
      b.classList.toggle('active', b.dataset.scheda === s);
      b.setAttribute('aria-selected', b.dataset.scheda === s ? 'true' : 'false');
    });
    document.querySelectorAll('#view-magazzino .mag-pannello').forEach((p) => p.classList.toggle('hidden', p.dataset.pannello !== s));
    $('mag-barra').querySelectorAll('.barra-fine').forEach((b) => b.classList.toggle('hidden', b.dataset.per !== s));
    if (s === 'bobine') A.renderFilamentsView();
    else if (s === 'movimenti') disegnaMovimenti();
    else if (s === 'inventario') disegnaInventario();
    else disegnaPezzi();
  }
  function vaiMagazzino(scheda = 'pezzi', filtro = '') {
    state.magScheda = scheda;
    if (scheda === 'pezzi') { vista.filtro = filtro; vista.aperto = null; }
    if (scheda === 'bobine') { state.filAvailabilityFilter = filtro || 'all'; state.filSelectedGroup = null; }
    A.switchView('magazzino');
    disegna();
  }

  function eventiMagazzino() {
    $('mag-schede').addEventListener('click', (e) => {
      const b = e.target.closest('[data-scheda]');
      if (!b || b.dataset.scheda === state.magScheda) return;
      state.magScheda = b.dataset.scheda;
      if (state.filSelectedGroup) { state.filSelectedGroup = null; A.syncFilamentDetailChrome(false); }
      disegna();
      window.scrollTo(0, 0);
    });
    const voci = () => [
      { label: 'Etichette QR', hint: 'Dei pezzi a scaffale', run: () => printWarehouseQrLabels(parti().filter((p) => n0(p.stock) > 0)) },
      { label: 'Fai l\'inventario', hint: 'Un posto alla volta, anche dal telefono', run: () => vaiMagazzino('inventario') },
      { label: vista.senza ? 'Solo i pezzi contati' : 'Mostra tutti i progetti', hint: 'Anche quelli senza giacenza', run: () => { vista.senza = !vista.senza; disegna(); } }
    ];
    A.vociSezione.pezzi = voci;
    A.vociSezione.movimenti = () => [{ label: 'Esporta CSV', run: csvMovimenti }];
    $('btn-mag-altro').addEventListener('click', (e) => A.openFilMenu(e.currentTarget, voci()));
    for (const [id, k] of [['mov-di', 'tipo'], ['mov-come', 'verso']]) $(id).addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { vista.mov[k] = b.dataset.k; disegna(); } });
    $('btn-mov-csv').addEventListener('click', csvMovimenti);
    $('mag-banco-velo').addEventListener('click', () => apri(null));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && vista.aperto && state.activeView === 'magazzino' && state.magScheda === 'pezzi' && !document.querySelector('.modal-backdrop:not(.hidden)')) apri(null);
    });
    window.matchMedia('(min-width: 1181px)').addEventListener('change', () => { if (state.activeView === 'magazzino' && vista.aperto) mostraLato('mag-banco', true); });
  }

  // Per gli altri file
  Object.assign(A, { codiceInventario, eventiMagazzino, renderMagazzino: disegna, vaiMagazzino });
})();
