// Finds the stretches of a broadcast worth a closer look, from chat, loudness and viewers' own clips.
// Everything here is per second of the broadcast.

/** Chat reacts after the stream does: the delay of the stream, then the time to type. */
export const CHAT_LAG = 8;
export const WINDOW = 60;
const STEP = 10;
const LAUGH = /\b(LULW?|KEK\w*|OMEGALUL|LMAO+|LOL+|ICANT|(HA){2,}H?|x+d{2,}|pepeLaugh|ROFL|DEAD|DIED|\w*LAUGH\w*)\b|😂|🤣|💀/i;
const SHOCK = /\b(HUH|WTF|OMG|HOLY|WHAT|monka\w*|Sus|OOO+|WOW|NO+ ?WAY|BRO+|AINTNOWAY|D:|Aware|\w*Shock\w*)\b|\?{2,}|😳|😱|😭/i;
const HYPE = /\b(Pog\w*|POGGERS|W+|LETS ?GO+|GOAT|CLEAN|EZ+|HUGE|GIGACHAD|SHEESH|INSANE|CINEMA)\b|🔥/i;
const CLIP_ASK = /\bclip\s*(it|that|this)\b|^clip$|^!clip\b/i;
/**
 * How much each thing about a window says viewers will clip it, each measured against the rest of the
 * broadcast: fit to viewers' own clips of 72 Twitch broadcasts, and checked on broadcasts left out of the fit.
 */
const WEIGHTS = { burst: 0.6, clipAsks: 0.34, laugh: 0.23, shock: 0.15, shouting: 0.15, hype: 0.1, talk: -0.24, loud: 0.23 };

const median = (values) => {
  const sorted = values.filter((value) => value !== null && Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Running totals of a per-second series, so any stretch's sum is one subtraction. */
function totals(series) {
  const out = new Float64Array(series.length + 1);
  for (let s = 0; s < series.length; s++) out[s + 1] = out[s] + series[s];
  return out;
}

/**
 * Every `WINDOW`-long stretch on a 10 s grid with how likely viewers are to clip it: `{ start, end, score }`.
 * A window counts by chat's busiest 10 s, "clip it" asks, laughing, shock, shouting in capitals, hype, the
 * loudest 3 s, and against it, chat typing long messages (talking rather than reacting).
 */
export function windowScores({ seconds, messages = [], loud = [] }) {
  const length = Math.min(WINDOW, seconds);
  if (seconds < 10) return [];
  const all = new Float64Array(seconds);
  const laughs = new Float64Array(seconds);
  const asks = new Float64Array(seconds);
  const shocks = new Float64Array(seconds);
  const shouts = new Float64Array(seconds);
  const hypes = new Float64Array(seconds);
  const letters = new Float64Array(seconds);
  let total = 0;
  for (const message of messages) {
    const s = Math.floor(message.t) - CHAT_LAG;
    if (s < 0 || s >= seconds) continue;
    // A sampled message stands for the stretch of chat that wasn't read.
    const weight = message.weight ?? 1;
    all[s] += weight;
    total += weight;
    if (LAUGH.test(message.text)) laughs[s] += weight;
    if (CLIP_ASK.test(message.text)) asks[s] += weight;
    if (SHOCK.test(message.text)) shocks[s] += weight;
    if (HYPE.test(message.text)) hypes[s] += weight;
    const latin = message.text.replace(/[^A-Za-z]/g, "");
    if (latin.length >= 3 && latin === latin.toUpperCase()) shouts[s] += weight;
    letters[s] += weight * Math.min(100, message.text.length);
  }
  const [chat, laughed, asked, shocked, shouted, hyped, typed] = [all, laughs, asks, shocks, shouts, hypes, letters].map(totals);
  const sum = (series, a, b) => series[Math.min(b, seconds)] - series[Math.max(0, a)];
  const perTen = (total / seconds) * 10 || 1;
  const smooth = Array.from({ length: seconds }, (_, s) => {
    const near = [loud[s - 1], loud[s], loud[s + 1]].filter((value) => value !== null && value !== undefined && Number.isFinite(value));
    return near.length ? near.reduce((a, b) => a + b, 0) / near.length : null;
  });
  const usualLoud = median(smooth) ?? 0;

  const windows = [];
  for (let start = 0; start + length <= seconds; start += STEP) {
    const end = start + length;
    const count = sum(chat, start, end);
    let burst = 0;
    for (let at = start; at + 10 <= end; at += 2) burst = Math.max(burst, sum(chat, at, at + 10));
    let loudest = null;
    for (let s = start; s < end; s++) if (smooth[s] !== null && (loudest === null || smooth[s] > loudest)) loudest = smooth[s];
    windows.push({
      start,
      end,
      features: {
        burst: Math.log1p(burst / perTen),
        clipAsks: Math.log1p(sum(asked, start, end)),
        laugh: count ? sum(laughed, start, end) / count : 0,
        shock: count ? sum(shocked, start, end) / count : 0,
        shouting: count ? sum(shouted, start, end) / count : 0,
        hype: count ? sum(hyped, start, end) / count : 0,
        talk: count ? sum(typed, start, end) / count / 100 : 0,
        loud: loudest === null ? 0 : loudest - usualLoud,
      },
    });
  }
  // Each feature against the rest of this broadcast, so a quiet chat's burst counts like a busy one's.
  const spread = Object.fromEntries(
    Object.keys(WEIGHTS).map((key) => {
      const values = windows.map((window) => window.features[key]);
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const deviation = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) || 1;
      return [key, { mean, deviation }];
    }),
  );
  return windows.map(({ start, end, features }) => ({
    start,
    end,
    score: Object.entries(WEIGHTS).reduce((score, [key, weight]) => score + (weight * (features[key] - spread[key].mean)) / spread[key].deviation, 0),
  }));
}

/** Seconds of a clip before chat's loudest reaction and after it. */
const LEAD_UP = 15;
const AFTER = 5;
/** A reaction further than this from the clip is to something else; joining them makes one long, muddled clip. */
const MOST_APART = 5;

/** The stretch of the window a clip needs to hold chat's loudest reaction, or null when chat never really reacted. */
export function reactionIn(window, messages) {
  const counts = new Map();
  let total = 0;
  for (const message of messages) {
    const s = Math.floor(message.t) - CHAT_LAG;
    if (s < window.start || s >= window.end + 15) continue;
    const weight = message.weight ?? 1;
    counts.set(s, (counts.get(s) ?? 0) + weight);
    total += weight;
  }
  let best = 0;
  let peak = null;
  for (let s = window.start; s + 5 <= window.end + 15; s++) {
    let sum = 0;
    for (let k = 0; k < 5; k++) sum += counts.get(s + k) ?? 0;
    if (sum > best) [best, peak] = [sum, s];
  }
  const usualFive = (total / (window.end + 15 - window.start)) * 5;
  if (peak === null || best < 3 || best < 1.5 * usualFive) return null;
  return { start: Math.max(window.start, peak - LEAD_UP), end: Math.min(window.end, peak + AFTER) };
}

export const apart = (clip, reaction) => reaction.start - clip.end > MOST_APART || clip.start - reaction.end > MOST_APART;

/** Whether viewers already clipped most of the same stretch: their cut is the one to keep. */
export const viewersCut = (clip, viewerClips) =>
  viewerClips.some((viewer) => Math.min(viewer.start + viewer.duration, clip.end) - Math.max(viewer.start, clip.start) >= Math.min(viewer.duration, clip.end - clip.start) / 2);

/**
 * The clip, stretched to take in the moment chat reacted most in its window: viewers clip what chat erupts
 * at, and a clip that stops before it misses its payoff. Stays inside the window, keeping the start the
 * clip had: a reaction comes after the play. A window where chat never really reacted, a reaction well
 * apart from the clip, or a clip viewers already cut, stays as it was.
 */
export function withReaction(clip, window, messages, viewerClips = []) {
  if (viewersCut(clip, viewerClips)) return clip;
  const reaction = reactionIn(window, messages);
  if (!reaction || apart(clip, reaction)) return clip;
  return { start: Math.min(clip.start, reaction.start), end: Math.max(clip.end, reaction.end) };
}

/**
 * The best of `candidates` (from `windowScores`), apart from each other, best first. Viewers' most watched
 * clips come first: they already said where the moments are. Windows mostly muted by Twitch are skipped.
 */
export function pickWindows(candidates, { seconds, count = 25, muted = () => false, clips = [] } = {}) {
  if (seconds < 10) return [];
  const length = Math.min(WINDOW, seconds);
  const taken = new Uint8Array(seconds);
  const windows = [];
  const best = candidates.reduce((top, window) => Math.max(top, window.score), 0);
  for (const clip of [...clips].sort((a, b) => b.views - a.views)) {
    if (windows.length >= Math.ceil(count / 2)) break;
    const window = place(clip.start + clip.duration / 2 - length / 2, length, seconds);
    if (overlaps(taken, window) || muted(window)) continue;
    mark(taken, window);
    windows.push({ ...window, score: best + 1 + Math.log2(1 + clip.views) });
  }
  for (const candidate of [...candidates].sort((a, b) => b.score - a.score)) {
    if (windows.length >= count) break;
    const window = { start: candidate.start, end: candidate.end };
    if (overlaps(taken, window) || muted(window)) continue;
    mark(taken, window);
    windows.push({ ...window, score: candidate.score });
  }
  return windows.sort((a, b) => b.score - a.score);
}

function place(start, length, seconds) {
  const from = Math.max(0, Math.min(seconds - length, Math.round(start)));
  return { start: from, end: from + length };
}

const overlaps = (taken, window) => {
  for (let s = window.start; s < window.end; s++) if (taken[s]) return true;
  return false;
};

const mark = (taken, window) => taken.fill(1, window.start, window.end);


/** What chat said most during [from, to), for the model to read: "LUL ×42". */
export function chatSummary(messages, from, to, top = 8) {
  const counts = new Map();
  let total = 0;
  for (const message of messages) {
    const s = message.t - CHAT_LAG;
    if (s < from || s >= to) continue;
    total += 1;
    const text = message.text.trim().replace(/\s+/g, " ").slice(0, 80);
    if (!text) continue;
    const key = text.toLowerCase();
    const entry = counts.get(key) ?? { text, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  const lines = [...counts.values()].sort((a, b) => b.count - a.count || b.text.length - a.text.length).slice(0, top);
  return { total, lines: lines.map((entry) => (entry.count > 1 ? `${entry.text} ×${entry.count}` : entry.text)) };
}

const chatPerMinute = (messages, seconds) => messages.reduce((sum, message) => sum + (message.weight ?? 1), 0) / (seconds / 60);

/** Under a message a minute, one "hi" reads as many times chat's usual pace, so such a chat says nothing about the stream. */
export const thinChat = (messages, seconds) => chatPerMinute(messages, seconds) < 1;

/** Under this pace, the stream's own loudness finds noticeably more of what viewers clip than chat alone (clip bench: 46% → 53% under 3 a minute). */
export const slowChat = (messages, seconds) => chatPerMinute(messages, seconds) < 6;

/** The stream's usual chat per 10 s and loudness, to measure each window's reactions against. `loudBase` is the usual loudness when `loud` holds only some stretches. */
export function usual({ seconds, messages = [], loud = [], loudBase = null }) {
  let weight = 0;
  for (const message of messages) weight += message.weight ?? 1;
  return { chat: (weight / Math.max(1, seconds)) * 10, loud: loudBase ?? median(loud.slice(0, seconds)) };
}

/**
 * When in [start, end) the stream reacted, in seconds into the window: chat's busiest 10 s (already moved
 * back by its lag) and how many times its usual pace, the loudest 3 s in dB over the stream's usual, and
 * the stretch each viewer clip covers.
 */
export function reactions({ start, end }, { messages = [], loud = [], clips = [] }, base) {
  const length = end - start;
  const counts = new Float64Array(length);
  for (const message of messages) {
    const s = Math.floor(message.t) - CHAT_LAG - start;
    if (s >= 0 && s < length) counts[s] += message.weight ?? 1;
  }
  let chatPeak = null;
  for (let s = 0; s + 10 <= length; s++) {
    let sum = 0;
    for (let i = s; i < s + 10; i++) sum += counts[i];
    if (sum > 0 && (!chatPeak || sum > chatPeak.sum)) chatPeak = { at: s, sum };
  }
  let loudPeak = null;
  if (base.loud !== null) {
    for (let s = 0; s < length; s++) {
      const near = loud.slice(start + Math.max(0, s - 1), start + Math.min(length, s + 2)).filter((value) => value !== null && Number.isFinite(value));
      if (!near.length) continue;
      const db = near.reduce((a, b) => a + b, 0) / near.length - base.loud;
      if (!loudPeak || db > loudPeak.db) loudPeak = { at: s, db };
    }
  }
  const round1 = (value) => Math.round(value * 10) / 10;
  return {
    chatPeak: chatPeak && base.chat > 0 ? { at: chatPeak.at, pace: round1(chatPeak.sum / base.chat) } : null,
    loudPeak: loudPeak && loudPeak.db >= 3 ? { at: loudPeak.at, db: Math.round(loudPeak.db) } : null,
    clips: clips
      .filter((clip) => clip.start < end && clip.start + clip.duration > start)
      .map((clip) => ({ title: clip.title, views: clip.views, start: round1(Math.max(0, clip.start - start)), end: round1(Math.min(length, clip.start + clip.duration - start)) })),
  };
}

/** A silence this long between words ends a sentence too: speech isn't always punctuated. */
const PAUSE = 0.7;
const STOP = /[.!?…]["'”’)\]]*$/;
const SPOKEN_LEAD = 0.2;
const SPOKEN_TAIL = 0.6;
const MIN_LENGTH = 8;

/**
 * The clip with its edges moved to where sentences start and end, so nobody is cut off mid-sentence: the
 * end runs on up to `reach` seconds to finish what's being said, or steps back to the last full stop when
 * it runs longer; the start steps back up to `back` seconds to where the sentence began. `words` are times
 * on the broadcast, in order, and only `from` to `until` was heard: speech may go on past it.
 */
export function wholeSentences(clip, words, { from = -Infinity, until = Infinity, reach = 8, back = 4 } = {}) {
  const ends = (i) => STOP.test(words[i].text) || (i + 1 < words.length ? words[i + 1].start - words[i].end >= PAUSE : until - words[i].end >= PAUSE);
  const begins = (i) => (i > 0 ? ends(i - 1) : words[0].start - from >= PAUSE);
  let { start, end } = clip;

  const last = words.findLastIndex((word) => word.start < end);
  if (last >= Math.max(0, words.findIndex((word) => word.end > start)) && !(ends(last) && words[last].end <= end + 0.05)) {
    const stopAt = (i) => Math.max(words[i].end, Math.min(words[i].end + SPOKEN_TAIL, words[i + 1]?.start ?? until, until));
    let moved = false;
    for (let i = last; i < words.length && words[i].end <= end + reach; i++) {
      if (ends(i)) {
        end = stopAt(i);
        moved = true;
        break;
      }
    }
    for (let i = last - 1; !moved && i >= 0 && words[i].end >= end - reach && words[i].end + SPOKEN_TAIL - start >= MIN_LENGTH; i--) {
      if (ends(i)) {
        end = stopAt(i);
        moved = true;
      }
    }
  }

  const first = words.findIndex((word) => word.end > start);
  if (first >= 0 && words[first].start < end && !(begins(first) && words[first].start >= start - 0.05)) {
    for (let i = first; i >= 0 && words[i].start >= start - back; i--) {
      if (begins(i)) {
        start = Math.min(words[i].start, Math.max(words[i].start - SPOKEN_LEAD, words[i - 1]?.end ?? from, from));
        break;
      }
    }
  }
  return { start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100 };
}
