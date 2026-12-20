import * as THREE from 'three';

export interface ProceduralPBRSet {
  color: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

export interface WaterDetailMaps {
  normalMap: THREE.CanvasTexture;
  causticMap: THREE.CanvasTexture;
}

export interface InkWallPBRSet {
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

export interface OrigamiRimOptions {
  /** Rim highlight tint color (hex) */
  rimColor: number;
  /** Rim highlight intensity multiplier */
  rimStrength: number;
  /** Fresnel exponent controlling rim sharpness (higher = tighter edge highlight) */
  rimPower?: number;
  /** Subtle warm paper subsurface wrap lift */
  paperWrap?: number;
  /** Strength of crisp screen-space origami fold crease-line shading (0..1) */
  creaseStrength?: number;
  /** Stable cache key suffix so Three.js shares compiled programs cleanly */
  cacheKey: string;
}

/**
 * Injects crisp Fresnel rim-lighting, screen-space origami crease-line shading (valley micro-shadow
 * + sunlit fold-edge ridge highlight), and subtle kozo paper subsurface wrap into a MeshStandardMaterial
 * via onBeforeCompile with a stable customProgramCacheKey (zero mid-gameplay shader recompiles).
 */
export function applyOrigamiRimShader(
  mat: THREE.MeshStandardMaterial,
  opts: OrigamiRimOptions,
): THREE.MeshStandardMaterial {
  const rimCol = new THREE.Color(opts.rimColor);
  const rimStrength = opts.rimStrength;
  const rimPower = opts.rimPower ?? 2.6;
  const paperWrap = opts.paperWrap ?? 0.09;
  const creaseStrength = opts.creaseStrength ?? 0.28;

  mat.customProgramCacheKey = () => `origami_rim_v2_${opts.cacheKey}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.uniforms.uPaperWrap = { value: paperWrap };
    shader.uniforms.uCreaseStrength = { value: creaseStrength };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform float uPaperWrap;
        uniform float uCreaseStrength;
        `,
      )
      .replace(
        '#include <dithering_fragment>',
        /* glsl */ `
        {
          vec3 vDir = normalize(vViewPosition);
          vec3 nDir = normalize(normal);
          float ndv = clamp(abs(dot(nDir, vDir)), 0.0, 1.0);

          // Crisp dual-lobe grazing Fresnel rim + translucent kozo paper edge sheen
          float rimTight = pow(1.0 - ndv, uRimPower) * uRimStrength;
          float rimSoft = pow(1.0 - ndv, max(1.3, uRimPower * 0.55)) * (uRimStrength * 0.28);

          // Screen-space geometric facet normal derivative detects every origami fold crease at pixel resolution
          vec3 geoN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          float creaseDelta = length(fwidth(geoN));
          float creaseMask = smoothstep(0.14, 0.72, creaseDelta) * uCreaseStrength;
          // Sunlit fold ridge highlight on upward/camera-facing edges, crisp ink-shadow darkening on recessed folds
          float upBias = clamp(geoN.y * 0.5 + 0.5, 0.0, 1.0);
          gl_FragColor.rgb *= (1.0 - creaseMask * mix(0.42, 0.14, upBias));
          gl_FragColor.rgb += uRimColor * (creaseMask * 0.24 * upBias);

          // Grazing-angle rim highlight + delicate handmade kozo paper subsurface wrap
          gl_FragColor.rgb += uRimColor * (rimTight + rimSoft);
          gl_FragColor.rgb += diffuseColor.rgb * uPaperWrap * (0.30 + 0.70 * (1.0 - ndv));
        }
        #include <dithering_fragment>
        `,
      );
  };
  return mat;
}

/** Fast deterministic hash in [0, 1) for seamless periodic lattice noise (power-of-2 period fast path) */
function hash2Pow2(ix: number, iy: number, mask: number, seed: number): number {
  const x = ix & mask;
  const y = iy & mask;
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Deterministic hash for arbitrary period (used by Voronoi caustics) */
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Smooth periodic value noise in [0, 1] with power-of-2 period */
function periodicNoisePow2(u: number, v: number, period: number, seed: number): number {
  const mask = period - 1;
  const x = u * period;
  const y = v * period;
  const ix = x | 0;
  const iy = y | 0;
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = hash2Pow2(ix, iy, mask, seed);
  const n10 = hash2Pow2(ix + 1, iy, mask, seed);
  const n01 = hash2Pow2(ix, iy + 1, mask, seed);
  const n11 = hash2Pow2(ix + 1, iy + 1, mask, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/** Multi-octave seamlessly tileable fBm in [0, 1] (basePeriod must be a power of 2) */
function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoisePow2(u, v, freq, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq <<= 1;
  }
  return sum / norm;
}

/**
 * Stamps seamlessly wrapped organic kozo mulberry fibers directly into a float heightfield
 * so raking sunlight catches real 3D normal & roughness relief on individual paper fibers.
 */
function stampKozoFibersIntoHeight(
  height: Float32Array,
  size: number,
  fiberCount: number,
  seedInit: number,
  amp: number,
  minLen: number,
  maxLen: number,
): void {
  const mask = size - 1;
  let seed = seedInit;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < fiberCount; i++) {
    const x0 = rand() * size;
    const y0 = rand() * size;
    const ang = rand() * Math.PI * 2;
    const curve = (rand() - 0.5) * 0.48;
    const len = minLen + rand() * (maxLen - minLen);
    const steps = Math.max(8, Math.round(len * 1.1));
    const ridgeSign = rand() > 0.25 ? 1 : -0.6;
    const fAmp = amp * (0.65 + rand() * 0.65) * ridgeSign;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const a = ang + curve * (t - 0.5);
      const px = (Math.round(x0 + Math.cos(a) * len * t) & mask);
      const py = (Math.round(y0 + Math.sin(a) * len * t) & mask);
      const taper = Math.sin(t * Math.PI);
      const delta = fAmp * taper;
      const idx = py * size + px;
      height[idx] = Math.min(1, Math.max(0, height[idx] + delta));
      // Soft 1px cross-fiber shoulder for anti-aliased normal slope
      const idxR = py * size + ((px + 1) & mask);
      const idxD = ((py + 1) & mask) * size + px;
      height[idxR] = Math.min(1, Math.max(0, height[idxR] + delta * 0.42));
      height[idxD] = Math.min(1, Math.max(0, height[idxD] + delta * 0.42));
    }
  }
}

/** Converts a float heightfield [0..1] into a crisp Sobel tangent-space normal CanvasTexture */
function heightToNormalTexture(
  height: Float32Array,
  size: number,
  strength: number,
  repeat: number,
  maxAniso: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const mask = size - 1;

  for (let y = 0; y < size; y++) {
    const ym1 = (y - 1) & mask;
    const yp1 = (y + 1) & mask;
    const row = y * size;
    const rowM = ym1 * size;
    const rowP = yp1 * size;

    for (let x = 0; x < size; x++) {
      const xm1 = (x - 1) & mask;
      const xp1 = (x + 1) & mask;

      const tl = height[rowM + xm1];
      const t = height[rowM + x];
      const tr = height[rowM + xp1];
      const l = height[row + xm1];
      const r = height[row + xp1];
      const bl = height[rowP + xm1];
      const b = height[rowP + x];
      const br = height[rowP + xp1];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);

      const idx = (row + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = maxAniso;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an ultra-crisp 1024x1024 seamlessly tileable cold-press kozo & cotton watercolor
 * paper terrain PBR set (albedo, Sobel normal with embossed mulberry fibers, roughness).
 */
export function createColdPressPaperTerrainPBR(maxAniso: number, repeat = 7): ProceduralPBRSet {
  const size = 1024;
  const invSize = 1 / size;
  const height = new Float32Array(size * size);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const colorCtx = colorCanvas.getContext('2d')!;
  const colorImg = colorCtx.createImageData(size, size);
  const cData = colorImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);
  const rData = roughImg.data;

  // 1. Base cold-press paper dimple & cotton tooth heightfield
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    const weaveV = Math.sin(v * Math.PI * 2 * 96) * 0.5 + 0.5;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      // Gentle broad wash undulation + fine archival cold-press tooth + crisp cotton micro-grain
      const wash = periodicFbm(u, v, 4, 3, 17);
      const tooth = periodicFbm(u, v, 32, 3, 73);
      const micro = periodicNoisePow2(u, v, 256, 191);
      const weaveU = Math.sin(u * Math.PI * 2 * 96) * 0.5 + 0.5;
      const weave = (weaveU + weaveV) * 0.045;

      height[row + x] = Math.min(1, Math.max(0, wash * 0.34 + tooth * 0.38 + micro * 0.20 + weave));
    }
  }

  // 2. Emboss dual-tier authentic kozo mulberry fibers (long primary threads + ultra-fine micro-fibrils)
  stampKozoFibersIntoHeight(height, size, 580, 90210, 0.145, 16, 46);
  stampKozoFibersIntoHeight(height, size, 640, 31415, 0.085, 6, 18);

  // 3. Derive archival albedo & roughness directly from the embossed fiber heightfield
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const hVal = height[row + x];
      const wash = periodicNoisePow2(u, v, 4, 17);
      const microPore = periodicNoisePow2(u, v, 512, 271);

      // Archival warm ivory paper with delicate pigment granulation in recessed valleys
      const grainShade = 0.905 + hVal * 0.115 + (microPore - 0.5) * 0.028 - (1 - wash) * 0.036;
      const warmShift = (wash - 0.5) * 9.5;
      const r = Math.min(255, Math.max(0, Math.round(248 * grainShade + warmShift)));
      const g = Math.min(255, Math.max(0, Math.round(242 * grainShade + warmShift * 0.6)));
      const b = Math.min(255, Math.max(0, Math.round(230 * grainShade - warmShift * 0.35)));

      const idx = (row + x) * 4;
      cData[idx] = r;
      cData[idx + 1] = g;
      cData[idx + 2] = b;
      cData[idx + 3] = 255;

      // Rough matte cotton valleys, crisply burnished silk-fiber crests
      const roughVal = Math.min(255, Math.max(138, Math.round(248 - hVal * 78 + (microPore - 0.5) * 16)));
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  // Delicate translucent kozo silk highlights seamlessly wrapped across tile borders
  colorCtx.save();
  let seed = 90210;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 480; i++) {
    const x0 = rand() * size;
    const y0 = rand() * size;
    const ang = rand() * Math.PI * 2;
    const len = 10 + rand() * 34;
    const cx = x0 + Math.cos(ang + 0.25) * (len * 0.5);
    const cy = y0 + Math.sin(ang + 0.25) * (len * 0.5);
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const isLight = rand() > 0.34;
    colorCtx.strokeStyle = isLight ? 'rgba(255,254,248,0.32)' : 'rgba(156,138,114,0.18)';
    colorCtx.lineWidth = 0.7 + rand() * 0.8;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        colorCtx.beginPath();
        colorCtx.moveTo(x0 + ox, y0 + oy);
        colorCtx.quadraticCurveTo(cx + ox, cy + oy, x1 + ox, y1 + oy);
        colorCtx.stroke();
      }
    }
  }
  colorCtx.restore();

  const color = new THREE.CanvasTexture(colorCanvas);
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(repeat, repeat);
  color.colorSpace = THREE.SRGBColorSpace;
  color.anisotropy = maxAniso;
  color.minFilter = THREE.LinearMipmapLinearFilter;
  color.magFilter = THREE.LinearFilter;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(repeat, repeat);
  roughness.anisotropy = maxAniso;
  roughness.minFilter = THREE.LinearMipmapLinearFilter;
  roughness.magFilter = THREE.LinearFilter;

  const normal = heightToNormalTexture(height, size, 2.75, repeat, maxAniso);

  return { color, normal, roughness };
}

/**
 * Generates ultra-crisp 1024x1024 Japanese washi / kozo origami paper PBR textures with
 * dual-tier embossed mulberry silk fibers, laid-screen chain lines, and crisp micro-tooth
 * for boats, shrines, docks, lotus mines, water lilies, dragon, and Kraken.
 */
export function createOrigamiWashiPBR(maxAniso: number, repeat = 2.4): ProceduralPBRSet {
  const size = 1024;
  const invSize = 1 / size;
  const height = new Float32Array(size * size);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const colorCtx = colorCanvas.getContext('2d')!;
  const colorImg = colorCtx.createImageData(size, size);
  const cData = colorImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);
  const rData = roughImg.data;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    const chainLine = Math.pow(Math.sin(v * Math.PI * 2 * 16) * 0.5 + 0.5, 10) * 0.045;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const base = periodicFbm(u, v, 8, 3, 307);
      const grain = periodicFbm(u, v, 32, 3, 419);
      const fine = periodicNoisePow2(u, v, 256, 521);
      const microTooth = periodicNoisePow2(u, v, 512, 673);
      // Delicate handmade washi laid-screen bamboo lines + cross chain-stitch ribs
      const laid = (Math.sin((u + v) * Math.PI * 2 * 80) * 0.5 + 0.5) * 0.068;
      height[row + x] = Math.min(
        1,
        Math.max(0, base * 0.25 + grain * 0.34 + fine * 0.20 + microTooth * 0.10 + laid + chainLine),
      );
    }
  }

  // Dual-tier embossed kozo mulberry silk threads (primary lustrous strands + crisp micro-fibrils)
  stampKozoFibersIntoHeight(height, size, 520, 4242, 0.165, 18, 56);
  stampKozoFibersIntoHeight(height, size, 720, 8819, 0.095, 6, 20);

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const hVal = height[row + x];
      const micro = periodicNoisePow2(u, v, 512, 911);
      // Neutral bright archival white so boat skin & origami tint colors stay vivid and accurate
      const shade = Math.min(255, Math.max(0, Math.round(231 + hVal * 24 + (micro - 0.5) * 6)));
      const idx = (row + x) * 4;
      cData[idx] = shade;
      cData[idx + 1] = Math.max(0, shade - 2);
      cData[idx + 2] = Math.max(0, shade - 5);
      cData[idx + 3] = 255;

      // Satin mulberry fiber crests + deep matte handmade cotton pulp valleys
      const roughVal = Math.min(255, Math.max(108, Math.round(232 - hVal * 88 + (micro - 0.5) * 18)));
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  // Delicate kozo/washi silk threads & tiny organic deckle flecks on albedo
  colorCtx.save();
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 460; i++) {
    const x0 = rand() * size;
    const y0 = rand() * size;
    const ang = rand() * Math.PI * 2;
    const len = 14 + rand() * 50;
    const cx = x0 + Math.cos(ang + 0.3) * (len * 0.5);
    const cy = y0 + Math.sin(ang + 0.3) * (len * 0.5);
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    colorCtx.strokeStyle = rand() > 0.30 ? 'rgba(255,255,252,0.38)' : 'rgba(182,172,156,0.22)';
    colorCtx.lineWidth = 0.72 + rand() * 0.85;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        colorCtx.beginPath();
        colorCtx.moveTo(x0 + ox, y0 + oy);
        colorCtx.quadraticCurveTo(cx + ox, cy + oy, x1 + ox, y1 + oy);
        colorCtx.stroke();
      }
    }
  }
  colorCtx.restore();

  const color = new THREE.CanvasTexture(colorCanvas);
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(repeat, repeat);
  color.colorSpace = THREE.SRGBColorSpace;
  color.anisotropy = maxAniso;
  color.minFilter = THREE.LinearMipmapLinearFilter;
  color.magFilter = THREE.LinearFilter;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(repeat, repeat);
  roughness.anisotropy = maxAniso;
  roughness.minFilter = THREE.LinearMipmapLinearFilter;
  roughness.magFilter = THREE.LinearFilter;

  const normal = heightToNormalTexture(height, size, 3.45, repeat, maxAniso);

  return { color, normal, roughness };
}

/**
 * Generates seamlessly tileable 1024x1024 high-frequency water micro-ripple normal map
 * and razor-crisp 512x512 multi-scale periodic Voronoi cellular caustic map for 8K-style 3D water.
 */
export function createWaterDetailMaps(maxAniso: number): WaterDetailMaps {
  const size = 1024;
  const invSize = 1 / size;
  const waveHeight = new Float32Array(size * size);
  const tau = Math.PI * 2;

  // Seamless periodic multi-directional capillary ripples + fine fBm turbulence + crisp micro-chop
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const w1 = Math.sin((u * 3 + v * 2) * tau) * 0.24;
      const w2 = Math.cos((u * 5 - v * 4) * tau + 0.8) * 0.20;
      const w3 = Math.sin((u * 11 + v * 7) * tau + 1.7) * 0.14;
      const w4 = Math.cos((u * 19 - v * 15) * tau + 2.4) * 0.10;
      const w5 = Math.sin((u * 37 + v * 29) * tau + 0.5) * 0.065;
      const w6 = Math.cos((u * 61 - v * 47) * tau + 1.1) * 0.035;
      const fbm = periodicFbm(u, v, 16, 4, 701) * 0.55;
      waveHeight[row + x] = 0.5 + (w1 + w2 + w3 + w4 + w5 + w6) * 0.44 + (fbm - 0.5) * 0.46;
    }
  }
  const normalMap = heightToNormalTexture(waveHeight, size, 4.9, 1, maxAniso);

  // Dual-scale seamless periodic Voronoi cellular caustics:
  // Primary 14x14 luminous web + secondary 26x26 fine optical interference filaments
  const cellsA = 14;
  const ptsAX = new Float32Array(cellsA * cellsA);
  const ptsAY = new Float32Array(cellsA * cellsA);
  for (let cy = 0; cy < cellsA; cy++) {
    for (let cx = 0; cx < cellsA; cx++) {
      const idx = cy * cellsA + cx;
      ptsAX[idx] = cx + 0.14 + hash2(cx, cy, cellsA, 811) * 0.72;
      ptsAY[idx] = cy + 0.14 + hash2(cx, cy, cellsA, 929) * 0.72;
    }
  }

  const cellsB = 26;
  const ptsBX = new Float32Array(cellsB * cellsB);
  const ptsBY = new Float32Array(cellsB * cellsB);
  for (let cy = 0; cy < cellsB; cy++) {
    for (let cx = 0; cx < cellsB; cx++) {
      const idx = cy * cellsB + cx;
      ptsBX[idx] = cx + 0.16 + hash2(cx, cy, cellsB, 1307) * 0.68;
      ptsBY[idx] = cy + 0.16 + hash2(cx, cy, cellsB, 1483) * 0.68;
    }
  }

  const evalVoronoiCaustic = (
    u: number,
    v: number,
    cells: number,
    px: Float32Array,
    py: Float32Array,
  ): number => {
    const gx = u * cells;
    const gy = v * cells;
    const baseCx = Math.floor(gx);
    const baseCy = Math.floor(gy);
    let d1 = 999;
    let d2 = 999;
    let d3 = 999;
    for (let oy = -1; oy <= 1; oy++) {
      const ny = (baseCy + oy + cells) % cells;
      const wrapY = baseCy + oy < 0 ? -cells : baseCy + oy >= cells ? cells : 0;
      for (let ox = -1; ox <= 1; ox++) {
        const nx = (baseCx + ox + cells) % cells;
        const wrapX = baseCx + ox < 0 ? -cells : baseCx + ox >= cells ? cells : 0;
        const idx = ny * cells + nx;
        const dx = px[idx] + wrapX - gx;
        const dy = py[idx] + wrapY - gy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) {
          d3 = d2;
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d3 = d2;
          d2 = d;
        } else if (d < d3) {
          d3 = d;
        }
      }
    }
    const diff = d2 - d1;
    const tripleDiff = d3 - d1;
    const sharpEdge = Math.max(0, 1 - diff * 5.8);
    const softHalo = Math.max(0, 1 - diff * 2.4);
    const nodeSpark = Math.max(0, 1 - tripleDiff * 4.2);
    return Math.min(
      1,
      Math.pow(sharpEdge, 2.8) * 0.96 + Math.pow(softHalo, 2.4) * 0.18 + Math.pow(nodeSpark, 3.1) * 0.62,
    );
  };

  const cSize = 512;
  const causticCanvas = document.createElement('canvas');
  causticCanvas.width = cSize;
  causticCanvas.height = cSize;
  const cCtx = causticCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(cSize, cSize);
  const data = cImg.data;

  for (let y = 0; y < cSize; y++) {
    const v = y / cSize;
    for (let x = 0; x < cSize; x++) {
      const u = x / cSize;
      // Pack primary coarse caustic web in R and fine micro-filament caustic web in G for multi-layer shader blending
      const webA = evalVoronoiCaustic(u, v, cellsA, ptsAX, ptsAY);
      const webB = evalVoronoiCaustic(u, v, cellsB, ptsBX, ptsBY);
      const pIdx = (y * cSize + x) * 4;
      data[pIdx] = Math.min(255, Math.round(webA * 255));
      data[pIdx + 1] = Math.min(255, Math.round(webB * 255));
      data[pIdx + 2] = Math.min(255, Math.round((webA * 0.65 + webB * 0.35) * 255));
      data[pIdx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);

  const causticMap = new THREE.CanvasTexture(causticCanvas);
  causticMap.wrapS = THREE.RepeatWrapping;
  causticMap.wrapT = THREE.RepeatWrapping;
  causticMap.anisotropy = maxAniso;
  causticMap.minFilter = THREE.LinearMipmapLinearFilter;
  causticMap.magFilter = THREE.LinearFilter;
  causticMap.needsUpdate = true;

  return { normalMap, causticMap };
}

/**
 * Generates 512x512 wet sumi-e calligraphy brush normal & roughness maps for drawn 3D ink walls.
 */
export function createInkWallPBR(maxAniso: number): InkWallPBRSet {
  const size = 512;
  const invSize = 1 / size;
  const height = new Float32Array(size * size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);
  const rData = roughImg.data;

  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      // Anisotropic sumi-e brush-bristle ridges along U + liquid ink surface meniscus along V
      const bristle = periodicFbm(u, v, 8, 3, 613);
      const fineBristle = periodicNoisePow2(u, v, 64, 829);
      const ripple = periodicFbm(u, v, 16, 2, 733);
      const streak = (Math.sin(v * Math.PI * 2 * 24 + bristle * 3.2) * 0.5 + 0.5) * 0.28;
      const h = Math.min(1, Math.max(0, bristle * 0.42 + fineBristle * 0.14 + ripple * 0.24 + streak));
      height[row + x] = h;

      // Wet glossy sumi-e lacquer crests (low roughness) + satin brush troughs
      const roughVal = Math.min(255, Math.max(26, Math.round(34 + (1 - h) * 92)));
      const idx = (row + x) * 4;
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }
  roughCtx.putImageData(roughImg, 0, 0);

  const normal = heightToNormalTexture(height, size, 3.6, 2, maxAniso);
  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(2, 2);
  roughness.anisotropy = maxAniso;
  roughness.minFilter = THREE.LinearMipmapLinearFilter;
  roughness.magFilter = THREE.LinearFilter;
  roughness.needsUpdate = true;

  return { normal, roughness };
}
