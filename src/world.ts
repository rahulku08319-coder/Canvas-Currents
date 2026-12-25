import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LevelConfig, getLevelConfig } from './levels';
import {
  HARBORS,
  LotusBombDef,
  RockDef,
  TentacleSpot,
  WATERFALLS,
  WORLD_HALF_D,
  WORLD_HALF_W,
  WhirlpoolDef,
  getRiverSignedDistance,
  getTerrainHeight,
} from './river';
import {
  InkWallPBRSet,
  WaterDetailMaps,
  applyOrigamiRimShader,
  createColdPressPaperTerrainPBR,
  createInkWallPBR,
  createOrigamiWashiPBR,
  createWaterDetailMaps,
} from './textures';
import { BoatKind, BoatSkin, TidePhaseConfig } from './types';

export interface LoadedModels {
  boats: Record<BoatKind, THREE.Group>;
  paperPlane: THREE.Group;
  harbor: THREE.Group;
  rock: THREE.Group;
  tentacle: THREE.Group;
  lotusBomb: THREE.Group;
  krakenHead: THREE.Group;
}

export interface PaperTextures {
  origamiColor: THREE.Texture;
  origamiNormal: THREE.Texture;
  origamiRoughness: THREE.Texture;
}

export type TentacleState = 'submerged' | 'telegraph' | 'emerging' | 'slapping' | 'submerging';

export interface TentacleRuntime {
  spot: TentacleSpot;
  group: THREE.Group;
  meshRoot: THREE.Group;
  warningRing: THREE.Mesh;
  shadowDisc: THREE.Mesh;
  timer: number;
  cycleDuration: number;
  state: TentacleState;
  prevState: TentacleState;
  strikeAngle: number;
  slapSweepDir: 1 | -1;
  slapTriggeredThisCycle: boolean;
}

export interface LotusBombRuntime {
  def: LotusBombDef;
  group: THREE.Group;
  modelRoot: THREE.Group;
  coreMaterials: THREE.MeshStandardMaterial[];
  armRing: THREE.Mesh;
  waveRing: THREE.Mesh;
  state: 'idle' | 'arming' | 'exploded';
  armTimer: number;
  respawnTimer: number;
  waveAge: number;
  bobPhase: number;
}

export interface WhirlpoolVisual {
  def: WhirlpoolDef;
  group: THREE.Group;
  funnel: THREE.Mesh;
  outerRing: THREE.Mesh;
  midRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  spiralRibbons: THREE.Group;
  coreDisk: THREE.Mesh;
  direction: 1 | -1;
  phase: number;
}

export interface WorldUpdateEvents {
  tentacleEmerges: Array<{ x: number; z: number }>;
  tentacleSlaps: Array<{ x: number; z: number; dirX: number; dirZ: number }>;
  lotusExplosions: LotusBombRuntime[];
}

interface TreeSwayItem {
  group: THREE.Group;
  phase: number;
  amp: number;
}

interface WaterShockwave {
  active: boolean;
  x: number;
  z: number;
  age: number;
  maxAge: number;
  maxRadius: number;
}

const MAX_SHADER_WHIRLPOOLS = 4;
const MAX_SHADER_SHADOWS = 4;
const MAX_SHADER_SHOCKWAVES = 4;
const LOTUS_ARM_DURATION = 0.92;

export class WatercolorWorld {
  public models!: LoadedModels;
  public paperTextures!: PaperTextures;
  public inkWallTextures!: InkWallPBRSet;
  public waterMaterial!: THREE.ShaderMaterial;
  public waterPlaneMesh!: THREE.Mesh;
  public activeRocks: RockDef[] = [];
  public activeWhirlpools: WhirlpoolDef[] = [];
  public tentacles: TentacleRuntime[] = [];
  public lotusBombs: LotusBombRuntime[] = [];
  public whirlpoolVisuals: WhirlpoolVisual[] = [];
  public waterfallRibbons: THREE.Mesh[] = [];
  public harborBeacons: THREE.Mesh[] = [];
  public harborLights: THREE.PointLight[] = [];
  public harborBeams: THREE.Group[] = [];
  public tidePulse = 0;
  public tideWarn = 0;

  private levelHazardsRoot = new THREE.Group();
  private spiralTex!: THREE.CanvasTexture;
  private waterDetailMaps!: WaterDetailMaps;
  private waterfallMaterials: THREE.ShaderMaterial[] = [];
  private dustMotesMaterial: THREE.ShaderMaterial | null = null;
  private explosionFlashLight: THREE.PointLight;
  private explosionFlashAge = 0;

  private origamiTrees: TreeSwayItem[] = [];
  private currentTint = new THREE.Color(0x3b8ea5);
  private targetTint = new THREE.Color(0x3b8ea5);
  private chapterTint = new THREE.Color(0x3b8ea5);
  private stormTint = new THREE.Color(0x1f3a59);
  private blendedTint = new THREE.Color(0x3b8ea5);
  private currentFlowVec = new THREE.Vector2(0, 1);
  private targetFlowVec = new THREE.Vector2(0, 1);

  // 3D Paper-Craft Tempest Rain Streaks
  private stormIntensity = 0;
  private stormWindX = 0.6;
  private stormWindZ = 0.8;
  private rainMesh: THREE.InstancedMesh | null = null;
  private rainMat: THREE.MeshBasicMaterial | null = null;
  private rainDrops: Array<{ x: number; y: number; z: number; speed: number; len: number; spin: number }> = [];
  private rainDummy = new THREE.Object3D();

  private shockwaves: WaterShockwave[] = Array.from({ length: MAX_SHADER_SHOCKWAVES }, () => ({
    active: false,
    x: 999,
    z: 999,
    age: 0,
    maxAge: 0.95,
    maxRadius: 6.0,
  }));
  private shockwaveCursor = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.scene.add(this.levelHazardsRoot);
    this.explosionFlashLight = new THREE.PointLight(0xffaa44, 0, 22, 1.8);
    this.explosionFlashLight.position.set(0, 2.2, 0);
    this.scene.add(this.explosionFlashLight);
  }

  /**
   * Adds razor-sharp origami paper-fold crease outlines to every mesh in `root`
   * using EdgesGeometry so 3D paper-craft silhouettes pop with crisp fidelity.
   */
  private addOrigamiCreaseLines(
    root: THREE.Object3D,
    thresholdAngle = 20,
    color = 0x1b2e47,
    opacity = 0.34,
  ): void {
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
      // Remove any previously attached crease lines before re-adding
      for (let i = mesh.children.length - 1; i >= 0; i--) {
        if (mesh.children[i].userData.isCreaseLine) {
          mesh.remove(mesh.children[i]);
        }
      }
      const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
      const lines = new THREE.LineSegments(edgesGeo, lineMat);
      lines.userData.isCreaseLine = true;
      lines.scale.setScalar(1.004);
      mesh.add(lines);
    }
  }

  async init(maxAnisotropy: number, renderer?: THREE.WebGLRenderer): Promise<void> {
    if (renderer) {
      this.setupStudioEnvironment(renderer);
    }

    const texLoader = new THREE.TextureLoader();
    const gltfLoader = new GLTFLoader();

    const loadTex = async (path: string, isColor: boolean, repeat = 1): Promise<THREE.Texture> => {
      const tex = await texLoader.loadAsync(path);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat, repeat);
      tex.anisotropy = maxAnisotropy;
      if (isColor) {
        tex.colorSpace = THREE.SRGBColorSpace;
      }
      return tex;
    };

    // High-resolution procedural PBR sets for crisp cold-press paper, washi origami, water normals/caustics, and wet ink
    const terrainPBR = createColdPressPaperTerrainPBR(maxAnisotropy, 7);
    const washiPBR = createOrigamiWashiPBR(maxAnisotropy, 2.2);
    this.waterDetailMaps = createWaterDetailMaps(maxAnisotropy);
    this.inkWallTextures = createInkWallPBR(maxAnisotropy);

    const [
      riverColor,
      skiffGltf,
      sloopGltf,
      galleonGltf,
      planeGltf,
      harborGltf,
      rockGltf,
      tentacleGltf,
      lotusGltf,
      krakenHeadGltf,
    ] = await Promise.all([
      loadTex('assets/textures/watercolor_river.webp', true, 4),
      gltfLoader.loadAsync('assets/models/boat_skiff.glb'),
      gltfLoader.loadAsync('assets/models/boat_sloop.glb'),
      gltfLoader.loadAsync('assets/models/boat_galleon.glb'),
      gltfLoader.loadAsync('assets/models/paper_plane.glb'),
      gltfLoader.loadAsync('assets/models/harbor_dock.glb'),
      gltfLoader.loadAsync('assets/models/paper_rock.glb'),
      gltfLoader.loadAsync('assets/models/tentacle.glb'),
      gltfLoader.loadAsync('assets/models/lotus_bomb.glb'),
      gltfLoader.loadAsync('assets/models/origami_kraken_head.glb'),
    ]);

    this.paperTextures = {
      origamiColor: washiPBR.color,
      origamiNormal: washiPBR.normal,
      origamiRoughness: washiPBR.roughness,
    };

    const normalizeModel = (root: THREE.Group, targetHeight?: number): THREE.Group => {
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      box.getSize(size);
      const center = new THREE.Vector3();
      box.getCenter(center);

      const wrapper = new THREE.Group();
      root.position.set(-center.x, -box.min.y, -center.z);
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      wrapper.add(root);
      if (targetHeight && size.y > 0.001) {
        const s = targetHeight / size.y;
        wrapper.scale.setScalar(s);
      }
      return wrapper;
    };

    // Unmistakable silhouette scale differences between nimble Skiff, balanced Sloop, and towering Galleon
    this.models = {
      boats: {
        skiff: normalizeModel(skiffGltf.scene, 1.28),
        sloop: normalizeModel(sloopGltf.scene, 1.82),
        galleon: normalizeModel(galleonGltf.scene, 2.75),
      },
      paperPlane: normalizeModel(planeGltf.scene, 0.92),
      harbor: normalizeModel(harborGltf.scene, 4.6),
      rock: normalizeModel(rockGltf.scene, 2.2),
      tentacle: normalizeModel(tentacleGltf.scene, 4.9),
      lotusBomb: normalizeModel(lotusGltf.scene, 1.15),
      krakenHead: normalizeModel(krakenHeadGltf.scene, 5.4),
    };

    this.spiralTex = this.createSpiralTexture();

    this.buildTerrain(terrainPBR.color, terrainPBR.normal, terrainPBR.roughness);
    this.buildWatercolorRiver(riverColor);
    this.buildHarbors();
    this.buildWaterfalls();
    this.buildOrigamiTrees();
    this.buildSunlitMotes();
    this.buildPaperRain();

    // Initialize Level 1 hazard layout immediately for title showcase
    this.applyLevelLayout(getLevelConfig(1));
  }

  private setupStudioEnvironment(renderer: THREE.WebGLRenderer): void {
    const w = 1024;
    const h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#6bb0e0');
    grad.addColorStop(0.24, '#e6f2fa');
    grad.addColorStop(0.46, '#fdf6e6');
    grad.addColorStop(0.56, '#f5e1bf');
    grad.addColorStop(0.74, '#6b9496');
    grad.addColorStop(1.0, '#183347');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Crisp warm key sun specular lobe for metallic golden boats & glossy ink walls
    const sunGrad = ctx.createRadialGradient(w * 0.68, h * 0.24, 6, w * 0.68, h * 0.24, 165);
    sunGrad.addColorStop(0.0, 'rgba(255, 255, 248, 1.0)');
    sunGrad.addColorStop(0.25, 'rgba(255, 240, 200, 0.78)');
    sunGrad.addColorStop(1.0, 'rgba(255, 232, 186, 0.0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle cool cerulean rim reflection lobe opposite the sun
    const rimGrad = ctx.createRadialGradient(w * 0.22, h * 0.34, 8, w * 0.22, h * 0.34, 190);
    rimGrad.addColorStop(0.0, 'rgba(176, 226, 250, 0.55)');
    rimGrad.addColorStop(1.0, 'rgba(136, 198, 230, 0.0)');
    ctx.fillStyle = rimGrad;
    ctx.fillRect(0, 0, w, h);

    const envTex = new THREE.CanvasTexture(canvas);
    envTex.mapping = THREE.EquirectangularReflectionMapping;
    envTex.colorSpace = THREE.SRGBColorSpace;

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(envTex);
    this.scene.environment = envRT.texture;
    this.scene.environmentIntensity = 0.58;
    envTex.dispose();
    pmrem.dispose();
  }

  private buildTerrain(
    colorMap: THREE.Texture,
    normalMap: THREE.Texture,
    roughnessMap: THREE.Texture,
  ): void {
    const segX = 192;
    const segZ = 192;
    const width = WORLD_HALF_W * 3.6;
    const depth = WORLD_HALF_D * 2.6;

    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const archivalSand = new THREE.Color(0xf6ecd8);
    const warmOchre = new THREE.Color(0xe5cfa9);
    const celadonSlope = new THREE.Color(0xc5d6bc);
    const sageMeadow = new THREE.Color(0xa6bf9f);
    const cypressRidge = new THREE.Color(0x88a48b);
    const bankCrevice = new THREE.Color(0x63594a);
    const terraceCrevice = new THREE.Color(0x6d7c6a);
    const riverbedColor = new THREE.Color(0x1b465e);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const rawH = getTerrainHeight(x, z);
      // Subtle paper-cut terrace contour micro-relief on upper hillsides
      const sdf = getRiverSignedDistance(x, z);
      const terrace =
        sdf > 2.4
          ? Math.sin(rawH * 3.4) * 0.058 * Math.min(1, (sdf - 2.4) / 3.0)
          : 0;
      const h = rawH + terrace;
      pos.setY(i, h);

      // Multi-scale painterly watercolor pigment wash variation
      const washA = Math.sin(x * 0.16 + z * 0.13) * 0.5 + 0.5;
      const washB = Math.cos(x * 0.31 - z * 0.24 + 1.2) * 0.5 + 0.5;
      const wash = washA * 0.65 + washB * 0.35;

      if (sdf < 0.0) {
        const depthDark = Math.min(1, -sdf / 3.8);
        const bankUnderAO = Math.max(0, 1 - (-sdf) / 1.1) * 0.22;
        tmp.copy(riverbedColor).multiplyScalar(0.92 - depthDark * 0.30 - bankUnderAO);
      } else if (sdf < 1.85) {
        const t = sdf / 1.85;
        // Grounded archival cream & ochre shoreline with rich contact ambient occlusion at carved bank lip
        tmp.copy(archivalSand).lerp(warmOchre, wash * 0.44).lerp(celadonSlope, Math.pow(t, 1.32) * 0.58);
        // Deep contact AO along the wet waterline crease & sculpted riverbank wall
        const waterCreaseAO = Math.exp(-t * 4.2) * 0.34;
        const slopeShadowAO = Math.sin(t * Math.PI) * 0.14;
        tmp.lerp(bankCrevice, waterCreaseAO + slopeShadowAO);
      } else {
        const elevT = Math.min(1, Math.max(0, (h - 0.7) / 4.2));
        tmp
          .copy(celadonSlope)
          .lerp(sageMeadow, wash * 0.50 + elevT * 0.26)
          .lerp(cypressRidge, Math.max(0, elevT - 0.36) * 0.74);
        // Crisp sunlit paper ridge highlight on terrace crests + recessed AO in terrace folds
        if (terrace > 0.014) {
          tmp.lerp(archivalSand, 0.22);
        } else if (terrace < -0.012) {
          tmp.lerp(terraceCrevice, Math.min(0.28, (-terrace - 0.012) * 4.5));
        }
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: colorMap,
      normalMap,
      normalScale: new THREE.Vector2(1.08, 1.08),
      roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
      vertexColors: true,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.scene.add(mesh);
  }

  private buildWatercolorRiver(riverTex: THREE.Texture): void {
    const segX = 192;
    const segZ = 192;
    const width = WORLD_HALF_W * 2.25;
    const depth = WORLD_HALF_D * 2.25;

    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const sdfs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      sdfs[i] = getRiverSignedDistance(pos.getX(i), pos.getZ(i));
    }
    geo.setAttribute('aSdf', new THREE.BufferAttribute(sdfs, 1));

    const wpUniforms = Array.from({ length: MAX_SHADER_WHIRLPOOLS }, () => new THREE.Vector4(999, 999, 1, 1));
    const shadowUniforms = Array.from({ length: MAX_SHADER_SHADOWS }, () => new THREE.Vector4(999, 999, 1, 0));
    const shockUniforms = Array.from({ length: MAX_SHADER_SHOCKWAVES }, () => new THREE.Vector4(999, 999, 0.1, 0));

    this.waterMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRiverMap: { value: riverTex },
        uWaterNormal: { value: this.waterDetailMaps.normalMap },
        uCausticMap: { value: this.waterDetailMaps.causticMap },
        uTint: { value: this.currentTint.clone() },
        uFlowDir: { value: this.currentFlowVec.clone() },
        uTidePulse: { value: 0 },
        uTideWarn: { value: 0 },
        uStorm: { value: 0 },
        uWhirlpools: { value: wpUniforms },
        uTentacleShadows: { value: shadowUniforms },
        uShockwaves: { value: shockUniforms },
        uKrakenShadow: { value: new THREE.Vector4(999, 999, 1, 0) },
        uSunDir: { value: new THREE.Vector3(24, 21, 13).normalize() },
      },
      vertexShader: /* glsl */ `
        attribute float aSdf;
        varying vec2 vWorldPos;
        varying vec3 vWorldPos3;
        varying vec2 vUv;
        varying float vSdf;
        varying float vWaveH;
        uniform float uTime;
        uniform vec2 uFlowDir;
        uniform float uStorm;
        uniform vec4 uWhirlpools[4];
        uniform vec4 uShockwaves[4];

        void main() {
          vUv = uv;
          vSdf = aSdf;
          vec3 p = position;

          float chopMul = 1.0 + uStorm * 0.72;
          float along = dot(p.xz, uFlowDir);
          float across = dot(p.xz, vec2(-uFlowDir.y, uFlowDir.x));
          float w1 = sin(along * 0.64 - uTime * (2.55 + uStorm * 1.1) + cos(across * 0.45) * 0.9) * 0.062 * chopMul;
          float w2 = cos(p.x * 0.88 + p.z * 0.7 + uTime * 2.15) * 0.04 * chopMul;
          float w3 = sin(p.x * 1.72 - p.z * 1.44 + uTime * 3.35) * 0.02 * chopMul;
          float wave = (w1 + w2 + w3) * smoothstep(0.3, -1.2, aSdf);

          // 3D funnel depression around each swirling whirlpool
          float dip = 0.0;
          for (int i = 0; i < 4; i++) {
            vec2 d = p.xz - uWhirlpools[i].xy;
            float dist = length(d);
            float r = uWhirlpools[i].z;
            if (dist < r) {
              float t = 1.0 - dist / r;
              dip -= t * t * 0.62;
            }
          }

          // 3D physical shockwave crest from exploding origami lotus bombs
          float shockLift = 0.0;
          for (int i = 0; i < 4; i++) {
            float strength = uShockwaves[i].w;
            if (strength > 0.01) {
              float dist = length(p.xz - uShockwaves[i].xy);
              float ringDist = abs(dist - uShockwaves[i].z);
              float band = exp(-ringDist * ringDist * 1.65);
              shockLift += band * strength * 0.48;
            }
          }

          p.y += wave + dip + shockLift;
          vWaveH = wave + shockLift;
          vec4 worldPos4 = modelMatrix * vec4(p, 1.0);
          vWorldPos = worldPos4.xz;
          vWorldPos3 = worldPos4.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos4;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uRiverMap;
        uniform sampler2D uWaterNormal;
        uniform sampler2D uCausticMap;
        uniform vec3 uTint;
        uniform vec2 uFlowDir;
        uniform float uTidePulse;
        uniform float uTideWarn;
        uniform float uStorm;
        uniform vec4 uWhirlpools[4];
        uniform vec4 uTentacleShadows[4];
        uniform vec4 uShockwaves[4];
        uniform vec4 uKrakenShadow;
        uniform vec3 uSunDir;
        varying vec2 vWorldPos;
        varying vec3 vWorldPos3;
        varying vec2 vUv;
        varying float vSdf;
        varying float vWaveH;

        void main() {
          if (vSdf > 0.42) discard;

          vec3 V = normalize(cameraPosition - vWorldPos3);
          float rawDepth = max(0.0, -vSdf);
          float depthT = clamp(rawDepth / 4.4, 0.0, 1.0);

          vec2 flow = uFlowDir * uTime * (0.105 + uStorm * 0.035);

          // Triple-layer scrolling 1024px high-frequency water capillary normal map for crisp 8K liquid ripples
          vec2 nUv1 = vWorldPos * 0.145 - flow * 1.38;
          vec2 nUv2 = vWorldPos * 0.265 - flow * 0.90 + vec2(0.41, 0.27);
          vec2 nUv3 = vWorldPos * 0.480 - flow * 1.85 + vec2(0.19, 0.73);
          vec3 nMap1 = texture2D(uWaterNormal, nUv1).xyz * 2.0 - 1.0;
          vec3 nMap2 = texture2D(uWaterNormal, nUv2).xyz * 2.0 - 1.0;
          vec3 nMap3 = texture2D(uWaterNormal, nUv3).xyz * 2.0 - 1.0;
          vec2 microPerturb = (nMap1.xy * 0.46 + nMap2.xy * 0.34 + nMap3.xy * 0.20) * (0.46 + uStorm * 0.18);

          // View-angle parallax refraction offset into the submerged watercolor riverbed
          vec2 refractParallax = -V.xz * (0.10 + depthT * 0.38) + microPerturb * 0.16;
          vec2 uv1 = (vWorldPos + refractParallax * 1.45) * 0.075 - flow;
          vec2 uv2 = (vWorldPos - refractParallax * 1.15) * 0.128 - flow * 1.55 + vec2(0.37, 0.61);

          vec3 tex1 = texture2D(uRiverMap, uv1).rgb;
          vec3 tex2 = texture2D(uRiverMap, uv2).rgb;
          vec3 wash = mix(tex1, tex2, 0.48);

          // Physical Beer-Lambert exponential optical depth absorption over warm parchment riverbed:
          // Red attenuates fastest, then green, leaving crystal jade shallows -> cerulean -> deep Prussian ink
          vec3 riverbedCol = mix(vec3(0.84, 0.87, 0.78), wash * vec3(1.18, 1.24, 1.16), 0.55);
          vec3 absorption = exp(-rawDepth * vec3(0.56, 0.22, 0.12));
          vec3 deepVolume = uTint * vec3(0.30, 0.44, 0.62);
          vec3 midVolume = uTint * vec3(0.96, 1.12, 1.14);
          vec3 volumeScatter = mix(midVolume, deepVolume, smoothstep(0.32, 1.0, depthT));
          vec3 baseWater = mix(volumeScatter, riverbedCol * mix(vec3(0.58, 0.94, 0.90), uTint * 1.25, 0.35), absorption * 0.82);
          vec3 col = mix(baseWater, wash * (uTint * 1.44), 0.36);

          // Deeper bank-edge contact ambient occlusion so the river sits richly inside carved paper cliffs
          float bankAO = smoothstep(-1.18, 0.04, vSdf) * (1.0 - smoothstep(0.04, 0.28, vSdf));
          col *= (1.0 - bankAO * 0.30);

          // Multi-layered procedural refracted Voronoi caustics (3 overlapping layers + RGB chromatic dispersion)
          vec2 warp = vec2(
            sin(vWorldPos.y * 0.48 + uTime * 0.96),
            cos(vWorldPos.x * 0.44 - uTime * 0.82)
          ) * 0.14;
          vec2 refractedPos = vWorldPos + refractParallax * 2.25;
          vec2 cUv1 = refractedPos * 0.112 - flow * 1.14 + warp;
          vec2 cUv2 = refractedPos * 0.188 - flow * 0.72 + vec2(0.53, 0.29) - warp * 0.84;
          vec2 cUv3 = refractedPos * 0.315 - flow * 1.52 + vec2(0.17, 0.64) + warp * 0.52;

          // R channel holds coarse caustic web, G channel holds fine micro-filament caustic web
          vec2 cSample1 = texture2D(uCausticMap, cUv1).rg;
          vec2 cSample2 = texture2D(uCausticMap, cUv2).rg;
          float cFine3 = texture2D(uCausticMap, cUv3).g;
          float caustR = texture2D(uCausticMap, cUv1 + vec2(0.007, 0.004)).r;
          float caustB = texture2D(uCausticMap, cUv1 - vec2(0.007, 0.004)).r;

          float causticCross = cSample1.r * cSample2.r;
          float fineInterference = cSample1.g * cFine3;
          float causticWeb = clamp(
            cSample1.r * 0.42 + cSample2.r * 0.36 + causticCross * 2.45 + cFine3 * 0.22 + fineInterference * 1.45,
            0.0,
            1.85
          );
          vec3 causticTint = vec3(
            0.94 + (caustR - cSample1.r) * 0.58,
            0.995,
            0.96 + (caustB - cSample1.r) * 0.66
          );
          // Optical Beer-Lambert depth falloff keeps caustics crispest in sunlit shallows and soft in deep channels
          vec3 causticAtten = mix(vec3(0.28, 0.46, 0.58), vec3(1.0), absorption);
          float causticMask = smoothstep(0.20, -0.32, vSdf) * (1.0 - uStorm * 0.32);
          col += causticTint * causticAtten * causticWeb * causticMask * 0.36;

          // Smooth, tapered hand-painted watercolor current ribbons
          vec2 perp = vec2(-uFlowDir.y, uFlowDir.x);
          float along = dot(vWorldPos, uFlowDir);
          float across = dot(vWorldPos, perp);
          float laneWarp = sin(along * 0.34 + uTime * 0.45) * 0.85;
          float ribbonA = pow(0.5 + 0.5 * sin(across * 1.95 + laneWarp), 7.0);
          float ribbonB = pow(0.5 + 0.5 * sin(across * 3.15 - laneWarp * 0.7 + 1.4), 9.0);
          float pulseA = smoothstep(0.32, 0.96, sin(along * 0.62 - uTime * (3.65 + uStorm * 1.7) + sin(across * 0.8) * 2.4));
          float pulseB = smoothstep(0.42, 0.98, sin(along * 0.95 - uTime * (4.4 + uStorm * 1.9) + cos(across * 1.1) * 2.1));
          float streak = (ribbonA * pulseA * 0.72 + ribbonB * pulseB * 0.48) * smoothstep(0.08, 0.46, depthT);
          col = mix(col, vec3(0.975, 0.995, 1.0), clamp(streak, 0.0, 1.0) * (0.32 + uStorm * 0.22));

          // True view-dependent PBR specular sun glints, scintillation sparkles & Schlick Fresnel sky reflections
          vec3 N = normalize(vec3(
            microPerturb.x + cos(vWorldPos.x * 1.24 + uTime * 2.35) * 0.085,
            1.0,
            microPerturb.y + sin(vWorldPos.y * 1.12 - uTime * 2.05) * 0.085
          ));
          vec3 H = normalize(uSunDir + V);
          float ndh = max(dot(N, H), 0.0);
          float diamondGlint = pow(ndh, 384.0);
          float crispGlint = pow(ndh, 112.0);
          float midSpec = pow(ndh, 34.0);
          float ndv = max(dot(N, V), 0.0);
          float schlickFresnel = 0.02 + 0.98 * pow(1.0 - ndv, 3.6);
          vec3 skyReflect = mix(vec3(0.82, 0.94, 0.99), vec3(1.0, 0.975, 0.88), max(0.0, dot(reflect(-V, N), uSunDir)));

          float specMask = smoothstep(0.04, 0.30, depthT);
          col = mix(col, skyReflect, schlickFresnel * (0.48 + uStorm * 0.14));
          col += vec3(1.0, 0.99, 0.91) * (diamondGlint * 2.45 + crispGlint * 0.62 + midSpec * 0.24) * specMask * (1.0 - uStorm * 0.38);
          // Subsurface turquoise sunlight scatter on raised wave crests
          col += vec3(0.38, 0.92, 0.89) * max(0.0, vWaveH) * (0.86 + (1.0 - depthT) * 0.52);

          // Dark eerie underwater shadow beneath rising / telegraphing sea-monster tentacles
          for (int i = 0; i < 4; i++) {
            float shadowAmt = uTentacleShadows[i].w;
            if (shadowAmt > 0.01) {
              vec2 d = vWorldPos - uTentacleShadows[i].xy;
              float dist = length(d);
              float r = uTentacleShadows[i].z;
              if (dist < r) {
                float t = 1.0 - dist / r;
                float ripple = 0.5 + 0.5 * sin(dist * 5.2 - uTime * 7.5);
                col = mix(col, vec3(0.04, 0.09, 0.19), t * t * shadowAmt * 0.80);
                col = mix(col, vec3(0.86, 0.95, 0.99), smoothstep(0.15, 0.35, t) * (1.0 - smoothstep(0.35, 0.55, t)) * ripple * shadowAmt * 0.48);
              }
            }
          }

          // Colossal Origami Kraken abyssal ink & crimson underwater shadow churn
          if (uKrakenShadow.w > 0.01) {
            vec2 kd = vWorldPos - uKrakenShadow.xy;
            float kDist = length(kd);
            float kR = uKrakenShadow.z;
            if (kDist < kR) {
              float kt = 1.0 - kDist / kR;
              float kRip = 0.5 + 0.5 * sin(kDist * 3.8 - uTime * 8.5);
              col = mix(col, vec3(0.03, 0.06, 0.15), kt * kt * uKrakenShadow.w * 0.85);
              col = mix(col, vec3(0.82, 0.20, 0.16), smoothstep(0.18, 0.52, kt) * (1.0 - smoothstep(0.52, 0.82, kt)) * kRip * uKrakenShadow.w * 0.55);
            }
          }

          // Expanding luminous shockwave rings from origami lotus bomb detonations
          for (int i = 0; i < 4; i++) {
            float strength = uShockwaves[i].w;
            if (strength > 0.01) {
              float dist = length(vWorldPos - uShockwaves[i].xy);
              float ringDist = abs(dist - uShockwaves[i].z);
              float crest = exp(-ringDist * ringDist * 2.4);
              col = mix(col, vec3(1.0, 0.94, 0.78), crest * strength * 0.88);
            }
          }

          // Local whirlpool water darkening & crisp spiral foam rings
          for (int i = 0; i < 4; i++) {
            vec2 d = vWorldPos - uWhirlpools[i].xy;
            float dist = length(d);
            float r = uWhirlpools[i].z;
            if (dist < r * 1.12) {
              float t = 1.0 - clamp(dist / (r * 1.12), 0.0, 1.0);
              float ang = atan(d.y, d.x);
              float spiral = sin(ang * 4.0 + dist * 3.2 - uTime * 3.8 * uWhirlpools[i].w);
              float foamBand = smoothstep(0.60, 0.94, spiral) * t * (1.0 - t * 0.42);
              col = mix(col, vec3(0.04, 0.11, 0.23), t * t * 0.72);
              col = mix(col, vec3(0.96, 0.995, 1.0), foamBand * 0.60);
            }
          }

          // Animated shoreline lapping ripples + lacy archival-paper double-edge seafoam collar
          float foamNoise =
            sin(vWorldPos.x * 2.1 + uTime * 1.55) * cos(vWorldPos.y * 1.85 - uTime * 1.25) * 0.095 +
            microPerturb.x * 0.17 +
            nMap3.y * 0.05;
          float shoreDist = vSdf + foamNoise;
          float shoreFoam = smoothstep(-0.56, -0.02, shoreDist);
          // Concentric animated lapping shore ripples pulsing gently inward from the carved riverbank
          float shoreBand = smoothstep(-1.65, -0.22, vSdf) * (1.0 - smoothstep(-0.18, 0.06, vSdf));
          float lapWave = sin(-vSdf * 13.5 - uTime * 3.1 + foamNoise * 9.0);
          float lapRipple = smoothstep(0.58, 0.94, lapWave) * shoreBand * 0.48;
          float innerLace = smoothstep(-0.96, -0.74, shoreDist) * (1.0 - smoothstep(-0.74, -0.50, shoreDist));
          float foamAmount = clamp(shoreFoam * 0.92 + innerLace * 0.34 + lapRipple, 0.0, 0.95);
          col = mix(col, vec3(0.988, 0.982, 0.955), foamAmount);

          // Crisp sumi-e ink-edge contour right along the paper cutout bank
          float inkEdge = smoothstep(-0.06, 0.13, vSdf) * (1.0 - smoothstep(0.13, 0.35, vSdf));
          col = mix(col, vec3(0.10, 0.18, 0.31), inkEdge * 0.68);

          // Pre-shift tide horn warning shimmer
          if (uTideWarn > 0.01) {
            float warnWave = sin(along * 0.65 - uTime * 6.5) * 0.5 + 0.5;
            float beat = 0.55 + 0.45 * sin(uTime * 9.0);
            col = mix(col, vec3(0.99, 0.93, 0.76), uTideWarn * warnWave * beat * 0.26);
          }

          // Tide shift luminous foam sweep
          if (uTidePulse > 0.01) {
            float pulseBand = sin(vWorldPos.y * 0.28 - (1.0 - uTidePulse) * 14.0) * 0.5 + 0.5;
            col = mix(col, vec3(0.94, 0.98, 1.0), uTidePulse * pulseBand * 0.46);
          }

          float alpha = 1.0 - smoothstep(0.12, 0.42, vSdf);
          gl_FragColor = vec4(col, alpha * 0.96);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.waterPlaneMesh = new THREE.Mesh(geo, this.waterMaterial);
    this.waterPlaneMesh.position.y = 0.02;
    this.waterPlaneMesh.renderOrder = 1;
    this.scene.add(this.waterPlaneMesh);
  }

  private buildHarbors(): void {
    const ringGeo = new THREE.RingGeometry(2.25, 2.78, 48);
    ringGeo.rotateX(-Math.PI / 2);

    const beamGeo = new THREE.ConeGeometry(1.15, 5.2, 20, 1, true);
    beamGeo.translate(0, -2.6, 0);
    beamGeo.rotateX(Math.PI / 2);

    for (const h of HARBORS) {
      const dock = this.models.harbor.clone(true);
      dock.position.set(h.dockX, 0.25, h.dockZ);
      dock.rotation.y = h.dockRotY;

      let lanternMesh: THREE.Mesh | null = null;
      // Upgrade harbor dock materials with crisp kozo paper normal/roughness, rim highlights & richer contrast
      dock.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const m = obj as THREE.Mesh;
        const src = m.material as THREE.MeshStandardMaterial;
        if (src && src.isMeshStandardMaterial) {
          const mat = src.clone();
          const isLantern = mat.name.includes('Lantern');
          if (!isLantern) {
            mat.normalMap = this.paperTextures.origamiNormal;
            mat.normalScale = new THREE.Vector2(0.88, 0.88);
            mat.roughnessMap = this.paperTextures.origamiRoughness;
            mat.roughness = Math.max(0.64, mat.roughness);
            mat.flatShading = true;
            applyOrigamiRimShader(mat, {
              rimColor: 0xfff3d6,
              rimStrength: 0.26,
              rimPower: 3.0,
              paperWrap: 0.08,
              cacheKey: 'harbor_dock',
            });
          } else {
            mat.emissive.setHex(0xffc966);
            mat.emissiveIntensity = 2.1;
            lanternMesh = m;
          }
          m.material = mat;
        }
        m.castShadow = true;
        m.receiveShadow = true;
      });
      this.addOrigamiCreaseLines(dock, 20, 0x1a2a40, 0.38);
      this.scene.add(dock);
      dock.updateMatrixWorld(true);

      // Soft contact ambient occlusion base beneath each harbor dock so architecture sits grounded
      const dockAoGeo = new THREE.CircleGeometry(3.2, 28);
      dockAoGeo.rotateX(-Math.PI / 2);
      const dockAoMat = new THREE.MeshBasicMaterial({
        color: 0x162433,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const dockAo = new THREE.Mesh(dockAoGeo, dockAoMat);
      dockAo.position.set(h.dockX, 0.14, h.dockZ);
      dockAo.scale.set(1.25, 1, 0.9);
      dockAo.rotation.y = h.dockRotY;
      dockAo.renderOrder = 1;
      this.scene.add(dockAo);

      const lanternPos = new THREE.Vector3(h.dockX, 3.85, h.dockZ);
      if (lanternMesh) {
        new THREE.Box3().setFromObject(lanternMesh).getCenter(lanternPos);
      }

      // Subtle volumetric-style sweeping lighthouse beam anchored to the exact lantern center
      const beamPivot = new THREE.Group();
      beamPivot.position.copy(lanternPos);
      const beamMat = new THREE.MeshBasicMaterial({
        color: h.id === 'west' ? 0xffe49c : 0xffc694,
        transparent: true,
        opacity: 0.13,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const beamMesh = new THREE.Mesh(beamGeo, beamMat);
      beamMesh.rotation.x = 0.22;
      beamMesh.renderOrder = 4;
      beamPivot.add(beamMesh);
      this.scene.add(beamPivot);
      this.harborBeams.push(beamPivot);

      const beaconMat = new THREE.MeshBasicMaterial({
        color: h.id === 'west' ? 0xf5c969 : 0xeb8d62,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, beaconMat);
      ring.position.set(h.x, 0.14, h.z);
      ring.renderOrder = 2;
      this.scene.add(ring);
      this.harborBeacons.push(ring);

      // Balanced warm lantern light that illuminates dock & water without blowing out roof highlights
      const light = new THREE.PointLight(0xffbd66, 6.8, 16, 2);
      light.position.copy(lanternPos).add(new THREE.Vector3(0, 0.3, 0));
      this.scene.add(light);
      this.harborLights.push(light);
    }
  }

  private createPaperRingGeometry(innerR: number, outerR: number, height: number, pleats: number): THREE.BufferGeometry {
    const segs = pleats * 4;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const ang = t * Math.PI * 2;
      const pleat = Math.sin(ang * pleats) * 0.5 + 0.5;
      const rIn = innerR * (0.94 + pleat * 0.08);
      const rOut = outerR * (0.95 + (1 - pleat) * 0.09);
      const yMid = height * (0.35 + pleat * 0.65);

      const c = Math.cos(ang);
      const s = Math.sin(ang);

      const rMid = (rIn + rOut) * 0.5;
      positions.push(
        c * rIn, 0.0, s * rIn,
        c * rMid, yMid, s * rMid,
        c * rOut, 0.02, s * rOut,
      );
      uvs.push(t * 4, 0, t * 4, 0.5, t * 4, 1);

      if (i < segs) {
        const b = i * 3;
        const nb = (i + 1) * 3;
        indices.push(b + 0, nb + 0, nb + 1, b + 0, nb + 1, b + 1);
        indices.push(b + 1, nb + 1, nb + 2, b + 1, nb + 2, b + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private createInkSpiralRibbons(outerRadius: number, dir: 1 | -1): THREE.Group {
    const group = new THREE.Group();
    const ribbonMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0x132642,
        emissive: 0x0e2444,
        emissiveIntensity: 0.42,
        roughness: 0.28,
        metalness: 0.14,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      }),
      {
        rimColor: 0x6cd8f5,
        rimStrength: 0.48,
        rimPower: 2.4,
        paperWrap: 0.04,
        cacheKey: 'whirlpool_ribbon',
      },
    );

    const armCount = 3;
    for (let arm = 0; arm < armCount; arm++) {
      const baseAng = (arm / armCount) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      const steps = 24;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const r = outerRadius * (0.94 - t * 0.72);
        const ang = baseAng + t * Math.PI * 1.85 * dir;
        const y = 0.24 * (1 - t) - t * t * 0.38;
        pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.085, 6, false);
      const tube = new THREE.Mesh(tubeGeo, ribbonMat);
      tube.castShadow = true;
      tube.renderOrder = 3;
      group.add(tube);
    }

    return group;
  }

  private createSpiralTexture(): THREE.CanvasTexture {
    const s = 512;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, s, s);
    const cx = s / 2;
    const cy = s / 2;

    const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, s * 0.48);
    g.addColorStop(0.0, 'rgba(8, 17, 34, 0.96)');
    g.addColorStop(0.28, 'rgba(18, 42, 74, 0.78)');
    g.addColorStop(0.65, 'rgba(38, 88, 122, 0.35)');
    g.addColorStop(1.0, 'rgba(38, 88, 122, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    ctx.lineCap = 'round';
    for (let arm = 0; arm < 6; arm++) {
      const baseAng = (arm / 6) * Math.PI * 2;
      ctx.beginPath();
      for (let step = 0; step <= 64; step++) {
        const t = step / 64;
        const r = 14 + t * (s * 0.43);
        const ang = baseAng + t * Math.PI * 2.75;
        const px = cx + Math.cos(ang) * r;
        const py = cy + Math.sin(ang) * r;
        if (step === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = arm % 2 === 0 ? 'rgba(12, 26, 48, 0.82)' : 'rgba(246, 250, 252, 0.78)';
      ctx.lineWidth = arm % 2 === 0 ? 11 : 6.5;
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Rebuilds all level-specific hazards (rocks, whirlpools, tentacles, origami lotus bombs)
   * and updates chapter water palette & shader uniforms.
   */
  public applyLevelLayout(cfg: LevelConfig): void {
    // Clear existing level hazards cleanly
    while (this.levelHazardsRoot.children.length > 0) {
      const child = this.levelHazardsRoot.children[0];
      this.levelHazardsRoot.remove(child);
    }
    this.whirlpoolVisuals = [];
    this.tentacles = [];
    this.lotusBombs = [];
    this.activeRocks = cfg.rocks;
    this.activeWhirlpools = cfg.whirlpools;
    this.chapterTint.setHex(cfg.chapter.waterTintBias);

    // Reset active shockwaves
    for (const sw of this.shockwaves) {
      sw.active = false;
      sw.age = 0;
    }

    this.buildRocksForLevel(cfg.rocks);
    this.buildWhirlpoolsForLevel(cfg.whirlpools);
    this.buildTentaclesForLevel(cfg.tentacles);
    this.buildLotusBombsForLevel(cfg.lotusBombs);

    // Sync whirlpool uniforms in water shader
    if (this.waterMaterial) {
      const wpUniforms = this.waterMaterial.uniforms.uWhirlpools.value as THREE.Vector4[];
      for (let i = 0; i < MAX_SHADER_WHIRLPOOLS; i++) {
        const wp = cfg.whirlpools[i];
        if (wp) {
          wpUniforms[i].set(wp.x, wp.z, wp.outerRadius, wp.direction);
        } else {
          wpUniforms[i].set(999, 999, 1, 1);
        }
      }
    }
  }

  private buildRocksForLevel(rocks: RockDef[]): void {
    const wakeGeo = new THREE.RingGeometry(1.06, 1.56, 36);
    wakeGeo.rotateX(-Math.PI / 2);
    const wakeMat = new THREE.MeshBasicMaterial({
      color: 0xf7f4eb,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (const r of rocks) {
      const rock = this.models.rock.clone(true);
      rock.position.set(r.x, -0.15, r.z);
      rock.scale.multiplyScalar(r.scale);
      rock.rotation.y = r.rotY;
      rock.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          const std = m.material as THREE.MeshStandardMaterial;
          if (std && std.isMeshStandardMaterial) {
            const mat = std.clone();
            const isHighlight = mat.name.includes('Highlight');
            mat.color.setHex(isHighlight ? 0xd4dce2 : 0x5c6d7d);
            mat.map = this.paperTextures.origamiColor;
            mat.normalMap = this.paperTextures.origamiNormal;
            mat.normalScale = new THREE.Vector2(1.02, 1.02);
            mat.roughnessMap = this.paperTextures.origamiRoughness;
            mat.roughness = 0.82;
            mat.metalness = 0.05;
            mat.flatShading = true;
            applyOrigamiRimShader(mat, {
              rimColor: 0xe6f4ff,
              rimStrength: 0.28,
              rimPower: 2.8,
              paperWrap: 0.07,
              creaseStrength: 0.34,
              cacheKey: isHighlight ? 'rock_hi' : 'rock_base',
            });
            m.material = mat;
          }
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      this.addOrigamiCreaseLines(rock, 16, 0x162436, 0.48);
      this.levelHazardsRoot.add(rock);

      const wake = new THREE.Mesh(wakeGeo, wakeMat);
      wake.position.set(r.x, 0.075, r.z);
      wake.scale.setScalar(r.scale);
      wake.renderOrder = 2;
      this.levelHazardsRoot.add(wake);
    }
  }

  private buildWhirlpoolsForLevel(whirlpools: WhirlpoolDef[]): void {
    const outerPaperMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0xc2dfe8,
        map: this.paperTextures.origamiColor,
        normalMap: this.paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: this.paperTextures.origamiRoughness,
        roughness: 0.68,
        metalness: 0.05,
        flatShading: true,
        transparent: true,
        opacity: 0.80,
        side: THREE.DoubleSide,
      }),
      {
        rimColor: 0xe6fbff,
        rimStrength: 0.36,
        rimPower: 2.6,
        paperWrap: 0.08,
        cacheKey: 'whirlpool_outer',
      },
    );

    const midPaperMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0x2e6887,
        map: this.paperTextures.origamiColor,
        normalMap: this.paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: this.paperTextures.origamiRoughness,
        roughness: 0.58,
        metalness: 0.08,
        flatShading: true,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      }),
      {
        rimColor: 0x7ce2fa,
        rimStrength: 0.42,
        rimPower: 2.5,
        paperWrap: 0.06,
        cacheKey: 'whirlpool_mid',
      },
    );

    const innerPaperMat = applyOrigamiRimShader(
      new THREE.MeshStandardMaterial({
        color: 0x132847,
        emissive: 0x0c203c,
        emissiveIntensity: 0.32,
        normalMap: this.paperTextures.origamiNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.44,
        metalness: 0.12,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
      {
        rimColor: 0x52c4e8,
        rimStrength: 0.44,
        rimPower: 2.4,
        paperWrap: 0.04,
        cacheKey: 'whirlpool_inner',
      },
    );

    for (let idx = 0; idx < whirlpools.length; idx++) {
      const wp = whirlpools[idx];
      const group = new THREE.Group();
      group.position.set(wp.x, 0.06, wp.z);

      const funnelGeo = new THREE.CylinderGeometry(wp.outerRadius * 0.88, wp.killRadius * 0.42, 0.72, 28, 1, true);
      const funnelMat = new THREE.MeshBasicMaterial({
        map: this.spiralTex,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const funnel = new THREE.Mesh(funnelGeo, funnelMat);
      funnel.position.y = -0.26;
      funnel.renderOrder = 2;
      group.add(funnel);

      const outerGeo = this.createPaperRingGeometry(wp.outerRadius * 0.56, wp.outerRadius * 0.82, 0.22, 12);
      const outerRing = new THREE.Mesh(outerGeo, outerPaperMat);
      outerRing.position.y = 0.04;
      outerRing.castShadow = true;
      outerRing.receiveShadow = true;
      outerRing.renderOrder = 3;
      group.add(outerRing);

      const midGeo = this.createPaperRingGeometry(wp.outerRadius * 0.34, wp.outerRadius * 0.55, 0.28, 9);
      const midRing = new THREE.Mesh(midGeo, midPaperMat);
      midRing.position.y = -0.02;
      midRing.castShadow = true;
      midRing.receiveShadow = true;
      midRing.renderOrder = 3;
      group.add(midRing);

      const innerGeo = this.createPaperRingGeometry(wp.killRadius * 0.38, wp.outerRadius * 0.33, 0.24, 7);
      const innerRing = new THREE.Mesh(innerGeo, innerPaperMat);
      innerRing.position.y = -0.09;
      innerRing.castShadow = true;
      innerRing.renderOrder = 3;
      group.add(innerRing);

      const spiralRibbons = this.createInkSpiralRibbons(wp.outerRadius * 0.9, wp.direction);
      group.add(spiralRibbons);

      const coreGeo = new THREE.CircleGeometry(wp.killRadius * 0.72, 24);
      coreGeo.rotateX(-Math.PI / 2);
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0x081326,
        transparent: true,
        opacity: 0.92,
      });
      const coreDisk = new THREE.Mesh(coreGeo, coreMat);
      coreDisk.position.y = -0.24;
      coreDisk.renderOrder = 2;
      group.add(coreDisk);

      this.levelHazardsRoot.add(group);
      this.whirlpoolVisuals.push({
        def: wp,
        group,
        funnel,
        outerRing,
        midRing,
        innerRing,
        spiralRibbons,
        coreDisk,
        direction: wp.direction,
        phase: idx * 2.1,
      });
    }
  }

  private buildWaterfalls(): void {
    const lipMat = new THREE.MeshStandardMaterial({
      color: 0xf4fafc,
      emissive: 0x6ec3d1,
      emissiveIntensity: 0.18,
      normalMap: this.paperTextures.origamiNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.42,
      transparent: true,
      opacity: 0.88,
    });

    for (let i = 0; i < WATERFALLS.length; i++) {
      const wf = WATERFALLS[i];
      // Sculpted curved cascading water curtain
      const ribbonGeo = new THREE.PlaneGeometry(wf.width, 4.6, 18, 16);
      const pos = ribbonGeo.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const py = pos.getY(v);
        const t = (2.3 - py) / 4.6; // 0 at top lip, 1 at bottom plunge
        const curveZ = Math.sin(t * Math.PI * 0.5) * 1.15;
        pos.setZ(v, curveZ);
      }
      ribbonGeo.computeVertexNormals();

      const cascadeMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: i * 1.7 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uPhase;
          varying vec2 vUv;
          void main() {
            float flowY = vUv.y * 3.8 + uTime * 2.6 + uPhase;
            float streak1 = sin(vUv.x * 26.0 + sin(flowY * 0.9) * 1.4) * 0.5 + 0.5;
            float streak2 = cos(vUv.x * 48.0 - flowY * 1.6) * 0.5 + 0.5;
            float foam = smoothstep(0.32, 0.88, streak1 * 0.65 + streak2 * 0.45);
            float crest = smoothstep(0.72, 1.0, vUv.y);
            float plungeFade = smoothstep(0.0, 0.34, vUv.y);
            float edgeFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));

            vec3 waterCol = mix(vec3(0.42, 0.78, 0.86), vec3(0.96, 0.99, 1.0), clamp(foam * 0.85 + crest * 0.55, 0.0, 1.0));
            float alpha = (0.48 + foam * 0.42 + crest * 0.25) * plungeFade * edgeFade;
            gl_FragColor = vec4(waterCol, clamp(alpha, 0.0, 0.92));
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const ribbon = new THREE.Mesh(ribbonGeo, cascadeMat);
      ribbon.position.set(wf.x + wf.dirX * 0.85, -1.6, wf.z + wf.dirZ * 0.85);
      ribbon.rotation.y = Math.atan2(wf.dirX, wf.dirZ);
      ribbon.renderOrder = 3;
      this.scene.add(ribbon);
      this.waterfallRibbons.push(ribbon);
      this.waterfallMaterials.push(cascadeMat);

      // Sculpted foaming crest bar at the waterfall brink
      const lipGeo = new THREE.CylinderGeometry(0.18, 0.22, wf.width * 0.96, 10, 1);
      lipGeo.rotateZ(Math.PI / 2);
      const lip = new THREE.Mesh(lipGeo, lipMat);
      lip.position.set(wf.x + wf.dirX * 0.25, 0.06, wf.z + wf.dirZ * 0.25);
      lip.rotation.y = Math.atan2(wf.dirX, wf.dirZ);
      lip.renderOrder = 3;
      this.scene.add(lip);
    }
  }

  private buildTentaclesForLevel(spots: TentacleSpot[]): void {
    const ringGeo = new THREE.RingGeometry(1.45, 2.65, 36);
    ringGeo.rotateX(-Math.PI / 2);

    const shadowGeo = new THREE.CircleGeometry(2.4, 28);
    shadowGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i];
      const group = new THREE.Group();
      group.position.set(spot.x, 0, spot.z);

      const meshRoot = this.models.tentacle.clone(true);
      meshRoot.position.y = -5.2;
      meshRoot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && !obj.userData.isCreaseLine) {
          const m = obj as THREE.Mesh;
          const std = m.material as THREE.MeshStandardMaterial;
          if (std && std.isMeshStandardMaterial) {
            const mat = std.clone();
            mat.map = this.paperTextures.origamiColor;
            mat.normalMap = this.paperTextures.origamiNormal;
            mat.normalScale = new THREE.Vector2(1.0, 1.0);
            mat.roughnessMap = this.paperTextures.origamiRoughness;
            mat.roughness = Math.max(0.56, mat.roughness);
            mat.flatShading = true;
            applyOrigamiRimShader(mat, {
              rimColor: 0x62ccf0,
              rimStrength: 0.44,
              rimPower: 2.5,
              paperWrap: 0.07,
              creaseStrength: 0.34,
              cacheKey: 'river_tentacle',
            });
            m.material = mat;
          }
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      this.addOrigamiCreaseLines(meshRoot, 16, 0x0b1628, 0.48);
      group.add(meshRoot);

      // Dark abyssal shadow disc visible beneath water during telegraph/emerge
      const shadowMat = new THREE.MeshBasicMaterial({
        color: 0x091324,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
      shadowDisc.position.y = 0.06;
      shadowDisc.renderOrder = 2;
      group.add(shadowDisc);

      // Ink telegraph warning ring on water surface
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x162945,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const warningRing = new THREE.Mesh(ringGeo, ringMat);
      warningRing.position.y = 0.095;
      warningRing.renderOrder = 3;
      group.add(warningRing);

      this.levelHazardsRoot.add(group);
      const cycleDuration = spot.cycleDuration ?? 11.5;
      this.tentacles.push({
        spot,
        group,
        meshRoot,
        warningRing,
        shadowDisc,
        timer: spot.phaseOffset % cycleDuration,
        cycleDuration,
        state: 'submerged',
        prevState: 'submerged',
        strikeAngle: 0,
        slapSweepDir: i % 2 === 0 ? 1 : -1,
        slapTriggeredThisCycle: false,
      });
    }
  }

  private buildLotusBombsForLevel(spots: LotusBombDef[]): void {
    const armRingGeo = new THREE.RingGeometry(1.1, 1.55, 32);
    armRingGeo.rotateX(-Math.PI / 2);

    const waveGeo = new THREE.TorusGeometry(1.0, 0.14, 12, 40);
    waveGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < spots.length; i++) {
      const def = spots[i];
      const group = new THREE.Group();
      group.position.set(def.x, 0.08, def.z);

      const modelRoot = this.models.lotusBomb.clone(true);
      const coreMaterials: THREE.MeshStandardMaterial[] = [];

      modelRoot.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh || obj.userData.isCreaseLine) return;
        const m = obj as THREE.Mesh;
        const old = m.material as THREE.MeshStandardMaterial;
        const mat = old ? old.clone() : new THREE.MeshStandardMaterial({ color: 0xf4a6b8 });
        mat.map = this.paperTextures.origamiColor;
        mat.normalMap = this.paperTextures.origamiNormal;
        mat.normalScale = new THREE.Vector2(0.95, 0.95);
        mat.roughnessMap = this.paperTextures.origamiRoughness;
        mat.flatShading = true;
        if (mat.name.includes('Core') || mat.name.includes('Inner')) {
          coreMaterials.push(mat);
        } else {
          applyOrigamiRimShader(mat, {
            rimColor: 0xffd2d9,
            rimStrength: 0.48,
            rimPower: 2.3,
            paperWrap: 0.09,
            creaseStrength: 0.34,
            cacheKey: 'static_lotus_petal',
          });
        }
        m.material = mat;
        m.castShadow = true;
        m.receiveShadow = true;
      });
      this.addOrigamiCreaseLines(modelRoot, 16, 0x4a1d2b, 0.42);
      group.add(modelRoot);

      const armMat = new THREE.MeshBasicMaterial({
        color: 0xe64833,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const armRing = new THREE.Mesh(armRingGeo, armMat);
      armRing.position.y = 0.04;
      armRing.renderOrder = 3;
      group.add(armRing);

      const waveMat = new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const waveRing = new THREE.Mesh(waveGeo, waveMat);
      waveRing.position.y = 0.14;
      waveRing.visible = false;
      waveRing.renderOrder = 4;
      group.add(waveRing);

      this.levelHazardsRoot.add(group);
      this.lotusBombs.push({
        def,
        group,
        modelRoot,
        coreMaterials,
        armRing,
        waveRing,
        state: 'idle',
        armTimer: 0,
        respawnTimer: 0,
        waveAge: 0,
        bobPhase: i * 1.7 + 0.5,
      });
    }
  }

  public triggerLotusArm(bomb: LotusBombRuntime): void {
    if (bomb.state !== 'idle') return;
    bomb.state = 'arming';
    bomb.armTimer = 0;
  }

  public triggerWaterShockwave(x: number, z: number, maxRadius = 6.2): void {
    const sw = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % MAX_SHADER_SHOCKWAVES;
    sw.active = true;
    sw.x = x;
    sw.z = z;
    sw.age = 0;
    sw.maxAge = 0.92;
    sw.maxRadius = maxRadius;

    // Warm dynamic flash point light at detonation point
    this.explosionFlashLight.position.set(x, 2.4, z);
    this.explosionFlashLight.intensity = 28;
    this.explosionFlashAge = 0.42;
  }

  /** Creates a crisp star-pleated origami tree tier geometry with alternating fold ridges and valleys */
  private createPleatedOrigamiCone(
    outerRadius: number,
    innerRadius: number,
    height: number,
    pleats: number,
  ): THREE.BufferGeometry {
    const segs = pleats * 2;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    // Apex vertex at index 0
    positions.push(0, height * 0.5, 0);
    uvs.push(0.5, 1.0);

    // Base ring vertices 1..segs
    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const r = i % 2 === 0 ? outerRadius : innerRadius;
      const yLift = i % 2 === 0 ? -height * 0.5 : -height * 0.43;
      positions.push(Math.cos(ang) * r, yLift, Math.sin(ang) * r);
      uvs.push(i / segs, 0.0);
    }

    // Bottom center vertex at index segs + 1
    const baseCenterIdx = segs + 1;
    positions.push(0, -height * 0.46, 0);
    uvs.push(0.5, 0.0);

    for (let i = 0; i < segs; i++) {
      const cur = 1 + i;
      const next = 1 + ((i + 1) % segs);
      // Outer folded faces
      indices.push(0, next, cur);
      // Bottom closure
      indices.push(baseCenterIdx, cur, next);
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

  private buildOrigamiTrees(): void {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c4433,
      normalMap: this.paperTextures.origamiNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.9,
      flatShading: true,
    });
    const leafColors = [0x4c7c66, 0x6b946c, 0x3b685c, 0xb8814a, 0x829f6d];
    const leafMats = leafColors.map(
      (c) =>
        applyOrigamiRimShader(
          new THREE.MeshStandardMaterial({
            color: c,
            map: this.paperTextures.origamiColor,
            normalMap: this.paperTextures.origamiNormal,
            normalScale: new THREE.Vector2(0.82, 0.82),
            roughnessMap: this.paperTextures.origamiRoughness,
            roughness: 0.76,
            metalness: 0.03,
            flatShading: true,
          }),
          {
            rimColor: 0xf9f3d8,
            rimStrength: 0.24,
            rimPower: 3.0,
            paperWrap: 0.09,
            cacheKey: 'origami_tree',
          },
        ),
    );

    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.22, 0.85, 6);
    const tier1Geo = this.createPleatedOrigamiCone(1.08, 0.76, 1.45, 6);
    const tier2Geo = this.createPleatedOrigamiCone(0.84, 0.58, 1.28, 6);
    const tier3Geo = this.createPleatedOrigamiCone(0.56, 0.38, 1.05, 5);

    const creaseMat = new THREE.LineBasicMaterial({
      color: 0x1a2b34,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
    });
    const tier1Edges = new THREE.EdgesGeometry(tier1Geo, 18);
    const tier2Edges = new THREE.EdgesGeometry(tier2Geo, 18);
    const tier3Edges = new THREE.EdgesGeometry(tier3Geo, 18);

    const baseShadowGeo = new THREE.CircleGeometry(1.05, 16);
    baseShadowGeo.rotateX(-Math.PI / 2);
    const baseShadowMat = new THREE.MeshBasicMaterial({
      color: 0x152632,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    for (let attempt = 0; attempt < 260 && placed < 58; attempt++) {
      const x = (rand() * 2 - 1) * (WORLD_HALF_W * 1.05);
      const z = (rand() * 2 - 1) * (WORLD_HALF_D * 0.96);
      const sdf = getRiverSignedDistance(x, z);
      if (sdf < 2.2) continue;
      if (HARBORS.some((h) => Math.hypot(x - h.dockX, z - h.dockZ) < 4.5)) continue;

      const h = getTerrainHeight(x, z);
      const tree = new THREE.Group();
      const scale = 0.72 + rand() * 0.78;
      tree.position.set(x, h - 0.08, z);
      tree.scale.setScalar(scale);
      tree.rotation.y = rand() * Math.PI * 2;

      const baseShadow = new THREE.Mesh(baseShadowGeo, baseShadowMat);
      baseShadow.position.y = 0.12;
      tree.add(baseShadow);

      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 0.42;
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      tree.add(trunk);

      const mat = leafMats[placed % leafMats.length];

      const c1 = new THREE.Mesh(tier1Geo, mat);
      c1.position.y = 1.28;
      c1.castShadow = true;
      c1.receiveShadow = true;
      c1.add(new THREE.LineSegments(tier1Edges, creaseMat));
      tree.add(c1);

      const c2 = new THREE.Mesh(tier2Geo, mat);
      c2.position.y = 2.08;
      c2.rotation.y = 0.52;
      c2.castShadow = true;
      c2.receiveShadow = true;
      c2.add(new THREE.LineSegments(tier2Edges, creaseMat));
      tree.add(c2);

      const c3 = new THREE.Mesh(tier3Geo, mat);
      c3.position.y = 2.78;
      c3.rotation.y = 1.05;
      c3.castShadow = true;
      c3.add(new THREE.LineSegments(tier3Edges, creaseMat));
      tree.add(c3);

      this.scene.add(tree);
      this.origamiTrees.push({
        group: tree,
        phase: rand() * Math.PI * 2,
        amp: 0.024 + rand() * 0.018,
      });
      placed++;
    }
  }

  /**
   * Adds subtle sunlit dust / gold-leaf pollen motes drifting gently across the 3D river valley
   * for atmospheric depth without obstructing gameplay visibility.
   */
  private buildSunlitMotes(): void {
    const count = 110;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);

    let seed = 7771;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() * 2 - 1) * (WORLD_HALF_W * 1.15);
      positions[i * 3 + 1] = 1.8 + rand() * 9.5;
      positions[i * 3 + 2] = (rand() * 2 - 1) * (WORLD_HALF_D * 1.05);
      phases[i] = rand() * Math.PI * 2;
      sizes[i] = 0.24 + rand() * 0.34;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.dustMotesMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vTwinkle;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.32 + aPhase) * 1.45;
          p.y += cos(uTime * 0.44 + aPhase * 1.3) * 0.55;
          p.z += cos(uTime * 0.28 + aPhase * 0.7) * 1.25;
          vTwinkle = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 1.8 + aPhase * 2.1));
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = aSize * uPixelRatio * (210.0 / max(1.0, -mvPos.z));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float soft = pow(1.0 - d * 2.0, 1.8);
          vec3 col = mix(vec3(1.0, 0.96, 0.82), vec3(1.0, 0.99, 0.94), soft);
          gl_FragColor = vec4(col, soft * vTwinkle * 0.46);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const motes = new THREE.Points(geo, this.dustMotesMaterial);
    motes.frustumCulled = false;
    motes.renderOrder = 7;
    this.scene.add(motes);
  }

  createBoatMesh(kind: BoatKind, skin: BoatSkin, isGolden = false): THREE.Group {
    const clone = this.models.boats[kind].clone(true);
    if (isGolden) {
      this.applyGoldenMaterialToBoat(clone);
    } else {
      this.applySkinToBoat(clone, skin);
    }
    return clone;
  }

  createPaperPlaneMesh(skin: BoatSkin, isGolden = false): THREE.Group {
    const clone = this.models.paperPlane.clone(true);
    if (isGolden) {
      this.applyGoldenMaterialToBoat(clone);
    } else {
      this.applySkinToBoat(clone, skin);
    }
    return clone;
  }

  applyGoldenMaterialToBoat(boatGroup: THREE.Group): void {
    boatGroup.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || obj.userData.isCreaseLine) return;
      const mesh = obj as THREE.Mesh;
      const oldMat = mesh.material as THREE.MeshStandardMaterial;
      const matName = oldMat?.name || '';
      const isTrim = matName.includes('Trim') || matName.includes('Accent');

      const goldMat = applyOrigamiRimShader(
        new THREE.MeshStandardMaterial({
          color: isTrim ? 0xfff3b2 : 0xffd34d,
          emissive: isTrim ? 0xc98b18 : 0x9e650d,
          emissiveIntensity: isTrim ? 0.56 : 0.42,
          map: this.paperTextures.origamiColor,
          normalMap: this.paperTextures.origamiNormal,
          normalScale: new THREE.Vector2(1.08, 1.08),
          roughnessMap: this.paperTextures.origamiRoughness,
          roughness: isTrim ? 0.18 : 0.24,
          metalness: 0.84,
          flatShading: true,
        }),
        {
          rimColor: 0xfff8c8,
          rimStrength: 0.68,
          rimPower: 2.2,
          paperWrap: 0.14,
          creaseStrength: 0.34,
          cacheKey: 'gold_boat',
        },
      );
      mesh.material = goldMat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    this.addOrigamiCreaseLines(boatGroup, 15, 0x6b4408, 0.52);
  }

  createGoldenHaloRing(radius: number): THREE.Mesh {
    const geo = new THREE.RingGeometry(radius * 0.92, radius * 1.32, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.08;
    mesh.renderOrder = 3;
    return mesh;
  }

  /** Creates a 3D faceted origami Ink-Ward barrier dome + armored paper seal ring for Shielded Vessels */
  createShieldWardOverlay(radius: number): THREE.Group {
    const group = new THREE.Group();
    const domeGeo = new THREE.IcosahedronGeometry(radius * 1.18, 1);
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0x62d4eb,
      emissive: 0x1d7a9c,
      emissiveIntensity: 0.65,
      roughness: 0.18,
      metalness: 0.25,
      transparent: true,
      opacity: 0.34,
      flatShading: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = radius * 0.58;
    dome.renderOrder = 5;
    group.add(dome);

    const wireGeo = new THREE.IcosahedronGeometry(radius * 1.21, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xb8f3ff,
      wireframe: true,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const wire = new THREE.Mesh(wireGeo, wireMat);
    wire.position.y = radius * 0.58;
    wire.renderOrder = 5;
    group.add(wire);

    const ringGeo = new THREE.TorusGeometry(radius * 1.16, 0.065, 6, 18);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x1b3a63,
      emissive: 0x3ba8c7,
      emissiveIntensity: 0.7,
      roughness: 0.3,
      metalness: 0.4,
      flatShading: true,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.24;
    ring.renderOrder = 5;
    group.add(ring);

    return group;
  }

  /** Creates folded gilded-indigo origami prow armor & flank plates for Shrine Reinforced Vessels */
  createReinforcedArmorOverlay(radius: number): THREE.Group {
    const group = new THREE.Group();
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x1d426e,
      emissive: 0x2d8ec2,
      emissiveIntensity: 0.48,
      roughness: 0.3,
      metalness: 0.45,
      flatShading: true,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf7ca52,
      emissive: 0xd48e1c,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.65,
      flatShading: true,
    });

    // Armored origami prow wedge (+Z forward)
    const prowGeo = new THREE.ConeGeometry(radius * 0.46, radius * 0.92, 4);
    prowGeo.rotateX(Math.PI / 2);
    const prow = new THREE.Mesh(prowGeo, goldMat);
    prow.position.set(0, 0.34, radius * 0.88);
    group.add(prow);

    // Twin folded side armor plates
    const sideGeo = new THREE.BoxGeometry(0.14, 0.38, radius * 1.32);
    for (const sx of [-1, 1]) {
      const plate = new THREE.Mesh(sideGeo, plateMat);
      plate.position.set(sx * (radius * 0.76), 0.34, 0.02);
      plate.rotation.z = sx * 0.22;
      group.add(plate);
    }

    // Subtle hexagonal azure-gold reinforcement ring on water
    const ringGeo = new THREE.RingGeometry(radius * 1.04, radius * 1.24, 6);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x62d4ff,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.08;
    ring.renderOrder = 4;
    group.add(ring);

    return group;
  }

  /** Creates sleek swept origami hydro-fins & golden wind-crest for Shrine Speed Skiffs */
  createSpeedSkiffOverlay(radius: number): THREE.Group {
    const group = new THREE.Group();
    const finMat = new THREE.MeshStandardMaterial({
      color: 0xd94e34,
      emissive: 0xff9d2e,
      emissiveIntensity: 0.55,
      roughness: 0.32,
      metalness: 0.28,
      flatShading: true,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffe07a,
      emissive: 0xf5a623,
      emissiveIntensity: 0.65,
      roughness: 0.24,
      metalness: 0.55,
      flatShading: true,
    });

    // Twin swept origami hydro-wings along the stern flanks
    const finGeo = new THREE.ConeGeometry(0.24, radius * 1.15, 3);
    finGeo.rotateX(-Math.PI / 2);
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(finGeo, finMat);
      fin.position.set(sx * (radius * 0.72), 0.38, -radius * 0.28);
      fin.rotation.y = sx * 0.34;
      fin.rotation.z = -sx * 0.45;
      group.add(fin);
    }

    // Sleek golden wind-crest dorsal vane
    const crestGeo = new THREE.ConeGeometry(0.16, radius * 0.95, 3);
    crestGeo.rotateX(-Math.PI * 0.38);
    const crest = new THREE.Mesh(crestGeo, goldMat);
    crest.position.set(0, 0.72, -radius * 0.15);
    group.add(crest);

    // Crisp amber-gold chevron aura ring
    const ringGeo = new THREE.RingGeometry(radius * 0.98, radius * 1.18, 3);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffc84a,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.08;
    ring.renderOrder = 4;
    group.add(ring);

    return group;
  }

  /** Pulsing selection reticle displayed beneath eligible boats when a Fold Power is armed */
  createBoatTargetRing(radius: number): THREE.Mesh {
    const geo = new THREE.RingGeometry(radius * 1.05, radius * 1.38, 28);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x45c4df,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.y = 0.09;
    ring.renderOrder = 4;
    ring.visible = false;
    return ring;
  }

  /** Crafted 3D floating origami crystal Ink Token with gilded equatorial ring */
  createInkTokenMesh(): THREE.Group {
    const group = new THREE.Group();

    const coreGeo = new THREE.OctahedronGeometry(0.54, 0);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x193763,
      emissive: 0x26749e,
      emissiveIntensity: 0.72,
      normalMap: this.paperTextures.origamiNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.24,
      metalness: 0.45,
      flatShading: true,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 0.78;
    core.scale.set(0.85, 1.28, 0.85);
    core.castShadow = true;
    group.add(core);

    const bandGeo = new THREE.TorusGeometry(0.68, 0.06, 6, 16);
    bandGeo.rotateX(Math.PI / 2);
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xffd55c,
      emissive: 0xa67014,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.82,
      flatShading: true,
    });
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.y = 0.78;
    band.rotation.z = 0.32;
    group.add(band);

    const haloGeo = new THREE.RingGeometry(0.65, 1.02, 24);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x52c7e0,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.y = 0.08;
    halo.renderOrder = 3;
    group.add(halo);

    return group;
  }

  applySkinToBoat(boatGroup: THREE.Group, skin: BoatSkin): void {
    boatGroup.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || obj.userData.isCreaseLine) return;
      const mesh = obj as THREE.Mesh;
      const oldMat = mesh.material as THREE.MeshStandardMaterial;
      const matName = oldMat?.name || '';

      let tint = skin.hullColor;
      if (matName.includes('Trim')) tint = skin.trimColor;
      else if (matName.includes('Accent')) tint = skin.accentColor;

      const isTrim = matName.includes('Trim');
      const isAccent = matName.includes('Accent');
      const isMetallicTrim =
        (skin.id === 'goldleaf' || skin.specialFinish === 'metallic') && (isTrim || isAccent);
      const isIridescent = skin.specialFinish === 'iridescent';
      const isLacquer = skin.specialFinish === 'lacquer' && (isTrim || isAccent);

      const roughness = isMetallicTrim ? 0.24 : isLacquer ? 0.30 : isIridescent ? 0.44 : 0.70;
      const metalness = isMetallicTrim ? 0.68 : isIridescent ? 0.22 : isLacquer ? 0.14 : 0.05;
      const rimColor = isMetallicTrim
        ? 0xfff3b5
        : isIridescent
          ? skin.accentColor
          : isLacquer
            ? 0xffd2c2
            : 0xfff8ea;
      const rimStrength = isMetallicTrim || isIridescent ? 0.52 : isLacquer ? 0.44 : 0.30;
      const cacheKey = isMetallicTrim
        ? 'origami_boat_goldtrim'
        : isIridescent
          ? `origami_boat_iri_${skin.id}`
          : isLacquer
            ? 'origami_boat_lacquer'
            : 'origami_boat';

      const newMat = applyOrigamiRimShader(
        new THREE.MeshStandardMaterial({
          color: tint,
          map: this.paperTextures.origamiColor,
          normalMap: this.paperTextures.origamiNormal,
          normalScale: new THREE.Vector2(1.08, 1.08),
          roughnessMap: this.paperTextures.origamiRoughness,
          roughness,
          metalness,
          flatShading: true,
        }),
        {
          rimColor,
          rimStrength: rimStrength * 1.12,
          rimPower: isMetallicTrim || isIridescent ? 2.25 : 2.75,
          paperWrap: 0.11,
          creaseStrength: 0.34,
          cacheKey,
        },
      );
      mesh.material = newMat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    this.addOrigamiCreaseLines(boatGroup, 15, 0x16263d, 0.48);
  }

  setPixelRatio(dpr: number): void {
    if (this.dustMotesMaterial) {
      this.dustMotesMaterial.uniforms.uPixelRatio.value = dpr;
    }
  }

  private buildPaperRain(): void {
    const count = 260;
    // Folded origami diamond-sliver raindrop geometry
    const geo = new THREE.OctahedronGeometry(0.11, 0);
    geo.scale(0.36, 7.2, 0.36);

    const mat = new THREE.MeshBasicMaterial({
      color: 0xe6f2fa,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    mesh.visible = false;

    this.rainDrops = [];
    for (let i = 0; i < count; i++) {
      this.rainDrops.push({
        x: (Math.random() - 0.5) * 56,
        y: Math.random() * 28,
        z: (Math.random() - 0.5) * 48,
        speed: 22 + Math.random() * 14,
        len: 0.72 + Math.random() * 0.65,
        spin: Math.random() * Math.PI * 2,
      });
    }

    this.rainMesh = mesh;
    this.rainMat = mat;
    this.scene.add(mesh);
  }

  setStormVisual(intensity: number, windDirX: number, windDirZ: number): void {
    this.stormIntensity = THREE.MathUtils.clamp(intensity, 0, 1);
    this.stormWindX = windDirX;
    this.stormWindZ = windDirZ;
  }

  setTideVisual(tide: TidePhaseConfig, pulse = false): void {
    this.targetTint.setHex(tide.waterTint).lerp(this.chapterTint, 0.32);
    const rad = (tide.compassDeg * Math.PI) / 180;
    this.targetFlowVec.set(Math.sin(rad), -Math.cos(rad)).normalize();
    if (pulse) {
      this.tidePulse = 1.0;
    }
  }

  setTideWarning(amount: number): void {
    this.tideWarn = THREE.MathUtils.clamp(amount, 0, 1);
  }

  setKrakenShadow(x: number, z: number, radius: number, intensity: number): void {
    if (!this.waterMaterial) return;
    (this.waterMaterial.uniforms.uKrakenShadow.value as THREE.Vector4).set(x, z, radius, intensity);
  }

  update(dt: number, elapsed: number): WorldUpdateEvents {
    const events: WorldUpdateEvents = {
      tentacleEmerges: [],
      tentacleSlaps: [],
      lotusExplosions: [],
    };

    // Decay explosion flash point light
    if (this.explosionFlashAge > 0) {
      this.explosionFlashAge = Math.max(0, this.explosionFlashAge - dt);
      this.explosionFlashLight.intensity = (this.explosionFlashAge / 0.42) * 28;
    }

    if (this.waterMaterial) {
      this.currentTint.lerp(this.targetTint, Math.min(1, dt * 2.5));
      this.currentFlowVec.lerp(this.targetFlowVec, Math.min(1, dt * 2.5));
      if (this.tidePulse > 0) {
        this.tidePulse = Math.max(0, this.tidePulse - dt * 0.9);
      }
      this.blendedTint.copy(this.currentTint).lerp(this.stormTint, this.stormIntensity * 0.42);
      this.waterMaterial.uniforms.uTime.value = elapsed;
      this.waterMaterial.uniforms.uTint.value.copy(this.blendedTint);
      this.waterMaterial.uniforms.uFlowDir.value.copy(this.currentFlowVec);
      this.waterMaterial.uniforms.uTidePulse.value = this.tidePulse;
      this.waterMaterial.uniforms.uTideWarn.value = this.tideWarn;
      this.waterMaterial.uniforms.uStorm.value = this.stormIntensity;

      // Update expanding water shader shockwaves
      const swUniforms = this.waterMaterial.uniforms.uShockwaves.value as THREE.Vector4[];
      for (let i = 0; i < MAX_SHADER_SHOCKWAVES; i++) {
        const sw = this.shockwaves[i];
        if (sw.active) {
          sw.age += dt;
          if (sw.age >= sw.maxAge) {
            sw.active = false;
            swUniforms[i].set(999, 999, 0.1, 0);
          } else {
            const t = sw.age / sw.maxAge;
            const easeOut = 1 - Math.pow(1 - t, 2.0);
            const r = 0.4 + easeOut * sw.maxRadius;
            const strength = (1 - t) * (1 - t);
            swUniforms[i].set(sw.x, sw.z, r, strength);
          }
        } else {
          swUniforms[i].set(999, 999, 0.1, 0);
        }
      }
    }

    // Animate layered 3D paper-craft whirlpools
    for (const wp of this.whirlpoolVisuals) {
      wp.funnel.rotation.y += dt * 1.8 * wp.direction;
      wp.outerRing.rotation.y += dt * 1.25 * wp.direction;
      wp.midRing.rotation.y += dt * 2.25 * wp.direction;
      wp.innerRing.rotation.y += dt * 3.4 * wp.direction;
      wp.spiralRibbons.rotation.y += dt * 2.6 * wp.direction;

      const pulse = 1 + Math.sin(elapsed * 3.6 + wp.phase) * 0.06;
      wp.innerRing.scale.setScalar(pulse);
      wp.coreDisk.scale.setScalar(0.92 + Math.sin(elapsed * 4.2 + wp.phase) * 0.1);
      wp.midRing.position.y = -0.02 + Math.sin(elapsed * 2.8 + wp.phase) * 0.035;
    }

    // Animate harbor beacons, sweeping lighthouse beams & warm lantern flicker
    for (let i = 0; i < this.harborBeacons.length; i++) {
      const ring = this.harborBeacons[i];
      const s = 1 + Math.sin(elapsed * 2.6 + i * 1.4) * 0.08;
      ring.scale.setScalar(s);
      ring.rotation.y = elapsed * 0.35;
    }
    for (let i = 0; i < this.harborLights.length; i++) {
      this.harborLights[i].intensity = 6.8 + this.stormIntensity * 2.4 + Math.sin(elapsed * 5.2 + i * 2.3) * 0.9;
    }
    for (let i = 0; i < this.harborBeams.length; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      this.harborBeams[i].rotation.y = elapsed * 0.55 * dir + i * 1.9;
    }

    // Wind sway on origami hillside trees (intensifies dramatically during tempest storms)
    const windFreqMul = 1 + this.stormIntensity * 2.2;
    const windAmpMul = 1 + this.stormIntensity * 2.6;
    const leanZ = -this.stormWindX * this.stormIntensity * 0.16;
    const leanX = this.stormWindZ * this.stormIntensity * 0.12;
    for (let i = 0; i < this.origamiTrees.length; i++) {
      const t = this.origamiTrees[i];
      t.group.rotation.z = leanZ + Math.sin(elapsed * 1.35 * windFreqMul + t.phase) * t.amp * windAmpMul;
      t.group.rotation.x = leanX + Math.cos(elapsed * 1.05 * windFreqMul + t.phase * 1.3) * (t.amp * 0.65 * windAmpMul);
    }

    // Animate 3D paper-craft rain streaks during Tempest Storms
    if (this.rainMesh && this.rainMat) {
      if (this.stormIntensity > 0.015) {
        this.rainMesh.visible = true;
        this.rainMat.opacity = 0.68 * this.stormIntensity;
        const slantX = this.stormWindX * (0.28 + this.stormIntensity * 0.24);
        const slantZ = this.stormWindZ * (0.28 + this.stormIntensity * 0.24);
        const driftX = this.stormWindX * (7.5 + this.stormIntensity * 6.0);
        const driftZ = this.stormWindZ * (7.5 + this.stormIntensity * 6.0);

        for (let i = 0; i < this.rainDrops.length; i++) {
          const d = this.rainDrops[i];
          d.y -= d.speed * (0.75 + this.stormIntensity * 0.55) * dt;
          d.x += driftX * dt;
          d.z += driftZ * dt;

          if (d.y < 0.05) {
            d.y = 24 + Math.random() * 6;
            d.x = (Math.random() - 0.5) * 56 - this.stormWindX * 6;
            d.z = (Math.random() - 0.5) * 48 - this.stormWindZ * 6;
          }
          if (d.x > 30) d.x -= 60;
          else if (d.x < -30) d.x += 60;
          if (d.z > 26) d.z -= 52;
          else if (d.z < -26) d.z += 52;

          this.rainDummy.position.set(d.x, d.y, d.z);
          this.rainDummy.rotation.set(slantZ, d.spin, -slantX);
          this.rainDummy.scale.set(1, d.len * (0.75 + this.stormIntensity * 0.45), 1);
          this.rainDummy.updateMatrix();
          this.rainMesh.setMatrixAt(i, this.rainDummy.matrix);
        }
        this.rainMesh.instanceMatrix.needsUpdate = true;
      } else {
        this.rainMesh.visible = false;
      }
    }

    // Animate cascading 3D waterfall shaders
    for (let i = 0; i < this.waterfallMaterials.length; i++) {
      this.waterfallMaterials[i].uniforms.uTime.value = elapsed;
    }

    // Animate atmospheric sunlit dust / pollen motes
    if (this.dustMotesMaterial) {
      this.dustMotesMaterial.uniforms.uTime.value = elapsed;
    }

    // Animate Sea-Monster Tentacles:
    // submerged (0..42%) -> telegraph (42%..62%) -> emerging (62%..72%) -> slapping (72%..90%) -> submerging (90%..100%)
    const shadowUniforms = this.waterMaterial
      ? (this.waterMaterial.uniforms.uTentacleShadows.value as THREE.Vector4[])
      : null;

    for (let i = 0; i < this.tentacles.length; i++) {
      const tent = this.tentacles[i];
      const cycle = tent.cycleDuration;
      const prevTimer = tent.timer;
      tent.timer = (tent.timer + dt) % cycle;
      if (tent.timer < prevTimer) {
        tent.slapTriggeredThisCycle = false;
        tent.slapSweepDir = tent.slapSweepDir === 1 ? -1 : 1;
      }

      const frac = tent.timer / cycle;
      const ringMat = tent.warningRing.material as THREE.MeshBasicMaterial;
      const shadowMat = tent.shadowDisc.material as THREE.MeshBasicMaterial;
      tent.prevState = tent.state;

      let shadowAmt = 0;
      if (frac < 0.42) {
        tent.state = 'submerged';
        tent.meshRoot.position.y = THREE.MathUtils.lerp(tent.meshRoot.position.y, -5.2, Math.min(1, dt * 5.0));
        tent.meshRoot.rotation.z = THREE.MathUtils.lerp(tent.meshRoot.rotation.z, 0, Math.min(1, dt * 4.0));
        ringMat.opacity = THREE.MathUtils.lerp(ringMat.opacity, 0.0, Math.min(1, dt * 5.0));
        shadowMat.opacity = THREE.MathUtils.lerp(shadowMat.opacity, 0.0, Math.min(1, dt * 5.0));
        shadowAmt = 0;
      } else if (frac < 0.62) {
        tent.state = 'telegraph';
        const p = (frac - 0.42) / 0.2;
        tent.meshRoot.position.y = THREE.MathUtils.lerp(tent.meshRoot.position.y, -3.7, Math.min(1, dt * 3.5));
        const pulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 6.0);
        ringMat.opacity = 0.22 + pulse * 0.35 + p * 0.25;
        tent.warningRing.scale.setScalar(0.75 + p * 0.55);
        shadowMat.opacity = 0.18 + p * 0.42;
        tent.shadowDisc.scale.setScalar(0.65 + p * 0.5);
        shadowAmt = 0.35 + p * 0.65;
      } else if (frac < 0.72) {
        tent.state = 'emerging';
        const p = (frac - 0.62) / 0.1;
        const ease = 1 - Math.pow(1 - p, 2.4);
        tent.meshRoot.position.y = -3.7 + ease * 3.95;
        // Wind-up lean back before the whip slap
        tent.strikeAngle = -tent.slapSweepDir * 0.9 * ease;
        tent.meshRoot.rotation.y = tent.strikeAngle;
        tent.meshRoot.rotation.z = -tent.slapSweepDir * 0.22 * ease;
        ringMat.opacity = 0.72 * (1 - p * 0.35);
        shadowMat.opacity = 0.58;
        shadowAmt = 0.9;
        if (tent.prevState === 'telegraph') {
          events.tentacleEmerges.push({ x: tent.spot.x, z: tent.spot.z });
        }
      } else if (frac < 0.9) {
        tent.state = 'slapping';
        const p = (frac - 0.72) / 0.18;
        // Fast whip arc across the river, followed by sway follow-through
        const whip = p < 0.45 ? Math.sin((p / 0.45) * Math.PI * 0.5) : 1.0 - Math.sin(((p - 0.45) / 0.55) * Math.PI * 0.35) * 0.25;
        tent.meshRoot.position.y = 0.25 + Math.sin(p * Math.PI) * 0.25;
        tent.strikeAngle = (-0.9 + whip * 2.2) * tent.slapSweepDir;
        tent.meshRoot.rotation.y = tent.strikeAngle;
        tent.meshRoot.rotation.z = Math.sin(p * Math.PI) * 0.42 * tent.slapSweepDir;
        ringMat.opacity = 0.45 * (1 - p * 0.5);
        shadowMat.opacity = 0.52 * (1 - p * 0.3);
        shadowAmt = 0.8 * (1 - p * 0.25);

        if (!tent.slapTriggeredThisCycle && p >= 0.22) {
          tent.slapTriggeredThisCycle = true;
          const dirX = Math.cos(tent.strikeAngle);
          const dirZ = Math.sin(tent.strikeAngle);
          events.tentacleSlaps.push({ x: tent.spot.x, z: tent.spot.z, dirX, dirZ });
        }
      } else {
        tent.state = 'submerging';
        const p = (frac - 0.9) / 0.1;
        tent.meshRoot.position.y = 0.25 - p * p * 5.45;
        tent.meshRoot.rotation.z = THREE.MathUtils.lerp(tent.meshRoot.rotation.z, 0, Math.min(1, dt * 6));
        ringMat.opacity = 0.25 * (1 - p);
        shadowMat.opacity = 0.35 * (1 - p);
        shadowAmt = 0.5 * (1 - p);
      }

      if (shadowUniforms && i < MAX_SHADER_SHADOWS) {
        shadowUniforms[i].set(tent.spot.x, tent.spot.z, tent.spot.reach * 0.95, shadowAmt);
      }
    }
    if (shadowUniforms) {
      for (let i = this.tentacles.length; i < MAX_SHADER_SHADOWS; i++) {
        shadowUniforms[i].set(999, 999, 1, 0);
      }
    }

    // Animate Floating Origami Lotus Bombs
    for (const bomb of this.lotusBombs) {
      bomb.bobPhase += dt * 2.2;
      const armMat = bomb.armRing.material as THREE.MeshBasicMaterial;
      const waveMat = bomb.waveRing.material as THREE.MeshBasicMaterial;

      if (bomb.state === 'idle') {
        bomb.modelRoot.visible = true;
        const bob = Math.sin(bomb.bobPhase) * 0.065;
        bomb.modelRoot.position.y = bob;
        bomb.modelRoot.rotation.y += dt * 0.42;
        bomb.modelRoot.scale.setScalar(1.0 + Math.sin(bomb.bobPhase * 1.3) * 0.03);
        armMat.opacity = 0.14 + Math.sin(bomb.bobPhase * 1.5) * 0.06;
        bomb.armRing.scale.setScalar(0.95 + Math.sin(bomb.bobPhase) * 0.08);
        for (const cm of bomb.coreMaterials) {
          cm.emissiveIntensity = 0.55 + Math.sin(bomb.bobPhase * 2.0) * 0.2;
        }
      } else if (bomb.state === 'arming') {
        bomb.armTimer += dt;
        const p = Math.min(1, bomb.armTimer / LOTUS_ARM_DURATION);
        const pulse = 0.5 + 0.5 * Math.sin(p * Math.PI * 10.0);
        bomb.modelRoot.visible = true;
        bomb.modelRoot.position.y = 0.08 + p * 0.22;
        bomb.modelRoot.rotation.y += dt * (2.5 + p * 8.0);
        bomb.modelRoot.scale.setScalar(1.0 + p * 0.34 + pulse * 0.12);
        armMat.opacity = 0.45 + pulse * 0.45;
        bomb.armRing.scale.setScalar(0.9 + p * 1.35);
        for (const cm of bomb.coreMaterials) {
          cm.emissiveIntensity = 1.2 + pulse * 2.4;
        }

        if (bomb.armTimer >= LOTUS_ARM_DURATION) {
          bomb.state = 'exploded';
          bomb.respawnTimer = bomb.def.respawnTime;
          bomb.waveAge = 0;
          bomb.modelRoot.visible = false;
          armMat.opacity = 0;
          bomb.waveRing.visible = true;
          bomb.waveRing.scale.setScalar(0.5);
          waveMat.opacity = 0.9;
          this.triggerWaterShockwave(bomb.def.x, bomb.def.z, bomb.def.blastRadius);
          events.lotusExplosions.push(bomb);
        }
      } else {
        // Exploded: expand 3D shockwave ring & count down re-bloom
        bomb.waveAge += dt;
        const waveDur = 0.82;
        if (bomb.waveAge < waveDur) {
          const wt = bomb.waveAge / waveDur;
          const ease = 1 - Math.pow(1 - wt, 2.2);
          bomb.waveRing.visible = true;
          bomb.waveRing.scale.setScalar(0.5 + ease * bomb.def.blastRadius);
          waveMat.opacity = (1 - wt) * 0.88;
        } else {
          bomb.waveRing.visible = false;
        }

        bomb.respawnTimer -= dt;
        if (bomb.respawnTimer <= 1.2 && bomb.respawnTimer > 0) {
          // Smooth origami re-bloom from beneath the water
          const bloomT = 1 - bomb.respawnTimer / 1.2;
          bomb.modelRoot.visible = true;
          bomb.modelRoot.scale.setScalar(0.15 + bloomT * 0.85);
          bomb.modelRoot.position.y = -0.35 * (1 - bloomT);
          bomb.modelRoot.rotation.y += dt * 1.8;
        } else if (bomb.respawnTimer <= 0) {
          bomb.state = 'idle';
          bomb.modelRoot.visible = true;
          bomb.modelRoot.scale.setScalar(1);
          bomb.modelRoot.position.y = 0;
        }
      }
    }

    return events;
  }
}
