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
  "bridgeUrl": "https://script.google.com/macros/s/AKfycbzWlIbowDpwxeTV2eYrwyJGo3KXYFMFFF_VXFAMziHS8WB4WELeqC6gMuaOVUkHJ4T7Xw/exec",
  "bridgeSecret": "",
  "driveClientId": "",
  "autoSyncEnabled": true,
  "pollIntervalSeconds": 60,
  "syncMedia": "cover",
  "defaultPin": ""
};
