import React, { useEffect, useRef, useState } from 'react';
import { Clock, Home, Pause, Play, RotateCcw, ShoppingBag } from 'lucide-react';
import { BallShooterEngine } from '../../game/ballShooterEngine';
import type { BallShooterHUDState, PlayerSaveData } from '../../types/game';

interface BallShooterViewProps {
  save: PlayerSaveData;
  onUseExtraTime: () => boolean;
  onOpenStore: () => void;
  onFinishGame: (result: { score: number; coins: number; metricLabel: string; durationMs?: number }) => void;
  onExitToHub: () => void;
}

export const BallShooterView: React.FC<BallShooterViewProps> = ({
  save,
  onUseExtraTime,
  onOpenStore,
  onFinishGame,
  onExitToHub,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BallShooterEngine | null>(null);

  const [paused, setPaused] = useState(false);
  const [matchKey, setMatchKey] = useState(0);
  const [ended, setEnded] = useState<{ score: number; coins: number; wave: number } | null>(null);
  const [hud, setHud] = useState<BallShooterHUDState>({
    score: 0,
    timeLeft: 45,
    targetsRemaining: 7,
    wave: 1,
    combo: 0,
    coinsEarned: 0,
    cannonShots: 0,
    laserSightLevel: 1,
    multiBallActive: false,
    cameraMode: 'shoulder',
  });

  const cannon = save.equippedItems.ball_shooter?.cannon || 'cannon_single';
  const sight = save.equippedItems.ball_shooter?.sight || 'sight_standard';

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new BallShooterEngine(
      el,
      { cannon, sight },
      {
        onHudUpdate: (next) => setHud(next),
        onFinish: (res) => {
          setEnded(res);
          onFinishGame({
            score: res.score,
            coins: res.coins,
            metricLabel: `Wave ${res.wave}`,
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
  }, [cannon, sight, matchKey]);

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

  const handleExtraTime = () => {
    if (onUseExtraTime()) {
      engineRef.current?.addExtraTime(15);
    } else {
      onOpenStore();
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#070b1c]">
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* Top HUD */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3 pt-safe">
        <div className="rounded-2xl border border-emerald-400/25 bg-[#0F172A]/90 px-3.5 py-2 shadow-lg">
          <div className="flex items-baseline gap-2">
            <span className="font-mono-num text-2xl font-bold text-white">
              {hud.score.toLocaleString()}
            </span>
            {hud.combo > 1 && (
              <span className="font-display text-xs font-bold text-amber-400">{hud.combo}x</span>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-300 font-mono-num">
            <span className={hud.timeLeft <= 10 ? 'text-rose-400 font-bold' : ''}>{hud.timeLeft}s</span>
            <span aria-hidden="true">·</span>
            <span>Wave {hud.wave}</span>
            <span aria-hidden="true">·</span>
            <span>{hud.targetsRemaining} left</span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              engineRef.current?.setCameraMode(hud.cameraMode === 'shoulder' ? 'first_person' : 'shoulder')
            }
            className="min-h-[44px] rounded-xl border border-cyan-400/35 bg-[#140B29]/90 px-2.5 py-2 text-xs font-bold text-cyan-200 whitespace-nowrap"
          >
            {hud.cameraMode === 'shoulder' ? '1st Person' : '3rd Person'}
          </button>
          <button
            type="button"
            onClick={handleExtraTime}
            className="min-h-[44px] flex items-center gap-1 rounded-xl border border-emerald-400/35 bg-[#140B29]/90 px-2.5 py-2 text-xs font-bold text-emerald-300"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>+15s ({save.consumables.shooterExtraTime})</span>
          </button>
          <button
            type="button"
            onClick={onOpenStore}
            className="min-h-[44px] flex items-center gap-1 rounded-xl border border-amber-400/35 bg-[#140B29]/90 px-2.5 py-2 text-xs font-bold text-amber-300"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Shop</span>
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

      {!paused && !ended && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-white/15 bg-[#0F172A]/85 px-4 py-1.5 text-center text-xs text-slate-200 whitespace-nowrap">
          Tap anywhere in the arena to fire energy spheres at moving targets
        </div>
      )}

      {paused && !ended && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xs rounded-3xl border border-emerald-400/30 bg-[#140B29] p-6 space-y-2.5">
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
              <RotateCcw className="w-4 h-4" /> Restart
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

      {ended && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-sm rounded-3xl border border-emerald-400/35 bg-[#140B29] p-6 text-center">
            <h3 className="font-display text-2xl font-bold text-white">Time Up!</h3>
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#1C103A] p-3">
              <div>
                <div className="text-[11px] text-slate-400">Score</div>
                <div className="font-mono-num text-lg font-bold text-white">{ended.score}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Wave</div>
                <div className="font-mono-num text-lg font-bold text-emerald-300">{ended.wave}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Coins</div>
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
