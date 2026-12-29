/**
 * How the app shares requests, routines, likes and progress with whoever helps choose the music.
 * It uses the first of these that is there:
 *   1. the database of the claude.ai page, when the app runs there
 *   2. a private GitHub repository, once a link code is saved in Settings (github.ts)
 *   3. feed.json beside the app, read only. Swipes then stay on the device.
 *
 * Collections: requests, routines and videos are written for the app. swipes and licks are written by it.
 */
import { GitHub, readCode, savedCode } from './github';
import type { Weights } from './core/generate';
import type { Lick, Song } from './store';

export interface Request {
  id: string;
  /** The person's own description, shown back to them. */
  text: string;
  /** Pulls on lick features, from -2 to 2, such as {"bends": 1.5, "voice:electric": 1}. */
  weights: Weights;
  at: number;
  off?: boolean;
  /** A line to play, written by whoever answered the request. docs/likes-and-requests.md has the format. */
  line?: Record<string, unknown>;
}

export type Step =
  | { kind: 'timer'; label: string; minutes: number; note?: string }
  | { kind: 'licks'; label: string; count: number; tempo?: number; key?: 'home' | 'new'; ear?: boolean; minutes?: number }
  | { kind: 'discover'; label: string; keep: number };

export interface Routine {
  id: string;
  name: string;
  steps: Step[];
  at?: number;
}

export interface Swipe {
  id: string;
  title: string;
  verdict: 'like' | 'pass' | 'favourite' | 'later';
  features: string[];
  at: number;
  /** What it was, in words, for whoever reads the likes later. */
  about: { source: string; player: string; teaches: string; chords?: string; bars?: string; video?: string };
  /** Practice means the star was tapped there: favourite is on, like is off. */
  where: 'discover' | 'practice';
  /** The quick pick that was on, and why the card was dealt. A surprise ignored taste on purpose. */
  pick?: string;
  dealt?: 'opening' | 'surprise' | 'request' | 'taste';
  request?: string;
  /** Whole seconds played at full speed and slowed down. A video plays elsewhere, so only opening it is known. */
  played?: { full: number; slow: number };
  slow?: boolean;
  opened?: boolean;
}

export interface Snap { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
interface Doc { set(v: unknown): Promise<unknown> }
interface Collection { get(): Promise<{ docs: Snap[] }>; onSnapshot(ok: (s: { docs: Snap[] }) => void, bad?: (e: unknown) => void): () => void }
export interface Db { doc(path: string): Doc; collection(path: string): Collection }

let db: Db | null = null;
export const linked = () => db !== null;

const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, low: number, high: number, or: number) => (typeof v === 'number' && isFinite(v) ? Math.min(high, Math.max(low, v)) : or);

function toRequest(id: string, d: Record<string, unknown>): Request | null {
  const weights: Weights = {};
  for (const [k, v] of Object.entries((d.weights as object) ?? {})) if (typeof v === 'number') weights[k] = num(v, -2, 2, 0);
  return text(d.text) ? { id, text: text(d.text), weights, at: num(d.at, 0, 1e14, 0), off: d.off === true, ...(d.line && typeof d.line === 'object' ? { line: d.line as Record<string, unknown> } : {}) } : null;
}

function toRoutine(id: string, d: Record<string, unknown>): Routine | null {
  const steps = (Array.isArray(d.steps) ? d.steps : []).slice(0, 20).flatMap((s: Record<string, unknown>): Step[] => {
    const label = text(s?.label, 80);
    if (s?.kind === 'timer') return [{ kind: 'timer', label: label || 'Play', minutes: num(s.minutes, 0.5, 60, 5), note: text(s.note) }];
    if (s?.kind === 'licks') {
      return [{
        kind: 'licks', label: label || 'Licks', count: Math.round(num(s.count, 1, 12, 1)),
        tempo: s.tempo === undefined ? undefined : num(s.tempo, 30, 110, 70), key: s.key === 'new' ? 'new' : 'home',
        ear: s.ear === true, minutes: s.minutes === undefined ? undefined : num(s.minutes, 0.5, 60, 5),
      }];
    }
    if (s?.kind === 'discover') return [{ kind: 'discover', label: label || 'Find something new', keep: Math.round(num(s.keep, 1, 10, 1)) }];
    return [];
  });
  return text(d.name) && steps.length ? { id, name: text(d.name, 60), steps, at: num(d.at, 0, 1e14, 0) } : null;
}

/** A YouTube video worth learning from. It is only ever played by YouTube's own player. */
export interface Video {
  id: string;
  video: string;
  start: number;
  player: string;
  title: string;
  instrument: string;
  skills: string[];
  why: string;
  level: string;
  channel: string;
  /** Where the player or publisher offers the notes. */
  tab?: { kind: string; url: string; note: string };
  /** The same music played slowly, as another video. */
  slow?: string;
}

export function toVideo(d: Record<string, unknown>, id = text(d.id, 60)): Video | null {
  const video = text(d.video, 11);
  if (!id || !/^[\w-]{11}$/.test(video) || !text(d.title)) return null;
  const t = d.tab as Record<string, unknown> | undefined, url = text(t?.url, 300), slow = text(t?.slow_video, 11);
  return {
    ...(url.startsWith('https://') ? { tab: { kind: text(t!.kind, 40), url, note: text(t!.note, 160) } } : {}),
    ...(/^[\w-]{11}$/.test(slow) ? { slow } : {}),
    id, video, start: num(d.start, 0, 36000, 0), player: text(d.player, 80), title: text(d.title, 90), instrument: text(d.instrument, 20) || 'other',
    skills: (Array.isArray(d.skills) ? d.skills : []).map((x) => text(x, 20)).filter(Boolean), why: text(d.why, 240), level: text(d.level, 10), channel: text(d.channel, 80),
  };
}

const rowsOf = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

async function feed(on: { requests(r: Request[]): void; routines(r: Routine[]): void }) {
  const d: Record<string, unknown> = await fetch('./feed.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const each = <T>(v: unknown, f: (id: string, d: Record<string, unknown>) => T | null) => rowsOf(v).flatMap((x) => f(text(x.id, 60), x) ?? []);
  on.requests(each(d.requests, toRequest).filter((r) => !r.off).sort((a, b) => b.at - a.at));
  on.routines(each(d.routines, toRoutine));
}

export async function connect(on: {
  videos(v: Video[]): void;
  requests(r: Request[]): void;
  routines(r: Routine[]): void;
  licks(l: { lick: Lick | null; song?: Song; id: string; updated: number }[]): void }) {
  const claude = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
  const link = readCode(savedCode() ?? '');
  db = claude?.use ? ((await claude.use('db').catch(() => null)) as Db | null) : link ? new GitHub(link) : null;
  if (!db) return feed(on);
  const rows = <T>(docs: Snap[], f: (id: string, d: Record<string, unknown>) => T | null) =>
    docs.flatMap((s) => { const r = s.exists ? f(s.id, s.data() ?? {}) : null; return r ? [r] : []; });
  const quiet = (e: unknown) => console.warn('sync', e);
  db.collection('requests').onSnapshot((s) => on.requests(rows(s.docs, toRequest).filter((r) => !r.off).sort((a, b) => b.at - a.at)), quiet);
  db.collection('videos').onSnapshot((s) => on.videos(rows(s.docs, (id, d) => toVideo(d, id))), quiet);
  db.collection('routines').onSnapshot((s) => on.routines(rows(s.docs, toRoutine)), quiet);
  await db.collection('licks').get().then((s) => on.licks(rows(s.docs, (id, d) => ({
    id, updated: num(d.updated, 0, 1e14, 0), song: d.song as Song | undefined,
    lick: d.gone ? null : unpack(d.lick as Lick),
  })))).catch(quiet);
}

// Database values are plain JSON, so tab files travel as text.
const pack = (l: Lick) => JSON.parse(JSON.stringify({ ...l, tab: l.tab && { ...l.tab, bytes: undefined, b64: l.tab.bytes && l.tab.bytes.length < 150_000 ? btoa(Array.from(l.tab.bytes, (b) => String.fromCharCode(b)).join('')) : undefined } }));
function unpack(l: Lick): Lick {
  const copy = structuredClone(l) as Lick;
  const b64 = (copy.tab as { b64?: string } | undefined)?.b64;
  if (copy.tab && b64) copy.tab.bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (copy.tab && !copy.tab.tex && !copy.tab.bytes) delete copy.tab;
  return copy;
}

// One write at a time for each document. If more changes come in meanwhile, only the newest is sent.
const queue = new Map<string, unknown>();
const busy = new Set<string>();
function write(path: string, value: unknown) {
  if (!db) return;
  queue.set(path, value);
  if (busy.has(path)) return;
  busy.add(path);
  void (async () => {
    while (queue.has(path)) {
      const v = queue.get(path);
      queue.delete(path);
      await db!.doc(path).set(v).catch((e) => console.warn('sync', e));
    }
    busy.delete(path);
  })();
}

/** Each swipe is its own document, so a change of mind shows. */
export const sendSwipe = (s: Swipe) => write(`swipes/${s.id}-${s.at}`, JSON.parse(JSON.stringify(s)));
export const sendLick = (l: Lick, song: Song | undefined) => write(`licks/${l.id}`, { lick: pack(l), song: song ?? null, updated: l.updated ?? 0 });
export const sendGone = (id: string) => write(`licks/${id}`, { gone: true, updated: Date.now() });
