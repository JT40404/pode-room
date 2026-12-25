// the $pode ticker: a stock-exchange style tape across the very top of every page.
// numbers come from /api/chain?market=1 (Jupiter + DexScreener, cross-checked, refreshed every ~30s).
// data only: no predictions, no advice.
(function () {
  if (window.__podeTicker) return;
  window.__podeTicker = true;
  // pode's four Streamflow token locks. fixed on-chain: they can't be canceled, edited or transferred,
  // so this list only changes if a new lock is made. the room's lock tab reads it too.
  window.PODE_LOCKS = window.PODE_LOCKS || {
    supply: 969e6, asOf: 'Dec 22, 2026',
    dashboard: 'https://app.streamflow.finance/token-dashboard/solana/mainnet/8VWH6ntFczuCzTgGeNVarnRDfi6utetSBn3JfTLxpump?type=lock',
    locks: [
      { amount: 30e6, unlock: '2026-12-25T06:00:00Z', id: 'cXw8AwvUUEDMBVq8kF9DPKtWPh3WK2JHJDaAAkgzxCM', to: 'DovTWRa6K1PHG37beBSYQGBVPFBVhhDdqjCUSu3GqXuy' },
      { amount: 20e6, unlock: '2027-01-01T06:00:00Z', created: '2026-12-19', id: '6LDSiWGjt8DSA6agvRSzeUG3zapL3RBDQ6nLyCQZT9Mc', to: 'pode35eemnJQXR3V7h8CN1pc4mkS7QpbnnofoJ8reDt' },
      { amount: 20e6, unlock: '2027-01-07T06:00:00Z', created: '2026-12-20', id: '5QWbzjy6DDvJYQsRTxx49oaifpEh3jVrsbd97S51X5aU', to: 'pode35eemnJQXR3V7h8CN1pc4mkS7QpbnnofoJ8reDt' },
      { amount: 20e6, unlock: '2027-01-14T06:00:00Z', created: '2026-12-21', id: 'Dga5di1LrwLXhhXJyCSvjPXssnsymNMAUcvp7Ea5yiBh', to: 'pode35eemnJQXR3V7h8CN1pc4mkS7QpbnnofoJ8reDt' }
    ]
  };
  var LOCKS = window.PODE_LOCKS;
  var H = 26;
  var css = '' +
    '#pode-ticker{position:fixed;top:0;left:0;right:0;height:' + H + 'px;z-index:2147483000;background:#050505;border-bottom:1px solid #2b2b2b;overflow:hidden;' +
    'font:600 13px/' + H + 'px "SFMono-Regular",Menlo,Consolas,"Liberation Mono",monospace;color:#ffb000;letter-spacing:.3px;-webkit-font-smoothing:antialiased;cursor:pointer;user-select:none}' +
    '#pode-ticker .pt-track{display:inline-flex;white-space:nowrap;will-change:transform;animation:pt-scroll var(--pt-dur,60s) linear infinite}' +
    '#pode-ticker:hover .pt-track{animation-play-state:paused}' +
    '#pode-ticker .pt-run{display:inline-flex;align-items:center;padding-right:48px}' +
    '#pode-ticker .pt-i{padding:0 14px;border-right:1px solid #222}' +
    '#pode-ticker .pt-k{color:#8a8a8a;margin-right:6px;font-weight:500}' +
    '#pode-ticker .pt-sym{color:#fff;font-weight:800}' +
    '#pode-ticker .up{color:#19e36b}#pode-ticker .dn{color:#ff3b3b}#pode-ticker .fl{color:#cfcfcf}' +
    '#pode-ticker .pt-live{color:#ff3b3b;margin-right:6px;animation:pt-blink 1.6s steps(2,start) infinite}' +
    '#pode-ticker .pt-pi{color:#8a8a8a;font-weight:500}' +
    '#pode-ticker sub{font-size:9px;vertical-align:-2px}' +
    '#pode-ticker .pt-lock{color:#ffd81c}#pode-ticker .pt-lk{cursor:pointer}#pode-ticker .pt-today{cursor:pointer}#pode-ticker .pt-today .pt-k{color:#ffd81c}#pode-ticker .pt-today:hover .fl{color:#fff;text-decoration:underline}#pode-ticker .pt-lk:hover .pt-k{color:#fff}' +
    '@keyframes pt-scroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}' +
    '@keyframes pt-blink{to{visibility:hidden}}' +
    '@media (prefers-reduced-motion:reduce){#pode-ticker .pt-track{animation:none}#pode-ticker .pt-live{animation:none}}' +
    'html.pode-has-ticker body{padding-top:calc(var(--pt-pad,0px) + ' + H + 'px) !important}' +
    '@media (max-width:640px){#pode-ticker{font-size:12px}}';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  var bar = document.createElement('div');
  bar.id = 'pode-ticker';
  bar.setAttribute('role', 'marquee');
  bar.setAttribute('aria-label', '$pode live market data');
  bar.title = 'live $pode market data · tap for the chart';
  var track = document.createElement('div');
  track.className = 'pt-track';
  bar.appendChild(track);

  var pair = null;
  bar.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-today]')) { location.href = '/today/'; return; }
    if (e.target.closest && e.target.closest('[data-locks]')) {
      if (location.pathname.replace(/\/$/, '') === '/room') { location.hash = 'locks'; window.dispatchEvent(new Event('pode-open-locks')); }
      else location.href = '/abode/#locks';
      return;
    }
    var url = pair ? 'https://dexscreener.com/solana/' + pair : 'https://dexscreener.com/solana/8VWH6ntFczuCzTgGeNVarnRDfi6utetSBn3JfTLxpump';
    window.open(url, '_blank', 'noopener');
  });

  function mount() {
    // keep whatever top padding the page already had, then add room for the tape
    var pad = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
    document.documentElement.style.setProperty('--pt-pad', pad + 'px');
    document.documentElement.classList.add('pode-has-ticker');
    document.body.appendChild(bar);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);

  // $0.00002191 -> $0.0₄2191 (the way chart sites write tiny prices)
  function price(p) {
    if (p == null || !isFinite(p)) return '—';
    if (p >= 1) return '$' + p.toFixed(4);
    var s = p.toFixed(14).replace(/0+$/, '');
    var m = s.match(/^0\.(0+)(\d+)$/);
    if (m && m[1].length >= 4) return '$0.0<sub>' + m[1].length + '</sub>' + m[2].slice(0, 4);
    return '$' + p.toPrecision(4);
  }
  function usd(n) {
    if (n == null || !isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n.toFixed(0);
  }
  function int(n) { return n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US'); }
  function chg(p) {
    if (p == null || !isFinite(p)) return '<span class="fl">—</span>';
    var c = p > 0.05 ? 'up' : p < -0.05 ? 'dn' : 'fl';
    var a = p > 0.05 ? '▲' : p < -0.05 ? '▼' : '■';
    return '<span class="' + c + '">' + a + ' ' + Math.abs(p).toFixed(2) + '%</span>';
  }
  function item(k, v) { return '<span class="pt-i"><span class="pt-k">' + k + '</span>' + v + '</span>'; }

  function mil(n) { return (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M'; }
  function day(iso) { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase(); }
  function left(ms) {
    var m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
    return d ? d + 'D ' + h + 'H' : h ? h + 'H ' + (m % 60) + 'M' : (m % 60) + 'M';
  }
  function lockItems() {
    var now = Date.now(), still = LOCKS.locks.filter(function (l) { return Date.parse(l.unlock) > now; });
    if (!still.length) return '';
    var tot = still.reduce(function (a, l) { return a + l.amount; }, 0), next = still[0];
    var lk = function (k, v) { return '<span class="pt-i pt-lk" data-locks="1"><span class="pt-k">' + k + '</span>' + v + '</span>'; };
    return lk('🔒 LOCKED', '<span class="pt-lock">' + mil(tot) + ' $pode</span> <span class="fl">(' + (tot / LOCKS.supply * 100).toFixed(1) + '% of supply) in ' + still.length + ' lock' + (still.length > 1 ? 's' : '') + '</span>') +
      lk('NEXT UNLOCK', '<span class="pt-lock">' + mil(next.amount) + '</span> <span class="fl">' + day(next.unlock) + ' 06:00 UTC · in ' + left(Date.parse(next.unlock) - now) + '</span>') +
      lk('UNLOCKS', '<span class="fl">' + still.map(function (l) { return day(l.unlock) + ' ' + mil(l.amount); }).join(' · ') + '</span>');
  }
  var last = null;
  // the headline of pode's day (picked and written plainly by the director), a different one each time round
  var heads = [], headAt = 0;
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function todayItem() {
    if (!heads.length) return '';
    var h = heads[headAt % heads.length];
    return '<span class="pt-i pt-today" data-today="1"><span class="pt-k">PODE TODAY</span><span class="fl">' + esc(h) + '</span></span>';
  }
  function loadToday() {
    fetch('/api/world?mod=today', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { var t = j && j.today; heads = t && t.headlines && t.headlines.length ? t.headlines : t && t.headline ? [t.headline] : []; if (heads.length) render(last); })
      .catch(function () {});
  }
  function render(d) {
    var up = d && d.change24hPct != null ? d.change24hPct : null;
    var cls = up == null ? 'fl' : up > 0.05 ? 'up' : up < -0.05 ? 'dn' : 'fl';
    var flow = d && d.buys24h != null && d.sells24h != null
      ? '<span class="up">' + int(d.buys24h) + '</span> / <span class="dn">' + int(d.sells24h) + '</span>' : '—';
    var t = d ? new Date(d.at || Date.now()) : null;
    var run = '<span class="pt-run">' +
      '<span class="pt-i"><span class="pt-live">●</span><span class="pt-sym">$pode</span> <span class="' + cls + '">' + (d ? price(d.priceUsd) : 'loading…') + '</span> ' + (d ? chg(d.change24hPct) : '') + '</span>' +
      (d ? (d.change1hPct != null ? item('1H', chg(d.change1hPct)) : '') +
        item('24H', chg(d.change24hPct)) +
        item('MCAP', '<span class="fl">' + usd(d.marketCapUsd) + '</span>') +
        item('LIQ', '<span class="fl">' + usd(d.liquidityUsd) + '</span>') +
        item('VOL 24H', '<span class="fl">' + usd(d.volume24hUsd) + '</span>') +
        item('BUYS / SELLS 24H', flow) +
        item('HOLDERS', '<span class="fl">' + int(d.holders) + '</span>') +
        lockItems() +
        item('CA', '<span class="fl">8VWH…pump</span>') +
        item('AS OF', '<span class="fl">' + t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</span>') : '') +
      (d ? '' : lockItems()) +
      todayItem() +
      '<span class="pt-i pt-pi">[pode industries] · market data, not advice</span>' +
      '</span>';
    // two copies side by side so the loop is seamless
    track.innerHTML = run + run;
    var w = track.scrollWidth / 2;
    track.style.setProperty('--pt-dur', Math.max(25, Math.round(w / 70)) + 's');
  }
  render(null);

  function load() {
    fetch('/api/chain?market=1', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.ok) { last = d; pair = d.pairAddress || pair; render(d); }
        else if (!last) { var r = '<span class="pt-run"><span class="pt-i"><span class="pt-sym">$pode</span> <span class="fl">market data unavailable right now</span></span>' + lockItems() + '</span>'; track.innerHTML = r + r; }
      })
      .catch(function () {});
  }
  load();
  setInterval(function () { if (!document.hidden) load(); }, 30000);
  setInterval(function () { if (!document.hidden && last) { headAt++; render(last); } }, 60000);
  loadToday();
  setInterval(function () { if (!document.hidden) loadToday(); }, 10 * 60000); // keep the unlock countdown fresh
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
})();
