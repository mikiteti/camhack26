import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  aura          REAL    NOT NULL DEFAULT 1000000 CHECK (aura >= 0),
  is_bot        INTEGER NOT NULL DEFAULT 0, -- 1 for simulated traders made by src/simulate.js
  starting_aura REAL,                       -- aura the account was given when it joined
  display_name  TEXT,                       -- optional name shown on the profile (≤ 30 chars)
  bio           TEXT,                       -- optional one-liner about the trader (≤ 160 chars)
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS captcha_challenges (
  session_hash TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  answer_hash TEXT NOT NULL,
  expires_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_captcha_expiry ON captcha_challenges(expires_ms);

CREATE TABLE IF NOT EXISTS captcha_rate_limits (
  scope TEXT NOT NULL,
  client TEXT NOT NULL,
  count INTEGER NOT NULL,
  reset_ms INTEGER NOT NULL,
  PRIMARY KEY (scope, client)
);
CREATE INDEX IF NOT EXISTS idx_captcha_rate_expiry ON captcha_rate_limits(reset_ms);

-- Each stock is its own constant-product AMM pool (x * y = k).
-- price = aura_reserve / share_reserve
CREATE TABLE IF NOT EXISTS stocks (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name           TEXT    NOT NULL,
  description    TEXT    NOT NULL DEFAULT '',
  starting_price REAL    NOT NULL CHECK (starting_price > 0),
  aura_reserve   REAL    NOT NULL CHECK (aura_reserve > 0),
  share_reserve  REAL    NOT NULL CHECK (share_reserve > 0),
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Which stocks each user owns, and how many.
CREATE TABLE IF NOT EXISTS holdings (
  user_id    INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  stock_id   INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  shares     REAL    NOT NULL DEFAULT 0 CHECK (shares >= 0),
  cost_basis REAL    NOT NULL DEFAULT 0, -- total aura spent on the shares currently held (fees and slippage included)
  entry_basis REAL,                       -- market price at each buy x shares: what the shares were worth when bought
  updated_at TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, stock_id)
);

-- Every buy and sell, for activity feeds and auditing.
CREATE TABLE IF NOT EXISTS trades (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  stock_id        INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  side            TEXT    NOT NULL CHECK (side IN ('buy', 'sell')),
  shares          REAL    NOT NULL CHECK (shares > 0),
  aura_amount     REAL    NOT NULL CHECK (aura_amount >= 0), -- aura paid (buy) or received (sell)
  price_per_share REAL    NOT NULL,
  price_after     REAL    NOT NULL,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_trades_user  ON trades(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_trades_stock ON trades(stock_id, created_at);
-- Recent trades across all stocks (news feed, leaderboard window).
CREATE INDEX IF NOT EXISTS idx_trades_time  ON trades(created_at);
-- Shares held per stock (for market cap) without scanning every holding: the stock list sums this for every stock.
CREATE INDEX IF NOT EXISTS idx_holdings_stock ON holdings(stock_id, shares);

-- A price point is recorded at listing time and after every trade, ready for graphs.
CREATE TABLE IF NOT EXISTS price_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_id    INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  price       REAL    NOT NULL,
  recorded_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_price_history_stock_time ON price_history(stock_id, recorded_at);

-- Friends: one row per pair. 'pending' until the addressee accepts; declining deletes the row.
CREATE TABLE IF NOT EXISTS friendships (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  responded_at TEXT,
  UNIQUE (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id, status);

-- A friend's reaction to one of your trades. One reaction per person per trade.
CREATE TABLE IF NOT EXISTS reactions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  trade_id   INTEGER NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  reaction   TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  read_at    TEXT,
  UNIQUE (trade_id, user_id)
);

-- Short messages between friends, optionally about a specific trade.
CREATE TABLE IF NOT EXISTS messages (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  to_user_id   INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  body         TEXT    NOT NULL,
  trade_id     INTEGER REFERENCES trades(id) ON DELETE SET NULL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  read_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(to_user_id, created_at);

-- One report per player per stock. Enough reports from real players delist the stock (src/delist.js).
CREATE TABLE IF NOT EXISTS stock_reports (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_id   INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  reason     TEXT    NOT NULL CHECK (reason IN ('indecent', 'duplicate', 'mean', 'not_meme')),
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (stock_id, user_id)
);

-- Every removal, with what was paid back to holders.
CREATE TABLE IF NOT EXISTS delistings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_id      INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  reason        TEXT    NOT NULL,  -- most reported reason
  reports       INTEGER NOT NULL,  -- counted reports when it was removed
  needed        INTEGER NOT NULL,  -- reports the rule needed at that moment
  holders       INTEGER NOT NULL,
  shares        REAL    NOT NULL,  -- shares bought back from holders
  aura_refunded REAL    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS short_reserve (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  aura REAL NOT NULL CHECK (aura >= 0)
);
CREATE TABLE IF NOT EXISTS short_market_risk (
  stock_id INTEGER PRIMARY KEY REFERENCES stocks(id) ON DELETE CASCADE,
  gap_budget REAL NOT NULL CHECK (gap_budget >= 0)
);
CREATE TABLE IF NOT EXISTS short_positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  stock_id INTEGER NOT NULL REFERENCES stocks(id),
  shares REAL NOT NULL CHECK (shares >= 0),
  entry_price REAL NOT NULL CHECK (entry_price > 0),
  collateral REAL NOT NULL CHECK (collateral >= 0),
  escrow REAL NOT NULL CHECK (escrow >= 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'LIQUIDATED', 'EXPIRED')),
  revision INTEGER NOT NULL DEFAULT 0,
  opened_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  closed_at INTEGER,
  reason TEXT,
  warned_at INTEGER,
  warning_read INTEGER NOT NULL DEFAULT 0,
  CHECK (expires_at > opened_at),
  CHECK ((status = 'OPEN' AND shares > 0 AND collateral > 0 AND escrow > 0 AND closed_at IS NULL)
    OR (status != 'OPEN' AND shares = 0 AND collateral = 0 AND escrow = 0 AND closed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS short_stock ON short_positions(stock_id, id) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS short_due ON short_positions(expires_at, id) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS short_user ON short_positions(user_id, id);
CREATE TABLE IF NOT EXISTS short_trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position_id INTEGER NOT NULL REFERENCES short_positions(id),
  kind TEXT NOT NULL CHECK (kind IN ('OPEN', 'CLOSE', 'LIQUIDATED', 'EXPIRED', 'DELISTED')),
  shares REAL NOT NULL CHECK (shares > 0),
  price_per_share REAL NOT NULL,
  price_after REAL NOT NULL,
  fee REAL NOT NULL,
  aura_delta REAL NOT NULL,
  pnl REAL NOT NULL,
  reserve_loss REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS short_trades_position ON short_trades(position_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS short_trade_entry ON short_trades(position_id) WHERE kind = 'OPEN';

-- Each account's watchlist: the memes they starred on the market.
CREATE TABLE IF NOT EXISTS watchlist (
  user_id  INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  stock_id INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  added_at TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, stock_id)
);

-- Each account's trader watchlist: other players and bots they follow on the leaderboard.
CREATE TABLE IF NOT EXISTS trader_watchlist (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trader_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, trader_id),
  CHECK (user_id <> trader_id)
);

-- Meme news saved from Know Your Meme's RSS feeds (kymNews.js). status: 'ok' shown,
-- 'pending' waiting for the content check, 'hidden' blocked by it.
CREATE TABLE IF NOT EXISTS kym_news (
  guid         TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('news', 'editorial', 'meme')),
  title        TEXT NOT NULL,
  link         TEXT NOT NULL,
  summary      TEXT NOT NULL DEFAULT '',
  body         TEXT,           -- JSON array of paragraphs
  image        TEXT,
  author       TEXT,
  published_at TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'pending', 'hidden')),
  fetched_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_kym_news_published ON kym_news(status, published_at);
`;

export function openDb(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  db.prepare('INSERT OR IGNORE INTO short_reserve (id, aura) VALUES (1, ?)').run(config.shortInitialReserve);
  migrate(db);
  return db;
}

// Small additive migrations for databases created before a column existed.
function migrate(db) {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('is_bot')) db.exec('ALTER TABLE users ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0');
  if (!userCols.includes('starting_aura')) db.exec('ALTER TABLE users ADD COLUMN starting_aura REAL');
  if (!userCols.includes('display_name')) db.exec('ALTER TABLE users ADD COLUMN display_name TEXT');
  if (!userCols.includes('bio')) db.exec('ALTER TABLE users ADD COLUMN bio TEXT');
  // Live bots only trade with bots that are switched on (src/botAccounts.js turns them on and off).
  if (!userCols.includes('bot_active')) db.exec('ALTER TABLE users ADD COLUMN bot_active INTEGER NOT NULL DEFAULT 1');
  const newsCols = db.prepare('PRAGMA table_info(kym_news)').all().map((c) => c.name);
  if (!newsCols.includes('body')) db.exec('ALTER TABLE kym_news ADD COLUMN body TEXT');
  // Accounts made before the column existed all started with the old default of 1,000,000.
  db.exec('UPDATE users SET starting_aura = 1000000 WHERE starting_aura IS NULL');
  markBots(db);
  const holdingCols = db.prepare('PRAGMA table_info(holdings)').all().map((c) => c.name);
  if (!holdingCols.includes('entry_basis')) db.exec('ALTER TABLE holdings ADD COLUMN entry_basis REAL');
  backfillEntryBasis(db);
  const stockCols = db.prepare('PRAGMA table_info(stocks)').all().map((c) => c.name);
  const addStockCol = (name, def) => {
    if (!stockCols.includes(name)) db.exec(`ALTER TABLE stocks ADD COLUMN ${name} ${def}`);
  };
  addStockCol('status', "TEXT NOT NULL DEFAULT 'active'"); // 'active' or 'delisted'
  addStockCol('creator_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL'); // null for the catalogue
  addStockCol('creator_locked_until', 'TEXT'); // creator can't sell before this (ISO time)
  addStockCol('icon', 'BLOB'); // player listings: 256x256 WebP, re-encoded on the server
  addStockCol('icon_hash', 'TEXT'); // 64-bit difference hash of the icon, hex
  addStockCol('delisted_at', 'TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_stocks_creator ON stocks(creator_id, created_at)');
}

// Makes sure every simulated trader is flagged as a bot, whichever machine or version made the
// database. Real accounts each get their own bcrypt salt, so no two share a password hash; the
// simulation gives all its bots one shared hash. Any hash shared by 10+ accounts is a bot crowd.
export function markBots(db) {
  const { changes } = db
    .prepare(`
      UPDATE users SET is_bot = 1
      WHERE is_bot = 0 AND password_hash IN (
        SELECT password_hash FROM users WHERE password_hash LIKE '$2%' GROUP BY password_hash HAVING COUNT(*) >= 10)`)
    .run();
  if (changes) console.log(`Marked ${changes} simulated accounts as bots`);
  return changes;
}

// Holdings from before entry_basis existed: rebuild it by replaying the trade log. Each buy is
// valued at the market price just before it (the previous trade's price, or the listing price).
export function backfillEntryBasis(db) {
  const missing = db.prepare('SELECT user_id, stock_id FROM holdings WHERE entry_basis IS NULL').all();
  if (!missing.length) return;
  const wanted = new Set(missing.map((h) => `${h.user_id}:${h.stock_id}`));
  const lastPrice = new Map(db.prepare('SELECT id, starting_price FROM stocks').all().map((s) => [s.id, s.starting_price]));
  const pos = new Map();
  for (const t of db.prepare('SELECT user_id, stock_id, side, shares, price_after FROM trades ORDER BY id').iterate()) {
    const key = `${t.user_id}:${t.stock_id}`;
    if (wanted.has(key)) {
      const p = pos.get(key) ?? { shares: 0, basis: 0 };
      if (t.side === 'buy') {
        p.basis += t.shares * lastPrice.get(t.stock_id);
        p.shares += t.shares;
      } else {
        const remaining = p.shares - t.shares;
        p.basis = remaining > 1e-9 ? p.basis * (remaining / p.shares) : 0;
        p.shares = Math.max(0, remaining);
      }
      pos.set(key, p);
    }
    lastPrice.set(t.stock_id, t.price_after);
  }
  const update = db.prepare('UPDATE holdings SET entry_basis = ? WHERE user_id = ? AND stock_id = ?');
  for (const h of missing) {
    const p = pos.get(`${h.user_id}:${h.stock_id}`);
    update.run(p?.basis ?? 0, h.user_id, h.stock_id);
  }
}

// Run fn inside a transaction; roll back if it throws.
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
