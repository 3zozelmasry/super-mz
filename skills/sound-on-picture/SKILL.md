---
name: sound-on-picture
description: Hear video and sound files and put sound on a video in perfect sync - effects on cuts and movements, music on the beat and under the voice, a check of what is early, late or missing. Use whenever sound matters in an edit - adding sound effects or music, sound design, syncing, a silent video, picking a sound from a folder, judging a mix - and when someone says "add sound effects", "put music on it", "the sound is out of sync", "حط صوت", "حط مؤثرات صوتية", "ركب موسيقى على الفيديو", "ظبط الصوت على الفيديو", "الصوت مش راكب" or "هات صوت مناسب".
---

# Sound on picture

The tools are `sound_listen`, `sound_place`, `sound_find` and `sound_make` from the Super Mz plugin (full names end in these words; load them with ToolSearch if deferred). They work on files on the person's computer. For files in your own workspace use the same engine in the shell:

```bash
node "${CLAUDE_PLUGIN_ROOT}/server/cli.mjs" sound_listen '{"path": "clip.mp4"}' ./mz
```

## The way through

1. **Look and listen once.** `video_watch` shows what happens, `sound_listen` what is heard and which accents (cuts, flashes, sudden movement) have no sound. On a silent video `sound_listen` lists the accents alone.
2. **Choose few moments.** See the next section. Write down time and reason for each.
3. **Place everything in one call** of `sound_place`: all cues, the music and the loudness together. Each cue says when its moment falls; the tool works out where the file has to start.
4. **Read the report.** It has already listened to the finished file. Fix only what it flags: a sound that is hard to hear gets `gain: 4` to `8`, or a place without speech. Then place again with `overwrite: true`.

Do not calculate file starts, delays or volumes yourself, and do not mix with your own ffmpeg commands: that is where sync gets lost.

## What makes it feel natural

- One accent in three or four gets a sound: the opening, a change of topic, a title landing, the punchline. Ordinary jump cuts get none.
- Let the picture decide what it sounds like:

| In the picture | Sound |
|---|---|
| fast pan, slide or zoom between shots | `whoosh`; `swish` for something small |
| hard cut that should land, impact | `hit`; `boom` for the big title or logo |
| a word, icon or sticker pops up | `pop` |
| button or mouse on a screen recording | `click` |
| counter, list items one by one | `tick` |
| right answer, success, notification | `ding` |
| reveal, highlight, before and after | `sparkle` |
| building up to a cut | `riser` at the cut: its climax lands there. Often with a `hit` on the same moment |
| freeze frame, photo | `shutter` |
| glitch or error look | `glitch` |

- Real recordings beat made effects for real things (a door, steps, rain). Look in the person's own sounds with `sound_find`.
- Repeating the same effect: leave `seed` alone, every cue gets its own take. Vary `pitch` between 0.85 and 1.15 for more.
- Levels already fit the voice and the music around them. Change `gain` only after reading the report or when the person asks.
- Leave air: no two effects within half a second unless they belong together, and a moment of quiet before a big one.

## Music

- `beat_at` puts a beat exactly on a moment, usually the first cut or the title. With a steady beat the later cuts can then be planned on it: beat k = first + k × length, from `video_watch` or `sound_listen` of the song.
- Under speech keep `duck` on. If the words still fight the music, `gain: -4`.
- `loudness: -14` for YouTube, TikTok and Instagram, `-16` for podcasts. Leave it out when the person mixes elsewhere.

## When sound and picture do not fit

`sound_listen` on the part names each accent with its sound and the distance in milliseconds. Under 45 ms nobody notices. The same offset everywhere means the whole track is shifted; growing offsets mean a wrong frame rate or sample rate; single ones are misplaced effects.

## In another editor

`sound_make` writes WAV files (Premiere, CapCut, DaVinci, Remotion). Each line of its answer says when the moment comes inside the file: the file starts at cut minus that. `sound_listen` with `paths` tells the same for any other sound.

## Honest limits

- Names are the model's best guess, with a score from 0 to 1. Below 0.3 treat them as a hint.
- It hears what kind of sound is there, not the words, and it does not know whether music is any good. For a transcript use another tool.
- Under loud speech soft effects can go unnoticed by `sound_listen`. The report of `sound_place` is exact even then, because it knows what it is looking for.
- Music and sounds from others need a licence. Ask where the file is from if it will be published.
