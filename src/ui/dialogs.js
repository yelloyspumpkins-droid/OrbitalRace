import { clamp } from '../core/math.js';
import { save } from '../core/storage.js';
import { state } from '../core/state.js';
import { REACTION_GUIDES, SHIP_UPGRADES } from '../data/constants.js';
import {
  laintWallet,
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
} from '../game/economy.js';
import { $, modal, hideDialog, closeSettings, setCleanScreen, releaseGas } from './dom.js';
import { snap, restartRace, garage, assignRivalNames } from '../game/simulation.js';
import { cameraAt, paint } from '../render/engine3d.js';
import { pilot } from '../render/models.js';
import { photographWinnerLinelead } from '../render/raceScene.js';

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

const SHOP_ART = {
  engine: `<svg viewBox="0 0 180 120" fill="none" aria-hidden="true"><defs><linearGradient id="sg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#1d4ed8"/></linearGradient></defs><rect x="24" y="34" width="96" height="52" rx="10" fill="url(#sg1)" fill-opacity=".28" stroke="#60a5fa" stroke-width="2.5"/><path d="M120 42 L156 32 L156 88 L120 78 Z" fill="#f97316" fill-opacity=".35" stroke="#fb923c" stroke-width="2.5"/><path d="M156 44 L174 60 L156 76" stroke="#fde047" stroke-width="3" stroke-linecap="round"/><circle cx="62" cy="60" r="14" stroke="#93c5fd" stroke-width="2.5"/><path d="M40 48 H84 M40 72 H84" stroke="#38bdf8" stroke-width="2" opacity=".7"/></svg>`,
  booster: `<svg viewBox="0 0 180 120" fill="none" aria-hidden="true"><path d="M36 74 L92 26 L84 56 L144 46 L88 94 L96 64 Z" fill="#f59e0b" fill-opacity=".32" stroke="#fbbf24" stroke-width="2.6" stroke-linejoin="round"/><circle cx="90" cy="60" r="42" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="6 6" opacity=".65"/></svg>`,
  thrusters: `<svg viewBox="0 0 180 120" fill="none" aria-hidden="true"><path d="M90 18 L112 42 H68 Z M90 102 L112 78 H68 Z M26 60 L50 38 V82 Z M154 60 L130 38 V82 Z" fill="#22d3ee" fill-opacity=".26" stroke="#67e8f9" stroke-width="2.2" stroke-linejoin="round"/><circle cx="90" cy="60" r="16" fill="#0ea5e9" fill-opacity=".35" stroke="#bae6fd" stroke-width="2.5"/></svg>`,
  guide: `<svg viewBox="0 0 180 120" fill="none" aria-hidden="true"><rect x="44" y="20" width="92" height="80" rx="8" fill="#6366f1" fill-opacity=".26" stroke="#a5b4fc" stroke-width="2.5"/><path d="M62 20 V100" stroke="#818cf8" stroke-width="2.5"/><path d="M74 42 H122 M74 56 H114 M74 70 H106" stroke="#e0e7ff" stroke-width="2.5" stroke-linecap="round"/><circle cx="118" cy="82" r="9" fill="#38bdf8" fill-opacity=".5" stroke="#bae6fd" stroke-width="2"/></svg>`,
};

export function showGuideShop(tab = 'ship') {
  const isShip = tab === 'ship';
  const cards = isShip
    ? SHIP_UPGRADES.map((spec) => {
        const lvl = laintWallet.upgrades[spec.key] ?? 0;
        const maxed = lvl >= spec.prices.length;
        const price = maxed ? 0 : spec.prices[lvl];
        return (
          '<article class="shopCard">' +
          '<div class="shopCardHead"><h3>' +
          spec.title +
          '</h3><p>' +
          spec.desc +
          '</p></div>' +
          '<div class="shopCardArt">' +
          (SHOP_ART[spec.key] || SHOP_ART.engine) +
          '</div>' +
          '<div class="shopCardFoot"><span class="shopCardMeta">Уровень ' +
          lvl +
          ' / ' +
          spec.prices.length +
          '</span><button type="button" class="shopBuyBtn" data-upgrade="' +
          spec.key +
          '" ' +
          (maxed || laintWallet.balance < price ? 'disabled' : '') +
          '>' +
          (maxed ? 'МАКС' : '<span class="laint-chip" aria-hidden="true"></span>' + moneyText(price)) +
          '</button></div></article>'
        );
      }).join('')
    : REACTION_GUIDES.map(
        (g, i) =>
          '<article class="shopCard">' +
          '<div class="shopCardHead"><h3>' +
          g.title +
          '</h3><p>Реакция −' +
          secondsText(g.ticks) +
          '</p></div>' +
          '<div class="shopCardArt">' +
          SHOP_ART.guide +
          '</div>' +
          '<div class="shopCardFoot"><span class="shopCardMeta">В наличии: ' +
          laintWallet.guides[i] +
          '</span><button type="button" class="shopBuyBtn" data-buy="' +
          i +
          '" ' +
          (laintWallet.balance < g.price ? 'disabled' : '') +
          ' aria-label="Купить: ' +
          g.title +
          ', ' +
          moneyText(g.price) +
          ' лайнтов"><span class="laint-chip" aria-hidden="true"></span>' +
          moneyText(g.price) +
          '</button></div></article>'
      ).join('');

  $('panel').classList.add('shopModal');
  modal(
    '<div class="shopShell">' +
      '<div class="shopTop">' +
      '<button type="button" id="shopBack" aria-label="Назад">‹</button>' +
      '<h2>МАГАЗИН</h2>' +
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
      !isShip +
      '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg><span>Пилот</span></button>' +
      '<button type="button" data-shop-tab="soon" disabled><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><span>Скоро</span></button>' +
      '</nav>' +
      '<div id="guideShelf" class="shopRail" role="region" aria-label="Витрина товаров">' +
      cards +
      '</div></div></div>',
    false
  );
  $('shopBack').onclick = hideDialog;
  $('content').querySelector('.shopTabs').onclick = (e) => {
    const btn = e.target.closest('[data-shop-tab]:enabled');
    if (btn) showGuideShop(btn.dataset.shopTab);
  };
  const shelf = $('guideShelf');
  shelf.onclick = (e) => {
    const buyBtn = e.target.closest('[data-buy]');
    if (buyBtn && purchaseGuide(Number(buyBtn.dataset.buy))) {
      showGuideShop('pilot');
      return;
    }
    const upBtn = e.target.closest('[data-upgrade]');
    if (upBtn && upgradeShip(upBtn.dataset.upgrade)) {
      showGuideShop('ship');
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
  list.innerHTML = '<h3>Руководства по скорости</h3>' + (owned || '<p>Пока нет руководств.</p>') + '<button data-store>В магазин</button>';
  list.onclick = (e) => {
    if (e.target.closest('[data-store]')) {
      showGuideShop('pilot');
      return;
    }
    const button = e.target.closest('[data-study]');
    if (button && studyGuide(Number(button.dataset.study))) tuning('pilot');
  };
  $('content').append(list);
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
  const skins = document.createElement('button');
  skins.type = 'button';
  skins.className = 'pilotSkins';
  skins.textContent = 'Скины';
  skins.disabled = true;
  content.append(info, surface, skins);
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
    state.glints = [];
    state.displayOffset = [0, 0, 0];
    state.modelTransform = null;
    cameraAt([0, 1.39, 0], 6, angle, tilt, w * 0.5, h * 0.5, Math.min(h * 1.73, w * 2.9));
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

function attachShipStoreLink() {
  const box = document.createElement('section');
  box.className = 'guideInventory';
  const summary = SHIP_UPGRADES.map(
    (spec) => spec.title + ': ур. ' + (laintWallet.upgrades[spec.key] ?? 0) + '/' + spec.prices.length
  ).join(' · ');
  box.innerHTML = '<h3>Улучшения лайнлида</h3><p>' + summary + '</p><button type="button" data-store-ship>В магазин</button>';
  box.onclick = (e) => {
    if (e.target.closest('[data-store-ship]')) showGuideShop('ship');
  };
  $('content').append(box);
}

export function tuning(tab = 'ship') {
  if (state.phase !== 'garage' || state.bay !== 0) return;
  if (!state.crewHintDismissed) {
    state.crewHintDismissed = true;
    save('crewHintDismissed', true);
    const hint = $('bayStatus');
    if (hint) hint.hidden = true;
  }
  const shipTab = tab === 'ship';
  const stats = playerStats();
  const story = shipTab
    ? 'Свой первый лайнлид Rill собрал вместе с другом. За основу взяли старый транспорт, который Дорожное министерство списало в плачевном состоянии. Он готов развалиться в любой момент, но Rill им дорожит. Именно на нём он выиграл свою первую гонку.'
    : 'Загадочный гонщик, чья личность остаётся тайной для всех. Rill ворвался в мир гонок на самосборном лайнлиде и поразил всех своим мастерством.';
  const values = shipTab
    ? [
        ['Масса', '15 т'],
        ['Предельная скорость', stats.maxKmh + ' км/ч'],
        ['Разгон до максимума', stats.accelerationTime + ' с'],
        ['Маневренность', '+' + Math.round((stats.maneuverBoost - 1) * 100) + '%'],
      ]
    : [['Пауза реакции', secondsText(reactionTicks())]];
  modal(
    '<small>ХАРАКТЕРИСТИКИ ЭКИПАЖА</small><h2>' +
      (shipTab ? 'Самосбор MK.I' : 'Rill') +
      '</h2><div class="row"><button id="st" aria-pressed="' +
      shipTab +
      '">Лайнлид</button><button id="pt" aria-pressed="' +
      !shipTab +
      '">Пилот</button></div><p>' +
      story +
      '</p>' +
      (values.length
        ? '<dl class="specs">' + values.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join('') + '</dl>'
        : '')
  );
  if (!shipTab) {
    attachGuideInventory();
    openPilotPreview();
  } else {
    state.pilotView = null;
    attachShipStoreLink();
  }
  $('st').onclick = () => tuning();
  $('pt').onclick = () => tuning('pilot');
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
      '</small><h2>Пауза</h2><p>Позиции и скорость сохранены на этом устройстве.</p><div class="row"><button class="primary" id="cont">Продолжить</button><button id="restart">Начать заново</button><button id="back">В ангар</button></div>',
    false
  );
  $('cont').onclick = () => {
    hideDialog();
    state.phase = prev;
  };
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
      '<small>ИТОГ ЗАЕЗДА</small><h2>Вы проиграли</h2><p>Все соперники завершили круг раньше вас.</p><div class="row"><button class="primary" id="again">Начать заново</button><button id="back">В гараж</button></div>',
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
      '<small>ИТОГ ЗАЕЗДА</small><h2>Столкновение</h2><p>Лайнлид разрушен. Начните новый заезд с линии старта.</p><div class="row"><button class="primary" id="again">Повторить</button><button id="back">В ангар</button></div>',
      false
    );
    $('again').onclick = restartRace;
    $('back').onclick = garage;
    return;
  }
  const { race, bots } = state;
  const cleanRun = (race.barrierHits ?? 0) === 0;
  const record = recordBestTime(race);
  const recordNote = record.isNew ? ' · НОВЫЙ РЕКОРД!' : ' · Рекорд ' + formatRaceTime(record.best);
  const cleanNote = cleanRun ? ' (чистый заезд +30%)' : '';
  if (race.kind === 'fork') {
    const small = race.branch === 'small';
    const destination = small ? 'Космические палисадники' : 'Ньевинские колонии';
    const earned = awardLaints(race, 1, 1);
    $('panel').classList.remove('spamFinish');
    $('panel').classList.add('arrivalFinish');
    modal(
      '<small>ИТОГ ЗАЕЗДА</small><h2>Добро<br>пожаловать!</h2><p class="destination ' +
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
        '</div><div class="row"><button class="primary" id="again">Повторить</button><button id="back">В ангар</button></div>',
      false
    );
    $('again').onclick = restartRace;
    $('back').onclick = garage;
    return;
  }
  assignRivalNames();
  const standings = [
    { alias: 'Rill', z: race.length, finishedAt: race.time, botIndex: -1, isPlayer: true },
    ...bots.map((bot, i) => ({
      alias: bot.alias,
      z: bot.z,
      finishedAt: bot.finishedAt ?? (bot.z >= race.length ? race.time : Infinity),
      botIndex: i,
      isPlayer: false,
      dnf: bot.destroyedAt != null,
    })),
  ].sort((a, b) => Number(!!a.dnf) - Number(!!b.dnf) || a.finishedAt - b.finishedAt || b.z - a.z || (a.isPlayer ? -1 : 1));
  const winner = standings[0];
  const last = standings[standings.length - 1];
  const rank = standings.findIndex((entry) => entry.isPlayer) + 1;
  const mainTitle = rank === 1 ? 'ПОБЕДА!' : rank + ' МЕСТО';
  const earned = awardLaints(race, rank, standings.length);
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
      '</div><div class="finish-actions"><button class="primary" id="again">ПОВТОРИТЬ</button><button id="back">В АНГАР</button></div></section></div>',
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
  $('back').onclick = garage;
}
