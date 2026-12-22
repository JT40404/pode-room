// tiny synthesized sound effects. nothing to download.
import { safeStorage } from './util.js';

export class Sound {
  constructor() {
    this.enabled = safeStorage('pode:sound') !== 'off'; // on unless the visitor turned it off
    this.ctx = null;
  }
  _ctx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }
  toggle() {
    this.enabled = !this.enabled;
    safeStorage('pode:sound', this.enabled ? 'on' : 'off');
    if (this.enabled) this.croak();
    return this.enabled;
  }
  _tone({ type = 'sine', f0, f1, dur, gain = 0.12, at = 0, filter }) {
    const c = this._ctx();
    if (!c) return;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filter) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      o.connect(f);
      node = f;
    }
    node.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  croak() {
    this._tone({ type: 'sawtooth', f0: 150, f1: 85, dur: 0.13, gain: 0.14, filter: 650 });
    this._tone({ type: 'sawtooth', f0: 140, f1: 80, dur: 0.15, gain: 0.12, filter: 650, at: 0.17 });
  }
  /** a soft, woody click for buttons: a little muffled tap and a low thump, a touch different each time */
  click() {
    const c = this._ctx();
    if (!c) return;
    const now = c.currentTime;
    if (this._lastClick && now - this._lastClick < 0.04) return;
    this._lastClick = now;
    const len = Math.floor(c.sampleRate * 0.035);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
    const src = c.createBufferSource();
    src.buffer = buf;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500 + Math.random() * 300;
    const g = c.createGain();
    g.gain.value = 0.09;
    src.connect(lp).connect(g).connect(c.destination);
    src.start(now);
    const p = 1 + (Math.random() - 0.5) * 0.08;
    this._tone({ f0: 300 * p, f1: 150 * p, dur: 0.06, gain: 0.07 });
  }
  boop() { this._tone({ f0: 720, f1: 340, dur: 0.12, gain: 0.08 }); }
  gulp() { this._tone({ f0: 320, f1: 110, dur: 0.14, gain: 0.14 }); }
  power() {
    this._tone({ type: 'triangle', f0: 220, f1: 990, dur: 0.6, gain: 0.08 });
    this._tone({ f0: 660, f1: 1320, dur: 0.4, gain: 0.04, at: 0.25 });
  }
  crash() {
    const c = this._ctx();
    if (!c) return;
    const len = Math.floor(c.sampleRate * 0.9);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    const src = c.createBufferSource();
    src.buffer = buf;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const g = c.createGain();
    g.gain.value = 0.25;
    src.connect(hp).connect(g).connect(c.destination);
    src.start();
    this._tone({ type: 'sine', f0: 120, f1: 40, dur: 0.35, gain: 0.3 }); // the thud
    for (let i = 0; i < 7; i++) this._tone({ type: 'triangle', f0: 2500 + Math.random() * 2500, f1: 2000, dur: 0.08, gain: 0.03, at: 0.05 + Math.random() * 0.6 }); // tinkles
  }
  swish() { this._tone({ type: 'triangle', f0: 900, f1: 200, dur: 0.18, gain: 0.06 }); }
  babble(text) {
    const n = Math.min(26, Math.ceil(text.length / 2.5));
    for (let i = 0; i < n; i++) {
      const f = 380 + Math.random() * 260;
      this._tone({ type: 'square', f0: f, f1: f * 0.9, dur: 0.045, gain: 0.025, at: i * 0.075, filter: 1800 });
    }
  }
}
