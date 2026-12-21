export interface BotProfile {
  id: string;
  name: string;
  elo: number;
  tier: 'Beginner' | 'Club' | 'Intermediate' | 'Advanced';
  avatar: string;
  accent: string;
  styleTag: string;
  bio: string;
  /** Stockfish skill level 0-20 for bots < 1320 */
  skillLevel: number;
  /** Search depth cap */
  depth: number;
  /** Probability of choosing a 2nd/3rd candidate move or making a human-like inaccuracy (0..1) */
  inaccuracyRate: number;
  /** Opening move preferences (UCI strings keyed by simplified space-separated SAN move history) */
  bookMoves: Record<string, string[]>;
}

export const BOT_ROSTER: BotProfile[] = [
  {
    id: 'milo-450',
    name: 'Milo',
    elo: 450,
    tier: 'Beginner',
    avatar: '🐣',
    accent: '#60a5fa',
    styleTag: 'Casual & Friendly',
    bio: 'Just learned how the knight moves. Great for warming up and practicing spotting free pieces.',
    skillLevel: 0,
    depth: 2,
    inaccuracyRate: 0.55,
    bookMoves: {
      '': ['e2e4', 'd2d4'],
      e4: ['e7e5', 'd7d6'],
    },
  },
  {
    id: 'clara-700',
    name: 'Clara',
    elo: 700,
    tier: 'Beginner',
    avatar: '🌻',
    accent: '#34d399',
    styleTag: 'Develops Quickly',
    bio: 'Brings out her knights and bishops early, but still overlooks simple forks and back-rank threats.',
    skillLevel: 2,
    depth: 4,
    inaccuracyRate: 0.42,
    bookMoves: {
      '': ['e2e4'],
      e4: ['e7e5', 'c7c5'],
      'e4 e5 Nf3': ['b8c6'],
    },
  },
  {
    id: 'nelson-950',
    name: 'Vex',
    elo: 950,
    tier: 'Club',
    avatar: '🦊',
    accent: '#f97316',
    styleTag: 'Early Queen Attacks',
    bio: 'Loves launching reckless queen raids and Scholar’s Mate tricks. Punish his early queen moves!',
    skillLevel: 4,
    depth: 5,
    inaccuracyRate: 0.34,
    bookMoves: {
      '': ['e2e4'],
      'e4 e5': ['d1h5', 'f1c4'],
      e4: ['e7e5', 'd7d5'],
    },
  },
  {
    id: 'sven-1100',
    name: 'Sven',
    elo: 1100,
    tier: 'Club',
    avatar: '🛡️',
    accent: '#38bdf8',
    styleTag: 'Solid London Player',
    bio: 'Builds sturdy pawn pyramids and plays the London System. Patient, but vulnerable to sharp tactics.',
    skillLevel: 6,
    depth: 6,
    inaccuracyRate: 0.28,
    bookMoves: {
      '': ['d2d4'],
      'd4 d5': ['c1f4', 'g1f3'],
      'd4 Nf6': ['c1f4'],
      e4: ['c7c6', 'e7e6'],
      d4: ['d7d5', 'g8f6'],
    },
  },
  {
    id: 'maya-1250',
    name: 'Maya',
    elo: 1250,
    tier: 'Intermediate',
    avatar: '⚡',
    accent: '#a855f7',
    styleTag: 'Tactical Opportunist',
    bio: 'Loves open Italian and Scotch positions. She will grab hanging pieces and punish loose kings.',
    skillLevel: 8,
    depth: 8,
    inaccuracyRate: 0.2,
    bookMoves: {
      '': ['e2e4'],
      'e4 e5 Nf3 Nc6': ['f1c4', 'd2d4'],
      e4: ['e7e5', 'c7c5'],
      d4: ['g8f6', 'd7d5'],
    },
  },
  {
    id: 'mateo-1350',
    name: 'Mateo',
    elo: 1350,
    tier: 'Intermediate',
    avatar: '🔥',
    accent: '#ef4444',
    styleTag: 'Gambit Brawler',
    bio: 'Plays the King’s Gambit, Evans Gambit, and Vienna. Sacrifices pawns for wild attacks and discovered checks.',
    skillLevel: 10,
    depth: 9,
    inaccuracyRate: 0.16,
    bookMoves: {
      '': ['e2e4'],
      'e4 e5': ['f2f4', 'b1c3'],
      'e4 c5': ['d2d4'],
      e4: ['c7c5', 'd7d5'],
      d4: ['f7f5', 'g8f6'],
    },
  },
  {
    id: 'priya-1450',
    name: 'Priya',
    elo: 1450,
    tier: 'Intermediate',
    avatar: '🎯',
    accent: '#81b64c',
    styleTag: 'Classical & Disciplined',
    bio: 'Strong center control with the Queen’s Gambit and Caro-Kann. Tests your intermediate calculation.',
    skillLevel: 11,
    depth: 10,
    inaccuracyRate: 0.12,
    bookMoves: {
      '': ['d2d4', 'e2e4'],
      'd4 d5': ['c2c4'],
      e4: ['c7c6', 'e7e5'],
      d4: ['d7d5', 'g8f6'],
    },
  },
  {
    id: 'artem-1550',
    name: 'Artem',
    elo: 1550,
    tier: 'Intermediate',
    avatar: '🐺',
    accent: '#eab308',
    styleTag: 'Sicilian Counterpuncher',
    bio: 'Thrives in imbalanced positions—Sicilian Dragon and King’s Indian. Watch out for tactical counterattacks.',
    skillLevel: 13,
    depth: 11,
    inaccuracyRate: 0.09,
    bookMoves: {
      '': ['e2e4', 'c2c4'],
      e4: ['c7c5'],
      d4: ['g8f6'],
      'd4 Nf6 c4': ['g7g6'],
    },
  },
  {
    id: 'elena-1700',
    name: 'Elena',
    elo: 1700,
    tier: 'Advanced',
    avatar: '👑',
    accent: '#ec4899',
    styleTag: 'Positional Squeeze',
    bio: 'Plays Ruy Lopez and English Opening with crisp endgame technique. Punishes weakened pawn structures.',
    skillLevel: 15,
    depth: 12,
    inaccuracyRate: 0.05,
    bookMoves: {
      '': ['e2e4', 'c2c4'],
      'e4 e5 Nf3 Nc6': ['f1b5'],
      e4: ['e7e6', 'c7c5'],
      d4: ['g8f6'],
    },
  },
  {
    id: 'viktor-1950',
    name: 'Viktor',
    elo: 1950,
    tier: 'Advanced',
    avatar: '🦅',
    accent: '#14b8a6',
    styleTag: 'Candidate Master',
    bio: 'Sharp, relentless calculator who spots multi-move combinations and defends tough positions calmly.',
    skillLevel: 18,
    depth: 14,
    inaccuracyRate: 0.02,
    bookMoves: {
      '': ['e2e4', 'd2d4', 'g1f3'],
      e4: ['c7c5', 'e7e5'],
      d4: ['g8f6', 'd7d5'],
    },
  },
  {
    id: 'athena-2200',
    name: 'Athena',
    elo: 2200,
    tier: 'Advanced',
    avatar: '🏛️',
    accent: '#f59e0b',
    styleTag: 'Master Boss',
    bio: 'Near-master precision across opening, middlegame, and endgame. Bring your best game.',
    skillLevel: 20,
    depth: 15,
    inaccuracyRate: 0,
    bookMoves: {
      '': ['e2e4', 'd2d4'],
      e4: ['c7c5', 'e7e5'],
      d4: ['g8f6'],
    },
  },
];

export function getBotById(id: string): BotProfile | undefined {
  return BOT_ROSTER.find((b) => b.id === id);
}
