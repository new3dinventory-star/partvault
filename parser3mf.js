// PartVault v9.3.7 — High-Compatibility Native .3mf (DEFLATE) & Deep Fusion .f3d/.f3z Parser
// Supporto completo per Bambu Studio, OrcaSlicer, PrusaSlicer, Cura, Fusion 360, SolidWorks, 3MF standard:
// - Decompressione streaming senza deadlock anche su file .model multi-MB
// - Supporto archivi ZIP64, codifica UTF-8 / UTF-16, prefissi namespace XML (<m:mesh>, <m:vertex>, ...)
// - Trasformazioni 3MF Production Extension (3D/Objects/*.model + matrici transform)
// - Fallback automatico G-code 3D Toolpath per file .gcode.3mf (piatti sliciati senza mesh .model)
// - Estrazione metadati (peso g, tempo stampa, materiale, dimensioni, anteprima PNG/JPG)

const Parser3MF = (() => {
  const tdUtf8 = new TextDecoder('utf-8');

  function decodeXmlBytes(uint8) {
    if (!uint8 || uint8.length === 0) return '';
    if (uint8.length >= 2 && uint8[0] === 0xff && uint8[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(uint8.subarray(2));
    }
    if (uint8.length >= 2 && uint8[0] === 0xfe && uint8[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(uint8.subarray(2));
    }
    if (uint8.length >= 3 && uint8[0] === 0xef && uint8[1] === 0xbb && uint8[2] === 0xbf) {
      return tdUtf8.decode(uint8.subarray(3));
    }
    return tdUtf8.decode(uint8);
  }

  async function inflateRaw(uint8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream non supportato in questo browser.');
    }
    // Streaming pipeThrough avoids Chrome writable backpressure deadlock on multi-MB .model files
    const stream = new Blob([uint8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const out = await new Response(stream).arrayBuffer();
    return new Uint8Array(out);
  }

  function readUint64LE(view, offset) {
    const lo = view.getUint32(offset, true);
    const hi = view.getUint32(offset + 4, true);
    return hi * 4294967296 + lo;
  }

  function findEndOfCentralDirectory(view) {
    const len = view.byteLength;
    const minPos = Math.max(0, len - 65557);
    for (let i = len - 22; i >= minPos; i--) {
      if (view.getUint32(i, true) === 0x06054b50) return i;
    }
    return -1;
  }

  function readZipIndex(buffer) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const eocd = findEndOfCentralDirectory(view);
    if (eocd < 0) throw new Error('Archivio .3mf / ZIP non valido.');

    let totalEntries = view.getUint16(eocd + 10, true);
    let cdOffset = view.getUint32(eocd + 16, true);

    // ZIP64 End of Central Directory support
    if ((totalEntries === 0xffff || cdOffset === 0xffffffff) && eocd >= 20) {
      const locOff = eocd - 20;
      if (view.getUint32(locOff, true) === 0x07064b50) {
        const zip64EocdOff = readUint64LE(view, locOff + 8);
        if (zip64EocdOff >= 0 && zip64EocdOff + 56 <= bytes.length && view.getUint32(zip64EocdOff, true) === 0x06064b50) {
          totalEntries = readUint64LE(view, zip64EocdOff + 32);
          cdOffset = readUint64LE(view, zip64EocdOff + 48);
        }
      }
    }

    const entries = new Map();
    let pos = cdOffset;

    for (let i = 0; i < totalEntries && pos + 46 <= bytes.length; i++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const method = view.getUint16(pos + 10, true);
      let compSize = view.getUint32(pos + 20, true);
      let uncompSize = view.getUint32(pos + 24, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      let localOffset = view.getUint32(pos + 42, true);
      const name = tdUtf8.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

      // Parse ZIP64 extra field (headerId 0x0001) if any 32-bit field is saturated
      if (extraLen > 0 && (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff)) {
        let ep = pos + 46 + nameLen;
        const epEnd = Math.min(bytes.length, ep + extraLen);
        while (ep + 4 <= epEnd) {
          const headerId = view.getUint16(ep, true);
          const dataSize = view.getUint16(ep + 2, true);
          ep += 4;
          if (headerId === 0x0001) {
            let p64 = ep;
            if (uncompSize === 0xffffffff && p64 + 8 <= ep + dataSize) {
              uncompSize = readUint64LE(view, p64);
              p64 += 8;
            }
            if (compSize === 0xffffffff && p64 + 8 <= ep + dataSize) {
              compSize = readUint64LE(view, p64);
              p64 += 8;
            }
            if (localOffset === 0xffffffff && p64 + 8 <= ep + dataSize) {
              localOffset = readUint64LE(view, p64);
              p64 += 8;
            }
            break;
          }
          ep += dataSize;
        }
      }

      entries.set(name, { name, method, compSize, uncompSize, localOffset });
      pos += 46 + nameLen + extraLen + commentLen;
    }

    return { view, bytes, entries };
  }

  async function extractEntry(zip, entry) {
    if (!entry) return null;
    const { view, bytes } = zip;
    const lh = entry.localOffset;
    if (lh < 0 || lh + 30 > bytes.length || view.getUint32(lh, true) !== 0x04034b50) return null;
    const fnLen = view.getUint16(lh + 26, true);
    const exLen = view.getUint16(lh + 28, true);
    const dataStart = lh + 30 + fnLen + exLen;
    if (dataStart < 0 || dataStart + entry.compSize > bytes.length) return null;
    const slice = bytes.subarray(dataStart, dataStart + entry.compSize);

    if (entry.method === 0) return new Uint8Array(slice);
    if (entry.method === 8) return inflateRaw(slice);
    return null;
  }

  const attrRxCache = new Map();
  function getXmlAttr(tagBody, attrName) {
    let rx = attrRxCache.get(attrName);
    if (!rx) {
      rx = new RegExp('(?:^|\\s)(?:[a-z0-9_-]+:)?' + attrName + '\\s*=\\s*["\']([^"\']*)["\']', 'i');
      attrRxCache.set(attrName, rx);
    }
    const m = rx.exec(tagBody);
    return m ? m[1] : null;
  }

  function parseDurationString(str) {
    if (!str) return 0;
    const s = String(str).trim();
    if (/^\d+(\.\d+)?$/.test(s)) {
      return Math.max(1, Math.round(parseFloat(s) / 60));
    }
    let mins = 0;
    const dM = /(\d+)\s*d/i.exec(s);
    const hM = /(\d+)\s*h/i.exec(s);
    const mM = /(\d+)\s*m(?!s)/i.exec(s);
    const sM = /(\d+)\s*s/i.exec(s);
    if (dM) mins += parseInt(dM[1], 10) * 1440;
    if (hM) mins += parseInt(hM[1], 10) * 60;
    if (mM) mins += parseInt(mM[1], 10);
    if (sM && mins === 0) mins += Math.max(1, Math.round(parseInt(sM[1], 10) / 60));
    return mins;
  }

  function normalizeMaterialName(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const clean = s.replace(/^Generic\s+/i, '').replace(/^Bambu\s+/i, '').replace(/@.*$/, '').trim();
    return clean.slice(0, 32);
  }

  function parseXmlMetadata(xmlText, out) {
    const metaTagRx = /<(?:[a-z0-9_-]+:)?metadata\b([^>]*)\/?>/gi;
    let m;
    while ((m = metaTagRx.exec(xmlText)) !== null) {
      const attrs = m[1];
      const key = (getXmlAttr(attrs, 'key') || '').toLowerCase();
      const val = getXmlAttr(attrs, 'value');
      if (!key || !val) continue;
      if ((key === 'weight' || key === 'total_weight') && !out.weightGrams) {
        const num = parseFloat(val);
        if (!isNaN(num) && num > 0) out.weightGrams = Math.round(num * 10) / 10;
      } else if (key === 'prediction' && !out.printTimeMinutes) {
        const secs = parseFloat(val);
        if (!isNaN(secs) && secs > 0) out.printTimeMinutes = Math.max(1, Math.round(secs / 60));
      }
    }

    // Quante copie dello stesso pezzo ci sono sul piatto (nomi uguali, a parte "(2)")
    if (!out.copie && /<plate\b/i.test(xmlText)) {
      const piatto = (xmlText.match(/<plate\b[\s\S]*?<\/plate>/gi) || []).find((p) => /prediction/i.test(p)) || '';
      const nomi = (piatto.match(/<object\b[^>]*>/gi) || [])
        .filter((o) => String(getXmlAttr(o, 'skipped') || '').toLowerCase() !== 'true')
        .map((o) => String(getXmlAttr(o, 'name') || '').toLowerCase().replace(/\s*\(\d+\)$/, '').trim());
      if (nomi.length > 1 && nomi[0] && nomi.every((n) => n === nomi[0])) out.copie = nomi.length;
    }

    let sumW = 0;
    const filTagRx = /<(?:[a-z0-9_-]+:)?filament\b([^>]*)\/?>/gi;
    while ((m = filTagRx.exec(xmlText)) !== null) {
      const attrs = m[1];
      const usedG = getXmlAttr(attrs, 'used_g');
      if (usedG) {
        const num = parseFloat(usedG);
        if (!isNaN(num) && num > 0) sumW += num;
      }
      const fType = getXmlAttr(attrs, 'type');
      if (fType && !out.material) {
        out.material = normalizeMaterialName(fType);
      }
    }
    if (!out.weightGrams && sumW > 0) {
      out.weightGrams = Math.round(sumW * 10) / 10;
    }
  }

  function parseConfigText(txt, out) {
    if (txt.trim().startsWith('{')) {
      try {
        const obj = JSON.parse(txt);
        if (!out.weightGrams && (obj.weight || obj.total_weight || obj.filament_used_g)) {
          const w = parseFloat(obj.weight || obj.total_weight || obj.filament_used_g);
          if (!isNaN(w) && w > 0) out.weightGrams = Math.round(w * 10) / 10;
        }
        if (!out.printTimeMinutes && (obj.prediction || obj.estimated_time || obj.time)) {
          const mins = parseDurationString(obj.prediction || obj.estimated_time || obj.time);
          if (mins > 0) out.printTimeMinutes = mins;
        }
        if (!out.material && obj.filament_type) {
          const val = Array.isArray(obj.filament_type) ? obj.filament_type[0] : obj.filament_type;
          if (val) out.material = normalizeMaterialName(val);
        }
        if (!out.material && obj.filament_settings_id) {
          const val = Array.isArray(obj.filament_settings_id) ? obj.filament_settings_id[0] : obj.filament_settings_id;
          if (val) out.material = normalizeMaterialName(val);
        }
        return;
      } catch {
        // fallback below
      }
    }

    const wMatch = /(?:total\s+filament\s+used\s*\[g\]|filament\s+used\s*\[g\]|filament_used_g)\s*=\s*([^\r\n;]+)/i.exec(txt);
    if (wMatch && !out.weightGrams) {
      const sum = wMatch[1]
        .split(/[,;\s]+/)
        .reduce((acc, part) => {
          const n = parseFloat(part);
          return acc + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
      if (sum > 0) out.weightGrams = Math.round(sum * 10) / 10;
    }

    const tMatch = /estimated\s+printing\s+time[^=]*=\s*([^\r\n;]+)/i.exec(txt);
    if (tMatch && !out.printTimeMinutes) {
      const mins = parseDurationString(tMatch[1]);
      if (mins > 0) out.printTimeMinutes = mins;
    }

    const mMatch = /filament_type\s*=\s*([^\r\n;]+)/i.exec(txt);
    if (mMatch && !out.material) {
      const first = mMatch[1].split(/[;,]/)[0];
      if (first) out.material = normalizeMaterialName(first);
    }
  }

  // ---------- 3MF Linear Mesh Scanner (Namespace-Safe, Zero Backtracking) ----------
  function parse3mfTransform(str) {
    if (!str) return null;
    const nums = String(str).trim().split(/\s+/).map(Number);
    if (nums.length !== 12 || nums.some((n) => isNaN(n))) return null;
    return nums;
  }

  function mul3mfTransform(a, b) {
    if (!a) return b;
    if (!b) return a;
    // 3MF row-vector affine transform (4x3: [m00 m01 m02  m10 m11 m12  m20 m21 m22  m30 m31 m32])
    // Applying a first, then b: p' = (p * a) * b
    return [
      a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
      a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
      a[0] * b[2] + a[1] * b[5] + a[2] * b[8],

      a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
      a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
      a[3] * b[2] + a[4] * b[5] + a[5] * b[8],

      a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
      a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
      a[6] * b[2] + a[7] * b[5] + a[8] * b[8],

      a[9] * b[0] + a[10] * b[3] + a[11] * b[6] + b[9],
      a[9] * b[1] + a[10] * b[4] + a[11] * b[7] + b[10],
      a[9] * b[2] + a[10] * b[5] + a[11] * b[8] + b[11]
    ];
  }

  function pushMeshTriangles(verts, tris, matrix, positionsOut, maxFloats) {
    if (!verts || !tris || verts.length < 9 || tris.length < 3) return;
    const m = matrix;
    for (let t = 0; t < tris.length && positionsOut.length < maxFloats; t += 3) {
      const i1 = tris[t] * 3;
      const i2 = tris[t + 1] * 3;
      const i3 = tris[t + 2] * 3;
      if (i1 < 0 || i2 < 0 || i3 < 0 || i1 + 2 >= verts.length || i2 + 2 >= verts.length || i3 + 2 >= verts.length) continue;

      if (!m) {
        positionsOut.push(
          verts[i1], verts[i1 + 1], verts[i1 + 2],
          verts[i2], verts[i2 + 1], verts[i2 + 2],
          verts[i3], verts[i3 + 1], verts[i3 + 2]
        );
      } else {
        const x1 = verts[i1], y1 = verts[i1 + 1], z1 = verts[i1 + 2];
        const x2 = verts[i2], y2 = verts[i2 + 1], z2 = verts[i2 + 2];
        const x3 = verts[i3], y3 = verts[i3 + 1], z3 = verts[i3 + 2];
        positionsOut.push(
          x1 * m[0] + y1 * m[3] + z1 * m[6] + m[9],
          x1 * m[1] + y1 * m[4] + z1 * m[7] + m[10],
          x1 * m[2] + y1 * m[5] + z1 * m[8] + m[11],

          x2 * m[0] + y2 * m[3] + z2 * m[6] + m[9],
          x2 * m[1] + y2 * m[4] + z2 * m[7] + m[10],
          x2 * m[2] + y2 * m[5] + z2 * m[8] + m[11],

          x3 * m[0] + y3 * m[3] + z3 * m[6] + m[9],
          x3 * m[1] + y3 * m[4] + z3 * m[7] + m[10],
          x3 * m[2] + y3 * m[5] + z3 * m[8] + m[11]
        );
      }
    }
  }

  function parseMeshBlock(block) {
    const verts = [];
    const tris = [];
    const vTagRx = /<(?:[a-z0-9_-]+:)?vertex\b([^>]*)\/?>/gi;
    let vm;
    while ((vm = vTagRx.exec(block)) !== null) {
      const attrs = vm[1];
      const x = parseFloat(getXmlAttr(attrs, 'x'));
      const y = parseFloat(getXmlAttr(attrs, 'y'));
      const z = parseFloat(getXmlAttr(attrs, 'z'));
      if (!isNaN(x) && !isNaN(y) && !isNaN(z)) verts.push(x, y, z);
    }
    if (verts.length < 9) return null;

    const tTagRx = /<(?:[a-z0-9_-]+:)?triangle\b([^>]*)\/?>/gi;
    let tm;
    while ((tm = tTagRx.exec(block)) !== null) {
      const attrs = tm[1];
      const i1 = parseInt(getXmlAttr(attrs, 'v1'), 10);
      const i2 = parseInt(getXmlAttr(attrs, 'v2'), 10);
      const i3 = parseInt(getXmlAttr(attrs, 'v3'), 10);
      if (!isNaN(i1) && !isNaN(i2) && !isNaN(i3)) tris.push(i1, i2, i3);
    }
    if (tris.length < 3) return null;
    return { verts, tris };
  }

  function extractMeshesFromModelXml(xmlText, positionsOut, maxFloats = 300000 * 9) {
    const openRx = /<(?:[a-z0-9_-]+:)?mesh\b[^>]*>/gi;
    const closeRx = /<\/(?:[a-z0-9_-]+:)?mesh\s*>/gi;
    let openM;
    while ((openM = openRx.exec(xmlText)) !== null) {
      const start = openM.index + openM[0].length;
      closeRx.lastIndex = start;
      const closeM = closeRx.exec(xmlText);
      if (!closeM) break;
      const block = xmlText.slice(start, closeM.index);
      const parsed = parseMeshBlock(block);
      if (parsed) pushMeshTriangles(parsed.verts, parsed.tris, null, positionsOut, maxFloats);
      openRx.lastIndex = closeM.index + closeM[0].length;
      if (positionsOut.length >= maxFloats) break;
    }
  }

  function normalizeModelPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  }

  function parseModelDocument(xmlText, normPath) {
    const objects = new Map();
    const buildItems = [];

    // Scan <object ...> ... </object> linearly (namespace-safe)
    const objOpenRx = /<(?:[a-z0-9_-]+:)?object\b([^>]*)>/gi;
    const objCloseRx = /<\/(?:[a-z0-9_-]+:)?object\s*>/gi;
    let om;
    while ((om = objOpenRx.exec(xmlText)) !== null) {
      const id = getXmlAttr(om[1], 'id');
      const start = om.index + om[0].length;
      objCloseRx.lastIndex = start;
      const cm = objCloseRx.exec(xmlText);
      if (!cm) break;
      const body = xmlText.slice(start, cm.index);
      objOpenRx.lastIndex = cm.index + cm[0].length;
      if (!id) continue;

      const meshes = [];
      const mOpenRx = /<(?:[a-z0-9_-]+:)?mesh\b[^>]*>/gi;
      const mCloseRx = /<\/(?:[a-z0-9_-]+:)?mesh\s*>/gi;
      let mm;
      while ((mm = mOpenRx.exec(body)) !== null) {
        const ms = mm.index + mm[0].length;
        mCloseRx.lastIndex = ms;
        const mcm = mCloseRx.exec(body);
        if (!mcm) break;
        const parsed = parseMeshBlock(body.slice(ms, mcm.index));
        if (parsed) meshes.push(parsed);
        mOpenRx.lastIndex = mcm.index + mcm[0].length;
      }

      const components = [];
      const compRx = /<(?:[a-z0-9_-]+:)?component\b([^>]*)\/?>/gi;
      let compM;
      while ((compM = compRx.exec(body)) !== null) {
        const oid = getXmlAttr(compM[1], 'objectid');
        if (!oid) continue;
        const refPath = getXmlAttr(compM[1], 'path');
        const tr = parse3mfTransform(getXmlAttr(compM[1], 'transform'));
        components.push({
          objectId: oid,
          path: refPath ? normalizeModelPath(refPath) : normPath,
          transform: tr
        });
      }

      objects.set(id, { id, meshes, components });
    }

    const itemRx = /<(?:[a-z0-9_-]+:)?item\b([^>]*)\/?>/gi;
    let im;
    while ((im = itemRx.exec(xmlText)) !== null) {
      const oid = getXmlAttr(im[1], 'objectid');
      if (!oid) continue;
      const refPath = getXmlAttr(im[1], 'path');
      const tr = parse3mfTransform(getXmlAttr(im[1], 'transform'));
      buildItems.push({
        objectId: oid,
        path: refPath ? normalizeModelPath(refPath) : normPath,
        transform: tr
      });
    }

    return { objects, buildItems };
  }

  // ---------- G-code 3D Toolpath Extractor (Fallback for .gcode.3mf sliced plates!) ----------
  function extractGcodeSegments(gcodeText, maxSegments = 220000) {
    const lines = gcodeText.split(/\r?\n/);
    const rawSegs = [];
    let x = 0, y = 0, z = 0, e = 0;
    let absXYZ = true;
    let absE = true;

    for (let li = 0; li < lines.length; li++) {
      let line = lines[li];
      const semi = line.indexOf(';');
      if (semi >= 0) line = line.slice(0, semi);
      line = line.trim();
      if (!line) continue;

      const c0 = line[0];
      if (c0 === 'G' || c0 === 'g') {
        const sp = line.search(/\s/);
        const cmd = (sp >= 0 ? line.slice(0, sp) : line).toUpperCase();
        if (cmd === 'G90') { absXYZ = true; continue; }
        if (cmd === 'G91') { absXYZ = false; continue; }
        if (cmd === 'G92') {
          const eM = /\bE([-+]?\d*\.?\d+)/i.exec(line);
          if (eM) e = parseFloat(eM[1]);
          continue;
        }
        if (cmd !== 'G0' && cmd !== 'G1' && cmd !== 'G2' && cmd !== 'G3') continue;

        let nx = x, ny = y, nz = z, ne = e;
        let hasE = false;
        let movedXY = false;

        const xM = /\bX([-+]?\d*\.?\d+)/i.exec(line);
        const yM = /\bY([-+]?\d*\.?\d+)/i.exec(line);
        const zM = /\bZ([-+]?\d*\.?\d+)/i.exec(line);
        const eM = /\bE([-+]?\d*\.?\d+)/i.exec(line);

        if (xM) { const v = parseFloat(xM[1]); nx = absXYZ ? v : x + v; movedXY = true; }
        if (yM) { const v = parseFloat(yM[1]); ny = absXYZ ? v : y + v; movedXY = true; }
        if (zM) { const v = parseFloat(zM[1]); nz = absXYZ ? v : z + v; }
        if (eM) {
          hasE = true;
          const v = parseFloat(eM[1]);
          ne = absE ? v : e + v;
        }

        const deltaE = hasE ? (absE ? (ne - e) : parseFloat(eM[1])) : 0;
        if ((cmd === 'G1' || cmd === 'G2' || cmd === 'G3') && movedXY && deltaE > 0.0001) {
          rawSegs.push(x, y, z, nx, ny, nz);
        }

        x = nx; y = ny; z = nz;
        if (hasE) e = ne;
      } else if (c0 === 'M' || c0 === 'm') {
        const sp = line.search(/\s/);
        const cmd = (sp >= 0 ? line.slice(0, sp) : line).toUpperCase();
        if (cmd === 'M82') absE = true;
        else if (cmd === 'M83') absE = false;
      }
    }

    const totalSegs = Math.floor(rawSegs.length / 6);
    if (totalSegs === 0) return null;

    if (totalSegs <= maxSegments) {
      return { positions: new Float32Array(rawSegs), segments: totalSegs };
    }

    // Evenly subsample very large G-code toolpaths so WebGL stays responsive
    const step = Math.ceil(totalSegs / maxSegments);
    const sampledCount = Math.ceil(totalSegs / step);
    const out = new Float32Array(sampledCount * 6);
    let ptr = 0;
    for (let s = 0; s < totalSegs && ptr + 6 <= out.length; s += step) {
      const base = s * 6;
      out[ptr++] = rawSegs[base];
      out[ptr++] = rawSegs[base + 1];
      out[ptr++] = rawSegs[base + 2];
      out[ptr++] = rawSegs[base + 3];
      out[ptr++] = rawSegs[base + 4];
      out[ptr++] = rawSegs[base + 5];
    }
    return { positions: out.subarray(0, ptr), segments: Math.floor(ptr / 6) };
  }

  async function extractGeometry(blob) {
    const buffer = await blob.arrayBuffer();
    const zip = readZipIndex(buffer);
    const maxFloats = 300000 * 9;

    const modelEntries = [];
    for (const [name, entry] of zip.entries.entries()) {
      if (/\.model$/i.test(name)) modelEntries.push(entry);
    }

    // 1) Try full 3MF scene graph (supports Production Extension 3D/Objects/*.model + transforms)
    const docsByPath = new Map();
    const xmlByPath = new Map();
    for (const entry of modelEntries) {
      try {
        const raw = await extractEntry(zip, entry);
        if (!raw || raw.length === 0) continue;
        const xml = decodeXmlBytes(raw);
        const normP = normalizeModelPath(entry.name);
        xmlByPath.set(normP, xml);
        docsByPath.set(normP, parseModelDocument(xml, normP));
      } catch (err) {
        console.warn('Lettura entry .model fallita:', entry.name, err);
      }
    }

    const positions = [];
    const rootPath = Array.from(docsByPath.keys()).find((p) => p === '3d/3dmodel.model' || p.endsWith('/3dmodel.model')) || Array.from(docsByPath.keys())[0];

    function emitObject(docPath, objId, parentMat, depth) {
      if (depth > 16 || positions.length >= maxFloats) return;
      const doc = docsByPath.get(docPath);
      if (!doc) return;
      const obj = doc.objects.get(objId);
      if (!obj) return;
      for (const mesh of obj.meshes) {
        pushMeshTriangles(mesh.verts, mesh.tris, parentMat, positions, maxFloats);
      }
      for (const comp of obj.components) {
        const combined = mul3mfTransform(comp.transform, parentMat);
        emitObject(comp.path, comp.objectId, combined, depth + 1);
      }
    }

    if (rootPath && docsByPath.has(rootPath)) {
      const rootDoc = docsByPath.get(rootPath);
      for (const item of rootDoc.buildItems) {
        emitObject(item.path, item.objectId, item.transform, 0);
        if (positions.length >= maxFloats) break;
      }
    }

    // 2) Fallback: scan all .model XMLs directly if buildItems had no mesh refs
    if (positions.length < 9 && xmlByPath.size > 0) {
      const sortedPaths = Array.from(xmlByPath.keys()).sort((a, b) => (xmlByPath.get(b).length - xmlByPath.get(a).length));
      for (const p of sortedPaths) {
        extractMeshesFromModelXml(xmlByPath.get(p), positions, maxFloats);
        if (positions.length >= maxFloats) break;
      }
    }

    if (positions.length >= 9) {
      return { kind: 'mesh', positions: new Float32Array(positions) };
    }

    // 3) Automatic Fallback for Bambu/Orca .gcode.3mf sliced files (NO .model mesh, ONLY G-code!)
    const gcodeEntries = [];
    for (const [name, entry] of zip.entries.entries()) {
      if (/\.gcode$/i.test(name)) gcodeEntries.push(entry);
    }
    gcodeEntries.sort((a, b) => (b.uncompSize || 0) - (a.uncompSize || 0));

    for (const gEntry of gcodeEntries) {
      try {
        const rawG = await extractEntry(zip, gEntry);
        if (!rawG || rawG.length === 0) continue;
        const gText = decodeXmlBytes(rawG);
        const segRes = extractGcodeSegments(gText);
        if (segRes && segRes.positions.length >= 6) {
          return { kind: 'gcode', positions: segRes.positions, segments: segRes.segments };
        }
      } catch (err) {
        console.warn('Lettura fallback G-code fallita:', gEntry.name, err);
      }
    }

    // Informative diagnostic message listing actual files found in the .3mf
    const sampleKeys = Array.from(zip.entries.keys()).slice(0, 6).join(', ');
    throw new Error(
      modelEntries.length === 0
        ? `Nessun file .model o .gcode trovato in questo .3mf (contenuto: ${sampleKeys || 'vuoto'}).`
        : `I file .model in questo .3mf non contengono triangoli 3D e non è presente un G-code (file trovati: ${sampleKeys}).`
    );
  }

  async function extractMesh(blob) {
    const geom = await extractGeometry(blob);
    return geom.positions;
  }

  async function parseMetadata(blob) {
    const buffer = await blob.arrayBuffer();
    const zip = readZipIndex(buffer);
    const out = {
      weightGrams: null,
      printTimeMinutes: null,
      material: '',
      dimensions: '',
      thumbnailBlob: null,
      thumbnailName: '',
      hasMesh: false
    };

    const keys = Array.from(zip.entries.keys());
    out.hasMesh = keys.some((k) => /\.(model|gcode)$/i.test(k));

    const metaCandidates = keys.filter((k) =>
      /^Metadata\/(slice_info\.config|plate_\d+\.json|project_settings\.config|Slic3r_PE\.config|PrusaSlicer\.config)$/i.test(k) ||
      /slice_info\.config$/i.test(k)
    );
    metaCandidates.sort((a, b) => (/slice_info/i.test(a) ? -1 : /slice_info/i.test(b) ? 1 : a.localeCompare(b)));

    for (const k of metaCandidates) {
      const raw = await extractEntry(zip, zip.entries.get(k));
      if (!raw) continue;
      const txt = decodeXmlBytes(raw);
      if (txt.trim().startsWith('<')) parseXmlMetadata(txt, out);
      else parseConfigText(txt, out);
    }

    if (!out.weightGrams || !out.printTimeMinutes) {
      const gcodeKey = keys.find((k) => /\.gcode$/i.test(k));
      if (gcodeKey) {
        const entry = zip.entries.get(gcodeKey);
        if (entry && entry.uncompSize < 25 * 1024 * 1024) {
          const raw = await extractEntry(zip, entry);
          if (raw) {
            const head = decodeXmlBytes(raw.subarray(0, Math.min(raw.length, 8000)));
            const tail = raw.length > 8000 ? decodeXmlBytes(raw.subarray(Math.max(0, raw.length - 8000))) : '';
            parseConfigText(head + '\n' + tail, out);
          }
        }
      }
    }

    // Peso e tempo del file sono dell'intero piatto: con più copie si ricavano quelli di un pezzo
    if (out.copie > 1 && out.printTimeMinutes) {
      out.platePieces = out.copie;
      out.plateMinutes = out.printTimeMinutes;
      out.printTimeMinutes = null;
      if (out.weightGrams) out.weightGrams = Math.round(out.weightGrams / out.copie * 10) / 10;
    }

    const thumbPriority = [
      /^Metadata\/plate_1\.png$/i,
      /^Metadata\/thumbnail\.png$/i,
      /^Thumbnails\/thumbnail\.png$/i,
      /^Metadata\/top_1\.png$/i,
      /^Metadata\/plate_\d+\.png$/i,
      /^Metadata\/.*\.(png|jpe?g)$/i,
      /^Thumbnails\/.*\.(png|jpe?g)$/i
    ];
    let bestThumbKey = null;
    for (const rx of thumbPriority) {
      const hit = keys.find((k) => rx.test(k) && !/no_light|small|pick/i.test(k));
      if (hit) { bestThumbKey = hit; break; }
    }
    if (bestThumbKey) {
      const rawImg = await extractEntry(zip, zip.entries.get(bestThumbKey));
      if (rawImg && rawImg.length > 128) {
        const mime = /\.jpe?g$/i.test(bestThumbKey) ? 'image/jpeg' : 'image/png';
        out.thumbnailBlob = new Blob([rawImg], { type: mime });
        out.thumbnailName = bestThumbKey.split('/').pop() || 'preview_3mf.png';
      }
    }

    try {
      const modelKeys = keys.filter((k) => /\.model$/i.test(k));
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      let foundV = false;
      for (const mk of modelKeys) {
        const entry = zip.entries.get(mk);
        if (!entry || entry.uncompSize > 18 * 1024 * 1024) continue;
        const raw = await extractEntry(zip, entry);
        if (!raw) continue;
        const xml = decodeXmlBytes(raw);
        const vTagRx = /<(?:[a-z0-9_-]+:)?vertex\b([^>]*)\/?>/gi;
        let vm;
        while ((vm = vTagRx.exec(xml)) !== null) {
          const attrs = vm[1];
          const x = parseFloat(getXmlAttr(attrs, 'x'));
          const y = parseFloat(getXmlAttr(attrs, 'y'));
          const z = parseFloat(getXmlAttr(attrs, 'z'));
          if (isNaN(x) || isNaN(y) || isNaN(z)) continue;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
          if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
          foundV = true;
        }
      }
      if (foundV) {
        const dx = Math.round((maxX - minX) * 10) / 10;
        const dy = Math.round((maxY - minY) * 10) / 10;
        const dz = Math.round((maxZ - minZ) * 10) / 10;
        if (dx > 0 && dy > 0 && dz > 0) {
          out.dimensions = `${dx} × ${dy} × ${dz} mm`;
        }
      }
    } catch {
      // ignore dimension fallback error
    }

    return out;
  }


  // ---------- Autodesk Fusion 360 (.f3d / .f3z) Deep Archive & Binary Thumbnail Extractor ----------
  function findBytesPattern(buf, pat, start = 0) {
    const end = buf.length - pat.length;
    outer: for (let i = start; i <= end; i++) {
      for (let j = 0; j < pat.length; j++) {
        if (buf[i + j] !== pat[j]) continue outer;
      }
      return i;
    }
    return -1;
  }

  function carveImageFromBytes(raw, fallbackName = 'preview_f3d.png') {
    if (!raw || raw.length < 128) return null;

    // 1) Direct magic-byte match (works even on extensionless entries like "Thumbnail" or ".dat")
    if (raw[0] === 0x89 && raw[1] === 0x50 && raw[2] === 0x4e && raw[3] === 0x47) {
      return { blob: new Blob([raw], { type: 'image/png' }), name: fallbackName.replace(/\.[^.]+$/, '') + '.png', mime: 'image/png' };
    }
    if (raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff) {
      return { blob: new Blob([raw], { type: 'image/jpeg' }), name: fallbackName.replace(/\.[^.]+$/, '') + '.jpg', mime: 'image/jpeg' };
    }
    if (raw.length > 12 && raw[0] === 0x52 && raw[1] === 0x49 && raw[2] === 0x46 && raw[3] === 0x46 &&
        raw[8] === 0x57 && raw[9] === 0x45 && raw[10] === 0x42 && raw[11] === 0x50) {
      return { blob: new Blob([raw], { type: 'image/webp' }), name: fallbackName.replace(/\.[^.]+$/, '') + '.webp', mime: 'image/webp' };
    }
    if (raw[0] === 0x42 && raw[1] === 0x4d && raw.length > 512) {
      // BMP header check: declared file size should roughly match buffer length
      const bmpSize = (raw[2] | (raw[3] << 8) | (raw[4] << 16) | (raw[5] << 24)) >>> 0;
      if (bmpSize > 256 && bmpSize <= raw.length + 64) {
        return { blob: new Blob([raw], { type: 'image/bmp' }), name: fallbackName.replace(/\.[^.]+$/, '') + '.bmp', mime: 'image/bmp' };
      }
    }

    // 2) Carve embedded PNG stream inside binary container (89 50 4E 47 0D 0A 1A 0A ... IEND)
    const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const iendSig = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
    const pngStart = findBytesPattern(raw, pngSig, 0);
    if (pngStart >= 0) {
      const iendPos = findBytesPattern(raw, iendSig, pngStart + 8);
      if (iendPos > pngStart + 32) {
        const slice = raw.subarray(pngStart, iendPos + 8);
        return { blob: new Blob([slice], { type: 'image/png' }), name: 'preview_f3d.png', mime: 'image/png' };
      }
    }

    // 3) Carve embedded JPEG stream (FF D8 FF [E0|E1|DB] ... FF D9)
    const jpgStart = findBytesPattern(raw, [0xff, 0xd8, 0xff], 0);
    if (jpgStart >= 0 && jpgStart + 64 < raw.length) {
      const marker = raw[jpgStart + 3];
      if (marker === 0xe0 || marker === 0xe1 || marker === 0xdb || marker === 0xfe) {
        for (let p = raw.length - 2; p > jpgStart + 64; p--) {
          if (raw[p] === 0xff && raw[p + 1] === 0xd9) {
            const slice = raw.subarray(jpgStart, p + 2);
            return { blob: new Blob([slice], { type: 'image/jpeg' }), name: 'preview_f3d.jpg', mime: 'image/jpeg' };
          }
        }
      }
    }

    // 4) Check for Base64-encoded PNG inside text/JSON/XML metadata (iVBORw0KGgo...)
    if (raw.length < 1500000) {
      const txt = decodeXmlBytes(raw);
      const b64Match = /(?:data:image\/(png|jpeg|jpg);base64,)?(iVBORw0KGgo[A-Za-z0-9+/=\r\n]{120,})/.exec(txt);
      if (b64Match && b64Match[2]) {
        try {
          const cleanB64 = b64Match[2].replace(/\s+/g, '');
          const bin = atob(cleanB64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          if (bytes.length > 128 && bytes[0] === 0x89 && bytes[1] === 0x50) {
            return { blob: new Blob([bytes], { type: 'image/png' }), name: 'preview_f3d.png', mime: 'image/png' };
          }
        } catch {
          // ignore malformed base64
        }
      }
    }

    return null;
  }

  async function parseF3DMetadata(blob, depth = 0) {
    const buffer = await blob.arrayBuffer();
    const zip = readZipIndex(buffer);
    const keys = Array.from(zip.entries.keys());
    const out = {
      designName: '',
      appVersion: '',
      brepCount: 0,
      hasEmbeddedPreview: false,
      thumbnailBlob: null,
      thumbnailName: '',
      thumbnailSourceEntry: '',
      entryCount: keys.length,
      entriesSample: keys.slice(0, 14)
    };

    // Count proprietary ACIS/ASM B-Rep bodies (.smb / .smt)
    out.brepCount = keys.filter((k) => /\.(smb|smt)$/i.test(k)).length;

    // Score & order ALL candidate entries (images first, then thumb/preview/dat/extensionless, then everything else <= 4MB)
    const candidates = [];
    for (const [name, entry] of zip.entries.entries()) {
      if (!entry || entry.compSize <= 64) continue;
      if (entry.uncompSize && entry.uncompSize > 4 * 1024 * 1024) continue;
      let priority = 10;
      if (/\.(png|jpe?g|webp|bmp)$/i.test(name)) priority = 100;
      else if (/thumb|preview|screenshot|image|icon|render/i.test(name)) priority = 85;
      else if (/\.(dat|json|xml|manifest|bin)$/i.test(name) || !/\.[a-z0-9]{1,5}$/i.test(name)) priority = 60;
      else if (/\.(f3d|f3z|zip)$/i.test(name)) priority = 50;
      else if (/\.(smb|smt)$/i.test(name)) priority = 5;
      candidates.push({ name, entry, priority, size: entry.uncompSize || entry.compSize });
    }
    candidates.sort((a, b) => (b.priority - a.priority) || (b.size - a.size));

    const nestedZips = [];

    // Pass 1 & 2: Direct image & binary carving scan across entries
    for (const cand of candidates) {
      if (cand.priority < 50 && out.thumbnailBlob) break;
      try {
        const raw = await extractEntry(zip, cand.entry);
        if (!raw || raw.length < 64) continue;

        // Detect nested ZIP archive (PK\x03\x04) for Pass 3
        if (depth < 2 && raw.length > 256 && raw[0] === 0x50 && raw[1] === 0x4b && raw[2] === 0x03 && raw[3] === 0x04) {
          nestedZips.push({ name: cand.name, raw });
          continue;
        }

        if (!out.thumbnailBlob && cand.priority >= 10) {
          const carved = carveImageFromBytes(raw, cand.name.split('/').pop() || 'preview_f3d.png');
          if (carved) {
            out.thumbnailBlob = carved.blob;
            out.thumbnailName = carved.name;
            out.thumbnailSourceEntry = cand.name;
            out.hasEmbeddedPreview = true;
          }
        }

        // Metadata extraction from Manifest.dat / JSON / XML / small text entries
        if ((!out.designName || !out.appVersion) && raw.length <= 512 * 1024 &&
            /(?:Manifest\.dat|FusionDocument|DesignInfo|metadata|\.json$|\.xml$|\.manifest$)/i.test(cand.name)) {
          const txt = decodeXmlBytes(raw);
          if (!out.designName) {
            const mJson = /"(?:DesignName|AssetName|DocumentName|RootComponentName|name)"\s*:\s*"([^"]{2,100})"/i.exec(txt);
            const mXml = /<(?:AssetName|DocumentName|DesignName|Name)[^>]*>([^<]{2,100})</i.exec(txt);
            const mKey = /(?:AssetName|DocumentName|DesignName)\s*=\s*([^\r\n;]{2,100})/i.exec(txt);
            const hit = (mJson && mJson[1]) || (mXml && mXml[1]) || (mKey && mKey[1]) || '';
            const cleaned = hit.replace(/\.f3d$/i, '').trim();
            if (cleaned && !/^FusionAssetName$/i.test(cleaned)) out.designName = cleaned;
          }
          if (!out.appVersion) {
            const mVer = /(?:Fusion\s*360|ApplicationVersion|Version)["'\s:=]+([0-9]+\.[0-9]+(?:\.[0-9]+)?)/i.exec(txt);
            if (mVer) out.appVersion = mVer[1];
          }
        }
      } catch {
        // skip unreadable entry
      }
    }

    // Pass 3: Recursively inspect any nested ZIP / .f3d inside .f3z or compound .f3d archives
    if (!out.thumbnailBlob && depth < 2 && nestedZips.length > 0) {
      for (const nz of nestedZips.slice(0, 6)) {
        try {
          const subMeta = await parseF3DMetadata(new Blob([nz.raw]), depth + 1);
          if (subMeta.brepCount > 0) out.brepCount += subMeta.brepCount;
          if (!out.designName && subMeta.designName) out.designName = subMeta.designName;
          if (!out.appVersion && subMeta.appVersion) out.appVersion = subMeta.appVersion;
          if (subMeta.thumbnailBlob) {
            out.thumbnailBlob = subMeta.thumbnailBlob;
            out.thumbnailName = subMeta.thumbnailName;
            out.thumbnailSourceEntry = nz.name + ' -> ' + (subMeta.thumbnailSourceEntry || subMeta.thumbnailName);
            out.hasEmbeddedPreview = true;
            break;
          }
        } catch {
          // ignore invalid nested zip
        }
      }
    }

    // Fallback design name from top-level FusionAssetName[...] folder
    if (!out.designName) {
      for (const k of keys) {
        const mFolder = /^FusionAssetName\[([^\]]+)\]/i.exec(k);
        if (mFolder && mFolder[1] && !/^Active$/i.test(mFolder[1].trim())) {
          out.designName = mFolder[1].trim();
          break;
        }
      }
    }

    return out;
  }

  // ---------- Zero-Dependency Binary ZIP Writer (STORE) & Reader for Backups ----------
  const teUtf8 = new TextEncoder();
  let crc32Table = null;
  function getCrc32Table() {
    if (crc32Table) return crc32Table;
    crc32Table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      crc32Table[i] = c >>> 0;
    }
    return crc32Table;
  }

  function crc32Bytes(u8) {
    const tbl = getCrc32Table();
    let crc = 0xffffffff;
    for (let i = 0; i < u8.length; i++) {
      crc = tbl[(crc ^ u8[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function deflateRaw(uint8) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const cs = new CompressionStream('deflate-raw');
      const stream = new Blob([uint8]).stream().pipeThrough(cs);
      const ab = await new Response(stream).arrayBuffer();
      return new Uint8Array(ab);
    } catch {
      return null;
    }
  }

  const INCOMPRESSIBLE_EXT_RX = /\.(?:jpe?g|png|webp|gif|avif|zip|3mf|f3d|f3z|gz|br|mp4|webm|woff2)$/i;

  async function buildZipBlob(entries, opts = {}) {
    const useDeflate = opts.compress !== false && typeof CompressionStream !== 'undefined';
    const chunks = [];
    const centralDir = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
    const dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

    for (const ent of entries || []) {
      const nameStr = String(ent.name || 'file');
      const nameBytes = teUtf8.encode(nameStr);
      let dataU8;
      if (ent.data instanceof Uint8Array) dataU8 = ent.data;
      else if (ent.data instanceof Blob) dataU8 = new Uint8Array(await ent.data.arrayBuffer());
      else if (typeof ent.data === 'string') dataU8 = teUtf8.encode(ent.data);
      else dataU8 = new Uint8Array(0);

      const crc = crc32Bytes(dataU8);
      const uncompSize = dataU8.byteLength;
      let method = 0;
      let payloadPart = ent.data instanceof Blob ? ent.data : dataU8;
      let compSize = uncompSize;

      const wantCompress = ent.compress !== undefined
        ? !!ent.compress
        : (useDeflate && uncompSize >= 128 && !INCOMPRESSIBLE_EXT_RX.test(nameStr));

      if (wantCompress && useDeflate) {
        const deflated = await deflateRaw(dataU8);
        if (deflated && deflated.byteLength < uncompSize) {
          method = 8; // DEFLATE
          payloadPart = deflated;
          compSize = deflated.byteLength;
        }
      }

      // Local File Header (30 bytes + filename)
      const lfh = new ArrayBuffer(30 + nameBytes.length);
      const lv = new DataView(lfh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);       // version needed (2.0)
      lv.setUint16(6, 0x0800, true);   // UTF-8 filename flag
      lv.setUint16(8, method, true);   // 0=STORE, 8=DEFLATE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, compSize, true);
      lv.setUint32(22, uncompSize, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      new Uint8Array(lfh, 30).set(nameBytes);

      chunks.push(new Uint8Array(lfh), payloadPart);

      // Central Directory Header (46 bytes + filename)
      const cdh = new ArrayBuffer(46 + nameBytes.length);
      const cv = new DataView(cdh);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, compSize, true);
      cv.setUint32(24, uncompSize, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      new Uint8Array(cdh, 46).set(nameBytes);
      centralDir.push(new Uint8Array(cdh));

      offset += 30 + nameBytes.length + compSize;
    }

    let cdSize = 0;
    for (const c of centralDir) {
      chunks.push(c);
      cdSize += c.byteLength;
    }

    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, centralDir.length, true);
    ev.setUint16(10, centralDir.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);
    chunks.push(new Uint8Array(eocd));

    return new Blob(chunks, { type: 'application/zip' });
  }

  async function extractAllZipEntries(blob) {
    const buffer = await blob.arrayBuffer();
    const zip = readZipIndex(buffer);
    const out = new Map();
    for (const [name, entry] of zip.entries.entries()) {
      if (name.endsWith('/')) continue;
      const bytes = await extractEntry(zip, entry);
      if (bytes) out.set(name, bytes);
    }
    return out;
  }

  return { parseMetadata, parseF3DMetadata, extractGeometry, extractMesh, extractGcodeSegments, buildZipBlob, extractAllZipEntries };
})();
