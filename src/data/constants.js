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
