/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, test } from "vitest";

import { vodBackend, type VodStore } from "./server/vods";
import { createVodTools, type VodBackend, type VodSend, type VodStudio, type VodStudioChannel } from "./vods";

import type { AgentContext } from "./server/posts";
import type { LongUploads } from "@/lib/vod-rules";
import type { QueuedPost, TwitchBroadcast, VodMoment, VodPart, VodStream } from "@/lib/vod-studio";

const NOW = Date.parse("2026-12-18T12:00:00Z");
const ZONE = "Europe/Amsterdam";

const channel = (over: Partial<VodStudioChannel["settings"]> = {}): VodStudioChannel => ({
  id: "ch1",
  twitch_login: "nisqy",
  twitch_name: "Nisqy",
  automatic: false,
  settings: { title: "{title} | {part}", privacy: "unlisted", ...over },
});

const broadcast = (id: string, seconds: number, over: Partial<TwitchBroadcast> = {}): TwitchBroadcast => ({
  id,
  title: "Ranked with chat",
  seconds,
  createdAt: "2026-12-17T18:00:00Z",
  expiresAt: null,
  game: "League of Legends",
  thumb: null,
  live: false,
  views: 1200,
  ...over,
});

function part(over: Partial<VodPart> = {}): VodPart {
  return {
    id: "p1",
    channel_id: "ch1",
    vod: "111",
    stream: { title: "Ranked with chat", seconds: 3 * 3600, createdAt: "2026-12-17T18:00:00Z", game: "League of Legends" },
    start_s: 0,
    end_s: 3600,
    label: "",
    state: "suggested",
    post: null,
    post_id: null,
    bytes: null,
    progress: null,
    error: null,
    created_at: "2026-12-17T22:00:00Z",
    queued_at: null,
    finished_at: null,
    cleared_at: null,
    chat: false,
    auto: false,
    ...over,
  };
}

const heard = (over: Partial<VodStream> = {}): VodStream => ({
  id: "s1",
  channel_id: "ch1",
  vod: "111",
  stream: {},
  seconds: 3 * 3600,
  state: "ready",
  heard_s: 3 * 3600,
  starts_s: 240,
  error: null,
  games_at: null,
  created_at: "2026-12-17T22:00:00Z",
  ...over,
});

const moment = (over: Partial<VodMoment> = {}): VodMoment => ({
  id: "m1",
  stream_id: "s1",
  start_s: 600,
  end_s: 1500,
  title: "The baron steal",
  reason: "A clear payoff.",
  kind: "moment",
  result: null,
  asked: null,
  dismissed: false,
  created_at: "2026-12-17T23:00:00Z",
  ...over,
});

/** A backend that keeps what it's asked to do. */
function fake(studio: Partial<VodStudio> = {}, { yes = true, asked = [] as VodMoment[], long = "allowed" as LongUploads | Error } = {}) {
  const done = { queued: [] as { part: string; post: QueuedPost }[], heard: [] as string[], saved: [] as object[], thumbnails: [] as string[], confirms: [] as VodSend[], asks: [] as string[], words: [] as unknown[][], longAsked: 0 };
  const backend: VodBackend = {
    studio: async () => ({
      timeZone: ZONE,
      youtube: [{ id: "yt1", handle: "Nisqy Clips", ready: true }],
      channels: [channel()],
      parts: [part()],
      streams: [],
      moments: [],
      allowance: 30,
      counted: [],
      ever: false,
      ...studio,
    }),
    broadcasts: async () => [broadcast("111", 3 * 3600), broadcast("222", 2 * 3600), broadcast("333", 1800, { live: true })],
    hear: async (_channel, vod) => void done.heard.push(vod),
    ask: async (_stream, question) => (done.asks.push(question), asked),
    findWords: async (stream, find) => {
      done.words.push([stream, find]);
      return find === "see you"
        ? { matches: [{ start: 3725.42, end: 3726.1, before: "that's it,", said: "see you", after: "tomorrow" }], more: false }
        : { matches: [], more: false };
    },
    wordsIn: async (stream, from, to) => (done.words.push([stream, from, to]), [{ text: "Okay", start: 100.3, end: 100.6 }]),
    savePart: async (_channel, vod, _stream, saved) => (done.saved.push({ vod, ...saved }), saved.id ?? "new-part"),
    thumbnail: async (_part, media) => void done.thumbnails.push(media),
    queuePart: async (id, post) => void done.queued.push({ part: id, post }),
    longUploads: async () => {
      done.longAsked++;
      if (long instanceof Error) throw long;
      return long;
    },
    confirm: async (send) => (done.confirms.push(send), yes),
    facts: (one) => ({ title: one.stream.title ?? "Stream", game: one.stream.game ?? "", date: "Dec 17, 2026", part: "", channel: "Nisqy" }),
    now: () => NOW,
    site: "https://plan.video",
  };
  return { backend, done, tools: createVodTools(backend) };
}

describe("publish_vod_part", () => {
  test("sends a part with the channel's title and visibility, at a time read in the dashboard's zone", async () => {
    const { done, tools } = fake();
    const sent = await tools.publishPart({ part: "p1", day: "2026-12-19", time: "9:30" });
    expect(done.queued).toEqual([
      {
        part: "p1",
        post: { title: "Ranked with chat", description: "", privacy: "unlisted", madeForKids: false, tags: [], account: "yt1", thumbnail: false, at: { day: "2026-12-19", start: "09:30", timeZone: ZONE } },
      },
    ]);
    expect(sent).toMatchObject({ youtube: "Nisqy Clips", thumbnail: "youtube", streamsLeft: 29 });
    expect(done.heard, "publishing sends the video; the stream is heard only when someone asks for its moments").toEqual([]);
  });

  test("sends nothing for a part already on its way, a time gone by, or half a time", async () => {
    const { done, tools } = fake({ parts: [part(), part({ id: "p2", state: "waiting" })] });
    await expect(tools.publishPart({ part: "p2" })).rejects.toThrow("already on its way");
    await expect(tools.publishPart({ part: "p1", day: "2026-12-18", time: "12:00" })).rejects.toThrow("future");
    await expect(tools.publishPart({ part: "p1", day: "2026-12-19" })).rejects.toThrow("day and a time together");
    expect(done.queued).toEqual([]);
    expect(done.confirms).toEqual([]);
  });

  test("a new stream past the month's allowance is refused before anyone's asked; one already counted still goes", async () => {
    const spent = fake({ allowance: 2, counted: ["900", "901"] });
    await expect(spent.tools.publishPart({ part: "p1" })).rejects.toThrow("This month's 2 streams are sent");
    expect(spent.done.confirms).toEqual([]);
    expect(spent.done.queued).toEqual([]);

    const counted = fake({ allowance: 2, counted: ["111", "901"] });
    await expect(counted.tools.publishPart({ part: "p1" })).resolves.toMatchObject({ streamsLeft: 0 });
    expect(counted.done.queued).toHaveLength(1);

    const free = fake({ allowance: 1, counted: ["900"], ever: true });
    await expect(free.tools.publishPart({ part: "p1" })).rejects.toThrow("Free's one stream to try is sent");
    expect(free.done.queued).toEqual([]);
  });

  test("a no in the tab uploads and queues nothing", async () => {
    const { done, tools } = fake({}, { yes: false });
    await expect(tools.publishPart({ part: "p1", thumbnail: "media:pic" })).rejects.toThrow("didn't confirm");
    expect(done.confirms).toHaveLength(1);
    expect(done.thumbnails).toEqual([]);
    expect(done.queued).toEqual([]);
  });

  test("a library picture becomes the thumbnail; otherwise YouTube picks it, as a template is filled in by hand", async () => {
    const picture = fake();
    await expect(picture.tools.publishPart({ part: "p1", thumbnail: "media:pic" })).resolves.toMatchObject({ thumbnail: "picture" });
    expect(picture.done.thumbnails).toEqual(["pic"]);
    expect(picture.done.queued[0]!.post.thumbnail).toBe(true);

    const left = fake();
    const sent = await left.tools.publishPart({ part: "p1" });
    expect(sent.thumbnail).toBe("youtube");
    expect(sent.note).toBeUndefined();
    expect(left.done.thumbnails).toEqual([]);
    expect(left.done.queued[0]!.post.thumbnail).toBe(false);

    await expect(fake().tools.publishPart({ part: "p1", thumbnail: "template" })).rejects.toThrow("media id");

    const odd = fake();
    await expect(odd.tools.publishPart({ part: "p1", thumbnail: "https://example.com/x.png" })).rejects.toThrow("media id");
    expect(odd.done.confirms).toEqual([]);
  });

  test("a part over 15 minutes to a channel YouTube won't let post long videos is refused before anyone's asked", async () => {
    const disallowed = fake({}, { long: "disallowed" });
    await expect(disallowed.tools.publishPart({ part: "p1" })).rejects.toThrow("15 minutes or shorter");
    expect(disallowed.done.confirms).toEqual([]);
    expect(disallowed.done.queued).toEqual([]);
  });

  test("a long part to a channel YouTube still calls unverified goes, with a note on how to check", async () => {
    const eligible = fake({}, { long: "eligible" });
    const sent = await eligible.tools.publishPart({ part: "p1" });
    expect(sent.note).toContain("youtube.com/verify");
    expect(eligible.done.queued).toHaveLength(1);
  });

  test("a long part goes when YouTube can't be asked, and a part of 15 minutes doesn't ask", async () => {
    await expect(fake({}, { long: "unknown" }).tools.publishPart({ part: "p1" })).resolves.toMatchObject({ youtube: "Nisqy Clips" });
    await expect(fake({}, { long: new Error("down") }).tools.publishPart({ part: "p1" })).resolves.toMatchObject({ youtube: "Nisqy Clips" });
    const short = fake({ parts: [part({ end_s: 15 * 60 })] }, { long: "eligible" });
    await expect(short.tools.publishPart({ part: "p1" })).resolves.toMatchObject({ youtube: "Nisqy Clips" });
    expect(short.done.longAsked).toBe(0);
  });

  test("with several YouTube channels and none chosen, it asks for one rather than guessing", async () => {
    const { done, tools } = fake({ youtube: [{ id: "yt1", handle: "Main", ready: true }, { id: "yt2", handle: "Clips", ready: true }] });
    await expect(tools.publishPart({ part: "p1" })).rejects.toThrow("yt1 (Main), yt2 (Clips)");
    await expect(tools.publishPart({ part: "p1", account: "yt2" })).resolves.toMatchObject({ youtube: "Clips" });
    expect(done.queued.map((one) => one.post.account)).toEqual(["yt2"]);
  });
});

describe("vod_moments", () => {
  test("hears a stream only when asked to, and says what it costs", async () => {
    const { done, tools } = fake({ allowance: 30, counted: ["900"] });
    const first = await tools.moments({ stream: "111" });
    expect(first.status).toBe("not heard");
    expect(first.note).toContain("29 of 30 are left");
    expect(done.heard).toEqual([]);

    const listening = await tools.moments({ stream: "111", listen: true });
    expect(listening.status).toBe("listening");
    expect(listening.note).toContain("28 are left");
    expect(done.heard).toEqual(["111"]);

    const counted = fake({ counted: ["111"] });
    expect((await counted.tools.moments({ stream: "111" })).note).toContain("costs nothing more");
  });

  test("a live stream is heard as far as it's got, and on from there only once there's enough more", async () => {
    const first = fake();
    expect(await first.tools.moments({ stream: "333", listen: true })).toMatchObject({ status: "listening", heard: "0:00:00 of 0:30:00", note: expect.stringContaining("still live") });
    expect(first.done.heard).toEqual(["333"]);

    const upTo = (seconds: number, over: Partial<VodStream> = {}) => fake({ streams: [heard({ vod: "333", seconds, heard_s: seconds, ...over })], moments: [moment()], counted: ["333"] });
    const behind = upTo(1200);
    expect(await behind.tools.moments({ stream: "333" })).toMatchObject({ status: "ready", moments: [{ id: "m1" }], note: expect.stringContaining("up to 0:20:00 of 0:30:00 so far") });
    expect(behind.done.heard).toEqual([]);
    expect(await behind.tools.moments({ stream: "333", listen: true })).toMatchObject({ status: "listening", heard: "0:20:00 of 0:30:00", moments: [{ id: "m1" }], note: expect.stringContaining("costs nothing more") });
    expect(behind.done.heard).toEqual(["333"]);

    // An agent that keeps passing listen still gets its answer.
    const nearly = upTo(1700);
    expect((await nearly.tools.moments({ stream: "333", listen: true })).status).toBe("ready");
    expect(nearly.done.heard).toEqual([]);

    const soon = upTo(1200);
    const again = createVodTools({ ...soon.backend, hear: () => Promise.reject(new Error("The rest can be heard in 9 min.")) });
    expect(await again.moments({ stream: "333", listen: true })).toMatchObject({ status: "ready", moments: [{ id: "m1" }], note: expect.stringContaining("in 9 min") });

    const going = upTo(1800, { state: "hearing", heard_s: 1200 });
    expect(await going.tools.moments({ stream: "333" })).toMatchObject({ status: "listening", heard: "0:20:00 of 0:30:00", moments: [{ id: "m1" }] });
  });

  test("asks a heard stream, keeping the moments found before", async () => {
    const asked = moment({ id: "m2", start_s: 100, end_s: 400, asked: "referees", title: "On the referees" });
    const { done, tools } = fake({ streams: [heard()], moments: [moment()] }, { asked: [asked] });
    const found = await tools.moments({ stream: "111", ask: "  referees " });
    expect(done.asks).toEqual(["referees"]);
    expect(found.moments.map((one) => one.id)).toEqual(["m2", "m1"]);
    expect(found.talkStarts).toBe("0:04:00");
    // 600 s in: Twitch's own time format, so the link starts at the moment.
    expect(found.moments[1]!.watch).toBe("https://www.twitch.tv/videos/111?t=0h10m0s");
    expect(found.stream.open).toBe("https://plan.video/dashboard?dashboard=vods&channel=ch1&stream=111");

    const none = fake({ streams: [heard()] });
    expect((await none.tools.moments({ stream: "111", ask: "dragons" })).note).toContain("Nothing like that");
  });
});

describe("vod_words", () => {
  test("finds where words are said in a heard stream, with places to start and end a part on", async () => {
    const { done, tools } = fake({ streams: [heard()] });
    const found = await tools.words({ stream: "111", find: "  see   you " });
    expect(done.words).toEqual([["s1", "see you"]]);
    expect(found.matches).toEqual([{ at: "1:02:05", start: 3725.42, end: 3726.1, before: "that's it,", said: "see you", after: "tomorrow", watch: "https://www.twitch.tv/videos/111?t=1h2m5s" }]);
    expect((await tools.words({ stream: "111", find: "dragons" })).note).toContain("Nobody says that");
  });

  test("reads a stretch of up to ten minutes", async () => {
    const { done, tools } = fake({ streams: [heard()] });
    expect((await tools.words({ stream: "111", from: "0:01:30", to: 130 })).words).toEqual([{ text: "Okay", start: 100.3, end: 100.6 }]);
    expect(done.words).toEqual([["s1", 90, 130]]);
    await expect(tools.words({ stream: "111", from: 0, to: 601 })).rejects.toThrow("10 minutes");
    await expect(tools.words({ stream: "111" })).rejects.toThrow("find, or from and to");
  });

  test("a stream that isn't heard has no words yet, and isn't heard by asking", async () => {
    const { done, tools } = fake({ streams: [heard({ state: "hearing", heard_s: 600 })] });
    expect(await tools.words({ stream: "111", find: "see you" })).toMatchObject({ status: "listening", note: expect.stringContaining("still being heard") });
    const unheard = fake();
    expect(await unheard.tools.words({ stream: "111", find: "see you" })).toMatchObject({ status: "not heard", note: expect.stringContaining("listen true") });
    expect([...done.words, ...unheard.done.words, ...unheard.done.heard]).toEqual([]);
  });
});

describe("save_vod_part", () => {
  test("a part on words starts at the second its first word is said in and ends once its last is said", async () => {
    const { done, tools } = fake({ streams: [heard()] });
    await tools.savePart({ stream: "111", start: 3600.8, end: 3725.1 });
    expect(done.saved).toEqual([{ vod: "111", id: undefined, start: 3600, end: 3726, label: "" }]);
  });

  test("makes a part from a moment, and keeps parts inside the stream and under 12 hours", async () => {
    const { done, tools } = fake({ streams: [heard()], moments: [moment()] });
    await expect(tools.savePart({ stream: "111", moment: "m1" })).resolves.toMatchObject({ part: { start: "0:10:00", end: "0:25:00", label: "The baron steal" }, length: "0:15:00" });
    expect(done.saved).toEqual([{ vod: "111", id: undefined, start: 600, end: 1500, label: "The baron steal" }]);

    await expect(tools.savePart({ stream: "111", start: "2:00:00", end: "3:00:01" })).rejects.toThrow("3:00:00 long");
    await expect(tools.savePart({ stream: "111", start: 600, end: 300 })).rejects.toThrow("after the start");
    expect(done.saved).toHaveLength(1);
  });

  test("makes a part of a live stream up to where it's got, keeping no length or picture that would go stale", async () => {
    const kept: object[] = [];
    const { backend, done } = fake();
    const tools = createVodTools({ ...backend, savePart: (channel, vod, stream, saved) => (kept.push(stream), backend.savePart(channel, vod, stream, saved)) });
    expect((await tools.streams({})).channels[0]!.streams.map((one) => [one.id, one.live, one.length])).toContainEqual(["333", true, "0:30:00"]);

    await tools.savePart({ stream: "333", start: "0:20:00", end: "0:30:00" });
    expect(done.saved).toEqual([{ vod: "333", id: undefined, start: 1200, end: 1800, label: "" }]);
    expect(Object.keys(kept[0]!).sort()).toEqual(["createdAt", "expiresAt", "game", "title"]);
    await expect(tools.savePart({ stream: "333", start: "0:20:00", end: "0:30:01" })).rejects.toThrow("0:30:00 in so far");
  });

  test("a part on its way can't be moved", async () => {
    const { done, tools } = fake({ parts: [part({ state: "cutting" })] });
    await expect(tools.savePart({ stream: "111", part: "p1", start: 0, end: 600 })).rejects.toThrow("already on its way");
    expect(done.saved).toEqual([]);
  });
});

describe("the server's backend", () => {
  const scope = (over: Partial<AgentContext> = {}): AgentContext => ({
    owner: "me",
    workspace: "default",
    name: "Personal",
    role: "owner",
    level: 2,
    membersNeedApproval: false,
    timeZone: ZONE,
    calendarId: "posts",
    connections: [{ id: "yt1", platform: "youtube", handle: "Nisqy Clips", ready: true, scope: "", page: false }],
    library: [
      { id: "pic", name: "thumb.webp", kind: "image", type: "image/webp", size: 1000, width: 1280, height: 720, duration: 0, lastModified: 1, createdAt: "", uses: 0 },
      { id: "big", name: "big.png", kind: "image", type: "image/png", size: 3 * 1024 ** 2, width: 1280, height: 720, duration: 0, lastModified: 1, createdAt: "", uses: 0 },
    ],
    ...over,
  });
  const copied: string[] = [];
  const store = { vodThumbnail: async (_workspace: string, _part: string, media: string) => void copied.push(media) } as unknown as VodStore;

  test("works only in the person's own workspaces", () => {
    expect(() => vodBackend(store, scope({ role: "admin" }), NOW, "https://plan.video")).toThrow("your own workspaces");
  });

  test("copies only a JPEG or PNG under 2 MB", async () => {
    const backend = vodBackend(store, scope(), NOW, "https://plan.video");
    await expect(backend.thumbnail(part(), "pic")).rejects.toThrow("JPEG or PNG");
    await expect(backend.thumbnail(part(), "big")).rejects.toThrow("2 MB");
    await expect(backend.thumbnail(part(), "gone")).rejects.toThrow("isn't in the media library");
    expect(copied).toEqual([]);
  });
});
