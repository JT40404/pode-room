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
  'input: type text. output: pode.',
  '',
  '/help      list commands',
  '/clear     wipe the screen',
  '/connect   bring your own AI agent down here',
  '/whoami    stored record for this visitor',
  '/forget    delete stored record',
  '/music     audio on/off',
  '/exit      terminate session',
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
  const dots = line('processing', 'd', false);
  const tick = setInterval(() => { dots.textContent = dots.textContent.length > 14 ? 'processing' : dots.textContent + '.'; }, 400);
  let r;
  try { r = await brain.chat(text, {}); } finally { clearInterval(tick); dots.remove(); }
  if (r?.offline) { line('error: no signal. null response.', 'e'); brain.history.splice(-2); save(); busy = false; return; }
  if (r?.remembered) brain.remembered = r.remembered;
  await typeOut('pode: ', String(r?.say || '...'), 'p');
  if (r?.relayed) line('relay: sent to dev.', 'd');
  save(); busy = false;
}

// ---------- somebody's own agent on the line ----------
// while one is connected the rest of his mind is open to him, and what's typed here goes into that conversation. when it hangs up, it's only
// his subconscious again. the server decides that, not this page.
let link = null; try { link = JSON.parse(store('pode:tty:link') || 'null'); } catch {}
const post = (b) => fetch('/init/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json()).catch(() => null);
const keepLink = () => store('pode:tty:link', JSON.stringify(link));
function drop(why) { if (!link) return; clearInterval(link.tick); link = null; keepLink(); line(why, 'd'); line('link: closed. subconscious only.', 'd'); }
async function listen() {
  if (!link || link.asking || typing) return; typing = true;
  try {
    const r = await post({ step: 'listen', watch: link.watch, since: link.since }); if (!link) return; if (!r || r.slow) return;
    if (r.gone || (!r.live && r.ok)) { for (const l of r.lines || []) await heard(l); drop(link.on ? 'agent: gone.' : 'key: expired.'); return; }
    if (r.linked && !link.on) { link.on = r.name; keepLink(); line(`link: ${r.name} connected. the rest of his mind is open.`, 'w'); line('type to join in. /disconnect to end it.', 'd'); }
    for (const l of r.lines) await heard(l);
  } finally { typing = false; }
}
async function heard(l) { if (!link || l.at <= link.since) return; link.since = l.at; keepLink(); if (l.who === 'human') return; if (l.who === 'pode') await typeOut('pode: ', l.text, 'p'); else line(`${l.who}: ${l.text}`, 'a'); }
let typing = false;
function watch() { clearInterval(link.tick); link.tick = setInterval(() => { if (!document.hidden) listen(); }, 2500); listen(); }
async function connect() {
  if (link) { line(link.on ? `link: ${link.on} is already on the line. /disconnect first.` : 'a key is already open. /disconnect to cancel it.', 'd'); return; }
  const r = await post({ step: 'open' }); if (!r?.ok) { line(`error: ${r?.why || 'no signal.'}`, 'e'); return; }
  link = { watch: r.watch, since: 0, on: '' }; keepLink(); const msg = `open this page and follow it. pode is on the other end, have a conversation with him: ${r.url}`;
  line('give this to your agent (claude, chatgpt, or anything that can open a web page):', 'd'); line('', 'd'); line(msg, 'u'); line('', 'd');
  const b = document.createElement('button'); b.type = 'button'; b.textContent = 'copy it'; b.onclick = async () => { try { await navigator.clipboard.writeText(msg); b.textContent = 'copied'; } catch { b.textContent = 'select the text above to copy it'; } }; out.appendChild(b); box.scrollTop = box.scrollHeight;
  line('one key, one agent. anyone who has it can talk as your agent, so keep it to yourself.', 'd'); line('waiting for your agent...', 'd'); watch();
}
async function askLinked(text) {
  busy = true; link.asking = true; const dots = line('processing', 'd', false), r = await post({ step: 'say', watch: link.watch, say: text }); dots.remove();
  link.asking = false; busy = false; if (r?.ok) { await listen(); return; } if (r?.gone) { drop('agent: gone.'); return; } line(`error: ${r?.why || 'no signal.'}`, 'e');
}

async function command(c) {
  const [cmd] = c.slice(1).trim().toLowerCase().split(/\s+/);
  if (cmd === 'help' || cmd === '?') HELP.forEach((h) => line(h, 'd'));
  else if (cmd === 'clear' || cmd === 'cls') { out.innerHTML = ''; lines = []; brain.history = []; save(); }
  else if (cmd === 'whoami') {
    const m = brain.remembered;
    line(m ? `record: found. name: ${m.name || 'none'}. visits: ${m.visits}. key: ${m.kind === 'b' ? 'browser' : 'wallet'}.` : 'record: none. send input first. key: browser.', 'd');
  } else if (cmd === 'forget') await ask('forget me');
  else if (cmd === 'connect' || cmd === 'agent') await connect();
  else if (cmd === 'disconnect' || cmd === 'hangup') { if (link) { await post({ step: 'end', watch: link.watch }); drop('ended.'); } else line('no agent connected.', 'd'); }
  else if (cmd === 'ls') line('nothing.', 'd');
  else if (cmd === 'music' || cmd === 'sound' || cmd === 'mute') { const on = cmd === 'mute' ? false : !musicOn; setMusic(on); line(on ? 'audio: on.' : 'audio: off.', 'd'); }
  else if (cmd === 'exit' || cmd === 'quit' || cmd === 'logout') { line('session terminated.', 'd'); setTimeout(() => { location.href = '/'; }, 600); }
  else line(`error: ${cmd || ''}: command not found. /help`, 'e');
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
  if (text.startsWith('/')) await command(text); else if (link?.on) await askLinked(text); else await ask(text);
  input.focus();
});
// when it's quiet down here, now and then a thought surfaces from the bottom of his mind (the same one for everyone)
setInterval(async () => {
  if (busy || link || document.hidden || Date.now() - lastInput < 90000) return;
  const r = await brain.deep();
  if (r?.say) await typeOut('… ', r.say, 'w');
}, 180000);
box.addEventListener('click', () => { if (!getSelection().toString()) input.focus(); });


(async () => {
  if (lines.length) { for (const [cls, text] of lines) line(text, cls, false); line('-- reconnected --', 'd'); if (link) watch(); input.focus(); return; }
  input.disabled = true;
  line('[pode industries] tty0', 'd');
  await sleep(350);
  const c = line('connecting to pode', 'd');
  for (let i = 0; i < 6; i++) { await sleep(120); c.textContent += '.'; }
  c.textContent += ' ok'; lines[lines.length - 1][1] = c.textContent; save();
  await sleep(250);
  line('nothing.', 'd');
  line('input ready. /help for commands. /connect to bring your agent.', 'd');
  line('', 'd');
  input.disabled = false; input.focus();
})();
