# PartVault mobile (v1.0.1 — allineata a Studio v4.3.4)

App per telefono (PWA) di PartVault Studio: catalogo ricambi, giacenze, foto,
bobine, coda di stampa e lettura etichette QR, sincronizzati con la stessa
cartella Google Drive del PC (`/Progetti/[Marca]/[Modello]/[Progetto]/` + `/Asset/`)
tramite il Bridge Apps Script v4.3.4.

## Novità v1.0.1
- `drive_sync.js` allineato alla v4.3.4 (`/Progetti/`, boundary multipart minuscolo, `escapeDriveQuery`, reset automatico puntatori remoti al cambio cartella Drive).
- Modalità foto "Solo copertina": ora scarica sempre anche la prima foto dei ricambi privi di flag `isCover` esplicito.
- Cambiando "Foto da scaricare" nel menu (es. verso "Tutte le foto"), il download parte subito senza attendere modifiche sul PC.
- Toast di stato portati sopra i pannelli a schermo intero (`z-index: 110`).
- Service Worker (`pv-mobile-1.0.1`) aggiornato per rinfrescare in background anche `index.html`.

## Note
- Nessun dato o chiave è contenuto in questi file: il collegamento a Drive si fa sul telefono incollando il Codice Invito Team (Bridge Apps Script) generato dal PC.
- Per pubblicare futuri aggiornamenti incrementa `VERSION` in `sw.js`.
- Font Fira Sans: licenza SIL Open Font License (`fonts/OFL-FiraSans.txt`).
