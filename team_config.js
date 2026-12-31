// Configurazione del team. Si genera da PartVault → Impostazioni → Accesso, team e backup →
// "Esporta team_config.js" e si carica accanto a index.html (es. GitHub Pages).
//
// Non contiene chiavi né password. Chi apre l'app su un dispositivo nuovo scrive la password del
// team: la controlla lo script Google (con un limite ai tentativi), che dà a quel dispositivo una
// chiave sua. La chiave si può togliere da Impostazioni senza toccare gli altri dispositivi.

const TEAM_CONFIG = {
  enabled: false,
  passwordUnlockEnabled: true,
  companyName: 'PartVault Studio',
  driveFolderUrl: '',
  syncEngine: 'bridge',
  bridgeUrl: '',
  bridgeSecret: '',
  driveClientId: '',
  autoSyncEnabled: true,
  pollIntervalSeconds: 60,
  syncMedia: 'cover'
};
