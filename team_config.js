// =========================================================================
// PartVault v4.3 — Configurazione Zero-Setup del Team (team_config.js)
// =========================================================================
// Compila questo file una sola volta prima di consegnare la cartella/ZIP
// dell'estensione ai colleghi o alla cliente: al primo avvio PartVault si
// collega e si sincronizza automaticamente senza toccare le Impostazioni!
//
// SUGGERIMENTO: Puoi generare questo file gia compilato con 1 clic da
// PartVault -> Impostazioni & Drive -> "Esporta team_config.js".
// =========================================================================

const TEAM_CONFIG = {
  // Imposta su true quando hai inserito i dati qui sotto
  enabled: false,

  // Nome azienda/studio mostrato nell'header e nei PDF clienti
  companyName: 'PartVault Studio',

  // Link della cartella Google Drive condivisa con il team
  driveFolderUrl: '',

  // Motore sync: 'bridge' (Google Apps Script - Zero Cloud Console) oppure 'oauth'
  syncEngine: 'bridge',

  // Se syncEngine === 'bridge'
  bridgeUrl: '',
  bridgeSecret: '',

  // Se syncEngine === 'oauth'
  driveClientId: '',

  // Opzioni Auto-Sync in background
  autoSyncEnabled: true,
  pollIntervalSeconds: 60, // 30, 60, 300 oppure 0 (solo avvio + salvataggio)
  syncMedia: true,

  // PIN iniziale per i nuovi PC (lascia '' per usare '1234')
  defaultPin: ''
};
