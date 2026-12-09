import { clamp, mix, smooth } from './math.js';
import { read } from './storage.js';

export const state = {
  canvas: null,
  ctx: null,
  W: 0,
  H: 0,
  sky: null,
  starSky: null,

  clock: 0,
  phase: 'garage',
  yaw: -2.28,
  pitch: 0.35,
  zoom: 1,
  touched: false,

  faces: [],
  glints: [],
  camera: null,
  fx: 0,
  fy: 0,
  focal: 0,
  modelTransform: null,
  displayOffset: [0, 0, 0],

  bay: 0,
  bayTarget: 0,
  bayStart: 0,
  bayClock: -2,
  pickMeshes: [],

  wins: read('wins', 0),
  race: null,
  player: null,
  bots: [],
  particles: [],
  elapsed: 0,
  checkpoint: 0,
  trails: [],
  trailTick: 0,

  gasInputs: new Set(),
  sound: false,
  ac: null,
  osc: null,
  volume: null,

  hooks: {
    onResult: null,
    onStartGame: null,
  },
};

export function bayPosition() {
  return mix(state.bayStart, state.bayTarget, smooth(clamp((state.clock - state.bayClock) / 0.82, 0, 1)));
}
