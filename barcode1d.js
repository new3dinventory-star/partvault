// PartVault Studio v9.3.12 — Offline 1D Barcode Decoder (EAN-13, UPC-A, EAN-8, Code128)
// Zero dipendenze esterne, 100% compatibile iOS Safari / Firefox / Desktop / CSP stretta.
// Usa soglia locale adattiva (resiste a ombre e riflessi su bobine curve) + verifica rigorosa check-digit (0 falsi positivi).
window.Barcode1DDecoder = (() => {
  'use strict';

  const EAN_L = [
    [3,2,1,1], [2,2,2,1], [2,1,2,2], [1,4,1,1], [1,1,3,2],
    [1,2,3,1], [1,1,1,4], [1,3,1,2], [1,2,1,3], [3,1,1,2]
  ];
  const EAN_G = [
    [1,1,2,3], [1,2,2,2], [2,2,1,2], [1,1,4,1], [2,3,1,1],
    [1,3,2,1], [4,1,1,1], [2,1,3,1], [3,1,2,1], [2,1,1,3]
  ];
  const EAN_PARITY = {
    'LLLLLL': '0', 'LLGLGG': '1', 'LLGGLG': '2', 'LLGGGL': '3', 'LGLLGG': '4',
    'LGGLLG': '5', 'LGGGLL': '6', 'LGLGLG': '7', 'LGLGGL': '8', 'LGGLGL': '9'
  };

  // Code128 patterns (0..105 = 6 runs sum 11, 106 Stop = 7 runs sum 13)
  const C128 = [
    [2,1,2,2,2,2],[2,2,2,1,2,2],[2,2,2,2,2,1],[1,2,1,2,2,3],[1,2,1,3,2,2],[1,3,1,2,2,2],[1,2,2,2,1,3],[1,2,2,3,1,2],[1,3,2,2,1,2],[2,2,1,2,1,3],
    [2,2,1,3,1,2],[2,3,1,2,1,2],[1,1,2,2,3,2],[1,2,2,1,3,2],[1,2,2,2,3,1],[1,1,3,2,2,2],[1,2,3,1,2,2],[1,2,3,2,2,1],[2,2,3,2,1,1],[2,2,1,1,3,2],
    [2,2,1,2,3,1],[2,1,3,2,1,2],[2,2,3,1,1,2],[3,1,2,1,3,1],[3,1,1,2,2,2],[3,2,1,1,2,2],[3,2,1,2,2,1],[3,1,2,2,1,2],[3,2,2,1,1,2],[3,2,2,2,1,1],
    [2,1,2,1,2,3],[2,1,2,3,2,1],[2,3,2,1,2,1],[1,1,1,3,2,3],[1,3,1,1,2,3],[1,3,1,3,2,1],[1,1,2,3,1,3],[1,3,2,1,1,3],[1,3,2,3,1,1],[2,1,1,3,1,3],
    [2,3,1,1,1,3],[2,3,1,3,1,1],[1,1,2,1,3,3],[1,1,2,3,3,1],[1,3,2,1,3,1],[1,1,3,1,2,3],[1,1,3,3,2,1],[1,3,3,1,2,1],[3,1,3,1,2,1],[2,1,1,3,3,1],
    [2,3,1,1,3,1],[2,1,3,1,1,3],[2,1,3,3,1,1],[2,1,3,1,3,1],[3,1,1,1,2,3],[3,1,1,3,2,1],[3,3,1,1,2,1],[3,1,2,1,1,3],[3,1,2,3,1,1],[3,3,2,1,1,1],
    [3,1,4,1,1,1],[2,2,1,4,1,1],[4,3,1,1,1,1],[1,1,1,2,2,4],[1,1,1,4,2,2],[1,2,1,1,2,4],[1,2,1,4,2,1],[1,4,1,1,2,2],[1,4,1,2,2,1],[1,1,2,2,1,4],
    [1,1,2,4,1,2],[1,2,2,1,1,4],[1,2,2,4,1,1],[1,4,2,1,1,2],[1,4,2,2,1,1],[2,4,1,2,1,1],[2,2,1,1,1,4],[4,1,3,1,1,1],[2,4,1,1,1,2],[1,3,4,1,1,1],
    [1,1,1,2,4,2],[1,2,1,1,4,2],[1,2,1,2,4,1],[1,1,4,2,1,2],[1,2,4,1,1,2],[1,2,4,2,1,1],[4,1,1,2,1,2],[4,2,1,1,1,2],[4,2,1,2,1,1],[2,1,2,1,4,1],
    [2,1,4,1,2,1],[4,1,2,1,2,1],[1,1,1,1,4,3],[1,1,1,3,4,1],[1,3,1,1,4,1],[1,1,4,1,1,3],[1,1,4,3,1,1],[4,1,1,1,1,3],[4,1,1,3,1,1],[1,1,3,1,4,1],
    [1,1,4,1,3,1],[3,1,1,1,4,1],[4,1,1,1,3,1],[2,1,1,4,1,2],[2,1,1,2,1,4],[2,1,1,2,3,2],[2,3,3,1,1,1,2]
  ];

  // Binarize a 1D luminance row using sliding local mean (robust against uneven shadows/glare)
  function binarizeRowToRuns(luma, len, winHalf) {
    const pref = new Float32Array(len + 1);
    for (let i = 0; i < len; i++) pref[i + 1] = pref[i] + luma[i];

    // Returns { runs, firstIsDark } where runs alternates dark/light
    const runs = [];
    let curDark = false;
    let curLen = 0;
    let firstIsDark = false;
    for (let i = 0; i < len; i++) {
      const a = i - winHalf < 0 ? 0 : i - winHalf;
      const b = i + winHalf + 1 > len ? len : i + winHalf + 1;
      const localMean = (pref[b] - pref[a]) / (b - a);
      const isDark = luma[i] < localMean * 0.94;
      if (i === 0) {
        firstIsDark = isDark;
        curDark = isDark;
        curLen = 1;
      } else if (isDark === curDark) {
        curLen++;
      } else {
        runs.push(curLen);
        curDark = isDark;
        curLen = 1;
      }
    }
    if (curLen > 0) runs.push(curLen);
    return { runs, firstIsDark };
  }

  function matchEanDigit(r0, r1, r2, r3, allowG) {
    const s = r0 + r1 + r2 + r3;
    if (s <= 0) return null;
    const inv = 7 / s;
    const n0 = r0 * inv, n1 = r1 * inv, n2 = r2 * inv, n3 = r3 * inv;
    let bestD = -1, bestP = 'L', bestErr = 1.42;
    for (let d = 0; d < 10; d++) {
      const pL = EAN_L[d];
      const eL = Math.abs(n0 - pL[0]) + Math.abs(n1 - pL[1]) + Math.abs(n2 - pL[2]) + Math.abs(n3 - pL[3]);
      if (eL < bestErr) { bestErr = eL; bestD = d; bestP = 'L'; }
      if (allowG) {
        const pG = EAN_G[d];
        const eG = Math.abs(n0 - pG[0]) + Math.abs(n1 - pG[1]) + Math.abs(n2 - pG[2]) + Math.abs(n3 - pG[3]);
        if (eG < bestErr) { bestErr = eG; bestD = d; bestP = 'G'; }
      }
    }
    return bestD >= 0 ? { d: String(bestD), p: bestP } : null;
  }

  function verifyEan13Check(code) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += (code.charCodeAt(i) - 48) * (i % 2 === 0 ? 1 : 3);
    return ((10 - (sum % 10)) % 10) === (code.charCodeAt(12) - 48);
  }

  function verifyEan8Check(code) {
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += (code.charCodeAt(i) - 48) * (i % 2 === 0 ? 3 : 1);
    return ((10 - (sum % 10)) % 10) === (code.charCodeAt(7) - 48);
  }

  function decodeEan13Runs(runs, firstIsDark) {
    const n = runs.length;
    if (n < 60) return null;
    const startOffset = firstIsDark ? 2 : 1; // index of dark bar with a preceding light quiet zone
    for (let st = startOffset; st <= n - 59; st += 2) {
      const g0 = runs[st], g1 = runs[st + 1], g2 = runs[st + 2];
      const u = (g0 + g1 + g2) / 3;
      if (u < 0.9) continue;
      if (Math.abs(g0 - u) > u * 0.6 || Math.abs(g1 - u) > u * 0.6 || Math.abs(g2 - u) > u * 0.6) continue;
      if (runs[st - 1] < u * 3.0) continue;

      const cIdx = st + 27;
      const cg0 = runs[cIdx], cg1 = runs[cIdx + 1], cg2 = runs[cIdx + 2], cg3 = runs[cIdx + 3], cg4 = runs[cIdx + 4];
      const cu = (cg0 + cg1 + cg2 + cg3 + cg4) / 5;
      if (Math.abs(cu - u) > u * 0.48) continue;
      if (Math.max(Math.abs(cg0 - cu), Math.abs(cg1 - cu), Math.abs(cg2 - cu), Math.abs(cg3 - cu), Math.abs(cg4 - cu)) > cu * 0.65) continue;

      const eIdx = st + 56;
      const eg0 = runs[eIdx], eg1 = runs[eIdx + 1], eg2 = runs[eIdx + 2];
      const eu = (eg0 + eg1 + eg2) / 3;
      if (Math.abs(eu - u) > u * 0.48) continue;
      if (Math.max(Math.abs(eg0 - eu), Math.abs(eg1 - eu), Math.abs(eg2 - eu)) > eu * 0.65) continue;
      if (eIdx + 3 < n && runs[eIdx + 3] < eu * 2.5) continue;

      let left = '', par = '', ok = true;
      for (let k = 0; k < 6; k++) {
        const j = st + 3 + k * 4;
        const m = matchEanDigit(runs[j], runs[j + 1], runs[j + 2], runs[j + 3], true);
        if (!m) { ok = false; break; }
        left += m.d;
        par += m.p;
      }
      if (!ok) continue;
      const firstD = EAN_PARITY[par];
      if (!firstD) continue;

      let right = '';
      for (let k = 0; k < 6; k++) {
        const j = cIdx + 5 + k * 4;
        const m = matchEanDigit(runs[j], runs[j + 1], runs[j + 2], runs[j + 3], false);
        if (!m) { ok = false; break; }
        right += m.d;
      }
      if (!ok) continue;

      const code = firstD + left + right;
      if (verifyEan13Check(code)) {
        // UPC-A is EAN-13 with leading '0'
        return { code, format: firstD === '0' ? 'upc_a' : 'ean_13' };
      }
    }
    return null;
  }

  function decodeEan8Runs(runs, firstIsDark) {
    const n = runs.length;
    if (n < 44) return null;
    const startOffset = firstIsDark ? 2 : 1;
    for (let st = startOffset; st <= n - 43; st += 2) {
      const g0 = runs[st], g1 = runs[st + 1], g2 = runs[st + 2];
      const u = (g0 + g1 + g2) / 3;
      if (u < 0.9 || runs[st - 1] < u * 3.0) continue;
      if (Math.max(Math.abs(g0 - u), Math.abs(g1 - u), Math.abs(g2 - u)) > u * 0.6) continue;

      const cIdx = st + 19;
      const cu = (runs[cIdx] + runs[cIdx + 1] + runs[cIdx + 2] + runs[cIdx + 3] + runs[cIdx + 4]) / 5;
      if (Math.abs(cu - u) > u * 0.48) continue;

      const eIdx = st + 40;
      const eu = (runs[eIdx] + runs[eIdx + 1] + runs[eIdx + 2]) / 3;
      if (Math.abs(eu - u) > u * 0.48) continue;

      let code = '', ok = true;
      for (let k = 0; k < 4; k++) {
        const j = st + 3 + k * 4;
        const m = matchEanDigit(runs[j], runs[j + 1], runs[j + 2], runs[j + 3], false);
        if (!m) { ok = false; break; }
        code += m.d;
      }
      if (!ok) continue;
      for (let k = 0; k < 4; k++) {
        const j = cIdx + 5 + k * 4;
        const m = matchEanDigit(runs[j], runs[j + 1], runs[j + 2], runs[j + 3], false);
        if (!m) { ok = false; break; }
        code += m.d;
      }
      if (!ok) continue;
      if (verifyEan8Check(code)) return { code, format: 'ean_8' };
    }
    return null;
  }

  function matchC128Symbol(runs, idx) {
    const s = runs[idx] + runs[idx + 1] + runs[idx + 2] + runs[idx + 3] + runs[idx + 4] + runs[idx + 5];
    if (s <= 0) return -1;
    const inv = 11 / s;
    const n0 = runs[idx] * inv, n1 = runs[idx + 1] * inv, n2 = runs[idx + 2] * inv;
    const n3 = runs[idx + 3] * inv, n4 = runs[idx + 4] * inv, n5 = runs[idx + 5] * inv;
    let best = -1, bestErr = 1.65;
    for (let sym = 0; sym < 106; sym++) {
      const p = C128[sym];
      const err = Math.abs(n0 - p[0]) + Math.abs(n1 - p[1]) + Math.abs(n2 - p[2]) +
                  Math.abs(n3 - p[3]) + Math.abs(n4 - p[4]) + Math.abs(n5 - p[5]);
      if (err < bestErr) { bestErr = err; best = sym; }
    }
    return best;
  }

  function isC128Stop(runs, idx) {
    if (idx + 7 > runs.length) return false;
    const s = runs[idx] + runs[idx + 1] + runs[idx + 2] + runs[idx + 3] + runs[idx + 4] + runs[idx + 5] + runs[idx + 6];
    if (s <= 0) return false;
    const inv = 13 / s;
    const p = C128[106];
    let err = 0;
    for (let k = 0; k < 7; k++) err += Math.abs(runs[idx + k] * inv - p[k]);
    return err < 1.9;
  }

  function decodeCode128Runs(runs, firstIsDark) {
    const n = runs.length;
    if (n < 26) return null;
    const startOffset = firstIsDark ? 2 : 1;
    for (let st = startOffset; st <= n - 25; st += 2) {
      const startSym = matchC128Symbol(runs, st);
      if (startSym < 103 || startSym > 105) continue;
      const startW = runs[st] + runs[st + 1] + runs[st + 2] + runs[st + 3] + runs[st + 4] + runs[st + 5];
      const u = startW / 11;
      if (u < 0.85 || runs[st - 1] < u * 4.0) continue;

      const syms = [startSym];
      let pos = st + 6;
      let foundStop = false;
      while (pos + 6 <= n && syms.length < 48) {
        if (isC128Stop(runs, pos)) {
          foundStop = true;
          break;
        }
        const sym = matchC128Symbol(runs, pos);
        if (sym < 0 || sym >= 103) break;
        syms.push(sym);
        pos += 6;
      }
      if (!foundStop || syms.length < 3) continue;

      // Strict Mod-103 checksum validation
      const checkSym = syms[syms.length - 1];
      let sum = syms[0];
      for (let i = 1; i < syms.length - 1; i++) sum += syms[i] * i;
      if ((sum % 103) !== checkSym) continue;

      let mode = startSym === 103 ? 'A' : (startSym === 104 ? 'B' : 'C');
      let out = '';
      for (let i = 1; i < syms.length - 1; i++) {
        const c = syms[i];
        if (mode === 'C') {
          if (c < 100) out += (c < 10 ? '0' + c : String(c));
          else if (c === 100) mode = 'B';
          else if (c === 101) mode = 'A';
        } else {
          if (c < 96) {
            if (mode === 'A' && c >= 64) { /* control char */ }
            else out += String.fromCharCode(c + 32);
          } else if (c === 99) mode = 'C';
          else if (c === 100) mode = 'B';
          else if (c === 101) mode = 'A';
        }
      }
      out = out.trim();
      if (out.length >= 5 && /^[A-Za-z0-9._:/-]+$/.test(out)) {
        return { code: out, format: 'code_128' };
      }
    }
    return null;
  }

  function decodeRow(luma, len) {
    const winHalf = Math.max(8, Math.min(28, Math.round(len * 0.035)));
    const { runs, firstIsDark } = binarizeRowToRuns(luma, len, winHalf);
    if (runs.length < 25) return null;

    // Try forward
    let hit = decodeEan13Runs(runs, firstIsDark) || decodeCode128Runs(runs, firstIsDark) || decodeEan8Runs(runs, firstIsDark);
    if (hit) return hit;

    // Try reversed (handles upside-down barcodes!)
    const revRuns = runs.slice().reverse();
    const lastIsDark = (runs.length % 2 === 1) ? firstIsDark : !firstIsDark;
    hit = decodeEan13Runs(revRuns, lastIsDark) || decodeCode128Runs(revRuns, lastIsDark) || decodeEan8Runs(revRuns, lastIsDark);
    return hit;
  }

  /**
   * Scans multiple horizontal lines across the target ROI of an RGBA ImageData buffer.
   * Returns { code, format } or null.
   */
  function decodeImageData(rgba, width, height, roi = null) {
    if (!rgba || width < 120 || height < 40) return null;
    const x0 = roi ? Math.max(0, Math.floor(roi.x * width)) : Math.floor(width * 0.05);
    const y0 = roi ? Math.max(0, Math.floor(roi.y * height)) : Math.floor(height * 0.14);
    const rw = roi ? Math.min(width - x0, Math.floor(roi.w * width)) : Math.floor(width * 0.90);
    const rh = roi ? Math.min(height - y0, Math.floor(roi.h * height)) : Math.floor(height * 0.72);
    if (rw < 100 || rh < 20) return null;

    const luma = new Float32Array(rw);
    // 9 scanlines distributed across the ROI (center-weighted order for speed)
    const fracs = [0.50, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82];
    for (let f = 0; f < fracs.length; f++) {
      const y = y0 + Math.floor(rh * fracs[f]);
      if (y < 1 || y >= height - 1) continue;
      // 3-row vertical average reduces camera sensor noise without blurring horizontal bars
      const rowPrev = (y - 1) * width;
      const rowCur = y * width;
      const rowNext = (y + 1) * width;
      for (let x = 0; x < rw; x++) {
        const px = x0 + x;
        const o0 = (rowPrev + px) << 2;
        const o1 = (rowCur + px) << 2;
        const o2 = (rowNext + px) << 2;
        const g0 = 0.299 * rgba[o0] + 0.587 * rgba[o0 + 1] + 0.114 * rgba[o0 + 2];
        const g1 = 0.299 * rgba[o1] + 0.587 * rgba[o1 + 1] + 0.114 * rgba[o1 + 2];
        const g2 = 0.299 * rgba[o2] + 0.587 * rgba[o2 + 1] + 0.114 * rgba[o2 + 2];
        luma[x] = (g0 + g1 * 2 + g2) * 0.25;
      }
      const hit = decodeRow(luma, rw);
      if (hit) return hit;
    }
    return null;
  }

  return {
    decodeImageData,
    _decodeRowForTest: decodeRow
  };
})();
