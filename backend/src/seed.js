import { config } from './config.js';
import { openDb } from './db.js';

export const SEED_STOCKS = [
  { symbol: 'WIFI', name: 'Wifi Reliability', price: 12.5, description: 'Tracks whether the wifi works when you actually need it.' },
  { symbol: 'SHRK', name: 'Shark Panic Index', price: 42, description: 'Rises every time someone hums the shark movie theme at the beach.' },
  { symbol: 'SGMA', name: 'Sigma Male Meme Popularity', price: 69, description: 'Grindset futures. Highly correlated with 5am alarm clocks.' },
  { symbol: 'RIZZ', name: 'Rizz Futures', price: 25, description: 'Speculative bets on unspoken rizz.' },
  { symbol: 'OHIO', name: 'Only In Ohio Index', price: 8.2, description: 'Measures cursed events per capita.' },
  { symbol: 'NPC', name: 'NPC Energy', price: 3.5, description: 'Low volatility. Repeats the same three lines.' },
  { symbol: 'GRSS', name: 'Touch Grass ETF', price: 15, description: 'Inversely correlated with screen time.' },
  { symbol: 'CTDG', name: 'Cat vs Dog Discourse', price: 33.3, description: 'Never resolves. Never stops trading.' },
];

// Adds any seed stocks that are not listed yet. Safe to run repeatedly.
export function seed(db) {
  const exists = db.prepare('SELECT 1 FROM stocks WHERE symbol = ?');
  const insertStock = db.prepare(`
    INSERT INTO stocks (symbol, name, description, starting_price, aura_reserve, share_reserve)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const insertPrice = db.prepare('INSERT INTO price_history (stock_id, price) VALUES (?, ?)');
  let added = 0;
  for (const s of SEED_STOCKS) {
    if (exists.get(s.symbol)) continue;
    const shares = config.initialShareReserve;
    const { lastInsertRowid } = insertStock.run(s.symbol, s.name, s.description, s.price, s.price * shares, shares);
    insertPrice.run(Number(lastInsertRowid), s.price);
    added++;
  }
  return added;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb();
  console.log(`Seeded ${seed(db)} new stocks`);
}
