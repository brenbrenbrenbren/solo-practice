# Guide for agents

This is a practice app for one player who is rebuilding their guitar skills and wants to find a style of their own. Read this before changing anything. `README.md` has the commands.

## What it is for

- The player should become better, soon, and control everything: any song, any key, any tempo, any note.
- The front page writes lines over the player's own chords. It is not a museum of recordings or a pack of licks.
- The use is backing singer-songwriters, blues and country bands. Lines are calm, clean and inventive over ordinary songs of four to six chords. Not stock blues runs, and not fast, note-heavy fusion.
- Finger practice (arpeggios, scales and the like) always runs over real chords, so it stays musical.
- It has to be a pleasure to open: little friction, calm, distinctive, right the first time.
- Test every choice with two questions. Does it make them a better player? Does it remove friction on the iPad? "It was easy to build" is not a reason.

## Rules

1. **One key.** Everything arrives in the key the player is in, and the roller moves sound, tab and chords together. Songs start in A until the player changes it. Only typing a song's own chords sets a new key.
2. **Acoustic is on by default** (December 2026, for some weeks): no bends, nothing written above fret 12. Pedal steel moves become hammer-ons.
3. **Everything written must be playable.** `test/write.test.ts` checks reach, range and that strong notes fit the chord.
4. **Guitar tab always**, with chords written above it at the beat where they change.
5. **One real guitar.** The sound is Meta Steel Guitar (CC0): every string and fret recorded on its own. Play the exact string and fret in the tab. Never bend, stretch, glide or pitch-shift a recording, and add no artificial room. Hammer-ons and slides are the soft recording without its pick.
   The line must stand out as separate notes: the band stays at least 10 dB under it and plays at most twice a bar unless asked.
   On an iPhone sound must start inside the tap (`wake` in `sound.ts`), and the page always comes from the network first (`src/sw.js`): an old page asks for recordings that are gone.
6. **You probably can't hear.** Don't call a sound good because it measures well. The player's ear decides.
7. **Keep it legal.** No audio taken from streaming services or YouTube. Link to published tabs, never copy them.
8. **This repository is public.** Never commit personal details, conversations, likes, or music the player owns or bought.
9. **Pedal steel tuning is not known yet.** Ask before writing anything that assumes one.

10. **An empty screen.** Always visible: chords, key, menu, tab, Play, speed, keep, New line. Nothing else. New controls go in the menu, or appear when a bar or note is tapped. `test/song.mjs` counts them.
11. **Dark.** Warm near-black and bone, with amber only for Play and the note that is sounding.

## How it works

| File | Job |
|---|---|
| `src/play/main.ts` | The front page: chords, roller, editing, kept lines, guided practice, shortcut keys |
| `src/play/write.ts` | Writes the lines. A search over hand shapes, scored for chord fit, contour and how far the hand moves |
| `src/play/music.ts` | Reads typed chords, guesses the key, scales that bend to hold each chord |
| `src/play/sound.ts` | Plays the guitar: line, band, loop, changes while playing. Loads only the strings and frets it needs |
| `src/play/sheet.ts` | Draws the tab |
| `src/core/theory.ts` | Keys, chords and Nashville numbers |
| `src/sync.ts`, `src/github.ts` | Likes, requests, routines, and lines sent in by helpers |
| `src/sw.js` | Offline use |

Melodies are built from the groupings in [docs/vocabulary.md](docs/vocabulary.md), never from running a scale or a pentatonic box. Single notes lead the mix; two-note lines have independent voices, because parallel sixths and thirds all the time are not what the player wants.

To write better music, start in `write.ts`: `IDEAS` and `idea` (groupings), `MIXES` (which kinds of playing follow each other), `RHYTHMS`, `CONTOURS`, and the scores in `fit` and `move`.

The earlier app is `classic.html`: `src/main.ts` and the rest of `src/`. It practises recordings, including the player's own. `licks/` holds its seven recorded licks, which `npm run licks` turns into `public/packs/`. The player rejected those licks, so don't add more like them.

## Common jobs

- **Send the player a line, or a line with exact notes:** [docs/likes-and-requests.md](docs/likes-and-requests.md#send-a-line-to-play).
- **Add a recorded lick to the earlier app:** [docs/adding-a-lick.md](docs/adding-a-lick.md). It needs no code change.
- **Steer the earlier app, add a routine, or read likes:** [docs/likes-and-requests.md](docs/likes-and-requests.md).
- **Add a video:** add an entry to `public/videos.json`. It plays in YouTube's own player.
- **Change the look:** check 1133×744 and 1133×610 (iPad mini, with and without browser bars), 744×1133, 390×690 (phone) and 1440×820. `node test/song.mjs out` saves pictures.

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
| Seven recorded Stratocaster blues licks | Fret noise, stock blues, and nothing about them could be changed |
| Fixed lick packs, bought or free | The player wants to control the lick, not collect twenty of them |
| A piano playing both band and line | The two blurred together, so notes weren't distinct |
| Taking turns with the app, or trading licks | Vetoed |
| Every control on one screen | Cluttered |
| Busy fusion lines | The opposite of the style the player is after |

## The copy on claude.ai

The app also runs as a private page on claude.ai, with likes in that page's own database. The same build works in both places. Keep it working until the player says they have moved.
