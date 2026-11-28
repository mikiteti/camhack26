import { config } from './config.js';
import { openDb, transaction } from './db.js';

// `aura` is each stock's aura rating from 1 (no aura) to 100 (maximum aura).
// It is also the stock's starting price, in aura points per share.
export const SEED_STOCKS = [
  { symbol: 'WIFI', name: 'Wifi Reliability', aura: 35, description: "The signal is full until you need to share your screen." },
  { symbol: 'SHRK', name: 'Shark Panic Index', aura: 60, description: "Someone hums two notes from Jaws and nobody wants to go in first." },
  { symbol: 'SGMA', name: 'Sigma Male Meme Popularity', aura: 72, description: "The sigma meme turns a 5 a.m. alarm and a stone-faced stare into a whole personality." },
  { symbol: 'RIZZ', name: 'Rizz Futures', aura: 85, description: "The compliment that sounds effortless usually works better than the one you rehearsed." },
  { symbol: 'OHIO', name: 'Only In Ohio Index', aura: 18, description: "Online, Ohio is where a normal-looking video goes as soon as something inexplicable happens." },
  { symbol: 'NPC', name: 'NPC Energy', aura: 3, description: "You can predict the next line before the livestream chat sends another gift." },
  { symbol: 'GRSS', name: 'Touch Grass ETF', aura: 90, description: "A reminder to put the phone down and find out whether it’s nice outside." },
  { symbol: 'CTDG', name: 'Cat vs Dog Discourse', aura: 55, description: "Ask which pet is easier and someone will explain why their cat is practically a dog." },
  { symbol: "ZZZ", name: "Student Sleep Index", aura: 8, description: "The first person to nod off in a 9 a.m. lecture always insists they were listening." },
  { symbol: "DDLN", name: "Deadline Pressure", aura: 12, description: "At 23:58, the upload bar becomes the most interesting thing on your screen." },
  { symbol: "WASH", name: "Available Washing Machines", aura: 6, description: "The only free machine has an out-of-order sign, and the finished load has nobody’s name on it." },
  { symbol: "LATER", name: "Procrastination Index", aura: 15, description: "You opened the assignment, picked a playlist and decided the desk needed a clean." },
  { symbol: "EGO", name: "Collective Ego", aura: 40, description: "Everyone at the table is pretty sure they carried the group project." },
  { symbol: "CHRSM", name: "Global Charisma Index", aura: 95, description: "Some people can walk into a room of strangers and leave with dinner plans." },
  { symbol: "CRNG", name: "Collective Cringe", aura: 2, description: "There’s a reason you check who can see your old Facebook photos." },
  { symbol: "DLSN", name: "Delusion Index", aura: 25, description: "By the time the gym shoes arrive, the six-day training plan already feels a bit ambitious." },
  { symbol: "UMM", name: "Awkward Silence Index", aura: 4, description: "The lift takes considerably longer when you’ve just said goodbye to someone inside it." },
  { symbol: "OVRTH", name: "Overthinking Index", aura: 10, description: "One full stop in a text can keep you busy for the rest of the evening." },
  { symbol: "BSCT", name: "Biscuit Reserves", aura: 50, description: "A digestive only needs a second in the tea, which everyone learns the hard way." },
  { symbol: "VOLT", name: "Energy Drink Demand", aura: 30, description: "The second can usually gets opened when the library starts to empty." },
  { symbol: "PNPL", name: "Pineapple on Pizza Sentiment", aura: 33, description: "Someone will ask for half Hawaiian, and suddenly the whole table has an opinion." },
  { symbol: "MEME", name: "Global Meme Index", aura: 69, description: "A listing for meme culture itself, from the first post to the remix that outlives it." },
  { symbol: "SKBDI", name: "Skibidi Toilet Popularity", aura: 14, description: "The series starts with a singing head in a toilet and builds a whole world around it." },
  { symbol: "BRAIN", name: "Brainrot Index", aura: 7, description: "After enough scrolling, you start hearing the same sound from three unrelated clips in your head." },
  { symbol: "VIRAL", name: "TikTok Virality", aura: 48, description: "A TikTok sound can go from one video to every other clip on your feed by lunchtime." },
  { symbol: "LORE", name: "Internet Lore Complexity", aura: 66, description: "To explain that screenshot, you have to start with a deleted post from six years ago." },
  { symbol: "CNCL", name: "Cancellation Risk", aura: 5, description: "The old post resurfaced because somebody still had the screenshot." },
  { symbol: "HYPE", name: "AI Hype Index", aura: 42, description: "You can watch a room perk up when a demo introduces the same chatbot as an agent." },
  { symbol: "CAPY", name: "Capybara Popularity", aura: 97, description: "A capybara can sit in a hot bath with fruit on its head and make the rest of us look stressed." },
  { symbol: "HONK", name: "Goose Aggression Index", aura: 88, description: "The goose in Untitled Goose Game can clear the garden and still come back for the rake." },
  { symbol: "MEOW", name: "Cat Internet Dominance", aura: 92, description: "From ceiling cat to videos of cats knocking glasses off tables, the internet keeps giving cats an audience." },
  { symbol: "ORNG", name: "Orange Cat Intelligence", aura: 67, description: "The orange-cat brain cell must be with another cat today, because this one is trying to walk through glass." },
  { symbol: "TRASH", name: "Raccoon Crime Index", aura: 74, description: "The lid is clipped shut because the raccoons figured out how to open it last night." },
  { symbol: "CAWW", name: "Crow Intelligence Index", aura: 83, description: "A crow can remember who bothered it, so that bird on the fence might know exactly who you are." },
  { symbol: "WHEEL", name: "Hamster Wheel Activity", aura: 20, description: "The hamster starts its run just as everyone else tries to sleep." },
  { symbol: "QUEUE", name: "Queue Length Index", aura: 9, description: "The queue next to yours looks faster until you join it." },
  { symbol: "DRIZL", name: "Rain Misery Index", aura: 11, description: "It barely looks like rain, but by the time you get home your sleeves are soaked." },
  { symbol: "MNDAY", name: "Monday Hatred", aura: 1, description: "Sunday evening gets a little shorter when you remember there’s a Monday morning meeting." },
  { symbol: "1PCT", name: "Phone Battery Anxiety", aura: 3, description: "At one percent, a stranger with the right charger becomes the person you most want to meet." },
  { symbol: "JAM", name: "Traffic Misery", aura: 7, description: "You’ve been looking at the same bumper sticker long enough to remember the phone number." },
  { symbol: "RESET", name: "Password Forgotten Index", aura: 6, description: "The reset page says your new password can’t be the one you were sure you’d forgotten." },
  { symbol: "PRNTR", name: "Printer Reliability", aura: 2, description: "Every printer seems to need a cyan cartridge before it can print a black-and-white boarding pass." },
  { symbol: "SOCK", name: "Missing Sock Index", aura: 13, description: "You put a pair into the wash and somehow end up with one sock and a receipt." },
  { symbol: "CHAOS", name: "Global Disorder Index", aura: 58, description: "The moment somebody finds the whiteboard marker, the projector stops working." },
  { symbol: "QBIT", name: "Quantum Weirdness", aura: 80, description: "The quantum joke works right up until someone asks what counts as looking." },
  { symbol: "LAG", name: "Internet Latency", aura: 5, description: "You hear everyone laugh on the call, then a second later you hear the joke." },
  { symbol: "RAM", name: "Global RAM Shortage", aura: 38, description: "The tab you’re trying to close is the one showing how much memory the browser is using." },
  { symbol: "GPU", name: "GPU Demand", aura: 78, description: "Gamers, researchers and anyone training a model have all ended up shopping for the same chips." },
  { symbol: "UFO", name: "Alien Disclosure Probability", aura: 77, description: "Every blurry light gets a second viewing from someone hoping this will finally be the convincing one." },
  { symbol: "VLLN", name: "Villain Popularity", aura: 86, description: "The villain got the best song, so the audience was always going to leave humming it." },
  { symbol: "RETRO", name: "Nostalgia Index", aura: 61, description: "The sound of a game console starting up can take you straight back to the living room you played it in." },
  { symbol: "YAWN", name: "Global Boredom", aura: 4, description: "You’ve refreshed the same three apps and are considering checking the weather again." },
  { symbol: "VIBE", name: "Vibe Index", aura: 99, description: "This is the feeling when the right song comes on and everyone stays a little longer." },
  { symbol: "LOO", name: "Toilet Availability", aura: 16, description: "The nearest loo is usually the one with a handwritten sign sending you upstairs." },
  { symbol: "DOOM", name: "Apocalypse Probability", aura: 45, description: "Someone in the group chat has read just enough of the headline to start talking about tinned food." },
  { symbol: "SNOOZ", name: "Snooze Button Frequency", aura: 19, description: "You can fit an impressive number of five-minute naps between the first alarm and being late." },
  { symbol: "PANIC", name: "Exam Panic Index", aura: 9, description: "By the time the practice paper comes out, the highlighters have done all they can." },
  { symbol: "BROKE", name: "Student Financial Misery", aura: 10, description: "The week before the next student loan payment is when you find out how many dinners a bag of pasta can make." },
  { symbol: "GRVTY", name: "Gravity Confidence Index", aura: 70, description: "You can test this one by knocking your pen off the desk again." },
  { symbol: "WHY", name: "Existential Crisis Index", aura: 23, description: "At some point after midnight, a quick look at the ceiling becomes a review of every decision you’ve made." },
  { symbol: "OFFSH", name: "Tax Avoidance Sentiment", aura: 28, description: "Someone has moved their address to a palm-lined island and still takes every meeting from London." },
  { symbol: "BUBL", name: "Market Bubble Index", aura: 50, description: "Once the person who sold it to you starts asking how to buy it back, it might be a bubble." },
  { symbol: "PDOOM", name: "AI Doom Anxiety", aura: 31, description: "A chatbot guesses something correctly and suddenly everyone has an opinion about whether it should have an off switch." },
  { symbol: "67", name: "67", aura: 67, description: "The “six seven” chant and its up-and-down hand gesture have turned an ordinary score into a classroom interruption." },
  { symbol: "MARLN", name: "Marlon", aura: 89, description: "Marlon’s livestream reactions are often funnier once someone has clipped away everything except his face." },
  { symbol: "TOWN", name: "In This Town", aura: 83, description: "The “In This Town” Roblox edits give everyday grudges the drama of a whole town turning against you." },
  { symbol: "JUP11", name: "Jupiter Incident 2011", aura: 71, description: "The 2011 Jupiter Incident is a made-up space disaster told like a mission report you weren’t supposed to see." },
  { symbol: "NOV26", name: "Remember November 2026", aura: 82, description: "“Remember November 2026” asks you to get nostalgic while the month is still on the calendar." },
  { symbol: "PBEAR", name: "Polar Bear", aura: 75, description: "A polar bear staring into the distance is a good stand-in for anyone who’s just remembered they left the window open." },
  { symbol: "OALGO", name: "O Algo", aura: 63, description: "“O algo” means “or something” in Spanish, which is handy when you’ve offered a suggestion without really making a decision." },
  { symbol: "CLAP", name: "Black Cat Clapping", aura: 84, description: "Send the clapping black cat when your friend finally does the thing they’ve been talking about all week." },
  { symbol: "STATE", name: "State Property", aura: 58, description: "“State property” is a surprisingly formal way to call dibs on something in a group chat." },
  { symbol: "LOCK", name: "Lock Em Up", aura: 70, description: "“Lock ’em up” tends to show up in the replies when someone posts an especially indefensible food order." },
  { symbol: "HI", name: "Scientists Reveal the Hi", aura: 62, description: "The joke presents an ordinary hello with the gravity of a discovery that took years in a lab." },
  { symbol: "MAD", name: "I Got So Mad", aura: 44, description: "“I got so mad” makes a good caption for the exact moment a small annoyance takes over your afternoon." },
  { symbol: "SAY", name: "Things to Say", aura: 56, description: "“Things to say” reads like a note you made before a difficult phone call and then forgot to open." },
  { symbol: "GAVIN", name: "Gavin Dorman", aura: 73, description: "A smiling ten-year-old from a satirical Onion article became the subject of improbably solemn TikTok edits." },
  { symbol: "JPHIL", name: "Jean Phil", aura: 76, description: "Jean Phil shadowboxes in a houndstooth suit, with a blond bob that stays perfectly in place." },
  { symbol: "CHILE", name: "Chile", aura: 65, description: "“Chile” can do the work of a long reply when the screenshot speaks for itself." },
  { symbol: "BIDDY", name: "Biddy Blas Scrib Doon", aura: 68, description: "The pod racer Biddy Blas yells “scrib doon” in Star Wars: Galactic Racer, and players started saying it back." },
  { symbol: "BRAH", name: "What's Up Brah", aura: 78, description: "“What’s up brah” lands somewhere between a warm hello and a request to explain yourself." },
  { symbol: "BUGGN", name: "Baby You Buggin", aura: 59, description: "“Baby, you buggin’” comes in handy when a friend’s explanation is getting harder to follow with every detail." },
  { symbol: "RUMP", name: "Rumpelstiltskin Tip Toeing in My Jordans", aura: 85, description: "The image of Rumpelstiltskin trying to sneak around in Jordans is enough to make the line stick." },
  { symbol: "IQMAX", name: "IQmaxx", aura: 53, description: "The joke takes the internet’s habit of adding “maxxing” to everything and applies it to being clever." },
  { symbol: "LOSER", name: "Losercore", aura: 21, description: "Losercore is for the nights when staying home and doing very little feels like the best plan you’ve had all week." },
  { symbol: "STARK", name: "Tony Stark Head Turn", aura: 87, description: "Tony Stark’s head turn is the reaction you send when one stray remark makes you pay attention again." },
  { symbol: "ANAK", name: "Male Rage Anakin", aura: 64, description: "Anakin’s glare does the talking for anyone who said they were fine a minute ago." },
  { symbol: "MALF", name: "Malfoid", aura: 40, description: "Malfoid fan art reimagines Draco Malfoy as a girl and keeps the familiar Slytherin smirk." },
  { symbol: "KCAT", name: "Karate Cat", aura: 88, description: "The karate cat makes an ordinary swipe look like a move it’s been practising for weeks." },
  { symbol: "MOG", name: "We Felt the Mog Across the Gym", aura: 90, description: "“We felt the mog across the gym” takes a sideways glance in the weights room and tells it like a shared experience." },
  { symbol: "FULL", name: "He Wanna Pay Full Price", aura: 55, description: "“He wanna pay full price” is what you say about the one person who walks past the discount sign." },
  { symbol: "JUMP", name: "Jump Rope Toy Soldiers", aura: 69, description: "The little soldiers jump rope with the concentration you’d expect from a parade drill." },
  { symbol: "CPK", name: "Cabbage Patch Kid", aura: 57, description: "The rounded faces and yarn hair make Cabbage Patch Kids recognisable even in a blurry reaction image." },
  { symbol: "FISH", name: "Rare Fish", aura: 95, description: "“Rare fish” is a useful caption for a creature that looks as if the person who found it is about to name it." },
  { symbol: "CLAV", name: "Clavicular", aura: 79, description: "Clavicular’s clips helped make looksmaxxing jargon about jawlines and facial angles recognisable outside its usual corner of the internet." },
  { symbol: "FRAME", name: "Framemogged", aura: 52, description: "Getting framemogged is looksmaxxing slang for looking smaller next to someone with a broader build." },
  { symbol: "COOK", name: "Cookie King", aura: 86, description: "Cookie King sounds like a title somebody gave themselves after baking one very good batch." },
  { symbol: "SMARL", name: "Silver Surfer Marlon", aura: 91, description: "Putting Marlon in the Silver Surfer role gives a streamer clip the drama of a comic-book entrance." },
  { symbol: "LACY", name: "Lacy", aura: 72, description: "Lacy’s livestream reactions often travel as clips, so the face can get to your feed before the setup does." },
  { symbol: "SEATR", name: "Silver Eater", aura: 61, description: "“Silver Eater” sounds as if someone read “silver surfer” and decided to take the name in a different direction." },
  { symbol: "MFOOL", name: "Marlon Fooled the Internet", aura: 81, description: "The point of “Marlon Fooled the Internet” is the reveal, so it works best when the caption gives you just enough to believe it." },
  { symbol: "NE30", name: "Nick Eh 30", aura: 77, description: "Nick Eh 30 is the Fortnite streamer whose “never back down, never what?” pep talk became a call-and-response." },
  { symbol: "STIRN", name: "Max Stirner", aura: 66, description: "Max Stirner quotes tend to appear online when somebody would like the group to reconsider who gets to own what." },
  { symbol: "DECAY", name: "Decayed Brigade", aura: 48, description: "“Decayed Brigade” sounds like a unit that showed up long after the battle was over." },
  { symbol: "JACK", name: "Jackery Jingleson", aura: 60, description: "Jackery Jingleson is the jump-roping soldier whose little routine inspired an unlikely amount of fan art." },
  { symbol: "TLOAF", name: "Tiger Loaf", aura: 83, description: "The mottled crust on a tiger loaf looks like someone painted it, even though it cracks that way in the oven." },
  { symbol: "YLEAN", name: "Yung Lean Storm", aura: 74, description: "A Yung Lean storm edit matches the weather outside with the washed-out mood of a sadboys track." },
  { symbol: "GMORT", name: "Gucci Morty", aura: 76, description: "Gucci Morty takes a character who usually looks worried and gives him an outfit he has no reason to be worried in." },
  { symbol: "JPOL", name: "John Politics", aura: 63, description: "“John Politics” is the sort of name you give the friend who can turn a question about breakfast into a debate." },
  { symbol: "NIUL", name: "Niu Lai", aura: 67, description: "Niu Lai is the animated film about a red cow whose stiff movements and odd expressions made it an online favourite." },
  { symbol: "ONCE", name: "Just This Once", aura: 70, description: "“Just this once” becomes a running joke the third time someone asks for the exact same favour." },
  { symbol: "RLOG", name: "Robert Loggia", aura: 58, description: "Robert Loggia spelled out his entire name in a Family Guy gag, including “space,” which made the introduction hard to forget." },
  { symbol: "DIP", name: "Three Layer Dip Stack", aura: 82, description: "With three layers to choose from, someone still goes straight through the middle and leaves a chip behind." },
  { symbol: "MISER", name: "Misery Girl", aura: 43, description: "Misery Girl gives you a face to send when you would rather leave your complaint unstated." },
  { symbol: "MBAP", name: "Mbappé Special", aura: 88, description: "The Mbappé Special is a football reference, so save it for a breakaway that’s over before the defenders can turn." },
  { symbol: "NOTH", name: "For Example Nothing", aura: 50, description: "“For example, nothing” is what a sentence sounds like when its speaker realises too late they don’t have an example." },
  { symbol: "KWEB", name: "Kwebbelkop Laugh", aura: 47, description: "The Kwebbelkop laugh can carry a reaction clip all by itself, especially when someone drops the sound over a quiet moment." },
  { symbol: "ACCUR", name: "Accuracy Reenactments", aura: 65, description: "Accuracy Reenactments are funny because the person doing the demonstration commits to every little detail." },
  { symbol: "EHH", name: "Funky Ehh", aura: 73, description: "A kid singing over a Fortnite game gets as far as “we’ll drive a funky ehh,” which is the bit everyone wants to repeat." },
  { symbol: "ADRI", name: "Adrian", aura: 75, description: "An emphatic “Adrian!” can do more for a reply than typing out what Adrian did." },
  { symbol: "CODER", name: "Code Rot", aura: 36, description: "Code rot is what happens when the one-line fix you put off starts depending on three other one-line fixes." },
  { symbol: "AGAR", name: "Agartha", aura: 84, description: "Agartha is the supposed civilisation inside the Earth that the memes keep drawing fresh routes to." },
  { symbol: "EVAN", name: "Evan Burger", aura: 69, description: "“Evan Burger” is a remarkably memorable name for something that sounds like it could be on the lunch menu." },
  { symbol: "ANDY", name: "Andy Closing Laptop", aura: 78, description: "Andy closing his laptop is a neat way to say you’ve seen enough without writing a reply." },
  { symbol: "GGEZ", name: "GG EZ", aura: 61, description: "“GG EZ” means “good game, easy,” which is a bold thing to type after winning in overtime." },
  { symbol: "FRUIT", name: "Fruit Love Island", aura: 80, description: "Fruit Love Island gives fruit the recouplings and dramatic conversations of a dating show." },
  { symbol: "MUST", name: "Mustard", aura: 72, description: "Kendrick Lamar yelling “Mustard” on “tv off” gave people something to shout at roughly twice their usual volume." },
  { symbol: "NAN", name: "Not Me Nan", aura: 64, description: "“Not me nan” is a useful reply when someone has dragged your gran into a conversation she had nothing to do with." },
  { symbol: "HUZZ", name: "Huzz", aura: 71, description: "“Huzz” is slang for women that shows up in jokes about trying too hard to impress someone." },
  { symbol: "LARP", name: "Larptubers", aura: 55, description: "“Larptubers” is a jab at creators whose on-camera personas start to look like live-action role-play." },
  { symbol: "TRALA", name: "Tra La La SpongeBob", aura: 86, description: "The singsong SpongeBob clip makes a fine reply when everyone else is taking the thread a bit too seriously." },
  { symbol: "RWOJ", name: "Recruiter Wojak", aura: 35, description: "Recruiter Wojak is the face of the job listing that asks for three years of experience and calls itself entry level." },
  { symbol: "LANT", name: "Thoughts on Lanterns", aura: 59, description: "“Thoughts on lanterns?” is an oddly good opener for finding out who has strong opinions about camping gear." },
  { symbol: "NEWCH", name: "My New Character", aura: 79, description: "“My new character” turns a strange voice or walk into a formal introduction." },
  { symbol: "DIH", name: "Dih", aura: 54, description: "“Dih” is an intentionally altered spelling of “dick” that people use in captions and replies." },
  { symbol: "THEO", name: "Coal Mining Theo Von", aura: 77, description: "The coal-mining Theo Von bit sounds like one of his hometown stories just as it begins to take a very specific turn." },
  { symbol: "SKEL", name: "Skeleton Banging on Shield", aura: 81, description: "The skeleton bangs on its shield like making more noise might solve whatever problem it’s having." },
  { symbol: "PERF", name: "Performative Male", aura: 41, description: "A canvas tote, an iced matcha and a paperback are the usual props in the performative male meme." },
  { symbol: "TUNG", name: "Tungsten Cube", aura: 93, description: "A tungsten cube looks easy to pick up until you discover how much can weigh that little." },
  { symbol: "JET2", name: "Jet2 Holiday", aura: 88, description: "The upbeat Jet2 holiday advert plays over videos where the trip is visibly going wrong." },
  { symbol: "LEBR", name: "LeBron Glazing", aura: 92, description: "LeBron glazing is praise so lavish that the praise itself becomes the joke." },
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
