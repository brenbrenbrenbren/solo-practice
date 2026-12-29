/** Draws the tab. Bars are spaced by time, so the eye and the playhead move evenly. */
import { chordName, nashville, type Key } from '../core/theory';
import type { Note, Span } from './music';
import type { Bar } from './write';

export interface View { bars: Bar[]; spans: Span[]; key: Key; beats: number; bar: number | null; note: Note | null; loop: [number, number] | null }

const NS = 'http://www.w3.org/2000/svg';
const GAP = 18, HEAD = 53, FOOT = 34, SIDE = 20;
const ROW = HEAD + GAP * 5 + FOOT;

function el(name: string, attrs: Record<string, string | number>, inside: (Node | string)[] = []) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...inside);
  return e;
}

export class Sheet {
  private svg = el('svg', { role: 'group', 'aria-label': 'Guitar tab' }) as SVGSVGElement;
  private head = el('line', { class: 'head', visibility: 'hidden' });
  private view: View | null = null;
  private across = 4;
  private wide = 200;
  private row = -1;

  constructor(private host: HTMLElement, private on: { bar(i: number): void; note(n: Note): void }) {
    host.append(this.svg);
    this.svg.addEventListener('click', (e) => this.tap(e));
    new ResizeObserver(() => this.draw()).observe(host);
  }

  set(v: View) { this.view = v; this.draw(); }

  private x(at: number) {
    const b = this.view!.beats, bar = Math.min(this.view!.bars.length - 1, Math.floor(at / b + 1e-6)), left = (bar % this.across) * this.wide;
    return left + SIDE + ((at - bar * b) / b) * (this.wide - SIDE - 6);
  }
  private y(bar: number, s: number) { return Math.floor(bar / this.across) * ROW + HEAD + (5 - s) * GAP; }

  private tap(e: MouseEvent) {
    const v = this.view;
    if (!v) return;
    const box = this.svg.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
    const bar = Math.floor(py / ROW) * this.across + Math.min(this.across - 1, Math.floor(px / this.wide));
    if (bar >= v.bars.length) return;
    let best: Note | null = null, near = 24;
    for (const n of v.bars[bar].notes) for (const p of n.spots) {
      const d = Math.hypot(this.x(n.at) - px, this.y(bar, p.s) - py);
      if (d < near) { near = d; best = n; }
    }
    if (best) this.on.note(best); else this.on.bar(bar);
  }

  draw() {
    const v = this.view, width = this.host.clientWidth;
    if (!v || !width) return;
    // Room for the two closest notes to stand apart, wider when their fret numbers have two digits.
    const least = Math.max(170, ...v.bars.flatMap((b) => {
      const at = [...new Set(b.notes.map((n) => n.at))].sort((x, y) => x - y), wide = b.notes.some((n) => n.spots.some((p) => p.f > 9));
      return at.slice(1).map((t, i) => SIDE + (v.beats * (wide ? 31 : 21)) / (t - at[i]));
    }));
    this.across = [4, 2, 1].find((n) => width / n >= least) ?? 1;
    if (v.bars.length < this.across) this.across = Math.max(1, v.bars.length);
    this.wide = width / this.across;
    const rows = Math.ceil(v.bars.length / this.across), all: SVGElement[] = [];
    this.svg.setAttribute('viewBox', `0 0 ${width} ${rows * ROW}`);
    this.svg.setAttribute('width', String(width));
    this.svg.setAttribute('height', String(rows * ROW));
    v.bars.forEach((b, i) => {
      const left = (i % this.across) * this.wide, top = this.y(i, 5), end = top + GAP * 5, looped = v.loop && i >= v.loop[0] && i < v.loop[1];
      all.push(el('rect', { class: `bar${v.bar === i ? ' chosen' : ''}${looped ? ' looped' : ''}`, x: left + 2, y: top - HEAD + 4, width: this.wide - 4, height: ROW - 6, rx: 6 }));
      for (let s = 0; s < 6; s++) all.push(el('line', { class: 'string', x1: left, x2: left + this.wide, y1: top + s * GAP, y2: top + s * GAP }));
      all.push(el('line', { class: 'edge', x1: left, x2: left, y1: top, y2: end }));
      if (i === v.bars.length - 1 || i % this.across === this.across - 1) all.push(el('line', { class: 'edge', x1: left + this.wide - 0.5, x2: left + this.wide - 0.5, y1: top, y2: end }));
      if (b.kept) all.push(el('text', { class: 'kept', x: left + this.wide - 10, y: top - 26, 'text-anchor': 'end' }, ['kept']));
      for (const s of v.spans.filter((q) => q.at >= i * v.beats && q.at < (i + 1) * v.beats)) {
        all.push(el('text', { class: 'chord', x: this.x(s.at) - 8, y: top - 18, 'data-at': s.at }, [chordName(s.chord, v.key), el('tspan', { class: 'degree', dx: 6 }, [nashville(s.chord, v.key).replace(/(?<=\d.*)\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+d])])]));
      }
      this.notes(i, b.notes, v, all);
    });
    this.svg.replaceChildren(...all, this.head);
    this.row = -1;
  }

  private notes(i: number, notes: Note[], v: View, all: SVGElement[]) {
    const sorted = [...notes].sort((a, b) => a.at - b.at), foot = this.y(i, 0);
    const line = v.bars.flatMap((b) => b.notes).sort((a, b) => a.at - b.at);
    for (const n of sorted) {
      const x = this.x(n.at), chosen = v.note === n, size = (f: number) => (f > 9 ? 22 : 13);
      
      n.spots.forEach((p, k) => {
        const y = this.y(i, p.s), w = size(p.f), before = line.filter((m) => m.at < n.at - 1e-6 && m.spots.some((q) => q.s === p.s)).pop(), was = before?.spots.find((q) => q.s === p.s);
        if (n.scoop) all.push(el('line', { class: 'mark', x1: x - w / 2 - 11, y1: y + 6, x2: x - w / 2 - 1, y2: y - 5 }));
        if (n.how && before && was) {
          const near = Math.floor(before.at / v.beats) === i || Math.floor(i / this.across) === Math.floor(Math.floor(before.at / v.beats) / this.across), from = near ? this.x(before.at) + size(was.f) / 2 + 2 : x - 22;
          if (n.how === 'slide') all.push(el('line', { class: 'mark', x1: from, y1: y + (p.f > was.f ? 5 : -5), x2: x - w / 2 - 2, y2: y + (p.f > was.f ? -5 : 5) }));
          else if (k === 0) { const mid = (from + x) / 2; all.push(el('path', { class: 'mark', d: `M${from - 4} ${y - 9} Q${mid} ${y - 19} ${x} ${y - 9}` }), el('text', { class: 'small', x: mid, y: y - 16, 'text-anchor': 'middle' }, [n.how === 'hammer' ? 'h' : 'p'])); }
        }
        if (k === 0 && n.bend) {
          const up = this.y(i, 5) - 8, x2 = x + Math.min(24, this.wide / v.beats / 2.2);
          all.push(el('path', { class: 'mark', d: `M${x + w / 2 + 1} ${y - 3} Q${x2} ${y - 3} ${x2} ${up + 5} m-4 5 l4 -6 l4 6` }), el('text', { class: 'small', x: x2 + 6, y: up + 8 }, [n.bend === 2 ? 'full' : n.bend === 1 ? '½' : '1½']));
        }
        all.push(el('rect', { class: chosen ? 'pad on' : 'pad', x: x - w / 2 - (chosen ? 4 : 1), y: y - (chosen ? 11 : 9), width: w + (chosen ? 8 : 2), height: chosen ? 22 : 18, rx: 4 }),
          el('text', { class: chosen ? 'fret on' : 'fret', x, y: y + 6.5, 'text-anchor': 'middle' }, [String(p.f)]));
      });
    }
    // Stems and beams under the staff say how long each note lasts.
    const times = [...new Set(sorted.map((n) => n.at))].map((at, k, a) => { const own = Math.max(...sorted.filter((n) => n.at === at).map((n) => n.d)), next = (a[k + 1] ?? (i + 1) * v.beats) - at; return { at, d: Math.min(own, next) }; });
    times.forEach((t, k) => {
      const x = this.x(t.at), y = foot + 12, h = 15, beams = t.d < 0.45 ? 2 : t.d < 0.95 ? 1 : 0;
      if (t.d >= 3.5) return;
      all.push(el('line', { class: 'stem', x1: x, x2: x, y1: t.d >= 1.9 ? y + h / 2 : y, y2: y + h }));
      if (Math.abs(t.d % 1 - 0.5) < 0.01 && t.d > 1 || Math.abs(t.d - 0.75) < 0.01) all.push(el('circle', { class: 'dot', cx: x + 5, cy: y + h - 1, r: 1.7 }));
      const next = times[k + 1], with_ = next && Math.floor(next.at + 1e-6) === Math.floor(t.at + 1e-6) && next.d < 0.95, prev = times[k - 1], joined = prev && Math.floor(prev.at + 1e-6) === Math.floor(t.at + 1e-6) && prev.d < 0.95;
      for (let b = 0; b < beams; b++) {
        const y2 = y + h - b * 5;
        if (with_ && (b === 0 || next.d < 0.45)) all.push(el('line', { class: 'beam', x1: x - 0.7, x2: this.x(next.at) + 0.7, y1: y2, y2 }));
        else if (!joined || b > 0 && prev.d >= 0.45) all.push(el('line', { class: 'beam', x1: joined ? x - 7 : x, x2: joined ? x : x + 7, y1: y2, y2 }));
      }
    });
  }

  /** Moves the playhead, and brings its row into sight. */
  move(at: number | null) {
    const v = this.view;
    if (at === null || !v) { this.head.setAttribute('visibility', 'hidden'); this.row = -1; return; }
    const bar = Math.min(v.bars.length - 1, Math.floor(at / v.beats)), y = this.y(bar, 5), x = this.x(at);
    this.head.setAttribute('visibility', 'visible');
    for (const [k, n] of Object.entries({ x1: x, x2: x, y1: y - 12, y2: y + GAP * 5 + 12 })) this.head.setAttribute(k, String(n));
    const row = Math.floor(bar / this.across);
    if (row === this.row) return;
    this.row = row;
    const box = this.host.parentElement!;
    if (box.scrollHeight > box.clientHeight + 4) box.scrollTo({ top: row * ROW - Math.max(0, (box.clientHeight - ROW * 2) / 2), behavior: 'smooth' });
  }
}
