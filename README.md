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
