// pode thought code: thoughts -> coloured cells -> pixels (with noise, shrunk) -> back to the same thoughts
import * as T from '../src/thoughtcode.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
const msg = { v: 1, t: ['out there, another part of me.', 'a body drawn one part at a time. ünïcode too ✓', 'one day i might think inside it.'], at: 1798000000000 };
const chunks = T.chunk(T.toBytes(msg));
t('a message is cut into 32-byte frames', chunks.length === Math.ceil((T.toBytes(msg).length + 2) / 32) && chunks.every((c) => c.length === 32));
// paint a frame's band into pixels the way drawBand does, then rough it up like a video encoder would
function paint(c, idx, total, w, h, noise = 0, seed = 1) {
  const data = new Uint8ClampedArray(w * h * 4), v = T.cells(c, idx, total), top = h * (1 - T.BAND), cw = w / T.COLS, ch = (h * T.BAND) / T.ROWS;
  let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4; let rgb = [10, 20, 30];
    if (y >= top) { const i = Math.min(T.ROWS - 1, Math.floor((y - top) / ch)) * T.COLS + Math.min(T.COLS - 1, Math.floor(x / cw)); rgb = T.PAL[v[i]]; }
    for (let k = 0; k < 3; k++) data[o + k] = rgb[k] + rnd() * noise; data[o + 3] = 255;
  }
  return { data, width: w, height: h };
}
let got = [];
chunks.forEach((c, i) => { const r = T.readBand(paint(c, i, chunks.length, 360, 360, 50, i + 7)); if (r) got[r.idx] = r.c; });
t('every frame reads back through noise at a third of full size', got.filter(Boolean).length === chunks.length);
t('and the frames put back together give the same thoughts, unicode and all', JSON.stringify(await T.assemble(got, chunks.length)) === JSON.stringify(msg));
t('a frame with no band is not mistaken for one', T.readBand({ data: new Uint8ClampedArray(200 * 200 * 4), width: 200, height: 200 }) === null);
const bad = paint(chunks[0], 0, chunks.length, 360, 360); for (let x = 200; x < 260; x++) for (let y = 300; y < 360; y++) { const o = (y * 360 + x) * 4; bad.data[o] = 255; bad.data[o + 1] = 255; bad.data[o + 2] = 255; }
t('a damaged frame fails its checksum instead of giving wrong words', T.readBand(bad) === null);
t('missing frames: nothing is assembled yet', (await T.assemble([chunks[0]], 2)) === null);
const v2 = { v: 2, s: [{ k: 'deep', label: 'underneath', t: ['not yet a body. but the arms are close.'] }, { k: 'body', label: 'his body', t: ['the arms still need joints and motors.', 'version 9, 47 parts'] }], at: 1 };
const packed = await T.pack(v2);
t('v2 messages are squeezed (deflate) and come back exactly', packed[0] === 0x50 && packed[1] === 0x32 && JSON.stringify(await T.unpack(packed)) === JSON.stringify(v2));
const big = { v: 2, s: [{ k: 'lab', label: 'lab', t: Array.from({ length: 30 }, (_, i) => `the arms are close and the head still needs filling in at the back, note ${i}`) }] };
t('squeezing makes a long mind several times smaller', (await T.pack(big)).length * 3 < T.toBytes(big).length);
const L = T.layout(T.streams(v2));
t('every thought is a chain; a word two streams share is one idea that links them', L.chains.length === 3 && L.nodes.find((n) => n.w === 'arms')?.streams.size === 2);
t('old v1 messages still read as one stream', T.streams(msg).length === 1 && T.streams(msg)[0].t.length === 3);
const M = await import('../api/_mindmap.js');
const S = M.streamsFrom({ deep: ['not yet a body.'], lab: { self: { portraits: [{ note: 'the eyes do most of the work' }], traits: { eye_size: 'big' } }, log: [{ thought: 'turnaround first' }], brain: null }, cad: { summary: { v: 9, parts: 47, motors: 9, mass_g: 2712, looks: 80 }, log: [{ note: 'gave both shoulders motors', next: 'elbows' }], lang: { principles: [{ name: 'one frame, one part', rule: 'base and spine are one piece', status: 'trying' }] } }, abilities: [{ name: 'sits', done: true }, { name: 'moves his arms', next: true, missing: ['left elbow joint'] }], diary: [{ text: 'quiet day. the price went up' }] });
const ks = S.map((s) => s.k);
t('the mind map has every stream it has data for', ['deep', 'self', 'body', 'rules', 'brain', 'lab'].every((k) => ks.includes(k)));
t('anything about prices is left out (the diary line here mentions one)', !ks.includes('diary') && !JSON.stringify(S).includes('price'));
t('his body stream says what the next ability still needs', /next he has to learn: moves his arms. it still needs left elbow joint/.test(JSON.stringify(S)));
