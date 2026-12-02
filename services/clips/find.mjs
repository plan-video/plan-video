// Find moments: a moment the person describes, looked for across the whole stream. Chat, loudness, viewers'
// clips and whatever was heard so far point at a few stretches; only the unheard parts of those are transcribed.

import { CHAT_LAG, chatSummary } from "./signals.mjs";

export const MOST_QUERY = 200;
const MOST_HEARD_WORDS = 120_000;
/** What the model reads of what was heard, across the whole stream. */
const PROMPT_WORDS = 15_000;
const LEAST_PER_MINUTE = 20;
/** Unheard bits shorter than this aren't worth a transcription. */
const LEAST_GAP = 3;
const SIGNAL_HOURS = 6;
const MOST_KEPT = 8;

const kept = new Map();

/** The stream's chat, loudness and viewers' clips, kept after a scan so a find doesn't listen again. */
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

const finite = (value) => typeof value === "number" && Number.isFinite(value);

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

/**
 * What the browser says was heard already: `{ words: [[text, start, end]], spans: [[start, end]] }` on the
 * broadcast's timeline, checked. Words outside every span still count as heard where they are.
 */
export function readHeard(value, seconds) {
  const list = Array.isArray(value?.words) ? value.words.slice(0, MOST_HEARD_WORDS) : [];
  const words = list
    .flatMap((word) => {
      if (!Array.isArray(word)) return [];
      const [text, start, end] = word;
      if (typeof text !== "string" || !finite(start) || !finite(end) || start < 0 || end < start || start > seconds) return [];
      const said = text.replace(/\s+/g, " ").trim().slice(0, 64);
      return said ? [{ text: said, start, end }] : [];
    })
    .sort((a, b) => a.start - b.start);
  const spans = joinSpans(
    (Array.isArray(value?.spans) ? value.spans.slice(0, 5000) : []).flatMap((span) =>
      Array.isArray(span) && finite(span[0]) && finite(span[1]) ? [[span[0], span[1]]] : [],
    ),
    seconds,
  );
  return { words, spans };
}

const clock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
};

const median = (values) => {
  const sorted = values.filter(finite).sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] : null;
};

/**
 * The stream a minute a line, for the model to point at the stretch that was described: chat's pace and
 * what it typed most, how loud it got, what viewers named their clips, and what was heard. Minutes with
 * none of these are left out.
 */
export function minuteLines({ seconds, messages = [], loud = [], loudBase = null, clips = [] }, heard = { words: [] }) {
  const minutes = Math.ceil(seconds / 60);
  const chat = new Float64Array(minutes);
  let weight = 0;
  for (const message of messages) {
    const s = message.t - CHAT_LAG;
    if (s < 0 || s >= seconds) continue;
    chat[Math.floor(s / 60)] += message.weight ?? 1;
    weight += message.weight ?? 1;
  }
  const usual = (weight / Math.max(1, seconds)) * 60;
  const base = loudBase ?? median(loud.slice(0, seconds));
  const said = Array.from({ length: minutes }, () => []);
  for (const word of heard.words) if (word.start < seconds) said[Math.floor(word.start / 60)].push(word.text);
  const heardMinutes = said.filter((words) => words.length).length;
  const perMinute = Math.max(LEAST_PER_MINUTE, Math.floor(PROMPT_WORDS / Math.max(1, heardMinutes)));

  const lines = [];
  for (let m = 0; m < minutes; m++) {
    const from = m * 60;
    const to = Math.min(seconds, from + 60);
    const parts = [];
    if (chat[m] > 0) {
      const top = chatSummary(messages, from, to, 3).lines;
      const pace = usual > 0 ? ` (${(chat[m] / usual).toFixed(1)}× usual)` : "";
      parts.push(`chat ${Math.round(chat[m])}${pace}${top.length ? `: ${top.map((line) => `"${line}"`).join(" ")}` : ""}`);
    }
    if (base !== null) {
      let peak = null;
      for (let s = from; s < to; s++) {
        const near = loud.slice(Math.max(from, s - 1), Math.min(to, s + 2)).filter(finite);
        if (near.length) peak = Math.max(peak ?? -Infinity, near.reduce((a, b) => a + b, 0) / near.length);
      }
      if (peak !== null && peak - base >= 6) parts.push(`loud +${Math.round(peak - base)} dB`);
    }
    const clipped = clips.filter((clip) => clip.start < to && clip.start + clip.duration > from && clip.title);
    if (clipped.length) parts.push(`viewers clipped: ${clipped.slice(0, 3).map((clip) => `"${String(clip.title).slice(0, 80)}"`).join(" ")}`);
    if (said[m].length) {
      const words = said[m];
      parts.push(`said: ${words.slice(0, perMinute).join(" ")}${words.length > perMinute ? " …" : ""}`);
    }
    if (parts.length) lines.push(`[${clock(from)}] ${parts.join(" · ")}`);
  }
  return lines;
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

/** Words of `words` (broadcast time) inside [start, end), timed from `start`. */
export const wordsIn = (words, { start, end }) =>
  words.filter((word) => word.start >= start && word.start < end).map((word) => ({ text: word.text, start: +(word.start - start).toFixed(3), end: +(Math.min(word.end, end + 1) - start).toFixed(3), ...voiceOf(word) }));

/** Who said a word, and whether the transcription was unsure of it. */
export const voiceOf = (word) => ({ ...(word.speaker ? { speaker: word.speaker } : {}), ...(word.unsure ? { unsure: true } : {}) });
