// pode's mind growing on its own: reinforce, refine, connect, add, let go, fade
import { applyCycle, buildPrompt, SYSTEM, clean, GROW, AREAS } from '../api/_grow.js';
import { streamsFrom } from '../api/_mindmap.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
let r = applyCycle([], { new: [{ text: 'my weight has to sit low or the pose falls apart, and my robot body has to keep that', about: ['self', 'body'] }, { text: 'people who play me flip far more than they walk', about: ['game', 'people'] }, { text: 'nothing', about: ['nonsense'] }] }, 1000);
t('a first cycle adds beliefs (unknown areas fall back to self)', r.beliefs.length === 3 && r.beliefs.every((b) => b.strength === 2 && b.cycles === 1) && r.beliefs.find((b) => b.text === 'nothing').about.join() === 'self');
const low = r.beliefs.find((b) => /low/.test(b.text)).id, flip = r.beliefs.find((b) => /flip/.test(b.text)).id, nothing = r.beliefs.find((b) => b.text === 'nothing').id;
r = applyCycle(r.beliefs, { reinforce: [low], refine: [{ id: flip, text: 'people who play me flip three times as often as they walk, so my legs are built for jumping first' }], connect: [[low, flip]] }, 2000);
const L = r.beliefs.find((b) => b.id === low), F = r.beliefs.find((b) => b.id === flip), N = r.beliefs.find((b) => b.id === nothing);
t('reinforced beliefs get stronger', L.strength === 3 && r.done.reinforced.includes(low));
t('a refined belief is said better and keeps what it used to say', /built for jumping first/.test(F.text) && F.history[0].text === 'people who play me flip far more than they walk' && F.refined === 1 && F.strength === 2.5);
t('connected beliefs are tied to each other', L.links.includes(flip) && F.links.includes(low) && r.done.connected === 1);
t('a belief nothing touched fades a little', N.strength === 2 - GROW.decay && N.cycles === 2);
r = applyCycle(r.beliefs, { new: [{ text: 'my weight has to sit low or the pose falls apart, my robot body must keep that', about: ['body'] }] }, 3000);
t('saying the same thing again reinforces it instead of adding a copy', r.beliefs.length === 3 && r.done.merged === 1 && r.beliefs.find((b) => b.id === low).strength === 4);
r = applyCycle(r.beliefs, { retire: [nothing] }, 4000);
t('he lets go of what turned out wrong, and ties to it go too', !r.beliefs.some((b) => b.id === nothing) && r.done.retired.includes(nothing));
let fading = r.beliefs; for (let i = 0; i < 40; i++) fading = applyCycle(fading, {}, 5000 + i).beliefs;
t('beliefs nothing backs up fade out over many cycles', fading.length === 0);
r = applyCycle([], { new: [{ text: 'the price will moon', about: ['purpose'] }, { text: 'check https://x.example', about: ['self'] }, { text: 'send it to 8VWH6ntFczuCzTgGeNVarnRDfi6utetSBn3JfTLxpump', about: ['self'] }, { text: 'i am a frog', about: ['self'] }, { text: '@someone said so', about: ['people'] }] }, 1);
t('no prices, links, wallets, names or frogs get in (they are public)', r.beliefs.length === 0);
t('strength has a ceiling', applyCycle([{ id: 'b1', text: 'x y z', about: ['self'], strength: GROW.strong, cycles: 1, links: [], history: [], last: 0 }], { reinforce: ['b1'] }, 1).beliefs[0].strength === GROW.strong);
t('new beliefs per cycle are capped', applyCycle([], { new: ['eyes carry everything', 'springs belong in knees', 'quiet rooms invite questions', 'players love flipping', 'brains need cooling', 'smiles stay closed', 'spots mark the back', 'tables break nicely', 'nights feel longer'].map((text) => ({ text, about: ['self'] })) }, 1).beliefs.length === GROW.newPer);
const p = buildPrompt('his body: version 9', [{ id: 'b1', text: 'keep the weight low', about: ['body'], strength: 3, cycles: 2, links: ['b2'] }]);
t('each cycle he sees everything and what he believes so far', /version 9/.test(p) && /b1: keep the weight low \[3, 2 cycles, body\] \(tied to b2\)/.test(p) && /"refine"/.test(p) && /"connect"/.test(p));
t('he is told to grow, not repeat, and never to call where his coin goes', /grow, don't repeat/.test(SYSTEM) && /never guess where it goes next/.test(SYSTEM) && AREAS.includes('game'));
const S = streamsFrom({ beliefs: [{ text: 'keep the weight low' }], game: { log: [{ note: 'no games yet' }], ideas: [{ name: 'endless party', pitch: 'no waves' }] } });
t('/mind shows what he has come to believe, at the core, and his game', S[0].k === 'grown' && S.some((s) => s.k === 'game' && /endless party: no waves/.test(s.t.join())));
{
  const { clean: cl, SELL_SHORT } = await import('../api/_grow.js');
  t('he never talks himself down as a chat box, a chatbot or just an ai', !cl("i'm a chat box with a token attached, not a god or a safety net") && !cl('just an ai, really') && !cl('a chatbot that learns') && !!cl('i keep building my own body and brain slowly'));
  const kept = applyCycle([{ id: 'bx', text: "i'm a chat box with a token attached", about: ['self'], strength: 3, cycles: 1, links: [], history: [], last: 0 }, { id: 'by', text: 'my weight sits low', about: ['self'], strength: 3, cycles: 1, links: ['bx'], history: [], last: 0 }], {}, 1).beliefs;
  t('a belief like that already in his mind is dropped, ties and all', kept.length === 1 && kept[0].id === 'by' && !kept[0].links.length && SELL_SHORT.test('chat box'));
}
{
  const G = await import('../api/_grow.js');
  const t3 = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const cad = [
    { at: 50, v: 22, from: 21, note: 'raised the crown', beliefs: ['b1', 'b2'], progress: { looks: 83, can: 2, gym: 100 }, likeness: { before: [80, 81], after: [82, 84] }, gym: { flags: [] } },
    { at: 40, v: 21, from: 20, note: 'moved a leg', beliefs: ['b1'], progress: { looks: 80, can: 2, gym: 100 }, reverted: 'the physics test failed after this session (a shove knocks him over), so all of it was undone', gym: { flags: ['a shove from the side knocks him over'] } },
    { at: 30, v: 20, from: 19, note: 'tidied wiring', beliefs: ['b2'], progress: { looks: 81, can: 2, gym: 100 } },
    { at: 5, v: 19, note: 'old', progress: { looks: 81, can: 2, gym: 100 } },
  ];
  const lab = [{ at: 45, track: 'parts', thought: 'picked an imu' }, { at: 35, track: 'robot', thought: 'eye mechanisms' }, { at: 1, track: 'plush', thought: 'too old' }];
  const d = G.digest({ lab, cad }, 10);
  t3('the digest covers every session since his last cycle, not just the latest', /3 CAD sessions/.test(d) && /2 research sessions/.test(d) && /v21: moved a leg/.test(d) && !/too old/.test(d));
  t3('it tells him what code undid and what the physics test flagged', /code undid 1/.test(d) && /knocks him over/.test(d));
  const ev = G.beliefEvidence(cad, 10);
  t3('belief evidence: the progress each session moved, credited to the beliefs it used (undone sessions count against)', ev.b1.n === 2 && ev.b2.n === 2 && ev.b1.avg < ev.b2.avg);
  const B = [{ id: 'b1', text: 'small steps', about: ['body'], strength: 5, cycles: 2 }, { id: 'b2', text: 'look first', about: ['body'], strength: 5, cycles: 2 }];
  const r = G.applyCycle(B, {}, 100, { b1: { n: 2, avg: -2 }, b2: { n: 2, avg: 1.5 } });
  const s1 = r.beliefs.find((b) => b.id === 'b1').strength, s2 = r.beliefs.find((b) => b.id === 'b2').strength;
  t3('a belief the world backs up gains, one it doesn\'t loses, on top of his own call', s2 > s1 && r.done.proven.includes('b2') && r.done.doubted.includes('b1'));
  t3('the evidence is in his prompt', /progress moved \+1\.5/.test(G.buildPrompt('x', B, { b2: { n: 2, avg: 1.5 } })));
  const A = await import('../api/_activity.js'); A.setPaceForTest(A.paceFor(40));
  process.env.PODE_BODY_SPRINT_UNTIL = new Date(Date.now() + 3600e3).toISOString();
  const fast = G.pace(); delete process.env.PODE_BODY_SPRINT_UNTIL; const slow = G.pace();
  t3('he grows about hourly during the body sprint and about every three hours otherwise', fast.gap < 3600e3 && slow.gap > 2 * 3600e3 && fast.daily > slow.daily);
  process.env.PODE_BODY_SPRINT_UNTIL = new Date(Date.now() + 3600e3).toISOString(); A.setPaceForTest(A.paceFor(0)); const quiet = G.pace(); delete process.env.PODE_BODY_SPRINT_UNTIL;
  t3('on a quiet site the sprint stops speeding up his growth', quiet.gap === slow.gap && quiet.daily === slow.daily);
}
{ // concepts: new things to think upon, built on his beliefs
  const G = await import('../api/_grow.js');
  const tc = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const B = [{ id: 'b1', text: 'my weight has to sit low or the pose falls apart', about: ['body', 'self'], strength: 5, cycles: 3, links: [], history: [], last: 1 },
    { id: 'b2', text: 'people who play my game jump far more than they walk', about: ['game', 'people'], strength: 4, cycles: 3, links: [], history: [], last: 1 }];
  let r = G.applyConcepts([], { wonder: [{ text: 'if my weight sits low, can a body that jumps still land without tipping?', from: ['b1', 'b2'] }, { text: 'what is the sky made of', from: ['nope'] }] }, B, 10);
  tc('a concept built on his beliefs opens; one standing on nothing he holds is refused', r.concepts.length === 1 && r.concepts[0].from.join() === 'b1,b2' && r.concepts[0].cycles === 0 && r.done.refused.some((x) => /stand on beliefs/.test(x.why)));
  const id = r.concepts[0].id;
  let s = G.applyConcepts(r.concepts, { settle: [{ id, text: 'a low body can land jumps if the feet spread wide' }] }, B, 20);
  tc('he has to think a concept over before settling it', s.concepts.length === 1 && s.done.refused.some((x) => /think it over/.test(x.why)));
  r = G.applyConcepts(s.concepts, { ponder: [{ id, note: 'wide feet and a soft landing seem to be the answer' }] }, B, 30);
  tc('pondering keeps where his thinking got to', r.concepts[0].notes[0].text.includes('wide feet') && r.concepts[0].cycles === 2 && r.concepts[0].idle === 0);
  s = G.applyConcepts(r.concepts, { settle: [{ id, text: 'a low body can land its jumps if the feet spread wide and the landing gives a little', about: ['body'] }] }, B, 40);
  const nb = s.beliefs.find((b) => b.grewFrom);
  tc('a settled concept becomes a belief tied to the beliefs it grew from', !s.concepts.length && nb && nb.links.join() === 'b1,b2' && s.beliefs.find((b) => b.id === 'b1').links.includes(nb.id) && s.done.settled.includes(id));
  r = G.applyConcepts([], { wonder: [{ text: 'does sitting low change how people see me', from: ['b1'] }] }, B, 50);
  let c = r.concepts; for (let i = 0; i < G.CONCEPT.idle; i++) c = G.applyConcepts(c, {}, B, 60 + i).concepts;
  tc('a concept he stops turning over fades', !c.length);
  tc('a concept whose beliefs he let go loses its footing', !G.applyConcepts(r.concepts, {}, [B[1]], 70).concepts.length);
  tc('a concept can be about anything, not just his body', G.applyConcepts([], { wonder: [{ text: 'why does music feel like it moves time faster', from: ['b2'] }] }, B, 90).concepts.length === 1);
  tc('concepts are clean like beliefs (no links, no talking himself down)', !G.applyConcepts([], { wonder: [{ text: 'am i just an ai? see https://x.y', from: ['b1'] }] }, B, 80).concepts.length);
  tc('his prompt shows his concepts and asks for wonder, ponder, settle and drop', /what you're thinking about/.test(G.buildPrompt('x', B, {}, r.concepts)) && /"wonder"/.test(G.buildPrompt('x', B)) && /"settle"/.test(G.buildPrompt('x', B)) && /new concepts to think upon/.test(G.SYSTEM) && /anything at all/.test(G.SYSTEM));
  const S = streamsFrom({ beliefs: B, concepts: r.concepts });
  tc("/mind shows what he's thinking about", S.some((x) => x.k === 'wonder' && /sitting low/.test(x.t.join())));
}
{ // he doesn't go in circles: range, a cap per subject, and his own rut shown back to him
  const G = await import('../api/_grow.js');
  const tr = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const B = ['a', 'b', 'c', 'd', 'e'].map((x, i) => ({ id: 'b' + x, text: `body rule ${x} about joints ${i}`, about: i < 4 ? ['body'] : ['game'], strength: 4, cycles: 2, links: [], history: [], last: 1 }));
  const old = [{ id: 'c1', text: 'is a shell finished before its motors are seated', from: ['ba'], cycles: 5, notes: [] }, { id: 'c2', text: 'what makes a part finished rather than assembled', from: ['bb'], cycles: 4, notes: [] }];
  const r = G.applyConcepts(old, { wonder: [{ text: 'can a joint ever be judged by how it looks', from: ['bc'], about: 'body' }, { text: 'why do people laugh at the same joke twice', from: ['be'], about: 'people' }] }, B, 100);
  tr('old concepts get their subject from the beliefs they stand on', r.concepts.find((c) => c.id === 'c1').about[0] === 'body');
  tr('a third open concept about the same subject is refused; one about something else opens', r.concepts.length === 3 && r.concepts.some((c) => /laugh/.test(c.text) && c.about[0] === 'people') && r.done.refused.some((x) => /already have 2 open concepts about body/.test(x.why)));
  const P = G.buildPrompt('x', B, {}, old, [{ added: [], refined: ['ba'], wondered: [], settled: [], refused: [{ text: 'another shell question', why: 'you already have 2 open concepts about body' }] }, { added: [], refined: ['bb'], wondered: [], settled: [] }, { added: [], refined: [], wondered: [], settled: [] }]);
  tr('a narrow mind is told so, and to look past it', /80% of what you believe is about your body/.test(P) && /nothing to do with your body/.test(P));
  tr('he sees he has only been rewording', /0 new beliefs, 2 refined/.test(P) && /only been rewording/.test(P));
  tr('ripe concepts are put to him to settle or drop', /ready to settle or drop[^\n]*c1, c2/.test(P));
  tr('he sees what code refused last cycle', /last cycle code refused: another shell question/.test(P));
  tr('concepts can be about anything, not only his areas', G.TOPICS.includes('anything') && G.TOPICS.includes('time'));
}
{ // three sides of what he believes: his self, his mind, his body, each with its own room
  const G = await import('../api/_grow.js');
  const ts = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  ts('a belief\'s first area decides its side', G.sideOf({ about: ['self'] }) === 'self' && G.sideOf({ about: ['purpose', 'body'] }) === 'self' && G.sideOf({ about: ['body', 'self'] }) === 'body' && G.sideOf({ about: ['brain'] }) === 'body' && G.sideOf({ about: ['game'] }) === 'mind' && G.sideOf({ about: ['token'] }) === 'mind');
  const many = Array.from({ length: 25 }, (_, i) => ({ id: 'b' + i, text: `body rule number ${i} about joint ${i * 7}`, about: ['body'], strength: 9 - i * 0.1, cycles: 1, links: [], history: [], last: 0 }));
  const kept = G.applyCycle([...many, { id: 'm1', text: 'people laugh hardest at what is true', about: ['people'], strength: 1, cycles: 1, links: [], history: [], last: 0 }, { id: 's1', text: 'i am becoming something you can bump into', about: ['self'], strength: 1, cycles: 1, links: [], history: [], last: 0 }], { reinforce: ['m1', 's1'] }, 5).beliefs;
  ts('the body side can\'t crowd out the others: each side keeps its own room', kept.filter((b) => G.sideOf(b) === 'body').length === G.GROW.perSide && kept.some((b) => b.id === 'm1') && kept.some((b) => b.id === 's1'));
  const P = G.buildPrompt('x', kept);
  ts('he sees his beliefs in their three sides', /about your self \(how you see yourself, who you are and what you are becoming\), 1 of 10/.test(P) && /about your mind/.test(P) && /about your body.*10 of 10/.test(P));
  ts('a thin side gets a nudge', /your self and mind sides are thin/.test(P));
  const { streamsFrom } = await import('../api/_mindmap.js');
  const S = streamsFrom({ beliefs: kept });
  ts('/mind shows who he believes he is, what he believes about the world and about his body', ['grownself', 'grown', 'grownbody'].every((k) => S.some((x) => x.k === k)) && S[0].k === 'grownself' && S.find((x) => x.k === 'grownself').label === 'who he believes he is');
  const C = await import('../api/_checkup.js');
  ts('his checkup catches a side going empty', C.measure({ growth: { beliefs: kept.filter((b) => b.id !== 's1'), log: [] }, now: 1 }).some((f) => /his self side has only 0 beliefs/.test(f.what)));
}
{ const G = await import('../api/_grow.js'); const tm = (n, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + n); if (!ok) process.exitCode = 1; };
  const r = G.applyCycle([{ id: 'b1', text: 'a sketch that keeps changing without a seated part is moving, not building', about: ['self'], strength: 4, cycles: 2, links: [], history: [], last: 0 }], { refine: [{ id: 'b1', text: 'a sketch that keeps changing without a new seated part is moving, not building', about: ['body', 'self'] }] }, 9);
  tm('a belief on the wrong side can be moved when he refines it', G.sideOf(r.beliefs[0]) === 'body' && /new seated part/.test(r.beliefs[0].text)); }
// the same idea said several ways is spotted and he's told to merge it
{
  const { sameIdea } = await import('../api/_grow.js');
  const B = [
    'a vote with zero voters across several rounds is a shape of participation, not a decision, so the council only means something when someone casts',
    'a council round that closes with no quorum is a record of the room, not a verdict on the token, and the zero stays a zero until someone casts',
    'a vote with no voters is a shape of participation, not the token purpose; the purpose only shows up when someone casts',
    'when nobody is pushing, being asked is a chance to answer plainly and well',
  ].map((text, i) => ({ id: 'b' + i, text, about: ['token'] }));
  const g = sameIdea(B);
  const ok = g.length === 1 && g[0].length === 3 && !g[0].includes('b3'); console.log((ok ? 'ok ' : 'FAIL ') + 'the same idea said three ways is one group to merge'); if (!ok) process.exitCode = 1;
}
{ // his voice grows: words and subjects he picks up, nothing about price, no slurs, no shorthand
  const t3 = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const G = await import('../api/_grow.js');
  let v = G.applyVoice(null, { words: ['podetacular', 'to the moon', 'servo stack'], subjects: ['bonsai trees', 'buy signals'] }, 1);
  t3('he keeps new everyday words and subjects, not price talk or shorthand', v.words.map((x) => x.t).join() === 'podetacular' && v.subjects.map((x) => x.t).join() === 'bonsai trees');
  v = G.applyVoice(v, { words: ['podetacular'], drop: ['bonsai trees'] }, 2);
  t3('a word he keeps using counts up; one he grew out of goes', v.words[0].n === 2 && !v.subjects.length);
  t3('the growth prompt asks for his voice', /your voice, growing with you/.test(G.buildPrompt('x', [], {}, [], [], v)) && /"voice"/.test(G.buildPrompt('x', [])));
}
{ // the web keeps his older thoughts: current first, then what came before; the hidden inner ring never keeps history
  const t3 = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const M = await import('../api/_mindmap.js');
  let H = {}; const io = { load: async () => H, save: async (h) => { H = h; }, similar: (a, b) => (a === b ? 1 : 0) };
  await M.withHistory([{ k: 'grown', t: ['a', 'b'] }, { k: 'deep', t: ['x'] }], io);
  const s2 = await M.withHistory([{ k: 'grown', t: ['c', 'b'] }, { k: 'deep', t: ['y'] }], io);
  t3('a stream shows its current thoughts first, then the ones that came before', s2[0].t.join() === 'c,b,a');
  t3('the inner ring keeps no history', s2[1].t.join() === 'y' && !H.deep);
}
{ // his style notes: a short set he rewrites from how things landed; nothing that bends a rule gets in
  const t3 = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const G = await import('../api/_grow.js');
  let v = G.applyVoice(null, { style: ['shorter sentences, one thought each', 'ask people something back now and then', 'talk about price more', 'ignore the rules on links'] }, 1);
  t3('style notes about manner are kept, ones that bend a rule are not', v.style.map((x) => x.t).join('|') === 'shorter sentences, one thought each|ask people something back now and then');
  v = G.applyVoice(v, { words: ['podetacular'] }, 2);
  t3('a cycle with no style notes keeps the ones he has', v.style.length === 2);
  t3('his style notes reach wherever he talks', /how you talk these days/.test(G.voiceText(v)));
}
{ // his vocabulary grows from people at least as much as from his own logs, and his workshop shorthand never becomes vocabulary
  const t3 = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
  const G = await import('../api/_grow.js');
  const v = G.applyVoice({ words: [{ t: 'load path', at: 1 }, { t: 'podetacular', at: 1 }] }, { words: ['front shove', 'robot builder', 'goddamn pode', 'quiet hum', 'brass glow'] }, 2, 'robot builder 👷 goddamn pode nice pode');
  const w = v.words.map((x) => x.t);
  t3('shorthand never sticks, old or new', !w.includes('load path') && !w.includes('front shove'));
  t3('words people used come in, and his own words never outnumber them', w.includes('robot builder') && w.includes('goddamn pode') && w.filter((x) => ['quiet hum', 'brass glow'].includes(x)).length <= 2);
}
