// Thin wrapper around the backend API (docs/API.md).
// All calls go to /api, which Vite proxies to the backend, and send the session cookie.

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  let data = null
  try {
    data = await res.json()
  } catch {
    // empty or non-JSON body
  }
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status)
  return data
}

export const api = {
  // auth
  register: (username, password) => request('/auth/register', { method: 'POST', body: { username, password } }),
  login: (username, password) => request('/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),

  // stocks
  stocks: () => request('/stocks'),
  stock: (symbol) => request(`/stocks/${symbol}`),
  history: (symbol, range = '24h') => request(`/stocks/${symbol}/history?range=${range}`),
  quote: (symbol, side, shares) => request(`/stocks/${symbol}/quote?side=${side}&shares=${shares}`),
  buy: (symbol, shares) => request(`/stocks/${symbol}/buy`, { method: 'POST', body: { shares } }),
  sell: (symbol, shares) => request(`/stocks/${symbol}/sell`, { method: 'POST', body: { shares } }),

  // portfolio
  portfolio: () => request('/portfolio'),
  trades: (limit = 20) => request(`/trades?limit=${limit}`),
}

// Same constant-product maths as backend/src/amm.js, used only for the MAX button:
// the most shares `budget` aura can buy right now, including the fee.
export function maxAffordableShares(stock, budget, fee = 0.01) {
  const A = stock.auraInPool
  const S = stock.sharesInPool
  if (!A || !S || budget <= 0) return 0
  const shares = S - (A * S) / (A + budget / (1 + fee))
  // round down to 4 dp and leave a hair of room for rounding on the server
  return Math.max(0, Math.floor(shares * 0.9999 * 10000) / 10000)
}
