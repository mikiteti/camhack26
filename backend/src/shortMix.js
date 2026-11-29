// How much of each bot's trading is shorting. Fixed by the bot's id, so a bot keeps the same
// habits in the backdated simulation and in the live runner.
//   40% of bots only buy and sell, 25% short in 15% of their trades, 20% in half of them,
//   10% in 75% of them, and 5% only ever short.
export const SHORT_MIX = [
  [0.4, 0],
  [0.25, 0.15],
  [0.2, 0.5],
  [0.1, 0.75],
  [0.05, 1],
];

export function shortFractionFor(botId) {
  let h = Math.imul(botId ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  let u = (h >>> 0) / 4294967296;
  for (const [share, fraction] of SHORT_MIX) {
    if (u < share) return fraction;
    u -= share;
  }
  return SHORT_MIX.at(-1)[1];
}

// How many shorts a bot keeps open at most: more for the ones that mostly short.
export const maxOpenShorts = (fraction) => (fraction > 0 ? 1 + Math.round(6 * fraction) : 0);
