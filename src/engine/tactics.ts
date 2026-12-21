import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { BoardArrow, MoveClassification, Side, TacticalMotif } from '../../shared/types';

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'];

const ORTHO_DIRS: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const DIAG_DIRS: Array<[number, number]> = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const ALL_DIRS: Array<[number, number]> = [...ORTHO_DIRS, ...DIAG_DIRS];

function sqToCoords(sq: string): [number, number] {
  return [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
}

function coordsToSq(f: number, r: number): Square | null {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return `${FILES[f]}${RANKS[r]}` as Square;
}

function findKingSquare(chess: Chess, color: Color): Square | null {
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const piece = board[r][f];
      if (piece && piece.type === 'k' && piece.color === color) {
        return piece.square;
      }
    }
  }
  return null;
}

function sliderMatchesDir(type: PieceSymbol, df: number, dr: number): boolean {
  const isOrtho = df === 0 || dr === 0;
  if (type === 'q') return true;
  if (type === 'r') return isOrtho;
  if (type === 'b') return !isOrtho;
  return false;
}

/** Returns all squares of pieces of `attackerColor` that attack `targetSq` (pseudo-legal geometry). */
function getAttackersOfSquare(chess: Chess, targetSq: Square, attackerColor: Color): Array<{ square: Square; type: PieceSymbol }> {
  const [tf, tr] = sqToCoords(targetSq);
  const attackers: Array<{ square: Square; type: PieceSymbol }> = [];

  // Pawn attacks
  const pawnDir = attackerColor === 'w' ? -1 : 1;
  for (const df of [-1, 1]) {
    const sq = coordsToSq(tf + df, tr + pawnDir);
    if (sq) {
      const p = chess.get(sq);
      if (p && p.color === attackerColor && p.type === 'p') {
        attackers.push({ square: sq, type: 'p' });
      }
    }
  }

  // Knight attacks
  const knightOffsets: Array<[number, number]> = [
    [1, 2], [2, 1], [2, -1], [1, -2],
    [-1, -2], [-2, -1], [-2, 1], [-1, 2],
  ];
  for (const [df, dr] of knightOffsets) {
    const sq = coordsToSq(tf + df, tr + dr);
    if (sq) {
      const p = chess.get(sq);
      if (p && p.color === attackerColor && p.type === 'n') {
        attackers.push({ square: sq, type: 'n' });
      }
    }
  }

  // King attacks
  for (const [df, dr] of ALL_DIRS) {
    const sq = coordsToSq(tf + df, tr + dr);
    if (sq) {
      const p = chess.get(sq);
      if (p && p.color === attackerColor && p.type === 'k') {
        attackers.push({ square: sq, type: 'k' });
      }
    }
  }

  // Sliding pieces
  for (const [df, dr] of ALL_DIRS) {
    let f = tf + df;
    let r = tr + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const sq = coordsToSq(f, r)!;
      const p = chess.get(sq);
      if (p) {
        if (p.color === attackerColor && sliderMatchesDir(p.type, df, dr)) {
          attackers.push({ square: sq, type: p.type });
        }
        break;
      }
      f += df;
      r += dr;
    }
  }

  return attackers;
}

/** Returns enemy pieces attacked directly by the piece standing on `sq`. */
function getEnemyTargetsAttackedByPiece(
  chess: Chess,
  sq: Square,
  moverColor: Color
): Array<{ square: Square; type: PieceSymbol }> {
  const piece = chess.get(sq);
  if (!piece || piece.color !== moverColor) return [];
  const enemyColor: Color = moverColor === 'w' ? 'b' : 'w';
  const [f0, r0] = sqToCoords(sq);
  const targets: Array<{ square: Square; type: PieceSymbol }> = [];

  if (piece.type === 'p') {
    const dir = moverColor === 'w' ? 1 : -1;
    for (const df of [-1, 1]) {
      const t = coordsToSq(f0 + df, r0 + dir);
      if (t) {
        const tp = chess.get(t);
        if (tp && tp.color === enemyColor) targets.push({ square: t, type: tp.type });
      }
    }
    return targets;
  }

  if (piece.type === 'n') {
    const knightOffsets: Array<[number, number]> = [
      [1, 2], [2, 1], [2, -1], [1, -2],
      [-1, -2], [-2, -1], [-2, 1], [-1, 2],
    ];
    for (const [df, dr] of knightOffsets) {
      const t = coordsToSq(f0 + df, r0 + dr);
      if (t) {
        const tp = chess.get(t);
        if (tp && tp.color === enemyColor) targets.push({ square: t, type: tp.type });
      }
    }
    return targets;
  }

  if (piece.type === 'k') {
    for (const [df, dr] of ALL_DIRS) {
      const t = coordsToSq(f0 + df, r0 + dr);
      if (t) {
        const tp = chess.get(t);
        if (tp && tp.color === enemyColor) targets.push({ square: t, type: tp.type });
      }
    }
    return targets;
  }

  const dirs = piece.type === 'r' ? ORTHO_DIRS : piece.type === 'b' ? DIAG_DIRS : ALL_DIRS;
  for (const [df, dr] of dirs) {
    let f = f0 + df;
    let r = r0 + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const t = coordsToSq(f, r)!;
      const tp = chess.get(t);
      if (tp) {
        if (tp.color === enemyColor) targets.push({ square: t, type: tp.type });
        break;
      }
      f += df;
      r += dr;
    }
  }
  return targets;
}

/** Check whether `fromSq` lies strictly between `sliderSq` and `targetSq` along a straight/diagonal ray. */
function isBetweenOnRay(sliderSq: Square, fromSq: Square, targetSq: Square): boolean {
  const [sf, sr] = sqToCoords(sliderSq);
  const [ff, fr] = sqToCoords(fromSq);
  const [tf, tr] = sqToCoords(targetSq);

  const d1f = ff - sf;
  const d1r = fr - sr;
  const d2f = tf - sf;
  const d2r = tr - sr;

  const step1f = Math.sign(d1f);
  const step1r = Math.sign(d1r);
  const step2f = Math.sign(d2f);
  const step2r = Math.sign(d2r);

  if (step1f !== step2f || step1r !== step2r) return false;
  // Ensure aligned orthogonally or diagonally
  const validLine1 = d1f === 0 || d1r === 0 || Math.abs(d1f) === Math.abs(d1r);
  const validLine2 = d2f === 0 || d2r === 0 || Math.abs(d2f) === Math.abs(d2r);
  if (!validLine1 || !validLine2) return false;

  const dist1 = Math.max(Math.abs(d1f), Math.abs(d1r));
  const dist2 = Math.max(Math.abs(d2f), Math.abs(d2r));
  return dist1 > 0 && dist1 < dist2;
}

function applyUciMove(fen: string, uci: string) {
  const chess = new Chess(fen);
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const promotion = uci.length > 4 ? (uci[4] as PieceSymbol) : undefined;
  const move = chess.move({ from, to, promotion });
  return { chess, move };
}

/**
 * Inspects a single move (either the engine's best move or a played move) from `fenBefore`
 * and extracts concrete tactical motifs (discovered check, double check, discovered attack,
 * fork, pin, skewer, hanging piece capture, back-rank mate, promotion, sacrifice).
 */
export function detectMotifsForMove(
  fenBefore: string,
  uci: string,
  isMissed: boolean
): TacticalMotif[] {
  const motifs: TacticalMotif[] = [];
  if (!uci || uci.length < 4) return motifs;

  let chessBefore: Chess;
  let chessAfter: Chess;
  let move: ReturnType<Chess['move']>;
  try {
    chessBefore = new Chess(fenBefore);
    const applied = applyUciMove(fenBefore, uci);
    chessAfter = applied.chess;
    move = applied.move;
  } catch {
    return motifs;
  }
  if (!move) return motifs;

  const mover: Side = move.color;
  const enemy: Side = mover === 'w' ? 'b' : 'w';
  const from = move.from as Square;
  const to = move.to as Square;
  const movedPiece = chessAfter.get(to);
  if (!movedPiece) return motifs;

  const mainArrowColor = isMissed ? '#81b64c' : '#38bdf8';
  const tacticArrowColor = '#f59e0b';

  // 1. Checkmate & Back-Rank Mate
  if (chessAfter.isCheckmate()) {
    const enemyKingSq = findKingSquare(chessAfter, enemy);
    const backRank = enemy === 'w' ? '1' : '8';
    const isBackRank =
      enemyKingSq !== null &&
      enemyKingSq[1] === backRank &&
      (movedPiece.type === 'r' || movedPiece.type === 'q') &&
      to[1] === backRank;

    motifs.push({
      type: isBackRank ? 'back_rank' : 'checkmate',
      label: isBackRank ? 'Back-Rank Checkmate' : 'Checkmate',
      summary: isMissed
        ? `${move.san} delivers ${isBackRank ? 'a back-rank ' : ''}checkmate on the spot.`
        : `${move.san} delivers ${isBackRank ? 'a back-rank ' : ''}checkmate!`,
      squares: enemyKingSq ? [to, enemyKingSq] : [to],
      arrows: [{ from, to, color: mainArrowColor }],
      side: mover,
      isMissed,
    });
  }

  // 2. Discovered Check & Double Check
  const enemyKingSq = findKingSquare(chessAfter, enemy);
  let foundDiscoveredCheck = false;
  if (chessAfter.inCheck() && enemyKingSq) {
    const kingAttackers = getAttackersOfSquare(chessAfter, enemyKingSq, mover);
    const uncoveredSliders = kingAttackers.filter(
      (a) =>
        a.square !== to &&
        (a.type === 'b' || a.type === 'r' || a.type === 'q') &&
        isBetweenOnRay(a.square, from, enemyKingSq)
    );

    if (uncoveredSliders.length > 0) {
      foundDiscoveredCheck = true;
      const slider = uncoveredSliders[0];
      const isDoubleCheck = kingAttackers.length >= 2;
      const arrows: BoardArrow[] = [
        { from, to, color: mainArrowColor },
        { from: slider.square, to: enemyKingSq, color: tacticArrowColor },
      ];
      const squares: string[] = [from, to, slider.square, enemyKingSq];

      // Check if the moving piece ALSO attacks a valuable enemy piece (classic discovered check winning material!)
      const sideTargets = getEnemyTargetsAttackedByPiece(chessAfter, to, mover).filter(
        (t) => t.type !== 'k' && PIECE_VALUES[t.type] >= 3
      );
      let extraText = '';
      if (sideTargets.length > 0) {
        const bestTarget = sideTargets.sort((a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type])[0];
        arrows.push({ from: to, to: bestTarget.square, color: '#ef4444' });
        squares.push(bestTarget.square);
        extraText = ` while attacking the ${PIECE_NAMES[bestTarget.type]} on ${bestTarget.square}`;
      }

      motifs.push({
        type: isDoubleCheck ? 'double_check' : 'discovered_check',
        label: isDoubleCheck ? 'Double Check' : 'Discovered Check',
        summary: `${move.san} moves the ${PIECE_NAMES[move.piece]} off ${from}, uncovering a ${PIECE_NAMES[slider.type]} check from ${slider.square} to ${enemyKingSq}${extraText}.`,
        squares,
        arrows,
        side: mover,
        isMissed,
      });
    }
  }

  // 3. Discovered Attack (non-check) on Queen / Rook / undefended minor piece
  if (!foundDiscoveredCheck) {
    const [ff, fr] = sqToCoords(from);
    for (const [df, dr] of ALL_DIRS) {
      // Search backward from `from` for a friendly slider
      let bf = ff - df;
      let br = fr - dr;
      let slider: { square: Square; type: PieceSymbol } | null = null;
      while (bf >= 0 && bf <= 7 && br >= 0 && br <= 7) {
        const sq = coordsToSq(bf, br)!;
        const p = chessAfter.get(sq);
        if (p) {
          if (p.color === mover && sliderMatchesDir(p.type, df, dr)) {
            slider = { square: sq, type: p.type };
          }
          break;
        }
        bf -= df;
        br -= dr;
      }
      if (!slider) continue;

      // Search forward from `from` for an enemy piece
      let tf = ff + df;
      let tr = fr + dr;
      while (tf >= 0 && tf <= 7 && tr >= 0 && tr <= 7) {
        const sq = coordsToSq(tf, tr)!;
        const p = chessAfter.get(sq);
        if (p) {
          if (p.color === enemy && p.type !== 'k' && p.type !== 'p') {
            const defenders = getAttackersOfSquare(chessAfter, sq, enemy);
            const valuable =
              PIECE_VALUES[p.type] > PIECE_VALUES[slider.type] ||
              PIECE_VALUES[p.type] >= 5 ||
              defenders.length === 0;
            if (valuable) {
              motifs.push({
                type: 'discovered_attack',
                label: 'Discovered Attack',
                summary: `${move.san} clears ${from}, unleashing the ${PIECE_NAMES[slider.type]} on ${slider.square} against the ${PIECE_NAMES[p.type]} on ${sq}.`,
                squares: [from, to, slider.square, sq],
                arrows: [
                  { from, to, color: mainArrowColor },
                  { from: slider.square, to: sq, color: tacticArrowColor },
                ],
                side: mover,
                isMissed,
              });
            }
          }
          break;
        }
        tf += df;
        tr += dr;
      }
    }
  }

  // 4. Fork (double attack by the moved piece)
  const directTargets = getEnemyTargetsAttackedByPiece(chessAfter, to, mover);
  const meaningfulTargets = directTargets.filter((t) => {
    if (t.type === 'k') return true;
    if (t.type === 'p') return false;
    const defenders = getAttackersOfSquare(chessAfter, t.square, enemy);
    // Valuable if worth more than moved piece, or a Queen/Rook, or undefended
    return PIECE_VALUES[t.type] > PIECE_VALUES[movedPiece.type] || PIECE_VALUES[t.type] >= 5 || defenders.length === 0;
  });

  if (meaningfulTargets.length >= 2) {
    // Check that the forking piece isn't simply immediately captured for free unless it's a check or pawn fork
    const attackersOnForker = getAttackersOfSquare(chessAfter, to, enemy);
    const defendersOfForker = getAttackersOfSquare(chessAfter, to, mover);
    const forkerSafe =
      attackersOnForker.length === 0 ||
      defendersOfForker.length > 0 ||
      movedPiece.type === 'p' ||
      attackersOnForker.every((a) => PIECE_VALUES[a.type] >= PIECE_VALUES[movedPiece.type]);

    if (forkerSafe) {
      const sorted = meaningfulTargets.sort((a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]);
      const t1 = sorted[0];
      const t2 = sorted[1];
      const forkName =
        movedPiece.type === 'n'
          ? 'Knight Fork'
          : movedPiece.type === 'p'
          ? 'Pawn Fork'
          : movedPiece.type === 'q'
          ? 'Queen Fork'
          : 'Fork';
      motifs.push({
        type: 'fork',
        label: forkName,
        summary: `${move.san} forks the ${PIECE_NAMES[t1.type]} on ${t1.square} and the ${PIECE_NAMES[t2.type]} on ${t2.square}.`,
        squares: [to, t1.square, t2.square],
        arrows: [
          { from, to, color: mainArrowColor },
          { from: to, to: t1.square, color: tacticArrowColor },
          { from: to, to: t2.square, color: tacticArrowColor },
        ],
        side: mover,
        isMissed,
      });
    }
  }

  // 5. Pin & Skewer (when moving a slider)
  if (movedPiece.type === 'b' || movedPiece.type === 'r' || movedPiece.type === 'q') {
    const dirs = movedPiece.type === 'r' ? ORTHO_DIRS : movedPiece.type === 'b' ? DIAG_DIRS : ALL_DIRS;
    const [tf, tr] = sqToCoords(to);

    for (const [df, dr] of dirs) {
      let f = tf + df;
      let r = tr + dr;
      let firstEnemy: { square: Square; type: PieceSymbol } | null = null;
      let secondEnemy: { square: Square; type: PieceSymbol } | null = null;

      while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
        const sq = coordsToSq(f, r)!;
        const p = chessAfter.get(sq);
        if (p) {
          if (p.color !== enemy) break;
          if (!firstEnemy) {
            firstEnemy = { square: sq, type: p.type };
          } else {
            secondEnemy = { square: sq, type: p.type };
            break;
          }
        }
        f += df;
        r += dr;
      }

      if (firstEnemy && secondEnemy) {
        if (secondEnemy.type === 'k' && firstEnemy.type !== 'p') {
          motifs.push({
            type: 'pin',
            label: 'Absolute Pin',
            summary: `${move.san} pins the ${PIECE_NAMES[firstEnemy.type]} on ${firstEnemy.square} to the king on ${secondEnemy.square}.`,
            squares: [to, firstEnemy.square, secondEnemy.square],
            arrows: [
              { from, to, color: mainArrowColor },
              { from: to, to: secondEnemy.square, color: tacticArrowColor },
            ],
            side: mover,
            isMissed,
          });
        } else if (
          firstEnemy.type !== 'p' &&
          PIECE_VALUES[secondEnemy.type] > PIECE_VALUES[firstEnemy.type] &&
          PIECE_VALUES[secondEnemy.type] >= 5
        ) {
          motifs.push({
            type: 'pin',
            label: 'Pin',
            summary: `${move.san} pins the ${PIECE_NAMES[firstEnemy.type]} on ${firstEnemy.square} against the ${PIECE_NAMES[secondEnemy.type]} on ${secondEnemy.square}.`,
            squares: [to, firstEnemy.square, secondEnemy.square],
            arrows: [
              { from, to, color: mainArrowColor },
              { from: to, to: secondEnemy.square, color: tacticArrowColor },
            ],
            side: mover,
            isMissed,
          });
        } else if (
          (firstEnemy.type === 'k' && PIECE_VALUES[secondEnemy.type] >= 3) ||
          (PIECE_VALUES[firstEnemy.type] >= 5 &&
            PIECE_VALUES[firstEnemy.type] > PIECE_VALUES[secondEnemy.type] &&
            PIECE_VALUES[secondEnemy.type] >= 3)
        ) {
          motifs.push({
            type: 'skewer',
            label: 'Skewer',
            summary: `${move.san} skewers the ${PIECE_NAMES[firstEnemy.type]} on ${firstEnemy.square}, exposing the ${PIECE_NAMES[secondEnemy.type]} behind it on ${secondEnemy.square}.`,
            squares: [to, firstEnemy.square, secondEnemy.square],
            arrows: [
              { from, to, color: mainArrowColor },
              { from: to, to: secondEnemy.square, color: tacticArrowColor },
            ],
            side: mover,
            isMissed,
          });
        }
      }
    }
  }

  // 6. Capturing a Hanging / Undefended Piece (or winning material cleanly)
  if (move.captured && move.captured !== 'p') {
    const enemyDefendersBefore = getAttackersOfSquare(chessBefore, to, enemy);
    const capturedVal = PIECE_VALUES[move.captured];
    const moverVal = PIECE_VALUES[move.piece];
    if (enemyDefendersBefore.length === 0) {
      motifs.push({
        type: 'hanging_piece',
        label: 'Free Piece',
        summary: isMissed
          ? `The ${PIECE_NAMES[move.captured]} on ${to} was completely undefended—${move.san} wins it for free.`
          : `${move.san} captures an undefended ${PIECE_NAMES[move.captured]} on ${to}.`,
        squares: [from, to],
        arrows: [{ from, to, color: mainArrowColor }],
        side: mover,
        isMissed,
      });
    } else if (capturedVal > moverVal) {
      motifs.push({
        type: 'hanging_piece',
        label: 'Material Gain',
        summary: `${move.san} wins the ${PIECE_NAMES[move.captured]} on ${to} for a lesser piece.`,
        squares: [from, to],
        arrows: [{ from, to, color: mainArrowColor }],
        side: mover,
        isMissed,
      });
    }
  }

  // 7. Promotion
  if (move.promotion) {
    motifs.push({
      type: 'promotion',
      label: 'Pawn Promotion',
      summary: `${move.san} promotes the pawn into a ${PIECE_NAMES[move.promotion]} on ${to}.`,
      squares: [from, to],
      arrows: [{ from, to, color: mainArrowColor }],
      side: mover,
      isMissed,
    });
  }

  // Deduplicate by type
  const seen = new Set<string>();
  return motifs.filter((m) => {
    const key = `${m.type}:${m.isMissed}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Full move tactical analysis comparing the player's actual move vs Stockfish's best move
 * and the opponent's refutation line.
 */
export function analyzeMoveTactics(params: {
  fenBefore: string;
  fenAfter: string;
  playedUci: string;
  playedSan: string;
  bestMoveUci: string;
  bestMoveSan: string;
  refutationFirstUci?: string;
  refutationFirstSan?: string;
  side: Side;
  classification: MoveClassification;
  mateBefore: number | null;
  mateAfter: number | null;
  winProbDrop: number;
}): { motifs: TacticalMotif[]; fallbackExplanation: string } {
  const {
    fenBefore,
    fenAfter,
    playedUci,
    playedSan,
    bestMoveUci,
    bestMoveSan,
    refutationFirstUci,
    refutationFirstSan,
    side,
    classification,
    mateBefore,
    mateAfter,
    winProbDrop,
  } = params;

  const motifs: TacticalMotif[] = [];
  const isError =
    classification === 'blunder' ||
    classification === 'mistake' ||
    classification === 'miss' ||
    classification === 'inaccuracy';

  const sideSign = side === 'w' ? 1 : -1;
  const hadForcedMate = mateBefore !== null && Math.sign(mateBefore) === sideSign;
  const keptForcedMate = mateAfter !== null && Math.sign(mateAfter) === sideSign;
  const allowedForcedMate =
    (mateBefore === null || Math.sign(mateBefore) !== -sideSign) &&
    mateAfter !== null &&
    Math.sign(mateAfter) === -sideSign;

  // Missed forced checkmate
  if (hadForcedMate && !keptForcedMate && bestMoveUci) {
    const n = Math.abs(mateBefore!);
    motifs.push({
      type: 'missed_mate',
      label: `Missed Mate in ${n}`,
      summary: `${bestMoveSan} started a forced checkmate in ${n} moves, which was missed with ${playedSan}.`,
      squares: [bestMoveUci.slice(0, 2), bestMoveUci.slice(2, 4)],
      arrows: [{ from: bestMoveUci.slice(0, 2), to: bestMoveUci.slice(2, 4), color: '#81b64c' }],
      side,
      isMissed: true,
    });
  }

  // Allowed forced checkmate
  if (allowedForcedMate) {
    const n = Math.abs(mateAfter!);
    const arrows: BoardArrow[] = [];
    if (refutationFirstUci && refutationFirstUci.length >= 4) {
      arrows.push({ from: refutationFirstUci.slice(0, 2), to: refutationFirstUci.slice(2, 4), color: '#ef4444' });
    }
    motifs.push({
      type: 'forced_mate',
      label: `Allows Mate in ${n}`,
      summary: `${playedSan} walks into a forced checkmate in ${n}${refutationFirstSan ? ` starting with ${refutationFirstSan}` : ''}.`,
      squares: [playedUci.slice(2, 4)],
      arrows,
      side,
      isMissed: false,
    });
  }

  // If the move was an error/miss and different from best move, inspect what tactics the BEST move had!
  if (isError && bestMoveUci && bestMoveUci !== playedUci) {
    const missedMotifs = detectMotifsForMove(fenBefore, bestMoveUci, true);
    motifs.push(...missedMotifs);

    // Also inspect what tactical punishment the opponent's refutation has (e.g., hung a piece, allowed a fork/discovered check!)
    if (refutationFirstUci && winProbDrop >= 10) {
      const refutationMotifs = detectMotifsForMove(fenAfter, refutationFirstUci, false);
      for (const rm of refutationMotifs) {
        if (rm.type === 'hanging_piece') {
          motifs.push({
            ...rm,
            label: 'Hung a Piece',
            summary: `${playedSan} leaves material hanging—the opponent can punish it immediately with ${refutationFirstSan || refutationFirstUci}.`,
            arrows: [
              {
                from: refutationFirstUci.slice(0, 2),
                to: refutationFirstUci.slice(2, 4),
                color: '#ef4444',
              },
            ],
            side,
            isMissed: false,
          });
        } else if (
          rm.type === 'discovered_check' ||
          rm.type === 'double_check' ||
          rm.type === 'fork' ||
          rm.type === 'pin' ||
          rm.type === 'skewer' ||
          rm.type === 'back_rank'
        ) {
          motifs.push({
            ...rm,
            label: `Allows ${rm.label}`,
            summary: `${playedSan} allows the opponent a ${rm.label.toLowerCase()} with ${refutationFirstSan || refutationFirstUci}.`,
            arrows: rm.arrows.map((a) => ({ ...a, color: '#ef4444' })),
            side,
            isMissed: false,
          });
        }
      }
    }
  } else {
    // Good/Great/Best/Brilliant move — inspect motifs of the played move itself!
    const playedMotifs = detectMotifsForMove(fenBefore, playedUci, false);
    motifs.push(...playedMotifs);

    if (classification === 'brilliant') {
      motifs.push({
        type: 'sacrifice',
        label: 'Brilliant Sacrifice',
        summary: `${playedSan} is a bold tactical sacrifice that maintains a strong advantage.`,
        squares: [playedUci.slice(0, 2), playedUci.slice(2, 4)],
        arrows: [{ from: playedUci.slice(0, 2), to: playedUci.slice(2, 4), color: '#22d3ee' }],
        side,
        isMissed: false,
      });
    }
  }

  // Deduplicate keeping highest-signal motifs first
  const priorityOrder: Record<string, number> = {
    missed_mate: 1,
    forced_mate: 2,
    double_check: 3,
    discovered_check: 4,
    back_rank: 5,
    checkmate: 6,
    fork: 7,
    discovered_attack: 8,
    skewer: 9,
    pin: 10,
    sacrifice: 11,
    hanging_piece: 12,
    promotion: 13,
  };

  const unique = new Map<string, TacticalMotif>();
  for (const m of motifs) {
    const key = `${m.type}:${m.label}`;
    if (!unique.has(key)) unique.set(key, m);
  }
  const sortedMotifs = Array.from(unique.values()).sort(
    (a, b) => (priorityOrder[a.type] ?? 50) - (priorityOrder[b.type] ?? 50)
  );

  const fallbackExplanation = buildFallbackExplanation({
    playedSan,
    bestMoveSan,
    classification,
    motifs: sortedMotifs,
    refutationFirstSan,
  });

  return { motifs: sortedMotifs, fallbackExplanation };
}

function buildFallbackExplanation(params: {
  playedSan: string;
  bestMoveSan: string;
  classification: MoveClassification;
  motifs: TacticalMotif[];
  refutationFirstSan?: string;
}): string {
  const { playedSan, bestMoveSan, classification, motifs, refutationFirstSan } = params;

  if (motifs.length > 0) {
    const primary = motifs[0];
    if (primary.isMissed) {
      return `Missed ${primary.label}! ${primary.summary}`;
    }
    return primary.summary;
  }

  switch (classification) {
    case 'brilliant':
      return `${playedSan} is a brilliant move—finding a deep tactical idea under pressure.`;
    case 'great':
      return `${playedSan} is a great find! It was the key move to keep your advantage.`;
    case 'best':
      return `${playedSan} is the strongest move in the position.`;
    case 'book':
      return `${playedSan} is a standard opening book move.`;
    case 'excellent':
      return `${playedSan} is an excellent move, right alongside ${bestMoveSan}.`;
    case 'good':
      return `${playedSan} is a solid move, though ${bestMoveSan} was slightly more accurate.`;
    case 'inaccuracy':
      return `${playedSan} is a small inaccuracy. ${bestMoveSan} kept better control of the position.`;
    case 'mistake':
      return `${playedSan} is a mistake that gives up ground${refutationFirstSan ? ` after ${refutationFirstSan}` : ''}. ${bestMoveSan} was much stronger.`;
    case 'miss':
      return `You missed a big chance! Playing ${bestMoveSan} instead of ${playedSan} would have put you clearly ahead.`;
    case 'blunder':
      return `${playedSan} is a costly blunder${refutationFirstSan ? ` allowing ${refutationFirstSan}` : ''}. Playing ${bestMoveSan} would have avoided the trouble.`;
  }
}
