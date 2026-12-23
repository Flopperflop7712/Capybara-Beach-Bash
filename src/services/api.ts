import {
  DEFAULT_LOADOUT,
  generateDailyChallenges,
  todayResetKey,
} from '../../shared/gameData.ts';
import {
  CustomizationLoadout,
  GameMode,
  LeaderboardEntry,
  PlayerProfile,
  PublicRoomSummary,
  TrackId,
  VehicleId,
} from '../../shared/types.ts';
import { apiUrl } from './serverConfig.ts';

const STORAGE_PLAYER_ID = 'cappy_player_id_v1';
const STORAGE_PROFILE_CACHE = 'cappy_profile_cache_v1';

function getStoredPlayerId(): string | undefined {
  try {
    return localStorage.getItem(STORAGE_PLAYER_ID) || undefined;
  } catch {
    return undefined;
  }
}

function saveProfileCache(profile: PlayerProfile) {
  try {
    localStorage.setItem(STORAGE_PLAYER_ID, profile.id);
    localStorage.setItem(STORAGE_PROFILE_CACHE, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

function makeFallbackProfile(): PlayerProfile {
  const existing = (() => {
    try {
      const raw = localStorage.getItem(STORAGE_PROFILE_CACHE);
      return raw ? (JSON.parse(raw) as PlayerProfile) : null;
    } catch {
      return null;
    }
  })();
  if (existing) return existing;
  const dateKey = todayResetKey();
  return {
    id: `local_${Math.random().toString(36).slice(2, 10)}`,
    username: `Capy${Math.floor(100 + Math.random() * 899)}`,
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

export async function initSessionProfile(): Promise<PlayerProfile> {
  const playerId = getStoredPlayerId();
  try {
    const res = await fetch(apiUrl('/api/profile/session'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId }),
    });
    if (!res.ok) throw new Error('session failed');
    const data = (await res.json()) as { profile: PlayerProfile };
    saveProfileCache(data.profile);
    return data.profile;
  } catch {
    return makeFallbackProfile();
  }
}

export async function updateProfileSettings(
  id: string,
  updates: { username?: string; settings?: Partial<PlayerProfile['settings']> }
): Promise<PlayerProfile | null> {
  try {
    const res = await fetch(apiUrl(`/api/profile/${encodeURIComponent(id)}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { profile: PlayerProfile };
    saveProfileCache(data.profile);
    return data.profile;
  } catch {
    return null;
  }
}

export async function purchaseItemApi(
  id: string,
  kind: 'vehicle' | 'cosmetic',
  itemId: string
): Promise<{ profile?: PlayerProfile; error?: string }> {
  try {
    const res = await fetch(apiUrl(`/api/profile/${encodeURIComponent(id)}/purchase`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, itemId }),
    });
    const data = (await res.json()) as { profile?: PlayerProfile; error?: string };
    if (res.ok && data.profile) {
      saveProfileCache(data.profile);
      return { profile: data.profile };
    }
    return { error: data.error || 'Could not complete purchase' };
  } catch {
    return { error: 'Network error' };
  }
}

export async function equipLoadoutApi(
  id: string,
  loadout: Partial<CustomizationLoadout>
): Promise<PlayerProfile | null> {
  try {
    const res = await fetch(apiUrl(`/api/profile/${encodeURIComponent(id)}/equip`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loadout }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { profile: PlayerProfile };
    saveProfileCache(data.profile);
    return data.profile;
  } catch {
    return null;
  }
}

export async function recordRaceResultApi(payload: {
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
}): Promise<{
  profile: PlayerProfile | null;
  coinsEarned: number;
  xpEarned: number;
  isNewRecord: boolean;
  leveledUp: boolean;
}> {
  try {
    const res = await fetch(apiUrl('/api/race/complete'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('race save failed');
    const data = await res.json();
    if (data.profile) saveProfileCache(data.profile);
    return data;
  } catch {
    const coinsEarned = Math.max(30, 180 - (payload.place - 1) * 20);
    const xpEarned = Math.max(40, 160 - (payload.place - 1) * 14);
    return { profile: null, coinsEarned, xpEarned, isNewRecord: false, leveledUp: false };
  }
}

export async function claimAchievementApi(
  id: string,
  achievementId: string
): Promise<PlayerProfile | null> {
  try {
    const res = await fetch(apiUrl(`/api/profile/${encodeURIComponent(id)}/claim-achievement`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ achievementId }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { profile: PlayerProfile };
    saveProfileCache(data.profile);
    return data.profile;
  } catch {
    return null;
  }
}

export async function claimDailyChallengeApi(
  id: string,
  challengeId: string
): Promise<PlayerProfile | null> {
  try {
    const res = await fetch(apiUrl(`/api/profile/${encodeURIComponent(id)}/claim-daily`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { profile: PlayerProfile };
    saveProfileCache(data.profile);
    return data.profile;
  } catch {
    return null;
  }
}

export async function fetchLeaderboards(trackId?: TrackId): Promise<LeaderboardEntry[]> {
  try {
    const q = trackId ? `?trackId=${encodeURIComponent(trackId)}` : '';
    const res = await fetch(apiUrl(`/api/leaderboards${q}`));
    if (!res.ok) return [];
    const data = (await res.json()) as { entries: LeaderboardEntry[] };
    return data.entries || [];
  } catch {
    return [];
  }
}

export async function fetchPublicRooms(): Promise<PublicRoomSummary[]> {
  try {
    const res = await fetch(apiUrl('/api/rooms'));
    if (!res.ok) return [];
    const data = (await res.json()) as { rooms: PublicRoomSummary[] };
    return Array.isArray(data.rooms) ? data.rooms : [];
  } catch {
    return [];
  }
}

export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const min = Math.floor(safe / 60000);
  const sec = Math.floor((safe % 60000) / 1000);
  const hun = Math.floor((safe % 1000) / 10);
  return `${min}:${sec.toString().padStart(2, '0')}.${hun.toString().padStart(2, '0')}`;
}

export function formatOrdinal(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}
