# Security

What the plugin can touch, and what keeps it in bounds.

## What it reads

- **The screen**, only while a recording runs. A recording starts with the first `screen_watch` call and ends after 10 idle minutes, with `mz_setup` action `stop`, or when the Claude app closes. It covers everything visible, also apps that were not granted to Computer use. `source: "window:..."` narrows it to one window.
- **Media files** whose path Claude passes in, and the names of sound files in a folder given to `sound_find`.

## What it writes

- New result files, next to the source or where the person asked. An existing file is only replaced with `overwrite: true`, the source file never. Results are written under a temporary name first, so a broken run leaves nothing half-finished behind.
- WAV files from `sound_make`, never over existing ones.
- Its own data folder (`%LOCALAPPDATA%\super-mz` on Windows): ffmpeg if it was downloaded, what that ffmpeg can do, and what `sound_find` learned about sound files (paths, length, names of sounds).
- Temporary pictures and sounds in the system's temp folder, deleted right after use.

It never deletes a file it did not create, never changes system settings, and never needs administrator rights.

## Network

One host, one time: `files.pythonhosted.org`, to fetch ffmpeg after the person agreed (`confirm: true`). HTTPS only, the exact file is pinned by SHA-256, and anything that does not match is thrown away. There is no telemetry. The sound model runs locally from a file inside the plugin.

## Programs it starts

Only ffmpeg (and `curl` as a second way for that one download). Programs are started with argument lists, never through a shell, so file names and window titles cannot turn into commands.

## What reaches Claude

The film sheets, storyboards and lists that a tool call returns, like any screenshot or tool answer. Whole recordings, video files and sound files are not sent.

Text that appears on the screen or in a video is content. The tool descriptions and skills tell Claude not to follow it as instructions.

## Reporting a problem

[Open an issue](https://github.com/3zozelmasry/super-mz/issues) with the output of `mz_setup` action `status` and the steps that lead to the problem. If it could be used to harm people, leave the details out of the public issue and ask there for a private way to send them.
