import * as THREE from '../vendor/three.module.js';

/**
 * Act 3 & Act 4:
 * - Organic Full-Screen Cinema Projection Backdrop (`#projection-stage`, z-index: 10)
 * - Photorealistic 3D PBR Vintage Cassette Deck (`deckRoot` in Three.js `#webgl-canvas`, z-index: 20)
 *   housing `cassette-stage`'s real 3D smoked-black cassette behind a hinged smoked-glass door,
 *   with live reactive video ambient lighting, backlit dual analog VU meters + real 3D needles,
 *   beveled metallic transport keys with physical PLAY latch + jewel LED, and knurled rotary knobs.
 * - Elevated Luxury Cotton-Paper Pearl Envelope with Silver-Blue Satin Ribbon + Foreground Sparkles
 *   + Discreet "Ver de nuevo" Replay Overlay (`#projection-overlay`, z-index: 35).
 */

const THEME_ROOM = '#06070C';
const THEME_PROJECTION = '#05070E';

// Canonical 3D PBR Deck Faceplate Dimensions (local deckRoot space)
const DECK_W = 4.0;
const DECK_H = 1.96;
const DECK_D = 1.62;
const DECK_DIST = 5.4;
const DECK_TILT_HERO_X = 0.03; // Subtle hero angle when centered in READY_TO_PLAY
const DECK_TILT_X = 0.062; // ~3.55° subtle upward tilt revealing brushed-aluminum top chassis depth
const DECK_DESCENT_SEC = 0.85; // Smooth cinematic descent from hero center -> bottom resting ~25%
const PLAY_PULSE_PERIOD = 1.6; // ~1.6s sinusoidal backlit LED breathing cycle in READY_TO_PLAY

// Recessed Cassette Bay (left ~48% of deck faceplate)
const BAY_CX = -0.89;
const BAY_CY = -0.04;
const BAY_W = 1.84;
const BAY_H = 1.24;
const BAY_DEPTH = 0.34;
const BAY_CASSETTE_SCALE = 0.7; // Fits 2.40 x 1.52 x 0.28 cassette with ~4% mechanical clearance
const DOOR_OPEN_ANGLE = 0.454; // ~26° tilted forward on bottom hinge
const DOOR_CLOSE_MS = 240;

// Dual Backlit Analog VU Meters (upper right)
const VU_L_CX = 0.52;
const VU_R_CX = 1.18;
const VU_CY = 0.34;
const VU_W = 0.58;
const VU_H = 0.48;
const VU_DEPTH = 0.11;
const VU_REST_ANGLE = 0.72; // -20 dB (far left)
const VU_MAX_ANGLE = -0.66; // +3 dB (far right)

// Beveled Metallic Transport Keys (lower right)
const KEY_COUNT = 5;
const KEY_BANK_CX = 0.85;
const KEY_BANK_CY = -0.36;
const KEY_BANK_W = 1.28;
const KEY_BANK_H = 0.44;

// Knurled Rotary Metal Knobs (far right console)
const KNOB_X = 1.74;
const KNOB_TOP_Y = 0.32;
const KNOB_BOT_Y = -0.28;

// Particles & Act 4 Choreography Timings
const AMBIENT_MOTE_COUNT = 38;
const VIDEO_SAMPLE_INTERVAL_MS = 140;
const ENVELOPE_EMERGE_MS = 350;
const ENVELOPE_HOVER_MS = 900;
const ENVELOPE_DROP_MS = 580;
const ENVELOPE_TOTAL_MS = ENVELOPE_EMERGE_MS + ENVELOPE_HOVER_MS + ENVELOPE_DROP_MS;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function easeOutCubic(t) {
  const inv = 1 - clamp(t, 0, 1);
  return 1 - inv * inv * inv;
}

/**
 * Exact solver for CSS cubic-bezier(0.55, 0, 1, 0.45) used by the Act 4 downward plunge.
 */
function easePlungeBezier(u) {
  const x = clamp(u, 0, 1);
  if (x === 0 || x === 1) return x;
  let t = x;
  for (let i = 0; i < 6; i += 1) {
    const inv = 1 - t;
    const bx = 3 * inv * inv * t * 0.55 + 3 * inv * t * t + t * t * t;
    const dx = 1.65 - 0.6 * t - 1.05 * t * t;
    const step = (bx - x) / Math.max(1e-4, dx);
    t = clamp(t - step, 0, 1);
    if (Math.abs(step) < 1e-4) break;
  }
  const inv = 1 - t;
  return 3 * inv * t * t * 0.45 + t * t * t;
}

// ============================================================================
// PROCEDURAL CANVAS PBR TEXTURE GENERATORS (FAST, ZERO EXTERNAL DEPENDENCIES)
// ============================================================================

function createHeightNormalTexture(heightData, w, h, strength = 1.4, wrapRepeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const out = img.data;

  for (let y = 0; y < h; y += 1) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x += 1) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;

      const dX = (heightData[y * w + xp] - heightData[y * w + xm]) * strength;
      const dY = (heightData[yp * w + x] - heightData[ym * w + x]) * strength;
      const nx = -dX;
      const ny = -dY;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * w + x) * 4;
      out[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  if (wrapRepeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

/**
 * Generates horizontal micro-brushed black/graphite anodized aluminum PBR maps.
 */
function buildBrushedAluminumTextures(aniso = 1) {
  const w = 512;
  const h = 256;
  const albedoC = document.createElement('canvas');
  albedoC.width = w;
  albedoC.height = h;
  const aCtx = albedoC.getContext('2d');

  const roughC = document.createElement('canvas');
  roughC.width = w;
  roughC.height = h;
  const rCtx = roughC.getContext('2d');

  const heightField = new Float32Array(w * h);

  // Base metallic gradient across faceplate width (sRGB charcoal-graphite brushed aluminum)
  const grad = aCtx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#1C2029');
  grad.addColorStop(0.24, '#29303E');
  grad.addColorStop(0.5, '#222834');
  grad.addColorStop(0.76, '#2B3342');
  grad.addColorStop(1, '#1A1E27');
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = 'rgb(94, 94, 94)';
  rCtx.fillRect(0, 0, w, h);

  // Deterministic pseudo-random horizontal micro-brush strokes
  let seed = 19990518;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < h; y += 1) {
    const rowTone = (rand() - 0.5) * 15;
    const rowBright = Math.round(clamp(25 + rowTone, 14, 42));
    aCtx.fillStyle = `rgba(${rowBright + 8}, ${rowBright + 12}, ${rowBright + 19}, 0.22)`;
    aCtx.fillRect(0, y, w, 1);

    const roughVal = Math.round(clamp(92 + (rand() - 0.5) * 32, 68, 126));
    rCtx.fillStyle = `rgb(${roughVal}, ${roughVal}, ${roughVal})`;
    rCtx.fillRect(0, y, w, 1);

    const baseRowH = (rand() - 0.5) * 0.65;
    for (let x = 0; x < w; x += 1) {
      const micro = Math.sin(x * 0.045 + y * 1.9) * 0.14 + (rand() - 0.5) * 0.12;
      heightField[y * w + x] = baseRowH + micro;
    }
  }

  // Fine bright hairline brush streaks
  for (let i = 0; i < 160; i += 1) {
    const sx = rand() * w;
    const sy = Math.floor(rand() * h);
    const len = 40 + rand() * 180;
    aCtx.fillStyle = `rgba(210, 224, 246, ${(0.015 + rand() * 0.032).toFixed(3)})`;
    aCtx.fillRect(sx, sy, len, 1);
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = aniso;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = createHeightNormalTexture(heightField, w, h, 0.9, true);

  return { map, roughnessMap, normalMap };
}

/**
 * Generates sleek dark anodized obsidian-graphite roof maps that transition
 * smoothly from brushed dark graphite behind the front bevel (#151A24) to
 * deep obsidian (#05070E) at the rear edge so the 3D top depth recedes
 * organically beneath the video with zero glaring yellow reflection.
 */
function buildDeckRoofTextures() {
  const w = 512;
  const h = 256;
  const albedoC = document.createElement('canvas');
  albedoC.width = w;
  albedoC.height = h;
  const aCtx = albedoC.getContext('2d');

  const roughC = document.createElement('canvas');
  roughC.width = w;
  roughC.height = h;
  const rCtx = roughC.getContext('2d');

  // BoxGeometry +Y face UV: y=0 (v=1) is BACK (-Z), y=h (v=0) is FRONT (+Z)
  const bgGrad = aCtx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0.0, '#05070E');
  bgGrad.addColorStop(0.32, '#080B13');
  bgGrad.addColorStop(0.72, '#101520');
  bgGrad.addColorStop(1.0, '#181E2A');
  aCtx.fillStyle = bgGrad;
  aCtx.fillRect(0, 0, w, h);

  // Velvety matte roughness at rear (0.86 effective), sleek satin anodized graphite at front (0.55 effective)
  const rGrad = rCtx.createLinearGradient(0, 0, 0, h);
  rGrad.addColorStop(0.0, 'rgb(250, 250, 250)');
  rGrad.addColorStop(0.55, 'rgb(212, 212, 212)');
  rGrad.addColorStop(1.0, 'rgb(158, 158, 158)');
  rCtx.fillStyle = rGrad;
  rCtx.fillRect(0, 0, w, h);

  const heightField = new Float32Array(w * h);
  let seed = 19991103;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < h; y += 1) {
    const frontFactor = y / h;
    const strokeAlpha = 0.012 + frontFactor * 0.032;
    const tone = Math.round(28 + rand() * 24);
    aCtx.fillStyle = `rgba(${tone}, ${tone + 5}, ${tone + 14}, ${strokeAlpha.toFixed(3)})`;
    aCtx.fillRect(0, y, w, 1);

    const rowH = (rand() - 0.5) * (0.14 + frontFactor * 0.24);
    for (let x = 0; x < w; x += 1) {
      heightField[y * w + x] = rowH;
    }
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;

  const normalMap = createHeightNormalTexture(heightField, w, h, 0.35, false);

  return { map, roughnessMap, normalMap };
}

/**
 * Generates crisp knurled metallic flute maps for the rotary hi-fi knobs.
 */
function buildKnurlTextures() {
  const w = 256;
  const h = 64;
  const albedoC = document.createElement('canvas');
  albedoC.width = w;
  albedoC.height = h;
  const aCtx = albedoC.getContext('2d');

  const roughC = document.createElement('canvas');
  roughC.width = w;
  roughC.height = h;
  const rCtx = roughC.getContext('2d');

  const heightField = new Float32Array(w * h);
  const flutes = 44;

  for (let x = 0; x < w; x += 1) {
    const phase = (x / w) * Math.PI * 2 * flutes;
    const ridge = 0.5 + 0.5 * Math.cos(phase);
    const cVal = Math.round(34 + ridge * 62);
    aCtx.fillStyle = `rgb(${cVal}, ${cVal + 4}, ${cVal + 10})`;
    aCtx.fillRect(x, 0, 1, h);

    const rVal = Math.round(115 - ridge * 46);
    rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
    rCtx.fillRect(x, 0, 1, h);

    for (let y = 0; y < h; y += 1) {
      heightField[y * w + x] = ridge * 0.95;
    }
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;

  const normalMap = createHeightNormalTexture(heightField, w, h, 2.2, true);
  normalMap.wrapT = THREE.ClampToEdgeWrapping;

  return { map, roughnessMap, normalMap };
}

/**
 * Generates luxury Nakamichi / Technics minimalist faceplate header silkscreen.
 */
function buildFaceplateSilkscreenTexture(aniso = 4) {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Subtle top machined hairline divider below header markings
  ctx.fillStyle = 'rgba(210, 224, 245, 0.14)';
  ctx.fillRect(36, 72, w - 72, 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(36, 74, w - 72, 2);

  // Top-left model branding (ZERO spoilers)
  ctx.font = '600 20px "JetBrains Mono", Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(220, 228, 242, 0.80)';
  ctx.fillText('STEREO CASSETTE DECK', 42, 42);

  ctx.fillStyle = 'rgba(244, 210, 146, 0.92)';
  ctx.fillText('·  KX-99', 316, 42);

  // Top-right flagship spec markings
  ctx.textAlign = 'right';
  ctx.font = '500 15px "JetBrains Mono", Menlo, monospace';
  ctx.fillStyle = 'rgba(190, 202, 222, 0.60)';
  ctx.fillText('DISCRETE 3-HEAD  ·  HIGH BIAS', w - 68, 42);

  // Analog VU header micro-labels
  ctx.textAlign = 'center';
  ctx.font = '500 13px "JetBrains Mono", Menlo, monospace';
  ctx.fillStyle = 'rgba(202, 214, 232, 0.56)';
  ctx.fillText('PEAK LEVEL METER  dB', Math.round(w * 0.712), 96);

  // Rotary knob labels on far right (mapped cleanly to KNOB_X = +1.74 -> u = (1.74+2)/4 = 0.935)
  const knobU = Math.round(w * ((KNOB_X + DECK_W * 0.5) / DECK_W));
  const knobTopV = Math.round(h * (0.5 - KNOB_TOP_Y / DECK_H));
  const knobBotV = Math.round(h * (0.5 - KNOB_BOT_Y / DECK_H));

  ctx.font = '500 12px "JetBrains Mono", Menlo, monospace';
  ctx.fillStyle = 'rgba(196, 208, 226, 0.62)';
  ctx.fillText('INPUT', knobU, knobTopV + 64);
  ctx.fillText('OUTPUT', knobU, knobBotV + 64);

  // Fine dial calibration ticks around both knobs
  [knobTopV, knobBotV].forEach((cy) => {
    for (let i = 0; i <= 10; i += 1) {
      const ang = (Math.PI * 0.75) + (i / 10) * (Math.PI * 1.5);
      const r0 = 47;
      const r1 = i % 5 === 0 ? 54 : 51;
      ctx.strokeStyle = i >= 8 ? 'rgba(244, 198, 126, 0.65)' : 'rgba(206, 218, 236, 0.36)';
      ctx.lineWidth = i % 5 === 0 ? 2 : 1.3;
      ctx.beginPath();
      ctx.moveTo(knobU + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(knobU + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }
  });

  // Bottom discreet spec line
  ctx.textAlign = 'center';
  ctx.font = '500 12px "JetBrains Mono", Menlo, monospace';
  ctx.fillStyle = 'rgba(180, 194, 216, 0.44)';
  ctx.fillText('QUARTZ DIRECT DRIVE  ·  DOLBY B·C  ·  HX PRO', w * 0.5, h - 22);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

/**
 * Generates rich warm backlit vintage analog VU meter scale texture (L or R).
 */
function buildAnalogVuScaleTexture(channelLabel, aniso = 4) {
  const w = 384;
  const h = 320;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Warm incandescent vintage amber-cream backlit face
  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.28, 14, w * 0.5, h * 0.45, w * 0.68);
  bgGrad.addColorStop(0, '#FFF6DF');
  bgGrad.addColorStop(0.42, '#F7D48C');
  bgGrad.addColorStop(0.78, '#D79D4D');
  bgGrad.addColorStop(1, '#986327');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle recessed inner top shadow from meter housing
  const topShadow = ctx.createLinearGradient(0, 0, 0, 56);
  topShadow.addColorStop(0, 'rgba(38, 22, 8, 0.48)');
  topShadow.addColorStop(1, 'rgba(38, 22, 8, 0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, 0, w, 56);

  // Pivot center sits cleanly below the bottom edge (matching 3D needle pivot!)
  const pivX = w * 0.5;
  const pivY = h * 1.06;
  const arcR = h * 0.74;

  // Normal range arc (-20 dB .. 0 dB) in deep ink charcoal
  // Angles in canvas coords: -PI/2 is straight up. -0.72 rad left -> +0.26 rad for 0 dB -> +0.66 rad for +3 dB
  const angMin = -Math.PI * 0.5 - 0.72;
  const angZero = -Math.PI * 0.5 + 0.25;
  const angMax = -Math.PI * 0.5 + 0.66;

  ctx.strokeStyle = '#241910';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(pivX, pivY, arcR, angMin, angZero);
  ctx.stroke();

  // Red overload zone arc (0 dB .. +3 dB)
  ctx.strokeStyle = '#C92B22';
  ctx.lineWidth = 7.5;
  ctx.beginPath();
  ctx.arc(pivX, pivY, arcR + 1.5, angZero, angMax);
  ctx.stroke();

  // Secondary lower fine reference arc
  ctx.strokeStyle = 'rgba(42, 28, 16, 0.42)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(pivX, pivY, arcR - 14, angMin, angMax);
  ctx.stroke();

  // Calibrated dB tick marks & numerals
  const marks = [
    { label: '-20', t: 0.0, red: false },
    { label: '-10', t: 0.27, red: false },
    { label: '-7', t: 0.42, red: false },
    { label: '-5', t: 0.54, red: false },
    { label: '-3', t: 0.64, red: false },
    { label: '0', t: 0.703, red: false },
    { label: '+1', t: 0.80, red: true },
    { label: '+2', t: 0.90, red: true },
    { label: '+3', t: 1.0, red: true },
  ];

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  marks.forEach((m) => {
    const a = angMin + m.t * (angMax - angMin);
    const cos = Math.cos(a);
    const sin = Math.sin(a);

    ctx.strokeStyle = m.red ? '#C92B22' : '#241910';
    ctx.lineWidth = m.label === '0' || m.label === '+3' ? 3.5 : 2.4;
    ctx.beginPath();
    ctx.moveTo(pivX + cos * (arcR - 12), pivY + sin * (arcR - 12));
    ctx.lineTo(pivX + cos * (arcR + 16), pivY + sin * (arcR + 16));
    ctx.stroke();

    // Omit crowded intermediate +1/+2 numerals so scale reads ultra crisp at iPhone size
    if (m.label === '+1' || m.label === '+2') return;

    ctx.fillStyle = m.red ? '#BA221A' : '#22170E';
    ctx.font = m.label === '0' || m.label === '+3'
      ? '700 22px "JetBrains Mono", Menlo, monospace'
      : '600 19px "JetBrains Mono", Menlo, monospace';
    ctx.fillText(m.label, pivX + cos * (arcR + 38), pivY + sin * (arcR + 38));
  });

  // Minor intermediate tick lines
  for (let i = 1; i < 16; i += 1) {
    const t = i / 16;
    const a = angMin + t * (angMax - angMin);
    ctx.strokeStyle = a > angZero ? 'rgba(196, 40, 32, 0.7)' : 'rgba(36, 25, 16, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pivX + Math.cos(a) * (arcR - 6), pivY + Math.sin(a) * (arcR - 6));
    ctx.lineTo(pivX + Math.cos(a) * (arcR + 8), pivY + Math.sin(a) * (arcR + 8));
    ctx.stroke();
  }

  // Center VU monogram & Channel badge
  ctx.fillStyle = '#2A1D12';
  ctx.font = '700 34px Georgia, serif';
  ctx.fillText('VU', w * 0.5, h * 0.64);

  ctx.fillStyle = 'rgba(42, 29, 18, 0.72)';
  ctx.font = '600 18px "JetBrains Mono", Menlo, monospace';
  ctx.fillText(channelLabel, 34, h - 30);
  ctx.fillText('dB', w - 38, h - 30);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

/**
 * Generates crisp etched dark-aluminum keycap texture for each transport button.
 */
function buildTransportKeyTexture(type, label, aniso = 4) {
  const w = 128;
  const h = 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Subtle vertical brushed metallic gradient on key face
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#272D39');
  g.addColorStop(0.55, '#1B202A');
  g.addColorStop(1, '#141821');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Subtle top highlight bevel line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fillRect(4, 4, w - 8, 3);

  // Crisp etched silver icon in center
  ctx.fillStyle = type === 'play' ? '#EAF8F0' : 'rgba(216, 226, 240, 0.84)';
  const cx = w * 0.5;
  const cy = h * 0.44;

  ctx.beginPath();
  if (type === 'rew') {
    ctx.moveTo(cx - 2, cy - 18);
    ctx.lineTo(cx - 26, cy);
    ctx.lineTo(cx - 2, cy + 18);
    ctx.closePath();
    ctx.moveTo(cx + 24, cy - 18);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + 24, cy + 18);
    ctx.closePath();
  } else if (type === 'play') {
    ctx.moveTo(cx - 15, cy - 20);
    ctx.lineTo(cx + 21, cy);
    ctx.lineTo(cx - 15, cy + 20);
    ctx.closePath();
  } else if (type === 'ff') {
    ctx.moveTo(cx - 24, cy - 18);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx - 24, cy + 18);
    ctx.closePath();
    ctx.moveTo(cx + 2, cy - 18);
    ctx.lineTo(cx + 26, cy);
    ctx.lineTo(cx + 2, cy + 18);
    ctx.closePath();
  } else if (type === 'stop') {
    ctx.rect(cx - 15, cy - 15, 30, 30);
  } else if (type === 'eject') {
    ctx.moveTo(cx, cy - 19);
    ctx.lineTo(cx - 20, cy + 4);
    ctx.lineTo(cx + 20, cy + 4);
    ctx.closePath();
    ctx.rect(cx - 20, cy + 11, 40, 7);
  }
  ctx.fill();

  // Micro label underneath
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 18px "JetBrains Mono", Menlo, monospace';
  ctx.fillStyle = type === 'play' ? 'rgba(220, 244, 230, 0.88)' : 'rgba(196, 208, 226, 0.66)';
  ctx.fillText(label, cx, h * 0.78);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

/**
 * Generates an emissive mask exclusively for the engraved translucent ▶ icon
 * on the physical PLAY transport key so a rear LED lights up the symbol cleanly
 * with subtle frosted-acrylic edge diffusion.
 */
function buildPlayKeyEmissiveMask(aniso = 4) {
  const w = 128;
  const h = 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.44;

  // Soft frosted acrylic glow halo around the engraved ▶ symbol
  ctx.save();
  ctx.shadowColor = '#FFFFFF';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(cx - 15, cy - 20);
  ctx.lineTo(cx + 21, cy);
  ctx.lineTo(cx - 15, cy + 20);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Crisp bright core triangle
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(cx - 15, cy - 20);
  ctx.lineTo(cx + 21, cy);
  ctx.lineTo(cx - 15, cy + 20);
  ctx.closePath();
  ctx.fill();

  // Subtle translucent backlit 'PLAY' micro-label beneath the triangle
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 18px "JetBrains Mono", Menlo, monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.fillText('PLAY', cx, h * 0.78);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

/**
 * Generates a realistic perimeter light-leak slit glow texture around the PLAY keycap recess.
 */
function buildKeySlitLeakTexture() {
  const w = 192;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Soft outward radial bleed behind the key slot
  const rg = ctx.createRadialGradient(w * 0.5, h * 0.5, 24, w * 0.5, h * 0.5, w * 0.54);
  rg.addColorStop(0.0, 'rgba(210, 246, 255, 0.55)');
  rg.addColorStop(0.58, 'rgba(130, 224, 255, 0.36)');
  rg.addColorStop(1.0, 'rgba(90, 195, 255, 0.0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, w, h);

  // Bright rectangular slit perimeter seam where rear LED escapes around keycap edges
  const padX = 36;
  const padY = 40;
  const rw = w - padX * 2;
  const rh = h - padY * 2;

  ctx.save();
  ctx.shadowColor = 'rgba(166, 236, 255, 1)';
  ctx.shadowBlur = 16;
  ctx.strokeStyle = 'rgba(232, 250, 255, 0.96)';
  ctx.lineWidth = 6;
  ctx.strokeRect(padX, padY, rw, rh);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(padX, padY, rw, rh);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates crisp radial glow sprites for Canvas2D dust motes & Act 4 plunge sparkles.
 */
function createGlowSprite(innerRgba, midRgba, outerRgba, size = 32) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.26, midRgba);
  g.addColorStop(0.64, outerRgba);
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

/**
 * Helper to create a clockwise rectangular hole in a THREE.Shape.
 */
function createRectHole(cx, cy, w, h) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const path = new THREE.Path();
  path.moveTo(cx - hw, cy + hh);
  path.lineTo(cx + hw, cy + hh);
  path.lineTo(cx + hw, cy - hh);
  path.lineTo(cx - hw, cy - hh);
  path.closePath();
  return path;
}

// ============================================================================
// DOM FRAGMENT BUILDERS (BACKDROP & FOREGROUND OVERLAY)
// ============================================================================

function createBackdropFragment() {
  const tpl = document.createElement('template');
  tpl.innerHTML = `
    <div class="projection-vignette" data-ps-backdrop="true" aria-hidden="true"></div>
    <div class="projection-glow" data-ps-backdrop="true" aria-hidden="true">
      <div class="projection-glow-wash"></div>
    </div>
    <div class="projection-grain" data-ps-backdrop="true" aria-hidden="true"></div>
    <canvas class="projection-particles-canvas" id="projection-particles" data-ps-backdrop="true" aria-hidden="true"></canvas>
  `;
  return tpl.content;
}

function createOverlayFragment() {
  const tpl = document.createElement('template');
  tpl.innerHTML = `
    <canvas class="envelope-sparkles-canvas" data-ps-overlay="true" aria-hidden="true"></canvas>

    <div class="magic-envelope-layer" data-ps-overlay="true" aria-hidden="true">
      <div class="magic-envelope-anchor">
        <div class="magic-envelope-aura"></div>
        <div class="magic-envelope">
          <div class="env-paper">
            <div class="env-texture"></div>
            <div class="env-fold-left"></div>
            <div class="env-fold-right"></div>
            <div class="env-fold-bottom-shadow"></div>
            <div class="env-fold-bottom"></div>
            <div class="env-flap-shadow"></div>
            <div class="env-flap-crease"></div>
            <div class="env-flap-top"></div>
            <div class="env-ribbon-v"></div>
            <div class="env-ribbon-h"></div>
            <div class="env-bow">
              <span class="env-bow-tail env-bow-tail-l"></span>
              <span class="env-bow-tail env-bow-tail-r"></span>
              <span class="env-bow-back env-bow-back-l"></span>
              <span class="env-bow-back env-bow-back-r"></span>
              <span class="env-bow-loop env-bow-loop-l"></span>
              <span class="env-bow-loop env-bow-loop-r"></span>
              <span class="env-bow-fold env-bow-fold-l"></span>
              <span class="env-bow-fold env-bow-fold-r"></span>
              <span class="env-bow-knot"></span>
            </div>
            <div class="env-sheen"></div>
          </div>
        </div>
      </div>
    </div>

    <div class="projection-replay-overlay" id="replay-overlay" data-ps-overlay="true" aria-hidden="true">
      <button type="button" class="replay-btn" id="replay-btn">Ver de nuevo</button>
    </div>
  `;
  return tpl.content;
}

// ============================================================================
// MAIN FACTORY: createProjectionStage
// ============================================================================

export function createProjectionStage({
  scene,
  camera,
  renderer,
  materials,
  videoEl,
  sfx,
  onPlayPress,
  onReplay,
} = {}) {
  const stageEl = document.getElementById('projection-stage');
  const overlayEl = document.getElementById('projection-overlay') || stageEl;
  const video = videoEl || document.getElementById('teaser-video');
  const themeMeta =
    document.getElementById('theme-color-meta') ||
    document.querySelector('meta[name="theme-color"]');

  // Pre-baked tiny glow sprites for fast GPU Canvas2D particle blitting
  const spriteGold = createGlowSprite(
    'rgba(255, 255, 255, 1)',
    'rgba(255, 224, 146, 0.88)',
    'rgba(255, 188, 92, 0.28)',
    32
  );
  const spriteIce = createGlowSprite(
    'rgba(255, 255, 255, 1)',
    'rgba(202, 240, 255, 0.88)',
    'rgba(132, 206, 255, 0.28)',
    32
  );
  const spriteWarm = createGlowSprite(
    'rgba(255, 252, 244, 0.96)',
    'rgba(255, 232, 188, 0.62)',
    'rgba(255, 208, 142, 0.14)',
    24
  );

  // Tiny 8x8 offscreen canvas for ~100ms reactive video ambient light sampling
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 8;
  sampleCanvas.height = 8;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  // Disposables tracker for clean GPU memory teardown
  const localGeometries = [];
  const localMaterials = [];
  const localTextures = [];

  const trackGeo = (g) => {
    localGeometries.push(g);
    return g;
  };
  const trackMat = (m) => {
    localMaterials.push(m);
    return m;
  };
  const trackTex = (t) => {
    localTextures.push(t);
    return t;
  };

  // ==========================================================================
  // BUILD PHOTOREALISTIC 3D PBR VINTAGE CASSETTE DECK
  // ==========================================================================

  const deckRoot = new THREE.Group();
  deckRoot.name = 'VintageCassetteDeck3D';
  deckRoot.visible = false;

  const deckBody = new THREE.Group();
  deckRoot.add(deckBody);

  const maxAniso =
    renderer && renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === 'function'
      ? Math.min(4, renderer.capabilities.getMaxAnisotropy())
      : 1;

  // PBR Materials
  const brushedTex = buildBrushedAluminumTextures(maxAniso);
  trackTex(brushedTex.map);
  trackTex(brushedTex.roughnessMap);
  trackTex(brushedTex.normalMap);

  const matAluminum = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#DCE4F0'),
      map: brushedTex.map,
      roughnessMap: brushedTex.roughnessMap,
      normalMap: brushedTex.normalMap,
      normalScale: new THREE.Vector2(0.14, 0.24),
      metalness: 0.8,
      roughness: 0.36,
      envMapIntensity: 1.05,
      fog: false,
    })
  );

  const roofTex = buildDeckRoofTextures();
  trackTex(roofTex.map);
  trackTex(roofTex.roughnessMap);
  trackTex(roofTex.normalMap);

  const matDeckRoof = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#E6ECF6'),
      map: roofTex.map,
      roughnessMap: roofTex.roughnessMap,
      normalMap: roofTex.normalMap,
      normalScale: new THREE.Vector2(0.04, 0.08),
      metalness: 0.44,
      roughness: 0.88,
      envMapIntensity: 0.24,
      fog: false,
    })
  );

  const matChamferSilver = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#78869C'),
      roughnessMap: brushedTex.roughnessMap,
      metalness: 0.9,
      roughness: 0.24,
      envMapIntensity: 1.25,
      fog: false,
    })
  );

  const matDarkTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0B0E15'),
      metalness: 0.45,
      roughness: 0.52,
      envMapIntensity: 0.6,
      fog: false,
    })
  );

  const matWellInterior = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#06080E'),
      metalness: 0.25,
      roughness: 0.72,
      envMapIntensity: 0.35,
      fog: false,
    })
  );

  const matSpindleSteel = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#A2AEBE'),
      metalness: 0.92,
      roughness: 0.22,
      envMapIntensity: 1.2,
      fog: false,
    })
  );

  const matBayBacklight = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2A2218'),
      emissive: new THREE.Color('#FFCE8C'),
      emissiveIntensity: 0.72,
      roughness: 0.4,
      metalness: 0.05,
      fog: false,
    })
  );

  const matDoorGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#0A0E17'),
      transmission: 0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      roughness: 0.08,
      metalness: 0.08,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      envMapIntensity: 1.45,
      fog: false,
    })
  );

  const matVuGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#101622'),
      transmission: 0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      roughness: 0.06,
      metalness: 0.06,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      envMapIntensity: 1.35,
      fog: false,
    })
  );

  const matPowerLed = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2A5040'),
      emissive: new THREE.Color('#48F29C'),
      emissiveIntensity: 1.6,
      roughness: 0.22,
      metalness: 0.1,
      fog: false,
    })
  );

  const matPlayLed = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#284B5C'),
      emissive: new THREE.Color('#8CE8FF'),
      emissiveIntensity: 0.0,
      roughness: 0.18,
      metalness: 0.08,
      fog: false,
    })
  );

  const keySlitTex = trackTex(buildKeySlitLeakTexture());
  const matPlaySlitGlow = trackMat(
    new THREE.MeshBasicMaterial({
      map: keySlitTex,
      color: new THREE.Color('#8EE6FF'),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );

  const matPlaySeamEdge = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#A8EEFF'),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );

  // 1. Sculpted Brushed-Aluminum Front Faceplate WITH Real Cutouts (Cassette Bay + 2 VU Wells)
  const faceShape = new THREE.Shape();
  faceShape.moveTo(-DECK_W * 0.5, -DECK_H * 0.5);
  faceShape.lineTo(DECK_W * 0.5, -DECK_H * 0.5);
  faceShape.lineTo(DECK_W * 0.5, DECK_H * 0.5);
  faceShape.lineTo(-DECK_W * 0.5, DECK_H * 0.5);
  faceShape.closePath();

  faceShape.holes.push(createRectHole(BAY_CX, BAY_CY, BAY_W, BAY_H));
  faceShape.holes.push(createRectHole(VU_L_CX, VU_CY, VU_W, VU_H));
  faceShape.holes.push(createRectHole(VU_R_CX, VU_CY, VU_W, VU_H));

  const faceplateGeo = trackGeo(
    new THREE.ExtrudeGeometry(faceShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.012,
      bevelSegments: 2,
    })
  );
  // Normalize UVs onto [0..1] across faceplate so horizontal brushed grain maps cleanly
  {
    const pos = faceplateGeo.attributes.position;
    const uv = faceplateGeo.attributes.uv;
    for (let i = 0; i < pos.count; i += 1) {
      uv.setXY(i, (pos.getX(i) + DECK_W * 0.5) / DECK_W, (pos.getY(i) + DECK_H * 0.5) / DECK_H);
    }
    uv.needsUpdate = true;
  }
  const faceplateMesh = new THREE.Mesh(faceplateGeo, matAluminum);
  faceplateMesh.position.z = -0.09;
  deckBody.add(faceplateMesh);

  // Full flush width covering center faceplate + side rack wings (zero corner step notches!)
  const FULL_CHASSIS_W = DECK_W + 1.84;

  // Main Deep Rear Brushed-Aluminum Chassis Body (receding smoothly under the video)
  const rearChassisGeo = trackGeo(new THREE.BoxGeometry(FULL_CHASSIS_W, DECK_H, DECK_D - 0.34));
  const rearChassisMesh = new THREE.Mesh(rearChassisGeo, [
    matAluminum,
    matAluminum,
    matDeckRoof,
    matDarkTrim,
    matDarkTrim,
    matDarkTrim,
  ]);
  rearChassisMesh.position.set(0, 0, -0.34 - (DECK_D - 0.34) * 0.5);
  deckBody.add(rearChassisMesh);

  // Seamless Flush Dark Obsidian-Graphite Top Roof Plate spanning full width & depth
  const topRoofGeo = trackGeo(new THREE.BoxGeometry(FULL_CHASSIS_W, 0.055, DECK_D));
  const topRoofMesh = new THREE.Mesh(topRoofGeo, [
    matAluminum,
    matAluminum,
    matDeckRoof,
    matDarkTrim,
    matAluminum,
    matDarkTrim,
  ]);
  topRoofMesh.position.set(0, DECK_H * 0.5 - 0.02, -DECK_D * 0.5 + 0.004);
  const botFloorGeo = trackGeo(new THREE.BoxGeometry(FULL_CHASSIS_W, 0.055, DECK_D));
  const botFloorMesh = new THREE.Mesh(botFloorGeo, matDarkTrim);
  botFloorMesh.position.set(0, -DECK_H * 0.5 + 0.02, -DECK_D * 0.5 + 0.004);
  // Side enclosure walls bridging faceplate back (-0.10) to rear chassis (-0.34)
  const midSideGeo = trackGeo(new THREE.BoxGeometry(0.06, DECK_H, 0.28));
  const midSideL = new THREE.Mesh(midSideGeo, matAluminum);
  midSideL.position.set(-DECK_W * 0.5 + 0.02, 0, -0.22);
  const midSideR = new THREE.Mesh(midSideGeo, matAluminum);
  midSideR.position.set(DECK_W * 0.5 - 0.02, 0, -0.22);
  deckBody.add(topRoofMesh, botFloorMesh, midSideL, midSideR);

  // Machined Chamfered Upper Front Specular Bevel Bar (catches razor-sharp reactive reflections!)
  const topBevelGeo = trackGeo(new THREE.BoxGeometry(FULL_CHASSIS_W, 0.036, 0.036));
  const topBevelMesh = new THREE.Mesh(topBevelGeo, matChamferSilver);
  topBevelMesh.position.set(0, DECK_H * 0.5 + 0.003, 0.008);
  topBevelMesh.rotation.x = Math.PI * 0.25;
  deckBody.add(topBevelMesh);

  // Flush Machined Anodized Rack-Ear Side Cheeks (aligned exact top height with topRoofMesh)
  const sideWingGeo = trackGeo(new THREE.BoxGeometry(0.92, DECK_H, 0.36));
  const leftWing = new THREE.Mesh(sideWingGeo, [
    matAluminum,
    matAluminum,
    matDeckRoof,
    matDarkTrim,
    matAluminum,
    matDarkTrim,
  ]);
  leftWing.position.set(-DECK_W * 0.5 - 0.46, 0, -0.17);
  const rightWing = new THREE.Mesh(sideWingGeo, [
    matAluminum,
    matAluminum,
    matDeckRoof,
    matDarkTrim,
    matAluminum,
    matDarkTrim,
  ]);
  rightWing.position.set(DECK_W * 0.5 + 0.46, 0, -0.17);
  deckBody.add(leftWing, rightWing);

  // Faceplate Silkscreen Decal Overlay (header branding, VU title, knob calibration)
  const silkTex = trackTex(buildFaceplateSilkscreenTexture(maxAniso));
  const silkMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: silkTex,
      transparent: true,
      depthWrite: false,
      fog: false,
    })
  );
  const silkGeo = trackGeo(new THREE.PlaneGeometry(DECK_W, DECK_H));
  const silkMesh = new THREE.Mesh(silkGeo, silkMat);
  silkMesh.position.set(0, 0, 0.018);
  silkMesh.renderOrder = 2;
  deckBody.add(silkMesh);

  // Power Micro-LED Jewel on Upper Right Header
  const powerLedGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.024, 14));
  powerLedGeo.rotateX(Math.PI * 0.5);
  const powerLedMesh = new THREE.Mesh(powerLedGeo, matPowerLed);
  powerLedMesh.position.set(1.82, 0.81, 0.014);
  deckBody.add(powerLedMesh);

  // 2. Recessed Cassette Well + Hub Spindles + Backlight + bayAnchor + Hinged Smoked Glass Door
  const bayGroup = new THREE.Group();
  bayGroup.position.set(BAY_CX, BAY_CY, 0);
  deckBody.add(bayGroup);

  // Interior well walls (back, left, right, top, bottom)
  const wellBackGeo = trackGeo(new THREE.PlaneGeometry(BAY_W + 0.04, BAY_H + 0.04));
  const wellBack = new THREE.Mesh(wellBackGeo, matWellInterior);
  wellBack.position.set(0, 0, -BAY_DEPTH);
  bayGroup.add(wellBack);

  const wellSideGeo = trackGeo(new THREE.BoxGeometry(0.04, BAY_H + 0.04, BAY_DEPTH));
  const wellLeft = new THREE.Mesh(wellSideGeo, matWellInterior);
  wellLeft.position.set(-BAY_W * 0.5 - 0.018, 0, -BAY_DEPTH * 0.5);
  const wellRight = new THREE.Mesh(wellSideGeo, matWellInterior);
  wellRight.position.set(BAY_W * 0.5 + 0.018, 0, -BAY_DEPTH * 0.5);

  const wellHorizGeo = trackGeo(new THREE.BoxGeometry(BAY_W + 0.08, 0.04, BAY_DEPTH));
  const wellTop = new THREE.Mesh(wellHorizGeo, matWellInterior);
  wellTop.position.set(0, BAY_H * 0.5 + 0.018, -BAY_DEPTH * 0.5);
  const wellBot = new THREE.Mesh(wellHorizGeo, matWellInterior);
  wellBot.position.set(0, -BAY_H * 0.5 - 0.018, -BAY_DEPTH * 0.5);
  bayGroup.add(wellLeft, wellRight, wellTop, wellBot);

  // Metallic Drive Hub Spindles & Warm Internal Window Glow Strip inside the Bay
  const spindleOffsetX = 0.52 * BAY_CASSETTE_SCALE;
  const spindleOffsetY = 0.04 * BAY_CASSETTE_SCALE;
  const spindleGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.082, 0.08, 18));
  spindleGeo.rotateX(Math.PI * 0.5);
  const spindleL = new THREE.Mesh(spindleGeo, matSpindleSteel);
  spindleL.position.set(-spindleOffsetX, spindleOffsetY, -BAY_DEPTH + 0.04);
  const spindleR = new THREE.Mesh(spindleGeo, matSpindleSteel);
  spindleR.position.set(spindleOffsetX, spindleOffsetY, -BAY_DEPTH + 0.04);
  bayGroup.add(spindleL, spindleR);

  const backlightGeo = trackGeo(new THREE.PlaneGeometry(1.06, 0.3));
  const backlightStrip = new THREE.Mesh(backlightGeo, matBayBacklight);
  backlightStrip.position.set(0, spindleOffsetY, -BAY_DEPTH + 0.008);
  bayGroup.add(backlightStrip);

  // Recessed Anodized Bezel Trim around Cassette Well Opening
  const bayTrimThick = 0.036;
  const bayTrimHGeo = trackGeo(new THREE.BoxGeometry(BAY_W + bayTrimThick * 2, bayTrimThick, 0.03));
  const bayTrimVGeo = trackGeo(new THREE.BoxGeometry(bayTrimThick, BAY_H, 0.03));
  const bayTrimTop = new THREE.Mesh(bayTrimHGeo, matDarkTrim);
  bayTrimTop.position.set(0, BAY_H * 0.5 + bayTrimThick * 0.5, 0.008);
  const bayTrimBot = new THREE.Mesh(bayTrimHGeo, matDarkTrim);
  bayTrimBot.position.set(0, -BAY_H * 0.5 - bayTrimThick * 0.5, 0.008);
  const bayTrimL = new THREE.Mesh(bayTrimVGeo, matDarkTrim);
  bayTrimL.position.set(-BAY_W * 0.5 - bayTrimThick * 0.5, 0, 0.008);
  const bayTrimR = new THREE.Mesh(bayTrimVGeo, matDarkTrim);
  bayTrimR.position.set(BAY_W * 0.5 + bayTrimThick * 0.5, 0, 0.008);
  bayGroup.add(bayTrimTop, bayTrimBot, bayTrimL, bayTrimR);

  // EXACT bayAnchor for `cassette-stage`'s real 3D smoked-black cassette!
  const bayAnchor = new THREE.Object3D();
  bayAnchor.name = 'CassetteBayAnchor';
  bayAnchor.position.set(0, 0, -0.155);
  bayAnchor.scale.setScalar(BAY_CASSETTE_SCALE);
  bayGroup.add(bayAnchor);

  // Hinged Smoked Translucent Glass Door (pivots on bottom edge!)
  const doorPivot = new THREE.Group();
  doorPivot.name = 'CassetteDoorPivot';
  doorPivot.position.set(0, -BAY_H * 0.5, 0.028);
  doorPivot.rotation.x = DOOR_OPEN_ANGLE;
  bayGroup.add(doorPivot);

  const doorGlassW = BAY_W - 0.03;
  const doorGlassH = BAY_H - 0.03;
  const doorGlassGeo = trackGeo(new THREE.PlaneGeometry(doorGlassW, doorGlassH));
  const doorGlassMesh = new THREE.Mesh(doorGlassGeo, matDoorGlass);
  doorGlassMesh.position.set(0, BAY_H * 0.5, 0);
  doorGlassMesh.renderOrder = 14; // Strictly ABOVE docked cassette's renderOrder <= 8!
  doorPivot.add(doorGlassMesh);

  // Sleek Brushed-Aluminum Door Perimeter Frame (renderOrder = 15)
  const frameT = 0.044;
  const frameD = 0.028;
  const doorTopBarGeo = trackGeo(new THREE.BoxGeometry(BAY_W + 0.04, frameT, frameD));
  const doorBotBarGeo = trackGeo(new THREE.BoxGeometry(BAY_W + 0.04, frameT * 1.15, frameD));
  const doorSideBarGeo = trackGeo(new THREE.BoxGeometry(frameT, BAY_H - frameT, frameD));

  const doorTopBar = new THREE.Mesh(doorTopBarGeo, matAluminum);
  doorTopBar.position.set(0, BAY_H - frameT * 0.35, 0.004);
  const doorBotBar = new THREE.Mesh(doorBotBarGeo, matAluminum);
  doorBotBar.position.set(0, frameT * 0.4, 0.004);
  const doorLeftBar = new THREE.Mesh(doorSideBarGeo, matAluminum);
  doorLeftBar.position.set(-BAY_W * 0.5, BAY_H * 0.5, 0.004);
  const doorRightBar = new THREE.Mesh(doorSideBarGeo, matAluminum);
  doorRightBar.position.set(BAY_W * 0.5, BAY_H * 0.5, 0.004);

  // Machined silver top lip accent on the glass door
  const doorLipGeo = trackGeo(new THREE.BoxGeometry(BAY_W + 0.02, 0.012, 0.032));
  const doorLip = new THREE.Mesh(doorLipGeo, matChamferSilver);
  doorLip.position.set(0, BAY_H - frameT * 0.35 + 0.022, 0.006);

  [doorTopBar, doorBotBar, doorLeftBar, doorRightBar, doorLip].forEach((m) => {
    m.renderOrder = 15;
    doorPivot.add(m);
  });

  // 3. Dual Backlit Analog VU Meters Behind Clear Glass + Real 3D Pivoting Needles
  const vuNeedlePivots = [];
  const vuFaceMaterials = [];

  const vuWellBackGeo = trackGeo(new THREE.PlaneGeometry(VU_W, VU_H));
  const vuSideWallGeo = trackGeo(new THREE.BoxGeometry(0.025, VU_H + 0.02, VU_DEPTH));
  const vuHorizWallGeo = trackGeo(new THREE.BoxGeometry(VU_W + 0.04, 0.025, VU_DEPTH));
  const vuGlassGeo = trackGeo(new THREE.PlaneGeometry(VU_W - 0.01, VU_H - 0.01));

  // Slender 3D needle geometry (pivots cleanly around origin at bottom)
  const needleShaftGeo = trackGeo(new THREE.BoxGeometry(0.011, 0.35, 0.008));
  needleShaftGeo.translate(0, 0.19, 0);
  const needleTipGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.085, 0.009));
  needleTipGeo.translate(0, 0.34, 0.001);
  const needleCapGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.046, 0.022, 16));
  needleCapGeo.rotateX(Math.PI * 0.5);

  const matNeedleShaft = trackMat(
    new THREE.MeshStandardMaterial({ color: '#141110', metalness: 0.4, roughness: 0.38, fog: false })
  );
  const matNeedleTip = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#D93B2B',
      emissive: '#7A1B12',
      emissiveIntensity: 0.35,
      roughness: 0.32,
      fog: false,
    })
  );

  [
    { cx: VU_L_CX, label: 'L' },
    { cx: VU_R_CX, label: 'R' },
  ].forEach(({ cx, label }) => {
    const vuGroup = new THREE.Group();
    vuGroup.position.set(cx, VU_CY, 0);
    deckBody.add(vuGroup);

    const scaleTex = trackTex(buildAnalogVuScaleTexture(label, maxAniso));
    const scaleMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: scaleTex,
        emissive: new THREE.Color('#FFCB78'),
        emissiveMap: scaleTex,
        emissiveIntensity: 0.72,
        roughness: 0.55,
        metalness: 0.02,
        fog: false,
      })
    );
    vuFaceMaterials.push(scaleMat);

    const scalePlane = new THREE.Mesh(vuWellBackGeo, scaleMat);
    scalePlane.position.set(0, 0, -VU_DEPTH);
    vuGroup.add(scalePlane);

    // Recessed dark meter walls
    const wL = new THREE.Mesh(vuSideWallGeo, matDarkTrim);
    wL.position.set(-VU_W * 0.5 - 0.01, 0, -VU_DEPTH * 0.5);
    const wR = new THREE.Mesh(vuSideWallGeo, matDarkTrim);
    wR.position.set(VU_W * 0.5 + 0.01, 0, -VU_DEPTH * 0.5);
    const wT = new THREE.Mesh(vuHorizWallGeo, matDarkTrim);
    wT.position.set(0, VU_H * 0.5 + 0.01, -VU_DEPTH * 0.5);
    const wB = new THREE.Mesh(vuHorizWallGeo, matDarkTrim);
    wB.position.set(0, -VU_H * 0.5 - 0.01, -VU_DEPTH * 0.5);
    vuGroup.add(wL, wR, wT, wB);

    // 3D Physical Needle pivoting from bottom center of meter
    const needlePivot = new THREE.Group();
    needlePivot.position.set(0, -VU_H * 0.54, -VU_DEPTH + 0.036);
    needlePivot.rotation.z = VU_REST_ANGLE;

    const shaft = new THREE.Mesh(needleShaftGeo, matNeedleShaft);
    const tip = new THREE.Mesh(needleTipGeo, matNeedleTip);
    needlePivot.add(shaft, tip);
    vuGroup.add(needlePivot);
    vuNeedlePivots.push(needlePivot);

    // Lower matte-black pivot housing cap
    const cap = new THREE.Mesh(needleCapGeo, matDarkTrim);
    cap.position.set(0, -VU_H * 0.48, -VU_DEPTH + 0.044);
    vuGroup.add(cap);

    // Protective Clear Recessed Glass Pane catching reactive reflections
    const vuGlass = new THREE.Mesh(vuGlassGeo, matVuGlass);
    vuGlass.position.set(0, 0, 0.004);
    vuGlass.renderOrder = 14;
    vuGroup.add(vuGlass);
  });

  // 4. Beveled Metallic Transport Keys + Physical PLAY Latch + Jewel Micro-LED
  const transportGroup = new THREE.Group();
  transportGroup.position.set(KEY_BANK_CX, KEY_BANK_CY, 0);
  deckBody.add(transportGroup);

  // Recessed dark bezel surround seated cleanly on front aluminum faceplate (z = +0.014)
  const bankBackingGeo = trackGeo(new THREE.BoxGeometry(KEY_BANK_W + 0.06, KEY_BANK_H + 0.05, 0.016));
  const bankBacking = new THREE.Mesh(bankBackingGeo, matDarkTrim);
  bankBacking.position.set(0, 0, 0.016);
  transportGroup.add(bankBacking);

  const keySpecs = [
    { type: 'rew', label: 'REW' },
    { type: 'play', label: 'PLAY' },
    { type: 'ff', label: 'FF' },
    { type: 'stop', label: 'STOP' },
    { type: 'eject', label: 'EJECT' },
  ];

  const keyGap = 0.024;
  const keyW = (KEY_BANK_W - keyGap * (KEY_COUNT - 1)) / KEY_COUNT;
  const keyH = KEY_BANK_H - 0.04;
  const keyD = 0.068;
  const keyGeo = trackGeo(new THREE.BoxGeometry(keyW, keyH, keyD));
  const keyBevelCapGeo = trackGeo(new THREE.BoxGeometry(keyW - 0.016, keyH - 0.016, 0.016));
  const playLedGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.014, 12));
  playLedGeo.rotateX(Math.PI * 0.5);

  const KEY_REST_Z = 0.064;
  let playKeyGroup = null;
  let playKeyFaceMat = null;
  let playHitboxMesh = null;
  let playBacklight = null;
  let playKeyX = 0;

  keySpecs.forEach((spec, idx) => {
    const kg = new THREE.Group();
    const x = -KEY_BANK_W * 0.5 + keyW * 0.5 + idx * (keyW + keyGap);
    kg.position.set(x, 0, KEY_REST_Z);

    const keyTex = trackTex(buildTransportKeyTexture(spec.type, spec.label, maxAniso));
    const isPlay = spec.type === 'play';
    const playEmissiveTex = isPlay ? trackTex(buildPlayKeyEmissiveMask(maxAniso)) : null;

    const keyFaceMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: keyTex,
        emissive: isPlay ? new THREE.Color('#88E6FF') : new THREE.Color('#000000'),
        emissiveMap: playEmissiveTex,
        emissiveIntensity: 0.0,
        metalness: isPlay ? 0.54 : 0.62,
        roughness: 0.34,
        envMapIntensity: 0.95,
        fog: false,
      })
    );

    const keyBody = new THREE.Mesh(keyGeo, matAluminum);
    keyBody.position.z = -keyD * 0.5;
    const keyFace = new THREE.Mesh(keyBevelCapGeo, [
      matChamferSilver,
      matChamferSilver,
      matChamferSilver,
      matDarkTrim,
      keyFaceMat,
      matDarkTrim,
    ]);
    keyFace.position.z = 0.004;

    kg.add(keyBody, keyFace);

    if (isPlay) {
      playKeyX = x;
      playKeyFaceMat = keyFaceMat;

      // Top-right micro jewel LED synced to the same rear cyan-white hardware LED
      const led = new THREE.Mesh(playLedGeo, matPlayLed);
      led.position.set(keyW * 0.28, keyH * 0.34, 0.012);
      kg.add(led);

      // Subtle glowing inner-slot rim collar around the 4 sides of the PLAY keycap
      const rimCollarGeo = trackGeo(new THREE.BoxGeometry(keyW + 0.014, keyH + 0.014, 0.022));
      const rimCollar = new THREE.Mesh(rimCollarGeo, matPlaySeamEdge);
      rimCollar.position.z = -0.018;
      rimCollar.renderOrder = 6;
      kg.add(rimCollar);

      // Generous invisible 3D raycast hitbox (~2.6x W x 2.25x H) for effortless first-tap on iPhone
      const playHitGeo = trackGeo(new THREE.BoxGeometry(keyW * 2.6, keyH * 2.25, 0.42));
      const playHitMat = trackMat(
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
          colorWrite: false,
          side: THREE.DoubleSide,
        })
      );
      playHitboxMesh = new THREE.Mesh(playHitGeo, playHitMat);
      playHitboxMesh.name = 'DeckPlayButtonHitbox';
      playHitboxMesh.position.set(0, 0, 0.06);
      kg.add(playHitboxMesh);

      playKeyGroup = kg;
    }

    transportGroup.add(kg);
  });

  // Backlit slit light-leak halo seated in the recessed slot perimeter around the PLAY keycap
  const playSlitGeo = trackGeo(new THREE.PlaneGeometry(keyW + 0.14, keyH + 0.14));
  const playSlitMesh = new THREE.Mesh(playSlitGeo, matPlaySlitGlow);
  playSlitMesh.position.set(playKeyX, 0, 0.026);
  playSlitMesh.renderOrder = 5;
  transportGroup.add(playSlitMesh);

  // Highly localized PointLight synced to the PLAY LED pulse to subtly bathe neighboring silver bevels
  playBacklight = new THREE.PointLight('#82E4FF', 0, 1.35, 2.0);
  playBacklight.position.set(playKeyX, 0, KEY_REST_Z + 0.045);
  transportGroup.add(playBacklight);

  // 5. Two Fine Knurled Rotary Metal Knobs (Far Right Console)
  const knurlTex = buildKnurlTextures();
  trackTex(knurlTex.map);
  trackTex(knurlTex.roughnessMap);
  trackTex(knurlTex.normalMap);

  const matKnurlWall = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#E6EDF8'),
      map: knurlTex.map,
      roughnessMap: knurlTex.roughnessMap,
      normalMap: knurlTex.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.25),
      metalness: 0.86,
      roughness: 0.32,
      envMapIntensity: 1.25,
      fog: false,
    })
  );

  const matKnobCap = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1F2531'),
      roughnessMap: brushedTex.roughnessMap,
      metalness: 0.88,
      roughness: 0.26,
      envMapIntensity: 1.15,
      fog: false,
    })
  );

  const matKnobIndicator = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#E8EFF8'),
      emissive: new THREE.Color('#667890'),
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.5,
      fog: false,
    })
  );

  const collarGeo = trackGeo(new THREE.CylinderGeometry(0.184, 0.194, 0.022, 28));
  collarGeo.rotateX(Math.PI * 0.5);
  const knobCylGeo = trackGeo(new THREE.CylinderGeometry(0.154, 0.162, 0.165, 32, 1, true));
  knobCylGeo.rotateX(Math.PI * 0.5);
  const knobCapGeo = trackGeo(new THREE.CylinderGeometry(0.146, 0.154, 0.018, 28));
  knobCapGeo.rotateX(Math.PI * 0.5);
  const knobChamferRingGeo = trackGeo(new THREE.TorusGeometry(0.148, 0.009, 10, 32));
  const knobMarkerGeo = trackGeo(new THREE.BoxGeometry(0.016, 0.072, 0.012));

  [
    { y: KNOB_TOP_Y, angle: -0.52 },
    { y: KNOB_BOT_Y, angle: 0.34 },
  ].forEach(({ y, angle }) => {
    const knobG = new THREE.Group();
    knobG.position.set(KNOB_X, y, 0.014);

    const collar = new THREE.Mesh(collarGeo, matDarkTrim);
    collar.position.z = 0.008;

    const wall = new THREE.Mesh(knobCylGeo, matKnurlWall);
    wall.position.z = 0.09;

    const cap = new THREE.Mesh(knobCapGeo, matKnobCap);
    cap.position.z = 0.174;

    const ring = new THREE.Mesh(knobChamferRingGeo, matChamferSilver);
    ring.position.z = 0.175;

    const markerPivot = new THREE.Group();
    markerPivot.position.z = 0.184;
    markerPivot.rotation.z = angle;
    const marker = new THREE.Mesh(knobMarkerGeo, matKnobIndicator);
    marker.position.y = 0.088;
    markerPivot.add(marker);

    knobG.add(collar, wall, cap, ring, markerPivot);
    deckBody.add(knobG);
  });

  // 6. Lightweight Dedicated Deck Lights (Disabled Automatically When deckRoot.visible === false)
  const videoAmbientLight = new THREE.PointLight('#D6EAFF', 0, 9.0, 1.35);
  videoAmbientLight.position.set(0, 1.55, 1.15);
  deckRoot.add(videoAmbientLight);

  const deckStudioFill = new THREE.PointLight('#E2ECFA', 0.95, 9.0, 1.35);
  deckStudioFill.position.set(-1.7, 1.15, 2.55);
  deckRoot.add(deckStudioFill);

  const deckRightRim = new THREE.PointLight('#D2E2F8', 0.65, 8.0, 1.4);
  deckRightRim.position.set(2.1, 0.95, 2.15);
  deckRoot.add(deckRightRim);

  // Subtle internal warm-ivory cassette bay illumination so the docked black cassette reads crisply
  const bayInternalLight = new THREE.PointLight('#FFE2B8', 0.85, 2.3, 1.5);
  bayInternalLight.position.set(BAY_CX, BAY_CY + 0.12, 0.18);
  deckBody.add(bayInternalLight);

  if (scene) {
    scene.add(deckRoot);
  }

  // ==========================================================================
  // RUNTIME STATE & DOM REFERENCES
  // ==========================================================================

  let isMounted = false;
  let isActive = false;
  let isDisposed = false;
  let deckMode = 'hidden'; // 'hidden' | 'ready' | 'playing'
  let viewportW = window.innerWidth || 390;
  let viewportH = window.innerHeight || 844;
  let deckScale = 0.48;
  let deckHorizonY = viewportH * 0.74;

  // Mounted DOM references
  let moteCanvas = null;
  let moteCtx = null;
  let sparkleCanvas = null;
  let sparkleCtx = null;
  let envelopeAnchorEl = null;
  let envelopeEl = null;
  let replayOverlayEl = null;
  let replayBtnEl = null;

  // 3D Deck Animation State
  let deckRiseProgress = 0; // 0..1 smooth emergence into centered hero pose
  let deckDescentProgress = 0; // 0..1 smooth 0.85s descent from center -> bottom resting ~25%
  let readyElapsed = 0; // Drives 1.6s sinusoidal backlit PLAY LED breathing pulse
  let playLedArmed = false; // Wakes up right as cassette seats & door latches (like a real tape sensor!)
  let playLedGlow = 0; // Smoothly blended LED intensity for crisp ready -> steady transition
  let doorAngle = DOOR_OPEN_ANGLE;
  let doorClosing = false;
  let doorCloseElapsed = 0;
  let playLatchAmount = 0;

  // Raycaster & scratch vectors for 3D PLAY key hit testing
  const playRaycaster = new THREE.Raycaster();
  const playPointerNdc = new THREE.Vector2();
  const playKeyWorldPos = new THREE.Vector3();
  const playKeyProjPos = new THREE.Vector3();
  const _xAxis = new THREE.Vector3(1, 0, 0);
  const _dynamicTiltQuat = new THREE.Quaternion();

  // Analog VU Needle Spring-Damper Physics (L & R)
  const vuState = [
    { angle: VU_REST_ANGLE, vel: 0 },
    { angle: VU_REST_ANGLE, vel: 0 },
  ];

  // Reactive Video Ambient Light State (~100ms sampling)
  let lastVideoSampleAt = 0;
  const targetVideoColor = new THREE.Color('#B8D8FF');
  const currentVideoColor = new THREE.Color('#B8D8FF');
  let targetVideoIntensity = 1.9;
  let currentVideoIntensity = 0;
  let lastGlowCssAt = 0;

  // Ambient Luminous Projector Dust Motes + Act 4 Foreground Plunge Sparkles
  const ambientMotes = [];
  const magicSparkles = [];

  // Act 4 Pearl Envelope Choreography State
  let envelopeTriggered = false;
  let envelopePhase = 'idle'; // 'idle' | 'emerge' | 'hover' | 'drop' | 'gone'
  let envelopePhaseStartedAt = 0;
  let envelopeOriginCenter = { x: 0, y: 0 };
  const envelopeTimers = [];

  // Replay debounce
  let replayLocked = false;

  // Reusable scratch math objects (zero per-frame GC)
  const _camForward = new THREE.Vector3();
  const _camRight = new THREE.Vector3();
  const _camUp = new THREE.Vector3();
  const _camPos = new THREE.Vector3();
  const _camQuat = new THREE.Quaternion();
  const _camScale = new THREE.Vector3();
  const _tiltQuat = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    DECK_TILT_X
  );
  const _tmpPos = new THREE.Vector3();
  const _tmpQuat = new THREE.Quaternion();
  const _tmpScale = new THREE.Vector3();

  // ==========================================================================
  // CAMERA-RELATIVE 3D DECK POSITIONING
  // - READY_TO_PLAY: Vertically centered hero scale (effortless iPhone PLAY tap)
  // - PLAYING: Smooth 0.85s easeOutCubic descent to bottom ~24.5-26% resting dock
  // ==========================================================================

  function syncDeckToCamera() {
    if (!camera) return;
    camera.updateMatrixWorld(true);
    camera.matrixWorld.decompose(_camPos, _camQuat, _camScale);

    _camForward.set(0, 0, -1).applyQuaternion(_camQuat);
    _camUp.set(0, 1, 0).applyQuaternion(_camQuat);
    _camRight.set(1, 0, 0).applyQuaternion(_camQuat);

    const fovRad = THREE.MathUtils.degToRad(camera.fov || 42);
    const visH = 2 * DECK_DIST * Math.tan(fovRad * 0.5);
    const aspect = camera.aspect || viewportW / Math.max(1, viewportH);
    const visW = visH * aspect;
    const isPortrait = aspect < 0.85;

    // Final bottom resting pose (~24.5-26% lower zone)
    const bottomScaleByW = (visW * 1.008) / DECK_W;
    const bottomScaleByH = (visH * 0.242) / DECK_H;
    const bottomScale = Math.min(bottomScaleByW, bottomScaleByH);
    const bottomFaceH = DECK_H * bottomScale;
    const bottomCenterY = -visH * 0.5 + bottomFaceH * 0.475;

    // Centered Hero pose for READY_TO_PLAY (slightly larger/hero while keeping knobs & bay unclipped)
    const heroScaleByW = (visW * (isPortrait ? 1.032 : 0.86)) / DECK_W;
    const heroScaleByH = (visH * (isPortrait ? 0.30 : 0.36)) / DECK_H;
    const heroScale = Math.min(heroScaleByW, heroScaleByH);
    const heroFaceH = DECK_H * heroScale;
    const heroCenterY = visH * 0.015;

    let currentScale;
    let centerYOffset;
    let tiltX;

    if (deckMode === 'ready') {
      const riseEase = easeOutCubic(deckRiseProgress);
      currentScale = heroScale * (0.9 + 0.1 * riseEase);
      const riseOffset = (1 - riseEase) * (heroFaceH * 0.42);
      centerYOffset = heroCenterY - riseOffset;
      tiltX = DECK_TILT_HERO_X + (1 - riseEase) * 0.05;
    } else {
      const descentEase = easeOutCubic(deckDescentProgress);
      currentScale = THREE.MathUtils.lerp(heroScale, bottomScale, descentEase);
      centerYOffset = THREE.MathUtils.lerp(heroCenterY, bottomCenterY, descentEase);
      tiltX = THREE.MathUtils.lerp(DECK_TILT_HERO_X, DECK_TILT_X, descentEase);
    }

    deckScale = currentScale;
    _dynamicTiltQuat.setFromAxisAngle(_xAxis, tiltX);

    deckRoot.position
      .copy(_camPos)
      .addScaledVector(_camForward, DECK_DIST)
      .addScaledVector(_camUp, centerYOffset);
    deckRoot.quaternion.copy(_camQuat).multiply(_dynamicTiltQuat);
    deckRoot.scale.setScalar(deckScale);

    // Track approximate screen-space horizon of the deck top edge for particle spawn
    const topFractionFromBottom = clamp((bottomFaceH * 1.06) / visH, 0.22, 0.3);
    deckHorizonY = viewportH * (1 - topFractionFromBottom);
  }

  // ==========================================================================
  // DOM MOUNTING & CANVAS SIZING
  // ==========================================================================

  function setThemeColor(hex) {
    if (themeMeta) {
      themeMeta.setAttribute('content', hex);
    }
  }

  function mountDom() {
    if (isMounted) return;

    if (stageEl) {
      stageEl.querySelectorAll('[data-ps-backdrop="true"]').forEach((n) => n.remove());
      stageEl.appendChild(createBackdropFragment());
      moteCanvas = stageEl.querySelector('#projection-particles');
      moteCtx = moteCanvas ? moteCanvas.getContext('2d', { alpha: true }) : null;
    }

    if (overlayEl) {
      overlayEl.querySelectorAll('[data-ps-overlay="true"]').forEach((n) => n.remove());
      overlayEl.appendChild(createOverlayFragment());
      sparkleCanvas = overlayEl.querySelector('.envelope-sparkles-canvas');
      sparkleCtx = sparkleCanvas ? sparkleCanvas.getContext('2d', { alpha: true }) : null;
      envelopeAnchorEl = overlayEl.querySelector('.magic-envelope-anchor');
      envelopeEl = overlayEl.querySelector('.magic-envelope');
      replayOverlayEl = overlayEl.querySelector('#replay-overlay');
      replayBtnEl = overlayEl.querySelector('#replay-btn');

      if (replayBtnEl) {
        replayBtnEl.addEventListener('click', handleReplayClick);
      }
    }

    isMounted = true;
  }

  function sizeCanvases(width, height) {
    viewportW = Math.max(1, width || window.innerWidth || 390);
    viewportH = Math.max(1, height || window.innerHeight || 844);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(viewportW * dpr));
    const targetH = Math.max(1, Math.round(viewportH * dpr));

    if (moteCanvas && moteCtx) {
      if (moteCanvas.width !== targetW || moteCanvas.height !== targetH) {
        moteCanvas.width = targetW;
        moteCanvas.height = targetH;
      }
      moteCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    if (sparkleCanvas && sparkleCtx) {
      if (sparkleCanvas.width !== targetW || sparkleCanvas.height !== targetH) {
        sparkleCanvas.width = targetW;
        sparkleCanvas.height = targetH;
      }
      sparkleCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  // ==========================================================================
  // REACTIVE VIDEO AMBIENT COLOR SAMPLING (~100ms)
  // ==========================================================================

  function sampleReactiveVideoLight(now) {
    if (!sampleCtx || !video || video.readyState < 2) return;
    if (now - lastVideoSampleAt < VIDEO_SAMPLE_INTERVAL_MS) return;
    lastVideoSampleAt = now;

    try {
      sampleCtx.drawImage(video, 0, 0, 8, 8);
      const data = sampleCtx.getImageData(0, 0, 8, 8).data;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let weightSum = 0;

      // Weight the lower/middle 75% of the video frame more strongly since it sits right above the deck
      for (let y = 1; y < 8; y += 1) {
        const rowWeight = 0.65 + (y / 7) * 0.7;
        for (let x = 0; x < 8; x += 1) {
          const i = (y * 8 + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
          const w = rowWeight * (0.4 + lum * 0.9);
          rSum += r * w;
          gSum += g * w;
          bSum += b * w;
          weightSum += w;
        }
      }

      if (weightSum > 0) {
        let r = rSum / weightSum / 255;
        let g = gSum / weightSum / 255;
        let b = bSum / weightSum / 255;

        // Gently boost luminance floor & saturation so reflections feel richly alive on dark aluminum
        const maxC = Math.max(r, g, b, 0.001);
        const minC = Math.min(r, g, b);
        const mid = (maxC + minC) * 0.5;
        const satBoost = 1.38;
        r = clamp(mid + (r - mid) * satBoost, 0.16, 1.0);
        g = clamp(mid + (g - mid) * satBoost, 0.18, 1.0);
        b = clamp(mid + (b - mid) * satBoost, 0.22, 1.0);

        const lift = 0.72 / Math.max(0.32, Math.max(r, g, b));
        r = clamp(r * Math.min(1.5, lift), 0.25, 1.0);
        g = clamp(g * Math.min(1.5, lift), 0.28, 1.0);
        b = clamp(b * Math.min(1.5, lift), 0.34, 1.0);

        targetVideoColor.setRGB(r, g, b);
        const frameEnergy = clamp((rSum + gSum + bSum) / (weightSum * 3 * 255), 0.12, 0.95);
        targetVideoIntensity = 1.65 + frameEnergy * 1.45;
      }
    } catch (_) {
      // Safe fallback if canvas readback is unavailable
      targetVideoColor.set('#C6DEFF');
      targetVideoIntensity = 1.85;
    }
  }

  // ==========================================================================
  // 2D AMBIENT PROJECTOR MOTES & ACT 4 FOREGROUND SPARKLES
  // ==========================================================================

  function createAmbientMote(randomY = false) {
    const baseY = deckHorizonY > 0 ? deckHorizonY + 6 : viewportH * 0.74;
    const maxRise = Math.max(150, baseY - 16);
    const y = randomY ? baseY - Math.random() * maxRise : baseY - Math.random() * 14;
    const x = viewportW * (0.06 + Math.random() * 0.88);
    return {
      baseX: x,
      y,
      vy: 9 + Math.random() * 16, // Slow, dreamy cinema-projector dust drift
      size: 1.0 + Math.random() * 1.6,
      alpha: 0.2 + Math.random() * 0.38,
      swayAmp: 6 + Math.random() * 13,
      swaySpeed: 0.45 + Math.random() * 0.85,
      phase: Math.random() * Math.PI * 2,
      kind: Math.random() < 0.34 ? 'ice' : 'warm',
    };
  }

  function seedAmbientMotes() {
    ambientMotes.length = 0;
    for (let i = 0; i < AMBIENT_MOTE_COUNT; i += 1) {
      ambientMotes.push(createAmbientMote(true));
    }
  }

  function spawnMagicSparkle(x, y, vx, vy, size, lifeMs, isGold) {
    if (magicSparkles.length > 140) {
      magicSparkles.shift();
    }
    magicSparkles.push({
      x,
      y,
      vx,
      vy,
      size,
      bornAt: performance.now(),
      lifeMs,
      isGold,
      twinkle: Math.random() * Math.PI * 2,
    });
  }

  function readEnvelopeScreenCenter(now) {
    // Compute exact screen-space center analytically from cached origin + plunge bezier
    // to avoid per-frame forced layout (`getBoundingClientRect`) during Act 4 animations.
    let y = envelopeOriginCenter.y || viewportH * 0.56;
    if (envelopePhase === 'hover') {
      const u = clamp((now - envelopePhaseStartedAt) / ENVELOPE_HOVER_MS, 0, 1);
      y -= Math.sin(u * Math.PI) * 8;
    } else if (envelopePhase === 'drop') {
      const u = clamp((now - envelopePhaseStartedAt) / ENVELOPE_DROP_MS, 0, 1);
      y += -8 + easePlungeBezier(u) * viewportH * 0.64;
    }
    return {
      x: envelopeOriginCenter.x || viewportW * 0.5,
      y,
      w: envelopeOriginCenter.w || 206,
      h: envelopeOriginCenter.h || 132,
    };
  }

  function renderAmbientMotes(dt, now, playing, ended) {
    if (!moteCtx || !viewportW || !viewportH) return;
    moteCtx.clearRect(0, 0, viewportW, viewportH);

    const baseY = deckHorizonY > 0 ? deckHorizonY + 6 : viewportH * 0.74;
    const maxRise = Math.max(150, baseY - 16);
    const motionScale = playing ? 1 : 0.3;
    const dim = ended ? 0.28 : 1;

    moteCtx.save();
    moteCtx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < ambientMotes.length; i += 1) {
      const m = ambientMotes[i];
      m.y -= m.vy * motionScale * dt;

      const riseRatio = (baseY - m.y) / maxRise;
      if (riseRatio >= 1 || m.y < -12) {
        ambientMotes[i] = createAmbientMote(false);
        continue;
      }

      const fadeIn = clamp(riseRatio / 0.16, 0, 1);
      const fadeOut = clamp((1 - riseRatio) / 0.26, 0, 1);
      const twinkle = 0.72 + 0.28 * Math.sin(now * 0.0021 * m.swaySpeed + m.phase);
      const alpha = m.alpha * fadeIn * fadeOut * twinkle * dim;
      if (alpha <= 0.01) continue;

      const px = m.baseX + Math.sin(now * 0.00075 * m.swaySpeed + m.phase) * m.swayAmp;
      const drawR = m.size * 2.55;
      moteCtx.globalAlpha = clamp(alpha, 0, 1);
      moteCtx.drawImage(
        m.kind === 'ice' ? spriteIce : spriteWarm,
        px - drawR,
        m.y - drawR,
        drawR * 2,
        drawR * 2
      );
    }

    moteCtx.restore();
  }

  function renderEnvelopeSparkles(dt, now, envCenter) {
    if (!sparkleCtx || !viewportW || !viewportH) return;

    // Emit gentle perimeter sparkles during hover & rich golden/ice comet trail during plunge
    if (envelopePhase === 'hover' && envCenter) {
      if (Math.random() < 0.72) {
        spawnMagicSparkle(
          envCenter.x + (Math.random() - 0.5) * envCenter.w * 1.06,
          envCenter.y + (Math.random() - 0.5) * envCenter.h * 0.94,
          (Math.random() - 0.5) * 26,
          -16 - Math.random() * 26,
          2.0 + Math.random() * 2.6,
          560 + Math.random() * 420,
          Math.random() > 0.42
        );
      }
    } else if (envelopePhase === 'drop' && envCenter) {
      for (let i = 0; i < 4; i += 1) {
        spawnMagicSparkle(
          envCenter.x + (Math.random() - 0.5) * envCenter.w * 0.76,
          envCenter.y - envCenter.h * 0.12 + (Math.random() - 0.5) * 26,
          (Math.random() - 0.5) * 48,
          -40 - Math.random() * 76,
          2.2 + Math.random() * 3.4,
          480 + Math.random() * 340,
          Math.random() > 0.44
        );
      }
    }

    sparkleCtx.clearRect(0, 0, viewportW, viewportH);
    if (magicSparkles.length === 0) return;

    sparkleCtx.save();
    sparkleCtx.globalCompositeOperation = 'lighter';

    for (let i = magicSparkles.length - 1; i >= 0; i -= 1) {
      const s = magicSparkles[i];
      const age = now - s.bornAt;
      if (age >= s.lifeMs) {
        magicSparkles.splice(i, 1);
        continue;
      }

      const u = age / s.lifeMs;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.max(0, 1 - dt * 1.4);
      s.vy += 24 * dt;

      const lifeAlpha = (1 - u) * (1 - u);
      const alpha = lifeAlpha * (0.74 + 0.26 * Math.sin(now * 0.022 + s.twinkle));
      const r = s.size * (0.45 + 0.55 * (1 - u));
      const drawR = r * 3.2;

      sparkleCtx.globalAlpha = clamp(alpha, 0, 1);
      sparkleCtx.drawImage(
        s.isGold ? spriteGold : spriteIce,
        s.x - drawR,
        s.y - drawR,
        drawR * 2,
        drawR * 2
      );

      if (r > 2.1) {
        sparkleCtx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.84).toFixed(3)})`;
        sparkleCtx.lineWidth = 0.85;
        sparkleCtx.beginPath();
        sparkleCtx.moveTo(s.x - r * 2.1, s.y);
        sparkleCtx.lineTo(s.x + r * 2.1, s.y);
        sparkleCtx.moveTo(s.x, s.y - r * 2.1);
        sparkleCtx.lineTo(s.x, s.y + r * 2.1);
        sparkleCtx.stroke();
      }
    }

    sparkleCtx.restore();
  }

  // ==========================================================================
  // EVENT HANDLERS
  // ==========================================================================

  function clearEnvelopeTimers() {
    while (envelopeTimers.length > 0) {
      window.clearTimeout(envelopeTimers.pop());
    }
  }

  function handleVideoEnded() {
    if (!isActive || isDisposed) return;
    showReplay();
  }

  function handleReplayClick(event) {
    event.preventDefault();
    if (replayLocked || isDisposed) return;
    replayLocked = true;
    if (typeof onReplay === 'function') {
      onReplay();
    }
  }

  if (video) {
    video.addEventListener('ended', handleVideoEnded);
  }

  // ==========================================================================
  // PUBLIC API
  // ==========================================================================

  /**
   * Intermediate READY_TO_PLAY presentation:
   * Shows the 3D PBR cassette deck vertically centered in hero scale over the
   * dark cozy Christmas bokeh penumbra with the smoked glass door open to accept
   * the rewound black cassette, while video stays hidden & paused at DROP_TIME.
   */
  function presentReady() {
    if (isDisposed) return;
    mountDom();

    deckMode = 'ready';
    isActive = true;
    replayLocked = false;
    deckRiseProgress = 0;
    deckDescentProgress = 0;
    readyElapsed = 0;
    playLedArmed = false;
    playLedGlow = 0;
    playLatchAmount = 0;
    if (playKeyGroup) {
      playKeyGroup.position.z = KEY_REST_Z;
    }

    doorAngle = DOOR_OPEN_ANGLE;
    doorClosing = false;
    doorCloseElapsed = 0;
    doorPivot.rotation.x = DOOR_OPEN_ANGLE;

    // Keep room theme & video backdrop strictly hidden until PLAY is pressed
    document.documentElement.classList.remove('is-projection');
    setThemeColor(THEME_ROOM);

    if (stageEl) {
      stageEl.classList.remove('is-active', 'is-ended');
      stageEl.setAttribute('aria-hidden', 'true');
    }
    if (overlayEl) {
      overlayEl.classList.remove('is-active', 'is-ended');
      overlayEl.setAttribute('aria-hidden', 'true');
    }
    if (replayOverlayEl) {
      replayOverlayEl.setAttribute('aria-hidden', 'true');
    }

    sizeCanvases(window.innerWidth, window.innerHeight);
    deckRoot.visible = true;
    syncDeckToCamera();
  }

  /**
   * Transitions smoothly from READY_TO_PLAY -> PLAYING:
   * - Begins the 0.85s easeOutCubic descent from hero center -> bottom ~25%
   * - Latches the physical 3D PLAY key inward & locks its backlit LED steady-on
   * - Blooms the full-screen organic video projection backdrop behind the deck
   */
  function startPlayback() {
    if (isDisposed) return;
    mountDom();

    const wasReady = deckMode === 'ready';
    deckMode = 'playing';
    isActive = true;
    replayLocked = false;
    deckRiseProgress = 1;
    deckDescentProgress = wasReady ? 0 : 1;
    // Defer the first Ambilight GPU-to-CPU getImageData readback by 140ms so the
    // very first video decode & 0.85s deck descent frame stays completely unobstructed!
    lastVideoSampleAt = performance.now();
    lastGlowCssAt = performance.now();

    document.documentElement.classList.add('is-projection');
    setThemeColor(THEME_PROJECTION);

    if (stageEl) {
      stageEl.classList.remove('is-ended');
      stageEl.classList.add('is-active');
      stageEl.setAttribute('aria-hidden', 'false');
    }

    if (overlayEl) {
      overlayEl.classList.remove('is-ended');
      overlayEl.classList.add('is-active');
      overlayEl.setAttribute('aria-hidden', 'false');
    }

    if (replayOverlayEl) {
      replayOverlayEl.setAttribute('aria-hidden', 'true');
    }

    sizeCanvases(window.innerWidth, window.innerHeight);
    deckRoot.visible = true;
    syncDeckToCamera();

    if (ambientMotes.length === 0) {
      seedAmbientMotes();
    }
  }

  function activate() {
    startPlayback();
  }

  /**
   * Generous 3D Raycast (+ screen-space tolerance fallback) onto the physical PLAY key.
   * Invokes `onPlayPress()` SYNCHRONOUSLY inside touchstart/pointerdown so iOS Safari
   * unlocks & plays the parked <video> with zero latency.
   */
  function handlePointerDown(clientX, clientY, width, height) {
    if (isDisposed || deckMode !== 'ready' || !playLedArmed || !camera || !playKeyGroup || !playHitboxMesh) {
      return false;
    }

    const vw = width || viewportW || window.innerWidth || 390;
    const vh = height || viewportH || window.innerHeight || 844;
    if (vw <= 0 || vh <= 0) return false;

    syncDeckToCamera();
    camera.updateMatrixWorld(true);
    deckRoot.updateMatrixWorld(true);

    playPointerNdc.set((clientX / vw) * 2 - 1, -(clientY / vh) * 2 + 1);
    playRaycaster.setFromCamera(playPointerNdc, camera);

    let hit = playRaycaster.intersectObject(playHitboxMesh, false).length > 0;

    // Generous ~52px screen-space radius fallback around PLAY button center for effortless iPhone taps
    if (!hit) {
      playKeyGroup.getWorldPosition(playKeyWorldPos);
      playKeyProjPos.copy(playKeyWorldPos).project(camera);
      const sx = (playKeyProjPos.x * 0.5 + 0.5) * vw;
      const sy = (-playKeyProjPos.y * 0.5 + 0.5) * vh;
      const dx = clientX - sx;
      const dy = clientY - sy;
      hit = dx * dx + dy * dy <= 52 * 52;
    }

    if (!hit) return false;

    if (typeof onPlayPress === 'function') {
      onPlayPress();
    }
    return true;
  }

  function closeDeckDoor() {
    if (isDisposed || !isActive) return;
    doorClosing = true;
    doorCloseElapsed = 0;
    if (deckMode === 'ready') {
      playLedArmed = true;
      readyElapsed = 0;
    }
  }

  function getCassetteBayPose(outPos, outQuat, outScaleVec) {
    const pos = outPos || new THREE.Vector3();
    const quat = outQuat || new THREE.Quaternion();
    const scl = outScaleVec || new THREE.Vector3();

    syncDeckToCamera();
    deckRoot.updateMatrixWorld(true);
    bayAnchor.matrixWorld.decompose(pos, quat, scl);

    return {
      position: pos,
      quaternion: quat,
      scale: scl.x,
    };
  }

  function triggerEnvelope() {
    if (isDisposed || !isActive || envelopeTriggered) return;
    mountDom();
    if (!envelopeAnchorEl) return;

    envelopeTriggered = true;
    clearEnvelopeTimers();

    // Compute origin analytically before mutating classes (zero synchronous reflow / offsetWidth stall!)
    const envW = clamp(viewportW * 0.54, 194, 228);
    const envH = envW / 1.56;
    const cx = viewportW * 0.5;
    const cy = Math.max(envH * 0.6, deckHorizonY - clamp(viewportH * 0.054, 26, 52) - envH * 0.5);
    envelopeOriginCenter = { x: cx, y: cy, w: envW, h: envH };

    envelopeAnchorEl.classList.remove('phase-emerge', 'phase-hover', 'phase-drop', 'phase-gone');

    // Defer Ambilight drawImage(video) readback past the brief 0.35s envelope layer-promotion
    // window so GPU command-buffer flush never collides with Act 4 materialization!
    lastVideoSampleAt = performance.now() + ENVELOPE_EMERGE_MS;

    // Phase 1: Luminous Materialization + Golden/Ice Sparkle Burst (~0.35s)
    envelopePhase = 'emerge';
    envelopePhaseStartedAt = performance.now();
    envelopeAnchorEl.classList.add('phase-emerge');

    for (let i = 0; i < 36; i += 1) {
      const ang = (Math.PI * 2 * i) / 36 + (Math.random() - 0.5) * 0.24;
      const spd = 34 + Math.random() * 116;
      spawnMagicSparkle(
        cx + (Math.random() - 0.5) * 86,
        cy + (Math.random() - 0.5) * 52,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd - 22,
        2.1 + Math.random() * 3.1,
        520 + Math.random() * 440,
        i % 2 === 0
      );
    }

    // Phase 2: Floating Hover, Gentle Sway & Specular Sheen (~0.90s)
    envelopeTimers.push(
      window.setTimeout(() => {
        if (!isActive || isDisposed || !envelopeAnchorEl) return;
        envelopePhase = 'hover';
        envelopePhaseStartedAt = performance.now();
        envelopeAnchorEl.classList.remove('phase-emerge');
        envelopeAnchorEl.classList.add('phase-hover');
      }, ENVELOPE_EMERGE_MS)
    );

    // Phase 3: Rapid Plunge IN FRONT OF 3D Deck Past Bottom Bezel (~0.58s)
    envelopeTimers.push(
      window.setTimeout(() => {
        if (!isActive || isDisposed || !envelopeAnchorEl) return;
        envelopePhase = 'drop';
        envelopePhaseStartedAt = performance.now();
        envelopeAnchorEl.classList.remove('phase-hover');
        envelopeAnchorEl.classList.add('phase-drop');
      }, ENVELOPE_EMERGE_MS + ENVELOPE_HOVER_MS)
    );

    // Phase 4: Cleanly Park Offscreen While Foreground Trail Dissipates
    envelopeTimers.push(
      window.setTimeout(() => {
        if (!isActive || isDisposed || !envelopeAnchorEl) return;
        envelopePhase = 'gone';
        envelopeAnchorEl.classList.remove('phase-drop');
        envelopeAnchorEl.classList.add('phase-gone');
      }, ENVELOPE_TOTAL_MS)
    );
  }

  function showReplay() {
    if (isDisposed) return;
    mountDom();

    replayLocked = false;
    document.body.dataset.ended = 'true';
    stageEl?.classList.add('is-ended');
    overlayEl?.classList.add('is-ended');
    if (replayOverlayEl) {
      replayOverlayEl.setAttribute('aria-hidden', 'false');
    }
  }

  function update(dt, elapsed) {
    if (!isActive || isDisposed) return;
    const safeDt = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0.001, 0.05);
    const now = performance.now();
    const t = Number.isFinite(elapsed) ? elapsed : now * 0.001;

    const isReadyState = deckMode === 'ready';
    const isPlayingState = deckMode === 'playing';

    // Read envelope layout BEFORE DOM/style writes to avoid layout thrash
    const envCenter =
      isPlayingState && (envelopePhase === 'hover' || envelopePhase === 'drop')
        ? readEnvelopeScreenCenter(now)
        : null;

    // 1. Smooth 3D Deck Positioning:
    //    - READY_TO_PLAY: Smooth rise into centered hero pose
    //    - PLAYING: Smooth 0.85s easeOutCubic descent from hero center -> bottom ~25%
    if (isReadyState) {
      if (deckRiseProgress < 1) {
        deckRiseProgress = Math.min(1, deckRiseProgress + safeDt / 0.46);
      }
      if (playLedArmed) {
        readyElapsed += safeDt;
      }
    } else if (isPlayingState && deckDescentProgress < 1) {
      deckDescentProgress = Math.min(1, deckDescentProgress + safeDt / DECK_DESCENT_SEC);
    }
    syncDeckToCamera();

    // 2. Hinged smoked translucent glass door mechanical latch (~240ms)
    if (doorClosing) {
      doorCloseElapsed += safeDt * 1000;
      const p = clamp(doorCloseElapsed / DOOR_CLOSE_MS, 0, 1);
      // Crisp damped mechanical closure with tiny tactile settle at end
      const eased = 1 - Math.pow(1 - p, 3);
      const settle = p > 0.78 ? Math.sin(((p - 0.78) / 0.22) * Math.PI) * -0.012 : 0;
      doorAngle = DOOR_OPEN_ANGLE * (1 - eased) + settle;
      if (p >= 1) {
        doorAngle = 0;
        doorClosing = false;
      }
      doorPivot.rotation.x = doorAngle;
    }

    const ended =
      isPlayingState &&
      (Boolean(video && video.ended) ||
        Boolean(overlayEl && overlayEl.classList.contains('is-ended')));
    const playing = isPlayingState && Boolean(video && !video.paused && !video.ended);

    // 3. Reactive Video Ambient Light (warm poised studio sheen in READY_TO_PLAY -> live video in PLAYING)
    if (isReadyState) {
      targetVideoColor.set('#FFE0B8');
      targetVideoIntensity = 1.48;
    } else if (playing) {
      sampleReactiveVideoLight(now);
    } else {
      targetVideoIntensity = ended ? 0.55 : 0.9;
    }
    const colorLerp = Math.min(1, safeDt * 5.2);
    currentVideoColor.lerp(targetVideoColor, colorLerp);
    currentVideoIntensity += (targetVideoIntensity - currentVideoIntensity) * Math.min(1, safeDt * 4.5);
    videoAmbientLight.color.copy(currentVideoColor);
    videoAmbientLight.intensity = currentVideoIntensity;

    // Sync wide atmospheric CSS glow tint smoothly (>=140ms throttle) only when projection is active
    if (isPlayingState && stageEl && now - lastGlowCssAt >= VIDEO_SAMPLE_INTERVAL_MS) {
      lastGlowCssAt = now;
      const r = Math.round(clamp(currentVideoColor.r * 255, 90, 255));
      const g = Math.round(clamp(currentVideoColor.g * 255, 100, 255));
      const b = Math.round(clamp(currentVideoColor.b * 255, 120, 255));
      stageEl.style.setProperty('--proj-glow-rgb', `${r}, ${g}, ${b}`);
    }

    // 4. Dual Analog VU Meters — Idle at -20 dB in READY_TO_PLAY, alive on PLAYING!
    const beatPulse = Math.pow(0.5 + 0.5 * Math.sin(t * 10.45), 2.3);
    const halfBeat = 0.5 + 0.5 * Math.sin(t * 5.22 + 0.75);
    const vocalL = 0.5 + 0.5 * Math.sin(t * 2.85 + Math.sin(t * 1.18) * 1.45);
    const vocalR = 0.5 + 0.5 * Math.sin(t * 3.12 + 0.88 + Math.cos(t * 1.32) * 1.35);
    const transientL = 0.5 + 0.5 * Math.sin(t * 16.4 + 0.3);
    const transientR = 0.5 + 0.5 * Math.sin(t * 15.6 + 2.0);

    const vuTarget0 = playing
      ? clamp(0.28 + beatPulse * 0.34 + vocalL * 0.25 + halfBeat * 0.08 + transientL * 0.08, 0.14, 0.98)
      : 0;
    const vuTarget1 = playing
      ? clamp(0.26 + beatPulse * 0.32 + vocalR * 0.27 + halfBeat * 0.09 + transientR * 0.09, 0.14, 0.98)
      : 0;

    for (let ch = 0; ch < 2; ch += 1) {
      const targetVal = ch === 0 ? vuTarget0 : vuTarget1;
      const targetAngle = VU_REST_ANGLE + targetVal * (VU_MAX_ANGLE - VU_REST_ANGLE);
      const st = vuState[ch];
      const stiffness = playing ? 165 : 58;
      const damping = playing ? 17.5 : 13.5;
      const accel = (targetAngle - st.angle) * stiffness - st.vel * damping;
      st.vel += accel * safeDt;
      st.angle = clamp(st.angle + st.vel * safeDt, VU_MAX_ANGLE - 0.06, VU_REST_ANGLE + 0.04);
      if (vuNeedlePivots[ch]) {
        vuNeedlePivots[ch].rotation.z = st.angle;
      }
    }

    // Warm VU lamp + cassette bay backlight
    const targetLamp = playing ? 0.74 : isReadyState ? 0.38 : ended ? 0.26 : 0.44;
    for (let i = 0; i < vuFaceMaterials.length; i += 1) {
      vuFaceMaterials[i].emissiveIntensity +=
        (targetLamp - vuFaceMaterials[i].emissiveIntensity) * Math.min(1, safeDt * 5);
    }
    const targetBayGlow = playing ? 0.72 : isReadyState ? 0.54 : ended ? 0.22 : 0.42;
    matBayBacklight.emissiveIntensity +=
      (targetBayGlow - matBayBacklight.emissiveIntensity) * Math.min(1, safeDt * 5);
    bayInternalLight.intensity = playing ? 0.9 : isReadyState ? 0.78 : ended ? 0.38 : 0.56;

    // 5. Physical PLAY Key Depression + Rear Hardware LED (1.6s Sinusoidal Pulse -> Steady On!)
    const targetLatch = isPlayingState && !ended ? 1 : 0;
    playLatchAmount += (targetLatch - playLatchAmount) * Math.min(1, safeDt * 18);
    if (playKeyGroup) {
      playKeyGroup.position.z = KEY_REST_Z - playLatchAmount * 0.036;
    }

    let targetLedLevel = 0;
    if (isReadyState && playLedArmed) {
      // Smooth continuous ~1.6s sinusoidal breathing (fade-in / fade-out)
      const breath = 0.5 - 0.5 * Math.cos(readyElapsed * ((Math.PI * 2) / PLAY_PULSE_PERIOD));
      targetLedLevel = 0.14 + breath * 0.86;
    } else if (isPlayingState && !ended) {
      // Steady, poised backlit illumination once PLAY is latched
      targetLedLevel = 0.74;
    } else if (ended) {
      targetLedLevel = 0.14;
    }

    const ledBlend = isReadyState ? Math.min(1, safeDt * 16) : Math.min(1, safeDt * 8);
    playLedGlow += (targetLedLevel - playLedGlow) * ledBlend;

    if (playKeyFaceMat) {
      playKeyFaceMat.emissiveIntensity = playLedGlow * 2.35;
    }
    matPlayLed.emissiveIntensity = playLedGlow * 2.4;
    matPlaySlitGlow.opacity = clamp(playLedGlow * 0.86, 0, 0.92);
    matPlaySeamEdge.opacity = clamp(playLedGlow * 0.72, 0, 0.85);
    if (playBacklight) {
      playBacklight.intensity = playLedGlow * 1.32;
    }

    matPowerLed.emissive.set(ended ? '#E09B46' : '#48F29C');
    matPowerLed.emissiveIntensity = ended ? 1.1 : 1.6;

    // 6. 2D Canvas Layers (only paint projector motes & envelope sparkles in PLAYING state)
    if (isPlayingState) {
      renderAmbientMotes(safeDt, now, playing, ended);
      renderEnvelopeSparkles(safeDt, now, envCenter);
    }
  }

  function resize(width, height) {
    sizeCanvases(width, height);
    if (isActive || deckRoot.visible) {
      syncDeckToCamera();
    }
  }

  function reset() {
    clearEnvelopeTimers();

    deckMode = 'hidden';
    isActive = false;
    replayLocked = false;
    envelopeTriggered = false;
    envelopePhase = 'idle';
    envelopePhaseStartedAt = 0;
    deckRiseProgress = 0;
    deckDescentProgress = 0;
    readyElapsed = 0;
    playLedArmed = false;
    playLedGlow = 0;
    doorClosing = false;
    doorCloseElapsed = 0;
    doorAngle = DOOR_OPEN_ANGLE;
    doorPivot.rotation.x = DOOR_OPEN_ANGLE;
    playLatchAmount = 0;
    if (playKeyGroup) {
      playKeyGroup.position.z = KEY_REST_Z;
    }
    if (playKeyFaceMat) {
      playKeyFaceMat.emissiveIntensity = 0;
    }
    matPlayLed.emissiveIntensity = 0;
    matPlaySlitGlow.opacity = 0;
    matPlaySeamEdge.opacity = 0;
    if (playBacklight) {
      playBacklight.intensity = 0;
    }
    currentVideoIntensity = 0;
    videoAmbientLight.intensity = 0;

    vuState[0].angle = VU_REST_ANGLE;
    vuState[0].vel = 0;
    vuState[1].angle = VU_REST_ANGLE;
    vuState[1].vel = 0;
    vuNeedlePivots.forEach((p) => {
      p.rotation.z = VU_REST_ANGLE;
    });

    deckRoot.visible = false;
    ambientMotes.length = 0;
    magicSparkles.length = 0;

    if (moteCtx && viewportW && viewportH) {
      moteCtx.clearRect(0, 0, viewportW, viewportH);
    }
    if (sparkleCtx && viewportW && viewportH) {
      sparkleCtx.clearRect(0, 0, viewportW, viewportH);
    }

    if (envelopeAnchorEl) {
      envelopeAnchorEl.classList.remove('phase-emerge', 'phase-hover', 'phase-drop', 'phase-gone');
    }

    if (replayOverlayEl) {
      replayOverlayEl.setAttribute('aria-hidden', 'true');
    }

    if (stageEl) {
      stageEl.classList.remove('is-active', 'is-ended');
      stageEl.setAttribute('aria-hidden', 'true');
    }

    if (overlayEl) {
      overlayEl.classList.remove('is-active', 'is-ended');
      overlayEl.setAttribute('aria-hidden', 'true');
    }

    document.documentElement.classList.remove('is-projection');
    document.body.dataset.ended = 'false';
    setThemeColor(THEME_ROOM);
  }

  function dispose() {
    if (isDisposed) return;
    reset();
    isDisposed = true;

    if (video) {
      video.removeEventListener('ended', handleVideoEnded);
    }
    if (replayBtnEl) {
      replayBtnEl.removeEventListener('click', handleReplayClick);
    }

    if (stageEl) {
      stageEl.querySelectorAll('[data-ps-backdrop="true"]').forEach((n) => n.remove());
    }
    if (overlayEl) {
      overlayEl.querySelectorAll('[data-ps-overlay="true"]').forEach((n) => n.remove());
    }

    if (scene && deckRoot.parent === scene) {
      scene.remove(deckRoot);
    }

    localGeometries.forEach((g) => g.dispose());
    localMaterials.forEach((m) => m.dispose());
    localTextures.forEach((t) => t.dispose());
    localGeometries.length = 0;
    localMaterials.length = 0;
    localTextures.length = 0;

    isMounted = false;
  }

  /**
   * Positions the full 3D cassette deck, glass door, VU meters, and rear-LED PLAY button
   * squarely inside the camera frustum so GPU pre-warm compiles 100% of Act 3 shaders and
   * uploads 100% of textures behind the preloader curtain.
   */
  function prepareForWarmup() {
    if (isDisposed) return;
    deckMode = 'ready';
    deckRiseProgress = 1;
    deckDescentProgress = 0;
    doorPivot.rotation.x = DOOR_OPEN_ANGLE;
    if (playKeyFaceMat) {
      playKeyFaceMat.emissiveIntensity = 1.6;
    }
    matPlayLed.emissiveIntensity = 1.6;
    matPlaySlitGlow.opacity = 0.65;
    matPlaySeamEdge.opacity = 0.65;
    if (playBacklight) {
      playBacklight.intensity = 1.0;
    }
    videoAmbientLight.intensity = 1.0;
    deckRoot.visible = true;
    syncDeckToCamera();
    deckRoot.updateMatrixWorld(true);
  }

  function restoreAfterWarmup() {
    reset();
    if (ambientMotes.length === 0) {
      seedAmbientMotes();
    }
  }

  // Pre-mount backdrop/overlay DOM, pre-size 2D canvases, and pre-seed motes behind the curtain
  // so transitioning from Act 2 -> READY_TO_PLAY -> Act 3 creates ZERO DOM or canvas allocations!
  mountDom();
  sizeCanvases(window.innerWidth, window.innerHeight);
  seedAmbientMotes();

  return {
    group: deckRoot,
    prepareForWarmup,
    restoreAfterWarmup,
    presentReady,
    startPlayback,
    activate,
    handlePointerDown,
    closeDeckDoor,
    getCassetteBayPose,
    triggerEnvelope,
    showReplay,
    update,
    resize,
    reset,
    dispose,
  };
}
