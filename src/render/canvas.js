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

// Large hero planet: deep scarlet-crimson world with crisp white cloud swirls, electric cyan/crimson sunlit limb, and golden city lights on the night side.
function buildBurgundyPlanet() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const cx = 512;
  const cy = 512;
  const r = 278;
  const rand = makeRand(119);

  // Outer scarlet-crimson atmospheric bloom.
  const halo = g.createRadialGradient(cx - r * 0.14, cy - r * 0.1, r * 0.78, cx, cy, r * 1.78);
  halo.addColorStop(0, 'rgba(235, 24, 38, 0.78)');
  halo.addColorStop(0.28, 'rgba(155, 10, 22, 0.44)');
  halo.addColorStop(0.62, 'rgba(68, 4, 10, 0.18)');
  halo.addColorStop(1, 'rgba(8, 0, 2, 0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 1024, 1024);

  // Electric cyan outer limb glow on the sunlit left/upper-left arc (IMG_9787).
  const cyanLimb = g.createRadialGradient(cx - r * 0.38, cy - r * 0.24, r * 0.72, cx - r * 0.18, cy - r * 0.12, r * 1.12);
  cyanLimb.addColorStop(0, 'rgba(90, 232, 255, 0)');
  cyanLimb.addColorStop(0.76, 'rgba(84, 228, 255, 0.52)');
  cyanLimb.addColorStop(0.88, 'rgba(255, 62, 54, 0.42)');
  cyanLimb.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = cyanLimb;
  g.fillRect(0, 0, 1024, 1024);

  // Planet sphere.
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();

  const grad = g.createRadialGradient(cx - r * 0.42, cy - r * 0.30, r * 0.06, cx + r * 0.18, cy + r * 0.18, r * 1.25);
  grad.addColorStop(0, '#ff8e88');
  grad.addColorStop(0.18, '#e81c28');
  grad.addColorStop(0.46, '#9e0a16');
  grad.addColorStop(0.74, '#47040b');
  grad.addColorStop(1, '#120105');
  g.fillStyle = grad;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  // Crimson oceanic / volcanic relief bands.
  for (let i = 0; i < 48; i++) {
    const a = rand() * TAU;
    const dist = Math.sqrt(rand()) * r * 0.9;
    const px = cx + Math.cos(a) * dist;
    const py = cy + Math.sin(a) * dist;
    const rx = (0.05 + rand() * 0.18) * r;
    const ry = (0.015 + rand() * 0.05) * r;
    const patch = g.createRadialGradient(px, py, 0, px, py, rx);
    patch.addColorStop(0, rand() > 0.42 ? 'rgba(255, 48, 52, 0.30)' : 'rgba(28, 2, 8, 0.36)');
    patch.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.save();
    g.translate(px, py);
    g.rotate(-0.22 + (rand() - 0.5) * 0.5);
    g.scale(1, ry / rx);
    g.fillStyle = patch;
    g.beginPath();
    g.arc(0, 0, rx, 0, TAU);
    g.fill();
    g.restore();
  }

  // Crisp white-rose atmospheric cloud wisps on the sunlit side (IMG_9785 & IMG_9787).
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 65; i++) {
    const x = cx - r * 0.85 + rand() * r * 1.35;
    const y = cy + (rand() * 2 - 1) * r * 0.85;
    const w = (0.03 + rand() * 0.14) * r;
    const h = (0.005 + rand() * 0.018) * r;
    g.save();
    g.translate(x, y);
    g.rotate(-0.18 + (rand() - 0.5) * 0.35);
    g.beginPath();
    g.ellipse(0, 0, w, h, 0, 0, TAU);
    g.fillStyle = rand() > 0.35 ? 'rgba(255, 232, 234, 0.24)' : 'rgba(255, 168, 174, 0.18)';
    g.fill();
    g.restore();
  }
  g.globalCompositeOperation = 'source-over';

  // Fine surface relief texture.
  for (let i = 0; i < 1200; i++) {
    const x = cx + (rand() * 2 - 1) * r;
    const y = cy + (rand() * 2 - 1) * r;
    g.beginPath();
    g.ellipse(x, y, (0.004 + rand() * 0.045) * r, (0.002 + rand() * 0.01) * r, -0.2, 0, TAU);
    g.fillStyle = rand() > 0.5 ? 'rgba(255, 200, 198, 0.09)' : 'rgba(10, 1, 4, 0.18)';
    g.fill();
  }

  // Dramatic dark terminator across the right/lower-right hemisphere.
  const shadow = g.createRadialGradient(cx + r * 0.52, cy + r * 0.28, r * 0.15, cx + r * 0.28, cy + r * 0.16, r * 1.12);
  shadow.addColorStop(0, 'rgba(6, 1, 5, 0.94)');
  shadow.addColorStop(0.54, 'rgba(16, 2, 8, 0.72)');
  shadow.addColorStop(0.78, 'rgba(60, 4, 12, 0.24)');
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = shadow;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  // Tiny golden-amber city light clusters on the dark night side (IMG_9787).
  const clusters = [
    [cx + r * 0.34, cy - r * 0.10, 42],
    [cx + r * 0.52, cy + r * 0.08, 36],
    [cx + r * 0.24, cy + r * 0.28, 28],
    [cx + r * 0.44, cy - r * 0.34, 24],
  ];
  for (const [kx, ky, count] of clusters) {
    for (let i = 0; i < count; i++) {
      const lx = kx + (rand() - 0.5) * r * 0.26;
      const ly = ky + (rand() - 0.5) * r * 0.22;
      const sz = 0.8 + rand() * 1.9;
      g.fillStyle = rand() > 0.35 ? 'rgba(255, 212, 122, 0.85)' : 'rgba(255, 148, 64, 0.75)';
      g.fillRect(lx, ly, sz, sz);
    }
  }

  // Crisp sunlit rim arc: bright white-rose inner edge + subtle cyan outer edge.
  g.strokeStyle = 'rgba(168, 244, 255, 0.72)';
  g.lineWidth = 6.5;
  g.beginPath();
  g.arc(cx, cy, r - 2, Math.PI * 0.72, Math.PI * 1.48);
  g.stroke();

  g.strokeStyle = 'rgba(255, 232, 232, 0.86)';
  g.lineWidth = 3.2;
  g.beginPath();
  g.arc(cx, cy, r - 4, Math.PI * 0.74, Math.PI * 1.46);
  g.stroke();
  g.restore();

  // Subtle dark craggy asteroid silhouettes near the lower/outer rim (IMG_9786).
  for (let i = 0; i < 12; i++) {
    const a = (i < 6 ? 0.15 : 0.85) * Math.PI + (rand() - 0.5) * 0.9;
    const dist = r * (1.06 + 0.44 * rand());
    const ax = cx + Math.cos(a) * dist;
    const ay = cy + Math.sin(a) * dist * 0.86;
    const rad = i < 3 ? 11 + rand() * 14 : 3.5 + rand() * 6.5;
    const verts = 7 + Math.floor(rand() * 3);
    g.save();
    g.translate(ax, ay);
    g.rotate(rand() * TAU);
    g.beginPath();
    for (let k = 0; k < verts; k++) {
      const va = (k / verts) * TAU;
      const vr = rad * (0.64 + rand() * 0.42);
      const vx = Math.cos(va) * vr;
      const vy = Math.sin(va) * vr;
      if (k === 0) g.moveTo(vx, vy);
      else g.lineTo(vx, vy);
    }
    g.closePath();
    const rock = g.createLinearGradient(-rad, -rad, rad, rad);
    rock.addColorStop(0, '#78222a');
    rock.addColorStop(0.45, '#24080d');
    rock.addColorStop(1, '#080103');
    g.fillStyle = rock;
    g.fill();
    g.strokeStyle = 'rgba(255, 84, 92, 0.28)';
    g.lineWidth = 1;
    g.stroke();
    g.restore();
  }
  return c;
}

// Second distant planet: smaller pale crimson-rose moon with sharp sunlit crescent (IMG_9785).
function buildSecondaryPlanet() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const cx = 256;
  const cy = 256;
  const r = 108;
  const rand = makeRand(313);

  const halo = g.createRadialGradient(cx, cy, r * 0.78, cx, cy, r * 1.68);
  halo.addColorStop(0, 'rgba(220, 62, 74, 0.42)');
  halo.addColorStop(0.46, 'rgba(130, 18, 28, 0.18)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 512, 512);

  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.clip();
  const base = g.createRadialGradient(cx + r * 0.35, cy - r * 0.28, r * 0.08, cx - r * 0.15, cy + r * 0.2, r * 1.25);
  base.addColorStop(0, '#f4c6c4');
  base.addColorStop(0.26, '#b53a44');
  base.addColorStop(0.62, '#4a1017');
  base.addColorStop(1, '#120306');
  g.fillStyle = base;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 16; i++) {
    const px = cx + (rand() * 2 - 1) * r * 0.78;
    const py = cy + (rand() * 2 - 1) * r * 0.78;
    const gr = 12 + rand() * 26;
    const patch = g.createRadialGradient(px, py, 0, px, py, gr);
    patch.addColorStop(0, 'rgba(255, 164, 168, 0.22)');
    patch.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = patch;
    g.beginPath();
    g.arc(px, py, gr, 0, TAU);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  const shadow = g.createRadialGradient(cx - r * 0.42, cy + r * 0.22, r * 0.18, cx - r * 0.22, cy + r * 0.16, r * 1.1);
  shadow.addColorStop(0, 'rgba(8, 1, 4, 0.92)');
  shadow.addColorStop(0.55, 'rgba(20, 4, 8, 0.58)');
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = shadow;
  g.fillRect(cx - r, cy - r, 2 * r, 2 * r);

  g.strokeStyle = 'rgba(255, 206, 204, 0.74)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, r - 1.5, -Math.PI * 0.36, Math.PI * 0.44);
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
    ? [
        'rgba(220, 18, 32, 0.32)',
        'rgba(48, 165, 255, 0.30)',
        'rgba(255, 62, 68, 0.26)',
        'rgba(84, 228, 255, 0.26)',
        'rgba(255, 198, 200, 0.22)',
      ]
    : ['rgba(0, 224, 255, 0.30)', 'rgba(42, 112, 255, 0.30)', 'rgba(255, 24, 152, 0.28)', 'rgba(164, 58, 255, 0.28)'];
  for (let i = 0; i < 48; i++) {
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

  // Dark cosmic dust rifts silhouetted against the scarlet nebulae (IMG_9784).
  if (warmStars) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const riftRand = makeRand(4409);
    for (let i = 0; i < 18; i++) {
      const ux = riftRand() * W;
      const uy = (0.08 + riftRand() * 0.84) * H;
      const rx = (0.09 + riftRand() * 0.16) * W;
      const ry = (0.025 + riftRand() * 0.055) * H;
      const rot = (riftRand() - 0.5) * 1.1;
      for (const dx of [-W, 0, W]) {
        ctx.save();
        ctx.translate(ux + dx, uy);
        ctx.rotate(rot);
        ctx.scale(1, ry / rx);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
        g.addColorStop(0, 'rgba(4, 0, 2, 0.78)');
        g.addColorStop(0.55, 'rgba(10, 1, 4, 0.36)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // Sweeping luminous stardust clusters & cosmic splatters across upper, middle, and lower sky bands.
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
        ? k % 3 === 0 ? 'rgba(255, 42, 54, 0.15)' : k % 3 === 1 ? 'rgba(64, 185, 255, 0.16)' : 'rgba(176, 14, 28, 0.14)'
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
      const sz = 0.5 + bright * 1.75;
      const tone = dustRand();
      ctx.fillStyle = warmStars
        ? tone > 0.72 ? '#7de8ff' : tone > 0.45 ? '#60b8ff' : tone > 0.22 ? '#ff6b74' : '#ffffff'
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
      ctx.fillStyle = tint > 0.78 ? '#7de8ff' : tint > 0.56 ? '#60b8ff' : tint > 0.36 ? '#ffb8bc' : '#ffffff';
    } else {
      ctx.fillStyle = tint > 0.76 ? '#67f4ff' : tint > 0.56 ? '#ff7ac8' : tint > 0.38 ? '#fde68a' : '#ffffff';
    }
    ctx.globalAlpha = 0.34 + 0.66 * v;
    const size = 0.55 + v * v * 1.85;
    ctx.fillRect(sx, sy, size, size);
    if (v > 0.978) {
      const flareCol = warmStars
        ? tint > 0.5 ? '#68d8ff' : '#ff7a84'
        : tint > 0.5 ? '#2ef2ff' : '#ff4db8';
      drawFlare(ctx, sx, sy, 8 + v * 10, flareCol, 0.72);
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
  const pickDuel = $('pickduel');
  if (!pickOrbit && !pickStar && !pickDuel) return;
  const pw = 1280;
  const ph = 480;
  const c = document.createElement('canvas');
  c.width = pw;
  c.height = ph;
  const g = c.getContext('2d');
  if (pickOrbit && state.sky) {
    const sh = state.sky.height;
    const sliceH = Math.round(sh / 2.6);
    const sy = Math.round((sh - sliceH) * 0.44);
    g.drawImage(state.sky, 0, sy, state.sky.width, sliceH, 0, 0, pw, ph);
    if (state.secondaryPlanetSprite) {
      g.save();
      g.globalAlpha = 0.54;
      g.drawImage(state.secondaryPlanetSprite, pw * 0.76, ph * 0.14, 116, 116);
      g.restore();
    }
    if (state.planetSprite) {
      g.drawImage(state.planetSprite, pw * 0.04, -ph * 0.16, 500, 500);
    }
    const row = pickOrbit.closest('.routeItem') || pickOrbit;
    row.style.setProperty('--race-preview', `url("${c.toDataURL('image/jpeg', 0.92)}")`);
  }
  if (pickStar && state.starSky) {
    const sh = state.starSky.height;
    const sliceH = Math.round(sh / 2.6);
    const sy = Math.round((sh - sliceH) * 0.5);
    g.clearRect(0, 0, pw, ph);
    g.drawImage(state.starSky, 0, sy, state.starSky.width, sliceH, 0, 0, pw, ph);
    const row = pickStar.closest('.routeItem') || pickStar;
    row.style.setProperty('--race-preview', `url("${c.toDataURL('image/jpeg', 0.92)}")`);
  }
  if (pickDuel && state.duelSky) {
    const sh = state.duelSky.height;
    const sliceH = Math.round(sh / 2.6);
    const sy = Math.round((sh - sliceH) * 0.5);
    g.clearRect(0, 0, pw, ph);
    g.drawImage(state.duelSky, 0, sy, state.duelSky.width, sliceH, 0, 0, pw, ph);
    const row = pickDuel.closest('.routeItem') || pickDuel;
    row.style.setProperty('--race-preview', `url("${c.toDataURL('image/jpeg', 0.92)}")`);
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

  // Kyugianun Orbit sky: deep obsidian-crimson cosmos with blazing scarlet & rose-white nebulae (IMG_9784-IMG_9785).
  const sky = document.createElement('canvas');
  sky.width = W;
  sky.height = skyH;
  paintCosmosSky(
    sky.getContext('2d'),
    W,
    skyH,
    [
      [0, '#040001'],
      [0.25, '#130104'],
      [0.5, '#260208'],
      [0.75, '#140104'],
      [1, '#040001'],
    ],
    [
      // Upper zenith zone (blazing scarlet, blue-cyan nebulae & rose-white core)
      [0.26, 0.14, 0.42, 0.12, -0.22, 'rgba(196, 14, 24, 0.48)'],
      [0.70, 0.18, 0.44, 0.11, 0.26, 'rgba(255, 42, 52, 0.42)'],
      [0.48, 0.26, 0.34, 0.09, 0.10, 'rgba(255, 192, 194, 0.24)'],
      [0.14, 0.22, 0.28, 0.10, -0.35, 'rgba(42, 156, 255, 0.40)'],
      [0.82, 0.24, 0.24, 0.09, 0.24, 'rgba(84, 228, 255, 0.32)'],
      // Middle equatorial horizon zone (crimson, rich cobalt-blue & cyan nebula clouds)
      [0.22, 0.44, 0.46, 0.12, -0.26, 'rgba(235, 22, 34, 0.48)'],
      [0.74, 0.48, 0.42, 0.12, 0.30, 'rgba(165, 10, 20, 0.44)'],
      [0.46, 0.56, 0.36, 0.09, -0.18, 'rgba(255, 210, 212, 0.22)'],
      [0.82, 0.40, 0.30, 0.10, 0.28, 'rgba(36, 148, 255, 0.42)'],
      [0.18, 0.52, 0.26, 0.09, -0.22, 'rgba(84, 228, 255, 0.34)'],
      // Lower nadir zone (deep crimson, sapphire-blue & turquoise nebula spots)
      [0.24, 0.78, 0.44, 0.12, 0.20, 'rgba(182, 12, 24, 0.44)'],
      [0.76, 0.82, 0.42, 0.11, -0.26, 'rgba(255, 48, 56, 0.38)'],
      [0.50, 0.90, 0.38, 0.10, 0.14, 'rgba(130, 6, 16, 0.42)'],
      [0.34, 0.72, 0.28, 0.10, -0.24, 'rgba(48, 164, 255, 0.38)'],
      [0.72, 0.74, 0.24, 0.08, 0.18, 'rgba(84, 228, 255, 0.30)'],
    ],
    true
  );

  // Duel (Amber Frontier) sky: blazing yellow-gold & crimson-red nebula dome.
  const duelSky = document.createElement('canvas');
  duelSky.width = W;
  duelSky.height = skyH;
  paintCosmosSky(
    duelSky.getContext('2d'),
    W,
    skyH,
    [
      [0, '#0a0202'],
      [0.25, '#1f0703'],
      [0.5, '#331105'],
      [0.75, '#1d0504'],
      [1, '#080202'],
    ],
    [
      [0.22, 0.16, 0.44, 0.12, -0.24, 'rgba(255, 198, 42, 0.50)'],
      [0.72, 0.20, 0.42, 0.12, 0.22, 'rgba(225, 36, 36, 0.48)'],
      [0.48, 0.26, 0.36, 0.09, -0.12, 'rgba(255, 128, 28, 0.42)'],
      [0.20, 0.44, 0.46, 0.12, -0.28, 'rgba(255, 184, 34, 0.54)'],
      [0.74, 0.48, 0.44, 0.12, 0.26, 'rgba(218, 24, 38, 0.50)'],
      [0.48, 0.55, 0.40, 0.10, -0.16, 'rgba(255, 96, 24, 0.46)'],
      [0.52, 0.50, 0.28, 0.08, 0.10, 'rgba(255, 236, 150, 0.24)'],
      [0.26, 0.78, 0.44, 0.12, 0.22, 'rgba(245, 152, 28, 0.46)'],
      [0.76, 0.82, 0.42, 0.11, -0.24, 'rgba(198, 20, 32, 0.48)'],
      [0.50, 0.90, 0.38, 0.10, 0.14, 'rgba(255, 196, 64, 0.34)'],
    ],
    true
  );
  state.duelSky = duelSky;

  // Only 2 planets: large crimson hero planet + smaller secondary planet, projected once per 360° world dome.
  state.planetSprite = buildBurgundyPlanet();
  state.secondaryPlanetSprite = buildSecondaryPlanet();
  state.sky = sky;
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
  const { ctx, W, H, player, race, yaw, pitch, sky, planetSprite, secondaryPlanetSprite, starSky, duelSky } = state;
  const angle = (TAU * player.z) / race.length;

  if (race.kind === 'orbit') {
    const turn = yaw - angle;
    const offset = ((((turn / TAU) * 4) % 1) + 1) % 1 * W;
    const skyH = sky.height;
    const maxShift = (skyH - H) * 0.5;
    const yOff = -maxShift - clamp(pitch / 1.23, -1, 1) * maxShift;
    ctx.drawImage(sky, offset - W, yOff, W, skyH);
    ctx.drawImage(sky, offset, yOff, W, skyH);

    // 1. Secondary smaller distant planet anchored in 360° world space.
    if (secondaryPlanetSprite) {
      const p2 = projectSkyBody(turn + 2.1, 0.24, pitch, W, H);
      const sz2 = Math.min(W, H) * 0.16;
      if (p2.x + sz2 / 2 > 0 && p2.x - sz2 / 2 < W) {
        ctx.save();
        ctx.globalAlpha = 0.54;
        ctx.drawImage(secondaryPlanetSprite, p2.x - sz2 / 2, p2.y - sz2 / 2, sz2, sz2);
        ctx.restore();
      }
    }

    // 2. Large crimson hero planet anchored in 360° world space: Left at 0/4, Behind at 1/4-2/4, Right at 3/4, Left at 4/4.
    if (planetSprite) {
      const hero = projectSkyBody(turn - 0.95, 0.18, pitch, W, H);
      const size = Math.min(W * 0.92, H * 1.46);
      if (hero.x + size / 2 > 0 && hero.x - size / 2 < W) {
        ctx.drawImage(planetSprite, hero.x - size / 2, hero.y - size / 2, size, size);
      }
    }
    return;
  }

  // Star Highway / Fork 32 / Duel: full 360° horizontal & vertical pitch-reactive cosmos.
  const dome = race.kind === 'duel' && duelSky ? duelSky : starSky;
  const turn = yaw - angle * 0.35;
  const offset = ((((turn / TAU) * 3) % 1) + 1) % 1 * W;
  const skyH = dome.height;
  const maxShift = (skyH - H) * 0.5;
  const yOff = -maxShift - clamp(pitch / 1.23, -1, 1) * maxShift;
  ctx.drawImage(dome, offset - W, yOff, W, skyH);
  ctx.drawImage(dome, offset, yOff, W, skyH);
}
