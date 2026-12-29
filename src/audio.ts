/** Playback, slow loops and the microphone. */
import { stretch, type StretchJob } from './core/stretch';
import StretchWorker from './core/stretch.worker?worker&inline';

let ctx: AudioContext | null = null;
export const context = () => (ctx ??= new AudioContext({ latencyHint: 'interactive' }));

function session(type: 'playback' | 'play-and-record') {
  // Lets an iPad play with the silent switch on, and use the microphone while it plays.
  const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (s) try { s.type = type; } catch { /* older Safari */ }
}

export async function wake() {
  const c = context();
  session('playback');
  if (c.state !== 'running') await c.resume();
}

let worker: Worker | null | undefined;
let jobs = 0;
const waiting = new Map<number, { ok: (c: Float32Array[]) => void; job: StretchJob }>();

function runStretch(job: StretchJob): Promise<Float32Array[]> {
  if (worker === undefined) {
    try {
      worker = new StretchWorker();
      worker.onmessage = (e) => {
        waiting.get(e.data.id)?.ok(e.data.out);
        waiting.delete(e.data.id);
      };
      worker.onerror = () => {
        worker = null;
        for (const w of waiting.values()) w.ok(stretch(w.job));
        waiting.clear();
      };
    } catch {
      worker = null;
    }
  }
  if (!worker) return Promise.resolve(stretch(job));
  return new Promise((ok) => {
    const id = ++jobs;
    waiting.set(id, { ok, job });
    worker!.postMessage({ id, job });
  });
}

export function toBuffer(channels: Float32Array[], rate: number): AudioBuffer {
  const b = new AudioBuffer({ length: Math.max(1, channels[0].length), numberOfChannels: channels.length, sampleRate: rate });
  channels.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
}

export const decode = async (file: Blob) => context().decodeAudioData(await file.arrayBuffer());

const cache = new Map<string, Promise<AudioBuffer>>();
/** The phrase at this speed and key, ready to loop. */
export function renderPhrase(song: AudioBuffer, songId: string, start: number, end: number, speed: number, semitones: number, circular = false) {
  const id = [songId, start.toFixed(4), end.toFixed(4), speed, semitones].join('|');
  let hit = cache.get(id);
  if (!hit) {
    const rate = song.sampleRate, pad = Math.round(rate * 0.25);
    const a = Math.round(start * rate), b = Math.round(end * rate);
    const from = circular ? a - pad : Math.max(0, a - pad), to = circular ? b + pad : Math.min(song.length, b + pad);
    const channels = Array.from({ length: Math.min(2, song.numberOfChannels) }, (_, i) => {
      const x = song.getChannelData(i);
      return circular ? Float32Array.from({ length: to - from }, (_, j) => x[(from + j + x.length * 2) % x.length]) : x.slice(from, to);
    });
    hit = runStretch({ channels, start: a - from, end: b - from, speed, semitones, sampleRate: rate }).then((c) => toBuffer(c, rate));
    cache.set(id, hit);
    if (cache.size > 6) cache.delete(cache.keys().next().value!);
  }
  return hit;
}

let source: AudioBufferSourceNode | null = null;
let startedAt = 0;
let offset = 0;
let looping = false;

export const playing = () => source !== null;

/** Seconds of sound played since the app opened, which tells a full listen from a glance. */
let before = 0;
const current = () => (source && ctx ? Math.max(0, ctx.currentTime - startedAt) : 0);
export const listened = () => before + current();

export function stop() {
  if (!source) return;
  before += current();
  source.onended = null;
  source.stop();
  source.disconnect();
  source = null;
}

export function play(buffer: AudioBuffer, opt: { loop?: boolean; from?: number; gain?: number; delay?: number; ended?: () => void } = {}) {
  stop();
  const c = context();
  const s = c.createBufferSource();
  s.buffer = buffer;
  s.loop = looping = !!opt.loop;
  const g = c.createGain();
  g.gain.value = opt.gain ?? 1;
  s.connect(g).connect(c.destination);
  offset = opt.from ?? 0;
  startedAt = c.currentTime + (opt.delay ?? 0.03);
  s.start(startedAt, offset);
  s.onended = () => {
    if (source !== s) return;
    before += current();
    source = null;
    opt.ended?.();
  };
  source = s;
  return startedAt;
}

/** Seconds into the buffer that is being heard now. */
export function position(): number {
  if (!source?.buffer || !ctx) return 0;
  const heard = ctx.currentTime - (ctx.outputLatency || 0) - startedAt;
  const t = Math.max(0, heard) + offset;
  return looping ? t % source.buffer.duration : Math.min(t, source.buffer.duration);
}

/** How far through the buffer the sound is, from 0 to 1. */
export const progress = () => (source?.buffer ? position() / source.buffer.duration : 0);

export async function openMic(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No microphone here', 'NotAllowedError');
  session('play-and-record');
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (e) {
    session('playback');
    throw e;
  }
}

/** Records one pass of the phrase, lined up with it. */
export async function recordPass(mic: MediaStream, phrase: AudioBuffer, audible: boolean, cancelled: () => boolean) {
  const c = context();
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(mic);
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  try {
    await new Promise<void>((ok, fail) => {
      rec.onstart = () => ok();
      rec.onerror = () => fail(new Error('The recorder stopped'));
      rec.start();
    });
    const recordedFrom = c.currentTime;
    const at = play(phrase, { gain: audible ? 1 : 0, delay: 0.15 });
    const until = at + phrase.duration + (c.outputLatency || 0) + 0.15;
    while (c.currentTime < until && !cancelled()) await new Promise((r) => setTimeout(r, 40));
    stop();
    const lead = at - recordedFrom + (c.outputLatency || 0);
    await new Promise<void>((ok) => { rec.onstop = () => ok(); rec.stop(); });
    if (cancelled()) return null;
    const raw = await decode(new Blob(chunks, { type: rec.mimeType }));
    const from = Math.round(Math.max(0, lead) * raw.sampleRate);
    return { rate: raw.sampleRate, samples: raw.getChannelData(0).slice(from, from + Math.round(phrase.duration * raw.sampleRate)) };
  } finally {
    if (rec.state !== 'inactive') rec.stop();
    mic.getTracks().forEach((t) => t.stop());
    session('playback');
  }
}

export function loudness(b: AudioBuffer) {
  const d = b.getChannelData(0);
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] * d[i];
  return Math.sqrt(sum / (d.length / 4));
}

export function peaks(b: AudioBuffer, perSecond = 200): Float32Array {
  const size = b.sampleRate / perSecond, d = b.getChannelData(0);
  const out = new Float32Array(Math.ceil(b.length / size));
  let max = 0;
  for (let i = 0; i < out.length; i++) {
    let p = 0;
    for (let j = Math.floor(i * size), e = Math.min(d.length, (i + 1) * size); j < e; j += 3) p = Math.max(p, Math.abs(d[j]));
    out[i] = p;
    if (p > max) max = p;
  }
  if (max) for (let i = 0; i < out.length; i++) out[i] /= max;
  return out;
}
