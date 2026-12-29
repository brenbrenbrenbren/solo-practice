# Guide for agents

This is a practice app for one player who is rebuilding their guitar skills and wants to find a style of their own. Read this before changing anything. `README.md` has the commands.

## What it is for

- The player should become better, soon. Every card teaches one definite, fairly advanced thing.
- It should feel inventive, clean and beautiful. The use is backing singer-songwriters, blues and country bands: sophisticated lines that still sit over ordinary songs of four to six chords. No stock blues runs.
- It has to be a pleasure to open: little friction, calm, distinctive, right the first time.
- Test every choice with two questions. Does it make them a better player? Does it remove friction on the iPad? "It was easy to build" is not a reason.

## Rules

1. **One sound.** Every guitar lick has the same guitar, amplifier and cabinet. Never mix sources with different sounds. A second instrument, such as violin, is welcome later as one more consistent voice.
2. **Real playing.** No synthetic tones, and no home-built samplers.
3. **One shared key.** Every lick starts in A or A minor. The ♭ and ♯ buttons move the sound, tab and chords together, and the chosen key stays set from card to card. A recording moves at most three semitones from where it was played.
4. **Guitar tab always**, whatever instrument plays, with chords written above it at the beat where they change.
5. **Say when tab is a draft.** Tab worked out from sound is marked as a draft on the card.
6. **You probably can't hear.** Don't call a sound good because it measures well. The player's ear decides.
7. **Keep it legal.** No audio taken from streaming services or YouTube. Link to published tabs, never copy them. Each lick states its source and licence.
8. **This repository is public.** Never commit personal details, conversations, likes, or music the player owns or bought.
9. **Pedal steel tuning is not known yet.** Ask before writing anything that assumes one.

## How it works

`licks/<id>/` holds a recording and its notes. `npm run licks` moves each recording into every key it can reach and to 65% speed, finds a comfortable fingering for each key, and writes `public/packs/`. The app only plays those files. It never changes pitch or speed itself, except for recordings the player opens.

| File | Job |
|---|---|
| `src/main.ts` | Screens, gestures, shortcut keys, and the shared key |
| `src/core/generate.ts` | Describes licks by feature and deals the next card |
| `src/core/gate.ts` | Practice rules: three clean reps add 3%, a miss takes 5% |
| `src/core/theory.ts` | Keys, chords and Nashville numbers |
| `src/core/stretch.ts` | Slows down recordings the player opens |
| `src/packs.ts` | Loads licks and trims them to a seamless loop |
| `src/tab.ts` | Draws the tab and the chords above it |
| `src/audio.ts`, `src/wave.ts`, `src/score.ts` | Playback and recording, the waveform, the picture on each card |
| `src/store.ts` | Everything kept on the device (IndexedDB) |
| `src/sync.ts`, `src/github.ts` | Likes, requests and routines shared with helpers |
| `src/sw.js` | Offline use |

Parts of `generate.ts` can join phrases from several performances. No current lick uses that.

## Common jobs

- **Add a lick:** [docs/adding-a-lick.md](docs/adding-a-lick.md). It needs no code change.
- **Suggest a kind of lick, add a routine, or read likes:** [docs/likes-and-requests.md](docs/likes-and-requests.md).
- **Add a video:** add an entry to `public/videos.json`. It plays in YouTube's own player.
- **Change the look:** check 1133×744 and 1133×610 (iPad mini, with and without browser bars), 744×1133, 390×690 (phone) and 1440×820. `node test/discover.mjs out` saves pictures.

Run `npm test` before publishing. After a failure, re-run only what failed. Don't loosen a check to make it pass unless the rule it checks has changed.

## Tried and rejected

| Tried | Why it went |
|---|---|
| Synthetic tones | Sounded lifeless |
| AI music generators | Not good enough for music |
| Many recordings from different players and datasets | The sound changed from card to card |
| Slides made by bending the pitch of recorded notes | Sounded very bad |
| A sampler built from free single-note guitar samples with a measured amplifier | Still sounded fake |
| Classical violin showpieces | Not the player's music. Folk and classical *melodies* are fine if they sit over ordinary chords |
| A large deck of easy-to-make cards | A few strong cards are better |

The current sound, one real Stratocaster player, went in on 28 December 2026. The player has not judged it yet.

## The copy on claude.ai

The app also runs as a private page on claude.ai, with likes in that page's own database. The same build works in both places. Keep it working until the player says they have moved.
