export const FILE_KEY = 'orbital-races-v2';

export const VALID_RACE_LENGTHS = [10000, 60000, 20000, 19000, 27000, 40000, 30000, 15000];

export const LANE = 8;
export const LEVEL = 6;
export const FORK_AT = 2000;

export const GUARD_RADIUS = 19.5;
export const GUARD_AXIS_Y = 0;
export const BARRIER_MARGIN = 1.8;
export const CORRIDOR_HALF_X = 13.0;
export const CORRIDOR_HALF_Y = 9.8;
export const SMALL_CORRIDOR_HALF_Y = 4.0;

export const HANGAR_FLOOR = -0.48;
export const ROOM_HALF = 22;
export const FREIGHT_DEPTH = 3.3;

export const RIVAL_COLORS = ['#ceb166', '#648ed6', '#65bb94'];
export const RIVAL_NAMES = ['Вега', 'Ион', 'Эхо'];

export const ALIAS_ROOTS = [
  'HEX', 'VANTA', 'NOVA', 'SYN', 'GHOST', 'BYTE', 'KRYPT', 'VOID', 'VEX', 'RAZOR',
  'NYX', 'NEON', 'ZERO', 'DRIFT', 'CHROME', 'CIPHER', 'KODE', 'GLITCH', 'SHARD', 'SPECTR', 'NIGHT', 'RIFT',
];
export const ALIAS_TAILS = ['7', '404', 'X', '9', '_77', '-13', '_VX', '_0', '-K', '_99', '_ECHO', '_6', '-RX', '_23'];

export const BASE_REACTION = 2400;

export const REACTION_GUIDES = [
  { title: 'Руководство из подворотни', ticks: 80, price: 150, minLevel: 1 },
  { title: 'Сомнительное руководство', ticks: 180, price: 400, minLevel: 1 },
  { title: 'Руководство для чайников', ticks: 320, price: 900, minLevel: 2 },
  { title: 'Руководство гонщика', ticks: 550, price: 2000, minLevel: 3 },
  { title: 'Руководство из легенд', ticks: 900, price: 4500, minLevel: 5 },
];

export const SHIP_UPGRADES = [
  {
    key: 'engine',
    title: 'Двигатель',
    desc: '+15 км/ч к макс. скорости',
    prices: [200, 450, 850, 1500, 2500],
    minLevels: [1, 1, 1, 3, 5],
  },
  {
    key: 'booster',
    title: 'Форсаж',
    desc: '−2 с к разгону до максимума',
    prices: [180, 400, 750, 1300, 2200],
    minLevels: [1, 1, 1, 3, 5],
  },
  {
    key: 'thrusters',
    title: 'Маневровые сопла',
    desc: '+12% к скорости перестроения',
    prices: [160, 350, 680, 1200, 2000],
    minLevels: [1, 1, 1, 3, 5],
  },
];

export const PILOT_RANKS = [
  { minLevel: 1, title: 'Новичок', badge: 'I' },
  { minLevel: 5, title: 'Пилот орбиты', badge: 'II' },
  { minLevel: 10, title: 'Ас Кюгианун', badge: 'III' },
  { minLevel: 15, title: 'Повелитель трассы', badge: 'IV' },
  { minLevel: 20, title: 'Легенда орбиты', badge: 'V' },
];

export const RACE_MISSIONS = [
  { id: 'first_win', title: 'Первый триумф', desc: 'Победить на Орбите Кюгианун', xp: 100, laints: 120 },
  { id: 'clean_orbit', title: 'Безупречный круг', desc: 'Пройти Орбиту без ударов о бортик', xp: 120, laints: 150 },
  { id: 'overtake_5', title: 'Мастер обгона', desc: 'Обогнать 5 кораблей за один заезд', xp: 110, laints: 140 },
  { id: 'speed_850', title: 'За гранью 850', desc: 'Разогнаться выше 850 км/ч в гонке', xp: 90, laints: 100 },
  { id: 'fork_small', title: 'Палисадники', desc: 'Добраться до Космических палисадников', xp: 100, laints: 120 },
  { id: 'orbit_60', title: 'Марафон Кюгианун', desc: 'Завершить полную орбиту 60 км', xp: 200, laints: 250 },
];

export const REPEATABLE_CONTRACTS = [
  { id: 'star_clean', title: 'Ежедневный: Безупречный пилот', desc: 'Пройти Звёздное шоссе или Развилку без вылетов за границы', target: 1, unit: 'заезд', xp: 165, laints: 220, daily: true },
  { id: 'damaged_top2', title: 'Ежедневный: На честном слове', desc: 'Занять топ-2 на повреждённом корабле (<75% целостности)', target: 1, unit: 'заезд', xp: 185, laints: 250, daily: true },
  { id: 'boost_pads_5', title: 'Ежедневный: Охотник за зарядом', desc: 'Собрать 5 буст-падов за один заезд', target: 1, unit: 'заезд', xp: 150, laints: 190, daily: true },
  { id: 'slipstream_6', title: 'Ежедневный: Воздушный мешок', desc: 'Удерживать слипстрим суммарно 6 с за один заезд', target: 1, unit: 'заезд', xp: 145, laints: 180, daily: true },
  { id: 'win_orbit', title: 'Контракт: Победа', desc: 'Выиграть 1 заезд на Орбите', target: 1, unit: 'побед', xp: 130, laints: 160 },
  { id: 'dist_30', title: 'Контракт: Дистанция', desc: 'Проехать 30 км суммарно', target: 30, unit: 'км', xp: 120, laints: 150 },
  { id: 'overtake_4', title: 'Контракт: Обгоны', desc: 'Обогнать 4 соперника суммарно', target: 4, unit: 'обг.', xp: 110, laints: 140 },
  { id: 'clean_finish', title: 'Контракт: Чистота', desc: 'Финишировать без ударов о бортик', target: 1, unit: 'заезд', xp: 125, laints: 155 },
  { id: 'races_2', title: 'Контракт: Серия', desc: 'Завершить 2 любых заезда', target: 2, unit: 'заезда', xp: 115, laints: 145 },
  { id: 'speed_820', title: 'Контракт: Скорость', desc: 'Разогнаться выше 820 км/ч в заезде', target: 1, unit: 'раз', xp: 105, laints: 130 },
];

export const SHIP_SKINS = [
  {
    id: 'default',
    title: 'Самосбор (база)',
    desc: 'Заводская эмаль и бирюзовый шлейф',
    price: 0,
    minLevel: 1,
    hullTint: null,
    nozzle: '#a8fff3',
    trailCore: '134,255,240',
    trailGlow: '34,235,213',
    swatch: 'linear-gradient(135deg,#6f7480,#22ebd5)',
  },
  {
    id: 'kit_vega',
    title: 'Самосбор: Вега',
    desc: 'Золотой корпус, широкие винглеты и янтарные сопла',
    price: 850,
    minLevel: 2,
    bodyKit: 0,
    hullTint: '#d6a238',
    nozzle: '#ffe08a',
    trailCore: '255,228,136',
    trailGlow: '245,168,36',
    swatch: 'linear-gradient(135deg,#3d2a0b,#d6a238 55%,#ffda6b)',
  },
  {
    id: 'kit_ion',
    title: 'Самосбор: Ион',
    desc: 'Кобальтовый перехватчик, киль, канарды и ледяные сопла',
    price: 1200,
    minLevel: 3,
    bodyKit: 1,
    hullTint: '#3474e0',
    nozzle: '#9ceeff',
    trailCore: '156,238,255',
    trailGlow: '52,156,255',
    swatch: 'linear-gradient(135deg,#0c1e45,#2c6de0 55%,#5ce8ff)',
  },
  {
    id: 'kit_echo',
    title: 'Самосбор: Эхо',
    desc: 'Изумрудный корпус, двойной V-хвост и мятные сопла',
    price: 1500,
    minLevel: 4,
    bodyKit: 2,
    hullTint: '#29ab77',
    nozzle: '#9bffd4',
    trailCore: '155,255,212',
    trailGlow: '36,216,138',
    swatch: 'linear-gradient(135deg,#0a2b20,#24a876 55%,#4dffaa)',
  },
  {
    id: 'sportik_dark',
    title: 'Спортик: Ночь',
    desc: 'Тёмный графитовый скин для Спортика',
    price: 950,
    minLevel: 1,
    bayId: 'beta-1',
    nozzle: '#67e8f9',
    trailCore: '160,210,255',
    trailGlow: '80,140,220',
    swatch: 'linear-gradient(135deg,#121620,#3b4558 55%,#67e8f9)',
  },
];

export const PILOT_SKINS = [
  {
    id: 'default',
    title: 'Стандарт Rill',
    desc: 'Красный костюм пилота',
    price: 0,
    minLevel: 1,
    model: 'red',
    tint: null,
    swatch: 'linear-gradient(135deg,#2a1016,#b91c1c)',
  },
  {
    id: 'black',
    title: 'Чёрный тактик',
    desc: 'Чёрная модель пилота',
    price: 450,
    minLevel: 1,
    model: 'black',
    tint: null,
    swatch: 'linear-gradient(135deg,#0d0f14,#2d3340)',
  },
];

export const HANGAR_LIGHTS = {
  orbit: {
    dark: '#070504',
    wall: '#0e0c0a',
    floor: '#15120f',
    edge: '#c83b09',
    core: '#ff4500',
    strip: '#ffac84',
  },
  star: {
    dark: '#03070b',
    wall: '#081017',
    floor: '#0d161d',
    edge: '#20b776',
    core: '#41ffa7',
    strip: '#b4ffe0',
  },
  duel: {
    dark: '#080502',
    wall: '#120b05',
    floor: '#181009',
    edge: '#e4ad32',
    core: '#ffb830',
    strip: '#ffe49e',
  },
};

export const WALL_PAINT = {
  '#27282e': '#0d0e13',
  '#18191d': '#07080c',
  '#38373a': '#1a1b22',
};

export const HANGAR_SHIP_PROFILES = Object.freeze({
  alpha: Object.freeze({ id: 'alpha', title: 'Универсал', massTons: 15, maxKmhBonus: 0, accelDelta: 0, maneuverMult: 1, impactResist: 1, slipstreamBonus: 0.03 }),
  beta: Object.freeze({ id: 'beta', title: 'Перехватчик', massTons: 13, maxKmhBonus: -15, accelDelta: -4, maneuverMult: 1.15, impactResist: 1, slipstreamBonus: 0 }),
  gamma: Object.freeze({ id: 'gamma', title: 'Спринтер', massTons: 14, maxKmhBonus: 30, accelDelta: 2, maneuverMult: 0.95, impactResist: 1, slipstreamBonus: 0 }),
  delta: Object.freeze({ id: 'delta', title: 'Тяжеловес', massTons: 19, maxKmhBonus: -10, accelDelta: 3, maneuverMult: 0.92, impactResist: 0.5, slipstreamBonus: 0 }),
});

export const HANGAR_SECTORS = [
  { id: 'alpha', title: 'Альфа', short: 'АЛЬФА', code: 'α', accent: '#ff3366', gridX: 0, gridY: 0 },
  { id: 'beta', title: 'Бета', short: 'БЕТА', code: 'β', accent: '#3b82f6', gridX: 1, gridY: 0 },
  { id: 'gamma', title: 'Гамма', short: 'ГАММА', code: 'γ', accent: '#10b981', gridX: 0, gridY: 1 },
  { id: 'delta', title: 'Дельта', short: 'ДЕЛЬТА', code: 'δ', accent: '#f59e0b', gridX: 1, gridY: 1 },
];

export const HANGAR_BAYS = HANGAR_SECTORS.flatMap((sector, sectorIndex) =>
  Array.from({ length: 25 }, (_, idx) => {
    const num = idx + 1;
    const row = Math.floor(idx / 5);
    const col = idx % 5;
    const id = `${sector.id}-${num}`;
    const isStarter = id === 'alpha-1';
    const profile = HANGAR_SHIP_PROFILES[sector.id];
    return Object.freeze({
      id,
      sectorIndex,
      sectorId: sector.id,
      sectorTitle: sector.title,
      sectorShort: sector.short,
      sectorCode: sector.code,
      accent: sector.accent,
      profile,
      num,
      row,
      col,
      label: `${sector.title} ${num}`,
      upperLabel: `${sector.short} ${num}`,
      isStarter,
      isPlaceholder: !isStarter,
      shipTitle: isStarter
        ? 'Самосбор MK.I'
        : id === 'alpha-2'
          ? 'Звёздное Копьё'
          : id === 'alpha-3'
            ? 'Тень'
            : id === 'beta-1'
              ? 'Спортик'
              : `Прототип ${sector.title}-${num}`,
      modelHeading: isStarter
        ? 'САМОСБОР <i>MK.I</i>'
        : id === 'alpha-2'
          ? 'ЗВЁЗДНОЕ КОПЬЁ'
          : id === 'alpha-3'
            ? 'ТЕНЬ'
            : id === 'beta-1'
              ? 'СПОРТИК'
              : `ПРОТОТИП <i>${sector.short}-${num}</i>`,
    });
  })
);

const HANGAR_BAY_MAP = new Map(HANGAR_BAYS.map((b) => [b.id, b]));

export function getHangarBay(id) {
  return HANGAR_BAY_MAP.get(id) || HANGAR_BAYS[0];
}

