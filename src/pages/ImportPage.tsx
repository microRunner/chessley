import React, { useState } from 'react';
import { Chess } from 'chess.js';
import { Download, FileText, Globe, Play, Search, Sparkles, Upload } from 'lucide-react';
import type { AppSettings, GameRecord, Side } from '../../shared/types';
import { api } from '../utils/api';
import { storage } from '../storage/db';

interface ImportPageProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onOpenReview: (game: GameRecord) => void;
  onPlayFen: (fen: string) => void;
}

interface ChessComGameItem {
  url: string;
  pgn: string;
  timeControl: string;
  timeClass: string;
  endTime: number;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

export const ImportPage: React.FC<ImportPageProps> = ({
  settings,
  onUpdateSettings,
  onOpenReview,
  onPlayFen,
}) => {
  const [username, setUsername] = useState(settings.chesscomUsername || '');
  const [archives, setArchives] = useState<string[]>([]);
  const [selectedArchive, setSelectedArchive] = useState('');
  const [games, setGames] = useState<ChessComGameItem[]>([]);
  const [loadingArchives, setLoadingArchives] = useState(false);
  const [loadingGames, setLoadingGames] = useState(false);
  const [ccError, setCcError] = useState('');

  const [pgnText, setPgnText] = useState('');
  const [pgnUserSide, setPgnUserSide] = useState<Side>('w');
  const [pgnError, setPgnError] = useState('');

  const [fenText, setFenText] = useState('');
  const [fenError, setFenError] = useState('');

  const loadMonthGames = async (user: string, archiveUrl: string) => {
    const parts = archiveUrl.split('/');
    const year = parts[parts.length - 2];
    const month = parts[parts.length - 1];
    setSelectedArchive(archiveUrl);
    setLoadingGames(true);
    setCcError('');
    try {
      const resp = await api.getChessComGames(user, year, month);
      setGames(resp.games);
    } catch (err) {
      setCcError(err instanceof Error ? err.message : 'Failed to load games.');
    } finally {
      setLoadingGames(false);
    }
  };

  const handleFetchChessCom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = username.trim();
    if (!cleaned) return;
    setLoadingArchives(true);
    setCcError('');
    setGames([]);
    try {
      onUpdateSettings({ ...settings, chesscomUsername: cleaned });
      const resp = await api.getChessComArchives(cleaned);
      setArchives(resp.archives);
      if (resp.archives.length > 0) {
        await loadMonthGames(cleaned, resp.archives[0]);
      } else {
        setCcError('No archived games found for this player.');
      }
    } catch (err) {
      setCcError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setLoadingArchives(false);
    }
  };

  const handleImportChessComGame = async (g: ChessComGameItem) => {
    const userLower = username.trim().toLowerCase();
    const userSide: Side =
      g.black.username.toLowerCase() === userLower ? 'b' : 'w';

    let result: GameRecord['result'] = '1/2-1/2';
    if (g.white.result === 'win') result = '1-0';
    else if (g.black.result === 'win') result = '0-1';

    const record: GameRecord = {
      id: `cc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      source: 'chesscom',
      createdAt: g.endTime || Date.now(),
      whiteName: g.white.username,
      blackName: g.black.username,
      whiteElo: g.white.rating || undefined,
      blackElo: g.black.rating || undefined,
      userSide,
      result,
      timeControl: g.timeClass || g.timeControl,
      pgn: g.pgn,
    };

    await storage.saveGame(record);
    onOpenReview(record);
  };

  const handleImportPgn = async () => {
    setPgnError('');
    if (!pgnText.trim()) {
      setPgnError('Please paste a PGN first.');
      return;
    }
    try {
      const chess = new Chess();
      chess.loadPgn(pgnText.trim());
      if (chess.history().length === 0) {
        setPgnError('No valid moves found in PGN.');
        return;
      }
      const headers = chess.header();
      const rawResult = headers.Result;
      const result: GameRecord['result'] =
        rawResult === '1-0' || rawResult === '0-1' || rawResult === '1/2-1/2' ? rawResult : '*';

      const record: GameRecord = {
        id: `pgn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        source: 'pgn',
        createdAt: Date.now(),
        whiteName: headers.White || 'White',
        blackName: headers.Black || 'Black',
        whiteElo: headers.WhiteElo ? Number(headers.WhiteElo) || undefined : undefined,
        blackElo: headers.BlackElo ? Number(headers.BlackElo) || undefined : undefined,
        userSide: pgnUserSide,
        result,
        pgn: pgnText.trim(),
      };
      await storage.saveGame(record);
      onOpenReview(record);
    } catch (err) {
      setPgnError(err instanceof Error ? err.message : 'Invalid PGN format.');
    }
  };

  const handlePgnFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPgnText(String(reader.result || ''));
    reader.readAsText(file);
  };

  const handleLoadSampleDiscoveredCheckPgn = () => {
    // Fun sample game featuring a missed discovered check & tactical fireworks
    setPgnUserSide('w');
    setPgnText(`[Event "Sample Tactical Game"]
[White "You"]
[Black "Club Opponent"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5 6. Bb5+ c6 7. dxc6 bxc6 8. Be2 h6 9. Nf3 e4 10. Ne5 Bd6 11. d4 exd3 12. Nxd3 Qc7 13. h3 O-O 14. O-O Re8 15. Nc3 Bf5 16. Bf3 Rad8 17. Re1 Rxe1+ 18. Qxe1 Re8 19. Qf1 Nc4 20. b3 Ne5 21. Nxe5 Bxe5 22. Bb2 Bxc2 23. Rc1 Bf5 24. Nb5 Qb8 25. Bxe5 Qxe5 26. Nxa7 Qa5 27. Nxc6 Qxa2 28. Nd4 Bg6 29. Qc4 Qa3 30. Qc5 Qb2 31. Qc3 Qxc3 32. Rxc3 1-0`);
  };

  const handlePlayFromFen = () => {
    setFenError('');
    try {
      const c = new Chess(fenText.trim());
      onPlayFen(c.fen());
    } catch {
      setFenError('Invalid FEN string.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Chess.com Username Import */}
      <section className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#81b64c]/20 text-[#81b64c] flex items-center justify-center">
            <Globe className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Import from Chess.com</h2>
            <p className="text-xs text-zinc-400">
              Fetch your recent public Chess.com games and run unlimited AI Game Reviews for free.
            </p>
          </div>
        </div>

        <form onSubmit={handleFetchChessCom} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Enter your Chess.com username (e.g., Hikaru)"
            className="flex-1 rounded-xl bg-[#141310] border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#81b64c]"
          />
          <button
            type="submit"
            disabled={loadingArchives || !username.trim()}
            className="flex items-center justify-center gap-2 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] disabled:opacity-50 text-[#141310] font-bold text-sm px-5 py-2.5 transition"
          >
            <Search className="w-4 h-4" />
            {loadingArchives ? 'Searching...' : 'Fetch Games'}
          </button>
        </form>

        {ccError && (
          <div className="text-xs text-red-300 bg-red-500/15 border border-red-500/30 rounded-lg px-3 py-2">
            {ccError}
          </div>
        )}

        {archives.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {archives.slice(0, 6).map((url) => {
              const parts = url.split('/');
              const label = `${parts[parts.length - 2]}-${parts[parts.length - 1]}`;
              return (
                <button
                  key={url}
                  onClick={() => loadMonthGames(username.trim(), url)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 border transition ${
                    selectedArchive === url
                      ? 'bg-[#81b64c]/20 border-[#81b64c] text-[#a3d96c]'
                      : 'bg-[#141310] border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {loadingGames && <p className="text-xs text-zinc-400">Loading games...</p>}

        {games.length > 0 && (
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {games.slice(0, 30).map((g, i) => {
              const isUserWhite = g.white.username.toLowerCase() === username.trim().toLowerCase();
              const myResult = isUserWhite ? g.white.result : g.black.result;
              const won = myResult === 'win';
              const draw = myResult === 'agreed' || myResult === 'repetition' || myResult === 'stalemate' || myResult === 'insufficient' || myResult === '50move';

              return (
                <div
                  key={`${g.url}-${i}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-[#161512] border border-white/10 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <span
                        className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          won
                            ? 'bg-[#81b64c]/25 text-[#a3d96c]'
                            : draw
                            ? 'bg-zinc-500/25 text-zinc-300'
                            : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {won ? 'WIN' : draw ? 'DRAW' : 'LOSS'}
                      </span>
                      <span className="truncate">
                        {g.white.username} ({g.white.rating}) vs {g.black.username} ({g.black.rating})
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      {g.timeClass} • {g.endTime ? new Date(g.endTime).toLocaleDateString() : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => handleImportChessComGame(g)}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-[#81b64c]/20 hover:bg-[#81b64c] text-[#a3d96c] hover:text-[#141310] font-bold text-xs px-3.5 py-2 transition shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" /> Review
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* PGN & FEN Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* PGN Paste / Upload */}
        <section className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#81b64c]" />
              <h2 className="text-base font-bold text-white">Paste or Upload PGN</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleLoadSampleDiscoveredCheckPgn}
                className="text-[11px] text-[#a3d96c] hover:underline"
              >
                Load sample game
              </button>
              <label className="cursor-pointer text-[11px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 flex items-center gap-1">
                <Upload className="w-3 h-3" /> .pgn
                <input type="file" accept=".pgn,.txt" className="hidden" onChange={handlePgnFileUpload} />
              </label>
            </div>
          </div>

          <textarea
            rows={6}
            value={pgnText}
            onChange={(e) => setPgnText(e.target.value)}
            placeholder="1. e4 e5 2. Nf3 Nc6 3. Bc4 ..."
            className="w-full rounded-xl bg-[#141310] border border-white/15 p-3 text-xs font-mono text-zinc-200 focus:outline-none focus:border-[#81b64c]"
          />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span>Your perspective:</span>
              <button
                onClick={() => setPgnUserSide('w')}
                className={`px-2.5 py-1 rounded ${
                  pgnUserSide === 'w' ? 'bg-white/20 text-white font-bold' : 'bg-white/5 text-zinc-400'
                }`}
              >
                White
              </button>
              <button
                onClick={() => setPgnUserSide('b')}
                className={`px-2.5 py-1 rounded ${
                  pgnUserSide === 'b' ? 'bg-white/20 text-white font-bold' : 'bg-white/5 text-zinc-400'
                }`}
              >
                Black
              </button>
            </div>

            <button
              onClick={handleImportPgn}
              className="flex items-center gap-1.5 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-bold text-xs px-4 py-2.5 transition"
            >
              <Sparkles className="w-3.5 h-3.5" /> Review PGN
            </button>
          </div>
          {pgnError && <p className="text-xs text-red-300">{pgnError}</p>}
        </section>

        {/* FEN Position */}
        <section className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <h2 className="text-base font-bold text-white">Practice from a FEN Position</h2>
            <p className="text-xs text-zinc-400">
              Paste any FEN position to play it out against a Chessley bot with live Coach feedback.
            </p>
            <input
              type="text"
              value={fenText}
              onChange={(e) => setFenText(e.target.value)}
              placeholder="r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
              className="w-full rounded-xl bg-[#141310] border border-white/15 px-3.5 py-2.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-[#81b64c]"
            />
            {fenError && <p className="text-xs text-red-300">{fenError}</p>}
          </div>

          <div className="flex justify-end pt-2">
            <button
              onClick={handlePlayFromFen}
              disabled={!fenText.trim()}
              className="flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white font-bold text-xs px-4 py-2.5 transition"
            >
              <Play className="w-3.5 h-3.5" /> Play Position vs Bot
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
