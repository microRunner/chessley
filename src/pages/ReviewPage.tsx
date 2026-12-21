import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import {
  ArrowLeft,
  Brain,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Compass,
  FastForward,
  HelpCircle,
  Loader2,
  MessageCircle,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import type {
  AnalyzedMove,
  AppSettings,
  BoardArrow,
  CoachChatMessage,
  CoachComment,
  CoachMovePayload,
  GameAnalysis,
  GameRecord,
  MoveClassification,
} from '../../shared/types';
import { analyzeGame, evalToWhiteWinProb, formatEvalLabel } from '../engine/analyzer';
import { stockfish } from '../engine/stockfishWorker';
import { detectMotifsForMove } from '../engine/tactics';
import { storage } from '../storage/db';
import { api, resolveActiveModel } from '../utils/api';
import { CLASSIFICATION_META } from '../utils/themes';
import { playChessSound } from '../utils/sound';
import { BoardWithBadge } from '../components/BoardWithBadge';
import { EvalBar } from '../components/EvalBar';
import { AdvantageChart } from '../components/AdvantageChart';

interface ReviewPageProps {
  game: GameRecord | null;
  initialPly?: number | null;
  settings: AppSettings;
  onDrillsUpdated: () => void;
  onGoBack: () => void;
}

function buildMovePayload(m: AnalyzedMove, userSide: 'w' | 'b'): CoachMovePayload {
  return {
    ply: m.ply,
    moveNumber: m.moveNumber,
    side: m.side,
    userSide,
    fenBefore: m.fenBefore,
    fenAfter: m.fenAfter,
    playedSan: m.san,
    bestMoveSan: m.bestMoveSan,
    bestLineSan: m.bestLineSan,
    refutationLineSan: m.refutationLineSan,
    evalBefore: formatEvalLabel(m.evalBeforeCp, m.mateBefore),
    evalAfter: formatEvalLabel(m.evalAfterCp, m.mateAfter),
    classification: m.classification,
    openingName: m.openingName,
    motifs: m.motifs.map((mt) => ({
      type: mt.type,
      label: mt.label,
      summary: mt.summary,
      isMissed: mt.isMissed,
    })),
  };
}

export const ReviewPage: React.FC<ReviewPageProps> = ({
  game,
  initialPly,
  settings,
  onDrillsUpdated,
  onGoBack,
}) => {
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 1, text: '' });
  const [currentPly, setCurrentPly] = useState(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [keyMomentsOnly, setKeyMomentsOnly] = useState(false);
  const [rightTab, setRightTab] = useState<'coach' | 'summary'>('coach');

  // Coach comments cache keyed by ply
  const [coachComments, setCoachComments] = useState<Record<number, CoachComment>>({});
  const [loadingCoach, setLoadingCoach] = useState(false);
  const [coachError, setCoachError] = useState('');

  // Show Line preview state
  const [linePreview, setLinePreview] = useState<{
    title: string;
    fens: string[];
    movesSan: string[];
    movesUci: string[];
    step: number;
  } | null>(null);

  // Retry Mistake state
  const [retryMode, setRetryMode] = useState<{
    active: boolean;
    status: 'waiting' | 'wrong' | 'solved';
    message: string;
    fen: string;
  } | null>(null);

  // Interactive "What if?" exploration state
  const [whatIfMode, setWhatIfMode] = useState(false);
  const [whatIfResult, setWhatIfResult] = useState<{
    candidateSan: string;
    candidateUci: string;
    fenAfter: string;
    evalCandidate: string;
    candidateLineSan: string[];
    aiHeadline?: string;
    aiExplanation?: string;
    aiTakeaway?: string;
    loadingEval: boolean;
    loadingAi: boolean;
  } | null>(null);

  // Follow-up Coach Chat state (persisted per ply in-session)
  const [chatByPly, setChatByPly] = useState<Record<number, CoachChatMessage[]>>({});
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const moveListRef = useRef<HTMLDivElement | null>(null);

  const runBatchCoach = useCallback(
    async (
      g: GameRecord,
      an: GameAnalysis,
      existingComments: Record<number, CoachComment>
    ) => {
      const reviewBoth = Boolean(g.reviewBothSides || g.source === 'friend');
      const keyMoves = an.moves
        .filter((m) => (reviewBoth || m.side === g.userSide) && m.isKeyMoment && !existingComments[m.ply])
        // Prioritize biggest blunders, missed tactics, and brilliant moves first
        .sort((a, b) => {
          const score = (m: AnalyzedMove) =>
            (m.classification === 'blunder' || m.classification === 'miss' ? 5 : 0) +
            (m.classification === 'brilliant' || m.classification === 'great' ? 3 : 0) +
            (m.motifs.some((mt) => mt.type === 'discovered_check' || mt.type === 'missed_mate') ? 4 : 0);
          return score(b) - score(a);
        })
        .slice(0, 12);

      if (keyMoves.length === 0) return;

      setLoadingCoach(true);
      setCoachError('');
      try {
        const resp = await api.explainKeyMomentsBatch(
          {
            provider: settings.provider,
            model: resolveActiveModel(settings),
            playerSkillBand: settings.playerSkillBand,
            moves: keyMoves.map((m) => buildMovePayload(m, g.userSide)),
          },
          settings
        );

        const nextMap = { ...existingComments };
        for (const item of resp.items) {
          const comment: CoachComment = {
            gameId: g.id,
            ply: item.ply,
            headline: item.headline,
            explanation: item.explanation,
            takeaway: item.takeaway,
            provider: resp.provider,
            model: resp.model,
            createdAt: Date.now(),
          };
          nextMap[item.ply] = comment;
          await storage.saveCoachComment(comment);
        }
        setCoachComments(nextMap);
      } catch (err) {
        setCoachError(err instanceof Error ? err.message : 'AI Coach unavailable.');
      } finally {
        setLoadingCoach(false);
      }
    },
    [settings]
  );

  const runAnalysis = useCallback(
    async (g: GameRecord, force = false) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setLinePreview(null);
      setRetryMode(null);
      setWhatIfMode(false);
      setWhatIfResult(null);
      setChatByPly({});
      setChatInput('');
      setChatError('');
      setCoachError('');
      setOrientation(g.userSide === 'w' ? 'white' : 'black');

      if (!force) {
        const cached = await storage.getAnalysis(g.id);
        if (cached) {
          setAnalysis(cached);
          const comments = await storage.getCoachCommentsForGame(g.id);
          setCoachComments(comments);
          const startPly =
            initialPly && initialPly >= 1 && initialPly <= cached.moves.length
              ? initialPly
              : cached.moves.find((m) => m.isKeyMoment && m.side === g.userSide)?.ply ||
                Math.min(1, cached.moves.length);
          setCurrentPly(startPly);
          return;
        }
      }

      setAnalyzing(true);
      setAnalysis(null);
      setProgress({ current: 0, total: 1, text: 'Starting Stockfish WASM...' });

      try {
        const { analysis: freshAnalysis, drills } = await analyzeGame({
          game: g,
          depthPreset: settings.analysisDepth,
          onProgress: (current, total, text) => setProgress({ current, total, text }),
          signal: ctrl.signal,
        });

        await storage.saveAnalysis(freshAnalysis);
        await storage.saveDrills(drills);
        onDrillsUpdated();

        setAnalysis(freshAnalysis);
        const existingComments = await storage.getCoachCommentsForGame(g.id);
        setCoachComments(existingComments);

        const startPly =
          initialPly && initialPly >= 1 && initialPly <= freshAnalysis.moves.length
            ? initialPly
            : freshAnalysis.moves.find((m) => m.isKeyMoment && m.side === g.userSide)?.ply ||
              Math.min(1, freshAnalysis.moves.length);
        setCurrentPly(startPly);
        setAnalyzing(false);

        // Kick off batched LLM coach for Key Moments in background
        runBatchCoach(g, freshAnalysis, existingComments);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setCoachError(err instanceof Error ? err.message : 'Analysis failed.');
        }
        setAnalyzing(false);
      }
    },
    [initialPly, onDrillsUpdated, runBatchCoach, settings.analysisDepth]
  );

  useEffect(() => {
    if (!game) return;
    runAnalysis(game, false);
    return () => {
      abortRef.current?.abort();
      stockfish.stopCurrent();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.id]);

  const currentMove: AnalyzedMove | null = useMemo(() => {
    if (!analysis || currentPly <= 0) return null;
    return analysis.moves[currentPly - 1] || null;
  }, [analysis, currentPly]);

  const reviewBothSides = Boolean(game?.reviewBothSides || game?.source === 'friend');

  const keyMomentPlies = useMemo(() => {
    if (!analysis || !game) return [];
    return analysis.moves
      .filter((m) => (reviewBothSides || m.side === game.userSide) && m.isKeyMoment)
      .map((m) => m.ply);
  }, [analysis, game, reviewBothSides]);

  const goToPly = useCallback(
    (ply: number) => {
      if (!analysis) return;
      const clamped = Math.max(0, Math.min(analysis.moves.length, ply));
      setCurrentPly(clamped);
      setLinePreview(null);
      setRetryMode(null);
      setWhatIfResult(null);
      setChatError('');
      playChessSound('move');
    },
    [analysis]
  );

  const stepNext = useCallback(() => {
    if (!analysis) return;
    if (keyMomentsOnly && keyMomentPlies.length > 0) {
      const next = keyMomentPlies.find((p) => p > currentPly);
      if (next !== undefined) goToPly(next);
    } else {
      goToPly(currentPly + 1);
    }
  }, [analysis, currentPly, goToPly, keyMomentPlies, keyMomentsOnly]);

  const stepPrev = useCallback(() => {
    if (!analysis) return;
    if (keyMomentsOnly && keyMomentPlies.length > 0) {
      const prev = [...keyMomentPlies].reverse().find((p) => p < currentPly);
      if (prev !== undefined) goToPly(prev);
    } else {
      goToPly(currentPly - 1);
    }
  }, [analysis, currentPly, goToPly, keyMomentPlies, keyMomentsOnly]);

  // Auto-scroll Move List container to keep the active move centered and visible
  useEffect(() => {
    const container = moveListRef.current;
    if (!container || currentPly <= 0) return;
    const activeEl = container.querySelector(`[data-ply="${currentPly}"]`) as HTMLElement | null;
    if (!activeEl) return;
    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    const targetTop =
      container.scrollTop +
      (activeRect.top - containerRect.top) -
      container.clientHeight / 2 +
      activeRect.height / 2;
    const clampedTop = Math.max(0, targetTop);
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: clampedTop, behavior: 'smooth' });
    } else {
      container.scrollTop = clampedTop;
    }
  }, [currentPly, rightTab, analysis]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (linePreview) {
          setLinePreview((p) =>
            p ? { ...p, step: Math.min(p.fens.length - 1, p.step + 1) } : null
          );
        } else {
          stepNext();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (linePreview) {
          setLinePreview((p) => (p ? { ...p, step: Math.max(0, p.step - 1) } : null));
        } else {
          stepPrev();
        }
      } else if (e.key === 'Home') {
        goToPly(0);
      } else if (e.key === 'End' && analysis) {
        goToPly(analysis.moves.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [analysis, goToPly, linePreview, stepNext, stepPrev]);

  const handleSendChat = async (questionText?: string) => {
    if (!game || !currentMove || chatLoading) return;
    const text = (questionText ?? chatInput).trim();
    if (!text) return;

    const ply = currentMove.ply;
    const prevMessages = chatByPly[ply] || [];
    const nextMessages: CoachChatMessage[] = [...prevMessages, { role: 'user', text }];

    setChatByPly((prev) => ({ ...prev, [ply]: nextMessages }));
    if (!questionText) setChatInput('');
    setChatLoading(true);
    setChatError('');

    try {
      // Auto-detect if user asked about a specific legal move from fenBefore (e.g. "Why not Bb3?")
      let mentionedMoveEval: { san: string; evalLabel: string; lineSan: string[] } | undefined;
      try {
        const chess = new Chess(currentMove.fenBefore);
        const legalMoves = chess.moves({ verbose: true });
        const tokens = text.split(/[^a-zA-Z0-9+#=-]+/).filter(Boolean);
        const matched = legalMoves.find((lm) => {
          const cleanSan = lm.san.replace(/[+#]/g, '');
          return (
            lm.san !== currentMove.san &&
            lm.san !== currentMove.bestMoveSan &&
            tokens.some((tok) => tok === lm.san || tok === cleanSan)
          );
        });
        if (matched) {
          chess.move(matched);
          const ev = await stockfish.evaluatePosition(chess.fen(), 12, 1);
          const top = ev.lines[0];
          mentionedMoveEval = {
            san: matched.san,
            evalLabel: formatEvalLabel(top?.cp ?? 0, top?.mate ?? null),
            lineSan: [matched.san, ...(top?.pvSan || [])],
          };
        }
      } catch {
        // Non-fatal: proceed without extra move eval
      }

      const cached = coachComments[ply];
      const initialSummary = cached
        ? `${cached.headline}: ${cached.explanation} (${cached.takeaway})`
        : currentMove.fallbackExplanation;

      const resp = await api.chatWithCoach(
        {
          provider: settings.provider,
          model: resolveActiveModel(settings),
          playerSkillBand: settings.playerSkillBand,
          move: buildMovePayload(currentMove, game.userSide),
          initialCoachSummary: initialSummary,
          mentionedMoveEval,
          messages: nextMessages,
        },
        settings
      );

      setChatByPly((prev) => ({
        ...prev,
        [ply]: [...nextMessages, { role: 'assistant', text: resp.reply }],
      }));

      setTimeout(() => {
        const el = chatScrollRef.current;
        if (el) {
          if (typeof el.scrollTo === 'function') {
            el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
          } else {
            el.scrollTop = el.scrollHeight;
          }
        }
      }, 30);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not reach AI Coach.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleExplainCurrentMove = async () => {
    if (!game || !currentMove || loadingCoach) return;
    setLoadingCoach(true);
    setCoachError('');
    try {
      const resp = await api.explainMove(
        {
          provider: settings.provider,
          model: resolveActiveModel(settings),
          playerSkillBand: settings.playerSkillBand,
          move: buildMovePayload(currentMove, game.userSide),
        },
        settings
      );
      const comment: CoachComment = {
        gameId: game.id,
        ply: currentMove.ply,
        headline: resp.headline,
        explanation: resp.explanation,
        takeaway: resp.takeaway,
        provider: resp.provider,
        model: resp.model,
        createdAt: Date.now(),
      };
      await storage.saveCoachComment(comment);
      setCoachComments((prev) => ({ ...prev, [currentMove.ply]: comment }));
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : 'Failed to reach AI Coach.');
    } finally {
      setLoadingCoach(false);
    }
  };

  const startLinePreview = (kind: 'best' | 'refutation') => {
    if (!currentMove) return;
    const baseFen = kind === 'best' ? currentMove.fenBefore : currentMove.fenAfter;
    const ucis = kind === 'best' ? currentMove.bestLineUci : currentMove.refutationLineUci;
    const sans = kind === 'best' ? currentMove.bestLineSan : currentMove.refutationLineSan;
    if (ucis.length === 0) return;

    const chess = new Chess(baseFen);
    const fens: string[] = [baseFen];
    const validSan: string[] = [];
    const validUci: string[] = [];

    for (let i = 0; i < Math.min(ucis.length, 8); i++) {
      const uci = ucis[i];
      if (!uci || uci.length < 4) break;
      try {
        const mv = chess.move({
          from: uci.slice(0, 2) as Square,
          to: uci.slice(2, 4) as Square,
          promotion: uci.length > 4 ? (uci[4] as PieceSymbol) : undefined,
        });
        if (!mv) break;
        fens.push(chess.fen());
        validSan.push(sans[i] || mv.san);
        validUci.push(uci);
      } catch {
        break;
      }
    }

    if (fens.length <= 1) return;
    setRetryMode(null);
    setWhatIfMode(false);
    setWhatIfResult(null);
    setLinePreview({
      title: kind === 'best' ? `Best Line (${validSan[0]})` : `Punishment Line (${validSan[0]})`,
      fens,
      movesSan: validSan,
      movesUci: validUci,
      step: 1,
    });
    playChessSound('move');
  };

  const startRetry = () => {
    if (!currentMove) return;
    setLinePreview(null);
    setWhatIfMode(false);
    setWhatIfResult(null);
    setRetryMode({
      active: true,
      status: 'waiting',
      message: `You played ${currentMove.san}. Find a much stronger move for ${
        currentMove.side === 'w' ? 'White' : 'Black'
      }!`,
      fen: currentMove.fenBefore,
    });
  };

  const handleBoardMoveAttempt = (from: string, to: string, promotion = 'q'): boolean => {
    if (!currentMove) return false;

    // 1. Retry Mistake Mode
    if (retryMode && retryMode.active && retryMode.status !== 'solved') {
      const chess = new Chess(currentMove.fenBefore);
      let mv: ReturnType<Chess['move']>;
      try {
        mv = chess.move({ from: from as Square, to: to as Square, promotion: promotion as PieceSymbol });
      } catch {
        return false;
      }
      if (!mv) return false;

      const uci = `${mv.from}${mv.to}${mv.promotion || ''}`;
      if (uci === currentMove.bestMoveUci || mv.san === currentMove.bestMoveSan) {
        playChessSound('success');
        setRetryMode({
          active: true,
          status: 'solved',
          message: `Spot on! ${currentMove.bestMoveSan} is Stockfish's top move!`,
          fen: chess.fen(),
        });
        return true;
      }

      // Verify with Stockfish whether the alternative is nearly as good!
      const fenCandidate = chess.fen();
      setRetryMode({
        active: true,
        status: 'waiting',
        message: `Checking ${mv.san} with Stockfish...`,
        fen: fenCandidate,
      });

      stockfish
        .evaluatePosition(fenCandidate, 11, 1)
        .then((res) => {
          const line = res.lines[0];
          const wpAfterW = evalToWhiteWinProb(line?.cp ?? 0, line?.mate ?? null);
          const moverWp = currentMove.side === 'w' ? wpAfterW : 100 - wpAfterW;
          const drop = Math.max(0, currentMove.winProbBefore - moverWp);
          if (drop <= 5.5) {
            playChessSound('success');
            setRetryMode({
              active: true,
              status: 'solved',
              message: `Nice find! ${mv.san} works well too (engine's #1 was ${currentMove.bestMoveSan}).`,
              fen: fenCandidate,
            });
          } else {
            playChessSound('error');
            const hint = currentMove.motifs[0]
              ? `Hint: look for a ${currentMove.motifs[0].label.toLowerCase()}.`
              : `Hint: look closely at the piece on ${currentMove.bestMoveUci.slice(0, 2)}.`;
            setRetryMode({
              active: true,
              status: 'wrong',
              message: `${mv.san} still misses the mark. ${hint}`,
              fen: currentMove.fenBefore,
            });
          }
        })
        .catch(() => {});

      return true;
    }

    // 2. Interactive "What if?" exploration mode
    if (whatIfMode) {
      const chess = new Chess(currentMove.fenBefore);
      let mv: ReturnType<Chess['move']>;
      try {
        mv = chess.move({ from: from as Square, to: to as Square, promotion: promotion as PieceSymbol });
      } catch {
        return false;
      }
      if (!mv) return false;
      playChessSound(mv.captured ? 'capture' : 'move');

      const candidateUci = `${mv.from}${mv.to}${mv.promotion || ''}`;
      const fenAfter = chess.fen();
      setWhatIfResult({
        candidateSan: mv.san,
        candidateUci,
        fenAfter,
        evalCandidate: '...',
        candidateLineSan: [],
        loadingEval: true,
        loadingAi: false,
      });

      stockfish
        .evaluatePosition(fenAfter, 13, 1)
        .then((res) => {
          const top = res.lines[0];
          setWhatIfResult((prev) =>
            prev
              ? {
                  ...prev,
                  evalCandidate: formatEvalLabel(top?.cp ?? 0, top?.mate ?? null),
                  candidateLineSan: [mv.san, ...(top?.pvSan || [])],
                  loadingEval: false,
                }
              : null
          );
        })
        .catch(() => {});

      return true;
    }

    return false;
  };

  const handleAskWhatIfCoach = async () => {
    if (!currentMove || !whatIfResult || whatIfResult.loadingEval || whatIfResult.loadingAi) return;
    setWhatIfResult((p) => (p ? { ...p, loadingAi: true } : null));
    try {
      const candidateMotifs = detectMotifsForMove(
        currentMove.fenBefore,
        whatIfResult.candidateUci,
        false
      );
      const resp = await api.explainWhatIf(
        {
          provider: settings.provider,
          model: resolveActiveModel(settings),
          playerSkillBand: settings.playerSkillBand,
          fenBefore: currentMove.fenBefore,
          side: currentMove.side,
          originalPlayedSan: currentMove.san,
          bestMoveSan: currentMove.bestMoveSan,
          bestLineSan: currentMove.bestLineSan,
          candidateMoveSan: whatIfResult.candidateSan,
          candidateLineSan: whatIfResult.candidateLineSan,
          evalBest: formatEvalLabel(currentMove.evalBeforeCp, currentMove.mateBefore),
          evalCandidate: whatIfResult.evalCandidate,
          motifs: [...candidateMotifs, ...currentMove.motifs].slice(0, 4).map((m) => ({
            type: m.type,
            label: m.label,
            summary: m.summary,
            isMissed: m.isMissed,
          })),
        },
        settings
      );
      setWhatIfResult((p) =>
        p
          ? {
              ...p,
              aiHeadline: resp.headline,
              aiExplanation: resp.explanation,
              aiTakeaway: resp.takeaway,
              loadingAi: false,
            }
          : null
      );
    } catch (err) {
      setWhatIfResult((p) =>
        p
          ? {
              ...p,
              aiHeadline: 'AI Coach Unavailable',
              aiExplanation: err instanceof Error ? err.message : 'Check API key in Settings.',
              loadingAi: false,
            }
          : null
      );
    }
  };

  if (!game) {
    return (
      <div className="max-w-3xl mx-auto rounded-2xl border border-white/10 bg-[#1e1d19] p-10 text-center space-y-3">
        <Brain className="w-10 h-10 text-[#81b64c] mx-auto" />
        <h2 className="text-lg font-bold text-white">No Game Selected for Review</h2>
        <p className="text-xs text-zinc-400">
          Finish a game against a bot, import a game from Chess.com / PGN, or pick one from History.
        </p>
        <button
          onClick={onGoBack}
          className="rounded-xl bg-[#81b64c] text-[#141310] font-bold text-xs px-5 py-2.5"
        >
          Play a Bot
        </button>
      </div>
    );
  }

  // Board display state
  const startFen = game.startFen || new Chess().fen();
  let boardFen = currentMove ? currentMove.fenAfter : startFen;
  let boardLastMove = currentMove ? { from: currentMove.from, to: currentMove.to } : null;
  let boardBadge: { square: string; classification: MoveClassification } | null = currentMove
    ? { square: currentMove.to, classification: currentMove.classification }
    : null;
  let boardArrows: BoardArrow[] = [];
  let highlightSquares: string[] = [];

  if (linePreview) {
    boardFen = linePreview.fens[linePreview.step] || boardFen;
    const stepUci = linePreview.step > 0 ? linePreview.movesUci[linePreview.step - 1] : '';
    boardLastMove =
      stepUci && stepUci.length >= 4
        ? { from: stepUci.slice(0, 2), to: stepUci.slice(2, 4) }
        : null;
    boardBadge = null;
    const nextUci = linePreview.movesUci[linePreview.step];
    if (nextUci && nextUci.length >= 4) {
      boardArrows = [{ from: nextUci.slice(0, 2), to: nextUci.slice(2, 4), color: '#81b64c' }];
    }
  } else if (retryMode?.active) {
    boardFen = retryMode.fen;
    boardLastMove = null;
    boardBadge = null;
  } else if (whatIfMode) {
    boardFen = whatIfResult ? whatIfResult.fenAfter : currentMove?.fenBefore || startFen;
    boardLastMove = whatIfResult
      ? { from: whatIfResult.candidateUci.slice(0, 2), to: whatIfResult.candidateUci.slice(2, 4) }
      : null;
    boardBadge = null;
    if (currentMove?.bestMoveUci && currentMove.bestMoveUci.length >= 4) {
      boardArrows = [
        {
          from: currentMove.bestMoveUci.slice(0, 2),
          to: currentMove.bestMoveUci.slice(2, 4),
          color: '#81b64c',
        },
      ];
    }
  } else if (currentMove) {
    // Show tactical arrows & best move arrow
    const isErr =
      currentMove.classification === 'blunder' ||
      currentMove.classification === 'mistake' ||
      currentMove.classification === 'miss' ||
      currentMove.classification === 'inaccuracy';

    if (currentMove.motifs.length > 0) {
      boardArrows = currentMove.motifs[0].arrows;
      highlightSquares = currentMove.motifs[0].squares;
    } else if (isErr && currentMove.bestMoveUci && currentMove.bestMoveUci !== currentMove.uci) {
      boardArrows = [
        {
          from: currentMove.bestMoveUci.slice(0, 2),
          to: currentMove.bestMoveUci.slice(2, 4),
          color: '#81b64c',
        },
      ];
    }
  }

  const activeEvalCp = currentMove ? currentMove.evalAfterCp : 15;
  const activeEvalMate = currentMove ? currentMove.mateAfter : null;
  const cachedComment = currentMove ? coachComments[currentMove.ply] : undefined;

  const movePairs: Array<{ num: number; w: AnalyzedMove; b?: AnalyzedMove }> = [];
  if (analysis) {
    for (let i = 0; i < analysis.moves.length; i += 2) {
      movePairs.push({
        num: Math.floor(i / 2) + 1,
        w: analysis.moves[i],
        b: analysis.moves[i + 1],
      });
    }
  }

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={onGoBack}
            className="p-2 rounded-lg bg-[#1e1d19] border border-white/10 hover:border-white/25 text-zinc-300"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 flex-wrap">
              <span>
                {game.whiteName} vs {game.blackName}
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded bg-white/10 text-zinc-300">
                {game.result}
              </span>
              {reviewBothSides && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#81b64c]/20 border border-[#81b64c]/40 text-[#a3d96c]">
                  Friend Match • Reviewing Both Sides
                </span>
              )}
            </h2>
            <p className="text-xs text-zinc-400">
              {analysis
                ? `${analysis.openingEco} • ${analysis.openingName} • Depth ${analysis.depth}`
                : 'Stockfish WASM + AI Coach Review'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            className="text-xs px-3 py-1.5 rounded-lg bg-[#1e1d19] border border-white/10 hover:border-white/25 text-zinc-300 flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Flip
          </button>
          <button
            onClick={() => runAnalysis(game, true)}
            disabled={analyzing}
            className="text-xs px-3 py-1.5 rounded-lg bg-[#1e1d19] border border-white/10 hover:border-white/25 disabled:opacity-40 text-zinc-300 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} /> Re-analyze
          </button>
        </div>
      </div>

      {/* Analysis Progress Banner */}
      {analyzing && (
        <div className="rounded-2xl border border-[#81b64c]/40 bg-[#1e1d19] p-5 space-y-2.5">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold text-white flex items-center gap-2">
              <Loader2 className="w-4 h-4 text-[#81b64c] animate-spin" />
              {progress.text}
            </span>
            <span className="text-xs text-zinc-400 font-mono">
              {Math.round((progress.current / Math.max(1, progress.total)) * 100)}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-[#81b64c] transition-all duration-200"
              style={{ width: `${(progress.current / Math.max(1, progress.total)) * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* Main Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Eval Bar + Board + Playback Controls */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex gap-2.5 items-stretch">
            <EvalBar cp={activeEvalCp} mate={activeEvalMate} orientation={orientation} />
            <div className="flex-1 max-w-[min(580px,64vh)]">
              <BoardWithBadge
                fen={boardFen}
                orientation={orientation}
                themeId={settings.boardTheme}
                arePiecesDraggable={Boolean(retryMode?.active || whatIfMode)}
                lastMove={boardLastMove}
                arrows={boardArrows}
                highlightSquares={highlightSquares}
                badge={boardBadge}
                onMoveAttempt={handleBoardMoveAttempt}
              />
            </div>
          </div>

          {/* Line Preview Bar */}
          {linePreview && (
            <div className="rounded-xl border border-cyan-500/40 bg-cyan-950/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-cyan-200">
                <span className="font-bold">{linePreview.title}:</span>{' '}
                <span className="font-mono">
                  {linePreview.movesSan.map((s, idx) => (
                    <button
                      key={idx}
                      onClick={() => setLinePreview({ ...linePreview, step: idx + 1 })}
                      className={`px-1 rounded mx-0.5 ${
                        linePreview.step === idx + 1
                          ? 'bg-cyan-400 text-[#141310] font-bold'
                          : 'hover:bg-white/10'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() =>
                    setLinePreview((p) => (p ? { ...p, step: Math.max(0, p.step - 1) } : null))
                  }
                  className="p-1 rounded bg-white/10 hover:bg-white/20 text-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() =>
                    setLinePreview((p) =>
                      p ? { ...p, step: Math.min(p.fens.length - 1, p.step + 1) } : null
                    )
                  }
                  className="p-1 rounded bg-white/10 hover:bg-white/20 text-white"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setLinePreview(null)}
                  className="text-xs px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-white font-semibold flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Back to Game
                </button>
              </div>
            </div>
          )}

          {/* Navigation Bar */}
          {analysis && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#1e1d19] p-2.5">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => goToPly(0)}
                  className="p-2 rounded-lg bg-[#2a2924] hover:bg-[#35332d] text-zinc-200"
                  title="Start (Home)"
                >
                  <ChevronFirst className="w-4 h-4" />
                </button>
                <button
                  onClick={stepPrev}
                  className="p-2 rounded-lg bg-[#2a2924] hover:bg-[#35332d] text-zinc-200"
                  title="Previous (Left Arrow)"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={stepNext}
                  className="px-4 py-2 rounded-lg bg-[#81b64c] hover:bg-[#93ca5c] text-[#141310] font-bold text-xs flex items-center gap-1"
                  title="Next (Right Arrow)"
                >
                  {keyMomentsOnly ? 'Next Key Moment' : 'Next'}
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => goToPly(analysis.moves.length)}
                  className="p-2 rounded-lg bg-[#2a2924] hover:bg-[#35332d] text-zinc-200"
                  title="End (End)"
                >
                  <ChevronLast className="w-4 h-4" />
                </button>
              </div>

              <button
                onClick={() => setKeyMomentsOnly((v) => !v)}
                className={`text-xs font-semibold px-3 py-1.5 rounded-lg border flex items-center gap-1.5 transition ${
                  keyMomentsOnly
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                    : 'bg-[#141310] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                <FastForward className="w-3.5 h-3.5" />
                {reviewBothSides ? 'All Key Moments' : 'Your Key Moments'} ({keyMomentPlies.length})
              </button>
            </div>
          )}

          {/* Advantage Graph */}
          {analysis && (
            <AdvantageChart
              moves={analysis.moves}
              currentPly={currentPly}
              onSelectPly={goToPly}
            />
          )}
        </div>

        {/* Right: Coach Panel + Move List / Summary */}
        <div className="lg:col-span-5 space-y-4">
          {/* Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#1e1d19] border border-white/10">
            <button
              onClick={() => setRightTab('coach')}
              className={`py-2 rounded-lg text-xs font-bold transition ${
                rightTab === 'coach'
                  ? 'bg-[#2c2b26] text-white shadow'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Coach Review
            </button>
            <button
              onClick={() => setRightTab('summary')}
              className={`py-2 rounded-lg text-xs font-bold transition ${
                rightTab === 'summary'
                  ? 'bg-[#2c2b26] text-white shadow'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Accuracy & Summary
            </button>
          </div>

          {rightTab === 'summary' && analysis ? (
            <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-4">
              {/* Accuracy Cards */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#141310] border border-white/10 p-3.5 text-center">
                  <div className="text-xs text-zinc-400 truncate">{game.whiteName}</div>
                  <div className="text-3xl font-extrabold text-white mt-1">
                    {analysis.whiteAccuracy.toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-[#a3d96c] font-semibold mt-0.5">
                    Est. Rating ~{analysis.whiteEstimatedElo}
                  </div>
                </div>
                <div className="rounded-xl bg-[#141310] border border-white/10 p-3.5 text-center">
                  <div className="text-xs text-zinc-400 truncate">{game.blackName}</div>
                  <div className="text-3xl font-extrabold text-white mt-1">
                    {analysis.blackAccuracy.toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-[#a3d96c] font-semibold mt-0.5">
                    Est. Rating ~{analysis.blackEstimatedElo}
                  </div>
                </div>
              </div>

              {/* Classification Breakdown */}
              <div className="space-y-1.5 text-xs">
                {(
                  [
                    'brilliant',
                    'great',
                    'best',
                    'excellent',
                    'good',
                    'book',
                    'inaccuracy',
                    'mistake',
                    'miss',
                    'blunder',
                  ] as MoveClassification[]
                ).map((cls) => {
                  const meta = CLASSIFICATION_META[cls];
                  return (
                    <div
                      key={cls}
                      className="grid grid-cols-12 items-center px-2.5 py-1.5 rounded-lg bg-white/[0.025]"
                    >
                      <span className="col-span-3 font-bold text-white text-left">
                        {analysis.whiteCounts[cls]}
                      </span>
                      <span
                        className="col-span-6 text-center font-semibold flex items-center justify-center gap-1.5"
                        style={{ color: meta.color }}
                      >
                        <span>{meta.symbol}</span>
                        <span>{meta.label}</span>
                      </span>
                      <span className="col-span-3 font-bold text-white text-right">
                        {analysis.blackCounts[cls]}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {/* AI Coach Speech Card */}
              <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-4 space-y-3 shadow-lg">
                {currentMove ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="w-9 h-9 rounded-full flex items-center justify-center font-extrabold text-sm text-[#141310] shrink-0"
                          style={{
                            backgroundColor: CLASSIFICATION_META[currentMove.classification].color,
                          }}
                        >
                          {CLASSIFICATION_META[currentMove.classification].symbol}
                        </div>
                        <div>
                          <div className="text-sm font-extrabold text-white flex items-center gap-1.5 flex-wrap">
                            <span>
                              {currentMove.moveNumber}
                              {currentMove.side === 'w' ? '.' : '...'} {currentMove.san}
                            </span>
                            <span
                              className="text-xs font-bold"
                              style={{
                                color: CLASSIFICATION_META[currentMove.classification].color,
                              }}
                            >
                              is {CLASSIFICATION_META[currentMove.classification].label}
                            </span>
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            Eval: {formatEvalLabel(currentMove.evalBeforeCp, currentMove.mateBefore)} →{' '}
                            {formatEvalLabel(currentMove.evalAfterCp, currentMove.mateAfter)} • Best:{' '}
                            <span className="text-[#a3d96c] font-mono font-bold">
                              {currentMove.bestMoveSan}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Motif Pills */}
                    {currentMove.motifs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {currentMove.motifs.map((mt, idx) => (
                          <span
                            key={idx}
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                              mt.isMissed
                                ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                                : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                            }`}
                          >
                            {mt.isMissed ? `Missed ${mt.label}` : mt.label}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Coach Explanation Text */}
                    <div className="rounded-xl bg-[#151411] border border-white/10 p-3.5 space-y-2">
                      {cachedComment ? (
                        <>
                          <div className="text-xs font-extrabold text-[#a3d96c] flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5" />
                              {cachedComment.headline}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[10px] font-normal text-zinc-500">
                                {cachedComment.model}
                              </span>
                              <button
                                onClick={handleExplainCurrentMove}
                                disabled={loadingCoach}
                                className="text-[10px] font-semibold text-zinc-400 hover:text-[#a3d96c] flex items-center gap-1 disabled:opacity-50"
                                title={`Regenerate with ${resolveActiveModel(settings)}`}
                              >
                                <RefreshCw className={`w-3 h-3 ${loadingCoach ? 'animate-spin' : ''}`} />
                                Re-explain
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-zinc-200 leading-relaxed">
                            {cachedComment.explanation}
                          </p>
                          <p className="text-[11px] text-zinc-400 italic border-t border-white/5 pt-2">
                            Tip: {cachedComment.takeaway}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-xs text-zinc-200 leading-relaxed">
                            {currentMove.fallbackExplanation}
                          </p>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[10px] text-zinc-500">
                              Instant Stockfish tactical analysis
                            </span>
                            <button
                              onClick={handleExplainCurrentMove}
                              disabled={loadingCoach}
                              className="text-[11px] font-bold text-[#a3d96c] hover:underline flex items-center gap-1 disabled:opacity-50"
                            >
                              {loadingCoach ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" /> Coaching...
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3 h-3" /> Explain with AI Coach
                                </>
                              )}
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {coachError && (
                      <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                        {coachError}
                      </div>
                    )}

                    {/* Action Buttons: Show Line, Retry, What If */}
                    <div className="flex flex-wrap gap-2">
                      {currentMove.bestLineUci.length > 0 && (
                        <button
                          onClick={() => startLinePreview('best')}
                          className="flex items-center gap-1.5 rounded-lg bg-[#81b64c]/20 hover:bg-[#81b64c]/30 text-[#a3d96c] font-bold text-xs px-3 py-2 transition"
                        >
                          <Play className="w-3.5 h-3.5" /> Show Best Line
                        </button>
                      )}
                      {currentMove.refutationLineUci.length > 0 &&
                        (currentMove.classification === 'blunder' ||
                          currentMove.classification === 'mistake') && (
                          <button
                            onClick={() => startLinePreview('refutation')}
                            className="flex items-center gap-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 font-bold text-xs px-3 py-2 transition"
                          >
                            <Compass className="w-3.5 h-3.5" /> Show Refutation
                          </button>
                        )}
                      {(reviewBothSides || currentMove.side === game.userSide) &&
                        (currentMove.classification === 'blunder' ||
                          currentMove.classification === 'mistake' ||
                          currentMove.classification === 'miss' ||
                          currentMove.classification === 'inaccuracy') && (
                        <button
                          onClick={startRetry}
                          className="flex items-center gap-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-bold text-xs px-3 py-2 transition"
                        >
                          <Target className="w-3.5 h-3.5" /> Retry Move
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setRetryMode(null);
                          setLinePreview(null);
                          setWhatIfMode((v) => !v);
                          setWhatIfResult(null);
                        }}
                        className={`flex items-center gap-1.5 rounded-lg font-bold text-xs px-3 py-2 transition ${
                          whatIfMode
                            ? 'bg-sky-500 text-[#141310]'
                            : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300'
                        }`}
                      >
                        <HelpCircle className="w-3.5 h-3.5" /> {whatIfMode ? 'Exit What If' : 'What if?'}
                      </button>
                    </div>

                    {/* Retry Mode Banner */}
                    {retryMode?.active && (
                      <div
                        className={`rounded-xl p-3 text-xs border space-y-2 ${
                          retryMode.status === 'solved'
                            ? 'bg-[#81b64c]/15 border-[#81b64c]/40 text-[#c9f0a1]'
                            : retryMode.status === 'wrong'
                            ? 'bg-red-500/15 border-red-500/40 text-red-200'
                            : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">Retry Challenge</span>
                          <button
                            onClick={() => setRetryMode(null)}
                            className="text-[11px] underline opacity-80 hover:opacity-100"
                          >
                            Close
                          </button>
                        </div>
                        <p>{retryMode.message}</p>
                      </div>
                    )}

                    {/* What-If Interactive Exploration Box */}
                    {whatIfMode && (
                      <div className="rounded-xl p-3.5 text-xs bg-sky-950/30 border border-sky-500/40 space-y-2.5">
                        <div className="font-bold text-sky-300">
                          “What if?” Explorer — Play any alternative move on the board!
                        </div>
                        {!whatIfResult ? (
                          <p className="text-zinc-300">
                            Drag or click any legal move for{' '}
                            {currentMove.side === 'w' ? 'White' : 'Black'} from this position.
                            Stockfish will evaluate it immediately, and you can ask Coach why it
                            works or fails.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 text-zinc-200">
                              <span>
                                Candidate:{' '}
                                <strong className="font-mono text-white">
                                  {whatIfResult.candidateSan}
                                </strong>
                              </span>
                              <span className="font-mono text-sky-300">
                                {whatIfResult.loadingEval
                                  ? 'Evaluating...'
                                  : `Eval: ${whatIfResult.evalCandidate}`}
                              </span>
                            </div>
                            {whatIfResult.candidateLineSan.length > 0 && (
                              <div className="font-mono text-[11px] text-zinc-400">
                                Line: {whatIfResult.candidateLineSan.slice(0, 6).join(' ')}
                              </div>
                            )}
                            {whatIfResult.aiExplanation ? (
                              <div className="rounded-lg bg-black/30 p-2.5 space-y-1 border border-white/10">
                                <div className="font-bold text-[#a3d96c]">
                                  {whatIfResult.aiHeadline}
                                </div>
                                <p className="text-zinc-200 leading-relaxed">
                                  {whatIfResult.aiExplanation}
                                </p>
                                {whatIfResult.aiTakeaway && (
                                  <p className="text-[11px] text-zinc-400 italic">
                                    {whatIfResult.aiTakeaway}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={handleAskWhatIfCoach}
                                  disabled={whatIfResult.loadingEval || whatIfResult.loadingAi}
                                  className="rounded-lg bg-[#81b64c] hover:bg-[#93ca5c] disabled:opacity-50 text-[#141310] font-bold px-3 py-1.5 flex items-center gap-1"
                                >
                                  <Sparkles className="w-3 h-3" />
                                  {whatIfResult.loadingAi ? 'Asking Coach...' : 'Ask Coach Why'}
                                </button>
                                <button
                                  onClick={() => setWhatIfResult(null)}
                                  className="text-zinc-400 hover:text-white underline"
                                >
                                  Try another move
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Interactive Follow-Up Coach Chat */}
                    <div className="border-t border-white/10 pt-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                          <MessageCircle className="w-3.5 h-3.5 text-[#81b64c]" />
                          Ask Coach a Follow-up
                        </span>
                        {(chatByPly[currentMove.ply]?.length || 0) > 0 && (
                          <button
                            onClick={() =>
                              setChatByPly((prev) => {
                                const copy = { ...prev };
                                delete copy[currentMove.ply];
                                return copy;
                              })
                            }
                            className="text-[10px] text-zinc-500 hover:text-zinc-300"
                          >
                            Clear chat
                          </button>
                        )}
                      </div>

                      {/* Quick Follow-Up Chips */}
                      {(chatByPly[currentMove.ply]?.length || 0) === 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {currentMove.bestMoveSan !== currentMove.san && (
                            <button
                              onClick={() =>
                                handleSendChat(
                                  `Why is ${currentMove.bestMoveSan} better than ${currentMove.san}?`
                                )
                              }
                              disabled={chatLoading}
                              className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-300 transition"
                            >
                              Why {currentMove.bestMoveSan} over {currentMove.san}?
                            </button>
                          )}
                          {(currentMove.bestMoveSan.includes('x') ||
                            currentMove.bestMoveSan.includes('+')) && (
                            <button
                              onClick={() =>
                                handleSendChat(
                                  `If I play ${currentMove.bestMoveSan}, doesn't the opponent just take my piece?`
                                )
                              }
                              disabled={chatLoading}
                              className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-300 transition"
                            >
                              Won't they just take my piece?
                            </button>
                          )}
                          <button
                            onClick={() =>
                              handleSendChat('What is the main threat or plan in this position?')
                            }
                            disabled={chatLoading}
                            className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-300 transition"
                          >
                            Main threat here?
                          </button>
                        </div>
                      )}

                      {/* Chat Messages Thread */}
                      {(chatByPly[currentMove.ply]?.length || 0) > 0 && (
                        <div
                          ref={chatScrollRef}
                          className="max-h-48 overflow-y-auto space-y-2 pr-1"
                        >
                          {chatByPly[currentMove.ply].map((msg, idx) => (
                            <div
                              key={idx}
                              className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                                msg.role === 'user'
                                  ? 'bg-[#2c2a24] text-white ml-6 border border-white/10'
                                  : 'bg-[#151411] text-zinc-200 mr-4 border border-[#81b64c]/30'
                              }`}
                            >
                              <div
                                className={`text-[10px] font-bold mb-0.5 ${
                                  msg.role === 'user' ? 'text-zinc-400' : 'text-[#a3d96c]'
                                }`}
                              >
                                {msg.role === 'user' ? 'You' : 'Coach Chessley'}
                              </div>
                              {msg.text}
                            </div>
                          ))}
                          {chatLoading && (
                            <div className="rounded-xl px-3 py-2 text-xs text-zinc-400 bg-[#151411] mr-4 border border-white/10 flex items-center gap-1.5">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#81b64c]" />
                              Coach is thinking...
                            </div>
                          )}
                        </div>
                      )}

                      {chatError && (
                        <div className="text-[11px] text-red-300 bg-red-500/15 border border-red-500/30 rounded-lg px-2.5 py-1.5">
                          {chatError}
                        </div>
                      )}

                      {/* Input Form */}
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleSendChat();
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          placeholder={`Ask about ${currentMove.bestMoveSan}, ${currentMove.san}, or another move...`}
                          disabled={chatLoading}
                          className="flex-1 rounded-xl bg-[#141310] border border-white/15 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#81b64c]"
                        />
                        <button
                          type="submit"
                          disabled={chatLoading || !chatInput.trim()}
                          className="p-2 rounded-xl bg-[#81b64c] hover:bg-[#93ca5c] disabled:opacity-40 text-[#141310] transition shrink-0"
                          title="Send question to Coach"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-zinc-400 py-2">
                    Starting position. Click <strong className="text-white">Next</strong> or select
                    any move below to begin the Coach walkthrough.
                  </div>
                )}
              </div>

              {/* Move List */}
              {analysis && (
                <div className="rounded-2xl border border-white/10 bg-[#1e1d19] p-3">
                  <div className="flex items-center justify-between px-2 pb-2 text-xs text-zinc-400">
                    <span className="font-semibold uppercase tracking-wider">Move List</span>
                    <span>
                      W {analysis.whiteAccuracy.toFixed(0)}% • B {analysis.blackAccuracy.toFixed(0)}%
                    </span>
                  </div>
                  <div
                    ref={moveListRef}
                    className="relative max-h-72 overflow-y-auto space-y-0.5 text-xs font-mono pr-1"
                  >
                    {movePairs.map((pair) => {
                      const rowActive =
                        pair.w.ply === currentPly || pair.b?.ply === currentPly;
                      return (
                        <div
                          key={pair.num}
                          className={`grid grid-cols-12 items-center gap-1 rounded-md py-0.5 transition ${
                            rowActive ? 'bg-white/[0.06]' : ''
                          }`}
                        >
                          <span
                            className={`col-span-2 pl-2 ${
                              rowActive ? 'text-[#a3d96c] font-bold' : 'text-zinc-500'
                            }`}
                          >
                            {pair.num}.
                          </span>
                          {[pair.w, pair.b].map((mv, i) => {
                            if (!mv) return <span key={i} className="col-span-5" />;
                            const isSelected = mv.ply === currentPly;
                            const meta = CLASSIFICATION_META[mv.classification];
                            return (
                              <button
                                key={mv.ply}
                                data-ply={mv.ply}
                                onClick={() => goToPly(mv.ply)}
                                className={`col-span-5 flex items-center justify-between px-2 py-1 rounded-md text-left transition ${
                                  isSelected
                                    ? 'bg-[#81b64c] text-[#141310] font-extrabold shadow-sm ring-1 ring-[#b8e986]'
                                    : 'hover:bg-white/10 text-zinc-200'
                                }`}
                              >
                                <span>{mv.san}</span>
                                <span
                                  className={`text-[10px] font-bold px-1 rounded ${
                                    isSelected ? 'bg-[#141310]/85' : ''
                                  }`}
                                  style={{ color: meta.color }}
                                  title={meta.label}
                                >
                                  {meta.symbol}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
