// the lock tab in pode's room: pode's four Streamflow token locks and when they open.
// data comes from window.PODE_LOCKS (set in /js/ticker.js). each lock links to its on-chain proof.
(function () {
  var box = document.getElementById('lockbox');
  var L = window.PODE_LOCKS;
  if (!box || !L) return;
  var body = box.querySelector('.sb-body');
  function mil(n) { return (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M'; }
  function short(a) { return a.slice(0, 5) + '…' + a.slice(-5); }
  function left(ms) {
    var m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + (m % 60) + 'm' : (m % 60) + 'm';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function draw() {
    var now = Date.now(), still = L.locks.filter(function (l) { return Date.parse(l.unlock) > now; });
    var tot = still.reduce(function (a, l) { return a + l.amount; }, 0);
    var all = L.locks.reduce(function (a, l) { return a + l.amount; }, 0);
    var h = '<p><b>' + mil(tot) + ' $pode</b> still locked (' + (tot / L.supply * 100).toFixed(1) + '% of the ' + mil(L.supply) + ' supply) in ' +
      still.length + ' of ' + L.locks.length + ' locks. ' + mil(all) + ' were locked in all.</p>' +
      '<p class="lk-note">time locks on Streamflow: they can\'t be canceled, edited or handed to anyone else, and nothing comes out before the unlock time.</p>' +
      '<table class="ap-table lk-table"><tr><th>#</th><th>amount</th><th>unlocks</th><th>status</th></tr>';
    L.locks.forEach(function (l, i) {
      var t = Date.parse(l.unlock), open = t <= now, d = new Date(t);
      var utc = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) + ' 06:00 UTC';
      var local = d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
      h += '<tr><td>' + (i + 1) + '</td><td><b>' + mil(l.amount) + '</b></td><td>' + esc(utc) + '<br><span class="lk-local">' + esc(local) + ' your time</span></td>' +
        '<td>' + (open ? '<span class="lk-open">unlock time reached</span>' : '🔒 locked<br><span class="lk-local">in ' + left(t - now) + '</span>') + '</td></tr>' +
        '<tr class="lk-sub"><td></td><td colspan="3">goes to ' + (l.to === 'pode35eemnJQXR3V7h8CN1pc4mkS7QpbnnofoJ8reDt' ? 'pode\'s wallet' : 'wallet') + ' ' + short(l.to) +
        (l.created ? ' · made ' + esc(new Date(l.created + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) : '') +
        ' · <a href="https://app.streamflow.finance/contract/solana/mainnet/' + l.id + '" target="_blank" rel="noopener">proof ↗</a></td></tr>';
    });
    h += '</table><p class="lk-note"><a href="' + L.dashboard + '" target="_blank" rel="noopener">all of pode\'s locks on Streamflow ↗</a> · supply as of ' + esc(L.asOf) + '. info, not advice.</p>';
    body.innerHTML = h;
  }
  draw();
  setInterval(function () { if (box.open) draw(); }, 30000);
  box.addEventListener('toggle', function () { if (box.open) draw(); });
  function openIt() { box.open = true; draw(); box.scrollIntoView({ block: 'nearest' }); }
  if (location.hash === '#locks') openIt();
  window.addEventListener('hashchange', function () { if (location.hash === '#locks') openIt(); });
  window.addEventListener('pode-open-locks', openIt);
})();
