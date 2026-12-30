// the 中文 button. off: this file adds one button and does nothing else. on: every bit of text on the page is swapped for chinese, from
// the built-in dictionary (zh-dict.js) first, then this browser's memory, then /api/world?mod=zh. nothing on the page is rebuilt: the same
// links and buttons stay where they are and keep working. posts, drafts, names and addresses you type are never touched. [pode industries]
(function () {
  var K = 'pode:lang', M = 'pode:zh:2', on = false, W = window, D = document;
  try {
    var q = /[?&]lang=(zh|en)\b/.exec(location.search);
    if (q) localStorage.setItem(K, q[1]);
    on = (q ? q[1] : localStorage.getItem(K)) === 'zh';
  } catch (e) { on = /[?&]lang=zh\b/.test(location.search); }

  // "1,234 beans" and "1,235 beans" are one line: numbers come out before looking a line up and go back in after
  function split(s) { var n = [], k = s.replace(/<\/?\d+>|\d+(?:[,.]\d+)*/g, function (x) { if (x[0] === '<') return x; n.push(x); return '{' + (n.length - 1) + '}'; }); return { k: k, n: n }; }
  function fill(t, n) { return t.replace(/\{(\d+)\}/g, function (m, i) { return n[i] == null ? m : n[i]; }); }
  // nothing to translate: no words, only names, a link, an address, or one unbroken run of letters and digits
  function skip(s) {
    if (!/[a-z]{2}/i.test(s) || s.length > 1600 || / \*\*\* |^colour #/.test(s)) return true; // song titles stay as they are
    var r = s.replace(/https?:\/\/\S+/g, ' ').replace(/\[pode industries\]/gi, ' ').replace(/@\w+/g, ' ').replace(/\$?\b(pode|podechan(\.org)?|robopode|ca|nft|sol|x)\b/gi, ' ').replace(/\b(?=\w*\d)\w{8,}(…\w+)?/g, ' ').replace(/\b[1-9A-Za-z]{3,6}(…|\.\.\.)[1-9A-Za-z]{3,6}\b/g, ' ');
    return !/[a-z]{2}/i.test(r) || /^\S+\.(js|json|png|webp|mp4|stl|obj)$/i.test(s.trim());
  }

  var mem = {}, waiting = {}, asked = {}, timer = 0, dict = null, back = new WeakMap(), done = new WeakMap(), pending = new Map(), n0 = 0;
  function look(k) { dict = dict || W.PODE_ZH || {}; var l = k.toLowerCase(); return Object.prototype.hasOwnProperty.call(dict, k) ? dict[k] : Object.prototype.hasOwnProperty.call(dict, l) ? dict[l] : mem[k] || null; }
  /** the chinese for a line, or null for now (and it goes off to be translated) */
  function get(s, want) {
    var t = String(s).trim(); if (!on || skip(t)) return null;
    var p = split(t.replace(/\s+/g, ' ')), z = look(p.k);
    if (z != null) return String(s).replace(t, function () { return fill(z, p.n); });
    // "a line · another line": pieces the dictionary knows on their own
    if (/ · /.test(p.k) && p.k.length < 200) { var bits = p.k.split(' · ').map(function (b) { return skip(b) ? b : look(b); }); if (bits.every(function (b) { return b != null; })) return fill(bits.join(' · '), p.n); }
    ask(p.k, want); return null;
  }
  function ask(k, want) {
    if (asked[k] > 2) return; if (want) { var l = pending.get(k) || []; if (l.length < 60) l.push(want); pending.set(k, l); }
    if (waiting[k]) return; waiting[k] = 1; if (!timer) timer = setTimeout(send, 60);
  }
  function send() {
    timer = 0; var all = Object.keys(waiting).filter(function (k) { return waiting[k] === 1; }), some = [], len = 0;
    while (all.length && some.length < 40 && len < 7000) { len += all[0].length; some.push(all.shift()); }
    if (!some.length) return; some.forEach(function (k) { waiting[k] = 2; asked[k] = (asked[k] || 0) + 1; });
    if (all.length) timer = setTimeout(send, 120);
    n0++; busy();
    fetch('/api/world?mod=zh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ s: some }) }).then(function (r) { return r.json(); }).then(function (j) {
      var t = (j && j.t) || {}; some.forEach(function (k) { delete waiting[k]; var w = pending.get(k); pending.delete(k); if (typeof t[k] === 'string') mem[k] = t[k]; else asked[k] = 9; if (w) w.forEach(function (f) { try { f(mem[k] || null); } catch (e) {} }); }); keep();
    }).catch(function () { some.forEach(function (k) { delete waiting[k]; var w = pending.get(k); pending.delete(k); if (w) w.forEach(function (f) { try { f(null); } catch (e) {} }); }); }).then(function () { n0--; busy(); });
  }
  function keep() { try { var ks = Object.keys(mem), o = {}, len = 0; for (var i = ks.length - 1; i >= 0 && len < 300000; i--) { o[ks[i]] = mem[ks[i]]; len += ks[i].length + mem[ks[i]].length; } localStorage.setItem(M, JSON.stringify(o)); } catch (e) {} }
  function busy() { var b = D.getElementById('zhbtn'); if (b) b.classList.toggle('busy', n0 > 0); }

  var NO = /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE|NOSCRIPT|CANVAS|IFRAME)$/, INL = /^(A|B|I|EM|STRONG|SPAN|CODE|SMALL|BR|U|KBD)$/, ATT = ['placeholder', 'title', 'aria-label', 'alt'];
  function off(el) { for (; el && el !== D; el = el.parentNode) if (el.nodeType === 1 && (NO.test(el.tagName) || el.hasAttribute('data-nozh') || el.isContentEditable)) return true; return false; }
  // a sentence with links or bold words in it is translated whole, so the words can go in chinese order: "read <0>the faq</0> first"
  function whole(el) {
    if (!/^(P|LI|DD|TD|H1|H2|H3|SUMMARY|FIGCAPTION|LABEL|BLOCKQUOTE|DIV)$/.test(el.tagName) || !el.firstElementChild) return null;
    var c = el.childNodes, s = '', kids = [], words = 0;
    for (var i = 0; i < c.length; i++) {
      var x = c[i];
      if (x.nodeType === 3) { s += x.nodeValue; if (/[a-z]{2}/i.test(x.nodeValue)) words++; continue; }
      if (x.nodeType !== 1) continue;
      if (!INL.test(x.tagName) || x.id || x.firstElementChild || x.hidden || x.hasAttribute('data-nozh')) return null;
      if (x.tagName === 'BR') return null;
      s += '<' + kids.length + '>' + x.textContent + '</' + kids.length + '>'; kids.push(x);
    }
    s = s.replace(/\s+/g, ' ').trim(); return words && kids.length && kids.length < 13 && s.length < 1500 && !skip(s) ? { s: s, kids: kids } : null;
  }
  function putWhole(el, w, z) {
    var parts = z.split(/(<\d+>[\s\S]*?<\/\d+>)/), out = [], used = {};
    for (var i = 0; i < parts.length; i++) {
      var m = /^<(\d+)>([\s\S]*)<\/\1>$/.exec(parts[i]);
      if (m) { var k = w.kids[m[1]]; if (!k || used[m[1]]) return false; used[m[1]] = 1; out.push([k, m[2]]); } else if (parts[i]) out.push([D.createTextNode(parts[i]), null]);
    }
    if (Object.keys(used).length !== w.kids.length) return false;
    var f = D.createDocumentFragment();
    out.forEach(function (o) { if (o[1] != null) { var t = o[0].firstChild; if (t && t.nodeType === 3 && t.nodeValue !== o[1]) { back.set(t, t.nodeValue); t.nodeValue = o[1]; } if (t) done.set(t, o[1]); } else done.set(o[0], o[0].nodeValue); f.appendChild(o[0]); });
    el.textContent = ''; el.appendChild(f); return true;
  }
  function text(t) {
    var s = t.nodeValue; if (!s || done.get(t) === s || skip(s)) return;
    var z = get(s, function () { if (t.nodeValue === s) text(t); });
    if (z != null && z !== s) { back.set(t, s); done.set(t, z); t.nodeValue = z; }
  }
  function attrs(el) {
    for (var i = 0; i < ATT.length; i++) (function (a) {
      var s = el.getAttribute(a); if (!s || skip(s)) return; var z = get(s, function () { if (el.getAttribute(a) === s) attrs(el); }); if (z != null && z !== s) el.setAttribute(a, z);
    })(ATT[i]);
  }
  function walk(n) {
    if (n.nodeType === 3) return text(n);
    if (n.nodeType !== 1 || (NO.test(n.tagName) && n.tagName !== 'TEXTAREA') || n.hasAttribute('data-nozh')) return;
    if (n.tagName === 'OPTION' && !n.hasAttribute('value')) n.setAttribute('value', n.textContent); // its words are what gets sent
    attrs(n); if (n.tagName === 'TEXTAREA') return;
    var w = whole(n);
    if (w) {
      var z = get(w.s, function (r) { if (!n.isConnected) return; var v = whole(n); if (r && v && v.s === w.s) walk(n); else kids(n); });
      if (z != null && putWhole(n, w, z)) return; if (z == null && pending.has(split(w.s).k)) return;
    }
    kids(n);
  }
  function kids(n) { for (var c = n.firstChild, x; c; c = x) { x = c.nextSibling; walk(c); } }

  // for the parts of the site that draw or type their own words
  W.podeZh = {
    on: on,
    /** the chinese if it's known now, otherwise the english */
    t: function (s) { var z = on ? get(s) : null; return z == null ? s : z; },
    /** waits up to a moment for the chinese */
    wait: function (s, ms) { return new Promise(function (ok) { var z = on ? get(s, function () { ok(W.podeZh.t(s)); }) : s; if (z != null || skip(String(s).trim())) return ok(z == null ? s : z); setTimeout(function () { ok(W.podeZh.t(s)); }, ms || 2500); }); },
    /** what a piece of text said before it was translated */
    en: function (el) { var t = el && el.firstChild; return (t && back.get(t)) || (el ? el.textContent : ''); }
  };

  function drafts(save) { try { [].forEach.call(D.querySelectorAll('textarea'), function (t, i) { var k = 'pode:draft:' + location.pathname + ':' + i; if (save) { if (t.value) sessionStorage.setItem(k, t.value); } else { var v = sessionStorage.getItem(k); if (v && !t.value) { t.value = v; sessionStorage.removeItem(k); } } }); } catch (e) {} }
  function flip() {
    drafts(true); try { localStorage.setItem(K, on ? 'en' : 'zh'); } catch (e) {}
    var u = new URL(location.href); if (u.searchParams.has('lang')) u.searchParams.delete('lang');
    var kept = false; try { kept = localStorage.getItem(K) === (on ? 'en' : 'zh'); } catch (e) {}
    if (!kept) u.searchParams.set('lang', on ? 'en' : 'zh');
    if (u.href === location.href) location.reload(); else location.replace(u.href);
  }
  function button() {
    if (D.getElementById('zhbtn')) return;
    var b = D.createElement('button'); b.type = 'button'; b.id = 'zhbtn'; b.setAttribute('data-nozh', ''); b.lang = on ? 'en' : 'zh-CN'; b.textContent = on ? 'english' : '中文';
    b.title = on ? 'back to english' : '把整个网站换成中文 (read the whole site in chinese)'; b.setAttribute('aria-label', b.title); b.addEventListener('click', flip);
    var st = D.createElement('style');
    st.textContent = '#zhbtn{font:inherit;font-size:13px;line-height:1.4;cursor:pointer;white-space:nowrap}#zhbtn.busy{opacity:.55}#zhbtn.zf{padding:0 8px;margin:0 6px 0 0;background:#f0e0d6;color:#800000;border:1px solid #c88;border-radius:3px;font-weight:bold;vertical-align:baseline}#zhbtn.zf:hover{background:#ea8}#zhbtn.zd{font-size:12px;background:transparent;color:#fff3b0;border:1px solid #5a5030;border-radius:4px;padding:3px 8px;pointer-events:auto}';
    D.head.appendChild(st);
    var room = D.getElementById('toggles'), mind = D.querySelector('.top .right');
    if (room && innerWidth <= 700 && D.getElementById('btn-faq')) { b.className = 'zf'; b.style.pointerEvents = 'auto'; b.style.marginLeft = '4px'; D.getElementById('btn-faq').insertAdjacentElement('afterend', b); } else if (room) room.insertBefore(b, room.firstChild); else if (mind) { b.className = 'zd'; mind.insertBefore(b, mind.firstChild); } else { b.className = 'zf'; var nav = D.querySelector('.bnav, main > nav, main > p.meta'); if (nav && nav.classList.contains('bnav')) nav.appendChild(D.createTextNode(' ')); if (nav && nav.classList.contains('bnav')) nav.appendChild(b); else (nav || D.body).insertBefore(b, (nav || D.body).firstChild); }
  }
  function ready(f) { if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', f); else f(); }

  if (on) {
    try { mem = JSON.parse(localStorage.getItem(M) || '{}') || {}; } catch (e) { mem = {}; }
    D.documentElement.lang = 'zh-CN';
    // the dictionary has to be here before the page draws its signs, so it loads in line, right after this file
    if (D.readyState === 'loading') D.write('<script src="/js/zh-dict.js"></' + 'script>');
    // signs painted onto canvases, on the two pages that have them (never on pode paint, where the words are the visitor's own)
    if (/^\/(room|abode|world|mind)\b/.test(location.pathname)) {
      var P = CanvasRenderingContext2D.prototype, ft = P.fillText, mt = P.measureText;
      P.fillText = function (s) { var a = [].slice.call(arguments); a[0] = W.podeZh.t(s); return ft.apply(this, a); };
      P.measureText = function (s) { return mt.call(this, W.podeZh.t(s)); };
    }
    ['alert', 'confirm'].forEach(function (k) { var f = W[k]; W[k] = function (s) { return f.call(W, W.podeZh.t(s)); }; });
    ready(function () {
      D.title = W.podeZh.t(D.title); W.podeZh.wait(D.title).then(function (t) { D.title = t; });
      walk(D.body);
      new MutationObserver(function (list) {
        var seen = new Set();
        list.forEach(function (m) {
          if (m.type === 'characterData') { if (!seen.has(m.target) && !off(m.target.parentNode)) { seen.add(m.target); text(m.target); } }
          else if (m.type === 'attributes') { if (m.target.nodeType === 1 && !off(m.target.tagName === 'TEXTAREA' ? m.target.parentNode : m.target)) attrs(m.target); }
          else [].forEach.call(m.addedNodes, function (n) { if (!seen.has(n) && n.isConnected && !(n.nodeType === 3 && done.get(n) === n.nodeValue) && !off(n.parentNode)) { seen.add(n); walk(n); } });
        });
      }).observe(D.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATT });
    });
  }
  ready(function () { button(); setTimeout(function () { drafts(false); }, 0); setTimeout(function () { drafts(false); }, 1500); });
})();
