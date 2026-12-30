/*
 * PartVault Studio — registro dei problemi (v9.8.0)
 * Tiene su questo dispositivo gli ultimi problemi di salvataggio, sincronizzazione e stampante, anche quelli
 * che non meritano un avviso a schermo. Si legge e si copia da Impostazioni → Accesso, team e backup.
 * Non esce mai da qui da solo, e chiavi e password vengono coperte prima di scriverle.
 */
window.PVRegistro = (() => {
  'use strict';
  const CHIAVE = 'pv_registro_v1';
  const QUANTI = 120;
  let voci = null;
  let daSalvare = 0;

  const pulisci = (t) => String(t)
    .replace(/pvd1\.[a-f0-9]{12}\.[a-f0-9]+/gi, 'pvd1.•••')
    .replace(/PVTEAM-1-[\w-]+/g, 'PVTEAM-1-•••')
    .replace(/AIza[\w-]{20,}/g, 'AIza•••')
    .replace(/\b[a-f0-9]{40,}\b/gi, '•••')
    .replace(/(secret|password|authKey|access_?code|token|key)(["']?\s*[:=]\s*["']?)[^\s"',&}]+/gi, '$1$2•••')
    .replace(/(script\.google\.com\/macros\/s\/)[\w-]+/g, '$1•••');

  function leggi() {
    if (voci) return voci;
    try { voci = JSON.parse(localStorage.getItem(CHIAVE) || '[]'); } catch { voci = []; }
    if (!Array.isArray(voci)) voci = [];
    return voci;
  }
  function salva() {
    daSalvare = 0;
    try { localStorage.setItem(CHIAVE, JSON.stringify(voci)); } catch { voci = voci.slice(-30); /* spazio finito: restano le ultime, in memoria */ }
  }

  // dove: in parole semplici ("Sincronizzazione"); err: l'errore o un testo
  function scrivi(dove, err) {
    try {
      const testo = pulisci(err && err.message ? (err.name && err.name !== 'Error' ? err.name + ': ' : '') + err.message : err === undefined ? '' : typeof err === 'object' ? JSON.stringify(err) : err).slice(0, 300);
      const l = leggi();
      const ultima = l[l.length - 1];
      if (ultima && ultima.dove === dove && ultima.testo === testo) { ultima.volte = (ultima.volte || 1) + 1; ultima.at = Date.now(); } else l.push({ at: Date.now(), dove, testo });
      if (l.length > QUANTI) l.splice(0, l.length - QUANTI);
      if (!daSalvare) daSalvare = setTimeout(salva, 400);
    } catch { /* il registro non deve mai fermare l'app */ }
  }

  // Tutto quello che il codice già segnala in console finisce anche qui
  for (const livello of ['warn', 'error']) {
    const originale = console[livello].bind(console);
    console[livello] = (...a) => {
      originale(...a);
      const err = a.find((x) => x instanceof Error);
      const testo = a.filter((x) => x !== err).map((x) => (typeof x === 'string' ? x : '')).join(' ').trim();
      const tag = /^\[([^\]]+)\]\s*/.exec(testo);
      const resto = tag ? testo.slice(tag[0].length) : testo;
      scrivi(tag ? tag[1] : 'App', [resto, err && err.message].filter(Boolean).join(' '));
    };
  }
  window.addEventListener('error', (e) => { if (e.error) scrivi('Errore imprevisto', e.error); });
  window.addEventListener('unhandledrejection', (e) => scrivi('Errore imprevisto', e.reason));
  window.addEventListener('pagehide', () => { if (daSalvare) { clearTimeout(daSalvare); salva(); } });

  const quando = (t) => new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const righe = () => leggi().slice().reverse().map((v) => `${quando(v.at)}  ${v.dove}: ${v.testo}${v.volte > 1 ? ` (${v.volte} volte)` : ''}`);

  function mostra() {
    const box = document.getElementById('registro-lista');
    if (!box) return;
    const l = righe();
    document.getElementById('registro-conta').textContent = l.length ? `(${l.length})` : '';
    document.getElementById('registro-vuoto').classList.toggle('hidden', l.length > 0);
    box.classList.toggle('hidden', !l.length);
    box.textContent = l.join('\n');
    document.querySelectorAll('#btn-registro-copia, #btn-registro-svuota').forEach((b) => { b.disabled = !l.length; });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('registro');
    if (!el) return;
    el.addEventListener('toggle', () => { if (el.open) mostra(); });
    document.getElementById('btn-registro-copia').addEventListener('click', async () => {
      const app = document.querySelector('script[src^="app.js?v="]');
      const testa = `PartVault ${app ? app.src.split('v=').pop() : ''} · ${navigator.userAgent}`;
      try { await navigator.clipboard.writeText([testa, ...righe()].join('\n')); window.PVApp.toast('Registro copiato.', 'success'); } catch { window.PVApp.toast('Il browser non permette di copiare: seleziona il testo a mano.', 'error'); }
    });
    document.getElementById('btn-registro-svuota').addEventListener('click', () => { voci = []; salva(); mostra(); });
  });

  return { scrivi, elenco: () => leggi().slice(), mostra };
})();
