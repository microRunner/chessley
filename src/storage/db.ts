import type {
  AppSettings,
  BotStats,
  CoachComment,
  GameAnalysis,
  GameRecord,
  MistakeDrill,
} from '../../shared/types';

const DB_NAME = 'chessley_db';
const DB_VERSION = 1;

const STORES = {
  games: 'games',
  analyses: 'analyses',
  coach: 'coach_comments',
  drills: 'mistake_drills',
  botStats: 'bot_stats',
  meta: 'meta',
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  provider: 'gemini',
  geminiModel: 'gemini-4-neon',
  openaiModel: 'gpt-4o-mini',
  anthropicModel: 'claude-3-5-sonnet-latest',
  customModelOverride: '',
  clientApiKeyOverride: '',
  boardTheme: 'classic',
  soundEnabled: true,
  analysisDepth: 'standard',
  chesscomUsername: '',
  playerSkillBand: 'Intermediate (1000-1600 Elo)',
};

let cloudEnabled = false;

async function cloudFetch<T>(path: string, init?: RequestInit): Promise<T | null> {
  if (!cloudEnabled) return null;
  try {
    const res = await fetch(path, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
      ...init,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.games)) {
        db.createObjectStore(STORES.games, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.analyses)) {
        db.createObjectStore(STORES.analyses, { keyPath: 'gameId' });
      }
      if (!db.objectStoreNames.contains(STORES.coach)) {
        db.createObjectStore(STORES.coach, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.drills)) {
        db.createObjectStore(STORES.drills, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.botStats)) {
        db.createObjectStore(STORES.botStats, { keyPath: 'botId' });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function txPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function txGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function txGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function txDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Dual-layer storage adapter:
 * - When Firestore cloud sync is active on the server, reads & writes sync with GCP Firestore
 *   while keeping IndexedDB updated as a fast local cache/fallback.
 * - Locally without Firestore configured, runs 100% on browser IndexedDB.
 */
export const storage = {
  setCloudSyncEnabled(enabled: boolean) {
    cloudEnabled = enabled;
  },

  async saveGame(game: GameRecord): Promise<void> {
    await txPut(STORES.games, game);
    await cloudFetch(`/api/data/games/${encodeURIComponent(game.id)}`, {
      method: 'PUT',
      body: JSON.stringify(game),
    });
  },

  async getGame(id: string): Promise<GameRecord | undefined> {
    if (cloudEnabled) {
      const remote = await cloudFetch<GameRecord>(`/api/data/games/${encodeURIComponent(id)}`);
      if (remote) {
        await txPut(STORES.games, remote);
        return remote;
      }
    }
    return txGet<GameRecord>(STORES.games, id);
  },

  async listGames(): Promise<GameRecord[]> {
    if (cloudEnabled) {
      const remote = await cloudFetch<GameRecord[]>('/api/data/games');
      if (Array.isArray(remote)) {
        for (const g of remote) {
          await txPut(STORES.games, g);
        }
        return remote.sort((a, b) => b.createdAt - a.createdAt);
      }
    }
    const all = await txGetAll<GameRecord>(STORES.games);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },

  async deleteGame(id: string): Promise<void> {
    await txDelete(STORES.games, id);
    await txDelete(STORES.analyses, id);
    await cloudFetch(`/api/data/games/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async saveAnalysis(analysis: GameAnalysis): Promise<void> {
    await txPut(STORES.analyses, analysis);
    const existing = await txGet<GameRecord>(STORES.games, analysis.gameId);
    if (existing) {
      await txPut(STORES.games, {
        ...existing,
        openingName: analysis.openingName,
        whiteAccuracy: analysis.whiteAccuracy,
        blackAccuracy: analysis.blackAccuracy,
      });
    }
    await cloudFetch(`/api/data/analyses/${encodeURIComponent(analysis.gameId)}`, {
      method: 'PUT',
      body: JSON.stringify(analysis),
    });
  },

  async getAnalysis(gameId: string): Promise<GameAnalysis | undefined> {
    if (cloudEnabled) {
      const remote = await cloudFetch<GameAnalysis>(
        `/api/data/analyses/${encodeURIComponent(gameId)}`
      );
      if (remote) {
        await txPut(STORES.analyses, remote);
        return remote;
      }
    }
    return txGet<GameAnalysis>(STORES.analyses, gameId);
  },

  async saveCoachComment(comment: CoachComment): Promise<void> {
    await txPut(STORES.coach, {
      ...comment,
      key: `${comment.gameId}:${comment.ply}`,
    });
    await cloudFetch(
      `/api/data/coach/${encodeURIComponent(comment.gameId)}/${comment.ply}`,
      {
        method: 'PUT',
        body: JSON.stringify(comment),
      }
    );
  },

  async getCoachCommentsForGame(gameId: string): Promise<Record<number, CoachComment>> {
    if (cloudEnabled) {
      const remote = await cloudFetch<Record<number, CoachComment>>(
        `/api/data/coach/${encodeURIComponent(gameId)}`
      );
      if (remote) {
        for (const c of Object.values(remote)) {
          await txPut(STORES.coach, { ...c, key: `${c.gameId}:${c.ply}` });
        }
        return remote;
      }
    }
    const all = await txGetAll<CoachComment & { key: string }>(STORES.coach);
    const map: Record<number, CoachComment> = {};
    for (const item of all) {
      if (item.gameId === gameId) {
        map[item.ply] = item;
      }
    }
    return map;
  },

  async saveDrills(drills: MistakeDrill[]): Promise<void> {
    for (const d of drills) {
      const existing = await txGet<MistakeDrill>(STORES.drills, d.id);
      if (existing) {
        await txPut(STORES.drills, {
          ...d,
          attempts: existing.attempts,
          solvedCount: existing.solvedCount,
          status: existing.status,
          nextReviewAt: existing.nextReviewAt,
        });
      } else {
        await txPut(STORES.drills, d);
      }
    }
    if (drills.length > 0) {
      await cloudFetch('/api/data/drills/batch', {
        method: 'POST',
        body: JSON.stringify({ drills }),
      });
    }
  },

  async updateDrill(drill: MistakeDrill): Promise<void> {
    await txPut(STORES.drills, drill);
    await cloudFetch(`/api/data/drills/${encodeURIComponent(drill.id)}`, {
      method: 'PUT',
      body: JSON.stringify(drill),
    });
  },

  async listDrills(): Promise<MistakeDrill[]> {
    if (cloudEnabled) {
      const remote = await cloudFetch<MistakeDrill[]>('/api/data/drills');
      if (Array.isArray(remote)) {
        for (const d of remote) await txPut(STORES.drills, d);
        return remote.sort((a, b) => b.createdAt - a.createdAt);
      }
    }
    const all = await txGetAll<MistakeDrill>(STORES.drills);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },

  async deleteDrill(id: string): Promise<void> {
    await txDelete(STORES.drills, id);
    await cloudFetch(`/api/data/drills/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async recordBotResult(botId: string, outcome: 'win' | 'draw' | 'loss'): Promise<BotStats> {
    const existing = (await txGet<BotStats>(STORES.botStats, botId)) || {
      botId,
      wins: 0,
      draws: 0,
      losses: 0,
      lastPlayedAt: Date.now(),
    };
    if (outcome === 'win') existing.wins++;
    else if (outcome === 'draw') existing.draws++;
    else existing.losses++;
    existing.lastPlayedAt = Date.now();
    await txPut(STORES.botStats, existing);
    await cloudFetch(`/api/data/bot-stats/${encodeURIComponent(botId)}`, {
      method: 'PUT',
      body: JSON.stringify(existing),
    });
    return existing;
  },

  async listBotStats(): Promise<Record<string, BotStats>> {
    if (cloudEnabled) {
      const remote = await cloudFetch<Record<string, BotStats>>('/api/data/bot-stats');
      if (remote) {
        for (const s of Object.values(remote)) await txPut(STORES.botStats, s);
        return remote;
      }
    }
    const all = await txGetAll<BotStats>(STORES.botStats);
    const out: Record<string, BotStats> = {};
    for (const s of all) out[s.botId] = s;
    return out;
  },

  async getSettings(): Promise<AppSettings> {
    const row = await txGet<{ key: string; value: Partial<AppSettings> & { migratedToNeon?: boolean } }>(
      STORES.meta,
      'settings'
    );
    let merged: AppSettings = { ...DEFAULT_SETTINGS, ...(row?.value || {}) };
    if (cloudEnabled) {
      const remote = await cloudFetch<Partial<AppSettings>>('/api/data/settings');
      if (remote && Object.keys(remote).length > 0) {
        merged = {
          ...merged,
          ...remote,
          clientApiKeyOverride: merged.clientApiKeyOverride,
        };
      }
    }
    if (row?.value && !row.value.migratedToNeon && merged.geminiModel === 'gemini-4-hydrogen') {
      merged.geminiModel = 'gemini-4-neon';
      await txPut(STORES.meta, {
        key: 'settings',
        value: { ...merged, migratedToNeon: true },
      });
    }
    return merged;
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    await txPut(STORES.meta, {
      key: 'settings',
      value: { ...settings, migratedToNeon: true },
    });
    await cloudFetch('/api/data/settings', {
      method: 'PUT',
      body: JSON.stringify({ ...settings, clientApiKeyOverride: '' }),
    });
  },

  async pushLocalDataToCloud(): Promise<{ gamesSynced: number; drillsSynced: number }> {
    const [games, analyses, coach, drills, botStats] = await Promise.all([
      txGetAll<GameRecord>(STORES.games),
      txGetAll<GameAnalysis>(STORES.analyses),
      txGetAll<CoachComment & { key: string }>(STORES.coach),
      txGetAll<MistakeDrill>(STORES.drills),
      txGetAll<BotStats>(STORES.botStats),
    ]);
    const res = await fetch('/api/data/sync-import', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ games, analyses, coach, drills, botStats }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Cloud sync failed.');
    }
    return (await res.json()) as { gamesSynced: number; drillsSynced: number };
  },

  async exportBackupJson(): Promise<string> {
    const [games, analyses, coach, drills, botStats, settings] = await Promise.all([
      this.listGames(),
      txGetAll<GameAnalysis>(STORES.analyses),
      txGetAll<CoachComment & { key: string }>(STORES.coach),
      this.listDrills(),
      this.listBotStats(),
      this.getSettings(),
    ]);
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        games,
        analyses,
        coach,
        drills,
        botStats,
        settings: { ...settings, clientApiKeyOverride: '' },
      },
      null,
      2
    );
  },

  async importBackupJson(jsonText: string): Promise<{ gamesImported: number; drillsImported: number }> {
    const data = JSON.parse(jsonText) as {
      games?: GameRecord[];
      analyses?: GameAnalysis[];
      coach?: Array<CoachComment & { key: string }>;
      drills?: MistakeDrill[];
      botStats?: BotStats[];
    };
    let gamesImported = 0;
    let drillsImported = 0;
    for (const g of data.games || []) {
      await txPut(STORES.games, g);
      gamesImported++;
    }
    for (const a of data.analyses || []) {
      await txPut(STORES.analyses, a);
    }
    for (const c of data.coach || []) {
      await txPut(STORES.coach, c);
    }
    for (const d of data.drills || []) {
      await txPut(STORES.drills, d);
      drillsImported++;
    }
    for (const b of data.botStats || []) {
      await txPut(STORES.botStats, b);
    }
    if (cloudEnabled) {
      await cloudFetch('/api/data/sync-import', {
        method: 'POST',
        body: JSON.stringify({
          games: data.games || [],
          analyses: data.analyses || [],
          coach: data.coach || [],
          drills: data.drills || [],
          botStats: data.botStats || [],
        }),
      });
    }
    return { gamesImported, drillsImported };
  },
};
