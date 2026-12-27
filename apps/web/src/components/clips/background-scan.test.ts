import { describe, expect, it, vi } from "vitest";

class ClipsRefused extends Error {
  constructor(
    message: string,
    readonly out: unknown = null,
  ) {
    super(message);
  }
}

type Early = { start: number; title: string; words: string[]; quiet?: string[] };
type Options = { onAccepted?: () => void; onClip?: (clip: Early) => void; onWords?: (words: Omit<Early, "title">) => void; onScan?: (id: string) => void; onQueued?: (queued: { id: string; ahead: number }) => void };
type Answer = { link: string; options: Options; accept(): void; queue(id: string): void; finish(result: unknown): void; refuse(error: Error): void };
let answer: Answer | null = null;
const asked: Answer[] = [];
const server = { scans: { scan: null, queue: [], found: [] } as unknown, removed: [] as string[], stopped: [] as (string | undefined)[] };
const saved: { video: { id: string }; clips: { picks?: unknown }[] }[] = [];
vi.mock("@/lib/stream-clips", () => ({
  ClipsRefused,
  stopScanning: async (id?: string) => void server.stopped.push(id),
  readScans: async () => structuredClone(server.scans),
  // Like the real one, the answer takes a moment, and the server lists the scan until then.
  removeScan: async (id: string) => {
    await new Promise((resolve) => setImmediate(resolve));
    server.removed.push(id);
    const scans = server.scans as { found: { id: string }[] };
    scans.found = scans.found.filter((row) => row.id !== id);
  },
  scanStream: (link: string, options: Options) =>
    new Promise((resolve, reject) => {
      answer = {
        link,
        options,
        accept: () => (options.onAccepted?.(), options.onScan?.(`scan of ${link}`)),
        queue: (id) => (options.onQueued?.({ id, ahead: 1 }), resolve(null)),
        finish: resolve,
        refuse: reject,
      };
      asked.push(answer);
    }),
}));
const toasts: string[] = [];
vi.mock("somoto", () => ({ toast: Object.assign((said: string) => void toasts.push(said), { error: () => {} }) }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));
let before: { video: { id: string }; unscanned?: true; clips: object[]; createdAt: number }[] = [];
vi.mock("@/lib/clip-studio", () => ({
  loadStreams: async () => before,
  saveStream: async (_user: string, stream: (typeof saved)[number]) => void saved.push(stream),
  clipFromMoment: (moment: unknown) => moment,
  foundAgain: (before: unknown[], found: unknown[]) => [...before, ...found],
  heardOf: () => undefined,
  mergeHeard: () => undefined,
}));
// The settings hold whatever was picked last, which is never what an earlier stream was asked with.
vi.mock("@/lib/clip-templates", () => ({
  loadClipTemplates: () => {},
  applyLook: (clip: unknown) => clip,
  applyStylePicks: (clip: object, picks: unknown) => ({ ...clip, picks }),
  scanSettings: () => ({ streamer: "", channel: "", about: "she/her", writing: "Hype", language: "de", captions: "neon", title: "heavy" }),
}));
vi.mock("@/lib/i18n", () => ({ t: (text: string) => text }));
vi.mock("@/lib/scan-pace", () => ({ learnPace: () => {} }));
const template = vi.fn<() => object | null>(() => null);
vi.mock("./clip-templates", () => ({ templateForNewClips: () => template() }));
const justFound = vi.fn();
vi.mock("./scan-ready", () => ({ setJustFoundStream: (_user: string, id: string) => justFound(id), setReadyStream: () => {}, openReadyStream: () => {} }));

const { followQueue, queuedScans, runningScan, scanChoices, scanFailure, scanStarting, startScan, stopScan, takeFoundStreams } = await import("./background-scan");

const request = { link: "https://www.twitch.tv/videos/1", clipWords: [], chatCommands: [] };
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("scanChoices", () => {
  it("starts new clips with the styles used last, unless a template is set for them, and leaves out a voice, language and notes picked in earlier versions", () => {
    expect(scanChoices("u1", true)).toEqual({ writing: { own: true }, styles: { captions: "neon", title: "heavy" } });
    template.mockReturnValueOnce({ name: "Mine" });
    expect(scanChoices("u1")).toEqual({ writing: {} });
  });
});

describe("startScan", () => {
  it("shows a refused scan as starting, never as running", async () => {
    const done = startScan("u1", request);
    await settle();
    expect(scanStarting()).toBe(true);
    expect(runningScan()).toBeNull();
    answer!.refuse(new ClipsRefused("You've used your free stream scan", { code: "clips_free_spent" }));
    await done;
    expect(runningScan()).toBeNull();
    expect(scanStarting()).toBe(false);
    expect(scanFailure()).toBe("");
  });

  it("shows the scan as running once the server takes it", async () => {
    const done = startScan("u1", request);
    await settle();
    answer!.accept();
    expect(runningScan()?.link).toBe(request.link);
    expect(scanStarting()).toBe(false);
    stopScan();
    answer!.refuse(new DOMException("aborted", "AbortError"));
    await done;
    expect(runningScan()).toBeNull();
    // Stop names the scan it was pressed on: by the time it arrives, the next stream may be the one running.
    expect(server.stopped).toEqual([`scan of ${request.link}`]);
  });

  it("starts only one scan while the first is waiting for the server", async () => {
    const first = startScan("u1", request);
    await settle();
    const held = answer;
    void startScan("u1", request);
    await settle();
    expect(answer).toBe(held);
    held!.refuse(new ClipsRefused("Nope"));
    await first;
  });

  it("queues a stream behind the running scan instead of dropping it, styles the first one's clips as it was asked, and clears the scan once they're saved", async () => {
    asked.length = 0;
    saved.length = 0;
    const first = startScan("u1", { ...request, styles: { captions: "yellow", title: "comic" } });
    await settle();
    asked[0].accept();
    server.scans = { scan: null, queue: [{ id: "q2", link: "https://www.twitch.tv/videos/2", find: "both" }], found: [] };
    const second = startScan("u1", { ...request, link: "https://www.twitch.tv/videos/2", styles: { captions: "neon", title: "heavy" } });
    await settle();
    expect(asked.map((call) => call.link)).toEqual([request.link, "https://www.twitch.tv/videos/2"]);
    asked[1].queue("q2");
    await second;
    expect(queuedScans().map((entry) => entry.id)).toEqual(["q2"]);
    expect(runningScan()?.link).toBe(request.link);

    // The server lists a finished scan until the page says it's saved: it's saved once, not again from that list.
    const result = { video: { id: "1" }, moments: [{ title: "No way" }] };
    server.scans = { scan: null, queue: [], found: [{ id: "q1", link: request.link, find: "both", clipWords: [], chatCommands: [], result }] };
    server.removed.length = 0;
    asked[0].finish({ id: "q1", ...result });
    await first;
    await settle();
    await settle();
    expect(saved.map((stream) => stream.clips.map((clip) => clip.picks))).toEqual([[{ captions: "yellow", title: "comic" }]]);
    expect(server.removed).toEqual(["q1"]);
    expect(runningScan()).toBeNull();
  });
});

describe("a stream opened before its first scan", () => {
  const scanOf = async (moments: object[]) => {
    asked.length = saved.length = toasts.length = 0;
    justFound.mockClear();
    server.scans = { scan: null, queue: [], found: [] };
    const done = startScan("u1", request);
    await settle();
    asked[0].accept();
    asked[0].finish({ video: { id: "1" }, moments });
    await done;
  };

  it("counts as found for the first time, keeps the clips made by hand, and is a rescan only after that", async () => {
    before = [{ video: { id: "1" }, unscanned: true, clips: [{ title: "Mine" }], createdAt: 5 }];
    await scanOf([]);
    expect(toasts).toEqual([]);
    await scanOf([{ title: "No way" }]);
    expect(justFound).toHaveBeenCalledWith("1");
    expect(saved[0]).toMatchObject({ clips: [{ title: "Mine" }, { title: "No way" }], createdAt: 5 });
    expect(saved[0]).not.toHaveProperty("unscanned");

    before = [{ video: { id: "1" }, clips: [], createdAt: 5 }];
    await scanOf([{ title: "No way" }]);
    expect(justFound).not.toHaveBeenCalled();
    await scanOf([]);
    expect(toasts).toEqual(["No new clips were found"]);
    before = [];
  });
});

describe("a clip edited while the scan still runs", () => {
  it("has the better words once they're heard, and is kept with changes the page hadn't saved yet when the scan ends", async () => {
    asked.length = saved.length = 0;
    server.scans = { scan: null, queue: [], found: [] };
    before = [{ video: { id: "1" }, unscanned: true, clips: [], createdAt: 5 }];
    const taken: object[] = [];
    const leave = takeFoundStreams(
      (stream) => taken.push(...stream.clips),
      () => (before = [{ ...before[0], clips: [{ title: "Being edited" }] }]),
    );
    const done = startScan("u1", request);
    await settle();
    asked[0].accept();
    asked[0].options.onClip!({ start: 10, title: "One", words: ["terse and"] });
    asked[0].options.onClip!({ start: 90, title: "Two", words: ["way"] });
    asked[0].options.onWords!({ start: 10, words: ["Tarzaned"] });
    expect(runningScan()?.clips).toEqual([{ start: 10, title: "One", words: ["Tarzaned"] }, { start: 90, title: "Two", words: ["way"] }]);
    asked[0].finish({ video: { id: "1" }, moments: [{ title: "No way" }] });
    await done;
    leave();
    expect(taken).toEqual([{ title: "Being edited" }, { title: "No way", picks: {} }]);
    before = [];
  });
});

describe("followQueue", () => {
  it("saves the clips of scans that finished with no page open, each in the styles it was queued with, clears each, and joins the one running as it was asked", async () => {
    asked.length = 0;
    saved.length = 0;
    server.removed = [];
    server.scans = {
      scan: { id: "r", link: "https://www.twitch.tv/videos/9", clipWords: [], chatCommands: [], find: "both", writing: { streamer: "Tarik", own: false } },
      queue: [{ id: "w", link: "https://www.twitch.tv/videos/10", find: "both" }],
      found: [
        { id: "f1", link: "https://www.twitch.tv/videos/7", find: "both", clipWords: [], chatCommands: [], styles: { captions: "own:1", title: "none" }, result: { video: { id: "7", title: "Seven" }, moments: [{ title: "A" }] } },
        { id: "f2", link: "https://www.twitch.tv/videos/8", find: "both", clipWords: [], chatCommands: [], error: { status: 500, error: "No" } },
        // Queued with nothing picked: its clips keep how new clips start.
        { id: "f3", link: "https://www.twitch.tv/videos/6", find: "both", clipWords: [], chatCommands: [], result: { video: { id: "6", title: "Six" }, moments: [{ title: "B" }] } },
      ],
    };
    await followQueue("u1");
    await settle();
    expect(saved.map((stream) => [stream.video.id, stream.clips.map((clip) => clip.picks)])).toEqual([
      ["7", [{ captions: "own:1", title: "none" }]],
      ["6", [{}]],
    ]);
    expect(server.removed).toEqual(["f1", "f2", "f3"]);
    expect(queuedScans().map((entry) => entry.id)).toEqual(["w"]);
    expect(asked.map((call) => call.link)).toEqual(["https://www.twitch.tv/videos/9"]);
    asked[0].accept();
    expect(runningScan()?.writing).toEqual({ streamer: "Tarik", own: false });
    asked[0].refuse(new DOMException("aborted", "AbortError"));
    stopScan();
  });
});
