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
let orbitVolumetricGroup = null;
let lastDomeKey = '';
let cachedOrbitCubeTex = null;
let cachedGalaxyTex = null;
let cachedPillarTex = null;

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
    noise3(x * 2.1, y * 2.1, z * 2.1) * 0.46 +
    noise3(x * 4.3 + 7.1, y * 4.3 + 3.7, z * 4.3 + 11.3) * 0.27 +
    noise3(x * 8.9 + 13.4, y * 8.9 + 19.2, z * 8.9 + 5.9) * 0.17 +
    noise3(x * 18.2 + 23.1, y * 18.2 + 2.8, z * 18.2 + 14.7) * 0.10;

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

        // 3D domain-warped cosmic nebula with sharp sculpted dust rifts & ionized violet heart
        const wx = fbm3(dx + 1.3, dy + 2.7, dz + 0.9) - 0.5;
        const wy = fbm3(dx + 5.1, dy + 0.4, dz + 3.8) - 0.5;
        const wz = fbm3(dx + 2.9, dy + 6.2, dz + 1.7) - 0.5;
        const qx = dx + wx * 0.46;
        const qy = dy + wy * 0.46;
        const qz = dz + wz * 0.46;

        const base = fbm3(qx, qy, qz);
        const ridge = 1 - Math.abs(fbm3(qx * 2.1 + 4.2, qy * 2.1 + 1.1, qz * 2.1 + 7.5) * 2 - 1);
        const dust = fbm3(qx * 1.45 + 8.3, qy * 1.45 + 2.4, qz * 1.45 + 6.1);
        const ion = fbm3(dx * 1.15 + 3.6, dy * 1.15 + 9.2, dz * 1.15 + 4.4);

        const latBand = 0.40 + 0.60 * Math.exp(-Math.pow(dy / 0.68, 2));
        const cloud = smooth((base - 0.30) * 1.95) * latBand;
        const filament = Math.pow(clamp(ridge, 0, 1), 3.4) * cloud;
        // Steep dust contour for crisp silhouettes (not mushy gradient)
        const dustMask = smooth((dust - 0.44) * 5.2) * 0.92;
        const rim = Math.exp(-Math.pow((dust - 0.45) / 0.032, 2)) * cloud;
        const net = cloud * (1 - dustMask);
        const bluePocket = Math.pow(clamp((ion - 0.54) * 2.8, 0, 1), 1.8) * net;
        // Subtle deep cosmic blue-indigo glow in parts of the dark voids
        const voidBlueNoise = fbm3(dx * 0.9 + 6.1, dy * 0.9 + 1.9, dz * 0.9 + 8.4);
        const voidBlue = smooth((voidBlueNoise - 0.43) * 3.2) * (0.45 + 0.55 * ion) * (1 - clamp(net * 2.2, 0, 1));

        const idx = (py * size + px) * 4;
        d[idx] = clamp(2 + net * 165 + filament * 140 + rim * 125 - bluePocket * 40 + voidBlue * 10, 0, 255);
        d[idx + 1] = clamp(1 + net * 14 + filament * 52 + rim * 54 + bluePocket * 62 + voidBlue * 26, 0, 255);
        d[idx + 2] = clamp(3 + net * 24 + filament * 24 + rim * 22 + bluePocket * 150 + voidBlue * 62, 0, 255);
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

// Sculpted volumetric dust pillar / ionization front texture for 3D parallax layers
function makeDustPillarTexture() {
  const size = 1024;
  const N = 32;
  let seed = 0x3b8c91a7;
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
  const nD = make2D(N * 8);
  const fbm = (u, v) => nA(u, v) * 0.45 + nB(u, v) * 0.28 + nC(u, v) * 0.17 + nD(u, v) * 0.10;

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
      const r = Math.hypot(nx, ny);
      if (r >= 1) continue;

      const edgeFade = smooth(1 - r);
      const wx = fbm(nx * 0.8 + 0.5, ny * 0.8 + 0.5) - 0.5;
      const wy = fbm(nx * 0.8 + 0.2, ny * 0.8 + 0.9) - 0.5;
      const density = fbm(nx * 1.4 + wx * 0.45, ny * 1.4 + wy * 0.45);
      const fine = fbm(nx * 4.5 + wx * 0.2, ny * 4.5 + wy * 0.2);

      // Sculpted dark pillar body + razor-bright crimson/pink ionization rim
      const shape = density * 0.72 + (1 - r) * 0.34 - 0.52;
      const solid = smooth(shape * 9.5) * edgeFade;
      const rim = Math.exp(-Math.pow(shape / 0.038, 2)) * (0.55 + 0.45 * fine) * edgeFade;
      const mist = smooth((shape + 0.16) * 3.0) * 0.32 * edgeFade;

      const idx = (py * size + px) * 4;
      d[idx] = clamp(rim * 255 + mist * 165 + solid * 18, 0, 255);
      d[idx + 1] = clamp(rim * 95 + mist * 28 + solid * 3, 0, 255);
      d[idx + 2] = clamp(rim * 115 + mist * 52 + solid * 6, 0, 255);
      d[idx + 3] = clamp(Math.max(solid * 0.88, rim * 0.95, mist) * 255, 0, 255);
    }
  }
  g.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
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
      const rx = nx * 0.92 + ny * 0.32;
      const ry = (ny * 0.92 - nx * 0.32) * 1.42;
      const r = Math.hypot(rx, ry);
      if (r >= 1) continue;

      const ang = Math.atan2(ry, rx);
      const env = Math.pow(clamp(1 - r, 0, 1), 1.65);
      const turb = fbm2(rx * 1.4 + 0.5, ry * 1.4 + 0.5);
      const fine = fbm2(rx * 3.8 + 0.2, ry * 3.8 + 0.7);

      const logR = Math.log(r + 0.055);
      const phase1 = 2 * ang - 5.4 * logR + (turb - 0.5) * 2.2;
      const phase2 = 2 * ang - 5.4 * logR - 0.55 + (fine - 0.5) * 1.6;
      const arm = Math.pow(0.5 + 0.5 * Math.cos(phase1), 2.4) * 0.75 + Math.pow(0.5 + 0.5 * Math.cos(phase2), 3.5) * 0.35;

      const dustPhase = 2 * ang - 5.4 * logR - 0.75 + (turb - 0.5) * 2.4;
      const dustLane = Math.pow(0.5 + 0.5 * Math.cos(dustPhase), 5.0) * clamp((r - 0.06) * 4, 0, 1) * clamp((fine - 0.25) * 1.5, 0, 1);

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

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash31(i + vec3(0.0,0.0,0.0)), hash31(i + vec3(1.0,0.0,0.0)), f.x),
                mix(hash31(i + vec3(0.0,1.0,0.0)), hash31(i + vec3(1.0,1.0,0.0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0.0,0.0,1.0)), hash31(i + vec3(1.0,0.0,1.0)), f.x),
                mix(hash31(i + vec3(0.0,1.0,1.0)), hash31(i + vec3(1.0,1.0,1.0)), f.x), f.y),
            f.z
          );
        }

        void main() {
          vec3 dir = normalize(vDir);
          vec4 base = textureCube(uSky, dir);

          // Native-resolution 3D GPU turbulence for crisp nebula contours & glowing ionization rims
          float n1 = noise3(dir * 16.0);
          float n2 = noise3(dir * 38.0 + n1 * 1.6);
          float n3 = noise3(dir * 86.0 + n2 * 1.4);
          float detail = n1 * 0.48 + n2 * 0.32 + n3 * 0.20;

          float ridge = pow(1.0 - abs(n2 * 2.0 - 1.0), 4.5);
          float contour = smoothstep(0.28, 0.64, detail);
          float rim = exp(-pow((detail - 0.44) / 0.042, 2.0));

          float lum = dot(base.rgb, vec3(0.3, 0.5, 0.2));
          vec3 col = base.rgb * (0.62 + 0.78 * contour);
          col += base.rgb * ridge * 0.85;
          col += vec3(0.95, 0.32, 0.36) * rim * smoothstep(0.04, 0.26, lum) * 0.48;

          gl_FragColor = vec4(col, 1.0);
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

    // Volumetric 3D world-space dust-pillar layers inside the sphere for real parallax
    if (!cachedPillarTex) cachedPillarTex = makeDustPillarTexture();
    orbitVolumetricGroup = new THREE.Group();
    const pillarSpecs = [
      [-9200, 1200, -8200, 8800, 0.25],
      [7800, -1600, 8600, 9600, -0.45],
      [-2400, 2600, 10800, 8400, 0.65],
    ];
    for (const [px, py, pz, sz, rot] of pillarSpecs) {
      const pMat = new THREE.MeshBasicMaterial({
        map: cachedPillarTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        fog: false,
      });
      const pMesh = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), pMat);
      pMesh.position.set(px, py, pz);
      pMesh.lookAt(0, 0, 0);
      pMesh.rotateZ(rot);
      orbitVolumetricGroup.add(pMesh);
    }
    orbitVolumetricGroup.visible = false;
    scene.add(orbitVolumetricGroup);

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
    orbitVolumetricGroup.visible = true;
  } else {
    orbitSkyBox.visible = false;
    heroGalaxyMesh.visible = false;
    orbitVolumetricGroup.visible = false;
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
