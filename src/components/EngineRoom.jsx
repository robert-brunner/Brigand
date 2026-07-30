import React, { useState, useRef, useEffect, useCallback } from 'react';
import lottie from 'lottie-web';
import { formatBytes } from '../lottieEngine.js';


// ─── helpers ────────────────────────────────────────────────────────────────

const parseManifest = (data, label, sizeBytes) => {

  const totalFrames = (data.op || 0) - (data.ip || 0);
  const fps         = data.fr || 30;

 

  return {
    file     : label,
    dims     : `${data.w ?? '?'} × ${data.h ?? '?'}`,
    frames   : totalFrames,
    fps,
    duration : totalFrames && fps ? (totalFrames / fps).toFixed(2) + 's' : '—',
    assets   : (data.assets  || []).length,
    layers   : (data.layers  || []).length,
    size     : sizeBytes ? formatBytes(sizeBytes) : '—',
    spec     : data.v || '—',
  };
};


// ─── sub-components ─────────────────────────────────────────────────────────

const ManifestRow = ({ label, value }) => (

  <div style={s.manRow}>
    <span style={s.manK}>{label}</span>
    <span style={s.manV}>{value ?? '—'}</span>
  </div>
);


const EngineSlider = ({ label, min, max, step = 1, value, display, fill, onChange }) => (

  <div style={s.srow}>
    <span style={s.slbl}>{label}</span>
    <input
      type="range"
      className="brass"
      min={min} max={max} step={step} value={value}
      style={{ flex: 1, '--fill': fill }}
      onChange={(e) => onChange(Number(e.target.value))}
    />
    <span style={s.sval}>{display}</span>
  </div>
);


// ─── main ───────────────────────────────────────────────────────────────────

const EngineRoom = ({ onBack }) => {

  const [manifest,  setManifest]  = useState(null);
  const [error,     setError]     = useState('');
  const [speed,     setSpeed]     = useState(100);
  const [loop,      setLoop]      = useState(true);
  const [bg,        setBg]        = useState('checker');
  const [sizeMode,  setSizeMode]  = useState('fill');
  const [frame,     setFrame]     = useState(0);
  const [totalFrames, setTotalFrames] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [dragover,  setDragover]  = useState(false);
  const [urlVal,    setUrlVal]    = useState('');

  const mountRef    = useRef(null);
  const animRef     = useRef(null);
  const fileInputRef = useRef(null);


  // cleanup
  useEffect(() => {
    return () => { animRef.current?.destroy(); animRef.current = null; };
  }, []);

  // speed sync
  useEffect(() => {
    if (animRef.current) animRef.current.setSpeed(speed / 100);
  }, [speed]);

  // size sync
  useEffect(() => {

    if (!mountRef.current || !animRef.current) return;

    const m = mountRef.current;

    if (sizeMode === 'fill') {
      m.style.width    = '100%';
      m.style.height   = '100%';
      m.style.position = 'absolute';
      m.style.inset    = '0';
    } else if (sizeMode === '300') {
      m.style.width    = '300px';
      m.style.height   = '300px';
      m.style.position = 'relative';
      m.style.inset    = 'auto';
    } else {
      const d          = animRef.current.animationData;
      m.style.width    = (d?.w || 300) + 'px';
      m.style.height   = (d?.h || 300) + 'px';
      m.style.position = 'relative';
      m.style.inset    = 'auto';
    }

  }, [sizeMode, manifest]);

  // scrub release
  useEffect(() => {

    const up = () => setScrubbing(false);
    window.addEventListener('mouseup',  up);
    window.addEventListener('touchend', up);
    return () => {
      window.removeEventListener('mouseup',  up);
      window.removeEventListener('touchend', up);
    };

  }, []);


  // ── load ──────────────────────────────────────────────────────────────────

  const loadJSON = useCallback((data, label, sizeBytes) => {

    setError('');

    if (!data.layers) {
      setError('No "layers" key — this doesn\'t look like a Lottie file.');
      return;
    }

    animRef.current?.destroy();
    animRef.current = null;
    if (mountRef.current) mountRef.current.innerHTML = '';

    try {
      animRef.current = lottie.loadAnimation({
        container     : mountRef.current,
        renderer      : 'svg',
        loop,
        autoplay      : true,
        animationData : data,
      });
    } catch (e) {
      setError('lottie-web rejected this file: ' + e.message);
      return;
    }

    animRef.current.setSpeed(speed / 100);

    const tf = (data.op || 0) - (data.ip || 0);
    setTotalFrames(tf);
    setFrame(0);
    setManifest(parseManifest(data, label, sizeBytes));

    animRef.current.addEventListener('enterFrame', (e) => {
      if (scrubbing) return;
      setFrame(Math.round(e.currentTime));
    });

  }, [loop, speed, scrubbing]);


  const loadFromText = useCallback((text, label, sizeBytes) => {

    let data;
    try { data = JSON.parse(text); } catch (e) { setError('Not valid JSON: ' + e.message); return; }
    loadJSON(data, label, sizeBytes);

  }, [loadJSON]);


  const readFile = useCallback((file) => {

    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => loadFromText(e.target.result, file.name, file.size);
    reader.readAsText(file);

  }, [loadFromText]);


  const loadUrl = useCallback(async () => {

    const url = urlVal.trim();
    if (!url) return;
    setError('');

    try {
      const res  = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const size = parseInt(res.headers.get('content-length') || '0');
      loadFromText(text, url.split('/').pop() || url, size || 0);
    } catch (e) {
      setError('Could not fetch: ' + e.message + ' (check CORS)');
    }

  }, [urlVal, loadFromText]);


  // ── playback ──────────────────────────────────────────────────────────────

  const play       = () => animRef.current?.play();
  const pause      = () => animRef.current?.pause();
  const stop       = () => { animRef.current?.stop(); setFrame(0); };
  const fwd        = () => { animRef.current?.setDirection(1);  animRef.current?.play(); };
  const rev        = () => { animRef.current?.setDirection(-1); animRef.current?.play(); };

  const toggleLoop = () => {
    const next = !loop;
    setLoop(next);
    if (animRef.current) animRef.current.loop = next;
  };

  const onScrub = (val) => {
    const f = Number(val);
    setFrame(f);
    animRef.current?.goToAndStop(f, true);
  };


  // ── background swatches ───────────────────────────────────────────────────

  const swatches = [
    { id: 'checker', label: 'Checkerboard', css: 'repeating-conic-gradient(#333 0% 25%,#555 0% 50%)', sz: '10px 10px' },
    { id: '#000000', label: 'Black',        css: '#000' },
    { id: '#ffffff', label: 'White',        css: '#fff' },
    { id: '#0d0a05', label: 'Brigand dark', css: '#0d0a05' },
    { id: '#1a1a2e', label: 'Navy',         css: '#1a1a2e' },
    { id: '#e8dcc0', label: 'Parchment',    css: '#e8dcc0' },
  ];


  // ── derived ───────────────────────────────────────────────────────────────

  const scrubPct = totalFrames > 1
    ? ((frame / (totalFrames - 1)) * 100).toFixed(1) + '%'
    : '0%';

  const speedPct = (((speed - 10) / 390) * 100).toFixed(1) + '%';

  const stageStyle = {
    ...s.previewStage,
    background: bg === 'checker' ? undefined : bg,
  };


  // ── render ────────────────────────────────────────────────────────────────

  return (

    <div style={s.root}>

      {/* header */}
      <header style={s.bar}>
        <button style={s.backBtn} onClick={onBack}>← Back</button>
        <div style={s.barCenter}>
          <span style={s.brand}>BRIGAND</span>
          <span style={s.subtitle}>Engine Room</span>
        </div>
        <div style={{ width: 80 }} />
      </header>


      <div style={s.layout}>

        {/* ── LEFT ── */}
        <aside style={s.left}>

          <div style={s.plaq}>Load Lottie</div>

          <div
            style={{ ...s.dropZone, ...(dragover ? s.dropOver : {}) }}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragover(true); }}
            onDragLeave={() => setDragover(false)}
            onDrop={(e) => { e.preventDefault(); setDragover(false); readFile(e.dataTransfer.files?.[0]); }}
          >
            <span style={{ fontSize: 28, color: '#6a8aa0' }}>⚓</span>
            <span style={s.dropTxt}>Drop .json here<br />or click to browse</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }}
          />

          <div style={s.orDivider}>— or load from URL —</div>

          <div style={s.urlRow}>
            <input
              style={s.urlInput}
              value={urlVal}
              placeholder="https://…/anim.json"
              onChange={(e) => setUrlVal(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadUrl()}
            />
            <button style={{ ...s.btn, ...s.btnPrimary }} onClick={loadUrl}>Load</button>
          </div>

          {error && <div style={s.errorBox}>{error}</div>}

          <div style={s.plaq}>Playback</div>

          <div style={s.ctrlBox}>

            <EngineSlider
              label="Speed" min={10} max={400} step={10} value={speed}
              display={(speed / 100).toFixed(2).replace(/\.?0+$/, '') + 'x'}
              fill={speedPct}
              onChange={(v) => { setSpeed(v); animRef.current?.setSpeed(v / 100); }}
            />

            <div style={s.playRow}>
              <button style={s.btn} onClick={play}>▶ Play</button>
              <button style={s.btn} onClick={pause}>⏸ Pause</button>
              <button style={s.btn} onClick={stop}>■ Stop</button>
            </div>

            <div style={s.srow}>
              <span style={s.slbl}>Direction</span>
              <button style={{ ...s.btn, flex: 1 }} onClick={fwd}>→ Fwd</button>
              <button style={{ ...s.btn, flex: 1 }} onClick={rev}>← Rev</button>
            </div>

            <div style={{ ...s.srow, cursor: 'pointer' }} onClick={toggleLoop}>
              <span style={s.slbl}>Loop</span>
              <div style={{ ...s.check, ...(loop ? s.checkOn : {}) }}>
                {loop && <div style={s.pip} />}
              </div>
              <span style={{ ...s.slbl, minWidth: 'auto', color: loop ? 'var(--gold)' : 'var(--parchDim)' }}>
                {loop ? 'On' : 'Off'}
              </span>
            </div>

          </div>

          <div style={s.plaq}>Background</div>

          <div style={s.bgRow}>
            {swatches.map(sw => (
              <div
                key={sw.id}
                title={sw.label}
                onClick={() => setBg(sw.id)}
                style={{
                  ...s.swatch,
                  background: sw.css,
                  backgroundSize: sw.sz,
                  outline: bg === sw.id ? '2px solid var(--brassHi)' : '2px solid transparent',
                }}
              />
            ))}
            <input
              type="color"
              defaultValue="#ff6600"
              title="Custom"
              style={s.colorPicker}
              onChange={(e) => setBg(e.target.value)}
            />
          </div>

          <div style={s.plaq}>Preview size</div>

          <div style={s.playRow}>
            {['fill', '300', 'native'].map(m => (
              <button
                key={m}
                style={{ ...s.btn, flex: 1, ...(sizeMode === m ? s.btnPrimary : {}) }}
                onClick={() => setSizeMode(m)}
              >
                {m === 'fill' ? 'Fill' : m === '300' ? '300 px' : 'Native'}
              </button>
            ))}
          </div>

          <div style={s.plaq}>Manifest</div>

          <div style={s.manifest}>
            <ManifestRow label="File"      value={manifest?.file} />
            <ManifestRow label="Dims"      value={manifest?.dims} />
            <ManifestRow label="Frames"    value={manifest?.frames} />
            <ManifestRow label="FPS"       value={manifest?.fps} />
            <ManifestRow label="Duration"  value={manifest?.duration} />
            <ManifestRow label="Layers"    value={manifest?.layers} />
            <ManifestRow label="Assets"    value={manifest?.assets} />
            <ManifestRow label="File size" value={manifest?.size} />
            <ManifestRow label="Spec"      value={manifest?.spec} />
          </div>

        </aside>


        {/* ── RIGHT ── */}
        <main style={s.right}>

          <div style={s.previewShell}>
            <div style={s.previewBar}>
              <span style={s.previewTitle}>
                {manifest ? manifest.file : 'No animation loaded'}
              </span>
            </div>

            <div style={stageStyle}>
              {bg === 'checker' && <div style={s.checker} />}
              <div ref={mountRef} style={s.lottieMount} />
              {!manifest && (
                <div style={s.emptyMsg}>
                  Drop a .json or paste a URL to fire up the engines
                </div>
              )}
            </div>
          </div>

          <div style={s.scrubShell}>
            <div style={s.scrubHead}>
              <span style={s.scrubTitle}>Frame scrubber</span>
              <span style={s.sval}>{frame} / {totalFrames || '—'}</span>
            </div>
            <div style={s.srow}>
              <input
                type="range"
                className="brass"
                min={0}
                max={Math.max(0, totalFrames - 1)}
                step={1}
                value={frame}
                disabled={!manifest}
                style={{ flex: 1, '--fill': scrubPct }}
                onMouseDown={() => { setScrubbing(true); animRef.current?.pause(); }}
                onTouchStart={() => { setScrubbing(true); animRef.current?.pause(); }}
                onChange={(e) => onScrub(e.target.value)}
              />
            </div>
          </div>

        </main>

      </div>

    </div>

  );

};

export default EngineRoom;


// ─── styles ──────────────────────────────────────────────────────────────────

const s = {

  root         : { display:'flex', flexDirection:'column', minHeight:'100vh', background:'var(--ink)', color:'var(--parch)', fontFamily:'var(--serif)' },
  bar          : { height:52, background:'var(--ink2)', borderBottom:'1px solid var(--brassHi)', display:'flex', alignItems:'center', justifyContent:'space-between', padding:'0 24px', flexShrink:0 },
  barCenter    : { display:'flex', flexDirection:'column', alignItems:'center', gap:2 },
  brand        : { fontFamily:'var(--display)', fontSize:22, letterSpacing:'0.22em', color:'var(--brassHi)' },
  subtitle     : { fontSize:9, letterSpacing:'0.2em', color:'var(--parchDim)', textTransform:'uppercase' },
  backBtn      : { background:'transparent', border:'1px solid var(--line2)', borderRadius:4, color:'var(--parch)', fontFamily:'var(--serif)', fontSize:10, letterSpacing:'0.12em', textTransform:'uppercase', padding:'6px 12px', cursor:'pointer', width:80 },

  layout       : { flex:1, display:'grid', gridTemplateColumns:'300px minmax(0,1fr)', minHeight:0, overflow:'hidden' },
  left         : { padding:'18px 16px', borderRight:'1px solid var(--line)', overflowY:'auto', display:'flex', flexDirection:'column', gap:12 },
  right        : { display:'flex', flexDirection:'column', padding:20, gap:16, overflowY:'auto' },

  plaq         : { fontSize:10, letterSpacing:'0.22em', color:'var(--goldSoft)', textAlign:'center', padding:'6px 0', borderTop:'1px solid var(--line2)', borderBottom:'1px solid var(--line2)', textTransform:'uppercase', userSelect:'none', flexShrink:0 },

  dropZone     : { border:'1.5px dashed var(--line2)', borderRadius:8, padding:'22px 14px', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:8, cursor:'pointer', background:'rgba(15,9,2,0.5)', transition:'border-color .2s', textAlign:'center', flexShrink:0 },
  dropOver     : { borderColor:'var(--brassHi)', background:'rgba(212,175,55,0.06)' },
  dropTxt      : { fontSize:10, letterSpacing:'0.1em', color:'var(--parchDim)', textTransform:'uppercase', lineHeight:1.7 },

  orDivider    : { fontSize:9, color:'var(--line2)', letterSpacing:'0.1em', textAlign:'center' },
  urlRow       : { display:'flex', gap:6 },
  urlInput     : { flex:1, background:'#0a0600', border:'1px solid var(--line2)', borderRadius:4, color:'var(--gold)', fontFamily:'var(--mono)', fontSize:10, padding:'8px 10px', outline:'none', minWidth:0 },
  errorBox     : { background:'rgba(40,10,0,0.7)', border:'1px solid #802010', borderRadius:4, padding:'10px 12px', fontSize:10, color:'var(--danger)', letterSpacing:'0.05em', lineHeight:1.6 },

  ctrlBox      : { background:'rgba(15,9,2,0.5)', border:'1px solid var(--line)', borderRadius:6, padding:14, display:'flex', flexDirection:'column', gap:12 },
  srow         : { display:'flex', alignItems:'center', gap:10 },
  slbl         : { fontSize:9, letterSpacing:'0.12em', textTransform:'uppercase', color:'var(--parch)', minWidth:54 },
  sval         : { fontSize:11, color:'var(--gold)', fontFamily:'var(--mono)', fontWeight:700, minWidth:44, textAlign:'right' },
  playRow      : { display:'flex', gap:7 },
  btn          : { background:'transparent', border:'1px solid var(--line2)', borderRadius:4, color:'var(--parch)', fontFamily:'var(--serif)', fontSize:10, letterSpacing:'0.1em', textTransform:'uppercase', padding:'8px 10px', cursor:'pointer', whiteSpace:'nowrap' },
  btnPrimary   : { borderColor:'var(--brassHi)', color:'var(--gold)' },
  check        : { width:16, height:16, border:'2px solid var(--brass)', borderRadius:2, background:'#0a0600', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 },
  checkOn      : { borderColor:'var(--brassHi)' },
  pip          : { width:8, height:8, background:'var(--brassHi)', borderRadius:1 },

  bgRow        : { display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' },
  swatch       : { width:22, height:22, borderRadius:'50%', cursor:'pointer', outlineOffset:2, flexShrink:0 },
  colorPicker  : { width:22, height:22, borderRadius:'50%', border:'2px solid var(--line2)', padding:0, cursor:'pointer', background:'none' },

  manifest     : { background:'rgba(15,9,2,0.5)', border:'1px solid var(--line)', borderRadius:4, padding:'10px 13px', display:'flex', flexDirection:'column' },
  manRow       : { display:'flex', justifyContent:'space-between', alignItems:'flex-start', padding:'4px 0', borderBottom:'1px dotted #2a1c06' },
  manK         : { fontSize:9, color:'var(--parchDim)', letterSpacing:'0.1em', textTransform:'uppercase' },
  manV         : { fontSize:10, color:'var(--gold)', fontFamily:'var(--mono)', fontWeight:700, wordBreak:'break-all', maxWidth:160, textAlign:'right' },

  previewShell : { flex:1, border:'1px solid var(--line)', borderRadius:8, overflow:'hidden', background:'#080500', display:'flex', flexDirection:'column', minHeight:400 },
  previewBar   : { background:'var(--ink2)', borderBottom:'1px solid var(--line)', padding:'8px 14px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap' },
  previewTitle : { fontSize:10, letterSpacing:'0.16em', color:'var(--goldSoft)', textTransform:'uppercase' },
  previewStage : { flex:1, position:'relative', display:'flex', alignItems:'center', justifyContent:'center', minHeight:360, overflow:'hidden' },
  checker      : { position:'absolute', inset:0, backgroundImage:'repeating-conic-gradient(rgba(200,160,60,0.045) 0% 25%, transparent 0% 50%)', backgroundSize:'16px 16px', pointerEvents:'none' },
  lottieMount  : { width:'100%', height:'100%', position:'absolute', inset:0 },
  emptyMsg     : { position:'relative', fontSize:11, color:'var(--line2)', letterSpacing:'0.1em', textTransform:'uppercase', textAlign:'center', padding:'0 20px' },

  scrubShell   : { background:'rgba(15,9,2,0.5)', border:'1px solid var(--line)', borderRadius:6, padding:'12px 14px', flexShrink:0 },
  scrubHead    : { display:'flex', justifyContent:'space-between', marginBottom:8 },
  scrubTitle   : { fontSize:10, letterSpacing:'0.16em', color:'var(--goldSoft)', textTransform:'uppercase' },

};