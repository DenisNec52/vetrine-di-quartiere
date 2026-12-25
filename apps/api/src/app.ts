import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './env.js';
import { dbReady } from './db/mongo.js';
import { requireAuth, requireRole } from './middleware/auth.js';
import { jail } from './middleware/jail.js';
import { adminLimiter, originCheck, publicLimiter, rejectCompressedBody, rejectMongoOperators } from './middleware/security.js';
import { errorHandler } from './middleware/error.js';
import { notFound } from './lib/http.js';
import authRouter from './routes/auth.js';
import publicRouter from './routes/public.js';
import adminStoresRouter from './routes/admin/stores.js';
import adminUsersRouter from './routes/admin/users.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY); // dietro Render (+ proxy Vercel)

  app.use(helmet());
  // IP bloccati per comportamento da attacco: fuori subito, prima di leggere il body.
  app.use('/api', jail.middleware);
  app.use(cors({ origin: env.ALLOWED_ORIGINS, credentials: true }));
  app.use(rejectCompressedBody);
  // inflate: false = nessuna decompressione (difesa doppia contro le zip bomb).
  app.use(express.json({ limit: '100kb', inflate: false }));
  app.use(cookieParser());
  app.use('/api', originCheck, rejectMongoOperators);

  // Health check per Render: 200 solo se anche MongoDB è raggiungibile.
  app.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!dbReady()) return res.status(503).json({ ok: false });
    res.json({ ok: true });
  });

  const v1 = express.Router();
  v1.use('/auth', authRouter);
  v1.use('/public', publicLimiter, publicRouter);
  v1.use('/admin', adminLimiter, requireAuth, requireRole('admin', 'shop_owner'));
  v1.use('/admin/stores', adminStoresRouter);
  v1.use('/admin/users', adminUsersRouter);
  app.use('/api/v1', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, v1);

  app.use('/api', (_req, res) => { notFound(res); });
  app.use(errorHandler);
  return app;
}
