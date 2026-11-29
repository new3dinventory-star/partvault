# PartVault Studio – Web App Nativa (PWA v5.3.1-app)

Lo Studio completo di PartVault, installabile su telefono, tablet e PC come app nativa
(modalità **standalone** senza barra del browser) e allineato 1:1 con l'estensione Chrome **v5.3.1**.

## Novità v5.3.1-app (Bugfix Audit + Rifinitura Grafica 9.5/10)
- **Primo schermo mobile compattato:** striscia KPI snella (`58 px`), hero compatto e nascondimento dei controlli desktop (*Tabella*, *Seleziona tutti*) sotto i `760 px` per mostrare subito i ricambi.
- **Card Catalogo ribilanciate + Fix Vista Cliente:** foto `102 px`, casella selezione integrata senza offset negativi; in **Vista Cliente (Showroom)** il tasto **Dettagli** resta visibile a piena larghezza e non espone Condividi al cliente.
- **Swipe Coda rifinito + Annulla rapido:** pillola di swipe ancorata dentro lo schermo (mai tagliata sul bordo sinistro), contrasto AA corretto anche in Tema Chiaro, micro-indizio al primo utilizzo e pulsante **Annulla** nel toast per 6,5 s.
- **Salva Etichetta Termica PNG a 300 DPI:** nuovo pulsante **Salva PNG** nel modale Etichette QR per esportare o condividere l'etichetta direttamente verso Niimbot / Brother / Phomemo.
- **Stabilità & Sync 100%:** merge `driveFileId` protetto a parità di timestamp, timeout `AbortController` su SpoolmanDB, ripristino backup `replace` pulito, readiness deterministica su PIN (`pvAppReady`), badge Filtri sempre sincronizzato anche cliccando `×` sui chip e Service Worker `pv-studio-5.3.1-app3`.
