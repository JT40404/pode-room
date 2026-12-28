// tilt to move: the lean is right however the phone is held, he doesn't stutter, and iPhones are asked first
const { lean, steer, createTilt, TILT } = await import('../src/pb/tilt.js');
let n = 0, bad = 0; const t = (name, ok) => { n++; if (!ok) bad++; console.log((ok ? 'ok ' : 'FAIL ') + name); };
const near = (a, b, e = 0.6) => Math.abs(a - b) <= e;
t('flat on a table: level is zero, right edge down is right, left edge down is left', near(lean(0, 0), 0) && near(lean(0, 15), 15) && near(lean(0, -15), -15));
t('leaned back 50 degrees, the way people hold it: still zero when level, right is right', near(lean(50, 0), 0) && lean(50, 25) > 10 && lean(50, -25) < -10);
// held upright and turned like a steering wheel: near upright the phone's own angles jump, the lean must not
t('upright and turned like a wheel, right and left', near(lean(75, 90), 15, 0.6) && near(lean(75, -90), -15, 0.6) && Math.abs(lean(90, 40)) < 0.1);
t('on its side, both ways round', near(lean(0, -45, 90), 0) && lean(-15, -45, 90) * lean(15, -45, 90) < 0 && lean(15, -45, 90) > 0 && lean(-15, 45, 270) > 0 && near(lean(0, 45, 270), 0));
t('starts past 8 degrees, keeps going until 4.5, and switches sides', steer(7) === 0 && steer(9) === 1 && steer(6, 1) === 1 && steer(3, 1) === 0 && steer(-9, 1) === -1 && steer(-6, 0) === 0);
const phone = (ask) => { const L = {}, box = {}; function D() {} if (ask) D.requestPermission = async () => ask; return { DeviceOrientationEvent: D, matchMedia: () => ({ matches: true }), screen: { orientation: { angle: 0 } }, localStorage: { getItem: (k) => box[k] ?? null, setItem: (k, v) => { box[k] = v; } }, addEventListener: (k, f) => { L[k] = f; }, removeEventListener: (k) => { delete L[k]; }, L, box }; };
const hold = (w, gamma, k = 40) => { for (let i = 0; i < k; i++) { hold.t = (hold.t || 0) + 16; w.L.deviceorientation?.({ beta: 40, gamma, timeStamp: hold.t }); } };
{ const w = phone(), T = createTilt({ win: w }); await T.toggle(); hold(w, 8); const still = T.keys(); hold(w, 30); const r = T.keys(); hold(w, -20); const l = T.keys(); hold(w, 8); const back = T.keys();
  t('however it is held at the start is straight, then leaning walks him both ways and levelling stops him', !still.left && !still.right && r.right === 1 && !r.left && l.left === 1 && !l.right && !back.left && !back.right); 
  t('the choice is remembered', w.box['pode-pb-tilt'] === '1' && createTilt({ win: w }).wanted); T.set(false); hold(w, 40); t('switching it off lets go of him', !T.on && !T.keys().right); }
{ let why = ''; const w = phone('denied'), T = createTilt({ win: w, onFail: (x) => { why = x; } }); await T.toggle(); t('an iPhone that says no goes back to the arrows', !T.on && !T.wanted && why === 'denied' && !w.L.deviceorientation); }
{ const w = phone('granted'), T = createTilt({ win: w }); await T.toggle(); hold(w, 0); t('an iPhone that says yes works', T.on); T.stop(); }
{ const w = phone(); w.matchMedia = () => ({ matches: false }); t('computers never see it', !createTilt({ win: w }).supported); }
console.log(`${n - bad} passed, ${bad} failed`); if (bad) process.exitCode = 1;
