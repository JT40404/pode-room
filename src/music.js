// Pode's lullaby: loops quietly while someone's in the room.
// Browsers only allow sound after the visitor interacts, so it starts on the first click, tap or key.
// On by default; the "music" button turns it off (remembered). Pauses while the tab is hidden.
// The room can switch the mood ('pode:mood'); tracks crossfade.
import { safeStorage } from './util.js';

const TRACKS = {
  comfy: { src: '/audio/podes-lullaby.mp3', volume: 0.35, fadeIn: 2500 },
  alt: { src: '/audio/piano.mp3', volume: 0.5, fadeIn: 900 },
};

export class Music {
  constructor() {
    this.enabled = safeStorage('pode:music') !== 'off';
    this.unlocked = false; // has the visitor interacted yet
    this.mood = 'comfy';
    this.audio = {};
    this.fades = {};
    this.btn = this._button();
    this.render();

    const first = (e) => {
      if (this.btn.contains(e.target)) return; // the button handles itself
      this.unlocked = true;
      if (!this.enabled) return off();
      this.play().then((ok) => ok && off()); // if the browser still says no, the next interaction tries again
    };
    const off = () => ['pointerdown', 'keydown', 'touchstart'].forEach((t) => removeEventListener(t, first, true));
    ['pointerdown', 'keydown', 'touchstart'].forEach((t) => addEventListener(t, first, { capture: true, passive: true }));

    document.addEventListener('visibilitychange', () => {
      if (!this.enabled || !this.unlocked) return;
      if (document.hidden) this.pause(); else this.play();
    });
    addEventListener('pode:mood', (e) => this.setMood(e.detail ? 'alt' : 'comfy'));
    window.podeMusic = this; // handy from the console
  }

  _button() {
    let b = document.getElementById('btn-music');
    if (!b) {
      // the no-3D page drops the toggle row, so float a small button of our own
      b = Object.assign(document.createElement('button'), { id: 'btn-music', type: 'button', className: 'music-float' });
      document.body.append(b);
    }
    b.addEventListener('click', () => {
      this.unlocked = true;
      this.enabled = !this.enabled;
      safeStorage('pode:music', this.enabled ? 'on' : 'off');
      if (this.enabled) this.play(); else this.pause();
      this.render();
    });
    return b;
  }

  render() {
    this.btn.textContent = `music: ${this.enabled ? 'on' : 'off'}`;
    this.btn.setAttribute('aria-pressed', String(this.enabled));
  }

  _el(name) {
    if (!this.audio[name]) {
      this.audio[name] = Object.assign(new Audio(TRACKS[name].src), { loop: true, preload: name === 'comfy' ? 'auto' : 'metadata', volume: 0 });
    }
    return this.audio[name];
  }

  _fade(name, to, ms, then) {
    const a = this._el(name);
    const id = (this.fades[name] = (this.fades[name] || 0) + 1);
    const from = a.volume;
    const t0 = performance.now();
    // a plain timer, not animation frames: fades shouldn't depend on how fast the 3D room draws
    const timer = setInterval(() => {
      if (id !== this.fades[name]) return clearInterval(timer);
      const k = Math.min(1, (performance.now() - t0) / ms);
      a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k >= 1) { clearInterval(timer); then?.(); }
    }, 40);
  }

  /** resolves true once the current track is actually playing */
  async play() {
    const name = this.mood;
    const a = this._el(name);
    try {
      await a.play();
    } catch {
      return false;
    }
    if (!this.enabled || document.hidden || name !== this.mood) { this._fade(name, 0, 300, () => a.pause()); return true; }
    this._fade(name, TRACKS[name].volume, TRACKS[name].fadeIn);
    return true;
  }

  pause() {
    for (const name of Object.keys(this.audio)) this._fade(name, 0, 600, () => this.audio[name].pause());
  }

  /** swap tracks: the old one fades out (and keeps its place), the new one fades in */
  setMood(mood) {
    if (mood === this.mood) return;
    const old = this.mood;
    this.mood = mood;
    if (this.audio[old]) this._fade(old, 0, mood === 'alt' ? 500 : 1500, () => this.audio[old].pause());
    if (mood === 'alt') { const a = this._el('alt'); if (a.paused) a.currentTime = 0; }
    if (this.enabled && this.unlocked && !document.hidden) this.play();
  }
}
