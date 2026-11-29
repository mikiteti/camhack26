import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { config } from './config.js';
import { loadUser } from './auth.js';
import { authRoutes } from './routes/auth.js';
import { stockRoutes } from './routes/stocks.js';
import { portfolioRoutes } from './routes/portfolio.js';
import { socialRoutes } from './routes/social.js';
import { gameRoutes } from './routes/game.js';
import { createKymNews } from './kymNews.js';

// `options.moderate` replaces the OpenAI content check (tests use it).
// `options.kymNews` passes options to the Know Your Meme reader (tests stub its fetch).
export function createApp(db, options = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  // Listing a meme carries its icon as a data URL, so that one route takes bigger bodies.
  const smallJson = express.json({ limit: '10kb' });
  const listingJson = express.json({ limit: '5mb' });
  app.use((req, res, next) => (req.method === 'POST' && req.path === '/api/stocks' ? listingJson : smallJson)(req, res, next));
  app.use(cookieParser());
  app.use(loadUser(db));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes(db));
  app.use('/api/stocks', stockRoutes(db, options));
  app.use('/api', portfolioRoutes(db));
  app.use('/api', socialRoutes(db));
  app.use('/api', gameRoutes(db));
  // Meme news from Know Your Meme (see kymNews.js).
  const kymNews = createKymNews(db, options.kymNews);
  app.locals.kymNews = kymNews;
  app.get('/api/news', async (req, res, next) => {
    try {
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
      const kind = ['news', 'editorial', 'meme'].includes(req.query.kind) ? req.query.kind : null;
      res.json(await kymNews.list({ limit, kind }));
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That upload is too big' });
    const status = err.status || 500;
    if (status >= 500 && status !== 503) console.error(err);
    const body = { error: status >= 500 && status !== 503 ? 'Something went wrong' : err.message };
    for (const key of ['field', 'duplicateOf', 'retryAt', 'categories', 'lockedUntil']) if (err[key] !== undefined) body[key] = err[key];
    res.status(status).json(body);
  });

  return app;
}
