import { TAU, random } from '../core/math.js';
import { state } from '../core/state.js';
import { $ } from '../ui/dom.js';

const stars = Array.from({ length: 650 }, () => [random(), random(), random()]);

export function background() {
  const { W, H } = state;
  const starSky = document.createElement('canvas');
  starSky.width = W;
  starSky.height = H;
  const n = starSky.getContext('2d');
  const base = n.createLinearGradient(0, 0, W, H);
  base.addColorStop(0, '#030b22');
  base.addColorStop(0.5, '#0b293e');
  base.addColorStop(1, '#051b23');
  n.fillStyle = base;
  n.fillRect(0, 0, W, H);
  for (const [x, y, r, col] of [
    [0.27, 0.42, 0.55, '#226ead42'],
    [0.63, 0.55, 0.37, '#228e873f'],
    [0.81, 0.58, 0.25, '#357e7538'],
  ]) {
    const h = n.createRadialGradient(x * W, y * H, 0, x * W, y * H, r * W);
    h.addColorStop(0, col);
    h.addColorStop(1, 'transparent');
    n.fillStyle = h;
    n.fillRect(0, 0, W, H);
  }
  for (const [x, y, v] of stars) {
    n.fillStyle = v > 0.8 ? '#dbfaff' : '#88c7d8';
    n.globalAlpha = 0.25 + 0.7 * v;
    const size = 0.4 + v * v * 1.6;
    n.fillRect(x * W, y * H, size, size);
    if (v > 0.985) {
      n.globalAlpha = 0.3;
      n.fillRect(x * W - 2, y * H + 0.6, 6, 0.7);
    }
  }
  state.starSky = starSky;

  const sky = document.createElement('canvas');
  sky.width = W;
  sky.height = H;
  const g = sky.getContext('2d');
  g.fillStyle = '#230c19';
  g.fillRect(0, 0, W, H);
  const cx = -W * 0.14;
  const cy = H * 0.23;
  const r = Math.min(W * 0.48, H * 0.78);
  const halo = g.createRadialGradient(cx, cy, r * 0.8, cx, cy, r * 1.65);
  halo.addColorStop(0, '#8b344d');
  halo.addColorStop(0.55, '#461528');
  halo.addColorStop(1, '#230c19');
  g.fillStyle = halo;
  g.fillRect(0, 0, W, H);
  for (const [x, y, nv] of stars) {
    g.fillStyle = 'rgba(205,231,229,' + (0.25 + nv * 0.65) + ')';
    g.fillRect(W * x, H * y, nv * 1.6 + 0.4, nv * 1.6 + 0.4);
  }
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();
  const grad = g.createLinearGradient(cx - r, cy - r, cx + r * 0.55, cy + r * 0.58);
  for (const [a, c] of [
    [0, '#ffe0b6'],
    [0.16, '#d99086'],
    [0.39, '#965266'],
    [0.68, '#632641'],
    [1, '#351326'],
  ]) {
    grad.addColorStop(a, c);
  }
  g.fillStyle = grad;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  let noise = 119;
  const rand = () => (noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 2400; i++) {
    const x = cx + (rand() * 2 - 1) * r;
    const y = cy + (rand() * 2 - 1) * r;
    g.beginPath();
    g.ellipse(x, y, (0.003 + rand() * 0.06) * r, (0.001 + rand() * 0.009) * r, -0.23, 0, TAU);
    g.fillStyle = rand() > 0.5 ? '#eabcad20' : '#040b1717';
    g.fill();
  }
  g.restore();
  g.save();
  g.translate(cx, cy);
  g.rotate(-0.25);
  for (let i = 0; i < 55; i++) {
    g.beginPath();
    g.ellipse(0, 0, r * (1.22 + i * 0.012), r * (0.115 + i * 0.002), 0, 0, Math.PI);
    g.strokeStyle = 'rgba(221,155,148,' + (0.08 + rand() * 0.18) + ')';
    g.lineWidth = 1.1;
    g.stroke();
  }
  g.restore();
  state.sky = sky;
}

export function resize() {
  state.W = innerWidth;
  state.H = innerHeight;
  const d = Math.min(devicePixelRatio || 1, 3);
  state.canvas.width = state.W * d;
  state.canvas.height = state.H * d;
  state.ctx.setTransform(d, 0, 0, d, 0, 0);
  background();
}

export function initCanvas() {
  state.canvas = $('world');
  state.ctx = state.canvas.getContext('2d');
  window.addEventListener('resize', resize);
  resize();
}

export function drawSky() {
  if (state.phase === 'garage') return;
  const { ctx, W, H, player, race, yaw, pitch, clock, sky, starSky } = state;
  const angle = TAU * player.z / race.length;
  const x = 0.022 * Math.sin(angle + yaw) + 0.004 * Math.sin(clock * 0.1);
  const y = 0.012 * Math.cos(angle + pitch) + 0.003 * Math.sin(clock * 0.08);
  ctx.drawImage(race.kind === 'orbit' ? sky : starSky, W * (x - 0.035), H * (y - 0.027), W * 1.07, H * 1.054);
}
