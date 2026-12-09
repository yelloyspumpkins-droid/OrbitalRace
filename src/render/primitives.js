import { TAU, mix } from '../core/math.js';
import { poly, tint } from './engine3d.js';

export function hull(o, outline, y0, y1, col, shrink = 0.87) {
  let cx = 0;
  let cz = 0;
  for (const [x, z] of outline) {
    cx += x;
    cz += z;
  }
  cx /= outline.length;
  cz /= outline.length;
  const low = outline.map(([x, z]) => [o[0] + x, o[1] + y0, o[2] + z]);
  const high = outline.map(([x, z]) => [o[0] + mix(cx, x, shrink), o[1] + y1, o[2] + mix(cz, z, shrink)]);
  poly(high, col);
  poly(low, tint(col, 0.4));
  for (let i = 0; i < low.length; i++) {
    const j = (i + 1) % low.length;
    poly([low[i], low[j], high[j], high[i]], tint(col, 0.42 + 0.36 * Math.abs(Math.sin(i + 1))));
  }
}

export function box(o, x, z, w, l, h0, h1, col, k = 1) {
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
    k
  );
}

export function orb(o, x, y, z, rx, ry, rz, col) {
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const b = a + Math.PI / 5;
    for (let j = 0; j < 10; j++) {
      const pt = (v, t) => [
        o[0] + x + rx * Math.cos(v) * Math.cos(t),
        o[1] + y + ry * Math.sin(v),
        o[2] + z + rz * Math.cos(v) * Math.sin(t),
      ];
      poly(
        [pt(a, (j * TAU) / 10), pt(a, ((j + 1) * TAU) / 10), pt(b, ((j + 1) * TAU) / 10), pt(b, (j * TAU) / 10)],
        tint(col, 0.58 + 0.38 * (i / 5) + 0.14 * Math.cos(j * 0.63))
      );
    }
  }
}
