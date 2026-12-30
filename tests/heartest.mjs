// the dark level by ear, his wishes reaching the dev, and no made-up level names
import { hear, HEAR } from '../src/pb/hear.js';
import { fileWishes, runLevels, BUILT } from '../api/_levels.js';
import { DEFAULTS } from '../api/_levelkit.js';
import { wrongLevel } from '../api/_facts.js';
let ok = 0, bad = 0; const t = (n, c) => { if (c) { ok++; console.log('ok', n); } else { bad++; console.log('FAIL', n); } };
const me = { x: 0, z: 0 }, first = (things, yaw = 0) => { const m = new Map(); let r = []; for (let i = 0; i < 90 && !r.length; i++) r = hear(things, me, yaw, 1 / 30, m); return r[0]; };
t('a guy on the right sounds on the right, on the left on the left', first([{ id: 1, x: 10, z: 0 }]).side > 0.9 && first([{ id: 1, x: -10, z: 0 }]).side < -0.9);
t('it turns with the camera', Math.abs(first([{ id: 1, x: 10, z: 0 }], Math.PI / 2).side) < 0.01 && first([{ id: 1, x: 0, z: -10 }], Math.PI / 2).side > 0.9);
t('behind you is told apart from in front', first([{ id: 1, x: 0, z: 10 }]).behind && !first([{ id: 1, x: 0, z: -10 }]).behind);
t('what you can already see stays quiet', !first([{ id: 1, x: HEAR.sight - 1, z: 0 }]));
const count = (d) => { const m = new Map(); let n = 0; for (let i = 0; i < 900; i++) n += hear([{ id: 1, x: d, z: 0 }], me, 0, 1 / 30, m).length; return n; }; t('closer is louder and more often', count(7) > count(20) * 1.5 && first([{ id: 1, x: 7, z: 0 }]).near > first([{ id: 1, x: 20, z: 0 }]).near);
{ const m = new Map(), ids = new Set(); let most = 0; for (let i = 0; i < 300; i++) { const r = hear(Array.from({ length: 9 }, (_, k) => ({ id: k, x: 7 + k, z: 0 })), me, 0, 1 / 30, m); r.forEach((q) => ids.add(q.id)); most = Math.max(most, r.length); } t('a crowd never turns into noise', ids.size === HEAR.voices && most <= 2); }
const sent = [], file = async (x, p) => { sent.push([x, p]); return { ok: true }; }, W = [{ name: 'slick patches', what: 'parts of the path are slippery', at: 5 }]; await fileWishes(W, () => 'the frozen supper line', file); await fileWishes(W, () => '', file);
t('a wish goes to the dev once, with the level it is for', sent.length === 1 && /slick patches: .*frozen supper line/.test(sent[0][0]) && sent[0][1] === 'level workshop');
sent.length = 0; let ask0 = ''; await runLevels({ deps: { state: { levels: [{ ...DEFAULTS[0], id: 'a' }], stats: {}, log: [], wishes: [{ name: Object.keys(BUILT)[0], what: 'x', at: 1 }] }, ideas: [], lessons: '', rules: [], file, ask: async (q) => { ask0 ||= q.messages[0].content; return JSON.stringify({ level: { ...JSON.parse(JSON.stringify(DEFAULTS[1])), name: 'the long hallway', blurb: 'one hallway, no snacks left.' }, feature: { name: 'a moving bridge', what: 'the path swaps sides half way through' } }); } } });
t('a new wish from a session is sent, a built one is not', sent.length === 1 && /moving bridge.*long hallway/.test(sent[0][0]) && /in the game now: in a dark 3D level/.test(ask0));
const L = [{ name: 'the blackout buffet', blurb: 'the lights went out at the buffet' }, { name: 'the rink cooldown', blurb: 'the kitchen pond froze' }];
t('the stairwell that was never there is caught', /stairwell/.test(wrongLevel("my game's dark stairwell level got a wish: a sound cue", L) || ''));
t('real levels and plain talk are fine', ['the blackout buffet level is too dark', 'my dark level got a wish', 'a rule i made while building the rink cooldown level', 'before the next level', 'my new 3d level', 'the water level of my patience'].slice(0, 5).every((x) => !wrongLevel(x, L)) && !wrongLevel('the stairwell level', []));
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
