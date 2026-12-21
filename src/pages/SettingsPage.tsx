import React, { useState } from 'react';
import { Cloud, Download, KeyRound, LogOut, Settings, Upload, Volume2, VolumeX } from 'lucide-react';
import type {
  AnalysisDepthPreset,
  AppSettings,
  BoardThemeId,
  CoachProvider,
  ServerConfigStatus,
} from '../../shared/types';
import { BOARD_THEMES } from '../utils/themes';
import { storage } from '../storage/db';
import { api } from '../utils/api';

interface SettingsPageProps {
  settings: AppSettings;
  serverStatus: ServerConfigStatus | null;
  onSaveSettings: (next: AppSettings) => void;
  onDataImported: () => void;
  onLogout: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  serverStatus,
  onSaveSettings,
  onDataImported,
  onLogout,
}) => {
  const [backupStatus, setBackupStatus] = useState('');
  const [syncingCloud, setSyncingCloud] = useState(false);

  const handlePushToCloud = async () => {
    setSyncingCloud(true);
    setBackupStatus('');
    try {
      const res = await storage.pushLocalDataToCloud();
      setBackupStatus(
        `Synced ${res.gamesSynced} games and ${res.drillsSynced} drills to Firestore!`
      );
      onDataImported();
    } catch (err) {
      setBackupStatus(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setSyncingCloud(false);
    }
  };

  const update = (patch: Partial<AppSettings>) => {
    onSaveSettings({ ...settings, ...patch });
  };

  const handleExport = async () => {
    const json = await storage.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chessley-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupStatus('Backup exported!');
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await storage.importBackupJson(String(reader.result || ''));
        setBackupStatus(`Imported ${res.gamesImported} games and ${res.drillsImported} drills!`);
        onDataImported();
      } catch (err) {
        setBackupStatus(err instanceof Error ? err.message : 'Import failed.');
      }
    };
    reader.readAsText(file);
  };

  const handleLock = async () => {
    await api.logout();
    onLogout();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Settings className="w-5 h-5 text-[#81b64c]" />
          Settings
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          Configure your AI Coach model, board theme, Stockfish analysis depth, and local backups.
        </p>
      </div>

      {/* AI Coach Configuration */}
      <section className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#81b64c]" />
            AI Coach Provider &amp; Model
          </h3>
          {serverStatus && (
            <div className="flex items-center gap-2 text-[11px]">
              {(['gemini', 'openai', 'anthropic'] as CoachProvider[]).map((p) => (
                <span
                  key={p}
                  className={`px-2 py-0.5 rounded-full border ${
                    serverStatus.providersConfigured[p]
                      ? 'bg-[#81b64c]/15 border-[#81b64c]/40 text-[#a3d96c]'
                      : 'bg-white/5 border-white/10 text-zinc-500'
                  }`}
                >
                  {p}: {serverStatus.providersConfigured[p] ? 'server key set' : 'not set'}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs text-zinc-400 font-semibold">Provider</label>
            <select
              value={settings.provider}
              onChange={(e) => update({ provider: e.target.value as CoachProvider })}
              className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#81b64c]"
            >
              <option value="gemini">Google Gemini (Recommended)</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic Claude</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-zinc-400 font-semibold">Model</label>
            {settings.provider === 'gemini' ? (
              <select
                value={settings.geminiModel}
                onChange={(e) => update({ geminiModel: e.target.value })}
                className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#81b64c]"
              >
                <option value="gemini-4-neon">gemini-4-neon (Deeper Reasoning — Default)</option>
                <option value="gemini-4-carbon">gemini-4-carbon (Flagship Frontier)</option>
                <option value="gemini-4-hydrogen">gemini-4-hydrogen (Faster / Lighter)</option>
                <option value="gemini-3.8-flash">gemini-3.8-flash</option>
              </select>
            ) : settings.provider === 'openai' ? (
              <select
                value={settings.openaiModel}
                onChange={(e) => update({ openaiModel: e.target.value })}
                className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#81b64c]"
              >
                <option value="gpt-4o-mini">gpt-4o-mini</option>
                <option value="gpt-4o">gpt-4o</option>
              </select>
            ) : (
              <select
                value={settings.anthropicModel}
                onChange={(e) => update({ anthropicModel: e.target.value })}
                className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#81b64c]"
              >
                <option value="claude-3-5-sonnet-latest">claude-3-5-sonnet-latest</option>
                <option value="claude-3-5-haiku-latest">claude-3-5-haiku-latest</option>
              </select>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs text-zinc-400 font-semibold">
              Custom Model ID Override (optional)
            </label>
            <input
              type="text"
              value={settings.customModelOverride}
              onChange={(e) => update({ customModelOverride: e.target.value })}
              placeholder="Leave blank to use dropdown above"
              className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#81b64c]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-zinc-400 font-semibold">
              Local API Key Override (optional, for quick testing)
            </label>
            <input
              type="password"
              value={settings.clientApiKeyOverride}
              onChange={(e) => update({ clientApiKeyOverride: e.target.value })}
              placeholder="Uses server .env / Cloud Run secret when blank"
              className="w-full rounded-xl bg-[#141310] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#81b64c]"
            />
          </div>
        </div>
      </section>

      {/* Engine & Board Preferences */}
      <section className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 space-y-4">
        <h3 className="text-sm font-bold text-white">Board &amp; Engine Preferences</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-xs text-zinc-400 font-semibold">Board Theme</label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => {
                const t = BOARD_THEMES[id];
                return (
                  <button
                    key={id}
                    onClick={() => update({ boardTheme: id })}
                    className={`flex items-center gap-2 rounded-xl p-2 border text-xs font-semibold transition ${
                      settings.boardTheme === id
                        ? 'border-[#81b64c] bg-[#81b64c]/15 text-white'
                        : 'border-white/10 bg-[#141310] text-zinc-400 hover:text-white'
                    }`}
                  >
                    <span className="flex w-5 h-5 rounded overflow-hidden shrink-0 border border-white/15">
                      <span className="w-1/2 h-full" style={{ backgroundColor: t.light }} />
                      <span className="w-1/2 h-full" style={{ backgroundColor: t.dark }} />
                    </span>
                    <span className="truncate">{t.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs text-zinc-400 font-semibold">Game Review Depth</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'fast', label: 'Fast (12)' },
                    { id: 'standard', label: 'Standard (14)' },
                    { id: 'deep', label: 'Deep (17)' },
                  ] as Array<{ id: AnalysisDepthPreset; label: string }>
                ).map((d) => (
                  <button
                    key={d.id}
                    onClick={() => update({ analysisDepth: d.id })}
                    className={`rounded-lg py-2 px-2 border text-xs font-semibold transition ${
                      settings.analysisDepth === d.id
                        ? 'border-[#81b64c] bg-[#81b64c]/15 text-white'
                        : 'border-white/10 bg-[#141310] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={() => update({ soundEnabled: !settings.soundEnabled })}
              className="flex items-center gap-2 rounded-xl bg-[#141310] border border-white/15 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 hover:border-white/30"
            >
              {settings.soundEnabled ? (
                <>
                  <Volume2 className="w-4 h-4 text-[#81b64c]" /> Move Sounds: On
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4 text-zinc-500" /> Move Sounds: Muted
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Data Backup, Cloud Sync & Security */}
      <section className="rounded-2xl border border-white/10 bg-[#1e1d19] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-white">Cloud Sync &amp; Data Backup</h3>
            {serverStatus?.cloudSync?.enabled ? (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#81b64c]/15 border border-[#81b64c]/40 text-[#a3d96c] flex items-center gap-1">
                <Cloud className="w-3 h-3" /> Firestore ({serverStatus.cloudSync.databaseId})
              </span>
            ) : (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-zinc-400">
                Browser-only (IndexedDB)
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400">
            {serverStatus?.cloudSync?.enabled
              ? 'Games, Stockfish reviews, AI Coach comments, and Mistake Drills sync automatically to GCP Firestore.'
              : 'Export or restore your saved games, AI Coach comments, and Mistake Drills as JSON.'}
          </p>
          {backupStatus && <p className="text-xs text-[#a3d96c] font-semibold">{backupStatus}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {serverStatus?.cloudSync?.enabled && (
            <button
              onClick={handlePushToCloud}
              disabled={syncingCloud}
              className="flex items-center gap-1.5 rounded-xl bg-[#81b64c]/20 hover:bg-[#81b64c]/30 disabled:opacity-50 text-[#a3d96c] font-semibold text-xs px-3.5 py-2 transition"
            >
              <Cloud className="w-3.5 h-3.5" />
              {syncingCloud ? 'Syncing...' : 'Sync Local to Cloud'}
            </button>
          )}
          <button
            onClick={handleExport}
            className="flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs px-3.5 py-2 transition"
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
          <label className="cursor-pointer flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs px-3.5 py-2 transition">
            <Upload className="w-3.5 h-3.5" /> Import JSON
            <input type="file" accept=".json" className="hidden" onChange={handleImport} />
          </label>
          {serverStatus?.authRequired && (
            <button
              onClick={handleLock}
              className="flex items-center gap-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 font-semibold text-xs px-3.5 py-2 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Lock App
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
