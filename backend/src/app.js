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

export function createApp(db) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());
  app.use(loadUser(db));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes(db));
  app.use('/api/stocks', stockRoutes(db));
  app.use('/api', portfolioRoutes(db));
  app.use('/api', socialRoutes(db));
  app.use('/api', gameRoutes(db));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  return app;
}
