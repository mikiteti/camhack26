# Meme Exchange API

Base URL: `http://localhost:3000/api` (or wherever the backend is deployed). All requests and responses are JSON.

## Authentication

Logging in or registering sets an httpOnly cookie called `aura_session` (valid for 7 days). The frontend never reads it; it just has to send it along:

```js
fetch('http://localhost:3000/api/auth/me', { credentials: 'include' })
```

For cross-origin requests, the frontend's origin must be listed in the backend's `CORS_ORIGIN` setting (default `http://localhost:5173`). Endpoints marked 🔒 return `401` without a valid session.

Errors always look like `{ "error": "human readable message" }`.

## Endpoint overview

| Method | Path | Auth | What it does |
|---|---|---|---|
| POST | `/auth/register` | | Create an account (gets 10,000 aura) and log in |
| POST | `/auth/login` | | Log in |
| POST | `/auth/logout` | | Log out |
| GET | `/auth/me` | 🔒 | Current user and aura balance |
| GET | `/stocks` | | All stocks with current price and 24h change |
| GET | `/stocks/:symbol` | | One stock |
| GET | `/stocks/:symbol/history` | | Price points for graphs |
| GET | `/stocks/:symbol/quote` | | Preview what a trade would cost or pay |
| POST | `/stocks/:symbol/buy` | 🔒 | Buy shares |
| POST | `/stocks/:symbol/sell` | 🔒 | Sell shares |
| GET | `/portfolio` | 🔒 | Your aura, holdings, profit and net worth |
| GET | `/trades` | 🔒 | Your recent trades |
| GET | `/leaderboard` | | Top 50 users by net worth |
| GET | `/health` | | Health check |

## Auth

### `POST /auth/register`
Body: `{ "username": "doge", "password": "muchsecure" }`
- Username: 3–20 letters, numbers or underscores, unique (case-insensitive).
- Password: 6–72 characters (stored as a bcrypt hash).

`201` → `{ "user": { "id": 1, "username": "doge", "aura": 10000, "created_at": "..." } }` and sets the cookie.
`409` if the username is taken, `400` if invalid.

### `POST /auth/login`
Body: `{ "username", "password" }` → `{ "user": {...} }` and sets the cookie. `401` on wrong credentials.

### `POST /auth/logout`
Deletes the session and clears the cookie. → `{ "ok": true }`

### `GET /auth/me` 🔒
→ `{ "user": { "id", "username", "aura", "created_at" } }`. Use this on page load to check if someone is logged in.

## Stocks

Symbols are case-insensitive (`wifi` = `WIFI`). Seeded stocks: `WIFI` Wifi Reliability, `SHRK` Shark Panic Index, `SGMA` Sigma Male Meme Popularity, `RIZZ` Rizz Futures, `OHIO` Only In Ohio Index, `NPC` NPC Energy, `GRSS` Touch Grass ETF, `CTDG` Cat vs Dog Discourse.

### `GET /stocks`
```json
{ "stocks": [ {
  "id": 1, "symbol": "WIFI", "name": "Wifi Reliability",
  "description": "Tracks whether the wifi works when you actually need it.",
  "price": 12.5, "startingPrice": 12.5,
  "change24h": 0, "changePercent24h": 0,
  "sharesInPool": 10000, "auraInPool": 125000
} ] }
```

### `GET /stocks/:symbol`
→ `{ "stock": { ...same shape as above } }`. `404` if the symbol doesn't exist.

### `GET /stocks/:symbol/history?range=24h`
`range` is one of `1h`, `24h` (default), `7d`, `30d`, `all`. A point is recorded when the stock is listed and after every trade.
```json
{ "symbol": "WIFI", "range": "24h",
  "points": [ { "price": 12.5, "time": "2026-11-28T12:00:00.000Z" }, ... ] }
```

### `GET /stocks/:symbol/quote?side=buy&shares=10`
Shows what a trade would cost (buy) or pay out (sell) right now, without doing it. `side` is `buy` or `sell`.
```json
{ "quote": { "symbol": "WIFI", "side": "buy", "shares": 10, "aura": 126.38,
  "pricePerShare": 12.6376, "priceBefore": 12.5, "priceAfter": 12.5252, "fee": 0.01 } }
```

## Trading 🔒

### `POST /stocks/:symbol/buy`
Body: `{ "shares": 10 }` (positive, up to 4 decimal places).
→ `{ "trade": { ...same shape as a quote }, "aura": 9873.62 }` (`aura` is your new balance).
`400` if you can't afford it.

### `POST /stocks/:symbol/sell`
Body: `{ "shares": 10 }` → same response shape. `400` if you don't own that many.

### How prices move
Each stock is an automated market maker (constant product, `aura × shares = k`). `price = auraInPool / sharesInPool`. Buying takes shares out of the pool, so the price goes up; selling puts them back, so it goes down. Bigger trades get a worse average price (slippage). A 1% fee stays in the pool.

## Portfolio 🔒

### `GET /portfolio`
```json
{ "aura": 9873.62, "holdingsValue": 125.25, "netWorth": 9998.87,
  "holdings": [ { "symbol": "WIFI", "name": "Wifi Reliability", "shares": 10,
    "price": 12.5252, "value": 125.25, "avgCost": 12.6376, "profit": -1.13 } ] }
```

### `GET /trades?limit=50`
Your most recent trades, newest first (`limit` 1–200).
```json
{ "trades": [ { "id": 1, "symbol": "WIFI", "side": "buy", "shares": 10,
  "aura_amount": 126.38, "price_per_share": 12.6376, "price_after": 12.5252,
  "created_at": "2026-11-28 12:00:00" } ] }
```

## Public

### `GET /leaderboard`
```json
{ "leaderboard": [ { "rank": 1, "username": "doge", "aura": 9873.62, "netWorth": 9998.87 } ] }
```

### `GET /health`
→ `{ "ok": true }`
