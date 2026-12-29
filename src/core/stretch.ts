/**
 * Changes speed and pitch independently, with a phase-locked vocoder.
 * Loops are rendered whole before they play, so they repeat without gaps.
 */

const N = 4096;
const HOP = N / 4;

const cosT = new Float64Array(N / 2);
const sinT = new Float64Array(N / 2);
for (let i = 0; i < N / 2; i++) {
  cosT[i] = Math.cos((2 * Math.PI * i) / N);
  sinT[i] = Math.sin((2 * Math.PI * i) / N);
}
const rev = new Uint32Array(N);
for (let i = 0, bits = Math.log2(N); i < N; i++) {
  let r = 0;
  for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
  rev[i] = r;
}
const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));

function fft(re: Float64Array, im: Float64Array) {
  for (let i = 0; i < N; i++) {
    const j = rev[i];
    if (j > i) {
      const a = re[i]; re[i] = re[j]; re[j] = a;
      const b = im[i]; im[i] = im[j]; im[j] = b;
    }
  }
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2;
    const step = N / size;
    for (let s = 0; s < N; s += size) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const a = s + k;
        const b = a + half;
        const xr = re[b] * cosT[t] + im[b] * sinT[t];
        const xi = im[b] * cosT[t] - re[b] * sinT[t];
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

/** Moments where a note is picked: the high end jumps well above what came just before. */
export function findAttacks(left: Float32Array, right: Float32Array, start: number, end: number, sampleRate: number): number[] {
  const size = 128, count = Math.floor((end - start) / size);
  const e = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let j = start + i * size + 1, z = j + size; j < z && j < left.length; j++) {
      const d = left[j] + right[j] - left[j - 1] - right[j - 1];
      sum += d * d;
    }
    e[i] = Math.sqrt(sum / size);
  }
  const loud = Float32Array.from(e).sort()[Math.floor(count * 0.98)] || 0;
  const gap = (sampleRate * 0.09) / size;
  const out: number[] = [];
  let last = -gap;
  for (let i = 14; i < count - 4; i++) {
    let before = 0;
    for (let k = 4; k <= 14; k++) before += e[i - k];
    before /= 11;
    if (e[i] > before * 1.9 && e[i] > loud * 0.12 && e[i] >= e[i - 1] && i - last > gap) {
      let from = i;
      while (from > i - 8 && e[from - 1] < e[from]) from--;
      out.push(start + from * size);
      last = i;
    }
  }
  return out;
}

/**
 * Stretches the audio between two attacks. The attack itself is copied untouched, and only the ringing
 * after it is stretched, so slowed notes keep their pick and never smear into the note before.
 */
function stretchPart(left: Float32Array, right: Float32Array, from: number, to: number, outL: Float32Array, outR: Float32Array, at: number, outLen: number, lead: number) {
  const zr = new Float64Array(N), zi = new Float64Array(N);
  const br = new Float64Array(N), bi = new Float64Array(N);
  const bins = N / 2 + 1;
  const mr = new Float64Array(bins), mi = new Float64Array(bins), mag = new Float64Array(bins);
  const pr = new Float64Array(bins), pi = new Float64Array(bins);
  const rotR = new Float64Array(bins), rotI = new Float64Array(bins);
  const peaks: number[] = [];
  const inLen = to - from;
  const tail = (inLen - lead) / Math.max(1, outLen - lead);

  const load = (re: Float64Array, im: Float64Array, first: number) => {
    for (let i = 0; i < N; i++) {
      let j = first + i;
      // The next attack must not leak in early, so the audio is mirrored where this part ends.
      if (j >= to) j = Math.max(from - N, 2 * to - 1 - j);
      const inside = j >= 0 && j < left.length;
      re[i] = inside ? left[j] * win[i] : 0;
      im[i] = inside ? right[j] * win[i] : 0;
    }
    fft(re, im);
  };
  // Left + right at bin k, recovered from the shared transform.
  const midR = (re: Float64Array, im: Float64Array, k: number, m: number) => (re[k] + re[m] + im[k] + im[m]) / 2;
  const midI = (re: Float64Array, im: Float64Array, k: number, m: number) => (im[k] - im[m] - re[k] + re[m]) / 2;

  const fadeIn = at === 0 ? 0 : 160;
  // Centres start one window early, so every output sample is covered by four frames.
  for (let f = -2; f * HOP < outLen + N / 2; f++) {
    const centre = f * HOP;
    const source = centre <= lead ? centre : lead + (centre - lead) * tail;
    const first = Math.round(from + source) - N / 2;
    load(zr, zi, first);
    for (let k = 0; k < bins; k++) {
      const m = (N - k) % N;
      mr[k] = midR(zr, zi, k, m);
      mi[k] = midI(zr, zi, k, m);
      mag[k] = mr[k] * mr[k] + mi[k] * mi[k];
    }
    if (centre <= lead) {
      rotR.fill(1);
      rotI.fill(0);
    } else {
      load(br, bi, first - HOP);
      peaks.length = 0;
      for (let k = 2; k < bins - 2; k++) {
        const v = mag[k];
        if (v > 1e-12 && v > mag[k - 1] && v >= mag[k + 1] && v > mag[k - 2] && v >= mag[k + 2]) peaks.push(k);
      }
      if (!peaks.length) peaks.push(1);
      let q0 = 0;
      for (let p = 0; p < peaks.length; p++) {
        const k = peaks[p], m = N - k;
        const xr = midR(br, bi, k, m), xi = midI(br, bi, k, m);
        let r = pr[k] * xr + pi[k] * xi, i = pi[k] * xr - pr[k] * xi;
        const len = Math.hypot(r, i);
        if (len > 1e-15) { r /= len; i /= len; } else { r = 1; i = 0; }
        const q1 = p + 1 < peaks.length ? (k + peaks[p + 1]) >> 1 : bins - 1;
        for (let q = q0; q <= q1; q++) { rotR[q] = r; rotI[q] = i; }
        q0 = q1 + 1;
      }
    }
    for (let k = 0; k < bins; k++) {
      const r = rotR[k], i = k === 0 || k === N / 2 ? 0 : rotI[k];
      pr[k] = mr[k] * r - mi[k] * i;
      pi[k] = mr[k] * i + mi[k] * r;
      const a = zr[k], b = zi[k];
      zr[k] = a * r - b * i; zi[k] = a * i + b * r;
      if (k > 0 && k < N / 2) {
        const m = N - k, c = zr[m], d = zi[m];
        zr[m] = c * r + d * i; zi[m] = d * r - c * i;
      }
    }
    // Inverse transform by swapping the parts. Four overlapping squared Hann windows add up to 1.5.
    fft(zi, zr);
    for (let i = 0; i < N; i++) {
      const o = centre - N / 2 + i;
      // Parts overlap by a few milliseconds and fade across each other.
      if (o < -fadeIn || o >= outLen) continue;
      const w = at + o;
      if (w < 0 || w >= outL.length) continue;
      const fade = o < 0 ? (o + fadeIn) / fadeIn : o >= outLen - 160 && at + outLen < outL.length ? (outLen - o) / 160 : 1;
      const g = (win[i] * fade) / (N * 1.5);
      outL[w] += zr[i] * g;
      outR[w] += zi[i] * g;
    }
  }
}

function vocoder(left: Float32Array, right: Float32Array, start: number, end: number, outLen: number, sampleRate: number) {
  const outL = new Float32Array(outLen), outR = new Float32Array(outLen);
  const ratio = (end - start) / outLen;
  const marks = [start, ...findAttacks(left, right, start, end, sampleRate).filter((t) => t > start + 2000 && t < end - 2000), end];
  for (let i = 0; i + 1 < marks.length; i++) {
    const a = marks[i], b = marks[i + 1];
    const at = Math.round((a - start) / ratio), size = Math.round((b - start) / ratio) - at;
    const lead = i === 0 ? 0 : Math.min(Math.round(sampleRate * 0.05), Math.floor(Math.min(size, b - a) / 3));
    stretchPart(left, right, a, b, outL, outR, at, size, lead);
  }
  return [outL, outR];
}

export interface StretchJob {
  /** One or two channels, with some audio before and after the wanted part. */
  channels: Float32Array[];
  /** First and last wanted sample in `channels`. */
  start: number;
  end: number;
  /** 0.7 plays at 70% speed. */
  speed: number;
  semitones: number;
  sampleRate: number;
}

export function stretch(job: StretchJob): Float32Array[] {
  const { channels, start, end, speed, semitones, sampleRate } = job;
  const pitch = 2 ** (semitones / 12);
  const outLen = Math.max(1, Math.round((end - start) / speed));
  let out: Float32Array[];
  if (Math.abs(speed - 1) < 1e-6 && semitones === 0) {
    out = channels.map((c) => c.slice(start, start + outLen));
  } else {
    const long = Math.ceil(outLen * pitch) + 4;
    const pair = vocoder(channels[0], channels[1] ?? channels[0], start, end, long, sampleRate);
    out = pair.slice(0, channels.length).map((src) => {
      if (semitones === 0) return src.slice(0, outLen);
      const dst = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const x = i * pitch, j = Math.floor(x), t = x - j;
        const a = src[j - 1] ?? 0, b = src[j] ?? 0, c = src[j + 1] ?? 0, d = src[j + 2] ?? 0;
        dst[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
      }
      return dst;
    });
  }
  // A short fade at each end keeps the loop point from clicking.
  const fade = Math.min(Math.round(sampleRate * 0.0025), outLen >> 2);
  for (const c of out) {
    for (let i = 0; i < fade; i++) {
      c[i] *= i / fade;
      c[outLen - 1 - i] *= i / fade;
    }
  }
  return out;
}
