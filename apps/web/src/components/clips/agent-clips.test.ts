import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ClipEdit, ClipStream } from "@/lib/clip-studio";

/** Clip Studio's saved streams, as the browser keeps them. */
let saved: ClipStream[] = [];
vi.mock("@/lib/clip-studio", async (actual) => ({
  ...(await actual<typeof import("@/lib/clip-studio")>()),
  loadStreams: async () => structuredClone(saved),
  saveStream: async (_user: string, stream: ClipStream) => {
    saved = [structuredClone(stream), ...saved.filter((entry) => entry.video.id !== stream.video.id)];
  },
}));

const scans: { link: string }[] = [];
let running: { link: string; video: { id: string; title: string } | null } | null = null;
vi.mock("./background-scan", () => ({
  runningScan: () => running,
  scanStarting: () => false,
  scanFailure: () => "",
  startScan: async (_user: string, request: { link: string }) => {
    scans.push(request);
    return null;
  },
}));

let out: { code: string } | null = null;
vi.mock("@/lib/clips-allowance", () => ({ clipsOut: () => out, clipsOutTitle: (info: { code: string }) => (info.code === "clips_month_spent" ? "You've used this month's stream scans" : "?") }));

/** Looking for the facecam waits for this, so a test can change the clip on the page meanwhile. */
let looked: () => void = () => {};
vi.mock("./clip-media", () => ({ clipMedia: async () => ({ file: new File(["v"], "stream.mp4"), at: (seconds: number) => seconds }) }));
vi.mock("@/lib/facecam-find", () => ({
  findStreamLook: () => new Promise((resolve) => (looked = () => resolve({ layout: "split", crops: { facecam: { x: 0, y: 0, width: 0.2, height: 0.2 } } }))),
}));
vi.mock("./clip-actions", () => ({
  clipExportSettings: () => undefined,
  clipProject: async (_video: unknown, _clip: ClipEdit, remember: (made: NonNullable<ClipEdit["project"]>) => void) => {
    remember({ key: "project-1", made: "m", fps: 30 });
    return { project: {}, key: "project-1", fps: 30 };
  },
}));
vi.mock("@/projects/post-export", () => ({
  exportProjectVideo: async () => ({ file: new File(["mp4"], "out.mp4", { type: "video/mp4" }) }),
}));
vi.mock("@/lib/media-library", () => ({ addToLibrary: async (files: File[]) => ({ added: [{ id: "m1", name: files[0]!.name, duration: 25.04 }], existing: [], problems: [] }) }));
vi.mock("./clip-templates", () => ({ templateForNewClips: () => undefined }));
vi.mock("@/lib/clip-templates", () => ({ loadClipTemplates: () => {}, styledLook: (look: unknown) => look }));
vi.mock("@/lib/clip-words", () => ({ loadClipWords: () => {}, listenedFor: () => [], chatCommands: () => [{ text: "!clip" }] }));

const { exportClip, findClips } = await import("./agent-clips");

const VOD = "2940471411";
const clip = { id: "c1", title: "No way", caption: "#gta", start: 3725, end: 3750, score: 88, looked: false, layout: "blurred", crops: {}, range: { start: 3700, end: 3760 } } as unknown as ClipEdit;
const stream = (): ClipStream => ({ video: { id: VOD, title: "GTA RP", channel: "LIRIK", login: "lirik", game: "GTA V", seconds: 3600 * 2, source: "twitch" }, clips: [structuredClone(clip)], createdAt: 1, updatedAt: 1 });
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  saved = [];
  scans.length = 0;
  running = null;
  out = null;
});

describe("findClips", () => {
  it("gives a stream already in Clip Studio back without scanning it again", async () => {
    saved = [stream()];
    const found = await findClips("u1", `https://www.twitch.tv/videos/${VOD}`);
    expect(scans).toEqual([]);
    expect(found.clips).toEqual([{ id: "c1", title: "No way", at: "1:02:05", seconds: 25, virality: 88, caption: "#gta" }]);
  });

  it("won't start a second stream while another is being scanned", async () => {
    running = { link: "https://www.twitch.tv/videos/1", video: { id: "1", title: "Other stream" } };
    await expect(findClips("u1", `https://www.twitch.tv/videos/${VOD}`)).rejects.toThrow(/already finding clips in "Other stream"/);
    expect(scans).toEqual([]);
  });

  it("says the month's scans are used up when Clip Studio refuses for the plan", async () => {
    out = { code: "clips_month_spent" };
    await expect(findClips("u1", `https://www.twitch.tv/videos/${VOD}`)).rejects.toThrow("You've used this month's stream scans");
    expect(scans).toHaveLength(1);
  });
});

describe("exportClip", () => {
  it("keeps what the person changed on the page while the clip was being made", async () => {
    saved = [stream()];
    const made = exportClip("u1", "c1", new AbortController().signal);
    await settle();
    // Meanwhile, on the Clip Studio page.
    const onPage = saved[0]!;
    onPage.clips[0]!.title = "Renamed on the page";
    saved = [onPage];
    looked();

    expect(await made).toEqual({ id: "m1", name: "No way.mp4", seconds: 25, caption: "#gta" });
    const kept = saved[0]!.clips[0]!;
    expect(kept.title).toBe("Renamed on the page");
    expect(kept).toMatchObject({ looked: true, layout: "split", project: { key: "project-1" } });
  });
});
