export type VehicleId =
  | 'pool_float'
  | 'rubber_duck'
  | 'jet_ski'
  | 'flamingo'
  | 'shark'
  | 'pirate_ship'
  | 'golden_swan'
  | 'rocket_float';

export type TrackId =
  | 'sunset_shore'
  | 'pirate_cove'
  | 'volcano_bay'
  | 'frozen_lagoon';

export type GameMode =
  | 'quick_race'
  | 'private_room'
  | 'time_trial'
  | 'tournament'
  | 'practice';

export type AIDifficulty = 'easy' | 'normal' | 'hard';

export type FurColorId = 'chestnut' | 'caramel' | 'cocoa' | 'sandy' | 'snowy' | 'golden';
export type HatId = 'none' | 'pirate_hat' | 'crown' | 'beach_hat';
export type EyewearId = 'none' | 'sunglasses' | 'aviators' | 'pixel_shades';
export type OutfitId = 'none' | 'hawaiian_shirt' | 'captain_vest' | 'float_bandana';
export type VehiclePatternId = 'solid' | 'stripes' | 'polka' | 'tropical' | 'racing';
export type TrailEffectId = 'foam' | 'sparkles' | 'rainbow' | 'lava' | 'frost';
export type BoostEffectId = 'cyan_burst' | 'sunflare' | 'gold_jets' | 'fire_plume' | 'ice_nova';
export type DeckDecorId = 'none' | 'mini_duck' | 'umbrella' | 'flag' | 'tiki_torch';

export interface VehicleStats {
  topSpeed: number; // 1 - 10 display rating
  acceleration: number; // 1 - 10
  handling: number; // 1 - 10
  boostCapacity: number; // 1 - 10
}

export interface VehicleDef {
  id: VehicleId;
  name: string;
  tagline: string;
  cost: number;
  unlockLevel: number;
  defaultColor: string;
  accentColor: string;
  stats: VehicleStats;
  physics: {
    maxSpeed: number; // units / s
    accel: number; // units / s^2
    turnRate: number; // rad / s
    boostMax: number; // capacity
    boostMultiplier: number;
    drag: number;
    weight: number;
    jumpImpulse: number;
  };
}

export type CosmeticCategory =
  | 'fur'
  | 'hat'
  | 'eyewear'
  | 'outfit'
  | 'pattern'
  | 'trail'
  | 'boost'
  | 'decor';

export interface CosmeticItem {
  id: string;
  category: CosmeticCategory;
  name: string;
  cost: number;
  unlockLevel: number;
  swatch?: string;
}

export interface CustomizationLoadout {
  vehicleId: VehicleId;
  vehicleColor: string;
  vehiclePattern: VehiclePatternId;
  furColor: FurColorId;
  hat: HatId;
  eyewear: EyewearId;
  outfit: OutfitId;
  trailEffect: TrailEffectId;
  boostEffect: BoostEffectId;
  deckDecor: DeckDecorId;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ObstacleKind =
  | 'beach_ball'
  | 'log'
  | 'barrel'
  | 'giant_duck'
  | 'buoy'
  | 'moving_platform';

export interface TrackRamp {
  t: number; // spline param 0..1
  lateral: number; // offset from center (-1..1 * halfWidth)
  width: number;
  length: number;
  height: number;
}

export interface TrackCurrent {
  tStart: number;
  tEnd: number;
  lateral: number;
  width: number;
  force: number; // forward/lateral boost push
  sideForce: number;
}

export interface TrackShortcut {
  id: string;
  tEntry: number;
  tExit: number;
  entryOffset: number;
  controlPoints: Vec3[];
  width: number;
  riskLabel: string;
}

export interface TrackObstacle {
  id: string;
  kind: ObstacleKind;
  t: number;
  lateral: number; // normalized offset (-0.8..0.8)
  radius: number;
  moveAmp?: number;
  moveSpeed?: number;
  phase?: number;
}

export interface TrackDef {
  id: TrackId;
  name: string;
  subtitle: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  laps: number;
  trackWidth: number;
  surfaceFriction: number; // lower = more slippery (Frozen Lagoon)
  waterColor: string;
  deepWaterColor: string;
  sandColor: string;
  skyTopColor: string;
  skyHorizonColor: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  sunColor: string;
  sunIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  accentColor: string;
  controlPoints: Vec3[];
  ramps: TrackRamp[];
  currents: TrackCurrent[];
  shortcuts: TrackShortcut[];
  obstacles: TrackObstacle[];
  orbPositions: Array<{ t: number; lateral: number }>;
  waveHeight: number;
  giantWaveInterval: number;
  giantWaveHeight: number;
  hasWaterfalls: boolean;
  hasIce: boolean;
  hasVolcano: boolean;
  hasPirateDecor: boolean;
}

export interface DailyChallenge {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  rewardCoins: number;
  rewardXp: number;
  claimed: boolean;
  metric: 'races' | 'wins' | 'tricks' | 'orbs' | 'boosts';
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
  target: number;
  metric: 'races' | 'wins' | 'tricks' | 'orbs' | 'vehicles' | 'level';
}

export interface PlayerStats {
  racesCompleted: number;
  wins: number;
  podiums: number;
  tricksLanded: number;
  orbsCollected: number;
  boostsUsed: number;
  totalCoinsEarned: number;
  bestLapOverall: number | null;
}

export interface PlayerProfile {
  id: string;
  username: string;
  isGuest: boolean;
  coins: number;
  xp: number;
  level: number;
  unlockedVehicles: VehicleId[];
  unlockedCosmetics: string[]; // format: `${category}:${id}`
  loadout: CustomizationLoadout;
  trackRecords: Partial<Record<TrackId, number>>;
  bestLaps: Partial<Record<TrackId, number>>;
  claimedAchievements: string[];
  dailyChallenges: DailyChallenge[];
  dailyResetKey: string;
  stats: PlayerStats;
  settings: {
    musicVolume: number;
    sfxVolume: number;
    muted: boolean;
    graphicsQuality: 'low' | 'medium' | 'high';
    controlScheme: 'auto' | 'desktop' | 'mobile';
    cameraShake: boolean;
  };
  updatedAt: number;
}

export interface LeaderboardEntry {
  id: string;
  playerId: string;
  username: string;
  trackId: TrackId;
  vehicleId: VehicleId;
  timeMs: number;
  bestLapMs: number;
  mode: GameMode;
  recordedAt: number;
}

export interface RacerStatePacket {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  boost: number;
  isBoosting: boolean;
  isDrifting: boolean;
  isAirborne: boolean;
  steerAngle: number;
  lap: number;
  checkpoint: number;
  progress: number; // total progress = (lap - 1) + trackT
  finished: boolean;
  finishTimeMs: number | null;
  tricks: number;
  orbs: number;
  seq: number;
  ts: number;
}

export interface RoomPlayer {
  id: string;
  socketId: string | null;
  username: string;
  loadout: CustomizationLoadout;
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
  botDifficulty?: AIDifficulty;
  connected: boolean;
  slot: number;
  place: number;
  lap: number;
  checkpoint: number;
  progress: number;
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
  tricks: number;
  orbs: number;
}

export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface RoomSnapshot {
  code: string;
  isPublic: boolean;
  phase: RoomPhase;
  trackId: TrackId;
  laps: number;
  fillBots: boolean;
  botDifficulty: AIDifficulty;
  players: RoomPlayer[];
  countdownEndsAt: number | null;
  raceStartedAt: number | null;
  hostId: string;
  maxPlayers: number;
}

export interface PublicRoomSummary {
  code: string;
  trackId: TrackId;
  laps: number;
  playerCount: number;
  realPlayerCount: number;
  maxPlayers: number;
  hostName: string;
  phase: RoomPhase;
  fillBots: boolean;
}

export interface RaceResultEntry {
  playerId: string;
  username: string;
  vehicleId: VehicleId;
  isBot: boolean;
  place: number;
  finishTimeMs: number;
  bestLapMs: number | null;
  tricks: number;
  orbs: number;
  coinsEarned: number;
  xpEarned: number;
  tournamentPoints?: number;
}
