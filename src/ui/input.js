import { clamp } from '../core/math.js';
import { read, save } from '../core/storage.js';
import { state } from '../core/state.js';
import { snap, startGame } from '../game/simulation.js';
import { pickCrew } from '../render/hangar.js';
import { pickCrewWebgl } from '../render/hangarWebgl.js';
import { pickRaceMarketShop } from '../render/raceWebgl.js';
import {
  $,
  hideDialog,
  closeFleet,
  closeSettings,
  setCleanScreen,
  refreshGas,
  releaseGas,
  refreshBrake,
  releaseBrake,
  syncTheme,
  modeOptions,
  syncModeUi,
  selectBay,
  currentBaseBayId,
  focusBaseOnBay,
} from './dom.js';
import { laintWallet } from '../game/economy.js';
import { tuning, pause, help, showGuideShop, showAscension, showMissions, showSaveTransfer, showHangarMap, showTrackRecords, showHallOfFame, openSettingsWindow, finishHudLayoutEditor, openMarketStall } from './dialogs.js';
import { drawFullTrackMap } from './hud.js';

const SENS_LEVELS = [
  { val: 0.7, label: '70% (плавная)' },
  { val: 1, label: '100% (обычная)' },
  { val: 1.35, label: '135% (высокая)' },
];

export function bindInputs() {
  // Prevent selecting or copying any text anywhere in the game (except save transfer textarea).
  const allowSaveCopy = (e) => e.target?.closest?.('.saveBox textarea');
  document.addEventListener('selectstart', (e) => {
    if (!allowSaveCopy(e)) e.preventDefault();
  });
  document.addEventListener('copy', (e) => {
    if (!allowSaveCopy(e)) e.preventDefault();
  });
  document.addEventListener('cut', (e) => {
    if (!allowSaveCopy(e)) e.preventDefault();
  });

  $('prevShip').onclick = () => selectBay(-1);
  $('nextShip').onclick = () => selectBay(1);

  $('routeCard').onclick = () => {
    syncModeUi();
    $('routes').showModal();
  };
  $('routesClose').onclick = () => $('routes').close();
  if ($('garageShopBtn')) $('garageShopBtn').onclick = () => showGuideShop();
  if ($('hallOfFameBtn')) $('hallOfFameBtn').onclick = () => showHallOfFame();
  if ($('garageAscendBadge')) $('garageAscendBadge').onclick = () => showAscension();
  if ($('recordsBtn')) {
    $('recordsBtn').onclick = () => {
      $('routes').close();
      showTrackRecords();
    };
  }
  for (const route of ['orbit', 'star', 'duel']) {
    $('pick' + route).onclick = () => {
      if ($('route').value !== route) {
        syncTheme(route);
        modeOptions();
      } else if (!$('mode').value) {
        modeOptions();
      }
      $('routes').close();
    };
  }
  document.querySelectorAll('.routeModeBtn').forEach((btn) => {
    btn.onclick = () => {
      const route = btn.dataset.route;
      const mode = btn.dataset.mode;
      if ($('route').value !== route) {
        syncTheme(route);
        modeOptions();
      }
      $('mode').value = mode;
      syncModeUi();
      $('routes').close();
    };
  });

  $('fleetToggle').onclick = () => {
    const open = $('fleetMenu').hidden;
    closeSettings();
    $('fleetMenu').hidden = !open;
    $('fleetToggle').setAttribute('aria-expanded', String(open));
    if (open) $('fleetMenu').querySelector('button').focus();
  };
  $('fleetMenu').onclick = (e) => {
    const page = e.target.closest('button:enabled')?.dataset.page;
    if (!page) return;
    closeFleet();
    $('fleetToggle').focus();
    if (page === 'hangar') showHangarMap();
    if (page === 'shop') showGuideShop();
    if (page === 'ascend') showAscension();
    if (page === 'missions') showMissions();
    if (page === 'routes') $('routes').showModal();
    if (page === 'pilots' || page === 'ships') {
      if (!currentBaseBayId()) focusBaseOnBay(laintWallet.activeBay || 'alpha-1');
      tuning(page === 'pilots' ? 'pilot' : 'ship');
    }
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#fleetMenu,#fleetToggle')) closeFleet();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('fleetMenu').hidden) {
      closeFleet();
      $('fleetToggle').focus();
    }
  });

  $('settingsToggle').onclick = () => {
    closeFleet();
    if (state.phase === 'garage') {
      openSettingsWindow();
      return;
    }
    const open = $('settingsMenu').hidden;
    $('settingsMenu').hidden = !open;
    $('settingsToggle').setAttribute('aria-expanded', String(open));
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('header .tools')) closeSettings();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSettings();
  });

  function syncSettingsUI() {
    const mus = $('musicToggle');
    if (mus) {
      mus.setAttribute('aria-pressed', String(state.prefs.music));
      mus.textContent = 'Музыка: ' + (state.prefs.music ? 'Вкл' : 'Выкл');
    }
    const inv = $('invertYToggle');
    if (inv) {
      inv.setAttribute('aria-pressed', String(state.prefs.invertY));
      inv.textContent = 'Ось Y: ' + (state.prefs.invertY ? 'Инверсия' : 'Обычная');
    }
    const sens = $('sensToggle');
    if (sens) {
      const cur = SENS_LEVELS.find((s) => Math.abs(s.val - state.prefs.sensitivity) < 0.05) || SENS_LEVELS[1];
      sens.textContent = 'Чувствительность: ' + cur.label;
    }
    const lock = $('lockCamToggle');
    if (lock) {
      lock.setAttribute('aria-pressed', String(state.prefs.lockRaceCam));
      lock.textContent = 'Камера в гонке: ' + (state.prefs.lockRaceCam ? 'Фикс.' : 'Свободная');
    }
    const flt = $('floatStickToggle');
    if (flt) {
      flt.setAttribute('aria-pressed', String(state.prefs.floatingStick));
      flt.textContent = 'Джойстик: ' + (state.prefs.floatingStick ? 'Плавающий' : 'Фикс.');
    }
  }
  syncSettingsUI();

  if ($('openHelp')) {
    $('openHelp').onclick = () => {
      closeSettings();
      help();
    };
  }
  if ($('musicToggle')) {
    $('musicToggle').onclick = () => {
      state.prefs.music = !state.prefs.music;
      save('pref_music', state.prefs.music);
      syncSettingsUI();
    };
  }
  if ($('invertYToggle')) {
    $('invertYToggle').onclick = () => {
      state.prefs.invertY = !state.prefs.invertY;
      save('pref_invertY', state.prefs.invertY);
      syncSettingsUI();
    };
  }
  if ($('sensToggle')) {
    $('sensToggle').onclick = () => {
      const idx = SENS_LEVELS.findIndex((s) => Math.abs(s.val - state.prefs.sensitivity) < 0.05);
      const next = SENS_LEVELS[(idx + 1) % SENS_LEVELS.length];
      state.prefs.sensitivity = next.val;
      save('pref_sensitivity', next.val);
      syncSettingsUI();
    };
  }
  if ($('lockCamToggle')) {
    $('lockCamToggle').onclick = () => {
      state.prefs.lockRaceCam = !state.prefs.lockRaceCam;
      save('pref_lockRaceCam', state.prefs.lockRaceCam);
      syncSettingsUI();
    };
  }
  if ($('floatStickToggle')) {
    $('floatStickToggle').onclick = () => {
      state.prefs.floatingStick = !state.prefs.floatingStick;
      save('pref_floatingStick', state.prefs.floatingStick);
      syncSettingsUI();
    };
  }
  if ($('saveTransferBtn')) {
    $('saveTransferBtn').onclick = () => {
      closeSettings();
      showSaveTransfer();
    };
  }
  if ($('resetCam')) {
    $('resetCam').onclick = () => {
      state.yaw = 0;
      state.pitch = 0.2;
      state.zoom = 1;
      $('resetCam').hidden = true;
    };
  }

  $('start').onclick = () => startGame();
  $('pause').onclick = pause;
  $('close').onclick = hideDialog;
  $('panel').oncancel = (e) => {
    if ($('close').hidden) {
      e.preventDefault();
      ($('cont') || $('helpBack'))?.click();
    }
  };

  $('cleanScreen').onclick = () => {
    if (!['countdown', 'race', 'paused', 'wreck'].includes(state.phase)) return;
    setCleanScreen(!document.body.classList.contains('cleanRaceUI'));
    closeSettings();
  };
  $('exitCleanBtn').onclick = () => {
    setCleanScreen(false);
  };

  const keys = state.keys;
  const steerKeys = new Set(['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown']);

  function updateSteer() {
    const kx = Number(keys.has('arrowright') || keys.has('d')) - Number(keys.has('arrowleft') || keys.has('a'));
    const ky = Number(keys.has('arrowup') || keys.has('w')) - Number(keys.has('arrowdown') || keys.has('s'));
    const ySign = state.prefs.invertY ? -1 : 1;
    state.steer.x = clamp(kx + state.joySteer.x, -1, 1);
    state.steer.y = clamp((ky + state.joySteer.y) * ySign, -1, 1);
  }

  let joystick = null;
  let stickFloating = false;
  function resetStickPosition() {
    if (!stickFloating) return;
    stickFloating = false;
    const stick = $('stick');
    stick.style.left = '';
    stick.style.top = '';
    stick.style.bottom = '';
  }

  function clearSteer() {
    joystick = null;
    keys.clear();
    state.joySteer.x = 0;
    state.joySteer.y = 0;
    state.steer.x = 0;
    state.steer.y = 0;
    $('knob').style.transform = '';
    resetStickPosition();
  }

  const canDrive = () => ['race', 'countdown'].includes(state.phase) && !$('panel').open;

  $('gas').onpointerdown = (e) => {
    if (!canDrive() || e.button !== 0) return;
    e.preventDefault();
    try {
      $('gas').setPointerCapture(e.pointerId);
    } catch {}
    state.gasInputs.add(e.pointerId);
    refreshGas();
  };
  $('gas').onpointerup =
    $('gas').onpointercancel =
    $('gas').onlostpointercapture =
      (e) => {
        state.gasInputs.delete(e.pointerId);
        refreshGas();
      };

  const brakeBtn = $('brake');
  if (brakeBtn) {
    brakeBtn.onpointerdown = (e) => {
      if (!canDrive() || e.button !== 0) return;
      e.preventDefault();
      try {
        brakeBtn.setPointerCapture(e.pointerId);
      } catch {}
      state.brakeInputs.add(e.pointerId);
      refreshBrake();
    };
    brakeBtn.onpointerup =
      brakeBtn.onpointercancel =
      brakeBtn.onlostpointercapture =
        (e) => {
          state.brakeInputs.delete(e.pointerId);
          refreshBrake();
        };
  }

  window.addEventListener('blur', () => {
    releaseGas();
    releaseBrake();
    clearSteer();
  });

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (e.code === 'Space' && canDrive()) {
      e.preventDefault();
      state.gasInputs.add('space');
      refreshGas();
      return;
    }
    if ((e.key === 'Shift' || e.key === 'Control') && canDrive()) {
      e.preventDefault();
      state.brakeInputs.add(e.key);
      refreshBrake();
      return;
    }
    if (k === 'escape' && !$('panel').open) {
      pause();
      return;
    }
    if (state.phase !== 'race' || $('panel').open) return;
    if (steerKeys.has(k)) {
      e.preventDefault();
      keys.add(k);
      updateSteer();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      state.gasInputs.delete('space');
      refreshGas();
    }
    if (e.key === 'Shift' || e.key === 'Control') {
      state.brakeInputs.delete(e.key);
      refreshBrake();
    }
    const k = e.key.toLowerCase();
    if (keys.delete(k)) updateSteer();
  });

  function steer(e) {
    if (!canDrive()) {
      release();
      return;
    }
    const r = $('stick').getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dx = e.clientX - r.left - r.width / 2;
    const dy = r.top + r.height / 2 - e.clientY;
    const maxR = r.width * 0.29;
    const d = Math.hypot(dx, dy);
    if (d > 0) {
      const clamped = Math.min(d, maxR);
      const v = clamped / d;
      const norm = clamped / maxR;
      $('knob').style.transform = 'translate(' + dx * v + 'px,' + -dy * v + 'px)';
      // 10% radial deadzone for comfortable touch control on tablets/phones.
      if (norm < 0.1) {
        state.joySteer.x = 0;
        state.joySteer.y = 0;
      } else {
        const scaled = (norm - 0.1) / 0.9;
        state.joySteer.x = (dx / d) * scaled;
        state.joySteer.y = (dy / d) * scaled;
      }
    } else {
      state.joySteer.x = 0;
      state.joySteer.y = 0;
    }
    updateSteer();
  }

  function release() {
    joystick = null;
    state.joySteer.x = 0;
    state.joySteer.y = 0;
    $('knob').style.transform = '';
    resetStickPosition();
    updateSteer();
  }

  $('stick').onpointerdown = (e) => {
    if (!canDrive()) return;
    e.preventDefault();
    e.stopPropagation();
    joystick = e.pointerId;
    try {
      $('stick').setPointerCapture(joystick);
    } catch {}
    steer(e);
  };
  $('stick').onlostpointercapture = (e) => {
    if (e.pointerId === joystick && !stickFloating) release();
  };
  window.addEventListener('pointermove', (e) => {
    if (joystick !== null && e.pointerId === joystick) {
      steer(e);
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (joystick !== null && e.pointerId === joystick) release();
  });
  window.addEventListener('pointercancel', (e) => {
    if (joystick !== null && e.pointerId === joystick) release();
  });

  const canvas = state.canvas;
  const fingers = state.fingers;
  let drag = 0;
  let pinch = 0;
  let hitTime = 0;
  function spacing() {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  canvas.onpointerdown = (e) => {
    // Optional floating joystick when touching left 45% of screen during race.
    if (
      state.prefs.floatingStick &&
      e.pointerType !== 'mouse' &&
      canDrive() &&
      e.clientX < state.W * 0.45 &&
      e.clientY > state.H * 0.25
    ) {
      e.preventDefault();
      const stick = $('stick');
      const raceRect = $('race').getBoundingClientRect();
      const r = stick.getBoundingClientRect();
      const w = r.width || 112;
      const h = r.height || 112;
      const halfW = w / 2;
      const halfH = h / 2;
      stickFloating = true;
      stick.style.left = clamp(e.clientX - raceRect.left - halfW, 8, Math.max(8, raceRect.width * 0.5 - w)) + 'px';
      stick.style.top = clamp(e.clientY - raceRect.top - halfH, 8, Math.max(8, raceRect.height - h - 8)) + 'px';
      stick.style.bottom = 'auto';
      joystick = e.pointerId;
      try {
        canvas.setPointerCapture(joystick);
      } catch {}
      steer(e);
      return;
    }
    state.hoverPoint = null;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) drag = 0;
    else if (fingers.size === 2) {
      pinch = spacing();
      drag = 100;
    }
  };
  canvas.onpointermove = (e) => {
    if (state.phase === 'garage' && e.pointerType === 'mouse') {
      state.hoverPoint = fingers.size ? null : { x: e.clientX, y: e.clientY };
    }
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    drag += Math.hypot(dx, dy);
    last.x = e.clientX;
    last.y = e.clientY;
    if (fingers.size === 2) {
      const d = spacing();
      if (d > 2 && pinch > 2) state.zoom = clamp((state.zoom * pinch) / d, 0.72, 1.55);
      pinch = d;
    } else if (state.phase !== 'garage' && !state.prefs.lockRaceCam) {
      state.yaw += dx * 0.008;
      state.pitch = clamp(state.pitch + dy * 0.006, -1.43, 1.43);
    }
  };
  canvas.onpointerup = (e) => {
    fingers.delete(e.pointerId);
    if (state.phase === 'garage' && e.pointerType === 'mouse') {
      state.hoverPoint = { x: e.clientX, y: e.clientY };
    }
    if (drag < (state.phase === 'market' ? 18 : 6)) {
      if (state.phase === 'garage') {
        const tab = pickCrewWebgl(e.clientX, e.clientY) ?? pickCrew(e.clientX, e.clientY);
        if (tab) tuning(tab);
      } else if (state.phase === 'market' && state.marketApproach?.canShop && !$('panel').open) {
        const shop = pickRaceMarketShop(e.clientX, e.clientY);
        if (shop) {
          state.marketLastTapAt = performance.now();
          openMarketStall(shop.id);
          return;
        }
      } else if (performance.now() - hitTime < 350) {
        state.yaw = 0;
        state.pitch = 0.2;
        state.zoom = 1;
      }
      hitTime = performance.now();
    }
  };
  canvas.onpointercancel = (e) => {
    fingers.delete(e.pointerId);
    state.hoverPoint = null;
  };
  canvas.onpointerleave = () => {
    state.hoverPoint = null;
    canvas.style.cursor = '';
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    state.zoom = clamp(state.zoom * Math.exp(e.deltaY * 0.001), 0.72, 1.55);
  };

  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearSteer();
      pause();
    }
  });
  window.addEventListener('pagehide', () => {
    if (['race', 'countdown', 'paused'].includes(state.phase)) save('checkpoint', snap());
  });

  const hudLayout = read('hudLayout', {}) || {};
  const hudTargets = [
    ['hud', document.querySelector('#race .hud')],
    ['posGrid', $('posGrid')],
    ['radar', $('radar')],
    ['rearMirror', $('rearMirror')],
    ['raceActions', document.querySelector('#race .raceActions')],
  ];
  const applyHudPos = (el, pos) => {
    if (!el || !pos || typeof pos.left !== 'number' || typeof pos.top !== 'number') return;
    el.style.left = `${pos.left}px`;
    el.style.top = `${pos.top}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.transform = 'none';
  };
  const resetHudPositions = () => {
    for (const [key, el] of hudTargets) {
      delete hudLayout[key];
      if (!el) continue;
      el.style.left = '';
      el.style.top = '';
      el.style.right = '';
      el.style.bottom = '';
      el.style.transform = '';
    }
    save('hudLayout', hudLayout);
  };
  window.addEventListener('orbital:resetHudLayout', resetHudPositions);
  if ($('hudEditReset')) $('hudEditReset').onclick = resetHudPositions;
  if ($('hudEditDone')) $('hudEditDone').onclick = finishHudLayoutEditor;

  let fullMapPrevPhase = null;
  const openFullMap = (e) => {
    if (e) e.stopPropagation();
    if (state.hudEditing || !['race', 'countdown'].includes(state.phase)) return;
    const dlg = $('fullMapDialog');
    if (!dlg || dlg.open) return;
    fullMapPrevPhase = state.phase;
    releaseGas();
    state.phase = 'paused';
    drawFullTrackMap($('fullTrackmap'));
    dlg.showModal();
  };
  const closeFullMap = () => {
    const dlg = $('fullMapDialog');
    if (dlg && dlg.open) dlg.close();
    if (fullMapPrevPhase) {
      state.phase = fullMapPrevPhase;
      fullMapPrevPhase = null;
    }
  };
  if ($('mapExpandBtn')) $('mapExpandBtn').onclick = openFullMap;
  if ($('fullMapClose')) $('fullMapClose').onclick = closeFullMap;
  if ($('fullMapDialog')) {
    $('fullMapDialog').addEventListener('cancel', (e) => {
      e.preventDefault();
      closeFullMap();
    });
  }

  for (const [key, el] of hudTargets) {
    if (hudLayout[key]) applyHudPos(el, hudLayout[key]);
    if (!el) continue;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;
    let pid = null;
    el.addEventListener('pointerdown', (e) => {
      if (!state.hudEditing || e.button > 0) return;
      e.preventDefault();
      pid = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      const parent = $('race').getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      origLeft = rect.left - parent.left;
      origTop = rect.top - parent.top;
      dragging = true;
      el.classList.add('isHudDragging');
      try {
        el.setPointerCapture(pid);
      } catch {
        // ignore
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging || pid !== e.pointerId) return;
      e.preventDefault();
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const parent = $('race').getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      const left = clamp(Math.round(origLeft + dx), 4, Math.max(4, Math.round(parent.width - rect.width - 4)));
      const top = clamp(Math.round(origTop + dy), 4, Math.max(4, Math.round(parent.height - rect.height - 4)));
      applyHudPos(el, { left, top });
      hudLayout[key] = { left, top };
    });
    const finishDrag = (e) => {
      if (pid !== e.pointerId) return;
      if (dragging) {
        dragging = false;
        el.classList.remove('isHudDragging');
        save('hudLayout', hudLayout);
      }
      pid = null;
    };
    el.addEventListener('pointerup', finishDrag);
    el.addEventListener('pointercancel', finishDrag);
  }
}
