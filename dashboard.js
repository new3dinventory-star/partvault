// PartVault Studio — Dashboard
// La pagina d'apertura dell'officina: cosa sta stampando, cosa consegnare, cosa riordinare.
// Dalla 9.4.0 si apre con il piatto di stampa: la foto del pezzo si completa strato su strato.
// Legge lo stato tramite window.PVApp (app.js) e usa solo azioni già esistenti.
(() => {
  'use strict';

  const root = () => document.getElementById('pv-dash');
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAY = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  const HM = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });
  const WD_HM = new Intl.DateTimeFormat('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

  function fmtDuration(min) {
    const m = Math.max(0, Math.round(min));
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h >= 24) return `${Math.floor(h / 24)} g ${h % 24} h`;
    if (h > 0) return r ? `${h} h ${r} min` : `${h} h`;
    return `${r} min`;
  }

  function fmtEnd(ts) {
    const d = new Date(ts);
    const today = new Date();
    return d.toDateString() === today.toDateString() ? HM.format(d) : WD_HM.format(d);
  }

  // L'ordine in piatti (conti in piatti.js). Qui serve sempre quello che resta da stampare.
  const plan = (j) => window.PVApp.pianoOrdine(j);
  const jobMinutes = (j) => (j.fromStock ? 0 : plan(j).restanti);
  const plateNote = (j) => { const p = plan(j); return p.piatti > 1 ? `piatto ${p.attuale} di ${p.piatti}` : ''; };

  // Quando è partita la stampa: l'ora segnata all'avvio (dalla 9.4.0) o l'ultima modifica dell'ordine.
  function startOf(j) {
    return Date.parse(j.startedAt || j.updatedAt || j.createdAt || '') || 0;
  }

  // Avanzamento di una stampa: dati veri dalla stampante Bambu se collegata, altrimenti stima a tempo.
  function progress(j, d) {
    const now = Date.now();
    const B = window.PVBambuBridge;
    const snap = B && j.printerId && typeof B.getSnapshot === 'function' ? B.getSnapshot(j.printerId) : null;
    const gs = String((snap && snap.gcodeState) || '').toUpperCase();
    const alone = d.printing.filter((x) => x.printerId === j.printerId).length === 1;
    if (snap && snap.connected && alone && (gs === 'RUNNING' || gs === 'PREPARE' || gs === 'PAUSE')) {
      const pct = Math.max(0, Math.min(100, Number(snap.mcPercent) || 0));
      const left = Math.max(0, Number(snap.remainingMinutes) || 0);
      const layer = Number(snap.totalLayerNum) > 0 ? `strato ${snap.layerNum} di ${snap.totalLayerNum}` : '';
      return { pct, left, end: now + left * 60000, live: true, paused: gs === 'PAUSE', layer };
    }
    const tot = plan(j).minutiAttuale;
    if (!tot) return { pct: 0, left: 0, end: 0, live: false, unknown: true };
    const done = Math.max(0, (now - startOf(j)) / 60000);
    const pct = Math.max(0, Math.min(100, (done / tot) * 100));
    return { pct, left: Math.max(0, tot - done), end: now + Math.max(0, tot - done) * 60000, live: false, over: done >= tot };
  }

  // ---------- Foto ----------
  function coverId(partId) {
    const p = partId && window.PVApp.state.parts.find((x) => x.id === partId);
    if (!p || !p.photos || !p.photos.length) return '';
    return (p.photos.find((ph) => ph.isCover) || p.photos[0]).id;
  }
  const PIECE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>';
  function photo(id, cls = '') {
    if (!id) return '';
    const cached = window.PVApp.state.photoUrlCache.get(id);
    return `<img alt="" class="${cls}" data-foto="${esc(id)}"${cached ? ` src="${esc(cached)}"` : ''}>`;
  }
  function thumb(partId) {
    const id = coverId(partId);
    return `<span class="pv-mini${id ? '' : ' senza'}" aria-hidden="true">${id ? photo(id) : PIECE}</span>`;
  }
  function fillPhotos(el) {
    el.querySelectorAll('img[data-foto]:not([src])').forEach((img) => {
      window.PVApp.getPhotoUrl(img.dataset.foto).then((u) => { if (u) img.src = u; }).catch(() => { /* foto non disponibile */ });
    });
  }

  // ---------- Dati ----------
  function collect() {
    const A = window.PVApp;
    const st = A.state;
    const parts = A.parts();
    const jobs = (st.printQueue || []).filter((j) => j && !j.deleted);
    const active = jobs.filter((j) => j.status !== 'Completato');
    const printing = active.filter((j) => j.status === 'In stampa');
    const queued = active.filter((j) => j.status === 'In coda');
    const ready = active.filter((j) => j.status === 'Pronto');
    const low = parts.filter((p) => A.hasStockTracking(p) && A.isPartLowStock(p))
      .sort((a, b) => (Number(a.stock) || 0) - (Number(b.stock) || 0));
    // v9.3.18: da riordinare si valuta sul FILAMENTO (somma delle sue bobine), non sulla singola bobina
    const spools = typeof A.getFilamentGroups === 'function'
      ? A.getFilamentGroups().filter((g) => g.level !== 'ok').sort((a, b) => a.remaining - b.remaining)
        .map((g) => ({ f: Object.assign({}, g.rep, { purchaseUrl: g.purchaseUrl || g.rep.purchaseUrl, location: g.locations.join(', ') }), m: { remaining: g.remaining }, n: g.active }))
      : (st.filaments || []).filter((f) => f && !f.deleted).map((f) => ({ f, m: A.getFilamentSpoolMetrics(f), n: 1 })).filter((x) => x.m.level !== 'ok').sort((a, b) => a.m.remaining - b.m.remaining);
    return { A, st, parts, jobs, active, printing, queued, ready, low, spools };
  }

  // Coda per stampante: in stampa per primo (tempo residuo), poi i lavori in coda in ordine di arrivo.
  function buildLanes(d) {
    const now = Date.now();
    const printers = (d.st.printers || []).filter((p) => p && !p.deleted);
    const lanes = new Map();
    const laneFor = (id) => {
      const key = id && printers.some((p) => p.id === id) ? id : '_none';
      if (!lanes.has(key)) {
        const p = printers.find((x) => x.id === key);
        lanes.set(key, { key, name: p ? p.name : 'Da assegnare', jobs: [], segs: [], end: now });
      }
      return lanes.get(key);
    };
    printers.forEach((p) => laneFor(p.id));
    // Con una stampante sola gli ordini senza stampante vanno lì. L'ordine è quello di "Prossime stampe".
    const sola = printers.length === 1 ? printers[0].id : '';
    const order = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    [...d.printing].sort(order).forEach((j) => laneFor(j.printerId || sola).jobs.push(j));
    nextJobs(d).forEach((j) => laneFor(j.printerId || sola).jobs.push(j));
    const s = d.st.settings || {};
    const orario = window.PVPiatti.orario(s.workFrom ?? 8, s.workTo ?? 20);
    let horizon = now + 12 * 3600e3;
    for (const lane of lanes.values()) {
      let t = now;
      lane.segs = [];
      for (const j of lane.jobs) {
        const p = plan(j);
        let durate = p.durate.slice(p.fatti);
        // Il piatto in corso finisce quando finisce, anche di notte; quelli dopo aspettano chi li cambia
        if (j.status === 'In stampa') {
          const pr = progress(j, d);
          const fine = now + (pr.unknown ? 0 : Math.max(pr.over ? 5 : 1, pr.left)) * 60000;
          lane.segs.push({ job: j, start: t, end: Math.max(t, fine), n: p.attuale, di: p.piatti });
          t = Math.max(t, fine);
          durate = durate.slice(1);
        }
        const passi = window.PVPiatti.programma(durate, t, orario);
        const primo = p.piatti - durate.length + 1;
        if (passi.length > 14) lane.segs.push({ job: j, start: passi[0].da, end: passi[passi.length - 1].a, n: 0, di: p.piatti });
        else passi.forEach((x, i) => lane.segs.push({ job: j, start: x.da, end: x.a, n: primo + i, di: p.piatti }));
        if (passi.length) t = passi[passi.length - 1].a;
      }
      lane.end = t;
      horizon = Math.max(horizon, t);
    }
    const list = [...lanes.values()].filter((l) => l.key !== '_none' || l.jobs.length);
    return { lanes: list, now, horizon: Math.min(horizon, now + 7 * 24 * 3600e3) };
  }

  // ---------- Urgenze (v9.3.22) ----------
  function dueDays(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    if (!m) return null;
    const t = new Date();
    return Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400e3);
  }

  function dueLabel(days, iso) {
    if (days === null) return '';
    if (days < 0) return days === -1 ? 'Scaduto ieri' : `Scaduto da ${-days} giorni`;
    if (days === 0) return 'Oggi';
    if (days === 1) return 'Domani';
    const m = String(iso).split('-').map(Number);
    return new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(m[0], m[1] - 1, m[2]));
  }

  // Ordini in ritardo, in scadenza entro domani o con priorità alta. Quelli già pronti stanno in "Da consegnare".
  function urgentList(ordini) {
    const giorni = (o) => dueDays(o.consegna);
    const peso = (o) => {
      const g = giorni(o);
      if (g !== null && g < 0) return -1000 + g;
      if (o.priorita === 'urgente') return -100 + Math.min(g === null ? 50 : g, 50);
      return g === null ? 60 : g;
    };
    return ordini.filter((o) => o.priorita !== 'normale' || (giorni(o) !== null && giorni(o) <= 1)).sort((a, b) => peso(a) - peso(b));
  }
  const chiOrdine = (o) => (o.magazzino ? 'Per il magazzino' : o.cliente || 'Cliente da indicare');
  function cosaOrdine(o) {
    const v = window.PVOrdini.voci(o);
    const nomi = v.slice(0, 2).map((x) => `${x.qty}× ${x.nome}`).join(', ');
    return v.length > 2 ? `${nomi} e ${v.length === 3 ? 'un altro' : `altri ${v.length - 2}`}` : nomi;
  }

  // ---------- Pezzi di interfaccia ----------
  function numero(opts) {
    return `<button type="button" class="pv-numero${opts.tone ? ' is-' + opts.tone : ''}" data-go="${esc(opts.go)}" title="${esc(opts.sub)}">
      <b data-conta="${esc(opts.value)}">${esc(opts.value)}</b><span>${esc(opts.label)}</span>
    </button>`;
  }

  function timeLeft(pr) {
    if (pr.unknown) return ['In stampa', 'Tempo di stampa non indicato'];
    if (pr.paused) return ['In pausa', `mancano ${fmtDuration(pr.left)}`];
    if (pr.over) return ['Finita?', 'Il tempo previsto è passato'];
    return [fmtDuration(Math.max(1, pr.left)), `Fine prevista ${new Date(pr.end).toDateString() === new Date().toDateString() ? 'alle ' : ''}${fmtEnd(pr.end)}`];
  }

  const altroPiatto = (j) => { const p = plan(j); return p.contati && p.attuale < p.piatti; };

  // Il piatto: la foto spenta è il pezzo da fare, quella a colori la parte già depositata.
  function plate(j, d) {
    const pr = progress(j, d);
    const [big, small] = timeLeft(pr);
    const prn = d.A.findPrinterById(j.printerId);
    const id = coverId(j.partId);
    const name = j.partName || j.partId || 'Stampa';
    return `<article class="pv-piatto${pr.over ? ' finita' : ''}${pr.paused ? ' pausa' : ''}" data-piatto="${esc(j.id)}" style="--fatto:${pr.pct.toFixed(1)}">
      <button type="button" class="pv-piatto-foto" data-job="${esc(j.id)}" aria-label="Apri l'ordine: ${esc(name)}">
        ${id ? photo(id, 'spenta') + photo(id, 'accesa') : `<span class="pv-piatto-pezzo spenta">${PIECE}</span><span class="pv-piatto-pezzo accesa">${PIECE}</span>`}
        <span class="pv-ugello" aria-hidden="true"><i></i></span>
        <span class="pv-piatto-pct"><b data-vivo="pct">${Math.round(pr.pct)}</b>%</span>
      </button>
      <div class="pv-piatto-info">
        <div class="pv-piatto-nome"><strong>${esc(name)}</strong><small>${esc([`${Math.max(1, Number(j.qty) || 1)} pz`, plateNote(j), j.client || 'Magazzino', prn ? prn.name : ''].filter(Boolean).join(', '))}</small></div>
        <div class="pv-piatto-tempo"><b data-vivo="tempo">${esc(big)}</b><small data-vivo="fine">${esc([small, pr.layer].filter(Boolean).join(', '))}</small></div>
        <div class="pv-piatto-azioni">
          <button type="button" class="btn" data-fallita="${esc(j.id)}">Fallita</button>
          <button type="button" class="btn${pr.over ? ' btn-primary' : ''}" data-pronta="${esc(j.id)}">${altroPiatto(j) ? 'Piatto finito' : 'Stampa finita'}</button>
        </div>
      </div>
    </article>`;
  }

  function emptyPlate(next) {
    const id = next ? coverId(next.partId) : '';
    const name = next ? (next.partName || next.partId) : '';
    return `<article class="pv-piatto vuoto" style="--fatto:0">
      <div class="pv-piatto-foto">
        ${id ? photo(id, 'spenta') : `<span class="pv-piatto-pezzo spenta">${PIECE}</span>`}
        <span class="pv-ugello" aria-hidden="true"><i></i></span>
      </div>
      <div class="pv-piatto-info">
        <div class="pv-piatto-nome"><strong>Piatto libero</strong><small>${next ? `Prossima in coda: ${esc(name)}, ${esc(next.client || 'Magazzino')}` : 'Nessuna stampa in corso e nessun ordine in coda'}</small></div>
        ${next
          ? `<div class="pv-piatto-tempo"><b>${plan(next).minutiAttuale ? esc(fmtDuration(plan(next).minutiAttuale)) : '—'}</b><small>${plan(next).piatti > 1 ? `Piatto ${plan(next).attuale} di ${plan(next).piatti}` : 'Tempo di stampa'}</small></div>
             <button type="button" class="btn btn-primary" data-avvia="${esc(next.id)}">Avvia stampa</button>`
          : '<button type="button" class="btn btn-primary" data-nuovo>Nuovo ordine</button>'}
      </div>
    </article>`;
  }

  function nextJobs(d) {
    const rank = (j) => {
      const days = dueDays(j.dueDate);
      const p = String(j.priority || '').toLowerCase();
      return (p === 'urgente' ? -40 : p === 'alta' ? -10 : 0) + Math.min(days === null ? 30 : days, 30);
    };
    return [...d.queued].filter((j) => !j.fromStock).sort((a, b) => rank(a) - rank(b) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  }

  function scene(d) {
    const next = nextJobs(d);
    const plates = [...d.printing].sort((a, b) => progress(b, d).pct - progress(a, d).pct);
    const shown = plates.length ? plates.map((j) => plate(j, d)).join('') : emptyPlate(next[0]);
    const list = plates.length ? next : next.slice(1);
    const poi = list.length ? `
      <section class="pv-poi">
        <h3>Prossime stampe</h3>
        <ul class="pv-righe">${list.slice(0, stretto() ? 3 : 4).map((j) => `
          <li>
            <button type="button" class="pv-riga" data-job="${esc(j.id)}">
              ${thumb(j.partId)}
              <span class="pv-riga-testo"><strong>${esc(j.partName || j.partId)}</strong><small>${esc([j.client || 'Magazzino', jobMinutes(j) ? fmtDuration(jobMinutes(j)) : '', plan(j).piatti > 1 ? `${plan(j).piatti} piatti` : ''].filter(Boolean).join(', '))}</small></span>
            </button>
            <button type="button" class="btn btn-sm" data-avvia="${esc(j.id)}" aria-label="Avvia la stampa di ${esc(j.partName || j.partId)}">Avvia</button>
          </li>`).join('')}</ul>
        ${list.length > (stretto() ? 3 : 4) ? `<button type="button" class="pv-dash-more" data-go="queue-all">Tutta la coda (${d.queued.length})</button>` : ''}
      </section>` : '';
    const piatti = (dentro) => `<div class="pv-scena" data-n="${Math.min(4, Math.max(1, plates.length))}"><div class="pv-piatti">${shown}</div>${dentro}</div>`;
    return stretto() ? { piatti: piatti(''), poi } : piatti(poi);
  }

  function orarioNota(d) {
    const s = d.st.settings || {};
    const o = window.PVPiatti.orario(s.workFrom ?? 8, s.workTo ?? 20);
    return `<button type="button" class="pv-tl-ore" data-go="ore" title="Cambia l'orario nelle Impostazioni">${o ? `Piatti cambiati dalle ${o.da} alle ${o.a}` : 'Piatti cambiati a tutte le ore'}</button>`;
  }

  function timeline(d) {
    const { lanes, now, horizon } = buildLanes(d);
    if (!lanes.length || !lanes.some((l) => l.jobs.length)) {
      return `<p class="pv-dash-empty">Nessuna stampa in corso o in coda. Gli ordini nuovi compaiono qui con l'orario di fine stimato.</p>`;
    }
    const span = horizon - now;
    // Etichette distanziate almeno 70px: la scala dipende dalla larghezza disponibile.
    const el = root();
    const trackW = Math.max(160, (el ? el.clientWidth : 800) * (window.innerWidth > 1100 ? 0.5 : 0.7) - 110);
    const maxTicks = Math.max(2, Math.floor(trackW / 70));
    const hours = span / 3600e3;
    const stepH = [1, 2, 3, 4, 6, 8, 12, 24, 48].find((h) => hours / h <= maxTicks) || 48;
    const ticks = [];
    const first = new Date(now); first.setMinutes(0, 0, 0);
    for (let t = first.getTime() + 3600e3; t < horizon; t += 3600e3) {
      const dt = new Date(t);
      const hourIdx = Math.round((t - dt.getTimezoneOffset() * 60000) / 3600e3);
      if (hourIdx % stepH === 0 && (t - now) / (horizon - now) < 0.9) ticks.push(t);
    }
    const pct = (t) => ((t - now) / span) * 100;
    const tickHtml = ticks.map((t) => {
      const dt = new Date(t);
      const lbl = dt.getHours() === 0 || stepH >= 24 ? new Intl.DateTimeFormat('it-IT', { weekday: 'short' }).format(dt) : HM.format(dt);
      return `<span class="pv-tl-tick" style="left:${pct(t).toFixed(2)}%"><i>${esc(lbl)}</i></span>`;
    }).join('');
    // Le ore in cui nessuno cambia il piatto: spiegano i vuoti tra una stampa e l'altra
    const st = d.st.settings || {};
    const ore = window.PVPiatti.orario(st.workFrom ?? 8, st.workTo ?? 20);
    let notte = '';
    if (ore) {
      const g = new Date(now); g.setHours(0, 0, 0, 0); g.setDate(g.getDate() - 1);
      for (let i = 0; i < 10; i++, g.setDate(g.getDate() + 1)) {
        const da = Math.max(now, new Date(g).setHours(ore.a, 0, 0, 0));
        const a = Math.min(horizon, new Date(g.getFullYear(), g.getMonth(), g.getDate() + (ore.a > ore.da ? 1 : 0)).setHours(ore.da, 0, 0, 0));
        if (a > da) notte += `<i class="pv-tl-notte" style="left:${pct(da).toFixed(2)}%;width:${(pct(a) - pct(da)).toFixed(2)}%"></i>`;
      }
    }
    let nSeg = 0;
    const laneHtml = lanes.map((l) => {
      const segs = l.segs.map((s) => {
        const width = Math.max(1.4, pct(Math.min(s.end, horizon)) - pct(s.start)), left = Math.min(pct(s.start), 100 - width);
        const j = s.job;
        if (s.start >= horizon) return '';
        const title = `${j.partName || j.partId} × ${j.qty} · ${s.n && s.di > 1 ? `piatto ${s.n} di ${s.di} · ` : ''}${j.client || 'Magazzino'} · ${j.status} · fine ${fmtEnd(s.end)}`;
        return `<button type="button" class="pv-tl-seg${j.status === 'In stampa' ? ' is-printing' : ''}" data-job="${esc(j.id)}"
          style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;--i:${Math.min(nSeg++, 16)}" title="${esc(title)}" aria-label="${esc(title)}">
          <span>${esc(j.partName || j.partId)} ${s.n && s.di > 1 ? `${s.n}/${s.di}` : `×${esc(j.qty)}`}</span></button>`;
      }).join('');
      const endTxt = l.jobs.length ? `Libera ${fmtEnd(l.end)}` : 'Libera ora';
      return `<div class="pv-tl-lane">
        <div class="pv-tl-name"><strong>${esc(l.name)}</strong><small>${esc(endTxt)}</small></div>
        <div class="pv-tl-track">${notte}${segs}</div>
      </div>`;
    }).join('');
    return `<div class="pv-tl" role="group" aria-label="Coda per stampante">
      <div class="pv-tl-axis"><div class="pv-tl-name"></div><div class="pv-tl-track pv-tl-ticks"><span class="pv-tl-now">Ora</span>${tickHtml}</div></div>
      ${laneHtml}
      <div class="pv-tl-legend"><span><i class="is-printing"></i>In stampa</span><span><i></i>In coda</span>${notte ? '<span class="solo-largo"><i class="is-notte"></i>Nessuno in officina</span>' : ''}${orarioNota(d)}</div>
    </div>`;
  }

  function bars(rows, fmt) {
    if (!rows.length) return '<p class="pv-dash-empty">Ancora pochi dati: il grafico si riempie con gli ordini.</p>';
    const max = Math.max(...rows.map((r) => r.value)) || 1;
    return `<ol class="pv-bars">${rows.map((r) => `
      <li title="${esc(r.label)}: ${esc(fmt(r.value))}">
        <span class="pv-bar-lbl">${esc(r.label)}</span>
        <span class="pv-bar-track"><span class="pv-bar-fill" style="width:${Math.max(2, (r.value / max) * 100).toFixed(1)}%"></span></span>
        <span class="pv-bar-val">${esc(fmt(r.value))}</span>
      </li>`).join('')}</ol>`;
  }

  function topParts(d) {
    const m = new Map();
    d.jobs.forEach((j) => {
      const k = j.partId || j.partName;
      if (!k) return;
      const cur = m.get(k) || { label: j.partName || k, value: 0 };
      cur.value += Math.max(1, Number(j.qty) || 1);
      m.set(k, cur);
    });
    return [...m.values()].sort((a, b) => b.value - a.value).slice(0, 6);
  }

  function stockValueByBrand(d) {
    const m = new Map();
    d.parts.forEach((p) => {
      const v = (Number(p.price) || 0) * (Number(p.stock) || 0);
      if (!v) return;
      const k = p.brand || 'Senza marca';
      m.set(k, (m.get(k) || 0) + v);
    });
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 6);
  }

  // Sul telefono ogni elenco si ferma a tre: la Dashboard dice cosa fare adesso, il resto è a un tocco
  const TELEFONO = window.matchMedia('(max-width: 760px)');
  const stretto = () => TELEFONO.matches;
  const quante = (n) => (stretto() ? 3 : n);

  function rowsReady(pronti) {
    if (!pronti.length) return '';
    return `<section class="pv-dash-card">
      <h3>Da consegnare <span class="pv-dash-count">${pronti.length}</span></h3>
      <ul class="pv-righe">${pronti.slice(0, quante(8)).map((o) => `
        <li>
          <button type="button" class="pv-riga" data-job="${esc(o.righe[0].id)}">
            ${thumb(o.righe[0].partId)}
            <span class="pv-riga-testo"><strong>${esc(chiOrdine(o))}</strong>
            <small>${esc(cosaOrdine(o))}</small></span>
          </button>
          <button type="button" class="btn btn-sm btn-ok" data-consegna="${esc(o.aperte.map((j) => j.id).join(' '))}">${o.magazzino ? 'A scaffale' : 'Consegna'}</button>
        </li>`).join('')}</ul>
      ${pronti.length > quante(8) ? `<button type="button" class="pv-dash-more" data-go="queue-ready">Vedi tutti i ${pronti.length}</button>` : ''}
    </section>`;
  }

  function rowsLow(d) {
    if (!d.low.length) return '';
    return `<section class="pv-dash-card">
      <h3>Pezzi da rifare <span class="pv-dash-count">${d.low.length}</span></h3>
      <ul class="pv-righe">${d.low.slice(0, 6).map((p) => `
        <li>
          <button type="button" class="pv-riga" data-part="${esc(p.id)}">
            ${thumb(p.id)}
            <span class="pv-riga-testo"><strong>${esc(p.name)}</strong>
            <small><em class="${(Number(p.stock) || 0) <= 0 ? 'zero' : ''}">${esc(Number(p.stock) || 0)}${d.A.impegnati(p.id) ? `, ${esc(d.A.impegnati(p.id))} ${d.A.impegnati(p.id) === 1 ? 'impegnato' : 'impegnati'}` : ''}</em>, minimo ${esc(p.stockMin || 0)}${p.stockLocation ? ', ' + esc(p.stockLocation) : ''}</small></span>
          </button>
          <button type="button" class="btn btn-sm" data-reorder="${esc(p.id)}" aria-label="Stampa ${esc(p.name)} per il magazzino">Stampa</button>
        </li>`).join('')}</ul>
      ${d.low.length > 6 ? `<button type="button" class="pv-dash-more" data-go="catalog-low">Vedi tutti i ${d.low.length}</button>` : ''}
    </section>`;
  }

  function rowsSpools(d) {
    if (!d.spools.length) return '';
    return `<section class="pv-dash-card">
      <h3>Bobine da riordinare <span class="pv-dash-count">${d.spools.length}</span></h3>
      <ul class="pv-righe">${d.spools.slice(0, 6).map(({ f, m, n }) => {
        const url = /^https?:\/\//i.test(f.purchaseUrl || '') ? f.purchaseUrl : '';
        const pct = Math.max(0, Math.min(100, (m.remaining / Math.max(1, (Number(f.initialGrams) || 1000) * Math.max(1, n || 1))) * 100));
        return `<li>
          <button type="button" class="pv-riga" data-fil="${esc(f.id)}">
            <span class="pv-bobina" style="--c:${esc(f.colorHex || '#6b7280')};--q:${pct.toFixed(0)}" aria-hidden="true"></span>
            <span class="pv-riga-testo"><strong>${esc(f.model)} ${esc(f.type || '')}</strong>
            <small>${esc(f.colorName || '')}${f.colorName ? ', ' : ''}<em class="${m.remaining <= 0 ? 'zero' : ''}">${m.remaining <= 0 ? 'finito' : esc(Math.round(m.remaining)) + ' g'}</em></small></span>
          </button>
          ${url ? `<a class="btn btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Riordina</a>` : `<button type="button" class="btn btn-sm" data-fil="${esc(f.id)}">Apri</button>`}
        </li>`;
      }).join('')}</ul>
    </section>`;
  }

  // Telefono: le scorte in due righe, e quando si libera ogni stampante al posto della linea del tempo
  function scorte(d) {
    const nomi = (l) => l.slice(0, 2).join(', ') + (l.length > 2 ? ` e altri ${l.length - 2}` : '');
    const riga = (go, n, testo, chi) => `<li><button type="button" class="pv-riga" data-go="${go}"><b class="pv-quanti">${n}</b>
      <span class="pv-riga-testo"><strong>${testo}</strong><small>${esc(chi)}</small></span></button></li>`;
    const l = [
      d.low.length ? riga('catalog-low', d.low.length, d.low.length === 1 ? 'Pezzo da rifare' : 'Pezzi da rifare', nomi(d.low.map((p) => p.name))) : '',
      d.spools.length ? riga('filaments', d.spools.length, d.spools.length === 1 ? 'Bobina da riordinare' : 'Bobine da riordinare', nomi(d.spools.map(({ f }) => `${f.type || f.model || ''} ${f.colorName || ''}`.trim()))) : ''
    ].join('');
    return l ? `<section class="pv-dash-card"><h3>Scorte</h3><ul class="pv-righe pv-scorte">${l}</ul></section>` : '';
  }
  function stampanti(d) {
    const { lanes } = buildLanes(d);
    if (!lanes.some((l) => l.jobs.length)) return '';
    return `<section class="pv-dash-card"><h3>Coda per stampante</h3><ul class="pv-stampanti">${lanes.map((l) => `
      <li><strong>${esc(l.name)}</strong><span>${l.jobs.length ? `${l.jobs.length} in coda, libera ${esc(fmtEnd(l.end))}` : 'Libera ora'}</span></li>`).join('')}</ul>${orarioNota(d)}</section>`;
  }

  // Solo al Titolare, finché team_config.js non è sul sito (ingresso.js)
  function sitoCard() {
    return window.PVSito && window.PVSito.aperto() ? `<section class="pv-dash-card pv-dash-covers">
      <h3>Chiudi il sito sul tuo archivio</h3>
      <p>Scarica <code>team_config.js</code> e caricalo sul sito, accanto a <code>index.html</code>. Da quel momento si entra solo nel tuo archivio e solo con la password del team.</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;"><button type="button" class="btn btn-primary" data-go="sito">Scarica il file</button></div>
    </section>` : '';
  }

  function prezziCard() {
    const n = window.PVPrezzi ? window.PVPrezzi.daRivedere().length : 0;
    return n ? `<section class="pv-dash-card pv-dash-covers">
      <h3>${n === 1 ? 'Un prezzo da controllare' : `${n} prezzi da controllare`}</h3>
      <p>${n === 1 ? 'È nato' : 'Sono nati'} da un costo che non contava il filamento. Il costo ora è giusto: guarda se vuoi aggiornare anche ${n === 1 ? 'il prezzo' : 'i prezzi'}.</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;"><button type="button" class="btn btn-primary" data-go="prezzi">Controlla</button></div>
    </section>` : '';
  }

  function coversCard(d) {
    const missing = d.A.partsMissingCover();
    const nude = window.PVImmagini ? window.PVImmagini.mancanti() : [];
    if (nude.length) {
      return `<section class="pv-dash-card pv-dash-covers">
      <h3>Immagini dai file 3D</h3>
      <p>${nude.length === 1 ? 'Un progetto ha' : nude.length + ' progetti hanno'} un file 3D ma non ancora le immagini per la vetrina: il pezzo in posa e il giro completo. ${missing.length ? 'A chi non ha foto fanno anche da copertina.' : ''}</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
        <button type="button" class="btn btn-primary" data-covers>Crea le immagini</button>
        <button type="button" class="btn hidden" data-covers-cancel>Fermati</button>
      </div>
      <p class="pv-dash-covers-status" aria-live="polite"></p>
    </section>`;
    }
    if (!missing.length) return '';
    return `<section class="pv-dash-card pv-dash-covers">
      <h3>Copertine dai file 3D</h3>
      <p>${missing.length === 1 ? '1 progetto ha' : missing.length + ' progetti hanno'} un file 3D ma nessuna foto. Posso creare una vista del pezzo da usare come copertina.</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
        <button type="button" class="btn btn-primary" data-covers>Crea ${missing.length === 1 ? 'la copertina' : 'le ' + missing.length + ' copertine'}</button>
        <button type="button" class="btn hidden" data-covers-cancel>Annulla</button>
      </div>
      <p class="pv-dash-covers-status" aria-live="polite"></p>
    </section>`;
  }

  function rowsRichieste(l) {
    if (!l.length) return '';
    return `<section class="pv-dash-card">
      <h3>Richieste dai clienti <span class="pv-dash-count">${l.length}</span></h3>
      <ul class="pv-righe">${l.slice(0, quante(5)).map((r) => `<li>
          <button type="button" class="pv-riga" data-richiesta="${esc(r.codice)}">
            <span class="pv-riga-testo"><strong>${esc(r.nome)}</strong><small>${esc((r.pezzi || []).length ? r.pezzi.map((x) => (x.qta > 1 ? x.qta + ' × ' : '') + x.nome).join(', ') : 'Su misura: ' + r.nota)}</small></span>
          </button>
        </li>`).join('')}</ul>
      ${l.length > quante(5) ? '<button type="button" class="pv-dash-more" data-go="queue-urgent">Vedi tutte</button>' : ''}
    </section>`;
  }

  // ---------- Render ----------
  let lastHtml = '';
  function render() {
    const el = root();
    if (!el || !window.PVApp) return;
    const view = document.getElementById('view-dashboard');
    if (view && view.classList.contains('hidden')) return;
    const d = collect();
    const now = new Date();
    const printMin = d.printing.reduce((s, j) => s + jobMinutes(j), 0);
    const queueMin = d.queued.reduce((s, j) => s + jobMinutes(j), 0);

    const ordini = window.PVOrdini.raggruppa(d.jobs);
    const pronti = window.PVOrdini.ordina(ordini.filter((o) => o.stato === 'pronto'), 'consegna');
    const urgentAll = urgentList(ordini.filter((o) => o.aperte.length && o.stato !== 'pronto'));
    const urgentJobs = urgentAll.slice(0, quante(6));
    const richieste = d.A.richieste();
    const allClear = !richieste.length && !pronti.length && !d.low.length && !d.spools.length;

    const urgentCard = urgentJobs.length ? `
      <section class="pv-dash-card">
        <h3>Scadenze e urgenze <span class="pv-dash-count">${urgentAll.length}</span></h3>
        <ul class="pv-righe">
          ${urgentJobs.map((o) => {
            const days = dueDays(o.consegna);
            const urgent = o.priorita === 'urgente';
            const due = dueLabel(days, o.consegna);
            const danger = days !== null && days < 0; // rossa è la data passata; "Urgente" si colora da sola
            const flag = urgent ? 'Urgente' : o.priorita === 'alta' ? 'Priorità alta' : '';
            return `<li>
              <button type="button" class="pv-riga" data-job="${esc(o.righe[0].id)}">
                ${thumb(o.righe[0].partId)}
                <span class="pv-riga-testo"><strong>${esc(chiOrdine(o))}</strong><small>${esc(cosaOrdine(o))}</small></span>
                <span class="pv-scade ${danger || (!due && urgent) ? 'is-danger' : !due || days <= 1 ? 'is-warn' : ''}"><b>${esc(due || flag)}</b>${due && flag ? `<small class="${urgent ? 'is-err' : 'is-warn'}">${esc(flag)}</small>` : ''}</span>
              </button>
            </li>`;
          }).join('')}
        </ul>
        ${urgentAll.length > urgentJobs.length ? '<button type="button" class="pv-dash-more" data-go="queue-urgent">Vedi tutte</button>' : ''}
      </section>` : '';

    const bambu = window.PVBambuBridge ? window.PVBambuBridge.renderDashboardSectionHtml() : '';
    const bambuLive = bambu.includes('pv-bambu-grid');

    const tranquillo = allClear && !urgentJobs.length ? '<section class="pv-dash-card pv-dash-clear"><h3>Tutto in ordine</h3><p>Nessuna urgenza, consegna in attesa o scorta critica al momento.</p></section>' : '';
    const richiesti = `<section class="pv-dash-card">
            <h3>Progetti più richiesti <small>pezzi ordinati</small></h3>
            ${bars(topParts(d), (v) => v + ' pz')}
          </section>`;
    const valore = `<section class="pv-dash-card">
            <h3>Valore a magazzino <small>prezzo per giacenza, per marca</small></h3>
            ${bars(stockValueByBrand(d), (v) => d.A.formatMoney(v))}
          </section>`;
    const scena = scene(d);
    const grafici = el.querySelector('.pv-grafici');

    const html = stretto() ? `
      ${scena.piatti}
      <div class="pv-dash-col pv-adesso">
        ${rowsRichieste(richieste)}
        ${sitoCard()}${prezziCard()}
        ${rowsReady(pronti)}
        ${urgentCard}
        ${scena.poi}
        ${scorte(d)}
        ${tranquillo}
        ${bambuLive ? bambu : ''}
        ${coversCard(d)}
        <details class="pv-grafici"${grafici && grafici.open ? ' open' : ''}>
          <summary>Stampanti e grafici</summary>
          <div class="pv-dash-col">${stampanti(d)}${richiesti}${valore}${bambuLive ? '' : bambu}</div>
        </details>
      </div>` : `
      <header class="pv-dash-head">
        <h2 class="pv-dash-date">${esc(DAY.format(now).replace(/^./, (c) => c.toUpperCase()))}</h2>
      </header>

      ${scena}

      <div class="pv-numeri">
        ${numero({ go: 'queue-printing', value: d.printing.length, label: 'In stampa', sub: d.printing.length ? fmtDuration(printMin) + ' di lavoro' : 'Stampanti libere' })}
        ${numero({ go: 'queue-ready', value: pronti.length, label: 'Da consegnare', sub: pronti.length ? 'Ordini pronti sul banco' : 'Niente in attesa', tone: pronti.length ? 'ok' : '' })}
        ${numero({ go: 'catalog-low', value: d.low.length, label: 'Pezzi da rifare', sub: d.low.length ? 'Pezzi da rifare' : 'Scorte a posto', tone: d.low.length ? 'warn' : '' })}
        ${numero({ go: 'filaments', value: d.spools.length, label: 'Bobine da riordinare', sub: d.spools.length ? 'Da riordinare' : 'Filamento a posto', tone: d.spools.length ? 'warn' : '' })}
      </div>

      ${bambuLive ? bambu : ''}

      <div class="pv-dash-grid">
        <div class="pv-dash-col">
          ${rowsRichieste(richieste)}
          ${sitoCard()}${prezziCard()}
          ${urgentCard}
          ${rowsReady(pronti)}
          <section class="pv-dash-card pv-dash-wide">
            <h3>Coda per stampante <small>${d.queued.length} in coda, ${esc(fmtDuration(queueMin))}</small></h3>
            ${timeline(d)}
          </section>
          ${coversCard(d)}
          ${richiesti}
        </div>
        <div class="pv-dash-col">
          ${rowsLow(d)}
          ${rowsSpools(d)}
          ${tranquillo}
          ${valore}
        </div>
      </div>
      ${bambuLive ? '' : bambu}`;
    if (html === lastHtml && el.firstChild) return;
    const first = !lastHtml;
    lastHtml = html;
    // Chi sta scorrendo le stampe con il dito non deve ritrovarsi alla prima.
    const oldStrip = el.querySelector('.pv-piatti');
    const x = oldStrip ? oldStrip.scrollLeft : 0;
    el.classList.toggle('pv-aggiornata', !first);
    el.innerHTML = html;
    const strip = el.querySelector('.pv-piatti');
    if (strip && x) strip.scrollLeft = x;
    fillPhotos(el);
    tidyTimelineAxis(el);
    document.dispatchEvent(new CustomEvent('pv:dashboard', { detail: { first } }));
  }

  // Solo i valori che cambiano da soli (percentuale, tempo): la pagina non viene ricostruita.
  function live() {
    const el = root();
    if (!el || !window.PVApp || document.hidden) return;
    const plates = el.querySelectorAll('[data-piatto]');
    if (!plates.length) return;
    const d = collect();
    plates.forEach((pl) => {
      const j = d.printing.find((x) => x.id === pl.dataset.piatto);
      if (!j) return;
      const pr = progress(j, d);
      const [big, small] = timeLeft(pr);
      pl.style.setProperty('--fatto', pr.pct.toFixed(1));
      pl.classList.toggle('finita', !!pr.over);
      pl.classList.toggle('pausa', !!pr.paused);
      const set = (k, v) => { const n = pl.querySelector(`[data-vivo="${k}"]`); if (n && n.textContent !== v) n.textContent = v; };
      set('pct', String(Math.round(pr.pct)));
      set('tempo', big);
      set('fine', [small, pr.layer].filter(Boolean).join(', '));
    });
  }

  // v9.3.17: su schermi stretti "Ora" e l'etichetta del primo giorno si sovrapponevano
  // ("Oragio"). Nasconde le etichette che toccano "Ora" o quella precedente.
  function tidyTimelineAxis(scope) {
    const axis = scope && scope.querySelector('.pv-tl-ticks');
    if (!axis) return;
    const nowEl = axis.querySelector('.pv-tl-now');
    let lastRight = nowEl ? nowEl.getBoundingClientRect().right + 6 : -Infinity;
    axis.querySelectorAll('.pv-tl-tick i').forEach((lbl) => {
      lbl.style.visibility = '';
      const r = lbl.getBoundingClientRect();
      if (r.width && r.left < lastRight) {
        lbl.style.visibility = 'hidden';
        return;
      }
      lastRight = r.right + 6;
    });
  }
  window.addEventListener('resize', () => {
    const el = root();
    if (el) tidyTimelineAxis(el);
  });

  // ---------- Azioni ----------
  function go(target) {
    const A = window.PVApp;
    if (target === 'filaments') { A.vaiMagazzino('bobine', 'reorder'); return; }
    if (target === 'sito') { document.getElementById('btn-export-team-config').click(); return; }
    if (target === 'prezzi') { window.PVPrezzi.apri(); return; }
    if (target === 'ore') {
      A.switchView('settings');
      A.impostazioni.vai('s-work-from');
      return;
    }
    if (target === 'catalog-low') { A.vaiMagazzino('pezzi', 'riordinare'); return; }
    if (target === 'queue-urgent') { A.vaiOrdini('ordini'); return; }
    if (target === 'queue-ready') { A.vaiOrdini('ordini', 'consegnare'); return; }
    if (target.startsWith('queue')) A.vaiOrdini('stampa');
  }

  async function onClick(e) {
    const A = window.PVApp;
    const t = e.target.closest('[data-go],[data-avvia],[data-pronta],[data-fallita],[data-nuovo],[data-job],[data-part],[data-reorder],[data-fil],[data-consegna],[data-richiesta],[data-covers],[data-covers-cancel]');
    if (!t || !root().contains(t)) return;
    if (t.tagName === 'A') return;
    if (t.dataset.go) go(t.dataset.go);
    else if (t.dataset.avvia) await A.setJobStatus(t.dataset.avvia, 'In stampa');
    else if (t.dataset.fallita) A.apriFallita(t.dataset.fallita);
    else if (t.dataset.pronta) {
      document.dispatchEvent(new CustomEvent('pv:finita', { detail: { el: t.closest('.pv-piatto') } }));
      await A.piattoFinito(t.dataset.pronta);
    }
    else if (t.hasAttribute('data-nuovo')) document.getElementById('btn-new-job').click();
    else if (t.dataset.consegna) await A.consegnaRighe(t.dataset.consegna.split(' '));
    else if (t.dataset.reorder) A.newJobForPart(t.dataset.reorder, true);
    else if (t.dataset.richiesta) A.apriRichiesta(t.dataset.richiesta);
    else if (t.dataset.job) A.openJob(t.dataset.job);
    else if (t.dataset.part) A.openPart(t.dataset.part);
    else if (t.dataset.fil) A.openFilament(t.dataset.fil);
    else if (t.hasAttribute('data-covers-cancel')) {
      if (A.cancelCoverGeneration) A.cancelCoverGeneration();
      if (window.PVImmagini) window.PVImmagini.ferma();
      t.disabled = true;
    }
    else if (t.hasAttribute('data-covers')) {
      const status = root().querySelector('.pv-dash-covers-status');
      const cancelBtn = root().querySelector('[data-covers-cancel]');
      t.disabled = true;
      if (cancelBtn) { cancelBtn.disabled = false; cancelBtn.classList.remove('hidden'); }
      const dite = (r) => (r && r.fallite.length ? ` Non riuscite: ${r.fallite.slice(0, 5).map((f) => f.id + ' (' + f.perche + ')').join(', ')}.` : '');
      const immagini = window.PVImmagini && window.PVImmagini.mancanti().length ? await window.PVImmagini.fai(null, (i, n, p) => { const x = root().querySelector('.pv-dash-covers-status'); if (x) x.textContent = `${i + 1} di ${n}: ${p.name || p.id}…`; }) : null;
      if (immagini) A.toast(`${immagini.fermata ? 'Fermato. ' : ''}${immagini.fatte === 1 ? 'Immagini create per 1 progetto.' : `Immagini create per ${immagini.fatte} progetti.`}${dite(immagini)}`, immagini.fallite.length ? 'error' : 'success');
      if (immagini && immagini.fermata) { render(); return; }
      const res = await A.generateMissingCovers((i, n, p) => { if (status) status.textContent = `Creo ${i + 1} di ${n}: ${p.id}…`; });
      if (cancelBtn) cancelBtn.classList.add('hidden');
      if (status) {
        status.textContent = res.cancelled
          ? `Operazione interrotta: create ${res.ok} di ${res.total} copertine.`
          : res.failed.length
            ? `Create ${res.ok} di ${res.total}. Non riuscite: ${res.failed.map((f) => f.id + ' (' + f.reason + ')').join(', ')}`
            : `Create ${res.ok} copertine.`;
      }
      t.disabled = false;
      render();
    }
  }

  function init() {
    const el = root();
    if (!el) return;
    el.addEventListener('click', onClick);
    const wait = () => {
      if (!window.PVApp) { setTimeout(wait, 50); return; }
      window.PVApp.onChange(render);
      TELEFONO.addEventListener('change', render);
      render();
    };
    wait();
    // L'orario di fine si aggiorna da solo mentre la pagina è aperta.
    setInterval(() => { if (!document.hidden) { render(); live(); } }, 60000);
    setInterval(live, 15000);
  }

  window.PVDashboard = {
    render,
    live,
    // Quando finisce ogni ordine in coda o in stampa, con la coda di adesso
    finiPreviste() {
      const fini = new Map();
      for (const l of buildLanes(collect()).lanes) for (const s of l.segs) if (s.end > s.start) fini.set(s.job.id, Math.max(fini.get(s.job.id) || 0, s.end));
      return fini;
    },
    // Lo stesso per un ordine che si sta scrivendo: quando finisce l'ultima delle sue righe.
    // Senza stampante scelta, vale quella che la finisce prima.
    finePrevista(bozze) {
      const d = collect();
      const lista = (Array.isArray(bozze) ? bozze : [bozze]).filter((j) => plan(j).restanti);
      if (!lista.length) return null;
      const via = new Set(lista.map((j) => j.id));
      d.printing = d.printing.filter((x) => !via.has(x.id));
      d.queued = d.queued.filter((x) => !via.has(x.id));
      const stampanti = (d.st.printers || []).filter((p) => p && !p.deleted).map((p) => p.id);
      const finisce = (j) => { let f = 0; for (const l of buildLanes(d).lanes) for (const s of l.segs) if (s.job === j) f = Math.max(f, s.end); return f; };
      const messe = [];
      for (const j of lista) {
        const jj = Object.assign({}, j);
        const dove = j.status === 'In stampa' ? 'printing' : 'queued';
        d[dove] = d[dove].concat(jj);
        messe.push(jj);
        if (stampanti.includes(j.printerId) || !stampanti.length) continue;
        let meglio = Infinity;
        let id = stampanti[0];
        for (const s of stampanti) { jj.printerId = s; const f = finisce(jj); if (f < meglio) { meglio = f; id = s; } }
        jj.printerId = id;
      }
      let fine = 0;
      for (const l of buildLanes(d).lanes) for (const s of l.segs) if (messe.includes(s.job)) fine = Math.max(fine, s.end);
      return fine || null;
    },
    // Le righe in coda nell'ordine in cui conviene stamparle
    prossime: () => nextJobs(collect()).map((j) => j.id),
    // Avanzamento di un ordine in stampa, per la scheda in Ordini.
    progressOf(j) {
      const d = collect();
      const pr = progress(j, d);
      const [big, small] = timeLeft(pr);
      return { pct: pr.pct, unknown: !!pr.unknown, live: !!pr.live, text: pr.over || pr.unknown ? small : `Mancano ${big}, ${small.toLowerCase()}` };
    }
  };
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
