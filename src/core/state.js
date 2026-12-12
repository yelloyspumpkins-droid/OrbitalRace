import { clamp, mix, smooth } from './math.js';
import { read } from './storage.js';

export const state = {
  canvas: null,
  ctx: null,
  W: 0,
  H: 0,
  sky: null,
  planetSprite: null,
  starSky: null,

  atlasImage: null,
  atlasPixels: null,
  rivalAtlasImages: [null, null, null],
  rivalAtlasPixels: [null, null, null],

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
  crewHintDismissed: Boolean(read('crewHintDismissed', false)),
  pickMeshes: [],
  hoverPoint: null,
  hoverGlow: { ship: 0, pilot: 0 },
  fingers: new Map(),

  wins: read('wins', 0),
  race: null,
  player: null,
  bots: [],
  particles: [],
  meteors: [],
  elapsed: 0,
  checkpoint: 0,
  trails: [],
  trailTick: 0,

  finishFilm: null,
  pilotView: null,

  gasInputs: new Set(),
  brakeInputs: new Set(),
  braking: false,
  steer: { x: 0, y: 0 },
  joySteer: { x: 0, y: 0 },
  keys: new Set(),
  shipRoll: 0,
  shipTilt: 0,
  lastCountBeep: 0,
  lastWarnBeep: 0,
  barrierHitCool: 0,
  collisionNoticeTimer: 0,
  barrierProximity: 0,
  barrierDir: { x: 0, y: 0 },
  offTrackTimer: 0,
  lastOffBeep: 0,
  returnPoint: null,
  slipstream: 0,
  meteorNoticeShown: false,
  meteorNoticeTimer: 0,
  prefs: {
    invertY: Boolean(read('pref_invertY', false)),
    sensitivity: Number(read('pref_sensitivity', 1)) || 1,
    lockRaceCam: Boolean(read('pref_lockRaceCam', false)),
    floatingStick: read('pref_floatingStick', true) !== false,
    music: read('pref_music', true) !== false,
  },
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
