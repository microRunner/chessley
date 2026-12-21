import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import {
  Brain,
  CheckCircle2,
  Clock,
  Flag,
  Lightbulb,
  Play,
  RotateCcw,
  Sparkles,
  Swords,
  Undo2,
  AlertTriangle,
} from 'lucide-react';
import type {
  AppSettings,
  BoardArrow,
  BotStats,
  GameRecord,
  Side,
} from '../../shared/types';
import { BOT_ROSTER, type BotProfile } from '../engine/bots';
import { stockfish } from '../engine/stockfishWorker';
import { evalToWhiteWinProb, formatEvalLabel } from '../engine/analyzer';
import { analyzeMoveTactics } from '../engine/tactics';
import { BoardWithBadge } from '../components/BoardWithBadge';
import { EvalBar } from '../components/EvalBar';
import { playChessSound } from '../utils/sound';
import { storage } from '../storage/db';
import { api, resolveActiveModel } from '../utils/api';

type PlayMode = 'challenge' | 'assisted' | 'coach';

interface TimeControlOption {
  label: string;
  initialSec: number; // 0 = unlimited
  incrementSec: number;
}

const TIME_CONTROLS: TimeControlOption[] = [
  { label: 'Unlimited', initialSec: 0, incrementSec: 0 },
  { label: '5 | 0', initialSec: 300, incrementSec: 0 },
  { label: '10 | 0', initialSec: 600, incrementSec: 0 },
  { label: '15 | 10', initialSec: 900, incrementSec: 10 },
];

interface LiveCoachAlert {
  severity: 'blunder' | 'miss' | 'good';
  title: string;
  body: string;
  bestMoveSan: string;
  bestMoveUci: string;
  fenBefore: string;
  fenAfter: string;
  playedSan: string;
  bestLineSan: string[];
  refutationLineSan: string[];
  evalBefore: string;
  evalAfter: string;
  aiText?: string;
}

interface PlayBotsPageProps {
  settings: AppSettings;
  botStats: Record<string, BotStats>;
  onBotStatsChange: () => void;
  onReviewGame: (game: GameRecord) => void;
  initialFen?: string | null;
  onClearInitialFen?: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export const PlayBotsPage: React.FC<PlayBotsPageProps> = ({
  settings,
  botStats,
  onBotStatsChange,
  onReviewGame,
  initialFen,
  onClearInitialFen,
}) => {
  const [selectedBot, setSelectedBot] = useState<BotProfile>(
    BOT_ROSTER.find((b) => b.id === 'mateo-1350') || BOT_ROSTER[4]
  );
  const [playMode, setPlayMode] = useState<PlayMode>('coach');
  const [sidePref, setSidePref] = useState<'w' | 'b' | 'random'>('w');
  const [timeControlIdx, setTimeControlIdx] = useState<number>(0);

  // Active game state
  const [inGame, setInGame] = useState(false);
  const [userSide, setUserSide] = useState<Side>('w');
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [startFen, setStartFen] = useState<string | undefined>(undefined);
  const chessRef = useRef<Chess>(new Chess());
  const liveMoveListRef = useRef<HTMLDivElement | null>(null);
  const [fen, setFen] = useState(chessRef.current.fen());
  const [sanHistory, setSanHistory] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [botThinking, setBotThinking] = useState(false);
  const [hintArrows, setHintArrows] = useState<BoardArrow[]>([]);
  const [liveEval, setLiveEval] = useState<{ cp: number; mate: number | null }>({ cp: 15, mate: null });
  const [coachAlert, setCoachAlert] = useState<LiveCoachAlert | null>(null);
  const [askingAi, setAskingAi] = useState(false);
  const [gameOverInfo, setGameOverInfo] = useState<{
    result: '1-0' | '0-1' | '1/2-1/2';
    reason: string;
    savedGame: GameRecord;
  } | null>(null);

  // Clocks
  const [whiteClock, setWhiteClock] = useState(0);
  const [blackClock, setBlackClock] = useState(0);
  const activeTimeControl = TIME_CONTROLS[timeControlIdx];

  const groupedBots = useMemo(() => {
    const tiers: Array<{ tier: BotProfile['tier']; range: string }> = [
      { tier: 'Beginner', range: '~450–700 Elo' },
      { tier: 'Club', range: '~950–1100 Elo' },
      { tier: 'Intermediate', range: '~1250–1550 Elo' },
      { tier: 'Advanced', range: '~1700–2200 Elo' },
    ];
    return tiers.map(({ tier, range }) => ({
      tier,
      range,
      bots: BOT_ROSTER.filter((b) => b.tier === tier),
    }));
  }, []);

  // Auto-scroll live game move list to newest move
  useEffect(() => {
    const el = liveMoveListRef.current;
    if (el) {
      if (typeof el.scrollTo === 'function') {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [sanHistory.length]);

  // Clock ticker
  useEffect(() => {
    if (!inGame || gameOverInfo || activeTimeControl.initialSec === 0) return;
    const interval = setInterval(() => {
      const turn = chessRef.current.turn();
      if (turn === 'w') {
        setWhiteClock((prev) => {
          if (prev <= 1) {
            finalizeGame('0-1', 'White ran out of time');
            return 0;
          }
          return prev - 1;
        });
      } else {
        setBlackClock((prev) => {
          if (prev <= 1) {
            finalizeGame('1-0', 'Black ran out of time');
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inGame, gameOverInfo, activeTimeControl.initialSec]);

  const startGame = (customFen?: string) => {
    const actualSide: Side =
      sidePref === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : sidePref;
    const game = new Chess(customFen || undefined);
    chessRef.current = game;
    setStartFen(customFen || undefined);
    setFen(game.fen());
    setUserSide(actualSide);
    setOrientation(actualSide === 'w' ? 'white' : 'black');
    setSanHistory([]);
    setLastMove(null);
    setHintArrows([]);
    setCoachAlert(null);
    setGameOverInfo(null);
    setLiveEval({ cp: 15, mate: null });
    setWhiteClock(activeTimeControl.initialSec);
    setBlackClock(activeTimeControl.initialSec);
    setInGame(true);

    if (game.turn() !== actualSide) {
      triggerBotMove(game, []);
    }
  };

  useEffect(() => {
    if (initialFen) {
      startGame(initialFen);
      onClearInitialFen?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFen]);

  const finalizeGame = async (result: '1-0' | '0-1' | '1/2-1/2', reason: string) => {
    if (gameOverInfo) return;
    playChessSound('gameEnd');

    const chess = chessRef.current;
    chess.header(
      'Event',
      `Chessley vs ${selectedBot.name} (${selectedBot.elo})`,
      'White',
      userSide === 'w' ? 'You' : `${selectedBot.name} (Bot)`,
      'Black',
      userSide === 'b' ? 'You' : `${selectedBot.name} (Bot)`,
      'Result',
      result
    );

    const record: GameRecord = {
      id: `game-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      source: startFen ? 'fen' : 'bot',
      createdAt: Date.now(),
      whiteName: userSide === 'w' ? 'You' : selectedBot.name,
      blackName: userSide === 'b' ? 'You' : selectedBot.name,
      whiteElo: userSide === 'w' ? undefined : selectedBot.elo,
      blackElo: userSide === 'b' ? undefined : selectedBot.elo,
      userSide,
      result,
      termination: reason,
      timeControl: activeTimeControl.label,
      botId: selectedBot.id,
      pgn: chess.pgn(),
      startFen,
    };

    await storage.saveGame(record);
    const outcome: 'win' | 'draw' | 'loss' =
      result === '1/2-1/2'
        ? 'draw'
        : (result === '1-0' && userSide === 'w') || (result === '0-1' && userSide === 'b')
        ? 'win'
        : 'loss';
    await storage.recordBotResult(selectedBot.id, outcome);
    onBotStatsChange();

    setGameOverInfo({ result, reason, savedGame: record });
  };

  const checkGameOver = (chess: Chess): boolean => {
    if (!chess.isGameOver()) return false;
    if (chess.isCheckmate()) {
      const winner: '1-0' | '0-1' = chess.turn() === 'w' ? '0-1' : '1-0';
      finalizeGame(winner, 'Checkmate');
      return true;
    }
    if (chess.isStalemate()) {
      finalizeGame('1/2-1/2', 'Stalemate');
      return true;
    }
    if (chess.isThreefoldRepetition()) {
      finalizeGame('1/2-1/2', 'Threefold repetition');
      return true;
    }
    if (chess.isInsufficientMaterial()) {
      finalizeGame('1/2-1/2', 'Insufficient material');
      return true;
    }
    finalizeGame('1/2-1/2', 'Draw');
    return true;
  };

  const triggerBotMove = async (chess: Chess, history: string[]) => {
    if (chess.isGameOver()) return;
    setBotThinking(true);
    try {
      const startTime = Date.now();
      const uci = await stockfish.getBotMove(chess.fen(), history, selectedBot);
      const elapsed = Date.now() - startTime;
      if (elapsed < 380) {
        await new Promise((r) => setTimeout(r, 380 - elapsed));
      }
      if (!uci || chess.isGameOver()) return;

      const mv = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci.length > 4 ? (uci[4] as PieceSymbol) : undefined,
      });
      if (!mv) return;

      if (activeTimeControl.incrementSec > 0) {
        if (mv.color === 'w') setWhiteClock((c) => c + activeTimeControl.incrementSec);
        else setBlackClock((c) => c + activeTimeControl.incrementSec);
      }

      if (chess.inCheck()) playChessSound('check');
      else if (mv.captured) playChessSound('capture');
      else if (mv.san.startsWith('O-O')) playChessSound('castle');
      else playChessSound('move');

      setFen(chess.fen());
      setLastMove({ from: mv.from, to: mv.to });
      setSanHistory(chess.history());
      setHintArrows([]);

      if (!checkGameOver(chess) && playMode === 'coach') {
        stockfish
          .evaluatePosition(chess.fen(), 10, 1)
          .then((res) => {
            const top = res.lines[0];
            if (top) setLiveEval({ cp: top.cp ?? 0, mate: top.mate });
          })
          .catch(() => {});
      }
    } finally {
      setBotThinking(false);
    }
  };

  const evaluateLiveCoachAlert = async (
    fenBefore: string,
    fenAfter: string,
    playedUci: string,
    playedSan: string
  ) => {
    try {
      const [beforeRes, afterRes] = await Promise.all([
        stockfish.evaluatePosition(fenBefore, 10, 1),
        stockfish.evaluatePosition(fenAfter, 10, 1),
      ]);
      const bLine = beforeRes.lines[0];
      const aLine = afterRes.lines[0];
      const cpBefore = bLine?.cp ?? 0;
      const mateBefore = bLine?.mate ?? null;
      const cpAfter = aLine?.cp ?? 0;
      const mateAfter = aLine?.mate ?? null;
      setLiveEval({ cp: cpAfter, mate: mateAfter });

      const wpBeforeW = evalToWhiteWinProb(cpBefore, mateBefore);
      const wpAfterW = evalToWhiteWinProb(cpAfter, mateAfter);
      const moverBefore = userSide === 'w' ? wpBeforeW : 100 - wpBeforeW;
      const moverAfter = userSide === 'w' ? wpAfterW : 100 - wpAfterW;
      const drop = Math.max(0, moverBefore - moverAfter);

      const bestMoveUci = bLine?.pvUci[0] || beforeRes.bestMove || playedUci;
      const bestMoveSan = bLine?.pvSan[0] || playedSan;

      if (drop >= 14 && bestMoveUci !== playedUci) {
        const isMiss = moverBefore >= 68 && moverAfter >= 45;
        const { motifs, fallbackExplanation } = analyzeMoveTactics({
          fenBefore,
          fenAfter,
          playedUci,
          playedSan,
          bestMoveUci,
          bestMoveSan,
          refutationFirstUci: aLine?.pvUci[0],
          refutationFirstSan: aLine?.pvSan[0],
          side: userSide,
          classification: isMiss ? 'miss' : 'blunder',
          mateBefore,
          mateAfter,
          winProbDrop: drop,
        });

        const primaryMotif = motifs[0];
        setCoachAlert({
          severity: isMiss ? 'miss' : 'blunder',
          title: primaryMotif
            ? primaryMotif.isMissed
              ? `Missed ${primaryMotif.label}!`
              : `${primaryMotif.label}`
            : isMiss
            ? 'Missed Opportunity!'
            : 'Watch Out — Blunder!',
          body: fallbackExplanation,
          bestMoveSan,
          bestMoveUci,
          fenBefore,
          fenAfter,
          playedSan,
          bestLineSan: bLine?.pvSan || [bestMoveSan],
          refutationLineSan: aLine?.pvSan || [],
          evalBefore: formatEvalLabel(cpBefore, mateBefore),
          evalAfter: formatEvalLabel(cpAfter, mateAfter),
        });
      } else {
        setCoachAlert(null);
      }
    } catch {
      // ignore cancelled live check
    }
  };

  const handleUserMove = (from: string, to: string, promotion = 'q'): boolean => {
    const chess = chessRef.current;
    if (botThinking || gameOverInfo || chess.turn() !== userSide) return false;

    const fenBefore = chess.fen();
    let mv: ReturnType<Chess['move']>;
    try {
      mv = chess.move({
        from: from as Square,
        to: to as Square,
        promotion: promotion as PieceSymbol,
      });
    } catch {
      return false;
    }
    if (!mv) return false;

    if (activeTimeControl.incrementSec > 0) {
      if (mv.color === 'w') setWhiteClock((c) => c + activeTimeControl.incrementSec);
      else setBlackClock((c) => c + activeTimeControl.incrementSec);
    }

    if (chess.inCheck()) playChessSound('check');
    else if (mv.promotion) playChessSound('promote');
    else if (mv.captured) playChessSound('capture');
    else if (mv.san.startsWith('O-O')) playChessSound('castle');
    else playChessSound('move');

    const fenAfter = chess.fen();
    const history = chess.history();
    setFen(fenAfter);
    setLastMove({ from: mv.from, to: mv.to });
    setSanHistory(history);
    setHintArrows([]);
    setCoachAlert(null);

    if (checkGameOver(chess)) return true;

    triggerBotMove(chess, history);

    if (playMode === 'coach') {
      const playedUci = `${mv.from}${mv.to}${mv.promotion || ''}`;
      evaluateLiveCoachAlert(fenBefore, fenAfter, playedUci, mv.san);
    }
    return true;
  };

  const handleTakeback = () => {
    if (playMode === 'challenge' || botThinking || gameOverInfo) return;
    const chess = chessRef.current;
    if (chess.history().length === 0) return;

    // Undo back to user's turn
    chess.undo();
    if (chess.turn() !== userSide && chess.history().length > 0) {
      chess.undo();
    }
    setFen(chess.fen());
    setSanHistory(chess.history());
    setLastMove(null);
    setHintArrows([]);
    setCoachAlert(null);
  };

  const handleHint = async () => {
    if (playMode === 'challenge' || botThinking || gameOverInfo) return;
    const chess = chessRef.current;
    if (chess.turn() !== userSide) return;
    try {
      const res = await stockfish.evaluatePosition(chess.fen(), 12, 1);
      const bm = res.lines[0]?.pvUci[0] || res.bestMove;
      if (bm && bm.length >= 4) {
        setHintArrows([{ from: bm.slice(0, 2), to: bm.slice(2, 4), color: '#81b64c' }]);
      }
    } catch {
      // ignore
    }
  };

  const handleAskLiveAi = async () => {
    if (!coachAlert || askingAi) return;
    setAskingAi(true);
    try {
      const resp = await api.explainMove(
        {
          provider: settings.provider,
          model: resolveActiveModel(settings),
          playerSkillBand: settings.playerSkillBand,
          move: {
            ply: sanHistory.length,
            moveNumber: Math.ceil(sanHistory.length / 2),
            side: userSide,
            userSide,
            fenBefore: coachAlert.fenBefore,
            fenAfter: coachAlert.fenAfter,
            playedSan: coachAlert.playedSan,
            bestMoveSan: coachAlert.bestMoveSan,
            bestLineSan: coachAlert.bestLineSan,
            refutationLineSan: coachAlert.refutationLineSan,
            evalBefore: coachAlert.evalBefore,
            evalAfter: coachAlert.evalAfter,
            classification: coachAlert.severity === 'miss' ? 'miss' : 'blunder',
            motifs: [],
          },
        },
        settings
      );
      setCoachAlert((prev) =>
        prev ? { ...prev, aiText: `${resp.headline} — ${resp.explanation} ${resp.takeaway}` } : null
      );
    } catch (err) {
      setCoachAlert((prev) =>
        prev
          ? { ...prev, aiText: err instanceof Error ? err.message : 'AI Coach unavailable.' }
          : null
      );
    } finally {
      setAskingAi(false);
    }
  };

  // --- LOBBY VIEW ---
  if (!inGame) {
    return (
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Bot Roster */}
        <div className="lg:col-span-8 space-y-5">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Swords className="w-5 h-5 text-[#81b64c]" />
              Choose Your Opponent
            </h2>
            <p className="text-sm text-zinc-400 mt-0.5">
              Play rated bots tuned from 450 to 2200 Elo, then launch a full AI Game Review right after.
            </p>
          </div>

          {groupedBots.map(({ tier, range, bots }) => (
            <div key={tier} className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  {tier}
                </h3>
                <span className="text-[11px] font-medium text-zinc-500">{range}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {bots.map((bot) => {
                  const isSelected = selectedBot.id === bot.id;
                  const stats = botStats[bot.id];
                  const defeated = stats && stats.wins > 0;

                  return (
                    <button
                      key={bot.id}
                      onClick={() => setSelectedBot(bot)}
                      className={`text-left rounded-xl p-3.5 border transition flex items-start gap-3 ${
                        isSelected
                          ? 'bg-[#262521] border-[#81b64c] ring-1 ring-[#81b64c]/40'
                          : 'bg-[#1d1c19] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div
                        className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl shrink-0 border border-white/10"
                        style={{ backgroundColor: `${bot.accent}22` }}
                      >
                        {bot.avatar}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-bold text-white truncate">{bot.name}</span>
                            {defeated && (
                              <span title={`Defeated ${stats.wins}x`}>
                                <CheckCircle2 className="w-4 h-4 text-[#81b64c] shrink-0" />
                              </span>
                            )}
                          </div>
                          <span
                            className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#81b64c]/15 border border-[#81b64c]/35 text-[#c7ed9e] shrink-0"
                            title={`Approximate playing strength: ${bot.elo} Elo`}
                          >
                            ~{bot.elo} Elo
                          </span>
                        </div>
                        <div className="text-[11px] font-medium mt-0.5" style={{ color: bot.accent }}>
                          {bot.styleTag}
                        </div>
                        <p className="text-xs text-zinc-400 mt-1 line-clamp-2">{bot.bio}</p>
                        {stats && (
                          <div className="text-[11px] text-zinc-500 mt-1.5">
                            Record: {stats.wins}W - {stats.draws}D - {stats.losses}L
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Right: Match Setup Card */}
        <div className="lg:col-span-4">
          <div className="sticky top-6 rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-5 shadow-xl">
            <div className="flex items-center gap-3 pb-4 border-b border-white/10">
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center text-3xl border border-white/10"
                style={{ backgroundColor: `${selectedBot.accent}25` }}
              >
                {selectedBot.avatar}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-white">{selectedBot.name}</h3>
                  <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#81b64c]/20 border border-[#81b64c]/40 text-[#c7ed9e]">
                    ~{selectedBot.elo} Elo
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">{selectedBot.styleTag}</p>
              </div>
            </div>

            {/* Play Mode */}
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Play Mode
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'challenge', label: 'Challenge', desc: 'No help' },
                    { id: 'assisted', label: 'Assisted', desc: 'Hints + Undo' },
                    { id: 'coach', label: 'Coach', desc: 'Live Alerts' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setPlayMode(m.id)}
                    className={`rounded-lg p-2.5 border text-center transition ${
                      playMode === m.id
                        ? 'bg-[#81b64c]/20 border-[#81b64c] text-white'
                        : 'bg-[#161512] border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-bold">{m.label}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">{m.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Side Selection */}
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Play As
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'w', label: '♔ White' },
                    { id: 'random', label: '🎲 Random' },
                    { id: 'b', label: '♚ Black' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSidePref(s.id)}
                    className={`rounded-lg py-2 px-2 border text-xs font-semibold transition ${
                      sidePref === s.id
                        ? 'bg-white/15 border-white/40 text-white'
                        : 'bg-[#161512] border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Time Control */}
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Time Control
              </label>
              <div className="grid grid-cols-2 gap-2">
                {TIME_CONTROLS.map((tc, idx) => (
                  <button
                    key={tc.label}
                    onClick={() => setTimeControlIdx(idx)}
                    className={`rounded-lg py-2 px-3 border text-xs font-semibold transition ${
                      timeControlIdx === idx
                        ? 'bg-white/15 border-white/40 text-white'
                        : 'bg-[#161512] border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {tc.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={() => startGame()}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-extrabold py-3.5 text-sm shadow-lg shadow-[#81b64c]/20 transition"
            >
              <Play className="w-4 h-4 fill-current" />
              Play {selectedBot.name} (~{selectedBot.elo} Elo)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- ACTIVE GAME VIEW ---
  const movePairs: Array<{ num: number; w: string; b?: string }> = [];
  for (let i = 0; i < sanHistory.length; i += 2) {
    movePairs.push({ num: Math.floor(i / 2) + 1, w: sanHistory[i], b: sanHistory[i + 1] });
  }

  const topIsBot = (orientation === 'white' && userSide === 'w') || (orientation === 'black' && userSide === 'b');
  const topClock = orientation === 'white' ? blackClock : whiteClock;
  const bottomClock = orientation === 'white' ? whiteClock : blackClock;

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Eval Bar + Board */}
      <div className="lg:col-span-7 flex flex-col gap-2.5">
        {/* Top Player Strip */}
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1e1d19] border border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">{topIsBot ? selectedBot.avatar : '🧑'}</span>
            <div>
              <div className="text-sm font-bold text-white flex items-center gap-2">
                {topIsBot ? `${selectedBot.name} (~${selectedBot.elo} Elo)` : 'You'}
                {topIsBot && botThinking && (
                  <span className="text-[11px] font-normal text-[#81b64c] animate-pulse">
                    thinking...
                  </span>
                )}
              </div>
            </div>
          </div>
          {activeTimeControl.initialSec > 0 && (
            <div className="font-mono text-sm font-bold px-2.5 py-1 rounded bg-[#141310] border border-white/10 text-zinc-200">
              {formatClock(topClock)}
            </div>
          )}
        </div>

        <div className="flex gap-2.5 items-stretch">
          {playMode === 'coach' && (
            <EvalBar cp={liveEval.cp} mate={liveEval.mate} orientation={orientation} />
          )}
          <div className="flex-1 max-w-[min(580px,64vh)]">
            <BoardWithBadge
              fen={fen}
              orientation={orientation}
              themeId={settings.boardTheme}
              arePiecesDraggable={!botThinking && !gameOverInfo}
              lastMove={lastMove}
              arrows={hintArrows}
              onMoveAttempt={handleUserMove}
            />
          </div>
        </div>

        {/* Bottom Player Strip */}
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1e1d19] border border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">{topIsBot ? '🧑' : selectedBot.avatar}</span>
            <div className="text-sm font-bold text-white">
              {topIsBot ? 'You' : `${selectedBot.name} (~${selectedBot.elo} Elo)`}
            </div>
          </div>
          {activeTimeControl.initialSec > 0 && (
            <div className="font-mono text-sm font-bold px-2.5 py-1 rounded bg-[#141310] border border-white/10 text-white">
              {formatClock(bottomClock)}
            </div>
          )}
        </div>
      </div>

      {/* Right: Coach Alerts, Controls, Move List */}
      <div className="lg:col-span-5 space-y-4">
        {/* Game Over Banner */}
        {gameOverInfo && (
          <div className="rounded-2xl border border-[#81b64c]/50 bg-[#22291c] p-4 space-y-3 shadow-lg">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-wider font-bold text-[#a3d96c]">
                  Game Finished • {gameOverInfo.result}
                </div>
                <div className="text-lg font-extrabold text-white">{gameOverInfo.reason}</div>
              </div>
              <Sparkles className="w-7 h-7 text-[#81b64c]" />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => onReviewGame(gameOverInfo.savedGame)}
                className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-extrabold text-sm py-2.5 px-4 transition"
              >
                <Brain className="w-4 h-4" />
                Start AI Game Review
              </button>
              <button
                onClick={() => startGame()}
                className="rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold py-2.5 px-3.5 transition"
              >
                Rematch
              </button>
              <button
                onClick={() => setInGame(false)}
                className="rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 text-sm font-semibold py-2.5 px-3.5 transition"
              >
                Change Bot
              </button>
            </div>
          </div>
        )}

        {/* Live Coach Alert (Coach Mode only) */}
        {playMode === 'coach' && coachAlert && !gameOverInfo && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-950/30 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {coachAlert.title}
              </div>
              <button
                onClick={handleTakeback}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 transition"
              >
                Retry Move
              </button>
            </div>
            <p className="text-xs text-zinc-200 leading-relaxed">{coachAlert.body}</p>
            {coachAlert.aiText && (
              <div className="text-xs text-emerald-200 bg-black/30 rounded-lg p-2.5 border border-emerald-500/20 leading-relaxed">
                {coachAlert.aiText}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() =>
                  setHintArrows([
                    {
                      from: coachAlert.bestMoveUci.slice(0, 2),
                      to: coachAlert.bestMoveUci.slice(2, 4),
                      color: '#81b64c',
                    },
                  ])
                }
                className="text-[11px] font-semibold px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-white"
              >
                Show Better Move ({coachAlert.bestMoveSan})
              </button>
              <button
                onClick={handleAskLiveAi}
                disabled={askingAi}
                className="text-[11px] font-semibold px-2.5 py-1 rounded bg-[#81b64c]/20 hover:bg-[#81b64c]/30 text-[#a3d96c] flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                {askingAi ? 'Asking AI...' : 'Ask AI Coach'}
              </button>
            </div>
          </div>
        )}

        {/* Controls Panel */}
        <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Mode: {playMode}
            </span>
            <button
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Flip
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              onClick={handleTakeback}
              disabled={playMode === 'challenge' || botThinking || Boolean(gameOverInfo) || sanHistory.length === 0}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-[#2a2924] hover:bg-[#35332d] disabled:opacity-40 text-xs font-semibold py-2 text-zinc-200 transition"
            >
              <Undo2 className="w-3.5 h-3.5" /> Takeback
            </button>
            <button
              onClick={handleHint}
              disabled={playMode === 'challenge' || botThinking || Boolean(gameOverInfo)}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-[#2a2924] hover:bg-[#35332d] disabled:opacity-40 text-xs font-semibold py-2 text-zinc-200 transition"
            >
              <Lightbulb className="w-3.5 h-3.5 text-amber-400" /> Hint
            </button>
            <button
              onClick={() => finalizeGame(userSide === 'w' ? '0-1' : '1-0', 'Resignation')}
              disabled={Boolean(gameOverInfo)}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-40 text-xs font-semibold py-2 text-red-300 transition"
            >
              <Flag className="w-3.5 h-3.5" /> Resign
            </button>
            <button
              onClick={() => setInGame(false)}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold py-2 text-zinc-300 transition"
            >
              Lobby
            </button>
          </div>
        </div>

        {/* Move List */}
        <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
            Moves ({sanHistory.length} ply)
          </div>
          <div
            ref={liveMoveListRef}
            className="max-h-64 overflow-y-auto pr-1 space-y-1 text-sm font-mono"
          >
            {movePairs.length === 0 ? (
              <p className="text-xs text-zinc-500 font-sans py-4 text-center">
                Make your first move on the board!
              </p>
            ) : (
              movePairs.map((pair, idx) => {
                const whitePly = idx * 2 + 1;
                const blackPly = idx * 2 + 2;
                const isWhiteLatest = whitePly === sanHistory.length;
                const isBlackLatest = blackPly === sanHistory.length;
                return (
                  <div
                    key={pair.num}
                    className="grid grid-cols-12 items-center px-2 py-1 rounded odd:bg-white/[0.03]"
                  >
                    <span className="col-span-2 text-zinc-500 text-xs">{pair.num}.</span>
                    <span
                      className={`col-span-5 px-1.5 py-0.5 rounded ${
                        isWhiteLatest
                          ? 'bg-[#81b64c] text-[#141310] font-bold'
                          : 'text-zinc-100'
                      }`}
                    >
                      {pair.w}
                    </span>
                    <span
                      className={`col-span-5 px-1.5 py-0.5 rounded ${
                        isBlackLatest
                          ? 'bg-[#81b64c] text-[#141310] font-bold'
                          : 'text-zinc-300'
                      }`}
                    >
                      {pair.b || ''}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
