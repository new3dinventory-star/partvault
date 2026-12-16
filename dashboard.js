// PartVault Studio v9.0.0 — Dashboard
// La pagina d'apertura dell'officina: cosa sta stampando, cosa consegnare, cosa riordinare.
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

  function jobMinutes(j) {
    const unit = Number(j.unitMinutes) || 0;
    const qty = Math.max(1, Number(j.qty) || 1);
    return unit * qty;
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
        lanes.set(key, { key, name: p ? p.name : 'Da assegnare', jobs: [] });
      }
      return lanes.get(key);
    };
    printers.forEach((p) => laneFor(p.id));
    const order = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    [...d.printing].sort(order).forEach((j) => laneFor(j.printerId).jobs.push(j));
    [...d.queued].sort(order).forEach((j) => laneFor(j.printerId).jobs.push(j));
    let horizon = now + 12 * 3600e3;
    for (const lane of lanes.values()) {
      let t = now;
      lane.segs = lane.jobs.map((j) => {
        let mins = jobMinutes(j);
        if (j.status === 'In stampa') {
          const started = Date.parse(j.updatedAt || j.createdAt || '') || now;
          mins = Math.max(5, mins - (now - started) / 60000);
        }
        const seg = { job: j, start: t, end: t + mins * 60000, mins };
        t = seg.end;
        return seg;
      });
      lane.end = t;
      horizon = Math.max(horizon, t);
    }
    const list = [...lanes.values()].filter((l) => l.key !== '_none' || l.jobs.length);
    return { lanes: list, now, horizon: Math.min(horizon, now + 7 * 24 * 3600e3) };
  }

  // ---------- Pezzi di interfaccia ----------
  function tile(opts) {
    return `<button type="button" class="pv-dash-tile${opts.tone ? ' is-' + opts.tone : ''}" data-go="${esc(opts.go)}">
      <span class="pv-dash-tile-val">${esc(opts.value)}</span>
      <span class="pv-dash-tile-lbl">${esc(opts.label)}</span>
      <span class="pv-dash-tile-sub">${esc(opts.sub || '')}</span>
    </button>`;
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
    const laneHtml = lanes.map((l) => {
      const segs = l.segs.map((s) => {
        const left = pct(s.start), width = Math.max(0.8, pct(Math.min(s.end, horizon)) - left);
        const j = s.job;
        const title = `${j.partName || j.partId} × ${j.qty} · ${j.client || 'Magazzino'} · ${j.status} · fine ${fmtEnd(s.end)}`;
        return `<button type="button" class="pv-tl-seg${j.status === 'In stampa' ? ' is-printing' : ''}" data-job="${esc(j.id)}"
          style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${esc(title)}" aria-label="${esc(title)}">
          <span>${esc(j.partId)} ×${esc(j.qty)}</span></button>`;
      }).join('');
      const endTxt = l.jobs.length ? `Libera ${fmtEnd(l.end)}` : 'Libera ora';
      return `<div class="pv-tl-lane">
        <div class="pv-tl-name"><strong>${esc(l.name)}</strong><small>${esc(endTxt)}</small></div>
        <div class="pv-tl-track">${segs}</div>
      </div>`;
    }).join('');
    return `<div class="pv-tl" role="group" aria-label="Coda per stampante">
      <div class="pv-tl-axis"><div class="pv-tl-name"></div><div class="pv-tl-track pv-tl-ticks"><span class="pv-tl-now">Ora</span>${tickHtml}</div></div>
      ${laneHtml}
      <div class="pv-tl-legend"><span><i class="is-printing"></i>In stampa</span><span><i></i>In coda</span></div>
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

  function isStockJob(j) {
    const c = String(j.client || '').trim().toLowerCase();
    return !c || c === 'magazzino' || c === 'scorta';
  }

  function rowsReady(d) {
    if (!d.ready.length) return '';
    return `<section class="pv-dash-card">
      <h3>Da consegnare <span class="pv-dash-count">${d.ready.length}</span></h3>
      <ul class="pv-dash-list">${d.ready.map((j) => `
        <li>
          <button type="button" class="pv-dash-row-main" data-job="${esc(j.id)}">
            <strong>${esc(j.partName || j.partId)} × ${esc(j.qty)}</strong>
            <small>${esc(j.client || 'Magazzino')} · ${esc(j.partId)}</small>
          </button>
          ${isStockJob(j)
            ? `<button type="button" class="btn btn-sm" data-done="${esc(j.id)}" data-stock="1">+${esc(j.qty)} a scaffale</button>`
            : `<button type="button" class="btn btn-sm" data-done="${esc(j.id)}">Consegnato</button>`}
        </li>`).join('')}</ul>
    </section>`;
  }

  function rowsLow(d) {
    if (!d.low.length) return '';
    return `<section class="pv-dash-card">
      <h3>Sotto scorta <span class="pv-dash-count">${d.low.length}</span></h3>
      <ul class="pv-dash-list">${d.low.slice(0, 8).map((p) => `
        <li>
          <button type="button" class="pv-dash-row-main" data-part="${esc(p.id)}">
            <strong>${esc(p.name)}</strong>
            <small>${esc(p.id)} · ${esc(Number(p.stock) || 0)} di ${esc(p.stockMin || 0)} pz${p.stockLocation ? ' · ' + esc(p.stockLocation) : ''}</small>
          </button>
          <button type="button" class="btn btn-sm btn-primary" data-reorder="${esc(p.id)}">Metti in coda</button>
        </li>`).join('')}</ul>
      ${d.low.length > 8 ? `<button type="button" class="pv-dash-more" data-go="catalog-low">Vedi tutti i ${d.low.length}</button>` : ''}
    </section>`;
  }

  function rowsSpools(d) {
    if (!d.spools.length) return '';
    const { A } = d;
    return `<section class="pv-dash-card">
      <h3>Filamenti da riordinare <span class="pv-dash-count">${d.spools.length}</span></h3>
      <ul class="pv-dash-list">${d.spools.slice(0, 6).map(({ f, m, n }) => {
        const url = /^https?:\/\//i.test(f.purchaseUrl || '') ? f.purchaseUrl : '';
        return `<li>
          <button type="button" class="pv-dash-row-main" data-fil="${esc(f.id)}">
            <span class="pv-dash-spool" style="--c:${esc(f.colorHex || '#6b7280')}" aria-hidden="true"></span>
            <span><strong>${esc(f.model)} ${esc(f.type || '')}</strong>
            <small>${esc(f.colorName || '')} · ${m.remaining <= 0 ? 'finito' : esc(Math.round(m.remaining)) + ' g rimasti' + (n > 1 ? ' su ' + esc(n) + ' bobine' : '')}${f.location ? ' · ' + esc(f.location) : ''}</small></span>
          </button>
          ${url ? `<a class="btn btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Riordina</a>` : `<button type="button" class="btn btn-sm" data-fil="${esc(f.id)}">Apri</button>`}
        </li>`;
      }).join('')}</ul>
    </section>`;
  }

  function coversCard(d) {
    const missing = d.A.partsMissingCover();
    if (!missing.length) return '';
    return `<section class="pv-dash-card pv-dash-covers">
      <h3>Copertine dai file 3D</h3>
      <p>${missing.length === 1 ? '1 ricambio ha' : missing.length + ' ricambi hanno'} un file 3D ma nessuna foto. Posso creare una vista del pezzo da usare come copertina.</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
        <button type="button" class="btn btn-primary" data-covers>Crea ${missing.length === 1 ? 'la copertina' : 'le ' + missing.length + ' copertine'}</button>
        <button type="button" class="btn hidden" data-covers-cancel>Annulla</button>
      </div>
      <p class="pv-dash-covers-status" aria-live="polite"></p>
    </section>`;
  }

  // ---------- Render ----------
  function render() {
    const el = root();
    if (!el || !window.PVApp) return;
    const view = document.getElementById('view-dashboard');
    if (view && view.classList.contains('hidden')) return;
    const d = collect();
    const now = new Date();
    const printMin = d.printing.reduce((s, j) => s + jobMinutes(j), 0);
    const queueMin = d.queued.reduce((s, j) => s + jobMinutes(j), 0);
    const company = (d.st.settings && d.st.settings.companyName) || 'Officina';
    const allClear = !d.ready.length && !d.low.length && !d.spools.length;

    const urgentJobs = d.active.filter((j) => {
      const p = String(j.priority || '').toLowerCase();
      if (p === 'urgente' || p === 'alta') return true;
      if (!j.dueDate) return false;
      const due = new Date(j.dueDate + 'T23:59:59');
      return !isNaN(due.getTime()) && (due.getTime() - now.getTime()) <= 48 * 3600 * 1000;
    }).slice(0, 6);

    const urgentCard = urgentJobs.length ? `
      <section class="pv-dash-card pv-cr-urgent-card">
        <h3>Urgenze &amp; scadenze vicine <small>${urgentJobs.length} da presidiare</small></h3>
        <ul class="pv-dash-rows">
          ${urgentJobs.map((j) => {
            const name = j.bundleName ? `[KIT] ${j.bundleName}` : (j.partName || j.partId || 'Ordine');
            const meta = [j.client, j.dueDate ? 'Consegna ' + j.dueDate : '', j.status].filter(Boolean).join(' · ');
            return `<li>
              <button type="button" class="pv-dash-row" data-go="queue-all">
                <span class="pv-dash-row-main">
                  <strong>${esc(name)}</strong>
                  <small>${esc(meta)}</small>
                </span>
                <span class="pv-dash-row-tag ${String(j.priority || '').toLowerCase() === 'urgente' ? 'is-danger' : 'is-warn'}">${esc(j.priority === 'urgente' ? 'Urgente' : j.dueDate || j.status)}</span>
              </button>
            </li>`;
          }).join('')}
        </ul>
      </section>` : '';

    el.innerHTML = `
      <header class="pv-dash-head pv-cr-header">
        <div>
          <span class="pv-cr-eyebrow">SALA CONTROLLO OFFICINA</span>
          <h2 class="pv-dash-date">${esc(DAY.format(now).replace(/^./, (c) => c.toUpperCase()))}</h2>
          <p class="pv-dash-sub">${esc(company)} · aggiornato alle ${esc(HM.format(now))}</p>
        </div>
      </header>

      ${window.PVBambuBridge ? window.PVBambuBridge.renderDashboardSectionHtml() : ''}

      <div class="pv-dash-tiles pv-cr-tiles">
        ${tile({ go: 'queue-printing', value: d.printing.length, label: 'In stampa', sub: d.printing.length ? fmtDuration(printMin) + ' di lavoro' : 'Stampanti libere' })}
        ${tile({ go: 'queue-ready', value: d.ready.length, label: 'Da consegnare', sub: d.ready.length ? 'Pronti sul banco' : 'Niente in attesa', tone: d.ready.length ? 'ok' : '' })}
        ${tile({ go: 'catalog-low', value: d.low.length, label: 'Sotto scorta', sub: d.low.length ? 'Ricambi da ristampare' : 'Scorte a posto', tone: d.low.length ? 'warn' : '' })}
        ${tile({ go: 'filaments', value: d.spools.length, label: 'Filamenti bassi', sub: d.spools.length ? 'Da riordinare' : 'Filamento a posto', tone: d.spools.length ? 'warn' : '' })}
      </div>

      <div class="pv-dash-grid pv-cr-focus-grid">
        <div class="pv-dash-col">
          ${urgentCard}
          ${rowsReady(d)}
          <section class="pv-dash-card pv-dash-wide">
            <h3>Coda per stampante <small>${d.queued.length} in coda · ${esc(fmtDuration(queueMin))}</small></h3>
            ${timeline(d)}
          </section>
        </div>
        <div class="pv-dash-col">
          ${rowsLow(d)}
          ${rowsSpools(d)}
          ${allClear && !urgentJobs.length ? '<section class="pv-dash-card pv-dash-clear"><h3>Tutto in ordine</h3><p>Nessuna urgenza, consegna in attesa o scorta critica al momento.</p></section>' : ''}
        </div>
      </div>

      <div class="pv-dash-grid pv-cr-secondary-grid">
        <div class="pv-dash-col">
          <section class="pv-dash-card">
            <h3>Ricambi più richiesti <small>pezzi ordinati</small></h3>
            ${bars(topParts(d), (v) => v + ' pz')}
          </section>
        </div>
        <div class="pv-dash-col">
          <section class="pv-dash-card">
            <h3>Valore a magazzino <small>prezzo × giacenza, per marca</small></h3>
            ${bars(stockValueByBrand(d), (v) => d.A.formatMoney(v))}
          </section>
        </div>
      </div>`;
    tidyTimelineAxis(el);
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
    if (target === 'filaments') { A.switchView('filaments'); return; }
    if (target === 'catalog-low') {
      A.switchView('catalog');
      const b = document.querySelector('#status-filters [data-status="low-stock"]');
      if (b) b.click();
      return;
    }
    if (target.startsWith('queue')) {
      A.switchView('queue');
      const st = target === 'queue-ready' ? 'Pronto' : target === 'queue-printing' ? 'In stampa' : '';
      const b = st && document.querySelector(`#queue-status-filters [data-qstatus="${st}"], [data-queue-status="${st}"]`);
      if (b) b.click();
    }
  }

  async function onClick(e) {
    const A = window.PVApp;
    const t = e.target.closest('[data-go],[data-job],[data-part],[data-reorder],[data-fil],[data-done],[data-covers],[data-covers-cancel]');
    if (!t || !root().contains(t)) return;
    if (t.tagName === 'A') return;
    if (t.dataset.go) go(t.dataset.go);
    else if (t.dataset.done) { await A.closeJob(t.dataset.done, t.dataset.stock === '1'); }
    else if (t.dataset.reorder) A.newJobForPart(t.dataset.reorder);
    else if (t.dataset.job) A.openJob(t.dataset.job);
    else if (t.dataset.part) A.openPart(t.dataset.part);
    else if (t.dataset.fil) A.openFilament(t.dataset.fil);
    else if (t.hasAttribute('data-covers-cancel')) {
      if (A.cancelCoverGeneration) A.cancelCoverGeneration();
      t.disabled = true;
    }
    else if (t.hasAttribute('data-covers')) {
      const status = root().querySelector('.pv-dash-covers-status');
      const cancelBtn = root().querySelector('[data-covers-cancel]');
      t.disabled = true;
      if (cancelBtn) { cancelBtn.disabled = false; cancelBtn.classList.remove('hidden'); }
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
      render();
    };
    wait();
    // L'orario di fine si aggiorna da solo mentre la pagina è aperta.
    setInterval(() => { if (!document.hidden) render(); }, 60000);
  }

  window.PVDashboard = { render };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
