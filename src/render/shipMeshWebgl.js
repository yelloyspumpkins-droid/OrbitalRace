import * as THREE from '../../vendor/three/three.module.js';
import { state } from '../core/state.js';
import { getHangarBay } from '../data/constants.js';
import { hullXYZ, hullPanels, hullOutlets } from '../data/hullMesh.js';
import { getSportikMesh } from '../data/sportikMesh.js';
import { getAlpha2Mesh } from '../data/alpha2Mesh.js';
import { getAlpha3Mesh } from '../data/alpha3Mesh.js';
import { currentBaseBayId } from '../ui/dom.js';
import { equippedShipSkin } from '../game/economy.js';

function computeSmoothNormals(pos, indices = null, creaseDot = 0.38) {
  const nVerts = pos.length / 3;
  const nTris = indices ? indices.length / 3 : nVerts / 3;
  const faceNorms = new Float32Array(nTris * 3);
  const posKey = new Int32Array(nVerts);
  const accum = new Map();

  for (let i = 0; i < nVerts; i++) {
    // Spatial hash key at ~1mm precision to weld UV-seam / non-indexed duplicates
    const kx = Math.round(pos[i * 3] * 800);
    const ky = Math.round(pos[i * 3 + 1] * 800);
    const kz = Math.round(pos[i * 3 + 2] * 800);
    const key = `${kx},${ky},${kz}`;
    let bucket = accum.get(key);
    if (!bucket) {
      bucket = [0, 0, 0, accum.size];
      accum.set(key, bucket);
    }
    posKey[i] = bucket[3];
  }
  const buckets = Array.from(accum.values());

  for (let t = 0; t < nTris; t++) {
    const i0 = indices ? indices[t * 3] : t * 3;
    const i1 = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const i2 = indices ? indices[t * 3 + 2] : t * 3 + 2;
    const ax = pos[i0 * 3], ay = pos[i0 * 3 + 1], az = pos[i0 * 3 + 2];
    const bx = pos[i1 * 3] - ax, by = pos[i1 * 3 + 1] - ay, bz = pos[i1 * 3 + 2] - az;
    const cx = pos[i2 * 3] - ax, cy = pos[i2 * 3 + 1] - ay, cz = pos[i2 * 3 + 2] - az;
    const nx = by * cz - bz * cy;
    const ny = bz * cx - bx * cz;
    const nz = bx * cy - by * cx;
    faceNorms[t * 3] = nx;
    faceNorms[t * 3 + 1] = ny;
    faceNorms[t * 3 + 2] = nz;
    for (const vi of [i0, i1, i2]) {
      const b = buckets[posKey[vi]];
      b[0] += nx;
      b[1] += ny;
      b[2] += nz;
    }
  }

  for (const b of buckets) {
    const len = Math.hypot(b[0], b[1], b[2]) || 1;
    b[0] /= len;
    b[1] /= len;
    b[2] /= len;
  }

  const out = new Float32Array(nVerts * 3);
  for (let t = 0; t < nTris; t++) {
    const fnx = faceNorms[t * 3], fny = faceNorms[t * 3 + 1], fnz = faceNorms[t * 3 + 2];
    const flen = Math.hypot(fnx, fny, fnz) || 1;
    const ux = fnx / flen, uy = fny / flen, uz = fnz / flen;
    for (let k = 0; k < 3; k++) {
      const vi = indices ? indices[t * 3 + k] : t * 3 + k;
      const b = buckets[posKey[vi]];
      const dot = b[0] * ux + b[1] * uy + b[2] * uz;
      if (dot >= creaseDot) {
        out[vi * 3] = b[0];
        out[vi * 3 + 1] = b[1];
        out[vi * 3 + 2] = b[2];
      } else {
        out[vi * 3] = ux;
        out[vi * 3 + 1] = uy;
        out[vi * 3 + 2] = uz;
      }
    }
  }
  return out;
}

let cachedHullGeo = null;
export function buildShipGeometry() {
  if (cachedHullGeo) return cachedHullGeo;
  const pos = [];
  const uvs = [];
  const verts = [];
  for (let i = 0; i < hullXYZ.length; i += 3) {
    verts.push([hullXYZ[i] / 4000, hullXYZ[i + 1] / 4000, hullXYZ[i + 2] / 4000]);
  }
  for (let i = 0, tile = 0; i < hullPanels.byteLength; i += 9, tile++) {
    const k = [
      hullPanels.getUint16(i, true),
      hullPanels.getUint16(i + 2, true),
      hullPanels.getUint16(i + 4, true),
      hullPanels.getUint16(i + 6, true),
    ];
    const tx = (tile % 48) * 40 + 4.5;
    const ty = Math.floor(tile / 48) * 40 + 4.5;
    const qUV = [
      [tx / 2048, ty / 2048],
      [(tx + 31) / 2048, ty / 2048],
      [(tx + 31) / 2048, (ty + 31) / 2048],
      [tx / 2048, (ty + 31) / 2048],
    ];
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
      for (const idx of [a, b, c]) {
        const v = verts[k[idx]];
        pos.push(v[0], v[1], v[2]);
        uvs.push(qUV[idx][0], qUV[idx][1]);
      }
    }
  }
  const posArr = new Float32Array(pos);
  const nrmArr = computeSmoothNormals(posArr, null, 0.35);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  cachedHullGeo = geo;
  return geo;
}

function buildPlaceholderShipGroup(bayId) {
  const bay = getHangarBay(bayId);
  const variant = bay.num % 3;
  const spanScale = variant === 0 ? 1.07 : variant === 1 ? 0.92 : 1.0;
  const lenScale = variant === 1 ? 1.06 : 0.98;
  const accent = bay.accent || '#eab308';
  const group = new THREE.Group();

  const rim = [
    [0, 3.12 * lenScale],
    [0.54 * spanScale, 2.10 * lenScale],
    [1.18 * spanScale, 0.72],
    [1.76 * spanScale, -1.08],
    [1.58 * spanScale, -2.42],
    [0.72 * spanScale, -2.58],
    [-0.72 * spanScale, -2.58],
    [-1.58 * spanScale, -2.42],
    [-1.76 * spanScale, -1.08],
    [-1.18 * spanScale, 0.72],
    [-0.54 * spanScale, 2.10 * lenScale],
  ];
  const shape = new THREE.Shape();
  rim.forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
  shape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.14,
    bevelSegments: 2,
  });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.24, 0);
  const hullMat = new THREE.MeshStandardMaterial({ color: '#3b4454', metalness: 0.45, roughness: 0.42 });
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hullMesh.userData.pickTab = 'ship';
  group.add(hullMesh);

  const stripeMat = new THREE.MeshStandardMaterial({ color: accent, metalness: 0.35, roughness: 0.4 });
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.9 * spanScale, 0.06, 0.65), stripeMat);
  stripe.position.set(0, 0.4, 1.55 * lenScale);
  stripe.userData.pickTab = 'ship';
  group.add(stripe);

  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.28, 1.55),
    new THREE.MeshStandardMaterial({ color: '#243b53', metalness: 0.65, roughness: 0.2 })
  );
  canopy.position.set(0, 0.46, 0.15);
  canopy.userData.pickTab = 'ship';
  group.add(canopy);

  const sideMat = new THREE.MeshStandardMaterial({ color: '#2b323f', metalness: 0.5, roughness: 0.45 });
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 1.4), sideMat);
    pod.position.set(side * 1.38 * spanScale, 0.08, -1.48);
    pod.userData.pickTab = 'ship';
    group.add(pod);
    if (variant === 0) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 0.95), stripeMat);
      fin.position.set(side * 1.78 * spanScale, 0.24, -1.8);
      fin.rotation.z = side * 0.28;
      fin.userData.pickTab = 'ship';
      group.add(fin);
    }
  }
  if (variant === 1) {
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.62, 1.1), stripeMat);
    vFin.position.set(0, 0.62, -1.85);
    vFin.userData.pickTab = 'ship';
    group.add(vFin);
  } else if (variant === 2) {
    for (const side of [-1, 1]) {
      const fFin = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.07, 0.72), stripeMat);
      fFin.position.set(side * 0.95 * spanScale, 0.1, 1.45);
      fFin.userData.pickTab = 'ship';
      group.add(fFin);
    }
  }
  return group;
}

const customGeoCache = new Map();
function buildCustomShipGeometry(cacheKey, meshData) {
  if (customGeoCache.has(cacheKey)) return customGeoCache.get(cacheKey);
  const { coords, uvs, faces } = meshData;
  const nVerts = coords.length / 3;
  const pos = new Float32Array(nVerts * 3);
  const uvArr = new Float32Array(nVerts * 2);
  for (let i = 0; i < nVerts; i++) {
    pos[i * 3] = coords[i * 3] / 2000;
    pos[i * 3 + 1] = coords[i * 3 + 1] / 2000;
    pos[i * 3 + 2] = coords[i * 3 + 2] / 2000;
    uvArr[i * 2] = uvs[i * 2] / 65535;
    uvArr[i * 2 + 1] = uvs[i * 2 + 1] / 65535;
  }
  const idxArr = new Uint16Array(faces);
  const nrm = computeSmoothNormals(pos, idxArr, 0.25);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
  customGeoCache.set(cacheKey, geo);
  return geo;
}

export function createEquippedShipGroup(bayId = currentBaseBayId()) {
  const grp = new THREE.Group();
  const skin = equippedShipSkin();
  const customSpec =
    bayId === 'beta-1'
      ? { mesh: getSportikMesh(), texIdx: skin.id === 'sportik_dark' ? 7 : 6, fallback: '#1c2b45' }
      : bayId === 'alpha-2'
        ? { mesh: getAlpha2Mesh(), texIdx: 8, fallback: '#7ec8f2' }
        : bayId === 'alpha-3'
          ? { mesh: getAlpha3Mesh(), texIdx: 9, fallback: '#1c1f26' }
          : null;
  const customImg = customSpec ? state.modelTexImages?.[customSpec.texIdx] : null;
  const customReady = Boolean(customImg && customImg.complete && customImg.naturalWidth);
  if (customSpec) {
    const geo = buildCustomShipGeometry(bayId, customSpec.mesh);
    let mat;
    if (customReady) {
      const tex = new THREE.Texture(customImg);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      mat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.16, roughness: 0.64, side: THREE.DoubleSide });
    } else {
      mat = new THREE.MeshStandardMaterial({ color: customSpec.fallback, metalness: 0.25, roughness: 0.58, side: THREE.DoubleSide });
    }
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.pickTab = 'ship';
    grp.add(m);
  } else if (bayId && bayId !== 'alpha-1') {
    grp.add(buildPlaceholderShipGroup(bayId));
  } else if (bayId === 'alpha-1') {
    const geo = buildShipGeometry();
    let mat;
    if (state.atlasImage && !skin.hullTint) {
      const tex = new THREE.Texture(state.atlasImage);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      mat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.16, roughness: 0.64, side: THREE.DoubleSide });
    } else {
      mat = new THREE.MeshStandardMaterial({ color: skin.hullTint || '#b91c3b', metalness: 0.22, roughness: 0.6, side: THREE.DoubleSide });
    }
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.pickTab = 'ship';
    grp.add(m);

    const nozMat = new THREE.MeshBasicMaterial({ color: skin.nozzle || '#67e8f9' });
    for (const [ox, oy, oz] of hullOutlets) {
      const noz = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.12), nozMat);
      noz.position.set(ox, oy, oz - 0.05);
      grp.add(noz);
    }
  }
  return grp;
}
