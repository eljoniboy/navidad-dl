/**
 * Synchronized Zero-FOUC Preloader
 *
 * Waits in parallel for:
 *   1. Three.js scene, PMREM environment & PBR material library construction
 *   2. Foley .m4a asset preloading (`sfx.preload()`)
 *   3. `assets/teaser.mp4` metadata/canplay readiness (capped at 2.5s for iOS Safari)
 *   4. Subtle font readiness (capped at 800ms so offline/slow networks never block)
 *
 * Then pre-compiles GPU shaders (`renderer.compile`), silently renders 2 full frames
 * behind the `#06070C` curtain, and releases `body.is-ready` so the 3D scene and HUD
 * appear simultaneously with zero flash or pop-in.
 */

function nextAnimationFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function waitForVideoReady(videoEl, timeoutMs = 2500) {
  if (!videoEl) return Promise.resolve('missing');
  // HAVE_FUTURE_DATA (3) or HAVE_ENOUGH_DATA (4) means canplay is already satisfied
  if (videoEl.readyState >= 3) return Promise.resolve('ready');

  return new Promise((resolve) => {
    let settled = false;
    let metadataSeen = videoEl.readyState >= 1;
    let postMetaTimer = null;

    const finish = (reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      clearTimeout(postMetaTimer);
      videoEl.removeEventListener('loadedmetadata', onMeta);
      videoEl.removeEventListener('loadeddata', onData);
      videoEl.removeEventListener('canplay', onCanPlay);
      videoEl.removeEventListener('error', onError);
      resolve(reason);
    };

    const onCanPlay = () => finish('canplay');
    const onData = () => {
      // On desktop/fast mobile, loadeddata is immediately followed by canplay;
      // on iOS Safari cellular, give a tiny grace window for canplay, then release cleanly.
      metadataSeen = true;
      clearTimeout(postMetaTimer);
      postMetaTimer = setTimeout(() => finish('loadeddata'), 180);
    };
    const onMeta = () => {
      metadataSeen = true;
      // If iOS Safari stalls after metadata awaiting user gesture, release gracefully after 650ms
      clearTimeout(postMetaTimer);
      postMetaTimer = setTimeout(() => finish('loadedmetadata'), 650);
    };
    const onError = () => finish('error');

    const hardTimer = setTimeout(() => {
      finish(metadataSeen ? 'metadata-timeout' : 'timeout');
    }, timeoutMs);

    videoEl.addEventListener('loadedmetadata', onMeta, { passive: true });
    videoEl.addEventListener('loadeddata', onData, { passive: true });
    videoEl.addEventListener('canplay', onCanPlay, { passive: true });
    videoEl.addEventListener('error', onError, { passive: true });

    try {
      if (videoEl.readyState === 0 && videoEl.networkState === 0) {
        videoEl.load();
      }
    } catch (_) {
      // Safe on strict mobile browsers
    }
  });
}

function waitForFonts(timeoutMs = 800) {
  if (typeof document === 'undefined' || !document.fonts || !document.fonts.ready) {
    return Promise.resolve();
  }
  return Promise.race([
    document.fonts.ready.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

/**
 * Executes the full synchronized preloading sequence and reveals the stage only
 * after shaders are compiled and 2 silent WebGL frames have been drawn.
 */
export async function runSynchronizedPreload({
  initSceneAndAssets,
  sfx,
  videoEl,
  getRenderContext,
  renderSilentFrame,
  onBeforeCompile,
  onAfterCompile,
  curtainEl,
  videoTimeoutMs = 2500,
}) {
  const startedAt = performance.now();

  const [, , videoStatus] = await Promise.all([
    Promise.resolve().then(() => initSceneAndAssets?.()),
    sfx && typeof sfx.preload === 'function' ? sfx.preload().catch(() => {}) : Promise.resolve(),
    waitForVideoReady(videoEl, videoTimeoutMs),
    waitForFonts(800),
  ]);

  // Compile all GPU shaders (including Act 2 cassette materials if briefly exposed via hook)
  const ctx = typeof getRenderContext === 'function' ? getRenderContext() : null;
  if (ctx && ctx.renderer && ctx.scene && ctx.camera) {
    try {
      onBeforeCompile?.();
      ctx.renderer.compile(ctx.scene, ctx.camera);
    } catch (_) {
      // Non-fatal fallback; renderer will compile on first draw
    } finally {
      onAfterCompile?.();
    }
  }

  // Render 2 full frames silently behind the #06070C curtain so GPU buffers & textures are hot
  await nextAnimationFrame();
  renderSilentFrame?.();
  await nextAnimationFrame();
  renderSilentFrame?.();

  // Release the curtain and reveal Act 1 3D stage + HUD at the exact same instant
  document.body.classList.add('is-ready');
  if (curtainEl) {
    curtainEl.setAttribute('aria-hidden', 'true');
  }

  const loadDurationMs = Math.round(performance.now() - startedAt);
  return { loadDurationMs, videoStatus };
}
