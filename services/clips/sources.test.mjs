import { test } from "node:test";
import assert from "node:assert/strict";

import { chatText, findKickClips, findKickVideo, kickChannel, kickChatStretch, kickStreamClips, readKickChat } from "./kick.mjs";
import { chatEntry, parseChannel, parseLink, sourceOfId, writeStretch } from "./sources.mjs";
import { twitchChannel, twitchStreamClips } from "./twitch.mjs";
import { afterCheck, chatMessages, downloadShare, heatmapClips, refusal, youtubeChat, youtubeRenditions, youtubeStoryboard } from "./youtube.mjs";

const UUID = "db689b68-5d13-4eb7-8851-779ff19115ee";

test("a link is read for the platform it's on, and a broadcast's id says which one it was", () => {
  assert.deepEqual(parseLink(`https://kick.com/AdinRoss/videos/${UUID}`), { source: "kick", channel: "adinross", vod: UUID });
  // Kick's old page for a broadcast, without its channel, is gone.
  assert.equal(parseLink(`kick.com/video/${UUID}`), null);
  assert.deepEqual(parseLink("https://kick.com/xQc"), { source: "kick", channel: "xqc" });
  assert.deepEqual(parseLink("https://www.youtube.com/watch?v=NIPrakjLo-U&t=40s"), { source: "youtube", vod: "NIPrakjLo-U" });
  assert.deepEqual(parseLink("https://youtu.be/NIPrakjLo-U"), { source: "youtube", vod: "NIPrakjLo-U" });
  assert.deepEqual(parseLink("youtube.com/live/NIPrakjLo-U"), { source: "youtube", vod: "NIPrakjLo-U" });
  assert.deepEqual(parseLink("https://www.youtube.com/@ludwig/streams"), { source: "youtube", channel: "@ludwig" });
  assert.deepEqual(parseLink("https://www.twitch.tv/videos/2940471411"), { source: "twitch", vod: "2940471411" });
  assert.equal(parseLink("https://example.com/videos/2940471411"), null);
  assert.equal(parseLink("https://kick.com.evil.example/xqc"), null);

  assert.deepEqual(sourceOfId("2940471411"), { source: "twitch", vod: "2940471411" });
  assert.deepEqual(sourceOfId(`kick:adin-ross-${UUID}`), { source: "kick", channel: "adin-ross", vod: UUID });
  assert.equal(sourceOfId(`kick:${UUID}`), null);
  assert.deepEqual(sourceOfId("yt:NIPrakjLo-U"), { source: "youtube", vod: "NIPrakjLo-U" });
  assert.equal(sourceOfId("yt:../../etc"), null);
  assert.equal(sourceOfId("kick:nope"), null);

  assert.deepEqual(sourceOfId("twclip:PlainDiligentOstrichPartyTime-PnISl-0Z9sTNCexW"), { source: "twitch", clip: "PlainDiligentOstrichPartyTime-PnISl-0Z9sTNCexW" });
  assert.deepEqual(sourceOfId("kickclip:clip_01M7QZ864DK0K76T3Q16X01S9B"), { source: "kick", clip: "clip_01M7QZ864DK0K76T3Q16X01S9B" });
  assert.equal(sourceOfId("twclip:../../etc/passwd"), null);
  assert.equal(sourceOfId("kickclip:clip_x"), null);
});

test("a channel is read from its link on any platform, or its name on the one picked", () => {
  assert.deepEqual(parseChannel("youtube", "https://www.twitch.tv/Lirik"), { source: "twitch", login: "lirik" });
  assert.deepEqual(parseChannel("twitch", "kick.com/xQc"), { source: "kick", login: "xqc" });
  assert.deepEqual(parseChannel("twitch", "https://www.youtube.com/@ludwig/streams"), { source: "youtube", login: "@ludwig" });
  assert.deepEqual(parseChannel("twitch", " Lirik "), { source: "twitch", login: "lirik" });
  assert.deepEqual(parseChannel("kick", "@adin-ross"), { source: "kick", login: "adin-ross" });
  assert.equal(parseChannel("kick", `kick.com/xqc/videos/${UUID}`), null);
  assert.deepEqual(parseChannel("youtube", "LinusTechTips"), { source: "youtube", login: "@LinusTechTips" });
  // A stream's link isn't a channel, and a name has to fit the platform it's for.
  assert.equal(parseChannel("twitch", "https://www.twitch.tv/videos/2940471411"), null);
  assert.equal(parseChannel("twitch", "two words"), null);
  assert.equal(parseChannel("twitch", "lirik/../../x"), null);
  assert.equal(parseChannel("constructor", "lirik"), null);
  assert.equal(parseChannel(null, "lirik"), null);
});

test("a Twitch channel lists its finished broadcasts and its clips as Stream Clipper opens them", async () => {
  const node = (id, status) => ({ id, title: `Stream ${id}`, lengthSeconds: 7200, createdAt: "2026-11-28T17:00:00Z", status, previewThumbnailURL: "https://static-cdn.jtvnw.net/cf_vods/a/thumb0-320x180.jpg", game: { name: "Valorant" } });
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: {
        user: {
          login: "lirik",
          displayName: "LIRIK",
          profileImageURL: "https://static-cdn.jtvnw.net/p-70x70.png",
          stream: { previewImageURL: "https://static-cdn.jtvnw.net/previews-ttv/live_user_lirik-320x180.jpg" },
          videos: { edges: [{ node: { ...node("300", "RECORDING"), previewThumbnailURL: "https://vod-secure.twitch.tv/_404/404_processing_320x180.png" } }, { node: node("200", "RECORDED") }] },
          clips: {
            edges: [
              { node: { slug: "FunnyClip-abc_1", title: "no way", viewCount: 900, durationSeconds: 37.4, createdAt: "2026-11-23T19:10:47Z", thumbnailURL: "https://static-cdn.jtvnw.net/x/thumb-0000000000-1920x1080.jpg", game: { name: "GTA" } } },
              { node: { slug: "../bad", title: "bad", viewCount: 1, durationSeconds: 10 } },
              { node: { slug: "NoLength", title: "zero", viewCount: 1, durationSeconds: 0 } },
            ],
          },
        },
      },
    }),
  });
  const listing = await twitchChannel("lirik", fetchImpl);
  assert.deepEqual(listing.channel, { source: "twitch", login: "lirik", name: "LIRIK", picture: "https://static-cdn.jtvnw.net/p-70x70.png" });
  assert.deepEqual(listing.streams.map((stream) => [stream.id, stream.live, stream.thumb]), [
    ["300", true, "https://static-cdn.jtvnw.net/previews-ttv/live_user_lirik-320x180.jpg"],
    ["200", undefined, "https://static-cdn.jtvnw.net/cf_vods/a/thumb0-320x180.jpg"],
  ], "a broadcast still going out can be clipped as far as it's got, with the live picture");
  assert.deepEqual(listing.clips, [
    { id: "twclip:FunnyClip-abc_1", source: "twitch", title: "no way", seconds: 37.4, views: 900, createdAt: "2026-11-23T19:10:47Z", game: "GTA", thumb: "https://static-cdn.jtvnw.net/x/thumb-0000000000-480x272.jpg", channel: "LIRIK", login: "lirik" },
  ]);

  const missing = async () => ({ ok: true, status: 200, json: async () => ({ data: { user: null } }) });
  await assert.rejects(twitchChannel("nobody", missing), { status: 404 });
});

test("a Twitch broadcast's viewer clips end where Twitch says, with the busiest found past its first 100", async () => {
  const clip = (slug, viewCount, end, video = "2929683969") => ({ slug, title: slug, viewCount, durationSeconds: 30, videoOffsetSeconds: end, createdAt: "2026-11-15T17:43:35Z", thumbnailURL: "https://static-cdn.jtvnw.net/x/thumb-0000000000-1920x1080.jpg", curator: { displayName: "lexi" }, video: { id: video } });
  const fetchImpl = async (url, init) => {
    const { query } = JSON.parse(init.body);
    if (!query.includes("owner")) return Response.json({ data: { video: { clips: { edges: [{ node: clip("Early-1", 10, 100) }, { node: clip("../bad", 999, 50) }] } } } });
    if (query.includes("LAST_DAY")) return new Response("busy", { status: 503 });
    return Response.json({ data: { video: { owner: { clips: { edges: [{ node: clip("Late-big", 6000, 20_000) }, { node: clip("Early-1", 10, 100) }, { node: clip("Other-stream", 9000, 500, "1") }] } } } } });
  };
  assert.deepEqual(await twitchStreamClips("2929683969", fetchImpl), [
    { id: "twclip:Late-big", title: "Late-big", start: 19_970, duration: 30, views: 6000, by: "lexi", createdAt: "2026-11-15T17:43:35Z", thumb: "https://static-cdn.jtvnw.net/x/thumb-0000000000-480x272.jpg" },
    { id: "twclip:Early-1", title: "Early-1", start: 70, duration: 30, views: 10, by: "lexi", createdAt: "2026-11-15T17:43:35Z", thumb: "https://static-cdn.jtvnw.net/x/thumb-0000000000-480x272.jpg" },
  ]);
  await assert.rejects(twitchStreamClips("1/../x", fetchImpl), { status: 400 });
});

test("a Kick channel lists its finished broadcasts and its clips, and leaves out what it can't open", async () => {
  const uuid = "01a247c3-f3d0-7b2c-91cd-21dc0a6251ff";
  const thumb = "https://web.kick.com/api/v1/videos/01a247c3-f3d0-7b2c-91cd-21dc0a6251ff/thumbnails/27040000.jpeg?cwt=x";
  const answers = {
    "/api/v2/channels/xqc": { id: 668, slug: "xqc", user: { username: "xQc", profile_pic: "https://files.kick.com/p.webp" } },
    "web.kick.com/api/v1/channels/668/videos": {
      data: [
        { is_live: true, title: "live now", duration: 0, id: "01a247c3-f3d0-7b2c-91cd-21dc0a6251f0" },
        { is_live: false, title: "yesterday", duration: 41_017, start_time: "2026-11-27T21:54:07Z", category: { name: "Just Chatting" }, recording_url: "", thumbnail: { src: thumb }, id: uuid.toUpperCase() },
        { is_live: false, title: "short", duration: 90, thumbnail: { src: "https://evil.example/t.jpeg" }, id: "01a247c3-f3d0-7b2c-91cd-21dc0a6251f1" },
      ],
    },
    "/api/v2/channels/xqc/clips": {
      clips: [
        { id: "clip_01M7QZ864DK0K76T3Q16X01S9B", title: "lmlml", duration: 30, views: 32322, created_at: "2026-11-18T18:38:41.637663Z", thumbnail_url: "https://clips.kick.com/t.webp", category: { name: "Just Chatting" } },
        { id: "clip_../../x", title: "bad", duration: 30 },
      ],
    },
  };
  const fetchImpl = kickAnswers(answers);
  const listing = await kickChannel("xqc", fetchImpl);
  assert.deepEqual(listing.channel, { source: "kick", login: "xqc", name: "xQc", picture: "https://files.kick.com/p.webp" });
  assert.deepEqual(listing.streams[0], {
    id: `kick:xqc-${uuid}`,
    source: "kick",
    title: "yesterday",
    seconds: 41017,
    createdAt: "2026-11-27T21:54:07.000Z",
    game: "Just Chatting",
    thumb,
  });
  assert.equal(listing.streams[1].thumb, null);
  assert.deepEqual(listing.clips.map((clip) => [clip.id, clip.channel, clip.login]), [["kickclip:clip_01M7QZ864DK0K76T3Q16X01S9B", "xQc", "xqc"]]);

  await assert.rejects(kickChannel("nobody", fetchImpl), { status: 404 });
});

/** Kick answering from `answers`, keyed by path on kick.com or by host and path elsewhere. */
function kickAnswers(answers) {
  return async (url) => {
    const { host, pathname } = new URL(url);
    const body = answers[host === "kick.com" ? pathname : `${host}${pathname}`];
    return body ? { ok: true, status: 200, json: async () => body } : { ok: false, status: 404, json: async () => null };
  };
}

test("a Kick broadcast is found under its channel, from its link or as the channel's latest", async () => {
  const uuid = "01a247c3-f3d0-7b2c-91cd-21dc0a6251ff";
  const master = "https://stream.kick.com/3c81249a5ce0/ivs/v1/196233775518/DsuAwCgUc9Bh/2026/12/5/19/52/u2mImHYI74Fp/media/hls/master.m3u8";
  const video = { id: uuid, is_live: false, title: "yesterday", duration: 54_080, start_time: "2026-12-05T19:52:34Z", recording_url: master, category: { name: "Just Chatting" }, channel: { id: 668, slug: "xqc", username: "xQc" } };
  const fetchImpl = kickAnswers({
    "/api/v2/channels/xqc": { id: 668, slug: "xqc", user: { username: "xQc" } },
    "web.kick.com/api/v1/channels/668/videos": { data: [{ id: "01a247c3-f3d0-7b2c-91cd-21dc0a6251f0", is_live: true }, { ...video, recording_url: "" }] },
    [`web.kick.com/api/v1/channels/668/videos/${uuid}`]: { data: video },
    "web.kick.com/api/v1/channels/668/videos/01a247c3-f3d0-7b2c-91cd-21dc0a6251f1": { data: { ...video, recording_url: "https://evil.example/media/hls/master.m3u8" } },
  });
  const found = await findKickVideo({ channel: "xqc", vod: uuid }, fetchImpl);
  assert.equal(found.id, `kick:xqc-${uuid}`);
  assert.equal(found.master, master);
  assert.equal(found.seconds, 54_080);
  assert.equal(found.channelId, 668);
  assert.equal(found.startedAt, Date.parse("2026-12-05T19:52:34Z"));
  assert.equal(found.poster, master.replace("hls/master.m3u8", "thumbnails/thumb5.jpg"));
  assert.deepEqual(sourceOfId(found.id), { source: "kick", channel: "xqc", vod: uuid });
  assert.equal((await findKickVideo({ channel: "xqc" }, fetchImpl)).id, found.id);
  await assert.rejects(findKickVideo({ channel: "xqc", vod: "01a247c3-f3d0-7b2c-91cd-21dc0a6251f1" }, fetchImpl), { status: 404 });
  await assert.rejects(findKickVideo({ channel: "nobody", vod: uuid }, fetchImpl), { status: 404 });
});

const started = Date.parse("2026-11-26T18:00:00Z");
const kickVideo = { channelId: 1, startedAt: started, seconds: 600, login: "adinross" };
const at = (seconds) => new Date(started + seconds * 1000).toISOString();

/** Kick's history: `perSecond` messages a second; a page is the 16 after the time asked; the first ask is refused as busy. */
function fakeKick(perSecond, { busyFirst = false } = {}) {
  const asked = [];
  let busy = busyFirst;
  const fetchImpl = async (url) => {
    if (busy) {
      busy = false;
      return { ok: false, status: 429, json: async () => null };
    }
    const from = (Date.parse(new URL(url).searchParams.get("start_time")) - started) / 1000;
    asked.push(from);
    const messages = Array.from({ length: 16 }, (_, i) => ({ id: `${from + i / perSecond}`, created_at: at(from + i / perSecond), content: i % 2 ? "[emote:1:KEKW]" : "hi", sender: { username: "kicker", identity: { color: "#75FD46", badges: [{ type: "moderator" }] } } }));
    return { ok: true, status: 200, json: async () => ({ data: { messages } }) };
  };
  return { fetchImpl, asked };
}

test("busy Kick chat is sampled, and each sample weighs for the stretch it stands for", async () => {
  const pauses = [];
  const busy = fakeKick(4, { busyFirst: true });
  const messages = await readKickChat(kickVideo, { fetchImpl: busy.fetchImpl, atOnce: 1, pause: async (ms) => pauses.push(ms) });
  assert.deepEqual(pauses, [1000]);
  assert.ok(busy.asked.length <= 31, `${busy.asked.length} pages`);
  // 16 messages over ~4 s stand for a 20 s stretch: 4 a second either way.
  const total = messages.reduce((sum, message) => sum + (message.weight ?? 1), 0);
  assert.ok(Math.abs(total / 600 - 4) < 0.6, `${(total / 600).toFixed(2)} a second`);
  assert.equal(messages[1].text, "KEKW");

  const quiet = fakeKick(0.1);
  const all = await readKickChat(kickVideo, { fetchImpl: quiet.fetchImpl, atOnce: 1, pause: async () => {} });
  assert.ok(all.every((message) => !message.weight), "a quiet chat is read whole");
});

test("a clip's stretch of a busy Kick chat is read whole, with who wrote each message", async () => {
  const busy = fakeKick(4);
  const read = await kickChatStretch(kickVideo, 100, 160, { fetchImpl: busy.fetchImpl, pause: async () => {} });
  assert.equal(read.length, 240);
  assert.ok(read.every((message, i) => message.t >= 100 && message.t < 160 && (i === 0 || read[i - 1].t < message.t)));
  assert.deepEqual(read[1], { t: 100.25, text: "KEKW", emotes: { KEKW: "/api/clips/emote?kick=1" }, name: "kicker", color: "#75FD46", badges: ["moderator"] });
});

test("chat for a clip keeps a real colour and only the badges the chat look can draw, by its names for them", () => {
  assert.deepEqual(chatEntry({ t: 1, text: " gg ", name: "Viewer", color: "#1e90ff", badges: ["premium", "partner", "qsmp2", "subscriber", "subscriber"] }), { t: 1, text: "gg", name: "Viewer", color: "#1E90FF", badges: ["prime", "verified", "subscriber"] });
  assert.deepEqual(chatEntry({ t: 1, text: "hi", color: "red" }), { t: 1, text: "hi", name: "", color: "", badges: [] });
  // Emote pictures only for words the message says, and only from the platforms' own servers or plan.video's Kick path.
  const emotes = { Kappa: "https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/3.0", KEKW: "/api/clips/emote?kick=1", gone: "/api/clips/emote?kick=2", evil: "https://evil.test/x.png", sneaky: "/api/clips/emote?kick=1&x=1" };
  assert.deepEqual(chatEntry({ t: 1, text: "Kappa KEKW evil sneaky", emotes }).emotes, { Kappa: emotes.Kappa, KEKW: emotes.KEKW });
  assert.equal("emotes" in chatEntry({ t: 1, text: "hi", emotes: {} }), false);
});

test("a Kick clip is placed by when it was made, when Kick doesn't say where it starts", async () => {
  const clips = {
    clips: [
      { livestream_id: 77, duration: 30, vod_starts_at: 0, created_at: at(330), views: 900, title: "no way" },
      { livestream_id: 77, duration: 20, vod_starts_at: 100, created_at: at(999), views: 10, title: "given" },
      { livestream_id: 12, duration: 30, created_at: at(200), views: 5000, title: "another stream" },
    ],
  };
  // Clips name their broadcast by the old list's number, found by when it started.
  const fetchImpl = kickAnswers({
    "/api/v2/channels/adinross/clips": clips,
    "/api/v2/channels/adinross/videos": [{ id: 12, start_time: "2026-11-25 18:00:00" }, { id: 77, start_time: "2026-11-26 18:00:00" }],
  });
  assert.deepEqual(await findKickClips(kickVideo, fetchImpl), [
    { start: 300, duration: 30, views: 900, title: "no way" },
    { start: 100, duration: 20, views: 10, title: "given" },
  ]);
  assert.deepEqual((await kickStreamClips(kickVideo, fetchImpl)).map((clip) => [clip.id, clip.start, clip.createdAt]), [
    [null, 300, at(330)],
    [null, 100, at(999)],
  ]);
  // A broadcast past the old list keeps the clips made while it ran.
  const unlisted = await findKickClips(kickVideo, kickAnswers({ "/api/v2/channels/adinross/clips": clips }));
  assert.deepEqual(unlisted.map((clip) => clip.title), ["no way", "another stream"]);
  assert.equal(chatText("W [emote:2894538:adinW]"), "W adinW");
});

/**
 * A fake YouTube chat replay: a second's page is the 40 messages up to just after it, then pages follow on.
 * Only the menu's "Live chat replay" reads them; the frame's own "Top chat replay" answers nothing.
 */
function fakeYouTubeChat(messages, { hasChat = true } = {}) {
  const asked = [];
  const item = (message) => ({ replayChatItemAction: { videoOffsetTimeMsec: String(message.t * 1000), actions: [{ addChatItemAction: { item: { liveChatTextMessageRenderer: { id: message.id, message: { runs: [{ text: "hi" }] } } } } }] } });
  const page = (from) => Response.json({ continuationContents: { liveChatContinuation: { actions: messages.slice(from, from + 40).map(item), continuations: from + 40 < messages.length ? [{ liveChatReplayContinuationData: { continuation: `after:${from + 40}` } }] : [] } } });
  const fetchImpl = async (url, init) => {
    if (String(url).includes("/watch?v=")) return new Response(hasChat ? '"INNERTUBE_CLIENT_VERSION":"2.1","reloadContinuationData":{"continuation":"reload"}' : '"INNERTUBE_CLIENT_VERSION":"2.1"');
    if (String(url).includes("/live_chat_replay?")) return new Response('"title":"Live chat replay","selected":false,"continuation":{"reloadContinuationData":{"continuation":"live"}},"playerSeekContinuationData":{"continuation":"top"}');
    const body = JSON.parse(init.body);
    if (body.continuation === "live") return Response.json({ continuationContents: { liveChatContinuation: { actions: [], continuations: [{ playerSeekContinuationData: { continuation: "seek" } }] } } });
    if (body.continuation === "top") return Response.json({ continuationContents: { liveChatContinuation: { actions: [] } } });
    const second = Number(body.currentPlayerState.playerOffsetMs) / 1000;
    asked.push(second);
    if (body.continuation.startsWith("after:")) return page(Number(body.continuation.slice(6)));
    const end = messages.findLastIndex((message) => message.t <= second + 5) + 1;
    return page(Math.max(0, end - 40));
  };
  return { fetchImpl, asked };
}

test("a busy YouTube chat is read in samples that still weigh what chat said", async () => {
  const messages = Array.from({ length: 18_000 }, (_, i) => ({ id: `m${i}`, t: i / 5 }));
  const { fetchImpl, asked } = fakeYouTubeChat(messages);
  const shares = [];
  const read = await youtubeChat("abcdefghijk", 3600, { fetchImpl, pause: async () => {}, onShare: (share) => shares.push(share) });
  const said = read.reduce((sum, message) => sum + (message.weight ?? 1), 0);
  assert.ok(Math.abs(said / 18_000 - 1) < 0.15, `${said.toFixed(0)} said`);
  assert.ok(asked.length <= 330, `${asked.length} requests`);
  assert.equal(shares.at(-1), 1);
});

test("a quiet YouTube chat is read whole, following the pages over a silent hour", async () => {
  const times = [...Array.from({ length: 10 }, (_, i) => i * 10), ...Array.from({ length: 100 }, (_, i) => 2000 + i * 10)];
  const { fetchImpl, asked } = fakeYouTubeChat(times.map((t, i) => ({ id: `m${i}`, t })));
  const read = await youtubeChat("abcdefghijk", 3600, { fetchImpl, pause: async () => {} });
  assert.deepEqual(read.map((message) => message.t), times);
  assert.ok(read.every((message) => !message.weight));
  assert.ok(asked.length < 60, `${asked.length} requests`);
});

test("a YouTube video without chat replay is read as no chat, without asking for any", async () => {
  const { fetchImpl, asked } = fakeYouTubeChat([], { hasChat: false });
  assert.deepEqual(await youtubeChat("abcdefghijk", 3600, { fetchImpl }), []);
  assert.equal(asked.length, 0);
});

test("YouTube's chat replay, storyboard, heatmap and pieces are read from what YouTube gives", () => {
  const author = { authorName: { simpleText: "@viewer" }, authorBadges: [{ liveChatAuthorBadgeRenderer: { icon: { iconType: "MODERATOR" } } }, { liveChatAuthorBadgeRenderer: { customThumbnail: {} } }] };
  const own = { isCustomEmoji: true, shortcuts: [":_hype:"], image: { thumbnails: [{ url: "https://yt3.ggpht.com/a=w24" }, { url: "https://yt3.ggpht.com/a=w48" }] } };
  const item = { replayChatItemAction: { videoOffsetTimeMsec: "4890500", actions: [{ addChatItemAction: { item: { liveChatTextMessageRenderer: { id: "a", ...author, message: { runs: [{ text: "gg " }, { emoji: { shortcuts: [":fire:"] } }, { text: " " }, { emoji: own }] } } } } }] } };
  assert.deepEqual(chatMessages(item), [{ id: "a", t: 4890.5, text: "gg :fire: :_hype:", emotes: { ":_hype:": "https://yt3.ggpht.com/a=w48" }, name: "viewer", badges: ["moderator", "subscriber"] }]);
  assert.deepEqual(chatMessages({}), []);

  const board = youtubeStoryboard([
    { format_id: "sb0", width: 320, height: 180, rows: 3, columns: 3, fragments: [{ url: "https://i.ytimg.com/a0.jpg", duration: 90 }] },
    { format_id: "sb1", width: 160, height: 90, rows: 5, columns: 5, fragments: [{ url: "https://i.ytimg.com/b0.jpg", duration: 250 }, { url: "https://i.ytimg.com/b1.jpg", duration: 250 }] },
  ]);
  assert.deepEqual(board, { images: ["https://i.ytimg.com/b0.jpg", "https://i.ytimg.com/b1.jpg"], width: 160, height: 90, cols: 5, rows: 5, interval: 10, count: 50 });

  const peaks = heatmapClips([{ start_time: 0, end_time: 60, value: 0.2 }, { start_time: 60, end_time: 120, value: 1 }, { start_time: 120, end_time: 180, value: 0.6 }]);
  assert.deepEqual(peaks.map((peak) => peak.start), [60, 120]);

  const formats = [
    { format_id: "231", protocol: "m3u8_native", url: "u231", vcodec: "avc1.4D401F", height: 480, fps: 30 },
    { format_id: "312", protocol: "m3u8_native", url: "u312", vcodec: "avc1.64002A", height: 1080, fps: 60 },
    { format_id: "617", protocol: "m3u8_native", url: "u617", vcodec: "vp09", height: 1080 },
    { format_id: "299", protocol: "https", url: "u299", vcodec: "avc1.64002A", height: 1080 },
    { format_id: "233", protocol: "m3u8_native", url: "u233", vcodec: "none", abr: 48 },
    { format_id: "234", protocol: "m3u8_native", url: "u234", vcodec: "none", abr: 128 },
  ];
  assert.deepEqual(Object.values(youtubeRenditions(formats, 1080)).map((format) => format.format_id), ["312", "234"]);
  assert.deepEqual(Object.values(youtubeRenditions(formats, 480)).map((format) => format.format_id), ["231", "234"]);
  // Signed in there's no sound on its own: the sharpest picture that carries sound, and no separate sound.
  const signedIn = [
    { format_id: "301", protocol: "m3u8_native", url: "u301", vcodec: "avc1.64002A", acodec: "mp4a.40.2", height: 1080 },
    { format_id: "300", protocol: "m3u8_native", url: "u300", vcodec: "avc1.640020", acodec: "mp4a.40.2", height: 720 },
    { format_id: "312", protocol: "m3u8_native", url: "u312", vcodec: "avc1.64002A", acodec: "none", height: 1080 },
  ];
  assert.deepEqual(youtubeRenditions(signedIn, 1080), { picture: signedIn[0], sound: null });
  assert.equal(youtubeRenditions(signedIn, 720).picture.format_id, "300");
  assert.equal(youtubeRenditions([signedIn[2]], 1080), null);
});

test("how much of YouTube's sound is down is read from yt-dlp's progress, with its guess when the size isn't known", () => {
  assert.equal(downloadShare("planvideo-progress 31744 126976 NA"), 0.25);
  assert.equal(downloadShare("planvideo-progress 500 NA 1000.5"), 500 / 1000.5);
  assert.equal(downloadShare("planvideo-progress 500 NA NA"), null);
  assert.equal(downloadShare("/tmp/scan/audio.m4a"), null);
});

test("YouTube counts as unreadable after two failed checks in a row, and as readable after one good one", () => {
  const blocked = refusal("ERROR: Sign in to confirm you’re not a bot");
  let { health, next } = afterCheck({ ok: true }, blocked, "t1");
  assert.equal(health.ok, true, "one failure can be a hiccup");
  assert.equal(next, 5 * 60_000);
  ({ health, next } = afterCheck(health, blocked, "t2"));
  assert.equal(health.ok, false);
  assert.match(health.problem, /blocking our server/);
  assert.equal(health.since, "t2");
  ({ health } = afterCheck(health, blocked, "t3"));
  assert.equal(health.since, "t2", "keeps when it started");
  ({ health, next } = afterCheck(health, null, "t4"));
  assert.deepEqual(health, { ok: true, checkedAt: "t4" });
  assert.equal(next, 30 * 60_000);
  ({ health } = afterCheck(health, blocked, "t5"));
  assert.equal(health.ok, true, "the count starts again after a good check");
});

test("yt-dlp's refusals are said in words a person can act on", () => {
  assert.equal(refusal("ERROR: [youtube] x: Sign in to confirm your age.").status, 403);
  assert.match(refusal("ERROR: This live event will begin in 3 hours").message, /still live/);
  assert.match(refusal("ERROR: Sign in to confirm you’re not a bot").message, /blocking our server/);
  assert.equal(refusal("ERROR: Video unavailable").status, 404);
});

test("a clip's video stops downloading the broadcast's pieces once the page stops asking", async () => {
  const pieceSignals = [];
  const fetchImpl = async (url, { signal } = {}) => {
    if (url.includes("gql")) return Response.json({ data: { videoPlaybackAccessToken: { value: "{}", signature: "s" } } });
    if (url.includes("usher")) return new Response("#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080,VIDEO=\"chunked\"\nhttps://vod.test/chunked/index-dvr.m3u8\n");
    if (url.endsWith(".m3u8")) return new Response("#EXTM3U\n#EXTINF:10,\n0.ts\n#EXTINF:10,\n1.ts\n");
    pieceSignals.push(signal);
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  };
  const stop = new AbortController();
  const remux = async (chunks) => {
    for await (const _ of chunks);
  };
  const writing = writeStretch("880011", 0, 15, 1080, "/nowhere.mp4", { fetchImpl, remux, signal: stop.signal });
  while (!pieceSignals.length) await new Promise((resolve) => setImmediate(resolve));
  stop.abort(new Error("The page was closed."));
  await assert.rejects(writing);
  assert.ok(pieceSignals.every((signal) => signal.aborted));
});
