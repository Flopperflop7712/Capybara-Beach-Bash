import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Settings,
  ShoppingBag,
  Trophy,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  BOT_NAMES,
  DEFAULT_LOADOUT,
  TRACKS,
  TRACK_MAP,
  VEHICLE_MAP,
  computeLevelFromXp,
} from '../shared/gameData.ts';
import {
  AIDifficulty,
  CustomizationLoadout,
  GameMode,
  PlayerProfile,
  PublicRoomSummary,
  RaceResultEntry,
  RoomSnapshot,
  TrackId,
  VehicleId,
} from '../shared/types.ts';
import { GaragePanel } from './components/GaragePanel.tsx';
import { MultiplayerLobby } from './components/MultiplayerLobby.tsx';
import { LeaderboardsModal, SettingsModal } from './components/ProgressionModals.tsx';
import { RaceHud } from './components/RaceHud.tsx';
import { cappyAudio } from './game/audio.ts';
import {
  CappyRaceEngine,
  HudSnapshot,
  RaceParticipantConfig,
  buildAttractParticipants,
  roomPlayersToParticipants,
} from './game/engine.ts';
import {
  claimAchievementApi,
  claimDailyChallengeApi,
  equipLoadoutApi,
  fetchPublicRooms,
  formatOrdinal,
  formatRaceTime,
  initSessionProfile,
  purchaseItemApi,
  recordRaceResultApi,
  updateProfileSettings,
} from './services/api.ts';
import { mpClient } from './services/multiplayer.ts';

type ScreenState = 'menu' | 'play_picker' | 'multiplayer' | 'garage' | 'shop' | 'leaderboards' | 'settings' | 'racing' | 'results';

interface TournamentState {
  active: boolean;
  trackIndex: number;
  points: Record<string, { username: string; pts: number; isLocal: boolean }>;
}

const TOURNAMENT_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

export default function App() {
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [screen, setScreen] = useState<ScreenState>('menu');
  const [toast, setToast] = useState<string>('');

  // Mode picker state
  const [selectedMode, setSelectedMode] = useState<GameMode>('practice');
  const [selectedTrack, setSelectedTrack] = useState<TrackId>('sunset_shore');
  const [selectedDifficulty, setSelectedDifficulty] = useState<AIDifficulty>('normal');
  const [practiceBots, setPracticeBots] = useState(true);

  // Multiplayer state
  const [mpConnected, setMpConnected] = useState(false);
  const [mpConnectionError, setMpConnectionError] = useState('');
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [mpError, setMpError] = useState('');

  // Race state
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CappyRaceEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [paused, setPaused] = useState(false);
  const [activeTrackId, setActiveTrackId] = useState<TrackId>('sunset_shore');
  const [activeMode, setActiveMode] = useState<GameMode | 'attract'>('attract');
  const [results, setResults] = useState<RaceResultEntry[]>([]);
  const [rewardSummary, setRewardSummary] = useState<{ coins: number; xp: number; isNewRecord: boolean; leveledUp: boolean } | null>(null);
  const [tournament, setTournament] = useState<TournamentState>({ active: false, trackIndex: 0, points: {} });

  const profileRef = useRef<PlayerProfile | null>(null);
  profileRef.current = profile;
  const roomRef = useRef<RoomSnapshot | null>(null);
  roomRef.current = room;
  const screenRef = useRef<ScreenState>('menu');
  screenRef.current = screen;

  const [viewportAutoTouch, setViewportAutoTouch] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768 || (window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 1024);
  });

  useEffect(() => {
    const updateTouch = () => {
      setViewportAutoTouch(
        window.innerWidth < 768 || (window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 1024)
      );
    };
    window.addEventListener('resize', updateTouch);
    window.addEventListener('orientationchange', updateTouch);
    return () => {
      window.removeEventListener('resize', updateTouch);
      window.removeEventListener('orientationchange', updateTouch);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 2800);
  }, []);

  // Boot session profile
  useEffect(() => {
    initSessionProfile().then((p) => {
      setProfile(p);
      cappyAudio.applySettings(p.settings.musicVolume, p.settings.sfxVolume, p.settings.muted);
    });
  }, []);

  // Connect Socket.IO client
  useEffect(() => {
    mpClient.connect({
      onConnect: () => {
        setMpConnected(true);
        setMpConnectionError('');
      },
      onDisconnect: () => setMpConnected(false),
      onConnectError: (msg) => {
        setMpConnected(false);
        setMpConnectionError(msg);
      },
      onPublicRooms: (list) => setPublicRooms(list),
      onRoomUpdate: (snap) => {
        setMpError('');
        setRoom(snap);
      },
      onRoomError: (msg) => {
        setMpError(msg);
        showToast(msg);
      },
      onCountdown: (snap) => {
        setRoom(snap);
        const me = profileRef.current;
        if (!me) return;
        const participants = roomPlayersToParticipants(snap.players, me.id);
        startRaceEngine({
          trackId: snap.trackId,
          laps: snap.laps,
          mode: snap.isPublic ? 'quick_race' : 'private_room',
          participants,
          isHostOrSolo: snap.hostId === me.id,
          isMultiplayer: true,
        });
      },
      onRaceGo: () => {
        engineRef.current?.syncExternalGo();
      },
      onRacerState: (packet) => {
        engineRef.current?.applyRemoteState(packet);
      },
      onLapUpdate: (update) => {
        engineRef.current?.applyServerLapUpdate(update);
      },
      onStandings: (standings) => {
        engineRef.current?.applyServerStandings(standings);
      },
      onRaceFinished: ({ results: serverResults, snapshot }) => {
        setRoom(snapshot);
        setResults(serverResults);
        const me = serverResults.find((r) => r.playerId === profileRef.current?.id);
        if (me) {
          setRewardSummary({ coins: me.coinsEarned, xp: me.xpEarned, isNewRecord: false, leveledUp: false });
        }
        setScreen('results');
        initSessionProfile().then((p) => setProfile(p));
      },
    });
  }, []);

  const disposeEngine = useCallback(() => {
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
  }, []);

  // Attract-mode animated 3D background whenever on menu/picker/modals
  const showAttract = screen === 'menu' || screen === 'play_picker' || screen === 'multiplayer' || screen === 'leaderboards' || screen === 'settings' || screen === 'results';

  const attractTrackRef = useRef<TrackId | null>(null);
  useEffect(() => {
    if (!showAttract || !canvasMountRef.current) return;
    if (activeMode === 'attract' && engineRef.current && attractTrackRef.current === selectedTrack) return;

    disposeEngine();
    setActiveMode('attract');
    attractTrackRef.current = selectedTrack;
    setHud(null);
    const engine = new CappyRaceEngine({
      container: canvasMountRef.current,
      trackId: selectedTrack,
      laps: 3,
      mode: 'attract',
      participants: buildAttractParticipants(),
      isHostOrSolo: true,
      cameraShake: false,
      graphicsQuality: profile?.settings.graphicsQuality || 'high',
    });
    engineRef.current = engine;
  }, [showAttract, selectedTrack]);

  // Dispose on unmount
  useEffect(() => {
    return () => {
      disposeEngine();
      cappyAudio.stopMusic();
    };
  }, [disposeEngine]);

  // Esc pause handler
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && screenRef.current === 'racing') {
        setPaused((p) => {
          const next = !p;
          engineRef.current?.setPaused(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const startRaceEngine = useCallback(
    (opts: {
      trackId: TrackId;
      laps: number;
      mode: GameMode;
      participants: RaceParticipantConfig[];
      isHostOrSolo: boolean;
      isMultiplayer: boolean;
    }) => {
      if (!canvasMountRef.current) return;
      cappyAudio.unlock();
      cappyAudio.startMusic();
      disposeEngine();
      setPaused(false);
      setActiveTrackId(opts.trackId);
      setActiveMode(opts.mode);
      setRewardSummary(null);
      setResults([]);
      setScreen('racing');

      const engine = new CappyRaceEngine({
        container: canvasMountRef.current,
        trackId: opts.trackId,
        laps: opts.laps,
        mode: opts.mode,
        participants: opts.participants,
        isHostOrSolo: opts.isHostOrSolo,
        cameraShake: profileRef.current?.settings.cameraShake ?? true,
        graphicsQuality: profileRef.current?.settings.graphicsQuality || 'high',
        onHudUpdate: (snapshot) => setHud(snapshot),
        onEmitState: opts.isMultiplayer ? (pkt) => mpClient.emitRacerState(pkt) : undefined,
        onRaceFinished: async (raceResults) => {
          if (opts.isMultiplayer) {
            // Authoritative server also fires race:finished; display immediately if local finished
            setResults(raceResults);
            return;
          }
          setResults(raceResults);
          const localRes = raceResults.find((r) => r.playerId === profileRef.current?.id);
          if (localRes && profileRef.current) {
            const reward = await recordRaceResultApi({
              playerId: profileRef.current.id,
              trackId: opts.trackId,
              vehicleId: localRes.vehicleId,
              mode: opts.mode,
              place: localRes.place,
              finishTimeMs: localRes.finishTimeMs,
              bestLapMs: localRes.bestLapMs,
              tricks: localRes.tricks,
              orbs: localRes.orbs,
              boostsUsed: 3,
              totalRacers: raceResults.length,
            });
            if (reward.profile) setProfile(reward.profile);
            setRewardSummary({
              coins: reward.coinsEarned,
              xp: reward.xpEarned,
              isNewRecord: reward.isNewRecord,
              leveledUp: reward.leveledUp,
            });

            // Update tournament standings if active
            if (opts.mode === 'tournament') {
              setTournament((prev) => {
                const nextPts = { ...prev.points };
                raceResults.forEach((rr) => {
                  const earned = TOURNAMENT_POINTS[rr.place - 1] ?? 1;
                  const curr = nextPts[rr.playerId] || {
                    username: rr.username,
                    pts: 0,
                    isLocal: rr.playerId === profileRef.current?.id,
                  };
                  nextPts[rr.playerId] = { ...curr, pts: curr.pts + earned };
                });
                return { ...prev, points: nextPts };
              });
            }
          }
          setScreen('results');
        },
      });
      engineRef.current = engine;
    },
    [disposeEngine]
  );

  const launchSoloRace = (mode: GameMode, trackId: TrackId, tourneyOverride?: TournamentState) => {
    const me = profile;
    if (!me) return;
    const isSoloTimeTrial = mode === 'time_trial' || (mode === 'practice' && !practiceBots);
    const participants: RaceParticipantConfig[] = [
      {
        id: me.id,
        username: me.username,
        loadout: me.loadout,
        isLocal: true,
        isBot: false,
        slot: 0,
      },
    ];

    if (!isSoloTimeTrial) {
      const botVehicles: VehicleId[] = ['rubber_duck', 'jet_ski', 'flamingo', 'shark', 'pirate_ship', 'golden_swan', 'rocket_float'];
      const botColors = ['#ffd43b', '#00bcd4', '#ff70a6', '#5c7cfa', '#8d5524', '#f4c542', '#fb923c'];
      const botCount = 5;
      for (let i = 0; i < botCount; i++) {
        participants.push({
          id: `bot_solo_${i}`,
          username: `${BOT_NAMES[i]} [BOT]`,
          loadout: {
            ...DEFAULT_LOADOUT,
            vehicleId: botVehicles[i % botVehicles.length],
            vehicleColor: botColors[i % botColors.length],
            hat: i % 2 === 0 ? 'beach_hat' : 'pirate_hat',
            eyewear: i % 3 === 0 ? 'sunglasses' : 'none',
          },
          isLocal: false,
          isBot: true,
          botDifficulty: selectedDifficulty,
          slot: i + 1,
        });
      }
    }

    if (mode === 'tournament' && !tourneyOverride) {
      setTournament({ active: true, trackIndex: 0, points: {} });
    }
    startRaceEngine({
      trackId,
      laps: TRACK_MAP[trackId].laps,
      mode,
      participants,
      isHostOrSolo: true,
      isMultiplayer: false,
    });
  };

  const handleEquip = async (partial: Partial<CustomizationLoadout>) => {
    if (!profile) return;
    const optimistic: PlayerProfile = {
      ...profile,
      loadout: { ...profile.loadout, ...partial },
    };
    setProfile(optimistic);
    const updated = await equipLoadoutApi(profile.id, partial);
    if (updated) {
      setProfile(updated);
      if (room) mpClient.updateLoadout(updated.username, updated.loadout);
    }
  };

  const handlePurchase = async (kind: 'vehicle' | 'cosmetic', itemId: string) => {
    if (!profile) return;
    const res = await purchaseItemApi(profile.id, kind, itemId);
    if (res.profile) {
      setProfile(res.profile);
      showToast('Unlocked & added to your garage!');
    } else if (res.error) {
      showToast(res.error);
    }
  };

  const handleSaveSettings = async (updates: { username?: string; settings?: Partial<PlayerProfile['settings']> }) => {
    if (!profile) return;
    const updated = await updateProfileSettings(profile.id, updates);
    if (updated) {
      setProfile(updated);
      if (room) mpClient.updateLoadout(updated.username, updated.loadout);
      showToast('Settings saved');
    } else {
      setProfile({
        ...profile,
        username: updates.username || profile.username,
        settings: { ...profile.settings, ...(updates.settings || {}) },
      });
    }
  };

  const handleClaimAchievement = async (achId: string) => {
    if (!profile) return;
    const updated = await claimAchievementApi(profile.id, achId);
    if (updated) {
      setProfile(updated);
      showToast('Achievement reward claimed!');
    }
  };

  const handleClaimDaily = async (challengeId: string) => {
    if (!profile) return;
    const updated = await claimDailyChallengeApi(profile.id, challengeId);
    if (updated) {
      setProfile(updated);
      showToast('Daily challenge reward claimed!');
    }
  };

  const xpInfo = profile ? computeLevelFromXp(profile.xp) : { level: 1, intoLevel: 0, needed: 250 };
  const isTouchDevice =
    profile?.settings.controlScheme === 'mobile' ||
    (profile?.settings.controlScheme === 'auto' && viewportAutoTouch);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#0e4a5e]">
      {/* Isolated full-viewport 3D WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        className={`fixed inset-0 z-0 ${screen === 'garage' || screen === 'shop' ? 'invisible' : 'visible'}`}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[#0c2330] px-4 py-2 text-sm font-semibold text-white shadow-xl border border-white/15 max-w-[90vw] text-center"
          style={{ top: 'calc(var(--safe-top) + 1rem)' }}
        >
          {toast}
        </div>
      )}

      {/* MAIN MENU OVERLAY */}
      {screen === 'menu' && (
        <div className="fixed inset-0 z-10 flex flex-col justify-between gap-4 cappy-menu-safe pointer-events-none overflow-y-auto cappy-scroll">
          {/* Clean Top Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0">
            <div className="pointer-events-auto font-display text-base sm:text-xl font-extrabold tracking-tight text-[#0c2330] bg-[#fffaf0]/92 px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-2xl border border-[#0c2330]/10 shadow-md whitespace-nowrap">
              Cappy Beach Bash
            </div>

            {profile && (
              <div className="pointer-events-auto flex items-center gap-2 sm:gap-3 rounded-2xl bg-[#fffaf0]/92 px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-semibold text-[#0c2330] border border-[#0c2330]/10 shadow-md">
                <span className="truncate max-w-[100px] sm:max-w-[130px]">{profile.username}</span>
                <span className="text-[#0c2330]/35" aria-hidden="true">·</span>
                <span className="font-mono-num text-[#0e7490]">Lv {xpInfo.level}</span>
                <span className="text-[#0c2330]/35" aria-hidden="true">·</span>
                <span className="font-mono-num text-[#d97706]">{profile.coins.toLocaleString()} Coins</span>
              </div>
            )}
          </div>

          {/* Center-Left Hero Title & Navigation Stack */}
          <div className="pointer-events-auto max-w-md space-y-3 sm:space-y-5 my-auto shrink-0">
            <div className="space-y-1 sm:space-y-1.5 drop-shadow-[0_2px_12px_rgba(255,255,255,0.45)]">
              <h1 className="font-display text-4xl sm:text-6xl font-extrabold leading-[1.02] tracking-tight text-[#0c2330]" style={{ textWrap: 'balance' }}>
                Cappy Beach Bash
              </h1>
              <p className="text-sm sm:text-base font-semibold text-[#0c2330]/82 max-w-sm">
                Race adorable capybaras on inflatable floats across four tropical water circuits.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:gap-2.5 max-w-[270px]">
              <button
                onClick={() => {
                  cappyAudio.playClick();
                  cappyAudio.startMusic();
                  setScreen('play_picker');
                }}
                className="flex items-center justify-center gap-2.5 rounded-2xl bg-[#ff5a36] px-6 py-3.5 text-base font-extrabold text-white shadow-xl hover:bg-[#ea4826] transition cursor-pointer"
              >
                <Play className="h-5 w-5 fill-current" />
                Play
              </button>

              <button
                onClick={() => {
                  cappyAudio.playClick();
                  setMpError('');
                  setScreen('multiplayer');
                  fetchPublicRooms().then((list) => setPublicRooms(list));
                  mpClient.requestPublicRooms();
                }}
                className="flex items-center justify-center gap-2.5 rounded-2xl bg-[#0e7490] px-6 py-3 text-sm font-bold text-white shadow-lg hover:bg-[#0c5e75] transition cursor-pointer"
              >
                <Users className="h-4 w-4" />
                Multiplayer
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => {
                    cappyAudio.playClick();
                    setScreen('garage');
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[#fffaf0]/95 px-4 py-2.5 text-sm font-bold text-[#0c2330] shadow-md hover:bg-white border border-[#0c2330]/10 transition cursor-pointer"
                >
                  <Wrench className="h-4 w-4 text-[#0e7490]" />
                  Garage
                </button>
                <button
                  onClick={() => {
                    cappyAudio.playClick();
                    setScreen('shop');
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[#fffaf0]/95 px-4 py-2.5 text-sm font-bold text-[#0c2330] shadow-md hover:bg-white border border-[#0c2330]/10 transition cursor-pointer"
                >
                  <ShoppingBag className="h-4 w-4 text-[#d97706]" />
                  Shop
                </button>
                <button
                  onClick={() => {
                    cappyAudio.playClick();
                    setScreen('leaderboards');
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[#fffaf0]/95 px-4 py-2.5 text-sm font-bold text-[#0c2330] shadow-md hover:bg-white border border-[#0c2330]/10 transition cursor-pointer"
                >
                  <Trophy className="h-4 w-4 text-[#d97706]" />
                  Records
                </button>
                <button
                  onClick={() => {
                    cappyAudio.playClick();
                    setScreen('settings');
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[#fffaf0]/95 px-4 py-2.5 text-sm font-bold text-[#0c2330] shadow-md hover:bg-white border border-[#0c2330]/10 transition cursor-pointer"
                >
                  <Settings className="h-4 w-4 text-[#0c2330]/75" />
                  Settings
                </button>
              </div>
            </div>
          </div>

          {/* Quiet bottom track selector preview */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
            {TRACKS.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  cappyAudio.playClick();
                  setSelectedTrack(t.id);
                }}
                className={`rounded-xl px-3 py-1.5 sm:px-3.5 text-xs font-bold transition cursor-pointer shadow-sm ${
                  selectedTrack === t.id
                    ? 'bg-[#0c2330] text-white'
                    : 'bg-[#fffaf0]/88 text-[#0c2330] hover:bg-white'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* PLAY MODE & TRACK SELECTOR */}
      {screen === 'play_picker' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0c2330]/55 cappy-modal-safe">
          <div className="w-full max-w-2xl rounded-3xl bg-[#fffaf0] text-[#0c2330] shadow-2xl border border-[#0c2330]/12 p-5 sm:p-6 space-y-4 sm:space-y-5 max-h-full overflow-y-auto cappy-scroll">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-extrabold">Choose Game Mode</h2>
              <button onClick={() => setScreen('menu')} className="rounded-xl p-2 hover:bg-[#0c2330]/8 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {([
                { id: 'quick_race', name: 'Quick Race', desc: 'Public 8-player lobby' },
                { id: 'private_room', name: 'Private Room', desc: 'Invite with a code' },
                { id: 'time_trial', name: 'Time Trial', desc: 'Solo record run' },
                { id: 'tournament', name: 'Tournament', desc: '4-track championship' },
                { id: 'practice', name: 'Practice', desc: 'Race with AI bots' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    cappyAudio.playClick();
                    setSelectedMode(m.id);
                  }}
                  className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                    selectedMode === m.id
                      ? 'border-[#0e7490] bg-[#e0f2fe]'
                      : 'border-[#0c2330]/12 bg-white hover:bg-[#f0f9ff]'
                  }`}
                >
                  <div className="font-display text-sm font-bold">{m.name}</div>
                  <div className="mt-0.5 text-[11px] text-[#0c2330]/60">{m.desc}</div>
                </button>
              ))}
            </div>

            {selectedMode !== 'tournament' && selectedMode !== 'quick_race' && selectedMode !== 'private_room' && (
              <div>
                <h3 className="text-xs font-semibold text-[#0c2330]/65 mb-2">Track</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {TRACKS.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        cappyAudio.playClick();
                        setSelectedTrack(t.id);
                      }}
                      className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                        selectedTrack === t.id
                          ? 'border-[#0e7490] bg-[#e0f2fe]'
                          : 'border-[#0c2330]/12 bg-white hover:bg-[#f0f9ff]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold">{t.name}</span>
                        <span className="text-[11px] font-medium text-[#0c2330]/55">{t.difficulty}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-[#0c2330]/65">{t.subtitle}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(selectedMode === 'practice' || selectedMode === 'tournament') && (
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#0c2330]/70">AI Difficulty</span>
                  <div className="flex gap-1 bg-[#0c2330]/8 p-1 rounded-xl">
                    {(['easy', 'normal', 'hard'] as const).map((d) => (
                      <button
                        key={d}
                        onClick={() => setSelectedDifficulty(d)}
                        className={`rounded-lg px-3 py-1 text-xs font-bold capitalize cursor-pointer ${
                          selectedDifficulty === d ? 'bg-white text-[#0c2330] shadow-sm' : 'text-[#0c2330]/65'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
                {selectedMode === 'practice' && (
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={practiceBots}
                      onChange={(e) => setPracticeBots(e.target.checked)}
                      className="h-4 w-4 accent-[#0e7490]"
                    />
                    Include AI Racers
                  </label>
                )}
              </div>
            )}

            <button
              onClick={() => {
                cappyAudio.playClick();
                if (selectedMode === 'quick_race' || selectedMode === 'private_room') {
                  setScreen('multiplayer');
                  if (selectedMode === 'quick_race' && profile && mpConnected) {
                    mpClient.quickMatch(profile.id, profile.username, profile.loadout, selectedTrack);
                  } else if (selectedMode === 'private_room' && profile && mpConnected) {
                    mpClient.createRoom(profile.id, profile.username, profile.loadout, selectedTrack, false);
                  }
                } else if (selectedMode === 'tournament') {
                  launchSoloRace('tournament', TRACKS[0].id);
                } else {
                  launchSoloRace(selectedMode, selectedTrack);
                }
              }}
              className="w-full rounded-2xl bg-[#ff5a36] px-6 py-3.5 text-base font-extrabold text-white hover:bg-[#ea4826] transition cursor-pointer"
            >
              {selectedMode === 'quick_race'
                ? 'Find Public Match'
                : selectedMode === 'private_room'
                ? 'Create Private Room'
                : selectedMode === 'tournament'
                ? 'Start 4-Track Tournament'
                : 'Start Race'}
            </button>
          </div>
        </div>
      )}

      {/* MULTIPLAYER LOBBY */}
      {screen === 'multiplayer' && profile && (
        <MultiplayerLobby
          profile={profile}
          connected={mpConnected}
          connectionError={mpConnectionError}
          publicRooms={publicRooms}
          room={room}
          error={mpError}
          onBack={() => setScreen('menu')}
          onQuickMatch={(tid) => mpClient.quickMatch(profile.id, profile.username, profile.loadout, tid)}
          onCreatePublic={(tid) => mpClient.createRoom(profile.id, profile.username, profile.loadout, tid, true)}
          onCreatePrivate={(tid) => mpClient.createRoom(profile.id, profile.username, profile.loadout, tid, false)}
          onJoinCode={(code) => mpClient.joinRoom(code, profile.id, profile.username, profile.loadout)}
          onRefreshPublicRooms={() => {
            fetchPublicRooms().then((list) => setPublicRooms(list));
            mpClient.requestPublicRooms();
          }}
          onLeaveRoom={() => {
            mpClient.leaveRoom();
            setRoom(null);
          }}
          onToggleReady={(r) => mpClient.setReady(r)}
          onConfigRoom={(cfg) => mpClient.configRoom(cfg)}
          onStartRace={() => mpClient.startRace()}
        />
      )}

      {/* GARAGE & SHOP */}
      {(screen === 'garage' || screen === 'shop') && profile && (
        <GaragePanel
          profile={profile}
          initialTab={screen === 'shop' ? 'style' : 'vehicles'}
          onBack={() => setScreen('menu')}
          onEquip={handleEquip}
          onPurchase={handlePurchase}
        />
      )}

      {/* LEADERBOARDS / CHALLENGES / ACHIEVEMENTS */}
      {screen === 'leaderboards' && profile && (
        <LeaderboardsModal
          profile={profile}
          onClose={() => setScreen('menu')}
          onClaimAchievement={handleClaimAchievement}
          onClaimDaily={handleClaimDaily}
        />
      )}

      {/* SETTINGS */}
      {screen === 'settings' && profile && (
        <SettingsModal
          profile={profile}
          onClose={() => setScreen('menu')}
          onSave={handleSaveSettings}
        />
      )}

      {/* ACTIVE RACE HUD */}
      {screen === 'racing' && (
        <RaceHud
          hud={hud}
          paused={paused}
          showMobileControls={Boolean(isTouchDevice)}
          onTogglePause={() =>
            setPaused((prev) => {
              const next = !prev;
              engineRef.current?.setPaused(next);
              return next;
            })
          }
          onRecover={() => engineRef.current?.recoverLocalRacer()}
          onQuit={() => {
            setPaused(false);
            cappyAudio.stopMusic();
            if (room) {
              mpClient.leaveRoom();
              setRoom(null);
            }
            setTournament({ active: false, trackIndex: 0, points: {} });
            setScreen('menu');
          }}
          onTouchChange={(inp) => engineRef.current?.setTouchInput(inp)}
        />
      )}

      {/* RESULTS SCREEN */}
      {screen === 'results' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0c2330]/62 cappy-modal-safe">
          <div className="w-full max-w-2xl rounded-3xl bg-[#fffaf0] text-[#0c2330] shadow-2xl border border-[#0c2330]/12 p-5 sm:p-6 space-y-4 sm:space-y-5 max-h-full overflow-y-auto cappy-scroll">
            <div className="text-center">
              <div className="text-xs font-semibold text-[#0e7490]">
                {TRACK_MAP[activeTrackId]?.name}
                {tournament.active ? ` · Race ${tournament.trackIndex + 1} of ${TRACKS.length}` : ''}
              </div>
              <h2 className="mt-1 font-display text-4xl font-extrabold">
                {results.find((r) => r.playerId === profile?.id)?.place === 1 ? 'Victory!' : 'Finish!'}
              </h2>
              {rewardSummary && (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-3 text-sm font-bold">
                  <span className="font-mono-num text-[#d97706]">+{rewardSummary.coins} Coins</span>
                  <span className="text-[#0c2330]/35" aria-hidden="true">·</span>
                  <span className="font-mono-num text-[#0e7490]">+{rewardSummary.xp} XP</span>
                  {rewardSummary.isNewRecord && (
                    <>
                      <span className="text-[#0c2330]/35" aria-hidden="true">·</span>
                      <span className="text-[#15803d]">New Track Record!</span>
                    </>
                  )}
                  {rewardSummary.leveledUp && (
                    <>
                      <span className="text-[#0c2330]/35" aria-hidden="true">·</span>
                      <span className="text-[#7c3aed]">Level Up!</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="overflow-x-auto rounded-2xl border border-[#0c2330]/12 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#0c2330]/10 text-xs text-[#0c2330]/55">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Place</th>
                    <th className="px-4 py-2.5 font-semibold">Racer</th>
                    <th className="px-4 py-2.5 font-semibold">Vehicle</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Time</th>
                    {tournament.active && <th className="px-4 py-2.5 font-semibold text-right">Cup Pts</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0c2330]/8">
                  {results.map((r) => (
                    <tr key={r.playerId} className={r.playerId === profile?.id ? 'bg-[#e0f2fe]/70 font-bold' : ''}>
                      <td className="px-4 py-2.5 font-mono-num">{formatOrdinal(r.place)}</td>
                      <td className="px-4 py-2.5">{r.username}</td>
                      <td className="px-4 py-2.5 text-xs text-[#0c2330]/70">
                        {VEHICLE_MAP[r.vehicleId]?.name || r.vehicleId}
                      </td>
                      <td className="px-4 py-2.5 font-mono-num text-right">
                        {formatRaceTime(r.finishTimeMs)}
                      </td>
                      {tournament.active && (
                        <td className="px-4 py-2.5 font-mono-num text-right text-[#d97706]">
                          {tournament.points[r.playerId]?.pts ?? 0}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap gap-3 justify-center">
              {tournament.active && tournament.trackIndex < TRACKS.length - 1 ? (
                <button
                  onClick={() => {
                    cappyAudio.playClick();
                    const nextIdx = tournament.trackIndex + 1;
                    const nextT = { ...tournament, trackIndex: nextIdx };
                    setTournament(nextT);
                    launchSoloRace('tournament', TRACKS[nextIdx].id, nextT);
                  }}
                  className="rounded-xl bg-[#ff5a36] px-6 py-3 text-sm font-extrabold text-white hover:bg-[#ea4826] transition cursor-pointer"
                >
                  Next Track: {TRACKS[tournament.trackIndex + 1].name}
                </button>
              ) : room ? (
                <button
                  onClick={() => {
                    cappyAudio.playClick();
                    mpClient.returnToLobby();
                    setScreen('multiplayer');
                  }}
                  className="rounded-xl bg-[#0e7490] px-6 py-3 text-sm font-extrabold text-white hover:bg-[#0c5e75] transition cursor-pointer"
                >
                  Return to Lobby
                </button>
              ) : (
                <button
                  onClick={() => {
                    cappyAudio.playClick();
                    launchSoloRace(activeMode === 'attract' ? 'practice' : activeMode, activeTrackId);
                  }}
                  className="rounded-xl bg-[#ff5a36] px-6 py-3 text-sm font-extrabold text-white hover:bg-[#ea4826] transition cursor-pointer"
                >
                  Rematch
                </button>
              )}

              <button
                onClick={() => {
                  cappyAudio.playClick();
                  cappyAudio.stopMusic();
                  setTournament({ active: false, trackIndex: 0, points: {} });
                  if (room) {
                    mpClient.leaveRoom();
                    setRoom(null);
                  }
                  setScreen('menu');
                }}
                className="rounded-xl bg-[#e0f2fe] px-6 py-3 text-sm font-bold text-[#0c4a6e] hover:bg-[#bae6fd] transition cursor-pointer"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
