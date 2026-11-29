import { config } from './config.js';
import { openDb, transaction } from './db.js';
import { normalizeName } from './listing.js';

// `aura` is each stock's aura rating from 1 (no aura) to 100 (maximum aura).
// It is also the stock's starting price, in aura points per share.
export const SEED_STOCKS = [
  { symbol: 'SGMA', name: 'Sigma Male Meme Popularity', aura: 72, description: "Moves on 5 a.m. alarms, cold showers and motivational voiceovers over sad piano." },
  { symbol: 'RIZZ', name: 'Rizz Futures', aura: 85, description: "Priced on unspoken rizz. Spoken rizz is traded separately at a steep discount." },
  { symbol: 'OHIO', name: 'Only In Ohio Index', aura: 18, description: "Exposure to unexplained regional phenomena, mostly in Ohio." },
  { symbol: 'NPC', name: 'NPC Energy', aura: 3, description: "Low volatility. Management has the same three lines of dialogue on rotation." },
  { symbol: 'GRSS', name: 'Touch Grass ETF', aura: 90, description: "Inversely correlated with screen time. Underperforms during the rainy season." },
  { symbol: "SKBDI", name: "Skibidi Toilet Popularity", aura: 14, description: "Exposure to toilet-based cinematic universes. Nobody over 25 can explain the fundamentals." },
  { symbol: "BRAIN", name: "Brainrot Index", aura: 7, description: "Tracks internet culture. Up every time you scroll for 'just five more minutes'." },
  { symbol: "CAPY", name: "Capybara Popularity", aura: 97, description: "The calmest asset on the market. Unbothered by geopolitics, predators or hot springs." },
  { symbol: "HONK", name: "Goose Aggression Index", aura: 88, description: "Highly exposed to unexpected geopolitical events for geese. Peace was never an option." },
  { symbol: "ORNG", name: "Orange Cat Intelligence", aura: 67, description: "One brain cell, shared across the species on a rota. Today is not its turn." },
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
  { symbol: "FULL", name: "He Wanna Pay Full Price", aura: 55, description: "In SNL’s Bubu Mobile sketch, Druski and Marcello Hernández break into a chant when a customer turns down the payment plan." },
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
  { symbol: "TLOAF", name: "Tiger Loaf", aura: 83, description: "The viral image of a tiger with its paws tucked underneath it like a house cat." },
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
  { symbol: "THEO", name: "Smoove Off", aura: 77, description: "2Sturdy’s AI country-blues chorus found a second life in a coal-mining remix fronted by an AI Theo Von.", aliases: ["Coal Mining Theo Von", "Smooth Off", "Smoove Off AI Song"] },
  { symbol: "SKEL", name: "Skeleton Banging on Shield", aura: 81, description: "The market has issued a very noisy warning. Mostly shield-based." },
  { symbol: "PERF", name: "Performative Male", aura: 41, description: "Priced on tote bags, iced matcha and paperbacks held cover-out." },
  { symbol: "TUNG", name: "Tungsten Cube", aura: 93, description: "Heavy asset. Literally. Do not drop on foot." },
  { symbol: "JET2", name: "Jet2 Holiday", aura: 88, description: "Nothing beats a bullish holiday season. Driven by trips visibly going wrong." },
  { symbol: "LEBR", name: "LeBron Glazing", aura: 92, description: "The greatest of all time, according to its investors. And its investors' investors." },
  { symbol: "PORD", name: "Pord", aura: 71, description: "Hot and cold had the thermometer to themselves until a green line showed up. It points to pord.", aliases: ["Pord (The Third Temperature)", "The Third Temperature"] },
  { symbol: "YAMS", name: "Frutiger Aero Yams", aura: 79, description: "The shiny Windows Vista look meets a yam. Whatever you do, don't look to your right.", aliases: ["Frutiger Aero Yams to Your Right"] },
  { symbol: "INNOC", name: "Innocent Me", aura: 76, description: "A tuxedo cat takes little swats from school, assignments and teachers. The cat would like the record to show its innocence.", aliases: ["Poor Cat (Innocent Me)", "Poor Cat"] },
  { symbol: "MKII", name: "Megachile Kii", aura: 64, description: "A leafcutter bee laughs in a mock search result. Megachile sounds like ‘chile’, and ‘kii’ is the giggle.", aliases: ["Megachile Kii Asf", "Laughing Leafcutter Bee"] },
  { symbol: "STUD", name: "I'm a Student", aura: 57, description: "In the school-uniform meme, STUDENT stands for Sleepy, Tired, Utterly Drained, Exhausted, No rest and Too many activities.", aliases: ["Yes, I'm a Student", "Yes I'm a Student Meme"] },
  { symbol: "PFP", name: "Your PFP Is You in Your Next Life", aura: 68, description: "One post casts your profile picture as your next life. People with cat avatars took the news especially well.", aliases: ["Next Life as Your Profile Picture", "Your Profile Picture Is You in Your Next Life"] },
  { symbol: "BHRT", name: "Bicep Heart", aura: 73, description: "Flex one arm and curve your other hand around it. The gym selfie is a love letter now.", aliases: ["Bicep Heart Trend", "Biceps Heart", "Bicep Heart Challenge"] },
  { symbol: "MS364", name: "Microsoft 364", aura: 66, description: "Outlook and Teams went down, so the internet took a day off the logo and called it Microsoft 364.", aliases: ["Microsoft 363", "Microsoft 365 Outage Meme"] },
  { symbol: "FCAFE", name: "First Time in a Fancy Cafe", aura: 82, description: "In Lee Houston’s café clip, the little table looks exactly like a stool until someone sets a coffee on the one beside it.", aliases: ["Your First Time in a Fancy Cafe", "POV: Your First Time in a Fancy Cafe", "Fancy Cafe"] },
  { symbol: "TDAD", name: "The Dad???", aura: 77, description: "First you see a joey wobbling beside its mum. Then the camera finds a kangaroo with the shoulders of a bouncer.", aliases: ["Kangaroo Dad Jacked", "Jacked Kangaroo Dad", "Buff Kangaroo Dad"] },
  { symbol: "WCHEW", name: "W Chews / L Nibbles", aura: 72, description: "AI food-review clips give Mini Producer two verdicts. A good bite earns W Chews. A bad one gets L Nibbles.", aliases: ["W Chews", "L Nibbles", "W Chews and L Nibbles"] },
  { symbol: "MINIP", name: "Mini Producer", aura: 74, description: "Jay Thomas Manuel’s laugh from Jay & Pamela became the reaction for hearing the mac and cheese is ready.", aliases: ["Jay Thomas Manuel", "Mini Producer Jay Thomas Manuel"] },
  { symbol: "DOJA", name: "Talk to Me Doja", aura: 75, description: "Urara Shiraishi cups her cheeks and sways. A sped-up Doja Cat track turns the anime clip into a dance tutorial.", aliases: ["Speak to Me Doja", "Communicate With Me Doja"] },
  { symbol: "RPATT", name: "Robert Pattinson Taking Jobs", aura: 78, description: "After the Bond casting news, fake announcements put Robert Pattinson in every role. Your interview slot is looking dicey.", aliases: ["Robert Pattinson Takes Every Job", "Robert Pattinson Casting Announcement Parodies", "Robert Pattinson Takes All Jobs"] },
  { symbol: "PTOK", name: "Pirate Shop Token", aura: 87, description: "Fortnite hid a token that could unlock the shop. One more chest, said everyone, several hundred chests ago.", aliases: ["Fortnite Pirate Shop Token", "Pirate Coin", "Pirate Token"] },
  { symbol: "BIBRT", name: "Liberty Biberty", aura: 69, description: "An insurance ad flub became a fuzzy yellow mascot with a tiny Statue of Liberty crown. Boston held a protest.", aliases: ["Liberty Mutual Biberty", "Biberty"] },
  { symbol: "TEETH", name: "I Wish for Straight Teeth", aura: 67, description: "A toy wand, a wish for straight teeth, then the realisation they were already straight. Cue the black-and-white scream.", aliases: ["Wait I Already Have Straight Teeth", "I Wish for Straight Teeth Willow"] },
  { symbol: "LINK", name: "Link Looking Over the Table", aura: 81, description: "Young Link is just tall enough for two eyes and a hat to clear the counter. Use when words would be too much.", aliases: ["Young Link Looking Over a Table", "Link Looking Over a Table", "Link Looking Over Counter", "Link Peeking Over the Counter"] },
  { symbol: "FINEM", name: "Embassy of Finland", aura: 70, description: "Finland's embassy in Canberra shut for one planning day. The internet mourned as though it had closed forever.", aliases: ["Finnish Embassy Canberra", "Embassy of Finland in Canberra", "Embassy of Finland In Canberra Closed On November 10th"] },
];

// Keep the catalogue copy current and list any missing stocks.
export function seed(db) {
  const existingStocks = db.prepare('SELECT symbol, name, creator_id FROM stocks');
  const updateDescription = db.prepare('UPDATE stocks SET description = ? WHERE symbol = ? AND description <> ?');
  const updateName = db.prepare('UPDATE stocks SET name = ? WHERE symbol = ? AND name <> ?');
  const insertStock = db.prepare(`
    INSERT INTO stocks (symbol, name, description, starting_price, aura_reserve, share_reserve)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const insertPrice = db.prepare('INSERT INTO price_history (stock_id, price) VALUES (?, ?)');
  return transaction(db, () => {
    let added = 0;
    const stocks = existingStocks.all();
    const bySymbol = new Map(stocks.map((s) => [s.symbol.toUpperCase(), s]));
    const names = new Set(stocks.map((s) => normalizeName(s.name)));
    for (const s of SEED_STOCKS) {
      const existing = bySymbol.get(s.symbol);
      const aliases = s.aliases && new Set([s.name, ...s.aliases].map(normalizeName));
      if (existing) {
        const existingName = normalizeName(existing.name);
        if (aliases && (existing.creator_id != null || !aliases.has(existingName))) continue;
        if (s.symbol === 'THEO' && ![...aliases].some((name) => name !== existingName && names.has(name))) {
          updateName.run(s.name, s.symbol, s.name);
          names.add(normalizeName(s.name));
        }
        updateDescription.run(s.description, s.symbol, s.description);
        continue;
      }
      if (aliases && [...aliases].some((name) => names.has(name))) continue;
      const shares = config.initialShareReserve;
      const { lastInsertRowid } = insertStock.run(s.symbol, s.name, s.description, s.aura, s.aura * shares, shares);
      insertPrice.run(Number(lastInsertRowid), s.aura);
      names.add(normalizeName(s.name));
      added++;
    }
    return added;
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb();
  console.log(`Seeded ${seed(db)} new stocks`);
}
