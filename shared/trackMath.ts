import type { TrackDef, Vec3 } from './types.ts';

export interface TrackSample {
  t: number;
  point: Vec3;
  tangent: Vec3;
  right: Vec3;
  distance: number;
}

export interface SampledTrack {
  def: TrackDef;
  samples: TrackSample[];
  totalLength: number;
  numCheckpoints: number;
}

function catmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, u: number): Vec3 {
  const u2 = u * u;
  const u3 = u2 * u;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * u +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * u +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3),
    z:
      0.5 *
      (2 * p1.z +
        (-p0.z + p2.z) * u +
        (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * u2 +
        (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * u3),
  };
}

function evalClosedSpline(points: Vec3[], tNorm: number): Vec3 {
  const n = points.length;
  const t = ((tNorm % 1) + 1) % 1;
  const scaled = t * n;
  const seg = Math.floor(scaled) % n;
  const localU = scaled - Math.floor(scaled);
  const p0 = points[(seg - 1 + n) % n];
  const p1 = points[seg];
  const p2 = points[(seg + 1) % n];
  const p3 = points[(seg + 2) % n];
  return catmullRom(p0, p1, p2, p3, localU);
}

const trackCache = new Map<string, SampledTrack>();

export function buildSampledTrack(def: TrackDef, sampleCount = 280): SampledTrack {
  const cached = trackCache.get(def.id);
  if (cached) return cached;

  const rawPts: Vec3[] = [];
  for (let i = 0; i < sampleCount; i++) {
    rawPts.push(evalClosedSpline(def.controlPoints, i / sampleCount));
  }

  let accDist = 0;
  const samples: TrackSample[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const prev = rawPts[(i - 1 + sampleCount) % sampleCount];
    const curr = rawPts[i];
    const next = rawPts[(i + 1) % sampleCount];
    if (i > 0) {
      accDist += Math.hypot(curr.x - prev.x, curr.z - prev.z);
    }
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const tangent: Vec3 = { x: tx / len, y: 0, z: tz / len };
    // Right vector in XZ plane (assuming Y up): tangent x up = (-tz, 0, tx)
    const right: Vec3 = { x: -tangent.z, y: 0, z: tangent.x };
    samples.push({
      t: i / sampleCount,
      point: curr,
      tangent,
      right,
      distance: accDist,
    });
  }
  const last = rawPts[sampleCount - 1];
  const first = rawPts[0];
  const totalLength = accDist + Math.hypot(first.x - last.x, first.z - last.z);

  const built: SampledTrack = {
    def,
    samples,
    totalLength,
    numCheckpoints: 8,
  };
  trackCache.set(def.id, built);
  return built;
}

export function sampleTrackAt(track: SampledTrack, tNorm: number): TrackSample {
  const n = track.samples.length;
  const t = ((tNorm % 1) + 1) % 1;
  const f = t * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const alpha = f - Math.floor(f);
  const a = track.samples[i0];
  const b = track.samples[i1];

  const tx = a.tangent.x + (b.tangent.x - a.tangent.x) * alpha;
  const tz = a.tangent.z + (b.tangent.z - a.tangent.z) * alpha;
  const tLen = Math.hypot(tx, tz) || 1;
  const tangent = { x: tx / tLen, y: 0, z: tz / tLen };
  const right = { x: -tangent.z, y: 0, z: tangent.x };

  return {
    t,
    point: {
      x: a.point.x + (b.point.x - a.point.x) * alpha,
      y: a.point.y + (b.point.y - a.point.y) * alpha,
      z: a.point.z + (b.point.z - a.point.z) * alpha,
    },
    tangent,
    right,
    distance: a.distance + (b.distance - a.distance) * alpha,
  };
}

export interface ClosestTrackResult {
  sample: TrackSample;
  t: number;
  distSq: number;
  lateralDist: number; // signed: + right, - left
}

export function findClosestOnTrack(track: SampledTrack, x: number, z: number): ClosestTrackResult {
  const n = track.samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < n; i++) {
    const p = track.samples[i].point;
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  const s = track.samples[bestIdx];
  const dx = x - s.point.x;
  const dz = z - s.point.z;
  const lateralDist = dx * s.right.x + dz * s.right.z;
  const forwardDelta = dx * s.tangent.x + dz * s.tangent.z;
  const segLen = track.totalLength / n;
  const refinedT = (((bestIdx + forwardDelta / segLen) / n) % 1 + 1) % 1;
  const refinedSample = sampleTrackAt(track, refinedT);
  const rdx = x - refinedSample.point.x;
  const rdz = z - refinedSample.point.z;
  return {
    sample: refinedSample,
    t: refinedT,
    distSq: rdx * rdx + rdz * rdz,
    lateralDist: rdx * refinedSample.right.x + rdz * refinedSample.right.z,
  };
}

export function getStartGridTransform(
  track: SampledTrack,
  slot: number
): { x: number; y: number; z: number; yaw: number } {
  // 2 columns x 4 rows behind start line (t = 0)
  const col = slot % 2 === 0 ? -1 : 1;
  const row = Math.floor(slot / 2);
  const distBack = 5.5 + row * 5.2;
  const tStart = (((-distBack / track.totalLength) % 1) + 1) % 1;
  const s = sampleTrackAt(track, tStart);
  const lat = col * 4.4;
  return {
    x: s.point.x + s.right.x * lat,
    y: 0.15,
    z: s.point.z + s.right.z * lat,
    yaw: Math.atan2(s.tangent.x, s.tangent.z),
  };
}

export function sampleWaveHeight(
  def: TrackDef,
  x: number,
  z: number,
  timeSec: number
): number {
  const base =
    Math.sin(x * 0.09 + timeSec * 1.65) * 0.5 +
    Math.cos(z * 0.08 - timeSec * 1.35) * 0.5;
  const ripple = Math.sin((x + z) * 0.17 + timeSec * 2.4) * 0.25;

  // Periodic giant wave sweeping diagonally across the lagoon
  const cycle = timeSec % def.giantWaveInterval;
  let giant = 0;
  if (cycle < 9) {
    const wavePos = -260 + cycle * 65;
    const coord = x * 0.65 + z * 0.76;
    const dist = Math.abs(coord - wavePos);
    if (dist < 22) {
      const bell = Math.cos((dist / 22) * (Math.PI / 2));
      giant = bell * bell * def.giantWaveHeight;
    }
  }

  return (base + ripple) * def.waveHeight + giant;
}

export function evaluateRampHeight(
  track: SampledTrack,
  x: number,
  z: number
): { onRamp: boolean; height: number; slopeAngle: number; rampIndex: number } {
  for (let i = 0; i < track.def.ramps.length; i++) {
    const r = track.def.ramps[i];
    const s = sampleTrackAt(track, r.t);
    const rx = s.point.x + s.right.x * (r.lateral * (track.def.trackWidth * 0.5));
    const rz = s.point.z + s.right.z * (r.lateral * (track.def.trackWidth * 0.5));
    const dx = x - rx;
    const dz = z - rz;
    const localFwd = dx * s.tangent.x + dz * s.tangent.z;
    const localRight = dx * s.right.x + dz * s.right.z;
    if (Math.abs(localRight) <= r.width * 0.56 && Math.abs(localFwd) <= r.length * 0.52) {
      const u = Math.max(0, Math.min(1, (localFwd + r.length * 0.5) / r.length));
      const h = u * r.height;
      return {
        onRamp: true,
        height: h,
        slopeAngle: Math.atan2(r.height, r.length),
        rampIndex: i,
      };
    }
  }
  return { onRamp: false, height: 0, slopeAngle: 0, rampIndex: -1 };
}

export function isPointInShortcut(track: SampledTrack, x: number, z: number): boolean {
  for (const sc of track.def.shortcuts) {
    const pts = sc.controlPoints;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz || 1;
      const u = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / abLenSq));
      const px = a.x + abx * u;
      const pz = a.z + abz * u;
      const d = Math.hypot(x - px, z - pz);
      if (d <= sc.width * 0.72) return true;
    }
  }
  return false;
}

export function isOnTrackOrShortcut(track: SampledTrack, x: number, z: number): {
  valid: boolean;
  closest: ClosestTrackResult;
  inShortcut: boolean;
} {
  const closest = findClosestOnTrack(track, x, z);
  const inShortcut = isPointInShortcut(track, x, z);
  const maxHalf = track.def.trackWidth * 0.5;
  return {
    valid: inShortcut || Math.abs(closest.lateralDist) <= maxHalf,
    closest,
    inShortcut,
  };
}

export function isTrackTInCurrent(t: number, tStart: number, tEnd: number): boolean {
  if (tStart <= tEnd) return t >= tStart && t <= tEnd;
  return t >= tStart || t <= tEnd;
}

export interface LapProgressState {
  lap: number;
  checkpoint: number;
  lastT: number;
  lastLapCrossMs: number;
  bestLapMs: number | null;
  progress: number;
  finished: boolean;
  finishTimeMs: number | null;
}

export type LapEvent = 'none' | 'lap' | 'finished';

/**
 * Shared client + server lap tracker using strictly monotonic ordered sectors
 * and explicit forward wrap detection across the start/finish line (t = 0).
 * Checking the wrap crossing BEFORE resetting `checkpoint` fixes the classic
 * bug where wrapping checkpoint 7 -> 0 discarded every lap completion.
 */
export function evaluateLapProgress(
  state: LapProgressState,
  currT: number,
  numCheckpoints: number,
  elapsedMs: number,
  totalLaps: number,
  minLapMs = 8000,
  wrapOnFinish = false
): LapEvent {
  if (state.finished) {
    state.lastT = currT;
    state.progress = totalLaps + 1;
    return 'none';
  }

  const prevT = state.lastT;
  const cp = Math.floor(currT * numCheckpoints);
  let event: LapEvent = 'none';

  // 1. Check forward finish-line crossing BEFORE advancing/wrapping checkpoint
  const crossedForward = prevT > 0.72 && currT < 0.28;
  const completedSectors = state.checkpoint >= numCheckpoints - 2;
  const lapMs = elapsedMs - state.lastLapCrossMs;

  if (crossedForward && completedSectors && lapMs >= minLapMs) {
    state.lastLapCrossMs = elapsedMs;
    if (!state.bestLapMs || lapMs < state.bestLapMs) {
      state.bestLapMs = lapMs;
    }
    if (state.lap >= totalLaps) {
      if (wrapOnFinish) {
        state.lap = 1;
        state.checkpoint = 0;
        event = 'lap';
      } else {
        state.finished = true;
        state.finishTimeMs = elapsedMs;
        state.progress = totalLaps + 1;
        state.checkpoint = 0;
        state.lastT = currT;
        return 'finished';
      }
    } else {
      state.lap += 1;
      state.checkpoint = 0;
      event = 'lap';
    }
  } else {
    // 2. Advance checkpoint strictly forward (never wrap 7 -> 0 here)
    // Ignore the pre-start grid zone (t > 0.72) while checkpoint is still 0
    const inStartGridZone = state.checkpoint === 0 && currT > 0.72;
    if (!inStartGridZone && cp > state.checkpoint && cp <= state.checkpoint + 3) {
      state.checkpoint = cp;
    }
  }

  state.lastT = currT;

  // 3. Monotonic progress value for accurate race standings (including pre-start grid)
  if (state.checkpoint <= 1 && currT > 0.72) {
    state.progress = (state.lap - 1) + (currT - 1);
  } else {
    state.progress = (state.lap - 1) + currT;
  }

  return event;
}

