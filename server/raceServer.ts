import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { BOT_NAMES, DEFAULT_LOADOUT, TRACK_MAP, VEHICLE_MAP } from '../shared/gameData.ts';
import {
  buildSampledTrack,
  evaluateLapProgress,
  findClosestOnTrack,
  getStartGridTransform,
} from '../shared/trackMath.ts';
import type {
  AIDifficulty,
  CustomizationLoadout,
  PublicRoomSummary,
  RacerStatePacket,
  RaceResultEntry,
  RoomPhase,
  RoomPlayer,
  RoomSnapshot,
  TrackId,
  VehicleId,
} from '../shared/types.ts';
import { recordRaceCompletion, sanitizeUsername } from './store.ts';

const MAX_PLAYERS = 8;
const COUNTDOWN_MS = 3800;
const DISCONNECT_GRACE_MS = 25000;
const MAX_STATE_PACKET_MIN_INTERVAL_MS = 25;

function normalizeOriginUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getAllowedOrigins(): Set<string> {
  const set = new Set<string>();
  const envList = process.env.ALLOWED_ORIGINS || '';
  for (const part of envList.split(',')) {
    const norm = normalizeOriginUrl(part);
    if (norm) set.add(norm);
  }
  if (process.env.APP_URL) {
    const norm = normalizeOriginUrl(process.env.APP_URL);
    if (norm) set.add(norm);
  }
  return set;
}

export function isOriginAllowed(origin: string | undefined, requestHost?: string): boolean {
  // Same-origin / non-browser requests (health checks, curl, server-to-server)
  if (!origin) return true;
  const norm = normalizeOriginUrl(origin);
  if (!norm) return false;

  try {
    const parsed = new URL(norm);
    // Always allow exact same-host requests (keeps AI Studio / Cloud Run previews working out of the box)
    if (requestHost && parsed.host.toLowerCase() === requestHost.toLowerCase()) {
      return true;
    }
    // Allow local dev origins only outside production
    if (
      process.env.NODE_ENV !== 'production' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return getAllowedOrigins().has(norm);
}

const trackCache = new Map<TrackId, ReturnType<typeof buildSampledTrack>>();
function getCachedTrack(trackId: TrackId) {
  let cached = trackCache.get(trackId);
  if (!cached) {
    cached = buildSampledTrack(TRACK_MAP[trackId]);
    trackCache.set(trackId, cached);
  }
  return cached;
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function isValidPlayerId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(id);
}

interface ServerRoom {
  code: string;
  isPublic: boolean;
  phase: RoomPhase;
  trackId: TrackId;
  laps: number;
  fillBots: boolean;
  botDifficulty: AIDifficulty;
  players: Map<string, RoomPlayer>;
  latestStates: Map<string, RacerStatePacket>;
  countdownEndsAt: number | null;
  raceStartedAt: number | null;
  hostId: string;
  countdownTimer: ReturnType<typeof setTimeout> | null;
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>;
  lapStartTimes: Map<string, number>;
  lastTMap: Map<string, number>;
  lastPacketTs: Map<string, number>;
  createdAt: number;
}

const rooms = new Map<string, ServerRoom>();
const socketToPlayer = new Map<string, { roomCode: string; playerId: string }>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function getNextSlot(room: ServerRoom): number {
  const used = new Set<number>();
  for (const p of room.players.values()) used.add(p.slot);
  for (let s = 0; s < MAX_PLAYERS; s++) {
    if (!used.has(s)) return s;
  }
  return room.players.size;
}

function sanitizeLoadout(raw: Partial<CustomizationLoadout> | undefined): CustomizationLoadout {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LOADOUT };
  const vehicleId: VehicleId = raw.vehicleId && VEHICLE_MAP[raw.vehicleId] ? raw.vehicleId : 'pool_float';
  return {
    vehicleId,
    vehicleColor: typeof raw.vehicleColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.vehicleColor)
      ? raw.vehicleColor
      : VEHICLE_MAP[vehicleId].defaultColor,
    vehiclePattern: raw.vehiclePattern || 'stripes',
    furColor: raw.furColor || 'chestnut',
    hat: raw.hat || 'none',
    eyewear: raw.eyewear || 'none',
    outfit: raw.outfit || 'none',
    trailEffect: raw.trailEffect || 'foam',
    boostEffect: raw.boostEffect || 'cyan_burst',
    deckDecor: raw.deckDecor || 'none',
  };
}

function computeStandings(room: ServerRoom) {
  const list = Array.from(room.players.values());
  list.sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  list.forEach((p, idx) => {
    p.place = idx + 1;
  });
}

function snapshotRoom(room: ServerRoom): RoomSnapshot {
  computeStandings(room);
  return {
    code: room.code,
    isPublic: room.isPublic,
    phase: room.phase,
    trackId: room.trackId,
    laps: room.laps,
    fillBots: room.fillBots,
    botDifficulty: room.botDifficulty,
    players: Array.from(room.players.values()).sort((a, b) => a.slot - b.slot),
    countdownEndsAt: room.countdownEndsAt,
    raceStartedAt: room.raceStartedAt,
    hostId: room.hostId,
    maxPlayers: MAX_PLAYERS,
  };
}

function buildPublicRoomList(): PublicRoomSummary[] {
  const list: PublicRoomSummary[] = [];
  for (const room of rooms.values()) {
    if (!room.isPublic) continue;
    const realPlayers = Array.from(room.players.values()).filter((p) => !p.isBot);
    if (realPlayers.length === 0) continue;
    const host = room.players.get(room.hostId) || realPlayers[0];
    list.push({
      code: room.code,
      trackId: room.trackId,
      laps: room.laps,
      playerCount: room.players.size,
      realPlayerCount: realPlayers.length,
      maxPlayers: MAX_PLAYERS,
      hostName: host?.username || 'Host',
      phase: room.phase,
      fillBots: room.fillBots,
    });
  }
  list.sort((a, b) => {
    const aOpen = a.phase === 'lobby' && a.realPlayerCount < a.maxPlayers ? 0 : 1;
    const bOpen = b.phase === 'lobby' && b.realPlayerCount < b.maxPlayers ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    return b.realPlayerCount - a.realPlayerCount;
  });
  return list;
}

function emitPublicRooms(io: Server) {
  io.emit('room:public_list', buildPublicRoomList());
}

function emitRoomUpdate(io: Server, room: ServerRoom) {
  io.to(room.code).emit('room:update', snapshotRoom(room));
  if (room.isPublic) {
    emitPublicRooms(io);
  }
}

function addBotPlayers(room: ServerRoom) {
  // Remove old bots first
  for (const [id, p] of room.players) {
    if (p.isBot) {
      room.players.delete(id);
      room.latestStates.delete(id);
    }
  }
  if (!room.fillBots) return;
  const botVehicles: VehicleId[] = [
    'rubber_duck',
    'jet_ski',
    'flamingo',
    'shark',
    'pirate_ship',
    'pool_float',
    'golden_swan',
  ];
  const botColors = ['#ffd43b', '#00bcd4', '#ff70a6', '#3b82f6', '#fb923c', '#2ec4b6', '#ff6b6b'];
  const botHats = ['beach_hat', 'pirate_hat', 'crown', 'none'] as const;
  const botFur = ['chestnut', 'caramel', 'cocoa', 'sandy', 'snowy'] as const;

  let botIdx = 0;
  while (room.players.size < Math.min(MAX_PLAYERS, 6)) {
    const slot = getNextSlot(room);
    const id = `bot_${room.code}_${botIdx}`;
    const vId = botVehicles[botIdx % botVehicles.length];
    room.players.set(id, {
      id,
      socketId: null,
      username: `${BOT_NAMES[botIdx % BOT_NAMES.length]} [BOT]`,
      loadout: {
        ...DEFAULT_LOADOUT,
        vehicleId: vId,
        vehicleColor: botColors[botIdx % botColors.length],
        hat: botHats[botIdx % botHats.length],
        furColor: botFur[botIdx % botFur.length],
        eyewear: botIdx % 2 === 0 ? 'sunglasses' : 'none',
      },
      ready: true,
      isHost: false,
      isBot: true,
      botDifficulty: room.botDifficulty,
      connected: true,
      slot,
      place: slot + 1,
      lap: 1,
      checkpoint: 0,
      progress: 0,
      finished: false,
      finishTimeMs: null,
      bestLapMs: null,
      tricks: 0,
      orbs: 0,
    });
    botIdx++;
  }
}

function finalizeRaceIfComplete(io: Server, room: ServerRoom) {
  const realPlayers = Array.from(room.players.values()).filter((p) => !p.isBot && p.connected);
  const allRealFinished = realPlayers.length > 0 && realPlayers.every((p) => p.finished);
  if (!allRealFinished && room.phase !== 'finished') return;
  if (room.phase === 'finished') return;

  room.phase = 'finished';
  computeStandings(room);

  const results: RaceResultEntry[] = [];
  const sorted = Array.from(room.players.values()).sort((a, b) => a.place - b.place);
  for (const p of sorted) {
    const finishMs =
      p.finishTimeMs ??
      Math.max(45000, Date.now() - (room.raceStartedAt ?? Date.now()) + (p.place - 1) * 1800);
    let coinsEarned = 0;
    let xpEarned = 0;
    if (!p.isBot) {
      const reward = recordRaceCompletion({
        playerId: p.id,
        trackId: room.trackId,
        vehicleId: p.loadout.vehicleId,
        mode: room.isPublic ? 'quick_race' : 'private_room',
        place: p.place,
        finishTimeMs: finishMs,
        bestLapMs: p.bestLapMs,
        tricks: p.tricks,
        orbs: p.orbs,
        boostsUsed: 3,
        totalRacers: sorted.length,
      });
      coinsEarned = reward.coinsEarned;
      xpEarned = reward.xpEarned;
    }
    results.push({
      playerId: p.id,
      username: p.username,
      vehicleId: p.loadout.vehicleId,
      isBot: p.isBot,
      place: p.place,
      finishTimeMs: finishMs,
      bestLapMs: p.bestLapMs,
      tricks: p.tricks,
      orbs: p.orbs,
      coinsEarned,
      xpEarned,
    });
  }

  io.to(room.code).emit('race:finished', { results, snapshot: snapshotRoom(room) });
  if (room.isPublic) {
    emitPublicRooms(io);
  }
}

function startRace(io: Server, room: ServerRoom) {
  if (room.phase === 'countdown' || room.phase === 'racing') return;
  addBotPlayers(room);
  room.phase = 'countdown';
  room.countdownEndsAt = Date.now() + COUNTDOWN_MS;
  room.raceStartedAt = room.countdownEndsAt;
  room.latestStates.clear();
  room.lapStartTimes.clear();
  room.lastTMap.clear();
  const track = getCachedTrack(room.trackId);

  for (const p of room.players.values()) {
    const grid = getStartGridTransform(track, p.slot);
    const startT = findClosestOnTrack(track, grid.x, grid.z).t;
    p.lap = 1;
    p.checkpoint = 0;
    p.progress = startT - 1;
    p.finished = false;
    p.finishTimeMs = null;
    p.bestLapMs = null;
    p.tricks = 0;
    p.orbs = 0;
    room.lapStartTimes.set(p.id, room.raceStartedAt);
    room.lastTMap.set(p.id, startT);
  }

  io.to(room.code).emit('race:countdown', snapshotRoom(room));
  if (room.isPublic) {
    emitPublicRooms(io);
  }

  if (room.countdownTimer) clearTimeout(room.countdownTimer);
  room.countdownTimer = setTimeout(() => {
    room.phase = 'racing';
    room.raceStartedAt = Date.now();
    for (const p of room.players.values()) {
      room.lapStartTimes.set(p.id, room.raceStartedAt);
    }
    io.to(room.code).emit('race:go', {
      raceStartedAt: room.raceStartedAt,
      snapshot: snapshotRoom(room),
    });
    if (room.isPublic) {
      emitPublicRooms(io);
    }
  }, COUNTDOWN_MS);
}

function leaveCurrentRoom(io: Server, socket: Socket, permanent: boolean) {
  const link = socketToPlayer.get(socket.id);
  if (!link) return;
  socketToPlayer.delete(socket.id);
  socket.leave(link.roomCode);

  const room = rooms.get(link.roomCode);
  if (!room) return;
  const player = room.players.get(link.playerId);
  if (!player) return;

  if (permanent) {
    room.players.delete(player.id);
    room.latestStates.delete(player.id);
    room.lastPacketTs.delete(player.id);
    const existingTimer = room.disconnectTimers.get(player.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      room.disconnectTimers.delete(player.id);
    }
    // Check if any real players remain
    const remainingReal = Array.from(room.players.values()).filter((p) => !p.isBot);
    if (remainingReal.length === 0) {
      if (room.countdownTimer) clearTimeout(room.countdownTimer);
      const wasPublic = room.isPublic;
      rooms.delete(room.code);
      if (wasPublic) emitPublicRooms(io);
      return;
    }
    if (room.hostId === player.id) {
      const nextHost = remainingReal[0];
      nextHost.isHost = true;
      room.hostId = nextHost.id;
    }
    emitRoomUpdate(io, room);
  } else {
    player.connected = false;
    player.socketId = null;
    emitRoomUpdate(io, room);
    const timer = setTimeout(() => {
      const currentRoom = rooms.get(link.roomCode);
      if (!currentRoom) return;
      const p = currentRoom.players.get(link.playerId);
      if (p && !p.connected) {
        currentRoom.players.delete(p.id);
        currentRoom.latestStates.delete(p.id);
        currentRoom.lastPacketTs.delete(p.id);
        const remainingReal = Array.from(currentRoom.players.values()).filter((x) => !x.isBot);
        if (remainingReal.length === 0) {
          if (currentRoom.countdownTimer) clearTimeout(currentRoom.countdownTimer);
          const wasPublic = currentRoom.isPublic;
          rooms.delete(currentRoom.code);
          if (wasPublic) emitPublicRooms(io);
          return;
        }
        if (currentRoom.hostId === p.id) {
          remainingReal[0].isHost = true;
          currentRoom.hostId = remainingReal[0].id;
        }
        emitRoomUpdate(io, currentRoom);
      }
    }, DISCONNECT_GRACE_MS);
    room.disconnectTimers.set(player.id, timer);
  }
}

export function attachRaceServer(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    cors: (req, callback) => {
      const origin = req.headers.origin;
      const allowed = isOriginAllowed(origin, req.headers.host);
      callback(null, {
        origin: allowed ? origin || true : false,
        methods: ['GET', 'POST'],
        credentials: true,
      });
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      const allowed = isOriginAllowed(origin, req.headers.host);
      callback(null, allowed);
    },
    transports: ['websocket', 'polling'],
    pingInterval: 25000,
    pingTimeout: 20000,
    maxHttpBufferSize: 1e5,
  });

  function joinRoomInternal(
    socket: Socket,
    room: ServerRoom,
    payload: { playerId: string; username: string; loadout?: CustomizationLoadout }
  ) {
    // Reconnect support if playerId is already in room
    const existing = room.players.get(payload.playerId);
    if (existing) {
      const timer = room.disconnectTimers.get(payload.playerId);
      if (timer) {
        clearTimeout(timer);
        room.disconnectTimers.delete(payload.playerId);
      }
      existing.socketId = socket.id;
      existing.connected = true;
      existing.username = sanitizeUsername(payload.username || existing.username);
      if (payload.loadout) existing.loadout = sanitizeLoadout(payload.loadout);
      socket.join(room.code);
      socketToPlayer.set(socket.id, { roomCode: room.code, playerId: existing.id });
      emitRoomUpdate(io, room);
      socket.emit('room:joined', snapshotRoom(room));
      return;
    }

    // If room is full of real players, reject
    const realCount = Array.from(room.players.values()).filter((p) => !p.isBot).length;
    if (realCount >= MAX_PLAYERS) {
      socket.emit('room:error', { message: 'Room is full (8/8 players).' });
      return;
    }

    // Replace a bot slot if needed
    if (room.players.size >= MAX_PLAYERS) {
      const bot = Array.from(room.players.values()).find((p) => p.isBot);
      if (bot) room.players.delete(bot.id);
    }

    const slot = getNextSlot(room);
    const isHost = realCount === 0;
    const player: RoomPlayer = {
      id: payload.playerId,
      socketId: socket.id,
      username: sanitizeUsername(payload.username),
      loadout: sanitizeLoadout(payload.loadout),
      ready: isHost,
      isHost,
      isBot: false,
      connected: true,
      slot,
      place: slot + 1,
      lap: 1,
      checkpoint: 0,
      progress: 0,
      finished: false,
      finishTimeMs: null,
      bestLapMs: null,
      tricks: 0,
      orbs: 0,
    };
    if (isHost) room.hostId = player.id;
    room.players.set(player.id, player);
    socket.join(room.code);
    socketToPlayer.set(socket.id, { roomCode: room.code, playerId: player.id });
    socket.emit('room:joined', snapshotRoom(room));
    emitRoomUpdate(io, room);
  }

  function createRoom(isPublic: boolean, trackId: TrackId, hostId: string): ServerRoom {
    const code = generateRoomCode();
    const room: ServerRoom = {
      code,
      isPublic,
      phase: 'lobby',
      trackId: TRACK_MAP[trackId] ? trackId : 'sunset_shore',
      laps: 3,
      fillBots: true,
      botDifficulty: 'normal',
      players: new Map(),
      latestStates: new Map(),
      countdownEndsAt: null,
      raceStartedAt: null,
      hostId,
      countdownTimer: null,
      disconnectTimers: new Map(),
      lapStartTimes: new Map(),
      lastTMap: new Map(),
      lastPacketTs: new Map(),
      createdAt: Date.now(),
    };
    rooms.set(code, room);
    return room;
  }

  io.on('connection', (socket: Socket) => {
    socket.on('room:list_public', () => {
      socket.emit('room:public_list', buildPublicRoomList());
    });

    socket.on('room:quick_match', (payload: { playerId: string; username: string; loadout?: CustomizationLoadout; trackId?: TrackId }) => {
      if (!isValidPlayerId(payload?.playerId)) return;
      leaveCurrentRoom(io, socket, true);

      // Find open public lobby
      let target: ServerRoom | null = null;
      for (const room of rooms.values()) {
        if (room.isPublic && room.phase === 'lobby') {
          const realCount = Array.from(room.players.values()).filter((p) => !p.isBot).length;
          if (realCount < MAX_PLAYERS) {
            target = room;
            break;
          }
        }
      }
      if (!target) {
        target = createRoom(true, payload.trackId || 'sunset_shore', payload.playerId);
      }
      joinRoomInternal(socket, target, payload);
    });

    socket.on('room:create', (payload: { playerId: string; username: string; loadout?: CustomizationLoadout; trackId?: TrackId; isPublic?: boolean }) => {
      if (!isValidPlayerId(payload?.playerId)) return;
      leaveCurrentRoom(io, socket, true);
      const room = createRoom(Boolean(payload.isPublic), payload.trackId || 'sunset_shore', payload.playerId);
      joinRoomInternal(socket, room, payload);
    });

    socket.on('room:join', (payload: { code: string; playerId: string; username: string; loadout?: CustomizationLoadout }) => {
      if (!isValidPlayerId(payload?.playerId) || !payload?.code) return;
      const normalized = String(payload.code).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      const room = rooms.get(normalized);
      if (!room) {
        socket.emit('room:error', { message: `Room "${normalized}" not found.` });
        return;
      }
      if ((room.phase === 'racing' || room.phase === 'countdown') && !room.players.has(payload.playerId)) {
        socket.emit('room:error', { message: 'Race already in progress.' });
        return;
      }
      leaveCurrentRoom(io, socket, true);
      joinRoomInternal(socket, room, payload);
    });

    socket.on('room:leave', () => {
      leaveCurrentRoom(io, socket, true);
    });

    socket.on('room:ready', (payload: { ready: boolean }) => {
      const link = socketToPlayer.get(socket.id);
      if (!link) return;
      const room = rooms.get(link.roomCode);
      const player = room?.players.get(link.playerId);
      if (!room || !player) return;
      player.ready = Boolean(payload?.ready);
      emitRoomUpdate(io, room);
    });

    socket.on('room:update_loadout', (payload: { username?: string; loadout?: CustomizationLoadout }) => {
      const link = socketToPlayer.get(socket.id);
      if (!link) return;
      const room = rooms.get(link.roomCode);
      const player = room?.players.get(link.playerId);
      if (!room || !player) return;
      if (payload.username) player.username = sanitizeUsername(payload.username);
      if (payload.loadout) player.loadout = sanitizeLoadout(payload.loadout);
      emitRoomUpdate(io, room);
    });

    socket.on('room:config', (payload: { trackId?: TrackId; laps?: number; fillBots?: boolean; botDifficulty?: AIDifficulty }) => {
      const link = socketToPlayer.get(socket.id);
      if (!link) return;
      const room = rooms.get(link.roomCode);
      if (!room || room.hostId !== link.playerId || room.phase !== 'lobby') return;
      if (payload.trackId && TRACK_MAP[payload.trackId]) room.trackId = payload.trackId;
      if (typeof payload.laps === 'number') room.laps = Math.max(1, Math.min(5, Math.floor(payload.laps)));
      if (typeof payload.fillBots === 'boolean') room.fillBots = payload.fillBots;
      if (payload.botDifficulty === 'easy' || payload.botDifficulty === 'normal' || payload.botDifficulty === 'hard') {
        room.botDifficulty = payload.botDifficulty;
      }
      emitRoomUpdate(io, room);
    });

    socket.on('room:start', () => {
      const link = socketToPlayer.get(socket.id);
      if (!link) return;
      const room = rooms.get(link.roomCode);
      if (!room || room.hostId !== link.playerId) return;
      startRace(io, room);
    });

    socket.on('room:return_lobby', () => {
      const link = socketToPlayer.get(socket.id);
      if (!link) return;
      const room = rooms.get(link.roomCode);
      if (!room || room.hostId !== link.playerId) return;
      if (room.countdownTimer) clearTimeout(room.countdownTimer);
      room.phase = 'lobby';
      room.countdownEndsAt = null;
      room.raceStartedAt = null;
      room.latestStates.clear();
      room.lapStartTimes.clear();
      room.lastTMap.clear();
      room.lastPacketTs.clear();
      // Remove bots when returning to lobby so slots show real players cleanly
      for (const [id, p] of room.players) {
        if (p.isBot) room.players.delete(id);
        else {
          p.finished = false;
          p.finishTimeMs = null;
          p.bestLapMs = null;
          p.tricks = 0;
          p.orbs = 0;
          p.lap = 1;
          p.checkpoint = 0;
          p.progress = 0;
        }
      }
      emitRoomUpdate(io, room);
    });

    // Real-time vehicle state relay + server-authoritative checkpoint/lap validation
    socket.on('racer:state', (packet: RacerStatePacket) => {
      const link = socketToPlayer.get(socket.id);
      if (!link || !packet || typeof packet !== 'object') return;
      const room = rooms.get(link.roomCode);
      if (!room || (room.phase !== 'racing' && room.phase !== 'countdown')) return;

      const rawId = typeof packet.id === 'string' ? packet.id : '';
      const isBotHostUpdate = rawId.startsWith(`bot_${room.code}_`) && room.hostId === link.playerId;
      const actorId = isBotHostUpdate ? rawId : link.playerId;
      const player = room.players.get(actorId);
      if (!player) return;

      if (!Number.isFinite(packet.x) || !Number.isFinite(packet.z)) return;
      const now = Date.now();
      const prevTs = room.lastPacketTs.get(actorId) ?? 0;
      if (now - prevTs < MAX_STATE_PACKET_MIN_INTERVAL_MS) return;
      room.lastPacketTs.set(actorId, now);

      const safeX = clampFinite(packet.x, -2000, 2000, 0);
      const safeY = clampFinite(packet.y, -200, 400, 0);
      const safeZ = clampFinite(packet.z, -2000, 2000, 0);
      const safeVx = clampFinite(packet.vx, -200, 200, 0);
      const safeVy = clampFinite(packet.vy, -200, 200, 0);
      const safeVz = clampFinite(packet.vz, -200, 200, 0);
      const safeTricks = Math.floor(clampFinite(packet.tricks, 0, 40, player.tricks));
      const safeOrbs = Math.floor(clampFinite(packet.orbs, 0, 80, player.orbs));

      // Authoritative checkpoint validation against shared spline track math
      const track = getCachedTrack(room.trackId);
      const closest = findClosestOnTrack(track, safeX, safeZ);
      const raceElapsedMs = Math.max(0, now - (room.raceStartedAt ?? now));
      const fallbackStartT = room.lastTMap.get(player.id) ?? closest.t;

      if (room.phase === 'countdown') {
        room.lastTMap.set(player.id, closest.t);
      } else if (room.phase === 'racing' && !player.finished) {
        const lastCrossAbs = room.lapStartTimes.get(player.id) ?? room.raceStartedAt ?? now;
        const lapState = {
          lap: player.lap,
          checkpoint: player.checkpoint,
          lastT: fallbackStartT,
          lastLapCrossMs: Math.max(0, lastCrossAbs - (room.raceStartedAt ?? now)),
          bestLapMs: player.bestLapMs,
          progress: player.progress,
          finished: player.finished,
          finishTimeMs: player.finishTimeMs,
        };

        const event = evaluateLapProgress(
          lapState,
          closest.t,
          track.numCheckpoints,
          raceElapsedMs,
          room.laps,
          8000,
          false
        );

        player.lap = lapState.lap;
        player.checkpoint = lapState.checkpoint;
        player.bestLapMs = lapState.bestLapMs;
        player.progress = lapState.progress;
        player.finished = lapState.finished;
        player.finishTimeMs = lapState.finishTimeMs;
        room.lastTMap.set(player.id, lapState.lastT);

        if (event === 'lap' || event === 'finished') {
          room.lapStartTimes.set(player.id, now);
          computeStandings(room);
          io.to(room.code).emit('race:lap_update', {
            id: player.id,
            lap: player.lap,
            checkpoint: player.checkpoint,
            progress: player.progress,
            place: player.place,
            finished: player.finished,
            finishTimeMs: player.finishTimeMs,
            bestLapMs: player.bestLapMs,
          });
        }

        if (event === 'finished') {
          io.to(room.code).emit('race:player_finished', {
            playerId: player.id,
            username: player.username,
            finishTimeMs: player.finishTimeMs,
          });
          finalizeRaceIfComplete(io, room);
        }

        player.tricks = Math.max(player.tricks, safeTricks);
        player.orbs = Math.max(player.orbs, safeOrbs);
      }

      const safePacket: RacerStatePacket = {
        id: actorId,
        x: safeX,
        y: safeY,
        z: safeZ,
        vx: safeVx,
        vy: safeVy,
        vz: safeVz,
        yaw: clampFinite(packet.yaw, -Math.PI * 4, Math.PI * 4, 0),
        pitch: clampFinite(packet.pitch, -Math.PI, Math.PI, 0),
        roll: clampFinite(packet.roll, -Math.PI, Math.PI, 0),
        speed: clampFinite(packet.speed, -50, 200, 0),
        boost: clampFinite(packet.boost, 0, 200, 0),
        isBoosting: Boolean(packet.isBoosting),
        isDrifting: Boolean(packet.isDrifting),
        isAirborne: Boolean(packet.isAirborne),
        steerAngle: clampFinite(packet.steerAngle, -2, 2, 0),
        lap: player.lap,
        checkpoint: player.checkpoint,
        progress: player.progress,
        finished: player.finished,
        finishTimeMs: player.finishTimeMs,
        tricks: player.tricks,
        orbs: player.orbs,
        seq: Math.floor(clampFinite(packet.seq, 0, 1e9, 0)),
        ts: now,
      };
      room.latestStates.set(actorId, safePacket);
      socket.to(room.code).emit('racer:state', safePacket);
    });

    socket.on('disconnect', () => {
      leaveCurrentRoom(io, socket, false);
    });
  });

  // Periodically broadcast authoritative standings during active races
  const standingsTimer = setInterval(() => {
    for (const room of rooms.values()) {
      if (room.phase === 'racing') {
        computeStandings(room);
        io.to(room.code).emit(
          'race:standings',
          Array.from(room.players.values()).map((p) => ({
            id: p.id,
            place: p.place,
            lap: p.lap,
            progress: p.progress,
            finished: p.finished,
            finishTimeMs: p.finishTimeMs,
          }))
        );
      }
    }
  }, 500);

  return {
    getStats: () => ({
      activeRooms: rooms.size,
      publicRooms: buildPublicRoomList().length,
      connectedSockets: io.engine.clientsCount,
    }),
    getPublicRooms: () => buildPublicRoomList(),
    close: () => {
      clearInterval(standingsTimer);
      io.close();
    },
    io,
  };
}
