import { state } from './core/state.js';
import { initCanvas, drawSky } from './render/canvas.js';
import { initMeshRenderer } from './render/engine3d.js';
import { buildRoom, showroom, pickCrew } from './render/hangar.js';
import { raceScene } from './render/raceScene.js';
import { bindSound, updateSound } from './audio/sound.js';
import { $, updateResume } from './ui/dom.js';
import { hud } from './ui/hud.js';
import { startGame, tick, finish, hitField } from './game/simulation.js';
import { tuning, pause, help, result } from './ui/dialogs.js';
import { bindInputs } from './ui/input.js';

state.hooks.onResult = result;
state.hooks.onStartGame = startGame;

initCanvas();
initMeshRenderer();
buildRoom();
bindSound();
bindInputs();
updateResume();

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
  drawSky();
  if (state.phase === 'garage') {
    showroom();
  } else {
    if (state.phase !== 'result') raceScene();
    $('count').textContent = state.phase === 'countdown' ? String(Math.ceil(state.elapsed)) : '';
    if ((hudTime += dt) > 0.1) {
      hud();
      hudTime = 0;
    }
  }
  updateSound();
  requestAnimationFrame(render);
}

requestAnimationFrame(render);

window.__ORBITAL_RACE__ = {
  state,
  tick,
  finish,
  hitField,
  help,
  tuning,
  pause,
  hud,
  pickCrew,
};
