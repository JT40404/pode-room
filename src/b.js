// /b/: the live image board. reads /api/board; posting needs a signed-in wallet with enough PODE.
// the sign-in is the same one as pode's room (shared in this browser), so signing in once covers both.
import './b.css';
import { chooseWallet, signText, forgetWallet, disconnectWallet } from './wallets.js';
import { safeStorage } from './util.js';

const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const x = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) x.addEventListener(ev, fn);
    else if (k in x) x[k] = v;
    else x.setAttribute(k, v);
  }
  x.append(...kids.filter((k) => k != null && k !== false));
  return x;
};
const short = (w) => `${w.slice(0, 4)}…${w.slice(-4)}`;
const n = (x) => Number(x || 0).toLocaleString('en-US');
const params = new URLSearchParams(location.search);
const TID = Number(params.get('t')) || null;
const PAGE = Math.max(0, Number(params.get('page')) || 0);
const signInMessage = (wallet, nonce) => `pode's room wants to know it's you.\n\nsite: www.podechan.com\nwallet: ${wallet}\nnonce: ${nonce}\n\nthis only proves you own this wallet. it costs nothing and moves nothing. only sign this on www.podechan.com.`;

let session = (() => { try { const s = JSON.parse(safeStorage('pode:session') || 'null'); return s && s.exp > Date.now() ? s : null; } catch { return null; } })();
let me = null;
let contest = null; // the council bounty this thread is running, if any
let toastT = 0;

async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { ...(opts.headers || {}), ...(session ? { 'x-pode-session': session.token } : {}), ...(opts.body ? { 'content-type': 'application/json' } : {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && !j.reason) throw new Error(j.error || `error ${r.status}`);
  return j;
}
function toast(msg) {
  let t = $('#btoast');
  if (!t) { t = el('div', { id: 'btoast', className: 'keeper', style: 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9;max-width:90vw' }); document.body.append(t); }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, 5000);
}

/* ------------------------------------------------------------ wallet */

async function connect() {
  try {
    const p = await chooseWallet();
    if (!p) return;
    const r = await p.connect();
    const wallet = (r?.publicKey || p.publicKey).toString();
    const nr = await fetch('/api/auth');
    if (!nr.ok) return toast('wallet sign-in isn\'t switched on right now.');
    const { nonce } = await nr.json();
    const { signature, signed } = await signText(p, signInMessage(wallet, nonce));
    const res = await fetch('/api/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet, nonce, signature, signed }) });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || 'sign-in failed');
    session = { token: j.session, wallet, pode: !!j.pode, exp: Date.now() + 11.5 * 3600 * 1000 };
    safeStorage('pode:session', JSON.stringify(session));
    await refreshMe();
  } catch (e) {
    forgetWallet();
    const m = String(e?.message || e);
    toast(/reject|cancel|denied|closed/i.test(m) ? 'sign-in cancelled.' : `couldn't sign in: ${m.slice(0, 80)}`);
  }
}
async function disconnect() {
  try { await disconnectWallet(); } catch { /* fine */ }
  try { localStorage.removeItem('pode:session'); } catch { /* fine */ }
  session = null;
  await refreshMe();
}

async function refreshMe() {
  try { me = await api('/api/board?view=me'); } catch { me = { ok: false, reason: 'the board is unreachable right now' }; }
  $('#minhold').textContent = n(me.minHold || 1_000_000);
  renderWallet();
  renderForm();
  if (me.admin) renderKeeper();
}

function renderWallet() {
  const box = $('#wallet');
  box.replaceChildren();
  if (!session) {
    box.append(el('button', { type: 'button', textContent: 'connect wallet to post', on: { click: connect } }), el('span', { className: 'hint', textContent: 'signing in is free and moves nothing.' }));
    return;
  }
  box.append(el('span', { textContent: `signed in as ${short(session.wallet)}${me?.admin ? ' (keeper)' : ''}` }),
    me?.ok ? el('span', { className: 'ok', textContent: `· can post${me.balance != null ? ` (${n(Math.floor(me.balance))} PODE)` : ''}` }) : el('span', { className: 'no', textContent: `· ${me?.reason || 'checking…'}` }),
    el('button', { type: 'button', textContent: 'disconnect', on: { click: disconnect } }));
}

/* ------------------------------------------------------------ the post form */

let pendingImage = null;

/** shrink in the browser before sending: 1600px max, webp (jpeg where webp isn't supported) */
async function shrink(file) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('png, jpg, webp or gif only');
  if (file.size > 12 * 1024 * 1024) throw new Error('that file is over 12MB');
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let url = c.toDataURL('image/webp', 0.86);
  if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.86);
  if (url.length > 3.9 * 1024 * 1024) url = c.toDataURL('image/jpeg', 0.7);
  return { url, name: file.name, w: c.width, h: c.height };
}

function renderForm() {
  const box = $('#formbox');
  box.replaceChildren();
  pendingImage = null;
  const isReply = !!TID;
  const title = el('p', { className: 'gate', textContent: isReply ? `返信 · reply to No.${TID}` : 'new thread' });
  if (!me?.ok) {
    box.append(el('div', { className: 'pf' }, title, el('p', { className: 'gate', textContent: session ? (me?.reason || 'checking your wallet…') : `connect a wallet holding ${n(me?.minHold || 1_000_000)} PODE to post. reading is open to everyone.` })));
    return;
  }
  const subject = el('input', { type: 'text', maxLength: 80, placeholder: 'optional' });
  const text = el('textarea', { maxLength: 2000, placeholder: '>be pode' });
  const preview = el('div', { className: 'tpreview', hidden: true });
  text.addEventListener('input', () => { const v = text.value; preview.hidden = !/(^|\n)\s*>/.test(v); if (!preview.hidden) preview.replaceChildren(el('span', { className: 'hint', textContent: 'preview: ' }), body(v, TID)); });
  const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
  const prev = el('img', { className: 'preview', hidden: true, alt: '' });
  const fileNote = el('p', { className: 'note', textContent: me.images ? 'images are shrunk, stripped of hidden data, and checked by pode before they appear. gifs post as a still.' : 'images aren\'t switched on yet. text replies only for now.' });
  file.disabled = !me.images;
  file.addEventListener('change', async () => {
    pendingImage = null; prev.hidden = true;
    const f = file.files?.[0];
    if (!f) return;
    try { pendingImage = await shrink(f); prev.src = pendingImage.url; prev.hidden = false; } catch (e) { file.value = ''; toast(e.message); }
  });
  const btn = el('button', { type: 'submit', textContent: isReply ? '返信する · post reply' : 'スレッドを立てる · start thread' });
  const form = el('form', { className: 'pf' }, title,
    isReply ? null : el('div', { className: 'row' }, el('label', { textContent: '題名' }), subject),
    el('div', { className: 'row' }, el('label', { textContent: 'コメント' }), el('div', {}, text, preview)),
    el('div', { className: 'row' }, el('label', { textContent: '添付File' }), el('div', {}, file, prev, fileNote)),
    el('div', { className: 'sub' }, el('span', { className: 'hint', textContent: isReply ? '' : 'a new thread needs an image.' }), btn));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!isReply && !pendingImage) return toast('a new thread needs an image.');
    btn.disabled = true;
    btn.textContent = pendingImage ? 'pode is checking the image…' : 'posting…';
    try {
      const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'post', thread: TID, subject: subject.value, text: text.value, image: pendingImage?.url || null }) });
      if (!j.ok) { toast(j.reason || 'didn\'t post'); return; }
      if (!isReply) { location.href = `/b/?t=${j.tid}`; return; }
      text.value = ''; file.value = ''; pendingImage = null; prev.hidden = true; preview.hidden = true;
      await load();
      document.getElementById(`p${j.no}`)?.scrollIntoView({ block: 'center' });
    } catch (e) { toast(e.message); } finally { btn.disabled = false; btn.textContent = isReply ? '返信する · post reply' : 'スレッドを立てる · start thread'; }
  });
  box.append(form);
}

/* ------------------------------------------------------------ posts */

const DAYS = ['日', '月', '火', '水', '木', '金', '土'];
function futabaDate(ms) {
  const d = new Date(ms);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getFullYear() % 100)}/${p(d.getMonth() + 1)}/${p(d.getDate())}(${DAYS[d.getDay()]})${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** greentext: the line starts with '>' (after any spaces) and isn't a >>No. quote */
export const isGreen = (line) => /^\s*>(?!>\d)/.test(line);

/** greentext and >>quotes, built as nodes (never innerHTML) */
function body(text, tid) {
  const bq = el('blockquote');
  const lines = String(text || '').split('\n');
  lines.forEach((line, i) => {
    const span = el('span', { className: isGreen(line) ? 'gt' : '' });
    let last = 0;
    for (const m of line.matchAll(/>>(\d{1,10})/g)) {
      span.append(line.slice(last, m.index));
      const no = m[1];
      span.append(el('a', { className: 'ql', href: TID ? `#p${no}` : `/b/?t=${tid}#p${no}`, textContent: m[0], on: { mouseenter: () => document.getElementById(`p${no}`)?.classList.add('hl'), mouseleave: () => document.getElementById(`p${no}`)?.classList.remove('hl') } }));
      last = m.index + m[0].length;
    }
    span.append(line.slice(last));
    bq.append(span);
    if (i < lines.length - 1) bq.append('\n');
  });
  return bq;
}

function actions(p) {
  const box = el('span', { className: 'act' });
  const link = (label, fn) => el('a', { textContent: `[${label}]`, on: { click: (e) => { e.preventDefault(); fn(); } } });
  if (p.entry) {
    const open = contest && !contest.settled && Date.now() < contest.endsAt;
    box.append(el('span', { className: 'votes', textContent: ` ${p.votes} vote${p.votes === 1 ? '' : 's'} ` }));
    if (open) box.append(link('vote', async () => {
      try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'cvote', no: p.no }) }); toast(j.ok ? `voted for No.${p.no}. you can change it until the contest closes.` : (j.reason || 'didn\'t work')); if (j.ok) await load(); } catch (e) { toast(e.message); }
    }), ' ');
  }
  if (!p.deleted) box.append(link('report', async () => {
    if (!confirm(`report No.${p.no} for review? posts reported by two signed-in wallets are hidden until the keeper looks.`)) return;
    try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'report', no: p.no }) }); toast(j.ok ? (j.hidden ? 'reported. it\'s hidden for review now.' : j.already ? 'you already reported it.' : 'reported. thanks.') : (j.reason || 'didn\'t work')); if (j.hidden) await load(); } catch (e) { toast(e.message); }
  }));
  if (me?.admin) {
    const mod = async (action, ask) => {
      if (ask && !confirm(ask)) return;
      try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'mod', action, no: p.no }) }); toast(j.ok ? 'done' : (j.reason || 'didn\'t work')); await load(); if (me.admin) renderKeeper(); } catch (e) { toast(e.message); }
    };
    if (!p.deleted) box.append(' ', link('del', () => mod('delete', `delete No.${p.no}${p.op ? ' and lock its thread' : ''}?`)));
    if (p.op) box.append(' ', link('del thread', () => mod('deletethread', `delete the whole thread No.${p.no}? this can't be undone.`)));
    box.append(' ', link('ban', () => mod('ban', `ban the wallet behind No.${p.no} from posting?`)), ' ', link('unban', () => mod('unban')));
    if (p.hidden) box.append(' ', link('unhide', () => mod('unhide')));
  }
  return box;
}

function postNode(p, { inIndex = false, replies = 0 } = {}) {
  const meta = el('div', { className: 'meta' },
    p.subject ? el('span', { className: 'subj', textContent: `${p.subject} ` }) : null,
    el('span', { className: 'nm', textContent: p.system ? 'pode ♪' : 'としあき' }), ` ${futabaDate(p.at)} `,
    el('span', { className: 'pid', textContent: `ID:${p.id}` }), ' ',
    el('a', { className: 'no', href: inIndex ? `/b/?t=${p.tid}#p${p.no}` : `#p${p.no}`, textContent: `No.${p.no}` }),
    p.op && inIndex ? el('span', {}, ' [', el('a', { href: `/b/?t=${p.tid}`, textContent: '返信' }), ']') : null,
    p.hidden ? el('span', { className: 'flag', textContent: me?.admin ? ` hidden (${p.reports || 0} reports)` : '' }) : null,
    actions(p));
  const parts = [];
  if (p.deleted) parts.push(meta, el('blockquote', { className: 'gone', textContent: '[this post was deleted]' }));
  else if (p.hidden && !me?.admin) parts.push(meta, el('blockquote', { className: 'gone', textContent: '[hidden for review after reports]' }));
  else {
    if (p.img) {
      const img = el('img', { src: p.img.thumb, width: p.img.tw, height: p.img.th, alt: 'posted image', loading: 'lazy' });
      const btn = el('button', { type: 'button', className: 'thumb', title: 'click to expand' }, img);
      btn.addEventListener('click', () => { const full = btn.classList.toggle('full'); img.src = full ? p.img.url : p.img.thumb; img.removeAttribute('width'); img.removeAttribute('height'); });
      parts.push(el('div', { className: 'fileinfo' }, '画像ファイル名：', el('a', { href: p.img.url, target: '_blank', rel: 'noopener', textContent: `${p.no}.webp` }), `-(${p.img.w}x${p.img.h}, ${p.img.kb}KB)`));
      if (p.op) parts.push(meta, btn); else parts.push(btn, meta);
    } else parts.push(meta);
    parts.push(body(p.text, p.tid));
  }
  if (p.op) return el('div', { className: 'post op', id: `p${p.no}` }, ...parts, inIndex && replies ? null : null);
  return el('div', { className: 'post' }, el('span', { className: 'ar', textContent: '…' }), el('div', { className: 'rp', id: `p${p.no}` }, ...parts));
}

/* ------------------------------------------------------------ pages */

async function load() {
  const main = $('#main');
  try {
    if (TID) {
      const t = await api(`/api/board?view=thread&t=${TID}`);
      if (t.error) { main.replaceChildren(el('p', { textContent: t.error }), el('p', {}, el('a', { href: '/b/', textContent: '[戻る · back]' }))); return; }
      contest = t.contest || null;
      const banner = contest ? el('div', { className: 'contest' },
        el('b', { textContent: `council bounty · ${Math.floor(contest.pot || 0).toLocaleString('en-US')} PODE` }),
        contest.settled
          ? el('span', { textContent: ` · closed. ${contest.winners?.length ? contest.winners.map((w) => `#${w.place} No.${w.no} (${w.votes} votes)`).join(', ') : 'no winners'}` })
          : el('span', { textContent: ` · entries are replies; holders vote with [vote]. closes ${new Date(contest.endsAt).toLocaleString()}` })) : null;
      main.replaceChildren(el('p', { className: 'hint' }, el('a', { href: '/b/', textContent: '[戻る · back to /b/]' }), t.locked ? ' · this thread is locked' : ''),
        banner, el('div', { className: 'thread' }, ...t.posts.map((p) => postNode(p))));
      if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
      return;
    }
    const ix = await api(`/api/board?page=${PAGE}`);
    if (!ix.threads.length) { main.replaceChildren(el('p', { className: 'hint', textContent: 'no threads yet. holders can start the first one above.' })); return; }
    const nodes = [];
    for (const t of ix.threads) {
      if (!t.op) continue;
      nodes.push(el('div', { className: 'thread' }, t.contest?.open ? el('p', { className: 'contest', textContent: `★ council bounty contest · open until ${new Date(t.contest.until).toLocaleString()} · enter by replying` }) : null, postNode(t.op, { inIndex: true }),
        t.omitted ? el('p', { className: 'omit', textContent: `レス${t.omitted}件省略。全て読むには返信ボタンを押してください。 (${t.omitted} replies hidden, open the thread to read them)` }) : null,
        ...t.last.map((p) => postNode(p, { inIndex: true }))), el('hr'));
    }
    const pager = el('div', { className: 'pager' });
    for (let i = 0; i < ix.pages; i++) pager.append(i === ix.page ? el('b', { textContent: `[${i}]` }) : el('a', { href: `/b/?page=${i}`, textContent: `[${i}]` }), ' ');
    main.replaceChildren(...nodes, pager);
  } catch (e) {
    main.replaceChildren(el('p', { textContent: `couldn't load the board: ${e.message}` }));
  }
}

async function renderKeeper() {
  let box = $('#keeper');
  if (!box) { box = el('div', { id: 'keeper', className: 'keeper' }); $('#formbox').after(box); }
  try {
    const q = await api('/api/board?view=review');
    box.replaceChildren(el('b', { textContent: 'keeper · review' }),
      el('p', { textContent: `${q.reported.length} reported post(s) · ${q.bans} banned wallet(s). you can also use [del] [ban] [unhide] on any post.` }),
      ...q.reported.map((p) => el('div', {}, el('a', { href: `/b/?t=${p.tid}#p${p.no}`, textContent: `No.${p.no}` }), ` · ${p.reports || 0} reports${p.hidden ? ' · hidden' : ''} · "${String(p.text || '').slice(0, 80)}"`)),
      q.screened.length ? el('details', {}, el('summary', { textContent: 'recent image checks' }), ...q.screened.map((s) => el('div', { textContent: `${new Date(s.at).toLocaleString()} · ${s.verdict}${s.severe ? ' (severe, wallet banned)' : ''} · ${s.category} · ${s.wallet || ''}` }))) : null);
  } catch (e) { box.replaceChildren(el('b', { textContent: 'keeper review unavailable: ' + e.message })); }
}

refreshMe();
load();
