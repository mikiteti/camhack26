# Meme Exchange backend

Express + SQLite API for the CamHack 2026 meme stock exchange. Currency is **aura points**; every new user starts with 100,000 (`STARTING_AURA`).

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

`src/simulate.js` fills an empty market with a believable past. It creates 2,000 bot traders who join over the last 30 days (a few on launch day, then an S-shaped growth curve), each starting with 1,000,000 aura (the early crowd got a bigger welcome bonus than new players' 100,000), and has them make about 150,000 trades through the real AMM maths with backdated timestamps.

- Every stock is relisted at 10-20% of its aura rating and climbs towards the rating along its own growth curve, with random-walk volatility, hype spikes, panic sells, two market-wide dips and a rally, busier UK evenings and weekends, whales, paper hands and people who drift off and leave their bags.
- Prices end close to the aura rating (typically within 15%).
- Pool sizes are chosen so the bots can afford the climb, which leaves each pool with roughly 8M to 20M aura; popular memes get deeper pools, but only gently, so penny stocks aren't fragile. A new player going all-in with 100,000 aura moves a typical stock about 1.4% and the shallowest about 2.5%.
- Trades, holdings, price history, pools and balances all agree, because they come from the same trades. The script checks this at the end.
- Bots are normal `users` rows with `is_bot = 1` and a random password nobody knows.

```bash
# from backend/, against ./data/exchange.db (or DB_PATH)
npm run simulate                    # needs a market with no trades yet
npm run simulate -- --reset         # wipes trades, holdings, price history, reactions and bots first;
                                    # real accounts stay but go back to 100,000 aura
npm run simulate -- --verify        # just check the existing data is consistent
npm run simulate -- --advance 7     # fast-forward a week: everything moves 7 days into the past,
                                    # then the bots trade from then until now (back up the DB first)
npm run simulate -- --bots 500 --days 14 --trades 40000 --seed 7

# inside the dev Docker setup (from the repo root)
docker compose -f docker-compose.dev.yml exec backend npm run simulate -- --reset
```

It runs in one transaction (about 25 seconds with the defaults), so a running server is not disturbed and a failed run changes nothing. The same seed gives the same history, shifted to end at the current time.

`--advance N` (`src/advance.js`) answers "what happens to our stocks over the next N days?" on an existing market. Every timestamp (trades, price history, holdings, accounts, friends, messages, game days) moves N days back; login sessions don't. Then the existing bots trade from N days ago until now at the market's recent pace, starting from today's pools and balances. Each stock's fair price wanders around its aura rating with its own volatility, hype spikes, panic sells and a market-wide mood. Real players don't trade, so their holdings just ride along, and the run prints each real player's net worth before and after. It's random each run unless you pass `--seed`, and it's checked for consistency at the end.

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
| POST | `/api/auth/register` | | `{username, password}` → creates user with 100,000 aura and logs in |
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
