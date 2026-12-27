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
S = {'beats': beats, 'env': [round(x, 3) for x in e.tolist()], 'fps': FPS, 'tag': J.get('tag', ''), 'labels': labels}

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
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-itsoffset', str(LEAD), '-i', voice, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', 'apad', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', part])
        if r.returncode: raise SystemExit('mux failed')
        os.replace(part, outp); print(f'{outp}: {DUR} s, {len(beats)} moves')
asyncio.run(main())
