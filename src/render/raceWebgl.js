import * as THREE from '../../vendor/three/three.module.js';
import { TAU, clamp, smooth } from '../core/math.js';
import { state } from '../core/state.js';
import { LANE, LEVEL } from '../data/constants.js';
import { $ } from '../ui/dom.js';

let renderer = null;
let scene = null;
let camera = null;
let initialized = false;
let webglFailed = false;
let lastW = 0;
let lastH = 0;

let skyDome = null;
let orbitSkyBox = null;
let heroGalaxyMesh = null;
let lastDomeKey = '';
let cachedOrbitCubeTex = null;
let cachedGalaxyTex = null;

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function isCanvasOrLoadedImage(img) {
  return Boolean(img && (img instanceof HTMLCanvasElement || (img.complete && img.naturalWidth > 0)));
}

// 3D periodic value noise (seamless across all 6 cube faces — zero pole pinching, no stars)
function makeOrbitCubeTexture() {
  const size = 512;
  const N = 32;
  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const grid = new Float32Array(N * N * N);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  const noise3 = (x, y, z) => {
    const fx = (((x % N) + N) % N);
    const fy = (((y % N) + N) % N);
    const fz = (((z % N) + N) % N);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const z0 = Math.floor(fz);
    const x1 = (x0 + 1) % N;
    const y1 = (y0 + 1) % N;
    const z1 = (z0 + 1) % N;
    const tx = fx - x0;
    const ty = fy - y0;
    const tz = fz - z0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const sz = tz * tz * (3 - 2 * tz);

    const idx = (ix, iy, iz) => (iz * N + iy) * N + ix;
    const c000 = grid[idx(x0, y0, z0)];
    const c100 = grid[idx(x1, y0, z0)];
    const c010 = grid[idx(x0, y1, z0)];
    const c110 = grid[idx(x1, y1, z0)];
    const c001 = grid[idx(x0, y0, z1)];
    const c101 = grid[idx(x1, y0, z1)];
    const c011 = grid[idx(x0, y1, z1)];
    const c111 = grid[idx(x1, y1, z1)];

    const nx00 = c000 + (c100 - c000) * sx;
    const nx10 = c010 + (c110 - c010) * sx;
    const nx01 = c001 + (c101 - c001) * sx;
    const nx11 = c011 + (c111 - c011) * sx;
    const nxy0 = nx00 + (nx10 - nx00) * sy;
    const nxy1 = nx01 + (nx11 - nx01) * sy;
    return nxy0 + (nxy1 - nxy0) * sz;
  };

  const fbm3 = (x, y, z) =>
    noise3(x * 2.1, y * 2.1, z * 2.1) * 0.48 +
    noise3(x * 4.3 + 7.1, y * 4.3 + 3.7, z * 4.3 + 11.3) * 0.27 +
    noise3(x * 8.7 + 13.4, y * 8.7 + 19.2, z * 8.7 + 5.9) * 0.15 +
    noise3(x * 17.5 + 23.1, y * 17.5 + 2.8, z * 17.5 + 14.7) * 0.10;

  // Standard WebGL cubemap face basis: [right, up, forward]
  const faces = [
    [[0, 0, -1], [0, -1, 0], [1, 0, 0]],   // +X
    [[0, 0, 1], [0, -1, 0], [-1, 0, 0]],   // -X
    [[1, 0, 0], [0, 0, 1], [0, 1, 0]],     // +Y
    [[1, 0, 0], [0, 0, -1], [0, -1, 0]],   // -Y
    [[1, 0, 0], [0, -1, 0], [0, 0, 1]],    // +Z
    [[-1, 0, 0], [0, -1, 0], [0, 0, -1]],  // -Z
  ];

  const canvases = faces.map(([right, up, fwd]) => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    const d = img.data;

    for (let py = 0; py < size; py++) {
      const v = ((py + 0.5) / size) * 2 - 1;
      for (let px = 0; px < size; px++) {
        const u = ((px + 0.5) / size) * 2 - 1;
        let dx = fwd[0] + right[0] * u + up[0] * v;
        let dy = fwd[1] + right[1] * u + up[1] * v;
        let dz = fwd[2] + right[2] * u + up[2] * v;
        const inv = 1 / Math.hypot(dx, dy, dz);
        dx *= inv;
        dy *= inv;
        dz *= inv;

        // 3D domain-warped cosmic nebula (no poles, no seams, no stars)
        const wx = fbm3(dx + 1.3, dy + 2.7, dz + 0.9) - 0.5;
        const wy = fbm3(dx + 5.1, dy + 0.4, dz + 3.8) - 0.5;
        const wz = fbm3(dx + 2.9, dy + 6.2, dz + 1.7) - 0.5;
        const qx = dx + wx * 0.42;
        const qy = dy + wy * 0.42;
        const qz = dz + wz * 0.42;

        const base = fbm3(qx, qy, qz);
        const ridge = 1 - Math.abs(fbm3(qx * 1.9 + 4.2, qy * 1.9 + 1.1, qz * 1.9 + 7.5) * 2 - 1);
        const dust = fbm3(qx * 1.25 + 8.3, qy * 1.25 + 2.4, qz * 1.25 + 6.1);
        const ion = fbm3(dx * 1.1 + 3.6, dy * 1.1 + 9.2, dz * 1.1 + 4.4);

        const latBand = 0.42 + 0.58 * Math.exp(-Math.pow(dy / 0.65, 2));
        const cloud = clamp((base - 0.31) * 2.05, 0, 1) * latBand;
        const filament = Math.pow(clamp(ridge, 0, 1), 2.6) * cloud;
        const dustMask = clamp((dust - 0.45) * 3.0, 0, 0.86);
        const rim = Math.exp(-Math.pow((dust - 0.46) / 0.055, 2)) * cloud;
        const net = cloud * (1 - dustMask * 0.75);
        const bluePocket = Math.pow(clamp((ion - 0.55) * 2.6, 0, 1), 1.65) * net;

        const idx = (py * size + px) * 4;
        d[idx] = clamp(2 + net * 155 + filament * 120 + rim * 92 - bluePocket * 35, 0, 255);
        d[idx + 1] = clamp(1 + net * 13 + filament * 44 + rim * 36 + bluePocket * 46, 0, 255);
        d[idx + 2] = clamp(3 + net * 22 + filament * 20 + rim * 12 + bluePocket * 125, 0, 255);
        d[idx + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  });

  const cubeTex = new THREE.CubeTexture(canvases);
  cubeTex.colorSpace = THREE.SRGBColorSpace;
  cubeTex.needsUpdate = true;
  return cubeTex;
}

// High-detail per-pixel procedural spiral galaxy (continuous logarithmic arms, dark dust lanes, golden core, H-II crimson & blue outer arms)
function makeSpiralGalaxyTexture() {
  const size = 1024;
  const N = 32;
  let seed = 0x51a7b3d1;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const make2D = (gSize) => {
    const g = new Float32Array(gSize * gSize);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    return (u, v) => {
      const fx = (((u % 1) + 1) % 1) * gSize;
      const fy = (((v % 1) + 1) % 1) * gSize;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = (x0 + 1) % gSize;
      const y1 = (y0 + 1) % gSize;
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const n00 = g[y0 * gSize + x0];
      const n10 = g[y0 * gSize + x1];
      const n01 = g[y1 * gSize + x0];
      const n11 = g[y1 * gSize + x1];
      return (n00 + (n10 - n00) * sx) + ((n01 + (n11 - n01) * sx) - (n00 + (n10 - n00) * sx)) * sy;
    };
  };
  const nA = make2D(N);
  const nB = make2D(N * 2);
  const nC = make2D(N * 4);
  const fbm2 = (u, v) => nA(u, v) * 0.52 + nB(u, v) * 0.30 + nC(u, v) * 0.18;

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const d = img.data;

  for (let py = 0; py < size; py++) {
    const ny = (py / (size - 1)) * 2 - 1;
    for (let px = 0; px < size; px++) {
      const nx = (px / (size - 1)) * 2 - 1;
      // Tilted elliptical projection
      const rx = nx * 0.92 + ny * 0.32;
      const ry = (ny * 0.92 - nx * 0.32) * 1.42;
      const r = Math.hypot(rx, ry);
      if (r >= 1) continue;

      const ang = Math.atan2(ry, rx);
      const env = Math.pow(clamp(1 - r, 0, 1), 1.65);
      const turb = fbm2(rx * 1.4 + 0.5, ry * 1.4 + 0.5);
      const fine = fbm2(rx * 3.8 + 0.2, ry * 3.8 + 0.7);

      // Continuous logarithmic 2-arm + secondary spur spiral
      const logR = Math.log(r + 0.055);
      const phase1 = 2 * ang - 5.4 * logR + (turb - 0.5) * 2.2;
      const phase2 = 2 * ang - 5.4 * logR - 0.55 + (fine - 0.5) * 1.6;
      const arm = Math.pow(0.5 + 0.5 * Math.cos(phase1), 2.4) * 0.75 + Math.pow(0.5 + 0.5 * Math.cos(phase2), 3.5) * 0.35;

      // Sharp dark dust lane along inner edge of arms
      const dustPhase = 2 * ang - 5.4 * logR - 0.75 + (turb - 0.5) * 2.4;
      const dustLane = Math.pow(0.5 + 0.5 * Math.cos(dustPhase), 5.0) * clamp((r - 0.06) * 4, 0, 1) * clamp((fine - 0.25) * 1.5, 0, 1);

      // Core bulge + arm glow + H-II crimson knots + blue outer rim
      const core = Math.exp(-r * 6.8) * 1.25 + Math.exp(-r * 2.6) * 0.42;
      const armDensity = arm * env * (0.45 + 0.55 * fine) * (1 - dustLane * 0.78);
      const total = clamp(core + armDensity * 0.95, 0, 1.35);

      const h2Knot = Math.pow(clamp((fine - 0.55) * 2.3, 0, 1), 1.5) * arm * env;
      const outerBlue = clamp((r - 0.32) * 1.6, 0, 1) * armDensity;

      const red = clamp(total * 245 + h2Knot * 95 - outerBlue * 40, 0, 255);
      const green = clamp(core * 215 + armDensity * 92 + h2Knot * 18 + outerBlue * 48, 0, 255);
      const blue = clamp(core * 175 + armDensity * 78 + outerBlue * 145, 0, 255);
      const alpha = clamp((core * 1.15 + armDensity * 0.95 + env * 0.16) * 255, 0, 255);

      const idx = (py * size + px) * 4;
      d[idx] = red;
      d[idx + 1] = green;
      d[idx + 2] = blue;
      d[idx + 3] = alpha;
    }
  }
  g.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function initRaceWebglBg(canvas) {
  if (initialized) return true;
  if (webglFailed) return false;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#030104');

    camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 50000);

    const domeGeo = new THREE.SphereGeometry(20000, 48, 24);
    const domeMat = new THREE.MeshBasicMaterial({
      color: '#060a14',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    skyDome = new THREE.Mesh(domeGeo, domeMat);
    scene.add(skyDome);

    if (!cachedOrbitCubeTex) cachedOrbitCubeTex = makeOrbitCubeTexture();
    const boxGeo = new THREE.BoxGeometry(36000, 36000, 36000);
    const boxMat = new THREE.ShaderMaterial({
      uniforms: { uSky: { value: cachedOrbitCubeTex } },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform samplerCube uSky;
        varying vec3 vDir;
        void main() {
          gl_FragColor = textureCube(uSky, normalize(vDir));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    orbitSkyBox = new THREE.Mesh(boxGeo, boxMat);
    orbitSkyBox.visible = false;
    scene.add(orbitSkyBox);

    if (!cachedGalaxyTex) cachedGalaxyTex = makeSpiralGalaxyTexture();
    const galGeo = new THREE.PlaneGeometry(9200, 9200);
    const galMat = new THREE.MeshBasicMaterial({
      map: cachedGalaxyTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    heroGalaxyMesh = new THREE.Mesh(galGeo, galMat);
    heroGalaxyMesh.position.set(9200, 3800, -11200);
    heroGalaxyMesh.lookAt(0, 0, 0);
    heroGalaxyMesh.visible = false;
    scene.add(heroGalaxyMesh);

    initialized = true;
    return true;
  } catch (err) {
    console.warn('WebGL race background fallback:', err);
    webglFailed = true;
    return false;
  }
}

function syncSkyDome() {
  const { race } = state;
  const route = race.kind === 'duel' ? 'duel' : race.kind === 'orbit' ? 'orbit' : 'star';
  const img = route === 'duel' && state.duelSky ? state.duelSky : state.starSky;
  const imgReady = route === 'orbit' ? true : isCanvasOrLoadedImage(img);
  const key = `${route}:${imgReady}`;
  if (key === lastDomeKey) return;
  lastDomeKey = key;

  if (route === 'orbit') {
    skyDome.visible = false;
    orbitSkyBox.visible = true;
    heroGalaxyMesh.visible = true;
  } else {
    orbitSkyBox.visible = false;
    heroGalaxyMesh.visible = false;
    skyDome.visible = true;
    if (imgReady) {
      const tex = new THREE.CanvasTexture(img);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.repeat.set(3, 1);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      skyDome.material.color.set('#ffffff');
      skyDome.material.map = tex;
      skyDome.material.needsUpdate = true;
    }
  }
}

export function renderWebglRaceBg() {
  const canvas = $('raceWebgl');
  if (!canvas) return false;
  if (!initRaceWebglBg(canvas)) return false;

  const { W, H, yaw, pitch, phase, race, player, finishFilm, elapsed } = state;
  if (W !== lastW || H !== lastH) {
    lastW = W;
    lastH = H;
    renderer.setSize(W, H, false);
  }

  const speedRatio = phase === 'race' ? clamp((player.v * 3.6 - 480) / 420, 0, 1) : 0;
  const baseFocal = Math.min(H * 0.91, W * 1.06);
  const dynamicFocal = baseFocal * (1 - 0.13 * speedRatio);
  let cYaw = yaw;
  let cPitch = pitch;
  let focal = dynamicFocal;
  let fy = H * 0.57;

  if (phase === 'countdown' && !reducedMotionQuery?.matches) {
    const t = smooth(clamp(elapsed / 3, 0, 1));
    cYaw = yaw + 0.28 * t;
    cPitch = pitch + 0.16 * t;
  } else if (phase === 'result' && finishFilm) {
    const age = finishFilm.age || 0;
    cYaw = reducedMotionQuery?.matches ? yaw : yaw + Math.sin(age * 0.42) * 0.32 + Math.min(age, 12) * 0.06;
    cPitch = reducedMotionQuery?.matches ? pitch : pitch + Math.sin(age * 0.55) * 0.05;
    focal = Math.min(H * 0.8, W * 0.76);
    fy = H * 0.69;
  }

  syncSkyDome();

  const px = player.x * LANE;
  const py = player.y * LEVEL;
  let camX = px;
  let camY = py;
  let camZ = 0;
  let worldYaw = cYaw;

  if (race.kind === 'orbit') {
    const R_ORBIT = 3200;
    const a = (TAU * player.z) / Math.max(1, race.length);
    camX = -R_ORBIT * Math.cos(a) + px;
    camZ = -R_ORBIT * Math.sin(a);
    worldYaw = cYaw - a;
  } else {
    const progress = clamp(player.z / Math.max(1, race.length), 0, 1);
    camZ = (progress - 0.5) * 12000;
  }

  camera.aspect = W / Math.max(1, H);
  camera.fov = (2 * Math.atan(H / (2 * focal)) * 180) / Math.PI;
  camera.setViewOffset(W, H, 0, -(fy - H * 0.5), W, H);
  camera.updateProjectionMatrix();
  camera.position.set(camX, camY, camZ);
  camera.lookAt(
    camX - Math.sin(worldYaw) * Math.cos(cPitch),
    camY - Math.sin(cPitch),
    camZ - Math.cos(worldYaw) * Math.cos(cPitch)
  );

  renderer.render(scene, camera);
  return true;
}
