import React, { useState } from 'react';
import { ArrowLeft, Check, Copy, Play, Users } from 'lucide-react';
import { TRACKS, VEHICLE_MAP } from '../../shared/gameData.ts';
import {
  AIDifficulty,
  PlayerProfile,
  RoomSnapshot,
  TrackId,
} from '../../shared/types.ts';
import { cappyAudio } from '../game/audio.ts';

interface MultiplayerLobbyProps {
  profile: PlayerProfile;
  connected: boolean;
  room: RoomSnapshot | null;
  error: string;
  onBack: () => void;
  onQuickMatch: (trackId: TrackId) => void;
  onCreatePrivate: (trackId: TrackId) => void;
  onJoinCode: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleReady: (ready: boolean) => void;
  onConfigRoom: (cfg: { trackId?: TrackId; laps?: number; fillBots?: boolean; botDifficulty?: AIDifficulty }) => void;
  onStartRace: () => void;
}

export const MultiplayerLobby: React.FC<MultiplayerLobbyProps> = ({
  profile,
  connected,
  room,
  error,
  onBack,
  onQuickMatch,
  onCreatePrivate,
  onJoinCode,
  onLeaveRoom,
  onToggleReady,
  onConfigRoom,
  onStartRace,
}) => {
  const [joinInput, setJoinInput] = useState('');
  const [selectedTrack, setSelectedTrack] = useState<TrackId>('sunset_shore');
  const [copied, setCopied] = useState(false);

  const me = room?.players.find((p) => p.id === profile.id);
  const isHost = room?.hostId === profile.id;

  const copyCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0c2330]/55 p-4">
      <div className="w-full max-w-3xl rounded-3xl bg-[#fffaf0] text-[#0c2330] shadow-2xl border border-[#0c2330]/12 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#0c2330]/10 px-6 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                cappyAudio.playClick();
                if (room) onLeaveRoom();
                else onBack();
              }}
              className="flex items-center gap-1.5 rounded-xl border border-[#0c2330]/15 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-[#f0f9ff] transition cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              {room ? 'Leave' : 'Back'}
            </button>
            <h2 className="font-display text-2xl font-extrabold">Multiplayer</h2>
          </div>
          <div className="text-xs font-medium text-[#0c2330]/65">
            {connected ? 'Server connected' : 'Connecting to server...'}
          </div>
        </div>

        <div className="cappy-scroll flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="rounded-xl bg-[#fee2e2] px-4 py-2.5 text-sm font-semibold text-[#991b1b]">
              {error}
            </div>
          )}

          {!room ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Quick Match & Private Room */}
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-lg font-bold">Public Quick Race</h3>
                  <p className="mt-1 text-sm text-[#0c2330]/65">
                    Jump into a public lobby with up to 8 real racers.
                  </p>
                  <button
                    disabled={!connected}
                    onClick={() => {
                      cappyAudio.playClick();
                      onQuickMatch(selectedTrack);
                    }}
                    className="mt-3 w-full rounded-xl bg-[#0e7490] px-5 py-3 text-sm font-bold text-white hover:bg-[#0c5e75] disabled:opacity-50 transition cursor-pointer"
                  >
                    Find Public Race
                  </button>
                </div>

                <div className="border-t border-[#0c2330]/10 pt-4">
                  <h3 className="font-display text-lg font-bold">Private Room</h3>
                  <p className="mt-1 text-sm text-[#0c2330]/65">
                    Create a room code and invite friends to race together.
                  </p>
                  <button
                    disabled={!connected}
                    onClick={() => {
                      cappyAudio.playClick();
                      onCreatePrivate(selectedTrack);
                    }}
                    className="mt-3 w-full rounded-xl bg-[#f59e0b] px-5 py-3 text-sm font-bold text-[#0c2330] hover:bg-[#d97706] disabled:opacity-50 transition cursor-pointer"
                  >
                    Create Private Room
                  </button>
                </div>

                <div className="border-t border-[#0c2330]/10 pt-4">
                  <label className="block text-xs font-semibold text-[#0c2330]/70 mb-1.5">
                    Join with Room Code
                  </label>
                  <div className="flex gap-2">
                    <input
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value.toUpperCase().slice(0, 6))}
                      placeholder="ABC12"
                      className="flex-1 rounded-xl border border-[#0c2330]/20 bg-white px-3.5 py-2.5 font-mono-num text-sm font-bold uppercase focus:outline-none focus:border-[#0e7490]"
                    />
                    <button
                      disabled={!connected || joinInput.trim().length < 4}
                      onClick={() => {
                        cappyAudio.playClick();
                        onJoinCode(joinInput.trim());
                      }}
                      className="rounded-xl bg-[#0c2330] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1e3a4c] disabled:opacity-45 cursor-pointer"
                    >
                      Join
                    </button>
                  </div>
                </div>
              </div>

              {/* Preferred Track Selection */}
              <div>
                <h3 className="font-display text-lg font-bold mb-2">Select Track</h3>
                <div className="space-y-2">
                  {TRACKS.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        cappyAudio.playClick();
                        setSelectedTrack(t.id);
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition cursor-pointer ${
                        selectedTrack === t.id
                          ? 'border-[#0e7490] bg-[#e0f2fe]'
                          : 'border-[#0c2330]/12 bg-white hover:bg-[#f0f9ff]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm font-bold">{t.name}</span>
                        <span className="text-xs font-medium text-[#0c2330]/55">{t.difficulty}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-[#0c2330]/65">{t.subtitle}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* Active Room Lobby */
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#e0f2fe] px-5 py-4 border border-[#0e7490]/20">
                <div>
                  <div className="text-xs font-semibold text-[#0c4a6e]">
                    {room.isPublic ? 'Public Lobby' : 'Private Room'} · Up to {room.maxPlayers} players
                  </div>
                  <div className="mt-1 flex items-center gap-3">
                    <span className="font-mono-num text-3xl font-extrabold tracking-widest text-[#0c2330]">
                      {room.code}
                    </span>
                    <button
                      onClick={copyCode}
                      className="flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-[#0e7490] border border-[#0e7490]/20 hover:bg-[#f0f9ff] cursor-pointer"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-sm font-bold text-[#0c4a6e]">
                  <Users className="h-4 w-4" />
                  <span className="font-mono-num">{room.players.length} / {room.maxPlayers}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-5">
                {/* Player List */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#0c2330]/65">Racers</h3>
                  {room.players.map((p) => {
                    const vName = VEHICLE_MAP[p.loadout.vehicleId]?.name || 'Float';
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                          p.id === profile.id
                            ? 'border-[#0e7490] bg-[#f0f9ff]'
                            : 'border-[#0c2330]/12 bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-bold truncate">
                            <span
                              className="h-3 w-3 rounded-full shrink-0"
                              style={{ backgroundColor: p.loadout.vehicleColor }}
                            />
                            <span className="truncate">{p.username}</span>
                            {p.isHost && <span className="text-[11px] font-semibold text-[#d97706]">Host</span>}
                          </div>
                          <div className="text-[11px] text-[#0c2330]/60">
                            {vName}{!p.connected ? ' · Reconnecting...' : ''}
                          </div>
                        </div>
                        <span className={`text-xs font-bold ${p.ready ? 'text-[#15803d]' : 'text-[#0c2330]/45'}`}>
                          {p.ready ? 'Ready' : 'Waiting'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Room Config */}
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#0c2330]/65 mb-1.5">Track</label>
                    <select
                      disabled={!isHost}
                      value={room.trackId}
                      onChange={(e) => onConfigRoom({ trackId: e.target.value as TrackId })}
                      className="w-full rounded-xl border border-[#0c2330]/20 bg-white px-3 py-2.5 text-sm font-semibold disabled:opacity-65"
                    >
                      {TRACKS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.difficulty})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#0c2330]/65 mb-1.5">Laps</label>
                      <select
                        disabled={!isHost}
                        value={room.laps}
                        onChange={(e) => onConfigRoom({ laps: Number(e.target.value) })}
                        className="w-full rounded-xl border border-[#0c2330]/20 bg-white px-3 py-2.5 text-sm font-semibold disabled:opacity-65"
                      >
                        <option value={1}>1 Lap</option>
                        <option value={2}>2 Laps</option>
                        <option value={3}>3 Laps</option>
                        <option value={5}>5 Laps</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0c2330]/65 mb-1.5">AI Difficulty</label>
                      <select
                        disabled={!isHost}
                        value={room.botDifficulty}
                        onChange={(e) => onConfigRoom({ botDifficulty: e.target.value as AIDifficulty })}
                        className="w-full rounded-xl border border-[#0c2330]/20 bg-white px-3 py-2.5 text-sm font-semibold disabled:opacity-65"
                      >
                        <option value="easy">Easy</option>
                        <option value="normal">Normal</option>
                        <option value="hard">Hard</option>
                      </select>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-2 rounded-xl border border-[#0c2330]/12 bg-white px-3.5 py-2.5 text-sm font-medium cursor-pointer">
                    <span>Fill empty slots with AI bots</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={room.fillBots}
                      onChange={(e) => onConfigRoom({ fillBots: e.target.checked })}
                      className="h-4 w-4 accent-[#0e7490]"
                    />
                  </label>

                  <div className="flex flex-col gap-2.5 pt-2">
                    <button
                      onClick={() => {
                        cappyAudio.playClick();
                        onToggleReady(!me?.ready);
                      }}
                      className={`w-full rounded-xl px-4 py-3 text-sm font-bold transition cursor-pointer ${
                        me?.ready
                          ? 'bg-[#dcfce7] text-[#166534] border border-[#86efac]'
                          : 'bg-[#e0f2fe] text-[#0c4a6e] hover:bg-[#bae6fd]'
                      }`}
                    >
                      {me?.ready ? 'Ready! (Click to Unready)' : 'Mark Ready'}
                    </button>

                    {isHost ? (
                      <button
                        onClick={() => {
                          cappyAudio.playClick();
                          onStartRace();
                        }}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0e7490] px-5 py-3 text-sm font-bold text-white hover:bg-[#0c5e75] transition cursor-pointer"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        Start Race
                      </button>
                    ) : (
                      <div className="text-center text-xs text-[#0c2330]/60">
                        Waiting for host to start the race...
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
