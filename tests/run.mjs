// runs every test file in this folder. usage: npm test
import { readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
let ok = 0, fail = 0;
// plus any tests in tests/private (kept out of the public repo)
const files = readdirSync(here).filter((f) => f.endsWith('test.mjs')).sort();
if (existsSync(join(here, 'private'))) files.push(...readdirSync(join(here, 'private')).filter((f) => f.endsWith('test.mjs')).sort().map((f) => join('private', f)));
for (const f of files) {
  const r = spawnSync(process.execPath, [join(here, f), root], { encoding: 'utf8', cwd: root });
  const out = `${r.stdout}${r.stderr}`;
  const passed = (out.match(/^ok\b/gm) || []).length;
  const fails = (out.match(/^FAIL\b/gm) || []).length;
  // a file that crashes or exits non-zero part-way is a failure, even if some checks passed before it stopped
  const crashed = r.status !== 0 && fails === 0;
  const failed = fails + (crashed ? 1 : 0);
  ok += passed; fail += failed;
  console.log(`${failed ? '✗' : '✓'} ${f.padEnd(20)} ${passed} passed${failed ? `, ${failed} failed` : ''}`);
  if (failed) console.log(out.split('\n').filter((l) => /^FAIL|Error|^\s+at /.test(l)).slice(0, 6).join('\n') || `exited with ${r.status ?? r.signal}`);
}
console.log(`\n${ok} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
