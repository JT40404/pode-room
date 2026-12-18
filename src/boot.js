// iOS Safari ignores touch-action for pinch on some elements: stop its page-zoom gesture outright
for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });
// the FAQ is wired up first, before any 3D code loads, so it works even if 3D can't start
import { Faq } from './faq.js';

try { new Faq(); } catch (e) { console.error('faq', e); }

// ?debug: a small on-screen log for tracking down "the FAQ doesn't open" on someone's machine
if (new URLSearchParams(location.search).has('debug')) {
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:8px;bottom:120px;z-index:99999;max-width:min(560px,95vw);max-height:40vh;overflow:auto;background:#111;color:#7f7;font:11px/1.35 monospace;padding:6px 8px;margin:0;white-space:pre-wrap;pointer-events:auto;opacity:.92';
  const t0 = performance.now();
  const log = (m) => { box.textContent += `[${((performance.now() - t0) / 1000).toFixed(2)}s] ${m}\n`; box.scrollTop = 1e9; };
  document.addEventListener('DOMContentLoaded', () => document.body.append(box));
  if (document.body) document.body.append(box);
  log(`build ${document.querySelector('script[type=module]')?.src?.split('/').pop() || '?'} · ${innerWidth}x${innerHeight} @${devicePixelRatio} · ${navigator.userAgent.match(/Chrome\/[\d.]+|Firefox\/[\d.]+|Version\/[\d.]+ Safari/)?.[0] || ''}`);
  addEventListener('error', (e) => log(`ERROR ${e.message} @ ${String(e.filename).split('/').pop()}:${e.lineno}`));
  addEventListener('unhandledrejection', (e) => log(`REJECT ${e.reason?.message || e.reason}`));
  const watch = () => {
    const f = document.getElementById('faq');
    if (!f) return setTimeout(watch, 200);
    log('faq element found, hidden=' + f.hidden);
    new MutationObserver(() => {
      log(`faq hidden=${f.hidden} display=${getComputedStyle(f).display}`);
      if (!f.hidden) setTimeout(() => {
        const r = f.getBoundingClientRect();
        const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        log(`after 500ms: hidden=${f.hidden} rect=${[r.x, r.y, r.width, r.height].map(Math.round)} opacity=${getComputedStyle(f).opacity} center-element=${top?.id || top?.className || top?.tagName} inside-faq=${f.contains(top)}`);
        const c = f.querySelector('.faq-card'); const cr = c?.getBoundingClientRect(); const cs = c && getComputedStyle(c);
        log(`card rect=${cr ? [cr.x, cr.y, cr.width, cr.height].map(Math.round) : 'none'} display=${cs?.display} vis=${cs?.visibility} width-rule=${cs?.width} items=${f.querySelectorAll('.faq-item').length}`);
      }, 500);
    }).observe(f, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
    for (const b of document.querySelectorAll('#btn-faq, .faq-open')) {
      b.addEventListener('pointerdown', () => log(`pointerdown on ${b.id}`), true);
      b.addEventListener('click', () => log(`click on ${b.id}`), true);
    }
    document.addEventListener('click', (e) => { if (!e.target.closest('#btn-faq,.faq-open')) return; setTimeout(() => log(`1s after click: faq hidden=${f.hidden}`), 1000); });
  };
  watch();
}

// keep --dock-h equal to the bottom dock's height so toasts and the fallback picture sit above it
const dock = document.getElementById('dock');
if (dock && 'ResizeObserver' in window) {
  new ResizeObserver(() => document.documentElement.style.setProperty('--dock-h', `${Math.ceil(dock.getBoundingClientRect().height)}px`)).observe(dock);
}
// Picks the 3D room or a simple fallback for browsers that can't draw 3D.
function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

const room = webglAvailable()
  ? import('./main.js').catch((e) => {
    console.error(e);
    return import('./fallback.js');
  })
  : import('./fallback.js');

// pode's lullaby, once the room (3D or not) has set up its buttons
room.finally(() => import('./music.js').then(({ Music }) => new Music()).catch((e) => console.error('music', e)));
