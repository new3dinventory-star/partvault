/*
 * PartVault Studio — Vista Cliente (v11.0.0)
 *
 * L'app lascia il posto alla vetrina (vetrina.js), la stessa che si vede online. Da qui passano solo le cose
 * che un cliente può sapere: niente codici, costi, margini, giacenze in pezzi, note d'officina o file 3D.
 * Si esce soltanto con la password.
 */
(() => {
  'use strict';

  const A = () => window.PVApp;
  const Img = () => window.PVImmagini;
  const pub = (id) => DriveSync.makePublicPartId(id);
  let vetrina = null;
  let radice = null;

  const pezzi = () => A().clientParts();
  const trova = (id) => pezzi().find((p) => pub(p.id) === id);
  const foto = (p) => (p.photos || []).slice().sort((a, b) => (b.isCover ? 1 : 0) - (a.isCover ? 1 : 0));

  const fonte = {
    inApp: true,
    storia: false, // il tasto Indietro lo gestisce indietro.js
    azienda() {
      const s = A().state.settings || {};
      return { nome: s.companyName || 'PartVault Studio', logo: s.customLogo || 'icons/icon-192.png', sottotitolo: s.catalogSubtitle || '', chi: s.vetrinaChi || '', citta: s.vetrinaCitta || '', telefono: s.vetrinaTelefono || '', email: s.vetrinaEmail || '', titolare: s.vetrinaTitolare || '', privacy: s.vetrinaPrivacy || '', mesi: Number(s.richiesteMesi) || 0, soloQui: !s.driveFolderUrl, whatsapp: '' };
    },
    pezzi: () => pezzi().map((p) => ({
      id: pub(p.id), name: p.name || 'Ricambio', brand: p.brand, model: p.model, compat: p.compat, misure: p.dimensions || '', prezzo: p.price,
      pronto: A().hasStockTracking(p) && (Number(p.stock) || 0) > window.PVInterno.impegnati(p.id), // liberi, non già promessi a un ordine
      descrizione: p.clientNotes || '', foto: (p.photos || []).length, giro: p.giro && p.giro.box ? { box: p.giro.box } : null
    })),
    immagine: async (id) => { const p = trova(id); return p ? Img().indirizzo(p, 'foto') : ''; },
    giro: async (id) => { const p = trova(id); return p ? Img().indirizzo(p, 'giro') : ''; },
    foto: async (id, n) => { const p = trova(id); const f = p && foto(p)[n]; return f ? A().getPhotoUrl(f.id) : ''; },
    link: () => null,
    invia: (r) => A().salvaRichiesta(r),
    condividi: (id) => { const p = trova(id); if (p && window.PVClientCardShare) window.PVClientCardShare.open(p.id); },
    pdf: (id) => { const p = trova(id); if (p) A().printClientSheet(p.id); },
    esci: () => A().exitClientMode()
  };

  function costruisci() {
    if (vetrina) return;
    radice = document.createElement('div');
    radice.id = 'pv-showroom';
    radice.className = 'hidden';
    radice.setAttribute('role', 'region');
    radice.setAttribute('aria-label', 'Vetrina');
    document.body.appendChild(radice);
    vetrina = window.PVVetrina.monta(radice, fonte);
    radice.addEventListener('click', () => window.PVIndietro.aggiorna());
    guardiano();
  }

  function allinea() {
    const si = document.body.classList.contains('client-mode');
    costruisci();
    radice.classList.toggle('hidden', !si);
    // L'app sotto la vetrina non deve ricevere né focus né tocchi.
    const guscio = document.querySelector('.app-shell');
    if (guscio) guscio.inert = si;
    const M = window.PVMoto;
    toccata = Date.now();
    if (si) {
      radice.scrollTop = 0;
      vetrina.disegna({ nuovi: true });
      M.anima(radice, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    } else {
      vetrina.azzera();
      M.anima(guscio, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    }
  }

  // Dopo un cliente ne arriva un altro: se nessuno tocca lo schermo la vetrina ricomincia da capo, e quello che ha
  // scritto il primo non resta lì. Prima lo chiede, perché chi sta misurando un pezzo può metterci qualche minuto.
  const GUARDATA = 3 * 60000;
  const SCRITTA = 8 * 60000;
  const CHIEDE = 30;
  let toccata = Date.now();
  let domanda = null;
  let fuori = 0;
  function togliDomanda() {
    if (!domanda) return;
    clearInterval(fuori);
    domanda.remove();
    domanda = null;
  }
  function daCapo() {
    togliDomanda();
    toccata = Date.now();
    vetrina.azzera();
    radice.scrollTop = 0;
    vetrina.disegna({ nuovi: true });
    window.PVIndietro.aggiorna();
  }
  function chiedi() {
    domanda = document.createElement('div');
    domanda.className = 'vt-ancora';
    domanda.setAttribute('role', 'alertdialog');
    domanda.setAttribute('aria-label', 'Ci sei ancora?');
    domanda.innerHTML = '<strong>Ci sei ancora?</strong><p></p><button type="button" class="vt-oro">Continuo a guardare</button>';
    const fine = Date.now() + CHIEDE * 1000;
    const conta = () => {
      const s = Math.ceil((fine - Date.now()) / 1000);
      if (s <= 0) daCapo(); else domanda.querySelector('p').textContent = `Tra ${s} second${s === 1 ? 'o' : 'i'} la vetrina ricomincia da capo.`;
    };
    domanda.querySelector('button').addEventListener('click', togliDomanda);
    radice.append(domanda);
    fuori = setInterval(conta, 1000);
    conta();
    window.PVMoto.anima(domanda, [{ opacity: 0, translate: '0 24px' }, { opacity: 1, translate: '0 0' }], { duration: 320, easing: window.PVMoto.ESCE });
  }
  function guardiano() {
    ['pointerdown', 'keydown', 'wheel', 'touchmove', 'input'].forEach((ev) => radice.addEventListener(ev, (e) => { toccata = Date.now(); if (domanda && !domanda.contains(e.target)) togliDomanda(); }, { passive: true, capture: true }));
    setInterval(() => {
      if (domanda) { if (!document.body.classList.contains('client-mode')) togliDomanda(); return; }
      if (!dentro() || document.visibilityState !== 'visible' || radice.inert) return;
      const quanto = vetrina.usata();
      if (quanto && Date.now() - toccata > (quanto > 1 ? SCRITTA : GUARDATA)) chiedi();
    }, 5000);
  }

  function avvio() {
    let era = null;
    new MutationObserver(() => {
      const si = document.body.classList.contains('client-mode');
      if (si !== era) { era = si; allinea(); }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const aspetta = () => {
      if (!window.PVApp || !window.PVVetrina) { setTimeout(aspetta, 50); return; }
      window.PVApp.onChange(() => { if (document.body.classList.contains('client-mode')) vetrina.disegna(); });
      era = document.body.classList.contains('client-mode');
      allinea();
    };
    aspetta();
  }

  /** Per il tasto Indietro: chiude quello che è aperto nella vetrina. false = non c'era niente. */
  const dentro = () => !!vetrina && document.body.classList.contains('client-mode');
  window.PVShowroom = {
    chiudi: () => dentro() && vetrina.chiudi({ storia: false }),
    aperti: () => (dentro() ? radice.querySelectorAll('.vt-scheda:not(.hidden,.via),.vt-foglio:not(.hidden,.via)').length : 0)
  };

  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', avvio); else avvio();
})();
