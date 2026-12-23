import React, { useEffect, useRef } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Pause, RotateCcw, Zap } from 'lucide-react';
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

export const RaceHud: React.FC<RaceHudProps> = ({
  hud,
  paused,
  showMobileControls,
  onTogglePause,
  onRecover,
  onQuit,
  onTouchChange,
}) => {
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = miniCanvasRef.current;
    if (!canvas || !hud) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const { minX, maxX, minZ, maxZ } = hud.trackBounds;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const pad = 12;
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    const offX = (w - spanX * scale) * 0.5;
    const offY = (h - spanZ * scale) * 0.5;

    const toPx = (x: number, z: number) => ({
      px: offX + (x - minX) * scale,
      py: offY + (z - minZ) * scale,
    });

    // Track outline
    ctx.beginPath();
    hud.trackPoints.forEach((pt, idx) => {
      const { px, py } = toPx(pt.x, pt.z);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(14, 74, 94, 0.9)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Start marker
    if (hud.trackPoints.length > 0) {
      const sp = toPx(hud.trackPoints[0].x, hud.trackPoints[0].z);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(sp.px - 4, sp.py - 4, 8, 8);
    }

    // Racer blips
    hud.minimapBlips.forEach((blip) => {
      const { px, py } = toPx(blip.x, blip.z);
      ctx.beginPath();
      ctx.arc(px, py, blip.isLocal ? 5.5 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = blip.color;
      ctx.fill();
      ctx.lineWidth = blip.isLocal ? 2 : 1;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    });
  }, [hud]);

  if (!hud) return null;

  const boostPct = Math.round(Math.min(100, (hud.boost / Math.max(1, hud.boostMax)) * 100));

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between cappy-hud-safe">
      {/* Top Bar: Place / Lap / Timer & Pause */}
      <div className="flex items-start justify-between gap-2 sm:gap-4">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-3">
          <div className="rounded-xl sm:rounded-2xl bg-[#0c2330]/82 px-2.5 py-1.5 sm:px-4 sm:py-2.5 text-white shadow-lg border border-white/15">
            <div className="text-[10px] sm:text-[11px] font-medium text-cyan-200/90">Position</div>
            <div className="font-display text-xl sm:text-3xl font-extrabold leading-none tabular-nums">
              {formatOrdinal(hud.place)}
              <span className="ml-0.5 sm:ml-1 text-xs sm:text-sm font-semibold text-white/65">/{hud.totalRacers}</span>
            </div>
          </div>
          <div className="rounded-xl sm:rounded-2xl bg-[#0c2330]/82 px-2.5 py-1.5 sm:px-4 sm:py-2.5 text-white shadow-lg border border-white/15">
            <div className="text-[10px] sm:text-[11px] font-medium text-cyan-200/90">Lap</div>
            <div className="font-display text-lg sm:text-2xl font-bold leading-tight font-mono-num">
              {hud.lap} / {hud.totalLaps}
            </div>
          </div>
          <div className="rounded-xl sm:rounded-2xl bg-[#0c2330]/82 px-2.5 py-1.5 sm:px-4 sm:py-2.5 text-white shadow-lg border border-white/15">
            <div className="text-[10px] sm:text-[11px] font-medium text-cyan-200/90">Time</div>
            <div className="font-mono-num text-sm sm:text-xl font-bold leading-tight">
              {formatRaceTime(hud.elapsedMs)}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 pointer-events-auto shrink-0">
          <button
            onClick={onRecover}
            title="Reset onto track (R)"
            aria-label="Reset onto track"
            className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl bg-[#0c2330]/82 text-white border border-white/15 hover:bg-[#163a4d] transition cursor-pointer"
          >
            <RotateCcw className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
          <button
            onClick={onTogglePause}
            title="Pause (Esc)"
            aria-label="Pause"
            className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl bg-[#0c2330]/82 text-white border border-white/15 hover:bg-[#163a4d] transition cursor-pointer"
          >
            <Pause className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
        </div>
      </div>

      {/* Center Countdown / Wrong Way / Trick Popup */}
      <div className="pointer-events-none flex flex-col items-center justify-center gap-2">
        {hud.countdownValue && (
          <div
            className="font-display text-6xl sm:text-8xl font-extrabold tracking-tight drop-shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
            style={{ color: hud.countdownValue === 'GO!' ? '#4ade80' : '#ffd43b' }}
          >
            {hud.countdownValue}
          </div>
        )}
        {hud.wrongWay && (
          <div className="rounded-xl bg-[#dc2626]/92 px-4 py-1.5 sm:px-5 sm:py-2 text-base sm:text-lg font-display font-bold text-white shadow-xl border border-white/25">
            Wrong Way!
          </div>
        )}
        {hud.trickBanner && (
          <div className="rounded-xl bg-[#f59e0b]/95 px-4 py-1.5 sm:px-5 sm:py-2 text-base sm:text-lg font-display font-extrabold text-[#0c2330] shadow-xl">
            {hud.trickBanner}
          </div>
        )}
      </div>

      {/* Bottom Area: Standings & Minimap | Speed & Boost */}
      <div className={`flex items-end justify-between gap-3 sm:gap-4 ${showMobileControls && !paused ? 'mb-16 sm:mb-[4.5rem]' : ''}`}>
        <div className={`${showMobileControls ? 'hidden md:flex' : 'hidden sm:flex'} items-end gap-3`}>
          {/* Minimap */}
          <div className="rounded-2xl bg-[#0c2330]/78 p-2 border border-white/15 shadow-lg">
            <canvas ref={miniCanvasRef} width={132} height={116} className="block" />
          </div>
          {/* Compact Live Standings */}
          <div className="rounded-2xl bg-[#0c2330]/78 px-3 py-2.5 border border-white/15 text-white shadow-lg min-w-[165px]">
            <div className="space-y-1 text-xs">
              {hud.standings.slice(0, 5).map((s) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between gap-3 rounded-lg px-2 py-0.5 ${
                    s.isLocal ? 'bg-white/18 font-bold text-[#ffd43b]' : 'text-white/85'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate max-w-[125px]">
                    <span className="font-mono-num w-4">{s.place}.</span>
                    <span className="truncate">{s.username}</span>
                  </span>
                  <span className="font-mono-num text-[11px] opacity-75">L{s.lap}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Speedometer & Boost Meter */}
        <div className="ml-auto flex flex-col items-end gap-2">
          <div className="rounded-2xl bg-[#0c2330]/82 px-3 py-2 sm:px-4 sm:py-3 text-white border border-white/15 shadow-lg min-w-[144px] sm:min-w-[180px]">
            <div className="flex items-baseline justify-between gap-3 sm:gap-4">
              <span className="font-mono-num text-2xl sm:text-3xl font-bold leading-none">{hud.speedKmh}</span>
              <span className="text-[11px] sm:text-xs font-semibold text-cyan-200">km/h</span>
            </div>
            <div className="mt-1.5 sm:mt-2.5 flex items-center justify-between text-[10px] sm:text-[11px] font-medium text-cyan-100">
              <span className="flex items-center gap-1">
                <Zap className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-[#ffd43b]" />
                Boost
              </span>
              <span className="font-mono-num">{boostPct}%</span>
            </div>
            <div className="mt-1 h-2 sm:h-2.5 w-full overflow-hidden rounded-full bg-white/15">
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
            {!showMobileControls && (
              <div className="mt-1.5 hidden sm:flex items-center justify-between text-[10px] text-white/60 gap-2">
                <span>WASD / Arrows Drive</span>
                <span>Space Jump · Shift Boost</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Responsive Mobile & Tablet Touch Controls */}
      {showMobileControls && !paused && (
        <div className="pointer-events-auto fixed cappy-touch-bar z-30 flex items-end justify-between gap-2 touch-none">
          <div className="flex gap-1.5 sm:gap-2">
            <button
              aria-label="Steer Left"
              onPointerDown={(e) => { e.preventDefault(); onTouchChange({ left: true }); }}
              onPointerUp={() => onTouchChange({ left: false })}
              onPointerLeave={() => onTouchChange({ left: false })}
              onPointerCancel={() => onTouchChange({ left: false })}
              className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-2xl bg-[#0c2330]/85 text-white border border-white/25 active:bg-[#06b6d4] touch-none select-none shadow-lg"
            >
              <ArrowLeft className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
            <button
              aria-label="Steer Right"
              onPointerDown={(e) => { e.preventDefault(); onTouchChange({ right: true }); }}
              onPointerUp={() => onTouchChange({ right: false })}
              onPointerLeave={() => onTouchChange({ right: false })}
              onPointerCancel={() => onTouchChange({ right: false })}
              className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-2xl bg-[#0c2330]/85 text-white border border-white/25 active:bg-[#06b6d4] touch-none select-none shadow-lg"
            >
              <ArrowRight className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
          </div>
          <div className="flex gap-1.5 sm:gap-2">
            <button
              aria-label="Brake or Reverse"
              onPointerDown={(e) => { e.preventDefault(); onTouchChange({ brake: true }); }}
              onPointerUp={() => onTouchChange({ brake: false })}
              onPointerLeave={() => onTouchChange({ brake: false })}
              onPointerCancel={() => onTouchChange({ brake: false })}
              className="flex h-12 w-11 sm:h-14 sm:w-12 items-center justify-center rounded-2xl bg-[#0c2330]/85 text-white border border-white/25 active:bg-rose-500 touch-none select-none shadow-lg"
            >
              <ArrowDown className="h-5 w-5" />
            </button>
            <button
              onPointerDown={(e) => { e.preventDefault(); onTouchChange({ jump: true }); }}
              onPointerUp={() => onTouchChange({ jump: false })}
              onPointerLeave={() => onTouchChange({ jump: false })}
              onPointerCancel={() => onTouchChange({ jump: false })}
              className="flex h-12 sm:h-14 px-2.5 sm:px-3.5 items-center justify-center rounded-2xl bg-[#f59e0b]/92 text-[#0c2330] text-[11px] sm:text-xs font-extrabold border border-white/30 active:brightness-95 touch-none select-none shadow-lg"
            >
              Jump
            </button>
            <button
              onPointerDown={(e) => { e.preventDefault(); onTouchChange({ boost: true }); }}
              onPointerUp={() => onTouchChange({ boost: false })}
              onPointerLeave={() => onTouchChange({ boost: false })}
              onPointerCancel={() => onTouchChange({ boost: false })}
              className="flex h-12 sm:h-14 px-2.5 sm:px-3.5 items-center justify-center rounded-2xl bg-[#06b6d4]/92 text-white text-[11px] sm:text-xs font-extrabold border border-white/30 active:brightness-95 touch-none select-none shadow-lg"
            >
              Boost
            </button>
            <button
              aria-label="Accelerate"
              onPointerDown={(e) => { e.preventDefault(); onTouchChange({ accel: true }); }}
              onPointerUp={() => onTouchChange({ accel: false })}
              onPointerLeave={() => onTouchChange({ accel: false })}
              onPointerCancel={() => onTouchChange({ accel: false })}
              className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-2xl bg-[#22c55e]/92 text-white border border-white/30 active:brightness-95 touch-none select-none shadow-lg"
            >
              <ArrowUp className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
          </div>
        </div>
      )}

      {/* Pause Overlay */}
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
