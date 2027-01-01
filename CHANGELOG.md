# Changelog

## 1.2.0 (2027-01-01)

Fewer tokens for every look at the screen. The same 20 steps on a desktop cost 23,800 to 25,000 tokens before and 11,100 to 11,700 now; one screenshot per step would be 31,200.

- A plain look never costs more than the screenshot it replaces, unless there is more than one moment to show.
- A close-up has the shape of what changed: a row in a list takes a low, wide strip and not half the screen.
- Once the screen is at rest, the in-between steps of a fade are left out. Messages that came and went are still shown, also in the middle of a fade.

## 1.1.1 (2027-01-01)

- A game that switches the screen mode, or the lock screen, can throw the recorder out of the best capture method. It now returns to that method as soon as it works again, without a gap. Before, it stayed with the slowest one for the rest of the session.
- With several monitors the slowest method shows the monitor that is watched, not all of them squeezed into one picture with wrong positions.
- Positions in films of a single window fit the click tool when `coords` is set, and `coords` of another shape are not applied to the wrong picture.
- Several conversations can watch the same screen: every film says which one it follows, and `since` goes on from your own last film.

## 1.1.0 (2027-01-01)

- A live wallpaper, a video in a corner or an animated icon no longer counts as news. `screen_watch` learns by itself what moves all the time and reports only what is new, so "nothing happened" costs one line instead of a picture. Games and videos that fill the screen are still shown in full.
- A message that came and went is recognised also when it slides or fades away.
- A film of a single window says that its positions count from the corner of the window.
- Loudness and peaks are measured on all channels. Sound with a wide stereo image used to be reported up to 3 dB too loud.
- The moment of short whooshes and of risers is found to a frame, whatever sound follows, and a few effects at regular distances are not taken for music.
- A sound that fits one movement is not called late for the one before it.
- The made riser climbs without wobbling.
- `mz_setup` status tells the version of the plugin.

## 1.0.1 (2027-01-01)

- Cancelling a mix or closing the app leaves no half-written file and no running program behind.
- Effects made for a mix are deleted from the temp folder as soon as it is done.
- The source video is recognised even when it is reached by another path, and still never replaced.
- `beat_at` also works far into a song.

## 1.0.0 (2027-01-01)

First release.

- `screen_watch`: a rolling recording of the screen in memory, answered as film sheets of what happened since the last look.
- `video_watch`: storyboards of video files with exact cuts, dissolves, flashes, pauses, loudness and beats.
- `sound_listen`: named sounds with their exact moments, speech and music, and how they fit the picture.
- `sound_place`: effects and music on a video, exact to the sample, levelled to what is there, and checked by listening to the result.
- `sound_find` and `sound_make`: search a folder of sounds by ear, or make effects in code.
- `mz_setup`: status, the one-time ffmpeg download, stop recording.
- Skills `watch-screen`, `watch-footage` and `sound-on-picture`, and a short note at the start of every conversation.
