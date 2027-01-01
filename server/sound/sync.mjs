// Holds the picture against the sound: which accents have a sound, and how far off it is.

export const IN_SYNC = 0.045; // about one frame; hardly anyone notices less
const NEAR = 0.35; // further apart than this, a sound does not belong to the accent

/** The sound that fits an accent best. offset > 0: the sound comes late. */
function match(accent, sounds) {
  let best = null;
  for (const sound of sounds) {
    const offset = sound.hit - accent.t;
    const cost = Math.abs(offset) - sound.stands / 400; // of two equally near sounds, the stronger one
    if (Math.abs(offset) <= NEAR && (!best || cost < best.cost)) best = { sound, offset, cost };
  }
  if (!best) return { ...accent, state: 'silent' };
  const state = Math.abs(best.offset) <= IN_SYNC ? 'in sync' : best.offset > 0 ? 'late' : 'early';
  return { ...accent, sound: best.sound, offset: best.offset, state };
}

/** Pairs every accent with a sound. A sound that sits right on one accent is never called late for the one next to it. */
export function matchSync(accents, sounds) {
  const pairs = accents.map((accent) => match(accent, sounds));
  const taken = new Set(pairs.filter((p) => p.state === 'in sync').map((p) => p.sound));
  const free = sounds.filter((s) => !taken.has(s));
  return pairs.map((p, i) => (p.state !== 'in sync' && taken.has(p.sound) ? match(accents[i], free) : p));
}
