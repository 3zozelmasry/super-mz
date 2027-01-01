// Accents: the moments in a picture that ask for a sound. Cuts, flashes, and movement that starts or lands suddenly.

/** From an edit map: [{t, what}] in time order. */
export function accents(map) {
  const list = [
    ...map.cuts.map((t) => ({ t, what: 'cut' })),
    ...map.flashes.map((f) => ({ t: f.t, what: 'flash' })),
    ...map.fades.map(([a, b]) => ({ t: (a + b) / 2, what: 'dissolve' })),
  ];
  const { mads, fps, start } = map;
  const taken = (t) => list.some((m) => Math.abs(m.t - t) < 0.2);
  const four = (i) => (mads[i] + mads[i + 1] + mads[i + 2] + mads[i + 3]) / 4;
  for (let i = 4; i < mads.length - 4; i++) {
    const t = start + i / fps;
    if (t < map.from || t > map.end || taken(t)) continue;
    const before = four(i - 4), after = four(i);
    if (after > 1.2 && after > before * 4 + 0.6) list.push({ t, what: 'movement starts' });
    else if (before > 1.2 && before > after * 4 + 0.6) list.push({ t, what: 'movement stops' });
  }
  return list.sort((a, b) => a.t - b.t);
}
