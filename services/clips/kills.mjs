// The streamer's multi-kills in a Valorant broadcast, read off the game's killfeed. A quick pass over the
// broadcast's small picture, one frame every two seconds, finds where kills of theirs bunch up; a sharp read
// of each bunch counts and times them, as Find kills does in the browser.

import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { createTracker, measureColumn, readRows } from "./kill-read.mjs";
import { writeStretch } from "./sources.mjs";

/** The killfeed is in the top right: the frame's right square, its top 45%. */
const FEED_SHARE = 0.45;
/** Rows still read at 480 tall, and its frames come at under a fifth of the sharpest's bytes. */
const QUICK_LINES = 480;
/** Streams put a keyframe every two seconds, and an entry stays up about five: seen twice or more. */
const QUICK_EVERY = 2;
const PIECE_SECONDS = 600;
const QUICK_AT_ONCE = 3;
const SHARP_FPS = 10;
const SHARP_AT_ONCE = 2;
/** Bunches read sharply per broadcast at most, most kills first: each is a few seconds of decoding. */
const MOST_SHARP = 40;
/** Read around a quick bunch: its first kill can be up to a frame gap early, and the kill before it further. */
const BEFORE = 10;
const AFTER = 6;
/** Kills further apart than this are separate fights, mostly separate rounds. */
const ROUND_GAP = 30;
export const MULTI_KILL = 3;
/** A round has five enemies. */
const MOST_IN_ROUND = 5;
/**
 * Deathmatch and Team Deathmatch: kills come one after another, so a run of them is nothing. A match's three
 * minutes hold two rounds, where the quick pass sees six of the streamer's kills at most; a deathmatch's, a dozen and more.
 */
const BUSY_SPAN = 180;
const BUSY_KILLS = 8;
/**
 * Team deathmatch, where the streamer's own kills can come slower than that: the killfeed never goes quiet. A round
 * has ten deaths at most, then a buy phase, so a fight of entries this many, none further apart than `FIGHT_GAP`, is respawning.
 * Measured: competitive's biggest 9–11, team deathmatch's 16–39.
 */
const FIGHT_GAP = 15;
const RESPAWN_ENTRIES = 15;
/** A run this near a respawning fight is in the same match. */
const RESPAWN_NEAR = 120;
/** Sightings at 10 a second shorter than this are flicker, not an entry. */
const SETTLED_FRAMES = 5;
const TIMEOUT_MS = 120_000;
/**
 * A run counts once the game has been on screen this long: a round's buy phase alone is 30 seconds, while a
 * clip shown on stream (from Discord, YouTube…) starts close to its kills.
 */
const PLAYING_BEFORE = 45;
/** Moments away from the game that still count as playing: a quick look at the map or another window. */
const AWAY_ALLOWED = 2;

/**
 * Whether the game is on screen, by the enemy team's red bar along the top, in a quick frame of the crop's
 * `side`. It is there all match, through death and the scoreboard; Discord, a browser or a menu has none.
 */
function playing(frame, side) {
  let red = 0;
  let all = 0;
  for (let y = Math.round(0.025 * side); y < Math.round(0.067 * side); y++) {
    for (let x = Math.round(0.25 * side); x < Math.round(0.646 * side); x++) {
      const at = (y * frame.width + x) * 4;
      const r = frame.data[at];
      if (r > 120 && r - frame.data[at + 1] > 50 && r - frame.data[at + 2] > 40) red++;
      all++;
    }
  }
  return red >= 0.01 * all;
}

/** Whether a broadcast is Valorant, by its category, or its title where the platform gives none. */
export const isValorant = (video) => /valorant/i.test(video?.game || "") || (!video?.game && /valorant/i.test(video?.title || ""));

/**
 * Kill times split into runs: a run ends at a gap over `gap` seconds or a death of the streamer's, and one of
 * more than five kills spans two rounds, so it splits where the kills are furthest apart. Runs of `least` or more.
 */
export function bunches(kills, deaths = [], { gap = ROUND_GAP, least = MULTI_KILL } = {}) {
  const runs = [];
  let run = [];
  for (const at of [...kills].sort((a, b) => a - b)) {
    const last = run.at(-1);
    if (last !== undefined && (at - last > gap || deaths.some((death) => death > last && death < at))) {
      runs.push(run);
      run = [];
    }
    run.push(at);
  }
  if (run.length) runs.push(run);
  return runs.flatMap(rounds).filter((each) => each.length >= least);
}

function rounds(run) {
  if (run.length <= MOST_IN_ROUND) return [run];
  let cut = 1;
  for (let i = 2; i < run.length; i++) if (run[i] - run[i - 1] > run[cut] - run[cut - 1]) cut = i;
  return [...rounds(run.slice(0, cut)), ...rounds(run.slice(cut))];
}

/** Stretches where the killfeed shows a respawning mode: fights of `RESPAWN_ENTRIES` entries or more. */
export function respawning(entries) {
  const fights = [];
  for (const at of [...entries].sort((a, b) => a - b)) {
    const last = fights.at(-1);
    if (last && at - last.end <= FIGHT_GAP) {
      last.end = at;
      last.entries++;
    } else fights.push({ start: at, end: at, entries: 1 });
  }
  return fights.filter((fight) => fight.entries >= RESPAWN_ENTRIES).map(({ start, end }) => ({ start, end }));
}

/**
 * One entry seen twice: a flash or smoke hid the feed and it was followed afresh after. The second sighting
 * starts as the first ends, near where it was, while the first was cut short of an entry's five seconds.
 */
export function sightingsOnce(tracks) {
  const kept = [];
  for (const track of [...tracks].sort((a, b) => a.first - b.first)) {
    const same = kept.find(
      (earlier) => earlier.mine === track.mine && track.first >= earlier.last && track.first - earlier.last <= 1 && earlier.last - earlier.first < 4 && Math.abs(track.arrived.top - earlier.row.top) <= 20,
    );
    if (same) Object.assign(same, { last: track.last, row: track.row, seen: same.seen + track.seen });
    else kept.push({ ...track });
  }
  return kept;
}

/** Each `width` × `height` RGBA frame ffmpeg makes of `file` with `filter`, in order, to `onFrame(index, frame)`. */
function readFrames(file, { ffmpeg = "ffmpeg", input = [], filter, width, height, signal, onFrame }) {
  return new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-loglevel", "error", "-threads", "1", ...input, "-i", file, "-an", "-vf", filter, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"];
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"], timeout: TIMEOUT_MS, signal });
    const size = width * height * 4;
    // One frame's buffer, filled in place and reused: onFrame copies what it keeps. Joining each 64 KB chunk onto
    // the frame so far copied it again every time, and left ffmpeg waiting on the pipe.
    const held = Buffer.allocUnsafe(size);
    let filled = 0;
    let index = 0;
    let stderr = "";
    let failed = null;
    child.stdout.on("data", (chunk) => {
      for (let at = 0; at < chunk.length && !failed; ) {
        const take = Math.min(size - filled, chunk.length - at);
        chunk.copy(held, filled, at, at + take);
        filled += take;
        at += take;
        if (filled < size) continue;
        filled = 0;
        try {
          onFrame(index++, { data: held, width, height });
        } catch (error) {
          failed = error;
          child.kill("SIGKILL");
        }
      }
    });
    child.stderr.on("data", (data) => (stderr = (stderr + data).slice(-1000)));
    child.on("error", (error) => (failed ??= error));
    child.on("close", (code) => {
      if (failed) reject(failed);
      else if (signal?.aborted) reject(signal.reason);
      else if (code !== 0) reject(new Error(`ffmpeg couldn't read the frames: ${stderr.trim().split("\n").at(-1) ?? code}`));
      else resolve(index);
    });
  });
}

/** The streamer's kills and deaths that came in during [start, end) of the broadcast, by when each came in. */
async function readStretch(id, start, end, sharp, { dir, env, fetchImpl, signal, remux }) {
  const file = join(dir, `kills-${sharp ? "sharp" : "quick"}-${Math.round(start * 10)}.mp4`);
  try {
    const offset = await writeStretch(id, start, end, sharp ? 1080 : QUICK_LINES, file, { fetchImpl, env, signal, remux });
    // Scaled so `unit` is known: 1080 tall for the sharp read, as Find kills reads, 480 for the quick one.
    const tall = sharp ? 1080 : QUICK_LINES;
    const width = tall;
    const height = Math.round(tall * FEED_SHARE);
    const crop = `crop=ih:trunc(ih*${FEED_SHARE}/2)*2:iw-ih:0,scale=${width}:${height}`;
    const every = sharp ? 1 / SHARP_FPS : QUICK_EVERY;
    // The quick pass decodes keyframes alone, put on a grid of one frame each `every` seconds.
    const filter = sharp ? `fps=${SHARP_FPS},${crop}` : `fps=1/${QUICK_EVERY},scale=-2:${QUICK_LINES},${crop}`;
    const input = [...(sharp ? [] : ["-skip_frame", "nokey"]), "-ss", offset.toFixed(3), "-t", String(end - start)];
    const unit = tall / 1080;
    const tracker = createTracker(sharp ? {} : { gap: QUICK_EVERY + 0.1 });
    const seen = [];
    const away = [];
    let shown = 0;
    await readFrames(file, {
      ffmpeg: env.ffmpeg,
      input,
      filter,
      width,
      height,
      signal,
      onFrame: (index, frame) => {
        if (!sharp) {
          if (playing(frame, width)) shown++;
          else away.push(start + index * every);
        }
        const rows = readRows(frame, unit, { loose: !sharp });
        seen.push(...rows);
        if (seen.length > 200) seen.splice(0, seen.length - 200);
        const column = measureColumn(seen);
        if (column) tracker.see(start + index * every, frame, rows, column, unit);
      },
    });
    // Every entry on screen counts, even the same enemy twice: a Phoenix killed in his ult and then for real is two kills to a viewer.
    const tracks = sharp ? sightingsOnce(tracker.kills().filter((track) => track.seen >= SETTLED_FRAMES)) : tracker.kills();
    const at = (mine) => tracks.filter((track) => track.mine === mine).map((track) => +track.first.toFixed(2));
    // Every entry, anyone's, seen twice so not a frame's noise.
    const entries = () => tracker.entries().filter((track) => track.seen >= 2).map((track) => +track.first.toFixed(2));
    return { kills: at("killer"), deaths: at("victim"), ...(sharp ? {} : { away, shown, entries: entries() }) };
  } finally {
    await rm(file, { force: true }).catch(() => {});
  }
}

async function eachAtOnce(items, atOnce, work) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await work(items[index], index);
    }
  }));
  return out;
}

/** Stretches joined where they overlap. */
function joined(spans) {
  const out = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else out.push({ ...span });
  }
  return out;
}

/**
 * The streamer's runs of three kills or more from `from` to `seconds` into broadcast `id`, each `{ kills }`: when
 * each kill came in, in broadcast seconds. `onShare` hears how much is done. A piece that can't be read is left out.
 */
export async function findMultiKills(id, seconds, { from = 0, dir, env = {}, fetchImpl = fetch, signal, remux, onShare = () => {}, read = readStretch } = {}) {
  const context = { dir, env, fetchImpl, signal, remux };
  const pieces = [];
  for (let start = from; start < seconds; start += PIECE_SECONDS) pieces.push({ start, end: Math.min(seconds, start + PIECE_SECONDS) });
  let done = 0;
  // Reading sharply is a fifth or so of the work, after the quick pass.
  const tell = () => onShare(Math.min(1, done));
  const quick = await eachAtOnce(pieces, QUICK_AT_ONCE, async (piece) => {
    const found = await read(id, piece.start, piece.end, false, context).catch((error) => {
      if (signal?.aborted) throw error;
      console.warn(`clips: the killfeed at ${piece.start} s couldn't be read:`, error?.message ?? error);
      return { kills: [], deaths: [] };
    });
    done += (0.8 * (piece.end - piece.start)) / (seconds - from);
    tell();
    return found;
  });
  const quickKills = quick.flatMap((found) => found.kills);
  const quickDeaths = quick.flatMap((found) => found.deaths);
  const respawns = respawning(quick.flatMap((found) => found.entries ?? []));
  const busy = (run) => {
    const middle = (run[0] + run.at(-1)) / 2;
    if (respawns.some((fight) => fight.start - RESPAWN_NEAR <= run.at(-1) && run[0] <= fight.end + RESPAWN_NEAR)) return true;
    return quickKills.filter((at) => Math.abs(at - middle) <= BUSY_SPAN / 2).length > BUSY_KILLS;
  };
  // Two seen in the quick pass is enough to look: it misses some.
  const looks = joined(
    bunches(quickKills, quickDeaths, { least: 2 })
      .filter((run) => !busy(run))
      .sort((a, b) => b.length - a.length)
      .slice(0, MOST_SHARP)
      .map((run) => ({ start: Math.max(from, run[0] - BEFORE), end: Math.min(seconds, run.at(-1) + AFTER) })),
  );
  const sharp = await eachAtOnce(looks, SHARP_AT_ONCE, async (look) => {
    const found = await read(id, look.start, look.end, true, context).catch((error) => {
      if (signal?.aborted) throw error;
      console.warn(`clips: the killfeed at ${look.start} s couldn't be read sharply:`, error?.message ?? error);
      return { kills: [], deaths: [] };
    });
    done += 0.2 / looks.length;
    tell();
    return found;
  });
  done = 1;
  tell();
  // Without the game's top bar anywhere, an overlay may hide it: then nothing tells a clip from play.
  const away = quick.some((found) => found.shown) ? quick.flatMap((found) => found.away ?? []) : [];
  const playedUpTo = (at) => away.filter((time) => time >= at - PLAYING_BEFORE && time <= at).length <= AWAY_ALLOWED;
  return bunches(sharp.flatMap((found) => found.kills), sharp.flatMap((found) => found.deaths))
    .filter((run) => playedUpTo(run[0]))
    .map((kills) => ({ kills }));
}
