import { TAU, clamp, mix, smooth } from '../core/math.js';
import { state } from '../core/state.js';
import { LANE, LEVEL, FORK_AT, GUARD_RADIUS, GUARD_AXIS_Y } from '../data/constants.js';
import { hullOutlets } from '../data/hullMesh.js';
import { forkOffset, duelOffset, starOffset } from '../game/physics.js';
import { $ } from '../ui/dom.js';
import { cameraAt, project, viewPoint, clipFace, poly, paint, line, isOccluded } from './engine3d.js';
import { drawSky } from './canvas.js';
import { hull, box } from './primitives.js';
import { equippedShipSkin, getShipIntegrity, laintWallet } from '../game/economy.js';
import { ship, rivalShip, drawWireSparks, checkpointRingHalf, debrisFieldModel } from './models.js';

const wreckageCache = new WeakMap();

const gridFrame = new Image();
let gridFrameLoaded = false;
function ensureGridFrame() {
  if (gridFrameLoaded) return;
  gridFrameLoaded = true;
  gridFrame.src = getComputedStyle(document.documentElement)
    .getPropertyValue('--frame-cyan')
    .trim()
    .replace(/^url\(["']?|["']?\)$/g, '');
}

const gridFeeds = Array.from({ length: 3 }, () => {
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 240;
  return c;
});
let lastFeedTime = -1;

const gridScreenSlots = [[-39, 21.6], [0, 30.24], [39, 21.6]];
const screenSlots = [
  [-115, 14], [-66, 14], [-27, 23], [24, 23], [72, 14],
  [115, 14], [109, 51], [-99, 52], [-44, 60], [42, 60],
];

// One repeat of the five-sided mesh wrapped 360 degrees into a full protective tube.
const guardPattern = [
  [[34, 0], [23, 23], [45, 34], [67, 23], [56, 0]], [[34, 0], [56, 0]],
  [[0, 11], [23, 23], [11, 45], [0, 45]], [[67, 23], [79, 45], [90, 45]], [[67, 23], [90, 11]],
  [[45, 34], [45, 56]], [[11, 45], [23, 67], [0, 79]], [[79, 45], [67, 67], [90, 79]],
  [[23, 67], [45, 56], [67, 67], [56, 90]], [[23, 67], [34, 90]], [[0, 0], [0, 11]], [[0, 79], [0, 90]],
];
const guardRadius = GUARD_RADIUS;
const guardAxisY = GUARD_AXIS_Y;
const guardStep = 5;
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
      guardNodes.push({ x: -Math.cos(angle), y: -Math.sin(angle), angle, z: (z / 90) * guardStep });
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

const wallProfile = Array.from({ length: 61 }, (_, i) => {
  const a = (TAU * i) / 60;
  return [-guardRadius * Math.cos(a), guardAxisY - guardRadius * Math.sin(a)];
});

function speedBlend() {
  // Keep the lane lamps' original 640-700 km/h transition unchanged.
  const t = clamp((state.player.v * 3.6 - 640) / 60, 0, 1);
  return t * t * (3 - 2 * t);
}

function guardBlend() {
  // The guard mesh only becomes a translucent wall close to 850 km/h.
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

export function forkPoint(x, y, distance, branch) {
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

export function ringPoint(x, y, distance) {
  const { race } = state;
  if (race.kind === 'fork') return forkPoint(x, y, distance, race.branch || 'large');
  if (race.kind === 'duel') return curvePoint(x, y, distance, duelOffset);
  if (race.kind !== 'orbit') return curvePoint(x, y, distance, starOffset);
  const radius = race.length / TAU;
  const angle = distance / radius;
  return [radius - (radius - x) * Math.cos(angle), y, (radius - x) * Math.sin(angle)];
}

export function onStartingGrid() {
  return state.race?.kind === 'orbit' && state.phase === 'countdown' && state.player.z < 1;
}

function drawGridFrame() {
  ensureGridFrame();
  if (!gridFrame.complete || !gridFrame.naturalWidth) return;
  const { ctx } = state;
  const xs = [0, 58, gridFrame.naturalWidth - 58, gridFrame.naturalWidth];
  const ys = [0, 50, gridFrame.naturalHeight - 52, gridFrame.naturalHeight];
  const dx = [0, 23, 457, 480];
  const dy = [0, 23, 217, 240];
  ctx.save();
  ctx.globalAlpha = 0.55;
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      ctx.drawImage(gridFrame, xs[x], ys[y], xs[x + 1] - xs[x], ys[y + 1] - ys[y], dx[x], dy[y], dx[x + 1] - dx[x], dy[y + 1] - dy[y]);
    }
  }
  ctx.restore();
}

export function updateGridFeed() {
  if (state.clock - lastFeedTime < 1 / 15) return;
  lastFeedTime = state.clock;
  const saved = [state.ctx, state.W, state.H, state.camera, state.fx, state.fy, state.focal, state.faces, state.glints];
  try {
    const count = clamp(Math.ceil(state.elapsed), 1, 3);
    for (let shot = 0; shot < 3; shot++) {
      state.ctx = gridFeeds[shot].getContext('2d');
      state.W = 480;
      state.H = 240;
      state.faces = [];
      state.glints = [];
      const ctx = state.ctx;
      ctx.clearRect(0, 0, state.W, state.H);
      ctx.fillStyle = 'rgba(11,78,113,.25)';
      ctx.fillRect(0, 0, state.W, state.H);
      if (shot !== 1) {
        const angle = (shot === 0 ? 2.55 : -1.04) + 0.12 * (3 - state.elapsed);
        cameraAt([0, 1.7, 0], 29, angle, shot === 0 ? 0.31 : 0.65, state.W * 0.5, state.H * 0.57, 295);
        for (let edge = -1.5; edge <= 1.5; edge++) line([edge * LANE, -1.5, -22], [edge * LANE, -1.5, 30], '#377b92', 1);
        for (const [i, b] of state.bots.entries()) {
          if (b.destroyedAt == null) rivalShip([b.x * LANE, b.y * LEVEL, b.z - state.player.z], b.profileIndex ?? (i % 3));
        }
        ship([state.player.x * LANE, state.player.y * LEVEL, 0]);
        ctx.globalAlpha = 0.64;
        paint();
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(20,28,47,.20)';
        ctx.fillRect(12, 8, state.W - 24, 29);
        ctx.fillStyle = '#9af5ff';
        ctx.font = 'bold 16px monospace';
        ctx.fillText('ПРЯМОЙ ЭФИР / КАМЕРА 0' + (shot === 0 ? 1 : 2), 24, 29);
      } else {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#9af5ff';
        ctx.font = 'bold 22px monospace';
        ctx.fillText('ДО СТАРТА', state.W / 2, 38);
        ctx.shadowColor = '#22cfff';
        ctx.shadowBlur = 18;
        ctx.font = 'bold 150px monospace';
        ctx.fillText(String(count), state.W / 2, 190);
        ctx.shadowBlur = 0;
      }
      drawGridFrame();
    }
  } finally {
    [state.ctx, state.W, state.H, state.camera, state.fx, state.fy, state.focal, state.faces, state.glints] = saved;
  }
}

function drawGridScreen(dz, index) {
  const [angle, w] = gridScreenSlots[index];
  const aRad = (angle * Math.PI) / 180;
  const radius = 45;
  const x = radius * Math.sin(aRad);
  const z = dz + radius * Math.cos(aRad);
  const h = (w * 190) / 360;
  const cy = 12.8;
  const corners = [
    [-w / 2, cy + h / 2],
    [w / 2, cy + h / 2],
    [w / 2, cy - h / 2],
    [-w / 2, cy - h / 2],
  ].map(([u, y]) => project(ringPoint(x + u * Math.cos(aRad), y, z - u * Math.sin(aRad))));
  if (corners.some((p) => !p)) return;
  const [a, b, c, d] = corners;
  const { ctx } = state;
  for (const [origin, right, lower, points] of [
    [a, b, d, [a, b, d]],
    [[b[0] + d[0] - c[0], b[1] + d[1] - c[1]], b, d, [b, c, d]],
  ]) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(...points[0].slice(0, 2));
    for (const p of points.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.closePath();
    ctx.clip();
    ctx.transform((right[0] - origin[0]) / 480, (right[1] - origin[1]) / 480, (lower[0] - origin[0]) / 240, (lower[1] - origin[1]) / 240, origin[0], origin[1]);
    ctx.drawImage(gridFeeds[index], 0, 0);
    ctx.restore();
  }
}

export function drawFinishProjectors() {
  const { race, player, finishFilm, phase } = state;
  const orbit = race.kind === 'orbit';
  const dz = orbit ? (player.z < race.length / 2 ? 0 : race.length) + 7 - player.z : (finishFilm?.z ?? player.z) - player.z + 24;
  if (Math.abs(dz) > 430) return;
  if (onStartingGrid()) for (let i = 0; i < 3; i++) drawGridScreen(dz, i);
  for (const side of [-1, 1]) {
    const foot = ringPoint(side * 20, 0, dz);
    box(foot, 0, 0, 1.2, 1.3, -9, 10.6, '#263e52');
    box(foot, 0, -0.7, 0.17, 0.11, -8, 10.7, '#74eaff');
    box(foot, 0, 0, 1.65, 1.55, 10.5, 11.2, '#a0f6ff');
  }
  if (phase !== 'result') return;
}

export function positionFinishScreens() {
  const film = state.finishFilm;
  const { player, fx, fy, focal } = state;
  for (const [i, el] of film.screens.entries()) {
    const isCongrats = el.classList.contains('finish-congratulations');
    const [az, elv] = (isCongrats ? [0, 43] : screenSlots[i]).map((v) => (v * Math.PI) / 180);
    const r = isCongrats ? 32 : 26;
    const c = Math.cos(az);
    const s = Math.sin(az);
    const x = film.x + r * s * Math.cos(elv);
    const y = film.y + r * Math.sin(elv);
    const dz = film.z - player.z + r * c * Math.cos(elv);
    const width = isCongrats ? 34 : i === 0 ? 24.8 : 21.6;
    const height = (width * el.offsetHeight) / 360;
    const corner = (u, v) => viewPoint(ringPoint(x + (u - 0.5) * width * c, y + (0.5 - v) * height, dz - (u - 0.5) * width * s));
    const homogeneous = ([hx, hy, hz]) => [fx * hz + focal * hx, fy * hz - focal * hy, hz];
    const [o, a, b] = [corner(0, 0), corner(1, 0), corner(0, 1)].map(homogeneous);
    if (Math.min(o[2], a[2], b[2]) <= 0.22) {
      el.style.opacity = 0;
      continue;
    }
    const u = a.map((n, k) => (n - o[k]) / 360);
    const v = b.map((n, k) => (n - o[k]) / el.offsetHeight);
    const matrix = [u[0], u[1], 0, u[2], v[0], v[1], 0, v[2], 0, 0, 1, 0, o[0], o[1], 0, o[2]];
    el.style.transform = 'matrix3d(' + matrix.join(',') + ')';
    el.style.opacity = isCongrats ? 0.72 * clamp(film.age * 3, 0, 1) : clamp((film.age - i * 0.045) * 3, 0, 1);
  }
}

export function photographWinnerLinelead(botIndex, view = { a: -0.44, e: 0.65, d: 8.3 }) {
  const oldCamera = state.camera;
  const oldFx = state.fx;
  const oldFy = state.fy;
  const oldFocal = state.focal;
  const oldFaces = state.faces;
  const oldMeshes = state.meshes;
  const oldGlints = state.glints;
  const oldOffset = state.displayOffset;
  const { ctx, canvas, W, H } = state;
  try {
    state.faces = [];
    state.meshes = [];
    state.glints = [];
    state.displayOffset = [0, 0, 0];
    ctx.save();
    const fade = ctx.createLinearGradient(0, 0, W, H);
    fade.addColorStop(0, '#071522');
    fade.addColorStop(0.56, '#1b2e43');
    fade.addColorStop(1, '#130a28');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(82,224,255,.15)';
    ctx.lineWidth = 1;
    for (let k = 0; k < 9; k++) {
      const y = H * 0.65 + k * k * H * 0.006;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    cameraAt([0, 0, 0], view.d, view.a, view.e, W * 0.5, H * 0.49, Math.min(H * 1.20, W * 1.25));
    if (botIndex < 0) ship([0, 0, 0]);
    else rivalShip([0, 0, 0], botIndex % 3);
    paint();
    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = 720;
    snapCanvas.height = 440;
    const cropW = Math.min(W * 0.99, H * 1.16 * (720 / 440));
    const cropH = (cropW * 440) / 720;
    snapCanvas
      .getContext('2d')
      .drawImage(
        canvas,
        ((W - cropW) / 2) * (canvas.width / W),
        (H * 0.51 - cropH / 2) * (canvas.height / H),
        cropW * (canvas.width / W),
        cropH * (canvas.height / H),
        0,
        0,
        720,
        440
      );
    ctx.restore();
    return snapCanvas.toDataURL('image/png');
  } catch (e) {
    console.warn('Фотография лайнлида:', e);
    try {
      ctx.restore();
    } catch {
      // ignore
    }
    return '';
  } finally {
    state.camera = oldCamera;
    state.fx = oldFx;
    state.fy = oldFy;
    state.focal = oldFocal;
    state.faces = oldFaces;
    state.meshes = oldMeshes;
    state.glints = oldGlints;
    state.displayOffset = oldOffset;
  }
}

export function drawForkSigns() {
  const { player, ctx, W, focal } = state;
  for (const z of [FORK_AT, FORK_AT - 1000]) {
    const d = z - player.z;
    if (d < -18 || d > 750) continue;
    const q = project(ringPoint(0, 8, d));
    if (!q) continue;
    const width = Math.min(
      W * 0.78,
      Math.max(Math.min(360, W * 0.62) * smooth(clamp((750 - d) / 350, 0, 1)), (49 * focal) / q[2])
    );
    ctx.save();
    ctx.translate(q[0], q[1]);
    ctx.scale(width / 500, width / 500);
    ctx.fillStyle = 'rgba(3,40,55,.91)';
    ctx.strokeStyle = '#6cfff0';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#45ecd8';
    ctx.shadowBlur = 6;
    ctx.fillRect(-250, -140, 500, 140);
    ctx.strokeRect(-250, -140, 500, 140);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#aafff5';
    ctx.font = 'bold 19px monospace';
    ctx.fillText(z === FORK_AT ? 'РАЗВИЛКА 32   /   СЪЕЗД' : 'РАЗВИЛКА 32   /   ЧЕРЕЗ 1 КМ', 0, -112);
    ctx.fillStyle = 'white';
    ctx.font = 'bold 27px Arial';
    ctx.fillText('↖  Колонии', -125, -69);
    ctx.fillText('Палисадники  ↗', 123, -69);
    ctx.font = '20px Arial';
    ctx.fillText('9 полос · 30 км', -125, -28);
    ctx.fillText('Крайняя правая · 15 км', 120, -28);
    ctx.restore();
  }
}

export function drawGate() {
  const { player, race, ctx, focal } = state;
  const dz = (player.z < race.length / 2 ? 0 : race.length) - player.z;
  if (Math.abs(dz) > 800) return;
  const point = (x, y) => ringPoint(x, y, dz);
  for (const x of [-13.2, 13.2]) {
    line(point(x, -9), point(x, 9), '#54e8ff', 3);
    for (let y = -9; y < 9; y += 1.5) line(point(x, y), point(x - 0.45 * Math.sign(x), y), '#d8fbff', 2);
  }
  for (let k = -13; k < 13; k++) line(point(k, 9), point(k + 1, 9), k % 2 ? '#72f2ff' : '#384853', 4);
  const label = project(point(0, 10));
  if (label && label[2] < 170) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold ' + clamp((focal / label[2]) * 0.8, 12, 26) + 'px monospace';
    ctx.fillStyle = '#b8f8ff';
    ctx.fillText(race.kind === 'orbit' ? 'СТАРТ / ФИНИШ' : dz <= 0 ? 'СТАРТ' : 'ФИНИШ', label[0], label[1]);
    ctx.restore();
  }
}

export function drawFields() {
  const { race, player, ctx, focal } = state;
  for (const field of race.fields) {
    const distance = field.z - player.z;
    if (distance < -70 || distance > 1500) continue;
    if (field.variant == null) field.variant = Math.floor(Math.random() * 3);
    const x = (field.col + 0.5) * LANE;
    const y = (field.row + 0.5) * LEVEL;
    const halfX = LANE;
    const halfY = LEVEL;
    const at = (u, v, d) => ringPoint(x + u, y + v, distance + d);
    if (distance < 850) {
      const seedPhase = ((field.seed >>> 0) % 6283) * 0.001;
      const roll = seedPhase + state.clock * 0.14;
      const tilt = ((field.seed >>> 10) % 3141) * 0.001 - 1.57 + state.clock * 0.08;
      debrisFieldModel(at(0, 0, 0), field.variant, roll, tilt, 12.5);
    }
    const urgent = distance < 600;
    const pulse = 0.62 + 0.38 * Math.sin(state.clock * (urgent ? 11 : 5) + field.seed);
    ctx.save();
    ctx.shadowBlur = urgent ? 13 : 9;
    ctx.shadowColor = '#ff4d1f';
    for (let side = 0; side < 4; side++) {
      for (let j = 0; j < 13; j++) {
        const t = j / 13;
        const u = side === 0 ? -halfX + 2 * halfX * t : side === 1 ? halfX : side === 2 ? halfX - 2 * halfX * t : -halfX;
        const v = side === 0 ? -halfY : side === 1 ? -halfY + 2 * halfY * t : side === 2 ? halfY : halfY - 2 * halfY * t;
        const q = project(at(u, v, -21));
        if (!q) continue;
        ctx.beginPath();
        ctx.arc(q[0], q[1], clamp((0.105 * focal) / q[2], 1.2, 6.2), 0, TAU);
        ctx.fillStyle = `rgba(255,${Math.round(112 + 68 * pulse)},64,${(0.55 + 0.45 * pulse).toFixed(2)})`;
        ctx.fill();
      }
    }
    const corners = [
      [-halfX, -halfY],
      [halfX, -halfY],
      [halfX, halfY],
      [-halfX, halfY],
    ];
    ctx.strokeStyle = `rgba(255,118,66,${(0.45 + 0.4 * pulse).toFixed(2)})`;
    ctx.lineWidth = urgent ? 2.2 : 1.5;
    for (const [cu, cv] of corners) {
      const p0 = project(at(cu, cv, -21));
      const px1 = project(at(cu - Math.sign(cu) * 2.4, cv, -21));
      const py1 = project(at(cu, cv - Math.sign(cv) * 2.4, -21));
      if (!p0 || !px1 || !py1) continue;
      ctx.beginPath();
      ctx.moveTo(px1[0], px1[1]);
      ctx.lineTo(p0[0], p0[1]);
      ctx.lineTo(py1[0], py1[1]);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawScatteredDebris() {
  const { scatteredDebris, player, ctx, focal } = state;
  if (!scatteredDebris || !scatteredDebris.length) return;
  for (const f of scatteredDebris) {
    if (f.hit) continue;
    const dz = f.z - player.z;
    if (dz < -20 || dz > 650) continue;
    const o = ringPoint(f.x, f.y, dz);
    const w = f.w;
    const h = f.h;
    box(o, 0, 0, w, h, -h * 0.55, h * 0.55, '#8f695c');
    box([o[0] + Math.cos(f.rot) * 0.28, o[1] + Math.sin(f.rot) * 0.2, o[2]], 0, 0, w * 0.55, h * 0.45, -h * 0.35, h * 0.35, '#596b7c');

    const halfX = w * 1.45;
    const halfY = h * 1.45;
    const urgent = dz < 280;
    const pulse = 0.62 + 0.38 * Math.sin(state.clock * (urgent ? 10 : 5) + f.rot);
    const at = (u, v) => ringPoint(f.x + u, f.y + v, dz);
    ctx.save();
    ctx.shadowBlur = urgent ? 11 : 7;
    ctx.shadowColor = '#ff8c2e';
    for (let side = 0; side < 4; side++) {
      for (let j = 0; j < 4; j++) {
        const t = j / 4;
        const u = side === 0 ? -halfX + 2 * halfX * t : side === 1 ? halfX : side === 2 ? halfX - 2 * halfX * t : -halfX;
        const v = side === 0 ? -halfY : side === 1 ? -halfY + 2 * halfY * t : side === 2 ? halfY : halfY - 2 * halfY * t;
        const q = project(at(u, v));
        if (!q) continue;
        ctx.beginPath();
        ctx.arc(q[0], q[1], clamp((0.08 * focal) / q[2], 1.1, 4.4), 0, TAU);
        ctx.fillStyle = `rgba(255,${Math.round(165 + 55 * pulse)},72,${(0.5 + 0.45 * pulse).toFixed(2)})`;
        ctx.fill();
      }
    }
    const corners = [
      [-halfX, -halfY],
      [halfX, -halfY],
      [halfX, halfY],
      [-halfX, halfY],
    ];
    ctx.strokeStyle = `rgba(255,175,78,${(0.45 + 0.4 * pulse).toFixed(2)})`;
    ctx.lineWidth = urgent ? 1.9 : 1.3;
    for (const [cu, cv] of corners) {
      const p0 = project(at(cu, cv));
      const px1 = project(at(cu - Math.sign(cu) * 0.65, cv));
      const py1 = project(at(cu, cv - Math.sign(cv) * 0.65));
      if (!p0 || !px1 || !py1) continue;
      ctx.beginPath();
      ctx.moveTo(px1[0], px1[1]);
      ctx.lineTo(p0[0], p0[1]);
      ctx.lineTo(py1[0], py1[1]);
      ctx.stroke();
    }
    ctx.restore();
  }
}

const RIVAL_TRAIL_COLORS = [
  { glow: '245,168,36', core: '255,228,136' },
  { glow: '52,156,255', core: '165,226,255' },
  { glow: '44,220,142', core: '165,255,214' },
];

function getShipOutlets(bayId) {
  if (bayId === 'beta-1') return [[-0.72, 0.22, -2.55], [0, 0.14, -2.58], [0.72, 0.22, -2.55]];
  if (bayId === 'alpha-2') return [[-0.52, 0.24, -2.55], [0.52, 0.24, -2.55]];
  if (bayId === 'alpha-3') return [[-0.86, 0.14, -2.55], [-0.30, 0.14, -2.58], [0.30, 0.14, -2.58], [0.86, 0.14, -2.55]];
  return hullOutlets;
}

function rotateOutlet(out, roll, tilt) {
  if (!roll && !tilt) return out;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const x1 = out[0] * cr - out[1] * sr;
  const y1 = out[0] * sr + out[1] * cr;
  const z1 = out[2];
  return [x1, y1 * ct - z1 * st, y1 * st + z1 * ct];
}

export function drawTrails() {
  const { ctx, player, bots, race, trails, focal, phase } = state;
  const skin = equippedShipSkin();
  const playerOutlets = getShipOutlets(laintWallet.activeBay || 'alpha-1');
  ctx.save();
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighter';
  [player, ...bots].forEach((v, i) => {
    if (v.destroyedAt != null || Math.abs(v.z - player.z) > 600 || v.v < 1) return;
    const history = trails[i] || [];
    const samples = history.concat([[v.x * LANE, v.y * LEVEL, v.z, race.time]]);
    const rivalTrail = i === 0 ? null : RIVAL_TRAIL_COLORS[((v.profileIndex ?? (i - 1)) % 3 + 3) % 3];
    const glowCol = i === 0 ? skin.trailGlow || '34,235,213' : rivalTrail.glow;
    const coreCol = i === 0 ? skin.trailCore || '134,255,240' : rivalTrail.core;
    const roll = i === 0 ? (phase === 'race' ? state.shipRoll || 0 : 0) : (v.roll || 0);
    const tilt = i === 0 ? (phase === 'race' ? state.shipTilt || 0 : 0) : (v.tilt || 0);
    const outlets = i ? [[-1.31, 0.1, -2.51], [1.31, 0.1, -2.51]] : playerOutlets;
    for (const baseNozzle of outlets) {
      let prev;
      const nozzle = rotateOutlet(baseNozzle, roll, tilt);
      for (const [x, y, z, time] of samples) {
        const p = project(ringPoint(x + nozzle[0], y + nozzle[1], z - player.z + nozzle[2]));
        if (p && prev) {
          const opacity = clamp(1 - (race.time - time) / 0.53, 0, 1);
          const width = clamp((focal * 0.14) / p[2], 0.5, 9);
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(p[0], p[1]);
          ctx.lineWidth = width * 3;
          ctx.strokeStyle = 'rgba(' + glowCol + ',' + opacity * 0.22 + ')';
          ctx.stroke();
          ctx.lineWidth = width;
          ctx.strokeStyle = 'rgba(' + coreCol + ',' + opacity * 0.88 + ')';
          ctx.stroke();
        }
        prev = p;
      }
    }
  });
  ctx.restore();
}

export function drawDebrisBlast(x, y) {
  const { elapsed, particles, focal, ctx } = state;
  const t = elapsed;
  const origin = project([x, y, 0]);
  if (!origin || !particles[0]?.spark || t > 2.1) return;
  const unit = focal / Math.max(origin[2], 1.5);
  ctx.save();

  // 1. Expanding warm/dark smoke billows behind the fireball.
  if (t > 0.08) {
    const smokeAlpha = clamp((1 - (t - 0.08) / 1.95) * 0.56, 0, 0.56);
    const smokeR = unit * (0.9 + 5.2 * Math.pow(t, 0.62));
    for (const [ox, oy, scale] of [
      [0, -0.05, 1],
      [-0.38, 0.16, 0.78],
      [0.42, -0.14, 0.82],
      [0.12, 0.28, 0.7],
    ]) {
      const sx = origin[0] + ox * smokeR * 0.52;
      const sy = origin[1] + oy * smokeR * 0.52;
      const sr = smokeR * scale;
      const sm = ctx.createRadialGradient(sx, sy, sr * 0.08, sx, sy, sr);
      sm.addColorStop(0, `rgba(42,28,24,${(smokeAlpha * 0.88).toFixed(3)})`);
      sm.addColorStop(0.55, `rgba(26,20,22,${(smokeAlpha * 0.52).toFixed(3)})`);
      sm.addColorStop(1, 'rgba(18,14,16,0)');
      ctx.fillStyle = sm;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, TAU);
      ctx.fill();
    }
  }

  // 2. Multi-lobe turbulent fireball + double shockwave.
  ctx.globalCompositeOperation = 'lighter';
  const r = unit * (0.45 + 4.3 * Math.sqrt(t));
  const fireFade = Math.max(0, 1 - t / 0.95);
  if (fireFade > 0) {
    for (const [ox, oy, sc] of [
      [0, 0, 1],
      [-0.26, 0.14, 0.72],
      [0.28, -0.1, 0.76],
    ]) {
      const fx = origin[0] + ox * r * 0.45;
      const fy = origin[1] + oy * r * 0.45;
      const fr = r * sc;
      const fire = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
      fire.addColorStop(0, '#fff9d8');
      fire.addColorStop(0.24, '#ffb938');
      fire.addColorStop(0.58, '#ee461466');
      fire.addColorStop(1, '#ff260000');
      ctx.globalAlpha = fireFade * (sc === 1 ? 0.95 : 0.65);
      ctx.fillStyle = fire;
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, TAU);
      ctx.fill();
    }
  }

  // Double shockwave rings.
  if (t < 0.65) {
    ctx.globalAlpha = Math.max(0, 1 - t / 0.65);
    ctx.strokeStyle = '#ffbe78';
    ctx.lineWidth = Math.max(1.2, unit * 0.075 * (1 - t / 0.65));
    ctx.beginPath();
    ctx.arc(origin[0], origin[1], (0.45 + t * 10.5) * unit, 0, TAU);
    ctx.stroke();
  }
  if (t < 0.42) {
    ctx.globalAlpha = Math.max(0, 1 - t / 0.42) * 0.7;
    ctx.strokeStyle = '#fff3c8';
    ctx.lineWidth = Math.max(1, unit * 0.045);
    ctx.beginPath();
    ctx.arc(origin[0], origin[1], (0.25 + t * 14.5) * unit, 0, TAU);
    ctx.stroke();
  }

  // 3. Ballistic spark trails with exponential drag & slight gravity sag.
  const sparkFade = Math.max(0, 1 - t / 1.65);
  if (sparkFade > 0) {
    ctx.globalAlpha = sparkFade;
    ctx.lineCap = 'round';
    const posAt = (p, tt) => {
      const d = p.drag || 1.2;
      const k = (1 - Math.exp(-d * tt)) / d;
      return [x + p.vx * k, y + p.vy * k - 2.4 * tt * tt, p.vz * k];
    };
    for (const p of particles) {
      const a = project(posAt(p, t));
      const u = Math.max(0, t - 0.065);
      const b = project(posAt(p, u));
      if (a && b) {
        ctx.strokeStyle = p.c;
        ctx.lineWidth = clamp((p.size || 0.2) * 7 * sparkFade, 1.2, 3.6);
        ctx.beginPath();
        ctx.moveTo(b[0], b[1]);
        ctx.lineTo(a[0], a[1]);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawOrbitGuard() {
  const { player, race, phase, elapsed, camera, ctx, focal } = state;
  const blend = guardBlend() * (phase === 'wreck' ? Math.max(0, 1 - elapsed * 5) : 1);
  const wave = phase === 'wreck' && elapsed < 2.4;
  const sourceAngle = (Math.atan2(guardAxisY - player.y * LEVEL, -player.x * LANE) + TAU) % TAU;
  const guardRange = state.W < 800 || (globalThis.devicePixelRatio || 1) > 2 ? 140 : 185;
  const first = Math.floor((player.z - guardRange) / guardStep);
  const last = Math.ceil((player.z + guardRange) / guardStep);
  const radius = race.length / TAU;
  for (let i = first; i < last; i++) {
    const d = i * guardStep - player.z;
    const fade = Math.max(0, 1 - Math.abs(d) / guardRange);
    const center = ringPoint(0, guardAxisY, d);
    if (camera.front.reduce((v, n, k) => v + n * (center[k] - camera.p[k]), 0) < -guardRadius - guardStep) continue;
    if (blend > 0) {
      const outline = [
        ...wallProfile.map(([x, y]) => ringPoint(x, y, d)),
        ...wallProfile.slice().reverse().map(([x, y]) => ringPoint(x, y, d + guardStep)),
      ];
      ctx.beginPath();
      for (let j = 0; j < wallProfile.length - 1; j++) {
        const k = outline.length - 1 - j;
        const face = clipFace([outline[j], outline[j + 1], outline[k - 1], outline[k]]);
        if (face.length < 3) continue;
        ctx.moveTo(face[0][0], face[0][1]);
        for (let h = 1; h < face.length; h++) ctx.lineTo(face[h][0], face[h][1]);
        ctx.closePath();
      }
      ctx.fillStyle = (race.kind === 'duel' ? 'rgba(255,184,72,' : 'rgba(96,226,255,') + 0.18 * blend * fade + ')';
      ctx.fill();
    }
    const coords = [];
    const crest = [];
    const rotations = new Map();
    const isDuel = race.kind === 'duel';
    for (const n of guardNodes) {
      const dz = d + n.z;
      let amplitude = 0;
      if (wave && Math.abs(dz) < elapsed * 38 + 12) {
        let dAng = n.angle - sourceAngle;
        dAng = (((dAng + Math.PI) % TAU) + TAU) % TAU - Math.PI;
        const lag = elapsed - Math.hypot(dz, dAng * guardRadius) / 38;
        if (lag >= 0) amplitude = Math.sin(lag * 20) * Math.exp(-lag * 3 - elapsed * 0.55);
      }
      const radial = guardRadius + 1.25 * amplitude;
      const x = n.x * radial;
      if (isDuel) {
        coords.push(project(ringPoint(x, guardAxisY + n.y * radial, dz)));
      } else {
        let rotation = rotations.get(n.z);
        if (!rotation) {
          rotation = [Math.cos(dz / radius), Math.sin(dz / radius)];
          rotations.set(n.z, rotation);
        }
        coords.push(project([radius - (radius - x) * rotation[0], guardAxisY + n.y * radial, (radius - x) * rotation[1]]));
      }
      crest.push(Math.abs(amplitude));
    }
    function stroke(highlight) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      for (const [a, b] of guardEdges) {
        const p = coords[a];
        const q = coords[b];
        if (!p || !q || (highlight && (crest[a] + crest[b]) * 0.5 < 0.17)) continue;
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(q[0], q[1]);
      }
      ctx.lineWidth = clamp((focal * (isDuel ? 0.038 : 0.033)) / Math.max(Math.abs(d), 6), isDuel ? 0.8 : 0.65, isDuel ? 2.3 : 2.0);
      ctx.strokeStyle =
        (isDuel ? 'rgba(255,72,88,' : 'rgba(110,236,255,') +
        clamp(fade * (1 - 0.34 * blend) * (highlight ? (isDuel ? 0.86 : 0.66) : isDuel ? 0.60 : 0.38), 0, 0.88).toFixed(3) +
        ')';
      ctx.stroke();
      ctx.restore();
    }
    stroke(false);
    if (wave && Math.abs(d) < elapsed * 38 + 12) stroke(true);
    const hitBoost = state.barrierFlash > 0 ? clamp(state.barrierFlash / 0.45, 0, 1) : 0;
    if (phase === 'race' && (state.barrierProximity > 0.05 || hitBoost > 0.05) && Math.abs(d) < 46) {
      const pulse = 0.72 + 0.28 * Math.sin(state.clock * 14);
      const proxFade = Math.max(state.barrierProximity * pulse, hitBoost * 1.15) * (1 - Math.abs(d) / 46);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      for (const [a, b] of guardEdges) {
        const p = coords[a];
        const q = coords[b];
        if (!p || !q) continue;
        let dAng = guardNodes[a].angle - sourceAngle;
        dAng = (((dAng + Math.PI) % TAU) + TAU) % TAU - Math.PI;
        if (Math.abs(dAng) > (hitBoost > 0.1 ? 0.92 : 0.72)) continue;
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(q[0], q[1]);
      }
      ctx.lineWidth = clamp((focal * (0.048 + 0.03 * hitBoost)) / Math.max(Math.abs(d), 6), 1.0, 4.2);
      ctx.strokeStyle =
        hitBoost > 0.2
          ? 'rgba(255,152,72,' + clamp(proxFade * 0.96, 0, 0.96).toFixed(3) + ')'
          : 'rgba(255,84,42,' + clamp(proxFade * 0.88, 0, 0.88).toFixed(3) + ')';
      ctx.stroke();
      ctx.restore();
    }
  }
}

const laneLampSprites = new Map();
function getLaneLampSprite(tierIdx, colorRgb) {
  if (laneLampSprites.has(tierIdx)) return laneLampSprites.get(tierIdx);
  const s = 128;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');

  // Outer ambient neon glow (bright & saturated)
  const outerGlow = g.createRadialGradient(cx, cy, s * 0.12, cx, cy, s * 0.50);
  outerGlow.addColorStop(0, `rgba(${colorRgb},0.88)`);
  outerGlow.addColorStop(0.45, `rgba(${colorRgb},0.42)`);
  outerGlow.addColorStop(1, `rgba(${colorRgb},0)`);
  g.fillStyle = outerGlow;
  g.beginPath();
  g.arc(cx, cy, s * 0.50, 0, TAU);
  g.fill();

  // Gunmetal saucer disc body (3D bevel + lower rim)
  g.save();
  g.translate(cx, cy);
  g.scale(1, 0.82);

  // Lower metallic rim shadow (side profile depth from IMG_0585)
  g.fillStyle = '#181e28';
  g.beginPath();
  g.arc(0, 5, s * 0.34, 0, TAU);
  g.fill();

  // Main gunmetal housing
  const bodyGrad = g.createRadialGradient(-s * 0.08, -s * 0.10, s * 0.05, 0, 0, s * 0.35);
  bodyGrad.addColorStop(0, '#6a778c');
  bodyGrad.addColorStop(0.55, '#333d4d');
  bodyGrad.addColorStop(1, '#181f2a');
  g.fillStyle = bodyGrad;
  g.beginPath();
  g.arc(0, 0, s * 0.34, 0, TAU);
  g.fill();

  // Panel seam & vents
  g.strokeStyle = 'rgba(10,14,20,0.85)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, s * 0.27, 0, TAU);
  g.stroke();

  // 4 bright side emitters around perimeter
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4;
    const ex = Math.cos(a) * s * 0.31;
    const ey = Math.sin(a) * s * 0.31;
    g.fillStyle = `rgb(${colorRgb})`;
    g.beginPath();
    g.arc(ex, ey, s * 0.048, 0, TAU);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(ex, ey, s * 0.022, 0, TAU);
    g.fill();
  }

  // 4 metallic bolts/rivets on diagonal corners
  g.fillStyle = '#8796ad';
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4 + Math.PI / 4;
    g.beginPath();
    g.arc(Math.cos(a) * s * 0.29, Math.sin(a) * s * 0.29, s * 0.024, 0, TAU);
    g.fill();
  }

  // Bright glowing neon ring around central dome
  g.strokeStyle = `rgb(${colorRgb})`;
  g.lineWidth = 6.0;
  g.beginPath();
  g.arc(0, 0, s * 0.205, 0, TAU);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 2.0;
  g.beginPath();
  g.arc(0, 0, s * 0.205, 0, TAU);
  g.stroke();

  // Inner dark collar
  g.fillStyle = '#141820';
  g.beginPath();
  g.arc(0, 0, s * 0.16, 0, TAU);
  g.fill();

  // Bright glowing central dome with strong white-hot core
  const domeGrad = g.createRadialGradient(-s * 0.02, -s * 0.03, s * 0.01, 0, -1, s * 0.145);
  domeGrad.addColorStop(0, '#ffffff');
  domeGrad.addColorStop(0.55, `rgb(${colorRgb})`);
  domeGrad.addColorStop(1, `rgba(${colorRgb},0.88)`);
  g.fillStyle = domeGrad;
  g.beginPath();
  g.arc(0, -1, s * 0.14, 0, TAU);
  g.fill();

  g.restore();
  laneLampSprites.set(tierIdx, c);
  return c;
}

function drawLaneLamps() {
  const { player, race, ctx, W, H, focal } = state;
  const blend = speedBlend();
  const pitchMetres = 8;
  const loop = race.kind === 'orbit';
  const fork = race.kind === 'fork';
  const first = Math.ceil((player.z - 104) / pitchMetres);
  const last = Math.floor((player.z + 800) / pitchMetres);
  const tierColors = ['115,187,248', '123,245,207', '191,147,239'];
  for (const branch of fork ? ['large', 'small'] : ['large']) {
    if (race.branch && branch !== race.branch && player.z >= FORK_AT + 1000) continue;
    const end = fork ? (branch === 'small' ? 10000 : 20000) : race.length;
    for (let row = -1; row <= 1; row++) {
      if (branch === 'small' && row !== 0) continue;
      const brightness = 0.52 + 0.48 * Math.max(0, 1 - Math.abs(player.y - row));
      const color = tierColors[row + 1];
      const sprite = getLaneLampSprite(row + 1, color);
      for (let index = first; index <= last; index++) {
        const station = index * pitchMetres;
        if ((!loop && (station < 0 || station > end)) || (branch === 'small' && station < FORK_AT)) continue;
        const distance = station - player.z;
        const periodic = loop ? ((index % (race.length / pitchMetres)) + race.length / pitchMetres) % (race.length / pitchMetres) : index;
        const accent = periodic % 5 === 0;
        for (let edge = -1.5; edge <= 1.5; edge++) {
          const x = edge * LANE;
          const y = row * LEVEL - 1.5;
          if (blend > 0 && (loop || station + pitchMetres <= end)) {
            const at = (offset) => (fork ? forkPoint(x, y, distance + offset, branch) : ringPoint(x, y, distance + offset));
            const mid = project(at(pitchMetres / 2));
            if (mid) {
              line(
                at(0),
                at(pitchMetres * blend),
                'rgba(' + color + ',' + Math.min(1, brightness * blend * Math.min(1, 560 / mid[2]) * 1.25) + ')',
                clamp((focal * 0.28) / mid[2], 1.2, 11)
              );
            }
            if (blend === 1) continue;
          }
          const screen = project(fork ? forkPoint(x, y, distance, branch) : ringPoint(x, y, distance));
          if (!screen) continue;
          const [sx, sy, d] = screen;
          if (sx < -32 || sx > W + 32 || sy < -32 || sy > H + 32) continue;
          const size = clamp((focal * (accent ? 0.56 : 0.40)) / d, 1.1, 26);
          const alpha = Math.min(1, (1 - blend) * brightness * Math.min(1, 560 / d) * 1.25);
          if (size >= 1.8) {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.drawImage(sprite, sx - size, sy - size, size * 2, size * 2);
            ctx.restore();
          } else {
            ctx.fillStyle = 'rgba(' + color + ',' + alpha + ')';
            ctx.beginPath();
            ctx.arc(sx, sy, size, 0, TAU);
            ctx.fill();
            ctx.fillStyle = 'rgba(' + color + ',' + 0.35 * alpha + ')';
            ctx.beginPath();
            ctx.arc(sx, sy, size * 2.2, 0, TAU);
            ctx.fill();
          }
        }
      }
    }
  }
}

function drawFinishForeground(shipFaces) {
  const layer = $('finishShipForeground');
  if (!layer) return;
  const { canvas, W, H } = state;
  if (layer.width !== canvas.width || layer.height !== canvas.height) {
    layer.width = canvas.width;
    layer.height = canvas.height;
  }
  const g = layer.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, layer.width, layer.height);
  g.save();
  g.scale(layer.width / W, layer.height / H);
  g.beginPath();
  for (const { p } of shipFaces) {
    const pts = p.slice();
    const area = pts.reduce((a, [x, y], i) => {
      const [u, v] = pts[(i + 1) % pts.length];
      return a + x * v - u * y;
    }, 0);
    if (area < 0) pts.reverse();
    g.moveTo(pts[0][0], pts[0][1]);
    for (const q of pts.slice(1)) g.lineTo(q[0], q[1]);
    g.closePath();
  }
  g.clip();
  g.drawImage(canvas, 0, 0, W, H);
  g.restore();
}

const reducedMotionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function drawSpeedLines(speedRatio) {
  if (speedRatio <= 0.08 || reducedMotionQuery?.matches) return;
  const { ctx, W, H, clock, race } = state;
  const cx = W * 0.5;
  const cy = H * 0.54;
  const outer = Math.hypot(W, H) * 0.62;
  const count = W < 700 ? 22 : 34;
  const alphaBase = clamp((speedRatio - 0.08) / 0.92, 0, 1) * 0.48;
  const isOrbit = race?.kind === 'orbit';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const angle = (TAU * i) / count + Math.sin(i * 12.9898) * 0.09;
    const phase = (clock * (2.6 + (i % 5) * 0.45) + i * 0.37) % 1;
    const r0 = outer * (0.36 + 0.56 * phase);
    const len = outer * (0.07 + 0.13 * speedRatio) * (0.6 + 0.7 * phase);
    const r1 = r0 + len;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const fade = Math.sin(phase * Math.PI);
    const a = (alphaBase * fade).toFixed(3);
    ctx.strokeStyle =
      i % 3 === 0
        ? `rgba(38,242,255,${a})`
        : i % 3 === 1
          ? isOrbit
            ? `rgba(255,44,126,${a})`
            : `rgba(255,58,186,${a})`
          : `rgba(255,255,255,${(alphaBase * 0.72 * fade).toFixed(3)})`;
    ctx.lineWidth = 1.2 + 1.5 * speedRatio * phase;
    ctx.beginPath();
    ctx.moveTo(cx + cos * r0, cy + sin * r0);
    ctx.lineTo(cx + cos * r1, cy + sin * r1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawRivalMarkers() {
  if (state.phase !== 'race' || state.cleanRaceUI) return;
  const { bots, player, ctx, W, H } = state;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 11px monospace';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 4;
  for (let i = 0; i < bots.length; i++) {
    const b = bots[i];
    if (b.destroyedAt != null) continue;
    const dz = b.z - player.z;
    if (dz < 25 || dz > 750) continue;
    const q = project(ringPoint(b.x * LANE, b.y * LEVEL + 2.35, dz));
    if (!q) continue;
    const [sx, sy] = q;
    if (sx < 28 || sx > W - 28 || sy < 48 || sy > H - 28) continue;
    const alpha = clamp(1 - (dz - 25) / 760, 0.35, 0.95);
    const label = `${b.alias || 'RIVAL'} · ${Math.round(dz)} м`;
    ctx.fillStyle = `rgba(196, 248, 255, ${alpha.toFixed(2)})`;
    ctx.fillText(label, sx, sy - 10);
  }
  ctx.restore();
}

function drawBarrierVignette() {
  const prox = state.barrierProximity;
  if (prox <= 0.05) return;
  const { ctx, W, H, clock, barrierDir } = state;
  const pulse = 0.75 + 0.25 * Math.sin(clock * 13);
  const alpha = clamp(prox * 0.42 * pulse, 0, 0.45);
  const cx = W * (0.5 - (barrierDir?.x || 0) * 0.14);
  const cy = H * (0.5 + (barrierDir?.y || 0) * 0.14);
  const outer = Math.hypot(W, H) * 0.62;
  ctx.save();
  const vig = ctx.createRadialGradient(cx, cy, outer * 0.46, W * 0.5, H * 0.5, outer);
  vig.addColorStop(0, 'rgba(255, 64, 32, 0)');
  vig.addColorStop(0.76, `rgba(255, 76, 36, ${(alpha * 0.38).toFixed(3)})`);
  vig.addColorStop(1, `rgba(255, 48, 24, ${alpha.toFixed(3)})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function drawSlipstream() {
  const s = state.slipstream;
  if (s <= 0.08 || reducedMotionQuery?.matches) return;
  const { ctx, W, H, clock, race } = state;
  const cx = W * 0.5;
  const cy = H * 0.62;
  const isGold = race?.kind === 'duel' || s > 0.65;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const phase = (clock * 3.6 + i * 0.19) % 1;
    const spread = (0.06 + (i % 5) * 0.025) * W * (0.45 + phase * 1.12);
    const y0 = cy - H * 0.16 * (1 - phase);
    const y1 = y0 + H * 0.13 * (0.5 + phase * 0.8);
    const x0 = cx + side * spread * 0.55;
    const x1 = cx + side * spread * 1.15;
    const alpha = Math.sin(phase * Math.PI) * s * 0.58;
    ctx.strokeStyle =
      i % 3 === 0
        ? `rgba(${isGold ? '255,216,110' : '140,250,255'},${alpha.toFixed(3)})`
        : i % 3 === 1
          ? `rgba(140,250,255,${(alpha * 0.82).toFixed(3)})`
          : `rgba(255,255,255,${(alpha * 0.72).toFixed(3)})`;
    ctx.lineWidth = 1.5 + s * 1.8;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx + side * spread * 0.9, (y0 + y1) * 0.5, x1, y1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMeteors() {
  const { meteors, player, ctx, focal } = state;
  if (!meteors || !meteors.length) return;
  for (const m of meteors) {
    const dz = m.z - player.z;
    if (dz < -60 || dz > 1400) continue;
    const s = m.size || 1.5;
    const o = ringPoint(m.x, m.y, dz);
    const spinX = Math.cos(m.rot) * 0.35 * s;
    const spinY = Math.sin(m.rot) * 0.35 * s;
    box(o, 0, 0, s, s * 0.85, -s * 0.9, s * 0.9, '#4c3940');
    box([o[0] + spinX, o[1] + spinY, o[2]], 0, 0, s * 0.72, s * 0.65, -s * 0.65, s * 0.65, '#ff7b36');
    box([o[0] - spinX * 0.5, o[1] - spinY * 0.5, o[2]], 0, 0, s * 0.42, s * 0.42, -s * 0.38, s * 0.38, '#ffe29c');

    const tail = m.trail;
    if (tail && tail.length > 1) {
      for (let i = 1; i < tail.length; i++) {
        const f = i / tail.length;
        const p0 = ringPoint(tail[i - 1][0], tail[i - 1][1], tail[i - 1][2] - player.z);
        const p1 = ringPoint(tail[i][0], tail[i][1], tail[i][2] - player.z);
        line(
          p0,
          p1,
          `rgba(255,${Math.round(90 + 135 * f)},${Math.round(32 + 90 * f)},${(0.2 + 0.75 * f).toFixed(2)})`,
          1.6 + 4.4 * f
        );
      }
    } else {
      const tailEnd = ringPoint(m.x - m.vx * 0.35, m.y - m.vy * 0.35, dz - m.vz * 0.35);
      line(tailEnd, o, 'rgba(255,140,56,.85)', 4.5);
    }

    const halfX = s * 1.55;
    const halfY = s * 1.35;
    const urgent = dz < 600;
    const pulse = 0.62 + 0.38 * Math.sin(state.clock * (urgent ? 11 : 5) + m.rot);
    const at = (u, v) => ringPoint(m.x + u, m.y + v, dz);
    ctx.save();
    ctx.shadowBlur = urgent ? 13 : 9;
    ctx.shadowColor = '#ff4d1f';
    for (let side = 0; side < 4; side++) {
      for (let j = 0; j < 5; j++) {
        const t = j / 5;
        const u = side === 0 ? -halfX + 2 * halfX * t : side === 1 ? halfX : side === 2 ? halfX - 2 * halfX * t : -halfX;
        const v = side === 0 ? -halfY : side === 1 ? -halfY + 2 * halfY * t : side === 2 ? halfY : halfY - 2 * halfY * t;
        const q = project(at(u, v));
        if (!q) continue;
        ctx.beginPath();
        ctx.arc(q[0], q[1], clamp((0.095 * focal) / q[2], 1.2, 5.5), 0, TAU);
        ctx.fillStyle = `rgba(255,${Math.round(112 + 68 * pulse)},64,${(0.55 + 0.45 * pulse).toFixed(2)})`;
        ctx.fill();
      }
    }
    const corners = [
      [-halfX, -halfY],
      [halfX, -halfY],
      [halfX, halfY],
      [-halfX, halfY],
    ];
    ctx.strokeStyle = `rgba(255,118,66,${(0.45 + 0.4 * pulse).toFixed(2)})`;
    ctx.lineWidth = urgent ? 2.2 : 1.5;
    for (const [cu, cv] of corners) {
      const p0 = project(at(cu, cv));
      const px1 = project(at(cu - Math.sign(cu) * 0.85, cv));
      const py1 = project(at(cu, cv - Math.sign(cv) * 0.85));
      if (!p0 || !px1 || !py1) continue;
      ctx.beginPath();
      ctx.moveTo(px1[0], px1[1]);
      ctx.lineTo(p0[0], p0[1]);
      ctx.lineTo(py1[0], py1[1]);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawEngineBloom(px, py) {
  const { ctx, player, race, clock, focal, slipstream } = state;
  const skin = equippedShipSkin();
  const hot = state.overheated || state.heat > 0.72;
  const coreCol = state.ventBurstTimer > 0 ? '210,255,255' : hot ? '255,148,74' : skin.trailCore || '134,255,240';
  const glowCol = state.ventBurstTimer > 0 ? '110,245,255' : hot ? '255,64,28' : skin.trailGlow || '34,235,213';
  const upg = laintWallet.upgrades || {};
  const upgScale = 1 + clamp(upg.engine || 0, 0, 5) * 0.05 + clamp(upg.booster || 0, 0, 5) * 0.06;
  const speedFrac = clamp(player.v / 250, 0.18, 1.15);
  const boost = ((race.gas > 0 ? 1 : 0.45) + (slipstream > 0.1 ? 0.35 : 0) + (state.checkpointBoostTimer > 0 ? 0.35 : 0) + (state.ventBurstTimer > 0 ? 0.4 : 0)) * upgScale * (state.overheated ? 0.72 : 1);
  const pulse = (state.overheated ? 0.75 + 0.25 * Math.sin(clock * 64) : 0.9 + 0.1 * Math.sin(clock * 38));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const roll = state.phase === 'race' ? state.shipRoll || 0 : 0;
  const tilt = state.phase === 'race' ? state.shipTilt || 0 : 0;
  for (const baseOut of getShipOutlets(laintWallet.activeBay || 'alpha-1')) {
    const out = rotateOutlet(baseOut, roll, tilt);
    const p = project([px + out[0], py + out[1], out[2] - 0.14]);
    if (!p || isOccluded(p[0], p[1], p[2], 0.18)) continue;
    const rad = clamp((focal * 0.72 * speedFrac * boost * pulse) / Math.max(p[2], 1.5), 10, 96);
    const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], rad);
    g.addColorStop(0, `rgba(255,255,255,${clamp(0.68 * boost, 0, 0.9).toFixed(2)})`);
    g.addColorStop(0.24, `rgba(${coreCol},${clamp(0.56 * boost, 0, 0.85).toFixed(2)})`);
    g.addColorStop(0.58, `rgba(${glowCol},${clamp(0.26 * boost, 0, 0.45).toFixed(2)})`);
    g.addColorStop(1, `rgba(${glowCol},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p[0], p[1], rad, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawBrakeAndRcsFlares(px, py) {
  const { ctx, player, clock, focal, braking } = state;
  const lat = player.vx ?? 0;
  if (!braking && Math.abs(lat) <= 0.35) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  if (braking) {
    const flick = 0.82 + 0.18 * Math.sin(clock * 48);
    for (const side of [-1, 1]) {
      const a = project([px + side * 1.38, py + 0.08, 0.95]);
      const b = project([px + side * 1.78, py + 0.16, 2.25 + 0.7 * flick]);
      if (!a || !b || isOccluded(a[0], a[1], a[2], 0.18)) continue;
      const w = clamp((focal * 0.11) / Math.max(a[2], 2), 1.5, 6);
      ctx.strokeStyle = `rgba(255,112,56,${(0.52 * flick).toFixed(2)})`;
      ctx.lineWidth = w * 2.2;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,232,175,${(0.88 * flick).toFixed(2)})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
  }
  if (Math.abs(lat) > 0.35) {
    const side = -Math.sign(lat);
    const strength = clamp((Math.abs(lat) - 0.35) / 1.4, 0.25, 1);
    const a = project([px + side * 1.45, py + 0.05, 0.3]);
    const b = project([px + side * (2.35 + strength * 0.9), py + 0.05, 0.15]);
    if (a && b && !isOccluded(a[0], a[1], a[2], 0.18)) {
      const w = clamp((focal * 0.085) / Math.max(a[2], 2), 1.2, 4.5);
      ctx.strokeStyle = `rgba(130,244,255,${(0.72 * strength).toFixed(2)})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawBarrierSparks() {
  const { barrierSparks, ctx, focal } = state;
  if (!barrierSparks || !barrierSparks.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const sp of barrierSparks) {
    const a = project([sp.x, sp.y, sp.z]);
    const b = project([sp.x - sp.vx * 0.045, sp.y - sp.vy * 0.045, sp.z - sp.vz * 0.045]);
    if (!a || !b) continue;
    const alpha = clamp(sp.life / sp.maxLife, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = sp.c;
    ctx.lineWidth = clamp((focal * 0.036) / Math.max(a[2], 2), 1.1, 3.4);
    ctx.beginPath();
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(a[0], a[1]);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStarDust() {
  if (reducedMotionQuery?.matches) return;
  const { race, player, ctx, W, H, focal } = state;
  if (!race || race.kind === 'orbit') return;
  const v = player.v;
  if (v < 45) return;
  const streakLen = clamp(v * 0.055, 2.5, 16);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 0; i < 28; i++) {
    const seed = (i * 2654435761) >>> 0;
    const u = ((seed & 1023) / 1023 - 0.5) * 34;
    const vPos = (((seed >> 10) & 1023) / 1023 - 0.5) * 24 + 2;
    const cycle = 160;
    const zOffset = ((seed >> 20) / 4095) * cycle;
    const dz = cycle - ((player.z + zOffset) % cycle) - 10;
    if (dz < 2 || dz > 140) continue;
    const p0 = project([u, vPos, dz]);
    const p1 = project([u, vPos, dz + streakLen]);
    if (!p0 || !p1) continue;
    if (p0[0] < -40 || p0[0] > W + 40 || p0[1] < -40 || p0[1] > H + 40) continue;
    const alpha = clamp((1 - dz / 140) * 0.42, 0.04, 0.42);
    ctx.strokeStyle = i % 3 === 0 ? `rgba(165,248,255,${alpha.toFixed(2)})` : `rgba(255,255,255,${(alpha * 0.78).toFixed(2)})`;
    ctx.lineWidth = clamp((focal * 0.022) / Math.max(p0[2], 3), 0.7, 2.1);
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.stroke();
  }
  ctx.restore();
}

function drawRivalBlasts() {
  const { bots, player, race, focal, ctx } = state;
  for (let i = 0; i < bots.length; i++) {
    const b = bots[i];
    if (b.destroyedAt == null) continue;
    const t = race.time - b.destroyedAt;
    const z = b.z - player.z;
    if (t < 0 || t > 1.8 || Math.abs(z) >= 800) continue;
    const origin = project(ringPoint(b.x * LANE, b.y * LEVEL, z));
    if (!origin) continue;
    const unit = focal / Math.max(origin[2], 2);
    ctx.save();
    if (t > 0.06) {
      const sAlpha = clamp((1 - (t - 0.06) / 1.7) * 0.46, 0, 0.46);
      const sr = unit * (0.7 + 3.8 * Math.pow(t, 0.65));
      const sm = ctx.createRadialGradient(origin[0], origin[1], sr * 0.1, origin[0], origin[1], sr);
      sm.addColorStop(0, `rgba(42,28,24,${sAlpha.toFixed(3)})`);
      sm.addColorStop(1, 'rgba(18,14,16,0)');
      ctx.fillStyle = sm;
      ctx.beginPath();
      ctx.arc(origin[0], origin[1], sr, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    const fireFade = Math.max(0, 1 - t / 0.85);
    if (fireFade > 0) {
      const r = unit * (0.4 + 3.4 * Math.sqrt(t));
      const fire = ctx.createRadialGradient(origin[0], origin[1], 0, origin[0], origin[1], r);
      fire.addColorStop(0, '#fff7cf');
      fire.addColorStop(0.28, '#ffae34');
      fire.addColorStop(0.65, '#f0441255');
      fire.addColorStop(1, '#ff260000');
      ctx.globalAlpha = fireFade;
      ctx.fillStyle = fire;
      ctx.beginPath();
      ctx.arc(origin[0], origin[1], r, 0, TAU);
      ctx.fill();
    }
    if (t < 0.55) {
      ctx.globalAlpha = Math.max(0, 1 - t / 0.55);
      ctx.strokeStyle = '#ffbe78';
      ctx.lineWidth = Math.max(1, unit * 0.055 * (1 - t / 0.55));
      ctx.beginPath();
      ctx.arc(origin[0], origin[1], (0.35 + t * 8.5) * unit, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBoostPads() {
  const { race, player, ctx, clock, focal } = state;
  if (!race || race.kind === 'orbit' || !race.boostPads?.length) return;
  for (const pad of race.boostPads) {
    if (pad.triggered) continue;
    const dz = pad.z - player.z;
    if (dz < -20 || dz > 900) continue;
    const hw = pad.w * 0.5;
    const hl = 8;
    const py = pad.y - 0.55;
    const pulse = 0.7 + 0.3 * Math.sin(clock * 7 + pad.z * 0.01);
    const at = (u, d) => project(ringPoint(pad.x + u, py, dz + d));
    const c0 = at(-hw, -hl);
    const c1 = at(hw, -hl);
    const c2 = at(hw, hl);
    const c3 = at(-hw, hl);
    if (!c0 || !c1 || !c2 || !c3) continue;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.shadowBlur = 14;
    ctx.shadowColor = '#28f5b4';
    ctx.fillStyle = `rgba(40,245,180,${(0.16 * pulse).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(c0[0], c0[1]);
    ctx.lineTo(c1[0], c1[1]);
    ctx.lineTo(c2[0], c2[1]);
    ctx.lineTo(c3[0], c3[1]);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(54,255,196,${(0.72 * pulse).toFixed(2)})`;
    ctx.lineWidth = clamp((focal * 0.05) / Math.max(dz, 6), 1.4, 5);
    ctx.stroke();

    for (let k = -1; k <= 1; k++) {
      const zOff = k * 4.2;
      const seq = 0.55 + 0.45 * Math.sin(clock * 10 - k * 1.4);
      const chL = at(-hw * 0.62, zOff - 1.8);
      const chT = at(0, zOff + 1.8);
      const chR = at(hw * 0.62, zOff - 1.8);
      if (!chL || !chT || !chR) continue;
      ctx.strokeStyle = `rgba(190,255,238,${(0.9 * seq).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(chL[0], chL[1]);
      ctx.lineTo(chT[0], chT[1]);
      ctx.lineTo(chR[0], chR[1]);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawIonWind() {
  const wind = state.ionWind || 0;
  if (!wind) return;
  const { ctx, W, H, clock } = state;
  const dir = Math.sign(wind);
  const strength = clamp(Math.abs(wind) / 1.8, 0.25, 1);
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const phase = (clock * (1.8 + (i % 4) * 0.4) + i * 0.17) % 1;
    const x = dir > 0 ? phase * (W + 220) - 110 : W + 110 - phase * (W + 220);
    const y = ((i * 73 + 41) % 100) / 100 * H;
    const len = 70 + (i % 5) * 28;
    ctx.strokeStyle = i % 2 === 0
      ? `rgba(120,235,255,${(0.28 * strength).toFixed(2)})`
      : `rgba(176,130,255,${(0.24 * strength).toFixed(2)})`;
    ctx.lineWidth = 1.4 + (i % 3) * 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dir * len, y + Math.sin(clock * 6 + i) * 6);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMachCone(px, py) {
  const kmh = state.player.v * 3.6;
  if (kmh < 900) return;
  const intensity = clamp((kmh - 900) / 140, 0.25, 1);
  const nose = project([px, py + 0.1, 3.15]);
  const left = project([px - 1.9, py - 0.15, -1.6]);
  const right = project([px + 1.9, py - 0.15, -1.6]);
  const top = project([px, py + 1.25, -1.2]);
  if (!nose || !left || !right) return;
  const { ctx, clock } = state;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const flicker = 0.85 + 0.15 * Math.sin(clock * 38);
  const grad = ctx.createRadialGradient(nose[0], nose[1], 2, nose[0], nose[1], Math.hypot(left[0] - nose[0], left[1] - nose[1]));
  grad.addColorStop(0, `rgba(220,250,255,${(0.55 * intensity * flicker).toFixed(2)})`);
  grad.addColorStop(0.45, `rgba(90,210,255,${(0.28 * intensity * flicker).toFixed(2)})`);
  grad.addColorStop(1, 'rgba(90,210,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(nose[0], nose[1]);
  ctx.lineTo(left[0], left[1]);
  if (top) ctx.lineTo(top[0], top[1]);
  ctx.lineTo(right[0], right[1]);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = `rgba(185,245,255,${(0.65 * intensity * flicker).toFixed(2)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(left[0], left[1]);
  ctx.lineTo(nose[0], nose[1]);
  ctx.lineTo(right[0], right[1]);
  ctx.stroke();
  ctx.restore();
}

function drawHullFlash(px, py) {
  if (!(state.hullFlashTimer > 0) || !state.hullFlashColor) return;
  const center = project([px, py + 0.25, 0.2]);
  const edge = project([px + 1.5, py + 0.25, 0.2]);
  if (!center || !edge) return;
  const radius = Math.max(24, Math.hypot(edge[0] - center[0], edge[1] - center[1]) * 1.45);
  const alpha = clamp(state.hullFlashTimer / 0.45, 0, 1) * 0.55;
  const { ctx } = state;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  const grad = ctx.createRadialGradient(center[0], center[1], radius * 0.15, center[0], center[1], radius);
  grad.addColorStop(0, state.hullFlashColor);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(center[0], center[1], radius, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawHullDamage(px, py) {
  const integrity = getShipIntegrity();
  const baseDmg = integrity < 80 ? clamp((80 - integrity) / 70, 0.18, 1) : 0;
  const dmg = clamp(Math.max(state.hullDamage || 0, baseDmg), 0, 1);
  if (dmg <= 0.01) return;
  const { ctx, clock, focal } = state;
  const spots = [
    [px - 0.55, py + 0.22, 0.9],
    [px + 0.58, py + 0.18, -0.4],
    [px - 0.2, py + 0.34, -1.2],
  ];
  ctx.save();
  for (let i = 0; i < spots.length; i++) {
    const p = project(spots[i]);
    if (!p) continue;
    const r = 6 + dmg * 8;
    ctx.fillStyle = `rgba(18,14,12,${(0.45 * dmg).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(p[0], p[1], r * 1.3, r * 0.65, 0.2 * i, 0, TAU);
    ctx.fill();
    for (let s = 0; s < 3; s++) {
      const age = (clock * 2.2 + i * 0.33 + s * 0.31) % 1;
      const puff = project([spots[i][0] + Math.sin(clock * 5 + s) * 0.15, spots[i][1] + age * 0.6, spots[i][2] - age * 2.8]);
      if (!puff) continue;
      ctx.fillStyle = `rgba(95,90,96,${((1 - age) * 0.35 * dmg).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(puff[0], puff[1], 3 + age * 9 * dmg, 0, TAU);
      ctx.fill();
    }
    if (dmg > 0.25 && Math.sin(clock * (19 + i * 7) + i * 2.1) > 0.68) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const spR = clamp((focal * 0.08) / Math.max(p[2], 2), 2, 11);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,176,72,0.85)' : 'rgba(130,242,255,0.85)';
      ctx.beginPath();
      ctx.arc(p[0], p[1], spR, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawRingShockwaves(px, py) {
  const waves = state.ringShockwaves;
  if (!waves?.length || reducedMotionQuery?.matches) return;
  const { ctx, W, H } = state;
  const stern = project([px, py, -1.2]);
  const cx = stern ? stern[0] : W * 0.5;
  const cy = stern ? stern[1] : H * 0.62;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const w of waves) {
    const f = clamp(w.age / w.maxAge, 0, 1);
    const r = (0.04 + f * 0.62) * Math.max(W, H);
    const alpha = Math.sin((1 - f) * Math.PI * 0.5) * 0.52;
    ctx.strokeStyle = w.color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = Math.max(1.5, (1 - f) * 7);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCosmicScale() {
  const { race, player, ctx, clock, W, H, focal } = state;
  if (!race) return;
  ctx.save();
  const isDuel = race.kind === 'duel';
  const accent = isDuel ? 'rgba(255,196,86,' : race.kind === 'orbit' ? 'rgba(255,112,138,' : 'rgba(116,232,255,';
  for (let i = 0; i < 4; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (95 + i * 38);
    const y = (i % 3 - 1) * 44 + 14;
    const cycle = 2400;
    const dz = cycle - ((player.z * 0.35 + i * 610 + clock * (i % 2 === 0 ? 6 : -4)) % cycle) + 180;
    const p = project([x, y, dz]);
    if (!p || p[0] < -80 || p[0] > W + 80 || p[1] < -80 || p[1] > H + 80) continue;
    const scale = clamp((focal * 1.4) / Math.max(p[2], 40), 2, 44);
    const alpha = clamp(1 - dz / 2600, 0.14, 0.55);
    if (i % 2 === 0) {
      // Distant orbital ring station silhouette
      ctx.strokeStyle = `rgba(170,196,226,${(alpha * 0.72).toFixed(2)})`;
      ctx.lineWidth = Math.max(1, scale * 0.12);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], scale * 1.6, scale * 0.55, 0.25 + i * 0.2, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = `${accent}${(alpha * 0.9).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p[0], p[1], Math.max(1.5, scale * 0.18), 0, TAU);
      ctx.fill();
    } else {
      // Slow cargo barge with running lights
      ctx.fillStyle = `rgba(120,142,168,${(alpha * 0.65).toFixed(2)})`;
      ctx.fillRect(p[0] - scale * 1.1, p[1] - scale * 0.22, scale * 2.2, scale * 0.44);
      const blink = 0.5 + 0.5 * Math.sin(clock * 4 + i);
      ctx.fillStyle = `${accent}${(alpha * blink).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p[0] - scale * 1.1, p[1], Math.max(1.2, scale * 0.14), 0, TAU);
      ctx.arc(p[0] + scale * 1.1, p[1], Math.max(1.2, scale * 0.14), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawGateTunnel() {
  if (!(state.gateFlashTimer > 0)) return;
  const { ctx, W, H } = state;
  const t = clamp(state.gateFlashTimer / 0.55, 0, 1);
  const cx = W * 0.5;
  const cy = H * 0.52;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const flash = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.72);
  flash.addColorStop(0, `rgba(215,255,255,${(0.38 * t).toFixed(2)})`);
  flash.addColorStop(0.5, `rgba(80,220,255,${(0.18 * t).toFixed(2)})`);
  flash.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = flash;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = `rgba(180,250,255,${(0.7 * t).toFixed(2)})`;
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const r0 = 40 + (1 - t) * 120;
    const r1 = r0 + 180 + t * 240;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.restore();
}

let lastRearMirrorTime = -1;

function drawRearMirror() {
  const canvas = $('rearCam');
  const { race, phase, player, bots } = state;
  const hasRivals = race && (race.kind === 'orbit' || race.kind === 'duel');
  if (!canvas || !hasRivals || state.cleanRaceUI || phase !== 'race') return;
  if (state.clock - lastRearMirrorTime < 0.04) return;
  lastRearMirrorTime = state.clock;
  const saved = [
    state.ctx,
    state.W,
    state.H,
    state.camera,
    state.fx,
    state.fy,
    state.focal,
    state.faces,
    state.glints,
    state.yaw,
    state.pitch,
  ];
  try {
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    state.ctx = ctx;
    state.W = W;
    state.H = H;
    state.faces = [];
    state.meshes = [];
    state.glints = [];
    state.yaw = Math.PI;
    state.pitch = 0.06;
    const px = player.x * LANE;
    const py = player.y * LEVEL;
    ctx.clearRect(0, 0, W, H);
    if (state.rearBgCanvas && state.rearBgCanvas.width > 0) {
      ctx.drawImage(state.rearBgCanvas, 0, 0, W, H);
    } else {
      // Fallback backward-facing sky scaled to rear camera viewport
      ctx.save();
      const skyRef = race.kind === 'orbit' ? state.sky : race.kind === 'duel' && state.duelSky ? state.duelSky : state.starSky;
      if (skyRef && skyRef.height > 0) {
        const sy = (H * 1.45) / skyRef.height;
        state.H = Math.round(H / sy);
        ctx.scale(1, sy);
        drawSky();
        state.H = H;
      }
      ctx.restore();
    }
    cameraAt([px, py + 0.55, -2.0], 0.1, Math.PI, 0.04, W * 0.5, H * 0.52, Math.min(H * 0.91, W * 1.06));
    if (!state.webglTrackActive) {
      if (race.kind === 'orbit' || race.kind === 'duel') drawOrbitGuard();
      drawLaneLamps();
    }
    drawGate();
    drawBoostPads();
    drawFields();
    drawScatteredDebris();
    drawMeteors();
    drawTrails();
    if (!state.webglShipsActive) {
      for (let i = 0; i < bots.length; i++) {
        const b = bots[i];
        if (b.destroyedAt != null) continue;
        const dz = b.z - player.z;
        if (Math.abs(dz) < 600) {
          rivalShip(ringPoint(b.x * LANE, b.y * LEVEL, dz), i % 3, b.roll ?? 0, b.tilt ?? 0);
        }
      }
    }
    paint();
    if (state.rearThreat) {
      ctx.strokeStyle = 'rgba(255,96,48,0.72)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, W - 2, H - 2);
    }
  } finally {
    [
      state.ctx,
      state.W,
      state.H,
      state.camera,
      state.fx,
      state.fy,
      state.focal,
      state.faces,
      state.glints,
      state.yaw,
      state.pitch,
    ] = saved;
  }
}

export function raceScene() {
  const { player, race, bots, particles, phase, elapsed, finishFilm, yaw, pitch, zoom, W, H, ctx } = state;
  state.fogColor =
    race.kind === 'duel'
      ? [0.24, 0.14, 0.05, 0.88]
      : race.kind === 'orbit'
        ? [0.06, 0.04, 0.13, 0.88]
        : [0.04, 0.09, 0.18, 0.88];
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
  if (phase === 'countdown' && !reducedMotionQuery?.matches) {
    const t = smooth(clamp(elapsed / 3, 0, 1));
    cameraAt(
      [camX + shakeX, camY + shakeY + 0.55 * t, 2],
      mix(11, 18.5, t) * zoom,
      yaw + 0.28 * t,
      pitch + 0.16 * t,
      W * 0.5,
      H * 0.57,
      dynamicFocal
    );
  } else {
    cameraAt([camX + shakeX, camY + shakeY, 2], 11 * zoom, yaw, pitch, W * 0.5, H * 0.57, dynamicFocal);
  }
  if (phase === 'result' && finishFilm) {
    const age = finishFilm.age || 0;
    const orbitYaw = reducedMotionQuery?.matches ? yaw : yaw + Math.sin(age * 0.42) * 0.32 + Math.min(age, 12) * 0.06;
    const orbitPitch = reducedMotionQuery?.matches ? pitch : pitch + Math.sin(age * 0.55) * 0.05;
    cameraAt([px, py + 0.8, 2], W < H ? 30 : 21, orbitYaw, orbitPitch, W * 0.5, H * 0.69, Math.min(H * 0.8, W * 0.76));
    positionFinishScreens();
  }
  drawCosmicScale();
  const track = ringPoint;
  if (!state.webglTrackActive) {
    if (race.kind === 'orbit' || race.kind === 'duel') drawOrbitGuard();
    drawLaneLamps();
  }
  if (race.kind === 'fork') drawForkSigns();
  if (!state.webglTrackActive && (race.kind === 'highway' || race.kind === 'fork')) {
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
        const atZ = (x, y, d) => (isFork ? forkPoint(x, y, d, branch) : ringPoint(x, y, d));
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
        checkpointRingHalf([center[0] - rad * R[0], center[1] - rad * R[1], center[2] - rad * R[2]], false, [R, U, T], dz);
        checkpointRingHalf([center[0] + rad * R[0], center[1] + rad * R[1], center[2] + rad * R[2]], true, [R, U, T], dz);
      }
    }
  }
  drawGate();
  drawBoostPads();
  drawFields();
  drawScatteredDebris();
  drawMeteors();
  drawTrails();
  if (race.kind === 'orbit' || phase === 'result') drawFinishProjectors();
  const firstShipFace = state.faces.length;
  for (let i = 0; i < bots.length; i++) {
    const b = bots[i];
    const z = b.z - player.z;
    if (b.destroyedAt != null) {
      const t = race.time - b.destroyedAt;
      if (t >= 0 && t < 2.4 && Math.abs(z) < 800) {
        for (const q of b.blast || []) {
          const size = q.size * (1 - t / 2.4);
          box(track(b.x * LANE + q.vx * t, b.y * LEVEL + q.vy * t, z + q.vz * t), 0, 0, size, size * 0.7, 0, size * 0.4, q.c);
        }
      }
      continue;
    }
    if (!state.webglShipsActive && Math.abs(z) < 800) rivalShip(track(b.x * LANE, b.y * LEVEL, z), b.profileIndex ?? (i % 3), b.roll ?? 0, b.tilt ?? 0);
  }
  const finishAge = phase === 'result' && finishFilm ? finishFilm.age : null;
  const swayAmount = finishAge === null ? 1 : clamp(1 - finishAge / 10, 0, 1);
  const underLight = finishAge === null ? 0 : smooth(clamp((finishAge - 9.65) / 0.35, 0, 1));
  if (phase !== 'wreck') {
    const roll = phase === 'race' ? state.shipRoll : 0;
    const tilt = phase === 'race' ? state.shipTilt : 0;
    if (!state.webglShipsActive) ship([px, py, 0], swayAmount, underLight, roll, tilt);
  } else {
    for (const q of particles) {
      const t = elapsed;
      const d = q.drag || 1.2;
      const k = (1 - Math.exp(-d * t)) / d;
      const pos = [px + q.vx * k, py + q.vy * k - 2.4 * t * t, q.vz * k];
      box(pos, 0, 0, q.size, q.size * 0.7, 0, q.size * 0.4, q.c);
    }
  }
  const shipFaces = phase === 'result' ? state.faces.slice(firstShipFace) : null;
  paint();
  drawRivalBlasts();
  if (phase !== 'wreck') {
    drawEngineBloom(px, py);
    drawWireSparks();
    drawHullDamage(px, py);
    drawHullFlash(px, py);
  }
  if (phase === 'race') {
    drawBrakeAndRcsFlares(px, py);
    drawBarrierSparks();
    drawStarDust();
    drawIonWind();
    if (!state.webglShipsActive) drawMachCone(px, py);
    drawRivalMarkers();
    drawSlipstream();
    drawRingShockwaves(px, py);
    drawSpeedLines(speedRatio);
    drawGateTunnel();
    drawBarrierVignette();
    drawRearMirror();
  }
  if (shipFaces) drawFinishForeground(shipFaces);
  if (phase === 'wreck') drawDebrisBlast(px, py);
  if (phase === 'wreck' && elapsed < 0.4) {
    ctx.fillStyle = 'rgba(255,182,113,' + 0.48 * (1 - elapsed / 0.4) + ')';
    ctx.fillRect(0, 0, W, H);
  }
}
