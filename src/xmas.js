// december on the board: snow falling over the page (like 4chan's christmas snow) and a christmas playlist on a loop.
// both have a switch in the corner and remember it. browsers only allow sound after a tap or key, so the song
// starts on the visitor's first one. snow and music stop on january 1 by themselves.
const KEY_SNOW = 'pode:b:snow';
const KEY_MUSIC = 'pode:b:music';
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* fine */ } };

export function startXmas(now = new Date()) {
  if (now.getMonth() !== 11) return;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let snowOn = get(KEY_SNOW) ? get(KEY_SNOW) === 'on' : !calm;
  let musicOn = get(KEY_MUSIC) !== 'off';

  /* ---------------- snow */
  const cv = document.createElement('canvas');
  cv.className = 'xmas-snow';
  cv.setAttribute('aria-hidden', 'true');
  document.body.append(cv);
  const ctx = cv.getContext('2d');
  let w = 0, h = 0, dpr = 1, flakes = [], raf = 0, last = 0;
  const flake = (top) => ({ x: Math.random() * w, y: top ? -10 : Math.random() * h, r: 1.6 + Math.random() * 2.6, vy: 22 + Math.random() * 38, sway: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9, a: 0.75 + Math.random() * 0.25 });
  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth; h = window.innerHeight;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = Math.round(Math.min(140, (w * h) / 9000));
    while (flakes.length < want) flakes.push(flake(false));
    flakes.length = want;
  }
  function frame(t) {
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    ctx.clearRect(0, 0, w, h);
    for (const f of flakes) {
      f.sway += f.sp * dt; f.y += f.vy * dt; f.x += Math.sin(f.sway) * 14 * dt;
      if (f.y > h + 6) Object.assign(f, flake(true));
      if (f.x < -6) f.x = w + 5; else if (f.x > w + 6) f.x = -5;
      ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.globalAlpha = f.a * 0.9; ctx.strokeStyle = '#8fa4bd'; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  const play = () => { if (!raf && snowOn && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; ctx.clearRect(0, 0, w, h); };
  size();
  window.addEventListener('resize', size);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));

  /* ---------------- music */
  // the playlist plays in order and starts over after the last song
  const PLAYLIST = [
    ['/audio/xmas-9.m4a', 'Let It Coal, Let It Coal, Let It Coal (Coal Mine Remix)'],
    ['/audio/xmas-10.m4a', 'Silver Bells (Coal Mine Remix)'],
    ['/audio/xmas-1.m4a', "Jingle Bell Rock (Bro It's Over Remix)"],
    ['/audio/xmas-2.m4a', 'Jingle All the Way (Coal Mine Remix)'],
    ['/audio/xmas-3.m4a', 'White Christmas (Coal Mine Remix)'],
    ['/audio/xmas-4.m4a', 'The Christmas Song (Coal Mine Remix)'],
    ['/audio/xmas-5.m4a', "Rockin' Around the Christmas Tree (Coal Mine Remix)"],
    ['/audio/xmas-6.m4a', 'Have Yourself a Merry Little Christmas (Coal Mine Remix)'],
    ['/audio/xmas-7.m4a', 'Winter Wonderland (Coal Mine Remix)'],
    ['/audio/xmas-8.m4a', "It's the Most Wonderful Time of the Year (Coal Mine Remix)"],
    ['/audio/xmas-11.m4a', "It's Beginning to Look a Lot Like Christmas (Coal Mine Remix)"],
    ['/audio/xmas-12.m4a', "I'll Be Home for Christmas (Coal Mine Remix)"],
    ['/audio/xmas-13.m4a', 'The Christmas Waltz (Coal Mine Remix)'],
  ];
  let track = 0;
  const song = new Audio(PLAYLIST[0][0]);
  song.preload = 'metadata';
  const v0 = Number(get('pode:b:vol')); song.volume = get('pode:b:vol') !== null && Number.isFinite(v0) ? Math.min(1, Math.max(0, v0)) : 0.45; // a saved 0 stays 0
  const load = (i, go) => { track = (i + PLAYLIST.length) % PLAYLIST.length; song.src = PLAYLIST[track][0]; paint(); if (go) song.play().catch(() => {}); };
  song.addEventListener('ended', () => load(track + 1, musicOn));
  let waiting = false;
  let justKicked = false; // the tap that started the song shouldn't also count as pressing a button
  const kick = () => { waiting = false; if (musicOn) song.play().catch(() => {}); };
  function startMusic() {
    if (!musicOn) return;
    song.play().then(() => { waiting = false; paint(); }).catch(() => {
      // blocked until the visitor taps or presses a key
      if (waiting) return;
      waiting = true;
      const once = () => { ['pointerdown', 'keydown', 'touchstart'].forEach((e) => window.removeEventListener(e, once, true)); justKicked = true; setTimeout(() => { justKicked = false; }, 1000); kick(); paint(); };
      ['pointerdown', 'keydown', 'touchstart'].forEach((e) => window.addEventListener(e, once, true));
      paint();
    });
  }
  const setMusic = (on) => { musicOn = on; set(KEY_MUSIC, on ? 'on' : 'off'); if (on) { waiting = false; song.play().catch(() => {}); } else song.pause(); paint(); };
  ['play', 'pause', 'loadedmetadata', 'durationchange'].forEach((e) => song.addEventListener(e, () => paint()));
  song.addEventListener('timeupdate', () => tick());

  /* ---------------- the little player */
  const mk = (tag, cls, txt) => { const x = document.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
  const dock = mk('div', 'xmas-dock');
  const amp = mk('div', 'amp');
  amp.setAttribute('role', 'region'); amp.setAttribute('aria-label', 'music player');
  const head = mk('div', 'amp-head'); head.append(mk('span', 'amp-grip'), mk('b', null, 'PODECHAN AMP'), mk('span', 'amp-grip'));
  // the _ button folds the player down to its title bar (remembered), so it never sits on top of posts for long
  const bMin = mk('button', 'amp-min amp-dash', ''); bMin.type = 'button'; bMin.title = 'shrink the player'; bMin.setAttribute('aria-label', 'shrink or open the player');
  head.append(bMin);
  if (get('pode:b:ampmin') === '1') amp.classList.add('min');
  bMin.addEventListener('click', (e) => { e.stopPropagation(); if (justKicked) justKicked = false; const m = amp.classList.toggle('min'); set('pode:b:ampmin', m ? '1' : '0'); });
  const lcd = mk('div', 'amp-lcd');
  const left = mk('div', 'amp-left');
  const state = mk('span', 'amp-state', '■');
  const time = mk('span', 'amp-time', '00:00');
  const viz = mk('canvas', 'amp-viz'); viz.width = 76; viz.height = 18;
  left.append(mk('div', 'amp-row', null), viz);
  left.firstChild.append(state, time);
  const right = mk('div', 'amp-right');
  const marq = mk('div', 'amp-marq'); const marqText = mk('span', null, '');
  marq.append(marqText);
  const info = mk('div', 'amp-info');
  info.append(mk('span', null, '128'), mk('small', null, 'kbps'), mk('span', null, '44'), mk('small', null, 'kHz'), mk('em', null, 'stereo'));
  right.append(marq, info);
  lcd.append(left, right);
  const seek = mk('input', 'amp-seek'); seek.type = 'range'; seek.min = '0'; seek.max = '1000'; seek.value = '0'; seek.setAttribute('aria-label', 'position in song');
  const ctl = mk('div', 'amp-ctl');
  const btn = (label, txt, fn) => { const b = mk('button', null, txt); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.addEventListener('click', (e) => { e.stopPropagation(); if (justKicked) { justKicked = false; paint(); return; } fn(); }); return b; };
  const bPrev = btn('previous song', '⏮', () => load(song.currentTime > 3 ? track : track - 1, musicOn || !song.paused));
  const bPlay = btn('play', '▶', () => setMusic(true));
  const bPause = btn('pause', '⏸', () => setMusic(false));
  const bStop = btn('stop', '⏹', () => { setMusic(false); song.currentTime = 0; tick(); });
  const bNext = btn('next song', '⏭', () => load(track + 1, musicOn || !song.paused));
  const vol = mk('input', 'amp-vol'); vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.value = String(Math.round(song.volume * 100)); vol.setAttribute('aria-label', 'volume');
  vol.addEventListener('input', () => { song.volume = Number(vol.value) / 100; set('pode:b:vol', String(song.volume)); });
  ctl.append(bPrev, bPlay, bPause, bStop, bNext, vol);
  // the folded-up player: one thin bar with small buttons, the time and the scrolling song title
  const shade = mk('div', 'amp-shade');
  const sBtn = (label, txt, fn) => { const b = btn(label, txt, fn); b.className = 'amp-sbtn'; return b; };
  const sTime = mk('span', 'amp-stime', '00:00');
  const sMarq = mk('div', 'amp-smarq'); const sMarqText = mk('span', null, ''); sMarq.append(sMarqText);
  const sOpen = mk('button', 'amp-min', '▢'); sOpen.type = 'button'; sOpen.title = 'open the player'; sOpen.setAttribute('aria-label', 'open the player');
  shade.append(
    sBtn('previous song', '⏮', () => bPrev.click()), sBtn('play', '▶', () => setMusic(true)), sBtn('pause', '⏸', () => setMusic(false)),
    sBtn('stop', '⏹', () => bStop.click()), sBtn('next song', '⏭', () => bNext.click()), sTime, sMarq, sOpen);
  sOpen.addEventListener('click', (e) => { e.stopPropagation(); if (justKicked) justKicked = false; amp.classList.remove('min'); set('pode:b:ampmin', '0'); });
  amp.append(head, lcd, seek, ctl, shade);
  let seeking = false;
  seek.addEventListener('input', () => { seeking = true; });
  seek.addEventListener('change', () => { if (song.duration) song.currentTime = (Number(seek.value) / 1000) * song.duration; seeking = false; tick(); });

  const mmss = (t) => { t = Math.max(0, Math.floor(t || 0)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  let shownTrack = -1;
  function tick() {
    time.textContent = mmss(song.currentTime);
    sTime.textContent = time.textContent;
    if (!seeking && song.duration) seek.value = String(Math.round((song.currentTime / song.duration) * 1000));
    if (shownTrack !== track || (song.duration && !marqText.dataset.len)) {
      shownTrack = track;
      const t = `${track + 1}. ${PLAYLIST[track][1]} (${song.duration ? mmss(song.duration).replace(/^0/, '') : '-:--'})`;
      marqText.textContent = `${t}  ***  ${t}  ***  `;
      sMarqText.textContent = marqText.textContent;
      marqText.dataset.len = song.duration ? '1' : '';
    }
  }

  // a pretend spectrum: dances while a song plays, rests when it doesn't
  const vc = viz.getContext('2d');
  let vraf = 0;
  const lv = new Array(19).fill(0);
  function drawViz(t) {
    vc.clearRect(0, 0, 76, 18);
    for (let i = 0; i < lv.length; i++) {
      const target = song.paused ? 0 : (0.35 + 0.65 * Math.abs(Math.sin(t / (210 + i * 37) + i * 1.7) * Math.cos(t / (330 - i * 9) + i))) * (1 - i / 30);
      lv[i] += (target - lv[i]) * 0.35;
      const hgt = Math.max(1, Math.round(lv[i] * 17));
      for (let y = 0; y < hgt; y++) { vc.fillStyle = y > 13 ? '#e8452b' : y > 9 ? '#e8c22b' : '#29d14a'; vc.fillRect(i * 4, 17 - y, 3, 1); }
    }
    vraf = !song.paused || lv.some((v) => v > 0.02) ? requestAnimationFrame(drawViz) : 0;
  }
  song.addEventListener('play', () => { if (!vraf) vraf = requestAnimationFrame(drawViz); });
  drawViz(0);

  /* ---------------- the switches */
  const bar = mk('div', 'xmas-bar');
  const bSnow = mk('button'); const bMusic = mk('button');
  bSnow.type = bMusic.type = 'button';
  bar.append(bSnow, bMusic);
  // credit line above the player (GIGA_JT's referral link, said so in the text)
  const credit = mk('a', 'amp-credit', 'music made with the slopcannon');
  credit.href = 'https://slop.cc/?ref=nue4uryk'; credit.target = '_blank'; credit.rel = 'noopener sponsored';
  credit.append(mk('small', null, ' (my referral link)'));
  credit.title = "GIGA_JT's referral link to slop.cc";
  dock.append(credit, amp, bar);
  document.body.append(dock);
  function paint() {
    bSnow.textContent = snowOn ? '❄ snow: on' : '❄ snow: off';
    bMusic.textContent = !musicOn ? '♪ music: off' : !song.paused ? '♪ music: on' : waiting ? '♪ tap anywhere to play' : '♪ music: on';
    bSnow.setAttribute('aria-pressed', String(snowOn));
    bMusic.setAttribute('aria-pressed', String(musicOn));
    state.textContent = !song.paused ? '▶' : song.currentTime > 0 ? '❚❚' : '■';
    amp.classList.toggle('playing', !song.paused);
    tick();
  }
  bSnow.addEventListener('click', () => { snowOn = !snowOn; set(KEY_SNOW, snowOn ? 'on' : 'off'); snowOn ? play() : stop(); paint(); });
  bMusic.addEventListener('click', (e) => {
    e.stopPropagation();
    if (justKicked) { justKicked = false; paint(); return; }
    setMusic(!musicOn);
  });
  paint();
  play();
  startMusic();
}
