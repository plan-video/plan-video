// Measures Stream Clipper's moment finding against viewers' own clips. A broadcast's Twitch clips are hidden
// from the finder and used as the answers: the moments viewers clipped most should be among those it finds.
//
//   node services/clips/bench.mjs pick [--per 2] [--sizes big]         choose broadcasts across games and channel sizes (or --vods 123,456, or --logins a,b --sizes big), save their chat and loudness
//   node services/clips/bench.mjs clips                    fetch the saved broadcasts' viewer clips again (views keep growing)
//   node services/clips/bench.mjs hear                     whole broadcasts heard by Whisper on this machine, for research (free, needs whisper-cli)
//   node services/clips/bench.mjs signals                  how many viewer moments the windows a scan would transcribe hold (free)
//   node services/clips/bench.mjs full [--limit 5]         the whole scan, transcription and model included (ElevenLabs + Anthropic)
//        --dry      only say how much new speech it would transcribe    --budget 0.25  hours of new speech it may pay for
//        --tag x    keep this run's results apart, to compare a change   --again        scan again instead of reusing results
//        --words whisper  hear with the local Whisper transcripts from `hear` instead of ElevenLabs (free; only broadcasts heard so far)
//        --words local    hear each window with whisper-cli on this machine as the scan asks (free, any broadcast)
//        --words deepinfra  hear each window with Whisper large-v3-turbo on DeepInfra (DEEPINFRA_API_KEY, about $0.012 an hour)
//        --agent claude-opus-5-5  pick moments with another model, to compare
//        --viewers  show the finder viewers' clips, as a scan of an older broadcast sees them    --vods 123,456  only these broadcasts
//        --set corpus.json  measure another list of broadcasts kept in --dir    --dollars 5  stop asking Haiku past this spend
//
// Everything is kept in --dir, so running again only pays for what changed.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { clientFor } from "../agent/handler.mjs";
import { MODEL, pickMoments, readRequest } from "../agent/moments.mjs";
import { scribeForm, toTranscript } from "../transcribe/handler.mjs";
import { measureLoudness, speechWav, wav as benchWav } from "./audio.mjs";
import { auc, coverage, covers, matches, viewerMoments } from "./bench-score.mjs";
import { joinSpans, unheard } from "./find.mjs";
import { scan } from "./handler.mjs";
import { findTyped, markedWindows } from "./said.mjs";
import { pickWindows } from "./signals.mjs";
import { rankedWindows } from "./window-model.mjs";
import { openSource } from "./sources.mjs";
import { findViewerClips, twitchChannel } from "./twitch.mjs";

const { positionals, values: flags } = parseArgs({
  allowPositionals: true,
  options: {
    dir: { type: "string", default: join(homedir(), "plan-video-clip-bench") },
    env: { type: "string", default: new URL("../../apps/web/server.env", import.meta.url).pathname },
    vods: { type: "string" },
    lang: { type: "string", default: "EN" },
    limit: { type: "string" },
    again: { type: "boolean", default: false },
    dry: { type: "boolean", default: false },
    budget: { type: "string", default: "0.25" },
    tag: { type: "string", default: "base" },
    per: { type: "string", default: "1" },
    model: { type: "string" },
    words: { type: "string", default: "elevenlabs" },
    viewers: { type: "boolean", default: false },
    sizes: { type: "string", default: "big,mid,small" },
    logins: { type: "string" },
    agent: { type: "string" },
    set: { type: "string", default: "set.json" },
    dollars: { type: "string", default: "5" },
  },
});

const DIR = flags.dir;
const GAMES = ["Just Chatting", "VALORANT", "Counter-Strike", "Fortnite", "League of Legends", "Minecraft", "Grand Theft Auto V", "Apex Legends", "Overwatch 2", "Marvel Rivals", "Call of Duty: Warzone", "Rust", "Dead by Daylight", "World of Warcraft", "Rocket League", "Escape from Tarkov", "IRL", "Slots"];
/** Live viewers when picked. Most plan.video streamers are small. */
const SIZES = [
  ["big", 5000, Infinity],
  ["mid", 500, 5000],
  ["small", 20, 500],
];
const TRUTH = 10;
const LEAST_MOMENTS = 3;
const SHORTEST = 3600;
const LONGEST = 5 * 3600;
/** As many windows as a scan transcribes (WINDOWS in handler.mjs). */
const SCAN_WINDOWS = 36;
const TOP = 10;

const WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const path = (...parts) => join(DIR, ...parts);
const readJson = async (file, fallback = null) => (existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : fallback);
const writeJson = async (file, value) => {
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, JSON.stringify(value));
};
const sha = (value) => createHash("sha256").update(value).digest("hex").slice(0, 32);
const pct = (part, whole) => (whole ? `${Math.round((100 * part) / whole)}%` : "–");
const pad = (value, width) => String(value).slice(0, width).padEnd(width);

function keys() {
  const env = {};
  if (existsSync(flags.env)) {
    for (const line of readFileSync(flags.env, "utf8").split("\n")) {
      const eq = line.indexOf("=");
      if (eq > 0 && !line.trim().startsWith("#")) env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
    }
  }
  return {
    anthropic: process.env.ANTHROPIC_API_KEY || env.ANTHROPIC_API_KEY,
    elevenLabs: process.env.ELEVENLABS_API_KEY || env.ELEVENLABS_API_KEY,
    deepinfra: process.env.DEEPINFRA_API_KEY || env.DEEPINFRA_API_KEY,
  };
}

/** Whisper large-v3-turbo on DeepInfra, as words timed from the WAV's start. It has no speakers and no word confidence. */
async function deepinfraWords(wav, key) {
  for (let tries = 1; ; tries++) {
    const form = new FormData();
    form.set("model", "openai/whisper-large-v3-turbo");
    form.set("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");
    form.append("timestamp_granularities[]", "segment");
    form.set("file", new Blob([wav], { type: "audio/wav" }), "audio.wav");
    const res = await fetch("https://api.deepinfra.com/v1/openai/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(300_000) }).catch(() => null);
    const payload = res ? await res.json().catch(() => null) : null;
    if (res?.ok && payload) {
      // Whisper fills silence and music with stock lines; the segments it thinks hold no speech are dropped.
      const silent = (payload.segments ?? []).filter((segment) => segment.no_speech_prob > 0.6 && segment.avg_logprob < -1);
      return (payload.words ?? []).flatMap((word) => {
        const text = typeof word.word === "string" ? word.word.trim() : "";
        if (!text || silent.some((segment) => word.start >= segment.start && word.start < segment.end)) return [];
        return [{ text, start: +word.start.toFixed(3), end: +Math.max(word.start, word.end).toFixed(3) }];
      });
    }
    if (res && (res.status === 401 || res.status === 402 || res.status === 403)) throw new Stop(`DeepInfra answered ${res.status}: ${JSON.stringify(payload).slice(0, 200)}`);
    if (tries >= 4) throw new Error(`DeepInfra answered ${res?.status ?? "nothing"}`);
    await new Promise((resolve) => setTimeout(resolve, 3000 * tries));
  }
}

async function liveChannels(game, lang) {
  const query = `{ game(name: ${JSON.stringify(game)}) { streams(first: 100, options: { sort: VIEWER_COUNT }) { edges { node { viewersCount broadcaster { login broadcastSettings { language } } } } } } }`;
  const res = await fetch("https://gql.twitch.tv/gql", { method: "POST", headers: { "Client-ID": WEB_CLIENT_ID, "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  const edges = (await res.json())?.data?.game?.streams?.edges ?? [];
  return edges.flatMap(({ node }) => {
    const login = node?.broadcaster?.login;
    const language = node?.broadcaster?.broadcastSettings?.language;
    return login && (!lang || language === lang) ? [{ login, viewers: node.viewersCount }] : [];
  });
}

/** The channel's latest finished broadcast that viewers clipped enough to measure against. */
async function measurableBroadcast(login) {
  const { streams } = await twitchChannel(login);
  for (const stream of streams.slice(0, 6)) {
    if (stream.live || stream.seconds < SHORTEST || stream.seconds > LONGEST) continue;
    const clips = await findViewerClips(stream.id);
    if (viewerMoments(clips).length >= LEAST_MOMENTS) return { vod: stream.id, title: stream.title, seconds: stream.seconds, game: stream.game };
  }
  return null;
}

/** Chat, loudness and viewers' clips of one broadcast: everything the finder reads before it listens. */
async function saveSignals(entry) {
  const file = path("signals", `${entry.vod}.json`);
  if (existsSync(file)) return;
  const started = Date.now();
  const dir = await mkdtemp(join(tmpdir(), "clip-bench-"));
  try {
    const source = await openSource({ source: "twitch", vod: entry.vod }, { env: {}, dir });
    const audio = await source.audio();
    const seconds = Math.min(source.video.seconds, Math.floor(audio.seconds ?? source.video.seconds));
    const [clips, messages, loud] = await Promise.all([source.clips(), source.chat(seconds), measureLoudness(audio, {})]);
    await writeJson(file, {
      seconds,
      clips,
      messages: messages.map(({ t, text }) => ({ t, text })),
      loud: loud.map((value) => (value === null ? null : Math.round(value * 10) / 10)),
    });
    console.log(`  ${entry.login} ${entry.vod}: ${messages.length} chat messages, ${clips.length} viewer clips, ${Math.round((Date.now() - started) / 1000)} s`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function pick() {
  const set = await readJson(path("set.json"), []);
  const taken = new Set(set.map((entry) => entry.login));
  if (flags.vods) {
    for (const vod of flags.vods.split(",").map((id) => id.trim()).filter(Boolean)) {
      if (set.some((entry) => entry.vod === vod)) continue;
      const source = await openSource({ source: "twitch", vod }, { env: {}, dir: tmpdir() });
      set.push({ vod, login: source.video.login, size: "chosen", viewers: null, game: source.video.game, title: source.video.title, seconds: source.video.seconds });
    }
  } else if (flags.logins) {
    for (const login of flags.logins.split(",").map((name) => name.trim().toLowerCase()).filter(Boolean)) {
      if (taken.has(login)) continue;
      const found = await measurableBroadcast(login).catch(() => null);
      if (!found) continue;
      set.push({ ...found, login, size: flags.sizes.split(",")[0], viewers: null, picked: found.game });
      taken.add(login);
      console.log(`${login} → ${found.vod} (${found.game})`);
    }
  } else {
    for (const game of GAMES) {
      const live = await liveChannels(game, flags.lang);
      for (const [size, least, most] of SIZES.filter(([size]) => flags.sizes.split(",").includes(size))) {
        if (set.filter((entry) => (entry.picked ?? entry.game) === game && entry.size === size).length >= Number(flags.per)) continue;
        const candidates = live.filter((channel) => channel.viewers >= least && channel.viewers < most && !taken.has(channel.login));
        for (const channel of candidates.slice(0, 6)) {
          const found = await measurableBroadcast(channel.login).catch(() => null);
          if (!found) continue;
          set.push({ ...found, login: channel.login, size, viewers: channel.viewers, picked: game });
          taken.add(channel.login);
          console.log(`${game} · ${size}: ${channel.login} (${channel.viewers} watching) → ${found.vod}`);
          break;
        }
      }
    }
  }
  await writeJson(path("set.json"), set);
  console.log(`\n${set.length} broadcasts. Saving chat and loudness (a few minutes each)…`);
  const queue = [...set];
  const failed = new Set();
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      for (let entry = queue.shift(); entry; entry = queue.shift()) {
        await saveSignals(entry).catch((error) => {
          failed.add(entry.vod);
          console.log(`  ${entry.login} ${entry.vod}: skipped, ${error.message}`);
        });
      }
    }),
  );
  if (failed.size) await writeJson(path("set.json"), set.filter((entry) => !failed.has(entry.vod)));
}

const WHISPER_CHUNK = 600;
const WHISPER_MODEL = join(homedir(), "plan-video-clip-bench", "models", "ggml-large-v3-turbo-q5_0.bin");

function whisper(file) {
  return new Promise((resolve, reject) => {
    // Only speech is heard (VAD), with no fallback or carried-over context: on music and game noise Whisper
    // otherwise decodes the same stretch again and again.
    const vad = ["--vad", "-vm", join(homedir(), "plan-video-clip-bench", "models", "ggml-silero-v5.1.2.bin"), "-mc", "0"];
    const args = ["-m", flags.model ?? WHISPER_MODEL, "-f", file, "-oj", "-of", file, "-ml", "1", "-sow", "-l", "auto", "-np", "-fa", "-nf", "-bs", "1", "-bo", "1", "-t", "8", ...vad];
    const child = spawn("whisper-cli", args, { stdio: ["ignore", "ignore", "pipe"], timeout: 180_000 });
    let stderr = "";
    child.stderr.on("data", (data) => (stderr = (stderr + data).slice(-500)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`whisper-cli: ${stderr.trim().split("\n").at(-1)}`))));
  });
}

/**
 * Whole broadcasts heard by Whisper on this machine, free, for research: what the finder could do if it had
 * heard everything. Kept as [text, start, end] on the broadcast's timeline.
 */
async function hearWhole() {
  let heardNow = 0;
  const dir = await mkdtemp(join(tmpdir(), "clip-bench-whisper-"));
  try {
    for (const entry of await readJson(path("set.json"), [])) {
      const out = path("whisper", `${entry.vod}.json`);
      const signals = await readJson(path("signals", `${entry.vod}.json`));
      if (existsSync(out) || !signals) continue;
      if (flags.limit && heardNow >= Number(flags.limit)) break;
      heardNow += 1;
      const started = Date.now();
      const source = await openSource({ source: "twitch", vod: entry.vod }, { env: {}, dir });
      const audio = await source.audio();
      // Kept after every chunk, so a stopped run picks up where it was.
      const partial = path("whisper", `${entry.vod}.partial.json`);
      const { words, done } = await readJson(partial, { words: [], done: 0 });
      for (let at = done; at < signals.seconds; at += WHISPER_CHUNK) {
        const end = Math.min(signals.seconds, at + WHISPER_CHUNK);
        if (signals.loud.slice(at, end).every((value) => value === null)) continue;
        const from = Math.max(0, at - 2);
        const wav = await speechWav(audio, from, Math.min(signals.seconds, end + 2), {});
        if (!wav) continue;
        const file = join(dir, "chunk.wav");
        await writeFile(file, wav);
        const ok = await whisper(file).then(() => true, (error) => (console.log(`    ${entry.login} ${at}s: skipped, ${error.message}`), false));
        const heard = ok ? (JSON.parse(await readFile(`${file}.json`, "utf8")).transcription ?? []) : [];
        for (const segment of heard) {
          const text = segment.text.trim();
          const start = from + segment.offsets.from / 1000;
          if (text && start >= at && start < end) words.push([text, +start.toFixed(2), +(from + segment.offsets.to / 1000).toFixed(2)]);
        }
        await Promise.all([rm(file, { force: true }), rm(`${file}.json`, { force: true })]);
        await writeJson(partial, { words, done: end });
      }
      await writeJson(out, { words });
      await rm(partial, { force: true });
      console.log(`  ${entry.login} ${entry.vod}: ${words.length} words, ${Math.round((Date.now() - started) / 60000)} min`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function refreshClips() {
  for (const entry of await readJson(path("set.json"), [])) {
    const file = path("signals", `${entry.vod}.json`);
    const signals = await readJson(file);
    if (!signals) continue;
    const clips = await findViewerClips(entry.vod);
    if (!clips.length) continue;
    console.log(`  ${entry.login}: ${signals.clips.length} → ${clips.length} viewer clips`);
    await writeJson(file, { ...signals, clips });
  }
}

async function measured() {
  const set = await readJson(path(flags.set), []);
  const out = [];
  for (const entry of set) {
    const signals = await readJson(path("signals", `${entry.vod}.json`));
    if (signals) out.push({ entry, signals, truth: viewerMoments(signals.clips).slice(0, TRUTH), all: viewerMoments(signals.clips) });
  }
  if (!out.length) throw new Error(`Nothing measured yet in ${DIR}. Run "pick" first.`);
  return out;
}

/** The windows a scan would transcribe, as handler.mjs picks them, with viewers' clips hidden. */
function candidates({ seconds, messages, loud }, mutedLoud) {
  const muted = mutedLoud.map((value) => value === null);
  const mostlyMuted = (window) => muted.slice(window.start, window.end).filter(Boolean).length > (window.end - window.start) / 2;
  const hot = pickWindows(rankedWindows({ seconds, messages, loud }), { seconds, count: SCAN_WINDOWS, muted: mostlyMuted });
  const asked = markedWindows(findTyped(messages), seconds);
  const found = hot.filter((window) => !asked.some((other) => other.start < window.end && window.start < other.end)).slice(0, Math.max(0, SCAN_WINDOWS - asked.length));
  return { all: [...asked, ...found], top: found.slice(0, TOP) };
}

async function signalsReport() {
  const rows = await measured();
  const totals = {};
  const add = (group, name, value) => {
    totals[group] ??= {};
    totals[group][name] = (totals[group][name] ?? 0) + value;
  };
  console.log(`Top ${TRUTH} viewer moments per broadcast found in the ${SCAN_WINDOWS} windows a scan transcribes (and its top ${TOP}); viewers' clips hidden.\n`);
  console.log(`${pad("channel", 18)}${pad("size", 7)}${pad("hours", 6)}${pad("chat/min", 9)}${pad("moments", 8)}${pad("found", 7)}${pad("top 10", 7)}${pad("random", 7)}`);
  for (const { entry, signals, truth } of rows) {
    const { all, top } = candidates(signals, signals.loud);
    const found = truth.filter((moment) => all.some((window) => covers(window, moment))).length;
    const inTop = truth.filter((moment) => top.some((window) => covers(window, moment))).length;
    const cover = coverage(all, signals.seconds);
    for (const group of [entry.size, "all"]) {
      add(group, "truth", truth.length);
      add(group, "found", found);
      add(group, "top", inTop);
      add(group, "random", cover * truth.length);
    }
    const perMinute = Math.round(signals.messages.length / (signals.seconds / 60));
    console.log(`${pad(entry.login, 18)}${pad(entry.size, 7)}${pad((signals.seconds / 3600).toFixed(1), 6)}${pad(perMinute, 9)}${pad(truth.length, 8)}${pad(pct(found, truth.length), 7)}${pad(pct(inTop, truth.length), 7)}${pad(pct(cover * truth.length, truth.length), 7)}`);
  }
  console.log("");
  for (const [group, t] of Object.entries(totals)) console.log(`${pad(group, 7)} ${t.truth} moments · found ${pct(t.found, t.truth)} (top 10 windows ${pct(t.top, t.truth)}) · random windows ${pct(t.random, t.truth)}`);
}

/** Seconds of speech ElevenLabs hears per request, a little either side of a gap so no word is cut in half. */
const GAP_PAD = 1;
const RATE = 16000;

/**
 * What was heard of each broadcast, on its timeline: `{ spans: [[start, end]], words }`. A window only pays for
 * the seconds no earlier window covered.
 */
async function heardOf(vod) {
  return readJson(path("timeline", `${vod}.json`), { spans: [], words: [] });
}

function addHeard(heard, start, end, words) {
  heard.words = [...heard.words.filter((word) => word.start < start || word.start >= end), ...words].sort((a, b) => a.start - b.start);
  heard.spans = joinSpans([...heard.spans, [start, end]]);
}

/** The slice [from, to) of the broadcast out of a WAV that starts at `at`. */
function sliceWav(wav, at, from, to) {
  const samples = new Int16Array(wav.buffer, wav.byteOffset + 44, (wav.length - 44) >> 1);
  const a = Math.max(0, Math.round((from - at) * RATE));
  const b = Math.min(samples.length, Math.round((to - at) * RATE));
  return b > a ? benchWav(samples.subarray(a, b), RATE) : null;
}

/**
 * A fetch that answers the transcribe and moments services itself, straight from ElevenLabs and Anthropic.
 * Transcripts are kept by broadcast time and model answers by request, so a run only pays for what's new;
 * past `budget` seconds of new speech the run stops.
 */
function benchFetch(key, spent, budget) {
  const anthropic = clientFor(key.anthropic);
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const scribe = async (wav) => {
    const seconds = (wav.length - 44) / 2 / RATE;
    if (spent.audio + seconds > budget) throw new Stop(`Stopped before going over the --budget of ${(budget / 3600).toFixed(2)} h of transcription.`);
    const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST",
      headers: { "xi-api-key": key.elevenLabs },
      body: scribeForm(new Blob([wav], { type: "audio/wav" })),
      signal: AbortSignal.timeout(300_000),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) throw new Stop(`ElevenLabs answered ${res.status}: ${JSON.stringify(payload?.detail ?? payload).slice(0, 200)}`);
    spent.audio += seconds;
    return toTranscript(payload).flatMap((segment) => segment.words);
  };
  return async (url, init) => {
    if (url === "bench://transcribe") {
      const wav = Buffer.from(init.body);
      const where = wavPlaces.get(sha(wav));
      if (!where) throw new Error("a stretch was heard that the bench didn't cut");
      const { vod, from, to } = where;
      if (flags.words === "local") {
        const file = path("local", `${sha(wav)}.json`);
        let words = await readJson(file);
        if (!words) {
          const dir = await mkdtemp(join(tmpdir(), "clip-bench-local-"));
          try {
            const chunk = join(dir, "chunk.wav");
            await writeFile(chunk, wav);
            await whisper(chunk);
            const heard = JSON.parse(await readFile(`${chunk}.json`, "utf8")).transcription ?? [];
            words = heard.flatMap((segment) => (segment.text.trim() ? [{ text: segment.text.trim(), start: +(segment.offsets.from / 1000).toFixed(3), end: +(segment.offsets.to / 1000).toFixed(3) }] : []));
          } finally {
            await rm(dir, { recursive: true, force: true });
          }
          await writeJson(file, words);
        }
        return reply([{ text: words.map((word) => word.text).join(" "), words }]);
      }
      if (flags.words === "deepinfra") {
        const file = path("deepinfra-words", `${sha(wav)}.json`);
        let heard = await readJson(file);
        if (!heard) {
          try {
            heard = { vod, from, to, words: await deepinfraWords(wav, key.deepinfra) };
          } catch (error) {
            if (!(error instanceof Stop)) throw error;
            spent.stopped ??= error.message;
            return reply({ error: error.message }, 402);
          }
          spent.audio += (wav.length - 44) / 2 / RATE;
          await writeJson(file, heard);
        }
        return reply([{ text: heard.words.map((word) => word.text).join(" "), words: heard.words }]);
      }
      if (flags.words === "whisper") {
        const whole = await readJson(path("whisper", `${vod}.json`));
        if (!whole) return reply({ error: "no Whisper transcript of this broadcast yet: run hear" }, 502);
        const words = whole.words.filter(([, start]) => start >= from && start < to).map(([text, start, end]) => ({ text, start: +(start - from).toFixed(3), end: +(end - from).toFixed(3) }));
        return reply([{ text: words.map((word) => word.text).join(" "), words }]);
      }
      const heard = await heardOf(vod);
      const legacy = await readJson(path("heard", `${sha(wav)}.json`));
      if (legacy) addHeard(heard, from, to, legacy.flatMap((segment) => segment.words).map((word) => ({ ...word, start: word.start + from, end: word.end + from })));
      else {
        try {
          for (const gap of unheard({ start: from, end: to }, heard.spans)) {
            const a = Math.max(from, gap.start - GAP_PAD);
            const piece = sliceWav(wav, from, a, Math.min(to, gap.end + GAP_PAD));
            const words = piece ? (await scribe(piece)).map((word) => ({ ...word, start: word.start + a, end: word.end + a })) : [];
            addHeard(heard, gap.start, gap.end, words.filter((word) => word.start >= gap.start && word.start < gap.end));
            await writeJson(path("timeline", `${vod}.json`), heard);
          }
        } catch (error) {
          if (!(error instanceof Stop)) throw error;
          // The scan reads 402 as a spent allowance and stops listening; the run then throws this scan away.
          spent.stopped ??= error.message;
          return reply({ error: error.message }, 402);
        }
      }
      await writeJson(path("timeline", `${vod}.json`), heard);
      const words = heard.words.filter((word) => word.start >= from && word.start < to).map((word) => ({ ...word, start: +(word.start - from).toFixed(3), end: +(word.end - from).toFixed(3) }));
      return reply([{ text: words.map((word) => word.text).join(" "), words }]);
    }
    if (url === "bench://moments") {
      const request = readRequest(JSON.parse(init.body));
      const ask = async (message) => {
        const file = path("picked", `${sha(JSON.stringify(message))}.json`);
        let answer = await readJson(file);
        if (!answer) {
          // Haiku's prices per token; a run on Opus (--agent) is held back far sooner than it should be.
          if ((spent.input * 0.1 + spent.output * 0.5) / 1e6 >= Number(flags.dollars)) {
            spent.stopped ??= `Stopped at the --dollars cap of $${flags.dollars}.`;
            throw new Stop(spent.stopped);
          }
          answer = await anthropic.beta.messages.create(message);
          spent.input += answer.usage?.input_tokens ?? 0;
          spent.output += answer.usage?.output_tokens ?? 0;
          await writeJson(file, answer);
        }
        return answer;
      };
      const { answer, failed } = await pickMoments(request, (message) => ask(withAgent(message)));
      if (!answer) throw failed;
      return reply(answer);
    }
    return fetch(url, init);
  };
}

/** The moments request on another model (`--agent claude-opus-5-5`), to compare. */
const withAgent = (message) => (flags.agent ? { ...message, model: flags.agent } : message);

class Stop extends Error {}

/** Which broadcast and stretch each WAV the scan cut holds, by its bytes. */
const wavPlaces = new Map();

/** How much new speech a full run would send to ElevenLabs: the windows' seconds no transcript covers yet. */
async function unheardSeconds(rows) {
  let total = 0;
  for (const { entry, signals } of rows) {
    const heard = await heardOf(entry.vod);
    for (const window of candidates(signals, signals.loud).all) total += unheard(window, heard.spans).reduce((sum, gap) => sum + gap.end - gap.start + 2 * GAP_PAD, 0);
  }
  return total;
}

async function fullReport() {
  const key = keys();
  if (!key.anthropic || !key.elevenLabs) throw new Error(`ANTHROPIC_API_KEY and ELEVENLABS_API_KEY are needed, in the environment or ${flags.env}.`);
  if (flags.words === "deepinfra" && !key.deepinfra) throw new Error(`DEEPINFRA_API_KEY is needed for --words deepinfra, in the environment or ${flags.env}.`);
  const only = flags.vods?.split(",");
  const rows = (await measured()).filter(({ entry }) => !only || only.includes(entry.vod)).slice(0, flags.limit ? Number(flags.limit) : undefined);
  const spent = { audio: 0, input: 0, output: 0 };
  const budget = Number(flags.budget) * 3600;
  if (flags.words === "whisper") rows.splice(0, rows.length, ...rows.filter(({ entry }) => existsSync(path("whisper", `${entry.vod}.json`))));
  const fresh = flags.words === "elevenlabs" ? await unheardSeconds(rows) : 0;
  console.log(`About ${(fresh / 3600).toFixed(2)} h of speech no transcript covers yet (the --budget is ${flags.budget} h).`);
  if (flags.dry) return;
  const fetchImpl = benchFetch(key, spent, budget);
  const env = { transcribeUrl: "bench://transcribe", agentUrl: "bench://moments", ffmpeg: "ffmpeg", tmpDir: tmpdir() };
  const totals = { truth: 0, candidates: 0, top10: 0, top30: 0, agree: 0, picked: 0, hitScores: [], missScores: [] };
  const examples = [];

  for (const { entry, signals, truth, all } of rows) {
    const file = path("results", flags.tag, `${entry.vod}.json`);
    let result = flags.again ? null : await readJson(file);
    if (!result) {
      process.stdout.write(`scanning ${entry.login} ${entry.vod}…`);
      const open = async (link, options) => ({ ...(await openSource(link, options)), chat: async () => signals.messages, clips: async () => (flags.viewers ? signals.clips : []) });
      const sound = {
        measureLoudness: async () => signals.loud,
        usualLoudness: async () => signals.loud.filter((value) => value !== null).sort((x, y) => x - y)[signals.loud.filter((value) => value !== null).length >> 1] ?? null,
        speechWav: async (audio, from, to, options) => {
          const wav = await speechWav(audio, from, to, options);
          if (wav) wavPlaces.set(sha(wav), { vod: entry.vod, from, to });
          return wav;
        },
      };
      try {
        result = await scan({ source: "twitch", vod: entry.vod }, { req: { headers: {} }, user: { token: "" }, env, say: () => {}, language: "en", fetchImpl, sound, open });
      } catch (error) {
        if (spent.stopped) break;
        console.log(` skipped: ${error.message}`);
        continue;
      }
      if (spent.stopped) break;
      result = { moments: result.moments.map(({ words, ...moment }) => moment), note: result.note };
      await writeJson(file, result);
      console.log(` ${result.moments.length} moments`);
    }
    const moments = result.moments;
    const { all: windows } = candidates(signals, signals.loud);
    const foundBy = (list) => truth.filter((moment) => list.some((clip) => matches(clip, moment))).length;
    totals.truth += truth.length;
    totals.candidates += truth.filter((moment) => windows.some((window) => covers(window, moment))).length;
    totals.top10 += foundBy(moments.slice(0, 10));
    totals.top30 += foundBy(moments.slice(0, 30));
    for (const [index, moment] of moments.entries()) {
      const viewers = all.find((clip) => matches(moment, clip));
      (viewers ? totals.hitScores : totals.missScores).push(moment.score);
      if (index < 10) {
        totals.picked += 1;
        if (viewers) totals.agree += 1;
      }
    }
    examples.push({ entry, moments, truth });
  }

  if (spent.stopped) console.log(`\n${spent.stopped} The rest of the run wasn't scanned; what was heard is kept for next time.`);
  console.log(`\nTop ${TRUTH} viewer moments per broadcast, ${totals.truth} in all, viewers' clips ${flags.viewers ? "shown" : "hidden"}:`);
  console.log(`  in the windows transcribed   ${pct(totals.candidates, totals.truth)}`);
  console.log(`  in our top 10 clips          ${pct(totals.top10, totals.truth)}`);
  console.log(`  in our top 30 clips          ${pct(totals.top30, totals.truth)}`);
  console.log(`Our top 10 clips that viewers also clipped: ${pct(totals.agree, totals.picked)} (${totals.agree} of ${totals.picked})`);
  const area = auc(totals.hitScores, totals.missScores);
  console.log(`Virality score: a clip viewers also clipped outscores one they didn't ${area === null ? "–" : `${Math.round(area * 100)}% of the time`} (50% = the score tells nothing).`);
  const mean = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : "–");
  console.log(`  average score: ${mean(totals.hitScores)} when viewers clipped it too, ${mean(totals.missScores)} when not.`);
  if (spent.audio || spent.input) console.log(`\nThis run paid for ${(spent.audio / 3600).toFixed(2)} h of transcription and ${spent.input} input + ${spent.output} output tokens of ${flags.agent ?? MODEL}.`);

  const lines = [];
  for (const { entry, moments, truth } of examples) {
    lines.push(`## ${entry.login} · ${entry.size} · ${entry.vod} · ${entry.title}`, "", "Our top 10:");
    for (const moment of moments.slice(0, 10)) {
      const hit = truth.find((clip) => matches(moment, clip));
      lines.push(`- ${moment.score} ${hit ? "✓" : "·"} [${clock(moment.start)}–${clock(moment.end)}] ${moment.title} — ${moment.reason}`);
    }
    lines.push("", "Viewers' top moments:");
    for (const clip of truth) {
      const ours = moments.findIndex((moment) => matches(moment, clip));
      lines.push(`- ${clip.views} views ${ours === -1 ? "missed" : `#${ours + 1}`} [${clock(clip.start)}–${clock(clip.end)}] ${clip.title}`);
    }
    lines.push("");
  }
  await writeFile(path(`full-report-${flags.tag}.md`), lines.join("\n"));
  console.log(`\nClip by clip: ${path(`full-report-${flags.tag}.md`)}`);
}

const clock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const command = positionals[0];
if (command === "pick") await pick();
else if (command === "clips") await refreshClips();
else if (command === "hear") await hearWhole();
else if (command === "signals") await signalsReport();
else if (command === "full") await fullReport();
else console.log("Use: node services/clips/bench.mjs pick | clips | signals | full   (see the top of the file)");
