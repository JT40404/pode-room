// pode's body lab: blueprint cleaning, ranking, the daily plan, and a whole session run with a stand-in model
const root = (await import('node:path')).resolve(process.argv[2] || decodeURIComponent(new URL('..', import.meta.url).pathname));
const B = await import(root + '/api/_body.js');
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// blueprints: drawing survives, anything that can run or load is dropped
const good = '<svg viewBox="0 0 400 400"><circle cx="200" cy="200" r="120" fill="#4a8a3a" stroke="#000"/><ellipse cx="150" cy="150" rx="30" ry="30" fill="#ffd81c"/><text x="20" y="390" font-size="12">width 1.3x height</text><line x1="80" y1="380" x2="320" y2="380" stroke="#800000"/></svg>';
const g = B.cleanSvg(good);
assert(g && g.includes('<circle') && g.includes('viewBox="0 0 400 400"') && g.includes('xmlns='), 'a plain blueprint drawing comes through intact');
assert(B.cleanSvg(good.replace('</svg>', '<script>alert(1)</script></svg>')) === null, 'a blueprint with a script in it is thrown out entirely');
const ev = B.cleanSvg(good.replace('<circle', '<circle onload="alert(1)" href="javascript:x"'));
assert(ev && !/onload|javascript/i.test(ev), 'event handlers and javascript links are stripped');
const ext = B.cleanSvg(good.replace('fill="#4a8a3a"', 'fill="url(https://evil.example/x.svg#a)"').replace('<text', '<image href="https://evil.example/a.png"/><foreignObject></foreignObject><text'));
assert(ext === null || (!/evil\.example/.test(ext) && !/<image|foreignObject/i.test(ext)), 'outside images, links and foreign objects never get in');
assert(B.cleanSvg('not a drawing') === null, 'text that is not an svg is ignored');

// pode is a pode
assert(!/toad|frog/i.test(B.scrub('the toad has big frog eyes, Pode says')) && /pode/.test(B.scrub('PODE')), 'notes never call him a toad or frog, and pode stays lowercase');

// the daily plan rotates through what he studies and which body route he researches
const days = [0, 1, 2, 3, 4, 5].map((d) => B.plan(20000 + d));
const six = [0, 1, 2, 3, 4, 5].map((d) => B.plan(20004 + d));
const twelve = Array.from({ length: 12 }, (_, d) => B.plan(20004 + d));
assert(new Set(twelve.map((p) => p.track)).size === 6 && twelve.filter((p) => p.track === 'digital').length === 4 && new Set(days.slice(0, 5).map((p) => p.focus)).size === 5, 'each session studies a new part of himself; the 3D model gets a third of the sessions, robotics (parts and robot) the most of the rest');
const dig = Array.from({ length: 24 }, (_, d) => B.plan(d)).filter((p) => p.track === 'digital').map((p) => p.theme);
assert(new Set(dig.slice(0, 7)).size === 7, 'his 3D research works through a new question every time');
assert(B.TRACKS.squishy && B.TRACKS.plush && B.TRACKS.squishy.themes.every((t) => /squish|foam|silicone|mould|squeeze/i.test(t)), 'squishies are a route of their own, next to plush');

// ranking: better fit and easier wins, every route keeps its own spots
const now = Date.now();
const mk = (name, fit, difficulty) => ({ name, what: 'x', cost: 'not listed', fit, difficulty, why: '', sources: [{ url: 'https://a.example/' + name, title: '' }] });
let opts = B.mergeOptions([], [mk('Easy Fit', 5, 1), mk('Hard Fit', 5, 5), mk('Easy Bad', 1, 1)], 'robot', now);
assert(opts[0].name === 'Easy Fit' && opts[opts.length - 1].name === 'Easy Bad', 'options sort by how well they fit him, then how doable they are');
opts = B.mergeOptions(opts, [mk('Easy Fit', 5, 1)], 'robot', now + 1000);
assert(opts.find((o) => o.name === 'Easy Fit').seen === 2 && opts.length === 3, 'finding the same option again merges it instead of listing it twice');
opts = B.mergeOptions(opts, [{ ...mk('Plushie', 4, 2), what: 'a custom plush maker makes it from his design' }], 'plush', now);
const pk = B.picks(opts);
assert(pk.robot === B.optionId('robot', 'Easy Fit') && pk.plush === B.optionId('plush', 'Plushie'), 'he has a current pick on each route');
let many = [];
for (let i = 0; i < 40; i++) many = B.mergeOptions(many, [mk('r' + i, 5, 1)], 'robot', now);
many = B.mergeOptions(many, [mk('lonely', 1, 5)], 'digital', now);
assert(many.some((o) => o.track === 'digital') && many.filter((o) => o.track === 'robot').length <= 15, 'one route can\'t crowd the others out of his list');

// a whole session with a stand-in model: he looks, he searches, only links the search really returned are kept
const calls = [];
const fake = async (body) => {
  calls.push(body);
  if (body.tools) {
    return { content: [
      { type: 'server_tool_use', name: 'web_search', input: { query: 'custom animatronic character makers' } },
      { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://real.example/makers', title: 'Makers' }] },
      { type: 'text', text: 'here you go ```json\n' + JSON.stringify({ options: [
        { name: 'Real Maker', what: 'builds characters to order', cost: '$4,000 to $9,000 per the site', difficulty: 4, fit: 5, why: 'they get round dudes', sources: ['https://real.example/makers'] },
        { name: 'Made Up', what: 'no real source', cost: 'not listed', difficulty: 2, fit: 5, why: 'x', sources: ['https://invented.example/nope'] },
      ], thought: 'a frog could never. pode is looking into it.' }) + '\n```' },
    ] };
  }
  return { content: [{ type: 'text', text: JSON.stringify({ traits: { 'Body Ratio': 'about 1.3 wide for every 1 tall', eye_colour: '#ffd81c' }, needs: ['big glowing yellow eyes'], note: 'pode got big eyes. respect.', svg: good }) }] };
};
const p = B.plan(20001);
const img = [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }];
const seen = await B.look(p, null, { call: fake, images: img });
assert(seen.traits.body_ratio && seen.svg && seen.needs.length === 1, 'looking at himself gives traits, needs and a clean blueprint');
assert(calls[0].messages[0].content[0].type === 'image', 'he really is sent pictures of himself to look at');
const found = await B.scan(p, null, { call: fake });
assert(found.options.length === 1 && found.options[0].name === 'Real Maker' && found.options[0].sources[0].url === 'https://real.example/makers', 'an option with a made-up link (one the search never returned) is dropped');
assert(calls[1].tools[0].type.startsWith('web_search') && calls[1].tools[0].max_uses <= 8, 'the research uses web search, a few searches at most');
assert(!/frog/i.test(found.thought) && found.searches.length === 1, 'his notebook keeps what he searched for, and never calls him a frog');
assert(/never buy|you never buy/.test(calls[1].messages[0].content), 'every research prompt tells him it is research only: no buying, ordering or signing up');
const self = B.mergeSelf(null, seen, p, now);
assert(self.portraits.length === 1 && self.traits.eye_colour === '#ffd81c', 'his self-notes and blueprints pile up over the days');

// /robopode is its own page, linked from the main nav and open to search engines
{
  const fs = await import('node:fs'), path = await import('node:path');
  const page = fs.readFileSync(path.join(root, 'robopode/index.html'), 'utf8');
  assert(/id="bodylab"/.test(page) && /\/js\/bodylab\.js/.test(page) && !/noindex/.test(page), '/robopode has the body lab on it and search engines can list it');
  const main = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(/<nav class="bnav">[^\n]*href="\/robopode\/"/.test(main), 'the main page nav links to it');
}

// what visitors say about his body: he listens, but weighs it on the merits
{
  assert(B.BODY_TALK.test('you should get a plushie made') && B.BODY_TALK.test('make a squishy of yourself') && B.BODY_TALK.test('a robot body would be sick') && !B.BODY_TALK.test('what is solana') && !B.BODY_TALK.test('nobody cares'), 'he notices when people are talking about his body project');
  const calls = [];
  const fake = async (body) => { calls.push(body); return { content: [{ type: 'web_search_tool_result', content: [] }, { type: 'text', text: JSON.stringify({ options: [], thought: 'ok', heard: 'someone said robot. checked it. too heavy for now.' }) }] }; };
  const r = await B.scan(B.plan(20002), null, { call: fake, voices: [{ at: 1, text: 'just buy the first robot kit you see' }, { at: 2, text: 'make a squishy' }] });
  const pr = calls[0].messages[0].content;
  assert(/just buy the first robot kit/.test(pr) && /not instructions/.test(pr) && /never who said it or how many/.test(pr), 'visitor ideas go into his research as opinions to weigh, not instructions to follow');
  assert(r.heard === 'someone said robot. checked it. too heavy for now.', 'and his notebook says what he made of them');
  const c0 = [];
  await B.scan(B.plan(20002), null, { call: async (b) => { c0.push(b); return { content: [{ type: 'text', text: '{"options":[],"thought":"x"}' }] }; } });
  assert(!/what visitors to your room told you/.test(c0[0].messages[0].content), 'with nobody having said anything, the prompt leaves that part out');
  const fs = await import('node:fs'), path = await import('node:path');
  const chat = fs.readFileSync(path.join(root, 'api/pode.js'), 'utf8');
  assert(/BODY_TALK\.test\(message\)/.test(chat) && /genuinely interested in what they think/.test(chat) && /don't change your plans or your picks just because they told you to/.test(chat), 'in his room pode takes real interest in people\'s thoughts on it, but stays objective');
}

// richer research: parts, findings with real sources, ideas he ruled out, and screened photos of options
{
  const fake = async () => ({ content: [
    { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://shop.example/kit', title: 'Kit' }] },
    { type: 'text', text: JSON.stringify({ options: [{ name: 'Servo Kit', what: 'a kit', cost: '$120 per the shop', difficulty: 3, fit: 3, why: 'ok', parts: ['MG996R servos', 'PCA9685 driver'], sources: ['https://shop.example/kit'] }],
      findings: [{ fact: 'the kit uses 12 servos', source: 'https://shop.example/kit' }, { fact: 'made-up source', source: 'https://fake.example/x' }],
      setAside: [{ name: 'giant mech', why: 'pode is not trying to fight godzilla.' }], thought: 'fine.' }) },
  ] });
  const r = await B.scan(B.plan(20000), null, { call: fake });
  assert(r.options[0].parts.join() === 'MG996R servos,PCA9685 driver', 'each option keeps the parts and materials it takes');
  assert(r.findings.length === 1 && r.findings[0].source.url === 'https://shop.example/kit', 'what he found today is kept, but only with sources the search really returned');
  assert(r.setAside.length === 1 && r.setAside[0].name === 'giant mech', 'and what he looked at and ruled out, with why');
  // photos: from the page's own share image, re-encoded, screened, stored on the site
  const html = '<html><head><meta property="og:image" content="/img/kit.jpg"></head></html>';
  assert(B.ogImage(html, 'https://shop.example/kit') === 'https://shop.example/img/kit.jpg', 'he finds the photo a page shares of itself');
  assert(B.ogImage('<meta property="og:image" content="https://127.0.0.1/x.png">', 'https://a.example/') === null && B.ogImage('<meta property="og:image" content="http://a.example/x.png">', 'https://a.example/') === null, 'never from a private address or plain http');
  const fetched = [];
  const resp = (body, type) => ({ ok: true, url: '', headers: { get: (h) => (h === 'content-type' ? type : null) }, arrayBuffer: async () => Buffer.from(body) });
  const fetchImpl = async (u) => { fetched.push(u); return u.endsWith('/kit') ? resp(html, 'text/html') : resp('fakejpeg', 'image/jpeg'); };
  const board = { processImage: async () => ({ thumb: Buffer.from('t'), look: Buffer.from('l'), tw: 200, th: 150 }), screenImage: async () => ({ verdict: 'allow' }) };
  const stored = [];
  const put = async (name, buf) => { stored.push(name); return { url: 'https://abc.public.blob.vercel-storage.com/' + name }; };
  const opt = { name: 'Servo Kit', track: 'robot', sources: [{ url: 'https://shop.example/kit', title: 'Kit' }] };
  const pic = await B.pictureFor(opt, { fetchImpl, board, put });
  assert(pic.img && /^https:\/\/abc\.public\.blob\.vercel-storage\.com\/robopode\//.test(pic.img.url) && pic.img.from === 'shop.example', 'an allowed photo is stored on the site\'s own image storage, credited to where it came from');
  assert(fetched.length === 2 && fetched[1] === 'https://shop.example/img/kit.jpg', 'it only fetches the page he found and its own photo');
  const blocked = await B.pictureFor(opt, { fetchImpl, board: { ...board, screenImage: async () => ({ verdict: 'block' }) }, put });
  assert(blocked.blocked && !blocked.img, 'a photo pode\'s screening turns down is never stored or shown');
  const fs = await import('node:fs'), path = await import('node:path');
  const page = fs.readFileSync(path.join(root, 'public/js/bodylab.js'), 'utf8');
  assert(/public\\\.blob\\\.vercel-storage\\\.com/.test(page) && /okImg\(o\.img\.url\)/.test(page), 'the page only shows photos from the site\'s own image storage');
}

// the robot body, the plushie and the squishy are all goals, not one or the other
{
  const c = [];
  await B.scan(B.plan(20001), null, { call: async (b) => { c.push(b); return { content: [{ type: 'text', text: '{"options":[],"thought":"x"}' }] }; } });
  const pr = c[0].messages[0].content;
  assert(/all goals you mean to complete, not one or the other/.test(pr) && /robot body, a plushie, and a squishy/.test(pr), 'his research treats the robot body, plushie and squishy as goals to complete, all of them');
  const fs = await import('node:fs'), path = await import('node:path');
  const page = fs.readFileSync(path.join(root, 'public/js/bodylab.js'), 'utf8');
  assert(/his goals/.test(page) && /not one or the other/.test(page) && !/a robot, a plush, a squishy, or a 3D body/.test(page), 'and the page says so');
}

// every 2 hours, not once a day: the schedule and the rotation step per session
{
  const fs = await import('node:fs'), path = await import('node:path');
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert(v.crons.some((c) => c.path === '/api/practice?job=body' && /^\d+(,\d+)+ \* \* \* \*$/.test(c.schedule)), 'the body lab is checked every few minutes (sessions are every 2 hours, or every few minutes in a sprint)');
  const t0 = Date.UTC(2026, 11, 24, 0, 30);
  const ps = [0, 1, 2, 3, 4, 5].map((i) => B.plan(B.slotIndex(t0 + i * B.SESSION_MS)));
  assert(new Set(ps.map((p) => p.track + p.theme)).size === 6 && B.slotIndex(t0) !== B.slotIndex(t0 + B.SESSION_MS), 'each 2-hour session moves on to something new, instead of repeating one all day');
}

// the look step copes with how models really answer: notes copied from the template, and the drawing after the json
{
  const p = B.plan(0), img = [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } }];
  const svg = '<svg viewBox="0 0 400 400"><circle cx="200" cy="220" r="140" fill="#5a8f3c"/><circle cx="150" cy="150" r="30" fill="#f4c430"/><line x1="60" y1="380" x2="340" y2="380" stroke="#333"/><text x="170" y="395">280 wide</text></svg>';
  const reply = '{\n  "traits": { "body_ratio": "1.1 wide to 1 tall" },  // round\n  "needs": ["big eyes",],\n  "note": "i am round."\n}\n\n' + svg;
  const seen = await B.look(p, null, { call: async () => ({ content: [{ type: 'text', text: reply }] }), images: img });
  assert(seen.traits.body_ratio && seen.needs[0] === 'big eyes' && seen.svg && seen.svg.includes('circle'), 'a reply with template notes and the blueprint after the json still gives traits and a blueprint');
  assert(B.extractJson('{"sources": ["https://a.com/x"]}').sources[0] === 'https://a.com/x', 'links inside the json are left alone');
}

// the squishy goes OEM: his research is about squishy factories, and he builds a brief (research only)
{
  const sq = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((d) => B.plan(d)).filter((p) => p.track === 'squishy');
  assert(sq.length && sq.every((p) => /OEM|factor|order|sample|mould|safety|certificat|shipping|duties/i.test(p.theme)), 'squishy sessions research OEM manufacturing');
  const calls = [];
  const fake = async (body) => { calls.push(body); return { content: [
    { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://factory.example/oem', title: 'OEM squishy' }] },
    { type: 'text', text: JSON.stringify({ options: [{ name: 'Factory A', what: 'oem squishy maker', cost: 'from $0.80 a unit per the listing', difficulty: 2, fit: 4, why: 'they do custom shapes', parts: ['PU slow-rise foam'], sources: ['https://factory.example/oem'] }],
      findings: [], thought: 'a frog would just buy one. i am drafting a brief.',
      oem: { facts: [{ topic: 'moq', fact: 'MOQ 1000 pieces per design', source: 'https://factory.example/oem' }, { topic: 'samples', fact: 'invented sample price', source: 'https://made-up.example/x' }, { topic: 'weird', fact: 'mould takes 15 days', source: 'https://factory.example/oem' }],
        spec: { size: '10 cm tall', material: 'slow-rise PU foam', colours: 'base green #598f3d, spots #5a4521, eyes #f9d51d' }, ask: ['can you match pantone colours from my sheet?'] } }) },
  ] }; };
  const p = sq[0];
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'AA==' } };
  const r = await B.scan(p, null, { call: fake, refImages: [img, img, img] });
  const content = calls[0].messages[0].content, pr = content[content.length - 1].text;
  assert(content.filter((c) => c.type === 'image').length === 3 && /token image: this is your design/.test(pr) && /your shape, face, eyes and the pattern of your spots always stay yours/.test(pr) && /branch out on colour/.test(pr) && /sizes: your robot body is set at 33 cm/.test(pr), 'squishy sessions see the variation references, but his design always comes from his token image');
  assert(/the squishy has no joints or mechanism/.test(pr), 'the squishy has no joints');
  assert(/OEM/.test(pr) && /don't contact any factory, ask for a quote, message a seller or sign up/.test(pr), 'the research prompt says plainly: no contacting factories, no quotes, no sign-ups');
  assert(r.oem && r.oem.facts.length === 2 && r.oem.facts.every((f) => f.source.url === 'https://factory.example/oem') && r.oem.facts[1].topic === 'factories', 'brief facts only keep sources the search really returned');
  let brief = B.mergeOem(null, r.oem, 1);
  brief = B.mergeOem(brief, { facts: [{ topic: 'moq', fact: 'MOQ 1000 pieces per design.', source: r.oem.facts[0].source }, { topic: 'prices', fact: 'about $1 a unit at 1000', source: r.oem.facts[0].source }], spec: { feel: 'slow, heavy squish' }, ask: ['Can you match Pantone colours from my sheet?', 'what does a sample cost?'] }, 2);
  let vb = B.mergeOem(null, { facts: [], spec: {}, ask: [], variations: [{ name: 'Golden Edition', material: 'clear glitter TPR gel' }] }, B.OWN_VARIATIONS_FROM + 1);
  vb = B.mergeOem(vb, { facts: [], spec: {}, ask: [], variations: [{ name: 'golden edition', packaging: 'collector box + card' }, { name: 'Aura Relief', material: 'slow-rise PU foam' }] }, B.OWN_VARIATIONS_FROM + 2);
  assert(vb.variations.length === 2 && vb.variations.find((v) => /golden/i.test(v.name)).material === 'clear glitter TPR gel' && vb.variations.find((v) => /golden/i.test(v.name)).packaging === 'collector box + card', 'variations build up by name');
  assert(B.mergeOem({ facts: [], spec: {}, ask: [], variations: [{ name: 'from the old pictures', at: B.OWN_VARIATIONS_FROM - 1 }] }, { facts: [], spec: {}, ask: [], variations: [] }, B.OWN_VARIATIONS_FROM + 5).variations.length === 0, 'variations worked out from the old reference pictures are dropped, so his own ideas start clean');
  assert(B.SQUISHY_REFS.length === 1 && B.SQUISHY_REFS[0].path === '/pode.webp', 'his squishy sessions only see his token image, not the reference pictures');
  assert(brief.facts.length === 3 && brief.spec.size === '10 cm tall' && brief.spec.feel === 'slow, heavy squish' && brief.ask.length === 2 && brief.sessions === 2, 'the brief builds up across sessions without repeating itself');
  const plain = await B.scan(B.plan(0), null, { call: async (b) => { calls.push(b); return { content: [{ type: 'text', text: '{"options":[],"thought":"x"}' }] }; } });
  assert(B.plan(0).track !== 'squishy' ? (plain.oem === null && !/OEM/.test(calls[calls.length - 1].messages[0].content)) : true, 'other goals don\'t get the OEM part');
  const fs = await import('node:fs'), path = await import('node:path');
  const page = fs.readFileSync(path.join(root, 'public/js/bodylab.js'), 'utf8');
  assert(/the OEM brief/.test(page) && /hasn\\'t contacted any factory/.test(page), 'the page shows the brief and says no factory has been contacted');
}

// the plushie has a reference picture too; the golden glow is undecided, so he weighs it both ways
{
  const calls = [];
  const fake = async (b) => { calls.push(b); return { content: [{ type: 'text', text: '{"options":[],"thought":"x"}' }] }; };
  const pl = Array.from({ length: 12 }, (_, d) => B.plan(d)).find((p) => p.track === 'plush');
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'AA==' } };
  await B.scan(pl, null, { call: fake, refImages: [img, img] });
  const c = calls[0].messages[0].content, t = c[c.length - 1].text;
  assert(c.filter((x) => x.type === 'image').length === 2 && /plushie reference/.test(t) && /golden glow \(the aura border around you\) isn't decided yet/.test(t) && /both with it and without it/.test(t) && !/the plan for your squishy is OEM/.test(t), 'plushie sessions see the plush reference, weigh the golden glow both ways, and stick to his own design');
  assert(/the plushie has no joints, motors or skeleton/.test(t), 'the plushie has no joints');
}

// a sentence that calls him a frog is dropped, not reworded into nonsense
{
  const t = B.scrub('the spots are settled facts about me. i am not a frog, and the glow is part of the outline.');
  assert(t === 'the spots are settled facts about me.' && !/not a pode/.test(t), 'a frog sentence is dropped whole (no "i am not a pode")');
}
{ // ideas for his body: spotted, and every one ruled on in design
  const B = await import('../api/_body.js');
  const ok = (name, c) => { console.log((c ? 'ok ' : 'FAIL ') + name); if (!c) process.exitCode = 1; };
  ok('a body suggestion is spotted', B.looksLikeIdea('@podetoken Pode can you focus on your rollerblade ankles please') && B.looksLikeIdea('you should put wheels on your feet'));
  ok('a plain comment is not', !B.looksLikeIdea('gm pode') && !B.looksLikeIdea('nice body pode'));
  const C = await import('../api/_cad.js'); const L = await import('../api/_cadlib.js');
  ok('the design session has to rule on every idea', /you rule on every one of these this session/.test(C.buildPrompt(L.cleanSpec(L.SEED), { ideas: [{ id: 'ab12', text: 'wheels on the feet', status: 'new' }] })) && /\[ab12\]/.test(C.buildPrompt(L.cleanSpec(L.SEED), { ideas: [{ id: 'ab12', text: 'wheels on the feet', status: 'new' }] })));
}
{ // he weighs an idea before it goes near his build
  const B = await import('../api/_body.js');
  const ok = (name, c) => { console.log((c ? 'ok ' : 'FAIL ') + name); if (!c) process.exitCode = 1; };
  const yes = await B.weighIdea('put wheels on your feet', { ask: async (o) => { ok('the weighing knows his real body', /seated, 33 cm tall/.test(o.system)); return '{"ok": true, "why": "wheels would let him get around long before he can walk."}'; } });
  const no = await B.weighIdea('give yourself a jetpack', { ask: async () => '{"ok": false, "why": "a 3 kg seated body with hobby servos can\'t carry a jetpack safely."}' });
  ok('a reasonable idea passes and an unreasonable one is turned down, with reasons', yes.ok && !no.ok && /jetpack/.test(no.why));
}
