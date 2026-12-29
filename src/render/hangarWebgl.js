import * as THREE from '../../vendor/three/three.module.js';
import { Reflector } from '../../vendor/three/Reflector.js';
import { TAU, clamp } from '../core/math.js';
import { state, bayPosition } from '../core/state.js';
import { HANGAR_FLOOR, ROOM_HALF, FREIGHT_DEPTH, HANGAR_LIGHTS, getHangarBay } from '../data/constants.js';
import { hullXYZ, hullPanels, hullEnamel, hullOutlets, lowerSockets } from '../data/hullMesh.js';
import { getPilotMesh } from '../data/pilotMesh.js';
import { getSportikMesh } from '../data/sportikMesh.js';
import { getAlpha2Mesh } from '../data/alpha2Mesh.js';
import { getAlpha3Mesh } from '../data/alpha3Mesh.js';
import { $, baseBaySlots, currentBaseBayId } from '../ui/dom.js';
import { laintWallet, equippedShipSkin, equippedPilotSkin, getShipIntegrity } from '../game/economy.js';
import { captureRaceBackdrop, isRacePlanetTexReady } from './raceWebgl.js';

let renderer = null;
let scene = null;
let camera = null;
let reflector = null;
let themeLights = [];
let pillarMats = [];
let padArcMats = [];
let centerDoorMat = null;
let spaceMesh = null;
let flybyGroup = null;
let shipGroup = null;
let shipMesh = null;
let pilotGroup = null;
let pilotMesh = null;
let sparkGroup = null;
let mistSprites = [];
let initialized = false;
let webglFailed = false;
let lastThemeKey = '';
let lastShipKey = '';
let lastPilotKey = '';
let lastW = 0;
let lastH = 0;

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

function makeProceduralTex(w, h, drawFn, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  drawFn(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFloorTextures() {
  const map = makeProceduralTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#1b2029';
    ctx.fillRect(0, 0, w, h);
    // Subtle brushed steel grain
    for (let i = 0; i < 420; i++) {
      const y = Math.random() * h;
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, w, 1 + Math.random() * 2);
    }
    // 2x2 steel plate bevel seams
    const step = w / 2;
    ctx.strokeStyle = '#0c0f14';
    ctx.lineWidth = 4;
    for (let x = 0; x <= w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, x); ctx.lineTo(w, x); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(130, 155, 190, 0.14)';
    ctx.lineWidth = 1.5;
    for (let x = 3; x < w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, x); ctx.lineTo(w, x); ctx.stroke();
    }
    // Corner bolts
    ctx.fillStyle = '#333c4c';
    for (let gx = 0; gx < 2; gx++) {
      for (let gy = 0; gy < 2; gy++) {
        for (const [ox, oy] of [[14, 14], [step - 14, 14], [14, step - 14], [step - 14, step - 14]]) {
          ctx.beginPath();
          ctx.arc(gx * step + ox, gy * step + oy, 3, 0, TAU);
          ctx.fill();
        }
      }
    }
  }, 7, 7);
  return map;
}

function makeShutterTex() {
  return makeProceduralTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#242832';
    ctx.fillRect(0, 0, w, h);
    // Yellow-black caution header
    ctx.fillStyle = '#181a20';
    ctx.fillRect(0, 0, w, 24);
    ctx.fillStyle = '#d49e26';
    for (let x = -32; x < w + 32; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 24);
      ctx.lineTo(x + 14, 24);
      ctx.lineTo(x + 26, 0);
      ctx.lineTo(x + 12, 0);
      ctx.closePath();
      ctx.fill();
    }
    // Ribbed horizontal slats
    for (let y = 28; y < h; y += 26) {
      ctx.fillStyle = '#313643';
      ctx.fillRect(4, y, w - 8, 20);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(4, y, w - 8, 3);
      ctx.fillStyle = '#12151b';
      ctx.fillRect(4, y + 20, w - 8, 4);
    }
  }, 1, 1);
}

function makeCrateTex() {
  return makeProceduralTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#2d323d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#171a21';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#3e4554';
    ctx.fillRect(22, 22, w - 44, 18);
    ctx.fillRect(22, h - 40, w - 44, 18);
    ctx.fillStyle = '#75684d';
    ctx.fillRect(w * 0.62, h * 0.56, 52, 22);
  }, 1, 1);
}

function makeHazardTex() {
  return makeProceduralTex(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#14171e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cf9a24';
    for (let x = -64; x < w + 64; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + 20, h);
      ctx.lineTo(x + 44, 0);
      ctx.lineTo(x + 24, 0);
      ctx.closePath();
      ctx.fill();
    }
  }, 4, 1);
}

function makeTurntableTex() {
  return makeProceduralTex(512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.fillStyle = '#1b2029';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#252b36';
    ctx.beginPath(); ctx.arc(cx, cy, w * 0.48, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1a2c36';
    ctx.beginPath(); ctx.arc(cx, cy, w * 0.31, 0, TAU); ctx.fill();
    ctx.fillStyle = '#202631';
    ctx.beginPath(); ctx.arc(cx, cy, w * 0.18, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#10141c';
    ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * w * 0.18, cy + Math.sin(a) * h * 0.18);
      ctx.lineTo(cx + Math.cos(a) * w * 0.48, cy + Math.sin(a) * h * 0.48);
      ctx.stroke();
    }
  }, 1, 1);
}

function makeMonitorTex(lines) {
  return makeProceduralTex(320, 180, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(8, 38, 62, 0.88)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(18, 28, 48, 0.65)';
    ctx.fillRect(10, 10, w - 20, 32);
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#9af5ff';
    ctx.shadowColor = '#22cfff';
    ctx.shadowBlur = 10;
    ctx.font = 'bold 20px monospace';
    ctx.fillText(lines[0], 20, 33);
    ctx.font = 'bold 23px monospace';
    ctx.fillText(lines[1], 20, 76);
    ctx.fillText(lines[2], 20, 112);
    ctx.font = 'bold 18px monospace';
    ctx.fillText(lines[3], 20, 148);
  }, 1, 1);
}

function makeMistTex() {
  return makeProceduralTex(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(180, 220, 255, 0.24)');
    g.addColorStop(1, 'rgba(180, 220, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }, 1, 1);
}

function activeThemeColors() {
  const route = $('route')?.value || 'orbit';
  const base = HANGAR_LIGHTS[route] || HANGAR_LIGHTS.orbit;
  return {
    route,
    core: new THREE.Color(base.core || '#ff2a55'),
    strip: new THREE.Color(base.strip || '#ff4d6d'),
    edge: new THREE.Color(base.edge || '#991b35'),
    cyan: new THREE.Color('#67e8f9'),
  };
}

function buildShipGeometry() {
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
  return geo;
}

function buildPilotGeometry(isBlack) {
  const mesh = getPilotMesh(isBlack);
  const { coords, norms, uvs, faces } = mesh;
  const nVerts = (coords.length / 3) | 0;
  const pos = new Float32Array(nVerts * 3);
  const nrm = new Float32Array(nVerts * 3);
  const uv = new Float32Array(nVerts * 2);
  const s = 2.55 / 10000;
  for (let i = 0; i < nVerts; i++) {
    pos[i * 3] = coords[i * 3] * s;
    pos[i * 3 + 1] = coords[i * 3 + 1] * s;
    pos[i * 3 + 2] = coords[i * 3 + 2] * s;
    nrm[i * 3] = norms[i * 3] / 127;
    nrm[i * 3 + 1] = norms[i * 3 + 1] / 127;
    nrm[i * 3 + 2] = norms[i * 3 + 2] / 127;
    uv[i * 2] = uvs[i * 2] / 65535;
    uv[i * 2 + 1] = uvs[i * 2 + 1] / 65535;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(faces, 1));
  return geo;
}

function initWebglHangar(canvas) {
  if (initialized || webglFailed) return !webglFailed;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#090b12');
    scene.fog = new THREE.FogExp2('#090b12', 0.018);

    camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.2, 120);

    // Ambient + hemisphere + key overhead + subtle front fill lights
    scene.add(new THREE.AmbientLight('#9ab0d0', 0.72));
    scene.add(new THREE.HemisphereLight('#bfd6ff', '#1a202c', 0.58));
    const fillLight = new THREE.DirectionalLight('#b8d4ff', 0.28);
    fillLight.position.set(-2, 4.5, 11);
    scene.add(fillLight);
    const dirLight = new THREE.DirectionalLight('#fff2e6', 1.45);
    dirLight.position.set(3.5, 11.5, 6.5);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 35;
    dirLight.shadow.camera.left = -10;
    dirLight.shadow.camera.right = 10;
    dirLight.shadow.camera.top = 10;
    dirLight.shadow.camera.bottom = -10;
    scene.add(dirLight);

    const floorTex = makeFloorTextures();
    const shutterTex = makeShutterTex();
    const crateTex = makeCrateTex();
    const hazardTex = makeHazardTex();
    const turntableTex = makeTurntableTex();

    // Planar Reflector + translucent PBR steel floor above it for glossy reflections
    const floorGeo = new THREE.PlaneGeometry(ROOM_HALF * 2, ROOM_HALF * 2);
    reflector = new Reflector(floorGeo, {
      clipBias: 0.003,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x333c4c,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = HANGAR_FLOOR - 0.01;
    scene.add(reflector);

    const floorOverlayMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      metalness: 0.72,
      roughness: 0.34,
      transparent: true,
      opacity: 0.76,
    });
    const floorOverlay = new THREE.Mesh(floorGeo, floorOverlayMat);
    floorOverlay.rotation.x = -Math.PI / 2;
    floorOverlay.position.y = HANGAR_FLOOR;
    floorOverlay.receiveShadow = true;
    scene.add(floorOverlay);

    // Hazard stripes along left & right equipment zones
    const hazardMat = new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.55, metalness: 0.2 });
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 11), hazardMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(side * (ROOM_HALF - 4.4), HANGAR_FLOOR + 0.006, -5.2);
      scene.add(strip);
    }

    // Center Turntable Platform
    const padBase = new THREE.Mesh(
      new THREE.CylinderGeometry(5.18, 5.45, 0.12, 64),
      new THREE.MeshStandardMaterial({ map: turntableTex, metalness: 0.65, roughness: 0.35 })
    );
    padBase.position.set(0, HANGAR_FLOOR + 0.03, 0);
    padBase.receiveShadow = true;
    scene.add(padBase);

    // Dual-tone glowing turntable arcs (red/theme + cyan)
    for (let seg = 0; seg < 8; seg++) {
      const isCyan = seg % 2 === 1;
      const mat = new THREE.MeshBasicMaterial({ color: isCyan ? '#67e8f9' : '#ff2a55' });
      if (!isCyan) padArcMats.push(mat);
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(4.84, 5.02, 14, 1, (seg * TAU) / 8 + 0.06, TAU / 8 - 0.18),
        mat
      );
      arc.rotation.x = -Math.PI / 2;
      arc.position.y = HANGAR_FLOOR + 0.095;
      scene.add(arc);
    }

    // 4 Mechanical Docking Clamps
    const clampMat = new THREE.MeshStandardMaterial({ color: '#3b4252', metalness: 0.72, roughness: 0.35 });
    for (const deg of [42, 138, 222, 318]) {
      const a = (deg * Math.PI) / 180;
      const grp = new THREE.Group();
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.18, 1.05), clampMat);
      strut.position.set(0, 0.08, 0);
      strut.rotation.x = 0.14;
      strut.castShadow = true;
      grp.add(strut);
      const ledMat = new THREE.MeshBasicMaterial({ color: deg < 180 ? '#67e8f9' : '#ff2a55' });
      if (deg >= 180) padArcMats.push(ledMat);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.08), ledMat);
      led.position.set(0, 0.18, -0.2);
      grp.add(led);
      grp.position.set(5.15 * Math.cos(a), HANGAR_FLOOR + 0.04, 5.15 * Math.sin(a));
      grp.rotation.y = -a + Math.PI / 2;
      scene.add(grp);
    }

    // Hangar Walls, Pillars, Doors & Panoramic Window
    const wallMat = new THREE.MeshStandardMaterial({ color: '#1b1f29', metalness: 0.55, roughness: 0.55 });
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: '#10131a', metalness: 0.65, roughness: 0.45 });
    const shutterMat = new THREE.MeshStandardMaterial({ map: shutterTex, metalness: 0.52, roughness: 0.45 });
    const bayW = (ROOM_HALF * 2) / 6;

    // Back wall lower & outer upper panels (leaving 3-bay panoramic window open)
    const backLower = new THREE.Mesh(new THREE.BoxGeometry(ROOM_HALF * 2, 5.3, 0.4), wallMat);
    backLower.position.set(0, HANGAR_FLOOR + 2.65, -ROOM_HALF);
    backLower.receiveShadow = true;
    scene.add(backLower);

    for (const bx of [-ROOM_HALF + bayW * 0.5, -ROOM_HALF + bayW * 4.5, -ROOM_HALF + bayW * 5.5]) {
      const upperSide = new THREE.Mesh(new THREE.BoxGeometry(bayW, 6.2, 0.4), wallMat);
      upperSide.position.set(bx, HANGAR_FLOOR + 8.4, -ROOM_HALF);
      scene.add(upperSide);
    }
    const headerBeam = new THREE.Mesh(new THREE.BoxGeometry(ROOM_HALF * 2, 0.6, 0.5), darkTrimMat);
    headerBeam.position.set(0, HANGAR_FLOOR + 11.4, -ROOM_HALF);
    scene.add(headerBeam);

    // Side walls (left & right)
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(0.4, 11.5, ROOM_HALF * 2), wallMat);
      sw.position.set(side * ROOM_HALF, HANGAR_FLOOR + 5.75, 0);
      scene.add(sw);
    }

    // 3 Blast Doors + Glowing Header Light Bars
    for (let i = 1; i <= 3; i++) {
      const dx = -ROOM_HALF + bayW * i + bayW * 0.5 + 0.2;
      const doorW = bayW - 1.55;
      const door = new THREE.Mesh(new THREE.BoxGeometry(doorW, 4.05, 0.14), shutterMat);
      door.position.set(dx, HANGAR_FLOOR + 2.025, -ROOM_HALF + 0.22);
      scene.add(door);

      const isCenter = i === 2;
      const barMat = new THREE.MeshBasicMaterial({ color: isCenter ? '#ff2a55' : '#67e8f9' });
      if (isCenter) centerDoorMat = barMat;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.8, 0.12, 0.08), barMat);
      bar.position.set(dx, HANGAR_FLOOR + 4.42, -ROOM_HALF + 0.24);
      scene.add(bar);
    }

    // Vertical Glowing LED Columns & Horizontal LED Strip
    for (let i = 0; i < 6; i++) {
      const px = -ROOM_HALF + bayW * i + 0.49;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.44, 11.4, 0.28), darkTrimMat);
      housing.position.set(px, HANGAR_FLOOR + 5.7, -ROOM_HALF + 0.16);
      scene.add(housing);

      const ledMat = new THREE.MeshBasicMaterial({ color: '#ff2a55' });
      pillarMats.push(ledMat);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 11.2, 0.08), ledMat);
      strip.position.set(px, HANGAR_FLOOR + 5.7, -ROOM_HALF + 0.30);
      scene.add(strip);

      if (i % 2 === 1) {
        const pl = new THREE.PointLight('#ff2a55', 6.5, 16, 1.8);
        pl.position.set(px, HANGAR_FLOOR + 3.2, -ROOM_HALF + 1.8);
        scene.add(pl);
        themeLights.push(pl);
      }
    }
    const hLedMat = new THREE.MeshBasicMaterial({ color: '#ff4d6d' });
    pillarMats.push(hLedMat);
    const hStrip = new THREE.Mesh(new THREE.BoxGeometry(ROOM_HALF * 2, 0.09, 0.08), hLedMat);
    hStrip.position.set(0, HANGAR_FLOOR + 5.34, -ROOM_HALF + 0.28);
    scene.add(hStrip);


    // 2 Hanging Holographic Telemetry Monitors below panoramic window
    const monLines = [
      ['SYS // 04-A', 'ΔV  912.4', 'CORE 98.6%', 'ORB-01 [OK]'],
      ['NAV // 77-X', 'SYNC 100%', 'FLUX 0.42', 'SEC-5 [15]'],
    ];
    for (let mi = 0; mi < 2; mi++) {
      const mx = -ROOM_HALF + (2 + mi) * bayW + 0.48;
      const mTex = makeMonitorTex(monLines[mi]);
      const mon = new THREE.Mesh(
        new THREE.PlaneGeometry(2.7, 1.5),
        new THREE.MeshBasicMaterial({ map: mTex, transparent: true, opacity: 0.94 })
      );
      mon.position.set(mx, HANGAR_FLOOR + 5.4, -ROOM_HALF + 0.75);
      scene.add(mon);
    }

    // Space Backdrop behind Panoramic Window + Flying Ship
    spaceMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(bayW * 3 + 1.2, 6.4),
      new THREE.MeshBasicMaterial({ color: '#1b0b18' })
    );
    spaceMesh.position.set(-ROOM_HALF + bayW * 2.5, HANGAR_FLOOR + 8.4, -ROOM_HALF - 1.2);
    scene.add(spaceMesh);

    flybyGroup = new THREE.Group();
    const flyBody = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 1.35, 4),
      new THREE.MeshBasicMaterial({ color: '#7dd3fc' })
    );
    flyBody.rotation.z = -Math.PI / 2;
    flybyGroup.add(flyBody);
    flybyGroup.position.set(0, HANGAR_FLOOR + 8.2, -ROOM_HALF - 0.6);
    scene.add(flybyGroup);

    // Cargo Crates on Pallets, Tool Carts, & Diagnostic Terminals
    const crateMat = new THREE.MeshStandardMaterial({ map: crateTex, metalness: 0.45, roughness: 0.55 });
    const palletMat = new THREE.MeshStandardMaterial({ color: '#6b533b', roughness: 0.85, metalness: 0.1 });
    const crateLayout = [
      [-11.8, 0, -11.5, 1.8, 1.3, 1.5],
      [-11.8, 1.3, -11.5, 1.4, 1.1, 1.3],
      [-9.8, 0, -11.8, 1.6, 1.0, 1.4],
      [9.4, 0, -11.6, 1.8, 1.4, 1.5],
      [9.4, 1.4, -11.6, 1.5, 1.2, 1.3],
      [11.6, 0, -11.2, 1.7, 1.6, 1.6],
      [11.6, 1.6, -11.2, 1.3, 1.1, 1.3],
      [-12.2, 0, -7.8, 1.5, 1.2, 1.5],
      [12.0, 0, -7.4, 1.6, 1.4, 1.5],
    ];
    for (const [cx, cy, cz, w, h, d] of crateLayout) {
      if (cy === 0) {
        const pal = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.14, d + 0.2), palletMat);
        pal.position.set(cx, HANGAR_FLOOR + 0.07, cz);
        scene.add(pal);
      }
      const crate = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), crateMat);
      crate.position.set(cx, HANGAR_FLOOR + 0.14 + cy + h / 2, cz);
      crate.castShadow = true;
      crate.receiveShadow = true;
      scene.add(crate);
    }

    // 2 Rolling Tool Carts & 2 Diagnostic Terminals
    const cartMat = new THREE.MeshStandardMaterial({ color: '#3b4252', metalness: 0.6, roughness: 0.4 });
    const termMat = new THREE.MeshStandardMaterial({ color: '#242934', metalness: 0.65, roughness: 0.35 });
    const screenMat = new THREE.MeshBasicMaterial({ color: '#58e2ff' });
    for (const [tx, tz, drawerCol] of [[-7.2, -7.5, '#992b3b'], [7.0, -7.1, '#2b6c82']]) {
      const cart = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.86, 0.68), cartMat);
      cart.position.set(tx, HANGAR_FLOOR + 0.52, tz);
      cart.castShadow = true;
      scene.add(cart);
      const drawer = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.36, 0.06), new THREE.MeshStandardMaterial({ color: drawerCol }));
      drawer.position.set(tx, HANGAR_FLOOR + 0.65, tz + 0.35);
      scene.add(drawer);
    }
    for (const [tx, tz] of [[-10.4, -4.2], [10.3, -4.2]]) {
      const term = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.55, 0.72), termMat);
      term.position.set(tx, HANGAR_FLOOR + 0.775, tz);
      term.castShadow = true;
      scene.add(term);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.54), screenMat);
      scr.position.set(tx, HANGAR_FLOOR + 1.12, tz + 0.37);
      scene.add(scr);
    }

    // Subtle Rim Mist Sprites
    const mistTex = makeMistTex();
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.25, depthWrite: false }));
      sp.scale.set(2.8, 0.9, 1);
      scene.add(sp);
      mistSprites.push(sp);
    }

    // Ship & Pilot Groups
    shipGroup = new THREE.Group();
    scene.add(shipGroup);
    pilotGroup = new THREE.Group();
    scene.add(pilotGroup);
    sparkGroup = new THREE.Group();
    scene.add(sparkGroup);

    initialized = true;
    return true;
  } catch (err) {
    console.warn('WebGL Hangar fallback to 2D:', err);
    webglFailed = true;
    return false;
  }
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
    [0.54 * spanScale, 2.10 * lenScale],
    [1.18 * spanScale, 0.72],
    [1.76 * spanScale, -1.08],
    [1.58 * spanScale, -2.42],
    [0.72 * spanScale, -2.58],
    [-0.72 * spanScale, -2.58],
    [-1.58 * spanScale, -2.42],
    [-1.76 * spanScale, -1.08],
    [-1.18 * spanScale, 0.72],
    [-0.54 * spanScale, 2.10 * lenScale],
  ];
  const shape = new THREE.Shape();
  rim.forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
  shape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.14,
    bevelSegments: 2,
  });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.24, 0);
  const hullMat = new THREE.MeshStandardMaterial({ color: '#3b4454', metalness: 0.45, roughness: 0.42 });
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hullMesh.userData.pickTab = 'ship';
  group.add(hullMesh);

  // Dorsal stripe & canopy
  const stripeMat = new THREE.MeshStandardMaterial({ color: accent, metalness: 0.35, roughness: 0.4 });
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.9 * spanScale, 0.06, 0.65), stripeMat);
  stripe.position.set(0, 0.4, 1.55 * lenScale);
  stripe.userData.pickTab = 'ship';
  group.add(stripe);

  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.28, 1.55),
    new THREE.MeshStandardMaterial({ color: '#243b53', metalness: 0.65, roughness: 0.2 })
  );
  canopy.position.set(0, 0.46, 0.15);
  canopy.userData.pickTab = 'ship';
  group.add(canopy);

  // Sponson pods & variant fins
  const sideMat = new THREE.MeshStandardMaterial({ color: '#2b323f', metalness: 0.5, roughness: 0.45 });
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 1.4), sideMat);
    pod.position.set(side * 1.38 * spanScale, 0.08, -1.48);
    pod.userData.pickTab = 'ship';
    group.add(pod);
    if (variant === 0) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 0.95), stripeMat);
      fin.position.set(side * 1.78 * spanScale, 0.24, -1.8);
      fin.rotation.z = side * 0.28;
      fin.userData.pickTab = 'ship';
      group.add(fin);
    }
  }
  if (variant === 1) {
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.62, 1.1), stripeMat);
    vFin.position.set(0, 0.62, -1.85);
    vFin.userData.pickTab = 'ship';
    group.add(vFin);
  } else if (variant === 2) {
    for (const side of [-1, 1]) {
      const fFin = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.07, 0.72), stripeMat);
      fFin.position.set(side * 0.95 * spanScale, 0.1, 1.45);
      fFin.userData.pickTab = 'ship';
      group.add(fFin);
    }
  }
  return group;
}

const customGeoCache = new Map();
function buildCustomShipGeometry(cacheKey, meshData) {
  if (customGeoCache.has(cacheKey)) return customGeoCache.get(cacheKey);
  const { coords, norms, uvs, faces } = meshData;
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
  customGeoCache.set(cacheKey, geo);
  return geo;
}

export function createEquippedShipGroup(bayId = currentBaseBayId()) {
  const grp = new THREE.Group();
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
  if (customSpec) {
    const geo = buildCustomShipGeometry(bayId, customSpec.mesh);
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
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.pickTab = 'ship';
    grp.add(m);
  } else if (bayId && bayId !== 'alpha-1') {
    grp.add(buildPlaceholderShipGroup(bayId));
  } else if (bayId === 'alpha-1') {
    const geo = buildShipGeometry();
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
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.pickTab = 'ship';
    grp.add(m);

    const nozMat = new THREE.MeshBasicMaterial({ color: skin.nozzle || '#67e8f9' });
    for (const [ox, oy, oz] of hullOutlets) {
      const noz = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.12), nozMat);
      noz.position.set(ox, oy, oz - 0.05);
      grp.add(noz);
    }
  }
  return grp;
}

function syncShipAndPilot(bayId) {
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
  const shipKey = `${bayId}:${Boolean(state.atlasImage)}:${customSpec ? customSpec.texIdx : -1}:${customReady}:${skin.id}`;
  if (shipKey !== lastShipKey) {
    lastShipKey = shipKey;
    while (shipGroup.children.length) shipGroup.remove(shipGroup.children[0]);
    const built = createEquippedShipGroup(bayId);
    while (built.children.length) {
      const c = built.children[0];
      built.remove(c);
      shipGroup.add(c);
    }
    shipMesh = shipGroup.children[0] || null;
  }

  const pSkin = equippedPilotSkin();
  const isBlack = pSkin.model === 'black';
  const texImg = state.modelTexImages?.[isBlack ? 1 : 0];
  const pilotKey = `${isBlack}:${Boolean(texImg && texImg.complete && texImg.naturalWidth)}`;
  if (pilotKey !== lastPilotKey) {
    lastPilotKey = pilotKey;
    while (pilotGroup.children.length) pilotGroup.remove(pilotGroup.children[0]);
    const pGeo = buildPilotGeometry(isBlack);
    let pMat;
    if (texImg && texImg.complete && texImg.naturalWidth) {
      const tex = new THREE.Texture(texImg);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      pMat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.24, roughness: 0.65 });
    } else {
      pMat = new THREE.MeshStandardMaterial({ color: isBlack ? '#222630' : '#c4243b', metalness: 0.25, roughness: 0.62 });
    }
    pilotMesh = new THREE.Mesh(pGeo, pMat);
    pilotMesh.castShadow = true;
    pilotMesh.receiveShadow = true;
    pilotMesh.userData.pickTab = 'pilot';
    pilotGroup.add(pilotMesh);
  }
}

export function renderWebglHangar() {
  const canvas = $('hangarWebgl');
  if (!canvas) return false;
  if (!initWebglHangar(canvas)) return false;

  const { W, H, yaw, pitch, zoom, clock } = state;
  if (W !== lastW || H !== lastH) {
    lastW = W;
    lastH = H;
    renderer.setSize(W, H, false);
  }

  // Match 2D camera framing
  const focal = Math.min(H * 1.03, W * 1.27);
  camera.aspect = W / Math.max(1, H);
  camera.fov = (2 * Math.atan(H / (2 * focal)) * 180) / Math.PI;
  camera.updateProjectionMatrix();

  const dist = (W / H < 0.85 ? 12.8 : 10.7) * zoom;
  const targetX = 0.75;
  const cx = targetX + dist * Math.sin(yaw) * Math.cos(pitch);
  const cy = 0.5 + dist * Math.sin(pitch);
  const cz = -dist * Math.cos(yaw) * Math.cos(pitch);
  camera.position.set(cx, cy, cz);
  camera.lookAt(targetX, 0.5, 0);

  // Sync theme colors & panoramic space backdrop
  const tc = activeThemeColors();
  const planetReady = isRacePlanetTexReady();
  const webglBackdrop = captureRaceBackdrop(tc.route, 1024, 512);
  const skyTexImg = tc.route === 'orbit' ? state.sky : tc.route === 'duel' ? state.duelSky : state.starSky;
  const themeKey = `${tc.route}:${Boolean(webglBackdrop)}:${planetReady ? 1 : 0}:${Boolean(skyTexImg)}:${Boolean(state.planetSprite)}`;
  if (themeKey !== lastThemeKey) {
    lastThemeKey = themeKey;
    pillarMats.forEach((m, idx) => m.color.copy(idx === pillarMats.length - 1 ? tc.strip : tc.core));
    padArcMats.forEach((m) => m.color.copy(tc.core));
    if (centerDoorMat) centerDoorMat.color.copy(tc.core);
    themeLights.forEach((l) => l.color.copy(tc.core));
    if (spaceMesh && webglBackdrop) {
      const tex = new THREE.CanvasTexture(webglBackdrop);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      spaceMesh.material.map = tex;
      spaceMesh.material.color.set('#ffffff');
      spaceMesh.material.needsUpdate = true;
    } else if (spaceMesh && skyTexImg) {
      const sc = document.createElement('canvas');
      sc.width = 1024;
      sc.height = 512;
      const sctx = sc.getContext('2d');
      const sliceH = Math.round(skyTexImg.height / 2.4);
      const sy = Math.round((skyTexImg.height - sliceH) * 0.42);
      sctx.drawImage(skyTexImg, 0, sy, skyTexImg.width, sliceH, 0, 0, 1024, 512);
      if (tc.route === 'orbit' && state.planetSprite) {
        sctx.drawImage(state.planetSprite, 24, -48, 340, 340);
      }
      if (tc.route === 'orbit' && state.secondaryPlanetSprite) {
        sctx.globalAlpha = 0.65;
        sctx.drawImage(state.secondaryPlanetSprite, 790, 90, 130, 130);
        sctx.globalAlpha = 1;
      }
      const tex = new THREE.CanvasTexture(sc);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      spaceMesh.material.map = tex;
      spaceMesh.material.color.set('#ffffff');
      spaceMesh.material.needsUpdate = true;
    }
  }

  // Animate flyby ship in panoramic window
  if (flybyGroup) {
    const period = 4.8;
    const phase = clock % period;
    if (phase < 2.2) {
      const t = phase / 2.2;
      flybyGroup.visible = true;
      flybyGroup.position.set(-7 + t * 14, HANGAR_FLOOR + 7.4 + t * 1.6, -ROOM_HALF - 0.6);
    } else {
      flybyGroup.visible = false;
    }
  }

  // Animate rim mist
  for (let i = 0; i < mistSprites.length; i++) {
    const a = clock * 0.14 + (i * TAU) / mistSprites.length;
    mistSprites[i].position.set(5.05 * Math.cos(a), HANGAR_FLOOR + 0.25, 5.05 * Math.sin(a));
  }

  // Active bay & carousel slide
  const position = bayPosition();
  const slots = baseBaySlots();
  const slotCount = slots.length;
  const nearest = Math.round(position);
  const slot = ((nearest % slotCount) + slotCount) % slotCount;
  const slotBayId = slots[slot] ?? null;
  const slideX = Math.sin((nearest - position) * 1.28) * 14;

  syncShipAndPilot(slotBayId);
  const hoverY = 0.05 * Math.sin(clock * 1.7);
  shipGroup.visible = Boolean(slotBayId);
  shipGroup.scale.setScalar(1.28);
  shipGroup.position.set(slideX, HANGAR_FLOOR + 0.42 * 1.28 + hoverY, 0);

  const pilotX = W / H < 0.85 ? 2.75 : 3.05;
  pilotGroup.visible = Boolean(slotBayId);
  pilotGroup.position.set(pilotX + slideX, HANGAR_FLOOR + 0.02, 0.25);

  // Subtle damage flicker when integrity < 80%
  const integrity = getShipIntegrity(slotBayId);
  if (integrity < 80 && Math.sin(clock * 17) > 0.72) {
    sparkGroup.visible = true;
    sparkGroup.position.set(slideX + 0.35 * Math.sin(clock * 3), HANGAR_FLOOR + 0.65 + hoverY, -0.4);
  } else {
    sparkGroup.visible = false;
  }

  renderer.render(scene, camera);
  return true;
}

export function pickCrewWebgl(clientX, clientY) {
  if (!initialized || !camera || !shipGroup || !pilotGroup) return null;
  const canvas = $('hangarWebgl');
  if (!canvas || canvas.hidden) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);
  const hits = raycaster.intersectObjects([shipGroup, pilotGroup], true);
  if (!hits.length) return null;
  let obj = hits[0].object;
  while (obj) {
    if (obj.userData?.pickTab) return obj.userData.pickTab;
    obj = obj.parent;
  }
  return null;
}
