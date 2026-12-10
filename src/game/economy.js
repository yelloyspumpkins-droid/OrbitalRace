import { clamp } from '../core/math.js';
import { read, save } from '../core/storage.js';
import { BASE_REACTION, REACTION_GUIDES, SHIP_UPGRADES, PILOT_RANKS, RACE_MISSIONS } from '../data/constants.js';

const validCount = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);

function createWallet() {
  const stored = read('laintWallet', null);
  const wallet =
    stored && Number.isSafeInteger(stored.balance) && stored.balance >= 0
      ? {
          balance: stored.balance,
          paid: stored.paid && typeof stored.paid === 'object' ? stored.paid : {},
        }
      : { balance: 100, paid: {} };
  wallet.guides = REACTION_GUIDES.map((_, i) => validCount(stored?.guides?.[i]));
  wallet.rillReaction = Math.min(BASE_REACTION, validCount(stored?.rillReaction));
  wallet.upgrades = {
    engine: clamp(validCount(stored?.upgrades?.engine), 0, 5),
    booster: clamp(validCount(stored?.upgrades?.booster), 0, 5),
    thrusters: clamp(validCount(stored?.upgrades?.thrusters), 0, 5),
  };
  wallet.bestTimes = stored?.bestTimes && typeof stored.bestTimes === 'object' ? { ...stored.bestTimes } : {};
  wallet.level = Math.max(1, validCount(stored?.level) || 1);
  wallet.xp = validCount(stored?.xp);
  wallet.xpPaid = stored?.xpPaid && typeof stored.xpPaid === 'object' ? { ...stored.xpPaid } : {};
  wallet.missions = stored?.missions && typeof stored.missions === 'object' ? { ...stored.missions } : {};
  return wallet;
}

export const laintWallet = createWallet();

export function xpForLevel(level) {
  return 120 + Math.max(0, level - 1) * 90;
}

export function pilotRank(level = laintWallet.level) {
  let current = PILOT_RANKS[0];
  for (const r of PILOT_RANKS) {
    if (level >= r.minLevel) current = r;
  }
  return current;
}

export function grantXp(amount) {
  const gained = Math.max(0, Math.round(amount || 0));
  if (!gained) return { gained: 0, leveledUp: false, levelsGained: 0, levelBonusLaints: 0 };
  const startLevel = laintWallet.level;
  laintWallet.xp += gained;
  let levelBonusLaints = 0;
  while (laintWallet.xp >= xpForLevel(laintWallet.level)) {
    laintWallet.xp -= xpForLevel(laintWallet.level);
    laintWallet.level++;
    const bonus = laintWallet.level * 100;
    laintWallet.balance += bonus;
    levelBonusLaints += bonus;
  }
  save('laintWallet', laintWallet);
  refreshLaints();
  return {
    gained,
    leveledUp: laintWallet.level > startLevel,
    levelsGained: laintWallet.level - startLevel,
    levelBonusLaints,
  };
}

export function checkMissions(race, rank) {
  const completedNow = [];
  const checks = {
    first_win: () => race.kind === 'orbit' && rank === 1,
    clean_orbit: () => race.kind === 'orbit' && (race.barrierHits ?? 0) === 0,
    overtake_5: () => (race.overtakes ?? 0) >= 5,
    speed_850: () => (race.maxKmh ?? 0) >= 850,
    fork_small: () => race.kind === 'fork' && race.branch === 'small',
    orbit_60: () => race.kind === 'orbit' && race.length === 60000,
  };
  for (const m of RACE_MISSIONS) {
    if (laintWallet.missions[m.id]) continue;
    if (checks[m.id]?.()) {
      laintWallet.missions[m.id] = true;
      laintWallet.balance += m.laints;
      completedNow.push(m);
    }
  }
  if (completedNow.length) {
    save('laintWallet', laintWallet);
    refreshLaints();
  }
  return completedNow;
}

export function awardRaceXp(race, rank, isNewRecord = false) {
  race.rewardId ??= newRaceId();
  const id = race.rewardId;
  if (Object.prototype.hasOwnProperty.call(laintWallet.xpPaid, id)) return laintWallet.xpPaid[id];

  const breakdown = [];
  let totalXp = 0;
  const add = (label, xp) => {
    if (xp <= 0) return;
    totalXp += xp;
    breakdown.push({ label, xp });
  };

  if (race.kind === 'fork') {
    add('Финиш', race.length <= 15000 ? 70 : 120);
  } else if (race.kind === 'highway') {
    add('Финиш', 90);
  } else {
    add('Финиш', race.length === 60000 ? 220 : 80);
  }

  if (race.kind !== 'fork') {
    const placeXp = rank === 1 ? 60 : rank === 2 ? 40 : rank === 3 ? 20 : 10;
    add(rank === 1 ? 'Победа' : rank + ' место', placeXp);
  }
  if ((race.barrierHits ?? 0) === 0) add('Чистый заезд', 50);
  const overtakes = Math.min(10, race.overtakes ?? 0);
  if (overtakes > 0) add('Обгоны ×' + overtakes, overtakes * 15);
  if (isNewRecord) add('Новый рекорд', 40);

  const completedMissions = checkMissions(race, rank);
  for (const m of completedMissions) add('Задание: ' + m.title, m.xp);

  const levelResult = grantXp(totalXp);
  const summary = {
    totalXp,
    breakdown,
    completedMissions,
    leveledUp: levelResult.leveledUp,
    level: laintWallet.level,
    levelBonusLaints: levelResult.levelBonusLaints,
  };
  laintWallet.xpPaid[id] = summary;
  save('laintWallet', laintWallet);
  return summary;
}

export function reactionTicks() {
  return BASE_REACTION - laintWallet.rillReaction;
}

export function playerStats() {
  const u = laintWallet.upgrades;
  const maxKmh = 900 + u.engine * 15;
  const accelerationTime = Math.max(18, 30 - u.booster * 2);
  const maneuverBoost = 1 + u.thrusters * 0.12;
  return {
    mass: 15000,
    maxKmh,
    maxSpeed: maxKmh / 3.6,
    accelerationTime,
    maneuverBoost,
  };
}

export function upgradeShip(key) {
  const spec = SHIP_UPGRADES.find((item) => item.key === key);
  if (!spec) return false;
  const level = laintWallet.upgrades[key] ?? 0;
  if (level >= spec.prices.length) return false;
  const minLvl = spec.minLevels?.[level] ?? 1;
  if (laintWallet.level < minLvl) return false;
  const price = spec.prices[level];
  if (laintWallet.balance < price) return false;
  laintWallet.balance -= price;
  laintWallet.upgrades[key] = level + 1;
  save('laintWallet', laintWallet);
  refreshLaints();
  return true;
}

export function secondsText(t) {
  return (t / 10000).toFixed(4).replace('.', ',') + ' с';
}

export function moneyText(n) {
  return n.toLocaleString('ru-RU');
}

export function formatRaceTime(seconds) {
  const safe = Math.max(0, seconds || 0);
  const mins = Math.floor(safe / 60);
  const secs = (safe % 60).toFixed(2).padStart(5, '0');
  return `${String(mins).padStart(2, '0')}:${secs}`;
}

export function trackRecordKey(race) {
  if (!race) return 'orbit-15000';
  if (race.kind === 'fork') return 'fork-' + (race.branch || 'large');
  return `${race.kind}-${race.length}`;
}

export function recordBestTime(race) {
  const key = trackRecordKey(race);
  const prev = laintWallet.bestTimes[key];
  const isNew = typeof prev !== 'number' || race.time < prev;
  if (isNew) {
    laintWallet.bestTimes[key] = Number(race.time.toFixed(3));
    save('laintWallet', laintWallet);
  }
  return { isNew, best: laintWallet.bestTimes[key], prev: typeof prev === 'number' ? prev : null };
}

export function refreshLaints() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('laintBalance');
  if (el) el.textContent = String(laintWallet.balance);
  const lvlEl = document.getElementById('pilotLevel');
  const rankEl = document.getElementById('pilotRank');
  const fillEl = document.getElementById('pilotXpFill');
  if (lvlEl) lvlEl.textContent = 'LVL ' + laintWallet.level;
  if (rankEl) rankEl.textContent = pilotRank().title;
  if (fillEl) {
    const pct = clamp((laintWallet.xp / xpForLevel(laintWallet.level)) * 100, 0, 100);
    fillEl.style.width = pct.toFixed(1) + '%';
  }
}

export function purchaseGuide(i) {
  const guide = REACTION_GUIDES[i];
  if (!guide || laintWallet.level < (guide.minLevel ?? 1) || laintWallet.balance < guide.price) return false;
  laintWallet.balance -= guide.price;
  laintWallet.guides[i]++;
  save('laintWallet', laintWallet);
  refreshLaints();
  return true;
}

export function studyGuide(i) {
  const guide = REACTION_GUIDES[i];
  if (!guide || !laintWallet.guides[i] || reactionTicks() === 0) return false;
  laintWallet.guides[i]--;
  laintWallet.rillReaction += Math.min(reactionTicks(), guide.ticks);
  save('laintWallet', laintWallet);
  return true;
}

export function newRaceId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2)
  );
}

export function laintReward(kind, length, rank, entrants, cleanRun = false) {
  let base;
  if (kind === 'fork') {
    base = length <= 15000 ? 100 : 180;
  } else if (kind === 'highway') {
    base = Math.round(140 - 90 * clamp((rank - 1) / Math.max(1, entrants - 1), 0, 1));
  } else {
    const rewards = length === 60000 ? [320, 220, 140, 70] : [120, 80, 50, 25];
    base = rewards[clamp(rank - 1, 0, 3)];
  }
  return cleanRun ? Math.round(base * 1.3) : base;
}

export function awardLaints(race, rank, entrants) {
  race.rewardId ??= newRaceId();
  const id = race.rewardId;
  if (Object.prototype.hasOwnProperty.call(laintWallet.paid, id)) return laintWallet.paid[id];
  const cleanRun = (race.barrierHits ?? 0) === 0;
  const amount = laintReward(race.kind, race.length, rank, entrants, cleanRun);
  laintWallet.balance += amount;
  laintWallet.paid[id] = amount;
  save('laintWallet', laintWallet);
  refreshLaints();
  return amount;
}
