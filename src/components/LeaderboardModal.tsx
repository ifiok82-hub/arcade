import React, { useEffect, useState } from 'react';
import { RefreshCw, Trophy, WifiOff, X } from 'lucide-react';
import { GAME_HUB_LIST } from '../game/catalog';
import { fetchGlobalLeaderboard } from '../services/piNetwork';
import type { GameId, LeaderboardEntry, PlayerSaveData } from '../types/game';

interface LeaderboardModalProps {
  save: PlayerSaveData;
  isOnline: boolean;
  isEmbedded?: boolean;
  onSyncNow: () => Promise<void>;
  onClose?: () => void;
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  save,
  isOnline,
  isEmbedded = false,
  onSyncNow,
  onClose,
}) => {
  const [selectedGame, setSelectedGame] = useState<GameId>('metro_runner');
  const [tab, setTab] = useState<'local' | 'global'>('local');
  const [tournamentOnly, setTournamentOnly] = useState(false);
  const [globalEntries, setGlobalEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGlobal = async () => {
    if (!isOnline) {
      setError('Offline Mode — Connect to the internet to sync Global Pi Pioneers.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const entries = await fetchGlobalLeaderboard(selectedGame, tournamentOnly);
      setGlobalEntries(entries);
    } catch {
      setError('Could not reach Pi Pioneers leaderboard right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'global') {
      void loadGlobal();
    }
  }, [tab, selectedGame, tournamentOnly, isOnline]);

  const localFiltered = save.localRuns
    .filter((r) => r.gameId === selectedGame && (!tournamentOnly || r.tournamentEntry))
    .slice(0, 10);

  const content = (
    <div className="flex h-full flex-col bg-[#140B29]">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <Trophy className="w-5 h-5 text-amber-400" />
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">Leaderboards</h2>
            <p className="text-[11px] text-slate-400">HMAC-Verified Scores &amp; Anti-Cheat Protected</p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Leaderboard"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Game Selector */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-white/10 bg-[#0E0720] px-3 py-2">
        {GAME_HUB_LIST.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setSelectedGame(g.id)}
            className={`min-h-[40px] shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              selectedGame === g.id
                ? 'bg-[#4B2E83] text-white border border-amber-400/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {g.title.split(':')[0].replace(' 3D', '')}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-1.5 border-b border-white/10 bg-[#120928] p-2">
        <button
          type="button"
          onClick={() => setTab('local')}
          className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
            tab === 'local' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
          }`}
        >
          Personal Best (Offline)
        </button>
        <button
          type="button"
          onClick={() => setTab('global')}
          className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
            tab === 'global' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
          }`}
        >
          Pi Pioneers (Global)
        </button>
      </div>

      {/* 0.1 Pi Tournament Toggle */}
      <div className="flex items-center justify-between border-b border-white/10 bg-[#140B29] px-4 py-2">
        <span className="text-xs text-slate-300">Filter by 0.1 Testnet π Challenge</span>
        <button
          type="button"
          onClick={() => setTournamentOnly((v) => !v)}
          className={`min-h-[34px] rounded-xl border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
            tournamentOnly
              ? 'border-amber-400/60 bg-amber-400/20 text-amber-300'
              : 'border-white/15 bg-[#1B1038] text-slate-300 hover:text-white'
          }`}
        >
          {tournamentOnly ? '0.1 Testnet π Only' : 'All Verified Runs'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-2.5 pb-24">
        {tab === 'local' && (
          <>
            {save.pendingSyncRuns.length > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
                <span>{save.pendingSyncRuns.length} HMAC-signed score(s) queued for Pi Sync</span>
                {isOnline && (
                  <button
                    type="button"
                    onClick={() => void onSyncNow()}
                    className="flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Sync Now
                  </button>
                )}
              </div>
            )}

            {localFiltered.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Play a match in {GAME_HUB_LIST.find((g) => g.id === selectedGame)?.title} to record your Personal Best!
              </div>
            ) : (
              localFiltered.map((run, idx) => (
                <div
                  key={run.id}
                  className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#1B1038] px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`font-mono-num w-6 text-sm font-bold ${
                        idx === 0 ? 'text-amber-400' : idx < 3 ? 'text-cyan-300' : 'text-slate-400'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-base font-bold text-white">
                          {run.score.toLocaleString()}
                        </span>
                        {run.tournamentEntry && (
                          <span className="text-[11px] font-semibold text-amber-300">π Tournament</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 font-mono-num">
                        {run.metricLabel} · +{run.coins} coins · {new Date(run.date).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-cyan-300 whitespace-nowrap">
                    {run.synced ? 'HMAC-Verified · Synced' : 'HMAC-Verified'}
                  </span>
                </div>
              ))
            )}
          </>
        )}

        {tab === 'global' && (
          <>
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs text-slate-400">
                {isOnline ? 'Anti-cheat verified server rankings' : 'Offline Mode'}
              </span>
              <button
                type="button"
                onClick={() => void loadGlobal()}
                disabled={!isOnline || loading}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>

            {!isOnline && (
              <div className="flex items-center gap-2 rounded-2xl border border-amber-400/25 bg-[#1D1238] p-4 text-xs text-amber-200">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>{error || 'Offline Mode — Scores will auto-sync when online.'}</span>
              </div>
            )}

            {loading && <div className="py-10 text-center text-sm text-slate-400">Loading Pi Pioneers...</div>}

            {!loading && error && isOnline && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-950/40 p-3 text-xs text-rose-200">
                {error}
              </div>
            )}

            {!loading && isOnline && !error && globalEntries.length === 0 && (
              <div className="py-10 text-center text-sm text-slate-400">
                {tournamentOnly
                  ? 'No 0.1 Testnet π Daily Challenge entries recorded yet for this game.'
                  : 'No synced scores yet for this game. Play online to claim #1!'}
              </div>
            )}

            {!loading &&
              globalEntries.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#1B1038] px-4 py-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`font-mono-num w-6 shrink-0 text-sm font-bold ${
                        idx === 0 ? 'text-amber-400' : idx < 3 ? 'text-cyan-300' : 'text-slate-400'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="truncate text-sm font-bold text-white">{entry.username}</span>
                        {entry.isPiVerified && (
                          <span className="text-[11px] font-semibold text-amber-400">π Verified</span>
                        )}
                        {entry.tournamentEntry && (
                          <span className="text-[11px] font-semibold text-cyan-300">π Tournament</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 font-mono-num">
                        {entry.metricLabel} · {new Date(entry.date).toLocaleDateString()} · HMAC-Verified
                      </div>
                    </div>
                  </div>
                  <span className="font-mono-num text-base font-bold text-amber-300 shrink-0">
                    {entry.score.toLocaleString()}
                  </span>
                </div>
              ))}
          </>
        )}
      </div>
    </div>
  );

  if (isEmbedded) {
    return <div className="h-full w-full overflow-hidden">{content}</div>;
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-purple-400/25 bg-[#140B29] shadow-2xl">
        {content}
      </div>
    </div>
  );
};
