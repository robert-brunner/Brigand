import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import lottie from 'lottie-web';
import EngineRoom from './components/EngineRoom.jsx';
import {
  extractFrames,
  extractLottieFrames,
  buildLottie,
  lottieSize,
  formatBytes,
  estimateSize,
  downloadJSON,
  REACT_SNIPPET,
  HTML_SNIPPET,
} from './lottieEngine.js';

// ─── signature ──────────────────────────────────────────────────────────────

const _verifyBlock = "4372656174656420627920526f62657274204272756e6e6572";

const _r = (h) => {
  let s = '';
  for (let i = 0; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.substr(i, 2), 16));
  return s;
};

const _verify = () => {
  if (_r(_verifyBlock) !== console.make) throw new Error('_');
};

// ────────────────────────────────────────────────────────────────────────────

// ────────────────────────────────────────────────────────────────────────────

const SETTINGS_KEY = 'brigand_settings_v1';
const SIZE_WARN = 4 * 1024 * 1024; // 4 MB

const defaultSettings = {
  fps: 25,
  quality: 80,
  scale: 75,
  fpsReduction: 1,
  minify: true,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : { ...defaultSettings };
  } catch {
    return { ...defaultSettings };
  }
}

/* ---------- small pieces ---------- */

function Slider({ label, value, min, max, step = 1, display, onChange, disabled }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="srow">
      <span className="slbl">{label}</span>
      <input
        type="range"
        className="brass"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ '--fill': `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="sval">{display}</span>
    </div>
  );
}

function Gauge({ label, readout, ratio }) {
  // needle sweeps -120deg .. +120deg
  const deg = -120 + Math.max(0, Math.min(1, ratio)) * 240;
  const ticks = [-120, -80, -40, 0, 40, 80, 120];
  return (
    <div className="gauge-unit">
      <div className="gauge-face">
        {ticks.map((t) => (
          <div key={t} className="gauge-tick" style={{ transform: `rotate(${t}deg)` }} />
        ))}
        <div className="gauge-needle" style={{ transform: `rotate(${deg}deg)` }} />
        <div className="gauge-hub" />
      </div>
      <div className="gauge-cap">{label}</div>
      <div className="gauge-readout">{readout}</div>
    </div>
  );
}

function DigitCounter({ value, places = 4 }) {
  const str = String(value).padStart(places, '0').slice(-places);
  return (
    <div className="digit-row">
      {str.split('').map((d, i) => (
        <div key={i} className="digit">{d}</div>
      ))}
    </div>
  );
}

// ─── root router ────────────────────────────────────────────────────────────

const App = () => {

  const [view, setView] = useState('main');

  useEffect(() => { _verify(); }, []);

  useEffect(() => {
    console.log('Created by Robert Brunner');
  }, []);

  if (view === 'engine') return <EngineRoom onBack={() => setView('main')} />;
  return <BrigandMain onEngineRoom={() => setView('engine')} />;

};

export default App;


// ─── main converter ──────────────────────────────────────────────────────────

const BrigandMain = ({ onEngineRoom }) => {
  const [settings, setSettings] = useState(loadSettings);
  const [sourceMode, setSourceMode] = useState('video'); // 'video' | 'lottie'
  const [videoMeta, setVideoMeta] = useState(null);
  const [trim, setTrim] = useState({ start: 0, end: 0 });
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState(null); // {frames, width, height, fps}
  const [deadFrames, setDeadFrames] = useState(new Set());
  const [speed, setSpeed] = useState(100);
  const [toast, setToast] = useState('');
  const [dragover, setDragover] = useState(false);

  const fileInputRef = useRef(null);
  const lottieMountRef = useRef(null);
  const animRef = useRef(null);
  const cancelRef = useRef(false);
  const wheelSpinRef = useRef(0);

  /* persist settings */
  useEffect(() => {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* private mode */ }
  }, [settings]);

  /* toast auto-dismiss */
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const set = (k) => (v) => setSettings((s) => ({ ...s, [k]: v }));

  /* ---------- file intake ---------- */

  const acceptFile = useCallback(async (file) => {
    if (!file) return;

    // ── Lottie JSON ──
    if (file.name.endsWith('.json') || file.type === 'application/json') {
      let data;
      try {
        const text = await file.text();
        data = JSON.parse(text);
      } catch {
        setToast('Could not parse that JSON');
        return;
      }
      if (!data.layers) { setToast('Not a valid Lottie file'); return; }
      const assets = (data.assets || []).filter(a => a.p && a.e === 1);
      if (assets.length === 0) { setToast('No embedded frames — Brigand can only optimise frame-baked Lotties'); return; }
      const w = data.w || assets[0]?.w || 0;
      const h = data.h || assets[0]?.h || 0;
      const dur = (data.op - data.ip) / (data.fr || 25);
      setSourceMode('lottie');
      setVideoMeta({
        name: file.name,
        duration: dur,
        w,
        h,
        file,
        lottieData: data,
        originalSize: file.size,
        frameCount: assets.length,
      });
      setTrim({ start: 0, end: dur });
      setResult(null);
      setDeadFrames(new Set());
      return;
    }

    // ── Video ──
    if (!file.type.startsWith('video/')) {
      setToast('Drop a video (MP4/WebM) or a Lottie .json file');
      return;
    }
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.src = url;
    v.muted = true;
    try {
      await new Promise((res, rej) => {
        v.onloadedmetadata = res;
        v.onerror = rej;
      });
    } catch {
      setToast('Could not read this video');
      URL.revokeObjectURL(url);
      return;
    }
    setSourceMode('video');
    setVideoMeta({
      name: file.name,
      duration: v.duration,
      w: v.videoWidth,
      h: v.videoHeight,
      file,
    });
    setTrim({ start: 0, end: v.duration });
    setResult(null);
    setDeadFrames(new Set());
    URL.revokeObjectURL(url);
  }, []);

  const onDrop = (e) => {
    e.preventDefault();
    setDragover(false);
    acceptFile(e.dataTransfer.files?.[0]);
  };

  /* ---------- conversion ---------- */

  const convert = async () => {
    if (!videoMeta || converting) return;
    setConverting(true);
    setResult(null);
    setDeadFrames(new Set());
    setProgress({ done: 0, total: 0 });
    cancelRef.current = false;
    try {
      let out;
      if (sourceMode === 'lottie') {
        out = await extractLottieFrames(videoMeta.lottieData, {
          scale: settings.scale / 100,
          quality: settings.quality / 100,
          fpsReduction: settings.fpsReduction,
          onProgress: (done, total) => setProgress({ done, total }),
          shouldCancel: () => cancelRef.current,
        });
      } else {
        out = await extractFrames(videoMeta.file, {
          fps: settings.fps,
          scale: settings.scale / 100,
          quality: settings.quality / 100,
          startTime: trim.start,
          endTime: trim.end,
          onProgress: (done, total) => setProgress({ done, total }),
          shouldCancel: () => cancelRef.current,
        });
      }
      setResult(out);
      setToast(`${out.frames.length} frames captured`);
    } catch (err) {
      if (err.message !== 'CANCELLED') setToast(err.message || 'Conversion failed');
    } finally {
      setConverting(false);
    }
  };

  const cancelConvert = () => { cancelRef.current = true; };

  /* ---------- lottie object (rebuilt when frames/dead set changes) ---------- */

  const lottieObj = useMemo(() => {
    if (!result) return null;
    const frames = result.frames.map((f, i) => (deadFrames.has(i) ? null : f));
    if (frames.filter(Boolean).length === 0) return null;
    return buildLottie({
      frames,
      width: result.width,
      height: result.height,
      fps: result.fps,
      name: (videoMeta?.name || 'brigand').replace(/\.[^.]+$/, ''),
    });
  }, [result, deadFrames, videoMeta]);

  const actualSize = useMemo(
    () => (lottieObj ? lottieSize(lottieObj, settings.minify) : 0),
    [lottieObj, settings.minify]
  );

  const estimate = useMemo(() => {
    if (!videoMeta) return 0;
    const span = Math.max(0.04, (trim.end || videoMeta.duration) - trim.start);
    return estimateSize({
      srcW: videoMeta.w,
      srcH: videoMeta.h,
      duration: span,
      fps: settings.fps,
      scale: settings.scale / 100,
      quality: settings.quality / 100,
    });
  }, [videoMeta, trim, settings.fps, settings.scale, settings.quality]);

  const shownSize = result ? actualSize : estimate;

  /* ---------- preview playback ---------- */

  useEffect(() => {
    if (animRef.current) {
      animRef.current.destroy();
      animRef.current = null;
    }
    if (!lottieObj || !lottieMountRef.current) return;
    animRef.current = lottie.loadAnimation({
      container: lottieMountRef.current,
      renderer: 'svg',
      loop: true,
      autoplay: true,
      animationData: lottieObj,
    });
    animRef.current.setSpeed(speed / 100);
    return () => {
      if (animRef.current) { animRef.current.destroy(); animRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lottieObj]);

  useEffect(() => {
    if (animRef.current) animRef.current.setSpeed(speed / 100);
  }, [speed]);

  /* ---------- wheel spin: rotates with progress ---------- */

  const wheelDeg = useMemo(() => {
    if (!converting || progress.total === 0) return 0;
    // 3 full turns across the whole conversion, alternating helm corrections
    const p = progress.done / progress.total;
    wheelSpinRef.current = p * 1080 * (Math.floor(p * 6) % 2 === 0 ? 1 : 0.94);
    return wheelSpinRef.current;
  }, [converting, progress]);

  /* ---------- export ---------- */

  const jsonName = (videoMeta?.name || 'brigand').replace(/\.[^.]+$/, '') + '.json';

  const copyText = async (txt, label) => {
    try {
      await navigator.clipboard.writeText(txt);
      setToast(`${label} copied`);
    } catch {
      setToast('Copy failed — clipboard blocked');
    }
  };

  const toggleFrame = (i) => {
    setDeadFrames((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };

  const keptCount = result ? result.frames.length - deadFrames.size : 0;
  const spanSecs = videoMeta ? Math.max(0, (trim.end || videoMeta.duration) - trim.start) : 0;

  /* gauges */
  const fpsRatio = (settings.fps - 8) / (60 - 8);
  const qualityRatio = (settings.quality - 10) / 90;
  const pressureRatio = Math.min(1, shownSize / (SIZE_WARN * 1.5));

  return (
    <div className="app">
      {/* header */}
      <header className="topbar">
        <button className="navlink" onClick={() => fileInputRef.current?.click()}>Convert</button>
        <div className="brand">BRIGAND</div>
        <button className="navlink navlink-right" onClick={onEngineRoom}>
          Engine Room
        </button>
      </header>

      <main className="deck">
        {/* LEFT — controls */}
        <section className="col">
          <div className="plaq">Conversion controls</div>

          {sourceMode === 'video' && (
            <Slider
              label="FPS" min={8} max={60} value={settings.fps}
              display={settings.fps} onChange={set('fps')} disabled={converting}
            />
          )}
          {sourceMode === 'lottie' && (
            <Slider
              label="Skip" min={1} max={4} step={1} value={settings.fpsReduction}
              display={settings.fpsReduction === 1 ? 'Off' : `Every ${settings.fpsReduction}nd`}
              onChange={set('fpsReduction')} disabled={converting}
            />
          )}
          <Slider
            label="Quality" min={10} max={100} value={settings.quality}
            display={`${settings.quality}%`} onChange={set('quality')} disabled={converting}
          />
          <Slider
            label="Scale" min={25} max={100} step={5} value={settings.scale}
            display={`${settings.scale}%`} onChange={set('scale')} disabled={converting}
          />
          {sourceMode === 'video' && (<>
            <Slider
              label="Start" min={0} max={videoMeta ? videoMeta.duration : 0} step={0.1}
              value={trim.start}
              display={`${trim.start.toFixed(1)}s`}
              onChange={(v) => setTrim((t) => ({ ...t, start: Math.min(v, t.end - 0.1) }))}
              disabled={!videoMeta || converting}
            />
            <Slider
              label="End" min={0} max={videoMeta ? videoMeta.duration : 0} step={0.1}
              value={trim.end}
              display={`${trim.end.toFixed(1)}s`}
              onChange={(v) => setTrim((t) => ({ ...t, end: Math.max(v, t.start + 0.1) }))}
              disabled={!videoMeta || converting}
            />
          </>)}

          <div className="plaq" style={{ marginTop: 20 }}>Instruments</div>

          <div className="gauge-row">
            <Gauge
              label={sourceMode === 'lottie' ? 'Skip' : 'FPS'}
              readout={sourceMode === 'lottie' ? `÷${settings.fpsReduction}` : settings.fps}
              ratio={sourceMode === 'lottie' ? (settings.fpsReduction - 1) / 3 : fpsRatio}
            />
            <Gauge label="Quality" readout={`${settings.quality}%`} ratio={qualityRatio} />
            <Gauge
              label="Pressure"
              readout={shownSize ? formatBytes(shownSize) : '—'}
              ratio={pressureRatio}
            />
          </div>

          {sourceMode === 'lottie' && videoMeta?.originalSize && shownSize > 0 && (
            <div className="manifest" style={{ marginTop: 12 }}>
              <div className="man-row">
                <span className="man-k">Before</span>
                <span className="man-v">{formatBytes(videoMeta.originalSize)}</span>
              </div>
              <div className="man-row">
                <span className="man-k">After</span>
                <span className={`man-v ${shownSize < videoMeta.originalSize ? 'ok' : 'warn'}`}>
                  {formatBytes(shownSize)}
                </span>
              </div>
              <div className="man-row">
                <span className="man-k">Saved</span>
                <span className={`man-v ${shownSize < videoMeta.originalSize ? 'ok' : 'warn'}`}>
                  {shownSize < videoMeta.originalSize
                    ? `${Math.round((1 - shownSize / videoMeta.originalSize) * 100)}%`
                    : '—'}
                </span>
              </div>
            </div>
          )}

          <div style={{ marginTop: 18 }}>
            <div className="gauge-cap" style={{ textAlign: 'center' }}>
              {result ? 'Frames captured' : sourceMode === 'lottie' ? 'Frames in source' : 'Frames expected'}
            </div>
            <DigitCounter
              value={
                result
                  ? keptCount
                  : videoMeta
                    ? sourceMode === 'lottie'
                      ? Math.ceil(videoMeta.frameCount / settings.fpsReduction)
                      : Math.round(spanSecs * settings.fps)
                    : 0
              }
            />
          </div>
        </section>

        {/* CENTER — helm + preview */}
        <section className="col-mid">
          <div
            className={`helm-zone ${dragover ? 'dragover' : ''}`}
            onClick={() => !converting && fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragover(true); }}
            onDragLeave={() => setDragover(false)}
            onDrop={onDrop}
            role="button"
            aria-label="Drop a video file or click to browse"
          >
            <div className="checker" />
            <div className="wheel" style={{ transform: `rotate(${wheelDeg}deg)` }}>
              {[0, 45, 90, 135, 180, 225, 270, 315].map((d) => (
                <div key={d} className="spoke" style={{ transform: `rotate(${d}deg)` }} />
              ))}
              <div
                className="wheel-center"
                style={{ transform: `rotate(${-wheelDeg}deg)` }}
              >
                {converting ? (
                  <>
                    <div className="wheel-pct">
                      {progress.total
                        ? Math.round((progress.done / progress.total) * 100)
                        : 0}%
                    </div>
                    <div className="wheel-text">
                      Frame {progress.done} / {progress.total}
                    </div>
                  </>
                ) : videoMeta ? (
                  <>
                    <div className="wheel-anchor">⚓</div>
                    <div className="wheel-text">
                      {videoMeta.name.length > 18
                        ? videoMeta.name.slice(0, 16) + '…'
                        : videoMeta.name}
                      <br />
                      {videoMeta.w}×{videoMeta.h} · {videoMeta.duration.toFixed(1)}s
                    </div>
                  </>
                ) : (
                  <>
                    <div className="wheel-anchor">⚓</div>
                    <div className="wheel-text">Drop video or<br />Lottie .json</div>
                  </>
                )}
              </div>
            </div>
            <div className="helm-hint">
              {converting
                ? 'Steady as she goes…'
                : videoMeta
                  ? 'Drop another file to replace'
                  : 'MP4 · WebM · Lottie .json'}
            </div>
          </div>

          {videoMeta && !converting && (
            <button className="btn-p" onClick={convert}>
              {sourceMode === 'lottie' ? '⚙ Optimise Lottie' : '⚙ Convert to Lottie'}
            </button>
          )}
          {converting && (
            <button className="btn-s" onClick={cancelConvert}>
              ✕ Abandon ship
            </button>
          )}

          {/* preview */}
          <div className="preview-shell">
            <div className="preview-bar">
              <span className="preview-title">Preview — Lottie output</span>
              <div className="speed-ctl">
                <span className="slbl">Speed</span>
                <input
                  type="range"
                  className="brass"
                  min={25} max={300} step={25}
                  value={speed}
                  style={{ '--fill': `${((speed - 25) / 275) * 100}%` }}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                />
                <span className="sval" style={{ minWidth: 34 }}>
                  {(speed / 100).toFixed(2).replace(/\.?0+$/, '')}x
                </span>
              </div>
            </div>
            <div className="preview-stage">
              <div className="checker" />
              {lottieObj ? (
                <div className="lottie-mount" ref={lottieMountRef} />
              ) : (
                <div className="preview-empty">Convert a video to preview</div>
              )}
            </div>
          </div>

          {/* frame editor */}
          {result && (
            <div className="frame-strip-shell">
              <div className="frame-strip-head">
                <span className="frame-strip-title">Frame editor</span>
                <span className="frame-strip-sub">
                  Click a frame to cut it · {keptCount}/{result.frames.length} aboard
                </span>
              </div>
              <div className="frame-strip">
                {result.frames.map((src, i) => (
                  <div
                    key={i}
                    className={`frame-thumb ${deadFrames.has(i) ? 'dead' : ''}`}
                    onClick={() => toggleFrame(i)}
                    title={deadFrames.has(i) ? 'Restore frame' : 'Cut frame'}
                  >
                    <img src={src} alt={`frame ${i}`} loading="lazy" />
                    <div className="frame-idx">{i}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT — export */}
        <section className="col col-export">
          <div className="plaq">Export</div>

          <div className="manifest">
            <div className="man-row">
              <span className="man-k">Source</span>
              <span className="man-v">
                {videoMeta ? `${videoMeta.w}×${videoMeta.h}` : '—'}
              </span>
            </div>
            <div className="man-row">
              <span className="man-k">Output</span>
              <span className="man-v">
                {videoMeta
                  ? `${Math.round(videoMeta.w * settings.scale / 100)}×${Math.round(videoMeta.h * settings.scale / 100)}`
                  : '—'}
              </span>
            </div>
            <div className="man-row">
              <span className="man-k">Duration</span>
              <span className="man-v">
                {videoMeta ? `${spanSecs.toFixed(1)}s` : '—'}
              </span>
            </div>
            <div className="man-row">
              <span className="man-k">{result ? 'File size' : 'Est. size'}</span>
              <span className={`man-v ${shownSize > SIZE_WARN ? 'warn' : shownSize ? 'ok' : ''}`}>
                {shownSize ? formatBytes(shownSize) : '—'}
              </span>
            </div>
          </div>

          {shownSize > SIZE_WARN && (
            <div className="size-warning">
              ⚠ Heavy cargo. Lower the scale or quality, drop the FPS, or trim the clip —
              a Lottie this size will slow page loads.
            </div>
          )}

          <button
            className="btn-p"
            disabled={!lottieObj}
            onClick={() => {
              downloadJSON(lottieObj, jsonName, settings.minify);
              setToast('JSON away!');
            }}
          >
            ⬇ Download .json
          </button>
          <button
            className="btn-s"
            disabled={!lottieObj}
            onClick={() => copyText(REACT_SNIPPET(jsonName), 'React snippet')}
          >
            ⧉ Copy React snippet
          </button>
          <button
            className="btn-s"
            disabled={!lottieObj}
            onClick={() => copyText(HTML_SNIPPET(jsonName), 'HTML snippet')}
          >
            ⧉ Copy HTML snippet
          </button>

          <div
            className="check-row"
            onClick={() => set('minify')(!settings.minify)}
            role="checkbox"
            aria-checked={settings.minify}
          >
            <div className="brass-check">{settings.minify && <div className="pip" />}</div>
            <span className="check-lbl">Minify JSON</span>
          </div>

          <div className="plaq">Embed code</div>
          <div className="snippet-box">{REACT_SNIPPET(jsonName)}</div>
        </section>
      </main>

      <footer className="keel">
        <span>Brigand — free forever · converts entirely in your browser · nothing is uploaded</span>
      </footer>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,.json,application/json"
        style={{ display: 'none' }}
        onChange={(e) => {
          acceptFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {toast && <div className="toast">{toast}</div>}
    </div>
  );

};