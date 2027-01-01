// PartVault Studio: la finestra per caricare e scaricare (pezzi e bobine) e quella della stampa fallita.
// I conti stanno in movimenti.js e piatti.js; qui c'è solo quello che si vede.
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
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', avvia); else avvia();

  window.PVMagazzino = { apriMovimenti, apriFallita };
})();
