# Adding a lick

1. Make a folder, `licks/<id>/`. The id is lowercase words joined by hyphens.
2. Put in `lead.wav`: the lick alone, cut so that it loops. Add `band.wav` of the same length if there is a backing.
3. Put in `lick.json`, described below. Copying an existing one is the quickest start.
4. Add the id to `licks/deck.json`. The order there is the order of the first cards.
5. Run `npm run licks -- <id>`, then `npm test`.

If you only changed words, notes or chords, `npm run licks -- <id> --tab` leaves the sound alone and is much faster. To remove a lick, delete its folder and its line in `deck.json`, then run `npm run licks -- --tab`.

A lick must be within three semitones of A (or A minor for minor licks), or it is left out. It must use the shared guitar sound: see `tools/recordings/README.md`.

## lick.json

| Field | Meaning |
|---|---|
| `id` | Same as the folder |
| `title` | Shown large on the card |
| `by` | One line under the title |
| `teaches` | The one thing to work on, in a sentence or two |
| `skill` | One of `sixths`, `thirds`, `double-stops`, `voicings`, `changes`, `leaps`, `chromatic`, `position`, `arpeggio`, `bends`, `speed`, `space`, `melody` |
| `key` | The key it was played in, such as `F#m` or `G` |
| `tempo`, `beats_per_bar` | Beats per minute, and beats in a bar |
| `bar_starts` | When each bar starts, in seconds from the start of `lead.wav` |
| `length_seconds` | When the last bar ends, which is where the loop goes back |
| `chords` | One string per bar, in the key it was played in. Each chord has its length in beats: `"Am:2 D7:2"` |
| `notes` | The tab, described below |
| `tab_status` | Start with `DRAFT` if the tab was worked out from the sound |
| `player`, `source`, `licence`, `credit` | Who played it, where it came from, its licence, and the line shown under "Who is playing" |

Other fields are notes for people. The app ignores them.

Each note is `[start, length, string, fret, bend, technique]`:

- `start` and `length` are in seconds.
- `string` counts from 0, the low E, to 5, the high E. `fret` is 0 to 22.
- `bend` is in semitones: 0 for none, 2 for a whole step.
- `technique` is empty or has any of `slide`, `hammer-on`, `pull-off`, `vibrato`, `release` (a bend let down) and `curl` (a quarter-tone bend).

Write the notes in the key they were played in. The tool finds fingerings for the other keys.
