import { TidePhaseConfig } from './types';

export interface Vec2 {
  x: number;
  z: number;
}

export interface RiverSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  widthA: number;
  widthB: number;
  flowWeight: number;
}

export interface HarborDef {
  id: 'west' | 'east';
  name: string;
  x: number;
  z: number;
  radius: number;
  dockX: number;
  dockZ: number;
  dockRotY: number;
}

export interface RockDef {
  x: number;
  z: number;
  radius: number;
  scale: number;
  rotY: number;
}

export interface WhirlpoolDef {
  x: number;
  z: number;
  outerRadius: number;
  killRadius: number;
  strength: number;
  direction: 1 | -1;
}

export interface WaterfallDef {
  id: 'west' | 'east';
  x: number;
  z: number;
  /** Outward direction toward cliff drop */
  dirX: number;
  dirZ: number;
  width: number;
}

export interface TentacleSpot {
  x: number;
  z: number;
  reach: number;
  phaseOffset: number;
  cycleDuration?: number;
  slapForce?: number;
}

export interface LotusBombDef {
  x: number;
  z: number;
  triggerRadius: number;
  blastRadius: number;
  blastForce: number;
  respawnTime: number;
}

export const WORLD_HALF_W = 24;
export const WORLD_HALF_D = 26;

/**
 * Branching paper-and-ink river network:
 * - Upstream main channel enters at North (z = -24)
 * - Forks at z = -6 into West Branch and East Branch around Central Origami Island
 * - Center cross-sluice connects West and East around z = +4
 * - Two side waterfall spillways branch off at West (x = -19, z = +4.3) and East (x = +19, z = +6.8)
 * - Downstream ends at West Harbor (x = -10.5, z = +18.2) and East Harbor (x = +10.5, z = +18.2)
 */
export const RIVER_SEGMENTS: RiverSegment[] = [
  // Upstream main trunk
  { ax: 0, az: -26, bx: 0, bz: -12, widthA: 5.0, widthB: 5.2, flowWeight: 1.0 },
  { ax: 0, az: -12, bx: 0, bz: -6.5, widthA: 5.2, widthB: 6.2, flowWeight: 1.0 },

  // West Branch (curves left then south into West Harbor)
  { ax: 0, az: -6.5, bx: -9.5, bz: -1.5, widthA: 4.8, widthB: 4.6, flowWeight: 1.0 },
  { ax: -9.5, az: -1.5, bx: -11.5, bz: 6.5, widthA: 4.6, widthB: 4.7, flowWeight: 1.0 },
  { ax: -11.5, az: 6.5, bx: -10.5, bz: 15.5, widthA: 4.7, widthB: 5.0, flowWeight: 1.0 },
  { ax: -10.5, az: 15.5, bx: -10.5, bz: 23.0, widthA: 5.0, widthB: 5.4, flowWeight: 0.9 },

  // East Branch (curves right then south into East Harbor)
  { ax: 0, az: -6.5, bx: 9.5, bz: -1.5, widthA: 4.8, widthB: 4.6, flowWeight: 1.0 },
  { ax: 9.5, az: -1.5, bx: 11.5, bz: 6.5, widthA: 4.6, widthB: 4.7, flowWeight: 1.0 },
  { ax: 11.5, az: 6.5, bx: 10.5, bz: 15.5, widthA: 4.7, widthB: 5.0, flowWeight: 1.0 },
  { ax: 10.5, az: 15.5, bx: 10.5, bz: 23.0, widthA: 5.0, widthB: 5.4, flowWeight: 0.9 },

  // Center Cross-Sluice (allows splitting / rescuing boats between branches!)
  { ax: -10.5, az: 3.5, bx: 0, bz: 5.0, widthA: 2.8, widthB: 2.7, flowWeight: 0.45 },
  { ax: 0, az: 5.0, bx: 10.5, bz: 3.5, widthA: 2.7, widthB: 2.8, flowWeight: 0.45 },

  // West Waterfall Spillway (dangerous side drop-off)
  { ax: -11.5, az: 3.0, bx: -20.5, bz: 4.5, widthA: 3.2, widthB: 3.4, flowWeight: 0.72 },

  // East Waterfall Spillway (dangerous side drop-off)
  { ax: 11.5, az: 5.5, bx: 20.5, bz: 7.0, widthA: 3.2, widthB: 3.4, flowWeight: 0.72 },
];

export const HARBORS: HarborDef[] = [
  {
    id: 'west',
    name: 'West Harbor',
    x: -10.5,
    z: 18.2,
    radius: 3.6,
    dockX: -14.8,
    dockZ: 18.6,
    dockRotY: Math.PI * 0.42,
  },
  {
    id: 'east',
    name: 'East Harbor',
    x: 10.5,
    z: 18.2,
    radius: 3.6,
    dockX: 14.8,
    dockZ: 18.6,
    dockRotY: -Math.PI * 0.42,
  },
];

/** Curated river rock positions across channels (guaranteed navigable clearances) */
export const ROCKS: RockDef[] = [
  { x: -3.8, z: -7.8, radius: 1.02, scale: 0.92, rotY: 0.4 },
  { x: 7.8, z: -1.2, radius: 1.02, scale: 0.92, rotY: 1.9 },
  { x: -13.2, z: 11.4, radius: 1.02, scale: 0.92, rotY: 2.8 },
  { x: 13.2, z: 12.2, radius: 1.08, scale: 0.98, rotY: 0.9 },
  { x: 0.0, z: 4.8, radius: 0.92, scale: 0.84, rotY: 3.7 },
  { x: 3.6, z: -8.6, radius: 0.96, scale: 0.88, rotY: 1.2 },
  { x: -8.0, z: -0.8, radius: 0.96, scale: 0.88, rotY: 4.5 },
  { x: -7.8, z: 12.8, radius: 0.94, scale: 0.86, rotY: 2.1 },
  { x: 8.2, z: 13.4, radius: 0.94, scale: 0.86, rotY: 5.1 },
];

/** Curated whirlpool vortex spots */
export const WHIRLPOOLS: WhirlpoolDef[] = [
  { x: -4.2, z: -4.2, outerRadius: 3.0, killRadius: 0.95, strength: 3.8, direction: -1 },
  { x: -10.6, z: 4.8, outerRadius: 3.4, killRadius: 1.02, strength: 4.0, direction: 1 },
  { x: 10.2, z: 9.2, outerRadius: 3.4, killRadius: 1.02, strength: 4.0, direction: -1 },
  { x: 4.4, z: -4.1, outerRadius: 2.95, killRadius: 0.92, strength: 3.9, direction: 1 },
];

export const WATERFALLS: WaterfallDef[] = [
  { id: 'west', x: -19.2, z: 4.3, dirX: -1, dirZ: 0.16, width: 5.4 },
  { id: 'east', x: 19.2, z: 6.8, dirX: 1, dirZ: 0.16, width: 5.4 },
];

/** Curated sea-monster tentacle emergence spots */
export const TENTACLE_SPOTS: TentacleSpot[] = [
  { x: 10.6, z: 2.5, reach: 3.3, phaseOffset: 0.0 },
  { x: -10.8, z: 10.0, reach: 3.2, phaseOffset: 4.8 },
  { x: 0.0, z: -9.8, reach: 3.1, phaseOffset: 2.6 },
  { x: 10.8, z: 13.2, reach: 3.1, phaseOffset: 7.4 },
];

/** Curated floating origami lotus bomb positions (open water, clear of rocks & whirlpools) */
export const LOTUS_BOMB_SPOTS: LotusBombDef[] = [
  { x: 5.5, z: 3.6, triggerRadius: 2.6, blastRadius: 5.8, blastForce: 8.8, respawnTime: 8.0 },
  { x: -5.5, z: 3.8, triggerRadius: 2.6, blastRadius: 5.8, blastForce: 8.8, respawnTime: 8.0 },
  { x: 0.2, z: -13.2, triggerRadius: 2.5, blastRadius: 5.6, blastForce: 8.6, respawnTime: 8.2 },
  { x: -10.4, z: 14.2, triggerRadius: 2.5, blastRadius: 5.8, blastForce: 9.0, respawnTime: 7.8 },
  { x: 10.6, z: 14.6, triggerRadius: 2.5, blastRadius: 5.8, blastForce: 9.0, respawnTime: 7.8 },
  { x: 10.8, z: 1.4, triggerRadius: 2.6, blastRadius: 5.8, blastForce: 9.2, respawnTime: 7.5 },
];

export interface InkTokenSpot {
  x: number;
  z: number;
}

/** Curated navigable spots where collectible Ink Tokens float on the river */
export const INK_TOKEN_SPOTS: InkTokenSpot[] = [
  { x: 0.0, z: -11.5 },
  { x: -8.6, z: 0.2 },
  { x: 5.4, z: -3.0 },
  { x: -10.8, z: 1.8 },
  { x: 10.8, z: 6.2 },
  { x: 0.0, z: 5.0 },
  { x: -10.5, z: 11.8 },
  { x: 10.5, z: 11.8 },
];

/** Curated scenic riverbank-edge spots where collectible floating origami water lilies bloom */
export const WATER_LILY_SPOTS: Vec2[] = [
  { x: -11.4, z: -2.2 },
  { x: 11.4, z: -1.8 },
  { x: -13.6, z: 7.4 },
  { x: 13.6, z: 7.8 },
  { x: -7.6, z: 8.6 },
  { x: 7.6, z: 8.8 },
  { x: -3.4, z: -14.8 },
  { x: 3.4, z: -14.2 },
];

export interface KrakenBendSpot {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Facing Y rotation so the Kraken head looks toward the active downstream lanes */
  facingY: number;
  /** Sweep reach radius of the colossal articulated origami tentacles */
  reach: number;
  /** Base angles (radians in XZ plane, 0 = +X, PI/2 = +Z) for the 4 sweeping tentacles */
  tentacleBaseAngles: [number, number, number, number];
}

/** Curated river bend emergence spots for the colossal origami Kraken */
export const KRAKEN_BEND_SPOTS: KrakenBendSpot[] = [
  {
    id: 'main_fork',
    name: 'River Fork Bend',
    x: 0.0,
    z: -6.0,
    facingY: 0.0,
    reach: 8.6,
    tentacleBaseAngles: [Math.PI * 0.22, Math.PI * 0.78, -Math.PI * 0.28, -Math.PI * 0.72],
  },
  {
    id: 'west_bend',
    name: 'West River Bend',
    x: -10.4,
    z: 2.2,
    facingY: 0.35,
    reach: 7.8,
    tentacleBaseAngles: [Math.PI * 0.12, Math.PI * 0.56, -Math.PI * 0.42, Math.PI * 0.92],
  },
  {
    id: 'east_bend',
    name: 'East River Bend',
    x: 10.4,
    z: 2.2,
    facingY: -0.35,
    reach: 7.8,
    tentacleBaseAngles: [Math.PI * 0.88, Math.PI * 0.44, -Math.PI * 0.58, Math.PI * 0.08],
  },
  {
    id: 'center_sluice',
    name: 'Cross-Sluice Bend',
    x: 0.0,
    z: 4.8,
    facingY: 0.0,
    reach: 8.4,
    tentacleBaseAngles: [0.05, Math.PI - 0.05, Math.PI * 0.35, Math.PI * 0.65],
  },
];

function smoothMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/**
 * Signed distance to the river water surface:
 *   < 0 : inside river water
 *   = 0 : shoreline
 *   > 0 : on paper riverbank / island
 */
export function getRiverSignedDistance(x: number, z: number): number {
  let d = 999;
  for (let i = 0; i < RIVER_SEGMENTS.length; i++) {
    const s = RIVER_SEGMENTS[i];
    const abx = s.bx - s.ax;
    const abz = s.bz - s.az;
    const lenSq = abx * abx + abz * abz;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / lenSq));
    const px = s.ax + abx * t;
    const pz = s.az + abz * t;
    const dist = Math.hypot(x - px, z - pz);
    const halfW = s.widthA + (s.widthB - s.widthA) * t;
    const segD = dist - halfW;
    d = i === 0 ? segD : smoothMin(d, segD, 1.8);
  }
  return d;
}

/**
 * Computes normalized shoreline gradient pointing AWAY from water (into land).
 */
export function getBankNormal(x: number, z: number): Vec2 {
  const eps = 0.25;
  const dx = getRiverSignedDistance(x + eps, z) - getRiverSignedDistance(x - eps, z);
  const dz = getRiverSignedDistance(x, z + eps) - getRiverSignedDistance(x, z - eps);
  const len = Math.hypot(dx, dz) || 1;
  return { x: dx / len, z: dz / len };
}

/**
 * Computes the base river current vector at (x, z) taking into account the branching channel
 * geometry, the current tidal shift, and the level's current speed multiplier.
 */
export function getRiverBaseFlow(
  x: number,
  z: number,
  tide: TidePhaseConfig,
  speedMul = 1.0,
): Vec2 {
  let vx = 0;
  let vz = 0;
  let totalW = 0;

  for (let i = 0; i < RIVER_SEGMENTS.length; i++) {
    const s = RIVER_SEGMENTS[i];
    const abx = s.bx - s.ax;
    const abz = s.bz - s.az;
    const len = Math.hypot(abx, abz) || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / (len * len)));
    const px = s.ax + abx * t;
    const pz = s.az + abz * t;
    const dist = Math.hypot(x - px, z - pz);
    const halfW = s.widthA + (s.widthB - s.widthA) * t;
    const influence = Math.exp(-Math.pow(dist / (halfW * 1.15), 2) * 1.6) * s.flowWeight;
    if (influence > 0.002) {
      vx += (abx / len) * influence;
      vz += (abz / len) * influence;
      totalW += influence;
    }
  }

  if (totalW > 0.001) {
    vx /= totalW;
    vz /= totalW;
  } else {
    vz = 1;
  }

  // Normalize channel direction
  const baseLen = Math.hypot(vx, vz) || 1;
  vx /= baseLen;
  vz /= baseLen;

  // Apply tidal surge/reversal (keep upstream spawn area gently pushing into the map so boats always enter!)
  const spawnProtection = z < -15 ? Math.max(0, Math.min(1, (-15 - z) / 6)) : 0;
  const effectiveFlowMul = tide.flowMul * (1 - spawnProtection) + 1.0 * spawnProtection;

  let fx = vx * 2.95 * effectiveFlowMul * speedMul + tide.lateralBias * speedMul * (1 - spawnProtection * 0.7);
  let fz = vz * 2.95 * effectiveFlowMul * speedMul;

  // Strong waterfall pull right near the side spillway lips
  for (const wf of WATERFALLS) {
    const dx = x - wf.x;
    const dz = z - wf.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 6.2) {
      const pull = (1 - dist / 6.2) * 3.1 * Math.min(1.35, speedMul);
      fx += wf.dirX * pull;
      fz += wf.dirZ * pull;
    }
  }

  return { x: fx, z: fz };
}

/**
 * Paper-craft terrain elevation height for sculpting the 3D watercolor valley.
 */
export function getTerrainHeight(x: number, z: number): number {
  const sdf = getRiverSignedDistance(x, z);
  if (sdf <= -0.35) {
    // Riverbed depth
    return -1.05;
  }
  if (sdf < 0.85) {
    // Smooth bank rise
    const t = (sdf + 0.35) / 1.2;
    return -1.05 + t * t * (3 - 2 * t) * 1.65;
  }
  // Stepped origami hills away from the river
  const ridge = Math.sin(x * 0.16) * Math.cos(z * 0.14) * 1.25 + Math.sin((x + z) * 0.09) * 0.85;
  const edgeRise = Math.max(0, Math.abs(x) - 16) * 0.24 + Math.max(0, -z - 16) * 0.15;
  const rawH = 0.65 + Math.min(3.8, (sdf - 0.85) * 0.36) + Math.max(0, ridge) + edgeRise;
  // Subtle paper-terrace quantization for crisp layered cardstock look
  const step = 0.55;
  const q = Math.floor(rawH / step) * step;
  const frac = (rawH - q) / step;
  const smoothStep = q + frac * frac * (3 - 2 * frac) * step * 0.65 + frac * step * 0.35;
  return smoothStep;
}
