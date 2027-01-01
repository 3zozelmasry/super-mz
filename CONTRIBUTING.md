# Working on Super Mz

Ideas, bug reports and changes are welcome, in Arabic or English. [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) shows how the parts fit together.

## Try a change

There is nothing to install and nothing to build: Node.js 18.13 or newer and ffmpeg 4.4 or newer are enough.

```
node server/cli.mjs video_watch '{"path": "clip.mp4"}'   any tool from a shell, pictures go to super-mz-out/
claude --plugin-dir .                                    the plugin in one session of Claude Code
npm test                                                 all tests; the media they need is made with ffmpeg
npm run test:screen                                      also records your own screen for a few seconds
npm run lint
npm run pack                                             writes super-mz.plugin
```

## House rules

- No dependencies. What the plugin needs is in this repository or in ffmpeg.
- Nothing leaves the computer except the answer of a tool, and nothing of the person's is overwritten. [SECURITY.md](SECURITY.md) is a promise: a change that breaks it needs a very good reason and a new text there.
- Programs start with argument lists, never through a shell.
- An error message tells the reader what to do next.
- A fix comes with a test that fails without it.
- Every number in an answer is measured, not assumed.

## A new version

Change the version in `.claude-plugin/plugin.json` and `package.json`, and add a section to `CHANGELOG.md`. Once that is on the default branch and the tests pass, GitHub publishes the release with `super-mz.plugin` by itself.
