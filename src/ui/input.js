import { clamp } from '../core/math.js';
import { save } from '../core/storage.js';
import { state } from '../core/state.js';
import { snap, startGame } from '../game/simulation.js';
import { pickCrew } from '../render/hangar.js';
import {
  $,
  hideDialog,
  closeFleet,
  closeSettings,
  setCleanScreen,
  refreshGas,
  releaseGas,
  syncTheme,
  modeOptions,
  selectBay,
} from './dom.js';
import { tuning, pause, showGuideShop } from './dialogs.js';

export function bindInputs() {
  // Prevent selecting or copying any text anywhere in the game.
  document.addEventListener('selectstart', (e) => e.preventDefault());
  document.addEventListener('copy', (e) => e.preventDefault());
  document.addEventListener('cut', (e) => e.preventDefault());

  $('prevShip').onclick = () => selectBay(-1);
  $('nextShip').onclick = () => selectBay(1);

  $('routeCard').onclick = () => $('routes').showModal();
  $('routesClose').onclick = () => $('routes').close();
  for (const route of ['orbit', 'star']) {
    $('pick' + route).onclick = () => {
      if ($('route').value !== route) {
        syncTheme(route);
        modeOptions();
      }
      $('routes').close();
    };
  }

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
    if (page === 'shop') showGuideShop();
    if (page === 'routes') $('routes').showModal();
    if (page === 'pilots' || page === 'ships') {
      if (state.bay !== 0) selectBay(state.bay === 1 ? -1 : 1);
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

  $('start').onclick = () => startGame();
  $('pause').onclick = pause;
  $('close').onclick = hideDialog;
  $('panel').oncancel = (e) => {
    if ($('close').hidden) {
      e.preventDefault();
      $('cont')?.click();
    }
  };

  $('cleanScreen').onclick = () => {
    if (!['countdown', 'race', 'paused', 'wreck'].includes(state.phase)) return;
    setCleanScreen(!document.body.classList.contains('cleanRaceUI'));
    closeSettings();
  };

  const keys = state.keys;
  const steerKeys = new Set(['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown']);

  function updateSteer() {
    const kx = Number(keys.has('arrowright') || keys.has('d')) - Number(keys.has('arrowleft') || keys.has('a'));
    const ky = Number(keys.has('arrowup') || keys.has('w')) - Number(keys.has('arrowdown') || keys.has('s'));
    state.steer.x = clamp(kx + state.joySteer.x, -1, 1);
    state.steer.y = clamp(ky + state.joySteer.y, -1, 1);
  }

  function clearSteer() {
    keys.clear();
    state.joySteer.x = 0;
    state.joySteer.y = 0;
    state.steer.x = 0;
    state.steer.y = 0;
    $('knob').style.transform = '';
  }

  const canDrive = () => ['race', 'countdown'].includes(state.phase) && !$('panel').open;

  $('gas').onpointerdown = (e) => {
    if (!canDrive() || e.button !== 0) return;
    e.preventDefault();
    $('gas').setPointerCapture(e.pointerId);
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

  window.addEventListener('blur', () => {
    releaseGas();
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
    const k = e.key.toLowerCase();
    if (keys.delete(k)) updateSteer();
  });

  let joystick = null;
  function steer(e) {
    const r = $('stick').getBoundingClientRect();
    const dx = e.clientX - r.left - r.width / 2;
    const dy = r.top + r.height / 2 - e.clientY;
    const maxR = r.width * 0.29;
    const d = Math.hypot(dx, dy);
    if (d > 0) {
      const clamped = Math.min(d, maxR);
      const v = clamped / d;
      $('knob').style.transform = 'translate(' + dx * v + 'px,' + -dy * v + 'px)';
      state.joySteer.x = (dx * v) / maxR;
      state.joySteer.y = (dy * v) / maxR;
    } else {
      state.joySteer.x = 0;
      state.joySteer.y = 0;
    }
    updateSteer();
  }

  $('stick').onpointerdown = (e) => {
    if (joystick !== null) return;
    joystick = e.pointerId;
    $('stick').setPointerCapture(joystick);
    steer(e);
  };
  $('stick').onpointermove = (e) => {
    if (e.pointerId === joystick) steer(e);
  };
  function release() {
    joystick = null;
    state.joySteer.x = 0;
    state.joySteer.y = 0;
    $('knob').style.transform = '';
    updateSteer();
  }
  $('stick').onpointerup = (e) => {
    if (e.pointerId === joystick) release();
  };
  $('stick').onpointercancel = release;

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
    state.hoverPoint = null;
    canvas.setPointerCapture(e.pointerId);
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
    } else {
      state.yaw += dx * 0.008;
      state.pitch = clamp(
        state.pitch + dy * 0.006,
        state.phase === 'garage' ? 0.13 : -1.43,
        state.phase === 'garage' ? 1.12 : 1.43
      );
    }
  };
  canvas.onpointerup = (e) => {
    fingers.delete(e.pointerId);
    if (state.phase === 'garage' && e.pointerType === 'mouse') {
      state.hoverPoint = { x: e.clientX, y: e.clientY };
    }
    if (drag < 6) {
      if (state.phase === 'garage') {
        const tab = pickCrew(e.clientX, e.clientY);
        if (tab) tuning(tab);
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

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearSteer();
      pause();
    }
  });
  window.addEventListener('pagehide', () => {
    if (['race', 'countdown', 'paused'].includes(state.phase)) save('checkpoint', snap());
  });
}
