export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
/** frame-rate independent smoothing */
export const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

export function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function weightedPick(entries) {
  const total = entries.reduce((s, [, w]) => s + Math.max(0, w), 0);
  let r = Math.random() * total;
  for (const [k, w] of entries) {
    r -= Math.max(0, w);
    if (r <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

export function safeStorage(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    return null;
  }
  return value;
}

// the keeper's sign-in button only appears on a browser that opened the private keeper link once:
// https://www.podechan.org/#k=<key>. the key is in the address after '#', so it never reaches the server or its logs,
// and only its fingerprint is in this code. this hides the button; it isn't the lock. the lock is the keeper wallet's
// signature, which the server checks on every keeper action. '#k=off' hides the button again on this browser.
const KEEPER_SHA256 = '6822f7d786e53453be7a7d8ecd793e3b65c10a77032788bfed325815d3e141a0';
const KEEPER_FLAG = 'pode:kp';
async function checkKeeperLink() {
  const m = /(?:^#|&)k=([A-Za-z0-9_-]{3,80})/.exec(location.hash || '');
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search); // take the key out of the address bar and history
  if (m[1] === 'off') { try { localStorage.removeItem(KEEPER_FLAG); } catch { /* fine */ } location.reload(); return; }
  try {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(m[1]));
    const hex = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (hex === KEEPER_SHA256) { localStorage.setItem(KEEPER_FLAG, hex.slice(0, 24)); location.reload(); }
  } catch { /* no crypto here: nothing happens */ }
}
if (typeof location !== 'undefined' && typeof crypto !== 'undefined' && crypto.subtle) {
  checkKeeperLink();
  window.addEventListener('hashchange', checkKeeperLink); // the link pasted into a tab that's already open
}

export function keeperMode() {
  try {
    localStorage.removeItem('pode:keeper'); // the old ?keeper switch, retired
    return localStorage.getItem(KEEPER_FLAG) === KEEPER_SHA256.slice(0, 24);
  } catch { return false; }
}
