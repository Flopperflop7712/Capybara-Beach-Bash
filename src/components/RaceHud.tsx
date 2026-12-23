import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Zap } from 'lucide-react';
import { HudSnapshot } from '../game/engine.ts';
import { formatOrdinal, formatRaceTime } from '../services/api.ts';

interface RaceHudProps {
  hud: HudSnapshot | null;
  paused: boolean;
  showMobileControls: boolean;
  onTogglePause: () => void;
  onRecover: () => void;
  onQuit: () => void;
  onTouchChange: (input: Partial<{ accel: boolean; brake: boolean; left: boolean; right: boolean; jump: boolean; boost: boolean }>) => void;
}

interface TouchHoldButtonProps {
  ariaLabel: string;
  className: string;
  activeClassName: string;
  onPressChange: (pressed: boolean) => void;
  children: React.ReactNode;
}

/**
 * Multi-touch-safe press-and-hold button using pointer capture so separate
 * fingers can steer and boost simultaneously without cancelling each other.
 */
const TouchHoldButton: React.FC<TouchHoldButtonProps> = ({
  ariaLabel,
  className,
  activeClassName,
  onPressChange,
  children,
}) => {
  const activePointerId = useRef<number | null>(null);
  const [pressed, setPressed] = useState(false);

  const release = useCallback(
    (pointerId?: number) => {
      if (activePointerId.current === null) return;
      if (pointerId !== undefined && activePointerId.current !== pointerId) return;
      activePointerId.current = null;
      setPressed(false);
      onPressChange(false);
    },
    [onPressChange]
  );

  useEffect(() => {
    return () => {
      if (activePointerId.current !== null) {
        activePointerId.current = null;
        onPressChange(false);
      }
    };
  }, [onPressChange]);

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={pressed}
      onPointerDown={(e) => {
        e.preventDefault();
        if (activePointerId.current !== null) return;
        activePointerId.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture is unavailable
        }
        setPressed(true);
        onPressChange(true);
      }}
      onPointerUp={(e) => release(e.pointerId)}
      onPointerCancel={(e) => release(e.pointerId)}
      onLostPointerCapture={(e) => release(e.pointerId)}
      onContextMenu={(e) => e.preventDefault()}
      className={`${className} ${pressed ? activeClassName : ''} touch-none select-none cursor-pointer transition-transform duration-75`}
    >
      {children}
    </button>
  );
};

export const RaceHud: React.FC<RaceHudProps> = ({
  hud,
  paused,
  showMobileControls,
  onTogglePause,
  onRecover,
  onQuit,
  onTouchChange,
}) => {
  const handleLeft = useCallback((p: boolean) => onTouchChange({ left: p }), [onTouchChange]);
  const handleRight = useCallback((p: boolean) => onTouchChange({ right: p }), [onTouchChange]);
  const handleJump = useCallback((p: boolean) => onTouchChange({ jump: p }), [onTouchChange]);
  const handleBoost = useCallback((p: boolean) => onTouchChange({ boost: p }), [onTouchChange]);

  if (!hud) return null;

  const boostPct = Math.round(Math.max(0, Math.min(100, (hud.boost / Math.max(1, hud.boostMax)) * 100)));
  const boostReady = hud.isBoosting || hud.boost > 12;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between cappy-hud-safe">
      {/* Minimal Edge-Anchored Race HUD: Position · Slim Boost Bar · Time */}
      <div className="flex items-center justify-between gap-2 sm:gap-4">
        {/* 1. Position (e.g. 2nd / 8th) */}
        <div
          className="rounded-lg sm:rounded-xl bg-[#0c2330]/75 backdrop-blur-sm px-2.5 py-1 sm:px-3.5 sm:py-1.5 border border-white/15 shadow-md"
          aria-label="Race position"
        >
          <span className="font-display text-sm sm:text-xl font-extrabold leading-none text-white tabular-nums whitespace-nowrap">
            {formatOrdinal(hud.place)}
            <span className="mx-1 text-white/45 font-semibold">/</span>
            <span className="text-white/80 font-bold">{formatOrdinal(hud.totalRacers)}</span>
          </span>
        </div>

        {/* 3. Slim Boost Bar */}
        <div
          className="h-2 sm:h-2.5 w-20 sm:w-28 md:w-36 overflow-hidden rounded-full bg-[#0c2330]/70 border border-white/20 shadow-md shrink-0"
          role="progressbar"
          aria-label="Boost meter"
          aria-valuenow={boostPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full transition-all duration-75"
            style={{
              width: `${boostPct}%`,
              background: hud.isBoosting
                ? 'linear-gradient(90deg, #f97316, #facc15)'
                : 'linear-gradient(90deg, #06b6d4, #67e8f9)',
            }}
          />
        </div>

        {/* 2. Race Timer */}
        <div
          className="rounded-lg sm:rounded-xl bg-[#0c2330]/75 backdrop-blur-sm px-2.5 py-1 sm:px-3.5 sm:py-1.5 border border-white/15 shadow-md"
          aria-label="Race time"
        >
          <span className="font-mono-num text-sm sm:text-xl font-bold leading-none text-white whitespace-nowrap">
            {formatRaceTime(hud.elapsedMs)}
          </span>
        </div>
      </div>

      {/* Start Countdown Only (before active racing begins) */}
      {hud.countdownValue && (
        <div className="pointer-events-none flex flex-1 items-center justify-center">
          <div
            className="font-display text-6xl sm:text-8xl font-extrabold tracking-tight drop-shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
            style={{ color: hud.countdownValue === 'GO!' ? '#4ade80' : '#ffd43b' }}
          >
            {hud.countdownValue}
          </div>
        </div>
      )}

      {/* Auto-Accelerate Touch Controls: Steer (Left) | Jump & Dedicated Boost (Right) */}
      {showMobileControls && !paused && (
        <div className="pointer-events-none fixed cappy-touch-bar z-30 flex items-end justify-between gap-4">
          {/* Left Thumb: Steering */}
          <div className="pointer-events-auto flex items-center gap-2.5 sm:gap-3">
            <TouchHoldButton
              ariaLabel="Steer Left"
              onPressChange={handleLeft}
              className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-2xl bg-[#0c2330]/78 backdrop-blur-sm text-white border border-white/25 shadow-lg"
              activeClassName="scale-95 bg-[#06b6d4]/90 border-white/60"
            >
              <ArrowLeft className="h-7 w-7 sm:h-8 sm:w-8" />
            </TouchHoldButton>
            <TouchHoldButton
              ariaLabel="Steer Right"
              onPressChange={handleRight}
              className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-2xl bg-[#0c2330]/78 backdrop-blur-sm text-white border border-white/25 shadow-lg"
              activeClassName="scale-95 bg-[#06b6d4]/90 border-white/60"
            >
              <ArrowRight className="h-7 w-7 sm:h-8 sm:w-8" />
            </TouchHoldButton>
          </div>

          {/* Right Thumb: Jump & Dedicated Boost */}
          <div className="pointer-events-auto flex items-end gap-2.5 sm:gap-3">
            <TouchHoldButton
              ariaLabel="Jump"
              onPressChange={handleJump}
              className="flex h-12 sm:h-14 px-3.5 sm:px-4 items-center justify-center rounded-2xl bg-[#0c2330]/75 backdrop-blur-sm text-white text-xs sm:text-sm font-bold border border-white/25 shadow-lg"
              activeClassName="scale-95 bg-[#f59e0b]/95 text-[#0c2330] border-white/60"
            >
              Jump
            </TouchHoldButton>
            <TouchHoldButton
              ariaLabel="Hold to Boost"
              onPressChange={handleBoost}
              className={`flex h-16 w-20 sm:h-[4.5rem] sm:w-24 flex-col items-center justify-center gap-0.5 rounded-2xl border shadow-xl font-display font-extrabold text-xs sm:text-sm tracking-wide ${
                hud.isBoosting
                  ? 'bg-gradient-to-t from-[#f97316] to-[#facc15] text-[#0c2330] border-white/80'
                  : boostReady
                    ? 'bg-gradient-to-t from-[#0891b2]/95 to-[#22d3ee]/95 text-white border-white/45'
                    : 'bg-[#0c2330]/65 text-white/50 border-white/15'
              }`}
              activeClassName="scale-95 brightness-110"
            >
              <Zap className={`h-5 w-5 sm:h-6 sm:w-6 ${hud.isBoosting ? 'fill-current' : ''}`} />
              <span>BOOST</span>
            </TouchHoldButton>
          </div>
        </div>
      )}

      {/* Pause Overlay (opened via Esc key) */}
      {paused && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#0c2330]/65 cappy-modal-safe">
          <div className="w-full max-w-sm max-h-full overflow-y-auto cappy-scroll rounded-3xl bg-[#fffaf0] p-6 text-[#0c2330] shadow-2xl border border-[#0c2330]/10">
            <h2 className="font-display text-3xl font-extrabold text-center">Paused</h2>
            <p className="mt-1 text-center text-sm text-[#0c2330]/65">Take a breather on the sandbar</p>
            <div className="mt-6 flex flex-col gap-3">
              <button
                onClick={onTogglePause}
                className="w-full rounded-xl bg-[#0e7490] px-5 py-3 text-sm font-bold text-white hover:bg-[#0c5e75] transition cursor-pointer"
              >
                Resume Race
              </button>
              <button
                onClick={() => {
                  onRecover();
                  onTogglePause();
                }}
                className="w-full rounded-xl bg-[#e0f2fe] px-5 py-3 text-sm font-bold text-[#0c4a6e] hover:bg-[#bae6fd] transition cursor-pointer"
              >
                Reset to Track
              </button>
              <button
                onClick={onQuit}
                className="w-full rounded-xl bg-[#fee2e2] px-5 py-3 text-sm font-bold text-[#991b1b] hover:bg-[#fecaca] transition cursor-pointer"
              >
                Leave Race
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
