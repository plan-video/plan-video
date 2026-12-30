/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/stream-clips", () => ({ ClipsRefused: class extends Error {}, refusal: async () => new Error("refused"), token: async () => "t" }));

const { loadTwitch, twitchChannel, watchLiveClips } = await import("./twitch-live");

/** A response whose body arrives in these pieces, then ends. */
function streamed(pieces: string[]) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

afterEach(() => vi.unstubAllGlobals());

describe("watchLiveClips", () => {
  it("hears events however the network splits them, and opens again when the server ends the stream", async () => {
    const heard: unknown[] = [];
    let opened = 0;
    let reconnected!: () => void;
    const again = new Promise<void>((resolve) => (reconnected = resolve));
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(streamed([": open\n\ndata: {\"type\":\"clipping\",\"id\":\"twclip:A\",\"chat", "ter\":\"fan42\"}\n", "\n: beat\n\ndata: {\"type\":\"clip\",\"id\":\"twclip:A\"}\n\n"]))
      .mockImplementationOnce(async () => {
        reconnected();
        return new Response(null, { status: 204 });
      });
    vi.stubGlobal("fetch", fetch);
    vi.useFakeTimers();
    const stop = watchLiveClips((event) => heard.push(event), () => opened++);
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    // It ended at once, so it waits a moment before opening again.
    await vi.advanceTimersByTimeAsync(1_000);
    await again;
    vi.useRealTimers();
    expect(heard).toEqual([
      { type: "clipping", id: "twclip:A", chatter: "fan42" },
      { type: "clip", id: "twclip:A" },
    ]);
    expect(opened).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    stop();
  });

  it("gives up where no bot runs, so the page only polls", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    const stop = watchLiveClips(() => {}, () => {});
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetch).toHaveBeenCalledTimes(1);
    stop();
  });
});

it("whoever asks for the connected channel while it loads waits for it too", async () => {
  let answer!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
  vi.stubGlobal("fetch", fetch);
  void loadTwitch("u1");
  const seen = loadTwitch("u1").then(() => twitchChannel()?.login);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  answer(Response.json({ channel: { login: "lirik" } }));
  expect(await seen).toBe("lirik");
  expect(fetch).toHaveBeenCalledTimes(1);
});
