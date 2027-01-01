import * as THREE from '../../vendor/three/three.module.js';
import { TAU, clamp, mix, smooth } from '../core/math.js';
import { state } from '../core/state.js';
import { LANE, LEVEL } from '../data/constants.js';
import { getPlanetBastionMesh } from '../data/planetBastionMesh.js';
import { $ } from '../ui/dom.js';
import { createRaceTrackLayer } from './raceTrackWebgl.js';
import { createRaceShipsLayer } from './raceShipsWebgl.js';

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
let starSecondaryGalaxyMesh = null;
let starThirdGalaxyMesh = null;
let starDetailGroup = null;
let orbitNebulaGroup = null;
let orbitStarfield = null;
let planetBastionMesh = null;
let trackLayer = null;
let shipsLayer = null;
let rearCamera = null;
let lastRearCapture = -1;
let lastDomeKey = '';
const cachedCubeTex = {};
let cachedGalaxyTex = null;
let cachedStarGalaxyTex = null;
let cachedNebulaRoundTex = null;
let cachedNebulaWispTex = null;
let cachedStarTex = null;
let cachedPlanetTex = null;
let planetTexReady = false;
const backdropCache = new Map();
const planetReadyCallbacks = new Set();

export function isRacePlanetTexReady() {
  return planetTexReady;
}

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function isCanvasOrLoadedImage(img) {
  return Boolean(img && (img instanceof HTMLCanvasElement || (img.complete && img.naturalWidth > 0)));
}

// 3D periodic value noise (seamless across all 6 cube faces — zero pole pinching)
function makeOrbitCubeTexture(route = 'orbit') {
  if (cachedCubeTex[route]) return cachedCubeTex[route];
  const size = 512;
  const N = 32;
  let seed = route === 'star' ? 0x4b72e193 : route === 'duel' ? 0xd98a2f47 : 0x9e3779b9;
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

        const latBand = route === 'star'
          ? 0.36 + 0.64 * Math.exp(-Math.pow((dy * 0.82 - dx * 0.57) / 0.64, 2))
          : 0.40 + 0.60 * Math.exp(-Math.pow(dy / 0.68, 2));
        const cloud = smooth((base - 0.28) * (route === 'star' ? 1.85 : 1.95)) * latBand;
        const filament = Math.pow(clamp(ridge, 0, 1), route === 'star' ? 2.2 : 3.4) * cloud;
        const dustMask = route === 'star'
          ? smooth((dust - 0.38) * 2.1) * 0.62
          : smooth((dust - 0.44) * 5.2) * 0.92;
        const rim = route === 'star'
          ? Math.exp(-Math.pow((dust - 0.44) / 0.085, 2)) * cloud * 0.45
          : Math.exp(-Math.pow((dust - 0.45) / 0.032, 2)) * cloud;
        const net = cloud * (1 - dustMask);
        const ionPocket = Math.pow(clamp((ion - 0.52) * 2.8, 0, 1), 1.8) * net;
        const voidNoise = fbm3(dx * 0.9 + 6.1, dy * 0.9 + 1.9, dz * 0.9 + 8.4);
        const voidTint = smooth((voidNoise - 0.40) * 2.6) * (0.45 + 0.55 * ion) * (1 - clamp(net * 1.8, 0, 1));

        const idx = (py * size + px) * 4;
        if (route === 'star') {
          const tealPocket = Math.pow(clamp((0.48 - ion) * 2.6, 0, 1), 1.6) * net;
          d[idx] = clamp(3 + net * 18 + filament * 36 + rim * 42 + ionPocket * 58 + tealPocket * 16 + voidTint * 16, 0, 255);
          d[idx + 1] = clamp(6 + net * 102 + filament * 115 + rim * 120 + ionPocket * 68 + tealPocket * 135 + voidTint * 34, 0, 255);
          d[idx + 2] = clamp(14 + net * 192 + filament * 145 + rim * 150 + ionPocket * 145 + tealPocket * 105 + voidTint * 82, 0, 255);
        } else if (route === 'duel') {
          d[idx] = clamp(4 + net * 170 + filament * 150 + rim * 135 - ionPocket * 20 + voidTint * 14, 0, 255);
          d[idx + 1] = clamp(2 + net * 98 + filament * 112 + rim * 88 - ionPocket * 10 + voidTint * 20, 0, 255);
          d[idx + 2] = clamp(3 + net * 18 + filament * 32 + rim * 24 + ionPocket * 85 + voidTint * 48, 0, 255);
        } else {
          d[idx] = clamp(2 + net * 165 + filament * 140 + rim * 125 - ionPocket * 40 + voidTint * 10, 0, 255);
          d[idx + 1] = clamp(1 + net * 14 + filament * 52 + rim * 54 + ionPocket * 62 + voidTint * 26, 0, 255);
          d[idx + 2] = clamp(3 + net * 24 + filament * 24 + rim * 22 + ionPocket * 150 + voidTint * 62, 0, 255);
        }
        d[idx + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  });

  const cubeTex = new THREE.CubeTexture(canvases);
  cubeTex.colorSpace = THREE.SRGBColorSpace;
  cubeTex.needsUpdate = true;
  cachedCubeTex[route] = cubeTex;
  return cubeTex;
}

// Volumetric 3D nebula clouds placed directly along and around the Orbit track using the sketch PNGs
function buildOrbitNebulaGroup() {
  const loader = new THREE.TextureLoader();
  if (!cachedNebulaRoundTex) {
    cachedNebulaRoundTex = loader.load('./assets/images/nebula-round.png');
    cachedNebulaRoundTex.colorSpace = THREE.SRGBColorSpace;
  }
  if (!cachedNebulaWispTex) {
    cachedNebulaWispTex = loader.load('./assets/images/nebula-wisp.png');
    cachedNebulaWispTex.colorSpace = THREE.SRGBColorSpace;
  }

  const group = new THREE.Group();
  let seed = 0x7a4d2c91;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const palette = ['#ff4842', '#ff6e54', '#e82d4d', '#ff9266', '#d8386a', '#ff584a'];
  const R_ORBIT = 3200;

  // 1. Clouds placed dead-center on the orbital path so the player flies straight through them
  for (let i = 0; i < 12; i++) {
    const a = 0.08 + (i / 12) * (TAU - 0.14) + (rand() - 0.5) * 0.08;
    const r = R_ORBIT + (rand() - 0.5) * 90;
    const x = -r * Math.cos(a);
    const z = -r * Math.sin(a);
    const y = (rand() - 0.5) * 90;

    const isWisp = rand() < 0.55;
    const tex = isWisp ? cachedNebulaWispTex : cachedNebulaRoundTex;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: palette[Math.floor(rand() * palette.length)],
      transparent: true,
      opacity: 0.06 + rand() * 0.05,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      rotation: rand() * TAU,
    });
    const sprite = new THREE.Sprite(mat);
    const baseScale = isWisp ? 1400 + rand() * 800 : 1150 + rand() * 700;
    sprite.scale.set(baseScale * (isWisp ? 1.25 : 1.0), baseScale, 1);
    sprite.position.set(x, y, z);
    sprite.userData.colorIdx = Math.floor(rand() * palette.length);
    sprite.userData.orbitPos = [x, y, z];
    sprite.userData.linearPos = [(rand() - 0.5) * 260, (rand() - 0.5) * 140, -5600 + (i / 11) * 11200];
    group.add(sprite);
  }

  // 2. Larger volumetric nebula clouds framing the surrounding space around the track
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + rand() * 0.25;
    const r = 4800 + rand() * 3800;
    const x = -r * Math.cos(a);
    const z = -r * Math.sin(a);
    const y = (rand() - 0.5) * 3200;

    const isWisp = rand() < 0.5;
    const tex = isWisp ? cachedNebulaWispTex : cachedNebulaRoundTex;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: palette[Math.floor(rand() * palette.length)],
      transparent: true,
      opacity: 0.05 + rand() * 0.04,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      rotation: rand() * TAU,
    });
    const sprite = new THREE.Sprite(mat);
    const s = 2600 + rand() * 2000;
    sprite.scale.set(s * (isWisp ? 1.3 : 1.0), s, 1);
    sprite.position.set(x, y, z);
    sprite.userData.colorIdx = Math.floor(rand() * palette.length);
    sprite.userData.orbitPos = [x, y, z];
    sprite.userData.linearPos = [(i % 2 === 0 ? -1 : 1) * (2400 + rand() * 2600), (rand() - 0.5) * 2600, -5200 + (i / 7) * 10400];
    group.add(sprite);
  }

  return group;
}

// Circular radial-gradient star texture (zero square point sprites)
function getStarPointTexture() {
  if (cachedStarTex) return cachedStarTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.28, 'rgba(255,255,255,0.75)');
  rg.addColorStop(0.65, 'rgba(255,255,255,0.16)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  cachedStarTex = new THREE.CanvasTexture(c);
  cachedStarTex.colorSpace = THREE.SRGBColorSpace;
  return cachedStarTex;
}

// 3D world-space distant starfield with sequential twinkling across the black cosmos
function buildOrbitStarfield() {
  const count = 3400;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);

  let seed = 0x2f6e2b11;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    const a = rand() * TAU;
    const dist = 9500 + rand() * 9000;
    // Uniform-ish spherical distribution across the full sky
    const u = rand() * 2 - 1;
    const elev = Math.asin(u * 0.96);
    const rXZ = dist * Math.cos(elev);
    pos[i * 3] = rXZ * Math.cos(a);
    pos[i * 3 + 1] = dist * Math.sin(elev);
    pos[i * 3 + 2] = rXZ * Math.sin(a);

    // Larger distant pinpoint sizes (with occasional bright hero stars)
    sizes[i] = rand() > 0.92 ? 44 + rand() * 24 : 20 + rand() * 18;
    // Sequential wave phase + slight individual offset
    phases[i] = a * 2.0 + elev * 1.5 + rand() * 3.2;
    speeds[i] = 1.6 + rand() * 2.6;

    const tint = rand();
    const bright = 0.54 + rand() * 0.38;
    if (tint < 0.28) {
      col[i * 3] = 0.72 * bright;
      col[i * 3 + 1] = 0.86 * bright;
      col[i * 3 + 2] = 1.0 * bright;
    } else if (tint < 0.56) {
      col[i * 3] = 1.0 * bright;
      col[i * 3 + 1] = 0.88 * bright;
      col[i * 3 + 2] = 0.70 * bright;
    } else if (tint < 0.74) {
      col[i * 3] = 1.0 * bright;
      col[i * 3 + 1] = 0.74 * bright;
      col[i * 3 + 2] = 0.78 * bright;
    } else {
      col[i * 3] = 1.0 * bright;
      col[i * 3 + 1] = 0.98 * bright;
      col[i * 3 + 2] = 0.96 * bright;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uHeight: { value: 720 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uHeight;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.08 + 0.92 * smoothstep(-0.35, 0.88, sin(uTime * aSpeed + aPhase));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(aSize * uHeight / max(1.0, -mvPosition.z), 1.2, 6.2);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d) * 2.0;
        if (r > 1.0) discard;
        float glow = exp(-r * r * 6.8);
        gl_FragColor = vec4(vColor * glow * vTwinkle, glow * vTwinkle);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  return new THREE.Points(geo, mat);
}

// Crimson Orbit Bastion 3D planetoid positioned on the left when looking forward at race start
function buildPlanetBastion() {
  const { coords, norms, uvs, faces } = getPlanetBastionMesh();
  const nVerts = coords.length / 3;
  const pos = new Float32Array(nVerts * 3);
  const nrm = new Float32Array(nVerts * 3);
  const uvArr = new Float32Array(nVerts * 2);
  for (let i = 0; i < nVerts; i++) {
    pos[i * 3] = coords[i * 3] / 2000;
    pos[i * 3 + 1] = coords[i * 3 + 1] / 2000;
    pos[i * 3 + 2] = coords[i * 3 + 2] / 2000;
    nrm[i * 3] = norms[i * 3] / 127;
    nrm[i * 3 + 1] = norms[i * 3 + 1] / 127;
    nrm[i * 3 + 2] = norms[i * 3 + 2] / 127;
    uvArr[i * 2] = uvs[i * 2] / 65535;
    uvArr[i * 2 + 1] = uvs[i * 2 + 1] / 65535;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(faces), 1));

  if (!cachedPlanetTex) {
    cachedPlanetTex = new THREE.TextureLoader().load('./assets/images/planet-bastion.jpg', () => {
      planetTexReady = true;
      for (const key of Array.from(backdropCache.keys())) {
        if (key.startsWith('orbit:')) backdropCache.delete(key);
      }
      for (const cb of planetReadyCallbacks) {
        try {
          cb();
        } catch {}
      }
    });
    cachedPlanetTex.colorSpace = THREE.SRGBColorSpace;
  }

  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: cachedPlanetTex } },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(vViewDir);
        vec3 tex = texture2D(uMap, vUv).rgb;

        vec3 keyDir = normalize(vec3(0.75, 0.45, 0.50));
        vec3 fillDir = normalize(vec3(-0.75, -0.35, -0.55));
        float diffKey = max(0.0, dot(N, keyDir));
        float diffFill = max(0.0, dot(N, fillDir));

        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fres = 1.0 - ndv;
        float rim = fres * fres * fres;

        vec3 lit = tex * (vec3(0.10, 0.08, 0.16) + vec3(1.12, 0.86, 0.78) * diffKey + vec3(0.24, 0.52, 0.98) * diffFill * 0.65);
        // Blue environmental rim glow + subtle nebula haze blend
        lit += vec3(0.28, 0.66, 1.0) * rim * (0.58 + 0.55 * diffFill + 0.25 * diffKey);
        lit = mix(lit, vec3(0.10, 0.05, 0.14), 0.18 + 0.14 * fres);

        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const group = new THREE.Group();
  group.position.set(-5200, 440, -6800);

  const haloMat = new THREE.SpriteMaterial({
    map: getStarPointTexture(),
    color: '#4a8cff',
    transparent: true,
    opacity: 0.26,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.set(6600, 6600, 1);
  group.add(halo);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.setScalar(2300);
  mesh.rotation.set(0.18, 0.55, -0.12);
  group.add(mesh);

  return group;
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

// Ultra-detailed tilted spiral galaxy with resolved star-cluster arms, dark dust lanes, and bright golden core
function makeStarSpiralGalaxyTexture() {
  const size = 1024;
  const N = 32;
  let seed = 0x8d41f92b;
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
  const fbm2 = (u, v) => nA(u, v) * 0.44 + nB(u, v) * 0.28 + nC(u, v) * 0.18 + nD(u, v) * 0.10;

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const d = img.data;

  const cosT = 0.90;
  const sinT = 0.435;
  const tiltY = 2.12;

  for (let py = 0; py < size; py++) {
    const ny = (py / (size - 1)) * 2 - 1;
    for (let px = 0; px < size; px++) {
      const nx = (px / (size - 1)) * 2 - 1;
      const rx = nx * cosT + ny * sinT;
      const ry = (ny * cosT - nx * sinT) * tiltY;
      const r = Math.hypot(rx, ry);
      if (r >= 1) continue;

      const ang = Math.atan2(ry, rx);
      const env = Math.pow(clamp(1 - r, 0, 1), 1.65);
      const turb = fbm2(rx * 1.8 + 0.3, ry * 1.8 + 0.8);
      const fine = fbm2(rx * 5.8 + 0.1, ry * 5.8 + 0.6);
      const micro = nD(rx * 11.4 + 0.4, ry * 11.4 + 0.2);

      const logR = Math.log(r + 0.042);
      const phase1 = 2 * ang - 6.6 * logR + (turb - 0.5) * 2.1;
      const phase2 = 2 * ang - 6.6 * logR - 0.65 + (fine - 0.5) * 1.7;
      const arm = Math.pow(0.5 + 0.5 * Math.cos(phase1), 2.8) * 0.86 + Math.pow(0.5 + 0.5 * Math.cos(phase2), 3.8) * 0.46;

      const dustPhase = 2 * ang - 6.6 * logR - 0.92 + (turb - 0.5) * 2.4;
      const dustLane = Math.pow(0.5 + 0.5 * Math.cos(dustPhase), 5.6) * clamp((r - 0.05) * 4.5, 0, 1) * clamp((fine - 0.18) * 1.7, 0, 1);

      const core = Math.exp(-r * 8.4) * 1.55 + Math.exp(-r * 3.4) * 0.44;
      const armDensity = arm * env * (0.36 + 0.68 * fine) * (0.65 + 0.55 * micro) * (1 - dustLane * 0.92);
      const cluster = Math.pow(clamp((fine * 0.6 + micro * 0.4 - 0.52) * 2.8, 0, 1), 2.2) * arm * env;

      const red = clamp(core * 255 + armDensity * 36 + cluster * 135, 0, 255);
      const green = clamp(core * 230 + armDensity * 142 + cluster * 205, 0, 255);
      const blue = clamp(core * 182 + armDensity * 248 + cluster * 255, 0, 255);
      const alpha = clamp((core * 1.25 + armDensity * 1.05 + env * 0.08) * 255, 0, 255);

      const idx = (py * size + px) * 4;
      d[idx] = red;
      d[idx + 1] = green;
      d[idx + 2] = blue;
      d[idx + 3] = alpha;
    }
  }
  g.putImageData(img, 0, 0);

  // Draw 3,600 crisp pinpoint stars & bright OB star-clusters along the spiral arms
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3600; i++) {
    const u = rand();
    const r = 0.05 + Math.pow(u, 0.72) * 0.88;
    const armIdx = i % 2;
    const logR = Math.log(r + 0.042);
    const spread = (rand() - 0.5) * (0.28 + r * 0.45);
    const ang = armIdx * Math.PI + 3.3 * logR + spread;
    const rx = r * Math.cos(ang);
    const ry = (r * Math.sin(ang)) / tiltY;
    const nx = rx * cosT - ry * sinT;
    const ny = rx * sinT + ry * cosT;
    const px = (nx * 0.5 + 0.5) * size;
    const py = (ny * 0.5 + 0.5) * size;
    if (px < 2 || px >= size - 2 || py < 2 || py >= size - 2) continue;

    const fade = clamp(1 - r, 0, 1);
    const bright = (0.35 + 0.65 * rand()) * (0.3 + 0.7 * fade);
    const isHero = rand() > 0.965;
    if (isHero) {
      const rad = 2.4 + rand() * 3.0;
      const rg = g.createRadialGradient(px, py, 0, px, py, rad);
      rg.addColorStop(0, `rgba(240, 250, 255, ${bright.toFixed(2)})`);
      rg.addColorStop(0.35, `rgba(96, 205, 255, ${(bright * 0.65).toFixed(2)})`);
      rg.addColorStop(1, 'rgba(30, 120, 255, 0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(px, py, rad, 0, Math.PI * 2);
      g.fill();
    } else {
      const sz = rand() > 0.8 ? 1.6 : 1.05;
      const tint = rand();
      g.fillStyle = tint < 0.25
        ? `rgba(255, 235, 195, ${bright.toFixed(2)})`
        : tint < 0.7
          ? `rgba(175, 232, 255, ${bright.toFixed(2)})`
          : `rgba(245, 250, 255, ${bright.toFixed(2)})`;
      g.fillRect(px, py, sz, sz);
    }
  }
  g.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Midground high-detail sculpted cosmic cliffs, backlit dust cores, open star clusters & blue/gold diffraction stars
function buildStarDetailGroup() {
  const group = new THREE.Group();
  let seed = 0x91c3e7a5;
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

  const makeCloudTex = (mode) => {
    const size = 512;
    const N = 24;
    const nA = make2D(N);
    const nB = make2D(N * 2);
    const nC = make2D(N * 4);
    const nD = make2D(N * 8);
    const fbm = (u, v) => nA(u, v) * 0.44 + nB(u, v) * 0.28 + nC(u, v) * 0.18 + nD(u, v) * 0.10;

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

        const wx = fbm(nx * 0.9 + 0.3, ny * 0.9 + 0.7) - 0.5;
        const wy = fbm(nx * 0.9 + 0.9, ny * 0.9 + 0.2) - 0.5;
        const u = nx * 1.15 + wx * 0.62;
        const v = ny * 1.15 + wy * 0.62;
        const f1 = fbm(u + 0.5, v + 0.5);
        const f2 = fbm(u * 2.6 + 0.2, v * 2.6 + 0.8);
        const micro = nD(u * 5.2 + 0.1, v * 5.2 + 0.4);
        const radial = Math.pow(clamp(1 - r, 0, 1), 1.65);

        const idx = (py * size + px) * 4;
        if (mode === 'cliff') {
          // IMG_0687 style: sculpted ionization cliff edge with deep sapphire gas & warm rose-gold ember pocket
          const curve = nx * 0.85 - ny * 0.32 + (f1 - 0.5) * 0.92 + (f2 - 0.5) * 0.38 + (micro - 0.5) * 0.14;
          const cliffBody = smooth((curve + 0.08) * 3.4) * radial;
          const ionFront = Math.exp(-Math.pow((curve - 0.04) / 0.065, 2)) * radial * (0.55 + 0.55 * micro);
          const emberMask = Math.exp(-Math.pow(Math.hypot(nx - 0.05, ny - 0.32) / 0.34, 2)) * cliffBody;
          const alpha = clamp((cliffBody * 0.82 + ionFront * 0.95) * 230, 0, 255);
          d[idx] = clamp(12 + cliffBody * 28 + ionFront * 175 + emberMask * 110, 0, 255);
          d[idx + 1] = clamp(42 + cliffBody * 118 + ionFront * 230 + emberMask * 52, 0, 255);
          d[idx + 2] = clamp(98 + cliffBody * 195 + ionFront * 255 + emberMask * 24, 0, 255);
          d[idx + 3] = alpha;
        } else if (mode === 'backlit') {
          // IMG_0686 style: luminous ice-white/cyan core veiled by semi-translucent dark-sapphire dust tendrils
          const coreGlow = Math.exp(-r * 2.8) * 1.15 + Math.exp(-r * 1.5) * 0.45;
          const dustVeil = smooth((f1 * 0.62 + f2 * 0.38 - 0.42) * 3.2) * (0.55 + 0.45 * micro);
          const litEdge = Math.exp(-Math.pow((f1 * 0.62 + f2 * 0.38 - 0.43) / 0.055, 2)) * radial;
          const netGlow = coreGlow * (1 - dustVeil * 0.72) * radial;
          d[idx] = clamp(netGlow * 175 + litEdge * 95 + dustVeil * 8, 0, 255);
          d[idx + 1] = clamp(netGlow * 232 + litEdge * 185 + dustVeil * 26, 0, 255);
          d[idx + 2] = clamp(netGlow * 255 + litEdge * 235 + dustVeil * 68, 0, 255);
          d[idx + 3] = clamp((netGlow * 0.92 + dustVeil * radial * 0.72 + litEdge * 0.65) * 235, 0, 255);
        } else {
          // IMG_0684 style: soft sapphire starlight haze for dense open star cluster
          const haze = clamp((f1 * 0.65 + f2 * 0.35 - 0.22) * 1.35, 0, 1) * Math.pow(clamp(1 - r, 0, 1), 1.9);
          d[idx] = clamp(haze * 28, 0, 255);
          d[idx + 1] = clamp(haze * 95, 0, 255);
          d[idx + 2] = clamp(haze * 215, 0, 255);
          d[idx + 3] = clamp(haze * 145, 0, 255);
        }
      }
    }
    g.putImageData(img, 0, 0);

    // Embedded resolved pinpoint stars & warm-gold / ice-blue embers
    g.globalCompositeOperation = 'lighter';
    const starCount = mode === 'cluster' ? 680 : mode === 'cliff' ? 240 : 280;
    for (let i = 0; i < starCount; i++) {
      const a = rand() * TAU;
      const rr = Math.pow(rand(), mode === 'cluster' ? 0.62 : 0.75) * 0.86;
      const px = (0.5 + 0.5 * rr * Math.cos(a)) * size;
      const py = (0.5 + 0.5 * rr * Math.sin(a)) * size;
      const fade = clamp(1 - rr, 0, 1);
      const b = (0.35 + 0.65 * rand()) * (0.28 + 0.72 * fade);
      const tint = rand();
      if (mode === 'cliff' && tint < 0.35 && py > size * 0.45) {
        g.fillStyle = `rgba(255, 195, 155, ${b.toFixed(2)})`;
      } else if (tint < 0.24) {
        g.fillStyle = `rgba(255, 232, 185, ${b.toFixed(2)})`;
      } else if (tint < 0.68) {
        g.fillStyle = `rgba(165, 225, 255, ${b.toFixed(2)})`;
      } else {
        g.fillStyle = `rgba(248, 252, 255, ${b.toFixed(2)})`;
      }
      const sz = rand() > 0.86 ? 1.8 : 1.15;
      g.fillRect(px, py, sz, sz);
    }
    g.globalCompositeOperation = 'source-over';

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const makeDiffractionStarTex = () => {
    const s = 128;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(64, 64, 0, 64, 64, 56);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(0.14, 'rgba(215,244,255,0.92)');
    rg.addColorStop(0.36, 'rgba(96,195,255,0.34)');
    rg.addColorStop(1, 'rgba(14,165,233,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, s, s);
    for (const [w, h] of [[118, 2.2], [2.2, 118]]) {
      const lg = g.createLinearGradient(64 - w / 2, 64 - h / 2, 64 + w / 2, 64 + h / 2);
      lg.addColorStop(0, 'rgba(255,255,255,0)');
      lg.addColorStop(0.5, 'rgba(255,255,255,0.96)');
      lg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = lg;
      g.fillRect(64 - w / 2, 64 - h / 2, w, h);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const cliffTexA = makeCloudTex('cliff');
  const cliffTexB = makeCloudTex('cliff');
  const backlitTexA = makeCloudTex('backlit');
  const backlitTexB = makeCloudTex('backlit');
  const clusterTexA = makeCloudTex('cluster');
  const clusterTexB = makeCloudTex('cluster');
  const diffStarTex = makeDiffractionStarTex();

  // 1. IMG_0687 style: Sculpted ionization shock-front cliffs around the track
  const cliffSpecs = [
    [3200, -1100, -10400, 4600, 0.78, -0.22],
    [-4400, -1550, -10800, 4400, 0.72, 0.28],
    [5600, 950, -7600, 4600, 0.70, 0.15],
    [-5800, 850, -6800, 4600, 0.70, -0.18],
    [4800, -1100, -1800, 4400, 0.72, -0.30],
    [-5100, -1050, 1200, 4400, 0.70, 0.25],
  ];
  cliffSpecs.forEach(([x, y, z, scale, op, rot], idx) => {
    const mat = new THREE.SpriteMaterial({
      map: idx % 2 === 0 ? cliffTexA : cliffTexB,
      transparent: true,
      opacity: op,
      depthWrite: false,
      fog: false,
      rotation: rot,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(scale * 1.15, scale * 1.35, 1);
    group.add(sp);
  });

  // 2. IMG_0686 style: Backlit luminous nebula cores veiled by dark dust tendrils
  const backlitSpecs = [
    [1100, 1850, -11600, 4800, 0.62],
    [-2300, -1100, -9800, 4000, 0.48],
    [-4600, 650, -4200, 4500, 0.56],
    [4700, -350, 2600, 4400, 0.54],
  ];
  backlitSpecs.forEach(([x, y, z, scale, op], idx) => {
    const mat = new THREE.SpriteMaterial({
      map: idx % 2 === 0 ? backlitTexA : backlitTexB,
      transparent: true,
      opacity: op,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      rotation: (rand() - 0.5) * 0.8,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(scale * 1.2, scale, 1);
    group.add(sp);
  });

  // 3. IMG_0684 style: Dense open star-cluster clouds with hundreds of resolved stars
  const clusterSpecs = [
    [-2400, 1450, -9600, 3800, 0.88],
    [2500, 1100, -9800, 3600, 0.86],
    [-1200, -1450, -9200, 3400, 0.80],
    [4100, 1600, -5200, 3800, 0.84],
    [-4200, -800, -2600, 3800, 0.84],
    [2200, 1800, 2800, 3800, 0.82],
  ];
  clusterSpecs.forEach(([x, y, z, scale, op], idx) => {
    const mat = new THREE.SpriteMaterial({
      map: idx % 2 === 0 ? clusterTexA : clusterTexB,
      transparent: true,
      opacity: op,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      rotation: rand() * TAU,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(scale * 1.2, scale, 1);
    group.add(sp);
  });

  // 4. Crisp 4-point diffraction hero stars (both icy-blue and warm-gold like IMG_0684)
  const heroStarCoords = [
    [-3400, 1750, -9200, 440, '#cceeff'], [1650, 2150, -10400, 500, '#e0f4ff'],
    [-1350, 1150, -8800, 360, '#ffe3a8'], [2950, 820, -9500, 400, '#cceeff'],
    [-4700, -450, -8400, 420, '#ffe3a8'], [4900, 1450, -7800, 440, '#d8f3ff'],
    [-5500, 1250, -4200, 480, '#cceeff'], [5300, -820, -3600, 430, '#ffe3a8'],
    [-4100, -1100, 800, 390, '#d8f3ff'], [4500, 1300, 2200, 440, '#cceeff'],
    [-2300, 1900, 3800, 410, '#ffe3a8'], [1850, -1400, 4400, 370, '#d8f3ff'],
  ];
  for (const [x, y, z, sc, tint] of heroStarCoords) {
    const mat = new THREE.SpriteMaterial({
      map: diffStarTex,
      color: tint,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(sc, sc, 1);
    group.add(sp);
  }

  // 5. Midground 3D star-cluster points for parallax depth along the Star corridor
  const pCount = 680;
  const pPos = new Float32Array(pCount * 3);
  const pCol = new Float32Array(pCount * 3);
  const pSz = new Float32Array(pCount);
  const pPh = new Float32Array(pCount);
  const pSp = new Float32Array(pCount);
  for (let i = 0; i < pCount; i++) {
    const a = rand() * TAU;
    const rad = 2800 + rand() * 6800;
    pPos[i * 3] = rad * Math.cos(a);
    pPos[i * 3 + 1] = rad * Math.sin(a) * 0.72;
    pPos[i * 3 + 2] = -13000 + rand() * 19000;
    pSz[i] = rand() > 0.9 ? 46 + rand() * 22 : 20 + rand() * 18;
    pPh[i] = rand() * TAU;
    pSp[i] = 1.4 + rand() * 2.2;
    const t = rand();
    if (t < 0.24) {
      pCol[i * 3] = 1.0; pCol[i * 3 + 1] = 0.88; pCol[i * 3 + 2] = 0.72;
    } else if (t < 0.68) {
      pCol[i * 3] = 0.68; pCol[i * 3 + 1] = 0.90; pCol[i * 3 + 2] = 1.0;
    } else {
      pCol[i * 3] = 0.95; pCol[i * 3 + 1] = 0.98; pCol[i * 3 + 2] = 1.0;
    }
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('aColor', new THREE.BufferAttribute(pCol, 3));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSz, 1));
  pGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPh, 1));
  pGeo.setAttribute('aSpeed', new THREE.BufferAttribute(pSp, 1));
  const pMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uHeight: { value: 720 } },
    vertexShader: `
      uniform float uTime;
      uniform float uHeight;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.35 + 0.65 * smoothstep(-0.4, 0.85, sin(uTime * aSpeed + aPhase));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(aSize * uHeight / max(1.0, -mvPosition.z), 1.4, 7.5);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d) * 2.0;
        if (r > 1.0) discard;
        float glow = exp(-r * r * 7.5);
        gl_FragColor = vec4(vColor * glow * vTwinkle, glow * vTwinkle);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const pts = new THREE.Points(pGeo, pMat);
  group.userData.points = pts;
  group.add(pts);

  return group;
}

function initRaceWebglBg(canvas) {
  if (initialized) return true;
  if (webglFailed) return false;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.62;

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#030104');

    camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 50000);
    rearCamera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 50000);

    const domeGeo = new THREE.SphereGeometry(20000, 48, 24);
    const domeMat = new THREE.MeshBasicMaterial({
      color: '#060a14',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    skyDome = new THREE.Mesh(domeGeo, domeMat);
    scene.add(skyDome);

    const initCube = makeOrbitCubeTexture('orbit');
    const boxGeo = new THREE.BoxGeometry(36000, 36000, 36000);
    const boxMat = new THREE.ShaderMaterial({
      uniforms: {
        uSky: { value: initCube },
        uRimColor: { value: new THREE.Vector3(0.95, 0.34, 0.38) },
        uVoidTint: { value: new THREE.Vector3(0.16, 0.28, 0.52) },
        uTime: { value: 0 },
        uStarMode: { value: 0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform samplerCube uSky;
        uniform vec3 uRimColor;
        uniform vec3 uVoidTint;
        uniform float uTime;
        uniform float uStarMode;
        varying vec3 vDir;

        float hash31(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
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

        float fbm3(vec3 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 3; i++) {
            v += a * noise3(p);
            p = p * 2.07 + vec3(13.1, 7.7, 19.3);
            a *= 0.5;
          }
          return v;
        }

        float starLayer(vec3 d, float scale, float thresh) {
          vec3 p = d * scale;
          vec3 id = floor(p);
          vec3 f = fract(p) - 0.5;
          float h = hash31(id);
          if (h < thresh) return 0.0;
          vec3 j = vec3(hash31(id + 17.3), hash31(id + 41.7), hash31(id + 73.1)) - 0.5;
          vec3 diff = f - j * 0.55;
          float d2 = dot(diff, diff);
          float b = (h - thresh) / max(0.0001, 1.0 - thresh);
          float twinkle = 0.25 + 0.75 * smoothstep(-0.35, 0.90, sin(uTime * (1.3 + 2.5 * h) + h * 47.0));
          return exp(-d2 * 48.0) * (0.30 + 0.70 * b * b) * twinkle;
        }

        void main() {
          vec3 dir = normalize(vDir);
          vec4 base = textureCube(uSky, dir);

          // Native-resolution domain-warped 3D nebula filaments + fine cosmic dust (NaN-free)
          float wx = fbm3(dir * 3.8);
          float wy = fbm3(dir * 3.8 + vec3(5.2, 1.3, 8.1));
          vec3 q = vec3(wx, wy, (wx + wy) * 0.5);
          float f = fbm3(dir * 7.5 + q * 1.9);

          float r1 = max(0.0, 1.0 - abs(noise3(dir * 16.0 + q * 2.2) * 2.0 - 1.0));
          float r2 = max(0.0, 1.0 - abs(noise3(dir * 34.0 + q * 2.7) * 2.0 - 1.0));
          float r3 = max(0.0, 1.0 - abs(noise3(dir * 72.0 + q * 3.1) * 2.0 - 1.0));
          float wisps = (r1 * r1 * r1) * 0.44 + (r2 * r2 * r2) * 0.34 + (r3 * r3 * r3 * r3) * 0.22;

          // Granular cosmic dust break-up so clouds never look soft or airbrushed
          float grain = noise3(dir * 54.0 + q * 2.4) * 0.6 + noise3(dir * 112.0 + q * 3.2) * 0.4;
          float dustRift = smoothstep(0.28, 0.78, grain);

          float contour = smoothstep(0.26, 0.76, f);
          float edge = (f - 0.47) / 0.048;
          float rim = exp(-(edge * edge));

          float lum = dot(base.rgb, vec3(0.3, 0.5, 0.2));
          float cloudMask = smoothstep(0.04, 0.26, lum);

          vec3 col = base.rgb * (0.42 + 0.96 * contour) * (0.58 + 0.68 * dustRift);
          col += base.rgb * wisps * (0.48 + 0.92 * cloudMask) * (0.65 + 0.55 * dustRift);
          col += uRimColor * rim * cloudMask * (0.28 + 0.24 * dustRift);
          col += uVoidTint * wisps * (1.0 - cloudMask) * 0.14;
          if (uStarMode > 0.5) {
            float flow1 = fbm3(dir * 3.6 + q * 2.2);
            float flow2 = fbm3(dir * 8.4 + q * 2.8 + vec3(flow1 * 1.4, -flow1 * 1.1, flow1 * 0.8));
            float microGas = fbm3(dir * 22.0 + vec3(flow2 * 1.8, flow1 * 1.5, -flow2 * 1.3));
            float gas = smoothstep(0.22, 0.82, flow1 * 0.45 + flow2 * 0.35 + microGas * 0.20);

            float dustField = fbm3(dir * 5.2 + q * 1.6);
            float softDust = smoothstep(0.32, 0.88, dustField);
            float tealWave = smoothstep(0.32, 0.78, fbm3(dir * 4.2 + q * 1.5));

            vec3 deepSpace = vec3(0.010, 0.028, 0.082);
            vec3 sapphNeb = base.rgb * (0.55 + 0.75 * flow1) + vec3(0.02, 0.18, 0.48) * gas * (0.45 + 0.55 * cloudMask);
            vec3 cyanGas = vec3(0.16, 0.64, 0.98) * (gas * gas) * (0.35 + 0.65 * cloudMask) * 0.72;
            vec3 tealGas = vec3(0.04, 0.50, 0.54) * gas * tealWave * (0.30 + 0.70 * cloudMask) * 0.62;

            vec3 starNeb = sapphNeb + cyanGas + tealGas;
            starNeb = mix(starNeb, deepSpace + starNeb * 0.32, softDust * 0.64);
            col = starNeb + deepSpace * (1.0 - cloudMask) * 0.45;
            col *= 0.90;
          } else {
            col *= 0.55;
          }

          // Subtle twinkling pinpoint stars & galactic stardust
          float dustMask = smoothstep(0.06, 0.40, lum + wisps * 0.35);
          float s1 = starLayer(dir, 145.0, 0.91 - 0.12 * dustMask);
          float s2 = starLayer(dir + vec3(0.37, 0.71, 0.19), 290.0, 0.90 - 0.16 * dustMask);
          float s3 = starLayer(dir + vec3(0.61, 0.13, 0.83), 460.0, 0.93 - 0.16 * dustMask);
          float s4 = starLayer(dir + vec3(0.19, 0.53, 0.41), 720.0, 0.94 - 0.14 * dustMask);
          vec3 starCol1 = mix(vec3(0.85, 0.92, 1.0), vec3(1.0, 0.88, 0.82), hash31(floor(dir * 145.0)));
          vec3 starCol2 = mix(uRimColor * 0.75 + vec3(0.35), vec3(1.0, 0.94, 0.90), dustMask);
          float starBoost = uStarMode > 0.5 ? 1.45 : 1.0;
          col += starCol1 * s1 * 0.88 * starBoost;
          col += starCol2 * (s2 * 0.68 + s3 * 0.52 + s4 * 0.38 * uStarMode) * (0.45 + 0.78 * dustMask) * starBoost;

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
    if (!cachedStarGalaxyTex) cachedStarGalaxyTex = makeStarSpiralGalaxyTexture();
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

    const secGalGeo = new THREE.PlaneGeometry(7800, 7800);
    const secGalMat = new THREE.MeshBasicMaterial({
      map: cachedStarGalaxyTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    starSecondaryGalaxyMesh = new THREE.Mesh(secGalGeo, secGalMat);
    starSecondaryGalaxyMesh.position.set(6800, -1000, -15500);
    starSecondaryGalaxyMesh.lookAt(0, 0, -6000);
    starSecondaryGalaxyMesh.visible = false;
    scene.add(starSecondaryGalaxyMesh);

    const thirdGalGeo = new THREE.PlaneGeometry(8400, 8400);
    const thirdGalMat = new THREE.MeshBasicMaterial({
      map: cachedStarGalaxyTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    starThirdGalaxyMesh = new THREE.Mesh(thirdGalGeo, thirdGalMat);
    starThirdGalaxyMesh.position.set(-11800, -1200, -4800);
    starThirdGalaxyMesh.lookAt(0, 0, -6000);
    starThirdGalaxyMesh.visible = false;
    scene.add(starThirdGalaxyMesh);

    starDetailGroup = buildStarDetailGroup();
    starDetailGroup.visible = false;
    scene.add(starDetailGroup);

    orbitNebulaGroup = buildOrbitNebulaGroup();
    orbitNebulaGroup.visible = false;
    scene.add(orbitNebulaGroup);

    orbitStarfield = buildOrbitStarfield();
    orbitStarfield.visible = false;
    scene.add(orbitStarfield);

    planetBastionMesh = buildPlanetBastion();
    planetBastionMesh.visible = false;
    scene.add(planetBastionMesh);

    trackLayer = createRaceTrackLayer();
    trackLayer.root.visible = false;
    scene.add(trackLayer.root);

    shipsLayer = createRaceShipsLayer();
    shipsLayer.root.visible = false;
    scene.add(shipsLayer.root);

    initialized = true;
    return true;
  } catch (err) {
    console.warn('WebGL race background fallback:', err);
    webglFailed = true;
    return false;
  }
}

const ROUTE_PALETTES = {
  orbit: {
    rim: [0.95, 0.34, 0.38],
    voidTint: [0.16, 0.28, 0.52],
    nebula: ['#ff4842', '#ff6e54', '#e82d4d', '#ff9266', '#d8386a', '#ff584a'],
    galaxyTint: '#ffffff',
  },
  star: {
    rim: [0.28, 0.86, 1.0],
    voidTint: [0.14, 0.22, 0.56],
    nebula: ['#38bdf8', '#22d3ee', '#14b8a6', '#60a5fa', '#0ea5e9', '#67e8f9'],
    galaxyTint: '#e0f2fe',
  },
  duel: {
    rim: [1.0, 0.72, 0.22],
    voidTint: [0.14, 0.22, 0.42],
    nebula: ['#fbbf24', '#f59e0b', '#fb923c', '#fcd34d', '#d97706', '#fdba74'],
    galaxyTint: '#ffe0a3',
  },
};

function syncSkyDome(routeOverride = null) {
  const { race } = state;
  const route = routeOverride || (race.kind === 'duel' ? 'duel' : race.kind === 'orbit' ? 'orbit' : 'star');
  if (route === lastDomeKey) return;
  lastDomeKey = route;

  const theme = ROUTE_PALETTES[route];
  const isStar = route === 'star';
  const isOrbit = route === 'orbit';
  skyDome.visible = false;
  orbitSkyBox.visible = true;
  orbitSkyBox.material.uniforms.uSky.value = makeOrbitCubeTexture(route);
  orbitSkyBox.material.uniforms.uRimColor.value.set(...theme.rim);
  orbitSkyBox.material.uniforms.uVoidTint.value.set(...theme.voidTint);
  orbitSkyBox.material.uniforms.uStarMode.value = isStar ? 1.0 : 0.0;

  heroGalaxyMesh.visible = true;
  heroGalaxyMesh.material.map = isStar ? cachedStarGalaxyTex : cachedGalaxyTex;
  heroGalaxyMesh.material.color.set(theme.galaxyTint);
  heroGalaxyMesh.material.needsUpdate = true;
  if (isStar) {
    heroGalaxyMesh.position.set(-5600, 180, -14600);
    heroGalaxyMesh.scale.set(1.22, 1.22, 1);
    heroGalaxyMesh.lookAt(0, 0, -6000);
    heroGalaxyMesh.rotateZ(-0.22);
    starSecondaryGalaxyMesh.visible = true;
    starSecondaryGalaxyMesh.position.set(4200, -450, -14800);
    starSecondaryGalaxyMesh.scale.set(0.88, 0.88, 1);
    starSecondaryGalaxyMesh.lookAt(0, 0, -6000);
    starSecondaryGalaxyMesh.rotateZ(0.42);
    starThirdGalaxyMesh.visible = true;
    starThirdGalaxyMesh.position.set(-11800, -1200, -4800);
    starThirdGalaxyMesh.lookAt(0, 0, -6000);
    starThirdGalaxyMesh.rotateZ(0.32);
  } else {
    heroGalaxyMesh.position.set(9200, 3800, -11200);
    heroGalaxyMesh.scale.set(1, 1, 1);
    heroGalaxyMesh.lookAt(0, 0, 0);
    starSecondaryGalaxyMesh.visible = false;
    starThirdGalaxyMesh.visible = false;
  }

  orbitNebulaGroup.visible = true;
  for (const sprite of orbitNebulaGroup.children) {
    const idx = sprite.userData.colorIdx || 0;
    sprite.material.color.set(theme.nebula[idx % theme.nebula.length]);
    sprite.material.opacity = isStar ? 0.065 : 0.06;
    const p = isOrbit ? sprite.userData.orbitPos : sprite.userData.linearPos;
    if (p) sprite.position.set(p[0], p[1], p[2]);
  }

  orbitStarfield.visible = true;
  planetBastionMesh.visible = isOrbit;
}

export function renderWebglRaceBg() {
  const canvas = $('raceWebgl');
  if (!canvas) return false;
  if (!initRaceWebglBg(canvas)) return false;

  const { W, H, yaw, pitch, zoom = 1, phase, race, player, finishFilm, elapsed } = state;
  if (W !== lastW || H !== lastH) {
    lastW = W;
    lastH = H;
    renderer.setSize(W, H, false);
  }

  const px = player.x * LANE;
  const py = player.y * LEVEL;
  const followX = clamp(1 - (W / (W + H)) * 0.58, 0.56, 0.86);
  const speedRatio = phase === 'race' ? clamp((player.v * 3.6 - 480) / 420, 0, 1) : 0;
  const baseFocal = Math.min(H * 0.91, W * 1.06);
  const dynamicFocal = baseFocal * (1 - 0.13 * speedRatio);
  let shakeX = 0;
  let shakeY = 0;
  if (phase === 'race' && speedRatio > 0.35 && race.gas > 0 && !reducedMotionQuery?.matches) {
    const amp = (speedRatio - 0.35) * 0.15;
    shakeX = Math.sin(state.clock * 47) * amp;
    shakeY = Math.cos(state.clock * 59) * amp * 0.7;
  } else if (phase === 'wreck' && elapsed < 0.45 && !reducedMotionQuery?.matches) {
    const amp = (1 - elapsed / 0.45) * 0.45;
    shakeX = Math.sin(elapsed * 95) * amp;
    shakeY = Math.cos(elapsed * 113) * amp * 0.8;
  }
  let targetX = px * followX;
  let targetY = py * 0.73 + 0.9;
  if (race.kind !== 'orbit') {
    targetX = px - clamp(px - targetX, -4.8, 4.8);
    targetY = py + 0.9 - clamp(py + 0.9 - targetY, -3.2, 3.2);
  }

  let cYaw = yaw;
  let cPitch = pitch;
  let cDist = 11 * zoom;
  let focal = dynamicFocal;
  let fy = H * 0.57;

  if (phase === 'countdown' && !reducedMotionQuery?.matches) {
    const t = smooth(clamp(elapsed / 3, 0, 1));
    cYaw = yaw + 0.28 * t;
    cPitch = pitch + 0.16 * t;
    cDist = mix(11, 18.5, t) * zoom;
    targetY += 0.55 * t;
  } else if (phase === 'result' && finishFilm) {
    const age = finishFilm.age || 0;
    cYaw = reducedMotionQuery?.matches ? yaw : yaw + Math.sin(age * 0.42) * 0.32 + Math.min(age, 12) * 0.06;
    cPitch = reducedMotionQuery?.matches ? pitch : pitch + Math.sin(age * 0.55) * 0.05;
    cDist = W < H ? 30 : 21;
    targetX = px;
    targetY = py + 0.8;
    focal = Math.min(H * 0.8, W * 0.76);
    fy = H * 0.69;
  } else {
    targetX += shakeX;
    targetY += shakeY;
  }
  if (phase === 'countdown' && !reducedMotionQuery?.matches) {
    targetX += shakeX;
    targetY += shakeY;
  }

  syncSkyDome();
  if (orbitSkyBox && orbitSkyBox.visible) {
    orbitSkyBox.material.uniforms.uTime.value = reducedMotionQuery?.matches ? 0 : performance.now() * 0.001;
  }

  let camX = px;
  let camY = py;
  let camZ = 0;
  let trackYaw = 0;
  let worldYaw = cYaw;

  if (race.kind === 'orbit') {
    const R_ORBIT = 3200;
    const a = (TAU * player.z) / Math.max(1, race.length);
    camX = -R_ORBIT * Math.cos(a) + px;
    camZ = -R_ORBIT * Math.sin(a);
    trackYaw = -a;
    worldYaw = cYaw - a;
  } else {
    const progress = clamp(player.z / Math.max(1, race.length), 0, 1);
    camZ = (progress - 0.5) * 12000;
  }

  if (orbitStarfield && orbitStarfield.visible) {
    const tNow = reducedMotionQuery?.matches ? 0 : performance.now() * 0.001;
    const hPx = H * (renderer.getPixelRatio() || 1);
    orbitStarfield.material.uniforms.uTime.value = tNow;
    orbitStarfield.material.uniforms.uHeight.value = hPx;
    if (starDetailGroup && starDetailGroup.visible && starDetailGroup.userData.points) {
      starDetailGroup.userData.points.material.uniforms.uTime.value = tNow;
      starDetailGroup.userData.points.material.uniforms.uHeight.value = hPx;
    }
  }

  const placeTrackRelativeTo = (camWorldX, camWorldY, camWorldZ, localCamX, localCamY, localCamZ) => {
    const cosT = Math.cos(trackYaw);
    const sinT = Math.sin(trackYaw);
    const rx = localCamX * cosT + localCamZ * sinT;
    const rz = -localCamX * sinT + localCamZ * cosT;
    if (trackLayer) {
      trackLayer.root.visible = true;
      trackLayer.root.rotation.y = trackYaw;
      trackLayer.root.position.set(camWorldX - rx, camWorldY - localCamY, camWorldZ - rz);
    }
    if (shipsLayer) {
      shipsLayer.root.visible = true;
      shipsLayer.root.rotation.y = trackYaw;
      shipsLayer.root.position.set(camWorldX - rx, camWorldY - localCamY, camWorldZ - rz);
    }
  };

  const pr = renderer.getPixelRatio() || 1;

  // Capture backward-looking 3D WebGL view for the rear-view mirror
  const rearEl = $('rearCam');
  const hasRivals = race && (race.kind === 'orbit' || race.kind === 'duel');
  if (rearEl && hasRivals && !state.cleanRaceUI && phase === 'race' && state.clock - lastRearCapture >= 0.04) {
    lastRearCapture = state.clock;
    const rW = Math.min(W, rearEl.width || 320);
    const rH = Math.min(H, rearEl.height || 130);
    const rearYaw = trackYaw + Math.PI;
    const rearPitch = 0.04;
    const rearFocal = Math.min(rH * 0.91, rW * 1.06);
    rearCamera.aspect = rW / Math.max(1, rH);
    rearCamera.fov = (2 * Math.atan(rH / (2 * rearFocal)) * 180) / Math.PI;
    rearCamera.setViewOffset(rW, rH, 0, -(rH * 0.52 - rH * 0.5), rW, rH);
    rearCamera.updateProjectionMatrix();
    rearCamera.position.set(camX, py + 0.55, camZ);
    rearCamera.lookAt(
      camX - Math.sin(rearYaw) * Math.cos(rearPitch),
      py + 0.55 - Math.sin(rearPitch),
      camZ - Math.cos(rearYaw) * Math.cos(rearPitch)
    );
    placeTrackRelativeTo(camX, py + 0.55, camZ, px, py + 0.55, 1.9);
    if (trackLayer) trackLayer.update(rearFocal * pr, true);
    if (shipsLayer) shipsLayer.update(true);

    renderer.setViewport(0, 0, rW, rH);
    renderer.setScissor(0, 0, rW, rH);
    renderer.setScissorTest(true);
    renderer.render(scene, rearCamera);

    if (!state.rearBgCanvas) {
      state.rearBgCanvas = document.createElement('canvas');
    }
    if (state.rearBgCanvas.width !== rW || state.rearBgCanvas.height !== rH) {
      state.rearBgCanvas.width = rW;
      state.rearBgCanvas.height = rH;
    }
    const rCtx = state.rearBgCanvas.getContext('2d');
    const srcW = Math.round(rW * pr);
    const srcH = Math.round(rH * pr);
    rCtx.clearRect(0, 0, rW, rH);
    rCtx.drawImage(canvas, 0, canvas.height - srcH, srcW, srcH, 0, 0, rW, rH);

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
  }

  const cPitchCos = Math.cos(cPitch);
  const cPitchSin = Math.sin(cPitch);
  const cYawSin = Math.sin(cYaw);
  const cYawCos = Math.cos(cYaw);
  const localCamX = targetX + cDist * cPitchCos * cYawSin;
  const localCamY = targetY + cDist * cPitchSin;
  const localCamZ = -(2 - cDist * cPitchCos * cYawCos);
  placeTrackRelativeTo(camX, camY, camZ, localCamX, localCamY, localCamZ);
  if (trackLayer) trackLayer.update(focal * pr, false);
  if (shipsLayer) shipsLayer.update(false);

  camera.aspect = W / Math.max(1, H);
  camera.fov = (2 * Math.atan(H / (2 * focal)) * 180) / Math.PI;
  camera.setViewOffset(W, H, 0, -(fy - H * 0.5), W, H);
  camera.updateProjectionMatrix();
  camera.position.set(camX, camY, camZ);
  camera.lookAt(
    camX - Math.sin(worldYaw) * cPitchCos,
    camY - cPitchSin,
    camZ - Math.cos(worldYaw) * cPitchCos
  );

  renderer.render(scene, camera);
  state.webglTrackActive = true;
  state.webglShipsActive = true;
  return true;
}

export function captureRaceBackdrop(route = 'orbit', width = 1024, height = 512, onReady = null) {
  if (onReady && !planetTexReady) planetReadyCallbacks.add(onReady);
  const r = route === 'duel' ? 'duel' : route === 'star' ? 'star' : 'orbit';
  const key = `${r}:${width}x${height}`;
  const cached = backdropCache.get(key);
  if (cached) return cached;

  const canvas = $('raceWebgl');
  if (!canvas || !initRaceWebglBg(canvas)) return null;

  const prevPR = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  syncSkyDome(r);
  if (trackLayer) trackLayer.root.visible = false;

  if (orbitStarfield && orbitStarfield.visible) {
    orbitStarfield.material.uniforms.uTime.value = 0.4;
    orbitStarfield.material.uniforms.uHeight.value = height;
  }

  const camX = r === 'orbit' ? -3200 : 0;
  const camY = 0;
  const camZ = r === 'orbit' ? 0 : -6000;
  const yaw = r === 'orbit' ? 0.14 : 0;
  const pitch = 0.09;

  rearCamera.aspect = width / Math.max(1, height);
  rearCamera.fov = 52;
  rearCamera.clearViewOffset();
  rearCamera.updateProjectionMatrix();
  rearCamera.position.set(camX, camY, camZ);
  rearCamera.lookAt(
    camX - Math.sin(yaw) * Math.cos(pitch),
    camY - Math.sin(pitch),
    camZ - Math.cos(yaw) * Math.cos(pitch)
  );

  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, width, height);
  renderer.render(scene, rearCamera);

  const snap = document.createElement('canvas');
  snap.width = width;
  snap.height = height;
  snap.getContext('2d').drawImage(canvas, 0, 0, width, height);

  renderer.setPixelRatio(prevPR);
  lastW = -1;
  lastH = -1;
  lastDomeKey = '';

  if (r !== 'orbit' || planetTexReady) {
    backdropCache.set(key, snap);
  }
  return snap;
}

export function pickRaceMarketShop(clientX, clientY) {
  if (!trackLayer || !camera || !renderer) return null;
  return trackLayer.pickMarketShop(clientX, clientY, camera, renderer.domElement);
}

