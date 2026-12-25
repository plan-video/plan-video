/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/lib/guest", () => ({ askForAccount: () => {}, inGuestMode: () => false }));
vi.mock("@/lib/clips-allowance", () => ({ clipsOutTitle: () => "", showClipsOut: () => null }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) } } }));

const { streamTrack } = await import("./stream-track");

afterEach(() => vi.unstubAllGlobals());

it("reads the sound again once a stream that was live turns out longer, even while it's being read", async () => {
  const asked: number[] = [];
  let answer!: () => void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  vi.stubGlobal("fetch", async (url: string) => {
    const seconds = Number(new URL(url, "http://page").searchParams.get("seconds"));
    asked.push(seconds);
    if (asked.length === 1) await held;
    const bars = btoa("a".repeat(seconds * 8));
    return new Response(`${JSON.stringify({ type: "bars", at: 0, bars })}\n${JSON.stringify({ type: "done", muted: [] })}\n`);
  });
  const track = streamTrack(undefined, { id: "1", title: "", seconds: 10, channel: "", login: "", game: "" });

  track.readSound(10);
  await vi.waitFor(() => expect(asked).toEqual([10]));
  track.readSound(30);
  answer();
  await vi.waitFor(() => expect(track.sound()).toMatchObject({ done: true, of: 30 }));
  expect(track.sound()!.bytes.length).toBe(240);

  track.readSound(30);
  track.readSound(40);
  await vi.waitFor(() => expect(track.sound()).toMatchObject({ done: true, of: 40 }));
  expect(asked).toEqual([10, 30, 40]);
});
