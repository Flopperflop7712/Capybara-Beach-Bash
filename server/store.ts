import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ACHIEVEMENTS,
  COSMETICS,
  DEFAULT_LOADOUT,
  VEHICLE_MAP,
  computeLevelFromXp,
  generateDailyChallenges,
  todayResetKey,
} from '../shared/gameData.ts';
import type {
  CustomizationLoadout,
  GameMode,
  LeaderboardEntry,
  PlayerProfile,
  TrackId,
  VehicleId,
} from '../shared/types.ts';

interface DatabaseSchema {
  profiles: Record<string, PlayerProfile>;
  leaderboards: LeaderboardEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'cappy-db.json');

let db: DatabaseSchema = {
  profiles: {},
  leaderboards: [],
};

let diskWritable = true;
let saveWarned = false;

function ensureDir() {
  if (!diskWritable) return false;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    return true;
  } catch (err) {
    diskWritable = false;
    if (!saveWarned) {
      saveWarned = true;
      console.warn('Cappy DB running in memory only (data directory not writable):', err);
    }
    return false;
  }
}

export function loadDatabase() {
  if (!ensureDir()) return;
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && typeof parsed === 'object') {
        db = {
          profiles: parsed.profiles || {},
          leaderboards: Array.isArray(parsed.leaderboards) ? parsed.leaderboards : [],
        };
      }
    } catch {
      db = { profiles: {}, leaderboards: [] };
    }
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function writeDatabaseNow() {
  if (!ensureDir()) return;
  try {
    const tmp = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmp, DB_PATH);
  } catch (err) {
    if (!saveWarned) {
      saveWarned = true;
      console.error('Failed to save Cappy DB:', err);
    }
  }
}

function scheduleSave() {
  if (saveTimer || !diskWritable) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeDatabaseNow();
  }, 150);
}

export function flushDatabase() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    writeDatabaseNow();
  }
}

export function sanitizeUsername(name: unknown): string {
  if (typeof name !== 'string') return 'BeachCapy';
  const cleaned = name.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);
  return cleaned || 'BeachCapy';
}

function createDefaultProfile(id: string, username: string): PlayerProfile {
  const dateKey = todayResetKey();
  return {
    id,
    username: sanitizeUsername(username),
    isGuest: true,
    coins: 450,
    xp: 0,
    level: 1,
    unlockedVehicles: ['pool_float'],
    unlockedCosmetics: [
      'fur:chestnut',
      'hat:none',
      'hat:beach_hat',
      'eyewear:none',
      'eyewear:sunglasses',
      'outfit:none',
      'pattern:solid',
      'pattern:stripes',
      'trail:foam',
      'boost:cyan_burst',
      'decor:none',
    ],
    loadout: { ...DEFAULT_LOADOUT },
    trackRecords: {},
    bestLaps: {},
    claimedAchievements: [],
    dailyChallenges: generateDailyChallenges(dateKey),
    dailyResetKey: dateKey,
    stats: {
      racesCompleted: 0,
      wins: 0,
      podiums: 0,
      tricksLanded: 0,
      orbsCollected: 0,
      boostsUsed: 0,
      totalCoinsEarned: 450,
      bestLapOverall: null,
    },
    settings: {
      musicVolume: 0.35,
      sfxVolume: 0.7,
      muted: false,
      graphicsQuality: 'high',
      controlScheme: 'auto',
      cameraShake: true,
    },
    updatedAt: Date.now(),
  };
}

function refreshDailies(profile: PlayerProfile) {
  const key = todayResetKey();
  if (profile.dailyResetKey !== key) {
    profile.dailyResetKey = key;
    profile.dailyChallenges = generateDailyChallenges(key);
    profile.updatedAt = Date.now();
    scheduleSave();
  }
}

export function getOrCreateProfile(id?: string, username?: string): PlayerProfile {
  const cleanId =
    typeof id === 'string' && /^[a-zA-Z0-9_-]{6,48}$/.test(id)
      ? id
      : `cappy_${crypto.randomBytes(8).toString('hex')}`;
  let profile = db.profiles[cleanId];
  if (!profile) {
    profile = createDefaultProfile(cleanId, username || `Capy${Math.floor(100 + Math.random() * 899)}`);
    db.profiles[cleanId] = profile;
    scheduleSave();
  } else {
    refreshDailies(profile);
  }
  return profile;
}

export function getProfile(id: string): PlayerProfile | null {
  const profile = db.profiles[id];
  if (!profile) return null;
  refreshDailies(profile);
  return profile;
}

export function updateProfileUsernameAndSettings(
  id: string,
  updates: { username?: string; settings?: Partial<PlayerProfile['settings']> }
): PlayerProfile | null {
  const profile = getProfile(id);
  if (!profile) return null;
  if (updates.username !== undefined) {
    profile.username = sanitizeUsername(updates.username);
  }
  if (updates.settings && typeof updates.settings === 'object') {
    const s = updates.settings;
    if (typeof s.musicVolume === 'number') {
      profile.settings.musicVolume = Math.max(0, Math.min(1, s.musicVolume));
    }
    if (typeof s.sfxVolume === 'number') {
      profile.settings.sfxVolume = Math.max(0, Math.min(1, s.sfxVolume));
    }
    if (typeof s.muted === 'boolean') profile.settings.muted = s.muted;
    if (s.graphicsQuality === 'low' || s.graphicsQuality === 'medium' || s.graphicsQuality === 'high') {
      profile.settings.graphicsQuality = s.graphicsQuality;
    }
    if (s.controlScheme === 'auto' || s.controlScheme === 'desktop' || s.controlScheme === 'mobile') {
      profile.settings.controlScheme = s.controlScheme;
    }
    if (typeof s.cameraShake === 'boolean') profile.settings.cameraShake = s.cameraShake;
  }
  profile.updatedAt = Date.now();
  scheduleSave();
  return profile;
}

export function purchaseItem(
  id: string,
  kind: 'vehicle' | 'cosmetic',
  itemId: string
): { ok: boolean; error?: string; profile?: PlayerProfile } {
  const profile = getProfile(id);
  if (!profile) return { ok: false, error: 'Profile not found' };

  if (kind === 'vehicle') {
    const v = VEHICLE_MAP[itemId as VehicleId];
    if (!v) return { ok: false, error: 'Vehicle not found' };
    if (profile.unlockedVehicles.includes(v.id)) {
      return { ok: true, profile };
    }
    if (profile.level < v.unlockLevel) {
      return { ok: false, error: `Requires level ${v.unlockLevel}` };
    }
    if (profile.coins < v.cost) {
      return { ok: false, error: 'Not enough Beach Coins' };
    }
    profile.coins -= v.cost;
    profile.unlockedVehicles.push(v.id);
    profile.loadout.vehicleId = v.id;
    profile.loadout.vehicleColor = v.defaultColor;
    profile.updatedAt = Date.now();
    scheduleSave();
    return { ok: true, profile };
  }

  // cosmetic itemId formatted as category:id
  const [category, rawId] = itemId.split(':');
  const item = COSMETICS.find((c) => c.category === category && c.id === rawId);
  if (!item) return { ok: false, error: 'Cosmetic not found' };
  const key = `${item.category}:${item.id}`;
  if (profile.unlockedCosmetics.includes(key)) {
    return { ok: true, profile };
  }
  if (profile.level < item.unlockLevel) {
    return { ok: false, error: `Requires level ${item.unlockLevel}` };
  }
  if (profile.coins < item.cost) {
    return { ok: false, error: 'Not enough Beach Coins' };
  }
  profile.coins -= item.cost;
  profile.unlockedCosmetics.push(key);
  profile.updatedAt = Date.now();
  scheduleSave();
  return { ok: true, profile };
}

export function equipLoadout(
  id: string,
  partial: Partial<CustomizationLoadout>
): { ok: boolean; error?: string; profile?: PlayerProfile } {
  const profile = getProfile(id);
  if (!profile) return { ok: false, error: 'Profile not found' };

  if (partial.vehicleId && profile.unlockedVehicles.includes(partial.vehicleId)) {
    profile.loadout.vehicleId = partial.vehicleId;
  }
  if (typeof partial.vehicleColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(partial.vehicleColor)) {
    profile.loadout.vehicleColor = partial.vehicleColor;
  }
  if (partial.vehiclePattern && profile.unlockedCosmetics.includes(`pattern:${partial.vehiclePattern}`)) {
    profile.loadout.vehiclePattern = partial.vehiclePattern;
  }
  if (partial.furColor && profile.unlockedCosmetics.includes(`fur:${partial.furColor}`)) {
    profile.loadout.furColor = partial.furColor;
  }
  if (partial.hat && profile.unlockedCosmetics.includes(`hat:${partial.hat}`)) {
    profile.loadout.hat = partial.hat;
  }
  if (partial.eyewear && profile.unlockedCosmetics.includes(`eyewear:${partial.eyewear}`)) {
    profile.loadout.eyewear = partial.eyewear;
  }
  if (partial.outfit && profile.unlockedCosmetics.includes(`outfit:${partial.outfit}`)) {
    profile.loadout.outfit = partial.outfit;
  }
  if (partial.trailEffect && profile.unlockedCosmetics.includes(`trail:${partial.trailEffect}`)) {
    profile.loadout.trailEffect = partial.trailEffect;
  }
  if (partial.boostEffect && profile.unlockedCosmetics.includes(`boost:${partial.boostEffect}`)) {
    profile.loadout.boostEffect = partial.boostEffect;
  }
  if (partial.deckDecor && profile.unlockedCosmetics.includes(`decor:${partial.deckDecor}`)) {
    profile.loadout.deckDecor = partial.deckDecor;
  }
  profile.updatedAt = Date.now();
  scheduleSave();
  return { ok: true, profile };
}

export interface RaceCompletionPayload {
  playerId: string;
  trackId: TrackId;
  vehicleId: VehicleId;
  mode: GameMode;
  place: number;
  finishTimeMs: number;
  bestLapMs: number | null;
  tricks: number;
  orbs: number;
  boostsUsed: number;
  totalRacers: number;
}

export function recordRaceCompletion(payload: RaceCompletionPayload): {
  profile: PlayerProfile | null;
  coinsEarned: number;
  xpEarned: number;
  isNewRecord: boolean;
  leveledUp: boolean;
} {
  const profile = getProfile(payload.playerId);
  const clampedPlace = Math.max(1, Math.min(8, Math.floor(payload.place)));
  const clampedTricks = Math.max(0, Math.min(40, Math.floor(payload.tricks || 0)));
  const clampedOrbs = Math.max(0, Math.min(80, Math.floor(payload.orbs || 0)));
  const clampedBoosts = Math.max(0, Math.min(60, Math.floor(payload.boostsUsed || 0)));
  const finishTimeMs = Math.max(15000, Math.min(900000, Math.floor(payload.finishTimeMs)));

  const placementCoins = Math.max(30, 180 - (clampedPlace - 1) * 20);
  const modeMultiplier = payload.mode === 'practice' ? 0.55 : payload.mode === 'tournament' ? 1.25 : 1.0;
  let coinsEarned = Math.round((placementCoins + clampedTricks * 10 + clampedOrbs * 3) * modeMultiplier);
  let xpEarned = Math.round((Math.max(40, 160 - (clampedPlace - 1) * 14) + clampedTricks * 12 + clampedOrbs * 4) * modeMultiplier);

  if (!profile) {
    return { profile: null, coinsEarned, xpEarned, isNewRecord: false, leveledUp: false };
  }

  let isNewRecord = false;
  if (payload.mode !== 'practice') {
    const prevRec = profile.trackRecords[payload.trackId];
    if (!prevRec || finishTimeMs < prevRec) {
      profile.trackRecords[payload.trackId] = finishTimeMs;
      isNewRecord = true;
      coinsEarned += 75;
      xpEarned += 50;
    }
    if (payload.bestLapMs && payload.bestLapMs > 4000) {
      const prevLap = profile.bestLaps[payload.trackId];
      if (!prevLap || payload.bestLapMs < prevLap) {
        profile.bestLaps[payload.trackId] = payload.bestLapMs;
      }
      if (!profile.stats.bestLapOverall || payload.bestLapMs < profile.stats.bestLapOverall) {
        profile.stats.bestLapOverall = payload.bestLapMs;
      }
    }

    // Add real leaderboard entry (keep top 100 per track)
    db.leaderboards.push({
      id: `lb_${crypto.randomBytes(6).toString('hex')}`,
      playerId: profile.id,
      username: profile.username,
      trackId: payload.trackId,
      vehicleId: payload.vehicleId,
      timeMs: finishTimeMs,
      bestLapMs: payload.bestLapMs && payload.bestLapMs > 4000 ? payload.bestLapMs : Math.round(finishTimeMs / 3),
      mode: payload.mode,
      recordedAt: Date.now(),
    });
    const perTrack = db.leaderboards
      .filter((e) => e.trackId === payload.trackId)
      .sort((a, b) => a.timeMs - b.timeMs)
      .slice(0, 100);
    const others = db.leaderboards.filter((e) => e.trackId !== payload.trackId);
    db.leaderboards = [...others, ...perTrack];
  }

  const prevLevel = profile.level;
  profile.coins += coinsEarned;
  profile.xp += xpEarned;
  profile.level = computeLevelFromXp(profile.xp).level;
  profile.stats.racesCompleted += 1;
  if (clampedPlace === 1 && payload.totalRacers > 1 && payload.mode !== 'practice') {
    profile.stats.wins += 1;
  }
  if (clampedPlace <= 3 && payload.totalRacers > 1 && payload.mode !== 'practice') {
    profile.stats.podiums += 1;
  }
  profile.stats.tricksLanded += clampedTricks;
  profile.stats.orbsCollected += clampedOrbs;
  profile.stats.boostsUsed += clampedBoosts;
  profile.stats.totalCoinsEarned += coinsEarned;

  // Update daily challenges
  for (const dc of profile.dailyChallenges) {
    if (dc.claimed) continue;
    if (dc.metric === 'races') dc.progress = Math.min(dc.target, dc.progress + 1);
    if (dc.metric === 'wins' && clampedPlace === 1 && payload.mode !== 'practice') {
      dc.progress = Math.min(dc.target, dc.progress + 1);
    }
    if (dc.metric === 'tricks') dc.progress = Math.min(dc.target, dc.progress + clampedTricks);
    if (dc.metric === 'orbs') dc.progress = Math.min(dc.target, dc.progress + clampedOrbs);
    if (dc.metric === 'boosts') dc.progress = Math.min(dc.target, dc.progress + clampedBoosts);
  }

  profile.updatedAt = Date.now();
  scheduleSave();
  return {
    profile,
    coinsEarned,
    xpEarned,
    isNewRecord,
    leveledUp: profile.level > prevLevel,
  };
}

export function claimAchievement(
  id: string,
  achievementId: string
): { ok: boolean; error?: string; profile?: PlayerProfile } {
  const profile = getProfile(id);
  if (!profile) return { ok: false, error: 'Profile not found' };
  const def = ACHIEVEMENTS.find((a) => a.id === achievementId);
  if (!def) return { ok: false, error: 'Achievement not found' };
  if (profile.claimedAchievements.includes(def.id)) {
    return { ok: true, profile };
  }
  let value = 0;
  if (def.metric === 'races') value = profile.stats.racesCompleted;
  if (def.metric === 'wins') value = profile.stats.wins;
  if (def.metric === 'tricks') value = profile.stats.tricksLanded;
  if (def.metric === 'orbs') value = profile.stats.orbsCollected;
  if (def.metric === 'vehicles') value = profile.unlockedVehicles.length;
  if (def.metric === 'level') value = profile.level;
  if (value < def.target) return { ok: false, error: 'Requirement not met yet' };

  profile.claimedAchievements.push(def.id);
  profile.coins += def.rewardCoins;
  profile.stats.totalCoinsEarned += def.rewardCoins;
  profile.updatedAt = Date.now();
  scheduleSave();
  return { ok: true, profile };
}

export function claimDailyChallenge(
  id: string,
  challengeId: string
): { ok: boolean; error?: string; profile?: PlayerProfile } {
  const profile = getProfile(id);
  if (!profile) return { ok: false, error: 'Profile not found' };
  const dc = profile.dailyChallenges.find((c) => c.id === challengeId);
  if (!dc) return { ok: false, error: 'Challenge not found' };
  if (dc.claimed) return { ok: true, profile };
  if (dc.progress < dc.target) return { ok: false, error: 'Challenge not complete yet' };

  dc.claimed = true;
  profile.coins += dc.rewardCoins;
  profile.xp += dc.rewardXp;
  profile.level = computeLevelFromXp(profile.xp).level;
  profile.stats.totalCoinsEarned += dc.rewardCoins;
  profile.updatedAt = Date.now();
  scheduleSave();
  return { ok: true, profile };
}

export function getLeaderboards(trackId?: TrackId): LeaderboardEntry[] {
  const filtered = trackId
    ? db.leaderboards.filter((e) => e.trackId === trackId)
    : db.leaderboards;
  return [...filtered].sort((a, b) => a.timeMs - b.timeMs).slice(0, 50);
}
