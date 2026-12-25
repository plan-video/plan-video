/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/guest", () => ({ askForAccount: () => {}, inGuestMode: () => false }));
vi.mock("@/lib/clips-allowance", () => ({ clipsOutTitle: () => "", showClipsOut: () => null }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) } } }));

const { ClipsRefused, fetchStretch, readyStretch, scanStream, shortTitle, stopScanning, streamPicture } = await import("./stream-clips");

const video = { id: "123", login: "someone" } as Parameters<typeof fetchStretch>[0];

/** A response whose body sends `sent` and then nothing more, until the request is stopped. */
function stalled(sent: Uint8Array[]) {
  return vi.fn((_url: string, { signal }: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of sent) controller.enqueue(chunk);
        signal?.addEventListener("abort", () => controller.error(signal.reason));
      },
    });
    return Promise.resolve(new Response(body, { headers: { "X-Clip-Offset": "1.5" } }));
  });
}

describe("fetchStretch", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("gives up on a clip whose video stops arriving, rather than loading forever", async () => {
    vi.stubGlobal("fetch", stalled([new Uint8Array([1, 2, 3])]));
    const loading = fetchStretch(video, 10, 40);
    const settled = loading.then(
      () => "loaded",
      (error) => error,
    );
    await vi.advanceTimersByTimeAsync(29_000);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await settled).toBeInstanceOf(ClipsRefused);
  });

  it("waits while the video keeps arriving, however long it takes", async () => {
    const parts = Array.from({ length: 5 }, (_, i) => new Uint8Array([i]));
    let send!: (chunk: Uint8Array | null) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            send = (chunk) => (chunk ? controller.enqueue(chunk) : controller.close());
          },
        });
        return Promise.resolve(new Response(body, { headers: { "X-Clip-Offset": "1.5" } }));
      }),
    );
    const loading = fetchStretch(video, 10, 40);
    for (const part of parts) {
      await vi.advanceTimersByTimeAsync(20_000);
      send(part);
    }
    send(null);
    const { file, offset } = await loading;
    expect(file.size).toBe(5);
    expect(offset).toBe(1.5);
  });

  it("stops when the page no longer wants the clip", async () => {
    const fetchMock = stalled([]);
    vi.stubGlobal("fetch", fetchMock);
    const stop = new AbortController();
    const loading = fetchStretch(video, 10, 40, { signal: stop.signal });
    const settled = loading.then(
      () => "loaded",
      (error) => error,
    );
    await vi.advanceTimersByTimeAsync(0);
    stop.abort();
    expect(await settled).not.toBeInstanceOf(ClipsRefused);
    expect((fetchMock.mock.calls[0]![1] as RequestInit).signal?.aborted).toBe(true);
  });

  describe("a stretch made ready ahead", () => {
    /** The server: `ready=1` answers `ready` (held while `hold` is set), a kept cut answers `kept`, a cut answers a file. */
    function server({ kept = 200, hold = false } = {}) {
      const asked: string[] = [];
      let answer!: () => void;
      const fetchMock = vi.fn(async (url: string) => {
        const { pathname, searchParams } = new URL(url, "http://plan.test");
        asked.push(pathname === "/api/clips/play" ? "play" : searchParams.get("ready") ? "ready" : "cut");
        if (pathname === "/api/clips/play") return new Response(kept === 200 ? "kept" : null, { status: kept });
        if (searchParams.get("ready")) {
          if (hold) await new Promise<void>((resolve) => (answer = resolve));
          return Response.json({ play: "abc", offset: 2.5 });
        }
        return new Response("cut", { headers: { "X-Clip-Offset": "1.5", "X-Clip-Play": "fresh" } });
      });
      vi.stubGlobal("fetch", fetchMock);
      vi.stubGlobal("location", { origin: "http://plan.test" });
      return { asked, answer: () => answer() };
    }
    const at = (id: string) => ({ ...video, id });

    it("plays from the cut at once and downloads it from there, without cutting again", async () => {
      const { asked } = server();
      await readyStretch(at("r1"), 10, 40);
      const onPlay = vi.fn();
      const { file, offset } = await fetchStretch(at("r1"), 10, 40, { onPlay });
      expect(asked).toEqual(["ready", "play"]);
      expect(onPlay).toHaveBeenCalledWith(expect.stringContaining("/api/clips/play?id=abc"), 2.5);
      expect(offset).toBe(2.5);
      expect(await file.text()).toBe("kept");
    });

    it("is cut again when the server has let it go", async () => {
      const { asked } = server({ kept: 404 });
      await readyStretch(at("r2"), 10, 40);
      const onPlay = vi.fn();
      const { offset } = await fetchStretch(at("r2"), 10, 40, { onPlay });
      expect(asked).toEqual(["ready", "play", "cut"]);
      expect(onPlay).toHaveBeenCalledWith(expect.stringContaining("id=fresh"), 1.5);
      expect(offset).toBe(1.5);
    });

    it("is waited for while it's being made, not cut twice", async () => {
      const { asked, answer } = server({ hold: true });
      const readying = readyStretch(at("r3"), 10, 40);
      await vi.advanceTimersByTimeAsync(0);
      const loading = fetchStretch(at("r3"), 10, 40);
      await vi.advanceTimersByTimeAsync(0);
      expect(asked).toEqual(["ready"]);
      answer();
      await readying;
      await loading;
      expect(asked).toEqual(["ready", "play"]);
    });

    it("an opened clip's own cut is used again, not asked for ahead", async () => {
      const { asked } = server();
      await fetchStretch(at("r5"), 10, 40, { onPlay: () => {} });
      await readyStretch(at("r5"), 10, 40);
      const onPlay = vi.fn();
      await fetchStretch(at("r5"), 10, 40, { onPlay });
      expect(asked).toEqual(["cut", "play"]);
      expect(onPlay).toHaveBeenCalledWith(expect.stringContaining("id=fresh"), 1.5);
    });

    it("is asked for again only once the server may have let it go", async () => {
      const { asked } = server();
      await readyStretch(at("r4"), 10, 40);
      await readyStretch(at("r4"), 10, 40);
      expect(asked).toEqual(["ready"]);
      await vi.advanceTimersByTimeAsync(9 * 60_000);
      await readyStretch(at("r4"), 10, 40);
      await fetchStretch(at("r4"), 10, 40);
      expect(asked).toEqual(["ready", "ready", "play"]);
    });
  });
});

describe("scanStream", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("names the scan it follows, so Stop ends that one and not the next in the queue", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        asked.push(`${init.method} ${url}`);
        const lines = [{ type: "scan", id: "s1" }, { type: "done", id: "s1", video: { id: "9" }, moments: [] }];
        return new Response(init.method === "POST" ? lines.map((line) => `${JSON.stringify(line)}\n`).join("") : "{}");
      }),
    );
    let following = "";
    await scanStream("https://www.twitch.tv/videos/9", { onScan: (id) => (following = id) });
    expect(following).toBe("s1");
    await stopScanning(following);
    expect(asked).toEqual(["POST /api/clips/scan", "DELETE /api/clips/scan?id=s1&stop=1"]);
  });
});

describe("streamPicture", () => {
  it("asks Twitch for its picture at the size it is shown", () => {
    const vod = "https://static-cdn.jtvnw.net/cf_vods/d3fi1amfgojobc/abc_hiroaims_1_2//thumb/thumb0-1280x720.jpg";
    expect(streamPicture(vod, 1920)).toBe("https://static-cdn.jtvnw.net/cf_vods/d3fi1amfgojobc/abc_hiroaims_1_2//thumb/thumb0-1920x1080.jpg");
    expect(streamPicture("https://static-cdn.jtvnw.net/previews-ttv/live_user_someone-320x180.jpg", 1920)).toBe("https://static-cdn.jtvnw.net/previews-ttv/live_user_someone-1920x1080.jpg");
  });

  it("leaves pictures that come in one size alone", () => {
    for (const fixed of ["https://i.ytimg.com/vi/abc/maxresdefault.jpg", "https://stream.kick.com/x/media/thumbnails/thumb1.jpg", "https://example.com/a-1280x720.jpg"]) expect(streamPicture(fixed, 1920)).toBe(fixed);
    expect(streamPicture(null, 1920)).toBeNull();
  });
});

describe("shortTitle", () => {
  it("keeps the part that tells one stream from another", () => {
    expect(shortTitle("🏆 TH @hiroaims | #10 RADIANT --> #1 RADIANT | duo with @benjyfishy 🏆 SUB = NO ADS", "hiroaims")).toBe("#10 RADIANT --> #1 RADIANT");
    expect(shortTitle("🔴 RANK 1 GRIND | #33 -> #? | w/ jamelinho | !discord !sens", "hiroaims")).toBe("RANK 1 GRIND");
    expect(shortTitle("DAY 12 | ELDEN RING | !socials", "someone")).toBe("DAY 12 | ELDEN RING");
  });

  it("keeps a title that is about the streamer, or is nothing but their name", () => {
    expect(shortTitle("Lirik finally beats Malenia | Elden Ring", "LIRIK")).toBe("Lirik finally beats Malenia");
    expect(shortTitle("@hiroaims", "hiroaims")).toBe("@hiroaims");
    expect(shortTitle("VALORANT LOVER?", "benzerraval")).toBe("VALORANT LOVER?");
  });
});
