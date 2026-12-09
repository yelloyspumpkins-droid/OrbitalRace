import { clamp } from '../core/math.js';
import { read, save } from '../core/storage.js';
import { BASE_REACTION, REACTION_GUIDES } from '../data/constants.js';

const validCount = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);

function createWallet() {
  const stored = read('laintWallet', null);
  const wallet =
    stored && Number.isSafeInteger(stored.balance) && stored.balance >= 0
      ? {
          balance: stored.balance,
          paid: stored.paid && typeof stored.paid === 'object' ? stored.paid : {},
        }
      : { balance: 100, paid: {} };
  wallet.guides = REACTION_GUIDES.map((_, i) => validCount(stored?.guides?.[i]));
  wallet.rillReaction = Math.min(BASE_REACTION, validCount(stored?.rillReaction));
  return wallet;
}

export const laintWallet = createWallet();

export function reactionTicks() {
  return BASE_REACTION - laintWallet.rillReaction;
}

export function secondsText(t) {
  return (t / 10000).toFixed(4).replace('.', ',') + ' с';
}

export function moneyText(n) {
  return n.toLocaleString('ru-RU');
}

export function refreshLaints() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('laintBalance');
  if (el) el.textContent = String(laintWallet.balance);
}

export function purchaseGuide(i) {
  const guide = REACTION_GUIDES[i];
  if (!guide || laintWallet.balance < guide.price) return false;
  laintWallet.balance -= guide.price;
  laintWallet.guides[i]++;
  save('laintWallet', laintWallet);
  refreshLaints();
  return true;
}

export function studyGuide(i) {
  const guide = REACTION_GUIDES[i];
  if (!guide || !laintWallet.guides[i] || reactionTicks() === 0) return false;
  laintWallet.guides[i]--;
  laintWallet.rillReaction += Math.min(reactionTicks(), guide.ticks);
  save('laintWallet', laintWallet);
  return true;
}

export function newRaceId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2)
  );
}

export function laintReward(kind, length, rank, entrants) {
  if (kind === 'fork') return 15;
  if (kind === 'highway') return Math.round(20 - 10 * clamp((rank - 1) / Math.max(1, entrants - 1), 0, 1));
  const rewards = length === 60000 ? [50, 40, 30, 20] : [20, 15, 10, 5];
  return rewards[clamp(rank - 1, 0, 3)];
}

export function awardLaints(race, rank, entrants) {
  race.rewardId ??= newRaceId();
  const id = race.rewardId;
  if (Object.prototype.hasOwnProperty.call(laintWallet.paid, id)) return laintWallet.paid[id];
  const amount = laintReward(race.kind, race.length, rank, entrants);
  laintWallet.balance += amount;
  laintWallet.paid[id] = amount;
  save('laintWallet', laintWallet);
  refreshLaints();
  return amount;
}
