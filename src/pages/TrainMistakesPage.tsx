import React, { useMemo, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import {
  CheckCircle2,
  ExternalLink,
  Lightbulb,
  RotateCcw,
  Target,
  Trash2,
  Trophy,
} from 'lucide-react';
import type { AppSettings, BoardArrow, MistakeDrill } from '../../shared/types';
import { BoardWithBadge } from '../components/BoardWithBadge';
import { storage } from '../storage/db';
import { playChessSound } from '../utils/sound';
import { CLASSIFICATION_META } from '../utils/themes';

interface TrainMistakesPageProps {
  settings: AppSettings;
  drills: MistakeDrill[];
  onRefreshDrills: () => void;
  onJumpToGame: (gameId: string, ply: number) => void;
}

export const TrainMistakesPage: React.FC<TrainMistakesPageProps> = ({
  settings,
  drills,
  onRefreshDrills,
  onJumpToGame,
}) => {
  const [statusFilter, setStatusFilter] = useState<'due' | 'all' | 'mastered'>('due');
  const [motifFilter, setMotifFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'idle' | 'hint' | 'wrong' | 'solved'; text: string }>({
    kind: 'idle',
    text: '',
  });
  const [displayFen, setDisplayFen] = useState<string | null>(null);
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [usedHint, setUsedHint] = useState(false);

  const availableMotifs = useMemo(() => {
    const set = new Set<string>();
    for (const d of drills) {
      for (const m of d.motifs) set.add(m.label);
    }
    return Array.from(set).sort();
  }, [drills]);

  const filtered = useMemo(() => {
    return drills.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (motifFilter !== 'all' && !d.motifs.some((m) => m.label === motifFilter)) return false;
      return true;
    });
  }, [drills, statusFilter, motifFilter]);

  const activeDrill = useMemo(() => {
    if (selectedId) {
      const found = filtered.find((d) => d.id === selectedId);
      if (found) return found;
    }
    return filtered[0] || null;
  }, [filtered, selectedId]);

  const selectDrill = (d: MistakeDrill) => {
    setSelectedId(d.id);
    setDisplayFen(null);
    setArrows([]);
    setUsedHint(false);
    setFeedback({ kind: 'idle', text: '' });
  };

  const handleAttempt = (from: string, to: string, promotion = 'q'): boolean => {
    if (!activeDrill || feedback.kind === 'solved') return false;
    const chess = new Chess(activeDrill.fen);
    let mv: ReturnType<Chess['move']>;
    try {
      mv = chess.move({ from: from as Square, to: to as Square, promotion: promotion as PieceSymbol });
    } catch {
      return false;
    }
    if (!mv) return false;

    const playedUci = `${mv.from}${mv.to}${mv.promotion || ''}`;
    const expectedUci = activeDrill.bestMoveUci;

    if (playedUci === expectedUci || mv.san === activeDrill.bestMoveSan) {
      playChessSound('success');
      setDisplayFen(chess.fen());
      setArrows([{ from: mv.from, to: mv.to, color: '#81b64c' }]);
      setFeedback({
        kind: 'solved',
        text: `Nailed it! ${activeDrill.bestMoveSan} was the winning find. ${activeDrill.explanation}`,
      });

      const updated: MistakeDrill = {
        ...activeDrill,
        attempts: activeDrill.attempts + 1,
        solvedCount: activeDrill.solvedCount + 1,
        status: usedHint ? activeDrill.status : 'mastered',
        nextReviewAt: Date.now() + (usedHint ? 1000 * 60 * 60 * 24 : 1000 * 60 * 60 * 24 * 5),
      };
      storage.updateDrill(updated).then(onRefreshDrills);
      return true;
    }

    playChessSound('error');
    const updated: MistakeDrill = {
      ...activeDrill,
      attempts: activeDrill.attempts + 1,
      status: 'due',
    };
    storage.updateDrill(updated).then(onRefreshDrills);

    setFeedback({
      kind: 'wrong',
      text: `Not ${mv.san}. ${activeDrill.hintText}`,
    });
    return false;
  };

  const handleShowHint = () => {
    if (!activeDrill) return;
    setUsedHint(true);
    setArrows([
      {
        from: activeDrill.bestMoveUci.slice(0, 2),
        to: activeDrill.bestMoveUci.slice(2, 4),
        color: '#f59e0b',
      },
    ]);
    setFeedback({
      kind: 'hint',
      text: `Hint: ${activeDrill.hintText} Look at the piece on ${activeDrill.bestMoveUci.slice(0, 2)}.`,
    });
  };

  const handleDelete = async (id: string) => {
    await storage.deleteDrill(id);
    setSelectedId(null);
    onRefreshDrills();
  };

  const dueCount = drills.filter((d) => d.status === 'due').length;
  const masteredCount = drills.filter((d) => d.status === 'mastered').length;

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Target className="w-5 h-5 text-[#81b64c]" />
            Train Your Mistakes
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Every blunder and missed tactic from your reviewed games is saved here as a custom puzzle.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-300 font-semibold border border-amber-500/30">
            {dueCount} Due
          </span>
          <span className="px-3 py-1.5 rounded-lg bg-[#81b64c]/15 text-[#a3d96c] font-semibold border border-[#81b64c]/30">
            {masteredCount} Mastered
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(['due', 'all', 'mastered'] as const).map((s) => (
          <button
            key={s}
            onClick={() => {
              setStatusFilter(s);
              setSelectedId(null);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize border transition ${
              statusFilter === s
                ? 'bg-white/15 border-white/30 text-white'
                : 'bg-[#1e1d19] border-white/10 text-zinc-400 hover:text-white'
            }`}
          >
            {s}
          </button>
        ))}

        {availableMotifs.length > 0 && (
          <select
            value={motifFilter}
            onChange={(e) => {
              setMotifFilter(e.target.value);
              setSelectedId(null);
            }}
            className="rounded-lg bg-[#1e1d19] border border-white/15 px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-[#81b64c]"
          >
            <option value="all">All Tactical Motifs</option>
            {availableMotifs.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        )}
      </div>

      {!activeDrill ? (
        <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-10 text-center space-y-2">
          <Trophy className="w-10 h-10 text-[#81b64c] mx-auto" />
          <h3 className="text-base font-bold text-white">No drills matching this filter!</h3>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Play a bot game or import a Chess.com/PGN game and run Game Review—Chessley automatically collects your missed tactics and blunders here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Board */}
          <div className="lg:col-span-6 max-w-[540px] w-full">
            <BoardWithBadge
              fen={displayFen || activeDrill.fen}
              orientation={activeDrill.userSide === 'w' ? 'white' : 'black'}
              themeId={settings.boardTheme}
              arePiecesDraggable={feedback.kind !== 'solved'}
              arrows={arrows}
              onMoveAttempt={handleAttempt}
            />
          </div>

          {/* Right Panel: Active Drill Prompt + Queue */}
          <div className="lg:col-span-6 space-y-4">
            <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                        CLASSIFICATION_META[activeDrill.classification].bgClass
                      } ${CLASSIFICATION_META[activeDrill.classification].textClass} ${
                        CLASSIFICATION_META[activeDrill.classification].borderClass
                      }`}
                    >
                      In game you played {activeDrill.playedSan} ({CLASSIFICATION_META[activeDrill.classification].label})
                    </span>
                    {activeDrill.motifs.map((m) => (
                      <span
                        key={m.label}
                        className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      >
                        {m.label}
                      </span>
                    ))}
                  </div>
                  <h3 className="text-base font-bold text-white mt-2">
                    Find the best move for {activeDrill.userSide === 'w' ? 'White' : 'Black'}
                  </h3>
                </div>
                <button
                  onClick={() => onJumpToGame(activeDrill.gameId, activeDrill.ply)}
                  className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 shrink-0"
                  title="Open original game at this move"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Game
                </button>
              </div>

              {feedback.kind !== 'idle' && (
                <div
                  className={`rounded-xl p-3.5 text-xs leading-relaxed border ${
                    feedback.kind === 'solved'
                      ? 'bg-[#81b64c]/15 border-[#81b64c]/40 text-[#c9f0a1]'
                      : feedback.kind === 'hint'
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                      : 'bg-red-500/15 border-red-500/35 text-red-200'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={handleShowHint}
                  disabled={feedback.kind === 'solved'}
                  className="flex items-center gap-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 text-amber-300 font-semibold text-xs px-3.5 py-2 transition"
                >
                  <Lightbulb className="w-3.5 h-3.5" /> Hint
                </button>
                <button
                  onClick={() => selectDrill(activeDrill)}
                  className="flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 font-semibold text-xs px-3.5 py-2 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </button>
                {feedback.kind === 'solved' && filtered.length > 1 && (
                  <button
                    onClick={() => {
                      const idx = filtered.findIndex((d) => d.id === activeDrill.id);
                      const next = filtered[(idx + 1) % filtered.length];
                      if (next) selectDrill(next);
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-bold text-xs px-4 py-2 transition"
                  >
                    Next Puzzle →
                  </button>
                )}
              </div>
            </div>

            {/* Drill Queue List */}
            <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Queue ({filtered.length})
              </div>
              <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                {filtered.map((d) => {
                  const isCurrent = d.id === activeDrill.id;
                  return (
                    <div
                      key={d.id}
                      onClick={() => selectDrill(d)}
                      className={`cursor-pointer rounded-xl px-3 py-2 border flex items-center justify-between gap-2 transition ${
                        isCurrent
                          ? 'bg-[#2a2924] border-[#81b64c]'
                          : 'bg-[#161512] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white flex items-center gap-1.5">
                          {d.status === 'mastered' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#81b64c] shrink-0" />
                          )}
                          <span className="truncate">
                            Move {Math.ceil(d.ply / 2)}: Played {d.playedSan}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {d.motifs[0]?.label || CLASSIFICATION_META[d.classification].label}
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(d.id);
                        }}
                        className="p-1 text-zinc-500 hover:text-red-400"
                        title="Remove drill"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
