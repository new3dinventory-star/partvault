// PartVault Studio v9.2.0 — Configurazione Sicura Team (Accesso solo PIN)
// Carica questo file nella radice della PWA (es. GitHub Pages): NON contiene
// alcuna chiave segreta ne PIN. I colleghi apriranno l'app, digiteranno il PIN
// del team e la sincronizzazione Google Drive partira automaticamente.

const TEAM_CONFIG = {
  "enabled": true,
  "pinUnlockEnabled": true,
  "companyName": "PartVault Studio",
  "driveFolderUrl": "https://drive.google.com/drive/folders/1dM-Oyfhzzc19_0mH0t2Duep86zLAhq4c?usp=drive_link",
  "syncEngine": "bridge",
  "bridgeUrl": "https://script.google.com/macros/s/AKfycbxOlE8QFIrLYuQNJBOxAdK6EM0Bj0Py2NHs5oBJ84jXsB5mxMPgShnsxl-7xDqMYOkVag/exec",
  "bridgeSecret": "",
  "driveClientId": "",
  "autoSyncEnabled": true,
  "pollIntervalSeconds": 60,
  "syncMedia": "cover",
  "defaultPin": ""
};
