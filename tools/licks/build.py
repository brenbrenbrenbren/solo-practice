"""Turns the licks in licks/ into what the app plays: npm run licks [-- lick-id …] [--tab]

--tab rewrites the tab and words and leaves the audio alone. docs/adding-a-lick.md has the format. The playing is
never rebuilt: A is reached, and other keys and the slow take are made, by moving the whole recording, and only as
far as REACH.
"""
import json, re, shutil, subprocess, sys, tempfile
from itertools import combinations
from pathlib import Path

import numpy as np
import soundfile as sf
from fingering import NAMES, TONIC, finger
from scipy import signal
from tab import tex_of

SR = 44100
REACH = 3      # semitones from what was played
SLOW = .65
HOW = {'slide': 'slide', 'hammer': 'hammer', 'pull': 'pull', 'hammer-on': 'hammer', 'pull-off': 'pull'}


def pc(name):
    return (TONIC[name[0]] + {'b': -1, '#': 1}.get(name[1:2], 0)) % 12


def moved(chord, by):
    root, rest = re.match(r'([A-G][#b]?)(.*)', chord).groups()
    rest = re.sub(r'/([A-G][#b]?)', lambda m: '/' + NAMES[(pc(m[1]) + by) % 12], rest)
    return NAMES[(pc(root) + by) % 12] + rest


def load(path, n=None):
    x, sr = sf.read(path, always_2d=True, dtype='float64')
    x = x[:, :2] if x.shape[1] > 1 else np.repeat(x, 2, 1)
    if sr != SR: x = signal.resample_poly(x, SR, sr, axis=0)
    return x.T if n is None else np.pad(x.T, ((0, 0), (0, max(0, n - x.shape[0]))))[:, :n]


def bend_time(x, speed, semitones):
    """The whole recording slower or in another key. It is wrapped round first, so the loop still closes."""
    n, pad = x.shape[1], SR
    if speed == 1 and semitones == 0: return x
    with tempfile.TemporaryDirectory() as t:
        sf.write(f'{t}/a.wav', np.concatenate([x[:, -pad:], x, x[:, :pad]], 1).T, SR, subtype='FLOAT')
        subprocess.run(['rubberband', '-q', '-3', '--centre-focus', '-t', str(1 / speed), '-p', str(semitones), f'{t}/a.wav', f'{t}/b.wav'], check=True, stderr=subprocess.DEVNULL)
        y = sf.read(f'{t}/b.wav', always_2d=True)[0].T
    a, want = round(pad / speed), round(n / speed)
    out, f = y[:, a:a + want].copy(), int(.01 * SR)
    fade = np.linspace(0, 1, f)  # the end runs into the sound before the start
    out[:, -f:] = out[:, -f:] * (1 - fade) + y[:, a - f:a] * fade
    return out


def write(y, path):
    """A click 0.1 s in marks where the file starts, because decoders add different amounts of silence."""
    head = np.zeros((2, int(.25 * SR))); head[:, int(.1 * SR)] = .95
    wav = path.with_suffix('.wav')
    head[:, int(.15 * SR):] = y[:, int(.15 * SR) - head.shape[1]:]  # the end leads into the start, and the start follows the end
    sf.write(wav, np.concatenate([head, y, y[:, :3000]], 1).T, SR, subtype='PCM_24')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '160k', path], check=True)
    wav.unlink()


def grid(meta):
    """Notes placed on their bars and rounded to the nearest sixteenth, triplet or thirty-second, for the tab only."""
    lines, beats, out = meta['lines'], meta['beats'], []
    for t, d, s, f, bend, how in meta['notes']:
        bar = max(0, min(len(lines) - 2, int(np.searchsorted(lines, t + .03, 'right')) - 1))
        beat = (lines[bar + 1] - lines[bar]) / beats
        out.append(dict(bar=bar, b=max(0, (t - lines[bar]) / beat), d=d / beat, s=s, fret=f, bend=bend or (.5 if 'curl' in how else 0),
                        how=next((v for k, v in HOW.items() if k in how), 'pick'), vib='vibrato' in how, release='release' in how))
    clean = []
    for bar in range(len(lines) - 1):
        mine = [n for n in out if n['bar'] == bar]
        taken = set()
        for beat in range(beats):
            here = [n for n in mine if (beat - .06 if beat else -1) <= n['b'] < beat + .94 or (beat == beats - 1 and n['b'] >= beat)]
            def place(step):
                """The closest different spots in the beat, in order."""
                room = range(round(1 / step))
                if len(here) > len(room): return 9, []
                spots = min(combinations(room, len(here)), key=lambda ks: sum((n['b'] - beat - k * step) ** 2 for n, k in zip(here, ks)))
                off = sum((n['b'] - beat - k * step) ** 2 for n, k in zip(here, spots))
                return off * 100 / max(1, len(here)) + {.5: -.05, .25: 0, 1 / 3: .15, .125: .4, 1 / 6: .5}[step], [beat + k * step for k in spots]
            if not here: continue
            _, spots = min((place(st) for st in (.5, .25, 1 / 3, .125, 1 / 6)), key=lambda x: x[0])
            for n, b in zip(here, spots): n['b'] = b
        clean += sorted(mine, key=lambda n: n['b'])
    for n in clean:  # held until the next one, unless there is a real silence
        later = [m['b'] for m in clean if m['bar'] == n['bar'] and m['b'] > n['b'] + .01]
        gap = (min(later) if later else beats) - n['b']
        beat_end = np.floor(n['b'] + .01) + 1 - n['b']
        n['d'] = gap if n['d'] > gap - .45 else max(beat_end, round(n['d'] - beat_end) + beat_end) if gap > beat_end else gap
    return clean


def read_lick(folder):
    m = json.loads((folder / 'lick.json').read_text())
    return dict(m, lines=[*m['bar_starts'], m['length_seconds']], beats=m['beats_per_bar'], notes=[(t, d, int(s), int(f), b, h) for t, d, s, f, b, h in m['notes']])


def make(folder, out, sound=True):
    meta = read_lick(folder)
    lines, lid = meta['lines'], folder.name
    n = round((lines[-1] - lines[0]) * SR)
    tracks = {'lead': load(folder / 'lead.wav', n)}
    if (folder / 'band.wav').exists(): tracks['backing-0'] = load(folder / 'band.wav', n)
    home = (9 - pc(meta['key']) + 6) % 12 - 6
    if abs(home) > REACH: return print('left out, too far from A:', lid, meta['key'])
    shifts = [k for k in range(-6, 7) if abs(home + k) <= REACH]
    dest = Path(out) / lid
    dest.mkdir(parents=True, exist_ok=True)
    for k in shifts if sound else ():
        for speed in (1, SLOW):
            for name, x in tracks.items():
                y = bend_time(x, speed, home + k)
                write(y * min(1, .97 / np.abs(y).max()), dest / f"{'slow-' if speed < 1 else ''}{f'key{k}-' if k else ''}{name}.mp3")
    notes, beats, bars = grid(meta), meta['beats'], len(lines) - 1
    tabs = {}
    for k in shifts:
        got = finger(notes, beats, home + k) if home + k else (0, notes)
        if got: tabs[k] = got[1]
    lick = dict(bars=[None] * bars, beats=beats)
    chords = [' '.join(moved(c, home) for c in bar.split()) for bar in meta.get('chords') or []]
    tex = lambda ns: tex_of(lick, ns) if notes else ''
    home_notes = tabs.get(0, notes)
    cells = [[[round(x['b'] / beats * 16, 3), x['s'], x['fret'], round(x['d'] / beats * 16, 3), x['bend'], 0] for x in home_notes if x['bar'] == b] for b in range(bars)]
    pack = dict(id=lid, kind='recording', voice='electric', name=meta['by'], title=meta['title'], tip=meta['teaches'], skill=meta['skill'], slow=SLOW, shifts=[k for k in shifts if k and (k in tabs or not notes)],
                tempo=round(meta['tempo']), key='A' + ('m' if re.search(r'm(?!aj)', meta['key']) else ''), bars=bars, chart=[re.sub(r':[\d.]+', '', c) for c in chords], timed=chords,
                backings=int('backing-0' in tracks), draft='DRAFT' in meta['tab_status'], credit=meta['credit'], lines=[round(t - lines[0], 5) for t in lines], players=[],
                phrases=[{'from': 0, 'bars': bars, 'octave': 0, 'tex': tex(home_notes), 'keys': {k: tex(v) for k, v in tabs.items() if k}, 'cells': cells}])
    (dest / 'index.json').write_text(json.dumps(pack, ensure_ascii=False))
    print(lid, meta['key'], '->', pack['key'], 'keys', shifts, f'{n / SR:.1f}s', 'peak', round(float(np.abs(tracks['lead']).max()), 2))


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[2]
    src, out = root / 'licks', root / 'public' / 'packs'
    order, only = json.loads((src / 'deck.json').read_text()), [x for x in sys.argv[1:] if x != '--tab']
    if unknown := set(only) - set(order): sys.exit(f"not in licks/deck.json: {', '.join(unknown)}")
    for lid in only or order: make(src / lid, out, '--tab' not in sys.argv)
    for old in out.iterdir():
        if old.is_dir() and old.name not in order: shutil.rmtree(old)
    packs = [json.loads((out / lid / 'index.json').read_text()) for lid in order if (out / lid / 'index.json').exists()]
    (out / 'packs.json').write_text(json.dumps(packs, separators=(',', ':'), ensure_ascii=False))
