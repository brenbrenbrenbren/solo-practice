/** Draws a lick as a picture of its own notes: across is time, up is pitch. Notes light up as they play. */

export interface Shape {
  /** Start and length in seconds, and the pitch as a semitone number. */
  at: number; long: number; pitch: number;
  /** How far the note is bent upward, in semitones. */
  bend: number;
}

export interface ScoreOptions {
  notes: Shape[];
  duration: number;
  /** Bar lines in seconds. */
  bars: number[];
}

/** The most music shown at once. Longer solos slide past. */
const SPAN = 13;

export class Score {
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private resize = new ResizeObserver(() => this.paint());
  private ink: { tone: string; lit: string; on: string };
  /** Where the music is, in seconds, or null when it is stopped. */
  head: number | null = null;

  constructor(private host: HTMLElement, private o: ScoreOptions) {
    host.replaceChildren(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    const probe = (name: string) => { host.style.color = `var(${name})`; return getComputedStyle(host).color; };
    this.ink = { tone: probe('--tone'), lit: probe('--lit'), on: probe('--on') };
    host.style.color = '';
    this.resize.observe(host);
  }

  destroy() {
    this.resize.disconnect();
  }

  paint() {
    const { g, canvas, o, ink } = this, w = this.host.clientWidth, h = this.host.clientHeight, d = devicePixelRatio || 1;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const span = Math.min(SPAN, o.duration), now = this.head;
    const from = Math.min(o.duration - span, Math.max(0, (now ?? 0) - span * 0.3));
    const side = w < 420 ? 18 : 28, x = (t: number) => side + ((t - from) / span) * (w - side * 2);
    const all = o.notes.flatMap((n) => [n.pitch, n.pitch + n.bend]), low = Math.min(...all), high = Math.max(...all);
    const top = h * 0.24, bottom = h * 0.74, step = Math.min(h * 0.055, (bottom - top) / Math.max(1, high - low));
    const middle = (top + bottom) / 2, y = (p: number) => middle - (p - (low + high) / 2) * step;
    const thick = Math.max(7, Math.min(h * 0.055, step * 1.8));

    g.fillStyle = g.strokeStyle = ink.on;
    for (const b of o.bars) {
      const at = x(b);
      if (at < -40 || at > w) continue;
      g.globalAlpha = 0.28;
      g.fillRect(Math.round(at) - 8, h * 0.07, 1, h * 0.76);
      g.globalAlpha = 1;
    }

    g.lineCap = g.lineJoin = 'round';
    for (const n of o.notes) {
      const a = x(n.at), b = Math.max(a + 1, x(n.at + n.long) - thick * 0.7);
      if (b < -20 || a > w + 20) continue;
      const past = now !== null && now >= n.at, sounding = past && now! < n.at + n.long;
      g.strokeStyle = past ? ink.lit : ink.tone;
      g.lineWidth = sounding ? thick * 1.5 : thick;
      g.beginPath();
      g.moveTo(a + thick / 2, y(n.pitch));
      if (n.bend) {
        const turn = a + thick / 2 + Math.min(b - a, 46) * 0.8;
        g.bezierCurveTo(a + (turn - a) * 0.6, y(n.pitch), a + (turn - a) * 0.5, y(n.pitch + n.bend), turn, y(n.pitch + n.bend));
        g.lineTo(Math.max(turn, b), y(n.pitch + n.bend));
      } else g.lineTo(Math.max(a + thick / 2 + 0.1, b), y(n.pitch));
      g.stroke();
    }
  }
}

const WAVES: Record<string, number> = { violin: 4, guitar: 6, steel: 10 };

/** The instrument's own strings, each caught at a different point of its swing. Used where there are no notes to draw. */
export function strings(instrument: string): string {
  const n = WAVES[instrument] ?? 6, gap = 300 / (n + 1);
  const lines = Array.from({ length: n }, (_, i) => {
    const y = 30 + gap * (i + 1), swing = gap * (0.75 - (0.45 * i) / n), loops = i % 3 + 1, wide = 640 / loops;
    const path = (dir: number) => Array.from({ length: loops }, (_, k) => `Q${wide * (k + 0.5)} ${y + swing * dir * (k % 2 ? -1 : 1)} ${wide * (k + 1)} ${y}`).join('');
    return `<path d="M0 ${y}${path(2)}" stroke="var(--lit)" stroke-width="${7 - (4.5 * i) / n}"/><path d="M0 ${y}${path(-2)}" stroke="var(--tone)" stroke-width="${7 - (4.5 * i) / n}"/>`;
  });
  return `<svg class="strings" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">${lines.join('')}</svg>`;
}
