# PartVault Studio v8.0.0 — "Banco" (Standalone PWA)

Web App progressiva autonoma per officina di stampa 3D (Smartphone, Tablet e PC).

## Novità v8.0.0 — Nuovo impianto
**Desktop (>1180 px): elenco + scheda**
- Rail a icone da 84 px in Inchiostro con il pulsante "+" in ottone. Le voci hanno icona ed etichetta, l'indicatore attivo è "a strati" e lo stato di sincronizzazione è una spia sull'icona.
- La barra comandi riporta il titolo della vista in Archivo Black, la ricerca e gli strumenti.
- I ricambi diventano un **elenco a righe**: miniatura, codice, stato, nome, marca, materiale, giacenza modificabile e prezzo.
- Un clic apre la **Scheda Articolo fissa a destra** (460 px), senza finestra sovrapposta, con foto, costi, giacenza e tutte le azioni. **↑/↓** scorrono i ricambi, **Esc** chiude la scheda. Cambiando vista la scheda si chiude.
- In **Vista Cliente** il catalogo resta una vetrina a schede con foto grandi.

**Tablet (761–1180 px):** rail verticale e lo stesso elenco a righe.

**Telefono (≤760 px): app da banco**
- Blocco **Scansiona** in testa ai Ricambi (etichetta QR), con accesso diretto a Bobina e Colore.
- Elenco a righe con miniatura grande e giacenza modificabile con tasti da 46 px. Il menu ⋯ resta su ogni riga.
- La **Scheda Articolo si apre a pagina intera**, con foto a tutta larghezza, tasti giacenza da 58 px e barra azioni (Modifica, Coda, WhatsApp…).
- Barra app e dock in Inchiostro con il pulsante Scansiona in ottone.

**Identità** (dalla v7): marchio "P a strati", palette Inchiostro `#13212D` / Ottone `#E2A93B` / Alluminio, Archivo Black (OFL) + Fira Sans.

## Architettura degli stili
- `partvault.css` è l'**unico foglio di design**: token, temi chiaro e scuro, impaginazione per i tre formati e componenti.
- Gli strati di restyling precedenti (`atelier_v6.css`, `officina_v7.css`) sono stati **rimossi**.
- `styles.css` e `pwa.css` restano come base strutturale: stampa A4, etichette QR e termiche, scanner, gesti mobile.
- `layout_v8.js` (piccolo, senza logica dati) gestisce il pannello dettaglio docked, la riga evidenziata, ↑/↓ e il blocco Scansiona mobile.
- Cache e Service Worker: `?v=8.0.0`, `pv-studio-8.0.0-app1`.

## Correzioni (dalla v7)
- La chiusura dell'editor andava in errore (`ReferenceError: fromEditor`).
- Mancavano le icone "Riconosci Bobina" e "Archivio" nel menu mobile.
- Il pulsante "Chiudi" dell'editor su telefono si sovrapponeva alla freccia.
- La scheda prodotto condivisibile (WhatsApp) usa il nuovo marchio e la nuova palette.
