import { clamp, mix } from '../core/math.js';
import { state } from '../core/state.js';

const meshCanvas = document.createElement('canvas');
const meshCtx = meshCanvas.getContext('2d');
const palette = new Map();
let pixels;
let depth;
let drawHardware = null;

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

export function clipFace(points) {
  const view = points.map(viewPoint);
  const out = [];
  let a = view[view.length - 1];
  for (const b of view) {
    if ((a[2] > 0.22) !== (b[2] > 0.22)) {
      const t = (0.22 - a[2]) / (b[2] - a[2]);
      out.push([mix(a[0], b[0], t), mix(a[1], b[1], t), 0.22]);
    }
    if (b[2] > 0.22) out.push(b);
    a = b;
  }
  const { fx, fy, focal } = state;
  return out.map(([x, y, z]) => [fx + (x * focal) / z, fy - (y * focal) / z, 1 / z]);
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

export function raster(a, b, c, color, w, h, buffer) {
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
        buffer[i] = color;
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
      'attribute vec3 position; attribute vec3 pigment; varying lowp vec3 color; void main(){color=pigment;gl_Position=vec4(position,1.0);}'
    )
  );
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      'precision mediump float; varying lowp vec3 color; void main(){gl_FragColor=vec4(color,1.0);}'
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
  for (const [name, offset] of [['position', 0], ['pigment', 12]]) {
    const id = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(id);
    gl.vertexAttribPointer(id, 3, gl.FLOAT, false, 24, offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  let data = new Float32Array(65536);

  drawHardware = function draw() {
    if (gl.isContextLost()) return false;
    const { canvas, ctx, W, H, faces } = state;
    if (layer.width !== canvas.width || layer.height !== canvas.height) {
      layer.width = canvas.width;
      layer.height = canvas.height;
    }
    gl.viewport(0, 0, layer.width, layer.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let used = 0;
    for (const { p, color } of faces) {
      const col = rgba(color);
      const r = (col & 255) / 255;
      const g = ((col >>> 8) & 255) / 255;
      const b = ((col >>> 16) & 255) / 255;
      for (let j = 1; j < p.length - 1; j++) {
        if (used + 18 > data.length) {
          const next = new Float32Array(data.length * 2);
          next.set(data);
          data = next;
        }
        for (const pt of [p[0], p[j], p[j + 1]]) {
          data[used++] = (2 * pt[0]) / W - 1;
          data[used++] = 1 - (2 * pt[1]) / H;
          data[used++] = 1 - 0.44 * pt[2];
          data[used++] = r;
          data[used++] = g;
          data[used++] = b;
        }
      }
    }
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, used), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, used / 6);
    ctx.drawImage(layer, 0, 0, W, H);
    return true;
  };
  return drawHardware;
}

export function lampVisible(x, y, z) {
  for (const { p } of state.faces) {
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
      if (u >= 0 && v >= 0 && u + v <= 1 && a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]) > 1 / (z - 0.08)) {
        return false;
      }
    }
  }
  return true;
}

export function paint() {
  if (!state.faces.length) return;
  const { canvas, ctx, W, H, phase, focal } = state;
  const hardware = drawHardware && drawHardware();
  const scale = phase === 'garage' ? Math.max(2, canvas.width / W) : Math.min(1, 1350 / W, 950 / H);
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
      const p = face.p.map(([x, y, z]) => [x * scale, y * scale, z]);
      const col = rgba(face.color);
      for (let i = 1; i < p.length - 1; i++) {
        raster(p[0], p[i], p[i + 1], col, w, h, buffer);
      }
    }
    meshCtx.putImageData(pixels, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(meshCanvas, 0, 0, w / scale, h / scale);
  }
  for (const [x, y, z] of state.glints) {
    const ix = Math.floor(x * scale);
    const iy = Math.floor(y * scale);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h || (hardware ? !lampVisible(x, y, z) : depth[iy * w + ix] > 1 / (z - 0.08))) {
      continue;
    }
    const radius = clamp((focal * 0.22) / z, 2, 24);
    const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, 'rgba(216,255,251,.83)');
    light.addColorStop(0.25, 'rgba(65,255,234,.44)');
    light.addColorStop(1, 'rgba(45,255,227,0)');
    ctx.fillStyle = light;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  state.glints = [];
  state.faces = [];
}

export function lamp(p) {
  const [x, y, z] = viewPoint(p);
  if (z > 0.22) state.glints.push([state.fx + (x * state.focal) / z, state.fy - (y * state.focal) / z, z]);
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
