// What the window ranker reads about each 60 s window of a broadcast, and the ranker itself: gradient-boosted
// trees fit to where viewers clipped hundreds of Twitch broadcasts (window-model.json, made by the clip bench).

import { readFileSync } from "node:fs";

import { CHAT_LAG, WINDOW, windowScores } from "./signals.mjs";

const STEP = 10;
const LAUGH = /\b(LULW?|KEK\w*|OMEGALUL|LMAO+|LOL+|ICANT|(HA){2,}H?|x+d{2,}|pepeLaugh|ROFL|DEAD|DIED|\w*LAUGH\w*)\b|😂|🤣|💀/i;
const SHOCK = /\b(HUH|WTF|OMG|HOLY|WHAT|monka\w*|Sus|OOO+|WOW|NO+ ?WAY|BRO+|AINTNOWAY|D:|Aware|\w*Shock\w*)\b|\?{2,}|😳|😱|😭/i;
const HYPE = /\b(Pog\w*|POGGERS|W+|LETS ?GO+|GOAT|CLEAN|EZ+|HUGE|GIGACHAD|SHEESH|INSANE|CINEMA)\b|🔥/i;
const CLIP_ASK = /\bclip\s*(it|that|this)\b|^clip$|^!clip\b/i;
const SAD = /\b(F|RIP|Sadge|PepeHands|BibleThump|NOOO+|L+)\b|😢/i;
const CRINGE = /\b(cringe|yikes|ick|weird\w*|monkaS|Clueless|ratio)\b|😬/i;
const SPAM = /^(\S+)( \1)+$/;
const EMOTE = /^[A-Z][a-z]+[A-Z]\w*$|^[A-Z]{3,}$/;

export const RAW = ["burst10", "burst5", "burst20", "count", "rise", "after", "asks", "asksNear", "laugh", "shock", "hype", "sad", "cringe", "shout", "spam", "question", "short", "emoteOnly", "talk", "topWord", "variety", "loudMax", "loudMean", "loudRange", "loudRise", "loudHot", "muted", "position", "chatRate", "hours"];
/** The first ones also come as z-scores within the broadcast, so a quiet chat's burst counts like a busy one's. */
const RELATIVE = 27;
export const FEATURES = [...RAW, ...RAW.slice(0, RELATIVE).map((name) => `z_${name}`)];

function totals(series) {
  const out = new Float64Array(series.length + 1);
  for (let s = 0; s < series.length; s++) out[s + 1] = out[s] + series[s];
  return out;
}

/** Every 60 s window on a 10 s grid with its features in `FEATURES` order: `{ start, end, features }`. */
export function windowFeatures({ seconds, messages = [], loud = [] }) {
  const n = Math.floor(seconds);
  if (n < WINDOW) return [];
  const names = ["chat", "laugh", "shock", "hype", "ask", "sad", "cringe", "shout", "letters", "spam", "question", "emoteOnly", "short"];
  const series = Object.fromEntries(names.map((name) => [name, new Float64Array(n)]));
  const firstWords = Array.from({ length: n }, () => new Map());
  for (const message of messages) {
    const s = Math.floor(message.t) - CHAT_LAG;
    if (s < 0 || s >= n) continue;
    // A sampled message stands for the stretch of chat that wasn't read.
    const weight = message.weight ?? 1;
    const text = message.text ?? "";
    const add = (name, yes) => yes && (series[name][s] += weight);
    add("chat", true);
    add("laugh", LAUGH.test(text));
    add("shock", SHOCK.test(text));
    add("hype", HYPE.test(text));
    add("ask", CLIP_ASK.test(text));
    add("sad", SAD.test(text));
    add("cringe", CRINGE.test(text));
    const latin = text.replace(/[^A-Za-z]/g, "");
    add("shout", latin.length >= 3 && latin === latin.toUpperCase());
    series.letters[s] += weight * Math.min(100, text.length);
    const trimmed = text.trim();
    add("spam", SPAM.test(trimmed));
    add("question", text.includes("?"));
    add("short", text.split(/\s+/).length <= 2);
    add("emoteOnly", EMOTE.test(trimmed));
    const first = trimmed.toLowerCase().split(/\s+/)[0] ?? "";
    firstWords[s].set(first, (firstWords[s].get(first) ?? 0) + weight);
  }
  const T = Object.fromEntries(Object.entries(series).map(([name, values]) => [name, totals(values)]));
  const sum = (name, a, b) => T[name][Math.min(Math.max(b, 0), n)] - T[name][Math.min(Math.max(a, 0), n)];
  const perSecond = T.chat[n] / n || 1e-6;
  const smooth = Array.from({ length: n }, (_, s) => {
    const near = [loud[s - 1], loud[s], loud[s + 1]].filter((value) => value !== null && value !== undefined && Number.isFinite(value));
    return near.length ? near.reduce((a, b) => a + b, 0) / near.length : null;
  });
  const heard = smooth.filter((value) => value !== null).sort((a, b) => a - b);
  const usual = heard.length ? heard[heard.length >> 1] : 0;
  const high = heard.length ? heard[Math.floor(heard.length * 0.9)] : 0;
  const loudT = totals(smooth.map((value) => (value === null ? 0 : value - usual)));
  const loudN = totals(smooth.map((value) => (value === null ? 0 : 1)));
  const hotT = totals(smooth.map((value) => (value !== null && value > high ? 1 : 0)));
  const mutedT = totals(Array.from({ length: n }, (_, s) => (loud[s] === null ? 1 : 0)));
  const burst = (a, b, width) => {
    let best = 0;
    for (let at = a; at + width <= b; at += 2) best = Math.max(best, sum("chat", at, at + width));
    return best;
  };

  const windows = [];
  for (let start = 0; start + WINDOW <= n; start += STEP) {
    const end = start + WINDOW;
    const count = sum("chat", start, end);
    const share = (name) => (count ? sum(name, start, end) / count : 0);
    const before = sum("chat", start - 120, start) / 120 || perSecond;
    let loudest = null;
    let quietest = null;
    for (let s = start; s < end; s++) {
      if (smooth[s] === null) continue;
      loudest = loudest === null ? smooth[s] : Math.max(loudest, smooth[s]);
      quietest = quietest === null ? smooth[s] : Math.min(quietest, smooth[s]);
    }
    const heardHere = loudN[end] - loudN[start];
    const loudMean = heardHere ? (loudT[end] - loudT[start]) / heardHere : 0;
    const from = Math.max(0, start - 60);
    const heardBefore = loudN[start] - loudN[from];
    const loudBefore = heardBefore ? (loudT[start] - loudT[from]) / heardBefore : 0;
    const words = new Map();
    for (let s = start; s < end; s++) for (const [word, times] of firstWords[s]) words.set(word, (words.get(word) ?? 0) + times);
    let top = 0;
    let all = 0;
    for (const times of words.values()) {
      top = Math.max(top, times);
      all += times;
    }
    windows.push({
      start,
      end,
      features: [
        Math.log1p(burst(start, end, 10) / (perSecond * 10)),
        Math.log1p(burst(start, end, 5) / (perSecond * 5)),
        Math.log1p(burst(start, end, 20) / (perSecond * 20)),
        Math.log1p(count / (perSecond * WINDOW)),
        Math.log1p(count / WINDOW / before),
        Math.log1p(sum("chat", end, end + 30) / 30 / perSecond),
        Math.log1p(sum("ask", start, end)),
        Math.log1p(sum("ask", start - 30, end + 60)),
        share("laugh"),
        share("shock"),
        share("hype"),
        share("sad"),
        share("cringe"),
        share("shout"),
        share("spam"),
        share("question"),
        share("short"),
        share("emoteOnly"),
        count ? sum("letters", start, end) / count / 100 : 0,
        all ? top / all : 0,
        all ? words.size / all : 0,
        loudest === null ? 0 : loudest - usual,
        loudMean,
        loudest === null ? 0 : loudest - quietest,
        loudMean - loudBefore,
        heardHere ? (hotT[end] - hotT[start]) / heardHere : 0,
        (mutedT[end] - mutedT[start]) / WINDOW,
        start / n,
        Math.log1p(perSecond * 60),
        Math.log(n / 3600),
      ],
    });
  }
  for (let j = 0; j < RELATIVE; j++) {
    let mean = 0;
    for (const window of windows) mean += window.features[j] / windows.length;
    let spread = 0;
    for (const window of windows) spread += (window.features[j] - mean) ** 2 / windows.length;
    const deviation = Math.sqrt(spread) || 1;
    for (const window of windows) window.features.push((window.features[j] - mean) / deviation);
  }
  return windows;
}

/** Trees as [feature, threshold, left, right, value, isLeaf, missingGoesLeft] rows, root first. */
export function treeScore(model, features) {
  let total = model.baseline;
  for (const tree of model.trees) {
    let node = tree[0];
    while (!node[5]) {
      const value = features[node[0]];
      node = tree[Number.isNaN(value) ? (node[6] ? node[2] : node[3]) : value <= node[1] ? node[2] : node[3]];
    }
    total += node[4];
  }
  return total;
}

let loaded = null;
const windowModel = () => (loaded ??= JSON.parse(readFileSync(new URL("./window-model.json", import.meta.url), "utf8")));

/**
 * `windowScores`, with each window scored half by its place in the hand-weighted order and half by its place in
 * the trees' order: together they find more of what viewers clip than either alone, on channels of every size.
 */
export function rankedWindows(signals, model = windowModel()) {
  const hand = windowScores(signals);
  const learned = new Map(windowFeatures(signals).map((window) => [window.start, treeScore(model, window.features)]));
  // Each value's place from 0 (lowest) to 1, ties sharing the middle of their places.
  const place = (values) => {
    const order = values.map((value, index) => [value, index]).sort((a, b) => a[0] - b[0]);
    const out = new Array(values.length);
    for (let from = 0, to = 0; from < order.length; from = to) {
      while (to < order.length && order[to][0] === order[from][0]) to++;
      for (let k = from; k < to; k++) out[order[k][1]] = (from + to - 1) / 2 / Math.max(1, values.length - 1);
    }
    return out;
  };
  const byHand = place(hand.map((window) => window.score));
  const byTrees = place(hand.map((window) => learned.get(window.start) ?? -Infinity));
  return hand.map((window, index) => ({ ...window, score: (byHand[index] + byTrees[index]) / 2 }));
}

/** Seconds between heat values; the picker reads them at the same step (HEAT_STEP in agent/moments.mjs). */
const HEAT_STEP = 5;

/** How hot chat ran along `window`, one value every HEAT_STEP seconds: the best ranked window over each. */
export function heatAlong(ranked, window) {
  return Array.from({ length: Math.ceil((window.end - window.start) / HEAT_STEP) }, (_, k) => {
    const at = window.start + (k + 0.5) * HEAT_STEP;
    let best = 0;
    for (const other of ranked) if (other.start <= at && at < other.end) best = Math.max(best, other.score);
    return +best.toFixed(3);
  });
}
