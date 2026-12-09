import { FILE_KEY, VALID_RACE_LENGTHS } from '../data/constants.js';

export function read(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    return JSON.parse(localStorage.getItem(FILE_KEY + key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FILE_KEY + key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode errors.
  }
}

export function savedRace() {
  const data = read('checkpoint', null);
  return VALID_RACE_LENGTHS.includes(data?.race?.length) ? data : null;
}
