// pode's hidden terminal: no room, no picture, just text. it talks to the same pode as his room (same memory, same
// "tell the dev" relay, same limits), through /api/pode. not linked anywhere.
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
try { lines = JSON.parse(store('pode:tty') || '[]'); } catch { lines = []; }
try { brain.history = JSON.parse(store('pode:tty:h') || '[]'); } catch {}
function save() { store('pode:tty', JSON.stringify(lines.slice(-80))); store('pode:tty:h', JSON.stringify(brain.history.slice(-32))); }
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
  '/think     what pode is thinking right now',
  '/ls        where else pode lives',
  '/exit      leave',
];
const LS = ['/          the board', '/room/     his room', '/powerbomb/  the game', '/robopode/  his body lab', '/podemap/  his road to independence', '/faq/      the faq'];

let busy = false, lastInput = Date.now(), lastThought = null;
const past = []; let pastAt = 0;

async function ask(text) {
  busy = true;
  const dots = line('pode is typing', 'd', false);
  const tick = setInterval(() => { dots.textContent = dots.textContent.length > 18 ? 'pode is typing' : dots.textContent + '.'; }, 400);
  let r;
  try { r = await brain.chat(text, {}); } finally { clearInterval(tick); dots.remove(); }
  if (r?.offline) line('(no line to pode right now. this is just his phrasebook talking.)', 'e');
  if (r?.remembered) brain.remembered = r.remembered;
  await typeOut('pode: ', String(r?.say || '...'), 'p');
  if (r?.relayed) line('(passed to the dev.)', 'd');
  save(); busy = false;
}

async function command(c) {
  const [cmd] = c.slice(1).trim().toLowerCase().split(/\s+/);
  if (cmd === 'help' || cmd === '?') HELP.forEach((h) => line(h, 'd'));
  else if (cmd === 'clear' || cmd === 'cls') { out.innerHTML = ''; lines = []; save(); }
  else if (cmd === 'whoami') {
    const m = brain.remembered;
    line(m ? `pode remembers you${m.name ? ` as ${m.name}` : ''}. visits: ${m.visits}. (${m.kind === 'b' ? 'by this browser' : 'by your wallet'})` : 'say something first. pode remembers people by this browser.', 'd');
  } else if (cmd === 'forget') await ask('forget me');
  else if (cmd === 'think') {
    busy = true;
    const r = await brain.think({}).catch(() => null);
    busy = false;
    if (r?.say) { lastThought = r.say; await typeOut('(pode, to himself) ', r.say, 'w'); } else line('pode isn\'t thinking anything new. or he isn\'t telling.', 'd');
  } else if (cmd === 'ls') LS.forEach((l) => line(l, 'd'));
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
box.addEventListener('click', () => { if (!getSelection().toString()) input.focus(); });

// now and then, when you've gone quiet, pode thinks out loud (his one shared train of thought, the same as in his room)
setInterval(async () => {
  if (busy || document.hidden || Date.now() - lastInput < 75000) return;
  const r = await brain.think({}).catch(() => null);
  if (r?.say && r.say !== lastThought) { lastThought = r.say; await typeOut('(pode, to himself) ', r.say, 'w'); }
}, 150000);

(async () => {
  if (lines.length) { for (const [cls, text] of lines) line(text, cls, false); line('-- reconnected --', 'd'); input.focus(); return; }
  input.disabled = true;
  line('[pode industries] tty0', 'd');
  await sleep(350);
  const c = line('connecting to pode', 'd');
  for (let i = 0; i < 6; i++) { await sleep(120); c.textContent += '.'; }
  c.textContent += ' ok'; lines[lines.length - 1][1] = c.textContent; save();
  await sleep(250);
  line('no room. no picture. just pode.', 'd');
  line('type to talk. /help for commands.', 'd');
  line('', 'd');
  input.disabled = false; input.focus();
})();
