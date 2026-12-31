// robopode (/robopode): pode's body lab. every day pode studies himself and works toward getting
// his bodies made: a robot body, a plushie and a squishy (all of them), plus a 3D body. read-only for visitors (from /api/body). the keeper, signed in, gets a button to run a session now.
(function () {
  var box = document.getElementById('bodylab');
  if (!box) return;
  var body = box.querySelector('.sb-body');
  var data = null, loading = false, shown = 0, openTrack = null, tableView = {};
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function session() { try { var s = JSON.parse(localStorage.getItem('pode:session') || 'null'); return s && s.token && s.exp > Date.now() ? s : null; } catch (e) { return null; } }
  function day(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  function dots(n, of, cls) { var h = '<span class="bl-dots ' + cls + '" title="' + n + ' of ' + of + '">'; for (var i = 1; i <= of; i++) h += i <= n ? '●' : '○'; return h + '</span>'; }
  function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return 'link'; } }
  function link(u, label, title) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener nofollow ugc" title="' + esc(title || u) + '">' + esc(label || host(u)) + ' ↗</a>'; }
  // only pictures on the site's own image storage are ever shown (pode stores and screens them himself)
  function okImg(u) { return /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//i.test(u || ''); }
  // pode's blueprint drawings: shown as images, so nothing in them can run
  function svgSrc(svg) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }

  function optionCard(o, pick) {
    var pic = o.img && okImg(o.img.url);
    var h = '<div class="bl-opt' + (o.id === pick ? ' pick' : '') + (pic ? ' has-img' : '') + '">';
    if (pic) h += '<a class="bl-pic" href="' + esc(o.img.page) + '" target="_blank" rel="noopener nofollow ugc"><img src="' + esc(o.img.url) + '" alt="' + esc(o.name) + '" loading="lazy" width="' + (o.img.w || 160) + '" height="' + (o.img.h || 120) + '"><span>image: ' + esc(o.img.from) + '</span></a>';
    h += '<div class="bl-optbody"><div class="bl-name">' + (o.id === pick ? '★ ' : '') + esc(o.name) + '</div>' +
      '<p>' + esc(o.what) + '</p>' +
      '<div class="bl-meta">fit ' + dots(o.fit, 5, 'fit') + ' · doable ' + dots(6 - o.difficulty, 5, 'easy') + ' · cost: ' + esc(o.cost) + '</div>';
    if ((o.parts || []).length) h += '<div class="bl-parts">' + o.parts.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div>';
    if (o.why) h += '<p class="bl-why">“' + esc(o.why) + '”</p>';
    h += '<div class="bl-src">' + (o.sources || []).map(function (s) { return link(s.url, host(s.url), s.title); }).join(' ') + '</div>' +
      (o.devOnly ? '<div class="bl-small"><b>not his plan:</b> no maker or factory makes this one for him, and the dev can\'t make a plushie or squishy himself. pode designs it, a maker makes it, so this stays only as a reference (a tool or method can still help him hand a maker his design).</div>' : '') + '<div class="bl-small">score ' + esc(o.score) + ' · first found ' + day(o.firstSeen) + (o.seen > 1 ? ' · turned up ' + o.seen + ' times' : '') + '</div></div></div>';
    return h;
  }
  function compareTable(list, pick) {
    var h = '<table class="bl-cmp"><tr><th>option</th><th>fit</th><th>doable</th><th>cost (per source)</th><th>score</th></tr>';
    list.forEach(function (o) { h += '<tr' + (o.id === pick ? ' class="pick"' : '') + '><td>' + (o.id === pick ? '★ ' : '') + esc(o.name) + '</td><td>' + o.fit + '/5</td><td>' + (6 - o.difficulty) + '/5</td><td>' + esc(o.cost) + '</td><td>' + esc(o.score) + '</td></tr>'; });
    return h + '</table>';
  }
  function findList(fs) {
    return '<ul class="bl-list bl-finds">' + fs.map(function (f) { return '<li>' + esc(f.fact) + ' <span class="bl-src">' + link(f.source.url, host(f.source.url), f.source.title) + '</span></li>'; }).join('') + '</ul>';
  }

  function draw() {
    var d = data;
    if (!d) { body.innerHTML = '<p class="bl-wait">pode is looking at himself…</p>'; return; }
    if (!d.enabled) { body.innerHTML = '<p>the body lab is closed right now.</p>'; return; }
    var self = d.self || {}, ports = self.portraits || [], opts = d.options || [], log = d.log || [], tr = d.tracks || {}, st = d.stats || {}, aside = d.aside || [];
    var h = '<p class="bl-intro">every couple of hours pode looks at pictures of himself, writes down what he sees, draws himself a blueprint, then digs around the internet for how to get his bodies made. he means to get all of them: a robot body, a plushie and a squishy, and he\'s designing the brain his robot body will carry. his main focus right now is the 3D model of himself (below), the master shape all three come from. research only for now. pode doesn\'t buy, order or sign up for anything. <b>yet.</b></p><p class="bl-small"><b>who makes what:</b> the plushie and the squishy are pode\'s designs, made by a plush maker and a squishy factory (the dev can\'t make those). the robot the dev will assemble himself once its design is complete.</p>';
    if (d.sprint) h += '<p class="bl-today"><b>sprint:</b> he\'s working on his body nearly nonstop right now, a session every few minutes' + (d.sprint - Date.now() > 180 * 86400e3 ? ', for now with no end date' : ', until ' + new Date(d.sprint).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })) + '.</p>';
    if (d.today) h += '<p class="bl-today">' + (d.nextAt ? 'next session ' + new Date(d.nextAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + ': ' : 'next: ') + 'studying his <b>' + esc(d.today.focus) + '</b> · working on his <b>' + esc(tr[d.today.track] || d.today.track) + '</b>' + (d.today.track === 'plush' || d.today.track === 'brain' ? '' : ' body') + '</p>';
    h += '<div class="bl-stats">' + [['sessions', st.sessions || 0], ['searches', st.searches || 0], ['options found', opts.length], ['ruled out', aside.length], ['blueprints', ports.length], ['photos', opts.filter(function (o) { return o.img; }).length]]
      .map(function (x) { return '<div><b>' + esc(x[1]) + '</b><span>' + esc(x[0]) + '</span></div>'; }).join('') + '</div>';
    if (!ports.length && !opts.length) h += '<p class="bl-wait">he hasn\'t had his first session yet. check back in a couple of hours.</p>';

    // where his head is at right now
    var last = log[0];
    if (last && (last.thought || (last.findings || []).length)) {
      h += '<div class="bl-latest"><h4 class="bl-h">latest session · ' + day(last.at) + ' · ' + esc(tr[last.track] || last.track) + '</h4>';
      if (last.thought) h += '<p class="bl-thought">“' + esc(last.thought) + '”</p>';
      if ((last.findings || []).length) h += '<div class="bl-cap">what he found</div>' + findList(last.findings);
      if ((last.setAside || []).length) {
        h += '<div class="bl-cap">looked at and ruled out</div><ul class="bl-list">';
        last.setAside.forEach(function (a) { h += '<li><b>' + esc(a.name) + ':</b> ' + esc(a.why) + '</li>'; });
        h += '</ul>';
      }
      if (last.heard) h += '<p class="bl-heard"><b>what people told him:</b> ' + esc(last.heard) + '</p>';
      if ((last.searches || []).length) h += '<p class="bl-small">searched: ' + last.searches.map(esc).join(' · ') + '</p>';
      h += '</div>';
    }

    if (ports.length) {
      var p = ports[Math.min(shown, ports.length - 1)];
      h += '<h4 class="bl-h">how pode sees himself</h4><div class="bl-port"><img src="' + svgSrc(p.svg) + '" alt="pode\'s blueprint of himself: ' + esc(p.focus) + '" width="200" height="200">' +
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
      h += '<details class="bl-sub"><summary>what a body of his has to have (' + self.needs.length + ')</summary><ul class="bl-list">';
      self.needs.forEach(function (n) { h += '<li>' + esc(n) + '</li>'; });
      h += '</ul></details>';
    }

    if (opts.length) {
      h += '<h4 class="bl-h">his goals</h4><p class="bl-small">he\'s going for all of them, not one or the other. ★ is his best plan so far for each goal. under each goal, everything he\'s found, sorted by how well it could match him and how doable it is. prices are only what the source said. photos come from the page he found each option on.</p>';
      h += '<div class="bl-picks">';
      Object.keys(tr).forEach(function (t) {
        var o = opts.find(function (x) { return d.picks && x.id === d.picks[t]; });
        var n = opts.filter(function (x) { return x.track === t; }).length, days = log.filter(function (e) { return e.track === t; }).length;
        h += '<div class="bl-pickcard' + (o ? '' : ' empty') + '">' + (o && o.img && okImg(o.img.url) ? '<img src="' + esc(o.img.url) + '" alt="" loading="lazy">' : '<div class="bl-noimg">' + esc(tr[t].split(' ')[0]) + '</div>') +
          '<div><div class="bl-cap">goal: ' + esc(tr[t]) + (t === 'plush' || t === 'brain' ? '' : ' body') + '</div>' + (o ? '<b>★ ' + esc(o.name) + '</b><div class="bl-small">fit ' + o.fit + '/5 · doable ' + (6 - o.difficulty) + '/5</div>' : '<b class="bl-none">no plan yet</b>') +
          '<div class="bl-small">' + n + ' option' + (n === 1 ? '' : 's') + ' found · ' + days + ' session' + (days === 1 ? '' : 's') + '</div></div></div>';
      });
      h += '</div>';
      Object.keys(tr).forEach(function (t) {
        var list = opts.filter(function (o) { return o.track === t; });
        if (!list.length) return;
        var pick = d.picks && d.picks[t];
        h += '<details class="bl-track"' + (openTrack === t || (!openTrack && t === (d.today && d.today.track)) ? ' open' : '') + ' data-track="' + esc(t) + '"><summary>' + esc(tr[t]) + ' <span class="bl-n">' + list.length + '</span></summary>' +
          '<p class="bl-small"><button type="button" class="bl-view" data-view="' + esc(t) + '">' + (tableView[t] ? 'show as cards' : 'compare side by side') + '</button></p>';
        if (tableView[t]) h += compareTable(list, pick);
        else list.slice(0, 10).forEach(function (o) { h += optionCard(o, pick); });
        h += '</details>';
      });
    }
    // the plushie's reference picture (whether the golden glow goes on it is still undecided)
    h += '<h4 class="bl-h" id="plushie">plushie: the reference</h4><div class="bl-oem-refs"><a href="/plush-ref.webp" target="_blank" rel="noopener"><img src="/plush-ref.webp" alt="plushie reference" width="96" height="96" loading="lazy"><span>plushie reference</span></a><span class="bl-small">what a plushie of him could look like: soft minky fabric, embroidered eyes, mouth and spots. whether the golden glow (the fluffy aura border) goes on it is still to be decided, so he looks at it both ways. his look always comes from his token image.</span></div>';
    // sizes he's picked for the plushie and the squishy (his robot body is set at 33 cm)
    function sizesLine(t, what) {
      var z = (d.sizes || {})[t] || [];
      return '<div class="bl-small"><b>' + what + ' sizes he wants</b> (his robot body is 33 cm): ' + (z.length ? z.map(function (x) { return esc(x.name) + ' ' + esc(String(x.cm)) + ' cm' + (x.why ? ' <span class="bl-dim">(' + esc(x.why) + ')</span>' : ''); }).join(' · ') : 'not picked yet: he works them out in his next ' + what + ' session') + '</div>';
    }
    // ideas people sent for his body, and what he made of them
    if ((d.ideas || []).length) {
      var VW = { weigh: 'being weighed', new: 'passed his first look, going to his design session', take: 'taken into the build', later: 'later', no: 'turned down' };
      h += '<div class="bl-small"><b>ideas people sent for his body</b></div><ul class="bl-small">' + d.ideas.map(function (i) {
        return '<li>"' + esc(i.text) + '"' + (i.from ? ' <span class="bl-dim">' + esc(i.from) + '</span>' : '') + ' → <b>' + esc(VW[i.status] || i.status) + '</b>' + (i.why ? ': ' + esc(i.why) : '') + '</li>';
      }).join('') + '</ul>';
    }
    h += sizesLine('plush', 'plushie');
    // the squishy is going OEM: his brief for a squishy factory, built up from his research (research only)
    var oem = d.oem;
    h += '<h4 class="bl-h" id="squishy">squishy: the OEM brief</h4><p class="bl-small">the plan for his squishy is OEM: a squishy factory makes it from his design. this is what he\'d hand a factory, and what he\'s learned about how it works. research only: pode hasn\'t contacted any factory or asked anyone for a quote.</p>';
    h += sizesLine('squishy', 'squishy');
    h += '<div class="bl-oem-refs"><span class="bl-cap">reference pictures</span>' + [['/squishy-ref-golden.webp', 'glitter gel, collector box'], ['/squishy-ref-aura.webp', 'foam relief, aura border']].map(function (r) { return '<a href="' + r[0] + '" target="_blank" rel="noopener"><img src="' + r[0] + '" alt="' + r[1] + '" width="96" height="96" loading="lazy"><span>' + r[1] + '</span></a>'; }).join('') + '<span class="bl-small">reference pictures from the dev, shown here for you. pode doesn\'t design from them: his squishy and its variations are his own, from his token image.</span></div>';
    if (!oem || !(oem.facts || []).length) h += '<p class="bl-wait">his first OEM research session is coming up.</p>';
    else {
      var spec = oem.spec || {}, keys = ['size', 'material', 'feel', 'colours', 'details', 'packaging'];
      h += '<div class="bl-oem"><div class="bl-oem-spec"><div class="bl-cap">what to make</div><table class="bl-cmp">' + keys.filter(function (k) { return spec[k]; }).map(function (k) { return '<tr><th>' + k + '</th><td>' + esc(spec[k]) + '</td></tr>'; }).join('') + '</table>' +
        '<div class="bl-cap">what he\'d send</div><div class="bl-oem-send"><a href="/pode.webp" target="_blank" rel="noopener"><img src="/pode.webp" alt="token image" width="72" height="72"><span>token image</span></a><a href="/pode-sheet.webp" target="_blank" rel="noopener"><img src="/pode-sheet.webp" alt="model sheet" width="128" height="72"><span>model sheet</span></a><a href="#podecad"><span class="bl-oem-3d">3D</span><span>his 3D model (outer shape)</span></a>' +
        '<span class="bl-oem-pal">' + [['#598f3d', 'base green'], ['#5a4521', 'spots'], ['#f9d51d', 'eyes'], ['#e9b21c', 'aura'], ['#000000', 'outline']].map(function (c) { return '<i style="background:' + c[0] + '" title="' + c[1] + ' ' + c[0] + '"></i>'; }).join('') + '</span></div></div>';
      var topics = {};
      oem.facts.forEach(function (f) { (topics[f.topic] = topics[f.topic] || []).push(f); });
      h += '<div class="bl-oem-facts"><div class="bl-cap">what he\'s found (' + oem.facts.length + ' facts, ' + (oem.sessions || 1) + ' session' + ((oem.sessions || 1) > 1 ? 's' : '') + ')</div>';
      Object.keys(topics).forEach(function (t) { h += '<div class="bl-oem-t"><b>' + esc(t) + '</b>' + findList(topics[t]) + '</div>'; });
      h += '</div>';
      if ((oem.variations || []).length) {
        h += '<div class="bl-oem-var"><div class="bl-cap">variations he\'s come up with (always his own design)</div><div class="cad-scroll"><table class="bl-cmp"><tr><th>variation</th><th>material / finish</th><th>colours</th><th>format</th><th>packaging</th></tr>' +
          oem.variations.map(function (v) { return '<tr><td><b>' + esc(v.name) + '</b>' + (v.from ? '<div class="bl-small">' + esc(v.from) + '</div>' : '') + '</td><td>' + esc([v.material, v.finish].filter(Boolean).join(' · ')) + '</td><td>' + esc(v.colours || '') + '</td><td>' + esc(v.format || '') + '</td><td>' + esc(v.packaging || '') + '</td></tr>' + (v.notes ? '<tr><td></td><td colspan="4" class="bl-small">' + esc(v.notes) + '</td></tr>' : ''); }).join('') + '</table></div></div>';
      }
      if ((oem.ask || []).length) h += '<div class="bl-oem-ask"><div class="bl-cap">questions for a factory, when it\'s time</div><ul class="bl-list">' + oem.ask.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ul></div>';
      h += '</div>';
    }
    // his brain: how the pode who thinks here comes to run inside his robot body (design only)
    var br = d.brain;
    // what each body would roughly cost: code adds up the prices his sources list (no guesses, nothing bought)
    if (d.cost) {
      var money = function (a) { if (!a) return '?'; var f = function (x) { return '$' + (x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(2).replace(/\.00$/, '')); }; return a[0] === a[1] ? f(a[0]) : f(a[0]) + '–' + f(a[1]); };
      h += '<h4 class="bl-h">what it would cost, roughly</h4><p class="bl-small">worked out by code from the prices his sources list, nothing guessed. anything without a sourced price is shown as missing, and his research sessions go looking for it. rough: no shipping, tax or tools, and prices change. research only: pode hasn\'t bought or ordered anything.</p><div class="bl-cost">';
      [['robot', 'robot body'], ['brain', 'his brain'], ['plush', 'plushie'], ['squishy', 'squishy']].forEach(function (b) {
        var c = d.cost[b[0]]; if (!c) return;
        h += '<details class="bl-sub"><summary><b>' + b[1] + ':</b> ' + (c.total ? money(c.total) + (c.missing && c.missing.length ? ' so far' : '') : 'no sourced prices yet') + (c.missing && c.missing.length ? ' <span class="bl-small">(' + c.missing.length + ' still unpriced)</span>' : '') + '</summary><p class="bl-small">' + esc(c.note || '') + '</p>';
        if (c.lines && c.lines.length) h += '<table class="bl-parts"><tr><th>what</th><th>how many</th><th>each</th><th>total</th></tr>' + c.lines.map(function (l) { return '<tr><td>' + esc(l.name) + (l.part ? '<br><span class="bl-small">' + (l.source ? '<a href="' + esc(String(l.source.url || l.source)) + '" target="_blank" rel="noopener">' + esc(l.part) + ' ↗</a>' : esc(l.part)) + '</span>' : '') + (l.planned ? '<br><span class="bl-small">' + l.planned + ' still to add</span>' : '') + '</td><td>' + esc(String(l.qty)) + '</td><td>' + (l.unit ? money(l.unit) : '<i>no price yet</i>') + '</td><td>' + (l.total ? money(l.total) : '—') + '</td></tr>'; }).join('') + '</table>';
        if (c.alternatives && c.alternatives.length) h += '<p class="bl-small">other options he found: ' + c.alternatives.map(function (a) { return esc(a.name) + ' ' + money(a.total); }).join(' · ') + '</p>';
        if (c.missing && c.missing.length && !(c.lines || []).some(function (l) { return !l.total; })) h += '<p class="bl-small">still missing: ' + c.missing.map(esc).join('; ') + '</p>';
        h += '</details>';
      });
      h += '</div>';
    }
    // his parts book: real parts cross-referenced for each role in his robot body (research only)
    var book = d.parts, RN = { leg_motor: 'leg motors', arm_motor: 'arm motors', grip: 'hand grippers', head_motor: 'neck and eye motors', imu: 'balance sensor', touch: 'touch sensors', springs: 'springs / dampers', battery: 'battery', power: 'power board', driver: 'servo driver', controller: 'reflex controller', brain: 'brain computer', frame: 'frame' };
    h += '<h4 class="bl-h">his parts book</h4><p class="bl-small">robotics research: for each job in his robot body, the real parts he has found, their real specs from the source, and whether they fit what his model needs. his CAD sessions build with these. research only: nothing bought, ordered or quoted.</p>';
    if (!book || !book.roles || !Object.keys(book.roles).length) h += '<p class="bl-wait">his first parts session is coming up.</p>';
    else {
      var spec = function (sp) { return Object.keys(sp || {}).map(function (k) { return esc(k.replace(/_/g, ' ')) + ' ' + esc(String(sp[k])); }).join(' · '); };
      h += '<div class="cad-scroll"><table class="bl-cmp"><tr><th>job</th><th>part</th><th>specs (from the source)</th><th>fits?</th><th>why</th></tr>' + Object.keys(book.roles).map(function (id) {
        var r = book.roles[id];
        return (r.candidates || []).map(function (c, i) {
          var picked = c.name === r.pick;
          return '<tr' + (picked ? ' class="on"' : '') + '><td>' + (i ? '' : '<b>' + esc(RN[id] || id) + '</b>') + '</td><td>' + (picked ? '★ ' : '') + '<a href="' + esc(c.source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(c.name) + '</a>' + (c.maker ? '<br><span class="bl-small">' + esc(c.maker) + '</span>' : '') + '</td><td class="bl-small">' + spec(c.specs) + '</td><td>' + esc(c.fits) + '</td><td class="bl-small">' + esc(c.why || '') + '</td></tr>';
        }).join('');
      }).join('') + '</table></div><p class="bl-small">★ is the part he\'d use for that job right now. ' + book.sessions + ' parts session' + (book.sessions === 1 ? '' : 's') + ' so far.</p>';
    }
    h += '<h4 class="bl-h">his brain</h4><p class="bl-small">his robot body has to carry his brain, so he can be his own thinking robot with his own personality. today his brain runs here on the site: his personality and voice, his memory, his room, the board, this lab. he is designing how that same pode will run inside his body, on hardware the dev will run locally one day. and not just one body: the idea is that other people could one day get a pode robot or build their own and put his mind in it, so he designs with common parts anyone can get (raspberry pi class) and his mind as a package a body can load, with nothing private in it. he works it out in layers, from senses to reflexes, with safety built in: an off switch, motor limits, and the dev always able to stop him. research and development only: nothing has been bought, installed, connected or offered for sale.</p>';
    if (!br || !((br.facts || []).length || Object.keys(br.layers || {}).length)) h += '<p class="bl-wait">his first brain session is coming up.</p>';
    else {
      var L = br.layers || {}, HW = br.hardware || {}, order = ['senses', 'memory', 'personality', 'thinking', 'voice', 'action', 'reflexes', 'safety', 'sharing'];
      var hwn = { compute: 'computer', accelerator: 'AI accelerator', memory: 'memory', storage: 'storage', power_w: 'power (W)', cooling: 'cooling', size_mm: 'size (mm)', mass_g: 'weight (g)', links: 'link to motors', cost: 'cost' };
      h += '<div class="bl-oem">';
      if (order.some(function (k) { return L[k]; })) h += '<div class="bl-brain-layers"><div class="bl-cap">how his brain works, layer by layer</div><ol class="bl-brain">' + order.filter(function (k) { return L[k]; }).map(function (k) { return '<li><b>' + k + '</b> ' + esc(L[k]) + '</li>'; }).join('') + '</ol></div>';
      if (Object.keys(HW).length) h += '<div class="bl-oem-spec"><div class="bl-cap">what has to fit inside him</div><table class="bl-cmp">' + Object.keys(hwn).filter(function (k) { return HW[k]; }).map(function (k) { return '<tr><th>' + hwn[k] + '</th><td>' + esc(HW[k]) + '</td></tr>'; }).join('') + '</table></div>';
      var bt = {};
      (br.facts || []).forEach(function (f) { (bt[f.topic] = bt[f.topic] || []).push(f); });
      if ((br.facts || []).length) { h += '<div class="bl-oem-facts"><div class="bl-cap">what he\'s found (' + br.facts.length + ' facts, ' + (br.sessions || 1) + ' session' + ((br.sessions || 1) > 1 ? 's' : '') + ')</div>'; Object.keys(bt).forEach(function (t) { h += '<div class="bl-oem-t"><b>' + esc(t) + '</b>' + findList(bt[t]) + '</div>'; }); h += '</div>'; }
      if ((br.open || []).length) h += '<div class="bl-oem-ask"><div class="bl-cap">what he still has to work out</div><ul class="bl-list">' + br.open.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ul></div>';
      h += '</div>';
    }
    if (aside.length) {
      h += '<details class="bl-sub"><summary>looked at and ruled out (' + aside.length + ')</summary><ul class="bl-list">';
      aside.forEach(function (a) { h += '<li><b>' + esc(a.name) + '</b> <span class="bl-small">(' + esc(tr[a.track] || a.track) + ', ' + day(a.at) + ')</span>: ' + esc(a.why) + '</li>'; });
      h += '</ul></details>';
    }
    if (log.length > 1) {
      h += '<details class="bl-sub"><summary>pode\'s lab notebook (' + log.length + ' sessions)</summary>';
      log.slice(0, 12).forEach(function (e) {
        h += '<div class="bl-log"><div class="bl-cap">' + day(e.at) + ' · ' + esc(e.focus) + ' · ' + esc(tr[e.track] || e.track) + '</div>' +
          (e.note ? '<p>' + esc(e.note) + '</p>' : '') + (e.thought ? '<p>' + esc(e.thought) + '</p>' : '') +
          ((e.findings || []).length ? findList(e.findings) : '') +
          (e.heard ? '<p class="bl-heard"><b>what people told him:</b> ' + esc(e.heard) + '</p>' : '') +
          ((e.searches || []).length ? '<p class="bl-small">searched: ' + e.searches.map(esc).join(' · ') + '</p>' : '') + '</div>';
      });
      h += '</details>';
    }
    var s = session();
    if (s) h += '<p><button type="button" class="bl-run">run a session now (keeper)</button> <span class="bl-small bl-msg"></span></p>';
    body.innerHTML = h;
  }
  // live: it checks for a new session every minute during a sprint (every 5 otherwise) and redraws only when something changed,
  // keeping your place on the page and whatever you had open
  function stamp(j) { return j && j.enabled ? [(j.log && j.log[0] && j.log[0].at) || 0, j.oem && j.oem.updated, j.brain && j.brain.updated, (j.options || []).length].join('|') : ''; }
  function redraw(j) {
    var open = Array.prototype.map.call(body.querySelectorAll('details[open] > summary'), function (s) { return window.podeZh ? window.podeZh.en(s) : s.textContent; });
    var y = window.scrollY; data = j; draw();
    Array.prototype.forEach.call(body.querySelectorAll('details > summary'), function (s) { if (open.indexOf(s.textContent) >= 0) s.parentNode.open = true; });
    window.scrollTo(0, y);
  }
  function poll() {
    if (document.hidden || loading) return;
    fetch('/api/body', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) { if (stamp(j) !== stamp(data)) redraw(j); else data = j; }).catch(function () {});
  }
  (function tick() { setTimeout(function () { poll(); tick(); }, data && data.sprint ? 60000 : 300000); })();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
  // robopode/#squishy and robopode/#plushie go straight to that part, once it's drawn (pictures above it load late, so it looks again)
  function jump() {
    var id = location.hash.slice(1); if (id !== 'squishy' && id !== 'plushie') return;
    var moved = false, stop = function () { moved = true; }, go = function () { var el = document.getElementById(id); if (el && !moved) el.scrollIntoView({ block: 'start' }); };
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(function (e) { addEventListener(e, stop, { once: true, passive: true }); });
    go(); [400, 1200, 2500].forEach(function (ms) { setTimeout(go, ms); });
  }
  addEventListener('hashchange', jump);
  function load() {
    if (loading) return; loading = true;
    fetch('/api/body').then(function (r) { return r.json(); }).then(function (j) { data = j; draw(); jump(); })
      .catch(function () { body.innerHTML = '<p>couldn\'t reach the body lab right now.</p>'; })
      .then(function () { loading = false; });
  }
  body.addEventListener('click', function (e) {
    var b = e.target.closest('[data-port]');
    if (b) { shown = +b.getAttribute('data-port'); draw(); return; }
    var v = e.target.closest('[data-view]');
    if (v) { var t = v.getAttribute('data-view'); tableView[t] = !tableView[t]; openTrack = t; draw(); return; }
    var run = e.target.closest('.bl-run');
    if (run) {
      var s = session(); if (!s) return;
      run.disabled = true; var msg = body.querySelector('.bl-msg'); if (msg) msg.textContent = 'pode is studying… (a minute or two)';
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
