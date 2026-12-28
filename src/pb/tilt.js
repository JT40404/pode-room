// tilt to move: lean the phone left or right to walk, flip and fly instead of holding ◀ ▶. jump, grab and trick stay on the
// buttons. it works however the phone is held (flat, leaned back, upright, on its side): it only looks at how far the screen
// leans to one side. however you hold it when you start is "straight", so you never have to hold it perfectly level.
const R = Math.PI / 180;
export const TILT = { on: 8, off: 4.5, maxZero: 18, smooth: 0.06 }; // degrees to start moving, degrees to stop, seconds of smoothing

/** how far the screen leans to the right, in degrees (left is negative). beta, gamma: the phone's own angles; screen: how the page is turned */
export function lean(beta, gamma, screen = 0) {
  const b = beta * R, g = gamma * R, s = screen * R;
  // which way is up, seen from the phone: x to its right, y to its top
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b);
  const side = ux * Math.cos(s) - uy * Math.sin(s); // the part of "up" that points along the screen's right
  return -Math.asin(Math.max(-1, Math.min(1, side))) / R;
}
/** a lean into left / right / nothing, with a gap between starting and stopping so he doesn't stutter at the edge */
export function steer(deg, was = 0) {
  if (deg >= TILT.on) return 1;
  if (deg <= -TILT.on) return -1;
  if (was > 0 && deg > TILT.off) return 1;
  if (was < 0 && deg < -TILT.off) return -1;
  return 0;
}

export function createTilt({ win = window, store = null, onChange = () => {}, onFail = () => {} } = {}) {
  const D = win.DeviceOrientationEvent, KEY = 'pode-pb-tilt';
  const coarse = (() => { try { return win.matchMedia('(pointer: coarse)').matches; } catch { return false; } })();
  let want = false; try { want = (store || win.localStorage).getItem(KEY) === '1'; } catch {}
  let live = false, seen = 0, raw = 0, deg = 0, zero = null, dir = 0, lastAt = 0, timer = 0;
  const o = {
    supported: !!D && coarse,
    get wanted() { return want && o.supported; }, get on() { return live && seen > 0; }, get deg() { return zero == null ? 0 : deg - zero; }, get dir() { return o.on ? dir : 0; },
    keys() { return { left: o.dir < 0 ? 1 : 0, right: o.dir > 0 ? 1 : 0 }; },
    /** however the phone is held right now is straight */
    level() { zero = seen ? Math.max(-TILT.maxZero, Math.min(TILT.maxZero, deg)) : null; dir = 0; },
    /** has to be called from a tap: iPhones only share the sensor after asking, and only on a tap */
    async start() {
      if (!o.supported || live) return live;
      if (typeof D.requestPermission === 'function') {
        const r = await D.requestPermission().catch(() => 'denied');
        if (r !== 'granted') { o.set(false); onFail('denied'); return false; }
      }
      if (live) return true;
      live = true; seen = 0; zero = null; win.addEventListener('deviceorientation', read);
      clearTimeout(timer); timer = setTimeout(() => { if (live && !seen) { o.set(false); onFail('nothing'); } }, 2500);
      return true;
    },
    stop() { live = false; seen = 0; dir = 0; zero = null; clearTimeout(timer); win.removeEventListener('deviceorientation', read); onChange(); },
    set(v) { want = !!v; try { (store || win.localStorage).setItem(KEY, want ? '1' : '0'); } catch {} if (!want) o.stop(); else onChange(); },
    async toggle() { if (want) { o.set(false); return false; } o.set(true); return o.start(); },
  };
  function read(e) {
    if (e.beta == null || e.gamma == null) return;
    const angle = win.screen?.orientation?.angle ?? win.orientation ?? 0, now = (e.timeStamp || Date.now()) / 1000;
    raw = lean(e.beta, e.gamma, angle);
    deg = seen ? deg + (raw - deg) * (1 - Math.exp(-Math.min(0.2, Math.max(0.001, now - lastAt)) / TILT.smooth)) : raw;
    lastAt = now; seen++;
    if (zero == null) o.level();
    dir = steer(deg - zero, dir);
    if (seen === 1) onChange();
  }
  win.addEventListener('orientationchange', () => { seen = seen ? 1 : 0; zero = null; });
  return o;
}
