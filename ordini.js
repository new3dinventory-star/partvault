/*
 * PartVault Studio — ordini, coda di stampa, piatti, stampe fallite, storico e Kit.
 * Una parte di quello che fino alla 9.7 stava tutto in app.js. Come si parlano i file: vedi base.js.
 */
(() => {
  'use strict';
  const A = window.PVInterno;
  const OR = window.PVOrdini;
  const {
    $, state, aBlocchi, checkPartFitsPrinter, chiudiModulo, closeModal, computeQuoteTotals, escapeHtml, findFilamentById, findPrinterById, formatMoney,
    formatPrinterBed, formatPrintTime, getActiveFilaments, getActivePrinters, getActiveQueueJobs, getCoverPhotoRef, getDefaultPrinter,
    getFilamentSpoolMetrics, getPartMaterial, getPhotoUrl, getPrinterMaintenanceInfo, leggiCampi, normalizeFilamentAvailability, openModal,
    openPartSummaryModal, parseDimensionsString, playWorkshopBeep, PZ, randomFileId, refreshPrinterPickerOptions, renderBedFitBadge,
    renderFilamentAvailabilityAlert, saveKitTemplatesToStorage, savePrintersToStorage, savePrintQueueToStorage, segnaModulo, showConfirm,
    showToast, unaVolta
  } = A;

  // ---------- VIEW 1A: REGISTRO ORDINI & CODA DI STAMPA (JOB QUEUE) ----------
  function jobStatusBadgeClass(status) {
    if (status === 'In stampa') return 'qbadge qbadge-printing';
    if (status === 'Pronto') return 'qbadge qbadge-ready';
    if (status === 'Completato') return 'qbadge qbadge-done';
    return 'qbadge qbadge-queued';
  }

  function getJobEstimatedMinutes(job) {
    if (job && job.fromStock) return 0;
    return pianoOrdine(job).minuti;
  }

  // L'ordine diviso in piatti, con quelli già fatti
  function pianoOrdine(job) {
    const part = state.parts.find((p) => p.id === job.partId) || { printTimeMinutes: job.unitMinutes };
    return PZ.piano(part, job.qty, job.platesDone);
  }
  // Cambiando stato, i piatti fatti seguono: pronto = tutti, di nuovo in stampa = manca l'ultimo, di nuovo in coda = da capo
  function allineaPiatti(job, prima, ora) {
    const pn = pianoOrdine(job);
    const finito = (s) => s === 'Pronto' || s === 'Completato';
    if (!pn.contati) { delete job.platesDone; return; }
    if (finito(ora)) job.platesDone = pn.piatti;
    else if (finito(prima)) job.platesDone = ora === 'In stampa' ? pn.piatti - 1 : 0;
  }

  const nomePezzo = (job) => {
    const p = state.parts.find((x) => x.id === job.partId);
    return (p && p.name) || job.partName || job.partId || 'Pezzo';
  };

  function normalizeJobPriority(p) {
    const v = String(p || 'normale').toLowerCase().trim();
    if (v === 'urgente' || v === 'urgent') return 'urgente';
    if (v === 'alta' || v === 'high') return 'alta';
    return 'normale';
  }

  function parseDueDateDaysDiff(dueStr) {
    if (!dueStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dueStr))) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const parts = String(dueStr).split('-').map(Number);
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function formatJobDueMeta(dueStr, status) {
    if (!dueStr) return null;
    const diff = parseDueDateDaysDiff(dueStr);
    if (diff === null) return null;
    const isClosed = status === 'Completato';
    const [y, m, d] = String(dueStr).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const shortDt = dt.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
    if (isClosed) return { text: shortDt, cls: 'due-muted', urgent: false, diff };
    if (diff < 0) return { text: diff === -1 ? 'Scaduto ieri' : `Scaduto da ${Math.abs(diff)} giorni`, cls: 'due-overdue', urgent: true, diff };
    if (diff === 0) return { text: 'Oggi', cls: 'due-today', urgent: true, diff };
    if (diff === 1) return { text: 'Domani', cls: 'due-soon', urgent: false, diff };
    if (diff <= 3) return { text: shortDt, cls: 'due-soon', urgent: false, diff };
    return { text: shortDt, cls: 'due-ok', urgent: false, diff };
  }

  function getJobWeightGrams(job) {
    if (job && job.fromStock) return 0;
    const part = state.parts.find((p) => p.id === job.partId);
    const unitW = part && part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    return Math.round(unitW * qty * 10) / 10;
  }

  function computeJobsTotalValueEuro(jobsList) {
    const seenBundles = new Set();
    let total = 0;
    for (const j of jobsList) {
      if (j.bundleId && j.bundlePrice !== undefined && j.bundlePrice !== '' && !isNaN(Number(j.bundlePrice))) {
        if (!seenBundles.has(j.bundleId)) {
          seenBundles.add(j.bundleId);
          total += Number(j.bundlePrice);
        }
      } else {
        total += getJobValueEuro(j);
      }
    }
    return Number(total.toFixed(2));
  }

  function getJobValueEuro(job) {
    const part = state.parts.find((p) => p.id === job.partId);
    const unitP = (job.unitPrice !== undefined && job.unitPrice !== '' && !isNaN(Number(job.unitPrice)))
      ? Number(job.unitPrice)
      : (part && part.price !== '' && part.price !== null && !isNaN(Number(part.price)) ? Number(part.price) : 0);
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    return Number((unitP * qty).toFixed(2));
  }

  function formatGramsShort(g) {
    if (!g || g <= 0) return '';
    return g >= 1000 ? `${(g / 1000).toLocaleString('it-IT', { maximumFractionDigits: 2 })} kg` : `${Math.round(g)} g`;
  }

  // Ripristinato dalla v9.3.14 (andato perso nel redesign 9.3.15: "Avvia stampa" andava in errore)
  async function runPrePrintCheck(job) {
    const warnings = [];
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    const part = job.partId ? (state.parts.find((p) => p.id === job.partId) || await PartDB.getPart(job.partId).catch(() => null)) : null;

    // 1) Controllo grammi residui sulla bobina assegnata
    const filId = job.filamentId || (part && part.filamentId) || '';
    const unitWeight = part && part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
    const neededG = Math.round(qty * unitWeight * 10) / 10;
    if (filId) {
      const fil = findFilamentById(filId) || (state.filaments || []).find((x) => x && x.id === filId) || null;
      if (fil) {
        const gm = A.getFilamentGroupMetrics(fil);
        const nSp = gm.count > 1 ? ` su ${gm.count} bobine` : '';
        if (gm.remaining <= 0) {
          warnings.push(`• ${gm.nome}: finito, nessuna bobina con filamento residuo.`);
        } else if (neededG > 0 && gm.remaining < neededG) {
          warnings.push(`• ${gm.nome} non basta: servono ~${neededG} g (${qty}×${unitWeight} g), restano ${Math.round(gm.remaining)} g${nSp}.`);
        }
      }
    }

    // 2) Controllo ingombro del ricambio sul piatto della stampante assegnata
    const prnId = job.printerId || (part && part.printerId) || '';
    const pr = prnId ? findPrinterById(prnId) : null;
    const dims = part && part.dimensions ? parseDimensionsString(part.dimensions) : null;
    if (pr && dims) {
      const chk = checkPartFitsPrinter(dims, pr);
      if (chk && !chk.fits) {
        const partTxt = dims.z > 0 ? `${dims.x}×${dims.y}×${dims.z} mm` : `${dims.x}×${dims.y} mm`;
        warnings.push(`• Fuori piatto su ${pr.name}: il pezzo (${partTxt}) supera il volume di stampa (${formatPrinterBed(pr, true)}).`);
      }
    }
    return warnings;
  }

  // Sposta la giacenza di un ricambio (chiusura di un ordine, o il suo contrario).
  async function spostaStock(partId, delta, dati) {
    const part = partId ? await PartDB.getPart(partId) : null;
    if (!part || part.deleted || !delta) return 0;
    const r = A.muoviStock(part, delta, dati);
    await PartDB.savePart(part);
    return (Number(r.dopo) || 0) - (Number(r.prima) || 0);
  }
  // Ogni chiusura di un ordine ha un numero: la stessa chiusura fatta su due dispositivi è una riga sola
  const movOrdine = (job, storno) => ({ i: `o:${job.id}:${job.giro || 1}${storno ? ':x' : ''}`, w: (storno ? 'Annullato: ' : '') + A.nomeOrdine(job) });

  // Toglie grammi a un filamento: prima dalla bobina "in uso", poi dalle successive.
  function scalaBobine(filId, grammi, dati) {
    const righe = [];
    const note = [];
    const order = filId && grammi > 0 ? A.resolveConsumptionOrder(filId) : [];
    let left = grammi;
    for (let i = 0; i < order.length && left > 0; i++) {
      const fil = order[i];
      const sp = getFilamentSpoolMetrics(fil);
      const take = i === order.length - 1 ? left : Math.min(left, sp.remaining);
      if (take <= 0) continue;
      const wasInUse = !!fil.inUse;
      const nextRem = A.muoviGrammi(fil, -Math.min(take, sp.remaining), dati).dopo;
      fil.initialGrams = sp.initial;
      fil.lowThresholdGrams = sp.threshold;
      if (nextRem <= 0) {
        fil.availability = 'Esaurito';
        fil.inUse = false;
      } else if (nextRem <= sp.threshold && normalizeFilamentAvailability(fil.availability) === 'Disponibile') {
        fil.availability = 'In esaurimento';
      }
      const realTake = Math.round((sp.remaining - nextRem) * 10) / 10;
      righe.push({ id: fil.id, g: realTake, wasInUse });
      note.push(`Bobina ${fil.code}: -${realTake} g (residui ${nextRem} g${nextRem <= 0 ? ' -> FINITA' : ''})`);
      left = Math.round((left - take) * 10) / 10;
    }
    return { trovate: order.length > 0, righe, note };
  }
  function ridaiBobine(righe, dati) {
    for (const d of righe || []) {
      const fil = (state.filaments || []).find((x) => x && x.id === d.id);
      if (!fil) continue;
      const sp = getFilamentSpoolMetrics(fil);
      A.muoviGrammi(fil, Number(d.g) || 0, dati);
      if (fil.remainingGrams > sp.threshold) fil.availability = 'Disponibile';
      else if (fil.remainingGrams > 0) fil.availability = 'In esaurimento';
      if (d.wasInUse) fil.inUse = true;
    }
  }

  // ---------- Stampe fallite (v9.6) ----------
  function testoFallite(partId) {
    const r = PZ.riepilogo(state.printQueue.filter((j) => j && j.partId === partId), pianoOrdine);
    if (!r.fallite) return '';
    const perche = r.motivi[0][0].toLowerCase();
    return `${r.fallite} su ${r.stampe} · ${formatGramsShort(r.grammi) || '0 g'} buttati${r.euro > 0 ? `, ${formatMoney(r.euro)}` : ''} · ${r.motivi.length > 1 ? 'soprattutto: ' : ''}${perche}`;
  }

  // Quello che è andato storto l'ultima volta con questo ricambio, da ricordare all'avvio
  function promemoriaFallita(partId) {
    const jobs = state.printQueue.filter((j) => j && j.partId === partId && !j.eliminato);
    const ultima = jobs.flatMap((j) => PZ.scarti(j)).sort((a, b) => b.t - a.t)[0];
    if (!ultima) return '';
    if (ultima.n) return `L'ultima volta è fallita (${String(ultima.w || 'altro').toLowerCase()}). Da cambiare: ${ultima.n}`;
    const riuscitaDopo = jobs.some((j) => (j.status === 'Pronto' || j.status === 'Completato') && (Date.parse(j.completedAt || j.updatedAt || 0) || 0) > ultima.t);
    return riuscitaDopo ? '' : `L'ultima volta è fallita: ${String(ultima.w || 'altro').toLowerCase()}.`;
  }

  // Quanto si butta fermandosi a una certa percentuale del piatto attuale
  function datiFallita(jobId, pct) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return null;
    const part = state.parts.find((p) => p.id === job.partId) || null;
    const pn = pianoOrdine(job);
    const finito = job.status === 'Pronto';
    const i = finito && pn.contati ? pn.piatti - 1 : Math.min(pn.fatti, pn.piatti - 1);
    const pezzi = pn.pezzi[i];
    const filId = job.filamentId || (part && part.filamentId) || '';
    const fil = findFilamentById(filId);
    const peso = part && !isNaN(Number(part.weight)) ? Number(part.weight) || 0 : 0;
    return {
      job, part, piano: pn, indice: i, pezzi, filId, fil,
      grammi: Math.round(peso * pezzi * pct / 10) / 10,
      minuti: Math.round((pn.durate[i] || 0) * pct / 100)
    };
  }

  async function registraFallita(jobId, dati) {
    const d = datiFallita(jobId, dati.pct);
    if (!d) return false;
    const { job } = d;
    const pr = findPrinterById(job.printerId || (d.part && d.part.printerId) || '');
    const kg = d.fil && Number(d.fil.pricePerKg) > 0 ? Number(d.fil.pricePerKg) : (state.settings.defaultFilamentRate ?? 22);
    const grammi = Math.max(0, Math.round((Number(dati.g) || 0) * 10) / 10);
    const prima = { status: job.status, startedAt: job.startedAt, platesDone: job.platesDone };
    const s = {
      i: randomFileId('sc'), t: Date.now(), p: dati.pct, g: grammi, m: d.minuti,
      e: PZ.costoScarto(grammi, d.minuti, { kg, watt: pr ? pr.watts : (state.settings.defaultPrinterWatts ?? 150), kwh: state.settings.defaultEnergyRate ?? 0.30 }),
      w: dati.w, n: String(dati.n || '').trim(), o: A.firmaMovimento(), z: d.pezzi, prn: pr ? pr.id : ''
    };
    const movim = (storno) => ({ i: `f:${s.i}${storno ? ':x' : ''}`, w: `${storno ? 'Annullata: s' : 'S'}tampa fallita, ${A.nomeOrdine(job)}` });
    const tolto = scalaBobine(d.filId, grammi, movim());
    if (tolto.righe.length) { s.fil = tolto.righe; await A.saveFilamentsToStorage(false); }
    if (pr && s.m > 0) {
      pr.totalPrintMinutes = (Number(pr.totalPrintMinutes) || 0) + s.m;
      pr.updatedAt = new Date().toISOString();
      await savePrintersToStorage(false);
    }
    job.scarti = (Array.isArray(job.scarti) ? job.scarti : []).concat(s);
    const nuovo = dati.ristampa ? 'In stampa' : 'In coda';
    if (job.status === 'Pronto') allineaPiatti(job, 'Pronto', 'In stampa');
    job.status = nuovo;
    job.updatedAt = new Date().toISOString();
    if (nuovo === 'In stampa') job.startedAt = job.updatedAt;
    await savePrintQueueToStorage(true);
    A.renderQueueView();
    A.updateNavCounts();
    playWorkshopBeep('warn');
    showToast(`Stampa fallita segnata: ${grammi > 0 && tolto.righe.length ? `${formatGramsShort(grammi)} tolti dalla bobina, ` : ''}ordine ${nuovo === 'In stampa' ? 'di nuovo in stampa' : 'in coda'}.`, 'info', {
      label: 'Annulla',
      onClick: async () => {
        const j = state.printQueue.find((x) => x.id === jobId);
        const voce = j && (j.scarti || []).find((x) => x.i === s.i);
        if (!voce || voce.x) return;
        voce.x = 1; // resta scritta come annullata, così la sync non la riporta da un altro dispositivo
        if (voce.fil) { ridaiBobine(voce.fil, movim(true)); await A.saveFilamentsToStorage(false); }
        const p = findPrinterById(voce.prn);
        if (p && voce.m > 0) {
          p.totalPrintMinutes = Math.max(0, (Number(p.totalPrintMinutes) || 0) - voce.m);
          p.updatedAt = new Date().toISOString();
          await savePrintersToStorage(false);
        }
        Object.assign(j, prima, { updatedAt: new Date().toISOString() });
        await savePrintQueueToStorage(true);
        A.renderQueueView();
        A.updateNavCounts();
        showToast('Stampa fallita annullata.', 'info');
      }
    });
    return true;
  }

  // ---------- Un piatto alla volta (v9.6) ----------
  async function piattoFinito(jobId, opts = {}) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return;
    const pn = pianoOrdine(job);
    if (!pn.contati || pn.attuale >= pn.piatti) { await updateJobStatus(jobId, 'Pronto', opts); return; }
    const prima = { platesDone: job.platesDone, startedAt: job.startedAt };
    job.platesDone = pn.fatti + 1;
    job.updatedAt = new Date().toISOString();
    job.startedAt = job.updatedAt;
    await savePrintQueueToStorage(true);
    A.renderQueueView();
    playWorkshopBeep('ok');
    const poi = pn.durate[pn.fatti + 1];
    showToast(`Piatto ${pn.attuale} di ${pn.piatti} finito. Ora il ${pn.attuale + 1}${poi ? `: circa ${formatPrintTime(Math.round(poi))}` : ''}.`, 'success', {
      label: 'Annulla',
      onClick: async () => {
        const j = state.printQueue.find((x) => x.id === jobId);
        if (!j || j.status !== 'In stampa') return;
        Object.assign(j, prima, { updatedAt: new Date().toISOString() });
        await savePrintQueueToStorage(true);
        A.renderQueueView();
      }
    });
  }

  const apriFallita = (jobId, pct) => window.PVMagazzino.apriFallita(jobId, pct);

  // Riaprire un ordine chiuso riporta indietro la giacenza che la chiusura aveva mosso: senza questo,
  // richiuderlo la contava due volte. Restituisce i dati della chiusura, per l'eventuale "Annulla".
  async function annullaMovimentoStock(job) {
    if (!job) return null;
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    const esito = String(job.closedResolution || '');
    const m = /^\+(\d+) in Stock$/.exec(esito);
    const mosso = Number.isFinite(job.stockDelta) ? job.stockDelta : m ? Number(m[1]) : /^Prelevato da stock/.test(esito) ? -qty : 0;
    const chiusura = { stockDelta: mosso, closedResolution: job.closedResolution, completedAt: job.completedAt };
    if (mosso) await spostaStock(job.partId, -mosso, movOrdine(job, true));
    delete job.stockDelta;
    delete job.closedResolution;
    delete job.completedAt;
    if (mosso) await A.reloadData();
    return chiusura;
  }

  async function updateJobStatus(jobId, newStatus, opts = {}) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return;
    const prevStatus = job.status;
    if (prevStatus === newStatus) return;

    // Controllo Pre-Stampa automatico prima di avviare "In stampa"
    if (newStatus === 'In stampa' && !(opts && opts.skipPreCheck)) {
      const warnings = await runPrePrintCheck(job);
      if (warnings.length > 0) {
        playWorkshopBeep('warn');
        const proceed = await showConfirm({
          title: 'Controllo pre-stampa',
          message: `Rilevati avvisi prima di avviare "${job.partName || job.partId}":\n\n${warnings.join('\n')}\n\nVuoi passare comunque a "In stampa"?`,
          okText: 'Avvia comunque',
          danger: true
        });
        if (!proceed) return;
      }
    }

    const chiusura = prevStatus === 'Completato' ? await annullaMovimentoStock(job) : null;
    if (newStatus === 'Completato' && opts.chiusura) {
      Object.assign(job, opts.chiusura);
      if (opts.chiusura.stockDelta) {
        job.giro = (job.giro || 1) + 1;
        await spostaStock(job.partId, opts.chiusura.stockDelta, movOrdine(job));
        await A.reloadData();
      }
    }
    const piattiPrima = job.platesDone;
    if (opts.piatti !== undefined) job.platesDone = opts.piatti || undefined;
    else allineaPiatti(job, prevStatus, newStatus);
    job.status = newStatus;
    job.updatedAt = new Date().toISOString();
    if (newStatus === 'In stampa') job.startedAt = job.updatedAt; // la Dashboard stima da qui l'avanzamento
    if (opts.zitto) return;
    await savePrintQueueToStorage(true);
    A.renderQueueView();
    A.updateNavCounts();
    playWorkshopBeep('ok');
    if (newStatus === 'Pronto' && prevStatus === 'In stampa' && window.PVMotion) window.PVMotion.festa();
    if (opts && opts.skipUndo) {
      showToast(`${nomePezzo(job)}: di nuovo ${newStatus.toLowerCase()}.`, 'info');
    } else {
      const ricorda = newStatus === 'In stampa' && prevStatus === 'In coda' ? promemoriaFallita(job.partId) : '';
      showToast(`${nomePezzo(job)}: ${newStatus.toLowerCase()}.${ricorda ? ' ' + ricorda : ''}`, ricorda ? 'info' : 'success', {
        label: 'Annulla',
        onClick: () => updateJobStatus(jobId, prevStatus, { skipUndo: true, skipPreCheck: true, chiusura, piatti: piattiPrima || 0 })
      });
    }
  }

  // `zitto`: la chiamata fa parte di una consegna più grande, che avvisa e ridisegna una volta sola.
  // Restituisce la funzione che la annulla.
  async function completeJobOrder(jobId, incrementStock, { zitto = false } = {}) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job || job.status === 'Completato') return null;
    const prevStatus = job.status;
    const prevHadFil = !!job.filamentDeductedGrams;
    const prevHadPrn = !!job.printerMinutesLogged;
    const nome = nomePezzo(job);
    const qty = Math.max(1, parseInt(job.qty || 1, 10) || 1);
    const now = new Date().toISOString();
    const part = job.partId ? await PartDB.getPart(job.partId) : null;
    // v9.3.22: componente di un Kit preso "Da stock": cala la giacenza, non il filamento
    const fromStock = !!job.fromStock;
    let stockDelta = 0;
    job.giro = (job.giro || 0) + 1;

    if ((incrementStock || fromStock) && part) {
      const curStock = parseInt(part.stock || 0, 10) || 0;
      if (!fromStock) stockDelta = qty;
      else if (!incrementStock) stockDelta = -Math.min(qty, curStock);
      job.stockDelta = stockDelta;
      if (stockDelta) {
        A.muoviStock(part, stockDelta, movOrdine(job));
        await PartDB.savePart(part);
      }
      job.closedResolution = !fromStock ? `+${qty} in Stock` : incrementStock ? 'Rimasto a scaffale' : 'Prelevato da stock · Consegnato';
    } else {
      job.closedResolution = 'Consegnato al cliente';
    }

    const notesExtra = [];

    // 1) Scala il filamento consumato (qty × peso pezzo). v9.3.18: dalla bobina "in uso" del
    //    filamento; se finisce, il resto passa alla bobina successiva dello stesso filamento.
    const targetFilId = job.filamentId || (part && part.filamentId) || '';
    const unitWeight = part && part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
    const consumedGrams = Math.round(qty * unitWeight * 10) / 10;
    if (!fromStock && targetFilId && consumedGrams > 0 && !job.filamentDeductedGrams) {
      const tolto = scalaBobine(targetFilId, consumedGrams, movOrdine(job));
      if (tolto.trovate) {
        notesExtra.push(...tolto.note);
        job.filamentDeductedGrams = consumedGrams;
        job.filamentDeductions = tolto.righe;
        await A.saveFilamentsToStorage(false);
      }
    }

    // 2) Auto-add print duration to assigned printer for Maintenance Reminder (nozzle/belts)
    const targetPrnId = job.printerId || (part && part.printerId) || '';
    const totalJobMins = getJobEstimatedMinutes(job);
    if (targetPrnId && totalJobMins > 0 && !job.printerMinutesLogged) {
      const prn = findPrinterById(targetPrnId);
      if (prn) {
        prn.totalPrintMinutes = (Number(prn.totalPrintMinutes) || 0) + totalJobMins;
        prn.updatedAt = now;
        job.printerMinutesLogged = totalJobMins;
        const mInfo = getPrinterMaintenanceInfo(prn);
        if (mInfo.due) {
          state.maintBannerDismissed = false;
          notesExtra.push(`Promemoria manutenzione ${prn.name} (${mInfo.sinceHours}/${mInfo.intervalHours}h)`);
        }
        await savePrintersToStorage(false);
      }
    }

    const piattiPrima = job.platesDone;
    allineaPiatti(job, prevStatus, 'Completato');
    job.status = 'Completato';
    job.completedAt = now;
    job.updatedAt = now;
    await savePrintQueueToStorage(!zitto);

    const annulla = async (muto) => {
      const job = state.printQueue.find((j) => j.id === jobId); // può essere cambiato con una sync
      if (!job || job.status !== 'Completato') return;
      const undoNow = new Date().toISOString();
      job.status = prevStatus || 'Pronto';
      job.platesDone = piattiPrima;
      delete job.completedAt;
      delete job.closedResolution;
      delete job.stockDelta;
      if (stockDelta !== 0 && part) {
        const freshPart = await PartDB.getPart(part.id);
        if (freshPart) {
          A.muoviStock(freshPart, -stockDelta, movOrdine(job, true));
          await PartDB.savePart(freshPart);
        }
      }
      if (!prevHadFil && job.filamentDeductedGrams && targetFilId) {
        const deds = Array.isArray(job.filamentDeductions) && job.filamentDeductions.length
          ? job.filamentDeductions
          : [{ id: targetFilId, g: job.filamentDeductedGrams, wasInUse: false }];
        ridaiBobine(deds, movOrdine(job, true));
        await A.saveFilamentsToStorage(false);
        delete job.filamentDeductedGrams;
        delete job.filamentDeductions;
      }
      if (!prevHadPrn && job.printerMinutesLogged && targetPrnId) {
        const prn = findPrinterById(targetPrnId);
        if (prn) {
          prn.totalPrintMinutes = Math.max(0, (Number(prn.totalPrintMinutes) || 0) - job.printerMinutesLogged);
          prn.updatedAt = undoNow;
          await savePrintersToStorage(false);
        }
        delete job.printerMinutesLogged;
      }
      job.updatedAt = undoNow;
      await savePrintQueueToStorage(muto !== true);
      if (muto === true) return;
      await A.reloadData();
      showToast(`Consegna di ${nome} annullata.`, 'info');
    };
    if (zitto) return { annulla, note: notesExtra };

    await A.reloadData();
    if (window.PVMotion) window.PVMotion.festa();
    playWorkshopBeep('ok');
    const baseMsg = fromStock
      ? incrementStock ? `${nome}: resta a scaffale.` : `${nome}: consegnato, ${qty} pz presi dallo scaffale.`
      : incrementStock ? `${nome}: +${qty} pz a scaffale.` : `${nome}: consegnato.`;
    showToast(notesExtra.length > 0 ? `${baseMsg} ${notesExtra.join(' · ')}` : baseMsg, 'success', { label: 'Annulla', onClick: annulla });
    return { annulla, note: notesExtra };
  }

  // v9.3.22: modificando un ordine il prezzo concordato resta; si torna al listino solo
  // per un ordine nuovo o se si cambia ricambio.
  function resolveJobUnitPrice(job, part) {
    if (job && part && job.partId === part.id && job.unitPrice !== undefined && job.unitPrice !== '' && !isNaN(Number(job.unitPrice))) {
      return Number(job.unitPrice);
    }
    return part && part.price !== '' && part.price !== null && !isNaN(Number(part.price)) ? Number(part.price) : '';
  }

  const fineGiorno = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59).getTime(); };
  function quandoBreve(t) {
    const d = new Date(t);
    const ora = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const giorni = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date().setHours(0, 0, 0, 0)) / 864e5);
    if (giorni === 0) return `oggi ${ora}`;
    if (giorni === 1) return `domani ${ora}`;
    return giorni < 7 ? `${d.toLocaleDateString('it-IT', { weekday: 'short' })} ${ora}` : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  }

  // Quando sarà pronto, con la coda di adesso, quello che si sta scrivendo. `bozze` sono righe non ancora salvate.
  function previsione(bozze, scad, prio) {
    const D = window.PVDashboard;
    if (!bozze.length || !D || !D.finePrevista) return { t: null, tardi: false, avviso: '' };
    const t = D.finePrevista(bozze);
    if (!t || !scad || t <= fineGiorno(scad)) return { t, tardi: false, avviso: '' };
    // Quanto aiuterebbe farlo passare avanti a tutti
    const u = prio === 'urgente' ? t : D.finePrevista(bozze.map((b) => Object.assign({}, b, { priority: 'urgente' })));
    const aiuto = u >= t - 60000 ? '' : u <= fineGiorno(scad) ? ` Con priorità Urgente: ${quandoBreve(u)}, in tempo.` : ` Con priorità Urgente: ${quandoBreve(u)}, comunque tardi.`;
    return { t, tardi: true, avviso: `Con la coda di adesso sarebbe pronto ${quandoBreve(t)}, dopo la consegna richiesta.${aiuto}` };
  }

  function aggiornaFinePrevista(editedJob, part, qty) {
    const stato = $('jq-status').value;
    const bozze = part && editedJob && (stato === 'In coda' || stato === 'In stampa') && !editedJob.fromStock
      ? [Object.assign({}, editedJob, { partId: part.id, qty, status: stato, printerId: $('jq-printer-id').value || part.printerId || '' })] : [];
    const p = previsione(bozze, editedJob ? editedJob.dueDate : '', editedJob ? normalizeJobPriority(editedJob.priority) : 'normale');
    $('jq-est-fine').textContent = stato === 'Pronto' || stato === 'Completato' ? 'Sì' : p.t ? quandoBreve(p.t) : '—';
    $('jq-est-fine').classList.toggle('is-warn', p.tardi);
    $('jq-tardi').classList.toggle('hidden', !p.tardi);
    $('jq-tardi').textContent = p.avviso;
  }

  function updateQueueModalEstimate() {
    const pid = $('jq-part-id').value;
    const qty = Math.max(1, parseInt($('jq-qty').value || '1', 10) || 1);
    const part = state.parts.find((p) => p.id === pid);
    const pn = PZ.piano(part || {}, qty, 0);
    const unitW = part && part.weight !== '' && part.weight !== null && !isNaN(Number(part.weight)) ? Number(part.weight) : 0;
    const editedJob = state.editingJobId ? state.printQueue.find((j) => j.id === state.editingJobId) : null;
    const unitP = Number(resolveJobUnitPrice(editedJob, part)) || 0;

    $('jq-est-time').textContent = pn.minuti > 0 ? formatPrintTime(pn.minuti) : '—';
    $('jq-est-time-et').textContent = pn.piatti > 1 ? `${pn.piatti} piatti` : 'Tempo totale';
    aggiornaFinePrevista(editedJob, part, qty);

    const wEl = $('jq-est-weight');
    if (wEl) {
      const reqG = Math.round(unitW * qty * 10) / 10;
      const fil = findFilamentById($('jq-filament-id') ? $('jq-filament-id').value : '');
      if (reqG > 0 && fil) {
        const spM = A.getFilamentGroupMetrics(fil);
        const short = spM.remaining < reqG;
        wEl.textContent = `${formatGramsShort(reqG)} / ${Math.round(spM.remaining)} g`;
        wEl.classList.toggle('is-warn', short);
      } else {
        wEl.textContent = reqG > 0 ? formatGramsShort(reqG) : '—';
        wEl.classList.remove('is-warn');
      }
    }

    const vEl = $('jq-est-value');
    if (vEl) {
      vEl.textContent = unitP > 0 ? formatMoney(unitP * qty) : '—';
    }

    // Live part thumbnail preview
    const prevWrap = $('jq-part-preview');
    const prevImg = $('jq-part-thumb');
    if (prevWrap && prevImg) {
      const cover = part ? getCoverPhotoRef(part) : null;
      if (cover) {
        prevWrap.classList.remove('hidden');
        getPhotoUrl(cover.id).then((u) => { if (u && $('jq-part-id').value === pid) prevImg.src = u; });
      } else {
        prevWrap.classList.add('hidden');
        prevImg.removeAttribute('src');
      }
    }

    const dims = part ? parseDimensionsString(part.dimensions) : null;
    renderBedFitBadge($('jq-bed-fit-badge'), dims, $('jq-printer-id') ? $('jq-printer-id').value : '');
  }

  function refreshQueueFilamentPickerOptions(selectedFilId = null, { autoSelectSingle = false } = {}) {
    const fSel = $('jq-filament-id');
    if (!fSel) return;
    const prev = selectedFilId !== null ? selectedFilId : fSel.value;
    const allActive = getActiveFilaments().slice().sort((a, b) => (a.code || '').localeCompare(b.code || '', 'it'));
    const colors = A.getUniqueFilamentColors();
    if (state.queueFilColorFilter && !colors.some((c) => c.key === state.queueFilColorFilter)) {
      state.queueFilColorFilter = '';
    }

    const filtered = state.queueFilColorFilter
      ? allActive.filter((f) => A.normalizeColorKey(f.colorName) === state.queueFilColorFilter)
      : allActive;

    const activeColorObj = colors.find((c) => c.key === state.queueFilColorFilter);
    const nGroups = A.buildFilamentGroups(filtered).length;
    const placeholder = activeColorObj
      ? `— Solo colore ${activeColorObj.label} (${nGroups} ${nGroups === 1 ? 'filamento' : 'filamenti'}) —`
      : '— Nessun filamento specificato —';

    fSel.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder;
    fSel.appendChild(ph);

    const groups = A.fillFilamentGroupOptions(fSel, filtered, prev);
    if (groups.some((g) => g.rows.some((r) => r.f.id === prev))) {
      fSel.value = prev;
    } else if (autoSelectSingle && state.queueFilColorFilter && groups.length === 1) {
      fSel.value = groups[0].rep.id;
    } else {
      fSel.value = '';
    }

    A.renderFilamentColorFilterBar($('jq-fil-color-bar'), state.queueFilColorFilter, (colorKey) => {
      state.queueFilColorFilter = colorKey;
      refreshQueueFilamentPickerOptions(null, { autoSelectSingle: true });
    });
    renderFilamentAvailabilityAlert($('jq-filament-alert'), fSel.value);
  }

  function populateQueueModalDropdowns(selectedPartId = '', selectedFilId = '', selectedPrnId = '') {
    const pSel = $('jq-part-id');
    pSel.innerHTML = '<option value="">— Seleziona un pezzo —</option>';
    const sortedParts = state.parts.slice().sort((a, b) => (a.id || '').localeCompare(b.id || '', 'it'));
    for (const p of sortedParts) {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = `[${p.id}] ${p.name}${p.brand ? ' — ' + p.brand : ''}`;
      pSel.appendChild(o);
    }
    pSel.value = sortedParts.some((p) => p.id === selectedPartId) ? selectedPartId : '';

    state.queueFilColorFilter = '';
    refreshQueueFilamentPickerOptions(selectedFilId, { autoSelectSingle: false });

    refreshPrinterPickerOptions();
    const prSel = $('jq-printer-id');
    const activePrns = getActivePrinters();
    prSel.value = activePrns.some((p) => p.id === selectedPrnId) ? selectedPrnId : '';
  }

  const CAMPI_RIGA = ['jq-part-id', 'jq-qty', 'jq-filament-id', 'jq-printer-id', 'jq-status', 'jq-notes'];

  // Una riga sola di un ordine: pezzo, stampante, filamento, stato. Cliente e consegna sono dell'ordine.
  function apriRiga(jobId) {
    const job = state.printQueue.find((j) => j.id === jobId);
    if (!job) return;
    state.editingJobId = jobId;
    populateQueueModalDropdowns(job.partId || '', job.filamentId || '', job.printerId || '');
    const o = OR.diRiga(state.printQueue, jobId);
    $('jq-ordine').textContent = [o.magazzino ? 'Per il magazzino' : o.cliente || 'Cliente da indicare', o.ref, o.consegna ? `consegna ${(formatJobDueMeta(o.consegna) || { text: '' }).text.toLowerCase()}` : ''].filter(Boolean).join(' · ');
    $('jq-qty').value = String(job.qty || 1);
    $('jq-status').value = job.status || 'In coda';
    $('jq-notes').value = job.notes || '';
    $('jqm-status-chip').className = jobStatusBadgeClass(job.status || 'In coda');
    $('jqm-status-chip').textContent = job.fromStock && job.status === 'Pronto' ? 'Dallo scaffale' : job.status || 'In coda';
    updateQueueModalEstimate();
    state.queueBase = leggiCampi(CAMPI_RIGA);
    segnaModulo('queue-modal');
    openModal('queue-modal');
    $('queue-form').scrollTop = 0;
  }

  async function saveQueueForm(e) {
    if (e) e.preventDefault();
    const editedJob = state.printQueue.find((j) => j.id === state.editingJobId);
    if (!editedJob) { closeModal('queue-modal'); return; }
    // Il campo della riga se non è stato toccato (può essere cambiato con una sync), altrimenti quello scritto
    const base = state.queueBase || {};
    const scelto = (id, chiave, val) => ($(id).value === base[id] ? editedJob[chiave] : val);
    const partId = scelto('jq-part-id', 'partId', $('jq-part-id').value) || $('jq-part-id').value;
    const part = state.parts.find((p) => p.id === partId);
    if (!part) {
      showToast('Scegli un pezzo da Progetti.', 'error');
      return;
    }
    const qty = Math.max(1, parseInt(scelto('jq-qty', 'qty', $('jq-qty').value) || '1', 10) || 1);
    const chosenStatus = scelto('jq-status', 'status', $('jq-status').value) || 'In coda';
    // v9.3.22: scegliere "Completato" qui segue la stessa chiusura di "Consegna" (filamento, ore
    // macchina, data di chiusura e Annulla). Prima cambiava solo l'etichetta.
    const closeAfterSave = chosenStatus === 'Completato' && editedJob.status !== 'Completato';
    const status = closeAfterSave ? editedJob.status : chosenStatus;
    const riaperto = editedJob.status === 'Completato' && status !== 'Completato';
    const now = adesso();
    const nuovo = Object.assign({}, editedJob, {
      partId, partName: part.name, unitMinutes: part.printTimeMinutes || 0, unitPrice: resolveJobUnitPrice(editedJob, part), qty,
      filamentId: scelto('jq-filament-id', 'filamentId', $('jq-filament-id').value) || '',
      printerId: scelto('jq-printer-id', 'printerId', $('jq-printer-id').value) || '',
      notes: scelto('jq-notes', 'notes', $('jq-notes').value.trim()) || '',
      status, updatedAt: now, deleted: false,
      startedAt: status !== 'In stampa' ? editedJob.startedAt || '' : editedJob.status === 'In stampa' ? editedJob.startedAt || editedJob.updatedAt || now : now
    });
    // Dallo scaffale non si stampa: se torna in coda è un pezzo da stampare
    if (nuovo.fromStock && status !== 'Pronto' && status !== 'Completato') nuovo.fromStock = false;
    if (editedJob.partId !== partId) delete nuovo.platesDone;
    if (editedJob.status !== status) allineaPiatti(nuovo, editedJob.status, status);
    state.printQueue = state.printQueue.map((j) => (j.id === nuovo.id ? nuovo : j));

    if (riaperto) await annullaMovimentoStock(nuovo);
    await savePrintQueueToStorage(!closeAfterSave);
    closeModal('queue-modal');
    if (closeAfterSave) {
      await completeJobOrder(nuovo.id, false);
      return;
    }
    if (state.activeView === 'queue') A.renderQueueView();
    showToast(`${part.name} ×${qty}: salvato.`, 'success');
  }

  const salvaRiga = unaVolta(saveQueueForm, 'queue-modal');

  // ---------- Un ordine intero: più righe insieme ----------
  const righeDi = (ids) => ids.map((id) => state.printQueue.find((j) => j && j.id === id)).filter(Boolean);
  const nuovaSigla = () => window.PVSigle.ordine(state.printQueue);
  const adesso = () => new Date().toISOString();
  const operatore = () => state.settings.operatorName || 'Operatore';
  async function salvaERidisegna(sync = true) {
    await savePrintQueueToStorage(sync);
    A.updateNavCounts();
    A.renderQueueView();
  }

  // Mette nell'archivio quello che esce da PVOrdini.componi
  function applica({ cambiate, nuove }) {
    const per = new Map(cambiate.map((j) => [j.id, j]));
    state.printQueue = state.printQueue.map((j) => (j && per.get(j.id)) || j).concat(nuove);
  }

  // Consegna le righe pronte (o le mette a scaffale, se l'ordine era per il magazzino)
  async function consegnaRighe(ids) {
    const righe = righeDi(ids).filter((j) => j.status === 'Pronto');
    if (!righe.length) return;
    const chiuse = [];
    for (const j of righe) {
      const r = await completeJobOrder(j.id, OR.perMagazzino(j), { zitto: true });
      if (r) chiuse.push(r);
    }
    await savePrintQueueToStorage(true);
    await A.reloadData();
    if (window.PVMotion) window.PVMotion.festa();
    playWorkshopBeep('ok');
    const n = righe.reduce((s, j) => s + OR.pezzi(j), 0);
    const chi = righe[0].client;
    const note = chiuse.flatMap((x) => x.note);
    showToast(`${OR.perMagazzino(righe[0]) ? `${n} pz messi a scaffale` : `${n === 1 ? '1 pezzo consegnato' : `${n} pezzi consegnati`}${chi ? ` a ${chi}` : ''}`}.${note.length ? ' ' + note.join(' · ') : ''}`, 'success', {
      label: 'Annulla',
      onClick: async () => {
        for (const x of chiuse.reverse()) await x.annulla(true);
        await savePrintQueueToStorage(true);
        await A.reloadData();
        showToast('Consegna annullata.', 'info');
      }
    });
  }

  // Toglie delle righe. Quello che è già stato stampato si può ancora mettere a scaffale prima.
  async function eliminaRighe(ids, { titolo, messaggio }) {
    const righe = righeDi(ids).filter((j) => j.status !== 'Completato');
    if (!righe.length) return false;
    const ok = await showConfirm({ title: titolo, message: messaggio, okText: 'Elimina', danger: true });
    if (!ok) return false;
    const ora = adesso();
    for (const j of righe) { j.deleted = true; j.eliminato = true; j.updatedAt = ora; }
    await salvaERidisegna();
    showToast(righe.length === 1 ? `${nomePezzo(righe[0])} tolto.` : 'Ordine eliminato.', 'info', {
      label: 'Annulla',
      onClick: async () => {
        const t = adesso();
        for (const j of righeDi(righe.map((x) => x.id))) { j.deleted = false; delete j.eliminato; j.updatedAt = t; }
        await salvaERidisegna();
      }
    });
    return true;
  }

  // Più ordini dello stesso pezzo su un piatto solo: un controllo unico, poi partono tutti
  async function avviaInsieme(ids) {
    const righe = righeDi(ids).filter((j) => j.status === 'In coda');
    if (!righe.length) return;
    if (righe.length === 1) { await updateJobStatus(righe[0].id, 'In stampa'); return; }
    const avvisi = await runPrePrintCheck(Object.assign({}, righe[0], { qty: righe.reduce((s, j) => s + OR.pezzi(j), 0) }));
    if (avvisi.length) {
      playWorkshopBeep('warn');
      if (!await showConfirm({ title: 'Controllo prima della stampa', message: avvisi.join('\n'), okText: 'Avvia comunque', danger: true })) return;
    }
    for (const j of righe) await updateJobStatus(j.id, 'In stampa', { skipPreCheck: true, zitto: true });
    await salvaERidisegna();
    playWorkshopBeep('ok');
    const ricorda = promemoriaFallita(righe[0].partId);
    showToast(`${nomePezzo(righe[0])}: ${righe.length} ordini in stampa insieme.${ricorda ? ' ' + ricorda : ''}`, ricorda ? 'info' : 'success', {
      label: 'Annulla',
      onClick: async () => {
        for (const j of righe) await updateJobStatus(j.id, 'In coda', { skipPreCheck: true, zitto: true });
        await salvaERidisegna();
      }
    });
  }

  // Un ordine nuovo da un elenco di pezzi: quello che c'è a scaffale si prende da lì, il resto si stampa
  async function creaOrdine(testata, pezzi) {
    const presi = OR.impegnati(state.printQueue);
    const defPrn = getDefaultPrinter();
    const magazzino = !!testata.forStock;
    const linee = [];
    let scaffale = 0;
    for (const p of pezzi) {
      const part = state.parts.find((x) => x.id === p.partId);
      if (!part) continue;
      const qty = Math.max(1, parseInt(p.qty || 1, 10) || 1);
      const max = magazzino || p.scaffale === false ? 0 : Math.min(qty, OR.liberi(part.stock, presi.get(part.id)));
      presi.set(part.id, (presi.get(part.id) || 0) + max);
      scaffale += max;
      linee.push({
        partId: part.id, partName: part.name, unitMinutes: part.printTimeMinutes || 0,
        unitPrice: p.unitPrice !== undefined ? p.unitPrice : resolveJobUnitPrice(null, part),
        scaffale: max, stampa: qty - max, filamentId: p.filamentId || part.filamentId || '',
        printerId: p.printerId || part.printerId || (defPrn ? defPrn.id : ''), notes: p.notes || '', kit: p.kit || null, righe: []
      });
    }
    if (!linee.length) return null;
    const testa = Object.assign({ client: '', forStock: false, clientRef: '', dueDate: '', priority: 'normale', orderNote: '' }, testata, { orderId: randomFileId('ord'), orderRef: testata.orderRef || nuovaSigla() });
    const r = OR.componi({ righe: [], testata: testa, linee, ora: adesso(), id: () => randomFileId('job'), chi: operatore() });
    applica(r);
    return { righe: r.nuove, orderRef: testa.orderRef, scaffale, stampa: linee.reduce((s, l) => s + l.stampa, 0) };
  }
  const comeSiFa = (r) => [r.scaffale ? `${r.scaffale} dallo scaffale` : '', r.stampa ? `${r.stampa} da stampare` : ''].filter(Boolean).join(', ');

  function mostraStorico() {
    state.ordScheda = 'storico';
    if (state.activeView !== 'queue') A.switchView('queue');
    A.renderQueueView();
  }

  // Dallo storico: un ordine nuovo uguale a quello di allora, prezzo compreso
  async function riordina(ids) {
    const vecchi = righeDi(ids);
    const senza = vecchi.filter((j) => !state.parts.some((p) => p.id === j.partId));
    if (!vecchi.length || senza.length) {
      showToast(senza.length ? `La scheda ${senza[0].partId} non c'è più: l'ordine non si può ripetere.` : 'Ordine non trovato.', 'error');
      return;
    }
    const o = OR.raggruppa(vecchi.map((j) => Object.assign({}, j, { orderId: 'copia', deleted: false })))[0];
    const kit = new Map(OR.kitDi(o).map((k) => [k.id, Object.assign({}, k, { id: randomFileId('bnd') })]));
    const nuovo = await creaOrdine(
      { client: o.cliente, forStock: o.magazzino, orderNote: o.nota },
      OR.voci(o).map((v) => ({ partId: v.partId, qty: v.qty, unitPrice: v.righe[0].unitPrice, filamentId: v.righe[0].filamentId, printerId: v.righe[0].printerId, notes: v.righe[0].notes, kit: kit.get(v.bundleId) || null }))
    );
    if (!nuovo) return;
    await salvaERidisegna();
    const euro = computeJobsTotalValueEuro(nuovo.righe);
    showToast(`Di nuovo tra gli ordini${o.cliente ? ` per ${o.cliente}` : ''}${euro > 0 ? `, ${formatMoney(euro)} come l'altra volta` : ''}: ${comeSiFa(nuovo)}.`, 'success', {
      label: 'Modifica',
      onClick: () => A.apriOrdine({ riga: nuovo.righe[0].id })
    });
  }

  // Un ordine chiuso torna aperto: pronto, con la giacenza di prima della consegna
  async function riportaOrdini(ids) {
    for (const j of righeDi(ids)) {
      if (j.status !== 'Completato') continue;
      j.deleted = false;
      await updateJobStatus(j.id, 'Pronto', { skipPreCheck: true, zitto: true });
    }
    state.ordScheda = 'ordini';
    state.ordFiltro = '';
    state.ordAperto = ids[0] || null;
    await salvaERidisegna();
    showToast('Riaperto: è tra quelli da consegnare.', 'success');
  }

  async function togliDaStorico(ids, nome) {
    const ok = await showConfirm({ title: 'Togli dallo storico', message: `"${nome}" non comparirà più nello storico e non conterà nel venduto. La giacenza non cambia.`, okText: 'Togli', danger: true });
    if (!ok) return false;
    const now = adesso();
    for (const j of righeDi(ids)) { j.deleted = true; j.eliminato = true; j.updatedAt = now; }
    await savePrintQueueToStorage(true);
    A.updateNavCounts();
    return true;
  }

  // Un ordine (o un suo Kit) diventa un modello da riusare
  async function salvaComeKit(righe, nome, { quanti = 1, prezzo = '', note = '' } = {}) {
    const per = new Map();
    for (const j of righe) {
      const v = per.get(j.partId) || { partId: j.partId, qty: 0, filamentId: j.filamentId || '', printerId: j.printerId || '' };
      v.qty += OR.pezzi(j);
      per.set(j.partId, v);
    }
    const tpl = {
      id: randomFileId('kit'), name: nome, defaultPrice: prezzo, notes: note,
      items: Array.from(per.values(), (v) => ({ partId: v.partId, qtyPerKit: Math.max(1, Math.round(v.qty / quanti)), filamentId: v.filamentId, printerId: v.printerId }))
    };
    const i = state.kitTemplates.findIndex((t) => t.name.toLowerCase() === nome.toLowerCase());
    if (i >= 0) state.kitTemplates[i] = tpl; else state.kitTemplates.push(tpl);
    await saveKitTemplatesToStorage();
    showToast(`Kit "${nome}" salvato: lo trovi creando un ordine.`, 'success');
  }

  async function sendQuoteDraftToPrintQueue() {
    if (state.quoteDraftItems.length === 0) return;
    const client = $('q-client-name').value.trim();
    const { discPct } = computeQuoteTotals();
    // v9.3.22: vale il prezzo del preventivo, sconto compreso (prima tornava quello di listino).
    // 4 decimali: il totale dell'ordine coincide con quello del preventivo.
    const nuovo = await creaOrdine({ client, orderNote: $('q-notes').value.trim() }, state.quoteDraftItems.map((x) => ({
      partId: x.partId, qty: x.qty, unitPrice: x.unitPrice !== '' && !isNaN(Number(x.unitPrice)) ? Number((Number(x.unitPrice) * (1 - discPct / 100)).toFixed(4)) : ''
    })));
    if (!nuovo) return;
    state.quoteDraftItems = []; // il prossimo preventivo parte da zero
    Object.assign(state, { ordScheda: 'ordini', ordFiltro: '', ordAperto: nuovo.righe[0].id });
    await savePrintQueueToStorage(true);
    closeModal('quote-modal');
    A.switchView('queue');
    A.renderQueueView();
    showToast(`Ordine ${nuovo.orderRef} creato: ${comeSiFa(nuovo)}.`, 'success', { label: 'Modifica', onClick: () => A.apriOrdine({ riga: nuovo.righe[0].id }) });
  }

  function eventiRiga() {
    $('jq-filament-id').addEventListener('change', (e) => {
      renderFilamentAvailabilityAlert($('jq-filament-alert'), e.target.value);
      updateQueueModalEstimate();
    });
    const passo = (n) => () => {
      $('jq-qty').value = String(Math.max(1, (parseInt($('jq-qty').value || '1', 10) || 1) + n));
      updateQueueModalEstimate();
    };
    $('btn-jq-qty-dec').addEventListener('click', passo(-1));
    $('btn-jq-qty-inc').addEventListener('click', passo(1));
    $('jq-part-id').addEventListener('change', () => {
      const part = state.parts.find((p) => p.id === $('jq-part-id').value);
      if (part) {
        if (part.filamentId) {
          state.queueFilColorFilter = '';
          refreshQueueFilamentPickerOptions(part.filamentId, { autoSelectSingle: false });
        }
        if (part.printerId) $('jq-printer-id').value = part.printerId;
      }
      renderFilamentAvailabilityAlert($('jq-filament-alert'), $('jq-filament-id').value);
      updateQueueModalEstimate();
    });
    $('jq-qty').addEventListener('input', updateQueueModalEstimate);
    $('jq-printer-id').addEventListener('change', updateQueueModalEstimate);
    $('jq-status').addEventListener('change', () => {
      const st = $('jq-status').value;
      $('jqm-status-chip').className = jobStatusBadgeClass(st);
      $('jqm-status-chip').textContent = st;
      updateQueueModalEstimate();
    });
    $('queue-form').addEventListener('submit', salvaRiga);
    $('btn-jq-ordine').addEventListener('click', async () => {
      const id = state.editingJobId;
      await chiudiModulo('queue-modal');
      if ($('queue-modal').classList.contains('hidden')) A.apriOrdine({ riga: id });
    });
    $('btn-jq-delete').addEventListener('click', async () => {
      const job = state.printQueue.find((j) => j.id === state.editingJobId);
      if (job && await eliminaRighe([job.id], { titolo: 'Togli dall\'ordine', messaggio: `Togliere ${nomePezzo(job)} (×${job.qty}) dall'ordine?` })) closeModal('queue-modal');
    });
    $('queue-modal').addEventListener('click', (e) => { if (e.target === $('queue-modal')) chiudiModulo('queue-modal'); });
  }

  // Per gli altri file
  Object.assign(A, {
    apriFallita, apriRiga, applica, avviaInsieme, completeJobOrder, computeJobsTotalValueEuro, comeSiFa, consegnaRighe, datiFallita,
    eliminaRighe, eventiRiga, fineGiorno, formatGramsShort, formatJobDueMeta, getJobEstimatedMinutes, getJobWeightGrams, mostraStorico,
    nomePezzo, pianoOrdine, piattoFinito, previsione, quandoBreve, registraFallita, riordina, riportaOrdini, salvaComeKit, salvaERidisegna,
    salvaRiga, sendQuoteDraftToPrintQueue, testoFallite, togliDaStorico, updateJobStatus
  });
})();
