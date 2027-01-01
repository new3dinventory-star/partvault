# PartVault Studio

Il gestionale per un'officina che stampa ricambi in 3D: progetti con foto, file e revisioni, ordini e coda di stampa, magazzino di pezzi e bobine, inventario, preventivi, etichette QR e vetrina per i clienti.

Funziona su telefono, tablet e computer, anche senza rete. I dati stanno sul dispositivo e, se vuoi, si sincronizzano con tutto il team attraverso una cartella di Google Drive. Non c'è nessun server da pagare.

Le novità di ogni versione sono nel [CHANGELOG](CHANGELOG.md).

## Solo per te e per chi decidi tu

PartVault è un'app privata. Un dispositivo vuoto non può cominciare un archivio suo: entra solo nel tuo, con il codice di un dispositivo già dentro e la password del team.

**Chiudi il sito, una volta sola:** sul dispositivo Titolare apri *Impostazioni → Accesso → Chiudere il sito sul tuo archivio*, scarica `team_config.js` e caricalo accanto a `index.html`. Da quel momento chi apre l'indirizzo trova soltanto la richiesta della password del team, e un codice di un altro archivio viene rifiutato. Vale anche per l'app desktop, se il file è nel repository quando crei l'installer.

**Cosa questo non può impedire.** I file di un sito pubblico si possono scaricare: chi sa programmare può farsene una copia e modificarla per sé. Non vedrebbe comunque niente di tuo, perché i dati li dà solo lo script Google a chi ha la password. Per chiudere anche i file serve un servizio che chieda di identificarsi prima di mostrare il sito.

## Si parte in quattro passi

1. **Metti i file online.** Crea un repository su GitHub, carica tutto il contenuto di questa cartella e attiva *Settings → Pages*. L'app è all'indirizzo che ti dà GitHub.
   Dal browser GitHub accetta al massimo 100 file per volta e qui sono di più: carica prima i file sciolti, poi le cartelle.
2. **Di' che sei tu.** Solo per il primo avvio, crea nel repository un file `team_config.js` con dentro questa riga:
   ```js
   const TEAM_CONFIG = { prima: true };
   ```
3. **Crea la password.** Apri l'indirizzo, scegli *Installa* (Chrome, Edge, Android) oppure *Condividi → Aggiungi a Home* (iPhone, iPad), e premi *Comincio da zero*.
4. **Togli quella riga.** Se colleghi Google Drive, sostituisci il file con quello vero, come scritto sopra. Se usi PartVault su un dispositivo solo, eliminalo.

## Lavorare in più persone

Serve una cartella di Google Drive e uno script gratuito che fa da ponte.

1. Crea la cartella su Drive e copiane il link.
2. In PartVault apri *Impostazioni → Google Drive*, incolla il link e premi **Copia lo script**.
3. Su [script.google.com](https://script.google.com) crea un progetto, incolla lo script e scrivi una chiave lunga e casuale al posto di `CAMBIA_QUESTA_CHIAVE_SEGRETA`.
4. *Esegui il deployment → Nuovo deployment → App web*, eseguita come **Me**, accesso **Chiunque**. Copia l'indirizzo che finisce in `/exec`.
5. Torna in PartVault, incolla indirizzo e chiave e premi **Collega**: prova il collegamento e sincronizza subito.
6. In *Impostazioni → Accesso* crea la password: da ora vale per tutto il team.
7. Subito dopo l'app ti propone il **recupero**: un'email per il codice e 8 codici di riserva da stampare. Fallo adesso, quando la password la ricordi.

**Aggiungere un collega o un dispositivo**, o far rientrare un telefono a cui si sono cancellati i dati: in *Impostazioni → Accesso → Aggiungi un dispositivo* compare un codice QR. Sull'altro si apre PartVault, si inquadra il codice e si scrive la password del team. Su un computer si incolla il link. Su iPhone inquadralo da PartVault, non dalla fotocamera: quella apre Safari, che ha una memoria separata dall'app sulla Home.

Con `team_config.js` sul sito il codice non serve: basta la password del team, anche a browser appena pulito.

**Togliere un collega:** *Impostazioni → Accesso → Scollega*. Per sicurezza cambia anche la password. Con *Cancella anche i dati* il suo dispositivo si svuota alla prima volta che si riapre con internet.

**Titolari e Collaboratori:** in *Impostazioni → Accesso* scegli per ogni dispositivo. Un Collaboratore lavora su tutto, ma non elimina progetti e non cambia password, ruoli e impostazioni comuni. **La cartella di Drive non va condivisa con i colleghi**: passano dallo script e non ne hanno bisogno.

## Dal telefono, in officina

- **Il pulsante d'oro al centro** apre la fotocamera. Inquadri l'etichetta di un pezzo e trovi −1 e +1, gli ordini che lo aspettano (*Avvia*, *Finita*, *Consegna*), *Stampa* e *Nuovo ordine*. Su una bobina trovi quanto resta, *Pesa* e *Usa questa*. La fotocamera resta accesa: chiudi la scheda e passi alla prossima etichetta.
- Accanto a *Codice* ci sono *Bobina* (dalla foto dell'etichetta del produttore) e *Colore*. Tenendo premuto il pulsante d'oro nasce un progetto nuovo.
- **Il "+" in alto** crea quello che serve nella sezione aperta: un ordine, un progetto, una bobina, una stampa per il magazzino.
- **Un progetto nuovo comincia dalla foto**: bastano quella, il nome e la marca. Resta *In revisione*, quindi i clienti non lo vedono finché non lo segni *Definitivo*.
- **⋮ in alto** contiene le azioni della sezione (Listino PDF, Invia al cliente, Etichette, CSV) e quelle generali.

## Impostazioni

Una pagina per argomento, e sotto ogni voce c'è scritto com'è messa. Quello che cambi **si salva da solo**: accanto compare *Salvato*. Solo il collegamento a Drive si conferma con un pulsante.

- **Per tutto il team:** Officina, Costi, Stampanti, Vetrina. Un Collaboratore le legge soltanto; delle stampanti segna anche la manutenzione fatta.
- **Collegamento e sicurezza:** Google Drive, Accesso (password e dispositivi), Copie di sicurezza.
- **Solo qui:** Questo dispositivo (nome, tema, suoni, notifiche, spazio) e Assistenza (versione, registro dei problemi, pulizie).

Non trovi una voce? La barra in alto cerca tra le impostazioni, anche con altre parole: "bolletta" porta al prezzo della corrente. Un errore di battitura non la ferma.

**Il costo di un progetto** è filamento, corrente e usura, calcolati da peso e tempo con le tariffe di *Costi*. Un costo scritto a mano resta quello che hai scritto.

## Al computer

- **Frecce:** con un dettaglio aperto di fianco, ↑ e ↓ passano al pezzo, all'ordine o alla bobina vicina; nelle griglie anche ← e →. Valgono pure nei menu. *Esc* chiude.
- **Ctrl+K** cerca e lancia i comandi; **?** elenca tutte le scorciatoie.
- **Coda per stampante**, nella Dashboard: le zone tratteggiate sono le ore in cui nessuno cambia il piatto. L'orario si imposta premendo la scritta sotto, e può essere un turno di notte (22-6).
- Le animazioni si riducono o si spengono in *Impostazioni → Questo dispositivo → Animazioni*, dispositivo per dispositivo.

## La vetrina e i clienti

1. *Impostazioni → Vetrina*: scrivi chi siete e i contatti, poi **Attiva la vetrina online**.
2. Premi **Crea le immagini**: servono ai progetti che hanno già un file 3D. Per quelli nuovi si creano da sole, da un computer.
3. *Progetti → Altro → Invia al cliente*: scegli che cosa mandare e a chi.

**Link corto con la foto su WhatsApp** (facoltativo): in *Impostazioni → Vetrina* premi *Scarica i due file*, carica `vetrina.html` e `vetrina.jpg` su GitHub accanto a `catalogo.html`, aspetta un minuto e premi *Controlla*. Gli aggiornamenti di PartVault non li toccano.

Le richieste dei clienti arrivano in cima agli *Ordini*.

**Avvisi per email** (facoltativo): scrivi l'indirizzo in *Impostazioni → Vetrina → Richieste dei clienti* e premi *Manda una prova*. La prima volta Google deve darti il permesso: vedi *Dalla 11.x alla 11.3 o successive* qui sotto. Se un giorno le email smettono di partire, l'app te lo dice e scrive il motivo nello stesso punto.

**Privacy:** accanto al pulsante con cui il cliente manda la richiesta c'è un'informativa già pronta. Completala in *Richieste e privacy* con ragione sociale e durata, e falla controllare a chi ti segue: PartVault non sostituisce un consulente. Con gli avvisi per email accesi, una copia di nome, contatto e messaggio resta nella tua posta: PartVault non la cancella, va tolta a mano.

## Aggiornare

> `team_config.js` e `catalogo_config.js` sono i file del tuo sito e dalla 11.7 non sono più in questo archivio. Se li hai già caricati, lasciali dove sono.

1. Carica i file nuovi sul repository. I dispositivi mostrano *Nuova versione pronta*.
2. Se il CHANGELOG dice che lo script Google va ripubblicato: copialo di nuovo da *Impostazioni → Google Drive*, incollalo al posto di quello vecchio, riscrivi `SECRET_KEY` e gli altri valori che avevi messo a mano (dalla 11.0 lo script li ricorda e non serve più), poi *Gestisci deployment → Modifica → Nuova versione*. L'indirizzo resta lo stesso.

**Dalla 11.4.1 o successive alla 11.7.1:** carica i file. Lo script Google non cambia. Aggiorna tutti i dispositivi Titolari: uno rimasto indietro, cambiando un'impostazione comune, riporta anche le altre a come le aveva lui. Poi guarda in Dashboard se ci sono *prezzi da controllare*.

**Dalla 11.3.1 o dalla 11.4.0 alla 11.4.1 o successive:** carica i file e ripubblica lo script Google, con i passi qui sotto. Finché non lo fai tutto continua a funzionare: cambia solo quali email di allarme partono.

**Dalla 11.x alla 11.3 o successive** (lo script va ripubblicato, una volta sola anche se salti delle versioni; chi ha già pubblicato quello della 11.3 lo ripubblica con la 11.4.1):

1. Copia lo script da *Impostazioni → Google Drive* e incollalo al posto di quello vecchio. `SECRET_KEY` non serve riscriverla. Salva.
2. In alto, nel menu delle funzioni, scegli `autorizzaEmail` e premi *Esegui*. Google chiede il permesso di mandare email a tuo nome: accetta. Se dice che l'app non è verificata, è il tuo script: *Avanzate → Vai al progetto*. Fallo prima di pubblicare: senza, i codici di recupero e gli allarmi non partono. Se lo hai già fatto con la 11.2 non serve rifarlo.
3. *Esegui il deployment → Gestisci deployment → Modifica → Nuova versione*. L'indirizzo resta lo stesso e tutti i dispositivi usano subito lo script nuovo.
4. Carica i file e aggiorna tutti i dispositivi: quelli con una versione vecchia dell'app non si allineano da soli.
5. Dal dispositivo del titolare: *Impostazioni → Accesso → Se la dimentichi → Imposta*.

**Se cambi l'indirizzo dello script** (un *Nuovo deployment*, oppure un progetto Google nuovo): su un dispositivo Titolare apri *Impostazioni → Google Drive → Cartella, script e chiave*, scrivilo e premi *Salva e prova*. Gli altri lo prendono da soli alla prima sincronizzazione.

- Stesso progetto Google: non viene chiesto niente a nessuno.
- Progetto Google nuovo: ognuno scrive la password del team una volta.
- **Lascia attivo il deployment vecchio** finché in *Impostazioni → Accesso* leggi "Tutti allineati". Un dispositivo che trova spento l'indirizzo vecchio non può sapere quello nuovo: gli serve un codice invito.
- Riesporta `team_config.js`, e controlla i link della vetrina già mandati: contengono l'indirizzo vecchio.

**Passando dalla 10.0 alla 11:** ripubblica prima lo script, con la `SECRET_KEY` riscritta un'ultima volta, poi carica i file. In *Impostazioni → Accesso* decidi chi è Collaboratore.

**Passando dalla 9.8:** guarda anche *Magazzino → Bobine*: se due bobine avevano lo stesso codice, lì trovi l'etichetta da ristampare.

**Passando dalla 9.7** (dal PIN alla password):

1. Carica i file e ripubblica lo script.
2. Apri l'app sul dispositivo principale, entra col PIN un'ultima volta, sincronizza e crea la password.
3. Apri l'app su ogni altro dispositivo e scrivi la password.
4. Quando li vedi tutti in *Impostazioni → Accesso*, cambia `SECRET_KEY` nello script e ripubblicalo. Così la chiave vecchia, che finora avevano tutti, non apre più niente.

## Sicurezza, in breve

- **L'account Google è la chiave di tutto**: attiva la verifica in due passaggi e non condividere la cartella di Drive.
- Lo script apre **una cartella sola**: quella del link che c'è in PartVault quando premi *Copia lo script*. Per cambiarla copia di nuovo lo script e ripubblicalo.
- Eliminare un progetto lo sposta in *Progetti eliminati* su Drive: si ripristina da *Progetti → Altro → Eliminati*. L'app desktop tiene anche una copia completa in *Documenti/PartVault*.
- La password non lascia mai il dispositivo: allo script arriva una chiave ricavata con PBKDF2 (600.000 passaggi), e lo script ne conserva solo l'impronta.
- **Password sbagliata più volte:** l'app fa aspettare 30 secondi, poi sempre di più, fino a un'ora. Dopo 8 errori lo script si ferma 15 minuti, poi 30, poi un'ora, e manda un'email di allarme, al massimo 10 al giorno. *Password cambiata*, *email di recupero cambiata* e *codice di riserva usato* hanno un conteggio loro, e arrivano anche se le altre sono finite. Lo stesso vale per i codici di recupero e per la `SECRET_KEY`. I dati non si cancellano mai e chi è già collegato non ne risente.
- Il blocco schermo tiene lontano chi prende in mano il telefono, ma **non cifra i dati** sul dispositivo. Su un PC condiviso usa un utente Windows o Mac separato.
- **Password dimenticata:** nella schermata di accesso premi *Password dimenticata?*. Va bene uno di questi: il codice che arriva all'email di recupero (vale 10 minuti e una volta), un codice di riserva, la `SECRET_KEY`. Poi crei una password nuova. La `SECRET_KEY` si legge su [script.google.com](https://script.google.com), nel progetto di PartVault, in *Impostazioni progetto → Proprietà script*.
- Per l'email di recupero usa una casella che legge solo il titolare: chi la apre può cambiare la password di tutti.
- Senza Drive la password è solo su quel dispositivo: vale solo un codice di riserva. Stampali.
- **Password cambiata:** gli altri dispositivi chiedono quella nuova alla prima apertura con internet, anche se avevano scelto *Mai*. Chi non la scrive entro 3 giorni smette di sincronizzare finché non lo fa; quello che ha già sul dispositivo resta. In *Impostazioni → Accesso* vedi chi manca.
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
npm run bump -- 11.6.1                       # aggiorna la versione in tutti i file
git commit -am "PartVault 11.6.1"
git tag -a v11.6.1 -m "• Novità 1
• Novità 2"                                  # il messaggio del tag diventa il testo "Novità" nell'app
git push --follow-tags
```
Dopo 10-15 minuti la Release `v11.6.1` è pubblicata e ogni PartVault Desktop mostra l'avviso al controllo successivo (subito con *Cerca aggiornamenti*, in *Impostazioni → Assistenza*). Per bloccare un aggiornamento prima che parta, annulla il workflow nel tab Actions finché la Release è ancora in bozza.

## Per chi modifica il codice

Non c'è nessun passaggio di compilazione: i file sono quelli che girano.

```bash
npm ci                            # la prima volta
npx playwright install chromium   # la prima volta
npm test                          # tutto: codice, script Google, sync, prove nel browser (circa 25 minuti)
cd src-tauri && cargo test        # la parte desktop
```

| File | Cosa contiene |
|---|---|
| `base.js` | stato e funzioni comuni. In cima spiega come si parlano i file |
| `ordini.js` `ordini_vista.js` `ordine_modulo.js` `magazzino_vista.js` `filamenti.js` `ricambi.js` `scheda.js` `stampanti.js` `archivio.js` `documenti.js` `studio3d.js` `comandi.js` `impostazioni.js` `impostazioni_vista.js` | una parte dell'app ciascuno |
| `app.js` | avvio, navigazione e sincronizzazione |
| `ingresso.js` | dispositivo nuovo o svuotato, codice QR per aggiungerne uno |
| `accesso.js` `indietro.js` `registro.js` | password e blocco, tasto Indietro, registro dei problemi |
| `allinea.js` `recupero.js` | dispositivi allineati a password e script, password dimenticata |
| `inquadra.js` | la scheda breve dopo aver inquadrato un'etichetta |
| `moto.js` `motion.js` | le animazioni: gli strumenti comuni (anche per la vetrina online) e dove si usano nell'app |
| `sigle.js` `conti_ordini.js` `movimenti.js` `piatti.js` | i conti, senza interfaccia: sigle, ordini, giacenze, piatti |
| `drive_sync.js` `sync_merge.js` | dialogo con Google Drive e unione delle modifiche |
| `apps_script_bridge.gs` | lo script Google. Dopo una modifica: `npm run embed-bridge` |
| `computer.js` | frecce negli elenchi, filo d'oro della riga scelta, sfondo che segue il mouse |
| `app.css` `look.css` `sezioni.css` `telefono.css` `computer.css` `impostazioni.css` `print.css` | base, aspetto, sezioni, telefono, computer, impostazioni (ognuno vince sul precedente), stampa |
| `vetrina.*` `giro.js` | la vetrina, la stessa per `showroom.js` (nell'app) e `catalogo.*` (online) |
| `resa3d.js` `resa_motore.js` `immagini.js` | dal file 3D alle immagini della vetrina, fuori dalla finestra |
| `costi.js` | i prezzi nati da un costo senza filamento, da controllare (11.6.1) |
| `invio.js` `richieste.js` | link e cartoline per i clienti, richieste che arrivano |
| `eliminati.js` `drive_archivio.js` `copie.js` `copia_pc.js` | progetti eliminati, copie automatiche, copia sul computer |
| `src-tauri/` | app desktop e collegamento alle stampanti |

`npm run bump -- X.Y.Z` cambia la versione ovunque.
