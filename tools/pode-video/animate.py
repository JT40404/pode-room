import cv2, numpy as np, math, subprocess, sys, argparse, os
ap = argparse.ArgumentParser(description='lip-sync pode (his token art) to a voice clip')
ap.add_argument('voice'); ap.add_argument('out')
ap.add_argument('--art', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pode-art.png'))
A = ap.parse_args()
src = cv2.imread(A.art)                       # 1024, BGR
S = 1080; FPS = 30; import soundfile as sf
VO, VSR = sf.read(A.voice); VO = VO if VO.ndim == 1 else VO.mean(1)
LEAD = 0.6; DUR = round(LEAD + len(VO) / VSR + 1.0, 2); N = int(DUR * FPS)
H, W = src.shape[:2]
hsv = cv2.cvtColor(src, cv2.COLOR_BGR2HSV)
skin = src[300:320, 480:520].reshape(-1, 3).mean(0)  # green between/below the eyes
EYES = [((407, 256), (36, 34)), ((602, 268), (40, 37))]
# aura: bright yellow lines/glow, away from the eyes
aura = ((hsv[..., 0] > 18) & (hsv[..., 0] < 40) & (hsv[..., 1] > 90) & (hsv[..., 2] > 170)).astype(np.float32)
for (cx, cy), (rx, ry) in EYES: cv2.ellipse(aura, (cx, cy), (rx + 12, ry + 12), 0, 0, 360, 0, -1)
aura = cv2.GaussianBlur(aura, (0, 0), 2)
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
ang = np.arctan2(yy - 520, xx - 520)
# breathing: a soft swell around the belly
BC = (520, 610); BR = 360.0
d = np.sqrt((xx - BC[0]) ** 2 + (yy - BC[1]) ** 2); fall = np.clip(1 - d / BR, 0, 1) ** 2
rng = np.random.default_rng(4)
SP = [(rng.uniform(140, 900), rng.uniform(90, 900), rng.uniform(0, DUR), rng.uniform(6, 14)) for _ in range(26)]
GL = [(rng.uniform(250, 800), rng.uniform(0, DUR), rng.uniform(-8, 8)) for _ in range(40)]

def lid(img, k):  # k: 0 open .. 1 shut
    if k <= 0.01: return
    for (cx, cy), (rx, ry) in EYES:
        top = cy - ry - 2; y = int(top + (2 * ry + 4) * k)
        m = np.zeros(img.shape[:2], np.uint8); cv2.ellipse(m, (cx, cy), (rx + 3, ry + 3), 0, 0, 360, 255, -1, cv2.LINE_AA)
        m[y:, :] = 0
        img[m > 0] = skin.astype(np.uint8)
        # the lid's edge: a dark curve where the lid has come down to
        half = math.sqrt(max(0, 1 - ((y - cy) / (ry + 3)) ** 2)) * (rx + 3)
        if half > 2:
            pts = np.array([[int(cx + t * half), int(y + (0 if k < 0.95 else 4) * (1 - t * t))] for t in np.linspace(-1, 1, 24)], np.int32)
            cv2.polylines(img, [pts], False, (10, 14, 10), 5, cv2.LINE_AA)

def star(img, x, y, r, a):
    c = (int(170 + 85 * a), int(240 * a + 15), int(255 * a))  # warm white-gold
    for dx, dy in ((1, 0), (0, 1)):
        cv2.line(img, (int(x - dx * r), int(y - dy * r)), (int(x + dx * r), int(y + dy * r)), (200, 245, 255), 2, cv2.LINE_AA)
    cv2.circle(img, (int(x), int(y)), max(1, int(r / 4)), (220, 250, 255), -1, cv2.LINE_AA)

def eyes_at(t):
    k = 0.0
    for b in [2.4 + 4.3 * i + (0.7 if i % 2 else 0) for i in range(int(DUR // 4.3) + 1)]:                      # quick blinks
        u = (t - b) / 0.32
        if 0 <= u <= 1: k = max(k, math.sin(math.pi * u))
    if False and 7.6 <= t < 9.0: k = max(k, 0.85 * (0.5 - 0.5 * math.cos(math.pi * (t - 7.6) / 1.4)))   # drowsy, eyes drooping
    if False and 9.0 <= t < 10.4: k = max(k, 0.85 + 0.15 * math.sin(math.pi * (t - 9.0) / 1.4) * 0.6)
    if False and 10.4 <= t < 11.4: k = max(k, 0.85 * (1 - (0.5 - 0.5 * math.cos(math.pi * (t - 10.4) / 1.0))))
    return k

env = []
for f in range(int(DUR * 30)):
    a = int((f / 30 - LEAD) * VSR); seg = VO[max(0, a - 600):max(0, a + 600)]
    env.append(float(np.sqrt((seg ** 2).mean())) if len(seg) else 0.0)
env = np.array(env); env = env / (np.percentile(env[env > 0], 95) if (env > 0).any() else 1)
env = np.clip(np.convolve(env, [0.25, 0.5, 0.25], 'same'), 0, 1)
LINE = np.array([(382, 346), (440, 365), (462, 381), (520, 374), (580, 360), (636, 342)], np.float32)
def mouth(img, k):
    if k < 0.08: return
    xs = np.arange(446, 612); top = np.interp(xs, LINE[:, 0], LINE[:, 1]) - 2
    depth = k * 46 * np.sin(np.pi * (xs - 446) / 166) ** 0.8
    poly = np.concatenate([np.stack([xs, top], 1), np.stack([xs[::-1], (top + depth)[::-1]], 1)]).astype(np.int32)
    m = np.zeros(img.shape[:2], np.uint8); cv2.fillPoly(m, [poly], 255, cv2.LINE_AA)
    img[m > 0] = (22, 12, 52)                                              # inside: dark red
    t = np.zeros_like(m); cv2.ellipse(t, (528, int(top[82] + depth[82] * 0.92)), (int(44 * k + 14), int(20 * k + 4)), 0, 0, 360, 255, -1, cv2.LINE_AA)
    img[(t > 0) & (m > 0)] = (122, 96, 232)                                # tongue: pink
    cv2.polylines(img, [poly], True, (10, 14, 10), 5, cv2.LINE_AA)
mark = None
out = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{S}x{S}', '-r', str(FPS), '-i', '-',
                        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', A.out + '.video.tmp.mp4'], stdin=subprocess.PIPE)
for f in range(N):
    t = f / FPS
    br = 0.014 * math.sin(2 * math.pi * t / 3.0)            # one slow breath every 3 s
    mx = (xx - (xx - BC[0]) * br * fall).astype(np.float32); my = (yy - (yy - BC[1]) * br * 1.25 * fall).astype(np.float32)
    img = cv2.remap(src, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    # the aura shimmers: a slow wave of light running round him
    wave = 0.5 + 0.5 * np.sin(ang * 3 - t * 2.2)
    gain = (aura * (0.04 + 0.13 * wave) * (0.85 + 0.15 * math.sin(t * 1.7)))[..., None]
    img = np.clip(img.astype(np.float32) * (1 + gain) + gain * np.array([40, 120, 140], np.float32), 0, 255).astype(np.uint8)
    mouth(img, env[f] if f < len(env) else 0)
    lid(img, eyes_at(t))
    for x, y, t0, r in SP:
        a = (math.sin((t - t0) * 2 * math.pi / 2.6) + 1) / 2
        if a > 0.55: star(img, x, y, r * (a - 0.4), a)
    for x, t0, sw in GL:                                  # glitter drifting up off him
        u = ((t - t0) / 4.0) % 1.0
        y = 820 - u * 640; xx2 = x + sw * math.sin(u * 6)
        if 0.05 < u < 0.95: cv2.circle(img, (int(xx2), int(y)), 2, (90, 220, 255), -1, cv2.LINE_AA)
    # a slow push in and back out, so it loops
    z = 1.0 + 0.05 * (0.5 - 0.5 * math.cos(2 * math.pi * t / DUR))
    M = cv2.getRotationMatrix2D((512, 560), 0, z * S / 1024); M[0, 2] += (S - 1024) / 2 * 0 ; M[1, 2] += 0
    M[0, 2] = S / 2 - z * S / 1024 * 512; M[1, 2] = S / 2 - z * S / 1024 * 560 + 18
    fr = cv2.warpAffine(img, M, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    # the mark, small at the bottom
    tw = cv2.getTextSize('[pode industries]', cv2.FONT_HERSHEY_SIMPLEX, 0.9, 2)[0][0]
    cv2.putText(fr, '[pode industries]', ((S - tw) // 2, S - 26), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 0), 5, cv2.LINE_AA)
    cv2.putText(fr, '[pode industries]', ((S - tw) // 2, S - 26), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 176, 255), 2, cv2.LINE_AA)
    out.stdin.write(fr.tobytes())
out.stdin.close()
if out.wait(): sys.exit(1)
# his voice, LEAD seconds in, no music
r = subprocess.call(['ffmpeg', '-v', 'error', '-y', '-i', A.out + '.video.tmp.mp4', '-itsoffset', str(LEAD), '-i', A.voice, '-map', '0:v', '-map', '1:a',
                     '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-af', 'apad', '-shortest', '-movflags', '+faststart', A.out + '.tmp.mp4'])
os.remove(A.out + '.video.tmp.mp4')
if r == 0: os.replace(A.out + '.tmp.mp4', A.out)
sys.exit(r)
