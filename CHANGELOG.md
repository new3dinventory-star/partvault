# Novità di PartVault Studio

Le versioni, dalla più recente. Come si installa e si aggiorna è nel [README](README.md).

---

# PartVault Studio v10.0.0: Ordini, Magazzino, Progetti

## Novità v10.0.0 (script Google invariato: resta la `v9.8.0`, **non va ripubblicato**)

**Ordini**
- **Un ordine può avere più pezzi**, con un solo cliente, una data e un totale. L'elenco è diviso in *In ritardo, Da consegnare, In lavorazione, Da iniziare*; toccando un ordine il dettaglio si apre di fianco, senza lasciare l'elenco.
- **Prima lo scaffale, poi la stampa.** Per ogni pezzo l'app propone quelli liberi in magazzino e manda in stampa solo i mancanti. Il numero si cambia a mano.
- **Il riferimento si crea da solo**, una sigla casuale come `ORD-K7M3`. Si può cambiare, ma non può essere uguale a quello di un altro ordine. Il numero d'ordine del cliente ha il suo campo a parte.
- *Da stampare*: la coda per stampante. Lo stesso pezzo per più clienti è un lavoro solo, con quanti piatti si risparmiano e *Avvia insieme*.
- Si può **consegnare in più volte**. Un ordine consegnato passa da solo nello *Storico*: non c'è più niente da archiviare.
- I Kit si fanno e si aggiungono nella finestra dell'ordine.
- "Cliente / Commessa" adesso è **Cliente**.

**Magazzino, una sezione sua**
- *Pezzi*: a scaffale, **impegnati** (hanno già un ordine) e **liberi**, posizione e scorta minima. *Rifai le scorte* prepara l'ordine con tutto quello che manca.
- *Bobine*: i filamenti sono qui. Schede più compatte, divise per materiale, e tabella rifatta: una riga per filamento, che si apre sulle singole bobine e si ordina da ogni colonna.
- *Movimenti*: entrate e uscite di pezzi e bobine nello stesso registro, con filtri ed esportazione CSV.
- *Inventario*: si conta un posto alla volta, anche in più riprese. Quello che esce o entra mentre conti viene tenuto in conto.

**Ogni bobina ha una sigla davvero unica**
- Prima il codice veniva da marca, tipo e colore, e due bobine potevano averlo uguale. Ora è una sigla casuale corta, senza lettere che si confondono, e una già usata viene rifiutata.
- **I codici che hai già restano validi.** Se due bobine hanno lo stesso, lo tiene la più vecchia e l'altra riceve una sigla nuova: *Magazzino → Bobine* dice quali etichette ristampare. La vecchia etichetta viene ancora riconosciuta finché non segni la ristampa.

**Tutte le sezioni**
- "Ricambi" torna a chiamarsi **Progetti**.
- Stesso linguaggio ovunque: numeri in alto che fanno anche da filtro, tabelle uguali, un solo pulsante d'oro per pagina. Rivisti anche tablet e telefono.
- Il "+" fa la cosa giusta per la sezione in cui sei. È sparito il menu "Nuovo Kit / Nuovo ricambio" che restava visibile in fondo alla pagina.

**Correzioni**
- Le etichette salvate come immagine uscivano con un QR sbagliato ("undefined").
- Dashboard: su telefono e tablet l'ora di fine stampa non viene più tagliata dai pulsanti.
- GitHub: aggiornate le azioni dei workflow; un nuovo caricamento ferma le prove di quello precedente, invece di mettersi in fila.

**Per chi modifica il codice**
- Nuovi `sigle.js`, `conti_ordini.js` (funzioni pure), `ordini_vista.js`, `ordine_modulo.js`, `magazzino_vista.js`, `sezioni.css`. Prove: `tests/sigle.test.js`, `tests/ordini.test.js`, `tests/e2e_ordini.js`.

> **Si può aggiornare un dispositivo alla volta.** Chi resta alla 9.8 vede un ordine con più pezzi come più righe, e può continuare a lavorarci.

---

# PartVault Studio v9.8.0: password, tasto Indietro, base più solida

## Novità v9.8.0 (script Google `v9.8.0`: **da ripubblicare**)

**Password al posto del PIN**
- Si entra con una **password** (almeno 8 caratteri, non solo numeri). Il vecchio PIN vale un'ultima volta, poi l'app chiede di sostituirlo. Il PIN di fabbrica 1234 non esiste più.
- **Decidi tu ogni quanto chiederla:** *Impostazioni → Accesso → Chiedi la password*, da "A ogni apertura" a "Mai su questo dispositivo". Si conta da quando smetti di usare l'app, quindi non interrompe chi lavora. All'inizio è 8 ore. Vale per il singolo dispositivo.
- *Blocca* e l'uscita dalla Vista Cliente la chiedono sempre.
- **Password dimenticata:** si rientra con la SECRET_KEY dello script Google e se ne crea una nuova.

**Dispositivi del team**
- Ogni dispositivo riceve **una chiave sua**. In *Impostazioni → Accesso* c'è l'elenco, con l'ultimo uso, e *Scollega* toglie l'accesso a uno solo.
- La password del team la controlla lo script Google: non viaggia, non sta nel catalogo su Drive e non è nel codice invito. L'impronta del vecchio PIN viene cancellata dal catalogo.
- Cambiando password si possono scollegare tutti gli altri dispositivi con una spunta.

**Tasto Indietro**
- Chiude quello che è aperto, poi torna alla sezione di prima, poi alla Dashboard. Da lì avvisa, e si esce solo premendo ancora. Vale per Android, per il gesto dal bordo su iPhone e per la freccia del browser.

**Correzioni**
- Archivio e Ordini con molte schede si disegnano un blocco alla volta: con 2000 ricambi l'Archivio passa da circa 50.000 elementi a 1.200.
- Il "+" sul telefono sparisce appena scorri in giù, così non copre le schede.
- *Impostazioni → Accesso, team e backup → Registro dei problemi*: gli errori di salvataggio, sync e stampante che prima passavano in silenzio.
- App desktop: ricorda il certificato della stampante Bambu. Se un altro apparecchio risponde al suo posto, il codice di accesso non parte finché non confermi.

**Per chi modifica il codice**
- `app.js` è diviso in 12 file (`base.js`, `ordini.js`, `filamenti.js`, `scheda.js`...): come si parlano è spiegato in cima a `base.js`. Accesso e tasto Indietro stanno in `accesso.js` e `indietro.js`.
- `package-lock.json` e `Cargo.lock` fissano le versioni delle dipendenze.
- `npm test` esegue anche il vero script Google con Drive simulato (`tests/bridge.test.js`), l'accesso e il tasto Indietro (`tests/e2e_accesso.js`) e controlla che i file si trovino tra loro (`tests/moduli.test.js`).
- Dopo una modifica a `apps_script_bridge.gs`: `npm run embed-bridge`.

> **Aggiorna tutti i dispositivi.** Uno rimasto alla 9.7 continua a sincronizzare, ma se deve rientrare il suo PIN non vale più.

---

# PartVault Studio v9.7.0: pezzi su misura

## Novità v9.7.0 (Bridge Google Apps Script invariato `v9.6.0`)

**Dalle misure al pezzo**
- *Nuovo ricambio → Crealo dalle misure*: scegli il tipo, scrivi le misure prese col calibro e ottieni il file da stampare. Si apre anche con Ctrl+K, *Pezzo su misura*.
- Sei tipi: **boccola, distanziale, puleggia, tappo per tubo, paracolpo, pomello**.
- Il **gioco** lo aggiunge l'app: *Forzato, Preciso, Scorrevole, Largo*. Le quote sul disegno sono quelle del pezzo stampato.
- Il disegno in sezione cambia mentre scrivi; toccando una quota si va al suo campo. C'è anche la vista 3D.
- Le misure che non stanno in piedi vengono segnalate sotto al campo, con il valore minimo che serve.

**La scheda si compila da sola**
- *Crea la scheda* allega il `.3mf`, mette la copertina e scrive nome, ingombro, peso e tempo stimati e costi. Resta da scegliere la marca.
- *Cambia misure*, dalla scheda, riparte dalle misure di allora e fa una revisione nuova con scritto cosa è cambiato. Peso e tempo corretti a mano non si toccano.
- Il file si può anche solo scaricare, in `.3mf` o `.stl`.

**Da sapere**
- Peso, tempo e costo sono stime: quelli veri li dà Bambu Studio.
- Il motore geometrico (cartella `cad/`, circa 700 KB) si scarica al primo uso, poi funziona anche senza rete.
- Vanno caricati anche la cartella `cad/` e i file `pezzi.js`, `pezzi_motore.js`, `pezzi_ricette.js`.

---

# PartVault Studio v9.6.0: un ricambio per più attrezzi, piatti, stampe fallite

## Novità v9.6.0 (Bridge Google Apps Script `v9.6.0`: da ripubblicare solo se usi la vetrina pubblica)

**Un ricambio, più attrezzi**
- Nella scheda c'è *Va bene anche per*: marca e modello di ogni altro attrezzo che monta lo stesso pezzo. Con il modello vuoto vale per tutta la marca.
- Il ricambio si trova da ognuno di quegli attrezzi: ricerca, filtri, Listino PDF, Vista Cliente e vetrina pubblica. Codice e cartella su Drive restano quelli della marca principale.

**Pezzi per piatto**
- Due campi facoltativi nella scheda: *Pezzi per piatto* e *Tempo a piatto pieno*. Il primo si può stimare dalle misure. Un `.3mf` già affettato con più copie dello stesso pezzo li compila da solo.
- Gli ordini diventano piatti: "3 piatti, 5 h 20", con un pulsante per finire ognuno. Corrente e usura si dividono tra i pezzi del piatto; se le hai scritte a mano, restano le tue.
- Con la stampante Bambu collegata, finito un piatto l'ordine resta in stampa sul successivo invece di passare a *Pronto*.
- Le schede senza questi due campi funzionano come prima.

**Quando sarà pronto**
- L'ordine dice giorno e ora, contando la coda della stampante e l'orario in cui c'è qualcuno per cambiare piatto (8-20, si cambia in *Impostazioni*). Se arriva dopo la consegna richiesta, avvisa.
- La coda per stampante in Dashboard segue le urgenze, non più solo l'ordine di arrivo.

**Stampe fallite**
- *Fallita* chiede a che punto era e perché, propone i grammi buttati e li toglie dalla bobina. L'ordine si ristampa o torna in coda.
- Si può scrivere cosa cambiare: l'app lo ricorda al prossimo avvio di quel ricambio.
- Ogni scheda tiene il conto (quante su quante, grammi, costo, motivo). Lo *Storico* ha il totale del periodo.

**Correzioni**
- I minuti a due cifre del tempo di stampa non sono più tagliati su computer.
- *Apri* dopo l'archiviazione portava a volte alla bacheca invece che allo Storico.
- Tariffe cambiate nelle Impostazioni: Dashboard e Ordini si aggiornano subito.

> **Aggiorna tutti i dispositivi.** Uno rimasto alla 9.5 non conosce i campi nuovi. Se salva una scheda, gli altri li rimettono alla sincronizzazione.

---

# PartVault Studio v9.5.0: magazzino a movimenti, storico, copie automatiche

## Novità v9.5.0 (Bridge Google Apps Script invariato `v9.4.0`: non serve ripubblicarlo)

**Magazzino a movimenti**
- Ogni carico e scarico è una riga: quanto, perché, chi, quando e quanto resta. Si vede da *Movimenti*, accanto alla giacenza di un ricambio o nel menu di una bobina.
- **Due dispositivi che scalano insieme ora contano tutti e due.** Prima uno dei due scarichi andava perso. Lo stesso ordine chiuso su due dispositivi conta invece una volta sola.
- Carico, scarico e conteggio si registrano anche a mano, con il motivo (*Venduti al banco*, *Stampa fallita*, *Inventario*...).
- Per ogni scheda restano le ultime 25 righe e comunque tutte quelle degli ultimi 60 giorni.

**Storico ordini**
- *Ordini → Storico* mostra gli ordini chiusi: cosa, a chi, a quanto, mese per mese. Compaiono anche quelli archiviati con le versioni precedenti.
- **Riordina** rimette in coda lo stesso ordine, con cliente, quantità e prezzo di allora. Si può esportare in CSV.

**Copie automatiche**
- Una a settimana, su questo dispositivo (le ultime 5) e su Drive, nella cartella *Copie di sicurezza* (le ultime 10). Si trovano in *Impostazioni*, vicino al backup.
- Da ogni copia si può **tornare indietro** o **recuperare solo quello che manca**, per esempio un ricambio eliminato per sbaglio con le sue foto.
- Contengono i dati, non le foto e i file 3D, che sono già su Drive uno per uno. PIN e chiavi non ci sono.
- Il backup .zip contiene ora anche numero WhatsApp e sottotitolo della vetrina.

**Più comodo in officina**
- Sul telefono i pulsanti principali rispondono su almeno 44 pixel, anche dove il disegno è più piccolo.
- **Riconosci bobina** non blocca più lo schermo: i calcoli girano in un file a parte (`spool_worker.js`).
- In Ordini non compare più "1 filtro" quando non ce ne sono.

> **Aggiorna tutti i dispositivi.** Un dispositivo rimasto alla 9.4 continua a funzionare e a sincronizzarsi, ma i suoi carichi e scarichi arrivano come "nuovo totale" e non si sommano agli altri.

---

# PartVault Studio v9.4.1: correzioni

## Novità v9.4.1 (Bridge Google Apps Script invariato `v9.4.0`: non serve ripubblicarlo)

**Telefono**
- **Il "+" degli Ordini risponde sempre.** Dopo aver salvato un ordine l'avviso di conferma lo copriva per circa 5 secondi e si prendeva il tocco. Ora gli avvisi stanno in alto e non bloccano ciò che hanno sotto.
- **L'app non lavora più di continuo a riposo:** nella 9.4.0 la barra di navigazione si ridisegnava 60 volte al secondo, consumando batteria.
- **Indietro** chiude Riconosci bobina, Trova il colore, il pannello rapido, la finestra Kit e il menu del "+", invece di uscire dall'app.

**Dati**
- **Sostituisci tutto da backup** funziona anche con la sync attiva: vale il backup, anche su Drive e sugli altri dispositivi. Prima dice quante schede verranno eliminate e salva una copia dell'archivio. Il backup contiene ora anche i modelli di Kit.
- **Stesso codice su due dispositivi:** se due persone creano un ricambio prima di sincronizzarsi, restano tutti e due. Il secondo prende il codice libero successivo, con i suoi file e i suoi ordini, e l'app lo dice.
- **Codici:** quello di una scheda eliminata non si riusa. Se una scheda cambia codice, ordini, Kit e preventivo la seguono (anche quelli rimasti indietro con le versioni precedenti). Eliminando un ricambio con ordini aperti l'app avvisa.
- **Finestre aperte da prima:** salvando si scrive solo ciò che hai cambiato. Giacenze, grammi e stati arrivati nel frattempo restano.
- **Riaprire un ordine** chiuso con *+N Stock* toglie i pezzi aggiunti: richiudendolo non si contano due volte.
- **Una bobina finita e riempita** dal modulo torna disponibile.

**Ordini e preventivi**
- Un preventivo nuovo parte vuoto; riaprendo lo stesso restano quantità, prezzi e cliente.
- Il prezzo di un modello di Kit vale per un kit e si moltiplica per la quantità.
- Il doppio clic su *Salva* o *Invia in coda* non crea doppioni.
- Esc, clic fuori e Indietro con un ordine, una bobina o un Kit a metà chiedono conferma.

**Riconosci bobina**
- Impara solo parole che distinguono davvero un'etichetta, e la memoria da sola non basta più per dire "è questa". Ciò che aveva imparato con la 9.4.0 si azzera.
- Dopo *Altra bobina* aspetta che cambi l'inquadratura prima di scattare.
- *Un'altra uguale* copia anche posizione e soglia.

**Per chi modifica il codice**
- `npm test` comprende `tests/e2e_dati.js`: una verifica per ogni correzione di questa versione.

---

# PartVault Studio v9.4.0: nuovo aspetto e nuovo riconoscimento bobine

## Novità v9.4.0 (Bridge Google Apps Script `v9.4.0`: da ripubblicare per leggere le etichette con Gemini)

**Riconosci bobina, rifatto da zero**
- **Fotocamera a tutto schermo** che dice una cosa sola da correggere ("Avvicinati un po'", "Fermo così") e scatta da sola. Va bene anche una foto dalla galleria, trascinata o incollata.
- **L'etichetta viene trovata, raddrizzata e letta sul telefono**, senza internet e senza chiave: il lettore (cartella `ocr/`, circa 7 MB) si scarica al primo uso.
- **Quattro esiti chiari:** è questa, quale di queste, bobina nuova (con il modulo già compilato), etichetta non leggibile. L'app dice "è questa" solo quando marca, materiale e colore tornano, e mostra perché.
- **Impara:** se scegli tu la bobina, la volta dopo quell'etichetta la riconosce. Ogni dato letto si corregge con un tocco; il colore si indica toccando il filo nella foto.
- **Codici Bambu:** tutti i 342 codici ufficiali a 5 cifre. Prima l'app ne interpretava bene 51.
- **Gemini** (facoltativo) ora trascrive soltanto l'etichetta e il confronto lo fa l'app. Prima la risposta arrivava spesso tagliata.

**Aspetto**
- Nuovo stile oro e blu notte, chiaro e scuro, su telefono, tablet e computer: tutte le schermate, le finestre, la vista cliente e la vetrina pubblica. Un solo carattere, Archivo.
- **Dashboard:** le stampe in corso mostrano il pezzo che cresce strato su strato, con tempo rimasto e ora di fine (dalla stampante Bambu, altrimenti stimati da quando l'ordine passa in *In stampa*).
- **Bobine disegnate** con il filo che resta davvero; nella pesata si riempiono mentre scrivi.
- **Animazioni** in tutta l'app: foto che si depositano a strati, foto che vola dalla scheda al dettaglio, ordini che cambiano colonna, tema che si apre a cerchio. In *Impostazioni → Generale* si possono ridurre o spegnere.
- Stampe e PDF sono identici a prima.

**Correzioni**
- Da telefono e tablet *Modifica scheda* nel pannello rapido apriva la finestra **dietro** al pannello.
- La sezione Archivio con 1000 ricambi si apre in circa un quarto di secondo (prima quasi uno).
- La scheda *Copertine dai file 3D* in Dashboard, già scritta ma mai mostrata, ora compare quando ci sono ricambi con un file 3D e senza foto.

**Per chi modifica il codice**
- `look.css` (solo schermo) vince su `app.css`, che sta in un livello CSS: niente più `!important`. `motion.js` contiene le animazioni.
- `spool_engine.js` (calcoli, senza interfaccia), `spool_codes.js` (codici Bambu), `spool_recognizer.js` (schermata).
- `npm test` prova anche il riconoscimento: `tests/spool_engine.test.js` e `tests/e2e_bobine.js`.

---

# PartVault Studio v9.3.22 — Correzioni & Prove Automatiche

## Novità v9.3.22 (solo correzioni — Bridge Google Apps Script invariato `v9.3.13`)

**Dati**
- **Sync:** ordini, bobine e stampanti aggiunti mentre PartVault scriveva su Drive non spariscono più. Giacenze e schede cambiate nello stesso momento arrivano su Drive da sole.
- **Bambu Lab:** un ordine si collega alla stampa solo se il **codice ricambio è nel nome del file** (es. `PAN-MON-001_Boccola.3mf`). Prima un file estraneo poteva chiudere l'ordine di un cliente, aumentare lo stock e scalare la bobina.
- **Fine stampa:** gli ordini dei clienti e quelli da più pezzi passano a **Pronto**; stock e filamento si aggiornano quando confermi con *+N Stock* o *Consegnato*. Si chiude da solo unicamente l'ordine di magazzino da 1 pezzo.
- **Prezzi:** il preventivo inviato in coda mantiene prezzi e sconto. Modificare un ordine non riporta più il prezzo di listino.
- **"Completato" dalla finestra ordine** scala il filamento e registra la data, come il pulsante *Consegnato*.
- **Kit:** consegnando un pezzo preso *Da stock* cala lo scaffale e non il filamento.

**Interfaccia**
- **"+ Nuovo Kit / Bundle"** torna ad aprirsi.
- **Catalogo fotografico** visibile (era coperto da regole CSS più vecchie), su due colonne nel telefono. Per l'elenco c'è la vista Tabella.
- **Dashboard:** urgenze leggibili, ordinate per scadenza e con l'ordine che si apre al clic. Tolto il falso avviso "Errore imprevisto".
- **Card ordini** con pulsanti allineati, foto del pannello rapido visibile su telefono, pulsante del filamento funzionante.
- **Filamenti bassi:** stesso numero nel menu, in Dashboard e nelle notifiche.

**Prove automatiche**
- `npm test` controlla il codice (ESLint), la sync tra due dispositivi e l'uso reale nel browser: Kit, preventivi, modifiche durante la sync, stampante Bambu simulata, schermate.
- Su GitHub girano a ogni push (`.github/workflows/tests.yml`) e prima di creare gli installer: **se una prova fallisce, la Release non esce**.
- Sul tuo PC, la prima volta: `npm install` e poi `npx playwright install chromium`.

---

# PartVault Studio v9.3.21 — Evoluzione Visiva: Catalogo Fotografico, Sala Controllo & Editor a 4 Schede

## Novità v9.3.21 (Bridge Google Apps Script invariato `v9.3.13`)
- **Catalogo Ricambi fotografico + Pannello laterale rapido:** card alleggerite con foto protagonista e sole informazioni essenziali (codice, pillola stock, materiale con swatch, prezzo e `+ Coda`). Cliccando una card si apre il pannello laterale sticky (foglio dal basso su tablet/telefono) con stepper stock immediato, riepilogo economico (prezzo/costo/margine), filamento collegato, link CAD/3MF/F3D, **Apri `.3mf` in Bambu Studio**, Anteprima 3D, Modifica scheda ed Etichetta QR.
- **Dashboard "Sala Controllo":** sezione hero Bambu Lab Live con percentuale grande (`tabular-nums`), tempo residuo, pillole temperature ugello/piatto e **pallini reali degli slot AMS**; sotto, griglia operativa focalizzata su **Urgenze & scadenze vicine**, **Da consegnare**, **Coda per stampante**, **Sotto scorta** e **Filamenti bassi**, con statistiche secondarie separate in fondo.
- **Editor Ricambio a 4 Schede:** modale organizzato in **Generale & Foto**, **Stampa & Costi**, **File 3D & Revisioni** e **Stock & Note** con passaggio automatico alla scheda corretta se manca un campo obbligatorio al salvataggio.
- **Rifinitura Design System (tema scuro e chiaro):** raggi, ombre, gerarchia tipografica, spaziatura e contrasti uniformati su tutte le viste incluso il Preventivatore.

---

# PartVault Studio v9.3.20 — Parco Macchine & Ordini in Kit / Bundle

## Novità v9.3.20 — Redesign *Impostazioni → Stampanti* ("Parco Macchine")
- **Card "Parco Macchine" pulite:** al posto della vecchia lista grezza con input sparsi e form fisso in fondo, ogni stampante ora è una card pulita con pallino di stato live LAN, specifiche (piatto, diametro ugello, W, usura, IP), barra manutenzione con reset rapido e azioni ordinate (**Configura**, **Bambu LAN**, menu **⋯** con *Predefinita*, *Duplica*, *Riconnetti LAN*, *Elimina*).
- **Riepilogo Parco Macchine in testata:** numero stampanti, macchine collegate in LAN, ore stampate totali e stato manutenzione a colpo d'occhio.
- **Modale di configurazione a 3 schede (`#printer-modal`):**
  - **Generale & Piatto:** selezione modello rapido con compilazione automatica di volume X/Y/Z, potenza (W) e usura (€/stampa), più diametro ugello montato (`0.2` / `0.4` / `0.6` / `0.8 mm`) e note macchina.
  - **Manutenzione:** barra avanzamento, preset rapidi intervallo (`150h` / `300h` / `500h` / `Off`), ore dal reset, data ultimo tagliando e checklist interattiva dei controlli.
  - **Bambu Lab LAN:** IP, Seriale, Access Code mascherato senza trigger del gestore password di Chrome (`pv-secret-input`), stato connessione live, tasto **Riconnetti** e toggle automazioni coda.

## Novità v9.3.19 — Ordini in Kit / Bundle
- **Card Kit aggregata nella Bacheca Ordini** con mini-anteprime sovrapposte, barra componenti pronti, checklist interattiva interna, prezzo unico del Kit, modelli Kit salvabili e prelievo intelligente **Da stock** per i ricambi già a scaffale.

---

# PartVault Studio v9.3.18 — Filamenti "Scaffale"

## Novità v9.3.18 — Filamenti "Scaffale" (Bridge invariato `v9.3.13`)

**Nuova grafica della sezione**
- **Numeri in alto**: kg a scaffale, valore del magazzino filamenti (con costo medio al kg), filamenti da riordinare e riordini in arrivo. "Da riordinare" e "In arrivo" sono anche filtri: un tocco e la lista si riduce, un secondo tocco torna a tutto.
- **Una sola riga di comandi**: materiali a sinistra, ordinamento e vista a destra. Riconosci bobina, Etichette QR, Esporta CSV e Affidabilità per marca sono nel menu **⋯ Altro**.
- **Card "scaffale"**: ogni filamento ha una card con il suo colore come fascia, il materiale, i kg totali e un pallino per ogni bobina (riempito quanto la bobina; bordo giallo = in uso; tratteggiato = finita). Le card sotto scorta o finite hanno bordo e targhetta colorati.
- **Pannello di dettaglio**: toccando una card si apre a destra (su schermi larghi resta fermo mentre scorri) oppure come foglio dal basso su tablet e telefono. Contiene: riepilogo, + Bobina, Riordina/Acquista, affidabilità, elenco bobine, storico acquisti, ricambi che usano quel filamento e note tecniche.
- **Righe bobina pulite**: in vista resta solo **Usa**. Pesa, Etichetta QR e Modifica sono nel menu **⋯** della riga.
- Su telefono le card sono su due colonne. Esc o il tasto indietro chiudono prima il menu, poi il pannello.

**Gestione bobine**
- **Bobine raggruppate per filamento**: tutte le bobine dello stesso marca, materiale e colore stanno nella stessa card, con il totale.
- **Bobina in uso scelta da te** con "Usa". Quando chiudi un ordine il filamento si scala da quella bobina; se finisce, il resto passa alla successiva dello stesso filamento. **Annulla** ripristina tutte le bobine toccate.
- **Dettaglio acquisto per bobina**: data, fornitore (con suggerimenti) e prezzo pagato. Il costo €/kg si calcola da solo.
- **Acquisto multiplo**: "Bobine acquistate: 3" crea tre bobine con codici progressivi legate allo stesso acquisto.
- **Avviso doppioni**: se registri un filamento che hai già, l'app te lo dice e aggiunge la bobina allo stesso filamento.
- **Scorte valutate sul filamento intero**: Dashboard, avvisi, controllo prima della stampa e menu di scelta guardano la somma delle bobine. Una bobina mezza vuota con due sigillate accanto non fa più scattare l'allarme.
- **CSV**: nuove colonne In Uso, Data Acquisto, Fornitore, Prezzo Pagato. La vista Tabella resta una riga per bobina.
- **Compatibilità**: i nuovi dati viaggiano dentro ogni bobina, quindi la sincronizzazione con dispositivi ancora alla 9.3.17 non perde nulla.

## Novità v9.3.17 (solo correzioni, nessuna funzione nuova — Bridge invariato `v9.3.13`)
- **"▶ Avvia" sulla card ordine non faceva nulla (dalla v9.3.15):** il controllo pre-stampa (bobina esaurita o insufficiente, pezzo fuori dal piatto) era andato perso nel redesign e il passaggio a "In stampa" si bloccava con un errore invisibile. Ripristinato dalla v9.3.14.
- **Bobine: "Associa codice a barre" e "Ricarica rapida" non salvavano** (chiamavano una funzione inesistente): ora salvano e sincronizzano.
- **Nessuna perdita delle ultime modifiche se il salvataggio locale fallisce:** quando IndexedDB non accetta una scrittura, il dato va in localStorage. Prima, alla riapertura, veniva letta la copia vecchia di IndexedDB e le modifiche sparivano; ora vince sempre la copia più recente.
- **iPhone/iPad e standby:** se il browser chiude la connessione al database mentre l'app è in background, PartVault la riapre e ripete l'operazione invece di fallire fino al ricaricamento.
- **Avvio protetto:** se l'archivio locale non è leggibile, compare una schermata chiara con "Ricarica PartVault" invece di partire "vuota" (con il rischio di salvare dati vuoti sopra quelli veri) o di restare a metà.
- **Errori visibili:** un errore imprevisto ora mostra un avviso invece di far fallire un pulsante in silenzio. Se lo spazio del browser è pieno compare un avviso dedicato.
- **Niente più avviso di Chrome "Cambia la password… violazione dei dati" allo sblocco:** PIN, chiave del Bridge e chiave Gemini non sono password di un sito, ma erano campi password, così il gestore password di Chrome li controllava nelle liste di password rubate (un PIN corto come 1234 c'è sempre) e proponeva di salvarli. Ora sono campi con caratteri nascosti che Chrome non tratta come password.
- **Correzioni grafiche (verifica su desktop, portatile, tablet e telefono, tema chiaro e scuro):**
  - Il banner "Installa PartVault" non copre più "Salva ricambio", "Salva ordine", "Salva filamento" e i pulsanti della scheda articolo: resta sotto finestre e schede e sparisce quando una scheda è aperta; in fondo alle pagine c'è spazio per far uscire l'ultimo contenuto da sotto il banner.
  - Gli avvisi (toast) non finiscono più sotto il banner (desktop) o sotto il pulsante tondo "Scansiona" (telefono).
  - La pillola "N filtri" nella ricerca non si sovrappone più a "Ctrl+K" né al testo digitato.
  - Nomi lunghi (clienti sulle card della Bacheca Ordini, ricambi in "Sotto scorta" / "Da consegnare" della Dashboard) terminano con "…" invece di uscire dalla card.
  - Timeline "Coda per stampante": "Ora" non si sovrappone più all'etichetta del giorno.
  - Telefono: nell'editor il titolo non è più ridotto a "N…".
  - Impostazioni → Stampanti: a larghezze medie i pulsanti vanno sotto invece di schiacciare la riga.
  - Contrasto testo/sfondo portato sopra la soglia di leggibilità ("Urgente" nel tema scuro, pillola filtri, "Riordina", etichette stampanti).
- **Aggiornamenti PWA più sicuri:** i file indispensabili (HTML, JS, CSS) devono scaricarsi tutti; se la rete cade a metà, l'aggiornamento viene rimandato e resta la versione precedente completa. Prima poteva installarsi una versione incompleta che offline non partiva.

## Novità v9.3.16 (zero modifiche al Bridge `v9.3.13`)
- **Aggiornamento in 1 clic dell'App Desktop (Windows e macOS):** 20 secondi dopo l'avvio e poi ogni 6 ore PartVault controlla le Release di GitHub. Se c'è una versione nuova compare in basso l'avviso **"Aggiornamento disponibile — PartVault X.Y.Z"** con *Novità*, *Più tardi* e **Installa ora**: download con barra di avanzamento, verifica della firma, installazione e riavvio automatico. Si aggiornano insieme interfaccia e motore Rust (Bambu Lab LAN). I dati locali, il PIN e la configurazione Drive restano intatti.
- **Impostazioni → Generale → App Desktop & aggiornamenti:** versione installata, stato, pulsante *Controlla aggiornamenti* e opzione per disattivare il controllo automatico.
- **Sicurezza:** ogni pacchetto è firmato con la tua chiave privata (Secrets di GitHub). L'app installa solo pacchetti la cui firma corrisponde alla chiave pubblica incorporata, quindi nessun altro può distribuire aggiornamenti ai PC dell'officina.
- **Release a prova di errore:** `npm run bump -- X.Y.Z` aggiorna la versione in tutti i file. Il workflow si ferma se il tag non coincide con la versione e pubblica la Release (cioè l'aggiornamento) solo quando Windows e macOS sono entrambi pronti.
- Se l'avviso compare quando la finestra è nascosta nel tray, arriva anche una notifica di sistema (una volta per versione).
- Nella PWA (browser/telefono) non cambia nulla: lì gli aggiornamenti restano gestiti dal Service Worker.

## Storico v9.3.15 — Redesign Completo Scheda Ordini & Coda di Stampa

## Novità v9.3.15 (Base Desktop `v9.3.14-fix` invariata lato Rust — zero modifiche al Bridge `v9.3.13`)
- **3 modalità di vista nella scheda Ordini (`#view-queue`):**
  - **Bacheca (Kanban):** colonne più pulite senza badge stato ridondanti, **totali in testata** (`ordini · ore · grammi`), pulsante rapido `+` in *In coda* e drop-zone evidenziata.
  - **Per cliente (Ordini raggruppati):** riunisce automaticamente gli articoli con stesso **Rif. Ordine** (assegnato anche inviando un multi-articolo dal Preventivatore!) o stesso cliente, mostrando valore totale (€), prima scadenza, barra avanzamento (`X/Y pronti`), avvio rapido in blocco e pulsante **Copia stato** pronto per WhatsApp.
  - **Tabella compatta:** vista densa da banco/PC con cambio stato inline, avvisi scarsa bobina e azioni rapide.
- **Nuovi dati operativi (100% retrocompatibili con Google Drive `printQueue`):**
  - **Priorità** (`Normale` / `Alta` / `Urgente`) con ordinamento automatico e bordo colorato.
  - **Data di consegna / scadenza** con badge automatici (`Scaduto · Xg`, `Oggi`, `Domani`, data breve) e chip rapidi nel modale (`Oggi`, `Domani`, `+3 gg`, `+7 gg`).
  - **Rif. Ordine** opzionale per raggruppare commesse multi-pezzo.
  - **Controllo filamento live:** mostra i grammi richiesti (`qty × peso`) direttamente sulla card e segnala in rosso se la bobina assegnata non basta.
  - **Valore economico (€)** per ordine e KPI **Valore attivi** / **Urgenti / scad.** / **Carico & filo**.
- **Card pulite (Regola del 2+1) & Telemetria Bambu Lab live:**
  - Eliminate le 5 azioni affollate per card: resta **1 azione primaria** (`▶ Avvia` / `✓ Pronto` o `+N Stock` + `Consegnato` sui pronti) + menu **`⋯`** con tutte le azioni secondarie (*Modifica*, *Apri scheda*, *Duplica / Riordina*, *Sposta*, *Elimina*). Lo swipe mobile di `pwa.js` resta pienamente funzionante.
  - Sulle card *In stampa* assegnate a una Bambu Lab collegata compare la **barra live** (`Live 64% · L142/220 · rest. 38m`) aggiornata sul posto da `bambu_bridge.js`.
- **Nuovo modale Ordine (`#queue-modal`):** striscia riepilogo live in cima (*Tempo totale*, *Filamento stimato vs residuo*, *Valore €*), anteprima miniatura del ricambio, suggerimenti clienti già usati (`datalist`), stepper quantità `− / +`, priorità a bottoni e pulsante **Duplica**.

---

## Storico v9.3.14 — App Desktop Nativa (Tauri v2) + Bambu Lab Live LAN

## Novità v9.3.14 (Zero modifiche al Bridge Google Apps Script `v9.3.13`)
- **Vera App Desktop Windows (`.exe`/`.msi`) e macOS (`.dmg`) basata su Tauri v2 (`src-tauri/`):**
  - Un solo repository fa sia da **PWA GitHub Pages** (per iPhone/Android/browser) sia da **App Desktop nativa** (~12 MB) compilata automaticamente nel cloud tramite **GitHub Actions** (`.github/workflows/build-tauri.yml`) senza dover installare Rust sul tuo PC.
  - **System Tray & Notifiche Native:** chiudendo la finestra PartVault resta in background nell'area di notifica a seguire le stampanti e invia notifiche Windows/Mac a fine stampa, pausa filamento o errore HMS.
  - **Zero attriti da browser:** in modalità Desktop il Service Worker viene saltato automaticamente e i link esterni si aprono nel browser di sistema.
- **Collegamento Bambu Lab Live LAN mantenendo Bambu Handy 100% attivo (`src-tauri/src/bambu.rs`, `bambu_bridge.js`):**
  - Client **MQTT 3.1.1 over TLS (porta `8883`) in sola lettura** compatibile con certificati self-signed su IP LAN: leggi percentuale, layer, tempo residuo, temperature, errori HMS e **slot AMS (colore, materiale, RFID %)** direttamente nella Dashboard senza attivare la Modalità Solo LAN.
  - **Automazione coda anti-falsi-completamenti:** avanza automaticamente da *In coda → In stampa* all'avvio reale e, al passaggio *RUNNING → FINISH*, chiude l'ordine in coda, incrementa lo stock, scala i grammi dalla bobina e somma le ore manutenzione sulla stampante (filtrando gli stati `FINISH` residui all'accensione).
  - **Ristampa `.3mf` in 1 clic:** nella Scheda Articolo compaiono **`Invia a Bambu Connect`** (`bambu-connect://import-file`) e **`Apri in Studio`** per aprire direttamente il file affettato senza doverlo esportare a mano.
  - **Access Code locale:** IP e Seriale si salvano nel profilo stampante (*Impostazioni → Stampanti*), mentre l'Access Code resta salvato solo su questo dispositivo (nella memoria locale dell'app, chiave `pv_bambu_secrets_v1`) senza mai finire sul JSON condiviso di Google Drive. **Nota:** l'Access Code non è cifrato: chi ha accesso al profilo utente del PC può leggerlo e, dalla stessa rete, collegarsi alla stampante. Sui PC condivisi tienine conto; se serve, l'Access Code si può rigenerare dal menu della stampante.
- **Correzioni di stabilità e sicurezza (`src-tauri/src/mqtt.rs`, `bambu.rs`, `lib.rs`):**
  - **Lettura MQTT a prova di interruzione:** i byte ricevuti dalla stampante vengono accumulati in un buffer e un report viene elaborato solo quando è completo. Prima, se il ping di keepalive (ogni 20 s) scattava a metà di un report, parte dei dati andava persa e il collegamento si disallineava, con disconnessioni periodiche e il rischio di perdere il passaggio `RUNNING → FINISH` che chiude l'ordine in coda.
  - **Riconnessione rapida:** dopo una sessione riuscita il ritardo di riconnessione riparte da 3 s invece di restare a 30 s.
  - **Solo file 3D:** *Apri in Studio* accetta solo `.3mf`, `.stl` e `.gcode` (e *Invia a Bambu Connect* solo `.3mf` valido); qualsiasi altro tipo di file viene rifiutato prima di essere scritto su disco o aperto.
  - **Solo link web:** l'apertura dei link esterni dall'app desktop è limitata a `http://` e `https://`.
  - Test del parser MQTT: `cargo test` nella cartella `src-tauri/`.

## Storico v9.3.13 — Instant App Engine & AI Vision v3.1

## Novità v9.3.13 (Include aggiornamento Bridge Apps Script `v9.3.13`)
- **Instant App Engine (reattività da app nativa — `platform.js`, `index.html`, `app.js`, `pwa.js`, `app.css`):**
  - **Avvio istantaneo reale:** rimossa l'attesa artificiale di `1.100 ms` sullo splash screen (`pwa.js`), parallelizzate tutte le letture iniziali (`PartDB.open()`, impostazioni, tassonomia, filamenti, stampanti e coda) con `Promise.all` (`app.js`) e aggiunti `<link rel="preload">` per i 3 pesi principali del font locale `FiraSans`.
  - **Lazy-loading on-demand (`window.PVLazy`):** rimossi **254 KB** di moduli pesanti dal caricamento iniziale (`qr_decoder.js`, `barcode1d.js`, `color_matcher.js`, `spool_recognizer.js`, `client_card_share.js`) e caricati al primo tap direttamente dalla cache locale del Service Worker in ~15 ms tramite stub trasparenti.
  - **Zero `MutationObserver` globale su `document.body`:** sostituito l'osservatore `subtree: true` che scattava a ogni modifica DOM con osservatori mirati sui soli 3 overlay fissi + hook `PVSyncThemeColor`.
  - **Viste "calde" (dirty-flag) & Batch IDB Prefetch:** cambiare tab verso una vista già renderizzata e invariata ha ora costo DOM zero; il catalogo carica blocchi rapidi da **24 card** precaricando le copertine in **1 sola transazione IndexedDB** (`PartDB.getFilesBatch`).
  - **Alleggerimento GPU mobile:** `contain: layout style` sulle card e rimozione dei `backdrop-filter: blur` sovrapposti su smartphone (`≤ 760 px`) per scroll e fogli fluidi a 60 fps.
- **AI Vision v3.1 & Fix reali su Riconosci Bobina (`spool_recognizer.js`, `drive_sync.js`, `apps_script_bridge.gs` `v9.3.13`):**
  - **Piena risoluzione su Foto & Congela:** conservato un buffer HD dedicato (`st.fullSourceCanvas` fino a `1600 px`) invece di inviare all'AI/barcode il piccolo canvas anteprima da 360 px.
  - **Barcode live a 1024 px, stage mobile più alto (`38dvh`) e griglia desktop corretta** per il pannello `#pv-spool-rec`.
  - **Stop ai falsi match cromatici prima dello scatto:** stato iniziale pulito finché non si scansiona (con opzione esplicita *"Cerca solo per colore del mirino"*).
  - **`gemini-3.8-flash` + `MEDIA_RESOLUTION_HIGH` + `rawLabelText` + Top-3 candidati + Memoria visiva Foto-vs-Foto:** trascrizione letterale obbligatoria prima del match, selettore onesto Top-3 con conferma in 1 tap (*"È questa"*) e salvataggio di mini-foto di riferimento (`Salva foto ref.`) inviate direttamente a Gemini per confrontare **Foto scattata vs Foto salvata**.

---

## Storico v9.3.12 — Riconosci Bobina Infallibile v3.0

## Novità v9.3.12 (Include aggiornamento Bridge Apps Script `v9.3.12`)
- **Scanner Barcode 1D offline zero-dipendenze (`barcode1d.js` → `window.Barcode1DDecoder`):** legge **EAN-13, UPC-A, EAN-8 e Code128** (anche capovolti, con soglia locale adattiva anti-riflesso e consenso su 2 frame con verifica rigorosa del check-digit) anche su **iPhone Safari, iPad e Firefox** dove `BarcodeDetector` non esiste.
- **Ritaglio HD pixel-esatto al mirino + 5-Frame Anti-Mosso + Tap-to-Focus (`spool_recognizer.js`):**
  - Corretto il disallineamento tra il riquadro giallo `#pv-sr-scan-frame` e il frame video catturato su smartphone in verticale: il ritaglio HD ora coincide esattamente con l'etichetta inquadrata dall'utente.
  - Raffica da 5 frame rapidi per scegliere lo scatto più nitido, **Tap-to-Focus** sullo stage e avviso live **"Poca luce · Accendi Torcia"** in 1 tap quando l'etichetta è troppo scura.
- **AI Vision auto-verificante & multi-angolazione (`spool_recognizer.js`, `drive_sync.js`, `apps_script_bridge.gs` `v9.3.12`):**
  - **Pre-ranking intelligente dell'inventario (fino a 120 bobine):** ordina le bobine per filtro materiale, distanza cromatica $\Delta E$, segnali testuali e disponibilità prima di inviarle a Gemini (preciso anche oltre 300 bobine in archivio).
  - **Colore calibrato nel prompt AI:** invia `#HEX ≈ RAL` misurato dal mirino per non confondere grigi/neri/blu sotto LED d'officina.
  - **Auto-escalation trasparente:** se `gemini-3.5-flash-lite` è incerto (confidenza < 72% o marca/materiale mancanti), rilancia automaticamente una verifica su **`gemini-3.8-flash`** tenendo il risultato più completo.
  - **Scatto `+ 2ª Foto` (multi-angolazione):** per etichette curve o divise su due lati, invia tutte e 3 le immagini (etichetta HD + vista 1 + vista 2) nella stessa chiamata AI.
- **Apprendimento Multi-Alias universale (NFC Bambu Lab RFID + EAN + SKU + QR) & velocità al banco (`app.js`, `spool_recognizer.js`):**
  - Ogni bobina supporta ora un elenco **`aliases[]`** sincronizzato su Drive: il tasto **Ricorda cod.** memorizza barcode EAN, SKU, URL QR e **UID NFC/RFID (incluse le bobine Bambu Lab)** senza sovrascrivere il barcode primario.
  - Nuove azioni rapide **`+1 Bobina`** (ricarica 100% / *Disponibile* in un tap) e **`Altra bobina`** (scansioni in serie senza chiudere la fotocamera).
  - Risolto anche il bug di pulizia stato all'apertura dello scanner (nessuna scheda AI residua dalla scansione precedente).

---

## Storico v9.3.11 — Global UI Polish & Riconosci Bobina 2.0

## Novità v9.3.11 (Include aggiornamento Bridge Apps Script `v9.3.11`)
- **Riconosci Bobina 2.0 (`spool_recognizer.js`, `spoolmandb.js`, `drive_sync.js`, `apps_script_bridge.gs`, `app.js`):**
  1. **Matching AI consapevole del tuo magazzino:** invia a Gemini Vision l'elenco compatto delle bobine presenti in officina (`CODICE | Marca | Materiale | Colore | Posizione | Barcode`) e ottiene il match diretto (`matchedSpoolCode`, `matchConfidence`, `matchReason`) superando differenze linguistiche e abbreviazioni.
  2. **Doppia immagine nella stessa scansione (Etichetta HD + Bobina intera):** cattura il frame anti-mosso, ritaglia e contrasta automaticamente l'area dell'etichetta e la invia insieme alla foto completa del filo e del rocchetto.
  3. **Flusso "Shazam" a 1 tasto + Scheda Decisione:** un solo pulsante principale **Scansiona bobina** (con fallback automatico su OCR locale se sei offline), cassetto richiudibile per gli strumenti manuali (`OCR Offline`, `Congela`, `Bianco`) e scheda decisione in primo piano con **Pesa ora**, **Modifica scheda** o **Compila Nuova Bobina**.
  4. **Apprendimento automatico + Fuzzy IT/EN + SKU Bambu Lab aggiornati:** tasto **Ricorda codice** per associare istantaneamente EAN/SKU a una bobina esistente (così le scansioni future diventano match 100% istantanei anche offline), sinonimi colori/materiali IT/EN, ricerca fuzzy `PVSearch` e tabella SKU Bambu Lab estesa (inclusi PETG HF, PETG Translucent, TPU for AMS, PPA-CF, PPS-CF).
- **13 Fix Grafici & Layout globali (`app.css`, `index.html`, `pwa.js`):**
  - Ripristinato titolo pagina `#topbar-view-label` su desktop, ordinamento e visibilità corretta del menu `⋯` nella Command Bar e `z-index` sopra la scheda laterale.
  - Eliminato il taglio (`overflow: hidden`) dei popover `⋯ Altro` nella Scheda Articolo su desktop e mobile; footer bilanciato a 2 righe su desktop e barra singola pulita su smartphone.
  - Ripristinata la freccia nativa `←` nella testata Scheda Articolo mobile.
  - Allineate le intestazioni workspace (`.pv-workspace-header`) al tema scuro Strato `--ink` + filetto ottone, fissato l'ordine di `← Indietro` su resize desktop/mobile, rimossa la maniglia bottom-sheet fantasma sul Preventivatore mobile e collassata la riga vuota del footer Editor su *Nuovo ricambio*.
  - Auto-espansione della modalità rapida quando su smartphone si seleziona la tab *Stampa & Costi*.
  - Rimosso lo stacco bicolore su `#pv-appbar` mobile in Tema Chiaro, uniformato il vetro della Command Bar mobile, corretti gli offset *Window Controls Overlay* desktop (sidebar, workspace e sfondo `var(--ink)` in Dark Mode), corretti i contrasti `.pill-mini`, rimosse le variabili CSS inesistenti (`--bg-2`, `--text-primary`) e spostata la pillola `#pv-net-pill` sotto la barra mobile.

---

## Storico v9.3.10 — Native UX/UI Redesign & Fix Definitivo Anti-Autofill

## Novità v9.3.10 (nessuna modifica richiesta al Bridge `v9.3.7`)
- **Fix definitivo anti-autocompilazione ricerca (`index.html`, `app.js`, `pwa.js`):** `#search-input` parte in `readonly` finché l'utente non tocca/clicca la barra (o usa lo scanner QR), bloccando qualsiasi iniezione silenziosa dello Script URL da parte del gestore password di Chrome/Edge/Safari. Aggiunti attributi `autocomplete="new-password"` e anti-password-manager su PIN, Chiave Bridge, URL e API Key Gemini.
- **Regola del 2+1 su Scheda Articolo e Command Bar:**
  - Nella **Scheda Articolo** restano visibili in primo piano le 3 azioni vitali (`WhatsApp`, `+ Coda`, `Modifica`), mentre tutte le azioni secondarie (`QR`, `Scheda cliente`, `Link Vetrina`, `Salva 3D in cartella`, `Sgancia`, `Duplica` ed `Elimina` isolato in rosso) sono ordinate nel menu nativo **`⋯ Altro`**.
  - Nella **Command Bar** i controlli rari (*Densità vista*, *Scorciatoie `?`*, etichetta vista) confluiscono nel menu compatto **`⋯`**, lasciando più respiro alla barra di ricerca.
- **Creazione Rapida in 2 tempi:** premendo `+ Nuovo ricambio` l'Editor si apre automaticamente in **Vista Rapida** (solo campi essenziali + drop `.3mf`/foto) con il pulsante *"Mostra tutti i campi"* sempre a portata di clic; in modifica di un ricambio esistente apre la vista completa.
- **Editor e Preventivatore a pagina piena (`.pv-workspace-modal`):** sostituiti i vecchi dialoghi compressi con viste workspace a schermo pieno dotate di barra fissa `← Indietro` e footer azioni ancorato in basso.
- **Impostazioni snellite & Design System uniformato:** aggiunta la striscia guidata a 3 passi in *Cloud Drive*, cassetti richiudibili *"Avanzate"* per guida Bridge, struttura cartelle, recupero revisioni, manutenzione cache e ripristino, più normalizzazione di altezze bottoni, raggi e popover in `app.css`.

---

## Storico v9.3.9 — Mobile Native Polish

## Novità v9.3.9 (Mobile Android & iOS Native Upgrade — nessuna modifica richiesta al Bridge `v9.3.7`)
- **Lightbox fotografico nativo (`pwa.js`, `app.css`, `index.html`):** pinch-to-zoom a 2 dita (`1×` → `4×`), pan quando ingrandito, doppio tap per zoom rapido (`2.4×`), swipe orizzontale tra tutte le foto della scheda con contatore e puntini, e swipe verso il basso per chiudere con dissolvenza elastica.
- **Gesti di chiusura nativi (`pwa.js`):** abilitato il drag-to-dismiss verso il basso sulla **Scheda Articolo** su smartphone e aggiunto **edge-swipe dal bordo sinistro** per tornare indietro da schede, modali e fogli.
- **Cura iOS & Immersione (`pwa.js`, `index.html`):**
  - Feedback aptico nativo **iOS Taptic Engine** (`<input type="checkbox" switch>`) per iPhone dove `navigator.vibrate` non è disponibile.
  - 7 splash screen nativi `apple-touch-startup-image` in `icons/splash/` (iPhone e iPad) per eliminare il lampo bianco all'avvio da Home su iOS.
  - `<meta name="theme-color">` dinamico (`#000000` automatico su Lightbox, Scanner QR, Riconosci Bobina, Color Matcher e Viewer 3D) + blocco orientamento verticale automatico sulle schermate fotocamera mobile.
  - Blocco del menu contestuale del browser sugli elementi UI (tab bar, card, bottoni), mantenendolo libero su campi di testo e note.
- **Tastiera & Rete (`index.html`, `pwa.js`, `app.css`):** `interactive-widget=resizes-content` + integrazione `navigator.virtualKeyboard` e pillola discreta **Offline / Di nuovo online** con sincronizzazione automatica al ritorno della connessione.

---

## Storico v9.3.8 — Esperienza App Ultra-Nativa

## Novità v9.3.8 (Desktop & Mobile Native Upgrade — nessuna modifica richiesta al Bridge `v9.3.7`)
- **Finestra singola & deep-link di sistema (`manifest.webmanifest`):** aggiunti `launch_handler: focus-existing`, `edge_side_panel` e protocollo `web+partvault://` (`web+partvault://part/<CODICE>`, `web+partvault://view/<vista>`, `web+partvault://new`).
- **Titlebar desktop attiva (*Window Controls Overlay*):** su PWA desktop la barra superiore ospita ora logo, pulsante rapido `Ctrl+K` e indicatore di sync cliccabile.
- **View Transitions API:** transizioni fluide tra le viste e apertura/chiusura della scheda articolo (rispetta `prefers-reduced-motion`).
- **Scheda sempre in primo piano (*Document Picture-in-Picture*):** pulsante **Sgancia** nella scheda articolo per aprire una mini-finestra floating sopra Fusion 360 o Bambu Studio con foto, quote (copiabili in 1 clic), specifiche, note tecniche e stepper giacenza live.
- **Dettatura vocale officina (*Web Speech API*):** pulsante microfono (`it-IT`) su *Note interne officina*, *Descrizione Cliente* e *Nota nuova revisione*.
- **Cartella di lavoro locale PC (*File System Access API*):** collegabile in *Impostazioni → Sicurezza* (persistita in IndexedDB `handles`) per salvare backup `.zip` e file 3D direttamente nella cartella di Bambu Studio/CAD con un clic.
- **Affidabilità multi-finestra & offline:** aggiunto lock atomico cross-tab (`navigator.locks`) su `runDriveSyncFlow` e registrazione **Background Sync API** (`pv-drive-sync`) per riprendere la sincronizzazione appena torna la rete.

---

## Storico v9.3.7 — Base Stabile Pre-Lab 3D

## Novità v9.3.7 (Base pulita prima di Lab 3D `v9.4.0`)
- **Ricerca Fuzzy, Rilevanza & Quote da Calibro (`fuzzy_search.js`):** nuovo motore zero-dipendenze (`window.PVSearch`) integrato in Catalogo, Filamenti, Coda e Command Palette (`Ctrl+K`). Tollera refusi di battitura (Damerau-Levenshtein), normalizza accenti/codici, ordina per rilevanza pesata per campo e riconosce automaticamente le **ricerche per quote** (es. `48x32`, `Ø42`, `42 26 ±3`).
- **Compressione DEFLATE nativa su ZIP & `.3MF` (`parser3mf.js`):** `buildZipBlob` comprime automaticamente JSON, XML, `.model`, `.stl` e `.gcode` tramite `CompressionStream('deflate-raw')` (saltando le immagini già compresse), riducendo la dimensione dei backup e preparando il motore di scrittura `.3mf` per **Lab 3D**.
- **6 Bugfix mirati:**
  1. Import backup in modalità *Unisci* ora passa da `PVSyncMerge.mergePartRecords` (non sovrascrive più revisioni o foto recenti).
  2. Budget Gemini Vision alzato a `maxOutputTokens: 1024` (e `64` sul test) filtrando eventuali parti `thought` sui modelli `gemini-3.5-flash-lite` / `gemini-3.8-flash`.
  3. Re-sync dopo conflitto in `processMediaQueue` ora propaga anche `studioBrand`, `studioSettings` e `studioSecurity`.
  4. Barra di ricerca `.command-bar` e scheda laterale desktop allineate correttamente sotto la titlebar in modalità *Window Controls Overlay*.
  5. App Badge azzerato automaticamente in *Vista Cliente* (`clientMode`).
  6. Rimossa l'invocazione legacy di `ocr_sandbox.html` in modalità PWA.
- **Ottimizzazioni Bridge Apps Script (`v9.3.7`):** cache per-richiesta su `isFileInsideRoot_` (azzera le chiamate Drive ridondanti nei batch) e cache Vetrina Pubblica compressa `gzip` + spezzata a blocchi da 85 KB (supera il limite 100 KB di `CacheService` anche oltre 500 ricambi).

## Riepilogo v9.3.3 – v9.3.6 (già incluse)
- **App Nativa (`v9.3.3`):** sblocco biometrico WebAuthn, `share_target` con ricezione file, `file_handlers` per `.STL`/`.3MF`/`.OBJ`, App Badging, notifiche locali e titlebar desktop personalizzata.
- **Sicurezza & Affidabilità (`v9.3.4` – `v9.3.6`):** Folder Pinning obbligatorio (`ALLOWED_FOLDER_ID` precompilato alla copia dello script), confinamento `isFileInsideRoot_`, rate-limit PIN persistente su `PropertiesService`, CSP stretta su `index.html` e `catalogo.html`, reset filtri anti-autocompilazione all'avvio, Service Worker con precache tollerante ai file mancanti (`precacheAssetsTolerant`) e modelli Gemini attivi `gemini-3.5-flash-lite` / `gemini-3.8-flash`.

---

## Storico v9.3.2 — Sync multi-dispositivo senza perdite

## Novità v9.3.2 (⚠️ aggiorna lo script Bridge Apps Script alla v9.3.2 e tutti i dispositivi del team)
- **Unione per `id` invece di "vince l'ultimo salvataggio":** quando due dispositivi modificano offline lo stesso ricambio, la sync unisce `revisionHistory`, `photos`, `attachments` e `assets` elemento per elemento. I campi semplici (nome, prezzi, note…) seguono ancora la copia più recente; la giacenza segue `stockUpdatedAt`.
  - **Copertina unica:** se entrambi scelgono una copertina diversa vince quella scelta per ultima (`coverAt`).
  - **`archived` appiccicoso:** un file 3D archiviato su un dispositivo resta archiviato.
  - **`driveFileId`** già ottenuto da un dispositivo non viene perso.
  - Logica in un modulo puro e testabile: **`sync_merge.js`** (`window.PVSyncMerge`).
- **Tombstone:** i file eliminati dall'operatore lasciano un tombstone `{ id, kind, at }` sul ricambio, conservato **almeno 6 mesi** (183 giorni), così una copia vecchia di un altro dispositivo non li riporta in vita.
- **Revisioni con identità:** ogni voce di storico ha `id`, `kind` (`base`/`bump`), `device`. Lo storico legacy riceve un **ID deterministico** (hash di `partId + rev + date`): tutti i dispositivi calcolano lo stesso ID senza coordinarsi. I file 3D portano `revisionId`.
- **Rinumerazione automatica delle etichette in conflitto:** se due dispositivi creano offline la stessa "Rev. C", la più vecchia conserva l'etichetta e l'altra diventa la prima lettera libera ("Rev. D") con nota *"(ex Rev. C, creata su iPad Banco)"*; i suoi file 3D la seguono tramite `revisionId`. Tutti i dispositivi del team ricevono l'avviso con il pulsante **Ristampa etichetta** (stampa QR con la revisione corretta). L'avviso si può riaprire da *Impostazioni → Cloud → Etichette da ristampare*.
- **Nomi file univoci su Drive:** i nuovi file ricevono un suffisso breve derivato dal loro `id` (es. `PAN-MON-001_Boccola_file03-7f3a1c.3mf`). I file già presenti mantengono il nome (nessun ricaricamento inutile). Il Bridge sostituisce un file omonimo **solo** se è lo stesso elemento PartVault e non cestina mai per nome il file di un altro elemento.
- **Metadati sui file Drive:** ogni upload scrive nella descrizione del file `{ partId, itemId, kind, revisionId, revision }` (Bridge e motore OAuth).
- **Bridge `listProjectFiles` + controllo versione:** il `ping` restituisce `version: '9.3.2'` e `capabilities`. L'app avvisa una volta per sessione se lo script è più vecchio e mostra lo stato in Impostazioni.
- **Ricostruisci revisioni da Drive** (*Impostazioni → Cloud Drive & Sheets*): ricollega al catalogo i file presenti nella cartella del progetto ma non più elencati, ognuno nella propria revisione (chiave: `revisionId`; le revisioni note solo ai file vengono ricreate). Con un Bridge precedente alla v9.3.2 usa **solo i file salvati sul dispositivo**. Non elimina nulla e rispetta i tombstone.
- **Nome dispositivo** modificabile (*Impostazioni → Cloud*), usato nello storico revisioni e negli avvisi.
- **Test eseguibili** (cartella `tests/`):
  - `node tests/sync_merge.test.js` — 11 test delle funzioni pure, nessuna dipendenza.
  - `node tests/e2e_two_devices.js` — app reale in due browser isolati ("PC Officina", "iPad Banco") con un finto Bridge in memoria: entrambi creano Rev. C offline con file 3D e copertina nuova → dopo la sync Rev. C + Rev. D, file intatti su Drive e in locale, nota di storico, avviso e *Ristampa etichetta* su entrambi; poi ricostruzione da Drive (Bridge 9.3.2) e dai file locali (Bridge 9.2.0). Richiede Playwright (`npm i -D playwright && npx playwright install chromium`).
- **Compatibilità:** i dispositivi ancora alla v9.3.1 usano la vecchia logica e possono scartare le modifiche altrui: aggiornali tutti. I dati v9.3.1 vengono migrati automaticamente alla prima sync.
- Service Worker `pv-studio-9.3.2-app1`, cache-busting `?v=9.3.2`.

---
# PartVault Studio v9.3.1 — Rifinitura Grafica Pura (Standalone PWA)

## Novità v9.3.1 (solo CSS — zero modifiche a `app.js` o al Bridge Apps Script)
- **Profondità tattile delle superfici (`app.css`):** micro-riflesso superiore fresato (`inset 0 1px 0`) sulle card in tema scuro *Notte* e lieve sollevamento in hover su desktop per tile Dashboard, bobine e cartelle Archivio.
- **Lavori "In stampa" e Timeline live:** trama diagonale animata discreta sui segmenti *In stampa*, linea verticale e pallino pulsante **Ora** sulla timeline, indicatore live sul badge *In stampa* in Coda Ordini (disattivati automaticamente con *riduci movimento*).
- **Tabelle sticky e leggibili:** intestazioni `thead th` fisse durante lo scorrimento nelle viste tabellari (Catalogo, Filamenti, Archivio), zebratura leggera e transizione hover morbida.
- **Vetrina Pubblica (`catalogo.css`) più curata:** fade-in morbido delle foto caricate, zoom leggero `1.035×` al passaggio desktop, animazioni fluide d'ingresso per scheda prodotto, drawer Richiesta e toast, più bordo superiore fresato in tema scuro.
- **Micro-dettagli *Strato*:** pallino circolare semantico sui badge di stato, ingresso morbido della schermata PIN con feedback tattile sui tasti (`scale(0.94)`), accordion dell'Editor con filetto ottone quando aperti e ombra di stacco sul footer *Salva ricambio*.
- Service Worker `pv-studio-9.3.1-app1`, cache-busting `?v=9.3.1`.

---
# PartVault Studio v9.3.0 — Bonifica CSS & Pulizia Codice PWA (Standalone)

## Novità v9.3.0 (nessun aggiornamento Apps Script richiesto se usi già v9.2.0)
- **Consolidamento e deduplicazione CSS (`8 file → 2 file`):**
  - Tutti gli stili schermo dell'app operativa sono stati unificati e bonificati in **`app.css`** (~290 KB invece di 424 KB su 8 file), eliminando **1.568 dichiarazioni sovrascritte** e **51 regole morte** senza alcuna regressione visiva.
  - Tutte le regole di stampa A4, preventivi ed etichette QR sono state separate in **`print.css`** (`media="print"`), che non rallenta più il caricamento iniziale dello schermo.
  - Compattato `catalogo.css` lasciandolo 100% isolato per la Vetrina Pubblica (`catalogo.html`).
- **Rimozione codice residuo dell'estensione Chrome:**
  - Rimossi `sheets_sync.js` (32 KB, solo OAuth estensione), il pannello nascosto `#sync-panel-oauth`, la modale `#tab-picker-modal`, i pulsanti `#btn-open-sidepanel` / `#btn-pick-tab-*` e le relative funzioni morte in `app.js`.
- **Cache Service Worker snellita:** `pv-studio-9.3.0-app1` precacha ora 44 asset puliti (7 file in meno rispetto alla v9.2.2) e riduce le richieste CSS all'avvio da 8 a 2.

---
# PartVault Studio v9.2.2 — Allineamento PIN a 6 cifre (Standalone PWA)

## Novità v9.2.2 (nessun aggiornamento Apps Script richiesto)
- **Schermata PIN a 6 spazi:** il tastierino touch (`pwa.js`) e il campo PIN (`index.html`) mostrano 6 spazi predefiniti (con estensione fluida fino a 12 e spaziatura adattiva su telefoni compatti).
- **Validazione allineata a 6 caratteri:** in *Impostazioni → Team, PIN & Backup* il nuovo PIN richiede minimo 6 caratteri; resta comunque possibile sbloccare dispositivi che hanno ancora il PIN iniziale `1234` o un vecchio PIN a 4 cifre per aggiornarlo senza blocchi.
- Service Worker `pv-studio-9.2.2-app1`, cache-busting `?v=9.2.2`.

---
# PartVault Studio v9.2.1 — Rifinitura Grafica & Coerenza Visiva (Standalone PWA)

## Novità v9.2.1 (nessun aggiornamento Apps Script richiesto se usi già v9.2.0)
- **Fix token `--tape`:** mirino e laser dello scanner QR, pulsante **Torcia** acceso (Scanner, Color Matcher, Riconosci Bobina), spia sync in attesa nella barra mobile e badge foto copertina nell'editor ora usano **Ottone (`var(--brass)`)** ad alto contrasto invece del blu scuro Inchiostro.
- **Fix chiusura Vetrina in tema scuro mobile:** corretto il contrasto di `.sr-close` e `.pub-close` su smartphone in tema scuro (`rgba(20, 32, 41, 0.94)` con testo chiaro).
- **Footer Scheda Articolo desktop bilanciato (2 + 4):** *Modifica* e *+ Coda* affiancati nella riga primaria in alto; *QR*, *Cliente*, *Link* e *WhatsApp* perfettamente allineati sulle 4 colonne sotto.
- **Coerenza cromatica e tipografica:** rimosso il conflitto `!important` verde fluo su `.pv-wa-send-btn` (unificato su `#15803D` WCAG AA), sostituiti gli ultimi accenti teal/giallo v5 in *Color Matcher* e *Riconosci Bobina* con `#5BC68C` / `#E2A93B` + filetto ottone sulle testate, armonizzata *Scheda Prodotto* (`#client-modal`) allo stile *Strato*, aggiunti micro-bordi interni di stacco sulle foto prodotto, nascosta la barra ricerca inutilizzata nella *Dashboard* mobile, compattata la rail desktop su schermi `<= 780px` e portati a `12px` tutti i testi inline residui in `index.html`.
- Service Worker `pv-studio-9.2.1-app1`, cache-busting `?v=9.2.1`.

---
# PartVault Studio v9.2.0 — Accesso Team Solo PIN + Vetrina Clienti Veloce (Standalone PWA)

Web App progressiva autonoma per officina di stampa 3D (Smartphone, Tablet e PC) con **accesso team tramite solo PIN** e **Vetrina Pubblica Clienti ad alta velocità**.

## Novità v9.2.0
- **Sblocco PIN lato server & Sync automatica senza codice team (`unlockWithPin`):**
  - Esporta **`team_config.js` (Solo PIN)** da *Impostazioni → Team, PIN & Backup* e caricalo nella radice del sito: il file **non contiene né `SECRET_KEY` né PIN**.
  - Un collega su qualsiasi nuovo telefono/PC apre l'app, digita il **PIN ufficiale del team** e Google Apps Script verifica l'hash SHA-256 (rifiutando sempre `1234` e bloccando dopo 5 tentativi errati per 15 minuti), consegna la sessione e avvia subito la sincronizzazione completa.
  - Funziona anche se il PIN del team viene cambiato in seguito: inserendo il nuovo PIN su un dispositivo già collegato, l'app si riallinea automaticamente.
- **Vetrina Pubblica Clienti (`catalogo.html`) ad alta velocità:**
  - **Cache server `CacheService`** in Apps Script (TTL 5 minuti, invalidata istantaneamente ad ogni salvataggio da PartVault tramite `writeCatalog`).
  - **Download foto a lotti (`downloadPublicPhotosBatch`):** scarica fino a 6 miniature per chiamata HTTP (con fallback automatico per vecchi Bridge) invece di una richiesta per ogni foto.
  - **Apertura istantanea *Stale-While-Revalidate*:** i clienti di ritorno vedono catalogo e foto dalla cache locale in meno di 50 ms mentre l'app aggiorna in background eventuali variazioni di prezzo o disponibilità.
- Service Worker `pv-studio-9.2.0-app1`, cache-busting `?v=9.2.0`.

---
# PartVault Studio v9.1.0 — "Banco" + Vetrina Pubblica Separata (Standalone PWA)

Web App progressiva autonoma per officina di stampa 3D (Smartphone, Tablet e PC), ora con **Vetrina Pubblica Clienti separata (`catalogo.html`)** a 0 €.

## Novità v9.1.0
- **Vetrina Pubblica Clienti separata (`catalogo.html` + `catalogo.js` + `catalogo.css` + `catalogo_config.js`):**
  - Pagina dedicata e completamente separata dall'app operativa: non carica `app.js`, né Dashboard, né PIN, né tasto *Esci verso l'officina*.
  - **Filtro lato server in Google Apps Script (`apps_script_bridge.gs` v9.1.0):** endpoint in sola lettura `readPublicCatalog` e `downloadPublicPhoto` (protetti dal token `PUBLIC_CATALOG_TOKEN`, distinto da `SECRET_KEY`) con whitelist lato server delle foto approvate.
  - **Zero dati sensibili:** mai trasmessi codici di riferimento interni (sostituiti da hash opaco `P-XXXXXXXX`), materiale, peso, costi, margini, giacenze esatte, note officina, file CAD, bobine, coda ordini o PIN.
  - **Richiesta diretta WhatsApp & link al singolo prodotto:** il cliente compone la richiesta e la invia al **numero WhatsApp dell'officina** configurato in *Impostazioni → Generale*; dall'app operativa puoi copiare il link della vetrina, esportare `catalogo_config.js` (per link puliti `.../catalogo.html`) oppure copiare il **Link cliente** del singolo ricambio (`catalogo.html?p=P-XXXXXXXX`).
- **Rifiniture audit v9.0.0:** `showroom.js` riallineata (senza codice interno, peso e materiale, con WhatsApp aziendale e sottotitolo configurabile), `<body class="is-pwa">` anti-FOUC, uscita Vetrina affidabile su Safari/iOS, icona dedicata per *Modalità guanti*, pulsante **Annulla** sulle copertine 3D in Dashboard, contrasto WCAG AA sul pulsante WhatsApp (`#15803D`), apertura istantanea dal blocco Scansiona mobile e Service Worker `pv-studio-9.1.0-app1` con routing separato `index.html` / `catalogo.html`.

---

## Novità v9.0.0
**Dashboard** (nuova pagina d'apertura, Alt+0)
- Data del giorno e quattro riquadri cliccabili: In stampa, Da consegnare, Sotto scorta, Bobine basse.
- **Coda per stampante** su una linea del tempo: in stampa per primo (tempo residuo), poi i lavori in coda, con l'orario in cui ogni stampante si libera.
- Elenchi d'azione:
  - Da consegnare, con "Consegnato" o "+N a scaffale" per gli ordini di magazzino.
  - Sotto scorta, con "Metti in coda" e l'ordine già compilato.
  - Bobine da riordinare, con il link d'acquisto.
- Grafici: ricambi più richiesti e valore a magazzino per marca.
- Telefono: Dashboard come prima voce del dock e blocco Scansiona in testa. Impostazioni passa nel menu ⋯.

**Vista Cliente rifatta da zero: "Vetrina"**
- Una pagina a sé, pensata per chi compra.
- Mostra: foto, compatibilità ("Per Panatta Monolith"), materiale, misure, peso, riferimento, prezzo (o "Prezzo su richiesta") e disponibilità ("Disponibile subito" / "Su ordinazione").
- Nasconde: stati interni, costi, margini, giacenze in pezzi, note d'officina, revisioni, file CAD. Non compaiono i ricambi "Da sistemare" né, se impostato, quelli in revisione.
- Filtri per marca e modello, ricerca, scheda prodotto con galleria, 3D, PDF e condivisione.
- **Richiesta**: il cliente sceglie ricambi e quantità e invia la lista (condivisione, WhatsApp o copia) con il totale indicativo.
- Si esce solo con il PIN.

**Novità grafiche**
- **Copertine dai file 3D**: per i ricambi con file 3D e senza foto, la Dashboard crea una vista isometrica pulita, nel colore del filamento collegato o in grafite.
- **Stampe con la nuova identità**: scheda prodotto, preventivo, listino PDF ed etichette A4. Le misure delle etichette restano invariate.
- **Colore del filamento** come anello sulla miniatura di ogni ricambio collegato.
- **Marchio animato**: all'avvio e sulla schermata PIN il logo si "stampa" strato per strato. L'animazione si disattiva con "riduci movimento".
- **Modalità guanti** (menu ⋯ su telefono): tasti e testi più grandi, contrasto pieno. La scelta resta salvata sul dispositivo.

**Tecnica**
- `dashboard.js`, `showroom.js`, `features_v9.css`, `print_v9.css`.
- `window.PVApp` in `app.js` è un ponte che espone lo stato in lettura e le azioni già esistenti.
- `Viewer3D.setCustomColor()`.
- Service Worker `pv-studio-9.0.0-app1`.

## Novità v8.1.0 — Audit UI, UX ed ergonomia
Misurato su 32 combinazioni (desktop e telefono × tema chiaro e scuro × 8 schermate):
- **Contrasto WCAG AA:** da 110 testi sotto soglia a 0. Grigi secondari, stati (Adattabile, In coda), pillole affidabilità e badge del menu sono stati ricalibrati.
- **Corpo minimo 12px** per i testi d'interfaccia (prima molti a 10,5–11px): da 478 casi a 0. Restano sotto solo i numeri nei badge del menu.
- **Bersagli touch:** 44px su telefono per pulsanti, filtri, select, schede dell'editor e menu ⋯. La spunta preventivo ha un'area di tocco da 44px con il segno da 24px. Su desktop i comandi sono alti almeno 32px.
- **Tastiera:** le schede ricambio si raggiungono con Tab e si aprono con Invio o Spazio. I pulsanti a sola icona della rail hanno un nome accessibile e un'etichetta che appare al passaggio o al focus.
- **Telefono:**
  - Un solo punto per ogni azione: tolti i pulsanti Scansiona/Colore doppi accanto alla ricerca, che ora ha tutta la larghezza.
  - La scheda articolo si chiude con la freccia ← in alto a sinistra.
  - L'ubicazione in giacenza va a capo invece di troncarsi.
  - La fine della lista resta sempre visibile sopra FAB e dock.
  - Il riepilogo dell'Archivio è in griglia 2×2.
- **Testi:** etichette in maiuscola solo all'inizio, come si usa in italiano ("Salva ricambio", "Nuovo ordine"). I titoli della barra sono uguali alle voci del menu (Ordini, Filamenti, Archivio). Pulsanti più corti nell'Archivio ("Per ricambio", "Tabella"). Corretto lo spazio in "File senza ricambio (0)".

## Novità v8.0.0 — Nuovo impianto
**Desktop (>1180 px): elenco + scheda**
- Rail a icone da 84 px in Inchiostro con il pulsante "+" in ottone. Le voci hanno icona ed etichetta, l'indicatore attivo è "a strati" e lo stato di sincronizzazione è una spia sull'icona.
- La barra comandi riporta il titolo della vista in Archivo Black, la ricerca e gli strumenti.
- I ricambi diventano un **elenco a righe**: miniatura, codice, stato, nome, marca, materiale, giacenza modificabile e prezzo.
- Un clic apre la **Scheda Articolo fissa a destra** (460 px), senza finestra sovrapposta, con foto, costi, giacenza e tutte le azioni. **↑/↓** scorrono i ricambi, **Esc** chiude la scheda. Cambiando vista la scheda si chiude.
- In **Vista Cliente** il catalogo resta una vetrina a schede con foto grandi.

**Tablet (761–1180 px):** rail verticale e lo stesso elenco a righe.

**Telefono (≤760 px): app da banco**
- Blocco **Scansiona** in testa ai Ricambi (etichetta QR), con accesso diretto a Bobina e Colore.
- Elenco a righe con miniatura grande e giacenza modificabile con tasti da 46 px. Il menu ⋯ resta su ogni riga.
- La **Scheda Articolo si apre a pagina intera**, con foto a tutta larghezza, tasti giacenza da 58 px e barra azioni (Modifica, Coda, WhatsApp…).
- Barra app e dock in Inchiostro con il pulsante Scansiona in ottone.

**Identità** (dalla v7): marchio "P a strati", palette Inchiostro `#13212D` / Ottone `#E2A93B` / Alluminio, Archivo Black (OFL) + Fira Sans.

## Architettura degli stili
- `partvault.css` è l'**unico foglio di design**: token, temi chiaro e scuro, impaginazione per i tre formati e componenti.
- Gli strati di restyling precedenti (`atelier_v6.css`, `officina_v7.css`) sono stati **rimossi**.
- `styles.css` e `pwa.css` restano come base strutturale: stampa A4, etichette QR e termiche, scanner, gesti mobile.
- `layout_v8.js` (piccolo, senza logica dati) gestisce il pannello dettaglio docked, la riga evidenziata, ↑/↓ e il blocco Scansiona mobile.
- Cache e Service Worker: `?v=8.1.0`, `pv-studio-8.1.0-app1`.

## Correzioni (dalla v7)
- La chiusura dell'editor andava in errore (`ReferenceError: fromEditor`).
- Mancavano le icone "Riconosci Bobina" e "Archivio" nel menu mobile.
- Il pulsante "Chiudi" dell'editor su telefono si sovrapponeva alla freccia.
- La scheda prodotto condivisibile (WhatsApp) usa il nuovo marchio e la nuova palette.
