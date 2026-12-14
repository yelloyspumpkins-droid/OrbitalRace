import { clamp, mix } from '../core/math.js';
import { state } from '../core/state.js';

const meshCanvas = document.createElement('canvas');
const meshCtx = meshCanvas.getContext('2d');
const palette = new Map();
let pixels;
let depth;
let drawHardware = null;
let lastFaces = [];
let lastHardware = false;
let lastScale = 1;
let lastW = 0;
let lastH = 0;

export function cameraAt(target, d, a, e, x, y, f) {
  const c = Math.cos(e);
  const s = Math.sin(e);
  const u = Math.sin(a);
  const v = Math.cos(a);
  state.camera = {
    p: [target[0] + d * c * u, target[1] + d * s, target[2] - d * c * v],
    r: [v, 0, u],
    up: [-s * u, c, s * v],
    front: [-c * u, -s, c * v],
  };
  state.fx = x;
  state.fy = y;
  state.focal = f;
}

export function project(p) {
  const { camera, fx, fy, focal } = state;
  const x = p[0] - camera.p[0];
  const y = p[1] - camera.p[1];
  const z = p[2] - camera.p[2];
  const dot = (v) => x * v[0] + y * v[1] + z * v[2];
  const d = dot(camera.front);
  return d > 0.22 ? [fx + (dot(camera.r) * focal) / d, fy - (dot(camera.up) * focal) / d, d] : null;
}

export function viewPoint(v) {
  if (state.modelTransform) {
    v = v.map((q, i) => state.modelTransform.origin[i] + (q - state.modelTransform.origin[i]) * state.modelTransform.scale);
  }
  const a = v.map((q, i) => q + state.displayOffset[i] - state.camera.p[i]);
  const dot = (b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return [dot(state.camera.r), dot(state.camera.up), dot(state.camera.front)];
}

export function clipFace(points, colors) {
  const view = points.map((pt, i) => (colors ? viewPoint(pt).concat(colors[i]) : viewPoint(pt)));
  const out = [];
  let a = view[view.length - 1];
  for (const b of view) {
    if ((a[2] > 0.22) !== (b[2] > 0.22)) {
      const t = (0.22 - a[2]) / (b[2] - a[2]);
      out.push(a.map((value, i) => (i === 2 ? 0.22 : mix(value, b[i], t))));
    }
    if (b[2] > 0.22) out.push(b);
    a = b;
  }
  const { fx, fy, focal } = state;
  return out.map(([x, y, z, ...rgb]) => [fx + (x * focal) / z, fy - (y * focal) / z, 1 / z, ...rgb]);
}

export function poly(points, color) {
  const p = clipFace(points);
  if (p.length >= 3) state.faces.push({ p, color });
}

export function rgba(color) {
  if (!palette.has(color)) {
    const c = color[0] === '#' ? parseInt(color.slice(1), 16) : null;
    const [r, g, b] = c === null ? color.match(/[0-9]+/g).map(Number) : [c >> 16, (c >> 8) & 255, c & 255];
    palette.set(color, (255 << 24) | (b << 16) | (g << 8) | r);
  }
  return palette.get(color);
}

export function raster(a, b, c, color, w, h, buffer, glow = 0, atlasPixelsOverride = null) {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const cx = c[0] - a[0];
  const cy = c[1] - a[1];
  const det = bx * cy - by * cx;
  if (Math.abs(det) < 1e-8) return;
  const du = cy / det;
  const dv = -by / det;
  const atlasPixels = atlasPixelsOverride || state.atlasPixels;
  for (let y = y0; y <= y1; y++) {
    const dx = x0 + 0.5 - a[0];
    const dy = y + 0.5 - a[1];
    let u = (dx * cy - dy * cx) / det;
    let v = (dy * bx - dx * by) / det;
    for (let x = x0; x <= x1; x++, u += du, v += dv) {
      if (u < -0.00001 || v < -0.00001 || u + v > 1.00001) continue;
      const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
      const i = y * w + x;
      if (z >= depth[i]) {
        depth[i] = z;
        if (a[5] < 0 && atlasPixels) {
          const t = 1 - u - v;
          const ix = (2048 * (t * a[2] * a[3] + u * b[2] * b[3] + v * c[2] * c[3])) / z;
          const iy = (2048 * (t * a[2] * a[4] + u * b[2] * b[4] + v * c[2] * c[4])) / z;
          const tx0 = Math.floor(ix - 0.5);
          const ty0 = Math.floor(iy - 0.5);
          const fx0 = ix - 0.5 - tx0;
          const fy0 = iy - 0.5 - ty0;
          const offset = 4 * (ty0 * 2048 + tx0);
          const row = offset + 8192;
          let packed = 0xff000000;
          for (let ch = 0; ch < 3; ch++) {
            const k = offset + ch;
            const l = row + ch;
            const upper = atlasPixels[k] + fx0 * (atlasPixels[k + 4] - atlasPixels[k]);
            const lower = atlasPixels[l] + fx0 * (atlasPixels[l + 4] - atlasPixels[l]);
            packed |= Math.round(upper + fy0 * (lower - upper)) << (8 * ch);
          }
          buffer[i] = packed;
        } else if (a.length > 3) {
          const t = 1 - u - v;
          const r = t * a[3] + u * b[3] + v * c[3];
          const g = t * a[4] + u * b[4] + v * c[4];
          const bl = t * a[5] + u * b[5] + v * c[5];
          buffer[i] = 0xff000000 | (bl << 16) | (g << 8) | r;
        } else {
          buffer[i] = color;
        }
        if (glow) {
          const pixel = buffer[i];
          const r = pixel & 255;
          const g = (pixel >>> 8) & 255;
          const bl = (pixel >>> 16) & 255;
          buffer[i] =
            0xff000000 |
            (Math.round(bl + (255 - bl) * glow) << 16) |
            (Math.round(g + (255 - g) * glow) << 8) |
            Math.round(r + (255 - r) * glow);
        }
      }
    }
  }
}

export function initMeshRenderer() {
  if (typeof WebGLRenderingContext === 'undefined') {
    drawHardware = null;
    return null;
  }
  const layer = document.createElement('canvas');
  const gl = layer.getContext('webgl', { antialias: true, alpha: true, depth: true });
  if (!gl || !gl.getContextAttributes().antialias) {
    drawHardware = null;
    return null;
  }
  function shader(type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    return sh;
  }
  const program = gl.createProgram();
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      'attribute vec3 position; attribute vec3 pigment; attribute float emphasis; varying mediump vec3 color; varying mediump float bright; void main(){color=pigment;bright=emphasis;gl_Position=vec4(position,1.0);}'
    )
  );
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      'precision mediump float; varying mediump vec3 color; varying mediump float bright; uniform sampler2D coating; void main(){vec4 surface=color.z<0.0?texture2D(coating,color.xy/(-color.z)):vec4(color,1.0);gl_FragColor=vec4(mix(surface.rgb,vec3(1.0),bright),surface.a);}'
    )
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    drawHardware = null;
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [name, offset, size] of [
    ['position', 0, 3],
    ['pigment', 12, 3],
    ['emphasis', 24, 1],
  ]) {
    const id = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(id);
    gl.vertexAttribPointer(id, size, gl.FLOAT, false, 28, offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  const placeholder = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, placeholder);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const coatings = [null, null, null, null];
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  const maxAniso = ext ? Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;
  let data = new Float32Array(65536);

  function ensureCoating(slot, img, pixelsReady) {
    if (coatings[slot] || !pixelsReady || !img) return coatings[slot];
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (ext && maxAniso) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    coatings[slot] = tex;
    return tex;
  }

  drawHardware = function draw() {
    if (gl.isContextLost()) return false;
    const { canvas, ctx, W, H, faces, atlasPixels, atlasImage, rivalAtlasImages, rivalAtlasPixels } = state;
    ensureCoating(0, atlasImage, atlasPixels);
    for (let s = 0; s < 3; s++) {
      ensureCoating(s + 1, rivalAtlasImages[s], rivalAtlasPixels[s]);
    }
    const targetCanvas = ctx.canvas || canvas;
    if (layer.width !== targetCanvas.width || layer.height !== targetCanvas.height) {
      layer.width = targetCanvas.width;
      layer.height = targetCanvas.height;
    }
    gl.viewport(0, 0, layer.width, layer.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let used = 0;
    let boundSlot = -1;

    const flush = () => {
      if (!used) return;
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, used), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, used / 7);
      used = 0;
    };

    for (const { p, color, glow = 0, atlas = 0 } of faces) {
      const textured = p[0] && p[0][5] < 0;
      if (textured && atlas !== boundSlot) {
        flush();
        gl.bindTexture(gl.TEXTURE_2D, coatings[atlas] || coatings[0] || placeholder);
        boundSlot = atlas;
      }
      const col = rgba(color);
      const r = (col & 255) / 255;
      const g = ((col >>> 8) & 255) / 255;
      const b = ((col >>> 16) & 255) / 255;
      for (let j = 1; j < p.length - 1; j++) {
        if (used + 21 > data.length) {
          const next = new Float32Array(data.length * 2);
          next.set(data);
          data = next;
        }
        for (const pt of [p[0], p[j], p[j + 1]]) {
          data[used++] = (2 * pt[0]) / W - 1;
          data[used++] = 1 - (2 * pt[1]) / H;
          data[used++] = 1 - 0.44 * pt[2];
          if (pt[5] < 0) {
            data[used++] = pt[3] * pt[2];
            data[used++] = pt[4] * pt[2];
            data[used++] = -pt[2];
          } else {
            data[used++] = pt.length > 3 ? pt[3] / 255 : r;
            data[used++] = pt.length > 3 ? pt[4] / 255 : g;
            data[used++] = pt.length > 3 ? pt[5] / 255 : b;
          }
          data[used++] = glow;
        }
      }
    }
    flush();
    ctx.drawImage(layer, 0, 0, W, H);
    return true;
  };
  return drawHardware;
}

export function lampVisible(x, y, z, faces = state.faces, bias = 0.08) {
  for (const { p } of faces) {
    for (let j = 1; j < p.length - 1; j++) {
      const a = p[0];
      const b = p[j];
      const c = p[j + 1];
      const bx = b[0] - a[0];
      const by = b[1] - a[1];
      const cx = c[0] - a[0];
      const cy = c[1] - a[1];
      const det = bx * cy - by * cx;
      if (Math.abs(det) < 1e-8) continue;
      const u = ((x - a[0]) * cy - (y - a[1]) * cx) / det;
      const v = (bx * (y - a[1]) - by * (x - a[0])) / det;
      if (u >= 0 && v >= 0 && u + v <= 1 && a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]) > 1 / Math.max(0.1, z - bias)) {
        return false;
      }
    }
  }
  return true;
}

export function isOccluded(x, y, z, bias = 0.12) {
  if (z <= 0.22) return true;
  if (lastHardware) return !lampVisible(x, y, z, lastFaces, bias);
  if (!depth || !lastW || !lastH) return false;
  const ix = Math.floor(x * lastScale);
  const iy = Math.floor(y * lastScale);
  if (ix < 0 || iy < 0 || ix >= lastW || iy >= lastH) return false;
  return depth[iy * lastW + ix] > 1 / Math.max(0.1, z - bias);
}

const LAMP_PALETTES = [
  ['rgba(216,255,251,.83)', 'rgba(65,255,234,.44)', 'rgba(45,255,227,0)'],
  ['rgba(255,244,205,.86)', 'rgba(255,196,68,.48)', 'rgba(255,168,38,0)'],
  ['rgba(218,244,255,.86)', 'rgba(78,196,255,.48)', 'rgba(46,142,255,0)'],
  ['rgba(214,255,234,.86)', 'rgba(62,255,176,.48)', 'rgba(34,232,148,0)'],
];

export function paint() {
  if (!state.faces.length) return;
  const { canvas, ctx, W, H, phase, focal } = state;
  const hardware = drawHardware && drawHardware();
  const scale =
    ctx.canvas !== canvas
      ? ctx.canvas.width / W
      : phase === 'garage'
        ? Math.max(2, canvas.width / W)
        : Math.min(1, 1350 / W, 950 / H);
  const w = Math.ceil(W * scale);
  const h = Math.ceil(H * scale);
  if (!hardware) {
    if (!pixels || w !== meshCanvas.width || h !== meshCanvas.height) {
      meshCanvas.width = w;
      meshCanvas.height = h;
      pixels = meshCtx.createImageData(w, h);
      depth = new Float32Array(w * h);
    }
    const buffer = new Uint32Array(pixels.data.buffer);
    buffer.fill(0);
    depth.fill(0);
    for (const face of state.faces) {
      const p = face.p.map(([x, y, z, ...rgb]) => [x * scale, y * scale, z, ...rgb]);
      const col = rgba(face.color);
      const atlasData = face.atlas > 0 ? state.rivalAtlasPixels[face.atlas - 1] || state.atlasPixels : state.atlasPixels;
      for (let i = 1; i < p.length - 1; i++) {
        raster(p[0], p[i], p[i + 1], col, w, h, buffer, face.glow || 0, atlasData);
      }
    }
    meshCtx.putImageData(pixels, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(meshCanvas, 0, 0, w / scale, h / scale);
  }
  for (const [x, y, z, paletteIndex = 0] of state.glints) {
    const ix = Math.floor(x * scale);
    const iy = Math.floor(y * scale);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h || (hardware ? !lampVisible(x, y, z) : depth[iy * w + ix] > 1 / (z - 0.08))) {
      continue;
    }
    const stops = LAMP_PALETTES[paletteIndex] || LAMP_PALETTES[0];
    const radius = clamp((focal * 0.22) / z, 2, 24);
    const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, stops[0]);
    light.addColorStop(0.25, stops[1]);
    light.addColorStop(1, stops[2]);
    ctx.fillStyle = light;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  lastHardware = Boolean(hardware);
  lastScale = scale;
  lastW = w;
  lastH = h;
  lastFaces = lastHardware ? state.faces : [];
  state.glints = [];
  state.faces = [];
}

export function lamp(p, paletteIndex = 0) {
  const [x, y, z] = viewPoint(p);
  if (z > 0.22) state.glints.push([state.fx + (x * state.focal) / z, state.fy - (y * state.focal) / z, z, paletteIndex]);
}

export function tint(hex, n) {
  const v = parseInt(hex.slice(1), 16);
  return 'rgb(' + [v >> 16, (v >> 8) & 255, v & 255].map((k) => clamp(Math.round(k * n), 0, 255)).join(',') + ')';
}

export function line(a, b, color, width = 1) {
  const p = project(a);
  const q = project(b);
  if (!p || !q) return;
  const { ctx } = state;
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  ctx.lineTo(q[0], q[1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
