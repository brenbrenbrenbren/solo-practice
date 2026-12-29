/** Draws the tab, about four bars to a screen, as large as they fit. Bars are spaced by time, so the eye and the playhead move evenly. */
import { chordName, type Key } from '../core/theory';
import type { Note, Span } from './music';
import type { Bar } from './write';

export interface View { bars: Bar[]; spans: Span[]; key: Key; beats: number; bar: number | null; note: Note | null; loop: [number, number] | null }

const NS = 'http://www.w3.org/2000/svg';
const SIDE = 26, FOOT = 14;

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
  private gap = 24;
  private top = 60;
  private tall = 200;
  private size = 24;
  private groups: SVGElement[] = [];
  private sounding: { from: number; to: number; els: SVGElement[] }[] = [];
  private lit = -1;

  constructor(private host: HTMLElement, private on: { bar(i: number): void; note(n: Note): void }) {
    host.append(this.svg);
    this.svg.addEventListener('click', (e) => this.tap(e));
    const watch = new ResizeObserver(() => this.draw());
    watch.observe(host);
    watch.observe(host.parentElement!);
  }

  set(v: View) { this.view = v; this.draw(); }

  private x(at: number) {
    const b = this.view!.beats, bar = Math.min(this.view!.bars.length - 1, Math.floor(at / b + 1e-6)), left = (bar % this.across) * this.wide;
    return left + SIDE + ((at - bar * b) / b) * (this.wide - SIDE - 10);
  }
  private y(bar: number, s: number) { return Math.floor(bar / this.across) * this.tall + this.top + (5 - s) * this.gap; }

  private tap(e: MouseEvent) {
    const v = this.view;
    if (!v) return;
    const box = this.svg.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
    const bar = Math.floor(py / this.tall) * this.across + Math.min(this.across - 1, Math.floor(px / this.wide));
    if (bar >= v.bars.length) return;
    let best: Note | null = null, near = 24;
    for (const n of v.bars[bar].notes) for (const p of n.spots) {
      const d = Math.hypot(this.x(n.at) - px, this.y(bar, p.s) - py);
      if (d < near) { near = d; best = n; }
    }
    if (best) this.on.note(best); else this.on.bar(bar);
  }

  draw() {
    const v = this.view, width = this.host.clientWidth, room = this.host.parentElement!.clientHeight - 8;
    if (!v || width < 50) return;
    this.across = width >= 900 && v.bars.length > 1 ? 2 : 1;
    this.wide = width / this.across;
    const rows = Math.ceil(v.bars.length / this.across), seen = Math.min(rows, this.across === 2 ? 2 : room < 760 ? 3 : 4);
    this.tall = Math.max(148, Math.min(310, room / seen));
    this.gap = Math.max(16, Math.min(35, (this.tall - FOOT - 54) / 5));
    this.top = this.tall - FOOT - this.gap * 5;
    // Fret numbers are as big as the closest two notes allow.
    const closest = Math.min(99, ...v.bars.flatMap((b) => { const at = [...new Set(b.notes.map((n) => n.at))].sort((x, y) => x - y), two = b.notes.some((n) => n.spots.some((p) => p.f > 9)); return at.slice(1).map((t, i) => ((t - at[i]) / v.beats) * (this.wide - SIDE - 10) / (two ? 1.3 : 0.85)); }));
    this.size = Math.max(14, Math.min(30, this.gap, closest));
    this.svg.setAttribute('viewBox', `0 0 ${width} ${rows * this.tall}`);
    this.svg.setAttribute('width', String(width));
    this.svg.setAttribute('height', String(rows * this.tall));
    this.svg.style.setProperty('--fret', `${this.size}px`);
    this.sounding = [];
    this.groups = v.bars.map((b, i) => {
      const left = (i % this.across) * this.wide, top = this.y(i, 5), end = top + this.gap * 5, looped = v.loop && i >= v.loop[0] && i < v.loop[1], all: SVGElement[] = [];
      all.push(el('rect', { class: 'back', x: left + 3, y: top - this.top + 6, width: this.wide - 6, height: this.tall - 8, rx: 10 }));
      for (let s = 0; s < 6; s++) all.push(el('line', { class: 'string', x1: left + 8, x2: left + this.wide - 8, y1: top + s * this.gap, y2: top + s * this.gap }));
      all.push(el('line', { class: 'edge', x1: left + 8, x2: left + 8, y1: top, y2: end }));
      if (b.kept) all.push(el('circle', { class: 'held', cx: left + this.wide - 18, cy: top - 22, r: 3.5 }, [el('title', {}, ['Held'])]));
      for (const s of v.spans.filter((q) => q.at >= i * v.beats && q.at < (i + 1) * v.beats)) all.push(el('text', { class: 'chord', x: this.x(s.at) - 8, y: top - 12 - this.size * 0.4, 'data-at': s.at }, [chordName(s.chord, v.key)]));
      this.notes(i, b.notes, v, all);
      return el('g', { class: `bar${v.bar === i ? ' chosen' : ''}${v.loop ? (looped ? ' looped' : ' out') : ''}` }, all);
    });
    this.svg.replaceChildren(...this.groups, this.head);
    this.row = this.lit = -1;
  }

  private notes(i: number, notes: Note[], v: View, all: SVGElement[]) {
    const line = v.bars.flatMap((b) => b.notes).sort((a, b) => a.at - b.at), half = (f: number) => this.size * (f > 9 ? 0.6 : 0.33);
    for (const n of [...notes].sort((a, b) => a.at - b.at)) {
      const x = this.x(n.at), els: SVGElement[] = [];
      n.spots.forEach((p, k) => {
        const y = this.y(i, p.s), w = half(p.f), before = line.filter((m) => m.at < n.at - 1e-6 && m.spots.some((q) => q.s === p.s)).pop(), was = before?.spots.find((q) => q.s === p.s);
        if (n.scoop) all.push(el('line', { class: 'mark', x1: x - w - 12, y1: y + 6, x2: x - w - 3, y2: y - 5 }));
        if (n.how && before && was) {
          const near = Math.floor(before.at / v.beats) === i || Math.floor(i / this.across) === Math.floor(Math.floor(before.at / v.beats) / this.across), from = near ? this.x(before.at) + half(was.f) + 3 : x - w - 16;
          if (n.how === 'slide') all.push(el('line', { class: 'mark', x1: from, y1: y + (p.f > was.f ? 5 : -5), x2: x - w - 3, y2: y + (p.f > was.f ? -5 : 5) }));
          else if (k === 0) all.push(el('path', { class: 'mark', d: `M${from - 4} ${y - this.size * 0.5} Q${(from + x) / 2} ${y - this.size * 0.95} ${x} ${y - this.size * 0.5}` }));
        }
        if (k === 0 && n.bend) {
          const up = this.y(i, 5) - 6, x2 = x + Math.min(26, this.wide / v.beats / 2.2);
          all.push(el('path', { class: 'mark', d: `M${x + w + 2} ${y - 3} Q${x2} ${y - 3} ${x2} ${up + 5} m-4 5 l4 -6 l4 6` }), el('text', { class: 'small', x: x2 + 6, y: up + 8 }, [n.bend === 2 ? 'full' : n.bend === 1 ? '½' : '1½']));
        }
        if (v.note === n) all.push(el('circle', { class: 'ring', cx: x, cy: y, r: this.size * 0.72 }));
        els.push(el('text', { class: v.note === n ? 'fret on' : 'fret', x, y: y + this.size * 0.35, 'text-anchor': 'middle' }, [String(p.f)]));
      });
      all.push(...els);
      this.sounding.push({ from: n.at, to: n.at + Math.max(0.3, n.d * 0.92), els });
    }
  }

  /** Moves the playhead, lights the bar and the notes that are sounding, and brings the row into sight. */
  move(at: number | null) {
    const v = this.view;
    if (at === null || !v) {
      if (this.lit === -2) return;
      this.head.setAttribute('visibility', 'hidden');
      this.svg.classList.remove('playing');
      for (const s of this.sounding) for (const e of s.els) e.classList.remove('now');
      this.row = -1; this.lit = -2;
      return;
    }
    const bar = Math.min(v.bars.length - 1, Math.floor(at / v.beats)), y = this.y(bar, 5), x = this.x(at);
    this.head.setAttribute('visibility', 'visible');
    for (const [k, n] of Object.entries({ x1: x, x2: x, y1: y - 6, y2: y + this.gap * 5 + 6 })) this.head.setAttribute(k, String(n));
    for (const s of this.sounding) { const on = at >= s.from && at < s.to; if (s.els[0].classList.contains('now') !== on) for (const e of s.els) e.classList.toggle('now', on); }
    if (bar !== this.lit) { this.lit = bar; this.svg.classList.add('playing'); this.groups.forEach((g, i) => g.classList.toggle('lit', i === bar)); }
    const row = Math.floor(bar / this.across);
    if (row === this.row) return;
    this.row = row;
    const box = this.host.parentElement!, seen = Math.floor(box.clientHeight / this.tall);
    if (box.scrollHeight > box.clientHeight + 4) box.scrollTo({ top: Math.max(0, row - (seen > 2 ? 1 : 0)) * this.tall, behavior: 'smooth' });
  }
}
