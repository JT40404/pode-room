// anyone who asks him to stop never gets another reply on X, unless they ask him to start again. a plain word check, made on every
// comment before anything else happens with it, and once more right before a reply is sent.
import { hasRedis, redis } from './_lib.js';
export const KEY = 'pode:x:optout';
const bare = (t) => String(t || '').toLowerCase().replace(/[’‘]/g, "'").replace(/https?:\S+/g, ' ').replace(/[@$#]\w+/g, ' ').replace(/[^a-z' ]+/g, ' ').replace(/\b(pode|bot|please|pls|plz|just|bro|dude|man|hey|ok|okay|now|omg|jfc|ffs|already)\b/g, ' ').replace(/\s+/g, ' ').trim();
const ONLY = /^(stop|stop stop.*|stop it|stop this|stop that|unsubscribe|opt ?out|opt me out|go away|leave me alone|no more|mute|end|cancel|quit|quit it)$/;
const TALK = '(repl(y|ying|ies)|respond(ing)?|responses?|tagg?(ing)?|mention(ing|s)?|messag(e|ing|es)|comment(ing|s)?|dm(ing|s)?|talk(ing)?|bother(ing)?|spam(ming)?|@(ing)?|at(ting)? me|contact(ing)?)';
const ASKS = [new RegExp(`\\b(stop|quit)( \\w+){0,2} ${TALK}\\b(?! (about|like))`), new RegExp(`\\b(don't|dont|do not|never)( ever)? ${TALK}( to| with)? (me|my)\\b`), /\b(leave|let) me (alone|be)\b/, /\bunsubscribe( me)?\b/, /\bopt(ing)? (me )?out\b/, /\btake me off\b/, /\bno more (replies|messages|responses|tags|mentions)\b/, /\b(don't|dont|do not) want (your |any |any more |more )?(replies|messages|responses|tags|mentions|to hear from you)\b/];
const NOT = /\b(why|when|did|does|would|will|if) (did |do |does |would |will |should )?(you|u|he|pode|i|they|people)( ever)? (stop|quit)|\b(never|don't|dont|do not|can't|cant|cannot|won't|wont) (ever )?(stop|quit)\b/;
export function wantsOut(text) { const t = bare(text); if (!t) return false; if (ONLY.test(t)) return true; return !NOT.test(t) && ASKS.some((r) => r.test(t)); }
export const wantsIn = (text) => /^(start|start again|unmute( me)?|opt (me )?(back )?in|(you )?(can|may) (reply|talk)( to me)?( again)?|(reply|talk) to me again)$/.test(bare(text));
const field = (id) => `id:${id}`, name = (u) => `@${String(u || '').toLowerCase().replace(/^@/, '')}`;
export async function mute({ author, username, at = Date.now(), text = '' }) { const v = JSON.stringify({ at, said: String(text).slice(0, 120) }), f = [...(author ? [field(author), v] : []), ...(username ? [name(username), v] : [])]; if (f.length) await redis(['HSET', KEY, ...f]); }
export async function unmute({ author, username }) { await redis(['HDEL', KEY, field(author || '-'), name(username || '-')]); }
export async function isOut({ author, username } = {}) { if (!hasRedis || (!author && !username)) return false; const r = await redis(['HMGET', KEY, field(author || '-'), name(username || '-')]); return (Array.isArray(r) ? r : []).some(Boolean); }
/** new comments, oldest first: note who asked him to stop (or start again), and hand back only the ones he may answer */
export async function sift(mentions = []) {
  const stopped = [];
  for (const m of [...mentions].sort((a, b) => (a.at || 0) - (b.at || 0))) { if (wantsOut(m.text)) { await mute(m); stopped.push(m.username || m.author); } else if (wantsIn(m.text)) await unmute(m); }
  const keep = []; for (const m of mentions) if (!wantsOut(m.text) && !(await isOut(m))) keep.push(m);
  return { keep, stopped };
}
