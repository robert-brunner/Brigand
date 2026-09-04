// ============================================================
// BRIGAND lottieEngine.js
// Single source of truth for video -> frame-baked Lottie JSON.
// Mirrors the structure LottieFiles' paid converter produces:
// one WebP asset per frame, one 1-frame image layer per asset.
// ============================================================

/**
 * Extract frames from a video file.
 * @param {File} file - the video file (mp4/webm)
 * @param {Object} opts
 * @param {number} opts.fps        - target frames per second
 * @param {number} opts.scale      - 0.25..1 output resolution scale
 * @param {number} opts.quality    - 0.1..1 WebP quality
 * @param {number} opts.startTime  - seconds, trim start
 * @param {number} opts.endTime    - seconds, trim end (0 = full duration)
 * @param {function} opts.onProgress - (done, total) => void
 * @param {function} opts.shouldCancel - () => bool
 * @returns {Promise<{frames: string[], width: number, height: number, fps: number, meta: object}>}
 */
export async function extractFrames(file, opts) {
  const {
    fps = 25,
    scale = 1,
    quality = 0.8,
    startTime = 0,
    endTime = 0,
    onProgress = () => {},
    shouldCancel = () => false,
  } = opts;

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  await new Promise((res, rej) => {
    video.onloadedmetadata = res;
    video.onerror = () => rej(new Error('Could not read this video. Try MP4 (H.264) or WebM.'));
  });

  const duration = video.duration;
  const start = Math.max(0, Math.min(startTime, duration));
  const end = endTime > 0 ? Math.min(endTime, duration) : duration;
  const span = Math.max(0.04, end - start);

  const outW = Math.max(2, Math.round(video.videoWidth * scale / 2) * 2);
  const outH = Math.max(2, Math.round(video.videoHeight * scale / 2) * 2);

  const totalFrames = Math.max(1, Math.round(span * fps));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: false, alpha: true });

  const frames = [];

  for (let i = 0; i < totalFrames; i++) {
    if (shouldCancel()) {
      URL.revokeObjectURL(url);
      throw new Error('CANCELLED');
    }
    const t = start + (i / fps);
    await seekTo(video, Math.min(t, duration - 0.001));
    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(video, 0, 0, outW, outH);
    const dataUrl = canvas.toDataURL('image/webp', quality);
    frames.push(dataUrl);
    onProgress(i + 1, totalFrames);
  }

  URL.revokeObjectURL(url);

  return {
    frames,
    width: outW,
    height: outH,
    fps,
    meta: {
      sourceWidth: video.videoWidth,
      sourceHeight: video.videoHeight,
      sourceDuration: duration,
      trimStart: start,
      trimEnd: end,
    },
  };
}

function seekTo(video, time) {
  return new Promise((res) => {
    const done = () => {
      video.removeEventListener('seeked', done);
      // one rAF so the frame is actually painted before we draw it
      requestAnimationFrame(() => res());
    };
    video.addEventListener('seeked', done);
    video.currentTime = time;
  });
}

/**
 * Build a frame-baked Lottie JSON from extracted frames.
 * Structure identical to LottieFiles converter output:
 * assets[] of embedded WebP + one image layer per frame with ip/op = i..i+1.
 * @param {string[]} frames - array of data URLs, optionally with nulls (deleted frames get skipped)
 */
export function buildLottie({ frames, width, height, fps, name = 'brigand' }) {
  const kept = frames.filter(Boolean);
  const assets = kept.map((dataUrl, i) => ({
    id: `image_${i}`,
    w: width,
    h: height,
    u: '',
    p: dataUrl,
    e: 1,
  }));

  const layers = kept.map((_, i) => ({
    ddd: 0,
    ind: i,
    ty: 2,
    nm: `frame_${i}`,
    cl: 'webp',
    refId: `image_${i}`,
    sr: 1,
    ks: {
      o: { a: 0, k: 100, ix: 11 },
      r: { a: 0, k: 0, ix: 10 },
      p: { a: 0, k: [width / 2, height / 2, 0], ix: 2, l: 2 },
      a: { a: 0, k: [width / 2, height / 2, 0], ix: 1, l: 2 },
      s: { a: 0, k: [100, 100, 100], ix: 6, l: 2 },
    },
    ao: 0,
    ip: i,
    op: i + 1,
    st: 0,
    bm: 0,
  }));

  return {
    v: '5.7.6',
    fr: fps,
    ip: 0,
    op: kept.length,
    w: width,
    h: height,
    nm: name,
    ddd: 0,
    assets,
    layers,
    markers: [],
  };
}

/** Byte size of the lottie JSON (minified vs pretty). */
export function lottieSize(lottieObj, minify = true) {
  const str = minify ? JSON.stringify(lottieObj) : JSON.stringify(lottieObj, null, 2);
  return new Blob([str]).size;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Rough size estimate BEFORE conversion, from settings alone.
 * Empirical: a webp frame at quality q, w*h px, base64-inflated (x1.37),
 * lands near w*h * q * 0.14 bytes for typical UI animation content.
 */
export function estimateSize({ srcW, srcH, duration, fps, scale, quality }) {
  if (!srcW || !srcH || !duration) return 0;
  const w = srcW * scale;
  const h = srcH * scale;
  const frames = Math.max(1, Math.round(duration * fps));
  const perFrame = w * h * quality * 0.14 * 1.37;
  return Math.round(frames * perFrame);
}

/**
 * Extract and re-encode frames from an existing frame-baked Lottie JSON.
 * Pulls the base64 assets out, runs each through canvas at new quality/scale,
 * returns the same shape as extractFrames() so the rest of the pipeline is identical.
 * @param {object} lottieData  - parsed Lottie JSON object
 * @param {object} opts
 * @param {number} opts.scale        - 0.25..1 output resolution scale
 * @param {number} opts.quality      - 0.1..1 WebP quality
 * @param {number} opts.fpsReduction - keep every Nth frame (1 = keep all, 2 = halve fps, etc.)
 * @param {function} opts.onProgress - (done, total) => void
 * @param {function} opts.shouldCancel - () => bool
 */
export async function extractLottieFrames(lottieData, opts) {
  const {
    scale = 1,
    quality = 0.8,
    fpsReduction = 1,
    onProgress = () => {},
    shouldCancel = () => false,
  } = opts;

  const assets = (lottieData.assets || []).filter(a => a.p && a.e === 1);

  if (assets.length === 0) {
    throw new Error('No embedded frames found. This Lottie may use external assets or vector layers — Brigand can only optimise frame-baked files.');
  }

  const srcW = lottieData.w || assets[0].w || 512;
  const srcH = lottieData.h || assets[0].h || 512;
  const outW = Math.max(2, Math.round(srcW * scale / 2) * 2);
  const outH = Math.max(2, Math.round(srcH * scale / 2) * 2);

  const canvas = document.createElement('canvas');
  canvas.width  = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: false, alpha: true });

  // apply fpsReduction — keep every Nth asset
  const kept = assets.filter((_, i) => i % fpsReduction === 0);
  const frames = [];

  for (let i = 0; i < kept.length; i++) {
    if (shouldCancel()) throw new Error('CANCELLED');

    const dataUrl = kept[i].p;

    await new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);
        frames.push(canvas.toDataURL('image/webp', quality));
        res();
      };
      img.onerror = () => rej(new Error(`Frame ${i} could not be decoded`));
      img.src = dataUrl;
    });

    onProgress(i + 1, kept.length);
  }

  const effectiveFps = Math.max(1, Math.round((lottieData.fr || 25) / fpsReduction));

  return {
    frames,
    width:  outW,
    height: outH,
    fps:    effectiveFps,
    meta: {
      sourceWidth:   srcW,
      sourceHeight:  srcH,
      sourceDuration: (lottieData.op - lottieData.ip) / (lottieData.fr || 25),
      trimStart: 0,
      trimEnd:   (lottieData.op - lottieData.ip) / (lottieData.fr || 25),
      originalFrameCount: assets.length,
      keptFrameCount:     kept.length,
    },
  };
}

export function downloadJSON(lottieObj, filename = 'brigand.json', minify = true) {
  const str = minify ? JSON.stringify(lottieObj) : JSON.stringify(lottieObj, null, 2);
  const blob = new Blob([str], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export const REACT_SNIPPET = (file = 'brigand.json') => `import { Player } from '@lottiefiles/react-lottie-player';

<Player
  autoplay
  loop
  src="./${file}"
  style={{ width: 300, height: 300 }}
/>`;

export const HTML_SNIPPET = (file = 'brigand.json') => `<script src="https://unpkg.com/@lottiefiles/lottie-player@latest/dist/lottie-player.js"><\/script>

<lottie-player
  src="./${file}"
  autoplay
  loop
  style="width: 300px; height: 300px;">
</lottie-player>`;