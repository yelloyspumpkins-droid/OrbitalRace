import { TAU, clamp } from '../core/math.js';
import { state } from '../core/state.js';
import { HANGAR_FLOOR, RIVAL_COLORS } from '../data/constants.js';
import { hullXYZ, hullPanels, hullEnamel, hullOutlets, lowerSockets } from '../data/hullMesh.js';
import { pilotCoords, pilotFaces } from '../data/pilotMesh.js';
import { equippedShipSkin, equippedPilotSkin } from '../game/economy.js';
import { clipFace, poly, lamp, tint } from './engine3d.js';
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
  for (let n = 0; n < lowerSockets.length; n++) {
    const [x, y, z] = lowerSockets[n];
    let previous;
    if (!roll && !tilt) {
      box(o, x, z, 0.11, 0.13, y - 0.035, y + 0.045, '#343035');
    }
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const sway = swayAmount * t * t * 0.047 * Math.sin(state.clock * (5.7 + n) + n * 2 + t * 3);
      const cx = x + (n - 1) * 0.20 * t + sway;
      const cy = y - (0.18 + n * 0.035) * Math.sin(t * Math.PI * 0.74);
      const cz = z - (0.67 + 0.14 * n) * t;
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
  }
  if (underLight) {
    for (let i = first; i < state.faces.length; i++) state.faces[i].glow = 0.15 * underLight;
  }
}

export function ship(o, swayAmount = 1, underLight = 0, roll = 0, tilt = 0) {
  const skin = equippedShipSkin();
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
  const useAtlas = Boolean(state.atlasPixels && !skin.hullTint);
  for (let i = 0; i < hullPanels.byteLength; i += 9) {
    const indices = [0, 2, 4, 6].map((offset) => hullPanels.getUint16(i + offset, true));
    const tile = i / 9;
    const tx = (tile % 48) * 40 + 4.5;
    const ty = Math.floor(tile / 48) * 40 + 4.5;
    const uv = [
      [tx, ty],
      [tx + 31, ty],
      [tx + 31, ty + 31],
      [tx, ty + 31],
    ].map(([u, v]) => [u / 2048, v / 2048, -1]);
    const p = clipFace(
      indices.map((k) => points[k]),
      useAtlas ? uv : null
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
        glow = underLight * clamp((0.09 - localY) / 0.30, 0, 1) * (0.035 + 0.12 * proximity);
      }
      const baseColor = hullEnamel[hullPanels.getUint8(i + 8)];
      const color = skin.hullTint ? blendHex(baseColor, skin.hullTint, 0.42) : baseColor;
      state.faces.push({ p, color, glow });
    }
  }
  lowerWires(o, swayAmount, underLight, roll, tilt);
  for (const [x, y, z] of hullOutlets) {
    if (!hasRot) {
      box(o, x, z - 0.027, 0.25, 0.06, y - 0.034, y + 0.034, skin.nozzle || '#a8fff3');
      lamp([o[0] + x, o[1] + y, o[2] + z - 0.061]);
    } else {
      const [rx, ry, rz] = rotateLocal(x, y, z - 0.061, cr, sr, ct, st);
      lamp([o[0] + rx, o[1] + ry, o[2] + rz]);
    }
  }
}

export function pilot(o) {
  const pSkin = equippedPilotSkin();
  const points = [];
  for (let i = 0; i < pilotCoords.length; i += 3) {
    points.push([
      o[0] + (pilotCoords[i] / 10000) * 1.42,
      o[1] + (pilotCoords[i + 1] / 10000) * 1.42,
      o[2] + (pilotCoords[i + 2] / 10000) * 1.42,
    ]);
  }
  for (const [a, b, c, color] of pilotFaces) {
    poly([points[a], points[b], points[c]], pSkin.tint ? blendHex(color, pSkin.tint, 0.38) : color);
  }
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

export function rivalShip(o, index) {
  const color = RIVAL_COLORS[index];
  let outline;
  if (index === 0) {
    outline = Array.from({ length: 32 }, (_, i) => [1.79 * Math.cos((i * TAU) / 32), 2.68 * Math.sin((i * TAU) / 32)]);
  } else if (index === 1) {
    outline = [[-1.42, -2.62], [1.42, -2.62], [1.05, -0.3], [0.39, 2.68], [0.12, 3.65], [-0.12, 3.65], [-0.39, 2.68], [-1.05, -0.3]];
  } else {
    outline = [[-1.59, -2.51], [1.59, -2.51], [1.83, -2.14], [1.83, 0.68], [1.13, 1.41], [0, 3.50], [-1.13, 1.41], [-1.83, 0.68], [-1.83, -2.14]];
  }
  const top = index === 1 ? 0.26 : 0.44;
  hull(o, outline, -0.21, 0.08, '#30323a', 0.99);
  hull(o, outline, 0.08, top, color, 0.9);
  if (index === 2) {
    const tip = [o[0], o[1] + 0.09, o[2] + 3.52];
    const ridge = [o[0], o[1] + 0.64, o[2] + 1.02];
    for (const side of [-1, 1]) {
      poly([[o[0] + side * 0.68, o[1] + top, o[2] + 1.12], ridge, tip], side < 0 ? '#8ac4a2' : '#497d66');
    }
  }
  orb(o, 0, top, index === 1 ? 0.10 : -0.16, index === 2 ? 0.70 : 0.48, index === 1 ? 0.24 : 0.41, index === 1 ? 1.70 : 1.25, '#344956');
  for (const side of [-1, 1]) {
    box(o, side * 1.31, -2.17, 0.36, 0.60, -0.07, 0.25, '#41424a', 0.90);
    box(o, side * 1.31, -2.475, 0.23, 0.045, 0.02, 0.16, '#9effe9');
    lamp([o[0] + side * 1.31, o[1] + 0.1, o[2] - 2.51]);
  }
}
