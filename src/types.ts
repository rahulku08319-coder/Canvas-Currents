export type GameScreen = 'title' | 'playing' | 'levelcomplete' | 'gameover';

export type BoatKind = 'skiff' | 'sloop' | 'galleon';

export type TidePhaseId = 'ebb' | 'west' | 'east' | 'reverse';

export interface TidePhaseConfig {
  id: TidePhaseId;
  label: string;
  subtitle: string;
  /** Multiplier on base downstream flow (+1 = strong downstream, -0.45 = reverse undertow) */
  flowMul: number;
  /** Lateral cross-current bias (- = west, + = east) */
  lateralBias: number;
  /** Subtle river tint shift */
  waterTint: number;
  /** Arrow rotation degrees for HUD compass (0 = North/Up, 180 = South/Down) */
  compassDeg: number;
}

export const TIDE_PHASES: TidePhaseConfig[] = [
  {
    id: 'ebb',
    label: 'Ebb Surge',
    subtitle: 'Strong Southern Current',
    flowMul: 1.18,
    lateralBias: 0.0,
    waterTint: 0x3b8ea5,
    compassDeg: 180,
  },
  {
    id: 'west',
    label: 'West Drift',
    subtitle: 'Current Pulls Westward',
    flowMul: 0.95,
    lateralBias: -1.5,
    waterTint: 0x2f7d99,
    compassDeg: 225,
  },
  {
    id: 'reverse',
    label: 'Tidal Reversal',
    subtitle: 'Back-Eddy Surge Upstream',
    flowMul: -0.46,
    lateralBias: 0.25,
    waterTint: 0x245878,
    compassDeg: 0,
  },
  {
    id: 'east',
    label: 'East Drift',
    subtitle: 'Current Pulls Eastward',
    flowMul: 0.95,
    lateralBias: 1.5,
    waterTint: 0x34869e,
    compassDeg: 135,
  },
];

export interface BoatArchetype {
  kind: BoatKind;
  name: string;
  baseSpeed: number;
  mass: number;
  radius: number;
  points: number;
  scale: number;
  /** Higher drag = adapts quickly to currents & walls; lower drag = carries heavy momentum */
  drag: number;
  /** Heading angular responsiveness */
  turnRate: number;
  /** Elastic deflection coefficient off ink walls */
  wallBounce: number;
  /** Visual wake width & foam trail multiplier */
  wakeScale: number;
}

export const BOAT_ARCHETYPES: Record<BoatKind, BoatArchetype> = {
  skiff: {
    kind: 'skiff',
    name: 'Origami Skiff',
    baseSpeed: 5.15,
    mass: 0.44,
    radius: 0.78,
    points: 1,
    scale: 0.86,
    drag: 2.7,
    turnRate: 11.5,
    wallBounce: 0.86,
    wakeScale: 0.65,
  },
  sloop: {
    kind: 'sloop',
    name: 'Folded Sloop',
    baseSpeed: 3.55,
    mass: 1.05,
    radius: 1.0,
    points: 1,
    scale: 1.05,
    drag: 1.48,
    turnRate: 6.8,
    wallBounce: 0.46,
    wakeScale: 1.0,
  },
  galleon: {
    kind: 'galleon',
    name: 'Paper Galleon',
    baseSpeed: 2.32,
    mass: 3.15,
    radius: 1.44,
    points: 2,
    scale: 1.32,
    drag: 0.62,
    turnRate: 3.35,
    wallBounce: 0.16,
    wakeScale: 1.58,
  },
};

export interface BoatSkin {
  id: string;
  name: string;
  unlockTotal: number;
  /** 'saved' = unlocked by total saved boats, 'lily' = unlocked by guiding floating water lilies into a harbor */
  unlockMode?: 'saved' | 'lily';
  /** 1-based unlock order for rare lily skins */
  lilyOrder?: number;
  /** Optional subtle surface sheen for rare origami finishes */
  specialFinish?: 'metallic' | 'iridescent' | 'lacquer';
  hullColor: number;
  trimColor: number;
  accentColor: number;
  swatchCss: string;
}

export const BOAT_SKINS: BoatSkin[] = [
  {
    id: 'cream',
    name: 'Archival Cream',
    unlockTotal: 0,
    unlockMode: 'saved',
    hullColor: 0xf7f1e3,
    trimColor: 0x284b73,
    accentColor: 0xc85d40,
    swatchCss: 'linear-gradient(135deg, #f7f1e3 55%, #284b73 55%)',
  },
  {
    id: 'indigo',
    name: 'Indigo Wash',
    unlockTotal: 5,
    unlockMode: 'saved',
    hullColor: 0xdce7f2,
    trimColor: 0x1b3458,
    accentColor: 0x4c8aa8,
    swatchCss: 'linear-gradient(135deg, #dce7f2 55%, #1b3458 55%)',
  },
  {
    id: 'sakura',
    name: 'Sakura Blossom',
    unlockTotal: 15,
    unlockMode: 'saved',
    hullColor: 0xfbe9ec,
    trimColor: 0xc7546e,
    accentColor: 0x8f3a4f,
    swatchCss: 'linear-gradient(135deg, #fbe9ec 55%, #c7546e 55%)',
  },
  {
    id: 'goldleaf',
    name: 'Gilded Goldleaf',
    unlockTotal: 30,
    unlockMode: 'saved',
    specialFinish: 'metallic',
    hullColor: 0xfaf0d2,
    trimColor: 0xc9922e,
    accentColor: 0x2d2a32,
    swatchCss: 'linear-gradient(135deg, #faf0d2 55%, #c9922e 55%)',
  },
  {
    id: 'jade',
    name: 'Jade Celadon',
    unlockTotal: 50,
    unlockMode: 'saved',
    hullColor: 0xe3f2ea,
    trimColor: 0x2c7865,
    accentColor: 0xd99b43,
    swatchCss: 'linear-gradient(135deg, #e3f2ea 55%, #2c7865 55%)',
  },
  // Rare Origami Boat Skins unlocked by guiding collectible floating water lilies into a harbor
  {
    id: 'moonlit_indigo',
    name: 'Moonlit Indigo',
    unlockTotal: 0,
    unlockMode: 'lily',
    lilyOrder: 1,
    specialFinish: 'iridescent',
    hullColor: 0x22385c,
    trimColor: 0xdbe9fa,
    accentColor: 0x8cc7e8,
    swatchCss: 'linear-gradient(135deg, #22385c 52%, #dbe9fa 52%)',
  },
  {
    id: 'jade_lotus',
    name: 'Jade Lotus',
    unlockTotal: 0,
    unlockMode: 'lily',
    lilyOrder: 2,
    specialFinish: 'iridescent',
    hullColor: 0xc8ebde,
    trimColor: 0xd66886,
    accentColor: 0x26705d,
    swatchCss: 'linear-gradient(135deg, #c8ebde 52%, #d66886 52%)',
  },
  {
    id: 'gilded_koi',
    name: 'Gilded Koi',
    unlockTotal: 0,
    unlockMode: 'lily',
    lilyOrder: 3,
    specialFinish: 'metallic',
    hullColor: 0xfcf2dc,
    trimColor: 0xd94e2a,
    accentColor: 0xd9a12e,
    swatchCss: 'linear-gradient(135deg, #fcf2dc 44%, #d94e2a 44%, #d9a12e 100%)',
  },
  {
    id: 'crimson_crane',
    name: 'Crimson Crane',
    unlockTotal: 0,
    unlockMode: 'lily',
    lilyOrder: 4,
    specialFinish: 'lacquer',
    hullColor: 0xfbf7f0,
    trimColor: 0xb52424,
    accentColor: 0x1c2536,
    swatchCss: 'linear-gradient(135deg, #fbf7f0 52%, #b52424 52%)',
  },
  {
    id: 'sakura_gale',
    name: 'Sakura Silk',
    unlockTotal: 0,
    unlockMode: 'lily',
    lilyOrder: 5,
    specialFinish: 'iridescent',
    hullColor: 0xffdfe8,
    trimColor: 0xde6e90,
    accentColor: 0xe6b450,
    swatchCss: 'linear-gradient(135deg, #ffdfe8 48%, #de6e90 48%, #e6b450 100%)',
  },
];

export type SumiStampId = 'wind' | 'tortoise' | 'lotus';

export interface SumiStampConfig {
  id: SumiStampId;
  name: string;
  shortName: string;
  glyph: string;
  keyHint: string;
  description: string;
  inkCost: number;
  cooldown: number;
  crestDuration: number;
  buffDuration: number;
  radius: number;
  colorHex: number;
  ringHex: number;
  cssAccent: string;
  unlockSaved: number;
  unlockLilies: number;
}

export const SUMIE_STAMPS: SumiStampConfig[] = [
  {
    id: 'wind',
    name: 'Wind Crest',
    shortName: 'Wind',
    glyph: '風',
    keyHint: '3',
    description: 'Passing boats surge forward with a swift +45% tailwind boost',
    inkCost: 22,
    cooldown: 5.0,
    crestDuration: 11.0,
    buffDuration: 5.5,
    radius: 3.1,
    colorHex: 0x2a8fb0,
    ringHex: 0x72d6f0,
    cssAccent: '#2a8fb0',
    unlockSaved: 0,
    unlockLilies: 0,
  },
  {
    id: 'tortoise',
    name: 'Tortoise Crest',
    shortName: 'Ward',
    glyph: '亀',
    keyHint: '4',
    description: 'Grants a stability ward resisting gales, storms & whirlpool suction',
    inkCost: 26,
    cooldown: 6.5,
    crestDuration: 12.0,
    buffDuration: 7.0,
    radius: 3.2,
    colorHex: 0x2b8568,
    ringHex: 0x7ee0ba,
    cssAccent: '#2b8568',
    unlockSaved: 3,
    unlockLilies: 1,
  },
  {
    id: 'lotus',
    name: 'Lotus Crest',
    shortName: 'Lotus',
    glyph: '蓮',
    keyHint: '5',
    description: 'Blesses passing boats with +25 bonus score & steady ink trickle',
    inkCost: 24,
    cooldown: 6.0,
    crestDuration: 11.0,
    buffDuration: 6.5,
    radius: 3.2,
    colorHex: 0xc44736,
    ringHex: 0xf0b854,
    cssAccent: '#c44736',
    unlockSaved: 8,
    unlockLilies: 2,
  },
];

export interface LeaderboardEntry {
  score: number;
  splits: number;
  level: number;
  skinId: string;
  date: string;
}

export interface PersistentSave {
  schemaVersion: number;
  bestScore: number;
  totalSaved: number;
  currentLevel: number;
  highestUnlockedLevel: number;
  completedLevels: number[];
  selectedSkin: string;
  unlockedSkins: string[];
  leaderboard: LeaderboardEntry[];
  muted: boolean;
  /** Petal Gale Intensity setting: 0 (Calm) to 200 (Tempest), default 100 */
  petalGaleIntensity: number;
  /** Total collectible floating water lilies guided safely into harbors */
  liliesCollected: number;
  /** Unlocked traditional sumi-e calligraphy brush stamps */
  unlockedStamps: SumiStampId[];
}

export type FoldPowerMode = 'none' | 'plane' | 'shield';

export type FoldSurgeTier = 'none' | 'tide' | 'tempest';

export type KrakenPhase = 'dormant' | 'warning' | 'emerging' | 'sweeping' | 'submerging';

export interface GameStateSnapshot {
  screen: GameScreen;
  level: number;
  totalLevels: number;
  levelName: string;
  chapterName: string;
  levelTarget: number;
  highestUnlockedLevel: number;
  score: number;
  boatsSaved: number;
  boatsLost: number;
  maxLost: number;
  lives: number;
  ink: number;
  maxInk: number;
  inkTokens: number;
  armedPower: FoldPowerMode;
  armedStamp: SumiStampId | null;
  unlockedStamps: SumiStampId[];
  activeStamps: number;
  stampCooldowns: Record<SumiStampId, number>;
  stampBuffsApplied: number;
  foldSurgeActive: boolean;
  foldSurgeTier: FoldSurgeTier;
  planeCost: number;
  planeBaseCost: number;
  shieldCost: number;
  shieldBaseCost: number;
  planeCooldown: number;
  shieldCooldown: number;
  planeMaxCooldown: number;
  shieldMaxCooldown: number;
  goldenBoatsSaved: number;
  activeGoldenBoats: number;
  activePlanes: number;
  activeShields: number;
  activeTokens: number;
  tidePhase: TidePhaseId;
  tideLabel: string;
  tideCountdown: number;
  tideWarning: boolean;
  tideScrambled: boolean;
  nextTideLabel: string;
  tempestActive: boolean;
  tempestIntensity: number;
  tempestRemaining: number;
  petalGaleActive: boolean;
  petalGaleIntensity: number;
  petalGaleRemaining: number;
  petalGaleSetting: number;
  krakenActive: boolean;
  krakenPhase: KrakenPhase;
  krakenRemaining: number;
  krakenWallsBlocked: number;
  dragonActive: boolean;
  dragonPhase: 'dormant' | 'entering' | 'weaving' | 'departing';
  dragonRewards: number;
  convoySplits: number;
  activeBoats: number;
  activeWalls: number;
  activeTentacles: number;
  activeLotusBombs: number;
  activeDriftingLotuses: number;
  activeLanternFloats: number;
  lanternsCollected: number;
  lanternInkBuffRemaining: number;
  activeWaterLilies: number;
  liliesGuided: number;
  totalLiliesCollected: number;
  lotusBlastsBlocked: number;
  whirlpoolBlockedCount: number;
  bossInkSurge: boolean;
  swanState: 'patrolling' | 'intercepting' | 'guiding';
  swanRescues: number;
  activeShrines: number;
  shrinesLitCount: number;
  boatsUpgradedReinforced: number;
  boatsUpgradedSpeed: number;
  selectedSkin: string;
  bestScore: number;
  totalSaved: number;
  muted: boolean;
  player: { x: number; y: number; z: number };
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startGame(level?: number): void;
  startLevel(level: number): void;
  nextLevel(): void;
  selectSkin(skinId: string): void;
  drawInkLine(points: Array<{ x: number; z: number }>): boolean;
  setArmedPower(mode: FoldPowerMode): void;
  setArmedStamp(stampId: SumiStampId | null): void;
  placeStamp(stampId: SumiStampId, x: number, z: number): boolean;
  setPetalGaleSetting(percent: number): number;
  foldBoat(boatId?: number, mode?: 'plane' | 'shield'): boolean;
  spawnGoldenBoat(): boolean;
  grantTokens(count: number): void;
  triggerTempest(duration?: number): void;
  triggerPetalGale(duration?: number): void;
  triggerKraken(bendIndex?: number): boolean;
  triggerDragon(reverseDirection?: boolean): boolean;
  spawnDriftingLotus(x?: number, z?: number): boolean;
  spawnLanternFloat(x?: number, z?: number): boolean;
  spawnWaterLily(x?: number, z?: number): boolean;
  activateShrine(index?: number): boolean;
}

declare global {
  interface Window {
    game?: GameHandle;
    pillowfort?: {
      storage?: {
        get<T = unknown>(key: string, defaultValue?: T): Promise<T | null>;
        set<T>(key: string, value: T): Promise<T>;
        delete(key: string): Promise<void>;
        onAutoSave?(
          cb: (reason: string) => Record<string, unknown> | void,
          options?: { intervalMs?: number; key?: string },
        ): () => void;
      };
      gamepad?: unknown;
      multiplayer?: unknown;
    };
  }
}
