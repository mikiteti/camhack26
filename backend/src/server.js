import { config } from './config.js';
import { openDb } from './db.js';
import { seed } from './seed.js';
import { createApp } from './app.js';
import { leaderboardStats } from './leaderboard.js';
import { priceIndex } from './prices.js';
import { startShortMaintenance } from './shorts.js';
import { startCaptchaCleanup } from './captcha.js';

const db = openDb();
const added = seed(db);
if (added) console.log(`Listed ${added} new meme stocks`);
const stopShortMaintenance = startShortMaintenance(db);
const stopCaptchaCleanup = startCaptchaCleanup(db);

// Clear out expired sessions every hour.
setInterval(() => db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString()), 60 * 60 * 1000).unref();

const server = createApp(db).listen(config.port, () => {
  console.log(`Meme exchange backend listening on http://localhost:${config.port}`);
  // Build the leaderboard and price caches now, so the first visitor doesn't wait for them.
  const t = performance.now();
  leaderboardStats(db);
  priceIndex(db);
  console.log(`Caches warmed in ${Math.round(performance.now() - t)} ms`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopShortMaintenance();
    stopCaptchaCleanup();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
