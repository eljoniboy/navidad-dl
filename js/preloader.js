/**
 * Synchronized Zero-FOUC Preloader & Mandatory Full-GPU Pre-Warm
 *
 * Cold-Start Architecture:
 *   1. Constructs 100% of geometries, materials, and textures for ALL acts behind `#06070C`
 *      using chunked async init so the pure-CSS curtain pulse animates smoothly.
 *   2. Fetches AND pre-decodes all 6 `assets/sfx/*.m4a` foley files in parallel (works on
 *      iOS Safari even while AudioContext is 'suspended' -> 0 ms decode latency on first rip).
 *   3. NEVER blocks Act 1 on the 11 MB `assets/teaser.mp4` video! Once Act 1 is revealed,
 *      triggers deferred background download (`video.preload = 'auto'`, single `video.load()`).
 *   4. Performs a real multi-frame GPU warm-up behind the curtain:
 *      - Calls `renderer.initTexture(tex)` on EVERY texture (maps, normalMaps, roughnessMaps,
 *        alphaMaps, emissiveMaps, ShaderMaterial uniforms, and `scene.environment`).
 *      - Exposes Acts 1, 2, and 3 inside the camera frustum with `frustumCulled = false`.
 *      - Runs `renderer.compile(scene, camera)` + renders 3+ real full frames separated by
 *        `requestAnimationFrame` across all active scene/light/shadow permutations so iOS Safari
 *        / Metal finalizes 100% of GPU pipelines and uploads 100% of textures to VRAM.
 *      - Restores Act 1 initial state & original `frustumCulled`, renders 1 clean Act 1 frame,
 *        and ONLY THEN fades out the curtain.
 */

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'emissiveMap',
  'aoMap',
  'bumpMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularMap',
  'specularColorMap',
  'specularIntensityMap',
  'lightMap',
  'displacementMap',
  'envMap',
];

function nextAnimationFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function waitForFonts(timeoutMs = 450) {
  if (typeof document === 'undefined' || !document.fonts || !document.fonts.ready) {
    return Promise.resolve();
  }
  return Promise.race([
    document.fonts.ready.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

function collectMaterialTextures(mat, outSet) {
  if (!mat) return;
  for (let i = 0; i < TEXTURE_SLOTS.length; i += 1) {
    const tex = mat[TEXTURE_SLOTS[i]];
    if (tex && tex.isTexture) {
      outSet.add(tex);
    }
  }
  if (mat.uniforms) {
    const keys = Object.keys(mat.uniforms);
    for (let i = 0; i < keys.length; i += 1) {
      const u = mat.uniforms[keys[i]];
      if (u && u.value && u.value.isTexture) {
        outSet.add(u.value);
      }
    }
  }
}

/**
 * Forces immediate WebGL texture allocation & upload for every texture across the entire
 * 4-act scene graph plus `scene.environment` and any shared library textures.
 */
function initAllSceneTextures(renderer, scene, extraTextures) {
  if (!renderer || typeof renderer.initTexture !== 'function') return 0;
  const uniqueTextures = new Set();

  if (scene) {
    if (scene.environment && scene.environment.isTexture) {
      uniqueTextures.add(scene.environment);
    }
    if (scene.background && scene.background.isTexture) {
      uniqueTextures.add(scene.background);
    }
    scene.traverse((obj) => {
      if (!obj || !obj.material) return;
      if (Array.isArray(obj.material)) {
        for (let i = 0; i < obj.material.length; i += 1) {
          collectMaterialTextures(obj.material[i], uniqueTextures);
        }
      } else {
        collectMaterialTextures(obj.material, uniqueTextures);
      }
    });
  }

  if (Array.isArray(extraTextures)) {
    for (let i = 0; i < extraTextures.length; i += 1) {
      const tex = extraTextures[i];
      if (tex && tex.isTexture) {
        uniqueTextures.add(tex);
      }
    }
  }

  let initialized = 0;
  for (const tex of uniqueTextures) {
    try {
      renderer.initTexture(tex);
      initialized += 1;
    } catch (_) {
      // Non-fatal fallback; texture will still upload during warmup render passes
    }
  }
  return initialized;
}

/**
 * Executes the full synchronized preloading + GPU pre-warm sequence and reveals Act 1
 * only after 100% of textures, geometries, and shaders across Acts 1, 2, and 3 are hot.
 */
export async function runSynchronizedPreload({
  initSceneAndAssets,
  sfx,
  videoEl,
  getRenderContext,
  getExtraTextures,
  onPrepareWarmup,
  onWarmupPass,
  onRestoreWarmup,
  warmupPassCount = 4,
  renderSilentFrame,
  shouldStartBackgroundVideo,
  curtainEl,
}) {
  const startedAt = performance.now();

  // Parallel cold boot: 3D scene/PBR construction + 6x .m4a fetch & decode + capped fonts
  // Deliberately does NOT wait on the 11 MB teaser video!
  await Promise.all([
    Promise.resolve().then(() => initSceneAndAssets?.()),
    sfx && typeof sfx.preload === 'function' ? sfx.preload().catch(() => {}) : Promise.resolve(),
    waitForFonts(450),
  ]);

  let warmedTextureCount = 0;
  let warmupFramesRendered = 0;
  let programsAfterWarmup = 0;

  const ctx = typeof getRenderContext === 'function' ? getRenderContext() : null;
  if (ctx && ctx.renderer && ctx.scene && ctx.camera) {
    const { renderer, scene, camera } = ctx;

    // 1. Force-initialize ALL textures across Acts 1, 2, 3 and scene.environment in VRAM
    const extraTextures = typeof getExtraTextures === 'function' ? getExtraTextures() : null;
    warmedTextureCount = initAllSceneTextures(renderer, scene, extraTextures);

    // 2. Disable frustum culling across all renderables & expose Acts 1, 2, 3 inside frustum
    const savedFrustumCulled = [];
    scene.traverse((obj) => {
      if (obj && (obj.isMesh || obj.isPoints || obj.isSprite || obj.isLine)) {
        savedFrustumCulled.push([obj, obj.frustumCulled]);
        obj.frustumCulled = false;
      }
    });

    try {
      onPrepareWarmup?.();

      // 3. Compile & draw real full GPU frames separated by requestAnimationFrame
      //    so iOS Safari / Metal finalizes every pipeline & uploads every buffer/texture.
      const totalPasses = Math.max(3, Number(warmupPassCount) || 3);
      for (let passIdx = 0; passIdx < totalPasses; passIdx += 1) {
        await nextAnimationFrame();
        onWarmupPass?.(passIdx);
        try {
          renderer.compile(scene, camera);
        } catch (_) {
          // Non-fatal; render() will compile
        }
        renderer.render(scene, camera);
        warmupFramesRendered += 1;
      }
    } finally {
      // 4. Restore exact original frustumCulled flags & clean Act 1 initial scene state
      for (let i = 0; i < savedFrustumCulled.length; i += 1) {
        savedFrustumCulled[i][0].frustumCulled = savedFrustumCulled[i][1];
      }
      onRestoreWarmup?.();
    }

    // 5. Render 1 completely clean Act 1 frame behind the curtain before fading it out
    await nextAnimationFrame();
    try {
      renderer.compile(scene, camera);
    } catch (_) {
      // Non-fatal
    }
    renderSilentFrame?.();

    programsAfterWarmup =
      renderer.info && Array.isArray(renderer.info.programs) ? renderer.info.programs.length : 0;
  } else {
    await nextAnimationFrame();
    renderSilentFrame?.();
  }

  // Reveal Act 1 3D stage + HUD cleanly at the exact same instant
  document.body.classList.add('is-ready');
  if (curtainEl) {
    curtainEl.setAttribute('aria-hidden', 'true');
  }

  // Kick off silent background download of the 11 MB teaser video ONCE right after Act 1 appears
  let videoStatus = 'deferred-background';
  if (videoEl) {
    if (videoEl.readyState >= 3) {
      videoStatus = 'already-ready';
    } else {
      let bgLoadTriggered = false;
      requestAnimationFrame(() => {
        if (bgLoadTriggered) return;
        if (typeof shouldStartBackgroundVideo === 'function' && !shouldStartBackgroundVideo()) {
          return;
        }
        if (videoEl.readyState < 3 && videoEl.paused) {
          bgLoadTriggered = true;
          videoEl.preload = 'auto';
          try {
            videoEl.load();
          } catch (_) {
            // Safe on strict mobile browsers
          }
        }
      });
    }
  } else {
    videoStatus = 'missing';
  }

  const loadDurationMs = Math.round(performance.now() - startedAt);
  return {
    loadDurationMs,
    videoStatus,
    warmedTextureCount,
    warmupFramesRendered,
    programsAfterWarmup,
  };
}
