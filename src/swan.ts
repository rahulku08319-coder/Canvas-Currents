import * as THREE from 'three';
import {
  WATERFALLS,
  getBankNormal,
  getRiverBaseFlow,
  getRiverSignedDistance,
} from './river';
import { applyOrigamiRimShader } from './textures';
import { TidePhaseConfig } from './types';
import { PaperTextures } from './world';

export type SwanBehaviorState = 'patrolling' | 'intercepting' | 'guiding';

export interface SwanBoatSample {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  mass: number;
  baseSpeed: number;
  isPlane: boolean;
  dying: string;
}

export interface SwanNudgeEvent {
  boatId: number;
  x: number;
  z: number;
  pushVx: number;
  pushVz: number;
  swanX: number;
  swanZ: number;
}

export interface SwanUpdateResult {
  nudges: SwanNudgeEvent[];
  rippleTick: boolean;
  sparkleTick: boolean;
}

/** Smooth patrol waypoints along the main navigable river channels */
const PATROL_WAYPOINTS: Array<{ x: number; z: number }> = [
  { x: 0.0, z: -11.0 },
  { x: -7.5, z: -2.0 },
  { x: -10.8, z: 6.8 },
  { x: -9.8, z: 13.0 },
  { x: -2.0, z: 4.8 },
  { x: 9.8, z: 12.8 },
  { x: 10.8, z: 6.2 },
  { x: 7.5, z: -2.0 },
];

function createOrigamiSwanBodyGeometry(): THREE.BufferGeometry {
  // Faceted diamond-boat origami swan body aligned along +Z (chest forward, pointed tail aft)
  const positions = new Float32Array([
    // Upper left hull facet
    0, 0.24, 0.88,
    -0.56, 0.34, -0.05,
    0, 0.44, -0.35,

    // Upper right hull facet
    0, 0.24, 0.88,
    0, 0.44, -0.35,
    0.56, 0.34, -0.05,

    // Lower left hull facet
    0, 0.24, 0.88,
    0, 0.04, 0.0,
    -0.56, 0.34, -0.05,

    // Lower right hull facet
    0, 0.24, 0.88,
    0.56, 0.34, -0.05,
    0, 0.04, 0.0,

    // Aft left hull to upturned tail tip
    -0.56, 0.34, -0.05,
    0, 0.04, 0.0,
    0, 0.84, -1.18,

    // Aft right hull to upturned tail tip
    0.56, 0.34, -0.05,
    0, 0.84, -1.18,
    0, 0.04, 0.0,

    // Upper left tail fold
    -0.56, 0.34, -0.05,
    0, 0.84, -1.18,
    0, 0.44, -0.35,

    // Upper right tail fold
    0.56, 0.34, -0.05,
    0, 0.44, -0.35,
    0, 0.84, -1.18,
  ]);
  const uvs = new Float32Array(positions.length / 3 * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    uvs[i * 2] = (positions[i * 3] + 0.6) / 1.2;
    uvs[i * 2 + 1] = (positions[i * 3 + 2] + 1.2) / 2.2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createOrigamiWingGeometry(side: -1 | 1): THREE.BufferGeometry {
  // Multi-pleated folded origami swan wing pivoted at (0, 0, 0)
  const s = side;
  const positions = new Float32Array([
    // Primary inner fold
    0, 0.0, 0.38,
    s * 0.96, 0.56, -0.18,
    0, 0.14, -0.58,

    // Outer swept feather tip
    s * 0.96, 0.56, -0.18,
    s * 1.18, 0.72, -0.92,
    0, 0.14, -0.58,

    // Underside inner fold (double-sided solidity)
    0, 0.0, 0.38,
    0, 0.14, -0.58,
    s * 0.96, 0.56, -0.18,

    // Underside outer feather tip
    s * 0.96, 0.56, -0.18,
    0, 0.14, -0.58,
    s * 1.18, 0.72, -0.92,
  ]);
  const uvs = new Float32Array([
    0, 1, 1, 0.5, 0, 0,
    1, 0.5, 1, 0, 0, 0,
    0, 1, 0, 0, 1, 0.5,
    1, 0.5, 0, 0, 1, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createOrigamiNeckSegment(bottomW: number, topW: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topW, bottomW, height, 4, 1);
  geo.rotateY(Math.PI / 4);
  geo.translate(0, height * 0.5, 0);
  const nonIndexed = geo.toNonIndexed();
  geo.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

export class OrigamiSwan {
  public readonly root = new THREE.Group();
  public state: SwanBehaviorState = 'patrolling';
  public x = 0;
  public z = -8.5;
  public heading = 0;
  public rescuesCount = 0;

  private vx = 0;
  private vz = 1.6;
  private leftWingPivot = new THREE.Group();
  private rightWingPivot = new THREE.Group();
  private neckBasePivot = new THREE.Group();
  private neckMidPivot = new THREE.Group();
  private headPivot = new THREE.Group();
  private haloRing: THREE.Mesh;

  private patrolIndex = 0;
  private targetBoatId: number | null = null;
  private boatCooldowns = new Map<number, number>();
  private rippleTimer = 0;
  private sparkleTimer = 0;
  private guideFlashTimer = 0;
  private wingPhase = 0;

  constructor(
    private readonly scene: THREE.Scene,
    paperTextures: PaperTextures,
  ) {
    // Crisp white/cream kozo paper with subtle warm-gold rim light & crease shading
    const kozoWhiteMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xfdf9f0,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(1.02, 1.02),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.46,
        metalness: 0.04,
        flatShading: true,
      }),
      {
        rimColor: 0xffe8a6,
        rimStrength: 0.66,
        rimPower: 2.05,
        paperWrap: 0.12,
        creaseStrength: 0.34,
        cacheKey: 'swan_kozo',
      },
    );

    // Subtle cream-gold inner fold trim
    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xf4c553,
      emissive: 0xd99220,
      emissiveIntensity: 0.42,
      roughness: 0.32,
      metalness: 0.48,
      flatShading: true,
    });

    // Crisp indigo-ink crease line accent material
    const creaseMat = new THREE.LineBasicMaterial({
      color: 0x263f66,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x16263f,
      roughness: 0.25,
      metalness: 0.2,
    });

    // 1. Folded Swan Body Hull
    const bodyGeo = createOrigamiSwanBodyGeometry();
    const bodyMesh = new THREE.Mesh(bodyGeo, kozoWhiteMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo, 14), creaseMat));
    this.root.add(bodyMesh);

    // Subtle golden dorsal fold ribbon
    const dorsalGeo = new THREE.OctahedronGeometry(0.18, 0);
    dorsalGeo.scale(0.65, 0.45, 2.2);
    const dorsalTrim = new THREE.Mesh(dorsalGeo, goldTrimMat);
    dorsalTrim.position.set(0, 0.42, -0.18);
    this.root.add(dorsalTrim);

    // 2. Articulated Left & Right Origami Wings
    const leftWingGeo = createOrigamiWingGeometry(-1);
    const leftWingMesh = new THREE.Mesh(leftWingGeo, kozoWhiteMat);
    leftWingMesh.castShadow = true;
    leftWingMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(leftWingGeo, 14), creaseMat));
    this.leftWingPivot.position.set(-0.24, 0.34, 0.08);
    this.leftWingPivot.add(leftWingMesh);

    // Subtle gilded secondary wing crest on left wing
    const leftInnerWing = new THREE.Mesh(leftWingGeo, goldTrimMat);
    leftInnerWing.scale.set(0.62, 0.62, 0.62);
    leftInnerWing.position.set(-0.04, 0.09, -0.04);
    this.leftWingPivot.add(leftInnerWing);
    this.root.add(this.leftWingPivot);

    const rightWingGeo = createOrigamiWingGeometry(1);
    const rightWingMesh = new THREE.Mesh(rightWingGeo, kozoWhiteMat);
    rightWingMesh.castShadow = true;
    rightWingMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(rightWingGeo, 14), creaseMat));
    this.rightWingPivot.position.set(0.24, 0.34, 0.08);
    this.rightWingPivot.add(rightWingMesh);

    const rightInnerWing = new THREE.Mesh(rightWingGeo, goldTrimMat);
    rightInnerWing.scale.set(0.62, 0.62, 0.62);
    rightInnerWing.position.set(0.04, 0.09, -0.04);
    this.rightWingPivot.add(rightInnerWing);
    this.root.add(this.rightWingPivot);

    // 3. Graceful S-Curved Articulated Origami Neck + Head + Gilded Beak
    const neckLowerGeo = createOrigamiNeckSegment(0.22, 0.14, 0.66);
    const neckLowerMesh = new THREE.Mesh(neckLowerGeo, kozoWhiteMat);
    neckLowerMesh.castShadow = true;
    neckLowerMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(neckLowerGeo, 18), creaseMat));
    this.neckBasePivot.position.set(0, 0.32, 0.66);
    this.neckBasePivot.rotation.x = 0.18;
    this.neckBasePivot.add(neckLowerMesh);
    this.root.add(this.neckBasePivot);

    const neckUpperGeo = createOrigamiNeckSegment(0.14, 0.1, 0.56);
    const neckUpperMesh = new THREE.Mesh(neckUpperGeo, kozoWhiteMat);
    neckUpperMesh.castShadow = true;
    neckUpperMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(neckUpperGeo, 18), creaseMat));
    this.neckMidPivot.position.set(0, 0.62, 0.0);
    this.neckMidPivot.rotation.x = -0.32;
    this.neckMidPivot.add(neckUpperMesh);
    this.neckBasePivot.add(this.neckMidPivot);

    // Head + Crown + Beak
    this.headPivot.position.set(0, 0.52, 0.02);
    this.headPivot.rotation.x = 0.24;
    const headGeo = new THREE.OctahedronGeometry(0.19, 0);
    headGeo.scale(0.85, 0.82, 1.35);
    const headMesh = new THREE.Mesh(headGeo, kozoWhiteMat);
    headMesh.castShadow = true;
    headMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(headGeo, 16), creaseMat));
    this.headPivot.add(headMesh);

    // Gilded origami beak pointing forward (+Z)
    const beakGeo = new THREE.ConeGeometry(0.085, 0.34, 4);
    beakGeo.rotateX(Math.PI / 2);
    const beakMesh = new THREE.Mesh(beakGeo, goldTrimMat);
    beakMesh.position.set(0, -0.02, 0.3);
    this.headPivot.add(beakMesh);

    // Crisp tiny indigo-ink eyes
    const eyeGeo = new THREE.OctahedronGeometry(0.036, 0);
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.12, 0.03, 0.1);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.12, 0.03, 0.1);
    this.headPivot.add(leftEye, rightEye);

    this.neckMidPivot.add(this.headPivot);

    // 4. Soft Golden-Ivory Water Aura Ring beneath the Swan
    const haloGeo = new THREE.RingGeometry(0.85, 1.18, 28);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffe8a3,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.haloRing = new THREE.Mesh(haloGeo, haloMat);
    this.haloRing.position.y = 0.07;
    this.haloRing.renderOrder = 3;
    this.root.add(this.haloRing);

    this.root.scale.setScalar(1.16);
    this.root.position.set(this.x, 0.12, this.z);
    this.scene.add(this.root);
  }

  public reset(): void {
    this.x = 0.0;
    this.z = -8.5;
    this.vx = 0;
    this.vz = 1.6;
    this.heading = 0;
    this.patrolIndex = 0;
    this.state = 'patrolling';
    this.targetBoatId = null;
    this.rescuesCount = 0;
    this.boatCooldowns.clear();
    this.guideFlashTimer = 0;
    this.root.position.set(this.x, 0.12, this.z);
  }

  public update(
    dt: number,
    elapsed: number,
    boats: SwanBoatSample[],
    tide: TidePhaseConfig,
    flowMul: number,
    isShowcase: boolean,
  ): SwanUpdateResult {
    const nudges: SwanNudgeEvent[] = [];
    let rippleTick = false;
    let sparkleTick = false;

    // Tick per-boat rescue cooldowns
    for (const [id, rem] of this.boatCooldowns.entries()) {
      if (rem - dt <= 0) {
        this.boatCooldowns.delete(id);
      } else {
        this.boatCooldowns.set(id, rem - dt);
      }
    }
    if (this.guideFlashTimer > 0) {
      this.guideFlashTimer = Math.max(0, this.guideFlashTimer - dt);
    }

    // 1. Scan for any boat drifting close to the riverbanks or waterfall edges
    let bestBoat: SwanBoatSample | null = null;
    let bestUrgency = -Infinity;

    if (!isShowcase) {
      for (const b of boats) {
        if (b.dying !== 'none' || b.isPlane) continue;
        if (b.z < -18.5 || b.z > 16.5) continue; // Don't interfere at spawn or right inside harbors
        if (this.boatCooldowns.has(b.id)) continue;

        const sdf = getRiverSignedDistance(b.x, b.z);
        const bankMargin = -(b.radius + 1.55);
        const nearBank = sdf > bankMargin;

        let nearWaterfall = false;
        let wfUrgency = 0;
        for (const wf of WATERFALLS) {
          const dWf = Math.hypot(b.x - wf.x, b.z - wf.z);
          if (dWf < 6.8) {
            nearWaterfall = true;
            wfUrgency = Math.max(wfUrgency, (6.8 - dWf) * 2.4);
          }
        }

        if (!nearBank && !nearWaterfall) continue;

        const bankUrgency = nearBank ? (sdf - bankMargin) * 3.2 : 0;
        const distToSwan = Math.hypot(b.x - this.x, b.z - this.z);
        const urgency = bankUrgency + wfUrgency - distToSwan * 0.14;
        if (urgency > bestUrgency) {
          bestUrgency = urgency;
          bestBoat = b;
        }
      }
    }

    // 2. Steer toward endangered boat or patrol smoothly along the river channels
    let goalX: number;
    let goalZ: number;
    let desiredSpeed: number;

    if (bestBoat) {
      this.targetBoatId = bestBoat.id;
      const dist = Math.hypot(bestBoat.x - this.x, bestBoat.z - this.z);
      this.state = dist < bestBoat.radius + 2.5 ? 'guiding' : 'intercepting';
      // Aim slightly to the riverbank side of the boat to gently herd it inward
      const bn = getBankNormal(bestBoat.x, bestBoat.z);
      goalX = bestBoat.x + bn.x * 0.55;
      goalZ = bestBoat.z + bn.z * 0.55;
      desiredSpeed = 11.8;

      // When close enough, gently nudge & guide the boat back into the main navigable river current!
      if (dist < bestBoat.radius + 1.85) {
        const inwardX = -bn.x;
        const inwardZ = -bn.z;
        const flow = getRiverBaseFlow(bestBoat.x, bestBoat.z, tide, flowMul);
        const fLen = Math.hypot(flow.x, flow.z) || 1;
        const fx = flow.x / fLen;
        const fz = flow.z / fLen;

        // Blend strong inward bank-escape vector with main river current direction
        let guideX = inwardX * 0.78 + fx * 0.36;
        let guideZ = inwardZ * 0.78 + fz * 0.36;

        // If near a waterfall spillway, bias strongly away from the cliff drop
        for (const wf of WATERFALLS) {
          const dWf = Math.hypot(bestBoat.x - wf.x, bestBoat.z - wf.z);
          if (dWf < 6.8) {
            guideX -= wf.dirX * 1.15;
            guideZ -= wf.dirZ * 1.15;
          }
        }

        const gLen = Math.hypot(guideX, guideZ) || 1;
        const pushSpeed = Math.max(4.4, bestBoat.baseSpeed * 1.12);
        nudges.push({
          boatId: bestBoat.id,
          x: bestBoat.x,
          z: bestBoat.z,
          pushVx: (guideX / gLen) * pushSpeed,
          pushVz: (guideZ / gLen) * pushSpeed,
          swanX: this.x,
          swanZ: this.z,
        });
        this.boatCooldowns.set(bestBoat.id, 1.85);
        this.rescuesCount += 1;
        this.guideFlashTimer = 0.85;
      }
    } else {
      this.targetBoatId = null;
      this.state = 'patrolling';
      const wp = PATROL_WAYPOINTS[this.patrolIndex];
      const distWp = Math.hypot(wp.x - this.x, wp.z - this.z);
      if (distWp < 2.2) {
        this.patrolIndex = (this.patrolIndex + 1) % PATROL_WAYPOINTS.length;
      }
      const nextWp = PATROL_WAYPOINTS[this.patrolIndex];
      goalX = nextWp.x;
      goalZ = nextWp.z;
      desiredSpeed = 4.6;
    }

    const dx = goalX - this.x;
    const dz = goalZ - this.z;
    const dGoal = Math.hypot(dx, dz) || 1;
    const targetVx = (dx / dGoal) * desiredSpeed;
    const targetVz = (dz / dGoal) * desiredSpeed;

    const steerRate = bestBoat ? 6.8 : 3.2;
    this.vx += (targetVx - this.vx) * Math.min(1, dt * steerRate);
    this.vz += (targetVz - this.vz) * Math.min(1, dt * steerRate);

    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Keep the swan gracefully inside the river water
    const swanSdf = getRiverSignedDistance(this.x, this.z);
    if (swanSdf > -0.75) {
      const bn = getBankNormal(this.x, this.z);
      const pen = swanSdf + 0.75;
      this.x -= bn.x * pen;
      this.z -= bn.z * pen;
    }

    // Smooth heading alignment
    const spd = Math.hypot(this.vx, this.vz);
    if (spd > 0.15) {
      const targetHeading = Math.atan2(this.vx, this.vz);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 7.5);
    }

    // Gentle wing flapping & graceful S-neck bobbing animation
    const wingSpeed = this.state === 'patrolling' ? 3.2 : 6.4;
    this.wingPhase += dt * wingSpeed;
    const wingFlap = Math.sin(this.wingPhase) * (this.state === 'patrolling' ? 0.16 : 0.34);
    this.leftWingPivot.rotation.z = 0.08 + wingFlap;
    this.rightWingPivot.rotation.z = -0.08 - wingFlap;

    const neckBob = Math.sin(elapsed * 2.8) * 0.085;
    this.neckBasePivot.rotation.x = 0.16 + neckBob;
    this.neckMidPivot.rotation.x = -0.32 - neckBob * 0.75;
    this.headPivot.rotation.x = 0.24 + Math.sin(elapsed * 2.8 + 0.7) * 0.06;

    const bobY = 0.13 + Math.sin(elapsed * 3.1) * 0.055 + (this.guideFlashTimer > 0 ? 0.12 * this.guideFlashTimer : 0);
    this.root.position.set(this.x, bobY, this.z);
    this.root.rotation.y = this.heading;
    this.root.rotation.z = THREE.MathUtils.clamp(-this.vx * 0.018, -0.14, 0.14);

    // Pulse water halo ring (brightens warmly when guiding a boat)
    const haloMat = this.haloRing.material as THREE.MeshBasicMaterial;
    const boost = this.guideFlashTimer > 0 ? 0.42 : this.state !== 'patrolling' ? 0.18 : 0;
    haloMat.opacity = 0.28 + Math.sin(elapsed * 4.2) * 0.07 + boost;
    const hs = 1.0 + Math.sin(elapsed * 3.6) * 0.08 + (this.guideFlashTimer > 0 ? 0.24 : 0);
    this.haloRing.scale.setScalar(hs);
    this.haloRing.position.y = -bobY + 0.09;

    // Periodic soft wake ripple & subtle sparkle
    this.rippleTimer -= dt;
    if (this.rippleTimer <= 0 && spd > 0.6) {
      this.rippleTimer = this.state === 'patrolling' ? 0.55 : 0.28;
      rippleTick = true;
    }
    this.sparkleTimer -= dt;
    if (this.sparkleTimer <= 0 && (this.state !== 'patrolling' || this.guideFlashTimer > 0)) {
      this.sparkleTimer = 0.14;
      sparkleTick = true;
    }

    return { nudges, rippleTick, sparkleTick };
  }
}
