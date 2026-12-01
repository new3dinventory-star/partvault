# PartVault Studio v7.0.0 — Identità "Strato" (Standalone PWA)

Web App progressiva autonoma per officina di stampa 3D (Smartphone, Tablet e PC).

## Novità v7.0.0 — Restyling totale
- **Nuovo marchio:** una *P* affettata come nell'anteprima di uno slicer. Gli strati sono in alluminio, l'ultimo strato appena deposto è in ottone (il colore dell'ugello) e sotto c'è il piano di stampa. Il marchio è usato in icone PWA, favicon, maskable, Apple touch, schermata PIN, splash e scheda prodotto condivisibile (`icons/logo-mark.svg` è il sorgente vettoriale).
- **Palette:** Inchiostro `#13212D` (telaio), Ottone `#E2A93B` (azione primaria e stato attivo), Alluminio `#E8EAE7` (piano chiaro), Notte `#0E1821` (piano scuro). Il testo sui pulsanti primari è Inchiostro, non bianco.
- **Tipografia:** Archivo Black (OFL, inclusa in `fonts/`) per titoli di vista, prezzi e numeri chiave; Fira Sans per tutto il resto; il monospace è riservato ai codici tecnici.
- **Desktop (>1180 px):** rail Inchiostro fisso, uguale in entrambi i temi, con indicatore attivo "a strati" in ottone. Il controllo segmentato attivo è un blocco Inchiostro. La scansione è nella barra comandi.
- **Telefono (≤760 px):** barra superiore e dock inferiore Inchiostro che incorniciano il piano, come il portale sopra il piatto di stampa. Il dock è una lastra a filo del bordo, con il pulsante *Scansiona* come blocco d'ottone in rilievo. Titoli grandi in Archivo Black.
- **Tablet (761–1180 px):** rail verticale stretta in Inchiostro.
- **Schermata PIN:** piano Inchiostro con texture a strati, tastierino a tasti squadrati e indicatori PIN a barre.

## Correzioni incluse
- La chiusura dell'editor (Annulla, X, Esc, clic fuori) non funzionava per un `ReferenceError: fromEditor`.
- Nel menu mobile *Riconosci Bobina* e *Archivio* mostravano "undefined" al posto dell'icona.
- Il pulsante "Chiudi" dell'editor su telefono sovrapponeva testo e freccia.
- La sottolineatura scorrevole sotto la sidebar desktop era fuori posizione.

## Struttura degli stili
`officina_v7.css` è caricato per ultimo e contiene l'intera identità v7: token per i temi chiaro e scuro e override dei componenti. Gli strati precedenti (`styles.css`, `pwa.css`, `atelier_v6.css`) restano come base strutturale. Cache e Service Worker: `?v=7.0.0`, `pv-studio-7.0.0-app1`.
