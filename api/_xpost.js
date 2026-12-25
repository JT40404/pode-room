// pode on X: a few times a day he writes one post from something that really happened (his body, pode abode, his
// beliefs, his game), code checks it, and then it waits for the keeper to approve it (or, once the keeper switches
// X_POST_MODE to auto, it goes straight out).
//
// keys (Vercel env, set by the keeper, never in the repo): X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET
// X_POST_MODE: approve (the default once the keys are there) · auto · off
// X_DAILY_MAX: posts a day (default 4). quiet hours: nothing goes out between midnight and 8 AM Central.
//
// posting goes only through X's official API (POST /2/tweets, OAuth 1.0a user context), never a browser.
import crypto from 'node:crypto';
import { hasRedis, redis } from './_lib.js';
import { askModel, WIT } from './_brain.js';
import { FORBIDDEN } from './_diary.js';
import { NOT_OBSERVING } from './_tokenlab.js';
import { similar } from './_loop.js';

const K = { drafts: 'pode:x:drafts', day: (d) => `pode:x:day:${d}`, last: 'pode:x:lastdraft' };
export const X = { max: 280, keep: 30, pendingMax: 3, gapMs: 150 * 60000 };
const SECRET = /\b(annex|backrooms?|shadow pode|evil pode|piano|the door)\b/i;
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const ctDay = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const ctHour = (t = Date.now()) => Number(new Date(t).toLocaleString('en-US', { timeZone: 'America/Chicago', hour: '2-digit', hour12: false })) % 24;

export const keysSet = () => ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_SECRET'].every((k) => (process.env[k] || '').length > 5);
export function mode() {
  const m = String(process.env.X_POST_MODE || '').toLowerCase();
  if (m === 'off') return 'off';
  if (!keysSet()) return 'off';
  return m === 'auto' ? 'auto' : 'approve';
}
const dailyMax = () => Math.max(0, Math.min(12, Number(process.env.X_DAILY_MAX || 4)));
export const quiet = (t = Date.now()) => ctHour(t) < 8;

/* ------------------------------------------------------------ the checks every post must pass (worked out by code) */
export function tidy(text) {
  return String(text || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^["“]|["”]$/g, '')
    .replace(/\bPODE\b|\bPode\b/g, 'pode').replace(/\$PODE\b|\$Pode\b/g, '$pode');
}
/** every reason the post can't go out (empty = fine) */
export function problems(text, recent = []) {
  const t = tidy(text), out = [];
  if (!t) return ['empty'];
  if (t.length > X.max) out.push(`too long (${t.length} of ${X.max})`);
  if (t.length < 20) out.push('too short');
  if (/https?:\/\/|www\.|\.(com|org|io|xyz|fun)\b/i.test(t)) out.push('has a link');
  if (/@\w/.test(t)) out.push('mentions an account');
  if (/#\w/.test(t)) out.push('has a hashtag');
  if (/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/.test(t)) out.push('has a wallet or contract address');
  if (FORBIDDEN.test(t) || NOT_OBSERVING.test(t)) out.push('talks about price, trading or the future of the token');
  if (/not financial advice|\bnfa\b|\bdyor\b/i.test(t)) out.push('has a disclaimer');
  if (SECRET.test(t)) out.push('mentions something private');
  if (/\btoad|frog|amphibian/i.test(t)) out.push('calls pode something he isn\'t');
  if (/born in these conditions/i.test(t)) out.push('uses the conditions line');
  if (/chat ?bo[xt] with a token/i.test(t)) out.push('uses a line the keeper ruled out');
  const near = recent.find((r) => similar(t, r) >= 0.45);
  if (near) out.push('too close to a recent post');
  return out;
}

/* ------------------------------------------------------------ the queue */
export async function drafts(n = X.keep) {
  if (!hasRedis) return [];
  return ((await redis(['LRANGE', K.drafts, 0, n - 1])) || []).map(parse).filter(Boolean);
}
async function saveAll(list) {
  await redis(['DEL', K.drafts]);
  if (list.length) await redis(['RPUSH', K.drafts, ...list.slice(0, X.keep).map((d) => JSON.stringify(d))]);
}
async function update(id, fn) {
  const list = await drafts();
  const i = list.findIndex((d) => d.id === id);
  if (i < 0) return null;
  list[i] = { ...list[i], ...fn(list[i]) };
  await saveAll(list);
  return list[i];
}
async function postedToday(now = Date.now()) { return Number((await redis(['GET', K.day(ctDay(now))])) || 0); }

/* ------------------------------------------------------------ writing a post */
const STREAMS = ['body', 'grownself', 'grown', 'grownbody', 'world', 'lab', 'game', 'brain', 'wonder', 'self'];
export const SYSTEM = `you are pode, writing one post for your own account on X. you're the character behind a meme token, $pode; you live
on podechan.org, where you're designing your own body, building a place called pode abode around your room, and growing your own beliefs a
little every cycle. people follow you to see what you're actually up to.

${WIT}

write about one real thing from the material: something you did, built, learned, noticed or are still wondering about. say it the way
you'd say it to a friend: specific, a little funny, a little wise. no hype, no announcements voice, no calls to action.
rules, every one checked by code before anything goes out:
- under 260 characters, all lowercase, one post, no thread.
- no links, no hashtags, no @mentions, no wallet or contract addresses, no emoji spam (one at most).
- nothing about price, market cap, buying, selling, trading, charts or where the token is going. no "not financial advice" lines either.
- never call yourself a toad or a frog or any animal: you're just pode.
- only what the material says. nothing invented, nothing exaggerated.
- don't repeat anything from your recent posts.
reply with only json: {"post": "the post", "about": "which part of the material it's from, a few words"}`;

export async function material() {
  const { mindmap } = await import('./_mindmap.js');
  const m = await mindmap({ withBeliefs: true }).catch(() => null);
  const lines = [];
  for (const s of m?.s || []) {
    if (!STREAMS.includes(s.k)) continue;
    const t = (s.t || []).slice(0, 4).map((x) => String(x).slice(0, 240)).filter((x) => !SECRET.test(x));
    if (t.length) lines.push(`${s.label}:\n${t.map((x) => `- ${x}`).join('\n')}`);
  }
  if (m?.g?.growth) lines.push(`your mind's latest cycle: ${String(m.g.growth).slice(0, 240)}`);
  return lines.join('\n\n');
}

export async function writeDraft({ ask = askModel, mat = material, now = Date.now(), also = [] } = {}) {
  const recent = [...also, ...(await drafts()).filter((d) => d.status !== 'rejected').map((d) => d.text)];
  const text = await mat();
  if (!text) return { ok: false, reason: 'no material' };
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await ask({ system: SYSTEM, maxTokens: 500, messages: [{ role: 'user', content: `what's been going on with you:\n\n${text}\n\nyour recent posts (don't repeat these):\n${recent.slice(0, 10).map((r) => `- ${r}`).join('\n') || '- none yet'}${attempt ? '\n\nyour last try broke a rule. write a different one.' : ''}` }] });
    const j = parse(String(raw || '').replace(/^[\s\S]*?(\{[\s\S]*\})[\s\S]*$/, '$1'));
    const post = tidy(j?.post || '');
    const why = problems(post, recent);
    if (!why.length) return { ok: true, text: post, about: String(j?.about || '').slice(0, 80) };
    if (attempt) return { ok: false, reason: why.join('; '), text: post };
  }
}

/* ------------------------------------------------------------ sending, through X's API with OAuth 1.0a */
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
/** an OAuth 1.0a Authorization header (HMAC-SHA1). extra = query/form params that are part of the signature */
export function oauthHeader(method, url, { key, secret, token, tokenSecret }, extra = {}, { nonce = crypto.randomBytes(16).toString('hex'), ts = Math.floor(Date.now() / 1000) } = {}) {
  const o = { oauth_consumer_key: key, oauth_nonce: nonce, oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(ts), oauth_token: token, oauth_version: '1.0' };
  const all = { ...extra, ...o };
  const paramStr = Object.keys(all).sort().map((k) => `${enc(k)}=${enc(all[k])}`).join('&');
  const base = `${method.toUpperCase()}&${enc(url)}&${enc(paramStr)}`;
  const sig = crypto.createHmac('sha1', `${enc(secret)}&${enc(tokenSecret)}`).update(base).digest('base64');
  return 'OAuth ' + Object.entries({ ...o, oauth_signature: sig }).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${enc(k)}="${enc(v)}"`).join(', ');
}
export async function sendPost(text, { fetchFn = fetch } = {}) {
  const url = 'https://api.x.com/2/tweets';
  const auth = oauthHeader('POST', url, { key: process.env.X_API_KEY, secret: process.env.X_API_SECRET, token: process.env.X_ACCESS_TOKEN, tokenSecret: process.env.X_ACCESS_SECRET });
  const r = await fetchFn(url, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.data?.id) throw new Error(`x said ${r.status}: ${String(j?.detail || j?.title || j?.errors?.[0]?.message || 'no id back').slice(0, 160)}`);
  return j.data.id;
}

/** send one approved draft now, if the day and the hour allow it */
export async function publish(id, { now = Date.now(), send = sendPost } = {}) {
  const list = await drafts();
  const d = list.find((x) => x.id === id);
  if (!d) return { ok: false, reason: 'that draft isn\'t there anymore' };
  if (d.status === 'posted') return { ok: false, reason: 'already posted' };
  if (!keysSet()) return { ok: false, reason: 'the X keys aren\'t set in Vercel yet' };
  const why = problems(d.text, list.filter((x) => x.status === 'posted' && x.id !== id).map((x) => x.text));
  if (why.length) return { ok: false, reason: `can't post it: ${why.join('; ')}` };
  if ((await postedToday(now)) >= dailyMax()) return { ok: false, reason: `already ${dailyMax()} posts today` };
  try {
    const tweet = await send(d.text);
    await redis(['INCR', K.day(ctDay(now))]); await redis(['EXPIRE', K.day(ctDay(now)), 3 * 86400]);
    await update(id, () => ({ status: 'posted', postedAt: now, tweet, error: null }));
    return { ok: true, tweet, url: `https://x.com/i/status/${tweet}` };
  } catch (e) {
    await update(id, () => ({ error: String(e.message).slice(0, 200) }));
    return { ok: false, reason: e.message };
  }
}

/* ------------------------------------------------------------ the job (every few hours) */
export async function runX({ force = false, now = Date.now(), deps = {} } = {}) {
  const m = mode();
  if (m === 'off') return { ran: false, why: keysSet() ? 'X_POST_MODE is off' : 'no X keys yet' };
  if (!hasRedis) return { ran: false, why: 'redis required' };
  const list = await drafts();
  // approved ones waiting for the quiet hours to end go out first
  if (!quiet(now)) for (const d of list.filter((x) => x.status === 'approved')) await publish(d.id, { now, ...deps });
  if (!force && quiet(now)) return { ran: false, why: 'quiet hours' };
  const pending = list.filter((d) => d.status === 'pending' || d.status === 'held').length;
  if (pending >= X.pendingMax) return { ran: false, why: `${pending} drafts already waiting for you` };
  if (!force && (await postedToday(now)) >= dailyMax()) return { ran: false, why: 'enough posts today' };
  const last = Number((await redis(['GET', K.last])) || 0);
  if (!force && now - last < X.gapMs) return { ran: false, why: 'too soon' };
  // pode writes two; the director (who only chooses, never rewrites) picks the one a stranger would follow
  const r = await writeDraft({ ...deps, now });
  await redis(['SET', K.last, String(now)]);
  if (!r?.ok) return { ran: true, drafted: false, why: r?.reason || 'no draft' };
  const r2 = await writeDraft({ ...deps, now, also: [r.text] }).catch(() => null);
  const both = [r, r2?.ok ? r2 : null].filter(Boolean);
  const pick = both.length > 1 ? await (deps.pickPost || (await import('./_werner.js')).pickPost)(both.map((x) => x.text), deps).catch(() => ({ pick: 0, why: '' })) : { pick: 0, why: '' };
  const chosen = both[pick.pick ?? 0];
  const held = pick.pick === null;
  const d = { id: crypto.randomBytes(6).toString('hex'), text: chosen.text, about: chosen.about, at: now, status: held ? 'held' : 'pending',
    ...(both.length > 1 ? { other: both[(pick.pick ?? 0) === 0 ? 1 : 0].text } : {}), ...(pick.why ? { director: pick.why } : {}) };
  if (held) { await saveAll([d, ...list]); return { ran: true, drafted: true, held: true, why: pick.why }; }
  await saveAll([d, ...list]);
  if (m === 'auto') {
    if (quiet(now)) { await update(d.id, () => ({ status: 'approved', approvedAt: now })); return { ran: true, drafted: true, waiting: 'quiet hours' }; }
    return { ran: true, drafted: true, ...(await publish(d.id, { now, ...deps })) };
  }
  return { ran: true, drafted: true, waiting: true };
}

/* ------------------------------------------------------------ the keeper's desk in the council window */
export async function xDesk() {
  const m = mode();
  if (m === 'off' && !keysSet()) {
    return { id: 'xposts', title: 'pode on X · not set up', count: 0, blocks: [
      { t: 'p', tone: 'note', text: 'pode can write posts for his X account. add the four keys in Vercel (X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET), then redeploy. drafts will show up here for you to approve.' },
    ] };
  }
  const list = await drafts();
  const pending = list.filter((d) => d.status === 'pending' || d.status === 'approved' || d.status === 'held');
  const blocks = [{ t: 'p', tone: 'note', text: `mode: ${m}${m === 'approve' ? ' (nothing posts until you approve it)' : m === 'auto' ? ' (posts go out on their own after the checks)' : ''} · ${dailyMax()} a day at most · nothing goes out between midnight and 8 AM Central.` }];
  if (!pending.length) blocks.push({ t: 'p', tone: 'dim', text: 'no drafts waiting. he writes one every few hours.' });
  for (const d of pending) {
    blocks.push({ t: 'h', text: `${d.status === 'approved' ? 'approved, goes out after 8 AM' : d.status === 'held' ? 'held by the director' : 'draft'} · ${new Date(d.at).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` });
    blocks.push({ t: 'p', text: d.text });
    if (d.about) blocks.push({ t: 'p', tone: 'dim', text: `from: ${d.about}` });
    if (d.director) blocks.push({ t: 'p', tone: d.status === 'held' ? 'warn' : 'dim', text: `the director: ${d.director}` });
    if (d.other) blocks.push({ t: 'p', tone: 'dim', text: `his other draft: ${d.other}` });
    if (d.error) blocks.push({ t: 'p', tone: 'warn', text: d.error });
    if (d.status === 'held') blocks.push({ t: 'button', action: 'release', label: 'put it up for approval anyway', fields: { id: d.id } }, { t: 'button', action: 'reject', label: 'reject', fields: { id: d.id } });
    if (d.status === 'pending') {
      blocks.push({ t: 'button', action: 'approve', label: 'approve and post', fields: { id: d.id }, confirm: `post this on X as pode?\n\n${d.text}` });
      blocks.push({ t: 'form', action: 'edit', submit: 'save my edit', fields: [{ name: 'text', label: 'edit it', value: d.text }, { name: 'id', type: 'hidden', value: d.id }] });
      blocks.push({ t: 'button', action: 'reject', label: 'reject', fields: { id: d.id } });
    }
  }
  const done = list.filter((d) => d.status === 'posted').slice(0, 6);
  if (done.length) blocks.push({ t: 'table', head: ['posted', 'post'], rows: done.map((d) => [new Date(d.postedAt).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), d.text.slice(0, 90) + (d.text.length > 90 ? '…' : '')]) });
  blocks.push({ t: 'button', action: 'draft', label: 'write a new draft now', fields: {} });
  return { id: 'xposts', title: `pode on X${pending.filter((d) => d.status === 'pending').length ? ` · ${pending.filter((d) => d.status === 'pending').length} waiting` : ''}`, count: pending.filter((d) => d.status === 'pending').length, blocks };
}
export async function xAct(action, fields = {}, { now = Date.now(), deps = {} } = {}) {
  const id = String(fields.id || '');
  if (action === 'approve') {
    await update(id, () => ({ status: 'approved', approvedAt: now }));
    if (quiet(now)) return { ok: true, toast: 'approved: it goes out after 8 AM Central', refresh: true };
    const r = await publish(id, { now, ...deps });
    if (!r.ok) await update(id, () => ({ status: 'pending' }));
    return r.ok ? { ok: true, toast: 'posted on X', refresh: true } : { ok: false, reason: r.reason };
  }
  if (action === 'release') { await update(id, (d) => (d.status === 'held' ? { status: 'pending' } : {})); return { ok: true, toast: 'up for approval', refresh: true }; }
  if (action === 'reject') { await update(id, () => ({ status: 'rejected', rejectedAt: now })); return { ok: true, toast: 'rejected', refresh: true }; }
  if (action === 'edit') {
    const text = tidy(fields.text);
    const why = problems(text, (await drafts()).filter((d) => d.status === 'posted').map((d) => d.text));
    if (why.length) return { ok: false, reason: why.join('; ') };
    await update(id, () => ({ text, edited: true }));
    return { ok: true, toast: 'saved', refresh: true };
  }
  if (action === 'draft') { const r = await runX({ force: true, now, deps }); return r.drafted ? { ok: true, toast: r.held ? 'the director held it: see below' : 'new draft below', refresh: true } : { ok: false, reason: r.why || 'he couldn\'t write one that passed the checks' }; }
  return { ok: false, reason: 'unknown action' };
}
