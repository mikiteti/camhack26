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
  { symbol: "ZZZ", name: "Student Sleep Index", price: 4.2, description: "Hovers near zero in exam season. Spikes briefly during 9am lectures." },
  { symbol: "DDLN", name: "Deadline Pressure", price: 66.6, description: "Rises exponentially as 23:59 approaches." },
  { symbol: "WASH", name: "Available Washing Machines", price: 2.1, description: "Always one fewer than you need. Someone's wet laundry has been in there since Tuesday." },
  { symbol: "LATER", name: "Procrastination Index", price: 18, description: "Will update its price tomorrow. Probably." },
  { symbol: "EGO", name: "Collective Ego", price: 99, description: "Too big to fail. Just ask it." },
  { symbol: "CHRSM", name: "Global Charisma Index", price: 27, description: "Humanity's ability to walk into a room and own it. Currently staring at the floor." },
  { symbol: "CRNG", name: "Collective Cringe", price: 31, description: "Fully backed by every photo from 2014." },
  { symbol: "DLSN", name: "Delusion Index", price: 77.7, description: "Counts everyone who thinks this is the year they start going to the gym." },
  { symbol: "UMM", name: "Awkward Silence Index", price: 9.5, description: "Measured in elevator seconds." },
  { symbol: "OVRTH", name: "Overthinking Index", price: 44, description: "What did they mean by 'ok.'?" },
  { symbol: "BSCT", name: "Biscuit Reserves", price: 12, description: "Strategic national stockpile. Dunking causes volatility." },
  { symbol: "VOLT", name: "Energy Drink Demand", price: 24, description: "Correlates perfectly with deadlines and heart palpitations." },
  { symbol: "PNPL", name: "Pineapple on Pizza Sentiment", price: 13, description: "Trading has been halted twice due to family arguments." },
  { symbol: "MEME", name: "Global Meme Index", price: 42, description: "The benchmark the rest of this exchange is measured against." },
  { symbol: "SKBDI", name: "Skibidi Toilet Popularity", price: 9, description: "Nobody over 25 understands what this tracks." },
  { symbol: "BRAIN", name: "Brainrot Index", price: 6.7, description: "Goes up every time you scroll for 'just five more minutes'." },
  { symbol: "VIRAL", name: "TikTok Virality", price: 38, description: "Half-life of about 48 hours." },
  { symbol: "LORE", name: "Internet Lore Complexity", price: 51, description: "You had to be there. And read 14 threads. And a wiki." },
  { symbol: "CNCL", name: "Cancellation Risk", price: 23, description: "One old tweet away from zero." },
  { symbol: "HYPE", name: "AI Hype Index", price: 88, description: "Up 400% on the word 'agentic' alone." },
  { symbol: "CAPY", name: "Capybara Popularity", price: 29, description: "Calmest asset on the market. Gets along with everyone." },
  { symbol: "HONK", name: "Goose Aggression Index", price: 35, description: "Peace was never an option." },
  { symbol: "MEOW", name: "Cat Internet Dominance", price: 64, description: "The internet's oldest blue-chip asset." },
  { symbol: "ORNG", name: "Orange Cat Intelligence", price: 0.5, description: "One brain cell, shared across the whole species. Enormous upside." },
  { symbol: "TRASH", name: "Raccoon Crime Index", price: 21, description: "Trash pandas, organised. Strongest trading after midnight." },
  { symbol: "CAWW", name: "Crow Intelligence Index", price: 57, description: "They remember your face. Invest accordingly." },
  { symbol: "WHEEL", name: "Hamster Wheel Activity", price: 7.5, description: "Runs all night, gets nowhere. Very relatable." },
  { symbol: "QUEUE", name: "Queue Length Index", price: 14, description: "Always longer in the line you didn't pick." },
  { symbol: "DRIZL", name: "Rain Misery Index", price: 19, description: "Peaks the moment you leave without an umbrella." },
  { symbol: "MNDAY", name: "Monday Hatred", price: 52, description: "Spikes reliably once a week. Has never crashed." },
  { symbol: "1PCT", name: "Phone Battery Anxiety", price: 1, description: "Tracks the panic between 15% and 1%." },
  { symbol: "JAM", name: "Traffic Misery", price: 16, description: "Bumper-to-bumper volatility." },
  { symbol: "RESET", name: "Password Forgotten Index", price: 11, description: "Must contain an uppercase letter, a number and a childhood trauma." },
  { symbol: "PRNTR", name: "Printer Reliability", price: 3.3, description: "Jams exactly when you're already late." },
  { symbol: "SOCK", name: "Missing Sock Index", price: 8, description: "Where do they go? Analysts suspect the washing machine." },
  { symbol: "CHAOS", name: "Global Disorder Index", price: 47, description: "Entropy only goes one way. So does this, mostly." },
  { symbol: "QBIT", name: "Quantum Weirdness", price: 33.3, description: "Both up and down until you check the price." },
  { symbol: "LAG", name: "Internet Latency", price: 15, description: "Price updates arrive... eventually." },
  { symbol: "RAM", name: "Global RAM Shortage", price: 58, description: "Chrome just opened another tab." },
  { symbol: "GPU", name: "GPU Demand", price: 95, description: "Everyone needs one. Nobody can get one." },
  { symbol: "UFO", name: "Alien Disclosure Probability", price: 5.5, description: "Any day now. Has been any day now since 1947." },
  { symbol: "VLLN", name: "Villain Popularity", price: 36, description: "Everyone's rooting for the bad guy this season." },
  { symbol: "RETRO", name: "Nostalgia Index", price: 25, description: "Things were better before. They weren't, but the chart says so." },
  { symbol: "YAWN", name: "Global Boredom", price: 10, description: "Inversely correlated with Wifi Reliability." },
  { symbol: "VIBE", name: "Vibe Index", price: 50, description: "No fundamentals. Only vibes." },
  { symbol: "LOO", name: "Toilet Availability", price: 3.7, description: "Plummets the moment you actually need one." },
  { symbol: "DOOM", name: "Apocalypse Probability", price: 13.13, description: "Long-term bull market. Short-term, who knows." },
  { symbol: "SNOOZ", name: "Snooze Button Frequency", price: 9.9, description: "Five more minutes. Five more minutes. Five more minutes." },
  { symbol: "PANIC", name: "Exam Panic Index", price: 61, description: "Spikes three days before the exam, never three weeks." },
  { symbol: "BROKE", name: "Student Financial Misery", price: 0.99, description: "Pasta-based economy. A penny stock for a reason." },
  { symbol: "GRVTY", name: "Gravity Confidence Index", price: 98, description: "The most stable asset there is. Has kept everyone grounded for billions of years." },
  { symbol: "WHY", name: "Existential Crisis Index", price: 22, description: "Peaks around 3am." },
  { symbol: "OFFSH", name: "Tax Avoidance Sentiment", price: 40, description: "Registered in the Cayman Islands for some reason." },
  { symbol: "BUBL", name: "Market Bubble Index", price: 100, description: "This exchange might be one. Try not to think about it." },
  { symbol: "PDOOM", name: "AI Doom Anxiety", price: 30, description: "Rises every time a chatbot says something slightly too clever." },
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
