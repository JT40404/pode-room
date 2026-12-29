// the rules ring: fed by everything he does, and his body rules get looked at even when nothing asks
import { rulesFrom } from '../api/_myrules.js';
import { creditLang, cleanLang, reviewDue, REVIEW_MS } from '../api/_cadlang.js';
import { streamsFrom } from '../api/_mindmap.js';
import { runLevels } from '../api/_levels.js';
import { DEFAULTS } from '../api/_levelkit.js';
let ok = 0, bad = 0; const t = (n, c) => { if (c) { ok++; console.log('ok', n); } else { bad++; console.log('FAIL', n); } };
const R = rulesFrom({ levels: [{ rule: 'open with a wave nobody can lose' }], craft: { jokes: ['cut the last word'], posts: ['name the thing first'], replies: [] }, moves: [{ move: 'leave a slot' }] }), p = { id: 'one_load_path', name: 'one load path', rule: 'every load runs down one path', status: 'trying', bornAt: 5 };
t('rules come from levels, videos, posts and his studies', R.length === 4 && /^building levels: /.test(R[0]) && /^making videos: /.test(R[1]));
const ring = streamsFrom({ cad: { summary: { v: 1, parts: 1, motors: 1, mass_g: 1, looks: 1 }, lang: { principles: [p] } }, rules: R }).find((s) => s.k === 'rules'); t('and they all reach the ring, his body rules first', ring.t.length === 5 && /^designing my body, one load path/.test(ring.t[0])); t('even with no body design loaded', streamsFrom({ rules: R }).some((s) => s.k === 'rules'));
const L = cleanLang({ principles: [p] }), used = (op) => creditLang(L, [op], ['s'], 2).used.length; t('a rule he names in the change counts, tag or no tag', used({ op: 'add', part: { id: 's', name: 'spring (one_load_path)' } }) === 1 && used({ op: 'set', id: 's', lang: 'one_load_path' }) === 1 && used({ op: 'set', id: 's', why: 'tidier' }) === 0 && used({ op: 'set', id: 'other', lang: 'one_load_path' }) === 0);
t('hours without touching a rule means a look back', reviewDue({ at: Date.now() - REVIEW_MS - 1 }) && !reviewDue({ at: Date.now() - 1000 }));
const lv = { ...JSON.parse(JSON.stringify(DEFAULTS[1])), name: 'the long hallway', blurb: 'one hallway, no snacks left.' }; let ask0 = ''; const r = await runLevels({ deps: { state: { levels: [{ ...DEFAULTS[0], id: 'a' }], stats: {}, log: [], wishes: [] }, ideas: [], lessons: '', rules: [{ rule: 'slow the first wave down' }], ask: async (q) => { ask0 = q.messages[0].content; return JSON.stringify({ level: lv, rule: 'put the first tower spot where the path turns' }); } } }); t('each level leaves a rule behind, and the next one starts from them', r.rule.rule.startsWith('put the first') && /slow the first wave down/.test(ask0));
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
