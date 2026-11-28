# Trading UI research → Meme-Stock Exchange

Reference screenshots (taken 28 Nov 2026) are in this folder:

| Platform | What it's best at | Screenshot |
|---|---|---|
| **Robinhood** | Simplicity, one big chart, one big button, lime-on-black brand | [robinhood.jpg](robinhood.jpg) |
| **TradingView** | Pro charting: candles, timeframe bar, watchlist sidebar | [tradingview.jpg](tradingview.jpg) |
| **Binance** | Dense exchange layout: order book, trades feed, ticker tape | [binance.jpg](binance.jpg) |
| **Coinbase** | Clean market list, filter pills, market-stats strip | [coinbase.jpg](coinbase.jpg) |
| **Polymarket** | Story-driven cards, probability lines, "hot topics" leaderboard | [polymarket.jpg](polymarket.jpg) |
| **eToro** | Discovery: featured asset cards, category chips, daily movers | [etoro.jpg](etoro.jpg) |

Pump.fun, the closest meme-coin analogue, is region-blocked here, so it isn't included.

---

## What the backend gives us

Source: [`docs/API.md`](../API.md), the repo wiki (Home and Local setup), and `backend/src`. The facts that shape the UI:

- **Currency is "aura"**, which is play money. Every account starts with 10,000. No real money is involved.
- **8 seeded meme stocks** (`WIFI`, `SHRK`, `SGMA`, `RIZZ`, `OHIO`, `NPC`, `GRSS`, `CTDG`), each with symbol, name, a one-line joke description, price, starting price, 24h change and pool reserves. There are **no images, categories, volume or social data**.
- **Prices come from an AMM** (`aura × shares = k`), not an order book. Every buy pushes the price up and every sell pushes it down, bigger trades suffer slippage, and there's a 1% fee.
- **Price history** is a list of `{price, time}` points (one per trade), with ranges `1h · 24h · 7d · 30d · all`. There's no open/high/low/close and no volume.
- **`/quote`** previews a trade (cost, average price, price after, fee) without executing it.
- **Trades are sized in shares**, not aura.
- **Portfolio** returns aura, holdings value, net worth, and per-holding shares, average cost and profit.
- **Leaderboard** is public: the top 50 users by net worth.
- **Auth** uses a username and password with an httpOnly cookie (`aura_session`). The frontend needs a login/register screen.
- **No real-time push** (no WebSockets), so the frontend has to poll.
- **`/trades` only returns *your own* trades.** There's no public trade feed.

**How the frontend connects:** proxy `/api` through Vite to `http://localhost:3000` (no CORS needed) and send every request with `credentials: 'include'`. Run the backend with `docker compose -f docker-compose.dev.yml up`.

Legend: ✅ the backend supports it as-is · 🟡 the frontend can derive it from existing data · ❌ needs a new backend endpoint or field

---

## Major visual components, in order of preference (revised for the backend)

### 1. Price header + hero line chart ✅
**Seen in:** Robinhood (clean line), Polymarket (probability lines).
**Data:** `GET /stocks/:symbol` and `GET /stocks/:symbol/history?range=…`
- **Line chart only.** History is one price per trade, with no OHLC, so candlesticks are dropped. The line is green if the price is above the start of the range and red if below.
- Timeframe row maps 1:1 to the API: **1H · 24H · 7D · 30D · ALL**.
- Header: `$SYMBOL`, name, big price, `change24h` / `changePercent24h` in green/red, and the joke `description` as the tagline.
- 🟡 Add an "all-time" badge comparing the price with `startingPrice` (e.g. "+340% since listing").
- ❌ *Dropped for now:* viral-event markers on the chart (there's no social data).

### 2. Buy / Sell ticket with live quote ✅
**Seen in:** Robinhood (one field, one button).
**Data:** `GET /quote` while typing, `POST /buy` or `POST /sell` on confirm.
- **This is now the star component**, because the AMM makes every trade move the price. Show a live preview:
  `Cost 126.38 aura · avg 12.64 · price after 12.53 (+0.2%) · fee 1%`.
- Show a **price-impact meter** (green → amber → red) from `priceBefore` and `priceAfter`. This replaces the order book and explains slippage visually.
- Input is in **shares**. Preset chips: `1 · 10 · 100 · MAX`. 🟡 MAX for buys is calculated from the user's aura and the pool reserves. MAX for sells is the user's holding.
- After a fill, show confetti or a rocket and the new aura balance (returned as `aura` in the response).
- Show `400` errors ("can't afford", "don't own that many") inline under the button.

### 3. Market list with sparklines ✅🟡
**Seen in:** Coinbase, TradingView watchlist.
**Data:** `GET /stocks`. Each sparkline comes from `/history?range=24h` (one request per stock; there are only 8).
- Each row shows symbol badge · name · price · sparkline · 24h % · a "Trade" button.
- 🟡 Sort tabs from existing fields: **All · Top gainers · Top losers · Cheapest**.
- 🟡 Use a ⭐ "Hodl list" stored in `localStorage` (there's no backend field for favourites).

### 4. Portfolio summary ✅
**Seen in:** Robinhood (the portfolio value is the home screen).
**Data:** `GET /portfolio` and `GET /trades`.
- Big **net worth** number, split into aura cash and holdings value.
- 🟡 Show **P&L against the 10,000 starting aura** (net worth − 10,000) as the headline gain or loss.
- Holdings table: shares, average cost, current price, value, profit (green/red).
- "Recent trades" list from `/trades`.
- ❌ *No net-worth-over-time chart* (there's no history endpoint for users).

### 5. Leaderboard ✅ (moved up from #7)
**Seen in:** Polymarket "Hot topics" numbered list.
**Data:** `GET /leaderboard`.
- The backend ranks **users**, not memes, so this becomes a **"Top traders by aura"** board: rank, username, net worth, and the current user highlighted.
- Give the top 3 gold, silver and bronze treatment. 🟡 Rank titles like Diamond hands 💎🙌 for #1–3 and NPC for last.

### 6. Top movers: Mooning / Getting rugged 🟡
**Seen in:** eToro Daily Movers, Coinbase Top movers.
**Data:** sort `/stocks` by `changePercent24h`.
- Two tinted columns or cards: the top 3 gainers and the top 3 losers.

### 7. Ticker tape + market stats strip 🟡
**Seen in:** Binance bottom tape, Coinbase stats strip.
**Data:** `/stocks`, polled.
- A scrolling tape of all 8 symbols with price and 24h %.
- 🟡 Stats strip: **Total aura in pools** (sum of `auraInPool`), **biggest mover**, **number of stocks**.
- ❌ *Dropped:* 24h volume and the "Hopium index" (there's no volume data).

### 8. Featured / discovery cards 🟡
**Seen in:** eToro featured cards.
**Data:** `/stocks`, plus a small **frontend-only lookup** mapping each symbol to an emoji, gradient and illustration (e.g. `SHRK` 🦈, `OHIO` 🌽, `NPC` 🤖). The backend has no images, so this lookup is how we get visual identity.
- A "Meme of the day" hero card (🟡 today's biggest mover) and a carousel of the other stocks.
- ❌ *Dropped:* category chips. Eight stocks don't need filtering, and there's no category field.

### 9. Auth screens + aura balance pill ✅ (new, required)
**Data:** `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` on load.
- A combined login/register modal following the API rules (username 3–20 characters, letters, digits or `_`; password 6–72 characters). Show `409` "username taken" and `401` errors inline.
- An **aura balance pill** in the navbar (`✨ 9,873.62 aura`), always visible when logged in, that updates after every trade.
- Logged-out users can browse and see quotes. Buy/Sell opens the login modal.

### 10. Live trade feed ❌ (was #9)
Not possible yet: `/trades` is private. Needs **`GET /trades/recent`** (public, all users) to show "@doge bought 200 $RIZZ · 3s ago".

### 11. Social / news panel ❌ (was #10)
There's no data source. Until then, the frontend can show a static "lore" blurb per meme from the same symbol → emoji/illustration lookup.

### 12. Disclaimer banner 🟡 (was #12)
Since aura is play money, a slim playful banner is enough: "Aura has no real value. Prices are pure vibes."

**Removed entirely:** order book and depth (an AMM has none; the price-impact meter in #2 replaces it), candlesticks and degen mode (no OHLC), hype score and lifecycle tags (no data; could later be 🟡 derived from 24h %).

---

## Polling plan (no WebSockets)

| Data | Endpoint | Refresh |
|---|---|---|
| Prices, tape, movers | `/stocks` | every 5 s |
| Chart on the detail page | `/stocks/:s/history` | every 5 s plus straight after own trade |
| Trade preview | `/stocks/:s/quote` | on input change (debounced 250 ms) plus every 5 s |
| Aura pill, portfolio | `/auth/me`, `/portfolio` | after each trade and every 15 s |
| Leaderboard | `/leaderboard` | every 30 s |

## Backend asks (nice to have)

1. `GET /trades/recent`: a public trade feed (enables #10 and whale alerts).
2. `volume24h` and `trades24h` on each stock (enables volume stats and a real "trending" sort).
3. `GET /portfolio/history`: net worth over time (enables a portfolio chart).
4. Optional `emoji` / `imageUrl` / `category` columns on `stocks`, so the identity lookup moves out of the frontend.
5. Shares-for-aura quoting (`?aura=100`), so users can type "spend 100 aura" instead of a share count.

---

## Cross-cutting design language

| Element | What the leaders do | Meme-exchange version |
|---|---|---|
| **Theme** | Dark by default for trading screens | Dark default; it makes emoji and illustrations pop |
| **Up/down colours** | Green / red, always | Keep them strictly. Never reuse green or red for decoration |
| **Brand accent** | Robinhood lime, Binance yellow | Our lime `#c6f432`, plus a purple/pink "aura" colour for the currency itself (the balance pill, aura amounts) |
| **Numbers** | Tabular/mono figures | JetBrains Mono plus `tabular-nums` for prices, aura and shares |
| **Motion** | Price flashes green/red on tick | Flash on each poll that changes a price. Confetti on fills |
| **Density** | Binance: dense. Robinhood: sparse | Sparse. Only 8 stocks, so everything fits on one screen |

## Screens to build (when we start)

1. **Market (home):** ticker tape, stats strip, meme-of-the-day card, Mooning/Rugged, market list with sparklines.
2. **Stock detail:** price header, line chart with range tabs, buy/sell ticket with live quote and impact meter, your position in this stock.
3. **Portfolio:** net worth and P&L headline, holdings table, recent trades.
4. **Leaderboard:** top traders, with you highlighted.
5. **Auth modal** and the **aura pill** in the navbar, shared across all screens.
