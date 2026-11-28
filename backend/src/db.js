import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { decayedPrice, timeMs } from './amm.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  aura          REAL    NOT NULL DEFAULT 1000000 CHECK (aura >= 0),
  is_bot        INTEGER NOT NULL DEFAULT 0, -- 1 for simulated traders made by src/simulate.js
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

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
  cost_basis REAL    NOT NULL DEFAULT 0, -- total aura spent on the shares currently held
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
  decay_aura      REAL    NOT NULL DEFAULT 0,
  decay_shares    REAL    NOT NULL DEFAULT 0,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_trades_user  ON trades(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_trades_stock ON trades(stock_id, created_at);

-- A price point is recorded at listing time and after every trade, ready for graphs.
CREATE TABLE IF NOT EXISTS price_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_id    INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
  price       REAL    NOT NULL,
  recorded_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_price_history_stock_time ON price_history(stock_id, recorded_at);

CREATE VIEW IF NOT EXISTS stocks_with_activity AS
SELECT s.*, COALESCE(
  (SELECT recorded_at FROM price_history WHERE stock_id = s.id ORDER BY recorded_at DESC, id DESC LIMIT 1),
  s.created_at
) AS activity_at
FROM stocks s;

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
`;

export function openDb(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  transaction(db, () => migrate(db));
  db.function('decayed_price', (price, listing, activity, now) =>
    price == null ? null : decayedPrice(price, listing, timeMs(activity), now));
  return db;
}

// Small additive migrations for databases created before a column existed.
function migrate(db) {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('is_bot')) db.exec('ALTER TABLE users ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0');
  const tradeCols = db.prepare('PRAGMA table_info(trades)').all().map((c) => c.name);
  for (const column of ['decay_aura', 'decay_shares']) {
    if (!tradeCols.includes(column)) db.exec(`ALTER TABLE trades ADD COLUMN ${column} REAL NOT NULL DEFAULT 0`);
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
