// PartVault v5.2 — Offline WebGL 3D Studio Viewer (.STL, .3MF & .GCODE)
// Fix v3.1: vero wireframe a 3 spigoli per triangolo, viste camera preset (Iso/Fronte/Lato/Alto),
// selettore materiale/colore (Acciaio/Rame/Grafite) e doppio clic per reset vista.

const Viewer3D = (() => {
  let canvas = null;
  let gl = null;
  let program = null;
  let locs = null;
  let posBuffer = null;
  let normBuffer = null;
  let wireBuffer = null;
  let gridBuffer = null;
  let gridVertexCount = 0;
  let plateBorderBuffer = null;
  let plateBorderVertexCount = 0;
  let shadowBuffer = null;
  let axisBuffer = null;
  let currentScale = 1;
  let currentFloorY = -0.84;
  let currentPlate = null; // { x, y, z, name } in mm
  let currentPlateFits = true;
  let vertexCount = 0;
  let wireVertexCount = 0;
  let renderKind = 'mesh'; // 'mesh' | 'gcode'
  let rafId = null;
  let lastFrameTs = 0;

  let yaw = 0.68;
  let pitch = 0.45;
  let distance = 2.6;
  let targetYaw = 0.68;
  let targetPitch = 0.45;
  let targetDistance = 2.6;
  let velYaw = 0;
  let velPitch = 0;
  let autoRotate = true;

  function shortestAngleTarget(current, desired) {
    const twoPi = Math.PI * 2;
    let diff = ((desired - current) % twoPi + Math.PI * 3) % twoPi - Math.PI;
    return current + diff;
  }
  let wireframe = false;
  let overhangMode = false;
  let overhangAngleDeg = 45;
  let showGrid = true;
  let bgMode = 'studio-dark';
  let onAutoRotateChangeCb = null;
  let resizeObserver = null;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let currentDims = null;
  let currentMeshStats = null;

  const MATERIALS = {
    cobalt:   { color: [0.20, 0.76, 0.71], spec: 0.36, shininess: 34.0 },
    copper:   { color: [0.96, 0.78, 0.26], spec: 0.62, shininess: 56.0 },
    graphite: { color: [0.56, 0.61, 0.68], spec: 0.16, shininess: 14.0 }
  };
  let activeMaterial = 'cobalt';

  function parseSTL(buffer) {
    const view = new DataView(buffer);
    const byteLen = buffer.byteLength;

    if (byteLen >= 84) {
      const triCount = view.getUint32(80, true);
      if (triCount > 0 && 84 + triCount * 50 === byteLen) {
        const pos = new Float32Array(triCount * 9);
        let offset = 84;
        let ptr = 0;
        for (let i = 0; i < triCount; i++) {
          offset += 12;
          for (let v = 0; v < 3; v++) {
            pos[ptr++] = view.getFloat32(offset, true);
            pos[ptr++] = view.getFloat32(offset + 4, true);
            pos[ptr++] = view.getFloat32(offset + 8, true);
            offset += 12;
          }
          offset += 2;
        }
        return pos;
      }
    }

    const text = new TextDecoder('utf-8').decode(buffer);
    const out = [];
    const rx = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/gi;
    let m;
    while ((m = rx.exec(text)) !== null) {
      out.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
    }
    if (out.length < 9) throw new Error('File STL vuoto o formato non riconosciuto.');
    return new Float32Array(out);
  }

  function normalizeAndComputeNormals(rawPos) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = 0; i < rawPos.length; i += 3) {
      const x = rawPos[i], y = rawPos[i + 1], z = rawPos[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    const sizeX = maxX - minX;
    const sizeY = maxY - minY;
    const sizeZ = maxZ - minZ;
    const maxDim = Math.max(sizeX, sizeY, sizeZ, 0.0001);
    const scale = 1.65 / maxDim;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    const pos = new Float32Array(rawPos.length);
    const norm = new Float32Array(rawPos.length);
    const triTotal = Math.floor(rawPos.length / 9);
    // Cap wireframe density to 85k triangles (~510k line vertices) for smooth 60fps
    const wireStride = Math.max(1, Math.ceil(triTotal / 85000));
    const wireCap = Math.ceil(triTotal / wireStride) * 18;
    const wire = new Float32Array(wireCap);
    let wp = 0;
    let signedVolMm3 = 0;
    let surfAreaMm2 = 0;

    for (let t = 0; t < triTotal; t++) {
      const i = t * 9;
      const r0x = rawPos[i] - cx, r0y = rawPos[i + 1] - cy, r0z = rawPos[i + 2] - cz;
      const r1x = rawPos[i + 3] - cx, r1y = rawPos[i + 4] - cy, r1z = rawPos[i + 5] - cz;
      const r2x = rawPos[i + 6] - cx, r2y = rawPos[i + 7] - cy, r2z = rawPos[i + 8] - cz;
      signedVolMm3 += (
        r0x * (r1y * r2z - r1z * r2y) +
        r0y * (r1z * r2x - r1x * r2z) +
        r0z * (r1x * r2y - r1y * r2x)
      ) / 6.0;
      const e1x = r1x - r0x, e1y = r1y - r0y, e1z = r1z - r0z;
      const e2x = r2x - r0x, e2y = r2y - r0y, e2z = r2z - r0z;
      surfAreaMm2 += 0.5 * Math.hypot(
        e1y * e2z - e1z * e2y,
        e1z * e2x - e1x * e2z,
        e1x * e2y - e1y * e2x
      );
      const ax = (rawPos[i] - cx) * scale;
      const ay = (rawPos[i + 2] - cz) * scale;
      const az = -(rawPos[i + 1] - cy) * scale;

      const bx = (rawPos[i + 3] - cx) * scale;
      const by = (rawPos[i + 5] - cz) * scale;
      const bz = -(rawPos[i + 4] - cy) * scale;

      const cx2 = (rawPos[i + 6] - cx) * scale;
      const cy2 = (rawPos[i + 8] - cz) * scale;
      const cz2 = -(rawPos[i + 7] - cy) * scale;

      pos[i] = ax; pos[i + 1] = ay; pos[i + 2] = az;
      pos[i + 3] = bx; pos[i + 4] = by; pos[i + 5] = bz;
      pos[i + 6] = cx2; pos[i + 7] = cy2; pos[i + 8] = cz2;

      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx2 - ax, vy = cy2 - ay, vz = cz2 - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;

      norm[i] = nx; norm[i + 1] = ny; norm[i + 2] = nz;
      norm[i + 3] = nx; norm[i + 4] = ny; norm[i + 5] = nz;
      norm[i + 6] = nx; norm[i + 7] = ny; norm[i + 8] = nz;

      if (t % wireStride === 0 && wp + 18 <= wire.length) {
        // 3 true triangle edges: A-B, B-C, C-A
        wire[wp++] = ax; wire[wp++] = ay; wire[wp++] = az;
        wire[wp++] = bx; wire[wp++] = by; wire[wp++] = bz;
        wire[wp++] = bx; wire[wp++] = by; wire[wp++] = bz;
        wire[wp++] = cx2; wire[wp++] = cy2; wire[wp++] = cz2;
        wire[wp++] = cx2; wire[wp++] = cy2; wire[wp++] = cz2;
        wire[wp++] = ax; wire[wp++] = ay; wire[wp++] = az;
      }
    }

    const minYNorm = -(sizeZ * 0.5) * scale;
    return {
      positions: pos,
      normals: norm,
      wireframePositions: wire.subarray(0, wp),
      floorY: minYNorm - 0.02,
      scale,
      volumeCm3: Math.round((Math.abs(signedVolMm3) / 1000) * 100) / 100,
      surfaceCm2: Math.round((surfAreaMm2 / 100) * 100) / 100,
      dimensions: {
        x: Math.round(sizeX * 10) / 10,
        y: Math.round(sizeY * 10) / 10,
        z: Math.round(sizeZ * 10) / 10
      },
      triangles: triTotal
    };
  }

  function normalizeLineSegments(rawLines) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < rawLines.length; i += 3) {
      const x = rawLines[i], y = rawLines[i + 1], z = rawLines[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const sizeX = maxX - minX;
    const sizeY = maxY - minY;
    const sizeZ = maxZ - minZ;
    const maxDim = Math.max(sizeX, sizeY, sizeZ, 0.0001);
    const scale = 1.65 / maxDim;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    const out = new Float32Array(rawLines.length);
    for (let i = 0; i < rawLines.length; i += 3) {
      out[i] = (rawLines[i] - cx) * scale;
      out[i + 1] = (rawLines[i + 2] - cz) * scale;
      out[i + 2] = -(rawLines[i + 1] - cy) * scale;
    }
    const minYNorm = -(sizeZ * 0.5) * scale;
    return {
      linePositions: out,
      floorY: minYNorm - 0.02,
      scale,
      dimensions: {
        x: Math.round(sizeX * 10) / 10,
        y: Math.round(sizeY * 10) / 10,
        z: Math.round(sizeZ * 10) / 10
      },
      segments: Math.floor(rawLines.length / 6)
    };
  }

  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }

  function mat4LookAt(eye, center, up) {
    let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1
    ]);
  }

  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const msg = gl.getShaderInfoLog(sh) || 'Errore shader WebGL.';
      gl.deleteShader(sh);
      throw new Error(msg);
    }
    return sh;
  }

  function cleanupWebGLResources() {
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch { /* ignore */ }
      resizeObserver = null;
    }
    if (!gl) return;
    try {
      if (posBuffer) { gl.deleteBuffer(posBuffer); posBuffer = null; }
      if (normBuffer) { gl.deleteBuffer(normBuffer); normBuffer = null; }
      if (wireBuffer) { gl.deleteBuffer(wireBuffer); wireBuffer = null; }
      if (gridBuffer) { gl.deleteBuffer(gridBuffer); gridBuffer = null; }
      if (plateBorderBuffer) { gl.deleteBuffer(plateBorderBuffer); plateBorderBuffer = null; }
      if (shadowBuffer) { gl.deleteBuffer(shadowBuffer); shadowBuffer = null; }
      if (axisBuffer) { gl.deleteBuffer(axisBuffer); axisBuffer = null; }
      if (program) { gl.deleteProgram(program); program = null; }
    } catch { /* ignore */ }
  }

  function initWebGL(canvasEl) {
    cleanupWebGLResources();
    canvas = canvasEl;
    canvas.style.touchAction = 'none';
    const ctxOpts = { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true };
    gl = canvas.getContext('webgl', ctxOpts) || canvas.getContext('experimental-webgl', ctxOpts);
    if (!gl) throw new Error('WebGL non disponibile su questo dispositivo.');

    if (!canvas._pvCtxBound) {
      canvas._pvCtxBound = true;
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        stop();
        gl = null;
      }, false);
    }

    const vs = compileShader(gl.VERTEX_SHADER, `
      attribute vec3 aPos;
      attribute vec3 aNorm;
      uniform mat4 uMVP;
      varying vec3 vNorm;
      varying vec3 vWorldPos;
      void main() {
        vNorm = aNorm;
        vWorldPos = aPos;
        gl_Position = uMVP * vec4(aPos, 1.0);
      }
    `);

    const fs = compileShader(gl.FRAGMENT_SHADER, `
      precision mediump float;
      varying vec3 vNorm;
      varying vec3 vWorldPos;
      uniform vec3 uBaseColor;
      uniform vec3 uCamPos;
      uniform float uFlatMode;
      uniform float uAlpha;
      uniform float uSpecStrength;
      uniform float uShininess;
      uniform float uOverhangMode;
      uniform float uOverhangSin;
      uniform float uFloorY;
      void main() {
        if (uFlatMode > 1.5) {
          // Soft radial contact shadow on build plate
          float r = length(vWorldPos.xz) / 1.15;
          float falloff = smoothstep(1.0, 0.0, r);
          float a = falloff * falloff * uAlpha;
          gl_FragColor = vec4(uBaseColor, a);
          return;
        }
        if (uFlatMode > 0.5) {
          gl_FragColor = vec4(uBaseColor, uAlpha);
          return;
        }
        vec3 n = normalize(gl_FrontFacing ? vNorm : -vNorm);
        vec3 v = normalize(uCamPos - vWorldPos);
        vec3 l1 = normalize(vec3(0.62, 0.88, 0.58));
        vec3 l2 = normalize(vec3(-0.72, 0.35, -0.52));
        float d1 = max(dot(n, l1), 0.0);
        float d2 = max(dot(n, l2), 0.0);
        float hemi = 0.5 + 0.5 * n.y;
        vec3 h1 = normalize(l1 + v);
        float spec1 = pow(max(dot(n, h1), 0.0), uShininess) * uSpecStrength;
        float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.14;
        vec3 col = uBaseColor * (0.26 + 0.60 * d1 + 0.24 * hemi)
          + vec3(0.95, 0.80, 0.55) * (0.14 * d2)
          + vec3(1.0, 1.0, 1.0) * spec1
          + mix(uBaseColor, vec3(1.0), 0.45) * rim;
        if (uOverhangMode > 0.5 && vWorldPos.y > uFloorY + 0.032) {
          float down = -n.y;
          if (down > uOverhangSin) {
            float severity = clamp((down - uOverhangSin) / max(0.05, 1.0 - uOverhangSin), 0.0, 1.0);
            vec3 warnCol = mix(vec3(0.98, 0.54, 0.12), vec3(0.95, 0.15, 0.22), severity);
            col = mix(col, warnCol * (0.45 + 0.55 * d1 + 0.14 * hemi), 0.86);
          }
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `);

    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const msg = gl.getProgramInfoLog(program) || 'Errore link programma WebGL.';
      gl.deleteProgram(program);
      program = null;
      throw new Error(msg);
    }
    gl.useProgram(program);

    locs = {
      uMVP: gl.getUniformLocation(program, 'uMVP'),
      uBaseColor: gl.getUniformLocation(program, 'uBaseColor'),
      uCamPos: gl.getUniformLocation(program, 'uCamPos'),
      uFlatMode: gl.getUniformLocation(program, 'uFlatMode'),
      uAlpha: gl.getUniformLocation(program, 'uAlpha'),
      uSpecStrength: gl.getUniformLocation(program, 'uSpecStrength'),
      uShininess: gl.getUniformLocation(program, 'uShininess'),
      uOverhangMode: gl.getUniformLocation(program, 'uOverhangMode'),
      uOverhangSin: gl.getUniformLocation(program, 'uOverhangSin'),
      uFloorY: gl.getUniformLocation(program, 'uFloorY'),
      aPos: gl.getAttribLocation(program, 'aPos'),
      aNorm: gl.getAttribLocation(program, 'aNorm')
    };

    posBuffer = gl.createBuffer();
    normBuffer = gl.createBuffer();
    wireBuffer = gl.createBuffer();
    gridBuffer = gl.createBuffer();
    plateBorderBuffer = gl.createBuffer();
    shadowBuffer = gl.createBuffer();
    axisBuffer = gl.createBuffer();

    // Preload XYZ axis triad lines (X red, Y green-up, Z blue)
    gl.bindBuffer(gl.ARRAY_BUFFER, axisBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      0, 0, 0,  0.75, 0, 0,
      0, 0, 0,  0, 0.75, 0,
      0, 0, 0,  0, 0, 0.75
    ]), gl.STATIC_DRAW);

    bindInteraction();
  }

  function evaluatePlateFit(plate, dims) {
    if (!plate || !plate.x || !plate.y || !dims) return { fits: true, fitXY: true, fitZ: true, rotated: false };
    const dx = Number(dims.x) || 0;
    const dy = Number(dims.y) || 0;
    const dz = Number(dims.z) || 0;
    const fitNormal = dx <= plate.x + 0.25 && dy <= plate.y + 0.25;
    const fitRot = dy <= plate.x + 0.25 && dx <= plate.y + 0.25;
    const fitXY = fitNormal || fitRot;
    const fitZ = !plate.z || dz <= plate.z + 0.25;
    return { fits: fitXY && fitZ, fitXY, fitZ, rotated: !fitNormal && fitRot };
  }

  function buildFloorGrid(floorY, plate = null) {
    currentFloorY = floorY;
    const lines = [];
    const borderLines = [];

    if (plate && plate.x > 0 && plate.y > 0 && currentScale > 0) {
      const hx = Math.min(26, (plate.x * 0.5) * currentScale);
      const hz = Math.min(26, (plate.y * 0.5) * currentScale);
      const stepMm = Math.max(plate.x, plate.y) >= 240 ? 20 : 10;
      const stepGL = stepMm * currentScale;
      const maxLines = 48;

      if (stepGL > 0.01) {
        const countX = Math.min(maxLines, Math.floor(hx / stepGL));
        for (let i = -countX; i <= countX; i++) {
          const px = i * stepGL;
          lines.push(px, floorY, -hz, px, floorY, hz);
        }
        const countZ = Math.min(maxLines, Math.floor(hz / stepGL));
        for (let j = -countZ; j <= countZ; j++) {
          const pz = j * stepGL;
          lines.push(-hx, floorY, pz, hx, floorY, pz);
        }
      }

      // Exact build plate outer perimeter + subtle Z corner height ticks
      const by = floorY + 0.004;
      borderLines.push(
        -hx, by, -hz,   hx, by, -hz,
         hx, by, -hz,   hx, by,  hz,
         hx, by,  hz,  -hx, by,  hz,
        -hx, by,  hz,  -hx, by, -hz
      );
      const nw = Math.min(hx * 0.14, 0.22);
      borderLines.push(-nw, by, hz + 0.05, nw, by, hz + 0.05);

      if (plate.z > 0) {
        const hzHeight = Math.min(26, plate.z * currentScale);
        const cornerTick = Math.min(hzHeight, Math.max(0.16, Math.min(hx, hz) * 0.18));
        const corners = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
        for (const [cxp, czp] of corners) {
          borderLines.push(cxp, by, czp, cxp, by + cornerTick, czp);
        }
      }

      const fitRes = evaluatePlateFit(plate, currentDims);
      currentPlateFits = fitRes.fits;
    } else {
      const extent = 1.6;
      const steps = 10;
      const step = (extent * 2) / steps;
      for (let i = 0; i <= steps; i++) {
        const p = -extent + i * step;
        lines.push(p, floorY, -extent, p, floorY, extent);
        lines.push(-extent, floorY, p, extent, floorY, p);
      }
      currentPlateFits = true;
    }

    gridVertexCount = lines.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, gridBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.STATIC_DRAW);

    plateBorderVertexCount = borderLines.length / 3;
    if (plateBorderBuffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, plateBorderBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(borderLines), gl.STATIC_DRAW);
    }

    const sy = floorY + 0.002;
    const sr = 1.15;
    gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -sr, sy, -sr,   sr, sy, -sr,   sr, sy, sr,
      -sr, sy, -sr,   sr, sy, sr,   -sr, sy, sr
    ]), gl.STATIC_DRAW);
  }

  function bindInteraction() {
    if (canvas._pvBound) return;
    canvas._pvBound = true;

    const activePointers = new Map();
    let lastPinchDist = 0;

    const getPinchDist = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return 0;
      const dx = pts[0].x - pts[1].x;
      const dy = pts[0].y - pts[1].y;
      return Math.hypot(dx, dy);
    };

    canvas.addEventListener('pointerdown', (e) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (autoRotate) {
        autoRotate = false;
        if (typeof onAutoRotateChangeCb === 'function') onAutoRotateChangeCb(false);
      }
      velYaw = 0;
      velPitch = 0;
      if (activePointers.size === 1) {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
      } else if (activePointers.size === 2) {
        dragging = false;
        lastPinchDist = getPinchDist();
      }
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      requestRender();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2) {
        const dist = getPinchDist();
        if (lastPinchDist > 0 && dist > 0) {
          const delta = lastPinchDist - dist;
          targetDistance = Math.max(1.05, Math.min(18.0, targetDistance + delta * 0.0095));
          distance = targetDistance;
          requestRender();
        }
        lastPinchDist = dist;
        return;
      }

      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const stepY = dx * 0.01;
      const stepP = dy * 0.01;
      velYaw = velYaw * 0.45 + stepY * 0.55;
      velPitch = velPitch * 0.45 + stepP * 0.55;
      targetYaw += stepY;
      targetPitch = Math.max(-1.48, Math.min(1.48, targetPitch + stepP));
      requestRender();
    });

    const onPointerEnd = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) lastPinchDist = 0;
      if (activePointers.size === 1) {
        const rem = Array.from(activePointers.values())[0];
        dragging = true;
        lastX = rem.x;
        lastY = rem.y;
      } else if (activePointers.size === 0) {
        dragging = false;
        if (Math.abs(velYaw) > 0.001 || Math.abs(velPitch) > 0.001) {
          requestRender();
        }
      }
    };
    canvas.addEventListener('pointerup', onPointerEnd);
    canvas.addEventListener('pointercancel', onPointerEnd);
    canvas.addEventListener('dblclick', () => { resetCamera(); });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      targetDistance = Math.max(1.05, Math.min(18.0, targetDistance + e.deltaY * 0.0026));
      requestRender();
    }, { passive: false });

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => requestRender());
      resizeObserver.observe(canvas);
    } else {
      window.addEventListener('resize', () => requestRender());
    }
  }

  function drawScene(w, h, includeGrid = true, includeTriad = true) {
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const ex = Math.cos(pitch) * Math.sin(yaw) * distance;
    const ey = Math.sin(pitch) * distance;
    const ez = Math.cos(pitch) * Math.cos(yaw) * distance;

    const proj = mat4Perspective(Math.PI / 4, w / h, 0.05, 140);
    const view = mat4LookAt([ex, ey, ez], [0, 0, 0], [0, 1, 0]);
    const mvp = mat4Mul(proj, view);

    gl.useProgram(program);
    const { uMVP, uBaseColor, uCamPos, uFlatMode, uAlpha, uSpecStrength, uShininess, aPos, aNorm } = locs;

    gl.uniformMatrix4fv(uMVP, false, mvp);
    gl.uniform3f(uCamPos, ex, ey, ez);

    // 1) Floor reference grid + Soft Contact Shadow
    if (includeGrid && gridVertexCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gridBuffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(aNorm);
      gl.vertexAttrib3f(aNorm, 0, 1, 0);
      gl.uniform1f(uFlatMode, 1.0);
      if (bgMode === 'studio-light') {
        gl.uniform1f(uAlpha, 0.28);
        gl.uniform3f(uBaseColor, 0.25, 0.29, 0.36);
      } else {
        gl.uniform1f(uAlpha, 0.28);
        gl.uniform3f(uBaseColor, 0.58, 0.64, 0.72);
      }
      gl.drawArrays(gl.LINES, 0, gridVertexCount);
      if (plateBorderBuffer && plateBorderVertexCount > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, plateBorderBuffer);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
        gl.uniform1f(uFlatMode, 1.0);
        gl.uniform1f(uAlpha, 0.92);
        if (!currentPlateFits) {
          gl.uniform3f(uBaseColor, 0.95, 0.44, 0.48);
        } else if (bgMode === 'studio-light') {
          gl.uniform3f(uBaseColor, 0.04, 0.49, 0.45);
        } else {
          gl.uniform3f(uBaseColor, 0.20, 0.76, 0.71);
        }
        gl.drawArrays(gl.LINES, 0, plateBorderVertexCount);
      }
    }

    if (shadowBuffer && bgMode !== 'transparent' && (vertexCount > 0 || wireVertexCount > 0)) {
      gl.depthMask(false);
      gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(aNorm);
      gl.vertexAttrib3f(aNorm, 0, 1, 0);
      gl.uniform1f(uFlatMode, 2.0);
      gl.uniform1f(uAlpha, bgMode === 'studio-light' ? 0.22 : 0.42);
      gl.uniform3f(uBaseColor, 0.04, 0.05, 0.07);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.depthMask(true);
    }

    // 2) Part Mesh (Solid / Wireframe) OR G-code Toolpath Lines
    const matDef = MATERIALS[activeMaterial] || MATERIALS.cobalt;
    const matCol = matDef.color;
    if (renderKind === 'gcode' && wireVertexCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, wireBuffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(aNorm);
      gl.vertexAttrib3f(aNorm, 0, 1, 0);
      gl.uniform1f(uFlatMode, 1.0);
      gl.uniform1f(uAlpha, 0.92);
      gl.uniform3f(uBaseColor, matCol[0], matCol[1], matCol[2]);
      gl.drawArrays(gl.LINES, 0, wireVertexCount);
    } else if (wireframe && wireVertexCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, wireBuffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(aNorm);
      gl.vertexAttrib3f(aNorm, 0, 1, 0);
      gl.uniform1f(uFlatMode, 1.0);
      gl.uniform1f(uAlpha, 0.88);
      gl.uniform3f(uBaseColor, matCol[0], matCol[1], matCol[2]);
      gl.drawArrays(gl.LINES, 0, wireVertexCount);
    } else if (vertexCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, normBuffer);
      gl.enableVertexAttribArray(aNorm);
      gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);

      gl.uniform1f(uFlatMode, 0.0);
      gl.uniform1f(uAlpha, 1.0);
      gl.uniform1f(uSpecStrength, matDef.spec);
      gl.uniform1f(uShininess, matDef.shininess);
      gl.uniform1f(locs.uOverhangMode, overhangMode ? 1.0 : 0.0);
      gl.uniform1f(locs.uOverhangSin, Math.sin((overhangAngleDeg * Math.PI) / 180));
      gl.uniform1f(locs.uFloorY, currentFloorY);
      gl.uniform3f(uBaseColor, matCol[0], matCol[1], matCol[2]);
      gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
    }

    // 3) Corner XYZ Orientation Triad (skipped during PNG snapshot export)
    if (includeTriad && axisBuffer && w >= 180 && h >= 140) {
      const triadSize = Math.round(Math.min(w, h) * 0.16);
      const pad = Math.max(10, Math.round(triadSize * 0.18));
      gl.viewport(pad, pad, triadSize, triadSize);
      gl.disable(gl.DEPTH_TEST);

      const tx = Math.cos(pitch) * Math.sin(yaw) * 2.3;
      const ty = Math.sin(pitch) * 2.3;
      const tz = Math.cos(pitch) * Math.cos(yaw) * 2.3;
      const tProj = mat4Perspective(Math.PI / 4, 1, 0.1, 20);
      const tView = mat4LookAt([tx, ty, tz], [0, 0, 0], [0, 1, 0]);
      gl.uniformMatrix4fv(uMVP, false, mat4Mul(tProj, tView));

      gl.bindBuffer(gl.ARRAY_BUFFER, axisBuffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(aNorm);
      gl.vertexAttrib3f(aNorm, 0, 1, 0);
      gl.uniform1f(uFlatMode, 1.0);
      gl.uniform1f(uAlpha, 0.92);

      // X axis (Red)
      gl.uniform3f(uBaseColor, 0.95, 0.44, 0.48);
      gl.drawArrays(gl.LINES, 0, 2);
      // Z-up (displayed as Y in GL space — Emerald)
      gl.uniform3f(uBaseColor, 0.36, 0.84, 0.60);
      gl.drawArrays(gl.LINES, 2, 2);
      // Y depth (Blue)
      gl.uniform3f(uBaseColor, 0.48, 0.65, 1.0);
      gl.drawArrays(gl.LINES, 4, 2);

      gl.enable(gl.DEPTH_TEST);
      gl.viewport(0, 0, w, h);
    }
  }

  function requestRender() {
    if (!rafId && gl && canvas) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function renderFrame(now) {
    rafId = null;
    if (!gl || !canvas) return;
    const ts = typeof now === 'number' ? now : performance.now();
    const dt = lastFrameTs ? Math.min(Math.max((ts - lastFrameTs) / 16.667, 0.2), 3) : 1;
    lastFrameTs = ts;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const damp = 1 - Math.exp(-0.24 * dt);
    if (autoRotate && !dragging) {
      targetYaw += 0.0055 * dt;
      velYaw = 0;
      velPitch = 0;
    } else if (!dragging) {
      if (Math.abs(velYaw) > 0.0003 || Math.abs(velPitch) > 0.0003) {
        targetYaw += velYaw * dt;
        targetPitch = Math.max(-1.48, Math.min(1.48, targetPitch + velPitch * dt));
        const friction = Math.pow(0.86, dt);
        velYaw *= friction;
        velPitch *= friction;
      } else {
        velYaw = 0;
        velPitch = 0;
      }
    }

    yaw += (targetYaw - yaw) * damp;
    pitch += (targetPitch - pitch) * damp;
    distance += (targetDistance - distance) * damp;

    const settling =
      Math.abs(targetYaw - yaw) > 0.0004 ||
      Math.abs(targetPitch - pitch) > 0.0004 ||
      Math.abs(targetDistance - distance) > 0.0004 ||
      Math.abs(velYaw) > 0.0003 ||
      Math.abs(velPitch) > 0.0003;

    if (!settling) {
      yaw = targetYaw;
      pitch = targetPitch;
      distance = targetDistance;
    }

    drawScene(w, h, showGrid);
    if ((autoRotate && !dragging) || settling) {
      rafId = requestAnimationFrame(renderFrame);
    } else {
      lastFrameTs = 0;
    }
  }

  async function captureSnapshot({ background = null, includeGrid = false } = {}) {
    if (!gl || !canvas || (vertexCount === 0 && wireVertexCount === 0)) {
      throw new Error('Nessun modello 3D caricato da fotografare.');
    }
    const mode = background || bgMode || 'studio-dark';
    const prevBg = bgMode;
    bgMode = mode;

    const prevW = canvas.width || 900;
    const prevH = canvas.height || 560;
    const shotW = 1280;
    const shotH = 800;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = shotW;
    outCanvas.height = shotH;
    try {
      canvas.width = shotW;
      canvas.height = shotH;
      drawScene(shotW, shotH, !!includeGrid, false);
      gl.finish();

      const ctx = outCanvas.getContext('2d');
      ctx.clearRect(0, 0, shotW, shotH);

      if (mode === 'studio-dark') {
        const grad = ctx.createRadialGradient(shotW * 0.5, shotH * 0.42, 40, shotW * 0.5, shotH * 0.5, shotW * 0.65);
        grad.addColorStop(0, '#2E3540');
        grad.addColorStop(0.65, '#1C2027');
        grad.addColorStop(1, '#15191E');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, shotW, shotH);
      } else if (mode === 'studio-light') {
        const grad = ctx.createRadialGradient(shotW * 0.5, shotH * 0.42, 40, shotW * 0.5, shotH * 0.5, shotW * 0.68);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.7, '#EEF0F2');
        grad.addColorStop(1, '#D9DDE2');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, shotW, shotH);
      }

      ctx.drawImage(canvas, 0, 0, shotW, shotH);
    } finally {
      // Restore interactive canvas state immediately even on error
      bgMode = prevBg;
      canvas.width = prevW;
      canvas.height = prevH;
      drawScene(prevW, prevH, showGrid);
    }

    return new Promise((resolve, reject) => {
      outCanvas.toBlob((blob) => {
        if (!blob) reject(new Error('Impossibile generare immagine PNG dal Viewer 3D.'));
        else resolve(blob);
      }, 'image/png');
    });
  }

  async function loadBlob(canvasEl, blob, filename = '') {
    stop();
    if (!gl || canvas !== canvasEl) initWebGL(canvasEl);

    let geom = null;
    if (/\.3mf$/i.test(filename)) {
      geom = await Parser3MF.extractGeometry(blob);
    } else if (/\.gcode$/i.test(filename)) {
      const txt = await blob.text();
      const segRes = Parser3MF.extractGcodeSegments(txt);
      if (!segRes || segRes.positions.length < 6) {
        throw new Error('Nessun percorso di estrusione trovato in questo file G-code.');
      }
      geom = { kind: 'gcode', positions: segRes.positions, segments: segRes.segments };
    } else {
      const buf = await blob.arrayBuffer();
      geom = { kind: 'mesh', positions: parseSTL(buf) };
    }

    if (geom.kind === 'gcode') {
      const linesData = normalizeLineSegments(geom.positions);
      renderKind = 'gcode';
      vertexCount = 0;
      wireVertexCount = linesData.linePositions.length / 3;
      currentDims = linesData.dimensions;
      currentScale = linesData.scale || 1;
      currentMeshStats = null;

      gl.bindBuffer(gl.ARRAY_BUFFER, wireBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, linesData.linePositions, gl.STATIC_DRAW);
      buildFloorGrid(linesData.floorY, currentPlate);

      yaw = targetYaw = 0.68;
      pitch = targetPitch = 0.45;
      distance = targetDistance = 2.6;
      velYaw = velPitch = 0;
      autoRotate = true;
      wireframe = false;

      rafId = requestAnimationFrame(renderFrame);
      return {
        mode: 'gcode',
        dimensions: linesData.dimensions,
        dimensionsText: `${linesData.dimensions.x} × ${linesData.dimensions.y} × ${linesData.dimensions.z} mm`,
        triangles: 0,
        segments: linesData.segments
      };
    }

    const mesh = normalizeAndComputeNormals(geom.positions);
    renderKind = 'mesh';
    vertexCount = mesh.positions.length / 3;
    wireVertexCount = mesh.wireframePositions.length / 3;
    currentDims = mesh.dimensions;
    currentScale = mesh.scale || 1;
    currentMeshStats = { volumeCm3: mesh.volumeCm3, surfaceCm2: mesh.surfaceCm2 };

    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, normBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, wireBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.wireframePositions, gl.STATIC_DRAW);

    buildFloorGrid(mesh.floorY, currentPlate);

    yaw = targetYaw = 0.68;
    pitch = targetPitch = 0.45;
    distance = targetDistance = 2.6;
    velYaw = velPitch = 0;
    autoRotate = true;
    wireframe = false;

    rafId = requestAnimationFrame(renderFrame);
    return {
      mode: 'mesh',
      dimensions: mesh.dimensions,
      dimensionsText: `${mesh.dimensions.x} × ${mesh.dimensions.y} × ${mesh.dimensions.z} mm`,
      triangles: mesh.triangles,
      segments: 0,
      volumeCm3: mesh.volumeCm3,
      surfaceCm2: mesh.surfaceCm2
    };
  }

  function setPresetView(preset) {
    if (autoRotate) {
      autoRotate = false;
      if (typeof onAutoRotateChangeCb === 'function') onAutoRotateChangeCb(false);
    }
    velYaw = 0;
    velPitch = 0;
    targetDistance = 2.55;
    if (preset === 'front') { targetYaw = shortestAngleTarget(yaw, 0); targetPitch = 0.02; }
    else if (preset === 'side') { targetYaw = shortestAngleTarget(yaw, Math.PI / 2); targetPitch = 0.02; }
    else if (preset === 'top') { targetYaw = shortestAngleTarget(yaw, 0); targetPitch = 1.46; }
    else { targetYaw = shortestAngleTarget(yaw, 0.68); targetPitch = 0.45; }
    requestRender();
  }

  // v9: colore libero (es. colore reale del filamento) per le copertine generate.
  function setCustomColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const c = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    MATERIALS.custom = { color: c, spec: 0.28, shininess: 24.0 };
    activeMaterial = 'custom';
    requestRender();
    return true;
  }

  function setMaterial(name) {
    if (MATERIALS[name]) {
      activeMaterial = name;
      requestRender();
    }
  }

  function resetCamera() {
    velYaw = 0;
    velPitch = 0;
    targetYaw = shortestAngleTarget(yaw, 0.68);
    targetPitch = 0.45;
    targetDistance = 2.6;
    requestRender();
  }

  function toggleAutoRotate() {
    autoRotate = !autoRotate;
    if (autoRotate) requestRender();
    return autoRotate;
  }

  function toggleWireframe() {
    wireframe = !wireframe;
    requestRender();
    return wireframe;
  }

  function toggleGrid() {
    showGrid = !showGrid;
    requestRender();
    return showGrid;
  }

  function setGridVisible(flag) {
    showGrid = !!flag;
    requestRender();
  }

  function setBuildPlate(plate) {
    if (plate && Number(plate.x) > 0 && Number(plate.y) > 0) {
      currentPlate = {
        x: Math.round(Number(plate.x)),
        y: Math.round(Number(plate.y)),
        z: Math.round(Number(plate.z) || 0),
        name: String(plate.name || '')
      };
    } else {
      currentPlate = null;
    }
    if (gl && gridBuffer) {
      buildFloorGrid(currentFloorY, currentPlate);
      if (currentPlate && currentScale > 0) {
        const plateDiag = Math.hypot(currentPlate.x, currentPlate.y) * currentScale;
        targetDistance = Math.max(2.4, Math.min(14.0, Math.max(2.6, plateDiag * 1.05)));
      } else {
        targetDistance = 2.6;
      }
      requestRender();
    }
    return Object.assign({ plate: currentPlate, dims: currentDims }, evaluatePlateFit(currentPlate, currentDims));
  }

  function setBackgroundMode(mode) {
    bgMode = ['studio-dark', 'studio-light', 'transparent'].includes(mode) ? mode : 'studio-dark';
    requestRender();
  }

  function setOnAutoRotateChange(fn) {
    onAutoRotateChangeCb = typeof fn === 'function' ? fn : null;
  }

  function getCurrentDimensionsText() {
    if (!currentDims) return '';
    return `${currentDims.x} × ${currentDims.y} × ${currentDims.z} mm`;
  }

  function stop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastFrameTs = 0;
  }

  function toggleOverhang() {
    overhangMode = !overhangMode;
    requestRender();
    return overhangMode;
  }

  function setOverhangMode(flag) {
    overhangMode = !!flag;
    requestRender();
  }

  function setOverhangAngle(deg) {
    const n = Number(deg);
    if (Number.isFinite(n) && n >= 15 && n <= 80) {
      overhangAngleDeg = n;
      requestRender();
    }
  }

  const MATERIAL_DENSITIES = {
    'PLA': 1.24,
    'PETG': 1.27,
    'PETG-CF': 1.29,
    'ASA': 1.07,
    'ABS': 1.04,
    'PA-CF': 1.18,
    'TPU': 1.21,
    'PC': 1.20
  };

  function getCurrentMeshStats() {
    return currentMeshStats ? Object.assign({}, currentMeshStats) : null;
  }

  function estimateWeightShellCore({ material = 'PETG', infillPct = 20, wallMm = 1.3, pricePerKg = 22 } = {}) {
    if (!currentMeshStats || !currentMeshStats.volumeCm3 || currentMeshStats.volumeCm3 <= 0) return null;
    const V = currentMeshStats.volumeCm3;
    const A = currentMeshStats.surfaceCm2 || 0;
    const density = MATERIAL_DENSITIES[material] || 1.24;
    const infill = Math.max(0, Math.min(100, Number(infillPct) || 0)) / 100;
    const wCm = Math.max(0.4, Number(wallMm) || 1.3) / 10;

    const vShell = infill >= 0.999 ? V : Math.min(V, A * wCm * 0.90);
    const vCore = Math.max(0, V - vShell);
    const vPlastic = vShell + vCore * infill;
    const weightGrams = Math.round(vPlastic * density * 10) / 10;
    const pk = Number(pricePerKg);
    const materialCost = Number.isFinite(pk) && pk > 0
      ? Math.round(((weightGrams / 1000) * pk) * 100) / 100
      : null;

    return {
      volumeCm3: V,
      surfaceCm2: A,
      density,
      weightGrams,
      materialCost
    };
  }

  return {
    parseSTL,
    loadBlob,
    MATERIAL_DENSITIES,
    getCurrentMeshStats,
    estimateWeightShellCore,
    setPresetView,
    setMaterial,
    setCustomColor,
    resetCamera,
    toggleAutoRotate,
    toggleWireframe,
    toggleOverhang,
    setOverhangMode,
    setOverhangAngle,
    toggleGrid,
    setGridVisible,
    setBuildPlate,
    setBackgroundMode,
    setOnAutoRotateChange,
    getCurrentDimensionsText,
    captureSnapshot,
    stop
  };
})();
