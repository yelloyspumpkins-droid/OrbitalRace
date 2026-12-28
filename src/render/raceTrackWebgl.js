import * as THREE from '../../vendor/three/three.module.js';
import { TAU, clamp, smooth } from '../core/math.js';
import { state } from '../core/state.js';
import { LANE, LEVEL, FORK_AT, GUARD_RADIUS, GUARD_AXIS_Y } from '../data/constants.js';
import { forkOffset, duelOffset, starOffset } from '../game/physics.js';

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
  const t = clamp((state.player.v * 3.6 - 640) / 60, 0, 1);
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
  const guardCol = new Float32Array(maxGuardSegs * 6);
  const guardGeo = new THREE.BufferGeometry();
  const guardPosAttr = new THREE.BufferAttribute(guardPos, 3);
  const guardColAttr = new THREE.BufferAttribute(guardCol, 3);
  guardPosAttr.setUsage(THREE.DynamicDrawUsage);
  guardColAttr.setUsage(THREE.DynamicDrawUsage);
  guardGeo.setAttribute('position', guardPosAttr);
  guardGeo.setAttribute('color', guardColAttr);
  guardGeo.setDrawRange(0, 0);
  const guardMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const guardLines = new THREE.LineSegments(guardGeo, guardMat);
  guardLines.frustumCulled = false;
  root.add(guardLines);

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
          if (tex.a < 0.02) discard;
          gl_FragColor = vec4(tex.rgb * vColor, tex.a);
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

  // 4. High-speed lane streaks (640-700+ km/h)
  const MAX_STREAKS = 3600;
  const streakPos = new Float32Array(MAX_STREAKS * 6);
  const streakCol = new Float32Array(MAX_STREAKS * 6);
  const streakGeo = new THREE.BufferGeometry();
  const streakPosAttr = new THREE.BufferAttribute(streakPos, 3);
  const streakColAttr = new THREE.BufferAttribute(streakCol, 3);
  streakPosAttr.setUsage(THREE.DynamicDrawUsage);
  streakColAttr.setUsage(THREE.DynamicDrawUsage);
  streakGeo.setAttribute('position', streakPosAttr);
  streakGeo.setAttribute('color', streakColAttr);
  streakGeo.setDrawRange(0, 0);
  const streakMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const streakLines = new THREE.LineSegments(streakGeo, streakMat);
  streakLines.frustumCulled = false;
  root.add(streakLines);

  function update(focalPx, isRear = false) {
    const { player, race, phase, elapsed } = state;
    if (!race) return;

    // --- A. Hexagonal protective barrier (orbit & duel) ---
    let gSegs = 0;
    let wVerts = 0;
    if (race.kind === 'orbit' || race.kind === 'duel') {
      const isDuel = race.kind === 'duel';
      const blend = guardBlend() * (phase === 'wreck' ? Math.max(0, 1 - elapsed * 5) : 1);
      const wave = phase === 'wreck' && elapsed < 2.4;
      const sourceAngle = (Math.atan2(GUARD_AXIS_Y - player.y * LEVEL, -player.x * LANE) + TAU) % TAU;
      const first = Math.floor((player.z - GUARD_RANGE) / GUARD_STEP);
      const last = Math.ceil((player.z + GUARD_RANGE) / GUARD_STEP);
      const radius = race.length / TAU;

      const baseR = isDuel ? 1.0 : 110 / 255;
      const baseG = isDuel ? 72 / 255 : 236 / 255;
      const baseB = isDuel ? 88 / 255 : 1.0;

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
          const wr = (isDuel ? 1.0 : 96 / 255) * wf;
          const wg = (isDuel ? 72 / 255 : 226 / 255) * wf;
          const wb = (isDuel ? 88 / 255 : 1.0) * wf;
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

        const baseAlpha = clamp(fade * (1 - 0.34 * blend) * (isDuel ? 0.62 : 0.42), 0, 0.85);
        const proxActive = phase === 'race' && (state.barrierProximity > 0.05 || hitBoost > 0.05) && Math.abs(d) < 46;
        const proxFade = proxActive ? Math.max(state.barrierProximity * pulse, hitBoost * 1.15) * (1 - Math.abs(d) / 46) : 0;

        for (let eIdx = 0; eIdx < guardEdges.length; eIdx++) {
          if (gSegs >= maxGuardSegs) break;
          const [a, b] = guardEdges[eIdx];
          const p = nodeCoords[a];
          const q = nodeCoords[b];
          let r = baseR * baseAlpha;
          let g = baseG * baseAlpha;
          let bl = baseB * baseAlpha;

          if (wave && (nodeCrest[a] + nodeCrest[b]) * 0.5 >= 0.17) {
            const ha = clamp(fade * (1 - 0.34 * blend) * 0.72, 0, 0.85);
            r = Math.max(r, baseR * ha);
            g = Math.max(g, baseG * ha);
            bl = Math.max(bl, baseB * ha);
          }

          if (proxActive) {
            let dAng = guardNodes[a].angle - sourceAngle;
            dAng = (((dAng + Math.PI) % TAU) + TAU) % TAU - Math.PI;
            if (Math.abs(dAng) <= (hitBoost > 0.1 ? 0.92 : 0.72)) {
              const pa = clamp(proxFade * 0.92, 0, 0.95);
              r = Math.max(r, 1.0 * pa);
              g = Math.max(g, (hitBoost > 0.2 ? 152 / 255 : 84 / 255) * pa);
              bl = Math.max(bl, (hitBoost > 0.2 ? 72 / 255 : 42 / 255) * pa);
            }
          }

          const off = gSegs * 6;
          guardPos[off] = p[0];
          guardPos[off + 1] = p[1];
          guardPos[off + 2] = p[2];
          guardPos[off + 3] = q[0];
          guardPos[off + 4] = q[1];
          guardPos[off + 5] = q[2];
          guardCol[off] = r;
          guardCol[off + 1] = g;
          guardCol[off + 2] = bl;
          guardCol[off + 3] = r;
          guardCol[off + 4] = g;
          guardCol[off + 5] = bl;
          gSegs++;
        }
      }
    }
    guardGeo.setDrawRange(0, gSegs * 2);
    guardPosAttr.needsUpdate = true;
    guardColAttr.needsUpdate = true;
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

    for (const branch of fork ? ['large', 'small'] : ['large']) {
      if (race.branch && branch !== race.branch && player.z >= FORK_AT + 1000) continue;
      const end = fork ? (branch === 'small' ? 15000 : 30000) : race.length;
      for (let row = -1; row <= 1; row++) {
        if (branch === 'small' && row !== 0) continue;
        const tierIdx = row + 1;
        const [cr, cg, cb] = TIER_COLORS[tierIdx];
        const brightness = 0.52 + 0.48 * Math.max(0, 1 - Math.abs(player.y - row));
        const lp = lampPoints[tierIdx];

        for (let index = first; index <= last; index++) {
          const station = index * pitchMetres;
          if ((!loop && (station < 0 || station > end)) || (branch === 'small' && station < FORK_AT)) continue;
          const distance = station - player.z;
          const periodic = loop ? ((index % (race.length / pitchMetres)) + race.length / pitchMetres) % (race.length / pitchMetres) : index;
          const accent = periodic % 5 === 0;
          const distFade = clamp(560 / Math.max(20, Math.abs(distance)), 0.12, 1.0);

          for (let edge = -1.5; edge <= 1.5; edge++) {
            const x = edge * LANE;
            const y = row * LEVEL - 1.5;

            if (blend > 0.01 && (loop || station + pitchMetres <= end) && sCount < MAX_STREAKS) {
              const p0 = trackPoint(x, y, distance, branch);
              const p1 = trackPoint(x, y, distance + pitchMetres * blend, branch);
              const sa = clamp(brightness * blend * distFade * 1.15, 0, 1);
              const off = sCount * 6;
              streakPos[off] = p0[0];
              streakPos[off + 1] = p0[1];
              streakPos[off + 2] = -p0[2];
              streakPos[off + 3] = p1[0];
              streakPos[off + 4] = p1[1];
              streakPos[off + 5] = -p1[2];
              streakCol[off] = cr * sa;
              streakCol[off + 1] = cg * sa;
              streakCol[off + 2] = cb * sa;
              streakCol[off + 3] = cr * sa;
              streakCol[off + 4] = cg * sa;
              streakCol[off + 5] = cb * sa;
              sCount++;
              if (blend >= 0.99) continue;
            }

            const cnt = tierCounts[tierIdx];
            if (cnt < MAX_LAMPS_PER_TIER) {
              const p = trackPoint(x, y, distance, branch);
              const alpha = clamp((1 - blend) * brightness * distFade * 1.15, 0, 1);
              const vi = cnt * 3;
              lp.pos[vi] = p[0];
              lp.pos[vi + 1] = p[1];
              lp.pos[vi + 2] = -p[2];
              lp.col[vi] = alpha;
              lp.col[vi + 1] = alpha;
              lp.col[vi + 2] = alpha;
              lp.sz[cnt] = accent ? 1.12 : 0.80;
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
    streakGeo.setDrawRange(0, sCount * 2);
    streakPosAttr.needsUpdate = true;
    streakColAttr.needsUpdate = true;
  }

  return { root, update };
}
