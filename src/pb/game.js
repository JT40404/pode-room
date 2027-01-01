// pode powerbomb: pode's living room, hungry guys, a glass table, and the controls that hold it all together.
import { SONGS } from './songs.js';
import { createScores } from './scores.js';
import { createMoves, learnOn, setLearn } from './moves.js';
import { fetchLook, CANON_LOOK } from '../podelook.js';
import * as THREE from 'three';
import { createGame, ARENA, JUMP_CHARGE, PACE, tableLevel, techniqueName } from './physics.js';
import { createSpace } from './space.js';
import { createTilt } from './tilt.js';
import { createControls } from './controls.js';
import { makeSfx } from './sfx.js';
import { buildRoom, buildPodeToon, buildEnemy, buildTable, makeFx, buildHypercube, buildSpaceLook, buildMarsLook, buildJupiterLook, buildUranusLook, buildWarp } from './look.js';

import { createArenaMode } from './arena.js';
import { createSiegeMode } from './siege.js';
import { DEFAULTS, cleanLevel, THEMES } from '../../api/_levelkit.js';
import { createBean, SKILLS, ROUNDS, isFinale, maxHearts, spaceTune, openSkills, plusOf, roundLabel } from './beans.js';

const $ = (id) => document.getElementById(id);
const stage = $('pbStage');
const hud = { score: $('pbScore'), mult: $('pbMult'), hearts: $('pbHearts'), wave: $('pbWave'), meter: $('pbMeter'), pops: $('pbPops'), flash: $('pbFlash'), start: $('pbStart'), over: $('pbOver'), overText: $('pbOverText'), best: $('pbBest'), mute: $('pbMute'), power: $('pbPower'), live: $('pbLive'), launch: $('pbLaunch'), boss: $('pbBoss') };

// ---------- renderer ----------
// browsers without 3D graphics get a friendly note instead of a broken stage
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07050f); // deep space above the open room
scene.fog = new THREE.Fog(0x07050f, 18, 34);
const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 120);
scene.add(new THREE.HemisphereLight(0xfff2dc, 0x3a2a1a, 1.1));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
sun.position.set(2, 8, 6); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 6, bottom: -2, near: 1, far: 20 });
scene.add(sun); scene.add(sun.target);
buildRoom(scene, ARENA);
const hyper = buildHypercube(scene, { x: -0.4, y: 10.5, z: -12, size: 1.35 });
// space: the bullet-hell stage happens up here, by the hypercube
const SPACE_ORIGIN = new THREE.Vector3(0, 26, 0);
const spaceLook = buildSpaceLook(scene, SPACE_ORIGIN);
const marsLook = buildMarsLook(scene, SPACE_ORIGIN);
const jupiterLook = buildJupiterLook(scene, SPACE_ORIGIN);
const uranusLook = buildUranusLook(scene, SPACE_ORIGIN);
// between levels pode gets sucked into the hypercube and shot down a wormhole to the next place
const WARP_ORIGIN = new THREE.Vector3(0, 90, 0);
const warpLook = buildWarp(scene, WARP_ORIGIN);
// the trips up go round in fours: the hypercube, Mars (round 2), Jupiter (round 3), Uranus (round 4), then back to the hypercube
export const STAGES = ['hyper', 'mars', 'jupiter', 'uranus'];
const stageFor = (cycle) => STAGES[cycle % STAGES.length];
const PLANETS = { mars: { look: marsLook, bg: 0x2a0f10, fog: 0xd08850, near: 22, far: 80 }, jupiter: { look: jupiterLook, bg: 0x140c12, fog: 0xd8b08a, near: 26, far: 95 }, uranus: { look: uranusLook, bg: 0x03080e, fog: 0x5a9aa2, near: 26, far: 95 } };
const SPACE_SKY = { bg: scene.background.clone(), fog: scene.fog.color.clone(), near: scene.fog.near, far: scene.fog.far };
let planetOn = null;
function setPlanet(name) {
  if (planetOn === name) return;
  for (const [k, p] of Object.entries(PLANETS)) p.look.root.visible = k === name;
  planetOn = name;
  const p = PLANETS[name];
  if (p) { scene.background.set(p.bg); scene.fog.color.set(p.fog); scene.fog.near = p.near; scene.fog.far = p.far; }
  else { scene.background.copy(SPACE_SKY.bg); scene.fog.color.copy(SPACE_SKY.fog); scene.fog.near = SPACE_SKY.near; scene.fog.far = SPACE_SKY.far; }
}
const setMars = (on) => setPlanet(on ? 'mars' : null);
const fx = makeFx(scene);

function resize() {
  const w = stage.clientWidth;
  // wide screens get 16:9; phones get a taller stage so the buttons have room
  const h = w < 700 ? Math.round(Math.min(window.innerHeight * 0.74, w * 1.3)) : Math.round(w * 9 / 16);
  stage.style.height = h + 'px';
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
  camera.aspect = w / h;
  // keep about the same width of room in view whatever the shape of the screen
  camera.fov = camera.aspect >= 1.5 ? 40 : camera.aspect >= 1 ? 48 : 56;
  camera.updateProjectionMatrix();
  mode?.resize(camera.aspect);
}
let modeId = ''; let mode = null; // the 3D level or the top-down level, while one is on
window.addEventListener('resize', resize);
resize();

// ---------- sound, all made on the spot ----------
let ac = null, master = null, muted = false;
try { muted = localStorage.getItem('pbMute') === '1'; } catch {}
function audio() {
  if (!ac) {
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ac.destination); } catch { return null; }
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
// the sound effects themselves live in sfx.js (layered, so they don't sound like default beeps)
const sfx = makeSfx(() => audio(), () => master);
// the high score table: three letters, like an arcade cabinet
const bean = createBean({ box: $('pbBean'), sfx: { nuke: () => { sfx.nuke(); sfx.pode(); }, trick: (n) => sfx.trick(n), whiff: () => sfx.whiff(), wave: () => sfx.wave() }, flash: (c, ms) => flash(c, ms) });
const scores = createScores({ stage, sfx: { whiff: () => sfx.whiff(), shatter: () => sfx.shatter() } });
// pode learns how his robot body needs to move from how he moves here (anonymous; players can switch it off)
const moves = createMoves();
// his shape, shared with his room and his robopode CAD model (the approved design, once it loads)
let podeLook = CANON_LOOK;
// the game lab's tuning: knobs pode proposed and the keeper approved (bounded on the server; defaults if it can't load)
const TUNE = { qteWindow: 0.85, perfectWindow: 0.45, comboWindow: 2.6, spaceWaves: 0, spaceDifficulty: 1 };
fetch('/api/gamelab?tune=1').then((r) => (r.ok ? r.json() : null)).then((t) => { if (t) for (const k of Object.keys(TUNE)) if (Number.isFinite(t[k])) TUNE[k] = t[k]; }).catch(() => {});
fetchLook().then((l) => { podeLook = l; });
// ---------- music: "Glass Table Odyssey" loops in the living room, "Cosmic Table Annihilation" takes over up in space ----------
const music = (() => {
  const T = { title: { url: '/audio/pb-title.mp3', loopEnd: 147.6 }, room: { url: '/audio/pb-room.mp3', loopEnd: 29.05 }, space: { url: '/audio/pb-space.mp3', loopEnd: 82.65 }, mars: { url: '/audio/pb-mars.mp3', loopEnd: 149.5 }, uranus: { url: '/audio/pb-uranus.mp3', loopEnd: 163.5 }, jupiter: { url: '/audio/pb-jupiter.mp3', loopEnd: 162.4 } };
  let an = null, bins = null;
  let want = null; const lost = new Set(); // songs that didn't load: that level plays its old one
  // every level has its own song (src/pb/songs.js). only the one being played is kept in memory; the rest are let go
  function level(id) {
    const q = SONGS[id], k = `level:${id}`; if (!q || lost.has(k)) return null;
    if (!T[k]) { for (const o of Object.keys(T)) if (o.startsWith('level:') && o !== want) { const t = T[o]; try { t.src?.stop(); } catch {} t.src?.disconnect(); t.gain?.disconnect(); delete T[o]; } T[k] = { url: `/audio/levels/${id}.mp3`, loopStart: q[0], loopEnd: q[1] }; }
    return k;
  }
  function load(a, k) {
    const t = T[k];
    if (t.buf || t.loading) return; t.loading = true;
    fetch(t.url).then((r) => { if (!r.ok) throw new Error('no song'); return r.arrayBuffer(); }).then((d) => new Promise((ok, no) => a.decodeAudioData(d, ok, no)))
      .then((b) => { if (T[k] !== t) return; t.buf = b; if (want === k) { start(a, k); fade(a, k, 1); } }).catch(() => { t.loading = false; if (k.startsWith('level:')) lost.add(k); });
  }
  function start(a, k) {
    const t = T[k];
    if (!t.buf) return;
    if (t.src) { try { t.src.stop(); } catch {} t.src.disconnect(); }
    if (!t.gain) {
      t.gain = a.createGain(); t.gain.gain.value = 0;
      if (k === 'title') { an = a.createAnalyser(); an.fftSize = 512; an.smoothingTimeConstant = 0.5; bins = new Uint8Array(an.frequencyBinCount); t.gain.connect(an); an.connect(master); }
      else t.gain.connect(master);
    }
    t.src = a.createBufferSource(); t.src.buffer = t.buf; t.src.loop = true; t.src.loopStart = t.loopStart || 0; t.src.loopEnd = Math.min(t.buf.duration, t.loopEnd);
    t.src.connect(t.gain); t.src.start();
  }
  function fade(a, k, to) {
    const g = T[k].gain; if (!g) return;
    const n = a.currentTime; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(g.gain.value, n); g.gain.linearRampToValueAtTime(to * 0.55, n + (to ? 0.8 : 0.6));
  }
  return {
    level,
    // how hard the title song's low end is hitting right now, 0..1 (the title screen pulses with it)
    bass() { if (!an || want !== 'title') return 0; an.getByteFrequencyData(bins); let v = 0; for (let i = 1; i < 7; i++) v += bins[i]; return v / (6 * 255); },
    loud: (k = 'room') => (T[k].gain ? T[k].gain.gain.value : 0), playing: (k = 'room') => !!T[k].src,
    restart() { if (!ac) return; load(ac, 'room'); load(ac, 'space'); load(ac, 'mars'); load(ac, 'jupiter'); load(ac, 'uranus'); if (T.room.buf) start(ac, 'room'); },
    preload() { if (ac) load(ac, 'title'); },
    // which: 'room', 'space' or null. the room song keeps its place while he's away; the space song starts from the top each launch
    want(which) {
      if (which === want || !ac) return;
      const prev = want; want = which;
      if (prev) fade(ac, prev, 0);
      if (!which) return;
      load(ac, which);
      if (!T[which].buf) return;
      if (which === 'space' || which === 'mars' || which === 'jupiter' || which === 'uranus' || which.startsWith('level:') || !T[which].src) start(ac, which);
      if (which === 'room' && prev === 'title') start(ac, 'room'); // a fresh game starts the room song from the top
      fade(ac, which, 1);
    },
  };
})();
hud.mute.textContent = muted ? 'sound: off' : 'sound: on';
hud.mute.addEventListener('click', () => {
  muted = !muted; hud.mute.textContent = muted ? 'sound: off' : 'sound: on';
  try { localStorage.setItem('pbMute', muted ? '1' : '0'); } catch {}
  if (master) master.gain.value = muted ? 0 : 0.5;
  const ts = document.getElementById('pbtSound'); if (ts) ts.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
});

// ---------- pop-up text, SSX style ----------
function pop(text, cls = '', life = 1600) {
  const d = document.createElement('div'); d.className = 'pb-pop ' + cls; d.textContent = text;
  hud.pops.appendChild(d);
  while (hud.pops.children.length > 6) hud.pops.firstChild.remove();
  setTimeout(() => d.remove(), life);
}
function flash(color = '#fff', ms = 700) {
  hud.flash.style.transition = 'none'; hud.flash.style.background = color; hud.flash.style.opacity = '1';
  requestAnimationFrame(() => { hud.flash.style.transition = `opacity ${ms}ms ease-out`; hud.flash.style.opacity = '0'; });
}

// ---------- game state ----------
let game, podeMesh, tableLook, enemyLooks, shardMeshes, running = false, best = 0;
// a stage cleared without being hit gives back one heart (up to the full three). a stage is the room stretch up to a
// launch, or one trip up (the hypercube, Mars, Jupiter, Uranus)
let cleanStage = true;
let practice = false; // jumped straight to the good bean from a test link: nothing goes on the high score table
const topHearts = () => maxHearts(game?.state?.perks); // three, plus the good bean's BIG HEART
function stageCleared() {
  const S = game.state, clean = cleanStage;
  cleanStage = true;
  if (!clean) return;
  if (S.hearts < topHearts()) { S.hearts++; pop('NO HITS: +1 ♥', 'trick', 2400); sfx.pode?.(); } else pop('NO HITS', 'small', 1800);
  renderHud();
}
// pause: the button, P or esc, or start on a controller. the game, its clock and the sound all stop
let paused = false, pausedAt = 0, pausedTotal = 0;
function setPaused(on) {
  if (!running || on === paused || scores.active) return;
  paused = on;
  const card = $('pbPaused');
  if (on) {
    pausedAt = performance.now();
    for (const k in keys) keys[k] = 0; for (const n in latch) latch[n] = 0;
    try { if (ac && ac.state === 'running') ac.suspend(); } catch {}
  } else {
    const d = performance.now() - pausedAt;
    pausedTotal += d;
    if (launchAt) launchAt += d;
    last = performance.now();
    try { if (ac && ac.state === 'suspended') ac.resume(); } catch {}
  }
  if (card) card.hidden = !on;
  stage.classList.toggle('paused', on);
  const b = $('pbPauseBtn'); if (b) { b.textContent = on ? '▶' : '❚❚'; b.setAttribute('aria-label', on ? 'resume' : 'pause'); }
}
try { best = +localStorage.getItem('pbBest') || 0; } catch {}
hud.best.textContent = best ? `best: ${best.toLocaleString()}` : '';

function onEvent(t, d) {
  if (window.__pbLog) window.__pbLog.push([t, d || {}]); // only when a recorder asks for it (the promo video)
  moves.event(t, d);
  const S = game ? game.state : null;
  switch (t) {
    case 'jump': sfx.jump(); podeMesh?.jelly?.kick(d.full ? -2.6 : -1.6); if (d.full) { pop('FULL POWER', 'small'); sfx.trick(3); } break;
    case 'grab': sfx.grab(); pop('GRABBED', 'small'); podeMesh?.jelly?.kick(1.2); break;
    case 'whiff': sfx.whiff(); break;
    case 'hopOff': sfx.jump(); podeMesh?.jelly?.kick(-1.4); break; // he was caught on the glass table and hops clear
    case 'release': break;
    case 'throw': sfx.whiff(); sfx.jump(); podeMesh?.jelly?.kick(d.mode === 'fling' ? -2.2 : 1.8); pop(d.mode === 'fling' ? 'FLUNG!' : 'THROWN!', 'small'); break;
    case 'trick': sfx.trick(Math.round(d.mult)); pop(`${d.name}  +${d.pts.toLocaleString()}`, 'trick'); if (d.count > 1) pop(`${d.count}x COMBO`, 'big', 1600); break;
    case 'grabTrick': sfx.whiff(); podeMesh?.jelly?.kick(-0.8); break;
    case 'bail': sfx.bail(); pop(d.lost > 1 ? `BAILED  x${d.lost} lost` : 'BAILED', 'bad'); break;
    case 'podemode': sfx.pode(); pop('P O D E   M O D E', 'mode', 2600); break;
    case 'podemodeEnd': pop('pode mode over', 'small'); break;
    case 'crack': sfx.crack(); if (tableLook && game) tableLook.drawCracks(tableLook.sectors[d.i], (d.hp / game.sectorMaxNow()) * 100); break;
    case 'sectorBreak': sfx.shatter(); if (tableLook) { tableLook.sectors[d.i].mesh.visible = false; fx.sparkle(game.sectorX(d.i), ARENA.tableH, 30); } break;
    case 'table': if (tableLook) { for (const s of tableLook.sectors) { s.mesh.visible = true; tableLook.drawCracks(s, 100); } if (game) tableLook.setTint(tableLevel(game.state.cycle).tint); } if (game && !game.state.space) pop('fresh glass delivered', 'small'); break;
    case 'launchReady': if (!space) { launchAt = performance.now() + (nukeCam ? 4800 : 1700); pop('LAUNCH READY', 'mode', 1800); } break; // after a nuke, let its camera move finish first
    case 'tableGone': pop('the table is gone. new one coming', 'small', 2400); break;
    case 'powerbomb': pad.rumble(0.8, 260); sfx.thud(1.2); jiggleAll(4.6); flash('rgba(255,255,255,0.6)', 400); pop(`${(d.technique || 'powerbomb').toUpperCase()}!  +${d.pts.toLocaleString()}`, 'big', 2200); if (d.mult > 1) pop(`x${d.mult} multiplier`, 'trick'); break;
    case 'nuke': // the camera pushes in on the slam with time almost stopped, pulls back out wide, and only then does it go off
      sfx.thud(1.4); pad.rumble(0.6, 200);
      nukeCam = { t: 0, x: d.x ?? ARENA.tableX, boom: () => { pad.rumble(1, 900); sfx.nuke(); jiggleAll(7); flash('#fff', 1800); fx.nuke(d.x); pop(`NUCLEAR ${(d.technique || 'powerbomb').toUpperCase()}`, 'nuke', 3600); pop(`+${d.pts.toLocaleString()}`, 'big', 3000); } };
      break;
    case 'bonk': { pad.rumble(0.4, 140); const w = ['BONK!', 'DOUBLE BONK!', 'TRIPLE BONK!', 'QUAD BONK!']; sfx.thud(0.9); if (S) S.shake = Math.max(S.shake || 0, 0.25); jiggleAll(2); pop(`${w[d.n - 1] || `x${d.n} BONK CHAIN!`}  +${d.pts}`, d.n >= 2 ? 'big' : 'small'); fx.puff(d.x, Math.max(0.3, d.y)); break; }
    case 'ko': if (d.how === 'slam') { sfx.thud(0.8); pop(`slammed  +${d.pts}`, 'small'); } if (d.how === 'blast') pop(`caught in the blast  +${d.pts}`, 'small'); fx.puff(d.x, 0.3); break;
    case 'beanSkin': sfx.crack(); podeMesh?.jelly?.kick(1.6, 1); flash('rgba(255,214,90,0.45)', 450); pop('BEAN SKIN: no damage', 'trick', 1500); break;
    case 'chomp': cleanStage = false; pad.rumble(0.5, 180); sfx.chomp(); podeMesh?.jelly?.kick(2.4, 1); flash('rgba(200,0,0,0.35)', 500); pop('CHOMP', 'bad'); break;
    case 'getup': fx.puff(game.pode.torso.position.x, 0.2, 0xd8cbb0, 6); break;
    case 'wave': sfx.wave(); if (d.wave > 1) pop('wave cleared', 'trick', 1300); pop(`wave ${d.wave}`, 'wave', 2000); break;
    case 'spawn': break;
    case 'gameover': endGame(d); break;
    default: break;
  }
  if (S && d && d.mult !== undefined) renderHud();
}

// everybody in the room jiggles from a big hit
function jiggleAll(amt) {
  podeMesh?.jelly?.kick(amt * 0.7, Math.random() < 0.5 ? -1 : 1);
  if (enemyLooks) for (const l of enemyLooks.values()) l.jelly.kick(amt, Math.random() < 0.5 ? -1 : 1);
}
function clearScene() {
  endMode();
  if (!podeMesh) return;
  space = null; launchAt = 0; spaceLook.clear(); spaceLook.root.visible = false; hud.boss.hidden = true; setMars(false);
  podeMesh.dispose();
  for (const l of enemyLooks.values()) l.dispose();
  for (const m of shardMeshes.values()) scene.remove(m);
  scene.remove(tableLook.group);
}
const play = () => (location.hash === '#goodbean' ? toFinale() : newGame());
function newGame() {
  controls.reset();
  nukeCam = null; slowMo = { t: 0, scale: 1 };
  warp = null; warpLook.root.visible = false; hyper.group.rotation.z = 0; qteShow(''); warpPenalty = 0;
  clearScene(); bean.hide(); stage.classList.remove('beaning'); practice = false;
  game = null;
  game = createGame({ onEvent }); drawBeans();
  podeMesh = buildPodeToon(scene, podeLook);
  tableLook = buildTable(scene, ARENA, game.sectorX, game.SW);
  enemyLooks = new Map(); shardMeshes = new Map();
  hud.over.hidden = true; hud.start.hidden = true; $('pbLevels').hidden = true; $('pbCleared').hidden = true; free = null;
  // the play button must not keep focus, or letting go of space would press it again
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  running = true; stage.classList.add('playing'); cleanStage = true; pausedTotal = 0; paused = false; stage.classList.remove('paused'); if ($('pbPaused')) $('pbPaused').hidden = true;
  moves.start();
  scores.start(); // a ticket for this game, so its score can go on the high score table
  music.restart();
  game.startWave();
  renderHud();
}
function endGame(d) {
  running = false; stage.classList.remove('playing'); paused = false; stage.classList.remove('paused'); if ($('pbPaused')) $('pbPaused').hidden = true;
  if (!practice) moves.send(moves.finish({ score: d.score, cycle: game?.state?.cycle || 0, wave: game?.state?.wave || 0, how: d.space ? 'shredded' : 'eaten', paused: pausedTotal / 1000 }));
  if (!practice && d.score > best) { best = d.score; try { localStorage.setItem('pbBest', String(best)); } catch {} }
  hud.best.textContent = `best: ${best.toLocaleString()}`;
  hud.overText.textContent = `${d.text || (d.space ? 'pode got shredded in space' : 'pode got eaten')}. score ${d.score.toLocaleString()} · ${d.powerbombs} powerbomb${d.powerbombs === 1 ? '' : 's'}${d.nukes ? ` · ${d.nukes} nuclear` : ''}`;
  // a top-ten score gets the initials screen first, then the card shows the table
  const S = game.state;
  setTimeout(async () => {
    if (!practice) await scores.gameOver({ ...d, wave: S.wave, cycle: S.cycle });
    $('pbOverTable').innerHTML = scores.tableHtml();
    hud.over.hidden = false;
    title.refreshBest();
  }, 900);
}

let lastHud = '';
function renderHud() {
  if (!game) return;
  const S = game.state;
  if (mode) { modeHud(); return; }
  // the jump power meter fills while space is held; full power glows
  // (in space the same meter shows the super sling wind-up)
  const sling = space && space.state.windT > 0;
  const pc = sling ? space.state.wind : Math.min(1, S.charge / JUMP_CHARGE);
  hud.power.hidden = !(pc > 0.02 && (sling || (!space && !S.air)));
  if (!hud.power.hidden) {
    hud.power.firstElementChild.style.width = `${Math.round(pc * 100)}%`; hud.power.classList.toggle('full', pc >= 0.99);
    const lab = sling ? 'SUPER SLING' : 'POWER'; if (hud.power.lastElementChild.textContent !== lab) hud.power.lastElementChild.textContent = lab;
  }
  if (hud.live.textContent !== S.liveText) { hud.live.textContent = S.liveText; hud.live.hidden = !S.liveText; }
  hud.launch.firstElementChild.style.width = `${Math.round((space ? 1 : S.launch) * 100)}%`;
  hud.launch.classList.toggle('full', S.launch >= 1 || !!space);
  if (space && space.state.boss) hud.boss.firstElementChild.nextElementSibling.style.width = `${Math.max(0, space.state.boss.hp / space.state.boss.max) * 100}%`;
  const sw = space ? (space.state.phase === 'boss' ? 'BOSS' : `space ${space.state.wave}/${space.state.waves.length}`) : '';
  const sc = space ? space.state : null;
  const key = [S.score + (sc ? sc.score : 0), S.mult, S.hearts, S.wave, sw, Math.floor(S.meter / 100), S.podeMode > 0, S.cycle, sc ? `${sc.combo}x${sc.cmult}` : ''].join('|');
  if (key === lastHud) return; lastHud = key;
  hud.score.textContent = (S.score + (space ? space.state.score : 0)).toLocaleString();
  if (sc) { hud.mult.textContent = `x${sc.cmult}${sc.combo ? ` · ${sc.combo} hit${sc.combo === 1 ? '' : 's'}` : ''}`; hud.mult.className = 'pb-mult' + (sc.cmult >= 2 ? ' hot' : ''); }
  else { hud.mult.textContent = `x${S.mult}${S.podeMode > 0 ? ' x2' : ''}`; hud.mult.className = 'pb-mult' + (S.mult >= 3 ? ' hot' : '') + (S.podeMode > 0 ? ' mode' : ''); }
  hud.hearts.textContent = '●'.repeat(Math.max(0, S.hearts)) + '○'.repeat(Math.max(0, topHearts() - S.hearts));
  hud.wave.textContent = sw || `wave ${S.wave}${S.cycle ? ` · ${roundLabel(S.cycle)}` : ''}`;
  const lit = S.podeMode > 0 ? 4 : Math.min(4, Math.floor(S.meter / 500));
  hud.meter.innerHTML = '';
  'PODE'.split('').forEach((ch, i) => { const s = document.createElement('span'); s.textContent = ch; if (i < lit) s.className = 'on'; hud.meter.appendChild(s); });
}

// ---------- controls ----------
// just four things to press: move (A D / ← →), JUMP (space / W / ↑), GRAB (E or J) and TRICK (K or L). S / ↓ is down.
// what GRAB and TRICK do depends on what's going on (see controls.js)
const keys = { left: 0, right: 0, up: 0, down: 0, jump: 0, action: 0, trick: 0, fwd: 0, space: 0 }; // fwd and space tell W / ↑ from the space bar, for the levels where up means forward
const controls = createControls();
// a quick tap can start and end between two frames: a press is latched so the game always sees it for one frame
const latch = {};
const KEYMAP = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyS: 'down', ArrowDown: 'down', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', KeyE: 'action', KeyJ: 'action', KeyK: 'trick', KeyL: 'trick' };
window.addEventListener('keydown', (e) => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  // the initials screen and the high score table take every key while they're up
  if (picker.open) { if (inView() && !e.repeat) picker.key(e); return; }
  if (bean.open && !paused) { if (inView() && !e.ctrlKey && !e.metaKey && !e.altKey) { audio(); if (!e.repeat) bean.key(e); else if (/^(Space|Arrow)/.test(e.code)) e.preventDefault(); } return; }
  if (scores.active) { if (inView() && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); if (!e.repeat) scores.key(e); } return; }
  if (running && (e.code === 'KeyP' || e.code === 'Escape' || (paused && e.code === 'Enter'))) { if (inView()) { e.preventDefault(); if (!e.repeat) setPaused(!paused); } return; }
  if (paused) return;
  const k = KEYMAP[e.code];
  if (k || e.code === 'Enter') {
    if (!inView()) return;
    e.preventDefault();
    audio();
    if (!hud.start.hidden && !running) { title.key(e); return; }
    if (!running && (e.code === 'Enter' || e.code === 'Space')) { if (!hud.start.hidden || !hud.over.hidden) { newGame(); return; } }
    if (k) { keys[k] = 1; latch[k] = 1; const x = e.code === 'Space' ? 'space' : e.code === 'KeyW' || e.code === 'ArrowUp' ? 'fwd' : null; if (x) { keys[x] = 1; latch[x] = 1; } }
  }
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (k) { keys[k] = 0; if (e.code === 'Space') keys.space = 0; if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.fwd = 0; if (inView()) e.preventDefault(); }
});
// tilt to move, on phones: leaning the phone does what ◀ ▶ do (see tilt.js). off until it's switched on, then remembered
const tilt = createTilt({
  onChange: () => showTilt(),
  onFail: (why) => { showTilt(); // said on the button too: the menu covers the pop-ups
    for (const b of tiltBtns) b.textContent = why === 'denied' ? 'MOTION BLOCKED BY THE PHONE' : 'NO TILT SENSOR FOUND';
    setTimeout(showTilt, 3500); if (running && !paused) pop(why === 'denied' ? 'motion is blocked: using the arrows' : 'no tilt sensor found: using the arrows', 'bad', 3000); },
});
const leanDot = document.querySelector('#pbLean i');
const tiltBtns = [...document.querySelectorAll('[data-tilt]')];
if (!tilt.supported) for (const b of tiltBtns) b.remove();
function showTilt() {
  for (const b of tiltBtns) b.textContent = `${b.classList.contains('pbt-item') ? 'TILT TO MOVE' : 'tilt to move'}: ${tilt.wanted ? (b.classList.contains('pbt-item') ? 'ON' : 'on') : (b.classList.contains('pbt-item') ? 'OFF' : 'off')}`;
  stage.classList.toggle('tilting', tilt.on);
}
/** from a tap: wake the sensor if tilt is on, and take how the phone is held now as straight */
const wakeTilt = () => { if (tilt.wanted) tilt.start().then(() => tilt.level()); };
$('pbPausedTilt')?.addEventListener('click', (e) => { e.currentTarget.blur(); tilt.toggle(); });
showTilt();
window.addEventListener('blur', () => { for (const k in keys) keys[k] = 0; });
function inView() { const r = stage.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; }
$('pbPlay').addEventListener('click', () => { audio(); wakeTilt(); play(); });
$('pbAgain').addEventListener('click', () => { audio(); wakeTilt(); newGame(); });
$('pbPauseBtn')?.addEventListener('click', (e) => { e.currentTarget.blur(); setPaused(!paused); });
$('pbResume')?.addEventListener('click', (e) => { e.currentTarget.blur(); wakeTilt(); setPaused(false); });
$('pbQuit')?.addEventListener('click', () => {
  setPaused(false); running = false; stage.classList.remove('playing'); endMode();
  if (!practice) moves.send(moves.finish({ score: (game?.state?.score || 0) + (space ? space.state.score : 0), cycle: game?.state?.cycle || 0, wave: game?.state?.wave || 0, how: 'quit', paused: pausedTotal / 1000 }));
  bean.hide(); stage.classList.remove('beaning'); space = null; launchAt = 0; spaceLook.clear(); spaceLook.root.visible = false; hud.boss.hidden = true; setPlanet(null);
  warp = null; warpLook.root.visible = false; hyper.group.rotation.z = 0;
  title.show();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && running) setPaused(true); });
{
  const lb = $('pbLearn');
  const show = () => { if (lb) lb.textContent = `pode learns from your moves: ${learnOn() ? 'on' : 'off'}`; };
  if (lb) lb.addEventListener('click', () => { setLearn(!learnOn()); show(); });
  show();
}
// touch buttons
for (const b of document.querySelectorAll('[data-key]')) {
  const k = b.dataset.key;
  const down = (e) => { e.preventDefault(); audio(); keys[k] = 1; latch[k] = 1; b.classList.add('on'); };
  const up = (e) => { e.preventDefault(); keys[k] = 0; b.classList.remove('on'); };
  b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
}

// ---------- drawing the physics ----------
const camPos = new THREE.Vector3(0, 2.6, 9.5), camLook = new THREE.Vector3(0, 1.3, 0);
function place(mesh, body, z = 0) {
  mesh.position.set(body.position.x, body.position.y, z);
  mesh.rotation.set(0, 0, game.angleOf(body));
}
function sync(dt) {
  const P = game.pode, S = game.state;
  podeMesh.update(P, game.angleOf, S.lastStep || 1, dt, !!space || !!warp || bean.open);
  podeMesh.setTwist?.(S.twist, P.torso.position.x, P.torso.position.y);
  // the hungry guys
  const alive = new Set();
  for (const en of game.enemies) {
    alive.add(en.id);
    let look = enemyLooks.get(en.id);
    if (!look) { look = buildEnemy(scene, en); enemyLooks.set(en.id, look); }
    place(look.torso, en.torso); place(look.head, en.head);
    look.wobble(dt, en); look.head.rotation.z += look.jelly.r * 0.5;
    place(look.legs[0], en.legL, look.legs[0].userData.z); place(look.legs[1], en.legR, look.legs[1].userData.z);
    const open = en.ko ? 0.2 : Math.min(1, 0.3 + en.chomp * 1.6 + (en.grabbed ? 0.6 : 0) + Math.max(0, Math.sin(S.time * 9 + en.phase)) * 0.15);
    look.mouth.scale.set(1, 0.6 + open * 1.6, 1);
    for (const e of look.eyes) { e.w.visible = e.p.visible = !en.ko; e.x1.visible = e.x2.visible = en.ko; }
    if (en.ko) { const f = Math.max(0, 1 - Math.max(0, S.time - en.koAt - (PACE.koLinger - 1.1)) / 1.0); for (const m of look.mats) m.opacity = f; look.fade(f); }
  }
  for (const [id, look] of enemyLooks) if (!alive.has(id)) { look.dispose(); enemyLooks.delete(id); }
  // glass shards
  const live = new Set();
  for (const s of game.table.shards) {
    live.add(s.body.id);
    let m = shardMeshes.get(s.body.id);
    if (!m) { m = fx.shardMesh(s.body); shardMeshes.set(s.body.id, m); }
    m.position.copy(s.body.position); m.quaternion.copy(s.body.quaternion);
  }
  for (const [id, m] of shardMeshes) if (!live.has(id)) { scene.remove(m); shardMeshes.delete(id); }
  // in space the camera frames the whole arena
  if (space) {
    const Sp = space.state, O = SPACE_ORIGIN, k = 1 - Math.exp(-dt * (Sp.phase === 'intro' ? 2.5 : 4));
    camPos.x += (O.x + Sp.pode.x * 0.1 - camPos.x) * k; camPos.y += (O.y + Sp.pode.y * 0.08 - camPos.y) * k; camPos.z += (14.5 - camPos.z) * k;
    camLook.x += (O.x + Sp.pode.x * 0.1 - camLook.x) * k; camLook.y += (O.y - camLook.y) * k;
    camera.position.copy(camPos);
    if (spaceShake > 0) { spaceShake = Math.max(0, spaceShake - dt); const a = spaceShake * 0.6; camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a; }
    camera.lookAt(camLook.x, camLook.y, 0);
    return;
  }
  // the camera frames the action: pode, the guys closing in on him, and the glass table when it matters
  // (he's carrying someone, or he's near it), zooming in when it's just pode and a guy and out when it's busy
  const px = P.torso.position.x, py = P.torso.position.y;
  let lo = px - 1.3, hi = px + 1.3;
  const near = game.enemies.filter((e) => !e.ko && !e.grabbed && Math.abs(e.torso.position.x - px) < 6.5)
    .sort((a, b) => Math.abs(a.torso.position.x - px) - Math.abs(b.torso.position.x - px)).slice(0, 2);
  for (const e of near) { lo = Math.min(lo, e.torso.position.x - 0.9); hi = Math.max(hi, e.torso.position.x + 0.9); }
  const tableMatters = !game.table.gone && (P.held || Math.abs(ARENA.tableX - px) < 5);
  if (tableMatters) { lo = Math.min(lo, ARENA.tableX - ARENA.tableW - 0.5); hi = Math.max(hi, ARENA.tableX + ARENA.tableW + 0.5); }
  lo -= Math.max(-0.6, Math.min(0.6, -P.torso.velocity.x * 0.25)); hi += Math.max(-0.6, Math.min(0.6, P.torso.velocity.x * 0.25)); // look a little ahead
  // tall phone screens get in closer (the room is narrow on them) and keep the action up above the touch buttons
  const tall = camera.aspect < 1;
  const halfW = Math.max(tall ? 2.2 : 3.0, (hi - lo) / 2 + (tall ? 0.3 : 0.6));
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect;
  // a steady mid-range shot: it eases a little wider when the action's spread out, but never punches in close
  let dist = Math.min(tall ? 8.8 : 10.6, Math.max(tall ? 6.6 : 8.2, halfW / tanH));
  let cx = Math.max(ARENA.left + halfW * 0.55, Math.min(ARENA.right - halfW * 0.5, (lo + hi) / 2));
  let fast = false, lookUp = 0;
  if (nukeCam) {
    const n = nukeCam; n.t += dt; fast = true;
    const ez = (u) => u * u * (3 - 2 * u);
    if (n.t < NUKE_CAM.in) { const u = ez(n.t / NUKE_CAM.in); dist = dist + (NUKE_CAM.close - dist) * u; cx += (n.x - cx) * u; slowMo = { t: 0.1, scale: 0.07 }; }
    else if (n.t < NUKE_CAM.out) { const u = ez((n.t - NUKE_CAM.in) / (NUKE_CAM.out - NUKE_CAM.in)); dist = NUKE_CAM.close + (NUKE_CAM.wide - NUKE_CAM.close) * u; cx = n.x + (cx - n.x) * u * 0.5; slowMo = { t: 0.1, scale: 0.12 }; }
    else {
      if (n.boom) { n.boom(); n.boom = null; slowMo = { t: 0, scale: 1 }; }
      const u = n.t < NUKE_CAM.hold ? 0 : ez(Math.min(1, (n.t - NUKE_CAM.hold) / (NUKE_CAM.back - NUKE_CAM.hold)));
      dist = NUKE_CAM.wide + (dist - NUKE_CAM.wide) * u; cx = n.x * (1 - u) * 0.5 + cx * (0.5 + u * 0.5);
      lookUp = 2.2 * (1 - u); // tilt up so the whole mushroom cloud is in the shot
      fast = n.t < NUKE_CAM.hold;
      if (n.t >= NUKE_CAM.back) nukeCam = null;
    }
  }
  const k = 1 - Math.exp(-dt * (fast ? 9 : 2.6)), kz = 1 - Math.exp(-dt * (fast ? 9 : 1.8));
  camPos.x += (cx - camPos.x) * k; camLook.x += (cx - camLook.x) * k;
  // big jumps go way up: the camera rises with pode (and tilts up toward the hypercube)
  const ky = 1 - Math.exp(-dt * 6); // height tracks faster than side to side, so pode never flies off the top
  const baseY = tall ? 1.35 + dist * 0.04 : 1.45 + dist * 0.05;
  camPos.y += (Math.max(baseY, py * 0.85 + 1.0) - camPos.y) * ky;
  camLook.y += (Math.max(tall ? 0.55 : 1.3, py * 1.0 - (tall ? 0.9 : 0.2)) + lookUp - camLook.y) * ky;
  camPos.z += ((py > 3 ? dist + Math.min(4, (py - 3) * 0.6) : dist) - camPos.z) * kz; // and backs off a little on big jumps
  camera.position.copy(camPos);
  if (S.shake > 0) { const a = S.shake * 0.12; camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a; }
  camera.lookAt(camLook);
  sun.position.set(camPos.x + 2, 8, 6); sun.target.position.set(camPos.x, 0, 0);
}

// ---------- space: pode and a fat dude blast off for the bullet-hell stage ----------
let spaceShake = 0, shieldT = 0;
// the nuke's camera move: in on the slam (0 to 0.55 s), back out wide (to 1.05 s), boom, hold wide, then back to normal
const NUKE_CAM = { in: 0.55, out: 1.05, hold: 3.6, back: 4.6, close: 4.6, wide: 13.5 };
let nukeCam = null;
let slowMo = { t: 0, scale: 1 };
let space = null, spaceGuy = null, launchAt = 0, podeRig = null, guyRig = null, groundStart = null, armsWas = 0, swatT = 0;
const ZAXIS = { x: 0, y: 0, z: 1 };
// freeze a ragdoll's pose (upright) so it can be flown around as one piece
function captureRig(parts, ref) {
  const a0 = game.angleOf(ref), c = Math.cos(-a0), sn = Math.sin(-a0);
  return parts.map((b) => { const dx = b.position.x - ref.position.x, dy = b.position.y - ref.position.y; return { b, dx: dx * c - dy * sn, dy: dx * sn + dy * c, a: game.angleOf(b) - a0 }; });
}
function placeRig(rig, x, y, ang) {
  const c = Math.cos(ang), sn = Math.sin(ang);
  for (const r of rig) { r.b.position.set(x + r.dx * c - r.dy * sn, y + r.dx * sn + r.dy * c, 0); r.b.quaternion.setFromAxisAngle(ZAXIS, r.a + ang); r.b.velocity.set(0, 0, 0); r.b.angularVelocity.set(0, 0, 0); }
}
function startSpace() {
  stageCleared();
  launchAt = 0; nukeCam = null; slowMo = { t: 0, scale: 1 };
  const S = game.state;
  groundStart = { x: game.pode.torso.position.x, y: game.pode.torso.position.y };
  spaceGuy = game.beginSpace();
  podeRig = captureRig(game.pode.parts, game.pode.torso);
  guyRig = captureRig(spaceGuy.parts, spaceGuy.torso);
  const stage = stageFor(S.cycle);
  // Mars and Jupiter: up into the hypercube in the sky, down the wormhole, out on the planet
  if (stage !== 'hyper') {
    const from = { ...groundStart };
    startWarp({ from, cube: new THREE.Vector3(from.x + 0.6, 8.6, -1.5), dest: stage, done: () => { groundStart = { x: SPACE_ORIGIN.x - 5, y: SPACE_ORIGIN.y + 5 }; enterStage(stage); } });
    return;
  }
  enterStage(stage);
}
function enterStage(stage) {
  const S = game.state;
  if (PLANETS[stage]) { setPlanet(stage); camPos.set(SPACE_ORIGIN.x, SPACE_ORIGIN.y, 14.5); camLook.set(SPACE_ORIGIN.x, SPACE_ORIGIN.y, 0); } // straight out of the wormhole onto the planet
  if (stage !== 'hyper') S.hearts = topHearts(); // the planet rounds start fresh: they're going to need it
  if (warpPenalty) { S.hearts = Math.max(1, S.hearts - warpPenalty); warpPenalty = 0; }
  cleanStage = !(stage !== 'hyper' && S.hearts < topHearts());
  moves.event('stage', { name: stage });
  space = createSpace({ cycle: S.cycle, hearts: S.hearts, onEvent: onSpaceEvent, stage, tune: spaceTune(TUNE, S.perks), perks: S.perks });
  spaceLook.root.visible = true;
  hud.boss.firstElementChild.textContent = stage === 'mars' ? 'THE MONSTROUS GLASS TABLE' : stage === 'jupiter' ? 'THE STORM TABLE' : stage === 'uranus' ? 'THE SIDEWAYS TABLE' : 'BOSS GLASS TABLE';
  sfx.pode(); flash('#fff', 900); jiggleAll(5);
  if (stage === 'mars') { pop('ROUND 2', 'nuke', 2200); pop('NEXT STOP: MARS', 'big', 2600); pop('hearts refilled', 'small', 2600); }
  else if (stage === 'jupiter') { pop('ROUND 3', 'nuke', 2200); pop('NEXT STOP: JUPITER', 'big', 2600); pop('heavy gravity: hold ↑ to stay up', 'small', 3200); }
  else if (stage === 'uranus') { pop('ROUND 4', 'nuke', 2200); pop('NEXT STOP: URANUS', 'big', 2600); pop('it\'s icy: pode slides. and the wind blows sideways', 'small', 3400); }
  else { pop('BLAST OFF', 'nuke', 2200); pop('fling the fat dude at the glass tables', 'small', 3200); }
}
function onSpaceEvent(t, d) {
  if (window.__pbLog) window.__pbLog.push([t, d || {}]);
  moves.event(t, d);
  const O = SPACE_ORIGIN;
  switch (t) {
    case 'spaceWave': sfx.wave(); pop(`SPACE WAVE ${d.wave} / ${d.of}`, 'wave', 1800); break;
    case 'fling': sfx.whiff(); podeMesh?.jelly?.kick(1.4); break;
    case 'sling': sfx.whiff(); sfx.jump(); if (d.power > 0.85) sfx.thud(0.7); podeMesh?.jelly?.kick(2.2); pad.rumble(0.3 + d.power * 0.5, d.perfect ? 260 : 160);
      if (d.perfect) { sfx.pode(); flash('rgba(255,230,120,0.35)', 260); spaceShake = Math.max(spaceShake, 0.25); pop('PERFECT SLING!', 'nuke', 1600); }
      else pop(d.power > 0.85 ? 'SUPER SLING!' : d.power > 0.45 ? 'SLING!' : 'sling', d.power > 0.85 ? 'big' : 'trick');
      break;
    case 'slingReady': sfx.crack(); pad.rumble(0.25, 60); pop('NOW!', 'trick', 450); break;
    case 'juggle': sfx.whiff(); podeMesh?.jelly?.kick(1.2); pad.rumble(0.25, 90); pop(`JUGGLE x${d.n}`, d.n >= 4 ? 'big' : 'trick', 1100); break;
    case 'ricochet': sfx.crack(); fx.sparkle(O.x + d.x, O.y + d.y, 14); pop('RICOCHET', 'trick', 900); break;
    case 'comboUp': pop(`COMBO x${d.mult}`, d.mult >= 3 ? 'big' : 'trick', 1200); break;
    case 'comboEnd': sfx.pode(); pop(`${d.n} HIT COMBO  +${d.bonus.toLocaleString()}`, d.n >= 15 ? 'nuke' : 'big', 2200); break;
    case 'comboBroken': pop(`${d.n} hit combo broken`, 'bad', 1400); break;
    case 'superSling': sfx.pode(); pop('SUPER SLING MODE', 'mode', 1600); break;
    case 'yank': sfx.whiff(); break;
    case 'tableHit': sfx.crack(); fx.sparkle(O.x + d.x, O.y + d.y, d.boss ? 16 : 10); break;
    case 'tableDown': sfx.shatter(); fx.sparkle(O.x + d.x, O.y + d.y, 40); pop(`glass table shattered  +${d.pts.toLocaleString()}${d.mult > 1 ? ` (x${d.mult})` : ''}`, 'small'); break;
    case 'bossIn': sfx.pode(); hud.boss.hidden = false;
      if (d.ice) { sfx.nuke(); jiggleAll(6); flash('rgba(160,235,255,0.5)', 900); pad.rumble(1, 700); pop('THE SIDEWAYS TABLE', 'nuke', 3200); pop('get through the gap in its ring of icicles', 'small', 3200); }
      else if (d.jupiter) { sfx.nuke(); jiggleAll(6); flash('rgba(255,200,120,0.5)', 900); pad.rumble(1, 700); pop('THE STORM TABLE', 'nuke', 3200); pop(`${d.minions} little tables guard it: break them to get through`, 'small', 3400); }
      else if (d.monster) { sfx.nuke(); jiggleAll(6); flash('rgba(255,60,20,0.5)', 900); pad.rumble(1, 700); pop('THE MONSTROUS GLASS TABLE', 'nuke', 3200); pop('it has legs', 'small', 2800); }
      else pop('BOSS: THE GLASS TABLE', 'nuke', 2600);
      break;
    case 'bossStage': sfx.pode(); flash('rgba(255,40,20,0.35)', 500); pop((d.ice ? ['', '', 'ICE MINES', 'IT CRACKED IN TWO', 'IT\'S FREEZING MAD'] : d.jupiter ? ['', '', 'LIGHTNING', 'THE EYE OF THE STORM', 'THE STORM IS ANGRY'] : ['', '', 'IT\'S RAINING GLASS', 'WALLS OF GLASS', 'IT\'S ANGRY NOW'])[d.stage] || '', 'big', 2200); break;
    case 'strikeWarn': sfx.whiff(); break;
    case 'strike': sfx.thud(1.3); sfx.crack(); flash('rgba(255,250,220,0.55)', 220); jiggleAll(3); pad.rumble(0.7, 200); jupiterLook.bolt(); spaceShake = Math.max(spaceShake, 0.35); break;
    case 'shielded': if (performance.now() - shieldT > 900) { shieldT = performance.now(); pop('shielded: break the little tables first', 'small', 1400); } break;
    case 'minionBack': break;
    case 'split': sfx.shatter(); sfx.thud(1.2); flash('rgba(200,245,255,0.6)', 500); jiggleAll(5); pad.rumble(0.9, 400); spaceShake = Math.max(spaceShake, 0.5); fx.sparkle(O.x + d.x, O.y + d.y, 80); pop('IT SPLIT IN TWO: break both halves', 'big', 2600); break;
    case 'halfDown': sfx.shatter(); fx.sparkle(O.x + d.x, O.y + d.y, 90); pop(`one half down  +${d.pts.toLocaleString()}`, 'big', 2200); break;
    case 'gust': uranusLook.setWind(d.dir); pop(d.dir > 0 ? 'wind from the left  →' : '←  wind from the right', 'small', 1400); sfx.whiff(); break;
    case 'mines': break;
    case 'stomp': sfx.thud(1.1); jiggleAll(2.5); pad.rumble(0.6, 220); spaceShake = Math.max(spaceShake, 0.45); break;
    case 'wall': sfx.whiff(); break;
    case 'bossDown': if (d.monster) setTimeout(() => pop('MARS IS SAFE', 'big', 2600), 1200); if (d.jupiter) setTimeout(() => pop('THE STORM IS OVER', 'big', 2600), 1200); if (d.ice) setTimeout(() => pop('URANUS THAWS OUT', 'big', 2600), 1200); pad.rumble(1, 900); sfx.nuke(); flash('#fff', 1600); jiggleAll(7); fx.sparkle(O.x + d.x, O.y + d.y, 140); pop('BOSS TABLE DESTROYED', 'nuke', 3000); pop(`+${d.pts.toLocaleString()}`, 'big', 2600); hud.boss.hidden = true; break;
    case 'beanSkin': sfx.crack(); podeMesh?.jelly?.kick(1.6, 1); flash('rgba(255,214,90,0.4)', 400); pop('BEAN SKIN: no damage', 'trick', 1500); break;
    case 'spaceHit': cleanStage = false; pad.rumble(0.5, 180); sfx.chomp(); flash('rgba(200,0,0,0.35)', 400); podeMesh?.jelly?.kick(2.4, 1); pop('SHARD HIT', 'bad'); break;
    case 'spaceDead': pop('pode got shredded', 'bad', 2000); break;
    case 'swat': if (performance.now() - swatT > 250) { swatT = performance.now(); sfx.whiff(); } break;
    case 'spaceDone':
      if (!d.won) { finishSpace(false); break; }
      // a win: a hypercube opens up right there, sucks pode in, and the wormhole takes him home
      { const Sp = space.state, O = SPACE_ORIGIN; startWarp({ from: { x: O.x + Sp.pode.x, y: O.y + Sp.pode.y }, cube: new THREE.Vector3(O.x + Math.max(-4, Math.min(4, Sp.pode.x + 2.5)), O.y + Math.min(2.5, Sp.pode.y + 2.2), -1.5), dest: storyLevels().arena ? 'arena' : 'home', done: () => finishSpace(true) }); }
      break;
    default: break;
  }
}
function finishSpace(won) {
  const Sp = space.state, S = game.state;
  S.score += Sp.score; S.hearts = Math.max(0, Sp.hearts);
  const from = Sp.stage;
  spaceLook.clear(); spaceLook.root.visible = false; hud.boss.hidden = true; setPlanet(null);
  space = null;
  if (!won) { S.over = true; endGame({ score: S.score, powerbombs: S.powerbombs, nukes: S.nukes, space: true }); return; }
  if (warpPenalty) { S.hearts = Math.max(1, S.hearts - warpPenalty); warpPenalty = 0; cleanStage = false; }
  stageCleared();
  // the 3D level, then the top-down one, then home
  const next = storyLevels();
  // after round 4 the last level leaves the good bean behind, and then it's new game plus
  const home = () => (isFinale(S.cycle) ? goodBean(() => warpFromLevel('home', () => comeHome(from))) : warpFromLevel('home', () => comeHome(from)));
  if (next.arena) { storyLevel(next.arena, () => { if (next.siege) warpFromLevel('siege', () => storyLevel(next.siege, home)); else home(); }); return; }
  if (isFinale(S.cycle)) home(); else comeHome(from);
}
/** THE GOOD BEAN: pode floats up in the dark with it, and the player picks what it does for him */
function goodBean(next) {
  const S = game.state, O = SPACE_ORIGIN; endMode(); setPlanet(null); $('pbPops').replaceChildren(); S.score += 25000; stage.classList.add('beaning');
  if (!openSkills(S.perks).length) pop('every skill is full: the bean is just delicious', 'small', 4000);
  bean.show(S.perks, (perks, picked) => {
    const more = maxHearts(perks) - maxHearts(S.perks); S.perks = perks; S.hearts = maxHearts(perks); S.shield = perks.shield || 0; stage.classList.remove('beaning'); drawBeans();
    sfx.chomp(); jiggleAll(6); pad.rumble(0.9, 400); flash('#fff3b0', 900);
    pop('HE ATE THE BEAN', 'nuke', 3000); for (const id of picked) pop(SKILLS.find((q) => q.id === id).name, 'big', 2600); if (more > 0) pop('+1 ♥ for good', 'small', 2400);
    controls.reset(); for (const k in keys) keys[k] = 0; for (const k in latch) latch[k] = 0; // the press that ate it doesn't carry over
    next();
  });
  camPos.set(O.x, O.y, 11); camLook.set(O.x, O.y, 0); beanT = 0;
}
let beanT = 0, beanX = 0, beanY = 0;
function stepBean(dt) {
  beanT += dt; bean.step(dt); const O = SPACE_ORIGIN;
  // he floats beside the bean on a wide screen, and under it on a tall one
  const wide = camera.aspect > 1.2, low = bean.phase === 'pick' ? 2.6 : wide ? 0.9 : 1.6; beanX += ((wide ? -5.2 : 0) - beanX) * (beanT < 0.1 ? 1 : Math.min(1, dt * 3)); beanY += (-low - beanY) * (beanT < 0.1 ? 1 : Math.min(1, dt * 3));
  if (podeRig) placeRig(podeRig, O.x + beanX, O.y + beanY + Math.sin(beanT * 1.8) * 0.22, Math.sin(beanT * 0.9) * 0.16); if (guyRig) placeRig(guyRig, O.x + 60, O.y - 60, 0); // the fat dude sits this one out
}
/** the skills he's carrying: in the pause menu, and a small bean by the hearts */
function drawBeans() {
  const P = game?.state?.perks || {}, have = SKILLS.filter((q) => P[q.id]); $('pbBeanHud').hidden = !have.length; $('pbBeanHud').title = have.map((q) => q.name).join(', ');
  $('pbPausedBeans').hidden = !have.length; $('pbPausedBeans').textContent = have.length ? `the good bean gave pode: ${have.map((q) => q.name + (P[q.id] > 1 ? ' II' : '')).join(' · ')}` : '';
}
function comeHome(from) {
  const S = game.state; if (warpPenalty) { S.hearts = Math.max(1, S.hearts - warpPenalty); warpPenalty = 0; }
  game.endSpace(true); // new game plus: the technique and the table level up, the next wave comes
  game.movePodeTo(0, 7); // and pode falls back in through the open roof
  camPos.set(0, 6.5, 11); camLook.set(0, 3, 0);
  if (from === 'mars') pop('pode is back from Mars', 'big', 2400);
  if (from === 'jupiter') pop('pode is back from Jupiter', 'big', 2400);
  if (from === 'uranus') pop('pode is back from Uranus', 'big', 2400);
  S.shield = S.perks.shield || 0; if (S.cycle % ROUNDS === 0) { S.hearts = topHearts(); pop(`NEW GAME PLUS${plusOf(S.cycle) > 1 ? ` ${plusOf(S.cycle)}` : ''}`, 'nuke', 3600); pop('the hungry guys heard about the bean', 'small', 3000); }
  pop(`NEW TECHNIQUE: ${techniqueName(S.cycle).toUpperCase()}`, 'nuke', 3400);
  setTimeout(() => pop(`the table is now ${tableLevel(S.cycle).name}`, 'trick', 3000), 900);
}
function stepSpace(dt) {
  const inp = controls.space(inputNow(), { facing: game.state.lastStep || 1 });
  space.step(dt, inp);
  if (!space) return; // finished during that step
  // on Mars, the planet appears as pode punches up through the white flash of the launch
  const st = space.state.stage;
  if (PLANETS[st] && planetOn !== st && (space.state.phase !== 'intro' || space.state.phaseT > 0.8)) { setPlanet(st); flash(st === 'jupiter' ? '#ffe8c8' : '#ffd2a0', 700); }
  const Sp = space.state, O = SPACE_ORIGIN;
  game.state.hearts = Math.max(0, Sp.hearts);
  let px = O.x + Sp.pode.x, py = O.y + Sp.pode.y, gx = O.x + Sp.guy.x, gy = O.y + Sp.guy.y;
  if (Sp.phase === 'intro') { // rocketing up out of the room
    const k = Math.min(1, Sp.phaseT / 1.2), e = k * k * (3 - 2 * k);
    px = groundStart.x + (px - groundStart.x) * e; py = groundStart.y + (py - groundStart.y) * e;
    gx = groundStart.x + 0.9 + (gx - groundStart.x - 0.9) * e; gy = groundStart.y + (gy - groundStart.y) * e;
  }
  const blink = Sp.inv > 0 && Math.floor(Sp.t * 14) % 2 === 0;
  placeRig(podeRig, px, py, -Sp.pode.vx * 0.04 + Math.sin(Sp.t * 3) * 0.05 + Sp.pode.spin);
  placeRig(guyRig, gx, gy, Sp.guy.spin);
  podeMesh?.setVisible?.(!blink);
  spaceLook.sync(Sp, tableLevel(game.state.cycle).tint, Sp.t);
}

// ---------- title screen: press start, then a little menu, all pulsing with the title song ----------
const title = (() => {
  const el = hud.start, shards = $('pbtShards'), tflash = $('pbtFlash'), bestEl = $('pbtBest');
  const items = [...el.querySelectorAll('.pbt-item')];
  let sel = 0, p = 0, avg = 0, lastShard = 0;
  const o = { unlocked: false };
  // the cabinet's top score (with its initials), or your own best if that's higher or the table can't be reached
  function showBest() {
    const t = scores.top()[0];
    bestEl.textContent = t && t.score >= best ? `HI-SCORE  ${Number(t.score).toLocaleString()}  ${t.name}` : best ? `HI-SCORE  ${best.toLocaleString()}` : 'HI-SCORE  ---';
  }
  o.refreshBest = () => scores.fetchTop().then(showBest);
  function select(i) { sel = (i + items.length) % items.length; items.forEach((b, j) => b.classList.toggle('sel', j === sel)); if (o.unlocked) items[sel].focus({ preventScroll: true }); }
  function burst(n, big) {
    for (let i = 0; i < n; i++) {
      if (shards.childElementCount > 60) shards.firstElementChild.remove();
      const d = document.createElement('i'); d.className = 'pbt-shard';
      const a = Math.random() * Math.PI * 2, r = (big ? 30 : 18) + Math.random() * (big ? 45 : 30);
      const pts = Array.from({ length: 3 + (Math.random() * 2 | 0) }, () => `${(Math.random() * 100) | 0}% ${(Math.random() * 100) | 0}%`).join(',');
      d.style.cssText = `--x:${Math.cos(a) * r}cqw;--y:${Math.sin(a) * r * 0.6}cqw;--r:${(Math.random() - 0.5) * 900}deg;--d:${0.8 + Math.random() * 0.9}s;clip-path:polygon(${pts});width:${1.5 + Math.random() * 3.5}cqw;height:${1.5 + Math.random() * 3.5}cqw`;
      d.addEventListener('animationend', () => d.remove());
      shards.appendChild(d);
    }
  }
  function blink(ms) { tflash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: ms, easing: 'ease-out' }); }
  o.unlock = () => {
    if (o.unlocked) return;
    audio(); music.preload();
    o.unlocked = true;
    el.classList.remove('gate'); el.classList.add('slam');
    setTimeout(() => el.classList.remove('slam'), 900);
    select(0); showBest();
    blink(500); burst(28, true); sfx.shatter();
  };
  o.act = (i = sel) => {
    const a = items[i].dataset.act;
    if (a === 'play') { play(); return; }
    if (a === 'levels') { picker.show(); return; }
    if (a === 'how') { document.querySelector('.pb-how')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (a === 'sound') hud.mute.click();
    if (a === 'tilt') tilt.toggle();
    if (a === 'scores') { scores.show().then(() => { select(sel); showBest(); }); }
  };
  o.key = (e) => {
    if (!o.unlocked) { o.unlock(); return; }
    if (e.repeat) return;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { select(sel - 1); sfx.whiff(); }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { select(sel + 1); sfx.whiff(); }
    else if (e.code === 'Enter' || e.code === 'Space') o.act();
  };
  // any key at all gets past "press start" (not just the game's keys)
  window.addEventListener('keydown', (e) => {
    if (o.unlocked || el.hidden || !inView() || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) return;
    if (!KEYMAP[e.code] && e.code !== 'Enter') { e.preventDefault(); o.unlock(); }
  });
  $('pbPress').addEventListener('click', o.unlock);
  el.addEventListener('pointerdown', (e) => { if (!o.unlocked && !e.target.closest('.pbt-item')) { e.preventDefault(); o.unlock(); } });
  items.forEach((b, i) => {
    b.addEventListener('pointermove', () => { if (sel !== i) select(i); });
    if (b.dataset.act !== 'play') b.addEventListener('click', () => { select(i); o.act(i); }); // play already has its own click
  });
  o.step = (dt, now) => {
    // pulse with the kick: compare the low end to its running average so it reacts to hits, not loudness
    const b = music.bass();
    avg += (b - avg) * Math.min(1, dt * 3);
    const hit = Math.max(0, (b - avg) * 4.5);
    p = Math.max(hit, p - dt * 4);
    el.style.setProperty('--p', Math.min(1, p).toFixed(3));
    if (o.unlocked && hit > 0.55 && now - lastShard > 280) { lastShard = now; burst(5 + (hit * 6 | 0)); }
  };
  o.show = () => { hud.over.hidden = true; $('pbCleared').hidden = true; $('pbLevels').hidden = true; el.hidden = false; showBest(); select(0); };
  $('pbToMenu')?.addEventListener('click', o.show);
  showBest(); scores.fetchTop().then(showBest);
  return o;
})();

// ---------- game controller (any pad the browser sees, standard layout: Xbox / PlayStation / Switch Pro) ----------
// stick or d-pad: walk / flip · A (cross): jump, hold to power up · X (square): grab + lift · B (circle): throw
// Y (triangle): grab / drop · LB RB: spin · LT RT: grab tricks · ↓: tuck, or slam him down in front · start: menu / play
const pad = (() => {
  const o = { keys: {}, up: 0, connected: false };
  let was = {};
  const btn = (g, i) => !!(g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.5));
  function first() {
    let list = [];
    try { list = navigator.getGamepads ? [...navigator.getGamepads()] : []; } catch { return null; }
    return list.find((g) => g && g.connected && g.mapping === 'standard') || list.find((g) => g && g.connected) || null;
  }
  o.poll = () => {
    const g = first();
    o.connected = !!g;
    if (!g) { o.keys = {}; o.up = 0; was = {}; return null; }
    const ax = g.axes[0] || 0, ay = g.axes[1] || 0, DZ = 0.4;
    const now = {
      left: btn(g, 14) || ax < -DZ, right: btn(g, 15) || ax > DZ, down: btn(g, 13) || ay > 0.6, up: btn(g, 12) || ay < -0.6,
      a: btn(g, 0), b: btn(g, 1), x: btn(g, 2), y: btn(g, 3), lb: btn(g, 4), rb: btn(g, 5), lt: btn(g, 6), rt: btn(g, 7), start: btn(g, 9),
    };
    const pressed = {}; for (const k in now) pressed[k] = now[k] && !was[k];
    was = now;
    if (o.holdA && !now.a) o.holdA = false; // the A press that started the game doesn't also charge a jump
    // A jumps, X grabs / throws, B (or any shoulder button) does tricks
    o.keys = { left: +now.left, right: +now.right, down: +now.down, up: +now.up, jump: +(now.a && !o.holdA), action: +now.x, trick: +(now.b || now.lb || now.rb || now.lt || now.rt) };
    o.up = +now.up;
    o.gp = g;
    return { now, pressed };
  };
  o.rumble = (strong, ms) => {
    const a = o.gp && o.gp.vibrationActuator;
    if (!a || muted) return;
    try { a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: Math.min(1, strong + 0.2) }); } catch {}
  };
  window.addEventListener('gamepadconnected', () => { if (game && running) pop('controller connected', 'small'); });
  return o;
})();
// keyboard and controller together
function inputNow(withTilt = true) {
  const k = { ...keys };
  if (withTilt && tilt.on) { const t = tilt.keys(); if (!k.left && !k.right) { k.left = t.left; k.right = t.right; } }
  for (const n in latch) if (latch[n]) k[n] = 1;
  for (const n in pad.keys) k[n] = k[n] || pad.keys[n];
  return k;
}
function pollPad() {
  const r = pad.poll();
  if (!r) return;
  const { pressed: p } = r;
  if (scores.active) { scores.pad(p); pad.holdA = true; return; }
  if (picker.open) { picker.pad(p); pad.holdA = true; return; }
  if (bean.open && !paused) { bean.pad(p); pad.holdA = true; return; }
  if (!hud.start.hidden && !running) {
    const fake = (code) => title.key({ code, repeat: false });
    if (p.a || p.start || p.b || p.x || p.y) { if (!title.unlocked) title.unlock(); else if (p.a || p.start) { pad.holdA = true; fake('Enter'); } }
    if (p.up) fake('ArrowUp');
    if (p.down) fake('ArrowDown');
    return;
  }
  if (!running) { if (!hud.over.hidden && (p.a || p.start)) { pad.holdA = true; newGame(); } return; }
  if (p.start) { setPaused(!paused); return; }
  if (paused && p.a) { pad.holdA = true; setPaused(false); }
}

// the touch buttons say what they'll do right now: GRAB turns into THROW while carrying, and in space the buttons fly
const padBtn = (k) => document.querySelector(`.pb-pad [data-key="${k}"]`);
let padMode = '';
function syncPadLabels() {
  if (mode) { const L = mode.labels, t = (v) => (typeof v === 'function' ? v() : v), key = mode.kind + t(L.jump) + t(L.action); if (padMode !== key) { padMode = key; for (const [k, v] of [['jump', L.jump], ['action', L.action], ['trick', L.trick]]) { const b = padBtn(k); if (b) b.textContent = t(v); } } return; }
  const kind = !game ? '' : warp ? 'room' : space ? 'space' : game.pode.held ? 'carry' : 'room';
  if (kind === padMode) return; padMode = kind;
  const set = (k, t) => { const b = padBtn(k); if (b) b.textContent = t; };
  set('jump', kind === 'space' ? 'UP' : 'JUMP');
  set('action', kind === 'space' ? 'FLING' : kind === 'carry' ? 'THROW' : 'GRAB');
  set('trick', kind === 'space' ? 'SLING' : 'TRICK');
  const dn = padBtn('down'); if (dn) dn.hidden = kind !== 'space';
}

// ---------- the warp between levels ----------
// 0 to 1.4 s: the hypercube swells up and spins, and pode (with the fat dude) spirals up into it
// a flash, then 1.4 to 3.4 s: down the neon wormhole, then a flash and he's there
const WARP = { suck: 1.4, tunnel: 2.0 };
// the wormhole is a quick time event: press what comes up in time to keep pode in the middle of the tunnel.
// miss three and he flies out of the wormhole (a heart, never the last one) before it pulls him back in
const QTE = { n: 4, lead: 0.55, gap: 1.05, window: 0.85, outAt: 3 };
const QTE_KEYS = { left: '◀ LEFT', right: 'RIGHT ▶', jump: 'JUMP', action: 'GRAB' };
let warpPenalty = 0;
function qteShow(text, cls, frac) {
  const el = $('pbQte'); if (!el) return;
  if (!text) { el.hidden = true; return; }
  el.hidden = false; el.className = 'pb-qte' + (cls ? ' ' + cls : '');
  el.firstElementChild.textContent = text;
  el.lastElementChild.style.width = `${Math.max(0, Math.min(1, frac ?? 0)) * 100}%`;
}
const DEST = { mars: { color: 0xff8a4a, name: 'MARS' }, jupiter: { color: 0xffd8a0, name: 'JUPITER' }, uranus: { color: 0x9ff0f0, name: 'URANUS' }, home: { color: 0xfff0c8, name: 'HOME' }, arena: { color: 0xff8fc0, name: 'THE GLASS FLOOR' }, siege: { color: 0x8fe07a, name: 'THE LAST STAND' } };
let warp = null;
function startWarp({ from, cube, dest, done }) {
  warp = { t: 0, from, cube, dest, done, stage: 'suck', cubeFrom: hyper.group.position.clone(), scaleFrom: hyper.group.scale.x };
  warpLook.setDest(DEST[dest].color);
  hud.boss.hidden = true;
  sfx.pode(); jiggleAll(4); pad.rumble(0.6, 500);
  pop('the hypercube is pulling pode in', 'small', 1600);
}
function stepWarp(dt) {
  const w = warp; w.t += dt;
  const ease = (k) => k * k * (3 - 2 * k);
  if (w.stage === 'suck') {
    const k = Math.min(1, w.t / WARP.suck), e = ease(k);
    // pode and the fat dude spiral up into the middle of the cube
    const sp = (1 - e) * 1.4, a = w.t * 9;
    placeRig(podeRig, w.from.x + (w.cube.x - w.from.x) * e + Math.cos(a) * sp * 0.4, w.from.y + (w.cube.y - w.from.y) * e + Math.sin(a) * sp * 0.4, a * 0.6);
    if (guyRig) placeRig(guyRig, w.from.x + 0.9 + (w.cube.x - w.from.x - 0.9) * e - Math.cos(a) * sp * 0.6, w.from.y + (w.cube.y - w.from.y) * e - Math.sin(a) * sp * 0.6, -a * 0.5);
    if (k >= 1) {
      w.stage = 'tunnel'; w.t = 0;
      flash('#ffffff', 600); sfx.nuke(); pad.rumble(1, 600);
      if (space) { spaceLook.root.visible = false; } setPlanet(null);
      warpLook.root.visible = true;
      pop(w.dest === 'home' ? 'GOING HOME' : `TO ${DEST[w.dest].name}`, 'nuke', 1900);
      // the prompts: four of them, never the same twice in a row
      const ks = Object.keys(QTE_KEYS), list = [];
      for (let i = 0; i < QTE.n; i++) { let k; do { k = ks[Math.floor(Math.random() * ks.length)]; } while (k === list[i - 1]); list.push(k); }
      const now = inputNow(false);
      w.qte = { list, i: 0, hits: 0, miss: 0, off: 0, dir: Math.random() < 0.5 ? -1 : 1, prev: { left: now.left, right: now.right, jump: now.jump, action: now.action }, out: 0, outDone: false };
      w.len = QTE.lead + QTE.n * QTE.gap + 0.5;
      warpPenalty = 0;
    }
  } else if (w.stage === 'tunnel') {
    const t = w.t, O = WARP_ORIGIN, q = w.qte;
    warpLook.step(dt, t, 1 + t * 0.6);
    // which keys were just pressed this frame
    const inp = inputNow(false), pressed = [];
    for (const k of Object.keys(QTE_KEYS)) { if (inp[k] && !q.prev[k]) pressed.push(k); q.prev[k] = inp[k]; }
    if (q.i < QTE.n) {
      const start = QTE.lead + q.i * QTE.gap, want = q.list[q.i];
      // leaning the right way counts; leaning the wrong way is only how the phone is held, never a wrong press
      if (tilt.on && t >= start + 0.12 && tilt.keys()[want] && !pressed.length) pressed.push(want);
      if (t >= start) {
        const left = 1 - (t - start) / TUNE.qteWindow;
        qteShow(QTE_KEYS[want], left < 0.35 ? 'late' : '', left);
        const right = pressed.includes(want), wrong = pressed.length && !right;
        if (right || wrong || t > start + TUNE.qteWindow) {
          q.i++;
          moves.event('qte', { hit: right });
          if (right) {
            q.hits++; q.off = Math.max(0, q.off - 1);
            const pts = 250 * q.hits; game.state.score += pts;
            sfx.crack(); pad.rumble(0.3, 70); podeMesh?.jelly?.kick(1);
            pop(`${q.hits === QTE.n ? 'NAILED IT' : 'NICE'}  +${pts}`, 'trick', 700); qteShow(QTE_KEYS[want], 'hit', 1);
          } else {
            q.miss++; q.off++; q.dir = Math.random() < 0.5 ? -1 : 1;
            sfx.whiff(); pad.rumble(0.5, 140); pop(wrong ? 'WRONG ONE' : 'MISSED', 'bad', 700); qteShow(QTE_KEYS[want], 'miss', 0);
            if (q.miss >= QTE.outAt && !q.outDone) {
              // out he goes: over the edge of the tunnel, a jolt, and the wormhole drags him back in
              q.outDone = true; q.out = 0.9; warpPenalty = 1; moves.event('flyOut', {});
              sfx.chomp(); sfx.thud(1.1); flash('rgba(200,0,0,0.4)', 500); jiggleAll(5); pad.rumble(1, 400);
              pop('pode flew out of the wormhole!', 'big', 1800);
              setTimeout(() => warp && pop('it dragged him back in. that one cost a heart', 'small', 1800), 700);
            }
          }
          setTimeout(() => { if (!warp || !warp.qte || warp.qte.i >= QTE.n || t + 0.2 < QTE.lead + warp.qte.i * QTE.gap) qteShow(''); }, 180);
        }
      }
    }
    // where he is in the tunnel: in the middle when you keep up, drifting to the wall with each miss, out and back on the third
    if (q.out > 0) q.out -= dt;
    const outK = q.out > 0 ? Math.sin((1 - q.out / 0.9) * Math.PI) : 0;
    const drift = q.dir * (Math.min(2, q.off) * 0.85 + outK * 5.5);
    placeRig(podeRig, O.x + Math.sin(t * 2.3) * 0.5 + drift, O.y + Math.cos(t * 1.7) * 0.4 + outK * 1.5, t * 5 + outK * 6);
    if (guyRig) placeRig(guyRig, O.x + drift + Math.cos(t * 3) * 1.4, O.y + Math.sin(t * 3) * 1.1, -t * 4);
    if (t >= w.len) {
      qteShow('');
      if (q.hits === QTE.n) { const bonus = 1500 * (game.state.cycle + 1); game.state.score += bonus; sfx.pode(); pop(`PERFECT WARP  +${bonus.toLocaleString()}`, 'nuke', 2200); }
      warpLook.root.visible = false; flash('#ffffff', 700);
      const done = w.done; warp = null; done();
    }
  }
}
// the camera, and the hypercube itself, while warping
function warpView(dt) {
  const w = warp;
  if (w.stage === 'suck') {
    const k = Math.min(1, w.t / WARP.suck), e = k * k * (3 - 2 * k);
    const g = hyper.group; g.visible = true;
    g.position.lerpVectors(w.cubeFrom, w.cube, Math.min(1, e * 1.6));
    g.scale.setScalar(w.scaleFrom + (1.5 - w.scaleFrom) * Math.min(1, e * 1.6) + e * 0.8);
    g.rotation.z += dt * (2 + e * 10);
    hyper.setFade(1);
    const mx = (w.from.x + w.cube.x) / 2, my = (w.from.y + w.cube.y) / 2;
    camera.position.set(mx, my - 1 + e * 0.8, 9.5 - e * 4.5); camera.lookAt(mx * (1 - e) + w.cube.x * e, my * (1 - e) + w.cube.y * e, w.cube.z * 0.5);
  } else {
    hyper.group.visible = false; hyper.group.rotation.z = 0;
    const t = w.t, O = WARP_ORIGIN;
    camera.position.set(O.x + Math.sin(t * 1.1) * 0.4, O.y + 0.6 + Math.cos(t * 0.9) * 0.3, 10.5);
    camera.lookAt(O.x, O.y, -30);
  }
}

// ---------- the 3D level and the top-down level ----------
// levels are data (api/_levelkit.js): the two built in, and the ones pode designed and his test bots proved can be won
let levels = [...DEFAULTS], free = null; // free: one level picked from the menu, outside the story and the high scores
fetch('/api/levels').then((r) => (r.ok ? r.json() : null)).then((d) => { for (const raw of d?.levels || []) { const L = cleanLevel(raw); if (L && raw.id && !levels.some((q) => q.id === raw.id)) levels.push({ ...L, id: raw.id, by: 'pode', at: raw.at }); } }).catch(() => {});
/** which two the story plays this time round: the built-in ones first, then pode's, newest first, a new pair each round */
function storyLevels() { const c = game.state.cycle, of = (m) => { const l = levels.filter((q) => q.mode === m), mine = l.filter((q) => q.by === 'pode').sort((a, b) => (b.at || 0) - (a.at || 0)), all = [...l.filter((q) => q.by !== 'pode'), ...mine]; return all[c % all.length]; }; return { arena: of('arena'), siege: of('siege') }; }
function endMode() { if (!mode) return; mode.dispose(); mode = null; padMode = ''; stick = null; showStick(); stage.classList.remove('m-arena', 'm-siege'); hud.boss.hidden = true; hud.power.hidden = true; lastHud = ''; }
function startMode(L, done) {
  endMode(); hud.live.hidden = true; $('pbPops').replaceChildren(); const S = game.state, o = { level: L, look: podeLook, hearts: S.hearts, cycle: S.cycle, perks: S.perks, sfx, pop, flash, rumble: pad.rumble, tint: tableLevel(S.cycle).tint, ui: $('pbBuild'), onDone: (r) => { report(L, r); done(r); } };
  modeId = L.id; mode = L.mode === 'arena' ? createArenaMode(o) : createSiegeMode(o); mode.resize(camera.aspect); stage.classList.add(`m-${L.mode}`); flash('#fff', 700); lastHud = '';
}
/** anonymous counts, so pode can tell which of his levels are too hard or too easy (the same switch as his other learning) */
function report(L, r) { if (!learnOn()) return; try { fetch('/api/levels', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: L.id, won: r.won, wave: r.wave, secs: Math.round(r.secs), hits: r.hits }), keepalive: true }).catch(() => {}); } catch {} }
function storyLevel(L, next) {
  const S = game.state; cleanStage = S.hearts >= topHearts(); if (L.mode === 'arena' && S.hearts < 2) S.hearts = 2; const before = S.hearts;
  startMode(L, (r) => {
    S.score += Math.round(r.score); if (r.hearts != null) S.hearts = r.hearts;
    if (!r.won) { S.over = true; if (r.hearts == null) S.hearts = 0; endGame({ score: S.score, powerbombs: S.powerbombs, nukes: S.nukes, text: L.mode === 'arena' ? `${L.boss.name} and its friends got pode` : 'they got through and ate pode' }); return; }
    cleanStage = r.hits === 0 && before > 0; endMode(); stageCleared(); next();
  });
}
/** from a finished level into the next wormhole: pode is up in the dark by the hypercube, and it pulls him in */
function warpFromLevel(dest, done) {
  const O = SPACE_ORIGIN; setPlanet(null); camPos.set(O.x, O.y, 14.5); camLook.set(O.x, O.y, 0); podeMesh?.setVisible?.(true);
  startWarp({ from: { x: O.x - 1.5, y: O.y }, cube: new THREE.Vector3(O.x + 1.5, O.y + 1.6, -1.5), dest, done: () => { done(); } });
}
function playLevel(L) {
  newGame(); free = L; startMode(L, (r) => {
    let b = 0; try { const k = `pbLevel:${L.id}`; b = Number(localStorage.getItem(k)) || 0; if (r.won && r.score > b) localStorage.setItem(k, String(Math.round(r.score))); } catch {}
    running = false; stage.classList.remove('playing'); $('pbClearedH').textContent = r.won ? 'LEVEL CLEARED' : 'CHOMP'; $('pbClearedText').textContent = `${L.name}. ${Math.round(r.score).toLocaleString()} points${r.won && r.score > b ? ', your best on this level' : b ? ` · best ${b.toLocaleString()}` : ''}`; $('pbCleared').hidden = false; $('pbClearedAgain').focus({ preventScroll: true });
  });
}
function modeHud() {
  const h = mode.hud(), base = free ? 0 : game.state.score; hud.score.textContent = Math.round(base + h.score).toLocaleString(); hud.mult.textContent = h.mult; hud.mult.className = 'pb-mult' + (h.hot ? ' hot' : ''); hud.hearts.textContent = h.bites || '●'.repeat(Math.max(0, h.hearts)) + '○'.repeat(Math.max(0, topHearts() - h.hearts)); hud.wave.textContent = h.wave; hud.power.hidden = true; hud.live.hidden = true;
  hud.boss.hidden = h.boss == null; if (h.boss != null) { hud.boss.firstElementChild.textContent = h.bossName.toUpperCase(); hud.boss.firstElementChild.nextElementSibling.style.width = `${h.boss * 100}%`; }
}
// a thumbstick for phones: anywhere on the left half in the 3D level. dragging the right half (or the mouse) turns the camera
let stick = null, look3 = null; const stickEl = $('pbStick');
function showStick() { if (!stickEl) return; stickEl.classList.toggle('on', !!stick); if (stick) { const r = stage.getBoundingClientRect(); stickEl.style.left = `${stick.x0 - r.left}px`; stickEl.style.top = `${stick.y0 - r.top}px`; stickEl.style.bottom = 'auto'; } else { stickEl.style.left = stickEl.style.top = stickEl.style.bottom = ''; } stickEl.firstElementChild.style.transform = stick ? `translate(${stick.x * 34}px, ${stick.y * 34}px)` : ''; }
const canvasEl = renderer.domElement;
canvasEl.addEventListener('pointerdown', (e) => {
  if (!mode || paused || !running) return; const r = canvasEl.getBoundingClientRect(); e.preventDefault(); audio();
  if (mode.kind === 'siege') { mode.tap(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); return; }
  if (e.pointerType !== 'mouse' && e.clientX - r.left < r.width * 0.5 && !stick) { stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 }; showStick(); } else look3 = { id: e.pointerId, x: e.clientX };
  try { canvasEl.setPointerCapture(e.pointerId); } catch {}
});
canvasEl.addEventListener('pointermove', (e) => { if (stick?.id === e.pointerId) { let x = (e.clientX - stick.x0) / 48, y = (e.clientY - stick.y0) / 48; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } stick.x = x; stick.y = y; showStick(); } else if (look3?.id === e.pointerId && mode?.turn) { mode.turn(e.clientX - look3.x); look3.x = e.clientX; } });
for (const n of ['pointerup', 'pointercancel']) canvasEl.addEventListener(n, (e) => { if (stick?.id === e.pointerId) { stick = null; showStick(); } if (look3?.id === e.pointerId) look3 = null; });
function stepMode(dt) {
  const k = inputNow(mode.kind === 'arena'), x = stick ? stick.x : (k.right ? 1 : 0) - (k.left ? 1 : 0), y = stick ? stick.y : (k.down ? 1 : 0) - (k.fwd || k.up ? 1 : 0), m = Math.hypot(x, y) > 1 ? 1 / Math.hypot(x, y) : 1;
  mode.step(dt, { x: x * m, y: y * m, left: k.left, right: k.right, jump: k.space || (k.jump && !k.fwd) ? 1 : 0, action: k.action, trick: k.trick });
}
// the level picker, from the title screen
const picker = (() => {
  const box = $('pbLevels'), list = $('pbLevelList'), o = { open: false }; let sel = 0;
  const cards = () => [...list.querySelectorAll('button')], mark = (i) => { const c = cards(); sel = (i + c.length) % c.length; c.forEach((b, j) => b.classList.toggle('sel', j === sel)); c[sel]?.scrollIntoView({ block: 'nearest' }); };
  o.show = () => {
    list.replaceChildren(); const sorted = [...levels].sort((a, b) => (a.by === 'pode') - (b.by === 'pode') || (b.at || 0) - (a.at || 0));
    for (const L of sorted) { const b = document.createElement('button'); b.type = 'button'; b.className = 'pbl'; b.style.setProperty('--c', THEMES[L.theme].accent); const n = document.createElement('b'), m = document.createElement('i'), s = document.createElement('span'); n.textContent = L.name; m.textContent = `${L.mode === 'arena' ? '3D' : 'tower defense'} · ${L.by === 'pode' ? 'built by pode' : 'built in'}`; s.textContent = L.blurb; b.append(n, m, s); b.addEventListener('click', () => { o.hide(); audio(); wakeTilt(); playLevel(L); }); list.appendChild(b); }
    o.open = true; box.hidden = false; mark(0);
  };
  o.hide = () => { o.open = false; box.hidden = true; };
  o.key = (e) => { if (['ArrowUp', 'ArrowLeft', 'KeyW'].includes(e.code)) mark(sel - 1); else if (['ArrowDown', 'ArrowRight', 'KeyS'].includes(e.code)) mark(sel + 1); else if (e.code === 'Enter' || e.code === 'Space') cards()[sel]?.click(); else if (e.code === 'Escape' || e.code === 'Backspace') o.hide(); else return; e.preventDefault(); };
  o.pad = (p) => { if (p.up || p.left) mark(sel - 1); if (p.down || p.right) mark(sel + 1); if (p.a || p.start) cards()[sel]?.click(); else if (p.b) o.hide(); };
  $('pbLevelsBack').addEventListener('click', o.hide); return o;
})();
$('pbClearedAgain').addEventListener('click', () => { const L = free; if (L) playLevel(L); }); $('pbClearedMenu').addEventListener('click', () => { endMode(); title.show(); }); $('pbClearedMore').addEventListener('click', () => { endMode(); title.show(); picker.show(); });

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  pollPad();
  if (game && running && !paused && !document.hidden) {
    if (mode) stepMode(dt);
    else if (bean.open) stepBean(dt);
    else if (warp) stepWarp(dt);
    else if (space) stepSpace(dt);
    else {
      const sd = slowMo.t > 0 ? dt * slowMo.scale : dt; if (slowMo.t > 0) slowMo.t -= dt;
      const S = game.state;
      game.step(sd, controls.room(inputNow(), { held: !!game.pode.held, air: S.air, spinning: Math.abs(game.pode.torso.angularVelocity.z) > 3, facing: S.lastStep || 1 }, S.time));
      moves.step(sd, game);
      if (launchAt && now >= launchAt && !game.state.over) startSpace();
    }
    syncPadLabels();
    if (tilt.on && leanDot) { leanDot.style.left = `${50 + Math.max(-1, Math.min(1, tilt.deg / 22)) * 44}%`; leanDot.parentNode.classList.toggle('go', !!tilt.dir); }
    for (const n in latch) latch[n] = 0;
  }
  const titling = !hud.start.hidden;
  stage.classList.toggle('titling', titling);
  // each planet has its own song (Mars: "Mars Boss: The Glass Table", Jupiter: "Jupiter Boss: The Crushing Storm",
  // Uranus: "Uranus Boss: The Frozen Abyss"); the hypercube stage has "Cosmic Table Annihilation"
  const stageSong = mode ? music.level(modeId) || (mode.kind === 'arena' ? 'mars' : 'jupiter') : space && ['mars', 'jupiter', 'uranus'].includes(space.state.stage) ? space.state.stage : 'space';
  music.want(document.hidden ? null : titling ? (title.unlocked ? 'title' : null) : game && running ? (space || mode || bean.open ? stageSong : 'room') : null);
  if (titling) title.step(dt, now);
  if (mode) renderHud();
  else if (game) { sync(dt); renderHud(); }
  else {
    const t = now / 1000;
    camera.position.set(camPos.x + Math.sin(t * 0.21) * 2.4, camPos.y + 0.4 + Math.sin(t * 0.33) * 0.3, camPos.z - 0.6 + Math.cos(t * 0.21) * 0.8);
    camera.lookAt(camLook.x + 1.2, camLook.y, 0);
  }
  fx.step(dt);
  hyper.step(now / 1000);
  if (!warp) { const inSpace = !!space, kk = 1 - Math.exp(-dt * 2); const g = hyper.group;
    // where it hangs: over the living room, filling the sky behind the first level, and on the planets up in their sky
    // (smaller and fainter, up above the horizon and in front of the hills, out of the way of the fight)
    const at = planetOn ? [5.5, SPACE_ORIGIN.y + 8.2, -34, 2.1, 0.22] : inSpace ? [0, 27, -42, 3.4, 0.32] : [-0.4, 10.5, -12, 1, 1];
    g.position.x += (at[0] - g.position.x) * kk; g.position.y += (at[1] - g.position.y) * kk; g.position.z += (at[2] - g.position.z) * kk;
    g.scale.setScalar(g.scale.x + (at[3] - g.scale.x) * kk);
    // the hypercube hangs in the sky on every level; only its starfield gives way to each planet's own sky
    hyper.setFade(at[4]); g.visible = true; hyper.sky.visible = !planetOn; }
  if (marsLook.root.visible) marsLook.step(now / 1000);
  if (jupiterLook.root.visible) jupiterLook.step(now / 1000);
  if (uranusLook.root.visible) uranusLook.step(now / 1000);
  if (warp && game) warpView(dt); else if (bean.open && game) { const O = SPACE_ORIGIN; camera.position.set(O.x + Math.sin(beanT * 0.4) * 0.4, O.y, 9.5); camera.lookAt(O.x, O.y, 0); }
  if (mode) renderer.render(mode.scene, mode.camera); else renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
// an empty room behind the title screen, with the table in it
tableLook = buildTable(scene, ARENA, (i) => ARENA.tableX - ARENA.tableW + (ARENA.tableW / ARENA.sectors) * (2 * i + 1), ARENA.tableW / ARENA.sectors);
// pode standing in his room behind the title card
{
  const demo = createGame({});
  for (let i = 0; i < 40; i++) demo.step(1 / 60, { q: 0, w: 0, o: 0, p: 0, arms: 0, jump: 0 });
  podeMesh = buildPodeToon(scene, podeLook);
  podeMesh.update(demo.pode, demo.angleOf, 1);
}
enemyLooks = new Map(); shardMeshes = new Map();
camPos.x = camLook.x = 0.5;
requestAnimationFrame(frame);
/** a test link for the dev: powerbomb/#goodbean starts a game right at the end of the story. unscored */
function toFinale() { newGame(); practice = true; const S = game.state; S.cycle = ROUNDS - 1; spaceGuy = game.beginSpace(); podeRig = captureRig(game.pode.parts, game.pode.torso); guyRig = captureRig(spaceGuy.parts, spaceGuy.torso); goodBean(() => warpFromLevel('home', () => comeHome('uranus'))); }
window.__pb = { toFinale, bean, get game() { return game; }, get podeMesh() { return podeMesh; }, music, scene, newGame, get space() { return space; }, launch: () => startSpace(), launchMars: () => { game.state.cycle = 1; startSpace(); }, launchJupiter: () => { game.state.cycle = 2; startSpace(); }, launchUranus: () => { game.state.cycle = 3; startSpace(); }, fakeNuke: () => onEvent('nuke', { x: ARENA.tableX, pts: 12345, technique: 'powerbomb' }), fakeOver: (score) => { game.state.score = score; game.state.over = true; onEvent('gameover', { score, powerbombs: 3, nukes: 1 }); }, scores, origin: SPACE_ORIGIN, get mode() { return mode; }, get levels() { return levels; }, playLevel, winSpace: () => { if (space) onSpaceEvent('spaceDone', { won: true }); },
  project: (x, y, z = 0) => { const v = new THREE.Vector3(x, y, z).project(camera); return [(v.x + 1) / 2, (1 - v.y) / 2]; } };
