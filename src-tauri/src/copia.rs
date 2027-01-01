//! La seconda copia dell'archivio, in Documenti/PartVault: una cartella per progetto con file e scheda.
//! Da qui non si cancella mai niente e si scrive solo dentro quella cartella. Chi decide che cosa copiare è
//! copia_pc.js; qui si puliscono i nomi e si scrivono i file senza lasciarne a metà.

use base64::Engine;
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

const CARTELLA: &str = "PartVault";
const PROFONDITA: usize = 4;
const LUNGO: usize = 96; // con i percorsi di Windows (260 caratteri) c'è posto per tutti i livelli

#[derive(Serialize)]
pub struct FileSuDisco {
    /// Percorso dentro la cartella, sempre con "/"
    p: String,
    b: u64,
}

/// Un nome valido su Windows, macOS e Linux. None se non resta niente.
fn pulito(nome: &str) -> Option<String> {
    let mut n: String = nome
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect();
    n = n.trim().trim_end_matches(['.', ' ']).trim_start_matches('.').to_string();
    if n.is_empty() {
        return None;
    }
    if n.chars().count() > LUNGO {
        // si accorcia il nome, non l'estensione
        let (base, est) = match n.rfind('.') {
            Some(i) if i > 0 && n.len() - i <= 10 => (n[..i].to_string(), n[i..].to_string()),
            _ => (n.clone(), String::new()),
        };
        let tieni = LUNGO - est.chars().count();
        n = base.chars().take(tieni).collect::<String>().trim_end().to_string() + &est;
    }
    let radice = n.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    let riservato = matches!(radice.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (radice.len() == 4
            && (radice.starts_with("COM") || radice.starts_with("LPT"))
            && radice.ends_with(|c: char| c.is_ascii_digit()));
    Some(if riservato { format!("_{n}") } else { n })
}

/// Il percorso dentro la radice, con ogni pezzo pulito: ".." e percorsi assoluti non possono uscirne.
fn dentro(radice: &Path, percorso: &[String]) -> Result<PathBuf, String> {
    if percorso.is_empty() || percorso.len() > PROFONDITA {
        return Err("Percorso della copia non valido.".into());
    }
    let mut p = radice.to_path_buf();
    for pezzo in percorso {
        p.push(pulito(pezzo).ok_or("Nome di file vuoto nella copia.")?);
    }
    Ok(p)
}

fn relativo(radice: &Path, p: &Path) -> String {
    p.strip_prefix(radice)
        .unwrap_or(p)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("/")
}

/// Scrive prima accanto e poi scambia: se manca la corrente resta il file di prima, intero.
/// Senza `sostituisci` un file diverso con lo stesso nome non si tocca: quello nuovo diventa "nome (2)".
fn scrivi(radice: &Path, percorso: &[String], dati: &[u8], sostituisci: bool) -> Result<PathBuf, String> {
    let mut meta = dentro(radice, percorso)?;
    let dir = meta.parent().ok_or("Percorso della copia non valido.")?.to_path_buf();
    fs::create_dir_all(&dir).map_err(|e| format!("Non riesco a creare la cartella della copia: {e}"))?;
    if !sostituisci {
        let nome = meta.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let est = meta.extension().map(|s| format!(".{}", s.to_string_lossy())).unwrap_or_default();
        let mut n = 2;
        while meta.exists() {
            if fs::read(&meta).map(|x| x == dati).unwrap_or(false) {
                return Ok(meta); // c'è già, identico
            }
            meta = dir.join(format!("{nome} ({n}){est}"));
            n += 1;
        }
    }
    let provvisorio = dir.join(format!(".{}.parziale", std::process::id()));
    let esito = fs::File::create(&provvisorio)
        .and_then(|mut f| f.write_all(dati).and_then(|_| f.sync_all()))
        .and_then(|_| fs::rename(&provvisorio, &meta));
    if let Err(e) = esito {
        let _ = fs::remove_file(&provvisorio);
        return Err(format!("Non riesco a scrivere la copia: {e}"));
    }
    Ok(meta)
}

fn elenca(radice: &Path, dir: &Path, livello: usize, out: &mut Vec<FileSuDisco>) {
    let Ok(voci) = fs::read_dir(dir) else { return };
    for v in voci.flatten() {
        // file_type non segue i collegamenti: non si esce dalla cartella
        let Ok(tipo) = v.file_type() else { continue };
        if v.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        if tipo.is_dir() && livello < PROFONDITA {
            elenca(radice, &v.path(), livello + 1, out);
        } else if tipo.is_file() {
            out.push(FileSuDisco { p: relativo(radice, &v.path()), b: v.metadata().map(|m| m.len()).unwrap_or(0) });
        }
    }
}

fn radice(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .map(|d| d.join(CARTELLA))
        .map_err(|e| format!("Non trovo la cartella Documenti: {e}"))
}

#[tauri::command]
pub async fn copia_dove(app: AppHandle) -> Result<String, String> {
    Ok(radice(&app)?.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn copia_elenco(app: AppHandle) -> Result<Vec<FileSuDisco>, String> {
    let r = radice(&app)?;
    let mut out = Vec::new();
    elenca(&r, &r, 1, &mut out);
    Ok(out)
}

#[tauri::command]
pub async fn copia_scrivi(app: AppHandle, percorso: Vec<String>, dati: String, sostituisci: bool) -> Result<String, String> {
    let r = radice(&app)?;
    let byte = base64::engine::general_purpose::STANDARD
        .decode(dati.as_bytes())
        .map_err(|_| "Contenuto della copia non leggibile.".to_string())?;
    Ok(relativo(&r, &scrivi(&r, &percorso, &byte, sostituisci)?))
}

#[tauri::command]
pub async fn copia_apri(app: AppHandle) -> Result<(), String> {
    let r = radice(&app)?;
    fs::create_dir_all(&r).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(r.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("Non riesco ad aprire la cartella: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prova(nome: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("pv_copia_{}_{nome}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }
    fn via(p: &[&str]) -> Vec<String> {
        p.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn i_nomi_diventano_validi_ovunque() {
        assert_eq!(pulito("Boccola Ø 28: rev/B?.stl").unwrap(), "Boccola Ø 28_ rev_B_.stl");
        assert_eq!(pulito("fine. . ").unwrap(), "fine");
        assert_eq!(pulito("con.txt").unwrap(), "_con.txt");
        assert_eq!(pulito("LPT1").unwrap(), "_LPT1");
        assert_eq!(pulito("Concerto.txt").unwrap(), "Concerto.txt");
        assert!(pulito("..").is_none() && pulito("  ").is_none());
        let lungo = pulito(&format!("{}.3mf", "à".repeat(300))).unwrap();
        assert!(lungo.ends_with(".3mf") && lungo.chars().count() <= LUNGO);
    }

    #[test]
    fn non_si_esce_dalla_cartella() {
        let r = Path::new("/base");
        assert!(dentro(r, &via(&["..", "x"])).is_err());
        assert_eq!(dentro(r, &via(&["../../etc", "passwd"])).unwrap(), Path::new("/base/_.._etc/passwd"));
        assert!(dentro(r, &via(&["/etc/passwd"])).unwrap().starts_with(r));
        assert!(dentro(r, &[]).is_err() && dentro(r, &via(&["a", "b", "c", "d", "e"])).is_err());
    }

    #[test]
    fn un_file_diverso_non_copre_quello_di_prima() {
        let r = prova("doppio");
        let v = via(&["Progetti", "PAN-1", "File 3D", "a.stl"]);
        assert!(scrivi(&r, &v, b"uno", false).unwrap().ends_with("a.stl"));
        assert!(scrivi(&r, &v, b"uno", false).unwrap().ends_with("a.stl"));
        assert!(scrivi(&r, &v, b"due", false).unwrap().ends_with("a (2).stl"));
        assert_eq!(fs::read(r.join("Progetti/PAN-1/File 3D/a.stl")).unwrap(), b"uno");
        let s = via(&["Progetti", "PAN-1", "scheda.json"]);
        scrivi(&r, &s, b"1", true).unwrap();
        scrivi(&r, &s, b"22", true).unwrap();
        let mut l = Vec::new();
        elenca(&r, &r, 1, &mut l);
        let mut nomi: Vec<_> = l.iter().map(|f| format!("{} {}", f.p, f.b)).collect();
        nomi.sort();
        assert_eq!(nomi, ["Progetti/PAN-1/File 3D/a (2).stl 3", "Progetti/PAN-1/File 3D/a.stl 3", "Progetti/PAN-1/scheda.json 2"]);
        fs::remove_dir_all(&r).unwrap();
    }

    #[test]
    fn una_cartella_che_non_c_e_e_vuota() {
        let r = prova("assente");
        let mut l = Vec::new();
        elenca(&r, &r, 1, &mut l);
        assert!(l.is_empty());
    }
}
