// the $pode ticker: a stock-exchange style tape across the very top of every page.
// numbers come from /api/chain?market=1 (Jupiter + DexScreener, cross-checked, refreshed every ~30s).
// data only: no predictions, no advice.
(function () {
  if (window.__podeTicker) return;
  window.__podeTicker = true;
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
  bar.addEventListener('click', function () {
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

  var last = null;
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
        item('CA', '<span class="fl">8VWH…pump</span>') +
        item('AS OF', '<span class="fl">' + t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</span>') : '') +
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
        else if (!last) track.innerHTML = '<span class="pt-run"><span class="pt-i"><span class="pt-sym">$pode</span> <span class="fl">market data unavailable right now</span></span></span>';
      })
      .catch(function () {});
  }
  load();
  setInterval(function () { if (!document.hidden) load(); }, 30000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
})();
