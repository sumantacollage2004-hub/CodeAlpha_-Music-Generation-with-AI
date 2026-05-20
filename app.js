/**
 * app.js — UI Controller
 * Handles: tab navigation, playback (Tone.js), waveform viz,
 * piano roll, architecture diagram, particle system, MIDI export
 */

/* ══ DOM HELPERS ══ */
const $ = id => document.getElementById(id);

/* ══ ELEMENTS ══ */
const genreGrid     = $('genreGrid');
const keySelect     = $('keySelect');
const scaleSelect   = $('scaleSelect');
const tempoRange    = $('tempoRange');
const lenRange      = $('lenRange');
const tempRange     = $('tempRange');
const instrumentSel = $('instrumentSelect');
const polySel       = $('polySelect');
const generateBtn   = $('generateBtn');
const genBtnText    = $('genBtnText');
const vizCanvas     = $('vizCanvas');
const vizOverlay    = $('vizOverlay');
const rollPreview   = $('rollPreview');
const seqDisplay    = $('seqDisplay');
const playBtn       = $('playBtn');
const stopBtn       = $('stopBtn');
const loopBtn       = $('loopBtn');
const volRange      = $('volRange');
const regenBtn      = $('regenBtn');
const exportBtn     = $('exportBtn');
const exportWavBtn  = $('exportWavBtn');
const pbGenre       = $('pbGenre');
const pbKey         = $('pbKey');
const pbTempo       = $('pbTempo');
const statusDot     = $('statusDot');
const statusText    = $('statusText');
const trainingSection = $('trainingSection');

/* ══ STATE ══ */
let currentGenre     = 'classical';
let currentSequence  = [];
let isPlaying        = false;
let isLooping        = false;
let toneSequence     = null;
let synth            = null;
let chordSynth       = null;
let playhead         = 0;
let vizAnimId        = null;
let vizBars          = [];

/* ══ TABS ══ */
document.querySelectorAll('.nav-pill').forEach(pill => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('.nav-pill').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(t => t.classList.remove('active'));
    pill.classList.add('active');
    const tab = $('tab-' + pill.dataset.tab);
    if (tab) {
      tab.classList.add('active');
      if (pill.dataset.tab === 'model') renderModelTab();
      if (pill.dataset.tab === 'piano' && currentSequence.length) renderPianoRoll(currentSequence);
    }
  });
});

/* ══ GENRE BUTTONS ══ */
genreGrid.querySelectorAll('.genre-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    genreGrid.querySelectorAll('.genre-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentGenre = btn.dataset.genre;
  });
});

/* ══ RANGE DISPLAY ══ */
tempoRange.addEventListener('input', () => $('tempoVal').textContent = tempoRange.value);
lenRange.addEventListener('input',   () => $('lenVal').textContent   = lenRange.value);
tempRange.addEventListener('input',  () => $('tempVal').textContent  = tempRange.value);

/* ══ STATUS ══ */
function setStatus(text, busy = false) {
  statusText.textContent = text;
  statusDot.className = 'status-dot' + (busy ? ' busy' : '');
}

/* ══ SYNTH BUILDER ══ */
function buildSynth(instrument) {
  if (synth) { try { synth.dispose(); } catch(e){} }
  if (chordSynth) { try { chordSynth.dispose(); } catch(e){} }

  const vol = new Tone.Volume(-6).toDestination();
  const chordVol = new Tone.Volume(-14).toDestination();
  const reverb = new Tone.Reverb({ decay: 2.5, wet: 0.25 }).connect(vol);
  const chordReverb = new Tone.Reverb({ decay: 3.5, wet: 0.40 }).connect(chordVol);

  const opts = {
    piano:     { oscillator: { type: 'triangle' }, envelope: { attack:0.01, decay:1.5, sustain:0.3, release:1.5 } },
    strings:   { oscillator: { type: 'sawtooth' }, envelope: { attack:0.3,  decay:0.5,  sustain:0.7, release:2.0 } },
    vibraphone:{ oscillator: { type: 'sine' },     envelope: { attack:0.01, decay:2.0,  sustain:0.2, release:1.0 } },
    organ:     { oscillator: { type: 'square' },   envelope: { attack:0.01, decay:0.1,  sustain:0.9, release:0.1 } },
    synth:     { oscillator: { type: 'sine' },     envelope: { attack:0.5,  decay:1.0,  sustain:0.6, release:3.0 } },
  }[instrument] ?? { oscillator: { type: 'triangle' }, envelope: { attack:0.01, decay:1.5, sustain:0.3, release:1.5 } };

  synth = new Tone.Synth(opts).connect(reverb);
  chordSynth = new Tone.PolySynth(Tone.Synth, opts).connect(chordReverb);
  chordSynth.maxPolyphony = 6;

  // Volume control
  synth.volume.value     = Tone.gainToDb(parseFloat(volRange.value));
  chordSynth.volume.value= Tone.gainToDb(parseFloat(volRange.value) * 0.6);
}

volRange.addEventListener('input', () => {
  if (synth)      synth.volume.value      = Tone.gainToDb(parseFloat(volRange.value));
  if (chordSynth) chordSynth.volume.value = Tone.gainToDb(parseFloat(volRange.value) * 0.6);
});

/* ══ GENERATE ══ */
generateBtn.addEventListener('click', async () => {
  await Tone.start();
  generateBtn.disabled = true;
  setStatus('Training model…', true);
  genBtnText.textContent = 'Training…';

  // Show training simulation
  trainingSection.style.display = 'block';
  trainingSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  const lossHistory = [], valHistory = [];
  const lossCtx = $('lossCanvas').getContext('2d');

  await MusicModel.simulateTraining(50, (epoch, loss, valLoss, acc) => {
    $('trainEpoch').textContent = `Epoch ${epoch}/50`;
    $('trainBarFill').style.width = `${(epoch / 50) * 100}%`;
    $('trainLoss').textContent    = loss.toFixed(4);
    $('trainAcc').textContent     = (acc * 100).toFixed(1) + '%';
    $('trainValLoss').textContent = valLoss.toFixed(4);
    lossHistory.push(loss); valHistory.push(valLoss);
    drawLossChart(lossCtx, lossHistory, valHistory);
  });

  setStatus('Generating…', true);
  genBtnText.textContent = 'Generating…';

  await new Promise(r => setTimeout(r, 300));

  const params = {
    genre:       currentGenre,
    key:         keySelect.value,
    scale:       scaleSelect.value,
    length:      parseInt(lenRange.value),
    temperature: parseFloat(tempRange.value),
    polyphony:   polySel.value,
  };

  currentSequence = MusicModel.generate(params);

  // Build synth
  buildSynth(instrumentSel.value);
  Tone.getTransport().bpm.value = parseInt(tempoRange.value);

  // Update UI
  renderRollPreview(currentSequence);
  renderSequenceDisplay(currentSequence);
  renderVizBars(currentSequence);
  updatePlaybackInfo(params);

  playBtn.disabled   = false;
  stopBtn.disabled   = false;
  loopBtn.disabled   = false;
  regenBtn.disabled  = false;
  exportBtn.disabled = false;
  exportWavBtn.disabled = false;
  generateBtn.disabled = false;
  genBtnText.textContent = 'Generate Composition';
  setStatus('Ready', false);

  // Auto-play
  startPlayback();
});

/* ══ PLAYBACK ══ */
function startPlayback() {
  if (isPlaying) stopPlayback();
  if (!currentSequence.length) return;

  isPlaying = true;
  playBtn.classList.add('active');
  setStatus('Playing…', true);

  let idx = 0;
  const bpm = parseInt(tempoRange.value);
  const schedule = () => {
    if (idx >= currentSequence.length) {
      if (isLooping) { idx = 0; schedule(); }
      else { stopPlayback(); return; }
    }
    const ev = currentSequence[idx];
    highlightNote(idx);
    highlightRollNote(idx);
    animateVizBar(idx);

    if (ev.type === 'note' && synth) {
      const dur = Tone.Time(ev.duration).toSeconds();
      try {
        synth.triggerAttackRelease(ev.freq, ev.duration);
        if (ev.chord && chordSynth && polySel.value !== 'melody') {
          const freqs = ev.chord.map(c => MusicModel.midiToFreq(c.midi));
          chordSynth.triggerAttackRelease(freqs, ev.duration);
        }
      } catch(e) {}
    }

    const durSec = ev.type === 'rest'
      ? Tone.Time(ev.duration).toSeconds() * (120 / bpm)
      : Tone.Time(ev.duration).toSeconds() * (120 / bpm);

    idx++;
    toneSequence = setTimeout(schedule, durSec * 1000);
  };
  schedule();
}

function stopPlayback() {
  isPlaying = false;
  if (toneSequence) clearTimeout(toneSequence);
  playBtn.classList.remove('active');
  setStatus('Ready', false);
  clearHighlights();
}

playBtn.addEventListener('click', () => {
  if (isPlaying) stopPlayback();
  else startPlayback();
});
stopBtn.addEventListener('click', stopPlayback);
loopBtn.addEventListener('click', () => {
  isLooping = !isLooping;
  loopBtn.classList.toggle('active', isLooping);
});
regenBtn.addEventListener('click', () => generateBtn.click());

/* ══ HIGHLIGHT ══ */
function highlightNote(idx) {
  document.querySelectorAll('.note-token').forEach((el, i) => {
    el.classList.toggle('active', i === idx);
  });
}
function clearHighlights() {
  document.querySelectorAll('.note-token').forEach(el => el.classList.remove('active'));
}

/* ══ RENDER SEQUENCE DISPLAY ══ */
function renderSequenceDisplay(seq) {
  seqDisplay.innerHTML = '';
  seq.forEach((ev, i) => {
    const span = document.createElement('span');
    span.className = 'note-token' + (ev.chord ? ' chord' : '') + ' fade-in';
    span.textContent = ev.type === 'rest' ? '×' : ev.name;
    span.title = ev.type === 'rest'
      ? `Rest · ${ev.duration}`
      : `${ev.name} · ${ev.duration} · vel:${ev.velocity}${ev.chord ? ' · chord' : ''}`;
    span.style.animationDelay = Math.min(i * 12, 600) + 'ms';
    seqDisplay.appendChild(span);
  });
}

/* ══ ROLL PREVIEW ══ */
function renderRollPreview(seq) {
  rollPreview.innerHTML = '';
  const notes = seq.filter(e => e.type === 'note');
  if (!notes.length) return;

  const minMidi = Math.min(...notes.map(n => n.midi));
  const maxMidi = Math.max(...notes.map(n => n.midi));
  const midiRange = Math.max(maxMidi - minMidi, 12);

  const durValues = { '1n':4,'2n':2,'4n':1,'8n':0.5,'16n':0.25,'32n':0.125 };
  const totalDur = seq.reduce((a,e) => a + (durValues[e.duration]??1), 0);

  let xPos = 0;
  seq.forEach((ev, idx) => {
    const dur = durValues[ev.duration] ?? 1;
    if (ev.type === 'note') {
      const block = document.createElement('div');
      block.className = 'note-block';
      block.id = `rn-${idx}`;
      const left  = (xPos / totalDur) * 100;
      const width = (dur / totalDur) * 100;
      const bottom= ((ev.midi - minMidi) / midiRange) * 85 + 5;
      block.style.cssText = `left:${left}%;width:${Math.max(width, 0.5)}%;bottom:${bottom}%;height:8px`;
      rollPreview.appendChild(block);
    }
    xPos += dur;
  });
}

function highlightRollNote(idx) {
  document.querySelectorAll('.note-block').forEach(b => b.classList.remove('playing'));
  const el = document.getElementById(`rn-${idx}`);
  if (el) el.classList.add('playing');
}

/* ══ VIZ BARS ══ */
function renderVizBars(seq) {
  vizBars = seq.filter(e => e.type === 'note').map(e => ({
    height: ((e.midi - 21) / 87) * 0.85 + 0.05,
    vel:    (e.velocity ?? 80) / 127,
  }));
  vizOverlay.style.display = 'none';
  drawVizCanvas(0);
}

function animateVizBar(idx) {
  drawVizCanvas(idx);
}

function drawVizCanvas(activeIdx) {
  const canvas = vizCanvas;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  if (!vizBars.length) return;

  const barW = W / vizBars.length;
  vizBars.forEach((bar, i) => {
    const h = bar.height * H * 0.9;
    const x = i * barW;
    const y = H - h;
    const isActive = i === activeIdx || i === activeIdx - 1;

    const grad = ctx.createLinearGradient(x, y, x, H);
    if (isActive) {
      grad.addColorStop(0, '#e8c96a');
      grad.addColorStop(1, '#c9a84c44');
    } else {
      grad.addColorStop(0, '#3d3755');
      grad.addColorStop(1, '#1a1822');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x + 1, y, Math.max(barW - 2, 1), h, 2);
    ctx.fill();
  });
}

/* ══ LOSS CHART ══ */
function drawLossChart(ctx, loss, valLoss) {
  const canvas = $('lossCanvas');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (loss.length < 2) return;

  const drawLine = (data, color) => {
    const maxL = 4.0;
    ctx.beginPath();
    ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
    data.forEach((v, i) => {
      const x = (i / (data.length - 1)) * W;
      const y = H - (v / maxL) * H * 0.9 - 4;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();
  };

  drawLine(loss,    '#c9a84c');
  drawLine(valLoss, '#4ecdc4');
}

/* ══ PLAYBACK INFO ══ */
function updatePlaybackInfo(params) {
  pbGenre.textContent = MusicModel.GENRE_PROFILES[params.genre]?.name ?? params.genre;
  pbKey.textContent   = `${params.key} ${params.scale}`;
  pbTempo.textContent = `${tempoRange.value} BPM`;
}

/* ══ EXPORT MIDI ══ */
exportBtn.addEventListener('click', () => {
  if (!currentSequence.length) return;
  const bytes = MusicModel.exportMIDI(currentSequence, parseInt(tempoRange.value));
  const blob  = new Blob([bytes], { type: 'audio/midi' });
  const url   = URL.createObjectURL(blob);
  const a     = document.createElement('a');
  a.href = url; a.download = `aria_${currentGenre}_${keySelect.value}.mid`;
  a.click(); URL.revokeObjectURL(url);
});

/* ══ EXPORT WAV (simulate) ══ */
exportWavBtn.addEventListener('click', () => {
  alert('WAV export requires server-side rendering with a MIDI-to-audio engine (e.g. FluidSynth). The MIDI file has been prepared — use a DAW or online converter to render audio.');
});

/* ══ PIANO ROLL (full tab) ══ */
function renderPianoRoll(seq) {
  const canvas = $('pianoRollCanvas');
  const ctx    = canvas.getContext('2d');
  const zoom   = parseFloat($('rollZoom')?.value ?? 1);
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const notes = seq.filter(e => e.type === 'note');
  if (!notes.length) return;

  const LOW = 36, HIGH = 96;
  const ROWS = HIGH - LOW;
  const rowH = H / ROWS;

  const durValues = { '1n':4,'2n':2,'4n':1,'8n':0.5,'16n':0.25,'32n':0.125 };
  const totalDur  = seq.reduce((a,e) => a + (durValues[e.duration]??1), 0);
  const pxPerBeat = (W / totalDur) * zoom;

  // Background rows
  for (let r = 0; r < ROWS; r++) {
    const midi = HIGH - r;
    const isBlack = [1,3,6,8,10].includes(midi % 12);
    ctx.fillStyle = isBlack ? '#0f0e14' : '#13121a';
    ctx.fillRect(0, r * rowH, W * zoom, rowH);
    if (midi % 12 === 0) {
      ctx.strokeStyle = '#2a2535';
      ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(0, r * rowH); ctx.lineTo(W * zoom, r * rowH); ctx.stroke();
    }
  }

  // Beat lines
  for (let b = 0; b <= totalDur; b++) {
    ctx.strokeStyle = b % 4 === 0 ? '#3d3755' : '#1e1c28';
    ctx.lineWidth = b % 4 === 0 ? 1 : 0.5;
    ctx.beginPath(); ctx.moveTo(b * pxPerBeat, 0); ctx.lineTo(b * pxPerBeat, H); ctx.stroke();
  }

  // Notes
  let xOff = 0;
  seq.forEach(ev => {
    const dur = durValues[ev.duration] ?? 1;
    if (ev.type === 'note') {
      const row  = HIGH - ev.midi;
      if (row >= 0 && row < ROWS) {
        const x = xOff * pxPerBeat;
        const y = row * rowH + 1;
        const nW = dur * pxPerBeat - 2;
        const nH = rowH - 2;
        const grad = ctx.createLinearGradient(x, y, x + nW, y);
        grad.addColorStop(0, '#c9a84c');
        grad.addColorStop(1, '#e8c96a');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, Math.max(nW, 2), Math.max(nH, 3), 2);
        ctx.fill();
      }
      // Chord notes
      if (ev.chord) {
        ev.chord.forEach(c => {
          const cr = HIGH - c.midi;
          if (cr >= 0 && cr < ROWS) {
            ctx.fillStyle = '#4ecdc480';
            const x = xOff * pxPerBeat;
            ctx.fillRect(x, cr * rowH + 1, dur * pxPerBeat - 2, rowH - 2);
          }
        });
      }
    }
    xOff += dur;
  });

  // Piano keys sidebar
  buildPianoKeys(LOW, HIGH, rowH);
}

function buildPianoKeys(low, high, rowH) {
  const keysEl = $('pianoKeys');
  keysEl.innerHTML = '';
  for (let midi = high - 1; midi >= low; midi--) {
    const isBlack = [1,3,6,8,10].includes(midi % 12);
    const isC     = midi % 12 === 0;
    const div = document.createElement('div');
    div.className = `piano-key ${isBlack ? 'black' : 'white'}${isC ? ' c-key' : ''}`;
    div.style.height = rowH + 'px';
    div.textContent = isC ? MusicModel.midiToNoteName(midi) : '';
    keysEl.appendChild(div);
  }
}

$('rollZoom')?.addEventListener('input', () => {
  if (currentSequence.length) renderPianoRoll(currentSequence);
});
$('rollPlayBtn')?.addEventListener('click', () => {
  if (currentSequence.length) startPlayback();
});
$('rollClearBtn')?.addEventListener('click', () => {
  const ctx = $('pianoRollCanvas').getContext('2d');
  ctx.clearRect(0, 0, $('pianoRollCanvas').width, $('pianoRollCanvas').height);
  $('pianoKeys').innerHTML = '';
});

/* ══ MODEL TAB ══ */
function renderModelTab() {
  drawArchDiagram();
  renderGenrePatterns();
}

function drawArchDiagram() {
  const canvas = $('archCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const layers = [
    { label: 'MIDI Input\n128×64', color: '#3d3755' },
    { label: 'Embedding\n128d', color: '#4a3d60' },
    { label: 'LSTM-1\n512u', color: '#c9a84c' },
    { label: 'LSTM-2\n256u', color: '#b8963e' },
    { label: 'Dense\n128u', color: '#4ecdc4' },
    { label: 'Softmax\nOutput', color: '#c4607a' },
  ];

  const boxW = 100, boxH = 54, gap = (W - layers.length * boxW) / (layers.length + 1);
  const cy = H / 2;

  layers.forEach((layer, i) => {
    const x = gap * (i + 1) + boxW * i;
    const y = cy - boxH / 2;

    // Arrow
    if (i < layers.length - 1) {
      ctx.strokeStyle = '#3d3755'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + boxW, cy);
      ctx.lineTo(x + boxW + gap, cy);
      ctx.stroke();
      // Arrowhead
      ctx.fillStyle = '#3d3755';
      ctx.beginPath();
      ctx.moveTo(x + boxW + gap, cy);
      ctx.lineTo(x + boxW + gap - 8, cy - 5);
      ctx.lineTo(x + boxW + gap - 8, cy + 5);
      ctx.fill();
    }

    // Box
    ctx.fillStyle = layer.color + '30';
    ctx.strokeStyle = layer.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, 6);
    ctx.fill(); ctx.stroke();

    // Label
    ctx.fillStyle = '#ede8f0';
    ctx.font = '10px DM Mono, monospace';
    ctx.textAlign = 'center';
    const lines = layer.label.split('\n');
    lines.forEach((line, li) => {
      ctx.fillText(line, x + boxW / 2, cy - (lines.length === 2 ? 6 : 0) + li * 16);
    });
  });
}

function renderGenrePatterns() {
  const grid = $('gpGrid');
  if (!grid) return;
  grid.innerHTML = '';

  const features = ['Stepwise', 'Leaps', 'Syncopation', 'Complexity', 'Dynamics', 'Chromatic'];
  const genreFeatures = {
    classical:  [0.75, 0.25, 0.20, 0.55, 0.60, 0.30],
    jazz:       [0.40, 0.60, 0.80, 0.80, 0.75, 0.65],
    blues:      [0.55, 0.45, 0.70, 0.60, 0.80, 0.55],
    ambient:    [0.85, 0.15, 0.10, 0.30, 0.40, 0.25],
    baroque:    [0.80, 0.20, 0.30, 0.70, 0.45, 0.35],
    romantic:   [0.50, 0.50, 0.40, 0.75, 0.90, 0.70],
  };

  const colors = { classical:'#c9a84c', jazz:'#4ecdc4', blues:'#c4607a', ambient:'#7b68ee', baroque:'#98d8c8', romantic:'#ff6b9d' };

  Object.entries(MusicModel.GENRE_PROFILES).forEach(([key, profile]) => {
    const vals = genreFeatures[key] ?? [0.5,0.5,0.5,0.5,0.5,0.5];
    const color = colors[key] ?? '#c9a84c';
    const card = document.createElement('div');
    card.className = 'gp-card';
    card.innerHTML = `<div class="gp-title">${profile.name}</div><div class="gp-bar-wrap"></div>`;
    const bw = card.querySelector('.gp-bar-wrap');
    features.forEach((feat, fi) => {
      const row = document.createElement('div');
      row.className = 'gp-row';
      row.innerHTML = `
        <span class="gp-row-label">${feat}</span>
        <div class="gp-bar-track">
          <div class="gp-bar-fill" style="width:${Math.round(vals[fi]*100)}%;background:${color}"></div>
        </div>`;
      bw.appendChild(row);
    });
    grid.appendChild(card);
  });
}

/* ══ PARTICLE SYSTEM ══ */
(function initParticles() {
  const canvas = $('particleCanvas');
  const ctx    = canvas.getContext('2d');
  let W, H, particles = [];

  function resize() {
    W = canvas.width  = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener('resize', resize);

  for (let i = 0; i < 60; i++) {
    particles.push({
      x: Math.random() * 1920, y: Math.random() * 1080,
      vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3,
      r: Math.random() * 1.5 + 0.3,
      alpha: Math.random() * 0.4 + 0.05,
      color: ['#c9a84c','#4ecdc4','#c4607a'][Math.floor(Math.random()*3)],
    });
  }

  function tick() {
    ctx.clearRect(0, 0, W, H);
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0) p.x = W; if (p.x > W) p.x = 0;
      if (p.y < 0) p.y = H; if (p.y > H) p.y = 0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.alpha;
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    requestAnimationFrame(tick);
  }
  tick();
})();

/* ══ INIT ══ */
setStatus('Ready', false);
