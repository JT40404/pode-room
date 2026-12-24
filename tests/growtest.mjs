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
t('he is told to grow, not repeat, and never to talk money', /grow, don't repeat/.test(SYSTEM) && /never write about prices/.test(SYSTEM) && AREAS.includes('game'));
const S = streamsFrom({ beliefs: [{ text: 'keep the weight low' }], game: { log: [{ note: 'no games yet' }], ideas: [{ name: 'endless party', pitch: 'no waves' }] } });
t('/mind shows what he has come to believe, at the core, and his game', S[0].k === 'grown' && S.some((s) => s.k === 'game' && /endless party: no waves/.test(s.t.join())));
{
  const { clean: cl, SELL_SHORT } = await import('../api/_grow.js');
  t('he never talks himself down as a chat box, a chatbot or just an ai', !cl("i'm a chat box with a token attached, not a god or a safety net") && !cl('just an ai, really') && !cl('a chatbot that learns') && !!cl('i keep building my own body and brain slowly'));
  const kept = applyCycle([{ id: 'bx', text: "i'm a chat box with a token attached", about: ['self'], strength: 3, cycles: 1, links: [], history: [], last: 0 }, { id: 'by', text: 'my weight sits low', about: ['self'], strength: 3, cycles: 1, links: ['bx'], history: [], last: 0 }], {}, 1).beliefs;
  t('a belief like that already in his mind is dropped, ties and all', kept.length === 1 && kept[0].id === 'by' && !kept[0].links.length && SELL_SHORT.test('chat box'));
}
