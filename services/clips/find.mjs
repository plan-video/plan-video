// What a scan keeps of a broadcast between scans, and which parts of it have been heard.

/** Unheard bits shorter than this aren't worth a transcription. */
const LEAST_GAP = 3;
const SIGNAL_HOURS = 6;
const MOST_KEPT = 8;

const kept = new Map();

/** The stream's chat, loudness and viewers' clips, kept after a scan so the next scan of it doesn't read them again. */
export function keepSignals(id, signals) {
  if (kept.size >= MOST_KEPT) kept.delete(kept.keys().next().value);
  kept.set(id, { signals, until: Date.now() + SIGNAL_HOURS * 3600_000 });
}

export function keptSignals(id) {
  const entry = kept.get(id);
  if (!entry) return null;
  if (entry.until <= Date.now()) {
    kept.delete(id);
    return null;
  }
  return entry.signals;
}

/** [[start, end]] sorted, joined where they touch, inside [0, seconds]. */
export function joinSpans(spans, seconds = Infinity) {
  const sorted = spans
    .map(([start, end]) => [Math.max(0, start), Math.min(seconds, end)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const span of sorted) {
    const last = out.at(-1);
    if (last && span[0] <= last[1] + 0.5) last[1] = Math.max(last[1], span[1]);
    else out.push([...span]);
  }
  return out;
}

/** The parts of [start, end) no span covers, leaving out slivers. */
export function unheard({ start, end }, spans) {
  const out = [];
  let at = start;
  for (const [a, b] of spans) {
    if (b <= at) continue;
    if (a >= end) break;
    if (a > at) out.push({ start: at, end: Math.min(a, end) });
    at = Math.max(at, b);
    if (at >= end) break;
  }
  if (at < end) out.push({ start: at, end });
  return out.filter((gap) => gap.end - gap.start >= LEAST_GAP);
}

/** Who said a word, and whether the transcription was unsure of it. */
export const voiceOf = (word) => ({ ...(word.speaker ? { speaker: word.speaker } : {}), ...(word.unsure ? { unsure: true } : {}) });
