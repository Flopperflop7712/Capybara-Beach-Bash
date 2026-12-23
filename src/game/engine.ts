import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BOT_NAMES, DEFAULT_LOADOUT, TRACK_MAP, VEHICLE_MAP } from '../../shared/gameData.ts';
import {
  SampledTrack,
  buildSampledTrack,
  evaluateLapProgress,
  evaluateRampHeight,
  findClosestOnTrack,
  getStartGridTransform,
  isPointInShortcut,
  isTrackTInCurrent,
  sampleTrackAt,
  sampleWaveHeight,
} from '../../shared/trackMath.ts';
import { ServerLapUpdate, ServerStanding } from '../services/multiplayer.ts';
import {
  AIDifficulty,
  CustomizationLoadout,
  GameMode,
  RacerStatePacket,
  RaceResultEntry,
  RoomPlayer,
  TrackId,
  VehicleId,
} from '../../shared/types.ts';
import { cappyAudio } from './audio.ts';
import {
  BuiltEnvironment,
  buildTrackEnvironment,
  evaluateTerrainAt,
  getIslandContourRadius,
} from './models/environment.ts';
import { VehicleRig, createVehicle } from './models/vehicles.ts';
import { getSplashDropletTexture } from './textures.ts';

export interface RaceParticipantConfig {
  id: string;
  username: string;
  loadout: CustomizationLoadout;
  isLocal: boolean;
  isBot: boolean;
  botDifficulty?: AIDifficulty;
  slot: number;
}

export interface HudStanding {
  id: string;
  username: string;
  place: number;
  lap: number;
  progress: number;
  finished: boolean;
  finishTimeMs: number | null;
  isLocal: boolean;
  isBot: boolean;
  color: string;
}

export interface MinimapBlip {
  x: number;
  z: number;
  isLocal: boolean;
  color: string;
}

export interface HudSnapshot {
  phase: 'countdown' | 'racing' | 'finished';
  countdownValue: string; // '3', '2', '1', 'GO!', ''
  place: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  elapsedMs: number;
  speedKmh: number;
  boost: number;
  boostMax: number;
  isBoosting: boolean;
  tricks: number;
  orbs: number;
  wrongWay: boolean;
  trickBanner: string;
  standings: HudStanding[];
  minimapBlips: MinimapBlip[];
  trackBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  trackPoints: Array<{ x: number; z: number }>;
}

export interface RaceEngineOptions {
  container: HTMLDivElement;
  trackId: TrackId;
  laps: number;
  mode: GameMode | 'attract';
  participants: RaceParticipantConfig[];
  isHostOrSolo: boolean;
  cameraShake: boolean;
  graphicsQuality: 'low' | 'medium' | 'high';
  onHudUpdate?: (hud: HudSnapshot) => void;
  onEmitState?: (packet: RacerStatePacket) => void;
  onRaceFinished?: (results: RaceResultEntry[]) => void;
  countdownEndsAt?: number | null;
}

interface RacerEntity {
  cfg: RaceParticipantConfig;
  rig: VehicleRig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  steerAngle: number;
  boost: number;
  boostMax: number;
  isBoosting: boolean;
  isDrifting: boolean;
  isAirborne: boolean;
  airSpinAccum: number;
  tricks: number;
  orbs: number;
  boostsUsed: number;
  lap: number;
  checkpoint: number;
  lastT: number;
  lastLapCrossMs: number;
  bestLapMs: number | null;
  progress: number;
  finished: boolean;
  finishTimeMs: number | null;
  stuckTimer: number;
  place: number;
  // Remote interpolation targets
  remoteTarget: RacerStatePacket | null;
  // AI fields
  aiLaneOffset: number;
  aiLaneTimer: number;
  aiMistakeTimer: number;
  aiWobble: number;
}

interface SplashParticle {
  mesh: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

export function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const _camGoal = new THREE.Vector3();
const _camLook = new THREE.Vector3();

export class CappyRaceEngine {
  private opts: RaceEngineOptions;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private sunOffset = new THREE.Vector3(-68, 102, -110);
  private track: SampledTrack;
  private env: BuiltEnvironment;
  private racers: RacerEntity[] = [];
  private particles: SplashParticle[] = [];
  private particlePoolIdx = 0;

  private keys = new Set<string>();
  private touchInput = { accel: false, brake: false, left: false, right: false, jump: false, boost: false };

  private frameId = 0;
  private disposed = false;
  private paused = false;
  private simTime = 0;
  private lastPerfMs = 0;
  private lastHudMs = 0;
  private lastEmitMs = 0;
  private emitSeq = 0;

  private phase: 'countdown' | 'racing' | 'finished' = 'countdown';
  private countdownElapsed = 0;
  private lastCountdownBeep = -1;
  private raceElapsedMs = 0;
  private trickBanner = '';
  private trickBannerTimer = 0;
  private shakeAmp = 0;
  private finishedEmitted = false;
  private camPosCurrent = new THREE.Vector3();
  private camLookCurrent = new THREE.Vector3();

  private trackPoints2D: Array<{ x: number; z: number }> = [];
  private trackBounds = { minX: -100, maxX: 300, minZ: -250, maxZ: 250 };

  private resizeHandler: () => void;
  private resizeObserver: ResizeObserver | null = null;
  private keyDownHandler: (e: KeyboardEvent) => void;
  private keyUpHandler: (e: KeyboardEvent) => void;
  private contextLostHandler: (e: Event) => void;

  constructor(opts: RaceEngineOptions) {
    this.opts = opts;
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(1, opts.container.clientWidth || window.innerWidth);
    const height = Math.max(1, opts.container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && opts.graphicsQuality !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const maxPr = opts.graphicsQuality === 'low' ? 1 : opts.graphicsQuality === 'medium' ? 1.5 : 2;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxPr));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && opts.graphicsQuality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    opts.container.innerHTML = '';
    opts.container.appendChild(this.renderer.domElement);

    const trackDef = TRACK_MAP[opts.trackId] || TRACK_MAP.sunset_shore;
    this.track = buildSampledTrack(trackDef);

    // Precompute minimap coordinates
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.track.samples.length; i += 4) {
      const p = this.track.samples[i].point;
      this.trackPoints2D.push({ x: p.x, z: p.z });
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    this.trackBounds = { minX: minX - 28, maxX: maxX + 28, minZ: minZ - 28, maxZ: maxZ + 28 };

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(trackDef.fogColor, trackDef.fogNear, trackDef.fogFar);
    this.scene.background = new THREE.Color(trackDef.skyHorizonColor);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.36;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.4, 900);

    // Biome-specific directional sunlight & balanced natural exposure grading
    const sunDirOffset = trackDef.id === 'sunset_shore'
      ? new THREE.Vector3(-108, 52, -135)
      : trackDef.hasVolcano
        ? new THREE.Vector3(-82, 68, -135)
        : trackDef.hasPirateDecor
          ? new THREE.Vector3(-88, 76, -118)
          : new THREE.Vector3(-76, 88, -116);
    this.sunOffset.copy(sunDirOffset);
    this.renderer.toneMappingExposure = trackDef.hasIce
      ? 0.8
      : trackDef.hasVolcano
        ? 0.88
        : trackDef.hasPirateDecor
          ? 0.83
          : 0.85;

    const hemiIntensity = trackDef.hasVolcano ? 0.48 : trackDef.hasPirateDecor ? 0.52 : trackDef.hasIce ? 0.55 : 0.6;
    const hemi = new THREE.HemisphereLight(trackDef.hemiSkyColor, trackDef.hemiGroundColor, hemiIntensity);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(trackDef.sunColor, trackDef.sunIntensity);
    sun.position.set(108 + sunDirOffset.x, sunDirOffset.y, sunDirOffset.z);
    sun.target.position.set(108, 0, 0);
    sun.castShadow = !this.isSoftwareGl && opts.graphicsQuality !== 'low';
    const shadowSize = opts.graphicsQuality === 'high' ? 2048 : 1024;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 360;
    sun.shadow.camera.left = -98;
    sun.shadow.camera.right = 98;
    sun.shadow.camera.top = 98;
    sun.shadow.camera.bottom = -98;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.035;
    this.sunLight = sun;
    this.scene.add(sun, sun.target);

    const rim = new THREE.DirectionalLight(
      trackDef.hasVolcano ? '#e07b4f' : trackDef.hasIce ? '#8cc4e8' : '#7ec2c2',
      trackDef.hasPirateDecor ? 0.24 : 0.3
    );
    rim.position.set(185, 52, 195);
    this.scene.add(rim);

    // Restrained filmic highlight bloom (threshold > 1.3 prevents washed-out glare on sand/water/sky)
    if (!this.isSoftwareGl && opts.graphicsQuality !== 'low') {
      const composer = new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        opts.graphicsQuality === 'high' ? 0.055 : 0.04,
        0.28,
        1.32
      );
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      this.composer = composer;
    }

    // Build track scenery scaled to user graphics quality
    this.env = buildTrackEnvironment(this.track, opts.graphicsQuality);
    this.scene.add(this.env.group);

    // Build pooled soft-textured splash/spray/dust/sparkle sprites
    const dropTex = getSplashDropletTexture();
    const poolCount = opts.graphicsQuality === 'low' ? 90 : 150;
    for (let i = 0; i < poolCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: dropTex,
        color: '#e6fbff',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.particles.push({ mesh: sprite, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5, baseScale: 1 });
    }

    // Spawn racers on starting grid
    opts.participants.forEach((p) => {
      const rig = createVehicle(p.loadout);
      const grid = getStartGridTransform(this.track, p.slot);
      rig.group.position.set(grid.x, grid.y, grid.z);
      rig.group.rotation.y = grid.yaw;
      this.scene.add(rig.group);
      const vDef = VEHICLE_MAP[p.loadout.vehicleId] || VEHICLE_MAP.pool_float;
      const startT = findClosestOnTrack(this.track, grid.x, grid.z).t;
      this.racers.push({
        cfg: p,
        rig,
        x: grid.x,
        y: grid.y,
        z: grid.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: grid.yaw,
        pitch: 0,
        roll: 0,
        steerAngle: 0,
        boost: vDef.physics.boostMax * 0.45,
        boostMax: vDef.physics.boostMax,
        isBoosting: false,
        isDrifting: false,
        isAirborne: false,
        airSpinAccum: 0,
        tricks: 0,
        orbs: 0,
        boostsUsed: 0,
        lap: 1,
        checkpoint: 0,
        lastT: startT,
        lastLapCrossMs: 0,
        bestLapMs: null,
        progress: startT - 1,
        finished: false,
        finishTimeMs: null,
        stuckTimer: 0,
        place: p.slot + 1,
        remoteTarget: null,
        aiLaneOffset: ((p.slot % 3) - 1) * 5.2,
        aiLaneTimer: 2 + Math.random() * 3,
        aiMistakeTimer: 4 + Math.random() * 6,
        aiWobble: 0,
      });
    });

    // Initial camera position behind local racer
    const focus = this.getLocalRacer() || this.racers[0];
    if (focus) {
      this.camPosCurrent.set(
        focus.x - Math.sin(focus.yaw) * 14,
        focus.y + 7.5,
        focus.z - Math.cos(focus.yaw) * 14
      );
      this.camLookCurrent.set(focus.x + Math.sin(focus.yaw) * 6, focus.y + 1.5, focus.z + Math.cos(focus.yaw) * 6);
      this.camera.position.copy(this.camPosCurrent);
      this.camera.lookAt(this.camLookCurrent);
    }

    if (opts.mode === 'attract') {
      this.phase = 'racing';
      this.env.setStartLights('green');
    } else {
      this.phase = 'countdown';
      this.env.setStartLights('red1');
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.resizeHandler = () => {
      if (this.disposed) return;
      const w = Math.max(1, this.opts.container.clientWidth || window.innerWidth);
      const h = Math.max(1, this.opts.container.clientHeight || window.innerHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer?.setSize(w, h);
    };
    window.addEventListener('resize', this.resizeHandler);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resizeHandler());
      this.resizeObserver.observe(this.opts.container);
    }

    this.keyDownHandler = (e: KeyboardEvent) => {
      const k = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) {
        e.preventDefault();
      }
      this.keys.add(k);
      if (k === 'KeyR' && this.phase === 'racing') {
        this.recoverLocalRacer();
      }
    };
    this.keyUpHandler = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };
    window.addEventListener('keydown', this.keyDownHandler);
    window.addEventListener('keyup', this.keyUpHandler);

    this.contextLostHandler = (e: Event) => {
      e.preventDefault();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.contextLostHandler);

    this.lastPerfMs = performance.now();
    this.loop();
  }

  public setPaused(p: boolean) {
    this.paused = p;
    if (p) cappyAudio.updateEngine(0, false, false);
  }

  public setTouchInput(input: Partial<typeof this.touchInput>) {
    Object.assign(this.touchInput, input);
  }

  public applyRemoteState(packet: RacerStatePacket) {
    const target = this.racers.find((r) => r.cfg.id === packet.id);
    if (!target || target.cfg.isLocal) return;
    if (target.cfg.isBot && this.opts.isHostOrSolo) return;
    target.remoteTarget = packet;
  }

  public applyServerLapUpdate(update: ServerLapUpdate) {
    const r = this.racers.find((item) => item.cfg.id === update.id);
    if (!r) return;
    const prevLap = r.lap;
    const wasFinished = r.finished;
    if (update.lap >= r.lap || update.finished) {
      r.lap = update.lap;
      r.checkpoint = update.checkpoint;
      r.progress = update.progress;
      r.finished = update.finished;
      if (update.finishTimeMs !== null) r.finishTimeMs = update.finishTimeMs;
      if (update.bestLapMs !== null) r.bestLapMs = update.bestLapMs;
    }
    if (r.cfg.isLocal && this.opts.mode !== 'attract') {
      if (update.finished && !wasFinished) {
        cappyAudio.playVictory();
      } else if (update.lap > prevLap) {
        cappyAudio.playLap();
        this.trickBanner = r.lap === this.opts.laps ? 'Final Lap!' : `Lap ${r.lap}!`;
        this.trickBannerTimer = 1.8;
      }
      this.pushHudIfDue(performance.now() + 100);
    }
  }

  public applyServerStandings(standings: ServerStanding[]) {
    for (const s of standings) {
      const r = this.racers.find((item) => item.cfg.id === s.id);
      if (!r) continue;
      if (s.lap > r.lap) {
        r.lap = s.lap;
        r.checkpoint = 0;
      }
      if (s.finished && !r.finished) {
        r.finished = true;
        r.finishTimeMs = s.finishTimeMs;
        r.progress = this.opts.laps + 1;
      }
      r.place = s.place;
    }
  }

  public syncExternalGo() {
    if (this.phase === 'countdown') {
      this.phase = 'racing';
      this.env.setStartLights('green');
      cappyAudio.playCountdown(true);
    }
  }

  public getLocalRacer(): RacerEntity | undefined {
    return this.racers.find((r) => r.cfg.isLocal);
  }

  public recoverLocalRacer() {
    const r = this.getLocalRacer();
    if (!r) return;
    const closest = findClosestOnTrack(this.track, r.x, r.z);
    r.x = closest.sample.point.x;
    r.z = closest.sample.point.z;
    r.y = 1.2;
    r.vx = 0;
    r.vy = 0;
    r.vz = 0;
    r.yaw = Math.atan2(closest.sample.tangent.x, closest.sample.tangent.z);
    r.stuckTimer = 0;
    cappyAudio.playSplash();
  }

  private spawnParticle(x: number, y: number, z: number, vx: number, vy: number, vz: number, colorHex: string, scale = 1, maxLife = 0.48) {
    const p = this.particles[this.particlePoolIdx];
    this.particlePoolIdx = (this.particlePoolIdx + 1) % this.particles.length;
    p.mesh.position.set(x, y, z);
    p.baseScale = scale * 1.15;
    p.mesh.scale.setScalar(p.baseScale);
    const mat = p.mesh.material as THREE.SpriteMaterial;
    mat.color.set(colorHex);
    mat.opacity = 0.88;
    p.mesh.visible = true;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = 0;
    p.maxLife = maxLife;
  }

  private getTrailColor(effect: string | undefined, idx: number): string {
    if (effect === 'sparkles') return '#fde047';
    if (effect === 'frost') return '#bae6fd';
    if (effect === 'lava') return idx % 2 === 0 ? '#f97316' : '#ef4444';
    if (effect === 'rainbow') {
      const palette = ['#ff6b6b', '#ffd43b', '#4ade80', '#38bdf8', '#c084fc'];
      return palette[idx % palette.length];
    }
    return '#e0f7fa';
  }

  private updateAIControls(r: RacerEntity, dt: number): { throttle: number; steer: number; wantBoost: boolean; wantJump: boolean } {
    const diff = r.cfg.botDifficulty || 'normal';
    const pace = diff === 'easy' ? 0.78 : diff === 'hard' ? 0.99 : 0.9;

    r.aiLaneTimer -= dt;
    if (r.aiLaneTimer <= 0) {
      r.aiLaneTimer = 2.5 + Math.random() * 3.5;
      r.aiLaneOffset = (Math.random() - 0.5) * (this.track.def.trackWidth * 0.52);
    }
    r.aiMistakeTimer -= dt;
    if (r.aiMistakeTimer <= 0) {
      r.aiMistakeTimer = diff === 'easy' ? 3.5 : diff === 'hard' ? 8.5 : 5.5;
      r.aiWobble = (Math.random() - 0.5) * (diff === 'easy' ? 0.45 : diff === 'hard' ? 0.12 : 0.25);
    } else {
      r.aiWobble *= Math.max(0, 1 - dt * 1.4);
    }

    const closest = findClosestOnTrack(this.track, r.x, r.z);
    const lookAheadT = (closest.t + 0.048) % 1;
    const targetSample = sampleTrackAt(this.track, lookAheadT);
    let tx = targetSample.point.x + targetSample.right.x * r.aiLaneOffset;
    let tz = targetSample.point.z + targetSample.right.z * r.aiLaneOffset;

    // Slight dodge away from close obstacles
    for (const ob of this.env.obstacles) {
      const dx = ob.x - r.x;
      const dz = ob.z - r.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 14 && dist > 0.1) {
        const fwdDot = dx * Math.sin(r.yaw) + dz * Math.cos(r.yaw);
        if (fwdDot > 0) {
          tx -= (dx / dist) * 10;
          tz -= (dz / dist) * 10;
        }
      }
    }

    // Opportunistic boost orb steering
    for (const orb of this.env.orbs) {
      if (orb.cooldown > 0) continue;
      const dx = orb.x - r.x;
      const dz = orb.z - r.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 16) {
        const fwdDot = dx * Math.sin(r.yaw) + dz * Math.cos(r.yaw);
        if (fwdDot > 2) {
          tx = orb.x;
          tz = orb.z;
          break;
        }
      }
    }

    const desiredYaw = Math.atan2(tx - r.x, tz - r.z);
    let angleDiff = desiredYaw - r.yaw;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

    const steer = THREE.MathUtils.clamp(angleDiff * 2.1 + r.aiWobble, -1, 1);
    const wantBoost = r.boost > 36 && Math.abs(angleDiff) < 0.25 && !r.isAirborne;
    const speed = Math.hypot(r.vx, r.vz);
    return {
      throttle: pace * (Math.abs(angleDiff) > 0.9 ? 0.72 : 1.0),
      steer,
      wantBoost: wantBoost && speed > 14,
      wantJump: false,
    };
  }

  private stepRacerPhysics(r: RacerEntity, dt: number) {
    const vDef = VEHICLE_MAP[r.cfg.loadout.vehicleId] || VEHICLE_MAP.pool_float;
    const phys = vDef.physics;

    // Remote real players & non-host bots smoothly interpolate
    if ((!r.cfg.isLocal && !r.cfg.isBot) || (r.cfg.isBot && !this.opts.isHostOrSolo)) {
      const t = r.remoteTarget;
      if (t) {
        r.x = THREE.MathUtils.damp(r.x, t.x, 12, dt);
        r.y = THREE.MathUtils.damp(r.y, t.y, 12, dt);
        r.z = THREE.MathUtils.damp(r.z, t.z, 12, dt);
        let dyaw = t.yaw - r.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        r.yaw += dyaw * Math.min(1, dt * 12);
        r.vx = t.vx;
        r.vz = t.vz;
        r.isBoosting = t.isBoosting;
        r.isAirborne = t.isAirborne;
        r.steerAngle = t.steerAngle;
        r.lap = t.lap;
        r.progress = t.progress;
        r.finished = t.finished;
        r.finishTimeMs = t.finishTimeMs;
      }
      r.rig.group.position.set(r.x, r.y, r.z);
      r.rig.group.rotation.y = r.yaw;
      const spd = Math.hypot(r.vx, r.vz) / phys.maxSpeed;
      r.rig.animate(this.simTime, spd, r.steerAngle, r.isAirborne, r.isBoosting, r.finished);
      return;
    }

    let throttle = 0;
    let steer = 0;
    let wantJump = false;
    let wantBoost = false;

    const canDrive = this.phase === 'racing' && !r.finished;
    if (canDrive) {
      if (r.cfg.isLocal && this.opts.mode !== 'attract') {
        const up = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.accel;
        const down = this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchInput.brake;
        const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left;
        const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right;
        wantJump = this.keys.has('Space') || this.touchInput.jump;
        wantBoost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchInput.boost;
        throttle = (up ? 1 : 0) - (down ? 0.65 : 0);
        steer = (left ? 1 : 0) - (right ? 1 : 0);
      } else {
        const ai = this.updateAIControls(r, dt);
        throttle = ai.throttle;
        steer = ai.steer;
        wantBoost = ai.wantBoost;
        wantJump = ai.wantJump;
      }
    }

    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, steer, 10, dt);

    // Steering with turning momentum
    const speedMag = Math.hypot(r.vx, r.vz);
    const turnScale = Math.min(1, 0.38 + speedMag / 16);
    const iceSlip = this.track.def.surfaceFriction;
    r.yaw += steer * phys.turnRate * turnScale * (0.72 + iceSlip * 0.28) * dt;

    const fwdX = Math.sin(r.yaw);
    const fwdZ = Math.cos(r.yaw);
    const rightX = Math.cos(r.yaw);
    const rightZ = -Math.sin(r.yaw);

    // Boost logic
    const wasBoosting = r.isBoosting;
    if (canDrive && wantBoost && r.boost > (r.isBoosting ? 2 : 12)) {
      r.isBoosting = true;
      r.boost = Math.max(0, r.boost - dt * 32);
      if (!wasBoosting && r.cfg.isLocal && this.opts.mode !== 'attract') {
        r.boostsUsed += 1;
        cappyAudio.playBoost();
        this.shakeAmp = Math.max(this.shakeAmp, 0.22);
      }
    } else {
      r.isBoosting = false;
      // Gentle passive trickle refill while moving
      if (canDrive && speedMag > 10) {
        r.boost = Math.min(r.boostMax, r.boost + dt * 4.5);
      }
    }

    // Forward acceleration & drag
    const targetMax = phys.maxSpeed * (r.isBoosting ? phys.boostMultiplier : 1.0);
    const accelForce = phys.accel * (r.isBoosting ? 1.65 : 1.0) * throttle;
    r.vx += fwdX * accelForce * dt;
    r.vz += fwdZ * accelForce * dt;

    // Arcade lateral grip / drifting (lower on Frozen Lagoon for slick ice drifts!)
    const fwdVel = r.vx * fwdX + r.vz * fwdZ;
    const latVel = r.vx * rightX + r.vz * rightZ;
    r.isDrifting = Math.abs(latVel) > 5.5 && speedMag > 14 && !r.isAirborne;
    if (r.isDrifting) {
      r.boost = Math.min(r.boostMax, r.boost + dt * 11);
    }
    const grip = Math.exp(-5.4 * iceSlip * dt);
    const newLatVel = latVel * grip;
    const dragFactor = Math.exp(-phys.drag * dt);
    let newFwdVel = fwdVel * dragFactor;
    newFwdVel = THREE.MathUtils.clamp(newFwdVel, -targetMax * 0.42, targetMax);

    r.vx = fwdX * newFwdVel + rightX * newLatVel;
    r.vz = fwdZ * newFwdVel + rightZ * newLatVel;

    // Track spline lookup for currents, boundaries, checkpoints
    const closest = findClosestOnTrack(this.track, r.x, r.z);
    for (const cur of this.track.def.currents) {
      if (isTrackTInCurrent(closest.t, cur.tStart, cur.tEnd)) {
        r.vx += (closest.sample.tangent.x * cur.force + closest.sample.right.x * cur.sideForce) * dt;
        r.vz += (closest.sample.tangent.z * cur.force + closest.sample.right.z * cur.sideForce) * dt;
      }
    }

    // Move horizontally
    r.x += r.vx * dt;
    r.z += r.vz * dt;

    // Evaluate sculpted sandy beach & island terrain collision (single source of truth with rendered meshes)
    let terrain = evaluateTerrainAt(this.env.landmasses, r.x, r.z);

    // Prevent driving through steep dunes/cliffs/island cores — push smoothly outward & slide along contour normal
    if (terrain.isWall && terrain.landmass) {
      const lm = terrain.landmass;
      const dx = r.x - lm.x;
      const dz = r.z - lm.z;
      const angle = Math.atan2(dz, dx);
      const wallR = getIslandContourRadius(lm, angle) * lm.solidInnerFrac + 1.25;
      const dist = Math.hypot(dx, dz) || 0.001;
      const nx = dx / dist;
      const nz = dz / dist;
      r.x = lm.x + nx * wallR;
      r.z = lm.z + nz * wallR;
      const vn = r.vx * nx + r.vz * nz;
      if (vn < 0) {
        r.vx -= nx * vn * 1.28;
        r.vz -= nz * vn * 1.28;
        if (Math.abs(vn) > 6 && r.cfg.isLocal && this.opts.mode !== 'attract') {
          cappyAudio.playBump();
          this.shakeAmp = Math.max(this.shakeAmp, Math.min(0.28, Math.abs(vn) * 0.015));
        }
      }
      terrain = evaluateTerrainAt(this.env.landmasses, r.x, r.z);
    }

    // Solid environment prop colliders (central bluff/volcano/ice spires, shipwreck hull, etc.)
    for (const prop of this.env.solidProps) {
      const dx = r.x - prop.x;
      const dz = r.z - prop.z;
      const minDist = prop.radius + 1.55;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dx / dist;
        const nz = dz / dist;
        r.x = prop.x + nx * minDist;
        r.z = prop.z + nz * minDist;
        const vn = r.vx * nx + r.vz * nz;
        if (vn < 0) {
          r.vx -= nx * vn * 1.32;
          r.vz -= nz * vn * 1.32;
        }
        if (r.cfg.isLocal && this.opts.mode !== 'attract') {
          cappyAudio.playBump();
          this.shakeAmp = Math.max(this.shakeAmp, 0.24);
        }
        terrain = evaluateTerrainAt(this.env.landmasses, r.x, r.z);
      }
    }

    // Mild realistic sand resistance on wet/dry sandy beaches (while keeping shorelines fun & skimmable!)
    if (!r.isAirborne && terrain.onLand) {
      const sandDrag = terrain.surface === 'dry_sand' ? 0.65 : 0.28;
      const sFactor = Math.exp(-sandDrag * dt);
      r.vx *= sFactor;
      r.vz *= sFactor;
    }

    // Wave buoyancy, solid beach elevation & Ramp launch physics
    const waveY = sampleWaveHeight(this.track.def, r.x, r.z, this.simTime);
    const ramp = evaluateRampHeight(this.track, r.x, r.z);
    const terrainFloor = terrain.onLand ? terrain.height : -99;
    const surfaceY = Math.max(waveY, ramp.onRamp ? ramp.height : -99, terrainFloor);

    if (!r.isAirborne) {
      if (canDrive && wantJump && r.y <= surfaceY + 0.55) {
        r.vy = phys.jumpImpulse;
        r.isAirborne = true;
        if (r.cfg.isLocal && this.opts.mode !== 'attract') cappyAudio.playSplash();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          this.spawnParticle(r.x, surfaceY + 0.25, r.z, Math.cos(a) * 4.5, 3.8 + Math.random() * 2.5, Math.sin(a) * 4.5, '#f0fdff', 1.15, 0.45);
        }
      } else if (ramp.onRamp && fwdVel > 15 && ramp.height > 1.8) {
        r.vy = Math.max(10.5, fwdVel * 0.36);
        r.isAirborne = true;
        if (r.cfg.isLocal && this.opts.mode !== 'attract') cappyAudio.playSplash();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          this.spawnParticle(r.x, ramp.height + 0.2, r.z, Math.cos(a) * 4.0, 3.2 + Math.random() * 2.2, Math.sin(a) * 4.0, '#fef08a', 1.05, 0.42);
        }
      } else {
        const targetY = surfaceY + 0.14;
        const dampedY = THREE.MathUtils.damp(r.y, targetY, terrain.onLand ? 20 : 14, dt);
        r.y = terrain.onLand ? Math.max(targetY, dampedY) : dampedY;
        r.vy = 0;
      }
    }

    if (r.isAirborne) {
      r.vy -= 26 * dt;
      r.y += r.vy * dt;
      if (Math.abs(steer) > 0.35 || wantBoost) {
        r.airSpinAccum += Math.abs(steer) * dt * 4.5 + (wantBoost ? dt * 2.2 : 0);
      }
      if (r.y <= surfaceY + 0.14 && r.vy <= 0) {
        r.y = surfaceY + 0.14;
        r.vy = 0;
        r.isAirborne = false;
        if (r.airSpinAccum >= 1.2) {
          r.tricks += 1;
          r.boost = Math.min(r.boostMax, r.boost + 24);
          if (r.cfg.isLocal && this.opts.mode !== 'attract') {
            this.trickBanner = 'Splash Trick! +Boost';
            this.trickBannerTimer = 1.6;
            cappyAudio.playTrick();
          }
        }
        r.airSpinAccum = 0;
        // Dramatic landing splash / sand burst!
        const landColor = terrain.onLand && terrain.surface !== 'water' ? '#e8c488' : '#e6fbff';
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          const spd = 4.2 + Math.random() * 4.5;
          this.spawnParticle(r.x, r.y + 0.2, r.z, Math.cos(a) * spd, 3.8 + Math.random() * 4.2, Math.sin(a) * spd, landColor, 1.35 + Math.random() * 0.45, 0.56);
        }
      }
    }

    // Soft boundary guard keeping racers inside the scenic lagoon circuit (allowing shortcuts!)
    const postClosest = findClosestOnTrack(this.track, r.x, r.z);
    const inShortcut = isPointInShortcut(this.track, r.x, r.z);
    const maxLat = this.track.def.trackWidth * 0.5 + 1.0;
    if (!inShortcut && Math.abs(postClosest.lateralDist) > maxLat) {
      const sign = Math.sign(postClosest.lateralDist);
      const excess = Math.abs(postClosest.lateralDist) - maxLat;
      r.x -= postClosest.sample.right.x * sign * excess * 0.85;
      r.z -= postClosest.sample.right.z * sign * excess * 0.85;
      const pushOut = r.vx * postClosest.sample.right.x + r.vz * postClosest.sample.right.z;
      if (pushOut * sign > 0) {
        r.vx -= postClosest.sample.right.x * pushOut * 1.15;
        r.vz -= postClosest.sample.right.z * pushOut * 1.15;
      }
      // Re-clamp elevation if boundary guard slid racer over a shoreline
      const postTerrain = evaluateTerrainAt(this.env.landmasses, r.x, r.z);
      if (postTerrain.onLand && r.y < postTerrain.height + 0.14) {
        r.y = postTerrain.height + 0.14;
      }
    }

    // Obstacle collisions
    for (const ob of this.env.obstacles) {
      const dx = r.x - ob.x;
      const dz = r.z - ob.z;
      const minDist = ob.def.radius + 1.45;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && r.y < 2.8) {
        const dist = Math.sqrt(distSq) || 0.01;
        const nx = dx / dist;
        const nz = dz / dist;
        r.x = ob.x + nx * minDist;
        r.z = ob.z + nz * minDist;
        r.vx = r.vx * 0.45 + nx * 13;
        r.vz = r.vz * 0.45 + nz * 13;
        if (r.cfg.isLocal && this.opts.mode !== 'attract') {
          cappyAudio.playBump();
          this.shakeAmp = Math.max(this.shakeAmp, 0.32);
        }
      }
    }

    // Boost orb pickups
    for (const orb of this.env.orbs) {
      if (orb.cooldown > 0) continue;
      const d = Math.hypot(r.x - orb.x, r.z - orb.z);
      if (d < 3.4) {
        orb.cooldown = 7.0;
        orb.mesh.visible = false;
        r.boost = Math.min(r.boostMax, r.boost + 34);
        r.orbs += 1;
        if (r.cfg.isLocal && this.opts.mode !== 'attract') {
          cappyAudio.playOrb();
        }
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          this.spawnParticle(orb.x, orb.y, orb.z, Math.cos(a) * 4, 2.5, Math.sin(a) * 4, '#22d3ee', 0.9, 0.4);
        }
      }
    }

    // Auto stuck recovery
    if (canDrive && throttle > 0.2 && speedMag < 2.2) {
      r.stuckTimer += dt;
      if (r.stuckTimer > 3.2) {
        r.x = postClosest.sample.point.x;
        r.z = postClosest.sample.point.z;
        r.yaw = Math.atan2(postClosest.sample.tangent.x, postClosest.sample.tangent.z);
        r.stuckTimer = 0;
      }
    } else {
      r.stuckTimer = 0;
    }

    // Shared ordered-checkpoint & forward finish-line crossing lap tracking
    if (this.phase === 'racing' && !r.finished) {
      const event = evaluateLapProgress(
        r,
        postClosest.t,
        this.track.numCheckpoints,
        this.raceElapsedMs,
        this.opts.laps,
        8000,
        this.opts.mode === 'attract'
      );
      if (event === 'finished' && r.cfg.isLocal) {
        cappyAudio.playVictory();
        this.pushHudIfDue(performance.now() + 100);
      } else if (event === 'lap' && r.cfg.isLocal && this.opts.mode !== 'attract') {
        cappyAudio.playLap();
        this.trickBanner = r.lap === this.opts.laps ? 'Final Lap!' : `Lap ${r.lap}!`;
        this.trickBannerTimer = 1.8;
        this.pushHudIfDue(performance.now() + 100);
      }
    }

    // Water spray, sand dust, boost sparkles & carving side roostertails
    if (!r.isAirborne && speedMag > 6) {
      const onDrySand = terrain.onLand && terrain.surface !== 'wet_sand';
      if (Math.random() < (r.isBoosting ? 0.95 : 0.6)) {
        const trailColor = r.isBoosting
          ? '#fde047'
          : onDrySand
            ? '#e8c488'
            : this.getTrailColor(r.cfg.loadout.trailEffect, this.particlePoolIdx);
        const backX = r.x - fwdX * 1.55 + (Math.random() - 0.5) * 1.3;
        const backZ = r.z - fwdZ * 1.55 + (Math.random() - 0.5) * 1.3;
        this.spawnParticle(
          backX,
          r.y + 0.28,
          backZ,
          -fwdX * 2.2 + (Math.random() - 0.5) * 2.8,
          1.6 + Math.random() * 2.4,
          -fwdZ * 2.2 + (Math.random() - 0.5) * 2.8,
          trailColor,
          r.isBoosting ? 1.35 : onDrySand ? 0.95 : 0.92,
          0.46
        );
      }
      // Dynamic side-spray roostertails when turning/drifting hard!
      if ((Math.abs(r.steerAngle) > 0.35 || r.isDrifting) && speedMag > 12 && Math.random() < 0.72) {
        const outSign = r.steerAngle >= 0 ? -1 : 1;
        this.spawnParticle(
          r.x + rightX * outSign * 1.35,
          r.y + 0.25,
          r.z + rightZ * outSign * 1.35,
          rightX * outSign * (4.2 + Math.random() * 2.8),
          2.6 + Math.random() * 2.5,
          rightZ * outSign * (4.2 + Math.random() * 2.8),
          onDrySand ? '#ecd09b' : '#f0fdff',
          1.12,
          0.44
        );
      }
    }

    // Visual update + grounded drop shadow disc gliding cleanly beneath jumps
    r.rig.shadowDisc.position.y = surfaceY - r.y + 0.08;
    r.rig.group.position.set(r.x, r.y, r.z);
    r.rig.group.rotation.y = r.yaw + (r.isAirborne ? r.airSpinAccum * 1.2 : 0);
    r.rig.animate(this.simTime, speedMag / phys.maxSpeed, r.steerAngle, r.isAirborne, r.isBoosting, r.finished);
  }

  private resolveRacerCollisions() {
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        const a = this.racers[i];
        const b = this.racers[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minDist = 2.65;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDist * minDist && Math.abs(a.y - b.y) < 1.8) {
          const d = Math.sqrt(dSq) || 0.01;
          const nx = dx / d;
          const nz = dz / d;
          const overlap = (minDist - d) * 0.52;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;
          const impulse = 5.5;
          a.vx -= nx * impulse;
          a.vz -= nz * impulse;
          b.vx += nx * impulse;
          b.vz += nz * impulse;
          if ((a.cfg.isLocal || b.cfg.isLocal) && this.opts.mode !== 'attract') {
            cappyAudio.playBump();
            this.shakeAmp = Math.max(this.shakeAmp, 0.16);
          }
        }
      }
    }
  }

  private updateStandingsAndCheckFinish() {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((r, idx) => {
      r.place = idx + 1;
    });

    const local = this.getLocalRacer();
    if (local && local.finished && !this.finishedEmitted && this.opts.mode !== 'attract') {
      this.finishedEmitted = true;
      this.phase = 'finished';
      if (this.opts.onRaceFinished) {
        const results: RaceResultEntry[] = sorted.map((r) => ({
          playerId: r.cfg.id,
          username: r.cfg.username,
          vehicleId: r.cfg.loadout.vehicleId,
          isBot: r.cfg.isBot,
          place: r.place,
          finishTimeMs:
            r.finishTimeMs ??
            Math.round(this.raceElapsedMs + Math.max(0.15, local.progress - r.progress) * 28000),
          bestLapMs: r.bestLapMs,
          tricks: r.tricks,
          orbs: r.orbs,
          coinsEarned: 0,
          xpEarned: 0,
        }));
        this.opts.onRaceFinished(results);
      }
    }
  }

  private updateCamera(dt: number) {
    const focus = this.getLocalRacer() || this.racers[0];
    if (!focus) return;

    if (this.opts.mode === 'attract') {
      const orbit = this.simTime * 0.22;
      _camGoal.set(focus.x + Math.cos(orbit) * 24, focus.y + 10.8, focus.z + Math.sin(orbit) * 24);
      _camLook.set(focus.x, focus.y + 1.9, focus.z);
    } else if (focus.finished) {
      const orbit = this.simTime * 0.9;
      _camGoal.set(focus.x + Math.cos(orbit) * 10.5, focus.y + 4.8, focus.z + Math.sin(orbit) * 10.5);
      _camLook.set(focus.x, focus.y + 1.6, focus.z);
    } else {
      const spd = Math.min(1, Math.hypot(focus.vx, focus.vz) / 38);
      const dist = (focus.isBoosting ? 15.6 : 12.6) + spd * 1.1;
      const height = focus.isAirborne ? 7.9 : 6.1 + spd * 0.35;
      const sideLead = focus.steerAngle * 2.2;
      const rightX = Math.cos(focus.yaw);
      const rightZ = -Math.sin(focus.yaw);
      _camGoal.set(
        focus.x - Math.sin(focus.yaw) * dist - rightX * sideLead * 0.45,
        focus.y + height,
        focus.z - Math.cos(focus.yaw) * dist - rightZ * sideLead * 0.45
      );
      _camLook.set(
        focus.x + Math.sin(focus.yaw) * 8.2 + rightX * sideLead * 0.9,
        focus.y + 1.65,
        focus.z + Math.cos(focus.yaw) * 8.2 + rightZ * sideLead * 0.9
      );
    }

    this.camPosCurrent.x = THREE.MathUtils.damp(this.camPosCurrent.x, _camGoal.x, 7.2, dt);
    this.camPosCurrent.y = THREE.MathUtils.damp(this.camPosCurrent.y, _camGoal.y, 6.2, dt);
    this.camPosCurrent.z = THREE.MathUtils.damp(this.camPosCurrent.z, _camGoal.z, 7.2, dt);

    this.camLookCurrent.x = THREE.MathUtils.damp(this.camLookCurrent.x, _camLook.x, 10.5, dt);
    this.camLookCurrent.y = THREE.MathUtils.damp(this.camLookCurrent.y, _camLook.y, 9, dt);
    this.camLookCurrent.z = THREE.MathUtils.damp(this.camLookCurrent.z, _camLook.z, 10.5, dt);

    // Guarantee chase camera stays cleanly above beaches, dunes & ocean waves
    const camTerrain = evaluateTerrainAt(this.env.landmasses, this.camPosCurrent.x, this.camPosCurrent.z);
    const minCamY = (camTerrain.onLand ? camTerrain.height : sampleWaveHeight(this.track.def, this.camPosCurrent.x, this.camPosCurrent.z, this.simTime)) + 2.6;
    if (this.camPosCurrent.y < minCamY) {
      this.camPosCurrent.y = THREE.MathUtils.damp(this.camPosCurrent.y, minCamY, 18, dt);
    }

    // Track biome-aligned sun shadow frustum smoothly around the focus racer
    this.sunLight.target.position.set(focus.x, 0, focus.z);
    this.sunLight.position.set(
      focus.x + this.sunOffset.x,
      this.sunOffset.y,
      focus.z + this.sunOffset.z
    );
    this.sunLight.target.updateMatrixWorld();

    this.camera.position.copy(this.camPosCurrent);
    if (this.opts.cameraShake && this.shakeAmp > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmp;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmp;
      this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.4);
    }
    this.camera.lookAt(this.camLookCurrent);

    // Subtle cinematic banking roll during high-speed cornering/drifting
    if (this.opts.mode !== 'attract' && !focus.finished) {
      this.camera.rotation.z += focus.steerAngle * 0.025;
    }

    const spdNorm = Math.min(1, Math.hypot(focus.vx, focus.vz) / 38);
    const targetFov = focus.isBoosting ? 76 : focus.isAirborne ? 69 : 61 + spdNorm * 5.5;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  private emitPacketsIfDue(nowMs: number) {
    if (!this.opts.onEmitState || nowMs - this.lastEmitMs < 52) return;
    this.lastEmitMs = nowMs;
    this.emitSeq++;
    for (const r of this.racers) {
      const shouldEmit = r.cfg.isLocal || (r.cfg.isBot && this.opts.isHostOrSolo);
      if (!shouldEmit) continue;
      this.opts.onEmitState({
        id: r.cfg.id,
        x: r.x,
        y: r.y,
        z: r.z,
        vx: r.vx,
        vy: r.vy,
        vz: r.vz,
        yaw: r.yaw,
        pitch: r.pitch,
        roll: r.roll,
        speed: Math.hypot(r.vx, r.vz),
        boost: r.boost,
        isBoosting: r.isBoosting,
        isDrifting: r.isDrifting,
        isAirborne: r.isAirborne,
        steerAngle: r.steerAngle,
        lap: r.lap,
        checkpoint: r.checkpoint,
        progress: r.progress,
        finished: r.finished,
        finishTimeMs: r.finishTimeMs,
        tricks: r.tricks,
        orbs: r.orbs,
        seq: this.emitSeq,
        ts: Date.now(),
      });
    }
  }

  private pushHudIfDue(nowMs: number) {
    if (!this.opts.onHudUpdate || nowMs - this.lastHudMs < 75) return;
    this.lastHudMs = nowMs;
    const local = this.getLocalRacer() || this.racers[0];
    if (!local) return;

    const closest = findClosestOnTrack(this.track, local.x, local.z);
    const headingDot =
      Math.sin(local.yaw) * closest.sample.tangent.x + Math.cos(local.yaw) * closest.sample.tangent.z;
    const wrongWay = this.phase === 'racing' && headingDot < -0.55 && Math.hypot(local.vx, local.vz) > 4;

    let cdVal = '';
    if (this.phase === 'countdown') {
      if (this.countdownElapsed < 1.0) cdVal = '3';
      else if (this.countdownElapsed < 2.0) cdVal = '2';
      else if (this.countdownElapsed < 3.0) cdVal = '1';
      else cdVal = 'GO!';
    } else if (this.raceElapsedMs < 700) {
      cdVal = 'GO!';
    }

    const sorted = [...this.racers].sort((a, b) => a.place - b.place);
    this.opts.onHudUpdate({
      phase: this.phase,
      countdownValue: cdVal,
      place: local.place,
      totalRacers: this.racers.length,
      lap: Math.min(local.lap, this.opts.laps),
      totalLaps: this.opts.laps,
      elapsedMs: this.raceElapsedMs,
      speedKmh: Math.round(Math.hypot(local.vx, local.vz) * 2.4),
      boost: local.boost,
      boostMax: local.boostMax,
      isBoosting: local.isBoosting,
      tricks: local.tricks,
      orbs: local.orbs,
      wrongWay,
      trickBanner: this.trickBannerTimer > 0 ? this.trickBanner : '',
      standings: sorted.map((r) => ({
        id: r.cfg.id,
        username: r.cfg.username,
        place: r.place,
        lap: Math.min(r.lap, this.opts.laps),
        progress: r.progress,
        finished: r.finished,
        finishTimeMs: r.finishTimeMs,
        isLocal: r.cfg.isLocal,
        isBot: r.cfg.isBot,
        color: r.cfg.loadout.vehicleColor,
      })),
      minimapBlips: this.racers.map((r) => ({
        x: r.x,
        z: r.z,
        isLocal: r.cfg.isLocal,
        color: r.cfg.isLocal ? '#ff4d2d' : r.cfg.loadout.vehicleColor,
      })),
      trackBounds: this.trackBounds,
      trackPoints: this.trackPoints2D,
    });
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private loop = () => {
    if (this.disposed) return;
    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastPerfMs) / 1000));
    this.lastPerfMs = nowMs;

    if (!this.paused) {
      this.simTime += dt;
      this.env.update(this.simTime, dt);

      if (this.phase === 'countdown') {
        this.countdownElapsed += dt;
        const step = Math.floor(this.countdownElapsed);
        if (step !== this.lastCountdownBeep && step <= 3) {
          this.lastCountdownBeep = step;
          if (step === 0) this.env.setStartLights('red1');
          if (step === 1) this.env.setStartLights('red2');
          if (step === 2) this.env.setStartLights('red3');
          if (this.opts.mode !== 'attract') {
            cappyAudio.playCountdown(step === 3);
          }
        }
        if (this.countdownElapsed >= 3.2) {
          this.phase = 'racing';
          this.env.setStartLights('green');
        }
      } else if (this.phase === 'racing') {
        this.raceElapsedMs += dt * 1000;
      }

      if (this.trickBannerTimer > 0) this.trickBannerTimer = Math.max(0, this.trickBannerTimer - dt);

      for (const r of this.racers) {
        this.stepRacerPhysics(r, dt);
      }
      this.resolveRacerCollisions();
      this.updateStandingsAndCheckFinish();

      // Update pooled soft sprite particles (smooth expand + alpha fade!)
      for (const p of this.particles) {
        if (!p.mesh.visible) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.mesh.visible = false;
          continue;
        }
        p.vy -= 12 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        const progress = p.life / p.maxLife;
        const frac = 1 - progress;
        p.mesh.scale.setScalar(p.baseScale * (0.6 + progress * 1.25));
        (p.mesh.material as THREE.SpriteMaterial).opacity = frac * 0.85;
      }

      this.updateCamera(dt);

      const local = this.getLocalRacer();
      if (local && this.opts.mode !== 'attract') {
        cappyAudio.updateEngine(Math.hypot(local.vx, local.vz) / 38, local.isBoosting, this.phase === 'racing' && !local.finished);
      }

      this.emitPacketsIfDue(nowMs);
      this.pushHudIfDue(nowMs);
    }

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (this.isSoftwareGl) {
      this.afterDraw(this.loop);
    } else {
      this.frameId = requestAnimationFrame(this.loop);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.resizeHandler);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('keydown', this.keyDownHandler);
    window.removeEventListener('keyup', this.keyUpHandler);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.contextLostHandler);
    cappyAudio.updateEngine(0, false, false);
    this.composer?.dispose();
    this.renderer.dispose();
  }
}

export function buildAttractParticipants(): RaceParticipantConfig[] {
  const vList: VehicleId[] = ['pool_float', 'rubber_duck', 'jet_ski', 'flamingo', 'shark', 'pirate_ship'];
  const colors = ['#ff6b6b', '#ffd43b', '#00bcd4', '#ff70a6', '#5c7cfa', '#8d5524'];
  return vList.map((vId, idx) => ({
    id: `attract_${idx}`,
    username: BOT_NAMES[idx],
    loadout: {
      ...DEFAULT_LOADOUT,
      vehicleId: vId,
      vehicleColor: colors[idx],
      hat: idx % 2 === 0 ? 'beach_hat' : idx === 3 ? 'crown' : 'pirate_hat',
      eyewear: idx % 2 === 0 ? 'sunglasses' : 'aviators',
    },
    isLocal: idx === 0,
    isBot: true,
    botDifficulty: 'normal',
    slot: idx,
  }));
}

export function roomPlayersToParticipants(
  players: RoomPlayer[],
  localId: string
): RaceParticipantConfig[] {
  return players.map((p) => ({
    id: p.id,
    username: p.username,
    loadout: p.loadout,
    isLocal: p.id === localId,
    isBot: p.isBot,
    botDifficulty: p.botDifficulty,
    slot: p.slot,
  }));
}
