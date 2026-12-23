// robopode (/robopode, unlisted): pode's body lab. every day pode studies himself and researches how a real body for him could be built.
// read-only for visitors (from /api/body). the keeper, signed in, gets a button to run a session now.
(function () {
  var box = document.getElementById('bodylab');
  if (!box) return;
  var body = box.querySelector('.sb-body');
  var data = null, loading = false, shown = 0, openTrack = null;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function session() { try { var s = JSON.parse(localStorage.getItem('pode:session') || 'null'); return s && s.token && s.exp > Date.now() ? s : null; } catch (e) { return null; } }
  function day(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  function dots(n, of, cls) { var h = '<span class="bl-dots ' + cls + '" title="' + n + ' of ' + of + '">'; for (var i = 1; i <= of; i++) h += i <= n ? '●' : '○'; return h + '</span>'; }
  function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return 'link'; } }
  // pode's blueprint drawings: shown as images, so nothing in them can run
  function svgSrc(svg) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }

  function draw() {
    var d = data;
    if (!d) { body.innerHTML = '<p class="bl-wait">pode is looking at himself…</p>'; return; }
    if (!d.enabled) { body.innerHTML = '<p>the body lab is closed right now.</p>'; return; }
    var self = d.self || {}, ports = self.portraits || [], opts = d.options || [], log = d.log || [], tr = d.tracks || {};
    var h = '<p class="bl-intro">every day pode looks at pictures of himself, writes down what he sees, draws himself a blueprint, then digs around the internet for a way to get a real body built: a robot, a plush, a squishy, or a 3D body. research only. pode doesn\'t buy, order or sign up for anything.</p>';
    if (d.today) h += '<p class="bl-today">today: studying his <b>' + esc(d.today.focus) + '</b> · researching a <b>' + esc(tr[d.today.track] || d.today.track) + '</b> body</p>';
    if (!ports.length && !opts.length) h += '<p class="bl-wait">he hasn\'t had his first session yet. check back tomorrow.</p>';
    if (ports.length) {
      var p = ports[Math.min(shown, ports.length - 1)];
      h += '<div class="bl-port"><img src="' + svgSrc(p.svg) + '" alt="pode\'s blueprint of himself: ' + esc(p.focus) + '" width="200" height="200">' +
        '<div><div class="bl-cap">blueprint · ' + esc(p.focus) + ' · ' + day(p.at) + '</div><p class="bl-note">' + esc(p.note) + '</p></div></div>';
      if (ports.length > 1) {
        h += '<div class="bl-thumbs">';
        ports.forEach(function (q, i) { h += '<button type="button" data-port="' + i + '" class="' + (i === shown ? 'on' : '') + '" title="' + esc(q.focus + ' · ' + day(q.at)) + '"><img src="' + svgSrc(q.svg) + '" alt="" width="40" height="40"></button>'; });
        h += '</div>';
      }
    }
    var traits = self.traits || {}, tk = Object.keys(traits);
    if (tk.length) {
      h += '<details class="bl-sub"><summary>what pode knows about himself (' + tk.length + ')</summary><ul class="bl-list">';
      tk.forEach(function (k) { h += '<li><b>' + esc(k.replace(/_/g, ' ')) + ':</b> ' + esc(traits[k]) + '</li>'; });
      h += '</ul></details>';
    }
    if ((self.needs || []).length) {
      h += '<details class="bl-sub"><summary>what a body of his has to have</summary><ul class="bl-list">';
      self.needs.forEach(function (n) { h += '<li>' + esc(n) + '</li>'; });
      h += '</ul></details>';
    }
    if (opts.length) {
      h += '<h4 class="bl-h">his options so far</h4><p class="bl-small">sorted by how well each could match him and how doable it is. ★ is his current pick on each route. prices are only what the source said.</p>';
      Object.keys(tr).forEach(function (t) {
        var list = opts.filter(function (o) { return o.track === t; });
        if (!list.length) return;
        var pick = d.picks && d.picks[t];
        h += '<details class="bl-track"' + (openTrack === t || (!openTrack && t === (d.today && d.today.track)) ? ' open' : '') + ' data-track="' + esc(t) + '"><summary>' + esc(tr[t]) + ' <span class="bl-n">' + list.length + '</span></summary>';
        list.slice(0, 8).forEach(function (o) {
          h += '<div class="bl-opt' + (o.id === pick ? ' pick' : '') + '"><div class="bl-name">' + (o.id === pick ? '★ ' : '') + esc(o.name) + '</div>' +
            '<p>' + esc(o.what) + '</p>' +
            '<div class="bl-meta">fit ' + dots(o.fit, 5, 'fit') + ' · doable ' + dots(6 - o.difficulty, 5, 'easy') + ' · cost: ' + esc(o.cost) + '</div>' +
            (o.why ? '<p class="bl-why">“' + esc(o.why) + '”</p>' : '') +
            '<div class="bl-src">' + (o.sources || []).map(function (s) { return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener nofollow ugc" title="' + esc(s.title || s.url) + '">' + esc(host(s.url)) + ' ↗</a>'; }).join(' ') + '</div></div>';
        });
        h += '</details>';
      });
    }
    if (log.length) {
      h += '<details class="bl-sub"><summary>pode\'s lab notebook</summary>';
      log.slice(0, 8).forEach(function (e) {
        h += '<div class="bl-log"><div class="bl-cap">' + day(e.at) + ' · ' + esc(e.focus) + ' · ' + esc(tr[e.track] || e.track) + '</div>' +
          (e.note ? '<p>' + esc(e.note) + '</p>' : '') + (e.thought ? '<p>' + esc(e.thought) + '</p>' : '') +
          (e.heard ? '<p class="bl-heard"><b>what people told him:</b> ' + esc(e.heard) + '</p>' : '') +
          ((e.searches || []).length ? '<p class="bl-small">searched: ' + e.searches.map(esc).join(' · ') + '</p>' : '') + '</div>';
      });
      h += '</details>';
    }
    var s = session();
    if (s) h += '<p><button type="button" class="bl-run">run a session now (keeper)</button> <span class="bl-small bl-msg"></span></p>';
    body.innerHTML = h;
  }
  function load() {
    if (loading) return; loading = true;
    fetch('/api/body').then(function (r) { return r.json(); }).then(function (j) { data = j; draw(); })
      .catch(function () { body.innerHTML = '<p>couldn\'t reach the body lab right now.</p>'; })
      .then(function () { loading = false; });
  }
  body.addEventListener('click', function (e) {
    var b = e.target.closest('[data-port]');
    if (b) { shown = +b.getAttribute('data-port'); draw(); return; }
    var run = e.target.closest('.bl-run');
    if (run) {
      var s = session(); if (!s) return;
      run.disabled = true; var msg = body.querySelector('.bl-msg'); if (msg) msg.textContent = 'pode is studying… (about a minute)';
      fetch('/api/body', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pode-session': s.token }, body: '{"run":true}' })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (msg) msg.textContent = j.ran ? 'done.' + (j.lookError ? ' (look: ' + j.lookError + ')' : '') + (j.scanError ? ' (scan: ' + j.scanError + ')' : '') : (j.why || j.error || 'no run'); data = null; loading = false; load(); })
        .catch(function () { if (msg) msg.textContent = 'that didn\'t work'; run.disabled = false; });
    }
  });
  body.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('bl-track') && e.target.open) openTrack = e.target.getAttribute('data-track'); }, true);
  if (box.tagName !== 'DETAILS') load(); // on its own page: load right away
  else {
    box.addEventListener('toggle', function () { if (box.open && !data) load(); });
    if (location.hash === '#body') { box.open = true; load(); box.scrollIntoView({ block: 'nearest' }); }
  }
})();
