import * as THREE from 'three';
import { KRAKEN_BEND_SPOTS, KrakenBendSpot } from './river';
import { applyOrigamiRimShader } from './textures';
import { KrakenPhase } from './types';
import { PaperTextures } from './world';

export interface KrakenSweepArm {
  index: number;
  originX: number;
  originZ: number;
  tipX: number;
  tipZ: number;
  angle: number;
  sweepDir: 1 | -1;
  reach: number;
  /** True while the arm is actively sweeping forward (not recoiling from a wall block) */
  active: boolean;
  /** True if this arm is currently in wall-blocked recoil */
  blocked: boolean;
}

export interface KrakenStepEvents {
  enteredWarning: boolean;
  enteredEmerging: boolean;
  enteredSweeping: boolean;
  enteredSubmerging: boolean;
  finished: boolean;
  warningProgress: number;
  churnTick: boolean;
  sweepSplashPoints: Array<{ x: number; z: number; dirX: number; dirZ: number }>;
}

interface ArticulatedTentacle {
  rootPivot: THREE.Group;
  segments: THREE.Group[];
  baseAngle: number;
  sweepDir: 1 | -1;
  phaseOffset: number;
  currentAngle: number;
  currentReach: number;
  recoilTimer: number;
  recoilPeakAngle: number;
  blockedDist: number;
  wallHitCooldown: number;
  splashTimer: number;
}

export const KRAKEN_WARNING_DURATION = 2.6;
export const KRAKEN_EMERGE_DURATION = 1.35;
export const KRAKEN_SWEEP_DURATION = 4.9;
export const KRAKEN_SUBMERGE_DURATION = 1.55;
const SEGMENTS_PER_TENTACLE = 5;

function createOrigamiTentacleSegmentGeometry(len: number, rBase: number, rTip: number): THREE.BufferGeometry {
  // 5-sided pleated origami tapered prism along +X (so local X is radial outward along the tentacle)
  const sides = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Base ring (x = 0) and tip ring (x = len)
  for (let ring = 0; ring < 2; ring++) {
    const x = ring === 0 ? 0 : len;
    const rad = ring === 0 ? rBase : rTip;
    for (let i = 0; i < sides; i++) {
      const ang = (i / sides) * Math.PI * 2 + ring * 0.14;
      const pleat = i % 2 === 0 ? 1.12 : 0.86;
      const y = Math.cos(ang) * rad * pleat;
      const z = Math.sin(ang) * rad * pleat;
      positions.push(x, y, z);
      uvs.push(ring, i / sides);
    }
  }

  // Tip cap apex
  const tipApexIdx = sides * 2;
  positions.push(len + rTip * 1.15, 0, 0);
  uvs.push(1.1, 0.5);

  for (let i = 0; i < sides; i++) {
    const ni = (i + 1) % sides;
    const a = i;
    const b = ni;
    const c = sides + ni;
    const d = sides + i;
    indices.push(a, b, c, a, c, d);
    indices.push(sides + i, sides + ni, tipApexIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  const nonIndexed = geo.toNonIndexed();
  geo.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

export class OrigamiKraken {
  public readonly root = new THREE.Group();
  public phase: KrakenPhase = 'dormant';
  public spot: KrakenBendSpot = KRAKEN_BEND_SPOTS[0];

  private bodyRoot = new THREE.Group();
  private headRoot = new THREE.Group();
  private eyeMaterials: THREE.MeshStandardMaterial[] = [];
  private tentacles: ArticulatedTentacle[] = [];

  private shadowDisc: THREE.Mesh;
  private crimsonGlowDisc: THREE.Mesh;
  private warningOuterRing: THREE.Mesh;
  private warningInnerRing: THREE.Mesh;

  private phaseTimer = 0;
  private churnTimer = 0;
  private totalDuration =
    KRAKEN_WARNING_DURATION + KRAKEN_EMERGE_DURATION + KRAKEN_SWEEP_DURATION + KRAKEN_SUBMERGE_DURATION;
  private elapsedActive = 0;

  constructor(
    private readonly scene: THREE.Scene,
    headTemplate: THREE.Group,
    paperTextures: PaperTextures,
  ) {
    this.root.visible = false;
    this.root.add(this.bodyRoot);

    // 1. Colossal Origami Kraken Head (loaded from assets/models/origami_kraken_head.glb)
    const headClone = headTemplate.clone(true);
    headClone.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || obj.userData.isCreaseLine) return;
      const m = obj as THREE.Mesh;
      const src = m.material as THREE.MeshStandardMaterial;
      const mat = src ? src.clone() : new THREE.MeshStandardMaterial({ color: 0x162945 });
      const isEye = mat.name.includes('KrakenEye');
      if (isEye) {
        mat.color.setHex(0xff4230);
        mat.emissive.setHex(0xff2a1a);
        mat.emissiveIntensity = 2.6;
        mat.roughness = 0.22;
        this.eyeMaterials.push(mat);
      } else {
        mat.map = paperTextures.origamiColor;
        mat.normalMap = paperTextures.origamiNormal;
        mat.normalScale = new THREE.Vector2(1.08, 1.08);
        mat.roughnessMap = paperTextures.origamiRoughness;
        mat.roughness = Math.max(0.56, mat.roughness);
        mat.flatShading = true;
        applyOrigamiRimShader(mat, {
          rimColor: 0xff6654,
          rimStrength: 0.54,
          rimPower: 2.4,
          paperWrap: 0.07,
          creaseStrength: 0.38,
          cacheKey: 'kraken_head',
        });
      }
      m.material = mat;
      m.castShadow = true;
      m.receiveShadow = true;
    });
    this.addCreaseLines(headClone, 16, 0x091220, 0.54);
    this.headRoot.add(headClone);
    this.bodyRoot.add(this.headRoot);

    // 2. Four Colossal Articulated Origami Tentacles (5 hierarchical folded-paper segments each)
    const primaryMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0x182d4d,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(1.06, 1.06),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.66,
        metalness: 0.08,
        flatShading: true,
      }),
      {
        rimColor: 0x6ec8f2,
        rimStrength: 0.48,
        rimPower: 2.45,
        paperWrap: 0.07,
        creaseStrength: 0.36,
        cacheKey: 'kraken_tentacle',
      },
    );
    const accentMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xb8382e,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.56,
        metalness: 0.10,
        flatShading: true,
      }),
      {
        rimColor: 0xff7c60,
        rimStrength: 0.54,
        rimPower: 2.3,
        paperWrap: 0.08,
        creaseStrength: 0.36,
        cacheKey: 'kraken_accent',
      },
    );
    const creaseMat = new THREE.LineBasicMaterial({
      color: 0x081120,
      transparent: true,
      opacity: 0.50,
      depthWrite: false,
    });

    const segLengths = [1.85, 1.72, 1.56, 1.38, 1.24];
    const segRadii = [0.62, 0.51, 0.40, 0.30, 0.20, 0.07];
    const segGeos = segLengths.map((len, idx) =>
      createOrigamiTentacleSegmentGeometry(len, segRadii[idx], segRadii[idx + 1]),
    );
    const segEdges = segGeos.map((g) => new THREE.EdgesGeometry(g, 16));

    // Origami sucker-fin spikes along each segment
    const finGeo = new THREE.ConeGeometry(0.18, 0.44, 4);
    finGeo.rotateZ(-Math.PI * 0.5);

    for (let t = 0; t < 4; t++) {
      const rootPivot = new THREE.Group();
      rootPivot.position.set(0, 0.45, 0);
      const segments: THREE.Group[] = [];
      let parent: THREE.Object3D = rootPivot;

      for (let s = 0; s < SEGMENTS_PER_TENTACLE; s++) {
        const segGroup = new THREE.Group();
        if (s > 0) {
          segGroup.position.set(segLengths[s - 1] * 0.94, 0, 0);
        } else {
          segGroup.position.set(1.25, 0, 0);
        }

        const mesh = new THREE.Mesh(segGeos[s], s === 2 || s === 4 ? accentMat : primaryMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const lines = new THREE.LineSegments(segEdges[s], creaseMat);
        lines.scale.setScalar(1.006);
        mesh.add(lines);
        segGroup.add(mesh);

        // Crisp origami dorsal fin-crest on alternating segments
        if (s < 4) {
          const fin = new THREE.Mesh(finGeo, s % 2 === 0 ? accentMat : primaryMat);
          fin.position.set(segLengths[s] * 0.52, segRadii[s] * 0.78, 0);
          fin.rotation.z = 0.55;
          fin.castShadow = true;
          segGroup.add(fin);
        }

        parent.add(segGroup);
        segments.push(segGroup);
        parent = segGroup;
      }

      this.bodyRoot.add(rootPivot);
      this.tentacles.push({
        rootPivot,
        segments,
        baseAngle: (t / 4) * Math.PI * 2,
        sweepDir: t % 2 === 0 ? 1 : -1,
        phaseOffset: t * 0.85,
        currentAngle: 0,
        currentReach: 0,
        recoilTimer: 0,
        recoilPeakAngle: 0,
        blockedDist: 99,
        wallHitCooldown: 0,
        splashTimer: 0,
      });
    }

    // 3. Phase 1 Warning / Churn Underwater Shadow & Glowing Crimson/Ink Ripples
    const shadowGeo = new THREE.CircleGeometry(4.6, 36);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadowDisc = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        color: 0x071020,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    this.shadowDisc.position.y = 0.065;
    this.shadowDisc.renderOrder = 2;
    this.root.add(this.shadowDisc);

    const crimsonGeo = new THREE.CircleGeometry(3.2, 32);
    crimsonGeo.rotateX(-Math.PI / 2);
    this.crimsonGlowDisc = new THREE.Mesh(
      crimsonGeo,
      new THREE.MeshBasicMaterial({
        color: 0xb8291e,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.crimsonGlowDisc.position.y = 0.075;
    this.crimsonGlowDisc.renderOrder = 2;
    this.root.add(this.crimsonGlowDisc);

    const outerRingGeo = new THREE.RingGeometry(4.4, 5.15, 48);
    outerRingGeo.rotateX(-Math.PI / 2);
    this.warningOuterRing = new THREE.Mesh(
      outerRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0xc9382a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.warningOuterRing.position.y = 0.098;
    this.warningOuterRing.renderOrder = 3;
    this.root.add(this.warningOuterRing);

    const innerRingGeo = new THREE.RingGeometry(2.3, 2.85, 40);
    innerRingGeo.rotateX(-Math.PI / 2);
    this.warningInnerRing = new THREE.Mesh(
      innerRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0x10203a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.warningInnerRing.position.y = 0.095;
    this.warningInnerRing.renderOrder = 3;
    this.root.add(this.warningInnerRing);

    this.scene.add(this.root);
  }

  private addCreaseLines(root: THREE.Object3D, thresholdAngle: number, color: number, opacity: number): void {
    const meshes: THREE.Mesh[] = [];
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && !obj.userData.isCreaseLine) {
        meshes.push(obj as THREE.Mesh);
      }
    });
    const lineMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    for (const mesh of meshes) {
      const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
      const lines = new THREE.LineSegments(edgesGeo, lineMat);
      lines.userData.isCreaseLine = true;
      lines.scale.setScalar(1.005);
      mesh.add(lines);
    }
  }

  public isActive(): boolean {
    return this.phase !== 'dormant';
  }

  public getRemainingSeconds(): number {
    if (this.phase === 'dormant') return 0;
    return Math.max(0, this.totalDuration - this.elapsedActive);
  }

  public trigger(spot: KrakenBendSpot): boolean {
    if (this.phase !== 'dormant') return false;
    this.spot = spot;
    this.phase = 'warning';
    this.phaseTimer = 0;
    this.elapsedActive = 0;
    this.churnTimer = 0;

    this.root.position.set(spot.x, 0, spot.z);
    this.root.visible = true;
    this.bodyRoot.position.y = -8.5;
    this.headRoot.rotation.set(0, spot.facingY, 0);

    for (let i = 0; i < this.tentacles.length; i++) {
      const t = this.tentacles[i];
      t.baseAngle = spot.tentacleBaseAngles[i];
      t.sweepDir = i % 2 === 0 ? 1 : -1;
      t.currentAngle = t.baseAngle - t.sweepDir * 0.72;
      t.currentReach = 0;
      t.recoilTimer = 0;
      t.blockedDist = 99;
      t.wallHitCooldown = 0;
      t.splashTimer = 0.1 * i;
    }

    return true;
  }

  public reset(): void {
    this.phase = 'dormant';
    this.phaseTimer = 0;
    this.elapsedActive = 0;
    this.root.visible = false;
    this.bodyRoot.position.y = -8.5;
    (this.shadowDisc.material as THREE.MeshBasicMaterial).opacity = 0;
    (this.crimsonGlowDisc.material as THREE.MeshBasicMaterial).opacity = 0;
    (this.warningOuterRing.material as THREE.MeshBasicMaterial).opacity = 0;
    (this.warningInnerRing.material as THREE.MeshBasicMaterial).opacity = 0;
  }

  /**
   * Called by game simulation when a player's Ink Wall physically intercepts a sweeping Kraken tentacle.
   * Triggers a springy recoil bounce and short stun on that limb so boats behind the wall stay safe.
   */
  public deflectTentacle(index: number, wallDist: number): boolean {
    const t = this.tentacles[index];
    if (!t || t.wallHitCooldown > 0) return false;
    t.recoilTimer = 0.78;
    t.recoilPeakAngle = t.currentAngle;
    t.blockedDist = Math.max(1.8, wallDist);
    t.wallHitCooldown = 0.85;
    t.sweepDir = t.sweepDir === 1 ? -1 : 1;
    return true;
  }

  public getActiveSweepArms(): KrakenSweepArm[] {
    if (this.phase !== 'sweeping') return [];
    const arms: KrakenSweepArm[] = [];
    for (let i = 0; i < this.tentacles.length; i++) {
      const t = this.tentacles[i];
      const reach = Math.min(t.currentReach, t.recoilTimer > 0 ? t.blockedDist : this.spot.reach);
      const tipX = this.spot.x + Math.cos(t.currentAngle) * reach;
      const tipZ = this.spot.z + Math.sin(t.currentAngle) * reach;
      arms.push({
        index: i,
        originX: this.spot.x,
        originZ: this.spot.z,
        tipX,
        tipZ,
        angle: t.currentAngle,
        sweepDir: t.sweepDir,
        reach,
        active: t.recoilTimer <= 0.18 && reach > 2.2,
        blocked: t.recoilTimer > 0,
      });
    }
    return arms;
  }

  /** Returns underwater shadow data (x, z, radius, intensity) for optional water shader darkening */
  public getWaterShadowState(): { x: number; z: number; radius: number; intensity: number } {
    if (this.phase === 'dormant') {
      return { x: 999, z: 999, radius: 1, intensity: 0 };
    }
    if (this.phase === 'warning') {
      const p = Math.min(1, this.phaseTimer / KRAKEN_WARNING_DURATION);
      return { x: this.spot.x, z: this.spot.z, radius: 5.5 + p * 2.2, intensity: 0.45 + p * 0.55 };
    }
    if (this.phase === 'emerging' || this.phase === 'sweeping') {
      return { x: this.spot.x, z: this.spot.z, radius: 7.4, intensity: 0.95 };
    }
    const p = Math.min(1, this.phaseTimer / KRAKEN_SUBMERGE_DURATION);
    return { x: this.spot.x, z: this.spot.z, radius: 7.4 * (1 - p * 0.3), intensity: (1 - p) * 0.85 };
  }

  public update(dt: number, elapsed: number): KrakenStepEvents {
    const out: KrakenStepEvents = {
      enteredWarning: false,
      enteredEmerging: false,
      enteredSweeping: false,
      enteredSubmerging: false,
      finished: false,
      warningProgress: 0,
      churnTick: false,
      sweepSplashPoints: [],
    };

    if (this.phase === 'dormant') return out;

    this.phaseTimer += dt;
    this.elapsedActive += dt;

    const shadowMat = this.shadowDisc.material as THREE.MeshBasicMaterial;
    const crimsonMat = this.crimsonGlowDisc.material as THREE.MeshBasicMaterial;
    const outerMat = this.warningOuterRing.material as THREE.MeshBasicMaterial;
    const innerMat = this.warningInnerRing.material as THREE.MeshBasicMaterial;

    // Pulse glowing crimson eyes
    const eyePulse = 2.2 + Math.sin(elapsed * 7.5) * 0.85;
    for (const em of this.eyeMaterials) {
      em.emissiveIntensity = eyePulse;
    }

    if (this.phase === 'warning') {
      const p = Math.min(1, this.phaseTimer / KRAKEN_WARNING_DURATION);
      out.warningProgress = p;

      const pulse = 0.5 + 0.5 * Math.sin(elapsed * (7.5 + p * 8.0));
      shadowMat.opacity = 0.25 + p * 0.52;
      this.shadowDisc.scale.setScalar(0.65 + p * 0.52);

      crimsonMat.opacity = 0.14 + pulse * 0.26 + p * 0.24;
      this.crimsonGlowDisc.scale.setScalar(0.75 + p * 0.45 + pulse * 0.12);

      outerMat.opacity = 0.34 + pulse * 0.44;
      this.warningOuterRing.scale.setScalar(0.72 + p * 0.55);
      this.warningOuterRing.rotation.y = elapsed * 0.8;

      innerMat.opacity = 0.42 + (1 - pulse) * 0.35;
      this.warningInnerRing.scale.setScalar(0.8 + p * 0.32);
      this.warningInnerRing.rotation.y = -elapsed * 1.25;

      // Shadowy silhouette begins rising slightly toward surface
      this.bodyRoot.position.y = -8.5 + p * 3.1;

      this.churnTimer -= dt;
      if (this.churnTimer <= 0) {
        this.churnTimer = 0.11 - p * 0.04;
        out.churnTick = true;
      }

      if (this.phaseTimer >= KRAKEN_WARNING_DURATION) {
        this.phase = 'emerging';
        this.phaseTimer = 0;
        out.enteredEmerging = true;
      }
    } else if (this.phase === 'emerging') {
      const p = Math.min(1, this.phaseTimer / KRAKEN_EMERGE_DURATION);
      // Dramatic overshoot rise out of the water
      const ease = 1 - Math.pow(1 - p, 2.8);
      const overshoot = Math.sin(p * Math.PI) * 0.65;
      this.bodyRoot.position.y = -5.4 + ease * 5.65 + overshoot;

      this.headRoot.rotation.y = this.spot.facingY + Math.sin(p * Math.PI * 2) * 0.16;
      this.headRoot.rotation.x = -0.18 * (1 - p);

      shadowMat.opacity = 0.72;
      crimsonMat.opacity = 0.32 * (1 - p * 0.4);
      outerMat.opacity = 0.55 * (1 - p * 0.5);
      innerMat.opacity = 0.52 * (1 - p * 0.4);

      // Tentacles unfurl dramatically upward and outward during emergence
      for (let i = 0; i < this.tentacles.length; i++) {
        const t = this.tentacles[i];
        t.currentAngle = t.baseAngle - t.sweepDir * 0.78 * ease;
        t.currentReach = this.spot.reach * (0.35 + ease * 0.55);
        t.rootPivot.rotation.y = -t.currentAngle;
        for (let s = 0; s < t.segments.length; s++) {
          const seg = t.segments[s];
          const lift = (1 - p) * 0.45 + Math.sin(elapsed * 5.5 + i + s * 0.7) * 0.08;
          seg.rotation.z = s === 0 ? 0.52 * (1 - ease * 0.55) : -0.18 + lift * 0.35;
          seg.rotation.y = Math.sin(elapsed * 4.0 + i * 1.4 + s * 0.65) * 0.16;
        }
      }

      if (this.phaseTimer >= KRAKEN_EMERGE_DURATION) {
        this.phase = 'sweeping';
        this.phaseTimer = 0;
        out.enteredSweeping = true;
      }
    } else if (this.phase === 'sweeping') {
      const p = Math.min(1, this.phaseTimer / KRAKEN_SWEEP_DURATION);
      this.bodyRoot.position.y = 0.25 + Math.sin(elapsed * 3.1) * 0.24;
      this.headRoot.rotation.y = this.spot.facingY + Math.sin(elapsed * 1.65) * 0.34;
      this.headRoot.rotation.z = Math.sin(elapsed * 2.4) * 0.09;
      this.headRoot.rotation.x = Math.cos(elapsed * 1.9) * 0.07;

      shadowMat.opacity = 0.68;
      crimsonMat.opacity = 0.22 + Math.sin(elapsed * 6.0) * 0.08;
      outerMat.opacity = 0.28 * (1 - p * 0.4);
      innerMat.opacity = 0.32 * (1 - p * 0.3);

      // Choreographed multi-tentacle lane sweeps!
      for (let i = 0; i < this.tentacles.length; i++) {
        const t = this.tentacles[i];
        if (t.wallHitCooldown > 0) {
          t.wallHitCooldown = Math.max(0, t.wallHitCooldown - dt);
        }

        if (t.recoilTimer > 0) {
          // Springy recoil bounce back after slamming into a player Ink Wall!
          t.recoilTimer = Math.max(0, t.recoilTimer - dt);
          const recT = 1 - t.recoilTimer / 0.78;
          const recoilCurl = Math.sin(recT * Math.PI);
          t.currentAngle = t.recoilPeakAngle - t.sweepDir * 0.35 * recoilCurl;
          t.currentReach = Math.min(this.spot.reach, t.blockedDist * (0.72 + 0.28 * (1 - recoilCurl)));
          t.rootPivot.rotation.y = -t.currentAngle;

          for (let s = 0; s < t.segments.length; s++) {
            const seg = t.segments[s];
            // Curl upward & back dramatically when blocked by an ink wall
            seg.rotation.z = (s === 0 ? 0.42 : 0.28) * recoilCurl + Math.sin(elapsed * 12 + s) * 0.08;
            seg.rotation.y = -t.sweepDir * 0.26 * recoilCurl;
          }
        } else {
          // Broad rhythmic sweep across river lanes
          const sweepSpeed = 1.65 + (i % 2) * 0.25;
          const wave = Math.sin(this.phaseTimer * sweepSpeed + t.phaseOffset);
          const sweepArc = 0.88;
          t.currentAngle = t.baseAngle + wave * sweepArc * t.sweepDir;
          const extend = 0.82 + 0.18 * Math.abs(Math.cos(this.phaseTimer * sweepSpeed + t.phaseOffset));
          t.currentReach = this.spot.reach * extend;
          t.rootPivot.rotation.y = -t.currentAngle;

          const velSign = Math.cos(this.phaseTimer * sweepSpeed + t.phaseOffset) * t.sweepDir;
          for (let s = 0; s < t.segments.length; s++) {
            const seg = t.segments[s];
            // Low sweeping posture skimming the water surface with trailing S-curve whip
            const basePitch = s === 0 ? 0.14 : s === 1 ? -0.12 : s === 2 ? -0.05 : 0.08;
            seg.rotation.z = basePitch + Math.sin(elapsed * 4.5 + i + s * 0.85) * 0.11;
            seg.rotation.y = -velSign * (0.14 + s * 0.055) + Math.sin(elapsed * 5.2 + s * 0.9) * 0.08;
          }

          // Emit churning water spray along the sweeping tentacle tip
          t.splashTimer -= dt;
          if (t.splashTimer <= 0) {
            t.splashTimer = 0.18;
            const splashDist = t.currentReach * (0.55 + Math.random() * 0.4);
            const sx = this.spot.x + Math.cos(t.currentAngle) * splashDist;
            const sz = this.spot.z + Math.sin(t.currentAngle) * splashDist;
            const tangX = -Math.sin(t.currentAngle) * (velSign >= 0 ? 1 : -1);
            const tangZ = Math.cos(t.currentAngle) * (velSign >= 0 ? 1 : -1);
            out.sweepSplashPoints.push({ x: sx, z: sz, dirX: tangX, dirZ: tangZ });
          }
        }
      }

      if (this.phaseTimer >= KRAKEN_SWEEP_DURATION) {
        this.phase = 'submerging';
        this.phaseTimer = 0;
        out.enteredSubmerging = true;
      }
    } else if (this.phase === 'submerging') {
      const p = Math.min(1, this.phaseTimer / KRAKEN_SUBMERGE_DURATION);
      const easeIn = p * p;
      this.bodyRoot.position.y = 0.25 - easeIn * 9.2;
      this.headRoot.rotation.x = easeIn * 0.25;

      shadowMat.opacity = 0.65 * (1 - p);
      crimsonMat.opacity = 0.22 * (1 - p);
      outerMat.opacity = 0.22 * (1 - p);
      innerMat.opacity = 0.25 * (1 - p);

      // Curl tentacles inward as the Kraken sinks back into the river
      for (let i = 0; i < this.tentacles.length; i++) {
        const t = this.tentacles[i];
        t.currentReach = this.spot.reach * (1 - easeIn);
        for (let s = 0; s < t.segments.length; s++) {
          t.segments[s].rotation.z = 0.36 * easeIn;
          t.segments[s].rotation.y *= 1 - Math.min(1, dt * 4);
        }
      }

      if (this.phaseTimer >= KRAKEN_SUBMERGE_DURATION) {
        this.reset();
        out.finished = true;
      }
    }

    return out;
  }
}
