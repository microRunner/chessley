export type Side = 'w' | 'b';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'miss';

export type TacticalMotifType =
  | 'discovered_check'
  | 'double_check'
  | 'discovered_attack'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'hanging_piece'
  | 'missed_mate'
  | 'forced_mate'
  | 'back_rank'
  | 'sacrifice'
  | 'promotion'
  | 'checkmate'
  | 'trapped_piece';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
}

export interface TacticalMotif {
  type: TacticalMotifType;
  label: string;
  summary: string;
  squares: string[];
  arrows: BoardArrow[];
  side: Side;
  /** True when the player missed this motif in the best move; false when it occurred or was allowed */
  isMissed: boolean;
}

export interface EngineLine {
  multipv: number;
  /** Centipawns from White's perspective */
  cp: number | null;
  /** Mate in N moves from White's perspective (+N = White mates, -N = Black mates) */
  mate: number | null;
  pvUci: string[];
  pvSan: string[];
  depth: number;
}

export interface AnalyzedMove {
  ply: number;
  moveNumber: number;
  side: Side;
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  /** White-perspective centipawn evaluation before the move */
  evalBeforeCp: number;
  /** White-perspective centipawn evaluation after the move */
  evalAfterCp: number;
  mateBefore: number | null;
  mateAfter: number | null;
  bestMoveUci: string;
  bestMoveSan: string;
  bestLineSan: string[];
  bestLineUci: string[];
  refutationLineSan: string[];
  refutationLineUci: string[];
  winProbBefore: number;
  winProbAfter: number;
  winProbDrop: number;
  classification: MoveClassification;
  isKeyMoment: boolean;
  openingName?: string;
  motifs: TacticalMotif[];
  fallbackExplanation: string;
}

export interface ClassificationCounts {
  brilliant: number;
  great: number;
  best: number;
  excellent: number;
  good: number;
  book: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  miss: number;
}

export interface GameAnalysis {
  gameId: string;
  depth: number;
  analyzedAt: number;
  openingName: string;
  openingEco: string;
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteEstimatedElo: number;
  blackEstimatedElo: number;
  whiteCounts: ClassificationCounts;
  blackCounts: ClassificationCounts;
  moves: AnalyzedMove[];
}

export type GameSource = 'bot' | 'chesscom' | 'pgn' | 'fen' | 'friend';

export interface GameRecord {
  id: string;
  source: GameSource;
  createdAt: number;
  whiteName: string;
  blackName: string;
  whiteElo?: number;
  blackElo?: number;
  userSide: Side;
  /** When true (e.g. Friend games), AI Review & Key Moments cover both White and Black */
  reviewBothSides?: boolean;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  termination?: string;
  timeControl?: string;
  botId?: string;
  pgn: string;
  startFen?: string;
  openingName?: string;
  whiteAccuracy?: number;
  blackAccuracy?: number;
}

export interface FriendRoom {
  code: string;
  whiteName: string;
  blackName: string;
  whiteJoined: boolean;
  blackJoined: boolean;
  fen: string;
  pgn: string;
  sanHistory: string[];
  lastMove: { from: string; to: string } | null;
  status: 'waiting' | 'active' | 'finished';
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  termination?: string;
  timeControl: string;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export interface CoachComment {
  gameId: string;
  ply: number;
  headline: string;
  explanation: string;
  takeaway: string;
  provider: CoachProvider | 'offline';
  model: string;
  createdAt: number;
}

export interface MistakeDrill {
  id: string;
  gameId: string;
  ply: number;
  fen: string;
  userSide: Side;
  playedSan: string;
  bestMoveUci: string;
  bestMoveSan: string;
  bestLineUci: string[];
  bestLineSan: string[];
  classification: MoveClassification;
  motifs: TacticalMotif[];
  hintText: string;
  explanation: string;
  createdAt: number;
  attempts: number;
  solvedCount: number;
  status: 'due' | 'mastered';
  nextReviewAt: number;
}

export interface BotStats {
  botId: string;
  wins: number;
  draws: number;
  losses: number;
  lastPlayedAt: number;
}

export type CoachProvider = 'gemini' | 'openai' | 'anthropic';

export type BoardThemeId = 'classic' | 'slate' | 'walnut' | 'ocean';

export type AnalysisDepthPreset = 'fast' | 'standard' | 'deep';

export interface AppSettings {
  provider: CoachProvider;
  geminiModel: string;
  openaiModel: string;
  anthropicModel: string;
  customModelOverride: string;
  /** Optional browser-side key override for local testing */
  clientApiKeyOverride: string;
  boardTheme: BoardThemeId;
  soundEnabled: boolean;
  analysisDepth: AnalysisDepthPreset;
  chesscomUsername: string;
  playerSkillBand: string;
}

export interface CoachMovePayload {
  ply: number;
  moveNumber: number;
  side: Side;
  userSide: Side;
  fenBefore: string;
  fenAfter: string;
  playedSan: string;
  bestMoveSan: string;
  bestLineSan: string[];
  refutationLineSan: string[];
  evalBefore: string;
  evalAfter: string;
  classification: MoveClassification;
  openingName?: string;
  motifs: Array<{ type: TacticalMotifType; label: string; summary: string; isMissed: boolean }>;
}

export interface CoachExplainRequest {
  provider: CoachProvider;
  model: string;
  playerSkillBand?: string;
  move: CoachMovePayload;
}

export interface CoachBatchRequest {
  provider: CoachProvider;
  model: string;
  playerSkillBand?: string;
  moves: CoachMovePayload[];
}

export interface CoachWhatIfRequest {
  provider: CoachProvider;
  model: string;
  playerSkillBand?: string;
  fenBefore: string;
  side: Side;
  originalPlayedSan: string;
  bestMoveSan: string;
  bestLineSan: string[];
  candidateMoveSan: string;
  candidateLineSan: string[];
  evalBest: string;
  evalCandidate: string;
  question?: string;
  motifs: Array<{ type: TacticalMotifType; label: string; summary: string; isMissed: boolean }>;
}

export interface CoachExplainResponse {
  headline: string;
  explanation: string;
  takeaway: string;
  provider: CoachProvider;
  model: string;
}

export interface CoachBatchResponse {
  items: Array<{
    ply: number;
    headline: string;
    explanation: string;
    takeaway: string;
  }>;
  provider: CoachProvider;
  model: string;
}

export interface CoachChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface CoachChatRequest {
  provider: CoachProvider;
  model: string;
  playerSkillBand?: string;
  move: CoachMovePayload;
  initialCoachSummary?: string;
  /** Optional Stockfish-verified evaluation if user mentioned a specific alternative move in their question */
  mentionedMoveEval?: {
    san: string;
    evalLabel: string;
    lineSan: string[];
  };
  messages: CoachChatMessage[];
}

export interface CoachChatResponse {
  reply: string;
  provider: CoachProvider;
  model: string;
}

export interface ServerConfigStatus {
  authRequired: boolean;
  authenticated: boolean;
  providersConfigured: {
    gemini: boolean;
    openai: boolean;
    anthropic: boolean;
  };
  defaultModels: {
    gemini: string;
    openai: string;
    anthropic: string;
  };
  cloudSync: {
    enabled: boolean;
    databaseId: string | null;
  };
}
