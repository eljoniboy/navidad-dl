/**
 * Realistic Foley Audio Manager (Web Audio API, iOS Safari hardened)
 * Loads & plays pre-rendered physical foley assets from ./assets/sfx/*.m4a
 */

const SFX_FILES = {
  rip1: './assets/sfx/paper-rip-1.m4a',
  rip2: './assets/sfx/paper-rip-2.m4a',
  rip3: './assets/sfx/paper-rip-3.m4a',
  boxOpen: './assets/sfx/box-open.m4a',
  tapeRewind: './assets/sfx/tape-rewind.m4a',
  deckInsert: './assets/sfx/deck-insert-play.m4a',
};

const RIP_KEYS = ['rip1', 'rip2', 'rip3'];
const REWIND_TARGET_GAIN = 0.32;
const REWIND_FADE_IN_SEC = 0.07;
const REWIND_FADE_OUT_SEC = 0.09;
const FETCH_TIMEOUT_MS = 12000;
const PENDING_SFX_TTL_MS = 600;
const GLOBAL_UNLOCK_EVENTS = ['touchstart', 'pointerdown', 'touchend', 'pointerup', 'click'];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Safe cross-browser decodeAudioData (supports both Promise and legacy Safari callback API).
 * Always passes a cloned ArrayBuffer so the cached raw buffer is never detached.
 */
function decodeBufferSafe(ctx, rawArrayBuffer) {
  const copy = rawArrayBuffer.slice(0);
  return new Promise((resolve, reject) => {
    try {
      const maybePromise = ctx.decodeAudioData(
        copy,
        (decoded) => resolve(decoded),
        (err) => reject(err || new Error('decodeAudioData failed'))
      );
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Computes optimal seamless loop bounds for tape-rewind.m4a.
 * If the browser honored MP4 edit lists (iOS Safari / modern browsers), full 0..duration is seamless.
 * If a decoder left unstripped AAC priming/trailing silence (> 9ms), trims cleanly to active zero-crossings.
 */
function computeSeamlessLoopBounds(audioBuffer) {
  const sr = audioBuffer.sampleRate || 44100;
  const dur = audioBuffer.duration;
  if (!audioBuffer || audioBuffer.length < 1024) {
    return { loopStart: 0, loopEnd: dur };
  }

  const ch0 = audioBuffer.getChannelData(0);
  const len = ch0.length;
  const threshold = 0.0025;
  const primingGuardSamples = Math.round(sr * 0.009); // 9ms

  let firstActive = 0;
  while (firstActive < len && Math.abs(ch0[firstActive]) < threshold) {
    firstActive++;
  }

  let lastActive = len - 1;
  while (lastActive > firstActive && Math.abs(ch0[lastActive]) < threshold) {
    lastActive--;
  }

  const trailingSilence = len - 1 - lastActive;
  if (firstActive <= primingGuardSamples && trailingSilence <= primingGuardSamples) {
    return { loopStart: 0, loopEnd: dur };
  }

  // Decoder left priming/padding silence: snap inward to clean upward zero-crossings
  let startIdx = Math.min(len - 512, firstActive + Math.round(sr * 0.008));
  while (startIdx < len - 256 && !(ch0[startIdx] <= 0 && ch0[startIdx + 1] > 0)) {
    startIdx++;
  }

  let endIdx = Math.max(startIdx + 512, lastActive - Math.round(sr * 0.008));
  while (endIdx > startIdx + 256 && !(ch0[endIdx - 1] <= 0 && ch0[endIdx] > 0)) {
    endIdx--;
  }

  return {
    loopStart: startIdx / sr,
    loopEnd: endIdx / sr,
  };
}

export function createSfxManager() {
  let ctx = null;
  let masterGain = null;
  let unlocked = false;
  let disposed = false;
  let globalListenersBound = false;
  let pendingSfx = null; // { key, options, timestamp }

  const rawBuffers = new Map();       // key -> ArrayBuffer
  const fetchPromises = new Map();    // key -> Promise<ArrayBuffer | null>
  const decodedBuffers = new Map();   // key -> AudioBuffer
  const decodePromises = new Map();   // key -> Promise<AudioBuffer | null>
  const activeVoices = new Set();     // active one-shot AudioBufferSourceNode
  const abortControllers = new Set();

  let rewindLoopBounds = null;
  let rewindWanted = false;
  let rewindRateTarget = 0.95;
  let rewindVoice = null; // { source, gain, stopping }

  function handleGlobalUnlockGesture() {
    unlock();
  }

  function bindUnlockListeners() {
    if (disposed || globalListenersBound || typeof window === 'undefined') return;
    if (ctx && ctx.state === 'running') return;
    globalListenersBound = true;
    for (const evt of GLOBAL_UNLOCK_EVENTS) {
      window.addEventListener(evt, handleGlobalUnlockGesture, { capture: true, passive: true });
    }
  }

  function unbindUnlockListeners() {
    if (!globalListenersBound || typeof window === 'undefined') return;
    globalListenersBound = false;
    for (const evt of GLOBAL_UNLOCK_EVENTS) {
      window.removeEventListener(evt, handleGlobalUnlockGesture, { capture: true });
    }
  }

  function flushPendingSfx() {
    if (disposed || !pendingSfx || !ctx || ctx.state !== 'running') return;
    const queued = pendingSfx;
    pendingSfx = null;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - queued.timestamp <= PENDING_SFX_TTL_MS) {
      playOneShotKey(queued.key, queued.options);
    }
  }

  function handleAudioRunningConfirmed() {
    if (disposed || !ctx || ctx.state !== 'running') return;
    unlocked = true;
    unbindUnlockListeners();
    triggerDecodeAll();
    flushPendingSfx();
  }

  function ensureContext() {
    if (disposed) return null;
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.95, ctx.currentTime);
      masterGain.connect(ctx.destination);
      ctx.onstatechange = () => {
        if (disposed || !ctx) return;
        if (ctx.state === 'running') {
          handleAudioRunningConfirmed();
        } else if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
          unlocked = false;
          bindUnlockListeners();
        }
      };
    } catch {
      ctx = null;
      masterGain = null;
    }
    return ctx;
  }

  function resumeIfNeeded() {
    if (!ctx || disposed) return;
    if (ctx.state === 'running') {
      handleAudioRunningConfirmed();
      return;
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      try {
        const p = ctx.resume();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (!disposed && ctx && ctx.state === 'running') {
              handleAudioRunningConfirmed();
            }
          }).catch(() => {});
        }
      } catch {
        // Ignore resume errors outside user gesture
      }
    }
  }

  function fetchAsset(key) {
    if (disposed) return Promise.resolve(null);
    if (rawBuffers.has(key)) return Promise.resolve(rawBuffers.get(key));
    if (fetchPromises.has(key)) return fetchPromises.get(key);

    const url = SFX_FILES[key];
    if (!url) return Promise.resolve(null);

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (controller) abortControllers.add(controller);

    let timer = null;
    if (controller) {
      timer = setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }, FETCH_TIMEOUT_MS);
    }

    const promise = fetch(url, controller ? { signal: controller.signal } : undefined)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
        return res.arrayBuffer();
      })
      .then((buf) => {
        if (disposed) return null;
        rawBuffers.set(key, buf);
        // If AudioContext already exists & is unlocked/created, begin decoding immediately
        if (ctx) {
          decodeAsset(key);
        }
        return buf;
      })
      .catch(() => null)
      .finally(() => {
        if (timer !== null) clearTimeout(timer);
        if (controller) abortControllers.delete(controller);
        fetchPromises.delete(key);
      });

    fetchPromises.set(key, promise);
    return promise;
  }

  function decodeAsset(key) {
    if (disposed) return Promise.resolve(null);
    if (decodedBuffers.has(key)) return Promise.resolve(decodedBuffers.get(key));
    if (decodePromises.has(key)) return decodePromises.get(key);
    if (!ctx) return Promise.resolve(null);

    const raw = rawBuffers.get(key);
    if (!raw) {
      // Trigger fetch first, then decode once available
      const p = fetchAsset(key).then((fetched) => {
        if (!fetched || disposed || !ctx) return null;
        return decodeAsset(key);
      });
      return p;
    }

    const promise = decodeBufferSafe(ctx, raw)
      .then((audioBuffer) => {
        if (disposed || !audioBuffer) return null;
        decodedBuffers.set(key, audioBuffer);
        if (key === 'tapeRewind') {
          rewindLoopBounds = computeSeamlessLoopBounds(audioBuffer);
        }
        return audioBuffer;
      })
      .catch(() => null)
      .finally(() => {
        decodePromises.delete(key);
      });

    decodePromises.set(key, promise);
    return promise;
  }

  function triggerDecodeAll() {
    if (!ctx || disposed) return;
    for (const key of Object.keys(SFX_FILES)) {
      if (rawBuffers.has(key) && !decodedBuffers.has(key) && !decodePromises.has(key)) {
        decodeAsset(key);
      }
    }
  }

  /**
   * Async preload & parallel pre-decode of all 6 foley .m4a files.
   * On iOS Safari, AudioContext.decodeAudioData() succeeds even while AudioContext
   * is still in 'suspended' state before the first user gesture, guaranteeing 0 ms
   * decode latency on the very first swipe rip and cassette rewind.
   */
  async function preload() {
    if (disposed) return;
    const audioCtx = ensureContext();
    const keys = Object.keys(SFX_FILES);
    await Promise.allSettled(
      keys.map(async (key) => {
        const raw = await fetchAsset(key);
        if (raw && !disposed && audioCtx) {
          await decodeAsset(key);
        }
      })
    );
  }

  function getPreloadStats() {
    return {
      total: Object.keys(SFX_FILES).length,
      fetched: rawBuffers.size,
      decoded: decodedBuffers.size,
      contextState: ctx ? ctx.state : 'none',
    };
  }

  /**
   * SYNCHRONOUS iOS Safari Web Audio unlock (zero await before Web Audio calls).
   * Safe to call directly inside touchstart / pointerdown / touchend / pointerup / click.
   * Global unlock listeners are ONLY removed once `audioCtx.state === 'running'` is confirmed.
   */
  function unlock() {
    if (disposed) return;

    // iOS 17+ AudioSession playback hint (enables Web Audio even when mute switch is engaged)
    try {
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // Ignore if audioSession is read-only or unsupported
    }

    const audioCtx = ensureContext();
    if (!audioCtx) return;

    resumeIfNeeded();

    // Keep pulsing a 1-sample silent buffer on gestures until running state is actually confirmed
    if (!unlocked || audioCtx.state !== 'running') {
      try {
        const silentBuf = audioCtx.createBuffer(1, 1, 22050);
        const src = audioCtx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(audioCtx.destination);
        src.start(0);
        src.onended = () => {
          try {
            src.disconnect();
          } catch {
            // ignore
          }
        };
      } catch {
        // Retry on next gesture
      }
    }

    // Kick off decoding of any already-fetched ArrayBuffers (and fetch any missing ones)
    for (const key of Object.keys(SFX_FILES)) {
      if (!rawBuffers.has(key) && !fetchPromises.has(key)) {
        fetchAsset(key);
      }
    }
    triggerDecodeAll();

    if (audioCtx.state === 'running') {
      handleAudioRunningConfirmed();
    }
  }

  function playDecodedOneShot(audioBuffer, { gain = 1.0, playbackRate = 1.0 } = {}) {
    if (disposed || !ctx || !masterGain || !audioBuffer) return;
    resumeIfNeeded();

    try {
      const source = ctx.createBufferSource();
      const voiceGain = ctx.createGain();
      source.buffer = audioBuffer;
      source.playbackRate.setValueAtTime(playbackRate, ctx.currentTime);
      voiceGain.gain.setValueAtTime(gain, ctx.currentTime);

      source.connect(voiceGain);
      voiceGain.connect(masterGain);

      activeVoices.add(source);
      source.onended = () => {
        activeVoices.delete(source);
        try {
          source.disconnect();
          voiceGain.disconnect();
        } catch {
          // ignore
        }
      };
      source.start(ctx.currentTime);
    } catch {
      // Ignore playback error
    }
  }

  function playOneShotKey(key, options = {}) {
    if (disposed) return;
    if (!ctx) ensureContext();
    if (!ctx) return;
    resumeIfNeeded();

    const ready = decodedBuffers.get(key);
    if (ready) {
      playDecodedOneShot(ready, options);
      return;
    }

    // If still decoding right after first user gesture, play promptly once ready (within 350ms window)
    const triggeredAt = performance.now();
    decodeAsset(key).then((buf) => {
      if (disposed || !buf) return;
      if (performance.now() - triggeredAt < 350) {
        playDecodedOneShot(buf, options);
      }
    });
  }

  function queueOrPlayOneShot(key, options = {}) {
    if (disposed) return;

    if (!ctx || ctx.state !== 'running') {
      unlock();
      if (!ctx || ctx.state !== 'running') {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        pendingSfx = { key, options, timestamp: now };
        if (ctx) {
          decodeAsset(key);
        }
        return;
      }
    }

    playOneShotKey(key, options);
  }

  /**
   * Plays paper-rip-1/2/3 mapped from stageIndex (0 -> 1, 1 -> 2, 2 -> 3, cycling safely)
   * with subtle organic pitch randomization (0.96..1.05).
   * If AudioContext is not yet 'running' (e.g. first swipe mid-drag on iOS Safari),
   * queues into `pendingSfx` (600ms TTL) so it fires automatically on unlock/touchend.
   */
  function playRip(stageIndex = 0) {
    const normalized = ((Math.floor(Number(stageIndex) || 0) % RIP_KEYS.length) + RIP_KEYS.length) % RIP_KEYS.length;
    const key = RIP_KEYS[normalized];
    const pitch = 0.96 + Math.random() * 0.09; // 0.96 - 1.05
    const gain = 0.92 + Math.random() * 0.08;
    queueOrPlayOneShot(key, { gain, playbackRate: pitch });
  }

  /**
   * Plays box-open.m4a (cardboard lid slide + delicate warm ethereal shimmer).
   */
  function playBoxOpen() {
    queueOrPlayOneShot('boxOpen', { gain: 0.96, playbackRate: 1.0 });
  }

  function startRewindVoice(audioBuffer) {
    if (disposed || !ctx || !masterGain || !audioBuffer || !rewindWanted) return;
    if (rewindVoice && !rewindVoice.stopping) return; // Idempotent

    resumeIfNeeded();

    try {
      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      const gainNode = ctx.createGain();
      source.buffer = audioBuffer;
      source.loop = true;

      const bounds = rewindLoopBounds || computeSeamlessLoopBounds(audioBuffer);
      source.loopStart = bounds.loopStart;
      source.loopEnd = bounds.loopEnd;

      source.playbackRate.setValueAtTime(rewindRateTarget, now);

      gainNode.gain.setValueAtTime(0.0001, now);
      gainNode.gain.linearRampToValueAtTime(REWIND_TARGET_GAIN, now + REWIND_FADE_IN_SEC);

      source.connect(gainNode);
      gainNode.connect(masterGain);

      const voice = { source, gain: gainNode, stopping: false };
      rewindVoice = voice;

      source.onended = () => {
        if (rewindVoice === voice) {
          rewindVoice = null;
        }
        try {
          source.disconnect();
          gainNode.disconnect();
        } catch {
          // ignore
        }
      };

      // Start slightly inside loopStart if needed
      source.start(now, bounds.loopStart);
    } catch {
      // Ignore start error
    }
  }

  /**
   * Starts looping tape-rewind.m4a smoothly (~70ms gain ramp up, volume ~0.32).
   * Idempotent if already playing.
   */
  function startRewind() {
    if (disposed) return;
    if (!ctx) ensureContext();
    if (!ctx) return;
    resumeIfNeeded();

    if (rewindWanted && rewindVoice && !rewindVoice.stopping) {
      return; // Already smoothly running
    }

    // If an old voice is mid-fade-out, let it finish fading cleanly while we start fresh
    rewindWanted = true;

    const ready = decodedBuffers.get('tapeRewind');
    if (ready) {
      startRewindVoice(ready);
      return;
    }

    decodeAsset('tapeRewind').then((buf) => {
      if (disposed || !buf || !rewindWanted) return;
      startRewindVoice(buf);
    });
  }

  /**
   * Smooth playbackRate modulation (0.95 + progress * 0.30) for mechanical acceleration feel.
   */
  function setRewindRate(progress = 0) {
    const p = clamp(Number(progress) || 0, 0, 1);
    rewindRateTarget = 0.95 + p * 0.30;
    if (!ctx || !rewindVoice || rewindVoice.stopping) return;
    try {
      rewindVoice.source.playbackRate.setTargetAtTime(rewindRateTarget, ctx.currentTime, 0.04);
    } catch {
      // ignore
    }
  }

  /**
   * Smooth ~90ms fade-out and stop of the looping rewind sound.
   */
  function stopRewind() {
    rewindWanted = false;
    rewindRateTarget = 0.95;
    if (!ctx || !rewindVoice || rewindVoice.stopping) return;

    const voice = rewindVoice;
    voice.stopping = true;
    rewindVoice = null;

    try {
      const now = ctx.currentTime;
      const g = voice.gain.gain;
      const currentVal = clamp(g.value, 0.0001, 1.0);
      g.cancelScheduledValues(now);
      g.setValueAtTime(currentVal, now);
      g.linearRampToValueAtTime(0.0001, now + REWIND_FADE_OUT_SEC);
      voice.source.stop(now + REWIND_FADE_OUT_SEC + 0.015);
    } catch {
      try {
        voice.source.stop();
      } catch {
        // ignore
      }
    }
  }

  /**
   * Plays deck-insert-play.m4a (cassette slide -> damped door clack -> crisp PLAY click).
   */
  function playDeckInsert() {
    playOneShotKey('deckInsert', { gain: 0.98, playbackRate: 1.0 });
  }

  /**
   * Short, dry, tactile mechanical hardware PLAY switch click (Web Audio synthesis, <45ms).
   * Designed to feel like pressing a heavy anodized 1990s aluminum transport key without
   * ever coloring or competing with the musical drop starting simultaneously.
   */
  function playPlayClick() {
    if (disposed) return;
    unlock();
    if (!ctx || !masterGain) return;

    try {
      const now = ctx.currentTime;

      // 1. Crisp 16ms bandpass-filtered micro-switch contact snap
      const snapLen = Math.max(64, Math.floor(ctx.sampleRate * 0.018));
      const noiseBuf = ctx.createBuffer(1, snapLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < snapLen; i += 1) {
        const env = Math.exp(-i / (snapLen * 0.25));
        data[i] = (Math.random() * 2 - 1) * env;
      }

      const snapSrc = ctx.createBufferSource();
      snapSrc.buffer = noiseBuf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2650, now);
      bp.Q.setValueAtTime(2.1, now);

      const snapGain = ctx.createGain();
      snapGain.gain.setValueAtTime(0.44, now);
      snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.017);

      snapSrc.connect(bp);
      bp.connect(snapGain);
      snapGain.connect(masterGain);
      snapSrc.start(now);
      snapSrc.onended = () => {
        try {
          snapSrc.disconnect();
          bp.disconnect();
          snapGain.disconnect();
        } catch {
          // ignore
        }
      };

      // 2. Dry 34ms damped metallic switch housing thud
      const bodyOsc = ctx.createOscillator();
      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(235, now);
      bodyOsc.frequency.exponentialRampToValueAtTime(86, now + 0.032);

      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.28, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

      bodyOsc.connect(bodyGain);
      bodyGain.connect(masterGain);
      bodyOsc.start(now);
      bodyOsc.stop(now + 0.04);
      bodyOsc.onended = () => {
        try {
          bodyOsc.disconnect();
          bodyGain.disconnect();
        } catch {
          // ignore
        }
      };
    } catch {
      // Ignore synthesis error
    }
  }

  /**
   * Stops all active nodes and releases audio resources cleanly.
   */
  function dispose() {
    if (disposed) return;
    disposed = true;
    rewindWanted = false;
    pendingSfx = null;
    unbindUnlockListeners();

    for (const controller of abortControllers) {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }
    abortControllers.clear();

    if (rewindVoice) {
      try {
        rewindVoice.source.stop();
        rewindVoice.source.disconnect();
        rewindVoice.gain.disconnect();
      } catch {
        // ignore
      }
      rewindVoice = null;
    }

    for (const src of activeVoices) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    activeVoices.clear();

    if (masterGain) {
      try {
        masterGain.disconnect();
      } catch {
        // ignore
      }
      masterGain = null;
    }

    if (ctx) {
      try {
        ctx.onstatechange = null;
        const closePromise = ctx.close();
        if (closePromise && typeof closePromise.catch === 'function') {
          closePromise.catch(() => {});
        }
      } catch {
        // ignore
      }
      ctx = null;
    }

    rawBuffers.clear();
    decodedBuffers.clear();
    fetchPromises.clear();
    decodePromises.clear();
    rewindLoopBounds = null;
  }

  return {
    preload,
    getPreloadStats,
    unlock,
    bindUnlockListeners,
    unbindUnlockListeners,
    playRip,
    playBoxOpen,
    startRewind,
    setRewindRate,
    stopRewind,
    playDeckInsert,
    playPlayClick,
    dispose,
  };
}
