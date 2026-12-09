import { state } from '../core/state.js';
import { $ } from '../ui/dom.js';

function playTone(freq, duration, type = 'sine', gainPeak = 0.08, endFreq = freq) {
  if (!state.sound || !state.ac) return;
  try {
    const now = state.ac.currentTime;
    const osc = state.ac.createOscillator();
    const g = state.ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(state.ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore Web Audio errors when context is suspended.
  }
}

export function playCountdownBeep(go = false) {
  playTone(go ? 880 : 440, go ? 0.28 : 0.14, 'triangle', go ? 0.09 : 0.06, go ? 1175 : 440);
}

export function playExplosionSfx() {
  if (!state.sound || !state.ac) return;
  try {
    const now = state.ac.currentTime;
    // Sub-bass impact boom
    playTone(130, 0.55, 'sawtooth', 0.11, 28);
    // Filtered white-noise burst
    const len = Math.floor(state.ac.sampleRate * 0.45);
    const buf = state.ac.createBuffer(1, len, state.ac.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    const src = state.ac.createBufferSource();
    src.buffer = buf;
    const filter = state.ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.45);
    const g = state.ac.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    src.connect(filter);
    filter.connect(g);
    g.connect(state.ac.destination);
    src.start(now);
  } catch {
    // Ignore Web Audio errors.
  }
}

export function playBarrierWarningSfx() {
  if (!state.sound || !state.ac) return;
  if (state.clock - state.lastWarnBeep < 0.24) return;
  state.lastWarnBeep = state.clock;
  playTone(690, 0.09, 'square', 0.03, 520);
}

export function playFinishSfx(win = true) {
  if (!state.sound || !state.ac) return;
  const notes = win ? [523.25, 659.25, 783.99, 1046.5] : [440, 523.25, 659.25];
  notes.forEach((f, idx) => {
    setTimeout(() => playTone(f, 0.26, 'triangle', 0.065), idx * 95);
  });
}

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
    const v = state.player?.v || 0;
    state.volume.gain.value = state.sound && state.phase === 'race' ? 0.032 + Math.min(0.018, v * 0.00007) : 0;
    state.osc.frequency.value = 40 + v * 0.56;
  }
}
