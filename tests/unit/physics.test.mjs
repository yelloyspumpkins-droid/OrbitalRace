import test from 'node:test';
import assert from 'node:assert/strict';

import { TAU, clamp, mix, smooth, random, setSeed } from '../../src/core/math.js';
import { LANE, LEVEL, FORK_AT, VALID_RACE_LENGTHS, BASE_REACTION, HANGAR_SECTORS, HANGAR_BAYS } from '../../src/data/constants.js';
import { savedRace, save, read } from '../../src/core/storage.js';
import {
  laintWallet,
  xpForLevel,
  pilotRank,
  milestoneBonusLabel,
  grantXp,
  awardRaceXp,
  rivalDifficultyFactor,
  difficultyRewardMult,
  buyOrEquipSkin,
  activeContract,
  exportSaveData,
  importSaveData,
  useHangarKey,
  selectHangarBay,
  reactionTicks,
  playerStats,
  upgradeShip,
  recordBestTime,
  laintReward,
  purchaseGuide,
  studyGuide,
  openRewardBox,
} from '../../src/game/economy.js';
import {
  playerProfile,
  rivalProfiles,
  profile,
  vehicle,
  shift,
  stepMove,
  stepFreeMove,
  hitsBarrier,
  advance,
  forkOffset,
  makeFields,
  insideField,
  traffic,
  makeMeteorZones,
  spawnMeteorSalvo,
  makeBoostPads,
  makeIonZones,
  duelOffset,
  starOffset,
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

test('vehicle initialization, profiles, and lane/tier shift rules', () => {
  const v = vehicle(0, 0, 100);
  assert.equal(v.col, 0);
  assert.equal(v.row, 0);
  assert.equal(v.z, 100);
  assert.equal(v.v, 0);
  assert.equal(v.move, null);

  // Straight move using playerProfile
  shift(v, 1, 0, { kind: 'orbit' }, playerProfile);
  assert.equal(v.col, 1);
  assert.equal(v.row, 0);
  assert.equal(v.move.d, 1);
  assert.equal(v.move.loss, 0);

  // Blocked while move in progress
  shift(v, -1, 0, { kind: 'orbit' }, playerProfile);
  assert.equal(v.col, 1);

  // Complete straight move as player -> cooldown 0.24
  stepMove(v, 1, 0.24);
  assert.equal(v.move, null);
  assert.equal(v.x, 1);
  assert.ok(Math.abs(v.cool - 0.24) < 1e-9);

  // Blocked while cooldown > 0
  shift(v, -1, 0, { kind: 'orbit' }, playerProfile);
  assert.equal(v.col, 1);

  // Drain cooldown and perform diagonal shift -> duration 1.5, loss 0.10
  stepMove(v, 0.25, 0.24);
  assert.equal(v.cool, 0);
  shift(v, -1, -1, { kind: 'orbit' }, playerProfile);
  assert.equal(v.col, 0);
  assert.equal(v.row, -1);
  assert.equal(v.move.d, 1.5);
  assert.equal(v.move.loss, 0.10);

  // Rival profile shift times & bottom-tier horizontal penalty
  const bot = vehicle(0, -1, 0);
  bot.profileIndex = 0;
  assert.equal(profile(bot), rivalProfiles[0]);
  shift(bot, 1, 0, { kind: 'orbit' }, profile(bot));
  assert.equal(bot.move.loss, 0.06);
  assert.equal(bot.move.d, rivalProfiles[0].straightTime);
  stepMove(bot, 1.5, 0.25);
  assert.ok(Math.abs(bot.cool - 0.25) < 1e-9);
});

test('small fork branch locks vertical row to 0', () => {
  const v = vehicle(0, 0, 2100);
  shift(v, 1, 1, { kind: 'fork', branch: 'small' }, playerProfile);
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

  const speedBefore = v.v;
  advance(v, 0, 250 / 30, 4.2, 1);
  assert.ok(Math.abs(v.v - (speedBefore - 4.2)) < 1e-6);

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

  assert.ok(Math.abs(forkOffset(FORK_AT + 60, 'small') - 0.28 * 15) < 1e-9);
  assert.ok(Math.abs(forkOffset(FORK_AT + 60, 'large') - -0.18 * 15) < 1e-9);

  assert.ok(Math.abs(forkOffset(FORK_AT + 1000, 'small') - 0.28 * 940) < 1e-9);
  assert.ok(Math.abs(forkOffset(FORK_AT + 1000, 'large') - -0.18 * 940) < 1e-9);
});

test('makeFields (15km -> 4 fields) and insideField debris detection', () => {
  assert.deepEqual(makeFields(60000), []);
  assert.deepEqual(makeFields(20000), []);
  assert.deepEqual(makeFields(10000), []);

  let s = 0.25;
  const fields = makeFields(15000, () => {
    s = (s + 0.37) % 1;
    return s;
  });
  assert.equal(fields.length, 4);
  assert.ok(fields[0].z >= 1950 && fields[0].z <= 2950);
  assert.ok(fields[3].z >= 12000 && fields[3].z <= 13000);

  const f = { z: 3000, col: -1, row: 0, seed: 123 };
  assert.equal(insideField({ x: -1, y: 0 }, f), true);
  assert.equal(insideField({ x: 0, y: 1 }, f), true);
  assert.equal(insideField({ x: 1, y: 0 }, f), false);
  assert.equal(insideField({ x: -1, y: -1 }, f), false);
  const fLow = { col: -1, row: -1 };
  assert.equal(insideField({ x: 0, y: 0.85 }, fLow), false);
  assert.equal(insideField({ x: 0.52, y: 0 }, fLow), false);
  assert.equal(insideField({ x: 0, y: 0.45 }, fLow), true);
});

test('traffic generates 30 highway vehicles with profileIndex within bounds', () => {
  setSeed(31973);
  const bots = traffic();
  assert.equal(bots.length, 30);
  for (let i = 0; i < bots.length; i++) {
    const b = bots[i];
    assert.equal(b.profileIndex, i % 3);
    assert.ok(b.x >= -1 && b.x <= 1);
    assert.ok(b.y >= -1 && b.y <= 1);
    assert.ok(b.z >= 100);
    assert.ok(b.cruise >= 50 && b.cruise <= 175);
    assert.equal(b.v, b.cruise);
    assert.ok(b.pulse >= 0 && b.pulse < TAU);
    assert.ok(LANE > 0 && LEVEL > 0);
  }
});

test('economy rewards, clean-run bonus, guide purchase, ship upgrades, and best-time records', () => {
  assert.equal(laintReward('fork', 15000, 1, 1, false), 100);
  assert.equal(laintReward('fork', 30000, 1, 1, false), 180);
  assert.equal(laintReward('orbit', 15000, 1, 4, false), 120);
  assert.equal(laintReward('orbit', 15000, 1, 4, true), 156);
  assert.equal(laintReward('orbit', 60000, 1, 4, false), 320);
  assert.equal(laintReward('highway', 20000, 1, 31, false), 140);
  assert.equal(laintReward('highway', 20000, 31, 31, false), 50);

  const origBalance = laintWallet.balance;
  const origReaction = laintWallet.rillReaction;
  const origGuides = [...laintWallet.guides];
  const origUpgrades = { ...laintWallet.upgrades };
  const origBest = { ...laintWallet.bestTimes };
  try {
    laintWallet.balance = 100;
    assert.equal(purchaseGuide(0), false);
    laintWallet.balance = 150;
    assert.equal(purchaseGuide(0), true);
    assert.equal(laintWallet.balance, 0);
    assert.equal(laintWallet.guides[0], origGuides[0] + 1);
    assert.equal(studyGuide(0), true);
    assert.equal(reactionTicks(), BASE_REACTION - (origReaction + 80));

    // Ship upgrade test
    laintWallet.upgrades.engine = 0;
    laintWallet.balance = 200;
    const beforeKmh = playerStats().maxKmh;
    assert.equal(upgradeShip('engine'), true);
    assert.equal(laintWallet.balance, 0);
    assert.equal(playerStats().maxKmh, beforeKmh + 15);

    // Track record test
    delete laintWallet.bestTimes['orbit-15000'];
    const r1 = recordBestTime({ kind: 'orbit', length: 15000, time: 92.5 });
    assert.equal(r1.isNew, true);
    assert.equal(r1.best, 92.5);
    const r2 = recordBestTime({ kind: 'orbit', length: 15000, time: 95.0 });
    assert.equal(r2.isNew, false);
    assert.equal(r2.best, 92.5);
  } finally {
    laintWallet.balance = origBalance;
    laintWallet.rillReaction = origReaction;
    laintWallet.guides = origGuides;
    laintWallet.upgrades = origUpgrades;
    laintWallet.bestTimes = origBest;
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

test('stepFreeMove allows continuous non-grid movement and hitsBarrier detects tube & corridor walls', () => {
  const v = vehicle(0, 0, 100);
  const orbitRace = { kind: 'orbit' };
  for (let i = 0; i < 30; i++) {
    stepFreeMove(v, 0.6, 0.4, 1 / 60, orbitRace, 0.24);
  }
  assert.ok(v.x > 0.1 && v.x < 1, `Expected continuous x, got ${v.x}`);
  assert.ok(v.y > 0.05 && v.y < 1, `Expected continuous y, got ${v.y}`);
  assert.equal(hitsBarrier(v, orbitRace), false);

  // Flying into top or side of the 360-degree tube triggers barrier hit
  assert.equal(hitsBarrier({ x: 0, y: 3.1, z: 100 }, orbitRace), true);
  assert.equal(hitsBarrier({ x: 0, y: -3.1, z: 100 }, orbitRace), true);
  assert.equal(hitsBarrier({ x: 2.3, y: 0, z: 100 }, orbitRace), true);
  assert.equal(hitsBarrier({ x: -2.3, y: 0, z: 100 }, orbitRace), true);

  // Star highway corridor bounds
  const highway = { kind: 'highway' };
  assert.equal(hitsBarrier({ x: 1, y: 1, z: 500 }, highway), false);
  assert.equal(hitsBarrier({ x: 2.3, y: 0, z: 500 }, highway), true);
  assert.equal(hitsBarrier({ x: 0, y: 2.5, z: 500 }, highway), true);
});

test('XP curve, pilot ranks, level-up bonus, race missions, and level-gated shop items', () => {
  assert.equal(xpForLevel(1), 250);
  assert.equal(xpForLevel(2), 465);
  assert.equal(xpForLevel(5), 1530);
  assert.equal(pilotRank(1).title, 'Новичок');
  assert.equal(pilotRank(5).title, 'Пилот орбиты');
  assert.equal(pilotRank(10).title, 'Ас Кюгианун');
  assert.equal(pilotRank(15).title, 'Повелитель трассы');
  assert.equal(pilotRank(20).title, 'Легенда орбиты');

  const orig = {
    balance: laintWallet.balance,
    level: laintWallet.level,
    xp: laintWallet.xp,
    xpPaid: { ...laintWallet.xpPaid },
    missions: { ...laintWallet.missions },
    guides: [...laintWallet.guides],
    upgrades: { ...laintWallet.upgrades },
  };
  try {
    laintWallet.level = 1;
    laintWallet.xp = 0;
    laintWallet.balance = 50000;
    laintWallet.xpPaid = {};
    laintWallet.missions = {};
    laintWallet.upgrades.engine = 3;

    // Level gates at level 1
    assert.equal(purchaseGuide(2), false); // requires level 2
    assert.equal(upgradeShip('engine'), false); // tier 4 requires level 3

    // Level up 1 -> 2 awards +200 laints
    const res = grantXp(250);
    assert.equal(res.leveledUp, true);
    assert.equal(laintWallet.level, 2);
    assert.equal(laintWallet.xp, 0);
    assert.equal(res.levelBonusLaints, 200);
    assert.equal(purchaseGuide(2), true);

    // Race XP + missions + idempotency
    const race = { kind: 'orbit', length: 15000, barrierHits: 0, overtakes: 2, maxKmh: 860, rewardId: 'xp-test-1' };
    const summary = awardRaceXp(race, 1, true);
    assert.ok(summary.totalXp >= 465);
    assert.equal(laintWallet.missions.first_win, true);
    assert.equal(laintWallet.missions.clean_orbit, true);
    assert.equal(laintWallet.missions.speed_850, true);
    assert.ok(laintWallet.level >= 3);
    assert.equal(upgradeShip('engine'), true); // now unlocked at level >= 3

    // Calling again for same rewardId is idempotent
    const levelBefore = laintWallet.level;
    const xpBefore = laintWallet.xp;
    const dup = awardRaceXp(race, 1, true);
    assert.equal(dup.totalXp, summary.totalXp);
    assert.equal(laintWallet.level, levelBefore);
    assert.equal(laintWallet.xp, xpBefore);

    // 10th level milestone grants ship upgrade + 1000 laints; 20th level grants reaction guide + 2000 laints
    laintWallet.level = 9;
    laintWallet.xp = 0;
    laintWallet.upgrades = { engine: 0, booster: 0, thrusters: 0 };
    const lvl10 = grantXp(xpForLevel(9));
    assert.equal(laintWallet.level, 10);
    assert.equal(lvl10.levelBonusLaints, 1000);
    assert.equal(lvl10.bonusItems.length, 1);
    assert.equal(laintWallet.upgrades.engine + laintWallet.upgrades.booster + laintWallet.upgrades.thrusters, 1);

    laintWallet.level = 19;
    laintWallet.xp = 0;
    const guidesBefore = laintWallet.guides[3];
    const lvl20 = grantXp(xpForLevel(19));
    assert.equal(laintWallet.level, 20);
    assert.equal(lvl20.levelBonusLaints, 2000);
    assert.equal(lvl20.bonusItems.length, 1);
    assert.equal(laintWallet.guides[3], guidesBefore + 1);
  } finally {
    laintWallet.balance = orig.balance;
    laintWallet.level = orig.level;
    laintWallet.xp = orig.xp;
    laintWallet.xpPaid = orig.xpPaid;
    laintWallet.missions = orig.missions;
    laintWallet.guides = orig.guides;
    laintWallet.upgrades = orig.upgrades;
  }
});

test('dynamic difficulty scaling, skins, repeatable contracts, and save export/import', () => {
  assert.equal(rivalDifficultyFactor(1), 1);
  assert.ok(rivalDifficultyFactor(5) > 1.05);
  assert.equal(difficultyRewardMult(1), 1);
  assert.ok(difficultyRewardMult(5) > 1.2);

  const origJson = exportSaveData({ wins: 0 });
  try {
    laintWallet.balance = 1000;
    laintWallet.level = 2;
    assert.equal(buyOrEquipSkin('ship', 'kit_vega'), true);
    assert.equal(laintWallet.equipped.ship, 'kit_vega');
    assert.equal(laintWallet.balance, 150);
    assert.equal(buyOrEquipSkin('ship', 'default'), true);
    assert.equal(laintWallet.equipped.ship, 'default');
    assert.equal(laintWallet.balance, 150);

    const cBefore = activeContract();
    assert.ok(cBefore.id && cBefore.target >= 1);

    const exported = exportSaveData({ wins: 4 });
    laintWallet.balance = 0;
    laintWallet.level = 1;
    const res = importSaveData(exported);
    assert.equal(res.ok, true);
    assert.equal(laintWallet.balance, 150);
    assert.equal(laintWallet.level, 2);
    assert.equal(res.wins, 4);
    assert.equal(importSaveData('{bad json').ok, false);
  } finally {
    importSaveData(origJson);
  }
});

test('hangar 5x5 sectors, level 5/15/25 hangar keys, and random placeholder unlock', () => {
  assert.equal(HANGAR_SECTORS.length, 4);
  assert.equal(HANGAR_BAYS.length, 100);
  assert.equal(HANGAR_BAYS[0].id, 'alpha-1');
  assert.equal(HANGAR_BAYS[0].isStarter, true);
  assert.ok(HANGAR_BAYS.slice(1).every((b) => b.isPlaceholder));

  assert.equal(milestoneBonusLabel(5), 'Ключ от ангара');
  assert.equal(milestoneBonusLabel(15), 'Ключ от ангара');
  assert.equal(milestoneBonusLabel(25), 'Ключ от ангара');

  const origJson = exportSaveData({ wins: 0 });
  try {
    laintWallet.unlockedBays = ['alpha-1'];
    laintWallet.activeBay = 'alpha-1';
    laintWallet.hangarKeys = 0;

    for (const targetLvl of [5, 15, 25]) {
      laintWallet.level = targetLvl - 1;
      laintWallet.xp = 0;
      const res = grantXp(xpForLevel(targetLvl - 1));
      assert.equal(laintWallet.level, targetLvl);
      assert.ok(res.bonusItems.includes('Ключ от ангара'));
    }
    assert.equal(laintWallet.hangarKeys, 3);

    assert.equal(selectHangarBay('beta-7'), false);
    const unlocked1 = useHangarKey(() => 0.42);
    assert.ok(unlocked1 && unlocked1.id !== 'alpha-1' && unlocked1.isPlaceholder);
    assert.equal(laintWallet.hangarKeys, 2);
    assert.equal(laintWallet.unlockedBays.includes(unlocked1.id), true);
    assert.equal(selectHangarBay(unlocked1.id), true);
    assert.equal(laintWallet.activeBay, unlocked1.id);
  } finally {
    importSaveData(origJson);
  }
});

test('makeMeteorZones and spawnMeteorSalvo create diagonal 3-meteor salvos on Star tracks', () => {
  assert.deepEqual(makeMeteorZones('orbit', 15000), []);
  setSeed(98765);
  const hwZones = makeMeteorZones('highway', 20000, random);
  assert.ok(hwZones.length >= 8);
  for (const z of hwZones) {
    assert.ok(z.z >= 950 && z.z <= 19250);
    assert.ok(z.dirX === 1 || z.dirX === -1);
    assert.ok(z.dirY === 1 || z.dirY === -1);
  }
  const forkZones = makeMeteorZones('fork', 30000, random);
  assert.ok(forkZones.length >= 12);
  for (const z of forkZones) {
    assert.ok(Math.abs(z.z - FORK_AT) > 240);
  }

  const salvo = spawnMeteorSalvo(hwZones[0], { kind: 'highway', branch: null }, hwZones[0].z - 600, 200);
  assert.equal(salvo.length, 3);
  for (const m of salvo) {
    assert.equal(Math.sign(m.vx), hwZones[0].dirX);
    assert.equal(Math.sign(m.vy), hwZones[0].dirY);
    assert.ok(Math.abs(m.vy) > Math.abs(m.vx));
    assert.ok(m.vz < 0);
  }
  assert.notEqual(salvo[0].x, salvo[1].x);
  assert.notEqual(salvo[0].y, salvo[1].y);
});

test('4 sector ship profiles and Star track boost pads', () => {
  const origUpgrades = { ...laintWallet.upgrades };
  try {
    laintWallet.upgrades.engine = 0;
    laintWallet.upgrades.booster = 0;
    laintWallet.upgrades.thrusters = 0;

    const a = playerStats('alpha-1');
    const b = playerStats('beta-1');
    const g = playerStats('gamma-1');
    const d = playerStats('delta-1');

    assert.equal(a.profileTitle, 'Универсал');
    assert.equal(a.maxKmh, 900);
    assert.ok(a.slipstreamBonus > 0);

    assert.equal(b.profileTitle, 'Перехватчик');
    assert.ok(b.accelerationTime < a.accelerationTime);
    assert.ok(b.maneuverBoost > a.maneuverBoost);

    assert.equal(g.profileTitle, 'Спринтер');
    assert.ok(g.maxKmh > a.maxKmh);

    assert.equal(d.profileTitle, 'Тяжеловес');
    assert.ok(d.massTons > a.massTons);
    assert.equal(d.impactResist, 0.5);
  } finally {
    Object.assign(laintWallet.upgrades, origUpgrades);
  }

  assert.deepEqual(makeBoostPads('orbit', 15000), []);
  setSeed(12345);
  const hwPads = makeBoostPads('highway', 40000, random);
  assert.ok(hwPads.length >= 6);
  for (const p of hwPads) {
    assert.ok(p.z >= 2400 && p.z < 38600);
    assert.equal(p.triggered, false);
  }
});

test('60 km Orbit ion wind zones and duel laintReward', () => {
  assert.deepEqual(makeIonZones('orbit', 15000, random), []);
  setSeed(98765);
  const zones = makeIonZones('orbit', 60000, random);
  assert.equal(zones.length, 6);
  for (const z of zones) {
    assert.ok(z.z >= 5200 && z.z <= 60000);
    assert.equal(z.len, 700);
    assert.equal(Math.abs(z.dirX), 1);
    assert.ok(z.strength > 0);
  }
  assert.ok(laintReward('duel', 19000, 1, 2) >= 260);
  assert.ok(laintReward('duel', 19000, 2, 2) >= 110);
  const [dx0, dy0] = duelOffset(0);
  const [dx1, dy1] = duelOffset(1200);
  const [dx2, dy2] = duelOffset(2400);
  assert.equal(dx0, 0);
  assert.equal(dy0, 0);
  assert.ok(dx1 !== dx2 && dy1 !== dy2);
  assert.equal(hitsBarrier({ x: 2.5, y: 0, z: 500 }, { kind: 'duel' }), true);
  assert.equal(hitsBarrier({ x: 0, y: 0, z: 500 }, { kind: 'duel' }), false);
  const [sx0, sy0] = starOffset(0);
  const [sx1, sy1] = starOffset(1400);
  const [sx2, sy2] = starOffset(2800);
  assert.equal(sx0, 0);
  assert.equal(sy0, 0);
  assert.ok(sx1 !== sx2 && sy1 !== sy2);

  const prevBal = laintWallet.balance;
  const prevKeys = laintWallet.hangarKeys;
  const prevOrbitBoxes = laintWallet.stats.orbitBoxes;
  const prevDuelBoxes = laintWallet.stats.duelBoxes;
  try {
    laintWallet.stats.orbitBoxes = 1;
    laintWallet.stats.duelBoxes = 1;
    const rCurrency = openRewardBox('orbit', () => 0.75);
    assert.equal(rCurrency.kind, 'laints');
    assert.ok(laintWallet.balance > prevBal);
    const rKey = openRewardBox('duel', () => 0.02);
    assert.equal(rKey.kind, 'key');
    assert.equal(laintWallet.hangarKeys, prevKeys + 1);
    assert.equal(openRewardBox('duel'), null);
  } finally {
    laintWallet.balance = prevBal;
    laintWallet.hangarKeys = prevKeys;
    laintWallet.stats.orbitBoxes = prevOrbitBoxes;
    laintWallet.stats.duelBoxes = prevDuelBoxes;
  }
});




