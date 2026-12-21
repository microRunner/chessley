import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import {
  handleLogin,
  handleLogout,
  isAuthEnabled,
  isRequestAuthenticated,
  requireAuth,
} from './auth.js';
import {
  chatWithCoach,
  DEFAULT_MODELS,
  explainKeyMomentsBatch,
  explainSingleMove,
  explainWhatIf,
  getConfiguredProviders,
} from './coach.js';
import { handleChessComArchives, handleChessComGames } from './chesscom.js';
import { cloudStore, getFirestoreDatabaseId, isCloudSyncEnabled } from './store.js';
import { roomStore } from './rooms.js';
import type {
  AppSettings,
  BotStats,
  CoachBatchRequest,
  CoachChatRequest,
  CoachComment,
  CoachExplainRequest,
  CoachWhatIfRequest,
  GameAnalysis,
  GameRecord,
  MistakeDrill,
  ServerConfigStatus,
} from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 8080);

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

// Health check for Cloud Run
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'chessley', timestamp: Date.now() });
});

// Auth & server status
app.get('/api/auth/status', (req, res) => {
  const status: ServerConfigStatus = {
    authRequired: isAuthEnabled(),
    authenticated: isRequestAuthenticated(req),
    providersConfigured: getConfiguredProviders(),
    defaultModels: DEFAULT_MODELS,
    cloudSync: {
      enabled: isCloudSyncEnabled(),
      databaseId: getFirestoreDatabaseId(),
    },
  };
  res.json(status);
});

app.post('/api/auth/login', handleLogin);
app.post('/api/auth/logout', handleLogout);

// Protected AI Coach endpoints
app.post('/api/coach/explain', requireAuth, async (req, res) => {
  try {
    const body = req.body as CoachExplainRequest;
    const headerOverride = req.header('x-provider-api-key');
    const result = await explainSingleMove(body, headerOverride);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to explain move.' });
  }
});

app.post('/api/coach/batch', requireAuth, async (req, res) => {
  try {
    const body = req.body as CoachBatchRequest;
    const headerOverride = req.header('x-provider-api-key');
    const result = await explainKeyMomentsBatch(body, headerOverride);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to batch explain moves.' });
  }
});

app.post('/api/coach/whatif', requireAuth, async (req, res) => {
  try {
    const body = req.body as CoachWhatIfRequest;
    const headerOverride = req.header('x-provider-api-key');
    const result = await explainWhatIf(body, headerOverride);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to analyze alternative move.' });
  }
});

app.post('/api/coach/chat', requireAuth, async (req, res) => {
  try {
    const body = req.body as CoachChatRequest;
    const headerOverride = req.header('x-provider-api-key');
    const result = await chatWithCoach(body, headerOverride);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to chat with AI Coach.' });
  }
});

// Protected Chess.com proxy endpoints
app.get('/api/chesscom/archives/:username', requireAuth, handleChessComArchives);
app.get('/api/chesscom/games/:username/:year/:month', requireAuth, handleChessComGames);

// Protected Firestore Cloud Persistence endpoints (active when FIRESTORE_DATABASE_ID is set)
const requireCloudSync: express.RequestHandler = (_req, res, next) => {
  if (!isCloudSyncEnabled()) {
    res.status(503).json({ error: 'Cloud database sync is not configured.' });
    return;
  }
  next();
};

app.get('/api/data/games', requireAuth, requireCloudSync, async (_req, res) => {
  try {
    res.json(await cloudStore.listGames());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list games.' });
  }
});

app.get('/api/data/games/:id', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const game = await cloudStore.getGame(String(req.params.id));
    if (!game) {
      res.status(404).json({ error: 'Game not found.' });
      return;
    }
    res.json(game);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load game.' });
  }
});

app.put('/api/data/games/:id', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const game = req.body as GameRecord;
    await cloudStore.saveGame({ ...game, id: String(req.params.id) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save game.' });
  }
});

app.delete('/api/data/games/:id', requireAuth, requireCloudSync, async (req, res) => {
  try {
    await cloudStore.deleteGame(String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete game.' });
  }
});

app.get('/api/data/analyses/:gameId', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const analysis = await cloudStore.getAnalysis(String(req.params.gameId));
    if (!analysis) {
      res.status(404).json({ error: 'Analysis not found.' });
      return;
    }
    res.json(analysis);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load analysis.' });
  }
});

app.put('/api/data/analyses/:gameId', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const analysis = req.body as GameAnalysis;
    await cloudStore.saveAnalysis({ ...analysis, gameId: String(req.params.gameId) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save analysis.' });
  }
});

app.get('/api/data/coach/:gameId', requireAuth, requireCloudSync, async (req, res) => {
  try {
    res.json(await cloudStore.getCoachCommentsForGame(String(req.params.gameId)));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load coach comments.' });
  }
});

app.put('/api/data/coach/:gameId/:ply', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const comment = req.body as CoachComment;
    await cloudStore.saveCoachComment({
      ...comment,
      gameId: String(req.params.gameId),
      ply: Number(req.params.ply),
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save coach comment.' });
  }
});

app.get('/api/data/drills', requireAuth, requireCloudSync, async (_req, res) => {
  try {
    res.json(await cloudStore.listDrills());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list drills.' });
  }
});

app.post('/api/data/drills/batch', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const drills = (req.body?.drills || []) as MistakeDrill[];
    await cloudStore.saveDrillsBatch(drills);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save drills.' });
  }
});

app.put('/api/data/drills/:id', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const drill = req.body as MistakeDrill;
    await cloudStore.saveDrill({ ...drill, id: String(req.params.id) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update drill.' });
  }
});

app.delete('/api/data/drills/:id', requireAuth, requireCloudSync, async (req, res) => {
  try {
    await cloudStore.deleteDrill(String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete drill.' });
  }
});

app.get('/api/data/bot-stats', requireAuth, requireCloudSync, async (_req, res) => {
  try {
    res.json(await cloudStore.listBotStats());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load bot stats.' });
  }
});

app.put('/api/data/bot-stats/:botId', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const stats = req.body as BotStats;
    await cloudStore.saveBotStats({ ...stats, botId: String(req.params.botId) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save bot stats.' });
  }
});

app.get('/api/data/settings', requireAuth, requireCloudSync, async (_req, res) => {
  try {
    res.json((await cloudStore.getSettings()) || {});
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load settings.' });
  }
});

app.put('/api/data/settings', requireAuth, requireCloudSync, async (req, res) => {
  try {
    await cloudStore.saveSettings(req.body as Partial<AppSettings>);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save settings.' });
  }
});

app.post('/api/data/sync-import', requireAuth, requireCloudSync, async (req, res) => {
  try {
    const result = await cloudStore.syncBulkImport(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to sync local data to cloud.' });
  }
});

// Protected Play-with-a-Friend Live Room endpoints
app.post('/api/rooms', requireAuth, async (req, res) => {
  try {
    const { hostName, hostSide, timeControl } = req.body as {
      hostName?: string;
      hostSide?: 'w' | 'b';
      timeControl?: string;
    };
    const result = await roomStore.createRoom({
      hostName: hostName || 'Player 1',
      hostSide: hostSide === 'b' ? 'b' : 'w',
      timeControl,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create room.' });
  }
});

app.get('/api/rooms/:code', requireAuth, async (req, res) => {
  try {
    const room = await roomStore.getRoom(String(req.params.code));
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    res.json(room);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch room.' });
  }
});

app.post('/api/rooms/:code/join', requireAuth, async (req, res) => {
  try {
    const guestName = typeof req.body?.guestName === 'string' ? req.body.guestName : 'Friend';
    const result = await roomStore.joinRoom(String(req.params.code), guestName);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to join room.' });
  }
});

app.post('/api/rooms/:code/move', requireAuth, async (req, res) => {
  try {
    const { side, from, to, promotion } = req.body as {
      side: 'w' | 'b';
      from: string;
      to: string;
      promotion?: string;
    };
    const room = await roomStore.makeMove({
      code: String(req.params.code),
      side,
      from,
      to,
      promotion,
    });
    res.json(room);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Move failed.' });
  }
});

app.post('/api/rooms/:code/resign', requireAuth, async (req, res) => {
  try {
    const side = req.body?.side === 'b' ? 'b' : 'w';
    const room = await roomStore.resign(String(req.params.code), side);
    res.json(room);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Resign failed.' });
  }
});

// Serve built static frontend in production
const clientDistDir = path.resolve(__dirname, '../client');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Chessley] Server listening on http://localhost:${PORT}`);
  console.log(`[Chessley] Passphrase gate: ${isAuthEnabled() ? 'ENABLED' : 'disabled (open local mode)'}`);
});
