import { state, bayPosition } from '../core/state.js';
import { savedRace } from '../core/storage.js';

export const $ = (id) => document.getElementById(id);

export function hideDialog() {
  state.finishFilm = null;
  if ($('panel').open) $('panel').close();
  $('panel').classList.remove('finish', 'spamFinish', 'arrivalFinish', 'shopModal', 'ascendModal');
  $('panel').style.removeProperty('--finish-sky');
}

export function modal(html, closeable = true) {
  $('panel').dataset.window = html.includes('ХАРАКТЕРИСТИКИ ЭКИПАЖА')
    ? html.includes('>Rill</h2>')
      ? 'pilot'
      : 'ship'
    : html.includes('РУКОВОДСТВО ПИЛОТА')
      ? 'help'
      : html.includes('<h2>Пауза</h2>')
        ? 'pause'
        : html.includes('ascendShell')
          ? 'ascend'
          : html.includes('ЗАДАНИЯ ПИЛОТА')
            ? 'missions'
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

export function refreshGas() {
  if (state.race) state.race.gas = state.gasInputs.size ? 100 : 0;
  $('gas').setAttribute('aria-pressed', String(state.gasInputs.size > 0));
}

export function refreshBrake() {
  state.braking = state.brakeInputs.size > 0;
  const el = $('brake');
  if (el) el.setAttribute('aria-pressed', String(state.braking));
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
  $('routeTitle').textContent = route === 'star' ? 'Звездная трасса 435-4-3' : 'Орбита Кюгианун';
}

export function modeOptions() {
  const star = $('route').value === 'star';
  $('mode').innerHTML = star
    ? '<option value="20">Шоссе · 20 км</option><option value="fork">Развилка 32</option>'
    : '<option value="15">15 км · Тестовый круг</option><option value="60">60 км · Полная орбита</option>';
  $('mode').value = star ? '20' : '15';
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
  } else {
    b?.remove();
  }
}

export function syncBayStatus() {
  const el = $('bayStatus');
  if (!el) return;
  const locked = state.bay !== 0;
  if (locked) {
    el.hidden = false;
    el.textContent = 'Модель готовится к выпуску.';
  } else {
    el.textContent = 'Нажми на пилота или лайнлид, чтобы открыть характеристики.';
    el.hidden = Boolean(state.crewHintDismissed);
  }
}

export function selectBay(step) {
  state.bayStart = bayPosition();
  state.bayTarget += step;
  state.bayClock = state.clock;
  state.bay = (state.bay + step + 3) % 3;
  const locked = state.bay !== 0;
  $('bayId').textContent = 'ЛАЙНЛИД 0' + (state.bay + 1) + ' / 03';
  $('modelName').innerHTML = locked ? 'Закрытый корабль' : 'САМОСБОР <i>MK.I</i>';
  syncBayStatus();
  if ($('resume')) $('resume').hidden = locked;
}
