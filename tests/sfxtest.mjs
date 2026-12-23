// every sound the game plays exists in the new sound module
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
const fs = await import('node:fs'), path = await import('node:path');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const { makeSfx } = await import(root + '/src/pb/sfx.js');
const fx = makeSfx(() => null, () => null);
const used = [...new Set([...fs.readFileSync(path.join(root, 'src/pb/game.js'), 'utf8').matchAll(/sfx\.([a-zA-Z]+)\(/g)].map((m) => m[1]))];
const missing = used.filter((n) => typeof fx[n] !== 'function');
assert(used.length >= 10 && missing.length === 0, `every sound the game plays is there (${used.join(', ')})${missing.length ? ' missing: ' + missing : ''}`);
let threw = false; try { for (const n of used) fx[n](1); } catch { threw = true; }
assert(!threw, 'with no sound available (muted browser, no audio) they quietly do nothing');
