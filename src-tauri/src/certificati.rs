//! Certificati delle stampanti.
//!
//! Le Bambu usano un certificato fatto in casa: il sistema non può controllarlo e prima l'app accettava
//! qualunque apparecchio rispondesse a quell'indirizzo, mandandogli il codice di accesso.
//! Ora si ricorda l'impronta vista al primo collegamento (come fa SSH). Se cambia, il codice non parte
//! finché chi usa l'app non conferma che è proprio la sua stampante.

use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, PartialEq, Eq)]
pub enum Esito {
    /// Primo collegamento: impronta memorizzata.
    Nuovo,
    /// La stessa di sempre.
    Uguale,
    /// Diversa da quella memorizzata: non fidarsi.
    Cambiato,
}

pub struct Certificati {
    file: PathBuf,
    // Più stampanti si collegano insieme: una lettura e scrittura alla volta
    lucchetto: Mutex<()>,
}

fn impronta(der: &[u8]) -> String {
    Sha256::digest(der).iter().map(|b| format!("{:02x}", b)).collect()
}

fn leggi(file: &Path) -> Result<BTreeMap<String, String>, String> {
    match std::fs::read_to_string(file) {
        Ok(t) => serde_json::from_str(&t).map_err(|e| format!("Elenco certificati illeggibile: {}", e)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(e) => Err(format!("Elenco certificati non leggibile: {}", e)),
    }
}

fn scrivi(file: &Path, mappa: &BTreeMap<String, String>) -> Result<(), String> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Cartella dell'app non scrivibile: {}", e))?;
    }
    let testo = serde_json::to_string_pretty(mappa).map_err(|e| e.to_string())?;
    // Prima un file a parte, poi il cambio di nome: un'interruzione a metà non perde le impronte
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, testo).map_err(|e| format!("Certificato non salvato: {}", e))?;
    std::fs::rename(&tmp, file).map_err(|e| format!("Certificato non salvato: {}", e))
}

impl Certificati {
    pub fn new(file: PathBuf) -> Self {
        Self { file, lucchetto: Mutex::new(()) }
    }

    pub fn verifica(&self, seriale: &str, der: &[u8]) -> Result<Esito, String> {
        let _g = self.lucchetto.lock().unwrap_or_else(|e| e.into_inner());
        let mut mappa = leggi(&self.file)?;
        let ora = impronta(der);
        match mappa.get(seriale) {
            Some(prima) if *prima == ora => Ok(Esito::Uguale),
            Some(_) => Ok(Esito::Cambiato),
            None => {
                mappa.insert(seriale.to_string(), ora);
                scrivi(&self.file, &mappa)?;
                Ok(Esito::Nuovo)
            }
        }
    }

    /// L'utente ha confermato: al prossimo collegamento si memorizza il certificato nuovo.
    pub fn dimentica(&self, seriale: &str) -> Result<(), String> {
        let _g = self.lucchetto.lock().unwrap_or_else(|e| e.into_inner());
        let mut mappa = leggi(&self.file)?;
        if mappa.remove(seriale).is_some() {
            scrivi(&self.file, &mappa)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prova(nome: &str) -> Certificati {
        let dir = std::env::temp_dir().join(format!("pv-cert-{}-{}", nome, std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Certificati::new(dir.join("stampanti.json"))
    }

    #[test]
    fn il_primo_si_ricorda_e_quello_diverso_si_rifiuta() {
        let c = prova("base");
        assert_eq!(c.verifica("01S00C", b"certificato A").unwrap(), Esito::Nuovo);
        assert_eq!(c.verifica("01S00C", b"certificato A").unwrap(), Esito::Uguale);
        assert_eq!(c.verifica("01S00C", b"certificato B").unwrap(), Esito::Cambiato);
        // rifiutato vuol dire non memorizzato: quello buono resta quello di prima
        assert_eq!(c.verifica("01S00C", b"certificato A").unwrap(), Esito::Uguale);
    }

    #[test]
    fn ogni_stampante_ha_il_suo() {
        let c = prova("due");
        assert_eq!(c.verifica("UNO", b"A").unwrap(), Esito::Nuovo);
        assert_eq!(c.verifica("DUE", b"B").unwrap(), Esito::Nuovo);
        assert_eq!(c.verifica("UNO", b"B").unwrap(), Esito::Cambiato);
    }

    #[test]
    fn dopo_la_conferma_vale_quello_nuovo() {
        let c = prova("conferma");
        c.verifica("UNO", b"A").unwrap();
        c.dimentica("UNO").unwrap();
        assert_eq!(c.verifica("UNO", b"B").unwrap(), Esito::Nuovo);
        assert_eq!(c.verifica("UNO", b"A").unwrap(), Esito::Cambiato);
    }

    #[test]
    fn resta_dopo_il_riavvio() {
        let c = prova("riavvio");
        c.verifica("UNO", b"A").unwrap();
        let dopo = Certificati::new(c.file.clone());
        assert_eq!(dopo.verifica("UNO", b"B").unwrap(), Esito::Cambiato);
    }

    #[test]
    fn un_file_rovinato_non_fa_fidare_di_tutti() {
        let c = prova("rovinato");
        c.verifica("UNO", b"A").unwrap();
        std::fs::write(&c.file, "{ rotto").unwrap();
        assert!(c.verifica("UNO", b"B").is_err());
    }
}
