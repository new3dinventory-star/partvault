# PartVault Studio v6.0.0 — Precision Atelier (Standalone PWA)

Web App progressiva autonoma per la gestione dell'officina di stampa 3D su **smartphone, tablet e PC** (installabile come app nativa senza barra del browser, 100% offline-first + sincronizzazione Team via Google Drive Apps Script Bridge).

## Novità del Restyling Totale v6.0.0 ("Precision Atelier")
- **Design System unificato (`atelier_v6.css`):** superfici *Alabaster Ceramic* (tema chiaro per capannoni luminosi) e *Obsidian Graphite* (tema scuro OLED) con tema **Automatico** predefinito, numeri tabellari su tutti i valori e grammatica cromatica strettamente semantica (Teal per azioni primarie, Giallo nastro termico solo per codici macchina, Emerald/Amber/Crimson solo per stati).
- **Shell PWA nativa multipiattaforma:** header vetrato traslucido adattivo al tema su Desktop, barra superiore sfumata e **dock flottante a pillola** su Smartphone con pulsante centrale **Scansiona** (Hub QR · Bobina AI · Color Matcher; pressione lunga = `+ Nuovo Ricambio`).
- **Schede & Workbench ridisegnati:** card Ricambi pulite con fotogramma protagonista e controlli giacenza da guanto (`48 px` touch), card Filamenti con barra residuo, Kanban Ordini con controllo pre-stampa, Editor Ricambio *Nome-Prima* con magazzino visibile e sezioni `<details>`, e **Schermata PIN Vault** con tastierino circolare traslucido.
- **Suite completa di officina:** Scheda Cliente Showroom HD per WhatsApp (senza codici/peso/materiale), Viewer 3D On-Demand in RAM con stima Shell+Core, Riconoscimento Bobine Gemini Vision Team + OCR offline + NFC, Color Matcher CIEDE2000 (213 RAL Classic) e Sincronizzazione Totale Team + PIN.

## Pubblicazione / Aggiornamento
Carica tutti i file estratti dallo ZIP nella radice del tuo hosting HTTPS (es. GitHub Pages): il Service Worker `pv-studio-6.0.0-app1` aggiornerà automaticamente tutti i 40 asset su ogni dispositivo del team.
