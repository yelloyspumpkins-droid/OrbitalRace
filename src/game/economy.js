import { clamp } from '../core/math.js';
import { read, save } from '../core/storage.js';
import {
  BASE_REACTION,
  REACTION_GUIDES,
  SHIP_UPGRADES,
  PILOT_RANKS,
  RACE_MISSIONS,
  REPEATABLE_CONTRACTS,
  SHIP_SKINS,
  PILOT_SKINS,
  HANGAR_BAYS,
  getHangarBay,
} from '../data/constants.js';

const validCount = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const VALID_BAY_IDS = new Set(HANGAR_BAYS.map((b) => b.id));

function createWallet(stored = read('laintWallet', null)) {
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
  wallet.bestRecordMeta = stored?.bestRecordMeta && typeof stored.bestRecordMeta === 'object' ? { ...stored.bestRecordMeta } : {};
  wallet.level = Math.max(1, validCount(stored?.level) || 1);
  wallet.xp = validCount(stored?.xp);
  wallet.xpPaid = stored?.xpPaid && typeof stored.xpPaid === 'object' ? { ...stored.xpPaid } : {};
  wallet.missions = stored?.missions && typeof stored.missions === 'object' ? { ...stored.missions } : {};
  wallet.contractIndex = validCount(stored?.contractIndex) % REPEATABLE_CONTRACTS.length;
  wallet.contractProgress = Math.max(0, Number(stored?.contractProgress) || 0);
  const ownedShip = Array.isArray(stored?.skins?.ship) ? stored.skins.ship.filter((id) => SHIP_SKINS.some((s) => s.id === id)) : [];
  const ownedPilot = Array.isArray(stored?.skins?.pilot) ? stored.skins.pilot.filter((id) => PILOT_SKINS.some((s) => s.id === id)) : [];
  if (!ownedShip.includes('default')) ownedShip.unshift('default');
  if (!ownedPilot.includes('default')) ownedPilot.unshift('default');
  wallet.skins = { ship: ownedShip, pilot: ownedPilot };
  wallet.equipped = {
    ship: ownedShip.includes(stored?.equipped?.ship) ? stored.equipped.ship : 'default',
    pilot: ownedPilot.includes(stored?.equipped?.pilot) ? stored.equipped.pilot : 'default',
  };
  const rawBays = Array.isArray(stored?.unlockedBays)
    ? [...new Set(stored.unlockedBays.filter((id) => VALID_BAY_IDS.has(id)))]
    : [];
  if (!rawBays.includes('alpha-1')) rawBays.unshift('alpha-1');
  wallet.unlockedBays = rawBays;
  wallet.activeBay = rawBays.includes(stored?.activeBay) ? stored.activeBay : 'alpha-1';
  if (stored && stored.unlockedBays === undefined && stored.hangarKeys === undefined && wallet.level >= 5) {
    wallet.hangarKeys = Math.floor((wallet.level + 5) / 10);
  } else {
    wallet.hangarKeys = validCount(stored?.hangarKeys);
  }
  const st = stored?.stats && typeof stored.stats === 'object' ? stored.stats : {};
  wallet.stats = {
    races: validCount(st.races),
    wins: validCount(st.wins),
    orbitWins: validCount(st.orbitWins),
    duelWins: validCount(st.duelWins),
    starFinishes: validCount(st.starFinishes),
    orbitBoxes: validCount(st.orbitBoxes),
    duelBoxes: validCount(st.duelBoxes),
    boxesOpened: validCount(st.boxesOpened),
    totalKm: Math.max(0, Number(st.totalKm) || 0),
    maxKmh: Math.max(0, Number(st.maxKmh) || 0),
    totalOvertakes: validCount(st.totalOvertakes),
    cleanFinishes: validCount(st.cleanFinishes),
  };
  return wallet;
}

export const laintWallet = createWallet();

export function rivalDifficultyFactor(level = laintWallet.level) {
  return 1 + clamp((Math.max(1, level) - 1) * 0.025, 0, 0.30);
}

export function difficultyRewardMult(level = laintWallet.level) {
  return 1 + clamp((Math.max(1, level) - 1) * 0.06, 0, 0.90);
}

export function equippedShipSkin() {
  return SHIP_SKINS.find((s) => s.id === laintWallet.equipped?.ship) || SHIP_SKINS[0];
}

export function equippedPilotSkin() {
  return PILOT_SKINS.find((s) => s.id === laintWallet.equipped?.pilot) || PILOT_SKINS[0];
}

export function buyOrEquipSkin(kind, id) {
  const catalog = kind === 'pilot' ? PILOT_SKINS : SHIP_SKINS;
  const spec = catalog.find((s) => s.id === id);
  if (!spec) return false;
  const owned = laintWallet.skins[kind];
  if (owned.includes(id)) {
    laintWallet.equipped[kind] = id;
    save('laintWallet', laintWallet);
    return true;
  }
  if (laintWallet.level < (spec.minLevel ?? 1) || laintWallet.balance < spec.price) return false;
  laintWallet.balance -= spec.price;
  owned.push(id);
  laintWallet.equipped[kind] = id;
  save('laintWallet', laintWallet);
  refreshLaints();
  return true;
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function syncDailyContract() {
  const day = todayKey();
  if (laintWallet.contractDay !== day) {
    const dailyIndices = REPEATABLE_CONTRACTS.map((c, i) => (c.daily ? i : -1)).filter((i) => i >= 0);
    if (dailyIndices.length) {
      const seed = day.split('-').reduce((a, b) => a * 31 + Number(b || 0), 0);
      laintWallet.contractIndex = dailyIndices[Math.abs(seed) % dailyIndices.length];
    }
    laintWallet.contractProgress = 0;
    laintWallet.contractDay = day;
    laintWallet.contractSwaps = 0;
    save('laintWallet', laintWallet);
  }
}

export function activeContract() {
  syncDailyContract();
  const idx = validCount(laintWallet.contractIndex) % REPEATABLE_CONTRACTS.length;
  const spec = REPEATABLE_CONTRACTS[idx];
  return {
    ...spec,
    progress: Math.min(spec.target, Math.floor(laintWallet.contractProgress || 0)),
    freeSwap: (laintWallet.contractSwaps || 0) === 0,
  };
}

export function rotateContract() {
  syncDailyContract();
  const free = (laintWallet.contractSwaps || 0) === 0;
  const cost = free ? 0 : 25;
  if (!free && laintWallet.balance < cost) return false;
  if (!free) laintWallet.balance -= cost;
  laintWallet.contractIndex = (validCount(laintWallet.contractIndex) + 1) % REPEATABLE_CONTRACTS.length;
  laintWallet.contractProgress = 0;
  laintWallet.contractSwaps = (laintWallet.contractSwaps || 0) + 1;
  save('laintWallet', laintWallet);
  refreshLaints();
  return true;
}

function advanceContract(race, rank) {
  syncDailyContract();
  const spec = REPEATABLE_CONTRACTS[validCount(laintWallet.contractIndex) % REPEATABLE_CONTRACTS.length];
  let delta = 0;
  if (spec.id === 'star_clean' && (race.kind === 'highway' || race.kind === 'fork') && (race.offTrackHits ?? 0) === 0) delta = 1;
  else if (spec.id === 'damaged_top2' && (race.startIntegrity ?? 100) < 75 && rank <= 2) delta = 1;
  else if (spec.id === 'boost_pads_5' && (race.boostPadsCollected ?? 0) >= 5) delta = 1;
  else if (spec.id === 'slipstream_6' && (race.slipstreamTime ?? 0) >= 6) delta = 1;
  else if (spec.id === 'win_orbit' && race.kind === 'orbit' && rank === 1) delta = 1;
  else if (spec.id === 'dist_30') delta = Math.round((race.length || 0) / 1000);
  else if (spec.id === 'overtake_4') delta = race.overtakes ?? 0;
  else if (spec.id === 'clean_finish' && (race.barrierHits ?? 0) === 0) delta = 1;
  else if (spec.id === 'races_2') delta = 1;
  else if (spec.id === 'speed_820' && (race.maxKmh ?? 0) >= 820) delta = 1;
  if (delta <= 0) return null;
  laintWallet.contractProgress = (laintWallet.contractProgress || 0) + delta;
  if (laintWallet.contractProgress >= spec.target) {
    laintWallet.contractProgress = 0;
    laintWallet.contractIndex = (laintWallet.contractIndex + 1) % REPEATABLE_CONTRACTS.length;
    laintWallet.balance += spec.laints;
    return spec;
  }
  return null;
}

export function exportSaveData(extra = {}) {
  return JSON.stringify({
    version: 2,
    wallet: laintWallet,
    wins: validCount(extra.wins),
    prefs: extra.prefs || null,
  });
}

export function importSaveData(raw) {
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return { ok: false, error: 'Некорректный формат JSON' };
  }
  const src = parsed?.wallet && typeof parsed.wallet === 'object' ? parsed.wallet : parsed;
  if (!src || typeof src !== 'object' || !Number.isSafeInteger(src.balance) || src.balance < 0) {
    return { ok: false, error: 'Файл не содержит данных сохранения' };
  }
  const next = createWallet(src);
  Object.assign(laintWallet, next);
  save('laintWallet', laintWallet);
  refreshLaints();
  const wins = Number.isSafeInteger(parsed?.wins) && parsed.wins >= 0 ? parsed.wins : null;
  if (wins !== null) save('wins', wins);
  return { ok: true, wins, prefs: parsed?.prefs && typeof parsed.prefs === 'object' ? parsed.prefs : null };
}

export function xpForLevel(level) {
  const n = Math.max(0, level - 1);
  return Math.round(250 + n * 180 + n * n * 35);
}

export function pilotRank(level = laintWallet.level) {
  let current = PILOT_RANKS[0];
  for (const r of PILOT_RANKS) {
    if (level >= r.minLevel) current = r;
  }
  return current;
}

export function isHangarBayUnlocked(bayId) {
  return Boolean(laintWallet.unlockedBays?.includes(bayId));
}

export function activeHangarBay() {
  return getHangarBay(laintWallet.activeBay || 'alpha-1');
}

export function selectHangarBay(bayId) {
  if (!isHangarBayUnlocked(bayId)) return false;
  laintWallet.activeBay = bayId;
  save('laintWallet', laintWallet);
  return true;
}

export function useHangarKey(rng = Math.random) {
  if ((laintWallet.hangarKeys ?? 0) <= 0) return null;
  const locked = HANGAR_BAYS.filter((b) => !laintWallet.unlockedBays.includes(b.id));
  if (!locked.length) return null;
  const idx = clamp(Math.floor(rng() * locked.length), 0, locked.length - 1);
  const picked = locked[idx];
  laintWallet.hangarKeys--;
  laintWallet.unlockedBays.push(picked.id);
  save('laintWallet', laintWallet);
  refreshLaints();
  return picked;
}

export function milestoneBonusLabel(level) {
  if (level <= 0) return null;
  if (level % 10 === 5) return 'Ключ от ангара';
  if (level % 10 !== 0) return null;
  return level % 20 === 10 ? 'Улучшение лайнлида' : 'Руководство пилота';
}

function applyMilestoneBonus(level) {
  if (level <= 0) return null;
  if (level % 10 === 5) {
    laintWallet.hangarKeys = (laintWallet.hangarKeys ?? 0) + 1;
    return 'Ключ от ангара';
  }
  if (level % 10 !== 0) return null;
  if (level % 20 === 10) {
    const candidates = SHIP_UPGRADES.filter((s) => (laintWallet.upgrades[s.key] ?? 0) < s.prices.length).sort(
      (a, b) => (laintWallet.upgrades[a.key] ?? 0) - (laintWallet.upgrades[b.key] ?? 0)
    );
    if (candidates.length) {
      const pick = candidates[0];
      laintWallet.upgrades[pick.key] = (laintWallet.upgrades[pick.key] ?? 0) + 1;
      return 'Улучшение: ' + pick.title;
    }
  }
  const guideIdx = Math.min(REACTION_GUIDES.length - 1, level >= 20 ? 3 : 2);
  laintWallet.guides[guideIdx] = (laintWallet.guides[guideIdx] ?? 0) + 1;
  return 'Руководство: ' + REACTION_GUIDES[guideIdx].title;
}

export function grantXp(amount) {
  const gained = Math.max(0, Math.round(amount || 0));
  if (!gained) return { gained: 0, leveledUp: false, levelsGained: 0, levelBonusLaints: 0, bonusItems: [] };
  const startLevel = laintWallet.level;
  laintWallet.xp += gained;
  let levelBonusLaints = 0;
  const bonusItems = [];
  while (laintWallet.xp >= xpForLevel(laintWallet.level)) {
    laintWallet.xp -= xpForLevel(laintWallet.level);
    laintWallet.level++;
    const bonus = laintWallet.level * 100;
    laintWallet.balance += bonus;
    levelBonusLaints += bonus;
    const item = applyMilestoneBonus(laintWallet.level);
    if (item) bonusItems.push(item);
  }
  save('laintWallet', laintWallet);
  refreshLaints();
  return {
    gained,
    leveledUp: laintWallet.level > startLevel,
    levelsGained: laintWallet.level - startLevel,
    levelBonusLaints,
    bonusItems,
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

  // Record career statistics
  laintWallet.stats.races++;
  if (rank === 1 && race.kind !== 'fork' && race.kind !== 'highway') laintWallet.stats.wins++;
  if (race.kind === 'orbit' && rank === 1) {
    laintWallet.stats.orbitWins = (laintWallet.stats.orbitWins ?? 0) + 1;
    laintWallet.stats.orbitBoxes = (laintWallet.stats.orbitBoxes ?? 0) + 1;
  } else if (race.kind === 'duel' && rank === 1) {
    laintWallet.stats.duelWins = (laintWallet.stats.duelWins ?? 0) + 1;
    laintWallet.stats.duelBoxes = (laintWallet.stats.duelBoxes ?? 0) + 1;
  } else if (race.kind === 'highway' || race.kind === 'fork') {
    laintWallet.stats.starFinishes = (laintWallet.stats.starFinishes ?? 0) + 1;
  }
  laintWallet.stats.totalKm = Number((laintWallet.stats.totalKm + (race.length || 0) / 1000).toFixed(1));
  laintWallet.stats.maxKmh = Math.max(laintWallet.stats.maxKmh, Math.round(race.maxKmh || 0));
  laintWallet.stats.totalOvertakes += race.overtakes ?? 0;
  if ((race.barrierHits ?? 0) === 0) laintWallet.stats.cleanFinishes = (laintWallet.stats.cleanFinishes ?? 0) + 1;

  const mult = difficultyRewardMult(laintWallet.level);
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
  if (mult > 1) {
    const diffBonus = Math.round(totalXp * (mult - 1));
    add('Сложность ур. ' + laintWallet.level, diffBonus);
  }

  const completedMissions = checkMissions(race, rank);
  for (const m of completedMissions) add('Задание: ' + m.title, m.xp);

  const completedContract = advanceContract(race, rank);
  if (completedContract) add(completedContract.title, completedContract.xp);

  const levelResult = grantXp(totalXp);
  const summary = {
    totalXp,
    breakdown,
    completedMissions,
    completedContract,
    leveledUp: levelResult.leveledUp,
    level: laintWallet.level,
    levelBonusLaints: levelResult.levelBonusLaints,
    bonusItems: levelResult.bonusItems,
  };
  laintWallet.xpPaid[id] = summary;
  save('laintWallet', laintWallet);
  return summary;
}

export function reactionTicks() {
  return BASE_REACTION - laintWallet.rillReaction;
}

export function getShipDamage(bayId = laintWallet.activeBay) {
  laintWallet.shipDamage ??= {};
  const d = (laintWallet.shipDamage[bayId] ??= { hull: 100, wings: 100, engine: 100, stabilizers: 100 });
  for (const k of ['hull', 'wings', 'engine', 'stabilizers']) {
    if (typeof d[k] !== 'number' || Number.isNaN(d[k])) d[k] = 100;
    d[k] = clamp(Math.round(d[k]), 0, 100);
  }
  return d;
}

export function getShipIntegrity(bayId = laintWallet.activeBay) {
  const d = getShipDamage(bayId);
  return Math.round((d.hull + d.wings + d.engine + d.stabilizers) / 4);
}

export function applyShipRaceDamage(parts = {}, bayId = laintWallet.activeBay) {
  const d = getShipDamage(bayId);
  for (const k of ['hull', 'wings', 'engine', 'stabilizers']) {
    const loss = Math.max(0, Math.round(parts[k] || 0));
    d[k] = clamp(d[k] - loss, 0, 100);
  }
  save('laintWallet', laintWallet);
  return getShipIntegrity(bayId);
}

export function repairShipCost(bayId = laintWallet.activeBay) {
  const d = getShipDamage(bayId);
  const avgDmg = (400 - (d.hull + d.wings + d.engine + d.stabilizers)) / 4;
  return avgDmg <= 0 ? 0 : Math.max(5, Math.round(avgDmg * 2));
}

export function partDamageBreakdown(bayId = laintWallet.activeBay) {
  const d = getShipDamage(bayId);
  const integrity = getShipIntegrity(bayId);
  const totalCost = repairShipCost(bayId);
  const totalDmg = (100 - d.hull) + (100 - d.wings) + (100 - d.engine) + (100 - d.stabilizers);
  const u = laintWallet.upgrades;
  const bay = getHangarBay(bayId);
  const prof = bay.profile;
  const baseMaxKmh = 900 + u.engine * 15 + prof.maxKmhBonus;
  const baseAccel = Math.max(14, 30 - u.booster * 2 + prof.accelDelta);
  const activePenalty = integrity < 80;
  const lossFactor = (pct) => (activePenalty ? clamp((80 - pct) / 80, 0, 1) : 0);
  const rows = [
    {
      key: 'engine',
      title: 'Двигатель',
      pct: d.engine,
      dmg: 100 - d.engine,
      impactText: activePenalty
        ? `−${Math.max(1, Math.round(baseMaxKmh * 0.14 * lossFactor(d.engine)))} км/ч макс. скор.`
        : d.engine < 100
          ? 'Риск перегрева +' + Math.round((100 - d.engine) * 0.4) + '%'
          : 'Макс. тяга (норма)',
    },
    {
      key: 'wings',
      title: 'Крылья',
      pct: d.wings,
      dmg: 100 - d.wings,
      impactText: activePenalty
        ? `−${Math.max(1, Math.round(18 * lossFactor(d.wings)))}% манёвренности`
        : d.wings < 100
          ? 'Лёгкая вибрация крыла'
          : 'Аэродинамика (норма)',
    },
    {
      key: 'stabilizers',
      title: 'Стабилизаторы',
      pct: d.stabilizers,
      dmg: 100 - d.stabilizers,
      impactText: activePenalty
        ? `+${(baseAccel * 0.22 * lossFactor(d.stabilizers)).toFixed(1)} с к разгону`
        : d.stabilizers < 100
          ? 'Небольшой снос в дуге'
          : 'Курс стабилен (норма)',
    },
    {
      key: 'hull',
      title: 'Корпус',
      pct: d.hull,
      dmg: 100 - d.hull,
      impactText: d.hull < 80
        ? `−${Math.round((100 - d.hull) * 0.35)}% стойкости удара`
        : d.hull < 100
          ? 'Косметические сколы'
          : 'Броня цела (норма)',
    },
  ];
  return rows.map((r) => ({
    ...r,
    costShare: totalDmg > 0 ? Math.round((totalCost * r.dmg) / totalDmg) : 0,
    priority: r.pct <= 35 ? 'Критично' : r.pct < 80 ? 'Требует ТО' : 'Норма',
  }));
}

export function repairShip(bayId = laintWallet.activeBay) {
  const d = getShipDamage(bayId);
  const integrity = getShipIntegrity(bayId);
  if (integrity >= 100) return { ok: true, cost: 0, emergency: false };
  const cost = repairShipCost(bayId);
  if (laintWallet.balance >= cost) {
    laintWallet.balance -= cost;
    d.hull = 100;
    d.wings = 100;
    d.engine = 100;
    d.stabilizers = 100;
    save('laintWallet', laintWallet);
    refreshLaints();
    return { ok: true, cost, emergency: false };
  }
  if (integrity <= 10) {
    for (const k of ['hull', 'wings', 'engine', 'stabilizers']) d[k] = Math.max(d[k], 25);
    save('laintWallet', laintWallet);
    return { ok: true, cost: 0, emergency: true };
  }
  return { ok: false, cost, emergency: false };
}

export function playerStats(bayId = laintWallet.activeBay) {
  const u = laintWallet.upgrades;
  const bay = getHangarBay(bayId);
  const prof = bay.profile;
  const integrity = getShipIntegrity(bayId);
  const dmgFactor = integrity < 80 ? clamp(0.62 + 0.38 * (integrity / 80), 0.55, 1) : 1;
  const maxKmh = Math.round((900 + u.engine * 15 + prof.maxKmhBonus) * dmgFactor);
  const baseAccel = Math.max(14, 30 - u.booster * 2 + prof.accelDelta);
  const accelerationTime = Number((baseAccel / dmgFactor).toFixed(1));
  const maneuverBoost = Number(((1 + u.thrusters * 0.12) * prof.maneuverMult * dmgFactor).toFixed(3));
  return {
    profileTitle: prof.title,
    massTons: prof.massTons,
    mass: prof.massTons * 1000,
    maxKmh,
    maxSpeed: maxKmh / 3.6,
    accelerationTime,
    maneuverBoost,
    impactResist: prof.impactResist,
    slipstreamBonus: prof.slipstreamBonus,
    integrity,
    dmgFactor,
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
    laintWallet.bestRecordMeta ??= {};
    laintWallet.bestRecordMeta[key] = playerStats().profileTitle;
    save('laintWallet', laintWallet);
  }
  return { isNew, best: laintWallet.bestTimes[key], prev: typeof prev === 'number' ? prev : null };
}

export function refreshLaints() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('laintBalance');
  if (el) el.textContent = String(laintWallet.balance);
  const badge = document.getElementById('hangarKeyBadge');
  if (badge) {
    const keys = laintWallet.hangarKeys || 0;
    badge.hidden = keys <= 0;
    badge.textContent = keys > 0 ? 'Ключи: ' + keys : '';
  }
  const ascLvl = document.getElementById('garageAscendLvl');
  if (ascLvl) ascLvl.textContent = String(laintWallet.level || 1);
  const boxBadge = document.getElementById('hallBoxBadge');
  if (boxBadge) {
    const totalBoxes = (laintWallet.stats?.orbitBoxes || 0) + (laintWallet.stats?.duelBoxes || 0);
    boxBadge.hidden = totalBoxes <= 0;
    boxBadge.textContent = totalBoxes > 0 ? String(totalBoxes) : '';
  }
}

export function openRewardBox(boxType, rng = Math.random) {
  const key = boxType === 'duel' ? 'duelBoxes' : 'orbitBoxes';
  const count = laintWallet.stats?.[key] ?? 0;
  if (count <= 0) return null;
  laintWallet.stats[key] = count - 1;
  laintWallet.stats.boxesOpened = (laintWallet.stats.boxesOpened ?? 0) + 1;

  const roll = rng();
  let reward;
  const hasLockedBays = HANGAR_BAYS.some((b) => !laintWallet.unlockedBays?.includes(b.id));
  const upgradeCandidates = SHIP_UPGRADES.filter((s) => (laintWallet.upgrades[s.key] ?? 0) < s.prices.length);

  if (roll < 0.08 && hasLockedBays) {
    laintWallet.hangarKeys = (laintWallet.hangarKeys ?? 0) + 1;
    reward = { kind: 'key', title: 'Ключ от ангара', detail: 'Редкая награда · +1 ключ для открытия нового лайнлида' };
  } else if (roll < 0.32) {
    if (upgradeCandidates.length && (rng() < 0.5 || laintWallet.guides.length === 0)) {
      const pick = upgradeCandidates[Math.floor(rng() * upgradeCandidates.length) % upgradeCandidates.length];
      laintWallet.upgrades[pick.key] = (laintWallet.upgrades[pick.key] ?? 0) + 1;
      reward = { kind: 'upgrade', title: 'Деталь: ' + pick.title, detail: 'Улучшение лайнлида установлено (+1 ур.)' };
    } else {
      const gi = Math.floor(rng() * REACTION_GUIDES.length) % REACTION_GUIDES.length;
      laintWallet.guides[gi] = (laintWallet.guides[gi] ?? 0) + 1;
      reward = { kind: 'guide', title: REACTION_GUIDES[gi].title, detail: 'Руководство пилота добавлено на склад' };
    }
  } else {
    const base = boxType === 'duel' ? 180 : 140;
    const span = boxType === 'duel' ? 220 : 190;
    const amount = Math.round((base + rng() * span) / 10) * 10;
    laintWallet.balance += amount;
    reward = { kind: 'laints', title: '+' + amount + ' лайнтов', detail: 'Кредиты зачислены на баланс' };
  }

  save('laintWallet', laintWallet);
  refreshLaints();
  return reward;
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
  } else if (kind === 'duel') {
    base = rank === 1 ? 260 : 110;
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
  const amount = Math.round(laintReward(race.kind, race.length, rank, entrants, cleanRun) * difficultyRewardMult(laintWallet.level));
  laintWallet.balance += amount;
  laintWallet.paid[id] = amount;
  save('laintWallet', laintWallet);
  refreshLaints();
  return amount;
}
