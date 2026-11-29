# PartVault Studio – Web App (PWA v4.3.5)

Lo Studio completo di PartVault (Catalogo, Filamenti con SpoolmanDB, Pesa Bobina e Target A-F,
Coda Kanban adattiva, Archivio, Editor, Preventivatore, Vista Cliente, Viewer 3D ed Etichette
Termiche), installabile su telefono, tablet e PC dal browser e allineato 1:1 con l'estensione
Chrome **v4.3.5**.

## Novità v4.3.5
- **Allineamento completo a Drive v4.3.5:** struttura `/Progetti/[Marca]/[Modello]/[Progetto]/`,
  Bridge Apps Script v4.3.5, fix boundary multipart, `escapeDriveQuery` e reset automatico dei
  puntatori remoti al cambio cartella Drive.
- **Risparmio dati e memoria su telefono:** modalità sync media predefinita su **Solo Copertine**
  (carica sempre i nuovi file creati sul telefono, ma scarica solo le foto copertina evitando
  di riempire lo smartphone con `.3mf`/`.stl`/`.f3d`; modificabile in qualsiasi momento in
  *Impostazioni → Includi Foto/File/Doc*).
- **Kanban Coda adattivo** (3 colonne su Attivi, 4 su Tutti, griglia piena su singolo stato su
  tablet/PC; impilamento pulito a 1 colonna su telefono) + **polish grafico v5.1** + **fix Escape**.
- **Guardie PWA pulite:** blocco esplicito dei codici invito OAuth con istruzioni chiare,
  rimozione delle voci solo-estensione dalla Command Palette (`Ctrl+K`) e Service Worker
  `pv-studio-4.3.5` con aggiornamento automatico in background di `index.html`.

## Pubblicazione
- Carica tutti i file di questa cartella su GitHub Pages, Cloudflare Pages o Netlify (HTTPS).
- **Non caricare mai qui un `team_config.js` compilato con la tua chiave segreta** se il repository
  è pubblico: il collegamento a Drive si fa direttamente dall'app con il **Codice Invito Team**
  (Bridge Apps Script) generato dal PC.
- Font Fira Sans: licenza SIL Open Font License (`fonts/OFL-FiraSans.txt`).
