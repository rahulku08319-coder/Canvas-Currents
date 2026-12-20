import * as THREE from 'three';
import { SUMIE_STAMPS, SumiStampConfig, SumiStampId } from './types';

export interface ActiveSumiStamp {
  id: number;
  stampId: SumiStampId;
  config: SumiStampConfig;
  x: number;
  z: number;
  age: number;
  maxAge: number;
  radius: number;
  buffedBoatIds: Set<number>;
  group: THREE.Group;
  crestMesh: THREE.Mesh;
  crestMat: THREE.MeshBasicMaterial;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
}

export interface StampBoatSample {
  id: number;
  x: number;
  z: number;
  radius: number;
}

export interface StampTriggerEvent {
  boatId: number;
  stampId: SumiStampId;
  config: SumiStampConfig;
  stampX: number;
  stampZ: number;
}

/**
 * Generates an authentic 256×256 sumi-e calligraphy crest texture with dry-brush ink bleed,
 * traditional hanko seal ring, and calligraphic kanji emblem.
 */
function createSumiStampTexture(cfg: SumiStampConfig): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  const mainCol = new THREE.Color(cfg.colorHex);
  const ringCol = new THREE.Color(cfg.ringHex);
  const rMain = Math.round(mainCol.r * 255);
  const gMain = Math.round(mainCol.g * 255);
  const bMain = Math.round(mainCol.b * 255);
  const rRing = Math.round(ringCol.r * 255);
  const gRing = Math.round(ringCol.g * 255);
  const bRing = Math.round(ringCol.b * 255);

  // 1. Soft watercolor ink-bleed aura on the river surface
  const bgGrad = ctx.createRadialGradient(cx, cy, 14, cx, cy, 122);
  bgGrad.addColorStop(0.0, `rgba(${rRing}, ${gRing}, ${bRing}, 0.42)`);
  bgGrad.addColorStop(0.58, `rgba(${rMain}, ${gMain}, ${bMain}, 0.24)`);
  bgGrad.addColorStop(0.86, `rgba(${rMain}, ${gMain}, ${bMain}, 0.08)`);
  bgGrad.addColorStop(1.0, `rgba(${rMain}, ${gMain}, ${bMain}, 0.0)`);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, size, size);

  // 2. Painterly brushed enso outer circle (slightly organic dry-brush gaps)
  ctx.save();
  ctx.translate(cx, cy);
  for (let pass = 0; pass < 3; pass++) {
    ctx.beginPath();
    const startA = -Math.PI * 0.45 + pass * 0.14;
    const endA = Math.PI * 1.48 - pass * 0.1;
    ctx.arc(0, 0, 96 - pass * 2.5, startA, endA);
    ctx.strokeStyle =
      pass === 0
        ? `rgba(${rMain}, ${gMain}, ${bMain}, 0.92)`
        : `rgba(${rRing}, ${gRing}, ${bRing}, ${0.55 - pass * 0.12})`;
    ctx.lineWidth = 10 - pass * 2.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // 3. Signature motif around the inner crest depending on stamp type
  if (cfg.id === 'wind') {
    // Swirling breeze arcs
    ctx.strokeStyle = `rgba(${rRing}, ${gRing}, ${bRing}, 0.85)`;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.35;
      ctx.beginPath();
      ctx.arc(0, 0, 74, a, a + 0.85);
      ctx.stroke();
    }
  } else if (cfg.id === 'tortoise') {
    // Hexagonal protective shell border
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
      const px = Math.cos(a) * 76;
      const py = Math.sin(a) * 76;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = `rgba(${rRing}, ${gRing}, ${bRing}, 0.88)`;
    ctx.lineWidth = 5;
    ctx.stroke();
  } else {
    // 8 radiating lotus petal notches
    ctx.strokeStyle = `rgba(${rRing}, ${gRing}, ${bRing}, 0.86)`;
    ctx.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 64, Math.sin(a) * 64);
      ctx.lineTo(Math.cos(a) * 84, Math.sin(a) * 84);
      ctx.stroke();
    }
  }

  // 4. Inner luminous seal disk for crisp readability over dark & light river water
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(250, 244, 232, 0.78)`;
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = `rgba(${rMain}, ${gMain}, ${bMain}, 0.9)`;
  ctx.stroke();

  // 5. Traditional calligraphic kanji emblem in the center
  ctx.fillStyle = `rgb(${Math.max(10, Math.round(rMain * 0.55))}, ${Math.max(12, Math.round(gMain * 0.55))}, ${Math.max(16, Math.round(bMain * 0.55))})`;
  ctx.font = '700 72px "Spectral", "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cfg.glyph, 0, 4);

  // Subtle highlight stroke
  ctx.strokeStyle = `rgba(${rRing}, ${gRing}, ${bRing}, 0.45)`;
  ctx.lineWidth = 1.5;
  ctx.strokeText(cfg.glyph, 0, 4);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class SumiStampManager {
  public readonly stamps: ActiveSumiStamp[] = [];
  private nextId = 1;

  private readonly textures: Record<SumiStampId, THREE.CanvasTexture>;
  private readonly crestGeo: THREE.PlaneGeometry;
  private readonly ringGeo: THREE.RingGeometry;

  constructor(private readonly scene: THREE.Scene) {
    this.textures = {
      wind: createSumiStampTexture(SUMIE_STAMPS[0]),
      tortoise: createSumiStampTexture(SUMIE_STAMPS[1]),
      lotus: createSumiStampTexture(SUMIE_STAMPS[2]),
    };

    this.crestGeo = new THREE.PlaneGeometry(1, 1);
    this.crestGeo.rotateX(-Math.PI / 2);

    this.ringGeo = new THREE.RingGeometry(0.92, 1.04, 40);
    this.ringGeo.rotateX(-Math.PI / 2);
  }

  public placeStamp(stampId: SumiStampId, x: number, z: number): ActiveSumiStamp {
    const cfg = SUMIE_STAMPS.find((s) => s.id === stampId) ?? SUMIE_STAMPS[0];
    const group = new THREE.Group();
    group.position.set(x, 0.055, z);

    const crestMat = new THREE.MeshBasicMaterial({
      map: this.textures[stampId],
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const crestMesh = new THREE.Mesh(this.crestGeo, crestMat);
    const diam = cfg.radius * 2.05;
    crestMesh.scale.set(diam, 1, diam);
    crestMesh.renderOrder = 3;
    group.add(crestMesh);

    const ringMat = new THREE.MeshBasicMaterial({
      color: cfg.ringHex,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.position.y = 0.015;
    ringMesh.scale.setScalar(cfg.radius);
    ringMesh.renderOrder = 4;
    group.add(ringMesh);

    this.scene.add(group);

    const stamp: ActiveSumiStamp = {
      id: this.nextId++,
      stampId,
      config: cfg,
      x,
      z,
      age: 0,
      maxAge: cfg.crestDuration,
      radius: cfg.radius,
      buffedBoatIds: new Set<number>(),
      group,
      crestMesh,
      crestMat,
      ringMesh,
      ringMat,
    };

    this.stamps.push(stamp);
    return stamp;
  }

  public update(dt: number, boats: StampBoatSample[]): StampTriggerEvent[] {
    const triggers: StampTriggerEvent[] = [];

    for (let i = this.stamps.length - 1; i >= 0; i--) {
      const s = this.stamps[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.disposeStamp(s);
        this.stamps.splice(i, 1);
        continue;
      }

      // Stamp press-in (0..0.28s) + gentle breathing + graceful fade-out in final 1.6s
      const pressT = Math.min(1, s.age / 0.28);
      const pressEase = 1 + Math.sin(pressT * Math.PI) * 0.14;
      const remain = s.maxAge - s.age;
      const fade = remain < 1.6 ? Math.max(0, remain / 1.6) : 1.0;
      const breathe = 1 + Math.sin(s.age * 3.1 + s.id) * 0.035;

      const diam = s.radius * 2.05 * pressEase * breathe;
      s.crestMesh.scale.set(diam, 1, diam);
      s.crestMat.opacity = 0.94 * fade;
      s.crestMesh.rotation.y = Math.sin(s.age * 0.6 + s.id) * 0.08;

      const ringPulse = (s.age * 0.65) % 1;
      s.ringMesh.scale.setScalar(s.radius * (0.88 + ringPulse * 0.24));
      s.ringMat.opacity = (1 - ringPulse) * 0.56 * fade;

      // Check passing boats crossing the stamped crest
      for (let bIdx = 0; bIdx < boats.length; bIdx++) {
        const b = boats[bIdx];
        if (s.buffedBoatIds.has(b.id)) continue;
        const dist = Math.hypot(b.x - s.x, b.z - s.z);
        if (dist < s.radius + b.radius * 0.55) {
          s.buffedBoatIds.add(b.id);
          triggers.push({
            boatId: b.id,
            stampId: s.stampId,
            config: s.config,
            stampX: s.x,
            stampZ: s.z,
          });
        }
      }
    }

    return triggers;
  }

  private disposeStamp(s: ActiveSumiStamp): void {
    this.scene.remove(s.group);
    s.crestMat.dispose();
    s.ringMat.dispose();
  }

  public clear(): void {
    for (const s of this.stamps) {
      this.disposeStamp(s);
    }
    this.stamps.length = 0;
  }

  public dispose(): void {
    this.clear();
    this.textures.wind.dispose();
    this.textures.tortoise.dispose();
    this.textures.lotus.dispose();
    this.crestGeo.dispose();
    this.ringGeo.dispose();
  }
}
