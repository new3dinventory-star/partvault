# PartVault Studio – Web App Nativa (PWA v4.3.6)

Lo Studio completo di PartVault, installabile su telefono, tablet e PC come app nativa
(modalità **standalone** senza barra del browser) e allineato 1:1 con l'estensione Chrome **v4.3.6**.

## Aspetto "app nativa" (pwa.css + pwa.js, revisione app1)
Su telefono e tablet lo Studio ha ora la forma di un'app vera, con lo stesso stile dell'estensione:
- **Telefono:** barra app scura in alto (titolo, Sync con stato, menu ⋯), titolo grande che si
  riduce scorrendo, menu a schede in basso con indicatore, pulsante **+** flottante che cambia per
  sezione (Nuovo articolo / Nuovo ordine / Nuova bobina), filtri a "chip", finestre a foglio che
  salgono dal basso e si chiudono trascinandole giù, editor a tutta pagina con freccia indietro,
  notifiche sopra il menu, **tirare in giù per sincronizzare**, tastierino PIN numerico.
- **Tablet:** stessa barra in alto e menu laterale a icone; contenuti a più colonne come sul PC.
- **PC (> 1180 px):** invariato rispetto all'estensione.
- I nuovi pulsanti premono quelli originali dello Studio: `app.js` e tutti i file condivisi con
  l'estensione sono identici alla v4.3.6.

Correzioni della stessa revisione:
- `sw.js` scarica i file nuovi scavalcando la cache del browser (prima, nei 10 minuti dopo il
  caricamento su GitHub, poteva installare la versione nuova con i file vecchi).
- L'app non si ricarica più da sola mentre stai lavorando (editor o finestra aperti, sync in
  corso): compare "Nuova versione pronta" con **Aggiorna**.
- L'avviso di installazione sta dentro la pagina (prima copriva i pulsanti in basso) e, se lo
  chiudi, ricompare dopo 14 giorni invece che a ogni apertura.

## Novità v4.3.6
- **Visualizzazione App Nativa senza barra browser:**
  - `manifest.webmanifest` configurato con `display: "standalone"`, `display_override: ["standalone", "fullscreen", "minimal-ui"]`, `start_url: "./"`, `scope: "./"` e scorciatoie da icona Home (`shortcuts`).
  - Banner di installazione nativo (`beforeinstallprompt` su Android/Desktop, guida dedicata su iOS Safari) + pulsante rapido **Schermo intero** quando aperta in una normale scheda del browser.
  - Barra di stato OS fusa con la cornice scura (`#15191E`), `overscroll-behavior: none` e blocco selezioni accidentali sui controlli touch.
- **Auto-aggiornamento affidabile (`sw.js` `pv-studio-4.3.6`):** registrazione con `updateViaCache: 'none'`, verifica automatica al ritorno in primo piano e ricaricamento immediato al cambio di versione.
- **Tasto Fotocamera diretto nell'Editor** (`capture="environment"`), **Pinch-to-Zoom a 2 dita** nel Viewer 3D + fix leak memoria GPU WebGL.
- **Affidabilità Sync & Sicurezza:** timeout `AbortController` su tutte le chiamate di rete, gestione chiara degli errori HTML dal Bridge Apps Script, avviso `beforeunload` su modifiche non salvate o upload in corso, tasto **Svuota Cache Media** in Impostazioni per liberare spazio senza perdere dati.
