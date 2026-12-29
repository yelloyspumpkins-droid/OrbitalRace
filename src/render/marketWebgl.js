import * as THREE from '../../vendor/three/three.module.js';
import { clamp } from '../core/math.js';
import { state } from '../core/state.js';
import { currentBaseBayId } from '../ui/dom.js';
import { MARKET_MESH_DATA } from '../data/marketMesh.js';
import { createEquippedShipGroup } from './hangarWebgl.js';

const MARKET_SHOPS = [
  { id: 'repair', label: 'Техцентр · Состояние и ремонт', center: [-71, -3, 24], size: [38, 34, 52] },
  { id: 'skins', label: 'Бар стилей · Скины', center: [-35, 4, 4], size: [36, 34, 48] },
  { id: 'food', label: 'Второй этаж · Продукты', center: [1, 24, -20], size: [42, 22, 48] },
  { id: 'guides', label: 'Нижний зал · Руководства для пилотов', center: [1, 2, -14], size: [40, 22, 48] },
  { id: 'upgrades', label: 'Киоск модулей · Детали для лайнлидов', center: [35, 3, 4], size: [34, 32, 48] },
  { id: 'pawn', label: 'Лавка · Рынок ростовщиков', center: [69, -3, 24], size: [38, 32, 52] },
];

function b64ToBuf(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8.buffer;
}

function makeGlowSpriteTex(r, g, b) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const gr = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  gr.addColorStop(0, `rgba(255,255,255,0.95)`);
  gr.addColorStop(0.28, `rgba(${r},${g},${b},0.82)`);
  gr.addColorStop(0.65, `rgba(${r},${g},${b},0.22)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let ctx3 = null;

function initMarketWebgl() {
  if (ctx3) return ctx3;
  const canvas = document.getElementById('marketWebgl');
  if (!canvas) return null;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040b18);

  const camera = new THREE.PerspectiveCamera(22, 16 / 9, 1, 4000);

  // Cosmic starfield & subtle blue nebula backdrop
  const starCount = 1100;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  let seed = 43543;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < starCount; i++) {
    const theta = rnd() * Math.PI * 2;
    const phi = Math.acos(2 * rnd() - 1);
    const rad = 1100 + rnd() * 500;
    starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = rad * Math.cos(phi);
    starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
    const tint = 0.65 + rnd() * 0.35;
    starCol[i * 3] = tint * (0.72 + 0.28 * rnd());
    starCol[i * 3 + 1] = tint * (0.85 + 0.15 * rnd());
    starCol[i * 3 + 2] = tint;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({ size: 2.6, vertexColors: true, transparent: true, opacity: 0.85, fog: false });
  scene.add(new THREE.Points(starGeo, starMat));

  // Nebula glow sprites far behind market
  const nebTex = makeGlowSpriteTex(42, 138, 255);
  for (const [nx, ny, nz, sc, op] of [
    [-260, 120, -650, 720, 0.22],
    [240, -60, -720, 820, 0.18],
    [0, 160, -820, 960, 0.16],
  ]) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: nebTex, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.position.set(nx, ny, nz);
    sp.scale.set(sc, sc * 0.65, 1);
    scene.add(sp);
  }

  // Lighting
  scene.add(new THREE.AmbientLight(0xdcebff, 1.48));
  const key = new THREE.DirectionalLight(0xe8f4ff, 0.82);
  key.position.set(140, 220, 340);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x52c8ff, 0.42);
  rim.position.set(-220, -90, 180);
  scene.add(rim);

  // Market 3D mesh
  const pos = new Float32Array(b64ToBuf(MARKET_MESH_DATA.pos));
  const norm = new Float32Array(b64ToBuf(MARKET_MESH_DATA.norm));
  const uv = new Float32Array(b64ToBuf(MARKET_MESH_DATA.uv));
  for (let i = 1; i < uv.length; i += 2) uv[i] = 1.0 - uv[i];
  const fIdx = new Uint32Array(b64ToBuf(MARKET_MESH_DATA.frontIdx));
  const bIdx = new Uint32Array(b64ToBuf(MARKET_MESH_DATA.backIdx));

  const geoFront = new THREE.BufferGeometry();
  geoFront.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geoFront.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geoFront.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geoFront.setIndex(new THREE.BufferAttribute(fIdx, 1));

  const geoBack = new THREE.BufferGeometry();
  geoBack.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geoBack.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geoBack.setIndex(new THREE.BufferAttribute(bIdx, 1));

  const texLoader = new THREE.TextureLoader();
  const baseTex = texLoader.load(MARKET_MESH_DATA.baseTex);
  baseTex.colorSpace = THREE.SRGBColorSpace;
  baseTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const emTex = texLoader.load(MARKET_MESH_DATA.emTex);
  emTex.colorSpace = THREE.SRGBColorSpace;
  emTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const matFront = new THREE.MeshStandardMaterial({
    map: baseTex,
    emissiveMap: emTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.95,
    roughness: 0.56,
    metalness: 0.16,
    side: THREE.DoubleSide,
  });
  const matBack = new THREE.MeshStandardMaterial({
    color: 0x202736,
    roughness: 0.72,
    metalness: 0.42,
    side: THREE.DoubleSide,
  });

  const marketGroup = new THREE.Group();
  marketGroup.add(new THREE.Mesh(geoFront, matFront));
  marketGroup.add(new THREE.Mesh(geoBack, matBack));

  // Under-deck cyan thruster glows matching IMG_0633.png
  const thrustTex = makeGlowSpriteTex(40, 195, 255);
  const thrusters = [];
  for (const [tx, ty, tz, sc] of [
    [-78, -28, 22, 24],
    [-16, -24, 14, 22],
    [66, -29, 24, 24],
  ]) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: thrustTex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sp.position.set(tx, ty, tz);
    sp.scale.set(sc, sc, 1);
    marketGroup.add(sp);
    thrusters.push(sp);
  }

  // Interactive invisible shop hitboxes
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMeshes = [];
  for (const shop of MARKET_SHOPS) {
    const hm = new THREE.Mesh(new THREE.BoxGeometry(shop.size[0], shop.size[1], shop.size[2]), hitMat);
    hm.position.set(shop.center[0], shop.center[1], shop.center[2]);
    hm.userData.shop = shop;
    marketGroup.add(hm);
    hitMeshes.push(hm);
  }
  scene.add(marketGroup);

  // Star Highway approach lane markers leading straight into the market recess
  const leadPts = [];
  const leadCols = [];
  for (let z = 92; z <= 420; z += 14) {
    const fade = Math.max(0.1, 1 - (z - 92) / 340);
    for (const lx of [-12, -4, 4, 12]) {
      leadPts.push(lx, -10.5, z);
      leadCols.push(0.45 * fade, 0.78 * fade, 1.0 * fade);
    }
  }
  const leadGeo = new THREE.BufferGeometry();
  leadGeo.setAttribute('position', new THREE.Float32BufferAttribute(leadPts, 3));
  leadGeo.setAttribute('color', new THREE.Float32BufferAttribute(leadCols, 3));
  scene.add(new THREE.Points(leadGeo, new THREE.PointsMaterial({ size: 2.8, vertexColors: true, transparent: true, opacity: 0.75, fog: false })));

  // Player's equipped ship approaching the market
  const shipHolder = new THREE.Group();
  scene.add(shipHolder);

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  ctx3 = {
    canvas,
    renderer,
    scene,
    camera,
    marketGroup,
    shipHolder,
    thrusters,
    hitMeshes,
    raycaster,
    pointerNdc,
    lastBayId: null,
    yawOffset: 0,
    pitchOffset: 0,
  };
  return ctx3;
}

export function resetMarketCamera() {
  if (!ctx3) return;
  ctx3.yawOffset = 0;
  ctx3.pitchOffset = 0;
}

export function orbitMarketCamera(dx, dy) {
  if (!ctx3) return;
  ctx3.yawOffset = clamp(ctx3.yawOffset + dx * 0.0045, -0.34, 0.34);
  ctx3.pitchOffset = clamp(ctx3.pitchOffset + dy * 0.0035, -0.18, 0.22);
}

export function pickMarketShop(clientX, clientY) {
  if (!ctx3) return null;
  const rect = ctx3.canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  ctx3.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ctx3.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  ctx3.raycaster.setFromCamera(ctx3.pointerNdc, ctx3.camera);
  const hits = ctx3.raycaster.intersectObjects(ctx3.hitMeshes, false);
  if (!hits.length) return null;
  return hits[0].object.userData.shop || null;
}

export function renderWebglMarket(dt = 1 / 60) {
  const c = initMarketWebgl();
  if (!c) return false;

  const w = Math.max(1, window.innerWidth || state.W || 960);
  const h = Math.max(1, window.innerHeight || state.H || 540);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (c.canvas.width !== Math.round(w * dpr) || c.canvas.height !== Math.round(h * dpr)) {
    c.renderer.setPixelRatio(dpr);
    c.renderer.setSize(w, h, false);
    c.camera.aspect = w / h;
    c.camera.updateProjectionMatrix();
  }

  // Sync player's equipped ship mesh
  const bayId = currentBaseBayId();
  if (c.lastBayId !== bayId) {
    c.lastBayId = bayId;
    while (c.shipHolder.children.length) c.shipHolder.remove(c.shipHolder.children[0]);
    const ship = createEquippedShipGroup(bayId);
    ship.scale.setScalar(2.6);
    ship.rotation.y = Math.PI;
    c.shipHolder.add(ship);
  }

  // Advance approach animation (0 -> 1 over ~3.4s)
  if (!state.marketApproach) state.marketApproach = { t: 0, welcomed: false, canShop: false };
  if (state.marketApproach.t < 1) {
    state.marketApproach.t = Math.min(1, state.marketApproach.t + dt / 3.4);
  }
  const t = state.marketApproach.t;
  const s = t * t * (3 - 2 * t);
  const hover = Math.sin((state.clock || 0) * 1.9) * 0.45;

  // Ship flies straight past the finish line and stops right in the middle of the market's L-shaped recess
  c.shipHolder.position.set(
    0,
    -6.0 + (-8.5 - -6.0) * s + hover,
    315 + (82 - 315) * s
  );
  c.shipHolder.rotation.z = Math.sin((state.clock || 0) * 1.2) * 0.025;
  c.shipHolder.rotation.x = -(1 - s) * 0.04;

  // Subtle thruster pulse
  for (let i = 0; i < c.thrusters.length; i++) {
    c.thrusters[i].material.opacity = 0.72 + 0.18 * Math.sin((state.clock || 0) * 5 + i * 2.1);
  }

  // Camera follows behind ship and settles at full market framing + gentle orbit offset
  const baseCamDist = w / h < 1.25 ? 560 : 485;
  const camDist = 375 + (baseCamDist - 375) * s;
  const yaw = c.yawOffset * s;
  const pitch = c.pitchOffset * s;
  const camY = 6 + (10 - 6) * s + Math.sin(pitch) * camDist * 0.45;
  const camX = Math.sin(yaw) * camDist;
  const camZ = Math.cos(yaw) * camDist;
  c.camera.position.set(camX, camY, camZ);
  c.camera.lookAt(0, 2, 0);

  c.renderer.render(c.scene, c.camera);

  if (t >= 1 && !state.marketApproach.welcomed) {
    state.marketApproach.welcomed = true;
    state.hooks.onMarketWelcome?.();
  }
  return true;
}
