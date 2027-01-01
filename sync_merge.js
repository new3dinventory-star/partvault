/*
 * PartVault Studio — Sync Merge v9.3.2
 * ------------------------------------------------------------------
 * Funzioni PURE (nessun accesso a IndexedDB, rete o DOM) per unire due
 * copie dello stesso ricambio modificate offline su dispositivi diversi.
 *
 *  - unione per `id` di revisionHistory, photos, attachments, assets
 *  - tombstone per gli elementi eliminati (conservazione minima 6 mesi)
 *  - una sola copertina: vince il `coverAt` più recente
 *  - `archived` degli allegati è "appiccicoso" (una volta archiviato resta archiviato)
 *  - ID deterministici per le revisioni legacy (hash partId + rev + date)
 *  - rinumerazione automatica delle etichette di revisione in conflitto
 *    (es. due "Rev. C" create offline → "Rev. C" + "Rev. D") con nota
 *    "ex Rev. C, creata su [dispositivo]" e riassegnazione dei file 3D
 *    tramite `revisionId`.
 *
 * Usabile nel browser (window.PVSyncMerge) e in Node (module.exports)
 * così che i test possano girare senza browser.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PVSyncMerge = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;
  const TOMBSTONE_RETENTION_MS = 183 * DAY_MS; // >= 6 mesi
  const MAX_RELABEL_NOTICES = 30;
  const COLLECTIONS = ['photos', 'attachments', 'assets'];

  // I movimenti di magazzino: nel browser li carica index.html prima di questo file
  /* global require */
  const MOV = (typeof window !== 'undefined' && window.PVMovimenti) || (typeof require === 'function' ? require('./movimenti.js') : null);

  // Campi nati con la 9.6, la 9.7 e la 11. Una versione precedente salva la scheda senza riportarli: se mancano del tutto
  // non sono stati svuotati, si sono persi per strada, e si riprendono dall'altra copia.
  const CAMPI_NUOVI = ['compat', 'platePieces', 'plateMinutes', 'misure', 'giro'];

  // ---------- utilità ----------
  function ts(v) {
    const n = Date.parse(v || 0);
    return Number.isFinite(n) ? n : 0;
  }

  function fnv1a(str, seed) {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function hashHex(str) {
    const s = String(str || '');
    const a = fnv1a(s, 0x811c9dc5).toString(16).padStart(8, '0');
    const b = fnv1a(s + '#pv', 0x050c5d1f).toString(16).padStart(8, '0');
    return a + b;
  }

  function legacyRevisionId(partId, rev, date) {
    return 'rv_l' + hashHex(String(partId || '') + '|' + String(rev || '') + '|' + String(date || ''));
  }

  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
    if (Array.isArray(value)) return '[' + value.map((v) => stableStringify(v === undefined ? null : v)).join(',') + ']';
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
  }

  function sameRecord(a, b) {
    return stableStringify(a) === stableStringify(b);
  }

  // ---------- etichette di revisione ----------
  function revisionRank(label) {
    const s = String(label || '').trim();
    let m = /^Rev\.\s*([A-Y])$/i.exec(s);
    if (m) return m[1].toUpperCase().charCodeAt(0) - 64;
    m = /^Rev\.\s*Z(\d*)$/i.exec(s);
    if (m) return 26 + (m[1] ? parseInt(m[1], 10) : 0);
    m = /^Rev\.\s*(\d+)$/i.exec(s);
    if (m) return parseInt(m[1], 10);
    return 0;
  }

  function nextRevisionLabel(curRev) {
    const s = String(curRev || '').trim();
    const m = /^Rev\.\s*([A-Z])$/i.exec(s);
    if (m) {
      const code = m[1].toUpperCase().charCodeAt(0);
      if (code < 90) return 'Rev. ' + String.fromCharCode(code + 1);
      return 'Rev. Z1';
    }
    const mz = /^Rev\.\s*Z(\d+)$/i.exec(s);
    if (mz) return 'Rev. Z' + (parseInt(mz[1], 10) + 1);
    const m2 = /^Rev\.\s*(\d+)$/i.exec(s);
    if (m2) return 'Rev. ' + (parseInt(m2[1], 10) + 1);
    return 'Rev. B';
  }

  function isBaseEntry(e) {
    if (!e) return false;
    if (e.kind === 'base') return true;
    if (e.kind === 'bump') return false;
    return /^versione precedente/i.test(String(e.note || '').trim());
  }

  // ---------- normalizzazione ----------
  function normalizeRevisionHistory(partId, history) {
    const list = Array.isArray(history) ? history : [];
    const seen = new Set();
    const out = [];
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const e = Object.assign({}, raw);
      if (!e.rev) e.rev = 'Rev. A';
      if (!e.id) {
        let id = legacyRevisionId(partId, e.rev, e.date);
        let n = 2;
        while (seen.has(id)) id = legacyRevisionId(partId, e.rev, e.date) + '_' + (n++);
        e.id = id;
      }
      if (e.kind !== 'base' && e.kind !== 'bump') e.kind = isBaseEntry(e) ? 'base' : 'bump';
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      out.push(e);
    }
    return out;
  }

  function normalizeTombstones(list) {
    const map = new Map();
    for (const t of Array.isArray(list) ? list : []) {
      if (!t || !t.id) continue;
      const prev = map.get(t.id);
      if (!prev || ts(t.at) > ts(prev.at)) map.set(t.id, { id: String(t.id), kind: t.kind || '', at: t.at || '' });
    }
    return map;
  }

  function normalizePart(part) {
    if (!part || typeof part !== 'object') return part;
    const p = Object.assign({}, part);
    p.revisionHistory = normalizeRevisionHistory(p.id, p.revisionHistory);
    for (const key of COLLECTIONS) {
      if (Array.isArray(p[key])) p[key] = p[key].filter((x) => x && x.id).map((x) => Object.assign({}, x));
    }
    attachRevisionIds(p);
    return p;
  }

  // Collega gli allegati legacy (solo etichetta) all'unica revisione con quella etichetta.
  function attachRevisionIds(p) {
    const byLabel = new Map();
    for (const e of p.revisionHistory || []) {
      if (!byLabel.has(e.rev)) byLabel.set(e.rev, []);
      byLabel.get(e.rev).push(e);
    }
    for (const att of p.attachments || []) {
      if (att.revisionId || !att.revision) continue;
      const cands = byLabel.get(att.revision) || [];
      if (cands.length === 1) att.revisionId = cands[0].id;
      else if (cands.length > 1) {
        const bumps = cands.filter((c) => c.kind === 'bump');
        const bases = cands.filter((c) => c.kind === 'base');
        // più revisioni con la stessa etichetta: collega solo se non ambiguo
        if (bumps.length === 1) att.revisionId = bumps[0].id;
        else if (bumps.length === 0 && bases.length >= 1) att.revisionId = bases.slice().sort(cmpEntry)[0].id;
      }
    }
  }

  function cmpEntry(a, b) {
    const d = ts(a.date) - ts(b.date);
    if (d !== 0) return d;
    return String(a.id) < String(b.id) ? -1 : (String(a.id) > String(b.id) ? 1 : 0);
  }

  // ---------- unione collezioni ----------
  function mergeItemLists(winnerArr, otherArr, tombIds, opts) {
    const win = Array.isArray(winnerArr) ? winnerArr : [];
    const oth = Array.isArray(otherArr) ? otherArr : [];
    const othById = new Map(oth.filter((x) => x && x.id).map((x) => [x.id, x]));
    const out = [];
    const used = new Set();
    const pushMerged = (base, other) => {
      if (!base || !base.id || used.has(base.id) || tombIds.has(base.id)) return;
      used.add(base.id);
      const item = Object.assign({}, base);
      if (other) {
        if (!item.driveFileId && other.driveFileId && (other.name === item.name || !item.name)) {
          item.driveFileId = other.driveFileId;
          item.driveBrandFolder = other.driveBrandFolder || item.driveBrandFolder || '';
          item.driveModelFolder = other.driveModelFolder || item.driveModelFolder || '';
          item.driveProjectFolder = other.driveProjectFolder || item.driveProjectFolder || '';
        }
        if (opts && opts.stickyArchived) item.archived = !!(item.archived || other.archived);
        if (!item.revisionId && other.revisionId) item.revisionId = other.revisionId;
        if (ts(other.coverAt) > ts(item.coverAt) && other.isCover) {
          item.isCover = true;
          item.coverAt = other.coverAt;
        }
      }
      out.push(item);
    };
    for (const w of win) pushMerged(w, w && othById.get(w.id));
    for (const o of oth) pushMerged(o, null);
    return out;
  }

  function resolveSingleCover(photos, winnerIds) {
    if (!Array.isArray(photos) || photos.length === 0) return photos;
    const covers = photos.filter((p) => p.isCover);
    let chosen = null;
    if (covers.length === 1) chosen = covers[0];
    else if (covers.length > 1) {
      chosen = covers.slice().sort((a, b) => {
        const d = ts(b.coverAt) - ts(a.coverAt);
        if (d !== 0) return d;
        const wa = winnerIds.has(a.id) ? 0 : 1;
        const wb = winnerIds.has(b.id) ? 0 : 1;
        if (wa !== wb) return wa - wb;
        return String(a.id) < String(b.id) ? -1 : 1;
      })[0];
    } else {
      chosen = photos[0];
    }
    return photos.map((p) => {
      const isC = p.id === chosen.id;
      if (!!p.isCover === isC) return p;
      return Object.assign({}, p, { isCover: isC });
    });
  }

  // ---------- revisioni ----------
  function mergeHistories(winnerHist, otherHist, tombIds) {
    const othById = new Map(otherHist.map((e) => [e.id, e]));
    const out = [];
    const used = new Set();
    const add = (e, other) => {
      if (!e || used.has(e.id) || tombIds.has(e.id)) return;
      used.add(e.id);
      let pick = e;
      // Se uno dei due ha già applicato una rinumerazione, quella è la verità condivisa
      if (other && other.relabeledFrom && !e.relabeledFrom) pick = other;
      const merged = Object.assign({}, pick);
      if (other && !merged.snapshot && other.snapshot) merged.snapshot = other.snapshot;
      out.push(merged);
    };
    for (const e of winnerHist) add(e, othById.get(e.id));
    for (const e of otherHist) add(e, null);
    return out;
  }

  /**
   * Risolve i conflitti di etichetta. Modifica `history` e `attachments` in place.
   * Ritorna gli eventi di rinumerazione.
   */
  function resolveRevisionConflicts(part, history, attachments) {
    const events = [];
    const idRemap = new Map();
    const byLabel = new Map();
    for (const e of history) {
      if (!byLabel.has(e.rev)) byLabel.set(e.rev, []);
      byLabel.get(e.rev).push(e);
    }

    // 1) Deduplica le voci "base" (snapshot automatico "Versione precedente")
    const dropped = new Set();
    for (const [, group] of byLabel) {
      if (group.length < 2) continue;
      const bumps = group.filter((e) => e.kind === 'bump').sort(cmpEntry);
      const bases = group.filter((e) => e.kind === 'base').sort(cmpEntry);
      const keeper = bumps[0] || bases[0];
      for (const b of bases) {
        if (b === keeper) continue;
        dropped.add(b.id);
        idRemap.set(b.id, keeper.id);
        if (!keeper.snapshot && b.snapshot) keeper.snapshot = b.snapshot;
      }
    }
    let list = history.filter((e) => !dropped.has(e.id));

    // 2) Rinumera le revisioni "bump" con la stessa etichetta (la più vecchia la conserva)
    const used = new Set(list.map((e) => e.rev));
    const labels = Array.from(new Set(list.map((e) => e.rev))).sort((a, b) => revisionRank(a) - revisionRank(b));
    for (const label of labels) {
      const group = list.filter((e) => e.rev === label).sort(cmpEntry);
      if (group.length < 2) continue;
      for (let i = 1; i < group.length; i++) {
        const e = group[i];
        let next = nextRevisionLabel(label);
        let guard = 0;
        while (used.has(next) && guard++ < 200) next = nextRevisionLabel(next);
        used.add(next);
        const from = e.rev;
        const device = e.device || e.by || 'altro dispositivo';
        e.relabeledFrom = from;
        e.rev = next;
        e.note = String(e.note || 'Aggiornamento progetto') + ` (ex ${from}, creata su ${device})`;
        events.push({
          partId: part.id,
          partName: part.name || '',
          revisionId: e.id,
          from,
          to: next,
          device,
          date: e.date || ''
        });
      }
    }

    // 3) Ordina per etichetta e data
    list.sort((a, b) => {
      const r = revisionRank(a.rev) - revisionRank(b.rev);
      return r !== 0 ? r : cmpEntry(a, b);
    });

    // 4) Riallinea gli allegati 3D alla propria revisione
    const byId = new Map(list.map((e) => [e.id, e]));
    for (let i = 0; i < attachments.length; i++) {
      const att = attachments[i];
      let rid = att.revisionId;
      if (rid && idRemap.has(rid)) rid = idRemap.get(rid);
      const entry = rid ? byId.get(rid) : null;
      if (entry && (att.revisionId !== rid || att.revision !== entry.rev)) {
        attachments[i] = Object.assign({}, att, { revisionId: rid, revision: entry.rev });
      }
    }
    return { history: list, events };
  }

  function currentRevision(history) {
    if (!history.length) return null;
    return history.reduce((best, e) => {
      if (!best) return e;
      const r = revisionRank(e.rev) - revisionRank(best.rev);
      if (r > 0) return e;
      if (r < 0) return best;
      return cmpEntry(e, best) > 0 ? e : best;
    }, null);
  }

  function mergeRelabelNotices(a, b, events) {
    const map = new Map();
    for (const n of [].concat(a || [], b || [], events || [])) {
      if (!n || !n.revisionId) continue;
      if (!map.has(n.revisionId)) map.set(n.revisionId, Object.assign({}, n));
    }
    return Array.from(map.values())
      .sort((x, y) => ts(y.date) - ts(x.date))
      .slice(0, MAX_RELABEL_NOTICES);
  }

  /**
   * Unisce due copie vive (non eliminate) dello stesso ricambio.
   * @returns {{ part, relabels, changedVsLocal, changedVsRemote, winner }}
   */
  function mergePartRecords(localIn, remoteIn, options) {
    const opts = options || {};
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    if (!localIn && !remoteIn) return { part: null, relabels: [], changedVsLocal: false, changedVsRemote: false, winner: 'none' };
    if (!remoteIn) return { part: localIn, relabels: [], changedVsLocal: false, changedVsRemote: true, winner: 'local' };
    if (!localIn) return { part: remoteIn, relabels: [], changedVsLocal: true, changedVsRemote: false, winner: 'remote' };

    const local = normalizePart(localIn);
    const remote = normalizePart(remoteIn);
    const lTime = ts(local.updatedAt);
    const rTime = ts(remote.updatedAt);
    const localWins = lTime >= rTime;
    const W = localWins ? local : remote;
    const O = localWins ? remote : local;

    // Magazzino: i movimenti dei due dispositivi si sommano. Dove non ce ne sono ancora vince la
    // giacenza aggiornata più di recente, come prima.
    const merged = Object.assign({}, MOV ? MOV.unisciIn(W, local, remote, 'ricambio', nowMs) : W);
    if (!merged.mov && ts(O.stockUpdatedAt) > ts(W.stockUpdatedAt)) {
      merged.stock = O.stock;
      merged.stockUpdatedAt = O.stockUpdatedAt;
    }

    let ripresi = false;
    for (const k of CAMPI_NUOVI) {
      if (W[k] === undefined && O[k] !== undefined) { merged[k] = O[k]; ripresi = true; }
    }
    // Immagini della vetrina: valgono le ultime create, anche se la scheda più recente porta ancora quelle di prima
    if (W.giro && O.giro && ts(O.giro.at) > ts(W.giro.at)) merged.giro = O.giro;
    // un istante più avanti: così anche il dispositivo con la versione precedente prende questa copia
    if (ripresi) merged.updatedAt = new Date(Math.max(lTime, rTime) + 1).toISOString();

    // Tombstone: unione + conservazione minima 6 mesi
    const tombMap = normalizeTombstones([].concat(local.tombstones || [], remote.tombstones || []));
    const tombstones = [];
    for (const t of tombMap.values()) {
      const age = nowMs - ts(t.at);
      if (!t.at || age <= TOMBSTONE_RETENTION_MS) tombstones.push(t);
    }
    tombstones.sort((a, b) => ts(a.at) - ts(b.at));
    const tombIds = new Set(tombstones.map((t) => t.id));
    if (tombstones.length) merged.tombstones = tombstones;
    else delete merged.tombstones;

    // Collezioni file
    merged.photos = mergeItemLists(W.photos, O.photos, tombIds, {});
    merged.photos = resolveSingleCover(merged.photos, new Set((W.photos || []).map((p) => p.id)));
    merged.attachments = mergeItemLists(W.attachments, O.attachments, tombIds, { stickyArchived: true });
    merged.assets = mergeItemLists(W.assets, O.assets, tombIds, {});

    // Storico revisioni
    const hist = mergeHistories(W.revisionHistory || [], O.revisionHistory || [], tombIds);
    const resolved = resolveRevisionConflicts(merged, hist, merged.attachments);
    merged.revisionHistory = resolved.history;
    const cur = currentRevision(merged.revisionHistory);
    if (cur) {
      const curRankMerged = revisionRank(cur.rev);
      const curRankW = revisionRank(W.revision);
      if (curRankMerged >= curRankW || resolved.events.length) {
        merged.revision = cur.rev;
        merged.revisionId = cur.id;
      }
      // I file 3D di revisioni superate restano consultabili ma archiviati
      const curId = merged.revisionId;
      const histIds = new Set(merged.revisionHistory.map((e) => e.id));
      merged.attachments = merged.attachments.map((a) => {
        if (curId && a.revisionId && histIds.has(a.revisionId) && a.revisionId !== curId && !a.archived) {
          return Object.assign({}, a, { archived: true });
        }
        return a;
      });
    }

    const notices = mergeRelabelNotices(local.revisionRelabels, remote.revisionRelabels, resolved.events);
    if (notices.length) merged.revisionRelabels = notices;
    else delete merged.revisionRelabels;

    return {
      part: merged,
      relabels: resolved.events,
      changedVsLocal: !sameRecord(merged, localIn),
      changedVsRemote: !sameRecord(MOV ? MOV.perConfronto(merged, remoteIn, 'ricambio') : merged, remoteIn),
      winner: localWins ? 'local' : 'remote'
    };
  }

  // Aggiunge tombstone a un ricambio (usato dall'app quando l'operatore elimina un file).
  function addTombstones(part, ids, kind, atIso) {
    const at = atIso || new Date().toISOString();
    const map = normalizeTombstones(part && part.tombstones);
    for (const id of ids || []) {
      if (!id) continue;
      map.set(String(id), { id: String(id), kind: kind || '', at });
    }
    return Array.from(map.values()).sort((a, b) => ts(a.at) - ts(b.at));
  }

  function inferKind(name, mime) {
    const n = String(name || '').toLowerCase();
    const m = String(mime || '').toLowerCase();
    if (m.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|avif)$/.test(n)) return 'photo';
    if (/\.(3mf|stl|step|stp|f3d|f3z|obj|amf|gcode|bgcode|iges|igs|scad)$/.test(n)) return 'attachment';
    return 'asset';
  }

  /**
   * "Ricostruisci revisioni da Drive": ricollega a un ricambio i file trovati nella
   * cartella del progetto (o nei file locali) che il catalogo non elenca più.
   * Chiave principale: revisionId salvato nei metadati del file.
   * @param part    ricambio corrente
   * @param files   [{ itemId, partId, kind, revisionId, revision, name, mime, size, driveFileId, createdAt, source }]
   * @param options { nowIso, device, ignoreNames: [] }
   * @returns {{ part, added: [], revisionsCreated: [], relabels: [] }}
   */
  function rebuildFromFiles(partIn, files, options) {
    const opts = options || {};
    const nowIso = opts.nowIso || new Date().toISOString();
    const p = normalizePart(partIn);
    p.photos = p.photos || [];
    p.attachments = p.attachments || [];
    p.assets = p.assets || [];
    const tomb = normalizeTombstones(p.tombstones);
    const knownIds = new Set();
    const knownDrive = new Set();
    const knownNames = new Set();
    for (const key of COLLECTIONS) {
      for (const it of p[key]) {
        knownIds.add(it.id);
        if (it.driveFileId) knownDrive.add(it.driveFileId);
        if (it.name) knownNames.add(String(it.name).toLowerCase());
      }
    }
    const ignore = new Set((opts.ignoreNames || []).map((x) => String(x).toLowerCase()));
    const added = [];
    const revisionsCreated = [];
    const histById = new Map(p.revisionHistory.map((e) => [e.id, e]));
    const usedLabels = new Set(p.revisionHistory.map((e) => e.rev));

    const sorted = (Array.isArray(files) ? files : []).slice().sort((a, b) => ts(a.createdAt) - ts(b.createdAt));
    for (const f of sorted) {
      if (!f || !f.name) continue;
      if (f.partId && f.partId !== p.id) continue;
      if (ignore.has(String(f.name).toLowerCase())) continue;
      const itemId = f.itemId || ('rb_' + hashHex((f.driveFileId || '') + '|' + f.name));
      if (knownIds.has(itemId) || tomb.has(itemId)) continue;
      if (f.driveFileId && knownDrive.has(f.driveFileId)) continue;
      if (knownNames.has(String(f.name).toLowerCase())) continue;
      const kind = (f.kind === 'photo' || f.kind === 'attachment' || f.kind === 'asset') ? f.kind : inferKind(f.name, f.mime);
      const item = {
        id: itemId,
        name: f.name,
        mime: f.mime || 'application/octet-stream',
        size: f.size || 0,
        driveFileId: f.driveFileId || null,
        createdAt: f.createdAt || nowIso,
        restoredAt: nowIso,
        restoredFrom: f.source === 'drive' ? 'drive' : 'local'
      };
      if (f.driveBrandFolder) item.driveBrandFolder = f.driveBrandFolder;
      if (f.driveModelFolder) item.driveModelFolder = f.driveModelFolder;
      if (f.driveProjectFolder) item.driveProjectFolder = f.driveProjectFolder;
      if (kind === 'photo') {
        item.isCover = false;
        p.photos.push(item);
      } else if (kind === 'asset') {
        p.assets.push(item);
      } else {
        let entry = f.revisionId ? histById.get(f.revisionId) : null;
        if (!entry && f.revisionId) {
          // revisione nota solo ai metadati del file: la ricreo, con etichetta libera
          let label = f.revision || 'Rev. A';
          let guard = 0;
          while (usedLabels.has(label) && guard++ < 200) label = nextRevisionLabel(label);
          entry = {
            id: f.revisionId,
            kind: 'bump',
            rev: label,
            note: 'Ricostruita da Drive' + (f.revision && f.revision !== label ? ` (ex ${f.revision})` : ''),
            date: f.createdAt || nowIso,
            by: opts.operator || 'Ricostruzione',
            device: opts.device || ''
          };
          p.revisionHistory.push(entry);
          histById.set(entry.id, entry);
          usedLabels.add(label);
          revisionsCreated.push({ id: entry.id, rev: label, from: f.revision || '' });
        }
        item.revision = entry ? entry.rev : (f.revision || p.revision || 'Rev. A');
        if (entry) item.revisionId = entry.id;
        item.archived = true;
        p.attachments.push(item);
      }
      knownIds.add(itemId);
      if (item.driveFileId) knownDrive.add(item.driveFileId);
      knownNames.add(String(f.name).toLowerCase());
      added.push({ id: itemId, kind, name: f.name, revision: item.revision || '', revisionId: item.revisionId || '' });
    }

    const resolved = resolveRevisionConflicts(p, p.revisionHistory, p.attachments);
    p.revisionHistory = resolved.history;
    const cur = currentRevision(p.revisionHistory);
    if (cur && revisionRank(cur.rev) >= revisionRank(p.revision)) {
      p.revision = cur.rev;
      p.revisionId = cur.id;
    }
    // I file della revisione corrente tornano attivi, gli altri restano archiviati
    p.attachments = p.attachments.map((a) => {
      if (!a.restoredAt || a.restoredAt !== nowIso) return a;
      const isCurrent = p.revisionId ? a.revisionId === p.revisionId : a.revision === p.revision;
      return isCurrent ? Object.assign({}, a, { archived: false }) : a;
    });
    if (p.photos.length && !p.photos.some((x) => x.isCover)) p.photos[0] = Object.assign({}, p.photos[0], { isCover: true });
    if (added.length) p.updatedAt = nowIso;
    return { part: p, added, revisionsCreated, relabels: resolved.events };
  }

  // Stesso codice ma due pezzi diversi, creati su due dispositivi prima di sincronizzarsi: unirli ne
  // farebbe sparire uno. La data di creazione segue la scheda per sempre; il nome uguale vuol dire che
  // lo stesso pezzo è stato inserito due volte, e allora si unisce.
  function schedeDiverse(a, b) {
    if (!a || !b || !a.createdAt || !b.createdAt || ts(a.createdAt) === ts(b.createdAt)) return false;
    const nome = (p) => String(p.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return nome(a) !== nome(b);
  }

  // Il primo codice libero con lo stesso prefisso (PAN-MON-005 -> PAN-MON-006). usati: Set in maiuscolo.
  function codiceLibero(id, usati) {
    const m = /^(.*-)([^-]*)$/.exec(String(id || '')) || [null, String(id || 'GEN') + '-', '1'];
    const cifre = /^\d+$/.test(m[2]);
    let n = cifre ? parseInt(m[2], 10) : 2;
    for (;; n++) {
      const cand = cifre ? m[1] + String(n).padStart(Math.max(3, m[2].length), '0') : `${m[1]}${m[2]}${n}`;
      if (!usati.has(cand.toUpperCase())) return cand;
    }
  }

  function shortId(id) {
    return hashHex(String(id || '')).slice(0, 6);
  }

  return {
    TOMBSTONE_RETENTION_MS,
    mergePartRecords,
    normalizePart,
    normalizeRevisionHistory,
    resolveRevisionConflicts,
    legacyRevisionId,
    revisionRank,
    nextRevisionLabel,
    addTombstones,
    rebuildFromFiles,
    inferKind,
    stableStringify,
    sameRecord,
    schedeDiverse,
    codiceLibero,
    shortId,
    hashHex
  };
});
