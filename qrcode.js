// PartVault v3.1 — Zero-Dependency Offline QR Code SVG Generator (ISO/IEC 18004, ECC Level M)
// Supporta stringhe UTF-8 fino a ~106 byte (Versioni 1–6), ideale per codici magazzino PAN-MON-001.

const QRCodeGen = (() => {
  // GF(256) log/exp tables with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1];
      rem[ecCount - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  // Version table for ECC Level M (Versions 1..10)
  // { ver, size, totalData, ecPerBlock, blocks: [dataLen1, dataLen2...], align: [] }
  const VERSIONS_M = [
    { ver: 1, size: 21, totalData: 16, ecPerBlock: 10, blocks: [16], align: [] },
    { ver: 2, size: 25, totalData: 28, ecPerBlock: 16, blocks: [28], align: [6, 18] },
    { ver: 3, size: 29, totalData: 44, ecPerBlock: 26, blocks: [44], align: [6, 22] },
    { ver: 4, size: 33, totalData: 64, ecPerBlock: 18, blocks: [32, 32], align: [6, 26] },
    { ver: 5, size: 37, totalData: 86, ecPerBlock: 24, blocks: [43, 43], align: [6, 30] },
    { ver: 6, size: 41, totalData: 108, ecPerBlock: 16, blocks: [27, 27, 27, 27], align: [6, 34] },
    // Dalla 11: i link della vetrina senza link corto superano i 106 caratteri
    { ver: 7, size: 45, totalData: 124, ecPerBlock: 18, blocks: [31, 31, 31, 31], align: [6, 22, 38] },
    { ver: 8, size: 49, totalData: 154, ecPerBlock: 22, blocks: [38, 38, 39, 39], align: [6, 24, 42] },
    { ver: 9, size: 53, totalData: 182, ecPerBlock: 22, blocks: [36, 36, 36, 37, 37], align: [6, 26, 46] },
    { ver: 10, size: 57, totalData: 216, ecPerBlock: 26, blocks: [43, 43, 43, 43, 44], align: [6, 28, 50] }
  ];
  const MASSIMO = 213; // caratteri che stanno nella versione 10

  // Format information bits for ECC Level M (00) and masks 0..7 (precomputed BCH + XOR 0x5412)
  const FORMAT_BITS_M = [
    0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0
  ];

  function buildDataCodewords(bytes, vInfo) {
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Byte mode indicator (0100) + length: 8 bit fino alla versione 9, 16 dalla 10
    pushBits(0b0100, 4);
    pushBits(bytes.length, vInfo.ver < 10 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const maxBits = vInfo.totalData * 8;
    // Terminator (up to 4 zeros)
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      codewords.push(b);
    }
    const padBytes = [0xec, 0x11];
    let pIdx = 0;
    while (codewords.length < vInfo.totalData) {
      codewords.push(padBytes[pIdx++ & 1]);
    }

    // Split into RS blocks & interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const bLen of vInfo.blocks) {
      const slice = codewords.slice(offset, offset + bLen);
      offset += bLen;
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, vInfo.ecPerBlock));
    }

    const out = [];
    const maxD = Math.max(...vInfo.blocks);
    for (let i = 0; i < maxD; i++) {
      for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
    }
    for (let i = 0; i < vInfo.ecPerBlock; i++) {
      for (const ec of ecBlocks) out.push(ec[i]);
    }
    return out;
  }

  function createMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size)); // 0=empty, 1=white, 2=black
  }

  function drawFinder(m, isFunc, r0, c0) {
    const size = m.length;
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        m[r][c] = dark ? 2 : 1;
        isFunc[r][c] = 1;
      }
    }
  }

  function drawAlignment(m, isFunc, r0, c0) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        m[r0 + dr][c0 + dc] = dark ? 2 : 1;
        isFunc[r0 + dr][c0 + dc] = 1;
      }
    }
  }

  function applyFormat(m, maskIdx) {
    const size = m.length;
    const fmt = FORMAT_BITS_M[maskIdx];
    const bit = (i) => ((fmt >>> i) & 1) ? 2 : 1;

    // Top-left around finder
    for (let i = 0; i <= 5; i++) m[8][i] = bit(14 - i);
    m[8][7] = bit(8);
    m[8][8] = bit(7);
    m[7][8] = bit(6);
    for (let i = 0; i <= 5; i++) m[5 - i][8] = bit(5 - i);

    // Bottom-left & top-right copies
    for (let i = 0; i <= 6; i++) m[size - 1 - i][8] = bit(14 - i);
    for (let i = 0; i <= 7; i++) m[8][size - 8 + i] = bit(7 - i);
  }

  function maskBit(maskIdx, r, c) {
    switch (maskIdx) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function penaltyScore(m) {
    const size = m.length;
    let score = 0;
    // Runs in rows & cols
    for (let r = 0; r < size; r++) {
      let runC = 1, runV = m[r][0];
      for (let c = 1; c < size; c++) {
        if (m[r][c] === runV) {
          runC++;
          if (runC === 5) score += 3;
          else if (runC > 5) score += 1;
        } else {
          runV = m[r][c];
          runC = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let runC = 1, runV = m[0][c];
      for (let r = 1; r < size; r++) {
        if (m[r][c] === runV) {
          runC++;
          if (runC === 5) score += 3;
          else if (runC > 5) score += 1;
        } else {
          runV = m[r][c];
          runC = 1;
        }
      }
    }
    // 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) if (m[r][c] === 2) darkCount++;
    }
    const pct = (darkCount * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function encodeMatrix(text) {
    const bytes = new TextEncoder().encode(String(text || '')).slice(0, MASSIMO);
    const vInfo = VERSIONS_M.find((v) => bytes.length + (v.ver < 10 ? 2 : 3) <= v.totalData) || VERSIONS_M[VERSIONS_M.length - 1];
    const size = vInfo.size;
    const stream = buildDataCodewords(bytes, vInfo);

    const base = createMatrix(size);
    const isFunc = createMatrix(size);

    drawFinder(base, isFunc, 0, 0);
    drawFinder(base, isFunc, 0, size - 7);
    drawFinder(base, isFunc, size - 7, 0);

    // Alignment patterns
    const al = vInfo.align;
    for (let i = 0; i < al.length; i++) {
      for (let j = 0; j < al.length; j++) {
        const r = al[i], c = al[j];
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
        drawAlignment(base, isFunc, r, c);
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      const dark = i % 2 === 0 ? 2 : 1;
      base[6][i] = dark; isFunc[6][i] = 1;
      base[i][6] = dark; isFunc[i][6] = 1;
    }

    // Dark module & reserve format info areas
    base[size - 8][8] = 2; isFunc[size - 8][8] = 1;
    for (let i = 0; i <= 8; i++) { isFunc[8][i] = 1; isFunc[i][8] = 1; }
    for (let i = 0; i < 8; i++) { isFunc[8][size - 1 - i] = 1; isFunc[size - 1 - i][8] = 1; }

    // Dalla versione 7 il numero di versione si scrive due volte, accanto ai mirini
    if (vInfo.ver >= 7) {
      let resto = vInfo.ver;
      for (let i = 0; i < 12; i++) resto = (resto << 1) ^ ((resto >>> 11) * 0x1f25);
      const cifre = (vInfo.ver << 12) | resto;
      for (let i = 0; i < 18; i++) {
        const v = ((cifre >>> i) & 1) ? 2 : 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        base[a][b] = v; isFunc[a][b] = 1;
        base[b][a] = v; isFunc[b][a] = 1;
      }
    }

    // Place data bits in zig-zag
    let bitIdx = 0;
    const totalBits = stream.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (isFunc[r][c]) continue;
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((stream[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          base[r][c] = dark ? 2 : 1;
        }
      }
    }

    // Choose best mask (0..7)
    let bestMask = 0;
    let bestScore = Infinity;
    let bestMat = null;

    for (let mask = 0; mask < 8; mask++) {
      const cand = base.map((row) => new Int8Array(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && maskBit(mask, r, c)) {
            cand[r][c] = cand[r][c] === 2 ? 1 : 2;
          }
        }
      }
      applyFormat(cand, mask);
      const sc = penaltyScore(cand);
      if (sc < bestScore) {
        bestScore = sc;
        bestMask = mask;
        bestMat = cand;
      }
    }
    return bestMat;
  }

  function createSvgElement(text, pixelSize = 112) {
    const mat = encodeMatrix(text);
    const size = mat.length;
    const quiet = 4;
    const full = size + quiet * 2;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${full} ${full}`);
    svg.setAttribute('width', String(pixelSize));
    svg.setAttribute('height', String(pixelSize));
    svg.setAttribute('shape-rendering', 'crispEdges');

    const bg = document.createElementNS(svgNS, 'rect');
    bg.setAttribute('width', String(full));
    bg.setAttribute('height', String(full));
    bg.setAttribute('fill', '#ffffff');
    svg.appendChild(bg);

    let d = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (mat[r][c] === 2) {
          d += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', '#0b0d10');
    svg.appendChild(path);
    return svg;
  }

  return {
    encodeMatrix,
    MASSIMO,
    createSvgElement
  };
})();
