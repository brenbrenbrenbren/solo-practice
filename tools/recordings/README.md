# From a raw recording to a lick

These scripts made the licks in `licks/`. They are kept so more can be made the same way with the same sound. They are working scripts, not a polished tool: they expect to be copied to `/tmp`, with the clips in `/tmp/gj`.

1. Download clips from the [GuitarJam dataset](https://huggingface.co/datasets/Julian-br/GuitarJam) (CC0) into `/tmp/gj`.
2. `gjf.py` measures each clip and `pick.py` ranks them.
3. `lick.py` works out the notes and `build.py` checks them and prints the tab.
4. `ship.py "<cabinet recording>.wav" [lick ids]` plays the clip through the amplifier and writes `licks/<id>/lead.wav` and `lick.json`. Add a row to `S` in it for each new lick.

The amplifier comes from [NAM_models](https://github.com/pelennor2170/NAM_models) (GPL v3, a Magnatone Super 59 capture) and the speaker from [Speaker-Cabinets-IRs](https://github.com/orodamaral/Speaker-Cabinets-IRs) (`VOX_AC30_normal_channel/vox intern normal_m930 rm.wav`). Neither is copied into this repository. **Use this same amplifier and cabinet for every guitar lick**, so the sound never changes between cards.
