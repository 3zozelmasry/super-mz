// Every tool in one list, shared by the MCP server and the command line.
import { checkArguments } from './arguments.mjs';
import screenWatch from './screen-watch.mjs';
import setup from './setup.mjs';
import soundFind from './sound-find.mjs';
import soundListen from './sound-listen.mjs';
import soundMake from './sound-make.mjs';
import soundPlace from './sound-place.mjs';
import videoWatch from './video-watch.mjs';

const ALL = [screenWatch, videoWatch, soundListen, soundPlace, soundFind, soundMake, setup];

/** What a client gets to see. */
export const TOOLS = ALL.map(({ run, ...definition }) => definition);

/** Runs a tool. Returns {text, images?: Buffer[]}. Throws with a message meant for the reader. */
export async function callTool(name, args = {}, signal) {
  const tool = ALL.find((t) => t.name === name);
  if (!tool) throw new Error(`There is no tool called ${name}. There are: ${ALL.map((t) => t.name).join(', ')}.`);
  return tool.run(checkArguments(args, tool.inputSchema), signal);
}
