/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {} }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) } } }));

const { CaptionsRanOut, TranscriptionRefused, transcribeAudio } = await import("./transcribe");
const { captionsOut, closeCaptionsOut } = await import("./caption-allowance");

const answer = (body: unknown) => vi.stubGlobal("fetch", async () => Response.json(body, { status: 402 }));
const refusal = () => transcribeAudio(new Blob([], { type: "audio/wav" })).then(() => null, (error: unknown) => error);

afterEach(() => {
  vi.unstubAllGlobals();
  closeCaptionsOut();
});

test("sends what a clip says it is, for its game's words, and nothing when it says nothing", async () => {
  const sent: Record<string, string>[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    sent.push(init.headers as Record<string, string>);
    return Response.json([]);
  });
  const audio = new Blob([], { type: "audio/wav" });
  await transcribeAudio(audio, { about: ["", "Çok iyi 😀 VALORANT.mp4", ...Array.from({ length: 300 }, (_, i) => `${i}`.padStart(300, "ş"))] });
  await transcribeAudio(audio, { about: ["", ""] });
  const about = sent[0]!["X-Caption-About"]!;
  expect(JSON.parse(decodeURIComponent(about))[0]).toBe("Çok iyi 😀 VALORANT.mp4");
  expect(about.length).toBeLessThan(8_000);
  expect(sent[1]).not.toHaveProperty("X-Caption-About");
});

describe("a refusal for being out of caption hours", () => {
  test("opens the dialog with what the server counted, instead of a failure", async () => {
    answer({ error: "This clip is 20 minutes long…", code: "captions_short", trial: false, allowance: 900, clip: 1200, left: 300 });
    const error = await refusal();
    expect(error).toBeInstanceOf(CaptionsRanOut);
    expect(captionsOut()).toEqual({ trial: false, allowance: 900, clip: 1200, left: 300 });
    expect((error as Error).message).toMatch(/20 minutes.*5 minutes/);
  });

  test("an answer it can't read stays an ordinary refusal with the server's words", async () => {
    answer({ error: "You've used this month's 10 hours of captions.", code: "captions_short", allowance: 36000 });
    const error = await refusal();
    expect(error).toBeInstanceOf(TranscriptionRefused);
    expect(error).not.toBeInstanceOf(CaptionsRanOut);
    expect((error as Error).message).toBe("You've used this month's 10 hours of captions.");
    expect(captionsOut()).toBeNull();
  });
});
