import * as THREE from '../vendor/three.module.js';

/**
 * Act 2 — 1990s Vintage Smoked Translucent Black Compact Cassette 3D Stage
 * (TDK SA-90 / Maxell XLII-S industrial craft, direct 3D touch-to-rewind, iPhone 60fps).
 *
 * Strictly owns its Three.js scene subtree and interacts directly via raycasting
 * on a generous invisible hitbox parented to the cassette — zero external HTML buttons.
 */

// Authentic Compact Cassette Proportions (100.4mm x 63.8mm x 12.0mm -> 2.40 x 1.52 x 0.28)
const SHELL_W = 2.40;
const SHELL_H = 1.52;
const SHELL_D = 0.28;
const CORNER_R = 0.085;

// Center Viewing Window Cutout
const WIN_W = 1.44;
const WIN_H = 0.45;
const WIN_R = 0.058;
const WIN_Y = 0.04;

// Spools & Area-Conserving Magnetic Tape Pack Radii
const REEL_X = 0.52;
const REEL_Y = WIN_Y;
const HUB_OUTER_R = 0.176;
const TAPE_R_MIN = 0.185; // Almost empty reel
const TAPE_R_MAX = 0.405; // Full wound tape pack
const TAPE_R_MIN_SQ = TAPE_R_MIN * TAPE_R_MIN;
const TAPE_R_MAX_SQ = TAPE_R_MAX * TAPE_R_MAX;
const TAPE_WIDTH = 0.162;

// Lower Corner Nylon Guide Rollers
const ROLLER_X = 1.01;
const ROLLER_Y = -0.53;
const ROLLER_R = 0.052;

// Upper Recessed Label Zone (authentic ~4.9:1 90s TDK/Maxell upper strip)
const LABEL_W = 1.92;
const LABEL_H = 0.39;
const LABEL_Y = 0.51;
const LABEL_R = 0.032;

// Interaction & Animation Timings
const PRESS_DEPTH = -0.14;
const ENTRANCE_DURATION = 0.92;
const INSERT_DURATION = 0.62;
const INSERT_DOCK_DURATION = 0.52;
const SPARK_COUNT = 48;

// ---------------------------------------------------------------------------
// Pure Geometry & Texture Helpers
// ---------------------------------------------------------------------------

function createRoundedRectShape(width, height, radius) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.95, hh * 0.95);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

function createRoundedRectPath(cx, cy, width, height, radius) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.95, hh * 0.95);
  // Explicit clockwise hole winding for THREE.Shape.holes
  const hole = new THREE.Path();
  hole.moveTo(cx - hw + r, cy + hh);
  hole.lineTo(cx + hw - r, cy + hh);
  hole.quadraticCurveTo(cx + hw, cy + hh, cx + hw, cy + hh - r);
  hole.lineTo(cx + hw, cy - hh + r);
  hole.quadraticCurveTo(cx + hw, cy - hh, cx + hw - r, cy - hh);
  hole.lineTo(cx - hw + r, cy - hh);
  hole.quadraticCurveTo(cx - hw, cy - hh, cx - hw, cy - hh + r);
  hole.lineTo(cx - hw, cy + hh - r);
  hole.quadraticCurveTo(cx - hw, cy + hh, cx - hw + r, cy + hh);
  return hole;
}

/**
 * Rounded-rect flat geometry with exact normalized [0..1] UVs so textures
 * (measurement window ticks, 90s TDK/Maxell label) map cleanly without clipping.
 */
function createRoundedRectPlaneGeometry(width, height, radius) {
  const shape = createRoundedRectShape(width, height, radius);
  const geo = new THREE.ShapeGeometry(shape, 8);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const invW = 1 / width;
  const invH = 1 / height;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv.setXY(i, x * invW + 0.5, y * invH + 0.5);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Beveled lower trapezoidal head bridge contour with authentic 3 bottom head-window notches
 * so the bronze leaf spring, felt pressure pad, and magnetic tape ribbon remain truly visible.
 */
function createTrapezoidShape(bottomW, topW, height, cornerR) {
  const hbw = bottomW * 0.5;
  const htw = topW * 0.5;
  const hh = height * 0.5;
  const r = Math.min(cornerR, height * 0.28);
  const notchH = 0.068;

  const shape = new THREE.Shape();
  shape.moveTo(-hbw + r, -hh);

  // Left erase/capstan head cutout notch
  shape.lineTo(-0.56, -hh);
  shape.lineTo(-0.56, -hh + notchH);
  shape.lineTo(-0.39, -hh + notchH);
  shape.lineTo(-0.39, -hh);

  // Center playback/record head cutout notch (exposes bronze spring, felt pad & tape ribbon)
  shape.lineTo(-0.18, -hh);
  shape.lineTo(-0.18, -hh + notchH + 0.012);
  shape.lineTo(0.18, -hh + notchH + 0.012);
  shape.lineTo(0.18, -hh);

  // Right capstan head cutout notch
  shape.lineTo(0.39, -hh);
  shape.lineTo(0.39, -hh + notchH);
  shape.lineTo(0.56, -hh + notchH);
  shape.lineTo(0.56, -hh);

  shape.lineTo(hbw - r, -hh);
  shape.quadraticCurveTo(hbw, -hh, hbw - r * 0.25, -hh + r);
  shape.lineTo(htw + r * 0.35, hh - r);
  shape.quadraticCurveTo(htw, hh, htw - r, hh);
  shape.lineTo(-htw + r, hh);
  shape.quadraticCurveTo(-htw, hh, -htw - r * 0.35, hh - r);
  shape.lineTo(-hbw + r * 0.25, -hh + r);
  shape.quadraticCurveTo(-hbw, -hh, -hbw + r, -hh);
  return shape;
}

function createSoftAuraTexture() {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.52)');
  grad.addColorStop(0.54, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(0.82, 'rgba(255, 255, 255, 0.03)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFallbackSparkTexture() {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.55, 'rgba(220, 240, 255, 0.18)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function easeOutCubic(t) {
  const u = 1 - t;
  return 1 - u * u * u;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) * 0.5;
}

// ---------------------------------------------------------------------------
// Exported Factory
// ---------------------------------------------------------------------------

export function createCassetteStage({
  scene,
  camera,
  materials = {},
  sfx = null,
  onHoldStart = null,
  onHoldEnd = null,
} = {}) {
  // Track ONLY locally created GPU resources so dispose() never touches shared materials
  const ownedGeometries = [];
  const ownedMaterials = [];
  const ownedTextures = [];

  const trackGeo = (geo) => {
    ownedGeometries.push(geo);
    return geo;
  };
  const trackMat = (mat) => {
    ownedMaterials.push(mat);
    return mat;
  };
  const trackTex = (tex) => {
    if (tex) ownedTextures.push(tex);
    return tex;
  };

  // Resolve materials defensively while prioritizing the shared materials.js library
  const matShell =
    materials.cassetteShell ||
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#0B0D12',
        roughness: 0.14,
        metalness: 0.08,
        transmission: 0,
        clearcoat: 0.85,
        clearcoatRoughness: 0.11,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );

  const matShellSolid =
    materials.cassetteShellSolid ||
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#0D1017',
        roughness: 0.42,
        metalness: 0.06,
        transmission: 0,
        clearcoat: 0.25,
      })
    );

  const matWindow =
    materials.cassetteWindow ||
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#E6F2FF',
        roughness: 0.08,
        transmission: 0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      })
    );

  const matScrew =
    materials.cassetteScrew ||
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#8B95A5',
        metalness: 0.9,
        roughness: 0.25,
      })
    );

  const matReel =
    materials.cassetteReel ||
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#E6EAF2',
        roughness: 0.34,
        metalness: 0.12,
      })
    );

  const matTape =
    materials.magneticTape ||
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1B1512',
        roughness: 0.3,
        metalness: 0.26,
      })
    );

  const matLabel =
    materials.cassetteLabel ||
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#141720',
        roughness: 0.62,
        metalness: 0.18,
      })
    );

  // Locally owned shell variants derived from shared `materials.cassetteShell` (never mutates shared material!).
  // Controls flat-face envMap reflection so the smoked polycarbonate reads unmistakably as sleek
  // liquid-gloss smoked jet-black (matching Act 3's deck cassette) rather than reflecting warm room
  // IBL into olive-khaki, while keeping internal tape packs, reels, ribs, and nylon rollers crisp.
  const matFrontShell = trackMat(matShell.clone());
  matFrontShell.color.set('#04060A');
  matFrontShell.transmission = 0;
  matFrontShell.clearcoat = 0.65;
  matFrontShell.clearcoatRoughness = 0.10;
  matFrontShell.roughness = 0.16;
  matFrontShell.metalness = 0.04;
  matFrontShell.opacity = 0.78;
  matFrontShell.envMapIntensity = 0.24;
  matFrontShell.depthWrite = false;

  const matRimShell = trackMat(matShell.clone());
  matRimShell.color.set('#05070C');
  matRimShell.transmission = 0;
  matRimShell.clearcoat = 0.88;
  matRimShell.clearcoatRoughness = 0.09;
  matRimShell.roughness = 0.14;
  matRimShell.metalness = 0.06;
  matRimShell.opacity = 0.86;
  matRimShell.envMapIntensity = 0.45;
  matRimShell.depthWrite = false;

  // Deep smoked obsidian rear shell backing (low reflection so back plate doesn't double-expose room IBL)
  const matBackShell = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#030408',
      roughness: 0.62,
      metalness: 0.03,
      transmission: 0,
      clearcoat: 0.04,
      clearcoatRoughness: 0.40,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      envMap: matShell.envMap || null,
      envMapIntensity: 0.08,
    })
  );

  // Unmarked clear smoked rear window glass (prevents mirrored tick-mark ghosting from front matWindow)
  const matBackWindow = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#0A0E16',
      roughness: 0.12,
      metalness: 0.04,
      transmission: 0,
      clearcoat: 0.4,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      envMap: matShell.envMap || null,
      envMapIntensity: 0.22,
    })
  );

  // Subtle internal detail materials (always owned locally)
  const matRecessDark = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#040509',
      roughness: 0.92,
      metalness: 0.04,
    })
  );

  const matBronzeSpring = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#B8844A',
      roughness: 0.32,
      metalness: 0.86,
    })
  );

  const matFeltPad = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#4B4036',
      roughness: 0.96,
      metalness: 0.02,
    })
  );

  const matTapeRibbon = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#221915',
      roughness: 0.26,
      metalness: 0.32,
      side: THREE.DoubleSide,
    })
  );

  const sparkTexture =
    (materials.textures && materials.textures.dustMote) ||
    trackTex(createFallbackSparkTexture());
  const auraTexture = trackTex(createSoftAuraTexture());

  // -------------------------------------------------------------------------
  // Scene Graph Hierarchy
  // -------------------------------------------------------------------------
  // `stageRoot` aligns dynamically with the camera hero plane (+X right, +Y up, +Z toward camera).
  // `cassettePivot` handles entrance glide, idle float, tactile pressZ, micro-vibration, and insert slide.
  // `cassetteModel` holds the 2.40 x 1.52 x 0.28 cassette geometry scaled to `heroScale`.
  const stageRoot = new THREE.Group();
  stageRoot.name = 'CassetteStageRoot';
  stageRoot.visible = false;

  const cassettePivot = new THREE.Group();
  cassettePivot.name = 'CassettePivot';
  stageRoot.add(cassettePivot);

  const cassetteModel = new THREE.Group();
  cassetteModel.name = 'CassetteModel';
  cassettePivot.add(cassetteModel);

  // -------------------------------------------------------------------------
  // 1. Build Detailed 1990s Smoked Translucent Black Compact Cassette
  // -------------------------------------------------------------------------

  const halfD = SHELL_D * 0.5;
  const plateThickness = 0.022;
  const plateBevel = 0.008;

  // 1A. Smoked Translucent Shell Front & Rear Plates (with true center window cutout)
  const faceShape = createRoundedRectShape(SHELL_W, SHELL_H, CORNER_R);
  faceShape.holes.push(createRoundedRectPath(0, WIN_Y, WIN_W, WIN_H, WIN_R));

  const faceGeo = trackGeo(
    new THREE.ExtrudeGeometry(faceShape, {
      depth: plateThickness,
      bevelEnabled: true,
      bevelThickness: plateBevel,
      bevelSize: plateBevel,
      bevelSegments: 2,
      curveSegments: 10,
    })
  );
  faceGeo.center();

  // Back smoked plate sits behind internals (deep obsidian cavity backing, zero double-reflection wash)
  const backFaceMesh = new THREE.Mesh(faceGeo, matBackShell);
  backFaceMesh.position.z = -(halfD - plateThickness * 0.5 - plateBevel * 0.5);
  backFaceMesh.renderOrder = 2;
  cassetteModel.add(backFaceMesh);

  // Front smoked plate sits in front of internals so tape & hubs shine through sleek jet-black acrylic
  const frontFaceMesh = new THREE.Mesh(faceGeo, matFrontShell);
  frontFaceMesh.position.z = halfD - plateThickness * 0.5 - plateBevel * 0.5;
  frontFaceMesh.renderOrder = 6;
  cassetteModel.add(frontFaceMesh);

  // 1B. Outer Smoked Translucent Perimeter Frame (beveled side rim wall)
  const rimThickness = 0.062;
  const rimShape = createRoundedRectShape(SHELL_W, SHELL_H, CORNER_R);
  rimShape.holes.push(
    createRoundedRectPath(
      0,
      0,
      SHELL_W - rimThickness * 2,
      SHELL_H - rimThickness * 2,
      Math.max(0.02, CORNER_R - 0.03)
    )
  );
  const rimDepth = SHELL_D - 0.04;
  const rimGeo = trackGeo(
    new THREE.ExtrudeGeometry(rimShape, {
      depth: rimDepth,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
      curveSegments: 10,
    })
  );
  rimGeo.center();

  const rimMesh = new THREE.Mesh(rimGeo, matRimShell);
  rimMesh.renderOrder = 5;
  cassetteModel.add(rimMesh);

  // Top edge write-protect tab recesses & subtle side grip ridges
  const tabRecessGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.034, SHELL_D * 0.52));
  [-0.86, 0.86].forEach((tx) => {
    const tab = new THREE.Mesh(tabRecessGeo, matRecessDark);
    tab.position.set(tx, SHELL_H * 0.5 - 0.02, 0);
    cassetteModel.add(tab);
  });

  // Subtle vertical side grip serrations along left and right edges
  const gripGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.014, SHELL_D * 0.56));
  for (let i = 0; i < 6; i += 1) {
    const gy = -0.22 + i * 0.072;
    const leftGrip = new THREE.Mesh(gripGeo, matShellSolid);
    leftGrip.position.set(-SHELL_W * 0.5 - 0.002, gy, 0);
    cassetteModel.add(leftGrip);

    const rightGrip = new THREE.Mesh(gripGeo, matShellSolid);
    rightGrip.position.set(SHELL_W * 0.5 + 0.002, gy, 0);
    cassetteModel.add(rightGrip);
  }

  // 1C. Internal Structural Ribs, Screw Bosses & Slip-Sheet Guides (visible through smoked shell!)
  const bossGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, SHELL_D - 0.036, 16));
  bossGeo.rotateX(Math.PI * 0.5);
  const screwCorners = [
    [-1.09, 0.65],
    [1.09, 0.65],
    [-1.09, -0.65],
    [1.09, -0.65],
  ];
  for (let i = 0; i < screwCorners.length; i += 1) {
    const [bx, by] = screwCorners[i];
    const boss = new THREE.Mesh(bossGeo, matShellSolid);
    boss.position.set(bx, by, 0);
    cassetteModel.add(boss);
  }

  // Diagonal molded acoustic-damping ribs (classic 90s TDK/Maxell translucent detail)
  const diagRibGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.022, SHELL_D * 0.54));
  const ribConfigs = [
    [-1.02, 0.44, 0.58],
    [1.02, 0.44, -0.58],
    [-1.05, -0.18, -0.45],
    [1.05, -0.18, 0.45],
  ];
  for (let i = 0; i < ribConfigs.length; i += 1) {
    const [rx, ry, rz] = ribConfigs[i];
    const rib = new THREE.Mesh(diagRibGeo, matShellSolid);
    rib.position.set(rx, ry, 0);
    rib.rotation.z = rz;
    cassetteModel.add(rib);
  }

  // Center top & inner guide baffles between reels
  const centerBaffleGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.22, SHELL_D * 0.52));
  const topBaffle = new THREE.Mesh(centerBaffleGeo, matShellSolid);
  topBaffle.position.set(0, 0.56, 0);
  cassetteModel.add(topBaffle);

  // Dark subtle internal slip-sheet cavity plate behind reels (thin inner ring outside window)
  const internalDividerGeo = trackGeo(new THREE.BoxGeometry(SHELL_W - 0.26, 0.018, SHELL_D * 0.48));
  const upperRail = new THREE.Mesh(internalDividerGeo, matShellSolid);
  upperRail.position.set(0, 0.69, 0);
  cassetteModel.add(upperRail);

  // 1D. Beveled Lower Trapezoidal Head Bridge (Opaque matte-black polycarbonate)
  const bridgeH = 0.32;
  const bridgeBevel = 0.014;
  // Offset by +bridgeBevel so the lower beveled edge sits flush with the bottom of the shell (-SHELL_H/2)
  const bridgeCenterY = -SHELL_H * 0.5 + bridgeH * 0.5 + bridgeBevel;
  const bridgeDepth = SHELL_D + 0.036; // Protrudes slightly beyond main shell like real cassettes
  const bridgeShape = createTrapezoidShape(1.62, 1.38, bridgeH, 0.042);
  const bridgeGeo = trackGeo(
    new THREE.ExtrudeGeometry(bridgeShape, {
      depth: bridgeDepth - bridgeBevel * 2,
      bevelEnabled: true,
      bevelThickness: bridgeBevel,
      bevelSize: bridgeBevel,
      bevelSegments: 2,
      curveSegments: 8,
    })
  );
  bridgeGeo.center();

  const bridgeMesh = new THREE.Mesh(bridgeGeo, matShellSolid);
  bridgeMesh.position.set(0, bridgeCenterY, 0);
  cassetteModel.add(bridgeMesh);

  // Crisp subtle upper bevel highlight strip along the top edge of the trapezoid
  const bridgeLipGeo = trackGeo(new THREE.BoxGeometry(1.30, 0.015, bridgeDepth + 0.006));
  const bridgeLip = new THREE.Mesh(bridgeLipGeo, matShellSolid);
  bridgeLip.position.set(0, bridgeCenterY + bridgeH * 0.5 - 0.012, 0);
  cassetteModel.add(bridgeLip);

  // Capstan drive holes & alignment pin holes on front + rear of trapezoidal bridge
  const capstanHoleGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.042, bridgeDepth + 0.014, 18));
  capstanHoleGeo.rotateX(Math.PI * 0.5);
  const capstanRimGeo = trackGeo(new THREE.TorusGeometry(0.045, 0.007, 8, 20));

  const pinHoleGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.028, bridgeDepth + 0.014, 14));
  pinHoleGeo.rotateX(Math.PI * 0.5);

  [-0.47, 0.47].forEach((hx) => {
    const hole = new THREE.Mesh(capstanHoleGeo, matRecessDark);
    hole.position.set(hx, -0.575, 0);
    cassetteModel.add(hole);

    const rimFront = new THREE.Mesh(capstanRimGeo, matShellSolid);
    rimFront.position.set(hx, -0.575, bridgeDepth * 0.5 + 0.002);
    cassetteModel.add(rimFront);
  });

  [-0.23, 0.23].forEach((px) => {
    const hole = new THREE.Mesh(pinHoleGeo, matRecessDark);
    hole.position.set(px, -0.605, 0);
    cassetteModel.add(hole);
  });

  // Recessed rear backing behind the 3 open bottom head-window notches so the cavity reads with depth
  const headBayBackGeo = trackGeo(new THREE.BoxGeometry(1.20, 0.072, 0.03));
  const headBayBack = new THREE.Mesh(headBayBackGeo, matRecessDark);
  headBayBack.position.set(0, -SHELL_H * 0.5 + 0.056, -(bridgeDepth * 0.5 - 0.02));
  cassetteModel.add(headBayBack);

  // Copper/bronze pressure spring backing + warm felt pressure pad clearly visible inside center head notch
  const springGeo = trackGeo(new THREE.BoxGeometry(0.30, 0.014, 0.135));
  const springMesh = new THREE.Mesh(springGeo, matBronzeSpring);
  springMesh.position.set(0, -SHELL_H * 0.5 + 0.064, 0.01);
  cassetteModel.add(springMesh);

  const feltGeo = trackGeo(new THREE.BoxGeometry(0.15, 0.026, 0.125));
  const feltMesh = new THREE.Mesh(feltGeo, matFeltPad);
  feltMesh.position.set(0, -SHELL_H * 0.5 + 0.048, 0.015);
  cassetteModel.add(feltMesh);

  // 1E. Internal White Nylon Lower-Corner Guide Rollers (spin with tape!)
  const rollerHubGeo = trackGeo(new THREE.CylinderGeometry(ROLLER_R, ROLLER_R, TAPE_WIDTH + 0.018, 20));
  rollerHubGeo.rotateX(Math.PI * 0.5);
  const rollerFlangeGeo = trackGeo(new THREE.CylinderGeometry(ROLLER_R + 0.015, ROLLER_R + 0.015, 0.014, 20));
  rollerFlangeGeo.rotateX(Math.PI * 0.5);
  const rollerPinGeo = trackGeo(new THREE.CylinderGeometry(0.017, 0.017, SHELL_D - 0.04, 12));
  rollerPinGeo.rotateX(Math.PI * 0.5);
  const rollerMarkGeo = trackGeo(new THREE.BoxGeometry(0.012, ROLLER_R * 1.4, 0.018));

  const buildGuideRoller = (xPos) => {
    const rollerGroup = new THREE.Group();
    rollerGroup.position.set(xPos, ROLLER_Y, 0);
    cassetteModel.add(rollerGroup);

    const drum = new THREE.Mesh(rollerHubGeo, matReel);
    rollerGroup.add(drum);

    const frontFlange = new THREE.Mesh(rollerFlangeGeo, matReel);
    frontFlange.position.z = (TAPE_WIDTH + 0.016) * 0.5;
    rollerGroup.add(frontFlange);

    const backFlange = new THREE.Mesh(rollerFlangeGeo, matReel);
    backFlange.position.z = -(TAPE_WIDTH + 0.016) * 0.5;
    rollerGroup.add(backFlange);

    // Subtle dark notch on front flange so roller spin is subtly legible through smoked shell
    const notch = new THREE.Mesh(rollerMarkGeo, matShellSolid);
    notch.position.z = (TAPE_WIDTH + 0.022) * 0.5;
    rollerGroup.add(notch);

    const pin = new THREE.Mesh(rollerPinGeo, matScrew);
    rollerGroup.add(pin);

    return rollerGroup;
  };

  const leftGuideRoller = buildGuideRoller(-ROLLER_X);
  const rightGuideRoller = buildGuideRoller(ROLLER_X);

  // 1F. Internal Dark Magnetic Tape Path Ribbon (lower head run + dynamic spool tangents)
  const bottomTapeSpanGeo = trackGeo(new THREE.BoxGeometry(1.60, 0.011, TAPE_WIDTH));
  const bottomTapeSpan = new THREE.Mesh(bottomTapeSpanGeo, matTapeRibbon);
  bottomTapeSpan.position.set(0, -SHELL_H * 0.5 + 0.028, 0.018);
  cassetteModel.add(bottomTapeSpan);

  // Corner transition guides from bottom run (-0.80 -> -1.01) up around the corner rollers
  const cornerRunGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.012, TAPE_WIDTH));
  const leftCornerRun = new THREE.Mesh(cornerRunGeo, matTapeRibbon);
  leftCornerRun.position.set(-0.905, -0.648, 0);
  leftCornerRun.rotation.z = -0.58;
  cassetteModel.add(leftCornerRun);

  const rightCornerRun = new THREE.Mesh(cornerRunGeo, matTapeRibbon);
  rightCornerRun.position.set(0.905, -0.648, 0);
  rightCornerRun.rotation.z = 0.58;
  cassetteModel.add(rightCornerRun);

  // Dynamic tangent tape spans (unit length along X, updated every frame with zero allocations)
  const tangentRibbonGeo = trackGeo(new THREE.BoxGeometry(1, 0.012, TAPE_WIDTH));
  const leftTangentRibbon = new THREE.Mesh(tangentRibbonGeo, matTapeRibbon);
  const rightTangentRibbon = new THREE.Mesh(tangentRibbonGeo, matTapeRibbon);
  cassetteModel.add(leftTangentRibbon);
  cassetteModel.add(rightTangentRibbon);

  // 1G. Left & Right Dynamic Magnetic Tape Packs + Crisp 6-Tooth White/Silver Spools
  const tapePackGeo = trackGeo(new THREE.CylinderGeometry(1, 1, TAPE_WIDTH, 48, 1, false));
  tapePackGeo.rotateX(Math.PI * 0.5);

  const hubCollarGeo = trackGeo(
    new THREE.RingGeometry(0.118, HUB_OUTER_R, 36)
  );
  const hubBarrelGeo = trackGeo(
    new THREE.CylinderGeometry(HUB_OUTER_R, HUB_OUTER_R, TAPE_WIDTH + 0.028, 36, 1, true)
  );
  hubBarrelGeo.rotateX(Math.PI * 0.5);
  const hubInnerBarrelGeo = trackGeo(
    new THREE.CylinderGeometry(0.118, 0.118, TAPE_WIDTH + 0.032, 32, 1, true)
  );
  hubInnerBarrelGeo.rotateX(Math.PI * 0.5);
  const hubTorusGeo = trackGeo(new THREE.TorusGeometry(0.146, 0.022, 10, 32));
  const hubCoreShadowGeo = trackGeo(new THREE.CylinderGeometry(0.114, 0.114, 0.04, 24));
  hubCoreShadowGeo.rotateX(Math.PI * 0.5);

  // Crisp trapezoidal spline tooth pointing radially inward
  const toothShape = new THREE.Shape();
  toothShape.moveTo(-0.017, 0);
  toothShape.lineTo(0.017, 0);
  toothShape.lineTo(0.011, 0.046);
  toothShape.lineTo(-0.011, 0.046);
  toothShape.closePath();
  const toothGeo = trackGeo(
    new THREE.ExtrudeGeometry(toothShape, {
      depth: TAPE_WIDTH + 0.024,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.002,
      bevelSegments: 1,
    })
  );
  toothGeo.center();

  // Subtle dark radial index slots on hub face to accentuate reverse rotation
  const indexSlotGeo = trackGeo(new THREE.BoxGeometry(0.014, 0.034, 0.012));
  // Authentic tape-clamp C-clip wedge on outer hub perimeter
  const clampClipGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.024, TAPE_WIDTH + 0.032));

  const buildReelAssembly = (xPos) => {
    const reelGroup = new THREE.Group();
    reelGroup.position.set(xPos, REEL_Y, 0);
    cassetteModel.add(reelGroup);

    // Wound magnetic tape pack (scaled smoothly along X & Y via scale(r, r, 1) since rotated X!)
    // Note: tapePackGeo already has rotateX(PI/2) baked into its vertices, so its radial axes are X and Y!
    const tapePack = new THREE.Mesh(tapePackGeo, matTape);
    reelGroup.add(tapePack);

    // Off-white/silver toothed ABS hub
    const hubGroup = new THREE.Group();
    reelGroup.add(hubGroup);

    const outerBarrel = new THREE.Mesh(hubBarrelGeo, matReel);
    hubGroup.add(outerBarrel);

    const innerBarrel = new THREE.Mesh(hubInnerBarrelGeo, matReel);
    hubGroup.add(innerBarrel);

    const frontFlange = new THREE.Mesh(hubCollarGeo, matReel);
    frontFlange.position.z = (TAPE_WIDTH + 0.028) * 0.5;
    hubGroup.add(frontFlange);

    const backFlange = new THREE.Mesh(hubCollarGeo, matReel);
    backFlange.rotation.y = Math.PI;
    backFlange.position.z = -(TAPE_WIDTH + 0.028) * 0.5;
    hubGroup.add(backFlange);

    // Molded bevel ring around front hub face for bright specular highlight
    const frontBead = new THREE.Mesh(hubTorusGeo, matReel);
    frontBead.position.z = (TAPE_WIDTH + 0.026) * 0.5 - 0.006;
    hubGroup.add(frontBead);

    // Deep recessed spindle core shadow (inside the toothed bore)
    const spindleShadow = new THREE.Mesh(hubCoreShadowGeo, matRecessDark);
    spindleShadow.position.z = -0.02;
    hubGroup.add(spindleShadow);

    // 6 inner spline gear teeth + 6 subtle flange index marks
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      const tooth = new THREE.Mesh(toothGeo, matReel);
      tooth.position.set(cosA * 0.104, sinA * 0.104, 0.002);
      tooth.rotation.z = angle + Math.PI * 0.5;
      hubGroup.add(tooth);

      const midAngle = angle + Math.PI / 6;
      const slot = new THREE.Mesh(indexSlotGeo, matShellSolid);
      slot.position.set(
        Math.cos(midAngle) * 0.152,
        Math.sin(midAngle) * 0.152,
        (TAPE_WIDTH + 0.03) * 0.5
      );
      slot.rotation.z = midAngle - Math.PI * 0.5;
      hubGroup.add(slot);
    }

    // Authentic tiny C-clip tape fastener on hub outer rim
    const clip = new THREE.Mesh(clampClipGeo, matReel);
    clip.position.set(HUB_OUTER_R - 0.008, 0, 0);
    hubGroup.add(clip);

    return { reelGroup, tapePack, hubGroup };
  };

  const leftReel = buildReelAssembly(-REEL_X);
  const rightReel = buildReelAssembly(REEL_X);

  // 1H. Recessed Clear Acrylic Measurement Window + Crisp Inner Window Bevel
  const winBevelOuter = createRoundedRectShape(WIN_W + 0.056, WIN_H + 0.056, WIN_R + 0.018);
  winBevelOuter.holes.push(createRoundedRectPath(0, 0, WIN_W - 0.012, WIN_H - 0.012, Math.max(0.02, WIN_R - 0.006)));
  const winBevelGeo = trackGeo(
    new THREE.ExtrudeGeometry(winBevelOuter, {
      depth: 0.02,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
      curveSegments: 10,
    })
  );
  winBevelGeo.center();

  const frontWindowBevel = new THREE.Mesh(winBevelGeo, matShellSolid);
  frontWindowBevel.position.set(0, WIN_Y, halfD - 0.004);
  cassetteModel.add(frontWindowBevel);

  const backWindowBevel = new THREE.Mesh(winBevelGeo, matShellSolid);
  backWindowBevel.position.set(0, WIN_Y, -(halfD - 0.004));
  cassetteModel.add(backWindowBevel);

  const windowPaneGeo = trackGeo(createRoundedRectPlaneGeometry(WIN_W, WIN_H, WIN_R));

  const frontWindowPane = new THREE.Mesh(windowPaneGeo, matWindow);
  frontWindowPane.position.set(0, WIN_Y, halfD - 0.002);
  frontWindowPane.renderOrder = 8;
  cassetteModel.add(frontWindowPane);

  const backWindowPane = new THREE.Mesh(windowPaneGeo, matBackWindow);
  backWindowPane.rotation.y = Math.PI;
  backWindowPane.position.set(0, WIN_Y, -(halfD - 0.002));
  backWindowPane.renderOrder = 3;
  cassetteModel.add(backWindowPane);

  // 1I. Sober Dark/Silver 90s Upper Label (recessed plaque framing top of window)
  const labelFrameOuter = createRoundedRectShape(LABEL_W + 0.04, LABEL_H + 0.036, LABEL_R + 0.012);
  labelFrameOuter.holes.push(
    createRoundedRectPath(0, 0, LABEL_W - 0.004, LABEL_H - 0.004, Math.max(0.01, LABEL_R - 0.003))
  );
  const labelFrameGeo = trackGeo(
    new THREE.ExtrudeGeometry(labelFrameOuter, {
      depth: 0.01,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
      curveSegments: 8,
    })
  );
  labelFrameGeo.center();

  const labelFrameMesh = new THREE.Mesh(labelFrameGeo, matShellSolid);
  labelFrameMesh.position.set(0, LABEL_Y, halfD + 0.004);
  cassetteModel.add(labelFrameMesh);

  // Opaque label placed proud of the smoked front face (+0.009) so depth-test keeps it 100% crisp
  const labelPlaqueGeo = trackGeo(createRoundedRectPlaneGeometry(LABEL_W, LABEL_H, LABEL_R));
  const labelMesh = new THREE.Mesh(labelPlaqueGeo, matLabel);
  labelMesh.position.set(0, LABEL_Y, halfD + 0.009);
  cassetteModel.add(labelMesh);

  // 1J. 5 Mini Brushed-Steel Metallic Screws (4 corners + 1 bottom center on trapezoidal bridge)
  const screwSocketGeo = trackGeo(new THREE.CylinderGeometry(0.044, 0.038, 0.016, 18));
  screwSocketGeo.rotateX(Math.PI * 0.5);

  const screwHeadGeo = trackGeo(new THREE.CylinderGeometry(0.031, 0.033, 0.016, 18));
  screwHeadGeo.rotateX(Math.PI * 0.5);

  const screwBevelGeo = trackGeo(new THREE.TorusGeometry(0.031, 0.004, 6, 18));

  const phillipsBarGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.007, 0.005));

  const screwPositions = [
    [-1.09, 0.65, halfD + 0.003, 0.28],
    [1.09, 0.65, halfD + 0.003, -0.42],
    [-1.09, -0.65, halfD + 0.003, 0.65],
    [1.09, -0.65, halfD + 0.003, -0.18],
    [0.0, -0.595, bridgeDepth * 0.5 + 0.005, 0.12], // 5th bottom-center screw cleanly above center head cutout
  ];

  for (let i = 0; i < screwPositions.length; i += 1) {
    const [sx, sy, sz, torqueAngle] = screwPositions[i];
    const screwGroup = new THREE.Group();
    screwGroup.position.set(sx, sy, sz);
    cassetteModel.add(screwGroup);

    // Countersunk recessed dark socket
    const socket = new THREE.Mesh(screwSocketGeo, matRecessDark);
    socket.position.z = -0.002;
    screwGroup.add(socket);

    // Brushed steel pan-head screw
    const head = new THREE.Mesh(screwHeadGeo, matScrew);
    head.position.z = 0.003;
    screwGroup.add(head);

    const rim = new THREE.Mesh(screwBevelGeo, matScrew);
    rim.position.z = 0.009;
    screwGroup.add(rim);

    // Phillips cross-slot detail
    const crossGroup = new THREE.Group();
    crossGroup.position.z = 0.011;
    crossGroup.rotation.z = torqueAngle;
    screwGroup.add(crossGroup);

    const slotA = new THREE.Mesh(phillipsBarGeo, matRecessDark);
    const slotB = new THREE.Mesh(phillipsBarGeo, matRecessDark);
    slotB.rotation.z = Math.PI * 0.5;
    crossGroup.add(slotA);
    crossGroup.add(slotB);
  }

  // 1K. Generous Invisible Raycast Hitbox (~1.38x W, ~1.55x H) for effortless iPhone thumb touch
  const hitboxGeo = trackGeo(
    new THREE.BoxGeometry(SHELL_W * 1.38, SHELL_H * 1.55, SHELL_D * 2.4)
  );
  const hitboxMat = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const hitboxMesh = new THREE.Mesh(hitboxGeo, hitboxMat);
  hitboxMesh.name = 'CassetteTouchHitbox';
  cassetteModel.add(hitboxMesh);

  // -------------------------------------------------------------------------
  // 2. Act 2 Dedicated Lighting Rig, Magical Aura & Luminous Rewind Sparks
  // -------------------------------------------------------------------------
  // All lights start at 0 intensity so Act 1 lighting is untouched until show().

  // Clean neutral-cool studio white front key so smoked polycarbonate reads sleek jet-black
  // while highlighting white spools, brushed steel Phillips screws & brushed silver label hairlines
  const frontKeyLight = new THREE.PointLight('#F2F6FF', 0, 9.0, 1.5);
  frontKeyLight.position.set(-1.15, 1.35, 2.05);
  stageRoot.add(frontKeyLight);

  // Tightly focused internal window backlight behind the reels (shifts crisp ivory-silver -> electric ice-blue)
  const internalGlowLight = new THREE.PointLight('#D6E8FF', 0, 3.2, 1.9);
  internalGlowLight.position.set(0, WIN_Y, -0.32);
  cassettePivot.add(internalGlowLight);

  // Crisp cool-white / ice-blue edge rim light & insertion specular sweep light
  const rimSweepLight = new THREE.PointLight('#D6EEFF', 0, 8.5, 1.45);
  rimSweepLight.position.set(1.55, 0.95, 1.15);
  stageRoot.add(rimSweepLight);

  // Soft volumetric glow aura behind the cassette (whisper-cool rim at idle -> electric ice-blue on rewind)
  const auraMatOpts = {
    color: '#7CCEFF',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  };
  if (auraTexture || sparkTexture) {
    auraMatOpts.map = auraTexture || sparkTexture;
  }
  const auraMat = trackMat(new THREE.SpriteMaterial(auraMatOpts));
  const auraSprite = new THREE.Sprite(auraMat);
  auraSprite.position.set(0, 0.02, -0.36);
  auraSprite.scale.set(3.35, 2.25, 1);
  auraSprite.renderOrder = 1;
  cassetteModel.add(auraSprite);

  // Dedicated viewing-window-only backlight halo (gives warm subtle slit hint at idle -> ice-blue during rewind
  // WITHOUT ever washing warm yellow across the sleek smoked jet-black outer shell!)
  const winGlowMatOpts = {
    color: '#FFE5BD',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  };
  if (auraTexture || sparkTexture) {
    winGlowMatOpts.map = auraTexture || sparkTexture;
  }
  const windowGlowMat = trackMat(new THREE.SpriteMaterial(winGlowMatOpts));
  const windowGlowSprite = new THREE.Sprite(windowGlowMat);
  windowGlowSprite.position.set(0, WIN_Y, -0.155);
  windowGlowSprite.scale.set(1.42, 0.46, 1);
  windowGlowSprite.renderOrder = 1;
  cassetteModel.add(windowGlowSprite);

  // Fine crisp luminous rewind sparks drifting upward around the cassette
  const sparkPositions = new Float32Array(SPARK_COUNT * 3);
  const sparkColors = new Float32Array(SPARK_COUNT * 3);
  const sparkMeta = new Array(SPARK_COUNT);

  const warmSparkColor = new THREE.Color('#DCEBFF');
  const iceSparkColor = new THREE.Color('#6AD6FF');
  const whiteSparkColor = new THREE.Color('#FFFFFF');
  const tmpColorA = new THREE.Color();
  const tmpColorB = new THREE.Color();

  function respawnSpark(i, randomY = false) {
    const angle = Math.random() * Math.PI * 2;
    const spreadX = (Math.random() - 0.5) * (SHELL_W * 1.38);
    const spreadY = randomY
      ? (Math.random() - 0.5) * (SHELL_H * 1.9)
      : -(SHELL_H * 0.95) - Math.random() * 0.4;
    const spreadZ = (Math.random() - 0.5) * 0.85 - 0.12;

    sparkPositions[i * 3] = spreadX;
    sparkPositions[i * 3 + 1] = spreadY;
    sparkPositions[i * 3 + 2] = spreadZ;

    sparkMeta[i] = {
      baseX: spreadX,
      speed: 0.22 + Math.random() * 0.36,
      phase: angle,
      swayAmp: 0.05 + Math.random() * 0.11,
      swayFreq: 0.8 + Math.random() * 1.4,
      whiteBias: Math.random() > 0.72 ? 0.55 : 0.0,
      maxY: SHELL_H * 1.05 + Math.random() * 0.45,
      minY: -SHELL_H * 1.0,
    };
  }

  for (let i = 0; i < SPARK_COUNT; i += 1) {
    respawnSpark(i, true);
  }

  const sparkGeo = trackGeo(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));

  const sparkMatOpts = {
    size: 0.085,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  };
  if (sparkTexture) {
    sparkMatOpts.map = sparkTexture;
  }
  const sparkMat = trackMat(new THREE.PointsMaterial(sparkMatOpts));
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.renderOrder = 8;
  cassetteModel.add(sparkPoints);

  if (scene) {
    scene.add(stageRoot);
  }

  // -------------------------------------------------------------------------
  // 3. Internal State & Reusable Math Temporaries (Zero Per-Frame GC)
  // -------------------------------------------------------------------------
  let isVisible = false;
  let isHolding = false;
  let isInserting = false;
  let isDocked = false;
  let isDisposed = false;

  let targetProgress = 0;
  let visualProgress = 0;
  let prevVisualProgress = 0;

  let currentRLeft = TAPE_R_MIN;
  let currentRRight = TAPE_R_MAX;
  let reelAngleLeft = 0;
  let reelAngleRight = 0;
  let rollerAngle = 0;
  let coastVelocity = 0;

  // Docked 3D deck bay state & forward playback controls
  let dockPoseGetter = null;
  let dockedPlaying = false;
  let dockedProgress = 0;
  let dockedSpinFactor = 0;

  // Tactile press-in & micro-vibration spring state
  let pressZ = 0;
  let pressVelZ = 0;
  let targetPressZ = 0;
  let holdTiltX = 0;
  let holdTiltY = 0;
  let holdTiltTargetX = 0;
  let holdTiltTargetY = 0;

  // Entrance rise timeline
  let entranceElapsed = ENTRANCE_DURATION;
  let entranceActive = false;
  const entranceOriginLocal = new THREE.Vector3(0, -1.1, -0.7);
  const hasOriginWorld = { set: false };
  const storedOriginWorld = new THREE.Vector3();

  // Deck insertion timeline (supports continuous world-space docking OR legacy downward slide)
  let insertElapsed = 0;
  let insertResolve = null;
  const insertStartPos = new THREE.Vector3();
  const insertStartRot = new THREE.Euler();
  const insertStartWorldPos = new THREE.Vector3();
  const insertStartWorldQuat = new THREE.Quaternion();
  const poiseWorldPos = new THREE.Vector3();
  const poiseWorldQuat = new THREE.Quaternion();
  const poisePitchQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.015);
  const dockTargetPos = new THREE.Vector3();
  const dockTargetQuat = new THREE.Quaternion();
  const dockTargetScale = new THREE.Vector3(1, 1, 1);
  const curWorldPos = new THREE.Vector3();
  const curWorldQuat = new THREE.Quaternion();
  const bayForwardVec = new THREE.Vector3();
  const invStageQuat = new THREE.Quaternion();
  const localPosTmp = new THREE.Vector3();
  const localQuatTmp = new THREE.Quaternion();
  let insertStartScale = 1;

  // Camera-relative framing metrics
  let viewportW = typeof window !== 'undefined' ? window.innerWidth || 390 : 390;
  let viewportH = typeof window !== 'undefined' ? window.innerHeight || 844 : 844;
  let heroDist = 3.55;
  let heroVisW = 1.65;
  let heroVisH = 3.0;
  let heroScale = 0.56;

  // Reusable scratch vectors / quaternions / raycaster
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const localHitVec = new THREE.Vector3();
  const camWorldPos = new THREE.Vector3();
  const camWorldQuat = new THREE.Quaternion();
  const camForward = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const heroWorldPos = new THREE.Vector3();
  const invStageMat = new THREE.Matrix4();

  const idleWindowColor = new THREE.Color('#FFE2B8');
  const idleInternalColor = new THREE.Color('#C8DEFF');
  const iceGlowColor = new THREE.Color('#6AD6FF');
  const dockedBayWarmColor = new THREE.Color('#FFE2BA');
  const activeGlowColor = new THREE.Color();
  const windowGlowColor = new THREE.Color();

  function sampleDockPose(getter, outPos, outQuat, outScaleVec) {
    outPos.set(0, 0, 0);
    outQuat.identity();
    outScaleVec.set(1, 1, 1);
    const res = getter(outPos, outQuat, outScaleVec);
    if (res && typeof res === 'object') {
      if (res.position && res.position !== outPos) outPos.copy(res.position);
      if (res.quaternion && res.quaternion !== outQuat) outQuat.copy(res.quaternion);
      if (typeof res.scale === 'number' && Number.isFinite(res.scale)) {
        outScaleVec.setScalar(res.scale);
      } else if (res.scale && res.scale.isVector3 && res.scale !== outScaleVec) {
        outScaleVec.copy(res.scale);
      }
    }
    return outScaleVec.x;
  }

  /**
   * Maps a world-space pose (position, quaternion, uniformScale) into stageRoot local space
   * with zero precision drift (stageRoot always has uniform scale 1).
   */
  function applyWorldPoseToPivot(worldPos, worldQuat, uniformScale) {
    invStageQuat.copy(stageRoot.quaternion).invert();
    localPosTmp.copy(worldPos).sub(stageRoot.position).applyQuaternion(invStageQuat);
    localQuatTmp.copy(invStageQuat).multiply(worldQuat);
    cassettePivot.position.copy(localPosTmp);
    cassettePivot.quaternion.copy(localQuatTmp);
    cassetteModel.scale.setScalar(uniformScale);
  }

  // -------------------------------------------------------------------------
  // 4. Tape Area Conservation & Dynamic Tangent Ribbon Geometry Update
  // -------------------------------------------------------------------------

  // Precomputed vector geometry between left spool (-REEL_X, REEL_Y) and left roller (-ROLLER_X, ROLLER_Y)
  const dxRoller = -ROLLER_X - -REEL_X; // -0.49
  const dyRoller = ROLLER_Y - REEL_Y; // -0.57
  const distSpoolToRoller = Math.hypot(dxRoller, dyRoller);
  const baseAngleRoller = Math.atan2(dyRoller, dxRoller); // ~ -2.28 rad

  function updateTangentRibbon(mesh, sideSign, spoolRadius) {
    // Compute exact outer tangent segment between spool circle and corner nylon roller circle
    const cosOffset = THREE.MathUtils.clamp(
      (spoolRadius - ROLLER_R) / distSpoolToRoller,
      -0.96,
      0.96
    );
    const tangentAngleLeft = baseAngleRoller - Math.acos(cosOffset);
    const cosT = Math.cos(tangentAngleLeft);
    const sinT = Math.sin(tangentAngleLeft);

    // Mirror X cleanly for right side (+1) vs left side (-1)
    const sx = sideSign < 0 ? -REEL_X + spoolRadius * cosT : REEL_X - spoolRadius * cosT;
    const sy = REEL_Y + spoolRadius * sinT;

    const rx = sideSign < 0 ? -ROLLER_X + ROLLER_R * cosT : ROLLER_X - ROLLER_R * cosT;
    const ry = ROLLER_Y + ROLLER_R * sinT;

    const segDx = rx - sx;
    const segDy = ry - sy;
    const segLen = Math.hypot(segDx, segDy);

    mesh.position.set((sx + rx) * 0.5, (sy + ry) * 0.5, 0);
    mesh.scale.set(segLen, 1, 1);
    mesh.rotation.z = Math.atan2(segDy, segDx);
  }

  function applyTapeTransfer(p) {
    const clamped = THREE.MathUtils.clamp(p, 0, 1);
    // Exact area-conserving spool radii:
    // p = 0 -> left nearly empty (0.185), right full (0.405)
    // p = 1 -> left full (0.405), right nearly empty (0.185)
    currentRLeft = Math.sqrt(TAPE_R_MIN_SQ + clamped * (TAPE_R_MAX_SQ - TAPE_R_MIN_SQ));
    currentRRight = Math.sqrt(TAPE_R_MIN_SQ + (1 - clamped) * (TAPE_R_MAX_SQ - TAPE_R_MIN_SQ));

    // Radial scaling on X & Y (since CylinderGeometry had rotateX(PI/2) baked in) -> zero allocations
    leftReel.tapePack.scale.set(currentRLeft, currentRLeft, 1);
    rightReel.tapePack.scale.set(currentRRight, currentRRight, 1);

    updateTangentRibbon(leftTangentRibbon, -1, currentRLeft);
    updateTangentRibbon(rightTangentRibbon, 1, currentRRight);
  }

  // -------------------------------------------------------------------------
  // 5. Camera-Relative Hero Framing & Responsive Scaling
  // -------------------------------------------------------------------------

  function computeHeroMetrics() {
    if (!camera) return;
    const fovRad = THREE.MathUtils.degToRad(camera.fov || 46);
    const aspect =
      viewportW > 0 && viewportH > 0
        ? viewportW / viewportH
        : camera.aspect || 390 / 844;

    heroVisH = 2 * heroDist * Math.tan(fovRad * 0.5);
    heroVisW = heroVisH * aspect;

    // Portrait iPhones (375x667, 390x844, 430x932): ~83% width for heroic thumb presence + safe margins
    // Landscape / desktop: balanced ~45% viewport height so cassette never overwhelms wide screens
    const isPortrait = aspect < 0.85;
    const maxWFrac = isPortrait ? 0.83 : 0.56;
    const maxHFrac = isPortrait ? 0.46 : 0.44;

    const scaleByW = (heroVisW * maxWFrac) / SHELL_W;
    const scaleByH = (heroVisH * maxHFrac) / SHELL_H;
    heroScale = Math.min(scaleByW, scaleByH);
  }

  function syncStageToCamera() {
    if (!camera) return;
    camera.updateMatrixWorld();
    camera.getWorldPosition(camWorldPos);
    camera.getWorldQuaternion(camWorldQuat);

    camForward.set(0, 0, -1).applyQuaternion(camWorldQuat);
    camUp.set(0, 1, 0).applyQuaternion(camWorldQuat);

    computeHeroMetrics();

    // Slightly above exact vertical center (+4.5% visH) so bottom prompt sits cleanly underneath
    heroWorldPos
      .copy(camWorldPos)
      .addScaledVector(camForward, heroDist)
      .addScaledVector(camUp, heroVisH * 0.045);

    stageRoot.position.copy(heroWorldPos);
    stageRoot.quaternion.copy(camWorldQuat);
    stageRoot.updateMatrixWorld(true);
  }

  function updateSparks(dt, elapsed, p, visibilityFactor) {
    const speedBoost = 1 + (isHolding ? 2.4 : 0.35) * (0.25 + p * 2.1);
    const activeGlow = THREE.MathUtils.clamp(p * 1.15 + (isHolding ? 0.25 : 0), 0, 1);

    for (let i = 0; i < SPARK_COUNT; i += 1) {
      const m = sparkMeta[i];
      const idx = i * 3;

      let y = sparkPositions[idx + 1] + m.speed * speedBoost * dt;
      if (y > m.maxY) {
        respawnSpark(i, false);
        y = sparkPositions[idx + 1];
      }

      const sway = Math.sin(elapsed * m.swayFreq + m.phase) * m.swayAmp;
      sparkPositions[idx] = m.baseX + sway;
      sparkPositions[idx + 1] = y;

      // Smooth fade at bottom & top bounds + gentle organic twinkle
      const normY = THREE.MathUtils.clamp((y - m.minY) / (m.maxY - m.minY), 0, 1);
      const edgeFade = Math.sin(normY * Math.PI);
      const twinkle = 0.65 + 0.35 * Math.sin(elapsed * (3.2 + p * 4.5) + m.phase * 2.3);
      const brightness = edgeFade * twinkle;

      tmpColorA.copy(warmSparkColor).lerp(iceSparkColor, activeGlow);
      if (m.whiteBias > 0) {
        tmpColorA.lerp(whiteSparkColor, m.whiteBias);
      }
      tmpColorB.copy(tmpColorA).multiplyScalar(brightness);

      sparkColors[idx] = tmpColorB.r;
      sparkColors[idx + 1] = tmpColorB.g;
      sparkColors[idx + 2] = tmpColorB.b;
    }

    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;

    sparkMat.size = (0.068 + p * 0.042 + (isHolding ? 0.015 : 0)) * Math.max(heroScale, 0.42);
    sparkMat.opacity = (0.38 + p * 0.54 + (isHolding ? 0.14 : 0)) * visibilityFactor;
  }

  function resolvePendingInsert() {
    if (insertResolve) {
      const fn = insertResolve;
      insertResolve = null;
      fn();
    }
  }

  // Initialize finished tape state (right spool full, left spool nearly empty)
  applyTapeTransfer(0);

  // -------------------------------------------------------------------------
  // 6. Public Stage API
  // -------------------------------------------------------------------------

  function show(originVec3) {
    if (isDisposed) return;

    resolvePendingInsert();

    isVisible = true;
    isHolding = false;
    isInserting = false;
    isDocked = false;
    dockPoseGetter = null;
    dockedPlaying = false;
    dockedProgress = 0;
    dockedSpinFactor = 0;
    targetPressZ = 0;
    pressZ = 0;
    pressVelZ = 0;
    holdTiltX = 0;
    holdTiltY = 0;
    holdTiltTargetX = 0;
    holdTiltTargetY = 0;
    targetProgress = 0;
    visualProgress = 0;
    prevVisualProgress = 0;
    coastVelocity = 0;

    auraSprite.visible = true;
    sparkPoints.visible = true;
    internalGlowLight.position.set(0, WIN_Y, -0.32);
    internalGlowLight.distance = 3.2;

    applyTapeTransfer(0);

    // Choose optimal camera distance relative to origin box if provided
    if (camera && originVec3) {
      storedOriginWorld.set(
        originVec3.x ?? 0,
        originVec3.y ?? 0,
        originVec3.z ?? 0
      );
      hasOriginWorld.set = true;
      camera.updateMatrixWorld();
      camera.getWorldPosition(camWorldPos);
      const distToOrigin = camWorldPos.distanceTo(storedOriginWorld);
      if (distToOrigin > 1.6) {
        heroDist = THREE.MathUtils.clamp(distToOrigin * 0.72, 2.5, 3.75);
      } else {
        heroDist = 3.55;
      }
    } else {
      hasOriginWorld.set = false;
      heroDist = 3.55;
    }

    syncStageToCamera();

    // Transform world origin (glowing gift box interior) into stageRoot local coordinates
    if (hasOriginWorld.set) {
      invStageMat.copy(stageRoot.matrixWorld).invert();
      entranceOriginLocal.copy(storedOriginWorld).applyMatrix4(invStageMat);
      // Clamp extreme offsets in case box is far off-center
      entranceOriginLocal.x = THREE.MathUtils.clamp(entranceOriginLocal.x, -1.6, 1.6);
      entranceOriginLocal.y = THREE.MathUtils.clamp(entranceOriginLocal.y, -2.4, -0.35);
      entranceOriginLocal.z = THREE.MathUtils.clamp(entranceOriginLocal.z, -2.2, 0.2);
    } else {
      entranceOriginLocal.set(0, -heroVisH * 0.36, -0.85);
    }

    // Start dramatic emergence right out of the glowing box
    entranceElapsed = 0;
    entranceActive = true;

    cassettePivot.position.copy(entranceOriginLocal);
    cassettePivot.rotation.set(-0.56, -0.34, 0.08);
    cassetteModel.scale.setScalar(heroScale * 0.44);

    stageRoot.visible = true;
    stageRoot.updateMatrixWorld(true);
  }

  function setRewindProgress(progress) {
    const clamped = THREE.MathUtils.clamp(Number(progress) || 0, 0, 1);
    targetProgress = clamped;

    // Immediate visual sync when inserting or when explicitly initialized while hidden
    if (!isVisible || isInserting) {
      visualProgress = clamped;
      prevVisualProgress = clamped;
      applyTapeTransfer(visualProgress);
    }
  }

  function handlePointerDown(clientX, clientY, vw, vh) {
    if (!isVisible || isInserting || isDocked || isHolding || isDisposed || !camera) {
      return false;
    }

    const width = vw || viewportW || (typeof window !== 'undefined' ? window.innerWidth : 390);
    const height = vh || viewportH || (typeof window !== 'undefined' ? window.innerHeight : 844);
    if (width <= 0 || height <= 0) return false;

    // Guarantee fresh world transforms before raycasting (even on frame 1 after show/resize)
    camera.updateMatrixWorld();
    stageRoot.updateMatrixWorld(true);

    pointerNdc.set((clientX / width) * 2 - 1, -(clientY / height) * 2 + 1);
    raycaster.setFromCamera(pointerNdc, camera);

    const hits = raycaster.intersectObject(hitboxMesh, false);
    if (hits.length === 0) {
      return false;
    }

    isHolding = true;
    targetPressZ = PRESS_DEPTH;

    // Subtle organic tactile tilt toward the user's thumb contact point
    localHitVec.copy(hits[0].point);
    cassetteModel.worldToLocal(localHitVec);
    holdTiltTargetX = THREE.MathUtils.clamp((localHitVec.y / (SHELL_H * 0.65)) * 0.07, -0.075, 0.075);
    holdTiltTargetY = THREE.MathUtils.clamp(-(localHitVec.x / (SHELL_W * 0.65)) * 0.085, -0.09, 0.09);

    // CRITICAL iOS SAFARI AUDIO REQUIREMENT:
    // Invoke onHoldStart() SYNCHRONOUSLY inside pointer/touch down so video.play() unlocks audio!
    if (typeof onHoldStart === 'function') {
      onHoldStart();
    }

    return true;
  }

  function handlePointerMove(clientX, clientY, vw, vh) {
    if (!isVisible || isInserting || isDocked || !isHolding || isDisposed) {
      return false;
    }

    // Forgiving iPhone hold: keep rewinding smoothly despite thumb wobble; gently track tilt
    const width = vw || viewportW || (typeof window !== 'undefined' ? window.innerWidth : 390);
    const height = vh || viewportH || (typeof window !== 'undefined' ? window.innerHeight : 844);
    if (width > 0 && height > 0) {
      const nx = THREE.MathUtils.clamp((clientX / width) * 2 - 1, -1, 1);
      const ny = THREE.MathUtils.clamp(-(clientY / height) * 2 + 1, -1, 1);
      holdTiltTargetX = ny * 0.055;
      holdTiltTargetY = -nx * 0.065;
    }

    return true;
  }

  function handlePointerUp() {
    if (!isHolding) return false;

    isHolding = false;
    targetPressZ = 0;
    holdTiltTargetX = 0;
    holdTiltTargetY = 0;

    if (typeof onHoldEnd === 'function') {
      onHoldEnd();
    }

    return true;
  }

  function playInsertAnimation(getTargetBayPose) {
    resolvePendingInsert();

    if (isDisposed || !isVisible) {
      return Promise.resolve();
    }

    syncStageToCamera();

    isInserting = true;
    isDocked = false;
    isHolding = false;
    entranceActive = false;
    dockPoseGetter = typeof getTargetBayPose === 'function' ? getTargetBayPose : null;
    targetPressZ = 0;
    holdTiltTargetX = 0;
    holdTiltTargetY = 0;
    targetProgress = 1;
    visualProgress = 1;
    prevVisualProgress = 1;
    applyTapeTransfer(1);

    insertElapsed = 0;
    insertStartPos.copy(cassettePivot.position);
    insertStartRot.copy(cassettePivot.rotation);
    insertStartScale = cassetteModel.scale.x || heroScale;

    // Capture exact world-space starting pose for seamless physical docking into 3D deck bay
    stageRoot.updateMatrixWorld(true);
    cassettePivot.getWorldPosition(insertStartWorldPos);
    cassettePivot.getWorldQuaternion(insertStartWorldQuat);

    // Crisp upright poise target in front of camera for Phase 1 micro-lift
    poiseWorldPos
      .copy(insertStartWorldPos)
      .addScaledVector(camUp, 0.055)
      .addScaledVector(camForward, -0.04);
    poiseWorldQuat.copy(camWorldQuat).multiply(poisePitchQuat);

    return new Promise((resolve) => {
      insertResolve = resolve;
    });
  }

  function setDockedPlayback({ playing, progress } = {}) {
    if (typeof playing === 'boolean') {
      dockedPlaying = playing;
    }
    if (progress !== undefined && progress !== null) {
      dockedProgress = THREE.MathUtils.clamp(Number(progress) || 0, 0, 1);
    }
  }

  function hide() {
    resolvePendingInsert();

    isVisible = false;
    isHolding = false;
    isInserting = false;
    isDocked = false;
    dockPoseGetter = null;
    dockedPlaying = false;
    dockedProgress = 0;
    dockedSpinFactor = 0;
    entranceActive = false;

    targetProgress = 0;
    visualProgress = 0;
    prevVisualProgress = 0;
    pressZ = 0;
    pressVelZ = 0;
    targetPressZ = 0;
    holdTiltX = 0;
    holdTiltY = 0;
    holdTiltTargetX = 0;
    holdTiltTargetY = 0;
    coastVelocity = 0;

    applyTapeTransfer(0);

    frontKeyLight.intensity = 0;
    internalGlowLight.intensity = 0;
    rimSweepLight.intensity = 0;
    auraMat.opacity = 0;
    windowGlowMat.opacity = 0;
    sparkMat.opacity = 0;
    auraSprite.visible = true;
    sparkPoints.visible = true;

    stageRoot.visible = false;
  }

  function reset() {
    hide();
    reelAngleLeft = 0;
    reelAngleRight = 0;
    rollerAngle = 0;
    leftReel.reelGroup.rotation.z = 0;
    rightReel.reelGroup.rotation.z = 0;
    leftGuideRoller.rotation.z = 0;
    rightGuideRoller.rotation.z = 0;

    for (let i = 0; i < SPARK_COUNT; i += 1) {
      respawnSpark(i, true);
    }
    sparkGeo.attributes.position.needsUpdate = true;
  }

  function resize(width, height) {
    if (width > 0) viewportW = width;
    if (height > 0) viewportH = height;

    if (isVisible) {
      syncStageToCamera();
      if (isDocked && dockPoseGetter) {
        const bayScale = sampleDockPose(dockPoseGetter, dockTargetPos, dockTargetQuat, dockTargetScale);
        applyWorldPoseToPivot(dockTargetPos, dockTargetQuat, bayScale);
      } else if (!entranceActive && !isInserting) {
        cassetteModel.scale.setScalar(heroScale);
      }
    } else {
      computeHeroMetrics();
    }
  }

  function update(dt, elapsed = 0) {
    if (!isVisible || isDisposed) return;

    const delta = Math.min(Math.max(dt || 0, 0), 0.05);
    syncStageToCamera();

    // -----------------------------------------------------------------------
    // Docked Forward Playback Mode inside the 3D Cassette Deck Bay
    // -----------------------------------------------------------------------
    if (isDocked) {
      let bayScale = cassetteModel.scale.x || heroScale;
      if (dockPoseGetter) {
        bayScale = sampleDockPose(dockPoseGetter, dockTargetPos, dockTargetQuat, dockTargetScale);
        applyWorldPoseToPivot(dockTargetPos, dockTargetQuat, bayScale);
      }

      // Smoothly transfer ferric tape pack from freshly-rewound left reel -> right reel during song
      const targetTape = THREE.MathUtils.clamp(1 - dockedProgress * 0.85, 0.15, 1);
      visualProgress += (targetTape - visualProgress) * (1 - Math.exp(-10 * delta));
      applyTapeTransfer(visualProgress);

      // Gentle forward playback rotation (CLOCKWISE / opposite of Act 2 rewind, ~1.75–2.65 rad/s)
      const spinTarget = dockedPlaying ? 1 : 0;
      const spinLambda = dockedPlaying ? 8.5 : 5.5;
      dockedSpinFactor += (spinTarget - dockedSpinFactor) * (1 - Math.exp(-spinLambda * delta));
      if (dockedSpinFactor < 0.001 && !dockedPlaying) dockedSpinFactor = 0;

      if (dockedSpinFactor > 0.0005) {
        const linearPlaySpeed = 0.68;
        const omegaPlayLeft = THREE.MathUtils.clamp(linearPlaySpeed / currentRLeft, 1.75, 2.65) * dockedSpinFactor;
        const omegaPlayRight = THREE.MathUtils.clamp(linearPlaySpeed / currentRRight, 1.75, 2.65) * dockedSpinFactor;
        const omegaRoller = Math.min(linearPlaySpeed / ROLLER_R, 14) * dockedSpinFactor;

        reelAngleLeft -= omegaPlayLeft * delta;
        reelAngleRight -= omegaPlayRight * delta;
        rollerAngle -= omegaRoller * delta;

        leftReel.reelGroup.rotation.z = reelAngleLeft;
        rightReel.reelGroup.rotation.z = reelAngleRight;
        leftGuideRoller.rotation.z = rollerAngle;
        rightGuideRoller.rotation.z = rollerAngle;
      }

      // Act 2 floating aura, rewind sparks & strong Act 2 key/rim lights stay OFF;
      // retain only a subtle warm-soft internal bay window glow behind the smoked glass door.
      frontKeyLight.intensity = 0;
      rimSweepLight.intensity = 0;
      auraMat.opacity = 0;
      sparkMat.opacity = 0;
      auraSprite.visible = false;
      sparkPoints.visible = false;

      internalGlowLight.position.set(0, WIN_Y * bayScale, -0.14 * bayScale);
      internalGlowLight.distance = 1.4;
      internalGlowLight.color.copy(dockedBayWarmColor);
      internalGlowLight.intensity = 0.22;
      windowGlowMat.color.copy(dockedBayWarmColor);
      windowGlowMat.opacity = 0.14;
      return;
    }

    // -----------------------------------------------------------------------
    // Deck Insertion Slide Animation:
    // - Continuous 3D Deck Docking (~520ms) when `dockPoseGetter` is provided
    // - Backwards-compatible downward slide fallback (~620ms) when omitted
    // -----------------------------------------------------------------------
    if (isInserting) {
      insertElapsed += delta;

      if (dockPoseGetter) {
        const t = THREE.MathUtils.clamp(insertElapsed / INSERT_DOCK_DURATION, 0, 1);
        const bayScale = sampleDockPose(dockPoseGetter, dockTargetPos, dockTargetQuat, dockTargetScale);
        const poiseEnd = 0.22;

        if (t < poiseEnd) {
          // Phase 1 (0..22%): Crisp micro-lift, upright poise & subtle acrylic glint
          const u = easeOutCubic(t / poiseEnd);
          curWorldPos.lerpVectors(insertStartWorldPos, poiseWorldPos, u);
          curWorldQuat.slerpQuaternions(insertStartWorldQuat, poiseWorldQuat, u);
          const s = THREE.MathUtils.lerp(insertStartScale, heroScale * 1.015, u);
          applyWorldPoseToPivot(curWorldPos, curWorldQuat, s);

          const glintCurve = Math.sin(u * Math.PI);
          rimSweepLight.position.set(
            THREE.MathUtils.lerp(-1.9, 1.9, u),
            THREE.MathUtils.lerp(1.15, -0.75, u),
            1.35
          );
          rimSweepLight.intensity = 1.4 + glintCurve * 3.8;
          frontKeyLight.intensity = 1.75 + glintCurve * 0.45;
          internalGlowLight.intensity = THREE.MathUtils.lerp(2.4, 1.8, u);
          auraMat.opacity = THREE.MathUtils.lerp(0.42, 0.24, u);
          windowGlowMat.opacity = THREE.MathUtils.lerp(0.50, 0.36, u);
          updateSparks(delta, elapsed, 1, 1 - u * 0.45);
        } else {
          // Phase 2 (22..100%): Smooth ease-in-out physical glide straight into the live 3D deck bay
          const uRaw = (t - poiseEnd) / (1 - poiseEnd);
          const uGlide = easeInOutCubic(uRaw);

          curWorldPos.lerpVectors(poiseWorldPos, dockTargetPos, uGlide);
          // Subtle forward clearance arc along bay normal so cassette enters cleanly behind open glass door
          bayForwardVec.set(0, 0, 1).applyQuaternion(dockTargetQuat);
          curWorldPos.addScaledVector(bayForwardVec, Math.sin(uRaw * Math.PI) * 0.08);

          curWorldQuat.slerpQuaternions(poiseWorldQuat, dockTargetQuat, uGlide);
          const s = THREE.MathUtils.lerp(heroScale * 1.015, bayScale, uGlide);
          applyWorldPoseToPivot(curWorldPos, curWorldQuat, s);

          // Fade out Act 2 floating aura, sparks, and bright front/rim lights before seating inside bay
          const fadeOut = 1 - easeOutCubic(uRaw);
          const fastFade = 1 - THREE.MathUtils.clamp(uRaw * 1.45, 0, 1);
          rimSweepLight.intensity = 1.4 * fastFade;
          frontKeyLight.intensity = 1.75 * fadeOut;
          auraMat.opacity = 0.24 * fastFade;
          updateSparks(delta, elapsed, 1, 0.55 * fastFade);

          internalGlowLight.color.copy(iceGlowColor).lerp(dockedBayWarmColor, uGlide);
          internalGlowLight.intensity = THREE.MathUtils.lerp(1.8, 0.22, uGlide);
          windowGlowMat.color.copy(iceGlowColor).lerp(dockedBayWarmColor, uGlide);
          windowGlowMat.opacity = THREE.MathUtils.lerp(0.36, 0.14, uGlide);
        }

        if (t >= 1) {
          // Seat cleanly inside 3D bay and pause still until physical PLAY key is pressed
          applyWorldPoseToPivot(dockTargetPos, dockTargetQuat, bayScale);
          isInserting = false;
          isDocked = true;
          dockedPlaying = false;
          dockedProgress = 0;
          dockedSpinFactor = 0;

          frontKeyLight.intensity = 0;
          rimSweepLight.intensity = 0;
          auraMat.opacity = 0;
          sparkMat.opacity = 0;
          auraSprite.visible = false;
          sparkPoints.visible = false;

          internalGlowLight.position.set(0, WIN_Y * bayScale, -0.14 * bayScale);
          internalGlowLight.distance = 1.4;
          internalGlowLight.color.copy(dockedBayWarmColor);
          internalGlowLight.intensity = 0.22;
          windowGlowMat.color.copy(dockedBayWarmColor);
          windowGlowMat.opacity = 0.14;

          resolvePendingInsert();
        }
        return;
      }

      // Legacy fallback when no 3D bay getter is passed
      const t = THREE.MathUtils.clamp(insertElapsed / INSERT_DURATION, 0, 1);

      const snapPhaseEnd = 0.28;
      if (t < snapPhaseEnd) {
        // Phase 1: Snap upright, micro-poise lift, crisp specular glint sweep across acrylic
        const u = easeOutCubic(t / snapPhaseEnd);
        cassettePivot.position.set(
          THREE.MathUtils.lerp(insertStartPos.x, 0, u),
          THREE.MathUtils.lerp(insertStartPos.y, 0.06, u),
          THREE.MathUtils.lerp(insertStartPos.z, 0.04, u)
        );
        cassettePivot.rotation.set(
          THREE.MathUtils.lerp(insertStartRot.x, 0.02, u),
          THREE.MathUtils.lerp(insertStartRot.y, 0, u),
          THREE.MathUtils.lerp(insertStartRot.z, 0, u)
        );
        cassetteModel.scale.setScalar(THREE.MathUtils.lerp(insertStartScale, heroScale * 1.015, u));

        // Sweeping specular glint across the smoked clearcoat face
        const glintCurve = Math.sin(u * Math.PI);
        rimSweepLight.position.set(
          THREE.MathUtils.lerp(-1.9, 1.9, u),
          THREE.MathUtils.lerp(1.15, -0.75, u),
          1.35
        );
        rimSweepLight.intensity = 1.6 + glintCurve * 4.4;
        frontKeyLight.intensity = 1.85 + glintCurve * 0.65;
        internalGlowLight.intensity = 2.5;
        auraMat.opacity = 0.42 * (1 - u * 0.25);
        windowGlowMat.opacity = 0.52 * (1 - u * 0.25);
        updateSparks(delta, elapsed, 1, 1 - u * 0.3);
      } else {
        // Phase 2: Decisive ease-in-out -> mechanical ease-in downward glide straight into lower deck
        const uRaw = (t - snapPhaseEnd) / (1 - snapPhaseEnd);
        const uSlide = easeInOutCubic(uRaw) * 0.42 + uRaw * uRaw * 0.58;
        const deckTargetY = -(heroVisH * 0.72);

        cassettePivot.position.set(
          0,
          THREE.MathUtils.lerp(0.06, deckTargetY, uSlide),
          THREE.MathUtils.lerp(0.04, -0.24, uSlide)
        );
        cassettePivot.rotation.set(
          THREE.MathUtils.lerp(0.02, 0.16, uSlide),
          0,
          0
        );
        cassetteModel.scale.setScalar(
          THREE.MathUtils.lerp(heroScale * 1.015, heroScale * 0.90, uSlide)
        );

        const fadeOut = 1 - THREE.MathUtils.clamp((uRaw - 0.55) / 0.45, 0, 1);
        rimSweepLight.position.set(1.8, -0.8, 1.2);
        rimSweepLight.intensity = 1.4 * fadeOut;
        frontKeyLight.intensity = 1.8 * fadeOut;
        internalGlowLight.intensity = 2.4 * fadeOut;
        auraMat.opacity = 0.32 * fadeOut;
        windowGlowMat.opacity = 0.40 * fadeOut;
        updateSparks(delta, elapsed, 1, 0.7 * fadeOut);
      }

      if (t >= 1) {
        isInserting = false;
        isVisible = false;
        stageRoot.visible = false;
        frontKeyLight.intensity = 0;
        internalGlowLight.intensity = 0;
        rimSweepLight.intensity = 0;
        auraMat.opacity = 0;
        windowGlowMat.opacity = 0;
        sparkMat.opacity = 0;
        resolvePendingInsert();
      }
      return;
    }

    // -----------------------------------------------------------------------
    // Smooth Rewind Progress Tracking & Physical Spring-Back on Early Release
    // -----------------------------------------------------------------------
    prevVisualProgress = visualProgress;
    if (isHolding) {
      // Snappy audio-locked tracking while thumb holds the cassette
      const followAlpha = 1 - Math.exp(-22 * delta);
      visualProgress += (targetProgress - visualProgress) * followAlpha;
    } else {
      // Smooth springy visual return toward targetProgress (0 on early release)
      const springBackAlpha = 1 - Math.exp(-8.5 * delta);
      visualProgress += (targetProgress - visualProgress) * springBackAlpha;
      if (Math.abs(targetProgress - visualProgress) < 0.001) {
        visualProgress = targetProgress;
      }
    }

    applyTapeTransfer(visualProgress);

    // -----------------------------------------------------------------------
    // Reverse Spool & Guide Roller Rotation (Counter-Clockwise / Right-to-Left)
    // -----------------------------------------------------------------------
    if (isHolding) {
      // Smoothly accelerating linear tape velocity as progress builds 0 -> 1
      const accelCurve = visualProgress * visualProgress * 0.62 + visualProgress * 0.38;
      const linearTapeSpeed = 1.32 + accelCurve * 2.38;

      // Physically authentic differential angular speed (smaller spool spins faster!)
      // Capped safely below 60Hz Nyquist limit for 6-tooth hubs (zero wagon-wheel reversal!)
      const omegaLeft = Math.min(linearTapeSpeed / currentRLeft, 18.5);
      const omegaRight = Math.min(linearTapeSpeed / currentRRight, 18.5);

      reelAngleLeft += omegaLeft * delta;
      reelAngleRight += omegaRight * delta;
      rollerAngle += Math.min(linearTapeSpeed / ROLLER_R, 26) * delta;
      coastVelocity = linearTapeSpeed * 0.45;
    } else {
      const progressDelta = visualProgress - prevVisualProgress;
      if (progressDelta < -0.0001) {
        // Released early -> physical gentle clockwise unwind-back as tape relaxes
        const backSpeed = Math.min(Math.abs(progressDelta) / Math.max(delta, 0.008), 2.8) * 1.4;
        reelAngleLeft -= (backSpeed / currentRLeft) * delta;
        reelAngleRight -= (backSpeed / currentRRight) * delta;
        rollerAngle -= (backSpeed / ROLLER_R) * delta;
        coastVelocity = 0;
      } else if (coastVelocity > 0.02) {
        // Brief tactile flywheel coast decay
        coastVelocity *= Math.exp(-9.5 * delta);
        reelAngleLeft += (coastVelocity / currentRLeft) * delta;
        reelAngleRight += (coastVelocity / currentRRight) * delta;
        rollerAngle += (coastVelocity / ROLLER_R) * delta;
      } else {
        coastVelocity = 0;
      }
    }

    leftReel.reelGroup.rotation.z = reelAngleLeft;
    rightReel.reelGroup.rotation.z = reelAngleRight;
    leftGuideRoller.rotation.z = rollerAngle;
    rightGuideRoller.rotation.z = rollerAngle;

    // -----------------------------------------------------------------------
    // Entrance Emergence vs Centered Hero Hover + Tactile Hold Press & Vibration
    // -----------------------------------------------------------------------
    let entranceFactor = 1;
    let basePosX = 0;
    let basePosY = 0;
    let basePosZ = 0;
    let baseRotX = -0.045;
    let baseRotY = 0.075;
    let baseRotZ = 0;
    let currentScale = heroScale;

    if (entranceActive) {
      entranceElapsed += delta;
      const rawT = THREE.MathUtils.clamp(entranceElapsed / ENTRANCE_DURATION, 0, 1);
      entranceFactor = easeOutCubic(rawT);

      // Gentle upward heroic arc as the cassette emerges out of the glowing gift box
      const arcLift = Math.sin(rawT * Math.PI) * 0.14;
      basePosX = THREE.MathUtils.lerp(entranceOriginLocal.x, 0, entranceFactor);
      basePosY = THREE.MathUtils.lerp(entranceOriginLocal.y, 0, entranceFactor) + arcLift;
      basePosZ = THREE.MathUtils.lerp(entranceOriginLocal.z, 0, entranceFactor);

      baseRotX = THREE.MathUtils.lerp(-0.56, -0.045, entranceFactor);
      baseRotY = THREE.MathUtils.lerp(-0.34, 0.075, entranceFactor);
      baseRotZ = THREE.MathUtils.lerp(0.08, 0, entranceFactor);
      currentScale = THREE.MathUtils.lerp(heroScale * 0.44, heroScale, entranceFactor);

      if (rawT >= 1) {
        entranceActive = false;
        entranceFactor = 1;
      }
    }

    // Damped spring for physical press-in (-0.14 units on hold, crisp spring return on release)
    const stiffness = isHolding ? 260 : 190;
    const damping = isHolding ? 24 : 18;
    const accelZ = (targetPressZ - pressZ) * stiffness - pressVelZ * damping;
    pressVelZ += accelZ * delta;
    pressZ += pressVelZ * delta;

    // Smooth tactile tilt interpolation
    const tiltAlpha = 1 - Math.exp(-15 * delta);
    holdTiltX += (holdTiltTargetX - holdTiltX) * tiltAlpha;
    holdTiltY += (holdTiltTargetY - holdTiltY) * tiltAlpha;

    // Gentle organic floating sway while idle; damped cleanly when pressed down
    const idleWeight = entranceFactor * (isHolding ? 0.18 : 1.0);
    const hoverX = Math.sin(elapsed * 0.85) * 0.022 * idleWeight;
    const hoverY = Math.sin(elapsed * 1.45) * 0.036 * idleWeight;
    const hoverRotX = Math.sin(elapsed * 1.1) * 0.032 * idleWeight;
    const hoverRotY = Math.cos(elapsed * 0.78) * 0.068 * idleWeight;
    const hoverRotZ = Math.sin(elapsed * 0.62) * 0.014 * idleWeight;

    // High-frequency mechanical motor micro-vibration while holding & rewinding
    let vibX = 0;
    let vibY = 0;
    let vibRotZ = 0;
    if (isHolding) {
      const vibAmp = (0.0024 + visualProgress * 0.0046) * heroScale;
      const vibFreq = 46 + visualProgress * 34;
      vibX = (Math.sin(elapsed * vibFreq) + 0.5 * Math.cos(elapsed * vibFreq * 1.73)) * vibAmp;
      vibY = (Math.cos(elapsed * vibFreq * 1.29) + 0.4 * Math.sin(elapsed * vibFreq * 2.11)) * vibAmp;
      vibRotZ = Math.sin(elapsed * vibFreq * 0.91) * (0.003 + visualProgress * 0.005);
    }

    // Subtle tactile pitch-in when thumb presses the cassette
    const pressPitch = (pressZ / PRESS_DEPTH) * 0.062;

    cassettePivot.position.set(
      basePosX + hoverX + vibX,
      basePosY + hoverY + vibY,
      basePosZ + pressZ
    );
    cassettePivot.rotation.set(
      baseRotX + hoverRotX + pressPitch + holdTiltX,
      baseRotY + hoverRotY + holdTiltY,
      baseRotZ + hoverRotZ + vibRotZ
    );
    cassetteModel.scale.setScalar(currentScale);

    // -----------------------------------------------------------------------
    // Intensifying Magical Rim & Window Glow + Luminous Sparks
    // (Clean neutral-cool studio lighting on jet-black smoked body; warm subtle
    //  window hint at idle shifting crisply into electric ice-blue #6AD6FF on rewind!)
    // -----------------------------------------------------------------------
    const energy = THREE.MathUtils.clamp(visualProgress, 0, 1);
    const holdBoost = isHolding ? 0.24 : 0;
    const glowMix = THREE.MathUtils.clamp(energy * 1.18 + holdBoost * 0.65, 0, 1);
    const pulse = 1 + Math.sin(elapsed * (3.0 + energy * 7.5)) * (0.04 + energy * 0.08);

    activeGlowColor.copy(idleInternalColor).lerp(iceGlowColor, glowMix);
    windowGlowColor.copy(idleWindowColor).lerp(iceGlowColor, glowMix);

    // Clean neutral-cool studio white front key light (zero olive/amber tint on black polycarbonate)
    frontKeyLight.intensity = (1.50 + energy * 0.55 + holdBoost * 0.30) * entranceFactor;

    // Tightly scoped internal window backlight behind reels
    internalGlowLight.color.copy(activeGlowColor);
    internalGlowLight.intensity =
      (0.45 + energy * 2.55 + holdBoost * 0.65) * pulse * entranceFactor;

    // Crisp cool rim light catching beveled smoked polycarbonate edges & screws
    rimSweepLight.position.set(
      1.35 + Math.cos(elapsed * 0.7) * 0.45,
      0.85 + Math.sin(elapsed * 0.9) * 0.35,
      1.15
    );
    rimSweepLight.color.copy(activeGlowColor).lerp(whiteSparkColor, 0.52);
    rimSweepLight.intensity = (0.95 + energy * 1.95 + holdBoost * 0.50) * entranceFactor;

    // Dedicated viewing-window-only backlight (subtle warm slit at idle -> electric ice-blue #6AD6FF)
    windowGlowMat.color.copy(windowGlowColor);
    windowGlowMat.opacity = (0.14 + energy * 0.42 + holdBoost * 0.14) * pulse * entranceFactor;

    // Outer volumetric energetic halo (whisper-clean cool separation at idle -> bright ice-blue on rewind)
    auraMat.color.copy(iceGlowColor);
    auraMat.opacity = (0.045 + energy * 0.42 + holdBoost * 0.14) * pulse * entranceFactor;
    const auraBreath = 1 + energy * 0.30 + Math.sin(elapsed * (2.4 + energy * 4.0)) * 0.04;
    auraSprite.scale.set(3.35 * auraBreath, 2.25 * auraBreath, 1);

    // Upward drifting luminous rewind sparks
    updateSparks(delta, elapsed, energy, entranceFactor);
  }

  /**
   * Positions the complete 3D cassette, auras, and rewind sparks squarely inside the camera
   * frustum with non-zero visibility so GPU pre-warm compiles every Act 2 pipeline & uploads
   * every texture behind the preloader curtain.
   */
  function prepareForWarmup() {
    if (isDisposed) return;
    heroDist = 3.55;
    syncStageToCamera();
    applyTapeTransfer(0.5);
    updateSparks(0.016, 0.5, 0.5, 1.0);
    cassettePivot.position.set(0, 0, 0);
    cassettePivot.rotation.set(-0.04, 0.06, 0);
    cassetteModel.scale.setScalar(heroScale);
    auraSprite.visible = true;
    sparkPoints.visible = true;
    auraMat.opacity = 0.25;
    windowGlowMat.opacity = 0.25;
    sparkMat.opacity = 0.6;
    frontKeyLight.intensity = 1.4;
    internalGlowLight.intensity = 0.9;
    rimSweepLight.intensity = 1.0;
    stageRoot.visible = true;
    stageRoot.updateMatrixWorld(true);
  }

  function restoreAfterWarmup() {
    hide();
  }

  function dispose() {
    if (isDisposed) return;
    isDisposed = true;
    resolvePendingInsert();

    if (stageRoot.parent) {
      stageRoot.parent.remove(stageRoot);
    }

    for (let i = 0; i < ownedGeometries.length; i += 1) {
      ownedGeometries[i].dispose();
    }
    ownedGeometries.length = 0;

    for (let i = 0; i < ownedMaterials.length; i += 1) {
      ownedMaterials[i].dispose();
    }
    ownedMaterials.length = 0;

    for (let i = 0; i < ownedTextures.length; i += 1) {
      ownedTextures[i].dispose();
    }
    ownedTextures.length = 0;
  }

  return {
    group: stageRoot,
    prepareForWarmup,
    restoreAfterWarmup,
    show,
    setRewindProgress,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    playInsertAnimation,
    setDockedPlayback,
    hide,
    reset,
    resize,
    update,
    dispose,
  };
}
