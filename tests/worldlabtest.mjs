// pode abode: the land around his room is his to build on; the room and the view of it stay clear; code checks every change
import * as W from '../api/_worldlab.js';
import * as G from '../api/_grow.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
const shop = { id: 'workshop', name: 'workshop', about: 'where i work on my designs', at: [-16, -12], show: 'body', parts: [{ shape: 'box', size: [6, 3, 5], at: [0, 1.5, 0], color: '#8a6a4a' }, { shape: 'cylinder', size: [1, 0.9, 1], at: [4.5, 0.45, 0], color: '#555555' }] };
let r = W.applyWorldOps({}, [{ op: 'add_place', place: shop, why: 'a place to work' }]);
t('he can build a place of his own on the land around his room', r.applied.length === 1 && r.world.places[0].show === 'body' && r.world.places[0].parts.length === 2);
r = W.applyWorldOps(r.world, [{ op: 'add_place', place: { ...shop, id: 'onroom', name: 'on the room', at: [1, 1] } }]);
t('nothing can be built on his room', r.applied.length === 0 && /sits on his room/.test(r.skipped[0]));
r = W.applyWorldOps(r.world, [{ op: 'add_place', place: { ...shop, id: 'wall', name: 'wall', at: [0, 15] } }]);
t('or in the view people have of it', r.applied.length === 0 && /view of his room/.test(r.skipped[0]));
r = W.applyWorldOps(r.world, [{ op: 'add_place', place: { ...shop, id: 'shop2', name: 'shop two', at: [-17, -13] } }]);
t('places can\'t overlap each other', r.applied.length === 0 && /overlaps/.test(r.skipped[0]));
r = W.applyWorldOps(r.world, [{ op: 'add_parts', place: 'workshop', parts: [{ shape: 'cone', size: [6, 3, 6], at: [0, 4.5, 0], color: '#aa3333', label: 'my workshop' }] }, { op: 'add_place', place: { id: 'tower', name: 'tower', at: [30, -40], parts: [{ shape: 'cylinder', size: [3, 60, 3], at: [0, 30, 0], color: '#ffffff' }] } }]);
t('he can keep adding to a place, but nothing taller than the limit', r.applied.length === 1 && /taller than/.test(r.skipped[0]) && r.world.places[0].parts.length === 3);
r = W.applyWorldOps(r.world, [{ op: 'move_place', place: 'workshop', at: [-25, -20] }, { op: 'remove_parts', place: 'workshop', ids: [r.world.places[0].parts[1].id] }]);
t('he can move what he built and take pieces away', r.world.places[0].at[0] === -25 && r.world.places[0].parts.length === 2);
const bad = W.cleanPlace({ name: 'the annex', at: [20, 20], parts: [] });
t('room secrets never show up in what he builds', bad === null && W.cleanPart({ shape: 'box', label: 'evil pode lives here' }).label === undefined);
t('only simple shapes, nothing outside the list', W.cleanPart({ shape: 'teapot' }) === null);
const p = W.buildPrompt(r.world, { log: [{ v: 2, note: 'built the roof', skipped: [] }] });
t('every session he sees what he built and decides what comes next, his own call', /what you've built so far/.test(p) && /your imagination and your call|decide what you want this place to become/.test(p + W.SYSTEM) && /workshop/.test(W.SYSTEM));
const dg = G.digest({ world: [{ at: 20, v: 3, places: 2, parts: 9, vision: 'a quiet town', note: 'built a workshop', changes: [{}], skipped: [] }] }, 10);
t('what he builds goes into his growth cycle', /pode abode since your last cycle/.test(dg) && /built a workshop/.test(dg));
const ev = G.worldEvidence([{ at: 20, beliefs: ['b1'], changes: [{}, {}], skipped: [] }, { at: 25, beliefs: ['b2'], changes: [], skipped: ['x', 'y'] }], 10);
t('a belief that leads to building that holds up counts for it, one that gets skipped counts against it', ev.b1.avg > 0 && ev.b2.avg < 0);
t('the world is one of the things his beliefs are about', G.AREAS.includes('world'));
const old = W.cleanWorld({ places: [{ id: 'front', name: 'front shop', at: [-14, 12], parts: [{ shape: 'box', size: [4, 2, 2], at: [0, 1, 0] }] }] });
t('a place built where people can\'t see it is moved behind the room', W.settle(old).length === 1 && old.places[0].at[1] < 0);
{
  const r2 = W.applyWorldOps({}, [{ op: 'set_look', look: { style: 'realistic', sky: { top: '#2a0f4a' }, sun: { intensity: 9 }, fog: { color: '#ffb36b', near: 1, far: 99999 } } }]);
  t('he can change how his world looks, from cartoon to realistic and anything between', r2.world.look.style === 'realistic' && r2.world.look.sky.top === '#2a0f4a');
  t('the numbers stay in sane ranges', r2.world.look.sun.intensity === 5 && r2.world.look.fog.near === 10 && r2.world.look.fog.far === 1500);
  t('parts can have their own finish', W.cleanPart({ shape: 'box', finish: 'metal' }).finish === 'metal' && W.cleanPart({ shape: 'box', finish: 'lava' }).finish === undefined);
  t('he is told the look is his call', /as close to real or as far from it as you like/.test(W.buildPrompt(r2.world)));
}
{
  const built = W.applyWorldOps({}, [{ op: 'add_place', place: { id: 'a', name: 'a', at: [-20, -20], parts: [{ shape: 'box', size: [2, 2, 2], at: [0, 1, 0] }] } }]).world;
  const r3 = W.applyWorldOps(built, [{ op: 'remake', why: 'start over' }, { op: 'add_place', place: { id: 'b', name: 'b', at: [20, -30], parts: [{ shape: 'sphere', size: [3, 3, 3], at: [0, 1.5, 0] }] } }, { op: 'set_look', look: { land: { show: false, height: 9 }, clouds: false, snow: false, peeker: false } }]);
  t('he can tear everything down and build a new world in the same session', r3.world.places.length === 1 && r3.world.places[0].id === 'b');
  t('the land, clouds, snow and the peeker are his to change too', r3.world.look.land.show === false && r3.world.look.land.height === 2.5 && r3.world.look.clouds === false && r3.world.look.peeker === false);
  t('his room is still off limits after a remake', W.applyWorldOps(r3.world, [{ op: 'add_place', place: { id: 'c', name: 'c', at: [0, 0], parts: [{ shape: 'box', size: [1, 1, 1], at: [0, 0.5, 0] }] } }]).applied.length === 0);
}
{
  const pl = W.cleanPlace({ id: 'w', name: 'w', at: [-20, -20], parts: [{ id: 'a', shape: 'sphere', size: [1.2, 0.8, 1.2], at: [0, 0.1, 0] }] });
  t('a piece that sinks into the ground is lifted to rest on it', W.settleParts(pl).length === 1 && Math.abs(W.box(pl.parts[0]).lo[1]) < 0.01);
  const rot = W.box(W.cleanPart({ shape: 'box', size: [4, 0.2, 0.2], at: [0, 1, 0], rot: [0, 0, 90] }));
  t('the checks know what a rotated piece really takes up', rot.hi[1] - rot.lo[1] > 3.9);
  const two = W.cleanPlace({ id: 'x', name: 'x', at: [-20, -20], parts: [{ id: 'a', shape: 'box', size: [2, 2, 2], at: [0, 1, 0] }, { id: 'b', shape: 'box', size: [1.8, 1.8, 1.8], at: [0.1, 1, 0] }, { id: 'c', shape: 'box', size: [0.5, 0.5, 0.5], at: [5, 0.25, 0], label: 'one' }, { id: 'd', shape: 'box', size: [0.5, 0.5, 0.5], at: [5.5, 0.25, 0], label: 'two' }] });
  const ck = W.placeChecks(two).map((c) => c.text).join(' | ');
  t('the checks catch pieces inside each other and labels on top of each other', /a and b are \d+% inside/.test(ck) && /labels on c and d/.test(ck));
  const r4 = W.applyWorldOps({ places: [W.cleanPlace({ id: 'y', name: 'y', at: [-20, -20], parts: [{ id: 'a', shape: 'box', size: [2, 2, 2], at: [0, 1, 0] }] })] }, [{ op: 'add_parts', place: 'y', parts: [{ id: 'z', shape: 'box', size: [1.5, 1.5, 1.5], at: [0, 1, 0] }] }]);
  t('a new piece built mostly inside another is refused', r4.applied.length === 0 && /inside what's there/.test(r4.skipped[0]));
  t('he sees the checks every session', /the checks on what you built/.test(W.buildPrompt({ v: 1, places: [two] })) && /inside each other/.test(W.buildPrompt({ v: 1, places: [two] })));
}
{
  const w5 = W.applyWorldOps({}, [{ op: 'add_place', place: { id: 'l', name: 'l', at: [-20, -20], parts: [{ id: 'lamp', shape: 'sphere', size: [0.4, 0.4, 0.4], at: [0, 2, 0], glow: true, label: 'lamp' }] } }]).world;
  const r5 = W.applyWorldOps(w5, [{ op: 'edit_part', place: 'l', id: 'lamp', set: { label: '' } }]);
  t('he can take just the words off a piece and keep the piece', r5.world.places[0].parts.length === 1 && !r5.world.places[0].parts[0].label && r5.world.places[0].parts[0].glow);
}
{
  const w6 = W.applyWorldOps({}, [{ op: 'add_place', place: { id: 'm', name: 'm', at: [-20, -20], parts: [{ id: 'a', shape: 'box', size: [1, 1, 1], at: [0, 0.5, 0] }] } }]).world;
  const r6 = W.applyWorldOps(w6, [{ op: 'edit_part', place: 'm', id: 'a', set: { at: [-21, 0.5, -20] } }]);
  t('a piece given world coordinates by mistake is refused with a reason he can use', r6.applied.length === 0 && /measured from its place's centre/.test(r6.skipped[0]));
}
{ // anything he builds can say what it is and why it's there, for people who click it
  const W = await import('../api/_worldlab.js');
  const tw = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const p = W.cleanPart({ id: 'bench', shape: 'box', size: [2, 1, 1], at: [0, 0.5, 0], about: 'the bench: where the body gets tested one joint at a time, because paper never complained about a bad knee.' });
  tw('a piece keeps its about', /paper never complained/.test(p.about));
  tw('an about with a link never gets in', !W.cleanPart({ shape: 'box', about: 'see https://x.y' }).about);
  const w = W.cleanWorld({ v: 1, places: [{ name: 'workshop', at: [-14, -12], parts: [p, { id: 'lamp', shape: 'sphere', label: 'lamp' }] }] });
  const d = W.describe(w);
  tw('he sees his pieces by id, and which still need an about', /pieces: bench \(box\)/.test(d) && /lamp \(sphere, "lamp", no about yet\)/.test(d));
  tw('he is asked to give his pieces an about for visitors', /people walking around pode abode can click anything you built/.test(W.buildPrompt(w)));
  const r = W.applyWorldOps(w, [{ op: 'edit_part', place: 'workshop', id: 'lamp', set: { about: 'a lamp, for when the ideas get dark.' } }]);
  tw('edit_part can give a piece its about', /ideas get dark/.test(r.world.places[0].parts.find((q) => q.id === 'lamp').about));
}
// building nothing for several sessions in a row gets a nudge to build something new
{
  const W2 = await import('../api/_worldlab.js');
  const w0 = W2.normWorld ? W2.normWorld({}) : { v: 1, places: [], look: {} };
  const idleLog = [1, 2, 3].map((i) => ({ v: i, note: 'nothing new goes down this session', changes: [] }));
  const ok1 = /your last 3 sessions added nothing new/.test(W2.buildPrompt(w0, { log: idleLog }));
  const ok2 = !/added nothing new/.test(W2.buildPrompt(w0, { log: [{ v: 4, note: 'added a pond', changes: [1, 2, 3] }, ...idleLog] }));
  console.log((ok1 && ok2 ? 'ok ' : 'FAIL ') + 'three idle world sessions in a row get a nudge; a busy one clears it'); if (!(ok1 && ok2)) process.exitCode = 1;
}
// his landscape: landforms, painted ground, water and air
{
  const W3 = await import('../api/_worldlab.js');
  const say = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  say('a hill behind the room is kept', !!W3.cleanForm({ kind: 'hill', at: [0, -200], radius: 60, height: 30 }));
  say('a hill in front of the room, close in, is refused (it would block the view)', W3.cleanForm({ kind: 'hill', at: [0, 120], radius: 40, height: 20 }) === null);
  say('a far-off hill in front is fine', !!W3.cleanForm({ kind: 'hill', at: [0, 520], radius: 80, height: 40 }));
  const pond = W3.cleanForm({ kind: 'pond', at: [30, 60], radius: 25, height: 9 });
  say('a pond in front is allowed and always dips, within its depth limits', pond && pond.height < 0 && pond.height >= -12);
  say('nothing can be dug or raised on the room\'s patch', W3.cleanForm({ kind: 'basin', at: [2, 2], radius: 20, height: -5 }) === null);
  const L = W3.cleanLook({ terrain: [{ kind: 'ridge', at: [-200, -150], radius: 30, height: 25, length: 200, angle: 30 }, { kind: 'volcano', at: [0, -300] }], land: { base: 0.3 }, ground: { lit: '#88cc44', deep: 'nope' }, paint: [{ at: [40, 40], radius: 20, color: '#e8d08a' }, { at: [1, 1], color: 'red' }], water: { color: '#2266aa' }, air: { kind: 'fireflies', color: '#ffd96a', amount: 2 } });
  say('his look keeps the ridge, drops an unknown landform, keeps the base, good colours, paint and water', L.terrain.length === 1 && L.terrain[0].length === 200 && L.land.base === 0.3 && L.ground.lit === '#88cc44' && !L.ground.deep && L.paint.length === 1 && L.water.color === '#2266aa');
  say('the air is clamped to its limits', L.air.kind === 'fireflies' && L.air.amount === 1);
  const r = W3.applyWorldOps({ v: 1, places: [], look: { land: { height: 1.2 } } }, [{ op: 'set_look', look: { land: { base: 0.5 }, terrain: [{ kind: 'pond', at: [40, 40], radius: 20, height: -3 }] } }]);
  say('set_look merges land settings and lays down a pond', r.world.look.land.height === 1.2 && r.world.look.land.base === 0.5 && r.world.look.terrain[0].kind === 'pond');
  const p = W3.buildPrompt({ v: 1, places: [] }, { self: '- my eyes are big and yellow' });
  say('the prompt explains the land and shows how he sees himself', /reshape/.test(p) && /terrain/.test(p) && /my eyes are big and yellow/.test(p));
}
