import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import type { BoardArrow, BoardThemeId, MoveClassification } from '../../shared/types';
import { BOARD_THEMES, CLASSIFICATION_META } from '../utils/themes';
import { ChessPiece, type PieceCode } from './ChessPieces';

interface BoardWithBadgeProps {
  fen: string;
  orientation: 'white' | 'black';
  themeId: BoardThemeId;
  arePiecesDraggable?: boolean;
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  highlightSquares?: string[];
  badge?: { square: string; classification: MoveClassification } | null;
  onMoveAttempt?: (from: string, to: string, promotion?: string) => boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'];

function squareToGridCoords(
  sq: string,
  orientation: 'white' | 'black'
): { col: number; row: number } | null {
  if (!sq || sq.length !== 2) return null;
  const file = sq.charCodeAt(0) - 97;
  const rank = Number(sq[1]) - 1;
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return {
    col: orientation === 'white' ? file : 7 - file,
    row: orientation === 'white' ? 7 - rank : rank,
  };
}

function pointToSquare(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  orientation: 'white' | 'black'
): Square | null {
  const relX = clientX - rect.left;
  const relY = clientY - rect.top;
  if (relX < 0 || relY < 0 || relX >= rect.width || relY >= rect.height) return null;
  const col = Math.floor((relX / rect.width) * 8);
  const row = Math.floor((relY / rect.height) * 8);
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  const fileIdx = orientation === 'white' ? col : 7 - col;
  const rankIdx = orientation === 'white' ? 7 - row : row;
  return `${FILES[fileIdx]}${RANKS[rankIdx]}` as Square;
}

export const BoardWithBadge: React.FC<BoardWithBadgeProps> = ({
  fen,
  orientation,
  themeId,
  arePiecesDraggable = true,
  lastMove,
  arrows = [],
  highlightSquares = [],
  badge,
  onMoveAttempt,
}) => {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
    color: 'w' | 'b';
  } | null>(null);
  const [dragging, setDragging] = useState<{
    from: Square;
    piece: PieceCode;
    startX: number;
    startY: number;
    x: number;
    y: number;
    moved: boolean;
    wasAlreadySelected: boolean;
  } | null>(null);
  const [userArrows, setUserArrows] = useState<BoardArrow[]>([]);
  const rightDragStartRef = useRef<Square | null>(null);

  const theme = BOARD_THEMES[themeId] || BOARD_THEMES.classic;

  // Clear selection/user drawings when position changes
  useEffect(() => {
    setSelectedSquare(null);
    setPendingPromotion(null);
    setDragging(null);
    setUserArrows([]);
  }, [fen]);

  const parsed = useMemo(() => {
    try {
      const chess = new Chess(fen);
      const pieces = new Map<Square, PieceCode>();
      let checkedKingSq: Square | null = null;
      const inCheck = chess.inCheck();
      const turn = chess.turn();

      for (const row of chess.board()) {
        for (const sq of row) {
          if (!sq) continue;
          const code = `${sq.color}${sq.type.toUpperCase()}` as PieceCode;
          pieces.set(sq.square, code);
          if (inCheck && sq.type === 'k' && sq.color === turn) {
            checkedKingSq = sq.square;
          }
        }
      }
      return { chess, pieces, checkedKingSq, turn };
    } catch {
      return {
        chess: new Chess(),
        pieces: new Map<Square, PieceCode>(),
        checkedKingSq: null,
        turn: 'w' as const,
      };
    }
  }, [fen]);

  const legalDestinations = useMemo(() => {
    const origin = dragging?.from || selectedSquare;
    if (!origin || !arePiecesDraggable) return new Map<Square, { capture: boolean; promotion: boolean }>();
    try {
      const moves = parsed.chess.moves({ square: origin, verbose: true });
      const map = new Map<Square, { capture: boolean; promotion: boolean }>();
      for (const m of moves) {
        map.set(m.to as Square, {
          capture: Boolean(m.captured),
          promotion: Boolean(m.promotion),
        });
      }
      return map;
    } catch {
      return new Map();
    }
  }, [parsed.chess, dragging?.from, selectedSquare, arePiecesDraggable]);

  const executeMoveOrPromptPromotion = (from: Square, to: Square) => {
    if (!onMoveAttempt) return false;
    const moves = parsed.chess.moves({ square: from, verbose: true });
    const matching = moves.filter((m) => m.to === to);
    if (matching.length === 0) return false;

    if (matching.some((m) => m.promotion)) {
      setPendingPromotion({ from, to, color: parsed.turn });
      setSelectedSquare(null);
      return true;
    }
    const ok = onMoveAttempt(from, to);
    setSelectedSquare(null);
    return ok;
  };

  // Global pointer move / up listeners for smooth mouse + touch drag-and-drop
  useEffect(() => {
    if (!dragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      setDragging((prev) => {
        if (!prev) return null;
        const moved =
          prev.moved || Math.hypot(e.clientX - prev.startX, e.clientY - prev.startY) > 5;
        return {
          ...prev,
          x: e.clientX,
          y: e.clientY,
          moved,
        };
      });
    };

    const handlePointerUp = (e: PointerEvent) => {
      const rect = boardRef.current?.getBoundingClientRect();
      const targetSq = rect ? pointToSquare(e.clientX, e.clientY, rect, orientation) : null;
      const fromSq = dragging.from;
      const wasMoved = dragging.moved;
      const wasAlreadySelected = dragging.wasAlreadySelected;
      setDragging(null);

      if (wasMoved && targetSq && targetSq !== fromSq) {
        executeMoveOrPromptPromotion(fromSq, targetSq);
      } else if (!wasMoved) {
        setSelectedSquare(wasAlreadySelected ? null : fromSq);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, orientation, fen]);

  const handleSquarePointerDown = (e: React.PointerEvent, sq: Square) => {
    if (e.button === 2) {
      rightDragStartRef.current = sq;
      return;
    }
    if (e.button !== 0) return;

    // Clear right-click user arrows on left click
    if (userArrows.length > 0) setUserArrows([]);

    if (!arePiecesDraggable || !onMoveAttempt || pendingPromotion) return;

    // If clicking a legal destination for an already-selected piece, move immediately
    if (selectedSquare && legalDestinations.has(sq)) {
      executeMoveOrPromptPromotion(selectedSquare, sq);
      return;
    }

    const piece = parsed.pieces.get(sq);
    if (piece && piece[0] === parsed.turn) {
      e.preventDefault();
      const wasAlreadySelected = selectedSquare === sq;
      setSelectedSquare(sq);
      setDragging({
        from: sq,
        piece,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: false,
        wasAlreadySelected,
      });
    } else {
      setSelectedSquare(null);
    }
  };

  const handleSquarePointerUpRight = (e: React.PointerEvent, sq: Square) => {
    if (e.button !== 2) return;
    const start = rightDragStartRef.current;
    rightDragStartRef.current = null;
    if (start && start !== sq) {
      setUserArrows((prev) => {
        const exists = prev.some((a) => a.from === start && a.to === sq);
        if (exists) return prev.filter((a) => !(a.from === start && a.to === sq));
        return [...prev, { from: start, to: sq, color: 'rgba(245, 158, 11, 0.85)' }];
      });
    }
  };

  const orderedSquares = useMemo(() => {
    const squares: Array<{ sq: Square; col: number; row: number; isLight: boolean }> = [];
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const fileIdx = orientation === 'white' ? col : 7 - col;
        const rankIdx = orientation === 'white' ? 7 - row : row;
        const sq = `${FILES[fileIdx]}${RANKS[rankIdx]}` as Square;
        const isLight = (fileIdx + rankIdx) % 2 === 1;
        squares.push({ sq, col, row, isLight });
      }
    }
    return squares;
  }, [orientation]);

  const allArrows = [...arrows, ...userArrows].filter((a) => a.from && a.to && a.from !== a.to);
  const badgeCoords = badge ? squareToGridCoords(badge.square, orientation) : null;
  const badgeMeta = badge ? CLASSIFICATION_META[badge.classification] : null;
  const highlightSet = useMemo(() => new Set(highlightSquares), [highlightSquares]);

  return (
    <div
      ref={boardRef}
      onContextMenu={(e) => e.preventDefault()}
      className="relative w-full aspect-square rounded-lg overflow-hidden shadow-2xl border border-white/10 select-none touch-none"
      data-testid="chessley-board"
    >
      {/* 8x8 Grid */}
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {orderedSquares.map(({ sq, col, row, isLight }) => {
          const piece = parsed.pieces.get(sq);
          const isBeingDragged = dragging?.from === sq && dragging.moved;
          const isLastFrom = lastMove?.from === sq;
          const isLastTo = lastMove?.to === sq;
          const isSelected = selectedSquare === sq;
          const isCheckedKing = parsed.checkedKingSq === sq;
          const isMotifHighlighted = highlightSet.has(sq);
          const legalInfo = legalDestinations.get(sq);

          const baseColor = isLight ? theme.light : theme.dark;
          const coordColor = isLight ? theme.dark : theme.light;

          return (
            <div
              key={sq}
              data-square={sq}
              onPointerDown={(e) => handleSquarePointerDown(e, sq)}
              onPointerUp={(e) => handleSquarePointerUpRight(e, sq)}
              className={`relative flex items-center justify-center ${
                arePiecesDraggable && piece && piece[0] === parsed.turn
                  ? 'cursor-grab active:cursor-grabbing'
                  : legalInfo
                  ? 'cursor-pointer'
                  : 'cursor-default'
              }`}
              style={{ backgroundColor: baseColor }}
            >
              {/* Last move / selection tint */}
              {(isLastFrom || isLastTo || isSelected) && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    backgroundColor: isSelected
                      ? 'rgba(250, 204, 21, 0.52)'
                      : isLastTo
                      ? theme.highlightTo
                      : theme.highlightFrom,
                  }}
                />
              )}

              {/* Check red radial highlight */}
              {isCheckedKing && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'radial-gradient(circle, rgba(239,68,68,0.9) 0%, rgba(220,38,38,0.5) 58%, transparent 80%)',
                  }}
                />
              )}

              {/* Tactical motif square ring */}
              {isMotifHighlighted && (
                <div className="pointer-events-none absolute inset-0 ring-3 ring-inset ring-amber-400/90" />
              )}

              {/* Rank coordinate on left edge */}
              {col === 0 && (
                <span
                  className="pointer-events-none absolute top-0.5 left-1 text-[10px] sm:text-[11px] font-bold leading-none"
                  style={{ color: coordColor }}
                >
                  {sq[1]}
                </span>
              )}

              {/* File coordinate on bottom edge */}
              {row === 7 && (
                <span
                  className="pointer-events-none absolute bottom-0.5 right-1 text-[10px] sm:text-[11px] font-bold leading-none"
                  style={{ color: coordColor }}
                >
                  {sq[0]}
                </span>
              )}

              {/* Legal move dot / capture ring */}
              {legalInfo && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
                  {legalInfo.capture ? (
                    <div className="w-[84%] h-[84%] rounded-full border-[5px] border-black/25" />
                  ) : (
                    <div className="w-[28%] h-[28%] rounded-full bg-black/25" />
                  )}
                </div>
              )}

              {/* Piece */}
              {piece && !isBeingDragged && (
                <div className="relative z-[5] w-[88%] h-[88%] pointer-events-none drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]">
                  <ChessPiece code={piece} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* SVG Arrows Overlay */}
      {allArrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="pointer-events-none absolute inset-0 w-full h-full z-15"
        >
          <defs>
            {allArrows.map((arrow, i) => (
              <marker
                key={`m-${i}`}
                id={`chessley-arrow-${i}`}
                markerWidth="4"
                markerHeight="4"
                refX="2.4"
                refY="2"
                orient="auto"
              >
                <path d="M0,0.4 L3.6,2 L0,3.6 Z" fill={arrow.color} />
              </marker>
            ))}
          </defs>
          {allArrows.map((arrow, i) => {
            const c1 = squareToGridCoords(arrow.from, orientation);
            const c2 = squareToGridCoords(arrow.to, orientation);
            if (!c1 || !c2) return null;
            const x1 = c1.col * 100 + 50;
            const y1 = c1.row * 100 + 50;
            const x2 = c2.col * 100 + 50;
            const y2 = c2.row * 100 + 50;
            const dx = x2 - x1;
            const dy = y2 - y1;
            const len = Math.hypot(dx, dy);
            if (len < 1) return null;
            const trimEnd = 22;
            const ex = x1 + (dx * (len - trimEnd)) / len;
            const ey = y1 + (dy * (len - trimEnd)) / len;

            return (
              <line
                key={`${arrow.from}-${arrow.to}-${i}`}
                x1={x1}
                y1={y1}
                x2={ex}
                y2={ey}
                stroke={arrow.color}
                strokeWidth="16"
                strokeLinecap="round"
                opacity="0.8"
                markerEnd={`url(#chessley-arrow-${i})`}
              />
            );
          })}
        </svg>
      )}

      {/* Move Classification Badge Overlay */}
      {badgeCoords && badgeMeta && (
        <div
          className="pointer-events-none absolute z-20 flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-full font-extrabold text-[11px] sm:text-xs text-[#161512] shadow-lg ring-2 ring-[#161512]"
          style={{
            left: `calc(${(badgeCoords.col + 1) * 12.5}% - 14px)`,
            top: `calc(${badgeCoords.row * 12.5}% - 2px)`,
            backgroundColor: badgeMeta.color,
          }}
          title={badgeMeta.label}
        >
          {badgeMeta.symbol}
        </div>
      )}

      {/* Promotion Picker Modal */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-30 bg-black/60 flex items-center justify-center"
          onClick={() => setPendingPromotion(null)}
        >
          <div
            className="rounded-2xl bg-[#1e1d19] border border-white/20 p-4 shadow-2xl space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-xs font-bold text-center text-zinc-200">
              Promote pawn to:
            </div>
            <div className="flex items-center gap-2">
              {(['q', 'r', 'b', 'n'] as const).map((promo) => {
                const code = `${pendingPromotion.color}${promo.toUpperCase()}` as PieceCode;
                return (
                  <button
                    key={promo}
                    onClick={() => {
                      const { from, to } = pendingPromotion;
                      setPendingPromotion(null);
                      onMoveAttempt?.(from, to, promo);
                    }}
                    className="w-14 h-14 p-1.5 rounded-xl bg-[#2c2a25] hover:bg-[#81b64c]/30 border border-white/15 hover:border-[#81b64c] transition"
                  >
                    <ChessPiece code={code} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Floating Drag Ghost */}
      {dragging && dragging.moved && (
        <div
          className="pointer-events-none fixed z-50 w-16 h-16 -translate-x-1/2 -translate-y-1/2 drop-shadow-xl"
          style={{ left: dragging.x, top: dragging.y }}
        >
          <ChessPiece code={dragging.piece} />
        </div>
      )}
    </div>
  );
};
