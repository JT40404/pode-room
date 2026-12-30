// his own topics: he starts them, grows them, drops them, and his posts take the next entry
import * as T from '../api/_topics.js'; import * as X from '../api/_xpost.js'; import { PICK_OPEN, PICK_SYSTEM } from '../api/_werner.js';
let f = 0; const t = (n, ok) => { console.log(ok ? 'ok  ' : 'FAIL', n); if (!ok) f++; };
const now = 1e12, start = T.applyTopics({ topics: [], gone: [] }, { new: [
  { name: 'Elevators', pitch: 'small rooms everyone agrees to be quiet in', why: 'i live in one room', next: ['why nobody talks in an elevator until it breaks', 'the close button and whether it does anything'] },
  { name: 'elevator etiquette', pitch: 'more of the same', next: ['standing at the back of an elevator', 'who presses the button first in an elevator'] },
  { name: 'coin prices', pitch: 'where the price goes', next: ['the price is a number people stare at', 'why the price moved again today'] },
  { name: 'spoons', pitch: 'the one tool nobody is scared of', next: ['a spoon is a tiny bowl on a stick', 'who will win the election with a spoon', 'why the big spoon exists'] }] }, { now });
t('new topics go in, lowercase, with their entries', start.did.new === 2 && start.book.topics[0].name === 'elevators' && start.book.topics[0].next.length === 2);
t('a twin, a price topic and a politics entry are refused', start.book.topics.length === 2 && start.did.refused.some((r) => /etiquette/.test(r)) && start.book.topics[1].next.length === 2);
const [a, b] = start.book.topics, post = (id, likes, replies = 0) => ({ topic: id, status: 'posted', text: 'x', landed: { likes, replies } });
t('a topic not told yet goes first', T.pickTopic(start.book, [post(a.id, 9)]).topic.id === b.id);
{ let n = 0; const B = { topics: [a, b, { ...a, id: 'c', name: 'c' }, { ...a, id: 'd', name: 'd' }] }, P = [post(a.id, 20, 5), post(b.id, 0), post('c', 0), post('d', 0)]; const Q = [post('c', 0), post('d', 0), post('d', 0), ...P]; for (let i = 0; i < 400; i++) if (T.pickTopic(B, Q).topic.id === a.id) n++; t(`one people liked comes round more (${n} of 400)`, n > 280); }
const g = T.applyTopics(start.book, { grow: [{ id: a.id, next: ['why nobody talks in an elevator until it breaks', 'elevator music and who chose it'], learned: 'people answer with their own stories' }], drop: [{ id: b.id, why: 'flat' }] }, { now, told: { [b.id]: [{}, {}] } });
t('he grows one (never the same entry twice) and drops one he has told twice', g.did.grown === 1 && g.book.topics[0].next.length === 3 && g.did.dropped === 1 && g.book.gone[0].name === 'spoons');
t('one he has hardly tried is not dropped', T.applyTopics(start.book, { drop: [{ id: b.id }] }, { now, told: {} }).did.dropped === 0);
t('open posts can be about anything, his work posts still can not', /anything, not only your work/.test(X.systemFor('own')) && !/every post is about your work/.test(X.systemFor('own')) && !/only what the material says/.test(X.systemFor('muse')) && X.systemFor('work') === X.SYSTEM);
t('the rules that keep him safe are in both', ['nothing about price', 'never call yourself a toad', 'literal sense to a stranger'].every((w) => X.systemFor('own').includes(w)));
t('the director judges an open post on its subject, not his work', PICK_OPEN !== PICK_SYSTEM && !/what he's working on and what happened/.test(PICK_OPEN));
process.exit(f ? 1 : 0);
