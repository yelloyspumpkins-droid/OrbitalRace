import * as THREE from '../../vendor/three/three.module.js';
import { TAU, clamp, smooth } from '../core/math.js';
import { state } from '../core/state.js';
import { LANE, LEVEL, FORK_AT, GUARD_RADIUS, GUARD_AXIS_Y } from '../data/constants.js';
import { forkOffset, duelOffset, starOffset } from '../game/physics.js';
import { MARKET_PARTS_DATA } from '../data/marketMesh.js';
import { getRingMesh } from '../data/ringMesh.js';

const MARKET_SHOPS = [
  { id: 'repair', label: 'Ремонтный отсек · Состояние лайнлида', center: [-82, 42, 24], size: [60, 56, 56] },
  { id: 'skins', label: 'Бар стилей · Скины', center: [-44, 42, -12], size: [60, 56, 56] },
  { id: 'food', label: 'Второй этаж · Продукты', center: [0, 70, -52], size: [72, 38, 64] },
  { id: 'guides', label: 'Нижний зал · Руководства для пилотов', center: [0, 33, -52], size: [72, 36, 64] },
  { id: 'upgrades', label: 'Киоск модулей · Детали для лайнлидов', center: [44, 43, -12], size: [58, 56, 56] },
  { id: 'pawn', label: 'Лавка · Рынок ростовщиков', center: [82, 38, 24], size: [58, 52, 56] },
];

function b64ToBuf(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8.buffer;
}

function makeGlowTex(r, g, b) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const gr = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.28, `rgba(${r},${g},${b},0.82)`);
  gr.addColorStop(0.65, `rgba(${r},${g},${b},0.22)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const GUARD_STEP = 5;
const GUARD_RANGE = 185;

const guardPattern = [
  [[34, 0], [23, 23], [45, 34], [67, 23], [56, 0]], [[34, 0], [56, 0]],
  [[0, 11], [23, 23], [11, 45], [0, 45]], [[67, 23], [79, 45], [90, 45]], [[67, 23], [90, 11]],
  [[45, 34], [45, 56]], [[11, 45], [23, 67], [0, 79]], [[79, 45], [67, 67], [90, 79]],
  [[23, 67], [45, 56], [67, 67], [56, 90]], [[23, 67], [34, 90]], [[0, 0], [0, 11]], [[0, 79], [0, 90]],
];
const guardNodes = [];
const guardEdges = [];
{
  const indices = new Map();
  const bands = 30;
  const totalU = bands * 90;
  function node(band, [z, u]) {
    const wrappedU = (band * 90 + u) % totalU;
    const key = wrappedU * 100 + z;
    if (!indices.has(key)) {
      const angle = (TAU * wrappedU) / totalU;
      indices.set(key, guardNodes.length);
      guardNodes.push({ x: -Math.cos(angle), y: -Math.sin(angle), angle, z: (z / 90) * GUARD_STEP });
    }
    return indices.get(key);
  }
  for (let band = 0; band < bands; band++) {
    for (const path of guardPattern) {
      const ids = path.map((point) => node(band, point));
      for (let i = 1; i < ids.length; i++) guardEdges.push([ids[i - 1], ids[i]]);
    }
  }
}

const WALL_SEGS = 48;
const wallProfile = Array.from({ length: WALL_SEGS + 1 }, (_, i) => {
  const a = (TAU * i) / WALL_SEGS;
  return [-GUARD_RADIUS * Math.cos(a), GUARD_AXIS_Y - GUARD_RADIUS * Math.sin(a)];
});

function speedBlend() {
  const t = clamp((state.player.v * 3.6 - 560) / 200, 0, 1);
  return t * t * (3 - 2 * t);
}

function guardBlend() {
  const t = clamp((state.player.v * 3.6 - 700) / 150, 0, 1);
  return smooth(t);
}

function curvePoint(x, y, distance, offsetFn, yScale = 1, targetOffsetFn = offsetFn) {
  const z = state.player.z;
  const [cx0, cy0] = offsetFn(z);
  const [cx1, cy1] = targetOffsetFn(z + distance);
  const [cxP, cyP] = offsetFn(z + 2);
  const [cxM, cyM] = offsetFn(Math.max(0, z - 2));
  const denom = z >= 2 ? 4 : Math.max(2, z + 2);
  const sx = (cxP - cxM) / denom;
  const sy = ((cyP - cyM) / denom) * yScale;
  const dx = cx1 - cx0;
  const dy = (cy1 - cy0) * yScale;
  const c1 = 1 / Math.hypot(1, sx);
  const rx = (dx - sx * distance) * c1;
  const rz1 = (distance + sx * dx) * c1;
  const c2 = 1 / Math.hypot(1, sy);
  const ry = (dy - sy * rz1) * c2;
  const rz = (rz1 + sy * dy) * c2;
  return [x + rx, y + ry, rz];
}

function forkPoint(x, y, distance, branch) {
  const { race } = state;
  const current = race.branch || 'large';
  const yScale = current === 'small' ? 0.35 : 1;
  const curFn = (z) => {
    const [sx, sy] = starOffset(z);
    return [forkOffset(z, current) + sx, sy];
  };
  const tgtFn =
    branch === current
      ? curFn
      : (z) => {
          const [sx, sy] = starOffset(z);
          return [forkOffset(z, branch) + sx, sy];
        };
  return curvePoint(x, y, distance, curFn, yScale, tgtFn);
}

function trackPoint(x, y, distance, branch = 'large') {
  const { race } = state;
  if (race.kind === 'fork') return forkPoint(x, y, distance, branch);
  if (race.kind === 'duel') return curvePoint(x, y, distance, duelOffset);
  if (race.kind !== 'orbit') return curvePoint(x, y, distance, starOffset);
  const radius = race.length / TAU;
  const angle = distance / radius;
  return [radius - (radius - x) * Math.cos(angle), y, (radius - x) * Math.sin(angle)];
}

function makeLampSpriteTexture(colorRgb) {
  const s = 128;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  g.translate(cx, cy);

  const halo = g.createRadialGradient(0, 0, s * 0.05, 0, 0, s * 0.49);
  halo.addColorStop(0, `rgba(${colorRgb},0.88)`);
  halo.addColorStop(0.38, `rgba(${colorRgb},0.46)`);
  halo.addColorStop(0.75, `rgba(${colorRgb},0.14)`);
  halo.addColorStop(1, `rgba(${colorRgb},0)`);
  g.fillStyle = halo;
  g.beginPath();
  g.arc(0, 0, s * 0.49, 0, TAU);
  g.fill();

  const body = g.createRadialGradient(-s * 0.04, -s * 0.06, s * 0.03, 0, 0, s * 0.34);
  body.addColorStop(0, '#5a677a');
  body.addColorStop(0.6, '#2b3340');
  body.addColorStop(1, '#12161d');
  g.fillStyle = body;
  g.beginPath();
  g.arc(0, 0, s * 0.34, 0, TAU);
  g.fill();

  g.strokeStyle = `rgb(${colorRgb})`;
  g.lineWidth = 6.0;
  g.beginPath();
  g.arc(0, 0, s * 0.205, 0, TAU);
  g.stroke();

  g.fillStyle = '#141820';
  g.beginPath();
  g.arc(0, 0, s * 0.16, 0, TAU);
  g.fill();

  const domeGrad = g.createRadialGradient(-s * 0.02, -s * 0.03, s * 0.01, 0, -1, s * 0.145);
  domeGrad.addColorStop(0, '#ffffff');
  domeGrad.addColorStop(0.55, `rgb(${colorRgb})`);
  domeGrad.addColorStop(1, `rgba(${colorRgb},0.88)`);
  g.fillStyle = domeGrad;
  g.beginPath();
  g.arc(0, -1, s * 0.14, 0, TAU);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRaceTrackLayer() {
  const root = new THREE.Group();

  // 1. Hexagonal protective barrier lines (orbit & duel)
  const MAX_GUARD_RINGS = 84;
  const maxGuardSegs = MAX_GUARD_RINGS * guardEdges.length;
  const guardPos = new Float32Array(maxGuardSegs * 6);
  const guardCol = new Float32Array(maxGuardSegs * 8);
  const guardGeo = new THREE.BufferGeometry();
  const guardPosAttr = new THREE.BufferAttribute(guardPos, 3);
  const guardColAttr = new THREE.BufferAttribute(guardCol, 4);
  guardPosAttr.setUsage(THREE.DynamicDrawUsage);
  guardColAttr.setUsage(THREE.DynamicDrawUsage);
  guardGeo.setAttribute('position', guardPosAttr);
  guardGeo.setAttribute('color', guardColAttr);
  guardGeo.setDrawRange(0, 0);
  const guardMat = new THREE.ShaderMaterial({
    vertexShader: `
      attribute vec4 color;
      varying vec4 vColor;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec4 vColor;
      void main() {
        if (vColor.a <= 0.005) discard;
        gl_FragColor = vColor;
      }
    `,
    transparent: true,
    blending: THREE.NormalBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const guardLines = new THREE.LineSegments(guardGeo, guardMat);
  guardLines.frustumCulled = false;
  root.add(guardLines);

  // 1b. Distant tunnel darkening layer (dims background where barrier fades out)
  const DIM_RINGS = 10;
  const maxDimVerts = DIM_RINGS * WALL_SEGS * 6 + WALL_SEGS * 3;
  const dimPos = new Float32Array(maxDimVerts * 3);
  const dimCol = new Float32Array(maxDimVerts * 4);
  const dimGeo = new THREE.BufferGeometry();
  const dimPosAttr = new THREE.BufferAttribute(dimPos, 3);
  const dimColAttr = new THREE.BufferAttribute(dimCol, 4);
  dimPosAttr.setUsage(THREE.DynamicDrawUsage);
  dimColAttr.setUsage(THREE.DynamicDrawUsage);
  dimGeo.setAttribute('position', dimPosAttr);
  dimGeo.setAttribute('color', dimColAttr);
  dimGeo.setDrawRange(0, 0);
  const dimMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const dimMesh = new THREE.Mesh(dimGeo, dimMat);
  dimMesh.frustumCulled = false;
  root.add(dimMesh);

  // 2. Translucent speed wall (700-850 km/h)
  const maxWallVerts = MAX_GUARD_RINGS * WALL_SEGS * 6;
  const wallPos = new Float32Array(maxWallVerts * 3);
  const wallCol = new Float32Array(maxWallVerts * 3);
  const wallGeo = new THREE.BufferGeometry();
  const wallPosAttr = new THREE.BufferAttribute(wallPos, 3);
  const wallColAttr = new THREE.BufferAttribute(wallCol, 3);
  wallPosAttr.setUsage(THREE.DynamicDrawUsage);
  wallColAttr.setUsage(THREE.DynamicDrawUsage);
  wallGeo.setAttribute('position', wallPosAttr);
  wallGeo.setAttribute('color', wallColAttr);
  wallGeo.setDrawRange(0, 0);
  const wallMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.frustumCulled = false;
  root.add(wallMesh);

  // 3. Lane marker lamps (3 tier-colored Point clouds using the crisp sprite textures)
  const TIER_RGB = ['115,187,248', '123,245,207', '191,147,239'];
  const TIER_COLORS = [
    [115 / 255, 187 / 255, 248 / 255],
    [123 / 255, 245 / 255, 207 / 255],
    [191 / 255, 147 / 255, 239 / 255],
  ];
  const MAX_LAMPS_PER_TIER = 1200;
  const lampPoints = TIER_RGB.map((rgb) => {
    const pos = new Float32Array(MAX_LAMPS_PER_TIER * 3);
    const col = new Float32Array(MAX_LAMPS_PER_TIER * 3);
    const sz = new Float32Array(MAX_LAMPS_PER_TIER);
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3);
    const colAttr = new THREE.BufferAttribute(col, 3);
    const szAttr = new THREE.BufferAttribute(sz, 1);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    szAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('color', colAttr);
    geo.setAttribute('aSize', szAttr);
    geo.setDrawRange(0, 0);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: makeLampSpriteTexture(rgb) },
        uFocal: { value: 600 },
      },
      vertexShader: `
        uniform float uFocal;
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = max(0.5, -mv.z);
          gl_PointSize = clamp((uFocal * aSize) / d, 2.0, 52.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform sampler2D uMap;
        varying vec3 vColor;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float a = tex.a * vColor.r;
          if (a < 0.015) discard;
          gl_FragColor = vec4(tex.rgb, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    root.add(pts);
    return { pts, pos, col, sz, posAttr, colAttr, szAttr, geo, mat };
  });

  // 4. High-speed lane streaks (560-760+ km/h) rendered as wide glowing ribbons
  const MAX_STREAKS = 3600;
  const streakPos = new Float32Array(MAX_STREAKS * 12);
  const streakOther = new Float32Array(MAX_STREAKS * 12);
  const streakCol = new Float32Array(MAX_STREAKS * 12);
  const streakSide = new Float32Array(MAX_STREAKS * 4);
  const streakEnd = new Float32Array(MAX_STREAKS * 4);
  const streakWidth = new Float32Array(MAX_STREAKS * 4);
  const streakIdx = new Uint16Array(MAX_STREAKS * 6);
  for (let i = 0; i < MAX_STREAKS; i++) {
    const v = i * 4;
    const ix = i * 6;
    streakSide[v] = -1;
    streakSide[v + 1] = 1;
    streakSide[v + 2] = -1;
    streakSide[v + 3] = 1;
    streakEnd[v] = 0;
    streakEnd[v + 1] = 0;
    streakEnd[v + 2] = 1;
    streakEnd[v + 3] = 1;
    streakIdx[ix] = v;
    streakIdx[ix + 1] = v + 1;
    streakIdx[ix + 2] = v + 2;
    streakIdx[ix + 3] = v + 2;
    streakIdx[ix + 4] = v + 1;
    streakIdx[ix + 5] = v + 3;
  }
  const streakGeo = new THREE.BufferGeometry();
  const streakPosAttr = new THREE.BufferAttribute(streakPos, 3);
  const streakOtherAttr = new THREE.BufferAttribute(streakOther, 3);
  const streakColAttr = new THREE.BufferAttribute(streakCol, 3);
  const streakWidthAttr = new THREE.BufferAttribute(streakWidth, 1);
  streakPosAttr.setUsage(THREE.DynamicDrawUsage);
  streakOtherAttr.setUsage(THREE.DynamicDrawUsage);
  streakColAttr.setUsage(THREE.DynamicDrawUsage);
  streakWidthAttr.setUsage(THREE.DynamicDrawUsage);
  streakGeo.setAttribute('position', streakPosAttr);
  streakGeo.setAttribute('aOther', streakOtherAttr);
  streakGeo.setAttribute('color', streakColAttr);
  streakGeo.setAttribute('aSide', new THREE.BufferAttribute(streakSide, 1));
  streakGeo.setAttribute('aEnd', new THREE.BufferAttribute(streakEnd, 1));
  streakGeo.setAttribute('aWidth', streakWidthAttr);
  streakGeo.setIndex(new THREE.BufferAttribute(streakIdx, 1));
  streakGeo.setDrawRange(0, 0);
  const streakMat = new THREE.ShaderMaterial({
    uniforms: {
      uFocal: { value: 600 },
    },
    vertexShader: `
      uniform float uFocal;
      attribute vec3 aOther;
      attribute vec3 color;
      attribute float aSide;
      attribute float aEnd;
      attribute float aWidth;
      varying vec3 vColor;
      varying float vSide;
      void main() {
        vColor = color;
        vSide = aSide;
        vec4 mvA = modelViewMatrix * vec4(position, 1.0);
        vec4 mvB = modelViewMatrix * vec4(aOther, 1.0);
        if (mvA.z > -0.25 && mvB.z > -0.25) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }
        if (mvA.z > -0.25) {
          float t = (-0.25 - mvA.z) / (mvB.z - mvA.z);
          mvA = mix(mvA, mvB, clamp(t, 0.0, 1.0));
        }
        if (mvB.z > -0.25) {
          float t = (-0.25 - mvB.z) / (mvA.z - mvB.z);
          mvB = mix(mvB, mvA, clamp(t, 0.0, 1.0));
        }
        vec4 clipA = projectionMatrix * mvA;
        vec4 clipB = projectionMatrix * mvB;
        vec2 ndcA = clipA.xy / clipA.w;
        vec2 ndcB = clipB.xy / clipB.w;
        vec2 diff = (ndcB - ndcA) * (aEnd > 0.5 ? -1.0 : 1.0);
        float len = length(diff);
        vec2 dir = len > 1e-5 ? diff / len : vec2(0.0, 1.0);
        vec2 perp = vec2(-dir.y, dir.x);
        float d = max(1.0, -mvA.z);
        float pxScale = clamp(uFocal / 600.0, 0.55, 1.6);
        float pxWidth = clamp(aWidth * pxScale * (38.0 / d + 0.42), 1.4, 8.5);
        vec2 ndcOffset = perp * aSide * (pxWidth / max(320.0, uFocal * 0.85));
        gl_Position = clipA;
        gl_Position.xy += ndcOffset * clipA.w;
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec3 vColor;
      varying float vSide;
      void main() {
        float d = abs(vSide);
        float glow = exp(-d * 1.85);
        float core = exp(-d * 4.5);
        float peak = max(vColor.r, max(vColor.g, vColor.b));
        vec3 col = vColor * (glow * 1.25) + vec3(core * 0.72 * peak);
        float alpha = clamp(glow * 1.1, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const streakMesh = new THREE.Mesh(streakGeo, streakMat);
  streakMesh.frustumCulled = false;
  root.add(streakMesh);

  function update(focalPx, isRear = false) {
    const { player, race, phase, elapsed } = state;
    if (!race) return;

    // --- A. Hexagonal protective barrier (orbit & duel) ---
    let gSegs = 0;
    let wVerts = 0;
    let dVerts = 0;
    if (race.kind === 'orbit' || race.kind === 'duel') {
      const isDuel = race.kind === 'duel';
      const blend = guardBlend() * (phase === 'wreck' ? Math.max(0, 1 - elapsed * 5) : 1);
      const wave = phase === 'wreck' && elapsed < 2.4;
      const sourceAngle = (Math.atan2(GUARD_AXIS_Y - player.y * LEVEL, -player.x * LANE) + TAU) % TAU;
      const first = Math.floor((player.z - GUARD_RANGE) / GUARD_STEP);
      const last = Math.ceil((player.z + GUARD_RANGE) / GUARD_STEP);
      const radius = race.length / TAU;

      // Distant tunnel darkening layer (dims background where barrier hasn't loaded yet)
      const dirSign = isRear ? -1 : 1;
      const dimDistances = [75, 115, 155, 195, 240, 290, 345, 410];
      const dimAlphas = [0.0, 0.10, 0.24, 0.40, 0.52, 0.58, 0.62, 0.62];
      const dr = isDuel ? 0.04 : 0.02;
      const dg = isDuel ? 0.015 : 0.015;
      const db = isDuel ? 0.015 : 0.045;
      for (let rIdx = 0; rIdx < dimDistances.length - 1; rIdx++) {
        if (dVerts + WALL_SEGS * 6 > maxDimVerts) break;
        const d0 = dimDistances[rIdx] * dirSign;
        const d1 = dimDistances[rIdx + 1] * dirSign;
        const a0 = dimAlphas[rIdx];
        const a1 = dimAlphas[rIdx + 1];
        for (let j = 0; j < WALL_SEGS; j++) {
          const p00 = trackPoint(wallProfile[j][0], wallProfile[j][1], d0);
          const p10 = trackPoint(wallProfile[j + 1][0], wallProfile[j + 1][1], d0);
          const p01 = trackPoint(wallProfile[j][0], wallProfile[j][1], d1);
          const p11 = trackPoint(wallProfile[j + 1][0], wallProfile[j + 1][1], d1);
          const pts = [p00, p10, p11, p00, p11, p01];
          const als = [a0, a0, a1, a0, a1, a1];
          for (let k = 0; k < 6; k++) {
            const vi = (dVerts + k) * 3;
            const ci = (dVerts + k) * 4;
            dimPos[vi] = pts[k][0];
            dimPos[vi + 1] = pts[k][1];
            dimPos[vi + 2] = -pts[k][2];
            dimCol[ci] = dr;
            dimCol[ci + 1] = dg;
            dimCol[ci + 2] = db;
            dimCol[ci + 3] = als[k];
          }
          dVerts += 6;
        }
      }
      // Far end cap at d = 410 * dirSign to soften the distant center hole
      if (dVerts + WALL_SEGS * 3 <= maxDimVerts) {
        const dFar = 410 * dirSign;
        const centerPt = trackPoint(0, GUARD_AXIS_Y, dFar);
        for (let j = 0; j < WALL_SEGS; j++) {
          const p0 = trackPoint(wallProfile[j][0], wallProfile[j][1], dFar);
          const p1 = trackPoint(wallProfile[j + 1][0], wallProfile[j + 1][1], dFar);
          const pts = [centerPt, p0, p1];
          const als = [0.54, 0.62, 0.62];
          for (let k = 0; k < 3; k++) {
            const vi = (dVerts + k) * 3;
            const ci = (dVerts + k) * 4;
            dimPos[vi] = pts[k][0];
            dimPos[vi + 1] = pts[k][1];
            dimPos[vi + 2] = -pts[k][2];
            dimCol[ci] = dr;
            dimCol[ci + 1] = dg;
            dimCol[ci + 2] = db;
            dimCol[ci + 3] = als[k];
          }
          dVerts += 3;
        }
      }

      const baseR = isDuel ? 1.0 : 42 / 255;
      const baseG = isDuel ? 56 / 255 : 224 / 255;
      const baseB = isDuel ? 76 / 255 : 1.0;

      const hitBoost = state.barrierFlash > 0 ? clamp(state.barrierFlash / 0.45, 0, 1) : 0;
      const pulse = 0.72 + 0.28 * Math.sin(state.clock * 14);

      const nodeCoords = new Array(guardNodes.length);
      const nodeCrest = new Float32Array(guardNodes.length);
      const rotations = new Map();

      for (let i = first; i < last; i++) {
        rotations.clear();
        const d = i * GUARD_STEP - player.z;
        const fade = Math.max(0, 1 - Math.abs(d) / GUARD_RANGE);
        if (fade <= 0.01) continue;

        if (blend > 0.01 && wVerts + WALL_SEGS * 6 <= maxWallVerts) {
          const wf = fade * blend;
          const wr = (isDuel ? 1.0 : 48 / 255) * wf;
          const wg = (isDuel ? 58 / 255 : 216 / 255) * wf;
          const wb = (isDuel ? 76 / 255 : 1.0) * wf;
          for (let j = 0; j < WALL_SEGS; j++) {
            const p00 = trackPoint(wallProfile[j][0], wallProfile[j][1], d);
            const p10 = trackPoint(wallProfile[j + 1][0], wallProfile[j + 1][1], d);
            const p01 = trackPoint(wallProfile[j][0], wallProfile[j][1], d + GUARD_STEP);
            const p11 = trackPoint(wallProfile[j + 1][0], wallProfile[j + 1][1], d + GUARD_STEP);
            const pts = [p00, p10, p11, p00, p11, p01];
            for (let k = 0; k < 6; k++) {
              const vi = (wVerts + k) * 3;
              wallPos[vi] = pts[k][0];
              wallPos[vi + 1] = pts[k][1];
              wallPos[vi + 2] = -pts[k][2];
              wallCol[vi] = wr;
              wallCol[vi + 1] = wg;
              wallCol[vi + 2] = wb;
            }
            wVerts += 6;
          }
        }

        for (let nIdx = 0; nIdx < guardNodes.length; nIdx++) {
          const n = guardNodes[nIdx];
          const dz = d + n.z;
          let amplitude = 0;
          if (wave && Math.abs(dz) < elapsed * 38 + 12) {
            let dAng = n.angle - sourceAngle;
            dAng = (((dAng + Math.PI) % TAU) + TAU) % TAU - Math.PI;
            const lag = elapsed - Math.hypot(dz, dAng * GUARD_RADIUS) / 38;
            if (lag >= 0) amplitude = Math.sin(lag * 20) * Math.exp(-lag * 3 - elapsed * 0.55);
          }
          const radial = GUARD_RADIUS + 1.25 * amplitude;
          const x = n.x * radial;
          if (isDuel) {
            const pt = trackPoint(x, GUARD_AXIS_Y + n.y * radial, dz);
            nodeCoords[nIdx] = [pt[0], pt[1], -pt[2]];
          } else {
            let rot = rotations.get(n.z);
            if (!rot) {
              rot = [Math.cos(dz / radius), Math.sin(dz / radius)];
              rotations.set(n.z, rot);
            }
            nodeCoords[nIdx] = [
              radius - (radius - x) * rot[0],
              GUARD_AXIS_Y + n.y * radial,
              -((radius - x) * rot[1]),
            ];
          }
          nodeCrest[nIdx] = Math.abs(amplitude);
        }

        const baseAlpha = clamp(fade * (1 - 0.25 * blend) * (isDuel ? 0.80 : 0.64), 0, 0.92);
        const proxActive = phase === 'race' && (state.barrierProximity > 0.02 || hitBoost > 0.02) && Math.abs(d) < 65;
        const proxFade = proxActive ? Math.max(state.barrierProximity * pulse, hitBoost * 1.2) * (1 - Math.abs(d) / 65) : 0;
        const maxAng = hitBoost > 0.1 ? 1.15 : 0.95;

        for (let eIdx = 0; eIdx < guardEdges.length; eIdx++) {
          if (gSegs >= maxGuardSegs) break;
          const [a, b] = guardEdges[eIdx];
          const p = nodeCoords[a];
          const q = nodeCoords[b];
          let r = baseR;
          let g = baseG;
          let bl = baseB;
          let al = baseAlpha;

          if (wave && (nodeCrest[a] + nodeCrest[b]) * 0.5 >= 0.17) {
            const ha = clamp(fade * (1 - 0.25 * blend) * 0.88, 0, 0.95);
            al = Math.max(al, ha);
          }

          if (proxActive) {
            let dAng = guardNodes[a].angle - sourceAngle;
            dAng = (((dAng + Math.PI) % TAU) + TAU) % TAU - Math.PI;
            const adAng = Math.abs(dAng);
            if (adAng <= maxAng) {
              const angFalloff = 1 - (adAng / maxAng) * 0.45;
              const w = clamp(proxFade * angFalloff * 1.25, 0, 1);
              const wr = 1.0;
              const wg = isDuel ? (hitBoost > 0.2 ? 0.95 : 0.82) : (hitBoost > 0.2 ? 0.88 : 0.65);
              const wb = isDuel ? (hitBoost > 0.2 ? 0.62 : 0.22) : (hitBoost > 0.2 ? 0.42 : 0.14);
              r = r + (wr - r) * w;
              g = g + (wg - g) * w;
              bl = bl + (wb - bl) * w;
              al = clamp(Math.max(al, 0.45 + 0.54 * w), 0, 0.99);
            }
          }

          const off = gSegs * 6;
          guardPos[off] = p[0];
          guardPos[off + 1] = p[1];
          guardPos[off + 2] = p[2];
          guardPos[off + 3] = q[0];
          guardPos[off + 4] = q[1];
          guardPos[off + 5] = q[2];

          const cOff = gSegs * 8;
          guardCol[cOff] = r;
          guardCol[cOff + 1] = g;
          guardCol[cOff + 2] = bl;
          guardCol[cOff + 3] = al;
          guardCol[cOff + 4] = r;
          guardCol[cOff + 5] = g;
          guardCol[cOff + 6] = bl;
          guardCol[cOff + 7] = al;
          gSegs++;
        }
      }
    }
    guardGeo.setDrawRange(0, gSegs * 2);
    guardPosAttr.needsUpdate = true;
    guardColAttr.needsUpdate = true;
    dimGeo.setDrawRange(0, dVerts);
    dimPosAttr.needsUpdate = true;
    dimColAttr.needsUpdate = true;
    wallGeo.setDrawRange(0, wVerts);
    wallPosAttr.needsUpdate = true;
    wallColAttr.needsUpdate = true;

    // --- B. Lane marker lamps & speed streaks (all tracks) ---
    const blend = speedBlend();
    const pitchMetres = 8;
    const loop = race.kind === 'orbit';
    const fork = race.kind === 'fork';
    const first = Math.ceil((player.z - (isRear ? 260 : 104)) / pitchMetres);
    const last = Math.floor((player.z + (isRear ? 120 : 800)) / pitchMetres);
    const tierCounts = [0, 0, 0];
    let sCount = 0;
    const streakIntensity = Math.pow(blend, 0.72);
    const lampFade = Math.pow(1 - blend, 0.85);
    const streakLen = pitchMetres * (0.18 + 0.87 * blend);

    for (const branch of fork ? ['large', 'small'] : ['large']) {
      if (race.branch && branch !== race.branch && player.z >= FORK_AT + 1000) continue;
      const end = fork ? (branch === 'small' ? 10135 : 20000) : race.length;
      for (let row = -1; row <= 1; row++) {
        if (branch === 'small' && row !== 0) continue;
        const tierIdx = row + 1;
        const [cr, cg, cb] = TIER_COLORS[tierIdx];
        const brightness = 0.72 + 0.28 * Math.max(0, 1 - Math.abs(player.y - row));
        const lp = lampPoints[tierIdx];

        for (let index = first; index <= last; index++) {
          const station = index * pitchMetres;
          if ((!loop && (station < 0 || station > end)) || (branch === 'small' && station < FORK_AT)) continue;
          const distance = station - player.z;
          const periodic = loop ? ((index % (race.length / pitchMetres)) + race.length / pitchMetres) % (race.length / pitchMetres) : index;
          const accent = periodic % 5 === 0;
          const distFade = clamp(560 / Math.max(20, Math.abs(distance)), 0.14, 1.0);

          for (let edge = -1.5; edge <= 1.5; edge++) {
            const x = edge * LANE;
            const y = row * LEVEL - 1.5;

            if (blend > 0.01 && (loop || station + pitchMetres <= end) && sCount < MAX_STREAKS) {
              const p0 = trackPoint(x, y, distance, branch);
              const p1 = trackPoint(x, y, distance + streakLen, branch);
              const sa = clamp(brightness * streakIntensity * distFade * 1.45, 0, 1.0);
              const sr = cr * sa;
              const sg = cg * sa;
              const sb = cb * sa;
              const sw = 4.2 + 2.6 * blend;

              const vOff = sCount * 12;
              const wOff = sCount * 4;
              // v0, v1 at p0; v2, v3 at p1
              streakPos[vOff] = p0[0];
              streakPos[vOff + 1] = p0[1];
              streakPos[vOff + 2] = -p0[2];
              streakPos[vOff + 3] = p0[0];
              streakPos[vOff + 4] = p0[1];
              streakPos[vOff + 5] = -p0[2];
              streakPos[vOff + 6] = p1[0];
              streakPos[vOff + 7] = p1[1];
              streakPos[vOff + 8] = -p1[2];
              streakPos[vOff + 9] = p1[0];
              streakPos[vOff + 10] = p1[1];
              streakPos[vOff + 11] = -p1[2];

              streakOther[vOff] = p1[0];
              streakOther[vOff + 1] = p1[1];
              streakOther[vOff + 2] = -p1[2];
              streakOther[vOff + 3] = p1[0];
              streakOther[vOff + 4] = p1[1];
              streakOther[vOff + 5] = -p1[2];
              streakOther[vOff + 6] = p0[0];
              streakOther[vOff + 7] = p0[1];
              streakOther[vOff + 8] = -p0[2];
              streakOther[vOff + 9] = p0[0];
              streakOther[vOff + 10] = p0[1];
              streakOther[vOff + 11] = -p0[2];

              for (let k = 0; k < 4; k++) {
                streakCol[vOff + k * 3] = sr;
                streakCol[vOff + k * 3 + 1] = sg;
                streakCol[vOff + k * 3 + 2] = sb;
                streakWidth[wOff + k] = sw;
              }
              sCount++;
              if (blend >= 0.98) continue;
            }

            const cnt = tierCounts[tierIdx];
            if (cnt < MAX_LAMPS_PER_TIER) {
              const p = trackPoint(x, y, distance, branch);
              const alpha = clamp(lampFade * brightness * distFade * 1.18, 0, 1);
              const vi = cnt * 3;
              lp.pos[vi] = p[0];
              lp.pos[vi + 1] = p[1];
              lp.pos[vi + 2] = -p[2];
              lp.col[vi] = alpha;
              lp.col[vi + 1] = alpha;
              lp.col[vi + 2] = alpha;
              lp.sz[cnt] = (accent ? 1.12 : 0.80) * (1 + 0.25 * blend);
              tierCounts[tierIdx]++;
            }
          }
        }
      }
    }

    for (let t = 0; t < 3; t++) {
      const lp = lampPoints[t];
      lp.mat.uniforms.uFocal.value = focalPx;
      lp.geo.setDrawRange(0, tierCounts[t]);
      lp.posAttr.needsUpdate = true;
      lp.colAttr.needsUpdate = true;
      lp.szAttr.needsUpdate = true;
    }
    streakMat.uniforms.uFocal.value = focalPx;
    streakGeo.setDrawRange(0, sCount * 6);
    streakPosAttr.needsUpdate = true;
    streakOtherAttr.needsUpdate = true;
    streakColAttr.needsUpdate = true;
    streakWidthAttr.needsUpdate = true;

    // --- C. 3D Neon Skyport Market at the end of Fork 32 small branch ---
    const showMarket =
      !isRear &&
      race.kind === 'fork' &&
      (race.branch === 'small' || !race.branch) &&
      player.z >= 8800;
    if (showMarket) {
      const mg = ensureMarketGroup();
      const dzM = 10240 - player.z;
      const mp = forkPoint(0, 0, dzM, 'small');
      const mpAhead = forkPoint(0, 0, dzM + 12, 'small');
      mg.position.set(mp[0], mp[1] - 12.5, -mp[2]);
      mg.rotation.y = -Math.atan2(mpAhead[0] - mp[0], mpAhead[2] - mp[2]);
      mg.scale.setScalar(0.68);
      mg.visible = true;
      for (let i = 0; i < marketThrusters.length; i++) {
        marketThrusters[i].material.opacity = 0.72 + 0.18 * Math.sin((state.clock || 0) * 5 + i * 2.1);
      }
    } else if (marketGroup) {
      marketGroup.visible = false;
    }

    // --- D. 3D Start/Finish Gate & Star Checkpoint Arches (depth-tested) ---
    const dzGate = (player.z < race.length / 2 ? 0 : race.length) - player.z;
    if (Math.abs(dzGate) <= 800) {
      const gg = ensureGateGroup();
      const gp = trackPoint(0, 0, dzGate);
      const gpAhead = trackPoint(0, 0, dzGate + 6);
      gg.position.set(gp[0], gp[1], -gp[2]);
      gg.rotation.y = -Math.atan2(gpAhead[0] - gp[0], gpAhead[2] - gp[2]);
      gg.visible = true;
    } else if (gateGroup) {
      gateGroup.visible = false;
    }

    let usedRings = 0;
    if (race.kind === 'highway' || race.kind === 'fork') {
      const RING_STEP = 450;
      const firstRing = Math.max(1, Math.ceil((player.z - 60) / RING_STEP));
      const lastRing = Math.floor((player.z + 800) / RING_STEP);
      const isFork = race.kind === 'fork';
      for (const branch of isFork ? ['large', 'small'] : ['large']) {
        if (isFork && race.branch && branch !== race.branch && player.z >= FORK_AT + 1000) continue;
        const end = isFork ? (branch === 'small' ? 10000 : 20000) : race.length;
        for (let idx = firstRing; idx <= lastRing; idx++) {
          const station = idx * RING_STEP;
          if (station > end - 500) continue;
          if (isFork && branch === 'small' && station < FORK_AT) continue;
          const dz = station - player.z;
          const atZ = (x, y, d) => (isFork ? forkPoint(x, y, d, branch) : trackPoint(x, y, d));
          const center = atZ(0, -1.5, dz);
          const ahead = atZ(0, -1.5, dz + 6);
          const rightPt = atZ(1, -1.5, dz);
          const tx = ahead[0] - center[0];
          const ty = ahead[1] - center[1];
          const tz = ahead[2] - center[2];
          const tLen = Math.hypot(tx, ty, tz) || 1;
          const T = [tx / tLen, ty / tLen, tz / tLen];
          let rx = T[2];
          let rz = -T[0];
          const rLen = Math.hypot(rx, rz) || 1;
          rx /= rLen;
          rz /= rLen;
          if (rx * (rightPt[0] - center[0]) + rz * (rightPt[2] - center[2]) < 0) {
            rx = -rx;
            rz = -rz;
          }
          const R = [rx, 0, rz];
          const U = [T[1] * R[2] - T[2] * R[1], T[2] * R[0] - T[0] * R[2], T[0] * R[1] - T[1] * R[0]];
          const rad = 19.5;
          const tRaw = clamp((Math.abs(dz) - 90) / 620, 0, 1);
          const farT = tRaw * tRaw * (3 - 2 * tRaw);
          const alpha = clamp(1 - 0.88 * farT, 0.08, 1);

          ringBasisMat4.makeBasis(
            ringBasisV0.set(R[0], R[1], -R[2]),
            ringBasisV1.set(U[0], U[1], -U[2]),
            ringBasisV2.set(T[0], T[1], -T[2])
          );
          ringBasisQuat.setFromRotationMatrix(ringBasisMat4);

          for (const rightSide of [false, true]) {
            const sign = rightSide ? 1 : -1;
            const rm = ensureRingHalf(usedRings++);
            rm.position.set(
              center[0] + sign * rad * R[0],
              center[1] + sign * rad * R[1],
              -(center[2] + sign * rad * R[2])
            );
            rm.quaternion.copy(ringBasisQuat);
            rm.scale.set(rightSide ? -1 : 1, 1, rightSide ? -1 : 1);
            rm.material.opacity = alpha;
            rm.material.color.setRGB(
              0.24 + (0.14 - 0.24) * farT,
              0.72 + (0.48 - 0.72) * farT,
              1.0
            );
            rm.visible = true;
          }
        }
      }
    }
    for (let i = usedRings; i < ringHalfPool.length; i++) {
      ringHalfPool[i].visible = false;
    }
  }

  let gateGroup = null;
  function ensureGateGroup() {
    if (gateGroup) return gateGroup;
    gateGroup = new THREE.Group();
    const cyanMat = new THREE.MeshBasicMaterial({ color: 0x54e8ff, fog: false, toneMapped: false });
    const rungMat = new THREE.MeshBasicMaterial({ color: 0xd8fbff, fog: false, toneMapped: false });
    const darkMat = new THREE.MeshBasicMaterial({ color: 0x384853, fog: false, toneMapped: false });
    const barCyanMat = new THREE.MeshBasicMaterial({ color: 0x72f2ff, fog: false, toneMapped: false });

    const postGeo = new THREE.BoxGeometry(0.28, 18, 0.28);
    const rungGeo = new THREE.BoxGeometry(0.45, 0.14, 0.2);
    for (const x of [-13.2, 13.2]) {
      const post = new THREE.Mesh(postGeo, cyanMat);
      post.position.set(x, 0, 0);
      gateGroup.add(post);
      const dir = -Math.sign(x);
      for (let y = -9; y < 9; y += 1.5) {
        const rung = new THREE.Mesh(rungGeo, rungMat);
        rung.position.set(x + dir * 0.225, y, 0);
        gateGroup.add(rung);
      }
    }
    const segGeo = new THREE.BoxGeometry(1.0, 0.34, 0.3);
    for (let k = -13; k < 13; k++) {
      const seg = new THREE.Mesh(segGeo, k % 2 ? barCyanMat : darkMat);
      seg.position.set(k + 0.5, 9, 0);
      gateGroup.add(seg);
    }
    gateGroup.visible = false;
    root.add(gateGroup);
    return gateGroup;
  }

  let ringGeoCached = null;
  let ringTexKey = '';
  let ringTexCached = null;
  const ringHalfPool = [];
  const ringBasisMat4 = new THREE.Matrix4();
  const ringBasisQuat = new THREE.Quaternion();
  const ringBasisV0 = new THREE.Vector3();
  const ringBasisV1 = new THREE.Vector3();
  const ringBasisV2 = new THREE.Vector3();

  function getRingGeo() {
    if (ringGeoCached) return ringGeoCached;
    const meshData = getRingMesh();
    const { coords, norms, uvs, faces } = meshData;
    const nVerts = coords.length / 3;
    const sc = 1.18 / 1000;
    const pos = new Float32Array(nVerts * 3);
    const nrm = new Float32Array(nVerts * 3);
    const uvArr = new Float32Array(nVerts * 2);
    for (let i = 0; i < nVerts; i++) {
      pos[i * 3] = coords[i * 3] * sc;
      pos[i * 3 + 1] = coords[i * 3 + 1] * sc;
      pos[i * 3 + 2] = coords[i * 3 + 2] * sc;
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
    ringGeoCached = geo;
    return geo;
  }

  function ensureRingHalf(idx) {
    const img = state.modelTexImages?.[5];
    const ready = Boolean(img && img.complete && img.naturalWidth);
    const key = String(ready);
    if (ready && ringTexKey !== key) {
      ringTexKey = key;
      ringTexCached = new THREE.Texture(img);
      ringTexCached.flipY = false;
      ringTexCached.colorSpace = THREE.SRGBColorSpace;
      ringTexCached.needsUpdate = true;
    }
    let mesh = ringHalfPool[idx];
    if (!mesh) {
      const mat = new THREE.MeshBasicMaterial({
        map: ringTexCached || null,
        color: 0x4cc9ff,
        transparent: true,
        opacity: 1,
        side: THREE.DoubleSide,
        depthTest: true,
        depthWrite: true,
        fog: false,
        toneMapped: false,
      });
      mesh = new THREE.Mesh(getRingGeo(), mat);
      mesh.frustumCulled = false;
      root.add(mesh);
      ringHalfPool[idx] = mesh;
    } else if (ringTexCached && mesh.material.map !== ringTexCached) {
      mesh.material.map = ringTexCached;
      mesh.material.needsUpdate = true;
    }
    return mesh;
  }

  let marketGroup = null;
  const marketHitMeshes = [];
  const marketThrusters = [];
  const marketRay = new THREE.Raycaster();
  const marketNdc = new THREE.Vector2();

  function ensureMarketGroup() {
    if (marketGroup) return marketGroup;
    marketGroup = new THREE.Group();

    const PART_LAYOUT = {
      platform: { pos: [0, 0, 0], rot: [0, 0.785398, 0], scale: 1.0 },
      repair: { pos: [-82, 42.0, 24], rot: [0, 0.78, 0], scale: 0.31 },
      diner: { pos: [-44, 42.2, -12], rot: [0, 0.72, 0], scale: 0.31 },
      noodle: { pos: [0, 51.5, -52], rot: [0, 0.0, 0], scale: 0.38 },
      biotech: { pos: [44, 43.0, -12], rot: [0, -0.72, 0], scale: 0.29 },
      shack: { pos: [82, 38.5, 24], rot: [0, -0.78, 0], scale: 0.44 },
    };

    const loader = new THREE.TextureLoader();
    for (const [name, cfg] of Object.entries(PART_LAYOUT)) {
      const d = MARKET_PARTS_DATA[name];
      if (!d) continue;
      const posQ = new Int16Array(b64ToBuf(d.posQ));
      const normQ = new Int8Array(b64ToBuf(d.normQ));
      const uvQ = new Uint16Array(b64ToBuf(d.uvQ));
      const idxArr = d.u32 ? new Uint32Array(b64ToBuf(d.idx)) : new Uint16Array(b64ToBuf(d.idx));

      const pos = new Float32Array(posQ.length);
      const sx = d.bmax[0] - d.bmin[0];
      const sy = d.bmax[1] - d.bmin[1];
      const sz = d.bmax[2] - d.bmin[2];
      for (let i = 0; i < posQ.length; i += 3) {
        pos[i] = ((posQ[i] + 32767) / 65534) * sx + d.bmin[0];
        pos[i + 1] = ((posQ[i + 1] + 32767) / 65534) * sy + d.bmin[1];
        pos[i + 2] = ((posQ[i + 2] + 32767) / 65534) * sz + d.bmin[2];
      }

      const norm = new Float32Array(normQ.length);
      for (let i = 0; i < normQ.length; i++) {
        norm[i] = normQ[i] / 127;
      }

      const uv = new Float32Array(uvQ.length);
      for (let i = 0; i < uvQ.length; i++) {
        uv[i] = uvQ[i] / 65535;
      }

      const geo = new THREE.BufferGeometry();
      geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

      const tex = loader.load(d.tex);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 16;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;

      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        side: THREE.DoubleSide,
        fog: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...cfg.pos);
      mesh.rotation.set(...cfg.rot);
      mesh.scale.setScalar(cfg.scale);
      marketGroup.add(mesh);
    }

    const thrustTex = makeGlowTex(40, 195, 255);
    for (const [tx, ty, tz, sc] of [
      [-92, -8, 34, 24],
      [-26, -8, 6, 22],
      [90, -8, 34, 24],
    ]) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: thrustTex,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          toneMapped: false,
        })
      );
      sp.position.set(tx, ty, tz);
      sp.scale.set(sc, sc, 1);
      marketGroup.add(sp);
      marketThrusters.push(sp);
    }

    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const shop of MARKET_SHOPS) {
      const hm = new THREE.Mesh(new THREE.BoxGeometry(shop.size[0], shop.size[1], shop.size[2]), hitMat);
      hm.position.set(shop.center[0], shop.center[1], shop.center[2]);
      hm.userData.shop = shop;
      marketGroup.add(hm);
      marketHitMeshes.push(hm);
    }

    marketGroup.visible = false;
    root.add(marketGroup);
    return marketGroup;
  }

  function pickMarketShop(clientX, clientY, camera, canvas) {
    if (!marketGroup || !marketGroup.visible || !camera || !canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    marketNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    marketNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    camera.updateMatrixWorld();
    marketGroup.updateMatrixWorld(true);
    marketRay.setFromCamera(marketNdc, camera);
    const hits = marketRay.intersectObjects(marketHitMeshes, false);
    if (!hits.length) return null;
    return hits[0].object.userData.shop || null;
  }

  return { root, update, pickMarketShop };
}
