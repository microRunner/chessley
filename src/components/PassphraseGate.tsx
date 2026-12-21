import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { api } from '../utils/api';

interface PassphraseGateProps {
  onUnlocked: () => void;
}

export const PassphraseGate: React.FC<PassphraseGateProps> = ({ onUnlocked }) => {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.login(passphrase);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unlock failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#161512] px-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#1f1e1a] p-6 shadow-2xl">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-xl bg-[#81b64c]/20 border border-[#81b64c]/40 flex items-center justify-center text-[#81b64c]">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Chessley</h1>
            <p className="text-xs text-zinc-400">Personal Chess Coach — Passphrase Required</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              Access Passphrase
            </label>
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter your passphrase"
              autoFocus
              className="w-full rounded-lg bg-[#141310] border border-white/15 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#81b64c]"
            />
          </div>

          {error && (
            <div className="text-xs text-red-300 bg-red-500/15 border border-red-500/30 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !passphrase.trim()}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#81b64c] hover:bg-[#91c85a] disabled:opacity-50 text-[#141310] font-bold text-sm py-2.5 transition"
          >
            <ShieldCheck className="w-4 h-4" />
            {loading ? 'Unlocking...' : 'Unlock Chessley'}
          </button>
        </form>
      </div>
    </div>
  );
};
