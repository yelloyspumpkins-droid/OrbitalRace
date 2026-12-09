import { save } from '../core/storage.js';
import { state } from '../core/state.js';
import { $, modal, hideDialog, setCleanScreen, releaseGas } from './dom.js';
import { snap, restartRace, garage } from '../game/simulation.js';

export function tuning(tab = 'ship') {
  if (state.phase !== 'garage' || state.bay !== 0) return;
  const shipTab = tab === 'ship';
  const story = shipTab
    ? 'Свой первый лайнлид Rill собрал вместе с другом. За основу взяли старый транспорт, который Дорожное министерство списало в плачевном состоянии. Он готов развалиться в любой момент, но Rill им дорожит. Именно на нём он выиграл свою первую гонку.'
    : 'Загадочный гонщик, чья личность остаётся тайной для всех. Rill ворвался в мир гонок на самосборном лайнлиде и поразил всех своим мастерством.';
  const values = shipTab
    ? [
        ['Масса', '15 т'],
        ['Предельная скорость', '900 км/ч'],
        ['Разгон до максимума', '30 с'],
        ['Прямой манёвр', '1 с'],
        ['Диагональный манёвр', '1,5 с'],
      ]
    : [['Пауза реакции', '0,24 с']];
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

export function help() {
  if (state.phase !== 'garage') {
    pause();
    return;
  }
  modal(
    '<small>РУКОВОДСТВО ПИЛОТА</small><h2>Управление</h2><p><b>Манёвр.</b> Сдвиньте джойстик и отпустите. Стрелки или WASD работают так же. Две клавиши вместе дают диагональ.</p><p><b>Тяга.</b> Удерживай педаль газа справа или пробел для разгона. Отпусти, чтобы плавно замедлиться.</p><p><b>Камера.</b> Ведите пальцем или мышью для поворота. Щипок или колесо меняют дистанцию. Двойное нажатие вернёт исходный вид.</p><p>На орбите три соперника, на прямом шоссе — тридцать. На «Развилке 32» для съезда на малую дорогу займи крайнюю правую полосу к отметке 2 км. Esc — пауза.</p>'
  );
}

export function result(place) {
  setCleanScreen(false);
  document.body.classList.remove('raceDisplay');
  $('panel').classList.toggle('finish', state.phase !== 'wreck');
  const { race, bots } = state;
  const msg =
    state.phase === 'wreck'
      ? 'Столкновение'
      : race.kind === 'fork'
        ? 'Добро пожаловать!'
        : race.kind === 'highway'
          ? 'Поздравляем!'
          : place === 1
            ? 'ПОБЕДА!!!'
            : place + ' место';
  const desc =
    state.phase === 'wreck'
      ? 'Лайнлид разрушен. Начните новый заезд с линии старта.'
      : race.kind === 'highway'
        ? 'Вы преодолели это.'
        : race.kind === 'fork'
          ? '<span class="destination ' +
            (race.branch === 'large' ? 'colonies' : '') +
            '">' +
            (race.branch === 'large' ? 'Ньевинские колонии' : 'Космические палисадники') +
            '</span>'
          : 'Место ' +
            place +
            ' из ' +
            (bots.length + 1) +
            ' · Время ' +
            new Date(race.time * 1000).toISOString().slice(11, 19) +
            (race.time >= 86400 ? ' (+' + Math.floor(race.time / 86400) + ' сут.)' : '');
  modal(
    '<small>ИТОГ ЗАЕЗДА</small><h2>' +
      msg +
      '</h2><p>' +
      desc +
      '</p><div class="row"><button class="primary" id="again">Повторить</button><button id="back">В ангар</button></div>',
    false
  );
  $('again').onclick = restartRace;
  $('back').onclick = garage;
}
