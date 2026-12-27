# pode's voice for a joke video: each line voiced in turn with a short pause after it, written to one wav.
# usage: python3 voice.py lines.txt voice.wav   (one spoken line per line of lines.txt; the first is "listen to me.")
# needs: pip install --break-system-packages kokoro-onnx soundfile, and the two model files in ~/tts (see SKILL.md)
import sys, os
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro

lines = [l.strip() for l in open(sys.argv[1]) if l.strip()]
out_path = sys.argv[2]
d = os.path.expanduser('~/tts')
k = Kokoro(os.path.join(d, 'kokoro-v1.0.onnx'), os.path.join(d, 'voices-v1.0.bin'))
VOICE, SPEED = os.environ.get('PODE_VOICE', 'am_onyx'), float(os.environ.get('PODE_SPEED', '1.08'))
parts, sr = [], 24000
for i, line in enumerate(lines):
    s, sr = k.create(line, voice=VOICE, speed=SPEED, lang='en-us')
    parts.append(s)
    if i < len(lines) - 1: parts.append(np.zeros(int(sr * (0.6 if i == 0 else 0.32)), np.float32))  # a beat after "listen to me."
sf.write(out_path, np.concatenate(parts), sr)
print(f'{out_path}: {sum(len(p) for p in parts) / sr:.1f} s')
