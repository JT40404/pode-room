// the whole project in real numbers, counted from where each thing is kept (never estimated). one that can't be read is left out, not guessed.
// only totals: nothing about any single person, no money, no price.
import { hasRedis, redis } from './_lib.js';
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
const num = async (cmd) => Number(await redis(cmd).catch(() => 0)) || 0, hash = (h) => { const o = {}; if (Array.isArray(h)) for (let i = 0; i < h.length; i += 2) o[h[i]] = Number(h[i + 1]) || 0; else Object.assign(o, h || {}); return o; };
const tryIt = (p) => Promise.resolve().then(p).catch(() => null);
/** the day his mind and body work first started, dec 23 (the date on his milestones), central time */
export const GREW_FROM = Date.parse('2026-12-23T02:46:20-06:00');
export async function projectStats(now = Date.now()) {
  if (!hasRedis) return null; const s = {};
  const [grow, lab, cad, levels, lessons, scholar, board, visits, pokes, beans, journal, rounds, me, posts, world, scout, scores, asked] = await Promise.all([
    tryIt(() => import('./_grow.js').then((m) => m.readGrowth())), tryIt(async () => hash(await redis(['HGETALL', 'pode:body:stats']))), tryIt(() => import('./_cad.js').then((m) => m.readCad())),
    tryIt(() => import('./_levels.js').then((m) => m.readLevels())), tryIt(() => import('./_loop.js').then((m) => m.readLessons())), tryIt(() => import('./_scholar.js').then((m) => m.readScholar())),
    num(['GET', 'pode:b:no']), num(['GET', 'pode:stat:visit']), num(['GET', 'pode:stat:poke']), num(['GET', 'pode:stat:bean']), num(['LLEN', 'pode:journal']), tryIt(() => votesEver()), tryIt(() => account()),
    tryIt(() => import('./_xpost.js').then((m) => m.drafts())), tryIt(() => import('./_worldlab.js').then((m) => m.readWorld())), num(['LLEN', 'pode:notebook']), num(['ZCARD', 'pode:pb:scores']), num(['GET', 'pode:ideas:count'])]);
  s.days = Math.floor((now - GREW_FROM) / 864e5);
  if (grow?.stats) Object.assign(s, { growthCycles: grow.stats.cycles, beliefsNow: grow.beliefs.length, beliefsEver: grow.stats.added, thoughtsRefined: grow.stats.refined, thoughtsLetGo: grow.stats.retired, thoughtsConnected: grow.stats.connected, questionsAsked: grow.stats.wondered, questionsSettled: grow.stats.settled });
  if (lab) Object.assign(s, { bodySessions: lab.sessions, bodySearches: lab.searches, blueprints: lab.blueprints });
  if (cad?.spec) Object.assign(s, { bodyDesigns: cad.spec.v, bodyParts: cad.summary?.parts || cad.spec.parts?.length, bodyMotors: cad.summary?.motors, testsRunNow: cad.gym?.tests?.length, testsPassNow: cad.gym?.tests?.filter((t) => t.level !== 'fail').length, testNames: cad.gym?.tests?.map((t) => `${t.name}:${t.level}`) });
  if (levels?.levels) Object.assign(s, { gameLevels: levels.levels.length, levelPlays: levels.levels.reduce((a, l) => a + (l.plays || 0), 0) });
  if (lessons) s.lessonsKept = lessons.length; if (scholar) Object.assign(s, { studyLessons: Object.keys(scholar.index || {}).length, subjects: new Set(Object.keys(scholar.index || {}).map((k) => k.split(':')[0])).size });
  Object.assign(s, { boardPosts: board, roomVisits: visits, pokes, beans, diary: journal, notebook: scout, scores, ideas: asked }, rounds || {}, me || {});
  if (posts) { const L = posts.filter((d) => d.landed); s.recent = { posts: posts.filter((d) => d.status === 'posted' && d.kind !== 'reply').length, replies: posts.filter((d) => d.status === 'posted' && d.kind === 'reply').length, views: L.reduce((a, d) => a + (d.landed.views || 0), 0), oldest: Math.min(...posts.map((d) => d.at)) }; }
  if (world?.world) s.places = world.world.places?.length;
  return s;
}
/** every council round so far: how many, and how many votes were cast (a wallet that votes in two rounds counts twice) */
async function votesEver() { const cur = parse(await redis(['GET', 'pode:gov:current'])), h = ((await redis(['LRANGE', 'pode:gov:history', 0, -1])) || []).map(parse).filter(Boolean), ids = [...new Set([cur?.id, ...h.map((r) => r.id)].filter(Boolean))]; let votes = 0; for (const id of ids.slice(0, 200)) votes += await num(['HLEN', `pode:gov:votes:${id}`]); return { rounds: await num(['GET', 'pode:gov:n']), roundsSeen: ids.length, votes }; }
async function account() { const X = await import('./_xpost.js'), r = await X.xFetch('GET', 'https://api.x.com/2/users/me?user.fields=public_metrics,created_at'), j = await r.json(); const m = j?.data?.public_metrics; return m ? { xPosts: m.tweet_count, followers: m.followers_count, xLikes: m.like_count } : null; }
const n = (x) => Number(x).toLocaleString('en-US');
/** his numbers as a post with its video, every figure straight from projectStats. a line whose number is missing is left out */
export function statsPost(s, { level = '', checks = 0, videos = 0, ending = '' } = {}) {
  const L = [{ say: 'listen to me.', move: 'lean_in' }], add = (ok, say, show, move = 'none') => { if (ok) L.push({ say, show, move }); };
  add(s.days > 0, `my mind started growing ${s.days} days ago. here is where i am now, in numbers.`, { kind: 'page', page: 'mind' });
  add(s.beliefsEver && s.thoughtsRefined, `i've had ${n(s.beliefsEver)} new thoughts, reworked them ${n(s.thoughtsRefined)} times, and let go of ${n(s.thoughtsLetGo)}.`, { kind: 'bars', title: 'my thoughts', items: [{ name: 'new', value: s.beliefsEver }, { name: 'reworked', value: s.thoughtsRefined }, { name: 'let go', value: s.thoughtsLetGo }] });
  add(s.questionsAsked, `i asked myself ${n(s.questionsAsked)} big questions, and settled ${n(s.questionsSettled)}.`, { kind: 'bars', title: 'my big questions', items: [{ name: 'asked', value: s.questionsAsked }, { name: 'settled', value: s.questionsSettled }] });
  add(s.bodyDesigns, `my robot body is on design ${n(s.bodyDesigns)}. it has ${s.bodyParts} parts and ${s.bodyMotors} motors.`, { kind: 'part', part: 'motors', text: `${s.bodyMotors} of them` });
  add(s.bodySearches, `getting there took ${n(s.bodySessions)} work sessions and ${n(s.bodySearches)} searches.`, { kind: 'bars', title: 'work on my robot body', items: [{ name: 'work sessions', value: s.bodySessions }, { name: 'searches', value: s.bodySearches }] });
  add(s.testsRunNow && s.testsPassNow === s.testsRunNow, `this design takes ${s.testsRunNow} tests in a physics simulator. it gets shoved, and it stays up.`, { kind: 'test', test: 'push front' });
  add(checks, `the code i live in passes ${n(checks)} checks before every update.`, { kind: 'number', value: n(checks), text: 'checks before every update' });
  add(s.gameLevels && level, `my game, powerbomb, has ${s.gameLevels} levels i designed.`, { kind: 'level', level });
  add(s.xPosts, `on x, that's ${n(s.xPosts)} posts and replies, ${n(videos)} videos, and ${n(s.followers)} followers.`, { kind: 'bars', title: 'me on x', items: [{ name: 'posts and replies', value: s.xPosts }, { name: 'followers', value: s.followers }, { name: 'videos', value: videos }] });
  add(s.roomVisits, `people have visited my room ${n(s.roomVisits)} times.`, { kind: 'page', page: 'abode' });
  add(s.beans && s.pokes, `in there i've eaten ${n(s.beans)} beans, and been poked ${n(s.pokes)} times.`, { kind: 'bars', title: 'in my room', items: [{ name: 'beans eaten', value: s.beans }, { name: 'pokes', value: s.pokes }] });
  add(s.pokes, 'yes. i counted the pokes.', null, 'side_eye');
  if (ending) L.push({ say: ending, show: null, move: 'arms_up' });
  const text = `my mind started growing ${s.days} days ago. where i am now:\n\n${[`${n(s.beliefsEver)} thoughts, ${n(s.thoughtsLetGo)} let go`, `${n(s.bodyDesigns)} robot body designs`, `${n(s.bodySearches)} searches`, `${s.gameLevels} game levels`, `${n(s.xPosts)} posts and replies`, `${n(s.roomVisits)} visits to my room`, `${n(s.beans)} beans`, `${n(s.pokes)} pokes. i counted`].join('\n')}`;
  return { text, lines: L.map((x) => x.say), moves: L.map((x) => x.move || 'none'), raw: L.flatMap((x, line) => (x.show ? [{ ...x.show, line }] : [])) };
}
