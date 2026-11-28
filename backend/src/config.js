const decayAcceleration = Number(process.env.DECAY_ACCELERATION ?? 24);

// Central place for settings. Everything can be overridden with environment variables.
export const config = {
  port: Number(process.env.PORT) || 3000,
  dbPath: process.env.DB_PATH || './data/exchange.db',
  startingAura: Number(process.env.STARTING_AURA) || 1_000_000,
  sessionDays: Number(process.env.SESSION_DAYS) || 7,
  cookieName: 'aura_session',
  // Set COOKIE_SECURE=true when serving over HTTPS.
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  // Comma-separated list of frontend origins allowed to send cookies, e.g. http://localhost:5173
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // AMM trading fee, as a fraction (0.01 = 1%). Fee stays in the pool, so it nudges price up.
  tradeFee: Number(process.env.TRADE_FEE ?? 0.01),
  decayAcceleration: Number.isFinite(decayAcceleration) && decayAcceleration > 0 ? decayAcceleration : 24,
  // How many shares each new stock's pool starts with. Bigger = less price movement per trade.
  initialShareReserve: Number(process.env.INITIAL_SHARE_RESERVE) || 1_000_000,
};
