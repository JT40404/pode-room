# pode's joke video with his robot body: his current CAD model (from the body lab) acts out the joke, one move per line.
# usage: python3 shoot.py job.json voice.wav out.mp4 [--stills 3,15,21]
#   job.json: {"lines": [...], "moves": [one per line], "labels": [{"line": i, "text": "..."}], "spec": {...}, "tag": "..."}
#   voice.wav and voice.times.json come from ../voice.py
# needs: a bundle.js made from render.js (esbuild), python playwright, google-chrome, ffmpeg
import asyncio, base64, json, sys, subprocess, http.server, threading, os, functools, shutil, tempfile
import numpy as np, soundfile as sf

job, voice, outp = sys.argv[1], sys.argv[2], sys.argv[3]
stills = sys.argv[sys.argv.index('--stills') + 1].split(',') if '--stills' in sys.argv else None
here = os.path.dirname(os.path.abspath(__file__))
J = json.load(open(job))
work = tempfile.mkdtemp()
for f in ('page.html', 'bundle.js'): shutil.copy(os.path.join(here, f), work)
json.dump({'spec': J['spec']}, open(os.path.join(work, 'spec.json'), 'w'))

LEAD, FPS = 0.6, 30
d, sr = sf.read(voice); d = d if d.ndim == 1 else d.mean(1)
DUR = round(LEAD + len(d) / sr + 1.0, 2); N = int(DUR * FPS)
env = []
for i in range(N):
    t = i / FPS - LEAD; a = int(t * sr); b = int((t + 1 / FPS) * sr)
    env.append(0.0 if a < 0 or a >= len(d) else float(np.sqrt((d[a:b] ** 2).mean())))
e = np.array(env); pos = e[e > 0]; e = np.clip(e / (np.percentile(pos, 95) if len(pos) else 1), 0, 1); e = np.convolve(e, [.25, .5, .25], 'same')

# when each line is said (from voice.py), else spread evenly
tp = os.path.splitext(voice)[0] + '.times.json'
times = json.load(open(tp)) if os.path.exists(tp) else None
lines = J.get('lines') or []
if not times or len(times) != len(lines):
    step = (len(d) / sr) / max(1, len(lines)); times = [[i * step, (i + 1) * step] for i in range(len(lines))]
MOVES = {'lean_in', 'lift_leg', 'arms_up', 'side_eye', 'tip_over', 'head_shake', 'xray', 'bounce', 'show_off', 'none'}
moves = list(J.get('moves') or [])
beats = [{'move': 'lean_in', 't0': 0.2, 't1': LEAD + times[0][1] + 0.6}] if times else []
for i, (a, b) in enumerate(times):
    if i == 0: continue
    m = moves[i] if i < len(moves) and moves[i] in MOVES else ('arms_up' if i == len(times) - 1 else 'none')
    if m == 'none': continue
    t0, t1 = LEAD + a - 0.15, LEAD + b + 0.35
    beats.append({'move': m, 't0': t0, 't1': t1, 'a': 0.3 if m == 'tip_over' else 0.6 if m == 'xray' else 0.35})
    if m == 'arms_up' and i == len(times) - 1: beats.append({'move': 'bounce', 't0': t0, 't1': t1})
beats.append({'move': 'pull_out', 't0': DUR - 3, 't1': DUR + 1, 'a': 1.5})
labels = []
for L in J.get('labels') or []:
    i = L.get('line')
    if isinstance(i, int) and 0 < i < len(times) and L.get('text'):
        labels.append({'text': str(L['text'])[:34], 't0': LEAD + times[i][0] + 0.2, 't1': LEAD + times[i][1] + 0.5, 'y': 160 if moves[i:i + 1] != ['xray'] else 920})
# his edits: what he picked for each line, timed to it. most cover the line; a zoom punch or flash hits its end or start
FX = {'zoom_punch', 'shake', 'deep_fry', 'laser_eyes', 'caption', 'dutch', 'flash', 'ominous', 'glitch', 'freeze'}
edits = []
for E in J.get('edits') or []:
    i, fx = E.get('line'), E.get('fx')
    if not (isinstance(i, int) and 0 <= i < len(times) and fx in FX): continue
    a, b = LEAD + times[i][0], LEAD + times[i][1]
    t0, t1 = {'zoom_punch': (b - 0.85, b + 0.35), 'flash': (a - 0.05, a + 0.4), 'freeze': (b - 0.1, b + 1.1)}.get(fx, (a - 0.1, b + 0.25))
    edits.append({'fx': fx, 't0': round(max(0, t0), 3), 't1': round(min(DUR, t1), 3), 'text': str(E.get('text') or '')[:30]})

# his sound effects, made here from nothing (no samples): a deep boom, a ding, a record scratch, static, a drone, a rumble
def sfx(kind):
    t = lambda d: np.arange(int(sr * d)) / sr
    if kind == 'boom':
        x = t(1.4); f = 70 * np.exp(-x * 1.8) + 32; y = np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-x * 2.6); return np.tanh(y * 3) * 0.9
    if kind == 'ding':
        x = t(1.2); return (np.sin(2 * np.pi * 1760 * x) + 0.5 * np.sin(2 * np.pi * 2637 * x)) * np.exp(-x * 4) * 0.35
    if kind == 'scratch':
        x = t(0.45); f = 300 + 900 * np.abs(np.sin(2 * np.pi * 4.5 * x)); n = np.random.default_rng(1).normal(0, 1, len(x)) * 0.4
        return (np.sin(2 * np.pi * np.cumsum(f) / sr) * 0.5 + n) * np.exp(-x * 3) * 0.5
    if kind == 'static':
        x = t(0.5); return np.random.default_rng(2).normal(0, 1, len(x)) * 0.22 * (np.sin(2 * np.pi * 23 * x) > 0)
    if kind == 'drone':
        x = t(2.6); return (np.sin(2 * np.pi * 55 * x) + 0.6 * np.sin(2 * np.pi * 58.3 * x)) * np.minimum(1, x * 2) * np.exp(-np.maximum(0, x - 1.8) * 3) * 0.28
    if kind == 'rumble':
        x = t(1.0); return np.convolve(np.random.default_rng(3).normal(0, 1, len(x)), np.ones(60) / 60, 'same') * 2.2 * np.exp(-x * 2.5)
    return np.zeros(1)
SOUND = {'zoom_punch': 'boom', 'laser_eyes': 'boom', 'flash': 'ding', 'freeze': 'scratch', 'glitch': 'static', 'ominous': 'drone', 'shake': 'rumble'}
mix = np.concatenate([np.zeros(int(sr * LEAD)), d.astype(np.float64), np.zeros(int(sr * 1.5))])
for E in edits:
    k = SOUND.get(E['fx'])
    if not k: continue
    at = int(sr * (E['t1'] - 0.35 if E['fx'] == 'zoom_punch' else E['t0'])); y = sfx(k)[: max(0, len(mix) - at)]
    if at >= 0: mix[at:at + len(y)] += y
mix = mix / max(1.0, np.abs(mix).max() / 0.98)
mixed = os.path.join(work, 'mixed.wav'); sf.write(mixed, mix.astype(np.float32), sr)

S = {'edits': edits, 'beats': beats, 'env': [round(x, 3) for x in e.tolist()], 'fps': FPS, 'tag': J.get('tag', ''), 'labels': labels}

srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=work))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
from playwright.async_api import async_playwright
chrome = next((c for c in ('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium') if os.path.exists(c)), None)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=chrome, args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1080, 'height': 1080})
        errs = []; pg.on('pageerror', lambda x: errs.append(str(x)[:300]))
        await pg.goto(f'http://127.0.0.1:{srv.server_address[1]}/page.html'); await pg.evaluate('window.ready'); await pg.evaluate('(o) => window.setup(o)', S)
        if errs: raise SystemExit('page error: ' + errs[0])
        if stills:
            for t in stills:
                dd = await pg.evaluate(f'window.frame({t})'); open(f'{os.path.splitext(outp)[0]}_{float(t):05.1f}.jpg', 'wb').write(base64.b64decode(dd.split(',')[1]))
            await b.close(); return
        tmp = os.path.join(work, 'v.mp4')
        ff = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'image2pipe', '-framerate', str(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', tmp], stdin=subprocess.PIPE)
        for i in range(N):
            dd = await pg.evaluate(f'window.frame({i / FPS})'); ff.stdin.write(base64.b64decode(dd.split(',')[1]))
        ff.stdin.close()
        if ff.wait(): raise SystemExit('ffmpeg failed')
        await b.close()
        part = outp + '.part.mp4'
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-i', mixed, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', 'apad', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', part])
        if r.returncode: raise SystemExit('mux failed')
        os.replace(part, outp); print(f'{outp}: {DUR} s, {len(beats)} moves, {len(edits)} edits')
asyncio.run(main())
