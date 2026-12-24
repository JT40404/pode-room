// what each of his bodies would roughly cost, worked out by code from prices his sources actually list. nothing here is
// guessed: a line with no sourced price says so, and his research sessions go looking for it. rough by design: sources
// list prices in different ways, shipping and tax aren't in it, and pode never buys anything. [pode industries]
import { ROLES } from './_partslab.js';
import { abilities, massOf } from './_cadlib.js';

const N = (s) => Number(String(s).replace(/,/g, ''));
/** a USD price or range from a source's own words ("$14.99", "US$551-572", "USD 3,500–4,000", "$50-100"), or null */
export function usd(text) {
  const t = String(text || '');
  const m = t.match(/(?:US\s?\$|USD\s?\$?|\$)\s?([\d,]*\.?\d+)\s*(?:[-–—]|to)\s*(?:US\s?\$|USD\s?\$?|\$)?\s?([\d,]*\.?\d+)/i) || t.match(/(?:US\s?\$|USD\s?\$?|\$)\s?([\d,]*\.?\d+)/i);
  if (!m) return null;
  const lo = N(m[1]), hi = m[2] ? N(m[2]) : lo;
  return Number.isFinite(lo) && Number.isFinite(hi) && lo > 0 ? [Math.min(lo, hi), Math.max(lo, hi)] : null;
}
const perKg = (t) => /\b(per|\/|a)\s?(1\s?)?kg\b|1\s?kg\b|1000\s?g\b|kg spool/i.test(String(t || ''));
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const r2 = (a) => a && a.map((x) => Math.round(x * 100) / 100);

/** the robot: every part role in his model, how many, and the sourced price of the part he'd use */
export function robotCost(spec, book) {
  const lines = [];
  const ab = abilities(spec), stand = ab.find((a) => a.id === 'stand');
  for (const r of ROLES) {
    if (r.id === 'brain' || r.id === 'frame') continue; // the brain is its own body below; a printed frame is in the filament
    const inModel = spec.parts.filter(r.find);
    let qty = r.id === 'filament' ? 0 : inModel.length, planned = 0;
    if (r.id === 'leg_motor') planned = (stand?.missing || []).filter((m) => /joint with a motor/.test(m)).length;
    if (r.id === 'filament') { const g = inModel.reduce((s, p) => s + massOf(p), 0); qty = Math.round(g) / 1000; }
    if (!qty && !planned) continue;
    const role = book?.roles?.[r.id], cands = role?.candidates || [];
    const pick = cands.find((c) => c.name === role?.pick && usd(c.specs?.price)) || cands.find((c) => c.fits === 'yes' && usd(c.specs?.price)) || cands.find((c) => usd(c.specs?.price));
    const unit = pick ? usd(pick.specs.price) : null;
    const n = r.id === 'leg_motor' ? Math.max(qty, planned) : qty, kg = r.id === 'filament'; // the leg motors standing up needs may already be in his model
    planned = Math.max(0, n - qty);
    const each = unit && (kg ? (perKg(pick.specs.price) ? unit : null) : unit);
    lines.push({ role: r.id, name: r.name, qty: kg ? `${qty} kg` : n, planned, part: pick?.name || null, unit: r2(each), total: each ? r2(mul(each, kg ? qty : n)) : null, source: (pick?.source && (pick.source.url || pick.source)) || null });
  }
  return sum('robot', lines, 'every part in his model, plus the leg motors standing up still needs. 3D printing by weight of shell and frame. no tools, shipping or tax.');
}
/** the plushie and the brain: what makers and parts he found list, the plan first */
export function fromOptions(track, options, label, note) {
  const own = (options || []).filter((o) => o.track === track && !o.devOnly && usd(o.cost));
  const lines = own.slice(0, 4).map((o) => ({ name: o.name, part: o.name, qty: 1, unit: r2(usd(o.cost)), total: r2(usd(o.cost)), source: (o.sources?.[0] && (o.sources[0].url || o.sources[0])) || null, star: o.star }));
  const out = sum(label, lines.slice(0, 1), note);
  out.alternatives = lines.slice(1);
  if (!lines.length) out.missing = [`no ${label} option with a listed price yet`];
  return out;
}
/** the squishy: a first factory run is the mould plus the minimum order, from the OEM facts he gathered */
export function squishyCost(oem) {
  const F = oem?.facts || [];
  const mould = [], unit = [], moq = [];
  for (const f of F) {
    const t = f.fact || '', p = usd(t);
    if (p && /mou?ld|tooling/i.test(t)) mould.push({ p, src: f.source?.url });
    else if (p && /per (piece|pc|unit)|each|\/pc/i.test(t)) unit.push({ p, src: f.source?.url });
    const q = t.match(/(?:moq|minimum|from|order of)[^\d]{0,20}([\d,]{3,})\s?(?:pcs|pieces|units)/i) || t.match(/([\d,]{3,})\s?(?:pcs|pieces)\b/i);
    if (q && /moq|minimum|order|from/i.test(t)) moq.push({ n: N(q[1]), src: f.source?.url });
  }
  const span = (xs) => (xs.length ? [Math.min(...xs.map((x) => x.p[0])), Math.max(...xs.map((x) => x.p[1]))] : null);
  const M = span(mould), U = span(unit), Q = moq.length ? [Math.min(...moq.map((x) => x.n)), Math.max(...moq.map((x) => x.n))] : null;
  const lines = [];
  if (M) lines.push({ name: 'custom mould (one time)', qty: 1, unit: r2(M), total: r2(M), source: mould[0].src });
  if (U && Q) lines.push({ name: `first order (${Q[0].toLocaleString('en-US')}–${Q[1].toLocaleString('en-US')} pcs minimum)`, qty: `${Q[0]}–${Q[1]}`, unit: r2(U), total: r2([U[0] * Q[0], U[1] * Q[1]]), source: unit[0].src });
  const out = sum('squishy', lines, 'a first factory run: the mould plus the minimum order, at the per-piece prices factories list. samples, shipping, duties and safety testing are extra.');
  out.missing = [...(M ? [] : ['a mould or tooling price']), ...(U ? [] : ['a per-piece price for a custom shape']), ...(Q ? [] : ['a minimum order quantity'])];
  return out;
}
function sum(body, lines, note) {
  const priced = lines.filter((l) => l.total), missing = lines.filter((l) => !l.total).map((l) => l.name);
  const total = priced.length ? r2(priced.reduce((a, l) => add(a, l.total), [0, 0])) : null;
  return { body, lines, total, missing, note, complete: !missing.length && !!priced.length };
}
/** all of it, for robopode */
export function costs({ spec, book, options, oem } = {}) {
  return {
    robot: spec ? robotCost(spec, book) : null,
    brain: fromOptions('brain', options, 'brain', 'the computer that runs his mind inside the robot, from the brain options he found.'),
    plush: fromOptions('plush', options, 'plushie', 'a plush maker making one from his design, as the maker lists it.'),
    squishy: squishyCost(oem),
  };
}
/** what a research session should price next: robot roles with no sourced price */
export const unpriced = (c) => (c?.robot?.missing || []).slice(0, 6);
