// "tell the dev ...": what visitors ask pode to pass on goes into the dev's suggestion box, word for word
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
let fail = 0;
const assert = (c, m) => { if (c) console.log('ok  ', m); else { fail++; console.log('FAIL', m); } };
const store = new Map();
const z = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const run = ([cmd, ...a]) => {
  cmd = String(cmd).toUpperCase();
  if (cmd === 'GET') return store.get(a[0]) ?? null;
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'INCR') { const v = Number(store.get(a[0]) || 0) + 1; store.set(a[0], String(v)); return v; }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'HSET') { z(a[0]).set(a[1], a[2]); return 1; }
  if (cmd === 'ZADD') { z(a[0]).set(a[2], Number(a[1])); return 1; }
  if (cmd === 'ZREVRANGE') return [...(store.get(a[0]) || new Map())].sort((x, y) => y[1] - x[1]).map(([m]) => m).slice(Number(a[1]), Number(a[2]) + 1);
  if (cmd === 'HMGET') return a.slice(1).map((f) => store.get(a[0])?.get(f) ?? null);
  throw new Error('fake redis: ' + cmd);
};
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', SESSION_SECRET: 's'.repeat(32) });
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };
const I = await import(root + '/api/_ideas.js');

for (const m of ['tell the dev to add a hat shop', 'yo pode tell jt the game lags on my phone', 'let your creator know the music slaps', 'pass this on: more beans', 'can you tell giga to fix the mint page', 'message for the dev: add sound to the board']) assert(I.RELAY.test(m), `"${m}" is a message for the dev`);
for (const m of ['what is solana', 'tell me a joke', 'who made you?', 'i am a developer', 'let me tell you about my day']) assert(!I.RELAY.test(m), `"${m}" isn't`);
const r = await I.relayIdea('tell the dev to add a hat shop', '1.2.3.4', 1e12);
const items = await I.listIdeas();
assert(r.ok && items.length === 1 && items[0].text === 'tell the dev to add a hat shop' && items[0].page === 'room' && items[0].via === 'pode' && !JSON.stringify(items).includes('1.2.3.4'), 'it goes in the box word for word, marked as told to pode in his room, without the address');
assert(Number(store.get('pode:ideas:count')) === 1, 'it counts toward the box');
assert((await I.relayIdea('tell the dev to add a hat shop', '1.2.3.4', 1e12 + 5)).repeat, 'the same message twice is filed once');
for (let i = 0; i < 3; i++) await I.relayIdea('tell the dev idea ' + i, '1.2.3.4', 1e12 + 10 + i);
assert((await I.relayIdea('tell the dev one more', '1.2.3.4', 1e12 + 20)).limited, 'a few an hour per address, then it waits');
{
  const fs = await import('node:fs'), path = await import('node:path');
  const chat = fs.readFileSync(path.join(root, 'api/pode.js'), 'utf8'), box = fs.readFileSync(path.join(root, 'public/js/devbox.js'), 'utf8');
  assert(/ideasBox\.RELAY\.test\(message\)/.test(chat) && /don\\'t promise the dev will do it/.test(chat), 'pode files it before he answers, says he passed it on, and promises nothing');
  assert(/told pode in his room/.test(box), 'the keeper view shows which ones came through pode');
}
process.exitCode = fail ? 1 : 0;
