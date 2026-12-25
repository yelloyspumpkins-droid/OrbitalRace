import * as THREE from '../../vendor/three/three.module.js';
import { TAU, clamp, mix, smooth } from '../core/math.js';
import { state } from '../core/state.js';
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

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function isCanvasOrLoadedImage(img) {
  return Boolean(img && (img instanceof HTMLCanvasElement || (img.complete && img.naturalWidth > 0)));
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

    camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);

    // 360-degree seamless sky dome
    const domeGeo = new THREE.SphereGeometry(1800, 48, 24);
    const domeMat = new THREE.MeshBasicMaterial({
      color: '#060a14',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    skyDome = new THREE.Mesh(domeGeo, domeMat);
    scene.add(skyDome);

    // Distant planets (for Orbit route)
    heroPlanet = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false })
    );
    heroPlanet.visible = false;
    scene.add(heroPlanet);

    secondaryPlanet = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, opacity: 0.58, depthWrite: false, depthTest: false })
    );
    secondaryPlanet.visible = false;
    scene.add(secondaryPlanet);

    // Subtle 3D starfield for depth
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = (i * 2.399963) % TAU;
      const r = 420 + ((i * 73) % 900);
      const y = (((i * 197) % 1000) / 1000 - 0.5) * 900;
      starPos[i * 3] = Math.cos(a) * r;
      starPos[i * 3 + 1] = y;
      starPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: '#dbeafe', size: 2.2, transparent: true, opacity: 0.65, depthWrite: false });
    starPoints = new THREE.Points(starGeo, starMat);
    scene.add(starPoints);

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
  const img = route === 'orbit' ? state.sky : route === 'duel' && state.duelSky ? state.duelSky : state.starSky;
  const imgReady = isCanvasOrLoadedImage(img);
  const p1Ready = isCanvasOrLoadedImage(state.planetSprite);
  const p2Ready = isCanvasOrLoadedImage(state.secondaryPlanetSprite);
  const key = `${route}:${imgReady}:${p1Ready}:${p2Ready}`;
  if (key === lastDomeKey) return;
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

  camera.aspect = W / Math.max(1, H);
  camera.fov = (2 * Math.atan(H / (2 * focal)) * 180) / Math.PI;
  camera.updateProjectionMatrix();
  camera.position.set(0, 0, 0);
  camera.lookAt(
    Math.sin(cYaw) * Math.cos(cPitch),
    Math.sin(cPitch),
    -Math.cos(cYaw) * Math.cos(cPitch)
  );

  syncSkyDome();

  const angle = (TAU * player.z) / Math.max(1, race.length);
  const isOrbit = race.kind === 'orbit';
  skyDome.rotation.y = isOrbit ? angle : angle * 0.35;

  // Position Orbit planets in 360° world space
  if (isOrbit) {
    if (heroPlanet.material.map) {
      heroPlanet.visible = true;
      const a1 = angle - 0.95;
      const r1 = 1400;
      heroPlanet.position.set(Math.sin(a1) * r1, -240, -Math.cos(a1) * r1);
      heroPlanet.scale.set(920, 920, 1);
    } else {
      heroPlanet.visible = false;
    }
    if (secondaryPlanet.material.map) {
      secondaryPlanet.visible = true;
      const a2 = angle + 2.1;
      const r2 = 1500;
      secondaryPlanet.position.set(Math.sin(a2) * r2, 340, -Math.cos(a2) * r2);
      secondaryPlanet.scale.set(220, 220, 1);
    } else {
      secondaryPlanet.visible = false;
    }
  } else {
    heroPlanet.visible = false;
    secondaryPlanet.visible = false;
  }

  // Subtle starfield drift
  if (starPoints) {
    starPoints.rotation.y = angle * 0.15;
  }

  renderer.render(scene, camera);
  return true;
}
