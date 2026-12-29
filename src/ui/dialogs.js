import { clamp } from '../core/math.js';
import { save } from '../core/storage.js';
import { state } from '../core/state.js';
import {
  REACTION_GUIDES,
  SHIP_UPGRADES,
  RACE_MISSIONS,
  SHIP_SKINS,
  PILOT_SKINS,
  HANGAR_SECTORS,
  HANGAR_BAYS,
  getHangarBay,
} from '../data/constants.js';
import { MARKET_SHELVES } from '../data/marketShelves.js';
import {
  laintWallet,
  xpForLevel,
  pilotRank,
  milestoneBonusLabel,
  difficultyRewardMult,
  buyOrEquipSkin,
  activeContract,
  exportSaveData,
  importSaveData,
  isHangarBayUnlocked,
  useHangarKey,
  awardRaceXp,
  reactionTicks,
  playerStats,
  upgradeShip,
  secondsText,
  moneyText,
  formatRaceTime,
  recordBestTime,
  purchaseGuide,
  studyGuide,
  awardLaints,
  openRewardBox,
  equippedShipSkin,
  getShipDamage,
  getShipIntegrity,
  repairShipCost,
  repairShip,
  partDamageBreakdown,
  rotateContract,
} from '../game/economy.js';
import { $, modal, hideDialog, closeSettings, setCleanScreen, releaseGas, currentBaseBayId, focusBaseOnBay } from './dom.js';
import { snap, restartRace, garage, assignRivalNames } from '../game/simulation.js';
import { cameraAt, paint } from '../render/engine3d.js';
import { pilot, ship } from '../render/models.js';
import { drawHangarMap, focusHangarBay, focusHangarSector, pickHangarBayAtClient, clampHangarCamera } from '../render/hangarMap.js';
import { photographWinnerLinelead } from '../render/raceScene.js';
import { playPurchaseSfx, playUiClickSfx, playLevelUpSfx } from '../audio/sound.js';

const prizeTrophySvg = `<svg viewBox="0 0 210 205" role="img" aria-label="Неоновый кубок из линий" fill="none" stroke-linecap="round" stroke-linejoin="round">
 <g stroke="currentColor" stroke-width="2.8"><path d="M66 31 H144 L139 91 Q132 121 105 129 Q78 121 71 91 Z"/>
 <path d="M66 44 H41 Q30 44 35 64 Q42 90 77 96"/><path d="M144 44 H169 Q180 44 175 64 Q168 90 133 96"/>
 <path d="M105 128 V159 M80 163 H130 L136 180 H74 Z M69 187 H141"/>
 <path d="M81 43 H129 M80 57 L76 85 M131 57 L134 85" stroke-opacity=".4"/>
 <path d="M105 54 l6 15 16 1 -12 10 4 16 -14 -9 -14 9 4 -16 -12 -10 16 -1 Z" stroke-width="2.2"/>
 <path d="M24 28 l7 -5 7 5 -7 5 Z M176 111 l5 -7 5 7 -5 7 Z M46 156 l5 -7 5 7 -5 7 Z" stroke="currentColor"/>
 </g><g stroke="currentColor" opacity=".5"><path d="M9 104 H45 M161 151 H197 M14 169 H53 M156 23 H190"/><path d="M57 19 H153 M56 192 H154"/></g></svg>`;

function windowCard(type, title, html) {
  return (
    '<section class="finish-window finish-' +
    type +
    '" aria-label="' +
    title +
    '"><div class="finish-windowbar"><span>◈ ' +
    title +
    '</span><b aria-hidden="true">_ □ ×</b></div><div class="finish-windowbody">' +
    html +
    '</div></section>'
  );
}

const skinPreviewCache = new Map();

function skinPreviewUrl(kind, skinId) {
  const bayId = currentBaseBayId();
  const key = `${kind}:${skinId}:${bayId}`;
  if (skinPreviewCache.has(key)) return skinPreviewCache.get(key);
  const prevEquipped = laintWallet.equipped[kind];
  const saved = [
    state.ctx,
    state.W,
    state.H,
    state.camera,
    state.fx,
    state.fy,
    state.focal,
    state.faces,
    state.meshes,
    state.glints,
    state.displayOffset,
    state.modelTransform,
  ];
  try {
    laintWallet.equipped[kind] = skinId;
    const w = 320;
    const h = 200;
    const surf = document.createElement('canvas');
    surf.width = w;
    surf.height = h;
    const g = surf.getContext('2d');
    g.clearRect(0, 0, w, h);
    state.ctx = g;
    state.W = w;
    state.H = h;
    state.faces = [];
    state.meshes = [];
    state.glints = [];
    state.displayOffset = [0, 0, 0];
    if (kind === 'ship') {
      const origin = [0, 0.35, 0];
      const previewBay = SHIP_SKINS.find((s) => s.id === skinId)?.bayId || bayId;
      state.modelTransform = { origin, scale: 1.24 };
      cameraAt(origin, 6.4, -Math.PI + 0.45, 0.3, w * 0.5, h * 0.52, Math.min(h * 1.18, w * 1.18));
      ship(origin, 1, 0, 0, 0, previewBay);
    } else {
      state.modelTransform = null;
      cameraAt([0, 2.25, 0], 7.6, -Math.PI + 0.32, 0.14, w * 0.5, h * 0.52, Math.min(h * 1.73, w * 2.9));
      pilot([0, 0, 0]);
    }
    paint();
    const url = surf.toDataURL('image/png');
    skinPreviewCache.set(key, url);
    return url;
  } catch {
    return '';
  } finally {
    laintWallet.equipped[kind] = prevEquipped;
    [
      state.ctx,
      state.W,
      state.H,
      state.camera,
      state.fx,
      state.fy,
      state.focal,
      state.faces,
      state.meshes,
      state.glints,
      state.displayOffset,
      state.modelTransform,
    ] = saved;
  }
}

const UPGRADE_IMAGES = {
  engine: [
    './assets/images/upgrades/engine-1.png',
    './assets/images/upgrades/engine-2.png',
    './assets/images/upgrades/engine-3.png',
    './assets/images/upgrades/engine-4.png',
    './assets/images/upgrades/engine-5.png',
  ],
  booster: [
    './assets/images/upgrades/booster-1.png',
    './assets/images/upgrades/booster-2.png',
    './assets/images/upgrades/booster-3.png',
    './assets/images/upgrades/booster-4.png',
    './assets/images/upgrades/booster-5.png',
  ],
  thrusters: [
    './assets/images/upgrades/thrusters-1.png',
    './assets/images/upgrades/thrusters-2.png',
    './assets/images/upgrades/thrusters-3.png',
    './assets/images/upgrades/thrusters-4.png',
    './assets/images/upgrades/thrusters-5.png',
  ],
};

export function showGuideShop(tab = 'ship') {
  const isShip = tab === 'ship';
  const isPilot = tab === 'pilot';
  const isSkins = tab === 'skins';
  const renderSkinCards = (kind, list, tag) =>
    list
      .map((s) => {
        const owned = laintWallet.skins[kind].includes(s.id);
        const equipped = laintWallet.equipped[kind] === s.id;
        const minLvl = s.minLevel ?? 1;
        const locked = !owned && laintWallet.level < minLvl;
        const cantAfford = !owned && laintWallet.balance < s.price;
        const btnCls = equipped ? ' isEquipped' : locked ? ' isLocked' : '';
        const btnLabel = equipped
          ? 'НАДЕТО'
          : owned
            ? 'НАДЕТЬ'
            : locked
              ? 'Ур. ' + minLvl
              : '<span class="laint-chip" aria-hidden="true"></span>' + moneyText(s.price);
        const previewUrl = skinPreviewUrl(kind, s.id);
        const previewHtml = previewUrl
          ? '<div class="skinPreviewWrap"><img class="skinPreviewImg" src="' +
            previewUrl +
            '" alt="' +
            s.title +
            '"><span>' +
            tag +
            '</span></div>'
          : '<div class="skinSwatch" style="background:' + s.swatch + '"><span>' + tag + '</span></div>';
        return (
          '<article class="shopCard">' +
          '<div class="shopCardHead"><h3>' +
          s.title +
          '</h3><p>' +
          s.desc +
          '</p></div>' +
          previewHtml +
          '<div class="shopCardFoot"><span class="shopCardMeta">' +
          (owned ? (equipped ? 'Активный скин' : 'В коллекции') : tag) +
          '</span><button type="button" class="shopBuyBtn' +
          btnCls +
          '" data-skin-kind="' +
          kind +
          '" data-skin-id="' +
          s.id +
          '" ' +
          (equipped || locked || cantAfford ? 'disabled' : '') +
          '>' +
          btnLabel +
          '</button></div></article>'
        );
      })
      .join('');

  const cards = isShip
    ? SHIP_UPGRADES.map((spec) => {
        const lvl = laintWallet.upgrades[spec.key] ?? 0;
        const maxed = lvl >= spec.prices.length;
        const price = maxed ? 0 : spec.prices[lvl];
        const minLvl = maxed ? 1 : (spec.minLevels?.[lvl] ?? 1);
        const locked = !maxed && laintWallet.level < minLvl;
        const tierImg = UPGRADE_IMAGES[spec.key]?.[Math.min(4, lvl)] || '';
        return (
          '<article class="shopCard">' +
          '<div class="shopCardHead"><h3>' +
          spec.title +
          '</h3><p>' +
          spec.desc +
          '</p></div>' +
          '<div class="shopCardArt">' +
          '<img class="shopCardArtImg" src="' +
          tierImg +
          '" alt="' +
          spec.title +
          '"></div>' +
          '<div class="shopCardFoot"><span class="shopCardMeta">Уровень ' +
          lvl +
          ' / ' +
          spec.prices.length +
          '</span><button type="button" class="shopBuyBtn' +
          (locked ? ' isLocked' : '') +
          '" data-upgrade="' +
          spec.key +
          '" ' +
          (maxed || locked || laintWallet.balance < price ? 'disabled' : '') +
          '>' +
          (maxed
            ? 'МАКС'
            : locked
              ? 'Ур. ' + minLvl
              : '<span class="laint-chip" aria-hidden="true"></span>' + moneyText(price)) +
          '</button></div></article>'
        );
      }).join('')
    : isPilot
      ? REACTION_GUIDES.map((g, i) => {
          const minLvl = g.minLevel ?? 1;
          const locked = laintWallet.level < minLvl;
          return (
            '<article class="shopCard">' +
            '<div class="shopCardHead"><h3>' +
            g.title +
            '</h3><p>Реакция −' +
            secondsText(g.ticks) +
            '</p></div>' +
            '<div class="shopCardArt art-guide" role="img" aria-label="' +
            g.title +
            '"></div>' +
            '<div class="shopCardFoot"><span class="shopCardMeta">В наличии: ' +
            laintWallet.guides[i] +
            '</span><button type="button" class="shopBuyBtn' +
            (locked ? ' isLocked' : '') +
            '" data-buy="' +
            i +
            '" ' +
            (locked || laintWallet.balance < g.price ? 'disabled' : '') +
            ' aria-label="Купить: ' +
            g.title +
            ', ' +
            moneyText(g.price) +
            ' лайнтов">' +
            (locked ? 'Ур. ' + minLvl : '<span class="laint-chip" aria-hidden="true"></span>' + moneyText(g.price)) +
            '</button></div></article>'
          );
        }).join('')
      : renderSkinCards('ship', SHIP_SKINS, 'ЛАЙНЛИД') + renderSkinCards('pilot', PILOT_SKINS, 'ПИЛОТ');

  const crumbParts = isShip ? ['ЛАЙНЛИД', 'УЛУЧШЕНИЯ'] : isPilot ? ['ПИЛОТ', 'РУКОВОДСТВА'] : ['СКИНЫ'];
  const crumbsHtml = crumbParts
    .map((p) => '<span class="shopCrumbSep" aria-hidden="true">&gt;</span><span class="shopCrumb">' + p + '</span>')
    .join('');

  $('panel').classList.add('shopModal');
  modal(
    '<div class="shopShell">' +
      '<div class="shopTop">' +
      '<button type="button" id="shopBack" aria-label="Назад">‹</button>' +
      '<div class="shopCrumbs" aria-label="Раздел магазина"><h2>МАГАЗИН</h2>' +
      crumbsHtml +
      '</div>' +
      '<div class="shopWallet"><span class="laint-chip" aria-hidden="true"></span><b>' +
      moneyText(laintWallet.balance) +
      '</b></div>' +
      '</div>' +
      '<div class="shopBody">' +
      '<nav class="shopTabs" aria-label="Разделы магазина">' +
      '<button type="button" data-shop-tab="ship" aria-pressed="' +
      isShip +
      '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 2 20 19 14.5 16.5 12 21 9.5 16.5 4 19Z"/></svg><span>Лайнлид</span></button>' +
      '<button type="button" data-shop-tab="pilot" aria-pressed="' +
      isPilot +
      '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg><span>Пилот</span></button>' +
      '<button type="button" data-shop-tab="skins" aria-pressed="' +
      isSkins +
      '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zm0 9l8-4.5M12 12v9M12 12L4 7.5"/></svg><span>Скины</span></button>' +
      '</nav>' +
      '<div id="guideShelf" class="shopRail" role="region" aria-label="Витрина товаров">' +
      cards +
      '</div></div></div>',
    false
  );
  $('shopBack').onclick = () => {
    playUiClickSfx();
    hideDialog();
  };
  $('content').querySelector('.shopTabs').onclick = (e) => {
    const btn = e.target.closest('[data-shop-tab]:enabled');
    if (btn) {
      playUiClickSfx();
      showGuideShop(btn.dataset.shopTab);
    }
  };
  const shelf = $('guideShelf');
  shelf.onclick = (e) => {
    const buyBtn = e.target.closest('[data-buy]');
    if (buyBtn && purchaseGuide(Number(buyBtn.dataset.buy))) {
      playPurchaseSfx();
      showGuideShop('pilot');
      return;
    }
    const upBtn = e.target.closest('[data-upgrade]');
    if (upBtn && upgradeShip(upBtn.dataset.upgrade)) {
      playPurchaseSfx();
      showGuideShop('ship');
      return;
    }
    const skinBtn = e.target.closest('[data-skin-id]');
    if (skinBtn && buyOrEquipSkin(skinBtn.dataset.skinKind, skinBtn.dataset.skinId)) {
      playPurchaseSfx();
      showGuideShop('skins');
    }
  };
  shelf.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        shelf.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );
}

function attachGuideInventory() {
  const list = document.createElement('section');
  list.className = 'guideInventory';
  const owned = REACTION_GUIDES.map((g, i) =>
    laintWallet.guides[i]
      ? '<div class="guideItem"><div><b>' +
        g.title +
        ' ×' +
        laintWallet.guides[i] +
        '</b><small>' +
        secondsText(reactionTicks()) +
        ' → ' +
        secondsText(Math.max(0, reactionTicks() - g.ticks)) +
        '</small></div><button data-study="' +
        i +
        '" ' +
        (reactionTicks() ? '' : 'disabled') +
        '>Применить</button></div>'
      : ''
  ).join('');
  list.innerHTML = '<h3>Руководства по скорости</h3>' + (owned || '<p>Пока нет руководств.</p>');
  list.onclick = (e) => {
    const button = e.target.closest('[data-study]');
    if (button && studyGuide(Number(button.dataset.study))) tuning('pilot');
  };
  $('content').append(list);
}

export function showPilotStats() {
  state.pilotView = null;
  const st = laintWallet.stats || {};
  const races = st.races || 0;
  const wins = st.wins || 0;
  const winRate = races > 0 ? Math.round((wins / races) * 100) : 0;
  const rank = pilotRank(laintWallet.level);
  const rows = [
    ['Ранг пилота', `${rank.title} · Ур. ${laintWallet.level}`],
    ['Всего заездов', String(races)],
    ['Побед (1 место)', `${wins} (${winRate}%)`],
    ['Макс. скорость', `${st.maxKmh || 0} км/ч`],
    ['Суммарный пробег', `${Number(st.totalKm || 0).toFixed(1)} км`],
    ['Всего обгонов', String(st.totalOvertakes || 0)],
    ['Чистых финишей', String(st.cleanFinishes || 0)],
  ];
  modal(
    '<small>ПРОФИЛЬ КАРЬЕРЫ</small><h2>Статистика Rill</h2><p>Сводка всех вылетов на орбите Кюгианун и Звездной трассе.</p><dl class="specs">' +
      rows.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join('') +
      '</dl><div class="row" style="margin-top:16px"><button type="button" class="primary" id="pilotStatsBack">Назад к пилоту</button></div>'
  );
  $('pilotStatsBack').onclick = () => {
    playUiClickSfx();
    tuning('pilot');
  };
}

function openPilotPreview() {
  const surface = document.createElement('canvas');
  surface.id = 'pilotPortrait';
  surface.tabIndex = 0;
  surface.setAttribute('aria-label', 'Модель Rill. Вращение мышью, касанием или клавишами со стрелками.');
  const content = $('content');
  const info = document.createElement('div');
  info.className = 'pilotInfo';
  while (content.firstChild) info.append(content.firstChild);
  const actions = document.createElement('div');
  actions.className = 'pilotActions';
  const statsBtn = document.createElement('button');
  statsBtn.type = 'button';
  statsBtn.id = 'pilotStatsBtn';
  statsBtn.className = 'pilotStatsBtn';
  statsBtn.textContent = 'Статистика';
  statsBtn.onclick = () => {
    playUiClickSfx();
    showPilotStats();
  };
  const skins = document.createElement('button');
  skins.type = 'button';
  skins.className = 'pilotSkins';
  skins.textContent = 'Скины';
  skins.onclick = () => {
    playUiClickSfx();
    showGuideShop('skins');
  };
  actions.append(statsBtn, skins);
  content.append(info, surface, actions);
  const view = (state.pilotView = { surface, angle: Math.PI - 0.22, tilt: 0.08, dirty: true });
  function rotate(dx, dy) {
    view.angle += dx;
    view.tilt = clamp(view.tilt + dy, -0.55, 0.7);
    view.dirty = true;
  }
  let drag = null;
  surface.onpointerdown = (e) => {
    if (drag || e.button !== 0) return;
    surface.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  surface.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    rotate((e.clientX - drag.x) * 0.012, (e.clientY - drag.y) * 0.009);
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  surface.onpointerup =
    surface.onpointercancel =
    surface.onlostpointercapture =
      (e) => {
        if (drag?.id === e.pointerId) drag = null;
      };
  surface.onkeydown = (e) => {
    const step = { ArrowLeft: [-0.16, 0], ArrowRight: [0.16, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
    if (step) {
      e.preventDefault();
      e.stopPropagation();
      rotate(...step);
    }
  };
}

export function drawPilotPreview() {
  if (!state.pilotView) return;
  const { surface, angle, tilt, dirty } = state.pilotView;
  if (!$('panel').open || !surface.isConnected) {
    state.pilotView = null;
    return;
  }
  const w = surface.clientWidth;
  const h = surface.clientHeight;
  if (!w || !h) return;
  const density = Math.min(devicePixelRatio || 1, 2);
  const bw = Math.round(w * density);
  const bh = Math.round(h * density);
  if (!dirty && surface.width === bw && surface.height === bh) return;
  const saved = [
    state.ctx,
    state.W,
    state.H,
    state.camera,
    state.fx,
    state.fy,
    state.focal,
    state.faces,
    state.glints,
    state.displayOffset,
    state.modelTransform,
  ];
  try {
    surface.width = bw;
    surface.height = bh;
    state.ctx = surface.getContext('2d');
    state.ctx.setTransform(density, 0, 0, density, 0, 0);
    state.W = w;
    state.H = h;
    state.faces = [];
    state.meshes = [];
    state.glints = [];
    state.displayOffset = [0, 0, 0];
    state.modelTransform = null;
    cameraAt([0, 1.75, 0], 10.2, angle, tilt, w * 0.5, h * 0.5, Math.min(h * 1.73, w * 2.9));
    pilot([0, 0, 0]);
    paint();
    state.pilotView.dirty = false;
  } finally {
    [
      state.ctx,
      state.W,
      state.H,
      state.camera,
      state.fx,
      state.fy,
      state.focal,
      state.faces,
      state.glints,
      state.displayOffset,
      state.modelTransform,
    ] = saved;
  }
}

function openShipShowcase(bayId) {
  const content = $('content');
  const info = document.createElement('div');
  info.className = 'shipInfo';
  while (content.firstChild) info.append(content.firstChild);

  const modsCol = document.createElement('aside');
  modsCol.className = 'shipModsCol';
  modsCol.setAttribute('aria-label', 'Модификации лайнлида');
  const skin = equippedShipSkin();
  const modCards = [
    ...SHIP_UPGRADES.map((spec) => {
      const lvl = laintWallet.upgrades[spec.key] ?? 0;
      const tierImg = UPGRADE_IMAGES[spec.key]?.[Math.max(0, lvl - 1)] || '';
      return (
        '<button type="button" class="shipModCard" data-mod-tab="ship">' +
        '<span class="shipModArt" aria-hidden="true"><img class="shipModArtImg" src="' +
        tierImg +
        '" alt=""></span>' +
        '<span class="shipModText"><strong>' +
        spec.title +
        '</strong></span></button>'
      );
    }),
    '<button type="button" class="shipModCard" data-mod-tab="skins">' +
      '<span class="shipModArt shipModSwatch" style="background:' +
      skin.swatch +
      '" aria-hidden="true"></span>' +
      '<span class="shipModText"><strong>Покрытие</strong></span></button>',
  ];
  modsCol.innerHTML = '<h3>Модификации</h3><div class="shipModsList">' + modCards.join('') + '</div>';
  modsCol.onclick = (e) => {
    const card = e.target.closest('[data-mod-tab]');
    if (!card) return;
    playUiClickSfx();
    showGuideShop(card.dataset.modTab);
  };

  const surface = document.createElement('canvas');
  surface.id = 'shipPortrait';
  surface.tabIndex = 0;
  surface.setAttribute('aria-label', 'Модель лайнлида. Вращение во все стороны мышью, касанием или клавишами со стрелками.');
  const view = (state.shipView = { surface, bayId, angle: -Math.PI + 0.35, tilt: 0.28, dirty: true });
  function rotate(dx, dy) {
    view.angle += dx;
    view.tilt = clamp(view.tilt + dy, -Math.PI * 0.48, Math.PI * 0.48);
    view.dirty = true;
  }
  let drag = null;
  surface.onpointerdown = (e) => {
    if (drag || e.button !== 0) return;
    surface.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  surface.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    rotate((e.clientX - drag.x) * 0.012, (e.clientY - drag.y) * 0.01);
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  surface.onpointerup =
    surface.onpointercancel =
    surface.onlostpointercapture =
      (e) => {
        if (drag?.id === e.pointerId) drag = null;
      };
  surface.onkeydown = (e) => {
    const step = { ArrowLeft: [-0.18, 0], ArrowRight: [0.18, 0], ArrowUp: [0, -0.14], ArrowDown: [0, 0.14] }[e.key];
    if (step) {
      e.preventDefault();
      e.stopPropagation();
      rotate(...step);
    }
  };

  content.append(modsCol, surface, info);
}

export function drawShipPreview() {
  if (!state.shipView) return;
  const { surface, bayId, angle, tilt, dirty } = state.shipView;
  if (!$('panel').open || !surface.isConnected) {
    state.shipView = null;
    return;
  }
  const w = surface.clientWidth;
  const h = surface.clientHeight;
  if (!w || !h) return;
  const density = Math.min(devicePixelRatio || 1, 2);
  const bw = Math.max(1, Math.round(w * density));
  const bh = Math.max(1, Math.round(h * density));
  if (!dirty && surface.width === bw && surface.height === bh) return;
  const saved = [
    state.ctx,
    state.W,
    state.H,
    state.camera,
    state.fx,
    state.fy,
    state.focal,
    state.faces,
    state.glints,
    state.displayOffset,
    state.modelTransform,
  ];
  try {
    surface.width = bw;
    surface.height = bh;
    state.ctx = surface.getContext('2d');
    state.ctx.setTransform(density, 0, 0, density, 0, 0);
    state.W = w;
    state.H = h;
    state.faces = [];
    state.meshes = [];
    state.glints = [];
    state.displayOffset = [0, 0, 0];
    const origin = [0, 0.35, 0];
    state.modelTransform = { origin, scale: 1.24 };
    cameraAt([0, 0.35, 0], 9.5, angle, tilt, w * 0.5, h * 0.5, Math.min(h * 1.18, w * 1.18));
    ship(origin, 1, 0, 0, 0, bayId);
    paint();
    state.shipView.dirty = false;
  } finally {
    [
      state.ctx,
      state.W,
      state.H,
      state.camera,
      state.fx,
      state.fy,
      state.focal,
      state.faces,
      state.glints,
      state.displayOffset,
      state.modelTransform,
    ] = saved;
  }
}

export function drawDamagePreview() {
  if (!state.damageView) return;
  const { surface, bayId, angle, tilt, dirty } = state.damageView;
  if (!$('panel').open || !surface.isConnected) {
    state.damageView = null;
    return;
  }
  const w = surface.clientWidth;
  const h = surface.clientHeight;
  if (!w || !h) return;
  const density = Math.min(devicePixelRatio || 1, 2);
  const bw = Math.round(w * density);
  const bh = Math.round(h * density);
  if (!dirty && surface.width === bw && surface.height === bh) return;
  const saved = [
    state.ctx,
    state.W,
    state.H,
    state.camera,
    state.fx,
    state.fy,
    state.focal,
    state.faces,
    state.glints,
    state.displayOffset,
    state.modelTransform,
  ];
  try {
    surface.width = bw;
    surface.height = bh;
    state.ctx = surface.getContext('2d');
    state.ctx.setTransform(density, 0, 0, density, 0, 0);
    state.W = w;
    state.H = h;
    state.faces = [];
    state.meshes = [];
    state.glints = [];
    state.displayOffset = [0, 0, 0];
    const origin = [0, 0.35, 0];
    state.modelTransform = { origin, scale: 1.24 };
    cameraAt([0, 0.35, 0], 9.2, angle, tilt, w * 0.5, h * 0.5, Math.min(h * 1.18, w * 1.18));
    ship(origin, 1, 0, 0, 0, bayId);
    paint();
    state.damageView.dirty = false;
  } finally {
    [
      state.ctx,
      state.W,
      state.H,
      state.camera,
      state.fx,
      state.fy,
      state.focal,
      state.faces,
      state.glints,
      state.displayOffset,
      state.modelTransform,
    ] = saved;
  }
}

export function openDamageReport({ bayId = currentBaseBayId(), fromRace = true, blocked = false, doneLabel = null, onDone = garage } = {}) {
  $('panel').classList.remove('finish', 'spamFinish', 'arrivalFinish', 'shopModal', 'ascendModal', 'hangarModal');
  $('panel').style.removeProperty('--finish-sky');
  modal('', false, { win: 'damage' });
  const content = $('content');

  const surface = document.createElement('canvas');
  surface.id = 'damagePortrait';
  surface.tabIndex = 0;
  surface.setAttribute('aria-label', 'Модель лайнлида. Поверните для осмотра повреждений.');
  const view = (state.damageView = { surface, bayId, angle: -Math.PI + 0.38, tilt: 0.28, dirty: true });
  let drag = null;
  surface.onpointerdown = (e) => {
    if (drag || e.button !== 0) return;
    surface.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  surface.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    view.angle += (e.clientX - drag.x) * 0.012;
    view.tilt = clamp(view.tilt + (e.clientY - drag.y) * 0.01, -Math.PI * 0.48, Math.PI * 0.48);
    view.dirty = true;
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  surface.onpointerup = surface.onpointercancel = (e) => {
    if (drag && drag.id === e.pointerId) drag = null;
  };

  const info = document.createElement('div');
  info.className = 'damageInfo';
  const taken = fromRace && state.race?.damageTaken ? state.race.damageTaken : { hull: 0, wings: 0, engine: 0, stabilizers: 0 };

  const renderInfo = () => {
    const d = getShipDamage(bayId);
    const integrity = getShipIntegrity(bayId);
    const cost = repairShipCost(bayId);
    const bay = getHangarBay(bayId);
    const warnClass = integrity <= 10 ? 'crit' : integrity < 80 ? 'mid' : 'ok';
    const warnText =
      integrity <= 10
        ? 'Критическое состояние (≤10%)! Выход на трассу запрещён до ремонта.'
        : integrity < 80
          ? 'Целостность ниже 80%: характеристики снижены. Рекомендуется ремонт.'
          : 'Системы в норме. Лайнлид готов к следующим заездам.';
    const barColor = integrity <= 10 ? '#ef4444' : integrity < 80 ? '#f59e0b' : '#22c55e';
    const breakdown = partDamageBreakdown(bayId);
    const partLossMap = {
      hull: taken.hull || 0,
      wings: taken.wings || 0,
      engine: taken.engine || 0,
      stabilizers: taken.stabilizers || 0,
    };
    const canAfford = laintWallet.balance >= cost;
    const repairLabel =
      integrity >= 100
        ? 'Починен (100%)'
        : !canAfford && integrity <= 10
          ? 'Аварийный ремонт (до 25% · бесплатно)'
          : 'Починить (<span class="laint-chip inlineChip" aria-hidden="true"></span>' + moneyText(cost) + ')';
    info.innerHTML =
      '<small>' +
      (blocked ? 'ДОПУСК ЗАБЛОКИРОВАН' : fromRace ? 'ОСМОТР ПОСЛЕ ЗАЕЗДА' : 'ТЕХОСМОТР') +
      '</small><h2>' +
      (bay.shipTitle || bay.label || 'Лайнлид') +
      '</h2>' +
      '<div class="dmgMeterWrap"><div class="dmgMeterHead"><span>Общая целостность</span><span>' +
      integrity +
      '%</span></div><div class="dmgBar"><div class="dmgBarFill" style="width:' +
      integrity +
      '%;background:' +
      barColor +
      '"></div></div></div>' +
      '<div class="dmgWarn ' +
      warnClass +
      '">' +
      warnText +
      '</div>' +
      '<div class="dmgTableWrap"><table class="dmgTable"><thead><tr><th>Узел</th><th>Сост.</th><th>Влияние</th><th>Ремонт</th></tr></thead><tbody>' +
      breakdown
        .map(
          (r) =>
            '<tr class="dmgPart ' +
            (r.pct <= 35 ? 'crit' : r.pct < 80 ? 'mid' : 'ok') +
            '"><td><b>' +
            r.title +
            '</b>' +
            (partLossMap[r.key] > 0 ? '<small>−' + partLossMap[r.key] + '% заезд</small>' : '') +
            '</td><td><strong>' +
            r.pct +
            '%</strong></td><td><span>' +
            r.impactText +
            '</span></td><td><span>' +
            (r.costShare > 0 ? '<span class="laint-chip inlineChip" aria-hidden="true"></span>' + moneyText(r.costShare) : '—') +
            '</span></td></tr>'
        )
        .join('') +
      '</tbody></table></div>' +
      '<div class="row">' +
      '<button type="button" class="primary" id="damageRepairBtn"' +
      (integrity >= 100 || (!canAfford && integrity > 10) ? ' disabled' : '') +
      '>' +
      repairLabel +
      '</button>' +
      '<button type="button" id="damageToGarage">' +
      (doneLabel || (fromRace ? 'В ангар' : 'Закрыть')) +
      '</button>' +
      '</div>';

    $('damageRepairBtn').onclick = () => {
      repairShip(bayId);
      renderInfo();
    };
    $('damageToGarage').onclick = () => {
      state.damageView = null;
      onDone();
    };
  };

  content.append(surface, info);
  renderInfo();
  drawDamagePreview();
}

function attachShipStoreLink() {
  const box = document.createElement('section');
  box.className = 'guideInventory';
  const summary = SHIP_UPGRADES.map(
    (spec) => spec.title + ': ур. ' + (laintWallet.upgrades[spec.key] ?? 0) + '/' + spec.prices.length
  ).join(' · ');
  const bayId = currentBaseBayId();
  const integrity = getShipIntegrity(bayId);
  const breakdown = partDamageBreakdown(bayId);
  const tableHtml =
    '<div class="dmgTableWrap"><table class="dmgTable"><thead><tr><th>Узел</th><th>Сост.</th><th>Эффект</th><th>Статус</th></tr></thead><tbody>' +
    breakdown
      .map(
        (r) =>
          '<tr class="' +
          (r.pct <= 35 ? 'crit' : r.pct < 80 ? 'mid' : 'ok') +
          '"><td><b>' +
          r.title +
          '</b></td><td><strong>' +
          r.pct +
          '%</strong></td><td><span>' +
          r.impactText +
          '</span></td><td><span>' +
          r.priority +
          '</span></td></tr>'
      )
      .join('') +
    '</tbody></table></div>';
  box.innerHTML =
    '<h3>Улучшения и состояние узлов</h3><p>' +
    summary +
    ' · Целостность: <b>' +
    integrity +
    '%</b>' +
    (integrity < 80 ? ' (снижены характеристики)' : '') +
    '</p>' +
    tableHtml +
    '<div class="row"><button type="button" data-store-ship>В магазин</button>' +
    (integrity < 100 ? '<button type="button" id="shipRepairOpen">Ремонт (' + integrity + '%)</button>' : '') +
    '<button type="button" data-open-hangar>В ангар</button></div>';
  box.onclick = (e) => {
    if (e.target.closest('[data-store-ship]')) showGuideShop('ship');
    if (e.target.closest('#shipRepairOpen')) {
      openDamageReport({ bayId, fromRace: false, onDone: () => tuning('ship', bayId) });
    }
    if (e.target.closest('[data-open-hangar]')) showHangarMap();
  };
  $('content').append(box);
}

function levelMilestone(lvl) {
  if (lvl <= 1) return 'Старт карьеры';
  const bonus = milestoneBonusLabel(lvl);
  return '+' + moneyText(lvl * 100) + ' лайнтов' + (bonus ? ' · ' + bonus : '');
}

export function showMissions() {
  const doneCount = RACE_MISSIONS.filter((m) => laintWallet.missions[m.id]).length;
  const contract = activeContract();
  const cPct = clamp((contract.progress / contract.target) * 100, 0, 100).toFixed(1);
  const swapDisabled = !contract.freeSwap && laintWallet.balance < 25;
  const contractHtml =
    '<div class="contractBox">' +
    '<div class="contractHead"><b>' +
    contract.title +
    '</b><span>+' +
    contract.xp +
    ' XP · +' +
    contract.laints +
    '</span></div>' +
    '<small>' +
    contract.desc +
    ' (' +
    contract.progress +
    ' / ' +
    contract.target +
    ' ' +
    contract.unit +
    ')</small>' +
    '<div class="xpBar"><span class="xpFill" style="width:' +
    cPct +
    '%"></span></div>' +
    '<div class="row" style="margin-top:8px"><button type="button" id="swapContractBtn"' +
    (swapDisabled ? ' disabled' : '') +
    '>' +
    (contract.freeSwap ? 'Сменить контракт (бесплатно)' : 'Сменить контракт (<span class="laint-chip inlineChip" aria-hidden="true"></span>25)') +
    '</button></div>' +
    '</div>';
  const rows = RACE_MISSIONS.map((m) => {
    const done = !!laintWallet.missions[m.id];
    return (
      '<div class="missionItem' +
      (done ? ' done' : '') +
      '"><div><b>' +
      m.title +
      '</b><small>' +
      m.desc +
      '</small></div><span class="missionBadge">' +
      (done ? '✓ Выполнено' : '+' + m.xp + ' XP · +' + m.laints) +
      '</span></div>'
    );
  }).join('');
  modal(
    '<small>ЗАДАНИЯ ПИЛОТА</small><h2>Задания</h2><p>Постоянные достижения: ' +
      doneCount +
      ' из ' +
      RACE_MISSIONS.length +
      '. Ежедневные и сменные контракты обновляются каждый день или вручную.</p>' +
      contractHtml +
      '<section class="missionList">' +
      rows +
      '</section>',
    true
  );
  const swapBtn = $('swapContractBtn');
  if (swapBtn) {
    swapBtn.onclick = () => {
      if (rotateContract()) showMissions();
    };
  }
}

export function showSaveTransfer() {
  const payload = exportSaveData({ wins: state.wins, prefs: state.prefs });
  modal(
    '<small>РЕЗЕРВНАЯ КОПИЯ</small><h2>Сохранение</h2><p>Экспортируйте прогресс (уровень, лайнты, апгрейды, скины, рекорды) в файл или вставьте сохранённый код для переноса.</p>' +
      '<div class="saveBox">' +
      '<div class="row"><button type="button" class="primary" id="saveDownload">Скачать JSON</button><button type="button" id="saveUploadBtn">Загрузить файл</button><input type="file" id="saveFileInput" accept=".json,application/json" hidden></div>' +
      '<textarea id="saveText" aria-label="Код сохранения">' +
      payload +
      '</textarea>' +
      '<div class="row"><button type="button" id="saveApply">Применить код</button></div>' +
      '<div id="saveMsg" class="saveMsg" role="status"></div>' +
      '</div>',
    true
  );
  const msg = $('saveMsg');
  const applyRaw = (raw) => {
    const res = importSaveData(raw);
    if (!res.ok) {
      msg.textContent = 'Ошибка: ' + res.error;
      return;
    }
    if (res.wins !== null) state.wins = res.wins;
    if (res.prefs) {
      Object.assign(state.prefs, res.prefs);
      for (const [k, v] of Object.entries(state.prefs)) save('pref_' + k, v);
    }
    focusBaseOnBay(laintWallet.activeBay);
    msg.textContent = 'Сохранение загружено! Ур. ' + laintWallet.level + ' · ' + moneyText(laintWallet.balance) + ' лайнтов.';
  };
  $('saveDownload').onclick = () => {
    const blob = new Blob([exportSaveData({ wins: state.wins, prefs: state.prefs })], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'orbital-race-save.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    msg.textContent = 'Файл orbital-race-save.json сохранён.';
  };
  $('saveUploadBtn').onclick = () => $('saveFileInput').click();
  $('saveFileInput').onchange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const txt = String(reader.result || '');
      $('saveText').value = txt;
      applyRaw(txt);
    };
    reader.readAsText(file);
  };
  $('saveApply').onclick = () => applyRaw($('saveText').value.trim());
}

export function showAscension() {
  const cur = laintWallet.level;
  const rankInfo = pilotRank(cur);
  const needXp = xpForLevel(cur);
  const remainXp = Math.max(0, needXp - laintWallet.xp);
  const xpPct = clamp((laintWallet.xp / needXp) * 100, 0, 100).toFixed(1);
  const maxLvl = cur + 5;
  const nodes = Array.from({ length: maxLvl }, (_, idx) => {
    const lvl = idx + 1;
    const isDone = lvl < cur;
    const isCur = lvl === cur;
    const isMile = lvl > 1 && lvl % 5 === 0;
    const cls = (isCur ? ' isCurrent' : isDone ? ' isDone' : ' isFuture') + (isMile ? ' isMilestone' : '');
    return (
      '<div class="ascendNode' +
      cls +
      '" data-lvl="' +
      lvl +
      '">' +
      '<div class="ascendRing">' +
      '<span class="ascendDia d-t" aria-hidden="true"></span>' +
      '<span class="ascendDia d-r" aria-hidden="true"></span>' +
      '<span class="ascendDia d-b" aria-hidden="true"></span>' +
      '<span class="ascendDia d-l" aria-hidden="true"></span>' +
      '<span class="ascendCore">' +
      lvl +
      '</span>' +
      (isDone ? '<span class="ascendCheck" aria-label="Пройдено">✓</span>' : '') +
      (isCur ? '<span class="ascendDot" aria-hidden="true"></span>' : '') +
      '</div>' +
      '<span class="ascendNote">' +
      levelMilestone(lvl) +
      '</span></div>'
    );
  }).join('');
  const lockedTail =
    '<div class="ascendLocked" role="note">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>' +
    '<span>Разблокируйте, чтобы увидеть дальше</span>' +
    '</div>';

  const st = laintWallet.stats;
  const multPct = Math.round((difficultyRewardMult(cur) - 1) * 100);
  const recEntries = [
    ['orbit-15000', 'Орбита · 15 км'],
    ['orbit-60000', 'Орбита · 60 км'],
    ['highway-27000', 'Шоссе · 27 км'],
    ['fork-small', 'Развилка · малая'],
    ['fork-large', 'Развилка · большая'],
  ];
  const recRows = recEntries
    .map(
      ([k, label]) =>
        '<div class="ascendStatRow"><span>' +
        label +
        '</span><b>' +
        (typeof laintWallet.bestTimes[k] === 'number' ? formatRaceTime(laintWallet.bestTimes[k]) : '—') +
        '</b></div>'
    )
    .join('');
  const statsSection =
    '<div class="ascendStats">' +
    '<div class="ascendStatCard"><h3>Статистика пилота</h3>' +
    '<div class="ascendStatRow"><span>Заездов / Побед</span><b>' +
    st.races +
    ' / ' +
    st.wins +
    '</b></div>' +
    '<div class="ascendStatRow"><span>Пробег</span><b>' +
    st.totalKm +
    ' км</b></div>' +
    '<div class="ascendStatRow"><span>Макс. скорость</span><b>' +
    st.maxKmh +
    ' км/ч</b></div>' +
    '<div class="ascendStatRow"><span>Обгонов</span><b>' +
    st.totalOvertakes +
    '</b></div>' +
    '<div class="ascendStatRow"><span>Бонус сложности</span><b>+' +
    multPct +
    '% лайнтов/XP</b></div>' +
    '</div>' +
    '<div class="ascendStatCard"><h3>Рекорды трасс</h3>' +
    recRows +
    '</div></div>';

  $('panel').classList.add('ascendModal');
  modal(
    '<div class="ascendShell">' +
      '<div class="ascendTop">' +
      '<button type="button" id="ascendBack" aria-label="Назад">‹</button>' +
      '<h2>ВОЗВЫШЕНИЕ</h2>' +
      '<span class="ascendRankPill">' +
      rankInfo.title +
      '</span>' +
      '<div class="shopWallet"><span class="laint-chip" aria-hidden="true"></span><b>' +
      moneyText(laintWallet.balance) +
      '</b></div>' +
      '</div>' +
      '<div class="ascendBody">' +
      '<div class="ascendHero">' +
      '<div class="ascendEmblem" aria-label="Текущий уровень ' +
      cur +
      '">' +
      '<span class="emblemNum">' +
      cur +
      '</span>' +
      '<span class="emblemLbl">УРОВЕНЬ</span>' +
      '</div>' +
      '<div class="ascendXpBox">' +
      '<div class="ascendXpMeta"><span>До уровня ' +
      (cur + 1) +
      ' (ещё ' +
      moneyText(remainXp) +
      ' XP)</span><span>' +
      moneyText(laintWallet.xp) +
      ' / ' +
      moneyText(needXp) +
      ' XP</span></div>' +
      '<div class="xpBar"><span class="xpFill" style="width:' +
      xpPct +
      '%"></span></div>' +
      '</div>' +
      '</div>' +
      '<div class="ascendTrackWrap">' +
      '<div id="ascendTrack" class="ascendTrack" role="region" aria-label="Шкала уровней">' +
      nodes +
      lockedTail +
      '</div></div>' +
      statsSection +
      '</div></div>',
    false
  );
  $('ascendBack').onclick = () => {
    playUiClickSfx();
    hideDialog();
  };
  const track = $('ascendTrack');
  track.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        track.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );
  const activeNode = track.querySelector('.ascendNode.isCurrent');
  if (activeNode) {
    requestAnimationFrame(() => {
      track.scrollLeft = Math.max(0, activeNode.offsetLeft - track.clientWidth / 2 + activeNode.clientWidth / 2);
    });
  }
}

function nextHangarKeyLevel(level = laintWallet.level) {
  const cur = Math.max(1, level);
  const rem = cur % 10;
  return rem < 5 ? cur - rem + 5 : cur - rem + 15;
}

export function showHangarMap() {
  $('panel').classList.remove('finish', 'spamFinish', 'arrivalFinish', 'shopModal', 'ascendModal');
  $('panel').classList.add('hangarModal');

  const keys = laintWallet.hangarKeys || 0;
  const nextLvl = nextHangarKeyLevel();
  const sectorButtons = HANGAR_SECTORS.map(
    (s) => '<button type="button" class="hangarSecBtn" data-hsec="' + s.id + '">' + s.title + '</button>'
  ).join('');

  modal(
    '<div class="hangarShell">' +
      '<div class="hangarTop">' +
      '<button type="button" id="hangarBack" aria-label="На базу" title="На базу">‹</button>' +
      '<h2>АНГАР</h2>' +
      '<span id="hangarUnlockedCount" class="hangarCountPill">Прожекторы: ' +
      laintWallet.unlockedBays.length +
      ' / ' +
      HANGAR_BAYS.length +
      '</span>' +
      '<div class="hangarSectors" role="group" aria-label="Сектора ангара">' +
      sectorButtons +
      '</div>' +
      '<button type="button" id="useHangarKeyBtn" class="hangarKeyBtn' +
      (keys > 0 ? ' hasKeys' : '') +
      '" ' +
      (keys > 0 ? '' : 'disabled') +
      '>' +
      (keys > 0 ? '🔑 Открыть лайнлид (' + keys + ')' : '🔑 Ключ на ур. ' + nextLvl) +
      '</button>' +
      '</div>' +
      '<div class="hangarViewport">' +
      '<canvas id="hangarMapCanvas" aria-label="Вид сверху на тёмный ангар с секторами 5 на 5"></canvas>' +
      '<div class="hangarZoomBox">' +
      '<button type="button" id="hangarZoomIn" aria-label="Приблизить">+</button>' +
      '<button type="button" id="hangarZoomOut" aria-label="Отдалить">−</button>' +
      '</div>' +
      '</div>' +
      '</div>',
    false
  );

  const surface = $('hangarMapCanvas');
  const view = (state.hangarView = {
    surface,
    camX: 0,
    camY: 0,
    targetX: 0,
    targetY: 0,
    zoom: 0.88,
    targetZoom: 0.88,
    hoverBayId: null,
    flashBayId: null,
    flashClock: -10,
    activeSectorTab: getHangarBay(laintWallet.activeBay || 'alpha-1').sectorId,
    lastW: surface.clientWidth || 960,
    lastH: surface.clientHeight || 600,
  });

  const syncSectorButtons = () => {
    $('content')
      .querySelectorAll('.hangarSecBtn')
      .forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.hsec === view.activeSectorTab));
      });
  };

  const syncKeyControls = () => {
    const k = laintWallet.hangarKeys || 0;
    const btn = $('useHangarKeyBtn');
    const cnt = $('hangarUnlockedCount');
    if (cnt) cnt.textContent = 'Прожекторы: ' + laintWallet.unlockedBays.length + ' / ' + HANGAR_BAYS.length;
    if (btn) {
      btn.disabled = k <= 0;
      btn.classList.toggle('hasKeys', k > 0);
      btn.textContent = k > 0 ? '🔑 Открыть лайнлид (' + k + ')' : '🔑 Ключ на ур. ' + nextHangarKeyLevel();
    }
  };

  focusHangarSector(view.activeSectorTab, true);
  syncSectorButtons();

  $('hangarBack').onclick = () => {
    playUiClickSfx();
    hideDialog();
  };

  $('content').querySelector('.hangarSectors').onclick = (e) => {
    const btn = e.target.closest('.hangarSecBtn');
    if (!btn) return;
    playUiClickSfx();
    focusHangarSector(btn.dataset.hsec);
    syncSectorButtons();
  };

  $('useHangarKeyBtn').onclick = () => {
    const unlocked = useHangarKey();
    if (!unlocked) return;
    playLevelUpSfx();
    view.flashBayId = unlocked.id;
    view.flashClock = state.clock;
    focusHangarBay(unlocked.id, 0.96);
    syncSectorButtons();
    syncKeyControls();
  };

  $('hangarZoomIn').onclick = () => {
    view.targetZoom *= 1.25;
    clampHangarCamera(view);
  };
  $('hangarZoomOut').onclick = () => {
    view.targetZoom /= 1.25;
    clampHangarCamera(view);
  };

  const pointers = new Map();
  let dragDist = 0;
  let pinchDist = 0;
  const pairDist = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  surface.onpointerdown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      surface.setPointerCapture(e.pointerId);
    } catch {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      dragDist = 0;
    } else if (pointers.size === 2) {
      pinchDist = pairDist();
      dragDist = 999;
    }
  };

  surface.onpointermove = (e) => {
    if (!pointers.size && e.pointerType === 'mouse') {
      const hovered = pickHangarBayAtClient(e.clientX, e.clientY);
      view.hoverBayId = hovered ? hovered.id : null;
      surface.style.cursor = hovered && isHangarBayUnlocked(hovered.id) ? 'pointer' : 'grab';
      return;
    }
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    dragDist += Math.hypot(dx, dy);
    prev.x = e.clientX;
    prev.y = e.clientY;
    if (pointers.size === 2) {
      const d = pairDist();
      if (d > 4 && pinchDist > 4) {
        view.targetZoom = (view.targetZoom * d) / pinchDist;
        view.zoom = view.targetZoom;
        clampHangarCamera(view);
      }
      pinchDist = d;
    } else if (pointers.size === 1) {
      view.targetX -= dx / view.zoom;
      view.targetY -= dy / view.zoom;
      view.camX = view.targetX;
      view.camY = view.targetY;
      clampHangarCamera(view);
    }
  };

  const endPointer = (e, allowClick) => {
    const had = pointers.delete(e.pointerId);
    if (!had) return;
    if (allowClick && dragDist < 8) {
      const bay = pickHangarBayAtClient(e.clientX, e.clientY);
      if (bay) {
        if (isHangarBayUnlocked(bay.id)) {
          playUiClickSfx();
          focusBaseOnBay(bay.id);
          hideDialog();
          return;
        }
        playPurchaseSfx();
      }
    }
  };

  surface.onpointerup = (e) => endPointer(e, true);
  surface.onpointercancel = (e) => endPointer(e, false);
  surface.onlostpointercapture = (e) => endPointer(e, false);
  surface.onpointerleave = () => {
    if (!pointers.size) {
      view.hoverBayId = null;
      surface.style.cursor = '';
    }
  };
  surface.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      view.targetZoom *= Math.exp(-e.deltaY * 0.0012);
      clampHangarCamera(view);
    },
    { passive: false }
  );

  const shell = $('content').querySelector('.hangarShell');
  if (shell) {
    const stopSafariZoom = (e) => e.preventDefault();
    shell.addEventListener('gesturestart', stopSafariZoom, { passive: false });
    shell.addEventListener('gesturechange', stopSafariZoom, { passive: false });
    shell.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length > 1) e.preventDefault();
      },
      { passive: false }
    );
  }

  requestAnimationFrame(drawHangarMap);
}

export function tuning(tab = 'ship') {
  const bayId = currentBaseBayId();
  if (state.phase !== 'garage' || !bayId) return;
  if (!state.crewHintDismissed) {
    state.crewHintDismissed = true;
    save('crewHintDismissed', true);
    const hint = $('bayStatus');
    if (hint) hint.hidden = true;
  }
  const bay = getHangarBay(bayId);
  const isPilot = tab === 'pilot';
  const isLore = tab === 'lore';
  const isSpecs = !isPilot && !isLore;
  const stats = playerStats(bayId);
  const refStats = bayId !== laintWallet.activeBay ? playerStats(laintWallet.activeBay) : null;
  const deltaBadge = (diff, unit, higherIsBetter = true) => {
    if (!refStats || !diff) return '';
    const good = higherIsBetter ? diff > 0 : diff < 0;
    const sign = diff > 0 ? '+' : '';
    return ` <span class="${good ? 'deltaGood' : 'deltaBad'}">${sign}${diff}${unit}</span>`;
  };
  const story = !isPilot
    ? bay.isStarter
      ? 'Свой первый лайнлид Rill собрал вместе с другом. За основу взяли старый транспорт, который Дорожное министерство списало в плачевном состоянии. Он готов развалиться в любой момент, но Rill им дорожит. Именно на нём он выиграл свою первую гонку.'
      : 'Временная заглушка корпуса (' +
        bay.label +
        '). Серийный облик этого лайнлида ещё в разработке, но открытое ключом шасси уже переведено на базу: его можно покрутить, изучить характеристики, установить улучшения и вывести на трассу.'
    : 'Загадочный гонщик, чья личность остаётся тайной для всех. Rill ворвался в мир гонок на самосборном лайнлиде и поразил всех своим мастерством.';
  const values = !isPilot
    ? [
        ['Сектор ангара', bay.label],
        ['Класс шасси', stats.profileTitle],
        ['Масса', stats.massTons + ' т' + deltaBadge(Number((stats.massTons - (refStats?.massTons ?? stats.massTons)).toFixed(1)), ' т', false)],
        ['Предельная скорость', stats.maxKmh + ' км/ч' + deltaBadge(stats.maxKmh - (refStats?.maxKmh ?? stats.maxKmh), ' км/ч', true)],
        ['Разгон до максимума', stats.accelerationTime + ' с' + deltaBadge(Number((stats.accelerationTime - (refStats?.accelerationTime ?? stats.accelerationTime)).toFixed(1)), ' с', false)],
        ['Маневренность', '+' + Math.round((stats.maneuverBoost - 1) * 100) + '%' + deltaBadge(Math.round((stats.maneuverBoost - (refStats?.maneuverBoost ?? stats.maneuverBoost)) * 100), '%', true)],
        ...(stats.impactResist < 1 ? [['Броня шасси', '-' + Math.round((1 - stats.impactResist) * 100) + '% к штрафу удара']] : []),
        ...(stats.slipstreamBonus > 0 ? [['Аэродинамика', '+' + Math.round(stats.slipstreamBonus * 100) + '% к слипстриму']] : []),
      ]
    : [['Пауза реакции', secondsText(reactionTicks())]];
  const tabsHtml = !isPilot
    ? '<div class="row"><button id="st" aria-pressed="' +
      isSpecs +
      '">Характеристики</button><button id="lt" aria-pressed="' +
      isLore +
      '">Лор</button></div>'
    : '';
  const bodyHtml = isPilot
    ? '<p>' +
      story +
      '</p><dl class="specs">' +
      values.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join('') +
      '</dl>'
    : isLore
      ? '<p>' + story + '</p>'
      : '<dl class="specs">' + values.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join('') + '</dl>';
  modal('<h2>' + (isPilot ? 'Rill' : bay.shipTitle) + '</h2>' + tabsHtml + bodyHtml);
  if (isPilot) {
    state.shipView = null;
    attachGuideInventory();
    openPilotPreview();
    $('panel').dataset.window = 'pilot';
  } else {
    state.pilotView = null;
    openShipShowcase(bayId);
    $('panel').dataset.window = 'ship';
  }
  if ($('st')) $('st').onclick = () => tuning('ship');
  if ($('lt')) $('lt').onclick = () => tuning('lore');
}

function pauseSettings(prev) {
  const cleanActive = document.body.classList.contains('cleanRaceUI');
  const soundOn = Boolean(state.sound);
  modal(
    '<small>' +
      (state.race.kind === 'orbit' ? 'ОРБИТА КЮГИАНУН' : 'ЗВЕЗДНАЯ ТРАССА 435-4-3') +
      '</small><h2>Настройки</h2>' +
      '<div class="row" style="flex-direction:column;align-items:stretch">' +
      `<button id="pauseSoundBtn" aria-pressed="${soundOn}">Звук: ${soundOn ? 'Вкл' : 'Выкл'}</button>` +
      `<button id="pauseCleanBtn" aria-pressed="${cleanActive}">Чистый экран: ${cleanActive ? 'Вкл' : 'Выкл'}</button>` +
      '</div>' +
      '<div class="row" style="margin-top:14px"><button class="primary" id="pauseSettingsBack">Назад</button></div>',
    false
  );
  $('pauseSoundBtn').onclick = () => {
    $('sound')?.click();
    const on = Boolean(state.sound);
    $('pauseSoundBtn').setAttribute('aria-pressed', String(on));
    $('pauseSoundBtn').textContent = 'Звук: ' + (on ? 'Вкл' : 'Выкл');
  };
  $('pauseCleanBtn').onclick = () => {
    const next = !document.body.classList.contains('cleanRaceUI');
    setCleanScreen(next);
    $('pauseCleanBtn').setAttribute('aria-pressed', String(next));
    $('pauseCleanBtn').textContent = 'Чистый экран: ' + (next ? 'Вкл' : 'Выкл');
  };
  $('pauseSettingsBack').onclick = () => {
    state.phase = prev;
    pause();
  };
}

export function pause() {
  if (!['race', 'countdown'].includes(state.phase)) return;
  const prev = state.phase;
  releaseGas();
  state.phase = 'paused';
  save('checkpoint', snap());
  modal(
    '<small>' +
      (state.race.kind === 'orbit' ? 'ОРБИТА КЮГИАНУН' : 'ЗВЕЗДНАЯ ТРАССА 435-4-3') +
      '</small><h2>Пауза</h2><p>Позиции и скорость сохранены на этом устройстве.</p><div class="row" style="flex-direction:column;align-items:stretch;gap:10px"><button class="primary" id="cont">Продолжить</button><button id="pauseSettings">Настройки</button><button id="restart">Начать заново</button><button id="back">На базу</button></div>',
    false
  );
  $('cont').onclick = () => {
    hideDialog();
    state.phase = prev;
  };
  $('pauseSettings').onclick = () => pauseSettings(prev);
  $('restart').onclick = restartRace;
  $('back').onclick = garage;
}

export function help(returnPhase = null) {
  const fromRace = returnPhase || (['race', 'countdown'].includes(state.phase) ? state.phase : null);
  if (fromRace && state.phase !== 'paused') {
    releaseGas();
    state.phase = 'paused';
  }
  modal(
    '<small>РУКОВОДСТВО ПИЛОТА</small><h2>Управление</h2><p><b>Манёвр.</b> Удерживайте и ведите джойстик (или левую часть экрана) либо клавиши WASD / стрелки для свободного перемещения. Удар о стенку барьера снижает скорость на 20%, за 2–3 м появляется красное предупреждение.</p><p><b>Тяга и тормоз.</b> Удерживайте педаль «ГАЗ» или пробел для разгона. Для быстрого торможения перед завалом удерживайте кнопку «ТОРМОЗ», <b>Shift</b> или <b>Ctrl</b>.</p><p><b>Камера.</b> Ведите пальцем или мышью для поворота, двойное нажатие или кнопка «↺ Вид» вернут исходный ракурс. В настройках можно зафиксировать камеру, инвертировать ось Y и сменить чувствительность.</p><p>На орбите три соперника, на прямом шоссе — тридцать. На «Развилке 32» для съезда на малую дорогу займи крайнюю правую полосу к отметке 2 км. Esc — пауза.</p>' +
      (fromRace ? '<div class="row"><button class="primary" id="helpBack">Вернуться в заезд</button></div>' : ''),
    !fromRace
  );
  if (fromRace) {
    $('helpBack').onclick = () => {
      hideDialog();
      state.phase = fromRace;
    };
  }
}

const SETTINGS_SENS_LEVELS = [
  { val: 0.7, label: '70%' },
  { val: 1.0, label: '100%' },
  { val: 1.3, label: '130%' },
  { val: 1.6, label: '160%' },
];

export function startHudLayoutEditor() {
  hideDialog();
  state.hudEditing = true;
  document.body.classList.add('isEditingHud');
  const raceEl = $('race');
  const rearEl = $('rearMirror');
  const editBar = $('hudEditBar');
  if (raceEl) raceEl.hidden = false;
  if (rearEl) rearEl.hidden = false;
  if (editBar) editBar.hidden = false;
}

export function finishHudLayoutEditor() {
  state.hudEditing = false;
  document.body.classList.remove('isEditingHud');
  const raceEl = $('race');
  const editBar = $('hudEditBar');
  if (editBar) editBar.hidden = true;
  if (state.phase === 'garage' && raceEl) raceEl.hidden = true;
  openSettingsWindow('interface');
}

const INFO_TOPICS = [
  {
    short: '1. Полёт',
    title: '1. Полёт и управление',
    html: 'Джойстик слева (или WASD / стрелки) отвечает за смещение по 3 полосам и 3 ярусам, педаль справа (или Пробел) — за тягу. На изгибах трассы нос лайнлида выравнивается параллельно разметке, а короткий сброс газа на повороте даёт дрифт-импульс.',
    video: './assets/videos/tutorial_1.mp4',
  },
  {
    short: '2. Слипстрим',
    title: '2. Слипстрим, форсаж и ускорители',
    html: 'Удерживайтесь позади соперника на дистанции 12–85 м, чтобы поймать слипстрим (+12% скорости). Следите за температурой форсажа под спидометром: сброс газа при нагреве ≥65% даёт охлаждающий импульс (+8%), а 100% вызывает перегрев. На трассах также есть буст-пады (+15%) и кольца чекпоинтов (+5% и +15 лаинтов).',
    video: './assets/videos/tutorial_2.mp4',
  },
  {
    short: '3. Трассы',
    title: '3. Трассы и события',
    html: '<b>Орбита Кюгианун:</b> кольцо 15 км и 60 км (4 круга с ионным ветром и турбулентностью).<br><b>Звёздная трасса:</b> шоссе 40 км и Развилка 32 км (магнитный поток, метеоритный дождь).<br><b>Янтарная дуэль:</b> 19 км 1 на 1 с повышенными заносами, барьерами и задней камерой.',
    video: './assets/videos/tutorial_3.mp4',
  },
  {
    short: '4. Карта',
    title: '4. Препятствия и карта',
    html: 'Ячейки под спидометром подсвечивают завалы и метеориты на вашей полосе. Осколки мусора замедляют на 5%, удар о барьер — на 20%. Нажмите на угол мини-карты (⤢), чтобы поставить паузу и открыть полную карту.',
    video: './assets/videos/tutorial_4.mp4',
  },
  {
    short: '5. Ангар',
    title: '5. Ангар, Зал славы и Возвышение',
    html: 'Улучшайте двигатель, форсаж, сопла и гайды в магазине — прогресс виден на 3D-корпусе. На уровнях 5, 15 и 25 открываются ключи ангара, победы приносят боксы в Зале славы, а после гонки доступна диагностика и ремонт узлов.',
    video: './assets/videos/tutorial_5.mp4',
  },
];

export function openSettingsWindow(initialTab = 'sound') {
  closeSettings();
  let activeTab = initialTab;
  let openInfoIdx = null;
  modal('', true, { win: 'settings' });
  const content = $('content');

  const shell = document.createElement('div');
  shell.className = 'shopShell settingsShell';
  shell.innerHTML =
    '<div class="shopTop settingsTop">' +
    '<button type="button" id="settingsBack" aria-label="Назад">←</button>' +
    '<div class="shopCrumbs"><h2>НАСТРОЙКИ</h2><span class="shopCrumbSep">/</span><span class="shopCrumb" id="settingsCrumb">ЗВУК</span></div>' +
    '</div>';

  const bodyWrap = document.createElement('div');
  bodyWrap.className = 'shopBody settingsShopBody';

  const navCol = document.createElement('aside');
  navCol.className = 'settingsNavCol shopTabs';
  navCol.innerHTML =
    '<button type="button" class="settingsNavCard" data-tab="sound">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>' +
    '<strong>Звук</strong></button>' +
    '<button type="button" class="settingsNavCard" data-tab="controls">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3v6.5M4.5 16.5l5.3-3.1M19.5 16.5l-5.3-3.1"/></svg>' +
    '<strong>Управление</strong></button>' +
    '<button type="button" class="settingsNavCard" data-tab="interface">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>' +
    '<strong>Интерфейс</strong></button>' +
    '<button type="button" class="settingsNavCard" data-tab="info">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>' +
    '<strong>Инфо</strong></button>' +
    '<div class="settingsSubNav" id="infoSubNav" hidden>' +
    INFO_TOPICS.map(
      (t, idx) =>
        '<button type="button" class="settingsSubBtn" data-info-idx="' +
        idx +
        '">' +
        t.short +
        '</button>'
    ).join('') +
    '</div>';

  const body = document.createElement('div');
  body.className = 'settingsBody';

  const tabTitles = {
    sound: 'ЗВУК',
    controls: 'УПРАВЛЕНИЕ',
    interface: 'ИНТЕРФЕЙС',
    info: 'ИНФО И ГАЙДЫ',
  };

  const renderTab = () => {
    const crumb = $('settingsCrumb');
    if (crumb) {
      crumb.textContent =
        activeTab === 'info' && openInfoIdx !== null
          ? 'ИНФО · ' + INFO_TOPICS[openInfoIdx].short.toUpperCase()
          : tabTitles[activeTab] || 'НАСТРОЙКИ';
    }
    navCol.querySelectorAll('.settingsNavCard').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.tab === activeTab));
    });
    const subNav = navCol.querySelector('#infoSubNav');
    if (subNav) {
      subNav.hidden = activeTab !== 'info';
      subNav.querySelectorAll('.settingsSubBtn').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(Number(btn.dataset.infoIdx) === openInfoIdx));
      });
    }
    if (activeTab === 'sound') {
      const soundOn = Boolean(state.sound);
      const musicOn = Boolean(state.prefs?.music);
      body.innerHTML =
        '<small>АУДИОСИСТЕМА</small><h2>Звук</h2>' +
        '<div class="settingsList">' +
        '<button type="button" class="settingsOpt" id="setSoundBtn" aria-pressed="' + soundOn + '"><span>Звуковые эффекты</span><strong>' + (soundOn ? 'Вкл' : 'Выкл') + '</strong></button>' +
        '<button type="button" class="settingsOpt" id="setMusicBtn" aria-pressed="' + musicOn + '"><span>Музыка в базе и гонке</span><strong>' + (musicOn ? 'Вкл' : 'Выкл') + '</strong></button>' +
        '</div>';
      $('setSoundBtn').onclick = () => {
        $('sound')?.click();
        renderTab();
      };
      $('setMusicBtn').onclick = () => {
        state.prefs.music = !state.prefs.music;
        save('pref_music', state.prefs.music);
        renderTab();
      };
    } else if (activeTab === 'controls') {
      const curSens = SETTINGS_SENS_LEVELS.find((s) => Math.abs(s.val - (state.prefs?.sensitivity ?? 1)) < 0.05) || SETTINGS_SENS_LEVELS[1];
      body.innerHTML =
        '<small>ПИЛОТИРОВАНИЕ</small><h2>Управление</h2>' +
        '<div class="settingsList">' +
        '<button type="button" class="settingsOpt" id="setInvertYBtn" aria-pressed="' + Boolean(state.prefs?.invertY) + '"><span>Инверсия оси Y</span><strong>' + (state.prefs?.invertY ? 'Вкл' : 'Выкл') + '</strong></button>' +
        '<button type="button" class="settingsOpt" id="setSensBtn"><span>Чувствительность руля</span><strong>' + curSens.label + '</strong></button>' +
        '<button type="button" class="settingsOpt" id="setLockCamBtn" aria-pressed="' + Boolean(state.prefs?.lockRaceCam) + '"><span>Камера в гонке</span><strong>' + (state.prefs?.lockRaceCam ? 'Фикс.' : 'Свободная') + '</strong></button>' +
        '<button type="button" class="settingsOpt" id="setFloatStickBtn" aria-pressed="' + Boolean(state.prefs?.floatingStick) + '"><span>Джойстик</span><strong>' + (state.prefs?.floatingStick ? 'Плавающий' : 'Фикс.') + '</strong></button>' +
        '</div>';
      $('setInvertYBtn').onclick = () => {
        state.prefs.invertY = !state.prefs.invertY;
        save('pref_invertY', state.prefs.invertY);
        renderTab();
      };
      $('setSensBtn').onclick = () => {
        const idx = SETTINGS_SENS_LEVELS.findIndex((s) => Math.abs(s.val - state.prefs.sensitivity) < 0.05);
        const next = SETTINGS_SENS_LEVELS[(idx + 1) % SETTINGS_SENS_LEVELS.length];
        state.prefs.sensitivity = next.val;
        save('pref_sensitivity', next.val);
        renderTab();
      };
      $('setLockCamBtn').onclick = () => {
        state.prefs.lockRaceCam = !state.prefs.lockRaceCam;
        save('pref_lockRaceCam', state.prefs.lockRaceCam);
        renderTab();
      };
      $('setFloatStickBtn').onclick = () => {
        state.prefs.floatingStick = !state.prefs.floatingStick;
        save('pref_floatingStick', state.prefs.floatingStick);
        renderTab();
      };
    } else if (activeTab === 'interface') {
      const cleanOn = Boolean(state.cleanRaceUI);
      body.innerHTML =
        '<small>ВИЗУАЛ И ДАННЫЕ</small><h2>Интерфейс</h2>' +
        '<div class="settingsList">' +
        '<button type="button" class="settingsOpt primaryOpt" id="setHudEditBtn"><span>Расположение блоков в гонке</span><strong>Настроить →</strong></button>' +
        '<button type="button" class="settingsOpt" id="setHudResetBtn"><span>Позиции блоков HUD</span><strong>Сбросить</strong></button>' +
        '<button type="button" class="settingsOpt" id="setCleanBtn" aria-pressed="' + cleanOn + '"><span>Очистить экран в гонке</span><strong>' + (cleanOn ? 'Вкл' : 'Выкл') + '</strong></button>' +
        '<button type="button" class="settingsOpt" id="setSaveBtn"><span>Сохранение (Экспорт / Импорт)</span><strong>Открыть</strong></button>' +
        '</div>' +
        '<p class="settingsHint">Во время гонки блоки интерфейса закреплены и не сдвигаются. Менять их положение можно только здесь.</p>';
      $('setHudEditBtn').onclick = () => startHudLayoutEditor();
      $('setHudResetBtn').onclick = () => {
        window.dispatchEvent(new CustomEvent('orbital:resetHudLayout'));
        $('setHudResetBtn').querySelector('strong').textContent = 'Сброшено!';
      };
      $('setCleanBtn').onclick = () => {
        setCleanScreen(!document.body.classList.contains('cleanRaceUI'));
        renderTab();
      };
      $('setSaveBtn').onclick = () => showSaveTransfer();
    } else {
      body.innerHTML =
        '<small>СПРАВОЧНИК ПИЛОТА</small><h2>Инфо и механики</h2>' +
        '<p class="settingsHint">Выберите нужный подпункт — одновременно открывается только один гайд с видео-туториалом.</p>' +
        '<div class="infoGuides">' +
        INFO_TOPICS.map((t, idx) => {
          const isOpen = openInfoIdx === idx;
          return (
            '<div class="infoSubItem' +
            (isOpen ? ' open' : '') +
            '">' +
            '<button type="button" class="infoSubBtn" data-info-idx="' +
            idx +
            '" aria-expanded="' +
            isOpen +
            '"><span>' +
            t.title +
            '</span><strong>' +
            (isOpen ? '−' : '+') +
            '</strong></button>' +
            (isOpen
              ? '<div class="infoSubBody"><p>' +
                t.html +
                '</p><video class="infoVideo" src="' +
                t.video +
                '" controls autoplay muted loop playsinline preload="auto"></video></div>'
              : '') +
            '</div>'
          );
        }).join('') +
        '</div>';
      body.querySelectorAll('.infoSubBtn').forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.infoIdx);
          openInfoIdx = openInfoIdx === idx ? null : idx;
          renderTab();
          if (openInfoIdx !== null) {
            body.querySelector('.infoSubItem.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }
        };
      });
    }
  };

  navCol.onclick = (e) => {
    const subBtn = e.target.closest('.settingsSubBtn');
    if (subBtn) {
      const idx = Number(subBtn.dataset.infoIdx);
      activeTab = 'info';
      openInfoIdx = openInfoIdx === idx ? null : idx;
      renderTab();
      return;
    }
    const btn = e.target.closest('.settingsNavCard');
    if (!btn) return;
    activeTab = btn.dataset.tab;
    if (activeTab !== 'info') openInfoIdx = null;
    body.scrollTop = 0;
    renderTab();
  };

  bodyWrap.append(navCol, body);
  shell.append(bodyWrap);
  content.append(shell);
  $('settingsBack').onclick = () => hideDialog();
  renderTab();
}

function finishCameraInput() {
  const surface = $('content').querySelector('.finish-desktop');
  let drag = null;
  surface.onpointerdown = (e) => {
    if (drag || e.button !== 0 || e.target.closest('button')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    surface.setPointerCapture(e.pointerId);
  };
  surface.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    state.yaw += (e.clientX - drag.x) * 0.008;
    state.pitch = clamp(state.pitch + (e.clientY - drag.y) * 0.006, -1.23, 1.23);
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  surface.onpointercancel =
    surface.onlostpointercapture =
    surface.onpointerup =
      (e) => {
        if (drag?.id === e.pointerId) drag = null;
      };
}

export function result() {
  closeSettings();
  setCleanScreen(false);
  document.body.classList.remove('raceDisplay');
  if (state.phase === 'lost') {
    $('panel').classList.remove('finish', 'spamFinish', 'arrivalFinish');
    $('panel').style.removeProperty('--finish-sky');
    modal(
      '<small>ИТОГ ЗАЕЗДА</small><h2>Вы проиграли</h2><p>Все соперники завершили круг раньше вас.</p><div class="row"><button class="primary" id="again">Начать заново</button><button id="back">На базу</button></div>',
      false
    );
    $('again').onclick = restartRace;
    $('back').onclick = garage;
    return;
  }
  const isFinish = state.phase !== 'wreck';
  $('panel').classList.toggle('finish', isFinish);
  $('panel').classList.toggle('spamFinish', isFinish);
  if (!isFinish) {
    $('panel').style.removeProperty('--finish-sky');
    modal(
      '<small>ИТОГ ЗАЕЗДА</small><h2>Столкновение</h2><p>Лайнлид разрушен. Начните новый заезд с линии старта.</p><div class="row"><button class="primary" id="again">Повторить</button><button id="back">Далее</button></div>',
      false
    );
    $('again').onclick = restartRace;
    $('back').onclick = () => openDamageReport({ bayId: currentBaseBayId(), fromRace: true, onDone: garage });
    return;
  }
  const { race, bots } = state;
  const cleanRun = (race.barrierHits ?? 0) === 0;
  const record = recordBestTime(race);
  const recordNote = record.isNew ? ' · НОВЫЙ РЕКОРД!' : ' · Рекорд ' + formatRaceTime(record.best);
  const cleanNote = cleanRun ? ' (чистый заезд +30%)' : '';
  const renderXpBlock = (xpInfo) => {
    const needXp = xpForLevel(laintWallet.level);
    const pct = clamp((laintWallet.xp / needXp) * 100, 0, 100).toFixed(1);
    const tags = xpInfo.breakdown.map((b) => '<span>' + b.label + ' +' + b.xp + '</span>').join('');
    const bonusTxt = xpInfo.bonusItems?.length ? ' · ' + xpInfo.bonusItems.join(', ') : '';
    const lvlUp = xpInfo.leveledUp
      ? '<div class="levelUpTag">НОВЫЙ УРОВЕНЬ! Ур. ' +
        xpInfo.level +
        ' · ' +
        pilotRank(xpInfo.level).title +
        ' (+' +
        moneyText(xpInfo.levelBonusLaints) +
        ' лайнтов' +
        bonusTxt +
        ')</div>'
      : '';
    return (
      '<div class="finish-xp">' +
      '<div class="finish-xp-head"><span>+' +
      xpInfo.totalXp +
      ' XP</span><span>Ур. ' +
      laintWallet.level +
      ' · ' +
      moneyText(laintWallet.xp) +
      '/' +
      moneyText(needXp) +
      '</span></div>' +
      '<div class="xpBar"><span class="xpFill" style="width:' +
      pct +
      '%"></span></div>' +
      '<div class="finish-xp-tags">' +
      tags +
      '</div>' +
      lvlUp +
      '</div>'
    );
  };
  if (race.kind === 'fork' || race.kind === 'highway' || race.kind === 'duel') {
    const isDuel = race.kind === 'duel';
    const isHighway = race.kind === 'highway';
    const small = race.branch === 'small';
    let rank = 1;
    let total = isHighway ? 31 : 1;
    if (isDuel) {
      const ace = bots[0];
      const aceFinished = ace && ace.destroyedAt == null && (ace.finishedAt != null ? ace.finishedAt <= race.time : ace.z >= race.length);
      rank = aceFinished ? 2 : 1;
      total = 2;
    }
    const destination = isDuel
      ? 'Янтарный рубеж · 19 км'
      : isHighway
        ? 'Звездное шоссе · 40 км'
        : small
          ? 'Космические палисадники'
          : 'Ньевинские колонии';
    const heading = isDuel
      ? '<h2>' + (rank === 1 ? 'ПОБЕДА В ДУЭЛИ!' : '2 МЕСТО') + '</h2>'
      : isHighway
        ? '<h2 style="font-size:clamp(26px,5vw,62px)">Вы прибыли в пункт назначения</h2>'
        : '<h2>Добро<br>пожаловать!</h2>';
    const earned = awardLaints(race, rank, total);
    const xpInfo = awardRaceXp(race, rank, record.isNew);
    if (xpInfo.leveledUp) playLevelUpSfx();
    $('panel').classList.remove('spamFinish');
    $('panel').classList.add('arrivalFinish');
    modal(
      '<small>' +
        (isDuel ? 'ДУЭЛЬ АСОВ 1 НА 1' : 'ИТОГ ЗАЕЗДА') +
        '</small>' +
        heading +
        '<p class="destination ' +
        (small ? '' : 'colonies') +
        '">' +
        destination +
        '</p><p>Время ' +
        formatRaceTime(race.time) +
        recordNote +
        '</p><div class="arrival-reward"><span class="laint-chip" aria-hidden="true"></span>+' +
        earned +
        ' лайнтов' +
        cleanNote +
        '</div>' +
        renderXpBlock(xpInfo) +
        '<div class="row"><button class="primary" id="again">Повторить</button><button id="back">Далее</button></div>',
      false
    );
    $('again').onclick = restartRace;
    $('back').onclick = () => openDamageReport({ bayId: currentBaseBayId(), fromRace: true, onDone: garage });
    return;
  }
  assignRivalNames();
  const standings = [
    { alias: 'Rill', z: race.length, finishedAt: race.time, botIndex: -1, isPlayer: true },
    ...bots.map((bot, i) => ({
      alias: bot.alias,
      z: bot.z,
      finishedAt: bot.finishedAt ?? (bot.z >= race.length ? race.time : Infinity),
      botIndex: bot.profileIndex ?? i,
      isPlayer: false,
      dnf: bot.destroyedAt != null,
    })),
  ].sort((a, b) => Number(!!a.dnf) - Number(!!b.dnf) || a.finishedAt - b.finishedAt || b.z - a.z || (a.isPlayer ? -1 : 1));
  const winner = standings[0];
  const last = standings[standings.length - 1];
  const rank = standings.findIndex((entry) => entry.isPlayer) + 1;
  const mainTitle = rank === 1 ? 'ПОБЕДА!' : rank === standings.length && standings.length > 1 ? 'ВЫ ПРОИГРАЛИ' : rank + ' МЕСТО';
  const earned = awardLaints(race, rank, standings.length);
  const xpInfo = awardRaceXp(race, rank, record.isNew);
  if (xpInfo.leveledUp) playLevelUpSfx();
  const photoViews = [
    { a: -0.44, e: 0.60, d: 8.1, tag: 'РАКУРС 01 // 3/4' },
    { a: 1.28, e: 0.32, d: 8.0, tag: 'РАКУРС 02 // ПРОФИЛЬ' },
    { a: 2.72, e: 0.52, d: 8.2, tag: 'РАКУРС 03 // СЗАДИ' },
  ];
  const winnerPhotos = photoViews.map((v) => photographWinnerLinelead(winner.botIndex, v));
  const time =
    new Date(race.time * 1000).toISOString().slice(11, 19) + (race.time >= 86400 ? ' (+' + Math.floor(race.time / 86400) + ' сут.)' : '');
  const standingsHTML =
    '<ol>' +
    standings
      .map(
        (entry, index) =>
          '<li class="' +
          (entry.isPlayer ? 'my-rank' : '') +
          '"><span class="rank-number">' +
          (entry.dnf ? '–' : String(index + 1).padStart(2, '0') + '.') +
          '</span><span class="rank-alias">' +
          entry.alias +
          '</span><strong>' +
          (entry.dnf ? 'DNF' : index === 0 ? 'WIN' : entry.isPlayer ? 'YOU' : '//') +
          '</strong></li>'
      )
      .join('') +
    '</ol>';
  const num = 1 + Math.floor(Math.random() * 9);
  const den = num + 1 + Math.floor(Math.random() * 15);
  const photoMarkup = (n) =>
    '<img alt="Лайнлид победителя ' +
    winner.alias +
    ', ' +
    photoViews[n].tag +
    '" src="' +
    winnerPhotos[n] +
    '"><div class="photo-tag">' +
    winner.alias +
    ' // ' +
    photoViews[n].tag +
    '</div>';
  const windows = [
    windowCard('leaders', 'RACE://ПОЗИЦИИ', standingsHTML),
    windowCard('photo', 'ПОБЕДИТЕЛЬ / КАДР_01', photoMarkup(0)),
    windowCard('photo2', 'LINELEAD / КАДР_02', photoMarkup(1)),
    windowCard('photo3', 'LINELEAD / КАДР_03', photoMarkup(2)),
    windowCard('trophy', 'ТРОФЕЙ // 01', prizeTrophySvg),
    windowCard(
      'congrats',
      'CONGRATULATIONS.EXE',
      '<strong>' +
        (rank === 1 ? 'Rill, легендарный финиш!' : 'Победитель: ' + winner.alias) +
        '</strong><p>' +
        (rank === 1 ? 'Кюгианун запомнит этот заезд. Твой лайнлид вписан в историю.' : 'Гонка завершена. Следующий старт уже зовёт.') +
        '</p>'
    ),
    windowCard(
      'eliminated',
      'OUT_OF_RACE.LOG',
      standings.some((e) => e.dnf)
        ? standings
            .filter((e) => e.dnf)
            .map((e) => e.alias + ' // ВЫБЫЛ')
            .join('<br>')
        : standings.length > 1
          ? '<span>ПОСЛЕДНЕЕ МЕСТО</span> / ' + last.alias + ' // ВЫБЫЛ'
          : '<span>НЕТ ВЫБЫВШИХ</span> // 1 УЧАСТНИК'
    ),
    windowCard('bet', 'ODDS://СЕТЬ СТАВОК', 'Ставка на <b>' + winner.alias + '</b> была <strong>' + num + '/' + den + '</strong>'),
    windowCard('sys1', 'SYS:/BROADCAST', 'СИГНАЛ ПОЛУЧЕН · ЛИДЕР ЗАФИКСИРОВАН'),
    windowCard('sys2', 'NET:/FINISH', 'ПРОТОКОЛ ГОНКИ СИНХРОНИЗИРОВАН'),
  ].join('');
  const details = 'Место ' + rank + ' из ' + standings.length + ' · Время ' + time + recordNote;
  const advancement = rank <= 3 ? '<div class="finish-advance" role="status">Rill прошел в следующий тур</div>' : '';
  modal(
    '<div class="finish-desktop">' +
      advancement +
      windows +
      '<section class="finish-main"><small>◈ ФИНИШ // ' +
      (race.kind === 'orbit' ? 'ОРБИТА КЮГИАНУН' : 'ЗВЁЗДНАЯ ТРАССА 435-4-3') +
      '</small><h2>' +
      mainTitle +
      '</h2><p>' +
      details +
      '</p><div class="finish-reward"><span class="laint-chip" aria-hidden="true"></span>+' +
      earned +
      ' лайнтов' +
      cleanNote +
      '</div>' +
      renderXpBlock(xpInfo) +
      '<div class="finish-actions"><button class="primary" id="again">ПОВТОРИТЬ</button><button id="back">ДАЛЕЕ</button></div></section></div>',
    false
  );
  const congrats = document.createElement('div');
  congrats.className = 'finish-congratulations';
  congrats.textContent = 'ПОЗДРАВЛЯЕМ';
  $('content').querySelector('.finish-desktop').append(congrats);
  state.finishFilm.screens = Array.from($('content').querySelectorAll('.finish-window,.finish-congratulations'));
  const screenLayer = document.createElement('div');
  screenLayer.id = 'finishBackgroundScreens';
  const desktop = $('content').querySelector('.finish-desktop');
  desktop.prepend(screenLayer);
  state.finishFilm.screens.forEach((el) => screenLayer.append(el));
  const foreground = document.createElement('canvas');
  foreground.id = 'finishShipForeground';
  desktop.append(foreground);
  finishCameraInput();
  $('again').onclick = restartRace;
  $('back').onclick = () => openDamageReport({ bayId: currentBaseBayId(), fromRace: true, onDone: garage });
}

export function showTrackRecords() {
  const rows = [
    { key: 'orbit-15000', title: 'Орбита Кюгианун · 15 км', tag: 'Тестовый круг' },
    { key: 'orbit-60000', title: 'Орбита Кюгианун · 60 км', tag: 'Полная орбита' },
    { key: 'highway-27000', title: 'Звездная трасса · 27 км', tag: 'Шоссе' },
    { key: 'fork-small', title: 'Развилка 32 · Малая ветка', tag: 'Палисадники' },
    { key: 'fork-large', title: 'Развилка 32 · Большая ветка', tag: 'Колонии' },
    { key: 'duel-19000', title: 'Янтарный рубеж · 19 км', tag: 'Дуэль 1 на 1' },
  ];
  const body = rows
    .map((r) => {
      const t = laintWallet.bestTimes?.[r.key];
      const meta = laintWallet.bestRecordMeta?.[r.key] || '—';
      return (
        '<div><dt>' +
        r.title +
        ' <small style="opacity:.7">(' +
        r.tag +
        ')</small></dt><dd>' +
        (Number.isFinite(t) ? '<b>' + formatRaceTime(t) + '</b> · ' + meta : 'Нет рекорда') +
        '</dd></div>'
      );
    })
    .join('');
  modal(
    '<small>СВОДКА РЕКОРДОВ</small><h2>Лучшие заезды</h2><p>Лучшее время по всем трассам и класс шасси, на котором поставлен рекорд.</p><dl class="specs">' +
      body +
      '</dl>'
  );
}

export function showHallOfFame(lastDrop = null) {
  const st = laintWallet.stats || {};
  const orbitBoxes = st.orbitBoxes || 0;
  const duelBoxes = st.duelBoxes || 0;
  const dropBanner = lastDrop
    ? '<div class="hallDropBanner"><strong>' + lastDrop.title + '</strong><small>' + lastDrop.detail + '</small></div>'
    : '';
  modal(
    '<small>ЗАЛ СЛАВЫ</small><h2>Победы и трофеи</h2>' +
      dropBanner +
      '<dl class="specs">' +
      '<div><dt>1 место · Орбита Кюгианун</dt><dd>' + (st.orbitWins || 0) + '</dd></div>' +
      '<div><dt>Победы · Янтарный рубеж</dt><dd>' + (st.duelWins || 0) + '</dd></div>' +
      '<div><dt>Финиши · Звёздная трасса</dt><dd>' + (st.starFinishes || 0) + '</dd></div>' +
      '<div><dt>Всего побед / заездов</dt><dd>' + (st.wins || 0) + ' / ' + (st.races || 0) + '</dd></div>' +
      '</dl>' +
      '<div class="hallBoxes">' +
      '<div class="hallBoxCard">' +
      '<div class="hallBoxInfo"><strong>Бокс Орбиты Кюгианун</strong><small>Выдаётся за 1 место на Орбите · Доступно: ' + orbitBoxes + '</small></div>' +
      '<button type="button" class="primary" id="openOrbitBox"' + (orbitBoxes > 0 ? '' : ' disabled') + '>Открыть</button>' +
      '</div>' +
      '<div class="hallBoxCard">' +
      '<div class="hallBoxInfo"><strong>Бокс Янтарного рубежа</strong><small>Выдаётся за победу в дуэли · Доступно: ' + duelBoxes + '</small></div>' +
      '<button type="button" class="primary" id="openDuelBox"' + (duelBoxes > 0 ? '' : ' disabled') + '>Открыть</button>' +
      '</div>' +
      '</div>'
  );
  const oBtn = $('openOrbitBox');
  if (oBtn) {
    oBtn.onclick = () => {
      const reward = openRewardBox('orbit');
      if (reward) {
        playPurchaseSfx();
        showHallOfFame(reward);
      }
    };
  }
  const dBtn = $('openDuelBox');
  if (dBtn) {
    dBtn.onclick = () => {
      const reward = openRewardBox('duel');
      if (reward) {
        playPurchaseSfx();
        showHallOfFame(reward);
      }
    };
  }
}

export function showMarketWelcome() {
  $('panel').classList.remove('arrivalFinish', 'spamFinish', 'shopModal', 'ascendModal', 'hangarModal', 'damageModal');
  $('panel').classList.add('finish');
  $('panel').style.setProperty('--finish-sky', '#071426');
  modal(
    '<small>ЗВЁЗДНАЯ ТРАССА · ПРИБЫТИЕ</small>' +
      '<h2>Звездный рынок</h2>' +
      '<p>Добро пожаловать на Звездный рынок!</p>' +
      '<div class="row"><button type="button" class="primary" id="marketWelcomeOk">Ок</button></div>',
    false
  );
  const okBtn = $('marketWelcomeOk');
  if (okBtn) {
    okBtn.onclick = () => {
      playUiClickSfx();
      $('panel').classList.remove('finish');
      $('panel').style.removeProperty('--finish-sky');
      hideDialog();
      if (state.marketApproach) state.marketApproach.canShop = true;
    };
  }
}

export function openMarketStall(shopId) {
  if (shopId === 'repair') {
    openDamageReport({
      bayId: currentBaseBayId(),
      fromRace: true,
      doneLabel: 'Ок',
      onDone: () => {
        $('panel').classList.remove('damageModal');
        hideDialog();
      },
    });
    return;
  }

  const STALL_META = {
    skins: { title: 'Бар стилей · Скины', accent: '#c084fc', bg: MARKET_SHELVES.skins },
    food: { title: 'Второй этаж · Продукты питания', accent: '#f472b6', bg: MARKET_SHELVES.food, empty: 'Пока в этом разделе товаров нет.' },
    guides: { title: 'Нижний зал · Скилы пилота', accent: '#fb923c', bg: MARKET_SHELVES.guides },
    upgrades: { title: 'Киоск модулей · Запчасти лайнлида', accent: '#4ade80', bg: MARKET_SHELVES.upgrades },
    pawn: { title: 'Лавка · Рынок ростовщиков', accent: '#94a3b8', bg: MARKET_SHELVES.pawn, empty: 'Тут пока пусто.' },
  };
  const meta = STALL_META[shopId];
  if (!meta) return;

  const items = [];
  if (shopId === 'upgrades') {
    for (const spec of SHIP_UPGRADES) {
      const lvl = laintWallet.upgrades[spec.key] ?? 0;
      const maxed = lvl >= spec.prices.length;
      const price = maxed ? 0 : spec.prices[lvl];
      const minLvl = maxed ? 1 : (spec.minLevels?.[lvl] ?? 1);
      const locked = !maxed && laintWallet.level < minLvl;
      const tierImg = UPGRADE_IMAGES[spec.key]?.[Math.min(4, lvl)] || '';
      const btnLabel = maxed
        ? 'МАКС'
        : locked
          ? 'Ур. ' + minLvl
          : '<span class="laint-chip" aria-hidden="true"></span>' + moneyText(price);
      items.push(
        '<div class="shelfItem">' +
          '<div class="shelfItemArt"><img class="shelfItemImg" src="' + tierImg + '" alt="' + spec.title + '"></div>' +
          '<div class="shelfItemName">' + spec.title + ' · ' + lvl + '/' + spec.prices.length + '</div>' +
          '<button type="button" class="shelfPriceTag' + (locked ? ' isLocked' : '') + '" data-upgrade="' + spec.key + '"' +
          (maxed || locked || laintWallet.balance < price ? ' disabled' : '') + '>' + btnLabel + '</button>' +
        '</div>'
      );
    }
  } else if (shopId === 'guides') {
    REACTION_GUIDES.forEach((g, i) => {
      const minLvl = g.minLevel ?? 1;
      const locked = laintWallet.level < minLvl;
      const btnLabel = locked
        ? 'Ур. ' + minLvl
        : '<span class="laint-chip" aria-hidden="true"></span>' + moneyText(g.price);
      items.push(
        '<div class="shelfItem">' +
          '<div class="shelfItemArt art-guide" style="background-size:contain;background-position:center;background-repeat:no-repeat" role="img" aria-label="' + g.title + '"></div>' +
          '<div class="shelfItemName">' + g.title + ' (×' + laintWallet.guides[i] + ')</div>' +
          '<button type="button" class="shelfPriceTag' + (locked ? ' isLocked' : '') + '" data-buy="' + i + '"' +
          (locked || laintWallet.balance < g.price ? ' disabled' : '') + '>' + btnLabel + '</button>' +
        '</div>'
      );
    });
  } else if (shopId === 'skins') {
    const pushSkin = (kind, s) => {
      const owned = laintWallet.skins[kind].includes(s.id);
      const equipped = laintWallet.equipped[kind] === s.id;
      const minLvl = s.minLevel ?? 1;
      const locked = !owned && laintWallet.level < minLvl;
      const cantAfford = !owned && laintWallet.balance < s.price;
      const btnCls = equipped ? ' isEquipped' : locked ? ' isLocked' : '';
      const btnLabel = equipped
        ? 'НАДЕТО'
        : owned
          ? 'НАДЕТЬ'
          : locked
            ? 'Ур. ' + minLvl
            : '<span class="laint-chip" aria-hidden="true"></span>' + moneyText(s.price);
      const previewUrl = skinPreviewUrl(kind, s.id);
      const artHtml = previewUrl
        ? '<img class="shelfItemImg" src="' + previewUrl + '" alt="' + s.title + '">'
        : '<div class="shelfItemSwatch" style="background:' + s.swatch + '"></div>';
      items.push(
        '<div class="shelfItem">' +
          '<div class="shelfItemArt">' + artHtml + '</div>' +
          '<div class="shelfItemName">' + s.title + '</div>' +
          '<button type="button" class="shelfPriceTag' + btnCls + '" data-skin-kind="' + kind + '" data-skin-id="' + s.id + '"' +
          (equipped || locked || cantAfford ? ' disabled' : '') + '>' + btnLabel + '</button>' +
        '</div>'
      );
    };
    SHIP_SKINS.forEach((s) => pushSkin('ship', s));
    PILOT_SKINS.forEach((s) => pushSkin('pilot', s));
  }

  // Distribute items cleanly across the 3-row x 3-bay physical showcase shelf
  const rows = [
    [[], [], []],
    [[], [], []],
    [[], [], []],
  ];
  if (items.length <= 3) {
    // 3 items: place centered at eye-level (row 1: left, center, right)
    items.forEach((it, idx) => rows[1][idx].push(it));
  } else if (items.length <= 6) {
    // 4-6 items: 3 on row 0, remaining on row 1
    items.forEach((it, idx) => rows[Math.floor(idx / 3)][idx % 3].push(it));
  } else {
    // 7-12 items: pack 1 left, 2 center, 1 right per row across 3 rows
    const bayOrder = [
      [0, 0], [0, 1], [0, 2],
      [1, 0], [1, 1], [1, 2],
      [2, 0], [2, 1], [2, 2],
      [0, 1], [1, 1], [2, 1],
    ];
    items.slice(0, 12).forEach((it, idx) => {
      const [r, c] = bayOrder[idx];
      rows[r][c].push(it);
    });
  }

  const rowsHtml = meta.empty
    ? '<div class="marketShelfEmpty">' + meta.empty + '</div>'
    : '<div class="marketShelfRows">' +
      rows
        .map(
          (row) =>
            '<div class="marketShelfRow">' +
            row.map((bay) => '<div class="marketShelfBay">' + bay.join('') + '</div>').join('') +
            '</div>'
        )
        .join('') +
      '</div>';

  $('panel').classList.remove('finish', 'spamFinish', 'arrivalFinish', 'shopModal', 'ascendModal', 'hangarModal', 'damageModal');
  $('panel').classList.add('marketShelfModal');
  $('panel').style.setProperty('--shelf-accent', meta.accent);
  modal(
    '<div class="marketShelfTop">' +
      '<h2>' + meta.title + '</h2>' +
      '<div class="marketShelfActions">' +
      '<div class="shopWallet"><span class="laint-chip" aria-hidden="true"></span><b>' + moneyText(laintWallet.balance) + '</b></div>' +
      '<button type="button" class="marketShelfCloseBtn" id="marketShelfClose" aria-label="Закрыть витрину">✕</button>' +
      '</div>' +
    '</div>' +
    '<div class="marketShelfBoard" id="marketShelfBoard">' +
      '<img class="marketShelfBg" src="' + meta.bg + '" alt="">' +
      rowsHtml +
    '</div>',
    true
  );

  const closeBtn = $('marketShelfClose');
  if (closeBtn) closeBtn.onclick = () => { playUiClickSfx(); hideDialog(); };

  const board = $('marketShelfBoard');
  if (board) {
    board.onclick = (e) => {
      const upBtn = e.target.closest('[data-upgrade]');
      if (upBtn && upgradeShip(upBtn.dataset.upgrade)) {
        playPurchaseSfx();
        openMarketStall('upgrades');
        return;
      }
      const buyBtn = e.target.closest('[data-buy]');
      if (buyBtn && purchaseGuide(Number(buyBtn.dataset.buy))) {
        playPurchaseSfx();
        openMarketStall('guides');
        return;
      }
      const skinBtn = e.target.closest('[data-skin-id]');
      if (skinBtn && buyOrEquipSkin(skinBtn.dataset.skinKind, skinBtn.dataset.skinId)) {
        playPurchaseSfx();
        openMarketStall('skins');
      }
    };
  }
}

