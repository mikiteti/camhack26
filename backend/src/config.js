function shortNumber(name, fallback, min, max = Infinity) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`Invalid ${name}`);
  return value;
}

function positiveInteger(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${name}`);
  return value;
}

// Central place for settings. Everything can be overridden with environment variables.
export const config = {
  port: Number(process.env.PORT) || 3000,
  dbPath: process.env.DB_PATH || './data/exchange.db',
  // New players' aura. Sized so an all-in buy moves even the smallest pool by only a few percent.
  startingAura: Number(process.env.STARTING_AURA) || 10_000,
  sessionDays: Number(process.env.SESSION_DAYS) || 7,
  cookieName: 'aura_session',
  // Set COOKIE_SECURE=true when serving over HTTPS.
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  captchaTrustProxy: process.env.CAPTCHA_TRUST_PROXY === 'true',
  captchaWindowSeconds: positiveInteger('CAPTCHA_RATE_WINDOW_SECONDS', 300),
  captchaGenerationLimit: positiveInteger('CAPTCHA_GENERATION_LIMIT', 30),
  captchaVerificationLimit: positiveInteger('CAPTCHA_VERIFICATION_LIMIT', 25),
  captchaRegistrationLimit: positiveInteger('CAPTCHA_REGISTRATION_LIMIT', 20),
  // Comma-separated list of frontend origins allowed to send cookies, e.g. http://localhost:5173
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // AMM trading fee, as a fraction (0.001 = 0.1%). Fee stays in the pool, so it nudges price up.
  tradeFee: Number(process.env.TRADE_FEE ?? 0.001),
  // How many shares each new stock's pool starts with. Bigger = less price movement per trade.
  // Largest single trade, as a share of the pool's shares (0.05 = 5%). Stops one click mooning a stock.
  maxTradeShare: Number(process.env.MAX_TRADE_SHARE ?? 0.05),
  initialShareReserve: Number(process.env.INITIAL_SHARE_RESERVE) || 1_000_000,

  // ---- Player listings (POST /api/stocks). See docs/API.md "Listing a meme".
  // What listing costs. It is the creator's seed money: it buys their first shares in the new pool.
  listingCost: Number(process.env.LISTING_COST) || 1_000,
  // New pools open at this price with this many shares (aura reserve = price x shares), so the
  // creator's buy lifts the price about 1% and a Â10,000 player going all-in moves it about 10%.
  listingStartPrice: Number(process.env.LISTING_START_PRICE) || 10,
  listingPoolShares: Number(process.env.LISTING_POOL_SHARES) || 20_000,
  listingsPerDay: Number(process.env.LISTINGS_PER_DAY) || 2,
  // The creator can't sell any shares of their own meme for this long after listing.
  creatorLockHours: Number(process.env.CREATOR_LOCK_HOURS ?? 24),
  // OpenAI moderation (free endpoint). With no key, listing is switched off rather than unchecked.
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  moderationModel: process.env.MODERATION_MODEL || 'omni-moderation-latest',
  // Reject when OpenAI flags it, or when any category scores at least this (0-1). Lower = stricter.
  moderationThreshold: Number(process.env.MODERATION_THRESHOLD ?? 0.4),

  // ---- Reports and auto-delisting. See docs/API.md "Reports and delisting".
  delistMinReports: Number(process.env.DELIST_MIN_REPORTS) || 5,
  // Reports needed = max(DELIST_MIN_REPORTS, DELIST_REPORT_FACTOR x daily real players / listed memes).
  delistReportFactor: Number(process.env.DELIST_REPORT_FACTOR) || 3,

  shortDurationHours: shortNumber('SHORT_MAX_DURATION_HOURS', 48, 1 / 3600, 48),
  shortCollateralRatio: shortNumber('SHORT_COLLATERAL_RATIO', 1, 1, 1),
  shortLossRatio: shortNumber('SHORT_LIQUIDATION_LOSS_RATIO', 0.8, 0.01, 1),
  shortBorrowingFee: shortNumber('SHORT_BORROWING_FEE', 0, 0, 0),
  shortExpiryInterval: shortNumber('SHORT_EXPIRY_CHECK_INTERVAL_SECONDS', 60, 1, 60),
  shortInitialReserve: shortNumber('SHORT_INITIAL_RESERVE', 1_000_000, 0),
  shortMaxPositionAura: shortNumber('SHORT_MAX_POSITION_AURA', 25_000, 0),
  shortMaxUserAura: shortNumber('SHORT_MAX_USER_AURA', 100_000, 0),
  shortMaxMemeAura: shortNumber('SHORT_MAX_MEME_AURA', 250_000, 0),
  shortMaxMemeShare: shortNumber('SHORT_MAX_MEME_SHARE', 0.15, 0, 0.25),
  shortMaxMemePositions: Math.floor(shortNumber('SHORT_MAX_MEME_POSITIONS', 100, 1, 500)),
};

if ((process.env.SHORT_PRICE_IMPACT_ENABLED ?? 'true') !== 'true') {
  throw new Error('SHORT_PRICE_IMPACT_ENABLED must be true');
}
if (!(config.tradeFee >= 0 && config.tradeFee < 1)) throw new Error('TRADE_FEE must be between 0 and 1 (exclusive of 1)');
