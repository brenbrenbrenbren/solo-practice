/** A waveform with a phrase that can be dragged out or trimmed. */

export interface WaveOptions {
  peaks: Float32Array;
  duration: number;
  view: [number, number];
  phrase: [number, number] | null;
  bars?: number[];
  /** Dragging on empty space draws a new phrase; otherwise only the ends move. */
  draw: boolean;
  onPhrase?: (p: [number, number], done: boolean) => void;
  onTap?: (time: number) => void;
}

export class Wave {
  private g: CanvasRenderingContext2D;
  private canvas = document.createElement('canvas');
  private resize = new ResizeObserver(() => this.paint());
  head: number | null = null;

  constructor(private host: HTMLElement, public o: WaveOptions) {
    host.replaceChildren(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    this.resize.observe(host);
    host.onpointerdown = (e) => this.grab(e);
  }

  set(o: Partial<WaveOptions>) {
    Object.assign(this.o, o);
    this.paint();
  }

  destroy() {
    this.resize.disconnect();
  }

  private time(e: PointerEvent) {
    const r = this.host.getBoundingClientRect(), [a, b] = this.o.view;
    return Math.min(this.o.duration, Math.max(0, a + ((e.clientX - r.left) / r.width) * (b - a)));
  }

  private grab(e: PointerEvent) {
    const { o, host } = this;
    const t0 = this.time(e), x0 = e.clientX;
    const reach = ((o.view[1] - o.view[0]) / host.clientWidth) * 24;
    let anchor: number | null = null;
    if (o.onPhrase && o.phrase) {
      const [a, b] = o.phrase, da = Math.abs(t0 - a), db = Math.abs(t0 - b);
      if (Math.min(da, db) < reach) anchor = da < db ? b : a;
    }
    const trimming = anchor !== null;
    if (!trimming && o.draw && o.onPhrase) anchor = t0;
    host.setPointerCapture(e.pointerId);
    let moved = false;
    const change = (ev: PointerEvent, done: boolean) => {
      if (Math.abs(ev.clientX - x0) > 6) moved = true;
      if (!moved || anchor === null) return;
      const t = this.time(ev);
      const p: [number, number] = [Math.min(anchor, t), Math.max(anchor, t)];
      if (p[1] - p[0] < 0.2) return;
      o.phrase = p;
      this.paint();
      o.onPhrase!(p, done);
    };
    host.onpointermove = (ev) => change(ev, false);
    host.onpointerup = host.onpointercancel = (ev) => {
      host.onpointermove = host.onpointerup = host.onpointercancel = null;
      change(ev, true);
      if (!moved && ev.type === 'pointerup') o.onTap?.(t0);
    };
  }

  paint() {
    const { canvas, g, o } = this;
    const w = this.host.clientWidth, h = this.host.clientHeight, d = devicePixelRatio || 1;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    const probe = (name: string) => { this.host.style.color = `var(${name})`; return getComputedStyle(this.host).color; };
    const soft = probe('--wave'), hot = probe('--hot'), ink = probe('--ink');
    this.host.style.color = '';
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const [a, b] = o.view, x = (t: number) => ((t - a) / (b - a)) * w;
    const per = o.peaks.length / o.duration;
    for (let px = 0; px < w; px += 3) {
      const t = a + (px / w) * (b - a), t2 = a + ((px + 3) / w) * (b - a);
      let p = 0;
      for (let i = Math.floor(t * per), e = Math.max(i + 1, Math.floor(t2 * per)); i < e; i++) p = Math.max(p, o.peaks[i] ?? 0);
      const inside = o.phrase && t >= o.phrase[0] && t <= o.phrase[1];
      g.fillStyle = inside ? hot : soft;
      const y = Math.max(2, p * (h - 10));
      g.fillRect(px, (h - y) / 2, 2, y);
    }
    if (o.phrase) {
      g.fillStyle = ink;
      for (const t of o.phrase) {
        g.fillRect(x(t) - 1, 0, 2, h);
        if (o.onPhrase) { g.beginPath(); g.arc(x(t), h / 2, 9, 0, 7); g.fill(); }
      }
      g.globalAlpha = 0.45;
      for (const f of o.bars?.slice(1) ?? []) g.fillRect(x(o.phrase[0] + f * (o.phrase[1] - o.phrase[0])), 0, 1, h);
      g.globalAlpha = 1;
    }
    if (this.head !== null) {
      g.fillStyle = ink;
      g.fillRect(x(this.head) - 1, 0, 3, h);
    }
  }
}
