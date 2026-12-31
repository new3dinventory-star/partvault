# PartVault Studio

Il gestionale per un'officina che stampa ricambi in 3D: progetti con foto, file e revisioni, ordini e coda di stampa, magazzino di pezzi e bobine, inventario, preventivi, etichette QR e vetrina per i clienti.

Funziona su telefono, tablet e computer, anche senza rete. I dati stanno sul dispositivo e, se vuoi, si sincronizzano con tutto il team attraverso una cartella di Google Drive. Non c'è nessun server da pagare.

Le novità di ogni versione sono nel [CHANGELOG](CHANGELOG.md).

## Si parte in tre passi

1. **Metti i file online.** Crea un repository su GitHub, carica tutto il contenuto di questa cartella e attiva *Settings → Pages*. L'app è all'indirizzo che ti dà GitHub.
   Dal browser GitHub accetta al massimo 100 file per volta e qui sono di più: carica prima i file sciolti, poi le cartelle.
2. **Installala.** Apri l'indirizzo e scegli *Installa* (Chrome, Edge, Android) oppure *Condividi → Aggiungi a Home* (iPhone, iPad).
3. **Crea la password** quando l'app te la propone.

Per usarla da solo basta questo.

## Lavorare in più persone

Serve una cartella di Google Drive e uno script gratuito che fa da ponte.

1. Crea la cartella su Drive e copiane il link.
2. In PartVault apri *Impostazioni → Cloud Drive*, incolla il link e premi **Copia script**.
3. Su [script.google.com](https://script.google.com) crea un progetto, incolla lo script e scrivi una chiave lunga e casuale al posto di `CAMBIA_QUESTA_CHIAVE_SEGRETA`.
4. *Esegui il deployment → Nuovo deployment → App web*, eseguita come **Me**, accesso **Chiunque**. Copia l'indirizzo che finisce in `/exec`.
5. Torna in PartVault, incolla indirizzo e chiave, premi *Testa connessione* e poi *Sincronizza ora*.
6. In *Impostazioni → Accesso* crea la password: da ora vale per tutto il team.

**Aggiungere un collega:** *Esporta team_config.js* e carica il file sul sito, oppure *Copia codice invito*. In tutti e due i casi il collega scrive la password del team, che va detta a parte.

**Togliere un collega:** *Impostazioni → Accesso → Scollega*. Per sicurezza cambia anche la password. I dati già scaricati sul suo dispositivo restano lì.

## Aggiornare

> **Non sovrascrivere `team_config.js` e `catalogo_config.js`** se li hai personalizzati: quelli in questo archivio sono vuoti.

1. Carica i file nuovi sul repository. I dispositivi mostrano *Nuova versione pronta*.
2. Se il CHANGELOG dice che lo script Google va ripubblicato: copialo di nuovo da *Impostazioni → Cloud Drive*, incollalo al posto di quello vecchio, **riscrivi `SECRET_KEY`** e gli altri valori che avevi messo a mano, poi *Gestisci deployment → Modifica → Nuova versione*. L'indirizzo resta lo stesso.

**Passando dalla 9.8 alla 10.0:** basta caricare i file, lo script Google resta com'è. Poi guarda *Magazzino → Bobine*: se due bobine avevano lo stesso codice, lì trovi l'etichetta da ristampare.

**Passando dalla 9.7** (dal PIN alla password):

1. Carica i file e ripubblica lo script.
2. Apri l'app sul dispositivo principale, entra col PIN un'ultima volta, sincronizza e crea la password.
3. Apri l'app su ogni altro dispositivo e scrivi la password.
4. Quando li vedi tutti in *Impostazioni → Accesso*, cambia `SECRET_KEY` nello script e ripubblicalo. Così la chiave vecchia, che finora avevano tutti, non apre più niente.

## Sicurezza, in breve

- La password non lascia mai il dispositivo: allo script arriva una chiave ricavata con PBKDF2 (600.000 passaggi), e lo script ne conserva solo l'impronta.
- Dopo 8 errori lo script si ferma 15 minuti. Chi è già collegato non ne risente.
- Il blocco schermo tiene lontano chi prende in mano il telefono, ma **non cifra i dati** sul dispositivo. Su un PC condiviso usa un utente Windows o Mac separato.
- Password dimenticata: *Password dimenticata?* nella schermata di accesso chiede la `SECRET_KEY`. In alternativa, nell'editor di Apps Script esegui `azzeraPasswordTeam`.
- L'Access Code della stampante resta sul PC e non è cifrato.

## App desktop (Windows e macOS)

Serve per vedere le stampanti Bambu Lab in tempo reale sulla rete locale. Per tutto il resto basta il browser.

### Creare l'installer (senza installare nulla sul PC)
1. Carica tutti i file di questo archivio (incluse le cartelle `src-tauri/`, `scripts/`, `.github/` e `package.json`) nel tuo repository GitHub di PartVault.
2. Su GitHub vai su **Settings → Actions → General → Workflow permissions** e assicurati che sia spuntato **"Read and write permissions"**.
3. Apri la scheda **Actions → Build PartVault Desktop (Tauri v2) → Run workflow** (oppure crea un tag, vedi *Pubblicare un aggiornamento* sotto): dopo ~5–8 minuti scarichi direttamente `PartVault-Desktop-Windows-x64` (`.exe`/`.msi`) o `PartVault-Desktop-macOS-AppleSilicon` (`.dmg`).
4. Per gli aggiornamenti automatici completa la sezione qui sotto.

### Se il workflow resta fermo su "Queued"
Un job fermo in coda sta aspettando che GitHub gli assegni una macchina: non dipende dai file. Guarda [githubstatus.com](https://www.githubstatus.com): se *Actions* non è verde, aspetta che torni a posto, poi apri il run, *Cancel workflow* e *Re-run all jobs*. Se è tutto verde, controlla in *Settings → Billing* di non aver finito i minuti (conta solo per i repository privati).

### Aggiornamenti automatici (si configurano una volta, 10 minuti)
> Requisito: il repository GitHub deve essere **pubblico** (lo è già se pubblichi la PWA su GitHub Pages con un account gratuito). Le app scaricano `latest.json` e gli installer dalle Release senza credenziali.

1. **Genera la chiave di firma** sul tuo PC, nella cartella del progetto (serve Node.js). Scegli una password e conservala:
   - Windows (PowerShell): `npx tauri signer generate -w "$env:USERPROFILE\.tauri\partvault-updater.key"`
   - macOS: `npx tauri signer generate -w "$HOME/.tauri/partvault-updater.key"`

   Vengono creati due file: `partvault-updater.key` (**privata**, non va mai nel repository) e `partvault-updater.key.pub` (pubblica).
2. Su GitHub apri **Settings → Secrets and variables → Actions → New repository secret** e crea tre Secrets:
   | Nome | Valore |
   |---|---|
   | `TAURI_SIGNING_PRIVATE_KEY` | tutto il contenuto del file `partvault-updater.key` |
   | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | la password scelta al punto 1 |
   | `TAURI_UPDATER_PUBKEY` | tutto il contenuto del file `partvault-updater.key.pub` |
3. **Fai un backup della chiave privata e della password** (per esempio in un password manager). Se le perdi, le app già installate non potranno più aggiornarsi da sole e andrà reinstallata a mano una versione con una chiave nuova.
4. **La prima volta si installa a mano:** scarica l'installer dalla Release su ogni PC. Poi gli aggiornamenti arrivano da soli.

Senza i Secrets il workflow funziona comunque: crea gli installer senza Auto-Updater e lo segnala con un avviso giallo nel tab Actions.

### Pubblicare un aggiornamento
```bash
npm run bump -- 10.0.1                       # aggiorna la versione in tutti i file
git commit -am "PartVault 10.0.1"
git tag -a v10.0.1 -m "• Novità 1
• Novità 2"                                  # il messaggio del tag diventa il testo "Novità" nell'app
git push --follow-tags
```
Dopo 10-15 minuti la Release `v10.0.1` è pubblicata e ogni PartVault Desktop mostra l'avviso al controllo successivo (subito con *Controlla aggiornamenti*). Per bloccare un aggiornamento prima che parta, annulla il workflow nel tab Actions finché la Release è ancora in bozza.

## Per chi modifica il codice

Non c'è nessun passaggio di compilazione: i file sono quelli che girano.

```bash
npm ci                            # la prima volta
npx playwright install chromium   # la prima volta
npm test                          # tutto: codice, script Google, sync, prove nel browser (circa 15 minuti)
cd src-tauri && cargo test        # la parte desktop
```

| File | Cosa contiene |
|---|---|
| `base.js` | stato e funzioni comuni. In cima spiega come si parlano i file |
| `ordini.js` `ordini_vista.js` `ordine_modulo.js` `magazzino_vista.js` `filamenti.js` `ricambi.js` `scheda.js` `stampanti.js` `archivio.js` `documenti.js` `studio3d.js` `comandi.js` `impostazioni.js` | una parte dell'app ciascuno |
| `app.js` | avvio, navigazione e sincronizzazione |
| `accesso.js` `indietro.js` `registro.js` | password e blocco, tasto Indietro, registro dei problemi |
| `sigle.js` `conti_ordini.js` `movimenti.js` `piatti.js` | i conti, senza interfaccia: sigle, ordini, giacenze, piatti |
| `drive_sync.js` `sync_merge.js` | dialogo con Google Drive e unione delle modifiche |
| `apps_script_bridge.gs` | lo script Google. Dopo una modifica: `npm run embed-bridge` |
| `app.css` `look.css` `sezioni.css` `print.css` | base, aspetto, sezioni (ognuno vince sul precedente), stampa |
| `catalogo.*` | la vetrina pubblica, separata dall'app |
| `src-tauri/` | app desktop e collegamento alle stampanti |

`npm run bump -- X.Y.Z` cambia la versione ovunque.
