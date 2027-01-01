// Controllo del codice (npm run lint). Poche regole, tutte su errori veri:
// una funzione definita due volte (il difetto del pulsante "Nuovo Kit") o chiamata senza esistere.
import globals from 'globals';

const appGlobals = Object.fromEntries([
  'PartDB', 'Platform', 'PVMovimenti', 'PVSigle', 'PVOrdini', 'PVAttrezzi', 'PVPiatti', 'PVRicette', 'PVPezzi', 'PVApp', 'DriveSync', 'Parser3MF', 'Viewer3D', 'CreatableCombobox', 'QRCodeGen', 'SpoolmanDB',
  'TEAM_CONFIG', 'chrome', 'google', 'Tesseract', 'BarcodeDetector', 'NDEFReader', 'module', 'PVAccesso', 'PVInterno'
].map((name) => [name, 'readonly']));

const rules = {
  'no-undef': 'error',
  'no-redeclare': ['error', { builtinGlobals: false }],
  'no-func-assign': 'error',
  'no-const-assign': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-dupe-else-if': 'error',
  'no-unreachable': 'error'
};

export default [
  { ignores: ['node_modules/', '.tauri-dist/', 'src-tauri/'] },
  { files: ['*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...globals.browser, ...globals.serviceworker, ...appGlobals } }, rules },
  { files: ['tests/*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser, PartDB: 'readonly', PVApp: 'readonly', PVCopiaPc: 'readonly', PVInvio: 'readonly', PVImmagini: 'readonly', PVAccesso: 'readonly', PVRegistro: 'readonly', DriveSync: 'readonly', PVCopie: 'readonly', PVMagazzino: 'readonly', PVMovimenti: 'readonly', PVSigle: 'readonly', PVOrdini: 'readonly', PVAttrezzi: 'readonly', PVPiatti: 'readonly', PVRicette: 'readonly', PVPezzi: 'readonly', Viewer3D: 'readonly', PVDashboard: 'readonly', Parser3MF: 'readonly', Platform: 'readonly' } }, rules }
];
