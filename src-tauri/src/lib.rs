mod bambu;
mod certificati;
mod copia;
mod mqtt;
#[cfg(desktop)]
mod updater;

use bambu::{BambuManager, BambuPrinterConfig, BambuPrinterSnapshot};
use base64::Engine;
use certificati::Certificati;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State, WindowEvent,
};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

struct DesktopPrefs {
    close_to_tray: AtomicBool,
    tray_hint_shown: AtomicBool,
}

#[tauri::command]
async fn bambu_sync_printers(
    app: AppHandle,
    mgr: State<'_, Arc<BambuManager>>,
    printers: Vec<BambuPrinterConfig>,
) -> Result<Vec<BambuPrinterSnapshot>, String> {
    mgr.sync_printers(app, printers).await;
    Ok(mgr.get_snapshots().await)
}

#[tauri::command]
async fn bambu_get_snapshot(
    mgr: State<'_, Arc<BambuManager>>,
) -> Result<Vec<BambuPrinterSnapshot>, String> {
    Ok(mgr.get_snapshots().await)
}

#[tauri::command]
async fn bambu_reconnect_printer(
    app: AppHandle,
    mgr: State<'_, Arc<BambuManager>>,
    printer_id: String,
) -> Result<bool, String> {
    Ok(mgr.reconnect_printer(app, printer_id).await)
}

/// "È la mia stampante": dimentica il certificato di prima e si ricollega, memorizzando quello nuovo.
#[tauri::command]
async fn bambu_trust_certificate(
    app: AppHandle,
    mgr: State<'_, Arc<BambuManager>>,
    certs: State<'_, Certificati>,
    printer_id: String,
) -> Result<bool, String> {
    let serial = mgr.serial_of(&printer_id).await.ok_or("Stampante non collegata")?;
    certs.dimentica(&serial)?;
    Ok(mgr.reconnect_printer(app, printer_id).await)
}

#[tauri::command]
fn send_native_notification(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
        .map_err(|e| e.to_string())
}

/// Estensioni che PartVault può scrivere su disco e aprire con il programma di sistema.
/// Qualsiasi altro tipo (.exe, .bat, .lnk, .js...) viene rifiutato, così un allegato
/// rinominato non può mai essere eseguito dal pulsante "Apri in Studio".
const ALLOWED_3D_EXT: &[&str] = &["3mf", "stl", "gcode"];

fn file_extension_lower(name: &str) -> String {
    std::path::Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

fn write_temp_3mf(
    app: &AppHandle,
    filename: &str,
    data_base64: &str,
    allowed_ext: &[&str],
) -> Result<(PathBuf, String), String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.trim())
        .map_err(|e| format!("File 3D non valido (base64): {}", e))?;

    let mut clean_name: String = filename
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    // Niente punti o spazi iniziali/finali (Windows li tratta in modo ambiguo)
    clean_name = clean_name.trim_matches(|c: char| c == '.' || c.is_whitespace()).to_string();
    if clean_name.is_empty() {
        clean_name = "ricambio.3mf".to_string();
    }
    let ext = file_extension_lower(&clean_name);
    if !allowed_ext.contains(&ext.as_str()) {
        return Err(format!(
            "Tipo di file non consentito ('{}'). Sono ammessi solo: {}.",
            if ext.is_empty() { "senza estensione".to_string() } else { format!(".{}", ext) },
            allowed_ext.iter().map(|e| format!(".{}", e)).collect::<Vec<_>>().join(", ")
        ));
    }
    // Un .3mf è sempre un archivio ZIP: se non lo è, il file è corrotto o non è ciò che dichiara.
    if ext == "3mf" && !bytes.starts_with(b"PK\x03\x04") {
        return Err("Il file .3mf non è valido (non è un archivio 3MF).".to_string());
    }

    let base_dir = app
        .path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir());
    let export_dir = base_dir.join("bambu_exports");
    std::fs::create_dir_all(&export_dir).map_err(|e| format!("Impossibile creare cartella cache: {}", e))?;
    let out_path = export_dir.join(&clean_name);
    std::fs::write(&out_path, &bytes).map_err(|e| format!("Impossibile scrivere file 3D: {}", e))?;
    Ok((out_path, clean_name))
}

#[tauri::command]
fn open_3mf_in_bambu_connect(
    app: AppHandle,
    filename: String,
    data_base64: String,
) -> Result<String, String> {
    // Bambu Connect importa solo progetti .3mf: per gli altri tipi il frontend ripiega su Bambu Studio
    let (out_path, clean_name) = write_temp_3mf(&app, &filename, &data_base64, &["3mf"])?;
    let path_str = out_path.to_string_lossy().to_string();
    let url = format!(
        "bambu-connect://import-file?path={}&name={}&version=v1.0.0",
        urlencoding::encode(&path_str),
        urlencoding::encode(&clean_name)
    );
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| format!("Bambu Connect non trovato o non avviabile ({}). Usa 'Apri in Bambu Studio'.", e))?;
    Ok(path_str)
}

#[tauri::command]
fn open_3mf_in_system_app(
    app: AppHandle,
    filename: String,
    data_base64: String,
) -> Result<String, String> {
    let (out_path, _) = write_temp_3mf(&app, &filename, &data_base64, ALLOWED_3D_EXT)?;
    let path_str = out_path.to_string_lossy().to_string();
    app.opener()
        .open_path(&path_str, None::<&str>)
        .map_err(|e| format!("Impossibile aprire il file nel programma di sistema (Bambu Studio): {}", e))?;
    Ok(path_str)
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let lower = url.trim_start().to_ascii_lowercase();
    if !["https://", "http://", "mailto:", "tel:"].iter().any(|s| lower.starts_with(s)) {
        return Err("Sono consentiti solo siti web, indirizzi email e numeri di telefono.".to_string());
    }
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_close_to_tray(prefs: State<'_, Arc<DesktopPrefs>>, enabled: bool) {
    prefs.close_to_tray.store(enabled, Ordering::Relaxed);
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let bambu_mgr = Arc::new(BambuManager::new());
    let prefs = Arc::new(DesktopPrefs {
        close_to_tray: AtomicBool::new(true),
        tray_hint_shown: AtomicBool::new(false),
    });

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                show_main_window(app);
            }))
            .plugin(tauri_plugin_updater::Builder::new().build())
            .manage(updater::UpdaterState::default());
    }

    let prefs_for_close = Arc::clone(&prefs);

    builder
        .manage(bambu_mgr)
        .manage(prefs)
        .invoke_handler(tauri::generate_handler![
            bambu_sync_printers,
            bambu_get_snapshot,
            bambu_reconnect_printer,
            bambu_trust_certificate,
            send_native_notification,
            open_3mf_in_bambu_connect,
            open_3mf_in_system_app,
            open_external_url,
            set_close_to_tray,
            copia::copia_dove,
            copia::copia_elenco,
            copia::copia_scrivi,
            copia::copia_apri,
            #[cfg(desktop)]
            updater::updater_status,
            #[cfg(desktop)]
            updater::updater_check,
            #[cfg(desktop)]
            updater::updater_install
        ])
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            app.manage(Certificati::new(dir.join("certificati_stampanti.json")));

            let open_item = MenuItem::with_id(app, "open", "Apri PartVault Studio", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Esci da PartVault", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("main_tray")
                .tooltip("PartVault Studio — Officina 3D")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if prefs_for_close.close_to_tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                    if !prefs_for_close.tray_hint_shown.swap(true, Ordering::Relaxed) {
                        let _ = window
                            .app_handle()
                            .notification()
                            .builder()
                            .title("PartVault resta attivo in background")
                            .body("Monitoraggio stampanti Bambu Lab attivo nell'area di notifica. Clicca l'icona per riaprire.")
                            .show();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Errore avvio PartVault Studio Desktop");
}
