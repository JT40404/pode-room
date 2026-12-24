// pode learns how his robot body needs to move from how he moves in powerbomb: recorder, server, and the CAD side
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
let fail = 0;
const assert = (c, m) => { if (c) console.log('ok  ', m); else { fail++; console.log('FAIL', m); } };
const store = new Map();
const run = ([cmd, ...a]) => {
  cmd = String(cmd).toUpperCase();
  if (cmd === 'GET') return store.get(a[0]) ?? null;
  if (cmd === 'SET') { store.set(a[0], String(a[1])); return 'OK'; }
  if (cmd === 'INCR') { const v = Number(store.get(a[0]) || 0) + 1; store.set(a[0], String(v)); return v; }
  if (cmd === 'EXPIRE') return 1;
  if (cmd === 'LPUSH') { const l = store.get(a[0]) || []; l.unshift(...a.slice(1).reverse()); store.set(a[0], l); return l.length; }
  if (cmd === 'LTRIM') { const l = store.get(a[0]) || []; store.set(a[0], l.slice(Number(a[1]), Number(a[2]) + 1)); return 'OK'; }
  if (cmd === 'LRANGE') return (store.get(a[0]) || []).slice(Number(a[1]), Number(a[2]) + 1);
  throw new Error('fake redis: ' + cmd);
};
Object.assign(process.env, { UPSTASH_REDIS_REST_URL: 'https://fake-redis', UPSTASH_REDIS_REST_TOKEN: 't', ANTHROPIC_API_KEY: 'test', PODE_AI_DAILY_CALLS: '0' });
globalThis.fetch = async (url, opts) => { const b = JSON.parse(opts.body); const out = String(url).endsWith('/pipeline') ? b.map((c) => ({ result: run(c) })) : { result: run(b) }; return { ok: true, json: async () => out }; };
globalThis.localStorage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } };
const Mv = await import(root + '/src/pb/moves.js');
const S = await import(root + '/api/_moves.js');
const C = await import(root + '/api/_cadlib.js');
const D = await import(root + '/api/_cad.js');

// the recorder, on a fake game body: stand, jump, flip once, land
{
  const q = (a) => ({ z: Math.sin(a / 2), w: Math.cos(a / 2) });
  const body = (y) => ({ quaternion: q(0), position: { y }, velocity: { y: 0 }, angularVelocity: { z: 0 } });
  const P = { torso: body(0.86), thighL: body(0.5), thighR: body(0.5), shinL: body(0.2), shinR: body(0.2), held: null };
  const game = { pode: P, state: { air: false } };
  const m = Mv.createMoves(); m.start();
  const dt = 1 / 60;
  for (let i = 0; i < 60; i++) m.step(dt, game);
  game.state.air = true;
  for (let i = 0; i < 60; i++) { const f = i / 59; P.torso.position.y = 0.86 + Math.sin(f * Math.PI) * 1.2; P.torso.velocity.y = Math.cos(f * Math.PI) * 4; P.torso.quaternion = q(f * Math.PI * 2 * 0.999); P.thighL.quaternion = q(f * Math.PI * 2 * 0.999 + 0.6); P.torso.angularVelocity.z = 12; m.step(dt, game); }
  game.state.air = false; P.torso.velocity.y = -4; m.step(dt, game);
  for (let i = 0; i < 600; i++) m.step(dt, game);
  m.event('throw', { vx: 3, vy: 4 }); m.event('powerbomb', { v: 7.5 }); m.event('superSling', {});
  const sum = m.finish();
  assert(sum && sum.jumps.length === 1 && sum.jumps[0].h > 1.1 && sum.jumps[0].flips > 0.9 && sum.jumps[0].air > 0.9, 'a jump is recorded: how long, how high, how far round');
  assert(sum.hip[1] >= 30 && sum.spinVel > 600 && sum.throws[0] === 5 && sum.bombs[0] === 7.5 && sum.superSlings === 1, 'hip swing, spin speed, throws, powerbombs and slings are counted');
  assert(!/"(wallet|name|session|ip|player|id)"/i.test(JSON.stringify(sum)), 'nothing about the player is in it');
  const sent = []; const ok = await m.send(sum, { fetchImpl: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; } });
  assert(ok && sent.length === 1, 'it is sent at game over');
  Mv.setLearn(false);
  assert(!(await m.send(sum, { fetchImpl: async () => { sent.push(1); return { ok: true }; } })) && sent.length === 1, 'a player who switches it off sends nothing');
  Mv.setLearn(true);
  const short = Mv.createMoves(); short.start(); short.step(1, game); assert(short.finish() === null, 'a game too short to learn from sends nothing');

  // the server: checks it, keeps it, rolls it up
  assert(S.cleanSummary({ ...sum, v: 2 }) === null && S.cleanSummary({ v: 1, secs: 3 }) === null, 'junk and too-short games are turned away');
  const wild = S.cleanSummary({ ...sum, jumps: [{ air: 999, h: -5, flips: 1e9 }], hipVel: 1e12 });
  assert(wild.jumps.length === 1 && wild.jumps[0].air === 8 && wild.jumps[0].h === 0 && wild.jumps[0].flips === 20 && wild.hipVel === 20000, 'numbers out of range are clamped');
  for (let i = 0; i < 5; i++) await S.record(sum, 1e12 + i);
  const agg = await S.readAgg();
  assert(agg.games === 5 && agg.jumps === 5 && agg.height.p90 > 1.1 && agg.powerbombs === 5, 'the games roll up into jump, flip and joint stats');
  const real = S.realScale(agg, 326);
  assert(real.jumpMm > 250 && real.jumpMm < 400 && real.takeoff > 2 && real.airtime > 0.4, 'scaled to his real size and real gravity');

  // the CAD side: his prompt and his abilities use it
  const pr = D.buildPrompt(C.SEED, { moves: real });
  assert(/how you really move, from 5 games/.test(pr) && /the plushie and the squishy don't move/.test(pr), 'his design sessions are told how he really moves');
  const legs = []; for (const [sd, x] of [['l', -60], ['r', 60]]) for (const [nm, y] of [['hip_pitch', 70], ['knee', 45], ['ankle_pitch', 20]]) legs.push({ op: 'add', part: { id: 'm_' + nm + sd, kind: 'actuator', shape: 'box', size: [40, 37, 20], at: [x, y, -30], mass_g: 60, torque_kgcm: 60, stall_current_a: 2.5, parent: 'base' } }, { op: 'add', part: { id: nm + '_' + sd, kind: 'frame', shape: 'box', size: [20, 40, 20], at: [x, y, 0], mass_g: 30, parent: 'belly', joint: { type: 'revolute', name: nm, pivot: [x, y + 15, 0], axis: [1, 0, 0], range: [-10, 10], actuator: 'm_' + nm + sd } } });
  const withLegs = C.applyOps(C.SEED, legs).spec;
  const big = { ...real, jumpMm: 2400, knee: [0, 120], hip: [-70, 70] };
  const a1 = C.abilities(withLegs, big), a0 = C.abilities(withLegs, null);
  const fl = (a) => a.find((x) => x.id === 'flip').missing.join(' ');
  assert(/jump 2400 mm like he does in powerbomb/.test(fl(a1)) && !/2400/.test(fl(a0)), 'flip strength is judged against the jumps he really makes');
  assert(/knee swing of 108°/.test(a1.find((x) => x.id === 'walk').missing.join(' ')), 'his knees need to swing as far as they do in the game');
  assert(C.abilities(withLegs, big).find((x) => x.id === 'walk') && typeof fl(a0) === 'string', 'abilities still work without any gameplay data');
}

// the game: a switch to turn it off, and the how-to says what it is
{
  const fs = await import('node:fs'), path = await import('node:path');
  const html = fs.readFileSync(path.join(root, 'powerbomb/index.html'), 'utf8'), g = fs.readFileSync(path.join(root, 'src/pb/game.js'), 'utf8');
  assert(/id="pbLearn"/.test(html) && /pode learns from your games/.test(html) && /anonymous/.test(html), 'the page explains it and has an off switch');
  assert(/moves\.step\(sd, game\)/.test(g) && /moves\.send\(moves\.finish\(\{ score: d\.score/.test(g) && /moves\.start\(\)/.test(g), 'the game records each game and sends it at game over');
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert(v.rewrites.some((x) => x.source === '/api/moves' && x.destination === '/api/world?mod=moves'), '/api/moves goes through the shared function');
}
process.exitCode = fail ? 1 : 0;
