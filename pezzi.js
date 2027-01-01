// PartVault Studio: finestra "Pezzo su misura". Misure del calibro → disegno quotato, 3D, file e scheda.
// Le ricette dei pezzi stanno in pezzi_ricette.js, il motore geometrico in cad/ (si scarica al primo uso).
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const app = () => window.PVApp;
  const R = window.PVRicette;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VER = (document.currentScript && document.currentScript.src.split('?')[1]) || '';

  const st = { tipo: '', v: {}, partId: '', prima: null, vista: 'sezione', fuoco: '', solido: null, giro: 0, stampa: { materiale: 'PETG', riempimento: '30' }, vistaAMano: false };

  // ================================================================== motore
  const op = { w: null, n: 0, attese: new Map(), qui: null };
  function operaio() {
    if (op.w || op.w === false) return op.w;
    try {
      op.w = new Worker('pezzi_motore.js' + (VER ? '?' + VER : ''));
      op.w.onmessage = (e) => { const a = op.attese.get(e.data.id); if (!a) return; op.attese.delete(e.data.id); if (e.data.errore) a.no(new Error(e.data.errore)); else a.ok(e.data.s); };
      op.w.onerror = () => { op.w = false; for (const a of op.attese.values()) a.rifai(); op.attese.clear(); };
    } catch { op.w = false; }
    return op.w;
  }
  async function costruisciQui(tipo, valori) {
    if (!op.qui) {
      op.qui = import('./cad/manifold.js').then(async (m) => { const w = await m.default(); w.setup(); return w; });
      op.qui.catch(() => { op.qui = null; });
    }
    return R.costruisci(await op.qui, tipo, valori);
  }
  function costruisci(tipo, valori) {
    const w = operaio();
    if (!w) return costruisciQui(tipo, valori);
    return new Promise((ok, no) => {
      const id = ++op.n;
      op.attese.set(id, { ok, no, rifai: () => costruisciQui(tipo, valori).then(ok, no) });
      w.postMessage({ id, tipo, valori });
    });
  }

  // ================================================================== disegno quotato
  // Sezione tratteggiata, contorno, quote impilate dal pezzo verso fuori.
  function disegna(s) {
    const box = $('mis-disegno');
    const W = Math.max(260, box.clientWidth || 360);
    const H = Math.max(220, box.clientHeight || 300);
    const sopra = st.vista === 'sopra';
    const poli = sopra ? s.sopra : s.sezione;
    const fondo = sopra ? null : s.profilo;
    const quote = sopra ? s.quoteSopra : s.quote;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of poli.concat(fondo || [])) for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    // z del pezzo verso l'alto = y del foglio verso il basso
    const Y = (z) => (sopra ? -z : -z);
    const lati = { sopra: [], sotto: [], sx: [], dx: [] };
    for (const q of quote) lati[q.lato].push(q);
    const lung = (q) => Math.abs(q.a[0] - q.da[0]) + Math.abs(q.a[1] - q.da[1]);
    const livelli = {};
    for (const [k, l] of Object.entries(lati)) {
      l.sort((a, b) => lung(a) - lung(b));
      const occ = [];
      const oriz = k === 'sopra' || k === 'sotto';
      for (const q of l) {
        const i = oriz ? 0 : 1;
        const [a, b] = [Math.min(q.da[i], q.a[i]), Math.max(q.da[i], q.a[i])];
        let n = 0;
        while (occ[n] && occ[n].some(([c, d]) => a < d + 0.01 && b > c - 0.01)) n++;
        (occ[n] = occ[n] || []).push([a, b]);
        q.n = n;
      }
      livelli[k] = occ.length;
    }
    const PASSO = 27;
    const bordo = (k, m) => (livelli[k] ? 20 + livelli[k] * PASSO : m);
    const M = { sopra: bordo('sopra', 22), sotto: bordo('sotto', 22), sx: livelli.sx ? 28 + livelli.sx * 30 : 26, dx: livelli.dx ? 28 + livelli.dx * 30 : 26 };
    const S = Math.min((W - M.sx - M.dx) / (x1 - x0), (H - M.sopra - M.sotto) / (y1 - y0));
    const ox = M.sx + (W - M.sx - M.dx - (x1 - x0) * S) / 2 - x0 * S;
    const oy = M.sopra + (H - M.sopra - M.sotto - (y1 - y0) * S) / 2 - y0 * S;
    const px = (x) => (ox + x * S).toFixed(1);
    const py = (y) => (oy + y * S).toFixed(1);
    const via = (ps) => ps.map((p) => 'M' + p.map(([x, y]) => `${px(x)} ${py(y)}`).join('L') + 'Z').join('');
    const su = oy + y0 * S, giu = oy + y1 * S, sin = ox + x0 * S, des = ox + x1 * S;
    const out = [];
    for (const q of quote) {
      const cls = `mis-q${q.k === st.fuoco ? ' attiva' : ''}`;
      const [ax, ay, bx, by] = [Number(px(q.da[0])), Number(py(Y(q.da[1]))), Number(px(q.a[0])), Number(py(Y(q.a[1])))];
      const largo = q.t.length * 7.4 + 10;
      if (q.lato === 'sopra' || q.lato === 'sotto') {
        const y = q.lato === 'sopra' ? su - 18 - q.n * PASSO : giu + 18 + q.n * PASSO;
        const dentro = Math.abs(bx - ax) > largo + 16;
        const cx = (ax + bx) / 2;
        const tx = dentro ? cx : Math.max(largo / 2 + 2, Math.min(W - largo / 2 - 2, q.fuoriSx ? Math.min(ax, bx) - largo / 2 - 8 : cx));
        const dy = q.lato === 'sopra' ? 5 : -5;
        out.push(`<g class="${cls}" data-campo="${esc(q.k)}"><path d="M${ax} ${ay}V${y - dy}M${bx} ${by}V${y - dy}M${ax} ${y}H${bx}"/><path class="punta" d="M${Math.min(ax, bx)} ${y}l6 -2.6v5.2zM${Math.max(ax, bx)} ${y}l-6 -2.6v5.2z"/><rect x="${tx - largo / 2}" y="${y - 10}" width="${largo}" height="20" rx="6"/><text x="${tx}" y="${y + 4.6}">${esc(q.t)}</text></g>`);
      } else {
        const x = q.lato === 'dx' ? des + 22 + q.n * 30 : sin - 22 - q.n * 30;
        const dx = q.lato === 'dx' ? 5 : -5;
        const cy = (ay + by) / 2;
        const alto = Math.abs(by - ay);
        const ty = alto > 34 ? cy : cy;
        out.push(`<g class="${cls}" data-campo="${esc(q.k)}"><path d="M${ax} ${ay}H${x + dx}M${bx} ${by}H${x + dx}M${x} ${ay}V${by}"/>${alto > 14 ? `<path class="punta" d="M${x} ${Math.min(ay, by)}l-2.6 6h5.2zM${x} ${Math.max(ay, by)}l-2.6 -6h5.2z"/>` : ''}<rect x="${(q.lato === 'dx' ? Math.min(x - largo / 2, W - largo - 1) : Math.max(1, x - largo / 2)).toFixed(1)}" y="${ty - 10}" width="${largo}" height="20" rx="6"/><text x="${(q.lato === 'dx' ? Math.min(x, W - largo / 2 - 1) : Math.max(largo / 2 + 1, x)).toFixed(1)}" y="${ty + 4.6}">${esc(q.t)}</text></g>`);
      }
    }
    const asse = !sopra && s.assiale ? `<path class="mis-asse" d="M${px(0)} ${su - 8}V${giu + 8}"/>` : '';
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc((sopra ? 'Vista da sopra: ' : 'Sezione: ') + s.titolo)}">
      <defs><pattern id="mis-tratto" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V7"/></pattern></defs>
      ${fondo ? `<path class="mis-dietro" d="${via(fondo)}"/>` : ''}
      <path class="mis-pieno" fill-rule="evenodd" d="${via(poli)}"/><path class="mis-tratteggio" fill-rule="evenodd" d="${via(poli)}"/>
      ${asse}${out.join('')}</svg>`;
  }

  // ================================================================== finestra
  function apri({ tipo = '', valori = null, partId = '' } = {}) {
    if (app().state.clientMode) return;
    st.partId = partId;
    st.prima = valori ? Object.assign({}, valori) : null;
    st.solido = null;
    st.fuoco = '';
    const part = partId && app().state.parts.find((p) => p.id === partId);
    const mat = part ? app().getPartMaterial(part).toUpperCase() : '';
    st.stampa.materiale = Object.keys(R.DENSITA).find((k) => k === mat) || Object.keys(R.DENSITA).find((k) => mat.startsWith(k)) || 'PETG';
    $('mis-crea').textContent = partId ? 'Aggiorna la scheda' : 'Crea la scheda';
    $('mis-codice').textContent = partId || '';
    $('mis-modal').classList.remove('hidden');
    if (tipo && R.ricetta(tipo)) scegliTipo(tipo, valori); else mostraTipi();
  }

  function chiudi() {
    $('mis-modal').classList.add('hidden');
    ferma3D();
  }

  function mostraTipi() {
    st.tipo = '';
    ferma3D();
    $('mis-modal').dataset.passo = 'tipo';
    $('mis-titolo').textContent = 'Pezzo su misura';
    $('mis-tipi').replaceChildren(...R.RICETTE.map((r) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mis-tipo';
      b.innerHTML = `<span class="mis-tipo-foto"><img src="cad/tipi/${r.id}.webp" alt="" width="240" height="180"></span><strong>${esc(r.nome)}</strong><small>${esc(r.frase)}</small>`;
      b.addEventListener('click', () => scegliTipo(r.id));
      return b;
    }));
    operaio(); // il motore si carica mentre scegli
  }

  function scegliTipo(tipo, valori) {
    const r = R.ricetta(tipo);
    st.tipo = tipo;
    st.v = Object.assign(R.predefiniti(tipo), valori || {});
    st.vista = 'sezione';
    st.vistaAMano = false;
    st.fuoco = '';
    if (r.materiale && !st.partId) st.stampa.materiale = r.materiale;
    else if (!st.partId && st.stampa.materiale === 'TPU') st.stampa.materiale = 'PETG';
    $('mis-modal').dataset.passo = 'misure';
    $('mis-titolo').textContent = r.nome;
    $('mis-cambia-tipo').classList.toggle('hidden', !!st.partId);
    $('mis-materiale').value = st.stampa.materiale;
    $('mis-riempimento').value = st.stampa.riempimento;
    disegnaCampi();
    $('mis-modal').querySelector('.mis-corpo').scrollTop = 0;
    rifai(0);
  }

  function disegnaCampi() {
    const r = R.ricetta(st.tipo);
    const form = $('mis-campi');
    form.replaceChildren(...R.visibili(st.tipo, st.v).map((c) => {
      const riga = document.createElement('div');
      riga.className = 'form-group mis-campo';
      riga.dataset.campo = c.k;
      const nome = c.nomeSe ? c.nomeSe(st.v) : c.nome;
      const id = 'mis-f-' + c.k;
      if (c.tipo === 'scelta') {
        const corta = c.voci.length <= 3;
        riga.innerHTML = `<label ${corta ? `id="${id}-et"` : `for="${id}"`}>${esc(nome)}</label>` + (corta
          ? `<div class="segmented mis-seg" role="group" aria-labelledby="${id}-et">${c.voci.map((x) => `<button type="button" class="seg-btn${String(st.v[c.k]) === x[0] ? ' active' : ''}" data-v="${esc(x[0])}" aria-pressed="${String(st.v[c.k]) === x[0]}">${esc(x[1])}</button>`).join('')}</div>`
          : `<select id="${id}" class="form-control">${c.voci.map((x) => `<option value="${esc(x[0])}"${String(st.v[c.k]) === x[0] ? ' selected' : ''}>${esc(x[1])}</option>`).join('')}</select>`);
        const scegli = (v) => { st.v[c.k] = v; st.fuoco = c.k; disegnaCampi(); rifai(0); };
        if (corta) riga.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => { scegli(b.dataset.v); const n = $('mis-campi').querySelector(`[data-campo="${c.k}"] .seg-btn.active`); if (n) n.focus({ preventScroll: true }); }));
        else riga.querySelector('select').addEventListener('change', (e) => { scegli(e.target.value); $(id).focus({ preventScroll: true }); });
      } else {
        riga.innerHTML = `<label for="${id}">${esc(nome)}</label><div class="mis-valore"><span class="unit-wrap"><input id="${id}" class="form-control" type="text" inputmode="decimal" autocomplete="off" value="${esc(String(st.v[c.k]).replace('.', ','))}">${c.tipo === 'num' ? '' : '<span class="unit-lbl">mm</span>'}</span>${c.gioco ? `<select class="form-control mis-gioco" aria-label="Quanto gioco: ${esc(nome)}">${R.GIOCHI.map((g) => `<option value="${g[0]}"${st.v[c.gioco] === g[0] ? ' selected' : ''}>${g[1]}${g[2] ? ` +${R.it(g[2])}`.replace('+', c.k === 'sede' ? '−' : '+') : ''}</option>`).join('')}</select>` : ''}</div>`;
        const inp = riga.querySelector('input');
        inp.addEventListener('focus', () => { inp.select(); mettiAFuoco(c.k); });
        inp.addEventListener('input', () => { st.v[c.k] = inp.value; rifai(220); });
        inp.addEventListener('keydown', (e) => {
          const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const n = parseFloat(String(inp.value).replace(',', '.'));
          if (!Number.isFinite(n)) return;
          st.v[c.k] = Math.max(0, Math.round((n + d * (c.tipo === 'num' ? 1 : e.shiftKey ? 1 : 0.1)) * 100) / 100);
          inp.value = String(st.v[c.k]).replace('.', ',');
          rifai(60);
        });
        const g = riga.querySelector('.mis-gioco');
        if (g) { g.addEventListener('focus', () => mettiAFuoco(c.k)); g.addEventListener('change', () => { st.v[c.gioco] = g.value; rifai(0); }); }
      }
      const p = document.createElement('p');
      p.className = 'mis-aiuto';
      p.dataset.aiuto = c.aiuto || '';
      p.textContent = c.aiuto || '';
      riga.appendChild(p);
      return riga;
    }));
    void r;
  }

  function mettiAFuoco(k) {
    st.fuoco = k;
    if (!st.solido || st.vistaAMano || st.vista === '3d') return;
    const inSopra = st.solido.quoteSopra.some((q) => q.k === k);
    const inSez = st.solido.quote.some((q) => q.k === k);
    if (inSopra !== inSez) { const v = inSopra ? 'sopra' : 'sezione'; if (v !== st.vista) { st.vista = v; mostraVista(); return; } }
    disegna(st.solido);
  }

  function segnala(errori, avvisi) {
    const per = new Map(errori.map((e) => [e.k, e.testo]));
    let orfani = [];
    $('mis-campi').querySelectorAll('.mis-campo').forEach((r) => {
      const t = per.get(r.dataset.campo);
      const p = r.querySelector('.mis-aiuto');
      r.classList.toggle('is-errore', !!t);
      p.textContent = t || p.dataset.aiuto;
      const i = r.querySelector('input');
      if (i) i.setAttribute('aria-invalid', t ? 'true' : 'false');
      per.delete(r.dataset.campo);
    });
    orfani = [...per.values()];
    $('mis-avvisi').replaceChildren(...orfani.concat(avvisi || []).map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
    $('mis-crea').disabled = $('mis-scarica').disabled = errori.length > 0 || !st.solido;
  }

  let timer = 0;
  function rifai(attesa) {
    clearTimeout(timer);
    const giro = ++st.giro;
    const k = R.controlla(st.tipo, st.v);
    if (k.errori.length) {
      $('mis-modal').classList.add('is-fermo');
      segnala(k.errori, []);
      $('mis-crea').disabled = $('mis-scarica').disabled = true;
      return;
    }
    timer = setTimeout(async () => {
      const lento = setTimeout(() => $('mis-carico').classList.remove('hidden'), st.solido ? 500 : 120);
      try {
        const s = await costruisci(st.tipo, k.v);
        if (giro !== st.giro) return;
        st.solido = s;
        st.controllati = k.v;
        $('mis-modal').classList.remove('is-fermo');
        segnala([], s.avvisi);
        $('mis-viste').querySelector('[data-vista="sopra"]').classList.toggle('hidden', !s.sopra);
        if (st.vista === 'sopra' && !s.sopra) st.vista = 'sezione';
        mostraVista();
        numeri();
      } catch (err) {
        if (giro !== st.giro) return;
        const rete = /import|fetch|load|module|network|wasm/i.test(String(err && err.message));
        $('mis-avvisi').innerHTML = `<li>${esc(rete ? 'Il motore dei pezzi su misura non si è caricato. La prima volta serve internet: controlla la rete e riprova.' : String(err.message || err))}</li>`;
        $('mis-crea').disabled = $('mis-scarica').disabled = true;
      } finally {
        clearTimeout(lento);
        if (giro === st.giro) $('mis-carico').classList.add('hidden');
      }
    }, attesa);
  }

  const fmtTempo = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}` : `${m} min`);
  function stima() {
    return R.stima(st.solido, { materiale: st.stampa.materiale, riempimento: st.stampa.riempimento, kg: app().state.settings.defaultFilamentRate ?? 22 });
  }
  function numeri() {
    const s = st.solido;
    const e = stima();
    $('mis-n-ingombro').textContent = s.assiale ? `Ø ${R.it(s.ingombro[0])} × ${R.it(s.ingombro[2])}` : s.ingombro.map(R.it).join(' × ');
    $('mis-n-peso').textContent = `${R.it(Math.round(e.grammi))} g`;
    $('mis-n-tempo').textContent = fmtTempo(e.minuti);
    $('mis-n-costo').textContent = app().formatMoney(e.euro);
  }

  // ================================================================== viste
  function mostraVista() {
    $('mis-viste').querySelectorAll('[data-vista]').forEach((b) => { const on = b.dataset.vista === st.vista; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    const tre = st.vista === '3d';
    $('mis-disegno').classList.toggle('hidden', tre);
    $('mis-3d').classList.toggle('hidden', !tre);
    if (tre) mostra3D(); else { ferma3D(); disegna(st.solido); }
  }
  const fileStl = () => new Blob([R.stl(st.solido)], { type: 'model/stl' });
  let acceso3D = false;
  async function mostra3D() {
    acceso3D = true;
    const c = $('mis-3d');
    await Viewer3D.loadBlob(c, fileStl(), 'pezzo.stl');
    Viewer3D.setBuildPlate(null);
    Viewer3D.setGridVisible(true);
    Viewer3D.setBackgroundMode('studio-dark');
    Viewer3D.setCustomColor(colore());
  }
  function ferma3D() {
    if (!acceso3D) return;
    acceso3D = false;
    Viewer3D.stop();
    Viewer3D.setMaterial('cobalt');
  }
  function colore() {
    const part = st.partId && app().state.parts.find((p) => p.id === st.partId);
    const fil = part && app().findFilamentById(part.filamentId);
    return (fil && fil.colorHex) || '#E0A63C';
  }

  // ================================================================== file e scheda
  async function file3mf() {
    const s = st.solido;
    const voci = R.voci3mf(s, s.titolo, R.descrivi(st.tipo, st.controllati));
    const enc = new TextEncoder();
    const blob = await Parser3MF.buildZipBlob(Object.entries(voci).map(([name, t]) => ({ name, data: enc.encode(t) })));
    return new File([blob], nomeFile() + '.3mf', { type: 'model/3mf' });
  }
  const nomeFile = () => st.solido.titolo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[Øø]/g, 'D').replace(/[×]/g, 'x').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  function scarica(blob, nome) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  async function crea() {
    if (!st.solido || $('mis-crea').disabled) return;
    const b = $('mis-crea');
    b.disabled = true;
    try {
      const s = st.solido;
      const e = stima();
      const r = R.ricetta(st.tipo);
      const fatto = await app().schedaDaMisure({
        partId: st.partId,
        file: await file3mf(),
        nome: s.titolo,
        misure: { t: st.tipo, v: st.controllati, g: e.grammi, m: e.minuti },
        dimensioni: (s.assiale ? `Ø ${R.it(s.ingombro[0])}×${R.it(s.ingombro[2])}` : s.ingombro.map(R.it).join('×')).replace(/,/g, '.') + ' mm',
        grammi: e.grammi,
        minuti: e.minuti,
        materiale: st.stampa.materiale,
        note: r.consiglio || '',
        cambi: st.prima ? R.differenze(st.tipo, R.controlla(st.tipo, st.prima).v, st.controllati) : '',
        stl: fileStl()
      });
      if (fatto) chiudi();
    } finally { b.disabled = false; }
  }

  // ================================================================== avvio
  function avvia() {
    if (!$('mis-modal')) return;
    $('mis-materiale').replaceChildren(...Object.keys(R.DENSITA).map((m) => new Option(m, m)));
    $('mis-materiale').addEventListener('change', (e) => { st.stampa.materiale = e.target.value; if (st.solido) numeri(); });
    $('mis-riempimento').addEventListener('change', (e) => { st.stampa.riempimento = e.target.value; if (st.solido) numeri(); });
    $('mis-viste').addEventListener('click', (e) => {
      const b = e.target.closest('[data-vista]');
      if (!b || !st.solido) return;
      st.vista = b.dataset.vista;
      st.vistaAMano = st.vista !== 'sezione';
      mostraVista();
    });
    $('mis-disegno').addEventListener('click', (e) => {
      const q = e.target.closest('[data-campo]');
      const i = q && $('mis-f-' + q.dataset.campo);
      if (i) i.focus();
    });
    $('mis-cambia-tipo').addEventListener('click', mostraTipi);
    $('mis-chiudi').addEventListener('click', chiudi);
    $('mis-crea').addEventListener('click', crea);
    $('mis-scarica').addEventListener('click', (e) => app().openMenu(e.currentTarget, [
      { label: 'File .3mf', hint: 'Per Bambu Studio e gli altri slicer', run: async () => { const f = await file3mf(); scarica(f, f.name); } },
      { label: 'File .stl', hint: 'Il formato che leggono tutti', run: () => scarica(fileStl(), nomeFile() + '.stl') }
    ]));
    window.addEventListener('resize', () => { if (!$('mis-modal').classList.contains('hidden') && st.solido && st.vista !== '3d') disegna(st.solido); });
    // Chiusa con Indietro o Esc: il 3D si spegne comunque
    new MutationObserver(() => { if ($('mis-modal').classList.contains('hidden')) ferma3D(); }).observe($('mis-modal'), { attributes: true, attributeFilter: ['class'] });
  }
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', avvia); else avvia();

  window.PVPezzi = { apri, chiudi, costruisci, stato: st };
})();
