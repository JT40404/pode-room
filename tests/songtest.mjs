// every level's own song: the file is there, and the loop is inside it
import { existsSync, statSync, readdirSync, readFileSync } from 'node:fs';
const { SONGS } = await import('../src/pb/songs.js'); let n = 0, bad = 0; const t = (name, ok) => { n++; if (!ok) bad++; console.log((ok ? 'ok ' : 'FAIL ') + name); };
const at = (id) => new URL(`../public/audio/levels/${id}.mp3`, import.meta.url);
t('every level song has its file, and its loop fits in it', Object.entries(SONGS).every(([id, [a, b]]) => existsSync(at(id)) && a >= 0 && b - a > 20 && b < statSync(at(id)).size / 16000));
t('no song file is left without a level', readdirSync(new URL('../public/audio/levels/', import.meta.url)).every((f) => SONGS[f.replace('.mp3', '')]));
const g = readFileSync(new URL('../src/pb/game.js', import.meta.url), 'utf8');
t('a level with no song, or one that fails to load, falls back to the old ones', /music\.level\(modeId\) \|\| \(mode\.kind === 'arena' \? 'mars' : 'jupiter'\)/.test(g) && /lost\.add\(k\)/.test(g));
console.log(`${n - bad} passed, ${bad} failed`); if (bad) process.exitCode = 1;
