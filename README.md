# PartVault Studio – Web App Nativa (PWA v4.3.7-app)

Lo Studio completo di PartVault, installabile su telefono, tablet e PC come app nativa
(modalità **standalone** senza barra del browser) e allineato 1:1 con l'estensione Chrome **v4.3.6+**.

## Novità v4.3.7-app (Esperienza App Nativa)
- **Condivisione Nativa Foto + Scheda su WhatsApp (`navigator.share` con File):**
  - Pulsante **Condividi** sulle card del Catalogo e dentro la **Scheda Cliente** per inviare in un solo tap sia la foto reale del ricambio sia codice, marca/modello, materiale, misure e prezzo (senza costi interni).
- **Swipe Rapido sulle card della Coda:**
  - Trascina verso destra una card *In coda* (`▶ Avvia Stampa`) o *In stampa* (`✓ Segna Pronto`) per avanzarne subito lo stato con feedback aptico.
- **Scanner QR con Torcia (`torch`) + Decoder JS Locale per iPhone/Safari (`qr_decoder.js`):**
  - Pulsante **Torcia** nel mirino quando supportato dalla fotocamera.
  - Decoder QR offline in puro JavaScript (ISO/IEC 18004 V1–V10, Reed-Solomon GF(256), soglia adattiva e omografia proiettiva) che attiva la scansione QR da fotocamera anche su **iPhone / iPad Safari** e Firefox.
- **Ergonomia & Comportamento Nativo:**
  - Gestione del gesto **Indietro** di Android (`popstate`) per chiudere Editor, lightbox, scanner, menu e bottom-sheet senza uscire dalla PWA.
  - **Memoria dello scroll per scheda** + tap sul tab attivo per tornare in cima.
  - **Card Catalogo snelle** su telefono (tap per aprire + *Condividi* + *Coda* + menu `⋯`), **Bottom-sheet Filtri** con badge numerico, **Editor a 3 sotto-schede** (*Dati · Stampa & Costi · Media*) e **Schermo sempre acceso** (`Wake Lock`) nel menu `⋯`.
  - Fix audit: `#lightbox` e `#cmd-palette-modal` inclusi in `anyModalOpen()` / `hasWorkInProgress()`, blocco tastiera iOS sul tastierino PIN numerico (con link *Tastiera completa* per PIN alfanumerici) e Service Worker `pv-studio-4.3.7-app2`.
