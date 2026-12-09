import { TAU, clamp, mix, smooth, random } from '../core/math.js';
import { LANE, LEVEL, FORK_AT } from '../data/constants.js';

export function vehicle(x, y, z) {
  return { x, y, z, v: 0, col: x, row: y, move: null, cool: 0, next: 3 + random() * 4 };
}

export function shift(v, dx, dy, race) {
  if (v.move || v.cool > 0) return;
  const x = clamp(v.col + Math.sign(dx), -1, 1);
  const y = race?.kind === 'fork' && race.branch === 'small' ? 0 : clamp(v.row + Math.sign(dy), -1, 1);
  if (x === v.col && y === v.row) return;
  const diagonal = x !== v.col && y !== v.row;
  const loss = diagonal ? 0.10 : (y === v.row && v.row === -1 ? 0.06 : 0);
  v.move = {
    loss,
    x0: v.x,
    y0: v.y,
    x,
    y,
    t: 0,
    d: diagonal ? 1.5 : 1,
  };
  v.col = x;
  v.row = y;
}

export function stepMove(v, dt, isPlayer = false) {
  v.cool = Math.max(0, v.cool - dt);
  const m = v.move;
  if (!m) return;
  m.t += dt;
  const f = smooth(Math.min(1, m.t / m.d));
  v.x = mix(m.x0, m.x, f);
  v.y = mix(m.y0, m.y, f);
  if (m.t + 1e-9 >= m.d) {
    v.move = null;
    v.cool = isPlayer ? 0.24 : 0.25;
  }
}

export function advance(v, target, accel, decel, dt) {
  const previous = v.v;
  const drive = v.driveSpeed ?? previous;
  v.driveSpeed = clamp(target, Math.max(0, drive - decel * dt), drive + accel * dt);
  const m = v.move;
  let loss = 0;
  if (m) {
    const fraction = clamp((m.t + dt) / m.d, 0, 1);
    const depth = m.loss ?? (m.x !== m.x0 && m.y !== m.y0 ? 0.10 : (m.y === m.y0 && m.y === -1 ? 0.06 : 0));
    loss = depth * smooth(Math.min(1, fraction / 0.18, (1 - fraction) / 0.18));
  }
  v.v = v.driveSpeed * (1 - loss);
  v.z += (previous + v.v) * 0.5 * dt;
}

export function forkOffset(z, branch) {
  const d = Math.max(0, z - FORK_AT);
  const bend = d < 120 ? (d * d) / 240 : d - 60;
  return (branch === 'small' ? 0.28 : -0.18) * bend;
}

export function makeFields(length, rng = Math.random) {
  if (length !== 10000) return [];
  return [0, 1].map((i) => ({
    z: Math.round((i ? 6000 : 2600) + rng() * 2000),
    col: rng() < 0.5 ? -1 : 0,
    row: rng() < 0.5 ? -1 : 0,
    seed: Math.floor(rng() * 2147483647),
  }));
}

export function insideField(v, f) {
  return Math.abs(v.x - f.col - 0.5) < 1.04 && Math.abs((v.y - f.row - 0.5) * LEVEL) < LANE + 0.35;
}

export function traffic() {
  return Array.from({ length: 30 }, (_, i) => {
    const cell = i % 9;
    const z = 100 + (i + random() * 0.7) * 650;
    const b = vehicle((cell % 3) - 1, Math.floor(cell / 3) - 1, z);
    b.cruise = 50 + random() * 125;
    b.v = b.cruise;
    b.pulse = random() * TAU;
    return b;
  });
}
