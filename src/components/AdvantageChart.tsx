import React from 'react';
import type { AnalyzedMove } from '../../shared/types';
import { evalToWhiteWinProb } from '../engine/analyzer';
import { CLASSIFICATION_META } from '../utils/themes';

interface AdvantageChartProps {
  moves: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export const AdvantageChart: React.FC<AdvantageChartProps> = ({
  moves,
  currentPly,
  onSelectPly,
}) => {
  if (moves.length === 0) return null;

  const width = 420;
  const height = 104;
  const points = [50, ...moves.map((m) => evalToWhiteWinProb(m.evalAfterCp, m.mateAfter))];
  const stepX = width / Math.max(1, points.length - 1);

  const coords = points.map((pct, i) => ({
    x: i * stepX,
    y: height - (pct / 100) * height,
    ply: i,
  }));

  const linePath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaWhitePath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  const currentCoord = coords[Math.min(coords.length - 1, Math.max(0, currentPly))];

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const ply = Math.round(relX * (points.length - 1));
    onSelectPly(Math.max(0, Math.min(moves.length, ply)));
  };

  return (
    <div className="rounded-lg border border-white/10 bg-[#1e1d1a] p-2">
      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1 px-1">
        <span>Advantage Graph</span>
        <span>Click any moment to jump</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-24 cursor-pointer rounded overflow-hidden bg-[#2b2926]"
        onClick={handleSvgClick}
      >
        {/* Filled White advantage area */}
        <path d={areaWhitePath} fill="#e8e8e3" fillOpacity="0.88" />
        {/* Midline (0.00) */}
        <line x1={0} y1={height / 2} x2={width} y2={height / 2} stroke="#81b64c" strokeDasharray="3 3" strokeOpacity="0.45" />
        {/* Curve */}
        <path d={linePath} fill="none" stroke="#81b64c" strokeWidth="1.75" />
        {/* Key moment markers */}
        {moves.map((m) => {
          if (
            m.classification !== 'blunder' &&
            m.classification !== 'miss' &&
            m.classification !== 'brilliant' &&
            m.classification !== 'great'
          ) {
            return null;
          }
          const c = coords[m.ply];
          if (!c) return null;
          return (
            <circle
              key={m.ply}
              cx={c.x}
              cy={c.y}
              r={3.2}
              fill={CLASSIFICATION_META[m.classification].color}
              stroke="#161512"
              strokeWidth="1"
            />
          );
        })}
        {/* Active ply cursor */}
        {currentCoord && (
          <>
            <line
              x1={currentCoord.x}
              y1={0}
              x2={currentCoord.x}
              y2={height}
              stroke="#38bdf8"
              strokeWidth="1.5"
            />
            <circle cx={currentCoord.x} cy={currentCoord.y} r={4} fill="#38bdf8" stroke="#161512" strokeWidth="1.5" />
          </>
        )}
      </svg>
    </div>
  );
};
