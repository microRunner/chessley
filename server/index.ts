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
import type {
  CoachBatchRequest,
  CoachChatRequest,
  CoachExplainRequest,
  CoachWhatIfRequest,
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
