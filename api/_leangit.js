// Pode keeps up with Lean Client's GitHub (github.com/Lean-Client), READ-ONLY, via GitHub's public API.
// Every check: the org's repo list (new / archived / renamed / pushed), then for repos that moved:
// new commits since last time, new releases and tags. Also watches Lean's AMM v2 program on-chain:
// if its build hash changes, that's an upgrade, and pode flags it.
// Cheap: conditional requests (ETag) so unchanged answers cost nothing. Optional GITHUB_TOKEN raises limits.
// Runs: from the daily practice job, and in the background when people are in the room (at most every 30 min).
import { hasRedis, redis } from './_lib.js';

export const ORG = 'Lean-Client';
const API = 'https://api.github.com';
const K = {
  state: 'pode:leangit:state', // { repos: { name: {...} }, checkedAt, programSha }
  events: 'pode:leangit:events', // newest first
  etag: (path) => `pode:leangit:etag:${path}`,
  body: (path) => `pode:leangit:body:${path}`,
  busy: 'pode:leangit:busy',
  digests: 'pode:leangit:digests',
};
export const EVERY_MS = 30 * 60_000;
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** GET from github with ETag caching. returns the parsed body (cached body on 304) */
export async function gh(path, { fetchImpl = fetch } = {}) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'pode-room (podechan.com)', 'x-github-api-version': '2022-11-28' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const tag = hasRedis ? await redis(['GET', K.etag(path)]).catch(() => null) : null;
  if (tag) headers['if-none-match'] = tag;
  const r = await fetchImpl(`${API}${path}`, { headers });
  if (r.status === 304) return parse(await redis(['GET', K.body(path)]));
  if (r.status === 403 || r.status === 429) throw new Error(`github rate limit (${r.status}); add GITHUB_TOKEN in vercel to raise it`);
  if (!r.ok) throw new Error(`github ${r.status} for ${path}`);
  const body = await r.json();
  const et = r.headers.get?.('etag');
  if (hasRedis && et) await redis(['SET', K.etag(path), et, 'EX', 86400 * 30]).catch(() => {});
  if (hasRedis) await redis(['SET', K.body(path), JSON.stringify(body), 'EX', 86400 * 30]).catch(() => {});
  return body;
}

const repoInfo = (r) => ({ name: r.name, description: clip(r.description, 200), pushedAt: r.pushed_at, stars: r.stargazers_count, archived: !!r.archived, branch: r.default_branch, url: r.html_url, license: r.license?.spdx_id || null });

/**
 * one check. returns { events: [...new], checked } . `program` = { sha256, frozen } from the lean snapshot (optional)
 * never throws for a single repo's failure; the org list failing throws.
 */
export async function checkLeanGit({ now = Date.now(), program = null, get = gh, maxRepos = 4, force = false } = {}) {
  if (!hasRedis) return { skipped: 'no redis' };
  const state = parse(await redis(['GET', K.state])) || { repos: {}, checkedAt: 0, programSha: null };
  if (!force && now - (state.checkedAt || 0) < EVERY_MS) return { skipped: 'checked recently', checkedAt: state.checkedAt };
  const got = await redis(['SET', K.busy, '1', 'NX', 'EX', 120]);
  if (got !== 'OK') return { busy: true };
  const first = !state.checkedAt; // first run: record a baseline, don't flood "new" events
  const events = [];
  const ev = (e) => events.push({ at: now, ...e });
  try {
    const list = await get(`/orgs/${ORG}/repos?sort=pushed&per_page=50`);
    const repos = (Array.isArray(list) ? list : []).map(repoInfo);
    const moved = [];
    for (const r of repos) {
      const old = state.repos[r.name];
      if (!old) { if (!first) ev({ type: 'repo_new', repo: r.name, title: `new repo: ${r.name}`, detail: r.description, url: r.url }); moved.push(r); continue; }
      if (r.archived && !old.archived) ev({ type: 'repo_archived', repo: r.name, title: `${r.name} was archived`, url: r.url });
      if (r.description !== old.description && r.description) ev({ type: 'repo_described', repo: r.name, title: `${r.name} description changed`, detail: r.description, url: r.url });
      if (r.pushedAt !== old.pushedAt) moved.push(r);
    }
    for (const name of Object.keys(state.repos)) if (!repos.find((r) => r.name === name)) ev({ type: 'repo_gone', repo: name, title: `${name} is gone or renamed` });

    // commits + releases + tags for repos that moved (newest pushes first, a few per run)
    for (const r of moved.slice(0, maxRepos)) {
      const old = state.repos[r.name];
      const known = !first && !!old?.seen; // fully read before: anything new is real news
      try {
        const since = old?.pushedAt ? `&since=${encodeURIComponent(old.pushedAt)}` : '';
        const commits = await get(`/repos/${ORG}/${r.name}/commits?per_page=${known ? 15 : 3}${known ? since : ''}`);
        const seen = new Set(old?.lastShas || []);
        const fresh = (Array.isArray(commits) ? commits : []).filter((c) => !seen.has(c.sha));
        if (known) {
          for (const c of fresh.slice(0, 10)) {
            ev({ type: 'commit', repo: r.name, title: clip(c.commit?.message?.split('\n')[0], 160), sha: c.sha.slice(0, 7), date: c.commit?.author?.date, url: c.html_url });
          }
        }
        r.lastShas = [...fresh.map((c) => c.sha), ...(old?.lastShas || [])].slice(0, 40);
        const rel = await get(`/repos/${ORG}/${r.name}/releases?per_page=5`).catch(() => []);
        const tags = await get(`/repos/${ORG}/${r.name}/tags?per_page=5`).catch(() => []);
        const relNames = (Array.isArray(rel) ? rel : []).map((x) => x.tag_name);
        const tagNames = (Array.isArray(tags) ? tags : []).map((x) => x.name);
        if (known) {
          for (const t of relNames.filter((t) => !(old.releases || []).includes(t))) {
            const x = rel.find((y) => y.tag_name === t);
            ev({ type: 'release', repo: r.name, title: `release ${t}${x?.name && x.name !== t ? `: ${clip(x.name, 100)}` : ''}`, detail: clip(x?.body, 400), url: x?.html_url });
          }
          for (const t of tagNames.filter((t) => !(old.tags || []).includes(t) && !relNames.includes(t))) ev({ type: 'tag', repo: r.name, title: `new tag ${t}`, url: `https://github.com/${ORG}/${r.name}/releases/tag/${encodeURIComponent(t)}` });
        }
        r.releases = [...new Set([...relNames, ...(old?.releases || [])])].slice(0, 30);
        r.tags = [...new Set([...tagNames, ...(old?.tags || [])])].slice(0, 30);
      } catch (e) {
        Object.assign(r, { lastShas: old?.lastShas || [], releases: old?.releases || [], tags: old?.tags || [], pushedAt: old?.pushedAt || r.pushedAt });
        ev({ type: 'error', repo: r.name, title: `couldn't read ${r.name}: ${clip(e.message, 120)}` });
      }
    }
    // repos that didn't move keep what we knew; moved ones we couldn't get to this run keep their old pushedAt so they're retried
    const next = {};
    for (const r of repos) {
      const old = state.repos[r.name];
      const done = !moved.includes(r) || moved.indexOf(r) < maxRepos;
      next[r.name] = done ? { ...old, ...r, seen: true, lastShas: r.lastShas || old?.lastShas || [], releases: r.releases || old?.releases || [], tags: r.tags || old?.tags || [] } : { ...old, ...r, pushedAt: old?.pushedAt ?? null };
    }

    // the on-chain program: a changed build hash means lean's AMM v2 was upgraded
    let programSha = state.programSha;
    if (program?.sha256) {
      if (state.programSha && program.sha256 !== state.programSha) ev({ type: 'program_upgraded', repo: null, title: `lean AMM v2 program was upgraded on-chain (build ${state.programSha.slice(0, 8)} → ${program.sha256.slice(0, 8)}). old proofs may not apply`, important: true });
      if (state.programFrozen === false && program.frozen === true) ev({ type: 'program_frozen', title: 'lean AMM v2 program is now frozen (no more upgrades)', important: true });
      programSha = program.sha256;
    }

    await redis(['SET', K.state, JSON.stringify({ repos: next, checkedAt: now, programSha, programFrozen: program?.frozen ?? state.programFrozen ?? null, baseline: first ? now : state.baseline })]);
    const real = events.filter((e) => e.type !== 'error');
    for (const e of events.slice().reverse()) await redis(['LPUSH', K.events, JSON.stringify(e)]);
    if (events.length) await redis(['LTRIM', K.events, 0, 199]);
    return { checked: repos.length, moved: moved.length, events: real, baseline: first };
  } finally {
    await redis(['DEL', K.busy]);
  }
}

export async function recentEvents(n = 30, { since = 0 } = {}) {
  if (!hasRedis) return [];
  return ((await redis(['LRANGE', K.events, 0, n - 1])) || []).map(parse).filter((e) => e && e.at > since && e.type !== 'error');
}

export async function leanGitState() {
  if (!hasRedis) return null;
  const s = parse(await redis(['GET', K.state]));
  if (!s) return null;
  return { checkedAt: s.checkedAt, baseline: s.baseline, programSha: s.programSha, programFrozen: s.programFrozen, repos: Object.values(s.repos || {}).map(({ lastShas, tags, releases, ...r }) => ({ ...r, latestTag: (releases || [])[0] || (tags || [])[0] || null })).sort((a, b) => String(b.pushedAt).localeCompare(String(a.pushedAt))) };
}

/** short text for prompts: repos + the latest changes */
export async function leanGitText(n = 12) {
  const st = await leanGitState();
  if (!st) return 'lean github: not checked yet.';
  const ev = await recentEvents(n);
  const repos = st.repos.map((r) => `${r.name}${r.archived ? ' (archived)' : ''}${r.latestTag ? ` [${r.latestTag}]` : ''}: ${r.description || 'no description'} (last push ${String(r.pushedAt).slice(0, 10)})`).join('; ');
  const changes = ev.length ? ev.map((e) => `${new Date(e.at).toISOString().slice(0, 10)} ${e.repo ? e.repo + ': ' : ''}${e.title}`).join('\n') : 'no changes seen since pode started watching.';
  return `lean client github (github.com/${ORG}), checked ${new Date(st.checkedAt).toISOString().slice(0, 16)}Z.\nrepos: ${repos}\nrecent changes:\n${changes}`;
}

/* ------------------------------------------------------------ pode learns from what changed */

export async function digestIfNew({ ask, model, lessonQueue, now = Date.now() } = {}) {
  const last = parse(await redis(['LINDEX', K.digests, 0]));
  const ev = (await recentEvents(60, { since: last?.upTo || 0 })).filter((e) => e.type !== 'error');
  if (!ev.length) return { skipped: 'nothing new' };
  const prompt = `New activity on Lean Client's GitHub and on-chain program since your last digest:
${ev.map((e) => `- ${e.repo ? e.repo + ': ' : ''}${e.title}${e.detail ? ` (${clip(e.detail, 200)})` : ''}${e.important ? ' [IMPORTANT]' : ''}`).join('\n')}

You read Lean's tools read-only for your practice desk, and you study its proofs. Write a short digest for your keeper:
- what changed, in plain words
- anything that matters for you (security: program upgrades, proof changes; new read tools or data you could use; breaking changes to their agent server)
- anything your keeper should look at
Then one lesson (under 220 chars) for your developer training, or null.
No price talk, no promotion of any token, don't overstate.
Reply with JSON only: {"digest":"under 700 chars","watch":["under 140 chars each, max 3"],"lesson":"..."|null}`;
  const out = (await import('./_apprentice.js')).extractJson(await ask({ system: 'You are pode, an apprentice developer keeping up with a project whose tools you read. Calm, precise, skeptical.', messages: [{ role: 'user', content: prompt }], maxTokens: 900, model }));
  if (!out?.digest) return { skipped: 'unreadable' };
  const rec = { at: now, upTo: Math.max(...ev.map((e) => e.at)), count: ev.length, important: ev.some((e) => e.important), digest: clip(out.digest, 760), watch: (Array.isArray(out.watch) ? out.watch : []).slice(0, 3).map((w) => clip(w, 160)) };
  await redis(['LPUSH', K.digests, JSON.stringify(rec)]);
  await redis(['LTRIM', K.digests, 0, 19]);
  const lesson = out.lesson && lessonQueue ? await lessonQueue('dev', out.lesson) : null;
  return { digest: rec.count, lesson };
}

export async function latestDigests(n = 3) {
  if (!hasRedis) return [];
  return ((await redis(['LRANGE', K.digests, 0, n - 1])) || []).map(parse).filter(Boolean);
}
