import type {
  AppSettings,
  CoachBatchRequest,
  CoachBatchResponse,
  CoachChatRequest,
  CoachChatResponse,
  CoachExplainRequest,
  CoachExplainResponse,
  CoachWhatIfRequest,
  FriendRoom,
  ServerConfigStatus,
  Side,
} from '../../shared/types';

export function resolveActiveModel(settings: AppSettings): string {
  if (settings.customModelOverride.trim()) return settings.customModelOverride.trim();
  if (settings.provider === 'gemini') return settings.geminiModel || 'gemini-4-neon';
  if (settings.provider === 'openai') return settings.openaiModel || 'gpt-4o-mini';
  return settings.anthropicModel || 'claude-3-5-sonnet-latest';
}

function authHeaders(settings?: AppSettings): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings?.clientApiKeyOverride?.trim()) {
    headers['x-provider-api-key'] = settings.clientApiKeyOverride.trim();
  }
  return headers;
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  async getAuthStatus(): Promise<ServerConfigStatus> {
    const res = await fetch('/api/auth/status', { credentials: 'include' });
    return handleJson<ServerConfigStatus>(res);
  },

  async login(passphrase: string): Promise<{ ok: boolean }> {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase }),
    });
    return handleJson<{ ok: boolean }>(res);
  },

  async logout(): Promise<void> {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
  },

  async explainMove(
    payload: CoachExplainRequest,
    settings: AppSettings
  ): Promise<CoachExplainResponse> {
    const res = await fetch('/api/coach/explain', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(settings),
      body: JSON.stringify(payload),
    });
    return handleJson<CoachExplainResponse>(res);
  },

  async explainKeyMomentsBatch(
    payload: CoachBatchRequest,
    settings: AppSettings
  ): Promise<CoachBatchResponse> {
    const res = await fetch('/api/coach/batch', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(settings),
      body: JSON.stringify(payload),
    });
    return handleJson<CoachBatchResponse>(res);
  },

  async explainWhatIf(
    payload: CoachWhatIfRequest,
    settings: AppSettings
  ): Promise<CoachExplainResponse> {
    const res = await fetch('/api/coach/whatif', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(settings),
      body: JSON.stringify(payload),
    });
    return handleJson<CoachExplainResponse>(res);
  },

  async chatWithCoach(
    payload: CoachChatRequest,
    settings: AppSettings
  ): Promise<CoachChatResponse> {
    const res = await fetch('/api/coach/chat', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(settings),
      body: JSON.stringify(payload),
    });
    return handleJson<CoachChatResponse>(res);
  },

  async getChessComArchives(username: string): Promise<{ username: string; archives: string[] }> {
    const res = await fetch(`/api/chesscom/archives/${encodeURIComponent(username)}`, {
      credentials: 'include',
    });
    return handleJson<{ username: string; archives: string[] }>(res);
  },

  async getChessComGames(
    username: string,
    year: string,
    month: string
  ): Promise<{
    games: Array<{
      url: string;
      pgn: string;
      timeControl: string;
      timeClass: string;
      endTime: number;
      white: { username: string; rating: number; result: string };
      black: { username: string; rating: number; result: string };
    }>;
  }> {
    const res = await fetch(
      `/api/chesscom/games/${encodeURIComponent(username)}/${year}/${month}`,
      { credentials: 'include' }
    );
    return handleJson(res);
  },

  async createRoom(params: {
    hostName: string;
    hostSide: Side;
    timeControl?: string;
  }): Promise<{ room: FriendRoom; side: Side }> {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return handleJson<{ room: FriendRoom; side: Side }>(res);
  },

  async joinRoom(code: string, guestName: string): Promise<{ room: FriendRoom; side: Side }> {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guestName }),
    });
    return handleJson<{ room: FriendRoom; side: Side }>(res);
  },

  async getRoom(code: string): Promise<FriendRoom> {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, {
      credentials: 'include',
    });
    return handleJson<FriendRoom>(res);
  },

  async makeRoomMove(
    code: string,
    params: { side: Side; from: string; to: string; promotion?: string }
  ): Promise<FriendRoom> {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/move`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return handleJson<FriendRoom>(res);
  },

  async resignRoom(code: string, side: Side): Promise<FriendRoom> {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/resign`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ side }),
    });
    return handleJson<FriendRoom>(res);
  },
};
