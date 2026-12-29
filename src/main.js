import { state } from './core/state.js';
import { initCanvas, drawSky } from './render/canvas.js';
import { initShipAtlas } from './render/atlas.js';
import { initMeshRenderer } from './render/engine3d.js';
import { buildRoom, showroom, pickCrew } from './render/hangar.js';
import { renderWebglHangar } from './render/hangarWebgl.js';
import { renderWebglRaceBg } from './render/raceWebgl.js';
import { renderWebglMarket, pickMarketShop, orbitMarketCamera, resetMarketCamera } from './render/marketWebgl.js';
import { drawHangarMap, bayWorldPos } from './render/hangarMap.js';
import { onStartingGrid, updateGridFeed, raceScene } from './render/raceScene.js';
import { bindSound, updateSound } from './audio/sound.js';
import { $, updateResume, focusBaseOnBay, syncTheme, modeOptions, hideDialog } from './ui/dom.js';
import { hud } from './ui/hud.js';
import { laintWallet, refreshLaints, purchaseGuide, studyGuide, reactionTicks, useHangarKey, grantXp } from './game/economy.js';
import { startGame, garage, tick, finish, hitField } from './game/simulation.js';
import { tuning, pause, help, result, showGuideShop, showHangarMap, drawPilotPreview, drawShipPreview, drawDamagePreview, openDamageReport, showMarketWelcome, openMarketStall } from './ui/dialogs.js';
import { bindInputs } from './ui/input.js';

state.hooks.onResult = result;
state.hooks.onStartGame = startGame;
state.hooks.onLaunchBlocked = (bayId) => openDamageReport({ bayId, fromRace: false, blocked: true, onDone: hideDialog });
state.hooks.onMarketWelcome = () => {
  resetMarketCamera();
  showMarketWelcome();
};

initCanvas();
initShipAtlas();
initMeshRenderer();
buildRoom();
refreshLaints();
bindSound();
bindInputs();
syncTheme($('route').value || 'orbit');
modeOptions();
focusBaseOnBay(laintWallet.activeBay || 'alpha-1');
updateResume();

for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

let lastTime = 0;
let bank = 0;
let hudTime = 0;

function render(ms) {
  const dt = lastTime ? Math.min(0.18, (ms - lastTime) / 1000) : 0;
  lastTime = ms;
  state.clock += dt;
  bank += dt;
  while (bank >= 1 / 60) {
    tick(1 / 60);
    bank -= 1 / 60;
  }
  if (state.phase === 'countdown' && onStartingGrid()) updateGridFeed();
  const settingsOpen = $('panel').open && $('panel').dataset.window === 'settings';
  if ($('marketOverlay')) $('marketOverlay').hidden = state.phase !== 'market';
  if (state.phase === 'garage') {
    if ($('raceWebgl')) $('raceWebgl').hidden = true;
    if (!settingsOpen) drawSky();
    if (!$('panel').open) {
      const ok = renderWebglHangar();
      if ($('hangarWebgl')) $('hangarWebgl').hidden = !ok;
      if (!ok) showroom();
    }
    drawPilotPreview();
    drawShipPreview();
    drawDamagePreview();
    drawHangarMap();
  } else if (state.phase === 'market') {
    if ($('hangarWebgl')) $('hangarWebgl').hidden = true;
    if ($('raceWebgl')) $('raceWebgl').hidden = true;
    renderWebglMarket(dt);
    drawDamagePreview();
  } else if (state.phase === 'market_welcome') {
    if ($('hangarWebgl')) $('hangarWebgl').hidden = true;
    if ($('raceWebgl')) $('raceWebgl').hidden = true;
  } else if (state.phase === 'result' && state.race.kind === 'fork' && $('panel').classList.contains('arrivalFinish')) {
    if ($('hangarWebgl')) $('hangarWebgl').hidden = true;
    if ($('raceWebgl')) $('raceWebgl').hidden = true;
    // Dedicated destination arrival screen keeps the last frame behind the dialog.
  } else if (!settingsOpen) {
    if ($('hangarWebgl')) $('hangarWebgl').hidden = true;
    const bgOk = renderWebglRaceBg();
    if (!bgOk) state.webglTrackActive = false;
    if ($('raceWebgl')) $('raceWebgl').hidden = !bgOk;
    if (bgOk) state.ctx?.clearRect(0, 0, state.W, state.H);
    else drawSky();
    raceScene();
    drawDamagePreview();
    $('count').textContent = state.phase === 'countdown' && !onStartingGrid() ? String(Math.ceil(state.elapsed)) : '';
    if ((hudTime += dt) > 0.1) {
      hud();
      hudTime = 0;
    }
  }
  updateSound();
  requestAnimationFrame(render);
}

const marketCanvas = $('marketWebgl');
if (marketCanvas) {
  let marketDrag = null;
  let movedDist = 0;
  marketCanvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || $('panel').open) return;
    marketDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    movedDist = 0;
    marketCanvas.setPointerCapture?.(e.pointerId);
  });
  marketCanvas.addEventListener('pointermove', (e) => {
    const tip = $('marketShopTip');
    if (marketDrag && marketDrag.id === e.pointerId) {
      const dx = e.clientX - marketDrag.x;
      const dy = e.clientY - marketDrag.y;
      movedDist += Math.hypot(dx, dy);
      orbitMarketCamera(dx, dy);
      marketDrag.x = e.clientX;
      marketDrag.y = e.clientY;
      if (tip) tip.hidden = true;
      return;
    }
    if ($('panel').open || state.phase !== 'market' || !state.marketApproach?.canShop) {
      if (tip) tip.hidden = true;
      marketCanvas.style.cursor = 'default';
      return;
    }
    const shop = pickMarketShop(e.clientX, e.clientY);
    marketCanvas.style.cursor = shop ? 'pointer' : 'grab';
    if (tip) {
      if (shop) {
        tip.textContent = shop.label;
        tip.style.left = Math.min(window.innerWidth - 220, e.clientX + 14) + 'px';
        tip.style.top = Math.max(12, e.clientY - 34) + 'px';
        tip.hidden = false;
      } else {
        tip.hidden = true;
      }
    }
  });
  const endDrag = (e) => {
    if (!marketDrag || marketDrag.id !== e.pointerId) return;
    const wasClick = movedDist < 8;
    marketDrag = null;
    if (wasClick && !$('panel').open && state.phase === 'market' && state.marketApproach?.canShop) {
      const shop = pickMarketShop(e.clientX, e.clientY);
      if (shop) openMarketStall(shop.id);
    }
  };
  marketCanvas.addEventListener('pointerup', endDrag);
  marketCanvas.addEventListener('pointercancel', endDrag);
}
if ($('marketToBaseBtn')) {
  $('marketToBaseBtn').addEventListener('click', () => {
    if ($('marketOverlay')) $('marketOverlay').hidden = true;
    garage();
  });
}

requestAnimationFrame(render);

window.__ORBITAL_RACE__ = {
  state,
  laintWallet,
  reactionTicks,
  purchaseGuide,
  studyGuide,
  showGuideShop,
  showHangarMap,
  useHangarKey,
  grantXp,
  focusBaseOnBay,
  bayWorldPos,
  tick,
  finish,
  hitField,
  help,
  tuning,
  pause,
  hud,
  pickCrew,
};
