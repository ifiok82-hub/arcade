import React, { useEffect, useRef, useState } from 'react';
import {
  Home,
  Play,
  RotateCcw,
  Share2,
  Shield,
  ShoppingBag,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundSynth } from '../../game/audio';
import { REVIVE_SHIELD_COIN_COST, REVIVE_SHIELD_PI_COST } from '../../game/catalog';
import { PiDashEngine } from '../../game/engine';
import type { ActiveRunHUDState, GamePhase, PlayerSaveData } from '../../types/game';
import { GameHUD } from '../GameHUD';

const INITIAL_HUD: ActiveRunHUDState = {
  score: 0,
  coins: 0,
  distance: 0,
  speedMultiplier: 1,
  multiplierValue: 1,
  hasHoverboardProtection: false,
  powerUps: {
    magnet: 0,
    magnetMax: 10,
    shield: false,
    shieldTimer: 0,
    shieldMax: 12,
    multiplier: 0,
    multiplierMax: 15,
    jetpack: 0,
    jetpackMax: 7,
  },
};

interface MetroRunnerViewProps {
  save: PlayerSaveData;
  isOnline: boolean;
  isPiUser: boolean;
  onUseReviveShield: () => boolean;
  onUseReviveCoins: () => boolean;
  onReviveWithPi: () => Promise<boolean>;
  onConsumeScoreBooster: () => boolean;
  onToggleMute: () => void;
  onOpenStore: () => void;
  onFinishGame: (result: { score: number; coins: number; metricLabel: string; durationMs?: number }) => { isNewBest: boolean };
  onExitToHub: () => void;
  onToast: (msg: string) => void;
}

export const MetroRunnerView: React.FC<MetroRunnerViewProps> = ({
  save,
  isOnline,
  isPiUser,
  onUseReviveShield,
  onUseReviveCoins,
  onReviveWithPi,
  onConsumeScoreBooster,
  onToggleMute,
  onOpenStore,
  onFinishGame,
  onExitToHub,
  onToast,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<PiDashEngine | null>(null);
  const onFinishRef = useRef(onFinishGame);
  onFinishRef.current = onFinishGame;

  const [phase, setPhase] = useState<GamePhase>('lobby');
  const [hud, setHud] = useState<ActiveRunHUDState>(INITIAL_HUD);
  const [useBooster, setUseBooster] = useState(false);
  const [piBusy, setPiBusy] = useState(false);
  const [summary, setSummary] = useState<{
    score: number;
    coins: number;
    distance: number;
    isNewBest: boolean;
  } | null>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new PiDashEngine(
      el,
      {
        skin: save.equippedSkin,
        board: save.equippedHoverboard,
        upgrades: save.upgrades,
      },
      {
        onHudUpdate: (next) => setHud(next),
        onCrash: (stats) => {
          setPhase('gameover');
          const { isNewBest } = onFinishRef.current({
            score: stats.score,
            coins: stats.coins,
            metricLabel: `${stats.distance}m`,
            durationMs: stats.durationMs,
          });
          setSummary({ ...stats, isNewBest });
        },
      },
    );
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.updateCosmetics(save.equippedSkin, save.equippedHoverboard, save.upgrades);
  }, [save.equippedSkin, save.equippedHoverboard, save.upgrades]);

  const handleStart = () => {
    soundSynth.playClick();
    let boostActive = false;
    if (useBooster && save.consumables.runnerScoreBoosters > 0) {
      boostActive = onConsumeScoreBooster();
      setUseBooster(false);
    }
    setSummary(null);
    setPhase('playing');
    engineRef.current?.startRun(boostActive);
  };

  const handlePause = () => {
    soundSynth.playClick();
    engineRef.current?.pauseRun();
    setPhase('paused');
  };

  const handleResume = () => {
    soundSynth.playClick();
    engineRef.current?.resumeRun();
    setPhase('playing');
  };

  const handleRevive = (method: 'shield' | 'coins') => {
    const ok = method === 'shield' ? onUseReviveShield() : onUseReviveCoins();
    if (ok) {
      setPhase('playing');
      engineRef.current?.reviveRun();
      onToast('Revive active — Keep dashing!');
    }
  };

  const handlePiRevive = async () => {
    setPiBusy(true);
    try {
      const ok = await onReviveWithPi();
      if (ok) {
        setPhase('playing');
        engineRef.current?.reviveRun();
        onToast('Pi Revive verified!');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Pi payment cancelled.');
    } finally {
      setPiBusy(false);
    }
  };

  const handleShare = async () => {
    if (!summary) return;
    const text = `I scored ${summary.score.toLocaleString()} (${summary.distance}m) in Metro Runner 3D on Pi Arcade!`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Pi Arcade – Metro Runner 3D', text });
        return;
      } catch {
        // fallback
      }
    }
    await navigator.clipboard?.writeText(text).catch(() => {});
    onToast('Score copied to clipboard!');
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0d061a]">
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* Pre-Run Start Overlay */}
      {phase === 'lobby' && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 pt-safe pb-safe">
          <div className="pointer-events-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onExitToHub}
              className="min-h-[44px] flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#140B29]/90 px-3 py-2 text-xs font-semibold text-white"
            >
              <Home className="w-4 h-4 text-cyan-300" />
              <span>Hub</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenStore}
                className="min-h-[44px] flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-[#140B29]/90 px-3 py-2 text-xs font-bold text-amber-300"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Pi Shop</span>
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                aria-label="Toggle Sound"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-white/15 bg-[#140B29]/90 text-white"
              >
                {save.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-cyan-300" />}
              </button>
            </div>
          </div>

          <div className="pointer-events-auto mx-auto w-full max-w-sm space-y-2.5">
            {save.consumables.runnerScoreBoosters > 0 && (
              <button
                type="button"
                onClick={() => setUseBooster((v) => !v)}
                className={`w-full min-h-[44px] flex items-center justify-between rounded-xl border px-4 py-2 text-xs font-bold transition-colors ${
                  useBooster
                    ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                    : 'border-white/15 bg-[#140B29]/90 text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  Start with 2x Score Booster ({save.consumables.runnerScoreBoosters} owned)
                </span>
                <span>{useBooster ? 'ACTIVE' : 'OFF'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleStart}
              className="w-full min-h-[56px] flex items-center justify-center gap-2 rounded-2xl bg-amber-400 font-display text-xl font-bold text-slate-950 shadow-[0_0_28px_rgba(251,176,59,0.45)] active:scale-[0.98]"
            >
              <Play className="w-6 h-6 fill-slate-950" />
              <span>TAP TO RUN</span>
            </button>
          </div>
        </div>
      )}

      {phase === 'playing' && (
        <>
          <GameHUD
            hud={hud}
            showSwipeHint={!save.hasSeenSwipeHint && hud.distance < 80}
            onPause={handlePause}
          />
          {hud.trickBanner && (
            <div className="pointer-events-none fixed top-24 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-amber-400/50 bg-[#140B29]/95 px-4 py-1.5 font-display text-sm font-bold text-amber-300 shadow-lg whitespace-nowrap">
              {hud.trickBanner}
            </div>
          )}
        </>
      )}

      {phase === 'paused' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xs rounded-3xl border border-purple-400/30 bg-[#140B29] p-6 space-y-2.5">
            <h2 className="font-display text-2xl font-bold text-center text-white">Run Paused</h2>
            <button
              type="button"
              onClick={handleResume}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-amber-400 font-display font-bold text-slate-950"
            >
              <Play className="w-4 h-4 fill-slate-950" /> Resume
            </button>
            <button
              type="button"
              onClick={onOpenStore}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-amber-400/35 bg-[#1D103D] text-sm font-semibold text-amber-300"
            >
              <ShoppingBag className="w-4 h-4" /> In-Run Pi Shop
            </button>
            <button
              type="button"
              onClick={handleStart}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#1D103D] text-sm font-semibold text-white"
            >
              <RotateCcw className="w-4 h-4" /> Restart Run
            </button>
            <button
              type="button"
              onClick={onExitToHub}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-white/10 text-sm font-semibold text-slate-300"
            >
              <Home className="w-4 h-4" /> Back to Hub
            </button>
          </div>
        </div>
      )}

      {phase === 'gameover' && summary && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-3xl border border-purple-400/35 bg-[#140B29] p-6">
            <div className="text-center">
              {summary.isNewBest && (
                <div className="mb-1 font-display text-xs font-bold text-amber-400">NEW HIGH SCORE</div>
              )}
              <h2 className="font-display text-2xl font-bold text-white">Run Complete</h2>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#1C103A] p-3 text-center">
              <div>
                <div className="text-[11px] text-slate-400">Score</div>
                <div className="font-mono-num text-lg font-bold text-white">
                  {summary.score.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Coins</div>
                <div className="font-mono-num text-lg font-bold text-amber-300">+{summary.coins}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Distance</div>
                <div className="font-mono-num text-lg font-bold text-cyan-300">{summary.distance}m</div>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {save.consumables.runnerRevives > 0 && (
                <button
                  type="button"
                  onClick={() => handleRevive('shield')}
                  className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/20 text-xs font-bold text-cyan-200"
                >
                  <Shield className="w-4 h-4" />
                  Use Revive ({save.consumables.runnerRevives} owned)
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={save.totalCoins < REVIVE_SHIELD_COIN_COST}
                  onClick={() => handleRevive('coins')}
                  className="min-h-[44px] rounded-xl border border-amber-400/35 bg-[#1D103D] text-xs font-bold text-amber-300 disabled:opacity-40"
                >
                  Revive ({REVIVE_SHIELD_COIN_COST} Coins)
                </button>
                <button
                  type="button"
                  disabled={!isOnline || !isPiUser || piBusy}
                  onClick={() => void handlePiRevive()}
                  className="min-h-[44px] rounded-xl border border-purple-400/40 bg-[#4B2E83] text-xs font-bold text-white disabled:opacity-40"
                >
                  {piBusy ? '...' : `Revive (${REVIVE_SHIELD_PI_COST} Testnet π)`}
                </button>
              </div>

              <button
                type="button"
                onClick={handleStart}
                className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl bg-amber-400 font-display text-lg font-bold text-slate-950"
              >
                <RotateCcw className="w-4 h-4" /> Play Again
              </button>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={onOpenStore}
                  className="min-h-[44px] flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-[#1D103D] text-xs font-semibold text-amber-300"
                >
                  <ShoppingBag className="w-3.5 h-3.5" /> Shop
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="min-h-[44px] flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-[#1D103D] text-xs font-semibold text-white"
                >
                  <Share2 className="w-3.5 h-3.5" /> Share
                </button>
                <button
                  type="button"
                  onClick={onExitToHub}
                  className="min-h-[44px] flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-[#1D103D] text-xs font-semibold text-cyan-300"
                >
                  <Home className="w-3.5 h-3.5" /> Hub
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
