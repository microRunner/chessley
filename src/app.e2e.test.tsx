// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Chess } from 'chess.js';
import { PlayBotsPage } from './pages/PlayBotsPage';
import { PlayFriendPage } from './pages/PlayFriendPage';
import { BoardWithBadge } from './components/BoardWithBadge';
import { ImportPage } from './pages/ImportPage';
import { TrainMistakesPage } from './pages/TrainMistakesPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';
import { DEFAULT_SETTINGS } from './storage/db';
import type { GameRecord, MistakeDrill } from '../shared/types';

// Mock Stockfish worker so DOM tests run cleanly in jsdom without Web Worker WASM
vi.mock('./engine/stockfishWorker', () => ({
  stockfish: {
    getBotMove: vi.fn(async () => 'e7e5'),
    evaluatePosition: vi.fn(async () => ({
      bestMove: 'e7e5',
      lines: [{ multipv: 1, cp: 20, mate: null, pvUci: ['e7e5'], pvSan: ['e5'], depth: 10 }],
    })),
    stopCurrent: vi.fn(),
  },
}));

describe('BoardWithBadge & Full UI Smoke Tests', () => {
  it('renders all 64 squares and 32 pieces synchronously on frame 1 (no blank board)', () => {
    const startFen = new Chess().fen();
    const onMove = vi.fn(() => true);
    const { container } = render(
      <BoardWithBadge
        fen={startFen}
        orientation="white"
        themeId="classic"
        arePiecesDraggable={true}
        onMoveAttempt={onMove}
      />
    );

    const squares = container.querySelectorAll('[data-square]');
    expect(squares.length).toBe(64);
    const pieceSvgs = container.querySelectorAll('svg[viewBox="0 0 45 45"]');
    expect(pieceSvgs.length).toBe(32);

    // Click e2 then e4 to verify click-to-move works
    const e2 = container.querySelector('[data-square="e2"]')!;
    const e4 = container.querySelector('[data-square="e4"]')!;
    fireEvent.pointerDown(e2, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerDown(e4, { button: 0, clientX: 10, clientY: 10 });
    expect(onMove).toHaveBeenCalledWith('e2', 'e4');
  });

  it('starts a bot game against Maya (~1250 Elo), shows board immediately, and plays e4', async () => {
    const { container } = render(
      <React.StrictMode>
        <PlayBotsPage
          settings={DEFAULT_SETTINGS}
          botStats={{}}
          onBotStatsChange={vi.fn()}
          onReviewGame={vi.fn()}
        />
      </React.StrictMode>
    );

    // Select Maya (~1250 Elo) and click Play
    fireEvent.click(screen.getByText('Maya'));
    fireEvent.click(screen.getByRole('button', { name: /Play Maya \(~1250 Elo\)/i }));

    // Verify full 64-square board & 32 pieces rendered immediately
    expect(container.querySelectorAll('[data-square]').length).toBe(64);
    expect(container.querySelectorAll('svg[viewBox="0 0 45 45"]').length).toBe(32);

    // Make move 1. e4 via click-to-move
    const e2 = container.querySelector('[data-square="e2"]')!;
    const e4 = container.querySelector('[data-square="e4"]')!;
    fireEvent.pointerDown(e2, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerDown(e4, { button: 0, clientX: 10, clientY: 10 });

    expect(await screen.findByText('e4')).toBeTruthy();
  });

  it('renders Import, Train Mistakes, History, and Settings pages cleanly', () => {
    const sampleGame: GameRecord = {
      id: 'g1',
      source: 'bot',
      createdAt: Date.now(),
      whiteName: 'You',
      blackName: 'Maya',
      blackElo: 1250,
      userSide: 'w',
      result: '1-0',
      pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0',
      whiteAccuracy: 92.4,
      blackAccuracy: 51.2,
    };

    const sampleDrill: MistakeDrill = {
      id: 'd1',
      gameId: 'g1',
      ply: 3,
      fen: '4k3/8/8/q3B3/8/8/8/4R1K1 w - - 0 1',
      userSide: 'w',
      playedSan: 'Kh1',
      bestMoveUci: 'e5c7',
      bestMoveSan: 'Bc7+',
      bestLineUci: ['e5c7', 'e8d7', 'c7a5'],
      bestLineSan: ['Bc7+', 'Kd7', 'Bxa5'],
      classification: 'miss',
      motifs: [
        {
          type: 'discovered_check',
          label: 'Discovered Check',
          summary: 'Bc7+ uncovers rook check and attacks Black queen.',
          squares: ['e5', 'c7', 'e1', 'e8'],
          arrows: [],
          side: 'w',
          isMissed: true,
        },
      ],
      hintText: 'Look for a discovered check!',
      explanation: 'Missed Discovered Check!',
      createdAt: Date.now(),
      attempts: 0,
      solvedCount: 0,
      status: 'due',
      nextReviewAt: Date.now(),
    };

    const r1 = render(
      <ImportPage
        settings={DEFAULT_SETTINGS}
        onUpdateSettings={vi.fn()}
        onOpenReview={vi.fn()}
        onPlayFen={vi.fn()}
      />
    );
    expect(r1.getByText(/Import from Chess.com/i)).toBeTruthy();
    r1.unmount();

    const r2 = render(
      <TrainMistakesPage
        settings={DEFAULT_SETTINGS}
        drills={[sampleDrill]}
        onRefreshDrills={vi.fn()}
        onJumpToGame={vi.fn()}
      />
    );
    expect(r2.container.querySelectorAll('[data-square]').length).toBe(64);
    expect(r2.getAllByText(/Discovered Check/i).length).toBeGreaterThan(0);
    r2.unmount();

    const r3 = render(
      <HistoryPage games={[sampleGame]} onRefresh={vi.fn()} onOpenReview={vi.fn()} />
    );
    expect(r3.getByText(/92.4%/i)).toBeTruthy();
    r3.unmount();

    const r4 = render(
      <SettingsPage
        settings={DEFAULT_SETTINGS}
        serverStatus={{
          authRequired: false,
          authenticated: true,
          providersConfigured: { gemini: true, openai: false, anthropic: false },
          defaultModels: {
            gemini: 'gemini-4-neon',
            openai: 'gpt-4o-mini',
            anthropic: 'claude-3-5-sonnet-latest',
          },
          cloudSync: {
            enabled: true,
            databaseId: 'calculatordb',
          },
        }}
        onSaveSettings={vi.fn()}
        onDataImported={vi.fn()}
        onLogout={vi.fn()}
      />
    );
    expect(r4.getByText(/gemini-4-neon/i)).toBeTruthy();
    r4.unmount();

    const r5 = render(
      <PlayFriendPage settings={DEFAULT_SETTINGS} onReviewGame={vi.fn()} />
    );
    expect(r5.getByText(/Play with a Friend/i)).toBeTruthy();
    expect(r5.getByText(/Create a Room/i)).toBeTruthy();
    r5.unmount();
  });
});
