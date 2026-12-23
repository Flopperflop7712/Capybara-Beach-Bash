import { io, Socket } from 'socket.io-client';
import {
  AIDifficulty,
  CustomizationLoadout,
  PublicRoomSummary,
  RacerStatePacket,
  RaceResultEntry,
  RoomSnapshot,
  TrackId,
} from '../../shared/types.ts';
import { SERVER_URL } from './serverConfig.ts';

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
  onConnectError?: (message: string) => void;
  onPublicRooms?: (rooms: PublicRoomSummary[]) => void;
  onRoomUpdate?: (room: RoomSnapshot) => void;
  onRoomError?: (message: string) => void;
  onCountdown?: (room: RoomSnapshot) => void;
  onRaceGo?: (payload: { raceStartedAt: number; snapshot: RoomSnapshot }) => void;
  onRacerState?: (packet: RacerStatePacket) => void;
  onLapUpdate?: (update: ServerLapUpdate) => void;
  onStandings?: (standings: ServerStanding[]) => void;
  onRaceFinished?: (payload: { results: RaceResultEntry[]; snapshot: RoomSnapshot }) => void;
}

interface ActiveSessionRef {
  code: string;
  playerId: string;
  username: string;
  loadout: CustomizationLoadout;
}

class MultiplayerClient {
  private socket: Socket | null = null;
  private cbs: MultiplayerCallbacks = {};
  private activeSession: ActiveSessionRef | null = null;

  public connect(cbs: MultiplayerCallbacks) {
    this.cbs = cbs;
    if (this.socket) {
      if (!this.socket.connected) this.socket.connect();
      return;
    }

    const opts = {
      path: '/socket.io',
      transports: ['websocket', 'polling'] as string[],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
      withCredentials: true,
    };

    // Pass undefined when SERVER_URL is empty so same-origin dev / Cloud Run keeps working cleanly
    this.socket = SERVER_URL ? io(SERVER_URL, opts) : io(opts);

    this.socket.on('connect', () => {
      this.cbs.onConnect?.();
      this.socket?.emit('room:list_public');
      if (this.activeSession?.code) {
        this.socket?.emit('room:join', {
          code: this.activeSession.code,
          playerId: this.activeSession.playerId,
          username: this.activeSession.username,
          loadout: this.activeSession.loadout,
        });
      }
    });

    this.socket.on('disconnect', () => {
      this.cbs.onDisconnect?.();
    });

    this.socket.on('connect_error', (err: Error) => {
      this.cbs.onConnectError?.(err?.message || 'Unable to reach multiplayer server');
    });

    this.socket.on('room:public_list', (rooms: PublicRoomSummary[]) => {
      this.cbs.onPublicRooms?.(Array.isArray(rooms) ? rooms : []);
    });

    this.socket.on('room:joined', (room: RoomSnapshot) => {
      if (this.activeSession) {
        this.activeSession.code = room.code;
      }
      this.cbs.onRoomUpdate?.(room);
    });

    this.socket.on('room:update', (room: RoomSnapshot) => {
      if (this.activeSession) {
        this.activeSession.code = room.code;
      }
      this.cbs.onRoomUpdate?.(room);
    });

    this.socket.on('room:error', (err: { message: string }) => {
      if (err?.message && /not found/i.test(err.message)) {
        this.activeSession = null;
      }
      this.cbs.onRoomError?.(err.message);
    });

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

  public requestPublicRooms() {
    this.socket?.emit('room:list_public');
  }

  public quickMatch(playerId: string, username: string, loadout: CustomizationLoadout, trackId: TrackId) {
    this.activeSession = { code: '', playerId, username, loadout };
    this.socket?.emit('room:quick_match', { playerId, username, loadout, trackId });
  }

  public createRoom(playerId: string, username: string, loadout: CustomizationLoadout, trackId: TrackId, isPublic = false) {
    this.activeSession = { code: '', playerId, username, loadout };
    this.socket?.emit('room:create', { playerId, username, loadout, trackId, isPublic });
  }

  public joinRoom(code: string, playerId: string, username: string, loadout: CustomizationLoadout) {
    const cleanCode = code.trim().toUpperCase();
    this.activeSession = { code: cleanCode, playerId, username, loadout };
    this.socket?.emit('room:join', { code: cleanCode, playerId, username, loadout });
  }

  public leaveRoom() {
    this.activeSession = null;
    this.socket?.emit('room:leave');
  }

  public setReady(ready: boolean) {
    this.socket?.emit('room:ready', { ready });
  }

  public updateLoadout(username: string, loadout: CustomizationLoadout) {
    if (this.activeSession) {
      this.activeSession.username = username;
      this.activeSession.loadout = loadout;
    }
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
