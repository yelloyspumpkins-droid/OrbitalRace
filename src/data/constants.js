export const FILE_KEY = 'orbital-races-v2';

export const VALID_RACE_LENGTHS = [10000, 60000, 20000, 30000, 15000];

export const LANE = 8;
export const LEVEL = 6;
export const FORK_AT = 2000;

export const GUARD_RADIUS = 19.5;
export const GUARD_AXIS_Y = 0;
export const BARRIER_MARGIN = 1.8;
export const CORRIDOR_HALF_X = 17.2;
export const CORRIDOR_HALF_Y = 13.5;
export const SMALL_CORRIDOR_HALF_Y = 5.5;

export const HANGAR_FLOOR = -0.48;
export const ROOM_HALF = 27;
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
    id: 'neon_cyan',
    title: 'Неон-Циан',
    desc: 'Холодный бирюзовый корпус и плазменный след',
    price: 350,
    minLevel: 1,
    hullTint: '#1ee8ff',
    nozzle: '#6ef6ff',
    trailCore: '110,248,255',
    trailGlow: '0,196,255',
    swatch: 'linear-gradient(135deg,#093b4f,#00e5ff)',
  },
  {
    id: 'crimson_fury',
    title: 'Алый импульс',
    desc: 'Рубиново-малиновая броня и огненный шлейф',
    price: 600,
    minLevel: 2,
    hullTint: '#ff2468',
    nozzle: '#ff8ab0',
    trailCore: '255,140,185',
    trailGlow: '255,24,96',
    swatch: 'linear-gradient(135deg,#4d0a20,#ff176b)',
  },
  {
    id: 'stealth_gold',
    title: 'Чёрное золото',
    desc: 'Тёмный карбон и золотой шлейф чемпиона',
    price: 1100,
    minLevel: 3,
    hullTint: '#f5b82e',
    nozzle: '#ffe680',
    trailCore: '255,232,128',
    trailGlow: '245,158,11',
    swatch: 'linear-gradient(135deg,#1b1710,#f5b82e)',
  },
  {
    id: 'cyber_holo',
    title: 'Кибер-голограмма',
    desc: 'Ультрафиолетовый перелив и неоновый шлейф',
    price: 1800,
    minLevel: 5,
    hullTint: '#b44cff',
    nozzle: '#e2a8ff',
    trailCore: '226,168,255',
    trailGlow: '168,56,255',
    swatch: 'linear-gradient(135deg,#250f4f,#c04cff 55%,#22e6ff)',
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
];

export const PILOT_SKINS = [
  {
    id: 'default',
    title: 'Стандарт Rill',
    desc: 'Классический комбез пилота',
    price: 0,
    minLevel: 1,
    tint: null,
    swatch: 'linear-gradient(135deg,#3a3846,#8d8a9c)',
  },
  {
    id: 'cobalt',
    title: 'Кобальт-визор',
    desc: 'Синий кибер-костюм',
    price: 300,
    minLevel: 1,
    tint: '#2b82ff',
    swatch: 'linear-gradient(135deg,#0f264f,#38bdf8)',
  },
  {
    id: 'crimson',
    title: 'Алый неон',
    desc: 'Гоночная экипировка Кюгианун',
    price: 550,
    minLevel: 2,
    tint: '#ff176b',
    swatch: 'linear-gradient(135deg,#470b22,#ff2a78)',
  },
  {
    id: 'gold',
    title: 'Золотой ас',
    desc: 'Элитный костюм лидера орбиты',
    price: 1200,
    minLevel: 4,
    tint: '#f5b82e',
    swatch: 'linear-gradient(135deg,#3b2808,#fbbf24)',
  },
];

export const HANGAR_LIGHTS = {
  orbit: {
    dark: '#100d08',
    wall: '#1b1812',
    floor: '#1c1814',
    edge: '#c83b09',
    core: '#ff4500',
    strip: '#ffac84',
  },
  star: {
    dark: '#060d14',
    wall: '#101b23',
    floor: '#101c23',
    edge: '#20b776',
    core: '#41ffa7',
    strip: '#b4ffe0',
  },
};

export const WALL_PAINT = {
  '#27282e': '#13151b',
  '#18191d': '#0d0f15',
  '#38373a': '#24252d',
};
