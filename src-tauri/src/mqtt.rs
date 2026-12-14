// PartVault Studio — helper MQTT 3.1.1 minimi (senza dipendenze esterne).
//
// La lettura dei pacchetti passa da `MqttReadBuffer`: i byte ricevuti dal socket
// vengono accumulati qui e un pacchetto viene estratto solo quando è completo.
// In questo modo la lettura è sicura anche dentro `tokio::select!`: se il ramo di
// lettura viene interrotto (ping, stop) nessun byte già ricevuto va perso e lo
// stream non si disallinea.

/// Dimensione massima accettata per un singolo pacchetto (i report Bambu sono di pochi KB).
pub const MAX_PACKET_LEN: usize = 2 * 1024 * 1024;

pub fn encode_remaining_len(mut len: usize, out: &mut Vec<u8>) {
    loop {
        let mut byte = (len % 128) as u8;
        len /= 128;
        if len > 0 {
            byte |= 0x80;
        }
        out.push(byte);
        if len == 0 {
            break;
        }
    }
}

pub fn push_mqtt_str(s: &str, out: &mut Vec<u8>) {
    let b = s.as_bytes();
    out.extend_from_slice(&(b.len() as u16).to_be_bytes());
    out.extend_from_slice(b);
}

pub fn build_mqtt_connect(client_id: &str, username: &str, password: &str, keepalive: u16) -> Vec<u8> {
    let mut body = Vec::with_capacity(64);
    push_mqtt_str("MQTT", &mut body);
    body.push(4); // Protocol Level 4 (MQTT 3.1.1)
    body.push(0xC2); // Clean Session + Username + Password
    body.extend_from_slice(&keepalive.to_be_bytes());
    push_mqtt_str(client_id, &mut body);
    push_mqtt_str(username, &mut body);
    push_mqtt_str(password, &mut body);

    let mut pkt = Vec::with_capacity(body.len() + 5);
    pkt.push(0x10); // CONNECT
    encode_remaining_len(body.len(), &mut pkt);
    pkt.extend_from_slice(&body);
    pkt
}

pub fn build_mqtt_subscribe(packet_id: u16, topic: &str) -> Vec<u8> {
    let mut body = Vec::with_capacity(topic.len() + 6);
    body.extend_from_slice(&packet_id.to_be_bytes());
    push_mqtt_str(topic, &mut body);
    body.push(0); // QoS 0

    let mut pkt = Vec::with_capacity(body.len() + 5);
    pkt.push(0x82); // SUBSCRIBE
    encode_remaining_len(body.len(), &mut pkt);
    pkt.extend_from_slice(&body);
    pkt
}

pub fn build_mqtt_publish(topic: &str, payload: &[u8]) -> Vec<u8> {
    let mut body = Vec::with_capacity(topic.len() + payload.len() + 2);
    push_mqtt_str(topic, &mut body);
    body.extend_from_slice(payload);

    let mut pkt = Vec::with_capacity(body.len() + 5);
    pkt.push(0x30); // PUBLISH QoS 0
    encode_remaining_len(body.len(), &mut pkt);
    pkt.extend_from_slice(&body);
    pkt
}

/// Prova a leggere un pacchetto completo dall'inizio di `buf`.
/// - `Ok(Some((primo_byte, corpo, byte_consumati)))` se il pacchetto è completo;
/// - `Ok(None)` se servono altri byte;
/// - `Err(..)` se l'intestazione non è valida (lo stream va chiuso e riaperto).
pub fn try_parse_packet(buf: &[u8]) -> Result<Option<(u8, Vec<u8>, usize)>, String> {
    if buf.is_empty() {
        return Ok(None);
    }
    let first = buf[0];
    let mut rem_len: usize = 0;
    let mut multiplier: usize = 1;
    let mut idx = 1;
    loop {
        if idx > 4 {
            return Err("Lunghezza pacchetto MQTT non valida".to_string());
        }
        let b = match buf.get(idx) {
            Some(b) => *b,
            None => return Ok(None),
        };
        rem_len += ((b & 0x7F) as usize) * multiplier;
        idx += 1;
        if (b & 0x80) == 0 {
            break;
        }
        multiplier *= 128;
    }
    if rem_len > MAX_PACKET_LEN {
        return Err("Pacchetto MQTT troppo grande".to_string());
    }
    let total = idx + rem_len;
    if buf.len() < total {
        return Ok(None);
    }
    Ok(Some((first, buf[idx..total].to_vec(), total)))
}

/// Buffer di ricezione che conserva i byte tra una lettura e l'altra.
#[derive(Default)]
pub struct MqttReadBuffer {
    data: Vec<u8>,
}

impl MqttReadBuffer {
    pub fn new() -> Self {
        Self { data: Vec::with_capacity(16 * 1024) }
    }

    pub fn feed(&mut self, bytes: &[u8]) {
        self.data.extend_from_slice(bytes);
    }

    /// Estrae il prossimo pacchetto completo, se presente.
    pub fn next_packet(&mut self) -> Result<Option<(u8, Vec<u8>)>, String> {
        match try_parse_packet(&self.data)? {
            Some((first, body, consumed)) => {
                self.data.drain(..consumed);
                Ok(Some((first, body)))
            }
            None => Ok(None),
        }
    }

    #[cfg(test)]
    pub fn pending_len(&self) -> usize {
        self.data.len()
    }
}

/// Contenuto di un PUBLISH in arrivo.
#[derive(Debug, PartialEq)]
pub struct IncomingPublish<'a> {
    pub qos: u8,
    pub packet_id: Option<[u8; 2]>,
    pub payload: &'a [u8],
}

/// Interpreta il corpo di un PUBLISH (primo byte `0x3?`). Restituisce `None` se malformato.
pub fn parse_publish(first: u8, body: &[u8]) -> Option<IncomingPublish<'_>> {
    if (first & 0xF0) != 0x30 || body.len() < 2 {
        return None;
    }
    let qos = (first >> 1) & 0x03;
    let topic_len = u16::from_be_bytes([body[0], body[1]]) as usize;
    let mut idx = 2 + topic_len;
    if idx > body.len() {
        return None;
    }
    let mut packet_id = None;
    if qos > 0 {
        if idx + 2 > body.len() {
            return None;
        }
        packet_id = Some([body[idx], body[idx + 1]]);
        idx += 2;
    }
    Some(IncomingPublish { qos, packet_id, payload: &body[idx..] })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remaining_len_roundtrip() {
        for len in [0usize, 1, 127, 128, 16_383, 16_384, 200_000, MAX_PACKET_LEN] {
            let mut pkt = vec![0x30];
            encode_remaining_len(len, &mut pkt);
            pkt.extend(std::iter::repeat(7u8).take(len));
            let (first, body, used) = try_parse_packet(&pkt).unwrap().unwrap();
            assert_eq!(first, 0x30);
            assert_eq!(body.len(), len);
            assert_eq!(used, pkt.len());
        }
    }

    #[test]
    fn incomplete_returns_none() {
        let pkt = build_mqtt_publish("device/X/report", br#"{"print":{"mc_percent":42}}"#);
        for cut in 0..pkt.len() {
            assert!(try_parse_packet(&pkt[..cut]).unwrap().is_none(), "cut={}", cut);
        }
        assert!(try_parse_packet(&pkt).unwrap().is_some());
    }

    #[test]
    fn rejects_bad_or_huge_length() {
        assert!(try_parse_packet(&[0x30, 0xFF, 0xFF, 0xFF, 0xFF, 0x01]).is_err());
        let mut pkt = vec![0x30];
        encode_remaining_len(MAX_PACKET_LEN + 1, &mut pkt);
        assert!(try_parse_packet(&pkt).is_err());
    }

    #[test]
    fn byte_by_byte_stream_keeps_alignment() {
        // Simula lo scenario del bug: i pacchetti arrivano a pezzi arbitrari,
        // intervallati da "interruzioni" (ping/stop). Nessun byte deve andare perso.
        let mut stream = Vec::new();
        let mut expected = Vec::new();
        for i in 0..50 {
            let payload = format!(r#"{{"print":{{"mc_percent":{},"pad":"{}"}}}}"#, i, "x".repeat(i * 97));
            stream.extend(build_mqtt_publish("device/SERIAL/report", payload.as_bytes()));
            expected.push(payload);
            stream.extend([0xD0, 0x00]); // PINGRESP intercalato
        }
        for chunk_size in [1usize, 3, 7, 64, 1000, 4096] {
            let mut rb = MqttReadBuffer::new();
            let mut got = Vec::new();
            let mut pings = 0;
            for chunk in stream.chunks(chunk_size) {
                rb.feed(chunk);
                while let Some((first, body)) = rb.next_packet().unwrap() {
                    if first == 0xD0 {
                        pings += 1;
                        continue;
                    }
                    let p = parse_publish(first, &body).unwrap();
                    got.push(String::from_utf8(p.payload.to_vec()).unwrap());
                }
            }
            assert_eq!(got, expected, "chunk_size={}", chunk_size);
            assert_eq!(pings, 50);
            assert_eq!(rb.pending_len(), 0);
        }
    }

    #[test]
    fn publish_qos1_packet_id() {
        // PUBLISH QoS1: topic "a/b", packet id 0x1234, payload "{}"
        let body = [0x00, 0x03, b'a', b'/', b'b', 0x12, 0x34, b'{', b'}'];
        let p = parse_publish(0x32, &body).unwrap();
        assert_eq!(p.qos, 1);
        assert_eq!(p.packet_id, Some([0x12, 0x34]));
        assert_eq!(p.payload, b"{}");
        // topic più lungo del corpo -> scartato senza panic
        assert!(parse_publish(0x30, &[0x00, 0x09, b'a']).is_none());
        assert!(parse_publish(0x32, &[0x00, 0x01, b'a', 0x01]).is_none());
    }

    #[test]
    fn connect_packet_shape() {
        let pkt = build_mqtt_connect("partvault_x", "bblp", "12345678", 30);
        let (first, body, _) = try_parse_packet(&pkt).unwrap().unwrap();
        assert_eq!(first, 0x10);
        assert_eq!(&body[0..6], &[0x00, 0x04, b'M', b'Q', b'T', b'T']);
        assert_eq!(body[6], 4);
        assert_eq!(body[7], 0xC2);
    }
}
