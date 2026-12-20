import {
  LOTUS_BOMB_SPOTS,
  LotusBombDef,
  ROCKS,
  RockDef,
  TENTACLE_SPOTS,
  TentacleSpot,
  WHIRLPOOLS,
  WhirlpoolDef,
} from './river';
import { BoatKind } from './types';

export const TOTAL_LEVELS = 60;

export interface ChapterInfo {
  index: number;
  name: string;
  startLevel: number;
  endLevel: number;
  waterTintBias: number;
  fogColor: number;
  sunColor: number;
  sunIntensity: number;
}

export const CHAPTERS: ChapterInfo[] = [
  {
    index: 0,
    name: 'Inkwell Springs',
    startLevel: 1,
    endLevel: 10,
    waterTintBias: 0x3b8ea5,
    fogColor: 0xf2eadb,
    sunColor: 0xfff0d4,
    sunIntensity: 2.85,
  },
  {
    index: 1,
    name: 'Lotus Rapids',
    startLevel: 11,
    endLevel: 20,
    waterTintBias: 0x2e8f8a,
    fogColor: 0xefe9db,
    sunColor: 0xffe8c8,
    sunIntensity: 2.9,
  },
  {
    index: 2,
    name: "Kraken's Bend",
    startLevel: 21,
    endLevel: 30,
    waterTintBias: 0x2a6d8e,
    fogColor: 0xe6e4de,
    sunColor: 0xf8e7d0,
    sunIntensity: 2.75,
  },
  {
    index: 3,
    name: 'Typhoon Delta',
    startLevel: 31,
    endLevel: 40,
    waterTintBias: 0x285f7c,
    fogColor: 0xe2e4e6,
    sunColor: 0xffe4c4,
    sunIntensity: 2.7,
  },
  {
    index: 4,
    name: 'Sunken Archipelago',
    startLevel: 41,
    endLevel: 50,
    waterTintBias: 0x265475,
    fogColor: 0xe8dfd5,
    sunColor: 0xffd5a6,
    sunIntensity: 2.95,
  },
  {
    index: 5,
    name: 'Origami Maelstrom',
    startLevel: 51,
    endLevel: 60,
    waterTintBias: 0x1f4b6e,
    fogColor: 0xeadcd2,
    sunColor: 0xffc994,
    sunIntensity: 3.05,
  },
];

const LEVEL_EPITHETS = [
  'Morning Current',
  'Paper Wake',
  'Twin Eddies',
  'Lotus Drift',
  'Inkbridge Crossing',
  'Whispering Sluice',
  'Brisk Undertow',
  'Folded Rapids',
  'Lantern Reach',
  'Harbor Trials',
];

export interface LevelConfig {
  level: number;
  name: string;
  chapter: ChapterInfo;
  targetSaved: number;
  maxLost: number;
  currentSpeedMul: number;
  tideInterval: number;
  spawnInterval: number;
  maxConcurrentBoats: number;
  convoySizeChance3: number;
  boatWeights: Record<BoatKind, number>;
  inkRefillRate: number;
  rocks: RockDef[];
  whirlpools: WhirlpoolDef[];
  tentacles: TentacleSpot[];
  lotusBombs: LotusBombDef[];
}

function seededPick<T>(pool: T[], count: number, seed: number): T[] {
  const arr = [...pool];
  let s = seed * 1103515245 + 12345;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, Math.min(count, arr.length));
}

export function getLevelConfig(rawLevel: number): LevelConfig {
  const level = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(rawLevel)));
  const progress = (level - 1) / (TOTAL_LEVELS - 1); // 0.0 -> 1.0
  const chapterIndex = Math.min(CHAPTERS.length - 1, Math.floor((level - 1) / 10));
  const chapter = CHAPTERS[chapterIndex];
  const withinChapter = (level - 1) % 10;

  // Target boats to save scales from 5 (Lv 1) up to 22 (Lv 60)
  const targetSaved = Math.round(5 + progress * 17);

  // Lives: 5 for Lv 1-24, 4 for Lv 25-44, 3 for Lv 45-60
  const maxLost = level <= 24 ? 5 : level <= 44 ? 4 : 3;

  // Current speed scales smoothly from 0.88x -> 1.56x
  const currentSpeedMul = Number((0.88 + progress * 0.68).toFixed(3));

  // Tide interval tightens from 11.0s -> 6.8s
  const tideInterval = Number((11.0 - progress * 4.2).toFixed(2));

  // Convoy spawn cadence tightens from 5.4s -> 2.65s
  const spawnInterval = Number((5.4 - progress * 2.75).toFixed(2));

  // Max boats on river simultaneously
  const maxConcurrentBoats = Math.round(5 + progress * 7);

  // Chance of 3-boat convoy wave
  const convoySizeChance3 = Math.min(0.85, Math.max(0, (level - 4) * 0.018));

  // Boat archetype mix shifts from nimble skiffs/sloops early to heavier galleon challenges later
  const galleonW = Number((0.16 + progress * 0.30).toFixed(2));
  const skiffW = Number((0.44 - progress * 0.14).toFixed(2));
  const sloopW = Number(Math.max(0.22, 1 - galleonW - skiffW).toFixed(2));

  // Boosted inkwell recharge scaled to level tempo for longer defensive walls during Dragon/Kraken phases
  const inkRefillRate = Number((54 + progress * 22).toFixed(1));

  // Hazard counts scale progressively across the 60 levels
  const rockCount = Math.min(ROCKS.length, 3 + Math.floor(progress * 6.5));
  const whirlpoolCount = Math.min(WHIRLPOOLS.length, level <= 3 ? 2 : level <= 28 ? 3 : 4);
  const tentacleCount = Math.min(TENTACLE_SPOTS.length, level <= 5 ? 1 : level <= 18 ? 2 : level <= 38 ? 3 : 4);
  const lotusCount = Math.min(LOTUS_BOMB_SPOTS.length, level <= 2 ? 1 : level <= 10 ? 2 : level <= 22 ? 3 : level <= 36 ? 4 : level <= 48 ? 5 : 6);

  // Pick deterministic subsets for each level so every level has a distinct tactical layout
  const rocks = level === 1 ? ROCKS.slice(0, 3) : seededPick(ROCKS, rockCount, level * 17 + 3);

  const wpStrengthScale = 0.88 + progress * 0.48;
  const whirlpools = (level === 1 ? WHIRLPOOLS.slice(0, 2) : seededPick(WHIRLPOOLS, whirlpoolCount, level * 31 + 7)).map(
    (wp) => ({
      ...wp,
      strength: Number((wp.strength * wpStrengthScale).toFixed(2)),
    }),
  );

  // Tentacle cycle gets faster & slap force gets punchier in higher levels
  const tentCycle = Number((12.8 - progress * 5.2).toFixed(2));
  const tentSlap = Number((9.5 + progress * 4.5).toFixed(2));
  const tentacles = (level === 1 ? [TENTACLE_SPOTS[0]] : seededPick(TENTACLE_SPOTS, tentacleCount, level * 43 + 11)).map(
    (spot, idx) => ({
      ...spot,
      phaseOffset: (idx * (tentCycle / Math.max(1, tentacleCount)) + (level % 3) * 1.1) % tentCycle,
      cycleDuration: tentCycle,
      slapForce: tentSlap,
    }),
  );

  // Lotus bombs become slightly more responsive & punchy in higher levels
  const lotusBlastMul = 0.92 + progress * 0.32;
  const lotusRespawn = Number((8.8 - progress * 2.8).toFixed(2));
  const lotusBombs = (level === 1 ? [LOTUS_BOMB_SPOTS[0]] : seededPick(LOTUS_BOMB_SPOTS, lotusCount, level * 59 + 19)).map(
    (b) => ({
      ...b,
      blastForce: Number((b.blastForce * lotusBlastMul).toFixed(2)),
      respawnTime: lotusRespawn,
    }),
  );

  const epithet = LEVEL_EPITHETS[withinChapter];
  const name = `Lv. ${level} · ${epithet}`;

  return {
    level,
    name,
    chapter,
    targetSaved,
    maxLost,
    currentSpeedMul,
    tideInterval,
    spawnInterval,
    maxConcurrentBoats,
    convoySizeChance3,
    boatWeights: {
      skiff: skiffW,
      sloop: sloopW,
      galleon: galleonW,
    },
    inkRefillRate,
    rocks,
    whirlpools,
    tentacles,
    lotusBombs,
  };
}
