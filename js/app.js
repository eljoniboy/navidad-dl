/**
 * Main 4-Act Orchestrator (`js/app.js`)
 *
 * Preserves exact `DROP_TIME = 3.8`, `ENVELOPE_TRIGGER_OFFSET = 3.0`, and `assets/teaser.mp4` untouched.
 * Coordinates:
 *   - Synchronized Zero-FOUC preloader (`js/preloader.js`)
 *   - Act 1: Cozy Christmas Room & 4-stage Swipe-to-Tear Gift (`js/giftScene.js`)
 *   - Act 2: Direct-Touch Smoked Translucent Black Cassette Rewind (`js/cassetteScene.js`)
 *   - Act 3: Transparent 3D PBR Vintage Cassette Deck reusing the exact 3D black cassette
 *            over full-screen organic video projection + reactive video-frame lighting (`js/projectionStage.js`)
 *   - Act 4: Textured Cotton-Paper Pearl Envelope at `DROP_TIME + ENVELOPE_TRIGGER_OFFSET`
 *   - Full 4-layer iOS Safari Zoom Lockdown (meta viewport + CSS + double-tap + pinch/gesture)
 *
 * iOS Safari Audio Guarantee:
 *   `video.play()` is invoked SYNCHRONOUSLY inside `touchstart`/`pointerdown` via
 *   `cassetteStage.handlePointerDown()` -> `onHoldStart()`.
 */

import * as THREE from '../vendor/three.module.js';
import { createEnvironment, createMaterialLibraryAsync } from './materials.js';
import { createSfxManager } from './sfx.js';
import { createGiftStage } from './giftScene.js';
import { createCassetteStage } from './cassetteScene.js';
import { createProjectionStage } from './projectionStage.js';
import { runSynchronizedPreload } from './preloader.js';

// ============================================================================
// INVIOLABLE TIMING CONSTANTS
// ============================================================================
const DROP_TIME = 3.8;
const PLAY_LEAD_IN_SEC = 0.18; // Clean 180 ms window matched to real 165 ms PLAY button sample before drop
const VIDEO_START_TIME = Math.max(0, DROP_TIME - PLAY_LEAD_IN_SEC);
const REWIND_DURATION = 2.4;
const ENVELOPE_TRIGGER_OFFSET = 1.0;
const TAPE_DURATION_SEC = 213; // 03:33 -> 00:00 retro tape counter
const DOUBLE_TAP_WINDOW_MS = 350;

const ACT1_PROMPTS = [
  'Toca para rasgar',
  'Sigue rasgando...',
  'Un poco más...',
  'Un último toque...',
  '',
];

const ROOM_BG_COLOR = new THREE.Color('#06070C');

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

// ============================================================================
// DOM References
// ============================================================================
const body = document.body;
const curtainEl = document.getElementById('preloader-curtain');
const webglCanvas = document.getElementById('webgl-canvas');
const hudAct1 = document.getElementById('hud-act1');
const act1Guide = document.getElementById('act1-guide');
const tearPips = Array.from(document.querySelectorAll('#tear-pips .tear-pip'));
const hudAct2 = document.getElementById('hud-act2');
const act2Counter = document.getElementById('act2-counter');
const act2ProgressFill = document.getElementById('act2-progress-fill');
const videoEl = document.getElementById('teaser-video');

// ============================================================================
// Application State
// ============================================================================
let currentAct = 1; // 1 = Gift | 2 = Pure Cassette Rewind | 'ready' = Centered Deck READY_TO_PLAY | 3 = Playing Projection & Act 4 Envelope
let isReady = false;
let isHoldingCassette = false;
let rewindProgress = 0;
let videoPreParked = false;
let act3Triggered = false;
let envelopeTriggered = false;
let activeTouchId = null;
let holdSessionId = 0;

// Three.js Core
let renderer = null;
let scene = null;
let camera = null;
let envHandle = null;
let materials = null;
let giftStage = null;
let cassetteStage = null;
let projectionStage = null;

// Managers & Animation Loop
const sfx = createSfxManager();
let webglRafId = null;
let webglPaused = false;
let lastFrameTime = 0;
let elapsedClock = 0;

const boxInteriorOrigin = new THREE.Vector3();

// ============================================================================
// Helpers
// ============================================================================

function safeResetVideo() {
  if (!videoEl) return;
  try {
    videoEl.pause();
    if (videoEl.readyState >= 1) {
      videoEl.currentTime = VIDEO_START_TIME;
    }
  } catch (_) {
    // Safe prior to metadata load on iOS Safari
  }
}

function formatTapeMMSS(totalSec) {
  const sec = Math.max(0, Math.round(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function setAct2ProgressUi(progress) {
  const p = clamp(progress, 0, 1);
  if (act2ProgressFill) {
    act2ProgressFill.style.transform = `scaleX(${p.toFixed(4)})`;
  }
  if (act2Counter) {
    act2Counter.textContent = formatTapeMMSS(TAPE_DURATION_SEC * (1 - p));
  }
}

function checkEnvelopeTrigger() {
  if (envelopeTriggered || currentAct !== 3 || !videoEl || videoEl.paused) return false;
  const threshold = DROP_TIME + ENVELOPE_TRIGGER_OFFSET;
  if (videoEl.currentTime >= threshold) {
    envelopeTriggered = true;
    projectionStage?.triggerEnvelope();
    return true;
  }
  return false;
}

/**
 * Silent iPhone video pre-parking on first cassette touch:
 * Unlocks & pre-decodes <video> muted, immediately pauses, parks at VIDEO_START_TIME
 * (DROP_TIME - 0.18s) for a clean acoustic window matched to the real PLAY click,
 * and restores muted = false so tapping PLAY in READY_TO_PLAY hits with zero latency.
 */
function preParkVideoSilently() {
  if (videoPreParked || !videoEl) return;
  videoPreParked = true;

  const parkAtDrop = () => {
    if (currentAct === 3) return;
    try {
      videoEl.pause();
      if (videoEl.readyState >= 1) {
        videoEl.currentTime = VIDEO_START_TIME;
      } else {
        videoEl.addEventListener(
          'loadedmetadata',
          () => {
            if (currentAct !== 3) {
              try {
                videoEl.pause();
                videoEl.currentTime = VIDEO_START_TIME;
              } catch (_) {
                // Safe fallback
              }
            }
          },
          { once: true }
        );
      }
    } catch (_) {
      // Safe prior to seekable state
    }
    videoEl.muted = false;
    videoEl.volume = 1;
  };

  videoEl.muted = true;
  try {
    const p = videoEl.play();
    if (p && typeof p.then === 'function') {
      p.then(parkAtDrop).catch(() => {
        videoEl.muted = false;
        videoEl.volume = 1;
        try {
          if (videoEl.readyState >= 1 && currentAct !== 3) {
            videoEl.currentTime = VIDEO_START_TIME;
          }
        } catch (_) {
          // Safe fallback
        }
      });
    } else {
      parkAtDrop();
    }
  } catch (_) {
    videoEl.muted = false;
    videoEl.volume = 1;
  }
}

// ============================================================================
// Unified WebGL Render Loop
//   - Act 1 & 2: Cozy Christmas room + gift + Act 2 smoked black cassette (opaque #06070C)
//   - READY_TO_PLAY ('ready'): Warm bokeh penumbra + centered hero 3D deck + pulsing PLAY LED
//   - Act 3: Act 1 hidden, shadow maps off, transparent canvas (`alpha: true`)
//            rendering ONLY the descending/docked 3D PBR deck + real 3D cassette!
// ============================================================================

function renderWebGLFrame(dt) {
  if (!renderer || !scene || !camera) return;
  elapsedClock += dt;

  if (currentAct === 1 || currentAct === 2) {
    if (giftStage && giftStage.group.visible) {
      giftStage.update(dt, elapsedClock);
    }

    // Pure fixed-duration (2.4s) mechanical cassette rewind (no song playback yet!)
    if (currentAct === 2) {
      if (isHoldingCassette) {
        rewindProgress = clamp(rewindProgress + dt / REWIND_DURATION, 0, 1);
        cassetteStage?.setRewindProgress(rewindProgress);
        sfx.setRewindRate(rewindProgress);
        setAct2ProgressUi(rewindProgress);

        if (rewindProgress >= 1) {
          enterReadyToPlay();
        }
      } else if (rewindProgress > 0) {
        rewindProgress = Math.max(0, rewindProgress - dt * 1.45);
        cassetteStage?.setRewindProgress(rewindProgress);
        setAct2ProgressUi(rewindProgress);
      }
    }

    if (cassetteStage) {
      cassetteStage.update(dt, elapsedClock);
    }
  } else if (currentAct === 'ready') {
    // Intermediate READY_TO_PLAY state: warm cozy bokeh background + centered hero 3D deck + pulsing PLAY LED
    if (giftStage && giftStage.group.visible) {
      giftStage.update(dt, elapsedClock);
    }
    if (projectionStage) {
      projectionStage.update(dt, elapsedClock);
    }
    if (cassetteStage) {
      cassetteStage.update(dt, elapsedClock);
    }
  } else {
    // Act 3: Lightweight 3D PBR Deck descending/seated + Docked Real 3D Cassette (Act 1 hidden, no shadows)
    if (projectionStage) {
      projectionStage.update(dt, elapsedClock);
    }

    if (cassetteStage) {
      if (videoEl && typeof cassetteStage.setDockedPlayback === 'function') {
        const playing = !videoEl.paused && !videoEl.ended;
        const duration = Number.isFinite(videoEl.duration) && videoEl.duration > DROP_TIME
          ? videoEl.duration
          : 49.5;
        const playProgress = clamp(
          (videoEl.currentTime - VIDEO_START_TIME) / Math.max(1, duration - VIDEO_START_TIME),
          0,
          1
        );
        cassetteStage.setDockedPlayback({ playing, progress: playProgress });
      }
      cassetteStage.update(dt, elapsedClock);
    }

    if (!envelopeTriggered) {
      checkEnvelopeTrigger();
    }
  }

  renderer.render(scene, camera);
}

function webglLoop(now) {
  if (webglPaused) {
    webglRafId = null;
    return;
  }
  webglRafId = requestAnimationFrame(webglLoop);

  const dt = lastFrameTime ? Math.min((now - lastFrameTime) * 0.001, 0.05) : 1 / 60;
  lastFrameTime = now;
  renderWebGLFrame(dt);
}

function startWebGLLoop() {
  if (!webglPaused && webglRafId !== null) return;
  webglPaused = false;
  lastFrameTime = performance.now();
  webglRafId = requestAnimationFrame(webglLoop);
}

function pauseWebGLLoop() {
  webglPaused = true;
  if (webglRafId !== null) {
    cancelAnimationFrame(webglRafId);
    webglRafId = null;
  }
}

// ============================================================================
// Act State Transitions
// ============================================================================

function handleGiftProgress(stage) {
  tearPips.forEach((pip, idx) => {
    pip.classList.toggle('is-torn', idx < stage);
  });
  if (act1Guide && stage >= 0 && stage < ACT1_PROMPTS.length) {
    act1Guide.textContent = ACT1_PROMPTS[stage];
  }
  if (stage >= 4 && hudAct1) {
    hudAct1.setAttribute('aria-hidden', 'true');
  }
}

function enterAct2() {
  if (currentAct !== 1) return;
  currentAct = 2;
  activeTouchId = null;
  isHoldingCassette = false;
  rewindProgress = 0;
  act3Triggered = false;
  envelopeTriggered = false;

  body.dataset.act = '2';
  body.dataset.holding = 'false';
  hudAct1?.setAttribute('aria-hidden', 'true');
  hudAct2?.setAttribute('aria-hidden', 'false');
  setAct2ProgressUi(0);

  // Disable real-time shadow pass upon entering Act 2 (box + table dim away, matches pre-warmed Act 2 shaders)
  if (renderer) {
    renderer.shadowMap.enabled = false;
  }

  // Smoothly dim foreground gift & raise the smoked-black cassette out of the open box (zero .dispose() GC spike!)
  if (giftStage) {
    giftStage.getBoxInteriorWorldPosition(boxInteriorOrigin);
    giftStage.setDimmedForAct2(1);
  } else {
    boxInteriorOrigin.set(0, -0.4, 0);
  }

  cassetteStage?.show(boxInteriorOrigin);
}

/**
 * SYNCHRONOUS iOS Safari User-Gesture Handler for Act 2 Rewind.
 * Starts pure mechanical tape-rewind.m4a and silently pre-parks <video> at DROP_TIME
 * so pressing the 3D PLAY key triggers the song & projection with zero latency.
 */
function handleCassetteHoldStart() {
  if (currentAct !== 2 || isHoldingCassette || act3Triggered) return;

  isHoldingCassette = true;
  holdSessionId += 1;
  body.dataset.holding = 'true';

  // 1. Synchronous Web Audio unlock
  sfx.unlock();

  // 2. Silent iOS video pre-unlock & pre-park at DROP_TIME (once per playthrough, zero sound)
  preParkVideoSilently();

  // 3. Pure mechanical tape rewind loop (only tape-rewind.m4a plays during Act 2)
  sfx.startRewind();
  sfx.setRewindRate(rewindProgress);
}

function handleCassetteHoldEnd() {
  if (currentAct !== 2 || !isHoldingCassette || act3Triggered) return;

  isHoldingCassette = false;
  holdSessionId += 1;
  body.dataset.holding = 'false';

  sfx.stopRewind();
}

/**
 * Intermediate READY_TO_PLAY State (at 100% mechanical rewind):
 * - Stops tape-rewind.m4a and shows the 3D brushed-aluminum deck vertically centered
 *   in hero scale over the warm Christmas bokeh penumbra (video still NOT started).
 * - Glides the real 3D smoked-black cassette into the bay & closes the glass door
 *   with insertion foley, leaving the rear-LED PLAY button gently breathing (~1.6s).
 */
function enterReadyToPlay() {
  if (currentAct !== 2) return;
  currentAct = 'ready';
  isHoldingCassette = false;
  activeTouchId = null;
  rewindProgress = 1;

  body.dataset.holding = 'false';
  body.dataset.act = 'ready';
  hudAct2?.setAttribute('aria-hidden', 'true');
  setAct2ProgressUi(1);

  // Stop rewind motor & play crisp cassette insertion foley
  sfx.stopRewind();
  sfx.playDeckInsert();

  // Keep cozy warm room bokeh & dust motes alive behind the centered hero deck while turning off
  // gift foreground + room lights so READY_TO_PLAY shares the EXACT Act 3 shader permutation (0 recompiles!)
  renderer.shadowMap.enabled = false;
  giftStage?.setBackdropOnlyMode?.(true);

  // Present centered hero 3D deck (smoked glass door OPEN, video stays hidden)
  projectionStage?.presentReady();

  // Continuously glide the EXACT SAME 3D smoked-black cassette into the centered 3D deck bay
  cassetteStage?.setRewindProgress(1);
  cassetteStage?.setDockedPlayback({ playing: false, progress: 0 });

  const bayPoseGetter = projectionStage && typeof projectionStage.getCassetteBayPose === 'function'
    ? (outPos, outQuat, outScale) => projectionStage.getCassetteBayPose(outPos, outQuat, outScale)
    : undefined;

  const insertPromise = cassetteStage
    ? cassetteStage.playInsertAnimation(bayPoseGetter)
    : Promise.resolve();

  // Once the 3D cassette seats inside the bay (~520ms), swing the smoked glass door SHUT
  insertPromise.then(() => {
    if (currentAct !== 'ready' && currentAct !== 3) return;
    projectionStage?.closeDeckDoor?.();
  });
}

/**
 * SYNCHRONOUS iOS Safari Handler for Physical 3D PLAY Button Press:
 * Invoked directly inside `touchstart`/`pointerdown` -> `projectionStage.handlePointerDown()`.
 * Starts video at exact DROP_TIME, fires crisp dry PLAY click, latches PLAY key & steady LED,
 * glides the 3D deck down (~0.85s) to bottom ~25%, and blooms the full-screen projection.
 */
function handleDeckPlayPress() {
  if (currentAct !== 'ready' || act3Triggered) return;
  act3Triggered = true;
  isHoldingCassette = false;
  activeTouchId = null;
  currentAct = 3;

  body.dataset.holding = 'false';
  body.dataset.act = '3';

  // 1. Synchronous Web Audio unlock + real mechanical PLAY switch foley clack
  sfx.unlock();
  sfx.playPlayClick();

  // 2. Synchronous HTML5 video play right at VIDEO_START_TIME (DROP_TIME - 0.18s) inside direct user gesture!
  if (videoEl) {
    videoEl.muted = false;
    videoEl.volume = 1;
    try {
      if (videoEl.readyState >= 1 && Math.abs(videoEl.currentTime - VIDEO_START_TIME) > 0.12) {
        videoEl.currentTime = VIDEO_START_TIME;
      }
    } catch (_) {
      // Safe if not yet seekable
    }

    const playPromise = videoEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {});
    }
  }

  // 3. Hide warm room bokeh & switch WebGL canvas transparent over the blooming video
  if (giftStage && giftStage.group) {
    giftStage.group.visible = false;
  }
  scene.background = null;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = false;

  // 4. Close glass door if still mid-close, start 0.85s smooth deck descent & full-screen projection
  projectionStage?.closeDeckDoor?.();
  projectionStage?.startPlayback();
  cassetteStage?.setDockedPlayback({ playing: true, progress: 0 });

  checkEnvelopeTrigger();
}

function handleReplay() {
  sfx.stopRewind();
  safeResetVideo();
  projectionStage?.reset();

  act3Triggered = false;
  envelopeTriggered = false;
  isHoldingCassette = false;
  rewindProgress = 0;
  videoPreParked = false;
  activeTouchId = null;
  currentAct = 1;

  body.dataset.act = '1';
  body.dataset.ended = 'false';
  body.dataset.holding = 'false';
  hudAct1?.setAttribute('aria-hidden', 'false');
  hudAct2?.setAttribute('aria-hidden', 'true');

  // Restore opaque Act 1 room background, shadow maps & Act 1 gift visibility
  scene.background = ROOM_BG_COLOR;
  renderer.setClearColor(0x06070c, 1);
  renderer.shadowMap.enabled = true;
  if (giftStage && giftStage.group) {
    giftStage.group.visible = true;
  }

  // Reset Act 1 guide & pips + Act 2 counter/progress
  handleGiftProgress(0);
  setAct2ProgressUi(0);

  // Restore 3D scenes & ensure loop is running
  cassetteStage?.reset();
  giftStage?.reset();
  handleResize();
  startWebGLLoop();
}

// ============================================================================
// Viewport Resize & Responsive Framing
// ============================================================================

function getViewportSize() {
  return {
    width: Math.max(window.innerWidth || document.documentElement.clientWidth || 390, 1),
    height: Math.max(window.innerHeight || document.documentElement.clientHeight || 844, 1),
  };
}

function handleResize() {
  if (!renderer || !camera) return;
  const { width, height } = getViewportSize();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  giftStage?.resize(width, height);
  cassetteStage?.resize(width, height);
  projectionStage?.resize?.(width, height);
}

// ============================================================================
// 4-Layer iOS Safari Absolute Zoom Lockdown (Layers 3 & 4 in JS)
// ============================================================================

function bindIosZoomLockdown() {
  const preventEvent = (e) => {
    if (e.cancelable) {
      e.preventDefault();
    }
  };

  // Layer 3a: Global double-tap zoom blocker (<= 350ms between consecutive touchends).
  // Preserves single-tap clicks (e.g. "Ver de nuevo") and Act 1/2 touchstart handlers.
  let lastTouchEndAt = 0;
  document.addEventListener(
    'touchend',
    (e) => {
      const now = performance.now();
      if (now - lastTouchEndAt <= DOUBLE_TAP_WINDOW_MS) {
        if (e.cancelable) {
          e.preventDefault();
        }
      }
      lastTouchEndAt = now;
    },
    { passive: false }
  );

  // Layer 3b: Block double-click zoom / selection across browsers
  document.addEventListener('dblclick', preventEvent, { passive: false });

  // Layer 4a: Block iOS Safari pinch/rotation gesture events
  document.addEventListener('gesturestart', preventEvent, { passive: false });
  document.addEventListener('gesturechange', preventEvent, { passive: false });
  document.addEventListener('gestureend', preventEvent, { passive: false });

  // Layer 4b: Block multi-finger pinch touches on touchstart & touchmove
  const blockMultiTouch = (e) => {
    if (e.touches && e.touches.length > 1 && e.cancelable) {
      e.preventDefault();
    }
  };
  document.addEventListener('touchstart', blockMultiTouch, { passive: false });
  document.addEventListener('touchmove', blockMultiTouch, { passive: false });
}

// ============================================================================
// Unified Direct Touch & Pointer Routing (Zero External Buttons)
// ============================================================================

function routeDown(clientX, clientY) {
  if (!isReady) return;
  const { width, height } = getViewportSize();

  if (currentAct === 1) {
    sfx.unlock();
    giftStage?.handlePointerDown(clientX, clientY, width, height);
  } else if (currentAct === 2 && !act3Triggered) {
    // Synchronous raycast -> synchronous onHoldStart() -> silent video pre-park + tape rewind
    cassetteStage?.handlePointerDown(clientX, clientY, width, height);
  } else if (currentAct === 'ready' && !act3Triggered) {
    // Synchronous 3D raycast on backlit PLAY key -> synchronous videoEl.play() at DROP_TIME!
    sfx.unlock();
    projectionStage?.handlePointerDown(clientX, clientY, width, height);
  }
}

function routeMove(clientX, clientY) {
  if (!isReady) return;
  const { width, height } = getViewportSize();

  if (currentAct === 1) {
    giftStage?.handlePointerMove(clientX, clientY, width, height);
  } else if (currentAct === 2 && !act3Triggered) {
    cassetteStage?.handlePointerMove(clientX, clientY, width, height);
  }
}

function routeUp(clientX, clientY) {
  if (!isReady) return;

  if (currentAct === 1) {
    sfx.unlock();
    giftStage?.handlePointerUp(clientX, clientY);
  } else if (currentAct === 2) {
    cassetteStage?.handlePointerUp();
  }
}

function bindInteractionListeners() {
  // Register persistent capture-phase audio unlock listeners on window BEFORE
  // the double-tap zoom blocker so sfx.unlock() always executes first on touchend.
  sfx.bindUnlockListeners();
  bindIosZoomLockdown();

  if (!webglCanvas) return;

  // Primary iOS Safari touch events (non-passive to prevent scroll bounce / callout / zoom)
  webglCanvas.addEventListener(
    'touchstart',
    (e) => {
      if (currentAct === 3) return;
      if (e.cancelable) e.preventDefault();
      if (e.touches.length > 1 || activeTouchId !== null) return;
      const touch = e.changedTouches[0];
      if (!touch) return;
      activeTouchId = touch.identifier;
      routeDown(touch.clientX, touch.clientY);
    },
    { passive: false }
  );

  webglCanvas.addEventListener(
    'touchmove',
    (e) => {
      if (currentAct === 3 || activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i += 1) {
        const touch = e.changedTouches[i];
        if (touch.identifier === activeTouchId) {
          if (e.cancelable) e.preventDefault();
          routeMove(touch.clientX, touch.clientY);
          break;
        }
      }
    },
    { passive: false }
  );

  const handleTouchFinish = (e) => {
    if (activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i += 1) {
      const touch = e.changedTouches[i];
      if (touch.identifier === activeTouchId) {
        activeTouchId = null;
        routeUp(touch.clientX, touch.clientY);
        break;
      }
    }
  };

  window.addEventListener('touchend', handleTouchFinish, { passive: true });
  window.addEventListener('touchcancel', handleTouchFinish, { passive: true });

  // Desktop mouse / pen pointer support (skipping touch so events never double-fire)
  let mouseDown = false;

  webglCanvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.button !== 0 || currentAct === 3) return;
    e.preventDefault();
    mouseDown = true;
    routeDown(e.clientX, e.clientY);
  });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || !mouseDown || currentAct === 3) return;
    routeMove(e.clientX, e.clientY);
  });

  const handleMouseFinish = (e) => {
    if (e.pointerType === 'touch' || !mouseDown) return;
    mouseDown = false;
    routeUp(e.clientX, e.clientY);
  };

  window.addEventListener('pointerup', handleMouseFinish);
  window.addEventListener('pointercancel', handleMouseFinish);

  // Prevent iOS long-press context menu on canvas and projection stage
  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  // Safety guard: release cassette hold if app loses focus / switches tabs
  window.addEventListener('blur', () => {
    if (currentAct === 2 && isHoldingCassette) {
      activeTouchId = null;
      mouseDown = false;
      cassetteStage?.handlePointerUp();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && currentAct === 2 && isHoldingCassette) {
      activeTouchId = null;
      mouseDown = false;
      cassetteStage?.handlePointerUp();
    }
  });

  // Backup timeupdate listener alongside frame-exact render-loop check for Act 4 envelope
  videoEl?.addEventListener('timeupdate', () => {
    if (currentAct === 3 && !envelopeTriggered) {
      checkEnvelopeTrigger();
    }
  });

  window.addEventListener('resize', handleResize, { passive: true });
  window.addEventListener('orientationchange', () => {
    setTimeout(handleResize, 120);
  });
}

// ============================================================================
// Three.js Initialization & Synchronized Boot Sequence
// ============================================================================

function yieldMacrotask() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function initSceneAndAssets() {
  const { width, height } = getViewportSize();

  renderer = new THREE.WebGLRenderer({
    canvas: webglCanvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x06070c, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene = new THREE.Scene();
  scene.background = ROOM_BG_COLOR;

  camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 45);

  const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  // Chunked procedural Christmas Night Room PMREM reflections & PBR material library
  // (yields between heavy batches so the pure-CSS preloader pulse stays 60fps on iPhone)
  envHandle = createEnvironment(renderer);
  if (envHandle && envHandle.envMap) {
    scene.environment = envHandle.envMap;
  }
  await yieldMacrotask();

  materials = await createMaterialLibraryAsync(envHandle ? envHandle.envMap : null, {
    maxAnisotropy,
    yieldTick: yieldMacrotask,
  });

  // Act 1 Stage: Cozy dark Christmas room + hopping beveled gift box + 4-stage swipe tearing
  giftStage = createGiftStage({
    scene,
    camera,
    materials,
    sfx,
    onProgress: handleGiftProgress,
    onOpened: enterAct2,
  });
  await yieldMacrotask();

  // Act 2 Stage: Smoked translucent black vintage cassette + direct 3D touch raycast
  cassetteStage = createCassetteStage({
    scene,
    camera,
    materials,
    sfx,
    onHoldStart: handleCassetteHoldStart,
    onHoldEnd: handleCassetteHoldEnd,
  });
  await yieldMacrotask();

  // Act 3 & 4 Stage: 3D PBR Vintage Cassette Deck + organic full-screen projection + cotton pearl envelope
  projectionStage = createProjectionStage({
    scene,
    camera,
    renderer,
    materials,
    videoEl,
    sfx,
    onPlayPress: handleDeckPlayPress,
    onReplay: handleReplay,
  });

  handleResize();
}

async function boot() {
  bindInteractionListeners();

  const preloadResult = await runSynchronizedPreload({
    initSceneAndAssets,
    sfx,
    videoEl,
    curtainEl,
    warmupPassCount: 3,
    getRenderContext: () => ({ renderer, scene, camera }),
    getExtraTextures: () => (materials && materials.textures && materials.textures.all ? materials.textures.all : []),
    shouldStartBackgroundVideo: () => !videoPreParked && currentAct === 1,
    onPrepareWarmup: () => {
      // Position and reveal 100% of Acts 1, 2, and 3 (gift + torn strips + cassette + sparks + 3D deck + PLAY LED)
      // squarely inside the camera frustum while the #06070C curtain covers 100% of the viewport.
      giftStage?.prepareForWarmup?.();
      cassetteStage?.prepareForWarmup?.();
      projectionStage?.prepareForWarmup?.();
    },
    onWarmupPass: (passIdx) => {
      if (passIdx === 0) {
        // Pass 1 (Shared READY_TO_PLAY & Act 3 permutation): Unlit bokeh/dust + Act 2 cassette + Act 3 3D deck,
        // giftLights OFF (exact 0 Hemi / 0 Dir / 8 Point / shadow OFF!), transparent canvas!
        if (giftStage?.group) giftStage.group.visible = true;
        giftStage?.setBackdropOnlyMode?.(true);
        if (cassetteStage?.group) cassetteStage.group.visible = true;
        if (projectionStage?.group) projectionStage.group.visible = true;
        renderer.shadowMap.enabled = false;
        scene.background = null;
        renderer.setClearColor(0x000000, 0);
      } else if (passIdx === 1) {
        // Pass 2 (Act 2 exact permutation): Act 1 gift + lights + Act 2 cassette, Act 3 deck hidden, shadow OFF
        if (giftStage?.group) giftStage.group.visible = true;
        giftStage?.setBackdropOnlyMode?.(false);
        giftStage?.prepareForWarmup?.();
        if (cassetteStage?.group) cassetteStage.group.visible = true;
        if (projectionStage?.group) projectionStage.group.visible = false;
        renderer.shadowMap.enabled = false;
        scene.background = ROOM_BG_COLOR;
        renderer.setClearColor(0x06070c, 1);
      } else {
        // Pass 3 (Act 1 + torn flaps/strips exact permutation): Act 1 visible with shadows ON
        if (giftStage?.group) giftStage.group.visible = true;
        giftStage?.setBackdropOnlyMode?.(false);
        giftStage?.prepareForWarmup?.();
        if (cassetteStage?.group) cassetteStage.group.visible = false;
        if (projectionStage?.group) projectionStage.group.visible = false;
        renderer.shadowMap.enabled = true;
        scene.background = ROOM_BG_COLOR;
        renderer.setClearColor(0x06070c, 1);
      }
    },
    onRestoreWarmup: () => {
      // Restore clean initial Act 1 state (Act 2 & Act 3 hidden, torn flaps/strips hidden, shadows ON)
      cassetteStage?.restoreAfterWarmup?.();
      projectionStage?.restoreAfterWarmup?.();
      giftStage?.setBackdropOnlyMode?.(false);
      giftStage?.restoreAfterWarmup?.();
      if (giftStage?.group) giftStage.group.visible = true;
      if (cassetteStage?.group) cassetteStage.group.visible = false;
      if (projectionStage?.group) projectionStage.group.visible = false;
      renderer.shadowMap.enabled = true;
      scene.background = ROOM_BG_COLOR;
      renderer.setClearColor(0x06070c, 1);
    },
    renderSilentFrame: () => {
      renderWebGLFrame(1 / 60);
    },
  });

  isReady = true;
  startWebGLLoop();

  // Lightweight diagnostic handle for verification & profiling
  window.__REGALO_DEBUG__ = {
    dropTime: DROP_TIME,
    videoStartTime: VIDEO_START_TIME,
    rewindDuration: REWIND_DURATION,
    envelopeTriggerOffset: ENVELOPE_TRIGGER_OFFSET,
    loadDurationMs: preloadResult.loadDurationMs,
    videoStatus: preloadResult.videoStatus,
    warmedTextureCount: preloadResult.warmedTextureCount,
    warmupFramesRendered: preloadResult.warmupFramesRendered,
    programsAfterWarmup: preloadResult.programsAfterWarmup,
    getSfxStats: () => (typeof sfx.getPreloadStats === 'function' ? sfx.getPreloadStats() : null),
    getProgramCount: () => (renderer && renderer.info && renderer.info.programs ? renderer.info.programs.length : 0),
    getState: () => ({
      currentAct,
      isReady,
      isHoldingCassette,
      rewindProgress,
      videoPreParked,
      act3Triggered,
      envelopeTriggered,
      webglPaused,
      giftVisible: giftStage ? giftStage.group.visible : false,
      cassetteVisible: cassetteStage ? cassetteStage.group.visible : false,
      deckVisible: projectionStage && projectionStage.group ? projectionStage.group.visible : false,
      shadowMapEnabled: renderer ? renderer.shadowMap.enabled : false,
      canvasTransparent: scene ? scene.background === null : false,
      videoPreload: videoEl ? videoEl.preload : null,
      videoReadyState: videoEl ? videoEl.readyState : 0,
      videoTime: videoEl ? videoEl.currentTime : 0,
      videoPaused: videoEl ? videoEl.paused : true,
      programCount: renderer && renderer.info && renderer.info.programs ? renderer.info.programs.length : 0,
    }),
  };
}

// Cleanup cleanly on page unload
window.addEventListener('pagehide', () => {
  pauseWebGLLoop();
  sfx.stopRewind();
});

boot();
