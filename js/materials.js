import * as THREE from '../vendor/three.module.js';

/**
 * Procedural PBR Material Library & Cozy Christmas Night Room IBL
 * Optimized for iPhone (iOS Safari 60fps, zero transmission double-pass overhead).
 */

// ---------------------------------------------------------------------------
// Deterministic Hash & Seamless Tileable 2D Noise / fBM
// ---------------------------------------------------------------------------
function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix, iy, seed) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function tileableValueNoise(x, y, px, py, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = fade(xf);
  const v = fade(yf);

  const x0 = xi >= 0 ? (xi < px ? xi : xi % px) : ((xi % px) + px) % px;
  const x1 = x0 + 1 === px ? 0 : x0 + 1;
  const y0 = yi >= 0 ? (yi < py ? yi : yi % py) : ((yi % py) + py) % py;
  const y1 = y0 + 1 === py ? 0 : y0 + 1;

  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);

  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

function tileableFbm(u, v, baseFreqX, baseFreqY, octaves, seed, persistence = 0.5) {
  let sum = 0;
  let amp = 1.0;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;
  for (let o = 0; o < octaves; o++) {
    sum += tileableValueNoise(u * fx, v * fy, fx, fy, seed + o * 97) * amp;
    norm += amp;
    amp *= persistence;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

function fbm1D(x, octaves, seed) {
  let sum = 0;
  let amp = 1.0;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    const xi = Math.floor(x * freq);
    const xf = x * freq - xi;
    const t = fade(xf);
    const a = hash2D(xi, o * 17, seed);
    const b = hash2D(xi + 1, o * 17, seed);
    sum += lerp(a, b, t) * amp;
    norm += amp;
    amp *= 0.54;
    freq *= 2.07;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------
// Canvas & Texture Conversion Utilities (Sobel Normal + Roughness)
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function configureTexture(tex, {
  colorSpace = THREE.NoColorSpace,
  wrap = THREE.RepeatWrapping,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 1,
} = {}) {
  tex.colorSpace = colorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a normalized [0..1] scalar height field into a seamless tangent-space
 * Sobel normal map CanvasTexture (linear NoColorSpace).
 * Fast closure-free direct array indexing for rapid cold-boot generation on mobile.
 */
function heightToNormalTexture(height, w, h, strength = 2.0, wrap = THREE.RepeatWrapping, repeatX = 1, repeatY = 1) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const tile = wrap === THREE.RepeatWrapping;
  const lastX = w - 1;
  const lastY = h - 1;

  for (let y = 0; y < h; y++) {
    const ym = y === 0 ? (tile ? lastY : 0) : y - 1;
    const yp = y === lastY ? (tile ? 0 : lastY) : y + 1;
    const ymOff = ym * w;
    const yOff = y * w;
    const ypOff = yp * w;

    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? (tile ? lastX : 0) : x - 1;
      const xp = x === lastX ? (tile ? 0 : lastX) : x + 1;

      const tl = height[ymOff + xm];
      const tc = height[ymOff + x];
      const tr = height[ymOff + xp];
      const ml = height[yOff + xm];
      const mr = height[yOff + xp];
      const bl = height[ypOff + xm];
      const bc = height[ypOff + x];
      const br = height[ypOff + xp];

      // 3x3 Sobel gradients
      const dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

      let nx = -dx * strength;
      let ny = dy * strength; // Canvas Y-down -> OpenGL tangent-space Y-up
      let nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (yOff + x) << 2;
      data[idx] = (nx * 127.5 + 127.5 + 0.5) | 0;
      data[idx + 1] = (ny * 127.5 + 127.5 + 0.5) | 0;
      data[idx + 2] = (nz * 127.5 + 127.5 + 0.5) | 0;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  return configureTexture(tex, { colorSpace: THREE.NoColorSpace, wrap, repeatX, repeatY, anisotropy: 1 });
}

/**
 * Converts a normalized [0..1] scalar array into a grayscale roughnessMap CanvasTexture.
 */
function scalarToGrayTexture(values, w, h, wrap = THREE.RepeatWrapping, repeatX = 1, repeatY = 1) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const total = w * h;

  for (let i = 0; i < total; i++) {
    const raw = values[i];
    const v = ((raw <= 0 ? 0 : raw >= 1 ? 1 : raw) * 255 + 0.5) | 0;
    const idx = i << 2;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  return configureTexture(tex, { colorSpace: THREE.NoColorSpace, wrap, repeatX, repeatY, anisotropy: 1 });
}

// ===========================================================================
// 1. COZY DARK CHRISTMAS NIGHT ROOM ENVIRONMENT (PMREM IBL)
// ===========================================================================
export function createEnvironment(renderer) {
  // 512x256 equirectangular source produces identical 256px/face PMREM reflections at 4x lower CPU/upload cost
  const W = 512;
  const H = 256;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Deep cozy Christmas night room base gradient (equirectangular sky -> walls -> dark walnut floor)
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0.0, '#050710');
  bg.addColorStop(0.28, '#0A0E1B');
  bg.addColorStop(0.47, '#14131E');
  bg.addColorStop(0.54, '#130E10');
  bg.addColorStop(0.75, '#09070B');
  bg.addColorStop(1.0, '#040407');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Helper: additive soft glowing reflection spot
  function addGlow(cx, cy, rInner, rOuter, colorInner, colorMid, colorEdge, scaleX = 1, scaleY = 1) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(cx, cy);
    ctx.scale(scaleX, scaleY);
    const g = ctx.createRadialGradient(0, 0, rInner, 0, 0, rOuter);
    g.addColorStop(0.0, colorInner);
    g.addColorStop(0.45, colorMid);
    g.addColorStop(1.0, colorEdge);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft warm table-lamp key reflection (balanced studio warmth — keeps smoked black acrylic neutral & clean)
  addGlow(W * 0.24, H * 0.30, 3, 82.5, 'rgba(255, 232, 198, 0.72)', 'rgba(220, 158, 92, 0.26)', 'rgba(0,0,0,0)', 1.25, 0.95);
  addGlow(W * 0.24, H * 0.29, 0, 26, 'rgba(255, 249, 238, 0.85)', 'rgba(255, 218, 168, 0.34)', 'rgba(0,0,0,0)');

  // Subtle warm cozy amber hearth/tree glow on opposite lower-mid side
  addGlow(W * 0.52, H * 0.46, 5, 87.5, 'rgba(255, 174, 92, 0.22)', 'rgba(155, 86, 36, 0.09)', 'rgba(0,0,0,0)', 1.5, 0.85);

  // Clean cool winter moonlight window rim reflection (upper-right / rear rim for crisp polycarbonate edges)
  addGlow(W * 0.78, H * 0.28, 5, 82.5, 'rgba(172, 210, 255, 0.62)', 'rgba(84, 128, 192, 0.24)', 'rgba(0,0,0,0)', 0.9, 1.35);
  // Soft cool moonlight windowpane highlight bands (universal Canvas2D gradients, zero ctx.filter dependency on iOS)
  addGlow(W * 0.755, H * 0.25, 2, 31, 'rgba(186, 220, 255, 0.30)', 'rgba(128, 174, 232, 0.14)', 'rgba(0,0,0,0)', 0.55, 1.45);
  addGlow(W * 0.805, H * 0.25, 2, 31, 'rgba(186, 220, 255, 0.26)', 'rgba(128, 174, 232, 0.12)', 'rgba(0,0,0,0)', 0.55, 1.45);

  // Warm golden & amber Christmas fairy-light garlands draped across the room walls
  const rng = createRng(1225);
  const palettes = [
    ['rgba(255, 248, 226, 0.98)', 'rgba(255, 210, 120, 0.55)'],
    ['rgba(255, 226, 150, 0.95)', 'rgba(255, 164, 72, 0.50)'],
    ['rgba(255, 198, 112, 0.90)', 'rgba(240, 128, 48, 0.44)'],
  ];

  // Two draped garlands around the room horizon
  for (let strand = 0; strand < 2; strand++) {
    const count = 26;
    const baseY = strand === 0 ? H * 0.36 : H * 0.44;
    const sag = strand === 0 ? 22 : 15;
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      const x = u * W;
      const drape = Math.sin(u * Math.PI * (strand === 0 ? 3 : 4) + strand * 1.1);
      const y = baseY + Math.abs(drape) * sag + (rng() - 0.5) * 7;
      const radius = 5 + rng() * 8;
      const [c0, c1] = palettes[i % palettes.length];
      addGlow(x, y, 0.5, radius * 2.2, c0, c1, 'rgba(0,0,0,0)');
      addGlow(x, y, 0, radius * 0.45, 'rgba(255, 255, 245, 0.95)', c0, 'rgba(0,0,0,0)');
    }
  }

  // Soft overhead warm ceiling bounce so top bevels of box/cassette catch subtle specular sheen
  addGlow(W * 0.5, H * 0.08, 6, 110, 'rgba(255, 218, 168, 0.22)', 'rgba(130, 108, 95, 0.09)', 'rgba(0,0,0,0)', 2.4, 0.55);

  // Subtle dark warm wooden table reflection bounce in lower hemisphere
  addGlow(W * 0.32, H * 0.72, 4, 90, 'rgba(110, 68, 38, 0.24)', 'rgba(55, 32, 18, 0.08)', 'rgba(0,0,0,0)', 1.8, 0.7);

  const equirectTex = new THREE.CanvasTexture(canvas);
  equirectTex.mapping = THREE.EquirectangularReflectionMapping;
  equirectTex.colorSpace = THREE.SRGBColorSpace;
  equirectTex.needsUpdate = true;

  let envMap = equirectTex;
  let pmremRT = null;

  if (renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    pmremRT = pmrem.fromEquirectangular(equirectTex);
    envMap = pmremRT.texture;
    equirectTex.dispose();
    pmrem.dispose();
  }

  return {
    envMap,
    dispose() {
      if (pmremRT) {
        pmremRT.dispose();
        pmremRT = null;
      } else {
        equirectTex.dispose();
      }
    },
  };
}

// ===========================================================================
// PROCEDURAL PBR TEXTURE GENERATORS
// ===========================================================================

/**
 * Dark Satin Walnut Wood (512x512 seamless map + subtle Sobel normalMap + satin roughnessMap)
 * Straighter, natural fine-grained walnut planks — zero liquid ripple artifacts.
 */
function buildWoodTextures(aniso = 4) {
  const S = 512;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    // Subtle 3-plank tonal banding along V with whisper-soft join line
    const plankIdx = Math.floor(v * 3.0);
    const plankLocal = (v * 3.0) - plankIdx;
    const plankToneOffset = plankIdx === 1 ? -0.045 : plankIdx === 2 ? 0.035 : 0.0;
    const edgeDist = Math.min(plankLocal, 1.0 - plankLocal);
    const seamDip = edgeDist < 0.014 ? (1.0 - edgeDist / 0.014) : 0.0;

    for (let x = 0; x < S; x++) {
      const u = x / S;

      // Very gentle longitudinal warp (straighter real walnut lumber grain, never wavy puddles)
      const gentleWarp = (tileableFbm(u, v, 2, 4, 3, 101 + plankIdx * 17, 0.5) - 0.5) * 0.42;
      const ringCoord = v * 14.0 + gentleWarp + Math.sin(u * Math.PI * 2 + plankIdx * 1.9) * 0.08;
      const ringPrimary = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 2);
      const ringFine = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 6.0 + gentleWarp * 2.5);
      const grain = Math.pow(ringPrimary, 0.85) * 0.62 + ringFine * 0.38;

      // Fine straight horizontal wood fibers & delicate micro-pores
      const fibers = tileableFbm(u, v, 3, 48, 3, 303, 0.52);
      const microPores = tileableFbm(u, v, 12, 96, 2, 404, 0.5);
      const poreDip = microPores < 0.24 ? (0.24 - microPores) * 1.35 : 0.0;
      const boardCloud = tileableFbm(u, v, 2, 3, 2, 505, 0.5);

      const tone = clamp01(
        grain * 0.42 +
        fibers * 0.36 +
        boardCloud * 0.22 +
        plankToneOffset -
        poreDip * 0.22 -
        seamDip * 0.35
      );

      // Rich understated dark espresso-walnut (#160F0B dark veins -> #352318 warm satin walnut)
      const r = lerp(21, 56, tone) + (fibers - 0.5) * 6;
      const g = lerp(14, 37, tone) + (fibers - 0.5) * 4;
      const b = lerp(10, 25, tone) + (fibers - 0.5) * 2.5;

      const idx = (y * S + x) * 4;
      data[idx] = Math.round(clamp01(r / 255) * 255);
      data[idx + 1] = Math.round(clamp01(g / 255) * 255);
      data[idx + 2] = Math.round(clamp01(b / 255) * 255);
      data[idx + 3] = 255;

      // Subtle fine micro-relief ONLY (no big undulating waves!)
      height[y * S + x] = clamp01(0.55 + (fibers - 0.5) * 0.28 + (ringFine - 0.5) * 0.10 - poreDip * 0.32 - seamDip * 0.45);
      // Soft matte-satin hand-rubbed walnut oil finish (multiplied by roughness: 0.65)
      rough[y * S + x] = clamp01(0.84 + (1.0 - fibers) * 0.10 + poreDip * 0.22 + seamDip * 0.15);
    }
  }

  ctx.putImageData(img, 0, 0);
  const map = configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.RepeatWrapping,
    repeatX: 4,
    repeatY: 3,
    anisotropy: aniso,
  });
  const normalMap = heightToNormalTexture(height, S, S, 0.65, THREE.RepeatWrapping, 4, 3);
  const roughnessMap = scalarToGrayTexture(rough, S, S, THREE.RepeatWrapping, 4, 3);

  return { map, normalMap, roughnessMap };
}

/**
 * Matte Fibrous Pearl-Ivory Gift Wrapping Paper (512x512 seamless)
 * Neutral high-key fiber map tinted by material.color (#EFECE4) so exact pearl-ivory is preserved.
 */
function buildWrappingPaperTextures(aniso = 4) {
  const S = 512;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      // Soft cotton-pulp broad cloudiness + fine paper tooth + faint laid paper ribbing
      const pulp = tileableFbm(u, v, 4, 4, 4, 111, 0.55);
      const tooth = tileableFbm(u, v, 24, 24, 3, 222, 0.52);
      const laid = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 48 + pulp * 1.4);

      const hVal = clamp01(pulp * 0.42 + tooth * 0.48 + laid * 0.10);
      height[y * S + x] = hVal;
      rough[y * S + x] = clamp01(0.84 + (1.0 - tooth) * 0.14 + (pulp - 0.5) * 0.06);

      // Luminous near-white warm ivory variation (241..255) so material.color #EFECE4 renders true!
      const luma = 242 + (pulp - 0.5) * 10 + (tooth - 0.5) * 8 + (laid - 0.5) * 3;
      const idx = (y * S + x) * 4;
      data[idx] = Math.round(clamp01((luma + 1.5) / 255) * 255);
      data[idx + 1] = Math.round(clamp01(luma / 255) * 255);
      data[idx + 2] = Math.round(clamp01((luma - 2.5) / 255) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Overlay delicate crisscrossing cellulose paper fibers (wrapped seamlessly across edges!)
  const rng = createRng(7701);
  ctx.lineCap = 'round';
  for (let i = 0; i < 650; i++) {
    const x0 = rng() * S;
    const y0 = rng() * S;
    const ang = rng() * Math.PI * 2;
    const len = 5 + rng() * 19;
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const isLight = rng() < 0.58;
    ctx.strokeStyle = isLight
      ? `rgba(255, 254, 250, ${0.14 + rng() * 0.20})`
      : `rgba(206, 198, 184, ${0.10 + rng() * 0.16})`;
    ctx.lineWidth = 0.55 + rng() * 0.85;

    // Tile wrap so fibers never cut off at borders
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        if (x0 + ox < -24 || x0 + ox > S + 24 || y0 + oy < -24 || y0 + oy > S + 24) continue;
        ctx.beginPath();
        ctx.moveTo(x0 + ox, y0 + oy);
        ctx.lineTo(x1 + ox, y1 + oy);
        ctx.stroke();
      }
    }

    // Imprint micro-fiber relief directly into height field!
    const steps = Math.ceil(len);
    const deltaH = isLight ? 0.055 : -0.04;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = ((Math.round(lerp(x0, x1, t)) % S) + S) % S;
      const py = ((Math.round(lerp(y0, y1, t)) % S) + S) % S;
      height[py * S + px] = clamp01(height[py * S + px] + deltaH);
    }
  }

  const map = configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.RepeatWrapping,
    repeatX: 2,
    repeatY: 2,
    anisotropy: aniso,
  });
  const normalMap = heightToNormalTexture(height, S, S, 1.55, THREE.RepeatWrapping, 2, 2);
  const roughnessMap = scalarToGrayTexture(rough, S, S, THREE.RepeatWrapping, 2, 2);

  return { map, normalMap, roughnessMap, baseCanvas: canvas };
}

/**
 * Irregular Organic Jagged-Fiber Torn Paper Variants (6 distinct variants!)
 * NEVER straight lines: fractal multi-octave jagged tear contour + protruding micro-fibers
 * + darkened raw torn-pulp edge shading on matching albedo map.
 */
function buildTornPaperVariants(paperBaseCanvas, aniso = 4) {
  const S = 256;
  const variantCount = 6;
  const variants = [];

  for (let vIdx = 0; vIdx < variantCount; vIdx++) {
    const rng = createRng(8100 + vIdx * 313);
    const alphaCanvas = makeCanvas(S, S);
    const aCtx = alphaCanvas.getContext('2d');
    const aImg = aCtx.createImageData(S, S);
    const aData = aImg.data;

    // Clone base fibrous paper canvas so we can darken the jagged torn deckle edge organically
    const colorCanvas = makeCanvas(S, S);
    const cCtx = colorCanvas.getContext('2d');
    cCtx.drawImage(paperBaseCanvas, 0, 0, S, S);
    const cImg = cCtx.getImageData(0, 0, S, S);
    const cData = cImg.data;

    // Precompute jagged fractal displacement tables for organic, never-straight edges
    const edgeA = new Float32Array(S);
    const edgeB = new Float32Array(S);
    const seedA = 900 + vIdx * 71;
    const seedB = 1400 + vIdx * 83;
    for (let i = 0; i < S; i++) {
      const t = i / S;
      // Combine smooth wave + sharp multi-octave fBM jaggedness + cellulose tear teeth
      const jaggedA = (fbm1D(t * 7.5 + vIdx * 2.1, 5, seedA) - 0.5) * 0.24 +
                      (fbm1D(t * 28.0 + vIdx * 5.3, 3, seedA + 19) - 0.5) * 0.055;
      const jaggedB = (fbm1D(t * 8.2 + vIdx * 3.7, 5, seedB) - 0.5) * 0.24 +
                      (fbm1D(t * 31.0 + vIdx * 1.9, 3, seedB + 29) - 0.5) * 0.055;
      edgeA[i] = jaggedA;
      edgeB[i] = jaggedB;
    }

    const signedDist = new Float32Array(S * S);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        let d = 1.0; // > 0 inside paper, < 0 torn away

        if (vIdx === 0) {
          // Variant 0: Jagged diagonal corner/side tear across upper-right
          const diag = (u * 0.72 + (1 - v) * 0.62) - 0.86;
          const idx = Math.min(S - 1, Math.max(0, Math.floor(((u + v) * 0.5) * S)));
          d = -(diag + edgeA[idx]);
          // Also slightly ragged bottom-left edge
          d = Math.min(d, (u - 0.03 + edgeB[y] * 0.28), (1 - v - 0.03 + edgeA[x] * 0.28));
        } else if (vIdx === 1) {
          // Variant 1: Opposite sweeping ragged tear across left/top with protruding jagged tongue
          const diag = ((1 - u) * 0.68 + (1 - v) * 0.65) - 0.82;
          const idx = Math.min(S - 1, Math.max(0, Math.floor(((1 - u + v) * 0.5) * S)));
          d = -(diag + edgeA[idx] * 1.15);
          d = Math.min(d, (1 - u - 0.04 + edgeB[y] * 0.30));
        } else if (vIdx === 2) {
          // Variant 2: Organic torn strip (ragged jagged top AND bottom edges, great for curling strips!)
          const topCut = v - (0.14 + edgeA[x] * 0.85);
          const botCut = (0.86 + edgeB[x] * 0.85) - v;
          const leftCut = u - (0.04 + edgeB[y] * 0.32);
          const rightCut = (0.96 + edgeA[y] * 0.32) - u;
          d = Math.min(topCut, botCut, leftCut, rightCut);
        } else if (vIdx === 3) {
          // Variant 3: Deep asymmetric V-notch rip into center of panel
          const wave = 0.52 + edgeA[y] * 0.95 - Math.abs(v - 0.48) * 0.55;
          const sideCut = wave - u;
          const topRagged = v - (0.06 + edgeB[x] * 0.35);
          const botRagged = (0.94 + edgeA[x] * 0.35) - v;
          d = Math.min(sideCut, topRagged, botRagged);
        } else if (vIdx === 4) {
          // Variant 4: Dramatic S-curve jagged horizontal-diagonal peel
          const sCurve = 0.48 + 0.14 * Math.sin(u * Math.PI * 1.8) + edgeA[x] * 1.05;
          const mainRip = v - sCurve;
          const sideL = u - (0.04 + edgeB[y] * 0.30);
          const sideR = (0.96 + edgeA[y] * 0.30) - u;
          d = Math.min(mainRip, sideL, sideR, 0.96 - v + edgeB[x] * 0.25);
        } else {
          // Variant 5: Ragged torn shard / flap with organic serrated perimeter all around
          const cx = u - 0.5;
          const cy = v - 0.5;
          const ang = (Math.atan2(cy, cx) + Math.PI) / (Math.PI * 2);
          const aIdx = Math.min(S - 1, Math.max(0, Math.floor(ang * S)));
          const r = Math.sqrt(cx * cx * 0.9 + cy * cy * 1.15);
          const maxR = 0.41 + edgeA[aIdx] * 0.52 + edgeB[(aIdx * 3) % S] * 0.18;
          d = maxR - r;
        }

        // Add fine pixel-level fiber roughness along the contour so it's never razor-smooth
        const micro = (hash2D(x, y, 500 + vIdx * 13) - 0.5) * 0.016;
        const dMicro = d + micro;
        signedDist[y * S + x] = dMicro;

        // Sharp fibrous alpha transition around d = 0
        const alpha = clamp01((dMicro + 0.008) / 0.018);
        const idx = (y * S + x) * 4;
        const aByte = Math.round(alpha * 255);
        aData[idx] = aByte;
        aData[idx + 1] = aByte;
        aData[idx + 2] = aByte;
        aData[idx + 3] = 255;

        // Darken & warm-tint the raw torn cellulose fiber edge (0 < d < 0.045) for physical deckle depth!
        if (dMicro > -0.01 && dMicro < 0.048) {
          const edgeProximity = 1.0 - clamp01(dMicro / 0.048);
          const fiberGrain = hash2D(x >> 1, y >> 1, 777 + vIdx);
          const shadow = 1.0 - edgeProximity * (0.20 + 0.11 * fiberGrain);
          cData[idx] = Math.round(cData[idx] * shadow);
          cData[idx + 1] = Math.round(cData[idx + 1] * (shadow - edgeProximity * 0.025));
          cData[idx + 2] = Math.round(cData[idx + 2] * (shadow - edgeProximity * 0.055));
        }
      }
    }

    aCtx.putImageData(aImg, 0, 0);
    cCtx.putImageData(cImg, 0, 0);

    // Paint hundreds of delicate protruding cellulose fiber wisps right along the tear boundary!
    aCtx.lineCap = 'round';
    cCtx.lineCap = 'round';
    for (let y = 4; y < S - 4; y += 2) {
      for (let x = 4; x < S - 4; x += 2) {
        const d = signedDist[y * S + x];
        if (Math.abs(d) < 0.011 && rng() < 0.24) {
          const ang = rng() * Math.PI * 2;
          const len = 3 + rng() * 9;
          const x1 = x + Math.cos(ang) * len;
          const y1 = y + Math.sin(ang) * len;
          const w = 0.6 + rng() * 1.1;

          // Bright white hair fiber in alphaMap so alphaTest catches real feathery teeth!
          aCtx.strokeStyle = `rgba(255,255,255,${0.48 + rng() * 0.45})`;
          aCtx.lineWidth = w;
          aCtx.beginPath();
          aCtx.moveTo(x, y);
          aCtx.lineTo(x1, y1);
          aCtx.stroke();

          // Slightly darker warm raw-pulp fiber color in colorMap
          cCtx.strokeStyle = `rgba(198,186,168,${0.32 + rng() * 0.35})`;
          cCtx.lineWidth = w;
          cCtx.beginPath();
          cCtx.moveTo(x, y);
          cCtx.lineTo(x1, y1);
          cCtx.stroke();
        }
      }
    }

    const alphaMap = configureTexture(new THREE.CanvasTexture(alphaCanvas), {
      colorSpace: THREE.NoColorSpace,
      wrap: THREE.ClampToEdgeWrapping,
      repeatX: 1,
      repeatY: 1,
      anisotropy: 1,
    });
    const map = configureTexture(new THREE.CanvasTexture(colorCanvas), {
      colorSpace: THREE.SRGBColorSpace,
      wrap: THREE.ClampToEdgeWrapping,
      repeatX: 1,
      repeatY: 1,
      anisotropy: aniso,
    });

    variants.push({ alphaMap, map });
  }

  return variants;
}

/**
 * Matte Deep Midnight-Navy Linen-Textured Rigid Gift Box (512x512 seamless)
 */
function buildBoxCardboardTextures(aniso = 4) {
  const S = 256;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;

      // Fine luxury bookcloth linen weave (high-frequency orthogonal warp + weft threads)
      const warpPhase = u * Math.PI * 2 * 48;
      const weftPhase = v * Math.PI * 2 * 48;
      const warp = 0.5 + 0.5 * Math.cos(warpPhase);
      const weft = 0.5 + 0.5 * Math.cos(weftPhase);
      const checker = ((Math.floor(u * 48) + Math.floor(v * 48)) & 1) === 0;
      const weave = checker ? (warp * 0.72 + weft * 0.28) : (weft * 0.72 + warp * 0.28);

      const slubX = tileableFbm(u, v, 4, 24, 2, 601, 0.5);
      const slubY = tileableFbm(u, v, 24, 4, 2, 602, 0.5);
      const boardGrain = tileableFbm(u, v, 8, 8, 3, 603, 0.55);

      const hVal = clamp01(weave * 0.50 + (slubX + slubY) * 0.16 + boardGrain * 0.18);
      height[y * S + x] = hVal;
      rough[y * S + x] = clamp01(0.86 + (1.0 - weave) * 0.12 + (boardGrain - 0.5) * 0.05);

      // High-key neutral map (218..255) so material.color #151B28 preserves rich matte midnight-navy
      const shade = Math.round(clamp01((222 + weave * 24 + (boardGrain - 0.5) * 12) / 255) * 255);
      const idx = (y * S + x) * 4;
      data[idx] = shade;
      data[idx + 1] = shade;
      data[idx + 2] = Math.min(255, shade + 4);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const map = configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.RepeatWrapping,
    repeatX: 3,
    repeatY: 3,
    anisotropy: aniso,
  });
  const normalMap = heightToNormalTexture(height, S, S, 1.0, THREE.RepeatWrapping, 3, 3);
  const roughnessMap = scalarToGrayTexture(rough, S, S, THREE.RepeatWrapping, 3, 3);

  return { map, normalMap, roughnessMap };
}

/**
 * Dark Velvety Box Interior (256x256 seamless flocked matte paper/velvet)
 */
function buildBoxInteriorTextures() {
  const S = 256;
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const flock = tileableFbm(u, v, 16, 16, 4, 707, 0.58);
      const nap = tileableFbm(u, v, 4, 4, 2, 708, 0.5);
      height[y * S + x] = clamp01(flock * 0.72 + nap * 0.28);
      rough[y * S + x] = clamp01(0.90 + (1.0 - flock) * 0.10);
    }
  }

  const normalMap = heightToNormalTexture(height, S, S, 1.15, THREE.RepeatWrapping, 2, 2);
  const roughnessMap = scalarToGrayTexture(rough, S, S, THREE.RepeatWrapping, 2, 2);
  return { normalMap, roughnessMap };
}

/**
 * Silver-Blue Woven Satin Ribbon (512x512 seamless twill weave + silky sheen modulation)
 */
function buildSatinRibbonTextures(aniso = 4) {
  const S = 256;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;

      // Fine diagonal satin twill rib + longitudinal silk warp threads
      const twill = 0.5 + 0.5 * Math.sin((u * 96 + v * 48) * Math.PI * 2);
      const warpFine = 0.5 + 0.5 * Math.sin(u * 128 * Math.PI * 2);
      const weftMicro = 0.5 + 0.5 * Math.sin(v * 64 * Math.PI * 2);
      const silkFlow = tileableFbm(u, v, 3, 12, 3, 811, 0.5);

      const hVal = clamp01(twill * 0.44 + warpFine * 0.34 + weftMicro * 0.12 + silkFlow * 0.10);
      height[y * S + x] = hVal;
      // Satin threads have sleek glossy crests and slightly softer troughs
      rough[y * S + x] = clamp01(0.76 + (1.0 - twill) * 0.18 + (1.0 - warpFine) * 0.08);

      // Luminous neutral silver-tinted silk weave map so #7298C2 shines richly
      const lum = clamp01((224 + twill * 18 + warpFine * 10 + (silkFlow - 0.5) * 14) / 255);
      const idx = (y * S + x) * 4;
      data[idx] = Math.round(lum * 246);
      data[idx + 1] = Math.round(lum * 251);
      data[idx + 2] = Math.round(lum * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const map = configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.RepeatWrapping,
    repeatX: 2,
    repeatY: 6,
    anisotropy: aniso,
  });
  const normalMap = heightToNormalTexture(height, S, S, 1.35, THREE.RepeatWrapping, 2, 6);
  const roughnessMap = scalarToGrayTexture(rough, S, S, THREE.RepeatWrapping, 2, 6);

  return { map, normalMap, roughnessMap };
}

/**
 * Smoked Polycarbonate Micro-Texture (256x256 seamless fine injection-molded finish)
 */
function buildPolycarbonateTextures(seed, stippleStrength = 0.4, minRough = 0.84, baseFreq = 48, repeat = 3) {
  const S = 256;
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const micro = tileableFbm(u, v, baseFreq, baseFreq, 2, seed, 0.52);
      const flow = tileableFbm(u, v, 4, 4, 2, seed + 41, 0.5);
      height[y * S + x] = clamp01(micro * 0.68 + flow * 0.32);
      rough[y * S + x] = clamp01(minRough + (1.0 - minRough) * (micro * 0.65 + flow * 0.35));
    }
  }

  const normalMap = heightToNormalTexture(height, S, S, stippleStrength, THREE.RepeatWrapping, repeat, repeat);
  const roughnessMap = scalarToGrayTexture(rough, S, S, THREE.RepeatWrapping, repeat, repeat);
  return { normalMap, roughnessMap };
}

/**
 * Clear Acrylic Viewing Window with Fine White/Silver Measurement Graduation Ticks (640x200, 3.2:1 exact)
 */
function buildCassetteWindowTextures(aniso = 4) {
  const W = 640;
  const H = 200;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Subtle crystal clear-smoked acrylic tint base (alpha=1 so material opacity: 0.34 stays crisp!)
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0.0, '#1D2534');
  grad.addColorStop(0.45, '#111622');
  grad.addColorStop(1.0, '#1B2230');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle diagonal optical glass reflection band
  ctx.save();
  const sheen = ctx.createLinearGradient(W * 0.14, 0, W * 0.56, H);
  sheen.addColorStop(0.0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.48, 'rgba(220,236,255,0.16)');
  sheen.addColorStop(0.54, 'rgba(255,255,255,0.22)');
  sheen.addColorStop(0.66, 'rgba(220,236,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Emissive mask canvas so white/silver graduation ticks read crisply through translucent acrylic
  const emCanvas = makeCanvas(W, H);
  const eCtx = emCanvas.getContext('2d');
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, W, H);

  function drawTicks(targetCtx, strokeColor, textColor) {
    targetCtx.save();
    targetCtx.strokeStyle = strokeColor;
    targetCtx.fillStyle = textColor;

    // Fine recessed perimeter frame hairline
    targetCtx.lineWidth = 1.8;
    targetCtx.strokeRect(8, 8, W - 16, H - 16);

    // Classic 90s TDK/Maxell precision tape-remaining graduation scale along center band
    const leftX = 112;
    const rightX = W - 112;
    const midY = H * 0.50;
    const totalTicks = 20;

    targetCtx.lineWidth = 1.6;
    targetCtx.beginPath();
    targetCtx.moveTo(leftX, midY);
    targetCtx.lineTo(rightX, midY);
    targetCtx.stroke();

    for (let i = 0; i <= totalTicks; i++) {
      const x = lerp(leftX, rightX, i / totalTicks);
      const isMajor = i % 5 === 0;
      const isCenter = i === 10;
      const h = isCenter ? 26 : isMajor ? 19 : 11;
      targetCtx.lineWidth = isCenter ? 2.5 : isMajor ? 2.0 : 1.3;
      targetCtx.beginPath();
      targetCtx.moveTo(x, midY - h);
      targetCtx.lineTo(x, midY + (isMajor ? 6 : 3));
      targetCtx.stroke();
    }

    // Precision scale numerals (100 · 50 · 0)
    targetCtx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'top';
    targetCtx.fillText('100', leftX, midY + 12);
    targetCtx.fillText('50', (leftX + rightX) * 0.5, midY + 12);
    targetCtx.fillText('0', rightX, midY + 12);

    // Subtle directional rewind/play micro-triangles flanking scale
    targetCtx.beginPath();
    targetCtx.moveTo(leftX - 32, midY);
    targetCtx.lineTo(leftX - 20, midY - 7);
    targetCtx.lineTo(leftX - 20, midY + 7);
    targetCtx.closePath();
    targetCtx.fill();

    targetCtx.beginPath();
    targetCtx.moveTo(rightX + 32, midY);
    targetCtx.lineTo(rightX + 20, midY - 7);
    targetCtx.lineTo(rightX + 20, midY + 7);
    targetCtx.closePath();
    targetCtx.fill();

    targetCtx.restore();
  }

  drawTicks(ctx, 'rgba(242, 247, 255, 0.94)', 'rgba(242, 247, 255, 0.94)');
  drawTicks(eCtx, 'rgba(210, 228, 255, 0.85)', 'rgba(210, 228, 255, 0.85)');

  const map = configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.ClampToEdgeWrapping,
    repeatX: 1,
    repeatY: 1,
    anisotropy: aniso,
  });
  const emissiveMap = configureTexture(new THREE.CanvasTexture(emCanvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.ClampToEdgeWrapping,
    repeatX: 1,
    repeatY: 1,
    anisotropy: aniso,
  });

  return { map, emissiveMap };
}

/**
 * Brushed Dark Steel Screw Texture (128x128 radial/linear brushed steel)
 */
function buildBrushedSteelTextures() {
  const S = 128;
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S - 0.5;
    for (let x = 0; x < S; x++) {
      const u = x / S - 0.5;
      const r = Math.sqrt(u * u + v * v);
      const ang = (Math.atan2(v, u) + Math.PI) / (Math.PI * 2);
      const radialBrush = tileableFbm(r * 2.0, ang, 32, 4, 2, 911, 0.5);
      height[y * S + x] = radialBrush;
      rough[y * S + x] = clamp01(0.75 + radialBrush * 0.25);
    }
  }

  return {
    normalMap: heightToNormalTexture(height, S, S, 1.1, THREE.RepeatWrapping, 1, 1),
    roughnessMap: scalarToGrayTexture(rough, S, S, THREE.RepeatWrapping, 1, 1),
  };
}

/**
 * Magnetic Ferric Oxide Tape Pack (512x512 smooth mipmap-safe concentric wound-tape rings)
 * Tuned frequency (~30 rings) & soft Sobel gradients to eliminate specular Moiré/firefly aliasing.
 */
function buildMagneticTapeTextures(aniso = 4) {
  const S = 512;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  // Smooth deterministic radial wind-band variation (low-pass smoothed so zero pixel speckle)
  const rng = createRng(9902);
  const rawBand = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    rawBand[i] = 0.5 + 0.28 * Math.sin(i * 0.72) + (rng() - 0.5) * 0.24;
  }
  const ringProfile = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const a = rawBand[Math.max(0, i - 1)];
    const b = rawBand[i];
    const c = rawBand[Math.min(255, i + 1)];
    ringProfile[i] = (a + 2 * b + c) * 0.25;
  }

  for (let y = 0; y < S; y++) {
    const dy = (y + 0.5) / S - 0.5;
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5) / S - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2.0; // 0..~1.41
      const ang = Math.atan2(dy, dx);

      // Clean aliasing-free concentric ferric tape rings (~30 cycles across radius)
      const rF = Math.min(254.9, r * 170);
      const rI = Math.floor(rF);
      const layer = lerp(ringProfile[rI], ringProfile[rI + 1], rF - rI);
      const smoothRings = 0.5 + 0.5 * Math.sin(r * Math.PI * 2 * 30);
      // Soft radial anisotropic satin sheen across the wound tape face
      const aniso = 0.5 + 0.5 * Math.cos(ang * 2.0 + 0.75);

      height[y * S + x] = clamp01(layer * 0.45 + smoothRings * 0.55);
      rough[y * S + x] = clamp01(0.84 + (1.0 - smoothRings) * 0.12 - aniso * 0.06);

      // Rich warm dark ferric reflectance map (multiplied by material.color #1B1512)
      const shade = clamp01((206 + smoothRings * 24 + layer * 14 + aniso * 16) / 255);
      const idx = (y * S + x) * 4;
      data[idx] = Math.round(shade * 255);
      data[idx + 1] = Math.round(shade * 238);
      data[idx + 2] = Math.round(shade * 224);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const map = configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.ClampToEdgeWrapping,
    repeatX: 1,
    repeatY: 1,
    anisotropy: aniso,
  });
  const normalMap = heightToNormalTexture(height, S, S, 0.65, THREE.ClampToEdgeWrapping, 1, 1);
  const roughnessMap = scalarToGrayTexture(rough, S, S, THREE.ClampToEdgeWrapping, 1, 1);

  return { map, normalMap, roughnessMap };
}

/**
 * Sober Dark Charcoal/Silver 1990s TDK/Maxell-Style Upper Cassette Label (1024x208, ~4.92:1 exact!)
 * Matches authentic 90s upper cassette label plaque proportions (1.92 x 0.39). ZERO spoilers!
 */
function buildCassetteLabelTextures(aniso = 4) {
  const W = 1024;
  const H = 208;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Deep charcoal-slate cardstock base (#141720) with subtle vertical graphite gradation
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0.0, '#1A1F2C');
  bg.addColorStop(0.42, '#141720');
  bg.addColorStop(1.0, '#10131C');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Use 512x104 for normal/roughness maps (4x less VRAM & Sobel work) while keeping crisp 1024x208 typography albedo
  const mapW = W >> 1;
  const mapH = H >> 1;
  const height = new Float32Array(mapW * mapH);
  const rough = new Float32Array(mapW * mapH);
  const rng = createRng(1999);

  // Brushed silver metallic horizontal gradient for vintage hi-fi hairlines
  const metalBand = ctx.createLinearGradient(0, 0, W, 0);
  metalBand.addColorStop(0.0, '#7E8A9C');
  metalBand.addColorStop(0.24, '#D0D9E8');
  metalBand.addColorStop(0.50, '#99A6BA');
  metalBand.addColorStop(0.76, '#E1E9F6');
  metalBand.addColorStop(1.0, '#788496');

  // Crisp outer brushed-silver perimeter hairline
  ctx.strokeStyle = 'rgba(186, 198, 218, 0.58)';
  ctx.lineWidth = 2.4;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  // Top metallic hi-fi accent bar
  ctx.fillStyle = metalBand;
  ctx.fillRect(18, 18, W - 36, 5);

  // Subtle elevated header strip for technical markings
  ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
  ctx.fillRect(18, 26, W - 36, 76);

  // Precision silver hairline dividing header from blank vintage index rules
  ctx.fillStyle = 'rgba(192, 204, 224, 0.48)';
  ctx.fillRect(18, 104, W - 36, 1.8);

  // Left: Classic 90s "A" + "SIDE A" badge
  ctx.save();
  ctx.fillStyle = '#D8E1EE';
  ctx.fillRect(34, 38, 52, 52);
  ctx.fillStyle = '#11141D';
  ctx.font = '700 38px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('A', 60, 66);

  ctx.fillStyle = '#D6DFEE';
  ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('SIDE A', 102, 60);

  ctx.fillStyle = 'rgba(176, 188, 210, 0.72)';
  ctx.font = '500 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillText('CrO2  ·  70μs EQ', 102, 83);
  ctx.restore();

  // Right: "TYPE II · HIGH BIAS · 90" precision spec markings (ZERO spoilers)
  ctx.save();
  ctx.fillStyle = '#E6EDF8';
  ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('TYPE II · HIGH BIAS · 90', W - 36, 61);

  ctx.fillStyle = 'rgba(172, 184, 206, 0.68)';
  ctx.font = '500 13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillText('HIGH OUTPUT PRECISION MECHANISM  ·  NR [  ] IN', W - 36, 84);
  ctx.restore();

  // Lower blank vintage memo writing rules (authentic TDK/Maxell index lines, zero spoilers!)
  ctx.strokeStyle = 'rgba(184, 196, 216, 0.24)';
  ctx.lineWidth = 1.3;
  for (let row = 0; row < 2; row++) {
    const y = 138 + row * 32;
    ctx.beginPath();
    ctx.moveTo(34, y);
    ctx.lineTo(W - 34, y);
    ctx.stroke();
  }

  // Subtle bottom brushed silver hairline
  ctx.fillStyle = metalBand;
  ctx.fillRect(18, H - 22, W - 36, 2.5);

  // Overlay subtle cardstock paper grain + build half-res height & roughness fields
  const img = ctx.getImageData(0, 0, W, H);
  const data = img.data;
  for (let y = 0; y < H; y++) {
    const sampleY = (y & 1) === 0;
    const hyOff = (y >> 1) * mapW;
    for (let x = 0; x < W; x++) {
      const grain = (rng() - 0.5) * 9 + (hash2D(x >> 2, y >> 2, 1995) - 0.5) * 6;
      const idx = (y * W + x) << 2;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      data[idx] = Math.round(clamp01((r + grain) / 255) * 255);
      data[idx + 1] = Math.round(clamp01((g + grain) / 255) * 255);
      data[idx + 2] = Math.round(clamp01((b + grain) / 255) * 255);

      if (sampleY && (x & 1) === 0) {
        const hIdx = hyOff + (x >> 1);
        const luma = (r + g + b) / (3 * 255);
        height[hIdx] = clamp01(0.5 + grain * 0.025 + (luma > 0.45 ? 0.08 : 0.0));
        rough[hIdx] = luma > 0.45 ? clamp01(0.46 + (rng() - 0.5) * 0.06) : clamp01(0.86 + (rng() - 0.5) * 0.10);
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.ClampToEdgeWrapping,
    repeatX: 1,
    repeatY: 1,
    anisotropy: aniso,
  });
  const normalMap = heightToNormalTexture(height, mapW, mapH, 1.1, THREE.ClampToEdgeWrapping, 1, 1);
  const roughnessMap = scalarToGrayTexture(rough, mapW, mapH, THREE.ClampToEdgeWrapping, 1, 1);

  return { map, normalMap, roughnessMap };
}

// ===========================================================================
// OPTICAL SPRITE / EFFECT TEXTURES (bokehGlow, dustMote, softShadow)
// ===========================================================================

/**
 * Dreamy Warm Optical Lens Bokeh Disc (256x256):
 * Creamy luminous warm center core + silky feathered optical falloff + whisper-subtle aperture warmth
 * (zero hard step ring or flat outlined donut!).
 */
function buildBokehGlowTexture() {
  const S = 256;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;
  const half = S * 0.5;

  for (let y = 0; y < S; y++) {
    const dy = (y + 0.5 - half) / half;
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5 - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);

      // Creamy bright luminous core (authentic glowing fairy light center)
      const hotCore = Math.exp(-r * r * 5.2) * 0.58;
      // Soft dreamy optical lens disc with ultra-smooth feathered shoulder
      const t = clamp01(1.0 - r / 0.86);
      const softBody = Math.pow(t * t * (3.0 - 2.0 * t), 1.15) * 0.62;
      // Whisper-subtle natural optical lens rim warmth (very gentle, never a hard outlined ring!)
      const rimDist = (r - 0.48) / 0.16;
      const subtleOptic = Math.exp(-0.5 * rimDist * rimDist) * 0.085 * t;
      // Wide silky atmospheric light bloom fading cleanly to 0 before canvas edge
      const edgeCut = clamp01(1.0 - Math.pow(r / 0.98, 4.0));
      const bloom = Math.exp(-r * r * 2.7) * 0.34 * edgeCut;

      const alpha = clamp01((hotCore + softBody + subtleOptic + bloom) * edgeCut);

      // Warm creamy core fading gently to champagne gold at outer halo
      const warmth = clamp01(hotCore * 1.4);
      const idx = (y * S + x) * 4;
      data[idx] = 255;
      data[idx + 1] = Math.round(lerp(242, 255, warmth));
      data[idx + 2] = Math.round(lerp(214, 248, warmth));
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.ClampToEdgeWrapping,
    repeatX: 1,
    repeatY: 1,
    anisotropy: 1,
  });
}

/**
 * Fine Crisp Luminous Dust Mote Sparkle Point (128x128):
 * Razor-sharp pinpoint core + silky micro-halo + whisper-subtle optical glint.
 */
function buildDustMoteTexture() {
  const S = 128;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;
  const half = S * 0.5;

  for (let y = 0; y < S; y++) {
    const dy = (y + 0.5 - half) / half;
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5 - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);

      // Crisp pinpoint star core
      const core = Math.exp(-r * r * 42.0);
      // Soft delicate atmospheric halo
      const halo = Math.exp(-r * r * 7.5) * 0.36;
      // Whisper-subtle 4-point optical sparkle rays
      const rayX = Math.exp(-Math.abs(dy) * 26.0) * Math.exp(-Math.abs(dx) * 4.5) * 0.24;
      const rayY = Math.exp(-Math.abs(dx) * 26.0) * Math.exp(-Math.abs(dy) * 4.5) * 0.24;
      // Clean radial fade to zero before edges
      const edgeFade = clamp01(1.0 - Math.pow(r / 0.96, 3.0));

      const intensity = clamp01((core + halo + rayX + rayY) * edgeFade);
      const idx = (y * S + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 252;
      data[idx + 2] = 244;
      data[idx + 3] = Math.round(intensity * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.ClampToEdgeWrapping,
    repeatX: 1,
    repeatY: 1,
    anisotropy: 1,
  });
}

/**
 * Smooth Radial Contact Shadow (256x256):
 * Deep soft umbra tapering seamlessly to 0 alpha well before quad borders.
 */
function buildSoftShadowTexture() {
  const S = 256;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;
  const half = S * 0.5;

  for (let y = 0; y < S; y++) {
    const dy = (y + 0.5 - half) / half;
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5 - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      const t = clamp01(1.0 - r / 0.94);
      // Smooth contact-umbra + wide penumbra falloff
      const alpha = (t * t * 0.62 + Math.pow(t, 4.0) * 0.30) * (r < 0.94 ? 1 : 0);

      const idx = (y * S + x) * 4;
      data[idx] = 4;
      data[idx + 1] = 5;
      data[idx + 2] = 10;
      data[idx + 3] = Math.round(clamp01(alpha) * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return configureTexture(new THREE.CanvasTexture(canvas), {
    colorSpace: THREE.SRGBColorSpace,
    wrap: THREE.ClampToEdgeWrapping,
    repeatX: 1,
    repeatY: 1,
    anisotropy: 1,
  });
}

function assembleMaterialLibrary(envMap, texSets, texturesToDispose) {
  const materialsToDispose = new Set();
  const trackMat = (mat) => {
    if (mat) materialsToDispose.add(mat);
    return mat;
  };

  const {
    woodTex,
    paperTex,
    tornVariants,
    tearAlphas,
    cardboardTex,
    interiorTex,
    ribbonTex,
    polySmokedTex,
    polyMatteTex,
    reelAbsTex,
    windowTex,
    steelTex,
    tapeTex,
    labelTex,
    bokehGlow,
    dustMote,
    softShadow,
  } = texSets;

  // --- Construct PBR Materials ---

  // 1. Dark satin walnut wooden table (subtle matte-satin sheen, fine straight grain)
  const woodTable = trackMat(new THREE.MeshStandardMaterial({
    map: woodTex.map,
    normalMap: woodTex.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughnessMap: woodTex.roughnessMap,
    roughness: 0.65,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.42,
  }));

  // 2. Matte fibrous pearl-ivory gift wrapping paper (#EFECE4)
  const wrappingPaper = trackMat(new THREE.MeshStandardMaterial({
    color: new THREE.Color('#EFECE4'),
    map: paperTex.map,
    normalMap: paperTex.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: paperTex.roughnessMap,
    roughness: 0.78,
    metalness: 0.02,
    envMap,
    envMapIntensity: 0.45,
  }));

  // 3. Torn paper material factory (6 irregular jagged-fiber variants, NEVER straight lines!)
  function createTornPaperMaterial(variantIndex = 0) {
    const idx = ((Math.floor(Number(variantIndex) || 0) % tornVariants.length) + tornVariants.length) % tornVariants.length;
    const variant = tornVariants[idx];
    return trackMat(new THREE.MeshStandardMaterial({
      color: new THREE.Color('#EFECE4'),
      map: variant.map,
      alphaMap: variant.alphaMap,
      normalMap: paperTex.normalMap,
      normalScale: new THREE.Vector2(0.46, 0.46),
      roughnessMap: paperTex.roughnessMap,
      roughness: 0.80,
      metalness: 0.02,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      envMap,
      envMapIntensity: 0.45,
    }));
  }

  // 4. Matte deep midnight-navy linen-textured rigid gift box (#151B28)
  const boxCardboard = trackMat(new THREE.MeshStandardMaterial({
    color: new THREE.Color('#151B28'),
    map: cardboardTex.map,
    normalMap: cardboardTex.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap: cardboardTex.roughnessMap,
    roughness: 0.78,
    metalness: 0.03,
    envMap,
    envMapIntensity: 0.50,
  }));

  // 5. Dark velvety interior (#090C15)
  const boxInterior = trackMat(new THREE.MeshStandardMaterial({
    color: new THREE.Color('#090C15'),
    normalMap: interiorTex.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: interiorTex.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMap,
    envMapIntensity: 0.25,
  }));

  // 6. Silver-blue woven satin ribbon (#7298C2, sheen: 1.0)
  const satinRibbon = trackMat(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#7298C2'),
    map: ribbonTex.map,
    normalMap: ribbonTex.normalMap,
    normalScale: new THREE.Vector2(0.36, 0.36),
    roughnessMap: ribbonTex.roughnessMap,
    roughness: 0.34,
    metalness: 0.14,
    sheen: 1.0,
    sheenRoughness: 0.30,
    sheenColor: new THREE.Color('#E2F2FF'),
    side: THREE.DoubleSide,
    envMap,
    envMapIntensity: 1.15,
  }));

  // 7. Smoked translucent jet-black polycarbonate cassette shell (explicit transmission: 0 -> locked 60fps on iPhone!)
  const cassetteShell = trackMat(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#080A10'),
    normalMap: polySmokedTex.normalMap,
    normalScale: new THREE.Vector2(0.06, 0.06),
    roughnessMap: polySmokedTex.roughnessMap,
    roughness: 0.14,
    transmission: 0,
    clearcoat: 0.85,
    clearcoatRoughness: 0.11,
    metalness: 0.06,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    envMap,
    envMapIntensity: 1.05,
  }));

  // 8. Opaque fine-grain matte-black molded polycarbonate for structural ribs & lower bridge
  const cassetteShellSolid = trackMat(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0B0E15'),
    normalMap: polyMatteTex.normalMap,
    normalScale: new THREE.Vector2(0.10, 0.10),
    roughnessMap: polyMatteTex.roughnessMap,
    roughness: 0.44,
    transmission: 0,
    clearcoat: 0.18,
    clearcoatRoughness: 0.36,
    metalness: 0.05,
    envMap,
    envMapIntensity: 0.72,
  }));

  // 9. Clear acrylic viewing window with fine silver-white measurement graduation ticks (zero transmission pass)
  const cassetteWindow = trackMat(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#E8F0FA'),
    map: windowTex.map,
    emissive: new THREE.Color('#D8E8FF'),
    emissiveMap: windowTex.emissiveMap,
    emissiveIntensity: 0.32,
    roughness: 0.08,
    transmission: 0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    metalness: 0.05,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    envMap,
    envMapIntensity: 1.5,
  }));

  // 10. Dark brushed steel mini screws
  const cassetteScrew = trackMat(new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8B95A5'),
    normalMap: steelTex.normalMap,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: steelTex.roughnessMap,
    metalness: 0.9,
    roughness: 0.25,
    envMap,
    envMapIntensity: 1.3,
  }));

  // 11. Crisp satin off-white/silver ABS toothed reels
  const cassetteReel = trackMat(new THREE.MeshStandardMaterial({
    color: new THREE.Color('#E6EAF2'),
    normalMap: reelAbsTex.normalMap,
    normalScale: new THREE.Vector2(0.16, 0.16),
    roughnessMap: reelAbsTex.roughnessMap,
    roughness: 0.34,
    metalness: 0.12,
    envMap,
    envMapIntensity: 1.0,
  }));

  // 12. Dark ferric oxide magnetic tape pack (smooth mipmap-safe concentric wound-tape rings)
  const magneticTape = trackMat(new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1B1512'),
    map: tapeTex.map,
    normalMap: tapeTex.normalMap,
    normalScale: new THREE.Vector2(0.16, 0.16),
    roughnessMap: tapeTex.roughnessMap,
    roughness: 0.46,
    metalness: 0.18,
    envMap,
    envMapIntensity: 0.75,
  }));

  // 13. Sober dark charcoal/silver 90s TDK/Maxell-style label (ZERO spoilers)
  const cassetteLabel = trackMat(new THREE.MeshStandardMaterial({
    map: labelTex.map,
    normalMap: labelTex.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: labelTex.roughnessMap,
    roughness: 0.68,
    metalness: 0.16,
    envMap,
    envMapIntensity: 0.85,
  }));

  const textures = {
    bokehGlow,
    dustMote,
    softShadow,
    tearAlphas,
    paperFiber: paperTex.map,
    woodGrain: woodTex.map,
    ribbonWeave: ribbonTex.map,
    tapeWind: tapeTex.map,
    all: Array.from(texturesToDispose),
  };

  function dispose() {
    for (const mat of materialsToDispose) {
      try {
        mat.dispose();
      } catch {
        // ignore
      }
    }
    materialsToDispose.clear();

    for (const tex of texturesToDispose) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
    }
    texturesToDispose.clear();
  }

  return {
    woodTable,
    wrappingPaper,
    createTornPaperMaterial,
    boxCardboard,
    boxInterior,
    satinRibbon,
    cassetteShell,
    cassetteShellSolid,
    cassetteWindow,
    cassetteScrew,
    cassetteReel,
    magneticTape,
    cassetteLabel,
    textures,
    dispose,
  };
}

function defaultYieldTick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Chunked async PBR material library builder: yields between heavy procedural texture
 * batches so the preloader's CSS compositor animation never stalls on a single long tick.
 */
export async function createMaterialLibraryAsync(envMap, { maxAnisotropy = 4, yieldTick = defaultYieldTick } = {}) {
  const aniso = Math.max(1, Math.min(4, Number(maxAnisotropy) || 1));
  const texturesToDispose = new Set();
  const trackTex = (tex) => {
    if (tex) texturesToDispose.add(tex);
    return tex;
  };

  // Chunk 1: Wood table + Wrapping paper
  const woodTex = buildWoodTextures(aniso);
  trackTex(woodTex.map);
  trackTex(woodTex.normalMap);
  trackTex(woodTex.roughnessMap);

  const paperTex = buildWrappingPaperTextures(aniso);
  trackTex(paperTex.map);
  trackTex(paperTex.normalMap);
  trackTex(paperTex.roughnessMap);

  await yieldTick();

  // Chunk 2: Torn paper variants + Box cardboard + Box interior + Satin ribbon
  const tornVariants = buildTornPaperVariants(paperTex.baseCanvas, aniso);
  const tearAlphas = tornVariants.map((v) => {
    trackTex(v.alphaMap);
    trackTex(v.map);
    return v.alphaMap;
  });

  const cardboardTex = buildBoxCardboardTextures(aniso);
  trackTex(cardboardTex.map);
  trackTex(cardboardTex.normalMap);
  trackTex(cardboardTex.roughnessMap);

  const interiorTex = buildBoxInteriorTextures();
  trackTex(interiorTex.normalMap);
  trackTex(interiorTex.roughnessMap);

  const ribbonTex = buildSatinRibbonTextures(aniso);
  trackTex(ribbonTex.map);
  trackTex(ribbonTex.normalMap);
  trackTex(ribbonTex.roughnessMap);

  await yieldTick();

  // Chunk 3: Cassette polymers + Acrylic window + Brushed steel
  const polySmokedTex = buildPolycarbonateTextures(1301, 0.24, 0.86, 40, 2);
  trackTex(polySmokedTex.normalMap);
  trackTex(polySmokedTex.roughnessMap);

  const polyMatteTex = buildPolycarbonateTextures(1409, 0.38, 0.86, 64, 4);
  trackTex(polyMatteTex.normalMap);
  trackTex(polyMatteTex.roughnessMap);

  const reelAbsTex = buildPolycarbonateTextures(1511, 0.36, 0.88, 48, 2);
  trackTex(reelAbsTex.normalMap);
  trackTex(reelAbsTex.roughnessMap);

  const windowTex = buildCassetteWindowTextures(aniso);
  trackTex(windowTex.map);
  trackTex(windowTex.emissiveMap);

  const steelTex = buildBrushedSteelTextures();
  trackTex(steelTex.normalMap);
  trackTex(steelTex.roughnessMap);

  await yieldTick();

  // Chunk 4: Magnetic ferric tape + Crisp 1024px cassette label + Bokeh/dust/shadow sprites
  const tapeTex = buildMagneticTapeTextures(aniso);
  trackTex(tapeTex.map);
  trackTex(tapeTex.normalMap);
  trackTex(tapeTex.roughnessMap);

  const labelTex = buildCassetteLabelTextures(aniso);
  trackTex(labelTex.map);
  trackTex(labelTex.normalMap);
  trackTex(labelTex.roughnessMap);

  const bokehGlow = trackTex(buildBokehGlowTexture());
  const dustMote = trackTex(buildDustMoteTexture());
  const softShadow = trackTex(buildSoftShadowTexture());

  return assembleMaterialLibrary(
    envMap,
    {
      woodTex,
      paperTex,
      tornVariants,
      tearAlphas,
      cardboardTex,
      interiorTex,
      ribbonTex,
      polySmokedTex,
      polyMatteTex,
      reelAbsTex,
      windowTex,
      steelTex,
      tapeTex,
      labelTex,
      bokehGlow,
      dustMote,
      softShadow,
    },
    texturesToDispose
  );
}

// ===========================================================================
// 2. MATERIAL LIBRARY FACTORY (Synchronous fallback wrapper)
// ===========================================================================
export function createMaterialLibrary(envMap, maxAnisotropy = 4) {
  const aniso = Math.max(1, Math.min(4, Number(maxAnisotropy) || 1));
  const texturesToDispose = new Set();
  const trackTex = (tex) => {
    if (tex) texturesToDispose.add(tex);
    return tex;
  };

  const woodTex = buildWoodTextures(aniso);
  trackTex(woodTex.map);
  trackTex(woodTex.normalMap);
  trackTex(woodTex.roughnessMap);

  const paperTex = buildWrappingPaperTextures(aniso);
  trackTex(paperTex.map);
  trackTex(paperTex.normalMap);
  trackTex(paperTex.roughnessMap);

  const tornVariants = buildTornPaperVariants(paperTex.baseCanvas, aniso);
  const tearAlphas = tornVariants.map((v) => {
    trackTex(v.alphaMap);
    trackTex(v.map);
    return v.alphaMap;
  });

  const cardboardTex = buildBoxCardboardTextures(aniso);
  trackTex(cardboardTex.map);
  trackTex(cardboardTex.normalMap);
  trackTex(cardboardTex.roughnessMap);

  const interiorTex = buildBoxInteriorTextures();
  trackTex(interiorTex.normalMap);
  trackTex(interiorTex.roughnessMap);

  const ribbonTex = buildSatinRibbonTextures(aniso);
  trackTex(ribbonTex.map);
  trackTex(ribbonTex.normalMap);
  trackTex(ribbonTex.roughnessMap);

  const polySmokedTex = buildPolycarbonateTextures(1301, 0.24, 0.86, 40, 2);
  trackTex(polySmokedTex.normalMap);
  trackTex(polySmokedTex.roughnessMap);

  const polyMatteTex = buildPolycarbonateTextures(1409, 0.38, 0.86, 64, 4);
  trackTex(polyMatteTex.normalMap);
  trackTex(polyMatteTex.roughnessMap);

  const reelAbsTex = buildPolycarbonateTextures(1511, 0.36, 0.88, 48, 2);
  trackTex(reelAbsTex.normalMap);
  trackTex(reelAbsTex.roughnessMap);

  const windowTex = buildCassetteWindowTextures(aniso);
  trackTex(windowTex.map);
  trackTex(windowTex.emissiveMap);

  const steelTex = buildBrushedSteelTextures();
  trackTex(steelTex.normalMap);
  trackTex(steelTex.roughnessMap);

  const tapeTex = buildMagneticTapeTextures(aniso);
  trackTex(tapeTex.map);
  trackTex(tapeTex.normalMap);
  trackTex(tapeTex.roughnessMap);

  const labelTex = buildCassetteLabelTextures(aniso);
  trackTex(labelTex.map);
  trackTex(labelTex.normalMap);
  trackTex(labelTex.roughnessMap);

  const bokehGlow = trackTex(buildBokehGlowTexture());
  const dustMote = trackTex(buildDustMoteTexture());
  const softShadow = trackTex(buildSoftShadowTexture());

  return assembleMaterialLibrary(
    envMap,
    {
      woodTex,
      paperTex,
      tornVariants,
      tearAlphas,
      cardboardTex,
      interiorTex,
      ribbonTex,
      polySmokedTex,
      polyMatteTex,
      reelAbsTex,
      windowTex,
      steelTex,
      tapeTex,
      labelTex,
      bokehGlow,
      dustMote,
      softShadow,
    },
    texturesToDispose
  );
}
