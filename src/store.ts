/** Everything is kept on this device, in IndexedDB. Falls back to memory if storage is blocked. */
import type { Progress } from './core/gate';
import type { Recipe, Weights } from './core/generate';
import type { MinorStyle } from './core/theory';

export interface Song {
  id: string;
  title: string;
  duration: number;
  /** Set when the app built this from its recorded performances. */
  recipe?: Recipe;
}

export type Shelf = 'favourite' | 'later';

export interface Lick {
  id: string;
  songId: string;
  name: string;
  start: number;
  end: number;
  key: string;
  chart: string;
  /** Where each bar starts, as a fraction of the phrase. The first is always 0. */
  bars: number[];
  tags: string[];
  tab?: { name: string; firstBar: number; tex?: string; bytes?: Uint8Array };
  progress: Progress;
  /** Favourites come first. Licks set aside for later are not due for practice. */
  shelf?: Shelf;
  updated?: number;
}

export interface Take {
  id: string;
  lickId: string;
  at: number;
  tempo: number;
  shift: number;
  rate: number;
  samples: Float32Array;
}

export interface Settings {
  keys: Record<string, string>;
  earSpeed: number;
  minor: MinorStyle;
  /** The key every lick plays in, in semitones from the A they are all stored in. */
  key: number;
  recordOverTrack: boolean;
  taste: Weights;
  /** Set once the taste learned from the old recordings has been forgotten. */
  oneGuitar?: boolean;
  seen: string[];
  /** Saved videos, by id, and where in each the good part starts. */
  videos: Record<string, Shelf | 'kept'>;
  marks: Record<string, number>;
}

type Row = { songs: Song; licks: Lick; audio: { id: string; file: Blob }; takes: Take; settings: { id: string; value: Settings } };
type Name = keyof Row;
const NAMES: Name[] = ['songs', 'licks', 'audio', 'takes', 'settings'];

const memory = new Map<Name, Map<string, unknown>>(NAMES.map((n) => [n, new Map()]));
let db: IDBDatabase | null = null;
export let persistent = false;

export async function openStore() {
  try {
    db = await new Promise<IDBDatabase>((ok, fail) => {
      const r = indexedDB.open('solo-practice', 1);
      r.onupgradeneeded = () => NAMES.forEach((n) => r.result.createObjectStore(n, { keyPath: 'id' }));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    persistent = true;
    navigator.storage?.persist?.().catch(() => {});
  } catch {
    db = null;
  }
}

function ask<T>(name: Name, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((ok, fail) => {
    const tx = db!.transaction(name, mode);
    const r = run(tx.objectStore(name));
    tx.oncomplete = () => ok(r.result as T);
    tx.onabort = tx.onerror = () => fail(tx.error ?? r.error);
  });
}

export const all = async <K extends Name>(n: K): Promise<Row[K][]> =>
  db ? ask(n, 'readonly', (s) => s.getAll()) : ([...memory.get(n)!.values()] as Row[K][]);
export const get = async <K extends Name>(n: K, id: string): Promise<Row[K] | undefined> =>
  db ? ask(n, 'readonly', (s) => s.get(id)) : (memory.get(n)!.get(id) as Row[K]);
export async function put<K extends Name>(n: K, row: Row[K]) {
  if (db) await ask(n, 'readwrite', (s) => s.put(row));
  else memory.get(n)!.set(row.id, row);
}
export async function remove(n: Name, id: string) {
  if (db) await ask(n, 'readwrite', (s) => s.delete(id));
  else memory.get(n)!.delete(id);
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
