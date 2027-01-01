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
  root.add(playerHolder);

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
    if (kind === 'duel') {
      hemi.color.setHex(0xffe2b0);
      hemi.groundColor.setHex(0x3b1e08);
      hemi.intensity = 2.4;
      keyLight.color.setHex(0xffb347);
      keyLight.intensity = 2.85;
      rimLight.color.setHex(0xff7a2f);
      rimLight.intensity = 1.35;
    } else if (kind === 'highway' || kind === 'fork') {
      hemi.color.setHex(0xd6ecff);
      hemi.groundColor.setHex(0x0c1e3a);
      hemi.intensity = 2.4;
      keyLight.color.setHex(0x8fd3ff);
      keyLight.intensity = 2.85;
      rimLight.color.setHex(0x38bdf8);
      rimLight.intensity = 1.35;
    } else {
      hemi.color.setHex(0xffc6c6);
      hemi.groundColor.setHex(0x2d0f1a);
      hemi.intensity = 2.4;
      keyLight.color.setHex(0xff968d);
      keyLight.intensity = 2.8;
      rimLight.color.setHex(0x7dd3fc);
      rimLight.intensity = 1.15;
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
