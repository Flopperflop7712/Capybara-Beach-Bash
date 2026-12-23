import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { attachRaceServer } from './server/raceServer.ts';
import {
  claimAchievement,
  claimDailyChallenge,
  equipLoadout,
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
  app.use(express.json({ limit: '256kb' }));

  const server = http.createServer(app);
  const raceServer = attachRaceServer(server);

  // Health & server diagnostics
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ...raceServer.getStats() });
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

  // Vite middleware in development, static dist/ in production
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
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Cappy Beach Bash server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
