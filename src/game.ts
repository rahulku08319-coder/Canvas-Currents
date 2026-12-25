import * as THREE from 'three';
import EventEmitter from 'eventemitter3';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AudioEngine } from './audio';
import { OrigamiDragon } from './dragon';
import { DriftingLotusManager, DriftingLotusWallSeg } from './driftingLotus';
import { OrigamiKraken } from './kraken';
import { LanternWallSeg, PaperLanternFloatManager } from './lanternFloats';
import { LevelConfig, TOTAL_LEVELS, getLevelConfig } from './levels';
import { WatercolorParticles } from './particles';
import { PlatformStorage } from './platform';
import {
  HARBORS,
  INK_TOKEN_SPOTS,
  KRAKEN_BEND_SPOTS,
  WATERFALLS,
  getBankNormal,
  getRiverBaseFlow,
  getRiverSignedDistance,
} from './river';
import { PaperShrineEntity, PaperShrineManager } from './shrines';
import { SumiStampManager } from './stamps';
import { OrigamiSwan, SwanBoatSample } from './swan';
import {
  BOAT_ARCHETYPES,
  BOAT_SKINS,
  BoatKind,
  BoatSkin,
  FoldPowerMode,
  FoldSurgeTier,
  GameHandle,
  GameScreen,
  GameStateSnapshot,
  SUMIE_STAMPS,
  SumiStampId,
  TIDE_PHASES,
} from './types';
import { applyOrigamiRimShader } from './textures';
import { WaterLilyManager } from './waterLilies';
import { WatercolorWorld } from './world';
import { getUiStrings } from './i18n';
import { REWARD_IDS, ytPlayables } from './ytPlayables';

interface WallPoint {
  x: number;
  z: number;
}

interface InkWall {
  id: number;
  points: WallPoint[];
  age: number;
  maxAge: number;
  drawing: boolean;
  mesh: THREE.Mesh;
  baseMesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseMaterial: THREE.MeshBasicMaterial;
  expireSoundPlayed: boolean;
}

interface InkTokenEntity {
  id: number;
  spotIndex: number;
  x: number;
  z: number;
  radius: number;
  mesh: THREE.Group;
  phase: number;
}

interface BoatEntity {
  id: number;
  convoyId: number;
  kind: BoatKind;
  isGolden: boolean;
  mesh: THREE.Group;
  boatModel: THREE.Group;
  planeModel: THREE.Group | null;
  goldHalo: THREE.Mesh | null;
  shieldOverlay: THREE.Group | null;
  reinforcedOverlay: THREE.Group | null;
  speedOverlay: THREE.Group | null;
  targetRing: THREE.Mesh;
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  mass: number;
  baseSpeed: number;
  radius: number;
  points: number;
  drag: number;
  turnRate: number;
  wallBounce: number;
  wakeScale: number;
  bobPhase: number;
  wakeTimer: number;
  rippleTimer: number;
  sparkleTimer: number;
  bankAngle: number;
  pitchAngle: number;
  spinVelocity: number;
  spinOffset: number;
  hopY: number;
  hopVy: number;
  slapCooldown: number;
  wallSplashCooldown: number;
  whirlpoolBlockVfxTimer: number;
  whirlpoolPullAudioCooldown: number;
  dragonNearPass: boolean;
  dragonHitCooldown: number;
  dragonRewardCooldown: number;
  /** Origami folding power state */
  isPlane: boolean;
  planeTimer: number;
  flightY: number;
  hasShield: boolean;
  shieldInvulnTimer: number;
  /** Paper Shrine waypoint upgrades */
  reinforcedArmor: number;
  isSpeedSkiff: boolean;
  shrineUpgradeCooldown: number;
  /** Sumi-e Calligraphy Stamp temporary buffs */
  stampWindTimer: number;
  stampTortoiseTimer: number;
  stampLotusTimer: number;
  /** 3D origami fold transition animation */
  foldAnimTimer: number;
  foldAnimDuration: number;
  foldAnimSwapped: boolean;
  foldTargetForm: 'boat' | 'plane' | 'shield';
  alive: boolean;
  dying: 'none' | 'waterfall' | 'whirlpool' | 'saved';
  dyingTimer: number;
}

export interface GameEvents {
  stateChange: [GameStateSnapshot];
  callout: [{ title: string; subtitle?: string; tone?: 'gold' | 'ink' | 'warn' | 'storm' | 'kraken' | 'sakura' | 'jade' }];
  skinUnlocked: [{ skinId: string; skinName: string }];
  stampUnlocked: [{ stampId: SumiStampId; stampName: string }];
  levelComplete: [
    {
      level: number;
      nextLevel: number;
      levelName: string;
      boatsSaved: number;
      score: number;
      convoySplits: number;
      livesRemaining: number;
      maxLost: number;
      newlyUnlocked: string[];
      isFinalLevel: boolean;
      canDoubleScore: boolean;
    },
  ];
  gameOver: [
    {
      level: number;
      boatsSaved: number;
      score: number;
      convoySplits: number;
      isNewBest: boolean;
      newlyUnlocked: string[];
      canRevive: boolean;
    },
  ];
  pauseChange: [{ paused: boolean; bySystem: boolean }];
}

const MAX_INK = 200;
const INK_COST_PER_UNIT = 2.2;
const WALL_LIFETIME = 5.5;
const WALL_WARN_WINDOW = 1.65;
const WALL_FADE_WINDOW = 1.15;
const TIDE_HORN_LEAD = 2.2;
const TIDE_SHIFT_SURGE_WINDOW = 4.2;
const GOLDEN_HARBOR_BONUS = 500;
const GOLDEN_INK_REFILL = 90;
const WATER_LILY_HARBOR_BONUS = 150;
const WATER_LILY_INK_REFILL = 35;
const MAX_ACTIVE_WATER_LILIES = 2;
const LANTERN_INK_BOOST = 48;
const LANTERN_BUFF_DURATION = 5.0;
const LANTERN_REFILL_MUL = 1.55;
const MAX_ACTIVE_LANTERNS = 3;
const PLANE_DURATION = 5.4;
const PLANE_SPEED_MUL = 1.85;
const MAX_ACTIVE_TOKENS = 3;

// Origami Folding Cost & Cooldown Tuning (Normal Flow vs. Intense Tide Shift vs. Tempest Storm)
const PLANE_COST_NORMAL = 2;
const PLANE_COST_SURGE = 1;
const PLANE_COST_TEMPEST = 1;
const SHIELD_COST_NORMAL = 1;
const SHIELD_COST_SURGE = 1;
const SHIELD_COST_TEMPEST = 0;

const PLANE_CD_NORMAL = 5.5;
const PLANE_CD_SURGE = 2.8;
const PLANE_CD_TEMPEST = 2.2;
const SHIELD_CD_NORMAL = 4.0;
const SHIELD_CD_SURGE = 1.8;
const SHIELD_CD_TEMPEST = 2.0;

export class CanvasCurrentsGame {
  public readonly events = new EventEmitter<GameEvents>();

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private crispPass: ShaderPass;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private world: WatercolorWorld;
  private particles: WatercolorParticles;
  private timer = new THREE.Timer();

  private screen: GameScreen = 'title';
  private paused = false;
  private systemPaused = false;
  private manualPaused = false;
  private adInProgress = false;
  private firstFrameRendered = false;
  private bootFinished = false;
  private revivedThisLevel = false;
  private doubledScoreThisLevel = false;
  private levelElapsedTime = 0;
  private lastInterstitialAtMs = 0;
  private elapsed = 0;
  private ready = false;

  // Level progression state
  private currentLevel = 1;
  private levelConfig: LevelConfig = getLevelConfig(1);

  // Gameplay state
  private boatsSaved = 0;
  private boatsLost = 0;
  private score = 0;
  private convoySplits = 0;
  private ink = MAX_INK;
  private inkTokens = 2;
  private armedPower: FoldPowerMode = 'none';
  private planeCooldown = 0;
  private shieldCooldown = 0;
  private planeMaxCooldown = PLANE_CD_NORMAL;
  private shieldMaxCooldown = SHIELD_CD_NORMAL;
  private goldenBoatsSaved = 0;
  private boatsSinceLastGold = 0;
  private tokenRespawnTimer = 4.5;
  private tideIndex = 0;
  private tideTimer = 10.0;
  private tideShiftSurgeTimer = 0;
  private tideHornPlayed = false;
  private whirlpoolBlockedCount = 0;
  private spawnTimer = 0.5;
  private nextBoatId = 1;
  private nextConvoyId = 1;
  private nextWallId = 1;
  private nextTokenId = 1;

  // Dynamic Tempest Storm Event state
  private tempestActive = false;
  private tempestRemaining = 0;
  private tempestIntensity = 0;
  private tempestCooldown = 16.0;
  private tempestGustTimer = 0;
  private tempestGustPulse = 0;
  private tempestScrambleTimer = 0;
  private tempestWindDirX = 0.58;
  private tempestWindDirZ = 0.81;
  private baseFogColor = new THREE.Color(0xf2eadb);
  private baseSunColor = new THREE.Color(0xfff0d4);
  private baseSunIntensity = 2.85;
  private stormFogColor = new THREE.Color(0x9fb2c7);
  private stormSunColor = new THREE.Color(0xc9dcf0);
  private sakuraFogColor = new THREE.Color(0xf8e7eb);
  private sakuraSunColor = new THREE.Color(0xffe8ee);
  private tmpColor = new THREE.Color();

  // Gentle Cherry Blossom Petal Gale state
  private petalGaleActive = false;
  private petalGaleRemaining = 0;
  private petalGaleIntensity = 0;
  private petalGaleCooldown = 12.5;
  private petalWindDirX = 0.86;
  private petalWindDirZ = 0.51;
  private petalGaleDirSign = 1;

  // Rare Multi-Phase Colossal Origami Kraken Event state
  private kraken: OrigamiKraken | null = null;
  private krakenCooldown = 24.0;
  private krakenBendCursor = 0;
  private krakenWallsBlocked = 0;
  private krakenSweepCalloutCooldown = 0;

  // Majestic Origami Dragon (Upper River Bends) state
  private dragon: OrigamiDragon | null = null;
  private dragonCooldown = 11.5;
  private dragonRewards = 0;
  private dragonDirectionToggle = false;

  // Drifting Paper Lotus Mine Hazards state
  private driftingLotuses: DriftingLotusManager | null = null;
  private driftingLotusSpawnTimer = 6.2;
  private lotusBlastsBlocked = 0;

  // Friendly Origami Swan Companion, Drifting Paper Lantern Floats & Riverbank Paper Shrines
  private swan: OrigamiSwan | null = null;
  private swanCalloutCooldown = 0;
  private lanternFloats: PaperLanternFloatManager | null = null;
  private lanternSpawnTimer = 5.4;
  private lanternsCollected = 0;
  private lanternInkBuffTimer = 0;
  private shrines: PaperShrineManager | null = null;
  private boatsUpgradedReinforced = 0;
  private boatsUpgradedSpeed = 0;

  // Collectible Floating Water Lilies & Rare Origami Boat Skin Unlocks
  private waterLilies: WaterLilyManager | null = null;
  private waterLilySpawnTimer = 11.5;
  private liliesGuided = 0;

  // Unlockable Traditional Sumi-e Calligraphy Brush Stamps
  private sumiStamps: SumiStampManager | null = null;
  private armedStamp: SumiStampId | null = null;
  private stampCooldowns: Record<SumiStampId, number> = { wind: 0, tortoise: 0, lotus: 0 };
  private stampBuffsApplied = 0;

  private boats: BoatEntity[] = [];
  private walls: InkWall[] = [];
  private tokens: InkTokenEntity[] = [];
  private activeWall: InkWall | null = null;
  private convoyHarbors = new Map<number, Set<'west' | 'east'>>();

  // Pointer drawing
  private raycaster = new THREE.Raycaster();
  private waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private pointerNdc = new THREE.Vector2();
  private pointerWorld = new THREE.Vector3();
  private isPointerDown = false;
  private activePointerId: number | null = null;
  private lastHudBroadcast = 0;
  private animFrameId = 0;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private baseCameraPos = new THREE.Vector3(0, 35, 29);

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly audio: AudioEngine,
    private readonly storage: PlatformStorage,
  ) {
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const maxDpr = isCoarsePointer ? 2 : 2.5;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf2eadb);
    this.scene.fog = new THREE.FogExp2(0xf2eadb, 0.0042);

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 160);
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(0, 0, 1.5);

    this.setupLights(isCoarsePointer);

    // WebGL2 MSAA HalfFloat render target keeps 3D origami edges razor-sharp through post-processing
    const maxSamples = this.renderer.capabilities.maxSamples || 4;
    const msaaSamples = this.renderer.capabilities.isWebGL2
      ? Math.min(maxSamples, isCoarsePointer ? 4 : 8)
      : 0;
    const msaaTarget = new THREE.WebGLRenderTarget(
      Math.max(1, window.innerWidth),
      Math.max(1, window.innerHeight),
      {
        type: THREE.HalfFloatType,
        samples: msaaSamples,
      },
    );
    this.composer = new EffectComposer(this.renderer, msaaTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(640, 640), 0.24, 0.42, 0.80);
    this.composer.addPass(this.bloomPass);

    // Edge-aware FXAA + FidelityFX CAS-inspired Contrast-Adaptive Sharpening + crisp 8K archival color grading & vignette
    this.crispPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uResolution: { value: new THREE.Vector2(window.innerWidth * dpr, window.innerHeight * dpr) },
        uSharpen: { value: 0.54 },
        uVignette: { value: 0.20 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uResolution;
        uniform float uSharpen;
        uniform float uVignette;
        varying vec2 vUv;

        float getLuma(vec3 c) {
          return dot(c, vec3(0.2126, 0.7152, 0.0722));
        }

        void main() {
          vec2 texel = 1.0 / max(uResolution, vec2(1.0));
          vec4 center = texture2D(tDiffuse, vUv);
          vec3 c = center.rgb;

          vec3 n  = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
          vec3 s  = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
          vec3 e  = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
          vec3 w  = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
          vec3 nw = texture2D(tDiffuse, vUv + vec2(-texel.x, texel.y)).rgb;
          vec3 ne = texture2D(tDiffuse, vUv + vec2(texel.x, texel.y)).rgb;
          vec3 sw = texture2D(tDiffuse, vUv + vec2(-texel.x, -texel.y)).rgb;
          vec3 se = texture2D(tDiffuse, vUv + vec2(texel.x, -texel.y)).rgb;

          // 1. Directional FXAA-quality subpixel smoothing on steep silhouette edges (origami creases & docks)
          float lC  = getLuma(c);
          float lNW = getLuma(nw);
          float lNE = getLuma(ne);
          float lSW = getLuma(sw);
          float lSE = getLuma(se);
          float lMin = min(lC, min(min(lNW, lNE), min(lSW, lSE)));
          float lMax = max(lC, max(max(lNW, lNE), max(lSW, lSE)));
          float lRange = lMax - lMin;

          vec3 baseCol = c;
          if (lRange > 0.06) {
            vec2 dir = vec2(
              -((lNW + lNE) - (lSW + lSE)),
              ((lNW + lSW) - (lNE + lSE))
            );
            float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
            float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
            dir = clamp(dir * rcpDirMin, vec2(-2.0), vec2(2.0)) * texel;
            vec3 aaA = 0.5 * (
              texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
              texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb
            );
            vec3 aaB = aaA * 0.5 + 0.25 * (
              texture2D(tDiffuse, vUv + dir * -0.5).rgb +
              texture2D(tDiffuse, vUv + dir * 0.5).rgb
            );
            float lB = getLuma(aaB);
            vec3 aaPick = (lB >= lMin && lB <= lMax) ? aaB : aaA;
            float lAA = getLuma(aaPick);
            if (lAA >= lMin && lAA <= lMax) {
              // Polish silhouette jaggies cleanly without softening kozo paper micro-grain
              baseCol = mix(c, aaPick, smoothstep(0.06, 0.28, lRange) * 0.46);
            }
          }

          // 2. Contrast-Adaptive Sharpening (CAS) with 8-neighbor soft bounds (zero halo ringing)
          // Brings out ultra-crisp kozo fibers, origami fold creases, and caustic filaments
          vec3 minRGB = min(baseCol, min(min(n, s), min(e, w)));
          vec3 maxRGB = max(baseCol, max(max(n, s), max(e, w)));
          vec3 softMin = min(minRGB, min(min(nw, ne), min(sw, se)));
          vec3 softMax = max(maxRGB, max(max(nw, ne), max(sw, se)));
          vec3 amp = clamp(min(minRGB, 1.0 - maxRGB) / max(maxRGB, vec3(0.0001)), 0.0, 1.0);
          amp = sqrt(amp);
          vec3 blur = (n + s + e + w) * 0.20 + (nw + ne + sw + se) * 0.05;
          vec3 sharp = baseCol + (baseCol - blur) * (uSharpen * (0.48 + 0.52 * amp));
          sharp = clamp(sharp, softMin, softMax);

          // 3. Crisp archival micro-contrast, subtle S-curve punch, and rich watercolor pigment saturation
          float luma = getLuma(sharp);
          sharp = mix(vec3(luma), sharp, 1.10);
          // Gentle midtone contrast lift while protecting delicate paper highlights
          vec3 scurve = sharp * sharp * (3.0 - 2.0 * clamp(sharp, 0.0, 1.0));
          sharp = mix(sharp, scurve, 0.14);
          // Warm sunlight highlight / cool Prussian-indigo shadow depth separation
          vec3 shadowLift = mix(vec3(0.962, 0.988, 1.026), vec3(1.018, 1.006, 0.984), smoothstep(0.16, 0.84, luma));
          sharp *= shadowLift;

          // Subtle archival indigo-sepia edge vignette framing the 3D river valley
          vec2 p = vUv - 0.5;
          float r2 = dot(p, p);
          float vig = 1.0 - smoothstep(0.26, 0.78, r2) * uVignette;
          vec3 vigTint = mix(vec3(0.93, 0.955, 0.99), vec3(1.0), vig);
          sharp *= vig * vigTint;

          gl_FragColor = vec4(max(sharp, vec3(0.0)), center.a);
        }
      `,
    });
    this.composer.addPass(this.crispPass);
    this.composer.addPass(new OutputPass());

    this.world = new WatercolorWorld(this.scene);
    this.particles = new WatercolorParticles(this.scene);

    if (!ytPlayables.isInPlayablesEnv()) {
      this.timer.connect(document);
    }
    this.bindEvents();
    this.handleResize();
    this.registerDebugHandle();
  }

  private setupLights(isCoarsePointer: boolean): void {
    // Balanced cool-shadow / warm-sky hemisphere fill so raking sunlight carves rich 3D shadows
    const hemi = new THREE.HemisphereLight(0xfef7ea, 0x284760, 0.80);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    // Raking golden key sunlight with ultra-crisp 4096x4096 (2048 on mobile) shadow map over the river valley
    const sun = new THREE.DirectionalLight(0xfff3dc, 3.45);
    sun.position.set(24, 21, 13);
    sun.castShadow = true;
    const shadowRes = isCoarsePointer ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowRes, shadowRes);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 84;
    const d = 24;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.00018;
    sun.shadow.normalBias = 0.015;
    sun.shadow.radius = 1.65;
    this.sunLight = sun;
    this.scene.add(sun);

    // Cool cerulean rim fill to separate origami facets from cast shadows
    const fill = new THREE.DirectionalLight(0x7cc8ed, 0.68);
    fill.position.set(-24, 15, -18);
    this.fillLight = fill;
    this.scene.add(fill);
  }

  async init(storageReady?: Promise<unknown>): Promise<void> {
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    await Promise.all([
      this.world.init(maxAniso, this.renderer),
      storageReady ?? Promise.resolve(),
    ]);
    this.kraken = new OrigamiKraken(
      this.scene,
      this.world.models.krakenHead,
      this.world.paperTextures,
    );
    this.dragon = new OrigamiDragon(this.scene, this.world.paperTextures);
    this.driftingLotuses = new DriftingLotusManager(
      this.scene,
      this.world.models.lotusBomb,
      this.world.paperTextures,
    );
    this.swan = new OrigamiSwan(this.scene, this.world.paperTextures);
    this.lanternFloats = new PaperLanternFloatManager(this.scene, this.world.paperTextures);
    this.shrines = new PaperShrineManager(this.scene, this.world.paperTextures);
    this.waterLilies = new WaterLilyManager(this.scene, this.world.paperTextures);
    this.sumiStamps = new SumiStampManager(this.scene);
    this.currentLevel = this.storage.save.currentLevel || 1;
    this.levelConfig = getLevelConfig(this.currentLevel);
    this.world.applyLevelLayout(this.levelConfig);
    this.applyChapterAtmosphere(this.levelConfig);
    this.world.setTideVisual(TIDE_PHASES[this.tideIndex], false);
    this.ready = true;

    this.lanternFloats.spawn(-1.5, -8.0);
    this.waterLilies.spawn(3.4, -13.6);
    this.spawnConvoy(2, true);
    this.broadcastState();
    this.startLoop();
  }

  private applyChapterAtmosphere(cfg: LevelConfig): void {
    this.baseFogColor.setHex(cfg.chapter.fogColor);
    this.baseSunColor.setHex(cfg.chapter.sunColor);
    this.baseSunIntensity = cfg.chapter.sunIntensity;
    this.updateStormAtmosphere();
  }

  private updateStormAtmosphere(): void {
    const s = this.tempestIntensity;
    const p = this.petalGaleIntensity * (1 - s);
    this.tmpColor.copy(this.baseFogColor).lerp(this.sakuraFogColor, p * 0.28).lerp(this.stormFogColor, s * 0.62);
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(this.tmpColor);
    } else {
      this.scene.background = this.tmpColor.clone();
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.tmpColor);
      this.scene.fog.density = 0.0044 + s * 0.0024 + p * 0.0005;
    }

    this.sunLight.color
      .copy(this.baseSunColor)
      .lerp(this.sakuraSunColor, p * 0.24)
      .lerp(this.stormSunColor, s * 0.68);
    this.sunLight.intensity = this.baseSunIntensity * (1 - s * 0.34 + p * 0.05);
    this.hemiLight.intensity = 0.78 + s * 0.28 + p * 0.06;
    this.fillLight.intensity = 0.62 + s * 0.62;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.adInProgress || this.systemPaused) return;
    if (this.screen !== 'playing' || this.paused) return;
    if (e.key === '1') {
      this.setArmedPower(this.armedPower === 'plane' ? 'none' : 'plane');
    } else if (e.key === '2') {
      this.setArmedPower(this.armedPower === 'shield' ? 'none' : 'shield');
    } else if (e.key === '3') {
      this.setArmedStamp(this.armedStamp === 'wind' ? null : 'wind');
    } else if (e.key === '4') {
      this.setArmedStamp(this.armedStamp === 'tortoise' ? null : 'tortoise');
    } else if (e.key === '5') {
      this.setArmedStamp(this.armedStamp === 'lotus' ? null : 'lotus');
    } else if (e.key === 'Escape') {
      if (this.armedPower !== 'none') this.setArmedPower('none');
      if (this.armedStamp !== null) this.setArmedStamp(null);
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.paused = true;
    ytPlayables.logWarning();
  };

  private handleContextRestored = (): void => {
    this.timer.reset();
    if (!this.systemPaused && !this.manualPaused && !this.adInProgress) {
      this.paused = false;
    }
  };

  private handleResize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const dpr = Math.min(window.devicePixelRatio || 1, isCoarsePointer ? 2 : 2.5);
    const aspect = w / h;

    this.camera.aspect = aspect;
    if (aspect < 1.0) {
      this.camera.fov = 52;
      this.baseCameraPos.set(0, 52 / Math.max(0.58, aspect * 0.92), 38 / Math.max(0.65, aspect));
    } else if (aspect < 1.45) {
      this.camera.fov = 46;
      this.baseCameraPos.set(0, 44, 36);
    } else {
      this.camera.fov = 42;
      this.baseCameraPos.set(0, 40, 34);
    }
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(0, 0, 3.2);
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.max(1, Math.floor(w * 0.65)), Math.max(1, Math.floor(h * 0.65)));
    this.crispPass.uniforms.uResolution.value.set(w * dpr, h * dpr);
    this.particles.setPixelRatio(dpr);
    this.world.setPixelRatio(dpr);
  };

  private screenToWater(clientX: number, clientY: number): WallPoint | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.waterPlane, this.pointerWorld);
    if (!hit) return null;
    return { x: hit.x, z: hit.z };
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (this.screen !== 'playing' || this.paused) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const pt = this.screenToWater(e.clientX, e.clientY);
    if (!pt) return;

    // 1. Check if player tapped a floating Ink Token directly
    for (let i = this.tokens.length - 1; i >= 0; i--) {
      const tok = this.tokens[i];
      if (Math.hypot(pt.x - tok.x, pt.z - tok.z) < tok.radius + 1.15) {
        this.collectToken(i);
        return;
      }
    }

    // 2. If a Sumi-e Calligraphy Stamp is armed, tapping on the river stamps the glowing crest onto the water
    if (this.armedStamp !== null) {
      if (getRiverSignedDistance(pt.x, pt.z) <= 2.4) {
        this.placeStamp(this.armedStamp, pt.x, pt.z);
        this.armedStamp = null;
        this.canvas.style.cursor = 'crosshair';
        this.broadcastState();
        return;
      }
      // Clicked off-river while armed -> disarm cleanly
      this.armedStamp = null;
      this.canvas.style.cursor = 'crosshair';
      this.broadcastState();
      return;
    }

    // 3. If a Fold Power is armed, tapping near a boat transforms it into a Paper Plane or Shielded Vessel
    if (this.armedPower !== 'none') {
      let bestBoat: BoatEntity | null = null;
      let bestDist = Infinity;
      for (const b of this.boats) {
        if (b.dying !== 'none') continue;
        const d = Math.hypot(pt.x - b.x, pt.z - b.z);
        if (d < b.radius + 2.25 && d < bestDist) {
          bestDist = d;
          bestBoat = b;
        }
      }
      if (bestBoat) {
        const mode = this.armedPower;
        if (this.foldBoatEntity(bestBoat, mode)) {
          this.armedPower = 'none';
          this.canvas.style.cursor = 'crosshair';
          this.broadcastState();
        }
        return;
      }
      // Clicked empty river while armed -> disarm and fall through to drawing
      this.armedPower = 'none';
      this.canvas.style.cursor = 'crosshair';
      this.broadcastState();
    }

    const nearShrine = this.shrines?.isNearAnyShrine(pt.x, pt.z) ?? false;
    if (getRiverSignedDistance(pt.x, pt.z) > 3.4 && !nearShrine) return;
    if (this.ink < 4) {
      this.events.emit('callout', { title: 'Low Ink', subtitle: 'Wait for inkwell to refill', tone: 'warn' });
      return;
    }

    this.isPointerDown = true;
    this.activePointerId = e.pointerId;
    this.activeWall = this.createInkWall(pt);
    const startPan = THREE.MathUtils.clamp(pt.x / 14, -0.85, 0.85);
    const startFlow = getRiverBaseFlow(pt.x, pt.z, TIDE_PHASES[this.tideIndex], this.levelConfig.currentSpeedMul);
    this.audio.play('ink_draw', 0.26);
    this.audio.playInkWallStroke(startPan, 0.4, 0.56);
    this.particles.emitSumiWatercolorSplash(pt.x, pt.z, startFlow.x, startFlow.z, startFlow.x, startFlow.z, 0.85);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isPointerDown || !this.activeWall) return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

    const pt = this.screenToWater(e.clientX, e.clientY);
    if (!pt) return;
    this.extendInkWall(this.activeWall, pt);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    if (this.activeWall) {
      this.activeWall.drawing = false;
      if (this.activeWall.points.length < 2) {
        const p0 = this.activeWall.points[0];
        this.activeWall.points.push({ x: p0.x + 0.65, z: p0.z + 0.15 });
        this.rebuildWallGeometry(this.activeWall);
      }
      const endPt = this.activeWall.points[this.activeWall.points.length - 1];
      let wallLen = 0;
      for (let i = 1; i < this.activeWall.points.length; i++) {
        const a = this.activeWall.points[i - 1];
        const b = this.activeWall.points[i];
        wallLen += Math.hypot(b.x - a.x, b.z - a.z);
      }
      const commitPan = THREE.MathUtils.clamp(endPt.x / 14, -0.85, 0.85);
      const endFlow = getRiverBaseFlow(endPt.x, endPt.z, TIDE_PHASES[this.tideIndex], this.levelConfig.currentSpeedMul);
      this.audio.playInkWallCommit(commitPan, wallLen, 0.62);
      this.particles.emitSumiWatercolorSplash(endPt.x, endPt.z, endFlow.x, endFlow.z, endFlow.x, endFlow.z, 0.96);
      this.activeWall = null;
    }
    this.isPointerDown = false;
    this.activePointerId = null;
  };

  private checkShrineInkActivation(x: number, z: number): void {
    if (!this.shrines || this.screen !== 'playing') return;
    const events = this.shrines.tryActivateByPoint(x, z);
    for (const ev of events) {
      if (!ev.wasAlreadyActive) {
        this.handleShrineLitFeedback(ev.shrine);
      }
    }
  }

  private checkShrineInkSegment(ax: number, az: number, bx: number, bz: number): void {
    if (!this.shrines || this.screen !== 'playing') return;
    const events = this.shrines.tryActivateBySegment(ax, az, bx, bz);
    for (const ev of events) {
      if (!ev.wasAlreadyActive) {
        this.handleShrineLitFeedback(ev.shrine);
      }
    }
  }

  private handleShrineLitFeedback(shrine: PaperShrineEntity): void {
    const pan = THREE.MathUtils.clamp(shrine.def.x / 14, -0.85, 0.85);
    this.audio.playShrineActivate(pan, shrine.def.upgrade, 0.68);
    this.particles.emitShrineActivate(
      shrine.def.x,
      shrine.def.z,
      shrine.def.auraX,
      shrine.def.auraZ,
      shrine.def.upgrade,
    );
    this.world.triggerWaterShockwave(shrine.def.auraX, shrine.def.auraZ, 3.8);
    const isArmor = shrine.def.upgrade === 'reinforced';
    this.events.emit('callout', {
      title: isArmor ? `${shrine.def.name} Lit!` : `${shrine.def.name} Lit!`,
      subtitle: isArmor
        ? 'Passing boats become Reinforced Vessels (2-hit armor)'
        : 'Passing boats become Speed Skiffs (swift wakes)',
      tone: 'gold',
    });
    this.broadcastState();
  }

  public activateShrine(index = 0): boolean {
    if (!this.ready || !this.shrines) return false;
    const ev = this.shrines.activateByIndex(index);
    if (!ev) return false;
    this.handleShrineLitFeedback(ev.shrine);
    return true;
  }

  private createInkWall(start: WallPoint): InkWall {
    const material = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0x0f1d33,
        emissive: 0x0e284c,
        emissiveIntensity: 0.42,
        normalMap: this.world.inkWallTextures?.normal ?? null,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: this.world.inkWallTextures?.roughness ?? null,
        roughness: 0.20,
        metalness: 0.22,
        transparent: true,
        opacity: 0.97,
        side: THREE.DoubleSide,
      }),
      {
        rimColor: 0x62ccf0,
        rimStrength: 0.56,
        rimPower: 2.35,
        paperWrap: 0.04,
        cacheKey: 'ink_wall',
      },
    );
    const baseMaterial = new THREE.MeshBasicMaterial({
      color: 0x0d1d34,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.renderOrder = 4;

    const baseMesh = new THREE.Mesh(new THREE.BufferGeometry(), baseMaterial);
    baseMesh.position.y = 0.07;
    baseMesh.renderOrder = 3;

    this.scene.add(mesh);
    this.scene.add(baseMesh);

    const wall: InkWall = {
      id: this.nextWallId++,
      points: [start],
      age: 0,
      maxAge: WALL_LIFETIME,
      drawing: true,
      mesh,
      baseMesh,
      material,
      baseMaterial,
      expireSoundPlayed: false,
    };
    this.walls.push(wall);
    this.checkShrineInkActivation(start.x, start.z);
    return wall;
  }

  private extendInkWall(wall: InkWall, pt: WallPoint): boolean {
    const last = wall.points[wall.points.length - 1];
    const dist = Math.hypot(pt.x - last.x, pt.z - last.z);
    if (dist < 0.52) return false;
    const cost = dist * INK_COST_PER_UNIT;
    if (this.ink < cost) {
      wall.drawing = false;
      const pan = THREE.MathUtils.clamp(last.x / 14, -0.85, 0.85);
      this.audio.playInkWallCommit(pan, wall.points.length * 0.7, 0.55);
      this.activeWall = null;
      this.isPointerDown = false;
      return false;
    }

    this.ink = Math.max(0, this.ink - cost);
    wall.points.push(pt);
    this.rebuildWallGeometry(wall);
    this.checkShrineInkSegment(last.x, last.z, pt.x, pt.z);
    const pan = THREE.MathUtils.clamp(pt.x / 14, -0.85, 0.85);
    const speedFactor = THREE.MathUtils.clamp(dist / 1.4, 0.25, 1.5);
    const flow = getRiverBaseFlow(pt.x, pt.z, TIDE_PHASES[this.tideIndex], this.levelConfig.currentSpeedMul);
    this.audio.play('ink_draw', 0.2);
    this.audio.playInkWallStroke(pan, speedFactor, 0.5);
    this.particles.emitSumiInkDrawTrail(pt.x, pt.z, pt.x - last.x, pt.z - last.z, flow.x, flow.z);
    if (wall.points.length % 2 === 0) {
      this.particles.emitRippleRing(pt.x, pt.z, 0.3, 1.55, 0x20426e, 0.4, 0.65);
    }
    return true;
  }

  private rebuildWallGeometry(wall: InkWall): void {
    const pts = wall.points;
    if (pts.length < 2) return;

    const n = pts.length;
    const wallHeight = 1.52;
    const halfThick = 0.3;
    const baseHalfW = 0.76;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const basePositions: number[] = [];
    const baseIndices: number[] = [];

    let arcLen = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (i > 0) {
        arcLen += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      }
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(n - 1, i + 1)];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;

      const t = i / (n - 1);
      const taper =
        Math.sin(Math.min(1, t * 5.0) * Math.PI * 0.5) *
        Math.sin(Math.min(1, (1 - t) * 5.0) * Math.PI * 0.5);
      const h = 0.35 + (wallHeight - 0.35) * (0.4 + 0.6 * taper);
      const w = halfThick * (0.45 + 0.55 * taper);

      positions.push(
        p.x - nx * w, 0.0, p.z - nz * w,
        p.x + nx * w, 0.0, p.z + nz * w,
        p.x - nx * (w * 0.58), h, p.z - nz * (w * 0.58),
        p.x + nx * (w * 0.58), h, p.z + nz * (w * 0.58),
      );
      normals.push(
        -nx, 0.15, -nz,
        nx, 0.15, nz,
        -nx * 0.6, 0.8, -nz * 0.6,
        nx * 0.6, 0.8, nz * 0.6,
      );
      const u = arcLen * 0.28;
      uvs.push(u, 0, u, 0, u, 1, u, 1);

      const bw = baseHalfW * (0.5 + 0.5 * taper);
      basePositions.push(
        p.x - nx * bw, 0, p.z - nz * bw,
        p.x + nx * bw, 0, p.z + nz * bw,
      );

      if (i < n - 1) {
        const b = i * 4;
        const nb = (i + 1) * 4;
        indices.push(b + 0, nb + 0, nb + 2, b + 0, nb + 2, b + 2);
        indices.push(b + 1, b + 3, nb + 3, b + 1, nb + 3, nb + 1);
        indices.push(b + 2, nb + 2, nb + 3, b + 2, nb + 3, b + 3);

        const bb = i * 2;
        const nbb = (i + 1) * 2;
        baseIndices.push(bb + 0, nbb + 0, nbb + 1, bb + 0, nbb + 1, bb + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    wall.mesh.geometry.dispose();
    wall.mesh.geometry = geo;

    const baseGeo = new THREE.BufferGeometry();
    baseGeo.setAttribute('position', new THREE.Float32BufferAttribute(basePositions, 3));
    baseGeo.setIndex(baseIndices);
    wall.baseMesh.geometry.dispose();
    wall.baseMesh.geometry = baseGeo;
  }

  public drawInkLine(points: Array<{ x: number; z: number }>): boolean {
    if (points.length < 2) return false;
    const wall = this.createInkWall(points[0]);
    for (let i = 1; i < points.length; i++) {
      this.extendInkWall(wall, points[i]);
    }
    wall.drawing = false;
    if (wall.points.length >= 2) {
      const endPt = wall.points[wall.points.length - 1];
      const pan = THREE.MathUtils.clamp(endPt.x / 14, -0.85, 0.85);
      this.audio.playInkWallCommit(pan, wall.points.length * 0.85, 0.56);
    }
    return wall.points.length >= 2;
  }

  private getCurrentSkin(): BoatSkin {
    const id = this.storage.save.selectedSkin;
    return BOAT_SKINS.find((s) => s.id === id) ?? BOAT_SKINS[0];
  }

  public selectSkin(skinId: string): boolean {
    if (!this.storage.setSelectedSkin(skinId)) return false;
    const skin = this.getCurrentSkin();
    for (const b of this.boats) {
      if (!b.isGolden) {
        this.world.applySkinToBoat(b.boatModel, skin);
        if (b.planeModel) {
          this.world.applySkinToBoat(b.planeModel, skin);
        }
      }
    }
    this.audio.play('ui_click', 0.5);
    this.broadcastState();
    return true;
  }

  private getFoldSurgeTier(): FoldSurgeTier {
    if (this.screen !== 'playing') return 'none';
    if (this.tempestActive) return 'tempest';
    const phaseId = TIDE_PHASES[this.tideIndex]?.id;
    if (
      phaseId === 'reverse' ||
      this.tideShiftSurgeTimer > 0 ||
      (this.tideTimer <= TIDE_HORN_LEAD && this.tideTimer > 0)
    ) {
      return 'tide';
    }
    return 'none';
  }

  private isFoldSurgeActive(): boolean {
    return this.getFoldSurgeTier() !== 'none';
  }

  private getFoldCost(mode: 'plane' | 'shield'): number {
    const tier = this.getFoldSurgeTier();
    if (mode === 'plane') {
      if (tier === 'tempest') return PLANE_COST_TEMPEST;
      if (tier === 'tide') return PLANE_COST_SURGE;
      return PLANE_COST_NORMAL;
    }
    if (tier === 'tempest') return SHIELD_COST_TEMPEST;
    if (tier === 'tide') return SHIELD_COST_SURGE;
    return SHIELD_COST_NORMAL;
  }

  private getFoldMaxCooldown(mode: 'plane' | 'shield'): number {
    const tier = this.getFoldSurgeTier();
    if (mode === 'plane') {
      if (tier === 'tempest') return PLANE_CD_TEMPEST;
      if (tier === 'tide') return PLANE_CD_SURGE;
      return PLANE_CD_NORMAL;
    }
    if (tier === 'tempest') return SHIELD_CD_TEMPEST;
    if (tier === 'tide') return SHIELD_CD_SURGE;
    return SHIELD_CD_NORMAL;
  }

  private getFoldCooldownRemaining(mode: 'plane' | 'shield'): number {
    return mode === 'plane' ? this.planeCooldown : this.shieldCooldown;
  }

  /**
   * Returns the intersection point on an active ink wall if it blocks line-of-sight
   * between a boat (bx, bz) and a whirlpool center (wx, wz), or null if unobstructed.
   */
  private findWhirlpoolWallBlock(bx: number, bz: number, wx: number, wz: number): WallPoint | null {
    const rdx = wx - bx;
    const rdz = wz - bz;
    const rayLenSq = rdx * rdx + rdz * rdz;
    if (rayLenSq < 0.0001) return null;

    let bestHit: WallPoint | null = null;
    let bestT = -1;

    for (const wall of this.walls) {
      if (wall.age >= wall.maxAge || wall.points.length < 2) continue;
      const pts = wall.points;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k];
        const c = pts[k + 1];
        const sx = c.x - a.x;
        const sz = c.z - a.z;
        const segLenSq = sx * sx + sz * sz;
        if (segLenSq < 0.0001) continue;

        const denom = rdx * sz - rdz * sx;
        if (Math.abs(denom) > 1e-6) {
          const qpx = a.x - bx;
          const qpz = a.z - bz;
          const t = (qpx * sz - qpz * sx) / denom;
          const u = (qpx * rdz - qpz * rdx) / denom;
          // Small u margin accounts for the physical ink wall thickness / rounded endcaps
          if (t >= 0.0 && t <= 1.0 && u >= -0.04 && u <= 1.04) {
            if (t > bestT) {
              bestT = t;
              bestHit = { x: bx + rdx * t, z: bz + rdz * t };
            }
          }
        } else {
          // Parallel / nearly collinear wall segment: check if segment midpoint lies directly on the suction ray
          const mx = (a.x + c.x) * 0.5;
          const mz = (a.z + c.z) * 0.5;
          const t = ((mx - bx) * rdx + (mz - bz) * rdz) / rayLenSq;
          if (t >= 0.0 && t <= 1.0) {
            const px = bx + rdx * t;
            const pz = bz + rdz * t;
            if (Math.hypot(mx - px, mz - pz) < 0.34 && t > bestT) {
              bestT = t;
              bestHit = { x: px, z: pz };
            }
          }
        }
      }
    }

    return bestHit;
  }

  private trimCooldownsForSurge(): void {
    const planeCap = this.getFoldMaxCooldown('plane');
    const shieldCap = this.getFoldMaxCooldown('shield');
    if (this.planeCooldown > planeCap) {
      this.planeCooldown = planeCap;
      this.planeMaxCooldown = planeCap;
    }
    if (this.shieldCooldown > shieldCap) {
      this.shieldCooldown = shieldCap;
      this.shieldMaxCooldown = shieldCap;
    }
  }

  public triggerTempest(duration?: number): void {
    if (this.screen !== 'playing') return;
    const progress = (this.currentLevel - 1) / Math.max(1, TOTAL_LEVELS - 1);
    const dur = duration ?? (7.8 + progress * 2.8);
    this.tempestActive = true;
    this.tempestRemaining = Math.max(2.0, dur);
    this.tempestGustTimer = 0.65;
    this.tempestGustPulse = 0.9;
    this.tempestScrambleTimer = 1.65;
    this.trimCooldownsForSurge();
    const windAngle = (Math.random() - 0.5) * 1.15;
    this.tempestWindDirX = Math.sin(windAngle) * 0.85 + (Math.random() < 0.5 ? 0.35 : -0.35);
    this.tempestWindDirZ = 0.72 + Math.cos(windAngle) * 0.28;
    const len = Math.hypot(this.tempestWindDirX, this.tempestWindDirZ) || 1;
    this.tempestWindDirX /= len;
    this.tempestWindDirZ /= len;

    this.audio.playTempestOnset(0.65);
    this.particles.emitTempestWindGust(this.tempestWindDirX, this.tempestWindDirZ, 1.0, 14);
    this.triggerShake(0.32, 0.25);
    this.events.emit('callout', {
      title: 'Tempest Storm!',
      subtitle: 'Paper rain gusts speed boats · Free Shields & 1-Token Planes!',
      tone: 'storm',
    });
    this.broadcastState();
  }

  public getPetalGaleScale(): number {
    return Math.max(0, Math.min(2, (this.storage.save.petalGaleIntensity ?? 100) / 100));
  }

  public setPetalGaleSetting(percent: number): number {
    const clamped = this.storage.setPetalGaleIntensity(percent);
    if (clamped === 0 && this.petalGaleActive) {
      this.petalGaleActive = false;
      this.petalGaleRemaining = 0;
    } else if (clamped > 0 && !this.petalGaleActive) {
      const s = clamped / 100;
      const maxCd = (16.5 + 6.5) / Math.max(0.25, Math.pow(s, 0.85));
      this.petalGaleCooldown = Math.min(this.petalGaleCooldown, maxCd);
    }
    this.broadcastState();
    return clamped;
  }

  public triggerPetalGale(duration?: number): void {
    if (this.screen !== 'playing') return;
    const galeScale = this.getPetalGaleScale();
    if (galeScale <= 0.001 && duration === undefined) return;
    const effectiveScale = galeScale > 0.001 ? galeScale : 1.0;

    const dur = duration ?? (7.4 + Math.random() * 2.2);
    this.petalGaleActive = true;
    this.petalGaleRemaining = Math.max(2.0, dur);
    this.petalGaleDirSign = -this.petalGaleDirSign;
    const rawX = this.petalGaleDirSign * (0.82 + Math.random() * 0.25);
    const rawZ = 0.44 + Math.random() * 0.24;
    const len = Math.hypot(rawX, rawZ) || 1;
    this.petalWindDirX = rawX / len;
    this.petalWindDirZ = rawZ / len;

    this.audio.playPetalGaleOnset(Math.min(0.82, 0.46 + effectiveScale * 0.16));
    this.particles.emitSakuraGaleBurst(
      this.petalWindDirX,
      this.petalWindDirZ,
      Math.min(2.0, effectiveScale),
      Math.max(4, Math.round(14 * effectiveScale)),
    );
    this.events.emit('callout', {
      title: effectiveScale >= 1.6 ? 'Cherry Blossom Tempest' : 'Cherry Blossom Gale',
      subtitle: 'Sakura breeze sways vessels & scatters paper lanterns',
      tone: 'sakura',
    });
    this.broadcastState();
  }

  /**
   * Returns the nearest active Ink Wall intersection along a sweeping Kraken tentacle ray
   * from (ox, oz) to (tx, tz), or null if the sweep is unobstructed.
   */
  private findKrakenWallBlock(
    ox: number,
    oz: number,
    tx: number,
    tz: number,
  ): { x: number; z: number; dist: number; t: number } | null {
    const rdx = tx - ox;
    const rdz = tz - oz;
    const rayLen = Math.hypot(rdx, rdz);
    if (rayLen < 0.01) return null;

    let bestHit: { x: number; z: number; dist: number; t: number } | null = null;
    let bestT = Infinity;

    for (const wall of this.walls) {
      if (wall.age >= wall.maxAge || wall.points.length < 2) continue;
      const pts = wall.points;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k];
        const c = pts[k + 1];
        const sx = c.x - a.x;
        const sz = c.z - a.z;
        const segLenSq = sx * sx + sz * sz;
        if (segLenSq < 0.0001) continue;

        const denom = rdx * sz - rdz * sx;
        if (Math.abs(denom) > 1e-6) {
          const qpx = a.x - ox;
          const qpz = a.z - oz;
          const t = (qpx * sz - qpz * sx) / denom;
          const u = (qpx * rdz - qpz * rdx) / denom;
          if (t >= 0.12 && t <= 1.0 && u >= -0.06 && u <= 1.06) {
            if (t < bestT) {
              bestT = t;
              bestHit = {
                x: ox + rdx * t,
                z: oz + rdz * t,
                dist: t * rayLen,
                t,
              };
            }
          }
        }
      }
    }

    return bestHit;
  }

  public triggerKraken(bendIndex?: number): boolean {
    if (!this.ready || !this.kraken || this.screen !== 'playing') return false;
    if (this.kraken.isActive()) return false;

    let chosenIdx: number;
    if (bendIndex !== undefined && Number.isFinite(bendIndex)) {
      chosenIdx = ((Math.floor(bendIndex) % KRAKEN_BEND_SPOTS.length) + KRAKEN_BEND_SPOTS.length) % KRAKEN_BEND_SPOTS.length;
    } else {
      // Pick the river bend closest to active boats, rotating through bends for variety
      const activeBoat = this.boats.find((b) => b.dying === 'none');
      if (activeBoat && Math.random() < 0.65) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < KRAKEN_BEND_SPOTS.length; i++) {
          const d = Math.hypot(activeBoat.x - KRAKEN_BEND_SPOTS[i].x, activeBoat.z - KRAKEN_BEND_SPOTS[i].z);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        chosenIdx = bestIdx;
      } else {
        chosenIdx = this.krakenBendCursor % KRAKEN_BEND_SPOTS.length;
      }
      this.krakenBendCursor += 1;
    }

    const spot = KRAKEN_BEND_SPOTS[chosenIdx];
    if (!this.kraken.trigger(spot)) return false;

    this.ink = Math.min(MAX_INK, this.ink + 45);
    const pan = THREE.MathUtils.clamp(spot.x / 14, -0.85, 0.85);
    this.audio.playKrakenWarning(pan, 0.82);
    this.particles.emitKrakenWarningChurn(spot.x, spot.z, 0.25);
    this.triggerShake(0.28, 0.35);
    this.events.emit('callout', {
      title: 'Origami Kraken Rising!',
      subtitle: `Churning at ${spot.name} — Ink Surge active! Draw long Ink Walls!`,
      tone: 'kraken',
    });
    this.broadcastState();
    return true;
  }

  public triggerDragon(reverseDirection?: boolean): boolean {
    if (!this.ready || !this.dragon || this.screen !== 'playing') return false;
    if (this.dragon.isActive()) return false;

    const dir = reverseDirection ?? this.dragonDirectionToggle;
    this.dragonDirectionToggle = !dir;
    if (!this.dragon.trigger(dir)) return false;

    this.ink = Math.min(MAX_INK, this.ink + 45);
    this.audio.playDragonArrival(dir ? -0.3 : 0.3, 0.65);
    this.events.emit('callout', {
      title: 'Majestic Origami Dragon!',
      subtitle: 'Ink Surge active! Guide boats past its bends for Ink Token ✦ drops!',
      tone: 'gold',
    });
    this.broadcastState();
    return true;
  }

  public spawnDriftingLotus(x?: number, z?: number): boolean {
    if (!this.ready || !this.driftingLotuses) return false;
    const progress = (this.currentLevel - 1) / Math.max(1, TOTAL_LEVELS - 1);
    const blastForce = Number((8.8 + progress * 2.4).toFixed(2));
    this.driftingLotuses.spawn(x, z, blastForce);
    this.broadcastState();
    return true;
  }

  public spawnLanternFloat(x?: number, z?: number): boolean {
    if (!this.ready || !this.lanternFloats) return false;
    this.lanternFloats.spawn(x, z);
    this.broadcastState();
    return true;
  }

  public spawnWaterLily(x?: number, z?: number): boolean {
    if (!this.ready || !this.waterLilies) return false;
    this.waterLilies.spawn(x, z);
    this.broadcastState();
    return true;
  }

  public setArmedStamp(stampId: SumiStampId | null): void {
    this.audio.unlock();
    if (this.screen !== 'playing') return;
    if (stampId === null) {
      this.armedStamp = null;
      this.canvas.style.cursor = this.armedPower === 'none' ? 'crosshair' : 'pointer';
      this.broadcastState();
      return;
    }

    const cfg = SUMIE_STAMPS.find((s) => s.id === stampId);
    if (!cfg) return;

    if (!this.storage.save.unlockedStamps.includes(stampId)) {
      this.events.emit('callout', {
        title: `${cfg.name} Locked`,
        subtitle: `Save ${cfg.unlockSaved} total boats or guide ${cfg.unlockLilies} Water ${cfg.unlockLilies === 1 ? 'Lily' : 'Lilies'}`,
        tone: 'warn',
      });
      return;
    }

    const cd = this.stampCooldowns[stampId] ?? 0;
    if (cd > 0.05) {
      this.events.emit('callout', {
        title: `${cfg.name} Recharging`,
        subtitle: `Ready in ${cd.toFixed(1)}s`,
        tone: 'ink',
      });
      return;
    }

    if (this.ink < cfg.inkCost) {
      this.events.emit('callout', {
        title: `Need ${cfg.inkCost} Ink`,
        subtitle: `Wait for inkwell to refill before stamping ${cfg.name}`,
        tone: 'warn',
      });
      return;
    }

    this.armedPower = 'none';
    this.armedStamp = stampId;
    this.canvas.style.cursor = 'cell';
    this.audio.play('ui_click', 0.45);
    this.events.emit('callout', {
      title: `${cfg.glyph} ${cfg.name} Ready`,
      subtitle: 'Tap the river to stamp a sumi-e crest onto the water',
      tone: stampId === 'tortoise' ? 'jade' : stampId === 'lotus' ? 'gold' : 'ink',
    });
    this.broadcastState();
  }

  public placeStamp(stampId: SumiStampId, x: number, z: number): boolean {
    if (!this.ready || !this.sumiStamps || this.screen !== 'playing') return false;
    const cfg = SUMIE_STAMPS.find((s) => s.id === stampId);
    if (!cfg) return false;
    if (!this.storage.save.unlockedStamps.includes(stampId)) return false;
    if ((this.stampCooldowns[stampId] ?? 0) > 0.05) return false;
    if (this.ink < cfg.inkCost) return false;

    // If stamped right on the shoreline lip, nudge gently inward so the full crest sits cleanly on the water
    let sx = x;
    let sz = z;
    const sdf = getRiverSignedDistance(sx, sz);
    if (sdf > -0.65) {
      const n = getBankNormal(sx, sz);
      const shift = Math.min(2.6, sdf + 0.75);
      sx -= n.x * shift;
      sz -= n.z * shift;
    }

    this.ink = Math.max(0, this.ink - cfg.inkCost);
    this.stampCooldowns[stampId] = cfg.cooldown;
    this.sumiStamps.placeStamp(stampId, sx, sz);

    const pan = THREE.MathUtils.clamp(sx / 14, -0.85, 0.85);
    this.audio.playStampPress(stampId, pan, 0.65);
    this.particles.emitRippleRing(sx, sz, 0.5, cfg.radius * 1.15, cfg.ringHex, 0.72, 0.9);
    const flow = getRiverBaseFlow(sx, sz, TIDE_PHASES[this.tideIndex], this.levelConfig.currentSpeedMul);
    this.particles.emitSumiWatercolorSplash(sx, sz, flow.x, flow.z, flow.x, flow.z, 1.05, cfg.colorHex);
    this.world.triggerWaterShockwave(sx, sz, cfg.radius * 1.1);
    this.broadcastState();
    return true;
  }

  public setArmedPower(mode: FoldPowerMode): void {
    this.audio.unlock();
    if (this.screen !== 'playing') return;
    if (mode !== 'none') {
      this.armedStamp = null;
      const cd = this.getFoldCooldownRemaining(mode);
      if (cd > 0.05) {
        this.armedPower = 'none';
        this.canvas.style.cursor = 'crosshair';
        this.events.emit('callout', {
          title: `${mode === 'plane' ? 'Paper Plane' : 'Ink Shield'} Recharging`,
          subtitle: `Ready in ${cd.toFixed(1)}s${this.isFoldSurgeActive() ? ' (Surge Boosted!)' : ''}`,
          tone: 'ink',
        });
        this.broadcastState();
        return;
      }
      const cost = this.getFoldCost(mode);
      if (this.inkTokens < cost) {
        this.armedPower = 'none';
        this.canvas.style.cursor = 'crosshair';
        this.events.emit('callout', {
          title: `Need ${cost} Ink ${cost === 1 ? 'Token' : 'Tokens'}`,
          subtitle:
            mode === 'plane' && !this.isFoldSurgeActive()
              ? 'Collect river tokens — or wait for a Tide Surge / Storm discount (1)'
              : 'Collect floating river tokens or dock a Golden Boat',
          tone: 'warn',
        });
        this.broadcastState();
        return;
      }
    }
    this.armedPower = mode;
    this.canvas.style.cursor = mode === 'none' ? 'crosshair' : 'pointer';
    this.audio.play('ui_click', 0.45);
    const surge = this.isFoldSurgeActive();
    const cost = mode !== 'none' ? this.getFoldCost(mode) : 0;
    if (mode === 'plane') {
      this.events.emit('callout', {
        title: surge ? `Surge Fold: Paper Plane (${cost} Token!)` : 'Fold: Paper Plane Ready',
        subtitle: 'Tap any boat to glide swiftly over hazards',
        tone: 'gold',
      });
    } else if (mode === 'shield') {
      this.events.emit('callout', {
        title:
          cost === 0
            ? 'Storm Fold: Free Ink-Ward Ready!'
            : surge
              ? 'Surge Fold: Rapid Ink-Ward Ready'
              : 'Fold: Ink-Ward Shield Ready',
        subtitle: 'Tap any boat to armor it against 1 hazard hit',
        tone: 'ink',
      });
    }
    this.broadcastState();
  }

  public grantTokens(count: number): void {
    this.inkTokens = Math.max(0, this.inkTokens + Math.floor(count));
    this.broadcastState();
  }

  public foldBoat(boatId?: number, mode: 'plane' | 'shield' = 'plane'): boolean {
    if (this.screen !== 'playing') return false;
    const target =
      boatId !== undefined
        ? this.boats.find((b) => b.id === boatId && b.dying === 'none' && b.foldAnimTimer === 0)
        : this.boats.find(
            (b) =>
              b.dying === 'none' &&
              b.foldAnimTimer === 0 &&
              (mode === 'plane' ? !b.isPlane : !b.hasShield),
          ) ?? this.boats.find((b) => b.dying === 'none' && b.foldAnimTimer === 0);
    if (!target) return false;
    const ok = this.foldBoatEntity(target, mode);
    if (ok) this.broadcastState();
    return ok;
  }

  private foldBoatEntity(b: BoatEntity, mode: 'plane' | 'shield'): boolean {
    const cost = this.getFoldCost(mode);
    const cdRem = this.getFoldCooldownRemaining(mode);
    if (this.inkTokens < cost || cdRem > 0.05 || b.dying !== 'none' || b.foldAnimTimer > 0) return false;

    const maxCd = this.getFoldMaxCooldown(mode);
    const surge = this.isFoldSurgeActive();

    if (mode === 'plane' && b.isPlane) {
      // Refresh flight duration if already a plane
      b.planeTimer = PLANE_DURATION;
      this.inkTokens -= cost;
      this.planeMaxCooldown = maxCd;
      this.planeCooldown = maxCd;
      this.audio.playOrigamiFold('plane');
      this.particles.emitOrigamiFoldBurst(b.x, b.flightY + 0.25, b.z, 'plane');
      return true;
    }
    if (mode === 'shield' && b.hasShield) {
      this.events.emit('callout', {
        title: 'Already Shielded',
        subtitle: 'Choose another vessel for the Ink Ward',
        tone: 'ink',
      });
      return false;
    }

    this.inkTokens -= cost;
    if (mode === 'plane') {
      this.planeMaxCooldown = maxCd;
      this.planeCooldown = maxCd;
    } else {
      this.shieldMaxCooldown = maxCd;
      this.shieldCooldown = maxCd;
    }

    b.foldAnimTimer = 0.001;
    b.foldAnimDuration = 0.46;
    b.foldAnimSwapped = false;
    b.foldTargetForm = mode;
    b.hopVy = Math.max(b.hopVy, 2.8);

    this.audio.playOrigamiFold(mode);
    this.particles.emitOrigamiFoldBurst(b.x, b.flightY + 0.25, b.z, mode);

    const cdLabel = `${maxCd.toFixed(1)}s CD`;
    this.events.emit('callout', {
      title: mode === 'plane' ? 'Folded: Paper Plane!' : 'Folded: Shielded Vessel!',
      subtitle:
        mode === 'plane'
          ? surge
            ? `Surge Discount (${cost} Token · ${cdLabel}) — Gliding above hazards!`
            : 'Gliding swiftly above whirlpools & hazards'
          : cost === 0
            ? `Free Storm Ward (${cdLabel}) — Absorbs 1 hazard hit`
            : surge
              ? `Rapid Surge Ward (${cdLabel}) — Absorbs 1 hazard hit`
              : 'Ink-Ward barrier absorbs 1 hazard hit',
      tone: mode === 'plane' ? 'gold' : 'ink',
    });
    return true;
  }

  private spawnInkToken(preferredSpotIndex?: number): boolean {
    if (this.tokens.length >= MAX_ACTIVE_TOKENS) return false;
    const occupied = new Set(this.tokens.map((t) => t.spotIndex));
    const available: number[] = [];
    for (let i = 0; i < INK_TOKEN_SPOTS.length; i++) {
      if (!occupied.has(i)) available.push(i);
    }
    if (available.length === 0) return false;

    const spotIndex =
      preferredSpotIndex !== undefined && available.includes(preferredSpotIndex)
        ? preferredSpotIndex
        : available[Math.floor(Math.random() * available.length)];
    const spot = INK_TOKEN_SPOTS[spotIndex];
    const mesh = this.world.createInkTokenMesh();
    mesh.position.set(spot.x, 0.08, spot.z);
    this.scene.add(mesh);

    this.tokens.push({
      id: this.nextTokenId++,
      spotIndex,
      x: spot.x,
      z: spot.z,
      radius: 1.05,
      mesh,
      phase: Math.random() * Math.PI * 2,
    });
    return true;
  }

  private spawnInkTokenAt(rawX: number, rawZ: number): boolean {
    if (this.tokens.length >= MAX_ACTIVE_TOKENS + 3) return false;
    let x = THREE.MathUtils.clamp(rawX, -15, 15);
    let z = THREE.MathUtils.clamp(rawZ, -17, 15);
    const sdf = getRiverSignedDistance(x, z);
    if (sdf > -1.0) {
      const n = getBankNormal(x, z);
      const pull = sdf + 1.25;
      x -= n.x * pull;
      z -= n.z * pull;
    }

    const mesh = this.world.createInkTokenMesh();
    mesh.position.set(x, 0.08, z);
    this.scene.add(mesh);
    this.particles.emitGoldSparkle(x, 0.45, z, 10);
    this.particles.emitRippleRing(x, z, 0.3, 2.2, 0xffd54f, 0.72, 0.75);

    this.tokens.push({
      id: this.nextTokenId++,
      spotIndex: -1,
      x,
      z,
      radius: 1.15,
      mesh,
      phase: Math.random() * Math.PI * 2,
    });
    return true;
  }

  private collectToken(index: number): void {
    const tok = this.tokens[index];
    if (!tok) return;
    this.scene.remove(tok.mesh);
    this.tokens.splice(index, 1);
    this.inkTokens += 1;
    this.ink = Math.min(MAX_INK, this.ink + 28);
    this.audio.playTokenPickup();
    this.particles.emitTokenPickup(tok.x, tok.z);
    this.events.emit('callout', {
      title: '+1 Ink Token',
      subtitle: 'Use Plane or Shield to fold any boat',
      tone: 'gold',
    });
    this.broadcastState();
  }

  private updateTokens(dt: number): void {
    for (let i = this.tokens.length - 1; i >= 0; i--) {
      const tok = this.tokens[i];
      tok.phase += dt * 2.4;
      tok.mesh.position.y = 0.08 + Math.sin(tok.phase) * 0.14;
      if (tok.mesh.children[0]) {
        tok.mesh.children[0].rotation.y += dt * 1.9;
      }
      if (tok.mesh.children[1]) {
        tok.mesh.children[1].rotation.y -= dt * 2.4;
        tok.mesh.children[1].rotation.x = Math.sin(tok.phase * 0.9) * 0.35;
      }
      if (tok.mesh.children[2]) {
        const s = 1 + Math.sin(tok.phase * 1.4) * 0.1;
        tok.mesh.children[2].scale.setScalar(s);
      }

      // Auto-collect if any alive boat sails through the token
      for (const b of this.boats) {
        if (b.dying !== 'none') continue;
        const dist = Math.hypot(b.x - tok.x, b.z - tok.z);
        if (dist < tok.radius + b.radius * 0.85) {
          this.collectToken(i);
          break;
        }
      }
    }

    if (this.tokens.length < MAX_ACTIVE_TOKENS) {
      this.tokenRespawnTimer -= dt;
      if (this.tokenRespawnTimer <= 0) {
        this.spawnInkToken();
        this.tokenRespawnTimer = 5.5;
      }
    }
  }

  public startGame(level?: number): void {
    const targetLevel = level ?? this.storage.save.currentLevel ?? this.currentLevel;
    this.startLevel(targetLevel);
  }

  public startLevel(rawLevel: number): void {
    if (!this.ready) return;
    this.audio.unlock();
    this.audio.play('ui_click', 0.55);
    this.clearEntities();

    const clamped = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(rawLevel)));
    this.currentLevel = clamped;
    this.levelConfig = getLevelConfig(clamped);
    this.storage.setCurrentLevel(clamped);

    this.screen = 'playing';
    this.paused = false;
    this.manualPaused = false;
    this.revivedThisLevel = false;
    this.doubledScoreThisLevel = false;
    this.levelElapsedTime = 0;
    this.boatsSaved = 0;
    this.boatsLost = 0;
    this.score = 0;
    this.convoySplits = 0;
    this.ink = MAX_INK;
    this.inkTokens = 2;
    this.armedPower = 'none';
    this.planeCooldown = 0;
    this.shieldCooldown = 0;
    this.planeMaxCooldown = PLANE_CD_NORMAL;
    this.shieldMaxCooldown = SHIELD_CD_NORMAL;
    this.canvas.style.cursor = 'crosshair';
    this.goldenBoatsSaved = 0;
    this.boatsSinceLastGold = 0;
    this.tokenRespawnTimer = 5.5;
    this.tideIndex = (clamped - 1) % TIDE_PHASES.length;
    this.tideTimer = this.levelConfig.tideInterval;
    this.tideShiftSurgeTimer = 0;
    this.tideHornPlayed = false;
    this.whirlpoolBlockedCount = 0;
    this.spawnTimer = 0.4;
    this.convoyHarbors.clear();

    // Reset tempest storm state (arrives sooner and more often in higher levels)
    const progress = (clamped - 1) / Math.max(1, TOTAL_LEVELS - 1);
    this.tempestActive = false;
    this.tempestRemaining = 0;
    this.tempestIntensity = 0;
    this.tempestGustPulse = 0;
    this.tempestCooldown = Math.max(9.5, 16.5 - progress * 6.5);
    this.petalGaleActive = false;
    this.petalGaleRemaining = 0;
    this.petalGaleIntensity = 0;
    const galeScaleInit = this.getPetalGaleScale();
    this.petalGaleCooldown =
      galeScaleInit > 0.001
        ? (11.5 + Math.random() * 4.0) / Math.max(0.25, Math.pow(galeScaleInit, 0.85))
        : 9999;
    this.world.setStormVisual(0, this.tempestWindDirX, this.tempestWindDirZ);
    this.audio.setTempestAmbience(0);
    this.audio.stopWhirlpoolLoop(true);

    // Reset rare Colossal Origami Kraken event (more frequent on mid-to-higher levels)
    this.kraken?.reset();
    this.world.setKrakenShadow(999, 999, 1, 0);
    this.krakenWallsBlocked = 0;
    this.krakenSweepCalloutCooldown = 0;
    this.krakenCooldown =
      clamped <= 2
        ? 28.0
        : clamped < 21
          ? Math.max(18.0, 24.0 - progress * 8.0)
          : Math.max(13.5, 19.0 - progress * 5.5);

    // Reset Majestic Origami Dragon, Drifting Paper Lotus Mines, Origami Swan & Paper Shrines
    this.dragon?.reset();
    this.dragonRewards = 0;
    this.dragonCooldown = 10.5;
    this.driftingLotuses?.clear();
    this.lotusBlastsBlocked = 0;
    this.driftingLotusSpawnTimer = Math.max(4.5, 8.2 - progress * 3.4);
    this.swan?.reset();
    this.swanCalloutCooldown = 0;
    this.lanternFloats?.clear();
    this.lanternsCollected = 0;
    this.lanternInkBuffTimer = 0;
    this.lanternSpawnTimer = 6.2;
    this.shrines?.reset();
    this.boatsUpgradedReinforced = 0;
    this.boatsUpgradedSpeed = 0;

    // Reset Collectible Floating Water Lilies & Sumi-e Calligraphy Stamps
    this.waterLilies?.clear();
    this.waterLilySpawnTimer = 11.5;
    this.liliesGuided = 0;
    this.sumiStamps?.clear();
    this.armedStamp = null;
    this.stampCooldowns = { wind: 0, tortoise: 0, lotus: 0 };
    this.stampBuffsApplied = 0;

    this.world.applyLevelLayout(this.levelConfig);
    this.applyChapterAtmosphere(this.levelConfig);
    this.world.setTideWarning(0);
    this.world.setTideVisual(TIDE_PHASES[this.tideIndex], false);

    // Spawn 2 initial floating Ink Tokens on the river
    this.spawnInkToken(1);
    this.spawnInkToken(4);

    // Spawn 1 initial drifting paper lotus mine along the upstream reach
    this.spawnDriftingLotus(0.4, -14.2);

    // Spawn 1 initial glowing paper lantern float drifting downstream alongside boats
    this.spawnLanternFloat(-1.6, -12.6);

    // Spawn 1 initial collectible floating water lily nestled along the riverbank
    this.spawnWaterLily();

    this.spawnConvoy(2, false);
    this.events.emit('callout', {
      title: this.levelConfig.name,
      subtitle: `${this.levelConfig.chapter.name} · Save ${this.levelConfig.targetSaved} boats`,
      tone: 'ink',
    });
    this.broadcastState();
  }

  public nextLevel(): void {
    const next = Math.min(TOTAL_LEVELS, this.currentLevel + 1);
    this.startLevel(next);
  }

  public getCurrentLevel(): number {
    return this.currentLevel;
  }

  private clearEntities(): void {
    for (const b of this.boats) {
      this.scene.remove(b.mesh);
    }
    this.boats = [];
    for (const tok of this.tokens) {
      this.scene.remove(tok.mesh);
    }
    this.tokens = [];
    for (const w of this.walls) {
      this.scene.remove(w.mesh);
      this.scene.remove(w.baseMesh);
      w.mesh.geometry.dispose();
      w.baseMesh.geometry.dispose();
      w.material.dispose();
      w.baseMaterial.dispose();
    }
    this.walls = [];
    this.activeWall = null;
    this.isPointerDown = false;
    this.armedPower = 'none';
    this.armedStamp = null;
  }

  private pickBoatKind(index: number, isShowcase: boolean): BoatKind {
    if (isShowcase) {
      return index === 0 ? 'galleon' : 'skiff';
    }
    const w = this.levelConfig.boatWeights;
    const r = Math.random();
    if (r < w.skiff) return 'skiff';
    if (r < w.skiff + w.sloop) return 'sloop';
    return 'galleon';
  }

  private spawnSingleBoat(
    kind: BoatKind,
    convoyId: number,
    offsetX: number,
    startZ: number,
    isGolden: boolean,
    isShowcase: boolean,
  ): BoatEntity {
    const skin = this.getCurrentSkin();
    const arch = BOAT_ARCHETYPES[kind];

    const rootGroup = new THREE.Group();
    const boatModel = this.world.createBoatMesh(kind, skin, isGolden);
    rootGroup.add(boatModel);

    let goldHalo: THREE.Mesh | null = null;
    if (isGolden) {
      goldHalo = this.world.createGoldenHaloRing(arch.radius);
      rootGroup.add(goldHalo);
    }

    const targetRing = this.world.createBoatTargetRing(arch.radius);
    rootGroup.add(targetRing);

    rootGroup.position.set(offsetX, 0.12, startZ);
    this.scene.add(rootGroup);

    const boat: BoatEntity = {
      id: this.nextBoatId++,
      convoyId,
      kind,
      isGolden,
      mesh: rootGroup,
      boatModel,
      planeModel: null,
      goldHalo,
      shieldOverlay: null,
      reinforcedOverlay: null,
      speedOverlay: null,
      targetRing,
      x: offsetX,
      z: startZ,
      vx: (Math.random() - 0.5) * 0.35,
      vz: arch.baseSpeed * 0.85,
      heading: 0,
      mass: arch.mass,
      baseSpeed: arch.baseSpeed,
      radius: arch.radius,
      points: arch.points,
      drag: arch.drag,
      turnRate: arch.turnRate,
      wallBounce: arch.wallBounce,
      wakeScale: arch.wakeScale,
      bobPhase: Math.random() * Math.PI * 2,
      wakeTimer: 0,
      rippleTimer: Math.random() * 0.3,
      sparkleTimer: 0,
      bankAngle: 0,
      pitchAngle: 0,
      spinVelocity: 0,
      spinOffset: 0,
      hopY: 0,
      hopVy: 0,
      slapCooldown: 0,
      wallSplashCooldown: 0,
      whirlpoolBlockVfxTimer: 0,
      whirlpoolPullAudioCooldown: 0,
      dragonNearPass: false,
      dragonHitCooldown: 0,
      dragonRewardCooldown: 0,
      isPlane: false,
      planeTimer: 0,
      flightY: 0,
      hasShield: false,
      shieldInvulnTimer: 0,
      reinforcedArmor: 0,
      isSpeedSkiff: false,
      shrineUpgradeCooldown: 0,
      stampWindTimer: 0,
      stampTortoiseTimer: 0,
      stampLotusTimer: 0,
      foldAnimTimer: 0,
      foldAnimDuration: 0.46,
      foldAnimSwapped: false,
      foldTargetForm: 'boat',
      alive: true,
      dying: 'none',
      dyingTimer: 0,
    };

    this.boats.push(boat);

    if (isGolden && !isShowcase && this.screen === 'playing') {
      this.audio.playGoldenChime(false);
      this.particles.emitGoldSparkle(offsetX, 0.4, startZ, 12);
      this.events.emit('callout', {
        title: 'Rare Golden Vessel!',
        subtitle: `Guide to harbor for +${GOLDEN_HARBOR_BONUS} pts, Ink & Token`,
        tone: 'gold',
      });
    }

    return boat;
  }

  public spawnGoldenBoat(): boolean {
    if (!this.ready) return false;
    const convoyId = this.nextConvoyId++;
    this.spawnSingleBoat('sloop', convoyId, 0, -18.5, true, this.screen !== 'playing');
    this.boatsSinceLastGold = 0;
    this.broadcastState();
    return true;
  }

  private spawnConvoy(count: number, isShowcase: boolean): void {
    if (!this.ready) return;
    const convoyId = this.nextConvoyId++;
    let goldenSpawnedInConvoy = false;

    for (let i = 0; i < count; i++) {
      let kind = this.pickBoatKind(i, isShowcase);
      // On the very first convoy of Level 1, show a nimble Skiff + heavy Galleon so momentum contrast is felt right away
      if (!isShowcase && this.boatsSaved === 0 && this.boats.length < 2) {
        kind = i === 0 ? 'skiff' : 'galleon';
      }

      let isGolden = false;
      if (!isShowcase && !goldenSpawnedInConvoy) {
        this.boatsSinceLastGold += 1;
        const alreadyHasGold = this.boats.some((b) => b.isGolden && b.dying === 'none');
        if (!alreadyHasGold && (this.boatsSinceLastGold >= 6 || (this.boatsSinceLastGold >= 3 && Math.random() < 0.18))) {
          isGolden = true;
          goldenSpawnedInConvoy = true;
          this.boatsSinceLastGold = 0;
        }
      }

      const offsetX = (i - (count - 1) * 0.5) * 2.3 + (Math.random() - 0.5) * 0.45;
      const startZ = -21.5 - i * 2.9;
      this.spawnSingleBoat(kind, convoyId, offsetX, startZ, isGolden, isShowcase);
    }
  }

  private triggerShake(intensity: number, duration: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  private stepSimulation(dt: number): void {
    if (!this.ready) return;
    this.elapsed += dt;

    const worldEvents = this.world.update(dt, this.elapsed);
    this.particles.update(dt);

    // Handle world hazard animation events (tentacle emerge/slap & origami lotus explosions)
    for (const em of worldEvents.tentacleEmerges) {
      this.particles.emitTentacleEmerge(em.x, em.z);
      this.world.triggerWaterShockwave(em.x, em.z, 3.6);
      if (this.screen === 'playing') {
        this.audio.playTentacleEmerge(0.68);
      }
    }
    for (const sl of worldEvents.tentacleSlaps) {
      this.particles.emitTentacleSlap(sl.x, sl.z, sl.dirX, sl.dirZ);
      this.world.triggerWaterShockwave(sl.x, sl.z, 4.5);
      if (this.screen === 'playing') {
        this.audio.playTentacleSlap(0.64, false);
      }
    }
    for (const bomb of worldEvents.lotusExplosions) {
      this.handleLotusExplosion(bomb.def.x, bomb.def.z, bomb.def.blastRadius, bomb.def.blastForce);
    }

    // Camera shake decay
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const mag = this.shakeIntensity * (this.shakeTime / 0.35);
      this.camera.position.set(
        this.baseCameraPos.x + (Math.random() - 0.5) * mag,
        this.baseCameraPos.y + (Math.random() - 0.5) * mag * 0.5,
        this.baseCameraPos.z + (Math.random() - 0.5) * mag,
      );
      if (this.shakeTime <= 0) {
        this.camera.position.copy(this.baseCameraPos);
      }
    }

    // Ambient waterfall mist
    if (Math.random() < dt * 12) {
      for (const wf of WATERFALLS) {
        this.particles.emitWaterfallMist(wf.x + wf.dirX * 0.8, -0.3, wf.z + wf.dirZ * 0.8, wf.dirX, wf.dirZ);
      }
    }

    // Ambient swirling foam & ink-spray particles orbiting active paper whirlpools
    if (this.world.activeWhirlpools.length > 0 && Math.random() < dt * 20) {
      const wp = this.world.activeWhirlpools[Math.floor(Math.random() * this.world.activeWhirlpools.length)];
      this.particles.emitWhirlpoolFoam(wp.x, wp.z, wp.outerRadius, wp.direction);
    }

    // Animate Paper Shrine lanterns & water auras on all screens
    this.shrines?.update(dt, this.elapsed);

    if (this.screen === 'title') {
      this.audio.setWhirlpoolSuction(0, 0, 0);
      this.updateBoats(dt, true);
      this.updateSwan(dt, true);
      this.updateLanternFloats(dt, true);
      this.updateWaterLilies(dt, true);
      if (this.boats.length < 3) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnConvoy(2, true);
          this.spawnTimer = 4.2;
        }
      }
      return;
    }

    if (this.screen === 'playing') {
      this.levelElapsedTime += dt;
    }

    if (this.screen !== 'playing') {
      this.audio.setWhirlpoolSuction(0, 0, 0);
      this.updateWalls(dt);
      return;
    }

    // Tick temporary bonus ink recharge buff granted by collecting drifting paper lanterns
    if (this.lanternInkBuffTimer > 0) {
      this.lanternInkBuffTimer = Math.max(0, this.lanternInkBuffTimer - dt);
    }

    // Inkwell refill scaled to level tempo, boosted by Boss Ink Surge and Lantern Bonus Ink Buff
    const bossInkSurge = Boolean(this.kraken?.isActive() || this.dragon?.isActive());
    const lanternInkMul = this.lanternInkBuffTimer > 0 ? LANTERN_REFILL_MUL : 1.0;
    const refill = this.levelConfig.inkRefillRate * (bossInkSurge ? 1.6 : 1.0) * lanternInkMul;
    if (!this.isPointerDown) {
      this.ink = Math.min(MAX_INK, this.ink + refill * dt);
    } else {
      const drawTrickle = bossInkSurge ? 0.38 : this.lanternInkBuffTimer > 0 ? 0.34 : 0.22;
      this.ink = Math.min(MAX_INK, this.ink + refill * drawTrickle * dt);
    }

    // Origami Fold cooldown recovery (ticks 1.4x faster during intense tide shifts, 1.6x during tempest storms)
    const cdRate = this.tempestActive ? 1.6 : this.isFoldSurgeActive() ? 1.4 : 1.0;
    if (this.planeCooldown > 0) {
      this.planeCooldown = Math.max(0, this.planeCooldown - dt * cdRate);
    }
    if (this.shieldCooldown > 0) {
      this.shieldCooldown = Math.max(0, this.shieldCooldown - dt * cdRate);
    }
    for (const st of SUMIE_STAMPS) {
      if (this.stampCooldowns[st.id] > 0) {
        this.stampCooldowns[st.id] = Math.max(0, this.stampCooldowns[st.id] - dt);
      }
    }
    if (this.tideShiftSurgeTimer > 0) {
      this.tideShiftSurgeTimer = Math.max(0, this.tideShiftSurgeTimer - dt);
    }

    // Dynamic Tempest Storm Event lifecycle (rain gusts + erratic tide timer scrambling)
    this.updateTempest(dt);

    // Gentle Cherry Blossom Petal Gale lifecycle (sakura gusts, lantern scatter & gentle boat sway)
    this.updatePetalGale(dt);

    // Rare Multi-Phase Colossal Origami Kraken Event lifecycle
    this.updateKraken(dt);

    // Majestic Origami Dragon weaving across the upper river bends
    this.updateDragon(dt);

    // Drifting Paper Lotus Mine hazards flowing along the river current
    this.updateDriftingLotuses(dt);

    // Drifting glowing Paper Lantern Floats illuminating the river & granting bonus ink
    this.updateLanternFloats(dt, false);

    // Collectible floating origami Water Lilies along riverbanks
    this.updateWaterLilies(dt, false);

    // Stamped Sumi-e Calligraphy Crests granting temporary buffs to passing paper boats
    this.updateSumiStamps(dt);

    // Tidal Cycle with 2-second pre-shift Tide Horn audio cue & visual warning
    const tideTickMul = this.tempestActive ? 1.28 + Math.sin(this.elapsed * 5.2) * 0.42 : 1.0;
    this.tideTimer -= dt * tideTickMul;
    if (this.tideTimer <= TIDE_HORN_LEAD && !this.tideHornPlayed) {
      this.tideHornPlayed = true;
      this.trimCooldownsForSurge();
      this.audio.playTideHorn(0.65);
      this.broadcastState();
    }

    if (this.tideTimer <= TIDE_HORN_LEAD && this.tideTimer > 0) {
      const warnProgress = 1 - this.tideTimer / TIDE_HORN_LEAD;
      this.world.setTideWarning(0.35 + warnProgress * 0.65);
    } else {
      this.world.setTideWarning(0);
    }

    if (this.tideTimer <= 0) {
      this.tideTimer = this.levelConfig.tideInterval;
      this.tideShiftSurgeTimer = TIDE_SHIFT_SURGE_WINDOW;
      this.tideHornPlayed = false;
      if (this.tempestActive) {
        // Tempest storm scrambles the next tide phase unpredictably
        const step = 1 + Math.floor(Math.random() * (TIDE_PHASES.length - 1));
        this.tideIndex = (this.tideIndex + step) % TIDE_PHASES.length;
      } else {
        this.tideIndex = (this.tideIndex + 1) % TIDE_PHASES.length;
      }
      this.trimCooldownsForSurge();
      const phase = TIDE_PHASES[this.tideIndex];
      this.world.setTideWarning(0);
      this.world.setTideVisual(phase, true);
      this.events.emit('callout', {
        title: this.tempestActive ? `Storm Tide: ${phase.label}!` : `Tide Shift: ${phase.label}`,
        subtitle: `${phase.subtitle} · Fold Surge active`,
        tone: this.tempestActive ? 'storm' : 'ink',
      });
      this.broadcastState();
    }

    // Spawn convoys according to level pacing
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.boats.length < this.levelConfig.maxConcurrentBoats) {
      const convoySize = Math.random() < this.levelConfig.convoySizeChance3 ? 3 : 2;
      this.spawnConvoy(convoySize, false);
      this.spawnTimer = this.levelConfig.spawnInterval;
    }

    this.updateWalls(dt);
    this.updateTokens(dt);
    this.updateBoats(dt, false);
    this.updateSwan(dt, false);

    if (this.elapsed - this.lastHudBroadcast >= 0.08) {
      this.lastHudBroadcast = this.elapsed;
      this.broadcastState();
    }
  }

  private updateTempest(dt: number): void {
    const progress = (this.currentLevel - 1) / Math.max(1, TOTAL_LEVELS - 1);

    if (this.tempestActive) {
      this.tempestRemaining -= dt;
      this.tempestIntensity = Math.min(1, this.tempestIntensity + dt * 1.45);
      this.tempestGustPulse = Math.max(0, this.tempestGustPulse - dt * 0.72);

      // Periodic paper-rain squall gusts
      this.tempestGustTimer -= dt;
      if (this.tempestGustTimer <= 0) {
        this.tempestGustTimer = 1.9 + Math.random() * 1.4;
        this.tempestGustPulse = 1.0;
        const shiftAng = (Math.random() - 0.5) * 0.45;
        const cosA = Math.cos(shiftAng);
        const sinA = Math.sin(shiftAng);
        const nx = this.tempestWindDirX * cosA - this.tempestWindDirZ * sinA;
        const nz = this.tempestWindDirX * sinA + this.tempestWindDirZ * cosA;
        const len = Math.hypot(nx, nz) || 1;
        this.tempestWindDirX = nx / len;
        this.tempestWindDirZ = Math.max(0.35, nz / len);

        this.audio.playTempestGust(0.45);
        this.particles.emitTempestWindGust(this.tempestWindDirX, this.tempestWindDirZ, 1.0, 10);
        this.triggerShake(0.16, 0.14);
      }

      // Continuous gusting wind particles & raindrop river ripples
      if (Math.random() < dt * (14 + this.tempestGustPulse * 14)) {
        this.particles.emitTempestWindGust(
          this.tempestWindDirX,
          this.tempestWindDirZ,
          this.tempestIntensity * (0.75 + this.tempestGustPulse * 0.45),
          2,
        );
      }
      if (Math.random() < dt * 18) {
        const rx = (Math.random() - 0.5) * 28;
        const rz = (Math.random() - 0.5) * 34;
        if (getRiverSignedDistance(rx, rz) < -0.5) {
          this.particles.emitRippleRing(rx, rz, 0.14, 0.85, 0xd8eef7, 0.34, 0.48);
        }
      }

      // Erratic tidal shift timer scrambling during tempest
      this.tempestScrambleTimer -= dt;
      if (this.tempestScrambleTimer <= 0) {
        this.tempestScrambleTimer = 2.1 + Math.random() * 1.5;
        const roll = Math.random();
        if (roll < 0.42) {
          // Sudden unexpected tidal shift!
          const step = 1 + Math.floor(Math.random() * (TIDE_PHASES.length - 1));
          this.tideIndex = (this.tideIndex + step) % TIDE_PHASES.length;
          this.tideTimer = Math.max(2.4, Math.min(this.levelConfig.tideInterval * 0.72, 3.2 + Math.random() * 3.0));
          this.tideShiftSurgeTimer = TIDE_SHIFT_SURGE_WINDOW;
          this.tideHornPlayed = false;
          const phase = TIDE_PHASES[this.tideIndex];
          this.world.setTideWarning(0);
          this.world.setTideVisual(phase, true);
          this.audio.playTideHorn(0.48);
          this.events.emit('callout', {
            title: `Tide Scrambled: ${phase.label}!`,
            subtitle: 'Tempest squall flipped the river current!',
            tone: 'storm',
          });
          this.broadcastState();
        } else {
          // Erratic timer jump forward or backward
          const jitter = (Math.random() < 0.65 ? -1 : 1) * (1.2 + Math.random() * 1.6);
          this.tideTimer = THREE.MathUtils.clamp(
            this.tideTimer + jitter,
            0.8,
            this.levelConfig.tideInterval,
          );
        }
      }

      if (this.tempestRemaining <= 0) {
        this.tempestActive = false;
        this.tempestRemaining = 0;
        this.tempestCooldown = Math.max(10.5, 19.5 - progress * 7.5) + Math.random() * 4.5;
        this.events.emit('callout', {
          title: 'Tempest Clearing',
          subtitle: 'Paper rain subsides & tides steady',
          tone: 'ink',
        });
        this.broadcastState();
      }
    } else {
      if (this.tempestIntensity > 0) {
        this.tempestIntensity = Math.max(0, this.tempestIntensity - dt * 0.95);
      }
      this.tempestGustPulse = Math.max(0, this.tempestGustPulse - dt * 1.2);
      this.tempestCooldown -= dt;
      if (this.tempestCooldown <= 0 && this.boats.length > 0) {
        this.triggerTempest();
      }
    }

    this.world.setStormVisual(this.tempestIntensity, this.tempestWindDirX, this.tempestWindDirZ);
    this.updateStormAtmosphere();
    this.audio.setTempestAmbience(this.tempestIntensity);
  }

  private updatePetalGale(dt: number): void {
    const galeScale = this.getPetalGaleScale();

    if (this.petalGaleActive) {
      this.petalGaleRemaining -= dt;
      this.petalGaleIntensity = Math.min(1, this.petalGaleIntensity + dt * 1.15);

      // Undulating diagonal sakura petal gusts scaled by the Petal Gale Intensity slider (0%..200%)
      const gustWave = 0.72 + 0.28 * Math.sin(this.elapsed * 2.4);
      const effectiveScale = galeScale > 0.001 ? galeScale : 1.0;
      const burstChance = dt * (13.0 + gustWave * 9.0) * Math.max(0.25, effectiveScale);
      if (Math.random() < burstChance) {
        const count = Math.max(1, Math.round(3 * effectiveScale));
        this.particles.emitSakuraGaleBurst(
          this.petalWindDirX,
          this.petalWindDirZ,
          this.petalGaleIntensity * gustWave * Math.min(2.0, effectiveScale),
          count,
        );
      }

      // If a tempest storm starts mid-gale or setting is muted to 0% Calm, fade gracefully
      if (this.petalGaleRemaining <= 0 || this.tempestActive || galeScale <= 0.001) {
        this.petalGaleActive = false;
        this.petalGaleRemaining = 0;
        const baseCd = 16.5 + Math.random() * 6.5;
        this.petalGaleCooldown =
          galeScale > 0.001 ? baseCd / Math.max(0.25, Math.pow(galeScale, 0.85)) : 9999;
        this.broadcastState();
      }
    } else {
      if (this.petalGaleIntensity > 0) {
        this.petalGaleIntensity = Math.max(0, this.petalGaleIntensity - dt * 0.75);
      }
      if (!this.tempestActive && galeScale > 0.001) {
        this.petalGaleCooldown -= dt;
        if (this.petalGaleCooldown <= 0 && this.boats.length > 0) {
          this.triggerPetalGale();
        }
      }
    }

    if (this.petalGaleIntensity > 0) {
      this.updateStormAtmosphere();
    }
  }

  private updateKraken(dt: number): void {
    if (!this.kraken) return;
    if (this.krakenSweepCalloutCooldown > 0) {
      this.krakenSweepCalloutCooldown = Math.max(0, this.krakenSweepCalloutCooldown - dt);
    }

    if (!this.kraken.isActive()) {
      this.krakenCooldown -= dt;
      if (this.krakenCooldown <= 0 && this.boats.length > 0 && !this.tempestActive) {
        this.triggerKraken();
      }
      return;
    }

    const kEv = this.kraken.update(dt, this.elapsed);
    const spot = this.kraken.spot;
    const pan = THREE.MathUtils.clamp(spot.x / 14, -0.85, 0.85);
    const shadow = this.kraken.getWaterShadowState();
    this.world.setKrakenShadow(shadow.x, shadow.z, shadow.radius, shadow.intensity);

    if (kEv.churnTick) {
      this.particles.emitKrakenWarningChurn(spot.x, spot.z, kEv.warningProgress);
    }

    if (kEv.enteredEmerging) {
      this.audio.playKrakenEmerge(pan, 0.9);
      this.particles.emitKrakenEmerge(spot.x, spot.z);
      this.world.triggerWaterShockwave(spot.x, spot.z, 7.6);
      this.triggerShake(0.62, 0.42);
      this.events.emit('callout', {
        title: 'Colossal Origami Kraken!',
        subtitle: 'Draw Ink Walls to deflect sweeps · Paper Planes fly over!',
        tone: 'kraken',
      });
      this.broadcastState();
    }

    if (kEv.enteredSweeping) {
      this.audio.playKrakenSweepSplash(pan, 0.84, true);
      this.world.triggerWaterShockwave(spot.x, spot.z, 5.4);
      this.triggerShake(0.32, 0.22);
    }

    for (const sp of kEv.sweepSplashPoints) {
      this.particles.emitKrakenSweepSplash(sp.x, sp.z, sp.dirX, sp.dirZ);
      const spPan = THREE.MathUtils.clamp(sp.x / 14, -0.85, 0.85);
      this.audio.playKrakenSweepSplash(spPan, 0.68, false);
    }

    // Phase 2b: Active tentacle sweeps — test Ink Wall blocks & boat interactions
    if (this.kraken.phase === 'sweeping') {
      const arms = this.kraken.getActiveSweepArms();

      // 1. Check whether active player Ink Walls physically block/deflect any sweeping tentacle
      for (const arm of arms) {
        if (!arm.active) continue;
        const wallHit = this.findKrakenWallBlock(arm.originX, arm.originZ, arm.tipX, arm.tipZ);
        if (wallHit) {
          if (this.kraken.deflectTentacle(arm.index, wallHit.dist)) {
            this.krakenWallsBlocked += 1;
            this.score += 50;
            const wallPan = THREE.MathUtils.clamp(wallHit.x / 14, -0.85, 0.85);
            this.particles.emitKrakenWallBlock(
              wallHit.x,
              wallHit.z,
              -Math.cos(arm.angle),
              -Math.sin(arm.angle),
            );
            this.world.triggerWaterShockwave(wallHit.x, wallHit.z, 4.4);
            this.audio.playKrakenSlam(true, wallPan, 0.84);
            this.triggerShake(0.38, 0.24);
            if (this.krakenSweepCalloutCooldown <= 0) {
              this.krakenSweepCalloutCooldown = 1.35;
              this.events.emit('callout', {
                title: 'Kraken Deflected! +50',
                subtitle: 'Ink Wall blocked the sweeping origami tentacle!',
                tone: 'gold',
              });
            }
            this.broadcastState();
          }
        }
      }

      // 2. Check alive boats against unblocked sweeping tentacles (Paper Planes glide unscathed!)
      const updatedArms = this.kraken.getActiveSweepArms();
      for (const b of this.boats) {
        if (b.dying !== 'none' || b.isPlane || b.slapCooldown > 0) continue;

        for (const arm of updatedArms) {
          if (!arm.active) continue;
          const ax = arm.tipX - arm.originX;
          const az = arm.tipZ - arm.originZ;
          const segLenSq = ax * ax + az * az;
          if (segLenSq < 0.01) continue;

          const t = Math.max(0, Math.min(1, ((b.x - arm.originX) * ax + (b.z - arm.originZ) * az) / segLenSq));
          const cx = arm.originX + ax * t;
          const cz = arm.originZ + az * t;
          const distToArm = Math.hypot(b.x - cx, b.z - cz);
          const hitRadius = b.radius + 0.92;

          if (distToArm < hitRadius) {
            // Boats shielded behind a player Ink Wall between them and the Kraken are completely protected
            const protectingWall = this.findKrakenWallBlock(arm.originX, arm.originZ, b.x, b.z);
            if (protectingWall) continue;

            if (b.shieldInvulnTimer > 0) break;

            const boatPan = THREE.MathUtils.clamp(b.x / 14, -0.85, 0.85);
            const dx = b.x - arm.originX;
            const dz = b.z - arm.originZ;
            const radialDist = Math.hypot(dx, dz) || 1;
            const rx = dx / radialDist;
            const rz = dz / radialDist;

            if (this.isBoatProtected(b)) {
              b.slapCooldown = 1.5;
              this.consumeShield(b, 'Kraken Sweep', rx, rz);
              break;
            }

            // Inner core sweep sinks lighter/unprotected vessels; outer sweep or heavy galleons get hurled wildly off course
            if (t < 0.52 && b.kind !== 'galleon') {
              this.loseBoat(b, 'kraken', 'Sunk by Origami Kraken');
            } else {
              const tangX = -rz * arm.sweepDir;
              const tangZ = rx * arm.sweepDir;
              const pushX = rx * 0.58 + tangX * 0.82;
              const pushZ = rz * 0.58 + tangZ * 0.82;
              const pLen = Math.hypot(pushX, pushZ) || 1;
              const nx = pushX / pLen;
              const nz = pushZ / pLen;
              const force = 12.6 / Math.pow(b.mass, 0.58);

              b.vx = nx * force;
              b.vz = nz * force;
              b.hopVy = 5.2 / Math.pow(b.mass, 0.36);
              b.spinVelocity += arm.sweepDir * (16.5 / Math.sqrt(b.mass));
              b.slapCooldown = 1.55;

              this.particles.emitTentacleSlap(b.x, b.z, nx, nz);
              this.audio.playKrakenSlam(false, boatPan, 0.84);
              this.triggerShake(0.48, 0.28);
              if (this.krakenSweepCalloutCooldown <= 0) {
                this.krakenSweepCalloutCooldown = 1.2;
                this.events.emit('callout', {
                  title: 'Kraken Sweep!',
                  subtitle: 'Vessel knocked off course — draw an Ink Wall!',
                  tone: 'kraken',
                });
              }
            }
            break;
          }
        }
      }
    }

    if (kEv.enteredSubmerging) {
      this.audio.playKrakenSubmerge(pan, 0.74);
      this.particles.emitKrakenSubmerge(spot.x, spot.z);
      this.world.triggerWaterShockwave(spot.x, spot.z, 6.2);
      this.events.emit('callout', {
        title: 'Kraken Submerging',
        subtitle: 'The origami leviathan sinks back beneath the bend',
        tone: 'ink',
      });
      this.broadcastState();
    }

    if (kEv.finished) {
      const progress = (this.currentLevel - 1) / Math.max(1, TOTAL_LEVELS - 1);
      this.krakenCooldown = Math.max(16.0, 26.0 - progress * 9.0) + Math.random() * 5.0;
      this.world.setKrakenShadow(999, 999, 1, 0);
      this.broadcastState();
    }
  }

  private updateDragon(dt: number): void {
    if (!this.dragon) return;

    if (!this.dragon.isActive()) {
      this.dragonCooldown -= dt;
      if (this.dragonCooldown <= 0 && this.boats.length > 0 && !this.kraken?.isActive()) {
        this.triggerDragon();
      }
      return;
    }

    const dEv = this.dragon.update(dt, this.elapsed);
    if (dEv.shimmerTick) {
      this.particles.emitGoldSparkle(dEv.headX, dEv.headY + 0.15, dEv.headZ, 2);
    }

    const nodes = this.dragon.getBodyNodes();
    if (nodes.length > 0 && this.dragon.phase === 'weaving') {
      for (const b of this.boats) {
        if (b.dying !== 'none') continue;

        let minDist = Infinity;
        let nearestNode = nodes[0];
        for (let n = 0; n < nodes.length; n++) {
          const node = nodes[n];
          const d = Math.hypot(b.x - node.x, b.z - node.z);
          if (d < minDist) {
            minDist = d;
            nearestNode = node;
          }
        }

        const hitRadius = nearestNode.radius + b.radius * 0.7;
        if (minDist < hitRadius && !b.isPlane && b.dragonHitCooldown <= 0) {
          // Direct collision with the dragon's head or body
          b.dragonNearPass = false;
          if (b.shieldInvulnTimer > 0) continue;

          const dx = b.x - nearestNode.x;
          const dz = b.z - nearestNode.z;
          const dist = Math.hypot(dx, dz) || 1;
          const nx = dx / dist;
          const nz = dz / dist;

          if (this.isBoatProtected(b)) {
            b.dragonHitCooldown = 1.45;
            this.consumeShield(b, 'Origami Dragon', nx, nz);
            continue;
          }

          const force = 9.8 / Math.pow(b.mass, 0.56);
          b.vx = nx * force;
          b.vz = nz * force;
          b.hopVy = Math.max(b.hopVy, 4.1 / Math.pow(b.mass, 0.36));
          b.spinVelocity += (b.id % 2 === 0 ? 1 : -1) * (12.5 / Math.sqrt(b.mass));
          b.dragonHitCooldown = 1.45;

          const pan = THREE.MathUtils.clamp(b.x / 14, -0.85, 0.85);
          this.particles.emitSplash(b.x, b.z, 0xf7e6c4, 14);
          this.particles.emitGoldSparkle(b.x, 0.45, b.z, 8);
          this.audio.playDragonImpact(pan, 0.68);
          this.triggerShake(0.32, 0.22);
          this.events.emit('callout', {
            title: 'Dragon Wake Knockback!',
            subtitle: 'Guide boats around the dragon — or fold a Plane/Shield',
            tone: 'warn',
          });
        } else if (minDist < 4.7 && minDist >= hitRadius + 0.18 && b.dragonRewardCooldown <= 0) {
          // Boat is gliding cleanly near the dragon without colliding!
          b.dragonNearPass = true;
        } else if (b.dragonNearPass && minDist >= 4.2 && b.dragonRewardCooldown <= 0) {
          // Boat successfully passed around the dragon without colliding -> drop Ink Token ✦!
          b.dragonNearPass = false;
          b.dragonRewardCooldown = 9.5;
          this.dragonRewards += 1;
          this.score += 75;
          this.dragon.triggerCelebrationFlash();

          const head = this.dragon.getHeadPosition();
          const dropX = (b.x + head.x) * 0.5;
          const dropZ = (b.z + head.z) * 0.5 + 1.2;
          this.spawnInkTokenAt(dropX, dropZ);

          const pan = THREE.MathUtils.clamp(head.x / 14, -0.85, 0.85);
          this.audio.playDragonBlessing(pan, 0.72);
          this.particles.emitGoldenHarborCelebration(head.x, head.z);
          this.particles.emitOrigamiFoldBurst(b.x, b.flightY + 0.35, b.z, 'plane');
          this.events.emit('callout', {
            title: 'Origami Dragon Blessing! +75',
            subtitle: 'Clean pass — dropped an Ink Token ✦ onto the river!',
            tone: 'gold',
          });
          this.broadcastState();
        }
      }
    }

    if (dEv.finished) {
      for (const b of this.boats) {
        b.dragonNearPass = false;
      }
      this.dragonCooldown = 17.5 + Math.random() * 5.5;
      this.broadcastState();
    }
  }

  private updateDriftingLotuses(dt: number): void {
    if (!this.driftingLotuses) return;
    const progress = (this.currentLevel - 1) / Math.max(1, TOTAL_LEVELS - 1);
    const maxDrifting = this.currentLevel <= 3 ? 2 : this.currentLevel <= 18 ? 3 : 4;

    this.driftingLotusSpawnTimer -= dt;
    if (this.driftingLotusSpawnTimer <= 0 && this.driftingLotuses.mines.length < maxDrifting) {
      this.spawnDriftingLotus();
      this.driftingLotusSpawnTimer = Math.max(4.6, 8.8 - progress * 3.8) + Math.random() * 1.8;
    }

    // Collect active ink wall segments so drifting mines deflect smoothly off player ink walls
    const wallSegments: DriftingLotusWallSeg[] = [];
    for (const w of this.walls) {
      if (w.age >= w.maxAge || w.points.length < 2) continue;
      for (let k = 0; k < w.points.length - 1; k++) {
        wallSegments.push({
          ax: w.points[k].x,
          az: w.points[k].z,
          bx: w.points[k + 1].x,
          bz: w.points[k + 1].z,
        });
      }
    }

    const tide = TIDE_PHASES[this.tideIndex];
    const res = this.driftingLotuses.update(dt, tide, this.levelConfig.currentSpeedMul, wallSegments);

    for (const r of res.wakeRipples) {
      this.particles.emitRippleRing(r.x, r.z, 0.32, 1.35, 0xf7a278, 0.34, 0.65);
    }

    for (const defl of res.wallDeflections) {
      const flow = getRiverBaseFlow(defl.wallX, defl.wallZ, tide, this.levelConfig.currentSpeedMul);
      this.particles.emitSumiWatercolorSplash(
        defl.wallX,
        defl.wallZ,
        defl.x - defl.wallX,
        defl.z - defl.wallZ,
        flow.x,
        flow.z,
        1.05,
        0xf28b78,
      );
      const pan = THREE.MathUtils.clamp(defl.wallX / 14, -0.85, 0.85);
      this.audio.playInkWallSplash(pan, 0.95, 0.52);
    }

    // Check proximity of alive non-plane boats to drifting lotus mines
    for (const mine of this.driftingLotuses.mines) {
      if (mine.state !== 'drifting') continue;
      for (const b of this.boats) {
        if (b.dying !== 'none' || b.isPlane) continue;
        const dist = Math.hypot(b.x - mine.x, b.z - mine.z);
        if (dist < mine.triggerRadius + b.radius * 0.45) {
          // If an ink wall is already interposed between boat and mine, do not arm across the wall
          if (this.findWhirlpoolWallBlock(b.x, b.z, mine.x, mine.z)) continue;
          if (this.driftingLotuses.armMine(mine)) {
            this.audio.play('lotus_arm', 0.62);
            this.particles.emitRippleRing(mine.x, mine.z, 0.42, 3.0, 0xff5a24, 0.72, 0.68);
          }
          break;
        }
      }
    }

    for (const det of res.detonations) {
      this.world.triggerWaterShockwave(det.x, det.z, det.blastRadius);
      this.handleLotusExplosion(det.x, det.z, det.blastRadius, det.blastForce);
    }
  }

  private updateLanternFloats(dt: number, isShowcase: boolean): void {
    if (!this.lanternFloats) return;

    const maxLanterns = isShowcase ? 1 : MAX_ACTIVE_LANTERNS;
    this.lanternSpawnTimer -= dt;
    if (this.lanternSpawnTimer <= 0 && this.lanternFloats.lanterns.length < maxLanterns) {
      this.lanternFloats.spawn();
      this.lanternSpawnTimer = isShowcase ? 9.5 : 7.4 + Math.random() * 2.4;
    }

    const wallSegments: LanternWallSeg[] = [];
    if (!isShowcase) {
      for (const w of this.walls) {
        if (w.age >= w.maxAge || w.points.length < 2) continue;
        for (let k = 0; k < w.points.length - 1; k++) {
          wallSegments.push({
            ax: w.points[k].x,
            az: w.points[k].z,
            bx: w.points[k + 1].x,
            bz: w.points[k + 1].z,
          });
        }
      }
    }

    const tide = TIDE_PHASES[this.tideIndex];
    const flowMul = isShowcase ? 0.85 : this.levelConfig.currentSpeedMul;
    const galeScale = this.getPetalGaleScale();
    const petalWind =
      !isShowcase && this.petalGaleIntensity > 0.01 && galeScale > 0.001
        ? { x: this.petalWindDirX, z: this.petalWindDirZ, strength: this.petalGaleIntensity * galeScale }
        : undefined;
    const res = this.lanternFloats.update(dt, tide, flowMul, wallSegments, petalWind);

    for (const r of res.wakeRipples) {
      this.particles.emitRippleRing(r.x, r.z, 0.34, 1.55, 0xffd27d, 0.36, 0.72);
    }

    for (const defl of res.wallDeflections) {
      const flow = getRiverBaseFlow(defl.wallX, defl.wallZ, tide, flowMul);
      this.particles.emitSumiWatercolorSplash(
        defl.wallX,
        defl.wallZ,
        defl.x - defl.wallX,
        defl.z - defl.wallZ,
        flow.x,
        flow.z,
        0.72,
        0xffcc70,
      );
      const pan = THREE.MathUtils.clamp(defl.wallX / 14, -0.85, 0.85);
      this.audio.playInkWallStroke(pan, 0.55, 0.32);
    }

    if (isShowcase) return;

    // Collect drifting paper lanterns when any passing vessel touches or sails through them
    for (let i = this.lanternFloats.lanterns.length - 1; i >= 0; i--) {
      const lantern = this.lanternFloats.lanterns[i];
      for (const b of this.boats) {
        if (b.dying !== 'none') continue;
        const dist = Math.hypot(b.x - lantern.x, b.z - lantern.z);
        if (dist < lantern.radius + b.radius + 0.45) {
          const lx = lantern.x;
          const lz = lantern.z;
          this.lanternFloats.removeAt(i);
          this.lanternsCollected += 1;
          this.score += 30;
          this.ink = Math.min(MAX_INK, this.ink + LANTERN_INK_BOOST);
          this.lanternInkBuffTimer = LANTERN_BUFF_DURATION;
          b.hopVy = Math.max(b.hopVy, 1.9);

          const pan = THREE.MathUtils.clamp(lx / 14, -0.85, 0.85);
          this.audio.playLanternCollect(pan, 0.72);
          this.particles.emitLanternCollect(lx, 0.2, lz);
          this.world.triggerWaterShockwave(lx, lz, 2.8);
          this.events.emit('callout', {
            title: 'Paper Lantern Collected! +30',
            subtitle: `+${LANTERN_INK_BOOST} Ink & 5s Lantern Ink Recharge Boost`,
            tone: 'gold',
          });
          this.broadcastState();
          break;
        }
      }
    }
  }

  private updateWaterLilies(dt: number, isShowcase: boolean): void {
    if (!this.waterLilies) return;

    const maxLilies = isShowcase ? 1 : MAX_ACTIVE_WATER_LILIES;
    this.waterLilySpawnTimer -= dt;
    if (this.waterLilySpawnTimer <= 0 && this.waterLilies.lilies.length < maxLilies) {
      this.waterLilies.spawn();
      this.waterLilySpawnTimer = isShowcase ? 14.0 : 12.5 + Math.random() * 4.5;
    }

    const wallSegments: LanternWallSeg[] = [];
    if (!isShowcase) {
      for (const w of this.walls) {
        if (w.age >= w.maxAge || w.points.length < 2) continue;
        for (let k = 0; k < w.points.length - 1; k++) {
          wallSegments.push({
            ax: w.points[k].x,
            az: w.points[k].z,
            bx: w.points[k + 1].x,
            bz: w.points[k + 1].z,
          });
        }
      }
    }

    const boatSamples = this.boats
      .filter((b) => b.dying === 'none' && !b.isPlane)
      .map((b) => ({ x: b.x, z: b.z, vx: b.vx, vz: b.vz, radius: b.radius }));

    const tide = TIDE_PHASES[this.tideIndex];
    const flowMul = isShowcase ? 0.75 : this.levelConfig.currentSpeedMul;
    const galeScale = this.getPetalGaleScale();
    const petalWind =
      !isShowcase && this.petalGaleIntensity > 0.01 && galeScale > 0.001
        ? { x: this.petalWindDirX, z: this.petalWindDirZ, strength: this.petalGaleIntensity * galeScale }
        : undefined;

    const res = this.waterLilies.update(dt, tide, flowMul, wallSegments, boatSamples, petalWind);

    for (const r of res.wakeRipples) {
      this.particles.emitRippleRing(r.x, r.z, 0.36, 1.6, 0x9ce8ca, 0.36, 0.8);
    }

    for (const defl of res.wallDeflections) {
      const flow = getRiverBaseFlow(defl.wallX, defl.wallZ, tide, flowMul);
      this.particles.emitSumiWatercolorSplash(
        defl.wallX,
        defl.wallZ,
        defl.x - defl.wallX,
        defl.z - defl.wallZ,
        flow.x,
        flow.z,
        0.72,
        0x8de6c5,
      );
      const pan = THREE.MathUtils.clamp(defl.wallX / 14, -0.85, 0.85);
      this.audio.playInkWallStroke(pan, 0.5, 0.28);
    }

    if (isShowcase) return;

    for (const arrival of res.harborArrivals) {
      this.liliesGuided += 1;
      this.score += WATER_LILY_HARBOR_BONUS;
      this.ink = Math.min(MAX_INK, this.ink + WATER_LILY_INK_REFILL);

      const unlockRes = this.storage.recordWaterLilyCollected(this.boatsSaved);
      this.audio.playWaterLilyHarbor(0.7);
      this.particles.emitGoldenHarborCelebration(arrival.x, arrival.z);
      this.particles.emitRippleRing(arrival.x, arrival.z, 0.6, 4.4, 0xffbdd4, 0.85, 1.1);

      for (const stId of unlockRes.newlyUnlockedStamps) {
        const stCfg = SUMIE_STAMPS.find((s) => s.id === stId);
        if (stCfg) {
          this.events.emit('stampUnlocked', { stampId: stId, stampName: stCfg.name });
        }
      }

      if (unlockRes.unlockedSkinId) {
        const skin = BOAT_SKINS.find((s) => s.id === unlockRes.unlockedSkinId);
        const skinName = skin?.name ?? unlockRes.unlockedSkinId;
        this.events.emit('skinUnlocked', { skinId: unlockRes.unlockedSkinId, skinName });
        const stCfg =
          unlockRes.newlyUnlockedStamps.length > 0
            ? SUMIE_STAMPS.find((s) => s.id === unlockRes.newlyUnlockedStamps[0])
            : null;
        this.events.emit('callout', {
          title: `Water Lily Guided! +${WATER_LILY_HARBOR_BONUS}`,
          subtitle: stCfg
            ? `Rare Skin: ${skinName} & Stamp: ${stCfg.glyph} ${stCfg.name} Unlocked!`
            : `Rare Origami Skin Unlocked: ${skinName}!`,
          tone: 'sakura',
        });
      } else if (unlockRes.newlyUnlockedStamps.length > 0) {
        const stCfg = SUMIE_STAMPS.find((s) => s.id === unlockRes.newlyUnlockedStamps[0]);
        this.events.emit('callout', {
          title: `Water Lily Guided! +${WATER_LILY_HARBOR_BONUS}`,
          subtitle: `Sumi-e Stamp Unlocked: ${stCfg?.glyph ?? ''} ${stCfg?.name ?? ''}!`,
          tone: 'jade',
        });
      } else {
        this.events.emit('callout', {
          title: `Water Lily Guided! +${WATER_LILY_HARBOR_BONUS}`,
          subtitle: `+${WATER_LILY_INK_REFILL} Ink · Rare Lily Collection Complete (${unlockRes.totalLilies})`,
          tone: 'jade',
        });
      }

      this.broadcastState();
    }
  }

  private updateSumiStamps(dt: number): void {
    if (!this.sumiStamps) return;

    const boatSamples = this.boats
      .filter((b) => b.dying === 'none')
      .map((b) => ({ id: b.id, x: b.x, z: b.z, radius: b.radius }));

    const triggers = this.sumiStamps.update(dt, boatSamples);
    for (const trig of triggers) {
      const boat = this.boats.find((b) => b.id === trig.boatId && b.dying === 'none');
      if (!boat) continue;

      this.stampBuffsApplied += 1;
      const pan = THREE.MathUtils.clamp(boat.x / 14, -0.85, 0.85);
      this.audio.playStampBuff(trig.stampId, pan, 0.52);
      this.particles.emitRippleRing(boat.x, boat.z, 0.5, 2.4, trig.config.ringHex, 0.72, 0.7);
      boat.hopVy = Math.max(boat.hopVy, 1.55);

      if (trig.stampId === 'wind') {
        boat.stampWindTimer = Math.max(boat.stampWindTimer, trig.config.buffDuration);
        this.particles.emitOrigamiSparkleTrail(boat.x, 0.35, boat.z, boat.vx, boat.vz, 'boost', 4);
      } else if (trig.stampId === 'tortoise') {
        boat.stampTortoiseTimer = Math.max(boat.stampTortoiseTimer, trig.config.buffDuration);
        this.particles.emitOrigamiSparkleTrail(boat.x, 0.35, boat.z, boat.vx, boat.vz, 'shield', 4);
      } else if (trig.stampId === 'lotus') {
        boat.stampLotusTimer = Math.max(boat.stampLotusTimer, trig.config.buffDuration);
        this.score += 25;
        this.ink = Math.min(MAX_INK, this.ink + 10);
        this.particles.emitGoldSparkle(boat.x, 0.4, boat.z, 8);
      }
      this.broadcastState();
    }
  }

  private updateSwan(dt: number, isShowcase: boolean): void {
    if (!this.swan) return;
    if (this.swanCalloutCooldown > 0) {
      this.swanCalloutCooldown = Math.max(0, this.swanCalloutCooldown - dt);
    }

    const tide = TIDE_PHASES[this.tideIndex];
    const flowMul = isShowcase ? 0.92 : this.levelConfig.currentSpeedMul;
    const samples: SwanBoatSample[] = [];
    for (const b of this.boats) {
      samples.push({
        id: b.id,
        x: b.x,
        z: b.z,
        vx: b.vx,
        vz: b.vz,
        radius: b.radius,
        mass: b.mass,
        baseSpeed: b.baseSpeed,
        isPlane: b.isPlane,
        dying: b.dying,
      });
    }

    const res = this.swan.update(dt, this.elapsed, samples, tide, flowMul, isShowcase);

    if (res.rippleTick) {
      this.particles.emitRippleRing(this.swan.x, this.swan.z, 0.32, 1.55, 0xfdf9f0, 0.36, 0.65);
    }
    if (res.sparkleTick) {
      this.particles.emitGoldSparkle(this.swan.x, 0.36, this.swan.z, 1);
    }

    for (const nudge of res.nudges) {
      const boat = this.boats.find((b) => b.id === nudge.boatId && b.dying === 'none');
      if (!boat) continue;

      // Gently guide the lost boat back toward the main navigable river current
      boat.vx = boat.vx * 0.35 + nudge.pushVx * 0.65;
      boat.vz = boat.vz * 0.35 + nudge.pushVz * 0.65;
      boat.hopVy = Math.max(boat.hopVy, 1.85);
      boat.spinVelocity *= 0.4;

      this.particles.emitSwanFeatherPuff(nudge.x, 0.25, nudge.z);
      const pan = THREE.MathUtils.clamp(nudge.x / 14, -0.85, 0.85);
      this.audio.playSwanGuide(pan, 0.56);

      if (this.swanCalloutCooldown <= 0) {
        this.swanCalloutCooldown = 4.5;
        this.events.emit('callout', {
          title: 'Origami Swan Guide',
          subtitle: 'Nudged drifting vessel back to the main current',
          tone: 'gold',
        });
      }
      this.broadcastState();
    }
  }

  private applyShrineUpgrade(b: BoatEntity, shrine: PaperShrineEntity): boolean {
    if (shrine.def.upgrade === 'reinforced') {
      if (b.reinforcedArmor >= 2) return false;
      b.reinforcedArmor = 2;
      b.shrineUpgradeCooldown = 2.0;
      if (!b.reinforcedOverlay) {
        b.reinforcedOverlay = this.world.createReinforcedArmorOverlay(b.radius);
        b.mesh.add(b.reinforcedOverlay);
      }
      b.hopVy = Math.max(b.hopVy, 2.6);
      this.boatsUpgradedReinforced += 1;
      this.score += 25;
      const pan = THREE.MathUtils.clamp(b.x / 14, -0.85, 0.85);
      this.audio.playShrineUpgrade(pan, 'reinforced', 0.64);
      this.particles.emitShrineUpgradeBurst(b.x, b.flightY + 0.15, b.z, 'reinforced');
      this.events.emit('callout', {
        title: 'Reinforced Vessel! +25',
        subtitle: 'Paper armor absorbs 2 hazard hits safely',
        tone: 'ink',
      });
      this.broadcastState();
      return true;
    }

    if (b.isSpeedSkiff) return false;
    b.isSpeedSkiff = true;
    b.shrineUpgradeCooldown = 2.0;
    if (!b.speedOverlay) {
      b.speedOverlay = this.world.createSpeedSkiffOverlay(b.radius);
      b.mesh.add(b.speedOverlay);
    }
    b.hopVy = Math.max(b.hopVy, 2.6);
    // Give an immediate crisp forward current burst
    const spd = Math.hypot(b.vx, b.vz);
    if (spd > 0.2) {
      b.vx *= 1.35;
      b.vz *= 1.35;
    }
    this.boatsUpgradedSpeed += 1;
    this.score += 25;
    const pan = THREE.MathUtils.clamp(b.x / 14, -0.85, 0.85);
    this.audio.playShrineUpgrade(pan, 'speed', 0.64);
    this.particles.emitShrineUpgradeBurst(b.x, b.flightY + 0.15, b.z, 'speed');
    this.events.emit('callout', {
      title: 'Speed Skiff Upgraded! +25',
      subtitle: 'Swift current-riding speed with crisp wakes',
      tone: 'gold',
    });
    this.broadcastState();
    return true;
  }

  private isBoatProtected(b: BoatEntity): boolean {
    return b.hasShield || b.reinforcedArmor > 0;
  }

  private consumeShield(b: BoatEntity, hazardLabel: string, pushX = 0, pushZ = 0): void {
    const usedWard = b.hasShield;
    if (usedWard) {
      b.hasShield = false;
      if (b.shieldOverlay) {
        b.mesh.remove(b.shieldOverlay);
        b.shieldOverlay = null;
      }
    } else if (b.reinforcedArmor > 0) {
      b.reinforcedArmor -= 1;
      if (b.reinforcedArmor <= 0 && b.reinforcedOverlay) {
        b.mesh.remove(b.reinforcedOverlay);
        b.reinforcedOverlay = null;
      }
    }
    b.shieldInvulnTimer = 1.15;
    if (pushX !== 0 || pushZ !== 0) {
      const len = Math.hypot(pushX, pushZ) || 1;
      b.vx = (pushX / len) * Math.max(3.6, b.baseSpeed);
      b.vz = (pushZ / len) * Math.max(3.6, b.baseSpeed);
    }
    b.hopVy = Math.max(b.hopVy, 2.4);
    this.particles.emitShieldBlock(b.x, b.flightY + 0.15, b.z);
    this.audio.playShieldBlock();
    this.triggerShake(0.28, 0.18);
    this.events.emit('callout', {
      title: usedWard ? 'Ink Ward Blocked!' : 'Reinforced Hull Held!',
      subtitle: usedWard
        ? `${hazardLabel} absorbed safely`
        : b.reinforcedArmor > 0
          ? `${hazardLabel} deflected · 1 armor layer left`
          : `${hazardLabel} deflected · armor spent`,
      tone: 'ink',
    });
    this.broadcastState();
  }

  private handleLotusExplosion(bx: number, bz: number, blastRadius: number, blastForce: number): void {
    this.particles.emitLotusExplosion(bx, bz, blastRadius);
    if (this.screen === 'playing') {
      this.audio.play('lotus_boom', 0.74);
      this.triggerShake(0.46, 0.28);
    }

    // Expanding watercolor ripple wave knocks nearby paper boats away (blocked by well-placed Ink Walls!)
    for (const b of this.boats) {
      if (b.dying !== 'none' || b.isPlane) continue;
      const dx = b.x - bx;
      const dz = b.z - bz;
      const dist = Math.hypot(dx, dz);
      if (dist < blastRadius + b.radius * 0.5) {
        // Check whether an active Ink Wall blocks/deflects the lotus ripple wave
        const wallBlock = this.findWhirlpoolWallBlock(b.x, b.z, bx, bz);
        if (wallBlock) {
          this.lotusBlastsBlocked += 1;
          this.score += 35;
          const blockFlow = getRiverBaseFlow(
            wallBlock.x,
            wallBlock.z,
            TIDE_PHASES[this.tideIndex],
            this.levelConfig.currentSpeedMul,
          );
          this.particles.emitWallVortexDeflect(wallBlock.x, wallBlock.z, bx, bz);
          this.particles.emitSumiWatercolorSplash(
            wallBlock.x,
            wallBlock.z,
            wallBlock.x - bx,
            wallBlock.z - bz,
            blockFlow.x,
            blockFlow.z,
            1.25,
            0x3b8ea5,
          );
          this.audio.playWhirlpoolWallDeflect(
            THREE.MathUtils.clamp(wallBlock.x / 14, -0.85, 0.85),
            0.58,
          );
          this.events.emit('callout', {
            title: 'Lotus Blast Deflected! +35',
            subtitle: 'Ink Wall shielded vessel from the ripple wave',
            tone: 'ink',
          });
          this.broadcastState();
          continue;
        }

        if (b.shieldInvulnTimer > 0) continue;
        if (this.isBoatProtected(b)) {
          this.consumeShield(b, 'Lotus Blast', dx, dz);
          continue;
        }
        const nx = dist > 0.01 ? dx / dist : Math.cos(b.id * 1.9);
        const nz = dist > 0.01 ? dz / dist : Math.sin(b.id * 1.9);
        const falloff = Math.pow(Math.max(0.15, 1 - dist / (blastRadius + b.radius * 0.5)), 0.72);
        const impulse = (blastForce * (0.45 + 0.55 * falloff)) / Math.pow(b.mass, 0.65);

        b.vx += nx * impulse;
        b.vz += nz * impulse;
        b.hopVy = Math.max(b.hopVy, (3.8 * falloff) / Math.pow(b.mass, 0.38));
        b.spinVelocity += (b.id % 2 === 0 ? 1 : -1) * (9.5 * falloff) / Math.sqrt(b.mass);
        this.particles.emitSplash(b.x, b.z, 0xf7e6d4, 8);
      }
    }
  }

  private updateWalls(dt: number): void {
    const tide = TIDE_PHASES[this.tideIndex];
    const flowMul = this.levelConfig.currentSpeedMul;
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      w.age += dt;
      const remaining = w.maxAge - w.age;

      // Ambient sumi-e ink wash trails & watercolor spray where rushing river water curls around active ink walls
      if (remaining > 0.15 && w.points.length >= 2) {
        const segCount = w.points.length - 1;
        const emitChance = Math.min(0.88, dt * (5.2 + segCount * 1.15));
        if (Math.random() < emitChance) {
          const k = Math.floor(Math.random() * segCount);
          const a = w.points[k];
          const b = w.points[k + 1];
          const t = Math.random();
          const px = a.x + (b.x - a.x) * t;
          const pz = a.z + (b.z - a.z) * t;
          const segLen = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const wx = (b.x - a.x) / segLen;
          const wz = (b.z - a.z) / segLen;
          const flow = getRiverBaseFlow(px, pz, tide, flowMul);
          // Cross-flow magnitude: perpendicular rushing water creates richer watercolor dispersion
          const cross = Math.abs(flow.x * wz - flow.z * wx);
          const intensity = THREE.MathUtils.clamp(0.75 + cross * 0.22, 0.75, 1.35);
          this.particles.emitSumiInkWallTrail(px, pz, flow.x, flow.z, wx, wz, intensity);
        }
      }

      if (remaining <= WALL_WARN_WINDOW && remaining > 0) {
        const warnT = 1 - remaining / WALL_WARN_WINDOW;
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * (10 + warnT * 10));
        w.material.emissive.setRGB(0.08 + pulse * 0.16, 0.18 + pulse * 0.32, 0.32 + pulse * 0.44);
        w.material.emissiveIntensity = 0.45 + pulse * 0.75;
      }

      if (remaining <= WALL_FADE_WINDOW && remaining > 0) {
        const fade = remaining / WALL_FADE_WINDOW;
        const smoothFade = fade * fade * (3 - 2 * fade);
        w.material.opacity = smoothFade * 0.94;
        w.baseMaterial.opacity = smoothFade * 0.5;
        w.mesh.position.y = -(1 - smoothFade) * 0.62;
        if (!w.expireSoundPlayed) {
          w.expireSoundPlayed = true;
          this.audio.play('ink_expire', 0.35);
        }
        if (Math.random() < dt * 22 && w.points.length > 0) {
          const p = w.points[Math.floor(Math.random() * w.points.length)];
          const flow = getRiverBaseFlow(p.x, p.z, tide, flowMul);
          this.particles.emitSumiInkWallTrail(p.x, p.z, flow.x, flow.z, 1, 0, 1.05);
        }
      }

      if (remaining <= 0) {
        if (w.points.length > 0) {
          const stride = Math.max(1, Math.floor(w.points.length / 4));
          for (let k = 0; k < w.points.length; k += stride) {
            const p = w.points[k];
            const flow = getRiverBaseFlow(p.x, p.z, tide, flowMul);
            this.particles.emitSumiWatercolorSplash(p.x, p.z, flow.x, flow.z, flow.x, flow.z, 0.85);
          }
        }
        if (this.activeWall === w) {
          this.activeWall = null;
          this.isPointerDown = false;
        }
        this.scene.remove(w.mesh);
        this.scene.remove(w.baseMesh);
        w.mesh.geometry.dispose();
        w.baseMesh.geometry.dispose();
        w.material.dispose();
        w.baseMaterial.dispose();
        this.walls.splice(i, 1);
      }
    }
  }

  private updateBoats(dt: number, isShowcase: boolean): void {
    const tide = TIDE_PHASES[this.tideIndex];
    const flowMul = isShowcase ? 0.92 : this.levelConfig.currentSpeedMul;
    const whirlpools = this.world.activeWhirlpools;
    let maxWhirlpoolProx = 0;
    let dominantWhirlpoolPan = 0;
    if (!isShowcase && whirlpools.length > 0) {
      let avgX = 0;
      for (const wp of whirlpools) avgX += wp.x;
      dominantWhirlpoolPan = THREE.MathUtils.clamp((avgX / whirlpools.length) / 14, -0.85, 0.85);
    }

    for (let i = this.boats.length - 1; i >= 0; i--) {
      const b = this.boats[i];

      if (b.slapCooldown > 0) {
        b.slapCooldown = Math.max(0, b.slapCooldown - dt);
      }
      if (b.wallSplashCooldown > 0) {
        b.wallSplashCooldown = Math.max(0, b.wallSplashCooldown - dt);
      }
      if (b.shieldInvulnTimer > 0) {
        b.shieldInvulnTimer = Math.max(0, b.shieldInvulnTimer - dt);
      }
      if (b.whirlpoolBlockVfxTimer > 0) {
        b.whirlpoolBlockVfxTimer = Math.max(0, b.whirlpoolBlockVfxTimer - dt);
      }
      if (b.whirlpoolPullAudioCooldown > 0) {
        b.whirlpoolPullAudioCooldown = Math.max(0, b.whirlpoolPullAudioCooldown - dt);
      }
      if (b.dragonHitCooldown > 0) {
        b.dragonHitCooldown = Math.max(0, b.dragonHitCooldown - dt);
      }
      if (b.dragonRewardCooldown > 0) {
        b.dragonRewardCooldown = Math.max(0, b.dragonRewardCooldown - dt);
      }
      if (b.shrineUpgradeCooldown > 0) {
        b.shrineUpgradeCooldown = Math.max(0, b.shrineUpgradeCooldown - dt);
      }

      // 3D Origami Fold Transition Animation (squash + 360° crease-spin + midpoint mesh swap)
      let foldSpinY = 0;
      let foldScaleX = 1;
      let foldScaleY = 1;
      let foldScaleZ = 1;
      if (b.foldAnimTimer > 0) {
        b.foldAnimTimer += dt;
        const t = Math.min(1, b.foldAnimTimer / b.foldAnimDuration);
        const crease = Math.sin(t * Math.PI);
        foldSpinY = t * Math.PI * 2;
        foldScaleX = 1 - crease * 0.42;
        foldScaleZ = 1 - crease * 0.38;
        foldScaleY = 1 + crease * 0.52;

        if (!b.foldAnimSwapped && t >= 0.48) {
          b.foldAnimSwapped = true;
          if (b.foldTargetForm === 'plane') {
            if (!b.planeModel) {
              b.planeModel = this.world.createPaperPlaneMesh(this.getCurrentSkin(), b.isGolden);
              b.mesh.add(b.planeModel);
            }
            b.boatModel.visible = false;
            b.planeModel.visible = true;
            b.isPlane = true;
            b.planeTimer = PLANE_DURATION;
          } else if (b.foldTargetForm === 'shield') {
            b.hasShield = true;
            if (!b.shieldOverlay) {
              b.shieldOverlay = this.world.createShieldWardOverlay(b.radius);
              b.mesh.add(b.shieldOverlay);
            }
          } else if (b.foldTargetForm === 'boat') {
            b.isPlane = false;
            b.boatModel.visible = true;
            if (b.planeModel) b.planeModel.visible = false;
            this.particles.emitSplash(b.x, b.z, 0xeef8fa, 12);
          }
        }

        if (t >= 1) {
          b.foldAnimTimer = 0;
          foldSpinY = 0;
          foldScaleX = 1;
          foldScaleY = 1;
          foldScaleZ = 1;
        }
      }

      // Paper Plane flight duration countdown & smooth landing fold
      if (b.isPlane) {
        b.planeTimer -= dt;
        b.flightY = THREE.MathUtils.lerp(b.flightY, 1.05, Math.min(1, dt * 6.5));
        if (b.planeTimer <= 0 && b.foldAnimTimer === 0) {
          b.foldAnimTimer = 0.001;
          b.foldAnimDuration = 0.36;
          b.foldAnimSwapped = false;
          b.foldTargetForm = 'boat';
          this.audio.playOrigamiFold('plane');
        }
      } else {
        b.flightY = THREE.MathUtils.lerp(b.flightY, 0, Math.min(1, dt * 7.0));
      }

      // Handle dying / harbor exit animations
      if (b.dying !== 'none') {
        b.dyingTimer += dt;
        b.targetRing.visible = false;
        if (b.dying === 'waterfall') {
          b.x += b.vx * dt;
          b.z += b.vz * dt;
          b.mesh.position.set(b.x, 0.12 - b.dyingTimer * b.dyingTimer * 8.5, b.z);
          b.mesh.rotation.x += dt * 3.5;
        } else if (b.dying === 'whirlpool') {
          b.mesh.position.y -= dt * 1.8;
          b.mesh.rotation.y += dt * 9.0;
          b.mesh.scale.setScalar(Math.max(0.05, 1 - b.dyingTimer * 1.4));
        } else if (b.dying === 'saved') {
          b.mesh.position.y += dt * 0.6;
          b.mesh.scale.setScalar(Math.max(0.05, 1 - b.dyingTimer * 1.8));
        }
        if (b.dyingTimer >= 0.65) {
          this.scene.remove(b.mesh);
          this.boats.splice(i, 1);
        }
        continue;
      }

      // Tick active Sumi-e Calligraphy Stamp buffs on this vessel
      if (b.stampWindTimer > 0) b.stampWindTimer = Math.max(0, b.stampWindTimer - dt);
      if (b.stampTortoiseTimer > 0) b.stampTortoiseTimer = Math.max(0, b.stampTortoiseTimer - dt);
      if (b.stampLotusTimer > 0) {
        b.stampLotusTimer = Math.max(0, b.stampLotusTimer - dt);
        if (!isShowcase) {
          this.ink = Math.min(MAX_INK, this.ink + 7.0 * dt);
        }
      }

      // 1. Base river flow + tidal shift + level current speed + tempest paper-rain gust boost + Speed Skiff / Wind Stamp boost
      const flow = getRiverBaseFlow(b.x, b.z, tide, flowMul);
      const tempestSpeedMul =
        !isShowcase && this.tempestIntensity > 0.01
          ? 1 + this.tempestIntensity * 0.28 + this.tempestGustPulse * 0.34
          : 1.0;
      const speedSkiffMul = b.isSpeedSkiff ? 1.42 : 1.0;
      const windStampMul = b.stampWindTimer > 0 ? 1.45 : 1.0;
      const effectiveBaseSpeed =
        (b.isPlane ? b.baseSpeed * PLANE_SPEED_MUL : b.baseSpeed * speedSkiffMul * windStampMul) * tempestSpeedMul;
      const speedRatio = effectiveBaseSpeed / 3.5;
      let targetVx = flow.x * speedRatio;
      let targetVz = flow.z * speedRatio;
      const tortoiseFactor = b.stampTortoiseTimer > 0 ? 0.25 : 1.0;
      if (!isShowcase && this.tempestIntensity > 0.01) {
        const gustPush =
          ((0.55 * this.tempestIntensity + 1.15 * this.tempestGustPulse) / Math.pow(b.mass, 0.35)) * tortoiseFactor;
        targetVx += this.tempestWindDirX * gustPush;
        targetVz += this.tempestWindDirZ * gustPush;
      }
      // Cherry Blossom Petal Gale breeze scaled by Petal Gale Intensity slider (0%..200%) & Tortoise Ward stability
      const galeScale = this.getPetalGaleScale();
      if (!isShowcase && this.petalGaleIntensity > 0.01 && galeScale > 0.001) {
        const massStability = 1 / Math.pow(b.mass, 0.62);
        const armorStability = b.hasShield || b.reinforcedArmor > 0 ? 0.52 : 1.0;
        const planeFactor = b.isPlane ? 0.55 : 1.0;
        const gustWave = 0.72 + 0.28 * Math.sin(this.elapsed * 2.1 + b.id * 1.3);
        const breezePush =
          1.05 *
          this.petalGaleIntensity *
          galeScale *
          gustWave *
          massStability *
          armorStability *
          planeFactor *
          tortoiseFactor;
        targetVx += this.petalWindDirX * breezePush;
        targetVz += this.petalWindDirZ * breezePush * 0.52;
      }

      // 2. Ink walls redirect local current & physically deflect boats with archetype-distinct momentum
      const wallAgility = 1 / Math.pow(b.mass, 0.52);
      for (const wall of this.walls) {
        const pts = wall.points;
        for (let k = 0; k < pts.length - 1; k++) {
          const a = pts[k];
          const c = pts[k + 1];
          const abx = c.x - a.x;
          const abz = c.z - a.z;
          const lenSq = abx * abx + abz * abz;
          if (lenSq < 0.0001) continue;
          const t = Math.max(0, Math.min(1, ((b.x - a.x) * abx + (b.z - a.z) * abz) / lenSq));
          const cx = a.x + abx * t;
          const cz = a.z + abz * t;
          const dx = b.x - cx;
          const dz = b.z - cz;
          const dist = Math.hypot(dx, dz);

          // Local current redirection aura (nimble skiffs respond sharply; heavy galleons need longer lead walls)
          if (dist < 3.4) {
            const len = Math.sqrt(lenSq);
            let tx = abx / len;
            let tz = abz / len;
            if (tx * targetVx + tz * targetVz < 0) {
              tx = -tx;
              tz = -tz;
            }
            const w = Math.min(0.88, (1 - dist / 3.4) * 0.68 * Math.min(1.25, wallAgility));
            targetVx = targetVx * (1 - w) + tx * effectiveBaseSpeed * 1.18 * w;
            targetVz = targetVz * (1 - w) + tz * effectiveBaseSpeed * 1.18 * w;
          }

          // Physical solid collision with ink wall (distinct Skiff bounce vs Galleon heavy glide!)
          const minSep = b.radius + 0.34;
          if (dist < minSep && dist > 0.0001) {
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = minSep - dist;
            b.x += nx * overlap;
            b.z += nz * overlap;

            const vn = b.vx * nx + b.vz * nz;
            if (vn < 0) {
              b.vx -= (1 + b.wallBounce) * vn * nx;
              b.vz -= (1 + b.wallBounce) * vn * nz;
              const len = Math.sqrt(lenSq);
              let tx = abx / len;
              let tz = abz / len;
              if (tx * b.vx + tz * b.vz < 0) {
                tx = -tx;
                tz = -tz;
              }
              const boost = 1.05 / Math.pow(b.mass, 0.58);
              b.vx += tx * boost;
              b.vz += tz * boost;

              // Painterly sumi-e ink wash & watercolor dispersion splash on boat deflection!
              if (b.wallSplashCooldown <= 0) {
                b.wallSplashCooldown = 0.24;
                const impactStr = THREE.MathUtils.clamp(0.7 + Math.abs(vn) * 0.16 + b.mass * 0.08, 0.72, 1.45);
                this.particles.emitSumiWatercolorSplash(
                  cx,
                  cz,
                  nx,
                  nz,
                  flow.x,
                  flow.z,
                  impactStr,
                  b.isGolden ? 0xffd54f : undefined,
                );
                const pan = THREE.MathUtils.clamp(cx / 14, -0.85, 0.85);
                this.audio.playInkWallSplash(pan, impactStr * 0.85, 0.46);
              }
            }
          }
        }
      }

      // 3. Whirlpool radial vortex pull & boat spin torque (blocked by active ink walls & flown over by Paper Planes!)
      let vortexInfluence = 0;
      if (!isShowcase && !b.isPlane) {
        for (const wp of whirlpools) {
          const dx = wp.x - b.x;
          const dz = wp.z - b.z;
          const dist = Math.hypot(dx, dz);
          const acousticRadius = wp.outerRadius * 1.65;

          if (dist < acousticRadius && dist > 0.01) {
            const wallBlock =
              dist < wp.outerRadius ? this.findWhirlpoolWallBlock(b.x, b.z, wp.x, wp.z) : null;
            if (!wallBlock) {
              const prox = THREE.MathUtils.clamp(
                1 - (dist - wp.killRadius) / Math.max(0.5, acousticRadius - wp.killRadius),
                0,
                1,
              );
              if (prox > maxWhirlpoolProx) {
                maxWhirlpoolProx = prox;
                dominantWhirlpoolPan = THREE.MathUtils.clamp(wp.x / 14, -0.85, 0.85);
              }
            } else {
              // Blocked by an active ink wall: subtle attenuated proximity + deflection VFX & audio whoosh
              this.whirlpoolBlockedCount += 1;
              if (b.whirlpoolBlockVfxTimer <= 0) {
                b.whirlpoolBlockVfxTimer = 0.24;
                this.particles.emitWallVortexDeflect(wallBlock.x, wallBlock.z, wp.x, wp.z);
                this.audio.playWhirlpoolWallDeflect(
                  THREE.MathUtils.clamp(wallBlock.x / 14, -0.85, 0.85),
                  0.52,
                );
              }
              continue;
            }
          }

          if (dist < wp.outerRadius && dist > 0.01) {
            const falloff = Math.pow(1 - dist / wp.outerRadius, 1.3);
            vortexInfluence = Math.max(vortexInfluence, falloff * tortoiseFactor);
            const pull = ((wp.strength * falloff) / Math.pow(b.mass, 0.52)) * tortoiseFactor;
            const rx = dx / dist;
            const rz = dz / dist;
            const tx = -rz * wp.direction;
            const tz = rx * wp.direction;
            b.vx += (rx * pull * 1.1 + tx * pull * 1.25) * dt * 2.4;
            b.vz += (rz * pull * 1.1 + tz * pull * 1.25) * dt * 2.4;
            b.spinVelocity += wp.direction * falloff * (9.5 / Math.sqrt(b.mass)) * tortoiseFactor * dt;

            if (falloff > 0.36 && b.whirlpoolPullAudioCooldown <= 0) {
              b.whirlpoolPullAudioCooldown = 1.35;
              this.audio.playWhirlpoolPullWhoosh(
                THREE.MathUtils.clamp(wp.x / 14, -0.85, 0.85),
                0.35 + falloff * 0.45,
              );
            }

            if (dist < wp.killRadius) {
              if (b.shieldInvulnTimer > 0) continue;
              if (b.stampTortoiseTimer > 0) {
                // Tortoise Ward deflects the boat safely outside the whirlpool rim!
                b.x = wp.x - rx * (wp.killRadius + 1.3);
                b.z = wp.z - rz * (wp.killRadius + 1.3);
                b.vx = -rx * 2.4;
                b.vz = -rz * 2.4;
                b.shieldInvulnTimer = 0.65;
                this.particles.emitRippleRing(b.x, b.z, 0.5, 2.5, 0x7ee0ba, 0.72, 0.65);
                break;
              }
              if (this.isBoatProtected(b)) {
                // Push safely outside whirlpool rim
                b.x = wp.x - rx * (wp.killRadius + 1.25);
                b.z = wp.z - rz * (wp.killRadius + 1.25);
                this.consumeShield(b, 'Whirlpool', -rx, -rz);
                break;
              }
              this.loseBoat(b, 'whirlpool', 'Sunk in Whirlpool');
              break;
            }
          }
        }
      }
      if (b.dying !== 'none') continue;

      // 4. Integrate velocity with distinct archetype drag/mass inertia!
      const accelRate = ((1.65 * b.drag) / Math.pow(b.mass, 0.55)) * dt;
      b.vx += (targetVx - b.vx) * Math.min(1, accelRate);
      b.vz += (targetVz - b.vz) * Math.min(1, accelRate);

      const spd = Math.hypot(b.vx, b.vz);
      const maxSpd = Math.max(effectiveBaseSpeed * 2.1, b.isPlane ? 13.5 : 8.8);
      if (spd > maxSpd) {
        b.vx = (b.vx / spd) * maxSpd;
        b.vz = (b.vz / spd) * maxSpd;
      }

      b.x += b.vx * dt;
      b.z += b.vz * dt;

      // 5. Boat-to-boat mass-weighted elastic separation (skip if one is airborne)
      for (let j = i - 1; j >= 0; j--) {
        const o = this.boats[j];
        if (o.dying !== 'none' || b.isPlane !== o.isPlane) continue;
        const dx = b.x - o.x;
        const dz = b.z - o.z;
        const dist = Math.hypot(dx, dz);
        const minD = b.radius + o.radius;
        if (dist < minD && dist > 0.001) {
          const nx = dx / dist;
          const nz = dz / dist;
          const totalMass = b.mass + o.mass;
          const pushB = (minD - dist) * (o.mass / totalMass);
          const pushO = (minD - dist) * (b.mass / totalMass);
          b.x += nx * pushB;
          b.z += nz * pushB;
          o.x -= nx * pushO;
          o.z -= nz * pushO;
        }
      }

      // 6. Riverbank containment
      const sdf = getRiverSignedDistance(b.x, b.z);
      if (sdf > -b.radius * 0.55) {
        const n = getBankNormal(b.x, b.z);
        const pen = sdf + b.radius * 0.55;
        b.x -= n.x * pen;
        b.z -= n.z * pen;
        const vn = b.vx * n.x + b.vz * n.z;
        if (vn > 0) {
          b.vx -= 1.25 * vn * n.x;
          b.vz -= 1.25 * vn * n.z;
        }
      }

      // 7. Rock hazard collisions (Paper Planes fly right over river rocks!)
      if (!isShowcase && !b.isPlane) {
        for (const rock of this.world.activeRocks) {
          const dx = b.x - rock.x;
          const dz = b.z - rock.z;
          const dist = Math.hypot(dx, dz);
          const hitR = rock.radius + b.radius * 0.72;
          if (dist < hitR) {
            const nx = dx / (dist || 1);
            const nz = dz / (dist || 1);
            const impactSpd = Math.hypot(b.vx, b.vz);
            if (impactSpd > 2.45 && b.shieldInvulnTimer <= 0) {
              if (this.isBoatProtected(b)) {
                b.x += nx * (hitR - dist + 0.35);
                b.z += nz * (hitR - dist + 0.35);
                this.consumeShield(b, 'River Rock', nx, nz);
                break;
              }
              this.loseBoat(b, 'rock', 'Wrecked on Rocks');
              break;
            } else {
              b.x += nx * (hitR - dist + 0.15);
              b.z += nz * (hitR - dist + 0.15);
              b.vx += nx * 1.4;
              b.vz += nz * 1.4;
            }
          }
        }
      }
      if (b.dying !== 'none') continue;

      // 8. Waterfall spillways
      if (!isShowcase && !b.isPlane) {
        for (const wf of WATERFALLS) {
          const dist = Math.hypot(b.x - wf.x, b.z - wf.z);
          if (dist < 2.2) {
            this.loseBoat(b, 'waterfall', 'Swept Over Waterfall');
            break;
          }
        }
      }
      if (b.dying !== 'none') continue;

      // 9. Sea-Monster Tentacle Slap-Away Hazard!
      if (!isShowcase && !b.isPlane && b.slapCooldown <= 0) {
        for (const tent of this.world.tentacles) {
          if (tent.state !== 'slapping') continue;
          const dx = b.x - tent.spot.x;
          const dz = b.z - tent.spot.z;
          const dist = Math.hypot(dx, dz);
          if (dist < tent.spot.reach + b.radius * 0.45) {
            if (b.shieldInvulnTimer > 0) break;
            if (this.isBoatProtected(b)) {
              b.slapCooldown = 1.4;
              this.consumeShield(b, 'Tentacle Slap', dx, dz);
              break;
            }
            const radialX = dist > 0.01 ? dx / dist : 1;
            const radialZ = dist > 0.01 ? dz / dist : 0;
            // Combine outward knockback with whip-sweep tangent!
            const tangX = -radialZ * tent.slapSweepDir;
            const tangZ = radialX * tent.slapSweepDir;
            const slapDirX = radialX * 0.72 + tangX * 0.68;
            const slapDirZ = radialZ * 0.72 + tangZ * 0.68;
            const sLen = Math.hypot(slapDirX, slapDirZ) || 1;
            const nx = slapDirX / sLen;
            const nz = slapDirZ / sLen;

            const slapForce = (tent.spot.slapForce ?? 10.2) / Math.pow(b.mass, 0.62);
            b.vx = nx * slapForce;
            b.vz = nz * slapForce;
            b.hopVy = 4.6 / Math.pow(b.mass, 0.38);
            b.spinVelocity += tent.slapSweepDir * (14.5 / Math.sqrt(b.mass));
            b.slapCooldown = 1.4;

            this.particles.emitTentacleSlap(b.x, b.z, nx, nz);
            this.audio.playTentacleSlap(0.84, true);
            this.triggerShake(0.42, 0.24);
            this.events.emit('callout', {
              title: 'Tentacle Slap!',
              subtitle: 'Paper boat knocked off course',
              tone: 'warn',
            });
            break;
          }
        }
      }

      // 10. Floating Origami Lotus Bomb Proximity Trigger!
      if (!isShowcase && !b.isPlane) {
        for (const bomb of this.world.lotusBombs) {
          if (bomb.state !== 'idle') continue;
          const dist = Math.hypot(b.x - bomb.def.x, b.z - bomb.def.z);
          if (dist < bomb.def.triggerRadius + b.radius * 0.4) {
            this.world.triggerLotusArm(bomb);
            this.audio.play('lotus_arm', 0.56);
            this.particles.emitRippleRing(bomb.def.x, bomb.def.z, 0.4, 2.8, 0xe64833, 0.65, 0.72);
          }
        }
      }

      // 10b. Paper Shrine Waypoint Aura Upgrade Check!
      if (!isShowcase && !b.isPlane && b.shrineUpgradeCooldown <= 0 && this.shrines) {
        const activeShrines = this.shrines.findActiveShrinesForBoat(b.x, b.z, b.radius);
        for (const activeShrine of activeShrines) {
          if (this.applyShrineUpgrade(b, activeShrine)) {
            break;
          }
        }
      }

      // 11. Harbor arrival check!
      let saved = false;
      for (const h of HARBORS) {
        const dist = Math.hypot(b.x - h.x, b.z - h.z);
        if (dist < h.radius) {
          saved = true;
          if (isShowcase) {
            b.dying = 'saved';
            b.dyingTimer = 0;
          } else {
            this.saveBoat(b, h.id);
          }
          break;
        }
      }
      if (saved) continue;

      // Safety out-of-bounds cleanup
      if (b.z > 24.5 || b.z < -29 || Math.abs(b.x) > 25) {
        this.scene.remove(b.mesh);
        this.boats.splice(i, 1);
        continue;
      }

      // 12. Update 3D boat visual transform (archetype turn rate, banking, pitching, hop physics, fold anim, & wake)
      let turnRateNow = 0;
      if (spd > 0.18) {
        const targetHeading = Math.atan2(b.vx, b.vz);
        let diff = targetHeading - b.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const effectiveTurnRate = b.isPlane
          ? b.turnRate * 1.35
          : b.isSpeedSkiff
            ? b.turnRate * 1.3
            : b.turnRate;
        const stepHeading = diff * Math.min(1, dt * effectiveTurnRate);
        b.heading += stepHeading;
        turnRateNow = dt > 0.0001 ? stepHeading / dt : 0;
      }

      // Vertical hop physics from tentacle slaps / lotus bomb shockwaves / origami folds
      if (b.hopY > 0 || b.hopVy > 0) {
        b.hopVy -= 15.5 * dt;
        b.hopY += b.hopVy * dt;
        if (b.hopY <= 0) {
          b.hopY = 0;
          if (b.hopVy < -2.2 && !b.isPlane) {
            this.particles.emitSplash(b.x, b.z, 0xeef8fa, 10);
          }
          b.hopVy = 0;
        }
      }

      b.spinVelocity *= Math.exp(-3.4 * dt);
      b.spinOffset += b.spinVelocity * dt;
      if (vortexInfluence < 0.05) {
        b.spinOffset *= Math.exp(-2.8 * dt);
      }

      const bobFreq = b.isPlane ? 3.2 : b.kind === 'skiff' ? 3.8 : b.kind === 'galleon' ? 2.1 : 2.9;
      const bobAmp = b.isPlane ? 0.11 : b.kind === 'skiff' ? 0.085 : b.kind === 'galleon' ? 0.055 : 0.072;
      b.bobPhase += dt * (bobFreq + spd * 0.45);
      const bobY =
        0.11 +
        b.flightY +
        b.hopY +
        Math.sin(b.bobPhase) * bobAmp +
        Math.sin(b.bobPhase * 1.7 + b.id) * 0.02 -
        vortexInfluence * 0.24;

      const bankScale = b.isPlane ? 0.24 : b.kind === 'skiff' ? 0.17 : b.kind === 'galleon' ? 0.09 : 0.13;
      const petalSway =
        !isShowcase && this.petalGaleIntensity > 0.01 && galeScale > 0.001
          ? -this.petalWindDirX *
            0.15 *
            this.petalGaleIntensity *
            galeScale *
            tortoiseFactor *
            (1 / Math.pow(b.mass, 0.55)) *
            (b.hasShield || b.reinforcedArmor > 0 ? 0.52 : 1.0) *
            (0.75 + 0.25 * Math.sin(this.elapsed * 3.4 + b.id))
          : 0;
      const targetBank =
        THREE.MathUtils.clamp(-turnRateNow * bankScale, -0.45, 0.45) +
        Math.sin(b.bobPhase * 0.85) * 0.068 +
        vortexInfluence * 0.22 +
        petalSway;
      const targetPitch =
        THREE.MathUtils.clamp(-spd * 0.022 + b.hopVy * 0.06, -0.24, 0.24) +
        Math.cos(b.bobPhase * 0.72) * 0.06;

      b.bankAngle = THREE.MathUtils.lerp(b.bankAngle, targetBank, Math.min(1, dt * 7.5));
      b.pitchAngle = THREE.MathUtils.lerp(b.pitchAngle, targetPitch, Math.min(1, dt * 7.5));

      b.mesh.position.set(b.x, bobY, b.z);
      b.mesh.rotation.y = b.heading + b.spinOffset + foldSpinY;
      b.mesh.rotation.z = b.bankAngle;
      b.mesh.rotation.x = b.pitchAngle;
      b.mesh.scale.set(foldScaleX, foldScaleY, foldScaleZ);

      // Animate Golden Halo, Shield Ward Dome, and Armed Power Target Reticle
      if (b.goldHalo) {
        b.goldHalo.position.y = -bobY + 0.09;
        const gs = 1 + Math.sin(this.elapsed * 4.2 + b.id) * 0.1;
        b.goldHalo.scale.setScalar(gs);
      }
      if (b.shieldOverlay) {
        b.shieldOverlay.rotation.y += dt * 1.85;
        const pulse = 1 + Math.sin(this.elapsed * 5.0 + b.id) * 0.04;
        b.shieldOverlay.scale.setScalar(pulse);
      }
      if (this.armedPower !== 'none' && !isShowcase) {
        b.targetRing.visible = true;
        b.targetRing.position.y = -bobY + 0.1;
        const ts = 1 + Math.sin(this.elapsed * 8.0 + b.id) * 0.12;
        b.targetRing.scale.setScalar(ts);
        const rMat = b.targetRing.material as THREE.MeshBasicMaterial;
        rMat.color.setHex(this.armedPower === 'plane' ? 0xffd54f : 0x45d0eb);
        rMat.opacity = 0.78;
      } else if (
        !isShowcase &&
        (b.stampWindTimer > 0 || b.stampTortoiseTimer > 0 || b.stampLotusTimer > 0)
      ) {
        b.targetRing.visible = true;
        b.targetRing.position.y = -bobY + 0.08;
        const ts = 1.02 + Math.sin(this.elapsed * 5.2 + b.id) * 0.09;
        b.targetRing.scale.setScalar(ts);
        const rMat = b.targetRing.material as THREE.MeshBasicMaterial;
        const buffColor =
          b.stampLotusTimer > 0
            ? 0xf0b854
            : b.stampTortoiseTimer > 0
              ? 0x7ee0ba
              : 0x72d6f0;
        rMat.color.setHex(buffColor);
        rMat.opacity = 0.62;
      } else {
        b.targetRing.visible = false;
      }

      // Shimmering origami sparkle trails + 3D paper shards for Golden Boats, Paper Planes, Shielded, Reinforced, Speed Skiff & Stamp-Buffed Vessels
      const boatSpeedFactor = spd / Math.max(1.8, b.baseSpeed);
      const isSpeedBoosted =
        !b.isPlane &&
        (b.isSpeedSkiff ||
          b.stampWindTimer > 0 ||
          boatSpeedFactor > 0.9 ||
          (b.kind === 'skiff' && spd > 3.5) ||
          (this.tempestIntensity > 0.16 && boatSpeedFactor > 0.75));
      b.sparkleTimer -= dt;
      if (b.sparkleTimer <= 0 && spd > 0.55) {
        if (b.isGolden || b.stampLotusTimer > 0) {
          b.sparkleTimer = 0.085;
          this.particles.emitGoldSparkle(b.x, bobY + 0.25, b.z, 2);
          this.particles.emitOrigamiSparkleTrail(b.x, bobY + 0.15, b.z, b.vx, b.vz, 'gold', 2);
        } else if (b.isPlane) {
          b.sparkleTimer = 0.05;
          this.particles.emitOrigamiSparkleTrail(b.x, bobY, b.z, b.vx, b.vz, 'plane', 3);
        } else if (b.isSpeedSkiff || b.stampWindTimer > 0) {
          b.sparkleTimer = 0.06;
          this.particles.emitOrigamiSparkleTrail(b.x, bobY + 0.12, b.z, b.vx, b.vz, 'boost', 2);
        } else if (b.hasShield || b.reinforcedArmor > 0 || b.stampTortoiseTimer > 0) {
          b.sparkleTimer = 0.12;
          this.particles.emitOrigamiSparkleTrail(b.x, bobY + 0.12, b.z, b.vx, b.vz, 'shield', 1);
        } else if (isSpeedBoosted) {
          b.sparkleTimer = 0.085;
          this.particles.emitOrigamiSparkleTrail(b.x, bobY + 0.1, b.z, b.vx, b.vz, 'boost', 2);
        }
      }

      // Slipstream + sparkling trail for gliding Paper Planes vs foam & organic ink-bleed wakes for speeding boats
      b.wakeTimer -= dt;
      if (b.isPlane) {
        if (b.wakeTimer <= 0 && spd > 0.5) {
          b.wakeTimer = 0.042;
          this.particles.emitPlaneTrail(b.x, bobY, b.z, b.vx, b.vz);
        }
      } else {
        const baseWakeInterval = b.isSpeedSkiff
          ? 0.042
          : b.kind === 'skiff'
            ? 0.056
            : b.kind === 'galleon'
              ? 0.086
              : 0.072;
        const wakeInterval = baseWakeInterval / Math.min(1.9, Math.max(0.85, boatSpeedFactor));
        if (b.wakeTimer <= 0 && spd > 0.45 && b.hopY < 0.25) {
          b.wakeTimer = wakeInterval;
          const wakeMul = b.isSpeedSkiff ? b.wakeScale * 1.28 : b.wakeScale;
          this.particles.emitWake(b.x, b.z, b.vx, b.vz, b.radius, wakeMul);
          if (boatSpeedFactor > 0.45 || b.isSpeedSkiff || this.tempestIntensity > 0.1) {
            this.particles.emitInkBleedWake(
              b.x,
              b.z,
              b.vx,
              b.vz,
              b.radius,
              wakeMul,
              boatSpeedFactor,
              this.tempestIntensity > 0.18,
            );
          }
        }

        // Expanding 3D water ripple rings scaled by boat size & weight
        b.rippleTimer -= dt;
        if (b.rippleTimer <= 0 && spd > 0.75 && b.hopY < 0.25) {
          b.rippleTimer = b.isSpeedSkiff ? 0.28 : b.kind === 'galleon' ? 0.36 : 0.44;
          this.particles.emitRippleRing(
            b.x - (b.vx / spd) * (b.radius * 0.45),
            b.z - (b.vz / spd) * (b.radius * 0.45),
            b.radius * 0.45,
            b.radius * (1.75 + b.wakeScale * 0.45),
            b.isGolden || b.isSpeedSkiff || b.stampLotusTimer > 0
              ? 0xffe484
              : b.stampTortoiseTimer > 0
                ? 0x7ee0ba
                : isSpeedBoosted
                  ? 0x3b7fa3
                  : 0xf4fafc,
            b.kind === 'galleon' ? 0.52 : 0.38,
            b.kind === 'galleon' ? 0.96 : 0.76,
          );
        }
      }
    }

    // Continuous spatial & proximity-modulated whirlpool gurgling suction loop during active play
    if (!isShowcase && this.screen === 'playing' && whirlpools.length > 0) {
      this.audio.setWhirlpoolSuction(1.0, maxWhirlpoolProx, dominantWhirlpoolPan);
    } else if (!isShowcase) {
      this.audio.setWhirlpoolSuction(0, 0, 0);
    }
  }

  private saveBoat(b: BoatEntity, harborId: 'west' | 'east'): void {
    b.dying = 'saved';
    b.dyingTimer = 0;
    this.boatsSaved += 1;

    const lotusHarborBonus = b.stampLotusTimer > 0 ? 10 : 0;

    if (b.isGolden) {
      this.goldenBoatsSaved += 1;
      this.score += b.points + GOLDEN_HARBOR_BONUS + lotusHarborBonus;
      this.ink = Math.min(MAX_INK, this.ink + GOLDEN_INK_REFILL);
      this.inkTokens += 1;
      this.particles.emitGoldenHarborCelebration(b.x, b.z);
      this.audio.playGoldenChime(true);
      this.events.emit('callout', {
        title: `Golden Harbor! +${GOLDEN_HARBOR_BONUS}`,
        subtitle: `+${GOLDEN_INK_REFILL} Ink & +1 Ink Token awarded`,
        tone: 'gold',
      });
    } else {
      this.score += b.points + lotusHarborBonus;
      this.ink = Math.min(MAX_INK, this.ink + 20);
      this.particles.emitHarborCelebration(b.x, b.z);
      this.audio.play('harbor_chime', 0.6);
    }

    // Check if saving this boat unlocked a new Sumi-e Calligraphy Brush Stamp!
    const newlyUnlockedStamps = this.storage.checkStampUnlocks(this.boatsSaved);
    if (newlyUnlockedStamps.length > 0) {
      for (const stId of newlyUnlockedStamps) {
        const cfg = SUMIE_STAMPS.find((s) => s.id === stId);
        if (cfg) {
          this.events.emit('stampUnlocked', { stampId: stId, stampName: cfg.name });
        }
      }
      const stCfg = SUMIE_STAMPS.find((s) => s.id === newlyUnlockedStamps[0]);
      if (stCfg) {
        this.events.emit('callout', {
          title: `Sumi-e Stamp Unlocked: ${stCfg.glyph} ${stCfg.name}!`,
          subtitle: stCfg.description,
          tone: stCfg.id === 'tortoise' ? 'jade' : 'gold',
        });
      }
    }

    let set = this.convoyHarbors.get(b.convoyId);
    if (!set) {
      set = new Set<'west' | 'east'>();
      this.convoyHarbors.set(b.convoyId, set);
    }
    const prevSize = set.size;
    set.add(harborId);
    if (prevSize === 1 && set.size === 2) {
      this.convoySplits += 1;
      this.score += 2;
      this.ink = Math.min(MAX_INK, this.ink + 55);
      this.inkTokens += 1;
      this.audio.play('convoy_split', 0.68);
      this.events.emit('callout', {
        title: 'Convoy Split! +2',
        subtitle: 'Both harbors reached — Ink & +1 Token',
        tone: 'gold',
      });
    }

    if (this.boatsSaved >= this.levelConfig.targetSaved) {
      this.completeLevel();
    } else {
      this.broadcastState();
    }
  }

  private completeLevel(): void {
    this.screen = 'levelcomplete';
    this.isPointerDown = false;
    this.activeWall = null;
    this.armedPower = 'none';
    this.tempestActive = false;
    this.tempestRemaining = 0;
    this.tempestIntensity = 0;
    this.petalGaleActive = false;
    this.petalGaleRemaining = 0;
    this.petalGaleIntensity = 0;
    this.world.setStormVisual(0, this.tempestWindDirX, this.tempestWindDirZ);
    this.updateStormAtmosphere();
    this.audio.setTempestAmbience(0);
    this.audio.stopWhirlpoolLoop(false);
    this.kraken?.reset();
    this.dragon?.reset();
    this.driftingLotuses?.clear();
    this.lanternFloats?.clear();
    this.lanternInkBuffTimer = 0;
    this.world.setKrakenShadow(999, 999, 1, 0);
    this.canvas.style.cursor = 'crosshair';
    this.audio.play('level_complete', 0.75);

    const { newlyUnlocked, nextLevel } = this.storage.recordLevelComplete(
      this.currentLevel,
      this.score,
      this.convoySplits,
    );
    if (this.storage.save.bestScore > 0) {
      void ytPlayables.sendScore(this.storage.save.bestScore);
    }
    this.broadcastState();
    this.events.emit('levelComplete', {
      level: this.currentLevel,
      nextLevel,
      levelName: this.levelConfig.name,
      boatsSaved: this.boatsSaved,
      score: this.score,
      convoySplits: this.convoySplits,
      livesRemaining: Math.max(0, this.levelConfig.maxLost - this.boatsLost),
      maxLost: this.levelConfig.maxLost,
      newlyUnlocked,
      isFinalLevel: this.currentLevel >= TOTAL_LEVELS,
      canDoubleScore: !this.doubledScoreThisLevel && this.score > 0,
    });
  }

  private loseBoat(b: BoatEntity, reason: 'rock' | 'whirlpool' | 'waterfall' | 'kraken', label: string): void {
    this.boatsLost += 1;
    this.triggerShake(0.55, 0.32);

    if (reason === 'whirlpool') {
      b.dying = 'whirlpool';
      b.dyingTimer = 0;
      this.particles.emitInkBurst(b.x, 0.25, b.z, 14, true);
      this.audio.playWhirlpoolCatch(THREE.MathUtils.clamp(b.x / 14, -0.85, 0.85), 0.78);
    } else if (reason === 'kraken') {
      b.dying = 'whirlpool';
      b.dyingTimer = 0.08;
      this.particles.emitInkBurst(b.x, 0.35, b.z, 18, true);
      this.particles.emitSplash(b.x, b.z, 0xf7f1e3, 18);
      this.audio.playKrakenSlam(false, THREE.MathUtils.clamp(b.x / 14, -0.85, 0.85), 0.86);
    } else if (reason === 'waterfall') {
      b.dying = 'waterfall';
      b.dyingTimer = 0;
      this.particles.emitSplash(b.x, b.z, 0xe8f6fa, 16);
      this.audio.play('splash', 0.65);
    } else {
      b.dying = 'whirlpool';
      b.dyingTimer = 0.25;
      this.particles.emitSplash(b.x, b.z, 0xf7f1e3, 18);
      this.audio.play('rock_crash', 0.68);
    }

    const left = Math.max(0, this.levelConfig.maxLost - this.boatsLost);
    this.events.emit('callout', {
      title: label,
      subtitle: `${left} ${left === 1 ? 'boat' : 'boats'} left before fail`,
      tone: reason === 'kraken' ? 'kraken' : 'warn',
    });

    if (this.boatsLost >= this.levelConfig.maxLost) {
      this.endRun();
    } else {
      this.broadcastState();
    }
  }

  private endRun(): void {
    this.screen = 'gameover';
    this.isPointerDown = false;
    this.activeWall = null;
    this.armedPower = 'none';
    this.tempestActive = false;
    this.tempestRemaining = 0;
    this.tempestIntensity = 0;
    this.petalGaleActive = false;
    this.petalGaleRemaining = 0;
    this.petalGaleIntensity = 0;
    this.world.setStormVisual(0, this.tempestWindDirX, this.tempestWindDirZ);
    this.updateStormAtmosphere();
    this.audio.setTempestAmbience(0);
    this.audio.stopWhirlpoolLoop(false);
    this.kraken?.reset();
    this.dragon?.reset();
    this.driftingLotuses?.clear();
    this.lanternFloats?.clear();
    this.lanternInkBuffTimer = 0;
    this.world.setKrakenShadow(999, 999, 1, 0);
    this.canvas.style.cursor = 'crosshair';
    const { newlyUnlocked, isNewBest } = this.storage.recordRun(
      this.score,
      this.convoySplits,
      this.currentLevel,
    );
    if (this.storage.save.bestScore > 0) {
      void ytPlayables.sendScore(this.storage.save.bestScore);
    }
    this.broadcastState();
    this.events.emit('gameOver', {
      level: this.currentLevel,
      boatsSaved: this.boatsSaved,
      score: this.score,
      convoySplits: this.convoySplits,
      isNewBest,
      newlyUnlocked,
      canRevive: !this.revivedThisLevel,
    });
  }

  public getStateSnapshot(): GameStateSnapshot {
    const tide = TIDE_PHASES[this.tideIndex];
    const nextTide = TIDE_PHASES[(this.tideIndex + 1) % TIDE_PHASES.length];
    const leadBoat = this.boats[0];
    let activeGoldenBoats = 0;
    let activePlanes = 0;
    let activeShields = 0;
    for (const b of this.boats) {
      if (b.dying !== 'none') continue;
      if (b.isGolden) activeGoldenBoats++;
      if (b.isPlane) activePlanes++;
      if (b.hasShield) activeShields++;
    }
    const foldSurgeTier = this.getFoldSurgeTier();
    const foldSurgeActive = foldSurgeTier !== 'none';
    return {
      screen: this.screen,
      level: this.currentLevel,
      totalLevels: TOTAL_LEVELS,
      levelName: this.levelConfig.name,
      chapterName: this.levelConfig.chapter.name,
      levelTarget: this.levelConfig.targetSaved,
      highestUnlockedLevel: this.storage.save.highestUnlockedLevel,
      score: this.score,
      boatsSaved: this.boatsSaved,
      boatsLost: this.boatsLost,
      maxLost: this.levelConfig.maxLost,
      lives: Math.max(0, this.levelConfig.maxLost - this.boatsLost),
      ink: Math.round(this.ink),
      maxInk: MAX_INK,
      inkTokens: this.inkTokens,
      armedPower: this.armedPower,
      armedStamp: this.armedStamp,
      unlockedStamps: [...this.storage.save.unlockedStamps],
      activeStamps: this.sumiStamps?.stamps.length ?? 0,
      stampCooldowns: {
        wind: Number(this.stampCooldowns.wind.toFixed(1)),
        tortoise: Number(this.stampCooldowns.tortoise.toFixed(1)),
        lotus: Number(this.stampCooldowns.lotus.toFixed(1)),
      },
      stampBuffsApplied: this.stampBuffsApplied,
      foldSurgeActive,
      foldSurgeTier,
      planeCost: this.getFoldCost('plane'),
      planeBaseCost: PLANE_COST_NORMAL,
      shieldCost: this.getFoldCost('shield'),
      shieldBaseCost: SHIELD_COST_NORMAL,
      planeCooldown: Number(this.planeCooldown.toFixed(1)),
      shieldCooldown: Number(this.shieldCooldown.toFixed(1)),
      planeMaxCooldown: this.planeMaxCooldown,
      shieldMaxCooldown: this.shieldMaxCooldown,
      goldenBoatsSaved: this.goldenBoatsSaved,
      activeGoldenBoats,
      activePlanes,
      activeShields,
      activeTokens: this.tokens.length,
      tidePhase: tide.id,
      tideLabel: tide.label,
      tideCountdown: Math.max(0, Math.ceil(this.tideTimer)),
      tideWarning: this.screen === 'playing' && this.tideTimer <= TIDE_HORN_LEAD && this.tideTimer > 0,
      tideScrambled: this.screen === 'playing' && this.tempestActive,
      nextTideLabel: nextTide.label,
      tempestActive: this.screen === 'playing' && this.tempestActive,
      tempestIntensity: Number(this.tempestIntensity.toFixed(2)),
      tempestRemaining: Math.max(0, Math.ceil(this.tempestRemaining)),
      petalGaleActive: this.screen === 'playing' && this.petalGaleActive,
      petalGaleIntensity: Number(this.petalGaleIntensity.toFixed(2)),
      petalGaleRemaining: Math.max(0, Math.ceil(this.petalGaleRemaining)),
      petalGaleSetting: this.storage.save.petalGaleIntensity,
      krakenActive: this.screen === 'playing' && Boolean(this.kraken?.isActive()),
      krakenPhase: this.screen === 'playing' && this.kraken ? this.kraken.phase : 'dormant',
      krakenRemaining:
        this.screen === 'playing' && this.kraken ? Math.max(0, Math.ceil(this.kraken.getRemainingSeconds())) : 0,
      krakenWallsBlocked: this.krakenWallsBlocked,
      dragonActive: this.screen === 'playing' && Boolean(this.dragon?.isActive()),
      dragonPhase: this.screen === 'playing' && this.dragon ? this.dragon.phase : 'dormant',
      dragonRewards: this.dragonRewards,
      convoySplits: this.convoySplits,
      activeBoats: this.boats.length,
      activeWalls: this.walls.length,
      activeTentacles: this.world.tentacles.length,
      activeLotusBombs: this.world.lotusBombs.length,
      activeDriftingLotuses: this.driftingLotuses?.mines.length ?? 0,
      activeLanternFloats: this.lanternFloats?.lanterns.length ?? 0,
      lanternsCollected: this.lanternsCollected,
      lanternInkBuffRemaining: Number(this.lanternInkBuffTimer.toFixed(1)),
      activeWaterLilies: this.waterLilies?.lilies.length ?? 0,
      liliesGuided: this.liliesGuided,
      totalLiliesCollected: this.storage.save.liliesCollected,
      lotusBlastsBlocked: this.lotusBlastsBlocked,
      whirlpoolBlockedCount: this.whirlpoolBlockedCount,
      bossInkSurge: this.screen === 'playing' && Boolean(this.kraken?.isActive() || this.dragon?.isActive()),
      swanState: this.swan?.state ?? 'patrolling',
      swanRescues: this.swan?.rescuesCount ?? 0,
      activeShrines: this.shrines?.getActiveCount() ?? 0,
      shrinesLitCount: this.shrines?.litTotalCount ?? 0,
      boatsUpgradedReinforced: this.boatsUpgradedReinforced,
      boatsUpgradedSpeed: this.boatsUpgradedSpeed,
      selectedSkin: this.storage.save.selectedSkin,
      bestScore: Math.max(this.storage.save.bestScore, this.score),
      totalSaved: this.storage.save.totalSaved,
      muted: this.audio.isMuted(),
      player: leadBoat ? { x: leadBoat.x, y: 0, z: leadBoat.z } : { x: 0, y: 0, z: 0 },
    };
  }

  private broadcastState(): void {
    const snap = this.getStateSnapshot();
    if (window.game) {
      window.game.state = snap;
    }
    this.events.emit('stateChange', snap);
  }

  public markBootFinished(): void {
    this.bootFinished = true;
    if (this.firstFrameRendered) {
      ytPlayables.notifyGameReady();
    }
  }

  public isAdInProgress(): boolean {
    return this.adInProgress;
  }

  public handleSystemPause(): void {
    this.systemPaused = true;
    this.paused = true;
    this.isPointerDown = false;
    this.activePointerId = null;
    this.activeWall = null;
    if (this.animFrameId !== 0) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = 0;
    }
    this.audio.suspendForPause();
    this.events.emit('pauseChange', { paused: true, bySystem: true });
    void this.storage.flush();
  }

  public handleSystemResume(): void {
    this.systemPaused = false;
    this.timer.reset();
    if (!this.adInProgress && !this.manualPaused) {
      this.paused = false;
    }
    this.audio.setSystemAudioEnabled(ytPlayables.isAudioEnabled());
    this.audio.resumeFromPause();
    if (this.ready && this.animFrameId === 0) {
      this.startLoop();
    }
    this.events.emit('pauseChange', { paused: this.paused, bySystem: false });
  }

  public pause(): void {
    this.manualPaused = true;
    this.paused = true;
    this.isPointerDown = false;
    this.activePointerId = null;
    this.activeWall = null;
    this.audio.stopWhirlpoolLoop(false);
    this.events.emit('pauseChange', { paused: true, bySystem: false });
  }

  public resume(): void {
    this.manualPaused = false;
    this.timer.reset();
    if (!this.systemPaused && !this.adInProgress) {
      this.paused = false;
    }
    this.events.emit('pauseChange', { paused: this.paused, bySystem: false });
  }

  public async requestInterstitialBreakpoint(): Promise<void> {
    if (this.adInProgress) return;
    const now = Date.now();
    if (now - this.lastInterstitialAtMs < 60_000 || this.levelElapsedTime < 8) {
      return;
    }
    this.adInProgress = true;
    this.paused = true;
    this.audio.suspendForPause();
    try {
      const shown = await ytPlayables.requestInterstitialAd();
      if (shown) {
        this.lastInterstitialAtMs = Date.now();
      }
    } finally {
      this.adInProgress = false;
      this.timer.reset();
      if (!this.systemPaused && !this.manualPaused) {
        this.paused = false;
      }
      this.audio.setSystemAudioEnabled(ytPlayables.isAudioEnabled());
      this.audio.resumeFromPause();
    }
  }

  public async reviveWithRewardedAd(): Promise<boolean> {
    if (this.adInProgress || this.revivedThisLevel || this.screen !== 'gameover') {
      return false;
    }
    this.adInProgress = true;
    this.paused = true;
    this.audio.suspendForPause();
    let earned = false;
    try {
      earned = await ytPlayables.requestRewardedAd(REWARD_IDS.SECOND_WIND);
    } finally {
      this.adInProgress = false;
      this.timer.reset();
      this.audio.setSystemAudioEnabled(ytPlayables.isAudioEnabled());
      this.audio.resumeFromPause();
    }

    if (!earned) {
      if (!this.systemPaused && !this.manualPaused) {
        this.paused = false;
      }
      return false;
    }

    this.revivedThisLevel = true;
    this.boatsLost = Math.max(0, this.levelConfig.maxLost - 2);
    this.ink = MAX_INK;
    this.inkTokens = Math.max(this.inkTokens, 2);
    this.armedPower = 'none';
    this.armedStamp = null;
    this.screen = 'playing';
    this.manualPaused = false;
    if (!this.systemPaused) {
      this.paused = false;
    }
    for (let i = this.boats.length - 1; i >= 0; i--) {
      if (this.boats[i].dying !== 'none') {
        this.scene.remove(this.boats[i].mesh);
        this.boats.splice(i, 1);
      }
    }
    if (this.boats.length === 0) {
      this.spawnConvoy(2, false);
    }
    this.audio.unlock();
    this.audio.play('harbor_chime', 0.8);
    const t = getUiStrings();
    this.events.emit('callout', {
      title: t.secondWindTitle,
      subtitle: t.secondWindSubtitle,
      tone: 'jade',
    });
    this.broadcastState();
    return true;
  }

  public async doubleScoreWithRewardedAd(): Promise<{
    earned: boolean;
    newScore: number;
    newlyUnlocked: string[];
    isNewBest: boolean;
  }> {
    if (
      this.adInProgress ||
      this.doubledScoreThisLevel ||
      this.screen !== 'levelcomplete' ||
      this.score <= 0
    ) {
      return { earned: false, newScore: this.score, newlyUnlocked: [], isNewBest: false };
    }
    this.adInProgress = true;
    this.paused = true;
    this.audio.suspendForPause();
    let earned = false;
    try {
      earned = await ytPlayables.requestRewardedAd(REWARD_IDS.DOUBLE_SCORE);
    } finally {
      this.adInProgress = false;
      this.timer.reset();
      if (!this.systemPaused && !this.manualPaused) {
        this.paused = false;
      }
      this.audio.setSystemAudioEnabled(ytPlayables.isAudioEnabled());
      this.audio.resumeFromPause();
    }

    if (!earned) {
      return { earned: false, newScore: this.score, newlyUnlocked: [], isNewBest: false };
    }

    this.doubledScoreThisLevel = true;
    const oldScore = this.score;
    const newScore = oldScore * 2;
    this.score = newScore;
    const res = this.storage.applyDoubleScoreBonus(this.currentLevel, oldScore, newScore);
    if (this.storage.save.bestScore > 0) {
      void ytPlayables.sendScore(this.storage.save.bestScore);
    }
    this.audio.unlock();
    this.audio.play('level_complete', 0.78);
    const t = getUiStrings();
    this.events.emit('callout', {
      title: t.doubleScoreTitle,
      subtitle: t.doubleScoreSubtitle(newScore),
      tone: 'gold',
    });
    this.broadcastState();
    return { earned: true, newScore, ...res };
  }

  private registerDebugHandle(): void {
    const handle: GameHandle = {
      state: this.getStateSnapshot(),
      sim: (seconds: number) => {
        const step = 1 / 60;
        const count = Math.max(1, Math.round(seconds / step));
        for (let i = 0; i < count; i++) {
          this.stepSimulation(step);
        }
        this.broadcastState();
      },
      pause: () => this.pause(),
      resume: () => this.resume(),
      startGame: (level?: number) => this.startGame(level),
      startLevel: (level: number) => this.startLevel(level),
      nextLevel: () => this.nextLevel(),
      selectSkin: (id: string) => {
        this.selectSkin(id);
      },
      drawInkLine: (pts) => this.drawInkLine(pts),
      setArmedPower: (mode) => this.setArmedPower(mode),
      setArmedStamp: (stampId) => this.setArmedStamp(stampId),
      placeStamp: (stampId, x, z) => this.placeStamp(stampId, x, z),
      setPetalGaleSetting: (percent) => this.setPetalGaleSetting(percent),
      foldBoat: (boatId, mode) => this.foldBoat(boatId, mode),
      spawnGoldenBoat: () => this.spawnGoldenBoat(),
      grantTokens: (count) => this.grantTokens(count),
      triggerTempest: (duration) => this.triggerTempest(duration),
      triggerPetalGale: (duration) => this.triggerPetalGale(duration),
      triggerKraken: (bendIndex) => this.triggerKraken(bendIndex),
      triggerDragon: (reverseDirection) => this.triggerDragon(reverseDirection),
      spawnDriftingLotus: (x, z) => this.spawnDriftingLotus(x, z),
      spawnLanternFloat: (x, z) => this.spawnLanternFloat(x, z),
      spawnWaterLily: (x, z) => this.spawnWaterLily(x, z),
      activateShrine: (index) => this.activateShrine(index),
    };
    window.game = handle;
  }

  private startLoop(): void {
    if (this.animFrameId !== 0 || this.systemPaused) return;
    const tick = (time: number) => {
      if (this.systemPaused) {
        this.animFrameId = 0;
        return;
      }
      this.animFrameId = requestAnimationFrame(tick);
      this.timer.update(time);
      const dt = Math.min(0.05, this.timer.getDelta());
      if (!this.paused) {
        this.stepSimulation(dt);
      }
      this.composer.render();
      if (!this.firstFrameRendered) {
        this.firstFrameRendered = true;
        ytPlayables.notifyFirstFrameReady();
        if (this.bootFinished) {
          ytPlayables.notifyGameReady();
        }
      }
    };
    this.animFrameId = requestAnimationFrame(tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.animFrameId);
    this.timer.dispose();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.audio.stopWhirlpoolLoop(true);
    this.clearEntities();
    this.lanternFloats?.dispose();
    this.waterLilies?.dispose();
    this.sumiStamps?.dispose();
    this.particles.dispose();
    this.renderer.dispose();
  }
}
