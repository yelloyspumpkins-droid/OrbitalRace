import { TAU, clamp, smooth, random } from '../core/math.js';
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
  let g = sky.getContext('2d');
  g.fillStyle = '#230c19';
  g.fillRect(0, 0, W, H);
  for (const [x, y, nv] of stars) {
    g.fillStyle = 'rgba(205,231,229,' + (0.25 + nv * 0.65) + ')';
    g.fillRect(W * x, H * y, nv * 1.6 + 0.4, nv * 1.6 + 0.4);
  }
  state.sky = sky;

  const planetSprite = document.createElement('canvas');
  planetSprite.width = planetSprite.height = 1024;
  g = planetSprite.getContext('2d');
  const cx = 512;
  const cy = 512;
  const r = 260;
  const halo = g.createRadialGradient(cx, cy, r * 0.8, cx, cy, r * 1.65);
  halo.addColorStop(0, '#8b344d');
  halo.addColorStop(0.55, '#461528bb');
  halo.addColorStop(1, '#46152800');
  g.fillStyle = halo;
  g.fillRect(0, 0, 1024, 1024);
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

  // Draw distant silhouettes once, in the planet's own reference frame.
  const shapes = [
    [[-11, -2], [2, -3], [5, -5], [6, -2], [14, 0], [5, 3], [-8, 3], [-8, 1], [-12, 1]],
    [[-14, -5], [-5, -5], [-5, -1], [-2, -1], [-2, -6], [2, -6], [2, -1], [5, -1], [5, -5], [14, -5], [14, 3], [5, 3], [5, 1], [2, 1], [2, 5], [-2, 5], [-2, 1], [-5, 1], [-5, 3], [-14, 3]],
    [[-14, 0], [-8, -3], [-4, -3], [-4, -6], [-2, -6], [-2, -3], [7, -3], [14, 0], [8, 2], [4, 2], [2, 6], [-2, 4], [-8, 3]],
    [[-5, -1], [-2, -4], [4, -3], [2, 0], [4, 2], [-2, 3]],
  ];
  for (let i = 0; i < 134; i++) {
    const a = rand() * TAU;
    const distance = r * (1.07 + 0.72 * rand());
    const x = cx + Math.cos(a) * distance;
    const y = cy + Math.sin(a) * distance * (0.64 + 0.34 * rand());
    if (Math.hypot(x - cx, y - cy) < r + 20) continue;
    const shape = shapes[i % 4];
    const scale = 0.38 + 0.78 * rand();
    g.save();
    g.translate(x, y);
    g.rotate((rand() - 0.5) * (i % 4 === 3 ? TAU : 1.4));
    g.scale(scale, scale);
    g.beginPath();
    g.moveTo(...shape[0]);
    for (const point of shape.slice(1)) g.lineTo(...point);
    g.closePath();
    const metal = g.createLinearGradient(0, -5, 0, 5);
    metal.addColorStop(0, '#b8afac');
    metal.addColorStop(0.4, '#817c86');
    metal.addColorStop(0.52, '#4b4958');
    metal.addColorStop(1, '#302f40');
    g.fillStyle = metal;
    g.fill();
    if (i % 4 !== 3) {
      g.fillStyle = '#deb29e';
      g.fillRect(1, -2, 1.8, 1.3);
    }
    g.restore();
  }
  state.planetSprite = planetSprite;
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
  const { ctx, W, H, player, race, yaw, pitch, clock, sky, planetSprite, starSky } = state;
  const angle = (TAU * player.z) / race.length;
  if (race.kind === 'orbit') {
    const turn = yaw - angle;
    const bearing = turn - Math.PI / 2;
    const offset = (((turn / TAU) * 4 % 1) + 1) % 1 * W;
    ctx.drawImage(sky, offset - W, 0, W, H);
    ctx.drawImage(sky, offset, 0, W, H);
    // Panoramic sky coordinates keep both side horizons within sight.
    const side = Math.sin(bearing);
    const ahead = Math.cos(bearing);
    const height = 0.19;
    const depth = ahead * Math.cos(pitch) - height * Math.sin(pitch);
    const up = ahead * Math.sin(pitch) + height * Math.cos(pitch);
    const azimuth = Math.atan2(side, depth);
    const elevation = Math.atan2(up, Math.hypot(side, depth));
    const x = W * (0.5 + (0.54 * azimuth) / (Math.PI / 2));
    const y = H * 0.57 - elevation * Math.min(H * 0.91, W * 1.06);
    const size = Math.min(W * 0.94, H * 1.52);
    if (angle >= TAU * 0.25 && angle <= TAU * 0.5) {
      const b = turn + (170 * Math.PI) / 180;
      const alt = 0.24;
      const forward = Math.cos(b) * Math.cos(pitch) - alt * Math.sin(pitch);
      const vertical = Math.cos(b) * Math.sin(pitch) + alt * Math.cos(pitch);
      // A tiny world-anchored violet planet at 170 degrees right from the starting view.
      const px = W * (0.5 + (0.49 * Math.atan2(Math.sin(b), forward)) / (Math.PI / 2));
      const py = H * 0.57 - Math.atan2(vertical, Math.hypot(Math.sin(b), forward)) * Math.min(H * 0.91, W * 1.06);
      const r = clamp(Math.min(W, H) * 0.017, 8, 19);
      const fadeIn = smooth(clamp((angle / TAU - 0.25) / 0.032, 0, 1));
      const fadeOut = smooth(clamp((0.5 - angle / TAU) / 0.041, 0, 1));
      ctx.save();
      ctx.globalAlpha = 0.82 * fadeIn * fadeOut;
      const aura = ctx.createRadialGradient(px, py, r * 0.28, px, py, r * 2.6);
      aura.addColorStop(0, 'rgba(107,80,150,.11)');
      aura.addColorStop(0.55, 'rgba(83,57,115,.045)');
      aura.addColorStop(1, 'rgba(50,34,89,0)');
      ctx.fillStyle = aura;
      ctx.fillRect(px - r * 2.6, py - r * 2.6, r * 5.2, r * 5.2);
      const shade = ctx.createRadialGradient(px - r * 0.43, py - r * 0.40, r * 0.06, px + r * 0.34, py + r * 0.29, r * 1.15);
      shade.addColorStop(0, '#ae9abf');
      shade.addColorStop(0.30, '#88739e');
      shade.addColorStop(0.68, '#514064');
      shade.addColorStop(1, '#241d38');
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, TAU);
      ctx.fill();
      ctx.lineWidth = Math.max(0.5, r * 0.045);
      ctx.strokeStyle = 'rgba(115,92,149,.23)';
      ctx.stroke();
      ctx.restore();
    }
    if (x + size / 2 > 0 && x - size / 2 < W) ctx.drawImage(planetSprite, x - size / 2, y - size / 2, size, size);
    return;
  }
  const x = 0.022 * Math.sin(angle + yaw) + 0.004 * Math.sin(clock * 0.1);
  const y = 0.012 * Math.cos(angle + pitch) + 0.003 * Math.sin(clock * 0.08);
  ctx.drawImage(starSky, W * (x - 0.035), H * (y - 0.027), W * 1.07, H * 1.054);
}
