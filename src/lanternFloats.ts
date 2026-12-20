import * as THREE from 'three';
import { WATERFALLS, getBankNormal, getRiverBaseFlow, getRiverSignedDistance } from './river';
import { applyOrigamiRimShader } from './textures';
import { TidePhaseConfig } from './types';
import { PaperTextures } from './world';

export interface LanternWallSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface PaperLanternFloat {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  bobPhase: number;
  flickerPhase: number;
  wakeTimer: number;
  wallDeflectCooldown: number;
  group: THREE.Group;
  lanternBody: THREE.Group;
  paperMat: THREE.MeshStandardMaterial;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  ownedMaterials: THREE.Material[];
}

export interface LanternFloatUpdateResult {
  wakeRipples: Array<{ x: number; z: number }>;
  wallDeflections: Array<{ x: number; z: number; wallX: number; wallZ: number }>;
}

const MAX_POOLED_LIGHTS = 1;

function createWarmHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 232, 168, 0.92)');
  grad.addColorStop(0.28, 'rgba(255, 190, 108, 0.62)');
  grad.addColorStop(0.62, 'rgba(255, 152, 74, 0.24)');
  grad.addColorStop(1.0, 'rgba(255, 130, 56, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PaperLanternFloatManager {
  public readonly lanterns: PaperLanternFloat[] = [];
  private nextId = 1;

  // Pooled warm point light kept permanently attached to scene (toggled via intensity only, avoiding shader recompiles)
  private readonly pointLights: THREE.PointLight[] = [];

  // Shared geometries & textures for lean draw/memory footprint
  private readonly haloTex: THREE.CanvasTexture;
  private readonly padGeo: THREE.CylinderGeometry;
  private readonly petalGeo: THREE.ConeGeometry;
  private readonly bodyGeo: THREE.CylinderGeometry;
  private readonly capGeo: THREE.CylinderGeometry;
  private readonly finialGeo: THREE.OctahedronGeometry;
  private readonly haloGeo: THREE.PlaneGeometry;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly padMat: THREE.MeshStandardMaterial;
  private readonly petalMat: THREE.MeshStandardMaterial;
  private readonly capMat: THREE.MeshStandardMaterial;
  private readonly creaseMat: THREE.LineBasicMaterial;
  private readonly bodyEdgesGeo: THREE.EdgesGeometry;

  constructor(
    private readonly scene: THREE.Scene,
    paperTextures: PaperTextures,
  ) {
    this.haloTex = createWarmHaloTexture();

    // Create fixed pool of 1 warm amber point light attached directly to scene (keeps total scene lights <= 4)
    for (let i = 0; i < MAX_POOLED_LIGHTS; i++) {
      const pl = new THREE.PointLight(0xffb866, 0, 13.0, 1.6);
      pl.position.set(0, -20, 0);
      pl.castShadow = false;
      this.scene.add(pl);
      this.pointLights.push(pl);
    }

    // Shared origami lantern float geometries
    this.padGeo = new THREE.CylinderGeometry(0.76, 0.84, 0.08, 8);
    this.petalGeo = new THREE.ConeGeometry(0.26, 0.54, 4);
    this.bodyGeo = new THREE.CylinderGeometry(0.36, 0.42, 0.84, 6, 3);
    // Sculpt gentle pleated lantern bulge in the middle ring
    const pos = this.bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const bulge = 1.0 + Math.cos((y / 0.42) * Math.PI * 0.5) * 0.34;
      pos.setX(i, pos.getX(i) * bulge);
      pos.setZ(i, pos.getZ(i) * bulge);
    }
    this.bodyGeo.computeVertexNormals();
    this.bodyEdgesGeo = new THREE.EdgesGeometry(this.bodyGeo, 14);

    this.capGeo = new THREE.CylinderGeometry(0.28, 0.31, 0.1, 6);
    this.finialGeo = new THREE.OctahedronGeometry(0.11, 0);

    this.haloGeo = new THREE.PlaneGeometry(5.8, 5.8);
    this.haloGeo.rotateX(-Math.PI / 2);

    this.ringGeo = new THREE.RingGeometry(0.92, 1.18, 28);
    this.ringGeo.rotateX(-Math.PI / 2);

    // Shared paper materials
    this.padMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0x6f966a,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.64,
        metalness: 0.02,
        flatShading: true,
      }),
      {
        rimColor: 0xcff5d8,
        rimStrength: 0.34,
        rimPower: 2.5,
        paperWrap: 0.07,
        creaseStrength: 0.32,
        cacheKey: 'lantern_pad',
      },
    );

    this.petalMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xfbe5d0,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.50,
        metalness: 0.03,
        flatShading: true,
      }),
      {
        rimColor: 0xffd696,
        rimStrength: 0.52,
        rimPower: 2.15,
        paperWrap: 0.09,
        creaseStrength: 0.34,
        cacheKey: 'lantern_petal',
      },
    );

    this.capMat = new THREE.MeshStandardMaterial({
      color: 0x26354d,
      roughness: 0.55,
      metalness: 0.12,
      flatShading: true,
    });

    this.creaseMat = new THREE.LineBasicMaterial({
      color: 0x6b3a1c,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
  }

  public spawn(x?: number, z?: number): PaperLanternFloat {
    const sx = x ?? (Math.random() - 0.5) * 4.8;
    const sz = z ?? -20.4;

    const group = new THREE.Group();
    group.position.set(sx, 0.08, sz);

    const ownedMaterials: THREE.Material[] = [];

    // 1. Floating folded reed/lotus raft base
    const pad = new THREE.Mesh(this.padGeo, this.padMat);
    pad.position.y = 0.04;
    pad.castShadow = true;
    pad.receiveShadow = true;
    group.add(pad);

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const petal = new THREE.Mesh(this.petalGeo, this.petalMat);
      petal.position.set(Math.cos(ang) * 0.52, 0.16, Math.sin(ang) * 0.52);
      petal.rotation.y = -ang;
      petal.rotation.z = -0.88;
      petal.castShadow = true;
      group.add(petal);
    }

    // 2. Central 3D glowing origami paper lantern
    const lanternBody = new THREE.Group();
    lanternBody.position.y = 0.12;

    const paperMat = new THREE.MeshStandardMaterial({
      color: 0xffd5a2,
      emissive: 0xff9233,
      emissiveIntensity: 1.55,
      roughness: 0.42,
      metalness: 0.02,
      flatShading: true,
    });
    ownedMaterials.push(paperMat);

    const bodyMesh = new THREE.Mesh(this.bodyGeo, paperMat);
    bodyMesh.position.y = 0.48;
    bodyMesh.castShadow = true;
    bodyMesh.add(new THREE.LineSegments(this.bodyEdgesGeo, this.creaseMat));
    lanternBody.add(bodyMesh);

    const botCap = new THREE.Mesh(this.capGeo, this.capMat);
    botCap.position.y = 0.06;
    const topCap = new THREE.Mesh(this.capGeo, this.capMat);
    topCap.position.y = 0.92;
    const finial = new THREE.Mesh(this.finialGeo, this.capMat);
    finial.position.y = 1.04;
    lanternBody.add(botCap, topCap, finial);

    group.add(lanternBody);

    // 3. Soft warm glowing water halo illuminating the river surface
    const haloMat = new THREE.MeshBasicMaterial({
      map: this.haloTex,
      color: 0xffb862,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedMaterials.push(haloMat);
    const haloMesh = new THREE.Mesh(this.haloGeo, haloMat);
    haloMesh.position.y = 0.02;
    haloMesh.renderOrder = 2;
    group.add(haloMesh);

    // 4. Delicate golden aura ring so players clearly spot collectible lanterns
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffe094,
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    ownedMaterials.push(ringMat);
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.position.y = 0.04;
    ringMesh.renderOrder = 3;
    group.add(ringMesh);

    this.scene.add(group);

    const lantern: PaperLanternFloat = {
      id: this.nextId++,
      x: sx,
      z: sz,
      vx: (Math.random() - 0.5) * 0.25,
      vz: 1.45,
      radius: 0.95,
      bobPhase: Math.random() * Math.PI * 2,
      flickerPhase: Math.random() * Math.PI * 2,
      wakeTimer: 0.25,
      wallDeflectCooldown: 0,
      group,
      lanternBody,
      paperMat,
      haloMesh,
      haloMat,
      ringMesh,
      ringMat,
      ownedMaterials,
    };

    this.lanterns.push(lantern);
    this.syncPointLights();
    return lantern;
  }

  public removeAt(index: number): PaperLanternFloat | null {
    if (index < 0 || index >= this.lanterns.length) return null;
    const [removed] = this.lanterns.splice(index, 1);
    this.disposeLantern(removed);
    this.syncPointLights();
    return removed;
  }

  private disposeLantern(l: PaperLanternFloat): void {
    this.scene.remove(l.group);
    for (const mat of l.ownedMaterials) {
      mat.dispose();
    }
    l.ownedMaterials.length = 0;
  }

  public clear(): void {
    for (const l of this.lanterns) {
      this.disposeLantern(l);
    }
    this.lanterns.length = 0;
    this.syncPointLights();
  }

  private syncPointLights(): void {
    for (let i = 0; i < this.pointLights.length; i++) {
      const pl = this.pointLights[i];
      if (i < this.lanterns.length) {
        const l = this.lanterns[i];
        const flicker = 0.88 + 0.12 * Math.sin(l.flickerPhase * 2.4) + 0.06 * Math.sin(l.flickerPhase * 5.7);
        pl.position.set(l.x, 1.15, l.z);
        pl.intensity = 5.4 * flicker;
      } else {
        pl.intensity = 0;
      }
    }
  }

  public update(
    dt: number,
    tide: TidePhaseConfig,
    speedMul: number,
    wallSegments: LanternWallSeg[],
    wind?: { x: number; z: number; strength: number },
  ): LanternFloatUpdateResult {
    const result: LanternFloatUpdateResult = {
      wakeRipples: [],
      wallDeflections: [],
    };
    const windStr = wind && wind.strength > 0.01 ? wind.strength : 0;

    for (let i = this.lanterns.length - 1; i >= 0; i--) {
      const l = this.lanterns[i];
      l.bobPhase += dt * (2.45 + windStr * 0.9);
      l.flickerPhase += dt * (3.1 + windStr * 1.4);
      if (l.wallDeflectCooldown > 0) {
        l.wallDeflectCooldown = Math.max(0, l.wallDeflectCooldown - dt);
      }

      // Gently drift along the river current & tidal shifts, plus petal-gale wind scatter
      const flow = getRiverBaseFlow(l.x, l.z, tide, speedMul * 0.58);
      let targetVx = flow.x;
      let targetVz = flow.z;
      if (windStr > 0 && wind) {
        // Individualized swirl/scatter per lantern so a gale spreads them organically off straight paths
        const swirl = Math.sin(l.bobPhase * 0.95 + l.id * 2.1);
        const perpX = -wind.z;
        const perpZ = wind.x;
        targetVx += (wind.x * 1.55 + perpX * swirl * 0.85) * windStr;
        targetVz += (wind.z * 0.95 + perpZ * swirl * 0.55) * windStr;
      }
      l.vx += (targetVx - l.vx) * Math.min(1, dt * (2.5 + windStr * 0.7));
      l.vz += (targetVz - l.vz) * Math.min(1, dt * (2.5 + windStr * 0.7));

      // Deflect smoothly off player Ink Walls so players can funnel lanterns toward boats
      for (let s = 0; s < wallSegments.length; s++) {
        const seg = wallSegments[s];
        const abx = seg.bx - seg.ax;
        const abz = seg.bz - seg.az;
        const lenSq = abx * abx + abz * abz;
        if (lenSq < 0.0001) continue;
        const t = Math.max(0, Math.min(1, ((l.x - seg.ax) * abx + (l.z - seg.az) * abz) / lenSq));
        const cx = seg.ax + abx * t;
        const cz = seg.az + abz * t;
        const dx = l.x - cx;
        const dz = l.z - cz;
        const dist = Math.hypot(dx, dz);
        const minSep = l.radius + 0.34;
        if (dist < minSep && dist > 0.0001) {
          const nx = dx / dist;
          const nz = dz / dist;
          l.x += nx * (minSep - dist);
          l.z += nz * (minSep - dist);
          const vn = l.vx * nx + l.vz * nz;
          if (vn < 0) {
            l.vx -= 1.4 * vn * nx;
            l.vz -= 1.4 * vn * nz;
            if (l.wallDeflectCooldown <= 0) {
              l.wallDeflectCooldown = 0.45;
              result.wallDeflections.push({ x: l.x, z: l.z, wallX: cx, wallZ: cz });
            }
          }
        }
      }

      l.x += l.vx * dt;
      l.z += l.vz * dt;

      // Stay gently inside riverbanks
      const sdf = getRiverSignedDistance(l.x, l.z);
      if (sdf > -l.radius * 0.55) {
        const n = getBankNormal(l.x, l.z);
        const pen = sdf + l.radius * 0.55;
        l.x -= n.x * pen;
        l.z -= n.z * pen;
        const vn = l.vx * n.x + l.vz * n.z;
        if (vn > 0) {
          l.vx -= 1.2 * vn * n.x;
          l.vz -= 1.2 * vn * n.z;
        }
      }

      // Clean up if drifted past harbors or over a waterfall
      let outOfBounds = l.z > 23.2 || l.z < -27.5 || Math.abs(l.x) > 23.5;
      if (!outOfBounds) {
        for (const wf of WATERFALLS) {
          if (Math.hypot(l.x - wf.x, l.z - wf.z) < 2.2) {
            outOfBounds = true;
            break;
          }
        }
      }
      if (outOfBounds) {
        this.disposeLantern(l);
        this.lanterns.splice(i, 1);
        continue;
      }

      // Gentle bobbing, swaying (amplified softly during cherry blossom gales), and candle-warmth flicker
      const bobY = 0.075 + Math.sin(l.bobPhase) * (0.055 + windStr * 0.025);
      l.group.position.set(l.x, bobY, l.z);
      l.lanternBody.rotation.y += dt * (0.42 + windStr * 0.85);
      const windLeanZ = windStr > 0 && wind ? -wind.x * 0.14 * windStr : 0;
      const windLeanX = windStr > 0 && wind ? wind.z * 0.1 * windStr : 0;
      l.lanternBody.rotation.z = windLeanZ + Math.sin(l.bobPhase * 0.85) * (0.06 + windStr * 0.08);
      l.lanternBody.rotation.x = windLeanX + Math.cos(l.bobPhase * 0.72) * (0.05 + windStr * 0.06);

      const flicker = 0.5 + 0.5 * Math.sin(l.flickerPhase * 2.1) + 0.16 * Math.sin(l.flickerPhase * 5.3);
      l.paperMat.emissiveIntensity = 1.35 + flicker * 0.65;
      l.haloMat.opacity = 0.60 + flicker * 0.22;
      const haloScale = 0.96 + flicker * 0.12;
      l.haloMesh.scale.setScalar(haloScale);

      l.ringMat.opacity = 0.32 + flicker * 0.24;
      l.ringMesh.scale.setScalar(0.95 + flicker * 0.11);

      // Periodic warm golden water ripple
      l.wakeTimer -= dt;
      if (l.wakeTimer <= 0) {
        l.wakeTimer = 0.72;
        result.wakeRipples.push({ x: l.x, z: l.z });
      }
    }

    this.syncPointLights();
    return result;
  }

  public dispose(): void {
    this.clear();
    for (const pl of this.pointLights) {
      this.scene.remove(pl);
    }
    this.pointLights.length = 0;
    this.haloTex.dispose();
    this.padGeo.dispose();
    this.petalGeo.dispose();
    this.bodyGeo.dispose();
    this.bodyEdgesGeo.dispose();
    this.capGeo.dispose();
    this.finialGeo.dispose();
    this.haloGeo.dispose();
    this.ringGeo.dispose();
    this.padMat.dispose();
    this.petalMat.dispose();
    this.capMat.dispose();
    this.creaseMat.dispose();
  }
}
