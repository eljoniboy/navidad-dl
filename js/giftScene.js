import * as THREE from '../vendor/three.module.js';

/**
 * Act 1 — Cozy Dark Christmas Room & Tactile 3D Gift Box with Swipe-to-Tear
 *
 * Exports:
 *   createGiftStage({ scene, camera, materials, sfx, onOpened, onProgress })
 *
 * Visual & interactive architecture:
 *   - Deep midnight Christmas room (#06070C) with exponential atmospheric depth
 *   - Satin dark walnut wooden table catching warm light and dynamic contact shadow
 *   - Layered warm optical bokeh garlands (#FFD07A, #FFA447, #FFF1D6) with organic twinkle
 *   - Single-draw-call fine crisp warm champagne/gold dust motes (THREE.Points shader)
 *   - Beveled hollow rigid midnight-navy gift box + beveled hollow lid (ExtrudeGeometry)
 *   - Hand-wrapped pearl-ivory paper with diagonal side fold gussets + jagged torn collars
 *   - Sculpted 3D organic satin bow & ribbons built from custom CatmullRomCurve3 ribbon lofts
 *   - Volume-preserving squash & stretch idle hop with secondary spring inertia on bow & tails
 *   - Real 4-stage swipe-to-tear + tap support with live curling 3D torn paper strips
 *   - Dramatic Stage 4 ribbon untie, lid lift, dual-tone warm-gold -> ice-blue reveal & camera ease
 */

const ROOM_BG_HEX = 0x06070c;
const BOX_W = 1.38;
const BOX_D = 1.38;
const BOX_H = 1.06;
const BOX_WALL = 0.068;
const BOX_CORNER_R = 0.055;

const LID_W = 1.47;
const LID_D = 1.47;
const LID_H = 0.24;
const LID_CORNER_R = 0.062;
const LID_SEAT_Y = BOX_H - 0.145;

const OPEN_DURATION = 1.15;
const TEAR_COOLDOWN_MS = 240;
const BASE_YAW = 0.31; // Graceful 3/4 hero angle (~18 deg)
const STRIP_POOL_SIZE = 24;

// ============================================================================
// Math & Easing Helpers
// ============================================================================

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutBack(t, overshoot = 1.35) {
  const x = clamp(t, 0, 1) - 1;
  return 1 + (overshoot + 1) * x * x * x + overshoot * x * x;
}

function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

// ============================================================================
// Procedural Fallback Textures & Materials (Defensive Contract Safety)
// ============================================================================

function createCanvasTexture(size, drawFn, colorSpace = THREE.SRGBColorSpace) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFallbackBokehTexture() {
  return createCanvasTexture(128, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0.0, 'rgba(255, 250, 236, 0.92)');
    g.addColorStop(0.55, 'rgba(255, 234, 194, 0.62)');
    g.addColorStop(0.76, 'rgba(255, 240, 210, 0.80)');
    g.addColorStop(0.88, 'rgba(255, 214, 150, 0.28)');
    g.addColorStop(1.0, 'rgba(255, 190, 110, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

function createFallbackDustTexture() {
  return createCanvasTexture(64, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0.0, 'rgba(255, 252, 244, 1.0)');
    g.addColorStop(0.24, 'rgba(255, 238, 200, 0.85)');
    g.addColorStop(0.55, 'rgba(255, 214, 148, 0.18)');
    g.addColorStop(1.0, 'rgba(255, 200, 120, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

function createFallbackSoftShadowTexture() {
  return createCanvasTexture(128, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, s * 0.06, c, c, c);
    g.addColorStop(0.0, 'rgba(0, 0, 0, 0.92)');
    g.addColorStop(0.45, 'rgba(0, 0, 0, 0.56)');
    g.addColorStop(0.78, 'rgba(0, 0, 0, 0.14)');
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

function createFallbackTornAlphaTexture(variant = 0) {
  return createCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, s, s);

      const seed = (variant + 1) * 19.37;
      const noise = (t) =>
        Math.sin(t * 17.3 + seed) * 0.45 +
        Math.sin(t * 41.7 + seed * 1.9) * 0.32 +
        Math.sin(t * 97.1 + seed * 3.1) * 0.23;

      ctx.beginPath();
      const steps = 48;
      // Top jagged edge
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = s * (0.08 + u * 0.84);
        const y = s * (0.11 + noise(u * 1.1) * 0.075);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      // Right jagged edge
      for (let i = 1; i <= steps; i++) {
        const v = i / steps;
        const x = s * (0.89 + noise(v * 1.3 + 4.2) * 0.085);
        const y = s * (0.09 + v * 0.82);
        ctx.lineTo(x, y);
      }
      // Bottom jagged edge
      for (let i = steps - 1; i >= 0; i--) {
        const u = i / steps;
        const x = s * (0.08 + u * 0.84);
        const y = s * (0.89 + noise(u * 1.4 + 9.7) * 0.075);
        ctx.lineTo(x, y);
      }
      // Left jagged edge
      for (let i = steps - 1; i >= 1; i--) {
        const v = i / steps;
        const x = s * (0.11 + noise(v * 1.2 + 15.1) * 0.085);
        const y = s * (0.09 + v * 0.82);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    },
    THREE.NoColorSpace
  );
}

// ============================================================================
// High-Craft Procedural Geometry Builders
// ============================================================================

function createRoundedRectShape(w, d, radius) {
  const hw = w / 2;
  const hd = d / 2;
  const r = Math.min(radius, hw * 0.45, hd * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  return shape;
}

function createRoundedRectHole(w, d, radius) {
  const hw = w / 2;
  const hd = d / 2;
  const r = Math.min(radius, hw * 0.45, hd * 0.45);
  const hole = new THREE.Path();
  // Clockwise hole path for outer CCW shape
  hole.moveTo(-hw + r, -hd);
  hole.quadraticCurveTo(-hw, -hd, -hw, -hd + r);
  hole.lineTo(-hw, hd - r);
  hole.quadraticCurveTo(-hw, hd, -hw + r, hd);
  hole.lineTo(hw - r, hd);
  hole.quadraticCurveTo(hw, hd, hw, hd - r);
  hole.lineTo(hw, -hd + r);
  hole.quadraticCurveTo(hw, -hd, hw - r, -hd);
  hole.lineTo(-hw + r, -hd);
  return hole;
}

/**
 * Normalizes ExtrudeGeometry UVs into clean [0..1] scale for crisp PBR texture mapping.
 */
function normalizeBoxUVs(geometry, scale = 1.45) {
  const uv = geometry.attributes.uv;
  if (!uv) return geometry;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / scale + 0.5, uv.getY(i) / scale + 0.5);
  }
  uv.needsUpdate = true;
  return geometry;
}

/**
 * Hollow beveled box wall frame (extruded upward along +Y, bottom seated at y = 0).
 */
function createHollowBeveledFrameGeometry(
  outerW,
  outerD,
  height,
  wallThickness,
  cornerR,
  bevel = 0.016
) {
  const shape = createRoundedRectShape(outerW - bevel * 2, outerD - bevel * 2, Math.max(0.01, cornerR - bevel));
  const innerW = outerW - wallThickness * 2 + bevel * 2;
  const innerD = outerD - wallThickness * 2 + bevel * 2;
  if (innerW > 0.05 && innerD > 0.05) {
    shape.holes.push(createRoundedRectHole(innerW, innerD, Math.max(0.01, cornerR * 0.55)));
  }

  const extrudeDepth = Math.max(0.01, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });

  // Extrude runs along +Z; rotate so it stands cleanly along +Y with bottom at y = 0
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bevel, 0);
  normalizeBoxUVs(geo, Math.max(outerW, height));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Solid beveled slab (for box floor and lid top cap, bottom seated at y = 0).
 */
function createBeveledSlabGeometry(w, d, height, cornerR, bevel = 0.016) {
  const shape = createRoundedRectShape(w - bevel * 2, d - bevel * 2, Math.max(0.01, cornerR - bevel));
  const extrudeDepth = Math.max(0.006, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bevel, 0);
  normalizeBoxUVs(geo, Math.max(w, d));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Rounded-corner paper panel with independent per-corner radii (in XZ plane, facing +Y).
 * Used for seamless edge-to-edge lid top wrap quadrants matching the beveled lid corners.
 */
function createLidTopWrapGeometry(xMin, xMax, zMin, zMax, { rFL = 0, rFR = 0, rBR = 0, rBL = 0 } = {}) {
  // Build in XY where shape Y = -Z so rotateX(-PI/2) maps (x, y, 0) -> (x, 0, -y) = (x, 0, z) with +Y normal!
  const yMin = -zMax; // Front (+zMax)
  const yMax = -zMin; // Back (-zMin)
  const shape = new THREE.Shape();

  shape.moveTo(xMin + rFL, yMin);
  shape.lineTo(xMax - rFR, yMin);
  if (rFR > 0) shape.quadraticCurveTo(xMax, yMin, xMax, yMin + rFR);

  shape.lineTo(xMax, yMax - rBR);
  if (rBR > 0) shape.quadraticCurveTo(xMax, yMax, xMax - rBR, yMax);

  shape.lineTo(xMin + rBL, yMax);
  if (rBL > 0) shape.quadraticCurveTo(xMin, yMax, xMin, yMax - rBL);

  shape.lineTo(xMin, yMin + rFL);
  if (rFL > 0) shape.quadraticCurveTo(xMin, yMin, xMin + rFL, yMin);

  const geo = new THREE.ShapeGeometry(shape, 8);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const spanX = Math.max(LID_W, 0.01);
  const spanZ = Math.max(LID_D, 0.01);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    uv.setXY(i, px / spanX + 0.5, -py / spanZ + 0.5);
  }
  uv.needsUpdate = true;
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gently tensioned hand-wrapped paper panel with micro-pillow relief and soft edge tuck.
 */
function createPaperSheetGeometry(w, h, segsX = 6, segsY = 6, pillowAmp = 0.0055, curlBottom = 0) {
  const geo = new THREE.PlaneGeometry(w, h, segsX, segsY);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (w * 0.5); // -1..1
    const ny = y / (h * 0.5); // -1..1
    // Subtle organic paper puff in center, flush & taut right along seam borders
    const edgeTaut = Math.max(0, 1 - nx * nx) * Math.max(0, 1 - ny * ny);
    const ripple = Math.sin(nx * 2.4 + ny * 1.9) * 0.0014 * edgeTaut;
    const z = edgeTaut * pillowAmp + ripple + (ny < -0.7 ? curlBottom * Math.pow((-0.7 - ny) / 0.3, 2) : 0);
    pos.setZ(i, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Triangular hand-folded side gift-wrap gusset (authentic Christmas present side fold).
 */
function createTriangularFoldFlapGeometry(baseW, height, relief = 0.0085) {
  const geo = new THREE.BufferGeometry();
  const hw = baseW * 0.5;
  const hh = height * 0.5;
  // Slightly lifted center apex where paper folds converge
  const vertices = new Float32Array([
    -hw, -hh, 0.001,
    hw, -hh, 0.001,
    0, hh * 0.94, relief,
  ]);
  const uvs = new Float32Array([
    0.0, 0.0,
    1.0, 0.0,
    0.5, 1.0,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved jagged torn-paper collar flap that peels outward along an exposed seam.
 */
function createTornFlapGeometry(w, h, curlAngle = 0.72, curlAxis = 'y', bendSign = 1) {
  const segsX = 6;
  const segsY = 8;
  const geo = new THREE.PlaneGeometry(w, h, segsX, segsY);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const u = (x + w * 0.5) / w; // 0..1
    const v = (y + h * 0.5) / h; // 0..1

    if (curlAxis === 'x') {
      // Curls away along +X (or -X) edge
      const t = clamp(bendSign > 0 ? u : 1 - u, 0, 1);
      const curveT = Math.pow(t, 1.65);
      const liftZ = Math.sin(curveT * curlAngle) * w * 0.42;
      const pullX = (1 - Math.cos(curveT * curlAngle)) * w * 0.22 * (bendSign > 0 ? -1 : 1);
      const wave = Math.sin(v * Math.PI * 3.0) * 0.008 * curveT;
      pos.setXYZ(i, x + pullX, y, liftZ + wave);
    } else {
      // Curls away along +Y (or -Y) edge
      const t = clamp(bendSign > 0 ? v : 1 - v, 0, 1);
      const curveT = Math.pow(t, 1.65);
      const liftZ = Math.sin(curveT * curlAngle) * h * 0.36;
      const pullY = (1 - Math.cos(curveT * curlAngle)) * h * 0.18 * (bendSign > 0 ? -1 : 1);
      const wave = Math.sin(u * Math.PI * 3.0) * 0.008 * curveT;
      pos.setXYZ(i, x, y + pullY, liftZ + wave);
    }
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom 3D Satin Ribbon Loft along a CatmullRomCurve3.
 * Uses parallel transport from an explicit `initialWidthDir` (ribbon width axis) so
 * width and outward normal (`binormal x tangent`) stay twist-free and geometrically exact.
 * Produces a flat silk-ribbon profile with gentle cross-section pillowing,
 * variable width pinching at bow knots, controlled twist, and crisp selvedge thickness.
 */
function createRibbonLoftGeometry(curve, options = {}) {
  const {
    lengthSegments = 40,
    widthSegments = 4,
    width = 0.18,
    widthFn = null,
    thickness = 0.011,
    twistFn = null,
    initialWidthDir = new THREE.Vector3(1, 0, 0),
    uvRepeatLength = 2.6,
    vNotchDepth = 0,
    crossArch = 0.006,
  } = options;

  const cols = widthSegments + 1;
  const rows = lengthSegments + 1;
  const halfT = thickness * 0.5;

  const positions = [];
  const uvs = [];
  const indices = [];

  const tangent = new THREE.Vector3();
  const prevBinormal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const point = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  // Compute twist-free parallel transport frames along curve
  const frames = [];
  for (let i = 0; i < rows; i++) {
    const t = i / lengthSegments;
    curve.getPointAt(t, point);
    curve.getTangentAt(t, tangent).normalize();

    if (i === 0) {
      // Project explicit ribbon width axis orthogonal to initial tangent
      binormal.copy(initialWidthDir).addScaledVector(tangent, -initialWidthDir.dot(tangent));
      if (binormal.lengthSq() < 1e-5) {
        const fallback = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        binormal.crossVectors(tangent, fallback);
      }
      binormal.normalize();
      normal.crossVectors(binormal, tangent).normalize();
    } else {
      // Parallel transport previous width axis to eliminate Frenet flipping
      binormal.copy(prevBinormal).addScaledVector(tangent, -prevBinormal.dot(tangent));
      if (binormal.lengthSq() < 1e-6) {
        binormal.copy(initialWidthDir).addScaledVector(tangent, -initialWidthDir.dot(tangent));
      }
      binormal.normalize();
      normal.crossVectors(binormal, tangent).normalize();
    }
    prevBinormal.copy(binormal);

    // Apply optional artistic twist around tangent
    const tw = twistFn ? twistFn(t) : 0;
    let finalN = normal.clone();
    let finalB = binormal.clone();
    if (Math.abs(tw) > 1e-5) {
      const c = Math.cos(tw);
      const s = Math.sin(tw);
      finalB = binormal.clone().multiplyScalar(c).addScaledVector(normal, s).normalize();
      finalN = normal.clone().multiplyScalar(c).addScaledVector(binormal, -s).normalize();
    }

    frames.push({
      p: point.clone(),
      t: tangent.clone(),
      n: finalN,
      b: finalB,
      uParam: t,
    });
  }

  // Helper to emit top surface (sign = +1, outward normal +n) or bottom surface (sign = -1)
  const emitSurface = (sign) => {
    const baseVertex = positions.length / 3;
    for (let i = 0; i < rows; i++) {
      const f = frames[i];
      const t = f.uParam;
      const w = widthFn ? widthFn(t) : width;

      for (let j = 0; j < cols; j++) {
        const sNorm = j / widthSegments; // 0..1
        const across = (sNorm - 0.5) * 2; // -1..1
        // Gentle silk pillow arch bulging toward outward normal
        const arch = (1 - across * across) * crossArch;
        // Optional V-notch dovetail cut at tail end
        let notchBack = 0;
        if (vNotchDepth > 0 && t > 0.86) {
          const endFactor = (t - 0.86) / 0.14;
          notchBack = (1 - Math.abs(across)) * vNotchDepth * endFactor;
        }

        tmp
          .copy(f.p)
          .addScaledVector(f.b, across * w * 0.5)
          .addScaledVector(f.n, sign * halfT + arch)
          .addScaledVector(f.t, -notchBack);

        positions.push(tmp.x, tmp.y, tmp.z);
        uvs.push(t * uvRepeatLength, sNorm);
      }
    }

    // Because normal = b x t, advancing along +t (a->b) and +b (a->d) gives (b-a)x(d-a) = t x b = -n.
    // So CCW outward winding on +n face uses (a, d, b) and (b, d, c)!
    for (let i = 0; i < lengthSegments; i++) {
      for (let j = 0; j < widthSegments; j++) {
        const a = baseVertex + i * cols + j;
        const b = baseVertex + (i + 1) * cols + j;
        const c = baseVertex + (i + 1) * cols + (j + 1);
        const d = baseVertex + i * cols + (j + 1);
        if (sign > 0) {
          indices.push(a, d, b, b, d, c);
        } else {
          indices.push(a, b, d, b, c, d);
        }
      }
    }
    return baseVertex;
  };

  const topBase = emitSurface(1);
  const botBase = emitSurface(-1);

  // Stitch left & right selvedge edges with outward normals (-b on left, +b on right)
  for (let i = 0; i < lengthSegments; i++) {
    const tA = topBase + i * cols;
    const tB = topBase + (i + 1) * cols;
    const bA = botBase + i * cols;
    const bB = botBase + (i + 1) * cols;
    indices.push(tA, tB, bA, bA, tB, bB);

    const rtA = topBase + i * cols + widthSegments;
    const rtB = topBase + (i + 1) * cols + widthSegments;
    const rbA = botBase + i * cols + widthSegments;
    const rbB = botBase + (i + 1) * cols + widthSegments;
    indices.push(rtA, rbA, rtB, rbA, rbB, rtB);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds one lush organic sculpted bow loop loft along a 3D teardrop CatmullRomCurve3.
 */
function createBowLoopGeometry(loopRadius, loopHeight, maxWidth, spreadZ = 0.06, leanAngle = 0) {
  const c = Math.cos(leanAngle);
  const s = Math.sin(leanAngle);
  const pt = (x, y, z) => new THREE.Vector3(x * c - z * s, y, x * s + z * c);

  // Teardrop 3D ribbon loop starting pinched at knot -> arching plushly out -> tucking back beneath
  const curve = new THREE.CatmullRomCurve3(
    [
      pt(0.015, 0.025, 0.0),
      pt(loopRadius * 0.42, loopHeight * 0.92, spreadZ * 0.4),
      pt(loopRadius * 0.96, loopHeight * 0.88, spreadZ * 0.15),
      pt(loopRadius * 1.06, loopHeight * 0.42, -spreadZ * 0.15),
      pt(loopRadius * 0.72, loopHeight * 0.06, -spreadZ * 0.35),
      pt(0.02, 0.008, 0.0),
    ],
    false,
    'centripetal',
    0.5
  );

  return createRibbonLoftGeometry(curve, {
    lengthSegments: 36,
    widthSegments: 4,
    thickness: 0.0105,
    crossArch: 0.010,
    uvRepeatLength: 2.2,
    initialWidthDir: new THREE.Vector3(0, 0, 1),
    widthFn: (t) => {
      // Pinched silk gathers cleanly at knot (t near 0 or 1), plush full width across loop crown
      const swell = Math.max(0, Math.sin(t * Math.PI));
      const shaped = Math.pow(swell, 0.62);
      return 0.056 + (maxWidth - 0.056) * shaped;
    },
    twistFn: (t) => Math.sin(t * Math.PI * 2) * 0.14,
  });
}

/**
 * Builds one graceful flowing curved satin tail draping over the lid edge with V-notched tip.
 */
function createBowTailGeometry(side = 1) {
  const sx = side;
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(sx * 0.02, 0.020, 0.015),
      new THREE.Vector3(sx * 0.20, 0.036, 0.25),
      new THREE.Vector3(sx * 0.36, 0.026, 0.56),
      new THREE.Vector3(sx * 0.44, 0.006, 0.785),
      new THREE.Vector3(sx * 0.48, -0.175, 0.825),
      new THREE.Vector3(sx * 0.52, -0.34, 0.855),
    ],
    false,
    'centripetal',
    0.5
  );

  // Horizontal width axis so normal = binormal x tangent points UP (+Y) across lid and OUT (+Z) down front
  const startTan = curve.getTangentAt(0).normalize();
  const widthDir = new THREE.Vector3().crossVectors(startTan, new THREE.Vector3(0, 1, 0)).normalize();

  return createRibbonLoftGeometry(curve, {
    lengthSegments: 34,
    widthSegments: 4,
    thickness: 0.010,
    crossArch: 0.005,
    uvRepeatLength: 2.4,
    vNotchDepth: 0.075,
    initialWidthDir: widthDir,
    widthFn: (t) => {
      // Cinched emerging from knot -> widens cleanly into flowing tail
      const open = smoothstep(0.0, 0.24, t);
      return 0.068 + 0.108 * open;
    },
    twistFn: (t) => sx * (0.12 * Math.sin(t * Math.PI * 1.4)),
  });
}

/**
 * Builds the cinched center satin knot pillow wrapping tightly around the bow center.
 */
function createBowKnotGeometry() {
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0.002, -0.068),
      new THREE.Vector3(0, 0.065, -0.072),
      new THREE.Vector3(0, 0.102, 0.0),
      new THREE.Vector3(0, 0.065, 0.072),
      new THREE.Vector3(0, 0.002, 0.068),
    ],
    false,
    'centripetal',
    0.5
  );

  return createRibbonLoftGeometry(curve, {
    lengthSegments: 22,
    widthSegments: 4,
    thickness: 0.016,
    crossArch: 0.014,
    uvRepeatLength: 0.9,
    initialWidthDir: new THREE.Vector3(-1, 0, 0),
    widthFn: (t) => 0.115 + Math.sin(t * Math.PI) * 0.045,
  });
}

/**
 * Deformable curling 3D torn paper strip geometry (3 x 9 grid = 40 vertices).
 * Updated live while flying so strips curl organically as they rip off the gift!
 */
function createDeformableStripGeometry(width, length) {
  const segsX = 3;
  const segsY = 9;
  const geo = new THREE.PlaneGeometry(width, length, segsX, segsY);
  geo.userData = { width, length, segsX, segsY };
  return geo;
}

function updateCurlingStripGeometry(geo, curlRad, twistRad, cupAmp) {
  const { width, length, segsX, segsY } = geo.userData;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const cols = segsX + 1;
  const rows = segsY + 1;

  const absCurl = Math.abs(curlRad);
  const useArc = absCurl > 0.025;
  const radius = useArc ? length / curlRad : 0;

  // Compute spine center at t = 0.5 so strip pivots around its center of mass
  let midY = 0;
  let midZ = 0;
  if (useArc) {
    const midTheta = 0.5 * curlRad;
    midY = radius * Math.sin(midTheta);
    midZ = radius * (1 - Math.cos(midTheta));
  } else {
    midY = length * 0.5;
    midZ = 0;
  }

  let idx = 0;
  for (let iy = 0; iy < rows; iy++) {
    const t = iy / segsY; // 0..1 along length
    let spineY;
    let spineZ;
    let ty;
    let tz;
    let ny;
    let nz;

    if (useArc) {
      const theta = t * curlRad;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      spineY = radius * sinT - midY;
      spineZ = radius * (1 - cosT) - midZ;
      ty = cosT;
      tz = sinT;
      ny = -sinT;
      nz = cosT;
    } else {
      spineY = t * length - midY;
      spineZ = 0;
      ty = 1;
      tz = 0;
      ny = 0;
      nz = 1;
    }

    const tw = (t - 0.5) * twistRad;
    const cosTw = Math.cos(tw);
    const sinTw = Math.sin(tw);

    // Twisted lateral X-axis and surface normal
    const bx = cosTw;
    const by = ny * sinTw;
    const bz = nz * sinTw;

    const snx = -sinTw;
    const sny = ny * cosTw;
    const snz = nz * cosTw;

    for (let ix = 0; ix < cols; ix++) {
      const uNorm = ix / segsX; // 0..1
      const across = (uNorm - 0.5) * 2; // -1..1
      const localX = across * (width * 0.5);
      const cup = (across * across - 0.35) * cupAmp;

      const px = bx * localX + snx * cup;
      const py = spineY + by * localX + sny * cup;
      const pz = spineZ + bz * localX + snz * cup;

      pos.setXYZ(idx, px, py, pz);
      norm.setXYZ(idx, snx, sny, snz);
      idx++;
    }
  }

  pos.needsUpdate = true;
  norm.needsUpdate = true;
}

// ============================================================================
// Main Stage Factory
// ============================================================================

export function createGiftStage({ scene, camera, materials = {}, sfx, onOpened, onProgress } = {}) {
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
    if (t) localTextures.push(t);
    return t;
  };

  // --------------------------------------------------------------------------
  // 1. Resolve Materials & Textures (with Defensive Fallbacks)
  // --------------------------------------------------------------------------

  const sharedTextures = materials.textures || {};
  const bokehGlowTex = sharedTextures.bokehGlow || trackTex(createFallbackBokehTexture());
  const dustMoteTex = sharedTextures.dustMote || trackTex(createFallbackDustTexture());
  const softShadowTex = sharedTextures.softShadow || trackTex(createFallbackSoftShadowTexture());

  const woodTableMat =
    materials.woodTable ||
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#221610',
        roughness: 0.44,
        metalness: 0.06,
      })
    );

  const wrappingPaperMat =
    materials.wrappingPaper ||
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#EFECE4',
        roughness: 0.78,
        metalness: 0.02,
        side: THREE.DoubleSide,
      })
    );

  const boxCardboardMat =
    materials.boxCardboard ||
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#151B28',
        roughness: 0.76,
        metalness: 0.08,
      })
    );

  const boxInteriorMat =
    materials.boxInterior ||
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#090C15',
        roughness: 0.92,
        metalness: 0.02,
        side: THREE.DoubleSide,
      })
    );

  const satinRibbonMat =
    materials.satinRibbon ||
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#7298C2',
        roughness: 0.34,
        metalness: 0.14,
        sheen: 1.0,
        sheenRoughness: 0.3,
        sheenColor: new THREE.Color('#E2F2FF'),
        side: THREE.DoubleSide,
      })
    );

  // Create 6 distinct jagged torn-paper materials via contract factory (or local fallbacks)
  // Variants 0..5 map cleanly to diagonal corners, torn strips, V-notch rips, S-peels, & serrated shards
  const tornMaterials = [];
  for (let i = 0; i < 6; i++) {
    let mat = null;
    if (typeof materials.createTornPaperMaterial === 'function') {
      mat = materials.createTornPaperMaterial(i);
    }
    if (!mat) {
      const alphaTex = trackTex(createFallbackTornAlphaTexture(i));
      mat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#ECE8DF',
          roughness: 0.82,
          metalness: 0.02,
          alphaMap: alphaTex,
          alphaTest: 0.38,
          side: THREE.DoubleSide,
        })
      );
    }
    tornMaterials.push(mat);
  }

  // --------------------------------------------------------------------------
  // 2. Scene Atmosphere & Root Group Hierarchy
  // --------------------------------------------------------------------------

  if (scene) {
    scene.background = new THREE.Color(ROOM_BG_HEX);
    // Gentle atmospheric room depth that dissolves far table edge seamlessly into #06070C
    // (Bokeh garlands & dust motes explicitly opt out via fog: false so they glow rich gold!)
    scene.fog = new THREE.FogExp2(ROOM_BG_HEX, 0.088);
  }

  const group = new THREE.Group();
  group.name = 'GiftStageRoot';
  if (scene) scene.add(group);

  // Separate foreground (dims/lowers in Act 2) from warm cozy room backdrop (stays alive!)
  const foregroundGroup = new THREE.Group();
  foregroundGroup.name = 'GiftForeground';
  group.add(foregroundGroup);

  const backdropGroup = new THREE.Group();
  backdropGroup.name = 'RoomBackdrop';
  group.add(backdropGroup);

  // Isolate room lights so READY_TO_PLAY can keep the warm unlit bokeh/dust backdrop alive
  // while sharing the exact same Three.js light permutation as Act 3 (eliminates ~35 extra shaders!).
  const giftLightsGroup = new THREE.Group();
  giftLightsGroup.name = 'GiftLightsGroup';
  group.add(giftLightsGroup);

  // --------------------------------------------------------------------------
  // 3. Rich 3-Point + Room + Box-Reveal Lighting Rig
  // --------------------------------------------------------------------------

  const hemiLight = new THREE.HemisphereLight('#5E6E91', '#261810', 0.52);
  giftLightsGroup.add(hemiLight);

  // Warm Christmas lamp key light casting soft sculpted shadows (tight frustum fitted to gift volume)
  const keyLight = new THREE.DirectionalLight('#FFE2B8', 2.55);
  keyLight.position.set(-2.85, 5.2, 3.85);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1.4;
  keyLight.shadow.camera.far = 12.2;
  const shadowExtent = 2.35;
  keyLight.shadow.camera.left = -shadowExtent;
  keyLight.shadow.camera.right = shadowExtent;
  keyLight.shadow.camera.top = shadowExtent;
  keyLight.shadow.camera.bottom = -shadowExtent;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.022;
  keyLight.shadow.radius = 3.5;
  giftLightsGroup.add(keyLight);

  // Warm amber fairy-light bounce illuminating left flank & satin walnut grain
  const amberFillLight = new THREE.PointLight('#FFA648', 2.45, 11.5, 1.45);
  amberFillLight.position.set(-2.55, 2.05, -2.15);
  giftLightsGroup.add(amberFillLight);

  // Subtle warm tabletop garland reflection accent
  const tableWarmGlow = new THREE.PointLight('#FFBD66', 1.25, 8.5, 1.6);
  tableWarmGlow.position.set(1.35, 1.15, -2.45);
  giftLightsGroup.add(tableWarmGlow);

  // Soft cool night-window rim light sculpting midnight box edges & bow sheen
  const coolRimLight = new THREE.DirectionalLight('#8BC8FF', 1.25);
  coolRimLight.position.set(3.2, 3.3, -3.5);
  giftLightsGroup.add(coolRimLight);

  // Delicate front-right specular catchlight for satin twill weave & bevels
  const catchLight = new THREE.PointLight('#FFF0DB', 0.85, 8.5, 1.6);
  catchLight.position.set(1.85, 1.95, 3.45);
  giftLightsGroup.add(catchLight);

  // --------------------------------------------------------------------------
  // 4. Satin Dark Walnut Wooden Table & Dynamic Contact Shadow
  // --------------------------------------------------------------------------

  const tableGeo = trackGeo(new THREE.PlaneGeometry(26, 26));
  const tableMesh = new THREE.Mesh(tableGeo, woodTableMat);
  tableMesh.rotation.x = -Math.PI / 2;
  tableMesh.position.set(0, 0, -5.8);
  tableMesh.receiveShadow = true;
  foregroundGroup.add(tableMesh);

  const contactShadowGeo = trackGeo(new THREE.PlaneGeometry(2.45, 2.45));
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: softShadowTex,
      color: '#020306',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    })
  );
  const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.004, 0);
  foregroundGroup.add(contactShadow);

  // --------------------------------------------------------------------------
  // 5. Warm Optical Christmas Bokeh Garlands (ZERO Blue Blobs, ZERO Fog Wash!)
  // --------------------------------------------------------------------------

  const bokehGroup = new THREE.Group();
  backdropGroup.add(bokehGroup);

  const bokehPalette = [
    new THREE.Color('#FFD275'), // Warm golden
    new THREE.Color('#FF9F38'), // Rich cozy amber
    new THREE.Color('#FFF0CC'), // Warm candle white
    new THREE.Color('#FFBA4C'), // Honey gold
    new THREE.Color('#FFE29E'), // Champagne holiday glow
  ];

  const bokehBulbs = [];

  // Deterministic pseudo-random so framing is artistically balanced on every load
  let rngState = 19991225;
  const rand = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  function addBokehGarlandArc({ count, yLow, sag, zDepth, spreadX, sizeMin, sizeMax, opacityScale }) {
    for (let i = 0; i < count; i++) {
      const u = count > 1 ? i / (count - 1) : 0.5;
      const centered = (u - 0.5) * 2; // -1..1
      const arch = centered * centered;
      const baseX = (u - 0.5) * spreadX;
      const baseY = yLow + arch * sag;

      const x = baseX + (rand() - 0.5) * 0.26;
      const y = baseY + (rand() - 0.5) * 0.24;
      const z = zDepth + (rand() - 0.5) * 0.65;

      const color = bokehPalette[Math.floor(rand() * bokehPalette.length)];
      const baseScale = lerp(sizeMin, sizeMax, rand());
      const baseOpacity = lerp(0.46, 0.88, rand()) * opacityScale;

      // fog: false keeps distant optical bokeh rich warm gold/amber instead of greying out!
      const mat = trackMat(
        new THREE.SpriteMaterial({
          map: bokehGlowTex,
          color,
          transparent: true,
          opacity: baseOpacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x, y, z);
      sprite.scale.set(baseScale, baseScale, 1);
      bokehGroup.add(sprite);

      bokehBulbs.push({
        sprite,
        mat,
        baseScale,
        baseOpacity,
        phase: rand() * Math.PI * 2,
        speed: lerp(0.85, 2.05, rand()),
        harmonic: lerp(1.6, 2.4, rand()),
      });
    }
  }

  // Three layered catenary warm garlands framing upper & mid background room
  addBokehGarlandArc({
    count: 15,
    yLow: 2.35,
    sag: 1.25,
    zDepth: -4.2,
    spreadX: 7.4,
    sizeMin: 0.34,
    sizeMax: 0.68,
    opacityScale: 0.95,
  });
  addBokehGarlandArc({
    count: 13,
    yLow: 1.48,
    sag: 0.95,
    zDepth: -5.4,
    spreadX: 8.6,
    sizeMin: 0.52,
    sizeMax: 1.02,
    opacityScale: 0.78,
  });
  addBokehGarlandArc({
    count: 11,
    yLow: 3.35,
    sag: 0.85,
    zDepth: -6.3,
    spreadX: 8.2,
    sizeMin: 0.48,
    sizeMax: 0.94,
    opacityScale: 0.72,
  });

  // --------------------------------------------------------------------------
  // 6. Fine, Crisp Luminous Dust Motes (Single GPU Points Draw Call)
  // --------------------------------------------------------------------------

  const DUST_COUNT = 72;
  const dustPositions = new Float32Array(DUST_COUNT * 3);
  const dustColors = new Float32Array(DUST_COUNT * 3);
  const dustSeeds = new Float32Array(DUST_COUNT * 3); // x: phase, y: speed, z: fine size
  const dustPalette = [
    new THREE.Color('#FFF4DD'),
    new THREE.Color('#FFE0A6'),
    new THREE.Color('#FFD07A'),
    new THREE.Color('#FFF8EC'),
  ];

  for (let i = 0; i < DUST_COUNT; i++) {
    // 14 motes centered gently near the gift reveal zone, rest drifting through cozy room air
    const nearGift = i < 14;
    const spreadX = nearGift ? 1.45 : 5.4;
    const spreadZ = nearGift ? 1.45 : 5.8;
    const zOff = nearGift ? 0.0 : -1.2;

    dustPositions[i * 3 + 0] = (rand() - 0.5) * spreadX;
    dustPositions[i * 3 + 1] = rand() * 3.9 + 0.12;
    dustPositions[i * 3 + 2] = (rand() - 0.5) * spreadZ + zOff;

    const col = dustPalette[Math.floor(rand() * dustPalette.length)];
    dustColors[i * 3 + 0] = col.r;
    dustColors[i * 3 + 1] = col.g;
    dustColors[i * 3 + 2] = col.b;

    dustSeeds[i * 3 + 0] = rand() * Math.PI * 2;
    dustSeeds[i * 3 + 1] = lerp(0.065, 0.145, rand());
    // Crisp, delicate golden dust mote sparkle size (never big blobs!)
    dustSeeds[i * 3 + 2] = lerp(15.0, 29.0, rand());
  }

  const dustGeo = trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeo.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeeds, 3));

  const dustUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 2 },
    uMap: { value: dustMoteTex },
    uOpacity: { value: 0.78 },
    uRevealBoost: { value: 0.0 },
  };

  const dustMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: dustUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uRevealBoost;

        void main() {
          vColor = color;
          float phase = aSeed.x;
          float speed = aSeed.y;
          float baseSize = aSeed.z;

          vec3 p = position;
          float minY = 0.10;
          float spanY = 4.15;
          float climb = speed * (1.0 + uRevealBoost * 0.45);
          p.y = minY + mod(p.y - minY + uTime * climb, spanY);
          p.x += sin(uTime * 0.48 + phase + p.y * 0.85) * 0.14;
          p.z += cos(uTime * 0.39 + phase * 1.3 + p.y * 0.6) * 0.12;

          // Smooth bottom/top vertical fade + crisp organic starlight twinkle
          float yNorm = (p.y - minY) / spanY;
          float edgeFade = smoothstep(0.0, 0.12, yNorm) * (1.0 - smoothstep(0.84, 1.0, yNorm));
          float twinkle = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * (1.8 + speed * 8.0) + phase * 3.0));
          vAlpha = edgeFade * twinkle;

          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          float dist = max(-mvPosition.z, 1.2);
          float ptSize = (baseSize * uPixelRatio) / dist;
          gl_PointSize = clamp(ptSize, 1.5, 9.5 * uPixelRatio);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float alpha = tex.a * vAlpha * uOpacity;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(vColor * tex.rgb, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
    })
  );

  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  backdropGroup.add(dustPoints);

  // --------------------------------------------------------------------------
  // 7. High-Craft 3D Gift Box Assembly
  // --------------------------------------------------------------------------

  const giftRoot = new THREE.Group();
  giftRoot.name = 'GiftRoot';
  giftRoot.rotation.y = BASE_YAW;
  foregroundGroup.add(giftRoot);

  // Pivot anchored squarely at table surface (y = 0) for true squash & stretch
  const giftScaleGroup = new THREE.Group();
  giftScaleGroup.name = 'GiftSquashStretchPivot';
  giftRoot.add(giftScaleGroup);

  // Interior anchor queried by Act 2 for cassette emergence
  const interiorAnchor = new THREE.Object3D();
  interiorAnchor.position.set(0, BOX_H * 0.68, 0);
  giftScaleGroup.add(interiorAnchor);

  // Generous invisible raycast hitbox for effortless thumb swipe/tap detection
  const hitboxGeo = trackGeo(new THREE.BoxGeometry(BOX_W * 1.48, BOX_H * 1.85, BOX_D * 1.48));
  const hitboxMat = trackMat(
    new THREE.MeshBasicMaterial({
      visible: false,
    })
  );
  const giftHitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
  giftHitbox.position.set(0, BOX_H * 0.72, 0);
  giftScaleGroup.add(giftHitbox);

  // --- A. Beveled Hollow Rigid Gift Box Body (boxCardboard + boxInterior) ---
  const boxBodyGroup = new THREE.Group();
  giftScaleGroup.add(boxBodyGroup);

  const boxOuterWallsGeo = trackGeo(
    createHollowBeveledFrameGeometry(BOX_W, BOX_D, BOX_H, BOX_WALL, BOX_CORNER_R, 0.016)
  );
  const boxOuterWalls = new THREE.Mesh(boxOuterWallsGeo, boxCardboardMat);
  boxOuterWalls.castShadow = true;
  boxOuterWalls.receiveShadow = true;
  boxBodyGroup.add(boxOuterWalls);

  const boxBottomGeo = trackGeo(createBeveledSlabGeometry(BOX_W - 0.008, BOX_D - 0.008, 0.068, BOX_CORNER_R, 0.012));
  const boxBottom = new THREE.Mesh(boxBottomGeo, boxCardboardMat);
  boxBottom.castShadow = true;
  boxBottom.receiveShadow = true;
  boxBodyGroup.add(boxBottom);

  // Velvety dark interior liner (4 inset walls + cushioned interior floor)
  const innerSpan = BOX_W - BOX_WALL * 2 - 0.008;
  const innerH = BOX_H - 0.075;
  const interiorFloorGeo = trackGeo(new THREE.PlaneGeometry(innerSpan, innerSpan));
  const interiorFloor = new THREE.Mesh(interiorFloorGeo, boxInteriorMat);
  interiorFloor.rotation.x = -Math.PI / 2;
  interiorFloor.position.y = 0.072;
  interiorFloor.receiveShadow = true;
  boxBodyGroup.add(interiorFloor);

  const innerWallGeo = trackGeo(new THREE.PlaneGeometry(innerSpan, innerH));
  const halfInner = innerSpan * 0.5;
  const innerWallConfigs = [
    { pos: [0, 0.072 + innerH * 0.5, -halfInner], rotY: 0 },
    { pos: [0, 0.072 + innerH * 0.5, halfInner], rotY: Math.PI },
    { pos: [-halfInner, 0.072 + innerH * 0.5, 0], rotY: Math.PI / 2 },
    { pos: [halfInner, 0.072 + innerH * 0.5, 0], rotY: -Math.PI / 2 },
  ];
  for (const cfg of innerWallConfigs) {
    const wall = new THREE.Mesh(innerWallGeo, boxInteriorMat);
    wall.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    wall.rotation.y = cfg.rotY;
    boxBodyGroup.add(wall);
  }

  // --- Internal Dual-Tone Box Reveal Lights & Volumetric Interior Glow ---
  // Attached to `giftLightsGroup` (outside `foregroundGroup`) so hiding `foregroundGroup` in Act 2
  // NEVER alters Three.js active PointLight count or triggers mid-scene shader recompilation!
  const revealWarmLight = new THREE.PointLight('#FFCA74', 0, 7.8, 1.45);
  revealWarmLight.position.set(0, 0.58, 0.02);
  giftLightsGroup.add(revealWarmLight);

  const revealMagicLight = new THREE.PointLight('#6BCBFF', 0, 8.8, 1.35);
  revealMagicLight.position.set(0, 0.78, 0.08);
  giftLightsGroup.add(revealMagicLight);

  const warmGlowSpriteMat = trackMat(
    new THREE.SpriteMaterial({
      map: bokehGlowTex,
      color: '#FFD07A',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  const warmGlowSprite = new THREE.Sprite(warmGlowSpriteMat);
  warmGlowSprite.position.set(0, BOX_H * 0.72, 0.04);
  warmGlowSprite.scale.set(1.35, 1.05, 1);
  giftScaleGroup.add(warmGlowSprite);

  const magicGlowSpriteMat = trackMat(
    new THREE.SpriteMaterial({
      map: bokehGlowTex,
      color: '#7CD4FF',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  const magicGlowSprite = new THREE.Sprite(magicGlowSpriteMat);
  magicGlowSprite.position.set(0, BOX_H * 0.94, 0.06);
  magicGlowSprite.scale.set(1.75, 1.48, 1);
  giftScaleGroup.add(magicGlowSprite);

  // Subtle anticipation glow breathing along the lid seam at Stage 3
  const seamPreviewMat = trackMat(
    new THREE.SpriteMaterial({
      map: bokehGlowTex,
      color: '#FFE0A4',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  const seamPreviewSprite = new THREE.Sprite(seamPreviewMat);
  seamPreviewSprite.position.set(0, LID_SEAT_Y + 0.02, BOX_D * 0.5 + 0.06);
  seamPreviewSprite.scale.set(1.55, 0.42, 1);
  giftScaleGroup.add(seamPreviewSprite);

  // --- B. Beveled Hollow Rigid Gift Box Lid ---
  const lidGroup = new THREE.Group();
  lidGroup.position.set(0, LID_SEAT_Y, 0);
  giftScaleGroup.add(lidGroup);

  const lidCapH = 0.064;
  const lidSkirtH = LID_H - lidCapH + 0.012;
  const lidSkirtWall = 0.046;

  const lidTopCapGeo = trackGeo(createBeveledSlabGeometry(LID_W, LID_D, lidCapH, LID_CORNER_R, 0.017));
  const lidTopCap = new THREE.Mesh(lidTopCapGeo, boxCardboardMat);
  lidTopCap.position.y = LID_H - lidCapH;
  lidTopCap.castShadow = true;
  lidTopCap.receiveShadow = true;
  lidGroup.add(lidTopCap);

  const lidSkirtGeo = trackGeo(
    createHollowBeveledFrameGeometry(LID_W, LID_D, lidSkirtH, lidSkirtWall, LID_CORNER_R, 0.012)
  );
  const lidSkirt = new THREE.Mesh(lidSkirtGeo, boxCardboardMat);
  lidSkirt.castShadow = true;
  lidSkirt.receiveShadow = true;
  lidGroup.add(lidSkirt);

  // Dark velvety underside inside lid (visible dramatically when lid lifts & tilts back!)
  const lidUndersideGeo = trackGeo(new THREE.PlaneGeometry(LID_W - lidSkirtWall * 2 - 0.01, LID_D - lidSkirtWall * 2 - 0.01));
  const lidUnderside = new THREE.Mesh(lidUndersideGeo, boxInteriorMat);
  lidUnderside.rotation.x = Math.PI / 2;
  lidUnderside.position.y = LID_H - lidCapH - 0.002;
  lidGroup.add(lidUnderside);

  // --- C. Hand-Wrapped Pearl-Ivory Paper Zones + Jagged Torn Collars ---
  // Seams on front/top align cleanly beneath the crossed satin ribbons at Stage 0!
  const paperOff = BOX_W * 0.5 + 0.011;
  const wrapH = BOX_H - 0.01;
  const flatHalfW = BOX_W * 0.5 - BOX_CORNER_R + 0.010;
  const lidPaperOff = LID_W * 0.5 + 0.010;
  const lidWrapH = LID_H + 0.008;
  const lidWrapTopY = LID_H + 0.008;
  const lidFlatHalfW = LID_W * 0.5 - LID_CORNER_R + 0.010;
  const lidOuterHalf = LID_W * 0.5 + 0.0105;
  const lidWrapCornerR = LID_CORNER_R + 0.0105;

  const wrapZones = {
    right: new THREE.Group(),
    left: new THREE.Group(),
    topRear: new THREE.Group(),
    backFinal: new THREE.Group(),
  };
  giftScaleGroup.add(wrapZones.right);
  giftScaleGroup.add(wrapZones.left);
  giftScaleGroup.add(wrapZones.topRear);
  giftScaleGroup.add(wrapZones.backFinal);

  // Lid wrap sub-groups parented inside lidGroup so they move with lid if needed
  const lidWrapZones = {
    right: new THREE.Group(),
    left: new THREE.Group(),
    topRear: new THREE.Group(),
  };
  lidGroup.add(lidWrapZones.right);
  lidGroup.add(lidWrapZones.left);
  lidGroup.add(lidWrapZones.topRear);

  const addPaperPanel = (parent, w, h, pos, rotY = 0, rotX = 0, pillow = 0.0045) => {
    const geo = trackGeo(createPaperSheetGeometry(w, h, 5, 5, pillow));
    const mesh = new THREE.Mesh(geo, wrappingPaperMat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rotX, rotY, 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Smooth rounded corner wrap continuity (zero sharp protruding fins or vertical slits!)
  const cornerWrapGeo = trackGeo(
    new THREE.CylinderGeometry(BOX_CORNER_R + 0.0115, BOX_CORNER_R + 0.0115, wrapH, 10, 1, true, 0, Math.PI / 2)
  );
  const addCornerWrap = (parent, xSign, zSign, startAngle) => {
    const mesh = new THREE.Mesh(cornerWrapGeo, wrappingPaperMat);
    mesh.position.set(
      xSign * (BOX_W * 0.5 - BOX_CORNER_R),
      wrapH * 0.5 + 0.005,
      zSign * (BOX_D * 0.5 - BOX_CORNER_R)
    );
    mesh.rotation.y = startAngle;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const lidCornerWrapGeo = trackGeo(
    new THREE.CylinderGeometry(lidWrapCornerR, lidWrapCornerR, lidWrapH, 10, 1, true, 0, Math.PI / 2)
  );
  const addLidCornerWrap = (parent, xSign, zSign, startAngle) => {
    const mesh = new THREE.Mesh(lidCornerWrapGeo, wrappingPaperMat);
    mesh.position.set(
      xSign * (LID_W * 0.5 - LID_CORNER_R),
      lidWrapH * 0.5,
      zSign * (LID_D * 0.5 - LID_CORNER_R)
    );
    mesh.rotation.y = startAngle;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const addLidTopCap = (parent, xMin, xMax, zMin, zMax, radii) => {
    const geo = trackGeo(createLidTopWrapGeometry(xMin, xMax, zMin, zMax, radii));
    const mesh = new THREE.Mesh(geo, wrappingPaperMat);
    mesh.position.y = lidWrapTopY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Hand-folded triangular envelope gusset geometry for left & right gift faces
  const triGussetGeo = trackGeo(createTriangularFoldFlapGeometry((BOX_D - BOX_CORNER_R * 2) * 0.96, wrapH * 0.86, 0.0095));

  // ZONE RIGHT: Front-Right half + Front-Right corner + Right side front & gusset + Lid Front-Right skirt & rounded top
  addPaperPanel(wrapZones.right, flatHalfW, wrapH, [flatHalfW * 0.5, wrapH * 0.5 + 0.005, paperOff], 0);
  addCornerWrap(wrapZones.right, 1, 1, 0);
  addPaperPanel(wrapZones.right, flatHalfW, wrapH, [paperOff, wrapH * 0.5 + 0.005, flatHalfW * 0.5], Math.PI / 2);
  // Hand-folded envelope diagonal crease flap on right face
  const rightGusset = new THREE.Mesh(triGussetGeo, wrappingPaperMat);
  rightGusset.position.set(paperOff + 0.0045, wrapH * 0.45, 0);
  rightGusset.rotation.y = Math.PI / 2;
  rightGusset.receiveShadow = true;
  wrapZones.right.add(rightGusset);

  // Lid right front & right side skirt wrap + full-coverage rounded-corner lid top cap
  addPaperPanel(lidWrapZones.right, lidFlatHalfW, lidWrapH, [lidFlatHalfW * 0.5, lidWrapH * 0.5, lidPaperOff], 0, 0, 0.0015);
  addLidCornerWrap(lidWrapZones.right, 1, 1, 0);
  addPaperPanel(lidWrapZones.right, lidFlatHalfW, lidWrapH, [lidPaperOff, lidWrapH * 0.5, lidFlatHalfW * 0.5], Math.PI / 2, 0, 0.0015);
  addLidTopCap(lidWrapZones.right, 0, lidOuterHalf, 0, lidOuterHalf, { rFR: lidWrapCornerR });

  // ZONE LEFT: Front-Left half + Front-Left corner + Left side front & gusset + Lid Front-Left skirt & rounded top
  addPaperPanel(wrapZones.left, flatHalfW, wrapH, [-flatHalfW * 0.5, wrapH * 0.5 + 0.005, paperOff], 0);
  addCornerWrap(wrapZones.left, -1, 1, -Math.PI / 2);
  addPaperPanel(wrapZones.left, flatHalfW, wrapH, [-paperOff, wrapH * 0.5 + 0.005, flatHalfW * 0.5], -Math.PI / 2);
  // Hand-folded envelope diagonal crease flap on left face
  const leftGusset = new THREE.Mesh(triGussetGeo, wrappingPaperMat);
  leftGusset.position.set(-paperOff - 0.0045, wrapH * 0.45, 0);
  leftGusset.rotation.y = -Math.PI / 2;
  leftGusset.receiveShadow = true;
  wrapZones.left.add(leftGusset);

  // Lid left front & left side skirt wrap + full-coverage rounded-corner lid top cap
  addPaperPanel(lidWrapZones.left, lidFlatHalfW, lidWrapH, [-lidFlatHalfW * 0.5, lidWrapH * 0.5, lidPaperOff], 0, 0, 0.0015);
  addLidCornerWrap(lidWrapZones.left, -1, 1, -Math.PI / 2);
  addPaperPanel(lidWrapZones.left, lidFlatHalfW, lidWrapH, [-lidPaperOff, lidWrapH * 0.5, lidFlatHalfW * 0.5], -Math.PI / 2, 0, 0.0015);
  addLidTopCap(lidWrapZones.left, -lidOuterHalf, 0, 0, lidOuterHalf, { rFL: lidWrapCornerR });

  // ZONE TOP-REAR: Rear side halves + Lid top rear & rear skirts
  addPaperPanel(wrapZones.topRear, flatHalfW, wrapH, [paperOff, wrapH * 0.5 + 0.005, -flatHalfW * 0.5], Math.PI / 2);
  addPaperPanel(wrapZones.topRear, flatHalfW, wrapH, [-paperOff, wrapH * 0.5 + 0.005, -flatHalfW * 0.5], -Math.PI / 2);
  addCornerWrap(wrapZones.topRear, 1, -1, Math.PI / 2);
  addCornerWrap(wrapZones.topRear, -1, -1, Math.PI);

  addLidTopCap(lidWrapZones.topRear, -lidOuterHalf, lidOuterHalf, -lidOuterHalf, 0, {
    rBL: lidWrapCornerR,
    rBR: lidWrapCornerR,
  });
  addPaperPanel(lidWrapZones.topRear, lidFlatHalfW, lidWrapH, [lidPaperOff, lidWrapH * 0.5, -lidFlatHalfW * 0.5], Math.PI / 2, 0, 0.0015);
  addPaperPanel(lidWrapZones.topRear, lidFlatHalfW, lidWrapH, [-lidPaperOff, lidWrapH * 0.5, -lidFlatHalfW * 0.5], -Math.PI / 2, 0, 0.0015);
  addLidCornerWrap(lidWrapZones.topRear, 1, -1, Math.PI / 2);
  addLidCornerWrap(lidWrapZones.topRear, -1, -1, Math.PI);
  addPaperPanel(lidWrapZones.topRear, lidFlatHalfW * 2, lidWrapH, [0, lidWrapH * 0.5, -lidPaperOff], Math.PI, 0, 0.0015);

  // ZONE BACK-FINAL: Back body panel (clears cleanly on Stage 4)
  addPaperPanel(wrapZones.backFinal, flatHalfW * 2, wrapH, [0, wrapH * 0.5 + 0.005, -paperOff], Math.PI);

  // --- D. Jagged Torn-Paper Remnant Collars (createTornPaperMaterial 0..3) ---
  // Curled jagged flaps revealed dynamically as each stage tears open!
  const tornFlapGroups = {
    afterRight: new THREE.Group(),
    afterLeft: new THREE.Group(),
    afterTopRear: new THREE.Group(),
  };
  tornFlapGroups.afterRight.visible = false;
  tornFlapGroups.afterLeft.visible = false;
  tornFlapGroups.afterTopRear.visible = false;
  giftScaleGroup.add(tornFlapGroups.afterRight);
  giftScaleGroup.add(tornFlapGroups.afterLeft);
  giftScaleGroup.add(tornFlapGroups.afterTopRear);

  const animatedFlaps = [];
  function addTornCollarFlap(parent, variantIdx, w, h, pos, rot, curlAxis, bendSign, curlAngle) {
    const geo = trackGeo(createTornFlapGeometry(w, h, curlAngle, curlAxis, bendSign));
    const mesh = new THREE.Mesh(geo, tornMaterials[variantIdx % tornMaterials.length]);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.receiveShadow = true;
    parent.add(mesh);
    animatedFlaps.push({
      mesh,
      parent,
      baseRotX: rot[0],
      baseRotY: rot[1],
      baseRotZ: rot[2],
      popProgress: 0,
    });
    return mesh;
  }

  // Jagged flaps exposed when right zone rips off (V-notch, S-peel, diagonal tear)
  addTornCollarFlap(
    tornFlapGroups.afterRight,
    3,
    0.36,
    0.86,
    [0.14, 0.50, paperOff + 0.012],
    [0, 0.06, -0.05],
    'x',
    1,
    0.85
  );
  addTornCollarFlap(
    tornFlapGroups.afterRight,
    4,
    0.54,
    0.34,
    [0.36, 0.19, paperOff + 0.010],
    [0.08, 0, 0.07],
    'y',
    1,
    0.76
  );
  addTornCollarFlap(
    tornFlapGroups.afterRight,
    0,
    0.38,
    0.74,
    [paperOff + 0.012, 0.48, -0.04],
    [0, Math.PI / 2 - 0.05, 0.06],
    'x',
    -1,
    0.78
  );

  // Jagged flaps exposed when left zone rips off (sweeping tongue, S-peel, diagonal tear)
  addTornCollarFlap(
    tornFlapGroups.afterLeft,
    1,
    0.36,
    0.84,
    [-0.14, 0.52, paperOff + 0.012],
    [0, -0.06, 0.06],
    'x',
    -1,
    0.88
  );
  addTornCollarFlap(
    tornFlapGroups.afterLeft,
    4,
    0.50,
    0.32,
    [-0.36, 0.18, paperOff + 0.010],
    [0.08, 0, -0.06],
    'y',
    1,
    0.72
  );
  addTornCollarFlap(
    tornFlapGroups.afterLeft,
    3,
    0.38,
    0.70,
    [-paperOff - 0.012, 0.46, -0.04],
    [0, -Math.PI / 2 + 0.05, -0.06],
    'x',
    1,
    0.78
  );

  // Clinging final serrated scraps remaining on Stage 3 (ripped off cleanly at Stage 4)
  addTornCollarFlap(
    tornFlapGroups.afterTopRear,
    5,
    0.40,
    0.36,
    [paperOff + 0.012, 0.22, -0.34],
    [0.04, Math.PI / 2, 0.14],
    'y',
    1,
    0.92
  );
  addTornCollarFlap(
    tornFlapGroups.afterTopRear,
    5,
    0.40,
    0.34,
    [-paperOff - 0.012, 0.24, -0.30],
    [0.04, -Math.PI / 2, -0.12],
    'y',
    1,
    0.88
  );
  addTornCollarFlap(
    tornFlapGroups.afterTopRear,
    2,
    0.48,
    0.30,
    [0.12, 0.16, paperOff + 0.012],
    [0.12, 0.04, -0.08],
    'y',
    1,
    0.82
  );

  // --- E. Satin Blue-Silver Ribbon System & Sculpted 3D Organic Bow ---
  const ribbonW = 0.178;
  const sideRibOff = BOX_W * 0.5 + 0.025;
  const sideRibbons = [];

  function createSideRibbon(dirX, dirZ, yaw) {
    const pivot = new THREE.Group();
    // Use YXZ order so local pitch (rotation.x) always cascades radially outward after yaw!
    pivot.rotation.order = 'YXZ';
    pivot.position.set(dirX * sideRibOff, 0.015, dirZ * sideRibOff);
    pivot.rotation.y = yaw;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.0, 0.0),
      new THREE.Vector3(0, BOX_H * 0.34, 0.004),
      new THREE.Vector3(0, BOX_H * 0.70, 0.004),
      new THREE.Vector3(0, LID_SEAT_Y + 0.035, 0.002),
    ]);

    const geo = trackGeo(
      createRibbonLoftGeometry(curve, {
        lengthSegments: 16,
        widthSegments: 3,
        width: ribbonW,
        thickness: 0.010,
        crossArch: 0.0035,
        initialWidthDir: new THREE.Vector3(1, 0, 0),
        uvRepeatLength: 1.8,
      })
    );
    const mesh = new THREE.Mesh(geo, satinRibbonMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pivot.add(mesh);
    giftScaleGroup.add(pivot);

    sideRibbons.push({
      pivot,
      dirX,
      dirZ,
      baseX: pivot.position.x,
      baseY: pivot.position.y,
      baseZ: pivot.position.z,
      baseYaw: yaw,
    });
  }

  createSideRibbon(0, 1, 0);
  createSideRibbon(0, -1, Math.PI);
  createSideRibbon(1, 0, Math.PI / 2);
  createSideRibbon(-1, 0, -Math.PI / 2);

  // Lid Cross Satin Ribbons (draped cleanly over lid bevel & down skirts)
  const lidRibbonsGroup = new THREE.Group();
  lidGroup.add(lidRibbonsGroup);

  function createLidRibbonBand(alongZ) {
    const halfSpan = LID_W * 0.5 + 0.024;
    const topY = LID_H + 0.021 + (alongZ ? 0.004 : 0.0);
    const pts = [
      new THREE.Vector3(0, 0.006, -halfSpan),
      new THREE.Vector3(0, LID_H - 0.01, -halfSpan),
      new THREE.Vector3(0, topY, -halfSpan + 0.045),
      new THREE.Vector3(0, topY + 0.006, 0),
      new THREE.Vector3(0, topY, halfSpan - 0.045),
      new THREE.Vector3(0, LID_H - 0.01, halfSpan),
      new THREE.Vector3(0, 0.006, halfSpan),
    ];
    if (!alongZ) {
      for (const p of pts) {
        const z = p.z;
        p.z = p.x;
        p.x = z;
      }
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.35);
    const geo = trackGeo(
      createRibbonLoftGeometry(curve, {
        lengthSegments: 32,
        widthSegments: 3,
        width: ribbonW,
        thickness: 0.010,
        crossArch: 0.003,
        initialWidthDir: alongZ ? new THREE.Vector3(-1, 0, 0) : new THREE.Vector3(0, 0, 1),
        uvRepeatLength: 3.1,
      })
    );
    const mesh = new THREE.Mesh(geo, satinRibbonMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    lidRibbonsGroup.add(mesh);
  }
  createLidRibbonBand(true);
  createLidRibbonBand(false);

  // Sculpted 3D Organic Satin Bow (parented to lidGroup, detaches smoothly on Stage 4)
  const bowAnchorGroup = new THREE.Group();
  bowAnchorGroup.position.set(0, LID_H + 0.026, 0);
  lidGroup.add(bowAnchorGroup);

  // Inner spring-driven group for lively secondary inertia during hops
  const bowSpringGroup = new THREE.Group();
  bowAnchorGroup.add(bowSpringGroup);

  // 4 lush primary organic loops with slight artisan asymmetry
  const primaryLoopConfigs = [
    { angle: 0.68, radius: 0.385, height: 0.275, width: 0.215, spreadZ: 0.065, tiltX: 0.05 },
    { angle: 2.38, radius: 0.372, height: 0.262, width: 0.210, spreadZ: -0.058, tiltX: -0.04 },
    { angle: 3.84, radius: 0.388, height: 0.272, width: 0.212, spreadZ: 0.060, tiltX: 0.04 },
    { angle: 5.52, radius: 0.368, height: 0.258, width: 0.208, spreadZ: -0.062, tiltX: -0.05 },
  ];

  for (const cfg of primaryLoopConfigs) {
    const loopGeo = trackGeo(createBowLoopGeometry(cfg.radius, cfg.height, cfg.width, cfg.spreadZ, 0));
    const loopMesh = new THREE.Mesh(loopGeo, satinRibbonMat);
    loopMesh.rotation.y = cfg.angle;
    loopMesh.rotation.x = cfg.tiltX;
    loopMesh.castShadow = true;
    loopMesh.receiveShadow = true;
    bowSpringGroup.add(loopMesh);
  }

  // 2 perkier inner accent loops for boutique multi-layered depth
  const accentLoopConfigs = [
    { angle: 1.54, radius: 0.255, height: 0.295, width: 0.168, spreadZ: 0.045, tiltZ: 0.08 },
    { angle: 4.68, radius: 0.250, height: 0.288, width: 0.164, spreadZ: -0.045, tiltZ: -0.08 },
  ];
  for (const cfg of accentLoopConfigs) {
    const loopGeo = trackGeo(createBowLoopGeometry(cfg.radius, cfg.height, cfg.width, cfg.spreadZ, 0));
    const loopMesh = new THREE.Mesh(loopGeo, satinRibbonMat);
    loopMesh.rotation.y = cfg.angle;
    loopMesh.rotation.z = cfg.tiltZ;
    loopMesh.castShadow = true;
    loopMesh.receiveShadow = true;
    bowSpringGroup.add(loopMesh);
  }

  // Cinched center satin knot
  const knotGeo = trackGeo(createBowKnotGeometry());
  const knotMesh = new THREE.Mesh(knotGeo, satinRibbonMat);
  knotMesh.castShadow = true;
  knotMesh.receiveShadow = true;
  bowSpringGroup.add(knotMesh);

  // Two independently spring-animated flowing V-notched tails draping over lid front
  const bowTailLeftPivot = new THREE.Group();
  bowSpringGroup.add(bowTailLeftPivot);
  const tailLeftGeo = trackGeo(createBowTailGeometry(-1));
  const tailLeftMesh = new THREE.Mesh(tailLeftGeo, satinRibbonMat);
  tailLeftMesh.castShadow = true;
  tailLeftMesh.receiveShadow = true;
  bowTailLeftPivot.add(tailLeftMesh);

  const bowTailRightPivot = new THREE.Group();
  bowSpringGroup.add(bowTailRightPivot);
  const tailRightGeo = trackGeo(createBowTailGeometry(1));
  const tailRightMesh = new THREE.Mesh(tailRightGeo, satinRibbonMat);
  tailRightMesh.castShadow = true;
  tailRightMesh.receiveShadow = true;
  bowTailRightPivot.add(tailRightMesh);

  // --------------------------------------------------------------------------
  // 8. Reusable Pool of Live-Curling 3D Torn Paper Strips
  // --------------------------------------------------------------------------

  const tornStripsGroup = new THREE.Group();
  tornStripsGroup.name = 'CurlingTornStrips';
  foregroundGroup.add(tornStripsGroup);

  const stripPool = [];
  // Prefer torn-strip & serrated-shard variants (2, 5, 4, 3) so every flying curl has fully jagged edges!
  const stripVariantCycle = [2, 5, 2, 4, 5, 3];
  for (let i = 0; i < STRIP_POOL_SIZE; i++) {
    const w = lerp(0.24, 0.44, (i * 0.37) % 1);
    const l = lerp(0.46, 0.86, (i * 0.61) % 1);
    const geo = trackGeo(createDeformableStripGeometry(w, l));
    const mat = tornMaterials[stripVariantCycle[i % stripVariantCycle.length]];
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    tornStripsGroup.add(mesh);

    stripPool.push({
      mesh,
      geo,
      active: false,
      settled: false,
      age: 0,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Euler(),
      rotVel: new THREE.Vector3(),
      curl: 0.15,
      targetCurl: 2.8,
      twist: 0.1,
      targetTwist: 0.4,
      cup: 0.02,
      flutterPhase: rand() * Math.PI * 2,
      flutterFreq: lerp(4.0, 7.2, rand()),
      restY: 0.016 + (i % 5) * 0.004,
      bounced: false,
    });
  }
  let nextStripCursor = 0;

  // Reusable scratch vectors for zero-GC strip spawning during swipes
  const _stripYAxis = new THREE.Vector3(0, 1, 0);
  const _stripDir3D = new THREE.Vector3();
  const _stripLocalSpawn = new THREE.Vector3();
  const _stripSpread = new THREE.Vector3();

  function spawnTornStrips(count, swipeDirX, swipeDirY, speedScale, originZone) {
    // Convert screen-space swipe vector into world-space impulse (taking gift yaw into account)
    _stripDir3D.set(swipeDirX, swipeDirY * 0.68 + 0.32, 0.42).normalize();

    for (let i = 0; i < count; i++) {
      const strip = stripPool[nextStripCursor];
      nextStripCursor = (nextStripCursor + 1) % STRIP_POOL_SIZE;

      strip.active = true;
      strip.settled = false;
      strip.bounced = false;
      strip.age = 0;
      strip.mesh.visible = true;

      // Spawn directly around the torn zone on the gift surface
      let ox = (Math.random() - 0.5) * 0.55;
      let oy = 0.32 + Math.random() * 0.72;
      let oz = BOX_D * 0.5 + 0.04;

      if (originZone === 'right') {
        ox = 0.16 + Math.random() * 0.56;
        oz = (Math.random() > 0.35 ? 1 : 0.25) * (BOX_D * 0.5 + 0.05);
      } else if (originZone === 'left') {
        ox = -0.16 - Math.random() * 0.56;
        oz = (Math.random() > 0.35 ? 1 : 0.25) * (BOX_D * 0.5 + 0.05);
      } else if (originZone === 'topRear') {
        ox = (Math.random() - 0.5) * 1.15;
        oy = 0.85 + Math.random() * 0.38;
        oz = (Math.random() - 0.35) * 0.85;
      } else {
        ox = (Math.random() - 0.5) * 1.1;
        oy = 0.45 + Math.random() * 0.75;
        oz = (Math.random() - 0.5) * 0.9;
      }

      // Transform local box point by gift yaw into foregroundGroup space
      _stripLocalSpawn.set(ox, oy, oz).applyAxisAngle(_stripYAxis, giftRoot.rotation.y);
      _stripLocalSpawn.x += giftRoot.position.x;
      _stripLocalSpawn.y += giftRoot.position.y;
      strip.pos.copy(_stripLocalSpawn);

      _stripSpread.set(
        (Math.random() - 0.5) * 1.35,
        (Math.random() - 0.2) * 1.15,
        0.35 + Math.random() * 0.95
      );
      const launchSpeed = (1.65 + Math.random() * 1.35) * clamp(speedScale, 0.85, 1.8);
      strip.vel.copy(_stripDir3D).multiplyScalar(launchSpeed).add(_stripSpread);
      strip.vel.y = Math.max(strip.vel.y, 0.95 + Math.random() * 1.15);

      strip.rot.set(
        (Math.random() - 0.5) * 1.2,
        giftRoot.rotation.y + (Math.random() - 0.5) * 1.4,
        Math.atan2(swipeDirY, swipeDirX) + (Math.random() - 0.5) * 0.9
      );
      strip.rotVel.set(
        (Math.random() - 0.5) * 6.5,
        (Math.random() - 0.5) * 6.0,
        (swipeDirX >= 0 ? -1 : 1) * (2.5 + Math.random() * 4.5)
      );

      // Start nearly flat as it detaches, then curl tightly in mid-air!
      strip.curl = 0.14;
      strip.targetCurl = (Math.random() > 0.35 ? 1 : -1) * (2.3 + Math.random() * 2.1);
      strip.twist = 0.05;
      strip.targetTwist = (Math.random() - 0.5) * 1.15;
      strip.cup = 0.015 + Math.random() * 0.025;
      strip.flutterPhase = Math.random() * Math.PI * 2;
      strip.flutterFreq = 4.2 + Math.random() * 3.0;

      updateCurlingStripGeometry(strip.geo, strip.curl, strip.twist, strip.cup);
      strip.mesh.position.copy(strip.pos);
      strip.mesh.rotation.copy(strip.rot);
    }
  }

  // --------------------------------------------------------------------------
  // 9. Animation, State & Camera Framing
  // --------------------------------------------------------------------------

  let stage = 0; // 0..4
  let tornZonesOrder = [];
  let isOpening = false;
  let openElapsed = 0;
  let openedNotified = false;

  let dimTarget = 0;
  let dimCurrent = 0;

  // Idle hop state
  let hopClock = 0.25;
  let hopSideDir = 1;
  let lastHopCycleIndex = -1;

  // Tear recoil state
  let recoilTimer = 10;
  let recoilDirX = 1;
  let recoilDirY = 0.4;
  let dragTiltX = 0;
  let dragTiltTargetX = 0;

  // Secondary spring physics for sculpted bow & flowing tails
  const bowSpring = {
    y: 0,
    vy: 0,
    tiltZ: 0,
    vtiltZ: 0,
    tiltX: 0,
    vtiltX: 0,
    tailL: 0,
    vtailL: 0,
    tailR: 0,
    vtailR: 0,
    prevGiftTopY: LID_SEAT_Y + LID_H,
    prevGiftX: 0,
  };

  // Camera framing targets (recomputed dynamically in resize)
  let viewportW = typeof window !== 'undefined' ? window.innerWidth || 390 : 390;
  let viewportH = typeof window !== 'undefined' ? window.innerHeight || 844 : 844;
  const act1CamPos = new THREE.Vector3(0, 2.08, 7.0);
  const act1CamLook = new THREE.Vector3(0, 0.92, 0);
  const openCamPos = new THREE.Vector3(0, 2.18, 5.95);
  const openCamLook = new THREE.Vector3(0, 0.86, 0);
  const currentCamPos = act1CamPos.clone();
  const currentCamLook = act1CamLook.clone();

  function computeCameraFraming(width, height) {
    const aspect = width / Math.max(height, 1);
    const isPortrait = aspect < 0.85;
    const fov = isPortrait ? 45 : 42;

    if (camera && camera.isPerspectiveCamera) {
      camera.fov = fov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }

    const halfFovRad = THREE.MathUtils.degToRad(fov * 0.5);
    const tanHalf = Math.tan(halfFovRad);

    // Ensure generous horizontal breathing room on narrow iPhone portraits & balanced height on desktop
    const minVisibleH = isPortrait ? 4.45 : 3.95;
    const minVisibleW = isPortrait ? 2.86 : 3.2;
    const distByH = minVisibleH / (2 * tanHalf);
    const distByW = minVisibleW / (2 * tanHalf * Math.max(aspect, 0.36));
    const dist = clamp(Math.max(distByH, distByW), 4.4, 8.2);

    // On tall portrait iPhone, place gift comfortably in center-lower-mid third so
    // warm bokeh garland arches above and dark satin table supports the bottom prompt.
    const camY = isPortrait ? lerp(1.88, 2.14, clamp((0.85 - aspect) / 0.42, 0, 1)) : 1.85;
    const lookY = isPortrait ? lerp(0.84, 0.96, clamp((0.85 - aspect) / 0.42, 0, 1)) : 0.82;

    act1CamPos.set(0, camY, dist);
    act1CamLook.set(0, lookY, 0);

    // Stage 4 reveal zooms gently closer & peeks slightly downward into the glowing open box
    openCamPos.set(0, camY + 0.14, dist * 0.855);
    openCamLook.set(0, lookY - 0.08, 0);
  }

  function snapCameraToAct1() {
    currentCamPos.copy(act1CamPos);
    currentCamLook.copy(act1CamLook);
    if (camera) {
      camera.position.copy(currentCamPos);
      camera.lookAt(currentCamLook);
    }
  }

  // --------------------------------------------------------------------------
  // 10. Swipe-to-Tear & Tap Interaction
  // --------------------------------------------------------------------------

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const projectedCenter = new THREE.Vector3();

  const pointerState = {
    active: false,
    startedOnGift: false,
    crossedGift: false,
    toreDuringGesture: false,
    downX: 0,
    downY: 0,
    anchorX: 0,
    anchorY: 0,
    lastX: 0,
    lastY: 0,
    downTime: 0,
  };
  let lastTearTime = 0;

  function isPointOverGift(clientX, clientY, w, h) {
    if (!camera) return true;
    const vw = w || viewportW || 390;
    const vh = h || viewportH || 844;

    pointerNdc.set((clientX / vw) * 2 - 1, -(clientY / vh) * 2 + 1);
    raycaster.setFromCamera(pointerNdc, camera);

    giftScaleGroup.updateWorldMatrix(true, false);
    const hits = raycaster.intersectObject(giftHitbox, false);
    if (hits.length > 0) return true;

    // Generous projected bounding sphere fallback for effortless iPhone thumb swipes
    projectedCenter.set(0, BOX_H * 0.65, 0);
    giftScaleGroup.localToWorld(projectedCenter);
    projectedCenter.project(camera);
    const screenX = (projectedCenter.x * 0.5 + 0.5) * vw;
    const screenY = (-projectedCenter.y * 0.5 + 0.5) * vh;
    const hitRadius = Math.max(Math.min(vw, vh) * 0.34, 138);
    const dx = clientX - screenX;
    const dy = clientY - screenY;
    return dx * dx + dy * dy <= hitRadius * hitRadius;
  }

  function triggerTearStage(swipeDirX, swipeDirY, speedScale = 1.0) {
    if (stage >= 4 || dimTarget > 0.1) return false;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastTearTime < TEAR_COOLDOWN_MS) return false;
    lastTearTime = now;

    sfx?.unlock?.();
    stage += 1;

    // Tactile recoil hop & bow jolt reacting to swipe direction
    recoilTimer = 0;
    recoilDirX = clamp(swipeDirX, -1, 1);
    recoilDirY = clamp(swipeDirY, -1, 1);
    bowSpring.vy += 2.6;
    bowSpring.vtiltZ += -recoilDirX * 5.2;
    bowSpring.vtiltX += recoilDirY * 3.2;
    bowSpring.vtailL += 5.5;
    bowSpring.vtailR += 5.5;

    if (stage === 1) {
      // Tear whichever front/side half matches the user's swipe direction first!
      const zone = swipeDirX >= 0 ? 'right' : 'left';
      tornZonesOrder.push(zone);
      wrapZones[zone].visible = false;
      lidWrapZones[zone].visible = false;

      const flapKey = zone === 'right' ? 'afterRight' : 'afterLeft';
      tornFlapGroups[flapKey].visible = true;
      for (const f of animatedFlaps) {
        if (f.parent === tornFlapGroups[flapKey]) f.popProgress = 0.01;
      }

      spawnTornStrips(5, swipeDirX, swipeDirY, speedScale, zone);
      sfx?.playRip?.(0);
      onProgress?.(1, 4);
    } else if (stage === 2) {
      // Tear the opposite front/side half
      const zone = tornZonesOrder[0] === 'right' ? 'left' : 'right';
      tornZonesOrder.push(zone);
      wrapZones[zone].visible = false;
      lidWrapZones[zone].visible = false;

      const flapKey = zone === 'right' ? 'afterRight' : 'afterLeft';
      tornFlapGroups[flapKey].visible = true;
      for (const f of animatedFlaps) {
        if (f.parent === tornFlapGroups[flapKey]) f.popProgress = 0.01;
      }

      spawnTornStrips(6, swipeDirX, swipeDirY, speedScale * 1.08, zone);
      sfx?.playRip?.(1);
      onProgress?.(2, 4);
    } else if (stage === 3) {
      // Tear away top lid wrap, rear side folds, and most front ragged flaps
      wrapZones.topRear.visible = false;
      lidWrapZones.topRear.visible = false;
      tornFlapGroups.afterRight.visible = false;
      tornFlapGroups.afterLeft.visible = false;
      tornFlapGroups.afterTopRear.visible = true;
      for (const f of animatedFlaps) {
        if (f.parent === tornFlapGroups.afterTopRear) f.popProgress = 0.01;
      }

      spawnTornStrips(7, swipeDirX, swipeDirY, speedScale * 1.15, 'topRear');
      sfx?.playRip?.(2);
      onProgress?.(3, 4);
    } else if (stage === 4) {
      // Final tear & dramatic box open reveal!
      wrapZones.backFinal.visible = false;
      tornFlapGroups.afterTopRear.visible = false;
      spawnTornStrips(6, swipeDirX, Math.max(swipeDirY, 0.35), speedScale * 1.2, 'final');

      isOpening = true;
      openElapsed = 0;
      openedNotified = false;
      dragTiltTargetX = 0;

      sfx?.playBoxOpen?.();
      onProgress?.(4, 4);
    }

    return true;
  }

  function handlePointerDown(clientX, clientY, width, height) {
    if (stage >= 4 || dimTarget > 0.1) return false;
    const vw = width || viewportW;
    const vh = height || viewportH;

    sfx?.unlock?.();

    const over = isPointOverGift(clientX, clientY, vw, vh);
    pointerState.active = true;
    pointerState.startedOnGift = over;
    pointerState.crossedGift = over;
    pointerState.toreDuringGesture = false;
    pointerState.downX = clientX;
    pointerState.downY = clientY;
    pointerState.anchorX = clientX;
    pointerState.anchorY = clientY;
    pointerState.lastX = clientX;
    pointerState.lastY = clientY;
    pointerState.downTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return over;
  }

  function handlePointerMove(clientX, clientY, width, height) {
    if (!pointerState.active || pointerState.toreDuringGesture || stage >= 4 || dimTarget > 0.1) return;
    const vw = width || viewportW;
    const vh = height || viewportH;

    if (!pointerState.crossedGift && isPointOverGift(clientX, clientY, vw, vh)) {
      pointerState.crossedGift = true;
      pointerState.anchorX = clientX;
      pointerState.anchorY = clientY;
    }

    const dx = clientX - pointerState.anchorX;
    const dy = clientY - pointerState.anchorY;
    const dist = Math.hypot(dx, dy);

    // Subtle tactile lean toward finger drag before threshold triggers
    if (pointerState.crossedGift) {
      dragTiltTargetX = clamp(dx / 120, -0.14, 0.14);
    }

    const swipeThreshold = Math.max(36, Math.min(vw, vh) * 0.102);
    if (pointerState.crossedGift && dist >= swipeThreshold) {
      const nx = dx / dist;
      const ny = -dy / dist; // Screen +Y is down; world +Y is up
      const speedScale = clamp(dist / 52, 0.9, 1.85);
      if (triggerTearStage(nx, ny, speedScale)) {
        // Strictly cap to 1 tear stage per swipe gesture so 4 swipes cleanly step 1 -> 2 -> 3 -> 4
        pointerState.toreDuringGesture = true;
        dragTiltTargetX = 0;
      }
    }

    pointerState.lastX = clientX;
    pointerState.lastY = clientY;
  }

  function handlePointerUp(clientX, clientY) {
    // Synchronously unlock Web Audio on gesture release (touchend/pointerup),
    // which iOS Safari requires when the user's very first interaction is a swipe.
    sfx?.unlock?.();

    if (!pointerState.active) return;
    const endX = typeof clientX === 'number' ? clientX : pointerState.lastX;
    const endY = typeof clientY === 'number' ? clientY : pointerState.lastY;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const totalDist = Math.hypot(endX - pointerState.downX, endY - pointerState.downY);
    const heldMs = now - pointerState.downTime;

    if (!pointerState.toreDuringGesture && (pointerState.startedOnGift || pointerState.crossedGift) && stage < 4 && dimTarget <= 0.1) {
      const dx = endX - pointerState.downX;
      const dy = endY - pointerState.downY;
      const swipeThreshold = Math.max(36, Math.min(viewportW, viewportH) * 0.102);

      if (totalDist >= swipeThreshold && heldMs <= 700) {
        // Fast flick that reached pointerup without triggering pointermove threshold
        triggerTearStage(dx / totalDist, -dy / totalDist, clamp(totalDist / 52, 0.95, 1.85));
      } else if (pointerState.startedOnGift && totalDist < swipeThreshold && heldMs <= 750) {
        // Direct tap on the gift with natural alternating rip angles
        const tapDirs = [
          [0.86, 0.36],
          [-0.86, 0.38],
          [0.34, 0.88],
          [0.18, 0.94],
        ];
        const [tx, ty] = tapDirs[Math.min(stage, 3)];
        triggerTearStage(tx, ty, 1.12);
      }
    }

    pointerState.active = false;
    pointerState.startedOnGift = false;
    pointerState.crossedGift = false;
    dragTiltTargetX = 0;
  }

  // --------------------------------------------------------------------------
  // 11. Frame Update Loop (60fps Lean Physics & Choreography)
  // --------------------------------------------------------------------------

  function update(rawDt, elapsed = 0) {
    const dt = Math.min(Math.max(rawDt || 0.016, 0.001), 0.05);

    // 1. Smooth Act 2 Foreground Dimming Transition
    dimCurrent = damp(dimCurrent, dimTarget, 5.2, dt);
    if (Math.abs(dimCurrent - dimTarget) < 0.0008) dimCurrent = dimTarget;

    const fgVisible = dimCurrent < 0.97;
    foregroundGroup.visible = fgVisible;
    foregroundGroup.position.y = -dimCurrent * 1.68;
    foregroundGroup.scale.setScalar(1 - dimCurrent * 0.14);

    // Keep cozy warm Christmas bokeh garland softly alive behind Act 2 (~70% brightness)
    const bokehDimFactor = 1 - dimCurrent * 0.30;
    for (let i = 0; i < bokehBulbs.length; i++) {
      const b = bokehBulbs[i];
      const wave =
        Math.sin(elapsed * b.speed + b.phase) * 0.65 +
        Math.sin(elapsed * b.speed * b.harmonic + b.phase * 1.7) * 0.35;
      b.mat.opacity = clamp(b.baseOpacity * (0.76 + 0.24 * wave) * bokehDimFactor, 0.08, 1.0);
      const s = b.baseScale * (0.94 + 0.075 * wave);
      b.sprite.scale.set(s, s, 1);
    }

    // Update fine warm dust motes shader
    dustUniforms.uTime.value = elapsed;
    dustUniforms.uOpacity.value = 0.78 * (1 - dimCurrent * 0.24);
    dustUniforms.uRevealBoost.value = isOpening ? smoothstep(0.1, 0.85, openElapsed / OPEN_DURATION) * (1 - dimCurrent) : 0;

    // Gentle room lighting adjustment for Act 2 dark cassette contrast
    const roomLightScale = 1 - dimCurrent * 0.22;
    keyLight.intensity = 2.55 * roomLightScale;
    amberFillLight.intensity = (2.45 + Math.sin(elapsed * 2.1) * 0.14) * roomLightScale;
    tableWarmGlow.intensity = (1.25 + Math.sin(elapsed * 1.7 + 1.1) * 0.10) * roomLightScale;
    coolRimLight.intensity = 1.25 * (1 - dimCurrent * 0.15);

    if (!fgVisible) {
      revealWarmLight.intensity = 0;
      revealMagicLight.intensity = 0;
      return;
    }

    // 2. Charming Idle Hop Animation with Volume-Preserving Squash & Stretch
    let hopY = 0;
    let hopX = 0;
    let hopRollZ = 0;
    let hopYawOffset = 0;
    let sy = 1.0;

    if (!isOpening) {
      const cycleLen = stage >= 3 ? 1.85 : stage >= 1 ? 2.1 : 2.38;
      const excitement = stage === 0 ? 1.0 : stage === 1 ? 1.06 : stage === 2 ? 1.12 : 1.18;
      hopClock += dt;

      const cycleIdx = Math.floor(hopClock / cycleLen);
      if (cycleIdx !== lastHopCycleIndex) {
        lastHopCycleIndex = cycleIdx;
        hopSideDir = cycleIdx % 2 === 0 ? 1 : -1;
      }
      const p = (hopClock % cycleLen) / cycleLen; // 0..1

      if (p < 0.19) {
        // Gentle idle warmth breath
        const b = Math.sin((p / 0.19) * Math.PI);
        sy = 1 + b * 0.012;
      } else if (p < 0.30) {
        // Anticipation crouch (volume-preserving squash!)
        const u = (p - 0.19) / 0.11;
        const crouch = Math.sin(u * Math.PI * 0.5);
        sy = lerp(1.0, 0.865, crouch);
        hopRollZ = -hopSideDir * 0.045 * crouch;
      } else if (p < 0.54) {
        // Playful side-to-side airborne hop!
        const u = (p - 0.30) / 0.24;
        const arc = Math.max(0, Math.sin(u * Math.PI));
        hopY = Math.pow(arc, 0.88) * 0.255 * excitement;
        hopX = Math.sin(u * Math.PI) * 0.115 * hopSideDir * excitement;
        hopRollZ = Math.sin(u * Math.PI) * 0.115 * hopSideDir * excitement;
        hopYawOffset = Math.sin(u * Math.PI) * 0.075 * hopSideDir;

        // Upward elongation at liftoff -> soft float at apex -> subtle stretch into landing
        if (u < 0.35) {
          sy = lerp(0.87, 1.145, easeOutCubic(u / 0.35));
        } else if (u < 0.72) {
          sy = lerp(1.145, 1.015, (u - 0.35) / 0.37);
        } else {
          sy = lerp(1.015, 1.075, (u - 0.72) / 0.28);
        }
      } else if (p < 0.72) {
        // Soft cushioned landing squash & damped spring rebound
        const u = (p - 0.54) / 0.18;
        const dampedBounce = -Math.sin(u * Math.PI * 1.55) * Math.exp(-u * 3.4);
        sy = 1.0 + dampedBounce * 0.13;
        hopRollZ = Math.sin(u * Math.PI * 1.4) * Math.exp(-u * 3.6) * -0.055 * hopSideDir;
      } else {
        // Playful gentle settle
        const u = (p - 0.72) / 0.28;
        sy = 1.0 + Math.sin(u * Math.PI) * 0.014;
      }

      // Stage 3 subtle excited anticipation tremble before opening
      if (stage === 3) {
        const shiver = Math.sin(elapsed * 26.0) * 0.012;
        hopRollZ += shiver;
        seamPreviewMat.opacity = (0.28 + 0.18 * Math.sin(elapsed * 5.2)) * (1 - dimCurrent);
      } else {
        seamPreviewMat.opacity = 0;
      }
    } else {
      seamPreviewMat.opacity = 0;
    }

    // 3. Tactile Tear Recoil Impulse
    recoilTimer += dt;
    let recoilY = 0;
    let recoilRollZ = 0;
    let recoilYaw = 0;
    let recoilSy = 1.0;

    if (recoilTimer < 0.52) {
      const t = recoilTimer / 0.52;
      const env = Math.exp(-t * 4.8);
      recoilY = Math.sin(t * Math.PI) * 0.14 * (1 - t);
      recoilRollZ = -recoilDirX * Math.sin(t * Math.PI * 2.1) * 0.14 * env;
      recoilYaw = recoilDirX * Math.sin(t * Math.PI * 1.8) * 0.16 * env;
      recoilSy = 1.0 + Math.sin(t * Math.PI * 2.4) * 0.095 * env;
    }

    dragTiltX = damp(dragTiltX, dragTiltTargetX, 14, dt);

    // Combine volume-preserving squash & stretch: sx = sz = 1 / sqrt(sy)
    const totalSy = clamp(isOpening ? damp(giftScaleGroup.scale.y, 1.0, 12, dt) : sy * recoilSy, 0.80, 1.22);
    const totalSxz = 1 / Math.sqrt(totalSy);

    const totalHopY = isOpening ? damp(giftRoot.position.y, 0, 10, dt) : hopY + recoilY;
    const totalHopX = isOpening ? damp(giftRoot.position.x, 0, 10, dt) : hopX;

    giftRoot.position.set(totalHopX, totalHopY, 0);
    giftRoot.rotation.set(
      0,
      BASE_YAW + (isOpening ? damp(giftRoot.rotation.y - BASE_YAW, 0, 8, dt) : hopYawOffset + recoilYaw),
      isOpening ? damp(giftRoot.rotation.z, 0, 10, dt) : hopRollZ + recoilRollZ - dragTiltX
    );
    giftScaleGroup.scale.set(totalSxz, totalSy, totalSxz);

    // Dynamic contact shadow expands & softens as gift lifts off the walnut table!
    const shadowScale = (1 + totalHopY * 0.54) * (0.94 + totalSxz * 0.08);
    contactShadow.position.set(totalHopX, 0.004, 0);
    contactShadow.rotation.z = -giftRoot.rotation.y;
    contactShadow.scale.set(shadowScale, shadowScale, 1);
    contactShadowMat.opacity = clamp(0.80 - totalHopY * 0.62, 0.22, 0.82) * (1 - dimCurrent);

    // 4. Secondary Spring Inertia on Sculpted Bow & Flowing Tails
    const giftTopY = totalHopY + (LID_SEAT_Y + LID_H) * totalSy;
    const velTopY = (giftTopY - bowSpring.prevGiftTopY) / dt;
    const velX = (totalHopX - bowSpring.prevGiftX) / dt;
    bowSpring.prevGiftTopY = giftTopY;
    bowSpring.prevGiftX = totalHopX;

    // Damped harmonic springs (unconditionally stable with dt <= 0.05)
    const stiffness = 135;
    const damping = 12.5;
    bowSpring.vy += (-stiffness * bowSpring.y - damping * bowSpring.vy - velTopY * 1.45) * dt;
    bowSpring.y = clamp(bowSpring.y + bowSpring.vy * dt, -0.055, 0.075);

    bowSpring.vtiltZ += (-110 * bowSpring.tiltZ - 11 * bowSpring.vtiltZ - velX * 2.2) * dt;
    bowSpring.tiltZ = clamp(bowSpring.tiltZ + bowSpring.vtiltZ * dt, -0.22, 0.22);

    bowSpring.vtiltX += (-110 * bowSpring.tiltX - 11 * bowSpring.vtiltX) * dt;
    bowSpring.tiltX = clamp(bowSpring.tiltX + bowSpring.vtiltX * dt, -0.18, 0.18);

    // Tails flutter with slightly looser, silkier spring inertia
    bowSpring.vtailL += (-82 * bowSpring.tailL - 7.8 * bowSpring.vtailL - velTopY * 2.5 - velX * 1.4) * dt;
    bowSpring.tailL = clamp(bowSpring.tailL + bowSpring.vtailL * dt, -0.26, 0.34);

    bowSpring.vtailR += (-76 * bowSpring.tailR - 7.4 * bowSpring.vtailR - velTopY * 2.5 + velX * 1.4) * dt;
    bowSpring.tailR = clamp(bowSpring.tailR + bowSpring.vtailR * dt, -0.26, 0.34);

    bowSpringGroup.position.y = bowSpring.y;
    bowSpringGroup.rotation.set(bowSpring.tiltX, 0, bowSpring.tiltZ);
    const bowSquash = clamp(1 + bowSpring.y * 1.9, 0.88, 1.15);
    bowSpringGroup.scale.set(1 / Math.sqrt(bowSquash), bowSquash, 1 / Math.sqrt(bowSquash));

    bowTailLeftPivot.rotation.set(-bowSpring.tailL * 0.72, 0, bowSpring.tailL * 0.35);
    bowTailRightPivot.rotation.set(-bowSpring.tailR * 0.72, 0, -bowSpring.tailR * 0.35);

    // 5. Animate Newly Revealed Jagged Tear Flaps Popping Outward
    for (let i = 0; i < animatedFlaps.length; i++) {
      const f = animatedFlaps[i];
      if (!f.parent.visible) continue;
      if (f.popProgress > 0 && f.popProgress < 1) {
        f.popProgress = Math.min(1, f.popProgress + dt * 4.8);
        const pop = easeOutBack(f.popProgress, 1.45);
        f.mesh.scale.set(1, 0.65 + 0.35 * pop, 0.35 + 0.65 * pop);
      }
      // Subtle paper flutter while hopping
      f.mesh.rotation.z = f.baseRotZ + Math.sin(elapsed * 4.5 + i * 1.7) * 0.015;
    }

    // 6. Stage 4 Opening Choreography (~1.15s)
    if (isOpening) {
      openElapsed += dt;
      const p = clamp(openElapsed / OPEN_DURATION, 0, 1);

      // Phase A (0.00 -> 0.44): Untie & cascade side ribbons downward onto table
      const ribT = easeOutCubic(clamp(p / 0.44, 0, 1));
      for (let i = 0; i < sideRibbons.length; i++) {
        const sr = sideRibbons[i];
        // Peel smoothly outward around bottom hinge until lying gracefully flat on the walnut table
        sr.pivot.rotation.x = ribT * (Math.PI * 0.51);
        sr.pivot.position.x = sr.baseX + sr.dirX * ribT * 0.14;
        sr.pivot.position.z = sr.baseZ + sr.dirZ * ribT * 0.14;
        sr.pivot.position.y = lerp(sr.baseY, 0.012, ribT);
      }

      // Phase B (0.00 -> 0.55): Sculpted bow & lid ribbons untie & flutter playfully off
      const bowT = easeInOutCubic(clamp(p / 0.56, 0, 1));
      bowAnchorGroup.position.set(
        -bowT * 0.62,
        LID_H + 0.026 + Math.sin(bowT * Math.PI) * 0.46 + bowT * 0.35,
        -bowT * 0.52
      );
      bowAnchorGroup.rotation.set(-bowT * 0.65, bowT * 1.35, bowT * 0.55);
      const bowFadeScale = clamp(1 - smoothstep(0.62, 1.0, bowT), 0.001, 1);
      bowAnchorGroup.scale.setScalar(bowFadeScale);
      bowAnchorGroup.visible = bowFadeScale > 0.01;
      lidRibbonsGroup.visible = p < 0.28;

      // Phase C (0.12 -> 0.92): Beveled hollow lid lifts clear, tilts back, and glides away!
      const lidRaw = clamp((p - 0.12) / 0.80, 0, 1);
      const lidLift = easeOutCubic(clamp(lidRaw / 0.32, 0, 1));
      const lidGlide = easeInOutCubic(clamp((lidRaw - 0.12) / 0.88, 0, 1));
      lidGroup.position.set(
        lidGlide * 0.68,
        LID_SEAT_Y + lidLift * 0.44 + lidGlide * 1.88,
        -lidGlide * 1.92
      );
      lidGroup.rotation.set(-lidGlide * 0.88, lidGlide * 0.28, -lidGlide * 0.24);

      // Phase D (0.08 -> 1.00): Dual-tone warm-amber -> magical ice-blue interior light bloom!
      const warmBloom = smoothstep(0.08, 0.44, p);
      const magicBloom = smoothstep(0.24, 0.88, p);
      const dimLightScale = 1 - dimCurrent * 0.82;
      const breathe = 1 + Math.sin(elapsed * 3.4) * 0.07;

      revealWarmLight.position.set(0, 0.58 + foregroundGroup.position.y, 0.02);
      revealMagicLight.position.set(0, 0.78 + foregroundGroup.position.y, 0.08);
      revealWarmLight.intensity = lerp(0, 4.1, warmBloom) * lerp(1.0, 0.56, magicBloom) * dimLightScale * breathe;
      revealMagicLight.intensity = lerp(0, 6.4, magicBloom) * dimLightScale * breathe;

      warmGlowSpriteMat.opacity = warmBloom * lerp(0.88, 0.50, magicBloom) * (1 - dimCurrent);
      warmGlowSprite.scale.setScalar(lerp(0.68, 1.52, warmBloom) * breathe);

      magicGlowSpriteMat.opacity = magicBloom * 0.82 * (1 - dimCurrent);
      const magicS = lerp(0.58, 1.88, magicBloom) * breathe;
      magicGlowSprite.scale.set(magicS, magicS * 0.88, 1);

      // Phase E: Smooth camera ease slightly closer into the glowing open box (only while Act 1 owns camera)
      if (dimTarget < 0.01 && camera) {
        const camEase = easeInOutCubic(p);
        currentCamPos.lerpVectors(act1CamPos, openCamPos, camEase);
        currentCamLook.lerpVectors(act1CamLook, openCamLook, camEase);
        camera.position.copy(currentCamPos);
        camera.lookAt(currentCamLook);
      }

      // Fire onOpened EXACTLY ONCE when the ~1.15s reveal completes
      if (openElapsed >= OPEN_DURATION && !openedNotified) {
        openedNotified = true;
        onOpened?.();
      }
    } else if (dimTarget < 0.01 && camera) {
      // Gentle living micro-breathing camera drift during Act 1
      const microX = Math.sin(elapsed * 0.42) * 0.045;
      const microY = Math.cos(elapsed * 0.55) * 0.03;
      currentCamPos.set(act1CamPos.x + microX, act1CamPos.y + microY, act1CamPos.z);
      currentCamLook.copy(act1CamLook);
      camera.position.copy(currentCamPos);
      camera.lookAt(currentCamLook);
    }

    // 7. Physics & Live Curling of Falling 3D Torn Paper Strips
    const gravity = -5.4;
    for (let i = 0; i < stripPool.length; i++) {
      const s = stripPool[i];
      if (!s.active || s.settled) continue;

      s.age += dt;

      // Air drag & papery leaf flutter
      const drag = Math.exp(-1.55 * dt);
      s.vel.x *= drag;
      s.vel.z *= drag;
      s.vel.y = Math.max(s.vel.y + gravity * dt, -2.8);

      const flutter = Math.sin(s.age * s.flutterFreq + s.flutterPhase);
      s.pos.x += (s.vel.x + flutter * 0.24) * dt;
      s.pos.y += s.vel.y * dt;
      s.pos.z += (s.vel.z + Math.cos(s.age * s.flutterFreq * 0.8 + s.flutterPhase) * 0.18) * dt;

      s.rot.x += s.rotVel.x * dt;
      s.rot.y += s.rotVel.y * dt;
      s.rot.z += s.rotVel.z * dt;
      s.rotVel.multiplyScalar(Math.exp(-1.1 * dt));

      // Live spiral curl deformation during flight (tightens briskly as paper rips free!)
      const prevCurl = s.curl;
      s.curl = damp(s.curl, s.targetCurl, 6.2, dt);
      s.twist = damp(s.twist, s.targetTwist, 5.0, dt);

      // Soft wooden table collision & natural curling settle
      if (s.pos.y <= s.restY) {
        s.pos.y = s.restY;
        if (!s.bounced && Math.abs(s.vel.y) > 0.65) {
          s.bounced = true;
          s.vel.y = -s.vel.y * 0.16;
          s.vel.x *= 0.42;
          s.vel.z *= 0.42;
          s.rotVel.multiplyScalar(0.35);
          // Relax curl slightly on landing so it rests naturally on the walnut surface
          s.targetCurl *= 0.72;
        } else {
          s.vel.set(0, 0, 0);
          s.rotVel.set(0, 0, 0);
          // Settle flat-ish onto table preserving a natural papery curl
          s.rot.x = damp(s.rot.x, -Math.PI / 2, 10, dt);
          s.rot.z = damp(s.rot.z, Math.round(s.rot.z / Math.PI) * Math.PI, 8, dt);
          if (Math.abs(s.rot.x + Math.PI / 2) < 0.04 && Math.abs(s.curl - s.targetCurl) < 0.06) {
            s.rot.x = -Math.PI / 2;
            s.settled = true;
          }
        }
      }

      if (Math.abs(s.curl - prevCurl) > 0.008 || s.age < 0.65) {
        updateCurlingStripGeometry(s.geo, s.curl, s.twist, s.cup);
      }
      s.mesh.position.copy(s.pos);
      s.mesh.rotation.copy(s.rot);
    }
  }

  // --------------------------------------------------------------------------
  // 12. Public Lifecycle API
  // --------------------------------------------------------------------------

  function getBoxInteriorWorldPosition(outVec3) {
    const out = outVec3 || new THREE.Vector3();
    group.updateWorldMatrix(true, true);
    interiorAnchor.getWorldPosition(out);
    return out;
  }

  function resize(width, height) {
    if (!width || !height) return;
    viewportW = width;
    viewportH = height;
    computeCameraFraming(width, height);
    if (typeof window !== 'undefined') {
      dustUniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
    }
    if (dimTarget < 0.01 && !isOpening) {
      snapCameraToAct1();
    }
  }

  function setDimmedForAct2(amount) {
    dimTarget = clamp(Number(amount) || 0, 0, 1);
  }

  function setBackdropOnlyMode(enabled) {
    const on = Boolean(enabled);
    giftLightsGroup.visible = !on;
    if (on) {
      dimTarget = 1;
      dimCurrent = 1;
      foregroundGroup.visible = false;
      revealWarmLight.intensity = 0;
      revealMagicLight.intensity = 0;
    } else {
      foregroundGroup.visible = dimCurrent < 0.97;
    }
  }

  function reset() {
    stage = 0;
    tornZonesOrder = [];
    isOpening = false;
    openElapsed = 0;
    openedNotified = false;
    dimTarget = 0;
    dimCurrent = 0;
    lastTearTime = 0;

    hopClock = 0.25;
    hopSideDir = 1;
    lastHopCycleIndex = -1;
    recoilTimer = 10;
    dragTiltX = 0;
    dragTiltTargetX = 0;

    bowSpring.y = 0;
    bowSpring.vy = 0;
    bowSpring.tiltZ = 0;
    bowSpring.vtiltZ = 0;
    bowSpring.tiltX = 0;
    bowSpring.vtiltX = 0;
    bowSpring.tailL = 0;
    bowSpring.vtailL = 0;
    bowSpring.tailR = 0;
    bowSpring.vtailR = 0;

    pointerState.active = false;
    pointerState.startedOnGift = false;
    pointerState.crossedGift = false;
    pointerState.toreDuringGesture = false;

    foregroundGroup.visible = true;
    giftLightsGroup.visible = true;
    foregroundGroup.position.set(0, 0, 0);
    foregroundGroup.scale.setScalar(1);

    giftRoot.position.set(0, 0, 0);
    giftRoot.rotation.set(0, BASE_YAW, 0);
    giftScaleGroup.scale.set(1, 1, 1);

    // Restore all hand-wrapped paper zones
    wrapZones.right.visible = true;
    wrapZones.left.visible = true;
    wrapZones.topRear.visible = true;
    wrapZones.backFinal.visible = true;
    lidWrapZones.right.visible = true;
    lidWrapZones.left.visible = true;
    lidWrapZones.topRear.visible = true;

    // Hide torn collars
    tornFlapGroups.afterRight.visible = false;
    tornFlapGroups.afterLeft.visible = false;
    tornFlapGroups.afterTopRear.visible = false;
    for (const f of animatedFlaps) {
      f.popProgress = 0;
      f.mesh.scale.set(1, 1, 1);
    }

    // Restore ribbons, lid, and sculpted bow
    for (const sr of sideRibbons) {
      sr.pivot.position.set(sr.baseX, sr.baseY, sr.baseZ);
      sr.pivot.rotation.set(0, sr.baseYaw, 0);
    }
    lidGroup.position.set(0, LID_SEAT_Y, 0);
    lidGroup.rotation.set(0, 0, 0);
    lidRibbonsGroup.visible = true;

    bowAnchorGroup.visible = true;
    bowAnchorGroup.position.set(0, LID_H + 0.026, 0);
    bowAnchorGroup.rotation.set(0, 0, 0);
    bowAnchorGroup.scale.setScalar(1);
    bowSpringGroup.position.set(0, 0, 0);
    bowSpringGroup.rotation.set(0, 0, 0);
    bowSpringGroup.scale.set(1, 1, 1);
    bowTailLeftPivot.rotation.set(0, 0, 0);
    bowTailRightPivot.rotation.set(0, 0, 0);

    // Reset reveal lights & glows
    revealWarmLight.position.set(0, 0.58, 0.02);
    revealMagicLight.position.set(0, 0.78, 0.08);
    revealWarmLight.intensity = 0;
    revealMagicLight.intensity = 0;
    warmGlowSpriteMat.opacity = 0;
    magicGlowSpriteMat.opacity = 0;
    seamPreviewMat.opacity = 0;

    // Clear falling torn strips pool
    for (const s of stripPool) {
      s.active = false;
      s.settled = false;
      s.mesh.visible = false;
    }

    contactShadow.position.set(0, 0.004, 0);
    contactShadow.scale.set(1, 1, 1);
    contactShadowMat.opacity = 0.78;

    snapCameraToAct1();
  }

  /**
   * Temporarily exposes all torn-paper flaps, sample curling strips, and reveal glow sprites
   * inside the camera frustum so GPU pre-warm compiles 100% of Act 1 shader/texture states
   * behind the preloader curtain (0 ms stutter on first swipe!).
   */
  function prepareForWarmup() {
    dimTarget = 0;
    dimCurrent = 0;
    group.visible = true;
    giftLightsGroup.visible = true;
    foregroundGroup.visible = true;
    foregroundGroup.position.set(0, 0, 0);
    foregroundGroup.scale.setScalar(1);
    backdropGroup.visible = true;
    tornFlapGroups.afterRight.visible = true;
    tornFlapGroups.afterLeft.visible = true;
    tornFlapGroups.afterTopRear.visible = true;
    for (let i = 0; i < Math.min(6, stripPool.length); i++) {
      const s = stripPool[i];
      updateCurlingStripGeometry(s.geo, 0.4, 0.1, 0.02);
      s.mesh.position.set((i - 2.5) * 0.15, 0.55, 0.4);
      s.mesh.visible = true;
    }
    warmGlowSpriteMat.opacity = 0.08;
    magicGlowSpriteMat.opacity = 0.08;
    seamPreviewMat.opacity = 0.08;
    revealWarmLight.intensity = 0.4;
    revealMagicLight.intensity = 0.4;
  }

  function restoreAfterWarmup() {
    dimTarget = 0;
    dimCurrent = 0;
    giftLightsGroup.visible = true;
    foregroundGroup.visible = true;
    foregroundGroup.position.set(0, 0, 0);
    foregroundGroup.scale.setScalar(1);
    tornFlapGroups.afterRight.visible = false;
    tornFlapGroups.afterLeft.visible = false;
    tornFlapGroups.afterTopRear.visible = false;
    for (let i = 0; i < stripPool.length; i++) {
      stripPool[i].active = false;
      stripPool[i].settled = false;
      stripPool[i].mesh.visible = false;
    }
    warmGlowSpriteMat.opacity = 0;
    magicGlowSpriteMat.opacity = 0;
    seamPreviewMat.opacity = 0;
    revealWarmLight.intensity = 0;
    revealMagicLight.intensity = 0;
  }

  function dispose() {
    if (group.parent) {
      group.parent.remove(group);
    }
    for (const g of localGeometries) {
      g?.dispose?.();
    }
    for (const m of localMaterials) {
      m?.dispose?.();
    }
    for (const t of localTextures) {
      t?.dispose?.();
    }
    localGeometries.length = 0;
    localMaterials.length = 0;
    localTextures.length = 0;
  }

  // Initial framing on creation
  computeCameraFraming(viewportW, viewportH);
  snapCameraToAct1();

  return {
    group,
    getBoxInteriorWorldPosition,
    prepareForWarmup,
    restoreAfterWarmup,
    setBackdropOnlyMode,
    update,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    resize,
    setDimmedForAct2,
    reset,
    dispose,
  };
}
