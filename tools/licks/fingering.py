"""Finds a fingering that fits the hand when a lick moves to another key.

Whole phrases move along the neck or across to other strings. Notes joined by a slide, hammer-on, bend or a ringing
note always stay on one string.
"""
OPEN = [40, 45, 50, 55, 59, 64]
NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
TONIC = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def moments(notes, beats):
    out = {}
    for n in notes:
        out.setdefault(round(n['bar'] * beats + n['b'], 4), []).append(n)
    return sorted(out.items())


def cost(group, by, move):
    """How awkward one moment is with every string moved by `move`. None if it can't be played."""
    frets, c = [], 0
    for n in group:
        s = n['s'] + move
        if not 0 <= s <= 5: return None
        f = OPEN[n['s']] + n['fret'] + by - OPEN[s]
        if not 0 <= f <= 22: return None
        if f == 0:
            if n['how'] not in ('pick', 'pull') or n['bend']: return None
            c += 2 if n['vib'] else .6
        else: frets.append(f)
        if n['how'] == 'slide' and f < 3: c += 3
        if n['bend']:
            if s not in (3, 4): c += 6
            c += max(0, 5 - f) * 1.5
        if n['vib'] and f < 2: c += 1
        c += max(0, f - 14) * .8 + max(0, f - 17) * 2 + max(0, 2 - s) * .5
    if len(frets) > 1:
        span = max(frets) - min(frets)
        if span > 4: return None
        c += max(0, span - 2) * 1.5 + (max(0, span - 2) * 1.5 if min(frets) < 5 else 0)
    return c, (sum(frets) / len(frets) if frets else None)


def finger(notes, beats, by):
    """The easiest way through, as (total awkwardness, notes with new strings and frets)."""
    ms = moments(notes, beats)
    tied = [False] * len(ms)  # whether this moment must stay on the strings of the one before
    for i in range(1, len(ms)):
        at = ms[i][0]
        ringing = any(t + n['d'] > at + .02 for t, g in ms[:i] for n in g)
        joined = any(n['how'] != 'pick' and any(m['s'] == n['s'] for _, g in ms[max(0, i - 2):i] for m in g) for n in ms[i][1])
        tied[i] = ringing or joined
    best = {m: (c[0], c[1], [m]) for m in range(-4, 5) if (c := cost(ms[0][1], by, m))}
    for i in range(1, len(ms)):
        gap, new = ms[i][0] - ms[i - 1][0], {}
        for m in range(-4, 5):
            c = cost(ms[i][1], by, m)
            if not c: continue
            for was, (total, pos, path) in best.items():
                if tied[i] and was != m: continue
                jump = abs(c[1] - pos) if pos is not None and c[1] is not None else 0
                t = total + c[0] + max(0, jump - 2) * .5 / max(.5, gap) + (3 if was != m else 0)
                if m not in new or t < new[m][0]: new[m] = (t, c[1] if c[1] is not None else pos, path + [m])
        best = new
    if not best: return None
    total, _, path = min(best.values(), key=lambda x: x[0])
    moved = {id(n): m for (_, g), m in zip(ms, path) for n in g}
    out = [dict(n, s=n['s'] + moved[id(n)], fret=OPEN[n['s']] + n['fret'] + by - OPEN[n['s'] + moved[id(n)]]) for n in notes]
    for n in out: n['vib'] = n['vib'] and n['fret'] > 0
    return total / len(ms), sorted(out, key=lambda n: (n['bar'], n['b'], n['s']))
