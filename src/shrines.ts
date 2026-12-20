import * as THREE from 'three';
import { getTerrainHeight } from './river';
import { applyOrigamiRimShader } from './textures';
import { PaperTextures } from './world';

export type ShrineUpgradeKind = 'reinforced' | 'speed';

export interface ShrineDef {
  id: string;
  name: string;
  upgrade: ShrineUpgradeKind;
  /** World XZ position of the 3D origami shrine on the riverbank */
  x: number;
  z: number;
  /** Facing Y rotation so the torii gate opens toward the river channel */
  rotY: number;
  /** Center of the upgrade aura projected onto the adjacent river water */
  auraX: number;
  auraZ: number;
  /** Radius of the water aura where passing boats receive the upgrade */
  auraRadius: number;
}

export const SHRINE_ACTIVE_DURATION = 14.0;

/**
 * 4 strategic riverbank Paper Shrine waypoints:
 * - Upper West & Upper East flank the main channel before the fork
 * - Mid West & Mid East flank the lower river branches before the harbors
 */
export const SHRINE_DEFS: ShrineDef[] = [
  {
    id: 'upper_west_armor',
    name: 'Ironfold Shrine',
    upgrade: 'reinforced',
    x: -6.0,
    z: -10.8,
    rotY: Math.PI * 0.5,
    auraX: -1.8,
    auraZ: -10.8,
    auraRadius: 3.3,
  },
  {
    id: 'upper_east_swift',
    name: 'Windcrest Shrine',
    upgrade: 'speed',
    x: 6.0,
    z: -10.8,
    rotY: -Math.PI * 0.5,
    auraX: 1.8,
    auraZ: -10.8,
    auraRadius: 3.3,
  },
  {
    id: 'lower_west_swift',
    name: 'Zephyr Gate Shrine',
    upgrade: 'speed',
    x: -16.4,
    z: 9.8,
    rotY: Math.PI * 0.48,
    auraX: -11.4,
    auraZ: 9.8,
    auraRadius: 3.4,
  },
  {
    id: 'lower_east_armor',
    name: 'Aegis Gate Shrine',
    upgrade: 'reinforced',
    x: 16.4,
    z: 9.8,
    rotY: -Math.PI * 0.48,
    auraX: 11.4,
    auraZ: 9.8,
    auraRadius: 3.4,
  },
];

export interface PaperShrineEntity {
  def: ShrineDef;
  root: THREE.Group;
  lanternGroup: THREE.Group;
  lanternMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  talismans: THREE.Mesh[];
  auraGroup: THREE.Group;
  auraRingMat: THREE.MeshBasicMaterial;
  auraDiscMat: THREE.MeshBasicMaterial;
  sigilGroup: THREE.Group;
  activeTimer: number;
  maxDuration: number;
  phase: number;
}

export interface ShrineActivationEvent {
  shrine: PaperShrineEntity;
  wasAlreadyActive: boolean;
}

export class PaperShrineManager {
  public readonly shrines: PaperShrineEntity[] = [];
  public litTotalCount = 0;

  constructor(
    private readonly scene: THREE.Scene,
    paperTextures: PaperTextures,
  ) {
    // Shared kozo cream paper for shrine pillars & plinth
    const kozoMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xf7efe0,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(1.04, 1.04),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.56,
        metalness: 0.04,
        flatShading: true,
      }),
      {
        rimColor: 0xffe49e,
        rimStrength: 0.50,
        rimPower: 2.3,
        paperWrap: 0.09,
        creaseStrength: 0.34,
        cacheKey: 'shrine_kozo',
      },
    );

    const plinthMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xd9cdb8,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.96, 0.96),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.72,
        metalness: 0.05,
        flatShading: true,
      }),
      {
        rimColor: 0xf7ebd2,
        rimStrength: 0.32,
        rimPower: 2.6,
        paperWrap: 0.07,
        creaseStrength: 0.34,
        cacheKey: 'shrine_plinth',
      },
    );

    const creaseMat = new THREE.LineBasicMaterial({
      color: 0x1d304a,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });

    for (let i = 0; i < SHRINE_DEFS.length; i++) {
      const def = SHRINE_DEFS[i];
      const entity = this.buildShrine(def, kozoMat, plinthMat, creaseMat, paperTextures, i);
      this.shrines.push(entity);
    }
  }

  private buildShrine(
    def: ShrineDef,
    kozoMat: THREE.MeshStandardMaterial,
    plinthMat: THREE.MeshStandardMaterial,
    creaseMat: THREE.LineBasicMaterial,
    paperTextures: PaperTextures,
    index: number,
  ): PaperShrineEntity {
    const isArmor = def.upgrade === 'reinforced';
    const baseTrimHex = isArmor ? 0x224c7a : 0xc84c36;
    const emissiveHex = isArmor ? 0x38a5e0 : 0xffa834;
    const auraHex = isArmor ? 0x55d0ff : 0xffc84a;

    const trimMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: baseTrimHex,
        emissive: emissiveHex,
        emissiveIntensity: 0.08,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.44,
        metalness: 0.14,
        flatShading: true,
      }),
      {
        rimColor: isArmor ? 0x8be0ff : 0xffcf88,
        rimStrength: 0.46,
        rimPower: 2.35,
        paperWrap: 0.08,
        creaseStrength: 0.35,
        cacheKey: isArmor ? 'shrine_trim_armor' : 'shrine_trim_speed',
      },
    );

    const lanternMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xfff5dc,
        emissive: 0xffc642,
        emissiveIntensity: 0.24,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.72, 0.72),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.34,
        metalness: 0.04,
        flatShading: true,
      }),
      {
        rimColor: 0xfff1b8,
        rimStrength: 0.52,
        rimPower: 2.1,
        paperWrap: 0.12,
        creaseStrength: 0.30,
        cacheKey: 'shrine_lantern',
      },
    );

    const root = new THREE.Group();
    const groundY = Math.max(0.28, getTerrainHeight(def.x, def.z));
    root.position.set(def.x, groundY, def.z);
    root.rotation.y = def.rotY;

    // 1. Folded Layered Cardstock Plinth
    const plinthGeo = new THREE.CylinderGeometry(1.15, 1.38, 0.34, 8);
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = 0.17;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    plinth.add(new THREE.LineSegments(new THREE.EdgesGeometry(plinthGeo, 18), creaseMat));
    root.add(plinth);

    // 2. Twin Origami Torii Pillars
    const pillarGeo = new THREE.CylinderGeometry(0.13, 0.17, 2.55, 6);
    for (const sx of [-0.88, 0.88]) {
      const p = new THREE.Mesh(pillarGeo, trimMat);
      p.position.set(sx, 1.48, 0);
      p.castShadow = true;
      p.receiveShadow = true;
      p.add(new THREE.LineSegments(new THREE.EdgesGeometry(pillarGeo, 18), creaseMat));
      root.add(p);

      // Pillar foot collar
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.24, 6), kozoMat);
      foot.position.set(sx, 0.42, 0);
      root.add(foot);
    }

    // 3. Lower Tie-Beam (Nuki) & Folded Upturned Top Roof Beam (Kasagi)
    const nukiGeo = new THREE.BoxGeometry(2.35, 0.22, 0.26);
    const nuki = new THREE.Mesh(nukiGeo, trimMat);
    nuki.position.set(0, 2.25, 0);
    nuki.castShadow = true;
    nuki.add(new THREE.LineSegments(new THREE.EdgesGeometry(nukiGeo, 16), creaseMat));
    root.add(nuki);

    const kasagiGeo = new THREE.BoxGeometry(2.95, 0.26, 0.46);
    const kasagi = new THREE.Mesh(kasagiGeo, kozoMat);
    kasagi.position.set(0, 2.74, 0);
    kasagi.castShadow = true;
    kasagi.add(new THREE.LineSegments(new THREE.EdgesGeometry(kasagiGeo, 16), creaseMat));
    root.add(kasagi);

    // Upturned origami eave tips on the roof beam
    const eaveGeo = new THREE.ConeGeometry(0.28, 0.65, 4);
    const eaveEdges = new THREE.EdgesGeometry(eaveGeo, 16);
    for (const sx of [-1, 1]) {
      const eave = new THREE.Mesh(eaveGeo, trimMat);
      eave.position.set(sx * 1.56, 2.86, 0);
      eave.rotation.z = -sx * 1.05;
      eave.castShadow = true;
      eave.add(new THREE.LineSegments(eaveEdges, creaseMat));
      root.add(eave);
    }

    // Central crest tablet between nuki and kasagi
    const crestGeo = new THREE.OctahedronGeometry(0.24, 0);
    crestGeo.scale(0.8, 1.15, 0.45);
    const crest = new THREE.Mesh(crestGeo, lanternMat);
    crest.position.set(0, 2.5, 0.08);
    root.add(crest);

    // 4. Hanging Folded Paper Lantern (Chochin)
    const lanternGroup = new THREE.Group();
    lanternGroup.position.set(0, 2.18, 0.04);

    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.32, 4), trimMat);
    cord.position.y = -0.16;
    lanternGroup.add(cord);

    const lanternBodyGeo = new THREE.OctahedronGeometry(0.36, 1);
    lanternBodyGeo.scale(0.92, 1.25, 0.92);
    const lanternBody = new THREE.Mesh(lanternBodyGeo, lanternMat);
    lanternBody.position.y = -0.58;
    lanternBody.castShadow = true;
    lanternBody.add(new THREE.LineSegments(new THREE.EdgesGeometry(lanternBodyGeo, 16), creaseMat));
    lanternGroup.add(lanternBody);

    const capGeo = new THREE.CylinderGeometry(0.22, 0.25, 0.1, 6);
    const topCap = new THREE.Mesh(capGeo, trimMat);
    topCap.position.y = -0.22;
    const botCap = new THREE.Mesh(capGeo, trimMat);
    botCap.position.y = -0.94;
    lanternGroup.add(topCap, botCap);

    root.add(lanternGroup);

    // 5. Twin Hanging Paper Shide Talismans
    const talismans: THREE.Mesh[] = [];
    const talGeo = new THREE.PlaneGeometry(0.22, 0.56);
    for (const sx of [-0.52, 0.52]) {
      const tal = new THREE.Mesh(talGeo, kozoMat);
      tal.position.set(sx, 1.92, 0.14);
      tal.rotation.z = sx * 0.15;
      root.add(tal);
      talismans.push(tal);
    }

    this.scene.add(root);

    // 6. River Upgrade Aura Ring + Rotating Origami Sigil on the Water Surface
    const auraGroup = new THREE.Group();
    auraGroup.position.set(def.auraX, 0.11, def.auraZ);

    const auraRingGeo = new THREE.RingGeometry(def.auraRadius * 0.82, def.auraRadius, 36);
    auraRingGeo.rotateX(-Math.PI / 2);
    const auraRingMat = new THREE.MeshBasicMaterial({
      color: auraHex,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const auraRing = new THREE.Mesh(auraRingGeo, auraRingMat);
    auraRing.renderOrder = 3;
    auraGroup.add(auraRing);

    const auraDiscGeo = new THREE.CircleGeometry(def.auraRadius * 0.82, 32);
    auraDiscGeo.rotateX(-Math.PI / 2);
    const auraDiscMat = new THREE.MeshBasicMaterial({
      color: 0xffd564,
      transparent: true,
      opacity: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const auraDisc = new THREE.Mesh(auraDiscGeo, auraDiscMat);
    auraDisc.renderOrder = 2;
    auraGroup.add(auraDisc);

    // Inner origami sigil (diamond shield for Reinforced, twin chevrons for Speed Skiff)
    const sigilGroup = new THREE.Group();
    sigilGroup.position.y = 0.04;
    const sigilMat = new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    if (isArmor) {
      const hexRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.24, 6), sigilMat);
      hexRing.rotation.x = -Math.PI / 2;
      sigilGroup.add(hexRing);
    } else {
      const triA = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.12, 3), sigilMat);
      triA.rotation.x = -Math.PI / 2;
      const triB = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.72, 3), sigilMat);
      triB.rotation.x = -Math.PI / 2;
      triB.rotation.z = Math.PI;
      sigilGroup.add(triA, triB);
    }
    auraGroup.add(sigilGroup);
    this.scene.add(auraGroup);

    return {
      def,
      root,
      lanternGroup,
      lanternMat,
      trimMat,
      talismans,
      auraGroup,
      auraRingMat,
      auraDiscMat,
      sigilGroup,
      activeTimer: 0,
      maxDuration: SHRINE_ACTIVE_DURATION,
      phase: index * 1.4,
    };
  }

  public reset(): void {
    this.litTotalCount = 0;
    for (const s of this.shrines) {
      s.activeTimer = 0;
      this.applyVisualState(s, 0);
    }
  }

  public getActiveCount(): number {
    let n = 0;
    for (const s of this.shrines) {
      if (s.activeTimer > 0) n++;
    }
    return n;
  }

  private pointToSegmentDist(
    px: number,
    pz: number,
    ax: number,
    az: number,
    bx: number,
    bz: number,
  ): number {
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
    return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
  }

  /**
   * Returns true if (x, z) is near any riverbank Paper Shrine or its lantern aura,
   * so players can begin an ink stroke directly on/behind a riverbank shrine.
   */
  public isNearAnyShrine(x: number, z: number): boolean {
    for (const s of this.shrines) {
      if (Math.hypot(x - s.def.x, z - s.def.z) <= 4.8) return true;
      if (Math.hypot(x - s.def.auraX, z - s.def.auraZ) <= s.def.auraRadius + 1.0) return true;
    }
    return false;
  }

  private igniteShrine(s: PaperShrineEntity): ShrineActivationEvent {
    const wasAlreadyActive = s.activeTimer > 0.5;
    s.activeTimer = s.maxDuration;
    if (!wasAlreadyActive) {
      this.litTotalCount += 1;
    }
    return { shrine: s, wasAlreadyActive };
  }

  /**
   * Checks if a drawn ink point touches a shrine's riverbank plinth/lantern or its river aura.
   * Returns any shrines ignited by this ink point.
   */
  public tryActivateByPoint(x: number, z: number): ShrineActivationEvent[] {
    const activated: ShrineActivationEvent[] = [];
    for (const s of this.shrines) {
      const dShrine = Math.hypot(x - s.def.x, z - s.def.z);
      const dAura = Math.hypot(x - s.def.auraX, z - s.def.auraZ);
      if (dShrine <= 4.4 || dAura <= s.def.auraRadius + 0.55) {
        activated.push(this.igniteShrine(s));
      }
    }
    return activated;
  }

  /**
   * Checks if a drawn ink line segment (ax, az) -> (bx, bz) passes through any shrine's
   * riverbank plinth/lantern or its river aura, ensuring fast swipes reliably ignite waypoints.
   */
  public tryActivateBySegment(ax: number, az: number, bx: number, bz: number): ShrineActivationEvent[] {
    const activated: ShrineActivationEvent[] = [];
    for (const s of this.shrines) {
      const dShrine = this.pointToSegmentDist(s.def.x, s.def.z, ax, az, bx, bz);
      const dAura = this.pointToSegmentDist(s.def.auraX, s.def.auraZ, ax, az, bx, bz);
      if (dShrine <= 4.4 || dAura <= s.def.auraRadius + 0.55) {
        activated.push(this.igniteShrine(s));
      }
    }
    return activated;
  }

  public activateByIndex(index: number): ShrineActivationEvent | null {
    if (this.shrines.length === 0) return null;
    const idx = ((Math.floor(index) % this.shrines.length) + this.shrines.length) % this.shrines.length;
    return this.igniteShrine(this.shrines[idx]);
  }

  /**
   * Returns all activated shrines whose river upgrade aura overlaps a boat at (bx, bz),
   * sorted nearest-first so overlapping upper-channel auras never block each other.
   */
  public findActiveShrinesForBoat(bx: number, bz: number, boatRadius: number): PaperShrineEntity[] {
    const matches: Array<{ shrine: PaperShrineEntity; dist: number }> = [];
    for (const s of this.shrines) {
      if (s.activeTimer <= 0) continue;
      const dist = Math.hypot(bx - s.def.auraX, bz - s.def.auraZ);
      if (dist <= s.def.auraRadius + boatRadius * 0.65) {
        matches.push({ shrine: s, dist });
      }
    }
    matches.sort((a, b) => a.dist - b.dist);
    return matches.map((m) => m.shrine);
  }

  public update(dt: number, elapsed: number): void {
    for (const s of this.shrines) {
      if (s.activeTimer > 0) {
        s.activeTimer = Math.max(0, s.activeTimer - dt);
      }
      this.applyVisualState(s, elapsed);
    }
  }

  private applyVisualState(s: PaperShrineEntity, elapsed: number): void {
    const isActive = s.activeTimer > 0;
    const fadeOut = isActive ? Math.min(1, s.activeTimer / 1.8) : 0;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * (isActive ? 5.6 : 1.9) + s.phase);

    // Gentle lantern sway (livelier when glowing)
    s.lanternGroup.rotation.z = Math.sin(elapsed * (isActive ? 3.8 : 1.7) + s.phase) * (isActive ? 0.14 : 0.05);
    s.lanternGroup.rotation.x = Math.cos(elapsed * 2.1 + s.phase) * 0.04;

    // Shide paper talismans flutter in the river breeze
    for (let i = 0; i < s.talismans.length; i++) {
      s.talismans[i].rotation.x = Math.sin(elapsed * (isActive ? 5.2 : 2.3) + s.phase + i) * (isActive ? 0.28 : 0.1);
    }

    // Warm ink-gold lantern bloom when activated; inviting warm paper glow when unlit
    s.lanternMat.emissiveIntensity = isActive
      ? 1.75 + pulse * 1.15 * fadeOut
      : 0.48 + pulse * 0.24;
    s.trimMat.emissiveIntensity = isActive
      ? 0.56 + pulse * 0.4 * fadeOut
      : 0.14 + pulse * 0.06;

    // River upgrade aura ring & sigil (clearly readable unlit; radiant when inked)
    s.auraRingMat.opacity = isActive
      ? (0.72 + pulse * 0.26) * fadeOut
      : 0.36 + pulse * 0.12;
    s.auraDiscMat.opacity = isActive
      ? (0.22 + pulse * 0.10) * fadeOut
      : 0.08 + pulse * 0.03;

    const ringScale = isActive
      ? 1.0 + Math.sin(elapsed * 4.2 + s.phase) * 0.06
      : 0.95 + Math.sin(elapsed * 1.8 + s.phase) * 0.03;
    s.auraGroup.scale.setScalar(ringScale);

    s.sigilGroup.rotation.y = elapsed * (isActive ? 1.85 : 0.44) * (s.def.upgrade === 'speed' ? 1 : -1);
    for (const child of s.sigilGroup.children) {
      if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
        child.material.opacity = isActive ? (0.78 + pulse * 0.20) * fadeOut : 0.42 + pulse * 0.08;
      }
    }
  }
}
