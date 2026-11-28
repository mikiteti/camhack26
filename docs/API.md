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
| POST | `/auth/register` | | Create an account (gets 1,000,000 aura) and log in |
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
| GET | `/leaderboard` | | Traders ranked by net worth, 24h/7d gain, return, trades, volume or best pick |
| GET | `/friends` | 🔒 | Your friends and pending requests |
| POST | `/friends/requests` | 🔒 | Send a friend request by username |
| POST | `/friends/requests/:id/accept` | 🔒 | Accept a request sent to you |
| POST | `/friends/requests/:id/decline` | 🔒 | Decline a request, or cancel your own |
| DELETE | `/friends/:userId` | 🔒 | Unfriend someone |
| GET | `/friends/feed` | 🔒 | Your friends' recent trades with reactions |
| POST | `/trades/:id/reactions` | 🔒 | React to a friend's trade |
| DELETE | `/trades/:id/reactions` | 🔒 | Remove your reaction |
| POST | `/messages` | 🔒 | Send a friend a short message |
| GET | `/messages?with=username` | 🔒 | Conversation with one friend |
| GET | `/social/inbox` | 🔒 | Reactions to your trades + messages to you |
| POST | `/social/inbox/read` | 🔒 | Mark your inbox as read |
| GET | `/health` | | Health check |

## Auth

### `POST /auth/register`
Body: `{ "username": "doge", "password": "muchsecure" }`
- Username: 3–20 letters, numbers or underscores, unique (case-insensitive).
- Password: 6–72 characters (stored as a bcrypt hash).

`201` → `{ "user": { "id": 1, "username": "doge", "aura": 1000000, "created_at": "..." } }` and sets the cookie.
`409` if the username is taken, `400` if invalid.

### `POST /auth/login`
Body: `{ "username", "password" }` → `{ "user": {...} }` and sets the cookie. `401` on wrong credentials.

### `POST /auth/logout`
Deletes the session and clears the cookie. → `{ "ok": true }`

### `GET /auth/me` 🔒
→ `{ "user": { "id", "username", "aura", "created_at" } }`. Use this on page load to check if someone is logged in.

## Stocks

Symbols are case-insensitive (`wifi` = `WIFI`). There are 63 seeded stocks (Wifi Reliability, Shark Panic Index, Goose Aggression Index, Brainrot Index and many more); `GET /stocks` lists them all, and they're defined in `backend/src/seed.js`.

### `GET /stocks`
```json
{ "stocks": [ {
  "id": 1, "symbol": "WIFI", "name": "Wifi Reliability",
  "description": "Tracks whether the wifi works when you actually need it.",
  "price": 35, "startingPrice": 35,
  "change24h": 0, "changePercent24h": 0,
  "sharesInPool": 1000000, "auraInPool": 35000000
} ] }
```

### `GET /stocks/:symbol`
→ `{ "stock": { ...same shape as above } }`. `404` if the symbol doesn't exist.

### `GET /stocks/:symbol/history?range=24h`
`range` is one of `1h`, `24h` (default), `7d`, `30d`, `all`. A point is recorded when the stock is listed and after every trade.
```json
{ "symbol": "WIFI", "range": "24h",
  "points": [ { "price": 35, "time": "2026-11-28T12:00:00.000Z" }, ... ] }
```

### `GET /stocks/:symbol/quote?side=buy&shares=10`
Shows what a trade would cost (buy) or pay out (sell) right now, without doing it. `side` is `buy` or `sell`.
```json
{ "quote": { "symbol": "WIFI", "side": "buy", "shares": 10, "aura": 353.5,
  "pricePerShare": 35.3504, "priceBefore": 35, "priceAfter": 35.0007, "fee": 0.001 } }
```

## Trading 🔒

### `POST /stocks/:symbol/buy`
Body: `{ "shares": 10 }` (positive, up to 4 decimal places).
→ `{ "trade": { ...same shape as a quote }, "aura": 999646.5 }` (`aura` is your new balance).
`400` if you can't afford it.

### `POST /stocks/:symbol/sell`
Body: `{ "shares": 10 }` → same response shape. `400` if you don't own that many.

### How prices move
Each stock is an automated market maker (constant product, `aura × shares = k`). `price = auraInPool / sharesInPool`. Buying takes shares out of the pool, so the price goes up; selling puts them back, so it goes down. Bigger trades get a worse average price (slippage). A 0.1% fee stays in the pool.

## Portfolio 🔒

### `GET /portfolio`
`value` is shares × current price. `sellValue` is what selling the whole position right now would
pay, after the fee and slippage. `holdingsValue` and `netWorth` add up `sellValue`, so pumping a pool
you own most of doesn't count as a gain you couldn't cash out.
```json
{ "aura": 999646.5, "holdingsValue": 349.97, "netWorth": 999996.47,
  "holdings": [ { "symbol": "WIFI", "name": "Wifi Reliability", "shares": 10,
    "price": 35.0007, "value": 350.01, "sellValue": 349.97, "avgCost": 35.3504, "profit": -3.49 } ] }
```

### `GET /trades?limit=50`
Your most recent trades, newest first (`limit` 1–200).
```json
{ "trades": [ { "id": 1, "symbol": "WIFI", "side": "buy", "shares": 10,
  "aura_amount": 353.5, "price_per_share": 35.3504, "price_after": 35.0007,
  "created_at": "2026-11-28 12:00:00" } ] }
```

## Friends & social 🔒

Friends are mutual: you send a request by username, they accept or decline. If they had already sent you a request, sending one back accepts it. Reactions and messages only work between accepted friends (`403` otherwise).

### `GET /friends`
```json
{ "friends":  [ { "id": 2, "username": "bob", "since": "2026-11-28T12:00:00Z" } ],
  "incoming": [ { "requestId": 7, "id": 3, "username": "carol", "createdAt": "..." } ],
  "outgoing": [ { "requestId": 8, "id": 4, "username": "dave", "createdAt": "..." } ] }
```

### `POST /friends/requests`
Body: `{ "username": "bob" }` → `201 { "status": "pending", "friend": { "id", "username" } }`, or `200 { "status": "accepted", ... }` if they'd already asked you.
`404` unknown user, `400` yourself, `409` already friends or already requested.

### `POST /friends/requests/:id/accept` · `POST /friends/requests/:id/decline`
Accept is for the person the request was sent to. Decline works for either side (declining or cancelling). → `{ "ok": true }`

### `DELETE /friends/:userId`
Unfriend. → `{ "ok": true }`, `404` if you weren't friends.

### `GET /friends/feed?limit=30`
Your friends' most recent trades (`limit` 1–100), newest first.
```json
{ "feed": [ { "id": 41, "user": { "id": 2, "username": "bob" }, "symbol": "WIFI", "name": "Wifi Reliability",
  "side": "buy", "shares": 10, "auraAmount": 351.75, "pricePerShare": 35.175, "createdAt": "...",
  "reactions": { "rocket": 2, "fire": 1 }, "myReaction": "rocket" } ] }
```

### `POST /trades/:id/reactions` · `DELETE /trades/:id/reactions`
Body: `{ "reaction": "rocket" }`, one of `rocket`, `fire`, `diamond`, `laugh`, `skull`, `eyes`. One reaction per person per trade; posting again replaces it. Not allowed on your own trades.
→ `{ "reactions": { "rocket": 1 }, "myReaction": "rocket" }`

### `POST /messages`
Body: `{ "to": "bob", "body": "Diamond hands!", "tradeId": 41 }` (`tradeId` optional; must be your or their trade). Body is 1–140 characters.
→ `201 { "message": { "id", "from": {...}, "to": {...}, "body", "trade": { "id", "symbol", "side", "shares" } | null, "createdAt", "read" } }`

### `GET /messages?with=bob&limit=50`
The conversation with one friend, oldest first. → `{ "messages": [ ...same shape... ] }`

### `GET /social/inbox?limit=30`
Reactions to your trades and messages sent to you, newest first, plus how many are unread.
```json
{ "unread": 2, "items": [
  { "type": "reaction", "id": "r5", "from": { "id": 1, "username": "alice" }, "reaction": "diamond",
    "trade": { "id": 41, "symbol": "WIFI", "side": "buy", "shares": 10 }, "createdAt": "...", "read": false },
  { "type": "message", "id": "m3", "from": {...}, "to": {...}, "body": "Diamond hands!", "trade": {...}, "createdAt": "...", "read": false } ] }
```

### `POST /social/inbox/read`
Marks every reaction and message in your inbox as read. → `{ "ok": true }`

## Public

### `GET /leaderboard`
Every trader ranked by one metric. Stats are recomputed at most every 10 s.

| Query | Default | |
|---|---|---|
| `sort` | `netWorth` | `netWorth`, `change24h`, `change7d`, `returnPct`, `trades`, `volume`, `bestPick` |
| `order` | `desc` | `asc` or `desc` |
| `bots` | `0` | `1` includes the simulated traders |
| `limit` / `offset` | `50` / `0` | limit is at most 200 |

Net worth counts holdings at what they would sell for now (fee and slippage included), like `/portfolio`.
`change24h` / `change7d` compare net worth now with net worth then: trades since then are undone and
shares are sold into each pool as it stood at that time. Anyone who joined since counts from the starting aura.
`bestPick` is the open position (bought for at least 1,000 aura) with the biggest % gain since it was bought,
measured by what it would sell for now.
`me` is your own row when logged in (also marked `isMe` in the list), even if it isn't on this page.
```json
{
  "sort": "change24h", "order": "desc", "bots": false, "total": 2,
  "leaderboard": [ {
    "rank": 1, "username": "miki", "isBot": false, "isMe": true,
    "aura": 655673.8, "holdingsValue": 347429.68, "netWorth": 1003103.48,
    "change24h": 3103.48, "change24hPct": 0.31, "change7d": 3103.48, "change7dPct": 0.31,
    "returnPct": 0.31, "trades": 2, "volume": 344326.2, "positions": 2,
    "bestPick": { "symbol": "MEME", "gainPct": 2.02, "profit": 2911.4 },
    "joinedAt": "2026-11-28 14:58:02"
  } ],
  "me": { "rank": 1, "username": "miki", "...": "same fields" }
}
```

### `GET /health`
→ `{ "ok": true }`
