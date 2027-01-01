// PartVault Studio — Configurazione del team (accesso con password)
// Carica questo file accanto a index.html (es. GitHub Pages): non contiene chiavi né password.
// I colleghi aprono l'app, scrivono la password del team e la sincronizzazione parte da sola.

const TEAM_CONFIG = {
  "enabled": true,
  "passwordUnlockEnabled": true,
  "companyName": "PartVault Studio",
  "driveFolderUrl": "https://drive.google.com/drive/folders/1dM-Oyfhzzc19_0mH0t2Duep86zLAhq4c?usp=drive_link",
  "syncEngine": "bridge",
  "bridgeUrl": "https://script.google.com/macros/s/AKfycbxXVRiUscGN_NeY2rp01k9lfPV3DDwiPaa9d_jx92jlCuWvKasLMPtvzbi1hTFcDljOAw/exec",
  "bridgeSecret": "",
  "driveClientId": "",
  "autoSyncEnabled": true,
  "pollIntervalSeconds": 60,
  "syncMedia": "cover"
};
