---
name: watch-footage
description: See video and sound files as motion while editing them - every shot, exact cuts, pauses in speech, loudness and music beats in one look instead of pulling out frames one by one. Use together with any editing skill whenever footage has to be looked at - before an edit to plan it, and after a render to check it - and when someone says "edit this video", "cut this", "check the render", "what is in this clip", "منتج", "مونتاج", "قص الفيديو", "شوف الفيديو", "راجع المونتاج" or "ظبط القطعات على المزيكا".
---

# Watch footage

## Where the file is decides the call

- On the person's computer: `video_watch` from the Super Mz plugin (full name ends in `__video_watch`; load it with ToolSearch if deferred) with the full path there. Nothing is uploaded; only the finished storyboard travels. Large files are no problem.
- In Claude's own workspace (attached to the chat, or rendered there): run the same engine in the shell, then open the picture it names with Read:

```bash
node "${CLAUDE_PLUGIN_ROOT}/server/cli.mjs" video_watch '{"path": "clip.mp4"}' ./mz
```

The arguments are the same in both. Never pull frames out one at a time when one of these is available.

## Before the edit

1. Look at every source file once, with no other arguments. The text gives shots, dissolves, flashes, black parts, pauses, loudness and the beat grid; the picture shows what is in them.
2. Files over three minutes get a quick overview. Then go through the parts that matter with `from`/`to`, up to 180 seconds each.
3. Plan from the numbers:
   - Jump cuts in speech: cut the listed pauses, leaving about 0.1 s at each end so words keep their breath. `min_pause: 0.2` finds shorter ones.
   - Cutting on music: with a steady beat, beat k falls on first + k × length. Put cuts on those times, every second or fourth beat for calmer pieces.
   - Never cut inside a listed dissolve or flash.
4. Before trusting a cut point, look at it: `times` with the frame before and the frame after.

## After the render

Always watch the result before handing it over.

- Whole piece: no other arguments. Compare the shot list with the plan. A flash or a black part nobody asked for is a mistake.
- Every transition and animation: `from`/`to` half a second around it, `frames: 12`, `pick: "even"`.
- Captions and titles: `times` in the middle of each, with `region` around the text to check spelling, edges and overlap. For Arabic also check the direction and that letters join.
- Sound: look for clipping and for pauses that should be gone. Around -14 LUFS suits most social platforms.

Fix what is wrong, then watch only the parts that changed.

## Reading the storyboard

Tiles are numbered and carry the time to the frame. In the strip below, blue is the sound level, dark red marks pauses, white lines are cuts, a white bar is a dissolve, yellow ticks are beats and the yellow numbers show where each tile sits.
