// =========================================================================
// PartVault Studio v9.2.0 — Configurazione Sicura Team (Accesso solo PIN)
// =========================================================================
// Genera questo file con 1 clic da:
//   PartVault -> Impostazioni -> Team, PIN & Backup -> "Esporta team_config.js (Solo PIN)"
// e caricalo nella radice del tuo hosting HTTPS (es. GitHub Pages).
//
// SICUREZZA: questo file NON contiene la SECRET_KEY ne il PIN.
// Quando un collega apre la PWA su un nuovo dispositivo e inserisce il PIN del team,
// Google Apps Script verifica l'hash del PIN (con blocco anti-tentativi), consegna la
// sessione al dispositivo e avvia subito la sincronizzazione completa.
// =========================================================================

const TEAM_CONFIG = {
  enabled: false,
  pinUnlockEnabled: true,
  companyName: 'PartVault Studio',
  driveFolderUrl: '',
  syncEngine: 'bridge',
  bridgeUrl: '',
  bridgeSecret: '',
  driveClientId: '',
  autoSyncEnabled: true,
  pollIntervalSeconds: 60,
  syncMedia: 'cover',
  defaultPin: ''
};
