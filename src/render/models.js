import { TAU, clamp } from '../core/math.js';
import { state } from '../core/state.js';
import { HANGAR_FLOOR, RIVAL_COLORS, getHangarBay } from '../data/constants.js';
import { hullXYZ, hullPanels, hullEnamel, hullOutlets, lowerSockets } from '../data/hullMesh.js';
import { getPilotMesh } from '../data/pilotMesh.js';
import { getRivalMesh } from '../data/rivalMeshes.js';
import { getRingMesh } from '../data/ringMesh.js';
import { getSportikMesh } from '../data/sportikMesh.js';
import { getAlpha2Mesh } from '../data/alpha2Mesh.js';
import { getAlpha3Mesh } from '../data/alpha3Mesh.js';
import { getDebrisNeonMesh } from '../data/debrisNeonMesh.js';
import { getDebrisOrbitalMesh } from '../data/debrisOrbitalMesh.js';
import { getDebrisShardforgeMesh } from '../data/debrisShardforgeMesh.js';
import { laintWallet, equippedShipSkin, equippedPilotSkin } from '../game/economy.js';
import { clipFace, poly, lamp, tint, project, isOccluded } from './engine3d.js';
import { hull, box, orb } from './primitives.js';

function blendHex(baseHex, tintHex, amt) {
  if (!tintHex || !baseHex || baseHex[0] !== '#' || baseHex.length !== 7) return baseHex;
  const b = parseInt(baseHex.slice(1), 16);
  const t = parseInt(tintHex.slice(1), 16);
  const r = Math.round(((b >> 16) & 255) * (1 - amt) + ((t >> 16) & 255) * amt);
  const g = Math.round(((b >> 8) & 255) * (1 - amt) + ((t >> 8) & 255) * amt);
  const bl = Math.round((b & 255) * (1 - amt) + (t & 255) * amt);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

function rotateLocal(x, y, z, cr, sr, ct, st) {
  // Pitch (tilt around X), then Roll (bank around Z)
  const y1 = y * ct - z * st;
  const z1 = y * st + z * ct;
  return [x * cr - y1 * sr, x * sr + y1 * cr, z1];
}

export function lowerWires(o, swayAmount = 1, underLight = 0, roll = 0, tilt = 0) {
  const first = state.faces.length;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const xf = (lx, ly, lz) => {
    if (!roll && !tilt) return [o[0] + lx, o[1] + ly, o[2] + lz];
    const [rx, ry, rz] = rotateLocal(lx, ly, lz, cr, sr, ct, st);
    return [o[0] + rx, o[1] + ry, o[2] + rz];
  };
  const tips = [];
  for (let n = 0; n < lowerSockets.length; n++) {
    const [x, y, z] = lowerSockets[n];
    let previous;
    let tipPoint = null;
    if (!roll && !tilt) {
      box(o, x, z, 0.11, 0.13, y - 0.035, y + 0.045, '#343035');
    }
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const sway = swayAmount * t * t * 0.047 * Math.sin(state.clock * (5.7 + n) + n * 2 + t * 3);
      const cx = x + (n - 1) * 0.20 * t + sway;
      const cy = y - (0.18 + n * 0.035) * Math.sin(t * Math.PI * 0.74);
      const cz = z - (0.67 + 0.14 * n) * t;
      if (i === 10) tipPoint = xf(cx, cy, cz);
      const ring = Array.from({ length: 6 }, (_, j) =>
        xf(cx + 0.027 * Math.cos((TAU * j) / 6), cy + 0.027 * Math.sin((TAU * j) / 6), cz)
      );
      if (previous) {
        for (let j = 0; j < 6; j++) {
          const k = (j + 1) % 6;
          poly(
            [previous[j], previous[k], ring[k], ring[j]],
            i === 10 ? '#c08759' : j < 3 ? ['#504952', '#633743', '#50525a'][n] : '#25242a'
          );
        }
      }
      previous = ring;
    }
    poly(previous, '#d3a075');
    if (tipPoint) tips.push(tipPoint);
  }
  state.wireTips = tips;
  if (underLight) {
    for (let i = first; i < state.faces.length; i++) state.faces[i].glow = 0.15 * underLight;
  }
}

export function drawWireSparks() {
  const tips = state.wireTips;
  if (!tips || !tips.length) return;
  const { ctx, clock, focal, phase } = state;
  const activeRace = phase === 'race';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let n = 0; n < tips.length; n++) {
    const tip = tips[n];
    const p0 = project(tip);
    if (!p0 || isOccluded(p0[0], p0[1], p0[2], 0.14)) continue;
    // Periodic crackling bursts per wire tip so sparks flicker naturally.
    const burst = Math.sin(clock * (19 + n * 5.3) + n * 2.1) * Math.sin(clock * (7.4 + n * 2.7) + 1.3);
    const threshold = activeRace ? 0.12 : 0.34;
    if (burst < threshold) continue;
    const upg = laintWallet.upgrades || {};
    const engLvl = clamp(upg.engine || 0, 0, 5);
    const thrLvl = clamp(upg.thrusters || 0, 0, 5);
    const intensity = clamp((burst - threshold) / (1 - threshold), 0.25, 1) * (1 + (engLvl + thrLvl) * 0.04);
    const unit = clamp(focal / Math.max(p0[2], 1.5), 14, 160);
    const glowR = clamp(unit * (0.045 + 0.055 * intensity) * (1 + (engLvl + thrLvl) * 0.05), 3, 22);
    const g = ctx.createRadialGradient(p0[0], p0[1], 0, p0[0], p0[1], glowR);
    g.addColorStop(0, `rgba(255,250,220,${clamp(0.92 * intensity, 0, 1).toFixed(2)})`);
    g.addColorStop(0.35, `rgba(128,244,255,${clamp(0.65 * intensity, 0, 1).toFixed(2)})`);
    g.addColorStop(1, 'rgba(255,176,72,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p0[0], p0[1], glowR, 0, TAU);
    ctx.fill();

    const sparkCount = (activeRace ? 3 : 2) + (engLvl >= 3 ? 1 : 0);
    for (let s = 0; s < sparkCount; s++) {
      const seed = clock * 27 + n * 13.7 + s * 4.9;
      const a1 = Math.sin(seed * 3.1) * 1.35 + (n - 1) * 0.45;
      const a2 = Math.cos(seed * 4.3) * 0.9 - 0.35;
      const len = (0.08 + 0.14 * ((Math.sin(seed * 5.7) + 1) * 0.5)) * intensity;
      const mid = project([
        tip[0] + Math.sin(a1) * len * 0.55,
        tip[1] + a2 * len * 0.45,
        tip[2] - len * 0.55,
      ]);
      const end = project([
        tip[0] + Math.sin(a1 + 0.55 * Math.cos(seed * 7.1)) * len,
        tip[1] + (a2 - 0.35) * len,
        tip[2] - len * (activeRace ? 1.75 : 1.0),
      ]);
      if (!mid || !end) continue;
      ctx.strokeStyle = s === 0 ? `rgba(255,244,200,${(0.95 * intensity).toFixed(2)})` : `rgba(120,242,255,${(0.85 * intensity).toFixed(2)})`;
      ctx.lineWidth = clamp(unit * 0.011, 0.9, 2.2);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(mid[0], mid[1]);
      ctx.lineTo(end[0], end[1]);
      ctx.stroke();
    }
  }
  ctx.restore();
}

const HULL_PANEL_COUNT = hullPanels.byteLength / 9;
const HULL_PANEL_UVS = Array.from({ length: HULL_PANEL_COUNT }, (_, tile) => {
  const tx = (tile % 48) * 40 + 4.5;
  const ty = Math.floor(tile / 48) * 40 + 4.5;
  return [
    [tx / 2048, ty / 2048, -1],
    [(tx + 31) / 2048, ty / 2048, -1],
    [(tx + 31) / 2048, (ty + 31) / 2048, -1],
    [tx / 2048, (ty + 31) / 2048, -1],
  ];
});

const BODYKIT_SPECS = [
  {
    // 0: Самосбор: Вега — Wide broad-shouldered gold/amber-bronze muscle delta
    tint: '#d6a238',
    accent: '#8c6622',
    dark: '#262328',
    steel: '#4a454d',
    nozzle: '#ffe08a',
    glowBar: '#ffca4a',
    lampPalette: 1,
    morph(lx, ly, lz) {
      const noseT = clamp((lz + 2.7) / 5.9, 0, 1);
      const rearFlare = 1.15 - 0.11 * noseT;
      const spineLift = 1.07 + 0.05 * Math.exp(-((lx * lx) / 0.7));
      return [lx * rearFlare, ly * spineLift, lz * 0.94];
    },
  },
  {
    // 1: Самосбор: Ион — Elongated razor-sleek cobalt-sapphire needle interceptor
    tint: '#3474e0',
    accent: '#1e468f',
    dark: '#1d222e',
    steel: '#3e4759',
    nozzle: '#9ceeff',
    glowBar: '#5ce8ff',
    lampPalette: 2,
    morph(lx, ly, lz) {
      const noseStretch = lz > 0.35 ? (lz - 0.35) * 0.16 : 0;
      const sleekX = 0.87 + 0.04 * Math.exp(-(((lz + 1.8) / 1.1) ** 2));
      return [lx * sleekX, ly * 0.90, lz * 1.08 + noseStretch];
    },
  },
  {
    // 2: Самосбор: Эхо — Aggressive flared-wing emerald-jade twin-tail viper
    tint: '#29ab77',
    accent: '#1b6e4e',
    dark: '#1e2726',
    steel: '#3b4c49',
    nozzle: '#9bffd4',
    glowBar: '#4dffaa',
    lampPalette: 3,
    morph(lx, ly, lz) {
      const midWing = Math.exp(-(((lz + 0.35) / 1.45) ** 2));
      const noseDip = lz > 1.0 ? -0.055 * clamp((lz - 1.0) / 2.2, 0, 1) : 0;
      return [lx * (0.98 + 0.15 * midWing), ly * 0.97 + noseDip, lz * 1.02];
    },
  },
];

const BODYKIT_VERTS = BODYKIT_SPECS.map((spec) => {
  const out = new Float32Array(hullXYZ.length);
  for (let i = 0; i < hullXYZ.length; i += 3) {
    const [mx, my, mz] = spec.morph(hullXYZ[i] / 4000, hullXYZ[i + 1] / 4000, hullXYZ[i + 2] / 4000);
    out[i] = mx;
    out[i + 1] = my;
    out[i + 2] = mz;
  }
  return out;
});

function addAeroFin(xf, rootFront, rootRear, tipFront, tipRear, thickness, topCol, sideCol, glowCol = null) {
  const [rfx, rfy, rfz] = rootFront;
  const [rrx, rry, rrz] = rootRear;
  const [tfx, tfy, tfz] = tipFront;
  const [trx, tryY, trz] = tipRear;
  const half = thickness * 0.5;
  const rfA = xf(rfx, rfy + half, rfz);
  const rrA = xf(rrx, rry + half, rrz);
  const tfA = xf(tfx, tfy + half * 0.55, tfz);
  const trA = xf(trx, tryY + half * 0.55, trz);
  const rfB = xf(rfx, rfy - half, rfz);
  const rrB = xf(rrx, rry - half, rrz);
  const tfB = xf(tfx, tfy - half * 0.55, tfz);
  const trB = xf(trx, tryY - half * 0.55, trz);
  poly([rfA, rrA, trA, tfA], topCol);
  poly([rfB, tfB, trB, rrB], tint(sideCol, 0.55));
  poly([rfA, tfA, tfB, rfB], tint(sideCol, 0.92));
  poly([rrA, rrB, trB, trA], tint(sideCol, 0.72));
  poly([tfA, trA, trB, tfB], glowCol || tint(topCol, 1.12));
  if (glowCol && state.faces.length) state.faces[state.faces.length - 1].glow = 0.45;
}

function addVerticalFin(xf, baseFront, baseRear, topFront, topRear, halfThick, outerCol, innerCol, glowCol = null) {
  const [bfx, bfy, bfz] = baseFront;
  const [brx, bry, brz] = baseRear;
  const [tfx, tfy, tfz] = topFront;
  const [trx, tryY, trz] = topRear;
  const bfL = xf(bfx - halfThick, bfy, bfz);
  const brL = xf(brx - halfThick, bry, brz);
  const tfL = xf(tfx - halfThick * 0.4, tfy, tfz);
  const trL = xf(trx - halfThick * 0.4, tryY, trz);
  const bfR = xf(bfx + halfThick, bfy, bfz);
  const brR = xf(brx + halfThick, bry, brz);
  const tfR = xf(tfx + halfThick * 0.4, tfy, tfz);
  const trR = xf(trx + halfThick * 0.4, tryY, trz);
  poly([bfL, brL, trL, tfL], outerCol);
  poly([bfR, tfR, trR, brR], tint(outerCol, 0.82));
  poly([bfL, tfL, tfR, bfR], tint(innerCol, 1.15));
  poly([tfL, trL, trR, tfR], glowCol || tint(outerCol, 1.18));
  if (glowCol && state.faces.length) state.faces[state.faces.length - 1].glow = 0.42;
  poly([brL, brR, trR, trL], tint(innerCol, 0.72));
}

function addLocalBox(xf, cx, cy, cz, hx, hy, hz, col, glow = 0) {
  const v = [
    xf(cx - hx, cy - hy, cz - hz),
    xf(cx + hx, cy - hy, cz - hz),
    xf(cx + hx, cy + hy, cz - hz),
    xf(cx - hx, cy + hy, cz - hz),
    xf(cx - hx, cy - hy, cz + hz),
    xf(cx + hx, cy - hy, cz + hz),
    xf(cx + hx, cy + hy, cz + hz),
    xf(cx - hx, cy + hy, cz + hz),
  ];
  const start = state.faces.length;
  poly([v[3], v[2], v[6], v[7]], col);
  poly([v[0], v[4], v[5], v[1]], tint(col, 0.48));
  poly([v[0], v[1], v[2], v[3]], tint(col, 0.88));
  poly([v[4], v[7], v[6], v[5]], tint(col, 0.74));
  poly([v[0], v[3], v[7], v[4]], tint(col, 0.66));
  poly([v[1], v[5], v[6], v[2]], tint(col, 0.66));
  if (glow) {
    for (let i = start; i < state.faces.length; i++) state.faces[i].glow = glow;
  }
}

function drawBodyKitShip(o, kitIndex, swayAmount, underLight, roll, tilt) {
  const spec = BODYKIT_SPECS[kitIndex];
  const verts = BODYKIT_VERTS[kitIndex];
  const hasRot = Boolean(roll || tilt);
  const cr = hasRot ? Math.cos(roll) : 1;
  const sr = hasRot ? Math.sin(roll) : 0;
  const ct = hasRot ? Math.cos(tilt) : 1;
  const st = hasRot ? Math.sin(tilt) : 0;
  const xf = (lx, ly, lz) => {
    if (!hasRot) return [o[0] + lx, o[1] + ly, o[2] + lz];
    const [rx, ry, rz] = rotateLocal(lx, ly, lz, cr, sr, ct, st);
    return [o[0] + rx, o[1] + ry, o[2] + rz];
  };

  const points = new Array(verts.length / 3);
  for (let i = 0, k = 0; i < verts.length; i += 3, k++) {
    points[k] = xf(verts[i], verts[i + 1], verts[i + 2]);
  }

  const atlasSlot = kitIndex + 1;
  const useAtlas = Boolean(state.rivalAtlasPixels[kitIndex]);
  for (let i = 0, tile = 0; i < hullPanels.byteLength; i += 9, tile++) {
    const k0 = hullPanels.getUint16(i, true);
    const k1 = hullPanels.getUint16(i + 2, true);
    const k2 = hullPanels.getUint16(i + 4, true);
    const k3 = hullPanels.getUint16(i + 6, true);
    const p = clipFace([points[k0], points[k1], points[k2], points[k3]], useAtlas ? HULL_PANEL_UVS[tile] : null);
    if (p.length >= 3) {
      let glow = 0;
      if (underLight) {
        const localX = (verts[k0 * 3] + verts[k1 * 3] + verts[k2 * 3] + verts[k3 * 3]) / 4;
        const localY = (verts[k0 * 3 + 1] + verts[k1 * 3 + 1] + verts[k2 * 3 + 1] + verts[k3 * 3 + 1]) / 4;
        const localZ = (verts[k0 * 3 + 2] + verts[k1 * 3 + 2] + verts[k2 * 3 + 2] + verts[k3 * 3 + 2]) / 4;
        const proximity = Math.max(
          ...lowerSockets.map(([x, y, z]) => Math.exp(-((localX - x) ** 2 + (localY - y) ** 2 + (localZ - z) ** 2) / 1.3))
        );
        glow = underLight * clamp((0.09 - localY) / 0.30, 0, 1) * (0.035 + 0.12 * proximity);
      }
      const baseColor = hullEnamel[hullPanels.getUint8(i + 8)];
      const color = useAtlas ? baseColor : blendHex(baseColor, spec.tint, 0.56);
      state.faces.push({ p, color, glow, atlas: atlasSlot });
    }
  }

  if (kitIndex === 0) {
    for (const side of [-1, 1]) {
      addAeroFin(
        xf,
        [side * 1.66, 0.04, -0.82],
        [side * 1.82, 0.06, -2.26],
        [side * 2.22, 0.34, -1.34],
        [side * 2.30, 0.40, -2.40],
        0.09,
        spec.accent,
        spec.dark,
        spec.glowBar
      );
      addLocalBox(xf, side * 1.44, -0.02, -1.28, 0.16, 0.09, 0.56, spec.dark);
    }
  } else if (kitIndex === 1) {
    addVerticalFin(
      xf,
      [0, 0.38, -0.72],
      [0, 0.28, -2.84],
      [0, 0.84, -1.82],
      [0, 0.96, -2.98],
      0.055,
      spec.accent,
      spec.dark,
      spec.glowBar
    );
    for (const side of [-1, 1]) {
      addAeroFin(
        xf,
        [side * 0.50, -0.04, 2.28],
        [side * 0.70, -0.04, 1.26],
        [side * 1.28, -0.09, 1.64],
        [side * 1.20, -0.07, 1.06],
        0.06,
        spec.accent,
        spec.dark,
        spec.glowBar
      );
      addLocalBox(xf, side * 1.12, 0.23, -2.94, 0.15, 0.085, 0.16, spec.dark);
    }
  } else {
    for (const side of [-1, 1]) {
      addVerticalFin(
        xf,
        [side * 1.08, 0.22, -1.08],
        [side * 1.16, 0.20, -2.62],
        [side * 1.42, 0.84, -1.70],
        [side * 1.48, 0.92, -2.74],
        0.05,
        spec.accent,
        spec.dark,
        spec.glowBar
      );
      addAeroFin(
        xf,
        [side * 0.44, -0.08, 2.66],
        [side * 0.76, -0.06, 1.44],
        [side * 0.80, -0.13, 2.36],
        [side * 1.02, -0.10, 1.36],
        0.065,
        spec.steel,
        spec.dark,
        spec.glowBar
      );
    }
  }

  lowerWires(o, swayAmount, underLight, roll, tilt);
  for (const [ox, oy, oz] of hullOutlets) {
    const [mx, my, mz] = spec.morph(ox, oy, oz);
    const tailZ = kitIndex === 1 ? mz - 0.12 : mz - 0.03;
    addLocalBox(xf, mx, my, tailZ, 0.14, 0.045, 0.04, spec.nozzle, 0.65);
    lamp(xf(mx, my, tailZ - 0.055), spec.lampPalette);
  }
}

export function placeholderShip(o, bayId = 'alpha-2', roll = 0, tilt = 0, underLight = 0) {
  const bay = getHangarBay(bayId);
  const first = state.faces.length;
  const hasRot = Boolean(roll || tilt);
  const cr = hasRot ? Math.cos(roll) : 1;
  const sr = hasRot ? Math.sin(roll) : 0;
  const ct = hasRot ? Math.cos(tilt) : 1;
  const st = hasRot ? Math.sin(tilt) : 0;
  const xf = (lx, ly, lz) => {
    if (!hasRot) return [o[0] + lx, o[1] + ly, o[2] + lz];
    const [rx, ry, rz] = rotateLocal(lx, ly, lz, cr, sr, ct, st);
    return [o[0] + rx, o[1] + ry, o[2] + rz];
  };

  const variant = bay.num % 3;
  const spanScale = variant === 0 ? 1.07 : variant === 1 ? 0.92 : 1.0;
  const lenScale = variant === 1 ? 1.06 : 0.98;
  const slateTop = '#3e4756';
  const slateMid = '#2f3643';
  const slateDark = '#1c212a';
  const primer = '#505b6e';
  const stripe = bay.accent || '#eab308';
  const hazard = '#e2e8f0';

  // Main faceted prototype blockout hull (lower belly + upper chamfered deck)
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
  const deck = rim.map(([x, z], idx) => [x * (idx === 0 ? 0.88 : 0.78), z * (idx === 0 ? 0.92 : 0.90)]);
  const rimPts = rim.map(([x, z]) => xf(x, 0.04, z));
  const bellyPts = rim.map(([x, z]) => xf(x * 0.86, -0.24, z * 0.93));
  const deckPts = deck.map(([x, z]) => xf(x, 0.34, z));

  poly(deckPts, slateTop);
  poly([...bellyPts].reverse(), slateDark);
  for (let i = 0; i < rim.length; i++) {
    const j = (i + 1) % rim.length;
    const shade = 0.72 + 0.24 * Math.abs(Math.cos(i * 0.8));
    poly([rimPts[i], rimPts[j], deckPts[j], deckPts[i]], i === 0 || i === 10 ? primer : tint(slateMid, shade));
    poly([bellyPts[i], rimPts[i], rimPts[j], bellyPts[j]], tint(slateDark, 0.88));
  }

  // Prototype calibration & sector identification stripes across dorsal deck and wings
  poly([xf(-0.42 * spanScale, 0.352, 1.95 * lenScale), xf(0.42 * spanScale, 0.352, 1.95 * lenScale), xf(0.56 * spanScale, 0.352, 1.48 * lenScale), xf(-0.56 * spanScale, 0.352, 1.48 * lenScale)], stripe);
  poly([xf(-0.62 * spanScale, 0.352, 1.34 * lenScale), xf(0.62 * spanScale, 0.352, 1.34 * lenScale), xf(0.68 * spanScale, 0.352, 1.14 * lenScale), xf(-0.68 * spanScale, 0.352, 1.14 * lenScale)], hazard);
  for (const side of [-1, 1]) {
    poly(
      [
        xf(side * 0.92 * spanScale, 0.348, -0.55),
        xf(side * 1.34 * spanScale, 0.348, -0.95),
        xf(side * 1.28 * spanScale, 0.348, -1.52),
        xf(side * 0.86 * spanScale, 0.348, -1.16),
      ],
      stripe
    );
    // Side test-rig sponson pods
    addLocalBox(xf, side * 1.38 * spanScale, 0.06, -1.48, 0.22, 0.14, 0.72, slateMid);
    addLocalBox(xf, side * 1.42 * spanScale, 0.14, -0.86, 0.14, 0.05, 0.12, hazard);
  }

  // Angular prototype canopy blockout
  const cBase = [
    xf(0, 0.34, 1.25),
    xf(0.44, 0.34, 0.38),
    xf(0.38, 0.34, -0.92),
    xf(-0.38, 0.34, -0.92),
    xf(-0.44, 0.34, 0.38),
  ];
  const cTop = [
    xf(0, 0.56, 0.72),
    xf(0.26, 0.58, 0.18),
    xf(0.22, 0.54, -0.68),
    xf(-0.22, 0.54, -0.68),
    xf(-0.26, 0.58, 0.18),
  ];
  poly(cTop, '#243b53');
  for (let i = 0; i < cBase.length; i++) {
    const j = (i + 1) % cBase.length;
    poly([cBase[i], cBase[j], cTop[j], cTop[i]], i === 0 || i === 4 ? '#2d4a68' : '#182838');
  }

  // Variant prototype fins so different placeholder bays have distinct silhouettes
  if (variant === 0) {
    for (const side of [-1, 1]) {
      addAeroFin(
        xf,
        [side * 1.56 * spanScale, 0.06, -1.05],
        [side * 1.48 * spanScale, 0.06, -2.28],
        [side * 2.02 * spanScale, 0.30, -1.48],
        [side * 1.96 * spanScale, 0.34, -2.38],
        0.08,
        primer,
        slateDark,
        stripe
      );
    }
  } else if (variant === 1) {
    addVerticalFin(xf, [0, 0.34, -0.95], [0, 0.32, -2.52], [0, 0.82, -1.78], [0, 0.88, -2.64], 0.05, primer, slateDark, stripe);
  } else {
    for (const side of [-1, 1]) {
      addVerticalFin(
        xf,
        [side * 0.98, 0.28, -1.22],
        [side * 1.04, 0.26, -2.46],
        [side * 1.24, 0.74, -1.72],
        [side * 1.28, 0.80, -2.56],
        0.045,
        primer,
        slateDark,
        stripe
      );
    }
  }

  // Twin rear test-rig thruster outlets
  const lampPal = (bay.sectorIndex % 3) + 1;
  for (const side of [-1, 1]) {
    const tx = side * 1.04 * spanScale;
    addLocalBox(xf, tx, 0.12, -2.52, 0.20, 0.11, 0.14, slateDark);
    addLocalBox(xf, tx, 0.12, -2.65, 0.14, 0.05, 0.03, stripe, 0.55);
    lamp(xf(tx, 0.12, -2.70), lampPal);
  }

  if (underLight) {
    for (let i = first; i < state.faces.length; i++) {
      state.faces[i].glow = Math.max(state.faces[i].glow || 0, 0.08 * underLight);
    }
  }
}

export function ship(o, swayAmount = 1, underLight = 0, roll = 0, tilt = 0, bayOverride = null) {
  const bayId = bayOverride || laintWallet.activeBay || 'alpha-1';
  const skin = equippedShipSkin();
  const customSpec =
    bayId === 'beta-1'
      ? { mesh: getSportikMesh(), atlas: skin.id === 'sportik_dark' ? 11 : 10 }
      : bayId === 'alpha-2'
        ? { mesh: getAlpha2Mesh(), atlas: 12 }
        : bayId === 'alpha-3'
          ? { mesh: getAlpha3Mesh(), atlas: 13 }
          : null;
  if (customSpec) {
    if (customSpec.mesh) {
      state.meshes.push({
        mesh: customSpec.mesh,
        origin: o,
        scale: 1 / 2000,
        roll,
        tilt,
        atlas: customSpec.atlas,
        modelTransform: state.modelTransform,
        displayOffset: [...state.displayOffset],
      });
    }
    return;
  }
  if (bayId !== 'alpha-1') {
    placeholderShip(o, bayId, roll, tilt, underLight);
    return;
  }
  if (typeof skin.bodyKit === 'number' && BODYKIT_SPECS[skin.bodyKit]) {
    drawBodyKitShip(o, skin.bodyKit, swayAmount, underLight, roll, tilt);
    return;
  }
  const points = [];
  const hasRot = Boolean(roll || tilt);
  const cr = hasRot ? Math.cos(roll) : 1;
  const sr = hasRot ? Math.sin(roll) : 0;
  const ct = hasRot ? Math.cos(tilt) : 1;
  const st = hasRot ? Math.sin(tilt) : 0;
  for (let i = 0; i < hullXYZ.length; i += 3) {
    const lx = hullXYZ[i] / 4000;
    const ly = hullXYZ[i + 1] / 4000;
    const lz = hullXYZ[i + 2] / 4000;
    if (hasRot) {
      const [rx, ry, rz] = rotateLocal(lx, ly, lz, cr, sr, ct, st);
      points.push([o[0] + rx, o[1] + ry, o[2] + rz]);
    } else {
      points.push([o[0] + lx, o[1] + ly, o[2] + lz]);
    }
  }
  const upg = laintWallet.upgrades || {};
  const engLvl = clamp(upg.engine || 0, 0, 5);
  const boostLvl = clamp(upg.booster || 0, 0, 5);
  const thrLvl = clamp(upg.thrusters || 0, 0, 5);
  const upgGlowBoost = 1 + thrLvl * 0.08 + engLvl * 0.04;
  const useAtlas = Boolean(state.atlasPixels && !skin.hullTint);
  for (let i = 0, tile = 0; i < hullPanels.byteLength; i += 9, tile++) {
    const indices = [0, 2, 4, 6].map((offset) => hullPanels.getUint16(i + offset, true));
    const p = clipFace(
      indices.map((k) => points[k]),
      useAtlas ? HULL_PANEL_UVS[tile] : null
    );
    if (p.length >= 3) {
      let glow = 0;
      if (underLight) {
        const localY = indices.reduce((sum, k) => sum + hullXYZ[k * 3 + 1] / 4000, 0) / 4;
        const localZ = indices.reduce((sum, k) => sum + hullXYZ[k * 3 + 2] / 4000, 0) / 4;
        const localX = indices.reduce((sum, k) => sum + hullXYZ[k * 3] / 4000, 0) / 4;
        const proximity = Math.max(
          ...lowerSockets.map(([x, y, z]) => Math.exp(-((localX - x) ** 2 + (localY - y) ** 2 + (localZ - z) ** 2) / 1.3))
        );
        glow = underLight * upgGlowBoost * clamp((0.09 - localY) / 0.30, 0, 1) * (0.035 + 0.12 * proximity);
      }
      const baseColor = hullEnamel[hullPanels.getUint8(i + 8)];
      const color = skin.hullTint ? blendHex(baseColor, skin.hullTint, 0.42) : baseColor;
      state.faces.push({ p, color, glow });
    }
  }
  lowerWires(o, swayAmount, underLight, roll, tilt);
  const nozzleCol = skin.nozzle || (boostLvl >= 3 ? '#ffe08a' : engLvl >= 3 ? '#6ff4ff' : '#a8fff3');
  for (const [x, y, z] of hullOutlets) {
    if (!hasRot) {
      box(
        o,
        x,
        z - 0.027 - engLvl * 0.008,
        0.25 + thrLvl * 0.015,
        0.06 + boostLvl * 0.008,
        y - 0.034 - engLvl * 0.003,
        y + 0.034 + engLvl * 0.003,
        nozzleCol
      );
      lamp([o[0] + x, o[1] + y, o[2] + z - 0.061 - engLvl * 0.01]);
      if (thrLvl >= 2) {
        lamp([o[0] + (x < 0 ? -1.48 : 1.48), o[1] + y * 0.8, o[2] + z + 0.65]);
      }
    } else {
      const [rx, ry, rz] = rotateLocal(x, y, z - 0.061 - engLvl * 0.01, cr, sr, ct, st);
      lamp([o[0] + rx, o[1] + ry, o[2] + rz]);
    }
  }
}

export function pilot(o) {
  const pSkin = equippedPilotSkin();
  const isBlack = pSkin.model === 'black';
  state.meshes.push({
    mesh: getPilotMesh(isBlack),
    origin: o,
    scale: 2.55 / 10000,
    roll: 0,
    tilt: 0,
    atlas: isBlack ? 5 : 4,
    modelTransform: state.modelTransform,
    displayOffset: [...state.displayOffset],
  });
}

export function cover(which) {
  const rx = which === 1 ? 2.12 : 2.67;
  const rz = which === 1 ? 4.22 : 3.45;
  const height = which === 1 ? 1.62 : 1.98;
  const vertex = (i, k) => {
    const a = (TAU * i) / 48;
    const t = k / 12;
    const ripple = Math.cos(18 * a + 0.65 * Math.sin(a * 3)) * 0.044 * (1 - t);
    const width = (1 + ripple) * Math.cos((t * Math.PI) / 2) * (0.99 + 0.07 * Math.sin(t * Math.PI));
    return [
      rx * width * Math.cos(a),
      HANGAR_FLOOR + 0.03 + height * Math.sin((t * Math.PI) / 2) + 0.032 * (1 - t) * Math.cos(15 * a),
      rz * width * Math.sin(a),
    ];
  };
  for (let i = 0; i < 48; i++) {
    for (let k = 0; k < 12; k++) {
      const a = ((i + 0.5) * TAU) / 48;
      const shade = 0.71 + 0.16 * Math.cos(a + 0.8) + 0.11 * Math.sin(18 * a) * (1 - k / 12) + (0.15 * k) / 12;
      poly([vertex(i, k), vertex(i + 1, k), vertex(i + 1, k + 1), vertex(i, k + 1)], tint('#919099', shade));
    }
  }
  return height;
}

export function rivalShip(o, index, roll = 0, tilt = 0) {
  const idx = index % 3;
  const mesh = getRivalMesh(idx);
  if (!mesh) return;
  const hasRot = Boolean(roll || tilt);
  const cr = hasRot ? Math.cos(roll) : 1;
  const sr = hasRot ? Math.sin(roll) : 0;
  const ct = hasRot ? Math.cos(tilt) : 1;
  const st = hasRot ? Math.sin(tilt) : 0;
  const pt = hasRot
    ? (lx, ly, lz) => {
        const [rx, ry, rz] = rotateLocal(lx, ly, lz, cr, sr, ct, st);
        return [o[0] + rx, o[1] + ry, o[2] + rz];
      }
    : (lx, ly, lz) => [o[0] + lx, o[1] + ly, o[2] + lz];
  state.meshes.push({
    mesh,
    origin: o,
    scale: 1 / 2000,
    roll,
    tilt,
    atlas: 6 + idx,
    modelTransform: state.modelTransform,
    displayOffset: [...state.displayOffset],
  });
  for (const side of [-1, 1]) {
    lamp(pt(side * 1.1, 0.12, -2.55));
  }
}

export function checkpointRingHalf(o, rightSide = false, basis = null, dz = 0) {
  const tRaw = clamp((Math.abs(dz) - 90) / 620, 0, 1);
  const farT = tRaw * tRaw * (3 - 2 * tRaw);
  const alpha = clamp(1 - 0.88 * farT, 0.08, 1);
  const tintR = 0.16 + (0.06 - 0.16) * farT;
  const tintG = 0.56 + (0.32 - 0.56) * farT;
  const tintB = 0.96 + (0.68 - 0.96) * farT;
  const tintA = 0.38 + (0.78 - 0.38) * farT;
  state.meshes.push({
    mesh: getRingMesh(),
    origin: o,
    scale: 1.18 / 1000,
    roll: 0,
    tilt: 0,
    flipXZ: rightSide,
    basis,
    atlas: 9,
    tint: [tintR, tintG, tintB, tintA],
    alpha,
    modelTransform: state.modelTransform,
    displayOffset: [...state.displayOffset],
  });
  if (Math.abs(dz) < 420) {
    const tx = rightSide ? -9.5 : 9.5;
    const ty = 19.5;
    if (basis) {
      const [bR, bU] = basis;
      lamp([o[0] + tx * bR[0] + ty * bU[0], o[1] + tx * bR[1] + ty * bU[1], o[2] + tx * bR[2] + ty * bU[2]], 2);
      lamp([o[0] + tx * bR[0] - ty * bU[0], o[1] + tx * bR[1] - ty * bU[1], o[2] + tx * bR[2] - ty * bU[2]], 2);
    } else {
      lamp([o[0] + tx, o[1] + ty, o[2]], 2);
      lamp([o[0] + tx, o[1] - ty, o[2]], 2);
    }
  }
}

const DEBRIS_VARIANTS = [
  { getMesh: getDebrisNeonMesh, atlas: 14 },
  { getMesh: getDebrisOrbitalMesh, atlas: 15 },
  { getMesh: getDebrisShardforgeMesh, atlas: 16 },
];

export function debrisFieldModel(o, variant = 0, roll = 0, tilt = 0, scaleMul = 12.5) {
  const idx = ((variant % DEBRIS_VARIANTS.length) + DEBRIS_VARIANTS.length) % DEBRIS_VARIANTS.length;
  const spec = DEBRIS_VARIANTS[idx];
  state.meshes.push({
    mesh: spec.getMesh(),
    origin: o,
    scale: (1 / 2000) * scaleMul,
    roll,
    tilt,
    atlas: spec.atlas,
    modelTransform: state.modelTransform,
    displayOffset: [...state.displayOffset],
  });
}
