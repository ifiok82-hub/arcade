import React from 'react';
import { Magnet, Pause, Rocket, Shield, Sparkles } from 'lucide-react';
import type { ActiveRunHUDState } from '../types/game';

interface GameHUDProps {
  hud: ActiveRunHUDState;
  showSwipeHint: boolean;
  onPause: () => void;
}

export const GameHUD: React.FC<GameHUDProps> = ({ hud, showSwipeHint, onPause }) => {
  const { powerUps } = hud;

  const activeBars: Array<{
    key: string;
    label: string;
    remaining: number;
    max: number;
    color: string;
    icon: React.ReactNode;
  }> = [];

  if (powerUps.magnet > 0) {
    activeBars.push({
      key: 'magnet',
      label: 'Magnet',
      remaining: powerUps.magnet,
      max: powerUps.magnetMax,
      color: 'bg-rose-500',
      icon: <Magnet className="w-3.5 h-3.5 text-rose-300" />,
    });
  }
  if (powerUps.shield) {
    activeBars.push({
      key: 'shield',
      label: 'Shield',
      remaining: powerUps.shieldTimer,
      max: powerUps.shieldMax,
      color: 'bg-cyan-400',
      icon: <Shield className="w-3.5 h-3.5 text-cyan-300" />,
    });
  }
  if (powerUps.multiplier > 0) {
    activeBars.push({
      key: 'multiplier',
      label: '2x Score',
      remaining: powerUps.multiplier,
      max: powerUps.multiplierMax,
      color: 'bg-amber-400',
      icon: <Sparkles className="w-3.5 h-3.5 text-amber-300" />,
    });
  }
  if (powerUps.jetpack > 0) {
    activeBars.push({
      key: 'jetpack',
      label: 'Jetpack',
      remaining: powerUps.jetpack,
      max: powerUps.jetpackMax,
      color: 'bg-purple-400',
      icon: <Rocket className="w-3.5 h-3.5 text-purple-300" />,
    });
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 pt-safe pb-safe">
      {/* Top HUD Bar */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <div className="rounded-2xl border border-purple-400/25 bg-[#120826]/90 px-4 py-2.5 shadow-lg">
            <div className="flex items-baseline gap-2.5">
              <span className="font-mono-num text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {hud.score.toLocaleString()}
              </span>
              {hud.multiplierValue > 1 && (
                <span className="font-display text-xs font-bold text-amber-400">2X</span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-300 font-mono-num">
              <span>{hud.distance}m</span>
              <span aria-hidden="true">·</span>
              <span>{hud.speedMultiplier.toFixed(1)}x speed</span>
            </div>
          </div>

          {/* Active Power-Up Timers */}
          {activeBars.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {activeBars.map((bar) => {
                const pct = Math.max(0, Math.min(100, (bar.remaining / Math.max(bar.max, 0.1)) * 100));
                return (
                  <div
                    key={bar.key}
                    className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#120826]/90 px-2.5 py-1.5 w-40"
                  >
                    {bar.icon}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between text-[11px] font-medium text-slate-200">
                        <span>{bar.label}</span>
                        <span className="font-mono-num text-slate-300">{bar.remaining.toFixed(1)}s</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div className={`h-full ${bar.color}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {/* Collected Run Coins */}
          <div className="flex items-center gap-2 rounded-2xl border border-amber-400/30 bg-[#120826]/90 px-3.5 py-2.5 shadow-lg">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 font-serif text-xs font-bold text-[#1B0D36]">
              π
            </span>
            <span className="font-mono-num text-lg font-bold text-amber-300">
              {hud.coins.toLocaleString()}
            </span>
          </div>

          {/* Pause Button */}
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause Game"
            className="pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl border border-white/15 bg-[#120826]/90 text-white hover:bg-[#231245] active:scale-95 transition-transform shadow-lg"
          >
            <Pause className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Bottom Swipe Hint & Board Protection Indicator */}
      <div className="flex flex-col items-center gap-2">
        {hud.hasHoverboardProtection && (
          <div className="rounded-xl border border-cyan-400/30 bg-[#120826]/85 px-3 py-1 text-xs font-medium text-cyan-300">
            Hoverboard Armor Ready
          </div>
        )}
        {showSwipeHint && (
          <div className="rounded-2xl border border-white/15 bg-[#120826]/90 px-4 py-2 text-center text-xs font-medium text-slate-200 shadow-lg">
            Swipe Left / Right to steer · Swipe Up to jump · Swipe Down to slide
          </div>
        )}
      </div>
    </div>
  );
};
