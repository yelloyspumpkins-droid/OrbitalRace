import { TAU, clamp, mix } from '../core/math.js';
import { state, bayPosition } from '../core/state.js';
import { HANGAR_FLOOR, ROOM_HALF, FREIGHT_DEPTH, HANGAR_LIGHTS, WALL_PAINT, getHangarBay } from '../data/constants.js';
import { hullOutlets } from '../data/hullMesh.js';
import { $, baseBaySlots, currentBaseBayId } from '../ui/dom.js';
import { cameraAt, project, clipFace, poly, paint, line, isOccluded } from './engine3d.js';
import { laintWallet, equippedShipSkin, getShipIntegrity } from '../game/economy.js';
import { ship, pilot, cover, drawWireSparks } from './models.js';

const roomSurfaces = [];
const pillarSurfaces = [];
const windowQuads = [];
const freightSurfaces = [];
const roomCache = document.createElement('canvas');
const pillarCache = document.createElement('canvas');
let windowPolys = [];
let roomKey = '';

export function buildRoom() {
  if (roomSurfaces.length) return;
  const ROOM_HEIGHT = 11.5;
  for (let side = 0; side < 4; side++) {
    const axes = [[1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, -1], [0, 1, -1, 0]][side];
    const point = ([u, y, d]) => [axes[0] * u + axes[2] * d, HANGAR_FLOOR + y, axes[1] * u + axes[3] * d];
    const surface = (list, verts, color) => list.push({ points: verts.map(point), color });
    const panel = (list, x, y, w, h, d, col) => surface(list, [[x, y, d], [x + w, y, d], [x + w, y + h, d], [x, y + h, d]], col);
    const bayW = (ROOM_HALF * 2) / 6;
    for (let i = 0; i < 6; i++) {
      const x = -ROOM_HALF + bayW * i;
      panel(roomSurfaces, x, 0, bayW, ROOM_HEIGHT, ROOM_HALF, '#27282e');
      panel(pillarSurfaces, x + 0.08, 0, 0.2, ROOM_HEIGHT, ROOM_HALF - 0.01, '#18191d');
      panel(pillarSurfaces, x + 0.3, 0, 0.38, ROOM_HEIGHT, ROOM_HALF - 0.02, '#ad8235');
      panel(pillarSurfaces, x + 0.38, 0, 0.22, ROOM_HEIGHT, ROOM_HALF - 0.03, '#ffdc61');
      if (side % 2 === 0 && i >= 1 && i <= 3) {
        const doorX = x + 0.95;
        const doorW = bayW - 1.55;
        panel(roomSurfaces, doorX, 0, doorW, 4.0, ROOM_HALF - 0.08, '#12141b');
        for (let k = 0; k < 5; k++) {
          panel(roomSurfaces, doorX + 0.16, 0.15 + k * 0.74, doorW - 0.32, 0.62, ROOM_HALF - 0.10, '#38373a');
        }
      }
      panel(pillarSurfaces, x + 0.62, 5.3, bayW - 0.62, 0.085, ROOM_HALF - 0.035, '#bcbcab');
    }
    panel(roomSurfaces, -ROOM_HALF, ROOM_HEIGHT - 0.25, ROOM_HALF * 2, 0.25, ROOM_HALF - 0.05, '#0c0d12');
    if (side % 2 === 0) {
      // Panoramic space window in the upper half above the horizontal LED strip.
      const wx0 = -ROOM_HALF + bayW + 0.1;
      const wx1 = -ROOM_HALF + 4 * bayW - 0.1;
      const wy0 = 5.45;
      const wy1 = ROOM_HEIGHT - 0.35;
      panel(roomSurfaces, wx0 - 0.25, wy0 - 0.18, wx1 - wx0 + 0.5, 0.2, ROOM_HALF - 0.06, '#0c0d12');
      panel(roomSurfaces, wx0 - 0.25, wy1 - 0.04, wx1 - wx0 + 0.5, 0.24, ROOM_HALF - 0.06, '#0c0d12');
      windowQuads.push([[wx0, wy0, ROOM_HALF - 0.04], [wx1, wy0, ROOM_HALF - 0.04], [wx1, wy1, ROOM_HALF - 0.04], [wx0, wy1, ROOM_HALF - 0.04]].map(point));
    }
    const span = side % 2 ? ROOM_HALF - FREIGHT_DEPTH : ROOM_HALF;
    const count = side % 2 ? 15 : 17;
    const cell = (2 * span) / count;
    for (let i = 0; i < count; i++) {
      const pattern = [0, 1, 4, 2, 0, 5, 3, 1, 0, 2, 4, 5, 0, 1, 3, 2, 0];
      const x = -span + i * cell + 0.08;
      const w = cell * (0.63 + 0.11 * ((i + side) % 4));
      const levels = pattern[(i + side * 3) % pattern.length];
      if (side % 2 === 0 && x < -ROOM_HALF + 4 * bayW + 0.2 && x + w > -ROOM_HALF + bayW - 0.2) continue;
      let bottom = 0;
      for (let k = 0; k < levels; k++) {
        const h = 0.67 + 0.36 * ((i + 2 * k + side) % 5);
        const d = FREIGHT_DEPTH - 0.21 * k - 0.29 * ((i + side) % 4);
        const front = ROOM_HALF - d;
        const top = bottom + h;
        const base = ['#333039', '#39363b', '#302f36', '#3a373c'][(i + k + side) % 4];
        panel(freightSurfaces, x, bottom, w, h, front, base);
        surface(freightSurfaces, [[x, top, front], [x + w, top, front], [x + w, top, ROOM_HALF], [x, top, ROOM_HALF]], '#49454a');
        for (const end of [x, x + w]) {
          surface(freightSurfaces, [[end, bottom, front], [end, bottom, ROOM_HALF], [end, top, ROOM_HALF], [end, top, front]], '#24242a');
        }
        panel(freightSurfaces, x, bottom, 0.055, h, front - 0.012, '#1b1b21');
        panel(freightSurfaces, x, bottom, w, 0.055, front - 0.014, '#212027');
        for (const off of [0.16, 0.81]) panel(freightSurfaces, x + off * w, bottom, 0.055, h, front - 0.018, '#4b474b');
        if ((i + k) % 4 === 0) panel(freightSurfaces, x + 0.35 * w, bottom + h * 0.65, 0.33, 0.14, front - 0.02, '#706756');
        bottom = top;
      }
    }
  }
}

function blendHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(mix((pa >> 16) & 255, (pb >> 16) & 255, t));
  const g = Math.round(mix((pa >> 8) & 255, (pb >> 8) & 255, t));
  const bl = Math.round(mix(pa & 255, pb & 255, t));
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

export function activeLights() {
  const base = HANGAR_LIGHTS[$('route').value] || HANGAR_LIGHTS.orbit;
  const bay = getHangarBay(currentBaseBayId() || laintWallet.activeBay);
  const accent = bay?.accent;
  if (!accent) return base;
  return {
    ...base,
    edge: blendHex(base.edge, accent, 0.35),
    core: blendHex(base.core, accent, 0.45),
    strip: blendHex(base.strip, accent, 0.4),
  };
}

function drawPanoramicSpace(ctx, route, polyPts) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of polyPts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const ww = Math.max(1, maxX - minX);
  const wh = Math.max(1, maxY - minY);
  ctx.save();
  ctx.beginPath();
  polyPts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();
  const skyTex = route === 'orbit' ? state.sky : route === 'duel' && state.duelSky ? state.duelSky : state.starSky;
  if (skyTex) {
    const sh = skyTex.height;
    const sliceH = Math.round(sh / 2.4);
    const sy = Math.round((sh - sliceH) * 0.42);
    ctx.drawImage(skyTex, 0, sy, skyTex.width, sliceH, minX, minY, ww, wh);
  } else {
    ctx.fillStyle = route === 'duel' ? '#240f04' : route === 'star' ? '#041a24' : '#120824';
    ctx.fillRect(minX, minY, ww, wh);
  }
  if (route === 'orbit') {
    if (state.planetSprite) {
      const pSize = Math.min(ww * 0.34, wh * 0.78);
      ctx.drawImage(state.planetSprite, minX + ww * 0.02, minY - wh * 0.14, pSize, pSize);
    }
    if (state.secondaryPlanetSprite) {
      ctx.save();
      ctx.globalAlpha = 0.62;
      const sSize = Math.min(ww * 0.13, wh * 0.28);
      ctx.drawImage(state.secondaryPlanetSprite, minX + ww * 0.77, minY + wh * 0.16, sSize, sSize);
      ctx.restore();
    }
  }
  // Subtle glass reflection & starlight sheen across the panoramic window.
  const sheen = ctx.createLinearGradient(minX, minY, minX, maxY);
  sheen.addColorStop(0, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(0.5, 'rgba(180,220,255,0.02)');
  sheen.addColorStop(1, 'rgba(4,6,12,0.22)');
  ctx.fillStyle = sheen;
  ctx.fillRect(minX, minY, ww, wh);
  ctx.restore();
}

const FLYBY_PRESETS = [
  { hull: '#94e2ff', accent: '#38bdf8', glow: '#7dd3fc', x0: -0.12, y0: 0.62, x1: 1.14, y1: 0.34, scale: 1.0, tilt: -0.12 },
  { hull: '#648ed6', accent: '#93c5fd', glow: '#60a5fa', x0: 1.14, y0: 0.28, x1: -0.14, y1: 0.56, scale: 1.18, tilt: 0.16 },
  { hull: '#65bb94', accent: '#a7f3d0', glow: '#34d399', x0: -0.12, y0: 0.78, x1: 1.12, y1: 0.18, scale: 0.86, tilt: -0.24 },
  { hull: '#ceb166', accent: '#fde68a', glow: '#fbbf24', x0: 1.14, y0: 0.16, x1: -0.14, y1: 0.72, scale: 1.08, tilt: 0.22 },
];

function drawWindowFlybyShips(ctx, clock) {
  if (!windowPolys.length) return;
  const period = 4.8;
  const activeDur = 2.2;
  const phase = clock % period;
  if (phase >= activeDur) return;
  const t = phase / activeDur;
  const preset = FLYBY_PRESETS[Math.floor(clock / period) % FLYBY_PRESETS.length];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const polyPts of windowPolys) {
    for (const [x, y] of polyPts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const ww = Math.max(1, maxX - minX);
  const wh = Math.max(1, maxY - minY);
  const px = minX + mix(preset.x0, preset.x1, t) * ww;
  const py = minY + mix(preset.y0, preset.y1, t) * wh;
  const dx = (preset.x1 - preset.x0) * ww;
  const dy = (preset.y1 - preset.y0) * wh;
  const angle = Math.atan2(dy, dx);
  const s = Math.max(11, Math.min(ww * 0.042, wh * 0.19)) * preset.scale;

  ctx.save();
  ctx.beginPath();
  for (const polyPts of windowPolys) {
    polyPts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }
  ctx.clip();
  ctx.translate(px, py);
  ctx.rotate(angle);
  ctx.transform(1, 0, preset.tilt, 0.88, 0, 0);

  // Engine contrail
  const trail = ctx.createLinearGradient(-s * 5.4, 0, -s * 0.8, 0);
  trail.addColorStop(0, 'rgba(0,0,0,0)');
  trail.addColorStop(1, preset.glow);
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = trail;
  ctx.beginPath();
  ctx.moveTo(-s * 0.85, -s * 0.14);
  ctx.lineTo(-s * 5.4, -s * 0.02);
  ctx.lineTo(-s * 5.4, s * 0.02);
  ctx.lineTo(-s * 0.85, s * 0.14);
  ctx.closePath();
  ctx.fill();

  // Thruster core
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(-s * 0.92, 0, s * 0.24, s * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wings & hull silhouette
  ctx.globalAlpha = 0.94;
  ctx.fillStyle = preset.hull;
  ctx.beginPath();
  ctx.moveTo(s * 1.35, 0);
  ctx.lineTo(s * 0.15, -s * 0.28);
  ctx.lineTo(-s * 0.72, -s * 0.68);
  ctx.lineTo(-s * 0.95, -s * 0.22);
  ctx.lineTo(-s * 0.95, s * 0.22);
  ctx.lineTo(-s * 0.72, s * 0.68);
  ctx.lineTo(s * 0.15, s * 0.28);
  ctx.closePath();
  ctx.fill();

  // Dorsal canopy / accent stripe
  ctx.fillStyle = preset.accent;
  ctx.beginPath();
  ctx.moveTo(s * 0.92, 0);
  ctx.lineTo(-s * 0.25, -s * 0.15);
  ctx.lineTo(-s * 0.78, 0);
  ctx.lineTo(-s * 0.25, s * 0.15);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

export function drawHangar() {
  const lights = activeLights();
  const route = $('route').value || 'orbit';
  const { canvas, ctx, W, H, yaw, pitch, zoom } = state;
  const hasSky = Boolean(route === 'orbit' ? state.sky : route === 'duel' ? state.duelSky : state.starSky);
  const key = [lights.core, route, hasSky, canvas.width, canvas.height, W, H, yaw, pitch, zoom].join(',');
  if (roomKey === key) {
    ctx.drawImage(roomCache, 0, 0, W, H);
    drawWindowFlybyShips(ctx, state.clock);
    ctx.drawImage(pillarCache, 0, 0, W, H);
    return;
  }
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = lights.dark;
  ctx.fillRect(0, 0, W, H);
  const paintMap = {
    ...WALL_PAINT,
    '#27282e': lights.wall,
    '#ad8235': lights.edge,
    '#ffdc61': lights.core,
    '#bcbcab': lights.strip,
  };
  for (const { points, color } of roomSurfaces) poly(points, paintMap[color] || color);
  paint();
  windowPolys = [];
  for (const quad of windowQuads) {
    const projected = clipFace(quad);
    if (projected.length >= 3) {
      windowPolys.push(projected);
      drawPanoramicSpace(ctx, route, projected);
    }
  }
  const floor = clipFace([
    [-ROOM_HALF, HANGAR_FLOOR, -ROOM_HALF],
    [-ROOM_HALF, HANGAR_FLOOR, ROOM_HALF],
    [ROOM_HALF, HANGAR_FLOOR, ROOM_HALF],
    [ROOM_HALF, HANGAR_FLOOR, -ROOM_HALF],
  ]);
  if (floor.length) {
    ctx.beginPath();
    floor.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = lights.floor;
    ctx.fill();
  }
  const gridBound = Math.floor(ROOM_HALF / 2) * 2;
  for (let k = -gridBound; k <= gridBound; k += 2) {
    for (let j = -gridBound; j < gridBound; j += 2) {
      line([k, HANGAR_FLOOR, j], [k, HANGAR_FLOOR, j + 2], '#23242b');
      line([j, HANGAR_FLOOR, k], [j + 2, HANGAR_FLOOR, k], '#23242b');
    }
  }
  for (const { points, color } of freightSurfaces) poly(points, color);
  paint();
  if (roomCache.width !== canvas.width || roomCache.height !== canvas.height) {
    roomCache.width = canvas.width;
    roomCache.height = canvas.height;
  } else {
    roomCache.getContext('2d').clearRect(0, 0, roomCache.width, roomCache.height);
  }
  roomCache.getContext('2d').drawImage(canvas, 0, 0);

  if (pillarCache.width !== canvas.width || pillarCache.height !== canvas.height) {
    pillarCache.width = canvas.width;
    pillarCache.height = canvas.height;
  } else {
    pillarCache.getContext('2d').clearRect(0, 0, pillarCache.width, pillarCache.height);
  }
  ctx.clearRect(0, 0, W, H);
  for (const { points, color } of pillarSurfaces) poly(points, paintMap[color] || color);
  paint();
  pillarCache.getContext('2d').drawImage(canvas, 0, 0);

  ctx.drawImage(roomCache, 0, 0, W, H);
  drawWindowFlybyShips(ctx, state.clock);
  ctx.drawImage(pillarCache, 0, 0, W, H);
  roomKey = key;
}

export function pickCrew(x, y) {
  let best = 0;
  let tab = null;
  for (const f of state.pickMeshes) {
    const a = f.p[0];
    for (let j = 1; j < f.p.length - 1; j++) {
      const b = f.p[j];
      const c = f.p[j + 1];
      const bx = b[0] - a[0];
      const by = b[1] - a[1];
      const cx = c[0] - a[0];
      const cy = c[1] - a[1];
      const det = bx * cy - by * cx;
      if (Math.abs(det) < 1e-8) continue;
      const u = ((x - a[0]) * cy - (y - a[1]) * cx) / det;
      const v = (bx * (y - a[1]) - by * (x - a[0])) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
      if (z > best) {
        best = z;
        tab = f.tab;
      }
    }
  }
  return tab;
}

export function showroom() {
  const { W, H, yaw, pitch, zoom, ctx } = state;
  state.pickMeshes = [];
  cameraAt([-0.8, 0.5, 0], (W / H < 0.85 ? 12.8 : 10.7) * zoom, yaw, pitch, W * 0.5, H * 0.5, Math.min(H * 1.03, W * 1.27));
  drawHangar();
  const disc = Array.from({ length: 96 }, (_, i) => [5.2 * Math.cos((i * TAU) / 96), HANGAR_FLOOR, 5.2 * Math.sin((i * TAU) / 96)]);
  const deck = clipFace(disc);
  ctx.beginPath();
  deck.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = '#24272d';
  ctx.fill();
  for (const r of [4.72, 4.90, 5.15]) {
    for (let i = 0; i < 96; i++) {
      const a = (i * TAU) / 96;
      const b = ((i + 0.98) * TAU) / 96;
      line(
        [r * Math.cos(a), HANGAR_FLOOR, r * Math.sin(a)],
        [r * Math.cos(b), HANGAR_FLOOR, r * Math.sin(b)],
        r === 4.90 && i % 24 < 8 ? activeLights().core : '#484c54',
        r === 4.90 ? 3 : 1
      );
    }
  }

  const position = bayPosition();
  const slots = baseBaySlots();
  const slotCount = slots.length;
  const labels = [];
  let crewSplit = 0;
  let crewVisible = false;
  {
    // Exchange models beyond the side edge so no neighbouring bay peeks into view.
    const nearest = Math.round(position);
    const slot = ((nearest % slotCount) + slotCount) % slotCount;
    const slotBayId = slots[slot];
    const angle = (nearest - position) * 1.28;
    const cameraDistance = Math.hypot(state.camera.p[0], state.camera.p[2]);
    const radius = Math.max(cameraDistance + 6, ((Math.max(state.fx, W - state.fx) * (cameraDistance + 7)) / state.focal + 6) / Math.sin(0.64));
    const lateral = radius * Math.sin(angle);
    const back = -radius * (1 - Math.cos(angle));
    state.displayOffset = [lateral * Math.cos(yaw) - back * Math.sin(yaw), 0, lateral * Math.sin(yaw) + back * Math.cos(yaw)];
    if (slotBayId) {
      // Soft contact shadow and subtle under-glow on the turntable beneath the ship and pilot.
      const pilotX = W / H < 0.85 ? -2.75 : -3.05;
      for (const [sx, sz, rx, rz, alpha] of [
        [0, 0.15, 2.75, 3.65, 0.44],
        [pilotX, 0.25, 0.82, 0.78, 0.36],
      ]) {
        const shadowPts = Array.from({ length: 28 }, (_, i) => [
          sx + rx * Math.cos((i * TAU) / 28),
          HANGAR_FLOOR + 0.005,
          sz + rz * Math.sin((i * TAU) / 28),
        ]);
        const proj = clipFace(shadowPts);
        if (proj.length >= 3) {
          ctx.save();
          ctx.beginPath();
          proj.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.closePath();
          ctx.fillStyle = 'rgba(4,5,10,' + alpha + ')';
          ctx.fill();
          ctx.restore();
        }
      }
      const skinGlow = equippedShipSkin().trailGlow || '84,228,255';
      const padPulse = 0.78 + 0.22 * Math.sin(state.clock * 2.1);
      for (const [rx, rz, alpha] of [
        [2.35, 3.15, 0.14],
        [1.45, 2.05, 0.22],
      ]) {
        const glowPts = Array.from({ length: 28 }, (_, i) => [
          rx * Math.cos((i * TAU) / 28),
          HANGAR_FLOOR + 0.008,
          0.15 + rz * Math.sin((i * TAU) / 28),
        ]);
        const gProj = clipFace(glowPts);
        if (gProj.length >= 3) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.beginPath();
          gProj.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.closePath();
          ctx.fillStyle = `rgba(${skinGlow},${(alpha * padPulse).toFixed(3)})`;
          ctx.fill();
          ctx.restore();
        }
      }
      const hoverY = Math.sin(state.clock * 1.9) * 0.04;
      const origin = [0, HANGAR_FLOOR + 0.42 * 1.28 + hoverY, 0];
      state.modelTransform = { origin, scale: 1.28 };
      ship(origin, 1, 0, 0, 0, slotBayId);
      crewSplit = state.faces.length;
      state.modelTransform = null;
      pilot([pilotX, HANGAR_FLOOR, 0.25]);
      const pilotMeshIdx = state.meshes.length - 1;
      crewVisible = true;
      state.pickMeshes = state.faces.map((f, i) => ({ p: f.p, tab: i < crewSplit ? 'ship' : 'pilot' }));
      const px0 = pilotX - 0.95;
      const px1 = pilotX + 0.95;
      const py0 = HANGAR_FLOOR;
      const py1 = HANGAR_FLOOR + 3.5;
      const pz0 = 0.25 - 0.95;
      const pz1 = 0.25 + 0.95;
      for (const quad of [
        [[px0, py0, pz0], [px1, py0, pz0], [px1, py1, pz0], [px0, py1, pz0]],
        [[px1, py0, pz1], [px0, py0, pz1], [px0, py1, pz1], [px1, py1, pz1]],
        [[px0, py0, pz1], [px0, py0, pz0], [px0, py1, pz0], [px0, py1, pz1]],
        [[px1, py0, pz0], [px1, py0, pz1], [px1, py1, pz1], [px1, py1, pz0]],
        [[px0, py1, pz0], [px1, py1, pz0], [px1, py1, pz1], [px0, py1, pz1]],
      ]) {
        const p = clipFace(quad);
        if (p.length >= 3) state.pickMeshes.push({ p, tab: 'pilot' });
      }
      if (state.meshes[pilotMeshIdx]) state.meshes[pilotMeshIdx].glow = state.hoverGlow.pilot;
    } else {
      const height = cover((slot % 2) + 1);
      labels.push(project([state.displayOffset[0], HANGAR_FLOOR + height + 0.47, state.displayOffset[2]]));
    }
  }
  const hovering =
    crewVisible && currentBaseBayId() && state.hoverPoint && !state.fingers.size && !$('panel').open
      ? pickCrew(state.hoverPoint.x, state.hoverPoint.y)
      : null;
  const targetShip = hovering === 'ship' ? 0.19 : 0;
  const targetPilot = hovering === 'pilot' ? 0.19 : 0;
  state.hoverGlow.ship = mix(state.hoverGlow.ship, targetShip, 0.23);
  state.hoverGlow.pilot = mix(state.hoverGlow.pilot, targetPilot, 0.23);
  state.canvas.style.cursor = hovering ? 'pointer' : '';
  if (crewVisible) {
    for (let i = 0; i < state.faces.length; i++) {
      state.faces[i].glow = i < crewSplit ? state.hoverGlow.ship : state.hoverGlow.pilot;
    }
    if (state.meshes.length) state.meshes[state.meshes.length - 1].glow = state.hoverGlow.pilot;
  }
  state.displayOffset = [0, 0, 0];
  paint();
  if (crewVisible) drawWireSparks();
  // Ambient floating hangar dust motes / sparks and upgrade-reactive thruster glow.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const lights = activeLights();
  const upSum = (laintWallet.upgrades.engine || 0) + (laintWallet.upgrades.booster || 0) + (laintWallet.upgrades.thrusters || 0);
  if (crewVisible) {
    const skin = equippedShipSkin();
    const coreCol = skin.trailCore || '134,255,240';
    const glowCol = skin.trailGlow || '34,235,213';
    const pulse = 0.82 + 0.18 * Math.sin(state.clock * 4.5);
    const hoverY = Math.sin(state.clock * 1.9) * 0.04;
    for (const out of hullOutlets) {
      const p = project([out[0] * 1.28, HANGAR_FLOOR + 0.42 * 1.28 + hoverY + out[1] * 1.28, out[2] * 1.28]);
      if (!p || isOccluded(p[0], p[1], p[2], 0.18)) continue;
      const rad = clamp((16 + upSum * 2.8) * pulse, 10, 48);
      const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], rad);
      g.addColorStop(0, `rgba(255,255,255,${(0.28 + upSum * 0.025).toFixed(3)})`);
      g.addColorStop(0.35, `rgba(${coreCol},${(0.22 + upSum * 0.025).toFixed(3)})`);
      g.addColorStop(0.75, `rgba(${glowCol},0.08)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p[0], p[1], rad, 0, TAU);
      ctx.fill();
    }
    const integrity = getShipIntegrity(currentBaseBayId());
    if (integrity < 80) {
      const dmg = clamp((80 - integrity) / 70, 0.2, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 4; i++) {
        const age = (state.clock * 0.75 + i * 0.25) % 1;
        const p = project([
          (i % 2 === 0 ? -0.5 : 0.45) + Math.sin(state.clock * 2.2 + i) * 0.12,
          HANGAR_FLOOR + 0.55 + hoverY + age * 1.4,
          (i < 2 ? 0.6 : -0.8),
        ]);
        if (!p) continue;
        ctx.fillStyle = `rgba(90,94,102,${((1 - age) * 0.32 * dmg).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 4 + age * 14 * dmg, 0, TAU);
        ctx.fill();
      }
      if (Math.sin(state.clock * 17) > 0.72) {
        const sp = project([0.4 * Math.sin(state.clock * 3), HANGAR_FLOOR + 0.62 + hoverY, -0.5]);
        if (sp) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = 'rgba(255,180,74,0.85)';
          ctx.beginPath();
          ctx.arc(sp[0], sp[1], 3.5 + dmg * 3, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }
  const moteCount = W < 700 ? 14 : 24;
  for (let i = 0; i < moteCount; i++) {
    const px = ((Math.sin(i * 43.17 + state.clock * 0.14) * 0.5 + 0.5) * W);
    const py = ((1 - ((state.clock * (0.022 + (i % 5) * 0.008) + i * 0.19) % 1)) * H);
    const a = (0.16 + 0.24 * Math.sin(state.clock * 2.1 + i * 1.7)).toFixed(3);
    const sz = 1.2 + (i % 3) * 0.8;
    ctx.fillStyle = i % 3 === 0 ? lights.strip : lights.core;
    ctx.globalAlpha = Number(a);
    ctx.beginPath();
    ctx.arc(px, py, sz, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  ctx.save();
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff0f3';
  ctx.shadowColor = '#ff174e';
  ctx.shadowBlur = 10;
  for (const p of labels) if (p) ctx.fillText('скоро', p[0], p[1]);
  ctx.restore();
}
