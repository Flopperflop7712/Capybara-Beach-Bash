import React, { useEffect, useState } from 'react';
import { Award, Check, Trophy, X } from 'lucide-react';
import { ACHIEVEMENTS, TRACKS, VEHICLE_MAP } from '../../shared/gameData.ts';
import { LeaderboardEntry, PlayerProfile, TrackId } from '../../shared/types.ts';
import { fetchLeaderboards, formatRaceTime } from '../services/api.ts';
import { cappyAudio } from '../game/audio.ts';

interface LeaderboardsModalProps {
  profile: PlayerProfile;
  onClose: () => void;
  onClaimAchievement: (id: string) => void;
  onClaimDaily: (id: string) => void;
}

export const LeaderboardsModal: React.FC<LeaderboardsModalProps> = ({
  profile,
  onClose,
  onClaimAchievement,
  onClaimDaily,
}) => {
  const [tab, setTab] = useState<'records' | 'challenges' | 'achievements'>('records');
  const [trackId, setTrackId] = useState<TrackId>('sunset_shore');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetchLeaderboards(trackId).then((res) => {
      setEntries(res);
      setLoading(false);
    });
  }, [trackId]);

  const getAchProgress = (metric: string) => {
    if (metric === 'races') return profile.stats.racesCompleted;
    if (metric === 'wins') return profile.stats.wins;
    if (metric === 'tricks') return profile.stats.tricksLanded;
    if (metric === 'orbs') return profile.stats.orbsCollected;
    if (metric === 'vehicles') return profile.unlockedVehicles.length;
    if (metric === 'level') return profile.level;
    return 0;
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0c2330]/55 cappy-modal-safe">
      <div className="w-full max-w-2xl rounded-3xl bg-[#fffaf0] text-[#0c2330] shadow-2xl border border-[#0c2330]/12 overflow-hidden flex flex-col max-h-full">
        <div className="flex items-center justify-between border-b border-[#0c2330]/10 px-4 sm:px-6 py-3 sm:py-4">
          <h2 className="font-display text-lg sm:text-2xl font-extrabold flex items-center gap-2">
            <Trophy className="h-6 w-6 text-[#d97706]" />
            Records & Progression
          </h2>
          <button
            onClick={() => {
              cappyAudio.playClick();
              onClose();
            }}
            className="rounded-xl p-2 hover:bg-[#0c2330]/8 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-[#0c2330]/10 p-2">
          {([
            { id: 'records', label: 'Leaderboards' },
            { id: 'challenges', label: 'Daily Challenges' },
            { id: 'achievements', label: 'Achievements' },
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => {
                cappyAudio.playClick();
                setTab(t.id);
              }}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition cursor-pointer ${
                tab === t.id ? 'bg-[#0e7490] text-white' : 'text-[#0c2330]/65 hover:bg-[#e0f2fe]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="cappy-scroll flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'records' && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {TRACKS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      cappyAudio.playClick();
                      setTrackId(t.id);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      trackId === t.id
                        ? 'bg-[#0c2330] text-white'
                        : 'bg-white border border-[#0c2330]/12 text-[#0c2330]/75 hover:bg-[#f0f9ff]'
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="py-10 text-center text-sm text-[#0c2330]/55">Loading records...</div>
              ) : entries.length === 0 ? (
                <div className="rounded-2xl border border-[#0c2330]/10 bg-white py-10 text-center text-sm text-[#0c2330]/65">
                  No recorded races on this track yet. Finish a race to claim #1!
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-[#0c2330]/12 bg-white">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#0c2330]/10 text-xs text-[#0c2330]/55">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">#</th>
                        <th className="px-4 py-2.5 font-semibold">Racer</th>
                        <th className="px-4 py-2.5 font-semibold">Vehicle</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0c2330]/8">
                      {entries.slice(0, 20).map((e, i) => (
                        <tr key={e.id} className={e.playerId === profile.id ? 'bg-[#e0f2fe]/60 font-semibold' : ''}>
                          <td className="px-4 py-2.5 font-mono-num">{i + 1}</td>
                          <td className="px-4 py-2.5">{e.username}</td>
                          <td className="px-4 py-2.5 text-xs text-[#0c2330]/70">
                            {VEHICLE_MAP[e.vehicleId]?.name || e.vehicleId}
                          </td>
                          <td className="px-4 py-2.5 font-mono-num text-right font-bold">
                            {formatRaceTime(e.timeMs)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {tab === 'challenges' && (
            <div className="space-y-3">
              {profile.dailyChallenges.map((dc) => {
                const done = dc.progress >= dc.target;
                return (
                  <div
                    key={dc.id}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-[#0c2330]/12 bg-white p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-display text-sm font-bold">{dc.title}</div>
                      <div className="text-xs text-[#0c2330]/65">{dc.description}</div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#0c2330]/10">
                        <div
                          className="h-full rounded-full bg-[#0e7490]"
                          style={{ width: `${Math.min(100, (dc.progress / dc.target) * 100)}%` }}
                        />
                      </div>
                      <div className="mt-1 flex items-center gap-3 text-[11px] font-mono-num text-[#0c2330]/60">
                        <span>{dc.progress}/{dc.target}</span>
                        <span>·</span>
                        <span>+{dc.rewardCoins} Coins · +{dc.rewardXp} XP</span>
                      </div>
                    </div>
                    {dc.claimed ? (
                      <span className="flex items-center gap-1 text-xs font-bold text-[#15803d]">
                        <Check className="h-4 w-4" /> Claimed
                      </span>
                    ) : done ? (
                      <button
                        onClick={() => {
                          cappyAudio.playClick();
                          onClaimDaily(dc.id);
                        }}
                        className="rounded-xl bg-[#f59e0b] px-4 py-2 text-xs font-bold text-[#0c2330] hover:bg-[#d97706] cursor-pointer whitespace-nowrap"
                      >
                        Claim
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-[#0c2330]/45 whitespace-nowrap">In progress</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'achievements' && (
            <div className="space-y-2.5">
              {ACHIEVEMENTS.map((a) => {
                const prog = getAchProgress(a.metric);
                const done = prog >= a.target;
                const claimed = profile.claimedAchievements.includes(a.id);
                return (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-[#0c2330]/12 bg-white p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Award className={`h-4 w-4 ${done ? 'text-[#d97706]' : 'text-[#0c2330]/35'}`} />
                        <span className="font-display text-sm font-bold">{a.title}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-[#0c2330]/65">
                        {a.description} · <span className="font-mono-num">{Math.min(prog, a.target)}/{a.target}</span> · +{a.rewardCoins} Coins
                      </div>
                    </div>
                    {claimed ? (
                      <span className="text-xs font-bold text-[#15803d]">Claimed</span>
                    ) : done ? (
                      <button
                        onClick={() => {
                          cappyAudio.playClick();
                          onClaimAchievement(a.id);
                        }}
                        className="rounded-xl bg-[#0e7490] px-4 py-2 text-xs font-bold text-white hover:bg-[#0c5e75] cursor-pointer"
                      >
                        Claim
                      </button>
                    ) : (
                      <span className="text-xs text-[#0c2330]/45">Locked</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface SettingsModalProps {
  profile: PlayerProfile;
  onClose: () => void;
  onSave: (updates: { username?: string; settings?: Partial<PlayerProfile['settings']> }) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ profile, onClose, onSave }) => {
  const [username, setUsername] = useState(profile.username);
  const [s, setS] = useState(profile.settings);

  const handleSave = () => {
    cappyAudio.playClick();
    cappyAudio.applySettings(s.musicVolume, s.sfxVolume, s.muted);
    onSave({ username: username.trim() || profile.username, settings: s });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0c2330]/55 cappy-modal-safe">
      <div className="w-full max-w-md max-h-full overflow-y-auto cappy-scroll rounded-3xl bg-[#fffaf0] text-[#0c2330] shadow-2xl border border-[#0c2330]/12 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-extrabold">Settings</h2>
          <button onClick={onClose} className="rounded-xl p-2 hover:bg-[#0c2330]/8 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0c2330]/65 mb-1">Display Name</label>
          <input
            value={username}
            maxLength={18}
            onChange={(e) => setUsername(e.target.value)}
            className="w-full rounded-xl border border-[#0c2330]/20 bg-white px-3.5 py-2.5 text-sm font-semibold focus:outline-none focus:border-[#0e7490]"
          />
        </div>

        <div className="space-y-3">
          <label className="flex items-center justify-between text-sm font-medium">
            <span>Music Volume</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.musicVolume}
              onChange={(e) => setS({ ...s, musicVolume: Number(e.target.value) })}
              className="w-36 accent-[#0e7490]"
            />
          </label>
          <label className="flex items-center justify-between text-sm font-medium">
            <span>SFX Volume</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.sfxVolume}
              onChange={(e) => setS({ ...s, sfxVolume: Number(e.target.value) })}
              className="w-36 accent-[#0e7490]"
            />
          </label>
          <label className="flex items-center justify-between text-sm font-medium cursor-pointer">
            <span>Mute Audio</span>
            <input
              type="checkbox"
              checked={s.muted}
              onChange={(e) => setS({ ...s, muted: e.target.checked })}
              className="h-4 w-4 accent-[#0e7490]"
            />
          </label>
          <label className="flex items-center justify-between text-sm font-medium cursor-pointer">
            <span>Camera Shake</span>
            <input
              type="checkbox"
              checked={s.cameraShake}
              onChange={(e) => setS({ ...s, cameraShake: e.target.checked })}
              className="h-4 w-4 accent-[#0e7490]"
            />
          </label>
          <label className="flex items-center justify-between text-sm font-medium">
            <span>Graphics Quality</span>
            <select
              value={s.graphicsQuality}
              onChange={(e) => setS({ ...s, graphicsQuality: e.target.value as 'low' | 'medium' | 'high' })}
              className="rounded-lg border border-[#0c2330]/20 bg-white px-2.5 py-1.5 text-sm font-semibold"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
          <label className="flex items-center justify-between text-sm font-medium">
            <span>Controls</span>
            <select
              value={s.controlScheme}
              onChange={(e) => setS({ ...s, controlScheme: e.target.value as 'auto' | 'desktop' | 'mobile' })}
              className="rounded-lg border border-[#0c2330]/20 bg-white px-2.5 py-1.5 text-sm font-semibold"
            >
              <option value="auto">Auto</option>
              <option value="desktop">Desktop Keyboard</option>
              <option value="mobile">Mobile Touch</option>
            </select>
          </label>
        </div>

        <button
          onClick={handleSave}
          className="w-full rounded-xl bg-[#0e7490] px-5 py-3 text-sm font-bold text-white hover:bg-[#0c5e75] transition cursor-pointer"
        >
          Save Settings
        </button>
      </div>
    </div>
  );
};
