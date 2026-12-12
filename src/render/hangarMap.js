import { TAU, clamp, mix } from '../core/math.js';
import { state } from '../core/state.js';
import { HANGAR_SECTORS, HANGAR_BAYS, getHangarBay } from '../data/constants.js';
import { laintWallet, isHangarBayUnlocked, equippedShipSkin } from '../game/economy.js';
import { cameraAt, paint } from './engine3d.js';
import { activeLights } from './hangar.js';
import { ship } from './models.js';

const CELL_W = 118;
const CELL_H = 136;
const PACK_W = CELL_W * 5;
const PACK_H = CELL_H * 5;
const AISLE_X = 164;
const AISLE_Y = 184;
const GRID_STEP = 28;
const FLOOR_HALF_X = PACK_W + AISLE_X * 0.5 + 180;
const FLOOR_HALF_Y = PACK_H + AISLE_Y * 0.5 + 180;

const spriteCache = new Map();

export function sectorOrigin(sector) {
  const ox = sector.gridX === 0 ? -AISLE_X * 0.5 - PACK_W : AISLE_X * 0.5;
  const oy = sector.gridY === 0 ? -AISLE_Y * 0.5 - PACK_H : AISLE_Y * 0.5;
  return [ox, oy];
}

const SECTOR_BOUNDS = HANGAR_SECTORS.map((s) => {
  const [ox, oy] = sectorOrigin(s);
  return { x0: ox - 18, y0: oy - 18, x1: ox + PACK_W + 18, y1: oy + PACK_H + 18 };
});

function buildHangarCrates() {
  let seed = 1847291;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const crates = [];
  const overlapsSector = (cx, cy, r) =>
    SECTOR_BOUNDS.some((b) => cx + r > b.x0 && cx - r < b.x1 && cy + r > b.y0 && cy - r < b.y1);
  const overlapsCrate = (cx, cy, r) =>
    crates.some((c) => Math.hypot(cx - c.x, cy - c.y) < r + c.r + 6);

  const tryAdd = (cx, cy, w, h, rot) => {
    const r = Math.hypot(w, h) * 0.5;
    if (Math.abs(cx) + r > FLOOR_HALF_X - 24 || Math.abs(cy) + r > FLOOR_HALF_Y - 24) return;
    if (overlapsSector(cx, cy, r) || overlapsCrate(cx, cy, r)) return;
    crates.push({
      x: cx,
      y: cy,
      w,
      h,
      r,
      rot,
      shade: Math.floor(rnd() * 3),
      hasStripe: rnd() < 0.55,
    });
  };

  // Scatter crates in the vertical & horizontal aisles between sectors
  for (let i = 0; i < 65; i++) {
    const verticalAisle = i < 35;
    const cx = verticalAisle
      ? (rnd() * 2 - 1) * (AISLE_X * 0.5 - 24)
      : (rnd() * 2 - 1) * (PACK_W + AISLE_X * 0.5 - 30);
    const cy = verticalAisle
      ? (rnd() * 2 - 1) * (PACK_H + AISLE_Y * 0.5 - 30)
      : (rnd() * 2 - 1) * (AISLE_Y * 0.5 - 26);
    const w = 22 + rnd() * 28;
    const h = 18 + rnd() * 24;
    const rot = (rnd() - 0.5) * 0.34;
    tryAdd(cx, cy, w, h, rot);
  }

  // Scatter additional crates along the outer floor perimeter
  for (let i = 0; i < 55; i++) {
    const side = i % 4;
    const cx =
      side === 0
        ? -FLOOR_HALF_X + 36 + rnd() * 110
        : side === 1
          ? FLOOR_HALF_X - 36 - rnd() * 110
          : (rnd() * 2 - 1) * (FLOOR_HALF_X - 50);
    const cy =
      side === 2
        ? -FLOOR_HALF_Y + 36 + rnd() * 110
        : side === 3
          ? FLOOR_HALF_Y - 36 - rnd() * 110
          : (rnd() * 2 - 1) * (FLOOR_HALF_Y - 50);
    const w = 24 + rnd() * 32;
    const h = 20 + rnd() * 28;
    const rot = (rnd() - 0.5) * 0.28;
    tryAdd(cx, cy, w, h, rot);
  }
  return crates;
}

const HANGAR_CRATES = buildHangarCrates();

export function bayWorldPos(bayOrId) {
  const bay = typeof bayOrId === 'string' ? getHangarBay(bayOrId) : bayOrId;
  const sector = HANGAR_SECTORS[bay.sectorIndex] || HANGAR_SECTORS[0];
  const [ox, oy] = sectorOrigin(sector);
  return [ox + (bay.col + 0.5) * CELL_W, oy + (bay.row + 0.5) * CELL_H];
}

function brightenHex(hex, boost) {
  if (!hex || hex[0] !== '#' || hex.length !== 7) return '#222631';
  const v = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((v >> 16) & 255) * boost + 18), 0, 255);
  const g = clamp(Math.round(((v >> 8) & 255) * boost + 18), 0, 255);
  const b = clamp(Math.round((v & 255) * boost + 22), 0, 255);
  return `rgb(${r},${g},${b})`;
}

function getTopDownShipSprite(bayId) {
  const skin = equippedShipSkin();
  const atlasReady = Boolean(state.atlasPixels);
  const rivalReady = Boolean(state.rivalAtlasPixels?.[0]);
  const key =
    bayId === 'alpha-1'
      ? `alpha-1:${skin.id}:${atlasReady ? 1 : 0}:${rivalReady ? 1 : 0}`
      : `placeholder:${bayId}`;
  if (spriteCache.has(key)) return spriteCache.get(key);

  const size = 220;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;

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
    state.displayOffset,
    state.modelTransform,
  ];
  try {
    const g = off.getContext('2d');
    g.clearRect(0, 0, size, size);
    state.ctx = g;
    state.W = size;
    state.H = size;
    state.faces = [];
    state.glints = [];
    state.displayOffset = [0, 0, 0];
    state.modelTransform = null;
    cameraAt([0, 0, 0], 8.6, 0, Math.PI * 0.5, size * 0.5, size * 0.52, size * 1.22);
    ship([0, 0, 0], 0, 0.35, 0, 0, bayId);
    paint();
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
      state.displayOffset,
      state.modelTransform,
    ] = saved;
  }

  spriteCache.set(key, off);
  return off;
}

function traceDarkSilhouette(ctx, cx, cy, bay) {
  const variant = bay.num % 3;
  const sx = variant === 0 ? 1.06 : variant === 1 ? 0.92 : 1.0;
  const sy = variant === 1 ? 1.06 : 0.98;
  const pts = bay.isStarter
    ? [
        [0, -43],
        [9, -25],
        [18, -4],
        [27, 24],
        [23, 38],
        [-23, 38],
        [-27, 24],
        [-18, -4],
        [-9, -25],
      ]
    : [
        [0, -42 * sy],
        [8 * sx, -27 * sy],
        [17 * sx, -8],
        [26 * sx, 16],
        [23 * sx, 35],
        [11 * sx, 38],
        [-11 * sx, 38],
        [-23 * sx, 35],
        [-26 * sx, 16],
        [-17 * sx, -8],
        [-8 * sx, -27 * sy],
      ];
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(cx + px, cy + py);
    else ctx.lineTo(cx + px, cy + py);
  });
  ctx.closePath();
}

export function clampHangarCamera(view = state.hangarView) {
  if (!view) return;
  const w = view.lastW || view.surface?.clientWidth || 960;
  const h = view.lastH || view.surface?.clientHeight || 600;
  const minZoom = Math.min(1.65, Math.max(w / (FLOOR_HALF_X * 2), h / (FLOOR_HALF_Y * 2)));
  view.minZoom = minZoom;
  view.targetZoom = clamp(view.targetZoom, minZoom, 1.65);
  view.zoom = clamp(view.zoom, minZoom, 1.65);
  const maxTx = Math.max(0, FLOOR_HALF_X - w / (2 * view.targetZoom));
  const maxTy = Math.max(0, FLOOR_HALF_Y - h / (2 * view.targetZoom));
  view.targetX = clamp(view.targetX, -maxTx, maxTx);
  view.targetY = clamp(view.targetY, -maxTy, maxTy);
  const maxCx = Math.max(0, FLOOR_HALF_X - w / (2 * view.zoom));
  const maxCy = Math.max(0, FLOOR_HALF_Y - h / (2 * view.zoom));
  view.camX = clamp(view.camX, -maxCx, maxCx);
  view.camY = clamp(view.camY, -maxCy, maxCy);
}

export function focusHangarBay(bayId, zoom = 1.02, instant = false) {
  const view = state.hangarView;
  if (!view) return;
  const [wx, wy] = bayWorldPos(bayId);
  view.targetX = wx;
  view.targetY = wy;
  view.targetZoom = zoom;
  view.activeSectorTab = getHangarBay(bayId).sectorId;
  if (instant) {
    view.camX = wx;
    view.camY = wy;
    view.zoom = zoom;
  }
  clampHangarCamera(view);
}

export function focusHangarSector(sectorId, instant = false) {
  const view = state.hangarView;
  if (!view) return;
  const sector = HANGAR_SECTORS.find((s) => s.id === sectorId) || HANGAR_SECTORS[0];
  const [ox, oy] = sectorOrigin(sector);
  const cx = ox + PACK_W * 0.5;
  const cy = oy + PACK_H * 0.5;
  const minSide = Math.min(view.lastW || 900, view.lastH || 620);
  const z = clamp(minSide / 820, 0.62, 1.08);
  view.targetX = cx;
  view.targetY = cy;
  view.targetZoom = z;
  view.activeSectorTab = sector.id;
  if (instant) {
    view.camX = cx;
    view.camY = cy;
    view.zoom = z;
  }
  clampHangarCamera(view);
}

export function pickHangarBayAtClient(clientX, clientY) {
  const view = state.hangarView;
  if (!view || !view.surface) return null;
  const rect = view.surface.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const wx = view.camX + (sx - rect.width * 0.5) / view.zoom;
  const wy = view.camY + (sy - rect.height * 0.5) / view.zoom;
  for (const bay of HANGAR_BAYS) {
    const [bx, by] = bayWorldPos(bay);
    if (Math.abs(wx - bx) <= CELL_W * 0.46 && Math.abs(wy - by) <= CELL_H * 0.46) {
      return bay;
    }
  }
  return null;
}

export function drawHangarMap() {
  const view = state.hangarView;
  if (!view || !view.surface || !view.surface.isConnected) {
    state.hangarView = null;
    return;
  }
  const surface = view.surface;
  const w = surface.clientWidth;
  const h = surface.clientHeight;
  if (!w || !h) return;
  view.lastW = w;
  view.lastH = h;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (surface.width !== bw || surface.height !== bh) {
    surface.width = bw;
    surface.height = bh;
  }

  view.camX = mix(view.camX, view.targetX, 0.18);
  view.camY = mix(view.camY, view.targetY, 0.18);
  view.zoom = mix(view.zoom, view.targetZoom, 0.18);
  clampHangarCamera(view);

  const ctx = surface.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const lights = activeLights();
  // 1. Deep darkness across the vast hangar floor
  ctx.fillStyle = '#040508';
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(view.zoom, view.zoom);
  ctx.translate(-view.camX, -view.camY);

  // Subtle dark base-floor fill & dim square tile grid (matching Base floor geometry in darkness)
  ctx.fillStyle = '#07090e';
  ctx.fillRect(-FLOOR_HALF_X, -FLOOR_HALF_Y, FLOOR_HALF_X * 2, FLOOR_HALF_Y * 2);

  ctx.strokeStyle = 'rgba(38, 43, 54, 0.34)';
  ctx.lineWidth = 1 / Math.max(0.45, view.zoom);
  ctx.beginPath();
  for (let gx = -FLOOR_HALF_X; gx <= FLOOR_HALF_X; gx += GRID_STEP) {
    ctx.moveTo(gx, -FLOOR_HALF_Y);
    ctx.lineTo(gx, FLOOR_HALF_Y);
  }
  for (let gy = -FLOOR_HALF_Y; gy <= FLOOR_HALF_Y; gy += GRID_STEP) {
    ctx.moveTo(-FLOOR_HALF_X, gy);
    ctx.lineTo(FLOOR_HALF_X, gy);
  }
  ctx.stroke();

  // Sector 5x5 pack boundaries & stenciled floor headers
  for (const sector of HANGAR_SECTORS) {
    const [ox, oy] = sectorOrigin(sector);
    ctx.strokeStyle = 'rgba(120, 134, 160, 0.15)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox - 10, oy - 10, PACK_W + 20, PACK_H + 20);

    ctx.fillStyle = 'rgba(180, 194, 218, 0.24)';
    ctx.font = '900 18px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`СЕКТОР ${sector.short}  ·  5×5  [01–25]`, ox - 4, oy - 22);
  }

  // Scattered freight crate rectangles between sectors and along hangar floor margins
  const crateFills = ['#0d1017', '#11141d', '#0b0e14'];
  for (const c of HANGAR_CRATES) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.fillStyle = crateFills[c.shade];
    ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.20)';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h);
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.24)';
    ctx.strokeRect(-c.w * 0.5 + 3, -c.h * 0.5 + 3, Math.max(2, c.w - 6), Math.max(2, c.h - 6));
    if (c.hasStripe) {
      ctx.fillStyle = 'rgba(180, 145, 82, 0.22)';
      ctx.fillRect(-c.w * 0.34, -c.h * 0.36, 7, 3);
    }
    ctx.restore();
  }

  // 2. Draw all LOCKED bays first: shrouded in darkness, ONLY faint general hull outlines visible
  const unlockedSet = new Set(laintWallet.unlockedBays);
  for (const bay of HANGAR_BAYS) {
    if (unlockedSet.has(bay.id)) continue;
    const [bx, by] = bayWorldPos(bay);
    const isHover = view.hoverBayId === bay.id;

    // Dim corner parking ticks
    const hw = CELL_W * 0.43;
    const hh = CELL_H * 0.43;
    ctx.strokeStyle = isHover ? 'rgba(165, 180, 205, 0.24)' : 'rgba(120, 132, 155, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.moveTo(bx + sx * hw, by + sy * (hh - 9));
        ctx.lineTo(bx + sx * hw, by + sy * hh);
        ctx.lineTo(bx + sx * (hw - 9), by + sy * hh);
      }
    }
    ctx.stroke();

    // Dark silhouette + faint outer contour ONLY ("кроме общих очертаний не видно ни один лайнлид")
    traceDarkSilhouette(ctx, bx, by - 3, bay);
    ctx.fillStyle = '#05070b';
    ctx.fill();
    ctx.strokeStyle = isHover ? 'rgba(185, 200, 226, 0.28)' : 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Barely visible floor bay number stencil
    ctx.fillStyle = isHover ? 'rgba(195, 210, 232, 0.36)' : 'rgba(148, 163, 184, 0.17)';
    ctx.font = '700 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${bay.sectorShort} ${bay.num}`, bx, by + hh - 6);
  }

  // 3. Draw UNLOCKED bays with bright overhead SPOTLIGHTS revealing the Base floor & 3D top-down ship!
  const litFloorCore = brightenHex(lights.floor, 2.35);
  const litFloorMid = brightenHex(lights.floor, 1.45);
  for (const bay of HANGAR_BAYS) {
    if (!unlockedSet.has(bay.id)) continue;
    const [bx, by] = bayWorldPos(bay);
    const isActive = laintWallet.activeBay === bay.id;
    const isHover = view.hoverBayId === bay.id;
    const flashAge = view.flashBayId === bay.id ? state.clock - view.flashClock : 99;
    const flashBoost = flashAge >= 0 && flashAge < 1.6 ? Math.sin(clamp(1 - flashAge / 1.6, 0, 1) * Math.PI * 0.5) : 0;
    const spotR = 64 + flashBoost * 16;

    // Clipped spotlight floor pool matching Base floor + grid + turntable ring
    ctx.save();
    ctx.beginPath();
    ctx.arc(bx, by, spotR, 0, TAU);
    ctx.clip();

    const floorGrad = ctx.createRadialGradient(bx, by, 4, bx, by, spotR);
    floorGrad.addColorStop(0, litFloorCore);
    floorGrad.addColorStop(0.58, litFloorMid);
    floorGrad.addColorStop(1, 'rgba(7, 9, 14, 0)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(bx - spotR, by - spotR, spotR * 2, spotR * 2);

    // Crisp illuminated Base floor tile lines inside the spotlight
    ctx.strokeStyle = 'rgba(74, 82, 102, 0.75)';
    ctx.lineWidth = 1.1;
    const gx0 = Math.floor((bx - spotR) / GRID_STEP) * GRID_STEP;
    const gy0 = Math.floor((by - spotR) / GRID_STEP) * GRID_STEP;
    ctx.beginPath();
    for (let gx = gx0; gx <= bx + spotR; gx += GRID_STEP) {
      ctx.moveTo(gx, by - spotR);
      ctx.lineTo(gx, by + spotR);
    }
    for (let gy = gy0; gy <= by + spotR; gy += GRID_STEP) {
      ctx.moveTo(bx - spotR, gy);
      ctx.lineTo(bx + spotR, gy);
    }
    ctx.stroke();

    // Mini Base-style circular bay pad ring under spotlight
    ctx.beginPath();
    ctx.arc(bx, by - 2, 46, 0, TAU);
    ctx.fillStyle = 'rgba(32, 36, 44, 0.72)';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = isActive || isHover ? lights.core : '#505664';
    ctx.stroke();

    for (let a = 0; a < 4; a++) {
      const ang = a * (TAU / 4) + 0.35;
      ctx.beginPath();
      ctx.arc(bx, by - 2, 43, ang, ang + 0.55);
      ctx.strokeStyle = lights.core;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Contact shadow on lit pad
    ctx.beginPath();
    ctx.ellipse(bx, by + 1, 24, 36, 0, 0, TAU);
    ctx.fillStyle = 'rgba(3, 4, 8, 0.55)';
    ctx.fill();

    // True 3D top-down rendered ship sprite
    const sprite = getTopDownShipSprite(bay.id);
    const drawSize = 98;
    ctx.drawImage(sprite, bx - drawSize * 0.5, by - 3 - drawSize * 0.5, drawSize, drawSize);
    ctx.restore();

    // Volumetric overhead spotlight beam glow
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.94 + 0.06 * Math.sin(state.clock * 2.6 + bay.num);
    const beamR = (70 + flashBoost * 28) * pulse;
    const beam = ctx.createRadialGradient(bx, by - 4, 0, bx, by - 4, beamR);
    beam.addColorStop(0, `rgba(255, 250, 235, ${(0.24 + flashBoost * 0.42).toFixed(3)})`);
    beam.addColorStop(0.42, `rgba(210, 232, 255, ${(0.11 + flashBoost * 0.20).toFixed(3)})`);
    beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.arc(bx, by - 4, beamR, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Hover / active selection ring & illuminated label
    if (isActive || isHover) {
      ctx.beginPath();
      ctx.arc(bx, by - 2, 50, 0, TAU);
      ctx.strokeStyle = isHover ? '#ffffff' : lights.strip;
      ctx.lineWidth = isHover ? 2 : 1.5;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 10.5px monospace';
    ctx.fillText(bay.upperLabel, bx, by + CELL_H * 0.43 - 5);
    ctx.fillStyle = bay.isStarter ? lights.strip : '#cbd5e1';
    ctx.font = '700 8.5px monospace';
    ctx.fillText(bay.isStarter ? 'САМОСБОР MK.I' : isActive ? 'ЗАГЛУШКА · НА БАЗЕ' : 'ЗАГЛУШКА', bx, by + CELL_H * 0.43 + 6);
  }

  ctx.restore();

  // 4. Deep dark edge vignette so the hangar hall feels enveloped in darkness
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.26, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.56);
  vig.addColorStop(0, 'rgba(2, 3, 6, 0)');
  vig.addColorStop(1, 'rgba(2, 3, 6, 0.72)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}
