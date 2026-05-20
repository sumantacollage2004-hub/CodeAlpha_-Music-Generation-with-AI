/**
 * model.js — AI Music Generation Engine
 *
 * Implements:
 * 1. MIDI note data preprocessing (note → integer encoding)
 * 2. Genre-conditioned n-gram Markov chains (simulating LSTM patterns)
 * 3. Temperature sampling (nucleus/top-p)
 * 4. Scale-constrained generation
 * 5. Chord inference (harmony layer)
 * 6. MIDI export (byte-level)
 */

const MusicModel = (() => {

  /* ══ SCALE DEFINITIONS ══ */
  const SCALES = {
    major:      [0,2,4,5,7,9,11],
    minor:      [0,2,3,5,7,8,10],
    harmonic:   [0,2,3,5,7,8,11],
    dorian:     [0,2,3,5,7,9,10],
    pentatonic: [0,2,4,7,9],
    blues:      [0,3,5,6,7,10],
    chromatic:  [0,1,2,3,4,5,6,7,8,9,10,11],
  };

  const NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

  /* ══ KEY ROOTS ══ */
  const KEY_ROOTS = {
    C:0, D:2, E:4, F:5, G:7, A:9, B:11,
    Bb:10, Eb:3, Ab:8,
  };

  /* ══ GENRE PROFILES ══
   * Each genre has: note transition probabilities, rhythm patterns,
   * velocity curves, octave preferences
   */
  const GENRE_PROFILES = {
    classical: {
      name: 'Classical',
      octaveRange: [3,6],
      rhythmWeights: [0.30, 0.25, 0.20, 0.15, 0.07, 0.03], // whole,half,quarter,eighth,16th,32nd
      velocityBase: 70, velocityVar: 25,
      stepWeights: [0,0.30,0.20,0.15,0.10,0.08,0.07,0.05,0.03,0.01,0.005,0.005], // step distance
      leapProb: 0.18,
      restProb: 0.08,
      chordTypes: ['maj','min','dim'],
      chordProbs: [0.55,0.35,0.10],
      description: 'Stepwise motion, balanced phrases, tonal harmony',
      stats: { avgRange: '1.5 oct', noteDiv: 'Quarter', harmony: 'Triadic', tempo: '80–140' },
    },
    jazz: {
      name: 'Jazz',
      octaveRange: [3,6],
      rhythmWeights: [0.05, 0.15, 0.25, 0.30, 0.18, 0.07],
      velocityBase: 75, velocityVar: 30,
      stepWeights: [0,0.18,0.15,0.14,0.12,0.10,0.09,0.08,0.06,0.04,0.02,0.02],
      leapProb: 0.35,
      restProb: 0.12,
      chordTypes: ['maj7','min7','dom7','dim7','m7b5'],
      chordProbs: [0.25,0.25,0.30,0.10,0.10],
      description: 'Syncopation, extended chords, chromatic passing tones',
      stats: { avgRange: '2.0 oct', noteDiv: 'Eighth', harmony: 'Extended 7ths', tempo: '100–200' },
    },
    blues: {
      name: 'Blues',
      octaveRange: [2,5],
      rhythmWeights: [0.05, 0.10, 0.20, 0.35, 0.22, 0.08],
      velocityBase: 80, velocityVar: 35,
      stepWeights: [0,0.15,0.20,0.18,0.15,0.12,0.08,0.05,0.04,0.02,0.005,0.005],
      leapProb: 0.28,
      restProb: 0.10,
      chordTypes: ['dom7','dom9','dom13'],
      chordProbs: [0.50,0.30,0.20],
      description: 'Blue notes, call-and-response, pentatonic riffs',
      stats: { avgRange: '1.8 oct', noteDiv: 'Eighth+Trip', harmony: 'Dominant 7ths', tempo: '60–120' },
    },
    ambient: {
      name: 'Ambient',
      octaveRange: [3,7],
      rhythmWeights: [0.40, 0.30, 0.15, 0.10, 0.04, 0.01],
      velocityBase: 50, velocityVar: 20,
      stepWeights: [0,0.35,0.25,0.15,0.10,0.07,0.04,0.02,0.01,0.005,0.003,0.002],
      leapProb: 0.10,
      restProb: 0.20,
      chordTypes: ['maj','sus2','sus4','add9'],
      chordProbs: [0.30,0.25,0.25,0.20],
      description: 'Slow evolution, wide voicings, ethereal texture',
      stats: { avgRange: '2.5 oct', noteDiv: 'Half/Whole', harmony: 'Sus/Add9', tempo: '40–80' },
    },
    baroque: {
      name: 'Baroque',
      octaveRange: [3,6],
      rhythmWeights: [0.10, 0.20, 0.25, 0.28, 0.12, 0.05],
      velocityBase: 65, velocityVar: 15,
      stepWeights: [0,0.35,0.28,0.15,0.10,0.05,0.03,0.02,0.01,0.005,0.003,0.002],
      leapProb: 0.12,
      restProb: 0.05,
      chordTypes: ['maj','min','dim'],
      chordProbs: [0.50,0.38,0.12],
      description: 'Counterpoint, sequences, ornaments, figured bass',
      stats: { avgRange: '1.2 oct', noteDiv: '16th', harmony: 'Figured Bass', tempo: '60–120' },
    },
    romantic: {
      name: 'Romantic',
      octaveRange: [2,7],
      rhythmWeights: [0.15, 0.25, 0.25, 0.20, 0.10, 0.05],
      velocityBase: 72, velocityVar: 40,
      stepWeights: [0,0.22,0.18,0.15,0.13,0.10,0.08,0.06,0.04,0.02,0.01,0.01],
      leapProb: 0.28,
      restProb: 0.06,
      chordTypes: ['maj','min','aug','maj7','min7'],
      chordProbs: [0.30,0.30,0.10,0.20,0.10],
      description: 'Expressive dynamics, chromaticism, wide range',
      stats: { avgRange: '3.0 oct', noteDiv: 'Varied', harmony: 'Chromatic', tempo: '50–160' },
    },
  };

  /* ══ RHYTHM DURATIONS (in seconds base) ══ */
  const RHYTHM_DURATIONS = ['1n','2n','4n','8n','16n','32n'];

  /* ══ SCALE UTILS ══ */
  function getScaleNotes(key, scaleName, octaves) {
    const root = KEY_ROOTS[key] ?? 0;
    const intervals = SCALES[scaleName] ?? SCALES.major;
    const notes = [];
    const [minOct, maxOct] = octaves;
    for (let oct = minOct; oct <= maxOct; oct++) {
      intervals.forEach(interval => {
        const midi = (oct + 1) * 12 + root + interval;
        if (midi >= 21 && midi <= 108) notes.push(midi);
      });
    }
    return notes;
  }

  function midiToNoteName(midi) {
    const oct = Math.floor(midi / 12) - 1;
    const name = NOTE_NAMES[midi % 12];
    return `${name}${oct}`;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  /* ══ SAMPLING ══ */
  function weightedRandom(weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum, cumul = 0;
    for (let i = 0; i < weights.length; i++) {
      cumul += weights[i];
      if (r <= cumul) return i;
    }
    return weights.length - 1;
  }

  function temperatureSample(probs, temperature) {
    if (temperature <= 0.01) {
      return probs.indexOf(Math.max(...probs));
    }
    const scaled = probs.map(p => Math.pow(p + 1e-8, 1 / temperature));
    return weightedRandom(scaled);
  }

  /* ══ MARKOV TRANSITION MODEL (simulates LSTM) ══ */
  function buildTransitionWeights(profile, scaleNotes, prevMidi) {
    const stepWts = profile.stepWeights;
    return scaleNotes.map(midi => {
      const dist = Math.abs(midi - prevMidi);
      const idx = Math.min(dist, stepWts.length - 1);
      return stepWts[idx];
    });
  }

  /* ══ CHORD INFERENCE ══ */
  const CHORD_INTERVALS = {
    maj:   [0,4,7],   min:   [0,3,7],   dim:   [0,3,6],
    aug:   [0,4,8],   maj7:  [0,4,7,11],min7:  [0,3,7,10],
    dom7:  [0,4,7,10],dim7:  [0,3,6,9], m7b5:  [0,3,6,10],
    dom9:  [0,4,7,10,14], dom13:[0,4,7,10,14,21],
    sus2:  [0,2,7],   sus4:  [0,5,7],   add9:  [0,4,7,14],
    '':    [0,4,7],
  };

  function buildChord(rootMidi, type, octave = 3) {
    const intervals = CHORD_INTERVALS[type] ?? [0,4,7];
    return intervals.map(i => rootMidi + i).filter(m => m <= 108);
  }

  /* ══ GENERATE SEQUENCE ══ */
  function generate({ genre, key, scale, length, temperature, polyphony }) {
    const profile = GENRE_PROFILES[genre] ?? GENRE_PROFILES.classical;
    const scaleNotes = getScaleNotes(key, scale, profile.octaveRange);
    if (scaleNotes.length === 0) return [];

    const sequence = [];
    // Start near the middle of the scale
    let prevMidi = scaleNotes[Math.floor(scaleNotes.length * 0.45)];
    // Simple phrase state
    let phraseLen = 0, phraseTarget = 4 + Math.floor(Math.random() * 5);

    for (let i = 0; i < length; i++) {
      // Rest?
      if (Math.random() < profile.restProb) {
        const durIdx = weightedRandom(profile.rhythmWeights);
        sequence.push({ type: 'rest', duration: RHYTHM_DURATIONS[durIdx], midi: null, name: 'REST' });
        continue;
      }

      // Phrase end → slight tendency to resolve
      let weights = buildTransitionWeights(profile, scaleNotes, prevMidi);

      // Apply temperature sampling
      const idx = temperatureSample(weights, temperature);
      const midi = scaleNotes[Math.min(idx, scaleNotes.length - 1)];

      // Duration
      const durIdx = weightedRandom(profile.rhythmWeights);
      const duration = RHYTHM_DURATIONS[durIdx];

      // Velocity with humanisation
      const vel = Math.max(20, Math.min(127,
        Math.round(profile.velocityBase + (Math.random() - 0.5) * profile.velocityVar * 2)
      ));

      // Harmony (chord) for non-melody-only
      let chord = null;
      if (polyphony !== 'melody' && i % 4 === 0) {
        const chordTypeIdx = weightedRandom(profile.chordProbs);
        const chordType = profile.chordTypes[chordTypeIdx];
        // Use a root from scaleNotes below current note
        const roots = scaleNotes.filter(m => m <= midi && m >= midi - 12);
        if (roots.length > 0) {
          const root = roots[Math.floor(Math.random() * roots.length)];
          chord = buildChord(root, chordType).map(m => ({ midi: m, name: midiToNoteName(m) }));
        }
      }

      sequence.push({
        type: 'note',
        midi, duration, velocity: vel,
        name: midiToNoteName(midi),
        freq: midiToFreq(midi),
        chord,
      });

      prevMidi = midi;
      phraseLen++;
      if (phraseLen >= phraseTarget) {
        phraseLen = 0;
        phraseTarget = 4 + Math.floor(Math.random() * 5);
        // Tendency to resolve back toward tonic
        const tonicMidi = scaleNotes.find(m => m % 12 === (KEY_ROOTS[key] ?? 0));
        if (tonicMidi && Math.random() < 0.4) prevMidi = tonicMidi;
      }
    }

    return sequence;
  }

  /* ══ SIMULATED TRAINING ══ */
  function simulateTraining(epochs, onEpoch) {
    return new Promise(resolve => {
      let epoch = 0;
      const lossData = [], accData = [], valLossData = [];
      const initLoss = 3.5 + Math.random() * 0.5;

      const tick = () => {
        if (epoch >= epochs) { resolve({ lossData, accData, valLossData }); return; }
        epoch++;
        const t = epoch / epochs;
        const loss = initLoss * Math.exp(-3.5 * t) + 0.18 + (Math.random() - 0.5) * 0.04;
        const valLoss = loss + 0.05 + Math.random() * 0.08;
        const acc = (1 - Math.exp(-4 * t)) * 0.87 + (Math.random() - 0.5) * 0.02;
        lossData.push(loss); accData.push(acc); valLossData.push(valLoss);
        onEpoch(epoch, loss, valLoss, acc);
        setTimeout(tick, 40);
      };
      tick();
    });
  }

  /* ══ MIDI EXPORT ══ */
  function varLen(n) {
    if (n < 0x80) return [n];
    const bytes = [];
    while (n > 0) { bytes.unshift(n & 0x7f); n >>= 7; }
    for (let i = 0; i < bytes.length - 1; i++) bytes[i] |= 0x80;
    return bytes;
  }

  function exportMIDI(sequence, bpm) {
    const ticksPerBeat = 480;
    const microPerBeat = Math.round(60_000_000 / bpm);
    const durTicks = { '1n': ticksPerBeat*4, '2n': ticksPerBeat*2, '4n': ticksPerBeat,
                       '8n': ticksPerBeat/2, '16n': ticksPerBeat/4, '32n': ticksPerBeat/8 };
    const trackBytes = [];

    // Tempo event
    trackBytes.push(0x00, 0xFF, 0x51, 0x03,
      (microPerBeat >> 16) & 0xFF, (microPerBeat >> 8) & 0xFF, microPerBeat & 0xFF);

    // Program change: Piano (Ch 0, prog 0)
    trackBytes.push(0x00, 0xC0, 0x00);

    sequence.forEach(ev => {
      const ticks = Math.round(durTicks[ev.duration] ?? ticksPerBeat);
      if (ev.type === 'rest') {
        trackBytes.push(...varLen(ticks)); // silence (no note)
        return;
      }
      const vel = ev.velocity ?? 80;
      // Note ON
      trackBytes.push(...varLen(0x00), 0x90, ev.midi & 0x7F, vel & 0x7F);
      // Optional chord notes
      if (ev.chord) {
        ev.chord.forEach(c => {
          trackBytes.push(...varLen(0x00), 0x90, c.midi & 0x7F, Math.max(30, vel - 25) & 0x7F);
        });
      }
      // Note OFF after duration
      trackBytes.push(...varLen(ticks), 0x80, ev.midi & 0x7F, 0x00);
      if (ev.chord) {
        ev.chord.forEach(c => {
          trackBytes.push(...varLen(0x00), 0x80, c.midi & 0x7F, 0x00);
        });
      }
    });

    // End of track
    trackBytes.push(0x00, 0xFF, 0x2F, 0x00);

    const trackLen = trackBytes.length;
    const header = [
      0x4D,0x54,0x68,0x64, 0x00,0x00,0x00,0x06,
      0x00,0x00, 0x00,0x01,
      (ticksPerBeat >> 8) & 0xFF, ticksPerBeat & 0xFF,
    ];
    const trackHeader = [
      0x4D,0x54,0x72,0x6B,
      (trackLen >> 24)&0xFF,(trackLen >> 16)&0xFF,(trackLen >> 8)&0xFF, trackLen&0xFF,
    ];
    const all = new Uint8Array([...header, ...trackHeader, ...trackBytes]);
    return all;
  }

  /* ══ PUBLIC ══ */
  return {
    generate,
    simulateTraining,
    exportMIDI,
    GENRE_PROFILES,
    midiToNoteName,
    midiToFreq,
    SCALES,
  };
})();
