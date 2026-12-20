import * as THREE from 'three';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  sizeStart: number;
  sizeEnd: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
  drag: number;
  /** Optional vortex orbit center for swirling whirlpool foam particles */
  vortexX?: number;
  vortexZ?: number;
  vortexDir?: number;
  /** Optional river current drift vector so sumi-e ink blooms & droplets carry softly downstream */
  flowX?: number;
  flowZ?: number;
  /** 0 = soft watercolor blot, 1 = crisp rotating origami diamond sparkle, 2 = slanted wind streak, 3 = organic watercolor ink-bleed bloom, 4 = feathered sumi-e watercolor droplet, 5 = sakura petal */
  shape: number;
  rot: number;
  rotSpeed: number;
}

interface OrigamiShard {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  age: number;
  maxAge: number;
  scaleStart: number;
  scaleEnd: number;
  gravity: number;
  drag: number;
}

interface SakuraPetal {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  flutterPhase: number;
  flutterFreq: number;
  flutterAmp: number;
  age: number;
  maxAge: number;
  scale: number;
}

interface WaterRipple {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  peakOpacity: number;
}

const MAX_PARTICLES = 3200;
const MAX_RIPPLES = 160;
const MAX_ORIGAMI_SHARDS = 240;
const MAX_SAKURA_PETALS = 220;

function createWatercolorBlotTexture(): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.48);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.98)');
  grad.addColorStop(0.52, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.74, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.88, 'rgba(255,255,255,0.32)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Creates a crisp 3D folded origami kite/diamond shard geometry that catches raking sunlight */
function createOrigamiShardGeometry(): THREE.BufferGeometry {
  const geo = new THREE.OctahedronGeometry(0.18, 0);
  geo.scale(0.62, 0.28, 1.55);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a gently cupped, notched 3D sakura cherry blossom petal geometry */
function createSakuraPetalGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.22);
  shape.bezierCurveTo(0.15, -0.14, 0.19, 0.06, 0.10, 0.21);
  shape.lineTo(0.0, 0.14); // characteristic sakura tip notch
  shape.lineTo(-0.10, 0.21);
  shape.bezierCurveTo(-0.19, 0.06, -0.15, -0.14, 0, -0.22);

  const geo = new THREE.ShapeGeometry(shape, 4);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    // Gentle paper-petal cup curvature so raking sunlight catches each tumbling petal
    const cupY = (px * px * 1.4 + pz * pz * 0.65) * 0.45;
    pos.setY(i, cupY);
  }
  geo.computeVertexNormals();
  return geo;
}

export class WatercolorParticles {
  private pool: Particle[] = [];
  private cursor = 0;
  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private shapes: Float32Array;
  private rots: Float32Array;
  private ageTs: Float32Array;
  private geometry: THREE.BufferGeometry;
  private pointsMaterial: THREE.ShaderMaterial;
  public readonly points: THREE.Points;

  private shards: OrigamiShard[] = [];
  private shardCursor = 0;
  private shardMesh: THREE.InstancedMesh;
  private shardDummy = new THREE.Object3D();

  private petals: SakuraPetal[] = [];
  private petalCursor = 0;
  private petalMesh: THREE.InstancedMesh;
  private petalDummy = new THREE.Object3D();

  private ripples: WaterRipple[] = [];
  private rippleCursor = 0;
  private rippleGeo: THREE.RingGeometry;
  private tmpColor = new THREE.Color();

  constructor(private readonly scene: THREE.Scene) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 1,
        sizeStart: 1,
        sizeEnd: 0,
        r: 1,
        g: 1,
        b: 1,
        gravity: 0,
        drag: 1,
        shape: 0,
        rot: 0,
        rotSpeed: 0,
      });
    }

    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.sizes = new Float32Array(MAX_PARTICLES);
    this.alphas = new Float32Array(MAX_PARTICLES);
    this.shapes = new Float32Array(MAX_PARTICLES);
    this.rots = new Float32Array(MAX_PARTICLES);
    this.ageTs = new Float32Array(MAX_PARTICLES);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute('aShape', new THREE.BufferAttribute(this.shapes, 1));
    this.geometry.setAttribute('aRot', new THREE.BufferAttribute(this.rots, 1));
    this.geometry.setAttribute('aAgeT', new THREE.BufferAttribute(this.ageTs, 1));

    const blotTex = createWatercolorBlotTexture();

    this.pointsMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: blotTex },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        attribute float aShape;
        attribute float aRot;
        attribute float aAgeT;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vShape;
        varying float vRot;
        varying float vAgeT;
        uniform float uPixelRatio;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vShape = aShape;
          vRot = aRot;
          vAgeT = aAgeT;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (276.0 / max(1.0, -mvPos.z));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vShape;
        varying float vRot;
        varying float vAgeT;
        void main() {
          float shapeAlpha = 1.0;
          vec3 col = vColor;
          vec2 uv = gl_PointCoord - 0.5;
          if (vShape > 4.5) {
            // Soft notched pink-and-white sakura cherry blossom petal
            float c = cos(vRot);
            float s = sin(vRot);
            vec2 p = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) * 2.15;
            // Tapered oval with a delicate sakura notch at +y
            float widthScale = mix(0.66, 0.92, clamp(p.y * 0.5 + 0.5, 0.0, 1.0));
            float ellipse = length(vec2(p.x / widthScale, p.y));
            float notch = smoothstep(0.18, 0.0, abs(p.x)) * smoothstep(0.45, 0.85, p.y);
            float d = ellipse + notch * 0.28;
            shapeAlpha = 1.0 - smoothstep(0.72, 0.98, d);
            // Watercolor blush gradient: rosy base fading to pale ivory-pink tips
            float grad = clamp(p.y * 0.52 + 0.48, 0.0, 1.0);
            col = mix(col * vec3(0.95, 0.72, 0.80), mix(col, vec3(1.0, 0.97, 0.98), 0.55), grad);
          } else if (vShape > 3.5) {
            // Feathered sumi-e watercolor splash droplet / elongated ink-wash wisp
            float c = cos(vRot);
            float s = sin(vRot);
            vec2 p = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) * 2.0;
            float ang = atan(p.y, p.x);
            float feather = sin(ang * 4.0 + vRot * 1.2) * 0.075 + cos(ang * 6.0 - vRot) * 0.045;
            // Slight directional teardrop elongation along local X
            vec2 q = vec2(p.x * 0.74, p.y * (1.18 + clamp(p.x * 0.28, -0.22, 0.35)));
            float r = length(q) + feather;
            float outer = 1.0 - smoothstep(0.56, 0.98, r);
            float rim = smoothstep(0.36, 0.72, r) * (1.0 - smoothstep(0.72, 0.98, r));
            float wash = (1.0 - smoothstep(0.0, 0.72, r)) * (0.86 - vAgeT * 0.26);
            shapeAlpha = outer * clamp(wash + rim * 0.62, 0.0, 1.0);
            col = mix(col * 1.12, col * 0.52, rim * 0.88);
          } else if (vShape > 2.5) {
            // Organic watercolor ink-bleed bloom with feathered multi-lobed perimeter & dark pigment backrun rim
            float ang = atan(uv.y, uv.x);
            float lobe = sin(ang * 3.0 + vRot) * 0.09 + cos(ang * 5.0 - vRot * 1.35) * 0.058 + sin(ang * 7.0 + vRot * 0.7) * 0.03;
            float r = length(uv) * 2.0 + lobe;
            float outerMask = 1.0 - smoothstep(0.74, 1.02, r);
            // Authentic watercolor capillary backrun: pigment pools along the spreading edge as the wash ages
            float rimBand = smoothstep(0.44, 0.76, r) * (1.0 - smoothstep(0.76, 1.0, r));
            float centerWash = (1.0 - smoothstep(0.0, 0.78, r)) * (0.82 - vAgeT * 0.24);
            shapeAlpha = outerMask * clamp(centerWash + rimBand * (0.72 + vAgeT * 0.26), 0.0, 1.0);
            // Deepen pigment saturation on the capillary rim and lighten slightly in the wet center
            col = mix(col * 1.08, col * 0.58, rimBand * 0.92);
          } else if (vShape > 1.5) {
            // Slanted paper-wind gust ribbon streak
            float rx = uv.x * 0.86 + uv.y * 0.5;
            float ry = -uv.x * 0.5 + uv.y * 0.86;
            float streak = smoothstep(0.48, 0.14, abs(rx)) * smoothstep(0.14, 0.02, abs(ry));
            shapeAlpha = streak;
          } else if (vShape > 0.5) {
            // Crisp rotating 4-point folded origami star/diamond sparkle with incandescent core
            float c = cos(vRot);
            float s = sin(vRot);
            vec2 rp = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c);
            vec2 p = abs(rp) * 2.0;
            float diamond = 1.0 - smoothstep(0.38, 0.82, p.x + p.y);
            float star = max(
              smoothstep(0.20, 0.025, p.x) * smoothstep(0.98, 0.12, p.y),
              smoothstep(0.20, 0.025, p.y) * smoothstep(0.98, 0.12, p.x)
            );
            float core = 1.0 - smoothstep(0.0, 0.30, length(p));
            shapeAlpha = max(diamond * 0.78, star);
            col = mix(col, vec3(1.0, 0.996, 0.96), clamp(star * 0.58 + core * 0.74, 0.0, 1.0));
          } else {
            shapeAlpha = texture2D(uMap, gl_PointCoord).a;
          }
          float alpha = shapeAlpha * vAlpha;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.points = new THREE.Points(this.geometry, this.pointsMaterial);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);

    // Pooled 3D folded origami shimmer shards (1 draw call for all 3D paper-craft particle trails!)
    const shardGeo = createOrigamiShardGeometry();
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x3b3220,
      emissiveIntensity: 0.42,
      roughness: 0.24,
      metalness: 0.38,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    this.shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, MAX_ORIGAMI_SHARDS);
    this.shardMesh.frustumCulled = false;
    this.shardMesh.renderOrder = 6;
    this.shardMesh.castShadow = false;
    this.shardMesh.receiveShadow = false;
    const initColor = new THREE.Color(0xfff9e2);
    this.shardDummy.position.set(0, -100, 0);
    this.shardDummy.scale.setScalar(0.0001);
    this.shardDummy.updateMatrix();
    for (let i = 0; i < MAX_ORIGAMI_SHARDS; i++) {
      this.shards.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        age: 0,
        maxAge: 1,
        scaleStart: 1,
        scaleEnd: 0,
        gravity: 0,
        drag: 1,
      });
      this.shardMesh.setMatrixAt(i, this.shardDummy.matrix);
      this.shardMesh.setColorAt(i, initColor);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
    scene.add(this.shardMesh);

    // Pooled 3D fluttering sakura cherry blossom petals (1 draw call for the whole valley!)
    const petalGeo = createSakuraPetalGeometry();
    const petalMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x5c2b3a,
      emissiveIntensity: 0.22,
      roughness: 0.48,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, MAX_SAKURA_PETALS);
    this.petalMesh.frustumCulled = false;
    this.petalMesh.renderOrder = 7;
    this.petalMesh.castShadow = false;
    this.petalMesh.receiveShadow = false;
    const initPetalColor = new THREE.Color(0xffd2df);
    this.petalDummy.position.set(0, -100, 0);
    this.petalDummy.scale.setScalar(0.0001);
    this.petalDummy.updateMatrix();
    for (let i = 0; i < MAX_SAKURA_PETALS; i++) {
      this.petals.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        flutterPhase: 0,
        flutterFreq: 3.5,
        flutterAmp: 1.0,
        age: 0,
        maxAge: 1,
        scale: 1,
      });
      this.petalMesh.setMatrixAt(i, this.petalDummy.matrix);
      this.petalMesh.setColorAt(i, initPetalColor);
    }
    this.petalMesh.instanceMatrix.needsUpdate = true;
    if (this.petalMesh.instanceColor) this.petalMesh.instanceColor.needsUpdate = true;
    scene.add(this.petalMesh);

    this.rippleGeo = new THREE.RingGeometry(0.76, 1.0, 32);
    this.rippleGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < MAX_RIPPLES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf4fafc,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.rippleGeo, mat);
      mesh.visible = false;
      mesh.position.y = 0.09;
      mesh.renderOrder = 3;
      scene.add(mesh);
      this.ripples.push({
        active: false,
        mesh,
        material: mat,
        age: 0,
        maxAge: 1,
        startScale: 0.4,
        endScale: 2.0,
        peakOpacity: 0.55,
      });
    }
  }

  setPixelRatio(dpr: number): void {
    this.pointsMaterial.uniforms.uPixelRatio.value = dpr;
  }

  private spawnOrigamiShard(cfg: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    maxAge: number;
    scaleStart: number;
    scaleEnd: number;
    color: number;
    gravity?: number;
    drag?: number;
  }): void {
    const idx = this.shardCursor;
    this.shardCursor = (this.shardCursor + 1) % MAX_ORIGAMI_SHARDS;
    const s = this.shards[idx];
    s.active = true;
    s.x = cfg.x;
    s.y = cfg.y;
    s.z = cfg.z;
    s.vx = cfg.vx;
    s.vy = cfg.vy;
    s.vz = cfg.vz;
    s.rx = Math.random() * Math.PI * 2;
    s.ry = Math.random() * Math.PI * 2;
    s.rz = Math.random() * Math.PI * 2;
    s.vrx = (Math.random() - 0.5) * 11.0;
    s.vry = (Math.random() - 0.5) * 12.0;
    s.vrz = (Math.random() - 0.5) * 9.0;
    s.age = 0;
    s.maxAge = cfg.maxAge;
    s.scaleStart = cfg.scaleStart;
    s.scaleEnd = cfg.scaleEnd;
    s.gravity = cfg.gravity ?? -0.65;
    s.drag = cfg.drag ?? 1.4;
    this.tmpColor.setHex(cfg.color);
    this.shardMesh.setColorAt(idx, this.tmpColor);
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
  }

  private spawnSakuraPetal(cfg: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    maxAge: number;
    scale: number;
    color: number;
  }): void {
    const idx = this.petalCursor;
    this.petalCursor = (this.petalCursor + 1) % MAX_SAKURA_PETALS;
    const pt = this.petals[idx];
    pt.active = true;
    pt.x = cfg.x;
    pt.y = cfg.y;
    pt.z = cfg.z;
    pt.vx = cfg.vx;
    pt.vy = cfg.vy;
    pt.vz = cfg.vz;
    pt.rx = Math.random() * Math.PI * 2;
    pt.ry = Math.random() * Math.PI * 2;
    pt.rz = Math.random() * Math.PI * 2;
    pt.vrx = (Math.random() - 0.5) * 4.8;
    pt.vry = (Math.random() - 0.5) * 5.2;
    pt.vrz = (Math.random() - 0.5) * 4.4;
    pt.flutterPhase = Math.random() * Math.PI * 2;
    pt.flutterFreq = 3.2 + Math.random() * 2.8;
    pt.flutterAmp = 0.75 + Math.random() * 1.15;
    pt.age = 0;
    pt.maxAge = cfg.maxAge;
    pt.scale = cfg.scale;
    this.tmpColor.setHex(cfg.color);
    this.petalMesh.setColorAt(idx, this.tmpColor);
    if (this.petalMesh.instanceColor) this.petalMesh.instanceColor.needsUpdate = true;
  }

  private spawnOne(cfg: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    maxAge: number;
    sizeStart: number;
    sizeEnd: number;
    color: number;
    gravity?: number;
    drag?: number;
    vortexX?: number;
    vortexZ?: number;
    vortexDir?: number;
    flowX?: number;
    flowZ?: number;
    shape?: number;
    rot?: number;
    rotSpeed?: number;
  }): void {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = cfg.x;
    p.y = cfg.y;
    p.z = cfg.z;
    p.vx = cfg.vx;
    p.vy = cfg.vy;
    p.vz = cfg.vz;
    p.age = 0;
    p.maxAge = cfg.maxAge;
    p.sizeStart = cfg.sizeStart;
    p.sizeEnd = cfg.sizeEnd;
    this.tmpColor.setHex(cfg.color);
    p.r = this.tmpColor.r;
    p.g = this.tmpColor.g;
    p.b = this.tmpColor.b;
    p.gravity = cfg.gravity ?? 0;
    p.drag = cfg.drag ?? 1.6;
    p.vortexX = cfg.vortexX;
    p.vortexZ = cfg.vortexZ;
    p.vortexDir = cfg.vortexDir;
    p.flowX = cfg.flowX;
    p.flowZ = cfg.flowZ;
    p.shape = cfg.shape ?? 0;
    p.rot = cfg.rot ?? Math.random() * Math.PI * 2;
    p.rotSpeed = cfg.rotSpeed ?? (cfg.shape === 1 ? (Math.random() - 0.5) * 4.2 : (Math.random() - 0.5) * 0.65);
  }

  emitRippleRing(
    x: number,
    z: number,
    startScale = 0.45,
    endScale = 2.1,
    color = 0xf4fafc,
    peakOpacity = 0.48,
    maxAge = 0.85,
  ): void {
    const r = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
    r.active = true;
    r.age = 0;
    r.maxAge = maxAge;
    r.startScale = startScale;
    r.endScale = endScale;
    r.peakOpacity = peakOpacity;
    r.material.color.setHex(color);
    r.material.opacity = 0;
    r.mesh.position.set(x, 0.092, z);
    r.mesh.scale.setScalar(startScale);
    r.mesh.visible = true;
  }

  emitInkBleed(x: number, y: number, z: number, count = 4): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.55 + Math.random() * 1.65;
      const colRoll = Math.random();
      const color = colRoll < 0.5 ? 0x132238 : colRoll < 0.82 ? 0x264b78 : 0x4c8ab5;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.42,
        y: y + Math.random() * 0.45,
        z: z + (Math.random() - 0.5) * 0.42,
        vx: Math.cos(ang) * spd,
        vy: 0.35 + Math.random() * 0.85,
        vz: Math.sin(ang) * spd,
        maxAge: 0.65 + Math.random() * 0.55,
        sizeStart: 0.55 + Math.random() * 0.42,
        sizeEnd: 1.7 + Math.random() * 0.75,
        color,
        gravity: -0.45,
        drag: 2.3,
      });
    }
  }

  emitInkBurst(x: number, y: number, z: number, count = 10, withRipple = true): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 2.4;
      const colRoll = Math.random();
      const color = colRoll < 0.45 ? 0x0f1d33 : colRoll < 0.78 ? 0x254d7a : 0x62a8d1;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.35,
        y: y + Math.random() * 0.55,
        z: z + (Math.random() - 0.5) * 0.35,
        vx: Math.cos(ang) * spd,
        vy: 0.9 + Math.random() * 1.6,
        vz: Math.sin(ang) * spd,
        maxAge: 0.75 + Math.random() * 0.55,
        sizeStart: 0.48 + Math.random() * 0.45,
        sizeEnd: 1.95 + Math.random() * 0.85,
        color,
        gravity: -1.8,
        drag: 2.1,
      });
    }
    if (withRipple) {
      this.emitRippleRing(x, z, 0.35, 1.85, 0x1a3559, 0.52, 0.7);
    }
  }

  /** Dramatic emergence splash + abyssal ink-bleed burst when a sea-monster tentacle rises */
  emitTentacleEmerge(x: number, z: number): void {
    for (let i = 0; i < 20; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.1;
      const isInk = i % 2 === 0;
      this.spawnOne({
        x: x + Math.cos(ang) * 0.45,
        y: 0.22,
        z: z + Math.sin(ang) * 0.45,
        vx: Math.cos(ang) * spd,
        vy: 2.4 + Math.random() * 3.2,
        vz: Math.sin(ang) * spd,
        maxAge: 0.65 + Math.random() * 0.4,
        sizeStart: isInk ? 0.62 : 0.52,
        sizeEnd: isInk ? 1.85 : 0.22,
        color: isInk ? 0x152238 : 0xeaf7fa,
        gravity: -6.8,
        drag: 1.5,
      });
    }
    this.emitRippleRing(x, z, 0.6, 3.6, 0x182b47, 0.68, 0.95);
    this.emitRippleRing(x, z, 0.4, 2.8, 0xf2fafc, 0.58, 0.75);
  }

  /** Sweeping whip-arc splash + ink spray when a tentacle slaps across the river or hits a boat */
  emitTentacleSlap(x: number, z: number, dirX: number, dirZ: number): void {
    const baseAng = Math.atan2(dirZ, dirX);
    for (let i = 0; i < 24; i++) {
      const spread = (Math.random() - 0.5) * 1.4;
      const ang = baseAng + spread;
      const spd = 2.6 + Math.random() * 4.4;
      const roll = Math.random();
      const color = roll < 0.45 ? 0x101e36 : roll < 0.75 ? 0x3b638f : 0xf4fafc;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.5,
        y: 0.45 + Math.random() * 0.55,
        z: z + (Math.random() - 0.5) * 0.5,
        vx: Math.cos(ang) * spd,
        vy: 1.8 + Math.random() * 3.0,
        vz: Math.sin(ang) * spd,
        maxAge: 0.55 + Math.random() * 0.42,
        sizeStart: 0.52 + Math.random() * 0.4,
        sizeEnd: 1.45,
        color,
        gravity: -6.4,
        drag: 1.7,
      });
    }
    this.emitRippleRing(x, z, 0.6, 4.1, 0x1b3358, 0.72, 0.9);
  }

  /** Origami lotus bomb explosion: rose/vermilion/gold paper petals, ink droplets, and concentric ripple waves */
  emitLotusExplosion(x: number, z: number, blastRadius = 5.8): void {
    const palette = [0xf5a8b8, 0xd94436, 0xf7c954, 0xfbf4e6, 0x1b3458];
    for (let i = 0; i < 38; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.4 + Math.random() * 5.2;
      const isPetal = i < 28;
      this.spawnOne({
        x: x + Math.cos(ang) * 0.3,
        y: 0.35 + Math.random() * 0.35,
        z: z + Math.sin(ang) * 0.3,
        vx: Math.cos(ang) * spd,
        vy: (isPetal ? 3.2 : 1.9) + Math.random() * 3.4,
        vz: Math.sin(ang) * spd,
        maxAge: 0.75 + Math.random() * 0.55,
        sizeStart: isPetal ? 0.62 + Math.random() * 0.32 : 0.48,
        sizeEnd: isPetal ? 0.28 : 1.7,
        color: palette[i % palette.length],
        gravity: isPetal ? -5.2 : -3.4,
        drag: isPetal ? 1.55 : 2.1,
      });
    }
    // Triple concentric expanding water ripple waves
    this.emitRippleRing(x, z, 0.5, blastRadius * 1.05, 0xf7c954, 0.78, 0.92);
    this.emitRippleRing(x, z, 0.4, blastRadius * 0.88, 0xf7f4ec, 0.74, 0.78);
    this.emitRippleRing(x, z, 0.3, blastRadius * 0.66, 0xd94436, 0.62, 0.65);
  }

  emitWhirlpoolFoam(wx: number, wz: number, outerRadius: number, dir: 1 | -1): void {
    const ang = Math.random() * Math.PI * 2;
    const rad = outerRadius * (0.32 + Math.random() * 0.64);
    const px = wx + Math.cos(ang) * rad;
    const pz = wz + Math.sin(ang) * rad;
    const tx = -Math.sin(ang) * dir;
    const tz = Math.cos(ang) * dir;
    const rx = -Math.cos(ang);
    const rz = -Math.sin(ang);

    const isInk = Math.random() < 0.32;
    this.spawnOne({
      x: px,
      y: 0.14 + Math.random() * 0.12,
      z: pz,
      vx: tx * 2.1 + rx * 0.9,
      vy: 0.08 + Math.random() * 0.18,
      vz: tz * 2.1 + rz * 0.9,
      maxAge: 0.75 + Math.random() * 0.45,
      sizeStart: isInk ? 0.38 : 0.44,
      sizeEnd: isInk ? 0.85 : 0.12,
      color: isInk ? 0x18304f : 0xf4fafc,
      gravity: -0.1,
      drag: 0.9,
      vortexX: wx,
      vortexZ: wz,
      vortexDir: dir,
    });
  }

  emitWake(
    x: number,
    z: number,
    vx: number,
    vz: number,
    boatRadius = 1.0,
    wakeScale = 1.0,
  ): void {
    const spd = Math.hypot(vx, vz) || 1;
    const fx = vx / spd;
    const fz = vz / spd;
    const rx = -fz;
    const rz = fx;
    const sternX = x - fx * (boatRadius * 0.76);
    const sternZ = z - fz * (boatRadius * 0.76);

    for (const side of [-1, 1]) {
      this.spawnOne({
        x: sternX + rx * side * (boatRadius * 0.34 * wakeScale) + (Math.random() - 0.5) * 0.14,
        y: 0.09,
        z: sternZ + rz * side * (boatRadius * 0.34 * wakeScale) + (Math.random() - 0.5) * 0.14,
        vx: -fx * (0.22 * wakeScale) + rx * side * ((0.42 + Math.random() * 0.25) * wakeScale),
        vy: 0.04,
        vz: -fz * (0.22 * wakeScale) + rz * side * ((0.42 + Math.random() * 0.25) * wakeScale),
        maxAge: (0.55 + Math.random() * 0.3) * (0.8 + wakeScale * 0.32),
        sizeStart: (0.32 + boatRadius * 0.1) * (0.78 + wakeScale * 0.25),
        sizeEnd: (1.05 + boatRadius * 0.26) * (0.78 + wakeScale * 0.32),
        color: 0xf4fafb,
        gravity: 0,
        drag: 2.0,
      });
    }
  }

  emitSplash(x: number, z: number, color = 0xe8f6fa, count = 16): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.9;
      this.spawnOne({
        x,
        y: 0.2,
        z,
        vx: Math.cos(ang) * spd,
        vy: 2.3 + Math.random() * 2.7,
        vz: Math.sin(ang) * spd,
        maxAge: 0.55 + Math.random() * 0.35,
        sizeStart: 0.52 + Math.random() * 0.35,
        sizeEnd: 0.15,
        color,
        gravity: -7.5,
        drag: 1.2,
      });
    }
    this.emitRippleRing(x, z, 0.5, 3.0, 0xf2f9fc, 0.65, 0.9);
  }

  emitHarborCelebration(x: number, z: number): void {
    const palette = [0xf7d16c, 0xf7f1e3, 0xd96b4e, 0x76c5c9];
    for (let i = 0; i < 26; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 3.2;
      this.spawnOne({
        x,
        y: 0.7,
        z,
        vx: Math.cos(ang) * spd,
        vy: 3.1 + Math.random() * 3.1,
        vz: Math.sin(ang) * spd,
        maxAge: 0.95 + Math.random() * 0.5,
        sizeStart: 0.65,
        sizeEnd: 0.18,
        color: palette[i % palette.length],
        gravity: -4.6,
        drag: 1.35,
      });
    }
    this.emitRippleRing(x, z, 0.6, 3.6, 0xf7d16c, 0.7, 1.0);
  }

  emitWaterfallMist(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    this.spawnOne({
      x: x + (Math.random() - 0.5) * 3.4,
      y: y + Math.random() * 0.4,
      z: z + (Math.random() - 0.5) * 3.4,
      vx: dirX * (0.8 + Math.random() * 1.2),
      vy: 0.9 + Math.random() * 1.1,
      vz: dirZ * (0.8 + Math.random() * 1.2),
      maxAge: 0.8 + Math.random() * 0.5,
      sizeStart: 0.9,
      sizeEnd: 2.5,
      color: 0xeef8fa,
      gravity: -0.6,
      drag: 1.8,
    });
  }

  /** Shimmering gold-leaf dust trailing behind rare Golden Paper Boats */
  emitGoldSparkle(x: number, y: number, z: number, count = 2): void {
    const palette = [0xffe47a, 0xffc83d, 0xfff7d6];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.25 + Math.random() * 0.75;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.9,
        y: y + 0.15 + Math.random() * 0.55,
        z: z + (Math.random() - 0.5) * 0.9,
        vx: Math.cos(ang) * spd,
        vy: 0.65 + Math.random() * 0.85,
        vz: Math.sin(ang) * spd,
        maxAge: 0.65 + Math.random() * 0.45,
        sizeStart: 0.42 + Math.random() * 0.28,
        sizeEnd: 0.08,
        color: palette[i % palette.length],
        gravity: -0.25,
        drag: 1.8,
      });
    }
  }

  /** Extra-lush golden harbor celebration when a Golden Paper Boat docks safely */
  emitGoldenHarborCelebration(x: number, z: number): void {
    const palette = [0xffe066, 0xffbe2e, 0xfff8dc, 0x76c5c9];
    for (let i = 0; i < 42; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.8 + Math.random() * 4.2;
      this.spawnOne({
        x,
        y: 0.75,
        z,
        vx: Math.cos(ang) * spd,
        vy: 3.4 + Math.random() * 3.8,
        vz: Math.sin(ang) * spd,
        maxAge: 1.05 + Math.random() * 0.55,
        sizeStart: 0.72,
        sizeEnd: 0.14,
        color: palette[i % palette.length],
        gravity: -4.2,
        drag: 1.25,
      });
    }
    this.emitRippleRing(x, z, 0.5, 4.6, 0xffd54f, 0.85, 1.1);
    this.emitRippleRing(x, z, 0.35, 3.4, 0xfff7d6, 0.75, 0.85);
  }

  /** Crystalline ink-and-gold burst when collecting a floating Ink Token */
  emitTokenPickup(x: number, z: number): void {
    const palette = [0x38a5c2, 0x1a3b68, 0xffd76a, 0xf7f4eb];
    for (let i = 0; i < 18; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.6;
      this.spawnOne({
        x,
        y: 0.55,
        z,
        vx: Math.cos(ang) * spd,
        vy: 1.8 + Math.random() * 2.2,
        vz: Math.sin(ang) * spd,
        maxAge: 0.65 + Math.random() * 0.35,
        sizeStart: 0.54,
        sizeEnd: 0.14,
        color: palette[i % palette.length],
        gravity: -3.2,
        drag: 1.7,
      });
    }
    this.emitRippleRing(x, z, 0.3, 2.5, 0x45b8d4, 0.72, 0.75);
  }

  /** Crisp origami paper-fold burst when transforming a boat into a Paper Plane or Shielded Vessel */
  emitOrigamiFoldBurst(x: number, y: number, z: number, mode: 'plane' | 'shield'): void {
    const palette =
      mode === 'plane'
        ? [0xfffbf0, 0x87d7eb, 0xffd86b, 0x2d7e92]
        : [0x6fd8f0, 0x24568c, 0xfff7e6, 0x42a8c4];
    for (let i = 0; i < 26; i++) {
      const ang = (i / 26) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 1.8 + Math.random() * 3.0;
      this.spawnOne({
        x: x + Math.cos(ang) * 0.25,
        y: y + 0.35 + Math.random() * 0.35,
        z: z + Math.sin(ang) * 0.25,
        vx: Math.cos(ang) * spd,
        vy: 1.4 + Math.random() * 2.4,
        vz: Math.sin(ang) * spd,
        maxAge: 0.6 + Math.random() * 0.35,
        sizeStart: 0.58,
        sizeEnd: 0.12,
        color: palette[i % palette.length],
        gravity: mode === 'plane' ? -1.8 : -2.6,
        drag: 1.65,
      });
    }
    this.emitRippleRing(
      x,
      z,
      0.45,
      3.4,
      mode === 'plane' ? 0xfff4d1 : 0x52c7e0,
      0.78,
      0.8,
    );
  }

  /**
   * Subtle visual cue showing whirlpool suction ripples & ink spray deflecting off an active ink wall.
   */
  emitWallVortexDeflect(hitX: number, hitZ: number, vortexX: number, vortexZ: number): void {
    const dx = hitX - vortexX;
    const dz = hitZ - vortexZ;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist;
    const nz = dz / dist;
    const tx = -nz;
    const tz = nx;

    this.emitRippleRing(hitX, hitZ, 0.24, 1.3, 0x2c6e9e, 0.54, 0.52);

    const palette = [0x152b4a, 0x2c6e9e, 0xd8eef7];
    for (let i = 0; i < 4; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const tangSpd = (0.85 + Math.random() * 1.15) * side;
      const outSpd = 0.25 + Math.random() * 0.55;
      this.spawnOne({
        x: hitX + tx * side * 0.14 + (Math.random() - 0.5) * 0.12,
        y: 0.18 + Math.random() * 0.25,
        z: hitZ + tz * side * 0.14 + (Math.random() - 0.5) * 0.12,
        vx: tx * tangSpd - nx * outSpd,
        vy: 0.45 + Math.random() * 0.55,
        vz: tz * tangSpd - nz * outSpd,
        maxAge: 0.36 + Math.random() * 0.22,
        sizeStart: i === 0 ? 0.34 : 0.3 + Math.random() * 0.18,
        sizeEnd: i === 0 ? 0.08 : 0.85,
        color: palette[i % palette.length],
        gravity: -1.4,
        drag: 2.2,
        shape: i === 0 ? 1 : 0,
      });
    }
  }

  /**
   * Trailing organic watercolor ink-bleed wakes curling outward behind speeding paper boats in the 3D river current.
   */
  emitInkBleedWake(
    x: number,
    z: number,
    vx: number,
    vz: number,
    boatRadius = 1.0,
    wakeScale = 1.0,
    speedFactor = 1.0,
    isStormBoosted = false,
  ): void {
    const spd = Math.hypot(vx, vz) || 1;
    const fx = vx / spd;
    const fz = vz / spd;
    const rx = -fz;
    const rz = fx;
    const sternX = x - fx * (boatRadius * 0.88);
    const sternZ = z - fz * (boatRadius * 0.88);
    const intensity = Math.min(2.1, Math.max(0.65, speedFactor));
    const inkPalette = isStormBoosted
      ? [0x0a1930, 0x16426e, 0x2d7aa6, 0x1c3a63]
      : [0x0f223d, 0x1c4873, 0x2e7299, 0x4391b0];

    // Twin indigo/cerulean organic watercolor ink-bleed plumes curling outward along the V-wake
    for (const side of [-1, 1]) {
      const col = inkPalette[Math.floor(Math.random() * inkPalette.length)];
      this.spawnOne({
        x: sternX + rx * side * (boatRadius * 0.36 * wakeScale) + (Math.random() - 0.5) * 0.14,
        y: 0.115,
        z: sternZ + rz * side * (boatRadius * 0.36 * wakeScale) + (Math.random() - 0.5) * 0.14,
        vx: -fx * (0.48 * intensity) + rx * side * ((0.66 + Math.random() * 0.38) * wakeScale * intensity),
        vy: 0.015,
        vz: -fz * (0.48 * intensity) + rz * side * ((0.66 + Math.random() * 0.38) * wakeScale * intensity),
        maxAge: (1.1 + Math.random() * 0.45) * (0.88 + wakeScale * 0.24),
        sizeStart: (0.5 + boatRadius * 0.18) * (0.88 + intensity * 0.22),
        sizeEnd: (2.1 + boatRadius * 0.56) * (0.92 + intensity * 0.26),
        color: col,
        gravity: 0,
        drag: 1.82,
        shape: 3,
        rotSpeed: side * (0.5 + Math.random() * 0.65),
      });
    }

    // Center calligraphic sumi-e keel ink-bleed ribbon blooming behind brisk & speeding boats
    if (speedFactor > 0.62 || isStormBoosted) {
      this.spawnOne({
        x: sternX - fx * 0.28 + (Math.random() - 0.5) * 0.16,
        y: 0.12,
        z: sternZ - fz * 0.28 + (Math.random() - 0.5) * 0.16,
        vx: -fx * (0.58 * intensity),
        vy: 0.02,
        vz: -fz * (0.58 * intensity),
        maxAge: 1.18 + Math.random() * 0.42,
        sizeStart: 0.56 + boatRadius * 0.18,
        sizeEnd: 2.42 + boatRadius * 0.5,
        color: isStormBoosted ? 0x09162b : 0x0f213d,
        gravity: 0,
        drag: 1.72,
        shape: 3,
      });
    }

    // Feathered turquoise-cerulean pigment halo & delicate seafoam dispersion when speeding rapidly
    if (speedFactor > 0.9 || isStormBoosted) {
      const side = Math.random() < 0.5 ? -1 : 1;
      this.spawnOne({
        x: sternX - fx * 0.44 + rx * side * (boatRadius * 0.3),
        y: 0.125,
        z: sternZ - fz * 0.44 + rz * side * (boatRadius * 0.3),
        vx: -fx * 0.36 + rx * side * (0.84 * wakeScale),
        vy: 0.025,
        vz: -fz * 0.36 + rz * side * (0.84 * wakeScale),
        maxAge: 0.92 + Math.random() * 0.32,
        sizeStart: 0.42,
        sizeEnd: 1.78,
        color: isStormBoosted ? 0x4ca2c4 : 0x56a8c7,
        gravity: 0,
        drag: 2.02,
        shape: 3,
      });
    }
  }

  /**
   * Sparkling 4-point origami diamond particle trail + tumbling 3D folded paper shards behind Paper Planes and fast/boosted vessels.
   */
  emitOrigamiSparkleTrail(
    x: number,
    y: number,
    z: number,
    vx: number,
    vz: number,
    mode: 'plane' | 'boost' | 'shield' | 'gold' = 'plane',
    count = 2,
  ): void {
    const spd = Math.hypot(vx, vz) || 1;
    const fx = vx / spd;
    const fz = vz / spd;
    const rx = -fz;
    const rz = fx;
    const palette =
      mode === 'plane'
        ? [0xfff9e2, 0xffd75e, 0x7ee3f7, 0xffffff]
        : mode === 'shield'
          ? [0x7ce6fa, 0xffffff, 0x45b8d4]
          : mode === 'gold'
            ? [0xffe47a, 0xffc83d, 0xffffff]
            : [0xfff9e6, 0x85daf0, 0xffdf80];

    for (let i = 0; i < count; i++) {
      const side = (Math.random() - 0.5) * (mode === 'plane' ? 1.85 : 1.25);
      const back = 0.38 + Math.random() * 0.74;
      this.spawnOne({
        x: x - fx * back + rx * side,
        y: y + (mode === 'plane' ? 0.16 + (Math.random() - 0.5) * 0.38 : 0.24 + Math.random() * 0.36),
        z: z - fz * back + rz * side,
        vx: -fx * (0.55 + Math.random() * 0.65) + rx * side * 0.54,
        vy: 0.34 + Math.random() * 0.58,
        vz: -fz * (0.55 + Math.random() * 0.65) + rz * side * 0.54,
        maxAge: mode === 'plane' ? 0.68 + Math.random() * 0.38 : 0.54 + Math.random() * 0.32,
        sizeStart: mode === 'plane' ? 0.78 + Math.random() * 0.34 : 0.56 + Math.random() * 0.26,
        sizeEnd: 0.12,
        color: palette[Math.floor(Math.random() * palette.length)],
        gravity: mode === 'plane' ? -0.14 : -0.35,
        drag: 1.55,
        shape: 1,
        rotSpeed: (Math.random() < 0.5 ? -1 : 1) * (3.2 + Math.random() * 3.8),
      });
    }

    // Crisp tumbling 3D folded origami foil shards catching raking sunlight
    const shardCount = mode === 'plane' ? 2 : 1;
    for (let i = 0; i < shardCount; i++) {
      const side = (Math.random() - 0.5) * (mode === 'plane' ? 1.5 : 0.95);
      const back = 0.45 + Math.random() * 0.65;
      this.spawnOrigamiShard({
        x: x - fx * back + rx * side,
        y: y + (mode === 'plane' ? 0.18 + (Math.random() - 0.5) * 0.3 : 0.28 + Math.random() * 0.28),
        z: z - fz * back + rz * side,
        vx: -fx * (0.7 + Math.random() * 0.7) + rx * side * 0.75,
        vy: mode === 'plane' ? 0.45 + Math.random() * 0.75 : 0.65 + Math.random() * 0.85,
        vz: -fz * (0.7 + Math.random() * 0.7) + rz * side * 0.75,
        maxAge: mode === 'plane' ? 0.74 + Math.random() * 0.35 : 0.58 + Math.random() * 0.28,
        scaleStart: mode === 'plane' ? 1.1 + Math.random() * 0.45 : 0.82 + Math.random() * 0.34,
        scaleEnd: 0.08,
        color: palette[Math.floor(Math.random() * palette.length)],
        gravity: mode === 'plane' ? -0.45 : -1.1,
        drag: 1.35,
      });
    }
  }

  /**
   * Gusting paper-craft wind streaks and airborne origami flecks sweeping across the valley during a Tempest Storm.
   */
  emitTempestWindGust(windDirX: number, windDirZ: number, intensity: number, count = 4): void {
    const len = Math.hypot(windDirX, windDirZ) || 1;
    const wx = windDirX / len;
    const wz = windDirZ / len;
    for (let i = 0; i < count; i++) {
      const isFleck = i % 3 === 0;
      const sx = (Math.random() - 0.5) * 42 - wx * 8;
      const sz = (Math.random() - 0.5) * 38 - wz * 8;
      const sy = isFleck ? 1.2 + Math.random() * 7.5 : 0.8 + Math.random() * 5.2;
      const spd = (11.5 + Math.random() * 7.5) * (0.65 + intensity * 0.6);
      this.spawnOne({
        x: sx,
        y: sy,
        z: sz,
        vx: wx * spd + (Math.random() - 0.5) * 2.2,
        vy: isFleck ? -0.8 + Math.random() * 1.4 : -1.1 - Math.random() * 1.0,
        vz: wz * spd + (Math.random() - 0.5) * 2.2,
        maxAge: isFleck ? 0.85 + Math.random() * 0.45 : 0.48 + Math.random() * 0.26,
        sizeStart: isFleck ? 0.44 + Math.random() * 0.25 : 1.15 + Math.random() * 0.65,
        sizeEnd: isFleck ? 0.16 : 0.4,
        color: isFleck ? (Math.random() < 0.5 ? 0xf7f1e3 : 0xb8d7e8) : 0xdcebf4,
        gravity: isFleck ? -0.9 : 0,
        drag: 0.45,
        shape: isFleck ? 1 : 2,
      });
    }
  }

  /** Sleek airy wingtip slipstream + sparkling origami star & 3D paper-shard trail behind gliding Paper Planes */
  emitPlaneTrail(x: number, y: number, z: number, vx: number, vz: number): void {
    const spd = Math.hypot(vx, vz) || 1;
    const fx = vx / spd;
    const fz = vz / spd;
    const rx = -fz;
    const rz = fx;
    for (const side of [-1, 1]) {
      this.spawnOne({
        x: x - fx * 0.65 + rx * side * 0.68,
        y: y + 0.18,
        z: z - fz * 0.65 + rz * side * 0.68,
        vx: -fx * 0.58 + rx * side * 0.26,
        vy: 0.06,
        vz: -fz * 0.58 + rz * side * 0.26,
        maxAge: 0.58 + Math.random() * 0.22,
        sizeStart: 0.46,
        sizeEnd: 0.08,
        color: side === 1 ? 0xfffdf2 : 0x8de0f5,
        gravity: 0,
        drag: 1.4,
        shape: 0,
      });
    }
    // Delicate water-surface ink-bleed draft stirred below low-gliding Paper Planes
    if (Math.random() < 0.55) {
      this.spawnOne({
        x: x - fx * 0.55 + (Math.random() - 0.5) * 0.35,
        y: 0.115,
        z: z - fz * 0.55 + (Math.random() - 0.5) * 0.35,
        vx: -fx * 0.42,
        vy: 0.01,
        vz: -fz * 0.42,
        maxAge: 0.78 + Math.random() * 0.26,
        sizeStart: 0.44,
        sizeEnd: 1.65,
        color: 0x265b84,
        gravity: 0,
        drag: 1.9,
        shape: 3,
      });
    }
    // Crisp airborne wind-glint streak at glide speed
    if (spd > 4.2 && Math.random() < 0.72) {
      this.spawnOne({
        x: x - fx * 0.85 + (Math.random() - 0.5) * 0.72,
        y: y + 0.22 + (Math.random() - 0.5) * 0.2,
        z: z - fz * 0.85 + (Math.random() - 0.5) * 0.72,
        vx: -fx * 1.45,
        vy: 0.04,
        vz: -fz * 1.45,
        maxAge: 0.38,
        sizeStart: 0.96,
        sizeEnd: 0.24,
        color: 0xfff8de,
        gravity: 0,
        drag: 1.15,
        shape: 2,
      });
    }
    this.emitOrigamiSparkleTrail(x, y, z, vx, vz, 'plane', 3);
  }

  /** Dramatic luminous ward-shatter burst when a Shielded Vessel absorbs a hazard hit */
  emitShieldBlock(x: number, y: number, z: number): void {
    const palette = [0x7ce6fa, 0x3b9ec2, 0xffffff, 0x1d4b7a];
    for (let i = 0; i < 30; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.4 + Math.random() * 4.2;
      this.spawnOne({
        x,
        y: y + 0.5,
        z,
        vx: Math.cos(ang) * spd,
        vy: 1.6 + Math.random() * 2.8,
        vz: Math.sin(ang) * spd,
        maxAge: 0.55 + Math.random() * 0.35,
        sizeStart: 0.64,
        sizeEnd: 0.14,
        color: palette[i % palette.length],
        gravity: -4.2,
        drag: 1.5,
        shape: i % 3 === 0 ? 1 : 0,
      });
    }
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const spd = 2.2 + Math.random() * 2.5;
      this.spawnOrigamiShard({
        x,
        y: y + 0.5,
        z,
        vx: Math.cos(ang) * spd,
        vy: 2.0 + Math.random() * 1.8,
        vz: Math.sin(ang) * spd,
        maxAge: 0.7 + Math.random() * 0.3,
        scaleStart: 1.2,
        scaleEnd: 0.1,
        color: palette[i % palette.length],
        gravity: -4.5,
        drag: 1.3,
      });
    }
    this.emitRippleRing(x, z, 0.5, 4.0, 0x7ce6fa, 0.85, 0.78);
  }

  /** Phase 1 Warning / Churn: dark ink-bleed ripples, bubbling water & crimson warning sparks at the river bend */
  emitKrakenWarningChurn(x: number, z: number, progress: number): void {
    const r = 1.6 + progress * 2.2;
    const ang = Math.random() * Math.PI * 2;
    const dist = Math.random() * r;
    const px = x + Math.cos(ang) * dist;
    const pz = z + Math.sin(ang) * dist;
    const isCrimson = Math.random() < 0.28 + progress * 0.22;
    this.spawnOne({
      x: px,
      y: 0.14,
      z: pz,
      vx: (Math.random() - 0.5) * 0.9,
      vy: 0.55 + Math.random() * 1.15,
      vz: (Math.random() - 0.5) * 0.9,
      maxAge: 0.65 + Math.random() * 0.35,
      sizeStart: isCrimson ? 0.5 : 0.68,
      sizeEnd: isCrimson ? 0.14 : 2.1,
      color: isCrimson ? 0xc93b2b : Math.random() < 0.65 ? 0x0b1629 : 0xeef8fa,
      gravity: isCrimson ? -1.4 : -2.6,
      drag: 1.7,
      shape: isCrimson ? 1 : 3,
    });
    if (Math.random() < 0.34) {
      this.emitRippleRing(
        x + (Math.random() - 0.5) * 1.6,
        z + (Math.random() - 0.5) * 1.6,
        0.7,
        3.6 + progress * 2.4,
        Math.random() < 0.45 ? 0xb8352a : 0x0e1d36,
        0.58 + progress * 0.2,
        0.95,
      );
    }
  }

  /** Phase 2 Emergence: massive abyssal ink-bleed plume, towering splash spray & tumbling origami shards */
  emitKrakenEmerge(x: number, z: number): void {
    const palette = [0x0b162b, 0x162d52, 0xc93b2b, 0xeef8fa];
    for (let i = 0; i < 42; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.2 + Math.random() * 5.2;
      const isInk = i % 3 !== 0;
      this.spawnOne({
        x: x + Math.cos(ang) * (0.8 + Math.random() * 1.4),
        y: 0.25 + Math.random() * 0.5,
        z: z + Math.sin(ang) * (0.8 + Math.random() * 1.4),
        vx: Math.cos(ang) * spd,
        vy: 3.2 + Math.random() * 4.4,
        vz: Math.sin(ang) * spd,
        maxAge: 0.85 + Math.random() * 0.55,
        sizeStart: isInk ? 0.82 : 0.62,
        sizeEnd: isInk ? 2.65 : 0.25,
        color: palette[i % palette.length],
        gravity: -6.4,
        drag: 1.45,
        shape: isInk ? 3 : 0,
      });
    }
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 2.6 + Math.random() * 3.8;
      this.spawnOrigamiShard({
        x: x + Math.cos(ang) * 1.2,
        y: 0.6 + Math.random() * 1.2,
        z: z + Math.sin(ang) * 1.2,
        vx: Math.cos(ang) * spd,
        vy: 3.4 + Math.random() * 2.8,
        vz: Math.sin(ang) * spd,
        maxAge: 0.85 + Math.random() * 0.35,
        scaleStart: 1.45,
        scaleEnd: 0.14,
        color: i % 3 === 0 ? 0xd94534 : i % 2 === 0 ? 0x182e52 : 0xf4ecdc,
        gravity: -5.4,
        drag: 1.25,
      });
    }
    this.emitRippleRing(x, z, 1.0, 6.8, 0x0e1d36, 0.82, 1.15);
    this.emitRippleRing(x, z, 0.8, 5.4, 0xc93b2b, 0.68, 0.95);
    this.emitRippleRing(x, z, 0.6, 4.4, 0xf2fafc, 0.72, 0.82);
  }

  /** Crisp paper-slam splash, ink-bleed burst & origami shards when an Ink Wall blocks a sweeping Kraken tentacle */
  emitKrakenWallBlock(x: number, z: number, nx: number, nz: number): void {
    const baseAng = Math.atan2(nz, nx);
    const palette = [0x0c1a33, 0x26568a, 0x76d6ed, 0xf7f1e3, 0xd94534];
    for (let i = 0; i < 28; i++) {
      const ang = baseAng + (Math.random() - 0.5) * 1.8;
      const spd = 2.4 + Math.random() * 4.6;
      const shape = i % 4 === 0 ? 1 : i % 2 === 0 ? 3 : 0;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.45,
        y: 0.45 + Math.random() * 0.65,
        z: z + (Math.random() - 0.5) * 0.45,
        vx: Math.cos(ang) * spd,
        vy: 2.0 + Math.random() * 3.4,
        vz: Math.sin(ang) * spd,
        maxAge: 0.62 + Math.random() * 0.38,
        sizeStart: shape === 1 ? 0.62 : 0.66,
        sizeEnd: shape === 3 ? 2.15 : 0.16,
        color: palette[i % palette.length],
        gravity: -5.2,
        drag: 1.6,
        shape,
      });
    }
    for (let i = 0; i < 10; i++) {
      const ang = baseAng + (Math.random() - 0.5) * 2.1;
      const spd = 2.5 + Math.random() * 3.4;
      this.spawnOrigamiShard({
        x,
        y: 0.65 + Math.random() * 0.45,
        z,
        vx: Math.cos(ang) * spd,
        vy: 2.6 + Math.random() * 2.4,
        vz: Math.sin(ang) * spd,
        maxAge: 0.72 + Math.random() * 0.3,
        scaleStart: 1.25,
        scaleEnd: 0.12,
        color: i % 2 === 0 ? 0x7ce6fa : 0x162d52,
        gravity: -5.0,
        drag: 1.35,
      });
    }
    this.emitRippleRing(x, z, 0.5, 4.4, 0x52c7e0, 0.85, 0.85);
    this.emitRippleRing(x, z, 0.35, 3.2, 0x0f213d, 0.72, 0.72);
  }

  /** Churning ink-foam spray kicked up along the water by a sweeping Kraken tentacle */
  emitKrakenSweepSplash(x: number, z: number, dirX: number, dirZ: number): void {
    const baseAng = Math.atan2(dirZ, dirX);
    for (let i = 0; i < 4; i++) {
      const ang = baseAng + (Math.random() - 0.5) * 1.1;
      const spd = 1.4 + Math.random() * 2.8;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.55,
        y: 0.22 + Math.random() * 0.28,
        z: z + (Math.random() - 0.5) * 0.55,
        vx: Math.cos(ang) * spd,
        vy: 1.2 + Math.random() * 1.9,
        vz: Math.sin(ang) * spd,
        maxAge: 0.52 + Math.random() * 0.32,
        sizeStart: 0.52,
        sizeEnd: i % 2 === 0 ? 1.65 : 0.2,
        color: i % 2 === 0 ? 0x10203a : 0xeef8fa,
        gravity: -4.8,
        drag: 1.75,
        shape: i % 2 === 0 ? 3 : 0,
      });
    }
  }

  /** Phase 3 Submerge: heavy splash & lingering dark watercolor ink-bleed cloud as the Kraken sinks */
  emitKrakenSubmerge(x: number, z: number): void {
    for (let i = 0; i < 36; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.8;
      const isCloud = i < 24;
      this.spawnOne({
        x: x + Math.cos(ang) * (0.6 + Math.random() * 1.8),
        y: isCloud ? 0.16 : 0.35,
        z: z + Math.sin(ang) * (0.6 + Math.random() * 1.8),
        vx: Math.cos(ang) * spd,
        vy: isCloud ? 0.18 + Math.random() * 0.45 : 2.2 + Math.random() * 2.8,
        vz: Math.sin(ang) * spd,
        maxAge: isCloud ? 1.35 + Math.random() * 0.65 : 0.72 + Math.random() * 0.35,
        sizeStart: isCloud ? 0.95 : 0.55,
        sizeEnd: isCloud ? 3.2 : 0.2,
        color: isCloud ? (i % 3 === 0 ? 0x0b1629 : 0x1a3357) : 0xf2fafc,
        gravity: isCloud ? 0 : -5.8,
        drag: isCloud ? 1.6 : 1.5,
        shape: isCloud ? 3 : 0,
      });
    }
    this.emitRippleRing(x, z, 0.8, 6.2, 0x0e1d36, 0.78, 1.2);
    this.emitRippleRing(x, z, 0.5, 4.6, 0xf2fafc, 0.64, 0.95);
  }

  /** Soft ivory-gold origami feather puffs & water ripple when the Origami Swan guides a drifting boat */
  emitSwanFeatherPuff(x: number, y: number, z: number): void {
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + Math.random() * 0.35;
      const spd = 1.1 + Math.random() * 2.2;
      const isGold = i % 3 === 0;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.45,
        y: y + 0.2 + Math.random() * 0.25,
        z: z + (Math.random() - 0.5) * 0.45,
        vx: Math.cos(ang) * spd,
        vy: 1.3 + Math.random() * 1.4,
        vz: Math.sin(ang) * spd,
        maxAge: 0.65 + Math.random() * 0.35,
        sizeStart: isGold ? 0.34 : 0.42,
        sizeEnd: 0.08,
        color: isGold ? 0xffe07a : 0xfdf9f0,
        gravity: -1.4,
        drag: 2.1,
        shape: isGold ? 2 : 1,
        rotSpeed: (Math.random() - 0.5) * 6.5,
      });
    }
    this.emitRippleRing(x, z, 0.35, 2.4, 0xfff0be, 0.58, 0.72);
  }

  /** Warm ink-gold lantern sparks & expanding water aura ring when a Paper Shrine is inked */
  emitShrineActivate(
    shrineX: number,
    shrineZ: number,
    auraX: number,
    auraZ: number,
    kind: 'reinforced' | 'speed',
  ): void {
    const accentColor = kind === 'reinforced' ? 0x62d4ff : 0xffbe42;
    for (let i = 0; i < 18; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.6;
      const isGold = i % 2 === 0;
      this.spawnOne({
        x: shrineX + (Math.random() - 0.5) * 0.7,
        y: 1.65 + Math.random() * 0.8,
        z: shrineZ + (Math.random() - 0.5) * 0.7,
        vx: Math.cos(ang) * spd * 0.7,
        vy: 1.5 + Math.random() * 1.9,
        vz: Math.sin(ang) * spd * 0.7,
        maxAge: 0.75 + Math.random() * 0.4,
        sizeStart: 0.42,
        sizeEnd: 0.08,
        color: isGold ? 0xffd54f : accentColor,
        gravity: -1.2,
        drag: 1.8,
        shape: 2,
      });
    }
    this.emitRippleRing(auraX, auraZ, 0.6, 3.6, accentColor, 0.76, 0.85);
    this.emitRippleRing(auraX, auraZ, 0.3, 2.4, 0xffe484, 0.68, 0.65);
  }

  /** Crisp origami paper-fold & gold/azure or amber sparkle burst when a boat upgrades at a shrine */
  emitShrineUpgradeBurst(x: number, y: number, z: number, kind: 'reinforced' | 'speed'): void {
    const primary = kind === 'reinforced' ? 0x56d0ff : 0xffc03d;
    const secondary = kind === 'reinforced' ? 0x224c7a : 0xfdf7e7;
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 1.8 + Math.random() * 3.0;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.4,
        y: y + 0.25,
        z: z + (Math.random() - 0.5) * 0.4,
        vx: Math.cos(ang) * spd,
        vy: 1.6 + Math.random() * 2.0,
        vz: Math.sin(ang) * spd,
        maxAge: 0.62 + Math.random() * 0.34,
        sizeStart: 0.44,
        sizeEnd: 0.08,
        color: i % 3 === 0 ? 0xffe484 : i % 2 === 0 ? primary : secondary,
        gravity: -2.8,
        drag: 1.9,
        shape: i % 2 === 0 ? 2 : 1,
        rotSpeed: (Math.random() - 0.5) * 8.0,
      });
    }
    this.emitRippleRing(x, z, 0.4, 3.0, primary, 0.72, 0.78);
  }

  /** Warm amber/peach glowing lantern sparks, gentle paper flutter & water ripples when a lantern float is collected */
  emitLanternCollect(x: number, y: number, z: number): void {
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 1.4 + Math.random() * 2.8;
      const palette = i % 3 === 0 ? 0xffe49e : i % 3 === 1 ? 0xffa84c : 0xfff5e0;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.45,
        y: y + 0.28 + Math.random() * 0.35,
        z: z + (Math.random() - 0.5) * 0.45,
        vx: Math.cos(ang) * spd,
        vy: 1.5 + Math.random() * 2.1,
        vz: Math.sin(ang) * spd,
        maxAge: 0.72 + Math.random() * 0.38,
        sizeStart: i % 2 === 0 ? 0.46 : 0.34,
        sizeEnd: 0.08,
        color: palette,
        gravity: -1.8,
        drag: 1.9,
        shape: i % 3 === 0 ? 1 : 0,
        rotSpeed: (Math.random() - 0.5) * 7.5,
      });
    }
    this.emitRippleRing(x, z, 0.45, 3.4, 0xffcc70, 0.78, 0.85);
    this.emitRippleRing(x, z, 0.25, 2.2, 0xfff4d4, 0.66, 0.62);
  }

  /**
   * Painterly sumi-e ink wash trail & feathered watercolor droplets emitted while drawing an ink wall.
   */
  emitSumiInkDrawTrail(
    x: number,
    z: number,
    strokeDirX: number,
    strokeDirZ: number,
    flowX: number,
    flowZ: number,
  ): void {
    const sLen = Math.hypot(strokeDirX, strokeDirZ) || 1;
    const sx = strokeDirX / sLen;
    const sz = strokeDirZ / sLen;
    const px = -sz;
    const pz = sx;
    const strokeAng = Math.atan2(sz, sx);
    const sumiPalette = [0x0c192e, 0x162d4d, 0x244c75, 0x3b769e];

    // 1. Soft expanding sumi-e ink bloom along the water surface carrying softly with the river current
    for (let i = 0; i < 3; i++) {
      const side = i === 0 ? 0 : i === 1 ? -1 : 1;
      const spread = side * (0.24 + Math.random() * 0.28);
      this.spawnOne({
        x: x + px * spread + (Math.random() - 0.5) * 0.2,
        y: 0.115 + Math.random() * 0.04,
        z: z + pz * spread + (Math.random() - 0.5) * 0.2,
        vx: px * side * (0.38 + Math.random() * 0.35) + flowX * 0.28,
        vy: 0.02 + Math.random() * 0.04,
        vz: pz * side * (0.38 + Math.random() * 0.35) + flowZ * 0.28,
        maxAge: 1.05 + Math.random() * 0.55,
        sizeStart: 0.56 + Math.random() * 0.34,
        sizeEnd: 2.35 + Math.random() * 0.95,
        color: sumiPalette[Math.floor(Math.random() * sumiPalette.length)],
        gravity: 0,
        drag: 1.9,
        flowX: flowX * 0.45,
        flowZ: flowZ * 0.45,
        shape: 3,
        rotSpeed: (Math.random() - 0.5) * 0.65,
      });
    }

    // 2. Feathered sumi-e brush splash droplets flicking off the wet calligraphy stroke
    for (let i = 0; i < 4; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const spd = 0.9 + Math.random() * 1.9;
      const isMist = i === 3;
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.3,
        y: 0.22 + Math.random() * 0.36,
        z: z + (Math.random() - 0.5) * 0.3,
        vx: (px * side * 0.78 - sx * 0.42) * spd + flowX * 0.2,
        vy: 0.65 + Math.random() * 1.25,
        vz: (pz * side * 0.78 - sz * 0.42) * spd + flowZ * 0.2,
        maxAge: 0.58 + Math.random() * 0.38,
        sizeStart: isMist ? 0.38 : 0.44 + Math.random() * 0.28,
        sizeEnd: isMist ? 1.1 : 1.38 + Math.random() * 0.45,
        color: isMist ? 0xd8eef7 : sumiPalette[i % 3],
        gravity: -2.2,
        drag: 2.2,
        flowX: flowX * 0.25,
        flowZ: flowZ * 0.25,
        shape: isMist ? 0 : 4,
        rot: strokeAng + (Math.random() - 0.5) * 0.9,
        rotSpeed: (Math.random() - 0.5) * 1.4,
      });
    }
  }

  /**
   * Ambient current-driven sumi-e ink wash ribbons & watercolor spray bleeding off active ink walls
   * as rushing river water curls around them.
   */
  emitSumiInkWallTrail(
    x: number,
    z: number,
    flowX: number,
    flowZ: number,
    wallDirX: number,
    wallDirZ: number,
    intensity = 1.0,
  ): void {
    const fSpd = Math.hypot(flowX, flowZ) || 1;
    const fx = flowX / fSpd;
    const fz = flowZ / fSpd;
    const flowAng = Math.atan2(fz, fx);
    const sumiPalette = [0x0f203b, 0x1c3e68, 0x2f6894, 0x4b93b8];

    // Soft feathered sumi-e wash bloom peeling downstream off the ink wall
    this.spawnOne({
      x: x + fx * 0.24 + (Math.random() - 0.5) * 0.24,
      y: 0.13,
      z: z + fz * 0.24 + (Math.random() - 0.5) * 0.24,
      vx: flowX * (0.52 + Math.random() * 0.26) + wallDirX * (Math.random() - 0.5) * 0.45,
      vy: 0.018,
      vz: flowZ * (0.52 + Math.random() * 0.26) + wallDirZ * (Math.random() - 0.5) * 0.45,
      maxAge: 1.35 + Math.random() * 0.55,
      sizeStart: 0.72 * intensity,
      sizeEnd: (2.75 + Math.random() * 0.85) * intensity,
      color: sumiPalette[Math.floor(Math.random() * sumiPalette.length)],
      gravity: 0,
      drag: 1.45,
      flowX: flowX * 0.62,
      flowZ: flowZ * 0.62,
      shape: 3,
      rotSpeed: (Math.random() - 0.5) * 0.55,
    });

    // Occasional watercolor foam & feathered sumi-e droplet where rushing water meets the wall face
    if (Math.random() < 0.74 * intensity) {
      const isFoam = Math.random() < 0.42;
      this.spawnOne({
        x: x - fx * 0.16 + (Math.random() - 0.5) * 0.26,
        y: 0.18 + Math.random() * 0.24,
        z: z - fz * 0.16 + (Math.random() - 0.5) * 0.26,
        vx: -fx * (0.45 + Math.random() * 0.75) + wallDirX * (Math.random() - 0.5) * 1.15,
        vy: 0.52 + Math.random() * 0.92,
        vz: -fz * (0.45 + Math.random() * 0.75) + wallDirZ * (Math.random() - 0.5) * 1.15,
        maxAge: 0.65 + Math.random() * 0.38,
        sizeStart: isFoam ? 0.42 : 0.54,
        sizeEnd: isFoam ? 1.18 : 1.68,
        color: isFoam ? 0xeaf7fb : 0x102442,
        gravity: -1.9,
        drag: 1.9,
        flowX: flowX * 0.38,
        flowZ: flowZ * 0.38,
        shape: isFoam ? 0 : 4,
        rot: flowAng + (Math.random() - 0.5) * 0.8,
      });
    }
  }

  /**
   * Lush painterly sumi-e ink-wash & watercolor dispersion splash when an ink wall deflects a boat, mine, or wave.
   */
  emitSumiWatercolorSplash(
    x: number,
    z: number,
    normalX: number,
    normalZ: number,
    flowX: number,
    flowZ: number,
    strength = 1.0,
    accentColor?: number,
  ): void {
    const str = Math.max(0.55, Math.min(1.65, strength));
    const nLen = Math.hypot(normalX, normalZ) || 1;
    const nx = normalX / nLen;
    const nz = normalZ / nLen;
    const baseAng = Math.atan2(nz, nx);
    const inkPalette = [0x09162b, 0x153257, 0x265e88, 0x5ca9c7];

    // 1. Expanding surface sumi-e watercolor ink-bleed blooms drifting in the current
    const bloomCount = Math.round(5 + str * 2.5);
    for (let i = 0; i < bloomCount; i++) {
      const ang = baseAng + (Math.random() - 0.5) * 2.2;
      const spd = (0.85 + Math.random() * 1.75) * str;
      this.spawnOne({
        x: x + nx * 0.18 + (Math.random() - 0.5) * 0.3,
        y: 0.13,
        z: z + nz * 0.18 + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(ang) * spd + flowX * 0.38,
        vy: 0.02,
        vz: Math.sin(ang) * spd + flowZ * 0.38,
        maxAge: 1.2 + Math.random() * 0.6,
        sizeStart: (0.72 + Math.random() * 0.34) * str,
        sizeEnd: (2.85 + Math.random() * 0.95) * str,
        color: i === 0 && accentColor ? accentColor : inkPalette[i % inkPalette.length],
        gravity: 0,
        drag: 1.7,
        flowX: flowX * 0.55,
        flowZ: flowZ * 0.55,
        shape: 3,
        rotSpeed: (Math.random() - 0.5) * 0.8,
      });
    }

    // 2. Arcing feathered sumi-e droplets & bright watercolor spray droplets
    const dropCount = Math.round(8 + str * 5);
    for (let i = 0; i < dropCount; i++) {
      const ang = baseAng + (Math.random() - 0.5) * 1.95;
      const spd = (1.7 + Math.random() * 3.2) * str;
      const isWaterFoam = i % 3 === 0;
      const col = isWaterFoam
        ? 0xf0fafd
        : i % 5 === 0 && accentColor
          ? accentColor
          : inkPalette[i % inkPalette.length];
      this.spawnOne({
        x: x + (Math.random() - 0.5) * 0.25,
        y: 0.26 + Math.random() * 0.4,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(ang) * spd + flowX * 0.22,
        vy: (1.5 + Math.random() * 2.2) * str,
        vz: Math.sin(ang) * spd + flowZ * 0.22,
        maxAge: 0.58 + Math.random() * 0.4,
        sizeStart: (isWaterFoam ? 0.48 : 0.6 + Math.random() * 0.3) * str,
        sizeEnd: (isWaterFoam ? 0.22 : 1.65) * str,
        color: col,
        gravity: -5.4,
        drag: 1.7,
        flowX: flowX * 0.28,
        flowZ: flowZ * 0.28,
        shape: isWaterFoam ? 0 : 4,
        rot: ang,
        rotSpeed: (Math.random() - 0.5) * 2.2,
      });
    }

    // 3. Concentric watercolor dispersion ripple rings
    this.emitRippleRing(x, z, 0.32, 2.25 * str, accentColor ?? 0x1c4a75, 0.64, 0.72);
    this.emitRippleRing(x, z, 0.22, 1.6 * str, 0xeef9fc, 0.52, 0.55);
  }

  /**
   * Gentle cherry blossom petal gale: tumbling 3D pink-and-white sakura petals,
   * billboarded blossom petals, and gossamer diagonal breeze ribbons sweeping across the 3D river valley.
   */
  emitSakuraGaleBurst(windDirX: number, windDirZ: number, intensity: number, count = 4): void {
    const len = Math.hypot(windDirX, windDirZ) || 1;
    const wx = windDirX / len;
    const wz = windDirZ / len;
    const petalPalette = [0xf59ab4, 0xffbdd0, 0xffe4ec, 0xfff6f9, 0xe87b9c];

    // 1. Tumbling 3D cupped sakura petals catching raking valley sunlight
    for (let i = 0; i < count; i++) {
      const sx = (Math.random() - 0.5) * 44 - wx * 12;
      const sz = (Math.random() - 0.5) * 40 - wz * 12;
      const sy = 1.6 + Math.random() * 8.5;
      const spd = (5.4 + Math.random() * 3.8) * (0.65 + intensity * 0.55);
      this.spawnSakuraPetal({
        x: sx,
        y: sy,
        z: sz,
        vx: wx * spd + (Math.random() - 0.5) * 1.4,
        vy: -(0.55 + Math.random() * 0.75),
        vz: wz * spd + (Math.random() - 0.5) * 1.4,
        maxAge: 2.8 + Math.random() * 1.6,
        scale: 1.35 + Math.random() * 0.95,
        color: petalPalette[Math.floor(Math.random() * petalPalette.length)],
      });
    }

    // 2. Soft billboarded sakura petals & translucent pale-blush diagonal wind streaks
    const billCount = Math.max(1, Math.ceil(count * 0.85));
    for (let i = 0; i < billCount; i++) {
      const isWindRibbon = i % 3 === 0;
      const sx = (Math.random() - 0.5) * 44 - wx * 10;
      const sz = (Math.random() - 0.5) * 40 - wz * 10;
      const sy = isWindRibbon ? 1.2 + Math.random() * 5.2 : 1.0 + Math.random() * 7.8;
      const spd = isWindRibbon
        ? (9.5 + Math.random() * 4.5) * (0.7 + intensity * 0.45)
        : (4.8 + Math.random() * 3.4) * (0.65 + intensity * 0.5);
      this.spawnOne({
        x: sx,
        y: sy,
        z: sz,
        vx: wx * spd + (Math.random() - 0.5) * 1.2,
        vy: isWindRibbon ? -0.35 : -(0.45 + Math.random() * 0.55),
        vz: wz * spd + (Math.random() - 0.5) * 1.2,
        maxAge: isWindRibbon ? 0.68 + Math.random() * 0.3 : 2.2 + Math.random() * 1.1,
        sizeStart: isWindRibbon ? 1.55 + Math.random() * 0.65 : 0.66 + Math.random() * 0.34,
        sizeEnd: isWindRibbon ? 0.42 : 0.46 + Math.random() * 0.22,
        color: isWindRibbon ? 0xffdce6 : petalPalette[Math.floor(Math.random() * petalPalette.length)],
        gravity: isWindRibbon ? 0 : -0.18,
        drag: isWindRibbon ? 0.4 : 0.28,
        shape: isWindRibbon ? 2 : 5,
        rotSpeed: isWindRibbon ? 0 : (Math.random() - 0.5) * 3.6,
      });
    }
  }

  update(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i];
      if (!p.active) {
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }

      if (p.vortexX !== undefined && p.vortexZ !== undefined && p.vortexDir !== undefined) {
        const dx = p.vortexX - p.x;
        const dz = p.vortexZ - p.z;
        const dist = Math.hypot(dx, dz) || 0.01;
        const rx = dx / dist;
        const rz = dz / dist;
        const tx = -rz * p.vortexDir;
        const tz = rx * p.vortexDir;
        p.vx += (rx * 3.2 + tx * 4.5) * dt;
        p.vz += (rz * 3.2 + tz * 4.5) * dt;
      }

      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy += p.gravity * dt;
      const driftX = p.flowX ?? 0;
      const driftZ = p.flowZ ?? 0;
      p.x += (p.vx + driftX) * dt;
      p.y += p.vy * dt;
      p.z += (p.vz + driftZ) * dt;
      p.rot += p.rotSpeed * dt;

      const t = p.age / p.maxAge;
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.colors[i * 3] = p.r;
      this.colors[i * 3 + 1] = p.g;
      this.colors[i * 3 + 2] = p.b;
      this.sizes[i] = p.sizeStart + (p.sizeEnd - p.sizeStart) * t;
      this.shapes[i] = p.shape;
      this.rots[i] = p.rot;
      this.ageTs[i] = t;
      const twinkle = p.shape === 1 ? 0.68 + 0.32 * Math.sin(p.age * 30.0 + i * 1.7) : 1.0;
      const peakAlpha = p.shape === 3 ? 0.9 : p.shape === 4 ? 0.88 : p.shape === 5 ? 0.92 : 0.94;
      this.alphas[i] = Math.sin(Math.min(1, t * 4.0) * Math.PI * 0.5) * (1 - t) * peakAlpha * twinkle;
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aShape as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aRot as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAgeT as THREE.BufferAttribute).needsUpdate = true;

    // Update 3D tumbling origami shimmer shards
    let shardsChanged = false;
    for (let i = 0; i < MAX_ORIGAMI_SHARDS; i++) {
      const s = this.shards[i];
      if (!s.active) continue;
      shardsChanged = true;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        this.shardDummy.position.set(0, -100, 0);
        this.shardDummy.scale.setScalar(0.0001);
        this.shardDummy.updateMatrix();
        this.shardMesh.setMatrixAt(i, this.shardDummy.matrix);
        continue;
      }
      const damp = Math.exp(-s.drag * dt);
      s.vx *= damp;
      s.vz *= damp;
      s.vy += s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.vrx * dt;
      s.ry += s.vry * dt;
      s.rz += s.vrz * dt;

      const t = s.age / s.maxAge;
      const popIn = Math.min(1, t * 5.5);
      const fadeOut = 1 - t * t;
      const sc = (s.scaleStart + (s.scaleEnd - s.scaleStart) * t) * popIn * fadeOut;
      this.shardDummy.position.set(s.x, s.y, s.z);
      this.shardDummy.rotation.set(s.rx, s.ry, s.rz);
      this.shardDummy.scale.setScalar(Math.max(0.001, sc));
      this.shardDummy.updateMatrix();
      this.shardMesh.setMatrixAt(i, this.shardDummy.matrix);
    }
    if (shardsChanged) {
      this.shardMesh.instanceMatrix.needsUpdate = true;
    }

    // Update 3D fluttering sakura cherry blossom petals
    let petalsChanged = false;
    for (let i = 0; i < MAX_SAKURA_PETALS; i++) {
      const pt = this.petals[i];
      if (!pt.active) continue;
      petalsChanged = true;
      pt.age += dt;
      if (pt.age >= pt.maxAge || pt.y < 0.08) {
        pt.active = false;
        this.petalDummy.position.set(0, -100, 0);
        this.petalDummy.scale.setScalar(0.0001);
        this.petalDummy.updateMatrix();
        this.petalMesh.setMatrixAt(i, this.petalDummy.matrix);
        continue;
      }
      pt.flutterPhase += dt * pt.flutterFreq;
      const flutter = Math.sin(pt.flutterPhase) * pt.flutterAmp;
      const lift = Math.cos(pt.flutterPhase * 1.3) * 0.45;
      pt.x += (pt.vx + flutter * 0.55) * dt;
      pt.y += (pt.vy + lift) * dt;
      pt.z += (pt.vz - flutter * 0.45) * dt;
      pt.rx += (pt.vrx + flutter * 0.8) * dt;
      pt.ry += pt.vry * dt;
      pt.rz += (pt.vrz + Math.cos(pt.flutterPhase) * 1.1) * dt;

      const t = pt.age / pt.maxAge;
      const fadeIn = Math.min(1, t * 5.0);
      const fadeOut = Math.min(1, (1 - t) * 4.5);
      const sc = pt.scale * fadeIn * fadeOut;
      this.petalDummy.position.set(pt.x, pt.y, pt.z);
      this.petalDummy.rotation.set(pt.rx, pt.ry, pt.rz);
      this.petalDummy.scale.setScalar(Math.max(0.001, sc));
      this.petalDummy.updateMatrix();
      this.petalMesh.setMatrixAt(i, this.petalDummy.matrix);
    }
    if (petalsChanged) {
      this.petalMesh.instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < MAX_RIPPLES; i++) {
      const r = this.ripples[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.age / r.maxAge;
      const easeOut = 1 - Math.pow(1 - t, 2.2);
      const s = r.startScale + (r.endScale - r.startScale) * easeOut;
      r.mesh.scale.setScalar(s);
      const fadeIn = Math.min(1, t * 5.0);
      const fadeOut = 1 - t;
      r.material.opacity = fadeIn * fadeOut * r.peakOpacity;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.pointsMaterial.dispose();
    this.shardMesh.geometry.dispose();
    (this.shardMesh.material as THREE.Material).dispose();
    this.scene.remove(this.shardMesh);
    this.petalMesh.geometry.dispose();
    (this.petalMesh.material as THREE.Material).dispose();
    this.scene.remove(this.petalMesh);
    this.rippleGeo.dispose();
    for (const r of this.ripples) {
      this.scene.remove(r.mesh);
      r.material.dispose();
    }
  }
}
