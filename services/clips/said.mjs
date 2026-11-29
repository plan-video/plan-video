// Clip words: phrases a streamer says on stream ("clip that") to ask for a clip of that moment, and the
// chat commands ("!clip") anyone can type in chat to do the same.

import { CHAT_LAG } from "./signals.mjs";

export const MOST_CLIP_WORDS = 10;
const MOST_LETTERS = 60;
/** Saying it again within this many seconds asks for the same clip. */
const REPEAT_SECONDS = 20;
/** What a marked window holds around the words: mostly what led up to them. */
const BEFORE = 75;
const AFTER = 20;
const MOST_WINDOW = 180;
export const MOST_MARKED = 20;
/** The streamer's own ask outranks any number of chat's when there are more marks than fit. */
const STREAMER = 1000;
export const CHAT_COMMAND = "!clip";
export const MOST_CHAT_COMMANDS = 5;
const MOST_COMMAND_LETTERS = 30;
/** The rest of the stream is heard in pieces of this many seconds, a little over so no word is cut in half. */
const PIECE = 600;
const PAD = 2;
const SHORTEST_PIECE = 2;

const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/** Lower case, without accents or punctuation, words split by single spaces. */
export function normalize(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The person's clip words, checked: at most ten, each said differently. */
export function clipWordsOf(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const text = entry.replace(/\s+/g, " ").trim().slice(0, MOST_LETTERS);
    const key = normalize(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= MOST_CLIP_WORDS) break;
  }
  return out;
}

/**
 * Every time one of `phrases` was said in `words` (on one timeline, in order): `{ phrase, start, end }`.
 * Saying it again straight after counts once.
 */
export function findSaid(words, phrases) {
  const tokens = [];
  words.forEach((word, index) => {
    for (const token of normalize(word.text).split(" ")) if (token) tokens.push({ token, index });
  });
  const hits = [];
  for (const phrase of phrases) {
    const key = normalize(phrase);
    if (!key) continue;
    for (const [first, last] of SPACELESS.test(key) ? spaceless(tokens, key) : spaced(tokens, key.split(" "))) {
      hits.push({ phrase, start: words[first].start, end: words[last].end });
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const kept = [];
  for (const hit of hits) {
    const previous = kept.at(-1);
    if (previous && hit.start - previous.start < REPEAT_SECONDS) continue;
    kept.push(hit);
  }
  return kept;
}

/** [first word, last word] of each run of whole tokens that spells `wanted`. */
function* spaced(tokens, wanted) {
  outer: for (let i = 0; i + wanted.length <= tokens.length; i++) {
    for (let j = 0; j < wanted.length; j++) if (tokens[i + j].token !== wanted[j]) continue outer;
    yield [tokens[i].index, tokens[i + wanted.length - 1].index];
  }
}

/** Languages written without spaces are matched on the letters alone, since words can be split anywhere. */
function* spaceless(tokens, key) {
  const wanted = key.replace(/ /g, "");
  let text = "";
  const owner = [];
  for (const { token, index } of tokens) {
    text += token;
    for (let k = 0; k < token.length; k++) owner.push(index);
  }
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + wanted.length)) {
    yield [owner[at], owner[at + wanted.length - 1]];
  }
}

/** The person's chat commands, checked: one word each, at most five, "!clip" when there are none. */
export function chatCommandsOf(value) {
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(value) ? value : []) {
    if (typeof entry !== "string") continue;
    const text = entry.trim();
    if (!text || /\s/.test(text) || text.length > MOST_COMMAND_LETTERS || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length >= MOST_CHAT_COMMANDS) break;
  }
  return out.length ? out : [CHAT_COMMAND];
}

/**
 * Every time chat started a message with one of `commands`: `{ phrase, command, start, end, by: "chat", count }`,
 * moved back by chat's lag so it sits on what chat saw. Typing one again soon after, by anyone, asks for the
 * same clip and adds to `count`.
 */
export function findTyped(messages, commands = [CHAT_COMMAND]) {
  const known = new Map(commands.map((command) => [command.toLowerCase(), command]));
  const hits = [];
  for (const message of [...messages].sort((a, b) => a.t - b.t)) {
    const command = known.get(message.text.trim().split(/\s/, 1)[0].toLowerCase());
    if (!command) continue;
    const at = Math.max(0, message.t - CHAT_LAG);
    const last = hits.at(-1);
    if (last && at - last.start < REPEAT_SECONDS) {
      last.count += 1;
      continue;
    }
    hits.push({ phrase: message.text.replace(/\s+/g, " ").trim().slice(0, MOST_LETTERS), command, start: at, end: at, by: "chat", count: 1 });
  }
  return hits;
}

/**
 * A window per moment someone asked for, mostly what led up to it: `{ start, end, said: [{ phrase, at }] }`,
 * `at` in seconds into the window, and chat's asks with `by: "chat"` and `count`. `hits` are in time order.
 * Asks close together share one; windows never overlap. Past `MOST_MARKED`, the most asked-for stay.
 */
export function markedWindows(hits, seconds) {
  const out = [];
  for (const hit of hits) {
    const last = out.at(-1);
    const end = Math.min(seconds, Math.ceil(hit.end + AFTER));
    if (last && hit.start - BEFORE < last.end) {
      if (end - last.start <= MOST_WINDOW) last.end = Math.max(last.end, end);
      else if (hit.start >= last.end) {
        out.push({ start: last.end, end, said: [hit] });
        continue;
      }
      last.said.push(hit);
      continue;
    }
    out.push({ start: Math.max(0, Math.floor(hit.start - BEFORE)), end, said: [hit] });
  }
  const asks = (window) => window.said.reduce((sum, hit) => sum + (hit.by === "chat" ? hit.count : STREAMER), 0);
  const kept = new Set([...out].sort((a, b) => asks(b) - asks(a) || a.start - b.start).slice(0, MOST_MARKED));
  return out
    .filter((window) => kept.has(window))
    .map((window) => ({
      ...window,
      said: window.said.map((hit) => ({ phrase: hit.phrase, at: +(hit.start - window.start).toFixed(2), ...(hit.by === "chat" ? { by: "chat", command: hit.command, count: hit.count } : {}) })),
    }));
}

/**
 * The stream outside `taken`, in pieces to transcribe: `{ start, end, keep }`, where only words starting in
 * `keep` count, since the pieces overlap their neighbours a little.
 */
export function restOfStream(seconds, taken, { muted = () => false } = {}) {
  const sorted = [...taken].sort((a, b) => a.start - b.start);
  const gaps = [];
  let at = 0;
  for (const window of sorted) {
    if (window.start > at) gaps.push({ start: at, end: window.start });
    at = Math.max(at, window.end);
  }
  if (at < seconds) gaps.push({ start: at, end: seconds });
  const pieces = [];
  for (const gap of gaps) {
    const count = Math.ceil((gap.end - gap.start) / PIECE);
    const size = (gap.end - gap.start) / count;
    for (let i = 0; i < count; i++) {
      const keep = { start: gap.start + i * size, end: i === count - 1 ? gap.end : gap.start + (i + 1) * size };
      if (keep.end - keep.start < SHORTEST_PIECE || muted({ start: Math.floor(keep.start), end: Math.ceil(keep.end) })) continue;
      pieces.push({ start: Math.max(0, keep.start - PAD), end: Math.min(seconds, keep.end + PAD), keep });
    }
  }
  return pieces;
}
