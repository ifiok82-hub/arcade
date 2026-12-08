import React, { useEffect, useRef, useState } from 'react';
import { Home, Pause, Play, RotateCcw, ShoppingBag, Wind } from 'lucide-react';
import { FootballProEngine } from '../../game/footballEngine';
import type { FootballHUDState, PlayerSaveData } from '../../types/game';

interface FootballViewProps {
  save: PlayerSaveData;
  onOpenStore: () => void;
  onFinishGame: (result: { score: number; coins: number; metricLabel: string; durationMs?: number }) => void;
  onExitToHub: () => void;
}

export const FootballView: React.FC<FootballViewProps> = ({
  save,
  onOpenStore,
  onFinishGame,
  onExitToHub,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FootballProEngine | null>(null);

  const [mode, setMode] = useState<'match' | 'freekick' | 'shootout'>('match');
  const [paused, setPaused] = useState(false);
  const [ended, setEnded] = useState<{ score: number; coins: number; goals: number; shots: number } | null>(null);
  const [hud, setHud] = useState<FootballHUDState>({
    mode: 'match',
    score: 0,
    goals: 0,
    shotsTaken: 0,
    maxShots: 5,
    timeLeft: 90,
    windX: 0,
    streak: 0,
    coinsEarned: 0,
    lastOutcome: null,
  });

  const stadium = save.equippedItems.football_pro?.stadium || 'stadium_cyber';
  const jersey = save.equippedItems.football_pro?.jersey || 'jersey_violet';
  const ball = save.equippedItems.football_pro?.ball || 'ball_classic';

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new FootballProEngine(
      el,
      { stadium, jersey, ball },
      {
        onHudUpdate: (next) => setHud(next),
        onFinish: (res) => {
          setEnded(res);
          onFinishGame({
            score: res.score,
            coins: res.coins,
            metricLabel: `${res.goals}/${res.shots} Goals`,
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
  }, [stadium, jersey, ball]);

  const handleSwitchMode = (nextMode: 'match' | 'freekick' | 'shootout') => {
    setMode(nextMode);
    setEnded(null);
    setPaused(false);
    engineRef.current?.startNewGame(nextMode);
  };

  const togglePause = () => {
    const next = !paused;
    setPaused(next);
    engineRef.current?.setPaused(next);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#090d1f]">
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* Top HUD */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3 pt-safe">
        <div className="pointer-events-auto flex flex-col gap-1.5">
          <div className="rounded-2xl border border-cyan-400/25 bg-[#0F172A]/90 px-3.5 py-2 shadow-lg">
            <div className="flex items-baseline gap-2.5">
              <span className="font-mono-num text-2xl font-bold text-white">
                {hud.score.toLocaleString()}
              </span>
              <span className="text-xs font-semibold text-cyan-300 font-mono-num">
                {hud.goals} Goals
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-300 font-mono-num">
              <span>
                {hud.mode === 'match'
                  ? `${hud.timeLeft}s`
                  : `Shot ${hud.shotsTaken}/${hud.maxShots}`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="flex items-center gap-1">
                <Wind className="w-3 h-3 text-cyan-300" />
                {hud.windX > 0 ? `+${hud.windX}` : hud.windX}
              </span>
            </div>
          </div>

          <div className="flex gap-1 rounded-xl border border-white/10 bg-[#0F172A]/90 p-1">
            <button
              type="button"
              onClick={() => handleSwitchMode('match')}
              className={`rounded-lg px-2 py-1 text-[11px] font-bold whitespace-nowrap ${
                mode === 'match' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
              }`}
            >
              1v1 Arena
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('freekick')}
              className={`rounded-lg px-2 py-1 text-[11px] font-bold whitespace-nowrap ${
                mode === 'freekick' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
              }`}
            >
              Free-Kick
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('shootout')}
              className={`rounded-lg px-2 py-1 text-[11px] font-bold whitespace-nowrap ${
                mode === 'shootout' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
              }`}
            >
              Penalty
            </button>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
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
            onClick={togglePause}
            aria-label="Pause"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-white/15 bg-[#140B29]/90 text-white"
          >
            <Pause className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Outcome Banner */}
      {hud.lastOutcome && !ended && (
        <div className="pointer-events-none fixed top-28 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-amber-400/40 bg-[#140B29]/90 px-4 py-1.5 font-display text-sm font-bold text-amber-300">
          {hud.lastOutcome}
        </div>
      )}

      {/* Bottom Swipe Instruction */}
      {!ended && !paused && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-white/15 bg-[#0F172A]/85 px-4 py-1.5 text-center text-xs text-slate-200 whitespace-nowrap">
          Swipe up &amp; curve toward goal to bend shots past the keeper
        </div>
      )}

      {/* Pause Overlay */}
      {paused && !ended && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xs rounded-3xl border border-cyan-400/30 bg-[#140B29] p-6 space-y-2.5">
            <h3 className="font-display text-xl font-bold text-center text-white">Match Paused</h3>
            <button
              type="button"
              onClick={togglePause}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-amber-400 font-display font-bold text-slate-950"
            >
              <Play className="w-4 h-4 fill-slate-950" /> Resume
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode(mode)}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#1D103D] text-sm font-semibold text-white"
            >
              <RotateCcw className="w-4 h-4" /> Restart Match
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

      {/* Match Complete Overlay */}
      {ended && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-3xl border border-cyan-400/35 bg-[#140B29] p-6 text-center">
            <h3 className="font-display text-2xl font-bold text-white">Full Time</h3>
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#1C103A] p-3">
              <div>
                <div className="text-[11px] text-slate-400">Score</div>
                <div className="font-mono-num text-lg font-bold text-white">{ended.score}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Goals</div>
                <div className="font-mono-num text-lg font-bold text-cyan-300">{ended.goals}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Coins</div>
                <div className="font-mono-num text-lg font-bold text-amber-300">+{ended.coins}</div>
              </div>
            </div>
            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                onClick={() => handleSwitchMode(mode)}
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
