import React, { useEffect, useRef, useState } from 'react';
import { Home, Pause, Play, RotateCcw, Shield, ShoppingBag, Zap } from 'lucide-react';
import { RingBoxingEngine } from '../../game/boxingEngine';
import type { BoxingHUDState, PlayerSaveData } from '../../types/game';

interface BoxingViewProps {
  save: PlayerSaveData;
  onUseStaminaBoost: () => boolean;
  onOpenStore: () => void;
  onFinishGame: (result: { score: number; coins: number; metricLabel: string; durationMs?: number }) => void;
  onExitToHub: () => void;
}

export const BoxingView: React.FC<BoxingViewProps> = ({
  save,
  onUseStaminaBoost,
  onOpenStore,
  onFinishGame,
  onExitToHub,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RingBoxingEngine | null>(null);

  const [paused, setPaused] = useState(false);
  const [matchKey, setMatchKey] = useState(0);
  const [ended, setEnded] = useState<{ won: boolean; ko: boolean; score: number; coins: number } | null>(null);
  const [hud, setHud] = useState<BoxingHUDState>({
    round: 1,
    maxRounds: 3,
    roundTime: 35,
    playerHp: 100,
    playerStamina: 100,
    opponentHp: 100,
    opponentStamina: 100,
    opponentStunned: false,
    playerScore: 0,
    opponentScore: 0,
    comboCount: 0,
    statusBanner: 'ROUND 1 · FIGHT!',
  });

  const gloves = save.equippedItems.ring_boxing?.gloves || 'gloves_carbon';
  const boxer = save.equippedItems.ring_boxing?.boxer || 'boxer_apex';

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new RingBoxingEngine(
      el,
      { gloves, boxer },
      {
        onHudUpdate: (next) => setHud(next),
        onFinish: (res) => {
          setEnded(res);
          onFinishGame({
            score: res.score,
            coins: res.coins,
            metricLabel: res.won ? (res.ko ? 'KO Win' : 'Points Win') : 'Bout Loss',
            durationMs: res.durationMs,
          });
        },
      },
    );
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [gloves, boxer, matchKey]);

  const togglePause = () => {
    const next = !paused;
    setPaused(next);
    engineRef.current?.setPaused(next);
  };

  const handleRestart = () => {
    setEnded(null);
    setPaused(false);
    setMatchKey((k) => k + 1);
  };

  const handleStaminaBoost = () => {
    if (onUseStaminaBoost()) {
      engineRef.current?.useStaminaBoost();
    } else {
      onOpenStore();
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b0618]">
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* Top Fighting HUD */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 p-3 pt-safe space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-2">
            <span className="rounded-xl border border-amber-400/30 bg-[#140B29]/90 px-3 py-1.5 font-mono-num text-xs font-bold text-amber-300">
              R{hud.round}/{hud.maxRounds} · {hud.roundTime}s
            </span>
            <span className="rounded-xl border border-white/10 bg-[#140B29]/90 px-3 py-1.5 font-mono-num text-xs font-bold text-white">
              PTS {hud.playerScore}
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={handleStaminaBoost}
              className="min-h-[40px] flex items-center gap-1 rounded-xl border border-emerald-400/35 bg-[#140B29]/90 px-2.5 py-1.5 text-xs font-bold text-emerald-300"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Boost ({save.consumables.boxingStaminaBoosts})</span>
            </button>
            <button
              type="button"
              onClick={onOpenStore}
              className="min-h-[40px] flex items-center gap-1 rounded-xl border border-amber-400/35 bg-[#140B29]/90 px-2.5 py-1.5 text-xs font-bold text-amber-300"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Shop</span>
            </button>
            <button
              type="button"
              onClick={togglePause}
              aria-label="Pause"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-white/15 bg-[#140B29]/90 text-white"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Health & Stamina Bars */}
        <div className="grid grid-cols-2 gap-3 max-w-2xl mx-auto">
          <div className="rounded-xl border border-white/10 bg-[#140B29]/85 p-2">
            <div className="flex justify-between text-[11px] font-bold text-cyan-300">
              <span>YOU</span>
              <span className="font-mono-num">{hud.playerHp}%</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-cyan-400 transition-all" style={{ width: `${hud.playerHp}%` }} />
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-amber-400 transition-all"
                style={{ width: `${Math.min(100, hud.playerStamina)}%` }}
              />
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#140B29]/85 p-2">
            <div className="flex justify-between text-[11px] font-bold text-rose-400">
              <span>CHALLENGER</span>
              <span className="font-mono-num">{hud.opponentHp}%</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-rose-500 transition-all" style={{ width: `${hud.opponentHp}%` }} />
            </div>
            <div className="mt-1 text-[10px] text-slate-400 text-right font-mono-num">
              {hud.opponentStunned
                ? 'STUNNED!'
                : hud.comboCount > 1
                  ? `${hud.comboCount}x COMBO`
                  : 'Guard Ready'}
            </div>
          </div>
        </div>
      </div>

      {hud.statusBanner && !ended && (
        <div className="pointer-events-none fixed top-36 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-amber-400/40 bg-[#140B29]/90 px-4 py-1.5 font-display text-sm font-bold text-amber-300 whitespace-nowrap">
          {hud.statusBanner}
        </div>
      )}

      {/* Thumb-Zone Combat Controls with Dual-Button Dodge */}
      {!paused && !ended && (
        <div className="pointer-events-auto fixed inset-x-0 bottom-0 z-20 p-3 pb-safe max-w-lg mx-auto space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => engineRef.current?.dodge(-1)}
              className="min-h-[42px] rounded-xl border border-cyan-400/30 bg-[#140B29]/90 text-xs font-bold text-cyan-300 active:scale-95"
            >
              Dodge Left
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.dodge(1)}
              className="min-h-[42px] rounded-xl border border-cyan-400/30 bg-[#140B29]/90 text-xs font-bold text-cyan-300 active:scale-95"
            >
              Dodge Right
            </button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => engineRef.current?.throwPunch('left')}
              className="min-h-[50px] rounded-2xl border border-cyan-400/35 bg-[#140B29]/90 text-xs font-bold text-cyan-200 active:scale-95"
            >
              Left Jab
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.throwPunch('uppercut')}
              className="min-h-[50px] rounded-2xl bg-amber-400 text-xs font-bold text-slate-950 active:scale-95"
            >
              Uppercut
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.block()}
              className="min-h-[50px] flex items-center justify-center gap-1 rounded-2xl border border-purple-400/35 bg-[#140B29]/90 text-xs font-bold text-white active:scale-95"
            >
              <Shield className="w-3.5 h-3.5 text-purple-300" />
              Block
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.throwPunch('right')}
              className="min-h-[50px] rounded-2xl border border-rose-400/35 bg-[#140B29]/90 text-xs font-bold text-rose-200 active:scale-95"
            >
              Right Hook
            </button>
          </div>
        </div>
      )}

      {/* Pause Overlay */}
      {paused && !ended && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xs rounded-3xl border border-rose-400/30 bg-[#140B29] p-6 space-y-2.5">
            <h3 className="font-display text-xl font-bold text-center text-white">Bout Paused</h3>
            <button
              type="button"
              onClick={togglePause}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-amber-400 font-display font-bold text-slate-950"
            >
              <Play className="w-4 h-4 fill-slate-950" /> Resume
            </button>
            <button
              type="button"
              onClick={handleRestart}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#1D103D] text-sm font-semibold text-white"
            >
              <RotateCcw className="w-4 h-4" /> Rematch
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

      {/* Result Overlay */}
      {ended && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-3xl border border-amber-400/35 bg-[#140B29] p-6 text-center">
            <h3 className="font-display text-2xl font-bold text-white">
              {ended.won ? (ended.ko ? 'KNOCKOUT WIN!' : 'VICTORY!') : 'BOUT COMPLETE'}
            </h3>
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-[#1C103A] p-3">
              <div>
                <div className="text-[11px] text-slate-400">Score</div>
                <div className="font-mono-num text-lg font-bold text-white">{ended.score}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Coins Earned</div>
                <div className="font-mono-num text-lg font-bold text-amber-300">+{ended.coins}</div>
              </div>
            </div>
            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                onClick={handleRestart}
                className="w-full min-h-[48px] rounded-xl bg-amber-400 font-display text-base font-bold text-slate-950"
              >
                Rematch
              </button>
              <button
                type="button"
                onClick={onExitToHub}
                className="w-full min-h-[44px] rounded-xl border border-white/15 bg-[#1D103D] text-sm font-semibold text-white"
              >
                Back to Pi Arcade Hub
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
