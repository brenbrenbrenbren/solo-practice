/** Loads each lick as the one guitar played it, and lays it over its backing. */
import { lickLength, recipeId, type Pack, type Recipe } from './core/generate';

const RATE = 44100;
const url = (path: string) => new URL(`./packs/${path}`, document.baseURI).href;

async function fetchOk(path: string) {
  const r = await fetch(url(path));
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}

let packs: Promise<Pack[]> | null = null;
export const loadPacks = () => (packs ??= fetchOk('packs.json').then((r) => r.json() as Promise<Pack[]>).catch((e) => { packs = null; throw e; }));

/** One file: the lick or its backing, already through the amp and the room and at its final level. */
async function track(path: string): Promise<Float32Array[]> {
  const b = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await (await fetchOk(path)).arrayBuffer());
  const x = [b.getChannelData(0), b.getChannelData(Math.min(1, b.numberOfChannels - 1))];
  // Each file has a click 0.1 s in and starts 0.15 s after it. Decoders add different amounts of silence.
  let top = 0;
  for (let i = 0; i < RATE * 0.2; i++) if (Math.abs(x[0][i]) > Math.abs(x[0][top])) top = i;
  return x.map((c) => c.subarray(top + Math.round(RATE * 0.15)));
}

export type Mix = 'both' | 'band' | 'lead';
export interface Take { slow?: boolean; shift?: number }

const done = new Map<string, Promise<AudioBuffer>>();
/** The lick as audio that loops without a seam. The slow take and the other keys were played that way, not stretched. */
export function renderRecipe(r: Recipe, pack: Pack, mix: Mix = 'both', take: Take = {}): Promise<AudioBuffer> {
  const name = `${take.slow ? 'slow-' : ''}${take.shift ? `key${take.shift}-` : ''}`, id = `${recipeId(r)}|${mix}|${name}`;
  let hit = done.get(id);
  if (!hit) {
    hit = build(r, pack, mix, name, take.slow ? pack.slow! : 1);
    hit.catch(() => done.delete(id));
    done.set(id, hit);
    if (done.size > 6) done.delete(done.keys().next().value!);
  }
  return hit;
}

async function build(r: Recipe, pack: Pack, mix: Mix, name: string, speed: number): Promise<AudioBuffer> {
  const parts = await Promise.all([...(mix !== 'band' ? ['lead'] : []), ...(mix !== 'lead' && pack.backings ? ['backing-0'] : [])].map((f) => track(`${pack.id}/${name}${f}.mp3`)));
  const size = Math.round((lickLength(r, pack) / speed) * RATE), out = new AudioBuffer({ length: size, numberOfChannels: 2, sampleRate: RATE });
  for (let ch = 0; ch < 2; ch++) {
    const x = new Float32Array(size);
    for (const p of parts) for (let i = 0; i < size; i++) x[i] += p[ch][i] ?? 0;
    out.copyToChannel(x, ch);
  }
  return out;
}
