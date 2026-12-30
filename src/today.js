// /today/: the director's digest of pode's day. the director picks and explains; pode's own words are shown as they are.
const el = document.getElementById('today');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const src = (p) => (p.href ? `<a class="td-src" href="${esc(p.href)}"${/^https?:/.test(p.href) ? ' target="_blank" rel="noopener"' : ''}>see it: ${esc(p.label || p.src)} →</a>` : '');

function render(j) {
  const t = j?.today;
  if (!t) { el.innerHTML = '<p class="td-wait">nothing here yet. the first round-up lands soon; it\'s made twice a day.</p>'; return; }
  let h = `<section class="td-head"><h2>${esc(t.headline)}</h2><p>${esc(t.intro)}</p><p class="td-when">${window.podeZh?.on ? `整理于 ${esc(new Date(t.at).toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}，来自 pode 写下的 ${Number(t.read) || 0} 条内容` : `put together ${esc(when(t.at))} from ${Number(t.read) || 0} things pode wrote`}</p></section>`;
  h += (t.picks || []).map((p, i) => `<article class="td-pick"><h3><span class="td-n">${i + 1}.</span>${esc(p.title)}</h3><p class="td-plain">${esc(p.plain)}</p><blockquote>${esc(p.words)}</blockquote>${src(p)}</article>`).join('');
  if (t.aside?.length) h += `<details class="td-aside fq-d"><summary>set aside this time (${t.aside.length})</summary><ul>${t.aside.map((a) => `<li><span class="td-why">${esc(a.why)}</span>${esc(a.words)}</li>`).join('')}</ul></details>`;
  if (j.past?.length) h += `<details class="td-past"><summary>earlier round-ups</summary>${j.past.slice(0, 10).map((d) => `<h4>${esc(when(d.at))} · ${esc(d.headline)}</h4><p>${esc(d.intro)}</p>`).join('')}</details>`;
  h += '<p class="td-about">this page is put together by the director, who reads what pode writes and picks what\'s worth your time. the director doesn\'t think for pode or change his words, and pode never reads this page.</p>';
  el.innerHTML = h;
}
fetch('/api/world?mod=today', { cache: 'no-store' }).then((r) => r.json()).then(render).catch(() => render(null));
