// No 3D in this browser: show pode's picture and keep the chat working.
import './style.css';
import { Brain } from './brain.js';
import { visitorId } from './identity.js';
import { HelpDesk } from './helpdesk.js';
import { safeStorage } from './util.js';
import { Said, readTime, holdable } from './said.js';

const $ = (s) => document.querySelector(s);
document.body.classList.add('no3d');

const stage = $('#stage');
stage.innerHTML = `
  <div class="fallback">
    <img src="/pode.webp" alt="pode, glowing on the wooden floor of his room" />
    <p>your browser can't show pode's 3D room, but you can still talk to him.</p>
  </div>`;
$('#status').textContent = 'pode is here';
const zhb = $('#zhbtn'); if (zhb) { zhb.className = 'zf'; document.body.prepend(zhb); }
$('#toggles')?.remove();
$('#hint')?.remove();

const bubble = $('#bubble');
const text = $('#bubble-text');
const said = new Said(), hold = holdable(text);
let hideT;
const hide = () => { if (hold.held) hideT = setTimeout(hide, 1500); else bubble.classList.remove('show'); };
function say(s, secs = 8) {
  said.add('pode', s, { answer: true });
  text.textContent = s; if (window.podeZh?.on) window.podeZh.wait(s).then((t) => { if (text.textContent === s) text.textContent = t; });
  bubble.classList.add('show');
  clearTimeout(hideT);
  hideT = setTimeout(hide, Math.max(secs, readTime(s, true)) * 1000);
}

const brain = new Brain();
const helpdesk = new HelpDesk({ speak: (t, s) => say(t, s), toast: () => {}, onLaunched: (d) => setTimeout(() => say(`listen to me, bean gang. $${d.symbol} just came out the laptop, paired to pode.`, 12), 12000) });
brain.visitor = visitorId();
try { const s = JSON.parse(safeStorage('pode:session') || 'null'); if (s?.token && s.exp > Date.now()) brain.session = s.token; } catch { /* ignore */ }
if (!brain.session) { const p = safeStorage('pode:pasted'); if (p) brain.pastedWallet = p; }
document.getElementById('idbar')?.remove();
const form = $('#chat');
const input = $('#chat-input');
form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const msg = input.value.trim().slice(0, 500);
  if (!msg) return;
  input.value = '';
  said.add('you', msg);
  if (helpdesk.wantsText) { helpdesk.answer(msg); input.focus(); return; }
  input.disabled = true;
  say('…', 30);
  const reply = await brain.chat(msg, { activity: 'idle', energy: 70, hunger: 40, beansOnFloor: 5, localHour: new Date().getHours() });
  input.disabled = false;
  if (reply.action === 'launch_coin') helpdesk.open(reply.launch || {}, reply.say);
  else say(reply.say, Math.min(20, 4 + reply.say.length / 12));
  input.focus();
});
say('pode was born in these conditions.', 6);
