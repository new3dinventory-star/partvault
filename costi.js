/*
 * PartVault Studio — prezzi nati da un costo senza filamento (v11.6.1)
 *
 * Fino alla 11.6.0 una scheda poteva avere corrente e usura ma non il filamento, e ×2,5 ×4 ×6 partivano da quel
 * costo. I costi si correggono da soli (costoFilamento in base.js). I prezzi no: li vede il cliente e decide una
 * persona. Qui si trovano quelli che sono ancora, al centesimo, un multiplo del costo sbagliato.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const { $, closeModal, costoFilamento, el, formatMoney, getPartTotalProductionCost, markPendingSync, openModal, showToast, state } = A;
  const MULTIPLI = [2.5, 4, 6];
  const due = (n) => Math.round(n * 100) / 100;

  function daRivedere() {
    const l = [];
    for (const p of state.parts || []) {
      if (!p || p.deleted || (p.cost !== '' && p.cost !== null && p.cost !== undefined)) continue;
      const fil = costoFilamento(p);
      const prezzo = Number(p.price) || 0;
      if (!fil || !prezzo) continue;
      const giusto = getPartTotalProductionCost(p);
      const m = MULTIPLI.find((x) => Math.abs(due((giusto - fil) * x) - prezzo) < 0.02);
      if (m) l.push({ p, m, prezzo, nuovo: due(giusto * m), costo: giusto });
    }
    return l;
  }

  let elenco = [];
  function apri() {
    elenco = daRivedere();
    if (!elenco.length) return;
    $('prezzi-lista').replaceChildren(...elenco.map((x, i) => {
      const riga = el('label', 'prezzi-riga');
      const c = el('input');
      c.type = 'checkbox';
      c.checked = true;
      c.dataset.i = i;
      const nome = el('span');
      nome.append(el('strong', '', x.p.name || x.p.id), el('small', '', `Costa ${formatMoney(x.costo)}, messo in vendita a ×${String(x.m).replace('.', ',')}`));
      const soldi = el('span', 'prezzi-soldi');
      soldi.append(el('s', '', formatMoney(x.prezzo)), ' ', el('b', '', formatMoney(x.nuovo)));
      riga.append(c, nome, soldi);
      return riga;
    }));
    conta();
    openModal('prezzi-modal');
  }
  const scelti = () => [...$('prezzi-lista').querySelectorAll('input:checked')].map((c) => elenco[c.dataset.i]);
  function conta() {
    const n = scelti().length;
    $('btn-prezzi-ok').textContent = n ? (n === 1 ? 'Correggi 1 prezzo' : `Correggi ${n} prezzi`) : 'Lasciali così';
  }

  // Il costo del filamento si scrive in tutti: così non tornano a chiedere. Il prezzo cambia solo nei scelti.
  async function applica() {
    const si = new Set(scelti().map((x) => x.p.id));
    const ora = new Date().toISOString();
    const nuovi = [];
    for (const x of elenco) {
      const p = state.parts.find((y) => y.id === x.p.id);
      if (!p || p.deleted) continue;
      nuovi.push(Object.assign({}, p, { cost: costoFilamento(p), updatedAt: ora, updatedBy: state.settings.operatorName || 'Operatore' }, si.has(p.id) ? { price: x.nuovo } : {}));
    }
    await PartDB.savePartsBatch(nuovi);
    closeModal('prezzi-modal');
    await A.reloadData();
    markPendingSync();
    showToast(si.size ? (si.size === 1 ? 'Prezzo corretto.' : `${si.size} prezzi corretti.`) : 'I prezzi restano come sono.', 'success');
  }

  function eventiPrezzi() {
    $('prezzi-lista').addEventListener('change', conta);
    $('btn-prezzi-ok').addEventListener('click', applica);
    $('btn-prezzi-annulla').addEventListener('click', () => closeModal('prezzi-modal'));
    $('prezzi-modal').addEventListener('click', (e) => { if (e.target === $('prezzi-modal')) closeModal('prezzi-modal'); });
  }

  // Per gli altri file
  Object.assign(A, { eventiPrezzi });
  window.PVPrezzi = { daRivedere, apri };
})();
