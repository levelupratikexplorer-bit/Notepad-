import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { eq } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { users } from './src/db/schema.ts';
import {
  listUserSessions,
  migrateLocalVault,
  pullVaultData,
  recordDeviceSession,
  revokeUserSession,
  syncVaultChanges,
  type CloudSyncPayload,
} from './src/db/syncService.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import type { VaultData } from './src/types/vault.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);

    const sessions = await listUserSessions(uid);

    res.json({
      uid,
      email: req.user!.email || userRow?.email || '',
      displayName: req.user!.name || userRow?.displayName || '',
      photoUrl: req.user!.picture || userRow?.photoUrl || '',
      lastSyncAt: userRow?.lastSyncAt?.toISOString() || null,
      sessions,
    });
  } catch (error) {
    console.error('Error in /api/auth/me:', error);
    res.status(500).json({ error: 'Failed to load account profile' });
  }
});

app.post('/api/sessions/heartbeat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const { sessionId, deviceLabel } = req.body as {
      sessionId?: string;
      deviceLabel?: string;
    };
    const resolvedSessionId = sessionId || req.sessionId;
    if (!resolvedSessionId) {
      res.status(400).json({ error: 'Missing sessionId' });
      return;
    }
    const ua = String(req.headers['user-agent'] || 'Browser');
    await recordDeviceSession(
      uid,
      resolvedSessionId,
      deviceLabel || 'Web Browser',
      ua
    );
    const sessions = await listUserSessions(uid);
    res.json({ sessions });
  } catch (error) {
    console.error('Error in /api/sessions/heartbeat:', error);
    res.status(500).json({ error: 'Failed to register device session' });
  }
});

app.post('/api/sessions/:sessionId/revoke', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const sessionId = req.params.sessionId;
    if (!sessionId) {
      res.status(400).json({ error: 'Missing sessionId' });
      return;
    }
    await revokeUserSession(uid, sessionId);
    const sessions = await listUserSessions(uid);
    res.json({ sessions });
  } catch (error) {
    console.error('Error in /api/sessions/revoke:', error);
    res.status(500).json({ error: 'Failed to revoke session' });
  }
});

app.get('/api/vault', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const data = await pullVaultData(uid);
    res.json(data);
  } catch (error) {
    console.error('Error in GET /api/vault:', error);
    res.status(500).json({ error: 'Failed to load cloud vault' });
  }
});

app.post('/api/vault/sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const payload = req.body as CloudSyncPayload;
    const result = await syncVaultChanges(uid, payload);
    res.json(result);
  } catch (error) {
    console.error('Error in POST /api/vault/sync:', error);
    res.status(500).json({ error: 'Failed to synchronize vault changes' });
  }
});

app.post('/api/vault/migrate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const { localVault, localTheme } = req.body as {
      localVault?: VaultData;
      localTheme?: 'dark' | 'light';
    };
    if (!localVault || !Array.isArray(localVault.documents)) {
      res.status(400).json({ error: 'Invalid local vault payload for migration' });
      return;
    }
    const result = await migrateLocalVault(uid, localVault, localTheme);
    res.json(result);
  } catch (error) {
    console.error('Error in POST /api/vault/migrate:', error);
    res.status(500).json({ error: 'Failed to migrate local vault data' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (req, res, next) => {
      try {
        const result = await vite.transformRequest(req.originalUrl);
        if (!result) {
          next();
          return;
        }
        const code = result.code
          .replace('transport.connect(createHMRHandler(handleMessage));', '/* HMR WebSocket disabled */')
          .replace('ws.send(JSON.stringify(data));', 'if (ws?.readyState === 1) ws.send(JSON.stringify(data));');
        res.setHeader('Content-Type', 'application/javascript');
        res.send(code);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PRATIK'S PEN server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
