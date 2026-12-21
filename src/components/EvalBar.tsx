import React from 'react';
import { evalToWhiteWinProb, formatEvalLabel } from '../engine/analyzer';

interface EvalBarProps {
  cp: number;
  mate: number | null;
  orientation: 'white' | 'black';
}

export const EvalBar: React.FC<EvalBarProps> = ({ cp, mate, orientation }) => {
  const whitePct = Math.max(4, Math.min(96, evalToWhiteWinProb(cp, mate)));
  const label = formatEvalLabel(cp, mate);
  const whiteAhead = mate !== null ? mate > 0 : cp >= 0;

  // White occupies bottom when orientation === 'white', top when 'black'
  const bottomWhite = orientation === 'white';

  return (
    <div
      className="relative flex flex-col w-7 sm:w-8 rounded-md overflow-hidden border border-white/10 bg-[#2b2926] select-none shrink-0"
      title={`Evaluation: ${label}`}
    >
      <div
        className="w-full transition-all duration-300 ease-out"
        style={{
          height: `${bottomWhite ? 100 - whitePct : whitePct}%`,
          backgroundColor: bottomWhite ? '#2b2926' : '#f1f1ef',
        }}
      />
      <div
        className="w-full flex-1 transition-all duration-300 ease-out"
        style={{
          backgroundColor: bottomWhite ? '#f1f1ef' : '#2b2926',
        }}
      />
      <span
        className={`absolute inset-x-0 text-[9px] font-bold text-center px-0.5 leading-tight ${
          whiteAhead
            ? bottomWhite
              ? 'bottom-1 text-[#1e1d1a]'
              : 'top-1 text-[#1e1d1a]'
            : bottomWhite
            ? 'top-1 text-[#f1f1ef]'
            : 'bottom-1 text-[#f1f1ef]'
        }`}
      >
        {label.replace('+', '')}
      </span>
    </div>
  );
};
