// runs every test file in this folder. usage: npm test
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
let ok = 0, fail = 0;
for (const f of readdirSync(here).filter((f) => f.endsWith('test.mjs')).sort()) {
  const r = spawnSync(process.execPath, [join(here, f), root], { encoding: 'utf8', cwd: root });
  const out = `${r.stdout}${r.stderr}`;
  const passed = (out.match(/^ok\b/gm) || []).length;
  const failed = (out.match(/^FAIL\b/gm) || []).length + (r.status !== 0 && !/^ok\b/m.test(out) ? 1 : 0);
  ok += passed; fail += failed;
  console.log(`${failed ? '✗' : '✓'} ${f.padEnd(20)} ${passed} passed${failed ? `, ${failed} failed` : ''}`);
  if (failed) console.log(out.split('\n').filter((l) => /^FAIL|Error/.test(l)).slice(0, 5).join('\n'));
}
console.log(`\n${ok} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
