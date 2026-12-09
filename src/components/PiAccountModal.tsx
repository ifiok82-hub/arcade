import React, { useState } from 'react';
import { RefreshCw, ShieldCheck, Smartphone, User, Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import type { PlayerSaveData } from '../types/game';

interface PiAccountModalProps {
  save: PlayerSaveData;
  isOnline: boolean;
  isPiVerified?: boolean;
  piSdkReady?: boolean;
  piAuthStatus?: 'idle' | 'signing_in' | 'error' | 'not_pi_browser';
  piAuthError?: string | null;
  isEmbedded?: boolean;
  onPiLogin: () => Promise<void>;
  onRetrySdk?: () => Promise<void>;
  onGuestMode: () => void;
  onToggleMute: () => void;
  onToggleHaptics: () => void;
  onClose?: () => void;
}

export const PiAccountModal: React.FC<PiAccountModalProps> = ({
  save,
  isOnline,
  isPiVerified = false,
  piSdkReady = false,
  piAuthStatus = 'idle',
  piAuthError = null,
  isEmbedded = false,
  onPiLogin,
  onRetrySdk,
  onGuestMode,
  onToggleMute,
  onToggleHaptics,
  onClose,
}) => {
  const [localError, setLocalError] = useState<string | null>(null);
  const [retryingSdk, setRetryingSdk] = useState(false);
  const { piUser } = save;
  const verifiedActive = isPiVerified && piUser?.mode === 'pi';
  const loading = piAuthStatus === 'signing_in';
  const displayedError = localError || piAuthError;

  const handleLogin = async () => {
    setLocalError(null);
    try {
      await onPiLogin();
      onClose?.();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to connect to Pi Browser.');
    }
  };

  const handleRetrySdk = async () => {
    if (!onRetrySdk) return;
    setLocalError(null);
    setRetryingSdk(true);
    try {
      await onRetrySdk();
    } finally {
      setRetryingSdk(false);
    }
  };

  const inner = (
    <div className="flex h-full flex-col overflow-y-auto bg-[#140B29] p-5 pb-24">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-bold text-white">Pioneer Profile &amp; Wallet</h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Profile"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Identity Card */}
      <div className="mt-4 rounded-2xl border border-white/10 bg-[#1B1038] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#4B2E83] text-amber-300">
            {verifiedActive ? <ShieldCheck className="w-6 h-6" /> : <User className="w-6 h-6" />}
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold text-white truncate">
              {verifiedActive && piUser ? `@${piUser.username}` : 'Guest Pioneer (Offline Mode)'}
            </div>
            <div className="text-xs text-slate-400">
              {verifiedActive
                ? 'Pi Testnet Verified Session · Payments Ready'
                : 'Tap Sign in with Pi in Pi Browser to verify your account'}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-center">
          <div>
            <div className="text-[11px] text-slate-400">Game Coins</div>
            <div className="font-mono-num text-sm font-bold text-amber-300">
              {save.totalCoins.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Total Plays</div>
            <div className="font-mono-num text-sm font-bold text-white">{save.totalRuns}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Sync Queue</div>
            <div className="font-mono-num text-sm font-bold text-cyan-300">
              {save.pendingSyncRuns.length}
            </div>
          </div>
        </div>
      </div>

      {!piSdkReady && isOnline && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-950/40 p-3 text-xs text-rose-200">
          <span className="break-words">
            Pi SDK missing - open https://arcade-rho-two.vercel.app/ inside the REAL Pi Browser app
          </span>
          {onRetrySdk && (
            <button
              type="button"
              disabled={retryingSdk}
              onClick={() => void handleRetrySdk()}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-300/40 bg-rose-900/50 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-800/60 shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${retryingSdk ? 'animate-spin' : ''}`} />
              <span>{retryingSdk ? 'Checking...' : 'Retry'}</span>
            </button>
          )}
        </div>
      )}

      {displayedError && (
        <div className="mt-3 rounded-xl border border-amber-400/35 bg-amber-950/40 p-3 text-xs text-amber-200 break-words">
          {displayedError}
        </div>
      )}

      {!isOnline && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-[#1B1038] p-3 text-xs text-slate-300">
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Offline Mode active. All 5 3D games remain 100% playable offline.</span>
        </div>
      )}

      {/* Auth Actions */}
      <div className="mt-4 space-y-2.5">
        <button
          type="button"
          disabled={!isOnline || loading}
          onClick={() => void handleLogin()}
          className="w-full min-h-[48px] rounded-xl bg-amber-400 px-4 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 transition-colors"
        >
          {loading
            ? 'Signing in...'
            : piAuthStatus === 'not_pi_browser'
              ? 'Open in Real Pi Browser'
              : piAuthStatus === 'error'
                ? 'Try Pi Sign In Again'
                : verifiedActive
                  ? 'Reconnect Pi Account'
                  : 'Sign in with Pi'}
        </button>

        <button
          type="button"
          onClick={() => {
            onGuestMode();
            onClose?.();
          }}
          className="w-full min-h-[44px] rounded-xl border border-white/15 bg-[#1B1038] px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-[#25174A] transition-colors"
        >
          Play Offline (Guest)
        </button>
      </div>

      {/* Device Settings */}
      <div className="mt-5 space-y-2">
        <h3 className="text-xs font-semibold text-slate-400">Device &amp; Feedback</h3>
        <button
          type="button"
          onClick={onToggleMute}
          className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-white/10 bg-[#1B1038] px-4 py-2.5 text-sm text-white"
        >
          <span className="flex items-center gap-2">
            {save.muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-cyan-300" />}
            <span>Web Audio Sound FX</span>
          </span>
          <span className="font-mono-num text-xs text-amber-300">{save.muted ? 'OFF' : 'ON'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleHaptics}
          className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-white/10 bg-[#1B1038] px-4 py-2.5 text-sm text-white"
        >
          <span className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-cyan-300" />
            <span>Haptic Vibration</span>
          </span>
          <span className="font-mono-num text-xs text-amber-300">
            {save.hapticsEnabled ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>

      <div className="mt-5 rounded-2xl border border-amber-400/35 bg-amber-950/30 p-3.5 text-xs leading-relaxed text-amber-200">
        <div className="font-display font-bold text-amber-300">Official Pi Ecosystem Security Notice</div>
        <p className="mt-1">
          Never share your Pi Wallet passphrase. Pi Arcade will never ask for your passphrase.
          Offline Practice Mode awards non-transferable Training Coins; all live Pi Testnet transactions execute strictly through official merchant Pi.createPayment().
        </p>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-slate-400">
        {piSdkReady
          ? 'Pi SDK detected. Use the real Pi Browser app for @username login and official Pi Testnet Metro Runner 3D Challenge (0.1 Testnet π).'
          : 'Playing outside Pi Browser? Earn non-transferable Training Coins offline or open https://arcade-rho-two.vercel.app/ inside the REAL Pi Browser app for Pi SDK login & 0.1 Testnet π Challenge.'}
      </p>
    </div>
  );

  if (isEmbedded) {
    return <div className="h-full w-full overflow-hidden">{inner}</div>;
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4">
      <div className="w-full max-w-md max-h-[88vh] overflow-hidden rounded-t-3xl sm:rounded-3xl border border-purple-400/25 bg-[#140B29] shadow-2xl">
        {inner}
      </div>
    </div>
  );
};
