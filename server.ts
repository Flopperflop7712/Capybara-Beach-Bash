import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { attachRaceServer, isOriginAllowed } from './server/raceServer.ts';
import {
  claimAchievement,
  claimDailyChallenge,
  equipLoadout,
  flushDatabase,
  getLeaderboards,
  getOrCreateProfile,
  getProfile,
  loadDatabase,
  purchaseItem,
  recordRaceCompletion,
  updateProfileUsernameAndSettings,
} from './server/store.ts';
import type { TrackId } from './shared/types.ts';

async function startServer() {
  loadDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  // Cross-origin allowlist for API requests (e.g., Netlify frontend -> Render backend)
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin, req.headers.host)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Max-Age', '86400');
    } else if (origin) {
      res.status(403).json({ error: 'Origin not allowed' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const server = http.createServer(app);
  const raceServer = attachRaceServer(server);

  // Health & server diagnostics
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ...raceServer.getStats() });
  });

  // Public multiplayer lobbies snapshot
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: raceServer.getPublicRooms() });
  });

  // Profile & Guest Session
  app.post('/api/profile/session', (req, res) => {
    const { playerId, username } = req.body || {};
    const profile = getOrCreateProfile(playerId, username);
    res.json({ profile });
  });

  app.get('/api/profile/:id', (req, res) => {
    const profile = getProfile(req.params.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    res.json({ profile });
  });

  app.patch('/api/profile/:id', (req, res) => {
    const profile = updateProfileUsernameAndSettings(req.params.id, req.body || {});
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    res.json({ profile });
  });

  app.post('/api/profile/:id/purchase', (req, res) => {
    const { kind, itemId } = req.body || {};
    if (kind !== 'vehicle' && kind !== 'cosmetic') {
      res.status(400).json({ error: 'Invalid purchase kind' });
      return;
    }
    const result = purchaseItem(req.params.id, kind, String(itemId || ''));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ profile: result.profile });
  });

  app.post('/api/profile/:id/equip', (req, res) => {
    const result = equipLoadout(req.params.id, req.body?.loadout || {});
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ profile: result.profile });
  });

  app.post('/api/profile/:id/claim-achievement', (req, res) => {
    const result = claimAchievement(req.params.id, String(req.body?.achievementId || ''));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ profile: result.profile });
  });

  app.post('/api/profile/:id/claim-daily', (req, res) => {
    const result = claimDailyChallenge(req.params.id, String(req.body?.challengeId || ''));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ profile: result.profile });
  });

  app.post('/api/race/complete', (req, res) => {
    const body = req.body || {};
    if (!body.playerId || !body.trackId || !body.vehicleId) {
      res.status(400).json({ error: 'Missing required fields' });
      return;
    }
    const result = recordRaceCompletion(body);
    res.json(result);
  });

  app.get('/api/leaderboards', (req, res) => {
    const trackId = req.query.trackId as TrackId | undefined;
    res.json({ entries: getLeaderboards(trackId) });
  });

  // Vite middleware in development, static dist/ (if built) or API-only status in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtml);
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({
          service: 'Cappy Beach Bash Multiplayer Server',
          ok: true,
          ...raceServer.getStats(),
        });
      });
      app.use((_req, res) => {
        res.status(404).json({ error: 'Not found' });
      });
    }
  }

  const parsedPort = Number.parseInt(process.env.PORT ?? '3000', 10);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;
  server.listen(port, '0.0.0.0', () => {
    const mode = isProd ? 'production' : 'development';
    console.log(`Cappy Beach Bash server listening on http://0.0.0.0:${port} (${mode})`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    flushDatabase();
    raceServer.close();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
