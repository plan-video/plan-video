import { test } from "node:test";
import assert from "node:assert/strict";

import { parsePieces, pickVideo } from "./hls.mjs";
import { findPlaylists, findVideo, findViewerClips, parseStoryboard, parseTwitchLink, readChat, twitchChannel, twitchChatStretch } from "./twitch.mjs";

test("links to a broadcast or a channel are read, anything else isn't", () => {
  assert.deepEqual(parseTwitchLink("https://www.twitch.tv/videos/2940471411?t=1h2m3s"), { vod: "2940471411" });
  assert.deepEqual(parseTwitchLink("m.twitch.tv/videos/2940471411"), { vod: "2940471411" });
  assert.deepEqual(parseTwitchLink("twitch.tv/lirik/v/2940471411"), { vod: "2940471411" });
  assert.deepEqual(parseTwitchLink("https://www.twitch.tv/lirik/video/2940471411"), { vod: "2940471411" });
  assert.deepEqual(parseTwitchLink("https://twitch.tv/Lirik"), { channel: "lirik" });
  assert.deepEqual(parseTwitchLink("https://twitch.tv/lirik/videos?filter=archives"), { channel: "lirik" });
  assert.equal(parseTwitchLink("https://twitch.tv/directory"), null);
  assert.equal(parseTwitchLink("https://clips.twitch.tv/SomeClip"), null);
  assert.equal(parseTwitchLink("https://evil.example/twitch.tv/videos/2940471411"), null);
  assert.equal(parseTwitchLink("https://twitch.tv.evil.example/videos/2940471411"), null);
});

test("a broadcast id that isn't one is refused before anything is fetched", async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(String(url));
    return new Response("{}");
  };
  for (const vod of ["1/../../evil", "@evil.test", "", "12.5"]) await assert.rejects(findPlaylists(vod, fetchImpl), { status: 400 });
  assert.deepEqual(asked, []);
});

test("a broadcast's poster is Twitch's large thumbnail, and none while Twitch is still making it", async () => {
  const answer = (thumb) => async () => Response.json({ data: { video: { id: "2940471411", title: "ranked", lengthSeconds: 7200, owner: { login: "lirik" }, previewThumbnailURL: thumb } } });
  const sharp = "https://static-cdn.jtvnw.net/cf_vods/abc/lirik_1//thumb/thumb0-1280x720.jpg";
  assert.equal((await findVideo({ vod: "2940471411" }, answer(sharp))).poster, sharp);
  assert.equal((await findVideo({ vod: "2940471411" }, answer("https://vod-secure.twitch.tv/_404/404_processing_1280x720.png"))).poster, null);
  assert.equal((await findVideo({ vod: "2940471411" }, answer(undefined))).poster, null);
});

test("pieces keep their place in the broadcast, and muted ones are marked", () => {
  const text = ["#EXTM3U", '#EXT-X-MAP:URI="init-0.mp4"', "#EXTINF:10.000,", "0.mp4", "#EXTINF:10.000,", "1-muted.mp4", "#EXTINF:10.000,", "2-unmuted.mp4", "#EXTINF:4.500,", "3.mp4", "#EXT-X-ENDLIST"].join("\n");
  const { init, pieces, seconds } = parsePieces(text, "https://cdn.test/abc/audio_only/index-muted-X.m3u8");
  assert.equal(init, "https://cdn.test/abc/audio_only/init-0.mp4");
  assert.deepEqual(pieces.map((piece) => [piece.start, piece.muted]), [[0, false], [10, true], [20, false], [30, false]]);
  assert.equal(pieces[1].url, "https://cdn.test/abc/audio_only/1-muted.mp4");
  assert.equal(seconds, 34.5);
});

test("the storyboard is the sharper set, with its sheets' full addresses", () => {
  const info = "https://cdn.test/abc/storyboards/1-info.json";
  const board = parseStoryboard(
    [
      { quality: "low", width: 160, height: 90, cols: 5, rows: 40, interval: 16, count: 200, images: ["1-low-0.jpg"] },
      { quality: "high", width: 220, height: 124, cols: 5, rows: 10, interval: 16, count: 200, images: ["1-high-0.jpg", "1-high-1.jpg"] },
    ],
    info,
  );
  assert.deepEqual(board, { images: ["https://cdn.test/abc/storyboards/1-high-0.jpg", "https://cdn.test/abc/storyboards/1-high-1.jpg"], width: 220, height: 124, cols: 5, rows: 10, interval: 16, count: 200 });
  assert.equal(parseStoryboard([{ quality: "high", images: [] }], info), null);
  assert.equal(parseStoryboard(null, info), null);
});

test("the picture is the sharpest up to 1080 lines", () => {
  const lists = [{ name: "chunked", height: 1440, url: "a" }, { name: "1080p60", height: 1080, url: "b" }, { name: "720p60", height: 720, url: "c" }, { name: "audio_only", height: 0, url: "d" }];
  assert.equal(pickVideo(lists).name, "1080p60");
  assert.equal(pickVideo([lists[0], lists[3]]).name, "chunked");
  assert.equal(pickVideo(lists, 480).name, "720p60");
  assert.equal(pickVideo([...lists, { name: "480p30", height: 480, url: "e" }], 480).name, "480p30");
});

/** A fake chat: `messages` by second; Twitch's page is the ~50 messages from a bit before the offset. */
function fakeChat(messages, { emptyFirst = new Set() } = {}) {
  const asked = [];
  const fetchImpl = async (_url, init) => {
    const offset = JSON.parse(init.body)[0].variables.contentOffsetSeconds;
    asked.push(offset);
    if (emptyFirst.delete(offset)) return Response.json([{ data: { video: { comments: { edges: [] } } } }]);
    const from = messages.findIndex((message) => message.t >= offset - 2);
    const page = from === -1 ? [] : messages.slice(from, from + 50);
    return Response.json([{ data: { video: { comments: { edges: page.map((message) => ({ node: { id: message.id, commenter: { displayName: message.name }, contentOffsetSeconds: message.t, message: { fragments: message.emote ? [{ text: message.text.replace(message.emote, "") }, { text: message.emote, emote: { emoteID: "25" } }] : [{ text: message.text }], userColor: message.color, userBadges: (message.badges ?? []).map((setID) => ({ setID })) } } })) } } } }]);
  };
  return { fetchImpl, asked };
}

test("chat is read whole by time, and an empty page from a busy Twitch is asked again", async () => {
  const messages = Array.from({ length: 900 }, (_, i) => ({ id: `m${i}`, t: Math.floor(i / 3), text: i % 7 ? "hi" : "KEKW" }));
  const { fetchImpl, asked } = fakeChat(messages, { emptyFirst: new Set([0, 150]) });
  const pauses = [];
  const shares = [];
  const read = await readChat("1", 300, { parts: 2, fetchImpl, pause: async (ms) => pauses.push(ms), onShare: (share) => shares.push(share) });
  assert.equal(read.length, 900);
  // How much is read climbs to all of it, for the page's time left.
  assert.ok(shares.every((share, i) => i === 0 || shares[i - 1] <= share));
  assert.equal(shares.at(-1), 1);
  assert.ok(read.every((message, i) => i === 0 || read[i - 1].t <= message.t));
  assert.deepEqual(pauses, [500, 500]);
  assert.ok(asked.length < 60, `${asked.length} requests`);
});

test("a busy chat is read in samples that still weigh what chat said, in about the pages allowed", async () => {
  const messages = Array.from({ length: 60_000 }, (_, i) => ({ id: `m${i}`, t: Math.floor(i / 20), text: "hi" }));
  const { fetchImpl, asked } = fakeChat(messages);
  const read = await readChat("1", 3000, { parts: 4, pages: 100, fetchImpl, pause: async () => {} });
  assert.ok(asked.length <= 104, `${asked.length} requests`);
  const weighed = read.reduce((sum, message) => sum + (message.weight ?? 1), 0);
  assert.ok(Math.abs(weighed / messages.length - 1) < 0.1, `weighs ${weighed} of ${messages.length}`);
  assert.ok(read.at(-1).t > 2900, "reads to the end");
});

test("a clip's stretch of a busy chat is read whole, with who wrote each message", async () => {
  const messages = Array.from({ length: 3000 }, (_, i) => ({ id: `m${i}`, t: Math.floor(i / 10), text: `hi ${i} Kappa`, emote: "Kappa", name: `viewer${i}`, color: "#1E90FF", badges: ["subscriber"] }));
  const { fetchImpl } = fakeChat(messages);
  const read = await twitchChatStretch("1", 100, 160, { fetchImpl, pause: async () => {} });
  assert.equal(read.length, 600);
  assert.ok(read.every((message) => message.t >= 100 && message.t < 160 && !message.weight));
  assert.deepEqual(read[0], { t: 100, text: "hi 1000 Kappa", emotes: { Kappa: "https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/3.0" }, name: "viewer1000", color: "#1E90FF", badges: ["subscriber"] });
});

test("stopping a scan stops reading its chat", async () => {
  const messages = Array.from({ length: 6000 }, (_, i) => ({ id: `m${i}`, t: i, text: "hi" }));
  const { fetchImpl, asked } = fakeChat(messages);
  const stop = new AbortController();
  const stopping = async (url, init) => {
    if (asked.length === 3) stop.abort();
    return fetchImpl(url, init);
  };
  await readChat("1", 6000, { parts: 1, fetchImpl: stopping, signal: stop.signal });
  assert.equal(asked.length, 4);
});

test("every scan's chat shares a few requests at a time, so a busy server doesn't trip Twitch into empty pages", async () => {
  const messages = Array.from({ length: 600 }, (_, i) => ({ id: `m${i}`, t: i, text: "hi" }));
  const { fetchImpl } = fakeChat(messages);
  let open = 0;
  let most = 0;
  const counted = async (url, init) => {
    open += 1;
    most = Math.max(most, open);
    await Promise.resolve();
    try {
      return await fetchImpl(url, init);
    } finally {
      open -= 1;
    }
  };
  const [a, b] = await Promise.all([readChat("1", 600, { parts: 4, fetchImpl: counted }), readChat("2", 600, { parts: 4, fetchImpl: counted })]);
  assert.equal(a.length + b.length, 1200);
  assert.equal(most, 4);
});

test("a scan places viewers' clips where they were clipped: Twitch's offset is where a clip ends", async () => {
  // hiroaims' "ace win": 38 s ending at 3:44:22, so the ace starts at 3:43:44, not after the round.
  const node = { slug: "GorgeousBoxyPieLeeroyJenkins-cQR8yOoRBkx-gkK7", title: "ace win", viewCount: 122, durationSeconds: 38, videoOffsetSeconds: 13_462 };
  const fetchImpl = async (_url, init) => {
    const { query } = JSON.parse(init.body);
    if (query.includes("owner")) return Response.json({ data: { video: { owner: { clips: { edges: [] } } } } });
    return Response.json({ data: { video: { clips: { edges: [{ node }] } } } });
  };
  assert.deepEqual(await findViewerClips("2929683969", fetchImpl), [{ start: 13_424, duration: 38, views: 122, title: "ace win" }]);
});

test("a channel whose clips Twitch leaves out is asked again, never shown as having none", async () => {
  const clip = { slug: "GorgeousBoxyPieLeeroyJenkins-cQR8yOoRBkx-gkK7", title: "ace win", viewCount: 123, durationSeconds: 38, createdAt: "2026-11-15T19:33:21Z", thumbnailURL: null, game: null };
  const user = (clips) => ({ login: "hiroaims", displayName: "hiroaims", profileImageURL: null, videos: { edges: [] }, clips });
  const failed = { data: { user: user(null) }, errors: [{ message: "service timeout", path: ["user", "clips"] }] };
  const answers = (...bodies) => {
    let asked = 0;
    return async () => Response.json(bodies[Math.min(asked++, bodies.length - 1)]);
  };
  const listing = await twitchChannel("hiroaims", answers(failed, { data: { user: user({ edges: [{ node: clip }] }) } }));
  assert.deepEqual(listing.clips.map((entry) => entry.id), [`twclip:${clip.slug}`]);
  await assert.rejects(twitchChannel("hiroaims", answers(failed)), { status: 502 });
});
