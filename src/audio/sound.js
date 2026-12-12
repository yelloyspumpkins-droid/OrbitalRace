import { state } from '../core/state.js';
import { $ } from '../ui/dom.js';

let brakeGain = null;
let brakeFilter = null;
let musicNextAt = 0;
let musicStep = 0;

// A-minor / F-major / C-major / G-major cosmic synthwave progression (Hz).
const RACE_BASS = [
  110.0, 110.0, 110.0, 110.0, 110.0, 110.0, 130.81, 110.0,
  87.31, 87.31, 87.31, 87.31, 87.31, 87.31, 98.0, 87.31,
  130.81, 130.81, 130.81, 130.81, 130.81, 130.81, 146.83, 130.81,
  98.0, 98.0, 98.0, 98.0, 98.0, 98.0, 110.0, 98.0,
];
const RACE_ARP = [
  440.0, 523.25, 659.25, 523.25, 440.0, 659.25, 587.33, 523.25,
  349.23, 440.0, 523.25, 440.0, 349.23, 523.25, 493.88, 440.0,
  523.25, 659.25, 783.99, 659.25, 523.25, 783.99, 659.25, 523.25,
  392.0, 493.88, 587.33, 493.88, 392.0, 587.33, 523.25, 493.88,
];
const GARAGE_CHORDS = [
  [220.0, 261.63, 329.63],
  [174.61, 220.0, 261.63],
  [196.0, 246.94, 293.66],
  [164.81, 196.0, 246.94],
];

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

function playFilteredTone(freq, duration, type, gainPeak, cutoff = 900) {
  if (!state.sound || !state.ac) return;
  try {
    const now = state.ac.currentTime;
    const osc = state.ac.createOscillator();
    const flt = state.ac.createBiquadFilter();
    const g = state.ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.04, duration * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(flt);
    flt.connect(g);
    g.connect(state.ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  } catch {
    // Ignore Web Audio errors.
  }
}

export function playCountdownBeep(go = false) {
  playTone(go ? 880 : 440, go ? 0.28 : 0.14, 'triangle', go ? 0.09 : 0.06, go ? 1175 : 440);
}

export function playExplosionSfx() {
  if (!state.sound || !state.ac) return;
  try {
    const now = state.ac.currentTime;
    playTone(130, 0.55, 'sawtooth', 0.11, 28);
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

export function playOffTrackBeep(sec) {
  const freq = sec <= 1 ? 840 : sec === 2 ? 680 : 540;
  playTone(freq, 0.15, 'triangle', 0.06, freq * 0.92);
}

export function playMeteorFlybySfx() {
  if (!state.sound || !state.ac) return;
  playFilteredTone(185, 0.38, 'sawtooth', 0.065, 620);
  playTone(540, 0.24, 'triangle', 0.04, 210);
}

export function playPurchaseSfx() {
  if (!state.sound || !state.ac) return;
  playTone(587.33, 0.12, 'triangle', 0.065);
  setTimeout(() => playTone(880, 0.14, 'triangle', 0.07), 75);
  setTimeout(() => playTone(1174.66, 0.24, 'sine', 0.06), 150);
}

export function playUiClickSfx() {
  playTone(720, 0.045, 'sine', 0.032, 540);
}

export function playLevelUpSfx() {
  if (!state.sound || !state.ac) return;
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
    setTimeout(() => playTone(f, 0.22, 'triangle', 0.065), idx * 75);
  });
}

export function playFinishSfx(win = true) {
  if (!state.sound || !state.ac) return;
  const notes = win ? [523.25, 659.25, 783.99, 1046.5] : [440, 523.25, 659.25];
  notes.forEach((f, idx) => {
    setTimeout(() => playTone(f, 0.26, 'triangle', 0.065), idx * 95);
  });
}

function initAudioNodes() {
  if (state.ac) return;
  state.ac = new AudioContext();

  // Engine hum oscillator.
  state.osc = state.ac.createOscillator();
  state.volume = state.ac.createGain();
  state.volume.gain.value = 0;
  state.osc.type = 'triangle';
  state.osc.connect(state.volume);
  state.volume.connect(state.ac.destination);
  state.osc.start();

  // Looping filtered noise for aerodynamic airbrake hiss.
  const len = Math.floor(state.ac.sampleRate * 1.2);
  const buf = state.ac.createBuffer(1, len, state.ac.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  const noise = state.ac.createBufferSource();
  noise.buffer = buf;
  noise.loop = true;
  brakeFilter = state.ac.createBiquadFilter();
  brakeFilter.type = 'bandpass';
  brakeFilter.frequency.value = 950;
  brakeFilter.Q.value = 1.4;
  brakeGain = state.ac.createGain();
  brakeGain.gain.value = 0;
  noise.connect(brakeFilter);
  brakeFilter.connect(brakeGain);
  brakeGain.connect(state.ac.destination);
  noise.start();
}

export function bindSound() {
  $('sound').onclick = () => {
    try {
      initAudioNodes();
      state.ac.resume();
      state.sound = !state.sound;
      musicNextAt = 0;
      $('sound').setAttribute('aria-pressed', String(state.sound));
      $('sound').title = state.sound ? 'Выключить звук' : 'Включить звук';
      $('soundLabel').textContent = $('sound').title;
    } catch {
      // Ignore Web Audio restrictions if AudioContext cannot start.
    }
  };
}

function stepMusic() {
  if (!state.sound || !state.ac || !state.prefs?.music || document.hidden) return;
  const now = state.ac.currentTime;
  if (musicNextAt === 0) musicNextAt = now + 0.08;
  if (now < musicNextAt) return;

  if (state.phase === 'garage') {
    const chord = GARAGE_CHORDS[musicStep % GARAGE_CHORDS.length];
    chord.forEach((f) => playFilteredTone(f, 2.2, 'sine', 0.015, 620));
    playFilteredTone(chord[2] * 2, 0.55, 'triangle', 0.01, 1200);
    musicStep++;
    musicNextAt = now + 2.1;
  } else if (state.phase === 'race') {
    const idx = musicStep % RACE_BASS.length;
    playFilteredTone(RACE_BASS[idx], 0.19, 'sawtooth', 0.018, 420);
    if (idx % 2 === 0) {
      playFilteredTone(RACE_ARP[idx], 0.22, 'triangle', 0.011, 1350);
    }
    musicStep++;
    musicNextAt = now + 0.21;
  } else {
    musicNextAt = now + 0.4;
  }
}

export function updateSound() {
  if (state.volume) {
    const v = state.player?.v || 0;
    state.volume.gain.value = state.sound && state.phase === 'race' ? 0.032 + Math.min(0.018, v * 0.00007) : 0;
    state.osc.frequency.value = 40 + v * 0.56;
  }
  if (brakeGain && brakeFilter) {
    const v = state.player?.v || 0;
    const active = state.sound && state.phase === 'race' && state.braking && v > 8;
    const targetGain = active ? 0.02 + Math.min(0.035, v * 0.00018) : 0;
    brakeGain.gain.value += (targetGain - brakeGain.gain.value) * 0.22;
    brakeFilter.frequency.value = 550 + Math.min(1200, v * 5.2);
  }
  stepMusic();
}
