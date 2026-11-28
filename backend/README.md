# Meme Exchange backend

Express + SQLite API for the CamHack 2026 meme stock exchange. Currency is **aura points**; every new user starts with 1,000,000.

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

The database file lives in `backend/data/` locally and in dev compose, or in the `exchange-data` Docker volume. Seed stocks are added automatically on startup. Copy `.env.example` to see the settings.

## How prices work (AMM)

Each stock is a constant-product pool: `aura_reserve × share_reserve = k`, and `price = aura_reserve / share_reserve`.
A stock is listed with 1,000,000 shares in its pool and `starting_price × 1,000,000` aura. Each seeded stock's starting price is its aura rating from 1 to 100 (see `src/seed.js`). Buying takes shares out and puts aura in, so the price rises; selling does the reverse. Bigger trades get worse average prices. A 1% fee stays in the pool. Every trade writes a row to `price_history`, ready for graphs.

After five real minutes without a successful trade, the stock price decays exponentially from its
last trade price or its listing price. `DECAY_ACCELERATION` defaults to 24, so the five-day modeled
half-life takes five real hours after the grace period. Set it to 1 for a five-day real half-life.
The model uses the roughly five-day half-life of a meme-quality shock as a starting point.
[Internet Meme Marketing over the Fad Cycle](https://doi.org/10.1177/10949968251320612)

Inactivity decay stops at 1% of the original listing price. Trades can move the price below that
level, in which case inactivity leaves it there. Decay adjusts both virtual reserves along their
constant-product curve. A successful trade stores the resulting reserves and restarts the grace
period. The market, quotes, portfolio, and leaderboard evaluate the same curve on demand. History
keeps listing and trade prices and samples the curve between those points using the configured rate.

## Backdated market history (simulation)

`src/simulate.js` fills an empty market with a believable past. It creates 2,000 bot traders who join over the last 30 days (a few on launch day, then an S-shaped growth curve), each with the normal 1,000,000 starting aura, and has them make about 150,000 trades through the real AMM maths with backdated timestamps.

- Every stock is relisted at 10-20% of its aura rating and climbs towards the rating along its own growth curve, with random-walk volatility, hype spikes, panic sells, two market-wide dips and a rally, busier UK evenings and weekends, whales, paper hands and people who drift off and leave their bags.
- Prices end close to the aura rating (typically within 15%).
- Pool sizes are chosen so the bots can afford the climb, which leaves each pool with roughly 2M to 25M aura. A real player's 1,000,000 aura buy moves a typical stock about 14%.
- Trades, holdings, price history, pools and balances all agree, because they come from the same trades. The script checks this at the end.
- Bots are normal `users` rows with `is_bot = 1` and a random password nobody knows.

```bash
# from backend/, against ./data/exchange.db (or DB_PATH)
npm run simulate                    # needs a market with no trades yet
npm run simulate -- --reset         # wipes trades, holdings, price history, reactions and bots first;
                                    # real accounts stay but go back to 1,000,000 aura
npm run simulate -- --verify        # just check the existing data is consistent
npm run simulate -- --bots 500 --days 14 --trades 40000 --seed 7

# inside the dev Docker setup (from the repo root)
docker compose -f docker-compose.dev.yml exec backend npm run simulate -- --reset
```

It runs in one transaction (about 25 seconds with the defaults), so a running server is not disturbed and a failed run changes nothing. The same seed gives the same history, shifted to end at the current time.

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
| POST | `/api/auth/register` | | `{username, password}` → creates user with 1,000,000 aura and logs in |
| POST | `/api/auth/login` | | `{username, password}` |
| POST | `/api/auth/logout` | | |
| GET | `/api/auth/me` | ✓ | current user and aura |
| GET | `/api/stocks` | | all stocks with price and 24h change |
| GET | `/api/stocks/:symbol` | | one stock |
| GET | `/api/stocks/:symbol/history?range=1h\|24h\|7d\|30d\|all` | | price points for graphs |
| GET | `/api/stocks/:symbol/quote?side=buy&shares=10` | | preview a trade's cost |
| POST | `/api/stocks/:symbol/buy` | ✓ | `{shares}` |
| POST | `/api/stocks/:symbol/sell` | ✓ | `{shares}` |
| GET | `/api/portfolio` | ✓ | aura, holdings, profit, net worth |
| GET | `/api/trades?limit=50` | ✓ | your recent trades |
| GET | `/api/leaderboard` | | top 50 by net worth |
| GET | `/api/health` | | |
