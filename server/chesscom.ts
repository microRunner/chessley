import type { Request, Response } from 'express';

const CHESSCOM_HEADERS = {
  'User-Agent': 'ChessleyPersonalCoach/1.0 (personal chess review web app)',
  Accept: 'application/json',
};

function isValidUsername(username: string): boolean {
  return /^[a-zA-Z0-9_-]{2,32}$/.test(username);
}

export async function handleChessComArchives(req: Request, res: Response): Promise<void> {
  const username = String(req.params.username || '').trim().toLowerCase();
  if (!isValidUsername(username)) {
    res.status(400).json({ error: 'Invalid Chess.com username.' });
    return;
  }

  try {
    const resp = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives`, {
      headers: CHESSCOM_HEADERS,
    });
    if (resp.status === 404) {
      res.status(404).json({ error: `Chess.com user "${username}" not found.` });
      return;
    }
    if (!resp.ok) {
      res.status(502).json({ error: `Chess.com API returned ${resp.status}.` });
      return;
    }
    const data = (await resp.json()) as { archives?: string[] };
    const archives = (data.archives || []).slice().reverse().slice(0, 12);
    res.json({ username, archives });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to reach Chess.com API.' });
  }
}

export async function handleChessComGames(req: Request, res: Response): Promise<void> {
  const username = String(req.params.username || '').trim().toLowerCase();
  const year = String(req.params.year || '');
  const month = String(req.params.month || '');

  if (!isValidUsername(username) || !/^\d{4}$/.test(year) || !/^\d{2}$/.test(month)) {
    res.status(400).json({ error: 'Invalid username, year, or month.' });
    return;
  }

  try {
    const resp = await fetch(
      `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/${year}/${month}`,
      { headers: CHESSCOM_HEADERS }
    );
    if (!resp.ok) {
      res.status(502).json({ error: `Chess.com API returned ${resp.status}.` });
      return;
    }
    const data = (await resp.json()) as {
      games?: Array<{
        url?: string;
        pgn?: string;
        time_control?: string;
        time_class?: string;
        end_time?: number;
        rated?: boolean;
        rules?: string;
        white?: { username?: string; rating?: number; result?: string };
        black?: { username?: string; rating?: number; result?: string };
      }>;
    };

    const games = (data.games || [])
      .filter((g) => g.pgn && (!g.rules || g.rules === 'chess'))
      .reverse()
      .map((g) => ({
        url: g.url || '',
        pgn: g.pgn || '',
        timeControl: g.time_control || g.time_class || '',
        timeClass: g.time_class || 'rapid',
        endTime: (g.end_time || 0) * 1000,
        white: {
          username: g.white?.username || 'White',
          rating: g.white?.rating || 0,
          result: g.white?.result || '',
        },
        black: {
          username: g.black?.username || 'Black',
          rating: g.black?.rating || 0,
          result: g.black?.result || '',
        },
      }));

    res.json({ username, year, month, games });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to fetch games from Chess.com.' });
  }
}
