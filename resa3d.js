/*
 * PartVault Studio — dal file 3D all'immagine per il cliente (v11.0.0)
 *
 * Stessa luce, stesso angolo, stesso sfondo per tutti i pezzi. Non è il visore (viewer3d.js), che deve essere
 * veloce: qui la luce arriva da un cielo di decine di punti, ognuno con la sua ombra, e si somma. Ne escono
 * ombre morbide, incavi più scuri e i bordi senza scalini.
 *
 *   PVResa.dalFile(blob, nome, { colore }) → { foto: Blob, giro: Blob, box: [x, y, z, r] }
 *
 * Dalla 11.5 il lavoro lo fa resa_motore.js, che carica questo stesso file fuori dalla finestra. Se il browser non
 * lo permette si fa qui, a piccoli passi.
 */
window.PVResa = (() => {
  'use strict';

  const G = window.PVGiro;
  const MAPPA = 1024;
  const FUORI = typeof document === 'undefined'; // questo file gira dentro resa_motore.js
  const VER = (!FUORI && document.currentScript && document.currentScript.src.split('?')[1]) || '';
  const PIEGA = Math.cos(33 * Math.PI / 180); // sotto quest'angolo due facce sono la stessa superficie curva

  // ---------- Dal file ai triangoli ----------
  async function triangoli(blob, nome) {
    if (/\.3mf$/i.test(nome)) {
      const g = await Parser3MF.extractGeometry(blob);
      if (!g || g.kind === 'gcode') throw new Error('Questo .3mf contiene solo il percorso di stampa, non il pezzo.');
      return g.positions;
    }
    if (/\.stl$/i.test(nome)) return Viewer3D.parseSTL(await blob.arrayBuffer());
    throw new Error('Serve un file .3mf o .stl.');
  }

  // Un piatto con più copie dello stesso pezzo: se ne mostra una. Pezzi diversi si mostrano tutti.
  function unaCopia(pos) {
    const n = pos.length / 3;
    if (n > 900000) return pos;
    const ids = new Map();
    const vert = new Uint32Array(n);
    const padre = [];
    const trova = (a) => { while (padre[a] !== a) { padre[a] = padre[padre[a]]; a = padre[a]; } return a; };
    for (let i = 0; i < n; i++) {
      const k = Math.round(pos[i * 3] * 200) + ',' + Math.round(pos[i * 3 + 1] * 200) + ',' + Math.round(pos[i * 3 + 2] * 200);
      let id = ids.get(k);
      if (id === undefined) { id = padre.length; padre.push(id); ids.set(k, id); }
      vert[i] = id;
    }
    for (let t = 0; t < n; t += 3) { const a = trova(vert[t]); padre[trova(vert[t + 1])] = a; padre[trova(vert[t + 2])] = a; }
    const isole = new Map();
    for (let i = 0; i < n; i++) {
      const r = trova(vert[i]);
      let b = isole.get(r);
      if (!b) isole.set(r, b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], radici: new Set([r]) });
      for (let k = 0; k < 3; k++) { const v = pos[i * 3 + k]; if (v < b.min[k]) b.min[k] = v; if (v > b.max[k]) b.max[k] = v; }
    }
    let l = [...isole.values()];
    if (l.length < 2 || l.length > 400) return pos;
    // Parti che in pianta si sovrappongono sono lo stesso oggetto (una vite dentro al suo foro)
    for (let ancora = true; ancora;) {
      ancora = false;
      for (let a = 0; a < l.length && !ancora; a++) for (let b = a + 1; b < l.length; b++) {
        if (l[a].min[0] < l[b].max[0] && l[b].min[0] < l[a].max[0] && l[a].min[1] < l[b].max[1] && l[b].min[1] < l[a].max[1]) {
          for (let k = 0; k < 3; k++) { l[a].min[k] = Math.min(l[a].min[k], l[b].min[k]); l[a].max[k] = Math.max(l[a].max[k], l[b].max[k]); }
          l[b].radici.forEach((r) => l[a].radici.add(r));
          l.splice(b, 1);
          ancora = true;
          break;
        }
      }
    }
    if (l.length < 2) return pos;
    const mis = l.map((b) => { const x = b.max[0] - b.min[0]; const y = b.max[1] - b.min[1]; return [Math.min(x, y), Math.max(x, y), b.max[2] - b.min[2]]; });
    if (!mis.every((m) => m.every((v, k) => Math.abs(v - mis[0][k]) <= 0.3 + v * 0.01))) return pos;
    const out = [];
    for (let t = 0; t < n; t += 3) if (l[0].radici.has(trova(vert[t]))) for (let k = 0; k < 9; k++) out.push(pos[t * 3 + k]);
    return new Float32Array(out);
  }

  // Centrato in pianta, appoggiato in z = 0, con le superfici curve lisce e gli spigoli vivi
  function prepara(grezzi) {
    const pos = Float32Array.from(grezzi);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i++) { const k = i % 3; if (pos[i] < min[k]) min[k] = pos[i]; if (pos[i] > max[k]) max[k] = pos[i]; }
    const via = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
    for (let i = 0; i < pos.length; i++) pos[i] -= via[i % 3];
    const nt = pos.length / 9;
    const facce = new Float32Array(nt * 3); // normale per area
    for (let t = 0; t < nt; t++) {
      const o = t * 9;
      const ax = pos[o + 3] - pos[o], ay = pos[o + 4] - pos[o + 1], az = pos[o + 5] - pos[o + 2];
      const bx = pos[o + 6] - pos[o], by = pos[o + 7] - pos[o + 1], bz = pos[o + 8] - pos[o + 2];
      facce[t * 3] = ay * bz - az * by; facce[t * 3 + 1] = az * bx - ax * bz; facce[t * 3 + 2] = ax * by - ay * bx;
    }
    const grana = 1 / Math.max(1e-4, Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 40000);
    const intorno = new Map();
    const chiavi = new Array(nt * 3);
    for (let v = 0; v < nt * 3; v++) {
      const k = Math.round(pos[v * 3] * grana) + ',' + Math.round(pos[v * 3 + 1] * grana) + ',' + Math.round(pos[v * 3 + 2] * grana);
      chiavi[v] = k;
      const l = intorno.get(k);
      if (l) l.push(v / 3 | 0); else intorno.set(k, [v / 3 | 0]);
    }
    const lung = new Float32Array(nt);
    for (let t = 0; t < nt; t++) lung[t] = Math.hypot(facce[t * 3], facce[t * 3 + 1], facce[t * 3 + 2]) || 1e-9;
    const nor = new Float32Array(nt * 9);
    for (let v = 0; v < nt * 3; v++) {
      const t = v / 3 | 0;
      const nx = facce[t * 3] / lung[t], ny = facce[t * 3 + 1] / lung[t], nz = facce[t * 3 + 2] / lung[t];
      let sx = 0, sy = 0, sz = 0;
      for (const u of intorno.get(chiavi[v])) {
        const ux = facce[u * 3], uy = facce[u * 3 + 1], uz = facce[u * 3 + 2];
        if (nx * ux + ny * uy + nz * uz >= PIEGA * lung[u]) { sx += ux; sy += uy; sz += uz; }
      }
      const m = Math.hypot(sx, sy, sz) || 1;
      nor[v * 3] = sx / m; nor[v * 3 + 1] = sy / m; nor[v * 3 + 2] = sz / m;
    }
    let r2 = 0;
    for (let i = 0; i < pos.length; i += 3) r2 = Math.max(r2, pos[i] * pos[i] + pos[i + 1] * pos[i + 1]);
    return { pos, nor, box: [max[0] - min[0], max[1] - min[1], max[2] - min[2], Math.sqrt(r2)].map((v) => Math.round(v * 10) / 10) };
  }

  // ---------- Colore del filamento ----------
  function albedo(hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
    const lin = (m ? [1, 2, 3].map((k) => parseInt(m[k], 16) / 255) : [0.43, 0.46, 0.49]).map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    const y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    // Il nero assoluto nasconde la forma e il bianco assoluto la brucia: un filo di margine a tutti e due
    if (y < 0.022) return lin.map((c) => c + (0.022 - y));
    return y > 0.74 ? lin.map((c) => c * 0.74 / y) : lin;
  }

  // ---------- WebGL ----------
  const VS_OMBRA = '#version 300 es\nin vec3 p;uniform mat4 L;void main(){gl_Position=L*vec4(p,1.);}';
  const FS_OMBRA = '#version 300 es\nprecision mediump float;void main(){}';
  const VS = `#version 300 es
in vec3 p; in vec3 n; uniform mat4 C; out vec3 vp; out vec3 vn; invariant gl_Position;
void main(){ vp=p; vn=n; gl_Position=C*vec4(p,1.); }`;
  const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vp; in vec3 vn; out vec4 esce;
uniform mat4 L; uniform sampler2DShadow ombra; uniform vec3 sole; uniform vec3 occhio; uniform vec3 sx; uniform vec3 su;
uniform vec3 tinta; uniform float peso; uniform float cielo; uniform float passo; uniform float raggio; uniform int suolo; uniform vec3 riquadro;
float luce(vec3 q){ vec4 l=L*vec4(q,1.); vec3 c=l.xyz*.5+.5; float s=0.; float t=1./float(${MAPPA});
  s+=texture(ombra,c+vec3(-.5*t,-.5*t,0.)); s+=texture(ombra,c+vec3(.5*t,-.5*t,0.)); s+=texture(ombra,c+vec3(-.5*t,.5*t,0.)); s+=texture(ombra,c+vec3(.5*t,.5*t,0.)); return s*.25; }
float soffice(vec3 q){ vec4 l=L*vec4(q,1.); vec3 c=l.xyz*.5+.5; float s=0.;
  for(int i=0;i<20;i++){ float f=float(i); float r=sqrt((f+.5)/20.)*.034; float t=f*2.399963; s+=texture(ombra,c+vec3(cos(t)*r,sin(t)*r,0.)); } return s/20.; }
void main(){
  if(suolo==1){ float r=length(vp.xy)/raggio; float f=1.-smoothstep(.5,1.,r); vec2 e=(gl_FragCoord.xy-riquadro.xy)/riquadro.z; f*=1.-smoothstep(.66,.99,length(e*2.-1.)); float o=(1.-soffice(vp+vec3(0.,0.,passo)))*cielo; esce=vec4(0.,0.,0.,o*.66*f*peso); return; }
  vec3 V=normalize(occhio-vp); vec3 N=normalize(vn); if(dot(N,V)<0.) N=-N;
  float nl=max(dot(N,sole),0.); float vis=nl>0.?luce(vp+N*passo*1.6+sole*passo*.6):0.;
  vec3 H=normalize(V+sole); float nh=max(dot(N,H),0.); float a2=.075; float dd=nh*nh*(a2-1.)+1.; float D=a2/(3.1416*dd*dd);
  float fr=.04+.96*pow(1.-max(dot(V,H),0.),5.);
  vec3 col=tinta*nl*vis*cielo*1.92 + vec3(D*fr*nl*vis*cielo*.62);
  vec3 K=normalize(V*.55+su*.62-sx*.72); float k=max(dot(N,K),0.);
  float basso=.5+.5*N.z;
  col+=tinta*(mix(.10,.05,basso)+k*k*.27);
  vec3 HK=normalize(V+K); col+=vec3(pow(max(dot(N,HK),0.),44.)*.13);
  col+=vec3(pow(1.-max(dot(N,V),0.),4.)*.10)*mix(.35,1.,basso);
  esce=vec4(col*peso,peso);
}`;
  const VS_FINE = '#version 300 es\nin vec2 q;out vec2 uv;void main(){uv=q*.5+.5;gl_Position=vec4(q,0.,1.);}';
  const FS_FINE = `#version 300 es
precision highp float; in vec2 uv; out vec4 esce; uniform sampler2D somma;
vec3 tono(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec4 s=texture(somma,uv); float a=clamp(s.a,0.,1.); vec3 c=a>.0005?s.rgb/a:vec3(0.); c*=.76; float y=max(dot(c,vec3(.2126,.7152,.0722)),1e-5); c=mix(tono(c),clamp(c*(tono(vec3(y)).x/y),0.,1.),.72); if(a<.985){ float q=sqrt(max(a-.006,0.)); q=floor(q*46.+.5)/46.; a=q*q; } c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c)); esce=vec4(c*a,a); }`;

  let st = null; // contesto riusato: i browser ne concedono pochi
  function contesto() {
    if (st && !st.gl.isContextLost()) return st;
    const canvas = FUORI ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw Object.assign(new Error('Questo browser non può creare le immagini dal 3D.'), { senza: true });
    const mezzo = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    if (!mezzo) throw new Error('La scheda video di questo dispositivo non basta per creare le immagini dal 3D.');
    gl.getExtension('EXT_float_blend');
    const prog = (vs, fs, attr) => {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const x = gl.createShader(t);
        gl.shaderSource(x, s);
        gl.compileShader(x);
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error('Resa 3D: ' + gl.getShaderInfoLog(x));
        gl.attachShader(p, x);
      }
      attr.forEach((a, i) => gl.bindAttribLocation(p, i, a));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Resa 3D: ' + gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    };
    const ombra = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, ombra);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, MAPPA, MAPPA, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fbOmbra = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbOmbra);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, ombra, 0);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    st = { canvas, gl, ombra, fbOmbra, quad, pOmbra: prog(VS_OMBRA, FS_OMBRA, ['p']), pLuce: prog(VS, FS, ['p', 'n']), pFine: prog(VS_FINE, FS_FINE, ['q']) };
    return st;
  }

  const norm = (v) => { const m = Math.hypot(...v) || 1; return v.map((x) => x / m); };
  const vet = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // Matrice della luce i: ortografica, larga quanto il pezzo con la sua ombra
  function luce(s, R, h) {
    const X = norm(vet(Math.abs(s[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1], s));
    const Y = vet(s, X);
    const r = R * 1.12;
    const c = [0, 0, h / 2];
    return new Float32Array([X[0] / r, Y[0] / r, -s[0] / (4 * r), 0, X[1] / r, Y[1] / r, -s[1] / (4 * r), 0, X[2] / r, Y[2] / r, -s[2] / (4 * r), 0, -dot(X, c) / r, -dot(Y, c) / r, dot(s, c) / (4 * r), 1]);
  }
  // Stessa camera di giro.js, con uno spostamento di una frazione di punto per i bordi lisci
  function vista(cam, a, jx, jy) {
    const { D, X, Y } = cam.base(a);
    const t = [0, 0, cam.z / 2];
    const vicino = cam.d - cam.R * 2.6;
    const lontano = cam.d + cam.R * 2.6;
    const f = cam.scala;
    const A = (lontano + vicino) / (lontano - vicino);
    const B = -2 * lontano * vicino / (lontano - vicino);
    // w = d - (p - t)·D
    const riga = (v, k) => [v[0] * k, v[1] * k, v[2] * k, -dot(v, t) * k];
    const w = [-D[0], -D[1], -D[2], cam.d + dot(D, t)];
    const x = riga(X, f).map((v, i) => v + jx * w[i]);
    const y = riga(Y, f).map((v, i) => v + (jy - cam.centro * f) * w[i]);
    const z = w.map((v, i) => v * A + (i === 3 ? B : 0));
    const m = new Float32Array(16);
    [x, y, z, w].forEach((r, k) => r.forEach((v, i) => { m[i * 4 + k] = v; }));
    return m;
  }

  const respira = () => new Promise((ok) => setTimeout(ok, 0));
  /** Aspetta che la scheda video abbia finito davvero quello che ha in mano, senza fermare niente intanto. */
  async function smaltisci(gl) {
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    do {
      await respira();
      if (!s || gl.isContextLost()) throw new Error('La scheda video si è fermata: riprova.');
    } while (gl.getSyncParameter(s, gl.SYNC_STATUS) !== gl.SIGNALED);
    gl.deleteSync(s);
  }
  // Il lavoro va alla scheda video a mucchietti di circa 12 ms: tra l'uno e l'altro lo schermo si ridisegna.
  // Con una pazienza, appena si vede che ci vorrà di più si smette: succede dove una scheda video non c'è.
  const MUCCHIO = 12;
  function passi(gl, tutto, pazienza) {
    let quanti = 1;
    let nel = 0;
    let fatto = 0;
    let da = 0;
    let partenza = 0;
    let contato = 0;
    return async (peso) => {
      fatto += peso;
      if (!nel) da = performance.now();
      if (++nel < quanti) return;
      await smaltisci(gl);
      const ora = performance.now();
      const durata = ora - da;
      quanti = durata > MUCCHIO * 2 ? Math.max(1, quanti >> 1) : durata < MUCCHIO ? Math.min(512, quanti * 2) : quanti;
      nel = 0;
      // Il primo mucchio non conta: dentro c'è la preparazione della scheda video
      if (!partenza) { partenza = ora; contato = fatto; return; }
      const passato = ora - partenza;
      if (pazienza && passato > 1500 && passato / (fatto - contato) * (tutto - contato) > pazienza) throw Object.assign(new Error('Su questo dispositivo ci vuole troppo tempo.'), { lento: true });
    };
  }

  // Più fotogrammi in un foglio solo
  async function foglio(mesh, tinta, { lato, col, righe, angoli, luci }, passo) {
    const { gl, canvas, ombra, fbOmbra, quad, pOmbra, pLuce, pFine } = contesto();
    const cam = G.camera(mesh.box);
    const W = lato * col;
    const H = lato * righe;
    canvas.width = W;
    canvas.height = H;
    const buf = (dati) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, dati, gl.STATIC_DRAW); return b; };
    const bp = buf(mesh.pos);
    const bn = buf(mesh.nor);
    const raggio = cam.R * 2.1;
    const bs = buf(new Float32Array([-raggio, -raggio, 0, raggio, -raggio, 0, -raggio, raggio, 0, raggio, raggio, 0]));
    const somma = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, somma);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, W, H);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    const prof = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, prof);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, somma, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, prof);
    const pulisci = () => { [bp, bn, bs].forEach((b) => gl.deleteBuffer(b)); gl.deleteTexture(somma); gl.deleteRenderbuffer(prof); gl.deleteFramebuffer(fb); };
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { pulisci(); throw new Error('Memoria della scheda video insufficiente.'); }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    const lega = (b, i, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); };
    const cieli = [];
    let tot = 0;
    for (let i = 0; i < luci; i++) {
      const z = 1 - (i + 0.5) / luci * 0.94; // cielo a mezza sfera, senza la luce radente
      const f = i * 2.399963;
      const r = Math.sqrt(1 - z * z);
      const forza = 0.62 + 0.72 * z * z;
      cieli.push({ s: [r * Math.cos(f), r * Math.sin(f), z], forza });
      tot += forza * z;
    }
    try {
      for (let i = 0; i < luci; i++) {
        const { s, forza } = cieli[i];
        const L = luce(s, cam.R, cam.z);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbOmbra);
        gl.viewport(0, 0, MAPPA, MAPPA);
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.5, 2);
        gl.useProgram(pOmbra.p);
        gl.uniformMatrix4fv(pOmbra.u.L, false, L);
        gl.disableVertexAttribArray(1);
        lega(bp, 0, 3);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.pos.length / 3);
        gl.disable(gl.POLYGON_OFFSET_FILL);

        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(pLuce.p);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, ombra);
        gl.uniform1i(pLuce.u.ombra, 0);
        gl.uniformMatrix4fv(pLuce.u.L, false, L);
        gl.uniform3fv(pLuce.u.sole, s);
        gl.uniform3fv(pLuce.u.tinta, tinta);
        gl.uniform1f(pLuce.u.passo, cam.R * 2.24 / MAPPA * 1.5);
        gl.uniform1f(pLuce.u.raggio, raggio);
        const jx = ((i * 0.7548777) % 1 - 0.5) * 2 / lato;
        const jy = ((i * 0.5698403) % 1 - 0.5) * 2 / lato;
        for (let k = 0; k < angoli.length; k++) {
          const a = angoli[k];
          const b = cam.base(a);
          gl.viewport((k % col) * lato, H - (Math.floor(k / col) + 1) * lato, lato, lato);
          gl.uniformMatrix4fv(pLuce.u.C, false, vista(cam, a, jx, jy));
          gl.uniform3fv(pLuce.u.occhio, b.D.map((v, q) => v * cam.d + (q === 2 ? cam.z / 2 : 0)));
          gl.uniform3fv(pLuce.u.sx, b.X);
          gl.uniform3fv(pLuce.u.su, b.Y);
          gl.uniform1f(pLuce.u.peso, 1 / luci);
          gl.uniform3f(pLuce.u.riquadro, (k % col) * lato, H - (Math.floor(k / col) + 1) * lato, lato);
          gl.uniform1i(pLuce.u.suolo, 0);
          gl.uniform1f(pLuce.u.cielo, forza * luci / tot);
          lega(bp, 0, 3);
          lega(bn, 1, 3);
          // Prima la profondità, poi il colore di quello che si vede davvero: qui i colori si sommano
          gl.colorMask(false, false, false, false);
          gl.drawArrays(gl.TRIANGLES, 0, mesh.pos.length / 3);
          gl.colorMask(true, true, true, true);
          gl.depthMask(false);
          gl.depthFunc(gl.LEQUAL);
          gl.drawArrays(gl.TRIANGLES, 0, mesh.pos.length / 3);
          gl.depthFunc(gl.LESS);
          gl.uniform1i(pLuce.u.suolo, 1);
          gl.uniform1f(pLuce.u.cielo, forza * s[2] * luci / tot);
          gl.disableVertexAttribArray(1);
          lega(bs, 0, 3);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          gl.depthMask(true);
          await passo(lato * lato);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(pFine.p);
      gl.bindTexture(gl.TEXTURE_2D, somma);
      gl.uniform1i(pFine.u.somma, 0);
      gl.disableVertexAttribArray(1);
      lega(quad, 0, 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      await smaltisci(gl); // rileggere il foglio adesso non fa aspettare
    } finally { pulisci(); }
    return canvas;
  }

  const inBlob = (canvas, q) => (canvas.convertToBlob ? canvas.convertToBlob({ type: 'image/webp', quality: q })
    : new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Immagine non creata.'))), 'image/webp', q)));

  async function lavora(blob, nome, { colore = '', veloce = false, pazienza = 0 } = {}) {
    const mesh = prepara(unaCopia(await triangoli(blob, nome)));
    if (!(mesh.box[0] > 0 && mesh.box[1] > 0)) throw new Error('Il file 3D è vuoto.');
    const tinta = albedo(colore);
    const cam = G.camera(mesh.box);
    const una = { lato: veloce ? 760 : 1000, col: 1, righe: 1, angoli: [cam.angolo(0)], luci: veloce ? 48 : 110 };
    const tutte = { lato: veloce ? 400 : 500, col: G.COL, righe: Math.ceil(G.N / G.COL), angoli: Array.from({ length: G.N }, (_, i) => cam.angolo(i)), luci: veloce ? 28 : 48 };
    const peso = (f) => f.lato * f.lato * f.angoli.length * f.luci;
    const passo = passi(contesto().gl, peso(una) + peso(tutte), pazienza);
    try {
      const foto = await inBlob(await foglio(mesh, tinta, una, passo), 0.86);
      // Safari non sa scrivere WebP e farebbe un PNG enorme: fotogrammi più piccoli
      if (foto.type !== 'image/webp') tutte.lato = 340;
      const giro = await inBlob(await foglio(mesh, tinta, tutte, passo), 0.74);
      return { foto, giro, box: mesh.box };
    } finally { st.canvas.width = st.canvas.height = 1; } // libera la memoria
  }
  // Uno alla volta: la scheda video è una sola
  let fila = Promise.resolve();
  const qui = (...a) => { const r = fila.then(() => lavora(...a)); fila = r.catch(() => {}); return r; };

  const op = { w: FUORI || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' ? false : null, n: 0, attese: new Map(), riposo: 0 };
  function rinuncia() { // si fa nella finestra, anche quello che era in attesa
    if (op.w) op.w.terminate();
    op.w = false;
    const l = [...op.attese.values()];
    op.attese.clear();
    l.forEach((a) => a.rifai());
  }
  function operaio() {
    if (op.w || op.w === false) return op.w;
    try {
      op.w = new Worker('resa_motore.js' + (VER ? '?' + VER : ''));
      op.w.onmessage = ({ data }) => {
        if (data.senza) { rinuncia(); return; }
        const a = op.attese.get(data.id);
        if (!a) return;
        op.attese.delete(data.id);
        if (data.errore) a.no(Object.assign(new Error(data.errore), { lento: data.lento })); else a.ok(data.r);
        // Finito tutto, dopo un po' si chiude: restituisce memoria e scheda video
        if (!op.attese.size) op.riposo = setTimeout(() => { if (op.w && !op.attese.size) { op.w.terminate(); op.w = null; } }, 20000);
      };
      op.w.onerror = rinuncia;
    } catch { op.w = false; }
    return op.w;
  }
  /** Dal file 3D alle due immagini. Con { pazienza } in millisecondi lascia perdere se ci vorrebbe di più (err.lento). */
  function dalFile(blob, nome, opzioni = {}) {
    if (navigator.deviceMemory && navigator.deviceMemory < 4) opzioni = { ...opzioni, veloce: true };
    const w = operaio();
    if (!w) return qui(blob, nome, opzioni);
    clearTimeout(op.riposo);
    return new Promise((ok, no) => {
      const id = ++op.n;
      op.attese.set(id, { ok, no, rifai: () => qui(blob, nome, opzioni).then(ok, no) });
      w.postMessage({ id, blob, nome, opzioni });
    });
  }

  return { dalFile, prepara, unaCopia, albedo };
})();
