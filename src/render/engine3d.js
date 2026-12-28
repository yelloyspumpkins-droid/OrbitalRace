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
      'attribute vec3 position; attribute vec3 pigment; attribute float emphasis; attribute float shade; varying mediump vec3 color; varying mediump float bright; varying mediump float vShade; varying mediump float vFog; uniform mediump vec4 uFogColor; void main(){color=pigment;bright=emphasis;vShade=shade;float invZ=max(1.0-position.z,0.0001)/0.44;float dist=1.0/invZ;vFog=uFogColor.a*smoothstep(460.0,820.0,dist);gl_Position=vec4(position,1.0);}'
    )
  );
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      'precision mediump float; varying mediump vec3 color; varying mediump float bright; varying mediump float vShade; varying mediump float vFog; uniform sampler2D coating; uniform vec4 uMeshTint; uniform float uMeshAlpha; uniform mediump vec4 uFogColor; void main(){vec4 surface=color.z<0.0?texture2D(coating,color.xy/(-color.z)):vec4(color,1.0);vec3 lit=mix(surface.rgb*vShade,uMeshTint.rgb,uMeshTint.a);vec3 baseCol=mix(lit,vec3(1.0),bright);float outAlpha=surface.a*uMeshAlpha;if(outAlpha<0.01)discard;gl_FragColor=vec4(mix(baseCol,uFogColor.rgb,vFog)*uMeshAlpha,outAlpha);}'
    )
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    drawHardware = null;
    return null;
  }
  gl.useProgram(program);
  const uMeshTintLoc = gl.getUniformLocation(program, 'uMeshTint');
  const uMeshAlphaLoc = gl.getUniformLocation(program, 'uMeshAlpha');
  const uFogColorLoc = gl.getUniformLocation(program, 'uFogColor');
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [name, offset, size] of [
    ['position', 0, 3],
    ['pigment', 12, 3],
    ['emphasis', 24, 1],
    ['shade', 28, 1],
  ]) {
    const id = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(id);
    gl.vertexAttribPointer(id, size, gl.FLOAT, false, 32, offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  const placeholder = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, placeholder);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const coatings = new Array(10).fill(null);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  const maxAniso = ext ? Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;
  let data = new Float32Array(65536);
  let vBuf = new Float32Array(32768 * 6);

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
    const { canvas, ctx, W, H, faces, meshes, atlasPixels, atlasImage, rivalAtlasImages, rivalAtlasPixels, modelTexImages, camera, fx, fy, focal } = state;
    ensureCoating(0, atlasImage, atlasPixels);
    for (let s = 0; s < 3; s++) {
      ensureCoating(s + 1, rivalAtlasImages[s], rivalAtlasPixels[s]);
    }
    if (modelTexImages) {
      for (let m = 0; m < modelTexImages.length; m++) {
        const img = modelTexImages[m];
        if (img && img.complete && img.naturalWidth > 0) ensureCoating(4 + m, img, true);
      }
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
    let tintKey = '';
    let alphaKey = 1;
    if (uMeshTintLoc) gl.uniform4f(uMeshTintLoc, 0, 0, 0, 0);
    if (uMeshAlphaLoc) gl.uniform1f(uMeshAlphaLoc, 1);
    if (uFogColorLoc) {
      const fc = state.phase !== 'garage' ? state.fogColor : null;
      if (fc) gl.uniform4f(uFogColorLoc, fc[0], fc[1], fc[2], fc[3]);
      else gl.uniform4f(uFogColorLoc, 0, 0, 0, 0);
    }

    const flush = () => {
      if (!used) return;
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, used), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, used / 8);
      used = 0;
    };

    const ensureData = (need) => {
      while (used + need > data.length) {
        const next = new Float32Array(data.length * 2);
        next.set(data);
        data = next;
      }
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
        ensureData(24);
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
          data[used++] = 1.0;
        }
      }
    }

    if (meshes && meshes.length && camera) {
      const camP = camera.p;
      const camR = camera.r;
      const camU = camera.up;
      const camF = camera.front;
      const invW2 = 2 / W;
      const invH2 = 2 / H;
      for (const entry of meshes) {
        const { mesh, origin, scale, roll, tilt, flipXZ, basis, glow: mGlow = 0, atlas, tint: mTint, alpha: mAlpha = 1, modelTransform, displayOffset } = entry;
        if (!mesh) continue;
        const nextTintKey = mTint ? mTint.join(',') : '';
        if (atlas !== boundSlot || nextTintKey !== tintKey || mAlpha !== alphaKey) {
          flush();
          if (atlas !== boundSlot) {
            gl.bindTexture(gl.TEXTURE_2D, coatings[atlas] || placeholder);
            boundSlot = atlas;
          }
          if (nextTintKey !== tintKey) {
            if (uMeshTintLoc) {
              if (mTint) gl.uniform4f(uMeshTintLoc, mTint[0], mTint[1], mTint[2], mTint[3]);
              else gl.uniform4f(uMeshTintLoc, 0, 0, 0, 0);
            }
            tintKey = nextTintKey;
          }
          if (mAlpha !== alphaKey) {
            if (uMeshAlphaLoc) gl.uniform1f(uMeshAlphaLoc, mAlpha);
            alphaKey = mAlpha;
          }
        }
        const { coords, norms, uvs, faces: mFaces } = mesh;
        const nVerts = (coords.length / 3) | 0;
        if (nVerts * 6 > vBuf.length) {
          vBuf = new Float32Array(nVerts * 6);
        }
        const hasRot = Boolean(roll || tilt);
        const cr = hasRot ? Math.cos(roll) : 1;
        const sr = hasRot ? Math.sin(roll) : 0;
        const ct = hasRot ? Math.cos(tilt) : 1;
        const st = hasRot ? Math.sin(tilt) : 0;
        const bR = basis ? basis[0] : null;
        const bU = basis ? basis[1] : null;
        const bT = basis ? basis[2] : null;
        const ox = origin[0];
        const oy = origin[1];
        const oz = origin[2];
        const dxOff = displayOffset[0] - camP[0];
        const dyOff = displayOffset[1] - camP[1];
        const dzOff = displayOffset[2] - camP[2];
        const mtOrigin = modelTransform ? modelTransform.origin : null;
        const mtScale = modelTransform ? modelTransform.scale : 1;

        for (let i = 0, vi = 0; i < nVerts; i++, vi += 6) {
          const i3 = i * 3;
          let lx = coords[i3] * scale;
          let ly = coords[i3 + 1] * scale;
          let lz = coords[i3 + 2] * scale;
          let nx = norms[i3] / 127;
          let ny = norms[i3 + 1] / 127;
          let nz = norms[i3 + 2] / 127;
          if (flipXZ) {
            lx = -lx;
            lz = -lz;
            nx = -nx;
            nz = -nz;
          }
          if (hasRot) {
            const rx = lx * cr - ly * sr;
            const ry0 = lx * sr + ly * cr;
            const ry = ry0 * ct - lz * st;
            const rz = ry0 * st + lz * ct;
            lx = rx;
            ly = ry;
            lz = rz;
            const rnx = nx * cr - ny * sr;
            const rny0 = nx * sr + ny * cr;
            const rny = rny0 * ct - nz * st;
            const rnz = rny0 * st + nz * ct;
            nx = rnx;
            ny = rny;
            nz = rnz;
          }
          if (bR) {
            const bx = lx * bR[0] + ly * bU[0] + lz * bT[0];
            const by = lx * bR[1] + ly * bU[1] + lz * bT[1];
            const bz = lx * bR[2] + ly * bU[2] + lz * bT[2];
            lx = bx;
            ly = by;
            lz = bz;
            const bnx = nx * bR[0] + ny * bU[0] + nz * bT[0];
            const bny = nx * bR[1] + ny * bU[1] + nz * bT[1];
            const bnz = nx * bR[2] + ny * bU[2] + nz * bT[2];
            nx = bnx;
            ny = bny;
            nz = bnz;
          }
          let wx = ox + lx;
          let wy = oy + ly;
          let wz = oz + lz;
          if (mtOrigin) {
            wx = mtOrigin[0] + (wx - mtOrigin[0]) * mtScale;
            wy = mtOrigin[1] + (wy - mtOrigin[1]) * mtScale;
            wz = mtOrigin[2] + (wz - mtOrigin[2]) * mtScale;
          }
          const ax = wx + dxOff;
          const ay = wy + dyOff;
          const az = wz + dzOff;
          const vx = ax * camR[0] + ay * camR[1] + az * camR[2];
          const vy = ax * camU[0] + ay * camU[1] + az * camU[2];
          const vz = ax * camF[0] + ay * camF[1] + az * camF[2];
          vBuf[vi] = vx;
          vBuf[vi + 1] = vy;
          vBuf[vi + 2] = vz;
          if (vz > 0.22) {
            const invZ = 1 / vz;
            vBuf[vi + 3] = fx + vx * focal * invZ;
            vBuf[vi + 4] = fy - vy * focal * invZ;
          } else {
            vBuf[vi + 3] = 0;
            vBuf[vi + 4] = 0;
          }
          const ndotl = nx * 0.34 + ny * 0.84 + nz * -0.42;
          vBuf[vi + 5] = clamp(0.66 + 0.34 * ndotl + (ny > 0 ? 0.08 * ny : 0), 0.46, 1.15);
        }

        const nFaces = mFaces.length;
        for (let f = 0; f < nFaces; f += 3) {
          const i0 = mFaces[f];
          const i1 = mFaces[f + 1];
          const i2 = mFaces[f + 2];
          const b0 = i0 * 6;
          const b1 = i1 * 6;
          const b2 = i2 * 6;
          const z0 = vBuf[b0 + 2];
          const z1 = vBuf[b1 + 2];
          const z2 = vBuf[b2 + 2];
          if (z0 <= 0.22 || z1 <= 0.22 || z2 <= 0.22) continue;
          const sx0 = vBuf[b0 + 3];
          const sx1 = vBuf[b1 + 3];
          const sx2 = vBuf[b2 + 3];
          const sy0 = vBuf[b0 + 4];
          const sy1 = vBuf[b1 + 4];
          const sy2 = vBuf[b2 + 4];
          if ((sx0 < 0 && sx1 < 0 && sx2 < 0) || (sx0 > W && sx1 > W && sx2 > W)) continue;
          if ((sy0 < 0 && sy1 < 0 && sy2 < 0) || (sy0 > H && sy1 > H && sy2 > H)) continue;
          ensureData(24);
          const iz0 = 1 / z0;
          const iz1 = 1 / z1;
          const iz2 = 1 / z2;
          const u0 = uvs[i0 * 2] / 65535;
          const v0 = uvs[i0 * 2 + 1] / 65535;
          const u1 = uvs[i1 * 2] / 65535;
          const v1 = uvs[i1 * 2 + 1] / 65535;
          const u2 = uvs[i2 * 2] / 65535;
          const v2 = uvs[i2 * 2 + 1] / 65535;

          data[used++] = sx0 * invW2 - 1;
          data[used++] = 1 - sy0 * invH2;
          data[used++] = 1 - 0.44 * iz0;
          data[used++] = u0 * iz0;
          data[used++] = v0 * iz0;
          data[used++] = -iz0;
          data[used++] = mGlow;
          data[used++] = vBuf[b0 + 5];

          data[used++] = sx1 * invW2 - 1;
          data[used++] = 1 - sy1 * invH2;
          data[used++] = 1 - 0.44 * iz1;
          data[used++] = u1 * iz1;
          data[used++] = v1 * iz1;
          data[used++] = -iz1;
          data[used++] = mGlow;
          data[used++] = vBuf[b1 + 5];

          data[used++] = sx2 * invW2 - 1;
          data[used++] = 1 - sy2 * invH2;
          data[used++] = 1 - 0.44 * iz2;
          data[used++] = u2 * iz2;
          data[used++] = v2 * iz2;
          data[used++] = -iz2;
          data[used++] = mGlow;
          data[used++] = vBuf[b2 + 5];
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
  if (!state.faces.length && !state.meshes.length) return;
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
  state.meshes = [];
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
