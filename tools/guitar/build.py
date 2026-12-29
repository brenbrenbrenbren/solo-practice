"""Makes public/guitar/ from Meta Steel Guitar (CC0): python3 tools/guitar/build.py <folder holding its ogg/ folder>

One recording for every string and fret, at two strengths. Each is trimmed to its attack, tuned, brought to the same
loudness as its neighbours, and shortened. Nothing is moved to another pitch. Needs numpy and ffmpeg.
"""
import re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np

SR, FRETS, LONG = 48000, 19, 4.5
NOTE = dict(C=0, Cs=1, D=2, Ds=3, E=4, F=5, Fs=6, G=7, Gs=8, A=9, As=10, B=11)
OPEN = dict(LowE=(0, 40), A=(1, 45), D=(2, 50), G=(3, 55), B=(4, 59), HighE=(5, 64))
source, out = Path(sys.argv[1]), Path('public/guitar')
out.mkdir(parents=True, exist_ok=True)

def cents(x, midi):
    part = x[int(.2 * SR):int(1.2 * SR)]
    s, f = np.abs(np.fft.rfft(part * np.hanning(len(part)), 1 << 19)), np.fft.rfftfreq(1 << 19, 1 / SR)
    f0, found = 440 * 2 ** ((midi - 69) / 12), []
    for h in (1, 2, 3):
        i = np.argmax(s * ((f > f0 * h * .965) & (f < f0 * h * 1.035)))
        found.append((s[i], 1200 * np.log2(f[i] / (f0 * h))))
    return max(found)[1]

def loudness(x):
    # The first 0.4 s, with the lows turned down as the ear does.
    s, f = np.fft.rfft(x[:int(.4 * SR)]), np.fft.rfftfreq(int(.4 * SR), 1 / SR)
    return 10 * np.log10(np.mean(np.abs(np.fft.irfft(s * (f ** 2 / (f ** 2 + 180 ** 2)))) ** 2))

def one(path):
    string, layer, name, octave = re.search(r'String(\w+)_Vel0(\d)_([A-G]s?)(\d)_', path.name).groups()
    s, low = OPEN[string]
    midi = 12 * (int(octave) + 1) + NOTE[name]
    if layer == '3' or midi - low > FRETS: return None
    x = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout, np.float32).astype(float)
    x = x[max(0, np.argmax(np.abs(x) > np.abs(x).max() * .06) - int(.004 * SR)):]
    off = cents(x, midi)
    if abs(off) > 5:
        t = np.arange(0, len(x) - 1, 2 ** (-off / 1200))
        x = np.interp(t, np.arange(len(x)), x)
    x = x[:int(LONG * SR)]
    x[:96] *= np.linspace(0, 1, 96)
    fade = min(len(x), int(.6 * SR))
    x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
    x *= 10 ** ((-25 - loudness(x)) / 20)
    peak = np.abs(x).max()
    if peak > .95: x *= .95 / peak
    to = out / f's{s}-f{midi - low}-{"soft" if layer == "1" else "full"}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-i', '-', '-b:a', '96k', to], input=x.astype(np.float32).tobytes(), check=True)
    return to.name, off, peak

with ThreadPoolExecutor(4) as pool: done = [d for d in pool.map(one, sorted((source / 'ogg').glob('*.ogg'))) if d]
print(len(done), 'recordings; retuned', sum(abs(d[1]) > 5 for d in done), '; loudest peak held back', sum(d[2] > .95 for d in done), max(d[2] for d in done))
