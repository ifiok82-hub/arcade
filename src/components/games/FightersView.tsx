import React, { useEffect, useRef, useState } from 'react';
import { Flame, Home, Pause, Play, RotateCcw, Shield, ShoppingBag } from 'lucide-react';
import { FuryFightersEngine } from '../../game/fightersEngine';
import type { FighterHUDState, PlayerSaveData } from '../../types/game';

interface FightersViewProps {
  save: PlayerSaveData;
  onOpenStore: () => void;
  onFinishGame: (result: { score: number; coins: number; metricLabel: string; durationMs?: number }) => void;
  onExitToHub: () => void;
}

export const FightersView: React.FC<FightersViewProps> = ({
  save,
  onOpenStore,
  onFinishGame,
  onExitToHub,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FuryFightersEngine | null>(null);

  const [paused, setPaused] = useState(false);
  const [matchKey, setMatchKey] = useState(0);
  const [ended, setEnded] = useState<{ won: boolean; score: number; coins: number; roundsWon: number } | null>(null);
  const [hud, setHud] = useState<FighterHUDState>({
    round: 1,
    playerRoundsWon: 0,
    opponentRoundsWon: 0,
    roundTime: 45,
    playerHp: 100,
    opponentHp: 100,
    furyMeter: 0,
    comboCount: 0,
    slowMoActive: false,
    statusBanner: 'ROUND 1 · FIGHT!',
  });

  const fighter = save.equippedItems.fury_fighters?.fighter || 'fighter_kuro';
  const weapon = save.equippedItems.fury_fighters?.weapon || 'weapon_none';
  const aura = save.equippedItems.fury_fighters?.aura || 'aura_cyan';

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new FuryFightersEngine(
      el,
      { fighter, weapon, aura },
      {
        onHudUpdate: (next) => setHud(next),
        onFinish: (res) => {
          setEnded(res);
          onFinishGame({
            score: res.score,
            coins: res.coins,
            metricLabel: `${res.roundsWon}/2 Rounds`,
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
  }, [fighter, weapon, aura, matchKey]);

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

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#100720]">
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* Top Arena HUD */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 p-3 pt-safe space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-2">
            <span className="rounded-xl border border-purple-400/35 bg-[#140B29]/90 px-3 py-1.5 font-mono-num text-xs font-bold text-white">
              R{hud.round} · {hud.roundTime}s
            </span>
            <span className="rounded-xl border border-amber-400/30 bg-[#140B29]/90 px-2.5 py-1.5 font-mono-num text-xs font-bold text-amber-300">
              {hud.playerRoundsWon} - {hud.opponentRoundsWon}
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenStore}
              className="min-h-[40px] flex items-center gap-1 rounded-xl border border-amber-400/35 bg-[#140B29]/90 px-2.5 py-1.5 text-xs font-bold text-amber-300"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Pi Shop</span>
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

        <div className="grid grid-cols-2 gap-3 max-w-2xl mx-auto">
          <div className="rounded-xl border border-white/10 bg-[#140B29]/85 p-2">
            <div className="flex justify-between text-[11px] font-bold text-cyan-300">
              <span>PLAYER</span>
              <span className="font-mono-num">{hud.playerHp}%</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-cyan-400 transition-all" style={{ width: `${hud.playerHp}%` }} />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-amber-300 font-mono-num">
              <span>PI FURY</span>
              <span>{hud.furyMeter}%</span>
            </div>
            <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-amber-400 transition-all" style={{ width: `${hud.furyMeter}%` }} />
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#140B29]/85 p-2">
            <div className="flex justify-between text-[11px] font-bold text-rose-400">
              <span>RIVAL</span>
              <span className="font-mono-num">{hud.opponentHp}%</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-rose-500 transition-all" style={{ width: `${hud.opponentHp}%` }} />
            </div>
            <div className="mt-2 text-right font-mono-num text-[11px] text-purple-300">
              {hud.comboCount > 1 ? `${hud.comboCount} HIT COMBO` : 'Best of 3 Rounds'}
            </div>
          </div>
        </div>
      </div>

      {hud.statusBanner && !ended && (
        <div className="pointer-events-none fixed top-36 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-amber-400/40 bg-[#140B29]/90 px-4 py-1.5 font-display text-sm font-bold text-amber-300 whitespace-nowrap">
          {hud.statusBanner}
        </div>
      )}

      {/* Thumb-Zone Martial Arts Controls */}
      {!paused && !ended && (
        <div className="pointer-events-auto fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-2 p-3 pb-safe max-w-2xl mx-auto">
          <div className="flex gap-2">
            <button
              type="button"
              onPointerDown={() => engineRef.current?.setMove(-1)}
              onPointerUp={() => engineRef.current?.setMove(0)}
              onPointerLeave={() => engineRef.current?.setMove(0)}
              className="min-h-[52px] min-w-[56px] rounded-2xl border border-white/15 bg-[#140B29]/90 text-xs font-bold text-white active:scale-95"
            >
              Left
            </button>
            <button
              type="button"
              onPointerDown={() => engineRef.current?.setMove(1)}
              onPointerUp={() => engineRef.current?.setMove(0)}
              onPointerLeave={() => engineRef.current?.setMove(0)}
              className="min-h-[52px] min-w-[56px] rounded-2xl border border-white/15 bg-[#140B29]/90 text-xs font-bold text-white active:scale-95"
            >
              Right
            </button>
          </div>

          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => engineRef.current?.block()}
              className="min-h-[52px] px-3 flex items-center gap-1 rounded-2xl border border-purple-400/35 bg-[#140B29]/90 text-xs font-bold text-purple-200 active:scale-95"
            >
              <Shield className="w-3.5 h-3.5" />
              Parry
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.strike('punch')}
              className="min-h-[52px] px-3.5 rounded-2xl border border-cyan-400/35 bg-[#140B29]/90 text-xs font-bold text-cyan-200 active:scale-95"
            >
              Strike
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.strike('kick')}
              className="min-h-[52px] px-3.5 rounded-2xl border border-rose-400/35 bg-[#140B29]/90 text-xs font-bold text-rose-200 active:scale-95"
            >
              Kick
            </button>
            <button
              type="button"
              disabled={hud.furyMeter < 100}
              onClick={() => engineRef.current?.unleashFury()}
              className={`min-h-[52px] px-3.5 flex items-center gap-1 rounded-2xl text-xs font-bold transition-colors ${
                hud.furyMeter >= 100
                  ? 'bg-amber-400 text-slate-950 shadow-[0_0_20px_rgba(251,176,59,0.6)]'
                  : 'bg-white/10 text-slate-500 cursor-not-allowed'
              }`}
            >
              <Flame className="w-4 h-4" />
              Fury
            </button>
          </div>
        </div>
      )}

      {/* Pause Overlay */}
      {paused && !ended && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xs rounded-3xl border border-purple-400/30 bg-[#140B29] p-6 space-y-2.5">
            <h3 className="font-display text-xl font-bold text-center text-white">Arena Paused</h3>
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
          <div className="w-full max-w-sm rounded-3xl border border-purple-400/35 bg-[#140B29] p-6 text-center">
            <h3 className="font-display text-2xl font-bold text-white">
              {ended.won ? 'ARENA CHAMPION!' : 'MATCH OVER'}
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
                Play Again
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
