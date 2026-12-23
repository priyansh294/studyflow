import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { PROJECT_ROOT, config } from './config.js';
import { createRequireAuth } from './middleware/auth.js';
import { errorHandler } from './middleware/validate.js';
import { createAuthRouter } from './routes/auth.js';
import { createRoutinesRouter } from './routes/routines.js';
import { createPlansRouter } from './routes/plans.js';
import { createProgressRouter } from './routes/progress.js';
import { createAnalyticsRouter } from './routes/analytics.js';
import { createExportRouter } from './routes/export.js';
import { createFocusRouter } from './routes/focus.js';
import { createFriendsRouter } from './routes/friends.js';

export function createApp(db, { disableRateLimit = false } = {}) {
  const app = express();
  const requireAuth = createRequireAuth(db);

  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(
    cors({
      origin: config.isProd ? config.clientUrl : true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', createAuthRouter(db, requireAuth, { disableRateLimit }));
  app.use('/api/routines', createRoutinesRouter(db, requireAuth));
  app.use('/api/plans', createPlansRouter(db, requireAuth));
  app.use('/api/progress', createProgressRouter(db, requireAuth));
  app.use('/api/analytics', createAnalyticsRouter(db, requireAuth));
  app.use('/api/export', createExportRouter(db, requireAuth));
  app.use('/api/focus', createFocusRouter(db, requireAuth));
  app.use('/api/friends', createFriendsRouter(db, requireAuth));

  // Unknown API routes return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Serve built React frontend in production if present
  const clientDist = path.join(PROJECT_ROOT, 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
