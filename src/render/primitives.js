import { TAU, mix } from '../core/math.js';
import { poly, tint } from './engine3d.js';

export function hull(o, outline, y0, y1, col, shrink = 0.87, xf = null) {
  let cx = 0;
  let cz = 0;
  for (const [x, z] of outline) {
    cx += x;
    cz += z;
  }
  cx /= outline.length;
  cz /= outline.length;
  const pt = xf ? (lx, ly, lz) => xf(lx, ly, lz) : (lx, ly, lz) => [o[0] + lx, o[1] + ly, o[2] + lz];
  const low = outline.map(([x, z]) => pt(x, y0, z));
  const high = outline.map(([x, z]) => pt(mix(cx, x, shrink), y1, mix(cz, z, shrink)));
  poly(high, col);
  poly(low, tint(col, 0.4));
  for (let i = 0; i < low.length; i++) {
    const j = (i + 1) % low.length;
    poly([low[i], low[j], high[j], high[i]], tint(col, 0.42 + 0.36 * Math.abs(Math.sin(i + 1))));
  }
}

export function box(o, x, z, w, l, h0, h1, col, k = 1, xf = null) {
  hull(
    o,
    [
      [x - w / 2, z - l / 2],
      [x + w / 2, z - l / 2],
      [x + w / 2, z + l / 2],
      [x - w / 2, z + l / 2],
    ],
    h0,
    h1,
    col,
    k,
    xf
  );
}

export function orb(o, x, y, z, rx, ry, rz, col, xf = null) {
  const mapPt = xf ? (lx, ly, lz) => xf(lx, ly, lz) : (lx, ly, lz) => [o[0] + lx, o[1] + ly, o[2] + lz];
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const b = a + Math.PI / 5;
    for (let j = 0; j < 10; j++) {
      const pt = (v, t) =>
        mapPt(
          x + rx * Math.cos(v) * Math.cos(t),
          y + ry * Math.sin(v),
          z + rz * Math.cos(v) * Math.sin(t)
        );
      poly(
        [pt(a, (j * TAU) / 10), pt(a, ((j + 1) * TAU) / 10), pt(b, ((j + 1) * TAU) / 10), pt(b, (j * TAU) / 10)],
        tint(col, 0.58 + 0.38 * (i / 5) + 0.14 * Math.cos(j * 0.63))
      );
    }
  }
}
