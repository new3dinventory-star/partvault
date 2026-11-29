// PartVault v4.3.7 — Offline Pure-JS QR Code Decoder (ISO/IEC 18004, V1–V10, ECC L/M/Q/H)
// Usato come fallback locale su iPhone/Safari e browser privi di BarcodeDetector nativo.
window.QRCodeDecoder = (() => {
  // GF(256) log/exp tables (primitive polynomial 0x11D)
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  }

  const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
  const gfInv = (a) => EXP[255 - LOG[a]];

  // Precompute all 32 valid 15-bit format info codewords (BCH(15,5) ^ 0x5412)
  const FORMAT_TABLE = [];
  {
    const eccOrder = [[1, 'L'], [0, 'M'], [3, 'Q'], [2, 'H']];
    for (const [eb, ecc] of eccOrder) {
      for (let mask = 0; mask < 8; mask++) {
        const d5 = (eb << 3) | mask;
        let d = d5 << 10;
        for (let i = 4; i >= 0; i--) {
          if (d & (1 << (i + 10))) d ^= 0x537 << i;
        }
        FORMAT_TABLE.push([((d5 << 10) | d) ^ 0x5412, ecc, mask]);
      }
    }
  }

  const TOTAL_CW = { 1: 26, 2: 44, 3: 70, 4: 100, 5: 134, 6: 172, 7: 196, 8: 242, 9: 292, 10: 346 };
  const ALIGN_COORDS = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };
  const RS_BLOCKS = {
    1:  { L: [7, 1, 19, 0, 0],  M: [10, 1, 16, 0, 0], Q: [13, 1, 13, 0, 0], H: [17, 1, 9, 0, 0] },
    2:  { L: [10, 1, 34, 0, 0], M: [16, 1, 28, 0, 0], Q: [22, 1, 22, 0, 0], H: [28, 1, 16, 0, 0] },
    3:  { L: [15, 1, 55, 0, 0], M: [26, 1, 44, 0, 0], Q: [18, 2, 17, 0, 0], H: [22, 2, 13, 0, 0] },
    4:  { L: [20, 1, 80, 0, 0], M: [18, 2, 32, 0, 0], Q: [26, 2, 24, 0, 0], H: [16, 4, 9, 0, 0] },
    5:  { L: [26, 1, 108, 0, 0], M: [24, 2, 43, 0, 0], Q: [18, 2, 15, 2, 16], H: [22, 2, 11, 2, 12] },
    6:  { L: [18, 2, 68, 0, 0], M: [16, 4, 27, 0, 0], Q: [24, 4, 19, 0, 0], H: [28, 4, 15, 0, 0] },
    7:  { L: [20, 2, 78, 0, 0], M: [18, 4, 31, 0, 0], Q: [18, 2, 14, 4, 15], H: [26, 4, 13, 1, 14] },
    8:  { L: [24, 2, 97, 0, 0], M: [22, 2, 38, 2, 39], Q: [22, 4, 18, 2, 19], H: [26, 4, 14, 2, 15] },
    9:  { L: [30, 2, 116, 0, 0], M: [22, 3, 36, 2, 37], Q: [20, 4, 16, 4, 17], H: [24, 4, 12, 4, 13] },
    10: { L: [18, 2, 68, 2, 69], M: [26, 4, 43, 1, 44], Q: [24, 6, 19, 2, 20], H: [28, 6, 15, 2, 16] }
  };
  const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

  function popcount16(v) {
    let c = 0;
    while (v) { v &= v - 1; c++; }
    return c;
  }

  function maskBit(m, r, c) {
    switch (m) {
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

  function rsDecode(codeword, ecCount) {
    const cw = codeword.slice();
    const n = cw.length;
    const synd = new Uint8Array(ecCount);
    let hasErr = false;

    for (let i = 0; i < ecCount; i++) {
      let val = 0;
      const a = EXP[i];
      for (let j = 0; j < n; j++) val = gfMul(val, a) ^ cw[j];
      synd[i] = val;
      if (val !== 0) hasErr = true;
    }
    if (!hasErr) return cw.slice(0, n - ecCount);

    let C = [1];
    let B = [1];
    let L = 0;
    let m = 1;
    let bVal = 1;

    for (let step = 0; step < ecCount; step++) {
      let d = synd[step];
      for (let i = 1; i <= L; i++) {
        if (i < C.length) d ^= gfMul(C[i], synd[step - i]);
      }
      if (d === 0) {
        m++;
      } else {
        const T = C.slice();
        const coef = gfMul(d, gfInv(bVal));
        const need = B.length + m;
        while (C.length < need) C.push(0);
        for (let i = 0; i < B.length; i++) C[i + m] ^= gfMul(coef, B[i]);
        if (2 * L <= step) {
          L = step + 1 - L;
          B = T;
          bVal = d;
          m = 1;
        } else {
          m++;
        }
      }
    }
    if (L > (ecCount >> 1)) return null;

    const errPos = [];
    for (let p = 0; p < n; p++) {
      const power = n - 1 - p;
      const xInv = EXP[(255 - (power % 255)) % 255];
      let val = 0;
      let xp = 1;
      for (let i = 0; i < C.length; i++) {
        val ^= gfMul(C[i], xp);
        xp = gfMul(xp, xInv);
      }
      if (val === 0) errPos.push(p);
    }
    if (errPos.length !== L) return null;

    const omega = new Uint8Array(ecCount);
    for (let i = 0; i < ecCount; i++) {
      for (let j = 0; j < C.length; j++) {
        if (i + j < ecCount) omega[i + j] ^= gfMul(synd[i], C[j]);
      }
    }

    for (let k = 0; k < errPos.length; k++) {
      const p = errPos[k];
      const power = n - 1 - p;
      const xK = EXP[power % 255];
      const xInv = EXP[(255 - (power % 255)) % 255];
      let num = 0;
      let xp = 1;
      for (let i = 0; i < ecCount; i++) {
        num ^= gfMul(omega[i], xp);
        xp = gfMul(xp, xInv);
      }
      let den = 0;
      xp = 1;
      const xInv2 = gfMul(xInv, xInv);
      for (let i = 1; i < C.length; i += 2) {
        den ^= gfMul(C[i], xp);
        xp = gfMul(xp, xInv2);
      }
      if (den === 0) return null;
      cw[p] ^= gfMul(xK, gfMul(num, gfInv(den)));
    }

    for (let i = 0; i < ecCount; i++) {
      let val = 0;
      const a = EXP[i];
      for (let j = 0; j < n; j++) val = gfMul(val, a) ^ cw[j];
      if (val !== 0) return null;
    }
    return cw.slice(0, n - ecCount);
  }

  function binarize(rgba, W, H, bias) {
    const gray = new Uint8Array(W * H);
    const sat = new Int32Array((W + 1) * (H + 1));
    const sw = W + 1;

    for (let y = 0; y < H; y++) {
      let rowSum = 0;
      const yOff = y * W;
      const sRow = (y + 1) * sw;
      const pRow = y * sw;
      for (let x = 0; x < W; x++) {
        const idx = (yOff + x) << 2;
        const g = (rgba[idx] * 77 + rgba[idx + 1] * 150 + rgba[idx + 2] * 29) >> 8;
        gray[yOff + x] = g;
        rowSum += g;
        sat[sRow + x + 1] = sat[pRow + x + 1] + rowSum;
      }
    }

    const bits = new Uint8Array(W * H);
    const rad = Math.max(8, Math.floor(Math.min(W, H) / 12));
    for (let y = 0; y < H; y++) {
      const y0 = y - rad > 0 ? y - rad : 0;
      const y1 = y + rad + 1 < H ? y + rad + 1 : H;
      const yOff = y * W;
      const r0 = y0 * sw;
      const r1 = y1 * sw;
      for (let x = 0; x < W; x++) {
        const x0 = x - rad > 0 ? x - rad : 0;
        const x1 = x + rad + 1 < W ? x + rad + 1 : W;
        const area = (y1 - y0) * (x1 - x0);
        const sum = sat[r1 + x1] - sat[r0 + x1] - sat[r1 + x0] + sat[r0 + x0];
        bits[yOff + x] = gray[yOff + x] * area < sum - bias * area ? 1 : 0;
      }
    }
    return bits;
  }

  function ratioOk(sc) {
    const tot = sc[0] + sc[1] + sc[2] + sc[3] + sc[4];
    if (tot < 7) return false;
    const u = tot / 7;
    const v = u * 0.56;
    return (
      Math.abs(sc[0] - u) < v &&
      Math.abs(sc[1] - u) < v &&
      Math.abs(sc[2] - 3 * u) < 3 * v &&
      Math.abs(sc[3] - u) < v &&
      Math.abs(sc[4] - u) < v
    );
  }

  function findFinderPatterns(bits, W, H) {
    const checkVert = (cx, sy, maxC, origTot) => {
      const c = [0, 0, 0, 0, 0];
      let i = sy;
      while (i >= 0 && bits[i * W + cx]) { c[2]++; i--; }
      if (i < 0) return -1;
      while (i >= 0 && !bits[i * W + cx] && c[1] <= maxC) { c[1]++; i--; }
      if (i < 0 || c[1] > maxC) return -1;
      while (i >= 0 && bits[i * W + cx] && c[0] <= maxC) { c[0]++; i--; }
      if (c[0] > maxC) return -1;
      i = sy + 1;
      while (i < H && bits[i * W + cx]) { c[2]++; i++; }
      if (i >= H) return -1;
      while (i < H && !bits[i * W + cx] && c[3] <= maxC) { c[3]++; i++; }
      if (i >= H || c[3] > maxC) return -1;
      while (i < H && bits[i * W + cx] && c[4] <= maxC) { c[4]++; i++; }
      if (c[4] > maxC) return -1;
      const tot = c[0] + c[1] + c[2] + c[3] + c[4];
      if (5 * Math.abs(tot - origTot) >= 2 * origTot) return -1;
      return ratioOk(c) ? i - c[4] - c[3] - c[2] / 2 : -1;
    };

    const checkHoriz = (sx, cy, maxC, origTot) => {
      const c = [0, 0, 0, 0, 0];
      const rowOff = cy * W;
      let j = sx;
      while (j >= 0 && bits[rowOff + j]) { c[2]++; j--; }
      if (j < 0) return -1;
      while (j >= 0 && !bits[rowOff + j] && c[1] <= maxC) { c[1]++; j--; }
      if (j < 0 || c[1] > maxC) return -1;
      while (j >= 0 && bits[rowOff + j] && c[0] <= maxC) { c[0]++; j--; }
      if (c[0] > maxC) return -1;
      j = sx + 1;
      while (j < W && bits[rowOff + j]) { c[2]++; j++; }
      if (j >= W) return -1;
      while (j < W && !bits[rowOff + j] && c[3] <= maxC) { c[3]++; j++; }
      if (j >= W || c[3] > maxC) return -1;
      while (j < W && bits[rowOff + j] && c[4] <= maxC) { c[4]++; j++; }
      if (c[4] > maxC) return -1;
      const tot = c[0] + c[1] + c[2] + c[3] + c[4];
      if (5 * Math.abs(tot - origTot) >= 2 * origTot) return -1;
      return ratioOk(c) ? j - c[4] - c[3] - c[2] / 2 : -1;
    };

    const centers = [];
    const sc = [0, 0, 0, 0, 0];
    for (let r = 2; r < H; r += 2) {
      sc[0] = sc[1] = sc[2] = sc[3] = sc[4] = 0;
      let st = 0;
      const rowOff = r * W;
      for (let c = 0; c < W; c++) {
        if (bits[rowOff + c]) {
          if ((st & 1) === 1) st++;
          sc[st]++;
        } else {
          if ((st & 1) === 0) {
            if (st === 4) {
              if (ratioOk(sc)) {
                const tot = sc[0] + sc[1] + sc[2] + sc[3] + sc[4];
                const cx = c - sc[4] - sc[3] - sc[2] / 2;
                const cxI = Math.floor(cx);
                if (cxI >= 0 && cxI < W) {
                  const cy = checkVert(cxI, r, sc[2], tot);
                  if (cy >= 0 && cy < H) {
                    const cx2 = checkHoriz(cxI, Math.floor(cy), sc[2], tot);
                    if (cx2 >= 0 && cx2 < W) {
                      const ms = tot / 7;
                      let merged = false;
                      for (let k = 0; k < centers.length; k++) {
                        const pt = centers[k];
                        if (
                          Math.abs(pt.x - cx2) <= ms * 1.5 &&
                          Math.abs(pt.y - cy) <= ms * 1.5 &&
                          Math.abs(pt.ms - ms) <= Math.max(1.5, ms * 0.45)
                        ) {
                          const cnt = pt.cnt + 1;
                          pt.x = (pt.x * pt.cnt + cx2) / cnt;
                          pt.y = (pt.y * pt.cnt + cy) / cnt;
                          pt.ms = (pt.ms * pt.cnt + ms) / cnt;
                          pt.cnt = cnt;
                          merged = true;
                          break;
                        }
                      }
                      if (!merged) centers.push({ x: cx2, y: cy, ms, cnt: 1 });
                    }
                  }
                }
              }
              sc[0] = sc[2]; sc[1] = sc[3]; sc[2] = sc[4]; sc[3] = 1; sc[4] = 0;
              st = 3;
            } else {
              st++;
              sc[st]++;
            }
          } else {
            sc[st]++;
          }
        }
      }
    }
    centers.sort((a, b) => b.cnt - a.cnt);
    return centers.slice(0, 8);
  }

  function computeHomography(src, dst) {
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = src[i];
      const [x, y] = dst[i];
      A.push([u, v, 1, 0, 0, 0, -x * u, -x * v]);
      b.push(x);
      A.push([0, 0, 0, u, v, 1, -y * u, -y * v]);
      b.push(y);
    }
    const n = 8;
    for (let col = 0; col < n; col++) {
      let maxRow = col;
      for (let row = col + 1; row < n; row++) {
        if (Math.abs(A[row][col]) > Math.abs(A[maxRow][col])) maxRow = row;
      }
      if (Math.abs(A[maxRow][col]) < 1e-9) return null;
      [A[col], A[maxRow]] = [A[maxRow], A[col]];
      [b[col], b[maxRow]] = [b[maxRow], b[col]];
      const piv = A[col][col];
      for (let j = col; j < n; j++) A[col][j] /= piv;
      b[col] /= piv;
      for (let row = 0; row < n; row++) {
        if (row === col) continue;
        const f = A[row][col];
        for (let j = col; j < n; j++) A[row][j] -= f * A[col][j];
        b[row] -= f * b[col];
      }
    }
    return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
  }

  function findAlignmentNear(bits, W, H, estX, estY, ms) {
    const rad = Math.max(6, Math.round(ms * 3.5));
    const x0 = Math.max(1, Math.round(estX - rad));
    const x1 = Math.min(W - 2, Math.round(estX + rad));
    const y0 = Math.max(1, Math.round(estY - rad));
    const y1 = Math.min(H - 2, Math.round(estY + rad));
    const step = Math.max(1, Math.floor(ms * 0.4));
    let best = null;
    let bestDist = Infinity;

    for (let y = y0; y <= y1; y += step) {
      const rowOff = y * W;
      const sc = [0, 0, 0];
      let st = 0;
      for (let x = x0; x <= x1; x++) {
        const dark = bits[rowOff + x] === 1;
        if (st === 0) {
          if (dark) sc[0]++;
          else if (sc[0] > 0) { st = 1; sc[1] = 1; }
        } else if (st === 1) {
          if (!dark) sc[1]++;
          else { st = 2; sc[2] = 1; }
        } else {
          if (dark) sc[2]++;
          else {
            const u = ms;
            const tol = u * 0.7;
            if (Math.abs(sc[0] - u) < tol && Math.abs(sc[1] - u) < tol && Math.abs(sc[2] - u) < tol) {
              const cx = x - sc[2] / 2;
              const d = Math.hypot(cx - estX, y - estY);
              if (d < bestDist) {
                const cxi = Math.round(cx);
                let up = 0, dn = 0;
                while (y - up >= 0 && bits[(y - up) * W + cxi]) up++;
                while (y + dn < H && bits[(y + dn) * W + cxi]) dn++;
                const vLen = up + dn - 1;
                if (Math.abs(vLen - u) < tol * 1.2) {
                  bestDist = d;
                  best = { x: cx, y: y + (dn - up) / 2 };
                }
              }
            }
            sc[0] = sc[2]; sc[1] = 1; sc[2] = 0;
            st = 1;
          }
        }
      }
    }
    return best;
  }

  function decodeMatrix(grid, dim) {
    const ver = (dim - 17) >> 2;
    if (!TOTAL_CW[ver]) return null;

    let f1 = 0;
    for (let i = 0; i <= 5; i++) f1 = (f1 << 1) | grid[8 * dim + i];
    f1 = (f1 << 1) | grid[8 * dim + 7];
    f1 = (f1 << 1) | grid[8 * dim + 8];
    f1 = (f1 << 1) | grid[7 * dim + 8];
    for (let i = 5; i >= 0; i--) f1 = (f1 << 1) | grid[i * dim + 8];

    let f2 = 0;
    for (let i = 0; i < 7; i++) f2 = (f2 << 1) | grid[(dim - 1 - i) * dim + 8];
    for (let i = 0; i < 8; i++) f2 = (f2 << 1) | grid[8 * dim + (dim - 8 + i)];

    let bestEcc = null;
    let bestMask = 0;
    let bestDist = 99;
    for (let i = 0; i < FORMAT_TABLE.length; i++) {
      const [code, ecc, msk] = FORMAT_TABLE[i];
      const d1 = popcount16(f1 ^ code);
      const d2 = popcount16(f2 ^ code);
      const d = d1 < d2 ? d1 : d2;
      if (d < bestDist) {
        bestDist = d;
        bestEcc = ecc;
        bestMask = msk;
      }
    }
    if (bestDist > 3 || !bestEcc) return null;

    const func = new Uint8Array(dim * dim);
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) func[r * dim + c] = 1;
    }
    for (let r = 0; r < 9; r++) {
      for (let c = dim - 8; c < dim; c++) func[r * dim + c] = 1;
    }
    for (let r = dim - 8; r < dim; r++) {
      for (let c = 0; c < 9; c++) func[r * dim + c] = 1;
    }
    for (let i = 0; i < dim; i++) {
      func[6 * dim + i] = 1;
      func[i * dim + 6] = 1;
    }
    const al = ALIGN_COORDS[ver] || [];
    for (let i = 0; i < al.length; i++) {
      for (let j = 0; j < al.length; j++) {
        const r0 = al[i], c0 = al[j];
        if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === dim - 7) || (r0 === dim - 7 && c0 === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) func[(r0 + dr) * dim + (c0 + dc)] = 1;
        }
      }
    }
    if (ver >= 7) {
      for (let r = 0; r < 6; r++) {
        for (let c = dim - 11; c < dim - 8; c++) func[r * dim + c] = 1;
      }
      for (let r = dim - 11; r < dim - 8; r++) {
        for (let c = 0; c < 6; c++) func[r * dim + c] = 1;
      }
    }

    const totalCw = TOTAL_CW[ver];
    const cws = new Uint8Array(totalCw);
    let cwIdx = 0;
    let curByte = 0;
    let bitCnt = 0;

    for (let right = dim - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = ((right + 1) & 2) === 0;
      for (let vert = 0; vert < dim; vert++) {
        const r = upward ? dim - 1 - vert : vert;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (func[r * dim + c]) continue;
          const b = grid[r * dim + c] ^ (maskBit(bestMask, r, c) ? 1 : 0);
          curByte = (curByte << 1) | b;
          bitCnt++;
          if (bitCnt === 8) {
            if (cwIdx < totalCw) cws[cwIdx++] = curByte;
            curByte = 0;
            bitCnt = 0;
          }
        }
      }
    }
    if (cwIdx < totalCw) return null;

    const spec = RS_BLOCKS[ver][bestEcc];
    if (!spec) return null;
    const [ecPer, c1, d1, c2, d2] = spec;
    const blockLens = [];
    for (let i = 0; i < c1; i++) blockLens.push(d1);
    for (let i = 0; i < c2; i++) blockLens.push(d2);

    const blocks = blockLens.map(() => []);
    let ptr = 0;
    const maxD = Math.max(d1, d2);
    for (let i = 0; i < maxD; i++) {
      for (let bi = 0; bi < blockLens.length; bi++) {
        if (i < blockLens[bi]) blocks[bi].push(cws[ptr++]);
      }
    }
    for (let i = 0; i < ecPer; i++) {
      for (let bi = 0; bi < blockLens.length; bi++) {
        blocks[bi].push(cws[ptr++]);
      }
    }

    const dataBytes = [];
    for (let bi = 0; bi < blocks.length; bi++) {
      const dec = rsDecode(blocks[bi], ecPer);
      if (!dec) return null;
      for (let k = 0; k < dec.length; k++) dataBytes.push(dec[k]);
    }

    const totalBits = dataBytes.length * 8;
    let bPos = 0;
    const readBits = (len) => {
      if (bPos + len > totalBits) return -1;
      let v = 0;
      for (let i = 0; i < len; i++) {
        v = (v << 1) | ((dataBytes[bPos >> 3] >> (7 - (bPos & 7))) & 1);
        bPos++;
      }
      return v;
    };

    const outBytes = [];
    const pushAscii = (str) => {
      for (let i = 0; i < str.length; i++) outBytes.push(str.charCodeAt(i));
    };

    while (bPos + 4 <= totalBits) {
      const mode = readBits(4);
      if (mode <= 0) break;
      if (mode === 7) {
        const first = readBits(8);
        if (first < 0) break;
        if ((first & 0x80) !== 0) {
          if ((first & 0xc0) === 0x80) readBits(8);
          else readBits(16);
        }
      } else if (mode === 4) {
        const cnt = readBits(ver <= 9 ? 8 : 16);
        if (cnt < 0) return null;
        for (let i = 0; i < cnt; i++) {
          const b = readBits(8);
          if (b < 0) return null;
          outBytes.push(b);
        }
      } else if (mode === 2) {
        let cnt = readBits(ver <= 9 ? 9 : 11);
        if (cnt < 0) return null;
        while (cnt >= 2) {
          const v = readBits(11);
          if (v < 0) return null;
          pushAscii(ALNUM[Math.floor(v / 45)] + ALNUM[v % 45]);
          cnt -= 2;
        }
        if (cnt === 1) {
          const v = readBits(6);
          if (v < 0) return null;
          pushAscii(ALNUM[v]);
        }
      } else if (mode === 1) {
        let cnt = readBits(ver <= 9 ? 10 : 12);
        if (cnt < 0) return null;
        while (cnt >= 3) {
          const v = readBits(10);
          if (v < 0 || v > 999) return null;
          pushAscii(String(v).padStart(3, '0'));
          cnt -= 3;
        }
        if (cnt === 2) {
          const v = readBits(7);
          if (v < 0 || v > 99) return null;
          pushAscii(String(v).padStart(2, '0'));
        } else if (cnt === 1) {
          const v = readBits(4);
          if (v < 0 || v > 9) return null;
          pushAscii(String(v));
        }
      } else {
        break;
      }
    }

    if (outBytes.length === 0) return null;
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(outBytes));
    } catch {
      return String.fromCharCode(...outBytes);
    }
  }

  function tryTriple(bits, W, H, p0, p1, p2) {
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const d01 = dist(p0, p1);
    const d12 = dist(p1, p2);
    const d02 = dist(p0, p2);
    let tl, a, b, leg1, leg2, hyp;
    if (d12 >= d01 && d12 >= d02) { tl = p0; a = p1; b = p2; leg1 = d01; leg2 = d02; hyp = d12; }
    else if (d02 >= d01 && d02 >= d12) { tl = p1; a = p0; b = p2; leg1 = d01; leg2 = d12; hyp = d02; }
    else { tl = p2; a = p0; b = p1; leg1 = d02; leg2 = d12; hyp = d01; }

    if (leg1 < 18 || leg2 < 18) return null;
    if (Math.abs(leg1 - leg2) / Math.max(leg1, leg2) > 0.35) return null;
    const expectedHyp = Math.hypot(leg1, leg2);
    if (Math.abs(hyp - expectedHyp) / expectedHyp > 0.30) return null;

    const cross = (a.x - tl.x) * (b.y - tl.y) - (a.y - tl.y) * (b.x - tl.x);
    const tr = cross > 0 ? a : b;
    const bl = cross > 0 ? b : a;
    const ms = (tl.ms + tr.ms + bl.ms) / 3;
    const dimRaw = Math.round((leg1 + leg2) / (2 * ms)) + 7;
    const baseDim = Math.max(21, Math.min(57, 4 * Math.round((dimRaw - 17) / 4) + 17));
    const dimCandidates = [baseDim];
    if (baseDim - 4 >= 21) dimCandidates.push(baseDim - 4);
    if (baseDim + 4 <= 57) dimCandidates.push(baseDim + 4);

    for (let di = 0; di < dimCandidates.length; di++) {
      const dim = dimCandidates[di];
      const span = dim - 7;
      const grid = new Uint8Array(dim * dim);

      let Hmat = null;
      if (dim >= 25) {
        const scaleAl = (dim - 10) / span;
        const estAlX = tl.x + (tr.x - tl.x + bl.x - tl.x) * scaleAl;
        const estAlY = tl.y + (tr.y - tl.y + bl.y - tl.y) * scaleAl;
        const alPt = findAlignmentNear(bits, W, H, estAlX, estAlY, ms);
        if (alPt) {
          Hmat = computeHomography(
            [[3.5, 3.5], [dim - 3.5, 3.5], [3.5, dim - 3.5], [dim - 6.5, dim - 6.5]],
            [[tl.x, tl.y], [tr.x, tr.y], [bl.x, bl.y], [alPt.x, alPt.y]]
          );
        }
      }

      if (Hmat) {
        const [h0, h1, h2, h3, h4, h5, h6, h7] = Hmat;
        for (let r = 0; r < dim; r++) {
          const v = r + 0.5;
          for (let c = 0; c < dim; c++) {
            const u = c + 0.5;
            const denom = h6 * u + h7 * v + 1;
            const ix = Math.round((h0 * u + h1 * v + h2) / denom);
            const iy = Math.round((h3 * u + h4 * v + h5) / denom);
            if (ix >= 0 && ix < W && iy >= 0 && iy < H) grid[r * dim + c] = bits[iy * W + ix];
          }
        }
        const res = decodeMatrix(grid, dim);
        if (res) return res;
      }

      for (let r = 0; r < dim; r++) {
        const v = (r + 0.5 - 3.5) / span;
        for (let c = 0; c < dim; c++) {
          const u = (c + 0.5 - 3.5) / span;
          const ix = Math.round(tl.x + u * (tr.x - tl.x) + v * (bl.x - tl.x));
          const iy = Math.round(tl.y + u * (tr.y - tl.y) + v * (bl.y - tl.y));
          if (ix >= 0 && ix < W && iy >= 0 && iy < H) grid[r * dim + c] = bits[iy * W + ix];
        }
      }
      const resAff = decodeMatrix(grid, dim);
      if (resAff) return resAff;
    }
    return null;
  }

  function decode(rgba, W, H) {
    if (!rgba || W < 40 || H < 40) return null;
    const biases = [6, 1];
    for (let bi = 0; bi < biases.length; bi++) {
      const bits = binarize(rgba, W, H, biases[bi]);
      const pts = findFinderPatterns(bits, W, H);
      if (pts.length < 3) continue;
      const limit = Math.min(pts.length, 6);
      for (let i = 0; i < limit - 2; i++) {
        for (let j = i + 1; j < limit - 1; j++) {
          for (let k = j + 1; k < limit; k++) {
            const out = tryTriple(bits, W, H, pts[i], pts[j], pts[k]);
            if (out) return out;
          }
        }
      }
    }
    return null;
  }

  return { decode };
})();
