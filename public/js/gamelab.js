// pode's game lab on the powerbomb page: what he makes of how people play, his tuning proposals and his gameplay ideas.
// everyone can read it; the keeper, signed in, gets buttons to approve or reject a tuning change and star or drop an idea.
(function () {
  var box = document.getElementById('pbLab'); if (!box) return;
  var data = null;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function session() { try { var s = JSON.parse(localStorage.getItem('pode:session') || 'null'); return s && s.token && s.exp > Date.now() ? s : null; } catch (e) { return null; } }
  function day(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  function pct(v) { return v == null ? '–' : Math.round(v * 100) + '%'; }
  var KIND = { mode: 'new mode', mechanic: 'mechanic', level: 'level', boss: 'boss', social: 'play together' };
  var STATUS = { pending: 'waiting for the dev', applied: 'live in the game', rejected: 'turned down', reverted: 'undone', lapsed: 'lapsed' };
  function draw() {
    var d = data, h = '', keeper = !!session();
    if (!d || !d.enabled) { box.innerHTML = '<p class="pl-small">pode\'s game lab isn\'t running here.</p>'; return; }
    var last = (d.log || [])[0], st = d.stats;
    h += '<p class="pl-intro">pode studies how people play his game and makes it better. every few hours, once enough new games have been played, he looks at the numbers (anonymous counts: how long games last, how far people get, what gets them, which moves they use), proposes small tuning changes, and brainstorms new kinds of gameplay. a tuning change only goes live once the dev approves it, and every knob has limits he can\'t go past.</p>';
    if (last) {
      h += '<div class="pl-read"><b>his latest read · ' + day(last.at) + '</b>' + (last.read ? '<p>“' + esc(last.read) + '”</p>' : '') + (last.note ? '<p class="pl-small">' + esc(last.note) + '</p>' : '') + '</div>';
    } else h += '<p class="pl-wait">his first look at the game is coming up, once enough games have been played.</p>';
    if (st) {
      h += '<div class="pl-stats">' + [
        [st.games, 'games looked at'], [(st.minutes && st.minutes.p50 != null ? st.minutes.p50 : '–') + ' min', 'typical game'],
        [pct(st.reached && st.reached.mars), 'make it to Mars'], [pct(st.wormholeHitRate), 'wormhole prompts hit'],
        [pct(st.perfectShare), 'slings that are perfect'], [(st.comboBest && st.comboBest.p90 != null ? st.comboBest.p90 : '–'), 'big combo (top 10%)'],
      ].map(function (x) { return '<div><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div>';
    }
    // tuning
    var K = d.knobs || {}, props = d.props || [];
    h += '<h3 class="pl-h">tuning</h3><table class="pl-knobs"><tr><th>knob</th><th>now</th><th>limits</th></tr>' + Object.keys(K).map(function (k) {
      var x = K[k], v = d.tune[k]; return '<tr><td>' + esc(x.label) + '</td><td><b>' + esc(v) + '</b>' + (v !== x.def ? ' <span class="pl-small">(was ' + esc(x.def) + ')</span>' : '') + '</td><td class="pl-small">' + esc(x.min) + ' to ' + esc(x.max) + '</td></tr>';
    }).join('') + '</table>';
    if (props.length) h += '<ul class="pl-props">' + props.map(function (p) {
      var x = K[p.knob] || { label: p.knob };
      return '<li class="' + esc(p.status) + '"><b>' + esc(x.label) + ': ' + esc(p.from) + ' → ' + esc(p.to) + '</b> <span class="pl-tag">' + esc(STATUS[p.status] || p.status) + '</span><div>' + esc(p.why) + '</div><div class="pl-small">' + day(p.at) + '</div>' +
        (keeper && p.status === 'pending' ? '<div class="pl-btns"><button data-act="approve" data-id="' + esc(p.id) + '">approve</button><button data-act="reject" data-id="' + esc(p.id) + '">reject</button></div>' : '') +
        (keeper && p.status === 'applied' ? '<div class="pl-btns"><button data-act="revert" data-id="' + esc(p.id) + '">undo</button></div>' : '') + '</li>';
    }).join('') + '</ul>';
    else h += '<p class="pl-small">no tuning changes proposed yet.</p>';
    // the levels he built himself
    h += levelsHtml(keeper);
    // ideas
    var ideas = d.ideas || [];
    h += '<h3 class="pl-h">ideas for the game (' + ideas.length + ')</h3>';
    if (ideas.length) h += '<ul class="pl-ideas">' + ideas.map(function (i) {
      return '<li' + (i.star ? ' class="star"' : '') + '><div class="pl-ih"><b>' + esc(i.name) + '</b><span class="pl-tag">' + esc(KIND[i.kind] || i.kind) + '</span>' + (i.star ? '<span class="pl-tag star">dev\'s pick</span>' : '') + '<span class="pl-small">effort ' + esc(i.effort) + '/5' + (i.seen > 1 ? ' · came back to it ' + esc(i.seen) + 'x' : '') + '</span></div><div>' + esc(i.pitch) + '</div>' + (i.how ? '<div class="pl-small">' + esc(i.how) + '</div>' : '') + (i.why ? '<div class="pl-small"><i>' + esc(i.why) + '</i></div>' : '') +
        (keeper ? '<div class="pl-btns"><button data-act="star" data-id="' + esc(i.id) + '">' + (i.star ? 'unstar' : 'star') + '</button><button data-act="drop" data-id="' + esc(i.id) + '">drop</button></div>' : '') + '</li>';
    }).join('') + '</ul>';
    else h += '<p class="pl-small">no ideas yet.</p>';
    if (keeper) h += '<p><button class="pl-run">run a game lab session now</button> <span class="pl-msg pl-small"></span></p>';
    h += '<p class="pl-small">nothing about you is in here: the game sends anonymous counts at game over, and the switch under the game turns that off.</p>';
    box.innerHTML = h;
  }
  var lv = null;
  function levelsHtml(keeper) {
    if (!lv || !lv.enabled) return '';
    var L = lv.levels || [], s = '<h3 class="pl-h">levels he built (' + L.length + ')</h3><p class="pl-small">a few times a day pode designs a level: the layout, the waves, his own kinds of hungry guy, his own tower, the boss table. test bots play each one first. it goes in the game only if a good player can beat it and a careless one can\'t. play them from LEVELS on the title screen, and they turn up in the story too.</p>';
    if (L.length) s += '<ul class="pl-ideas">' + L.map(function (l) { return '<li><div class="pl-ih"><b>' + esc(l.name) + '</b><span class="pl-tag">' + (l.mode === 'arena' ? '3D' : 'tower defense') + '</span><span class="pl-small">' + (l.plays ? l.plays + ' play' + (l.plays === 1 ? '' : 's') + ', ' + pct(l.wins / l.plays) + ' won' : 'new') + '</span></div><p>' + esc(l.blurb) + '</p><p class="pl-small">last table: ' + esc(l.boss && l.boss.name) + (l.kinds && l.kinds.length ? ' · guys he made up: ' + l.kinds.map(function (k) { return esc(k.name); }).join(', ') : '') + (l.special ? ' · his tower: ' + esc(l.special.name) : '') + '</p>' + (keeper ? '<div class="pl-btns"><button data-lvdrop="' + esc(l.id) + '">take it out of the game</button></div>' : '') + '</li>'; }).join('') + '</ul>';
    else s += '<p class="pl-wait">his first one is on the way.</p>';
    var g = (lv.log || [])[0]; if (g && g.note) s += '<p class="pl-small">' + (g.did === 'scrapped' ? 'the last one didn\'t make it past the bots (' + esc(g.why) + '). ' : '') + '“' + esc(g.note) + '”</p>';
    if ((lv.wishes || []).length) s += '<p class="pl-small"><b>features he wants from the dev:</b> ' + lv.wishes.map(function (w) { return esc(w.name) + ': ' + esc(w.what); }).join(' · ') + '</p>';
    return s;
  }
  fetch('/api/levels').then(function (r) { return r.json(); }).then(function (j) { lv = j; if (data) draw(); }).catch(function () {});
  function load() { fetch('/api/gamelab').then(function (r) { return r.json(); }).then(function (j) { data = j; draw(); }).catch(function () { box.innerHTML = '<p class="pl-small">couldn\'t load the game lab.</p>'; }); }
  function post(body, msg) {
    var s = session(); if (!s) return;
    fetch('/api/gamelab', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': s.token }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); }).then(function (j) { var m = box.querySelector('.pl-msg'); if (msg && m) m.textContent = j.ran ? 'done.' : (j.why || j.error || ''); load(); })
      .catch(function () { var m = box.querySelector('.pl-msg'); if (m) m.textContent = 'that didn\'t work'; });
  }
  box.addEventListener('click', function (e) {
    var q = e.target.closest('[data-lvdrop]'), ss = session();
    if (q && ss) { q.disabled = true; fetch('/api/levels', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': ss.token }, body: JSON.stringify({ drop: q.getAttribute('data-lvdrop') }) }).then(function (r) { return r.json(); }).then(function (j) { if (j.ok) { lv.levels = lv.levels.filter(function (l) { return l.id !== q.getAttribute('data-lvdrop'); }); draw(); } else q.disabled = false; }); return; }
    var b = e.target.closest('[data-act]');
    if (b) { b.disabled = true; post({ act: b.getAttribute('data-act'), id: b.getAttribute('data-id') }); return; }
    var r = e.target.closest('.pl-run');
    if (r) { r.disabled = true; var m = box.querySelector('.pl-msg'); if (m) m.textContent = 'pode is looking at the game…'; post({ run: true }, true); }
  });
  load();
})();
