import * as THREE from 'three';
import { applyOrigamiRimShader } from './textures';
import { PaperTextures } from './world';

export type DragonPhase = 'dormant' | 'entering' | 'weaving' | 'departing';

export interface DragonBodyNode {
  x: number;
  y: number;
  z: number;
  radius: number;
  isHead: boolean;
}

export interface DragonStepEvents {
  enteredWeaving: boolean;
  finished: boolean;
  shimmerTick: boolean;
  headX: number;
  headY: number;
  headZ: number;
}

const ENTER_DURATION = 1.9;
const WEAVE_DURATION = 14.5;
const DEPART_DURATION = 1.9;
const BODY_SEGMENT_COUNT = 10;

// Upper river bend figure-8 (Lissajous) flight bounds above both harbors
const CENTER_X = 0.0;
const CENTER_Z = -5.2;
const AMP_X = 10.2;
const AMP_Z = 5.0;
const CRUISE_Y = 1.05;
const SEGMENT_PHASE_LAG = 0.145;

function createFoldedDiamondSegmentGeometry(
  length: number,
  width: number,
  height: number,
  taper: number,
): THREE.BufferGeometry {
  // 6-sided faceted origami dragon segment aligned along -Z (trailing behind) to +Z (forward)
  const halfL = length * 0.5;
  const frontW = width * 0.5;
  const frontH = height * 0.5;
  const backW = frontW * taper;
  const backH = frontH * taper;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const ringProfile = [
    [0, 1.0],
    [0.95, 0.35],
    [0.82, -0.55],
    [0, -0.92],
    [-0.82, -0.55],
    [-0.95, 0.35],
  ];
  const sides = ringProfile.length;

  // Front ring (+halfL) and back ring (-halfL)
  for (let r = 0; r < 2; r++) {
    const z = r === 0 ? halfL : -halfL;
    const rw = r === 0 ? frontW : backW;
    const rh = r === 0 ? frontH : backH;
    for (let i = 0; i < sides; i++) {
      const [px, py] = ringProfile[i];
      positions.push(px * rw, py * rh, z);
      uvs.push(i / sides, r);
    }
  }

  // Front & back cap apexes for crisp origami diamond silhouette
  const frontApex = sides * 2;
  const backApex = sides * 2 + 1;
  positions.push(0, frontH * 0.08, halfL + length * 0.24);
  uvs.push(0.5, 1.0);
  positions.push(0, -backH * 0.04, -halfL - length * 0.22);
  uvs.push(0.5, 0.0);

  for (let i = 0; i < sides; i++) {
    const ni = (i + 1) % sides;
    const a = i;
    const b = ni;
    const c = sides + ni;
    const d = sides + i;
    indices.push(a, c, b, a, d, c);
    indices.push(frontApex, a, b);
    indices.push(backApex, sides + ni, sides + i);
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

function createOrigamiFinGeometry(length: number, height: number): THREE.BufferGeometry {
  // Crisp folded triangular paper dorsal/side fin
  const positions = new Float32Array([
    0, 0, length * 0.45,
    0, height, -length * 0.15,
    0.09, 0.08, -length * 0.55,

    0, 0, length * 0.45,
    -0.09, 0.08, -length * 0.55,
    0, height, -length * 0.15,

    0.09, 0.08, -length * 0.55,
    0, height, -length * 0.15,
    -0.09, 0.08, -length * 0.55,
  ]);
  const uvs = new Float32Array([
    0, 0, 0.5, 1, 1, 0,
    0, 0, 1, 0, 0.5, 1,
    0, 0, 0.5, 1, 1, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export class OrigamiDragon {
  public readonly root = new THREE.Group();
  public phase: DragonPhase = 'dormant';

  private headGroup = new THREE.Group();
  private whiskers: Array<{ root: THREE.Group; segments: THREE.Group[]; side: number }> = [];
  private bodySegments: Array<{
    group: THREE.Group;
    sideFins: THREE.Mesh[];
    dorsalFin: THREE.Mesh;
    radius: number;
  }> = [];
  private tailPlume = new THREE.Group();
  private goldAccentMat: THREE.MeshStandardMaterial;
  private eyeMat: THREE.MeshStandardMaterial;
  private auraDisc: THREE.Mesh;
  private auraRing: THREE.Mesh;

  private phaseTimer = 0;
  private curveParam = 0;
  private directionSign = 1;
  private shimmerTimer = 0;
  private celebrateFlash = 0;
  private cachedNodes: DragonBodyNode[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    paperTextures: PaperTextures,
  ) {
    this.root.visible = false;

    // Creased kozo paper body material (warm archival cream-ivory with golden-ink rim)
    const kozoPaperMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xf7efe0,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(1.06, 1.06),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.52,
        metalness: 0.06,
        flatShading: true,
      }),
      {
        rimColor: 0xffda78,
        rimStrength: 0.62,
        rimPower: 2.15,
        paperWrap: 0.10,
        creaseStrength: 0.36,
        cacheKey: 'dragon_kozo',
      },
    );

    // Indigo-ink origami fold trim material
    const inkTrimMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0x1d3b66,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.46,
        metalness: 0.16,
        flatShading: true,
      }),
      {
        rimColor: 0x7ce0ff,
        rimStrength: 0.52,
        rimPower: 2.3,
        paperWrap: 0.08,
        creaseStrength: 0.36,
        cacheKey: 'dragon_ink',
      },
    );

    // Glowing ink-gold accents (horns, fins, whiskers, dorsal spines)
    this.goldAccentMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xffcf54,
        emissive: 0xe6981c,
        emissiveIntensity: 0.95,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.26,
        metalness: 0.68,
        flatShading: true,
      }),
      {
        rimColor: 0xfff5be,
        rimStrength: 0.58,
        rimPower: 2.2,
        paperWrap: 0.10,
        creaseStrength: 0.30,
        cacheKey: 'dragon_gold',
      },
    );

    this.eyeMat = new THREE.MeshStandardMaterial({
      color: 0xfff5c0,
      emissive: 0xffc83d,
      emissiveIntensity: 2.4,
      roughness: 0.18,
      metalness: 0.2,
    });

    const creaseMat = new THREE.LineBasicMaterial({
      color: 0x1a2c47,
      transparent: true,
      opacity: 0.50,
      depthWrite: false,
    });

    // 1. Sculpted Origami Dragon Head
    this.buildHead(kozoPaperMat, inkTrimMat, creaseMat);
    this.headGroup.scale.setScalar(1.18);
    this.root.add(this.headGroup);

    // 2. 10 Articulated Multi-Segment Origami Body + Flowing Fins + Tail Plume
    const dorsalGeo = createOrigamiFinGeometry(1.05, 0.88);
    const sideFinGeo = createOrigamiFinGeometry(1.3, 1.02);
    const dorsalEdges = new THREE.EdgesGeometry(dorsalGeo, 12);

    for (let i = 0; i < BODY_SEGMENT_COUNT; i++) {
      const t = i / (BODY_SEGMENT_COUNT - 1);
      const segLen = THREE.MathUtils.lerp(1.32, 0.78, t);
      const segW = THREE.MathUtils.lerp(1.22, 0.4, t);
      const segH = THREE.MathUtils.lerp(1.06, 0.38, t);
      const segGroup = new THREE.Group();

      const segGeo = createFoldedDiamondSegmentGeometry(segLen, segW, segH, 0.84);
      const segMesh = new THREE.Mesh(segGeo, i % 3 === 1 ? inkTrimMat : kozoPaperMat);
      segMesh.castShadow = true;
      segMesh.receiveShadow = true;
      const segLines = new THREE.LineSegments(new THREE.EdgesGeometry(segGeo, 14), creaseMat);
      segLines.scale.setScalar(1.008);
      segMesh.add(segLines);
      segGroup.add(segMesh);

      // Glowing ink-gold dorsal spine fin on every segment
      const dorsalFin = new THREE.Mesh(dorsalGeo, i % 2 === 0 ? this.goldAccentMat : inkTrimMat);
      const finScale = THREE.MathUtils.lerp(1.05, 0.45, t);
      dorsalFin.scale.setScalar(finScale);
      dorsalFin.position.set(0, segH * 0.46, 0);
      dorsalFin.rotation.x = -0.18;
      dorsalFin.castShadow = true;
      const dLines = new THREE.LineSegments(dorsalEdges, creaseMat);
      dLines.scale.setScalar(1.01);
      dorsalFin.add(dLines);
      segGroup.add(dorsalFin);

      // Flowing side paper wing-fins on shoulders (i=1, 2) and mid-body (i=5)
      const sideFins: THREE.Mesh[] = [];
      if (i === 1 || i === 2 || i === 5) {
        const wingScale = i === 1 ? 1.25 : i === 2 ? 0.96 : 0.78;
        for (const side of [-1, 1]) {
          const wing = new THREE.Mesh(sideFinGeo, i === 2 ? this.goldAccentMat : kozoPaperMat);
          wing.scale.set(wingScale, wingScale * 1.15, wingScale);
          wing.position.set(side * segW * 0.46, segH * 0.08, 0);
          wing.rotation.z = -side * 1.22;
          wing.rotation.y = side * 0.28;
          wing.castShadow = true;
          segGroup.add(wing);
          sideFins.push(wing);
        }
      }

      // Fanned origami tail plume on the final segment
      if (i === BODY_SEGMENT_COUNT - 1) {
        for (let f = -1; f <= 1; f++) {
          const feather = new THREE.Mesh(sideFinGeo, f === 0 ? this.goldAccentMat : inkTrimMat);
          feather.scale.set(0.75, 1.35, 1.2);
          feather.position.set(f * 0.14, 0, -segLen * 0.45);
          feather.rotation.x = -Math.PI * 0.48;
          feather.rotation.z = f * 0.48;
          feather.castShadow = true;
          this.tailPlume.add(feather);
        }
        segGroup.add(this.tailPlume);
      }

      this.root.add(segGroup);
      this.bodySegments.push({
        group: segGroup,
        sideFins,
        dorsalFin,
        radius: Math.max(0.45, segW * 0.72),
      });
    }

    // 3. Soft Water-Surface Shadow & Shimmering Gold Blessing Ring beneath Head
    const auraDiscGeo = new THREE.CircleGeometry(1.75, 28);
    auraDiscGeo.rotateX(-Math.PI / 2);
    this.auraDisc = new THREE.Mesh(
      auraDiscGeo,
      new THREE.MeshBasicMaterial({
        color: 0x10223b,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    this.auraDisc.position.y = 0.065;
    this.auraDisc.renderOrder = 2;
    this.root.add(this.auraDisc);

    const auraRingGeo = new THREE.RingGeometry(1.85, 2.25, 36);
    auraRingGeo.rotateX(-Math.PI / 2);
    this.auraRing = new THREE.Mesh(
      auraRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffd35c,
        transparent: true,
        opacity: 0.44,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.auraRing.position.y = 0.085;
    this.auraRing.renderOrder = 3;
    this.root.add(this.auraRing);

    this.scene.add(this.root);
  }

  private buildHead(
    kozoMat: THREE.Material,
    inkMat: THREE.Material,
    creaseMat: THREE.LineBasicMaterial,
  ): void {
    // Cranium & elongated folded origami snout along +Z
    const craniumGeo = createFoldedDiamondSegmentGeometry(1.55, 1.24, 1.05, 0.72);
    const cranium = new THREE.Mesh(craniumGeo, kozoMat);
    cranium.castShadow = true;
    cranium.receiveShadow = true;
    const cLines = new THREE.LineSegments(new THREE.EdgesGeometry(craniumGeo, 14), creaseMat);
    cLines.scale.setScalar(1.008);
    cranium.add(cLines);
    this.headGroup.add(cranium);

    const snoutGeo = createFoldedDiamondSegmentGeometry(1.15, 0.76, 0.62, 0.42);
    const snout = new THREE.Mesh(snoutGeo, kozoMat);
    snout.position.set(0, -0.06, 1.02);
    snout.rotation.x = 0.08;
    snout.castShadow = true;
    const sLines = new THREE.LineSegments(new THREE.EdgesGeometry(snoutGeo, 14), creaseMat);
    sLines.scale.setScalar(1.008);
    snout.add(sLines);
    this.headGroup.add(snout);

    // Swept-back ink-gold origami horns & mane crest
    const hornGeo = new THREE.ConeGeometry(0.14, 1.35, 4);
    hornGeo.rotateX(-Math.PI * 0.62);
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(hornGeo, this.goldAccentMat);
      horn.position.set(side * 0.36, 0.56, -0.35);
      horn.rotation.y = side * 0.28;
      horn.castShadow = true;
      this.headGroup.add(horn);

      // Glowing golden eyes
      const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), this.eyeMat);
      eye.position.set(side * 0.48, 0.16, 0.52);
      eye.scale.set(0.75, 0.85, 1.35);
      this.headGroup.add(eye);

      // Indigo cheek-fin plates
      const cheek = new THREE.Mesh(createOrigamiFinGeometry(0.95, 0.55), inkMat);
      cheek.position.set(side * 0.58, -0.06, -0.15);
      cheek.rotation.z = -side * 1.1;
      cheek.rotation.y = side * 0.32;
      this.headGroup.add(cheek);

      // Flowing 3-segment articulated paper whiskers on both sides of the snout
      const whiskerRoot = new THREE.Group();
      whiskerRoot.position.set(side * 0.32, -0.04, 1.35);
      const wSegments: THREE.Group[] = [];
      let parent: THREE.Object3D = whiskerRoot;
      const wLen = [0.68, 0.62, 0.56];
      for (let w = 0; w < 3; w++) {
        const wGroup = new THREE.Group();
        if (w > 0) {
          wGroup.position.set(side * wLen[w - 1] * 0.82, 0, -wLen[w - 1] * 0.35);
        }
        const stripGeo = new THREE.BoxGeometry(wLen[w], 0.045, 0.085 - w * 0.018);
        const strip = new THREE.Mesh(stripGeo, this.goldAccentMat);
        strip.position.set(side * wLen[w] * 0.42, 0, -wLen[w] * 0.15);
        strip.rotation.y = side * 0.42;
        wGroup.add(strip);
        parent.add(wGroup);
        wSegments.push(wGroup);
        parent = wGroup;
      }
      this.headGroup.add(whiskerRoot);
      this.whiskers.push({ root: whiskerRoot, segments: wSegments, side });
    }
  }

  public isActive(): boolean {
    return this.phase !== 'dormant';
  }

  public trigger(reverseDirection = false): boolean {
    if (this.phase !== 'dormant') return false;
    this.phase = 'entering';
    this.phaseTimer = 0;
    this.directionSign = reverseDirection ? -1 : 1;
    this.curveParam = reverseDirection ? Math.PI : 0;
    this.shimmerTimer = 0;
    this.celebrateFlash = 0;
    this.root.visible = true;
    this.syncPose(0);
    return true;
  }

  public triggerCelebrationFlash(): void {
    this.celebrateFlash = 1.0;
  }

  public reset(): void {
    this.phase = 'dormant';
    this.phaseTimer = 0;
    this.celebrateFlash = 0;
    this.cachedNodes = [];
    this.root.visible = false;
  }

  public getBodyNodes(): DragonBodyNode[] {
    if (this.phase !== 'weaving' && this.phase !== 'entering') return [];
    return this.cachedNodes;
  }

  public getHeadPosition(): { x: number; y: number; z: number } {
    return {
      x: this.headGroup.position.x,
      y: this.headGroup.position.y,
      z: this.headGroup.position.z,
    };
  }

  private samplePathPoint(u: number, altitudeOffset: number): { x: number; y: number; z: number } {
    // Graceful figure-8 (Lissajous) path weaving across the upper river bends above both harbors
    const x = CENTER_X + Math.sin(u) * AMP_X * this.directionSign;
    const z = CENTER_Z + Math.sin(u * 2.0) * AMP_Z * 0.72 + Math.cos(u) * 1.45;
    const y = CRUISE_Y + altitudeOffset + Math.sin(u * 3.0) * 0.24;
    return { x, y, z };
  }

  private syncPose(elapsed: number): void {
    let altOffset = 0;
    let ringOpacity = 0.44;
    if (this.phase === 'entering') {
      const p = Math.min(1, this.phaseTimer / ENTER_DURATION);
      const ease = 1 - Math.pow(1 - p, 2.6);
      altOffset = (1 - ease) * 10.5;
      ringOpacity = 0.44 * ease;
    } else if (this.phase === 'departing') {
      const p = Math.min(1, this.phaseTimer / DEPART_DURATION);
      const easeIn = p * p;
      altOffset = easeIn * 11.5;
      ringOpacity = 0.44 * (1 - easeIn);
    }

    const headPos = this.samplePathPoint(this.curveParam, altOffset);
    const headAhead = this.samplePathPoint(this.curveParam + 0.06, altOffset);
    this.headGroup.position.set(headPos.x, headPos.y, headPos.z);
    this.headGroup.lookAt(headAhead.x, headAhead.y, headAhead.z);

    // Subtle sinusoidal roll as the dragon banks around the upper river bends
    const bank = Math.cos(this.curveParam * 2.0) * 0.28 * this.directionSign;
    this.headGroup.rotateZ(bank);

    // Flowing whiskers animation
    for (const w of this.whiskers) {
      for (let k = 0; k < w.segments.length; k++) {
        const seg = w.segments[k];
        seg.rotation.y = Math.sin(elapsed * 6.2 - k * 0.9 + w.side) * (0.24 + k * 0.12);
        seg.rotation.z = Math.cos(elapsed * 4.8 - k * 0.7) * 0.14;
      }
    }

    // Update water-surface shadow & golden shimmer halo beneath head
    this.auraDisc.position.set(headPos.x, 0.065, headPos.z);
    this.auraRing.position.set(headPos.x, 0.085, headPos.z);
    this.auraRing.rotation.y = elapsed * 1.4;
    const auraScale = 1.0 + Math.sin(elapsed * 4.2) * 0.08 + this.celebrateFlash * 0.35;
    this.auraRing.scale.setScalar(auraScale);
    (this.auraDisc.material as THREE.MeshBasicMaterial).opacity = ringOpacity * 0.62;
    (this.auraRing.material as THREE.MeshBasicMaterial).opacity = Math.min(0.92, ringOpacity + this.celebrateFlash * 0.48);

    // Populate collision nodes starting with head
    const nodes: DragonBodyNode[] = [
      {
        x: headPos.x,
        y: headPos.y,
        z: headPos.z,
        radius: 1.22,
        isHead: true,
      },
    ];

    // Articulated body segments follow exact curve with phase lag
    for (let i = 0; i < this.bodySegments.length; i++) {
      const seg = this.bodySegments[i];
      const u = this.curveParam - (i + 1) * SEGMENT_PHASE_LAG;
      const pos = this.samplePathPoint(u, altOffset);
      const ahead = this.samplePathPoint(u + 0.05, altOffset);
      seg.group.position.set(pos.x, pos.y, pos.z);
      seg.group.lookAt(ahead.x, ahead.y, ahead.z);
      seg.group.rotateZ(Math.cos(u * 2.0) * 0.25 * this.directionSign);

      // Gentle undulating flap on side paper wing-fins
      for (let f = 0; f < seg.sideFins.length; f++) {
        const side = f === 0 ? -1 : 1;
        seg.sideFins[f].rotation.z = -side * (1.18 + Math.sin(elapsed * 5.2 - i * 0.55) * 0.24);
      }

      nodes.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: seg.radius,
        isHead: false,
      });
    }

    this.tailPlume.rotation.y = Math.sin(elapsed * 6.5) * 0.26;
    this.cachedNodes = nodes;

    // Gold shimmer pulse (flares brightly when rewarding a boat!)
    const goldEmissive = 0.88 + Math.sin(elapsed * 4.5) * 0.25 + this.celebrateFlash * 2.2;
    this.goldAccentMat.emissiveIntensity = goldEmissive;
    this.eyeMat.emissiveIntensity = 2.2 + Math.sin(elapsed * 6.0) * 0.45 + this.celebrateFlash * 1.4;
  }

  public update(dt: number, elapsed: number): DragonStepEvents {
    const out: DragonStepEvents = {
      enteredWeaving: false,
      finished: false,
      shimmerTick: false,
      headX: 0,
      headY: 0,
      headZ: 0,
    };
    if (this.phase === 'dormant') return out;

    this.phaseTimer += dt;
    this.curveParam += dt * 0.62;
    if (this.celebrateFlash > 0) {
      this.celebrateFlash = Math.max(0, this.celebrateFlash - dt * 1.6);
    }

    if (this.phase === 'entering' && this.phaseTimer >= ENTER_DURATION) {
      this.phase = 'weaving';
      this.phaseTimer = 0;
      out.enteredWeaving = true;
    } else if (this.phase === 'weaving' && this.phaseTimer >= WEAVE_DURATION) {
      this.phase = 'departing';
      this.phaseTimer = 0;
    } else if (this.phase === 'departing' && this.phaseTimer >= DEPART_DURATION) {
      this.reset();
      out.finished = true;
      return out;
    }

    this.syncPose(elapsed);

    this.shimmerTimer -= dt;
    if (this.shimmerTimer <= 0) {
      this.shimmerTimer = 0.085;
      out.shimmerTick = true;
    }

    out.headX = this.headGroup.position.x;
    out.headY = this.headGroup.position.y;
    out.headZ = this.headGroup.position.z;
    return out;
  }
}
