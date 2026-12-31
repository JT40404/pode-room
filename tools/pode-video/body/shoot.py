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
# his own media for cutaways: his token art and his character sheet
for src, dst in ((os.path.join(here, '..', 'pode-art.png'), 'art.png'), (os.path.join(here, '..', '..', '..', 'public', 'pode-sheet.webp'), 'sheet.webp')):
    if os.path.exists(src): shutil.copy(src, os.path.join(work, dst))
if J.get('svg'):
    sv = J['svg'] if 'xmlns=' in J['svg'] else J['svg'].replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"', 1)
    if 'width=' not in sv.split('>')[0]: sv = sv.replace('<svg', '<svg width="600" height="600"', 1)
    open(os.path.join(work, 'doodle.svg'), 'w').write(sv)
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
import re
moves = list(J.get('moves') or [])  # the page knows the powerbomb moves and his own clips; one it doesn't know is just ignored
beats = [{'move': 'lean_in', 't0': 0.2, 't1': LEAD + times[0][1] + 0.6}] if times else []
for i, (a, b) in enumerate(times):
    if i == 0: continue
    m = moves[i] if i < len(moves) and (moves[i] in MOVES or re.match(r'^[a-z_]{2,20}$|^own:\d+$', str(moves[i]))) else ('arms_up' if i == len(times) - 1 else 'none')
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
FX = {'zoom_punch', 'shake', 'deep_fry', 'laser_eyes', 'caption', 'dutch', 'flash', 'ominous', 'glitch', 'freeze', 'slowmo', 'rewind', 'vhs', 'mirror', 'clones', 'pixelate', 'spin', 'thermal', 'spotlight', 'letterbox', 'news', 'bass_boost', 'echo', 'airhorn', 'blueprint', 'card', 'chart', 'doodle', 'sticker', 'token_art', 'sheet'}
edits = []
for E in J.get('edits') or []:
    i, fx = E.get('line'), E.get('fx')
    if not (isinstance(i, int) and 0 <= i < len(times) and fx in FX): continue
    a, b = LEAD + times[i][0], LEAD + times[i][1]
    t0, t1 = {'zoom_punch': (b - 0.85, b + 0.35), 'flash': (a - 0.05, a + 0.4), 'freeze': (b - 0.1, b + 1.1), 'airhorn': (a - 0.05, a + 1.1), 'spin': (a, min(b, a + 1.6))}.get(fx, (a - 0.1, b + 0.25))
    edits.append({'fx': fx, 't0': round(max(0, t0), 3), 't1': round(min(DUR, t1), 3), 'text': str(E.get('text') or '')[:44], 'dir': str(E.get('dir') or 'up')})
# what's on screen for each line, from just before he says it to just before the next one, and the words themselves
visuals, subs = [], []
start = lambda i: LEAD + times[i][0] - 0.15
for V in J.get('visuals') or []:
    i = V.get('line')
    if not (isinstance(i, int) and 0 < i < len(times)): continue
    V = {**V, 't0': round(start(i), 3), 't1': round(start(i + 1) if i + 1 < len(times) else LEAD + times[i][1] + 0.7, 3)}
    if V.get('hold') and visuals and visuals[-1]['line'] == i - 1:  # the same picture on two lines running just stays up
        visuals[-1]['t1'] = V['t1']; visuals[-1]['line'] = i; continue
    if V.get('svg'):
        sv = V.pop('svg'); sv = sv if 'xmlns=' in sv else sv.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"', 1)
        sv = sv if 'width=' in sv.split('>')[0] else sv.replace('<svg', '<svg width="1200" height="1200"', 1)
        V['svgFile'] = f'draw{i}.svg'; open(os.path.join(work, V['svgFile']), 'w').write(sv)
    visuals.append(V)
for i, text in enumerate(lines):
    # short pieces, broken where he'd breathe: after a comma or a full stop when there's one, never leaving a word or two on its own
    ws = text.split(); a, b = LEAD + times[i][0], LEAD + times[i][1]; k = 0
    while k < len(ws):
        left = len(ws) - k; n = left
        if left > 13:
            stops = [q for q in range(4, 13) if ws[k + q - 1][-1] in ',.;:!?' and left - q >= 3]
            n = stops[-1] if stops else (left + 1) // 2 if left <= 24 else 11
        end = k + n >= len(ws)
        subs.append({'text': ' '.join(ws[k:k + n]), 't0': round(a + (b - a) * k / len(ws) - 0.05, 3), 't1': round(b + 0.14 if end else a + (b - a) * (k + n) / len(ws) - 0.05, 3)}); k += n
LOOK = J.get('look') if J.get('look') in ('vhs', 'black_and_white', 'film', 'night_vision', 'deep_fry', 'blueprint') else 'normal'
MUSIC = 'none'  # the keeper turned music off; music() stays for later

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
    if kind == 'whoosh':
        x = t(0.9); n = np.random.default_rng(4).normal(0, 1, len(x)); n = np.convolve(n, np.ones(25) / 25, 'same')
        return n * np.sin(np.pi * np.minimum(1, x / 0.9)) * 1.6 * np.exp(-x * 0.5)
    if kind == 'squeal':
        x = t(0.8); f = 900 + 1500 * x; return (np.sign(np.sin(2 * np.pi * np.cumsum(f) / sr)) * 0.12 + np.random.default_rng(5).normal(0, 0.08, len(x))) * np.exp(-x * 1.5)
    if kind == 'airhorn':
        out = np.zeros(int(sr * 1.1))
        for k, (st, ln) in enumerate(((0, 0.16), (0.2, 0.16), (0.42, 0.6))):
            x = t(ln); y = sum(2 * ((f * x) % 1) - 1 for f in (466, 554, 698)) / 3 * np.minimum(1, x * 60) * np.minimum(1, (ln - x) * 30)
            a = int(sr * st); out[a:a + len(y)] += np.tanh(y * 2.5) * 0.4
        return out
    if kind == 'stab':
        x = t(1.6); return sum(np.sin(2 * np.pi * f * x) for f in (110, 130.8, 164.8, 220)) / 4 * np.exp(-x * 2.2) * 0.6
    if kind == 'jingle':
        out = np.zeros(int(sr * 1.2))
        for st, f in ((0, 784), (0.18, 988), (0.36, 1175)):
            x = t(0.5); y = (np.sin(2 * np.pi * f * x) + 0.3 * np.sin(4 * np.pi * f * x)) * np.exp(-x * 6) * 0.3; a = int(sr * st); out[a:a + len(y)] += y
        return out
    if kind == 'rise' or kind == 'fall':
        x = t(1.0); f = 300 + (900 * x if kind == 'rise' else 900 * (1 - x)); return np.sin(2 * np.pi * np.cumsum(f) / sr) * 0.18 * np.exp(-x * 0.8)
    if kind == 'hiss':
        x = t(1.5); return np.random.default_rng(6).normal(0, 0.05, len(x))
    if kind == 'smash':  # through the glass: a low hit, then a spray of high bits
        x = t(1.5); rng = np.random.default_rng(9); hit = np.tanh(np.sin(2 * np.pi * np.cumsum(60 * np.exp(-x * 2) + 34) / sr) * np.exp(-x * 4) * 3) * 0.8
        g = np.diff(rng.normal(0, 1, len(x) + 1)) * np.exp(-x * 5) * 0.4; tink = np.zeros(len(x))
        for _ in range(26):
            a = int(rng.uniform(0.02, 0.9) * sr); q = t(0.12); y = np.sin(2 * np.pi * rng.uniform(2600, 7000) * q) * np.exp(-q * 40) * rng.uniform(0.05, 0.2); n = min(len(y), len(tink) - a); tink[a:a + n] += y[:n]
        return hit + g + tink
    if kind == 'pop':
        x = t(0.15); return np.sin(2 * np.pi * (600 - 3000 * x) * x) * np.exp(-x * 30) * 0.5
    return np.zeros(1)
SOUND = {'zoom_punch': 'boom', 'laser_eyes': 'boom', 'flash': 'ding', 'freeze': 'scratch', 'glitch': 'static', 'ominous': 'drone', 'shake': 'rumble',
         'slowmo': 'whoosh', 'rewind': 'squeal', 'airhorn': 'airhorn', 'spotlight': 'stab', 'news': 'jingle', 'vhs': 'hiss', 'card': 'pop', 'doodle': 'pop',
         'sticker': 'pop', 'token_art': 'ding', 'sheet': 'ding', 'clones': 'pop', 'spin': 'whoosh'}
mix = np.concatenate([np.zeros(int(sr * LEAD)), d.astype(np.float64), np.zeros(int(sr * 1.5))])
# his voice, bent where he asked: blown out (bass boost) or echoing
for E in edits:
    a, b = int(sr * E['t0']), min(len(mix), int(sr * E['t1']))
    if b <= a: continue
    if E['fx'] == 'bass_boost':
        seg = mix[a:b].copy(); low = np.convolve(seg, np.ones(40) / 40, 'same'); mix[a:b] = np.tanh((seg + low * 4) * 3) * 0.85
    if E['fx'] == 'echo':
        seg = mix[a:b].copy()
        for k, g in ((0.22, 0.45), (0.44, 0.25), (0.66, 0.12)):
            o = a + int(sr * k); n = min(len(seg), len(mix) - o)
            if n > 0: mix[o:o + n] += seg[:n] * g
# music under him, made fresh from nothing: quiet, and ducked while he talks
def music(kind, n):
    x = np.arange(n) / sr; bpm = {'lofi': 78, 'epic': 92, 'elevator': 104, 'tension': 70, 'chiptune': 140}[kind]; beat = 60 / bpm
    prog = {'lofi': [(220, 261.6, 329.6), (196, 246.9, 293.7), (174.6, 220, 261.6), (196, 246.9, 311.1)],
            'epic': [(110, 164.8, 220), (87.3, 130.8, 174.6), (130.8, 196, 261.6), (98, 146.8, 196)],
            'elevator': [(261.6, 329.6, 392, 493.9), (220, 261.6, 329.6, 392), (293.7, 349.2, 440, 523.3), (196, 246.9, 293.7, 349.2)],
            'tension': [(110, 130.8), (110, 116.5), (103.8, 123.5), (110, 130.8)],
            'chiptune': [(261.6, 329.6, 392), (220, 261.6, 329.6), (174.6, 220, 261.6), (196, 246.9, 293.7)]}[kind]
    bar = beat * 4; ci = (x // bar).astype(int) % len(prog); y = np.zeros(n)
    for k in range(len(prog[0])):
        f = np.array([c[k] for c in prog])[ci]; ph = 2 * np.pi * np.cumsum(f) / sr
        y += (np.sign(np.sin(ph)) * 0.5 if kind == 'chiptune' else np.sin(ph) + (0.3 * np.sin(2 * ph) if kind == 'elevator' else 0)) / len(prog[0])
    if kind == 'chiptune': y *= 0.5 + 0.5 * (((x / (beat / 2)) % 1) < 0.5)
    if kind == 'lofi': y = np.convolve(y, np.ones(30) / 30, 'same') + np.random.default_rng(7).normal(0, 0.03, n)
    if kind in ('lofi', 'epic', 'chiptune'):
        ph = (x % beat) / beat; kick = np.sin(2 * np.pi * (55 + 80 * np.exp(-ph * 25)) * ph * beat) * np.exp(-ph * 9); y += kick * (0.9 if kind == 'epic' else 0.5)
    if kind == 'tension': y *= 0.6 + 0.4 * np.sin(2 * np.pi * x / (beat * 2))
    return y / max(1e-6, np.abs(y).max())
if MUSIC != 'none':
    m = music(MUSIC, len(mix)); duck = np.repeat(np.concatenate([e, [0] * 60]), int(sr / FPS) + 1)[: len(mix)]
    duck = np.convolve(duck, np.ones(4000) / 4000, 'same'); mix += m * (0.16 - 0.09 * np.clip(duck, 0, 1)) * np.minimum(1, np.arange(len(mix)) / sr) * np.minimum(1, (len(mix) - np.arange(len(mix))) / sr / 1.5)
fxs = np.zeros(len(mix))  # the effects, kept apart from his voice until the end
if LOOK == 'vhs': mix += np.random.default_rng(8).normal(0, 0.012, len(mix))
for E in edits:
    k = SOUND.get(E['fx']) if E['fx'] != 'chart' else ('fall' if E['dir'] == 'down' else 'rise')
    if not k: continue
    at = int(sr * (E['t1'] - 0.35 if E['fx'] == 'zoom_punch' else E['t0'])); y = sfx(k)[: max(0, len(mix) - at)]
    if at >= 0: fxs[at:at + len(y)] += y
def rms(x, sec):  # how loud it is, moment to moment
    n = int(sr * sec); c = np.concatenate([[0.0], np.cumsum(x * x)]); i = np.arange(len(x)); a, b = np.maximum(0, i - n // 2), np.minimum(len(x), i + n // 2 + 1); return np.sqrt((c[b] - c[a]) / (b - a))
def blend(voice, fx, under=14.0):
    # his voice always wins. in 10 ms steps: wherever he's talking (from a quarter second before to a quarter second after, and across
    # the short breaths between words) the effects are held at least 14 dB under him. they only hit hard where he's really quiet
    H = sr // 100; N = int(np.ceil(len(voice) / H)); lev = lambda x: np.sqrt(np.pad(x, (0, N * H - len(x))).reshape(N, H).astype(float) ** 2 @ np.ones(H) / H)
    spread = lambda a, r, f: f(np.lib.stride_tricks.sliding_window_view(np.pad(a, r, 'edge'), 2 * r + 1), axis=1)
    v, f = lev(voice), lev(fx); speech = np.percentile(v[v > 0.05 * v.max()], 50) if v.max() > 0 else 0.0; talk = spread((v > 0.1 * v.max()).astype(float), 25, np.max) > 0 if v.max() > 0 else np.zeros(N, bool)
    peak = np.maximum(spread(f, 8, np.max), 1e-6); local = np.clip(spread(v, 30, np.mean), 0.45 * speech, speech); room = np.where(talk, local * 10 ** (-(under + 2) / 20), 0.9 * speech if speech else 0.5)
    g = np.minimum(np.where(talk, 0.6, 0.8), room / peak); g = spread(spread(g, 6, np.min), 6, np.mean)  # already down before he starts, eased so it never clicks
    y = fx * np.interp(np.arange(len(fx)), (np.arange(N) + 0.5) * H, g)
    said = v > 0.25 * speech
    if said.any(): print('voice over effects: %.0f dB on average, %.0f dB at the closest' % (20 * np.log10(speech / max(1e-6, np.sqrt(np.mean(lev(y)[said] ** 2)))), 20 * np.log10(speech / max(1e-6, lev(y)[said].max()))))
    out = voice + y; return out / max(1.0, np.abs(out).max() / 0.98)
said, mix = mix, blend(mix, fxs)
mixed = os.path.join(work, 'mixed.wav'); sf.write(mixed, mix.astype(np.float32), sr)

S = {'visuals': visuals, 'subs': subs, 'anims': J.get('anims') or [], 'look': LOOK, 'media': {'art': os.path.exists(os.path.join(work, 'art.png')), 'sheet': os.path.exists(os.path.join(work, 'sheet.webp')), 'doodle': bool(J.get('svg'))}, 'edits': edits, 'beats': beats, 'env': [round(x, 3) for x in e.tolist()], 'fps': FPS, 'tag': J.get('tag', ''), 'labels': labels}

srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=work))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
from playwright.async_api import async_playwright
chrome = next((c for c in ('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium') if os.path.exists(c)), None)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=chrome, args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        # the pages of his site he talks about, photographed now, as they are today (a page that won't load is drawn as its name)
        for V in [v for v in visuals if v.get('show') == 'page']:
            shot = os.path.join(work, f"shot_{V['page']}.jpg")
            if os.path.exists(shot): continue
            try:
                sp = await b.new_page(viewport={'width': 1200, 'height': 760}); await sp.goto(os.environ.get('PODE_SITE', 'https://www.podechan.org') + V['path'], timeout=45000, wait_until='domcontentloaded')
                await sp.wait_for_timeout(9000 if V['page'] in ('abode', 'mind', 'game', 'gym', 'robopode') else 4000); await sp.screenshot(path=shot, type='jpeg', quality=90, timeout=60000)
            except Exception as x: print('no picture of', V['page'], str(x)[:120])
            finally:
                try: await sp.close()
                except Exception: pass
        pg = await b.new_page(viewport={'width': 1080, 'height': 1080})
        errs = []; pg.on('pageerror', lambda x: errs.append(str(x)[:300]))
        await pg.goto(f'http://127.0.0.1:{srv.server_address[1]}/page.html'); await pg.evaluate('window.ready'); await pg.evaluate('(o) => window.setup(o)', S); await pg.wait_for_timeout(300)
        if errs: raise SystemExit('page error: ' + errs[0])
        # the sounds of his clips (the table going, him landing), now the page has timed them
        cues = await pg.evaluate('window.cues || []'); f2 = fxs.copy()
        for c in cues:
            at = int(sr * c['t']); y = sfx(c['kind'])[: max(0, len(f2) - at)]
            if at >= 0 and len(y): f2[at:at + len(y)] += y
        if cues: sf.write(mixed, blend(said, f2).astype(np.float32), sr)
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
