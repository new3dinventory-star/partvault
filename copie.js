// PartVault Studio: copie automatiche dell'archivio, una a settimana.
// Dentro ci sono i dati (schede, ordini, bobine, stampanti, Kit, impostazioni). Foto e file 3D sono
// già su Drive uno per uno: la copia ne tiene il riferimento, così pesa poco e parte da sola.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const app = () => window.PVApp;
  const INDICE = 'pv_copie_v1';
  const OGNI = 7 * 864e5;
  const QUI = 5;        // copie tenute su questo dispositivo
  const SU_DRIVE = 10;  // copie tenute su Drive
  let inCorso = false;
  let suDrive = null;   // ultimo elenco letto; false = non raggiungibile, null = da leggere

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const conDrive = () => DriveSync.isConfigured(app().state.settings);
  const attive = () => app().state.settings.copieAutomatiche !== false;
  const nomeFile = (t, schede) => `PartVault_Copia_${new Date(t).toISOString().slice(0, 16).replace(/[T:]/g, '-')}_${schede}-schede.json`;
  // PartVault_Copia_2026-12-25-10-30_45-schede.json
  function leggiNome(n) {
    const m = /^PartVault_Copia_(\d{4}-\d\d-\d\d)-(\d\d)-(\d\d)_(\d+)-schede\.json$/.exec(n || '');
    return m ? { t: Date.parse(`${m[1]}T${m[2]}:${m[3]}:00Z`), schede: Number(m[4]) } : null;
  }

  async function indice() {
    const r = await PartDB.getCache(INDICE);
    return r && Array.isArray(r.value) ? r.value : [];
  }

  // Cosa contiene l'archivio adesso, in breve: se non è cambiato niente non serve un'altra copia
  function impronta(d) {
    const ultimo = (l) => (l || []).reduce((a, x) => (x && x.updatedAt > a ? x.updatedAt : a), '');
    return [d.parts.length, ultimo(d.parts), (d.filaments || []).length, ultimo(d.filaments), (d.printQueue || []).length, ultimo(d.printQueue), (d.kitTemplates || []).length, d.taxonomy ? JSON.stringify(d.taxonomy).length : 0].join('|');
  }

  /** @param forzata copia chiesta a mano: si fa anche se non è cambiato niente */
  async function crea({ forzata = false } = {}) {
    if (inCorso) return null;
    inCorso = true;
    try {
      const dati = await app().datiPerCopia();
      const schede = dati.parts.filter((p) => !p.deleted).length;
      if (!schede && !(dati.filaments || []).length && !(dati.printQueue || []).length) return null; // archivio vuoto
      const t = Date.now();
      const nome = nomeFile(t, schede);
      const testo = JSON.stringify(dati);
      const lista = await indice();
      const segno = impronta(dati);
      const prima = lista[0]; // l'ultima copia fatta da questo dispositivo
      const esito = { qui: false, drive: false, errore: '' };

      if (forzata || !lista.length || lista[0].segno !== segno) {
        const chiave = 'pv_copia_' + t;
        if (await PartDB.setCache(chiave, testo)) {
          lista.unshift({ t, nome, chiave, segno, schede, peso: testo.length });
          for (const v of lista.splice(QUI)) await PartDB.deleteCache(v.chiave);
          await PartDB.setCache(INDICE, lista);
          esito.qui = true;
        }
      }
      if (conDrive() && navigator.onLine !== false) {
        try {
          const l = await DriveSync.elencaCopie(app().state.settings);
          if (l === null) esito.errore = 'script';
          else {
            const recente = l.length && leggiNome(l[0].name);
            // Una a settimana in tutto, anche con più dispositivi
            const giaSu = prima && prima.segno === segno && l.some((f) => f.name === prima.nome);
            if (forzata || (!giaSu && (!recente || t - recente.t >= OGNI - 6 * 36e5))) {
              await DriveSync.salvaCopia(app().state.settings, nome, testo);
              esito.drive = true;
              if (l.length + 1 > SU_DRIVE) await DriveSync.eliminaCopie(app().state.settings, l.slice(SU_DRIVE - 1)).catch((err) => window.PVRegistro.scrivi('Copie automatiche', err));
            }
          }
          suDrive = null;
        } catch (e) { esito.errore = String((e && e.message) || e); }
      }
      return esito;
    } finally { inCorso = false; }
  }

  // Parte da sola quando l'app è ferma e sbloccata
  async function controlla() {
    if (!attive() || inCorso || document.visibilityState !== 'visible') return;
    if (!$('lock-screen').classList.contains('hidden') || app().state.syncInFlight) return;
    const ultima = Number(app().state.settings.ultimaCopiaAuto) || 0;
    if (Date.now() - ultima < OGNI) return;
    const e = await crea();
    if (!e) return;
    // Drive non raggiungibile: la copia locale c'è, su Drive si riprova domani
    await app().salvaImpostazione('ultimaCopiaAuto', e.errore && e.errore !== 'script' ? Date.now() - OGNI + 864e5 : Date.now());
    if (!$('copie-lista')) return;
    disegna();
  }

  // ---------- Impostazioni ----------
  const quando = (t) => new Date(t).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) + new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }).replace(/^/, ', ');

  async function tutte() {
    const mappa = new Map();
    for (const c of await indice()) mappa.set(c.nome, { nome: c.nome, t: c.t, schede: c.schede, qui: c.chiave });
    for (const f of suDrive || []) {
      const n = leggiNome(f.name);
      if (!n) continue;
      const c = mappa.get(f.name) || { nome: f.name, t: n.t, schede: n.schede };
      c.drive = f.fileId;
      mappa.set(f.name, c);
    }
    return [...mappa.values()].sort((a, b) => b.t - a.t);
  }

  async function disegna() {
    const box = $('copie-lista');
    if (!box) return;
    $('copie-attive').checked = attive();
    $('copie-dove').textContent = conDrive()
      ? suDrive === false ? 'Drive non è raggiungibile adesso: vedi solo le copie di questo dispositivo.'
      : 'Una a settimana, qui e nella cartella "Copie di sicurezza" su Drive.'
      : 'Una a settimana, su questo dispositivo. Collegando Drive finiscono anche lì.';
    const lista = await tutte();
    box.replaceChildren(...lista.map((c) => {
      const li = document.createElement('li');
      li.className = 'copia';
      li.innerHTML = `<span><strong>${esc(quando(c.t))}</strong><small>${c.schede} ${c.schede === 1 ? 'scheda' : 'schede'}, ${c.qui && c.drive ? 'qui e su Drive' : c.drive ? 'su Drive' : 'solo qui'}</small></span>`;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm';
      b.textContent = 'Usa';
      b.setAttribute('aria-label', `Usa la copia di ${quando(c.t)}`);
      b.addEventListener('click', () => app().openMenu(b, [
        { label: 'Torna a questa copia', hint: 'Sostituisce l\'archivio di adesso, dopo averne salvato una copia', run: () => usa(c, 'replace') },
        { label: 'Recupera solo quello che manca', hint: 'Rimette ciò che è stato eliminato, senza toccare il resto', run: () => usa(c, 'recupera') },
        { label: 'Scarica il file', run: () => scarica(c) }
      ]));
      li.appendChild(b);
      return li;
    }));
    $('copie-vuote').classList.toggle('hidden', lista.length > 0);
  }

  async function apri() {
    await disegna();
    if (!conDrive() || suDrive !== null) return;
    try { suDrive = (await DriveSync.elencaCopie(app().state.settings)) || []; } catch { suDrive = false; }
    await disegna();
    if (suDrive === false) suDrive = null;
  }

  async function testo(c) {
    if (c.qui) {
      const r = await PartDB.getCache(c.qui);
      if (r && r.value) return r.value;
    }
    if (!c.drive) throw new Error('La copia non c\'è più su questo dispositivo.');
    return (await DriveSync.leggiFileDrive(app().state.settings, c.drive)).text();
  }
  async function usa(c, modo) {
    try {
      const t = await testo(c);
      await app().importaCopia(new File([t], c.nome, { type: 'application/json' }), modo);
    } catch (e) { app().toast('Copia non leggibile: ' + ((e && e.message) || e), 'error'); }
  }
  async function scarica(c) {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([await testo(c)], { type: 'application/json' }));
      a.download = c.nome;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { app().toast('Copia non leggibile: ' + ((e && e.message) || e), 'error'); }
  }

  function avvia() {
    $('copie-attive').addEventListener('change', async (e) => { await app().salvaImpostazione('copieAutomatiche', e.target.checked); });
    $('btn-copia-ora').addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      try {
        const e = await crea({ forzata: true });
        if (!e) app().toast('L\'archivio è vuoto: non c\'è niente da copiare.', 'info');
        else {
          await app().salvaImpostazione('ultimaCopiaAuto', Date.now());
          if (e.drive) app().toast('Copia salvata, qui e su Drive.', 'success');
          else if (e.errore === 'script') app().toast('Copia salvata qui. Per averla anche su Drive serve lo script Google aggiornato.', 'info');
          else if (e.errore) app().toast('Copia salvata qui. Drive non ha risposto: riprova più tardi.', 'info');
          else app().toast('Copia salvata su questo dispositivo.', 'success');
        }
        await apri();
      } finally { b.disabled = false; }
    });
    const pannello = $('copie-box').closest('[data-settings-panel]');
    let visto = false;
    new MutationObserver(() => {
      const ora = !pannello.classList.contains('hidden') && app().state.activeView === 'settings';
      if (ora && !visto) apri();
      visto = ora;
    }).observe(document.getElementById('view-settings'), { attributes: true, attributeFilter: ['class'], subtree: true });
    setTimeout(controlla, 45000);
    setInterval(controlla, 30 * 60000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(controlla, 20000); });
  }
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', avvia); else avvia();

  window.PVCopie = { crea, controlla, tutte, usa, apri };
})();
