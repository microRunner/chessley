import React, { useMemo, useState } from 'react';
import { Brain, History, Trash2 } from 'lucide-react';
import type { GameRecord, GameSource } from '../../shared/types';
import { storage } from '../storage/db';

interface HistoryPageProps {
  games: GameRecord[];
  onRefresh: () => void;
  onOpenReview: (game: GameRecord) => void;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({
  games,
  onRefresh,
  onOpenReview,
}) => {
  const [sourceFilter, setSourceFilter] = useState<'all' | GameSource>('all');

  const filtered = useMemo(() => {
    if (sourceFilter === 'all') return games;
    return games.filter((g) => g.source === sourceFilter);
  }, [games, sourceFilter]);

  const handleDelete = async (id: string) => {
    await storage.deleteGame(id);
    onRefresh();
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <History className="w-5 h-5 text-[#81b64c]" />
            Game History
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            All games and cached AI reviews are stored locally in your browser (IndexedDB).
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {(['all', 'bot', 'friend', 'chesscom', 'pgn'] as const).map((src) => (
            <button
              key={src}
              onClick={() => setSourceFilter(src)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase border transition ${
                sourceFilter === src
                  ? 'bg-white/15 border-white/30 text-white'
                  : 'bg-[#1e1d19] border-white/10 text-zinc-400 hover:text-white'
              }`}
            >
              {src}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-10 text-center text-sm text-zinc-400">
          No games saved yet. Play a bot or import a Chess.com / PGN game!
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((g) => {
            const myAcc = g.userSide === 'w' ? g.whiteAccuracy : g.blackAccuracy;
            const userWon =
              (g.result === '1-0' && g.userSide === 'w') ||
              (g.result === '0-1' && g.userSide === 'b');
            const isDraw = g.result === '1/2-1/2';

            return (
              <div
                key={g.id}
                className="rounded-2xl border border-white/10 bg-[#1e1d19] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                        userWon
                          ? 'bg-[#81b64c]/25 text-[#a3d96c]'
                          : isDraw
                          ? 'bg-zinc-500/25 text-zinc-300'
                          : 'bg-red-500/20 text-red-300'
                      }`}
                    >
                      {g.result}
                    </span>
                    <span className="text-sm font-bold text-white truncate">
                      {g.whiteName} {g.whiteElo ? `(${g.whiteElo})` : ''} vs {g.blackName}{' '}
                      {g.blackElo ? `(${g.blackElo})` : ''}
                    </span>
                    <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-white/10 text-zinc-400">
                      {g.source}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 flex items-center gap-2 flex-wrap">
                    <span>{new Date(g.createdAt).toLocaleString()}</span>
                    {g.openingName && <span>• {g.openingName}</span>}
                    {myAcc !== undefined && (
                      <span className="text-[#a3d96c] font-semibold">
                        • Your Accuracy: {myAcc.toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => onOpenReview(g)}
                    className="flex items-center gap-1.5 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-bold text-xs px-4 py-2 transition"
                  >
                    <Brain className="w-3.5 h-3.5" /> Open Review
                  </button>
                  <button
                    onClick={() => handleDelete(g.id)}
                    className="p-2 rounded-xl bg-white/5 hover:bg-red-500/20 text-zinc-400 hover:text-red-300 transition"
                    title="Delete game"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
