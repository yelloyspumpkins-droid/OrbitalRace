import test from 'node:test';
import assert from 'node:assert/strict';

import { TAU, clamp, mix, smooth, random, setSeed } from '../../src/core/math.js';
import { LANE, LEVEL, FORK_AT, VALID_RACE_LENGTHS } from '../../src/data/constants.js';
import { savedRace, save, read } from '../../src/core/storage.js';
import {
  vehicle,
  shift,
  stepMove,
  advance,
  forkOffset,
  makeFields,
  insideField,
  traffic,
} from '../../src/game/physics.js';

test('math helpers clamp, mix, smooth, and deterministic PRNG', () => {
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(4, 0, 10), 4);
  assert.equal(mix(10, 20, 0.25), 12.5);
  assert.equal(smooth(0), 0);
  assert.equal(smooth(0.5), 0.5);
  assert.equal(smooth(1), 1);

  setSeed(31973);
  const seq1 = [random(), random(), random()];
  setSeed(31973);
  const seq2 = [random(), random(), random()];
  assert.deepEqual(seq1, seq2);
  for (const v of seq1) {
    assert.ok(v >= 0 && v < 1);
  }
});

test('vehicle initialization and lane/tier shift rules', () => {
  const v = vehicle(0, 0, 100);
  assert.equal(v.col, 0);
  assert.equal(v.row, 0);
  assert.equal(v.z, 100);
  assert.equal(v.v, 0);
  assert.equal(v.move, null);

  // Straight move
  shift(v, 1, 0, { kind: 'orbit' });
  assert.equal(v.col, 1);
  assert.equal(v.row, 0);
  assert.equal(v.move.d, 1);
  assert.equal(v.move.loss, 0);

  // Blocked while move in progress
  shift(v, -1, 0, { kind: 'orbit' });
  assert.equal(v.col, 1);

  // Complete straight move as player -> cooldown 0.24
  stepMove(v, 1, true);
  assert.equal(v.move, null);
  assert.equal(v.x, 1);
  assert.ok(Math.abs(v.cool - 0.24) < 1e-9);

  // Blocked while cooldown > 0
  shift(v, -1, 0, { kind: 'orbit' });
  assert.equal(v.col, 1);

  // Drain cooldown and perform diagonal shift -> duration 1.5, loss 0.10
  stepMove(v, 0.25, true);
  assert.equal(v.cool, 0);
  shift(v, -1, -1, { kind: 'orbit' });
  assert.equal(v.col, 0);
  assert.equal(v.row, -1);
  assert.equal(v.move.d, 1.5);
  assert.equal(v.move.loss, 0.10);

  // Bot cooldown is 0.25
  const bot = vehicle(0, -1, 0);
  shift(bot, 1, 0, { kind: 'orbit' });
  assert.equal(bot.move.loss, 0.06); // bottom tier horizontal penalty
  stepMove(bot, 1, false);
  assert.ok(Math.abs(bot.cool - 0.25) < 1e-9);
});

test('small fork branch locks vertical row to 0', () => {
  const v = vehicle(0, 0, 2100);
  shift(v, 1, 1, { kind: 'fork', branch: 'small' });
  assert.equal(v.col, 1);
  assert.equal(v.row, 0);
  assert.equal(v.move.d, 1);
});

test('advance handles acceleration, deceleration, and maneuver speed dips', () => {
  const v = vehicle(0, 0, 0);
  for (let i = 0; i < 60; i++) {
    advance(v, 250, 250 / 30, 4.2, 1 / 60);
  }
  assert.ok(Math.abs(v.v - 250 / 30) < 0.05);
  assert.ok(v.z > 4 && v.z < 4.5);

  // Deceleration
  const speedBefore = v.v;
  advance(v, 0, 250 / 30, 4.2, 1);
  assert.ok(Math.abs(v.v - (speedBefore - 4.2)) < 1e-6);

  // Diagonal maneuver speed dip
  v.driveSpeed = 200;
  v.v = 200;
  v.move = { loss: 0.10, x0: 0, y0: 0, x: 1, y: 1, t: 0.75, d: 1.5 };
  advance(v, 200, 250 / 30, 4.2, 1 / 60);
  assert.ok(Math.abs(v.v - 180) < 0.2);
});

test('forkOffset geometry matches straight prefix, curve, and linear branches', () => {
  assert.equal(forkOffset(0, 'small'), 0);
  assert.equal(forkOffset(FORK_AT, 'small'), 0);
  assert.ok(forkOffset(FORK_AT, 'large') === 0);

  // Quadratic curve at d = 60: bend = 60*60/240 = 15
  assert.ok(Math.abs(forkOffset(FORK_AT + 60, 'small') - 0.28 * 15) < 1e-9);
  assert.ok(Math.abs(forkOffset(FORK_AT + 60, 'large') - -0.18 * 15) < 1e-9);

  // Linear ramp at d = 1000: bend = 940
  assert.ok(Math.abs(forkOffset(FORK_AT + 1000, 'small') - 0.28 * 940) < 1e-9);
  assert.ok(Math.abs(forkOffset(FORK_AT + 1000, 'large') - -0.18 * 940) < 1e-9);
});

test('makeFields and insideField debris detection', () => {
  assert.deepEqual(makeFields(60000), []);
  assert.deepEqual(makeFields(20000), []);

  let s = 0.25;
  const fields = makeFields(10000, () => {
    s = (s + 0.37) % 1;
    return s;
  });
  assert.equal(fields.length, 2);
  assert.ok(fields[0].z >= 2600 && fields[0].z <= 4600);
  assert.ok(fields[1].z >= 6000 && fields[1].z <= 8000);

  const f = { z: 3000, col: -1, row: 0, seed: 123 };
  // Box covers col in {-1, 0}, row in {0, 1}
  assert.equal(insideField({ x: -1, y: 0 }, f), true);
  assert.equal(insideField({ x: 0, y: 1 }, f), true);
  assert.equal(insideField({ x: 1, y: 0 }, f), false);
  assert.equal(insideField({ x: -1, y: -1 }, f), false);
});

test('traffic generates 30 highway vehicles within lane/tier/speed bounds', () => {
  setSeed(31973);
  const bots = traffic();
  assert.equal(bots.length, 30);
  for (let i = 0; i < bots.length; i++) {
    const b = bots[i];
    assert.ok(b.x >= -1 && b.x <= 1);
    assert.ok(b.y >= -1 && b.y <= 1);
    assert.ok(b.z >= 100);
    assert.ok(b.cruise >= 50 && b.cruise <= 175);
    assert.equal(b.v, b.cruise);
    assert.ok(b.pulse >= 0 && b.pulse < TAU);
    assert.ok(LANE > 0 && LEVEL > 0);
  }
});

test('storage savedRace validates allowed track lengths', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };

  try {
    save('wins', 3);
    assert.equal(read('wins', 0), 3);

    for (const len of VALID_RACE_LENGTHS) {
      save('checkpoint', { race: { length: len, kind: 'orbit' }, player: {}, bots: [] });
      assert.equal(savedRace().race.length, len);
    }

    save('checkpoint', { race: { length: 99999 } });
    assert.equal(savedRace(), null);

    store.set('orbital-races-v2checkpoint', '{bad json');
    assert.equal(savedRace(), null);
  } finally {
    delete globalThis.localStorage;
  }
});
