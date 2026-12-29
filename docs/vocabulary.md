# The groupings the melodies use

These are general techniques, not anyone's licks. Each bar of melody is built from one of them (`IDEAS` and `idea` in `src/play/write.ts`), and bar two of a phrase says bar one's again from a new place. Tap a bar to see which one it is.

| Name in the code | What it does |
|---|---|
| `turn` | A short turn around one note |
| `four` | Root, second, third and fifth out of order |
| `triad` | The triad on the chord's third or fifth, broken up, over the chord |
| `pedal` | One note keeps returning while the line walks past it |
| `threes` | Three-note groups across an even beat |
| `leap` | A wide leap, then steps back |
| `fall` | A walk down with one extra half step, only from 6 to 5, 2 to 1, 1 to 7 on a dominant, or 4 to 3 on a minor chord |
| `stairs` | A step down, then a drop of a third or more, and again from there |
| `pairs` | Two neighbouring notes, then the next pair a skip higher |
| `shadow` | The note, the fret below, and back |

Lines enter the next bar from a step away, from a fret below, or around the note from both sides. Some landings arrive late, from the note above.

Climbs are short and made of leaps. Falls are longer and go by step.

## What gets thrown out

The app drafts each tune up to 24 times and keeps the one with the fewest of these (`flaws` in `write.ts`): pentatonic runs, long climbs by step, the root on most chord changes, a leap to the edge that keeps going, the top note hit again and again, a bar said twice note for note, and notes repeated for no reason. Reaching the new chord's third by step counts in a draft's favour. Two-note lines never move in step in bare fifths or octaves.

## Where they come from

- [Constructing Jazz Lines](https://jazzforschung.hfm-weimar.de/wp-content/uploads/2019/06/JazzforschungHeute2019_Frieler-Constructing-Jazz-Lines.pdf) (Frieler, 2019) took 456 solos by 78 players apart. Building blocks average two or three notes and are constantly mixed. Only about a fifth are plain scale; approach notes, arpeggios, chromatic steps and joining leaps make up much of the rest. The commonest approaches to a note are down three frets and up one, and down two and up one.
- [Dig That Lick](https://ismir2018.ismir.net/doc/pdfs/177_Paper.pdf) (2018) traces patterns between soloists, among them root, second, third and fifth.
- [Amazing Phrasing](https://guitarplayer.com/lessons/amazing-phrasing-10-ways-to-improve-your-solos) (Guitar Player) covers displaced figures, odd groups over an even beat, triads laid over a chord, wide intervals, sequences and rests.
- `pedal`, `leap` and `shadow` are ordinary technique on violin and piano, added from general knowledge rather than a source above.
- Barry Harris's [extra half steps](https://www.jazzeducationabroad.org/wp-content/uploads/2020/11/Improvisation-Barry-Harris-Extra-Half-Steps-1.pdf) are behind `fall`, and [research on melody](https://shanahdt.github.io/mus-345-445/emp_methods_workshop/regression_in_music.html) is behind the rule about leaps.
- `stairs` and `pairs` are habits measured in Mark Knopfler's playing: he climbs in slurred pairs and skips, and falls by a step and a drop. Only the shape of the movement is used, not his notes.
