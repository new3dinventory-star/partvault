/*
 * PartVault Studio — la seconda copia, su questo computer (v11.0.0)
 *
 * Solo nell'app desktop di un Titolare. In Documenti/PartVault ogni progetto ha la sua cartella con file 3D, foto,
 * allegati e scheda, più i dati di tutto l'archivio. Si aggiungono le novità e non si toglie mai niente: un
 * progetto eliminato, un file sostituito o tolto qui restano. I nomi li pulisce e li scrive copia.rs.
 */
window.PVCopiaPc = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const app = () => window.PVApp;
  const INDICE = 'copia_pc_v1';
  const OGNI = 6 * 36e5;
  const desktop = () => !!(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
  const chiama = (cmd, dati) => window.__TAURI__.core.invoke(cmd, dati);
  const attiva = () => desktop() && app().state.settings.copiaPc !== false && app().state.settings.ruolo !== 'collaboratore';
  const DOVE = [['attachments', 'File 3D'], ['photos', 'Foto'], ['assets', 'Allegati']];
  let lavoro = null;
  let passo = '';

  const pulito = (n) => String(n || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  const mini = (p) => p.toLowerCase();
  const base64 = (blob) => window.PVArchivioDrive.daBlob(blob);
  const leggiIndice = async () => { const r = await PartDB.getCache(INDICE); return Object.assign({ file: {}, cartelle: {}, schede: {}, stato: null }, r && r.value); };

  async function contenuto(ref) {
    const rec = await PartDB.getFile(ref.id);
    if (rec && rec.blob) return rec.blob;
    const s = app().state.settings;
    if (!ref.driveFileId || !DriveSync.isConfigured(s) || navigator.onLine === false) return null;
    return DriveSync.leggiFileDrive(s, ref.driveFileId);
  }

  async function copia() {
    const suDisco = new Map((await chiama('copia_elenco')).map((f) => [mini(f.p), f.b]));
    const ind = await leggiIndice();
    const cartelle = new Set([...suDisco.keys()].filter((p) => p.startsWith('progetti/')).map((p) => p.split('/')[1]));
    let scritti = 0;
    const esito = { quando: Date.now(), nuovi: 0, tutti: 0, mancano: 0, errore: '' };
    const scrivi = async (percorso, blob, sostituisci) => {
      const p = await chiama('copia_scrivi', { percorso, dati: await base64(blob), sostituisci });
      suDisco.set(mini(p), blob.size);
      return p;
    };
    const parti = (await PartDB.getAllParts(true)).filter((p) => p && !p.deleted);
    try {
      for (const [i, p] of parti.entries()) {
        passo = `${i + 1} di ${parti.length}: ${p.name || p.id}`;
        mostra();
        // La cartella resta quella anche se il progetto cambia nome
        let dir = ind.cartelle[p.id];
        if (!dir) dir = [...cartelle].find((c) => c === mini(p.id) || c.startsWith(mini(p.id) + ' ')) || pulito(`${p.id} ${p.name || ''}`).slice(0, 60).trim();
        ind.cartelle[p.id] = dir;
        for (const [campo, sotto] of DOVE) {
          for (const ref of p[campo] || []) {
            if (!ref || !ref.id) continue;
            esito.tutti++;
            if (ind.file[ref.id] && suDisco.has(mini(ind.file[ref.id]))) continue;
            const qui = ['Progetti', dir, sotto, pulito(ref.name) || ref.id].join('/');
            if (ref.size && suDisco.get(mini(qui)) === ref.size) { ind.file[ref.id] = qui; continue; } // reinstallata l'app, i file ci sono già
            const blob = await contenuto(ref).catch((err) => { window.PVRegistro.scrivi('Copia sul PC', err); return null; });
            if (!blob) { esito.mancano++; continue; }
            const prima = suDisco.size;
            ind.file[ref.id] = await scrivi(['Progetti', dir, sotto, ref.name || ref.id], blob, false);
            if (suDisco.size > prima) esito.nuovi++; // se era già lì, identico, il file resta uno
            if (++scritti % 20 === 0) await PartDB.setCache(INDICE, ind); // se si chiude l'app a metà si riparte da qui
          }
        }
        const scheda = JSON.stringify(p, null, 2);
        const segno = `${p.updatedAt}|${scheda.length}`;
        if (ind.schede[p.id] !== segno || !suDisco.has(mini(`Progetti/${dir}/scheda.json`))) {
          await scrivi(['Progetti', dir, 'scheda.json'], new Blob([scheda]), true);
          ind.schede[p.id] = segno;
        }
      }
      // Tutto l'archivio in un file che PartVault sa rileggere: quello di oggi e uno per mese
      const dati = new Blob([JSON.stringify(await app().datiPerCopia())]);
      await scrivi(['Dati', 'Archivio.json'], dati, true);
      await scrivi(['Dati', `Archivio ${new Date().toISOString().slice(0, 7)}.json`], dati, true);
      if (!suDisco.has('leggimi.txt')) {
        await scrivi(['LEGGIMI.txt'], new Blob(['Copia di PartVault Studio, aggiornata dall\'app su questo computer.\r\n\r\nProgetti: una cartella per progetto, con i file 3D, le foto, gli allegati e la scheda.\r\nDati: tutto l\'archivio in un file. Per rimetterlo in PartVault: Impostazioni, Copie di sicurezza, Aggiungi da un backup.\r\n\r\nPartVault qui aggiunge e non cancella mai: puoi copiare la cartella dove vuoi.\r\n']), true);
      }
    } catch (err) {
      esito.errore = String((err && err.message) || err);
      window.PVRegistro.scrivi('Copia sul PC', err);
    }
    ind.stato = esito;
    await PartDB.setCache(INDICE, ind);
    return esito;
  }
  function fai() {
    if (!lavoro) lavoro = copia().finally(() => { lavoro = null; passo = ''; mostra(); });
    return lavoro;
  }

  async function controlla() {
    if (!attiva() || lavoro || app().state.syncInFlight || !app().state.parts.length) return;
    const { stato } = await leggiIndice();
    if (stato && Date.now() - stato.quando < (stato.errore ? 36e5 : OGNI)) return;
    const e = await fai();
    if (!stato && !e.errore) app().toast(`I tuoi progetti ora sono anche su questo computer, in ${await chiama('copia_dove')}.`, 'success', { label: 'Apri', onClick: () => chiama('copia_apri').catch(() => { /* la cartella c'è comunque */ }) });
  }

  // ---------- Impostazioni ----------
  async function mostra() {
    if (!desktop() || !$('copia-pc')) return;
    const mia = app().state.settings.ruolo !== 'collaboratore';
    $('copia-pc').classList.toggle('hidden', !mia);
    if (!mia) return;
    $('copia-pc-attiva').checked = attiva();
    $('btn-copia-pc').disabled = !!lavoro;
    if (passo) { $('copia-pc-stato').textContent = passo; return; }
    const { stato: s } = await leggiIndice();
    if (passo) return;
    const dove = await chiama('copia_dove').catch(() => 'Documenti/PartVault');
    const quando = s && new Date(s.quando).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    $('copia-pc-stato').textContent = !s ? `Tutti i file e le schede, in ${dove}.`
      : s.errore ? `L'ultima copia si è fermata (${quando}): ${s.errore}.`
        : `${s.tutti - s.mancano} file in ${dove}, aggiornati il ${quando}.${s.mancano ? ` ${s.mancano === 1 ? 'Un file non è' : `${s.mancano} file non sono`} raggiungibili adesso: si riprova da solo.` : ''}`;
  }
  function avvia() {
    if (!desktop()) return;
    const pronta = () => {
      if (!window.PVApp) { setTimeout(pronta, 80); return; }
      $('copia-pc-attiva').addEventListener('change', async (e) => { await app().salvaImpostazione('copiaPc', e.target.checked); mostra(); });
      $('btn-copia-pc').addEventListener('click', async () => {
        const e = await fai();
        if (e.errore) app().toast(`La copia si è fermata: ${e.errore}`, 'error');
        else app().toast(e.nuovi ? `Copia aggiornata: ${e.nuovi === 1 ? '1 file nuovo' : `${e.nuovi} file nuovi`}.` : 'La copia è già aggiornata.', 'success');
      });
      $('btn-copia-pc-apri').addEventListener('click', () => chiama('copia_apri').catch((err) => app().toast(String(err), 'error')));
      new MutationObserver(() => { if (!$('copie-box').closest('[data-settings-panel]').classList.contains('hidden')) mostra(); })
        .observe($('copie-box').closest('[data-settings-panel]'), { attributes: true, attributeFilter: ['class'] });
      mostra();
      setTimeout(controlla, 3 * 60000);
      setInterval(controlla, 20 * 60000);
    };
    pronta();
  }
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', avvia); else avvia();

  return { fai, controlla, stato: async () => (await leggiIndice()).stato };
})();
