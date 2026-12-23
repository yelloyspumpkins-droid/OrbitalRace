import { TAU, clamp, mix } from '../core/math.js';
import { state, bayPosition } from '../core/state.js';
import { HANGAR_FLOOR, ROOM_HALF, FREIGHT_DEPTH, HANGAR_LIGHTS, WALL_PAINT, getHangarBay } from '../data/constants.js';
import { hullOutlets } from '../data/hullMesh.js';
import { $, baseBaySlots, currentBaseBayId } from '../ui/dom.js';
import { cameraAt, project, clipFace, poly, paint, line, isOccluded } from './engine3d.js';
import { box } from './primitives.js';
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

const monitorQuads = [];
const doorLights = [];
const floorGrates = [];

const hangarFrame = new Image();
let hangarFrameLoaded = false;
function ensureHangarFrame() {
  if (hangarFrameLoaded) return;
  hangarFrameLoaded = true;
  hangarFrame.src = getComputedStyle(document.documentElement)
    .getPropertyValue('--frame-cyan')
    .trim()
    .replace(/^url\(["']?|["']?\)$/g, '');
}
const monitorFeed = document.createElement('canvas');
monitorFeed.width = 240;
monitorFeed.height = 128;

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
      // Subtle ribbed structural panel seams on walls
      panel(roomSurfaces, x + 0.72, 0.1, bayW - 0.88, 5.1, ROOM_HALF - 0.015, '#1e2027');
      panel(pillarSurfaces, x + 0.08, 0, 0.2, ROOM_HEIGHT, ROOM_HALF - 0.01, '#18191d');
      panel(pillarSurfaces, x + 0.3, 0, 0.38, ROOM_HEIGHT, ROOM_HALF - 0.02, '#ad8235');
      panel(pillarSurfaces, x + 0.38, 0, 0.22, ROOM_HEIGHT, ROOM_HALF - 0.03, '#ffdc61');
      // Upper ventilation grates on outer wall bays
      if (side % 2 === 0 && (i === 0 || i === 4 || i === 5)) {
        const vx = x + bayW * 0.32;
        panel(roomSurfaces, vx, 7.1, 1.35, 1.65, ROOM_HALF - 0.04, '#11141c');
        for (let s = 0; s < 6; s++) {
          panel(roomSurfaces, vx + 0.12, 7.25 + s * 0.23, 1.11, 0.1, ROOM_HALF - 0.06, '#2b303c');
        }
      }
      if (side % 2 === 0 && i >= 1 && i <= 3) {
        const doorX = x + 0.95;
        const doorW = bayW - 1.55;
        // Door frame & dark recess
        panel(roomSurfaces, doorX - 0.14, 0, doorW + 0.28, 4.32, ROOM_HALF - 0.05, '#171a22');
        panel(roomSurfaces, doorX, 0, doorW, 4.05, ROOM_HALF - 0.08, '#12141b');
        // Yellow-black caution header strip above shutter
        for (let st = 0; st < 8; st++) {
          panel(
            roomSurfaces,
            doorX + (st * doorW) / 8,
            3.92,
            doorW / 16,
            0.14,
            ROOM_HALF - 0.095,
            '#c89624'
          );
        }
        // Ribbed shutter slats
        for (let k = 0; k < 6; k++) {
          panel(
            roomSurfaces,
            doorX + 0.12,
            0.1 + k * 0.62,
            doorW - 0.24,
            0.50,
            ROOM_HALF - 0.10,
            k % 2 === 0 ? '#32353f' : '#282b34'
          );
        }
        if (side === 2) {
          doorLights.push({
            p0: point([doorX + 0.5, 4.48, ROOM_HALF - 0.08]),
            p1: point([doorX + doorW - 0.5, 4.48, ROOM_HALF - 0.08]),
            isCenter: i === 2,
          });
          if (i === 1 || i === 3) {
            floorGrates.push([
              point([doorX + 0.4, 0.004, ROOM_HALF - 2.3]),
              point([doorX + doorW - 0.4, 0.004, ROOM_HALF - 2.3]),
              point([doorX + doorW - 0.4, 0.004, ROOM_HALF - 0.8]),
              point([doorX + 0.4, 0.004, ROOM_HALF - 0.8]),
            ]);
          }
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
      if (side === 2) {
        // Two hanging holographic monitors below the window pillars
        for (const mx of [-ROOM_HALF + 2 * bayW + 0.48, -ROOM_HALF + 3 * bayW + 0.48]) {
          monitorQuads.push([
            point([mx - 0.72, 4.95, ROOM_HALF - 0.55]),
            point([mx + 0.72, 4.95, ROOM_HALF - 0.55]),
            point([mx + 0.72, 5.75, ROOM_HALF - 0.55]),
            point([mx - 0.72, 5.75, ROOM_HALF - 0.55]),
          ]);
        }
      }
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
  ensureHangarFrame();
  const frameReady = Boolean(hangarFrame.complete && hangarFrame.naturalWidth);
  const key = [lights.core, route, hasSky, Boolean(state.atlasImage), frameReady, canvas.width, canvas.height, W, H, yaw, pitch, zoom].join(',');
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
  // Overhead steel trusses framing the panoramic window corners
  const bayW = (ROOM_HALF * 2) / 6;
  for (const [tx0, tx1] of [
    [-ROOM_HALF + bayW + 0.3, -ROOM_HALF + bayW + 2.5],
    [-ROOM_HALF + 4 * bayW - 0.3, -ROOM_HALF + 4 * bayW - 2.5],
  ]) {
    line([tx0, HANGAR_FLOOR + 9.2, -ROOM_HALF + 0.15], [tx1, HANGAR_FLOOR + 11.1, -ROOM_HALF + 0.15], '#3c4250', 3);
    line([tx0, HANGAR_FLOOR + 10.2, -ROOM_HALF + 0.15], [tx1, HANGAR_FLOOR + 11.1, -ROOM_HALF + 0.15], '#242934', 2);
  }
  const floor = clipFace([
    [-ROOM_HALF, HANGAR_FLOOR, -ROOM_HALF],
    [-ROOM_HALF, HANGAR_FLOOR, ROOM_HALF],
    [ROOM_HALF, HANGAR_FLOOR, ROOM_HALF],
    [ROOM_HALF, HANGAR_FLOOR, -ROOM_HALF],
  ]);
  if (floor.length) {
    ctx.save();
    ctx.beginPath();
    floor.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
    const fGrad = ctx.createRadialGradient(W * 0.5, H * 0.72, 20, W * 0.5, H * 0.68, Math.max(W, H) * 0.78);
    fGrad.addColorStop(0, '#1e232e');
    fGrad.addColorStop(0.55, lights.floor);
    fGrad.addColorStop(1, '#090b10');
    ctx.fillStyle = fGrad;
    ctx.fillRect(0, 0, W, H);
    // Subtle metallic hull texture grain across the hangar floor
    if (state.atlasImage) {
      ctx.globalAlpha = 0.085;
      ctx.drawImage(state.atlasImage, 0, H * 0.34, W, H * 0.66);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
  const gridBound = Math.floor(ROOM_HALF / 2) * 2;
  for (let k = -gridBound; k <= gridBound; k += 2) {
    for (let j = -gridBound; j < gridBound; j += 2) {
      line([k, HANGAR_FLOOR, j], [k, HANGAR_FLOOR, j + 2], '#12161f', 1.4);
      line([j, HANGAR_FLOOR, k], [j + 2, HANGAR_FLOOR, k], '#12161f', 1.4);
      line([k + 0.04, HANGAR_FLOOR, j], [k + 0.04, HANGAR_FLOOR, j + 2], '#2b313e', 0.8);
    }
  }
  // Floor ventilation grates in front of left/right blast doors
  for (const grate of floorGrates) {
    const gp = clipFace(grate);
    if (gp.length >= 3) {
      ctx.save();
      ctx.beginPath();
      gp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = '#0c0f15';
      ctx.fill();
      ctx.strokeStyle = '#333947';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.clip();
      for (let s = 0; s < 6; s++) {
        const y0 = gp[0][1] + ((gp[2][1] - gp[0][1]) * s) / 6;
        ctx.beginPath();
        ctx.moveTo(gp[0][0] - 40, y0);
        ctx.lineTo(gp[1][0] + 40, y0);
        ctx.strokeStyle = '#252a36';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  // Yellow-black hazard stripes along side equipment zones
  for (const side of [-1, 1]) {
    for (let s = 0; s < 7; s++) {
      const z0 = -0.8 - s * 1.45;
      const hx0 = side * (ROOM_HALF - 4.8);
      const hx1 = side * (ROOM_HALF - 4.3);
      const stripe = clipFace([
        [hx0, HANGAR_FLOOR + 0.005, z0],
        [hx1, HANGAR_FLOOR + 0.005, z0],
        [hx1, HANGAR_FLOOR + 0.005, z0 - 0.72],
        [hx0, HANGAR_FLOOR + 0.005, z0 - 0.72],
      ]);
      if (stripe.length >= 3) {
        ctx.save();
        ctx.beginPath();
        stripe.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = 'rgba(222, 170, 38, 0.78)';
        ctx.fill();
        ctx.restore();
      }
    }
  }
  // Soft floor reflections under back-wall LED columns and door headers
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    const px = -ROOM_HALF + bayW * i + 0.49;
    const fp = project([px, HANGAR_FLOOR + 0.01, -ROOM_HALF + 1.6]);
    if (!fp) continue;
    const g = ctx.createRadialGradient(fp[0], fp[1], 2, fp[0], fp[1], 95);
    g.addColorStop(0, lights.core + '38');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(fp[0], fp[1], 95, 36, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  for (const { points, color } of freightSurfaces) poly(points, color);
  // Rolling tool carts & diagnostic computer terminals on left & right hangar floor using 3D box()
  const floorOrigin = [0, HANGAR_FLOOR, 0];
  // Left & right tool carts
  box(floorOrigin, -7.2, -7.6, 1.15, 0.7, 0.12, 0.92, '#3d4452');
  box(floorOrigin, -7.2, -7.6, 1.2, 0.75, 0.92, 1.0, '#5a6375');
  box(floorOrigin, -7.2, -7.22, 0.95, 0.06, 0.45, 0.82, '#992b3b');
  box(floorOrigin, 7.0, -7.2, 1.15, 0.7, 0.12, 0.92, '#3d4452');
  box(floorOrigin, 7.0, -7.2, 1.2, 0.75, 0.92, 1.0, '#5a6375');
  box(floorOrigin, 7.0, -6.82, 0.95, 0.06, 0.45, 0.82, '#2d6c82');
  // Left & right diagnostic terminals with glowing cyan screens
  box(floorOrigin, -10.8, -4.4, 0.95, 0.78, 0, 1.55, '#2b313d');
  box(floorOrigin, -10.8, -3.98, 0.74, 0.08, 0.78, 1.38, '#58e2ff');
  box(floorOrigin, 10.6, -4.4, 0.95, 0.78, 0, 1.55, '#2b313d');
  box(floorOrigin, 10.6, -3.98, 0.74, 0.08, 0.78, 1.38, '#58e2ff');
  paint();
  // Subtle metallic crate grain on freight surfaces
  if (state.atlasImage) {
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.drawImage(state.atlasImage, 0, H * 0.25, W, H * 0.45);
    ctx.restore();
  }
  // Door header light bars (cyan on left/right doors, theme core on center door)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const dl of doorLights) {
    const quad = clipFace([
      [dl.p0[0], dl.p0[1] - 0.07, dl.p0[2]],
      [dl.p1[0], dl.p1[1] - 0.07, dl.p1[2]],
      [dl.p1[0], dl.p1[1] + 0.09, dl.p1[2]],
      [dl.p0[0], dl.p0[1] + 0.09, dl.p0[2]],
    ]);
    if (quad.length < 3) continue;
    const col = dl.isCenter ? lights.core : '#67e8f9';
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    quad.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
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
  // Soft additive LED glow on back-wall pillars & horizontal LED strip
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    const px = -ROOM_HALF + bayW * i + 0.49;
    const a = project([px, HANGAR_FLOOR + 0.1, -ROOM_HALF + 0.05]);
    const b = project([px, HANGAR_FLOOR + 11.3, -ROOM_HALF + 0.05]);
    if (!a || !b) continue;
    ctx.strokeStyle = lights.core + '55';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  ctx.restore();
  // Hanging holographic monitors below panoramic window (in start/finish race-screen style)
  const monitorLines = [
    ['SYS // 04-A', 'ΔV  912.4', 'CORE 98.6%', 'ORB-01 [OK]'],
    ['NAV // 77-X', 'SYNC 100%', 'FLUX 0.42', 'SEC-5 [15]'],
  ];
  const mfCtx = monitorFeed.getContext('2d');
  for (let mi = 0; mi < monitorQuads.length; mi++) {
    const mp = clipFace(monitorQuads[mi]);
    if (mp.length < 3) continue;
    mfCtx.clearRect(0, 0, 240, 128);
    mfCtx.fillStyle = 'rgba(11, 78, 113, 0.72)';
    mfCtx.fillRect(0, 0, 240, 128);
    mfCtx.fillStyle = 'rgba(20, 28, 47, 0.45)';
    mfCtx.fillRect(10, 8, 220, 24);
    const lines = monitorLines[mi % monitorLines.length];
    mfCtx.fillStyle = '#9af5ff';
    mfCtx.shadowColor = '#22cfff';
    mfCtx.shadowBlur = 8;
    mfCtx.font = 'bold 15px monospace';
    mfCtx.fillText(lines[0], 18, 26);
    mfCtx.font = 'bold 17px monospace';
    mfCtx.fillText(lines[1], 18, 56);
    mfCtx.fillText(lines[2], 18, 82);
    mfCtx.font = 'bold 14px monospace';
    mfCtx.fillText(lines[3], 18, 108);
    mfCtx.shadowBlur = 0;
    if (frameReady) {
      const xs = [0, 58, hangarFrame.naturalWidth - 58, hangarFrame.naturalWidth];
      const ys = [0, 50, hangarFrame.naturalHeight - 52, hangarFrame.naturalHeight];
      const dx = [0, 18, 222, 240];
      const dy = [0, 18, 110, 128];
      mfCtx.save();
      mfCtx.globalAlpha = 0.82;
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 3; x++) {
          mfCtx.drawImage(hangarFrame, xs[x], ys[y], xs[x + 1] - xs[x], ys[y + 1] - ys[y], dx[x], dy[y], dx[x + 1] - dx[x], dy[y + 1] - dy[y]);
        }
      }
      mfCtx.restore();
    }
    ctx.save();
    ctx.beginPath();
    mp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
    const x0 = Math.min(...mp.map((p) => p[0]));
    const x1 = Math.max(...mp.map((p) => p[0]));
    const y0 = Math.min(...mp.map((p) => p[1]));
    const y1 = Math.max(...mp.map((p) => p[1]));
    ctx.drawImage(monitorFeed, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    ctx.restore();
  }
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
  const padLights = activeLights();
  const drawDisc = (rad, fill, stroke = null) => {
    const pts = Array.from({ length: 72 }, (_, i) => [rad * Math.cos((i * TAU) / 72), HANGAR_FLOOR, rad * Math.sin((i * TAU) / 72)]);
    const p = clipFace(pts);
    if (p.length < 3) return p;
    ctx.beginPath();
    p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    return p;
  };
  const outerDeck = drawDisc(5.42, '#171b23', '#313846');
  const mainDeck = drawDisc(5.18, '#232833', '#3c4454');
  if (mainDeck.length >= 3 && state.atlasImage) {
    ctx.save();
    ctx.beginPath();
    mainDeck.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
    ctx.globalAlpha = 0.09;
    ctx.drawImage(state.atlasImage, W * 0.16, H * 0.45, W * 0.68, H * 0.45);
    ctx.restore();
  }
  drawDisc(3.55, '#1b2833', '#2d4554');
  drawDisc(2.05, '#202630', '#384150');
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    line([2.05 * Math.cos(a), HANGAR_FLOOR, 2.05 * Math.sin(a)], [5.18 * Math.cos(a), HANGAR_FLOOR, 5.18 * Math.sin(a)], '#141821', 1.4);
  }
  for (const r of [4.72, 4.92, 5.14]) {
    for (let i = 0; i < 96; i++) {
      const a = (i * TAU) / 96;
      const b = ((i + 0.98) * TAU) / 96;
      const seg = Math.floor(i / 12);
      const isGlow = r !== 4.72 && i % 12 < 8;
      const segCol = isGlow ? (seg % 2 === 0 ? padLights.core : '#67e8f9') : '#484c54';
      line([r * Math.cos(a), HANGAR_FLOOR, r * Math.sin(a)], [r * Math.cos(b), HANGAR_FLOOR, r * Math.sin(b)], segCol, isGlow ? 3 : 1);
    }
  }
  // 4 mechanical docking clamps around turntable perimeter
  for (const deg of [42, 138, 222, 318]) {
    const a = (deg * Math.PI) / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa * 0.34;
    const pz = ca * 0.34;
    const r0 = 4.75;
    const r1 = 5.68;
    const topPts = clipFace([
      [r0 * ca - px, HANGAR_FLOOR + 0.14, r0 * sa - pz],
      [r0 * ca + px, HANGAR_FLOOR + 0.14, r0 * sa + pz],
      [r1 * ca + px * 1.15, HANGAR_FLOOR + 0.04, r1 * sa + pz * 1.15],
      [r1 * ca - px * 1.15, HANGAR_FLOOR + 0.04, r1 * sa - pz * 1.15],
    ]);
    if (topPts.length >= 3) {
      ctx.beginPath();
      topPts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = '#333946';
      ctx.fill();
      ctx.strokeStyle = '#566075';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    const led = project([5.18 * ca, HANGAR_FLOOR + 0.12, 5.18 * sa]);
    if (led) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = deg < 180 ? '#67e8f9' : padLights.core;
      ctx.beginPath();
      ctx.arc(led[0], led[1], 3, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
  // Subtle floor mist wisps around turntable rim
  ctx.save();
  for (let i = 0; i < 6; i++) {
    const a = state.clock * 0.12 + (i * TAU) / 6;
    const mp = project([5.05 * Math.cos(a), HANGAR_FLOOR + 0.04, 5.05 * Math.sin(a)]);
    if (!mp) continue;
    const g = ctx.createRadialGradient(mp[0], mp[1], 4, mp[0], mp[1], 72);
    g.addColorStop(0, 'rgba(180,210,235,0.08)');
    g.addColorStop(1, 'rgba(180,210,235,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(mp[0], mp[1], 72, 22, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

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
