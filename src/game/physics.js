import { TAU, clamp, mix, smooth, random } from '../core/math.js';
import {
  LANE,
  LEVEL,
  FORK_AT,
  GUARD_RADIUS,
  GUARD_AXIS_Y,
  BARRIER_MARGIN,
  CORRIDOR_HALF_X,
  CORRIDOR_HALF_Y,
  SMALL_CORRIDOR_HALF_Y,
} from '../data/constants.js';

// Physical profiles follow the same order as colors and rivalShip geometry.
const makeProfile = (mass, kmh, accelerationTime, straightTime, diagonalTime) =>
  Object.freeze({
    mass: mass * 1000,
    maxSpeed: kmh / 3.6,
    accelerationTime,
    straightTime,
    diagonalTime,
  });

export const playerProfile = makeProfile(15, 900, 30, 1, 1.5);

export const rivalProfiles = Object.freeze([
  makeProfile(17, 807, 20, 1.3, 1.9),
  makeProfile(14, 880, 27, 0.8, 1.5),
  makeProfile(13.5, 910, 35, 1.1, 1.7),
]);

export function profile(v, player = null, bots = []) {
  if (player && v === player) return playerProfile;
  return rivalProfiles[v.profileIndex ?? Math.max(0, bots.indexOf(v)) % 3] || rivalProfiles[0];
}

export function rivalCruise(b, race, player = null, bots = []) {
  const p = profile(b, player, bots);
  if (race.kind === 'highway') {
    return Math.min(p.maxSpeed, (b.cruise ?? b.v) * (1 + 0.10 * Math.sin(race.time * 0.085 + (b.pulse ?? 0))));
  }
  return b.isAce ? p.maxSpeed * 1.18 : p.maxSpeed;
}

export function vehicle(x, y, z) {
  return { x, y, z, v: 0, vx: 0, vy: 0, col: x, row: y, move: null, cool: 0, next: 3 + random() * 4 };
}

export function shift(v, dx, dy, race, vehicleProfile = playerProfile) {
  if (v.move || v.cool > 0) return;
  const x = clamp(v.col + Math.sign(dx), -1, 1);
  const y = race?.kind === 'fork' && race.branch === 'small' ? 0 : clamp(v.row + Math.sign(dy), -1, 1);
  if (x === v.col && y === v.row) return;
  const diagonal = x !== v.col && y !== v.row;
  const loss = diagonal ? 0.10 : y === v.row && v.row === -1 ? 0.06 : 0;
  v.move = {
    loss,
    x0: v.x,
    y0: v.y,
    x,
    y,
    t: 0,
    d: diagonal ? vehicleProfile.diagonalTime : vehicleProfile.straightTime,
  };
  v.col = x;
  v.row = y;
}

export function stepMove(v, dt, cooldownSeconds = 0.25) {
  v.cool = Math.max(0, v.cool - dt);
  const m = v.move;
  if (!m) return;
  m.t += dt;
  const f = smooth(Math.min(1, m.t / m.d));
  v.x = mix(m.x0, m.x, f);
  v.y = mix(m.y0, m.y, f);
  if (m.t + 1e-9 >= m.d) {
    v.move = null;
    v.cool = cooldownSeconds;
  }
}

export function stepFreeMove(v, steerX, steerY, dt, race, reactionSeconds = 0.24, maneuverBoost = 1) {
  let sx = clamp(steerX, -1, 1);
  let sy = clamp(steerY, -1, 1);
  const mag = Math.hypot(sx, sy);
  if (mag > 1) {
    sx /= mag;
    sy /= mag;
  }
  const maxRate = 1.35 * maneuverBoost;
  const baseResponse = clamp(5.5 + (0.24 - reactionSeconds) * 18, 5.5, 11);
  const response = race?.kind === 'duel' ? baseResponse * 0.58 : baseResponse;
  const blend = 1 - Math.exp(-response * dt);
  v.vx = mix(v.vx ?? 0, sx * maxRate, blend);
  v.vy = mix(v.vy ?? 0, sy * maxRate, blend);
  if (Math.abs(v.vx) < 1e-4 && sx === 0) v.vx = 0;
  if (Math.abs(v.vy) < 1e-4 && sy === 0) v.vy = 0;

  v.x += v.vx * dt;
  v.y += v.vy * dt;

  // Gentle vertical guide when first entering the single-tier small fork branch.
  if (race?.kind === 'fork' && race.branch === 'small' && v.z < FORK_AT + 180 && sy === 0) {
    v.y = mix(v.y, 0, 1 - Math.exp(-3 * dt));
  }

  v.col = Math.round(v.x);
  v.row = Math.round(v.y);
}

export function hitsBarrier(v, race) {
  const px = v.x * LANE;
  const py = v.y * LEVEL;
  if (race?.kind === 'orbit' || race?.kind === 'duel') {
    return Math.hypot(px, py - GUARD_AXIS_Y) >= GUARD_RADIUS - BARRIER_MARGIN;
  }
  const maxY =
    race?.kind === 'fork' && race.branch === 'small' && v.z >= FORK_AT + 180
      ? SMALL_CORRIDOR_HALF_Y
      : CORRIDOR_HALF_Y;
  return Math.abs(px) >= CORRIDOR_HALF_X || Math.abs(py) >= maxY;
}

export function resolveBarrierHit(v, race) {
  if (race?.kind !== 'orbit' && race?.kind !== 'duel') return false;
  if (!hitsBarrier(v, race)) return false;
  const px = v.x * LANE;
  const py = v.y * LEVEL;
  const dy = py - GUARD_AXIS_Y;
  const dist = Math.hypot(px, dy) || 1;
  const nx = px / dist;
  const ny = dy / dist;
  const safeR = GUARD_RADIUS - BARRIER_MARGIN - 0.12;
  v.x = (nx * safeR) / LANE;
  v.y = (GUARD_AXIS_Y + ny * safeR) / LEVEL;
  const vxM = (v.vx ?? 0) * LANE;
  const vyM = (v.vy ?? 0) * LEVEL;
  const out = vxM * nx + vyM * ny;
  if (out > 0) {
    v.vx = (vxM - out * 1.15 * nx) / LANE;
    v.vy = (vyM - out * 1.15 * ny) / LEVEL;
  }
  v.col = Math.round(v.x);
  v.row = Math.round(v.y);
  return true;
}

export function advance(v, target, accel, decel, dt) {
  const previous = v.v;
  const drive = v.driveSpeed ?? previous;
  v.driveSpeed = clamp(target, Math.max(0, drive - decel * dt), drive + accel * dt);
  const m = v.move;
  let loss = 0;
  if (m) {
    const fraction = clamp((m.t + dt) / m.d, 0, 1);
    const depth = m.loss ?? (m.x !== m.x0 && m.y !== m.y0 ? 0.10 : m.y === m.y0 && m.y === -1 ? 0.06 : 0);
    loss = depth * smooth(Math.min(1, fraction / 0.18, (1 - fraction) / 0.18));
  } else if (v.vx || v.vy) {
    const lat = clamp(Math.hypot(v.vx ?? 0, v.vy ?? 0) / 1.35, 0, 1);
    const diag = v.vx && v.vy ? 0.08 : 0.04;
    loss = diag * lat;
  }
  v.v = v.driveSpeed * (1 - loss);
  v.z += (previous + v.v) * 0.5 * dt;
}

export function forkOffset(z, branch) {
  const d = Math.max(0, z - FORK_AT);
  const bend = d < 120 ? (d * d) / 240 : d - 60;
  return (branch === 'small' ? 0.28 : -0.18) * bend;
}

export function duelOffset(z) {
  const ramp = clamp(z / 400, 0, 1);
  const dx = ramp * (32 * Math.sin(z * 0.0024) + 16 * Math.sin(z * 0.0059 + 1.1) + 8 * Math.cos(z * 0.0117));
  const dy = ramp * (14 * Math.sin(z * 0.0032 + 0.7) + 7 * Math.cos(z * 0.0075));
  return [dx, dy];
}

export function starOffset(z) {
  const ramp = clamp(z / 380, 0, 1);
  const dx = ramp * (58 * Math.sin(z * 0.0011 + 0.4) + 32 * Math.sin(z * 0.0024 + 1.7) + 14 * Math.cos(z * 0.0048));
  const dy = ramp * (24 * Math.sin(z * 0.0014 + 1.2) + 11 * Math.cos(z * 0.0031));
  return [dx, dy];
}

export function makeFields(length, rng = Math.random) {
  if (length !== 15000) return [];
  return [1950, 5100, 8550, 12000].map((start) => ({
    z: Math.round(start + rng() * 1000),
    col: rng() < 0.5 ? -1 : 0,
    row: rng() < 0.5 ? -1 : 0,
    seed: Math.floor(rng() * 2147483647),
  }));
}

export function insideField(v, f) {
  return Math.abs(v.x - f.col - 0.5) < 1 && Math.abs(v.y - f.row - 0.5) < 1;
}

export function traffic() {
  return Array.from({ length: 30 }, (_, i) => {
    const cell = i % 9;
    const z = 100 + (i + random() * 0.7) * 1300;
    const b = vehicle((cell % 3) - 1, Math.floor(cell / 3) - 1, z);
    b.profileIndex = i % 3;
    b.cruise = 50 + random() * 125;
    b.v = b.cruise;
    b.pulse = random() * TAU;
    return b;
  });
}

export function makeMeteorZones(kind, length, rng = Math.random) {
  if (kind === 'orbit') return [];
  const zones = [];
  let cursor = 950 + rng() * 450;
  const maxZ = length - 750;
  while (cursor < maxZ) {
    if (kind !== 'fork' || Math.abs(cursor - FORK_AT) > 240) {
      zones.push({
        z: Math.round(cursor),
        dirX: rng() < 0.5 ? 1 : -1,
        dirY: rng() < 0.5 ? 1 : -1,
        triggered: false,
        seed: Math.floor(rng() * 2147483647),
      });
    }
    cursor += 1100 + rng() * 750;
  }
  return zones;
}

export function spawnMeteorSalvo(zone, race, playerZ, playerV) {
  const smallBranch = race?.kind === 'fork' && race.branch === 'small';
  const speed = Math.max(playerV || 0, 165);
  const tCross = clamp((zone.z - playerZ) / speed, 1.8, 4.4);
  return [0, 1, 2].map((k) => {
    const tHit = tCross + (k - 1) * 0.24;
    const vx = zone.dirX * (7.2 + k * 0.45);
    const vy = zone.dirY * (smallBranch ? 10.5 + k * 0.5 : 15.5 + k * 0.7);
    const vz = -46 - k * 4.5;
    const tx = (k - 1) * 4.5 * zone.dirX;
    const ty = (k - 1) * (smallBranch ? 1.8 : 4.6) * zone.dirY;
    const tz = zone.z + (k - 1) * 22;
    const x = tx - vx * tHit;
    const y = ty - vy * tHit;
    const z = tz - vz * tHit;
    return {
      x,
      y,
      z,
      vx,
      vy,
      vz,
      dirX: zone.dirX,
      dirY: zone.dirY,
      rot: ((zone.seed + k * 97) % 628) / 100,
      spin: (k % 2 === 0 ? 1 : -1) * (2.2 + k * 0.5),
      size: 1.45 + (k === 1 ? 0.25 : 0),
      trail: [[x, y, z]],
      life: 0,
      maxLife: tHit + 2.8,
    };
  });
}

export function makeBoostPads(kind, length, rng = Math.random) {
  if (kind === 'orbit') return [];
  const pads = [];
  let cursor = 2400;
  const maxZ = length - 1400;
  while (cursor < maxZ) {
    if (kind !== 'fork' || Math.abs(cursor - FORK_AT) > 260) {
      const col = Math.floor(rng() * 3) - 1;
      const row = kind === 'fork' && cursor > FORK_AT ? 0 : Math.floor(rng() * 3) - 1;
      pads.push({
        z: Math.round(cursor),
        x: col * LANE * 0.85,
        y: row * LEVEL * 0.85,
        w: 4.8,
        h: 3.2,
        triggered: false,
      });
    }
    cursor += 3400 + Math.round(rng() * 900);
  }
  return pads;
}

export function makeIonZones(kind, length, rng = Math.random) {
  if (kind !== 'orbit' || length < 60000) return [];
  const zones = [];
  for (let i = 0; i < 6; i++) {
    zones.push({
      z: Math.round(5200 + i * 9200 + rng() * 1400),
      len: 700,
      dirX: i % 2 === 0 ? 1 : -1,
      strength: 0.42,
    });
  }
  return zones;
}

export function makeDynamicEvents(kind, length, rng = Math.random) {
  const magnetic = [];
  const turbulence = [];
  if (kind !== 'orbit') {
    for (let z = 3200; z < length - 1200; z += 3800 + Math.round(rng() * 700)) {
      if (kind === 'fork' && Math.abs(z - FORK_AT) < 320) continue;
      magnetic.push({ z: Math.round(z), len: 220, triggered: false });
    }
  }
  if (kind === 'orbit' || kind === 'duel') {
    for (let z = 2600; z < length - 1200; z += 4300 + Math.round(rng() * 900)) {
      turbulence.push({ z: Math.round(z), len: 260, strength: 0.42 });
    }
  }
  return { magnetic, turbulence };
}


