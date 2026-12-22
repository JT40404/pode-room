#!/usr/bin/env node
// leancheck: re-checks pode's council proofs with Lean and fails if anything is off.
// runs on every commit (GitHub Actions, .github/workflows/lean.yml) and before every sync to GitHub.
//
//   node scripts/leancheck.mjs                 check everything
//   node scripts/leancheck.mjs --write-receipt  after changing a proof on purpose: rewrite receipt.json
//
// what it checks
//   1. every .lean file in public/proofs is accepted by the pinned Lean (lean-toolchain), no errors, no warnings
//   2. no sorry / admit / axiom / unsafe / native_decide / extern tricks anywhere in the source
//   3. every theorem rests only on Lean's three standard axioms (propext, Quot.sound, Classical.choice)
//   4. that holds for every theorem in the file, not just the ones the file prints
//   5. public/proofs/receipt.json (what the site shows) matches the file byte for byte (sha256) and axiom for axiom
//   6. the server's JavaScript still matches the Lean model (tests/rulestest.mjs, 50,000 random cases per rule)
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const proofs = join(root, 'public/proofs');
const toolchain = readFileSync(join(root, 'lean-toolchain'), 'utf8').trim();
const ALLOWED = new Set(['propext', 'Quot.sound', 'Classical.choice']);
const BANNED = [
  [/\bsorry\b/, 'sorry'], [/\badmit\b/, 'admit'], [/^\s*axiom\s/m, 'a new axiom'],
  [/\bunsafe\b/, 'unsafe'], [/\bnative_decide\b/, 'native_decide'],
  [/@\[\s*(extern|implemented_by)/, 'extern / implemented_by'], [/\bset_option\s+debug\./, 'debug options'],
];
const write = process.argv.includes('--write-receipt');
let bad = 0;
const ok = (m) => console.log('ok   ' + m);
const fail = (m) => { bad++; console.log('FAIL ' + m); };

// strip comments so a word like "sorry" in an explanation doesn't count
const code = (src) => src.replace(/\/-[\s\S]*?-\//g, '').replace(/--.*$/gm, '');

const files = readdirSync(proofs).filter((f) => f.endsWith('.lean'));
if (!files.length) fail('no .lean files in public/proofs');

for (const f of files) {
  const path = join(proofs, f);
  const src = readFileSync(path, 'utf8');
  const body = code(src);

  for (const [re, name] of BANNED) if (re.test(body)) fail(`${f}: uses ${name}`);

  // check a copy that asks Lean for the axioms of every theorem, printed in the file or not
  const theorems = [...body.matchAll(/^\s*theorem\s+([\w.]+)/gm)].map((m) => m[1]);
  const tmp = mkdtempSync(join(tmpdir(), 'leancheck-'));
  writeFileSync(join(tmp, f), src + '\n' + theorems.map((t) => `#print axioms Pode.${t}`).join('\n') + '\n');
  const r = spawnSync('lean', [`+${toolchain}`, f], { cwd: tmp, encoding: 'utf8' });
  rmSync(tmp, { recursive: true, force: true });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.error) { fail(`${f}: could not run lean (${r.error.message})`); continue; }
  const problems = out.split('\n').filter((l) => /(error|warning):/.test(l));
  if (r.status !== 0 || problems.length) {
    fail(`${f}: lean ${toolchain} rejected it (exit ${r.status})`);
    console.log(out.split('\n').slice(0, 40).join('\n'));
    continue;
  }
  ok(`${f}: accepted by ${toolchain}, no errors, no warnings`);

  const axioms = {};
  for (const m of out.matchAll(/'Pode\.([\w.]+)' depends on axioms: \[([^\]]*)\]/g))
    axioms[m[1]] = m[2].split(',').map((s) => s.trim()).filter(Boolean);
  for (const m of out.matchAll(/'Pode\.([\w.]+)' does not depend on any axioms/g)) axioms[m[1]] = [];
  // what the file itself prints (and the site's receipt lists)
  const printed = Object.fromEntries([...code(src).matchAll(/#print axioms Pode\.([\w.]+)/g)].map((m) => [m[1], axioms[m[1]]]));
  const extra = Object.entries(axioms).flatMap(([t, as]) => as.filter((a) => !ALLOWED.has(a)).map((a) => `${t} → ${a}`));
  if (extra.length) fail(`${f}: non-standard axioms: ${extra.join(', ')}`);
  else ok(`${f}: ${Object.keys(axioms).length} theorems rest only on ${[...ALLOWED].join(', ')}`);

  const unprinted = theorems.filter((t) => !(t in axioms));
  if (unprinted.length) fail(`${f}: lean printed no axioms for: ${unprinted.join(', ')}`);
  else ok(`${f}: all ${theorems.length} theorems checked for axioms`);

  const sha = createHash('sha256').update(src).digest('hex');
  const rpath = join(proofs, 'receipt.json');
  const receipt = JSON.parse(readFileSync(rpath, 'utf8'));
  if (receipt.file !== f) continue;
  if (write) {
    Object.assign(receipt, {
      sha256: sha, lean: `${toolchain} (core only, no extra libraries)`,
      checked: new Date().toISOString().slice(0, 10),
      result: 'all theorems accepted (exit 0, no errors, no warnings, no sorry)', axioms: printed,
    });
    writeFileSync(rpath, JSON.stringify(receipt, null, 2) + '\n');
    ok(`receipt.json rewritten for ${f} (sha256 ${sha.slice(0, 12)}…)`);
    continue;
  }
  if (receipt.sha256 !== sha) fail(`receipt.json sha256 doesn't match ${f}; if the change is on purpose run with --write-receipt`);
  else ok(`receipt.json matches ${f} (sha256 ${sha.slice(0, 12)}…)`);
  if (!String(receipt.lean || '').startsWith(toolchain)) fail(`receipt.json says ${receipt.lean}, lean-toolchain says ${toolchain}`);
  if (JSON.stringify(receipt.axioms) !== JSON.stringify(printed)) fail('receipt.json axioms differ from what lean printed; run with --write-receipt');
  else ok('receipt.json axioms match what lean printed');
}

// the server's JS against the Lean model
const js = spawnSync('node', [join(root, 'tests/rulestest.mjs'), root], { encoding: 'utf8' });
const jsOut = (js.stdout || '') + (js.stderr || '');
const jsOk = jsOut.split('\n').filter((l) => l.startsWith('ok '));
if (js.status !== 0 || /^(FAIL|not ok)/m.test(jsOut)) { fail('server JS no longer matches the Lean model (tests/rulestest.mjs)'); console.log(jsOut); }
else ok(`server JS matches the Lean model (${jsOk.length} checks in tests/rulestest.mjs)`);

console.log(bad ? `\n${bad} problem(s): this commit does NOT verify` : '\nverified: every proof checks and the code matches it');
process.exit(bad ? 1 : 0);
