/*
 * PartVault Studio — la vetrina (v11.0.0)
 *
 * Una sola vetrina per i due posti in cui il cliente guarda i pezzi: la Vista Cliente dentro l'app
 * (showroom.js) e la pagina online (catalogo.js). Loro dicono da dove arrivano dati e immagini, qui c'è tutto
 * quello che si vede. Di un pezzo si conoscono solo i campi elencati in `pezzi()`: niente costi, giacenze,
 * note interne o file 3D.
 *
 * fonte = {
 *   inApp, azienda() → { nome, logo, sottotitolo, chi, citta, telefono, email, whatsapp, titolare, privacy, mesi },
 *   pezzi() → [{ id, name, brand, model, compat, misure, prezzo, pronto, descrizione, foto: n, giro: { box } | null }],
 *   immagine(id), giro(id), foto(id, n) → Promise<indirizzo o ''>,
 *   link() → { nome, messaggio, pezzi, marca, modello } | null,
 *   invia(richiesta) → Promise<{ codice }>, puoInviare(), condividi(id), pdf(id)?, esci()?, tema()?
 * }
 */
window.PVVetrina = (() => {
  'use strict';

  const T = window.PVAttrezzi;
  const G = window.PVGiro;
  const M = window.PVMoto;
  const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const soldi = (v) => (Number(v) > 0 ? Number(v).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €' : '');
  const conMouse = () => matchMedia('(hover:hover) and (pointer:fine)').matches;
  const calmo = M.fermo;
  const telefono = () => matchMedia('(max-width: 620px)').matches;
  const aperto = (e) => !e.classList.contains('hidden') && !e.classList.contains('via'); // "via": sta uscendo
  const segnaHtml = document.documentElement;
  const I = {
    cerca: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    via: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    indietro: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    lista: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h8"/></svg>',
    luna: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"/></svg>',
    foto: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    cubo: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 6l16 9v18l-16 9-16-9V15z"/><path d="M8 15l16 9 16-9M24 24v18"/></svg>',
    quote: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5v14M20 5v14M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3"/></svg>'
  };

  /**
   * L'informativa per chi manda una richiesta. Se l'officina ha scritto la sua, si legge quella parola per parola.
   * Quella pronta dice solo cose che PartVault fa davvero: se cambia dove finiscono i dati, va cambiata anche questa.
   */
  function informativa(a) {
    const paragrafi = (t) => t.split(/\n{2,}/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
    if (String(a.privacy || '').trim()) return paragrafi(String(a.privacy).trim());
    const chi = String(a.titolare || '').trim() || [a.nome, a.citta].filter(Boolean).join(', ');
    const dove = [a.email, a.telefono].filter(Boolean).join(' o ');
    return [
      ['Chi li tratta', `${chi || 'L\'officina che gestisce questa vetrina'}.${dove ? ` Per qualsiasi domanda: ${dove}.` : ''}`],
      ['Quali e perché', 'Nome, telefono o email, quello che scrivi e le foto che mandi. Servono a risponderti e a prepararti un preventivo: lo facciamo perché ce lo chiedi tu (art. 6.1.b del GDPR). Senza un nome e un contatto non possiamo risponderti. Non li usiamo per la pubblicità.'],
      ['Chi li vede', `Solo chi lavora in officina. ${a.soloQui ? 'Restano su questo dispositivo.' : `Sono conservati su Google Drive${a.avvisi ? ', e una copia di nome, contatto e messaggio ci arriva per email' : ''}: Google li custodisce per conto nostro e può farlo anche fuori dall\'Unione Europea, con le garanzie previste dal GDPR.`}`],
      ['Per quanto', `${a.mesi && !a.soloQui ? `Le richieste chiuse si cancellano da Drive ${a.mesi} mesi dopo che le hai mandate, più i 30 giorni del cestino.` : 'Per il tempo che serve a seguire la tua richiesta.'}${a.avvisi && !a.soloQui ? ' La copia nella nostra posta non si cancella da sola: la togliamo quando non serve più, o prima se ce lo chiedi.' : ''} Se ne nasce un ordine, i dati dell'ordine restano finché lo richiedono gli obblighi contabili.`],
      ['I tuoi diritti', 'Puoi chiederci di vedere i tuoi dati, correggerli, cancellarli, limitarne l\'uso o riceverne una copia, e opporti al loro uso. Se pensi che li trattiamo male puoi fare reclamo al Garante per la protezione dei dati personali (garanteprivacy.it).']
    ].map(([t, x]) => `<p><strong>${t}.</strong> ${esc(x)}</p>`).join('');
  }

  function monta(radice, fonte) {
    const st = { marca: '', modello: '', q: '', tutte: false, aperto: null, carta: new Map(), extra: { foto: [] }, scena: null, inScena: '' };
    const q = (s) => radice.querySelector(s);
    const pezzi = () => fonte.pezzi();
    const pezzo = (id) => pezzi().find((p) => p.id === id);
    let schedaGiro = null;

    radice.classList.add('vt');
    radice.innerHTML = `
      <header class="vt-barra">
        <button type="button" class="vt-marchio" data-fai="su"><img alt=""><strong></strong></button>
        <div class="vt-azioni">
          <button type="button" class="vt-tondo" data-fai="tema" aria-label="Tema chiaro o scuro">${I.luna}</button>
          <button type="button" class="vt-richiesta" data-fai="richiesta">${I.lista}<span>Richiesta</span><b>0</b></button>
          <button type="button" class="vt-esci" data-fai="esci">Esci</button>
        </div>
      </header>
      <section class="vt-scena">
        <div class="vt-testo">
          <p class="vt-per"></p>
          <h1></h1>
          <p class="vt-sotto"></p>
          <nav class="vt-marche" aria-label="Marca"></nav>
          <nav class="vt-modelli" aria-label="Modello"></nav>
          <label class="vt-cerca">${I.cerca}<input type="search" placeholder="Oppure cerca: puleggia, tappo, 90 mm" autocomplete="off" aria-label="Cerca un pezzo"></label>
        </div>
        <div class="vt-palco"><div class="vt-palco-pezzo"></div><button type="button" class="vt-palco-nome" data-fai="scena"></button></div>
      </section>
      <main class="vt-corpo">
        <div class="vt-titolo"><h2></h2><button type="button" class="vt-testuale" data-fai="azzera">Mostra tutto</button></div>
        <div class="vt-griglia"></div>
        <div class="vt-stato hidden" role="status"></div>
      </main>
      <section class="vt-misura" id="vt-misura">
        <div class="vt-misura-testo">
          <h2>Non lo trovi? Lo facciamo.</h2>
          <p>Mandaci una foto del pezzo rotto e due misure prese col calibro o col righello. Lo disegniamo, lo stampiamo e te lo diamo pronto da montare.</p>
          <p class="vt-chi"></p>
          <p class="vt-contatti"></p>
        </div>
        <form class="vt-modulo" data-modulo="misura">
          <div class="vt-foto-nuove"></div>
          <label class="vt-carica">${I.foto}<span>Aggiungi le foto</span><input type="file" accept="image/*" multiple></label>
          <label>Che pezzo è?<textarea name="nota" rows="3" maxlength="1500" placeholder="Il pomello che regola il sedile della leg press"></textarea></label>
          <div class="vt-due"><label>Macchina<input name="macchina" maxlength="160" placeholder="Marca e modello"></label><label>Misure<input name="misure" maxlength="300" placeholder="Foro 12 mm, alto 30"></label></div>
          <div class="vt-due"><label>Nome<input name="nome" maxlength="80" autocomplete="name" required></label><label>Telefono o email<input name="contatto" maxlength="120" autocomplete="tel" required></label></div>
          <input class="vt-sito" name="sito" tabindex="-1" autocomplete="off" aria-hidden="true">
          <details class="vt-privacy"><summary>Usiamo questi dati solo per risponderti. <span>Leggi l'informativa</span></summary><div></div></details>
          <p class="vt-errore" role="alert"></p>
          <button type="submit" class="vt-oro">Chiedi il pezzo</button>
        </form>
      </section>
      <footer class="vt-piede"><span></span><span></span></footer>

      <div class="vt-scheda hidden" role="dialog" aria-modal="true" aria-labelledby="vt-nome">
        <button type="button" class="vt-chiudi" data-fai="chiudi" aria-label="Torna ai pezzi">${I.indietro}<span>Tutti i pezzi</span></button>
        <div class="vt-tavolo"><div class="vt-grande"></div><div class="vt-strumenti"><button type="button" class="vt-pillola" data-fai="misure" aria-pressed="false">${I.quote}Misure</button><div class="vt-miniature"></div></div></div>
        <div class="vt-dati">
          <h2 id="vt-nome"></h2>
          <p class="vt-pronto"></p>
          <p class="vt-prezzo"></p>
          <p class="vt-descrizione"></p>
          <div class="vt-monta"></div>
          <p class="vt-dim"></p>
          <div class="vt-altro"><button type="button" class="vt-testuale" data-fai="condividi">Condividi</button><button type="button" class="vt-testuale" data-fai="pdf">Scheda PDF</button></div>
          <div class="vt-compra"><div class="vt-qta" role="group" aria-label="Quantità"><button type="button" data-qta="-1" aria-label="Uno in meno">−</button><output>1</output><button type="button" data-qta="1" aria-label="Uno in più">+</button></div><button type="button" class="vt-oro" data-fai="metti">Aggiungi alla richiesta</button></div>
        </div>
      </div>

      <div class="vt-velo hidden" data-fai="chiudi"></div>
      <aside class="vt-foglio hidden" role="dialog" aria-modal="true" aria-labelledby="vt-foglio-titolo">
        <header><h2 id="vt-foglio-titolo">La tua richiesta</h2><button type="button" class="vt-tondo" data-fai="chiudi" aria-label="Chiudi">${I.via}</button></header>
        <div class="vt-foglio-corpo">
          <ul></ul>
          <p class="vt-vuota">Qui trovi i pezzi che aggiungi. Apri un pezzo e premi "Aggiungi alla richiesta".</p>
          <form class="vt-modulo" data-modulo="richiesta">
            <p class="vt-totale"></p>
            <label>Nome<input name="nome" maxlength="80" autocomplete="name" required></label>
            <label>Telefono o email<input name="contatto" maxlength="120" autocomplete="tel" required></label>
            <label>Vuoi aggiungere qualcosa?<textarea name="nota" rows="2" maxlength="1500"></textarea></label>
            <input class="vt-sito" name="sito" tabindex="-1" autocomplete="off" aria-hidden="true">
            <details class="vt-privacy"><summary>Usiamo questi dati solo per risponderti. <span>Leggi l'informativa</span></summary><div></div></details>
            <p class="vt-errore" role="alert"></p>
            <button type="submit" class="vt-oro">Invia la richiesta</button>
            <button type="button" class="vt-piano" data-fai="whatsapp">Scrivi su WhatsApp</button>
          </form>
        </div>
        <div class="vt-fatto hidden"><svg class="vt-spunta" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" pathLength="1"/><path d="M20 33l8.5 8.5L45 25" pathLength="1"/></svg><h3></h3><p></p><button type="button" class="vt-piano" data-fai="fatto-whatsapp">Avvisaci anche su WhatsApp</button><button type="button" class="vt-oro" data-fai="chiudi">Continua a guardare</button></div>
      </aside>
      <button type="button" class="vt-cesta hidden" data-fai="richiesta">${I.lista}<span>Richiesta</span><b>0</b></button>
      <div class="vt-avviso hidden" role="status"></div>`;

    // ---------- Entrare e uscire ----------
    /** Esce e poi si nasconde: chi legge lo stato lo trova già chiuso (classe "via"). */
    function nascondi(e, frames, ms = 200) {
      if (!aperto(e)) return;
      e.classList.add('via');
      const a = M.anima(e, frames, { duration: ms, easing: M.VIA, fill: 'forwards' });
      e.__uscita = () => { e.__uscita = null; e.classList.add('hidden'); e.classList.remove('via'); if (a) a.cancel(); };
      M.finita(a, () => { if (e.__uscita) e.__uscita(); });
    }
    // Riaperto mentre usciva: si chiude il conto e si riparte
    const mostra = (e) => { if (e.__uscita) e.__uscita(); e.classList.remove('hidden', 'via'); };
    // Con una scheda aperta la pagina sotto non scorre, e resta al suo posto
    const blocca = (si) => { radice.classList.toggle('ferma', si); if (!fonte.inApp) segnaHtml.classList.toggle('vt-bloccata', si); };

    // Un titolo che cambia sale parola per parola
    function titolo(t) {
      const h = q('.vt-scena h1');
      if (h.dataset.testo === t) return;
      h.dataset.testo = t;
      h.classList.toggle('lungo', t.length > 24);
      h.setAttribute('aria-label', t);
      h.innerHTML = t.split(' ').map((w) => `<span class="vt-parola"><span>${esc(w)}</span></span>`).join(' ');
      h.querySelectorAll('.vt-parola > span').forEach((w, i) => M.anima(w, [{ transform: 'translateY(108%) rotate(4deg)' }, { transform: 'none' }], { duration: 620, delay: 40 + i * 55, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }));
    }

    // ---------- Testi ----------
    const compat = (p, n = 1) => { const { primo, altri } = T.inTesta(p, st.marca, st.modello); return primo ? T.testo([primo].concat(altri), n) : ''; };
    const quanti = (n) => (n === 1 ? '1 pezzo' : `${n} pezzi`);
    const prezzo = (p) => soldi(p.prezzo) || 'Prezzo su richiesta';
    const dimensioni = (p) => p.misure || (p.giro && p.giro.box ? p.giro.box.slice(0, 3).map((v) => G.cifra(v)).join(' × ') + ' mm' : '');
    let avviso = 0;
    function dillo(t) { const a = q('.vt-avviso'); a.textContent = t; a.classList.remove('hidden'); clearTimeout(avviso); avviso = setTimeout(() => nascondi(a, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(12px) scale(.96)' }], 180), 2600); }

    // ---------- Elenco ----------
    function visibili() {
      const cerca = T.testoDaCercare(st.q).split(' ').filter(Boolean);
      const scelti = fonte.link() && !st.marca && !st.q && !st.tutte ? fonte.link().pezzi || [] : [];
      const l = pezzi().filter((p) => {
        if (scelti.length) return scelti.includes(p.id);
        if (!T.vaBene(p, st.marca, st.modello)) return false;
        const testo = T.testoDaCercare([p.name, p.brand, p.model, T.ricerca(p), dimensioni(p), p.descrizione].filter(Boolean).join(' '));
        return cerca.every((c) => testo.includes(c));
      });
      const bello = (p) => (p.giro ? 0 : p.foto ? 1 : 2);
      return l.sort((a, b) => (scelti.length ? scelti.indexOf(a.id) - scelti.indexOf(b.id) : 0) || bello(a) - bello(b) || String(a.name).localeCompare(String(b.name), 'it'));
    }

    function testata() {
      const a = fonte.azienda();
      const l = fonte.link();
      q('.vt-marchio img').src = a.logo;
      q('.vt-marchio strong').textContent = a.nome;
      q('.vt-esci').classList.toggle('hidden', !fonte.esci);
      q('[data-fai="tema"]').classList.toggle('hidden', !fonte.tema);
      q('.vt-per').textContent = l && l.nome ? `Per ${l.nome}` : '';
      q('.vt-chi').textContent = a.chi || '';
      const tel = String(a.telefono || '').replace(/[^\d+]/g, '');
      q('.vt-contatti').innerHTML = [a.telefono && `<a href="tel:${esc(tel)}">${esc(a.telefono)}</a>`, a.email && `<a href="mailto:${esc(a.email)}">${esc(a.email)}</a>`, a.citta && `<span>${esc(a.citta)}</span>`].filter(Boolean).join('');
      radice.querySelectorAll('.vt-privacy > div').forEach((d) => { d.innerHTML = informativa(a); });
      q('.vt-piede span').textContent = a.nome;
      q('.vt-piede span:last-child').textContent = 'Prezzi indicativi, confermati con il preventivo.';
      radice.querySelectorAll('[data-fai="whatsapp"],[data-fai="fatto-whatsapp"]').forEach((b) => b.classList.toggle('hidden', !a.whatsapp));
    }

    function domanda() {
      const l = fonte.link();
      const sua = !!(l && l.marca && l.marca === st.marca && (l.modello || '') === st.modello);
      const scelti = !!(l && (l.pezzi || []).length);
      titolo(scelti ? 'Ecco i pezzi per te.' : sua ? `Ricambi per ${[l.marca, l.modello].filter(Boolean).join(' ')}` : 'Che macchina hai?');
      q('.vt-sotto').textContent = (l && l.messaggio) || (scelti || sua ? 'Aprine uno per girarlo e leggere le misure.' : fonte.azienda().sottotitolo || 'Scegli marca e modello: ti mostriamo i ricambi che vanno bene.');
    }

    function scelte() {
      domanda();
      const tutti = pezzi();
      const marche = T.marche(tutti);
      const molte = marche.length > 10 && !st.tutteMarche;
      const mostrate = molte ? marche.filter((m, i) => i < 9 || m === st.marca) : marche;
      const modelliPrima = q('.vt-modelli').textContent;
      q('.vt-marche').innerHTML = mostrate.map((m) => `<button type="button" data-marca="${esc(m)}" aria-pressed="${st.marca === m}">${esc(m)}</button>`).join('') +
        (molte ? '<button type="button" class="vt-altre" data-fai="altre-marche">Altre marche</button>' : '');
      const mod = st.marca ? T.modelli(tutti, st.marca) : [];
      q('.vt-modelli').innerHTML = mod.length ? mod.map((m) => `<button type="button" data-modello="${esc(m)}" aria-pressed="${st.modello === m}">${esc(m)}</button>`).join('') : '';
      q('.vt-modelli').classList.toggle('hidden', !mod.length);
      if (mod.length && q('.vt-modelli').textContent !== modelliPrima) [...q('.vt-modelli').children].slice(0, 14).forEach((b, i) => M.anima(b, [{ opacity: 0, translate: '-12px 0' }, { opacity: 1, translate: '0 0' }], { duration: 280, delay: i * 24, easing: M.ESCE, fill: 'backwards' }));
    }

    const immagini = new Map(); // id → promessa, perché la griglia si ridisegna spesso
    function immagine(p) {
      if (!immagini.has(p.id)) immagini.set(p.id, (async () => (p.giro ? { url: await fonte.immagine(p.id), resa: true } : { url: '', resa: false }))().then(async (r) => (r.url ? r : { url: p.foto ? await fonte.foto(p.id, 0) : '', resa: false })).catch(() => ({ url: '', resa: false })));
      return immagini.get(p.id);
    }

    // Le carte si riusano: filtrando si spostano, senza ricaricare le immagini
    const carte = new Map();
    function carta1(p) {
      const segno = JSON.stringify([p.name, p.prezzo, p.pronto, p.giro, p.foto]);
      let c = carte.get(p.id);
      if (!c || c.dataset.segno !== segno) {
        c = document.createElement('article');
        c.className = 'vt-pezzo';
        Object.assign(c.dataset, { id: p.id, segno });
        c.innerHTML = `<button type="button" class="vt-tocca" data-apri="${esc(p.id)}" aria-label="${esc(p.name)}"></button>
          <div class="vt-ripiano"><span class="vt-segnaposto">${I.cubo}</span></div>
          <div class="vt-etichetta"><h3>${esc(p.name)}</h3><p></p><p class="vt-riga"><strong>${esc(prezzo(p))}</strong>${p.pronto ? '<span class="vt-si">Pronto</span>' : ''}</p></div>`;
        carte.set(p.id, c);
      }
      c.querySelector('.vt-etichetta p').textContent = compat(p) ? 'Per ' + compat(p) : '';
      return c;
    }

    let vista = null;
    function griglia() {
      const l = visibili();
      const tot = pezzi().length;
      const lk = fonte.link();
      const scelti = lk && (lk.pezzi || []).length && !st.marca && !st.q && !st.tutte;
      const dove = [st.marca, st.modello].filter(Boolean).join(' ');
      q('.vt-titolo h2').textContent = st.q ? `${quanti(l.length)} per "${st.q.trim()}"` : dove ? `${quanti(l.length)} per ${dove}` : scelti ? quanti(l.length) : 'Tutti i pezzi';
      q('[data-fai="azzera"]').classList.toggle('hidden', !(dove || st.q || (scelti && l.length < tot)));
      if (vista) vista.disconnect();
      const box = q('.vt-griglia');
      const prima = box.childElementCount > 0;
      const sposta = M.flip(box, '.vt-pezzo', (c) => c.dataset.id);
      const sotto = q('.vt-misura').getBoundingClientRect().top;
      vista = new IntersectionObserver((e) => e.forEach((x) => { if (x.isIntersecting) { vista.unobserve(x.target); riempi(x.target); } }), { rootMargin: '500px' });
      box.replaceChildren(...l.map(carta1));
      for (const c of box.children) if (!c.dataset.piena) vista.observe(c);
      completa();
      if (prima) {
        sposta();
        // Mentre le carte si spostano possono uscire dal foglio, e quello che c'è sotto sale con loro
        box.classList.add('muove');
        clearTimeout(st.muove);
        st.muove = setTimeout(() => box.classList.remove('muove'), 620);
        const d = sotto - q('.vt-misura').getBoundingClientRect().top;
        if (Math.abs(d) > 4 && Math.abs(d) < innerHeight * 1.5) for (const x of [q('.vt-misura'), q('.vt-piede')]) M.anima(x, [{ translate: `0 ${d}px` }, { translate: '0 0' }], { duration: 460, easing: 'cubic-bezier(.3,.9,.25,1)' });
      } else M.entra([...box.children], { verso: 1, lato: 'y', distanza: 34, passo: 70, ritardo: 60 });
      const vuoto = q('.vt-stato');
      vuoto.classList.toggle('hidden', !!l.length || !tot);
      if (!l.length && tot) vuoto.innerHTML = `<h3>Questo pezzo non è ancora in vetrina</h3><p>Descrivicelo: se si può stampare, te lo facciamo.</p><button type="button" class="vt-oro" data-fai="su-misura">Chiedilo su misura</button>`;
      palco(l);
    }

    // L'ultima riga si completa con ripiani vuoti: la griglia resta un foglio intero anche con due pezzi
    function completa() {
      const box = q('.vt-griglia');
      box.querySelectorAll('.vt-libero').forEach((x) => x.remove());
      const n = box.children.length;
      const col = getComputedStyle(box).gridTemplateColumns.split(' ').length;
      for (let i = n % col; n && i && i < col; i++) { const d = document.createElement('div'); d.className = 'vt-libero'; box.append(d); }
    }

    async function riempi(c) {
      const p = pezzo(c.dataset.id);
      if (!p) return;
      const { url, resa } = await immagine(p);
      if (!url || !c.isConnected) return;
      const r = c.querySelector('.vt-ripiano');
      const img = new Image();
      img.alt = '';
      img.decoding = 'async';
      img.src = url;
      try { await img.decode(); } catch { return; }
      r.classList.toggle('e-foto', !resa);
      r.replaceChildren(img);
      c.dataset.piena = '1';
      M.anima(img, [{ opacity: 0, transform: 'translateY(10px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: M.ESCE });
      if (resa && conMouse()) sfoglia(c, p);
    }

    // Con il mouse il pezzo gira mentre ci si passa sopra
    function sfoglia(c, p) {
      const r = c.querySelector('.vt-ripiano');
      let telo = null;
      let chiesto = false;
      c.addEventListener('pointerenter', async () => {
        if (chiesto) return;
        chiesto = true;
        const url = await fonte.giro(p.id).catch(() => '');
        if (!url) return;
        const t = new Image();
        t.src = url;
        try { await t.decode(); } catch { return; }
        telo = document.createElement('div');
        telo.className = 'vt-telo';
        telo.style.backgroundImage = `url("${url}")`;
        telo.style.backgroundSize = `${G.COL * 100}% ${Math.ceil(G.N / G.COL) * 100}%`;
        r.append(telo);
      });
      c.addEventListener('pointermove', (e) => {
        if (!telo) return;
        const b = c.getBoundingClientRect();
        const k = ((Math.round((b.left + b.width / 2 - e.clientX) / b.width * G.N * 0.8) % G.N) + G.N) % G.N;
        telo.style.backgroundPosition = `${(k % G.COL) * 100 / (G.COL - 1)}% ${Math.floor(k / G.COL) * 100 / (Math.ceil(G.N / G.COL) - 1)}%`;
        r.classList.add('gira');
      });
      c.addEventListener('pointerleave', () => r.classList.remove('gira'));
    }

    // ---------- Il pezzo in scena ----------
    async function palco(l) {
      // Senza filtri cambia ogni giorno, così la vetrina non apre sempre sullo stesso pezzo
      const belli = l.filter((x) => x.giro);
      // Senza immagini dal 3D ci va la foto di copertina: sul telefono no, lì la prima cosa è la domanda
      const conFoto = l.filter((x) => x.foto);
      const p = belli.length ? belli[st.marca || st.q ? 0 : Math.floor(Date.now() / 864e5) % belli.length] : pezzi().find((x) => x.giro) || conFoto[st.marca || st.q ? 0 : Math.floor(Date.now() / 864e5) % conFoto.length] || pezzi().find((x) => x.foto);
      radice.classList.toggle('senza-palco', !p);
      radice.classList.toggle('palco-foto', !!p && !p.giro);
      if (!p || st.inScena === p.id) return;
      st.inScena = p.id;
      const { url } = await immagine(p);
      if (st.inScena !== p.id) return;
      if (!url) { radice.classList.add('senza-palco'); return; }
      const vecchia = st.scena;
      if (vecchia) M.finita(M.anima(vecchia.nodo, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-9%) scale(.86) rotate(-5deg)' }], { duration: 240, easing: M.VIA, fill: 'forwards' }), () => vecchia.distruggi());
      st.scena = p.giro ? G.crea({ foto: url, box: p.giro.box, nome: p.name }) : quadro(url, p.name);
      const mio = st.scena;
      q('.vt-palco-pezzo').append(mio.nodo);
      M.corri(mio.nodo, 1, 0, 0, (x) => ({ opacity: Math.max(0, Math.min(1, (1 - x) * 1.6)), transform: `translateX(${(9 * x).toFixed(2)}%) scale(${(1 - x * 0.16).toFixed(4)}) rotate(${(5 * x).toFixed(2)}deg)` }), { k: 120, c: 16 });
      const nome = q('.vt-palco-nome');
      nome.innerHTML = `<strong>${esc(p.name)}</strong><span>${esc(dimensioni(p))}</span>`;
      M.anima(nome, [{ opacity: 0, translate: '0 12px' }, { opacity: 1, translate: '0 0' }], { duration: 420, delay: 160, easing: M.ESCE, fill: 'backwards' });
      setTimeout(() => { if (mio === st.scena) mio.misure(true); }, calmo() ? 0 : 420);
      const u = p.giro ? await fonte.giro(p.id).catch(() => '') : '';
      if (mio === st.scena && u) mio.carica(u);
    }
    // Una foto al posto del pezzo che gira
    function quadro(url, nome) {
      const nodo = document.createElement('div');
      nodo.className = 'vt-quadro';
      nodo.append(Object.assign(new Image(), { src: url, alt: nome, draggable: false }));
      return { nodo, misure() {}, carica() {}, distruggi: () => nodo.remove() };
    }

    // ---------- Scheda ----------
    // Da dove parte e dove torna il pezzo: la sua carta nella griglia, o la scena se si è aperto da lì
    let daScena = false;
    function casa(id) {
      const c = carte.get(id);
      const n = daScena ? q('.vt-palco-pezzo') : c && c.isConnected ? c.querySelector('.vt-ripiano') : null;
      if (!n) return null;
      const carta = (daScena ? n : c).getBoundingClientRect();
      const r = n.getBoundingClientRect();
      if (carta.bottom < 40 || carta.top > innerHeight - 40 || !r.width) return null;
      const L = Math.min(r.width, r.height); // l'immagine è quadrata, al centro del suo ripiano
      return { carta, img: { left: r.left + (r.width - L) / 2, top: r.top + (r.height - L) / 2, width: L, height: L }, nodo: daScena ? st.scena && st.scena.nodo : n.querySelector('img') };
    }
    const ritaglio = (r, raggio) => `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round ${raggio}px)`;

    let primaDi = null;
    async function apri(id, { storia = true } = {}) {
      const p = pezzo(id);
      if (!p) return;
      primaDi = document.activeElement;
      st.aperto = id;
      const s = q('.vt-scheda');
      q('#vt-nome').textContent = p.name;
      q('.vt-pronto').textContent = p.pronto ? 'Pronto, lo prendi subito' : 'Lo stampiamo per te';
      q('.vt-pronto').classList.toggle('vt-si', p.pronto);
      q('.vt-prezzo').textContent = prezzo(p);
      q('.vt-descrizione').textContent = p.descrizione || '';
      const { primo, altri } = T.inTesta(p, st.marca, st.modello);
      const tutte = (primo ? [primo] : []).concat(altri);
      q('.vt-monta').innerHTML = tutte.length ? `<h3>Va bene per</h3><ul>${tutte.slice(0, 40).map((x) => `<li>${esc(T.testo([x], 1))}</li>`).join('')}</ul>` : '';
      q('.vt-dim').textContent = dimensioni(p) ? `Misure: ${dimensioni(p)}` : '';
      q('.vt-compra output').textContent = String(st.carta.get(id) || 1);
      q('[data-fai="metti"]').textContent = st.carta.has(id) ? 'Aggiorna la richiesta' : 'Aggiungi alla richiesta';
      q('[data-fai="pdf"]').classList.toggle('hidden', !fonte.pdf);
      q('[data-fai="condividi"]').classList.toggle('hidden', !fonte.condividi);
      const mis = q('[data-fai="misure"]');
      mis.classList.toggle('hidden', !(p.giro && p.giro.box));
      mis.setAttribute('aria-pressed', 'false');
      const grande = q('.vt-grande');
      const min = q('.vt-miniature');
      grande.replaceChildren(Object.assign(document.createElement('span'), { className: 'vt-segnaposto', innerHTML: I.cubo }));
      min.replaceChildren();
      const da = calmo() ? null : casa(id);
      mostra(s);
      s.scrollTop = 0;
      if (da) M.anima(s, [{ clipPath: ritaglio(da.carta, 4) }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: 480, easing: 'cubic-bezier(.3,.9,.2,1)' });
      else M.anima(s, [{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: M.ESCE });
      M.anima(q('.vt-dati'), [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: da ? 90 : 0, easing: 'ease-out', fill: 'backwards' });
      // Della barra in fondo si muovono solo i comandi: il suo fondo resta pieno e copre il testo che ci passa sotto
      [...q('.vt-dati').children].flatMap((x) => (x.matches('.vt-compra') ? [...x.children] : [x])).forEach((x, i) => M.anima(x, [{ opacity: 0, translate: '0 22px' }, { opacity: 1, translate: '0 0' }], { duration: 420, delay: 130 + Math.min(i, 8) * 32, easing: M.ESCE, fill: 'backwards' }));
      if (da) M.anima(q('.vt-tavolo'), [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 140, fill: 'backwards', pseudoElement: '::before' });
      M.anima(q('.vt-strumenti'), [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 260, fill: 'backwards' });
      blocca(true);
      if (conMouse()) q('.vt-chiudi').focus({ preventScroll: true });
      if (storia && fonte.storia !== false) history.pushState({ vetrina: id }, '');
      const prima = await immagine(p);
      if (st.aperto !== id) return;
      if (schedaGiro) schedaGiro.distruggi();
      schedaGiro = null;
      const viste = [];
      const mostraFoto = (url) => { const i = new Image(); i.alt = p.name; i.src = url; i.className = 'vt-vera'; grande.replaceChildren(i); mis.classList.add('hidden'); M.anima(i, [{ opacity: 0, scale: '.97' }, { opacity: 1, scale: '1' }], { duration: 260, easing: M.ESCE }); };
      const mostraGiro = () => { grande.replaceChildren(schedaGiro.nodo); mis.classList.toggle('hidden', !p.giro.box); };
      if (prima.resa) {
        schedaGiro = G.crea({ foto: prima.url, box: p.giro.box, nome: p.name });
        mostraGiro();
        if (da) {
          // Il pezzo vola dalla griglia al tavolo; la sua carta resta vuota finché non torna
          if (da.nodo) da.nodo.style.visibility = 'hidden';
          M.finita(M.vola(schedaGiro.nodo, da.img, schedaGiro.nodo.getBoundingClientRect(), { ritaglia: false, ms: 520, easing: 'cubic-bezier(.3,1.02,.25,1)' }), () => { if (st.aperto !== id && da.nodo) da.nodo.style.visibility = ''; });
          st.vuota = da.nodo;
        }
        viste.push({ url: prima.url, vai: mostraGiro, nome: 'Gira il pezzo' });
        const mio = schedaGiro;
        fonte.giro(id).then((u) => { if (u && mio === schedaGiro) mio.carica(u); }).catch(() => {});
      } else if (prima.url) mostraFoto(prima.url);
      for (let n = 0; n < Math.min(p.foto || 0, 8); n++) {
        const u = await fonte.foto(id, n).catch(() => '');
        if (st.aperto !== id) return;
        if (u) viste.push({ url: u, vai: () => mostraFoto(u), nome: `Foto ${n + 1}` });
      }
      if (viste.length > 1) min.replaceChildren(...viste.map((v, k) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', v.nome);
        b.setAttribute('aria-pressed', String(k === 0));
        const i = new Image();
        i.alt = '';
        i.src = v.url;
        b.append(i);
        b.addEventListener('click', () => { min.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); v.vai(); });
        return b;
      }));
    }

    function chiudiFoglio(tirato) {
      if (!tirato) nascondi(q('.vt-foglio'), telefono() ? [{ transform: 'none' }, { transform: 'translateY(103%)' }] : [{ transform: 'none', opacity: 1 }, { transform: 'translateX(70px)', opacity: 0 }], 220);
      else { q('.vt-foglio').classList.add('hidden'); }
      nascondi(q('.vt-velo'), [{ opacity: 1 }, { opacity: 0 }], 220);
    }
    function chiudiScheda(id, tirato) {
      const s = q('.vt-scheda');
      const g = schedaGiro;
      schedaGiro = null;
      const vuota = st.vuota;
      st.vuota = null;
      const da = calmo() ? null : casa(id);
      const fine = () => {
        if (vuota) vuota.style.visibility = '';
        if (g) g.distruggi();
        const c = carte.get(id);
        if (da && !daScena && c) M.anima(c.querySelector('.vt-etichetta'), [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
      };
      if (!da) { nascondi(s, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(26px)' }], 190); setTimeout(fine, calmo() ? 0 : 190); return; }
      if (tirato) {
        // Lasciata dal dito: si rimpicciolisce da dov'è fino alla sua carta
        const c = da.carta;
        const k = c.width / innerWidth;
        nascondi(s, [
          { transform: s.style.transform || 'none', opacity: 1, borderRadius: s.style.borderRadius || '0px' },
          { opacity: 1, offset: 0.55 },
          { transform: `translate(${c.left + c.width / 2 - innerWidth / 2}px,${c.top + c.height / 2 - innerHeight / 2}px) scale(${k})`, opacity: 0, borderRadius: `${24 / k}px` }
        ], 300);
        s.style.borderRadius = '';
        setTimeout(fine, 300);
        return;
      }
      const vola = g && g.nodo.isConnected && s.scrollTop < 40;
      if (vola) {
        g.misure(false);
        g.raddrizza(300);
        M.vola(g.nodo, da.img, g.nodo.getBoundingClientRect(), { ritaglia: false, ms: 380, verso: -1, easing: 'cubic-bezier(.4,.1,.2,1)' });
      }
      for (const x of [q('.vt-dati'), q('.vt-strumenti'), q('.vt-chiudi')]) M.anima(x, [{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' });
      const tavolo = M.anima(q('.vt-tavolo'), [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards', pseudoElement: '::before' });
      nascondi(s, [{ clipPath: 'inset(0px 0px 0px 0px round 0px)' }, { clipPath: ritaglio(da.carta, 4) }], 380);
      const uscita = s.__uscita;
      s.__uscita = () => { for (const x of [q('.vt-dati'), q('.vt-strumenti'), q('.vt-chiudi')]) x.getAnimations().forEach((y) => y.cancel()); if (tavolo) tavolo.cancel(); fine(); uscita(); };
    }
    function chiudi({ storia = true, tirato = false } = {}) {
      const foglio = aperto(q('.vt-foglio'));
      const scheda = aperto(q('.vt-scheda'));
      if (foglio) chiudiFoglio(tirato); else if (scheda) {
        const id = st.aperto;
        st.aperto = null;
        blocca(false);
        chiudiScheda(id, tirato);
        daScena = false;
      } else return false;
      if (!aperto(q('.vt-scheda'))) blocca(false);
      if (storia && fonte.storia !== false && history.state && history.state.vetrina) history.back();
      if (primaDi && primaDi.isConnected && conMouse()) primaDi.focus({ preventScroll: true });
      return true;
    }

    // ---------- Richiesta ----------
    function carta() {
      const l = [...st.carta].map(([id, n]) => ({ p: pezzo(id), n })).filter((x) => x.p);
      const tot = l.reduce((s, x) => s + (Number(x.p.prezzo) || 0) * x.n, 0);
      const senza = l.some((x) => !(Number(x.p.prezzo) > 0));
      const n = l.reduce((s, x) => s + x.n, 0);
      for (const b of radice.querySelectorAll('.vt-richiesta b, .vt-cesta b')) b.textContent = String(n);
      q('.vt-richiesta').classList.toggle('piena', n > 0);
      st.quanti = n;
      cesta();
      q('.vt-foglio ul').innerHTML = l.map(({ p, n: k }) => `<li data-id="${esc(p.id)}"><div><strong>${esc(p.name)}</strong><small>${esc([compat(p), prezzo(p)].filter(Boolean).join(', '))}</small></div><div class="vt-qta"><button type="button" data-carta="-1" aria-label="Uno in meno">−</button><output>${k}</output><button type="button" data-carta="1" aria-label="Uno in più">+</button></div></li>`).join('');
      q('.vt-vuota').classList.toggle('hidden', !!l.length);
      q('[data-modulo="richiesta"]').classList.toggle('hidden', !l.length);
      q('.vt-totale').innerHTML = tot ? `<strong>${esc(soldi(tot))}</strong><span>${senza ? 'più i pezzi con prezzo su richiesta' : 'totale indicativo'}</span>` : '<span>Ti mandiamo il prezzo con il preventivo.</span>';
      return l;
    }
    // Quando la testata è scorsa via, la richiesta resta a portata in basso
    let testataVista = true;
    function cesta() {
      const c = q('.vt-cesta');
      const si = st.quanti > 0 && !testataVista;
      if (si === aperto(c)) return;
      if (!si) { nascondi(c, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(90px) scale(.9)', opacity: 0 }], 200); return; }
      mostra(c);
      M.corri(c, 110, 0, 0, (y) => ({ transform: `translateY(${y.toFixed(1)}px)` }), { k: 260, c: 22 });
    }
    new IntersectionObserver((e) => { testataVista = e[e.length - 1].isIntersecting; cesta(); }).observe(q('.vt-richiesta'));

    // Il pezzo aggiunto salta nella richiesta
    function lancia(da, src) {
      cesta();
      const dove = testataVista ? q('.vt-richiesta') : q('.vt-cesta');
      const colpo = () => M.anima(dove, [{ scale: '1' }, { scale: '1.12' }, { scale: '1' }], { duration: 360, easing: 'cubic-bezier(.3,1.6,.5,1)' });
      if (!da || !src || !M.pieno()) { colpo(); return; }
      const lato = Math.min(da.width, 220);
      const a = dove.getBoundingClientRect();
      const v = document.createElement('div');
      v.className = 'vt-lancio';
      v.innerHTML = '<img alt="">';
      v.firstChild.src = src;
      Object.assign(v.style, { left: `${da.left + da.width / 2 - lato / 2}px`, top: `${da.top + da.height / 2 - lato / 2}px`, width: `${lato}px`, height: `${lato}px` });
      radice.append(v);
      const dx = a.left + a.width / 2 - (da.left + da.width / 2);
      const dy = a.top + a.height / 2 - (da.top + da.height / 2);
      // Di lato va costante, in alto rallenta e poi cade: insieme fanno un arco
      M.anima(v, [{ translate: '0 0' }, { translate: `${dx}px 0` }], { duration: 560, easing: 'cubic-bezier(.4,.1,.7,.9)', fill: 'forwards' });
      M.finita(M.anima(v.firstChild, [
        { transform: 'translateY(0) scale(1)', opacity: 1, easing: 'cubic-bezier(.2,.7,.5,1)' },
        { transform: `translateY(${Math.min(0, dy) * 0.4 - 46}px) scale(.72) rotate(-8deg)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(.5,0,.8,.5)' },
        { transform: `translateY(${dy}px) scale(.14) rotate(14deg)`, opacity: 0.5 }
      ], { duration: 560, fill: 'forwards' }), () => { v.remove(); colpo(); });
    }

    const testoRichiesta = (r) => [`Ciao ${fonte.azienda().nome}, vorrei un preventivo${r && r.codice ? ` (${r.codice})` : ''}:`, '', ...carta().map(({ p, n }) => `${n} × ${p.name}${compat(p) ? ` per ${compat(p)}` : ''}`), ...(r && r.nota ? ['', r.nota] : [])].join('\n');
    const whatsapp = (t) => window.open(`https://wa.me/${String(fonte.azienda().whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(t)}`, '_blank', 'noopener');

    let ultima = null;
    async function invia(form) {
      const d = Object.fromEntries(new FormData(form));
      const misura = form.dataset.modulo === 'misura';
      const errore = form.querySelector('.vt-errore');
      errore.textContent = '';
      if (misura && !d.nota.trim() && !st.extra.foto.length) { errore.textContent = 'Scrivi che pezzo è, o aggiungi una foto.'; form.elements.nota.focus(); return; }
      const r = { nome: d.nome, contatto: d.contatto, nota: d.nota, macchina: d.macchina || '', misure: d.misure || '', sito: d.sito, foto: misura ? st.extra.foto.map((x) => x.b64) : [], pezzi: misura ? [] : carta().map(({ p, n }) => ({ pubId: p.id, nome: p.name, qta: n })) };
      if (misura && !r.nota.trim()) r.nota = 'Pezzo su misura: vedi le foto.';
      const b = form.querySelector('[type="submit"]');
      const era = b.textContent;
      b.disabled = true;
      b.textContent = 'Invio…';
      try {
        const esito = await fonte.invia(r);
        ultima = { testo: misura ? `Ciao ${fonte.azienda().nome}, vi ho mandato una richiesta (${esito.codice}): ${r.nota}` : testoRichiesta({ codice: esito.codice, nota: r.nota }) };
        if (misura) { form.reset(); st.extra.foto = []; fotoNuove(); } else st.carta.clear();
        try { localStorage.setItem('pv_vetrina_cliente', JSON.stringify({ nome: d.nome, contatto: d.contatto })); } catch { /* si riscrive la prossima volta */ }
        if (fonte.inApp) { try { localStorage.removeItem('pv_vetrina_cliente'); } catch { /* niente da togliere */ } form.reset(); }
        carta();
        mostra(q('.vt-foglio'));
        mostra(q('.vt-velo'));
        q('.vt-foglio-corpo').classList.add('hidden');
        q('.vt-fatto').classList.remove('hidden');
        blocca(true);
        [...q('.vt-fatto').children].slice(1).forEach((x, i) => M.anima(x, [{ opacity: 0, translate: '0 18px' }, { opacity: 1, translate: '0 0' }], { duration: 420, delay: 260 + i * 60, easing: M.ESCE, fill: 'backwards' }));
        q('.vt-fatto h3').textContent = `Ricevuta, ${d.nome.trim().split(/\s+/)[0]}.`;
        q('.vt-fatto p').innerHTML = `Ti rispondiamo a <strong>${esc(d.contatto)}</strong>. Il codice della tua richiesta è <strong>${esc(esito.codice)}</strong>.`;
      } catch (err) { errore.textContent = (err && err.message) || 'Non è partita. Controlla la connessione e riprova.'; } finally { b.disabled = false; b.textContent = era; }
    }

    function fotoNuove() {
      q('.vt-foto-nuove').replaceChildren(...st.extra.foto.map((f, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', `Togli la foto ${i + 1}`);
        const im = new Image();
        im.alt = '';
        im.src = 'data:image/jpeg;base64,' + f.b64;
        b.append(im);
        b.addEventListener('click', () => { st.extra.foto.splice(i, 1); fotoNuove(); });
        return b;
      }));
      q('.vt-carica').classList.toggle('hidden', st.extra.foto.length >= 3);
    }
    // Le foto partono già ridotte: bastano 1280 punti per capire un pezzo
    async function aggiungiFoto(files) {
      for (const f of [...files].slice(0, 3 - st.extra.foto.length)) {
        try {
          const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
          const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
          const c = document.createElement('canvas');
          c.width = Math.round(bmp.width * k);
          c.height = Math.round(bmp.height * k);
          c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
          st.extra.foto.push({ b64: c.toDataURL('image/jpeg', 0.8).split(',')[1] });
        } catch { dillo('Questa foto non si apre: provane un\'altra.'); }
      }
      fotoNuove();
    }

    // ---------- Comandi ----------
    const scegli = (marca, modello) => { st.marca = marca; st.modello = modello; st.q = ''; st.tutte = !marca; q('.vt-cerca input').value = ''; scelte(); griglia(); };
    const vaiA = (e) => e.scrollIntoView({ behavior: calmo() ? 'auto' : 'smooth', block: 'start' });
    const FAI = {
      su: () => { chiudi(); radice.scrollTo({ top: 0, behavior: calmo() ? 'auto' : 'smooth' }); window.scrollTo({ top: 0, behavior: calmo() ? 'auto' : 'smooth' }); },
      tema: () => fonte.tema(), esci: () => fonte.esci(), chiudi: () => chiudi(),
      'altre-marche': () => { st.tutteMarche = true; scelte(); },
      azzera: () => scegli('', ''),
      scena: () => { daScena = true; apri(st.inScena); },
      'su-misura': () => { vaiA(q('.vt-misura')); if (st.marca) q('[name="macchina"]').value = [st.marca, st.modello].filter(Boolean).join(' '); },
      misure: (b) => { const si = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(si)); if (schedaGiro) schedaGiro.misure(si); },
      condividi: () => fonte.condividi(st.aperto), pdf: () => fonte.pdf(st.aperto),
      metti: (b) => { st.carta.set(st.aperto, Number(q('.vt-compra output').textContent) || 1); carta(); b.textContent = 'Aggiunto'; const im = q('.vt-grande img'); const r = im && im.getBoundingClientRect(); setTimeout(() => { const src = im && im.currentSrc; chiudi(); lancia(r, src); }, calmo() ? 0 : 160); },
      richiesta: () => {
        carta();
        try { const c = !fonte.inApp && JSON.parse(localStorage.getItem('pv_vetrina_cliente') || 'null'); if (c) for (const f of radice.querySelectorAll('.vt-modulo')) for (const k of ['nome', 'contatto']) if (!f.elements[k].value) f.elements[k].value = c[k] || ''; } catch { /* si scrive a mano */ }
        primaDi = document.activeElement;
        q('.vt-foglio-corpo').classList.remove('hidden');
        q('.vt-fatto').classList.add('hidden');
        mostra(q('.vt-foglio'));
        mostra(q('.vt-velo'));
        blocca(true);
      },
      whatsapp: () => whatsapp(testoRichiesta({ nota: q('[data-modulo="richiesta"] [name="nota"]').value })),
      'fatto-whatsapp': () => { if (ultima) whatsapp(ultima.testo); }
    };
    radice.addEventListener('click', (e) => {
      const b = e.target.closest('button,[data-fai]');
      if (!b) return;
      if (b.dataset.fai) FAI[b.dataset.fai](b);
      else if (b.dataset.marca !== undefined) scegli(st.marca === b.dataset.marca ? '' : b.dataset.marca, '');
      else if (b.dataset.modello !== undefined) scegli(st.marca, st.modello === b.dataset.modello ? '' : b.dataset.modello);
      else if (b.dataset.apri) apri(b.dataset.apri);
      else if (b.dataset.qta) { const o = q('.vt-compra output'); const n = Math.max(1, Math.min(999, Number(o.textContent) + Number(b.dataset.qta))); if (n !== Number(o.textContent)) M.anima(o, [{ opacity: 0, translate: `0 ${10 * Number(b.dataset.qta)}px` }, { opacity: 1, translate: '0 0' }], { duration: 200, easing: M.ESCE }); o.textContent = String(n); } else if (b.dataset.carta) {
        const id = b.closest('li').dataset.id;
        const n = (st.carta.get(id) || 0) + Number(b.dataset.carta);
        if (n > 0) st.carta.set(id, Math.min(999, n)); else st.carta.delete(id);
        carta();
      }
    });
    let largo = 0;
    new ResizeObserver(() => { const w = q('.vt-griglia').clientWidth; if (w && w !== largo) { largo = w; completa(); } }).observe(q('.vt-griglia'));
    let attesa = 0;
    q('.vt-cerca input').addEventListener('input', (e) => { clearTimeout(attesa); attesa = setTimeout(() => { st.q = e.target.value; if (st.q) { st.marca = ''; st.modello = ''; scelte(); } griglia(); }, 140); });
    q('.vt-cerca input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); vaiA(q('.vt-corpo')); } });
    q('.vt-carica input').addEventListener('change', (e) => { aggiungiFoto(e.target.files); e.target.value = ''; });
    radice.addEventListener('submit', (e) => { e.preventDefault(); invia(e.target); });
    radice.addEventListener('vt-chiudi', () => chiudi({ tirato: true }));
    radice.querySelectorAll('.vt-scheda, .vt-foglio').forEach(M.ascolta);
    const tasti = (e) => { if (e.key === 'Escape' && radice.isConnected && !radice.classList.contains('hidden') && !document.querySelector('.modal-backdrop:not(.hidden),.lightbox:not(.hidden)') && chiudi()) { e.stopPropagation(); e.preventDefault(); } };
    document.addEventListener('keydown', tasti, true);
    if (fonte.storia !== false) window.addEventListener('popstate', () => chiudi({ storia: false }));

    function disegna({ nuovi = false } = {}) {
      if (nuovi) { immagini.clear(); carte.clear(); }
      testata();
      const l = fonte.link();
      // Il link arriva dopo il primo disegno: la sua macchina si sceglie una volta sola, se il cliente non ha già scelto
      if (l && !st.linkVisto) {
        st.linkVisto = true;
        if (l.marca && !st.marca && !st.q) { st.marca = l.marca; st.modello = l.modello || ''; }
      }
      scelte();
      griglia();
      carta();
    }
    /** 0 = com'era all'inizio, 1 = il cliente ha guardato, 2 = ha scritto o scelto qualcosa. */
    function usata() {
      const scritto = [...radice.querySelectorAll('.vt-modulo input:not([type="file"]):not(.vt-sito),.vt-modulo textarea')].some((c) => c.value.trim());
      if (st.carta.size || st.extra.foto.length || scritto) return 2;
      return st.marca || st.q || st.aperto || radice.scrollTop > 60 || aperto(q('.vt-foglio')) || radice.querySelector('details[open]') ? 1 : 0;
    }
    function azzera() {
      radice.querySelectorAll('details[open]').forEach((d) => { d.open = false; });
      ultima = null;
      Object.assign(st, { marca: '', modello: '', q: '', tutte: false, tutteMarche: false, linkVisto: false, inScena: '' });
      st.carta.clear();
      st.extra.foto = [];
      while (chiudi({ storia: false }));
      for (const e of radice.querySelectorAll('.via')) if (e.__uscita) e.__uscita();
      radice.querySelectorAll('form').forEach((f) => f.reset());
      q('.vt-cerca input').value = '';
      fotoNuove();
      if (st.scena) { st.scena.distruggi(); st.scena = null; }
      immagini.clear();
    }
    /** Al posto dei pezzi: caricamento o un problema */
    function stato(titolo, testo, bottone, fai) {
      const s = q('.vt-stato');
      s.classList.remove('hidden');
      s.innerHTML = `<h3>${esc(titolo)}</h3><p>${esc(testo)}</p>${bottone ? `<button type="button" class="vt-oro">${esc(bottone)}</button>` : ''}`;
      if (bottone) s.querySelector('button').addEventListener('click', fai);
    }
    return { disegna, apri, chiudi, azzera, usata, stato, dillo };
  }

  // Sul telefono la scheda e la richiesta si chiudono tirandole giù
  const manda = (el) => el.dispatchEvent(new CustomEvent('vt-chiudi', { bubbles: true }));
  const chiuso = (el) => !aperto(el);
  const stretta = () => matchMedia('(max-width: 860px)').matches;
  M.foglio({ sel: '.vt-foglio', giu: true, quando: telefono, chiuso, velo: (el) => el.parentElement.querySelector('.vt-velo'), chiudi: manda });
  const posa = (y) => `translateY(${(y * 0.7).toFixed(1)}px) scale(${(1 - Math.min(0.16, Math.max(0, y) / 2600)).toFixed(4)})`;
  M.foglio({
    sel: '.vt-scheda', giu: true, quando: stretta, chiuso, chiudi: manda, subito: true,
    segui(el, y, p, asse, ritorno) {
      if (ritorno) { M.corri(el, ritorno.da, 0, ritorno.v, (x) => ({ transform: posa(x), borderRadius: `${Math.min(30, Math.max(0, x) / 3)}px` }), { k: 380, c: 34 }); el.style.borderRadius = ''; return; }
      el.style.transform = posa(y);
      el.style.borderRadius = `${Math.min(30, Math.max(0, y) / 3)}px`;
    }
  });

  return { monta, soldi, informativa };
})();
