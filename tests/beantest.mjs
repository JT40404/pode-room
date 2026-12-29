// the good bean: it comes after round 4's last level, picks carry on, and every skill really does something in the game
import { SKILLS, isFinale, roundLabel, maxHearts, spaceTune, openSkills, noPerks, plusOf } from '../src/pb/beans.js';
import { createGame } from '../src/pb/physics.js';
import { createSpace } from '../src/pb/space.js';
import { createArena, A } from '../api/_arena.js';
import { createSiege, cheaper } from '../api/_siege.js';
import { DEFAULTS, towersOf } from '../api/_levelkit.js';
let f = 0; const t = (n, ok) => { console.log(ok ? 'ok  ' : 'FAIL', n); if (!ok) f++; };
const arena = DEFAULTS.find((l) => l.mode === 'arena'), siege = DEFAULTS.find((l) => l.mode === 'siege'), idle = { q: 0, w: 0, o: 0, p: 0, arms: 0, jump: 0 };
t('the good bean comes after rounds 4 and 8, not before', [0, 1, 2, 3, 4, 7].map(isFinale).join() === 'false,false,false,true,false,true');
t('rounds and new game plus are named right', roundLabel(1) === 'round 2' && roundLabel(4) === 'NG+1' && roundLabel(6) === 'round 3 · NG+1' && plusOf(3) === 0);
t('eight skills, each can be taken twice', SKILLS.length === 8 && openSkills(noPerks()).length === 8 && !openSkills({ ...noPerks(), legs: 2 }).some((s) => s.id === 'legs'));
t('hearts: one more each time', maxHearts({ heart: 2 }) === 5 && maxHearts(undefined) === 3);
// the living room
const top = (legs) => { const g = createGame({}); g.state.perks = { legs }; for (let i = 0; i < 40; i++) g.step(1 / 60, idle); let y = 0; for (let i = 0; i < 80; i++) g.step(1 / 60, { ...idle, jump: 1 }); for (let i = 0; i < 90; i++) { g.step(1 / 60, idle); y = Math.max(y, g.pode.torso.position.y); } return y; };
const a = top(0), b = top(2); t(`legs jump higher in the room (${a.toFixed(1)} to ${b.toFixed(1)})`, b > a * 1.15);
const bitten = (shield) => { const ev = [], g = createGame({ onEvent: (n) => ev.push(n) }); g.state.shield = shield; g.startWave(); for (let i = 0; i < 60 * 60 && !ev.includes('chomp'); i++) g.step(1 / 60, idle); return { ev, g }; };
const s1 = bitten(1); t('bean skin takes the first bite in the room, and only the first', s1.ev.indexOf('beanSkin') >= 0 && s1.ev.indexOf('beanSkin') < s1.ev.indexOf('chomp') && s1.g.state.hearts === 2 && s1.ev.filter((x) => x === 'beanSkin').length === 1);
// space
const fly = (perks) => { const s = createSpace({ seed: 5, perks, tune: spaceTune({}, perks) }); const x = s.state.pode.x; for (let i = 0; i < 40; i++) s.step(1 / 60, { right: 1 }); return s.state.pode.x - x; };
t('legs fly faster in space', fly({ legs: 2 }) > fly({}) * 1.12);
t('the sling and combo windows grow', spaceTune({ perfectWindow: 0.5, comboWindow: 2.6 }, { sling: 1, mode: 1 }).perfectWindow > 0.6 && spaceTune({}, { mode: 1 }).comboWindow === 3.5);
const hits = (perks) => { const ev = [], s = createSpace({ seed: 5, perks, onEvent: (n, d) => ev.push([n, d]) }); for (let i = 0; i < 60 * 90 && !ev.some((e) => e[0] === 'spaceHit'); i++) s.step(1 / 60, {}); return ev.map((e) => e[0]); };
const h = hits({ shield: 1 }); t('bean skin takes the first shard in space', h.includes('beanSkin') && h.indexOf('beanSkin') < h.indexOf('spaceHit') && !hits({}).includes('beanSkin'));
// the 3D level
const grab = (arms) => { const s = createArena({ level: arena, seed: 3, perks: { arms } }); for (let i = 0; i < 60; i++) s.step(1 / 30, {}); const g = s.guys[0]; s.guys.splice(1); g.size = 1; g.state = 'stun'; g.t = 9; g.vx = g.vz = 0; g.x = s.pode.x; g.z = s.pode.z + A.reach + 0.6; s.pode.face = 0; s.tables = s.tables.filter((q) => Math.hypot(q.x - s.pode.x, q.z - s.pode.z) > 4); s.step(1 / 60, { grab: 1 }); return !!s.pode.held; };
t('long arms grab from further away', !grab(0) && grab(1));
{ const s = createArena({ level: arena, seed: 3, perks: { shield: 1 } }); let skin = 0; const q = createArena({ level: arena, seed: 3, perks: { shield: 1 }, onEvent: (n) => { if (n === 'beanSkin') skin++; } }); for (let i = 0; i < 30 * 40 && q.hearts === 3; i++) q.step(1 / 30, {}); t('bean skin takes the first hit in the 3D level', s.shield === 1 && skin === 1 && q.hearts === 2 && q.hits === 1); }
// tower defense
{ const T = towersOf(siege), c = cheaper(T, 1), p = createSiege({ level: siege }), r = createSiege({ level: siege, perks: { crumbs: 1, heart: 1, shield: 1 } });
  t('side of beans: cheaper towers, more crumbs', Object.keys(T).every((k) => c[k].cost < T[k].cost) && r.crumbs > p.crumbs && r.T.beans.cost === c.beans.cost && cheaper(T, 0) === T);
  t('big heart gives two more bites there', r.bites === p.bites + 2);
  for (const s of [p, r]) for (let i = 0; i < 30 * 90 && s.leaked === 0 && s.phase !== 'lost'; i++) s.step(1 / 30, {}); t('bean skin bounces the first guy who gets through', r.shield === 0 && r.leaked === 1); }
process.exit(f ? 1 : 0);
