import { config } from './config.js';
import { openDb } from './db.js';

// `aura` is each stock's aura rating from 1 (no aura) to 100 (maximum aura).
// It is also the stock's starting price, in aura points per share.
export const SEED_STOCKS = [
  { symbol: 'WIFI', name: 'Wifi Reliability', aura: 35, description: 'Tracks whether the wifi works when you actually need it.' },
  { symbol: 'SHRK', name: 'Shark Panic Index', aura: 60, description: 'Rises every time someone hums the shark movie theme at the beach.' },
  { symbol: 'SGMA', name: 'Sigma Male Meme Popularity', aura: 72, description: 'Grindset futures. Highly correlated with 5am alarm clocks.' },
  { symbol: 'RIZZ', name: 'Rizz Futures', aura: 85, description: 'Speculative bets on unspoken rizz.' },
  { symbol: 'OHIO', name: 'Only In Ohio Index', aura: 18, description: 'Measures cursed events per capita.' },
  { symbol: 'NPC', name: 'NPC Energy', aura: 3, description: 'Low volatility. Repeats the same three lines.' },
  { symbol: 'GRSS', name: 'Touch Grass ETF', aura: 90, description: 'Inversely correlated with screen time.' },
  { symbol: 'CTDG', name: 'Cat vs Dog Discourse', aura: 55, description: 'Never resolves. Never stops trading.' },
  { symbol: "ZZZ", name: "Student Sleep Index", aura: 8, description: "Hovers near zero in exam season. Spikes briefly during 9am lectures." },
  { symbol: "DDLN", name: "Deadline Pressure", aura: 12, description: "Rises exponentially as 23:59 approaches." },
  { symbol: "WASH", name: "Available Washing Machines", aura: 6, description: "Always one fewer than you need. Someone's wet laundry has been in there since Tuesday." },
  { symbol: "LATER", name: "Procrastination Index", aura: 15, description: "Will update its price tomorrow. Probably." },
  { symbol: "EGO", name: "Collective Ego", aura: 40, description: "Too big to fail. Just ask it." },
  { symbol: "CHRSM", name: "Global Charisma Index", aura: 95, description: "Humanity's ability to walk into a room and own it. Currently staring at the floor." },
  { symbol: "CRNG", name: "Collective Cringe", aura: 2, description: "Fully backed by every photo from 2014." },
  { symbol: "DLSN", name: "Delusion Index", aura: 25, description: "Counts everyone who thinks this is the year they start going to the gym." },
  { symbol: "UMM", name: "Awkward Silence Index", aura: 4, description: "Measured in elevator seconds." },
  { symbol: "OVRTH", name: "Overthinking Index", aura: 10, description: "What did they mean by 'ok.'?" },
  { symbol: "BSCT", name: "Biscuit Reserves", aura: 50, description: "Strategic national stockpile. Dunking causes volatility." },
  { symbol: "VOLT", name: "Energy Drink Demand", aura: 30, description: "Correlates perfectly with deadlines and heart palpitations." },
  { symbol: "PNPL", name: "Pineapple on Pizza Sentiment", aura: 33, description: "Trading has been halted twice due to family arguments." },
  { symbol: "MEME", name: "Global Meme Index", aura: 69, description: "The benchmark the rest of this exchange is measured against." },
  { symbol: "SKBDI", name: "Skibidi Toilet Popularity", aura: 14, description: "Nobody over 25 understands what this tracks." },
  { symbol: "BRAIN", name: "Brainrot Index", aura: 7, description: "Goes up every time you scroll for 'just five more minutes'." },
  { symbol: "VIRAL", name: "TikTok Virality", aura: 48, description: "Half-life of about 48 hours." },
  { symbol: "LORE", name: "Internet Lore Complexity", aura: 66, description: "You had to be there. And read 14 threads. And a wiki." },
  { symbol: "CNCL", name: "Cancellation Risk", aura: 5, description: "One old tweet away from zero." },
  { symbol: "HYPE", name: "AI Hype Index", aura: 42, description: "Up 400% on the word 'agentic' alone." },
  { symbol: "CAPY", name: "Capybara Popularity", aura: 97, description: "Calmest asset on the market. Gets along with everyone." },
  { symbol: "HONK", name: "Goose Aggression Index", aura: 88, description: "Peace was never an option." },
  { symbol: "MEOW", name: "Cat Internet Dominance", aura: 92, description: "The internet's oldest blue-chip asset." },
  { symbol: "ORNG", name: "Orange Cat Intelligence", aura: 67, description: "One brain cell, shared across the whole species. Enormous upside." },
  { symbol: "TRASH", name: "Raccoon Crime Index", aura: 74, description: "Trash pandas, organised. Strongest trading after midnight." },
  { symbol: "CAWW", name: "Crow Intelligence Index", aura: 83, description: "They remember your face. Invest accordingly." },
  { symbol: "WHEEL", name: "Hamster Wheel Activity", aura: 20, description: "Runs all night, gets nowhere. Very relatable." },
  { symbol: "QUEUE", name: "Queue Length Index", aura: 9, description: "Always longer in the line you didn't pick." },
  { symbol: "DRIZL", name: "Rain Misery Index", aura: 11, description: "Peaks the moment you leave without an umbrella." },
  { symbol: "MNDAY", name: "Monday Hatred", aura: 1, description: "Spikes reliably once a week. Has never crashed." },
  { symbol: "1PCT", name: "Phone Battery Anxiety", aura: 3, description: "Tracks the panic between 15% and 1%." },
  { symbol: "JAM", name: "Traffic Misery", aura: 7, description: "Bumper-to-bumper volatility." },
  { symbol: "RESET", name: "Password Forgotten Index", aura: 6, description: "Must contain an uppercase letter, a number and a childhood trauma." },
  { symbol: "PRNTR", name: "Printer Reliability", aura: 2, description: "Jams exactly when you're already late." },
  { symbol: "SOCK", name: "Missing Sock Index", aura: 13, description: "Where do they go? Analysts suspect the washing machine." },
  { symbol: "CHAOS", name: "Global Disorder Index", aura: 58, description: "Entropy only goes one way. So does this, mostly." },
  { symbol: "QBIT", name: "Quantum Weirdness", aura: 80, description: "Both up and down until you check the price." },
  { symbol: "LAG", name: "Internet Latency", aura: 5, description: "Price updates arrive... eventually." },
  { symbol: "RAM", name: "Global RAM Shortage", aura: 38, description: "Chrome just opened another tab." },
  { symbol: "GPU", name: "GPU Demand", aura: 78, description: "Everyone needs one. Nobody can get one." },
  { symbol: "UFO", name: "Alien Disclosure Probability", aura: 77, description: "Any day now. Has been any day now since 1947." },
  { symbol: "VLLN", name: "Villain Popularity", aura: 86, description: "Everyone's rooting for the bad guy this season." },
  { symbol: "RETRO", name: "Nostalgia Index", aura: 61, description: "Things were better before. They weren't, but the chart says so." },
  { symbol: "YAWN", name: "Global Boredom", aura: 4, description: "Inversely correlated with Wifi Reliability." },
  { symbol: "VIBE", name: "Vibe Index", aura: 99, description: "No fundamentals. Only vibes." },
  { symbol: "LOO", name: "Toilet Availability", aura: 16, description: "Plummets the moment you actually need one." },
  { symbol: "DOOM", name: "Apocalypse Probability", aura: 45, description: "Long-term bull market. Short-term, who knows." },
  { symbol: "SNOOZ", name: "Snooze Button Frequency", aura: 19, description: "Five more minutes. Five more minutes. Five more minutes." },
  { symbol: "PANIC", name: "Exam Panic Index", aura: 9, description: "Spikes three days before the exam, never three weeks." },
  { symbol: "BROKE", name: "Student Financial Misery", aura: 10, description: "Pasta-based economy. A penny stock for a reason." },
  { symbol: "GRVTY", name: "Gravity Confidence Index", aura: 70, description: "The most stable asset there is. Has kept everyone grounded for billions of years." },
  { symbol: "WHY", name: "Existential Crisis Index", aura: 23, description: "Peaks around 3am." },
  { symbol: "OFFSH", name: "Tax Avoidance Sentiment", aura: 28, description: "Registered in the Cayman Islands for some reason." },
  { symbol: "BUBL", name: "Market Bubble Index", aura: 50, description: "This exchange might be one. Try not to think about it." },
  { symbol: "PDOOM", name: "AI Doom Anxiety", aura: 31, description: "Rises every time a chatbot says something slightly too clever." },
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
    const { lastInsertRowid } = insertStock.run(s.symbol, s.name, s.description, s.aura, s.aura * shares, shares);
    insertPrice.run(Number(lastInsertRowid), s.aura);
    added++;
  }
  return added;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb();
  console.log(`Seeded ${seed(db)} new stocks`);
}
