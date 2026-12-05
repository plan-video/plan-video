import { describe, expect, it, vi } from "vitest";

class ClipsRefused extends Error {
  constructor(
    message: string,
    readonly out: unknown = null,
  ) {
    super(message);
  }
}

type Options = { onAccepted?: () => void };
let answer: { accept(): void; refuse(error: Error): void } | null = null;
vi.mock("@/lib/stream-clips", () => ({
  ClipsRefused,
  stopScanning: async () => {},
  scanStream: (_link: string, options: Options) =>
    new Promise((_resolve, reject) => {
      answer = { accept: () => options.onAccepted?.(), refuse: reject };
    }),
}));
vi.mock("somoto", () => ({ toast: Object.assign(() => {}, { error: () => {} }) }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));
vi.mock("@/lib/clip-studio", () => ({}));
vi.mock("@/lib/clip-templates", () => ({}));
vi.mock("@/lib/i18n", () => ({ t: (text: string) => text }));
vi.mock("@/lib/scan-pace", () => ({ learnPace: () => {} }));
vi.mock("./clip-templates", () => ({}));
vi.mock("./scan-ready", () => ({}));

const { runningScan, scanFailure, scanStarting, startScan, stopScan } = await import("./background-scan");

const request = { link: "https://www.twitch.tv/videos/1", clipWords: [], chatCommands: [] };
const settle = () => new Promise((resolve) => setImmediate(resolve));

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
});
