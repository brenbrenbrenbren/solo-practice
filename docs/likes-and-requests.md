# Likes, progress, requests and routines

These live as small JSON files in a **separate private repository**, because this one is public. Anyone or anything that can open that repository can read and write them. The app reads them when it opens, and writes each swipe as it happens. Swipes made offline are sent later.

## Setting it up

1. Create a private repository with a README in it.
2. Create a [fine-grained access token](https://github.com/settings/personal-access-tokens/new) for that repository only, with **Contents: read and write** and nothing else.
3. In the app, open Settings and paste the link code, which is `owner/repository:token`. Do this once on each device.

The code stays on that device. Without one, the app works the same, but likes stay on the device and requests come from `public/feed.json`.

## Files the app writes

`swipes/<card>-<time>.json`, one for each swipe:

| Field | Meaning |
|---|---|
| `verdict` | `like`, `pass`, `favourite` or `later` |
| `id`, `title`, `about` | The card, and what it was in words |
| `features` | What the card was made of, using the names below |
| `at` | When, in milliseconds since 1970 |
| `where` | `discover`, or `practice` if the star was tapped there (`like` then means the star was taken off) |
| `pick`, `dealt`, `request` | The filter that was on, why the card came up (`opening`, `surprise`, `request`, `taste`), and which request it answered |
| `played` | Seconds heard at full speed and slowed down. Videos have `opened` instead |

`licks/<id>.json` holds each kept lick with its practice progress. `{"gone": true}` means it was deleted.

Read `like` and `pass` together with `played`. A pass after two seconds says less than one after a minute. Swipes from before 28 December 2026, 23:54 UTC judged sounds that have since been taken out.

## Files you write

`requests/<id>.json` steers what comes up next. The newest four count. Add `"off": true` to retire one.

```json
{ "text": "singing lines", "weights": { "skill:melody": 2, "busy": -1 }, "at": 1798500000000 }
```

`text` is shown on the card as "You asked for …". Weights run from -2 to 2 and use these names:

- `skill:` followed by any skill in [adding-a-lick.md](adding-a-lick.md)
- `length:short`, `length:long`, `length:solo`
- `bends`, `double-stops`, `spacious`, `busy`, `high`, `low`, `slow`, `steady`, `minor`, `major`, `classic` (stock blues runs), `video`
- `voice:electric`, and `style:` followed by a lick's id

### Send a line to play

Add `line` to a request and it appears in the app under My lines, "Made for you". `weights` can be `{}`.

```json
{ "text": "something for the bridge", "weights": {}, "at": 1798500000000, "line": {
  "title": "For the bridge", "chords": "G D Em C,D", "key": "G", "beats": 4, "tempo": 76,
  "wish": { "style": "sixths", "busy": 1, "where": "middle", "room": false, "acoustic": true },
  "notes": [ { "at": 0, "d": 1, "spots": [ { "s": 3, "f": 4 }, { "s": 5, "f": 3 } ] } ]
} }
```

- `chords`: a space starts a new bar, a comma puts two chords in one bar.
- `beats` is 4 or 3. `wish`, `tempo` and `title` are optional. Styles: `mix`, `melody`, `voices`, `sixths`, `thirds`, `steel`, `open`, `arpeggio`, `scale`, `skip`, `approach`. `busy` is 1 to 3, `where` is `low`, `middle` or `high`.
- `notes` is optional. Without it the app writes the line, the same one every time for the same `seed` (a number). With it, exactly those notes are used. `at` and `d` are beats from the start of the line and how long; `s` is the string, 0 for low E to 5 for high E; `f` is the fret. A note may have `how` (`slide`, `hammer`, `pull`), `scoop` (frets), `bend` (semitones, on the first spot) and `ring`.
- The line moves into whichever key the player is using.

Keeping a line in the app writes a `like` to `swipes/` with its chords and notes.

`routines/<id>.json` adds a practice routine:

```json
{ "name": "Before dinner", "at": 1798500000000, "steps": [
  { "kind": "timer", "label": "Long tones", "minutes": 5, "note": "optional" },
  { "kind": "licks", "label": "Two at 70", "count": 2, "tempo": 70, "key": "new", "ear": true, "minutes": 3 },
  { "kind": "discover", "label": "Find one to keep", "keep": 1 }
] }
```

`tempo`, `key` (`home` or `new`), `ear` and `minutes` are optional.

`videos/<id>.json` adds a video, in the same form as an entry in `public/videos.json`.
