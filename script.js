const canvas = document.getElementById("c");
const gl = canvas.getContext("webgl", { antialias: true, alpha: false });
if (!gl) {
  document.body.innerHTML =
    '<p style="color:white;padding:2rem">WebGL not supported</p>';
}

function resize() {
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
  gl.viewport(0, 0, canvas.width, canvas.height);
}
resize();
window.addEventListener("resize", resize);

function shader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  return p;
}

// ── BACKGROUND: animated stadium atmosphere ──────────────────────────────────
const bgVS = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;
const bgFS = `
precision highp float;
uniform float u_time;
uniform vec2  u_res;

vec3 palette(float t) {
  vec3 a = vec3(0.05, 0.02, 0.08);
  vec3 b = vec3(0.4, 0.2, 0.05);
  vec3 c = vec3(0.6, 0.4, 0.1);
  vec3 d = vec3(0.1, 0.05, 0.2);
  return a + b * cos(6.2832 * (c * t + d));
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  float a = hash(i), b = hash(i+vec2(1,0)),
        c2 = hash(i+vec2(0,1)), d2 = hash(i+vec2(1,1));
  return mix(mix(a,b,f.x), mix(c2,d2,f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0, amp = 0.5, freq = 1.0;
  for(int i=0;i<5;i++){
    v += amp * noise(p * freq);
    amp *= 0.5; freq *= 2.1;
  }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 p = (gl_FragCoord.xy * 2.0 - u_res) / min(u_res.x, u_res.y);

  float t = u_time * 0.12;

  // Rotating light rays from center
  float angle = atan(p.y, p.x);
  float dist = length(p);
  float rays = sin(angle * 8.0 + t * 1.5) * 0.5 + 0.5;
  rays = pow(rays, 3.0) * smoothstep(2.0, 0.1, dist);

  // Stadium glow bands (horizontal)
  float bands = 0.0;
  for(int i = 0; i < 4; i++) {
    float y = -0.6 + float(i) * 0.45 + sin(t * 0.5 + float(i) * 1.3) * 0.05;
    bands += 0.12 / (abs(uv.y - y) * 8.0 + 0.04);
  }

  // Crowd shimmer noise
  float crowd = fbm(uv * 6.0 + vec2(t, t * 0.3));
  crowd = smoothstep(0.45, 0.75, crowd) * 0.3;

  // Gold/amber color at top, deep blue/purple at base
  vec3 topCol  = vec3(1.0, 0.75, 0.1);
  vec3 botCol  = vec3(0.04, 0.02, 0.18);
  vec3 midCol  = vec3(0.6, 0.1, 0.05);
  float y = uv.y;
  vec3 base = mix(botCol, midCol, smoothstep(0.0, 0.5, y));
  base = mix(base, topCol, smoothstep(0.5, 1.0, y) * 0.5);

  // Pitch green glow at bottom center
  float pitchGlow = smoothstep(0.8, 0.0, dist) * smoothstep(0.3, 0.0, abs(p.y + 0.6));
  base += vec3(0.0, 0.4, 0.05) * pitchGlow * (0.5 + 0.5 * sin(t * 3.0));

  base += rays * topCol * 0.5;
  base += bands * topCol * 0.4;
  base += crowd * vec3(0.8, 0.6, 0.2);

  gl_FragColor = vec4(base, 1.0);
}
`;

const bgProg = program(bgVS, bgFS);
const bgBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, bgBuf);
gl.bufferData(
  gl.ARRAY_BUFFER,
  new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
  gl.STATIC_DRAW,
);
const bgPos = gl.getAttribLocation(bgProg, "a_pos");
const bgTime = gl.getUniformLocation(bgProg, "u_time");
const bgRes = gl.getUniformLocation(bgProg, "u_res");

// ── PARTICLES (sparks + confetti) ────────────────────────────────────────────
const MAX_P = 2200;
const pVS = `
attribute vec2  a_pos;
attribute float a_size;
attribute vec4  a_col;
varying   vec4  v_col;
void main() {
  gl_Position  = vec4(a_pos, 0.0, 1.0);
  gl_PointSize = a_size;
  v_col        = a_col;
}
`;
const pFS = `
precision mediump float;
varying vec4 v_col;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d,d);
  if (r > 0.25) discard;
  float edge = 1.0 - smoothstep(0.15, 0.25, r);
  gl_FragColor = vec4(v_col.rgb, v_col.a * edge);
}
`;
const pProg = program(pVS, pFS);
const pPosLoc = gl.getAttribLocation(pProg, "a_pos");
const pSizeLoc = gl.getAttribLocation(pProg, "a_size");
const pColLoc = gl.getAttribLocation(pProg, "a_col");

const pos = new Float32Array(MAX_P * 2);
const vel = new Float32Array(MAX_P * 2);
const life = new Float32Array(MAX_P);
const maxL = new Float32Array(MAX_P);
const size = new Float32Array(MAX_P);
const col = new Float32Array(MAX_P * 4);
const type = new Uint8Array(MAX_P); // 0=spark 1=confetti 2=star

const GOLD = [1.0, 0.85, 0.1];
const WHITE = [1.0, 1.0, 1.0];
const RED = [1.0, 0.18, 0.12];
const BLUE = [0.1, 0.45, 1.0];
const GREEN2 = [0.1, 0.9, 0.3];
const TROPHYGOLD = [1.0, 0.75, 0.0];

function rnd(a, b) {
  return a + Math.random() * (b - a);
}
function choose(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function spawnBurst(cx, cy, count, spd) {
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(Math.random() * MAX_P);
    const angle = rnd(0, Math.PI * 2);
    const s = rnd(spd * 0.3, spd);
    pos[idx * 2] = cx;
    pos[idx * 2 + 1] = cy;
    vel[idx * 2] = Math.cos(angle) * s;
    vel[idx * 2 + 1] = Math.sin(angle) * s;
    maxL[idx] = life[idx] = rnd(40, 120);
    size[idx] = rnd(2, 7);
    type[idx] = choose([0, 0, 0, 1, 2]);
    const c = choose([GOLD, WHITE, RED, BLUE, GREEN2, TROPHYGOLD]);
    col[idx * 4] = c[0];
    col[idx * 4 + 1] = c[1];
    col[idx * 4 + 2] = c[2];
    col[idx * 4 + 3] = 1;
  }
}

function initParticles() {
  for (let i = 0; i < MAX_P; i++) {
    const cx = rnd(-1, 1);
    const cy = rnd(-1, 1);
    const angle = rnd(0, Math.PI * 2);
    const s = rnd(0.002, 0.018);
    pos[i * 2] = cx;
    pos[i * 2 + 1] = cy;
    vel[i * 2] = Math.cos(angle) * s;
    vel[i * 2 + 1] = Math.sin(angle) * s;
    maxL[i] = life[i] = rnd(30, 180);
    size[i] = rnd(1.5, 8);
    type[i] = i % 3 === 0 ? 1 : 0;
    const c = choose([GOLD, WHITE, RED, BLUE, GREEN2, TROPHYGOLD]);
    col[i * 4] = c[0];
    col[i * 4 + 1] = c[1];
    col[i * 4 + 2] = c[2];
    col[i * 4 + 3] = 1;
  }
}
initParticles();

const pBufPos = gl.createBuffer();
const pBufSize = gl.createBuffer();
const pBufCol = gl.createBuffer();

// ── SOCCER BALL (spinning) ───────────────────────────────────────────────────
const ballVS = `
attribute vec2 a_pos;
uniform vec2   u_center;
uniform float  u_radius;
uniform vec2   u_res;
varying vec2   v_uv;
void main() {
  v_uv = a_pos;
  vec2 p = u_center + a_pos * u_radius / (u_res * 0.5);
  gl_Position = vec4(p * vec2(1.0,-1.0)*2.0/u_res*u_res*0.5 , 0.0, 1.0);
}
`;
// simpler: full-screen quad, clip to circle in frag
const ballVS2 = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;
const ballFS2 = `
precision highp float;
uniform vec2  u_res;
uniform vec2  u_center; // NDC center
uniform float u_radius; // pixels
uniform float u_time;
uniform float u_spin;

void main() {
  // pixel coords
  vec2 px = gl_FragCoord.xy;
  // center in pixels (note: gl_FragCoord y is bottom-up)
  vec2 cPx = (u_center * vec2(1.0,-1.0) * 0.5 + 0.5) * u_res;
  cPx.y = u_res.y - cPx.y; // flip
  vec2 d = px - cPx;
  float dist = length(d);
  if (dist > u_radius) discard;

  // uv on sphere surface
  vec2 uv = d / u_radius;

  // spherical normal
  float z = sqrt(max(0.0, 1.0 - dot(uv, uv)));
  vec3 N = normalize(vec3(uv, z));

  // spinning rotation around Y axis
  float a = u_spin;
  float tiltX = 0.3;
  mat3 rotY = mat3(
    cos(a),  0.0, sin(a),
    0.0,     1.0, 0.0,
   -sin(a),  0.0, cos(a)
  );
  mat3 rotX = mat3(
    1.0,     0.0,      0.0,
    0.0,  cos(tiltX),-sin(tiltX),
    0.0,  sin(tiltX), cos(tiltX)
  );
  vec3 p = rotX * rotY * N;

  // Soccer ball pentagon/hexagon pattern via 3D coords
  // Use spherical coords and a tiling approach
  // Map 3D point to "block" using a truncated-icosahedron approximation
  // Simple: use 3 sets of stripes to create pentagon-hex pattern
  float phi = 1.6180339887;
  vec3 dirs[6];
  dirs[0] = normalize(vec3(0.0, 1.0, phi));
  dirs[1] = normalize(vec3(0.0,-1.0, phi));
  dirs[2] = normalize(vec3(phi, 0.0, 1.0));
  dirs[3] = normalize(vec3(-phi,0.0, 1.0));
  dirs[4] = normalize(vec3(1.0, phi, 0.0));
  dirs[5] = normalize(vec3(-1.0,phi, 0.0));

  float minD = 1e9;
  for(int i=0;i<6;i++) {
    float dd = abs(dot(p, dirs[i]));
    minD = min(minD, abs(dd - 0.356));
  }
  // Also add perpendicular set
  vec3 dirs2[6];
  dirs2[0] = normalize(vec3(0.0, 1.0,-phi));
  dirs2[1] = normalize(vec3(0.0,-1.0,-phi));
  dirs2[2] = normalize(vec3(-phi,0.0,-1.0));
  dirs2[3] = normalize(vec3( phi,0.0,-1.0));
  dirs2[4] = normalize(vec3(1.0,-phi,0.0));
  dirs2[5] = normalize(vec3(-1.0,-phi,0.0));
  for(int i=0;i<6;i++) {
    float dd = abs(dot(p, dirs2[i]));
    minD = min(minD, abs(dd - 0.356));
  }

  float seam = smoothstep(0.015, 0.04, minD);
  float blackPatch = 1.0 - smoothstep(0.04, 0.12, minD);

  // Lighting
  vec3 L = normalize(vec3(0.6, 0.8, 1.0));
  float diff = max(0.0, dot(N, L));
  float spec = pow(max(0.0, dot(reflect(-L, N), vec3(0.0,0.0,1.0))), 60.0);
  float rim  = pow(1.0 - z, 3.0) * 0.5;

  vec3 ballWhite = vec3(0.96, 0.97, 0.99);
  vec3 ballBlack = vec3(0.06, 0.06, 0.08);
  vec3 baseCol   = mix(ballBlack, ballWhite, seam);
  vec3 litCol    = baseCol * (0.3 + 0.7 * diff) + vec3(1.0) * spec + vec3(0.4,0.5,0.6) * rim;

  // Edge fade
  float edge = smoothstep(1.0, 0.88, dist/u_radius);
  gl_FragColor = vec4(litCol, edge);
}
`;
const ballProg = program(ballVS2, ballFS2);
const ballBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, ballBuf);
gl.bufferData(
  gl.ARRAY_BUFFER,
  new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
  gl.STATIC_DRAW,
);
const ballPosLoc = gl.getAttribLocation(ballProg, "a_pos");
const ballResLoc = gl.getUniformLocation(ballProg, "u_res");
const ballCenterLoc = gl.getUniformLocation(ballProg, "u_center");
const ballRadiusLoc = gl.getUniformLocation(ballProg, "u_radius");
const ballTimeLoc = gl.getUniformLocation(ballProg, "u_time");
const ballSpinLoc = gl.getUniformLocation(ballProg, "u_spin");

// ── FLARES (gold lens flares) ────────────────────────────────────────────────
const flareVS = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;
const flareFS = `
precision highp float;
uniform vec2  u_res;
uniform float u_time;

float flare(vec2 uv, vec2 pos, float size, float brightness) {
  vec2 d = uv - pos;
  float r = length(d);
  float core   = brightness * 0.05 / (r * r + 0.001);
  float glow   = brightness * 0.003 / (r + 0.02);
  float streak = brightness * 0.002 / (abs(d.x) * 3.0 + 0.003) * smoothstep(0.3, 0.0, r);
  float streak2= brightness * 0.001 / (abs(d.y) * 3.0 + 0.003) * smoothstep(0.2, 0.0, r);
  return core + glow + streak + streak2;
}

void main() {
  vec2 uv = (gl_FragCoord.xy * 2.0 - u_res) / min(u_res.x, u_res.y);
  float t = u_time;

  // Orbiting flare points
  vec3 col = vec3(0.0);
  float n = 6.0;
  for (float i = 0.0; i < 6.0; i++) {
    float a = i / 6.0 * 6.2832 + t * 0.4;
    float r = 0.6 + sin(t * 0.7 + i * 1.1) * 0.2;
    vec2 pos = vec2(cos(a) * r * 0.8, sin(a) * r * 0.5);
    float bright = 0.5 + 0.5 * sin(t * 1.3 + i * 2.0);
    vec3 c = mix(vec3(1.0,0.8,0.1), vec3(1.0,0.3,0.05), fract(i/3.0));
    col += c * flare(uv, pos, 0.05, bright * 0.4);
  }

  // Center trophy glow
  col += vec3(1.0,0.85,0.1) * flare(uv, vec2(0.0, 0.05), 0.1, 0.8 + 0.3 * sin(t));

  gl_FragColor = vec4(col, 1.0);
}
`;
const flareProg = program(flareVS, flareFS);
const flareBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, flareBuf);
gl.bufferData(
  gl.ARRAY_BUFFER,
  new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
  gl.STATIC_DRAW,
);
const flarePosLoc = gl.getAttribLocation(flareProg, "a_pos");
const flareResLoc = gl.getUniformLocation(flareProg, "u_res");
const flareTimeLoc = gl.getUniformLocation(flareProg, "u_time");

// ── GL state ─────────────────────────────────────────────────────────────────
gl.enable(gl.BLEND);
gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
gl.disable(gl.DEPTH_TEST);

// ── BURST TIMER ──────────────────────────────────────────────────────────────
let lastBurst = 0;
function maybeBurst(t) {
  if (t - lastBurst > 1.8) {
    const x = rnd(-0.6, 0.6);
    const y = rnd(-0.4, 0.5);
    spawnBurst(x, y, 120, 0.022);
    lastBurst = t;
  }
}

// ── TICK ──────────────────────────────────────────────────────────────────────
const W = () => canvas.width,
  H2 = () => canvas.height;

function updateParticles() {
  for (let i = 0; i < MAX_P; i++) {
    if (life[i] <= 0) {
      // respawn as rising confetti
      pos[i * 2] = rnd(-1, 1);
      pos[i * 2 + 1] = rnd(-1.2, -1.0);
      vel[i * 2] = rnd(-0.003, 0.003);
      vel[i * 2 + 1] = rnd(0.006, 0.02);
      maxL[i] = life[i] = rnd(80, 220);
      size[i] = rnd(2, 9);
      type[i] = i % 4 === 0 ? 2 : 1;
      const c = choose([GOLD, WHITE, RED, BLUE, GREEN2, TROPHYGOLD]);
      col[i * 4] = c[0];
      col[i * 4 + 1] = c[1];
      col[i * 4 + 2] = c[2];
      col[i * 4 + 3] = 1;
      continue;
    }
    // update
    vel[i * 2 + 1] -= 0.0003; // gravity
    vel[i * 2] += (Math.random() - 0.5) * 0.0005; // turbulence
    pos[i * 2] += vel[i * 2];
    pos[i * 2 + 1] += vel[i * 2 + 1];
    life[i] -= 1;
    // fade
    col[i * 4 + 3] = (life[i] / maxL[i]) * 0.95 + 0.05;
    // grow/shrink
    if (type[i] === 2) size[i] = 3 + 4 * (life[i] / maxL[i]);
  }
}

let spin = 0;
let ballX = 0,
  ballY = 0,
  ballVx = 0.004,
  ballVy = 0.003;
let frame = 0;

function draw(ts) {
  const t = ts * 0.001;
  frame++;

  const W2 = canvas.width,
    H3 = canvas.height;
  gl.viewport(0, 0, W2, H3);

  // ── Background ──
  gl.blendFunc(gl.ONE, gl.ZERO);
  gl.useProgram(bgProg);
  gl.bindBuffer(gl.ARRAY_BUFFER, bgBuf);
  gl.enableVertexAttribArray(bgPos);
  gl.vertexAttribPointer(bgPos, 2, gl.FLOAT, false, 0, 0);
  gl.uniform1f(bgTime, t);
  gl.uniform2f(bgRes, W2, H3);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // ── Flares (additive) ──
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.useProgram(flareProg);
  gl.bindBuffer(gl.ARRAY_BUFFER, flareBuf);
  gl.enableVertexAttribArray(flarePosLoc);
  gl.vertexAttribPointer(flarePosLoc, 2, gl.FLOAT, false, 0, 0);
  gl.uniform2f(flareResLoc, W2, H3);
  gl.uniform1f(flareTimeLoc, t);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // ── Soccer Ball ──
  // Ball bounces around screen
  ballX += ballVx;
  ballY += ballVy;
  if (ballX > 0.7 || ballX < -0.7) {
    ballVx *= -1;
    spawnBurst(ballX, ballY, 60, 0.018);
  }
  if (ballY > 0.8 || ballY < -0.8) {
    ballVy *= -1;
    spawnBurst(ballX, ballY, 60, 0.018);
  }
  spin += 0.025;

  const radius = Math.min(W2, H3) * 0.12;
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(ballProg);
  gl.bindBuffer(gl.ARRAY_BUFFER, ballBuf);
  gl.enableVertexAttribArray(ballPosLoc);
  gl.vertexAttribPointer(ballPosLoc, 2, gl.FLOAT, false, 0, 0);
  gl.uniform2f(ballResLoc, W2, H3);
  gl.uniform2f(ballCenterLoc, ballX, ballY);
  gl.uniform1f(ballRadiusLoc, radius);
  gl.uniform1f(ballTimeLoc, t);
  gl.uniform1f(ballSpinLoc, spin);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // ── Particles ──
  maybeBurst(t);
  updateParticles();

  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.useProgram(pProg);

  gl.bindBuffer(gl.ARRAY_BUFFER, pBufPos);
  gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(pPosLoc);
  gl.vertexAttribPointer(pPosLoc, 2, gl.FLOAT, false, 0, 0);

  // Encode size accounting for DPR
  const sizeScaled = new Float32Array(MAX_P);
  for (let i = 0; i < MAX_P; i++) sizeScaled[i] = size[i] * devicePixelRatio;
  gl.bindBuffer(gl.ARRAY_BUFFER, pBufSize);
  gl.bufferData(gl.ARRAY_BUFFER, sizeScaled, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(pSizeLoc);
  gl.vertexAttribPointer(pSizeLoc, 1, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, pBufCol);
  gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(pColLoc);
  gl.vertexAttribPointer(pColLoc, 4, gl.FLOAT, false, 0, 0);

  gl.drawArrays(gl.POINTS, 0, MAX_P);

  requestAnimationFrame(draw);
}

requestAnimationFrame(draw);

let slideIndex = 0;
const slides = document.querySelectorAll(".slide");

function mudarSlide(direcao) {
  // Remove a classe 'active' do slide atual
  slides[slideIndex].classList.remove("active");

  // Calcula o índice do próximo slide
  slideIndex += direcao;

  // Se passar do último slide, volta para o primeiro
  if (slideIndex >= slides.length) {
    slideIndex = 0;
  }

  // Se for antes do primeiro slide, vai para o último
  if (slideIndex < 0) {
    slideIndex = slides.length - 1;
  }

  // Adiciona a classe 'active' no novo slide
  slides[slideIndex].classList.add("active");
}
