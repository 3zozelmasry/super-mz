# How it works inside

Claude models read images and text. Super Mz turns motion and sound into as little of both as possible: one picture full of the moments that matter, and a list of numbers to act on. Everything heavy happens on the person's computer, so a call costs one round trip however much was going on.

## Map of the code

```
.claude-plugin/plugin.json   manifest
.mcp.json                    starts server/index.mjs with Node
hooks/                       the short note at the start of every conversation
skills/                      when and how Claude uses the tools
server/
  index.mjs                  MCP server over stdio, written by hand (one page)
  cli.mjs                    the same tools from a shell
  tools/                     one file per tool: name, description, schema; arguments.mjs checks what comes in
  core/                      ffmpeg, child processes, files, time, settings
  picture/                   sheets, layouts, labels, what moved, which moments to show
  screen/                    recorder, capture methods, what always moves, screen_watch
  video/                     decoding, cuts, the edit map, video_watch
  sound/                     listening, naming, effects, mixing, the sound tools
tests/                       npm test; media is generated, nothing binary is stored
scripts/                     pack.mjs builds super-mz.plugin; kernels.wat is the source of the WebAssembly part
```

There are no dependencies. Tools throw errors with a sentence meant for the reader; `index.mjs` turns them into tool answers.

## Watching the screen

`screen/recorder.mjs` keeps one ffmpeg running that delivers two streams from the same frames: JPEGs for showing and 128x72 thumbnails for deciding. Identical frames never leave ffmpeg, so a resting screen costs nearly nothing. Frames live in a ring buffer in memory and are thinned out from the old end.

Capture methods are tried in order until one delivers: Desktop Duplication on each graphics card, Windows Graphics Capture, GDI; X11 on Linux; AVFoundation on macOS. A game that switches the screen mode, or the lock screen, ends a capture. The recorder reconnects and keeps what it has; a method that breaks off three times in a row gets a rest, and a lesser one takes over. While that runs, the better ones are tried again beside it, so they come back without a hole in the recording.

Several conversations can use one recorder. What each has seen is kept per film, so `since` goes on from any of the last 200.

A call then
1. waits until the screen has been still for a moment (`recorder.settle`), or for less when it never rests, as in a game,
2. picks the moments that show something new (`picture/moments.mjs`): popups that came and went, steps of an animation, the last state,
3. zooms to what changed and builds one sheet, in the shape of what changed. If only a corner changed, only that corner is sent; every twelfth time the whole screen is shown again.

Something on a desktop often moves all the time: a live wallpaper, a video in a corner, an animated icon. `screen/ambient.mjs` learns these places while it watches. A block that changed in most of the last seconds is background: it cannot start an event, keep a call waiting or count as a difference. A change that is much stronger than what the place usually does still counts, so a message on top of a moving wallpaper is news. When most of the screen moves, as in a game, nothing is left out, because there the motion is the content.

### What it costs

Claude pays for pictures by size, one token for 28x28 pixels. So a plain look after an action costs at most what the screenshot it replaces would cost, and mostly much less:

| What happened | Picture | Text |
|---|---|---|
| nothing | none | 26 |
| a message came, went, or was there for 0.4 s | 242–484 | 55–62 |
| a dialog faded in or out | 338–420 | 58–60 |
| another row in a list was picked | 676 | 55 |
| a whole window opened or closed | 1590–2200 | 30 |

This is how the table in the README was measured: 20 steps (clicks without effect, rows, messages, dialogs, windows) on a 1920x1080 desktop with a live wallpaper, three runs of 11,713, 11,129 and 11,713 tokens. Pictures count with their real size, text with four characters per token. Against it stands one screenshot of 1456x819, the size click tools deliver, for each step: 20 x 1,560. That is the friendliest case for screenshots, because in practice a slow step needs a second one, and the two messages that were gone after 0.4 seconds would be on none of them. An answer took 0.78 seconds on average, including the wait until the screen was still.

For video, 24 moments of a clip on one storyboard cost 4,745 tokens and 137 for the edit map. As single pictures of 1280x720 they cost 24 x 1,196. `detail: "normal"` brings the storyboard down to 2,695.

## Watching a file

`video/decode.mjs` decodes a stretch once and keeps thumbnails of every frame, up to 400 JPEGs to choose from, and the sound. `video/shots.mjs` finds cuts from sudden change in layout and colour, dissolves from frames that are a mix of what comes before and after, and flashes that return to the same picture. The result is cached, so a second question about the same part is instant.

## Hearing

- `sound/beats.mjs`: tempo from the autocorrelation of onset strength, then dynamic programming for the beats and a straight line through them for the exact grid.
- `sound/events.mjs`: sharp sounds from new energy in the spectrogram, timed to the steepest rise of the waveform; sounds that swell from hills in the level curve. Each gets one moment (`hit`) that belongs on the picture.
- `sound/yamnet.mjs`: runs Google's YAMNet from the unmodified model file. It contains a small reader for the file format, the spectrogram front end, and two integer kernels in 713 bytes of WebAssembly. Compared with Google's own runtime the scores differ by 0.08 at most, and one look at a second of sound takes about 11 ms.
- `sound/pick.mjs`: leaves out syllables and drums. An added effect is rare within its recording, or has a name of its own. Without a steady beat a few loose sounds are all listed.
- `sound/sync.mjs`: pairs accents in the picture with sounds. A sound that sits on one accent is taken, and not late for its neighbour.

## Placing sound

`sound/place.mjs` makes a plan, `sound/mix.mjs` turns it into one ffmpeg graph:

1. The moment of each sound is known (made effects) or measured (files). Its start is counted in samples, not milliseconds.
2. Levels start from the loudness of what is there, half from the whole file and half from the second around the cue.
3. Music is ducked by the original sound. A limiter at four times the sample rate keeps true peaks below -1 dB.
4. A draft of the mix is made in memory first. It tells how loud the result will be, and which effects drown under the rest; those are raised, by 6 dB at most.
5. The picture is copied, never re-encoded, and the file gets its real name only when it is complete.
6. The finished file is decoded again. Cross-correlation finds each sound in it, and a comparison per frequency band tells whether it can be heard. The answer reports these measurements, not the plan.

## Limits that shaped the design

- A tool answer may hold 1 MB, and Claude reads images in 28x28 pixel patches up to 2576 pixels a side. `picture/layout.mjs` works out layouts that use this and never exceed it.
- The bridge between the cloud and the computer ends calls after 60 seconds, so every wait stops at 50.
- stdout belongs to the protocol; everything for people goes to stderr.
