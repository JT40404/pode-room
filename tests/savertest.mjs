// saving credits: background work waits its turn, what people see keeps its pace
const S = await import('../api/_saver.js'); let n = 0, bad = 0; const t = (name, ok) => { n++; if (!ok) bad++; console.log((ok ? 'ok ' : 'FAIL ') + name); };
const db = new Map(), redis = async ([c, k, v]) => { if (c === 'DEL') { db.delete(k); return 1; } if (db.has(k)) return null; db.set(k, v); return 'OK'; };
t('a background job runs once, then waits', (await S.turn('body', { redis })) && !(await S.turn('body', { redis })));
await S.giveBack('body', { redis }); t('a run with nothing to do keeps its turn', await S.turn('body', { redis }));
t('posts, replies, chat and the council are never held back', ['x', 'xr', 'gov', 'diary'].every((j) => !S.EVERY[j]) && (await S.turn('x', { redis })) && (await S.turn('x', { redis })));
process.env.PODE_SAVER = 'off'; t('switched off, everything runs as before', !S.saverOn() && (await S.turn('body', { redis })) && (await S.turn('body', { redis }))); delete process.env.PODE_SAVER;
console.log(`${n - bad} passed, ${bad} failed`); if (bad) process.exitCode = 1;
