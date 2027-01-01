// Turns a mixing plan into one ffmpeg graph. Every position is counted in samples, so nothing drifts.

const MIX_RATE = 48000;
const CEILING = 0.86; // -1.3 dBFS: leaves room for what AAC adds
const LOOKAHEAD = 5; // ms the limiter looks ahead
const db = (v) => `${v.toFixed(2)}dB`;
const sec = (v) => v.toFixed(6);

/** 48 kHz stereo floats. A single channel goes to both sides at full level; ffmpeg alone would make it quieter. */
const stereo = (mono) => `${mono ? 'pan=stereo|c0=c0|c1=c0,' : ''}aresample=${MIX_RATE},aformat=sample_fmts=fltp:sample_rates=${MIX_RATE}:channel_layouts=stereo`;
export const isMono = (audio) => /^(mono|1 channels)/.test(audio.layout);

/** The part of a sound that is used, with its fades and its level. Also used on its own to check the result. */
export function voiceChain({ skip, seconds, fadeIn, fadeOut, gain, mono }) {
  const steps = [`atrim=start=${sec(skip)}:duration=${sec(seconds)}`, 'asetpts=PTS-STARTPTS', stereo(mono)];
  if (fadeIn > 0) steps.push(`afade=t=in:d=${sec(Math.min(fadeIn, seconds))}`);
  if (fadeOut > 0) steps.push(`afade=t=out:st=${sec(Math.max(0, seconds - fadeOut))}:d=${sec(Math.min(fadeOut, seconds))}`);
  steps.push(`volume=${db(gain)}`);
  return steps.join(',');
}

/**
 * plan: {duration, original: {gain, mono} | null, voices: [{input, begin, skip, seconds, fadeIn, fadeOut, gain, mono}],
 *        duck: {index, threshold} | null}
 * `duck` names the voice (the music) that steps back while the original sound is loud. Returns the graph; the finished
 * sound is [out], and its loudness and peak are printed at the end for meterReading().
 * `draft` skips the peak work: good enough to judge a mix, and much faster.
 */
export function mixGraph(plan, { master = 0, draft = false, latency = true, quiet = true } = {}) {
  const { duration, original, voices, duck } = plan;
  const whole = `apad,atrim=duration=${sec(duration)},asetpts=PTS-STARTPTS`;
  const graph = [original
    ? `[0:a:0]${stereo(original.mono).replace(`aresample=${MIX_RATE}`, `aresample=${MIX_RATE}:async=1:first_pts=0`)},volume=${db(original.gain)},${whole}[base]`
    : `anullsrc=r=${MIX_RATE}:cl=stereo,atrim=duration=${sec(duration)},aformat=sample_fmts=fltp[base]`];
  if (duck) graph.push('[base]asplit=2[program][key]');
  voices.forEach((v, i) => {
    const delay = Math.round(v.begin * MIX_RATE);
    graph.push(`[${v.input}:a:0]${voiceChain(v)}${delay ? `,adelay=${delay}S:all=1` : ''}[v${i}]`);
  });
  // The music follows the voice: down within 25 ms, back up over half a second.
  if (duck) graph.push(`[v${duck.index}][key]sidechaincompress=threshold=${duck.threshold.toFixed(5)}:ratio=4:attack=25:release=500:detection=rms[ducked]`);
  const parts = [duck ? '[program]' : '[base]', ...voices.map((_, i) => (duck?.index === i ? '[ducked]' : `[v${i}]`))];
  const undelayed = latency ? ':latency=1' : `,atrim=start_sample=${(4 * LOOKAHEAD * MIX_RATE) / 1000},asetpts=PTS-STARTPTS`;
  // Four times the sample rate shows the limiter the peaks between the samples, which players would otherwise clip.
  const finish = draft ? 'anull' : `aresample=${4 * MIX_RATE},alimiter=limit=${CEILING}:attack=${LOOKAHEAD}:release=60:level=0${undelayed},astats=measure_perchannel=none:measure_overall=Peak_level,aresample=${MIX_RATE}`;
  graph.push(`${parts.join('')}amix=inputs=${parts.length}:duration=first:dropout_transition=0:normalize=0,volume=${db(master)},${finish},asplit=2[out][meter]`);
  graph.push(`[meter]ebur128${quiet ? '=framelog=quiet' : ''},anullsink`);
  return graph.join(';');
}

/** Loudness and true peak from what the ebur128 and astats filters print at the end. */
export function meterReading(report) {
  const read = (re, from) => { const m = re.exec(report.slice(Math.max(0, from))); return m ? +m[1] : NaN; };
  return { lufs: read(/I:\s+(-?[\d.]+) LUFS/, report.lastIndexOf('Summary:')), peak: read(/Peak level dB: (-?[\d.]+)/, report.lastIndexOf('Peak level dB')) };
}
