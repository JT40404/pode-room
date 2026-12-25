// what he sees himself becoming: his body design's outline, formed by his own thoughts on /mind
import { formFrom } from '../api/_mindmap.js';
import { becoming, drawMind, BECOMING } from '../src/thoughtcode.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
const g = Array.from({ length: 40 }, (_, y) => Array.from({ length: 30 }, (_, x) => (x - 15) ** 2 / 100 + (y - 22) ** 2 / 225 < 1));
const f = formFrom(g);
t('his outline becomes edge and fill points on a 0..1 square', f.e.length > 10 && f.f.length > 0 && [...f.e, ...f.f].every(([u, v]) => u > 0 && u < 1 && v > 0 && v < 1));
t('no body design, no shape', formFrom([]) === null && formFrom([[false, true]]) === null);
t('it breathes: loose, then gathered, then loose again, about once a minute', becoming(0) === 0 && Math.abs(becoming(28) - 1) < 1e-9 && becoming(56) < 1e-9 && becoming(14) > 0.3 && becoming(14) < 0.7);
// draw into a fake canvas: words move toward the shape only as much as he's gathered, and the outline links only show then
const calls = []; const ctx = new Proxy({ traced: 0 }, { get: (o, k) => (k in o ? o[k] : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : (...a) => { if (k === 'arc') calls.push(a); }), set: (o, k, v) => { o[k] = v; if (k === 'strokeStyle' && v === BECOMING) o.traced = (o.traced || 0) + 1; return true; } });
const st = [{ k: 'grown', label: 'x', t: Array.from({ length: 30 }, (_, i) => `idea${i} thing${i} other${i} part${i}`) }];
drawMind(ctx, st, 0, 0, 0, 1000, 1000, -1, { form: f, become: 0 }); const loose = calls.splice(0).length, tracedLoose = ctx.traced || 0;
drawMind(ctx, st, 0, 0, 0, 1000, 1000, -1, { form: f, become: 1 });
t('fully gathered, his outline is traced; loose, it is not', tracedLoose === 0 && ctx.traced >= 1 && loose > 0);
{ const { tokenForm } = await import('../api/_mindmap.js'); const f = await tokenForm();
  t('the shape is the outline of his token image', f && f.e.length > 100 && f.f.length > 50); }
