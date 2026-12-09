import { TAU, clamp, smooth, random } from '../core/math.js';
import { state } from '../core/state.js';
import { $ } from '../ui/dom.js';

const stars = Array.from({ length: 950 }, () => [random(), random(), random(), random()]);

// 3D deep-space streaming star particles (inspired by the warp-dust opening in the reference video).
const streamStars = Array.from({ length: 140 }, (_, i) => {
  const angle = random() * TAU;
  const radius = 0.08 + Math.pow(random(), 0.72) * 1.15;
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
    z: random(),
    hue: i % 9 === 0 ? '#7dd3fc' : i % 13 === 0 ? '#fde68a' : i % 17 === 0 ? '#f0abfc' : '#ffffff',
    size: 0.6 + random() * 1.4,
  };
});

function makeRand(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function drawFlare(g, x, y, len, color, alpha = 0.85) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = alpha;
  const h = g.createLinearGradient(x - len, y, x + len, y);
  h.addColorStop(0, 'transparent');
  h.addColorStop(0.5, color);
  h.addColorStop(1, 'transparent');
  g.fillStyle = h;
  g.fillRect(x - len, y - 1, len * 2, 2);
  const v = g.createLinearGradient(x, y - len * 1.4, x, y + len * 1.4);
  v.addColorStop(0, 'transparent');
  v.addColorStop(0.5, color);
  v.addColorStop(1, 'transparent');
  g.fillStyle = v;
  g.fillRect(x - 1, y - len * 1.4, 2, len * 2.8);
  const core = g.createRadialGradient(x, y, 0, x, y, len * 0.35);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.35, color);
  core.addColorStop(1, 'transparent');
  g.fillStyle = core;
  g.beginPath();
  g.arc(x, y, len * 0.35, 0, TAU);
  g.fill();
  g.restore();
}

function buildBlueExoplanet() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const cx = 512;
  const cy = 512;
  const r = 275;
  const rand = makeRand(119);

  // Electric ultraviolet & cyan atmospheric halo.
  const halo = g.createRadialGradient(cx, cy, r * 0.84, cx, cy, r * 1.72);
  halo.addColorStop(0, 'rgba(56, 224, 255, 0.72)');
  halo.addColorStop(0.28, 'rgba(37, 99, 235, 0.38)');
  halo.addColorStop(0.58, 'rgba(124, 58, 237, 0.18)');
  halo.addColorStop(1, 'rgba(12, 10, 38, 0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 1024, 1024);

  // Planet body.
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();

  const base = g.createRadialGradient(cx + r * 0.36, cy - r * 0.28, r * 0.08, cx - r * 0.15, cy + r * 0.18, r * 1.28);
  base.addColorStop(0, '#7df4ff');
  base.addColorStop(0.24, '#1d8cf8');
  base.addColorStop(0.54, '#0c2764');
  base.addColorStop(0.8, '#080e2b');
  base.addColorStop(1, '#02040d');
  g.fillStyle = base;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  // Bioluminescent electric-blue surface fissures & storm bands.
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 42; i++) {
    const a = rand() * TAU;
    const dist = Math.sqrt(rand()) * r * 0.88;
    const px = cx + Math.cos(a) * dist;
    const py = cy + Math.sin(a) * dist;
    const rx = (0.04 + rand() * 0.15) * r;
    const ry = (0.015 + rand() * 0.05) * r;
    const glow = g.createRadialGradient(px, py, 0, px, py, rx);
    glow.addColorStop(0, rand() > 0.3 ? 'rgba(64, 235, 255, 0.34)' : 'rgba(139, 92, 246, 0.28)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.save();
    g.translate(px, py);
    g.rotate(rand() * TAU);
    g.scale(1, ry / rx);
    g.fillStyle = glow;
    g.beginPath();
    g.arc(0, 0, rx, 0, TAU);
    g.fill();
    g.restore();
  }
  g.globalCompositeOperation = 'source-over';

  // Fine rocky crater/ridge texture.
  for (let i = 0; i < 1600; i++) {
    const x = cx + (rand() * 2 - 1) * r;
    const y = cy + (rand() * 2 - 1) * r;
    g.beginPath();
    g.ellipse(x, y, (0.004 + rand() * 0.05) * r, (0.002 + rand() * 0.014) * r, -0.3 + rand() * 0.6, 0, TAU);
    g.fillStyle = rand() > 0.55 ? 'rgba(120, 230, 255, 0.07)' : 'rgba(2, 5, 18, 0.16)';
    g.fill();
  }

  // Dramatic night-side crescent shadow & blazing atmospheric rim.
  const shadow = g.createRadialGradient(cx - r * 0.45, cy + r * 0.35, r * 0.2, cx - r * 0.2, cy + r * 0.2, r * 1.08);
  shadow.addColorStop(0, 'rgba(1, 3, 10, 0.92)');
  shadow.addColorStop(0.55, 'rgba(2, 6, 22, 0.62)');
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = shadow;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  g.strokeStyle = 'rgba(120, 245, 255, 0.72)';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(cx, cy, r - 2, -Math.PI * 0.62, Math.PI * 0.22);
  g.stroke();
  g.restore();

  // Dark craggy asteroid silhouettes framing the planet limb (as in 00:06 & 00:10).
  for (let i = 0; i < 48; i++) {
    const a = rand() * TAU;
    const dist = r * (0.98 + 0.68 * rand());
    const ax = cx + Math.cos(a) * dist;
    const ay = cy + Math.sin(a) * dist * (0.72 + 0.28 * rand());
    const rad = (i < 6 ? 18 + rand() * 26 : 4 + rand() * 11);
    const verts = 7 + Math.floor(rand() * 5);
    g.save();
    g.translate(ax, ay);
    g.rotate(rand() * TAU);
    g.beginPath();
    for (let k = 0; k < verts; k++) {
      const va = (k / verts) * TAU;
      const vr = rad * (0.62 + rand() * 0.46);
      const vx = Math.cos(va) * vr;
      const vy = Math.sin(va) * vr;
      if (k === 0) g.moveTo(vx, vy);
      else g.lineTo(vx, vy);
    }
    g.closePath();
    const rock = g.createLinearGradient(-rad, -rad, rad, rad);
    rock.addColorStop(0, '#365878');
    rock.addColorStop(0.35, '#11192b');
    rock.addColorStop(1, '#04060d');
    g.fillStyle = rock;
    g.fill();
    g.strokeStyle = 'rgba(105, 225, 255, 0.28)';
    g.lineWidth = 1;
    g.stroke();
    g.restore();
  }
  return c;
}

function buildSpiralGalaxy() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const cx = 256;
  const cy = 256;
  const rand = makeRand(404);

  g.save();
  g.translate(cx, cy);
  g.rotate(-0.42);
  g.scale(1, 0.56);

  // Outer violet-blue halo.
  const halo = g.createRadialGradient(0, 0, 8, 0, 0, 210);
  halo.addColorStop(0, 'rgba(255, 240, 220, 0.92)');
  halo.addColorStop(0.16, 'rgba(186, 130, 255, 0.52)');
  halo.addColorStop(0.45, 'rgba(79, 70, 229, 0.22)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(0, 0, 210, 0, TAU);
  g.fill();

  // Spiral arms.
  g.globalCompositeOperation = 'lighter';
  const arms = 3;
  for (let i = 0; i < 1400; i++) {
    const t = Math.pow(rand(), 0.72);
    const radius = 10 + t * 195;
    const arm = (i % arms) * (TAU / arms);
    const swirl = radius * 0.032;
    const spread = (rand() - 0.5) * (0.28 + t * 0.75);
    const angle = arm + swirl + spread;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    const alpha = (1 - t * 0.82) * (0.22 + rand() * 0.55);
    const sz = 0.7 + rand() * (2.4 - t * 1.2);
    g.fillStyle =
      t < 0.2
        ? `rgba(255, 232, 200, ${alpha.toFixed(2)})`
        : rand() > 0.45
          ? `rgba(147, 197, 253, ${alpha.toFixed(2)})`
          : `rgba(216, 180, 254, ${alpha.toFixed(2)})`;
    g.fillRect(px, py, sz, sz);
  }
  g.restore();
  return c;
}

function buildEclipsePlanet() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const cx = 256;
  const cy = 256;
  const r = 110;
  const rand = makeRand(777);

  // Fiery amber-crimson eclipse corona + dusty golden nebula.
  const corona = g.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 2.15);
  corona.addColorStop(0, 'rgba(255, 200, 110, 0.85)');
  corona.addColorStop(0.24, 'rgba(249, 115, 22, 0.44)');
  corona.addColorStop(0.55, 'rgba(185, 28, 28, 0.18)');
  corona.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = corona;
  g.fillRect(0, 0, 512, 512);

  // Dark volcanic eclipsed body with glowing red cracks.
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();
  const body = g.createRadialGradient(cx + r * 0.25, cy - r * 0.25, r * 0.1, cx, cy, r * 1.15);
  body.addColorStop(0, '#2a1622');
  body.addColorStop(0.55, '#0f0810');
  body.addColorStop(1, '#040206');
  g.fillStyle = body;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 24; i++) {
    const px = cx + (rand() * 2 - 1) * r * 0.85;
    const py = cy + (rand() * 2 - 1) * r * 0.85;
    const gr = 12 + rand() * 34;
    const lava = g.createRadialGradient(px, py, 0, px, py, gr);
    lava.addColorStop(0, 'rgba(239, 68, 68, 0.42)');
    lava.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = lava;
    g.beginPath();
    g.arc(px, py, gr, 0, TAU);
    g.fill();
  }
  g.restore();

  // Bright eclipse rim flare at top-right limb.
  drawFlare(g, cx + r * 0.68, cy - r * 0.68, 125, '#ffe4a3', 0.95);
  return c;
}

function buildAccretionVortex() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const cx = 256;
  const cy = 256;
  const rand = makeRand(909);

  // Fiery golden-orange swirling vortex ring (00:05).
  g.save();
  g.translate(cx, cy);
  g.globalCompositeOperation = 'lighter';
  for (let ring = 0; ring < 28; ring++) {
    const start = rand() * TAU;
    const span = 0.7 + rand() * 2.2;
    const rad = 74 + rand() * 44;
    g.strokeStyle =
      ring % 3 === 0
        ? `rgba(255, 232, 165, ${(0.25 + rand() * 0.4).toFixed(2)})`
        : `rgba(249, 115, 22, ${(0.2 + rand() * 0.45).toFixed(2)})`;
    g.lineWidth = 1.5 + rand() * 5.5;
    g.beginPath();
    g.arc((rand() - 0.5) * 14, (rand() - 0.5) * 14, rad, start, start + span);
    g.stroke();
  }
  // Sparks & electric blue outer bokeh.
  for (let i = 0; i < 65; i++) {
    const a = rand() * TAU;
    const d = 110 + rand() * 115;
    const r = 1.2 + rand() * 3.8;
    g.fillStyle = i % 3 === 0 ? 'rgba(59, 130, 246, 0.55)' : 'rgba(251, 146, 60, 0.65)';
    g.beginPath();
    g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, TAU);
    g.fill();
  }
  g.restore();

  // Dark event-horizon center.
  const hole = g.createRadialGradient(cx, cy, 12, cx, cy, 78);
  hole.addColorStop(0, 'rgba(1, 2, 6, 0.98)');
  hole.addColorStop(0.75, 'rgba(4, 5, 14, 0.85)');
  hole.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = hole;
  g.beginPath();
  g.arc(cx, cy, 78, 0, TAU);
  g.fill();
  return c;
}

function buildMagentaPlanet() {
  const c = document.createElement('canvas');
  c.width = c.height = 384;
  const g = c.getContext('2d');
  const cx = 192;
  const cy = 192;
  const r = 92;
  const rand = makeRand(313);

  const halo = g.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.7);
  halo.addColorStop(0, 'rgba(244, 114, 182, 0.68)');
  halo.addColorStop(0.45, 'rgba(168, 85, 247, 0.25)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 384, 384);

  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();
  const base = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  base.addColorStop(0, '#f472b6');
  base.addColorStop(0.45, '#db2777');
  base.addColorStop(0.78, '#4c1d95');
  base.addColorStop(1, '#0c0518');
  g.fillStyle = base;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 18; i++) {
    const px = cx + (rand() * 2 - 1) * r * 0.8;
    const py = cy + (rand() * 2 - 1) * r * 0.8;
    const gr = 14 + rand() * 32;
    const patch = g.createRadialGradient(px, py, 0, px, py, gr);
    patch.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
    patch.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = patch;
    g.beginPath();
    g.arc(px, py, gr, 0, TAU);
    g.fill();
  }
  g.restore();
  return c;
}

function paintDeepCosmos(ctx, W, H, palette) {
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, '#010207');
  base.addColorStop(0.5, '#040714');
  base.addColorStop(1, '#020309');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // Layered luminous cosmic nebulae wrapped horizontally for seamless panoramic tiling.
  for (const [x, y, rx, ry, rot, col] of palette) {
    for (const dx of [-W, 0, W]) {
      ctx.save();
      ctx.translate(x * W + dx, y * H);
      ctx.rotate(rot);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * W);
      grad.addColorStop(0, col);
      grad.addColorStop(0.55, col.replace(/[\d.]+\)$/, '0.07)'));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx * W, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  // Dense multi-colored starfield with crisp diffraction spikes on bright stars.
  for (const [x, y, v, tint] of stars) {
    const sx = x * W;
    const sy = y * H;
    ctx.fillStyle =
      tint > 0.84 ? '#bae6fd' : tint > 0.7 ? '#fde68a' : tint > 0.6 ? '#f5d0fe' : '#ffffff';
    ctx.globalAlpha = 0.22 + 0.78 * v;
    const size = 0.45 + v * v * 1.75;
    ctx.fillRect(sx, sy, size, size);
    if (v > 0.988) {
      drawFlare(ctx, sx, sy, 6 + v * 8, tint > 0.5 ? '#7dd3fc' : '#fde68a', 0.55);
    }
  }
  ctx.globalAlpha = 1;
}

function drawCosmicStream(ctx, W, H) {
  const speed = state.player ? state.player.v : 0;
  const warp = state.phase === 'race' ? clamp(speed / 235, 0.08, 1.35) : 0.08;
  const cx = W * 0.5;
  const cy = H * 0.52;
  const scale = Math.max(W, H) * 0.82;
  const dt = 0.0045 + 0.024 * warp;

  ctx.save();
  ctx.lineCap = 'round';
  for (const s of streamStars) {
    s.z -= dt;
    if (s.z <= 0.03) s.z += 0.97;
    const inv = 1 / s.z;
    const sx = cx + s.x * inv * scale * 0.42;
    const sy = cy + s.y * inv * scale * 0.42;
    if (sx < -40 || sx > W + 40 || sy < -40 || sy > H + 40) continue;
    const depthAlpha = clamp((1 - s.z) * 1.15, 0.08, 0.92);
    const tailZ = Math.min(1, s.z + 0.02 + 0.09 * warp);
    const tx = cx + (s.x / tailZ) * scale * 0.42;
    const ty = cy + (s.y / tailZ) * scale * 0.42;
    ctx.strokeStyle = s.hue;
    ctx.globalAlpha = depthAlpha * 0.72;
    ctx.lineWidth = clamp(s.size * (1.2 - s.z * 0.75), 0.5, 2.2);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(sx, sy);
    ctx.stroke();
  }
  ctx.restore();
}

function projectSkyBody(bearing, height, yaw, pitch, W, H) {
  const side = Math.sin(bearing);
  const ahead = Math.cos(bearing);
  const depth = ahead * Math.cos(pitch) - height * Math.sin(pitch);
  const up = ahead * Math.sin(pitch) + height * Math.cos(pitch);
  const azimuth = Math.atan2(side, depth);
  const elevation = Math.atan2(up, Math.hypot(side, depth));
  return {
    x: W * (0.5 + (0.54 * azimuth) / (Math.PI / 2)),
    y: H * 0.57 - elevation * Math.min(H * 0.91, W * 1.06),
    inFront: depth > -0.35,
  };
}

export function background() {
  const { W, H } = state;

  const starSky = document.createElement('canvas');
  starSky.width = W;
  starSky.height = H;
  paintDeepCosmos(starSky.getContext('2d'), W, H, [
    [0.24, 0.36, 0.46, 0.24, -0.35, 'rgba(24, 144, 255, 0.24)'],
    [0.72, 0.44, 0.42, 0.22, 0.28, 'rgba(168, 38, 211, 0.22)'],
    [0.54, 0.68, 0.36, 0.18, -0.15, 'rgba(245, 130, 32, 0.16)'],
    [0.14, 0.72, 0.28, 0.22, 0.5, 'rgba(190, 24, 93, 0.16)'],
  ]);
  state.starSky = starSky;

  const sky = document.createElement('canvas');
  sky.width = W;
  sky.height = H;
  paintDeepCosmos(sky.getContext('2d'), W, H, [
    [0.22, 0.38, 0.48, 0.26, -0.25, 'rgba(30, 128, 255, 0.22)'],
    [0.68, 0.32, 0.44, 0.22, 0.34, 'rgba(147, 51, 234, 0.22)'],
    [0.82, 0.64, 0.34, 0.2, -0.4, 'rgba(220, 38, 38, 0.17)'],
    [0.45, 0.72, 0.32, 0.16, 0.1, 'rgba(245, 158, 11, 0.14)'],
  ]);
  state.sky = sky;

  state.planetSprite = buildBlueExoplanet();
  state.spiralGalaxySprite = buildSpiralGalaxy();
  state.eclipsePlanetSprite = buildEclipsePlanet();
  state.vortexSprite = buildAccretionVortex();
  state.magentaPlanetSprite = buildMagentaPlanet();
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
  const {
    ctx,
    W,
    H,
    player,
    race,
    yaw,
    pitch,
    clock,
    sky,
    planetSprite,
    spiralGalaxySprite,
    eclipsePlanetSprite,
    vortexSprite,
    magentaPlanetSprite,
    starSky,
  } = state;
  const angle = (TAU * player.z) / race.length;

  if (race.kind === 'orbit') {
    const turn = yaw - angle;
    const offset = ((((turn / TAU) * 4) % 1) + 1) % 1 * W;
    ctx.drawImage(sky, offset - W, 0, W, H);
    ctx.drawImage(sky, offset, 0, W, H);

    // Live 3D warp-dust star stream behind the celestial bodies.
    drawCosmicStream(ctx, W, H);

    const minDim = Math.min(W, H);

    // 1. Tilted violet-blue spiral galaxy (00:14).
    if (spiralGalaxySprite) {
      const p = projectSkyBody(turn + 0.55, 0.34, yaw, pitch, W, H);
      const sz = minDim * 0.62;
      if (p.inFront && p.x + sz / 2 > 0 && p.x - sz / 2 < W) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.85;
        ctx.drawImage(spiralGalaxySprite, p.x - sz / 2, p.y - sz / 2, sz, sz);
        ctx.restore();
      }
    }

    // 2. Fiery golden accretion vortex (00:05).
    if (vortexSprite) {
      const p = projectSkyBody(turn + 2.05, 0.16, yaw, pitch, W, H);
      const sz = minDim * 0.44;
      if (p.inFront && p.x + sz / 2 > 0 && p.x - sz / 2 < W) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(clock * 0.16);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.9;
        ctx.drawImage(vortexSprite, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }
    }

    // 3. Crimson volcanic eclipsed planet with blazing corona (00:08, 00:11, 00:16).
    if (eclipsePlanetSprite) {
      const p = projectSkyBody(turn + 3.25, 0.24, yaw, pitch, W, H);
      const sz = minDim * 0.52;
      if (p.inFront && p.x + sz / 2 > 0 && p.x - sz / 2 < W) {
        ctx.drawImage(eclipsePlanetSprite, p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
    }

    // 4. Neon magenta-cyan exoplanet (00:12).
    if (magentaPlanetSprite) {
      const p = projectSkyBody(turn - 2.35, 0.3, yaw, pitch, W, H);
      const sz = minDim * 0.26;
      if (p.inFront && p.x + sz / 2 > 0 && p.x - sz / 2 < W) {
        ctx.drawImage(magentaPlanetSprite, p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
    }

    // 5. Giant electric-blue bioluminescent exoplanet + asteroids (00:06, 00:09, 00:10).
    const hero = projectSkyBody(turn - Math.PI / 2, 0.19, yaw, pitch, W, H);
    const size = Math.min(W * 0.96, H * 1.48);
    if (hero.inFront && hero.x + size / 2 > 0 && hero.x - size / 2 < W) {
      ctx.drawImage(planetSprite, hero.x - size / 2, hero.y - size / 2, size, size);
    }
    return;
  }

  // Star Highway & Fork 32: deep cosmic vista with parallax celestial bodies + streaming starfield.
  const px = 0.022 * Math.sin(angle + yaw) + 0.004 * Math.sin(clock * 0.1);
  const py = 0.012 * Math.cos(angle + pitch) + 0.003 * Math.sin(clock * 0.08);
  ctx.drawImage(starSky, W * (px - 0.035), H * (py - 0.027), W * 1.07, H * 1.054);
  drawCosmicStream(ctx, W, H);

  const minDim = Math.min(W, H);
  if (spiralGalaxySprite) {
    const gx = W * (0.23 - px * 1.8);
    const gy = H * (0.28 - py * 1.6);
    const sz = minDim * 0.52;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.8;
    ctx.drawImage(spiralGalaxySprite, gx - sz / 2, gy - sz / 2, sz, sz);
    ctx.restore();
  }
  if (eclipsePlanetSprite) {
    const ex = W * (0.8 - px * 2.4);
    const ey = H * (0.26 - py * 2.0);
    const sz = minDim * 0.42;
    ctx.drawImage(eclipsePlanetSprite, ex - sz / 2, ey - sz / 2, sz, sz);
  }
  if (planetSprite) {
    const bx = W * (0.52 - px * 2.8);
    const by = H * (0.64 - py * 2.2);
    const sz = minDim * 0.72;
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.drawImage(planetSprite, bx - sz / 2, by - sz / 2, sz, sz);
    ctx.restore();
  }
}
