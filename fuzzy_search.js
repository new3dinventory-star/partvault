// PartVault Studio v9.3.7 — Motore Ricerca Fuzzy, Rilevanza & Quote da Calibro (Zero Dipendenze)
// Supporta:
//  - Normalizzazione accenti/maiuscole/simboli
//  - Prefix matching, substring exact boost e Damerau-Levenshtein (tolleranza refusi)
//  - Scoring pesato per campo (codice > nome > marca/modello > materiale > ubicazione > note)
//  - Ricerca automatica per quote da calibro (es. "48x32", "Ø42", "48 32 ±3")
window.PVSearch = (() => {
  'use strict';

  function normalizeText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      // "32mm" e "32 mm", "60x40" e "60 × 40", "28,5" e "28.5" sono la stessa cosa
      .replace(/(\d),(?=\d)/g, '$1.')
      .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1 x ')
      .replace(/(\d)\s*(mm|cm|mt?|kg|gr?|ml)\b/g, '$1 $2');
  }

  function tokenize(str) {
    const norm = normalizeText(str).replace(/[^a-z0-9._/-]+/g, ' ').trim();
    if (!norm) return [];
    const raw = norm.split(/\s+/);
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i];
      if (!t) continue;
      out.push(t);
      if (/[/_-]/.test(t)) {
        const sub = t.split(/[/_-]+/);
        for (let j = 0; j < sub.length; j++) {
          if (sub[j] && sub[j] !== t) out.push(sub[j]);
        }
      }
    }
    return out;
  }

  function damerauWithin(a, b, maxDist) {
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    if (a === b) return 0;
    if (maxDist === 0) return 1;

    const prev2 = new Int32Array(lb + 1);
    const prev = new Int32Array(lb + 1);
    const curr = new Int32Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;

    for (let i = 1; i <= la; i++) {
      curr[0] = i;
      let rowMin = curr[0];
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= lb; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        let val = prev[j] + 1;
        const ins = curr[j - 1] + 1;
        if (ins < val) val = ins;
        const sub = prev[j - 1] + cost;
        if (sub < val) val = sub;
        if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) {
          const trans = prev2[j - 2] + 1;
          if (trans < val) val = trans;
        }
        curr[j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
      prev2.set(prev);
      prev.set(curr);
    }
    return prev[lb];
  }

  function extractDimensionsMm(str) {
    const clean = String(str || '').replace(/,/g, '.');
    const nums = [];
    const rx = /\d+(?:\.\d+)?/g;
    let m;
    while ((m = rx.exec(clean)) !== null) {
      const v = parseFloat(m[0]);
      if (Number.isFinite(v) && v > 0 && v <= 5000) nums.push(v);
      if (nums.length >= 4) break;
    }
    return nums;
  }

  function parseCaliperQuery(queryRaw) {
    const raw = String(queryRaw || '').trim();
    if (!raw) return null;
    let tol = 2.0;
    let work = raw.replace(/,/g, '.');
    const tolM = work.match(/(?:±|\+-|\+\/-)\s*(\d+(?:\.\d+)?)/);
    if (tolM) {
      const t = parseFloat(tolM[1]);
      if (Number.isFinite(t) && t >= 0 && t <= 50) tol = t;
      work = work.replace(tolM[0], ' ');
    }
    const looksLikeDim =
      /[øØ×]/.test(work) ||
      /^\s*[dDhHlLwWøØ]?\s*\d+(?:\.\d+)?\s*(?:mm)?\s*(?:[x×*]\s*\d+(?:\.\d+)?\s*(?:mm)?)+\s*$/i.test(work) ||
      /^\s*(?:[dDøØ]\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*mm)\s*$/i.test(work) ||
      (tolM && /\d/.test(work));
    if (!looksLikeDim) return null;

    const stripped = work.replace(/\b(mm|cm)\b/gi, ' ').replace(/[øØ×xX*dDhHlLwW:]/g, ' ');
    if (/[a-zA-Z]{2,}/.test(stripped)) return null;
    const dims = extractDimensionsMm(stripped);
    if (dims.length === 0) return null;
    return { dims, tol };
  }

  function scoreDimensionMatch(caliperQ, dimsField) {
    if (!caliperQ || !dimsField) return 0;
    const itemDims = extractDimensionsMm(dimsField);
    if (itemDims.length < caliperQ.dims.length) return 0;

    const used = new Uint8Array(itemDims.length);
    let totalErr = 0;
    for (let i = 0; i < caliperQ.dims.length; i++) {
      const target = caliperQ.dims[i];
      let bestIdx = -1;
      let bestErr = Infinity;
      for (let j = 0; j < itemDims.length; j++) {
        if (used[j]) continue;
        const err = Math.abs(itemDims[j] - target);
        if (err <= caliperQ.tol && err < bestErr) {
          bestErr = err;
          bestIdx = j;
        }
      }
      if (bestIdx < 0) return 0;
      used[bestIdx] = 1;
      totalErr += bestErr;
    }
    const avgErr = totalErr / caliperQ.dims.length;
    return Math.round((120 - (avgErr / Math.max(0.5, caliperQ.tol)) * 40) * 10) / 10;
  }

  function scoreTokenAgainstFields(qTok, fieldEntries) {
    const qLen = qTok.length;
    const maxDist = qLen >= 7 ? 2 : (qLen >= 4 ? 1 : 0);
    let best = 0;

    for (let f = 0; f < fieldEntries.length; f++) {
      const fe = fieldEntries[f];
      if (!fe.norm) continue;
      const w = fe.weight;

      if (fe.norm === qTok) {
        const s = 18 * w;
        if (s > best) best = s;
        continue;
      }

      let fieldBest = 0;
      const toks = fe.tokens;
      for (let t = 0; t < toks.length; t++) {
        const wTok = toks[t];
        if (wTok === qTok) {
          fieldBest = 14 * w;
          break;
        }
        if (wTok.startsWith(qTok)) {
          const s = 10 * w;
          if (s > fieldBest) fieldBest = s;
        } else if (qLen >= 3 && wTok.includes(qTok)) {
          const s = 7 * w;
          if (s > fieldBest) fieldBest = s;
        } else if (maxDist > 0 && Math.abs(wTok.length - qLen) <= maxDist) {
          const d = damerauWithin(qTok, wTok, maxDist);
          if (d <= maxDist) {
            const s = (d === 1 ? 6.5 : 4.2) * w;
            if (s > fieldBest) fieldBest = s;
          }
        }
      }

      if (fieldBest === 0 && fe.norm.includes(qTok)) {
        fieldBest = 6 * w;
      }

      if (fieldBest > best) best = fieldBest;
    }
    return best;
  }

  function scoreFields(queryRaw, fields, dimensionsText = '') {
    const raw = String(queryRaw || '').trim();
    if (!raw) return 1;

    const calQ = dimensionsText ? parseCaliperQuery(raw) : null;
    if (calQ) {
      const dimScore = scoreDimensionMatch(calQ, dimensionsText);
      if (dimScore > 0) return dimScore;
    }

    const qNorm = normalizeText(raw).trim();
    const primaryWords = qNorm.replace(/[^a-z0-9._/-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (primaryWords.length === 0) return 1;

    const prepared = [];
    let fullPhraseBonus = 0;
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      if (!f || !f.text) continue;
      const norm = normalizeText(f.text);
      if (!norm) continue;
      const w = Number(f.weight) || 1;
      if (qNorm.length >= 2 && norm.includes(qNorm)) {
        const b = (norm === qNorm ? 40 : (norm.startsWith(qNorm) ? 24 : 12)) * w;
        if (b > fullPhraseBonus) fullPhraseBonus = b;
      }
      prepared.push({ norm, tokens: tokenize(norm), weight: w });
    }
    if (prepared.length === 0) return 0;

    let total = fullPhraseBonus;
    for (let i = 0; i < primaryWords.length; i++) {
      const pw = primaryWords[i];
      let tokScore = scoreTokenAgainstFields(pw, prepared);
      if (tokScore === 0 && /[/_-]/.test(pw)) {
        const subs = pw.split(/[/_-]+/).filter(Boolean);
        let subSum = 0;
        let allOk = subs.length > 0;
        for (let s = 0; s < subs.length; s++) {
          const ss = scoreTokenAgainstFields(subs[s], prepared);
          if (ss === 0) { allOk = false; break; }
          subSum += ss;
        }
        if (allOk) tokScore = subSum / subs.length;
      }
      if (tokScore === 0) return 0;
      total += tokScore;
    }
    return total;
  }

  function matchText(queryRaw, text) {
    return scoreFields(queryRaw, [{ text, weight: 1 }]) > 0;
  }

  return {
    normalizeText,
    tokenize,
    damerauWithin,
    parseCaliperQuery,
    scoreDimensionMatch,
    scoreFields,
    matchText
  };
})();
