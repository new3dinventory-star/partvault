// PartVault Studio: finestra dei movimenti (ricambi e bobine) e storico degli ordini.
// I conti stanno in movimenti.js; qui c'è solo quello che si vede.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const app = () => window.PVApp;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n).toLocaleString('it-IT', { maximumFractionDigits: 1 });
  const chiudi = (id) => { $(id).classList.add('hidden'); };

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function giorno(t) {
    const d = new Date(t);
    const oggi = new Date();
    const ieri = new Date(Date.now() - 864e5);
    const ora = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === oggi.toDateString()) return `oggi alle ${ora}`;
    if (d.toDateString() === ieri.toDateString()) return `ieri alle ${ora}`;
    return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: d.getFullYear() === oggi.getFullYear() ? undefined : 'numeric' }) + `, ${ora}`;
  }

  // ================================================================== movimenti
  const VOCI = {
    ricambio: {
      piu: ['Stampati', 'Acquistati', 'Resi'],
      meno: ['Venduti al banco', 'Scartati', 'Usati in officina'],
      conta: ['Inventario']
    },
    bobina: {
      piu: ['Bobina riempita', 'Correzione'],
      meno: ['Stampa fallita', 'Stampa fuori app', 'Spurgo e prove'],
      conta: ['Conteggio']
    }
  };
  const mov = { tipo: 'ricambio', id: '', verso: 'piu', perche: '' };

  const scheda = () => (mov.tipo === 'ricambio'
    ? app().state.parts.find((p) => p.id === mov.id)
    : app().findFilamentById(mov.id));

  function apriMovimenti(tipo, id) {
    mov.tipo = tipo;
    mov.id = id;
    if (!scheda()) return;
    $('mov-nota').value = '';
    $('mov-qta').value = tipo === 'ricambio' ? '1' : '';
    scegliVerso('piu');
    disegnaMovimenti();
    $('mov-modal').classList.remove('hidden');
  }

  function scegliVerso(v) {
    mov.verso = v;
    $('mov-verso').querySelectorAll('[data-verso]').forEach((b) => {
      b.classList.toggle('active', b.dataset.verso === v);
      b.setAttribute('aria-pressed', b.dataset.verso === v ? 'true' : 'false');
    });
    const ricambio = mov.tipo === 'ricambio';
    $('mov-qta-et').textContent = v === 'conta' ? (ricambio ? 'Pezzi che ci sono davvero' : 'Grammi che ci sono davvero') : (ricambio ? 'Pezzi' : 'Grammi');
    if (v === 'conta') $('mov-qta').value = '';
    else if (ricambio && !$('mov-qta').value) $('mov-qta').value = '1';
    const voci = VOCI[mov.tipo][v];
    mov.perche = voci[0];
    const box = $('mov-voci');
    box.replaceChildren(...voci.map((t) => {
      const b = el('button', 'mov-voce' + (t === mov.perche ? ' active' : ''), esc(t));
      b.type = 'button';
      b.addEventListener('click', () => {
        mov.perche = t;
        box.querySelectorAll('.mov-voce').forEach((x) => x.classList.toggle('active', x === b));
      });
      return b;
    }));
    box.classList.toggle('hidden', voci.length < 2);
    $('mov-salva').textContent = v === 'piu' ? 'Registra carico' : v === 'meno' ? 'Registra scarico' : 'Correggi il totale';
    $('mov-bilancia').classList.toggle('hidden', ricambio || v !== 'conta');
  }

  function disegnaMovimenti() {
    const rec = scheda();
    if (!rec) { chiudi('mov-modal'); return; }
    const ricambio = mov.tipo === 'ricambio';
    const tot = ricambio ? rec.stock : app().getFilamentSpoolMetrics(rec).remaining;
    $('mov-code').textContent = ricambio ? rec.id : rec.code || '';
    $('mov-nome').textContent = ricambio ? rec.name || rec.id : [rec.model, rec.type, rec.colorName].filter(Boolean).join(' ');
    $('mov-tot').textContent = tot === '' || tot === null || tot === undefined ? '0' : num(tot);
    $('mov-unita').textContent = ricambio ? (Number(tot) === 1 ? 'pezzo' : 'pezzi') : 'grammi';
    const u = ricambio ? '' : ' g';
    const righe = PVMovimenti.elenco(rec, mov.tipo);
    const lista = $('mov-lista');
    $('mov-vuota').classList.toggle('hidden', righe.length > 0);
    lista.replaceChildren(...righe.map((r) => {
      const segno = r.delta === null ? '=' : r.delta > 0 ? '+' : r.delta < 0 ? '−' : '=';
      const li = el('li', 'mov-riga ' + (r.conteggio ? 'is-conta' : r.delta > 0 ? 'is-piu' : 'is-meno'));
      li.innerHTML = `<b class="mov-delta">${segno === '=' ? '=' : segno + num(Math.abs(r.delta)) + u}</b>
        <span class="mov-che"><strong>${esc(r.perche || (r.conteggio ? 'Conteggio' : 'Movimento'))}</strong><small>${esc([giorno(r.quando), r.chi].filter(Boolean).join(' · '))}</small></span>
        <span class="mov-resta">${r.totale === null || r.totale === '' ? '' : num(r.totale) + u}</span>`;
      return li;
    }));
  }

  async function registra(e) {
    e.preventDefault();
    const n = parseFloat(String($('mov-qta').value).replace(',', '.'));
    const conta = mov.verso === 'conta';
    if (!Number.isFinite(n) || n < 0 || (!conta && n === 0)) {
      app().toast(conta ? 'Scrivi quanti ce ne sono.' : 'Scrivi una quantità.', 'error');
      $('mov-qta').focus();
      return;
    }
    const q = mov.tipo === 'ricambio' ? Math.round(n) : n;
    const nota = $('mov-nota').value.trim();
    const btn = $('mov-salva');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const fatto = await app().registraMovimento(mov.tipo, mov.id, Object.assign(
        conta ? { totale: q } : { delta: mov.verso === 'piu' ? q : -q },
        { perche: nota ? `${mov.perche}: ${nota}` : mov.perche }
      ));
      if (fatto) {
        $('mov-nota').value = '';
        if (mov.tipo === 'ricambio' && !conta) $('mov-qta').value = '1'; else $('mov-qta').value = '';
        disegnaMovimenti();
        const t = $('mov-tot');
        t.classList.remove('pv-bump');
        void t.offsetWidth;
        t.classList.add('pv-bump');
      }
    } finally { btn.disabled = false; }
  }

  // ================================================================== storico ordini
  const storico = { periodo: '90', tipo: 'venduti', quanti: 60 };
  try { Object.assign(storico, JSON.parse(localStorage.getItem('pv_storico') || '{}'), { quanti: 60 }); } catch { /* preferenza non leggibile */ }
  const ricorda = () => { try { localStorage.setItem('pv_storico', JSON.stringify({ periodo: storico.periodo, tipo: storico.tipo })); } catch { /* niente */ } };

  const quandoChiuso = (j) => Date.parse(j.completedAt || j.updatedAt || j.createdAt || 0) || 0;
  const perMagazzino = (j) => /in Stock$|Rimasto a scaffale/.test(String(j.closedResolution || ''));

  // "Archivia completati" ha sempre solo nascosto gli ordini: sono ancora qui, anche quelli di anni fa.
  function chiusi() {
    return app().state.printQueue.filter((j) => j && j.status === 'Completato' && !j.eliminato);
  }
  // Un Kit è una riga sola
  function voci(lista) {
    const kit = new Map();
    const out = [];
    for (const j of lista) {
      if (!j.bundleId) { out.push({ jobs: [j], t: quandoChiuso(j) }); continue; }
      const k = kit.get(j.bundleId);
      if (k) { k.jobs.push(j); k.t = Math.max(k.t, quandoChiuso(j)); } else {
        const n = { jobs: [j], t: quandoChiuso(j), kit: true };
        kit.set(j.bundleId, n);
        out.push(n);
      }
    }
    for (const v of out) {
      v.magazzino = v.jobs.every(perMagazzino);
      v.valore = app().valoreOrdini(v.jobs);
      v.pezzi = v.jobs.reduce((a, j) => a + (parseInt(j.qty || 1, 10) || 1), 0);
    }
    return out.sort((a, b) => b.t - a.t);
  }

  function filtrate() {
    const da = storico.periodo === 'tutto' ? 0
      : storico.periodo === 'anno' ? new Date(new Date().getFullYear(), 0, 1).getTime()
      : Date.now() - Number(storico.periodo) * 864e5;
    const cerca = app().state.search.trim();
    return voci(chiusi()).filter((v) => {
      if (v.t < da) return false;
      if (storico.tipo === 'venduti' && v.magazzino) return false;
      if (storico.tipo === 'magazzino' && !v.magazzino) return false;
      if (!cerca) return true;
      const testo = v.jobs.map((j) => {
        const p = app().state.parts.find((x) => x.id === j.partId);
        return [j.client, j.orderRef, j.partId, j.partName, j.notes, j.bundleName, p && p.brand, p && p.model, p && PVAttrezzi.ricerca(p)].filter(Boolean).join(' ');
      }).join(' ');
      return window.PVSearch && window.PVSearch.matchText ? window.PVSearch.matchText(cerca, testo) : testo.toLowerCase().includes(cerca.toLowerCase());
    });
  }

  function disegnaStorico(host) {
    const righe = filtrate();
    const tutte = chiusi().length;
    const euro = righe.filter((v) => !v.magazzino).reduce((a, v) => a + v.valore, 0);
    const pezzi = righe.reduce((a, v) => a + v.pezzi, 0);
    const buttate = PVPiatti.riepilogo(righe.flatMap((v) => v.jobs), app().pianoOrdine);
    const box = el('div', 'st-box');

    const testa = el('div', 'st-testa');
    testa.innerHTML = `
      <div class="st-numeri">
        <div><strong>${esc(app().formatMoney(euro))}</strong><span>venduto</span></div>
        <div><strong>${righe.length}</strong><span>${righe.length === 1 ? 'ordine' : 'ordini'}</span></div>
        <div><strong>${num(pezzi)}</strong><span>${pezzi === 1 ? 'pezzo' : 'pezzi'}</span></div>
        ${buttate.fallite ? `<div class="st-fallite"><strong>${buttate.fallite}</strong><span>${buttate.fallite === 1 ? 'fallita' : 'fallite'}, ${esc(app().formatMoney(buttate.euro))}</span></div>` : ''}
      </div>
      <div class="st-filtri">
        <select class="select-pill" data-st="periodo" aria-label="Periodo">
          <option value="30">Ultimi 30 giorni</option><option value="90">Ultimi 3 mesi</option>
          <option value="anno">Quest'anno</option><option value="365">Ultimi 12 mesi</option><option value="tutto">Da sempre</option>
        </select>
        <select class="select-pill" data-st="tipo" aria-label="Tipo di ordini">
          <option value="venduti">Venduti ai clienti</option><option value="magazzino">Fatti per il magazzino</option><option value="tutti">Tutti</option>
        </select>
        <button type="button" class="btn btn-sm" data-st="csv"${righe.length ? '' : ' disabled'}><span class="solo-largo">Esporta </span>CSV</button>
      </div>`;
    box.appendChild(testa);
    testa.querySelectorAll('select').forEach((s) => {
      s.value = storico[s.dataset.st];
      s.addEventListener('change', () => { storico[s.dataset.st] = s.value; storico.quanti = 60; ricorda(); disegnaStorico(host); });
    });
    testa.querySelector('[data-st="csv"]').addEventListener('click', () => esporta(righe));

    if (!righe.length) {
      box.appendChild(el('p', 'st-vuoto', tutte
        ? 'Nessun ordine chiuso con questi filtri. Prova ad allargare il periodo.'
        : 'Qui troverai gli ordini chiusi: cosa hai consegnato, a chi e a quanto. Compaiono da soli quando li completi.'));
      host.replaceChildren(box);
      return;
    }

    const mesi = new Map();
    for (const v of righe) {
      const d = new Date(v.t);
      const k = v.t ? `${d.getFullYear()}-${d.getMonth()}` : 'senza';
      if (!mesi.has(k)) mesi.set(k, { nome: v.t ? d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }) : 'Senza data', voci: [], euro: 0 });
      const m = mesi.get(k);
      m.voci.push(v);
      if (!v.magazzino) m.euro += v.valore;
    }
    const migliore = Math.max(1, ...[...mesi.values()].map((m) => m.euro));
    let restano = storico.quanti;
    for (const m of mesi.values()) {
      if (restano <= 0) break;
      const sez = el('section', 'st-mese');
      sez.style.setProperty('--parte', String(Math.round((m.euro / migliore) * 100)));
      sez.appendChild(el('header', '', `<h3>${esc(m.nome)}</h3><span>${m.voci.length} ${m.voci.length === 1 ? 'ordine' : 'ordini'}${m.euro > 0 ? ` · <b>${esc(app().formatMoney(m.euro))}</b>` : ''}</span>`));
      const ul = el('ul', 'st-lista');
      for (const v of m.voci.slice(0, restano)) ul.appendChild(rigaStorico(v, host));
      restano -= m.voci.length;
      sez.appendChild(ul);
      box.appendChild(sez);
    }
    if (righe.length > storico.quanti) {
      const altri = el('button', 'btn st-altri', `Mostra altri ${Math.min(120, righe.length - storico.quanti)}`);
      altri.type = 'button';
      altri.addEventListener('click', () => { storico.quanti += 120; disegnaStorico(host); });
      box.appendChild(altri);
    }
    host.replaceChildren(box);
  }

  function rigaStorico(v, host) {
    const j = v.jobs[0];
    const part = app().state.parts.find((p) => p.id === j.partId);
    const li = el('li', 'st-riga');
    const foto = el('span', 'st-foto');
    const ref = part && app().getCoverPhotoRef(part);
    if (ref) {
      app().getPhotoUrl(ref.id).then((u) => { if (u && foto.isConnected) { const i = new Image(); i.alt = ''; i.src = u; foto.replaceChildren(i); } });
    }
    const nome = v.kit ? j.bundleName || 'Kit' : (part && part.name) || j.partName || j.partId;
    const cosa = v.kit ? `Kit da ${v.jobs.length} ricambi` : j.partId;
    const quando = v.t ? new Date(v.t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '';
    const che = el('button', 'st-che', `<strong>${esc(nome)}</strong><small><span class="st-cod">${esc(cosa)}</span>${j.client ? `<span class="st-cli">${esc(j.client)}</span>` : ''}${j.orderRef ? `<span>${esc(j.orderRef)}</span>` : ''}</small>`);
    che.type = 'button';
    che.addEventListener('click', () => menu(che));
    const conto = el('span', 'st-conto', `<b>${v.magazzino ? `+${v.pezzi} a scaffale` : v.valore > 0 ? esc(app().formatMoney(v.valore)) : '—'}</b><small>${esc(quando)}${v.kit || v.pezzi === 1 ? '' : ` · ${v.pezzi} pz`}</small>`);
    const rio = el('button', 'btn btn-sm st-rio', 'Riordina');
    rio.type = 'button';
    rio.setAttribute('aria-label', `Riordina ${nome}`);
    rio.addEventListener('click', () => app().riordina(v.jobs.map((x) => x.id)));
    function menu(da) {
      app().openMenu(da, [
        { label: 'Riordina', hint: 'Stesso cliente, stessa quantità, stesso prezzo', run: () => app().riordina(v.jobs.map((x) => x.id)) },
        ...(part ? [{ label: 'Apri la scheda del ricambio', run: () => app().openPart(part.id) }] : []),
        { label: 'Riporta tra gli ordini', hint: 'Torna in Completati, da lì lo puoi riaprire', run: () => app().riportaOrdini(v.jobs.map((x) => x.id)) },
        { label: 'Togli dallo storico', hint: 'Non conta più nel venduto', run: async () => { if (await app().togliDaStorico(v.jobs.map((x) => x.id), nome)) disegnaStorico(host); } }
      ]);
    }
    li.append(foto, che, conto, rio);
    return li;
  }

  function esporta(righe) {
    // uno spazio davanti a = + - @: altrimenti il foglio di calcolo li prende per formule
    const cella = (x) => '"' + String(x == null ? '' : x).replace(/^(?=[=+\-@])/, ' ').replace(/"/g, '""') + '"';
    const it = (n) => (n === '' || n === undefined || isNaN(Number(n)) ? '' : Number(n).toFixed(2).replace('.', ','));
    const out = [['Chiuso il', 'Cliente', 'Riferimento', 'Codice', 'Ricambio', 'Kit', 'Quantità', 'Prezzo unitario (EUR)', 'Totale (EUR)', 'Esito', 'Note', 'Stampe fallite', 'Filamento buttato (g)', 'Costo delle fallite (EUR)']];
    for (const v of righe) {
      v.jobs.forEach((j, i) => {
        const p = app().state.parts.find((x) => x.id === j.partId);
        const sc = PVPiatti.scarti(j);
        const kitFisso = v.kit && j.bundlePrice !== undefined && j.bundlePrice !== '';
        out.push([v.t ? new Date(quandoChiuso(j)).toLocaleDateString('it-IT') : '', j.client, j.orderRef, j.partId, (p && p.name) || j.partName, j.bundleName, j.qty,
          kitFisso ? '' : it(j.unitPrice), perMagazzino(j) ? '' : kitFisso ? (i === 0 ? it(j.bundlePrice) : '') : it(app().valoreOrdini([j])), perMagazzino(j) ? 'A magazzino' : 'Consegnato', j.notes, sc.length || '', sc.length ? num(sc.reduce((a, s) => a + (Number(s.g) || 0), 0)) : '', sc.length ? it(sc.reduce((a, s) => a + (Number(s.e) || 0), 0)) : '']);
      });
    }
    const csv = '\ufeff' + out.map((r) => r.map(cella).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `Storico_Ordini_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ================================================================== stampa fallita
  const fal = { id: '', perche: '', toccati: false };

  function apriFallita(jobId, pct) {
    const d = app().datiFallita(jobId, 100);
    if (!d) return;
    fal.id = jobId;
    fal.perche = '';
    fal.toccati = false;
    const pr = pct === undefined && window.PVDashboard ? window.PVDashboard.progressOf(d.job) : null;
    const p = Math.round(pct !== undefined ? pct : pr && !pr.unknown ? pr.pct : 50);
    $('fal-titolo').textContent = d.job.status === 'Pronto' ? 'Stampa da rifare' : 'Stampa fallita';
    $('fal-code').textContent = d.job.partId || '';
    const pn = d.piano;
    $('fal-nome').textContent = [(d.part && d.part.name) || d.job.partName || 'Stampa',
      pn.piatti > 1 ? `piatto ${d.indice + 1} di ${pn.piatti}` : '', d.pezzi > 1 ? `${d.pezzi} pezzi` : ''].filter(Boolean).join(', ');
    $('fal-bobina').textContent = d.fil ? `Si toglie da ${d.fil.code}, ${d.fil.colorName || d.fil.type || ''}.` : 'Nessun filamento collegato all\'ordine: resta scritto, ma non si toglie da una bobina.';
    $('fal-pct').value = String(Math.max(1, Math.min(100, p)));
    $('fal-nota').value = '';
    $('fal-motivi').replaceChildren(...PVPiatti.MOTIVI.map((m) => {
      const b = el('button', 'mov-voce', esc(m));
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => {
        fal.perche = m;
        $('fal-motivi').querySelectorAll('.mov-voce').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      });
      return b;
    }));
    disegnaFallita();
    $('fallita-modal').classList.remove('hidden');
  }

  function disegnaFallita() {
    const p = Number($('fal-pct').value);
    const d = app().datiFallita(fal.id, p);
    if (!d) return;
    $('fal-pct-val').textContent = `${p}%`;
    $('fal-pezzo').style.setProperty('--fatto', String(p));
    $('fal-pct').style.setProperty('--fatto', String(p));
    if (!fal.toccati) $('fal-g').value = d.grammi || '';
  }

  async function segnaFallita(ristampa) {
    if (!fal.perche) {
      app().toast('Scegli cosa è andato storto.', 'error');
      $('fal-motivi').querySelector('button').focus();
      return;
    }
    const g = parseFloat(String($('fal-g').value).replace(',', '.'));
    const btn = [$('fal-coda'), $('fal-ristampa')];
    if (btn[0].disabled) return;
    btn.forEach((b) => { b.disabled = true; });
    try {
      await app().registraFallita(fal.id, { pct: Number($('fal-pct').value), g: Number.isFinite(g) ? g : 0, w: fal.perche, n: $('fal-nota').value, ristampa });
      chiudi('fallita-modal');
    } finally { btn.forEach((b) => { b.disabled = false; }); }
  }

  function avvia() {
    $('fal-pct').addEventListener('input', disegnaFallita);
    $('fal-g').addEventListener('input', () => { fal.toccati = true; });
    $('fal-form').addEventListener('submit', (e) => { e.preventDefault(); segnaFallita(true); });
    $('fal-coda').addEventListener('click', () => segnaFallita(false));
    $('fallita-modal').addEventListener('click', (e) => { if (e.target === $('fallita-modal')) chiudi('fallita-modal'); });
    $('mov-form').addEventListener('submit', registra);
    $('mov-verso').addEventListener('click', (e) => { const b = e.target.closest('[data-verso]'); if (b) scegliVerso(b.dataset.verso); });
    $('mov-modal').querySelectorAll('[data-passo]').forEach((b) => b.addEventListener('click', () => {
      const passo = Number(b.dataset.passo) * (mov.tipo === 'ricambio' ? 1 : 10);
      $('mov-qta').value = String(Math.max(0, (parseFloat($('mov-qta').value) || 0) + passo));
    }));
    $('mov-bilancia').addEventListener('click', () => { chiudi('mov-modal'); app().pesaBobina(mov.id); });
    $('mov-modal').addEventListener('click', (e) => { if (e.target === $('mov-modal')) chiudi('mov-modal'); });
    app().onChange(() => { if (!$('mov-modal').classList.contains('hidden')) disegnaMovimenti(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia); else avvia();

  window.PVMagazzino = { apriMovimenti, disegnaStorico, apriFallita };
})();
