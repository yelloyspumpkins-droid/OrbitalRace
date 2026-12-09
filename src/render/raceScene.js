import { TAU, clamp, mix, smooth } from '../core/math.js';
import { state } from '../core/state.js';
import { LANE, LEVEL, FORK_AT } from '../data/constants.js';
import { forkOffset } from '../game/physics.js';
import { cameraAt, project, poly, paint, line } from './engine3d.js';
import { hull, box } from './primitives.js';
import { ship, rivalShip } from './models.js';

const wreckageCache = new WeakMap();

export function forkPoint(x, y, distance, branch) {
  const { race, player } = state;
  const current = race.branch || 'large';
  const slope = (current === 'small' ? 0.28 : -0.18) * clamp((player.z - FORK_AT) / 120, 0, 1);
  const c = 1 / Math.hypot(1, slope);
  const dx = forkOffset(player.z + distance, branch) - forkOffset(player.z, current);
  return [x + (dx - slope * distance) * c, y, (distance + slope * dx) * c];
}

export function ringPoint(x, y, distance) {
  const { race } = state;
  if (race.kind === 'fork') return forkPoint(x, y, distance, race.branch || 'large');
  if (race.kind !== 'orbit') return [x, y, distance];
  const radius = race.length / TAU;
  const angle = distance / radius;
  return [radius - (radius - x) * Math.cos(angle), y, (radius - x) * Math.sin(angle)];
}

export function drawForkSigns() {
  const { player, ctx, W, focal } = state;
  for (const z of [FORK_AT, FORK_AT - 1000]) {
    const d = z - player.z;
    if (d < -18 || d > 750) continue;
    const q = project(ringPoint(0, 8, d));
    if (!q) continue;
    const width = Math.min(
      W * 0.78,
      Math.max(Math.min(360, W * 0.62) * smooth(clamp((750 - d) / 350, 0, 1)), (49 * focal) / q[2])
    );
    ctx.save();
    ctx.translate(q[0], q[1]);
    ctx.scale(width / 500, width / 500);
    ctx.fillStyle = 'rgba(3,40,55,.91)';
    ctx.strokeStyle = '#6cfff0';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#45ecd8';
    ctx.shadowBlur = 6;
    ctx.fillRect(-250, -140, 500, 140);
    ctx.strokeRect(-250, -140, 500, 140);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#aafff5';
    ctx.font = 'bold 19px monospace';
    ctx.fillText(z === FORK_AT ? 'РАЗВИЛКА 32   /   СЪЕЗД' : 'РАЗВИЛКА 32   /   ЧЕРЕЗ 1 КМ', 0, -112);
    ctx.fillStyle = 'white';
    ctx.font = 'bold 27px Arial';
    ctx.fillText('↖  Колонии', -125, -69);
    ctx.fillText('Палисадники  ↗', 123, -69);
    ctx.font = '20px Arial';
    ctx.fillText('9 полос · 30 км', -125, -28);
    ctx.fillText('Крайняя правая · 15 км', 120, -28);
    ctx.restore();
  }
}

export function drawGate() {
  const { player, race, ctx, focal } = state;
  const dz = (player.z < race.length / 2 ? 0 : race.length) - player.z;
  if (Math.abs(dz) > 800) return;
  const point = (x, y) => ringPoint(x, y, dz);
  for (const x of [-13.2, 13.2]) {
    line(point(x, -9), point(x, 9), '#adff8a', 3);
    for (let y = -9; y < 9; y += 1.5) line(point(x, y), point(x - 0.45 * Math.sign(x), y), '#f2ffdd', 2);
  }
  for (let k = -13; k < 13; k++) line(point(k, 9), point(k + 1, 9), k % 2 ? '#baff80' : '#384853', 4);
  const label = project(point(0, 10));
  if (label && label[2] < 170) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold ' + clamp((focal / label[2]) * 0.8, 12, 26) + 'px monospace';
    ctx.fillStyle = '#d9ffc0';
    ctx.fillText(race.kind === 'orbit' ? 'СТАРТ / ФИНИШ' : dz <= 0 ? 'СТАРТ' : 'ФИНИШ', label[0], label[1]);
    ctx.restore();
  }
}

export function drawFields() {
  const { race, player, ctx, focal } = state;
  for (const field of race.fields) {
    const distance = field.z - player.z;
    if (distance < -70 || distance > 1500) continue;
    const x = (field.col + 0.5) * LANE;
    const y = (field.row + 0.5) * LEVEL;
    const halfX = LANE;
    const halfY = LANE;
    let parts = wreckageCache.get(field);
    if (!parts) {
      let s = field.seed;
      const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
      parts = Array.from({ length: 66 }, (_, i) => ({
        x: (r() * 2 - 1) * (halfX - 0.7),
        y: (r() * 2 - 1) * (halfY - 0.5),
        z: (r() - 0.5) * 40,
        w: 0.9 + r() * 2.15,
        h: 0.55 + r() * 1.22,
        angle: r() * TAU,
        kind: i % 6,
      }));
      wreckageCache.set(field, parts);
    }
    const at = (u, v, d) => ringPoint(x + u, y + v, distance + d);
    if (distance < 550) {
      for (const part of parts) {
        const o = at(part.x, part.y, part.z);
        const w = part.w;
        const h = part.h;
        if (part.kind === 0) {
          hull(o, [[-w, -h], [w, -h], [w * 0.34, h * 1.7], [-w * 0.5, h]], -0.16, 0.17, '#956453');
          box(o, 0, 0, w * 0.62, h * 0.86, 0.18, 0.36, '#4e6071');
        } else if (part.kind < 4) {
          const a = part.angle;
          const c = Math.cos(a) * w;
          const t = Math.sin(a) * w;
          poly(
            [
              [o[0] - c, o[1] - t, o[2]],
              [o[0] + c, o[1] + t, o[2] + 0.2],
              [o[0] + c - h, o[1] + t + h, o[2] + 0.42],
              [o[0] - c - h, o[1] - t + h, o[2] + 0.1],
            ],
            part.kind === 1 ? '#c09d83' : '#778591'
          );
        } else {
          const q = project(o);
          if (q) {
            ctx.fillStyle = '#c8b2ac99';
            ctx.fillRect(q[0], q[1], clamp((focal * 0.15) / q[2], 1, 5), clamp((focal * 0.15) / q[2], 1, 5));
          }
        }
      }
    }
    ctx.save();
    ctx.shadowBlur = 9;
    ctx.shadowColor = '#39ff75';
    for (let side = 0; side < 4; side++) {
      for (let j = 0; j < 13; j++) {
        const t = j / 13;
        const u = side === 0 ? -halfX + 2 * halfX * t : side === 1 ? halfX : side === 2 ? halfX - 2 * halfX * t : -halfX;
        const v = side === 0 ? -halfY : side === 1 ? -halfY + 2 * halfY * t : side === 2 ? halfY : halfY - 2 * halfY * t;
        const q = project(at(u, v, -21));
        if (!q) continue;
        ctx.beginPath();
        ctx.arc(q[0], q[1], clamp((0.10 * focal) / q[2], 1.2, 6), 0, TAU);
        ctx.fillStyle = '#83ff94';
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

export function drawTrails() {
  const { ctx, player, bots, race, trails, focal } = state;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighter';
  [player, ...bots].forEach((v, i) => {
    if (Math.abs(v.z - player.z) > 600 || v.v < 1) return;
    const history = trails[i] || [];
    const samples = history.concat([[v.x * LANE, v.y * LEVEL, v.z, race.time]]);
    for (const side of [-1, 1]) {
      let prev;
      for (const [x, y, z, time] of samples) {
        const p = project(ringPoint(x + side * 1.31, y + (i ? 0.1 : 0.39), z - player.z - (i ? 2.51 : 2.44)));
        if (p && prev) {
          const opacity = clamp(1 - (race.time - time) / 0.53, 0, 1);
          const width = clamp((focal * 0.14) / p[2], 0.5, 9);
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(p[0], p[1]);
          ctx.lineWidth = width * 3;
          ctx.strokeStyle = 'rgba(34,235,213,' + opacity * 0.18 + ')';
          ctx.stroke();
          ctx.lineWidth = width;
          ctx.strokeStyle = 'rgba(134,255,240,' + opacity * 0.85 + ')';
          ctx.stroke();
        }
        prev = p;
      }
    }
  });
  ctx.restore();
}

export function drawDebrisBlast(x, y) {
  const { elapsed, particles, focal, ctx } = state;
  const t = elapsed;
  const origin = project([x, y, 0]);
  if (!origin || !particles[0]?.spark || t > 1.45) return;
  const unit = focal / origin[2];
  const r = unit * (0.4 + 4 * Math.sqrt(t));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const fire = ctx.createRadialGradient(origin[0], origin[1], 0, origin[0], origin[1], r);
  fire.addColorStop(0, '#fff6c0');
  fire.addColorStop(0.28, '#ffb125');
  fire.addColorStop(0.68, '#f84b1644');
  fire.addColorStop(1, '#ff300000');
  ctx.globalAlpha = Math.max(0, 1 - t / 0.82);
  ctx.fillStyle = fire;
  ctx.fillRect(origin[0] - r, origin[1] - r, 2 * r, 2 * r);
  ctx.globalAlpha = Math.max(0, 1 - t / 0.58);
  ctx.strokeStyle = '#ffaf68';
  ctx.lineWidth = Math.max(1, unit * 0.065);
  ctx.beginPath();
  ctx.arc(origin[0], origin[1], (0.4 + t * 9) * unit, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = Math.max(0, 1 - t / 1.45);
  ctx.lineWidth = 2;
  for (const p of particles) {
    const a = project([x + p.vx * t, y + p.vy * t, p.vz * t]);
    const u = Math.max(0, t - 0.06);
    const b = project([x + p.vx * u, y + p.vy * u, p.vz * u]);
    if (a && b) {
      ctx.strokeStyle = p.c;
      ctx.beginPath();
      ctx.moveTo(...b.slice(0, 2));
      ctx.lineTo(...a.slice(0, 2));
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function raceScene() {
  const { player, race, bots, particles, phase, elapsed, yaw, pitch, zoom, W, H, ctx, focal } = state;
  const px = player.x * LANE;
  const py = player.y * LEVEL;
  cameraAt([px, py + 0.9, 2], 11 * zoom, yaw, pitch, W * 0.5, H * 0.57, Math.min(H * 0.91, W * 1.06));
  const offset = player.z % 1.6;
  const track = ringPoint;
  for (const branch of race.kind === 'fork' ? ['large', 'small'] : ['large']) {
    if (race.branch && branch !== race.branch && player.z >= FORK_AT + 1000) continue;
    for (let j = -1; j <= 1; j++) {
      const intensity = Math.max(0, 1 - Math.abs(player.y - j));
      const color = j === -1 ? '115,187,248' : j === 1 ? '191,147,239' : '123,245,207';
      for (let k = -1.5; k <= 1.5; k++) {
        let prev = null;
        for (let n = -60; n <= 490; n++) {
          const z = n * 1.6 - offset;
          const worldZ = player.z + z;
          if (race.kind === 'fork' && ((branch === 'small' && worldZ >= FORK_AT && j !== 0) || (branch === 'small' && worldZ < FORK_AT))) {
            prev = null;
            continue;
          }
          const p = project(race.kind === 'fork' ? forkPoint(k * LANE, j * LEVEL - 1.5, z, branch) : track(k * LANE, j * LEVEL - 1.5, z));
          if (!p) {
            prev = null;
            continue;
          }
          const [x, y, d] = p;
          if (prev && x > -30 && x < W + 30 && y > -30 && y < H + 30) {
            const fade = Math.min(1, 200 / d);
            const w = clamp((focal * 0.052) / d, 0.42, 4);
            ctx.beginPath();
            ctx.moveTo(mix(prev[0], x, 0.20), mix(prev[1], y, 0.20));
            ctx.lineTo(x, y);
            ctx.strokeStyle = 'rgba(' + color + ',' + fade * (0.14 + 0.81 * intensity) + ')';
            ctx.lineWidth = w * (1 + intensity * 0.7);
            ctx.stroke();
          }
          prev = p;
        }
      }
    }
  }
  if (race.kind === 'fork') drawForkSigns();
  drawGate();
  drawFields();
  drawTrails();
  for (let i = 0; i < bots.length; i++) {
    const b = bots[i];
    const z = b.z - player.z;
    if (Math.abs(z) < 800) rivalShip(track(b.x * LANE, b.y * LEVEL, z), i % 3);
  }
  if (phase !== 'wreck') {
    ship([px, py, 0]);
  } else {
    for (const q of particles) {
      const t = elapsed;
      const pos = [px + q.vx * t, py + q.vy * t, q.vz * t];
      box(pos, 0, 0, q.size, q.size * 0.7, 0, q.size * 0.4, q.c);
    }
  }
  paint();
  if (phase === 'wreck') drawDebrisBlast(px, py);
  if (phase === 'wreck' && elapsed < 0.4) {
    ctx.fillStyle = 'rgba(255,182,113,' + 0.48 * (1 - elapsed / 0.4) + ')';
    ctx.fillRect(0, 0, W, H);
  }
}
