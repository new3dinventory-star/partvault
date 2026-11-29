## Novità v5.3.2-app — Color Matcher Industriale Offline
- **Campionatore Colore dal Vivo & da Foto (`color_matcher.js` + `color_matcher.css`):**
  - Fotocamera posteriore con **Torcia LED** (`torch`), **Congela scatto** con mirino spostabile e caricamento **Foto** da galleria/WhatsApp.
  - **Calibrazione Bianco 1-tap (`Calibra Bianco`)** per neutralizzare neon/LED delle palestre.
  - **Scarto automatico riflessi/ombre** (media troncata 15%) + **indicatore qualità campione** in tempo reale (riflesso, buio, omogeneità).
  - **Distanza percettiva CIEDE2000 (ΔE₀₀)** + riconoscimento offline di tutti i **213 codici RAL Classic** con nome italiano.
  - **Ricerca doppia:** *In Officina* (`filaments_v1`, con filtri Materiale & Finitura, grammi residui, ubicazione, Target A–F e badge `★ Calibrato`) + *Da Acquistare* (intero catalogo **SpoolmanDB** offline con aggiunta 1-tap).
  - **Confronto AR "Accosta"** (riquadro colore senza bordi trascinabile sopra il telaio) + **Palette multi-punto** (fino a 3 pin: *Telaio / Dettagli / Imbottitura*) con copia `HEX + RAL`.
  - **Calibra da pezzo stampato** direttamente dentro il modale Filamento e **Abbina colore** direttamente nell'Editor Ricambio.

# PartVault Studio – Web App Nativa (PWA v5.3.1-app)

Lo Studio completo di PartVault, installabile su telefono, tablet e PC come app nativa
(modalità **standalone** senza barra del browser) e allineato 1:1 con l'estensione Chrome **v5.3.1**.

## Novità v5.3.1-app (Bugfix Audit + Rifinitura Grafica 9.5/10)
- **Primo schermo mobile compattato:** striscia KPI snella (`58 px`), hero compatto e nascondimento dei controlli desktop (*Tabella*, *Seleziona tutti*) sotto i `760 px` per mostrare subito i ricambi.
- **Card Catalogo ribilanciate + Fix Vista Cliente:** foto `102 px`, casella selezione integrata senza offset negativi; in **Vista Cliente (Showroom)** il tasto **Dettagli** resta visibile a piena larghezza e non espone Condividi al cliente.
- **Swipe Coda rifinito + Annulla rapido:** pillola di swipe ancorata dentro lo schermo (mai tagliata sul bordo sinistro), contrasto AA corretto anche in Tema Chiaro, micro-indizio al primo utilizzo e pulsante **Annulla** nel toast per 6,5 s.
- **Salva Etichetta Termica PNG a 300 DPI:** nuovo pulsante **Salva PNG** nel modale Etichette QR per esportare o condividere l'etichetta direttamente verso Niimbot / Brother / Phomemo.
- **Stabilità & Sync 100%:** merge `driveFileId` protetto a parità di timestamp, timeout `AbortController` su SpoolmanDB, ripristino backup `replace` pulito, readiness deterministica su PIN (`pvAppReady`), badge Filtri sempre sincronizzato anche cliccando `×` sui chip e Service Worker `pv-studio-5.3.1-app3`.
