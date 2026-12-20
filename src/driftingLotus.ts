import * as THREE from 'three';
import { WATERFALLS, getBankNormal, getRiverBaseFlow, getRiverSignedDistance } from './river';
import { applyOrigamiRimShader } from './textures';
import { TidePhaseConfig } from './types';
import { PaperTextures } from './world';

export type DriftingLotusState = 'drifting' | 'arming' | 'exploded';

export interface DriftingLotusWallSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface DriftingLotusMine {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  triggerRadius: number;
  blastRadius: number;
  blastForce: number;
  state: DriftingLotusState;
  armTimer: number;
  waveAge: number;
  bobPhase: number;
  wakeTimer: number;
  wallDeflectCooldown: number;
  group: THREE.Group;
  modelRoot: THREE.Group;
  coreMaterials: THREE.MeshStandardMaterial[];
  ownedMaterials: THREE.Material[];
  armRing: THREE.Mesh;
  waveRing: THREE.Mesh;
}

export interface DriftingLotusDetonation {
  x: number;
  z: number;
  blastRadius: number;
  blastForce: number;
}

export interface DriftingLotusWallDeflection {
  x: number;
  z: number;
  wallX: number;
  wallZ: number;
}

export interface DriftingLotusUpdateResult {
  detonations: DriftingLotusDetonation[];
  wakeRipples: Array<{ x: number; z: number }>;
  wallDeflections: DriftingLotusWallDeflection[];
}

const ARM_DURATION = 0.68;
const WAVE_DURATION = 0.82;

export class DriftingLotusManager {
  public readonly mines: DriftingLotusMine[] = [];
  private nextId = 1;

  private armRingGeo: THREE.RingGeometry;
  private waveGeo: THREE.TorusGeometry;
  private creaseMat: THREE.LineBasicMaterial;
  private coreColorCrimson = new THREE.Color(0xd9261c);
  private coreColorAmber = new THREE.Color(0xff9e1c);
  private ringColorDrift = new THREE.Color(0xff6229);
  private ringColorWarn = new THREE.Color(0xffd23f);
  private tmpColor = new THREE.Color();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly lotusTemplate: THREE.Group,
    private readonly paperTextures: PaperTextures,
  ) {
    this.armRingGeo = new THREE.RingGeometry(1.05, 1.48, 32);
    this.armRingGeo.rotateX(-Math.PI / 2);

    this.waveGeo = new THREE.TorusGeometry(1.0, 0.14, 12, 36);
    this.waveGeo.rotateX(Math.PI / 2);

    this.creaseMat = new THREE.LineBasicMaterial({
      color: 0x3b1218,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
  }

  public spawn(x?: number, z?: number, blastForce = 9.2): DriftingLotusMine {
    const sx = x ?? (Math.random() - 0.5) * 4.4;
    const sz = z ?? -21.2;

    const group = new THREE.Group();
    group.position.set(sx, 0.09, sz);

    const modelRoot = this.lotusTemplate.clone(true);
    modelRoot.scale.multiplyScalar(0.92);
    const coreMaterials: THREE.MeshStandardMaterial[] = [];
    const ownedMaterials: THREE.Material[] = [];

    const petalMeshes: THREE.Mesh[] = [];
    modelRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || obj.userData.isCreaseLine) return;
      const m = obj as THREE.Mesh;
      const src = m.material as THREE.MeshStandardMaterial;
      const mat = src ? src.clone() : new THREE.MeshStandardMaterial({ color: 0xe66558 });
      mat.map = this.paperTextures.origamiColor;
      mat.normalMap = this.paperTextures.origamiNormal;
      mat.normalScale = new THREE.Vector2(0.98, 0.98);
      mat.roughnessMap = this.paperTextures.origamiRoughness;
      mat.flatShading = true;

      if (mat.name.includes('Core') || mat.name.includes('Inner')) {
        // Distinct pulsing crimson/amber paper core
        mat.color.setHex(0xff5a24);
        mat.emissive.setHex(0xe83214);
        mat.emissiveIntensity = 1.35;
        coreMaterials.push(mat);
      } else {
        // Deeper vermilion-crimson outer petals to visually distinguish drifting mines from static pink lotus bombs
        mat.color.setHex(0xd44b46);
        applyOrigamiRimShader(mat, {
          rimColor: 0xffbc58,
          rimStrength: 0.54,
          rimPower: 2.2,
          paperWrap: 0.08,
          creaseStrength: 0.36,
          cacheKey: 'drifting_lotus_petal',
        });
        petalMeshes.push(m);
      }

      ownedMaterials.push(mat);
      m.material = mat;
      m.castShadow = true;
      m.receiveShadow = true;
    });
    for (const m of petalMeshes) {
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 16), this.creaseMat);
      lines.userData.isCreaseLine = true;
      lines.scale.setScalar(1.005);
      m.add(lines);
    }
    group.add(modelRoot);

    const armMat = new THREE.MeshBasicMaterial({
      color: 0xff6229,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    ownedMaterials.push(armMat);
    const armRing = new THREE.Mesh(this.armRingGeo, armMat);
    armRing.position.y = 0.045;
    armRing.renderOrder = 3;
    group.add(armRing);

    const waveMat = new THREE.MeshBasicMaterial({
      color: 0xffa63d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    ownedMaterials.push(waveMat);
    const waveRing = new THREE.Mesh(this.waveGeo, waveMat);
    waveRing.position.y = 0.14;
    waveRing.visible = false;
    waveRing.renderOrder = 4;
    group.add(waveRing);

    this.scene.add(group);

    const mine: DriftingLotusMine = {
      id: this.nextId++,
      x: sx,
      z: sz,
      vx: 0,
      vz: 1.2,
      radius: 0.92,
      triggerRadius: 2.75,
      blastRadius: 5.7,
      blastForce,
      state: 'drifting',
      armTimer: 0,
      waveAge: 0,
      bobPhase: Math.random() * Math.PI * 2,
      wakeTimer: 0.2,
      wallDeflectCooldown: 0,
      group,
      modelRoot,
      coreMaterials,
      ownedMaterials,
      armRing,
      waveRing,
    };
    this.mines.push(mine);
    return mine;
  }

  public armMine(mine: DriftingLotusMine): boolean {
    if (mine.state !== 'drifting') return false;
    mine.state = 'arming';
    mine.armTimer = 0;
    return true;
  }

  private disposeMine(m: DriftingLotusMine): void {
    this.scene.remove(m.group);
    for (const mat of m.ownedMaterials) {
      mat.dispose();
    }
    m.ownedMaterials.length = 0;
  }

  public clear(): void {
    for (const m of this.mines) {
      this.disposeMine(m);
    }
    this.mines.length = 0;
  }

  public update(
    dt: number,
    tide: TidePhaseConfig,
    speedMul: number,
    wallSegments: DriftingLotusWallSeg[],
  ): DriftingLotusUpdateResult {
    const result: DriftingLotusUpdateResult = {
      detonations: [],
      wakeRipples: [],
      wallDeflections: [],
    };

    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.bobPhase += dt * 2.7;
      if (m.wallDeflectCooldown > 0) {
        m.wallDeflectCooldown = Math.max(0, m.wallDeflectCooldown - dt);
      }
      const armMat = m.armRing.material as THREE.MeshBasicMaterial;
      const waveMat = m.waveRing.material as THREE.MeshBasicMaterial;

      if (m.state === 'drifting' || m.state === 'arming') {
        // Gently drift along the river current (slower than boats so players can read & deflect)
        const flow = getRiverBaseFlow(m.x, m.z, tide, speedMul * 0.44);
        const driftRate = m.state === 'arming' ? 0.55 : 1.0;
        m.vx += (flow.x * driftRate - m.vx) * Math.min(1, dt * 2.2);
        m.vz += (flow.z * driftRate - m.vz) * Math.min(1, dt * 2.2);

        // Deflect drifting lotus mines smoothly along player Ink Walls!
        for (let s = 0; s < wallSegments.length; s++) {
          const seg = wallSegments[s];
          const abx = seg.bx - seg.ax;
          const abz = seg.bz - seg.az;
          const lenSq = abx * abx + abz * abz;
          if (lenSq < 0.0001) continue;
          const t = Math.max(0, Math.min(1, ((m.x - seg.ax) * abx + (m.z - seg.az) * abz) / lenSq));
          const cx = seg.ax + abx * t;
          const cz = seg.az + abz * t;
          const dx = m.x - cx;
          const dz = m.z - cz;
          const dist = Math.hypot(dx, dz);
          const minSep = m.radius + 0.36;
          if (dist < minSep && dist > 0.0001) {
            const nx = dx / dist;
            const nz = dz / dist;
            m.x += nx * (minSep - dist);
            m.z += nz * (minSep - dist);
            const vn = m.vx * nx + m.vz * nz;
            if (vn < 0) {
              m.vx -= 1.45 * vn * nx;
              m.vz -= 1.45 * vn * nz;
              if (m.wallDeflectCooldown <= 0) {
                m.wallDeflectCooldown = 0.45;
                result.wallDeflections.push({ x: m.x, z: m.z, wallX: cx, wallZ: cz });
              }
            }
          }
        }

        m.x += m.vx * dt;
        m.z += m.vz * dt;

        // Keep gently inside riverbanks
        const sdf = getRiverSignedDistance(m.x, m.z);
        if (sdf > -m.radius * 0.6) {
          const n = getBankNormal(m.x, m.z);
          const pen = sdf + m.radius * 0.6;
          m.x -= n.x * pen;
          m.z -= n.z * pen;
          const vn = m.vx * n.x + m.vz * n.z;
          if (vn > 0) {
            m.vx -= 1.2 * vn * n.x;
            m.vz -= 1.2 * vn * n.z;
          }
        }

        // Remove if drifted past harbors or over a waterfall
        let outOfBounds = m.z > 22.8 || m.z < -27.5 || Math.abs(m.x) > 23.5;
        if (!outOfBounds) {
          for (const wf of WATERFALLS) {
            if (Math.hypot(m.x - wf.x, m.z - wf.z) < 2.2) {
              outOfBounds = true;
              break;
            }
          }
        }
        if (outOfBounds) {
          this.disposeMine(m);
          this.mines.splice(i, 1);
          continue;
        }

        m.group.position.set(m.x, 0.09, m.z);

        // Periodic gentle drifting ripple
        m.wakeTimer -= dt;
        if (m.wakeTimer <= 0 && m.state === 'drifting') {
          m.wakeTimer = 0.65;
          result.wakeRipples.push({ x: m.x, z: m.z });
        }
      }

      if (m.state === 'drifting') {
        const pulse = 0.5 + 0.5 * Math.sin(m.bobPhase * 1.85);
        m.modelRoot.position.y = Math.sin(m.bobPhase) * 0.085;
        m.modelRoot.rotation.y += dt * 0.68;
        m.modelRoot.rotation.z = Math.sin(m.bobPhase * 0.8) * 0.08;
        m.modelRoot.scale.setScalar(0.92 + pulse * 0.05);

        armMat.color.copy(this.ringColorDrift);
        armMat.opacity = 0.22 + pulse * 0.18;
        m.armRing.scale.setScalar(0.92 + pulse * 0.16);

        this.tmpColor.copy(this.coreColorCrimson).lerp(this.coreColorAmber, pulse);
        for (const cm of m.coreMaterials) {
          cm.emissive.copy(this.tmpColor);
          cm.emissiveIntensity = 1.05 + pulse * 0.95;
        }
      } else if (m.state === 'arming') {
        m.armTimer += dt;
        const p = Math.min(1, m.armTimer / ARM_DURATION);
        const fastPulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 14.0);
        m.modelRoot.position.y = 0.09 + p * 0.28;
        m.modelRoot.rotation.y += dt * (3.6 + p * 10.5);
        m.modelRoot.scale.setScalar(0.96 + p * 0.4 + fastPulse * 0.16);

        armMat.color.copy(this.ringColorDrift).lerp(this.ringColorWarn, fastPulse * 0.85);
        armMat.opacity = 0.56 + fastPulse * 0.42;
        m.armRing.scale.setScalar(1.0 + p * 2.4 + fastPulse * 0.18);

        this.tmpColor.copy(this.coreColorCrimson).lerp(this.coreColorAmber, fastPulse);
        for (const cm of m.coreMaterials) {
          cm.emissive.copy(this.tmpColor);
          cm.emissiveIntensity = 1.8 + fastPulse * 3.0;
        }

        if (m.armTimer >= ARM_DURATION) {
          m.state = 'exploded';
          m.waveAge = 0;
          m.modelRoot.visible = false;
          armMat.opacity = 0;
          m.waveRing.visible = true;
          m.waveRing.scale.setScalar(0.5);
          waveMat.opacity = 0.92;
          result.detonations.push({
            x: m.x,
            z: m.z,
            blastRadius: m.blastRadius,
            blastForce: m.blastForce,
          });
        }
      } else {
        // Exploded: expand watercolor shockwave torus then clean up
        m.waveAge += dt;
        if (m.waveAge < WAVE_DURATION) {
          const wt = m.waveAge / WAVE_DURATION;
          const ease = 1 - Math.pow(1 - wt, 2.2);
          m.waveRing.visible = true;
          m.waveRing.scale.setScalar(0.5 + ease * m.blastRadius);
          waveMat.opacity = (1 - wt) * 0.9;
        } else {
          this.disposeMine(m);
          this.mines.splice(i, 1);
        }
      }
    }

    return result;
  }
}
