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
let lastDomeKey = '';
let orbitPropsGroup = null;
let starPoints = null;

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function isCanvasOrLoadedImage(img) {
  return Boolean(img && (img instanceof HTMLCanvasElement || (img.complete && img.naturalWidth > 0)));
}

function makeStarTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 28);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.2, 'rgba(255,240,245,0.85)');
  grad.addColorStop(0.55, 'rgba(255,200,215,0.18)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Build Orbit Kyugianun 360° obsidian-crimson & rose-white nebula sky dome (IMG_9784 + IMG_9785)
function makeOrbitSkyTexture() {
  const w = 2048;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');

  // Deep obsidian-crimson base
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#040103');
  bg.addColorStop(0.35, '#120206');
  bg.addColorStop(0.55, '#1b0308');
  bg.addColorStop(0.8, '#0c0104');
  bg.addColorStop(1, '#030102');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  // Swirling scarlet & rose-white nebula clouds (IMG_9784)
  const blobs = [
    [0.22, 0.44, 0.24, 0.14, -0.35, 'rgba(185,12,32,0.52)'],
    [0.26, 0.48, 0.16, 0.08, -0.42, 'rgba(255,72,96,0.48)'],
    [0.29, 0.52, 0.10, 0.05, -0.38, 'rgba(255,215,225,0.42)'],
    [0.36, 0.62, 0.18, 0.10, -0.28, 'rgba(220,24,48,0.45)'],
    [0.40, 0.66, 0.10, 0.05, -0.32, 'rgba(255,228,236,0.38)'],
    [0.72, 0.42, 0.26, 0.15, 0.22, 'rgba(155,10,26,0.44)'],
    [0.76, 0.45, 0.13, 0.07, 0.18, 'rgba(240,52,72,0.34)'],
    [0.54, 0.34, 0.20, 0.11, 0.12, 'rgba(110,8,22,0.40)'],
    [0.10, 0.58, 0.18, 0.12, 0.25, 'rgba(130,10,28,0.36)'],
    [0.90, 0.54, 0.20, 0.12, -0.18, 'rgba(145,12,30,0.38)'],
  ];
  for (const [cx, cy, rx, ry, rot, col] of blobs) {
    g.save();
    g.translate(cx * w, cy * h);
    g.rotate(rot);
    g.scale(1, ry / rx);
    const r = rx * w;
    const rg = g.createRadialGradient(0, 0, r * 0.05, 0, 0, r);
    rg.addColorStop(0, col);
    rg.addColorStop(0.55, col.replace(/[\d.]+\)$/, '0.16)'));
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    g.restore();
  }

  // Crisp pinpoint background stars
  for (let i = 0; i < 950; i++) {
    const sx = ((i * 7919) % 2048);
    const sy = ((i * 6271) % 1024);
    const sz = (i % 9 === 0) ? 1.8 : (i % 3 === 0) ? 1.2 : 0.8;
    const alpha = 0.35 + ((i * 37) % 65) / 100;
    g.fillStyle = i % 11 === 0 ? `rgba(255,210,220,${alpha})` : `rgba(255,255,255,${alpha})`;
    g.beginPath();
    g.arc(sx, sy, sz, 0, TAU);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Build 3D hero planet surface texture: crimson oceans/continents, white clouds, night-side city lights (IMG_9787)
function makeHeroPlanetTextures() {
  const w = 1024;
  const h = 512;
  const diff = document.createElement('canvas');
  diff.width = w;
  diff.height = h;
  const dg = diff.getContext('2d');

  const base = dg.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#5a0812');
  base.addColorStop(0.3, '#b91224');
  base.addColorStop(0.5, '#d81b2e');
  base.addColorStop(0.7, '#9c0d1c');
  base.addColorStop(1, '#47060d');
  dg.fillStyle = base;
  dg.fillRect(0, 0, w, h);

  // Dark landmasses & crimson basins
  for (let i = 0; i < 65; i++) {
    const x = ((i * 173) % w);
    const y = 70 + ((i * 97) % (h - 140));
    const rx = 28 + (i % 7) * 18;
    const ry = 14 + (i % 5) * 10;
    const grad = dg.createRadialGradient(x, y, 2, x, y, rx);
    grad.addColorStop(0, i % 3 === 0 ? 'rgba(65,6,14,0.68)' : 'rgba(255,75,85,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    dg.fillStyle = grad;
    dg.beginPath();
    dg.ellipse(x, y, rx, ry, (i % 6) * 0.4, 0, TAU);
    dg.fill();
  }

  // White cloud wisps
  for (let i = 0; i < 42; i++) {
    const x = ((i * 251) % w);
    const y = 60 + ((i * 131) % (h - 120));
    const rx = 35 + (i % 5) * 22;
    const ry = 6 + (i % 3) * 4;
    const grad = dg.createRadialGradient(x, y, 1, x, y, rx);
    grad.addColorStop(0, 'rgba(255,245,248,0.52)');
    grad.addColorStop(1, 'rgba(255,245,248,0)');
    dg.fillStyle = grad;
    dg.beginPath();
    dg.ellipse(x, y, rx, ry, (i % 4) * 0.15 - 0.3, 0, TAU);
    dg.fill();
  }

  // Emissive night-side city lights cluster (IMG_9787)
  const em = document.createElement('canvas');
  em.width = w;
  em.height = h;
  const eg = em.getContext('2d');
  eg.fillStyle = '#000000';
  eg.fillRect(0, 0, w, h);
  for (let cIdx = 0; cIdx < 8; cIdx++) {
    const cx = w * 0.56 + ((cIdx * 83) % (w * 0.34));
    const cy = h * 0.28 + ((cIdx * 67) % (h * 0.44));
    for (let k = 0; k < 55; k++) {
      const lx = cx + Math.sin(k * 2.1 + cIdx) * (10 + (k % 34));
      const ly = cy + Math.cos(k * 1.7 + cIdx) * (8 + (k % 24));
      const r = k % 7 === 0 ? 1.7 : 0.9;
      eg.fillStyle = k % 4 === 0 ? 'rgba(255,215,130,0.92)' : 'rgba(255,165,70,0.75)';
      eg.beginPath();
      eg.arc(lx, ly, r, 0, TAU);
      eg.fill();
    }
  }

  const map = new THREE.CanvasTexture(diff);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const emissiveMap = new THREE.CanvasTexture(em);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.needsUpdate = true;
  return { map, emissiveMap };
}

function makeAtmosphereRimTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(256, 256, 175, 256, 256, 252);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.55, 'rgba(56,210,255,0.42)');
  grad.addColorStop(0.75, 'rgba(255,58,68,0.38)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildOrbitProps() {
  const grp = new THREE.Group();

  // Sun light for crisp 3D terminators on planets & asteroids
  const sun = new THREE.DirectionalLight('#ffd8d0', 2.4);
  sun.position.set(-1, 0.28, -0.35);
  grp.add(sun);
  const redFill = new THREE.AmbientLight('#450812', 0.45);
  grp.add(redFill);

  // 1. Hero 3D Planet (IMG_9787): crimson continents, clouds, night city lights, cyan-red rim
  const { map: pMap, emissiveMap: pEm } = makeHeroPlanetTextures();
  const heroMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2400, 48, 32),
    new THREE.MeshStandardMaterial({
      map: pMap,
      emissive: '#ffb86c',
      emissiveMap: pEm,
      emissiveIntensity: 0.9,
      roughness: 0.72,
      metalness: 0.08,
    })
  );
  heroMesh.position.set(-1800, -420, 5600);
  heroMesh.rotation.y = 0.7;
  grp.add(heroMesh);

  const rimHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeAtmosphereRimTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  rimHalo.position.copy(heroMesh.position);
  rimHalo.scale.set(5500, 5500, 1);
  grp.add(rimHalo);

  // 2. Secondary 3D Planet & Moon (IMG_9785)
  const secMat = new THREE.MeshStandardMaterial({
    color: '#d93848',
    roughness: 0.78,
    metalness: 0.05,
  });
  const secPlanet = new THREE.Mesh(new THREE.SphereGeometry(560, 32, 24), secMat);
  secPlanet.position.set(5200, 820, -2100);
  grp.add(secPlanet);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(185, 24, 18),
    new THREE.MeshStandardMaterial({ color: '#b56570', roughness: 0.85 })
  );
  moon.position.set(4450, 260, -2850);
  grp.add(moon);

  // 3. Distant rim-lit craggy asteroid cluster near hero planet (IMG_9786)
  const rockGeo = new THREE.DodecahedronGeometry(1, 1);
  const posAttr = rockGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const n = 1 + 0.24 * Math.sin(vx * 5.1 + vy * 3.7) * Math.cos(vz * 4.3);
    posAttr.setXYZ(i, vx * n, vy * n * 0.82, vz * n);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({ color: '#261015', roughness: 0.92, metalness: 0.12 });
  const rockPlacements = [
    [-3100, -680, 3850, 360],
    [-2650, -520, 4100, 210],
    [-1100, -780, 4250, 290],
    [-1450, -260, 4450, 120],
    [-2200, -140, 4550, 95],
    [-1850, -580, 4300, 145],
  ];
  for (const [rx, ry, rz, rs] of rockPlacements) {
    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.position.set(rx, ry, rz);
    rock.scale.setScalar(rs);
    rock.rotation.set(rx * 0.01, ry * 0.01, rz * 0.01);
    grp.add(rock);
  }

  return grp;
}

function initRaceWebglBg(canvas) {
  if (initialized) return true;
  if (webglFailed) return false;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#030104');

    camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 45000);

    const domeGeo = new THREE.SphereGeometry(20000, 48, 24);
    const domeMat = new THREE.MeshBasicMaterial({
      color: '#060a14',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    skyDome = new THREE.Mesh(domeGeo, domeMat);
    scene.add(skyDome);

    // Fixed volumetric 3D starfield with round soft-glow star sprite (no squares)
    const starCount = 1100;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = ((i * 0.61803398875) % 1) * 2 - 1;
      const phi = (i * 2.3999632297) % TAU;
      const r = 1100 + (((i * 7919) % 1000) / 1000) * 14000;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      starPos[i * 3] = r * s * Math.cos(phi);
      starPos[i * 3 + 1] = r * u * 0.7;
      starPos[i * 3 + 2] = r * s * Math.sin(phi);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      map: makeStarTexture(),
      color: '#fff4f6',
      size: 26,
      sizeAttenuation: true,
      transparent: true,
      alphaTest: 0.04,
      opacity: 0.85,
      depthWrite: false,
    });
    starPoints = new THREE.Points(starGeo, starMat);
    scene.add(starPoints);

    orbitPropsGroup = buildOrbitProps();
    orbitPropsGroup.visible = false;
    scene.add(orbitPropsGroup);

    initialized = true;
    return true;
  } catch (err) {
    console.warn('WebGL race background fallback:', err);
    webglFailed = true;
    return false;
  }
}

let cachedOrbitSkyTex = null;

function syncSkyDome() {
  const { race } = state;
  const route = race.kind === 'duel' ? 'duel' : race.kind === 'orbit' ? 'orbit' : 'star';
  const img = route === 'duel' && state.duelSky ? state.duelSky : state.starSky;
  const imgReady = route === 'orbit' ? true : isCanvasOrLoadedImage(img);
  const key = `${route}:${imgReady}`;
  if (key !== lastDomeKey) {
    lastDomeKey = key;
    if (route === 'orbit') {
      if (!cachedOrbitSkyTex) cachedOrbitSkyTex = makeOrbitSkyTexture();
      skyDome.material.color.set('#ffffff');
      skyDome.material.map = cachedOrbitSkyTex;
      skyDome.material.needsUpdate = true;
    } else if (imgReady) {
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
  orbitPropsGroup.visible = route === 'orbit';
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

  if (phase === 'countdown' && !reducedMotionQuery?.matches) {
    const t = smooth(clamp(elapsed / 3, 0, 1));
    cYaw = yaw + 0.28 * t;
    cPitch = pitch + 0.16 * t;
  } else if (phase === 'result' && finishFilm) {
    const age = finishFilm.age || 0;
    cYaw = reducedMotionQuery?.matches ? yaw : yaw + Math.sin(age * 0.42) * 0.32 + Math.min(age, 12) * 0.06;
    cPitch = reducedMotionQuery?.matches ? pitch : pitch + Math.sin(age * 0.55) * 0.05;
    focal = Math.min(H * 0.8, W * 0.76);
  }

  syncSkyDome();

  // Move the camera through 3D world space inside the fixed sphere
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
    camZ = R_ORBIT * Math.sin(a);
    worldYaw = cYaw - a;
  } else {
    const progress = clamp(player.z / Math.max(1, race.length), 0, 1);
    camZ = (progress - 0.5) * 12000;
  }

  camera.aspect = W / Math.max(1, H);
  camera.fov = (2 * Math.atan(H / (2 * focal)) * 180) / Math.PI;
  camera.updateProjectionMatrix();
  camera.position.set(camX, camY, camZ);
  camera.lookAt(
    camX + Math.sin(worldYaw) * Math.cos(cPitch),
    camY + Math.sin(cPitch),
    camZ - Math.cos(worldYaw) * Math.cos(cPitch)
  );

  renderer.render(scene, camera);
  return true;
}
