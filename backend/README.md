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

## Tables

| table | what it holds |
|---|---|
| `users` | id, unique username, bcrypt password hash, aura balance |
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
