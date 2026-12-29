// pode's meme study: the course order, what he's allowed to keep, and that the moves reach what he makes
import { COURSE, STUDY, lessonAt, cleanOut, movesFor, okMeme, prompt } from '../api/_memes.js';
import { mastery } from '../api/_skills.js';
import fs from 'node:fs';
let ok = 0, bad = 0; const t = (n, c) => { if (c) { ok++; console.log('ok', n); } else { bad++; console.log('FAIL', n); } };
const all = Array.from({ length: 40 }, (_, i) => lessonAt(i)); t('every fourth session is field work', all.every((l, i) => !!l.field === (i % STUDY.field === 3)));
t('the whole course is covered before it repeats', new Set(all.filter((l) => !l.field).map((l) => l.title)).size === COURSE.length && lessonAt(40).round === 2);
const o = cleanOut({ lesson: 'copies that are easy to change last longer.', move: 'leave one obvious blank for people to fill', for: 'videos', idea: { subject: 'Knees', hook: 'Rate my knees out of ten' }, formats: [{ name: 'x', how: 'y', stage: 'zz' }] }, new Map([['https://a.org', 'a']]));
t('a good lesson is kept, with its source', o.lesson && o.move && o.for === 'videos' && o.idea.subject === 'knees' && o.sources[0].url === 'https://a.org' && o.formats[0].stage === 'peak');
t('nothing hateful, political or about money gets through', !okMeme('a maga joke') && !okMeme('pump it') && !cleanOut({ lesson: 'x', move: 'use a slur' }).move && !cleanOut({ lesson: 'x', idea: { subject: 'i am a frog', hook: 'z' } }).idea);
t('a move is a lesson, never a finished joke of his', !cleanOut({ lesson: 'x', move: 'my knees are a 3 out of 10' }).move);
const notes = movesFor('videos', { moves: [{ move: 'A for posts', for: 'posts' }, { move: 'B for videos', for: 'videos' }], log: [{ area: 'field work', formats: [{ name: 'fmt', stage: 'worn out', how: 'h' }] }] }); t('moves meant for the thing come first', notes.indexOf('B for') < notes.indexOf('A for') && /worn out/.test(notes) && movesFor('posts', {}) === '');
t('the lesson says to learn, never copy', /never copy/.test(prompt({ at: lessonAt(0), log: [], moves: [] })) && /replicators/.test(prompt({ at: lessonAt(0), log: [], moves: [] })));
t('it is part of his master skills', /memes and internet culture/.test(mastery('memetics'))); const src = ['_xpost', '_content', '_levels'].map((f) => fs.readFileSync(new URL(`../api/${f}.js`, import.meta.url), 'utf8')); t('posts, videos, ideas and levels all read it', src.every((s) => /memeNotes\(/.test(s)));
t('it runs by itself', JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url))).crons.some((c) => c.path === '/api/practice?job=memes'));
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
