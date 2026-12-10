import { clamp } from '../core/math.js';
import { save } from '../core/storage.js';
import { state } from '../core/state.js';
import { REACTION_GUIDES, SHIP_UPGRADES, RACE_MISSIONS, SHIP_SKINS, PILOT_SKINS } from '../data/constants.js';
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
} from '../game/economy.js';
import { $, modal, hideDialog, closeSettings, setCleanScreen, releaseGas } from './dom.js';
import { snap, restartRace, garage, assignRivalNames } from '../game/simulation.js';
import { cameraAt, paint } from '../render/engine3d.js';
import { pilot } from '../render/models.js';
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
        return (
          '<article class="shopCard">' +
          '<div class="shopCardHead"><h3>' +
          s.title +
          '</h3><p>' +
          s.desc +
          '</p></div>' +
          '<div class="skinSwatch" style="background:' +
          s.swatch +
          '"><span>' +
          tag +
          '</span></div>' +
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
        return (
          '<article class="shopCard">' +
          '<div class="shopCardHead"><h3>' +
          spec.title +
          '</h3><p>' +
          spec.desc +
          '</p></div>' +
          '<div class="shopCardArt art-' +
          spec.key +
          '" role="img" aria-label="' +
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
  skins.onclick = () => {
    playUiClickSfx();
    showGuideShop('skins');
  };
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

function levelMilestone(lvl) {
  if (lvl <= 1) return 'Старт карьеры';
  const bonus = milestoneBonusLabel(lvl);
  return '+' + moneyText(lvl * 100) + ' лайнтов' + (bonus ? ' · ' + bonus : '');
}

export function showMissions() {
  const doneCount = RACE_MISSIONS.filter((m) => laintWallet.missions[m.id]).length;
  const contract = activeContract();
  const cPct = clamp((contract.progress / contract.target) * 100, 0, 100).toFixed(1);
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
      '. Контракт обновляется автоматически после выполнения.</p>' +
      contractHtml +
      '<section class="missionList">' +
      rows +
      '</section>',
    true
  );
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
    const isMile = lvl % 10 === 0;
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
    ['highway-20000', 'Шоссе · 20 км'],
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
  if (race.kind === 'fork') {
    const small = race.branch === 'small';
    const destination = small ? 'Космические палисадники' : 'Ньевинские колонии';
    const earned = awardLaints(race, 1, 1);
    const xpInfo = awardRaceXp(race, 1, record.isNew);
    if (xpInfo.leveledUp) playLevelUpSfx();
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
        '</div>' +
        renderXpBlock(xpInfo) +
        '<div class="row"><button class="primary" id="again">Повторить</button><button id="back">В ангар</button></div>',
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
      '<div class="finish-actions"><button class="primary" id="again">ПОВТОРИТЬ</button><button id="back">В АНГАР</button></div></section></div>',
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
