// PartVault Studio — Auto-Updater nativo (tauri-plugin-updater).
//
// Il frontend non usa direttamente i comandi del plugin: passa da questi due comandi,
// così la logica resta in un posto solo e la webview non riceve permessi extra.
//   updater_check   -> chiede a GitHub Releases (latest.json) se c'è una versione più nuova
//   updater_install -> scarica, verifica la firma, installa e riavvia l'app
//
// Eventi verso il frontend:
//   "updater://progress"   { downloaded, total }   durante il download
//   "updater://installing" {}                      download verificato, installazione in corso

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Aggiornamento trovato dall'ultimo controllo, pronto per essere installato.
#[derive(Default)]
pub struct UpdaterState {
    pending: Mutex<Option<Update>>,
    installing: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// false se questa build non ha chiave pubblica o endpoint (es. compilata senza i Secrets)
    configured: bool,
    available: bool,
    current_version: String,
    version: Option<String>,
    notes: Option<String>,
    /// data di pubblicazione in millisecondi Unix, se presente in latest.json
    date_ms: Option<i64>,
}

#[derive(Clone, Serialize)]
struct ProgressPayload {
    downloaded: u64,
    total: Option<u64>,
}

/// Vero se la configurazione del plugin contiene chiave pubblica ed endpoint.
fn updater_configured(app: &AppHandle) -> bool {
    let Some(cfg) = app.config().plugins.0.get("updater") else {
        return false;
    };
    let has_key = cfg
        .get("pubkey")
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_endpoint = cfg
        .get("endpoints")
        .and_then(|v| v.as_array())
        .map(|a| !a.is_empty())
        .unwrap_or(false);
    has_key && has_endpoint
}

fn friendly_error(prefix: &str, err: impl std::fmt::Display) -> String {
    let raw = err.to_string();
    let lower = raw.to_ascii_lowercase();
    let hint = if lower.contains("signed for version") || lower.contains("tampered") || lower.contains("signed version") {
        "il pacchetto non corrisponde alla versione annunciata, installazione annullata per sicurezza"
    } else if lower.contains("signature") || lower.contains("minisign") {
        "la firma del pacchetto non è valida, installazione annullata per sicurezza"
    } else if lower.contains("platform") && lower.contains("not found") {
        "la release non contiene ancora il pacchetto per questo sistema (riprova tra qualche minuto)"
    } else if lower.contains("404") || lower.contains("not found") {
        "nessuna release pubblicata trovata su GitHub"
    } else if lower.contains("dns") || lower.contains("connect") || lower.contains("timed out") || lower.contains("network") {
        "impossibile contattare GitHub (connessione assente?)"
    } else {
        ""
    };
    if hint.is_empty() {
        format!("{}: {}", prefix, raw)
    } else {
        format!("{}: {} ({})", prefix, hint, raw)
    }
}

/// Stato locale (versione installata, updater configurato) senza accesso alla rete.
#[tauri::command]
pub fn updater_status(app: AppHandle) -> UpdateInfo {
    UpdateInfo {
        configured: updater_configured(&app),
        available: false,
        current_version: app.package_info().version.to_string(),
        version: None,
        notes: None,
        date_ms: None,
    }
}

#[tauri::command]
pub async fn updater_check(app: AppHandle, state: State<'_, UpdaterState>) -> Result<UpdateInfo, String> {
    let current_version = app.package_info().version.to_string();
    let mut info = UpdateInfo {
        configured: updater_configured(&app),
        available: false,
        current_version,
        version: None,
        notes: None,
        date_ms: None,
    };
    if !info.configured {
        return Ok(info);
    }
    if state.installing.load(Ordering::SeqCst) {
        return Err("Aggiornamento già in corso.".to_string());
    }

    // Il timeout del plugin vale anche per il download dell'installer (10-20 MB):
    // lo teniamo largo e limitiamo a parte la sola fase di controllo.
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(15 * 60))
        .build()
        .map_err(|e| friendly_error("Updater non disponibile", e))?;
    let found = tokio::time::timeout(Duration::from_secs(30), updater.check())
        .await
        .map_err(|_| "Controllo aggiornamenti non riuscito: GitHub non risponde (timeout 30 s).".to_string())?
        .map_err(|e| friendly_error("Controllo aggiornamenti non riuscito", e))?;

    let mut pending = state.pending.lock().map_err(|_| "Stato updater non disponibile".to_string())?;
    match found {
        Some(update) => {
            info.available = true;
            info.version = Some(update.version.clone());
            info.notes = update.body.clone().filter(|b| !b.trim().is_empty());
            info.date_ms = update.date.map(|d| d.unix_timestamp() * 1000);
            *pending = Some(update);
        }
        None => {
            *pending = None;
        }
    }
    Ok(info)
}

#[tauri::command]
pub async fn updater_install(app: AppHandle, state: State<'_, UpdaterState>) -> Result<(), String> {
    let update = {
        let pending = state.pending.lock().map_err(|_| "Stato updater non disponibile".to_string())?;
        pending.clone()
    }
    .ok_or_else(|| "Nessun aggiornamento pronto: premi di nuovo \"Controlla aggiornamenti\".".to_string())?;

    if state.installing.swap(true, Ordering::SeqCst) {
        return Err("Aggiornamento già in corso.".to_string());
    }

    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let app_progress = app.clone();
    let app_installing = app.clone();

    let result = update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let done = total.map(|t| downloaded >= t).unwrap_or(false);
                if done || last_emit.elapsed() >= Duration::from_millis(150) {
                    last_emit = Instant::now();
                    let _ = app_progress.emit("updater://progress", ProgressPayload { downloaded, total });
                }
            },
            move || {
                let _ = app_installing.emit("updater://installing", ());
            },
        )
        .await;

    match result {
        Ok(()) => {
            // Su Windows l'installer NSIS chiude l'app da solo prima di arrivare qui;
            // su macOS il bundle è già stato sostituito: basta riavviare.
            app.restart();
        }
        Err(e) => {
            state.installing.store(false, Ordering::SeqCst);
            Err(friendly_error("Aggiornamento non riuscito", e))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::friendly_error;

    #[test]
    fn errors_are_explained_in_italian() {
        let tampered = friendly_error(
            "Aggiornamento non riuscito",
            "The update was signed for version 9.3.17 but the update endpoint announced version 9.3.18.",
        );
        assert!(tampered.contains("non corrisponde alla versione annunciata"), "{}", tampered);

        let bad_sig = friendly_error("Aggiornamento non riuscito", "minisign error: signature verification failed");
        assert!(bad_sig.contains("firma del pacchetto non è valida"), "{}", bad_sig);

        let offline = friendly_error("Controllo aggiornamenti non riuscito", "error sending request: dns error");
        assert!(offline.contains("impossibile contattare GitHub"), "{}", offline);

        let other = friendly_error("X", "qualcosa di strano");
        assert_eq!(other, "X: qualcosa di strano");
    }
}
