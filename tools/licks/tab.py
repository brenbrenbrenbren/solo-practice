"""Writes notes as alphaTex, the text format alphaTab draws: https://alphatab.net/docs/alphatex/introduction"""
import numpy as np

VALUES = [(4, '1'), (3, '2{d}'), (2, '2'), (1.5, '4{d}'), (1, '4'), (.75, '8{d}'), (.5, '8'), (.375, '16{d}'), (.25, '16'), (.125, '32')]


def spell(d):
    if abs(d * 8 - round(d * 8)) > .01:
        for v, name in ((1 / 6, '16{tu 3}'), (1 / 3, '8{tu 3}'), (2 / 3, '4{tu 3}')):
            if abs(d - v) < .01:
                return [name]
        raise ValueError(d)
    out = []
    while d > .01:
        v, name = next(x for x in VALUES if x[0] <= d + .01)
        out.append(name); d -= v
    return out


def spell_from(at, d):
    """Note values for a sound that starts at beat `at`. Triplets are cut at the beat, so each beat adds up."""
    if all(abs(x * 8 - round(x * 8)) < .01 for x in (at, d)): return spell(d)
    out, end = [], at + d
    while end - at > .01:
        beat = np.floor(at + .01) + 1
        cut = min(end, beat) if at % 1 > .01 or end < beat - .01 else np.floor(end + .01)
        step = cut - at
        parts = [step] if step >= .99 or any(abs(step - v) < .01 for v in (1 / 6, 1 / 3, 1 / 2, 2 / 3)) else [1 / 2, step - 1 / 2] if abs(step - 5 / 6) < .01 else [step]
        out += [w for p in parts for w in spell(p)]
        at = cut
    return out


def tex_of(lick, notes):
    bars, n_beats = [], lick['beats']
    nxt = {}
    for i, n in enumerate(notes):  # the mark for a slide or hammer-on belongs to the note before it
        m = next((o for o in notes[i + 1:] if o['s'] == n['s']), None)
        if m and m['how'] != 'pick' and abs((m['bar'] - n['bar']) * n_beats + m['b'] - n['b'] - n['d']) < .02 and m['fret'] != n['fret']:
            nxt[i] = 'sl' if m['how'] == 'slide' else 'h'
    joined = {id(m) for i, n in enumerate(notes) if i in nxt for m in [next(o for o in notes[i + 1:] if o['s'] == n['s'])]}
    for bar in range(len(lick['bars'])):
        mine = [(i, n) for i, n in enumerate(notes) if n['bar'] == bar]
        cuts = sorted({round(n['b'], 4) for _, n in mine})
        out = ['\\ts (3 4)'] if n_beats == 3 and bar == 0 else []
        if cuts[0] > .01:
            out += [f'r.{v}' for v in spell_from(0, cuts[0])]
        for k, at in enumerate(cuts):
            end = cuts[k + 1] if k + 1 < len(cuts) else n_beats
            group = [(i, n) for i, n in mine if abs(n['b'] - at) < .01]
            held = max(n['d'] for _, n in group)
            sound = min(end - at, held)
            words = []
            for i, n in group:
                fx = [nxt[i]] if i in nxt else []
                if n['how'] == 'slide' and id(n) not in joined: fx.append('sib')
                if n['bend']: fx.append(f"b (0 {n['bend'] * 2:g}{' 0' if n.get('release') else ''})")
                if n['vib']: fx.append('v')
                words.append(f"{n['fret']}.{6 - n['s']}" + (f"{{{' '.join(fx)}}}" if fx else ''))
            first, *ties = spell_from(at, sound)
            out.append((f"({' '.join(words)})" if len(words) > 1 else words[0]) + f'.{first}')
            for v in ties:
                w = [f"-.{6 - n['s']}" for _, n in group]
                out.append((f"({' '.join(w)})" if len(w) > 1 else w[0]) + f'.{v}')
            if end - at - sound > .01:
                out += [f'r.{v}' for v in spell_from(at + sound, end - at - sound)]
        bars.append(' '.join(out))
    return ' | '.join(bars)
