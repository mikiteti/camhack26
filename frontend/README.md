# MemeX frontend

React 19 + Vite + Tailwind CSS v4 for the CamHack meme stock exchange. It talks to the backend in `../backend` (API reference: `../docs/API.md`).

## Run it

```bash
# Everything in Docker, with hot reload (from the repo root)
docker compose -f docker-compose.dev.yml up      # app on http://localhost:5173

# Production-style (from the repo root): nginx serves the build and proxies /api
docker compose up --build -d                     # app on http://localhost:8080

# Or plain Node: start the backend first (cd ../backend && npm run dev), then
npm install
npm run dev                                       # http://localhost:5173
```

All API calls go to `/api` on the same origin. In development Vite proxies them to `BACKEND_URL` (default `http://localhost:3000`); in production nginx proxies them to the `backend` container. Either way the login cookie just works and no CORS setup is needed.

## Layout

| Path | What it is |
|---|---|
| `src/lib/api.js` | Every backend call, plus the AMM maths for the YOLO/MAX button |
| `src/lib/store.jsx` | Logged-in user (aura balance) and the live stock list, polled every 5 s |
| `src/lib/hooks.js` | `usePoll`, the hash router (`#/`, `#/stock/WIFI`, `#/portfolio`), price-flash helper |
| `src/lib/memes.js` | Emoji + gradient per stock symbol (the backend has no images) |
| `src/components/` | Navbar + aura pill, auth modal, charts, market widgets, trade ticket |
| `src/pages/` | Market, stock detail, portfolio |
| `src/index.css` | Design tokens (colours, fonts, animations) |
