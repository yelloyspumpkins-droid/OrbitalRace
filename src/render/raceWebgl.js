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
let heroPlanet = null;
let secondaryPlanet = null;
let starPoints = null;
let nebulaGroup = null;
let lastNebulaRoute = '';

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function isCanvasOrLoadedImage(img) {
  return Boolean(img && (img instanceof HTMLCanvasElement || (img.complete && img.naturalWidth > 0)));
}

function makeNebulaTexture(c1, c2) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 4, 128, 128, 124);
  grad.addColorStop(0, c1);
  grad.addColorStop(0.45, c2);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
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
    scene.background = new THREE.Color('#04070c');

    camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 45000);

    // Fixed 360-degree outer sky sphere centered at world origin (0,0,0)
    const domeGeo = new THREE.SphereGeometry(20000, 48, 24);
    const domeMat = new THREE.MeshBasicMaterial({
      color: '#060a14',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    skyDome = new THREE.Mesh(domeGeo, domeMat);
    scene.add(skyDome);

    // Fixed volumetric 3D starfield distributed throughout the interior of the sphere
    const starCount = 1400;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      // Deterministic pseudo-random spherical distribution inside r=600..15000
      const u = ((i * 0.61803398875) % 1) * 2 - 1;
      const phi = (i * 2.3999632297) % TAU;
      const r = 600 + (((i * 7919) % 1000) / 1000) * 14400;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      starPos[i * 3] = r * s * Math.cos(phi);
      starPos[i * 3 + 1] = r * u * 0.7;
      starPos[i * 3 + 2] = r * s * Math.sin(phi);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: '#e0f2fe',
      size: 28,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    starPoints = new THREE.Points(starGeo, starMat);
    scene.add(starPoints);

    // Fixed 3D nebula clouds inside the sphere
    nebulaGroup = new THREE.Group();
    scene.add(nebulaGroup);

    // Fixed 3D planets inside the sphere
    heroPlanet = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthWrite: false })
    );
    heroPlanet.visible = false;
    scene.add(heroPlanet);

    secondaryPlanet = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, opacity: 0.72, depthWrite: false })
    );
    secondaryPlanet.visible = false;
    scene.add(secondaryPlanet);

    initialized = true;
    return true;
  } catch (err) {
    console.warn('WebGL race background fallback:', err);
    webglFailed = true;
    return false;
  }
}

function syncNebulae(route) {
  if (route === lastNebulaRoute) return;
  lastNebulaRoute = route;
  while (nebulaGroup.children.length) nebulaGroup.remove(nebulaGroup.children[0]);

  const palette =
    route === 'duel'
      ? ['rgba(255,176,56,0.24)', 'rgba(180,55,18,0.10)']
      : route === 'orbit'
        ? ['rgba(235,45,92,0.22)', 'rgba(55,48,145,0.10)']
        : ['rgba(56,189,248,0.22)', 'rgba(99,102,241,0.10)'];
  const tex = makeNebulaTexture(palette[0], palette[1]);

  for (let i = 0; i < 18; i++) {
    const a = (i * TAU) / 18 + 0.3;
    const rad = 2200 + (i % 4) * 1900;
    const y = ((i % 5) - 2) * 850;
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sp.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
    const sz = 2400 + (i % 3) * 1100;
    sp.scale.set(sz, sz * 0.75, 1);
    nebulaGroup.add(sp);
  }
}

function syncSkyDome() {
  const { race } = state;
  const route = race.kind === 'duel' ? 'duel' : race.kind === 'orbit' ? 'orbit' : 'star';
  const img = route === 'orbit' ? state.sky : route === 'duel' && state.duelSky ? state.duelSky : state.starSky;
  const imgReady = isCanvasOrLoadedImage(img);
  const p1Ready = isCanvasOrLoadedImage(state.planetSprite);
  const p2Ready = isCanvasOrLoadedImage(state.secondaryPlanetSprite);
  const key = `${route}:${imgReady}:${p1Ready}:${p2Ready}`;
  if (key !== lastDomeKey) {
    lastDomeKey = key;
    if (imgReady) {
      const tex = new THREE.CanvasTexture(img);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.repeat.set(route === 'orbit' ? 4 : 3, 1);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      skyDome.material.color.set('#ffffff');
      skyDome.material.map = tex;
      skyDome.material.needsUpdate = true;
    }
    if (p1Ready && !heroPlanet.material.map) {
      const p1Tex = new THREE.CanvasTexture(state.planetSprite);
      p1Tex.colorSpace = THREE.SRGBColorSpace;
      p1Tex.needsUpdate = true;
      heroPlanet.material.map = p1Tex;
      heroPlanet.material.needsUpdate = true;
    }
    if (p2Ready && !secondaryPlanet.material.map) {
      const p2Tex = new THREE.CanvasTexture(state.secondaryPlanetSprite);
      p2Tex.colorSpace = THREE.SRGBColorSpace;
      p2Tex.needsUpdate = true;
      secondaryPlanet.material.map = p2Tex;
      secondaryPlanet.material.needsUpdate = true;
    }
  }
  syncNebulae(route);

  // Fixed world-space positions inside the sphere (never move with player or camera)
  if (route === 'orbit') {
    if (heroPlanet.material.map) {
      heroPlanet.visible = true;
      heroPlanet.position.set(-1400, -450, 5200);
      heroPlanet.scale.set(3600, 3600, 1);
    } else {
      heroPlanet.visible = false;
    }
    if (secondaryPlanet.material.map) {
      secondaryPlanet.visible = true;
      secondaryPlanet.position.set(5200, 950, -1800);
      secondaryPlanet.scale.set(950, 950, 1);
    } else {
      secondaryPlanet.visible = false;
    }
  } else {
    heroPlanet.visible = false;
    if (secondaryPlanet.material.map) {
      secondaryPlanet.visible = true;
      secondaryPlanet.position.set(3400, 720, 2600);
      secondaryPlanet.scale.set(850, 850, 1);
    } else {
      secondaryPlanet.visible = false;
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

  // Match raceScene camera FOV and orientation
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

  // Move the camera through 3D world space inside the fixed sphere!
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
