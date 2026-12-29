// powerbomb's sound effects, made on the spot with Web Audio (no sound files).
// each one is layered like a real sound: a body (the pitch and weight), a transient (the click or snap at the start)
// and a tail (what rings on or rattles after), with a little random variation so repeats don't sound robotic.
// everything runs through a gentle compressor (so nothing spikes) and a small room reverb.
export function makeSfx(getCtx, getOut) {
  let bus = null, verb = null, ctxSeen = null, noiseBuf = null;
  const rnd = (a, b) => a + Math.random() * (b - a);
  function setup() {
    const a = getCtx(); if (!a) return null;
    if (ctxSeen !== a) {
      ctxSeen = a;
      const comp = a.createDynamicsCompressor();
      comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.18;
      bus = a.createGain(); bus.gain.value = 0.9;
      bus.connect(comp); comp.connect(getOut());
      // a short, soft room: decaying noise, darker as it fades
      const len = Math.floor(a.sampleRate * 0.9), ir = a.createBuffer(2, len, a.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { const k = i / len; lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.42 * k); d[i] = lp * Math.pow(1 - k, 3.2); } }
      const conv = a.createConvolver(); conv.buffer = ir;
      verb = a.createGain(); verb.gain.value = 0.32;
      verb.connect(conv); conv.connect(comp);
      const n = Math.floor(a.sampleRate * 2); noiseBuf = a.createBuffer(1, n, a.sampleRate);
      const nd = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) nd[i] = Math.random() * 2 - 1;
    }
    return a;
  }
  const out = { offset: 0 };
  const T = (a) => a.currentTime + out.offset;
  // building blocks
  function gainEnv(a, t, peak, attack, decay, curve = 'exp') {
    const g = a.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay); else g.gain.linearRampToValueAtTime(0, t + attack + decay);
    return g;
  }
  function send(node, wet = 0) { node.connect(bus); if (wet > 0) { const s = ctxSeen.createGain(); s.gain.value = wet; node.connect(s); s.connect(verb); } }
  function pan(a, node, p) { if (!a.createStereoPanner || !p) return node; const s = a.createStereoPanner(); s.pan.value = Math.max(-1, Math.min(1, p)); node.connect(s); return s; }
  function noise(a, t, dur, { type = 'bandpass', f = 1000, f2 = null, q = 1, peak = 0.3, attack = 0.002, wet = 0, p = 0 } = {}) {
    const src = a.createBufferSource(); src.buffer = noiseBuf; src.playbackRate.value = rnd(0.9, 1.1);
    const flt = a.createBiquadFilter(); flt.type = type; flt.Q.value = q; flt.frequency.setValueAtTime(f, t);
    if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = gainEnv(a, t, peak, attack, dur);
    src.connect(flt); flt.connect(g); send(pan(a, g, p), wet);
    src.start(t, Math.random() * 1.5); src.stop(t + attack + dur + 0.05);
  }
  function tone(a, t, dur, { f = 440, f2 = null, type = 'sine', peak = 0.2, attack = 0.003, wet = 0, p = 0, lp = null, glide = 'exp' } = {}) {
    const o = a.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) { if (glide === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur); else o.frequency.linearRampToValueAtTime(f2, t + dur); }
    o.detune.value = rnd(-12, 12);
    const g = gainEnv(a, t, peak, attack, dur);
    let n = o;
    if (lp) { const flt = a.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = lp; o.connect(flt); n = flt; }
    n.connect(g); send(pan(a, g, p), wet);
    o.start(t); o.stop(t + attack + dur + 0.05);
  }
  // a small bell: a sine carrier with a decaying sine modulator (FM), so it rings like metal instead of beeping
  function bell(a, t, f, { peak = 0.12, dur = 0.9, ratio = 3.5, index = 2.2, wet = 0.35, p = 0 } = {}) {
    const car = a.createOscillator(), mod = a.createOscillator(), mg = a.createGain();
    car.frequency.value = f; mod.frequency.value = f * ratio;
    mg.gain.setValueAtTime(f * index, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur * 0.6);
    mod.connect(mg); mg.connect(car.frequency);
    const g = gainEnv(a, t, peak, 0.004, dur);
    car.connect(g); send(pan(a, g, p), wet);
    car.start(t); mod.start(t); car.stop(t + dur + 0.1); mod.stop(t + dur + 0.1);
  }
  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  const note = (base, i) => base * Math.pow(2, PENTA[Math.min(i, PENTA.length - 1)] / 12);

  Object.assign(out, {
    // a springy little hop
    jump() { const a = setup(); if (!a) return; const t = T(a);
      tone(a, t, 0.16, { f: rnd(170, 190), f2: rnd(390, 430), type: 'sine', peak: 0.16 });
      tone(a, t, 0.12, { f: rnd(340, 380), f2: rnd(700, 760), type: 'triangle', peak: 0.04 });
      noise(a, t, 0.08, { type: 'lowpass', f: 900, peak: 0.06 }); },
    // hands on a guy: a soft fleshy grab
    grab() { const a = setup(); if (!a) return; const t = T(a);
      noise(a, t, 0.07, { type: 'bandpass', f: rnd(550, 700), q: 1.3, peak: 0.075 });
      tone(a, t, 0.1, { f: 150, f2: 85, peak: 0.06 });
      noise(a, t + 0.02, 0.05, { type: 'highpass', f: 2500, peak: 0.012 }); },
    // air moving: a swoosh that sweeps up
    whiff() { const a = setup(); if (!a) return; const t = T(a);
      noise(a, t, rnd(0.16, 0.22), { type: 'bandpass', f: rnd(500, 700), f2: rnd(2200, 2800), q: 1.6, peak: 0.17, attack: 0.03, p: rnd(-0.3, 0.3) }); },
    // something in the dark: a breathy hiss for a guy, a small glass chime for a table, from the side it's on. behind you is duller
    near({ side = 0, near = 0.5, glass = false, behind = false } = {}) { const a = setup(); if (!a) return; const t = T(a), v = 0.35 + near * 0.65, p = Math.max(-0.95, Math.min(0.95, side));
      if (glass) { for (const [d, f] of [[0, 2300], [0.09, 3100]]) tone(a, t + d, 0.22, { f: f * rnd(0.97, 1.03) * (behind ? 0.6 : 1), peak: 0.05 * v, wet: 0.2, p }); return; }
      noise(a, t, 0.3, { type: 'bandpass', f: behind ? 900 : 3400, f2: behind ? 600 : 2100, q: 1.4, peak: 0.2 * v, attack: 0.07, p }); noise(a, t + 0.05, 0.16, { type: 'lowpass', f: 320, peak: 0.12 * v, attack: 0.04, p }); },
    // glass cracking: a sharp tick and a couple of tiny pings
    crack() { const a = setup(); if (!a) return; const t = T(a);
      noise(a, t, 0.02, { type: 'highpass', f: 4200, peak: 0.25 });
      for (let i = 0; i < 3; i++) tone(a, t + i * 0.012, rnd(0.05, 0.11), { f: rnd(2600, 5200), type: 'sine', peak: 0.035, wet: 0.2, p: rnd(-0.4, 0.4) });
      tone(a, t, 0.05, { f: 900, f2: 500, type: 'triangle', peak: 0.04 }); },
    // glass breaking: the crash, then shards tinkling down
    shatter() { const a = setup(); if (!a) return; const t = T(a);
      noise(a, t, 0.32, { type: 'highpass', f: 2600, peak: 0.6, wet: 0.3 });
      noise(a, t, 0.12, { type: 'bandpass', f: 1400, q: 0.8, peak: 0.32 });
      tone(a, t, 0.12, { f: 220, f2: 90, peak: 0.2 });
      const n = 14;
      for (let i = 0; i < n; i++) { const dt = Math.pow(Math.random(), 1.6) * 0.55; tone(a, t + 0.02 + dt, rnd(0.05, 0.28), { f: rnd(2200, 6400), type: Math.random() < 0.5 ? 'sine' : 'triangle', peak: rnd(0.035, 0.085), wet: 0.4, p: rnd(-0.7, 0.7) }); } },
    // a body hitting something: a low thump that drops in pitch, a punchy click, a soft rumble of weight
    thud(v = 1) { const a = setup(); if (!a) return; const t = T(a); const k = Math.min(1.5, v);
      tone(a, t, 0.28 * (0.7 + k * 0.3), { f: rnd(105, 120) * (1.1 - k * 0.1), f2: 42, peak: 0.42 * k });
      noise(a, t, 0.14, { type: 'lowpass', f: 380, peak: 0.3 * k });
      noise(a, t, 0.025, { type: 'bandpass', f: 2200, q: 0.9, peak: 0.1 * k });
      if (k > 1.05) noise(a, t + 0.03, 0.4, { type: 'lowpass', f: 160, peak: 0.16 * (k - 0.8), wet: 0.25 }); },
    // a bite: two quick crunchy chomps
    chomp() { const a = setup(); if (!a) return; const t = T(a);
      for (const [d, f] of [[0, 1300], [0.085, 950]]) { noise(a, t + d, 0.06, { type: 'bandpass', f: f * rnd(0.9, 1.1), q: 2, peak: 0.45 }); tone(a, t + d, 0.06, { f: 160, f2: 90, peak: 0.2 }); }
      tone(a, t, 0.22, { f: 95, f2: 70, type: 'sawtooth', peak: 0.075, lp: 420 }); },
    // a trick landing: a soft rising bell run, longer the bigger the multiplier
    trick(n = 1) { const a = setup(); if (!a) return; const t = T(a);
      const k = Math.max(1, Math.min(5, n + 1)), base = 523.25;
      for (let i = 0; i < k; i++) bell(a, t + i * 0.065, note(base, i), { peak: 0.04, dur: 0.7, p: (i / k - 0.5) * 0.5 }); },
    // bailing: a sad slide down, and a soft flop
    bail() { const a = setup(); if (!a) return; const t = T(a);
      tone(a, t, 0.5, { f: 440, f2: 150, type: 'triangle', peak: 0.05, lp: 1400 });
      tone(a, t + 0.02, 0.5, { f: 446, f2: 152, type: 'triangle', peak: 0.025, lp: 1000 });
      out.thud(0.25); },
    // a new wave: two warm notes, like a little horn call
    wave() { const a = setup(); if (!a) return; const t = T(a);
      for (const [d, f] of [[0, 392], [0.16, 587.3]]) { tone(a, t + d, 0.32, { f, type: 'sawtooth', peak: 0.08, attack: 0.025, lp: 1300, wet: 0.25 }); tone(a, t + d, 0.32, { f: f * 1.005, type: 'sawtooth', peak: 0.052, attack: 0.025, lp: 900, wet: 0.25 }); } },
    // the nuke: a deep, wide boom with a long rumble, felt more than heard
    nuke() { const a = setup(); if (!a) return; const t = T(a);
      noise(a, t, 0.05, { type: 'highpass', f: 1800, peak: 0.3 });
      tone(a, t, 2.6, { f: 70, f2: 24, peak: 0.75 });
      tone(a, t, 1.2, { f: 140, f2: 40, type: 'triangle', peak: 0.28 });
      noise(a, t, 3.2, { type: 'lowpass', f: 600, f2: 90, peak: 0.6, attack: 0.02, wet: 0.5 });
      noise(a, t + 0.05, 1.6, { type: 'bandpass', f: 900, f2: 200, q: 0.7, peak: 0.12, wet: 0.5 });
      for (let i = 0; i < 6; i++) noise(a, t + rnd(0.2, 1.6), rnd(0.2, 0.5), { type: 'lowpass', f: rnd(150, 300), peak: rnd(0.05, 0.1), wet: 0.4, p: rnd(-0.6, 0.6) }); },
    // powering up (pode mode, a boss coming in, the warp): a shimmer rising into a bright chord
    pode() { const a = setup(); if (!a) return; const t = T(a);
      noise(a, t, 0.55, { type: 'bandpass', f: 400, f2: 4200, q: 2.2, peak: 0.07, attack: 0.25, wet: 0.4 });
      [0, 2, 4, 5].forEach((i, j) => bell(a, t + 0.08 + j * 0.07, note(392, i), { peak: 0.06, dur: 1.0, ratio: 2.0, index: 1.4, p: (j - 1.5) * 0.25 })); },
  });
  return out;
}
