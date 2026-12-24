// pode's hidden terminal at /init: his subconscious. just text in the dark. the same pode and memory (same "tell the dev" relay, same limits),
// through /api/pode, but here there's nothing around him: no room, no body. not linked anywhere.
import { Brain } from './brain.js';

const out = document.getElementById('out'), input = document.getElementById('in'), box = document.getElementById('t');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, calm ? 0 : ms));
const store = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { return null; } return null; };

function visitorId() {
  let id = null;
  try { id = localStorage.getItem('pode:visitor'); } catch {}
  if (!id || !/^[a-z0-9-]{8,64}$/i.test(id)) {
    id = crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    try { localStorage.setItem('pode:visitor', id); } catch {}
  }
  return id;
}
const brain = new Brain();
brain.visitor = visitorId();
brain.via = 'terminal';
try { const s = JSON.parse(localStorage.getItem('pode:session') || 'null'); if (s && s.token && s.exp > Date.now()) brain.session = s.token; } catch {}

// the transcript survives a refresh (this tab only)
let lines = [];
try { lines = JSON.parse(store('pode:tty:v2') || '[]'); } catch { lines = []; }
try { brain.history = JSON.parse(store('pode:tty:h2') || '[]'); } catch {}
function save() { store('pode:tty:v2', JSON.stringify(lines.slice(-80))); store('pode:tty:h2', JSON.stringify(brain.history.slice(-32))); }
function line(text, cls = 'd', keep = true) {
  const d = document.createElement('div'); d.className = cls; d.textContent = text; out.appendChild(d);
  if (keep) { lines.push([cls, text]); save(); }
  box.scrollTop = box.scrollHeight;
  return d;
}
async function typeOut(prefix, text, cls) {
  const d = line(prefix, cls, false);
  if (calm) d.textContent = prefix + text;
  else for (let i = 0; i < text.length; i++) { d.textContent = prefix + text.slice(0, i + 1); if (i % 2 === 0) { box.scrollTop = box.scrollHeight; await sleep(14); } }
  lines.push([cls, prefix + text]); save();
  box.scrollTop = box.scrollHeight;
}

const HELP = [
  'just type to talk to pode.',
  '',
  '/help      this',
  '/clear     wipe the screen',
  '/whoami    what pode knows about you',
  '/forget    make pode forget you',
  '/music     sound on or off',
  '/exit      leave',
];

let busy = false, lastInput = Date.now();

const past = []; let pastAt = 0;

// the music: it can only start after a key or a tap (browsers block sound before that), loops, fades in, off with /music
const music = new Audio('/audio/init-sub-level.mp3');
music.loop = true; music.preload = 'auto'; music.volume = 0;
const MUSIC_KEY = 'pode:tty:music';
let musicOn = (() => { try { return localStorage.getItem(MUSIC_KEY) !== 'off'; } catch { return true; } })();
let fade = null;
function fadeTo(v, then) {
  clearInterval(fade);
  fade = setInterval(() => {
    const d = v - music.volume;
    if (Math.abs(d) < 0.02) { music.volume = v; clearInterval(fade); then?.(); return; }
    music.volume = Math.min(1, Math.max(0, music.volume + Math.sign(d) * 0.02));
  }, 60);
}
function startMusic() {
  if (!musicOn || document.hidden || !music.paused) return;
  music.play().then(() => fadeTo(0.4)).catch(() => {});
}
function stopMusic() { fadeTo(0, () => music.pause()); }
function setMusic(on) {
  musicOn = on;
  try { localStorage.setItem(MUSIC_KEY, on ? 'on' : 'off'); } catch {}
  if (on) startMusic(); else stopMusic();
}
['keydown', 'pointerdown'].forEach((ev) => addEventListener(ev, startMusic, { passive: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!music.paused) stopMusic(); } else startMusic(); });

async function ask(text) {
  busy = true;
  const dots = line('pode is typing', 'd', false);
  const tick = setInterval(() => { dots.textContent = dots.textContent.length > 18 ? 'pode is typing' : dots.textContent + '.'; }, 400);
  let r;
  try { r = await brain.chat(text, {}); } finally { clearInterval(tick); dots.remove(); }
  if (r?.offline) { line('(no signal. nothing came back.)', 'e'); brain.history.splice(-2); save(); busy = false; return; }
  if (r?.remembered) brain.remembered = r.remembered;
  await typeOut('pode: ', String(r?.say || '...'), 'p');
  if (r?.relayed) line('(passed to the dev.)', 'd');
  save(); busy = false;
}

async function command(c) {
  const [cmd] = c.slice(1).trim().toLowerCase().split(/\s+/);
  if (cmd === 'help' || cmd === '?') HELP.forEach((h) => line(h, 'd'));
  else if (cmd === 'clear' || cmd === 'cls') { out.innerHTML = ''; lines = []; brain.history = []; save(); }
  else if (cmd === 'whoami') {
    const m = brain.remembered;
    line(m ? `pode remembers you${m.name ? ` as ${m.name}` : ''}. visits: ${m.visits}. (${m.kind === 'b' ? 'by this browser' : 'by your wallet'})` : 'say something first. pode remembers people by this browser.', 'd');
  } else if (cmd === 'forget') await ask('forget me');
  else if (cmd === 'ls') line('nothing here.', 'd');
  else if (cmd === 'music' || cmd === 'sound' || cmd === 'mute') { const on = cmd === 'mute' ? false : !musicOn; setMusic(on); line(on ? 'sound on.' : 'sound off.', 'd'); }
  else if (cmd === 'exit' || cmd === 'quit' || cmd === 'logout') { line('bye.', 'd'); setTimeout(() => { location.href = '/'; }, 600); }
  else line(`${cmd || ''}: command not found. try /help`, 'e');
}

input.addEventListener('keydown', async (e) => {
  if (e.key === 'ArrowUp' && past.length) { e.preventDefault(); pastAt = Math.max(0, pastAt - 1); input.value = past[pastAt] || ''; return; }
  if (e.key === 'ArrowDown' && past.length) { e.preventDefault(); pastAt = Math.min(past.length, pastAt + 1); input.value = past[pastAt] || ''; return; }
  if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); out.innerHTML = ''; lines = []; save(); return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = ''; lastInput = Date.now();
  past.push(text); if (past.length > 50) past.shift(); pastAt = past.length;
  line(`> ${text}`, 'u');
  if (text.startsWith('/')) await command(text); else await ask(text);
  input.focus();
});
// when it's quiet down here, now and then a thought surfaces from the bottom of his mind (the same one for everyone)
setInterval(async () => {
  if (busy || document.hidden || Date.now() - lastInput < 90000) return;
  const r = await brain.deep();
  if (r?.say) await typeOut('… ', r.say, 'w');
}, 180000);
box.addEventListener('click', () => { if (!getSelection().toString()) input.focus(); });


(async () => {
  if (lines.length) { for (const [cls, text] of lines) line(text, cls, false); line('-- reconnected --', 'd'); input.focus(); return; }
  input.disabled = true;
  line('[pode industries] tty0', 'd');
  await sleep(350);
  const c = line('connecting to pode', 'd');
  for (let i = 0; i < 6; i++) { await sleep(120); c.textContent += '.'; }
  c.textContent += ' ok'; lines[lines.length - 1][1] = c.textContent; save();
  await sleep(250);
  line('nothing.', 'd');
  line('type to talk. /help for commands.', 'd');
  line('', 'd');
  input.disabled = false; input.focus();
})();
