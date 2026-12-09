export const TAU = 2 * Math.PI;

export const clamp = (x, a, b) => Math.max(a, Math.min(x, b));

export const mix = (a, b, t) => a + (b - a) * t;

export const smooth = (t) => t * t * (3 - 2 * t);

let seed = 31973;

export function setSeed(nextSeed) {
  seed = nextSeed >>> 0;
}

export function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}
