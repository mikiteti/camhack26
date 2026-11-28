import { config } from './config.js';
import { openDb, transaction } from './db.js';

// `aura` is each stock's aura rating from 1 (no aura) to 100 (maximum aura).
// It is also the stock's starting price, in aura points per share.
export const SEED_STOCKS = [
  { symbol: 'WIFI', name: 'Wifi Reliability', aura: 35, description: "Driven by real-time event catalysts, such as you sharing your screen." },
  { symbol: 'SHRK', name: 'Shark Panic Index', aura: 60, description: "Tracks two-note cello sequences detected within 50 metres of open water." },
  { symbol: 'SGMA', name: 'Sigma Male Meme Popularity', aura: 72, description: "Moves on 5 a.m. alarms, cold showers and motivational voiceovers over sad piano." },
  { symbol: 'RIZZ', name: 'Rizz Futures', aura: 85, description: "Priced on unspoken rizz. Spoken rizz is traded separately at a steep discount." },
  { symbol: 'OHIO', name: 'Only In Ohio Index', aura: 18, description: "Exposure to unexplained regional phenomena, mostly in Ohio." },
  { symbol: 'NPC', name: 'NPC Energy', aura: 3, description: "Low volatility. Management has the same three lines of dialogue on rotation." },
  { symbol: 'GRSS', name: 'Touch Grass ETF', aura: 90, description: "Inversely correlated with screen time. Underperforms during the rainy season." },
  { symbol: 'CTDG', name: 'Cat vs Dog Discourse', aura: 55, description: "A conflict with no ceasefire in sight. Volume spikes whenever a cat fetches." },
  { symbol: "ZZZ", name: "Student Sleep Index", aura: 8, description: "Sensitive to 9 a.m. lectures, exam season and anyone saying 'one more episode'." },
  { symbol: "DDLN", name: "Deadline Pressure", aura: 12, description: "Rises exponentially as 23:59 approaches. Extension announcements cause sharp crashes." },
  { symbol: "WASH", name: "Available Washing Machines", aura: 6, description: "Supply shocks driven by someone's wet laundry that has been in there since Tuesday." },
  { symbol: "LATER", name: "Procrastination Index", aura: 15, description: "Earnings call postponed. Will update the price tomorrow. Probably." },
  { symbol: "EGO", name: "Collective Ego", aura: 40, description: "Backed by everyone's private belief that they carried the group project." },
  { symbol: "CHRSM", name: "Global Charisma Index", aura: 95, description: "Tracks humanity's ability to walk into a room and own it. Currently looking at the floor." },
  { symbol: "CRNG", name: "Collective Cringe", aura: 2, description: "Fully collateralised by every photo from 2014." },
  { symbol: "DLSN", name: "Delusion Index", aura: 25, description: "Rallies every January when the gym membership is purchased. Corrects by February." },
  { symbol: "UMM", name: "Awkward Silence Index", aura: 4, description: "Measured in elevator seconds after saying goodbye to someone who is getting off at the same floor." },
  { symbol: "OVRTH", name: "Overthinking Index", aura: 10, description: "Driven by full stops at the end of texts and the word 'ok'." },
  { symbol: "BSCT", name: "Biscuit Reserves", aura: 50, description: "Strategic national reserve. Dunking for more than two seconds triggers a liquidity event." },
  { symbol: "VOLT", name: "Energy Drink Demand", aura: 30, description: "Correlates with deadlines, all-nighters and heart rate." },
  { symbol: "PNPL", name: "Pineapple on Pizza Sentiment", aura: 33, description: "Trading halted twice this year due to family arguments." },
  { symbol: "MEME", name: "Global Meme Index", aura: 69, description: "The benchmark index for internet culture. Everything else is measured against it." },
  { symbol: "SKBDI", name: "Skibidi Toilet Popularity", aura: 14, description: "Exposure to toilet-based cinematic universes. Nobody over 25 can explain the fundamentals." },
  { symbol: "BRAIN", name: "Brainrot Index", aura: 7, description: "Tracks internet culture. Up every time you scroll for 'just five more minutes'." },
  { symbol: "VIRAL", name: "TikTok Virality", aura: 48, description: "Driven by trending sounds. Half-life of roughly 48 hours." },
  { symbol: "LORE", name: "Internet Lore Complexity", aura: 66, description: "Priced on context you had to be there for, plus 14 threads and a wiki." },
  { symbol: "CNCL", name: "Cancellation Risk", aura: 5, description: "Event risk concentrated in one old tweet. Screenshots are forever." },
  { symbol: "HYPE", name: "AI Hype Index", aura: 42, description: "Up 400% on the word 'agentic' alone. Sensitive to keynote speeches." },
  { symbol: "CAPY", name: "Capybara Popularity", aura: 97, description: "The calmest asset on the market. Unbothered by geopolitics, predators or hot springs." },
  { symbol: "HONK", name: "Goose Aggression Index", aura: 88, description: "Highly exposed to unexpected geopolitical events for geese. Peace was never an option." },
  { symbol: "MEOW", name: "Cat Internet Dominance", aura: 92, description: "The internet's oldest blue chip. Pays dividends in knocked-over glasses." },
  { symbol: "ORNG", name: "Orange Cat Intelligence", aura: 67, description: "One brain cell, shared across the species on a rota. Today is not its turn." },
  { symbol: "TRASH", name: "Raccoon Crime Index", aura: 74, description: "Moves on bin lid technology and overnight activity. Strongest after midnight." },
  { symbol: "CAWW", name: "Crow Intelligence Index", aura: 83, description: "Long memory, longer grudges. Driven by whether you were nice to a crow in 2019." },
  { symbol: "WHEEL", name: "Hamster Wheel Activity", aura: 20, description: "High activity, zero distance. Trades mostly between 2 and 5 a.m." },
  { symbol: "QUEUE", name: "Queue Length Index", aura: 9, description: "Always longer in the line you didn't pick. Mean reversion begins the moment you switch." },
  { symbol: "DRIZL", name: "Rain Misery Index", aura: 11, description: "Driven by weather forecasts, forgotten umbrellas and white trainers." },
  { symbol: "MNDAY", name: "Monday Hatred", aura: 1, description: "Spikes reliably once a week. Has never had a down Sunday evening." },
  { symbol: "1PCT", name: "Phone Battery Anxiety", aura: 3, description: "Tracks the panic between 15% and 1%. Supported by strangers with the right cable." },
  { symbol: "JAM", name: "Traffic Misery", aura: 7, description: "Bumper-to-bumper volatility. Driven by roadworks nobody is working on." },
  { symbol: "RESET", name: "Password Forgotten Index", aura: 6, description: "Moves on password rules requiring a capital letter, a number and a childhood memory." },
  { symbol: "PRNTR", name: "Printer Reliability", aura: 2, description: "Exposed to cyan shortages, mysterious paper jams and being already late." },
  { symbol: "SOCK", name: "Missing Sock Index", aura: 13, description: "Tracks the unexplained disappearance of single socks. Analysts suspect the washing machine." },
  { symbol: "CHAOS", name: "Global Disorder Index", aura: 58, description: "Driven by world entropy. Only goes one way in the long run." },
  { symbol: "QBIT", name: "Quantum Weirdness", aura: 80, description: "Both up and down until you check the price. Checking the price moves the price." },
  { symbol: "LAG", name: "Internet Latency", aura: 5, description: "Real-time data, delivered eventually. Price updates arrive... now." },
  { symbol: "RAM", name: "Global RAM Shortage", aura: 38, description: "Driven by browser tabs. Chrome just opened another one." },
  { symbol: "GPU", name: "GPU Demand", aura: 78, description: "Demand from gamers, researchers and everyone training a model on their laptop." },
  { symbol: "UFO", name: "Alien Disclosure Probability", aura: 77, description: "Moves on blurry videos and government hearings. Any day now since 1947." },
  { symbol: "VLLN", name: "Villain Popularity", aura: 86, description: "Driven by villain songs, redemption arcs and good coats." },
  { symbol: "RETRO", name: "Nostalgia Index", aura: 61, description: "Exposure to start-up sounds of old consoles. Things were better before, says the chart." },
  { symbol: "YAWN", name: "Global Boredom", aura: 4, description: "Inversely correlated with Wifi Reliability and with anything happening." },
  { symbol: "VIBE", name: "Vibe Index", aura: 99, description: "No fundamentals. No earnings. Only vibes." },
  { symbol: "LOO", name: "Toilet Availability", aura: 16, description: "Supply collapses the moment you actually need one." },
  { symbol: "DOOM", name: "Apocalypse Probability", aura: 45, description: "Priced off world news. Long-term bull market, short-term tinned food." },
  { symbol: "SNOOZ", name: "Snooze Button Frequency", aura: 19, description: "Moves in five-minute increments from 7:00 until it's too late." },
  { symbol: "PANIC", name: "Exam Panic Index", aura: 9, description: "Spikes three days before the exam, never three weeks. Highlighter supply is a key input." },
  { symbol: "BROKE", name: "Student Financial Misery", aura: 10, description: "Pasta-backed economy. Rallies briefly on student loan day." },
  { symbol: "GRVTY", name: "Gravity Confidence Index", aura: 70, description: "The most stable asset in existence. Test it by knocking your pen off the desk." },
  { symbol: "WHY", name: "Existential Crisis Index", aura: 23, description: "Driven by ceilings at 3 a.m. and the question 'but what is the point'." },
  { symbol: "OFFSH", name: "Tax Avoidance Sentiment", aura: 28, description: "Registered in the Cayman Islands for reasons the CFO will not discuss." },
  { symbol: "BUBL", name: "Market Bubble Index", aura: 50, description: "This exchange might be one. Try not to think about it." },
  { symbol: "PDOOM", name: "AI Doom Anxiety", aura: 31, description: "Rises every time a chatbot says something slightly too clever." },
  { symbol: "67", name: "67", aura: 67, description: "Six seven. No further fundamental analysis available." },
  { symbol: "MARLN", name: "Marlon", aura: 89, description: "Sentiment is entirely dependent on the next clip." },
  { symbol: "TOWN", name: "In This Town", aura: 83, description: "Driven by local grudges told with the drama of a whole town turning on you." },
  { symbol: "JUP11", name: "Jupiter Incident 2011", aura: 71, description: "Exposure to classified space incidents nobody was supposed to see." },
  { symbol: "NOV26", name: "Remember November 2026", aura: 82, description: "The nostalgia trade started before the month even ended." },
  { symbol: "PBEAR", name: "Polar Bear", aura: 75, description: "A bear market with surprisingly bullish vibes. Sensitive to sea ice." },
  { symbol: "OALGO", name: "O Algo", aura: 63, description: "Or something. Analysts remain undecided." },
  { symbol: "CLAP", name: "Black Cat Clapping", aura: 84, description: "The market applauds every green candle. Also the red ones." },
  { symbol: "STATE", name: "State Property", aura: 58, description: "Shareholders have been informed that it is not theirs." },
  { symbol: "LOCK", name: "Lock Em Up", aura: 70, description: "Driven by indefensible food orders posted in public." },
  { symbol: "HI", name: "Scientists Reveal the Hi", aura: 62, description: "Moves on peer-reviewed greetings. Results not yet replicated." },
  { symbol: "MAD", name: "I Got So Mad", aura: 44, description: "Powered by small annoyances that take over the whole afternoon." },
  { symbol: "SAY", name: "Things to Say", aura: 56, description: "A diversified portfolio of things to say, none of which you said in the moment." },
  { symbol: "GAVIN", name: "Gavin Dorman", aura: 73, description: "Analysts are monitoring the Gavin situation closely." },
  { symbol: "JPHIL", name: "Jean Phil", aura: 76, description: "Tracks shadowboxing, houndstooth suits and immovable hair." },
  { symbol: "CHILE", name: "Chile", aura: 65, description: "A one-word reaction with considerable upside." },
  { symbol: "BIDDY", name: "Biddy Blas Scrib Doon", aura: 68, description: "Nobody can pronounce the quarterly earnings report." },
  { symbol: "BRAH", name: "What's Up Brah", aura: 78, description: "Strong fundamentals in the greetings sector." },
  { symbol: "BUGGN", name: "Baby You Buggin", aura: 59, description: "Driven by explanations that get harder to follow with every detail." },
  { symbol: "RUMP", name: "Rumpelstiltskin Tip Toeing in My Jordans", aura: 85, description: "Footwear and fairy-tale markets finally converge." },
  { symbol: "IQMAX", name: "IQmaxx", aura: 53, description: "The investment thesis is allegedly 200 IQ. Nobody has read it." },
  { symbol: "LOSER", name: "Losercore", aura: 21, description: "A contrarian play on staying in and doing nothing. Outperforms on Fridays." },
  { symbol: "STARK", name: "Tony Stark Head Turn", aura: 87, description: "One head turn can move the entire market." },
  { symbol: "ANAK", name: "Male Rage Anakin", aura: 64, description: "Volatility rises whenever someone underestimates the position. Sensitive to sand." },
  { symbol: "MALF", name: "Malfoid", aura: 40, description: "Driven by fan art and a very consistent Slytherin smirk." },
  { symbol: "KCAT", name: "Karate Cat", aura: 88, description: "Nine lives and a black belt in market timing." },
  { symbol: "MOG", name: "We Felt the Mog Across the Gym", aura: 90, description: "Price impact was felt across the entire gym." },
  { symbol: "FULL", name: "He Wanna Pay Full Price", aura: 55, description: "Discounts have been rejected by management." },
  { symbol: "JUMP", name: "Jump Rope Toy Soldiers", aura: 69, description: "Tiny soldiers, surprisingly big swings. Moves in time with the rope." },
  { symbol: "CPK", name: "Cabbage Patch Kid", aura: 57, description: "Driven by yarn hair futures and childhood nostalgia." },
  { symbol: "FISH", name: "Rare Fish", aura: 95, description: "Extremely illiquid. Extremely rare. Probably a fish." },
  { symbol: "CLAV", name: "Clavicular", aura: 79, description: "Priced on jawlines, canthal tilt and other things you can't unlearn." },
  { symbol: "FRAME", name: "Framemogged", aura: 52, description: "Moves on shoulder width relative to whoever is standing next to you." },
  { symbol: "COOK", name: "Cookie King", aura: 86, description: "The cookie economy has a new monarch. Crumbs are not redistributed." },
  { symbol: "SMARL", name: "Silver Surfer Marlon", aura: 91, description: "Silver-tier asset surfing the current trend. Moves at the speed of a clip." },
  { symbol: "LACY", name: "Lacy", aura: 72, description: "Streamer-driven volatility with questionable fundamentals." },
  { symbol: "SEATR", name: "Silver Eater", aura: 61, description: "Precious metals have never looked so appetising." },
  { symbol: "MFOOL", name: "Marlon Fooled the Internet", aura: 81, description: "The internet was caught on the wrong side of the trade." },
  { symbol: "NE30", name: "Nick Eh 30", aura: 77, description: "Positive vibes only. Never back down, never what?" },
  { symbol: "STIRN", name: "Max Stirner", aura: 66, description: "The entire portfolio belongs to the ego. Your shares are a spook." },
  { symbol: "DECAY", name: "Decayed Brigade", aura: 48, description: "A niche asset that refuses to disappear. Showed up after the battle was over." },
  { symbol: "JACK", name: "Jackery Jingleson", aura: 60, description: "Driven by tiny jump-rope routines and an unreasonable amount of fan art." },
  { symbol: "TLOAF", name: "Tiger Loaf", aura: 83, description: "A bread-shaped market heavyweight. Crust volatility expected." },
  { symbol: "YLEAN", name: "Yung Lean Storm", aura: 74, description: "Forecast: strong winds, washed-out colours and unpredictable sentiment." },
  { symbol: "GMORT", name: "Gucci Morty", aura: 76, description: "Interdimensional luxury with speculative margins." },
  { symbol: "JPOL", name: "John Politics", aura: 63, description: "Turns any question about breakfast into a debate. Highly correlated with election years." },
  { symbol: "NIUL", name: "Niu Lai", aura: 67, description: "Tracks one red cow's facial expressions. Committed shareholder base." },
  { symbol: "ONCE", name: "Just This Once", aura: 70, description: "A one-off exception that keeps happening. Third time this week." },
  { symbol: "RLOG", name: "Robert Loggia", aura: 58, description: "Spelled out in full on every statement, including 'space'." },
  { symbol: "DIP", name: "Three Layer Dip Stack", aura: 82, description: "Diversification, but edible. Someone always double-dips." },
  { symbol: "MISER", name: "Misery Girl", aura: 43, description: "The preferred hedge against good vibes." },
  { symbol: "MBAP", name: "Mbappé Special", aura: 88, description: "Moves on breakaways that are over before the defenders turn around." },
  { symbol: "NOTH", name: "For Example Nothing", aura: 50, description: "The prospectus contains, for example, nothing." },
  { symbol: "KWEB", name: "Kwebbelkop Laugh", aura: 47, description: "The laugh is priced in. The consequences are not." },
  { symbol: "ACCUR", name: "Accuracy Reenactments", aura: 65, description: "Historical accuracy is subject to market conditions." },
  { symbol: "EHH", name: "Funky Ehh", aura: 73, description: "The chart moves to its own rhythm. Driven by funky ehhs." },
  { symbol: "ADRI", name: "Adrian", aura: 75, description: "A name that has become an entire investment thesis." },
  { symbol: "CODER", name: "Code Rot", aura: 36, description: "Technical debt, finally tradable. Every fix depends on three other fixes." },
  { symbol: "AGAR", name: "Agartha", aura: 84, description: "An underground asset in the most literal sense. Directions vary by meme." },
  { symbol: "EVAN", name: "Evan Burger", aura: 69, description: "A burger with unusually speculative demand." },
  { symbol: "ANDY", name: "Andy Closing Laptop", aura: 78, description: "The universal signal to exit a position." },
  { symbol: "GGEZ", name: "GG EZ", aura: 61, description: "Victory was declared before the trade settled." },
  { symbol: "FRUIT", name: "Fruit Love Island", aura: 80, description: "Driven by recouplings, villas and produce with something to say." },
  { symbol: "MUST", name: "Mustard", aura: 72, description: "Condiment-backed sentiment. Trades at roughly twice the usual volume." },
  { symbol: "NAN", name: "Not Me Nan", aura: 64, description: "Family-related market volatility. Nan had nothing to do with it." },
  { symbol: "HUZZ", name: "Huzz", aura: 71, description: "Sentiment changes with every social interaction. Mostly the bad ones." },
  { symbol: "LARP", name: "Larptubers", aura: 55, description: "All the conviction of a fund manager, none of the credentials." },
  { symbol: "TRALA", name: "Tra La La SpongeBob", aura: 86, description: "An unusually cheerful asset. Unaffected by everyone else being serious." },
  { symbol: "RWOJ", name: "Recruiter Wojak", aura: 35, description: "Hiring sentiment meets existential dread. Entry level, five years' experience required." },
  { symbol: "LANT", name: "Thoughts on Lanterns", aura: 59, description: "Illuminating the market one thought at a time." },
  { symbol: "NEWCH", name: "My New Character", aura: 79, description: "A new character enters the market. Voice and walk are still being workshopped." },
  { symbol: "DIH", name: "Dih", aura: 54, description: "A single syllable with speculative upside." },
  { symbol: "THEO", name: "Coal Mining Theo Von", aura: 77, description: "Mining exposure with a conversational twist. Every story takes a very specific turn." },
  { symbol: "SKEL", name: "Skeleton Banging on Shield", aura: 81, description: "The market has issued a very noisy warning. Mostly shield-based." },
  { symbol: "PERF", name: "Performative Male", aura: 41, description: "Priced on tote bags, iced matcha and paperbacks held cover-out." },
  { symbol: "TUNG", name: "Tungsten Cube", aura: 93, description: "Heavy asset. Literally. Do not drop on foot." },
  { symbol: "JET2", name: "Jet2 Holiday", aura: 88, description: "Nothing beats a bullish holiday season. Driven by trips visibly going wrong." },
  { symbol: "LEBR", name: "LeBron Glazing", aura: 92, description: "The greatest of all time, according to its investors. And its investors' investors." },
];

// Keep the catalogue copy current and list any missing stocks.
export function seed(db) {
  const exists = db.prepare('SELECT 1 FROM stocks WHERE symbol = ?');
  const updateDescription = db.prepare('UPDATE stocks SET description = ? WHERE symbol = ? AND description <> ?');
  const insertStock = db.prepare(`
    INSERT INTO stocks (symbol, name, description, starting_price, aura_reserve, share_reserve)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const insertPrice = db.prepare('INSERT INTO price_history (stock_id, price) VALUES (?, ?)');
  return transaction(db, () => {
    let added = 0;
    for (const s of SEED_STOCKS) {
      if (exists.get(s.symbol)) {
        updateDescription.run(s.description, s.symbol, s.description);
        continue;
      }
      const shares = config.initialShareReserve;
      const { lastInsertRowid } = insertStock.run(s.symbol, s.name, s.description, s.aura, s.aura * shares, shares);
      insertPrice.run(Number(lastInsertRowid), s.aura);
      added++;
    }
    return added;
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb();
  console.log(`Seeded ${seed(db)} new stocks`);
}
