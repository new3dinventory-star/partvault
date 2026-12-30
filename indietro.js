/*
 * PartVault Studio — tasto Indietro (v9.8.0)
 * Android, gesto dal bordo su iPhone, freccia del browser e tasto laterale del mouse fanno la stessa cosa:
 *   1. chiudono quello che è aperto (finestra, pannello, menu);
 *   2. tornano alla sezione di prima;
 *   3. dalla Dashboard avvisano, e solo premendo di nuovo si esce.
 *
 * Come funziona: la cronologia del browser contiene sempre un passo per ogni cosa da chiudere più uno di
 * guardia. I passi si aggiungono quando qualcosa si apre, cioè durante un tocco: Chrome salta quelli
 * aggiunti da una pagina che nessuno ha ancora toccato.
 */
window.PVIndietro = (() => {
  'use strict';
  const ATTESA = 2500;
  let f = null;                // { aperti, chiudi, vai, bloccato, cliente, avvisa }
  let viste = ['dashboard'];   // sezioni visitate, senza ripetizioni
  let pos = 0;                 // passi nostri già in cronologia sotto a quello di adesso
  let viaggio = 0;             // history.go chiesto da noi e non ancora arrivato
  let uscita = 0;              // timer dell'avviso "premi ancora"

  const profondita = () => (f.bloccato() ? 0 : f.aperti() + (f.cliente() ? 0 : viste.length - 1));

  function torna(passi) {
    if (!passi) return;
    viaggio = setTimeout(() => { viaggio = 0; }, 600);
    history.go(-passi);
  }

  // Porta la cronologia al numero di passi che serve adesso
  function sistema() {
    if (!f || viaggio) return;
    const serve = profondita() + 1;
    if (uscita) {
      if (serve === 1) return; // in attesa del secondo tocco
      clearTimeout(uscita);
      uscita = 0;
    }
    try {
      if (pos === 0 && !(history.state && history.state.pvIndietro === 0)) history.replaceState({ pvIndietro: 0 }, '', location.href);
      while (pos < serve) { history.pushState({ pvIndietro: pos + 1 }, '', location.href); pos++; }
    } catch { return; } // troppi cambi in poco tempo: si riprova alla prossima occasione
    if (pos > serve) torna(pos - serve);
  }
  // Rimandato: chi chiude una finestra per aprirne un'altra lo fa nello stesso istante
  const aggiorna = () => { setTimeout(sistema, 0); };

  function riarma() {
    if (!uscita) return;
    clearTimeout(uscita);
    uscita = 0;
    sistema();
  }

  function premuto() {
    if (f.bloccato()) { sistema(); return; }
    if (f.aperti()) { f.chiudi(); setTimeout(sistema, 80); return; }
    if (!f.cliente() && viste.length > 1) {
      viste.pop();
      f.vai(viste[viste.length - 1]);
      aggiorna();
      return;
    }
    f.avvisa();
    uscita = setTimeout(riarma, ATTESA);
    torna(pos);
  }

  window.addEventListener('popstate', (e) => {
    if (!f) return;
    const prima = pos;
    pos = (e.state && Number(e.state.pvIndietro)) || 0;
    if (viaggio) { clearTimeout(viaggio); viaggio = 0; aggiorna(); return; }
    if (pos >= prima) { aggiorna(); return; } // Avanti: non c'è niente da riaprire
    premuto();
  });

  function vista(v) {
    if (viste[viste.length - 1] === v) return;
    viste = v === 'dashboard' ? ['dashboard'] : viste.filter((x) => x !== v).concat(v);
    aggiorna();
  }

  function avvia(funzioni) {
    f = funzioni;
    pos = (history.state && Number(history.state.pvIndietro)) || 0; // dopo un ricaricamento i passi ci sono ancora
    try { history.scrollRestoration = 'manual'; } catch { /* lo scorrimento lo ricorda già l'app */ }
    // Un tocco dopo l'avviso vuol dire che si resta
    ['pointerup', 'keydown'].forEach((ev) => window.addEventListener(ev, riarma, { passive: true }));
    sistema();
  }

  return { avvia, vista, aggiorna, sistema };
})();
