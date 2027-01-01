/*
 * PartVault Studio — la finestra di un ordine: cliente, consegna e tutti i pezzi che servono.
 * Per ogni pezzo si vede subito quanto c'è a scaffale: quello si prende da lì, il resto va in stampa.
 * Le righe da salvare le prepara conti_ordini.js (componi).
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const OR = window.PVOrdini;
  const {
    $, state, applica, chiudiModulo, closeModal, comeSiFa, el, formatMoney, formatPrintTime, getActiveQueueJobs, getDefaultPrinter,
    miniatura, openModal, previsione, PZ, quandoBreve, randomFileId, salvaERidisegna, saveKitTemplatesToStorage, schermoLargo, segnaModulo, showConfirm,
    showToast, tasto, unaVolta
  } = A;

  // L'ordine che si sta scrivendo. `linee` una voce per pezzo, `kit` i Kit che ci sono dentro.
  let bozza = null;
  let base = null;

  const parte = (id) => state.parts.find((p) => p.id === id) || null;
  const intero = (v, min = 0) => Math.max(min, parseInt(v, 10) || 0);
  const prezzoDi = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : ''; };
  const scritto = (n) => (n === '' || n === undefined || n === null || isNaN(Number(n)) ? '' : String(Math.round(Number(n) * 100) / 100).replace('.', ','));
  const magazzino = () => bozza.magazzino;
  const daRifare = (l) => l.qty - l.fissi;                               // pezzi che si possono ancora decidere
  const scaffale = (l) => (magazzino() ? 0 : Math.min(daRifare(l), l.scaffale === null ? l.liberi : l.scaffale, l.liberi));
  const stampa = (l) => daRifare(l) - scaffale(l);

  function lineaNuova(partId, dati = {}) {
    const p = parte(partId);
    const pr = getDefaultPrinter();
    return Object.assign({
      id: randomFileId('l'), partId, partName: p ? p.name : partId, qty: 1, fissi: 0, scaffale: null, liberi: OR.liberi(p && p.stock, bozza.presi.get(partId)),
      prezzo: p && p.price !== '' && p.price !== null && !isNaN(Number(p.price)) ? Number(p.price) : '',
      filamentId: (p && p.filamentId) || '', printerId: (p && p.printerId) || (pr ? pr.id : ''), notes: '', kit: '', perKit: 1, righe: [], aperta: false
    }, dati);
  }

  // Le righe salvate tornano voci: quelle uguali insieme, i pezzi già fatti non si possono togliere
  function daRighe(o) {
    const kit = new Map(OR.kitDi(o).map((k) => [k.id, { id: k.id, nome: k.nome, qty: k.qty, prezzo: k.prezzo === undefined || k.prezzo === '' ? '' : Number((Number(k.prezzo) / k.qty).toFixed(2)) }]));
    const linee = OR.voci(o).map((v) => {
      const f = OR.fermi(v.righe);
      const libera = v.righe.find((j) => j.status === 'In coda' || (j.fromStock && j.status === 'Pronto')) || v.righe[0];
      const k = kit.get(v.bundleId);
      return lineaNuova(v.partId, {
        partName: v.nome, qty: v.qty, fissi: f.fissi, scaffale: f.scaffale || f.stampa ? f.scaffale : null, prezzo: libera.unitPrice ?? '',
        filamentId: libera.filamentId || '', printerId: libera.printerId || '', notes: libera.notes || '', righe: v.righe.map((j) => j.id),
        kit: v.bundleId, perKit: k ? Math.max(1, Math.round(v.qty / k.qty)) : 1
      });
    });
    return { linee, kit: Array.from(kit.values()) };
  }

  /**
   * apriOrdine()                          un ordine nuovo
   * apriOrdine({ pezzi: [{partId, qty}], magazzino })   con qualcosa già dentro
   * apriOrdine({ riga: idRiga })          l'ordine di cui fa parte quella riga
   */
  function apriOrdine({ riga = '', pezzi = [], magazzino: perScorta = false, cliente = '', nota = '', richiesta = '' } = {}) {
    if (!state.parts.length) { showToast('Prima serve almeno un progetto: è il pezzo da ordinare.', 'info'); return; }
    const o = riga ? OR.diRiga(state.printQueue, riga) : null;
    if (riga && !o) { showToast('Questo ordine non c\'è più.', 'info'); return; }
    const mie = new Set(o ? o.righe.map((j) => j.id) : []);
    bozza = {
      riga: o ? o.righe[0].id : '', orderId: o ? o.righe[0].orderId || randomFileId('ord') : randomFileId('ord'), note: o ? mie : new Set(),
      magazzino: o ? o.magazzino : perScorta, richiesta, presi: OR.impegnati(state.printQueue, mie), linee: [], kit: []
    };
    if (o) Object.assign(bozza, daRighe(o));
    else bozza.linee = pezzi.filter((x) => parte(x.partId)).map((x) => lineaNuova(x.partId, { qty: intero(x.qty || 1, 1) }));

    $('ord-titolo').textContent = o ? 'Modifica ordine' : 'Nuovo ordine';
    $('ord-client').value = o ? o.cliente : cliente;
    $('ord-ref').value = o && o.ref ? o.ref : window.PVSigle.ordine(state.printQueue);
    $('ord-rif-cliente').value = o ? o.rifCliente : '';
    $('ord-data').value = o ? o.consegna : '';
    $('ord-nota').value = o ? o.nota : nota;
    $('ord-altro').open = !!(nota || (o && (o.rifCliente || o.nota)));
    scegliPriorita(o ? o.priorita : 'normale');
    $('ord-cerca').value = '';
    $('ord-trovati').classList.add('hidden');
    $('btn-ord-salva').textContent = o ? 'Salva' : 'Crea ordine';
    const nomi = Array.from(new Set(getActiveQueueJobs().concat(state.printQueue.filter((j) => j && j.status === 'Completato')).map((j) => String(j.client || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'it'));
    $('ord-clienti').replaceChildren(...nomi.slice(0, 80).map((n) => { const x = el('option'); x.value = n; return x; }));
    scegliPer(bozza.magazzino);
    disegna();
    base = testata();
    segnaModulo('ordine-modal');
    openModal('ordine-modal');
    $('ordine-form').scrollTop = 0;
    // Su computer si parte dal campo che serve; sul telefono la tastiera coprirebbe mezza finestra
    if (window.matchMedia('(pointer: fine)').matches) (o || bozza.magazzino ? $('ord-cerca') : $('ord-client')).focus({ preventScroll: true });
  }

  function scegliPer(mag) {
    bozza.magazzino = mag;
    $('ord-per').querySelectorAll('[data-per]').forEach((b) => {
      const s = (b.dataset.per === 'magazzino') === mag;
      b.classList.toggle('active', s);
      b.setAttribute('aria-checked', s ? 'true' : 'false');
    });
    $('ord-campo-cliente').classList.toggle('hidden', mag);
  }
  function scegliPriorita(p) {
    $('ord-priorita').value = p;
    $('ord-prio').querySelectorAll('[data-prio]').forEach((b) => {
      b.classList.toggle('active', b.dataset.prio === p);
      b.setAttribute('aria-checked', b.dataset.prio === p ? 'true' : 'false');
    });
  }

  const testata = () => ({
    client: bozza.magazzino ? '' : $('ord-client').value.trim(), forStock: bozza.magazzino, orderRef: $('ord-ref').value.trim(),
    clientRef: $('ord-rif-cliente').value.trim(), dueDate: $('ord-data').value, priority: $('ord-priorita').value, orderNote: $('ord-nota').value.trim()
  });
  // Quello che non è un campo con un id, per sapere se chiudendo si perde qualcosa (base.js)
  const firmaOrdine = () => (bozza ? JSON.stringify([bozza.magazzino, bozza.kit, bozza.linee.map((l) => [l.partId, l.qty, scaffale(l), l.prezzo, l.filamentId, l.printerId, l.notes, l.kit])]) : '');

  // ------------------------------------------------------------------ voci
  function contatore(valore, min, fai, etichetta, max = 9999) {
    const s = el('span', 'conta');
    const i = el('input');
    i.type = 'number';
    i.inputMode = 'numeric';
    i.min = String(min);
    i.value = String(valore);
    i.setAttribute('aria-label', etichetta);
    const metti = (n, disegnaDopo) => { const v = Math.min(max, Math.max(min, n)); i.value = String(v); fai(v, disegnaDopo); };
    const meno = tasto('−', 'conta-t', () => metti(intero(i.value) - 1, true), `Uno in meno: ${etichetta}`);
    const piu = tasto('+', 'conta-t', () => metti(intero(i.value) + 1, true), `Uno in più: ${etichetta}`);
    meno.disabled = valore <= min;
    piu.disabled = valore >= max;
    i.addEventListener('change', () => metti(intero(i.value, min), true));
    i.addEventListener('focus', () => i.select());
    s.append(meno, i, piu);
    return s;
  }
  function campoPrezzo(v, fai, etichetta) {
    const s = el('label', 'soldi');
    const i = el('input');
    i.type = 'text';
    i.inputMode = 'decimal';
    i.value = scritto(v);
    i.placeholder = '0';
    i.setAttribute('aria-label', etichetta);
    i.addEventListener('input', () => { fai(prezzoDi(i.value)); aggiornaTotali(); });
    s.append(i, el('span', '', '€'));
    return s;
  }

  function doveSiPrende(l) {
    const p = parte(l.partId);
    const box = el('div', 'linea-da');
    if (l.fissi) box.append(el('span', '', `${l.fissi} già ${l.fissi === 1 ? 'fatto o in stampa' : 'fatti o in stampa'}`));
    if (!daRifare(l)) return box;
    const s = scaffale(l);
    if (magazzino() || !l.liberi) {
      const presi = bozza.presi.get(l.partId) || 0;
      box.append(el('span', '', `${daRifare(l)} da stampare`));
      if (!magazzino() && presi && p && Number(p.stock) > 0) box.append(el('small', '', `A scaffale ${p.stock}, già ${presi === 1 ? 'impegnato' : 'impegnati'} per altri ordini`));
      return box;
    }
    box.append(el('span', '', 'Dallo scaffale'), contatore(s, 0, (n, r) => { l.scaffale = n; if (r) disegna(); }, `pezzi di ${l.partName} dallo scaffale`, Math.min(l.liberi, daRifare(l))),
      el('span', '', stampa(l) ? `e ${stampa(l)} da stampare` : 'niente da stampare'));
    box.append(el('small', '', `${l.liberi} ${l.liberi === 1 ? 'libero' : 'liberi'}${p && p.stockLocation ? `, ${p.stockLocation}` : ''}`));
    return box;
  }

  function dettagliLinea(l) {
    const d = el('div', 'linea-dettagli');
    const campo = (nome, input) => { const g = el('label', 'linea-campo'); g.append(el('span', '', nome), input); return g; };
    const fil = el('select', 'form-control');
    fil.append(el('option', '', 'Nessuno'));
    fil.firstChild.value = '';
    A.fillFilamentGroupOptions(fil, A.getActiveFilaments(), l.filamentId);
    fil.value = l.filamentId;
    if (fil.selectedIndex < 0) fil.value = '';
    fil.addEventListener('change', () => { l.filamentId = fil.value; });
    const st = el('select', 'form-control');
    st.append(...[{ id: '', name: 'Da scegliere' }].concat(A.getActivePrinters()).map((p) => { const o = el('option', '', p.name); o.value = p.id; return o; }));
    st.value = l.printerId;
    st.addEventListener('change', () => { l.printerId = st.value; aggiornaTotali(); });
    const no = el('input', 'form-control');
    no.type = 'text';
    no.value = l.notes;
    no.placeholder = 'Es. inserto in ottone M6';
    no.addEventListener('input', () => { l.notes = no.value; });
    d.append(campo('Filamento', fil), campo('Stampante', st), campo('Nota per chi stampa', no));
    return d;
  }

  function disegnaLinea(l) {
    const p = parte(l.partId);
    const li = el('li', 'linea' + (l.kit ? ' nel-kit' : ''));
    li.dataset.pezzo = l.partId;
    const nome = el('div', 'linea-nome');
    nome.append(el('strong', '', (p && p.name) || l.partName), el('small', '', [l.partId, p && [p.brand, p.model].filter(Boolean).join(' ')].filter(Boolean).join(', ')));
    li.append(miniatura(p), nome);
    if (l.kit) li.append(el('b', 'linea-qta', `×${l.qty}`));
    else {
      li.append(contatore(l.qty, Math.max(1, l.fissi), (n, r) => { l.qty = n; if (r) disegna(); }, `quantità di ${l.partName}`));
      if (!magazzino()) li.append(campoPrezzo(l.prezzo, (v) => { l.prezzo = v; }, `prezzo di un ${l.partName}`), el('b', 'linea-tot', Number(l.prezzo) > 0 ? formatMoney(Number(l.prezzo) * l.qty) : '—'));
    }
    const az = el('div', 'linea-azioni');
    az.append(tasto(l.aperta ? 'Meno' : 'Dettagli', 'btn btn-sm btn-ghost', () => { l.aperta = !l.aperta; disegna(); }));
    if (!l.kit) {
      const x = tasto('×', 'btn btn-sm btn-ghost', () => { bozza.linee = bozza.linee.filter((y) => y !== l); disegna(); }, `Togli ${l.partName}`);
      if (l.fissi) { x.disabled = true; x.title = 'È già stato stampato o consegnato in parte'; }
      az.append(x);
    }
    li.append(az, doveSiPrende(l));
    if (l.aperta) li.append(dettagliLinea(l));
    return li;
  }

  function disegnaKit(k) {
    const li = el('li', 'linea-kit');
    const nome = el('input', 'form-control');
    nome.type = 'text';
    nome.value = k.nome;
    nome.placeholder = 'Nome del Kit';
    nome.maxLength = 60;
    nome.setAttribute('aria-label', 'Nome del Kit');
    nome.addEventListener('input', () => { k.nome = nome.value; });
    const mie = bozza.linee.filter((l) => l.kit === k.id);
    const min = Math.max(1, ...mie.map((l) => Math.ceil(l.fissi / l.perKit)));
    li.append(el('span', 'segno', 'Kit'), nome, contatore(k.qty, min, (n, r) => { k.qty = n; for (const l of mie) l.qty = l.perKit * n; if (r) disegna(); }, 'quanti Kit'));
    if (!magazzino()) {
      const somma = mie.reduce((s, l) => s + (Number(l.prezzo) || 0) * l.perKit, 0);
      const c = campoPrezzo(k.prezzo, (v) => { k.prezzo = v; }, 'prezzo di un Kit');
      c.querySelector('input').placeholder = scritto(somma) || '0';
      li.append(c, el('b', 'linea-tot', formatMoney((k.prezzo === '' ? somma : Number(k.prezzo)) * k.qty)));
    }
    const az = el('div', 'linea-azioni');
    az.append(tasto('Sciogli', 'btn btn-sm btn-ghost', () => { for (const l of mie) l.kit = ''; bozza.kit = bozza.kit.filter((x) => x !== k); disegna(); }, 'I pezzi restano, ognuno con il suo prezzo'));
    const x = tasto('×', 'btn btn-sm btn-ghost', () => { bozza.kit = bozza.kit.filter((y) => y !== k); bozza.linee = bozza.linee.filter((l) => l.kit !== k.id); disegna(); }, 'Togli il Kit');
    x.disabled = mie.some((l) => l.fissi);
    az.append(x);
    li.append(az);
    const s = el('label', 'kit-salva');
    const c = el('input');
    c.type = 'checkbox';
    c.checked = !!k.salva;
    c.addEventListener('change', () => { k.salva = c.checked; });
    s.append(c, el('span', '', state.kitTemplates.some((t) => t.name.toLowerCase() === k.nome.trim().toLowerCase()) ? 'Aggiorna il Kit salvato' : 'Salvalo per i prossimi ordini'));
    li.append(s);
    return li;
  }

  function disegna() {
    const ul = $('ord-linee');
    const sposta = window.PVMotion && !$('ordine-modal').classList.contains('hidden') ? window.PVMotion.flip(ul, '.linea', ['pezzo']) : null;
    const sciolte = bozza.linee.filter((l) => !l.kit);
    ul.replaceChildren(
      ...bozza.kit.flatMap((k) => [disegnaKit(k), ...bozza.linee.filter((l) => l.kit === k.id).map(disegnaLinea)]),
      ...sciolte.map(disegnaLinea)
    );
    $('ord-vuoto').classList.toggle('hidden', bozza.linee.length > 0);
    $('btn-ord-kit').classList.toggle('hidden', sciolte.length < 2 || sciolte.some((l) => l.fissi));
    aggiornaTotali();
    if (sposta) sposta();
  }

  function aggiornaTotali() {
    const pezzi = bozza.linee.reduce((n, l) => n + l.qty, 0);
    let euro = bozza.linee.filter((l) => !l.kit).reduce((n, l) => n + (Number(l.prezzo) || 0) * l.qty, 0);
    for (const k of bozza.kit) euro += (k.prezzo === '' ? bozza.linee.filter((l) => l.kit === k.id).reduce((n, l) => n + (Number(l.prezzo) || 0) * l.perKit, 0) : Number(k.prezzo)) * k.qty;
    const vecchie = new Set(bozza.linee.flatMap((l) => l.righe));
    const prio = $('ord-priorita').value;
    const data = $('ord-data').value;
    let minuti = 0;
    let piatti = 0;
    const bozze = [];
    for (const l of bozza.linee) {
      const n = stampa(l);
      if (n <= 0) continue;
      const p = parte(l.partId);
      const pn = PZ.piano(p || {}, n, 0);
      minuti += pn.minuti;
      piatti += pn.piatti;
      bozze.push({ id: l.id, partId: l.partId, qty: n, status: 'In coda', printerId: l.printerId, dueDate: data, priority: prio, createdAt: new Date().toISOString() });
    }
    // Le righe dell'ordine già in stampa contano per dire quando è pronto tutto
    for (const j of state.printQueue) if (j && vecchie.has(j.id) && !j.deleted && j.status === 'In stampa') bozze.push(j);
    const p = previsione(bozze, data, prio);
    const scaff = bozza.linee.reduce((n, l) => n + scaffale(l), 0);
    $('ord-somma').replaceChildren(...[
      ['Pezzi', String(pezzi || '—')],
      ['Da stampare', minuti ? `${formatPrintTime(minuti)}${piatti > 1 ? `, ${piatti} piatti` : ''}` : pezzi && scaff === pezzi ? 'Niente' : '—'],
      ['Pronto', p.t ? quandoBreve(p.t) : pezzi && !bozze.length ? 'Subito' : '—', p.tardi ? 'is-warn' : ''],
      ...(magazzino() ? [] : [['Totale', euro > 0 ? formatMoney(euro) : '—']])
    ].map(([k, v, c]) => { const d = el('div'); d.append(el('dt', '', k), el('dd', c || '', v)); return d; }));
    $('ord-tardi').textContent = p.avviso;
    $('ord-tardi').classList.toggle('hidden', !p.tardi);
    $('ord-linee').querySelectorAll('.linea:not(.nel-kit) .linea-tot').forEach((x, i) => { const l = bozza.linee.filter((y) => !y.kit)[i]; x.textContent = Number(l.prezzo) > 0 ? formatMoney(Number(l.prezzo) * l.qty) : '—'; });
    $('ord-linee').querySelectorAll('.linea-kit .linea-tot').forEach((x, i) => { const k = bozza.kit[i]; x.textContent = formatMoney((k.prezzo === '' ? bozza.linee.filter((l) => l.kit === k.id).reduce((n, l) => n + (Number(l.prezzo) || 0) * l.perKit, 0) : Number(k.prezzo)) * k.qty); });
  }

  // ------------------------------------------------------------------ aggiungere pezzi
  let scelto = 0;
  function cerca() {
    const q = $('ord-cerca').value.trim();
    const box = $('ord-trovati');
    const kit = state.kitTemplates.filter((t) => !q || t.name.toLowerCase().includes(q.toLowerCase()));
    const trova = (p) => {
      const testo = [p.id, p.name, p.brand, p.model, window.PVAttrezzi.ricerca(p)].filter(Boolean).join(' ');
      return window.PVSearch && window.PVSearch.matchText ? window.PVSearch.matchText(q, testo) : testo.toLowerCase().includes(q.toLowerCase());
    };
    const usati = new Map();
    for (const j of state.printQueue) if (j) usati.set(j.partId, Math.max(usati.get(j.partId) || 0, Date.parse(j.createdAt || 0) || 0));
    const parti = state.parts.filter((p) => !p.deleted && (!q || trova(p)))
      .sort((a, b) => (q ? (b.id.toLowerCase() === q.toLowerCase()) - (a.id.toLowerCase() === q.toLowerCase()) : 0) || (usati.get(b.id) || 0) - (usati.get(a.id) || 0) || String(a.name).localeCompare(String(b.name), 'it')).slice(0, 30);
    scelto = 0;
    const voce = (cls) => { const b = el('button', 'trovato' + (cls || '')); b.type = 'button'; b.setAttribute('role', 'option'); return b; };
    const righe = parti.map((p) => {
      const b = voce();
      const t = el('span');
      t.append(el('strong', '', p.name || p.id), el('small', '', [p.id, [p.brand, p.model].filter(Boolean).join(' ')].filter(Boolean).join(', ')));
      const n = OR.liberi(p.stock, bozza.presi.get(p.id));
      b.append(miniatura(p), t, el('em', n ? 'is-ok' : '', n ? `${n} ${n === 1 ? 'libero' : 'liberi'}` : 'da stampare'));
      b.addEventListener('click', () => aggiungi(p.id));
      return b;
    });
    const kits = kit.slice(0, 12).map((k) => {
      const r = el('div', 'trovato-kit');
      const b = voce();
      const t = el('span');
      t.append(el('strong', '', k.name), el('small', '', `Kit da ${k.items.length} ${k.items.length === 1 ? 'pezzo' : 'pezzi'}`));
      b.append(el('span', 'segno', 'Kit'), t, el('em', '', k.defaultPrice !== '' && k.defaultPrice !== undefined ? formatMoney(k.defaultPrice) : ''));
      b.addEventListener('click', () => aggiungiKit(k));
      r.append(b, tasto('×', 'btn btn-sm btn-ghost', async () => {
        if (!await showConfirm({ title: `Dimentica il Kit "${k.name}"`, message: 'Gli ordini già fatti non cambiano.', okText: 'Dimentica', danger: true })) return;
        state.kitTemplates = state.kitTemplates.filter((x) => x.id !== k.id);
        await saveKitTemplatesToStorage();
        cerca();
      }, `Dimentica il Kit ${k.name}`));
      return r;
    });
    box.replaceChildren(...(q ? righe.concat(kits) : kits.concat(righe)));
    if (!box.childElementCount) box.append(el('p', 'trovato-niente', 'Nessun pezzo con questo nome. Si creano in Progetti.'));
    box.classList.remove('hidden');
    segnaScelto();
  }
  function segnaScelto() {
    const l = Array.from($('ord-trovati').querySelectorAll('.trovato'));
    scelto = Math.max(0, Math.min(l.length - 1, scelto));
    l.forEach((b, i) => { b.classList.toggle('is-scelto', i === scelto); b.setAttribute('aria-selected', i === scelto ? 'true' : 'false'); });
    if (l[scelto]) l[scelto].scrollIntoView({ block: 'nearest' });
    return l;
  }
  function chiudiCerca(pulisci) {
    if (pulisci) $('ord-cerca').value = '';
    $('ord-trovati').classList.add('hidden');
  }
  function aggiungi(partId) {
    const c = bozza.linee.find((l) => l.partId === partId && !l.kit);
    if (c) c.qty += 1; else bozza.linee.push(lineaNuova(partId));
    chiudiCerca(true);
    disegna();
    const li = $('ord-linee').querySelector(`.linea[data-pezzo="${CSS.escape(partId)}"]:not(.nel-kit)`);
    if (li) { li.scrollIntoView({ block: 'nearest' }); li.classList.add('is-nuova'); }
    if (window.matchMedia('(pointer: fine)').matches) $('ord-cerca').focus({ preventScroll: true });
    chiudiCerca();
  }
  function aggiungiKit(t) {
    const buoni = t.items.filter((x) => parte(x.partId));
    if (!buoni.length) { showToast('I pezzi di questo Kit non ci sono più in Progetti.', 'error'); return; }
    const k = { id: randomFileId('bnd'), nome: t.name, qty: 1, prezzo: t.defaultPrice === undefined || t.defaultPrice === '' ? '' : Number(t.defaultPrice) };
    bozza.kit.push(k);
    for (const x of buoni) {
      const n = intero(x.qtyPerKit || 1, 1);
      const l = lineaNuova(x.partId, { kit: k.id, perKit: n, qty: n });
      if (x.filamentId) l.filamentId = x.filamentId;
      if (x.printerId) l.printerId = x.printerId;
      bozza.linee.push(l);
    }
    if (buoni.length < t.items.length) showToast(`${t.items.length - buoni.length} pezzi del Kit non ci sono più in Progetti: aggiunti gli altri.`, 'info');
    chiudiCerca(true);
    disegna();
  }
  function faiKit() {
    const sciolte = bozza.linee.filter((l) => !l.kit);
    const k = { id: randomFileId('bnd'), nome: '', qty: 1, prezzo: '', salva: true };
    bozza.kit.push(k);
    for (const l of sciolte) { l.kit = k.id; l.perKit = l.qty; }
    disegna();
    const i = $('ord-linee').querySelectorAll('.linea-kit input[type="text"]');
    if (i.length) i[(bozza.kit.length - 1) * (magazzino() ? 1 : 2)].focus();
  }

  // ------------------------------------------------------------------ salvare
  async function salva(e) {
    if (e) e.preventDefault();
    const t = testata();
    const errore = (testo, campo) => { showToast(testo, 'error'); if (campo) $(campo).focus(); };
    if (!bozza.linee.length) { errore('Aggiungi almeno un pezzo.', 'ord-cerca'); return; }
    if (!t.forStock && !t.client) { errore('Scrivi per chi è, oppure scegli "Per il magazzino".', 'ord-client'); return; }
    if (bozza.kit.some((k) => !k.nome.trim())) { errore('Dai un nome al Kit.'); const i = $('ord-linee').querySelector('.linea-kit input[type="text"]'); if (i) i.focus(); return; }

    // L'ordine com'è adesso: mentre si scriveva può essere partita una stampa, qui o su un altro dispositivo
    const ora = bozza.riga ? OR.diRiga(state.printQueue, bozza.riga) : null;
    const righe = ora ? ora.righe.filter((j) => bozza.note.has(j.id)) : [];
    if (ora) {
      const adesso = { client: ora.cliente, orderRef: ora.ref, clientRef: ora.rifCliente, dueDate: ora.consegna, priority: ora.priorita, orderNote: ora.nota };
      for (const k of Object.keys(adesso)) if (t[k] === base[k]) t[k] = adesso[k]; // non toccato: vale quello che c'è
    }
    if (!t.orderRef) t.orderRef = window.PVSigle.ordine(state.printQueue);
    const doppio = state.printQueue.some((j) => j && !j.deleted && !bozza.note.has(j.id) && j.orderId && j.orderId !== bozza.orderId && String(j.orderRef || '').toUpperCase() === t.orderRef.toUpperCase());
    if (doppio) { $('ord-altro').open = true; errore(`Il riferimento ${t.orderRef} è già di un altro ordine.`, 'ord-ref'); return; }

    const kit = new Map(bozza.kit.map((k) => [k.id, { id: k.id, nome: k.nome.trim(), qty: k.qty, prezzo: k.prezzo === '' ? '' : Number((k.prezzo * k.qty).toFixed(2)) }]));
    const linee = bozza.linee.map((l) => {
      const p = parte(l.partId);
      const mie = righe.filter((j) => l.righe.includes(j.id));
      const f = mie.length ? OR.fermi(mie) : { fissi: 0 };
      const resta = Math.max(0, l.qty - f.fissi);
      const s = Math.min(resta, scaffale(l));
      return {
        partId: l.partId, partName: (p && p.name) || l.partName, unitMinutes: (p && p.printTimeMinutes) || 0, unitPrice: l.prezzo, scaffale: s, stampa: resta - s,
        filamentId: l.filamentId, printerId: l.printerId, notes: l.notes.trim(), kit: kit.get(l.kit) || null, righe: l.righe
      };
    });
    const r = OR.componi({
      righe, testata: Object.assign(t, { orderId: bozza.orderId }), linee,
      ora: new Date().toISOString(), id: () => randomFileId('job'), chi: state.settings.operatorName || 'Operatore'
    });
    applica(r);
    const primo = (r.nuove[0] || righe[0] || {}).id || null;
    // Sul telefono il dettaglio copre tutto: dopo un ordine nuovo si resta sull'elenco, pronti per il prossimo
    const mostra = state.activeView === 'queue' && (!!bozza.riga || schermoLargo());
    if (state.activeView === 'queue') { state.ordScheda = 'ordini'; state.ordAperto = mostra ? primo : null; }
    await salvaERidisegna();
    for (const k of bozza.kit.filter((x) => x.salva)) {
      await A.salvaComeKit(bozza.linee.filter((l) => l.kit === k.id).map((l) => ({ partId: l.partId, qty: l.qty, filamentId: l.filamentId, printerId: l.printerId })), k.nome.trim(), { quanti: k.qty, prezzo: k.prezzo });
    }
    closeModal('ordine-modal');
    if (bozza.richiesta) await A.chiudiRichiesta(bozza.richiesta);
    const conto = { scaffale: linee.reduce((n, l) => n + l.scaffale, 0), stampa: linee.reduce((n, l) => n + l.stampa, 0) };
    showToast(`Ordine ${t.orderRef}${t.client ? ` per ${t.client}` : ''} ${bozza.riga ? 'salvato' : 'creato'}${comeSiFa(conto) ? `: ${comeSiFa(conto)}` : ''}.`, 'success',
      mostra || !primo ? undefined : { label: 'Vedi', onClick: () => A.vediOrdine(primo) });
  }
  const salvaOrdine = unaVolta(salva, 'ordine-modal');

  function eventiModuloOrdine() {
    $('ordine-form').addEventListener('submit', salvaOrdine);
    $('ordine-modal').addEventListener('click', (e) => { if (e.target === $('ordine-modal')) chiudiModulo('ordine-modal'); });
    $('ord-per').addEventListener('click', (e) => { const b = e.target.closest('[data-per]'); if (b) { scegliPer(b.dataset.per === 'magazzino'); disegna(); } });
    $('ord-prio').addEventListener('click', (e) => { const b = e.target.closest('[data-prio]'); if (b) { scegliPriorita(b.dataset.prio); aggiornaTotali(); } });
    $('ord-data').addEventListener('change', aggiornaTotali);
    $('ord-date').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tra]');
      if (!b) return;
      if (b.dataset.tra === '') $('ord-data').value = '';
      else {
        const d = new Date();
        d.setDate(d.getDate() + Number(b.dataset.tra));
        $('ord-data').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      aggiornaTotali();
    });
    $('btn-ord-sigla').addEventListener('click', () => { $('ord-ref').value = window.PVSigle.ordine(state.printQueue); });
    $('btn-ord-kit').addEventListener('click', faiKit);
    const c = $('ord-cerca');
    c.addEventListener('input', cerca);
    c.addEventListener('click', () => { if ($('ord-trovati').classList.contains('hidden')) cerca(); });
    c.addEventListener('keydown', (e) => {
      const chiuso = $('ord-trovati').classList.contains('hidden');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (chiuso) cerca(); else { scelto += e.key === 'ArrowDown' ? 1 : -1; segnaScelto(); } } else if (e.key === 'Enter') { e.preventDefault(); if (!chiuso) { const b = segnaScelto()[scelto]; if (b) b.click(); } } else if (e.key === 'Escape' && !chiuso) { e.stopPropagation(); chiudiCerca(); }
    });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.ord-cerca')) chiudiCerca(); });
  }

  // Per gli altri file
  Object.assign(A, { apriOrdine, eventiModuloOrdine, firmaOrdine, salvaOrdine });
})();
