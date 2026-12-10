import { TAU, clamp, random } from '../core/math.js';
import { state } from '../core/state.js';
import { $ } from '../ui/dom.js';

const stars = Array.from({ length: 900 }, () => [random(), random(), random(), random()]);

function makeRand(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function drawFlare(g, x, y, len, color, alpha = 0.75) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = alpha;
  const h = g.createLinearGradient(x - len, y, x + len, y);
  h.addColorStop(0, 'transparent');
  h.addColorStop(0.5, color);
  h.addColorStop(1, 'transparent');
  g.fillStyle = h;
  g.fillRect(x - len, y - 0.9, len * 2, 1.8);
  const v = g.createLinearGradient(x, y - len * 1.3, x, y + len * 1.3);
  v.addColorStop(0, 'transparent');
  v.addColorStop(0.5, color);
  v.addColorStop(1, 'transparent');
  g.fillStyle = v;
  g.fillRect(x - 0.9, y - len * 1.3, 1.8, len * 2.6);
  const core = g.createRadialGradient(x, y, 0, x, y, len * 0.3);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.4, color);
  core.addColorStop(1, 'transparent');
  g.fillStyle = core;
  g.beginPath();
  g.arc(x, y, len * 0.3, 0, TAU);
  g.fill();
  g.restore();
}

// Large hero planet: deep burgundy / maroon world with glowing crimson rim and subtle asteroid silhouettes.
function buildBurgundyPlanet() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const cx = 512;
  const cy = 512;
  const r = 270;
  const rand = makeRand(119);

  // Vivid burgundy-crimson atmospheric halo.
  const halo = g.createRadialGradient(cx, cy, r * 0.80, cx, cy, r * 1.82);
  halo.addColorStop(0, 'rgba(255, 38, 92, 0.86)');
  halo.addColorStop(0.28, 'rgba(196, 22, 74, 0.50)');
  halo.addColorStop(0.60, 'rgba(110, 14, 48, 0.22)');
  halo.addColorStop(1, 'rgba(20, 4, 10, 0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 1024, 1024);

  // Planet sphere.
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();

  const grad = g.createRadialGradient(cx - r * 0.36, cy - r * 0.34, r * 0.06, cx + r * 0.2, cy + r * 0.22, r * 1.25);
  grad.addColorStop(0, '#ffd4c2');
  grad.addColorStop(0.16, '#f04672');
  grad.addColorStop(0.42, '#a31b46');
  grad.addColorStop(0.72, '#590c29');
  grad.addColorStop(1, '#1d030e');
  g.fillStyle = grad;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  // Luminous burgundy-magenta storm bands & glowing surface veins.
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 42; i++) {
    const a = rand() * TAU;
    const dist = Math.sqrt(rand()) * r * 0.88;
    const px = cx + Math.cos(a) * dist;
    const py = cy + Math.sin(a) * dist;
    const rx = (0.04 + rand() * 0.15) * r;
    const ry = (0.014 + rand() * 0.045) * r;
    const glow = g.createRadialGradient(px, py, 0, px, py, rx);
    glow.addColorStop(0, rand() > 0.35 ? 'rgba(255, 64, 118, 0.34)' : 'rgba(255, 160, 112, 0.24)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.save();
    g.translate(px, py);
    g.rotate(-0.24 + (rand() - 0.5) * 0.45);
    g.scale(1, ry / rx);
    g.fillStyle = glow;
    g.beginPath();
    g.arc(0, 0, rx, 0, TAU);
    g.fill();
    g.restore();
  }
  g.globalCompositeOperation = 'source-over';

  // Fine surface relief texture.
  for (let i = 0; i < 1800; i++) {
    const x = cx + (rand() * 2 - 1) * r;
    const y = cy + (rand() * 2 - 1) * r;
    g.beginPath();
    g.ellipse(x, y, (0.004 + rand() * 0.055) * r, (0.002 + rand() * 0.012) * r, -0.23, 0, TAU);
    g.fillStyle = rand() > 0.5 ? 'rgba(255, 185, 175, 0.11)' : 'rgba(12, 2, 8, 0.16)';
    g.fill();
  }

  // Deep shadow terminator on the lower-right side & blazing warm rim arc on upper-left.
  const shadow = g.createRadialGradient(cx + r * 0.44, cy + r * 0.38, r * 0.18, cx + r * 0.24, cy + r * 0.24, r * 1.12);
  shadow.addColorStop(0, 'rgba(10, 2, 6, 0.85)');
  shadow.addColorStop(0.55, 'rgba(24, 4, 12, 0.48)');
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = shadow;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  g.strokeStyle = 'rgba(255, 198, 182, 0.78)';
  g.lineWidth = 5.5;
  g.beginPath();
  g.arc(cx, cy, r - 2.5, Math.PI * 0.82, Math.PI * 1.68);
  g.stroke();
  g.restore();

  // Dark craggy orbital rocks framing the planet.
  for (let i = 0; i < 36; i++) {
    const a = rand() * TAU;
    const dist = r * (1.02 + 0.65 * rand());
    const ax = cx + Math.cos(a) * dist;
    const ay = cy + Math.sin(a) * dist * (0.72 + 0.26 * rand());
    const rad = i < 5 ? 14 + rand() * 20 : 3.5 + rand() * 9;
    const verts = 7 + Math.floor(rand() * 4);
    g.save();
    g.translate(ax, ay);
    g.rotate(rand() * TAU);
    g.beginPath();
    for (let k = 0; k < verts; k++) {
      const va = (k / verts) * TAU;
      const vr = rad * (0.64 + rand() * 0.44);
      const vx = Math.cos(va) * vr;
      const vy = Math.sin(va) * vr;
      if (k === 0) g.moveTo(vx, vy);
      else g.lineTo(vx, vy);
    }
    g.closePath();
    const rock = g.createLinearGradient(-rad, -rad, rad, rad);
    rock.addColorStop(0, '#854056');
    rock.addColorStop(0.4, '#2d121d');
    rock.addColorStop(1, '#0d0408');
    g.fillStyle = rock;
    g.fill();
    g.strokeStyle = 'rgba(255, 120, 152, 0.34)';
    g.lineWidth = 1;
    g.stroke();
    g.restore();
  }
  return c;
}

// Second distant planet: smaller luminous blue-violet world for depth and contrast.
function buildSecondaryPlanet() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const cx = 256;
  const cy = 256;
  const r = 118;
  const rand = makeRand(313);

  const halo = g.createRadialGradient(cx, cy, r * 0.82, cx, cy, r * 1.75);
  halo.addColorStop(0, 'rgba(96, 165, 250, 0.56)');
  halo.addColorStop(0.42, 'rgba(99, 102, 241, 0.24)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 512, 512);

  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();
  const base = g.createRadialGradient(cx - r * 0.35, cy - r * 0.32, r * 0.08, cx + r * 0.2, cy + r * 0.25, r * 1.25);
  base.addColorStop(0, '#bae6fd');
  base.addColorStop(0.28, '#3b82f6');
  base.addColorStop(0.62, '#1e295e');
  base.addColorStop(1, '#090b1d');
  g.fillStyle = base;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 20; i++) {
    const px = cx + (rand() * 2 - 1) * r * 0.8;
    const py = cy + (rand() * 2 - 1) * r * 0.8;
    const gr = 14 + rand() * 32;
    const patch = g.createRadialGradient(px, py, 0, px, py, gr);
    patch.addColorStop(0, 'rgba(125, 211, 252, 0.28)');
    patch.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = patch;
    g.beginPath();
    g.arc(px, py, gr, 0, TAU);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  const shadow = g.createRadialGradient(cx + r * 0.45, cy + r * 0.38, r * 0.16, cx + r * 0.24, cy + r * 0.24, r * 1.1);
  shadow.addColorStop(0, 'rgba(4, 6, 18, 0.88)');
  shadow.addColorStop(0.55, 'rgba(10, 14, 34, 0.48)');
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = shadow;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  g.strokeStyle = 'rgba(186, 230, 253, 0.58)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, r - 1.5, Math.PI * 0.82, Math.PI * 1.66);
  g.stroke();
  g.restore();
  return c;
}

function paintCosmosSky(ctx, W, H, baseStops, palette, warmStars) {
  const base = ctx.createLinearGradient(0, 0, 0, H);
  for (const [stop, color] of baseStops) base.addColorStop(stop, color);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // Seamless horizontally wrapped vivid additive nebula clouds.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y, rx, ry, rot, col] of palette) {
    for (const dx of [-W, 0, W]) {
      ctx.save();
      ctx.translate(x * W + dx, y * H);
      ctx.rotate(rot);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * W);
      grad.addColorStop(0, col);
      grad.addColorStop(0.45, col.replace(/[\d.]+\)$/, (m) => (parseFloat(m) * 0.42).toFixed(3) + ')'));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx * W, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  // Painterly luminous nebula filaments distributed across zenith, horizon, and nadir.
  const nebRand = makeRand(warmStars ? 7309 : 9157);
  const wispColors = warmStars
    ? ['rgba(255, 36, 88, 0.30)', 'rgba(255, 118, 28, 0.24)', 'rgba(255, 30, 172, 0.26)', 'rgba(32, 132, 255, 0.26)']
    : ['rgba(0, 224, 255, 0.30)', 'rgba(42, 112, 255, 0.30)', 'rgba(255, 24, 152, 0.28)', 'rgba(164, 58, 255, 0.28)'];
  for (let i = 0; i < 42; i++) {
    const ux = nebRand() * W;
    const uy = (0.04 + nebRand() * 0.92) * H;
    const rx = (0.08 + nebRand() * 0.17) * W;
    const ry = (0.03 + nebRand() * 0.065) * H;
    const rot = (nebRand() - 0.5) * 1.4;
    const col = wispColors[i % wispColors.length];
    for (const dx of [-W, 0, W]) {
      ctx.save();
      ctx.translate(ux + dx, uy);
      ctx.rotate(rot);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, col);
      g.addColorStop(0.55, col.replace(/[\d.]+\)$/, '0.06)'));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  // Sweeping luminous stardust clusters & neon cosmic splatters across upper, middle, and lower sky bands.
  const dustRand = makeRand(warmStars ? 5201 : 8403);
  const dustBands = warmStars
    ? [
        { y0: 0.18, amp: 0.06, phase: 1.4, spread: 0.05, count: 650 },
        { y0: 0.46, amp: 0.07, phase: 0.4, spread: 0.055, count: 950 },
        { y0: 0.78, amp: 0.06, phase: 2.9, spread: 0.05, count: 680 },
      ]
    : [
        { y0: 0.17, amp: 0.065, phase: 2.1, spread: 0.05, count: 680 },
        { y0: 0.48, amp: 0.07, phase: 0.9, spread: 0.06, count: 980 },
        { y0: 0.80, amp: 0.055, phase: 3.4, spread: 0.05, count: 680 },
      ];
  for (const band of dustBands) {
    for (let k = 0; k < 22; k++) {
      const u = k / 22;
      const bx = u * W;
      const by = (band.y0 + Math.sin(u * TAU + band.phase) * band.amp) * H;
      const br = (0.04 + dustRand() * 0.04) * Math.min(W, H);
      const ribbonCol = warmStars
        ? k % 3 === 0 ? 'rgba(255, 92, 138, 0.14)' : k % 3 === 1 ? 'rgba(255, 152, 74, 0.11)' : 'rgba(92, 178, 255, 0.11)'
        : k % 3 === 0 ? 'rgba(56, 232, 255, 0.14)' : k % 3 === 1 ? 'rgba(255, 72, 178, 0.12)' : 'rgba(138, 92, 255, 0.12)';
      for (const dx of [-W, 0, W]) {
        const g = ctx.createRadialGradient(bx + dx, by, 0, bx + dx, by, br);
        g.addColorStop(0, ribbonCol);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx + dx, by, br, 0, TAU);
        ctx.fill();
      }
    }
    for (let i = 0; i < band.count; i++) {
      const u = dustRand();
      const gauss = (dustRand() + dustRand() + dustRand() - 1.5) * 0.85;
      const sx = u * W;
      const sy = (band.y0 + Math.sin(u * TAU + band.phase) * band.amp + gauss * band.spread) * H;
      if (sy < 0 || sy > H) continue;
      const bright = Math.pow(dustRand(), 1.9);
      const sz = 0.5 + bright * 1.85;
      const tone = dustRand();
      ctx.fillStyle = warmStars
        ? tone > 0.72 ? '#ff6ea8' : tone > 0.48 ? '#ffb36b' : tone > 0.24 ? '#7dd3fc' : '#fff4e8'
        : tone > 0.72 ? '#38f6ff' : tone > 0.48 ? '#ff54b8' : tone > 0.24 ? '#a78bfa' : '#f0fdff';
      ctx.globalAlpha = 0.24 + bright * 0.72;
      ctx.fillRect(sx, sy, sz, sz);
    }
  }
  ctx.restore();

  // Stars anchored directly to the full vertical sky dome.
  for (const [x, y, v, tint] of stars) {
    const sx = x * W;
    const sy = y * H;
    if (warmStars) {
      ctx.fillStyle = tint > 0.76 ? '#ff9ebb' : tint > 0.56 ? '#ffd27d' : tint > 0.36 ? '#7dd3fc' : '#ffffff';
    } else {
      ctx.fillStyle = tint > 0.76 ? '#67f4ff' : tint > 0.56 ? '#ff7ac8' : tint > 0.38 ? '#fde68a' : '#ffffff';
    }
    ctx.globalAlpha = 0.34 + 0.66 * v;
    const size = 0.55 + v * v * 1.95;
    ctx.fillRect(sx, sy, size, size);
    if (v > 0.978) {
      const flareCol = warmStars
        ? tint > 0.5 ? '#ff5e9c' : '#66d9ff'
        : tint > 0.5 ? '#2ef2ff' : '#ff4db8';
      drawFlare(ctx, sx, sy, 8 + v * 11, flareCol, 0.72);
    }
  }
  ctx.globalAlpha = 1;
}

function projectSkyBody(bearing, height, pitch, W, H) {
  const side = Math.sin(bearing);
  const ahead = Math.cos(bearing);
  const depth = ahead * Math.cos(pitch) - height * Math.sin(pitch);
  const up = ahead * Math.sin(pitch) + height * Math.cos(pitch);
  const azimuth = Math.atan2(side, depth);
  const elevation = Math.atan2(up, Math.hypot(side, depth));
  return {
    x: W * (0.5 + (0.54 * azimuth) / (Math.PI / 2)),
    y: H * 0.57 - elevation * Math.min(H * 0.91, W * 1.06),
  };
}

function syncRoutePreviews() {
  if (typeof document === 'undefined') return;
  const pickOrbit = $('pickorbit');
  const pickStar = $('pickstar');
  if (!pickOrbit && !pickStar) return;
  const pw = 640;
  const ph = 240;
  const c = document.createElement('canvas');
  c.width = pw;
  c.height = ph;
  const g = c.getContext('2d');
  if (pickOrbit && state.sky) {
    const sh = state.sky.height;
    const sliceH = Math.round(sh / 2.6);
    const sy = Math.round((sh - sliceH) * 0.5);
    g.drawImage(state.sky, 0, sy, state.sky.width, sliceH, 0, 0, pw, ph);
    if (state.secondaryPlanetSprite) {
      g.save();
      g.globalAlpha = 0.5;
      g.drawImage(state.secondaryPlanetSprite, pw * 0.74, ph * 0.14, 58, 58);
      g.restore();
    }
    if (state.planetSprite) {
      g.drawImage(state.planetSprite, pw * 0.36, -ph * 0.22, 260, 260);
    }
    pickOrbit.style.setProperty('--race-preview', `url("${c.toDataURL('image/jpeg', 0.86)}")`);
  }
  if (pickStar && state.starSky) {
    const sh = state.starSky.height;
    const sliceH = Math.round(sh / 2.6);
    const sy = Math.round((sh - sliceH) * 0.5);
    g.clearRect(0, 0, pw, ph);
    g.drawImage(state.starSky, 0, sy, state.starSky.width, sliceH, 0, 0, pw, ph);
    pickStar.style.setProperty('--race-preview', `url("${c.toDataURL('image/jpeg', 0.86)}")`);
  }
}

export function background() {
  const { W, H } = state;
  const skyH = Math.round(H * 2.6);

  // Star Highway / Fork 32 sky: full vertical dome with distinct zenith, horizon, and nadir nebulae (no planets).
  const starSky = document.createElement('canvas');
  starSky.width = W;
  starSky.height = skyH;
  paintCosmosSky(
    starSky.getContext('2d'),
    W,
    skyH,
    [
      [0, '#070524'],
      [0.25, '#130b3b'],
      [0.5, '#0b1848'],
      [0.75, '#061f3a'],
      [1, '#040a1c'],
    ],
    [
      // Upper zenith zone (violet, hot magenta & amber burst)
      [0.24, 0.14, 0.42, 0.12, -0.28, 'rgba(182, 46, 255, 0.50)'],
      [0.72, 0.18, 0.40, 0.11, 0.22, 'rgba(255, 36, 162, 0.46)'],
      [0.48, 0.24, 0.34, 0.09, -0.15, 'rgba(255, 138, 36, 0.30)'],
      // Middle equatorial horizon zone (electric cyan, cobalt & magenta)
      [0.20, 0.44, 0.44, 0.12, -0.32, 'rgba(0, 224, 255, 0.50)'],
      [0.74, 0.48, 0.42, 0.12, 0.26, 'rgba(255, 24, 152, 0.42)'],
      [0.48, 0.56, 0.46, 0.11, -0.14, 'rgba(42, 108, 255, 0.50)'],
      // Lower nadir zone (deep emerald-teal, sapphire & indigo)
      [0.28, 0.78, 0.44, 0.12, 0.24, 'rgba(0, 232, 198, 0.44)'],
      [0.78, 0.82, 0.42, 0.11, -0.22, 'rgba(56, 128, 255, 0.48)'],
      [0.52, 0.90, 0.36, 0.10, 0.12, 'rgba(148, 52, 255, 0.40)'],
    ],
    false
  );
  state.starSky = starSky;

  // Kyugianun Orbit sky: full vertical dome with distinct zenith, horizon, and nadir nebulae.
  const sky = document.createElement('canvas');
  sky.width = W;
  sky.height = skyH;
  paintCosmosSky(
    sky.getContext('2d'),
    W,
    skyH,
    [
      [0, '#160318'],
      [0.25, '#2b061d'],
      [0.5, '#38081e'],
      [0.75, '#220624'],
      [1, '#0b0822'],
    ],
    [
      // Upper zenith zone (blazing solar orange, crimson & rose)
      [0.26, 0.14, 0.42, 0.12, -0.22, 'rgba(255, 118, 24, 0.44)'],
      [0.70, 0.18, 0.44, 0.11, 0.26, 'rgba(255, 32, 92, 0.50)'],
      [0.48, 0.26, 0.36, 0.10, 0.10, 'rgba(255, 58, 168, 0.38)'],
      // Middle equatorial horizon zone (scarlet, magenta & cobalt accent)
      [0.22, 0.44, 0.46, 0.12, -0.26, 'rgba(255, 28, 72, 0.52)'],
      [0.74, 0.48, 0.42, 0.12, 0.30, 'rgba(255, 22, 146, 0.44)'],
      [0.46, 0.56, 0.38, 0.10, -0.18, 'rgba(255, 102, 28, 0.36)'],
      // Lower nadir zone (electric cobalt blue, violet & deep crimson contrast)
      [0.24, 0.78, 0.44, 0.12, 0.20, 'rgba(32, 124, 255, 0.48)'],
      [0.76, 0.82, 0.42, 0.11, -0.26, 'rgba(182, 34, 255, 0.42)'],
      [0.50, 0.90, 0.38, 0.10, 0.14, 'rgba(220, 26, 86, 0.42)'],
    ],
    true
  );
  state.sky = sky;

  // Only 2 planets: large burgundy hero planet + smaller secondary planet.
  state.planetSprite = buildBurgundyPlanet();
  state.secondaryPlanetSprite = buildSecondaryPlanet();
  syncRoutePreviews();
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
  const { ctx, W, H, player, race, yaw, pitch, sky, planetSprite, secondaryPlanetSprite, starSky } = state;
  const angle = (TAU * player.z) / race.length;

  if (race.kind === 'orbit') {
    const turn = yaw - angle;
    const offset = ((((turn / TAU) * 4) % 1) + 1) % 1 * W;
    const skyH = sky.height;
    const maxShift = (skyH - H) * 0.5;
    const yOff = -maxShift - clamp(pitch / 1.23, -1, 1) * maxShift;
    ctx.drawImage(sky, offset - W, yOff, W, skyH);
    ctx.drawImage(sky, offset, yOff, W, skyH);

    // 1. Secondary smaller distant planet (stationary in world sky dome so camera rotation looks around it).
    if (secondaryPlanetSprite) {
      const p2 = projectSkyBody(turn + 1.9, 0.26, pitch, W, H);
      const sz2 = Math.min(W, H) * 0.16;
      if (p2.x + sz2 / 2 > 0 && p2.x - sz2 / 2 < W) {
        ctx.save();
        ctx.globalAlpha = 0.46;
        ctx.drawImage(secondaryPlanetSprite, p2.x - sz2 / 2, p2.y - sz2 / 2, sz2, sz2);
        ctx.restore();
      }
    }

    // 2. Large burgundy hero planet (Kyugianun) — stationary in world sky dome so rotating camera lets you look at it directly.
    const hero = projectSkyBody(turn - Math.PI / 2, 0.19, pitch, W, H);
    const size = Math.min(W * 0.94, H * 1.5);
    if (hero.x + size / 2 > 0 && hero.x - size / 2 < W) {
      ctx.drawImage(planetSprite, hero.x - size / 2, hero.y - size / 2, size, size);
    }
    return;
  }

  // Star Highway & Fork 32: full 360° horizontal & vertical pitch-reactive starry cosmos.
  const turn = yaw - angle * 0.35;
  const offset = ((((turn / TAU) * 3) % 1) + 1) % 1 * W;
  const skyH = starSky.height;
  const maxShift = (skyH - H) * 0.5;
  const yOff = -maxShift - clamp(pitch / 1.23, -1, 1) * maxShift;
  ctx.drawImage(starSky, offset - W, yOff, W, skyH);
  ctx.drawImage(starSky, offset, yOff, W, skyH);
}
