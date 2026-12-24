// pode's hidden terminal: just text in the dark. the same pode and memory (same "tell the dev" relay, same limits),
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

let busy = false;

// the music: "Sub-Level Intruder", looping in the dark. browsers only allow sound after you touch the page, so it fades
// in on your first key or tap. /music turns it off and on, and that's remembered
const MUSIC = { url: '/audio/init-sub-level.mp3', level: 0.45 };
let ac = null, gain = null, src = null, loading = false;
const musicOn = () => { try { return localStorage.getItem('pode:init:music') !== '0'; } catch { return true; } };
function fade(to, secs) { if (!gain) return; const n = ac.currentTime; gain.gain.cancelScheduledValues(n); gain.gain.setValueAtTime(gain.gain.value, n); gain.gain.linearRampToValueAtTime(to, n + secs); }
async function startMusic() {
  if (!musicOn() || src || loading) return;
  loading = true;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') await ac.resume();
    gain = gain || (() => { const g = ac.createGain(); g.gain.value = 0; g.connect(ac.destination); return g; })();
    const buf = await fetch(MUSIC.url).then((r) => r.arrayBuffer()).then((d) => new Promise((ok, no) => ac.decodeAudioData(d, ok, no)));
    if (!musicOn()) return;
    src = ac.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(gain); src.start();
    fade(MUSIC.level, calm ? 0.5 : 4);
  } catch { src = null; } finally { loading = false; }
}
function setMusic(on) {
  try { localStorage.setItem('pode:init:music', on ? '1' : '0'); } catch {}
  if (on) { if (src) fade(MUSIC.level, 1.5); else startMusic(); }
  else fade(0, 1);
}
const firstTouch = () => { startMusic(); window.removeEventListener('keydown', firstTouch); window.removeEventListener('pointerdown', firstTouch); };
window.addEventListener('keydown', firstTouch);
window.addEventListener('pointerdown', firstTouch);
document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) ac.suspend().catch(() => {}); else if (musicOn()) ac.resume().catch(() => {}); });
const past = []; let pastAt = 0;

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
  else if (cmd === 'music' || cmd === 'sound' || cmd === 'mute') { const on = cmd === 'mute' ? false : !musicOn(); setMusic(on); line(on ? 'sound on.' : 'sound off.', 'd'); }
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
  input.value = '';
  past.push(text); if (past.length > 50) past.shift(); pastAt = past.length;
  line(`> ${text}`, 'u');
  if (text.startsWith('/')) await command(text); else await ask(text);
  input.focus();
});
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
  line('it\'s dark.', 'd');
  line('type to talk. /help for commands.', 'd');
  line('', 'd');
  input.disabled = false; input.focus();
})();
