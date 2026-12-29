import { state, bayPosition } from '../core/state.js';
import { savedRace } from '../core/storage.js';
import { getHangarBay } from '../data/constants.js';
import { laintWallet, selectHangarBay } from '../game/economy.js';

export const $ = (id) => document.getElementById(id);

export function hideDialog() {
  state.finishFilm = null;
  state.hangarView = null;
  state.shipView = null;
  state.pilotView = null;
  if ($('panel').open) $('panel').close();
  $('panel').classList.remove('finish', 'spamFinish', 'arrivalFinish', 'shopModal', 'ascendModal', 'hangarModal', 'marketShelfModal');
  $('panel').style.removeProperty('--finish-sky');
  $('panel').style.removeProperty('--shelf-accent');
}

export function modal(html, closeable = true, opts = {}) {
  $('panel').dataset.window = opts.win
    ? opts.win
    : html.includes('ХАРАКТЕРИСТИКИ ЭКИПАЖА')
    ? html.includes('>Rill</h2>')
      ? 'pilot'
      : 'ship'
    : html.includes('РУКОВОДСТВО ПИЛОТА')
      ? 'help'
      : html.includes('<h2>Пауза</h2>')
        ? 'pause'
        : html.includes('ascendShell')
          ? 'ascend'
          : html.includes('hangarShell')
            ? 'hangar'
            : html.includes('ЗАДАНИЯ ПИЛОТА')
              ? 'missions'
              : html.includes('ПРОФИЛЬ КАРЬЕРЫ')
                ? 'pilotStats'
                : html.includes('СВОДКА РЕКОРДОВ')
                  ? 'records'
                  : html.includes('ЗАЛ СЛАВЫ')
                    ? 'hallOfFame'
                    : 'system';
  $('content').innerHTML = html;
  $('close').hidden = !closeable;
  if (!$('panel').open) $('panel').showModal();
}

export function closeFleet() {
  $('fleetMenu').hidden = true;
  $('fleetToggle').setAttribute('aria-expanded', 'false');
}

export function closeSettings() {
  $('settingsMenu').hidden = true;
  $('settingsToggle').setAttribute('aria-expanded', 'false');
}

export function setCleanScreen(enabled) {
  const active = Boolean(enabled);
  document.body.classList.toggle('cleanRaceUI', active);
  const control = $('cleanScreen');
  control.setAttribute('aria-pressed', String(active));
  control.title = active ? 'Показать интерфейс' : 'Скрыть интерфейс';
  control.setAttribute('aria-label', control.title);
  $('cleanLabel').textContent = active ? 'Вернуть интерфейс' : 'Очистить экран';
}

export function haptic(pattern = 12) {
  try {
    globalThis.navigator?.vibrate?.(pattern);
  } catch {}
}

export function refreshGas() {
  const pressed = state.gasInputs.size > 0;
  const gasEl = $('gas');
  const wasPressed = gasEl.getAttribute('aria-pressed') === 'true';
  if (state.race) state.race.gas = pressed ? 100 : 0;
  gasEl.setAttribute('aria-pressed', String(pressed));
  if (pressed && !wasPressed) haptic(8);
}

export function refreshBrake() {
  const wasBraking = state.braking;
  state.braking = state.brakeInputs.size > 0;
  const el = $('brake');
  if (el) {
    el.setAttribute('aria-pressed', String(state.braking));
    if (state.braking && !wasBraking) haptic(10);
  }
}

export function releaseBrake() {
  state.brakeInputs.clear();
  refreshBrake();
}

export function releaseGas() {
  state.gasInputs.clear();
  refreshGas();
  releaseBrake();
}

export function syncTheme(route) {
  $('route').value = route;
  document.body.classList.toggle('starTheme', route === 'star');
  document.body.classList.toggle('duelTheme', route === 'duel');
  const routeName =
    route === 'star' ? 'Звездная трасса 435-4-3' : route === 'duel' ? 'Янтарный рубеж' : 'Орбита Кюгианун';
  if ($('routeTitle')) $('routeTitle').textContent = routeName;
  if ($('routeCard')) $('routeCard').textContent = routeName;
  for (const r of ['orbit', 'star', 'duel']) {
    $('pick' + r)?.closest('.routeItem')?.classList.toggle('isActiveRoute', r === route);
  }
}

export function syncModeUi() {
  const r = $('route').value;
  const sel = $('mode');
  if ((!sel.value || sel.selectedIndex < 0) && sel.options.length > 0) {
    sel.selectedIndex = 0;
  }
  const opt = sel.options[sel.selectedIndex];
  if ($('modeSub') && opt) $('modeSub').textContent = opt.textContent;
  document.querySelectorAll('.routeModeBtn').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.route === r && btn.dataset.mode === sel.value));
  });
}

export function modeOptions() {
  const r = $('route').value;
  if (r === 'duel') {
    $('mode').innerHTML = '<option value="19">Дуэль 1 на 1 · 19 км</option>';
    $('mode').value = '19';
    syncModeUi();
    return;
  }
  const star = r === 'star';
  $('mode').innerHTML = star
    ? '<option value="27">Шоссе · 27 км</option><option value="fork">Развилка 32</option>'
    : '<option value="15">15 км · Тестовый круг</option><option value="60">60 км · Полная орбита</option>';
  $('mode').value = star ? '27' : '15';
  syncModeUi();
}

export function baseBaySlots() {
  const unlocked = laintWallet.unlockedBays?.length ? laintWallet.unlockedBays : ['alpha-1'];
  const total = Math.max(3, unlocked.length + 1);
  return Array.from({ length: total }, (_, i) => unlocked[i] || null);
}

export function currentBaseBayId() {
  const slots = baseBaySlots();
  const idx = ((state.bay % slots.length) + slots.length) % slots.length;
  return slots[idx] || null;
}

export function updateResume() {
  let b = $('resume');
  if (savedRace()) {
    if (!b) {
      b = document.createElement('button');
      b.id = 'resume';
      b.textContent = 'Продолжить заезд';
      b.onclick = () => state.hooks.onStartGame?.(true);
      $('modelName').after(b);
    }
    b.hidden = !currentBaseBayId();
  } else {
    b?.remove();
  }
}

export function syncBayStatus() {
  const el = $('bayStatus');
  if (!el) return;
  const bayId = currentBaseBayId();
  if (!bayId) {
    el.hidden = false;
    el.textContent = 'Модель готовится к выпуску.';
  } else {
    el.textContent = 'Нажми на пилота или лайнлид, чтобы открыть характеристики.';
    el.hidden = Boolean(state.crewHintDismissed);
  }
}

export function syncBaseLabels() {
  const slots = baseBaySlots();
  const count = slots.length;
  state.bay = ((state.bay % count) + count) % count;
  const bayId = slots[state.bay];
  const pad = (n) => String(n).padStart(2, '0');
  if (bayId) {
    const info = getHangarBay(bayId);
    $('bayId').textContent = `ЛАЙНЛИД ${pad(state.bay + 1)} / ${pad(count)} · ${info.upperLabel}`;
    $('modelName').innerHTML = info.modelHeading;
  } else {
    $('bayId').textContent = `ЛАЙНЛИД ${pad(state.bay + 1)} / ${pad(count)}`;
    $('modelName').innerHTML = 'Закрытый корабль';
  }
  syncBayStatus();
  if ($('resume')) $('resume').hidden = !bayId;
}

export function selectBay(step) {
  const slots = baseBaySlots();
  const count = slots.length;
  state.bayStart = bayPosition();
  state.bayTarget += step;
  state.bayClock = state.clock;
  state.bay = (((state.bay + step) % count) + count) % count;
  const bayId = slots[state.bay];
  if (bayId) selectHangarBay(bayId);
  syncBaseLabels();
}

export function focusBaseOnBay(bayId) {
  if (!selectHangarBay(bayId)) return false;
  const slots = baseBaySlots();
  const idx = Math.max(0, slots.indexOf(bayId));
  state.bay = idx;
  state.bayStart = idx;
  state.bayTarget = idx;
  state.bayClock = state.clock - 2;
  state.yaw = -Math.PI;
  state.pitch = 0.23;
  state.zoom = 1;
  syncBaseLabels();
  return true;
}
