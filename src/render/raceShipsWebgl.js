import * as THREE from '../../vendor/three/three.module.js';
import { TAU } from '../core/math.js';
import { state } from '../core/state.js';
import { LANE, LEVEL } from '../data/constants.js';
import { getRivalMesh } from '../data/rivalMeshes.js';
import { forkOffset, duelOffset, starOffset } from '../game/physics.js';
import { laintWallet, equippedShipSkin } from '../game/economy.js';
import { currentBaseBayId } from '../ui/dom.js';
import { createEquippedShipGroup } from './shipMeshWebgl.js';

function curvePoint(x, y, distance, offsetFn) {
  const { player } = state;
  const o0 = offsetFn(player.z);
  const o1 = offsetFn(player.z + distance);
  const o2 = offsetFn(player.z + distance + 4);
  const tx = o2.x - o1.x;
  const ty = o2.y - o1.y;
  const tz = 4;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  const T = [tx / tLen, ty / tLen, tz / tLen];
  let rx = T[2];
  let rz = -T[0];
  const rLen = Math.hypot(rx, rz) || 1;
  rx /= rLen;
  rz /= rLen;
  const ux = T[1] * rz - T[2] * 0;
  const uy = T[2] * rx - T[0] * rz;
  const uz = T[0] * 0 - T[1] * rx;
  return [
    o1.x - o0.x + x * rx + y * ux,
    o1.y - o0.y + y * uy,
    distance + x * rz + y * uz,
  ];
}

function trackPoint(x, y, distance) {
  const { player, race } = state;
  if (race?.kind === 'fork') {
    const branch = race.branch || (player.x < 0 ? 'small' : 'large');
    return curvePoint(x, y, distance, (z) => forkOffset(z, branch));
  }
  if (race?.kind === 'duel') return curvePoint(x, y, distance, duelOffset);
  if (race?.kind === 'highway') return curvePoint(x, y, distance, starOffset);
  const radius = Math.max(1, race?.length || 15000) / TAU;
  const a = distance / radius;
  return [radius - (radius - x) * Math.cos(a), y, (radius - x) * Math.sin(a)];
}

const rivalGeoCache = new Map();
function buildRivalGeometry(idx, meshData) {
  if (rivalGeoCache.has(idx)) return rivalGeoCache.get(idx);
  const { coords, norms, uvs, faces } = meshData;
  const nVerts = coords.length / 3;
  const pos = new Float32Array(nVerts * 3);
  const nrm = new Float32Array(nVerts * 3);
  const uvArr = new Float32Array(nVerts * 2);
  for (let i = 0; i < nVerts; i++) {
    pos[i * 3] = coords[i * 3] / 2000;
    pos[i * 3 + 1] = coords[i * 3 + 1] / 2000;
    pos[i * 3 + 2] = coords[i * 3 + 2] / 2000;
    nrm[i * 3] = norms[i * 3] / 127;
    nrm[i * 3 + 1] = norms[i * 3 + 1] / 127;
    nrm[i * 3 + 2] = norms[i * 3 + 2] / 127;
    uvArr[i * 2] = uvs[i * 2] / 65535;
    uvArr[i * 2 + 1] = uvs[i * 2 + 1] / 65535;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(faces), 1));
  rivalGeoCache.set(idx, geo);
  return geo;
}

export function createRaceShipsLayer() {
  const root = new THREE.Group();

  // Balanced 3-point lighting for metallic GLB ships under ACESFilmic (exposure 0.62)
  const hemi = new THREE.HemisphereLight(0xeef6ff, 0x334155, 2.85);
  root.add(hemi);
  const keyLight = new THREE.DirectionalLight(0xffffff, 3.35);
  keyLight.position.set(10, 20, 24);
  root.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.65);
  rimLight.position.set(-14, -6, -18);
  root.add(rimLight);

  const playerHolder = new THREE.Group();
  playerHolder.rotation.order = 'YXZ';
  const playerModelWrap = new THREE.Group();
  playerModelWrap.rotation.y = Math.PI; // Hangar models face +Z; race forward is -Z
  playerHolder.add(playerModelWrap);

  const machGeo = new THREE.ConeGeometry(1.0, 1.0, 48, 1, true);
  machGeo.rotateX(-Math.PI / 2); // Tip points toward -Z (forward)
  const machMat = new THREE.ShaderMaterial({
    uniforms: {
      uIntensity: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float rim = 1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float edgeGlow = pow(clamp(rim, 0.0, 1.0), 2.1);
        float axial = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float tip = pow(clamp(vUv.y, 0.0, 1.0), 2.8);
        float flicker = 0.88 + 0.12 * sin(uTime * 38.0);
        float alpha = (edgeGlow * 0.78 * axial + tip * 0.55) * uIntensity * flicker;
        if (alpha < 0.01) discard;
        vec3 col = mix(vec3(0.32, 0.84, 1.0), vec3(0.92, 0.99, 1.0), clamp(tip + edgeGlow * 0.4, 0.0, 1.0));
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
    toneMapped: false,
  });
  const machMesh = new THREE.Mesh(machGeo, machMat);
  machMesh.visible = false;
  machMesh.renderOrder = 2;
  playerHolder.add(machMesh);

  root.add(playerHolder);

  const MACH_SPECS = {
    'beta-1': { rx: 1.56, ry: 1.08, len: 4.55, y: 0.22, z: -0.95 },
    'alpha-2': { rx: 1.90, ry: 0.90, len: 4.75, y: 0.16, z: -0.95 },
    'alpha-3': { rx: 1.80, ry: 0.98, len: 4.65, y: 0.18, z: -0.95 },
    'alpha-1': { rx: 2.02, ry: 0.92, len: 4.80, y: 0.18, z: -0.95 },
  };

  let lastPlayerKey = '';
  function syncPlayerShip() {
    const bayId = laintWallet.activeBay || currentBaseBayId() || 'alpha-1';
    const skin = equippedShipSkin();
    const texReady = Boolean(state.atlasImage && state.atlasImage.complete && state.atlasImage.naturalWidth);
    const customReady =
      (bayId === 'beta-1' && Boolean(state.modelTexImages?.[skin.id === 'sportik_dark' ? 7 : 6]?.complete)) ||
      (bayId === 'alpha-2' && Boolean(state.modelTexImages?.[8]?.complete)) ||
      (bayId === 'alpha-3' && Boolean(state.modelTexImages?.[9]?.complete));
    const key = `${bayId}:${skin.id}:${texReady}:${customReady}`;
    if (key === lastPlayerKey) return;
    lastPlayerKey = key;

    const ms = MACH_SPECS[bayId] || MACH_SPECS['alpha-1'];
    machMesh.scale.set(ms.rx, ms.ry, ms.len);
    machMesh.position.set(0, ms.y, ms.z);

    while (playerModelWrap.children.length) playerModelWrap.remove(playerModelWrap.children[0]);
    const built = createEquippedShipGroup(bayId);
    while (built.children.length) {
      const c = built.children[0];
      built.remove(c);
      playerModelWrap.add(c);
    }
  }

  const rivalMaterials = [null, null, null];
  const rivalMatKeys = ['', '', ''];
  const RIVAL_FALLBACKS = ['#38bdf8', '#4ade80', '#c084fc'];

  function getRivalMaterial(idx) {
    const img = state.modelTexImages?.[2 + idx];
    const ready = Boolean(img && img.complete && img.naturalWidth);
    const key = `${idx}:${ready}`;
    if (rivalMaterials[idx] && rivalMatKeys[idx] === key) return rivalMaterials[idx];
    rivalMatKeys[idx] = key;
    if (ready) {
      const tex = new THREE.Texture(img);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      rivalMaterials[idx] = new THREE.MeshStandardMaterial({
        map: tex,
        metalness: 0.25,
        roughness: 0.5,
        side: THREE.DoubleSide,
      });
    } else {
      rivalMaterials[idx] = new THREE.MeshStandardMaterial({
        color: RIVAL_FALLBACKS[idx],
        metalness: 0.35,
        roughness: 0.45,
        side: THREE.DoubleSide,
      });
    }
    return rivalMaterials[idx];
  }

  const rivalPool = [];
  function ensureRivalSlot(slotIdx, profileIdx) {
    let entry = rivalPool[slotIdx];
    const idx = profileIdx % 3;
    const mat = getRivalMaterial(idx);
    if (!entry) {
      const holder = new THREE.Group();
      holder.rotation.order = 'YXZ';
      const meshData = getRivalMesh(idx);
      const geo = meshData ? buildRivalGeometry(idx, meshData) : new THREE.BoxGeometry(2, 0.8, 4);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.y = Math.PI; // Face -Z forward
      holder.add(mesh);
      root.add(holder);
      entry = { holder, mesh, idx };
      rivalPool[slotIdx] = entry;
    } else {
      if (entry.idx !== idx) {
        const meshData = getRivalMesh(idx);
        if (meshData) entry.mesh.geometry = buildRivalGeometry(idx, meshData);
        entry.idx = idx;
      }
      if (entry.mesh.material !== mat) entry.mesh.material = mat;
    }
    return entry;
  }

  function syncLighting(kind) {
    // Bright neutral base so ships never look darkened under ACESFilmic (0.62)
    hemi.color.setHex(0xffffff);
    hemi.groundColor.setHex(0xcbd5e1);
    hemi.intensity = 3.1;
    keyLight.color.setHex(0xffffff);
    keyLight.intensity = 2.95;

    // Contrasting track-tinted rim light
    if (kind === 'duel') {
      rimLight.color.setHex(0xff9d2e);
      rimLight.intensity = 2.9;
    } else if (kind === 'highway' || kind === 'fork') {
      rimLight.color.setHex(0x38bdf8);
      rimLight.intensity = 2.9;
    } else {
      rimLight.color.setHex(0xff5247);
      rimLight.intensity = 2.8;
    }
  }

  function update(isRear = false) {
    const { player, bots, phase, finishFilm, clock, race } = state;
    if (!player) {
      root.visible = false;
      return;
    }
    root.visible = true;
    syncLighting(race?.kind);

    syncPlayerShip();
    const px = player.x * LANE;
    const py = player.y * LEVEL;
    if (isRear || phase === 'wreck') {
      playerHolder.visible = false;
    } else {
      playerHolder.visible = true;
      const finishAge = phase === 'result' && finishFilm ? finishFilm.age : null;
      const sway = finishAge === null ? 1 : Math.max(0, 1 - finishAge / 10);
      const bobY = Math.sin((clock || 0) * 3.1) * 0.08 * sway;
      playerHolder.position.set(px, py + bobY, 0);
      const roll = phase === 'race' ? (state.shipRoll || 0) : 0;
      const tilt = phase === 'race' ? (state.shipTilt || 0) : 0;
      playerHolder.rotation.set(tilt, 0, roll);
      const kmh = (player.v || 0) * 3.6;
      if (phase === 'race' && kmh >= 900) {
        machMesh.visible = true;
        machMat.uniforms.uIntensity.value = Math.min(1, Math.max(0.25, (kmh - 900) / 140));
        machMat.uniforms.uTime.value = clock || 0;
      } else {
        machMesh.visible = false;
      }
    }

    let used = 0;
    if (bots && bots.length) {
      for (let i = 0; i < bots.length; i++) {
        const b = bots[i];
        if (!b || b.destroyedAt != null) continue;
        const dz = b.z - player.z;
        if (Math.abs(dz) > 800) continue;
        const profileIdx = b.profileIndex ?? (i % 3);
        const slot = ensureRivalSlot(used++, profileIdx);
        const pt = trackPoint(b.x * LANE, b.y * LEVEL, dz);
        const ahead = trackPoint(b.x * LANE, b.y * LEVEL, dz + 5);
        const yaw = -Math.atan2(ahead[0] - pt[0], ahead[2] - pt[2]);
        slot.holder.position.set(pt[0], pt[1], -pt[2]);
        slot.holder.rotation.set(b.tilt ?? 0, yaw, b.roll ?? 0);
        slot.holder.visible = true;
      }
    }
    for (let i = used; i < rivalPool.length; i++) {
      rivalPool[i].holder.visible = false;
    }
  }

  return { root, update };
}
