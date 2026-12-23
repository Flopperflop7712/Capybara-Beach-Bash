import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Lock } from 'lucide-react';
import { COSMETICS, VEHICLES, VEHICLE_COLOR_SWATCHES } from '../../shared/gameData.ts';
import {
  CosmeticCategory,
  CustomizationLoadout,
  PlayerProfile,
  VehicleId,
} from '../../shared/types.ts';
import { CappyGarageEngine } from '../game/garageEngine.ts';
import { cappyAudio } from '../game/audio.ts';

interface GaragePanelProps {
  profile: PlayerProfile;
  initialTab?: 'vehicles' | 'capybara' | 'style';
  onBack: () => void;
  onEquip: (partial: Partial<CustomizationLoadout>) => void;
  onPurchase: (kind: 'vehicle' | 'cosmetic', itemId: string) => Promise<void>;
}

const STAT_ROWS = [
  { key: 'topSpeed', label: 'Top Speed' },
  { key: 'acceleration', label: 'Acceleration' },
  { key: 'handling', label: 'Handling' },
  { key: 'boostCapacity', label: 'Boost Capacity' },
] as const;

export const GaragePanel: React.FC<GaragePanelProps> = ({
  profile,
  initialTab = 'vehicles',
  onBack,
  onEquip,
  onPurchase,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CappyGarageEngine | null>(null);
  const [tab, setTab] = useState<'vehicles' | 'capybara' | 'style'>(initialTab);
  const [previewLoadout, setPreviewLoadout] = useState<CustomizationLoadout>(profile.loadout);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    setPreviewLoadout(profile.loadout);
  }, [profile.loadout]);

  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new CappyGarageEngine(mountRef.current, previewLoadout);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setLoadout(previewLoadout);
  }, [previewLoadout]);

  const activeVehicle = VEHICLES.find((v) => v.id === previewLoadout.vehicleId) || VEHICLES[0];
  const vehicleOwned = profile.unlockedVehicles.includes(activeVehicle.id);

  const handleSelectVehicle = (id: VehicleId) => {
    cappyAudio.playClick();
    const v = VEHICLES.find((x) => x.id === id);
    if (!v) return;
    const next = { ...previewLoadout, vehicleId: id, vehicleColor: v.defaultColor };
    setPreviewLoadout(next);
    if (profile.unlockedVehicles.includes(id)) {
      onEquip({ vehicleId: id, vehicleColor: v.defaultColor });
    }
  };

  const handleBuyVehicle = async (id: VehicleId) => {
    cappyAudio.playClick();
    setBusyKey(`v:${id}`);
    await onPurchase('vehicle', id);
    setBusyKey(null);
  };

  const handleCosmeticClick = async (category: CosmeticCategory, itemId: string, unlocked: boolean) => {
    cappyAudio.playClick();
    const key = `${category}:${itemId}`;
    const patchMap: Record<CosmeticCategory, keyof CustomizationLoadout> = {
      fur: 'furColor',
      hat: 'hat',
      eyewear: 'eyewear',
      outfit: 'outfit',
      pattern: 'vehiclePattern',
      trail: 'trailEffect',
      boost: 'boostEffect',
      decor: 'deckDecor',
    };
    const field = patchMap[category];
    setPreviewLoadout((prev) => ({ ...prev, [field]: itemId }));
    if (unlocked) {
      onEquip({ [field]: itemId } as Partial<CustomizationLoadout>);
    } else {
      setBusyKey(key);
      await onPurchase('cosmetic', key);
      setBusyKey(null);
    }
  };

  const renderCosmeticSection = (title: string, category: CosmeticCategory) => {
    const items = COSMETICS.filter((c) => c.category === category);
    const fieldMap: Record<CosmeticCategory, keyof CustomizationLoadout> = {
      fur: 'furColor',
      hat: 'hat',
      eyewear: 'eyewear',
      outfit: 'outfit',
      pattern: 'vehiclePattern',
      trail: 'trailEffect',
      boost: 'boostEffect',
      decor: 'deckDecor',
    };
    const activeVal = previewLoadout[fieldMap[category]];

    return (
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-[#0c2330]/65">{title}</h3>
        <div className="grid grid-cols-2 gap-2">
          {items.map((item) => {
            const key = `${category}:${item.id}`;
            const unlocked = item.cost === 0 || profile.unlockedCosmetics.includes(key);
            const equipped = activeVal === item.id;
            const lockedByLevel = profile.level < item.unlockLevel;
            const canAfford = profile.coins >= item.cost;

            return (
              <button
                key={key}
                disabled={busyKey === key || (!unlocked && lockedByLevel)}
                onClick={() => handleCosmeticClick(category, item.id, unlocked)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition cursor-pointer ${
                  equipped
                    ? 'border-[#0e7490] bg-[#e0f2fe] text-[#0c2330] font-bold'
                    : 'border-[#0c2330]/12 bg-white text-[#0c2330] hover:bg-[#f0f9ff]'
                } ${!unlocked && lockedByLevel ? 'opacity-55 cursor-not-allowed' : ''}`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {item.swatch && (
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                      style={{ backgroundColor: item.swatch }}
                    />
                  )}
                  <span className="truncate">{item.name}</span>
                </span>
                {equipped ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[#0e7490]" />
                ) : unlocked ? (
                  <span className="shrink-0 text-[11px] text-[#0c2330]/45">Owned</span>
                ) : lockedByLevel ? (
                  <span className="flex items-center gap-0.5 shrink-0 text-[11px] text-[#0c2330]/55">
                    <Lock className="h-3 w-3" /> Lv{item.unlockLevel}
                  </span>
                ) : (
                  <span className={`shrink-0 font-mono-num text-[11px] font-bold ${canAfford ? 'text-[#d97706]' : 'text-rose-600'}`}>
                    {item.cost}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-[#c8eef7] text-[#0c2330]">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 border-b border-[#0c2330]/10 bg-[#fffaf0]/95 px-3 sm:px-5 py-2.5 sm:py-3" style={{ paddingTop: 'calc(var(--safe-top) + 0.625rem)' }}>
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={() => {
              cappyAudio.playClick();
              onBack();
            }}
            className="flex items-center gap-1.5 rounded-xl border border-[#0c2330]/15 bg-white px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm font-semibold hover:bg-[#f0f9ff] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <h1 className="font-display text-lg sm:text-2xl font-extrabold tracking-tight whitespace-nowrap shrink-0">
            Beach Garage
          </h1>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-4 text-xs sm:text-sm font-semibold">
          <span className="font-mono-num text-[#d97706]">{profile.coins.toLocaleString()} Coins</span>
          <span className="text-[#0c2330]/40" aria-hidden="true">·</span>
          <span className="font-mono-num text-[#0e7490]">Lv {profile.level}</span>
        </div>
      </div>

      {/* Main Split: 3D Turntable + Right Customization Drawer */}
      <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[1fr_420px]">
        {/* Left: Live 3D Showcase */}
        <div className="relative min-h-[210px] max-h-[34dvh] lg:min-h-0 lg:max-h-none">
          <div ref={mountRef} className="h-full w-full" />
          <div className="pointer-events-none absolute left-3 top-3 sm:left-5 sm:top-5 rounded-2xl bg-[#fffaf0]/92 px-3 py-2 sm:px-4 sm:py-3 shadow-lg border border-[#0c2330]/10 max-w-[230px] sm:max-w-xs">
            <div className="font-display text-base sm:text-xl font-extrabold">{activeVehicle.name}</div>
            <div className="mt-0.5 hidden sm:block text-xs text-[#0c2330]/65">{activeVehicle.tagline}</div>
            <div className="mt-1.5 sm:mt-3 space-y-1 sm:space-y-1.5">
              {STAT_ROWS.map((row) => {
                const val = activeVehicle.stats[row.key];
                return (
                  <div key={row.key} className="flex items-center gap-2 text-[10px] sm:text-[11px]">
                    <span className="w-20 sm:w-24 font-medium text-[#0c2330]/75">{row.label}</span>
                    <div className="h-1.5 sm:h-2 flex-1 overflow-hidden rounded-full bg-[#0c2330]/12">
                      <div
                        className="h-full rounded-full bg-[#0e7490] transition-all duration-200"
                        style={{ width: `${val * 10}%` }}
                      />
                    </div>
                    <span className="font-mono-num w-4 sm:w-5 text-right font-bold">{val}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pointer-events-none absolute left-3 sm:left-5 cappy-garage-hint text-[11px] sm:text-xs font-medium text-[#0c2330]/65">
            Drag to rotate 3D preview
          </div>
        </div>

        {/* Right: Controls Panel */}
        <div className="flex flex-col border-t lg:border-t-0 lg:border-l border-[#0c2330]/10 bg-[#fffaf0] min-h-0">
          <div className="flex items-center gap-1 border-b border-[#0c2330]/10 p-2">
            {([
              { id: 'vehicles', label: 'Vehicles' },
              { id: 'capybara', label: 'Capybara' },
              { id: 'style', label: 'Style & Effects' },
            ] as const).map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  cappyAudio.playClick();
                  setTab(t.id);
                }}
                className={`flex-1 rounded-lg px-2 sm:px-3 py-2 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-[#0e7490] text-white'
                    : 'text-[#0c2330]/65 hover:bg-[#e0f2fe]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="cappy-scroll cappy-scroll-safe-bottom flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-5">
            {tab === 'vehicles' && (
              <>
                <div className="grid grid-cols-1 gap-2.5">
                  {VEHICLES.map((v) => {
                    const owned = profile.unlockedVehicles.includes(v.id);
                    const equipped = profile.loadout.vehicleId === v.id;
                    const selected = previewLoadout.vehicleId === v.id;
                    const lockedLv = profile.level < v.unlockLevel;
                    return (
                      <div
                        key={v.id}
                        onClick={() => handleSelectVehicle(v.id)}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition cursor-pointer ${
                          selected
                            ? 'border-[#0e7490] bg-[#e0f2fe]'
                            : 'border-[#0c2330]/12 bg-white hover:bg-[#f0f9ff]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-black/15 shrink-0"
                              style={{ backgroundColor: v.defaultColor }}
                            />
                            <span className="font-display text-sm font-bold truncate">{v.name}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#0c2330]/60">
                            SPD {v.stats.topSpeed} · ACC {v.stats.acceleration} · HND {v.stats.handling} · BST {v.stats.boostCapacity}
                          </div>
                        </div>
                        {equipped ? (
                          <span className="text-xs font-bold text-[#0e7490] whitespace-nowrap">Equipped</span>
                        ) : owned ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onEquip({ vehicleId: v.id, vehicleColor: v.defaultColor });
                            }}
                            className="rounded-lg bg-[#0e7490] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0c5e75] cursor-pointer whitespace-nowrap"
                          >
                            Select
                          </button>
                        ) : lockedLv ? (
                          <span className="flex items-center gap-1 text-xs text-[#0c2330]/50 whitespace-nowrap">
                            <Lock className="h-3.5 w-3.5" /> Level {v.unlockLevel}
                          </span>
                        ) : (
                          <button
                            disabled={profile.coins < v.cost || busyKey === `v:${v.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleBuyVehicle(v.id);
                            }}
                            className={`rounded-lg px-3 py-1.5 font-mono-num text-xs font-bold whitespace-nowrap cursor-pointer ${
                              profile.coins >= v.cost
                                ? 'bg-[#f59e0b] text-[#0c2330] hover:bg-[#d97706]'
                                : 'bg-[#0c2330]/10 text-[#0c2330]/40 cursor-not-allowed'
                            }`}
                          >
                            {v.cost} Coins
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {!vehicleOwned && (
                  <div className="rounded-xl bg-[#fef3c7] px-3 py-2 text-xs font-medium text-[#92400e]">
                    Previewing locked vehicle — unlock it with Beach Coins to race!
                  </div>
                )}
              </>
            )}

            {tab === 'capybara' && (
              <>
                {renderCosmeticSection('Fur Color', 'fur')}
                {renderCosmeticSection('Hats & Crowns', 'hat')}
                {renderCosmeticSection('Eyewear', 'eyewear')}
                {renderCosmeticSection('Outfits', 'outfit')}
              </>
            )}

            {tab === 'style' && (
              <>
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#0c2330]/65">Vehicle Color</h3>
                  <div className="grid grid-cols-4 gap-2">
                    {VEHICLE_COLOR_SWATCHES.map((sw) => {
                      const active = previewLoadout.vehicleColor.toLowerCase() === sw.hex.toLowerCase();
                      return (
                        <button
                          key={sw.hex}
                          onClick={() => {
                            cappyAudio.playClick();
                            setPreviewLoadout((p) => ({ ...p, vehicleColor: sw.hex }));
                            onEquip({ vehicleColor: sw.hex });
                          }}
                          className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition cursor-pointer ${
                            active ? 'border-[#0e7490] bg-[#e0f2fe]' : 'border-[#0c2330]/10 bg-white'
                          }`}
                        >
                          <span className="h-6 w-6 rounded-full border border-black/15" style={{ backgroundColor: sw.hex }} />
                          <span className="text-[10px] font-medium truncate max-w-full">{sw.name.split(' ')[0]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                {renderCosmeticSection('Vehicle Pattern', 'pattern')}
                {renderCosmeticSection('Water Trail', 'trail')}
                {renderCosmeticSection('Boost Effect', 'boost')}
                {renderCosmeticSection('Deck Decoration', 'decor')}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
