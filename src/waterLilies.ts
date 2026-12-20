import * as THREE from 'three';
import { HARBORS, ROCKS, WATERFALLS, WATER_LILY_SPOTS, getBankNormal, getRiverBaseFlow, getRiverSignedDistance } from './river';
import { applyOrigamiRimShader } from './textures';
import { TidePhaseConfig } from './types';
import { PaperTextures } from './world';

export interface WaterLilyWallSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface WaterLilyBoatSample {
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
}

export interface FloatingWaterLily {
  id: number;
  spotIndex: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  bobPhase: number;
  wakeTimer: number;
  wallDeflectCooldown: number;
  nudgedByPlayer: boolean;
  group: THREE.Group;
  blossomRoot: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  ownedMaterials: THREE.Material[];
}

export interface WaterLilyHarborArrival {
  id: number;
  x: number;
  z: number;
  harborId: 'west' | 'east';
}

export interface WaterLilyUpdateResult {
  harborArrivals: WaterLilyHarborArrival[];
  wakeRipples: Array<{ x: number; z: number }>;
  wallDeflections: Array<{ x: number; z: number; wallX: number; wallZ: number }>;
}

function createLilyGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 224, 238, 0.85)');
  grad.addColorStop(0.38, 'rgba(146, 224, 198, 0.45)');
  grad.addColorStop(0.72, 'rgba(92, 184, 158, 0.16)');
  grad.addColorStop(1.0, 'rgba(92, 184, 158, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WaterLilyManager {
  public readonly lilies: FloatingWaterLily[] = [];
  private nextId = 1;
  private spotCursor = 0;

  private readonly glowTex: THREE.CanvasTexture;
  private readonly padGeo: THREE.CylinderGeometry;
  private readonly outerPetalGeo: THREE.ConeGeometry;
  private readonly innerPetalGeo: THREE.ConeGeometry;
  private readonly stamenGeo: THREE.OctahedronGeometry;
  private readonly padEdgesGeo: THREE.EdgesGeometry;
  private readonly outerPetalEdgesGeo: THREE.EdgesGeometry;
  private readonly innerPetalEdgesGeo: THREE.EdgesGeometry;
  private readonly haloGeo: THREE.PlaneGeometry;
  private readonly ringGeo: THREE.RingGeometry;

  private readonly padMat: THREE.MeshStandardMaterial;
  private readonly outerPetalMat: THREE.MeshStandardMaterial;
  private readonly innerPetalMat: THREE.MeshStandardMaterial;
  private readonly stamenMat: THREE.MeshStandardMaterial;
  private readonly padCreaseMat: THREE.LineBasicMaterial;
  private readonly petalCreaseMat: THREE.LineBasicMaterial;

  constructor(
    private readonly scene: THREE.Scene,
    paperTextures: PaperTextures,
  ) {
    this.glowTex = createLilyGlowTexture();

    // Folded origami lily pad with a crisp faceted rim
    this.padGeo = new THREE.CylinderGeometry(1.06, 1.12, 0.09, 7, 1, false, 0.2, Math.PI * 1.88);
    this.outerPetalGeo = new THREE.ConeGeometry(0.28, 0.72, 4);
    this.innerPetalGeo = new THREE.ConeGeometry(0.21, 0.56, 4);
    this.stamenGeo = new THREE.OctahedronGeometry(0.19, 0);

    this.padEdgesGeo = new THREE.EdgesGeometry(this.padGeo, 18);
    this.outerPetalEdgesGeo = new THREE.EdgesGeometry(this.outerPetalGeo, 16);
    this.innerPetalEdgesGeo = new THREE.EdgesGeometry(this.innerPetalGeo, 16);

    this.haloGeo = new THREE.PlaneGeometry(4.1, 4.1);
    this.haloGeo.rotateX(-Math.PI / 2);

    this.ringGeo = new THREE.RingGeometry(1.16, 1.42, 28);
    this.ringGeo.rotateX(-Math.PI / 2);

    this.padMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0x4c9472,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.98, 0.98),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.60,
        metalness: 0.03,
        flatShading: true,
      }),
      {
        rimColor: 0xbff5da,
        rimStrength: 0.36,
        rimPower: 2.5,
        paperWrap: 0.08,
        creaseStrength: 0.34,
        cacheKey: 'water_lily_pad',
      },
    );

    this.outerPetalMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xfce7ef,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.46,
        metalness: 0.04,
        flatShading: true,
      }),
      {
        rimColor: 0xffbed6,
        rimStrength: 0.58,
        rimPower: 2.05,
        paperWrap: 0.10,
        creaseStrength: 0.34,
        cacheKey: 'water_lily_outer',
      },
    );

    this.innerPetalMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xf4a6c0,
        emissive: 0xc9557a,
        emissiveIntensity: 0.24,
        map: paperTextures.origamiColor,
        normalMap: paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.88, 0.88),
        roughnessMap: paperTextures.origamiRoughness,
        roughness: 0.42,
        metalness: 0.06,
        flatShading: true,
      }),
      {
        rimColor: 0xffe8f0,
        rimStrength: 0.60,
        rimPower: 2.0,
        paperWrap: 0.10,
        creaseStrength: 0.34,
        cacheKey: 'water_lily_inner',
      },
    );

    this.stamenMat = new THREE.MeshStandardMaterial({
      color: 0xffde73,
      emissive: 0xe8a825,
      emissiveIntensity: 1.15,
      normalMap: paperTextures.origamiNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.28,
      metalness: 0.18,
      flatShading: true,
    });

    this.padCreaseMat = new THREE.LineBasicMaterial({
      color: 0x1a4232,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    this.petalCreaseMat = new THREE.LineBasicMaterial({
      color: 0x803551,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
  }

  public spawn(x?: number, z?: number): FloatingWaterLily {
    let sx = x;
    let sz = z;
    let spotIndex = -1;

    if (sx === undefined || sz === undefined) {
      const usedSpots = new Set(this.lilies.map((l) => l.spotIndex));
      let chosen = this.spotCursor % WATER_LILY_SPOTS.length;
      for (let attempt = 0; attempt < WATER_LILY_SPOTS.length; attempt++) {
        const idx = (this.spotCursor + attempt) % WATER_LILY_SPOTS.length;
        if (!usedSpots.has(idx)) {
          chosen = idx;
          break;
        }
      }
      this.spotCursor = (chosen + 1) % WATER_LILY_SPOTS.length;
      spotIndex = chosen;
      sx = WATER_LILY_SPOTS[chosen].x;
      sz = WATER_LILY_SPOTS[chosen].z;
    }

    const group = new THREE.Group();
    group.position.set(sx, 0.08, sz);

    const ownedMaterials: THREE.Material[] = [];

    // 1. Origami folded lily pad
    const pad = new THREE.Mesh(this.padGeo, this.padMat);
    pad.position.y = 0.04;
    pad.rotation.y = Math.random() * Math.PI * 2;
    pad.castShadow = true;
    pad.receiveShadow = true;
    const padLines = new THREE.LineSegments(this.padEdgesGeo, this.padCreaseMat);
    padLines.scale.setScalar(1.005);
    pad.add(padLines);
    group.add(pad);

    // 2. Layered origami water-lily blossom
    const blossomRoot = new THREE.Group();
    blossomRoot.position.y = 0.09;

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const pOut = new THREE.Mesh(this.outerPetalGeo, this.outerPetalMat);
      pOut.position.set(Math.cos(ang) * 0.42, 0.16, Math.sin(ang) * 0.42);
      pOut.rotation.y = -ang;
      pOut.rotation.z = -1.04;
      pOut.castShadow = true;
      pOut.add(new THREE.LineSegments(this.outerPetalEdgesGeo, this.petalCreaseMat));
      blossomRoot.add(pOut);

      const angIn = ang + Math.PI / 6;
      const pIn = new THREE.Mesh(this.innerPetalGeo, this.innerPetalMat);
      pIn.position.set(Math.cos(angIn) * 0.25, 0.24, Math.sin(angIn) * 0.25);
      pIn.rotation.y = -angIn;
      pIn.rotation.z = -0.68;
      pIn.castShadow = true;
      pIn.add(new THREE.LineSegments(this.innerPetalEdgesGeo, this.petalCreaseMat));
      blossomRoot.add(pIn);
    }

    const stamen = new THREE.Mesh(this.stamenGeo, this.stamenMat);
    stamen.position.y = 0.30;
    blossomRoot.add(stamen);
    group.add(blossomRoot);

    // 3. Soft jade-rose water shimmer halo
    const haloMat = new THREE.MeshBasicMaterial({
      map: this.glowTex,
      color: 0xffd6e6,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedMaterials.push(haloMat);
    const haloMesh = new THREE.Mesh(this.haloGeo, haloMat);
    haloMesh.position.y = 0.015;
    haloMesh.renderOrder = 2;
    group.add(haloMesh);

    // 4. Collectible indicator ring so players spot lilies nestled by the riverbanks
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x8de6c5,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    ownedMaterials.push(ringMat);
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.position.y = 0.035;
    ringMesh.renderOrder = 3;
    group.add(ringMesh);

    this.scene.add(group);

    const lily: FloatingWaterLily = {
      id: this.nextId++,
      spotIndex,
      x: sx,
      z: sz,
      vx: 0,
      vz: 0.2,
      radius: 0.92,
      bobPhase: Math.random() * Math.PI * 2,
      wakeTimer: 0.45,
      wallDeflectCooldown: 0,
      nudgedByPlayer: false,
      group,
      blossomRoot,
      ringMesh,
      ringMat,
      haloMesh,
      haloMat,
      ownedMaterials,
    };

    this.lilies.push(lily);
    return lily;
  }

  public removeAt(index: number): FloatingWaterLily | null {
    if (index < 0 || index >= this.lilies.length) return null;
    const [removed] = this.lilies.splice(index, 1);
    this.disposeLily(removed);
    return removed;
  }

  private disposeLily(l: FloatingWaterLily): void {
    this.scene.remove(l.group);
    for (const mat of l.ownedMaterials) {
      mat.dispose();
    }
    l.ownedMaterials.length = 0;
  }

  public clear(): void {
    for (const l of this.lilies) {
      this.disposeLily(l);
    }
    this.lilies.length = 0;
  }

  public update(
    dt: number,
    tide: TidePhaseConfig,
    speedMul: number,
    wallSegments: WaterLilyWallSeg[],
    boats: WaterLilyBoatSample[],
    wind?: { x: number; z: number; strength: number },
  ): WaterLilyUpdateResult {
    const result: WaterLilyUpdateResult = {
      harborArrivals: [],
      wakeRipples: [],
      wallDeflections: [],
    };
    const windStr = wind && wind.strength > 0.01 ? wind.strength : 0;

    for (let i = this.lilies.length - 1; i >= 0; i--) {
      const l = this.lilies[i];
      l.bobPhase += dt * (2.2 + windStr * 0.7);
      if (l.wallDeflectCooldown > 0) {
        l.wallDeflectCooldown = Math.max(0, l.wallDeflectCooldown - dt);
      }

      // Lilies linger near riverbanks until nudged into the main channel, then glide steadily with the current
      const flowScale = l.nudgedByPlayer ? 0.62 : 0.24;
      const flow = getRiverBaseFlow(l.x, l.z, tide, speedMul * flowScale);
      let targetVx = flow.x;
      let targetVz = flow.z;

      if (windStr > 0 && wind) {
        targetVx += wind.x * 0.78 * windStr;
        targetVz += wind.z * 0.55 * windStr;
      }

      // Ink Wall current redirection aura & physical deflection so players can actively guide lilies!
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

        if (dist < 3.6) {
          l.nudgedByPlayer = true;
          const len = Math.sqrt(lenSq);
          let tx = abx / len;
          let tz = abz / len;
          // Prefer guiding along wall direction toward downstream (+Z) if nearly stationary
          if (tx * targetVx + tz * targetVz < 0 && tz < 0) {
            tx = -tx;
            tz = -tz;
          }
          const w = Math.min(0.82, (1 - dist / 3.6) * 0.75);
          targetVx = targetVx * (1 - w) + tx * 3.4 * w;
          targetVz = targetVz * (1 - w) + tz * 3.4 * w;
        }

        const minSep = l.radius + 0.36;
        if (dist < minSep && dist > 0.0001) {
          l.nudgedByPlayer = true;
          const nx = dx / dist;
          const nz = dz / dist;
          l.x += nx * (minSep - dist);
          l.z += nz * (minSep - dist);
          const vn = l.vx * nx + l.vz * nz;
          if (vn < 0) {
            l.vx -= 1.55 * vn * nx;
            l.vz -= 1.55 * vn * nz;
            // Gentle tangential slide push along the ink wall
            const len = Math.sqrt(lenSq);
            let tx = abx / len;
            let tz = abz / len;
            if (tx * l.vx + tz * l.vz < 0) {
              tx = -tx;
              tz = -tz;
            }
            l.vx += tx * 0.9;
            l.vz += tz * 0.9;
            if (l.wallDeflectCooldown <= 0) {
              l.wallDeflectCooldown = 0.45;
              result.wallDeflections.push({ x: l.x, z: l.z, wallX: cx, wallZ: cz });
            }
          }
        }
      }

      // Gentle nudge from passing paper boats
      for (let bIdx = 0; bIdx < boats.length; bIdx++) {
        const b = boats[bIdx];
        const dx = l.x - b.x;
        const dz = l.z - b.z;
        const dist = Math.hypot(dx, dz);
        const minSep = l.radius + b.radius + 0.15;
        if (dist < minSep && dist > 0.001) {
          l.nudgedByPlayer = true;
          const nx = dx / dist;
          const nz = dz / dist;
          l.x += nx * (minSep - dist) * 0.65;
          l.z += nz * (minSep - dist) * 0.65;
          l.vx += nx * 1.2 + b.vx * 0.32;
          l.vz += nz * 1.2 + b.vz * 0.32;
        }
      }

      l.vx += (targetVx - l.vx) * Math.min(1, dt * 2.1);
      l.vz += (targetVz - l.vz) * Math.min(1, dt * 2.1);

      const spd = Math.hypot(l.vx, l.vz);
      if (spd > 5.8) {
        l.vx = (l.vx / spd) * 5.8;
        l.vz = (l.vz / spd) * 5.8;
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

      // Gently glide around river rocks instead of clipping through them
      for (let rIdx = 0; rIdx < ROCKS.length; rIdx++) {
        const rk = ROCKS[rIdx];
        const rdx = l.x - rk.x;
        const rdz = l.z - rk.z;
        const rDist = Math.hypot(rdx, rdz);
        const minRockSep = l.radius + rk.radius * 0.92;
        if (rDist < minRockSep && rDist > 0.001) {
          const rnx = rdx / rDist;
          const rnz = rdz / rDist;
          l.x += rnx * (minRockSep - rDist);
          l.z += rnz * (minRockSep - rDist);
          const vn = l.vx * rnx + l.vz * rnz;
          if (vn < 0) {
            l.vx -= 1.15 * vn * rnx;
            l.vz -= 1.15 * vn * rnz;
          }
        }
      }

      // Check safe arrival at East or West Harbor!
      let arrivedHarbor: 'west' | 'east' | null = null;
      for (const h of HARBORS) {
        if (Math.hypot(l.x - h.x, l.z - h.z) < h.radius + 0.55) {
          arrivedHarbor = h.id;
          break;
        }
      }
      if (arrivedHarbor) {
        result.harborArrivals.push({
          id: l.id,
          x: l.x,
          z: l.z,
          harborId: arrivedHarbor,
        });
        this.disposeLily(l);
        this.lilies.splice(i, 1);
        continue;
      }

      // Clean up if swept off a waterfall or far out of bounds
      let outOfBounds = l.z > 23.8 || l.z < -27.5 || Math.abs(l.x) > 23.5;
      if (!outOfBounds) {
        for (const wf of WATERFALLS) {
          if (Math.hypot(l.x - wf.x, l.z - wf.z) < 2.2) {
            outOfBounds = true;
            break;
          }
        }
      }
      if (outOfBounds) {
        this.disposeLily(l);
        this.lilies.splice(i, 1);
        continue;
      }

      // Animate floating bob, subtle blossom breathing, and jade-blush shimmer
      const pulse = 0.5 + 0.5 * Math.sin(l.bobPhase * 1.4);
      const bobY = 0.065 + Math.sin(l.bobPhase) * 0.045;
      l.group.position.set(l.x, bobY, l.z);
      l.blossomRoot.rotation.y += dt * 0.36;
      const bScale = 0.96 + pulse * 0.08;
      l.blossomRoot.scale.set(bScale, 0.95 + pulse * 0.06, bScale);

      l.haloMat.opacity = 0.5 + pulse * 0.26;
      l.haloMesh.scale.setScalar(0.95 + pulse * 0.14);
      l.ringMat.color.setHex(l.nudgedByPlayer ? 0xffe08a : 0x8de6c5);
      l.ringMat.opacity = (l.nudgedByPlayer ? 0.52 : 0.4) + pulse * 0.28;
      l.ringMesh.scale.setScalar(0.94 + pulse * 0.12);

      l.wakeTimer -= dt;
      if (l.wakeTimer <= 0) {
        l.wakeTimer = 0.85;
        result.wakeRipples.push({ x: l.x, z: l.z });
      }
    }

    return result;
  }

  public dispose(): void {
    this.clear();
    this.glowTex.dispose();
    this.padGeo.dispose();
    this.outerPetalGeo.dispose();
    this.innerPetalGeo.dispose();
    this.stamenGeo.dispose();
    this.haloGeo.dispose();
    this.ringGeo.dispose();
    this.padMat.dispose();
    this.outerPetalMat.dispose();
    this.innerPetalMat.dispose();
    this.stamenMat.dispose();
  }
}
