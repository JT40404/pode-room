// "WHAT SHOULD THE DEV BE DOING?" — a suggestion box. drops into any element with data-devbox="board|room".
// visitors type a suggestion and send it; only the keeper (signed in) sees the list, right here in the box.
(function () {
  var css = '' +
    '.db-box{border:2px solid #800000;background:#f0e0d6;color:#800000;padding:8px 10px;margin:10px auto;max-width:560px;font:13px/1.4 arial,helvetica,sans-serif;box-sizing:border-box}' +
    '.db-box h3{margin:0 0 6px;font:bold 15px/1.2 arial,helvetica,sans-serif;letter-spacing:.5px;color:#800000}' +
    '.db-box textarea{width:100%;box-sizing:border-box;min-height:62px;resize:vertical;font:13px/1.35 arial,helvetica,sans-serif;border:1px solid #aa8;background:#ffffee;color:#000;padding:5px}' +
    '.db-row{display:flex;align-items:center;gap:8px;margin-top:5px;flex-wrap:wrap}' +
    '.db-row button{font:bold 12px arial,helvetica,sans-serif;background:#ffffee;color:#800000;border:1px solid #800000;padding:3px 12px;cursor:pointer}' +
    '.db-row button:disabled{opacity:.55;cursor:default}' +
    '.db-small{font-size:11px;color:#6b4a3a}' +
    '.db-msg{font-size:12px;font-weight:bold}' +
    '.db-ask{margin-top:6px}.db-q{margin:0 0 3px;font-weight:bold;font-size:12.5px}.db-ask input{width:100%;box-sizing:border-box;font:13px arial,helvetica,sans-serif;border:1px solid #aa8;background:#ffffee;padding:4px 5px}' +
    '.db-list{margin-top:8px;border-top:1px dashed #b08c7a;padding-top:6px;max-height:340px;overflow:auto}' +
    '.db-item{background:#ffffee;border:1px solid #d9bfb7;padding:4px 6px;margin:0 0 5px;color:#000;white-space:pre-wrap;word-break:break-word}' +
    '.db-meta{font-size:10.5px;color:#6b4a3a;display:flex;gap:6px;align-items:center;margin-bottom:2px}' +
    '.db-meta button{margin-left:auto;font-size:10.5px;background:none;border:0;color:#800000;cursor:pointer;text-decoration:underline;padding:0}' +
    '.sidebox .db-box{border:0;margin:0;padding:0;max-width:none;background:none}' +
    '.sidebox .db-box h3{display:none}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function session() {
    try { var s = JSON.parse(localStorage.getItem('pode:session') || 'null'); return s && s.token && s.exp > Date.now() ? s : null; } catch (e) { return null; }
  }
  function headers(json) {
    var h = {}, s = session();
    if (json) h['content-type'] = 'application/json';
    if (s) h['x-pode-session'] = s.token;
    return h;
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function ago(ts) {
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + 'm ago';
    var h = Math.round(m / 60); if (h < 48) return h + 'h ago';
    return Math.round(h / 24) + 'd ago';
  }

  function mount(el) {
    var page = el.getAttribute('data-devbox') || 'site';
    el.innerHTML = '<div class="db-box"><h3>WHAT SHOULD THE DEV BE DOING?</h3>' +
      '<form autocomplete="off"><textarea maxlength="600" placeholder="tell the dev what to build, fix or try next…" aria-label="what should the dev be doing?"></textarea>' +
      '<div class="db-ask" hidden><p class="db-q"></p><input type="text" maxlength="80" placeholder="your answer" autocomplete="off" aria-label="your answer"></div>' +
      '<div class="db-row"><button type="submit">send it</button><span class="db-msg" aria-live="polite"></span><span class="db-small db-count"></span></div></form>' +
      '<p class="db-small">goes straight to the dev, nobody else sees it. no wallet needed.</p>' +
      '<div class="db-list" hidden></div></div>';
    var form = el.querySelector('form'), ta = el.querySelector('textarea'), btn = el.querySelector('button[type=submit]');
    var msg = el.querySelector('.db-msg'), cnt = el.querySelector('.db-count'), list = el.querySelector('.db-list');
    var ask = el.querySelector('.db-ask'), askQ = el.querySelector('.db-q'), askIn = ask.querySelector('input');
    var question = null;
    function saved() { try { return localStorage.getItem('pode:banswer') || ''; } catch (e) { return ''; } }
    function save(a) { try { localStorage.setItem('pode:banswer', a); } catch (e) { /* fine */ } }
    function showAsk(wrong) { ask.hidden = false; askQ.textContent = (wrong ? "that's not it. " : 'before you send it, pode asks: ') + (question || 'what was pode born in?'); askIn.value = ''; askIn.focus(); }
    askIn.addEventListener('keydown', function (e) { e.stopPropagation(); });
    function count(n) { cnt.textContent = n ? n.toLocaleString() + ' suggestion' + (n === 1 ? '' : 's') + ' so far' : ''; }
    function show(items) {
      list.hidden = false;
      if (!items.length) { list.innerHTML = '<p class="db-small">keeper view: no suggestions yet.</p>'; return; }
      list.innerHTML = '<p class="db-small"><b>keeper view</b> · ' + items.length + ' in the box (only you see these)</p>' + items.map(function (i) {
        return '<div class="db-item" data-id="' + esc(i.id) + '"><div class="db-meta"><span>' + esc(ago(i.ts)) + '</span><span>' + (i.via === 'pode himself' ? '<b>pode wants this</b> (' + esc(i.page) + ')' : i.via === 'pode' ? 'told pode in his room' : 'from the ' + esc(i.page)) + '</span><span title="same code = same person">#' + esc(i.from || '') + '</span><button type="button" data-rm="' + esc(i.id) + '">done, remove</button></div>' + esc(i.text) + '</div>';
      }).join('');
    }
    function load() {
      fetch('/api/ideas', { headers: headers(false), cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
        if (!d || d.enabled === false) { el.querySelector('.db-box').hidden = true; return; }
        count(d.count);
        question = d.question || null;
        if (d.keeper) show(d.items || []);
      }).catch(function () {});
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = ta.value.trim();
      if (text.length < 3) { msg.textContent = 'say a little more'; return; }
      // pode's question, like the board: asked once, then remembered in this browser
      var answer = '';
      if (question) {
        answer = ask.hidden ? saved() : askIn.value.trim();
        if (!answer) { msg.textContent = ''; showAsk(false); return; }
      }
      btn.disabled = true; msg.textContent = 'sending…';
      fetch('/api/ideas', { method: 'POST', headers: headers(true), body: JSON.stringify({ text: text, page: page, answer: answer }) })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (x) {
          if (x.ok && x.d.ok) { ta.value = ''; ask.hidden = true; if (answer) save(answer); msg.textContent = 'sent. the dev will see it ✓'; count(x.d.count); if (!list.hidden) load(); }
          else if (x.d && x.d.wrong) { save(''); if (x.d.question) question = x.d.question; msg.textContent = ''; showAsk(true); }
          else msg.textContent = (x.d && (x.d.error || x.d.reason)) || 'that didn\'t go through. try again';
        })
        .catch(function () { msg.textContent = 'that didn\'t go through. try again'; })
        .then(function () { btn.disabled = false; });
    });
    ta.addEventListener('keydown', function (e) { e.stopPropagation(); }); // typing here never moves pode or plays the game
    list.addEventListener('click', function (e) {
      var id = e.target.getAttribute && e.target.getAttribute('data-rm');
      if (!id) return;
      e.target.disabled = true;
      fetch('/api/ideas', { method: 'POST', headers: headers(true), body: JSON.stringify({ remove: id }) })
        .then(function (r) { return r.json(); }).then(function (d) { if (d && d.ok) show(d.items || []); }).catch(function () {});
    });
    load();
  }
  function start() { var els = document.querySelectorAll('[data-devbox]'); for (var i = 0; i < els.length; i++) mount(els[i]); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
