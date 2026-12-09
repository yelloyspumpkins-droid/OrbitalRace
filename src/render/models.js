import { TAU } from '../core/math.js';
import { state } from '../core/state.js';
import { HANGAR_FLOOR, RIVAL_COLORS } from '../data/constants.js';
import { pilotCoords, pilotFaces } from '../data/pilotMesh.js';
import { poly, lamp, tint } from './engine3d.js';
import { hull, box, orb } from './primitives.js';

// Crimson Starwing QUAD EDITION. Every ship panel has four corners.
// The GPU may internally rasterize quads as triangles, but each panel is a seamless single color.
export function ship(o, col = '#d83934', hero = true) {
  // The delta deck and its dark lower chine share one swept perimeter.
  for (const side of [-1, 1]) {
    for (const z of [-1.72, 0.62]) {
      const x = side * (z < 0 ? 1.15 : 0.49);
      hull(o, [[x - 0.29, z - 0.39], [x + 0.29, z - 0.39], [x + 0.30, z + 0.27], [x, z + 0.53], [x - 0.30, z + 0.27]], -0.34, 0.095, '#55515b', 1.14);
      box(o, x, z - 0.19, 0.43, 0.46, -0.42, -0.33, '#292732', 0.90);
      box(o, x, z - 0.43, 0.29, 0.035, -0.393, -0.345, '#adfff7');
      lamp([o[0] + x, o[1] - 0.36, o[2] + z - 0.451]);
    }
    lamp([o[0] + side * 1.31, o[1] + 0.40, o[2] - 2.474]);
  }
  const outline = [[-1.95, -2.45], [1.95, -2.45], [0.11, 3.48], [-0.11, 3.48]];
  hull(o, outline, 0.02, 0.23, '#262b31', 1);
  hull(o, outline, 0.23, 0.44, col, 0.975);
  for (const side of [-1, 1]) {
    const panel = [[side * 1.80, -2.32], [side * 0.67, -2.32], [side * 0.37, 0.90], [side * 0.56, 1.54]];
    hull(o, panel, 0.446, 0.49, side < 0 && hero ? '#92938c' : '#802d34', 0.98);
    hull(o, [[side * 1.43, -2.40], [side * 1.24, -2.40], [side * 0.85, -0.60], [side * 0.96, -0.45]], 0.492, 0.515, '#9effe9', 1);
    box(o, side * 1.31, -2.44, 0.22, 0.06, 0.26, 0.50, '#9effe9');
    for (let j = 0; j < 4; j++) box(o, side * 0.92, -2.12 + j * 0.18, 0.36, 0.07, 0.493, 0.51, '#35383c');
  }
  // A continuous teardrop fairing runs from the aft deck into the nose.
  const sections = 16;
  const arches = 8;
  const surface = (i, j) => {
    const t = i / sections;
    const arc = (j * Math.PI) / arches;
    const profile = Math.sin(Math.PI * t);
    const width = 0.58 * profile * (1.20 - 0.38 * t);
    return [o[0] + width * Math.cos(arc), o[1] + 0.448 + 0.46 * profile * profile * Math.sin(arc), o[2] - 2.30 + 4.68 * t];
  };
  for (let i = 0; i < sections; i++) {
    for (let j = 0; j < arches; j++) {
      const glass = i >= 5 && i <= 11 && j >= 1 && j < 7;
      const light = 0.60 + 0.38 * Math.sin(((j + 0.5) * Math.PI) / arches) + 0.10 * Math.cos(((i + 0.5) * Math.PI) / sections);
      poly([surface(i, j), surface(i + 1, j), surface(i + 1, j + 1), surface(i, j + 1)], tint(glass ? '#48616b' : col, light));
    }
  }
  if (hero) {
    hull(o, [[-1.32, -1.44], [-0.99, -1.16], [-1.13, -1.19], [-0.88, -0.65], [-1.25, -1.04], [-1.10, -1.03]], 0.516, 0.525, '#24262b');
    for (let k = 0; k < 3; k++) hull(o, [[0.64 + k * 0.23, -1.53], [0.80 + k * 0.23, -1.54], [0.63 + k * 0.23, -1.16]], 0.519, 0.526, '#f1d7ad');
    const wob = 0.045 * Math.sin(state.clock * 8);
    box(o, -1.46, -1.96, 0.055, 0.08, 0.49, 0.84 + wob, '#a1a6a5');
    box(o, -1.46, -1.96, 0.085, 0.11, 0.84 + wob, 0.90 + wob, '#ffad62');
  }
}

export function pilot(o) {
  const points = [];
  for (let i = 0; i < pilotCoords.length; i += 3) {
    points.push([
      o[0] + (pilotCoords[i] / 10000) * 1.42,
      o[1] + (pilotCoords[i + 1] / 10000) * 1.42,
      o[2] + (pilotCoords[i + 2] / 10000) * 1.42,
    ]);
  }
  for (const [a, b, c, color] of pilotFaces) {
    poly([points[a], points[b], points[c]], color);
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
