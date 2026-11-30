# PartVault Studio – Web App (PWA v5.7.0 · aspetto "Tavolo Tecnico")

## Aspetto "Tavolo Tecnico" (theme.css)
Restyling completo per telefono, tablet e PC. Tutto il nuovo aspetto sta in **`theme.css`**,
caricato per ultimo in `index.html`: per tornare a quello precedente basta togliere quella riga.

- **Linguaggio visivo:** superfici chiare come carta da disegno, testo color inchiostro, linee
  sottili, una sola ombra. Tema scuro "Turno di notte" con gli stessi rapporti.
- **Colori con un significato:** blu cobalto per tutte le azioni, giallo solo sui codici-etichetta,
  rosso/ambra/verde solo per gli stati. Numeri degli indicatori neutri.
- **Caratteri (licenza SIL OFL, in `fonts/`):** DM Sans per titoli e numeri grandi, Source Sans 3
  per testo e dati (cifre in colonna, zero barrato nei codici).
- **PC:** barra laterale verticale chiara con Nuovo Ricambio, sezioni e stato del Sync; barra di
  ricerca in alto e lo stesso titolo di sezione del telefono; ispettore rapido ridisegnato.
- **Tablet:** menu laterale a icone chiaro.
- **Telefono:** barra app e barra in basso traslucide, Scansiona al centro in risalto, chip di stato
  pieni, schede compatte con giacenza ± da 44 px, editor con linguette a segmenti, fogli chiari.

Correzioni incluse:
- Chiudere l'editor (Chiudi, Annulla, Esc, tocco fuori) dava l'errore "fromEditor is not defined"
  e la scheda restava aperta (`app.js`, `requestCloseEditor`).
- "Tema" nel menu non faceva nulla al primo tocco con il tema su Automatico (`app.js`).
- Colore della barra di stato del telefono allineato al nuovo aspetto.
- Service worker: `pv-studio-5.7.0-tt1`, con `theme.css` e i nuovi caratteri in cache.


Lo Studio completo di PartVault, installabile su telefono, tablet e PC come app nativa
(modalità **standalone** senza barra del browser) e allineato 1:1 con l'estensione Chrome **v5.3.3**.

## Novità v5.3.3-app (Design System Atelier 3D + Color Matcher Pro)
- **Rifinitura Grafica Flagship (`styles.css` + `pwa.css` + `color_matcher.css`):**
  - Superfici con bordo speculare stile alluminio anodizzato, ombre multi-livello calibrate e pulsanti primari con profondità verticale e feedback tattile.
  - Piena parità **Tema Chiaro ("Officina di Giorno")**: maniglie bottom-sheet ben visibili, barra ricerca traslucida e contrasti WCAG AA/AAA ovunque.
  - Barra di navigazione mobile satinata con glow discreto sulla scheda attiva, card con cornice interna nitida sulle foto e mirino ottico di precisione nel Color Matcher.
- **Color Matcher Industriale (`color_matcher.js`):**
  - Campionamento live da fotocamera (+ Torcia LED), foto da galleria/WhatsApp, **Ctrl+V** e Drag-and-Drop su desktop.
  - Calibrazione Bianco 1-tap, scarto automatico riflessi/ombre (15%), **CIEDE2000 (ΔE₀₀)**, tutti i **213 codici RAL Classic**, ricerca doppia *In Officina* + *SpoolmanDB*, confronto AR *Accosta* e palette multi-punto.
- **Motore v5.3.3 allineato 1:1 con l'estensione Chrome:** verifica ingombro piatto stampanti + Viewer 3D Plate, Bridge Apps Script v5.3.3, font `.woff2` e Service Worker `pv-studio-5.3.3-app1`.
