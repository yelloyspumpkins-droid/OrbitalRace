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
let cachedOrbitSkyTex = null;

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function isCanvasOrLoadedImage(img) {
  return Boolean(img && (img instanceof HTMLCanvasElement || (img.complete && img.naturalWidth > 0)));
}

// Pure red-black gradient with soft crimson/scarlet nebula blotches (no planets, no stars, no dots)
function makeOrbitSkyTexture() {
  const w = 2048;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');

  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#040103');
  bg.addColorStop(0.35, '#140207');
  bg.addColorStop(0.55, '#1e0309');
  bg.addColorStop(0.8, '#0e0104');
  bg.addColorStop(1, '#030102');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  const blobs = [
    [0.22, 0.44, 0.24, 0.14, -0.35, 'rgba(185,12,32,0.52)'],
    [0.26, 0.48, 0.16, 0.08, -0.42, 'rgba(235,48,72,0.44)'],
    [0.36, 0.62, 0.18, 0.10, -0.28, 'rgba(210,20,42,0.45)'],
    [0.72, 0.42, 0.26, 0.15, 0.22, 'rgba(155,10,26,0.46)'],
    [0.76, 0.45, 0.13, 0.07, 0.18, 'rgba(220,38,58,0.36)'],
    [0.54, 0.34, 0.20, 0.11, 0.12, 'rgba(110,8,22,0.42)'],
    [0.10, 0.58, 0.18, 0.12, 0.25, 'rgba(130,10,28,0.38)'],
    [0.90, 0.54, 0.20, 0.12, -0.18, 'rgba(145,12,30,0.40)'],
    [0.18, 0.20, 0.22, 0.12, 0.30, 'rgba(140,12,30,0.42)'],
    [0.62, 0.18, 0.24, 0.13, -0.24, 'rgba(175,18,38,0.38)'],
    [0.44, 0.78, 0.24, 0.13, 0.18, 'rgba(150,14,32,0.40)'],
    [0.82, 0.76, 0.20, 0.11, -0.26, 'rgba(180,22,42,0.36)'],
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
