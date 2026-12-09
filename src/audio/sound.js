import { state } from '../core/state.js';
import { $ } from '../ui/dom.js';

export function bindSound() {
  $('sound').onclick = () => {
    try {
      if (!state.ac) {
        state.ac = new AudioContext();
        state.osc = state.ac.createOscillator();
        state.volume = state.ac.createGain();
        state.volume.gain.value = 0;
        state.osc.type = 'triangle';
        state.osc.connect(state.volume);
        state.volume.connect(state.ac.destination);
        state.osc.start();
      }
      state.ac.resume();
      state.sound = !state.sound;
      $('sound').setAttribute('aria-pressed', String(state.sound));
      $('sound').title = state.sound ? 'Выключить звук' : 'Включить звук';
      $('soundLabel').textContent = $('sound').title;
    } catch {
      // Ignore Web Audio restrictions if AudioContext cannot start.
    }
  };
}

export function updateSound() {
  if (state.volume) {
    state.volume.gain.value = state.sound && state.phase === 'race' ? 0.035 : 0;
    state.osc.frequency.value = 40 + (state.player?.v || 0) * 0.56;
  }
}
