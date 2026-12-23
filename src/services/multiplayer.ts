import { io, Socket } from 'socket.io-client';
import {
  AIDifficulty,
  CustomizationLoadout,
  RacerStatePacket,
  RaceResultEntry,
  RoomSnapshot,
  TrackId,
} from '../../shared/types.ts';

export interface ServerLapUpdate {
  id: string;
  lap: number;
  checkpoint: number;
  progress: number;
  place: number;
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
}

export interface ServerStanding {
  id: string;
  place: number;
  lap: number;
  progress: number;
  finished: boolean;
  finishTimeMs: number | null;
}

export interface MultiplayerCallbacks {
  onConnect?: () => void;
  onDisconnect?: () => void;
  onRoomUpdate?: (room: RoomSnapshot) => void;
  onRoomError?: (message: string) => void;
  onCountdown?: (room: RoomSnapshot) => void;
  onRaceGo?: (payload: { raceStartedAt: number; snapshot: RoomSnapshot }) => void;
  onRacerState?: (packet: RacerStatePacket) => void;
  onLapUpdate?: (update: ServerLapUpdate) => void;
  onStandings?: (standings: ServerStanding[]) => void;
  onRaceFinished?: (payload: { results: RaceResultEntry[]; snapshot: RoomSnapshot }) => void;
}

class MultiplayerClient {
  private socket: Socket | null = null;
  private cbs: MultiplayerCallbacks = {};

  public connect(cbs: MultiplayerCallbacks) {
    this.cbs = cbs;
    if (this.socket) {
      if (!this.socket.connected) this.socket.connect();
      return;
    }

    this.socket = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 1000,
    });

    this.socket.on('connect', () => this.cbs.onConnect?.());
    this.socket.on('disconnect', () => this.cbs.onDisconnect?.());
    this.socket.on('room:joined', (room: RoomSnapshot) => this.cbs.onRoomUpdate?.(room));
    this.socket.on('room:update', (room: RoomSnapshot) => this.cbs.onRoomUpdate?.(room));
    this.socket.on('room:error', (err: { message: string }) => this.cbs.onRoomError?.(err.message));
    this.socket.on('race:countdown', (room: RoomSnapshot) => this.cbs.onCountdown?.(room));
    this.socket.on('race:go', (payload: { raceStartedAt: number; snapshot: RoomSnapshot }) => this.cbs.onRaceGo?.(payload));
    this.socket.on('racer:state', (packet: RacerStatePacket) => this.cbs.onRacerState?.(packet));
    this.socket.on('race:lap_update', (update: ServerLapUpdate) => this.cbs.onLapUpdate?.(update));
    this.socket.on('race:standings', (standings: ServerStanding[]) => this.cbs.onStandings?.(standings));
    this.socket.on('race:finished', (payload: { results: RaceResultEntry[]; snapshot: RoomSnapshot }) => this.cbs.onRaceFinished?.(payload));
  }

  public isConnected(): boolean {
    return Boolean(this.socket?.connected);
  }

  public quickMatch(playerId: string, username: string, loadout: CustomizationLoadout, trackId: TrackId) {
    this.socket?.emit('room:quick_match', { playerId, username, loadout, trackId });
  }

  public createRoom(playerId: string, username: string, loadout: CustomizationLoadout, trackId: TrackId, isPublic = false) {
    this.socket?.emit('room:create', { playerId, username, loadout, trackId, isPublic });
  }

  public joinRoom(code: string, playerId: string, username: string, loadout: CustomizationLoadout) {
    this.socket?.emit('room:join', { code, playerId, username, loadout });
  }

  public leaveRoom() {
    this.socket?.emit('room:leave');
  }

  public setReady(ready: boolean) {
    this.socket?.emit('room:ready', { ready });
  }

  public updateLoadout(username: string, loadout: CustomizationLoadout) {
    this.socket?.emit('room:update_loadout', { username, loadout });
  }

  public configRoom(cfg: { trackId?: TrackId; laps?: number; fillBots?: boolean; botDifficulty?: AIDifficulty }) {
    this.socket?.emit('room:config', cfg);
  }

  public startRace() {
    this.socket?.emit('room:start');
  }

  public returnToLobby() {
    this.socket?.emit('room:return_lobby');
  }

  public emitRacerState(packet: RacerStatePacket) {
    this.socket?.emit('racer:state', packet);
  }
}

export const mpClient = new MultiplayerClient();
