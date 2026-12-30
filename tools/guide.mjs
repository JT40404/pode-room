// turns the faq and the podemap into api/_guide.js, so what pode knows about his own site is always what the site says.
// runs before every test (package.json "pretest"), and the build is tested, so it can't go stale.
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url), read = (f) => readFileSync(new URL(f, root), 'utf8');
const plain = (h) => h.replace(/<(li|p|dt|dd|td|tr|br)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&apos;/g, "'").replace(/&middot;/g, '·').replace(/&rarr;/g, '→').replace(/&nbsp;/g, ' ').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// addresses are never written in a reply, so they aren't handed over either
const safe = (t) => t.replace(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g, '(the address is on the faq page)');
const slug = (q) => plain(q).toLowerCase().replace(/\$pode/g, 'the token').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
const out = [];
for (const m of read('faq/index.html').matchAll(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)) out.push({ id: slug(m[1]), q: plain(m[1]), a: safe(plain(m[2])) });
for (const m of read('public/podemap/index.html').matchAll(/<h2>([\s\S]*?)<\/h2>([\s\S]*?)(?=<h2>|<figure|<\/main>)/g)) { const a = safe(plain(m[2])); if (a.length > 40 && !/becoming real|what's next/i.test(m[1])) out.push({ id: `map-${slug(m[1])}`, q: `the podemap: ${plain(m[1])}`, a: a.slice(0, 2600) }); }
writeFileSync(new URL('api/_guide.js', root), `// made by tools/guide.mjs from the faq and the podemap. don't edit it here: change those pages.\nexport const GUIDE = ${JSON.stringify(out, null, 1)};\n`);
const L = [...read('public/js/ticker.js').matchAll(/\{ amount: ([\de.]+), unlock: '([^']+)'/g)].map((m) => ({ amount: Number(m[1]), unlock: m[2] })), supply = Number(read('public/js/ticker.js').match(/supply: ([\de.]+)/)?.[1] || 0);
writeFileSync(new URL('api/_guide.js', root), `${read('api/_guide.js')}export const LOCKS = ${JSON.stringify({ supply, locks: L })};\n`);
console.log(`guide: ${out.length} answers`);
