# Meme Exchange backend

Express + SQLite API for the CamHack 2026 meme stock exchange. Currency is **aura points**; every new user starts with 10,000 (`STARTING_AURA`; accounts made before this keep what they started with).

## Run it

```bash
# development with Docker (from the repo root): code is mounted, no rebuilds,
# and the server reloads by itself when you save a file
docker compose -f docker-compose.dev.yml up

# production-style build (from the repo root)
docker compose up --build        # API on http://localhost:3000

# or locally (Node 22.13+)
cd backend && npm install && npm run dev
npm test                          # runs the API tests against an in-memory DB
```

The database file lives in `backend/data/` locally and in dev compose, or in the `exchange-data` Docker volume. On startup, the server adds missing seed stocks and refreshes the descriptions of existing seed stocks in place. Copy `.env.example` to see the settings.

## How prices work (AMM)

Each stock is a constant-product pool: `aura_reserve × share_reserve = k`, and `price = aura_reserve / share_reserve`.
A stock is listed with 1,000,000 shares in its pool and `starting_price × 1,000,000` aura. Each seeded stock's starting price is its aura rating from 1 to 100 (see `src/seed.js`). Buying takes shares out and puts aura in, so the price rises; selling does the reverse. Bigger trades get worse average prices. A 0.1% fee stays in the pool. One trade can move at most 5% of a pool's shares (`MAX_TRADE_SHARE`), so nobody can moon a stock in one click. Every trade writes a row to `price_history`, ready for graphs.

## Backdated market history (simulation)

`src/simulate.js` fills an empty market with a believable past. It creates 2,000 bot traders who join over the last 30 days (a few on launch day, then an S-shaped growth curve), each starting with 1,000,000 aura (the early crowd got a bigger welcome bonus than new players' 10,000), and has them make about 150,000 trades through the real AMM maths with backdated timestamps.

- Every stock is relisted at 10-20% of its aura rating and climbs towards the rating along its own growth curve, with random-walk volatility, hype spikes, panic sells, two market-wide dips and a rally, busier UK evenings and weekends, whales, paper hands and people who drift off and leave their bags.
- Prices end close to the aura rating (typically within 15%).
- Pool sizes are chosen so the bots can afford the climb, which leaves each pool with roughly 8M to 20M aura; popular memes get deeper pools, but only gently, so penny stocks aren't fragile. A new player going all-in with 10,000 aura moves a typical stock about 0.15% and the shallowest about 0.25%.
- Trades, holdings, price history, pools and balances all agree, because they come from the same trades. The script checks this at the end.
- Bots are normal `users` rows with `is_bot = 1` and a random password nobody knows.

```bash
# from backend/, against ./data/exchange.db (or DB_PATH)
npm run simulate                    # needs a market with no trades yet
npm run simulate -- --reset         # wipes trades, holdings, price history, reactions and bots first;
                                    # real accounts stay but go back to the starting aura (10,000)
npm run simulate -- --verify        # just check the existing data is consistent
npm run simulate -- --advance 7     # fast-forward a week: everything moves 7 days into the past,
                                    # then the bots trade from then until now (back up the DB first)
npm run simulate -- --bots 500 --days 14 --trades 40000 --seed 7
npm run simulate -- --reset --keep-bots --bot-aura 100000 --relist 20 --short-share 0.8 --short-reserve 20000000 --days 28 --trades 242000
                                    # same bot accounts, 100k aura each; 20 catalogue memes start out missing
                                    # and bots list them one by one over the 4 weeks (they show on those bots' profiles);
                                    # bots also short, cover, expire and get liquidated along the way

# inside the dev Docker setup (from the repo root)
docker compose -f docker-compose.dev.yml exec backend npm run simulate -- --reset
```

It runs in one transaction (about 25 seconds with the defaults), so a running server is not disturbed and a failed run changes nothing. The same seed gives the same history, shifted to end at the current time.

`--advance N` (`src/advance.js`) answers "what happens to our stocks over the next N days?" on an existing market. Every timestamp (trades, price history, holdings, accounts, friends, messages, game days) moves N days back; login sessions don't. Then the existing bots trade from N days ago until now at the market's recent pace, starting from today's pools and balances. Each stock's fair price wanders around its aura rating with its own volatility, hype spikes, panic sells and a market-wide mood. Real players don't trade, so their holdings just ride along, and the run prints each real player's net worth before and after. It's random each run unless you pass `--seed`, and it's checked for consistency at the end.

## Live bots (real-time trading)

`src/livebots.js` keeps the existing bots trading in real time, next to real players, for as long as it runs. You choose how many trades per second all the bots make together; it's the daily average, so evenings are busier and nights quieter (add `--flat` for the same rate all day). For scale, 0.1/s is about the pace of the busiest stretches of the simulated history, and 1/s is 86,400 trades a day.

```bash
# from backend/, against the same database as the server (DB_PATH)
npm run bots -- --tps 0.5           # or: BOT_TPS=0.5 npm run bots
npm run bots -- --tps 2 --flat      # 2 trades a second, around the clock
npm run bots -- --tps 0.5 --verbose # log every trade
npm run bots -- --help

# production Docker stack (from the repo root): runs next to the backend on the same volume
BOT_TPS=0.5 docker compose --profile bots up -d bots
docker compose logs -f bots         # a summary line every minute
docker compose stop bots            # stop trading (it restarts with the server otherwise)
```

To change the rate, run the `up -d bots` line again with a new `BOT_TPS`. It needs bots to exist, so run `npm run simulate` once first.

The bots don't use the site: trades are written straight to the database, arriving at random at the chosen rate, each made by one of the existing bots (busier bots more often). What makes the trades look real:

- Each bot keeps the same personality across restarts (it comes from the bot's id): how often it trades (some lurkers barely do), how big it goes (a few whales), two to five favourite memes, paper hands that panic-sell in a dip, and a style: buying what looks cheap, chasing what's moving, or just yoloing.
- They look at their own bags, their favourites, or whatever is buzzing, and buy or sell from there. Broke bots sell more, flush ones buy more.
- Round amounts: "Â5,000 worth", "sell half", "sell 50".
- Bots short too, through the same short engine as players, in a mix fixed by each bot's id (`src/shortMix.js`, the same in the simulation): 40% only buy and sell, 25% short in 15% of their trades, 20% in half, 10% in 75%, and 5% only short. A short trade covers one of their shorts or shorts the most overpriced of a few memes in view (up to Â15,000, a few open at once). Together bots use at most half of the short limits (the shared short reserve and each meme's caps), so real players can always short too. Change that with `--short-share` / `BOT_SHORT_SHARE` (0 turns bot shorting off).
- Each meme's fair price wanders around its aura rating with hype spikes, panic sells and market-wide crashes and rallies arriving at random, and bots trade towards it, so prices keep moving without running away. Player-listed memes start with their current price as their fair price.

To add history after the fact, `npm run bots -- --backfill 14 --tps 0.1` moves every timestamp 14 days into the past and then runs the live bots on a simulated clock from 14 days ago until now, through the same code as live trading (shorts, expiries and liquidations included). Stop the live bots **and the server** (it must be the only process with the database open: the time shift is one big write, and a second process sharing the WAL, especially over Docker Desktop's Mac file mount, can corrupt the database), back up the database first, and start the server again afterwards. The same goes for `simulate --advance`. It takes a few minutes for two weeks at 0.1/s.

Only bots that are switched on trade live. `npm run bot-accounts` manages that: `--deactivate-all` switches off every current bot (they keep their accounts, holdings and history), and `--create N` adds N new bots that start like a new player, with `STARTING_AURA` and nothing else. For example, `npm run bot-accounts -- --deactivate-all --create 2000` swaps the old crowd for a fresh one. Restart the live bots afterwards.

Every bot trade goes through the same code as a player's trade (`src/trade.js`) in its own short transaction, re-reading the pool and the bot's balance first, so it's safe to run while the server is live and players are trading. Bot trades are real trades with real timestamps, so they show up in charts, news, the leaderboard (with `?bots=1`) and `npm run simulate -- --verify` stays clean. If bots skip trades (say, a broke bot), the rate quietly nudges itself back to the target.

## Short selling

| Short-selling setting | Default | Purpose |
|---|---:|---|
| `SHORT_MAX_DURATION_HOURS` | 48 | Maximum time from each lot's opening, configurable up to 48 hours |
| `SHORT_COLLATERAL_RATIO` | 1.0 | Full entry notional, fixed at 1 |
| `SHORT_LIQUIDATION_LOSS_RATIO` | 0.8 | Fraction of collateral lost at the estimated executable buyback that triggers liquidation |
| `SHORT_BORROWING_FEE` | 0 | Recurring fee, fixed at 0 |
| `SHORT_EXPIRY_CHECK_INTERVAL_SECONDS` | 60 | Worker interval, configurable from 1 to 60 seconds |
| `SHORT_PRICE_IMPACT_ENABLED` | true | The AMM executes every short order, fixed at true |
| `SHORT_INITIAL_RESERVE` | 1,000,000 | One-time insurance allocation in aura, persisted when the reserve is created |
| `SHORT_MAX_POSITION_AURA` | 25,000 | Collateral ceiling per lot |
| `SHORT_MAX_USER_AURA` | 100,000 | Open collateral ceiling across one account |
| `SHORT_MAX_MEME_AURA` | 250,000 | Open collateral ceiling across one meme |
| `SHORT_MAX_MEME_SHARE` | 0.15 | Aggregate short interest allowed when opening, relative to the current share reserve |
| `SHORT_MAX_MEME_POSITIONS` | 100 | Maximum concurrent lots per meme and bound on each cascade |

The backend automatically creates `short_positions`, `short_trades`, `short_reserve` and `short_market_risk` in the existing SQLite database at startup. Keep the same persistent volume and run `docker compose up --build -d` to deploy the backend and frontend. If the live bots are enabled, rebuild them in the same deploy with `docker compose --profile bots up --build -d` so every trade writer runs the settlement checks. The backend checks overdue and retired lots at startup and on each tick, and the portfolio flags positions in their final hour. Report-driven delisting settles shorts by expiry time and ID before the existing long-holder refunds. Catalogue retirements close shorts on startup and still let existing shareholders sell.

The constant-product pool supplies the opening proceeds and receives the buyback cost. Opening proceeds form the restricted escrow portion of the reserve, and the existing transaction fee stays in the pool on each leg. Settlement combines the proceeds with the trader's collateral, pays the buyback, and returns the remainder to the trader. The separate insurance balance earmarks the maximum gain for each outstanding lot and a conservative allowance for losses beyond collateral across all markets. Orders that would exceed those commitments are rolled back. After the one-time insurance allocation, each market operation conserves aura across user balances, pools, escrow, collateral and insurance. Changing the initial allocation environment variable on an existing database leaves the persisted balance as recorded.

`npm run simulate -- --verify` includes short executions in the pool audit. An explicit simulation `--reset` clears short history and resets the insurance balance along with the rest of the market.

## Registration CAPTCHA

The backend serves a PNG challenge or a spoken WAV challenge. Both are rendered locally. The WAV uses bundled synthetic clips generated with [eSpeak NG](https://github.com/espeak-ng/espeak-ng). The application needs no speech package at runtime. To regenerate the clips, run `node backend/scripts/generate-captcha-voice.mjs /path/to/espeak-ng/dist/espeak-ng.js` with the `espeak-ng@1.0.2` package.

SQLite creates the CAPTCHA tables at startup. The server clears expired challenges and rate-limit records at startup and once a minute. Defaults per client IP are 30 challenge requests, 25 verification attempts, and 20 registration attempts with solved challenges per 300 seconds. Override these using `CAPTCHA_GENERATION_LIMIT`, `CAPTCHA_VERIFICATION_LIMIT`, `CAPTCHA_REGISTRATION_LIMIT` and `CAPTCHA_RATE_WINDOW_SECONDS`. The production Compose stack sets `CAPTCHA_TRUST_PROXY=true` because only its nginx ingress publishes a port. Set it only behind a trusted proxy when deploying the backend separately.

## Tables

| table | what it holds |
|---|---|
| `users` | id, unique username, bcrypt password hash, aura balance, `is_bot` flag for simulated traders |
| `sessions` | login tokens (sent as the `aura_session` httpOnly cookie) |
| `stocks` | symbol, name, description, starting price, AMM reserves |
| `holdings` | which stocks each user owns, share count, cost basis |
| `trades` | every buy and sell |
| `price_history` | a price point per stock at listing and after every trade |

## API

All responses are JSON. Send requests with `credentials: 'include'` from the frontend so the cookie goes along.

| method | path | auth | notes |
|---|---|---|---|
| POST | `/api/auth/register` | | `{username, password}` → creates user with 10,000 aura and logs in |
| POST | `/api/auth/login` | | `{username, password}` |
| POST | `/api/auth/logout` | | |
| GET | `/api/auth/me` | ✓ | current user and aura |
| GET | `/api/stocks` | | all stocks with price and 24h change |
| GET | `/api/stocks/:symbol` | | one stock |
| GET | `/api/stocks/:symbol/history?range=1h\|24h\|7d\|30d\|all` | | price points for graphs |
| GET | `/api/stocks/:symbol/quote?side=buy&aura=1000` | | preview a trade (`aura` or `shares` for buys, `shares` for sells) |
| POST | `/api/stocks/:symbol/buy` | ✓ | `{aura}` (spend this much) or `{shares}` |
| POST | `/api/stocks/:symbol/sell` | ✓ | `{shares}` |
| GET | `/api/portfolio` | ✓ | aura, holdings, profit, net worth |
| GET | `/api/trades?limit=50` | ✓ | your recent trades |
| GET | `/api/leaderboard` | | traders ranked by `?sort=` netWorth, change24h, change7d, returnPct, trades, volume or bestPick; bots hidden unless `?bots=1` |
| GET | `/api/health` | | |
