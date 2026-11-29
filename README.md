# PartVault mobile

App per telefono (PWA) di PartVault Studio: catalogo ricambi, giacenze, foto,
bobine, coda di stampa e lettura etichette QR, sincronizzati con la stessa
cartella Google Drive del PC tramite il Bridge Apps Script.

- Nessun dato o chiave è contenuto in questi file: il collegamento a Drive si
  fa sul telefono incollando il Codice Invito Team generato dal PC.
- `sidepanel.js`, `platform.js`, `db.js`, `drive_sync.js`, `spoolmandb.js` e
  `sidepanel.css` sono gli stessi dell'estensione Chrome: quando li aggiorni
  nell'estensione, copiali anche qui.
- Per pubblicare un aggiornamento cambia `VERSION` in `sw.js`.
- Font Fira Sans: licenza SIL Open Font License (`fonts/OFL-FiraSans.txt`).
