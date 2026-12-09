import { state, bayPosition } from '../core/state.js';
import { savedRace } from '../core/storage.js';

export const $ = (id) => document.getElementById(id);

export function hideDialog() {
  if ($('panel').open) $('panel').close();
  $('panel').classList.remove('finish');
}

export function modal(html, closeable = true) {
  $('panel').dataset.window = html.includes('ХАРАКТЕРИСТИКИ ЭКИПАЖА')
    ? (html.includes('>Rill</h2>') ? 'pilot' : 'ship')
    : html.includes('РУКОВОДСТВО ПИЛОТА')
      ? 'help'
      : html.includes('<h2>Пауза</h2>')
        ? 'pause'
        : 'system';
  $('content').innerHTML = html;
  $('close').hidden = !closeable;
  if (!$('panel').open) $('panel').showModal();
}

export function setCleanScreen(enabled) {
  const active = Boolean(enabled);
  document.body.classList.toggle('cleanRaceUI', active);
  const control = $('cleanScreen');
  control.setAttribute('aria-pressed', String(active));
  control.title = active ? 'Показать интерфейс' : 'Скрыть интерфейс';
  control.setAttribute('aria-label', control.title);
}

export function refreshGas() {
  if (state.race) state.race.gas = state.gasInputs.size ? 100 : 0;
  $('gas').setAttribute('aria-pressed', String(state.gasInputs.size > 0));
}

export function releaseGas() {
  state.gasInputs.clear();
  refreshGas();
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
    : '<option value="10">10 км · Тестовый круг</option><option value="60">60 км · Полная орбита</option>';
  $('mode').value = star ? '20' : '10';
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

export function selectBay(step) {
  state.bayStart = bayPosition();
  state.bayTarget += step;
  state.bayClock = state.clock;
  state.bay = (state.bay + step + 3) % 3;
  const locked = state.bay !== 0;
  $('bayId').textContent = 'ЛАЙНЛИД 0' + (state.bay + 1) + ' / 03';
  $('modelName').innerHTML = locked ? 'Закрытый корабль' : 'САМОСБОР <i>MK.I</i>';
  $('bayStatus').textContent = locked
    ? 'Модель готовится к выпуску.'
    : 'Нажми на пилота или лайнлид, чтобы открыть характеристики.';
  if ($('resume')) $('resume').hidden = locked;
}
