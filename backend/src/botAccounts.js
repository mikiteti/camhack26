// Manage the bot accounts the live runner trades with.
//
//   npm run bot-accounts                          # how many bots there are, active and not
//   npm run bot-accounts -- --deactivate-all      # stop every current bot trading live
//   npm run bot-accounts -- --create 2000         # add 2000 new bots with the normal starting aura
//
// Switched-off bots keep their accounts, holdings, history and leaderboard places; they just stop
// trading (any open shorts still expire or get covered by the market as usual). New bots start
// with the same aura as a new player (STARTING_AURA) and nothing else, join now, and get their
// own personalities and short mix from their ids. Restart the live bots afterwards to pick them up.

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { openDb, transaction } from './db.js';
import { makeUsername, rng } from './simulate.js';

export function botCounts(db) {
  return db.prepare('SELECT COUNT(*) AS bots, COALESCE(SUM(bot_active), 0) AS active FROM users WHERE is_bot = 1').get();
}

export function setBotsActive(db, active) {
  return db.prepare('UPDATE users SET bot_active = ? WHERE is_bot = 1 AND bot_active != ?').run(active ? 1 : 0, active ? 1 : 0).changes;
}

export function createBots(db, count, { aura = config.startingAura, seed = Date.now() } = {}) {
  const r = rng(seed);
  const taken = new Set(db.prepare('SELECT username FROM users').all().map((u) => u.username.toLowerCase()));
  const passwordHash = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10); // nobody knows it
  const insert = db.prepare(`
    INSERT INTO users (username, password_hash, aura, starting_aura, is_bot, bot_active, created_at)
    VALUES (?, ?, ?, ?, 1, 1, datetime('now'))`);
  return transaction(db, () => {
    const names = [];
    for (let i = 0; i < count; i++) {
      let name;
      let tries = 0;
      do {
        name = makeUsername(r);
        // the name space is finite: after a while, add a number to keep names unique
        if (++tries > 50) name = `${name.slice(0, 15)}${Math.floor(r.uni(10, 99_999))}`;
      } while (name.length > 20 || name.length < 3 || taken.has(name.toLowerCase()));
      taken.add(name.toLowerCase());
      insert.run(name, passwordHash, aura, aura);
      names.push(name);
    }
    return names;
  });
}

const HELP = `Manage the bots the live runner trades with.

  npm run bot-accounts -- [options]

  --deactivate-all   switch off every bot that exists now (they keep their accounts and holdings)
  --activate-all     switch every bot back on
  --create N         add N new bots, switched on, each with --aura aura
  --aura N           starting aura for new bots (default STARTING_AURA, ${config.startingAura})

Options run in that order, so "--deactivate-all --create 2000" swaps the old crowd for a new one.
Restart the live bots afterwards. Uses DB_PATH like the server.`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opts = { aura: config.startingAura };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--help' || a === '-h') {
      console.log(HELP);
      process.exit(0);
    } else if (a === '--deactivate-all') opts.deactivate = true;
    else if (a === '--activate-all') opts.activate = true;
    else if (a === '--create') opts.create = Number(args[++i]);
    else if (a === '--aura') opts.aura = Number(args[++i]);
    else {
      console.error(`Unknown option ${a}\n\n${HELP}`);
      process.exit(1);
    }
  }
  if (opts.create != null && !(Number.isInteger(opts.create) && opts.create > 0 && opts.create <= 20_000)) {
    console.error('--create takes a whole number from 1 to 20000');
    process.exit(1);
  }
  if (!(opts.aura > 0)) {
    console.error('--aura must be positive');
    process.exit(1);
  }
  const db = openDb();
  if (opts.deactivate) console.log(`Switched off ${setBotsActive(db, false)} bots`);
  if (opts.activate) console.log(`Switched on ${setBotsActive(db, true)} bots`);
  if (opts.create) {
    const names = createBots(db, opts.create, { aura: opts.aura });
    console.log(`Created ${names.length} bots with Â${opts.aura.toLocaleString('en-GB')} each (e.g. ${names.slice(0, 3).join(', ')})`);
  }
  const { bots, active } = botCounts(db);
  console.log(`${bots} bots, ${active} active. Restart the live bots to pick up changes.`);
}
