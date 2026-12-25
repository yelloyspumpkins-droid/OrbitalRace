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

// Rich deep-space crimson nebula, dark dust rifts, violet-blue ionized pockets, spiral & distant galaxies, and dense starfield
function makeOrbitSkyTexture() {
  const w = 4096;
  const h = 2048;
  const nw = 1024;
  const nh = 512;

  // Deterministic PRNG
  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Seamless periodic 2D value noise (periodic in X so 0..360 deg wraps cleanly)
  const makeNoise = (gx, gy) => {
    const grid = new Float32Array(gx * gy);
    for (let i = 0; i < grid.length; i++) grid[i] = rand();
    return (u, v) => {
      const fx = (((u % 1) + 1) % 1) * gx;
      const fy = clamp(v, 0, 0.9999) * (gy - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = (x0 + 1) % gx;
      const y1 = Math.min(y0 + 1, gy - 1);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const n00 = grid[y0 * gx + x0];
      const n10 = grid[y0 * gx + x1];
      const n01 = grid[y1 * gx + x0];
      const n11 = grid[y1 * gx + x1];
      const nx0 = n00 + (n10 - n00) * sx;
      const nx1 = n01 + (n11 - n01) * sx;
      return nx0 + (nx1 - nx0) * sy;
    };
  };

  const n1 = makeNoise(12, 6);
  const n2 = makeNoise(24, 12);
  const n3 = makeNoise(48, 24);
  const n4 = makeNoise(96, 48);
  const n5 = makeNoise(192, 96);

  const fbm = (u, v) =>
    n1(u, v) * 0.46 + n2(u, v) * 0.25 + n3(u, v) * 0.15 + n4(u, v) * 0.09 + n5(u, v) * 0.05;

  // 1. Render high-detail seamless filamentary nebula & sharp dark dust rifts
  const nc = document.createElement('canvas');
  nc.width = nw;
  nc.height = nh;
  const ng = nc.getContext('2d');
  const img = ng.createImageData(nw, nh);
  const d = img.data;

  for (let y = 0; y < nh; y++) {
    const v = y / (nh - 1);
    const latBand = Math.exp(-Math.pow((v - 0.5) / 0.4, 2));
    for (let x = 0; x < nw; x++) {
      const u = x / nw;
      // Two-stage domain warp for intricate swirling cosmic gas
      const wx1 = fbm(u + 0.17, v * 0.92 + 0.11);
      const wy1 = fbm(u + 0.53, v * 0.92 + 0.37);
      const wu = u + (wx1 - 0.5) * 0.18;
      const wv = clamp(v + (wy1 - 0.5) * 0.18, 0, 1);

      const base = fbm(wu, wv);
      const fine = n4(wu * 1.5 + 0.29, wv) * 0.6 + n5(wu * 1.5 + 0.61, wv) * 0.4;
      const ridge1 = 1 - Math.abs(fbm(wu * 1.8 + 0.31, wv) * 2 - 1);
      const ridge2 = 1 - Math.abs(fine * 2 - 1);
      const ion = fbm(u + 0.71, v + 0.23);

      // Nebula density, crisp filaments, and dark dust lanes
      const cloud = clamp((base - 0.30) * 2.0, 0, 1) * (0.34 + 0.66 * latBand);
      const filament = (Math.pow(clamp(ridge1, 0, 1), 2.5) * 0.65 + Math.pow(clamp(ridge2, 0, 1), 3.2) * 0.35) * cloud;
      const dustVal = fbm(wu + 0.41, wv + 0.63);
      const dustMask = clamp((dustVal - 0.45) * 3.1, 0, 0.88);
      // Warm glowing rim where bright gas meets dark dust rifts
      const rim = Math.exp(-Math.pow((dustVal - 0.46) / 0.055, 2)) * cloud;
      const net = cloud * (1 - dustMask * 0.76);

      // Ionized blue-violet pockets
      const bluePocket = Math.pow(clamp((ion - 0.53) * 2.6, 0, 1), 1.65) * net;
      const r = clamp(2 + net * 150 + filament * 125 + rim * 95 - bluePocket * 38, 0, 255);
      const g = clamp(1 + net * 12 + filament * 46 + rim * 38 + bluePocket * 48, 0, 255);
      const b = clamp(3 + net * 22 + filament * 22 + rim * 12 + bluePocket * 130, 0, 255);

      const idx = (y * nw + x) * 4;
      d[idx] = r;
      d[idx + 1] = g;
      d[idx + 2] = b;
      d[idx + 3] = 255;
    }
  }
  ng.putImageData(img, 0, 0);

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.drawImage(nc, 0, 0, w, h);

  // 2. Dark ionized cavity + luminous crimson/violet nebula cores
  g.save();
  const cavityX = 0.28 * w;
  const cavityY = 0.48 * h;
  const cavGrad = g.createRadialGradient(cavityX, cavityY, 24, cavityX, cavityY, 280);
  cavGrad.addColorStop(0, 'rgba(2,1,4,0.88)');
  cavGrad.addColorStop(0.52, 'rgba(4,2,8,0.62)');
  cavGrad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = cavGrad;
  g.beginPath();
  g.arc(cavityX, cavityY, 280, 0, TAU);
  g.fill();

  g.globalCompositeOperation = 'screen';
  const cores = [
    [0.21, 0.45, 0.14, 0.09, -0.32, 'rgba(220,38,48,0.26)'],
    [0.34, 0.52, 0.11, 0.07, 0.25, 'rgba(105,145,240,0.22)'],
    [0.74, 0.45, 0.17, 0.11, 0.18, 'rgba(235,52,32,0.26)'],
    [0.52, 0.66, 0.14, 0.08, -0.15, 'rgba(190,28,68,0.22)'],
    [0.88, 0.36, 0.12, 0.08, 0.35, 'rgba(135,95,215,0.18)'],
  ];
  for (const [cx, cy, rx, ry, rot, col] of cores) {
    g.save();
    g.translate(cx * w, cy * h);
    g.rotate(rot);
    g.scale(1, ry / rx);
    const r = rx * w;
    const rg = g.createRadialGradient(0, 0, r * 0.05, 0, 0, r);
    rg.addColorStop(0, col);
    rg.addColorStop(0.5, col.replace(/[\d.]+\)$/, '0.08)'));
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    g.restore();
  }
  g.restore();

  // 3. Hero Spiral Galaxy (golden-white core + dark dust lanes + crimson/blue spiral arms)
  {
    const gx = 0.62 * w;
    const gy = 0.36 * h;
    const gr = 310;
    g.save();
    g.translate(gx, gy);
    g.rotate(-0.38);
    g.scale(1.22, 0.72);
    g.globalCompositeOperation = 'screen';

    const halo = g.createRadialGradient(0, 0, 4, 0, 0, gr);
    halo.addColorStop(0, 'rgba(255,248,225,0.98)');
    halo.addColorStop(0.09, 'rgba(255,195,125,0.78)');
    halo.addColorStop(0.28, 'rgba(210,55,60,0.34)');
    halo.addColorStop(0.65, 'rgba(120,20,38,0.10)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = halo;
    g.beginPath();
    g.arc(0, 0, gr, 0, TAU);
    g.fill();

    // Spiral arms with star-forming H-II knots & blue young clusters
    for (let arm = 0; arm < 3; arm++) {
      const baseAngle = (arm * TAU) / 3;
      for (let i = 0; i < 360; i++) {
        const t = i / 360;
        const rad = 18 + t * (gr * 0.90);
        const ang = baseAngle + t * 4.4 + (rand() - 0.5) * (0.24 + t * 0.24);
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        const sz = (1 - t * 0.62) * (3 + rand() * 8.5);
        const roll = rand();
        g.fillStyle = roll < 0.26
          ? `rgba(155,195,255,${(1 - t) * 0.24})`
          : roll < 0.45
            ? `rgba(255,65,85,${(1 - t) * 0.26})`
            : `rgba(255,${Math.floor(125 + (1 - t) * 110)},${Math.floor(80 + (1 - t) * 95)},${(1 - t) * 0.22})`;
        g.beginPath();
        g.arc(px, py, sz, 0, TAU);
        g.fill();
      }
    }

    // Subtle dark dust lanes inside spiral arms
    g.globalCompositeOperation = 'source-over';
    for (let arm = 0; arm < 3; arm++) {
      const baseAngle = (arm * TAU) / 3 - 0.14;
      for (let i = 0; i < 90; i++) {
        const t = 0.08 + (i / 90) * 0.72;
        const rad = 18 + t * (gr * 0.85);
        const ang = baseAngle + t * 4.4 + (rand() - 0.5) * 0.12;
        g.fillStyle = `rgba(12,2,5,${(1 - t) * 0.22})`;
        g.beginPath();
        g.arc(Math.cos(ang) * rad, Math.sin(ang) * rad, 4 + rand() * 7, 0, TAU);
        g.fill();
      }
    }
    g.restore();
  }

  // 3b. Two distant background galaxies (edge-on amber lenticular + tiny blue-rose spiral)
  const drawMiniGalaxy = (mx, my, mr, rot, sy, coreCol, outerCol) => {
    g.save();
    g.translate(mx * w, my * h);
    g.rotate(rot);
    g.scale(1, sy);
    g.globalCompositeOperation = 'screen';
    const mg = g.createRadialGradient(0, 0, 1, 0, 0, mr);
    mg.addColorStop(0, coreCol);
    mg.addColorStop(0.28, outerCol);
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = mg;
    g.beginPath();
    g.arc(0, 0, mr, 0, TAU);
    g.fill();
    g.restore();
  };
  drawMiniGalaxy(0.84, 0.24, 58, 0.42, 0.28, 'rgba(255,220,170,0.85)', 'rgba(210,95,55,0.28)');
  drawMiniGalaxy(0.14, 0.30, 44, -0.55, 0.62, 'rgba(215,225,255,0.75)', 'rgba(155,95,185,0.24)');

  // 4. Dense multi-scale circular starfield (latitude-compensated) + 4-point diffraction spikes
  g.save();
  g.globalCompositeOperation = 'screen';
  for (let i = 0; i < 4500; i++) {
    const sx = rand() * w;
    const sy = rand() * h;
    const lat = (sy / h - 0.5) * Math.PI;
    const xScale = 1 / Math.max(0.28, Math.cos(lat));
    const bright = rand();
    const r = bright > 0.993 ? 2.8 + rand() * 1.6 : bright > 0.88 ? 1.3 + rand() * 0.9 : 0.55 + rand() * 0.65;
    const alpha = bright > 0.9 ? 0.94 : 0.28 + rand() * 0.58;
    const tint = rand();
    const col = tint < 0.28
      ? `rgba(175,212,255,${alpha})`
      : tint < 0.56
        ? `rgba(255,222,172,${alpha})`
        : tint < 0.72
          ? `rgba(255,175,185,${alpha})`
          : `rgba(255,250,248,${alpha})`;

    g.save();
    g.translate(sx, sy);
    g.scale(xScale, 1);

    if (bright > 0.993) {
      const sg = g.createRadialGradient(0, 0, 0, 0, 0, r * 6.5);
      sg.addColorStop(0, col);
      sg.addColorStop(0.28, col.replace(/[\d.]+\)$/, '0.32)'));
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sg;
      g.beginPath();
      g.arc(0, 0, r * 6.5, 0, TAU);
      g.fill();

      g.strokeStyle = col.replace(/[\d.]+\)$/, '0.72)');
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(-r * 7.5, 0);
      g.lineTo(r * 7.5, 0);
      g.moveTo(0, -r * 7.5);
      g.lineTo(0, r * 7.5);
      g.stroke();
    } else {
      g.fillStyle = col;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
    }
    g.restore();
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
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
