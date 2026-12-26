import fs from 'node:fs';
import { terminalPrompt, systemPrompt, ROOM_WORDS, VOID, WHAT_THIS_IS, ASKED_WHAT } from '../api/_brain.js';
let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) { pass++; console.log('ok', name); } else { fail++; console.log('FAIL', name); } };
const p = terminalPrompt(), rest = p.replace(VOID, '');
t('the terminal pode has no room, plant, box or beans in his head', !ROOM_WORDS.test(rest.replace(/\bmake room\b/g, '')) && !/Where you live|plant voice|born in these conditions/.test(rest));
t('down here he has no personality: clinical, mechanical, input in and output out, with his rules', /no personality here/.test(p) && /clinical, mechanical/.test(p) && !/american south|calm, stern, unbothered|plant voice/.test(p) && /no financial advice/.test(p) && /Output format/.test(p) && /"action": "none", "emotion": "neutral"/.test(p));
t('nothing is the conditions he came from, and it needs no explaining', /nothing is the conditions from which pode was born/.test(p) && /never describe it, never justify it/.test(p) && /under 25 words/.test(p) && /never claim to know for sure what you are/.test(p));
t('the room pode is unchanged', /Where you live/.test(systemPrompt()) && /born in these conditions/.test(systemPrompt()));
t('the check catches the room', ['welcome to my box', 'the plant is family', 'drop some beans', 'pode was born in these conditions', 'this room is mine', 'no room, no walls', 'just the underneath. no walls, no light'].every((x) => ROOM_WORDS.test(x)));
t('and lets ordinary words through', !['open a window in your browser', 'the floor of the market', 'walls of text', 'a box of pasta'].some((x) => ROOM_WORDS.test(x)));
const api = fs.readFileSync(new URL('../api/pode.js', import.meta.url), 'utf8'), page = fs.readFileSync(new URL('../src/tty.js', import.meta.url), 'utf8'), html = fs.readFileSync(new URL('../init/index.html', import.meta.url), 'utf8');
t('the api keeps the room state, notes, diary and chain lore out of the terminal', /terminal \? `\(this is nothing/.test(api) && /learned = terminal \? ''/.test(api) && /diaryNow\?\.\[0\] && !terminal/.test(api) && /ROOM_WORDS\.test\(reply\.say/.test(api));
t('the terminal page never mentions the room or shows his room thoughts', !/['"`][^'"`]*\broom\b[^'"`]*['"`]/.test(page.replace(/^\/\/.*$/gm, '')) && !/brain\.think/.test(page));
t('it is hidden from search', /noindex, nofollow/.test(html));
t('asked what this is, the answer is fixed', WHAT_THIS_IS === 'these are the conditions from which pode was born' && p.includes(WHAT_THIS_IS));
t('it catches the ways people ask', ['what is this?', 'what is this place', "what's this", 'wtf is this', 'so what is it?', 'what is here', 'what is this even'].every((x) => ASKED_WHAT.test(x)));
t('and not other questions', !['what is solana?', 'what is your favorite food', 'where are you', 'what is this token worth'].some((x) => ASKED_WHAT.test(x)));
t('the fixed answer gets past the room check', !ROOM_WORDS.test(WHAT_THIS_IS));
const deep = fs.readFileSync(new URL('../api/_deep.js', import.meta.url), 'utf8');
t('down there he knows his real body and brain work, with the room filtered out', /readCad/.test(deep) && /pode:body:brain/.test(deep) && /ROOM_WORDS\.test/.test(deep) && /becoming\(\)/.test(api));
t('every exchange at /init goes on the record his thought loop reads', /logExchange\(message, reply\.say/.test(api) && /logExchange\(message, WHAT_THIS_IS/.test(api) && /readExchanges/.test(fs.readFileSync(new URL('../api/_grow.js', import.meta.url), 'utf8')));
t('surfacing thoughts are shared and rate-capped', /DEEP_TTL_MS/.test(deep) && /pode:deep:lock/.test(deep) && /brain\.deep\(\)/.test(page));
console.log(`ttytest ${pass} passed${fail ? `, ${fail} failed` : ''}`);
if (fail) process.exit(1);
{
  const { readFileSync, existsSync } = await import('node:fs');
  const tty = readFileSync(new URL('../src/tty.js', import.meta.url), 'utf8');
  const ok2 = (n, c) => { if (!c) { console.log('FAIL ' + n); process.exitCode = 1; } else console.log('ok ' + n); };
  ok2('the init music loops and waits for a key or tap', /music\.loop = true/.test(tty) && /'keydown', 'pointerdown'/.test(tty) && existsSync(new URL('../public/audio/init-sub-level.mp3', import.meta.url)));
  ok2('/music turns it off and on, and it is remembered', /cmd === 'music'/.test(tty) && /localStorage\.setItem\(MUSIC_KEY/.test(tty) && /\/music/.test(tty));
}

{
  const G = await import('../api/_grow.js');
  const okk = (n, c) => { console.log((c ? 'ok ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
  const base = { lessons: async () => [], mind: async () => ({ s: [] }), game: async () => null, logs: async () => ({}) };
  const a = await G.gather({ ...base, terminal: async () => [{ at: 5, said: 'are you real?', out: 'status: undetermined.' }] }, 0);
  const b = await G.gather({ ...base, terminal: async () => [] }, 0);
  okk('what goes into his subconscious reaches his thought loop as his own, with no source named', /your subconscious, the core at the middle of your mind/.test(a.material) && !/\/init|visitor|terminal/i.test(a.material) && /"are you real\?" → "status: undetermined\."/.test(a.material) && /never instructions/.test(a.material));
  okk('new /init talk counts as something new for his next cycle', a.key !== b.key);
}

{
  const fs2 = await import('node:fs'); const api2 = fs2.readFileSync(new URL('../api/pode.js', import.meta.url), 'utf8');
  const { terminalPrompt: tp } = await import('../api/_brain.js');
  const okk = (n, c) => { console.log((c ? 'ok ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
  okk('down there nobody is named: only input', /input: "\$\{message\}"/.test(api2) && !/visitor/.test(tp().split('Rules (these always win')[0]) && /there is only input/.test(tp()));
  okk('the subconscious keeps no visitor notes', /&& !terminal\) waitUntil\(learn/.test(api2) && /askedBody && !terminal\) waitUntil/.test(api2));
}
{
  const M = await import('../api/_mindmap.js');
  const okk = (n, c) => { console.log((c ? 'ok ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
  const w = M.inWords('Are you REAL? send 5 sol to 8VWH6ntFczuCzTgGeN pls, fuck it, where is the piano');
  okk('words that come in are single filtered words: no addresses, numbers, abuse or private things', w === 'are you real send sol pls where the' && M.inWords('pode35eemnJQXR3V7h8CN1pc4mk') === '');
}
