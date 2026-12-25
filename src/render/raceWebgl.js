import * as THREE from '../../vendor/three/three.module.js';
import { TAU, clamp, mix, smooth } from '../core/math.js';
import { state } from '../core/state.js';
import {
  LANE,
  LEVEL,
  FORK_AT,
  GUARD_RADIUS,
  GUARD_AXIS_Y,
  getHangarBay,
} from '../data/constants.js';
import { hullXYZ, hullPanels, hullEnamel, hullOutlets, lowerSockets } from '../data/hullMesh.js';
import { getSportikMesh } from '../data/sportikMesh.js';
import { getAlpha2Mesh } from '../data/alpha2Mesh.js';
import { getAlpha3Mesh } from '../data/alpha3Mesh.js';
import { getRivalMesh } from '../data/rivalMeshes.js';
import { getRingMesh } from '../data/ringMesh.js';
import { laintWallet, equippedShipSkin } from '../game/economy.js';
import { $ } from '../ui/dom.js';
import { cameraAt } from './engine3d.js';
import { forkPoint, ringPoint } from './raceScene.js';

let renderer = null;
let scene = null;
let camera = null;
let initialized = false;
let webglFailed = false;
let lastW = 0;
let lastH = 0;

let skyMesh = null;
let lastSkyKey = '';

let playerGroup = null;
let lastPlayerKey = '';
const customGeoCache = new Map();

// Pools
const rivalPool = [];
const rivalGeoCache = [null, null, null];
const rivalMatCache = [null, null, null];

const ringPool = [];
let ringGeo = null;
let ringMat = null;

const lampPool = [];
let lampGeo = null;

const rockPool = [];
let rockGeo = null;
let rockMat = null;

const meteorPool = [];
let meteorGeo = null;
let meteorCoreMat = null;

const padPool = [];
let padGeo = null;
let padMat = null;

const trailPool = [];
let trailGeo = null;

const boxPool = [];
let boxGeo = null;

let guardLines = null;
let guardLineGeo = null;
let guardLineMat = null;
let guardWallMesh = null;
let guardWallGeo = null;
let guardWallMat = null;

let gateGroup = null;

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function buildIndexedGeo(cacheKey, meshData, scale = 1 / 2000) {
  if (customGeoCache.has(cacheKey)) return customGeoCache.get(cacheKey);
  const { coords, norms, uvs, faces } = meshData;
  const nVerts = coords.length / 3;
  const pos = new Float32Array(nVerts * 3);
  const nrm = new Float32Array(nVerts * 3);
  const uvArr = new Float32Array(nVerts * 2);
  for (let i = 0; i < nVerts; i++) {
    pos[i * 3] = coords[i * 3] * scale;
    pos[i * 3 + 1] = coords[i * 3 + 1] * scale;
    pos[i * 3 + 2] = coords[i * 3 + 2] * scale;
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
  customGeoCache.set(cacheKey, geo);
  return geo;
}

function buildAlpha1Geometry() {
  if (customGeoCache.has('alpha-1')) return customGeoCache.get('alpha-1');
  const pos = [];
  const uvs = [];
  const verts = [];
  for (let i = 0; i < hullXYZ.length; i += 3) {
    verts.push([hullXYZ[i] / 4000, hullXYZ[i + 1] / 4000, hullXYZ[i + 2] / 4000]);
  }
  for (let i = 0, tile = 0; i < hullPanels.byteLength; i += 9, tile++) {
    const k = [
      hullPanels.getUint16(i, true),
      hullPanels.getUint16(i + 2, true),
      hullPanels.getUint16(i + 4, true),
      hullPanels.getUint16(i + 6, true),
    ];
    const tx = (tile % 48) * 40 + 4.5;
    const ty = Math.floor(tile / 48) * 40 + 4.5;
    const qUV = [
      [tx / 2048, ty / 2048],
      [(tx + 31) / 2048, ty / 2048],
      [(tx + 31) / 2048, (ty + 31) / 2048],
      [tx / 2048, (ty + 31) / 2048],
    ];
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
      for (const idx of [a, b, c]) {
        const v = verts[k[idx]];
        pos.push(v[0], v[1], v[2]);
        uvs.push(qUV[idx][0], qUV[idx][1]);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  customGeoCache.set('alpha-1', geo);
  return geo;
}

function buildPlaceholderShipGroup(bayId) {
  const bay = getHangarBay(bayId);
  const variant = bay.num % 3;
  const spanScale = variant === 0 ? 1.07 : variant === 1 ? 0.92 : 1.0;
  const lenScale = variant === 1 ? 1.06 : 0.98;
  const accent = bay.accent || '#eab308';
  const group = new THREE.Group();
  const rim = [
    [0, 3.12 * lenScale],
    [0.54 * spanScale, 2.1 * lenScale],
    [1.18 * spanScale, 0.72],
    [1.76 * spanScale, -1.08],
    [1.58 * spanScale, -2.42],
    [0.72 * spanScale, -2.58],
    [-0.72 * spanScale, -2.58],
    [-1.58 * spanScale, -2.42],
    [-1.76 * spanScale, -1.08],
    [-1.18 * spanScale, 0.72],
    [-0.54 * spanScale, 2.1 * lenScale],
  ];
  const shape = new THREE.Shape();
  rim.forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
  shape.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.14, bevelSegments: 2 });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.24, 0);
  group.add(new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({ color: '#3b4454', metalness: 0.45, roughness: 0.42 })));
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.9 * spanScale, 0.06, 0.65),
    new THREE.MeshStandardMaterial({ color: accent, metalness: 0.35, roughness: 0.4 })
  );
  stripe.position.set(0, 0.4, 1.55 * lenScale);
  group.add(stripe);
  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.28, 1.55),
    new THREE.MeshStandardMaterial({ color: '#243b53', metalness: 0.65, roughness: 0.2 })
  );
  canopy.position.set(0, 0.46, 0.15);
  group.add(canopy);
  return group;
}

function initRaceWebgl(canvas) {
  if (initialized) return true;
  if (webglFailed) return false;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#04070c');

    camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.5, 2200);

    scene.add(new THREE.AmbientLight('#9cb4d8', 0.85));
    const dir = new THREE.DirectionalLight('#ffffff', 1.45);
    dir.position.set(18, 28, -22);
    scene.add(dir);
    const rim = new THREE.DirectionalLight('#67e8f9', 0.75);
    rim.position.set(-16, 10, 24);
    scene.add(rim);

    // Distant sky plane
    skyMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 4000),
      new THREE.MeshBasicMaterial({ color: '#ffffff', depthWrite: false, fog: false })
    );
    skyMesh.position.set(0, 120, 1400);
    skyMesh.rotation.y = Math.PI;
    scene.add(skyMesh);

    playerGroup = new THREE.Group();
    scene.add(playerGroup);

    // Guard mesh (lines + translucent wall)
    guardLineGeo = new THREE.BufferGeometry();
    guardLineMat = new THREE.LineBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.45 });
    guardLines = new THREE.LineSegments(guardLineGeo, guardLineMat);
    guardLines.frustumCulled = false;
    scene.add(guardLines);

    guardWallGeo = new THREE.BufferGeometry();
    guardWallMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    guardWallMesh = new THREE.Mesh(guardWallGeo, guardWallMat);
    guardWallMesh.frustumCulled = false;
    scene.add(guardWallMesh);

    // Shared pool geometries
    lampGeo = new THREE.BoxGeometry(0.32, 0.14, 5.2);
    rockGeo = new THREE.DodecahedronGeometry(1, 0);
    rockMat = new THREE.MeshStandardMaterial({ color: '#6b7280', roughness: 0.82, metalness: 0.18 });
    meteorGeo = new THREE.DodecahedronGeometry(1, 1);
    meteorCoreMat = new THREE.MeshStandardMaterial({ color: '#fb923c', emissive: '#ea580c', emissiveIntensity: 0.85, roughness: 0.45 });
    padGeo = new THREE.BoxGeometry(3.4, 0.14, 10.5);
    padMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.85 });
    trailGeo = new THREE.BoxGeometry(0.16, 0.08, 1);
    boxGeo = new THREE.BoxGeometry(1, 1, 1);

    gateGroup = new THREE.Group();
    const archMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.6, roughness: 0.35 });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(1.8, 22, 2.4), archMat);
      col.position.set(side * 19, 8, 0);
      gateGroup.add(col);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.35, 20, 0.5), glowMat);
      strip.position.set(side * 17.9, 8, -1.1);
      gateGroup.add(strip);
    }
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(40, 2.2, 2.6), archMat);
    topBar.position.set(0, 19, 0);
    gateGroup.add(topBar);
    scene.add(gateGroup);

    initialized = true;
    return true;
  } catch (err) {
    console.warn('WebGL race renderer fallback:', err);
    webglFailed = true;
    return false;
  }
}

function syncSkyBackdrop() {
  const { race } = state;
  const route = race.kind === 'duel' ? 'duel' : race.kind === 'orbit' ? 'orbit' : 'star';
  const img = route === 'orbit' ? state.sky : route === 'duel' ? state.duelSky : state.starSky;
  const ready = Boolean(img && (img instanceof HTMLCanvasElement || (img.complete && img.naturalWidth > 0)));
  const key = `${route}:${ready}:${Boolean(state.planetSprite)}`;
  if (key === lastSkyKey) return;
  lastSkyKey = key;
  if (!ready) {
    skyMesh.material.color.set('#050811');
    skyMesh.material.needsUpdate = true;
    return;
  }
  const sc = document.createElement('canvas');
  sc.width = 1024;
  sc.height = 512;
  const g = sc.getContext('2d');
  g.drawImage(img, 0, 0, 1024, 512);
  if (route === 'orbit' && state.planetSprite) {
    g.drawImage(state.planetSprite, 80, 20, 260, 260);
  }
  const tex = new THREE.CanvasTexture(sc);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  skyMesh.material.color.set('#ffffff');
  skyMesh.material.map = tex;
  skyMesh.material.needsUpdate = true;
}

function syncPlayerModel() {
  const bayId = laintWallet.activeBay || 'alpha-1';
  const skin = equippedShipSkin();
  const customSpec =
    bayId === 'beta-1'
      ? { mesh: getSportikMesh(), texIdx: skin.id === 'sportik_dark' ? 7 : 6, fallback: '#1c2b45' }
      : bayId === 'alpha-2'
        ? { mesh: getAlpha2Mesh(), texIdx: 8, fallback: '#7ec8f2' }
        : bayId === 'alpha-3'
          ? { mesh: getAlpha3Mesh(), texIdx: 9, fallback: '#1c1f26' }
          : null;
  const customImg = customSpec ? state.modelTexImages?.[customSpec.texIdx] : null;
  const customReady = Boolean(customImg && customImg.complete && customImg.naturalWidth);
  const key = `${bayId}:${Boolean(state.atlasImage)}:${customSpec ? customSpec.texIdx : -1}:${customReady}:${skin.id}`;
  if (key === lastPlayerKey) return;
  lastPlayerKey = key;
  while (playerGroup.children.length) playerGroup.remove(playerGroup.children[0]);

  if (customSpec) {
    const geo = buildIndexedGeo(bayId, customSpec.mesh);
    let mat;
    if (customReady) {
      const tex = new THREE.Texture(customImg);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      mat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.24, roughness: 0.52, side: THREE.DoubleSide });
    } else {
      mat = new THREE.MeshStandardMaterial({ color: customSpec.fallback, metalness: 0.35, roughness: 0.45, side: THREE.DoubleSide });
    }
    playerGroup.add(new THREE.Mesh(geo, mat));
  } else if (bayId === 'alpha-1') {
    const geo = buildAlpha1Geometry();
    let mat;
    if (state.atlasImage && !skin.hullTint) {
      const tex = new THREE.Texture(state.atlasImage);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      mat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.22, roughness: 0.56, side: THREE.DoubleSide });
    } else {
      mat = new THREE.MeshStandardMaterial({ color: skin.hullTint || '#b91c3b', metalness: 0.28, roughness: 0.52, side: THREE.DoubleSide });
    }
    playerGroup.add(new THREE.Mesh(geo, mat));
    const nozMat = new THREE.MeshBasicMaterial({ color: skin.nozzle || '#67e8f9' });
    for (const [ox, oy, oz] of hullOutlets) {
      const noz = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.12), nozMat);
      noz.position.set(ox, oy, oz - 0.05);
      playerGroup.add(noz);
    }
  } else {
    playerGroup.add(buildPlaceholderShipGroup(bayId));
  }
}

function getRivalEntry(i) {
  while (rivalPool.length <= i) {
    const grp = new THREE.Group();
    scene.add(grp);
    rivalPool.push({ grp, idx: -1, ready: false });
  }
  return rivalPool[i];
}

function ensureRivalVisual(entry, idx) {
  const texImg = state.modelTexImages?.[2 + idx];
  const ready = Boolean(texImg && texImg.complete && texImg.naturalWidth);
  if (entry.idx === idx && entry.ready === ready) return;
  entry.idx = idx;
  entry.ready = ready;
  while (entry.grp.children.length) entry.grp.remove(entry.grp.children[0]);
  if (!rivalGeoCache[idx]) rivalGeoCache[idx] = buildIndexedGeo(`rival-${idx}`, getRivalMesh(idx));
  if (!rivalMatCache[idx] || (ready && !rivalMatCache[idx].map)) {
    if (ready) {
      const tex = new THREE.Texture(texImg);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      rivalMatCache[idx] = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.26, roughness: 0.5, side: THREE.DoubleSide });
    } else {
      const cols = ['#38bdf8', '#22c55e', '#f59e0b'];
      rivalMatCache[idx] = new THREE.MeshStandardMaterial({ color: cols[idx % 3], metalness: 0.35, roughness: 0.45, side: THREE.DoubleSide });
    }
  }
  entry.grp.add(new THREE.Mesh(rivalGeoCache[idx], rivalMatCache[idx]));
}

function syncGuardTube() {
  const { race, player } = state;
  const active = race.kind === 'orbit' || race.kind === 'duel';
  guardLines.visible = active;
  guardWallMesh.visible = active;
  if (!active) return;

  const isDuel = race.kind === 'duel';
  const speedT = clamp((player.v * 3.6 - 700) / 150, 0, 1);
  guardLineMat.color.set(isDuel ? '#fbbf24' : '#22d3ee');
  guardLineMat.opacity = 0.25 + 0.35 * smooth(speedT);
  guardWallMat.color.set(isDuel ? '#f59e0b' : '#38bdf8');
  guardWallMat.opacity = 0.04 + 0.12 * smooth(speedT);

  const segLen = 28;
  const segCount = 26;
  const sides = 10;
  const startZ = Math.floor(player.z / segLen) * segLen - segLen;
  const linePos = [];
  const wallPos = [];

  for (let s = 0; s < segCount; s++) {
    const z0 = startZ + s * segLen - player.z;
    const z1 = z0 + segLen;
    for (let k = 0; k < sides; k++) {
      const a0 = (TAU * k) / sides;
      const a1 = (TAU * (k + 1)) / sides;
      const x0 = -GUARD_RADIUS * Math.cos(a0);
      const y0 = GUARD_AXIS_Y - GUARD_RADIUS * Math.sin(a0);
      const x1 = -GUARD_RADIUS * Math.cos(a1);
      const y1 = GUARD_AXIS_Y - GUARD_RADIUS * Math.sin(a1);
      const p00 = ringPoint(x0, y0, z0);
      const p10 = ringPoint(x1, y1, z0);
      const p01 = ringPoint(x0, y0, z1);
      const p11 = ringPoint(x1, y1, z1);
      linePos.push(...p00, ...p10, ...p00, ...p01);
      wallPos.push(...p00, ...p10, ...p11, ...p00, ...p11, ...p01);
    }
  }
  guardLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
  guardWallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
}

function getPoolMesh(pool, idx, geo, matFactory) {
  while (pool.length <= idx) {
    const m = new THREE.Mesh(geo, matFactory());
    scene.add(m);
    pool.push(m);
  }
  return pool[idx];
}

export function renderWebglRace() {
  const canvas = $('raceWebgl');
  if (!canvas) return false;
  if (!initRaceWebgl(canvas)) return false;

  const { W, H, yaw, pitch, zoom, phase, race, player, bots, particles, fields, meteors, finishFilm, elapsed } = state;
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

  let camX = px * followX;
  let camY = py * 0.73 + 0.9;
  if (race.kind !== 'orbit') {
    camX = px - clamp(px - camX, -4.8, 4.8);
    camY = py + 0.9 - clamp(py + 0.9 - camY, -3.2, 3.2);
  }

  let target = [camX + shakeX, camY + shakeY, 2];
  let dist = 11 * zoom;
  let cYaw = yaw;
  let cPitch = pitch;
  let cx = W * 0.5;
  let cy = H * 0.57;
  let focal = dynamicFocal;

  if (phase === 'countdown' && !reducedMotionQuery?.matches) {
    const t = smooth(clamp(elapsed / 3, 0, 1));
    target = [camX + shakeX, camY + shakeY + 0.55 * t, 2];
    dist = mix(11, 18.5, t) * zoom;
    cYaw = yaw + 0.28 * t;
    cPitch = pitch + 0.16 * t;
  } else if (phase === 'result' && finishFilm) {
    const age = finishFilm.age || 0;
    target = [px, py + 0.8, 2];
    dist = W < H ? 30 : 21;
    cYaw = reducedMotionQuery?.matches ? yaw : yaw + Math.sin(age * 0.42) * 0.32 + Math.min(age, 12) * 0.06;
    cPitch = reducedMotionQuery?.matches ? pitch : pitch + Math.sin(age * 0.55) * 0.05;
    cy = H * 0.69;
    focal = Math.min(H * 0.8, W * 0.76);
  }

  // Keep 2D projection state synced for HUD/VFX overlays
  cameraAt(target, dist, cYaw, cPitch, cx, cy, focal);

  camera.aspect = W / Math.max(1, H);
  camera.fov = (2 * Math.atan(H / (2 * focal)) * 180) / Math.PI;
  camera.updateProjectionMatrix();
  camera.position.set(
    target[0] + dist * Math.sin(cYaw) * Math.cos(cPitch),
    target[1] + dist * Math.sin(cPitch),
    target[2] - dist * Math.cos(cYaw) * Math.cos(cPitch)
  );
  camera.lookAt(target[0], target[1], target[2]);

  syncSkyBackdrop();
  skyMesh.position.set(target[0], target[1], target[2] + 1350);

  syncGuardTube();

  // Lane guide lamps
  let lampUsed = 0;
  const sb = smooth(clamp((player.v * 3.6 - 640) / 60, 0, 1));
  const lampCol = race.kind === 'duel' ? '#fbbf24' : sb > 0.5 ? '#ffe694' : '#38bdf8';
  const lampStep = 28;
  const firstLamp = Math.floor((player.z - 28) / lampStep) * lampStep;
  for (let s = firstLamp; s <= player.z + 650; s += lampStep) {
    const dz = s - player.z;
    for (const laneX of [-2 * LANE, 0, 2 * LANE]) {
      const p = ringPoint(laneX, -1.5, dz);
      const ahead = ringPoint(laneX, -1.5, dz + 5);
      const m = getPoolMesh(lampPool, lampUsed++, lampGeo, () => new THREE.MeshBasicMaterial({ color: lampCol }));
      m.visible = true;
      m.material.color.set(lampCol);
      m.position.set(p[0], p[1], p[2]);
      m.lookAt(ahead[0], ahead[1], ahead[2]);
    }
  }
  for (let i = lampUsed; i < lampPool.length; i++) lampPool[i].visible = false;

  // Checkpoint rings on highway/fork
  let ringUsed = 0;
  if (race.kind === 'highway' || race.kind === 'fork') {
    if (!ringGeo) ringGeo = buildIndexedGeo('ring', getRingMesh(), 1.18 / 1000);
    const rTexImg = state.modelTexImages?.[5];
    if (!ringMat) {
      if (rTexImg && rTexImg.complete && rTexImg.naturalWidth) {
        const tex = new THREE.Texture(rTexImg);
        tex.flipY = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        ringMat = new THREE.MeshStandardMaterial({ map: tex, emissive: '#1d4ed8', emissiveIntensity: 0.45, roughness: 0.4 });
      } else {
        ringMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.5 });
      }
    }
    const RING_STEP = 450;
    const firstR = Math.max(1, Math.ceil((player.z - 60) / RING_STEP));
    const lastR = Math.floor((player.z + 800) / RING_STEP);
    const isFork = race.kind === 'fork';
    for (const branch of isFork ? ['large', 'small'] : ['large']) {
      if (isFork && race.branch && branch !== race.branch && player.z >= FORK_AT + 1000) continue;
      const end = isFork ? (branch === 'small' ? 15000 : 30000) : race.length;
      for (let idx = firstR; idx <= lastR; idx++) {
        const station = idx * RING_STEP;
        if (station > end - 500) continue;
        if (isFork && branch === 'small' && station < FORK_AT) continue;
        const dz = station - player.z;
        const atZ = (x, y, d) => (isFork ? forkPoint(x, y, d, branch) : ringPoint(x, y, d));
        const center = atZ(0, -1.5, dz);
        const ahead = atZ(0, -1.5, dz + 6);
        const rightPt = atZ(1, -1.5, dz);
        const T = new THREE.Vector3(ahead[0] - center[0], ahead[1] - center[1], ahead[2] - center[2]).normalize();
        let rx = T.z;
        let rz = -T.x;
        const rLen = Math.hypot(rx, rz) || 1;
        rx /= rLen;
        rz /= rLen;
        if (rx * (rightPt[0] - center[0]) + rz * (rightPt[2] - center[2]) < 0) {
          rx = -rx;
          rz = -rz;
        }
        const R = new THREE.Vector3(rx, 0, rz);
        const U = new THREE.Vector3().crossVectors(T, R).normalize();
        const basisMat = new THREE.Matrix4().makeBasis(R, U, T);
        const rad = 19.5;
        for (const rightSide of [false, true]) {
          const m = getPoolMesh(ringPool, ringUsed++, ringGeo, () => ringMat);
          m.visible = true;
          const sign = rightSide ? 1 : -1;
          m.position.set(center[0] + sign * rad * R.x, center[1] + sign * rad * R.y, center[2] + sign * rad * R.z);
          m.quaternion.setFromRotationMatrix(basisMat);
          m.scale.set(rightSide ? -1 : 1, 1, rightSide ? -1 : 1);
        }
      }
    }
  }
  for (let i = ringUsed; i < ringPool.length; i++) ringPool[i].visible = false;

  // Start / Finish Gate
  const gateDz = (player.z < 500 ? 0 : race.length) - player.z;
  if (Math.abs(gateDz) < 850) {
    gateGroup.visible = true;
    const gp = ringPoint(0, 0, gateDz);
    gateGroup.position.set(gp[0], gp[1], gp[2]);
  } else {
    gateGroup.visible = false;
  }

  // Boost pads
  let padUsed = 0;
  for (const pad of race.boostPads || []) {
    const dz = pad.z - player.z;
    if (dz < -40 || dz > 700) continue;
    const p = ringPoint(pad.x * LANE, pad.y * LEVEL - 1.35, dz);
    const ahead = ringPoint(pad.x * LANE, pad.y * LEVEL - 1.35, dz + 5);
    const m = getPoolMesh(padPool, padUsed++, padGeo, () => padMat);
    m.visible = true;
    m.position.set(p[0], p[1], p[2]);
    m.lookAt(ahead[0], ahead[1], ahead[2]);
  }
  for (let i = padUsed; i < padPool.length; i++) padPool[i].visible = false;

  // Debris fields
  let rockUsed = 0;
  for (const f of fields || []) {
    const dz = f.z - player.z;
    if (dz < -120 || dz > 750) continue;
    const count = Math.min(10, f.rocks?.length || 8);
    for (let k = 0; k < count; k++) {
      const r = f.rocks?.[k];
      if (!r) continue;
      const p = ringPoint(r.x, r.y, dz + (r.dz || 0));
      const m = getPoolMesh(rockPool, rockUsed++, rockGeo, () => rockMat);
      m.visible = true;
      m.position.set(p[0], p[1], p[2]);
      m.scale.setScalar(r.size || 1.2);
      m.rotation.set(state.clock * 0.5 + k, state.clock * 0.3 + k, 0);
    }
  }
  for (let i = rockUsed; i < rockPool.length; i++) rockPool[i].visible = false;

  // Meteors
  let metUsed = 0;
  for (const met of meteors || []) {
    const dz = met.z - player.z;
    if (dz < -50 || dz > 750) continue;
    const p = ringPoint(met.x * LANE, met.y * LEVEL, dz);
    const m = getPoolMesh(meteorPool, metUsed++, meteorGeo, () => meteorCoreMat);
    m.visible = true;
    m.position.set(p[0], p[1], p[2]);
    m.scale.setScalar(met.r || 1.35);
    m.rotation.set(state.clock * 2.2, state.clock * 1.6, 0);
  }
  for (let i = metUsed; i < meteorPool.length; i++) meteorPool[i].visible = false;

  // Rivals & explosion particles
  let boxUsed = 0;
  for (let i = 0; i < bots.length; i++) {
    const b = bots[i];
    const z = b.z - player.z;
    const entry = getRivalEntry(i);
    if (b.destroyedAt != null) {
      entry.grp.visible = false;
      const t = race.time - b.destroyedAt;
      if (t >= 0 && t < 2.4 && Math.abs(z) < 800) {
        for (const q of b.blast || []) {
          const size = Math.max(0.05, q.size * (1 - t / 2.4));
          const p = ringPoint(b.x * LANE + q.vx * t, b.y * LEVEL + q.vy * t, z + q.vz * t);
          const bm = getPoolMesh(boxPool, boxUsed++, boxGeo, () => new THREE.MeshBasicMaterial({ color: '#ff8a4c' }));
          bm.visible = true;
          bm.material.color.set(q.c || '#ff8a4c');
          bm.position.set(p[0], p[1], p[2]);
          bm.scale.set(size, size * 0.7, size * 0.4);
        }
      }
      continue;
    }
    if (Math.abs(z) < 800) {
      entry.grp.visible = true;
      ensureRivalVisual(entry, b.profileIndex ?? (i % 3));
      const p = ringPoint(b.x * LANE, b.y * LEVEL, z);
      entry.grp.position.set(p[0], p[1], p[2]);
      entry.grp.rotation.set(b.tilt ?? 0, 0, -(b.roll ?? 0));
    } else {
      entry.grp.visible = false;
    }
  }
  for (let i = bots.length; i < rivalPool.length; i++) rivalPool[i].grp.visible = false;

  // Player ship or wreck particles
  syncPlayerModel();
  if (phase !== 'wreck') {
    playerGroup.visible = true;
    const roll = phase === 'race' ? state.shipRoll : 0;
    const tilt = phase === 'race' ? state.shipTilt : 0;
    playerGroup.position.set(px, py, 0);
    playerGroup.rotation.set(tilt, 0, -roll);
  } else {
    playerGroup.visible = false;
    for (const q of particles || []) {
      const t = elapsed;
      const d = q.drag || 1.2;
      const k = (1 - Math.exp(-d * t)) / d;
      const bm = getPoolMesh(boxPool, boxUsed++, boxGeo, () => new THREE.MeshBasicMaterial({ color: '#ff8a4c' }));
      bm.visible = true;
      bm.material.color.set(q.c || '#ff8a4c');
      bm.position.set(px + q.vx * k, py + q.vy * k - 2.4 * t * t, q.vz * k);
      bm.scale.set(q.size, q.size * 0.7, q.size * 0.4);
    }
  }
  for (let i = boxUsed; i < boxPool.length; i++) boxPool[i].visible = false;

  // Exhaust trails
  let trailUsed = 0;
  if (phase === 'race') {
    const skin = equippedShipSkin();
    const trailCol = skin.trailGlow ? `rgb(${skin.trailGlow})` : '#22ebd5';
    const len = clamp((player.v * 3.6 - 200) / 80, 1.5, 9);
    for (const sx of [-0.55, 0.55]) {
      const tm = getPoolMesh(trailPool, trailUsed++, trailGeo, () => new THREE.MeshBasicMaterial({ color: trailCol, transparent: true, opacity: 0.72 }));
      tm.visible = true;
      tm.material.color.set(trailCol);
      tm.position.set(px + sx, py + 0.08, -2.8 - len * 0.5);
      tm.scale.set(1, 1, len);
    }
  }
  for (let i = trailUsed; i < trailPool.length; i++) trailPool[i].visible = false;

  renderer.render(scene, camera);
  return true;
}
