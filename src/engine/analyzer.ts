import { Chess, type Square } from 'chess.js';
import type {
  AnalysisDepthPreset,
  AnalyzedMove,
  ClassificationCounts,
  EngineLine,
  GameAnalysis,
  GameRecord,
  MistakeDrill,
  MoveClassification,
  Side,
} from '../../shared/types';
import { detectOpening } from './openings';
import { stockfish } from './stockfishWorker';
import { analyzeMoveTactics } from './tactics';

export function depthFromPreset(preset: AnalysisDepthPreset): number {
  if (preset === 'fast') return 12;
  if (preset === 'deep') return 17;
  return 14;
}

/** Converts White-perspective eval to White's winning percentage (0..100). */
export function evalToWhiteWinProb(cp: number, mate: number | null): number {
  if (mate !== null) {
    return mate > 0 ? 100 : 0;
  }
  const clamped = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function formatEvalLabel(cp: number, mate: number | null): string {
  if (mate !== null) {
    return mate > 0 ? `+M${mate}` : `-M${Math.abs(mate)}`;
  }
  const pawns = cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export function moveAccuracyFromDrop(winProbDrop: number): number {
  const drop = Math.max(0, winProbDrop);
  if (drop === 0) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

function emptyCounts(): ClassificationCounts {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    miss: 0,
  };
}

function scoreFromLine(line: EngineLine | undefined): { cp: number; mate: number | null } {
  if (!line) return { cp: 0, mate: null };
  if (line.mate !== null) {
    return { cp: line.mate > 0 ? 10000 : -10000, mate: line.mate };
  }
  return { cp: line.cp ?? 0, mate: null };
}

function materialBalanceForSide(fen: string, side: Side): number {
  const chess = new Chess(fen);
  const values: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  let total = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      total += sq.color === side ? values[sq.type] : -values[sq.type];
    }
  }
  return total;
}

function isMoveLikelySacrifice(fenBefore: string, uci: string, side: Side): boolean {
  try {
    const chess = new Chess(fenBefore);
    const to = uci.slice(2, 4) as Square;
    const from = uci.slice(0, 2) as Square;
    const movingPiece = chess.get(from);
    if (!movingPiece || movingPiece.type === 'p' || movingPiece.type === 'k') return false;
    const captured = chess.get(to);
    const vals: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
    const capturedVal = captured ? vals[captured.type] : 0;
    const movingVal = vals[movingPiece.type];
    if (capturedVal >= movingVal) return false;

    const after = new Chess(fenBefore);
    after.move({ from, to, promotion: uci.length > 4 ? (uci[4] as 'q') : undefined });
    // Check if the destination square is attacked by the opponent (meaning material is offered!)
    const enemy = side === 'w' ? 'b' : 'w';
    return after.isAttacked(to, enemy);
  } catch {
    return false;
  }
}

export function classifyMove(params: {
  playedUci: string;
  bestMoveUci: string;
  winProbBefore: number;
  winProbAfter: number;
  secondBestWinProb: number | null;
  isBookMove: boolean;
  fenBefore: string;
  side: Side;
  mateBefore: number | null;
  mateAfter: number | null;
}): MoveClassification {
  const {
    playedUci,
    bestMoveUci,
    winProbBefore,
    winProbAfter,
    secondBestWinProb,
    isBookMove,
    fenBefore,
    side,
    mateBefore,
    mateAfter,
  } = params;

  const drop = Math.max(0, winProbBefore - winProbAfter);
  if (isBookMove && drop < 7) return 'book';

  const sideSign = side === 'w' ? 1 : -1;
  const hadForcedMate = mateBefore !== null && Math.sign(mateBefore) === sideSign;
  const keptForcedMate = mateAfter !== null && Math.sign(mateAfter) === sideSign;
  const allowedForcedMate =
    (mateBefore === null || Math.sign(mateBefore) !== -sideSign) &&
    mateAfter !== null &&
    Math.sign(mateAfter) === -sideSign;

  const isExactBest = playedUci === bestMoveUci;
  const secondGap =
    secondBestWinProb !== null ? Math.max(0, winProbBefore - secondBestWinProb) : 0;

  if (isExactBest || drop <= 1.2) {
    if (
      isExactBest &&
      secondGap >= 11 &&
      winProbAfter >= 55 &&
      isMoveLikelySacrifice(fenBefore, playedUci, side)
    ) {
      return 'brilliant';
    }
    if (isExactBest && secondGap >= 15 && winProbAfter >= 45) {
      return 'great';
    }
    return 'best';
  }

  if (hadForcedMate && !keptForcedMate) {
    return winProbAfter >= 45 ? 'miss' : 'blunder';
  }

  if (allowedForcedMate) {
    return 'blunder';
  }

  if (drop <= 4.5) return 'excellent';
  if (drop <= 9.5) return 'good';
  if (drop <= 16.5) return 'inaccuracy';

  // Distinguish "Miss" (missed a big winning opportunity, game stays playable) vs "Mistake"/"Blunder"
  if (winProbBefore >= 68 && winProbAfter >= 44 && drop >= 16.5) {
    return 'miss';
  }

  if (drop <= 26) return 'mistake';
  return 'blunder';
}

function estimateGameElo(accuracy: number, opponentElo?: number): number {
  const base = opponentElo ? opponentElo : 1300;
  // Map accuracy (40..98) smoothly around opponent/club baseline
  const accDelta = (accuracy - 75) * 24;
  const raw = Math.round((base + accDelta) / 50) * 50;
  return Math.max(400, Math.min(2600, raw));
}

export async function analyzeGame(params: {
  game: GameRecord;
  depthPreset: AnalysisDepthPreset;
  onProgress?: (current: number, total: number, statusText: string) => void;
  signal?: AbortSignal;
}): Promise<{ analysis: GameAnalysis; drills: MistakeDrill[] }> {
  const { game, depthPreset, onProgress, signal } = params;
  const depth = depthFromPreset(depthPreset);

  // Replay PGN or starting FEN
  const loader = new Chess(game.startFen || undefined);
  if (game.pgn && game.pgn.trim()) {
    loader.loadPgn(game.pgn);
  }
  const verboseMoves = loader.history({ verbose: true });
  const sanMoves = verboseMoves.map((m) => m.san);
  const opening = detectOpening(sanMoves);

  // Reconstruct FEN timeline: positions[0] is before ply 1, positions[i] is after ply i
  const replay = new Chess(game.startFen || undefined);
  const positions: string[] = [replay.fen()];
  for (const mv of verboseMoves) {
    replay.move(mv);
    positions.push(replay.fen());
  }

  const totalPositions = positions.length;
  const evals: Array<{ bestMove: string; lines: EngineLine[] }> = [];

  for (let i = 0; i < totalPositions; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    onProgress?.(
      i + 1,
      totalPositions,
      i === 0 ? 'Initializing Stockfish...' : `Analyzing move ${Math.ceil(i / 2)} of ${Math.ceil(verboseMoves.length / 2)}`
    );
    const res = await stockfish.evaluatePosition(positions[i], depth, 2, signal);
    evals.push(res);
  }

  const analyzedMoves: AnalyzedMove[] = [];
  const whiteCounts = emptyCounts();
  const blackCounts = emptyCounts();
  const whiteAccs: number[] = [];
  const blackAccs: number[] = [];

  for (let idx = 0; idx < verboseMoves.length; idx++) {
    const mv = verboseMoves[idx];
    const ply = idx + 1;
    const moveNumber = Math.floor(idx / 2) + 1;
    const side: Side = mv.color;
    const fenBefore = positions[idx];
    const fenAfter = positions[idx + 1];
    const playedUci = `${mv.from}${mv.to}${mv.promotion || ''}`;

    const beforeEval = evals[idx];
    const afterEval = evals[idx + 1];

    const bestLineBefore = beforeEval.lines[0];
    const secondLineBefore = beforeEval.lines[1];
    const refutationLineAfter = afterEval.lines[0];

    const scoreBefore = scoreFromLine(bestLineBefore);
    // Terminal position handling (checkmate/stalemate)
    const afterChess = new Chess(fenAfter);
    let scoreAfter = scoreFromLine(refutationLineAfter);
    if (afterChess.isCheckmate()) {
      scoreAfter = { cp: side === 'w' ? 10000 : -10000, mate: side === 'w' ? 0 : 0 };
      // Use signed mate=1/-1 convention so winProb is 100 for winner
      scoreAfter.mate = side === 'w' ? 1 : -1;
    } else if (afterChess.isDraw()) {
      scoreAfter = { cp: 0, mate: null };
    }

    const whiteWpBefore = evalToWhiteWinProb(scoreBefore.cp, scoreBefore.mate);
    const whiteWpAfter = evalToWhiteWinProb(scoreAfter.cp, scoreAfter.mate);
    const moverWpBefore = side === 'w' ? whiteWpBefore : 100 - whiteWpBefore;
    const moverWpAfter = side === 'w' ? whiteWpAfter : 100 - whiteWpAfter;
    const winProbDrop = Math.max(0, moverWpBefore - moverWpAfter);

    let secondBestWp: number | null = null;
    if (secondLineBefore) {
      const s2 = scoreFromLine(secondLineBefore);
      const w2 = evalToWhiteWinProb(s2.cp, s2.mate);
      secondBestWp = side === 'w' ? w2 : 100 - w2;
    }

    const bestMoveUci = bestLineBefore?.pvUci[0] || beforeEval.bestMove || playedUci;
    const bestMoveSan = bestLineBefore?.pvSan[0] || mv.san;
    const isBookMove = !game.startFen && ply <= opening.bookDepth;

    const classification = classifyMove({
      playedUci,
      bestMoveUci,
      winProbBefore: moverWpBefore,
      winProbAfter: moverWpAfter,
      secondBestWinProb: secondBestWp,
      isBookMove,
      fenBefore,
      side,
      mateBefore: scoreBefore.mate,
      mateAfter: scoreAfter.mate,
    });

    const refutationFirstUci = refutationLineAfter?.pvUci[0];
    const refutationFirstSan = refutationLineAfter?.pvSan[0];

    const { motifs, fallbackExplanation } = analyzeMoveTactics({
      fenBefore,
      fenAfter,
      playedUci,
      playedSan: mv.san,
      bestMoveUci,
      bestMoveSan,
      refutationFirstUci,
      refutationFirstSan,
      side,
      classification,
      mateBefore: scoreBefore.mate,
      mateAfter: scoreAfter.mate,
      winProbDrop,
    });

    const isKeyMoment =
      classification === 'brilliant' ||
      classification === 'great' ||
      classification === 'blunder' ||
      classification === 'miss' ||
      classification === 'mistake' ||
      motifs.some(
        (m) =>
          m.type === 'discovered_check' ||
          m.type === 'double_check' ||
          m.type === 'missed_mate' ||
          m.type === 'fork' ||
          m.type === 'skewer'
      );

    const acc = classification === 'book' ? 100 : moveAccuracyFromDrop(winProbDrop);
    if (side === 'w') {
      whiteCounts[classification]++;
      whiteAccs.push(acc);
    } else {
      blackCounts[classification]++;
      blackAccs.push(acc);
    }

    analyzedMoves.push({
      ply,
      moveNumber,
      side,
      san: mv.san,
      uci: playedUci,
      from: mv.from,
      to: mv.to,
      fenBefore,
      fenAfter,
      evalBeforeCp: scoreBefore.cp,
      evalAfterCp: scoreAfter.cp,
      mateBefore: scoreBefore.mate,
      mateAfter: scoreAfter.mate,
      bestMoveUci,
      bestMoveSan,
      bestLineSan: bestLineBefore?.pvSan || [bestMoveSan],
      bestLineUci: bestLineBefore?.pvUci || [bestMoveUci],
      refutationLineSan: refutationLineAfter?.pvSan || [],
      refutationLineUci: refutationLineAfter?.pvUci || [],
      winProbBefore: Math.round(moverWpBefore * 10) / 10,
      winProbAfter: Math.round(moverWpAfter * 10) / 10,
      winProbDrop: Math.round(winProbDrop * 10) / 10,
      classification,
      isKeyMoment,
      openingName: ply <= Math.max(opening.bookDepth, 8) ? opening.name : undefined,
      motifs,
      fallbackExplanation,
    });
  }

  const avg = (arr: number[]) =>
    arr.length === 0 ? 100 : Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;

  const whiteAccuracy = avg(whiteAccs);
  const blackAccuracy = avg(blackAccs);

  const analysis: GameAnalysis = {
    gameId: game.id,
    depth,
    analyzedAt: Date.now(),
    openingName: opening.name,
    openingEco: opening.eco,
    whiteAccuracy,
    blackAccuracy,
    whiteEstimatedElo: estimateGameElo(whiteAccuracy, game.blackElo),
    blackEstimatedElo: estimateGameElo(blackAccuracy, game.whiteElo),
    whiteCounts,
    blackCounts,
    moves: analyzedMoves,
  };

  // Extract personal Mistake Drills for the user's side
  const drills: MistakeDrill[] = analyzedMoves
    .filter(
      (m) =>
        m.side === game.userSide &&
        (m.classification === 'blunder' ||
          m.classification === 'miss' ||
          m.classification === 'mistake') &&
        m.bestMoveUci !== m.uci
    )
    .map((m) => {
      const primaryMotif = m.motifs[0];
      const hintText = primaryMotif
        ? primaryMotif.isMissed
          ? `Look for a ${primaryMotif.label.toLowerCase()}!`
          : `Avoid ${primaryMotif.label.toLowerCase()} — look for a safer or sharper move.`
        : `Think about the piece on ${m.bestMoveUci.slice(0, 2)}.`;

      return {
        id: `${game.id}-ply-${m.ply}`,
        gameId: game.id,
        ply: m.ply,
        fen: m.fenBefore,
        userSide: game.userSide,
        playedSan: m.san,
        bestMoveUci: m.bestMoveUci,
        bestMoveSan: m.bestMoveSan,
        bestLineUci: m.bestLineUci,
        bestLineSan: m.bestLineSan,
        classification: m.classification,
        motifs: m.motifs,
        hintText,
        explanation: m.fallbackExplanation,
        createdAt: Date.now(),
        attempts: 0,
        solvedCount: 0,
        status: 'due',
        nextReviewAt: Date.now(),
      };
    });

  // Unused helper reference silenced cleanly
  void materialBalanceForSide;

  return { analysis, drills };
}
