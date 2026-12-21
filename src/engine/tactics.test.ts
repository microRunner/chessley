import { describe, expect, it } from 'vitest';
import { analyzeMoveTactics, detectMotifsForMove } from './tactics';
import { classifyMove, evalToWhiteWinProb, moveAccuracyFromDrop } from './analyzer';
import { detectOpening } from './openings';

describe('Tactical Motif Detector', () => {
  it('detects a missed Discovered Check (e.g., bishop uncovers rook check while attacking queen)', () => {
    // White king g1, White rook e1, White bishop e5 (blocking rook from Black king e8), Black queen a5
    // Moving Be5-c7+ (e5c7) uncovers Re1-e8+ check AND attacks Black's queen on a5!
    const fen = '4k3/8/8/q3B3/8/8/8/4R1K1 w - - 0 1';
    const motifs = detectMotifsForMove(fen, 'e5c7', true);
    const dc = motifs.find((m) => m.type === 'discovered_check');
    expect(dc).toBeDefined();
    expect(dc?.isMissed).toBe(true);
    expect(dc?.summary).toContain('rook check');
    expect(dc?.summary).toContain('queen on a5');
    expect(dc?.arrows.length).toBeGreaterThanOrEqual(2);
  });

  it('detects Double Check when both the moved piece and uncovered slider give check', () => {
    // White rook e1, White bishop e5, Black king e8 -> moving Be5-f6+ is not check, but Ne5-f7+? No, Ne5-c6+?
    // White rook e1, White knight e5, Black king e8 -> moving Ne5-c6+ checks e8? No, c6 attacks e7/d8.
    // Moving Ne5-g6+? No, f6 attacks e8? No, d6 attacks e8! Ne5-d6+? Wait: d6 knight attacks e8 (d->e is +1, 6->8 is +2)!
    const fen = '4k3/8/8/4N3/8/8/8/4R1K1 w - - 0 1';
    // Knight on e5 moves to c6 (not check), let's place knight on e6 -> e6 to c7? No: f6->d7?
    // Knight on e5 -> f7? No, e5->d7 (f-1, r+2) does not attack e8.
    // Place knight on f6? No, knight must be on e-file to uncover Re1->e8:
    // From e6, knight can move to g7 (attacks e8: g->e -2, 7->8 +1)!!
    const fenDouble = '4k3/8/4N3/8/8/8/8/4R1K1 w - - 0 1';
    const motifs = detectMotifsForMove(fenDouble, 'e6g7', false);
    expect(motifs.some((m) => m.type === 'double_check')).toBe(true);
  });

  it('detects a Knight Fork on King and Queen', () => {
    // White knight on e5 moves to f7, forking Black king on e8 and Black queen on d8? Wait: f7 attacks d8, h8, d6, h6, e5, g5.
    // Let's put Black king on e8 and Black queen on g8? f7 doesn't attack e8.
    // Knight on d5 -> c7 forks Black king on e8 and Black rook on a8!
    const fen = 'r3k3/8/8/3N4/8/8/8/6K1 w - - 0 1';
    const motifs = detectMotifsForMove(fen, 'd5c7', true);
    const fork = motifs.find((m) => m.type === 'fork');
    expect(fork).toBeDefined();
    expect(fork?.label).toBe('Knight Fork');
    expect(fork?.squares).toContain('e8');
    expect(fork?.squares).toContain('a8');
  });

  it('detects an Absolute Pin to the King', () => {
    // White bishop c1 -> a3? Let's do White rook on a1 -> e1 pinning Black queen on e5 to Black king on e8
    const fen = '4k3/8/8/4q3/8/8/8/R5K1 w - - 0 1';
    const motifs = detectMotifsForMove(fen, 'a1e1', false);
    const pin = motifs.find((m) => m.type === 'pin');
    expect(pin).toBeDefined();
    expect(pin?.label).toBe('Absolute Pin');
  });

  it('detects a Skewer (attacking King with Rook behind it)', () => {
    // White rook on a1 -> a8+ skewering Black king on d8 and Black rook on h8
    const fen = '3k3r/8/8/8/8/8/8/R5K1 w - - 0 1';
    const motifs = detectMotifsForMove(fen, 'a1a8', false);
    const skewer = motifs.find((m) => m.type === 'skewer');
    expect(skewer).toBeDefined();
    expect(skewer?.label).toBe('Skewer');
  });

  it('detects a Back-Rank Checkmate', () => {
    const fen = '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1';
    const motifs = detectMotifsForMove(fen, 'd1d8', false);
    expect(motifs.some((m) => m.type === 'back_rank')).toBe(true);
  });

  it('detects Missed Discovered Check in analyzeMoveTactics when player plays a passive move instead', () => {
    const fenBefore = '4k3/8/8/q3B3/8/8/8/4R1K1 w - - 0 1';
    const fenAfter = '4k3/8/8/q3B3/8/8/8/4R2K b - - 1 1';
    const res = analyzeMoveTactics({
      fenBefore,
      fenAfter,
      playedUci: 'g1h1',
      playedSan: 'Kh1',
      bestMoveUci: 'e5c7',
      bestMoveSan: 'Bc7+',
      side: 'w',
      classification: 'miss',
      mateBefore: null,
      mateAfter: null,
      winProbDrop: 30,
    });
    expect(res.motifs.some((m) => m.type === 'discovered_check' && m.isMissed)).toBe(true);
    expect(res.fallbackExplanation).toContain('Discovered Check');
  });
});

describe('Move Classifier & Opening Detector', () => {
  it('distinguishes Miss from Blunder when player misses a winning tactic but position stays equal', () => {
    const cls = classifyMove({
      playedUci: 'g1h1',
      bestMoveUci: 'e5c7',
      winProbBefore: 88,
      winProbAfter: 52,
      secondBestWinProb: 52,
      isBookMove: false,
      fenBefore: '4k3/8/8/q3B3/8/8/8/4R1K1 w - - 0 1',
      side: 'w',
      mateBefore: null,
      mateAfter: null,
    });
    expect(cls).toBe('miss');
  });

  it('computes sensible win probabilities and accuracy scores', () => {
    expect(evalToWhiteWinProb(0, null)).toBeCloseTo(50, 1);
    expect(evalToWhiteWinProb(0, 3)).toBe(100);
    expect(evalToWhiteWinProb(0, -2)).toBe(0);
    expect(moveAccuracyFromDrop(0)).toBe(100);
    expect(moveAccuracyFromDrop(30)).toBeLessThan(30);
  });

  it('detects common openings accurately', () => {
    const op = detectOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3']);
    expect(op.eco).toBe('C53');
    expect(op.name).toContain('Italian Game');
    expect(op.bookDepth).toBe(6);
  });
});
