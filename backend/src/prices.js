// Every stock's full price history, held in memory and topped up with new points as trades
// happen, so "what did X cost at time T" is a binary search instead of a database query.
// Used by the net worth charts, which ask that for ~120 moments x every stock a user held.
const states = new WeakMap(); // db -> { lastId, byStock: Map(stockId -> { ts: number[], ps: number[] }) }
const toMs = (sqliteTime) => Date.parse(sqliteTime.replace(' ', 'T') + 'Z');

export function priceIndex(db) {
  const { maxId } = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM price_history').get();
  let st = states.get(db);
  if (!st || maxId < st.lastId) {
    st = { lastId: 0, byStock: new Map() };
    states.set(db, st);
  }
  if (maxId > st.lastId) {
    const rows = db.prepare('SELECT id, stock_id, price, recorded_at FROM price_history WHERE id > ? ORDER BY id').all(st.lastId);
    for (const r of rows) {
      let s = st.byStock.get(r.stock_id);
      if (!s) st.byStock.set(r.stock_id, (s = { ts: [], ps: [], sorted: true }));
      const t = toMs(r.recorded_at);
      if (s.ts.length && t < s.ts[s.ts.length - 1]) s.sorted = false;
      s.ts.push(t);
      s.ps.push(r.price);
    }
    // Points normally arrive in time order; if a backdated one didn't, sort that stock once.
    for (const s of st.byStock.values()) {
      if (s.sorted) continue;
      const order = s.ts.map((_, i) => i).sort((a, b) => s.ts[a] - s.ts[b]);
      s.ts = order.map((i) => s.ts[i]);
      s.ps = order.map((i) => s.ps[i]);
      s.sorted = true;
    }
    st.lastId = maxId;
  }
  return {
    // The last recorded price at or before `ms`, or `fallback` (the listing price) if there's none.
    priceAt(stockId, ms, fallback) {
      const s = st.byStock.get(stockId);
      if (!s || !s.ts.length || s.ts[0] > ms) return fallback;
      let lo = 0;
      let hi = s.ts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (s.ts[mid] <= ms) lo = mid;
        else hi = mid - 1;
      }
      return s.ps[lo];
    },
  };
}
