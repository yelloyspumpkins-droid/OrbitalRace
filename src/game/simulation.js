import { TAU, random, clamp, mix } from '../core/math.js';
import { save, savedRace } from '../core/storage.js';
import { state } from '../core/state.js';
import {
  LANE,
  LEVEL,
  FORK_AT,
  GUARD_RADIUS,
  GUARD_AXIS_Y,
  BARRIER_MARGIN,
  CORRIDOR_HALF_X,
  CORRIDOR_HALF_Y,
  SMALL_CORRIDOR_HALF_Y,
  ALIAS_ROOTS,
  ALIAS_TAILS,
} from '../data/constants.js';
import { RIVAL_TRAJECTORIES } from '../data/rivalTrajectories.js';
import {
  playCountdownBeep,
  playExplosionSfx,
  playFinishSfx,
  playBarrierWarningSfx,
  playOffTrackBeep,
  playMeteorFlybySfx,
  playLevelUpSfx,
} from '../audio/sound.js';
import { reactionTicks, newRaceId, playerStats, rivalDifficultyFactor, laintWallet, refreshLaints, getShipIntegrity, applyShipRaceDamage } from './economy.js';
import {
  playerProfile,
  profile,
  rivalCruise,
  vehicle,
  shift,
  stepMove,
  stepFreeMove,
  resolveBarrierHit,
  advance,
  makeFields,
  insideField,
  traffic,
  makeMeteorZones,
  spawnMeteorSalvo,
  makeBoostPads,
  makeIonZones,
  makeDynamicEvents,
  starOffset,
  duelOffset,
} from './physics.js';
import {
  $,
  haptic,
  modal,
  hideDialog,
  closeFleet,
  closeSettings,
  setCleanScreen,
  releaseGas,
  syncTheme,
  modeOptions,
  updateResume,
  currentBaseBayId,
} from '../ui/dom.js';
import { hud } from '../ui/hud.js';

export function cyberAlias(taken) {
  let nick;
  do {
    nick =
      ALIAS_ROOTS[Math.floor(Math.random() * ALIAS_ROOTS.length)] +
      ALIAS_TAILS[Math.floor(Math.random() * ALIAS_TAILS.length)];
  } while (taken.has(nick));
  taken.add(nick);
  return nick;
}

export function assignRivalNames() {
  const taken = new Set(['Rill']);
  for (const rival of state.bots) {
    if (!rival.alias || taken.has(rival.alias)) rival.alias = cyberAlias(taken);
    else taken.add(rival.alias);
  }
}

export function snap() {
  return { race: state.race, player: state.player, bots: state.bots };
}

function resetSteer() {
  state.keys.clear();
  state.steer.x = 0;
  state.steer.y = 0;
  state.joySteer.x = 0;
  state.joySteer.y = 0;
  const knob = $('knob');
  if (knob) knob.style.transform = '';
}

export function activate() {
  closeFleet();
  closeSettings();
  setCleanScreen(false);
  document.body.classList.add('raceDisplay');
  syncTheme(state.race.kind === 'orbit' ? 'orbit' : state.race.kind === 'duel' ? 'duel' : 'star');
  document.body.classList.remove('inGarage');
  hideDialog();
  state.race.fields ??= makeFields(state.race.length);
  state.race.meteorZones ??= makeMeteorZones(state.race.kind, state.race.length);
  $('garage').hidden = true;
  $('race').hidden = false;
  releaseGas();
  resetSteer();
  state.yaw = 0;
  state.pitch = 0.2;
  state.zoom = 1;
  state.phase = 'countdown';
  state.elapsed = 3;
  state.shipRoll = 0;
  state.shipTilt = 0;
  state.lastCountBeep = 4;
  state.lastWarnBeep = 0;
  state.barrierHitCool = 0;
  state.collisionNoticeTimer = 0;
  state.barrierProximity = 0;
  state.barrierFlash = 0;
  state.barrierSparks = [];
  state.wreckInertia = 0;
  state.scatteredDebris = [];
  state.ionWind = 0;
  state.hullFlashColor = '';
  state.hullFlashTimer = 0;
  state.rearThreat = false;
  state.hullDamage = 0;
  state.gateFlashTimer = 0;
  state.offTrackTimer = 0;
  state.returnPoint = null;
  const notice = $('collisionNotice');
  if (notice) notice.hidden = true;
  state.rivalElimNoticeText = '';
  state.rivalElimNoticeTimer = 0;
  const elimNotice = $('rivalElimNotice');
  if (elimNotice) elimNotice.hidden = true;
  const offNotice = $('offTrackNotice');
  if (offNotice) offNotice.hidden = true;
  state.checkpoint = 0;
  state.particles = [];
  state.meteors = [];
  state.meteorNoticeShown = false;
  state.meteorNoticeTimer = 0;
  state.trails = [];
  state.trailTick = 0;
  hud();
}

export function startGame(resume = false) {
  const bayId = currentBaseBayId();
  if (!bayId) {
    modal('<h2>лайнлид недоступен</h2>');
    return;
  }
  if (!resume && getShipIntegrity(bayId) <= 10) {
    state.hooks.onLaunchBlocked?.(bayId);
    return;
  }
  const old = resume && savedRace();
  if (old) {
    ({ race: state.race, player: state.player, bots: state.bots } = old);
    state.player.vx ??= 0;
    state.player.vy ??= 0;
    if (state.race.length === 10000 && (state.race.kind == null || state.race.kind === 'orbit')) {
      state.race.length = 15000;
      const extra = makeFields(15000).slice(-1);
      state.race.fields = [...(state.race.fields ?? []), ...extra];
    }
    const rTheme = state.race.kind === 'orbit' ? 'orbit' : state.race.kind === 'duel' ? 'duel' : 'star';
    syncTheme(rTheme);
    modeOptions();
    state.race.kind ??= 'orbit';
    if (!Number.isFinite(state.race.length) || state.race.length <= 0) {
      state.race.length =
        state.race.kind === 'fork'
          ? 20000
          : state.race.kind === 'duel'
            ? 19000
            : state.race.kind === 'highway'
              ? 27000
              : 15000;
    }
    $('mode').value = state.race.kind === 'fork' ? 'fork' : String(state.race.length / 1000);
    if (!$('mode').value) modeOptions();
    state.race.boostPads ??= makeBoostPads(state.race.kind, state.race.length);
    state.race.ionZones ??= makeIonZones(state.race.kind, state.race.length);
    state.race.dynamicEvents ??= makeDynamicEvents(state.race.kind, state.race.length);
    state.race.damageTaken ??= { hull: 0, wings: 0, engine: 0, stabilizers: 0 };
    if (state.race.kind === 'highway' && state.bots.some((b) => b.cruise == null)) state.bots = traffic();
  } else {
    const routeVal = $('route').value;
    let mode = $('mode').value;
    if (!mode) {
      modeOptions();
      mode = $('mode').value;
    }
    const kind =
      routeVal === 'duel'
        ? 'duel'
        : mode === 'fork'
          ? 'fork'
          : Number(mode) === 27 || Number(mode) === 40 || Number(mode) === 20
            ? 'highway'
            : 'orbit';
    const rawLen = Number(mode) * 1000;
    const length =
      kind === 'fork'
        ? 20000
        : kind === 'duel'
          ? 19000
          : Number.isFinite(rawLen) && rawLen > 0
            ? rawLen
            : kind === 'highway'
              ? 27000
              : 15000;
    state.race = {
      kind,
      length,
      time: 0,
      gas: 0,
      rookie: kind === 'orbit' && state.wins === 0,
      branch: null,
      choice: 'large',
      barrierHits: 0,
      overtakes: 0,
      maxKmh: 0,
      boostPadsCollected: 0,
      slipstreamTime: 0,
      offTrackHits: 0,
      startIntegrity: getShipIntegrity(bayId),
      boostPads: makeBoostPads(kind, length),
      ionZones: makeIonZones(kind, length),
      dynamicEvents: makeDynamicEvents(kind, length),
      damageTaken: { hull: 0, wings: 0, engine: 0, stabilizers: 0 },
    };
    state.player = vehicle(0, 0, 0);
    state.bots =
      kind === 'orbit'
        ? [vehicle(-1, 0, 0), vehicle(1, 0, 0), vehicle(0, 1, 0)]
        : kind === 'duel'
          ? [Object.assign(vehicle(0.65, 0, 14), { isAce: true })]
          : [];
    if (kind === 'highway') state.bots = traffic();
    save('checkpoint', null);
  }
  state.race.startIntegrity ??= getShipIntegrity(bayId);
  state.race.boostPadsCollected ??= 0;
  state.race.slipstreamTime ??= 0;
  state.race.offTrackHits ??= 0;
  state.boostPadTimer = 0;
  state.checkpointBoostTimer = 0;
  state.lastCheckpointRing = -1;
  state.magneticTimer = 0;
  state.turbulenceTimer = 0;
  state.heat = 0;
  state.overheated = false;
  state.ventBurstTimer = 0;
  state.driftPulseTimer = 0;
  state.driftDir = 0;
  state.prevGas = 0;
  state.ringShockwaves = [];
  const trajOffset = Math.floor(Math.random() * RIVAL_TRAJECTORIES.length);
  state.bots.forEach((b, i) => {
    b.profileIndex = b.isAce ? 2 : i % 3;
    if (state.race.kind === 'orbit' && b.trajectoryIndex == null) {
      b.trajectoryIndex = (trajOffset + i) % RIVAL_TRAJECTORIES.length;
    }
    const p = profile(b, state.player, state.bots);
    b.v = clamp(b.v, 0, p.maxSpeed);
    if (b.driveSpeed != null) b.driveSpeed = clamp(b.driveSpeed, 0, p.maxSpeed);
  });
  state.race.rewardId ??= newRaceId();
  assignRivalNames();
  const routeLabel =
    state.race.kind === 'orbit'
      ? 'Орбита Кюгианун'
      : state.race.kind === 'duel'
        ? 'Янтарный рубеж'
        : 'Звездная трасса';
  const modeLabel =
    state.race.kind === 'fork'
      ? 'Развилка 32'
      : state.race.kind === 'duel'
        ? 'Дуэль 1 на 1 · 19 км'
        : state.race.kind === 'highway'
          ? `Шоссе ${Math.round(state.race.length / 1000)} км`
          : `${Math.round(state.race.length / 1000)} км`;
  const diffMult = rivalDifficultyFactor();
  state.raceBannerText = `${routeLabel} · ${modeLabel} · Сложность ×${diffMult.toFixed(2)}`;
  state.raceBannerTimer = 2.8;
  activate();
}

export function restartRace() {
  $('route').value = state.race.kind === 'orbit' ? 'orbit' : state.race.kind === 'duel' ? 'duel' : 'star';
  modeOptions();
  $('mode').value = state.race.kind === 'fork' ? 'fork' : String(state.race.length / 1000);
  if (!$('mode').value) modeOptions();
  startGame();
}

export function garage() {
  closeSettings();
  resetSteer();
  state.hoverPoint = null;
  state.hoverGlow.ship = state.hoverGlow.pilot = 0;
  setCleanScreen(false);
  document.body.classList.remove('raceDisplay');
  document.body.classList.add('inGarage');
  hideDialog();
  state.phase = 'garage';
  state.shipRoll = 0;
  state.shipTilt = 0;
  $('garage').hidden = false;
  $('race').hidden = true;
  state.yaw = -Math.PI;
  state.pitch = 0.23;
  state.zoom = 1;
  updateResume();
}

export function beginFinishFilm() {
  const entrants = [state.player, ...state.bots];
  state.finishFilm = {
    age: 0,
    x: state.player.x * LANE,
    y: state.player.y * LEVEL,
    z: state.player.z,
    speeds: entrants.map((v) => clamp(v.v * 0.015, 1.2, 3.4)),
    screens: [],
  };
}

export function finish(crash) {
  releaseGas();
  resetSteer();
  state.phase = crash ? 'wreck' : 'result';
  state.elapsed = 0;
  save('checkpoint', null);
  if (state.race && !state.race.damageApplied) {
    state.race.damageApplied = true;
    const d = (state.race.damageTaken ??= { hull: 0, wings: 0, engine: 0, stabilizers: 0 });
    if (!crash && state.race.time > 3) {
      d.engine += 1;
      d.hull += 1;
    }
    applyShipRaceDamage(d, currentBaseBayId());
  }
  if (crash) return;
  state.gateFlashTimer = 0.45;
  $('race').hidden = true;
  const place = 1 + state.bots.filter((b) => b.destroyedAt == null && b.z >= state.race.length).length;
  playFinishSfx(place === 1);
  if (place === 1 && state.race.kind === 'orbit') {
    state.wins++;
    save('wins', state.wins);
  }
  beginFinishFilm();
  state.hooks.onResult?.(place);
}

export function loseRace() {
  releaseGas();
  resetSteer();
  state.phase = 'lost';
  state.elapsed = 0;
  save('checkpoint', null);
  if (state.race && !state.race.damageApplied) {
    state.race.damageApplied = true;
    applyShipRaceDamage(state.race.damageTaken ?? {}, currentBaseBayId());
  }
  $('race').hidden = true;
  playFinishSfx(false);
}

export function enterMarketWelcome() {
  releaseGas();
  resetSteer();
  state.phase = 'market';
  state.elapsed = 0;
  state.marketApproach = { t: 0, welcomed: false, canShop: false };
  save('checkpoint', null);
  if (state.race && !state.race.damageApplied) {
    state.race.damageApplied = true;
    const d = (state.race.damageTaken ??= { hull: 0, wings: 0, engine: 0, stabilizers: 0 });
    if (state.race.time > 3) {
      d.engine += 1;
      d.hull += 1;
    }
    applyShipRaceDamage(d, currentBaseBayId());
  }
  $('race').hidden = true;
}

export function spawnScatteredDebris(field, ox, oy) {
  if (!field) return;
  for (let i = 0; i < 8; i++) {
    const ang = (TAU * i) / 8 + (random() - 0.5) * 0.5;
    const latSpeed = 5 + random() * 11;
    state.scatteredDebris.push({
      x: ox + (random() - 0.5) * 3.5,
      y: oy + (random() - 0.5) * 2.5,
      z: field.z + (random() - 0.5) * 10,
      vx: Math.cos(ang) * latSpeed,
      vy: Math.sin(ang) * latSpeed * 0.72,
      vz: (random() - 0.2) * 26,
      w: 0.75 + random() * 0.7,
      h: 0.45 + random() * 0.45,
      rot: random() * TAU,
      vrot: (random() - 0.5) * 6,
      life: 8.5,
      hit: false,
    });
  }
  if (state.scatteredDebris.length > 40) {
    state.scatteredDebris.splice(0, state.scatteredDebris.length - 40);
  }
}

export function explode(bulk) {
  playExplosionSfx();
  haptic([45, 30, 65]);
  state.wreckInertia = clamp(state.player.v * 0.42, 0, 110);
  state.particles = Array.from({ length: 85 }, (_, n) => ({
    vx: bulk[0] + (random() - 0.5) * 22,
    vy: bulk[1] + (random() - 0.5) * 16,
    vz: bulk[2] - state.player.v + (random() - 0.5) * 20,
    size: 0.07 + random() * 0.42,
    drag: 0.8 + random() * 1.4,
    spark: true,
    c: n % 5 === 0 ? '#fff2be' : n % 4 === 0 ? '#5c4d47' : n % 2 ? '#ff9442' : '#ff5226',
  }));
  finish(true);
}

export function hitField(field = null) {
  if (state.race) {
    const d = (state.race.damageTaken ??= { hull: 0, wings: 0, engine: 0, stabilizers: 0 });
    d.hull += 24;
    d.wings += 20;
    d.engine += 18;
    d.stabilizers += 18;
  }
  explode([0, 0, state.player.v * 0.90]);
  for (const p of state.particles) {
    p.vz = (p.vz + state.player.v * 0.36) * 0.9;
    p.spark = true;
  }
  if (field) spawnScatteredDebris(field, state.player.x * LANE, state.player.y * LEVEL);
}

export function hitBarrier() {
  state.collisionNoticeTimer = 1.15;
  if (state.barrierHitCool > 0) return;
  if (state.race) {
    state.race.barrierHits = (state.race.barrierHits ?? 0) + 1;
    const d = (state.race.damageTaken ??= { hull: 0, wings: 0, engine: 0, stabilizers: 0 });
    const resist = playerStats().impactResist ?? 1;
    d.hull += Math.round(4 * resist);
    d.wings += Math.round(6 * resist);
    d.engine += Math.round(2 * resist);
    d.stabilizers += Math.round(5 * resist);
  }
  const resist = playerStats().impactResist ?? 1;
  const keep = 1 - 0.2 * resist;
  state.player.v *= keep;
  state.player.driveSpeed = (state.player.driveSpeed ?? state.player.v) * keep;
  state.barrierHitCool = 0.45;
  state.barrierFlash = 0.45;
  state.hullDamage = Math.min(1, state.hullDamage + 0.35);
  haptic([18, 24, 14]);
  const px = state.player.x * LANE;
  const py = state.player.y * LEVEL;
  const dx = state.barrierDir?.x || Math.sign(px) || 1;
  const dy = state.barrierDir?.y || 0;
  for (let i = 0; i < 20; i++) {
    state.barrierSparks.push({
      x: px + dx * 0.9 + (random() - 0.5) * 0.6,
      y: py + dy * 0.5 + (random() - 0.5) * 0.4,
      z: (random() - 0.5) * 1.4,
      vx: -dx * (4 + random() * 9) + (random() - 0.5) * 5,
      vy: -dy * (3 + random() * 6) + (random() - 0.5) * 4,
      vz: -(8 + random() * 14),
      life: 0.38,
      maxLife: 0.38,
      c: i % 3 === 0 ? '#fff0b8' : i % 2 === 0 ? '#ff9648' : '#ff5638',
    });
  }
  if (state.barrierSparks.length > 60) state.barrierSparks.splice(0, state.barrierSparks.length - 60);
  playBarrierWarningSfx();
}

export function recordTrails() {
  if (++state.trailTick % 2) return;
  [state.player, ...state.bots].forEach((v, i) => {
    if (v.destroyedAt != null) {
      state.trails[i] = [];
      return;
    }
    const path = state.trails[i] ?? (state.trails[i] = []);
    path.push([v.x * LANE, v.y * LEVEL, v.z, state.race.time]);
    if (path.length > 16) path.shift();
  });
}

function brakeFinishedBot(bot, dt) {
  const previous = bot.v;
  const moving = Math.min(dt, previous / 25);
  bot.v = Math.max(0, previous - 25 * moving);
  bot.driveSpeed = bot.v;
  bot.z += (previous + bot.v) * 0.5 * moving;
}

function advanceRacingBot(bot, cruise, dt) {
  const { race } = state;
  if (bot.z >= race.length) {
    bot.finishedAt ??= race.time - dt;
    brakeFinishedBot(bot, dt);
    return;
  }
  const before = bot.z;
  const previous = bot.v;
  const p = profile(bot, state.player, state.bots);
  const topCap = bot.isAce ? p.maxSpeed * 1.2 : p.maxSpeed;
  const accelBoost = bot.isAce ? 1.45 : 1;
  advance(bot, clamp(cruise, 0, topCap), (p.maxSpeed / p.accelerationTime) * accelBoost, 12, dt);
  if (bot.z >= race.length) {
    const fraction = clamp((race.length - before) / Math.max(1e-9, bot.z - before), 0, 1);
    bot.finishedAt = race.time - dt + dt * fraction;
    bot.z = race.length;
    bot.v = mix(previous, bot.v, fraction);
    bot.driveSpeed = bot.v;
    brakeFinishedBot(bot, dt * (1 - fraction));
  }
}

function stepBotFree(bot, targetX, targetY, dt, race) {
  const tx = clamp(targetX ?? bot.x, -1.5, 1.5);
  const ty = race?.kind === 'fork' && race.branch === 'small' ? 0 : clamp(targetY ?? bot.y, -1.5, 1.5);
  const sx = clamp((tx - bot.x) * (bot.isAce ? 2.8 : 2.2), -1, 1);
  const sy = clamp((ty - bot.y) * (bot.isAce ? 2.8 : 2.2), -1, 1);
  stepFreeMove(bot, sx, sy, dt, race, bot.isAce ? 0.14 : 0.24, bot.isAce ? 1.35 : 1);
  if (race?.kind === 'orbit' || race?.kind === 'duel') {
    resolveBarrierHit(bot, race);
  } else {
    bot.x = clamp(bot.x, -1.65, 1.65);
    bot.y = race?.kind === 'fork' && race.branch === 'small' ? 0 : clamp(bot.y, -1.65, 1.65);
  }
  const bankBlend = 1 - Math.exp(-10 * dt);
  bot.roll = mix(bot.roll ?? 0, clamp(-(bot.vx ?? 0) * 0.24, -0.32, 0.32), bankBlend);
  bot.tilt = mix(bot.tilt ?? 0, clamp((bot.vy ?? 0) * 0.14, -0.18, 0.18), bankBlend);
}

const RIVAL_FIELD_HIT_CHANCE = 0.05;

function planBotField(bot, field) {
  if (!field) return null;
  const decisions = (bot.fieldDecisions ??= Object.create(null));
  const key = String(field.z) + ':' + String(field.seed);
  const decision = (decisions[key] ??= { hit: Math.random() < RIVAL_FIELD_HIT_CHANCE, applied: false });
  if (decision.applied) return null;
  const targetCol = decision.hit ? field.col : 1 - 2 * (field.col + 1);
  const targetRow = decision.hit ? field.row : bot.row;
  return { x: targetCol, y: targetRow };
}

function resolveBotFields(bot, before) {
  for (const field of state.race.fields) {
    if (before > field.z + 24 || bot.z < field.z - 24) continue;
    const decisions = (bot.fieldDecisions ??= Object.create(null));
    const key = String(field.z) + ':' + String(field.seed);
    const decision = (decisions[key] ??= { hit: Math.random() < RIVAL_FIELD_HIT_CHANCE, applied: false });
    if (decision.applied) continue;
    decision.applied = true;
    if (decision.hit) {
      bot.destroyedAt = state.race.time;
      bot.z = clamp(bot.z, field.z - 24, field.z + 24);
      bot.v = 0;
      bot.driveSpeed = 0;
      spawnScatteredDebris(field, bot.x * LANE, bot.y * LEVEL);
      bot.move = null;
      if (state.phase === 'race') {
        state.rivalElimNoticeText = 'Соперник ' + (bot.alias || 'RIVAL') + ' выбыл!';
        state.rivalElimNoticeTimer = 2.4;
      }
      bot.blast = Array.from({ length: 48 }, (_, i) => ({
        vx: (Math.random() - 0.5) * 22,
        vy: (Math.random() - 0.5) * 18,
        vz: (Math.random() - 0.5) * 28,
        size: 0.08 + Math.random() * 0.32,
        c: i % 3 ? '#ff9956' : '#e9ead1',
      }));
      return;
    }
  }
}

function advanceFinishFilm(dt) {
  const { finishFilm, player, race, bots } = state;
  if (!finishFilm) return;
  const age = finishFilm.age;
  const step = Math.min(dt, Math.max(0, 10 - age));
  player.z += finishFilm.speeds[0] * step * (1 - (age + step / 2) / 10);
  race.time += dt;
  bots.forEach((bot) => {
    if (bot.destroyedAt != null) return;
    const cruise = rivalCruise(bot, race, player, bots);
    let fieldTarget = null;
    if (bot.z < race.length) {
      const ahead = race.fields.find((f) => f.z - bot.z >= -15 && f.z - bot.z < 1600);
      fieldTarget = planBotField(bot, ahead);
    }
    const before = bot.z;
    advanceRacingBot(bot, cruise, dt);
    stepBotFree(bot, fieldTarget?.x ?? bot.targetX ?? bot.x, fieldTarget?.y ?? bot.targetY ?? bot.y, dt, race);
    resolveBotFields(bot, before);
  });
  finishFilm.age = Math.min(10, age + step);
  recordTrails();
}

function updateBarrierProximity(v, race) {
  if (race?.kind !== 'orbit' && race?.kind !== 'duel') {
    state.barrierProximity = 0;
    return 0;
  }
  const x = v.x * LANE;
  const y = v.y * LEVEL;
  const warnZone = 3.2;
  const dy = y - GUARD_AXIS_Y;
  const dist = Math.hypot(x, dy);
  const limit = GUARD_RADIUS - BARRIER_MARGIN;
  const prox = clamp((dist - (limit - warnZone)) / warnZone, 0, 1);
  state.barrierProximity = prox;
  if (dist > 1e-4) {
    state.barrierDir.x = x / dist;
    state.barrierDir.y = dy / dist;
  }
  return prox;
}

function isOffStarTrack(v, race) {
  if (race?.kind === 'orbit' || race?.kind === 'duel') return false;
  const halfY =
    race?.kind === 'fork' && race.branch === 'small' && v.z >= FORK_AT + 180
      ? SMALL_CORRIDOR_HALF_Y
      : CORRIDOR_HALF_Y;
  return Math.abs(v.x * LANE) > CORRIDOR_HALF_X || Math.abs(v.y * LEVEL) > halfY;
}

export function tick(dt) {
  if (state.phase === 'market') {
    const { player } = state;
    const stopZ = 10178;
    const rem = Math.max(0, stopZ - player.z);
    if (rem > 0.25) {
      const spd = clamp(rem * 1.35, 16, 115);
      player.z = Math.min(stopZ, player.z + spd * dt);
      player.v = spd;
    } else {
      player.z = stopZ;
      player.v = 0;
    }
    const k = 1 - Math.exp(-3.8 * dt);
    player.x = mix(player.x, 0, k);
    player.y = mix(player.y, 0, k);
    state.shipRoll = mix(state.shipRoll, 0, k);
    state.shipTilt = mix(state.shipTilt, 0, k);
    if (player.z >= stopZ - 0.5 && state.marketApproach && !state.marketApproach.welcomed) {
      state.marketApproach.welcomed = true;
      state.hooks.onMarketWelcome?.();
    }
    return;
  }
  if (state.phase === 'result') {
    advanceFinishFilm(dt);
    return;
  }
  if (state.phase === 'countdown') {
    const sec = Math.ceil(state.elapsed);
    if (sec >= 1 && sec < state.lastCountBeep) {
      state.lastCountBeep = sec;
      playCountdownBeep(false);
    }
    state.elapsed -= dt;
    if (state.elapsed <= 0) {
      state.phase = 'race';
      playCountdownBeep(true);
      hud();
    }
    return;
  }
  if (state.phase === 'lost') {
    const { race, player, bots } = state;
    state.elapsed += dt;
    race.time += dt;
    advance(player, 0, 0, 52, dt);
    if (player.z >= race.length) player.z = Math.max(0, race.length - 1);
    const levelBlend = 1 - Math.exp(-8 * dt);
    state.shipRoll = mix(state.shipRoll, 0, levelBlend);
    state.shipTilt = mix(state.shipTilt, 0, levelBlend);
    bots.forEach((b) => {
      if (b.destroyedAt == null) brakeFinishedBot(b, dt);
    });
    recordTrails();
    if (state.elapsed >= 0.65 && !$('panel').open) state.hooks.onResult?.();
    return;
  }
function stepScatteredDebris(dt, checkHit) {
  const { scatteredDebris, player } = state;
  if (!scatteredDebris || !scatteredDebris.length) return;
  const damp = Math.exp(-0.9 * dt);
  for (let i = scatteredDebris.length - 1; i >= 0; i--) {
    const f = scatteredDebris[i];
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.z += f.vz * dt;
    f.vx *= damp;
    f.vy *= damp;
    f.vz *= damp;
    if (f.x > 13.5 || f.x < -13.5) {
      f.x = clamp(f.x, -13.5, 13.5);
      f.vx *= -0.7;
    }
    if (f.y > 9 || f.y < -9) {
      f.y = clamp(f.y, -9, 9);
      f.vy *= -0.7;
    }
    f.rot += f.vrot * dt;
    f.life -= dt;
    if (
      checkHit &&
      !f.hit &&
      Math.abs(f.z - player.z) < 4.5 &&
      Math.abs(f.x - player.x * LANE) < f.w + 1.35 &&
      Math.abs(f.y - player.y * LEVEL) < f.h + 0.85
    ) {
      f.hit = true;
      f.life = Math.min(f.life, 0.22);
      const keep = 1 - 0.05 * (playerStats().impactResist ?? 1);
      player.v *= keep;
      player.driveSpeed = (player.driveSpeed ?? player.v) * keep;
      state.hullDamage = Math.min(1, state.hullDamage + 0.25);
      if (state.race) {
        const d = (state.race.damageTaken ??= { hull: 0, wings: 0, engine: 0, stabilizers: 0 });
        d.hull += 2;
        d.wings += 3;
        d.engine += 1;
        d.stabilizers += 2;
      }
      for (let s = 0; s < 14; s++) {
        state.barrierSparks.push({
          x: f.x + (random() - 0.5) * 0.8,
          y: f.y + (random() - 0.5) * 0.6,
          z: (random() - 0.5) * 1.2,
          vx: (random() - 0.5) * 14,
          vy: (random() - 0.5) * 10,
          vz: -(6 + random() * 14),
          life: 0.36,
          maxLife: 0.36,
          c: s % 3 === 0 ? '#fff0b8' : s % 2 === 0 ? '#ffaa44' : '#74f2ff',
        });
      }
      if (state.barrierSparks.length > 60) state.barrierSparks.splice(0, state.barrierSparks.length - 60);
      playBarrierWarningSfx();
      haptic(14);
    }
    if (f.life <= 0) scatteredDebris.splice(i, 1);
  }
}

  if (state.phase === 'wreck') {
    state.elapsed += dt;
    if (state.wreckInertia > 0.2) {
      state.player.z += state.wreckInertia * dt;
      state.wreckInertia *= Math.exp(-3.4 * dt);
    }
    stepScatteredDebris(dt, false);
    if (state.elapsed > (state.race.kind === 'orbit' ? 2.4 : 1.45) && !$('panel').open) state.hooks.onResult?.();
    return;
  }
  if (state.phase !== 'race') return;

  const { race, player, bots } = state;
  const stats = playerStats();
  race.time += dt;
  if (state.raceBannerTimer > 0) state.raceBannerTimer = Math.max(0, state.raceBannerTimer - dt);
  if (state.boostPadTimer > 0) state.boostPadTimer = Math.max(0, state.boostPadTimer - dt);
  if (state.checkpointBoostTimer > 0) state.checkpointBoostTimer = Math.max(0, state.checkpointBoostTimer - dt);
  if (state.magneticTimer > 0) state.magneticTimer = Math.max(0, state.magneticTimer - dt);
  if (state.turbulenceTimer > 0) state.turbulenceTimer = Math.max(0, state.turbulenceTimer - dt);
  if (state.hullFlashTimer > 0) state.hullFlashTimer = Math.max(0, state.hullFlashTimer - dt);
  if (state.gateFlashTimer > 0) state.gateFlashTimer = Math.max(0, state.gateFlashTimer - dt);
  if (state.ventBurstTimer > 0) state.ventBurstTimer = Math.max(0, state.ventBurstTimer - dt);
  if (state.driftPulseTimer > 0) state.driftPulseTimer = Math.max(0, state.driftPulseTimer - dt);
  if (state.ringShockwaves?.length) {
    for (let i = state.ringShockwaves.length - 1; i >= 0; i--) {
      state.ringShockwaves[i].age += dt;
      if (state.ringShockwaves[i].age >= state.ringShockwaves[i].maxAge) state.ringShockwaves.splice(i, 1);
    }
  }
  if (race.kind === 'highway' || race.kind === 'fork') {
    const ringIdx = Math.floor((player.z + 18) / 450);
    if (
      ringIdx > 0 &&
      ringIdx * 450 < race.length - 300 &&
      ringIdx !== state.lastCheckpointRing &&
      Math.abs(player.z - ringIdx * 450) < 20 &&
      !isOffStarTrack(player, race)
    ) {
      state.lastCheckpointRing = ringIdx;
      state.checkpointBoostTimer = 1.5;
      state.hullFlashColor = '#46e8ff';
      state.hullFlashTimer = 0.35;
      state.ringShockwaves.push({ color: '#46e8ff', age: 0, maxAge: 0.55 });
      player.v = Math.max(player.v, Math.min(stats.maxSpeed * 1.12, player.v * 1.05 + 10));
      player.driveSpeed = player.v;
      laintWallet.balance += 15;
      save('laintWallet', laintWallet);
      refreshLaints();
      haptic(12);
    }
  }
  if (race.dynamicEvents?.magnetic?.length) {
    for (const ev of race.dynamicEvents.magnetic) {
      if (player.z >= ev.z && player.z <= ev.z + ev.len) {
        if (!ev.triggered) {
          ev.triggered = true;
          state.hullFlashColor = '#40f0ff';
          state.hullFlashTimer = 0.4;
          playLevelUpSfx();
          haptic(14);
        }
        state.magneticTimer = Math.max(state.magneticTimer, 0.35);
      }
    }
  }
  if (race.dynamicEvents?.turbulence?.length) {
    for (const ev of race.dynamicEvents.turbulence) {
      if (player.z >= ev.z && player.z <= ev.z + ev.len) {
        state.turbulenceTimer = Math.max(state.turbulenceTimer, 0.35);
        player.x += Math.sin(state.clock * 9 + ev.z * 0.01) * ev.strength * dt;
      }
    }
  }
  if (race.kind !== 'orbit' && race.boostPads?.length) {
    for (const pad of race.boostPads) {
      if (
        !pad.triggered &&
        Math.abs(pad.z - player.z) < 6 &&
        Math.abs(pad.x - player.x * LANE) < pad.w * 0.6 + 1.1 &&
        Math.abs(pad.y - player.y * LEVEL) < pad.h * 0.6 + 0.8
      ) {
        pad.triggered = true;
        race.boostPadsCollected = (race.boostPadsCollected ?? 0) + 1;
        state.boostPadTimer = 2.5;
        state.hullFlashColor = '#28f5b4';
        state.hullFlashTimer = 0.45;
        state.ringShockwaves.push({ color: '#28f5b4', age: 0, maxAge: 0.65 });
        player.v = Math.max(player.v, Math.min(stats.maxSpeed * 1.15, player.v + 28));
        player.driveSpeed = player.v;
        playLevelUpSfx();
        haptic([12, 18, 16]);
      }
    }
  }
  const ionZone =
    race.kind === 'orbit' && race.ionZones?.length
      ? race.ionZones.find((z) => player.z >= z.z && player.z <= z.z + z.len)
      : null;
  state.ionWind = ionZone ? ionZone.dirX : 0;
  if (ionZone) {
    player.x += ionZone.dirX * ionZone.strength * dt;
  }
  state.rearThreat = bots.some(
    (b) => b.destroyedAt == null && player.z - b.z > 2 && player.z - b.z < 42 && b.v > player.v - 5
  );
  const braking = state.braking;
  const inDraft =
    !braking &&
    race.gas > 0 &&
    bots.some((b) => {
      if (b.destroyedAt != null) return false;
      const dz = b.z - player.z;
      return dz >= 12 && dz <= 85 && Math.abs(b.x - player.x) <= 0.72 && Math.abs(b.y - player.y) <= 0.72;
    });
  const prevSlip = state.slipstream;
  state.slipstream = inDraft ? clamp(state.slipstream + dt * 2.8, 0, 1) : Math.max(0, state.slipstream - dt * 2.0);
  if (state.slipstream > 0.2) race.slipstreamTime = (race.slipstreamTime ?? 0) + dt;
  if (prevSlip <= 0.25 && state.slipstream > 0.25) haptic(10);

  // Engine overheat & cooling vent burst
  const upg = laintWallet.upgrades || {};
  const heatRate = Math.max(0.085, 0.145 - (upg.booster || 0) * 0.01) * (stats.integrity < 80 ? 1.18 : 1);
  if (!state.overheated && state.prevGas >= 85 && (race.gas < 50 || braking) && state.heat >= 0.65 && state.ventBurstTimer <= 0) {
    state.ventBurstTimer = 1.1;
    state.heat = Math.max(0, state.heat - 0.32);
    state.hullFlashColor = '#7af7ff';
    state.hullFlashTimer = 0.32;
    state.ringShockwaves.push({ color: '#7af7ff', age: 0, maxAge: 0.48 });
    player.v = Math.min(stats.maxSpeed * 1.12, player.v + 12);
    player.driveSpeed = player.v;
    playLevelUpSfx();
    haptic(12);
  } else if (race.gas >= 90 && !braking) {
    state.heat = clamp(state.heat + heatRate * dt, 0, 1);
    if (state.heat >= 1 && !state.overheated) {
      state.overheated = true;
      state.hullFlashColor = '#ff5a2a';
      state.hullFlashTimer = 0.42;
      playBarrierWarningSfx();
      haptic([18, 24]);
    }
  } else {
    const coolRate = state.overheated ? 0.22 : 0.28;
    state.heat = Math.max(0, state.heat - coolRate * dt);
    if (state.overheated && state.heat <= 0.25) state.overheated = false;
  }

  // Tactical braking / gas-release drift impulse on turns
  if (Math.abs(state.steer.x) > 0.35 && state.prevGas >= 70 && (braking || race.gas < 40) && state.driftPulseTimer <= 0) {
    state.driftPulseTimer = 0.45;
    state.driftDir = Math.sign(state.steer.x);
    haptic(10);
  }
  state.prevGas = braking ? 0 : race.gas;

  const slipMult = 1 + (0.12 + (stats.slipstreamBonus || 0)) * state.slipstream;
  const padMult = state.boostPadTimer > 0 ? 1.15 : 1;
  const padAcc = state.boostPadTimer > 0 ? 1.25 : 1;
  const ringMult = state.checkpointBoostTimer > 0 ? 1.05 : 1;
  const ventMult = state.ventBurstTimer > 0 ? 1.08 : 1;
  const heatMult = state.overheated ? 0.78 : 1;
  const heatAcc = state.overheated ? 0.65 : state.ventBurstTimer > 0 ? 1.18 : 1;
  const eventMult = state.magneticTimer > 0 ? 1.1 : state.turbulenceTimer > 0 ? 0.94 : 1;
  const target = braking ? 0 : ((stats.maxSpeed * race.gas) / 100) * slipMult * padMult * ringMult * ventMult * heatMult * eventMult;
  const acc = (stats.maxSpeed / stats.accelerationTime) * (1 + 0.2 * state.slipstream) * padAcc * ringMult * heatAcc;
  const decel = braking ? 55 : 4.2;
  const old = [player, ...bots].map((v) => [v.x * LANE, v.y * LEVEL, v.z]);
  advance(player, target, acc, decel, dt);
  race.maxKmh = Math.max(race.maxKmh ?? 0, player.v * 3.6);
  const sens = clamp(state.prefs?.sensitivity ?? 1, 0.5, 1.8);
  const driftMult = state.driftPulseTimer > 0 && Math.sign(state.steer.x) === state.driftDir ? 1.32 : 1;
  stepFreeMove(player, state.steer.x * sens, state.steer.y * sens, dt, race, reactionTicks() / 10000, stats.maneuverBoost * driftMult);
  if (race.kind === 'duel') {
    const [sx0, sy0] = duelOffset(old[0][2]);
    const [sx1, sy1] = duelOffset(player.z);
    const waveFactor = 0.48;
    const maxX = 12.5;
    const maxY = 8.6;
    const dx = clamp((sx1 - sx0) * waveFactor, -maxX * dt, maxX * dt);
    const dy = clamp((sy1 - sy0) * waveFactor, -maxY * dt, maxY * dt);
    player.x -= dx / LANE;
    player.y -= dy / LEVEL;
  }

  const bankBlend = 1 - Math.exp(-10 * dt);
  const brakeTilt = state.braking ? -0.075 : 0;
  const rollLimit = state.driftPulseTimer > 0 ? 0.42 : 0.32;
  state.shipRoll = mix(state.shipRoll, clamp(-(player.vx ?? 0) * (state.driftPulseTimer > 0 ? 0.3 : 0.24), -rollLimit, rollLimit), bankBlend);
  state.shipTilt = mix(state.shipTilt, clamp((player.vy ?? 0) * 0.14 + brakeTilt, -0.22, 0.18), bankBlend);

  if (race.kind === 'fork' && !race.branch && player.z >= FORK_AT) {
    race.branch = player.x >= 0.5 ? 'small' : 'large';
    race.length = race.branch === 'small' ? 10000 : 20000;
  }

  if (state.barrierHitCool > 0) state.barrierHitCool = Math.max(0, state.barrierHitCool - dt);
  if (state.barrierFlash > 0) state.barrierFlash = Math.max(0, state.barrierFlash - dt);
  if (state.barrierSparks.length) {
    for (let i = state.barrierSparks.length - 1; i >= 0; i--) {
      const sp = state.barrierSparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      sp.life -= dt;
      if (sp.life <= 0) state.barrierSparks.splice(i, 1);
    }
  }
  if (state.collisionNoticeTimer > 0) state.collisionNoticeTimer = Math.max(0, state.collisionNoticeTimer - dt);
  if (state.rivalElimNoticeTimer > 0) state.rivalElimNoticeTimer = Math.max(0, state.rivalElimNoticeTimer - dt);
  if (race.kind === 'orbit' || race.kind === 'duel') {
    state.offTrackTimer = 0;
    if (resolveBarrierHit(player, race)) {
      state.barrierProximity = 1;
      hitBarrier();
    } else if (updateBarrierProximity(player, race) > 0.25) {
      playBarrierWarningSfx();
    }
  } else {
    state.barrierProximity = 0;
    if (isOffStarTrack(player, race)) {
      if (state.offTrackTimer <= 0) {
        race.offTrackHits = (race.offTrackHits ?? 0) + 1;
        state.offTrackTimer = 3;
        state.lastOffBeep = 4;
        state.returnPoint ??= { x: 0, y: 0, z: player.z };
      } else {
        const sec = Math.ceil(state.offTrackTimer);
        if (sec >= 1 && sec < state.lastOffBeep) {
          state.lastOffBeep = sec;
          playOffTrackBeep(sec);
        }
        state.offTrackTimer = Math.max(0, state.offTrackTimer - dt);
        if (state.offTrackTimer <= 0 && state.returnPoint) {
          player.x = 0;
          player.y = 0;
          player.z = state.returnPoint.z;
          player.vx = 0;
          player.vy = 0;
          player.col = 0;
          player.row = 0;
          state.lastOffBeep = 0;
          state.trails[0] = [];
        }
      }
    } else {
      state.offTrackTimer = 0;
      state.lastOffBeep = 0;
      state.returnPoint = { x: player.x, y: player.y, z: player.z };
    }
  }

  stepScatteredDebris(dt, true);

  const impact = race.fields.find((f) => old[0][2] <= f.z + 24 && player.z >= f.z - 24 && insideField(player, f));
  if (impact) {
    hitField(impact);
    return;
  }

  if (race.kind !== 'orbit') {
    if (state.meteorNoticeTimer > 0) state.meteorNoticeTimer = Math.max(0, state.meteorNoticeTimer - dt);
    for (const zone of race.meteorZones || []) {
      if (!zone.warned && (race.kind === 'highway' || race.kind === 'fork') && zone.z - player.z <= 520 && zone.z - player.z > 120) {
        zone.warned = true;
        state.meteorNoticeTimer = Math.max(state.meteorNoticeTimer, 2.2);
      }
      if (!zone.triggered && zone.z - player.z <= 850 && zone.z - player.z >= 150) {
        zone.triggered = true;
        if (!state.meteorNoticeShown) {
          state.meteorNoticeShown = true;
          state.meteorNoticeTimer = 3.0;
        }
        state.meteors.push(...spawnMeteorSalvo(zone, race, player.z, player.v));
        playMeteorFlybySfx();
      }
    }
    const px = player.x * LANE;
    const py = player.y * LEVEL;
    for (let k = state.meteors.length - 1; k >= 0; k--) {
      const m = state.meteors[k];
      m.life += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      m.rot += m.spin * dt;
      m.trail.push([m.x, m.y, m.z]);
      if (m.trail.length > 9) m.trail.shift();
      if (Math.abs(m.x - px) < 2.5 && Math.abs(m.y - py) < 1.85 && Math.abs(m.z - player.z) < 4.5) {
        hitField();
        return;
      }
      if (Math.abs(m.z - player.z) < 28 && Math.abs(m.x - px) < 9.5 && Math.abs(m.y - py) < 7.5) {
        state.hullFlashColor = '#ff7b36';
        state.hullFlashTimer = 0.35;
      }
      if (m.life >= m.maxLife || m.z < player.z - 120) state.meteors.splice(k, 1);
    }
  }

  const diffScale = rivalDifficultyFactor();
  bots.forEach((b, i) => {
    if (b.destroyedAt != null) return;
    if (b.z >= race.length) {
      advanceRacingBot(b, 0, dt);
      stepBotFree(b, b.x, b.y, dt, race);
      return;
    }
    const ahead = race.fields.find((f) => f.z - b.z >= -15 && f.z - b.z < 1600);
    const fieldTarget = planBotField(b, ahead);
    if (fieldTarget) {
      b.targetX = fieldTarget.x;
      b.targetY = fieldTarget.y;
    } else if (race.kind === 'orbit' && b.trajectoryIndex != null) {
      const traj = RIVAL_TRAJECTORIES[b.trajectoryIndex % RIVAL_TRAJECTORIES.length];
      const lapZ = b.z % 15000;
      let target = null;
      for (let k = 0; k < traj.length; k++) {
        if (traj[k][0] <= lapZ) target = traj[k];
        else break;
      }
      if (target) {
        const blocked = bots.some(
          (k) => k !== b && k.destroyedAt == null && Math.abs(k.x - target[1]) < 0.7 && Math.abs(k.y - target[2]) < 0.7 && Math.abs(k.z - b.z) < 90
        );
        if (!blocked) {
          b.targetX = target[1];
          b.targetY = target[2];
        }
      }
    } else if (b.isAce) {
      const aheadPad = race.boostPads?.find((p) => !p.triggered && p.z > b.z && p.z - b.z < 260);
      if (aheadPad) {
        b.targetX = clamp(aheadPad.x / LANE, -1.25, 1.25);
        b.targetY = clamp(aheadPad.y / LEVEL, -1.25, 1.25);
      } else {
        b.next -= dt;
        if (b.next <= 0) {
          b.targetX = clamp((random() * 2 - 1) * 1.15, -1.2, 1.2);
          b.targetY = clamp((random() * 2 - 1) * 1.15, -1.2, 1.2);
          b.next = 1.3 + random() * 2.0;
        }
      }
    } else {
      b.next -= dt;
      if (b.next <= 0) {
        const tx = clamp((b.targetX ?? b.x) + (random() * 2 - 1) * 1.1, -1.25, 1.25);
        const ty = clamp((b.targetY ?? b.y) + (random() * 2 - 1) * 1.1, -1.25, 1.25);
        const blocked = bots.some(
          (k) => k !== b && k.destroyedAt == null && Math.abs(k.x - tx) < 0.7 && Math.abs(k.y - ty) < 0.7 && Math.abs(k.z - b.z) < 90
        );
        if (!blocked) {
          b.targetX = tx;
          b.targetY = ty;
        }
        b.next = 3.2 + random() * 6.5;
      }
    }
    const baseCruise = rivalCruise(b, race, player, bots);
    const cruise = baseCruise * (race.kind === 'orbit' || b.isAce ? diffScale : 1 + (diffScale - 1) * 0.45);
    const before = b.z;
    advanceRacingBot(b, cruise, dt);
    stepBotFree(b, b.targetX ?? b.x, b.targetY ?? b.y, dt, race);
    resolveBotFields(b, before);
    if (b.destroyedAt == null) {
      if (b.z > player.z + 2) {
        b._wasAhead = true;
      } else if (b._wasAhead && player.z > b.z + 2) {
        b._wasAhead = false;
        race.overtakes = (race.overtakes ?? 0) + 1;
      }
    }

    if (
      b.destroyedAt == null &&
      state.phase === 'race' &&
      Math.abs(b.z - player.z) < 5.5 &&
      Math.abs(b.x - player.x) * LANE < 2.9 &&
      Math.abs(b.y - player.y) * LEVEL < 1.15
    ) {
      const velocities = old
        .slice(0, 1)
        .concat([old[i + 1]])
        .map((p, k) => {
          const v = k ? b : player;
          return [(v.x * LANE - p[0]) / dt, (v.y * LEVEL - p[1]) / dt, (v.z - p[2]) / dt];
        });
      const bMass = profile(b, player, bots).mass;
      const bulk = velocities[0].map((u, k) => (playerProfile.mass * u + bMass * velocities[1][k]) / (playerProfile.mass + bMass));
      explode(bulk);
    }
  });

  if (state.phase === 'race') recordTrails();
  if (state.phase === 'race' && player.z >= race.length) {
    player.z = race.length;
    if (race.kind === 'fork' && race.branch === 'small') enterMarketWelcome();
    else finish(false);
    return;
  }
  if (state.phase === 'race' && race.kind === 'orbit' && bots.length > 0 && player.z < race.length) {
    if (bots.every((b) => b.destroyedAt == null && b.z >= race.length)) {
      loseRace();
      return;
    }
  }
  if (state.phase === 'race' && (state.checkpoint += dt) > 5) {
    state.checkpoint = 0;
    save('checkpoint', snap());
  }
}
