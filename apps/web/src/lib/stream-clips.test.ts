/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/guest", () => ({ askForAccount: () => {}, inGuestMode: () => false }));
vi.mock("@/lib/clips-allowance", () => ({ clipsOutTitle: () => "", showClipsOut: () => null }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) } } }));

const { ClipsRefused, fetchStretch } = await import("./stream-clips");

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
});
