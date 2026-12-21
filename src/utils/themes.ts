import type { BoardThemeId, MoveClassification } from '../../shared/types';

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  light: string;
  dark: string;
  highlightFrom: string;
  highlightTo: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  classic: {
    id: 'classic',
    name: 'Chessley Green',
    light: '#eeeed2',
    dark: '#769656',
    highlightFrom: 'rgba(246, 246, 105, 0.55)',
    highlightTo: 'rgba(186, 202, 43, 0.65)',
  },
  slate: {
    id: 'slate',
    name: 'Midnight Slate',
    light: '#dee3e6',
    dark: '#6c7a89',
    highlightFrom: 'rgba(96, 165, 250, 0.45)',
    highlightTo: 'rgba(59, 130, 246, 0.55)',
  },
  walnut: {
    id: 'walnut',
    name: 'Warm Walnut',
    light: '#f0d9b5',
    dark: '#b58863',
    highlightFrom: 'rgba(255, 213, 79, 0.5)',
    highlightTo: 'rgba(255, 193, 7, 0.6)',
  },
  ocean: {
    id: 'ocean',
    name: 'Deep Ocean',
    light: '#d8e6f3',
    dark: '#4b7399',
    highlightFrom: 'rgba(56, 189, 248, 0.45)',
    highlightTo: 'rgba(14, 165, 233, 0.55)',
  },
};

export interface ClassificationMeta {
  label: string;
  symbol: string;
  color: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    color: '#22d3ee',
    bgClass: 'bg-cyan-500/20',
    textClass: 'text-cyan-300',
    borderClass: 'border-cyan-400/40',
  },
  great: {
    label: 'Great',
    symbol: '!',
    color: '#60a5fa',
    bgClass: 'bg-blue-500/20',
    textClass: 'text-blue-300',
    borderClass: 'border-blue-400/40',
  },
  best: {
    label: 'Best',
    symbol: '★',
    color: '#81b64c',
    bgClass: 'bg-[#81b64c]/20',
    textClass: 'text-[#a3d96c]',
    borderClass: 'border-[#81b64c]/40',
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    color: '#96bc4b',
    bgClass: 'bg-lime-500/15',
    textClass: 'text-lime-300',
    borderClass: 'border-lime-400/30',
  },
  good: {
    label: 'Good',
    symbol: '•',
    color: '#9ca3af',
    bgClass: 'bg-zinc-500/15',
    textClass: 'text-zinc-300',
    borderClass: 'border-zinc-500/30',
  },
  book: {
    label: 'Book',
    symbol: '📖',
    color: '#c9a26b',
    bgClass: 'bg-amber-700/20',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-600/35',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#f7c631',
    bgClass: 'bg-yellow-500/20',
    textClass: 'text-yellow-300',
    borderClass: 'border-yellow-400/40',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    color: '#f97316',
    bgClass: 'bg-orange-500/20',
    textClass: 'text-orange-300',
    borderClass: 'border-orange-400/40',
  },
  miss: {
    label: 'Miss',
    symbol: '✕',
    color: '#fb7185',
    bgClass: 'bg-rose-500/20',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-400/40',
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    color: '#ef4444',
    bgClass: 'bg-red-500/20',
    textClass: 'text-red-300',
    borderClass: 'border-red-400/40',
  },
};
