import { clamp } from '../core/math.js';
import { save } from '../core/storage.js';
import { state } from '../core/state.js';
import { playerProfile, shift } from '../game/physics.js';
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

  $('panel').addEventListener('selectstart', (e) => {
    if ($('panel').classList.contains('finish')) e.preventDefault();
  });
  $('panel').addEventListener('copy', (e) => {
    if ($('panel').classList.contains('finish')) e.preventDefault();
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

  const keys = new Set();
  let keyTimer = 0;

  function drive() {
    if (state.phase === 'race') {
      shift(
        state.player,
        Number(keys.has('arrowright') || keys.has('d')) - Number(keys.has('arrowleft') || keys.has('a')),
        Number(keys.has('arrowup') || keys.has('w')) - Number(keys.has('arrowdown') || keys.has('s')),
        state.race,
        playerProfile
      );
    }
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

  window.addEventListener('blur', releaseGas);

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
    if (['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) {
      e.preventDefault();
      if (!e.repeat) {
        keys.add(k);
        clearTimeout(keyTimer);
        keyTimer = setTimeout(drive, 46);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      state.gasInputs.delete('space');
      refreshGas();
    }
    if (keys.has(e.key.toLowerCase()) && keys.size === 1) {
      clearTimeout(keyTimer);
      drive();
    }
    keys.delete(e.key.toLowerCase());
  });

  let joystick = null;
  function steer(e, release = false) {
    const r = $('stick').getBoundingClientRect();
    const dx = e.clientX - r.left - r.width / 2;
    const dy = r.top + r.height / 2 - e.clientY;
    const d = Math.hypot(dx, dy);
    if (d > 0) {
      const v = Math.min(d, r.width * 0.29) / d;
      $('knob').style.transform = 'translate(' + dx * v + 'px,' + -dy * v + 'px)';
    }
    if (release && state.phase === 'race' && d > r.width * 0.14) {
      const a = (Math.round((Math.atan2(dy, dx) * 4) / Math.PI) * Math.PI) / 4;
      shift(state.player, Math.round(Math.cos(a)), Math.round(Math.sin(a)), state.race, playerProfile);
    }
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
    $('knob').style.transform = '';
  }
  $('stick').onpointerup = (e) => {
    if (e.pointerId === joystick) {
      steer(e, true);
      release();
    }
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
      keys.clear();
      pause();
    }
  });
  window.addEventListener('pagehide', () => {
    if (['race', 'countdown', 'paused'].includes(state.phase)) save('checkpoint', snap());
  });
}
