// every part of him shares what it knows, only where it applies, and never what's private
import { readFileSync } from 'node:fs';
import * as D from '../api/_digest.js';
import { fairShare } from '../api/_grow.js';
import { measure } from '../api/_checkup.js';
import { corners } from '../api/_corners.js';
let ok = 0, bad = 0; const t = (n, c) => { if (c) { ok++; console.log('ok', n); } else { bad++; console.log('FAIL', n); } };
const S = [
  { k: 'lab', label: 'his lab notes', t: ['a spring in the ankle softens the landing before it reaches the knee', 'silicone needs ten millimetres around the pattern'] },
  { k: 'rules', label: 'his own rules', t: ['building levels: slow the first wave down so the player learns the lanes', 'writing posts: name the thing first'] },
  { k: 'game', label: 'his game', t: ['players keep landing on the glass table with a flip'] },
  { k: 'memes', label: 'memes', t: ['a format spreads when it leaves an open slot', 'people copy the player who loses funny, not the one who wins'] },
  { k: 'business', label: 'toy business', t: ['parents ask about safety before they ask about anything else'] }, { k: 'world', label: 'abode', t: ['a quiet garden by the pond'] }];
const rel = (f, o) => D.relevant(S, f, o).map((r) => r.k);
t('a body session about landing gets the ankle note and what players do', (() => { const r = rel('how the knees and ankles take a landing after a flip on the table'); return r.includes('lab') && r.includes('game') && !r.includes('world'); })());
t('a level session gets his level rule', rel('design the first wave of a level with three lanes for the player')[0] === 'rules');
t('nothing in common means nothing is handed over', rel('good morning how are you today').length === 0 && rel('').length === 0);
t('a part never gets its own lines back', !rel('ankle landing knee spring', { exclude: ['lab'] }).includes('lab'));
t('one loud part cannot crowd the rest out', D.relevant([{ k: 'a', label: 'a', t: Array.from({ length: 9 }, (_, i) => `ankle spring variant${'abcdefghi'[i].repeat(4)} tried${'qwertyuio'[i].repeat(5)} bench${'zxcvbnmas'[i].repeat(5)}`) }, { k: 'b', label: 'b', t: ['players bend the ankle spring sideways during flips'] }, { k: 'c', label: 'c', t: Array.from({ length: 90 }, (_, i) => `garden lantern ${String.fromCharCode(97 + i % 26).repeat(5)}`) }], 'ankle spring').filter((r) => r.k === 'a').length === 2);
const who = async (w, f) => { const r = await D.digestLines({ who: w, focus: f, streams: S }); return [...r.lately, ...r.relevant].join('\n'); };
t('the business study only reaches the parts that need it', !/toy business/.test(await who('room', 'what do parents ask about safety')) && /toy business/.test(await who('research', 'what do parents ask about safety')));
t('a part is not read its own rules back', !/slow the first wave/.test(await who('levels', 'first wave lanes player')) && /slow the first wave/.test(await who('world', 'first wave lanes player')));
const src = (f) => readFileSync(new URL(`../api/${f}`, import.meta.url), 'utf8');
t('underneath is never shared', /SKIP = new Set\(\['deep'\]\)/.test(src('_digest.js')) && /!SKIP\.has\(s\.k\)/.test(src('_digest.js')));
t('every part that thinks reads the shared pool', Object.entries({ '_market.js': 'market', '_memes.js': 'memes', '_loop.js': 'loop', '_body.js': 'research', '_worldlab.js': 'world', '_tokenlab.js': 'token', '_outside.js': 'outside', '_content.js': 'content', '_checkup.js': 'checkup', '_diary.js': 'diary', '_xreply.js': 'reply', '_levels.js': 'levels' }).every(([f, w]) => src(f).includes(`who: '${w}'`)) && /lessonsFor\('cad', 6, \{ focus/.test(src('_cad.js')) && /lessonsFor\('room', 6, \{ focus: message/.test(src('pode.js')));
t('the private paper books stay out of it', !/_eco|_scout|_practice/.test(src('_digest.js')) && ['_eco.js', '_scout.js'].every((f) => !/_digest\.js/.test(src(f))));
const parts = ['your subconscious ' + 'stir / '.repeat(2000), 'his body: ' + 'x / '.repeat(1500), 'his token: short', 'your game lab: last but not least'], F = fairShare(parts, 6000);
t('too much to read trims every part instead of dropping the last ones', F.length <= 6000 && /his token: short/.test(F) && /last but not least/.test(F) && /his body/.test(F) && F.length > 5000);
t('and nothing is cut when it fits', fairShare(['a b', 'c'], 100) === 'a b\nc');
const now = Date.now(), f = measure({ links: { world: { at: now - 20 * 3600e3 }, cad: { at: now - 3600e3 }, reply: { at: 1 } }, now });
t('his checkup notices a part that fell out of the loop', f.length === 1 && f[0].area === 'world');
t('a rule he made can be a post of its own', corners({ rules: [{ rule: 'build the walls first', from: 'the booth line' }] }).some((c) => c.id.startsWith('rule-')));
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
