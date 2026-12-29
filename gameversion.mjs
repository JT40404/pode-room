// powerbomb's version number. it goes up by itself: each build fingerprints the game's own files, and when they differ from the
// last build's the number goes up by one. so two different games never wear the same number, and nobody has to remember to change it.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url)), FILE = join(root, 'powerbomb/version.json');
const files = () => [...readdirSync(join(root, 'src/pb')).filter((f) => f.endsWith('.js')).sort().map((f) => `src/pb/${f}`), 'src/pb.css', 'src/podelook.js', 'powerbomb/index.html', 'api/_arena.js', 'api/_siege.js', 'api/_levelkit.js', 'api/_podeshape.js'];
export const fingerprint = (read = (f) => readFileSync(join(root, f), 'utf8')) => { const h = createHash('sha256'); for (const f of files()) h.update(f).update('\0').update(read(f).replace(/\r/g, '')).update('\0'); return h.digest('hex').slice(0, 16); };
export const next = (cur, hash, day) => (cur.hash === hash ? cur : { major: cur.major || 1, n: (cur.n || 0) + 1, hash, day });
export const label = (v) => `v${v.major}.${v.n}`;
/** the version for this build. only a build here raises it; vercel's own copy of the build uses the number it was sent */
export function gameVersion({ write = !process.env.VERCEL } = {}) {
  let cur = {}; try { cur = JSON.parse(readFileSync(FILE, 'utf8')); } catch { /* the first one */ }
  if (!write && cur.n) return cur;
  const v = next(cur, fingerprint(), new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })); if (write && v !== cur) writeFileSync(FILE, `${JSON.stringify(v)}\n`); return v;
}
/** vite: puts the number on the game's page */
export const versionPlugin = () => { let v = null; return { name: 'game-version', transformIndexHtml(html) { if (!html.includes('%GAME_VERSION%')) return html; v ||= gameVersion(); return html.replaceAll('%GAME_VERSION%', label(v)).replaceAll('%GAME_DAY%', new Date(`${v.day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toLowerCase()); } }; };
