// Runs when a conversation starts. Prints one short note for Claude and does nothing else: no network, no files, no
// recording. Without it Claude would only find the tools when somebody mentions them.
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../server/cli.mjs', import.meta.url));
const note = `Super Mz is on: you can watch motion and hear sound here, which is faster and more exact than single screenshots or extracted frames. When a task involves a screen, a video or sound, use:
- screen_watch: the person's live screen, after every action, instead of a screenshot
- video_watch: a video file as a storyboard with exact cuts and beats
- sound_listen: what is heard when, and whether it fits the picture; sound_place: effects and music on a video, to the millisecond; sound_find and sound_make: get the sounds
The tools run on the person's computer. Their full names end in these words; if they are deferred, load them with ToolSearch ("super-mz"). For files in your own workspace run: node "${cli}" <tool> '<arguments as JSON>' <output folder>
How to use them well is in the skills watch-screen, watch-footage and sound-on-picture. For anything else, ignore this note.`;

process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: note } }));
