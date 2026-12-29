# Solo practice

A personal practice app for guitar. Type a song's chords and it writes something good to play over them, as tab: melodies, two independent voices, sixths, thirds, pedal steel moves, ringing chords, and finger practice (arpeggios, scales, string skips, approach notes). Everything can be changed: the key, on a roller; the tempo; how busy it is; any bar; any note. A recorded steel-string acoustic plays the line and a quiet band. Guided practice follows how cleanly you play.

`classic.html` is the earlier app, for practising recordings, with swiping, routines and videos.

It is an ordinary web app (TypeScript, Vite) with no server. It is laid out for an iPad mini first, and works on iPhone and Mac.

**Working on it with an AI agent? Start with [AGENTS.md](AGENTS.md).**

## Commands

Needs Node 22 or newer. The browser checks also need Google Chrome.

| To | Run |
|---|---|
| Install | `npm install` |
| Try it | `npm run dev` |
| Test | `npm test` |
| Publish | `npm run publish-site` |

`publish-site` tests the app, builds it and puts it on the `gh-pages` branch, which GitHub Pages serves.

Only for changing licks: `npm run licks` turns `licks/` into the sound and tab the app plays. It also needs [uv](https://docs.astral.sh/uv/), `ffmpeg` and `rubberband` (`apt install rubberband-cli ffmpeg`, or `brew install rubberband ffmpeg uv`). The result is kept in the repository, so nothing else needs these.

## Where things are

| Folder | What it holds |
|---|---|
| `licks/` | The licks, as plain files. [How to add one](docs/adding-a-lick.md) |
| `src/play/` | The app |
| `src/` | The earlier app at `classic.html`, and what the two share (`core/theory.ts`, `sync.ts`, `github.ts`, `sw.js`) |
| `public/` | Files served as they are: `packs/` is made from `licks/`, `videos.json` lists videos, `feed.json` holds requests and routines for anyone without linked likes |
| `test/` | Unit tests (`*.test.ts`) and browser checks (`*.mjs`) |
| `public/guitar/`, `tools/guitar/` | A recording of every string and fret, and the script that prepared them |
| `tools/licks/` | Makes `public/packs` from `licks/` |
| `tools/recordings/` | How the recordings were turned into licks |
| `serve/` | Installs the app from a Mac over home Wi-Fi, without any website |
| `docs/` | The lick format, and [likes and requests](docs/likes-and-requests.md) |

## Credits

- Guitar on the front page: [Meta Steel Guitar](https://github.com/facebookincubator/Meta-open-sound) (CC0 1.0), trimmed, tuned and levelled.
- Guitar in the earlier app: [GuitarJam](https://huggingface.co/datasets/Julian-br/GuitarJam) by Julian-br, one player improvising on a Fender Stratocaster (CC0 1.0), played back through a captured tube amplifier and a measured cabinet.
- Tab drawing: [alphaTab](https://alphatab.net) (MPL 2.0) with the Bravura music font (SIL Open Font License).
- Type: Familjen Grotesk and Libre Caslon Condensed (SIL Open Font License).
- Key and speed changes: [Rubber Band](https://breakfastquay.com/rubberband/), run when licks are built. It is not part of the app.
