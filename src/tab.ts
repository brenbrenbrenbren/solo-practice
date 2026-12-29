/** Draws the tab for one phrase with alphaTab, and says where the playhead belongs. */
import type * as AT from '@coderline/alphatab';
import type { Lick } from './store';

let lib: Promise<typeof AT> | null = null;
const load = () => (lib ??= import('@coderline/alphatab'));

function parse(at: typeof AT, tab: NonNullable<Lick['tab']>) {
  const settings = new at.Settings();
  if (tab.tex) {
    const importer = new at.importer.AlphaTexImporter();
    importer.initFromString(tab.tex, settings);
    return importer.readScore();
  }
  return at.importer.ScoreLoader.loadScoreFromBytes(tab.bytes!, settings);
}

/** Checks a file before it is kept. Throws if it holds no readable tab. */
export async function inspect(bytes: Uint8Array) {
  const at = await load();
  const score = parse(at, { name: '', firstBar: 1, bytes });
  const track = pickTrack(score);
  if (!track) throw new Error('no tab');
  return { bars: score.masterBars.length, track: track.name };
}

const pickTrack = (score: AT.model.Score) =>
  score.tracks.find((t) => t.staves.some((s) => s.isStringed && !s.isPercussion)) ?? null;

export interface TabView {
  /** x and y of the playhead, for a bar in the phrase and a place within that bar from 0 to 1. */
  place(bar: number, within: number): { x: number; y: number; h: number } | null;
  destroy(): void;
}

/** A chord written above the tab, at a place from 0 to 1 within its bar. */
export interface Change { bar: number; at: number; name: string; number?: string[] }

export async function drawTab(host: HTMLElement, lick: Lick, shift: number, colors: { ink: string; soft: string }, changes: Change[] = []): Promise<TabView | null> {
  const at = await load();
  const tab = lick.tab!;
  const score = parse(at, tab);
  const track = pickTrack(score);
  if (!track || !host.isConnected) return null;

  if (shift) {
    const notes = track.staves[0].bars.slice(tab.firstBar - 1, tab.firstBar - 1 + lick.bars.length)
      .flatMap((b) => b.voices.flatMap((v) => v.beats.flatMap((x) => x.notes)));
    const low = Math.min(...notes.map((n) => n.fret));
    const high = Math.max(...notes.map((n) => n.fret));
    let move = shift;
    if (low + move < 0) move += 12;
    if (high + move > 22 && low + move - 12 >= 0) move -= 12;
    for (const n of notes) n.fret += move;
  }

  const wide = host.clientWidth;
  const count = lick.bars.length;
  // As many bars to a line as stay readable. The host scrolls when that takes more lines.
  const beats = track.staves[0].bars.slice(tab.firstBar - 1, tab.firstBar - 1 + count).map((b, i) => Math.max(...b.voices.map((v) => v.beats.length), changes.filter((c) => c.bar === i).length * 2));
  const fit = Math.max(1, Math.floor((wide - 50) / (Math.max(4, ...beats) * 18)));
  const rows = Math.max(count > 4 || (count > 2 && wide < 760) ? 2 : 1, Math.ceil(count / fit));
  const hex = (c: string) => at.model.Color.fromJson(c)!;
  const draw = async (scale: number) => {
    host.replaceChildren();
    const api = new at.AlphaTabApi(host, {
      core: { useWorkers: false, enableLazyLoading: false, fontDirectory: new URL('./font/', document.baseURI).href, engine: 'svg' },
      player: { playerMode: at.PlayerMode.Disabled },
      display: {
        staveProfile: at.StaveProfile.Tab,
        startBar: tab.firstBar,
        barCount: count,
        barsPerRow: Math.ceil(count / rows),
        // Close-set notes get smaller figures, so two-digit frets never run together.
        scale,
        padding: [8, 4],
        ...(changes.length ? { firstSystemPaddingTop: ROOM, systemPaddingTop: ROOM } : {}),
        stretchForce: 1,
      },
      notation: {
        rhythmMode: at.TabRhythmMode.ShowWithBars,
        elements: Object.fromEntries(['ScoreTitle', 'ScoreSubTitle', 'ScoreArtist', 'ScoreAlbum', 'ScoreWords', 'ScoreMusic', 'ScoreWordsAndMusic', 'ScoreCopyright', 'GuitarTuning', 'TrackNames', 'EffectTempo', 'EffectChordNames', 'ChordDiagrams', 'EffectDynamics'].map((k) => [k, false])),
      },
    } as unknown as AT.Settings);
    const r = api.settings.display.resources;
    r.tablatureFont = at.model.Font.withFamilyList(['Familjen Grotesk', 'sans-serif'], 14, at.model.FontStyle.Plain, at.model.FontWeight.Bold);
    r.mainGlyphColor = r.secondaryGlyphColor = r.scoreInfoColor = hex(colors.ink);
    r.staffLineColor = r.barSeparatorColor = r.barNumberColor = hex(colors.soft);

    await new Promise<void>((ok, fail) => {
      const timer = setTimeout(() => fail(new Error('tab timeout')), 15000);
      api.postRenderFinished.on(() => { clearTimeout(timer); ok(); });
      api.error.on((e) => { clearTimeout(timer); fail(e); });
      api.renderScore(score, [track.index]);
    });
    return api;
  };
  const size = Math.max(0.95, Math.min(wide > 900 && innerHeight > 700 ? 1.6 : 1.25, (wide - 50) / (Math.ceil(count / rows) * Math.max(4, ...beats)) / 17));
  let api = await draw(size);
  // Nearly fits: draw it again a little smaller, so nothing has to scroll.
  const box = host.parentElement, pad = box && getComputedStyle(box);
  const fits = pad ? (box.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom)) / host.offsetHeight : 1;
  if (fits < 1 && fits > 0.68 && size > 0.8) {
    api.destroy();
    api = await draw(Math.max(0.8, size * fits * 0.98));
  }

  type Spot = { at: number; x: number };
  const bars: { spots: Spot[]; end: number; y: number; h: number }[] = [];
  for (const system of api.boundsLookup?.staffSystems ?? []) {
    for (const master of system.bars) {
      const i = master.index - (tab.firstBar - 1);
      const bar = master.bars[0];
      if (i < 0 || i >= count || !bar) continue;
      const length = score.masterBars[master.index].calculateDuration();
      bars[i] = {
        spots: bar.beats.map((b) => ({ at: b.beat.playbackStart / length, x: b.onNotesX })),
        end: master.visualBounds.x + master.visualBounds.w,
        y: system.visualBounds.y,
        h: system.visualBounds.h,
      };
    }
  }
  const view: TabView = {
    place(bar, within) {
      const b = bars[bar];
      if (!b?.spots.length) return null;
      let i = b.spots.length - 1;
      while (i > 0 && b.spots[i].at > within) i--;
      const a = b.spots[i];
      const next = b.spots[i + 1] ?? { at: 1, x: b.end };
      const t = Math.min(1, Math.max(0, (within - a.at) / Math.max(1e-6, next.at - a.at)));
      return { x: a.x + (next.x - a.x) * t, y: b.y, h: b.h };
    },
    destroy: () => api.destroy(),
  };
  writeChanges(host, view, changes);
  return view;
}

/** Room above each line of tab for the chords. */
const ROOM = 30;

/** Each chord goes over the beat where it comes in. A new line repeats the chord it starts on. */
function writeChanges(host: HTMLElement, view: TabView, changes: Change[]) {
  let line = -1, said = '';
  const shown: [HTMLElement, number, number][] = [];
  for (const c of changes) {
    const p = view.place(c.bar, c.at);
    if (!p) continue;
    if (p.y === line && c.name === said) continue;
    const el = document.createElement('span');
    el.className = 'change';
    el.dataset.at = String(c.bar + c.at);
    el.innerHTML = '<b></b><i></i>';
    el.children[0].textContent = c.name;
    if (c.number) {
      const extra = document.createElement('sup');
      extra.textContent = c.number[1];
      el.children[1].append(c.number[0], extra);
    }
    host.append(el);
    el.style.transform = `translate(${Math.round(p.x) - 6}px, ${Math.round(p.y - el.offsetHeight - 1)}px)`;
    shown.push([el, p.x, p.y]);
    line = p.y; said = c.name;
  }
  // Numbers go when any two chords would touch.
  if (shown.some(([el, x, y], i) => shown[i + 1]?.[2] === y && x + el.offsetWidth + 6 > shown[i + 1][1])) host.classList.add('tight');
  else host.classList.remove('tight');
}
