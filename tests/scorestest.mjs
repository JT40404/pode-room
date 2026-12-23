// powerbomb high scores: three letters, signed game tickets, plausible scores only, one score per game, top 100 kept
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
let fail = 0;
const assert = (c, m) => { if (c) console.log('ok  ', m); else { fail++; console.log('FAIL', m); } };
const store = new Map();
const z = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
const sorted = (k) => [...(store.get(k) || new Map())].sort((a, b) => a[1] - b[1]);
const run = ([cmd, ...a]) => {
  cmd = String(cmd).toUpperCase();
  if (cmd === 'SET') { if (a.includes('NX') && store.has(a[0])) return null; store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'INCR') { const n = Number(store.get(a[0]) || 0) + 1; store.set(a[0], String(n)); return n; }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'ZADD') { z(a[0]).set(String(a[2]), Number(a[1])); return 1; }
  if (cmd === 'ZREVRANGE') return sorted(a[0]).reverse().slice(Number(a[1]), Number(a[2]) + 1).map(([m]) => m);
  if (cmd === 'ZREMRANGEBYRANK') { const l = sorted(a[0]), n = l.length, s = Number(a[1]) < 0 ? n + Number(a[1]) : Number(a[1]), e = Number(a[2]) < 0 ? n + Number(a[2]) : Number(a[2]); if (e >= s && e >= 0) for (const [m] of l.slice(Math.max(0, s), e + 1)) store.get(a[0]).delete(m); return 1; }
  throw new Error('fake redis: ' + cmd);
};
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', SESSION_SECRET: 's'.repeat(32) });
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };
const H = await import(root + '/api/_scores.js');

assert(H.cleanName('jt4') === 'JT4' && H.cleanName('ab') === null && H.cleanName('abcd') === null && H.cleanName('a!b') === null, 'names are exactly three letters or digits, upper-cased');
const t0 = 1_800_000_000_000;
const tk = H.makeTicket(t0);
assert(H.readTicket(tk, t0 + 60000)?.t0 === t0, 'a game ticket reads back with its start time');
assert(H.readTicket(tk.slice(0, -1) + (tk.endsWith('A') ? 'B' : 'A'), t0 + 60000) === null && H.readTicket(tk.replace(String(t0), String(t0 - 999999)), t0 + 60000) === null, 'a forged or edited ticket is refused');
assert(H.readTicket(tk, t0 + 7 * 3600000) === null, 'tickets run out after a few hours');
assert(!H.plausible(5000, 5000) && H.plausible(5000, 60000) && !H.plausible(60 * H.PTS_PER_SEC + 1, 60000) && !H.plausible(-5, 60000) && !H.plausible(1.5, 60000), 'a score has to fit how long the game lasted');

const sub = (name, score, at, ticket = H.makeTicket(at - 120000)) => H.submit({ run: ticket, name, score, wave: 7, cycle: 1 }, '1.2.3.4', at);
let r = await sub('gjt', 120000, t0);
assert(r.ok && r.rank === 1 && r.top[0].name === 'GJT' && r.top[0].score === 120000, 'a good score goes on the table');
const once = H.makeTicket(t0);
await sub('aaa', 5000, t0 + 120000, once);
r = await sub('aaa', 9000, t0 + 130000, once);
assert(!r.ok && /already/.test(r.error), 'one score per game');
r = await H.submit({ run: H.makeTicket(t0), name: 'zzz', score: 9_000_000, wave: 1 }, 'x', t0 + 30000);
assert(!r.ok && /add up/.test(r.error), 'an impossible score is turned away');
r = await sub('xx', 5000, t0 + 200000);
assert(!r.ok, 'and so is a bad name');
await sub('tie', 120000, t0 + 300000);
let top = await H.top();
assert(top[0].name === 'GJT' && top[1].name === 'TIE', 'on a tie, whoever got there first stays ahead');
for (let i = 0; i < 120; i++) await sub('B' + String(i % 100).padStart(2, '0'), 1000 + i, t0 + 400000 + i * 1000);
top = await H.top(500);
assert(top.length === H.KEEP && top[top.length - 1].score > 1000 && (await H.top()).length === H.SHOW, 'the top 100 are kept, the top 10 shown');
assert(!JSON.stringify(top).includes('1.2.3.4'), 'nothing about who sent it is stored');

// the game: initials screen, HIGH SCORES on the title, a ticket at every game start
{
  const fs = await import('node:fs'), path = await import('node:path');
  const g = fs.readFileSync(path.join(root, 'src/pb/game.js'), 'utf8'), sc = fs.readFileSync(path.join(root, 'src/pb/scores.js'), 'utf8'), html = fs.readFileSync(path.join(root, 'powerbomb/index.html'), 'utf8');
  assert(/scores\.start\(\)/.test(g) && /scores\.gameOver\(/.test(g) && /if \(scores\.active\) \{ scores\.pad\(p\)/.test(g) && /if \(scores\.active\)/.test(g.split("window.addEventListener('keydown'")[1] || ''), 'every game gets a ticket; the initials screen takes the keys and the controller while it is up');
  assert(/data-act="scores">HIGH SCORES/.test(html) && /id="pbOverTable"/.test(html), 'HIGH SCORES on the title menu, and the table on the game over card');
  assert(/ENTER YOUR INITIALS/.test(sc) && /list\.length >= 10 && d\.score <= list\[9\]\.score/.test(sc), 'only a top-ten score asks for initials');
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert(v.rewrites.some((x) => x.source === '/api/scores' && x.destination === '/api/world?mod=scores'), '/api/scores goes through the shared function (no new function needed)');
}
process.exitCode = fail ? 1 : 0;
