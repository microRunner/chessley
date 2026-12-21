import { Firestore } from '@google-cloud/firestore';
import type {
  AppSettings,
  BotStats,
  CoachComment,
  GameAnalysis,
  GameRecord,
  MistakeDrill,
} from '../shared/types.js';

const COLLECTIONS = {
  games: 'chessley_games',
  analyses: 'chessley_analyses',
  coach: 'chessley_coach',
  drills: 'chessley_drills',
  botStats: 'chessley_bot_stats',
  meta: 'chessley_meta',
} as const;

let firestoreClient: Firestore | null = null;

export function getFirestoreDatabaseId(): string | null {
  const id = (process.env.FIRESTORE_DATABASE_ID || '').trim();
  return id.length > 0 ? id : null;
}

export function isCloudSyncEnabled(): boolean {
  return getFirestoreDatabaseId() !== null;
}

function getDb(): Firestore {
  const databaseId = getFirestoreDatabaseId();
  if (!databaseId) {
    throw new Error('Firestore is not configured (set FIRESTORE_DATABASE_ID).');
  }
  if (!firestoreClient) {
    firestoreClient = new Firestore({
      databaseId,
      ignoreUndefinedProperties: true,
    });
  }
  return firestoreClient;
}

export const cloudStore = {
  async listGames(): Promise<GameRecord[]> {
    const snap = await getDb()
      .collection(COLLECTIONS.games)
      .orderBy('createdAt', 'desc')
      .limit(200)
      .get();
    return snap.docs.map((d) => d.data() as GameRecord);
  },

  async getGame(id: string): Promise<GameRecord | null> {
    const doc = await getDb().collection(COLLECTIONS.games).doc(id).get();
    return doc.exists ? (doc.data() as GameRecord) : null;
  },

  async saveGame(game: GameRecord): Promise<void> {
    await getDb().collection(COLLECTIONS.games).doc(game.id).set(game, { merge: true });
  },

  async deleteGame(id: string): Promise<void> {
    const db = getDb();
    await db.collection(COLLECTIONS.games).doc(id).delete();
    await db.collection(COLLECTIONS.analyses).doc(id).delete();
  },

  async getAnalysis(gameId: string): Promise<GameAnalysis | null> {
    const doc = await getDb().collection(COLLECTIONS.analyses).doc(gameId).get();
    return doc.exists ? (doc.data() as GameAnalysis) : null;
  },

  async saveAnalysis(analysis: GameAnalysis): Promise<void> {
    const db = getDb();
    await db.collection(COLLECTIONS.analyses).doc(analysis.gameId).set(analysis);
    await db
      .collection(COLLECTIONS.games)
      .doc(analysis.gameId)
      .set(
        {
          openingName: analysis.openingName,
          whiteAccuracy: analysis.whiteAccuracy,
          blackAccuracy: analysis.blackAccuracy,
        },
        { merge: true }
      );
  },

  async getCoachCommentsForGame(gameId: string): Promise<Record<number, CoachComment>> {
    const snap = await getDb()
      .collection(COLLECTIONS.coach)
      .where('gameId', '==', gameId)
      .get();
    const map: Record<number, CoachComment> = {};
    for (const d of snap.docs) {
      const c = d.data() as CoachComment;
      map[c.ply] = c;
    }
    return map;
  },

  async saveCoachComment(comment: CoachComment): Promise<void> {
    const docId = `${comment.gameId}__${comment.ply}`;
    await getDb().collection(COLLECTIONS.coach).doc(docId).set(comment);
  },

  async listDrills(): Promise<MistakeDrill[]> {
    const snap = await getDb()
      .collection(COLLECTIONS.drills)
      .orderBy('createdAt', 'desc')
      .limit(300)
      .get();
    return snap.docs.map((d) => d.data() as MistakeDrill);
  },

  async saveDrill(drill: MistakeDrill): Promise<void> {
    await getDb().collection(COLLECTIONS.drills).doc(drill.id).set(drill, { merge: true });
  },

  async saveDrillsBatch(drills: MistakeDrill[]): Promise<void> {
    if (drills.length === 0) return;
    const db = getDb();
    const batch = db.batch();
    for (const d of drills) {
      const ref = db.collection(COLLECTIONS.drills).doc(d.id);
      const existing = await ref.get();
      if (existing.exists) {
        const prev = existing.data() as MistakeDrill;
        batch.set(ref, {
          ...d,
          attempts: prev.attempts,
          solvedCount: prev.solvedCount,
          status: prev.status,
          nextReviewAt: prev.nextReviewAt,
        });
      } else {
        batch.set(ref, d);
      }
    }
    await batch.commit();
  },

  async deleteDrill(id: string): Promise<void> {
    await getDb().collection(COLLECTIONS.drills).doc(id).delete();
  },

  async listBotStats(): Promise<Record<string, BotStats>> {
    const snap = await getDb().collection(COLLECTIONS.botStats).get();
    const out: Record<string, BotStats> = {};
    for (const d of snap.docs) {
      const s = d.data() as BotStats;
      out[s.botId] = s;
    }
    return out;
  },

  async saveBotStats(stats: BotStats): Promise<void> {
    await getDb().collection(COLLECTIONS.botStats).doc(stats.botId).set(stats, { merge: true });
  },

  async getSettings(): Promise<Partial<AppSettings> | null> {
    const doc = await getDb().collection(COLLECTIONS.meta).doc('settings').get();
    return doc.exists ? (doc.data() as Partial<AppSettings>) : null;
  },

  async saveSettings(settings: Partial<AppSettings>): Promise<void> {
    // Never persist client-side API key override to cloud database
    const safe = { ...settings, clientApiKeyOverride: '' };
    await getDb().collection(COLLECTIONS.meta).doc('settings').set(safe, { merge: true });
  },

  async syncBulkImport(payload: {
    games?: GameRecord[];
    analyses?: GameAnalysis[];
    coach?: CoachComment[];
    drills?: MistakeDrill[];
    botStats?: BotStats[];
  }): Promise<{ gamesSynced: number; drillsSynced: number }> {
    let gamesSynced = 0;
    let drillsSynced = 0;
    for (const g of payload.games || []) {
      await this.saveGame(g);
      gamesSynced++;
    }
    for (const a of payload.analyses || []) {
      await this.saveAnalysis(a);
    }
    for (const c of payload.coach || []) {
      await this.saveCoachComment(c);
    }
    if (payload.drills && payload.drills.length > 0) {
      await this.saveDrillsBatch(payload.drills);
      drillsSynced = payload.drills.length;
    }
    for (const b of payload.botStats || []) {
      await this.saveBotStats(b);
    }
    return { gamesSynced, drillsSynced };
  },
};
