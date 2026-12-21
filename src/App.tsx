import React, { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Crown,
  Download,
  History,
  Settings,
  Swords,
  Target,
  Users,
} from 'lucide-react';
import type {
  AppSettings,
  BotStats,
  GameRecord,
  MistakeDrill,
  ServerConfigStatus,
} from '../shared/types';
import { DEFAULT_SETTINGS, storage } from './storage/db';
import { api } from './utils/api';
import { setSoundEnabled } from './utils/sound';
import { PassphraseGate } from './components/PassphraseGate';
import { PlayBotsPage } from './pages/PlayBotsPage';
import { PlayFriendPage } from './pages/PlayFriendPage';
import { ImportPage } from './pages/ImportPage';
import { ReviewPage } from './pages/ReviewPage';
import { TrainMistakesPage } from './pages/TrainMistakesPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';

type NavTab = 'play' | 'friend' | 'import' | 'review' | 'train' | 'history' | 'settings';

export function App() {
  const initialRoomParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('room')
      : null;

  const [tab, setTab] = useState<NavTab>(initialRoomParam ? 'friend' : 'play');
  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(initialRoomParam);
  const [serverStatus, setServerStatus] = useState<ServerConfigStatus | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [games, setGames] = useState<GameRecord[]>([]);
  const [drills, setDrills] = useState<MistakeDrill[]>([]);
  const [botStats, setBotStats] = useState<Record<string, BotStats>>({});

  const [activeReviewGame, setActiveReviewGame] = useState<GameRecord | null>(null);
  const [reviewInitialPly, setReviewInitialPly] = useState<number | null>(null);
  const [playFen, setPlayFen] = useState<string | null>(null);

  const refreshLocalData = useCallback(async () => {
    const [s, g, d, b] = await Promise.all([
      storage.getSettings(),
      storage.listGames(),
      storage.listDrills(),
      storage.listBotStats(),
    ]);
    setSettings(s);
    setSoundEnabled(s.soundEnabled);
    setGames(g);
    setDrills(d);
    setBotStats(b);
  }, []);

  const loadServerStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setServerStatus(status);
      const syncActive = Boolean(status.cloudSync?.enabled && status.authenticated);
      storage.setCloudSyncEnabled(syncActive);
      if (status.authenticated) {
        await refreshLocalData();
      }
    } catch {
      setServerStatus(null);
      storage.setCloudSyncEnabled(false);
    } finally {
      setAuthChecked(true);
    }
  }, [refreshLocalData]);

  useEffect(() => {
    loadServerStatus();
    refreshLocalData();
  }, [loadServerStatus, refreshLocalData]);

  const handleSaveSettings = async (next: AppSettings) => {
    setSettings(next);
    setSoundEnabled(next.soundEnabled);
    await storage.saveSettings(next);
  };

  const openGameReview = (game: GameRecord, ply?: number) => {
    setActiveReviewGame(game);
    setReviewInitialPly(ply ?? null);
    setTab('review');
    refreshLocalData();
  };

  const handleJumpToGame = async (gameId: string, ply: number) => {
    const found = await storage.getGame(gameId);
    if (found) {
      openGameReview(found, ply);
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#161512] text-zinc-400 text-sm">
        Loading Chessley...
      </div>
    );
  }

  if (serverStatus?.authRequired && !serverStatus.authenticated) {
    return <PassphraseGate onUnlocked={loadServerStatus} />;
  }

  const dueDrillsCount = drills.filter((d) => d.status === 'due').length;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'play', label: 'Play Bots', icon: <Swords className="w-4 h-4" /> },
    { id: 'friend', label: 'Play Friend', icon: <Users className="w-4 h-4" /> },
    { id: 'import', label: 'Import', icon: <Download className="w-4 h-4" /> },
    { id: 'review', label: 'Game Review', icon: <Brain className="w-4 h-4" /> },
    {
      id: 'train',
      label: 'Train Mistakes',
      icon: <Target className="w-4 h-4" />,
      badge: dueDrillsCount > 0 ? dueDrillsCount : undefined,
    },
    { id: 'history', label: 'History', icon: <History className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#161512] text-[#e6e6e6]">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#1a1916]/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <button
            onClick={() => setTab('play')}
            className="flex items-center gap-2.5 text-left shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-[#81b64c] text-[#141310] flex items-center justify-center shadow">
              <Crown className="w-5 h-5 fill-current" />
            </div>
            <div>
              <div className="font-extrabold text-white text-base leading-none">Chessley</div>
              <div className="text-[10px] text-zinc-400 leading-tight hidden sm:block">
                Bots &amp; AI Game Review
              </div>
            </div>
          </button>

          <nav className="flex items-center gap-1 overflow-x-auto py-1">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition ${
                    active
                      ? 'bg-[#81b64c] text-[#141310]'
                      : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span className="hidden md:inline">{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                        active ? 'bg-[#141310]/20 text-[#141310]' : 'bg-amber-500/25 text-amber-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 py-6">
        {tab === 'play' && (
          <PlayBotsPage
            settings={settings}
            botStats={botStats}
            onBotStatsChange={refreshLocalData}
            onReviewGame={(g) => openGameReview(g)}
            initialFen={playFen}
            onClearInitialFen={() => setPlayFen(null)}
          />
        )}

        {tab === 'friend' && (
          <PlayFriendPage
            settings={settings}
            initialRoomCode={initialRoomCode}
            onClearInitialRoomCode={() => setInitialRoomCode(null)}
            onReviewGame={(g) => openGameReview(g)}
          />
        )}

        {tab === 'import' && (
          <ImportPage
            settings={settings}
            onUpdateSettings={handleSaveSettings}
            onOpenReview={(g) => openGameReview(g)}
            onPlayFen={(fen) => {
              setPlayFen(fen);
              setTab('play');
            }}
          />
        )}

        {tab === 'review' && (
          <ReviewPage
            game={activeReviewGame || games[0] || null}
            initialPly={reviewInitialPly}
            settings={settings}
            onDrillsUpdated={refreshLocalData}
            onGoBack={() => setTab('play')}
          />
        )}

        {tab === 'train' && (
          <TrainMistakesPage
            settings={settings}
            drills={drills}
            onRefreshDrills={refreshLocalData}
            onJumpToGame={handleJumpToGame}
          />
        )}

        {tab === 'history' && (
          <HistoryPage
            games={games}
            onRefresh={refreshLocalData}
            onOpenReview={(g) => openGameReview(g)}
          />
        )}

        {tab === 'settings' && (
          <SettingsPage
            settings={settings}
            serverStatus={serverStatus}
            onSaveSettings={handleSaveSettings}
            onDataImported={refreshLocalData}
            onLogout={loadServerStatus}
          />
        )}
      </main>
    </div>
  );
}

export default App;
