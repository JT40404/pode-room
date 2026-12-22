// /b/: the live image board. reads /api/board; anyone posts anonymously, no wallet connection.
// only the keeper signs in (from a private link, shared with pode's room) to moderate.
// contest votes are sent from the voter's own wallet app (a tiny send with the vote in the memo).
import './b.css';
import { chooseWallet, signText, forgetWallet, disconnectWallet } from './wallets.js';
import { safeStorage, keeperMode } from './util.js';
import { startXmas } from './xmas.js';
const KEEPER = keeperMode();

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
const ARCHIVE = location.pathname.startsWith('/archive'); // the read-only archive of threads that fell off the board
const signInMessage = (wallet, nonce) => `pode's room wants to know it's you.\n\nsite: www.podechan.org\nwallet: ${wallet}\nnonce: ${nonce}\n\nthis only proves you own this wallet. it costs nothing and moves nothing. only sign this on www.podechan.org.`;

let session = (() => { try { const s = JSON.parse(safeStorage('pode:session') || 'null'); return s && s.exp > Date.now() && (s.pode || KEEPER) ? s : null; } catch { return null; } })();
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
  renderWallet();
  renderForm();
  if (me.admin) renderKeeper();
}

function renderWallet() {
  const box = $('#wallet');
  box.replaceChildren();
  if (!session) {
    if (KEEPER) box.append(el('button', { type: 'button', textContent: 'keeper sign-in', on: { click: connect } }));
    return;
  }
  box.append(el('span', { textContent: `signed in as ${short(session.wallet)}${me?.admin ? ' (keeper)' : ''}` }),
    me?.ok ? el('span', { className: 'ok', textContent: `· can post${me.balance != null ? ` (${n(Math.floor(me.balance))} pode)` : ''}` }) : el('span', { className: 'no', textContent: `· ${me?.reason || 'checking…'}` }),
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
  if (ARCHIVE) { const fb = $('#formbox'); if (fb) fb.replaceChildren(); return; }
  const box = $('#formbox');
  box.replaceChildren();
  pendingImage = null;
  const isReply = !!TID;
  const title = el('p', { className: 'gate', textContent: isReply ? `返信 · reply to No.${TID}` : 'new thread' });
  if (!me?.ok) {
    box.append(el('div', { className: 'pf' }, title, el('p', { className: 'gate', textContent: me?.reason || 'checking…' })));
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
  const prize = el('input', { type: 'text', maxLength: 44, placeholder: 'your solana wallet address (optional)', autocomplete: 'off', spellcheck: false });
  const inContest = () => contest && !contest.settled && !contest.pending && Date.now() < contest.endsAt;
  const prizeNote = el('p', { className: 'note', id: 'prizenote' });
  const setPrizeNote = () => { prizeNote.textContent = isReply && inContest() ? 'this thread is a council bounty: leave the wallet a prize should go to if your entry places. never shown on the board; only the keeper sees it.' : 'optional. never shown on the board; only the keeper sees it, for bounty prizes or posts picked from the votes.'; };
  setPrizeNote();
  const prizeRow = el('div', { className: 'row', id: 'prizerow' }, el('label', { textContent: 'wallet' }), el('div', {}, prize, prizeNote));
  const onchain = el('select', { className: 'onchain' },
    el('option', { value: '', textContent: 'no thanks' }),
    el('option', { value: 'fp', textContent: 'ask: fingerprint' }),
    el('option', { value: 'thumb', textContent: 'ask: fingerprint + thumbnail' }));
  // pode's question pops up when they press post, like a captcha. remembered in this browser once it's right
  const ask = !!me?.question;
  const form = el('form', { className: 'pf' }, title,
    isReply ? null : el('div', { className: 'row' }, el('label', { textContent: '題名' }), subject),
    el('div', { className: 'row' }, el('label', { textContent: 'コメント' }), el('div', {}, text, preview)),
    el('div', { className: 'row' }, el('label', { textContent: '添付File' }), el('div', {}, file, el('small', { className: 'ftypes', textContent: '(png, jpg, webp or gif · up to 12MB)' }), prev, fileNote)),
    prizeRow,
    el('div', { className: 'row' }, el('label', { textContent: 'solana' }), el('div', {}, onchain, el('p', { className: 'note', textContent: 'ask for your post to be put on solana for good. the keeper approves each one. a fingerprint proves the post was never changed; a thumbnail puts a tiny copy of your image on chain 3 days after you post, if nobody reported it.' }))),
    me?.admin ? getPicker() : null,
    el('div', { className: 'sub' }, el('span', { className: 'hint', textContent: isReply ? '' : 'a new thread needs an image.' }), btn));
  const send = async (answer) => {
    btn.disabled = true;
    btn.textContent = pendingImage ? 'pode is checking the image…' : 'posting…';
    try {
      const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'post', thread: TID, subject: subject.value, text: text.value, image: pendingImage?.url || null, answer, onchain: onchain.value || undefined, prizeWallet: prize.value.trim() || undefined, ...(me?.admin ? { get: getStyle() } : {}) }) });
      if (!j.ok) {
        if (j.wrong) { safeStorage('pode:banswer', ''); return challenge(true); }
        if (j.warned || j.banned) { alert(j.reason); if (j.banned) await refreshMe().catch(() => {}); return; }
        toast(j.reason || 'didn\'t post'); return;
      }
      if (ask) safeStorage('pode:banswer', String(answer || '').trim());
      if (!isReply) { location.href = `/?t=${j.tid}`; return; }
      text.value = ''; file.value = ''; onchain.value = ''; prize.value = ''; pendingImage = null; prev.hidden = true; preview.hidden = true;
      await load();
      document.getElementById(`p${j.no}`)?.scrollIntoView({ block: 'center' });
    } catch (e) { toast(e.message); } finally { btn.disabled = false; btn.textContent = isReply ? '返信する · post reply' : 'スレッドを立てる · start thread'; }
  };
  const challenge = (wrong = false) => {
    document.getElementById('bask')?.remove();
    const input = el('input', { type: 'text', maxLength: 80, placeholder: 'your answer', autocomplete: 'off' });
    const close = () => wrap.remove();
    const go = (e) => { e?.preventDefault(); const a = input.value.trim(); if (!a) return input.focus(); close(); send(a); };
    const wrap = el('div', { id: 'bask', on: { click: (e) => { if (e.target === wrap) close(); } } },
      el('form', { className: 'bask-card', on: { submit: go } },
        el('button', { type: 'button', className: 'bvote-x', textContent: '×', on: { click: close } }),
        el('b', { textContent: 'before you post' }),
        el('p', { textContent: wrong ? `that's not it. ${me.question}` : `pode asks: ${me.question}` }),
        input,
        el('div', { className: 'bask-btns' }, el('button', { type: 'submit', textContent: 'post' }))));
    document.body.append(wrap);
    input.focus();
  };
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!isReply && !pendingImage) return toast('a new thread needs an image.');
    if (!ask) return send('');
    const saved = safeStorage('pode:banswer') || '';
    if (saved) return send(saved); // answered right before in this browser
    challenge();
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
      span.append(el('a', { className: 'ql', href: TID ? `#p${no}` : `/?t=${tid}#p${no}`, textContent: m[0], on: { mouseenter: () => document.getElementById(`p${no}`)?.classList.add('hl'), mouseleave: () => document.getElementById(`p${no}`)?.classList.remove('hl') } }));
      last = m.index + m[0].length;
    }
    span.append(line.slice(last));
    bq.append(span);
    if (i < lines.length - 1) bq.append('\n');
  });
  return bq;
}

function actions(p, arch = false) {
  const box = el('span', { className: 'act' });
  const link = (label, fn) => el('a', { textContent: `[${label}]`, on: { click: (e) => { e.preventDefault(); fn(); } } });
  if (!p.deleted && !p.system) box.append(worthyLink(p), ' ');
  if (arch) {
    // archived posts: image reports still work, and the keeper can delete or unhide. nothing else
    if (!p.deleted && p.img && !p.hidden) box.append(link('report image', async () => {
      if (!confirm(`report the image on No.${p.no}? images reported by three different people are hidden until the keeper looks. the words always stay up.`)) return;
      try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'archreport', t: p.tid, no: p.no }) }); toast(j.ok ? (j.hidden ? 'reported. the image is hidden for review now.' : j.already ? 'you already reported it.' : 'reported. thanks.') : (j.reason || 'didn\'t work')); if (j.hidden) await load(); } catch (e) { toast(e.message); }
    }));
    if (me?.admin) {
      const mod = async (action, ask) => {
        if (ask && !confirm(ask)) return;
        try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'archmod', action, t: p.tid, no: p.no }) }); toast(j.ok ? 'done' : (j.reason || 'didn\'t work')); await load(); } catch (e) { toast(e.message); }
      };
      if (!p.deleted) box.append(' ', link('del', () => mod('delete', `delete No.${p.no} from the archive, image and all? this can't be undone.`)));
      if (p.hidden) box.append(' ', link('unhide', () => mod('unhide')));
    }
    return box;
  }
  if (p.entry) {
    const open = contest && !contest.settled && Date.now() < contest.endsAt;
    box.append(el('span', { className: 'votes', textContent: ` ${p.votes} holder vote${p.votes === 1 ? '' : 's'} · ${p.chain?.votes || 0} worthy ` }));
    if (open) box.append(link('vote', () => voteQR(p.no)), ' ');
  }
  if (!p.deleted && p.img && !p.hidden) box.append(link('report image', async () => {
    if (!confirm(`report the image on No.${p.no}? images reported by three different people are hidden until the keeper looks. the words always stay up.`)) return;
    try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'report', no: p.no }) }); toast(j.ok ? (j.hidden ? 'reported. the image is hidden for review now.' : j.already ? 'you already reported it.' : 'reported. thanks.') : (j.reason || 'didn\'t work')); if (j.hidden) await load(); } catch (e) { toast(e.message); }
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

function postNode(p, { inIndex = false, replies = 0, arch = false } = {}) {
  const meta = el('div', { className: 'meta' },
    p.subject ? el('span', { className: 'subj', textContent: `${p.subject} ` }) : null,
    el('span', { className: 'nm', textContent: p.system ? 'pode ♪' : p.name || 'としあき' }), ` ${futabaDate(p.at)} `,
    el('span', { className: 'pid', textContent: `ID:${p.id}` }), ' ',
    el('a', { className: 'no', href: inIndex ? `/?t=${p.tid}#p${p.no}` : `#p${p.no}`, textContent: `No.${p.no}` }),
    p.op && inIndex ? el('span', {}, ' [', el('a', { href: `/?t=${p.tid}`, textContent: 'reply' }), ']') : null,
    p.hidden ? el('span', { className: 'flag', textContent: me?.admin ? ` hidden (${p.reports || 0} reports)` : '' }) : null,
    chainBadge(p.chain),
    actions(p, arch));
  const parts = [];
  if (p.deleted) parts.push(meta, el('blockquote', { className: 'gone', textContent: '[this post was deleted]' }));
  else {
    if (p.hidden && !me?.admin) parts.push(el('p', { className: 'gone', textContent: '[image hidden for review after reports]' }));
    if (p.img) {
      const img = el('img', { src: p.img.thumb, width: p.img.tw, height: p.img.th, alt: 'posted image', loading: 'lazy' });
      // december: a santa hat on the corner of each thread's opening image, where 4chan puts its holiday hats
      const hat = p.op && new Date().getMonth() === 11 ? el('img', { className: 'xmas-hat', src: '/xmashat.svg', alt: '', draggable: false }) : null;
      const btn = el('button', { type: 'button', className: 'thumb', title: 'click to expand' }, hat, img);
      btn.addEventListener('click', () => { const full = btn.classList.toggle('full'); img.src = full ? p.img.url : p.img.thumb; img.removeAttribute('width'); img.removeAttribute('height'); });
      const file = el('div', { className: 'fileinfo' }, '画像ファイル名：', el('a', { href: p.img.url, target: '_blank', rel: 'noopener', textContent: `${p.no}.webp` }), `-(${p.img.w}x${p.img.h}, ${p.img.kb}KB)`);
      // opening posts: file line, then the name/time/No. row. replies: that row first, across the top, so it never squeezes beside the image
      if (p.op) parts.push(file, meta, btn); else parts.push(meta, file, btn);
    } else parts.push(meta);
    parts.push(body(p.text, p.tid));
  }
  if (p.op) return el('div', { className: 'post op', id: `p${p.no}` }, ...parts, inIndex && replies ? null : null);
  return el('div', { className: 'post' }, el('span', { className: 'ar', textContent: '…' }), el('div', { className: 'rp', id: `p${p.no}` }, ...parts));
}

/** where a post stands on solana: asked, approved, or on chain (with links to the transactions) */
function chainBadge(c) {
  if (!c) return null;
  const tx = (sig, label) => el('a', { href: `https://solscan.io/tx/${sig}`, target: '_blank', rel: 'noopener', textContent: label });
  const bits = [];
  if (c.fp) bits.push(tx(c.fp, '⛓ on solana'));
  else if (c.fpPending) bits.push('⛓ going on solana');
  else if (c.asked) bits.push(`⛓ asked for ${c.asked === 'thumb' ? 'fingerprint + thumbnail' : 'fingerprint'}`);
  if (c.thumb) bits.push(tx(c.thumb, '🖼 thumbnail on solana'));
  else if (c.thumbPending) bits.push(typeof c.thumbPending === 'number' && c.thumbPending > Date.now() ? `🖼 thumbnail after ${new Date(c.thumbPending).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : '🖼 thumbnail going on solana');
  if (!bits.length) return null;
  const box = el('span', { className: 'chain' }, ' ');
  bits.forEach((b, i) => { if (i) box.append(' · '); box.append(b); });
  return box;
}

/* ------------------------------------------------------------ pages */

/** keeper, on an archived thread: put every post that isn't on chain yet on solana */
function archInscribe(tid) {
  const go = (mode) => async () => {
    if (!confirm(mode === 'thumb' ? 'approve fingerprints for every post in this thread, plus thumbnails of images that were never reported or deleted (3 days after each was posted)?' : 'approve fingerprints for every post in this thread?')) return;
    try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'insthread', tid, mode }) }); toast(j.ok ? `approved ${j.approved} post(s). sign them in the keeper queue in pode's room.` : (j.reason || 'didn\'t work')); location.reload(); } catch (e) { toast(e.message); }
  };
  return el('p', { className: 'keeper' }, el('b', { textContent: 'keeper · put this thread on solana: ' }),
    el('button', { type: 'button', textContent: 'fingerprints', on: { click: go('fp') } }), ' ',
    el('button', { type: 'button', textContent: 'fingerprints + thumbnails', on: { click: go('thumb') } }));
}

async function loadArchive(main) {
  const when = (ms) => new Date(ms).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  if (TID) {
    let t;
    try { t = await api(`/api/board?view=archived&t=${TID}`); } catch (e) { t = { error: e.message }; }
    if (!t || t.error) { main.replaceChildren(el('p', { textContent: t?.error || 'that thread isn\'t in the archive' }), el('p', {}, el('a', { href: '/archive/', textContent: '[戻る · back to the archive]' }))); return; }
    main.replaceChildren(
      el('p', { className: 'hint' }, el('a', { href: '/archive/', textContent: '[戻る · back to the archive]' }), ` · archived ${when(t.archivedAt)} · read-only${t.imgs === 'thumbs' ? ' · older than 90 days, so only thumbnails are kept' : ''}`),
      me?.admin ? archInscribe(t.tid) : null,
      el('div', { className: 'thread' }, ...t.posts.map((p) => postNode(p, { arch: true }))));
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
    return;
  }
  const top = await api('/api/board?view=worthy').catch(() => ({ posts: [] }));
  const worthyBox = top.posts?.length ? el('details', { className: 'standings', open: true },
    el('summary', {}, el('b', { textContent: 'most voted worthy' }), ' · ranked by [worthy?] votes, for the keeper to put on solana'),
    el('ol', {}, ...top.posts.map((w) => el('li', {},
      el('a', { href: w.archived ? `/archive/?t=${w.tid}#p${w.no}` : `/?t=${w.tid}#p${w.no}`, textContent: `No.${w.no}` }),
      ` · ▲ ${w.votes} · `,
      w.sig ? el('a', { href: `https://solscan.io/tx/${w.sig}`, target: '_blank', rel: 'noopener', textContent: '⛓ on solana' }) : w.status,
      w.text ? ` · "${w.text}"` : '')))) : null;
  const ix = await api(`/api/board?view=archive&page=${PAGE}`);
  if (!ix.threads.length) { main.replaceChildren(worthyBox || '', el('p', { className: 'hint', textContent: 'the archive is empty so far. threads land here when they fall off the board.' })); return; }
  const rows = ix.threads.map((t) => el('div', { className: 'arow' },
    t.thumb ? el('a', { href: `/archive/?t=${t.tid}` }, el('img', { src: t.thumb, alt: '', loading: 'lazy', className: 'athumb' })) : el('div', { className: 'athumb none' }),
    el('div', {},
      el('div', {}, el('a', { href: `/archive/?t=${t.tid}`, textContent: `No.${t.tid}` }), t.subject ? el('b', { className: 'subj', textContent: ` ${t.subject}` }) : null, ` · ${t.replies} ${t.replies === 1 ? 'reply' : 'replies'}`),
      el('div', { className: 'hint', textContent: `started ${when(t.created)} · archived ${when(t.archivedAt)}` }),
      t.text ? el('div', { className: 'atext', textContent: t.text }) : null)));
  const pager = el('div', { className: 'pager' });
  for (let i = 0; i < ix.pages; i++) pager.append(i === ix.page ? el('b', { textContent: `[${i}]` }) : el('a', { href: `/archive/?page=${i}`, textContent: `[${i}]` }), ' ');
  main.replaceChildren(worthyBox || '', el('h2', { className: 'atitle', textContent: `the archive · ${ix.total} ${ix.total === 1 ? 'thread' : 'threads'}` }),
    el('p', { className: 'hint', textContent: 'threads that fell off the board, kept read-only. newest first. images stay full size for 90 days, then thumbnails are kept.' }), ...rows, pager);
}

async function load() {
  const main = $('#main');
  try {
    if (ARCHIVE) return await loadArchive(main);
    if (TID) {
      const t = await api(`/api/board?view=thread&t=${TID}`);
      if (t.error) { main.replaceChildren(el('p', { textContent: t.error }), el('p', {}, el('a', { href: '/', textContent: '[戻る · back]' }))); return; }
      contest = t.contest || null;
      const banner = contest ? el('div', { className: 'contest' },
        el('b', { textContent: `council bounty · ${Math.floor(contest.pot || 0).toLocaleString('en-US')} pode` }),
        contest.settled
          ? el('span', { textContent: ` · closed. ${contest.winners?.length ? contest.winners.map((w) => `#${w.place} No.${w.no} (${w.worthy != null ? `${w.worthy} worthy, ${w.holder} holder` : `${w.votes} votes`})`).join(', ') : 'no winners'}` })
          : contest.pending || Date.now() >= contest.endsAt
            ? el('span', { textContent: ' · closed. the keeper is approving the places from the vote ranking.' })
            : el('span', { textContent: ` · entries are replies (leave a prize wallet to get paid). anyone can vote with [worthy?]; holders can also vote with [vote]. closes ${new Date(contest.endsAt).toLocaleString()}` })) : null;
      { const pn = document.getElementById('prizenote'); if (pn && contest && !contest.settled && !contest.pending && Date.now() < contest.endsAt) pn.textContent = 'this thread is a council bounty: leave the wallet a prize should go to if your entry places. never shown on the board; only the keeper sees it.'; }
      const ord = (n) => ['1st', '2nd', '3rd', '4th', '5th'][n - 1] || `#${n}`;
      const standings = contest?.standings?.length && !contest.settled ? el('div', { className: 'standings' },
        el('b', { textContent: contest.pending || Date.now() >= contest.endsAt ? 'final ranking (the keeper approves the places from this)' : 'standings right now' }),
        el('ol', {}, ...contest.standings.slice(0, 10).map((e) => el('li', {}, el('a', { href: `#p${e.no}`, textContent: `No.${e.no}` }), ` · ▲ ${e.worthy} worthy · ${e.holder} holder vote${e.holder === 1 ? '' : 's'}`))),
        el('p', { className: 'hint', textContent: 'ranked by worthy votes, then holder votes, then the earlier entry.' })) : null;
      main.replaceChildren(el('p', { className: 'hint' }, el('a', { href: '/', textContent: '[戻る · back to /b/]' }), t.locked ? ' · this thread is locked' : ''),
        banner || '', standings || '', el('div', { className: 'thread' }, ...t.posts.map((p) => postNode(p))));
      if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
      return;
    }
    const ix = await api(`/api/board?page=${PAGE}`);
    if (!ix.threads.length) { main.replaceChildren(el('p', { className: 'hint', textContent: 'no threads yet. holders can start the first one above.' })); return; }
    const nodes = [];
    for (const t of ix.threads) {
      if (!t.op) continue;
      nodes.push(el('div', { className: 'thread' }, t.pinned ? el('p', { className: 'pin', textContent: '📌 pinned' }) : null, t.contest?.open ? el('p', { className: 'contest', textContent: `★ council bounty contest · open until ${new Date(t.contest.until).toLocaleString()} · enter by replying` }) : null, postNode(t.op, { inIndex: true }),
        t.omitted ? el('p', { className: 'omit', textContent: `レス${t.omitted}件省略。全て読むには返信ボタンを押してください。 (${t.omitted} replies hidden, open the thread to read them)` }) : null,
        ...t.last.map((p) => postNode(p, { inIndex: true }))), el('hr'));
    }
    const pager = el('div', { className: 'pager' });
    for (let i = 0; i < ix.pages; i++) pager.append(i === ix.page ? el('b', { textContent: `[${i}]` }) : el('a', { href: `/?page=${i}`, textContent: `[${i}]` }), ' ');
    main.replaceChildren(...nodes, pager);
  } catch (e) {
    main.replaceChildren(el('p', { textContent: `couldn't load the board: ${e.message}` }));
  }
}

/** anyone: vote that a post is worth putting on chain. one vote per person, remembered in this browser */
const WORTHY_KEY = 'pode:b:worthy';
const worthyVoted = () => { try { return new Set(JSON.parse(localStorage.getItem(WORTHY_KEY) || '[]')); } catch { return new Set(); } };
function worthyLink(p) {
  let n = p.chain?.votes || 0;
  const mine = worthyVoted().has(p.no);
  const a = el('a', { className: 'worthy' + (mine ? ' on' : ''), title: 'vote that this post is worth putting on solana. the keeper sees the most-voted posts first.' });
  const paint = (voted) => { a.textContent = voted ? `[▲ ${n} worthy]` : `[worthy?${n ? ` ▲ ${n}` : ''}]`; a.classList.toggle('on', voted); };
  if (p.entry) a.title = 'vote for this entry. worthy votes rank the bounty; the keeper approves the places from the ranking.';
  paint(mine);
  a.addEventListener('click', async (e) => {
    e.preventDefault();
    if (worthyVoted().has(p.no)) return toast('you already voted for this one');
    try {
      const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'worthy', no: p.no, tid: p.tid }) });
      if (!j.ok) return toast(j.reason || 'didn\'t work');
      n = j.votes;
      const v = worthyVoted(); v.add(p.no);
      try { localStorage.setItem(WORTHY_KEY, JSON.stringify([...v].slice(-500))); } catch { /* fine */ }
      paint(true);
      toast(j.already ? 'you already voted for this one' : 'voted. the keeper sees the most-voted posts first.');
    } catch (err) { toast(err.message); }
  });
  return a;
}

/** keeper: a closed bounty, entries ranked by worthy votes then holder votes. give places in order, or leave one empty */
function bountyBox(b) {
  const ord = (n) => ['1st', '2nd', '3rd', '4th', '5th'][n - 1] || `#${n}`;
  const fmt = (raw) => Math.floor(Number(raw) / 1e6).toLocaleString('en-US');
  const act = (no) => async () => {
    const what = no == null ? `leave ${ord(b.place)} place empty? its share goes back to pode's pot.` : `give ${ord(b.place)} place (${fmt(b.prizes[b.place - 1])} pode) to No.${no}?`;
    if (!confirm(what)) return;
    try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'bountyaward', round: b.round, no }) }); toast(j.ok ? (j.done ? `all places decided. ${j.winners} prize(s) queued.` : `done. next: ${ord(j.next)} place.`) : (j.reason || 'didn\'t work')); renderKeeper(); } catch (e) { toast(e.message); }
  };
  const box = el('div', { className: 'banlist bountybox' },
    el('b', { textContent: `bounty ${b.round} · ${Math.floor(b.pot).toLocaleString('en-US')} pode · closed ${new Date(b.closedAt).toLocaleString()}` }),
    el('p', { className: 'hint' }, 'places: ', b.split.map((pct, i) => `${ord(i + 1)} ${pct}% (${fmt(b.prizes[i])} pode)`).join(' · '),
      b.places.length ? ` · decided: ${b.places.map((p) => `${ord(p.place)} ${p.no ? `No.${p.no}` : 'empty'}`).join(', ')}` : ''),
    el('p', {}, el('b', { textContent: `now choosing: ${ord(b.place)} place` }), ' ', el('button', { type: 'button', textContent: `leave ${ord(b.place)} empty`, on: { click: act(null) } })));
  if (!b.ranked.length) box.append(el('p', { className: 'hint', textContent: 'no entries.' }));
  b.ranked.forEach((e, i) => {
    const can = !e.taken && e.hasWallet && !e.banned;
    box.append(el('div', { className: 'banrow' },
      `${i + 1}. `, el('a', { href: `/?t=${b.tid}#p${e.no}`, textContent: `No.${e.no}` }),
      el('b', { textContent: ` ▲ ${e.worthy} worthy · ${e.holder} holder` }),
      ` · ${e.taken ? 'has a place' : e.banned ? 'poster banned' : e.hasWallet ? 'wallet ' : 'no wallet'}`, e.hasWallet && !e.taken && !e.banned ? el('span', { className: 'kw', textContent: e.prizeWallet }) : null, ` · "${e.text}" `,
      can ? el('button', { type: 'button', textContent: `give ${ord(b.place)}`, on: { click: act(e.no) } }) : null));
  });
  return box;
}

/** keeper: posts whose posters asked to go on solana. you pick fingerprint or fingerprint + thumbnail, or skip */
function insList(list, counts) {
  const box = el('details', { className: 'banlist', open: list.length > 0 && list.length <= 10 },
    el('summary', { textContent: `solana requests and votes (${list.length}, most votes first)${counts.fingerprintsWaiting || counts.thumbnailsWaiting ? ` · approved, not yet packed: ${counts.fingerprintsWaiting || 0} fingerprints, ${counts.thumbnailsWaiting || 0} thumbnails` : ''}` }));
  if (!list.length) box.append(el('p', { className: 'hint', textContent: 'no requests right now. approved posts go to the keeper queue in pode\'s room, where you sign them in batches.' }));
  for (const r of list) {
    const go = (mode) => async () => {
      try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'insapprove', no: r.no, mode }) }); toast(j.ok ? (mode === 'skip' ? 'skipped' : `approved: ${j.mode === 'thumb' ? 'fingerprint + thumbnail' : 'fingerprint'}${j.thumbReadyAt && j.thumbReadyAt > Date.now() ? ` (thumbnail after ${new Date(j.thumbReadyAt).toLocaleString()})` : ''}`) : (j.reason || 'didn\'t work')); renderKeeper(); } catch (e) { toast(e.message); }
    };
    const b = (label, mode) => el('button', { type: 'button', textContent: label, on: { click: go(mode) } });
    const state = [r.gone ? 'gone' : null, r.deleted ? 'deleted' : null, r.hidden ? 'image hidden' : null, r.reports ? `${r.reports} reports` : null, r.archived ? 'archived' : null].filter(Boolean).join(', ');
    box.append(el('div', { className: 'banrow' },
      el('a', { href: r.archived ? `/archive/?t=${r.tid}#p${r.no}` : `/?t=${r.tid}#p${r.no}`, textContent: `No.${r.no}` }),
      el('b', { textContent: ` ▲ ${r.votes || 0}` }),
      r.wallet ? el('span', { className: 'kw', title: r.wallet, textContent: ` · wallet ${r.wallet}` }) : ' · no wallet',
      ` · ${r.want ? `asked for ${r.want === 'thumb' ? 'fingerprint + thumbnail' : 'fingerprint'} · ${new Date(r.asked).toLocaleString()}` : 'nobody asked, voted worthy'}${state ? ` · ${state}` : ''} · "${r.text}" `,
      b('fingerprint', 'fp'), ' ', r.hasImage && !r.deleted ? b('fingerprint + thumbnail', 'thumb') : null, ' ', b('skip', 'skip')));
  }
  return box;
}

/** keeper: everyone who's banned, why and when, with an unban button */
function banList(list) {
  const why = { links: 'posted a link after the warning', keeper: 'banned by you', screening: 'image check (severe)' };
  const box = el('details', { className: 'banlist', open: list.length > 0 && list.length <= 10 }, el('summary', { textContent: `ban list (${list.length})` }));
  if (!list.length) box.append(el('p', { className: 'hint', textContent: 'nobody is banned.' }));
  for (const b of list) {
    const when = b.at ? new Date(b.at).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : 'unknown time';
    const undo = el('button', { type: 'button', textContent: 'unban', on: { click: async () => {
      if (!confirm(`unban ${b.short}?`)) return;
      try { const j = await api('/api/board', { method: 'POST', body: JSON.stringify({ step: 'unbanKey', key: b.key }) }); toast(j.ok ? 'unbanned' : (j.reason || 'didn\'t work')); renderKeeper(); } catch (e) { toast(e.message); }
    } } });
    box.append(el('div', { className: 'banrow' }, el('b', { textContent: b.short }), ` · ${why[b.by] || b.by || 'banned'}${b.reason && b.by !== 'links' ? ` (${b.reason})` : ''} · ${when}`, b.post ? el('span', {}, ' · ', el('a', { href: `/?t=${b.post}#p${b.post}`, textContent: `No.${b.post}` })) : null, ' ', undo));
  }
  return box;
}

async function renderKeeper() {
  let box = $('#keeper');
  if (!box) { box = el('div', { id: 'keeper', className: 'keeper' }); $('#formbox').after(box); }
  try {
    const q = await api('/api/board?view=review');
    box.replaceChildren(el('b', { textContent: 'keeper · review' }),
      el('p', { textContent: `${q.reported.length} reported post(s) · ${q.bans} banned wallet(s). you can also use [del] [ban] [unhide] on any post.` }),
      ...q.reported.map((p) => el('div', {}, el('a', { href: `/?t=${p.tid}#p${p.no}`, textContent: `No.${p.no}` }), ` · ${p.reports || 0} reports${p.hidden ? ' · hidden' : ''} · "${String(p.text || '').slice(0, 80)}"`)),
      banList(q.banList || []),
      ...(q.bounties || []).map(bountyBox),
      insList(q.ins || [], q.insCounts || {}),
      q.screened.length ? el('details', {}, el('summary', { textContent: 'recent image checks' }), ...q.screened.map((s) => el('div', { textContent: `${new Date(s.at).toLocaleString()} · ${s.verdict}${s.severe ? ' (severe, wallet banned)' : ''} · ${s.category} · ${s.wallet || ''}` }))) : null);
  } catch (e) { box.replaceChildren(el('b', { textContent: 'keeper review unavailable: ' + e.message })); }
}

refreshMe();
// the keeper posts as pode, always on a get: dubs, or trips (with 777 as a special pick). remembered in this browser
const GET_KEY = 'pode:b:get';
function getStyle() { try { return localStorage.getItem(GET_KEY) || 'dubs'; } catch { return 'dubs'; } }
function setStyle(v) { try { localStorage.setItem(GET_KEY, v); } catch { /* ignore */ } }
function getPicker() {
  const st = getStyle();
  const trips = el('input', { type: 'checkbox', checked: st !== 'dubs' });
  const seven = el('input', { type: 'checkbox', checked: st === '777' });
  const sub = el('label', { className: 'getsub', hidden: st === 'dubs' }, seven, ' make it 777');
  const say = el('span', { className: 'hint' });
  const show = () => { const v = getStyle(); say.textContent = v === '777' ? ' → your post number ends in 777' : v === 'trips' ? ' → trips (…111 to …000)' : ' → dubs (…11 to …00)'; };
  trips.addEventListener('change', () => { if (!trips.checked) seven.checked = false; sub.hidden = !trips.checked; setStyle(trips.checked ? (seven.checked ? '777' : 'trips') : 'dubs'); show(); });
  seven.addEventListener('change', () => { setStyle(seven.checked ? '777' : 'trips'); show(); });
  show();
  return el('div', { className: 'row getrow' }, el('label', { textContent: 'get' }), el('div', {}, el('span', { className: 'hint', textContent: 'posting as pode · ' }), el('label', {}, trips, ' trips'), ' ', sub, say));
}


load();

/* ------------------------------------------------------------ contest votes, from the voter's wallet app */

/** a Solana Pay request whose memo is the vote. nothing connects to the site; the wallet builds the send itself */
function voteQR(no) {
  const to = me?.voteTo;
  if (!to) return toast('voting from a wallet app isn\'t available right now');
  document.getElementById('bvote')?.remove();
  const memo = `pode vote no.${no}`;
  const url = `solana:${to}?amount=0.000001&memo=${encodeURIComponent(memo)}&label=${encodeURIComponent('pode council')}&message=${encodeURIComponent(`vote for No.${no}`)}`;
  const qr = el('div', { className: 'bqr' });
  import('qrcode-generator').then(({ default: qrcode }) => { const q = qrcode(0, 'M'); q.addData(url); q.make(); qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }).catch(() => {});
  const close = () => wrap.remove();
  const wrap = el('div', { id: 'bvote', on: { click: (e) => { if (e.target === wrap) close(); } } },
    el('div', { className: 'bvote-card' },
      el('button', { type: 'button', className: 'bvote-x', textContent: '×', on: { click: close } }),
      el('b', { textContent: `vote for No.${no}` }),
      el('p', { textContent: 'scan with your wallet app (phantom, solflare, jupiter mobile...), or tap the button on your phone. you don\'t type anything, and nothing connects to this site. your vote counts by the pode in that wallet.' }),
      qr,
      el('div', { className: 'bmock' },
        el('p', { className: 'bmock-h', textContent: 'your wallet should show exactly this:' }),
        el('p', { className: 'bmock-big', textContent: 'send 0.000001 SOL' }),
        el('p', { textContent: `to ${to.slice(0, 8)}…${to.slice(-5)} (pode)` }),
        el('p', { className: 'bmock-memo', textContent: `memo: ${memo}` })),
      el('p', { className: 'bwarn', textContent: 'anything else (tokens, NFTs, an "approve" or "sign" request, a bigger amount, another address)? reject it. that isn\'t us.' }),
      el('p', {}, el('a', { href: url, className: 'bvote-open', textContent: 'open in my wallet app' })),
      el('p', { className: 'hint', textContent: `pode's only wallet: ${to}. counted within a minute; a newer vote from the same wallet replaces the older one.` })));
  document.body.append(wrap);
}

// the council's status on the "pode's room" button (best effort: the board works without it)
(async () => {
  const box = document.getElementById('roomvote');
  if (!box) return;
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 12000);
    const s = await fetch('/api/gov', { signal: ctl.signal }).then((r) => (r.ok ? r.json() : null));
    const r = s?.round;
    if (!s?.active || !r) return;
    if (r.status === 'voting' && r.endsAt > Date.now()) {
      const ms = r.endsAt - Date.now();
      const h = Math.floor(ms / 3600e3), d = Math.floor(h / 24);
      const left = d >= 1 ? `${d}d ${h % 24}h` : `${h}h ${Math.floor((ms % 3600e3) / 60e3)}m`;
      box.textContent = `🗳 council vote open: round ${r.n}${r.testing ? ' (testing)' : ''} · ${left} left`;
      box.classList.add('live');
    } else {
      box.textContent = '🗳 the council: see past votes and pode\'s calls';
    }
  } catch { /* keep the default line */ }
})();

// december: snow and the christmas song
startXmas();
