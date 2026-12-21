import React, { useMemo, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess, type Square } from 'chess.js';
import type { BoardArrow, BoardThemeId, MoveClassification } from '../../shared/types';
import { BOARD_THEMES, CLASSIFICATION_META } from '../utils/themes';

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
  boardWidth?: number;
}

function squareToPercent(sq: string, orientation: 'white' | 'black'): { left: number; top: number } | null {
  if (!sq || sq.length !== 2) return null;
  const file = sq.charCodeAt(0) - 97; // 0..7
  const rank = Number(sq[1]) - 1; // 0..7
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;

  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;
  return {
    left: (col + 1) * 12.5,
    top: row * 12.5,
  };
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
  boardWidth,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const theme = BOARD_THEMES[themeId] || BOARD_THEMES.classic;

  const legalDestinations = useMemo(() => {
    if (!selectedSquare || !arePiecesDraggable) return new Map<string, boolean>();
    try {
      const chess = new Chess(fen);
      const moves = chess.moves({ square: selectedSquare, verbose: true });
      const map = new Map<string, boolean>();
      for (const m of moves) {
        map.set(m.to, Boolean(m.captured));
      }
      return map;
    } catch {
      return new Map<string, boolean>();
    }
  }, [fen, selectedSquare, arePiecesDraggable]);

  const customSquareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (lastMove) {
      styles[lastMove.from] = { backgroundColor: theme.highlightFrom };
      styles[lastMove.to] = { backgroundColor: theme.highlightTo };
    }
    for (const sq of highlightSquares) {
      styles[sq] = {
        ...styles[sq],
        boxShadow: 'inset 0 0 0 3px rgba(245, 158, 11, 0.85)',
      };
    }
    if (selectedSquare) {
      styles[selectedSquare] = {
        ...styles[selectedSquare],
        backgroundColor: 'rgba(250, 204, 21, 0.55)',
      };
    }
    for (const [sq, isCapture] of legalDestinations.entries()) {
      styles[sq] = {
        ...styles[sq],
        background: isCapture
          ? 'radial-gradient(circle, transparent 62%, rgba(0,0,0,0.28) 64%, rgba(0,0,0,0.28) 78%, transparent 80%)'
          : 'radial-gradient(circle, rgba(0,0,0,0.26) 22%, transparent 24%)',
      };
    }
    // Check indicator on king square
    try {
      const c = new Chess(fen);
      if (c.inCheck()) {
        const turn = c.turn();
        for (const row of c.board()) {
          for (const piece of row) {
            if (piece && piece.type === 'k' && piece.color === turn) {
              styles[piece.square] = {
                ...styles[piece.square],
                background: 'radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(220,38,38,0.45) 60%, transparent 78%)',
              };
            }
          }
        }
      }
    } catch {
      // ignore invalid FEN
    }
    return styles;
  }, [lastMove, highlightSquares, selectedSquare, legalDestinations, theme, fen]);

  const formattedArrows = useMemo(
    () =>
      arrows
        .filter((a) => a.from && a.to && a.from !== a.to)
        .map((a) => [a.from as Square, a.to as Square, a.color] as [Square, Square, string]),
    [arrows]
  );

  const handleSquareClick = (square: Square) => {
    if (!arePiecesDraggable || !onMoveAttempt) return;

    if (selectedSquare && legalDestinations.has(square)) {
      const ok = onMoveAttempt(selectedSquare, square, 'q');
      setSelectedSquare(null);
      if (ok) return;
    }

    try {
      const chess = new Chess(fen);
      const piece = chess.get(square);
      if (piece && piece.color === chess.turn()) {
        setSelectedSquare(square === selectedSquare ? null : square);
      } else {
        setSelectedSquare(null);
      }
    } catch {
      setSelectedSquare(null);
    }
  };

  const handleDrop = (sourceSquare: Square, targetSquare: Square, piece: string) => {
    setSelectedSquare(null);
    if (!onMoveAttempt) return false;
    const promo = piece?.[1]?.toLowerCase() || 'q';
    return onMoveAttempt(sourceSquare, targetSquare, promo);
  };

  const badgePos = badge ? squareToPercent(badge.square, orientation) : null;
  const badgeMeta = badge ? CLASSIFICATION_META[badge.classification] : null;

  return (
    <div className="relative w-full aspect-square rounded-lg overflow-hidden shadow-2xl border border-white/10">
      <Chessboard
        id="chessley-board"
        position={fen}
        boardOrientation={orientation}
        arePiecesDraggable={arePiecesDraggable}
        onPieceDrop={handleDrop}
        onSquareClick={handleSquareClick}
        customDarkSquareStyle={{ backgroundColor: theme.dark }}
        customLightSquareStyle={{ backgroundColor: theme.light }}
        customSquareStyles={customSquareStyles}
        customArrows={formattedArrows}
        boardWidth={boardWidth}
        animationDuration={180}
      />

      {badgePos && badgeMeta && (
        <div
          className="pointer-events-none absolute z-20 flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-full font-extrabold text-[11px] sm:text-xs text-[#161512] shadow-lg ring-2 ring-[#161512]"
          style={{
            left: `calc(${badgePos.left}% - 14px)`,
            top: `calc(${badgePos.top}% - 2px)`,
            backgroundColor: badgeMeta.color,
          }}
          title={badgeMeta.label}
        >
          {badgeMeta.symbol}
        </div>
      )}
    </div>
  );
};
