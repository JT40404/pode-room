// Pode's lullaby: loops quietly while someone's in the room.
// Browsers only allow sound after the visitor interacts, so it starts on the first click, tap or key.
// On by default; the "music" button turns it off (remembered). Pauses while the tab is hidden.
import { safeStorage } from './util.js';

const SRC = '/audio/podes-lullaby.mp3';
const VOLUME = 0.35;

export class Music {
  constructor() {
    this.enabled = safeStorage('pode:music') !== 'off';
    this.unlocked = false; // has the visitor interacted yet
    this.audio = null;
    this.fadeId = 0;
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

  _el() {
    if (!this.audio) {
      this.audio = Object.assign(new Audio(SRC), { loop: true, preload: 'auto', volume: 0 });
    }
    return this.audio;
  }

  _fade(to, ms, then) {
    const a = this._el();
    const id = ++this.fadeId;
    const from = a.volume;
    const t0 = performance.now();
    const step = (now) => {
      if (id !== this.fadeId) return;
      const k = Math.min(1, (now - t0) / ms);
      a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k < 1) requestAnimationFrame(step);
      else then?.();
    };
    requestAnimationFrame(step);
  }

  /** resolves true once it's actually playing */
  async play() {
    const a = this._el();
    try {
      await a.play();
    } catch {
      return false;
    }
    if (!this.enabled || document.hidden) { a.pause(); return true; }
    this._fade(VOLUME, 2500);
    return true;
  }

  pause() {
    if (!this.audio) return;
    this._fade(0, 600, () => this.audio.pause());
  }
}
