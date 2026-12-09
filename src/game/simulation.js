import { random, clamp } from '../core/math.js';
import { save, savedRace } from '../core/storage.js';
import { state } from '../core/state.js';
import { LANE, LEVEL, FORK_AT } from '../data/constants.js';
import { vehicle, shift, stepMove, advance, makeFields, insideField, traffic } from './physics.js';
import {
  $,
  modal,
  hideDialog,
  setCleanScreen,
  releaseGas,
  syncTheme,
  modeOptions,
  updateResume,
} from '../ui/dom.js';
import { hud } from '../ui/hud.js';

export function snap() {
  return { race: state.race, player: state.player, bots: state.bots };
}

export function activate() {
  setCleanScreen(false);
  document.body.classList.add('raceDisplay');
  syncTheme(state.race.kind === 'orbit' ? 'orbit' : 'star');
  document.body.classList.remove('inGarage');
  hideDialog();
  state.race.fields ??= makeFields(state.race.length);
  $('garage').hidden = true;
  $('race').hidden = false;
  releaseGas();
  state.yaw = 0;
  state.pitch = 0.2;
  state.zoom = 1;
  state.phase = 'countdown';
  state.elapsed = 3;
  state.checkpoint = 0;
  state.particles = [];
  state.trails = [];
  state.trailTick = 0;
  hud();
}

export function startGame(resume = false) {
  if (state.bay) {
    modal('<h2>лайнлид недоступен</h2>');
    return;
  }
  const old = resume && savedRace();
  if (old) {
    ({ race: state.race, player: state.player, bots: state.bots } = old);
    syncTheme((state.race.kind || 'orbit') === 'orbit' ? 'orbit' : 'star');
    modeOptions();
    $('mode').value = state.race.kind === 'fork' ? 'fork' : String(state.race.length / 1000);
    state.race.kind ??= 'orbit';
    if (state.race.kind === 'highway' && state.bots.some((b) => b.cruise == null)) state.bots = traffic();
  } else {
    const mode = $('mode').value;
    const kind = mode === 'fork' ? 'fork' : Number(mode) === 20 ? 'highway' : 'orbit';
    state.race = {
      kind,
      length: kind === 'fork' ? 30000 : Number(mode) * 1000,
      time: 0,
      gas: 0,
      rookie: kind === 'orbit' && state.wins === 0,
      branch: null,
      choice: 'large',
    };
    state.player = vehicle(0, 0, 0);
    state.bots = kind === 'orbit' ? [vehicle(-1, 0, 0), vehicle(1, 0, 0), vehicle(0, 1, 0)] : [];
    if (kind === 'highway') state.bots = traffic();
    save('checkpoint', null);
  }
  activate();
}

export function restartRace() {
  $('route').value = state.race.kind === 'orbit' ? 'orbit' : 'star';
  modeOptions();
  $('mode').value = state.race.kind === 'fork' ? 'fork' : String(state.race.length / 1000);
  startGame();
}

export function garage() {
  setCleanScreen(false);
  document.body.classList.remove('raceDisplay');
  document.body.classList.add('inGarage');
  hideDialog();
  state.phase = 'garage';
  $('garage').hidden = false;
  $('race').hidden = true;
  state.yaw = -2.28;
  state.pitch = 0.35;
  state.zoom = 1;
  updateResume();
}

export function finish(crash) {
  releaseGas();
  state.phase = crash ? 'wreck' : 'result';
  state.elapsed = 0;
  save('checkpoint', null);
  if (crash) return;
  $('race').hidden = true;
  const place = 1 + state.bots.filter((b) => b.z >= state.race.length).length;
  if (place === 1 && state.race.kind === 'orbit') {
    state.wins++;
    save('wins', state.wins);
  }
  state.hooks.onResult?.(place);
}

export function explode(bulk) {
  state.particles = Array.from({ length: 70 }, (_, n) => ({
    vx: bulk[0] + (random() - 0.5) * 18,
    vy: bulk[1] + (random() - 0.5) * 13,
    vz: bulk[2] - state.player.v + (random() - 0.5) * 16,
    size: 0.08 + random() * 0.4,
    c: n % 3 ? '#ff9956' : '#d4e6c3',
  }));
  finish(true);
}

export function hitField() {
  explode([0, 0, state.player.v * 0.70]);
  for (const p of state.particles) {
    p.vz = (p.vz + state.player.v * 0.30) * 0.8;
    p.spark = true;
  }
}

export function recordTrails() {
  if (++state.trailTick % 2) return;
  [state.player, ...state.bots].forEach((v, i) => {
    const path = state.trails[i] ?? (state.trails[i] = []);
    path.push([v.x * LANE, v.y * LEVEL, v.z, state.race.time]);
    if (path.length > 16) path.shift();
  });
}

export function tick(dt) {
  if (state.phase === 'countdown') {
    state.elapsed -= dt;
    if (state.elapsed <= 0) state.phase = 'race';
    return;
  }
  if (state.phase === 'wreck') {
    state.elapsed += dt;
    if (state.elapsed > 1.45 && !$('panel').open) state.hooks.onResult?.();
    return;
  }
  if (state.phase !== 'race') return;

  const { race, player, bots } = state;
  race.time += dt;
  const target = (250 * race.gas) / 100;
  const acc = 250 / 30;
  const old = [player, ...bots].map((v) => [v.x * LANE, v.y * LEVEL, v.z]);
  advance(player, target, acc, 4.2, dt);
  stepMove(player, dt, true);

  if (race.kind === 'fork' && !race.branch && player.z >= FORK_AT) {
    race.branch = player.x >= 0.5 ? 'small' : 'large';
    race.length = race.branch === 'small' ? 15000 : 30000;
    if (race.branch === 'small') {
      player.move = { x0: player.x, y0: player.y, x: player.col, y: 0, t: 0, d: 1 };
      player.row = 0;
    }
  }

  const impact = race.fields.find((f) => old[0][2] <= f.z + 24 && player.z >= f.z - 24 && insideField(player, f));
  if (impact) {
    hitField();
    return;
  }

  bots.forEach((b, i) => {
    if (race.kind === 'highway' && b.z >= race.length) {
      b.z %= race.length;
      old[i + 1][2] = b.z;
      state.trails[i + 1] = [];
    } else if (b.z >= race.length) {
      return;
    }

    const ahead = race.fields.find((f) => f.z - b.z >= -15 && f.z - b.z < 1200);
    if (ahead && !b.move && insideField(b, ahead)) {
      const safe = 1 - 2 * (ahead.col + 1);
      shift(b, Math.sign(safe - b.col), 0, race);
    }
    b.next -= dt;
    if (!ahead && b.next <= 0 && !b.move) {
      const dx = Math.floor(random() * 3) - 1;
      const dy = Math.floor(random() * 3) - 1;
      const x = clamp(b.col + dx, -1, 1);
      const y = clamp(b.row + dy, -1, 1);
      if (!bots.some((k) => k !== b && k.col === x && k.row === y && Math.abs(k.z - b.z) < 90)) {
        shift(b, dx, dy, race);
      }
      b.next = 4 + random() * 9;
    }

    const pace = (race.rookie ? [0.935, 0.952, 0.968] : [0.986, 0.995, 1])[i % 3];
    const cruise =
      race.kind === 'highway'
        ? b.cruise * (1 + 0.10 * Math.sin(race.time * 0.085 + b.pulse))
        : 250 * pace * (0.994 + 0.006 * Math.sin(race.time * 0.12 + i));
    // On the introductory lap the escorts yield before the shared finish gate.
    const remaining = race.length - 20 - b.z;
    const approach = race.rookie ? Math.sqrt(2 * 12 * Math.max(0, remaining)) : 250;
    advance(b, Math.min(cruise, approach), [8.05, 8.22, 8.40][i % 3], 12, dt);
    if (race.rookie && b.z >= race.length - 20) {
      b.z = race.length - 20;
      b.v = 0;
    }
    stepMove(b, dt, false);

    if (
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
      const bulk = velocities[0].map((u, k) => (15000 * u + 15000 * velocities[1][k]) / 30000);
      explode(bulk);
    }
  });

  if (state.phase === 'race') recordTrails();
  if (state.phase === 'race' && player.z >= race.length) {
    player.z = race.length;
    finish(false);
  }
  if (state.phase === 'race' && (state.checkpoint += dt) > 5) {
    state.checkpoint = 0;
    save('checkpoint', snap());
  }
}
