// pode's business desk: the course, sourced numbers only, the sums, and what never gets in
const M = await import('../api/_market.js');
let n = 0, bad = 0; const t = (name, ok) => { n++; if (!ok) bad++; console.log((ok ? 'ok ' : 'FAIL ') + name); };
const at = Array.from({ length: 120 }, (_, i) => M.lessonAt(i)), all = M.SUBJECTS.flatMap((s) => M.COURSE[s].lessons);
t('he studies macro, micro, marketing and supply chain in turn', at.slice(0, 5).filter((x) => !x.review).map((x) => x.subject).join() === 'macro,micro,marketing,supply');
t('every lesson comes round, and every fourth session reviews the plan', all.every((l) => at.some((x) => x.lesson === l)) && at.filter((x) => x.review).length === 30);
const u = 'https://example.com/a', seen = new Map([[u, 'a page']]), num = (kind, lo, hi, line = 'plush', source = u) => ({ kind, lo, hi, line, source, what: 'x' });
const o = M.cleanOut({ lesson: 'unit cost falls as the order grows.', facts: [{ fact: 'tariffs are 10%', source: u }, { fact: 'made up', source: 'https://nowhere.com/x' }], numbers: [num('unit', 5, 8), num('unit', 5, 8, 'plush', 'https://nowhere.com'), num('fee', 5, 300), num('bogus', 1, 2), num('unit', 8, 5)], plan: { audience: 'adult collectors first', launch: 'holders get a free airdrop with every plushie', content: 'we post paid reviews', nonsense: 'x' } }, seen);
t('a fact or number with no real page behind it is dropped, and so are impossible ones', o.facts.length === 1 && o.numbers.length === 1);
t('coin rewards and fake reviews never get into the plan', o.plan.audience && !o.plan.launch && !o.plan.content && !o.plan.nonsense);
const f = [num('unit', 6, 8), num('setup', 200, 400), num('moq', 100, 200), num('duty', 10, 20), num('freight', 1, 2), num('pack', 3, 4), num('postage', 5, 6), num('fee', 5, 10), num('retail', 25, 35)], S = M.sums(f).plush;
t('the sums: landed cost, first order, what is left and break-even', S.landed.join() === '7.6,11.6' && S.once.join() === '200,400' && S.firstOrder.join() === '960,2720' && S.keep.join() === '0.9,17.65' && S.breakEven.join() === '12,445');
t('a loss is called a loss', /loses money on each/.test(M.sumsText(M.sums([...f.filter((x) => x.kind !== 'retail'), num('retail', 10, 35)]))));
t('missing numbers are named, never guessed', /not enough numbers yet/.test(M.sumsText(M.sums([])).split('\n')[1]) && /counted as zero because no source yet/.test(M.sumsText(M.sums(f.slice(0, 3)))));
t('one-off handmade prices never count as comparable, and big-run piece prices are flagged', !M.sums([...f.filter((x) => x.kind !== 'retail'), { ...num('retail', 75, 140), what: 'one-off handmade custom plush' }]).plush.keep && /runs of 1000 or more/.test(M.sumsText(M.sums([...f.filter((x) => x.kind !== 'unit'), { ...num('unit', 3, 6), what: 'at 1,000 pcs, FOB' }]))));
t('no profit is shown while a real cost still counts as zero', !M.sums(f.filter((x) => x.kind !== 'postage')).plush.keep && /no profit or break-even yet/.test(M.sumsText(M.sums(f.filter((x) => x.kind !== 'postage')))));
const p = M.prompt({ at: at[0], plan: null, facts: [], log: [], known: '', S: M.sums([]) });
t('the rules are in every lesson: no contact, no spending, coin is not a reason to buy, adults only', /don't contact anyone, spend/.test(p) && /never a reason to buy/.test(p) && /never to\nchildren/.test(p) && !/undefined/.test(p) && !/undefined/.test(M.prompt({ at: at[3], plan: { s: { audience: 'x' } }, facts: o.facts, log: [], known: '', S: M.sums([]) })));
console.log(`${n - bad} passed, ${bad} failed`); if (bad) process.exitCode = 1;
