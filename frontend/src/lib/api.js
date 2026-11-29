// Thin wrapper around the backend API (docs/API.md).
// All calls go to /api, which Vite proxies to the backend, and send the session cookie.

export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message)
    this.status = status
    this.data = data // the whole error body, e.g. { error, field } for a duplicate listing
  }
}

async function request(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    signal,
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
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data)
  return data
}

export const api = {
  // auth
  captcha: (format, signal) => request('/auth/captcha', { method: 'POST', body: { format }, signal }),
  register: (username, password, captchaId, captchaAnswer) =>
    request('/auth/register', { method: 'POST', body: { username, password, captchaId, captchaAnswer } }),
  login: (username, password) => request('/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
  updateProfile: (changes) => request('/auth/me', { method: 'PATCH', body: changes }),
  changePassword: (currentPassword, newPassword) =>
    request('/auth/password', { method: 'POST', body: { currentPassword, newPassword } }),

  // stocks
  stocks: () => request('/stocks'),
  news: (limit = 30) => request(`/news?limit=${limit}`),
  stock: (symbol) => request(`/stocks/${symbol}`),
  history: (symbol, range = '24h') => request(`/stocks/${symbol}/history?range=${range}`),
  // Buys are priced by the aura you spend, sells by the shares you sell.
  quoteBuy: (symbol, aura) => request(`/stocks/${symbol}/quote?side=buy&aura=${aura}`),
  quote: (symbol, side, shares) => request(`/stocks/${symbol}/quote?side=${side}&shares=${shares}`),
  buy: (symbol, aura) => request(`/stocks/${symbol}/buy`, { method: 'POST', body: { aura } }),
  quoteSellAura: (symbol, aura) => request(`/stocks/${symbol}/quote?side=sell&aura=${aura}`),
  // Sell by the aura you want back ({ aura }) or an exact number of shares ({ shares }).
  sell: (symbol, amount) => request(`/stocks/${symbol}/sell`, { method: 'POST', body: amount }),
  // listing a meme and reporting one (see docs/API.md "Listing a meme")
  listingInfo: (name = '', symbol = '') =>
    request(`/stocks/listing-info?name=${encodeURIComponent(name)}&symbol=${encodeURIComponent(symbol)}`),
  listMeme: (listing) => request('/stocks', { method: 'POST', body: listing }),
  reports: (symbol) => request(`/stocks/${symbol}/reports`),
  report: (symbol, reason) => request(`/stocks/${symbol}/reports`, { method: 'POST', body: { reason } }),
  shortQuote: (symbol, shares) => request(`/stocks/${symbol}/short/quote?shares=${shares}`),
  openShort: (symbol, quote) => request(`/stocks/${symbol}/short`, {
    method: 'POST', body: { shares: quote.shares, minEntryPrice: quote.pricePerShare, maxCollateral: quote.aura },
  }),
  closeShort: (id, shares, revision) => request(`/shorts/${id}/close`, { method: 'POST', body: { shares, revision } }),
  readShortExpiry: (id) => request(`/shorts/${id}/read-expiry`, { method: 'POST' }),

  // portfolio
  portfolio: () => request('/portfolio'),
  watchlist: () => request('/watchlist'),
  watch: (symbol) => request(`/watchlist/${encodeURIComponent(symbol)}`, { method: 'PUT' }),
  unwatch: (symbol) => request(`/watchlist/${encodeURIComponent(symbol)}`, { method: 'DELETE' }),
  traderWatchlist: () => request('/trader-watchlist'),
  watchTrader: (username) => request(`/trader-watchlist/${encodeURIComponent(username)}`, { method: 'PUT' }),
  unwatchTrader: (username) => request(`/trader-watchlist/${encodeURIComponent(username)}`, { method: 'DELETE' }),
  trades: (limit = 20) => request(`/trades?limit=${limit}`),
  leaderboard: (query = '') => request(`/leaderboard?${query}`),
  user: (username) => request(`/users/${encodeURIComponent(username)}`),
  userAge: (username) => request(`/users/${encodeURIComponent(username)}/age`),
  userToday: (username) => request(`/users/${encodeURIComponent(username)}/today`),
  netWorthHistory: (username, range = '24h') => request(`/users/${encodeURIComponent(username)}/networth?range=${range}`),

  // friends & social (see docs/API.md "Friends & social")
  friends: () => request('/friends'),
  addFriend: (username) => request('/friends/requests', { method: 'POST', body: { username } }),
  acceptFriend: (requestId) => request(`/friends/requests/${requestId}/accept`, { method: 'POST' }),
  declineFriend: (requestId) => request(`/friends/requests/${requestId}/decline`, { method: 'POST' }),
  removeFriend: (userId) => request(`/friends/${userId}`, { method: 'DELETE' }),
  friendFeed: (limit = 30) => request(`/friends/feed?limit=${limit}`),
  react: (tradeId, reaction) => request(`/trades/${tradeId}/reactions`, { method: 'POST', body: { reaction } }),
  unreact: (tradeId) => request(`/trades/${tradeId}/reactions`, { method: 'DELETE' }),
  sendMessage: (to, body, tradeId) => request('/messages', { method: 'POST', body: { to, body, tradeId } }),
  conversation: (username) => request(`/messages?with=${encodeURIComponent(username)}`),
  chatThreads: () => request('/messages/threads'),
  chatThread: (username) => request(`/messages/thread?with=${encodeURIComponent(username)}`),
  chatRead: (username) => request('/messages/read', { method: 'POST', body: { with: username } }),
  inbox: (limit = 30) => request(`/social/inbox?limit=${limit}`),
  markInboxRead: () => request('/social/inbox/read', { method: 'POST' }),
  friendsBoard: () => request('/friends/board'),
  achievements: (username) => request(`/achievements${username ? `?user=${encodeURIComponent(username)}` : ''}`),

  // game (see docs/API.md "Game")
  gameProfile: (username) => request(`/game/profile${username ? `?user=${encodeURIComponent(username)}` : ''}`),
  quiz: () => request('/game/quiz'),
  submitQuiz: (answers) => request('/game/quiz', { method: 'POST', body: { answers } }),
  claimDaily: () => request('/game/daily', { method: 'POST' }),
  quests: () => request('/game/quests'),
  claimQuest: (id) => request(`/game/quests/${id}/claim`, { method: 'POST' }),
  gameLeaderboard: () => request('/game/leaderboard'),
  memeAge: () => request('/game/age'),
}

// Shared cache for price histories (used by sparklines). Several sections can ask for
// the same stock at once; this makes sure it's fetched only once, and reused for `maxAgeMs`.
const historyCache = new Map() // key -> { at, promise }

export function cachedHistory(symbol, range = '24h', maxAgeMs = 10000) {
  const key = `${symbol}:${range}`
  const hit = historyCache.get(key)
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.promise
  const promise = api.history(symbol, range).then(
    (d) => d.points,
    () => {
      historyCache.delete(key) // don't cache failures
      return []
    },
  )
  historyCache.set(key, { at: Date.now(), promise })
  return promise
}

// Same constant-product maths as backend/src/amm.js, used only for the MAX button:
// the most aura one buy can spend: your whole balance, or the cost of the per-trade limit
// (stock.maxTradeShares), whichever is smaller. Rounded down to whole aura.
// What selling `shares` right now would pay out, after the fee and slippage.
export function sellPayout(stock, shares, fee = 0.001) {
  const A = stock.auraInPool
  const S = stock.sharesInPool
  if (!A || !S || !(shares > 0)) return 0
  return (A - (A * S) / (S + shares)) * (1 - fee)
}

export function maxBuyAura(stock, balance, fee = 0.001) {
  const A = stock.auraInPool
  const S = stock.sharesInPool
  if (!A || !S || balance <= 0) return 0
  const n = stock.maxTradeShares ?? S * 0.05
  const capCost = ((A * S) / (S - n) - A) * (1 + fee) * 0.9999
  return Math.max(0, Math.floor(Math.min(balance, capCost)))
}
