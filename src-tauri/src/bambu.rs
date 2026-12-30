use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use crate::certificati::{Certificati, Esito};
use crate::mqtt::{
    build_mqtt_connect, build_mqtt_publish, build_mqtt_subscribe, parse_publish, MqttReadBuffer,
};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{watch, Mutex};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BambuPrinterConfig {
    pub printer_id: String,
    pub name: String,
    pub ip: String,
    pub serial: String,
    pub access_code: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BambuAmsTray {
    pub ams_id: String,
    pub tray_id: String,
    pub label: String,
    pub material: String,
    pub sub_brand: String,
    pub color_hex: String,
    pub remain: i32,
    pub has_rfid: bool,
    pub is_active: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BambuHmsError {
    pub attr: u64,
    pub code: u64,
    pub display: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BambuPrinterSnapshot {
    pub printer_id: String,
    pub name: String,
    pub ip: String,
    pub serial: String,
    pub connected: bool,
    pub status_text: String,
    pub gcode_state: String,
    pub mc_percent: i32,
    pub remaining_minutes: i32,
    pub layer_num: i32,
    pub total_layer_num: i32,
    pub subtask_name: String,
    pub gcode_file: String,
    pub nozzle_temp: f64,
    pub nozzle_target: f64,
    pub bed_temp: f64,
    pub bed_target: f64,
    pub chamber_temp: f64,
    pub wifi_signal: String,
    pub active_tray_now: String,
    pub ams_trays: Vec<BambuAmsTray>,
    pub hms_errors: Vec<BambuHmsError>,
    pub last_error: String,
    /// Il certificato non è più quello del primo collegamento: serve la conferma di chi usa l'app
    pub cert_changed: bool,
    pub updated_at_ms: u64,
}

impl BambuPrinterSnapshot {
    fn new(cfg: &BambuPrinterConfig) -> Self {
        Self {
            printer_id: cfg.printer_id.clone(),
            name: cfg.name.clone(),
            ip: cfg.ip.clone(),
            serial: cfg.serial.clone(),
            connected: false,
            status_text: "Connessione LAN in corso...".to_string(),
            gcode_state: "OFFLINE".to_string(),
            mc_percent: 0,
            remaining_minutes: 0,
            layer_num: 0,
            total_layer_num: 0,
            subtask_name: String::new(),
            gcode_file: String::new(),
            nozzle_temp: 0.0,
            nozzle_target: 0.0,
            bed_temp: 0.0,
            bed_target: 0.0,
            chamber_temp: 0.0,
            wifi_signal: String::new(),
            active_tray_now: String::new(),
            ams_trays: Vec::new(),
            hms_errors: Vec::new(),
            last_error: String::new(),
            cert_changed: false,
            updated_at_ms: now_ms(),
        }
    }
}

struct WorkerEntry {
    cfg: BambuPrinterConfig,
    stop_tx: watch::Sender<bool>,
}

pub struct BambuManager {
    workers: Mutex<HashMap<String, WorkerEntry>>,
    snapshots: Arc<Mutex<HashMap<String, BambuPrinterSnapshot>>>,
}

impl BambuManager {
    pub fn new() -> Self {
        Self {
            workers: Mutex::new(HashMap::new()),
            snapshots: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn get_snapshots(&self) -> Vec<BambuPrinterSnapshot> {
        let map = self.snapshots.lock().await;
        map.values().cloned().collect()
    }

    pub async fn sync_printers(&self, app: AppHandle, printers: Vec<BambuPrinterConfig>) {
        let mut desired: HashMap<String, BambuPrinterConfig> = HashMap::new();
        for mut p in printers {
            p.ip = p.ip.trim().to_string();
            p.serial = p.serial.trim().to_uppercase();
            p.access_code = p.access_code.trim().to_string();
            if p.enabled && !p.ip.is_empty() && !p.serial.is_empty() && !p.access_code.is_empty() {
                desired.insert(p.printer_id.clone(), p);
            }
        }

        let mut workers = self.workers.lock().await;
        let mut snaps = self.snapshots.lock().await;

        // Stop removed or changed workers
        let existing_ids: Vec<String> = workers.keys().cloned().collect();
        for id in existing_ids {
            let need_stop = match desired.get(&id) {
                None => true,
                Some(new_cfg) => {
                    let cur = &workers[&id].cfg;
                    cur.ip != new_cfg.ip
                        || cur.serial != new_cfg.serial
                        || cur.access_code != new_cfg.access_code
                        || cur.name != new_cfg.name
                }
            };
            if need_stop {
                if let Some(w) = workers.remove(&id) {
                    let _ = w.stop_tx.send(true);
                }
                if !desired.contains_key(&id) {
                    snaps.remove(&id);
                }
            }
        }

        // Spawn missing workers
        for (id, cfg) in desired {
            if !workers.contains_key(&id) {
                let (stop_tx, stop_rx) = watch::channel(false);
                let init_snap = BambuPrinterSnapshot::new(&cfg);
                snaps.insert(id.clone(), init_snap.clone());
                let _ = app.emit("bambu://telemetry", &init_snap);

                let app_clone = app.clone();
                let snaps_clone = Arc::clone(&self.snapshots);
                let cfg_clone = cfg.clone();
                tauri::async_runtime::spawn(async move {
                    run_printer_worker(app_clone, snaps_clone, cfg_clone, stop_rx).await;
                });

                workers.insert(id, WorkerEntry { cfg, stop_tx });
            }
        }
    }

    pub async fn serial_of(&self, printer_id: &str) -> Option<String> {
        self.workers.lock().await.get(printer_id).map(|w| w.cfg.serial.clone())
    }

    pub async fn reconnect_printer(&self, app: AppHandle, printer_id: String) -> bool {
        let mut workers = self.workers.lock().await;
        if let Some(old) = workers.remove(&printer_id) {
            let _ = old.stop_tx.send(true);
            let cfg = old.cfg;
            let (stop_tx, stop_rx) = watch::channel(false);
            let app_clone = app.clone();
            let snaps_clone = Arc::clone(&self.snapshots);
            let cfg_clone = cfg.clone();
            tauri::async_runtime::spawn(async move {
                run_printer_worker(app_clone, snaps_clone, cfg_clone, stop_rx).await;
            });
            workers.insert(printer_id, WorkerEntry { cfg, stop_tx });
            return true;
        }
        false
    }
}

const CERT_CAMBIATO: &str = "Certificato diverso dal solito: codice di accesso non inviato";

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

async fn run_printer_worker(
    app: AppHandle,
    snapshots: Arc<Mutex<HashMap<String, BambuPrinterSnapshot>>>,
    cfg: BambuPrinterConfig,
    mut stop_rx: watch::Receiver<bool>,
) {
    let mut backoff_secs: u64 = 3;

    loop {
        if *stop_rx.borrow() {
            break;
        }

        let mut session_established = false;
        match connect_and_stream(&app, &snapshots, &cfg, &mut stop_rx, &mut session_established).await {
            Ok(()) => {
                // Clean shutdown requested
                break;
            }
            Err(err_msg) => {
                if *stop_rx.borrow() {
                    break;
                }
                // Dopo una sessione andata a buon fine si riparte dal ritardo minimo:
                // il backoff lungo serve solo per errori ripetuti di connessione.
                if session_established {
                    backoff_secs = 3;
                }
                {
                    let mut map = snapshots.lock().await;
                    if let Some(s) = map.get_mut(&cfg.printer_id) {
                        s.connected = false;
                        s.gcode_state = "OFFLINE".to_string();
                        s.last_error = err_msg.clone();
                        s.cert_changed = err_msg == CERT_CAMBIATO;
                        s.status_text = format!("Disconnessa ({})", err_msg);
                        s.updated_at_ms = now_ms();
                        let _ = app.emit("bambu://telemetry", s.clone());
                    }
                }
                update_tray_tooltip(&app, &snapshots).await;

                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(backoff_secs)) => {}
                    _ = stop_rx.changed() => {
                        if *stop_rx.borrow() {
                            break;
                        }
                    }
                }
                backoff_secs = (backoff_secs * 2).min(30);
            }
        }
    }
}

async fn connect_and_stream(
    app: &AppHandle,
    snapshots: &Arc<Mutex<HashMap<String, BambuPrinterSnapshot>>>,
    cfg: &BambuPrinterConfig,
    stop_rx: &mut watch::Receiver<bool>,
    session_established: &mut bool,
) -> Result<(), String> {
    let addr = format!("{}:8883", cfg.ip);
    let tcp = tokio::time::timeout(Duration::from_secs(8), TcpStream::connect(&addr))
        .await
        .map_err(|_| "Timeout TCP su porta 8883 (controlla IP e Wi-Fi)".to_string())?
        .map_err(|e| format!("Connessione LAN fallita: {}", e))?;

    // Il certificato della stampante è fatto in casa: lo controlla certificati.rs, qui sotto
    let raw_tls = native_tls::TlsConnector::builder()
        .danger_accept_invalid_certs(true)
        .danger_accept_invalid_hostnames(true)
        .build()
        .map_err(|e| format!("Errore TLS: {}", e))?;
    let connector = tokio_native_tls::TlsConnector::from(raw_tls);

    let mut tls = tokio::time::timeout(
        Duration::from_secs(8),
        connector.connect(&cfg.ip, tcp),
    )
    .await
    .map_err(|_| "Timeout handshake TLS".to_string())?
    .map_err(|e| format!("Handshake TLS fallito: {}", e))?;

    // È la stessa stampante dell'altra volta? Si controlla prima di mandarle il codice di accesso.
    let der = tls
        .get_ref()
        .peer_certificate()
        .ok()
        .flatten()
        .and_then(|c| c.to_der().ok())
        .ok_or_else(|| "La stampante non ha presentato un certificato".to_string())?;
    if app.state::<Certificati>().verifica(&cfg.serial, &der)? == Esito::Cambiato {
        return Err(CERT_CAMBIATO.to_string());
    }

    // 1) MQTT 3.1.1 CONNECT (username: bblp, password: access_code)
    let client_id = format!("partvault_{}", &cfg.printer_id.chars().take(12).collect::<String>());
    let connect_pkt = build_mqtt_connect(&client_id, "bblp", &cfg.access_code, 30);
    tls.write_all(&connect_pkt)
        .await
        .map_err(|e| format!("Invio CONNECT fallito: {}", e))?;

    // Expect CONNACK (i byte in più restano nel buffer per il ciclo principale)
    let mut rbuf = MqttReadBuffer::new();
    let (hdr, payload) = tokio::time::timeout(Duration::from_secs(8), read_next_packet(&mut tls, &mut rbuf))
        .await
        .map_err(|_| "Timeout risposta CONNACK".to_string())?
        .map_err(|e| format!("Errore lettura CONNACK: {}", e))?;

    if (hdr & 0xF0) != 0x20 || payload.len() < 2 {
        return Err("Risposta MQTT non valida".to_string());
    }
    if payload[1] != 0 {
        return Err(match payload[1] {
            4 | 5 => "Access Code non valido o non autorizzato".to_string(),
            code => format!("Broker MQTT ha rifiutato la connessione (codice {})", code),
        });
    }

    // 2) SUBSCRIBE to device/<serial>/report (read-only telemetry)
    let report_topic = format!("device/{}/report", cfg.serial);
    let sub_pkt = build_mqtt_subscribe(1, &report_topic);
    tls.write_all(&sub_pkt)
        .await
        .map_err(|e| format!("Invio SUBSCRIBE fallito: {}", e))?;

    // 3) Request initial snapshot (read-only pushall)
    let req_topic = format!("device/{}/request", cfg.serial);
    let pushall = r#"{"pushing":{"sequence_id":"0","command":"pushall"}}"#;
    let pub_pkt = build_mqtt_publish(&req_topic, pushall.as_bytes());
    let _ = tls.write_all(&pub_pkt).await;

    *session_established = true;

    // Mark connected
    {
        let mut map = snapshots.lock().await;
        if let Some(s) = map.get_mut(&cfg.printer_id) {
            s.connected = true;
            s.last_error.clear();
            s.cert_changed = false;
            if s.gcode_state == "OFFLINE" {
                s.gcode_state = "IDLE".to_string();
            }
            s.status_text = "Connessa in LAN (lettura live)".to_string();
            s.updated_at_ms = now_ms();
            let _ = app.emit("bambu://telemetry", s.clone());
        }
    }
    update_tray_tooltip(app, snapshots).await;

    let mut ping_interval = tokio::time::interval(Duration::from_secs(20));
    ping_interval.tick().await; // skip immediate tick

    let mut last_emit_ms: u64 = 0;

    loop {
        tokio::select! {
            _ = stop_rx.changed() => {
                if *stop_rx.borrow() {
                    let _ = tls.write_all(&[0xE0, 0x00]).await; // DISCONNECT
                    return Ok(());
                }
            }
            _ = ping_interval.tick() => {
                tls.write_all(&[0xC0, 0x00])
                    .await
                    .map_err(|_| "Keepalive PING fallito".to_string())?;
            }
            pkt = read_next_packet(&mut tls, &mut rbuf) => {
                let (first, body) = pkt.map_err(|e| format!("Stream interrotto: {}", e))?;
                if let Some(publish) = parse_publish(first, &body) {
                    if publish.qos == 1 {
                        if let Some([pid_hi, pid_lo]) = publish.packet_id {
                            let _ = tls.write_all(&[0x40, 0x02, pid_hi, pid_lo]).await;
                        }
                    }
                    if let Ok(json_val) = serde_json::from_slice::<Value>(publish.payload) {
                        let mut state_changed_major = false;
                        let mut emit_snap: Option<BambuPrinterSnapshot> = None;
                        {
                            let mut map = snapshots.lock().await;
                            if let Some(s) = map.get_mut(&cfg.printer_id) {
                                state_changed_major = merge_bambu_report(s, &json_val);
                                let now = now_ms();
                                if state_changed_major || now.saturating_sub(last_emit_ms) >= 900 {
                                    last_emit_ms = now;
                                    emit_snap = Some(s.clone());
                                }
                            }
                        }
                        if let Some(snap) = emit_snap {
                            let _ = app.emit("bambu://telemetry", &snap);
                            if state_changed_major {
                                update_tray_tooltip(app, snapshots).await;
                            }
                        }
                    }
                }
            }
        }
    }
}

fn merge_bambu_report(s: &mut BambuPrinterSnapshot, root: &Value) -> bool {
    let print = match root.get("print").and_then(|v| v.as_object()) {
        Some(p) => p,
        None => return false,
    };

    let mut major = false;
    s.connected = true;
    s.updated_at_ms = now_ms();

    if let Some(gs) = print.get("gcode_state").and_then(|v| v.as_str()) {
        let up = gs.trim().to_uppercase();
        if !up.is_empty() && up != s.gcode_state {
            s.gcode_state = up;
            major = true;
        }
    }
    if let Some(pct) = print.get("mc_percent").and_then(|v| v.as_i64()) {
        let p = pct.clamp(0, 100) as i32;
        if p != s.mc_percent {
            s.mc_percent = p;
        }
    }
    if let Some(rem) = print.get("mc_remaining_time").and_then(|v| v.as_i64()) {
        s.remaining_minutes = rem.max(0) as i32;
    }
    if let Some(ln) = print.get("layer_num").and_then(|v| v.as_i64()) {
        s.layer_num = ln.max(0) as i32;
    }
    if let Some(tl) = print.get("total_layer_num").and_then(|v| v.as_i64()) {
        s.total_layer_num = tl.max(0) as i32;
    }
    if let Some(sub) = print.get("subtask_name").and_then(|v| v.as_str()) {
        if !sub.is_empty() && sub != s.subtask_name {
            s.subtask_name = sub.to_string();
            major = true;
        }
    }
    if let Some(gf) = print.get("gcode_file").and_then(|v| v.as_str()) {
        if !gf.is_empty() {
            s.gcode_file = gf.to_string();
        }
    }
    if let Some(v) = print.get("nozzle_temper").and_then(|v| v.as_f64()) {
        s.nozzle_temp = (v * 10.0).round() / 10.0;
    }
    if let Some(v) = print.get("nozzle_target_temper").and_then(|v| v.as_f64()) {
        s.nozzle_target = (v * 10.0).round() / 10.0;
    }
    if let Some(v) = print.get("bed_temper").and_then(|v| v.as_f64()) {
        s.bed_temp = (v * 10.0).round() / 10.0;
    }
    if let Some(v) = print.get("bed_target_temper").and_then(|v| v.as_f64()) {
        s.bed_target = (v * 10.0).round() / 10.0;
    }
    if let Some(v) = print.get("chamber_temper").and_then(|v| v.as_f64()) {
        s.chamber_temp = (v * 10.0).round() / 10.0;
    }
    if let Some(v) = print.get("wifi_signal").and_then(|v| v.as_str()) {
        s.wifi_signal = v.to_string();
    }

    // Parse HMS errors
    if let Some(hms_arr) = print.get("hms").and_then(|v| v.as_array()) {
        let prev_len = s.hms_errors.len();
        let mut errs = Vec::new();
        for item in hms_arr {
            let attr = item.get("attr").and_then(|v| v.as_u64()).unwrap_or(0);
            let code = item.get("code").and_then(|v| v.as_u64()).unwrap_or(0);
            if attr != 0 || code != 0 {
                let display = format!("HMS_{:04X}_{:04X}_{:04X}_{:04X}",
                    (attr >> 16) & 0xFFFF, attr & 0xFFFF,
                    (code >> 16) & 0xFFFF, code & 0xFFFF
                );
                errs.push(BambuHmsError { attr, code, display });
            }
        }
        if errs.len() != prev_len {
            major = true;
        }
        s.hms_errors = errs;
    }

    // Parse AMS slots + active tray
    if let Some(ams_obj) = print.get("ams").and_then(|v| v.as_object()) {
        if let Some(tn) = ams_obj.get("tray_now").and_then(|v| v.as_str()) {
            s.active_tray_now = tn.to_string();
        }
        if let Some(units) = ams_obj.get("ams").and_then(|v| v.as_array()) {
            let mut trays = Vec::new();
            for unit in units {
                let ams_id = unit.get("id").and_then(|v| v.as_str()).unwrap_or("0").to_string();
                let ams_num: usize = ams_id.parse().unwrap_or(0);
                let unit_letter = char::from(b'A' + (ams_num.min(3) as u8));
                if let Some(t_arr) = unit.get("tray").and_then(|v| v.as_array()) {
                    for t in t_arr {
                        let tray_id = t.get("id").and_then(|v| v.as_str()).unwrap_or("0").to_string();
                        let tray_num: usize = tray_id.parse().unwrap_or(0);
                        let global_idx = (ams_num * 4 + tray_num).to_string();
                        let material = t.get("tray_type").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                        let sub_brand = t.get("tray_sub_brands").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                        let raw_col = t.get("tray_color").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let color_hex = if raw_col.len() >= 6 {
                            format!("#{}", &raw_col[..6].to_uppercase())
                        } else {
                            String::new()
                        };
                        let remain = t.get("remain").and_then(|v| v.as_i64()).unwrap_or(-1) as i32;
                        let uuid = t.get("tray_uuid").and_then(|v| v.as_str()).unwrap_or("");
                        let has_rfid = !uuid.is_empty() && !uuid.chars().all(|c| c == '0');
                        let is_active = !s.active_tray_now.is_empty() && s.active_tray_now == global_idx;
                        trays.push(BambuAmsTray {
                            ams_id: ams_id.clone(),
                            tray_id,
                            label: format!("{}{}", unit_letter, tray_num + 1),
                            material,
                            sub_brand,
                            color_hex,
                            remain,
                            has_rfid,
                            is_active,
                        });
                    }
                }
            }
            if !trays.is_empty() {
                s.ams_trays = trays;
                major = true;
            }
        }
    }

    s.status_text = match s.gcode_state.as_str() {
        "RUNNING" => format!("In stampa · {}% ({} min)", s.mc_percent, s.remaining_minutes),
        "PREPARE" => "Preparazione stampa...".to_string(),
        "PAUSE" => "In pausa (controlla filamento / stampante)".to_string(),
        "FINISH" => "Stampa completata".to_string(),
        "FAILED" => "Stampa interrotta / errore".to_string(),
        _ => "Pronta · in ascolto LAN".to_string(),
    };

    major
}

async fn update_tray_tooltip(
    app: &AppHandle,
    snapshots: &Arc<Mutex<HashMap<String, BambuPrinterSnapshot>>>,
) {
    let map = snapshots.lock().await;
    let running: Vec<String> = map
        .values()
        .filter(|s| s.connected && (s.gcode_state == "RUNNING" || s.gcode_state == "PREPARE"))
        .map(|s| format!("{}: {}%", s.name, s.mc_percent))
        .collect();
    let tip = if running.is_empty() {
        format!("PartVault Studio · {} stampanti collegate", map.values().filter(|s| s.connected).count())
    } else {
        format!("PartVault · {}", running.join(" | "))
    };
    if let Some(tray) = app.tray_by_id("main_tray") {
        let _ = tray.set_tooltip(Some(&tip));
    }
}

/// Legge dal socket finché nel buffer non c'è un pacchetto MQTT completo.
/// Sicura dentro `tokio::select!`: l'unico punto di attesa è `read`, che non consuma
/// byte se viene interrotto, e i byte già ricevuti restano in `rbuf`.
async fn read_next_packet<S>(stream: &mut S, rbuf: &mut MqttReadBuffer) -> Result<(u8, Vec<u8>), String>
where
    S: AsyncRead + Unpin,
{
    let mut chunk = [0u8; 16 * 1024];
    loop {
        if let Some(pkt) = rbuf.next_packet()? {
            return Ok(pkt);
        }
        let n = stream
            .read(&mut chunk)
            .await
            .map_err(|e| format!("IO: {}", e))?;
        if n == 0 {
            return Err("Connessione chiusa dalla stampante".to_string());
        }
        rbuf.feed(&chunk[..n]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mqtt::build_mqtt_publish;
    use tokio::io::AsyncWriteExt;

    // Riproduce lo scenario del bug: i report arrivano a pezzi mentre un timer
    // (come il ping di keepalive) interrompe di continuo il ramo di lettura del select!.
    #[tokio::test]
    async fn read_survives_select_interruptions() {
        let (mut printer, mut app_side) = tokio::io::duplex(256);
        let mut expected = Vec::new();
        let mut stream = Vec::new();
        for i in 0..40 {
            let payload = format!(r#"{{"print":{{"mc_percent":{},"pad":"{}"}}}}"#, i, "y".repeat(300 + i * 50));
            stream.extend(build_mqtt_publish("device/SERIAL/report", payload.as_bytes()));
            expected.push(payload);
        }
        let writer = tokio::spawn(async move {
            for chunk in stream.chunks(37) {
                printer.write_all(chunk).await.unwrap();
                tokio::time::sleep(Duration::from_micros(300)).await;
            }
        });

        let mut rbuf = MqttReadBuffer::new();
        let mut ticker = tokio::time::interval(Duration::from_micros(200));
        let mut ticks = 0u32;
        let mut got = Vec::new();
        while got.len() < expected.len() {
            tokio::select! {
                _ = ticker.tick() => { ticks += 1; }
                pkt = read_next_packet(&mut app_side, &mut rbuf) => {
                    let (first, body) = pkt.expect("lettura");
                    let p = parse_publish(first, &body).expect("publish valido");
                    got.push(String::from_utf8(p.payload.to_vec()).unwrap());
                }
            }
        }
        writer.await.unwrap();
        assert!(ticks > 10, "il timer deve aver interrotto la lettura più volte");
        assert_eq!(got, expected);
    }
}
