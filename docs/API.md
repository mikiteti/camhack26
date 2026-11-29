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
| POST | `/auth/captcha` | | Issue a registration challenge |
| POST | `/auth/register` | | Create an account (gets 10,000 aura) and log in |
| POST | `/auth/login` | | Log in |
| POST | `/auth/logout` | | Log out |
| GET | `/auth/me` | 🔒 | Current user and aura balance |
| PATCH | `/auth/me` | 🔒 | Edit your profile (username, display name, bio) |
| POST | `/auth/password` | 🔒 | Change your password |
| GET | `/stocks` | | All stocks with current price and 24h change |
| GET | `/news?limit=30&kind=` | | Meme news from Know Your Meme |
| GET | `/stocks/:symbol` | | One stock |
| GET | `/stocks/:symbol/history` | | Price points for graphs |
| GET | `/stocks/:symbol/quote` | | Preview what a trade would cost or pay |
| POST | `/stocks/:symbol/buy` | 🔒 | Buy shares |
| POST | `/stocks/:symbol/sell` | 🔒 | Sell shares |
| GET | `/stocks/listing-info` | | Listing cost, limits, and clash checks for a name/ticker |
| POST | `/stocks` | 🔒 | List a new meme (costs Â1,000, which buys your first shares) |
| GET | `/stocks/:symbol/icon` | | A player-listed meme's icon (WebP) |
| GET | `/stocks/:symbol/reports` | | Report count, how many are needed, and your own report |
| POST | `/stocks/:symbol/reports` | 🔒 | Report a meme (indecent, duplicate, mean, not a meme) |
| GET | `/stocks/:symbol/short/quote?shares=10` | 🔒 | Preview a short |
| POST | `/stocks/:symbol/short` | 🔒 | Open a new short position |
| POST | `/shorts/:id/close` | 🔒 | Close some or all shares in a position |
| POST | `/shorts/:id/read-expiry` | 🔒 | Dismiss the expiry reminder for your position |
| GET | `/portfolio` | 🔒 | Your aura, holdings, profit and net worth |
| GET | `/watchlist` | 🔒 | The memes you starred |
| PUT | `/watchlist/:symbol` | 🔒 | Star a meme |
| DELETE | `/watchlist/:symbol` | 🔒 | Unstar a meme |
| GET | `/trader-watchlist` | 🔒 | The traders (players and bots) you starred |
| PUT | `/trader-watchlist/:username` | 🔒 | Star a trader |
| DELETE | `/trader-watchlist/:username` | 🔒 | Unstar a trader |
| GET | `/trades` | 🔒 | Your recent trades |
| GET | `/leaderboard` | | Traders ranked by net worth, 24h/7d gain, return, trades, volume or best pick |
| GET | `/users/:username` | | Anyone's portfolio: stats, holdings, recent trades |
| GET | `/users/:username/networth?range=` | | Net worth over time (1h, 24h, 7d, 30d, all) |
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
| GET | `/messages/threads` | 🔒 | Chat list: friends + people you've messaged, with last message and unread |
| GET | `/messages/thread?with=username` | 🔒 | Chat timeline with one person (messages + reactions) |
| POST | `/messages/read` | 🔒 | Mark one conversation as read |
| GET | `/social/inbox` | 🔒 | Reactions to your trades + messages to you |
| POST | `/social/inbox/read` | 🔒 | Mark your inbox as read |
| GET | `/friends/board` | 🔒 | You + friends ranked by net worth |
| GET | `/achievements?user=` | 🔒 | Your (or a friend's) badges |
| GET | `/game/profile?user=` | 🔒 | XP, level, streak, best Brainrot score (you or a friend) |
| GET | `/game/quiz` | 🔒 | 10 random Brainrot Test questions |
| POST | `/game/quiz` | 🔒 | Submit answers, get your Brainrot score |
| GET | `/game/age` | 🔒 | Your Meme Age: how trendy your holdings are (just for fun) |
| GET | `/users/:username/age` | | Anyone's Meme Age, same shape as `/game/age` |
| GET | `/users/:username/today` | | What the last 24 hours did to anyone's net worth and holdings |
| POST | `/game/daily` | 🔒 | Claim today's reward (streak, XP, aura) |
| GET | `/game/quests` | 🔒 | Today's three quests with progress |
| POST | `/game/quests/:id/claim` | 🔒 | Claim a finished quest's XP |
| GET | `/game/leaderboard` | 🔒 | You + friends by XP, with Brainrot scores |
| GET | `/health` | | Health check |

## Auth

### `POST /auth/captcha`

Send `{ "format": "image" }` for a base64 PNG or `{ "format": "audio" }` for a base64 WAV. The response includes an opaque `id` and either `image` or `audio`. The server sets an HTTP-only `aura_captcha` cookie. Send that cookie with subsequent challenge requests and registration. Issuing another challenge with the same cookie replaces the previous one. Each challenge expires after five minutes and is consumed on the first verification attempt from its session.

### `POST /auth/register`
Body fields are `username`, `password`, `captchaId`, and `captchaAnswer`.
- Username: 3–20 letters, numbers or underscores, unique (case-insensitive).
- Password: 6–72 characters (stored as a bcrypt hash).
- CAPTCHA answer: six case-insensitive characters. An incorrect, expired or consumed answer returns `400` with `field: "captcha"`. Request another challenge before retrying. Rate-limited requests return `429` with a `Retry-After` header in seconds.

`201` → `{ "user": { "id": 1, "username": "doge", "aura": 10000, "created_at": "..." } }` and sets the cookie.
`409` if the username is taken, `400` if invalid.

### `POST /auth/login`
Body: `{ "username", "password" }` → `{ "user": {...} }` and sets the cookie. `401` on wrong credentials.

### `POST /auth/logout`
Deletes the session and clears the cookie. → `{ "ok": true }`

### `GET /auth/me` 🔒
→ `{ "user": { "id", "username", "displayName", "bio", "aura", "created_at" } }`. Use this on page load to check if someone is logged in. `displayName` and `bio` are `null` until set.

### `PATCH /auth/me` 🔒
Send only the fields you want to change: `{ "username"?: "new_name", "displayName"?: "Pat", "bio"?: "Buys high, sells low" }`.
Username follows the sign-up rules (3-20 letters, numbers, `_`; 409 if taken). Display name is at most 30 characters, bio at most 160;
whitespace is trimmed and an empty string or `null` clears them. → `{ "user": {...} }` like `GET /auth/me`.
Both also appear on `GET /users/:username` under `user`.

### `POST /auth/password` 🔒
Body: `{ "currentPassword", "newPassword" }` (new one 6-72 characters). 403 if the current password is wrong.
Signs out your other sessions; the one making the request stays logged in. → `{ "ok": true }`

## Stocks

Symbols are case-insensitive (`wifi` = `WIFI`). There are 63 seeded stocks (Wifi Reliability, Shark Panic Index, Goose Aggression Index, Brainrot Index and many more); `GET /stocks` lists them all, and they're defined in `backend/src/seed.js`.

### Watchlist
Each account has its own watchlist (the stars on the market list). `GET /watchlist`, `PUT /watchlist/:symbol` and `DELETE /watchlist/:symbol` all answer with the whole list, oldest first: `{ "symbols": ["CAPY", "HONK"] }`. Adding a meme twice or removing one that isn't there is fine; an unknown symbol is a 404.

### Trader watchlist 🔒
The same for traders, players and bots alike (the stars on the leaderboard and on profiles). `GET /trader-watchlist`,
`PUT /trader-watchlist/:username` and `DELETE /trader-watchlist/:username` all answer with the whole list, oldest first:
`{ "usernames": ["bob", "GigaOtter"] }`. Usernames are case-insensitive. An unknown user is a 404; watching yourself is a 400.
`GET /leaderboard?watching=1` shows the watched traders with their stats and ranks.

### `GET /news?limit=30&kind=`
Meme news from Know Your Meme's public RSS feeds, newest first (max 50). Not tied to the exchange. Only stories with a picture are returned, so `image` is always set. `kind` (optional) is `news` (the KYM newsfeed), `editorial` or `meme` (new entries in the meme database).

The backend saves stories in the `kym_news` table as they appear (the feeds only list their latest few items) and re-reads the feeds at most every 20 minutes. A keyword blocklist hides NSFW and grim stories; with an `OPENAI_API_KEY` each new story's title and excerpt also go through OpenAI moderation once and stay hidden until they pass.
```json
{ "items": [
  { "id": "post:96535", "kind": "news", "title": "What Is You Talmbout: ...", "summary": "First paragraph, cut to 280 characters…",
    "body": ["First paragraph.", "Second paragraph.", "..."],
    "link": "https://knowyourmeme.com/memes/...", "image": "https://i.kym-cdn.com/...jpg", "author": null,
    "publishedAt": "2026-11-29T05:07:49.000Z" } ],
  "source": "Know Your Meme", "updatedAt": "2026-11-29T05:20:00.000Z" }
```
`body` is the article text as paragraphs, up to about 3,000 characters (the link has the rest). `updatedAt` is when the feeds were last read successfully (`null` before the first read).

### Short selling

- Use `GET /stocks/:symbol/short/quote?shares=10` for the estimated average entry price (`quote.pricePerShare`), required collateral (`quote.aura`), spot prices before and after the order, estimated liquidation spot price, fee rate and maximum holding duration.
- Open with `POST /stocks/:symbol/short` and a body containing `shares`, `minEntryPrice` and `maxCollateral`. Send the exact quote values as the two bounds to confirm the displayed terms. Success is `201` with `{ id, aura }`. If the quote moves outside those bounds, request and review a fresh quote.
- Close with `POST /shorts/:id/close` and `{ shares, revision }`. Use the position's latest `revision` from `GET /portfolio`. A repeated or stale revision is rejected so retrying a partial close cannot settle it twice. A successful close returns `{ payout, pnl, aura }`. If another position's expiry triggers liquidation of this short first, the response contains `{ aura, status }`.
- The private portfolio includes `shortValue` and `shorts` with open and recently settled lots. Each open lot has its own UTC entry and expiry timestamps, collateral, mark-to-close P&L, and liquidation estimate. Final statuses are `CLOSED`, `LIQUIDATED` and `EXPIRED`. A delisted lot has status `CLOSED` and reason `DELISTED`.
- Stock responses expose `shortInterest` in shares. Outstanding synthetic shares are subtracted from the pool-plus-holdings count when calculating `totalShares`.

### `GET /stocks`
```json
{ "stocks": [ {
  "id": 1, "symbol": "WIFI", "name": "Wifi Reliability",
  "description": "Tracks whether the wifi works when you actually need it.",
  "price": 35, "startingPrice": 35,
  "change24h": 0, "changePercent24h": 0,
  "sharesInPool": 1000000, "maxTradeShares": 50000, "auraInPool": 35000000,
  "totalShares": 1000000, "marketCap": 35000000
} ] }
```
`totalShares` is every share in existence (in the pool plus held by traders); `marketCap` is `price × totalShares`.

Every stock also has `status` (`active` or `delisted`), `removed` (true once taken down after reports),
`delisted` (closed to new buys: retired catalogue stocks and removed memes), and for player listings
`iconUrl`, `creator` (username), `creatorLockedUntil`, `creatorLocked` and `listedAt`. Removed memes are
left out of `GET /stocks`.

### `GET /stocks/:symbol`
→ `{ "stock": { ...same shape as above } }`. `404` if the symbol doesn't exist. A removed meme also has
`delisting: { reason, holders, shares, auraRefunded, at }`.

### `GET /stocks/:symbol/history?range=24h`
`range` is one of `1h`, `24h` (default), `7d`, `30d`, `all`. A point is recorded when the stock is listed and after every trade.
```json
{ "symbol": "WIFI", "range": "24h",
  "points": [ { "price": 35, "time": "2026-11-28T12:00:00.000Z" }, ... ] }
```

### `GET /stocks/:symbol/quote?side=buy&shares=10` · `?side=buy&aura=1000`
Shows what a trade would cost (buy) or pay out (sell) right now, without doing it. `side` is `buy` or `sell`.
For a buy you can give `aura` instead of `shares`: the quote is for the most shares that much aura buys, fee included.
```json
{ "quote": { "symbol": "WIFI", "side": "buy", "shares": 10, "aura": 353.5,
  "pricePerShare": 35.3504, "priceBefore": 35, "priceAfter": 35.0007, "fee": 0.001 } }
```

## Trading 🔒

### `POST /stocks/:symbol/buy`
Body: `{ "aura": 1000 }` (spend up to that much aura; you get as many shares as it buys, fee included)
or `{ "shares": 10 }` (positive, up to 4 decimal places).
→ `{ "trade": { ...same shape as a quote }, "aura": 99000.1 }` (`aura` is your new balance).
`400` if you can't afford it.

**Trade size limit:** one buy or sell can move at most 5% of a pool's shares (`maxTradeShares` on the stock,
`MAX_TRADE_SHARE` in config). Bigger trades get a `400`; split them up.

### `POST /stocks/:symbol/sell`
Body: `{ "aura": 1000 }` (sell as few shares as pay out at least that much, fee included) or `{ "shares": 10 }` → same response shape.
`400` if you don't own that many, or your shares can't pay that much. If what would be left is worth under 0.01 aura, the whole position is sold so no dust is left.
`GET /stocks/:symbol/quote?side=sell&aura=1000` previews a sell by aura.

Buying, selling or quoting a removed meme gives `410`. The creator of a meme can't sell any of it until
`creatorLockedUntil` (`403` with `lockedUntil`).

### How prices move
Each stock is an automated market maker (constant product, `aura × shares = k`). `price = auraInPool / sharesInPool`. Buying takes shares out of the pool, so the price goes up; selling puts them back, so it goes down. Bigger trades get a worse average price (slippage). A 0.1% fee stays in the pool.

## Listing a meme

Any player can list a new meme stock. Settings are in `backend/src/config.js` and can be changed with env vars.

- **Cost:** Â1,000 (`LISTING_COST`). It is the creator's seed money: it buys their first shares in the new
  pool through the normal AMM maths (0.1% fee), and is logged as a buy.
- **Pool:** opens at Â10 a share (`LISTING_START_PRICE`) with 20,000 shares (`LISTING_POOL_SHARES`), so
  Â200,000 of aura opposite them, like a catalogue stock. The creator's buy lifts the price about 1% and
  gives them 99 whole shares (as many as Â1,000 pays for).
- **Limits:** 2 listings per player per rolling 24 hours (`LISTINGS_PER_DAY`, `429` with `retryAt`). Bots can't list.
- **Creator lock:** the creator can't sell any shares of their own meme for 24 hours (`CREATOR_LOCK_HOURS`).
- **Duplicates (`409` with `field` and `duplicateOf`):**
  - Tickers are unique among every stock ever listed, including retired and removed ones.
  - Names are normalised (lower case, accents, spaces, punctuation and emoji removed) and refused when they
    match an existing name, use the same words in another order, are within 80% edit similarity, mostly
    contain another name, or equal an existing ticker.
  - Icons get a 64-bit difference hash. One within 8 bits of any listed icon or of the catalogue's
    own artwork (`backend/src/artworkHashes.json`, rebuilt with `npm run hash-artwork`) is refused.
    That catches resized and recompressed copies.
- **Images:** re-encoded on the server as a 256×256 WebP, centre-cropped, with all metadata dropped.
- **Content check:** name, ticker, description and icon go to OpenAI's moderation endpoint
  (`omni-moderation-latest`) together. Refused (`422` with `categories`) when OpenAI flags it or any category
  scores 0.4 or more (`MODERATION_THRESHOLD`). It fails closed: with no `OPENAI_API_KEY`, or if OpenAI is
  down, listing returns `503` and nothing is charged.

### `GET /stocks/listing-info?name=&symbol=`
→ `{ cost, startPrice, poolShares, perDay, usedToday, lockHours, moderationEnabled, problems: { name?, symbol? } }`.
`problems` says why a name or ticker would be refused as a duplicate.

### `POST /stocks` 🔒
Body: `{ "name": "Sleepy Penguin", "symbol": "ZZPG", "description": "…", "icon": "data:image/png;base64,…" }`.
Name 3–40 characters, ticker 2–5 letters or digits, description up to 200 characters, icon PNG, JPEG, WebP
or GIF up to 3 MB and at least 32×32. → `201 { "stock": {…}, "shares": 951.47, "aura": 90000 }`.

### `GET /stocks/:symbol/icon`
The uploaded icon as `image/webp`, cached for a day. `404` for catalogue stocks (their art is in the frontend).

## Reports and delisting

Players can report any meme as `indecent`, `duplicate`, `mean` or `not_meme`. One report per player per
meme; reporting again changes the reason. The creator and bots can't report.

**The rule** (`backend/src/delist.js`):
- A report **counts** when it's from a real player (not a bot, not the creator) who has made at least one
  trade on the exchange, so brand-new throwaway accounts can't brigade.
- The bar scales with how many players there are per meme on the market:
  `reports needed = max(5, ceil(3 × daily players / listed memes))`, where daily players are real players who
  traded anything in the last 24 hours and listed memes are stocks open for trading (not retired or removed).
  Set with `DELIST_MIN_REPORTS` and `DELIST_REPORT_FACTOR`. With 300 daily players and 100 memes that's 9
  reports; a quiet day still needs 5. The bar is the same for every meme at a given moment.
- Report counts and the bar are private: the API never returns them and the site never shows them, so nobody
  can see how close a meme is to removal.

**Refunds:** every holder, bots included, is paid in aura straight away. With A aura and S shares in the
pool and H shares held in total, the AMM would pay A × H / (S + H) if every holder sold, in whatever order.
Each holder gets their pro-rata share of that, `shares × A / (S + H)`, with no fee. Each payout is logged as a
sell at that price, so balances, trade history, charts and the leaderboard stay consistent, and the pool
keeps the same k. The removal is recorded in the `delistings` table.

### `GET /stocks/:symbol/reports`
→ `{ reasons: { indecent: "Indecent", … }, mine }`. `mine` is your own report's reason, or `null`.

### `POST /stocks/:symbol/reports` 🔒
Body: `{ "reason": "mean" }` → `201 { mine, delisted, delisting, aura }`.
`delisting` is `{ holders, shares, auraRefunded, pricePerShare }` when this report removed the meme.
`410` if it's already removed.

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

### `GET /messages/threads`
The chat list: your friends plus anyone you've messaged, most recent conversation first (friends you haven't talked to yet come last, A–Z).
```json
{ "threads": [ { "user": { "id": 2, "username": "bob" }, "friend": true, "unread": 1,
  "last": { "type": "message", "mine": false, "body": "thanks!", "createdAt": "..." } },
  { "user": { "id": 3, "username": "cy" }, "friend": true, "unread": 0, "last": null } ] }
```
`last` can also be `{ "type": "reaction", "mine", "reaction", "trade": { "side", "shares", "symbol" }, "createdAt" }`.

### `GET /messages/thread?with=bob&limit=100`
One conversation as a chat timeline, oldest first: messages both ways plus reactions to each other's trades.
```json
{ "with": { "id": 2, "username": "bob" }, "friend": true, "items": [
  { "type": "reaction", "id": "r5", "mine": true, "from": {...}, "reaction": "fire", "trade": { "id": 41, "side": "buy", "shares": 3, "symbol": "WIFI" }, "createdAt": "..." },
  { "type": "message", "id": "m3", "mine": true, "from": {...}, "to": {...}, "body": "nice pick", "trade": {...}, "createdAt": "...", "read": true } ] }
```

### `POST /messages/read`
Body: `{ "with": "bob" }`. Marks bob's messages to you and his reactions to your trades as read. → `{ "ok": true }`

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

### `GET /friends/board`
You and your accepted friends, highest net worth first.
```json
{ "board": [ { "id": 1, "username": "alice", "isMe": true, "netWorth": 1012345.67, "pnl": 12345.67,
  "pnlPercent": 1.23, "buys": 4, "sells": 1 } ] }
```

### `GET /achievements?user=bob`
Badges worked out from activity (nothing extra is stored). Leave out `user` for your own; friends only otherwise (`403`).
```json
{ "username": "bob", "achievements": [
  { "id": "whale", "unlocked": true, "unlockedAt": "2026-11-28T13:00:00Z", "detail": "$WIFI" },
  { "id": "bought_top", "unlocked": false, "unlockedAt": null, "detail": null } ] }
```
Ids: `first_trade` (any trade), `whale` (one trade of 5,000+ aura), `bought_top` (bought within 3% of the day's high, then it fell 10%), `sold_bottom` (sold within 3% of the low, then it rose 10%), `down_bad` (holding 90% below your average cost), `paper_hands` (sold within 5 minutes of buying), `diamond_hands` (a holding untouched for a day), `night_owl` (traded 3–4am UTC), `grim_reaper` (gave 5 RIP reactions), `social_butterfly` (3+ friends).

## Game 🔒

A game layer on top of trading. XP is worked out from activity (nothing is stored for trades, reactions or messages):
**10 XP per trade, 2 per reaction given, 3 per message sent**, plus XP from the Brainrot Test, daily rewards and quests.
Level *n* needs `50·n·(n−1)` XP in total (level 2 at 100, level 3 at 300, level 4 at 600…).

### `GET /game/profile?user=bob`
Leave out `user` for your own; friends only otherwise (`403`).
```json
{ "profile": { "username": "alice", "xp": 340, "level": 3, "levelXp": 40, "levelSize": 300, "nextLevelAt": 600,
  "streak": 2, "claimedToday": true,
  "brainrot": { "best": 73, "last": 60, "attempts": 3, "takenToday": true, "title": "Brainrot Enjoyer", "blurb": "..." },
  "breakdown": { "trades": 12, "reactions": 5, "messages": 3, "quizXp": 72, "dailyXp": 55, "questXp": 70 } } }
```

### `GET /game/quiz` · `POST /game/quiz`
`GET` returns 10 random self-assessment questions, `{ "questions": [ { "id": "grass", "text": "...", "options": [ { "id": 0, "text": "Today" }, ... ] } ] }` (points stay on the server).
`POST` body: `{ "answers": { "grass": 3, "tabs": 2, ... } }` (at least 8). Score = share of the maximum, 0–100. The first test each UTC day earns `20 + score/5` XP.
→ `201 { "result": { "score": 73, "title": "Brainrot Enjoyer", "blurb": "...", "xpEarned": 35, "best": 73, "newBest": true }, "profile": {...}, "leveledUp": false }`

Titles: 0–19 Touch-Grass Certified · 20–39 Casual Scroller · 40–59 Chronically Online · 60–79 Brainrot Enjoyer · 80–100 Terminally Brainrotted.

### `GET /users/:username/today`
What happened to a portfolio in the last 24 hours (or since the account was made, if newer), shown under the Net worth and Holdings cards and on today's trader card. Buying and selling today only counts for what it gained or lost, not for the aura moved in or out.

```json
{ "username": "bob", "worth": { "abs": 412.5, "pct": 3.1 }, "holdings": { "abs": 380.2, "pct": 6.4 } }
```
- `worth`: change in net worth with holdings at market price (aura + holdings + shorts). `pct` is against net worth 24h ago.
- `holdings`: change in "holdings if sold" (sell value after fees and slippage), counting aura spent or received on today's trades. `pct` is against that value 24h ago plus aura put in since.
- 404 for an unknown user.

### `GET /game/age`
Anyone's Meme Age is public too: `GET /users/:username/age` → `{ "username": "bob", "age": { ...same as below } }` (404 for an unknown user). It's shown on every portfolio.
**Meme Age** is a just-for-fun stat: how good a trader you are. Good traders are young, bad ones are boomers. It doesn't change any rewards.
Your trading return = (aura from sells + what your holdings would sell for now − aura spent on buys) ÷ aura spent on buys.
Holdings count at their liquidation value (fee and slippage included), and daily rewards don't count.
**age = 58 − 4.2 × return%**, clamped to 16–100: +10% or better is 16, break-even is 58, −10% or worse is 100. No trades = no age (`null`).
```json
{ "age": { "years": 37, "returnPct": 5, "pnl": 2500,
  "holdings": [ { "symbol": "RIZZ", "name": "...", "weight": 0.7, "gainPct": 8.4 } ],
  "topRisers": [ { "symbol": "GRSS", "name": "...", "changePercent24h": 24.7, "trend": 1 } ] } }
```
`gainPct` is each holding's gain if sold now vs what you paid. `topRisers` are today's biggest 24h movers.
`GET /game/profile` also includes `"age": { "years", "returnPct" }`.

### `POST /game/daily`
Once per UTC day (`409` after that). The streak grows if you claimed yesterday, otherwise it restarts at 1.
Reward: `25 + 5·(streak−1)` XP (capped at +50) and `250 · streak` aura (capped at 1,750).
→ `{ "reward": { "streak": 3, "xp": 35, "aura": 750 }, "aura": 100750, "profile": {...}, "leveledUp": false }`

### `GET /game/quests` · `POST /game/quests/:id/claim`
Three quests a day: the Brainrot Test plus two picked by the date from: make 3 trades, buy a meme under 10 aura, react to 2 friends' trades, message a friend, sell some shares, spend 5,000+ aura in one buy, hold 5 different memes. Progress counts today's activity.
→ `{ "day": "2026-11-28", "quests": [ { "id": "quiz", "title": "Take the Brainrot Test", "target": 1, "progress": 1, "xp": 30, "done": true, "claimed": false } ] }`
Claiming returns `{ quests, xpEarned, profile, leveledUp }`; `400` if not done, `409` if already claimed.

### `GET /game/leaderboard`
You and your friends, highest XP first: `{ "leaderboard": [ { "id", "username", "isMe", "xp", "level", "streak", "brainrotBest", "brainrotTitle" } ] }`

## Public

### `GET /leaderboard`
Every trader ranked by one metric. Stats are recomputed at most every 10 s.

| Query | Default | |
|---|---|---|
| `sort` | `netWorth` | `netWorth`, `change24h`, `change7d`, `returnPct`, `trades`, `volume`, `bestPick` |
| `order` | `desc` | `asc` or `desc` |
| `bots` | `0` | `1` includes the simulated traders |
| `watching` | `0` | `1` lists only the traders on your trader watchlist (empty when logged out) |
| `limit` / `offset` | `50` / `0` | limit is at most 200 |

Net worth counts holdings at what they would sell for now (fee and slippage included), like `/portfolio`.
`change24h` / `change7d` compare net worth now with net worth then: trades since then are undone and
shares are sold into each pool as it stood at that time. Anyone who joined since counts from the starting aura.
`bestPick` is the open position (bought for at least 1,000 aura) with the biggest % gain since it was bought,
measured by what it would sell for now.
`me` is your own row when logged in (also marked `isMe` in the list), even if it isn't on this page.
With `watching=1`, watched bots show even when `bots=0`; a bot is ranked among everyone and a person keeps
their rank in the list you asked for (`bots=0` or `1`). `q` searches inside the watchlist.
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

### `GET /users/:username`
Anyone's portfolio is public. Same shapes as `/portfolio` and `/trades` (last 20), plus their stats
from the leaderboard and their rank by net worth (among people, or among everyone for a bot).
```json
{
  "user": { "username": "alice", "isBot": false, "isMe": false, "joinedAt": "2026-11-28 14:46:56" },
  "stats": { "rank": 3, "of": 12, "netWorth": 1012345.67, "change24h": 1234.5, "returnPct": 1.23, "buys": 4, "sells": 1, "...": "same fields as a leaderboard row" },
  "portfolio": { "aura": 0, "holdingsValue": 0, "netWorth": 0, "holdings": [] },
  "trades": [ { "id": 1, "symbol": "MEME", "side": "buy", "shares": 10, "aura_amount": 350.1, "price_per_share": 35.01, "price_after": 35.02, "created_at": "2026-11-28 14:47:01" } ]
}
```

### `GET /users/:username/networth?range=24h`
Net worth over time for charts, `range` = `1h`, `24h`, `7d`, `30d` or `all` (since they joined).
121 points: 120 evenly spaced, then now. Rebuilt from the trade log and price history, with holdings at
what they would have sold for at each moment, so the last point is today's net worth and the first-to-last
change matches the leaderboard's `change24h` / `change7d`.
```json
{ "username": "alice", "range": "24h", "points": [ { "time": "2026-11-27T15:00:00.000Z", "value": 100000 } ] }
```

### `GET /health`
→ `{ "ok": true }`
