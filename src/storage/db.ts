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
 * Clean storage adapter backed by browser IndexedDB in v1.
 * Designed so swapping in GCP Firestore in v2 only requires implementing these async methods.
 */
export const storage = {
  async saveGame(game: GameRecord): Promise<void> {
    await txPut(STORES.games, game);
  },

  async getGame(id: string): Promise<GameRecord | undefined> {
    return txGet<GameRecord>(STORES.games, id);
  },

  async listGames(): Promise<GameRecord[]> {
    const all = await txGetAll<GameRecord>(STORES.games);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },

  async deleteGame(id: string): Promise<void> {
    await txDelete(STORES.games, id);
    await txDelete(STORES.analyses, id);
  },

  async saveAnalysis(analysis: GameAnalysis): Promise<void> {
    await txPut(STORES.analyses, analysis);
    const existing = await this.getGame(analysis.gameId);
    if (existing) {
      await this.saveGame({
        ...existing,
        openingName: analysis.openingName,
        whiteAccuracy: analysis.whiteAccuracy,
        blackAccuracy: analysis.blackAccuracy,
      });
    }
  },

  async getAnalysis(gameId: string): Promise<GameAnalysis | undefined> {
    return txGet<GameAnalysis>(STORES.analyses, gameId);
  },

  async saveCoachComment(comment: CoachComment): Promise<void> {
    await txPut(STORES.coach, {
      ...comment,
      key: `${comment.gameId}:${comment.ply}`,
    });
  },

  async getCoachCommentsForGame(gameId: string): Promise<Record<number, CoachComment>> {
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
  },

  async updateDrill(drill: MistakeDrill): Promise<void> {
    await txPut(STORES.drills, drill);
  },

  async listDrills(): Promise<MistakeDrill[]> {
    const all = await txGetAll<MistakeDrill>(STORES.drills);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },

  async deleteDrill(id: string): Promise<void> {
    await txDelete(STORES.drills, id);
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
    return existing;
  },

  async listBotStats(): Promise<Record<string, BotStats>> {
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
    const merged: AppSettings = { ...DEFAULT_SETTINGS, ...(row?.value || {}) };
    // One-time migration from old hydrogen default to gemini-4-neon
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
  },

  async exportBackupJson(): Promise<string> {
    const [games, analyses, coach, drills, botStats, settings] = await Promise.all([
      txGetAll<GameRecord>(STORES.games),
      txGetAll<GameAnalysis>(STORES.analyses),
      txGetAll<CoachComment & { key: string }>(STORES.coach),
      txGetAll<MistakeDrill>(STORES.drills),
      txGetAll<BotStats>(STORES.botStats),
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
    return { gamesImported, drillsImported };
  },
};
