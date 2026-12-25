/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { newStreams } from "./new-streams";
import type { StreamChannel } from "./stream-channels";
import type { ChannelStream } from "./stream-clips";

const NOW = Date.parse("2026-12-24T20:00:00Z");
const channel = (login: string): StreamChannel => ({ id: `twitch:${login}`, source: "twitch", login, name: login, picture: null, createdAt: "2026-12-01T00:00:00Z" });
const stream = (id: string, day: string | null, more: Partial<ChannelStream> = {}): ChannelStream => ({ id, source: "twitch", title: id, seconds: 3600, createdAt: day && `2026-12-${day}T12:00:00Z`, game: "", thumb: null, ...more });
const ids = (listings: Parameters<typeof newStreams>[0], count: number, skip: string[] = []) => newStreams(listings, (entry) => skip.includes(entry.id), count, NOW).map((entry) => entry.stream.id);

describe("new streams", () => {
  const daily = { channel: channel("daily"), streams: ["24", "23", "22", "21"].map((day) => stream(`daily-${day}`, day)) };
  const weekly = { channel: channel("weekly"), streams: [stream("weekly-18", "18"), stream("weekly-11", "11")] };

  it("gives every channel a place before a daily streamer takes the rest", () => {
    expect(ids([daily, weekly], 3)).toEqual(["daily-24", "daily-23", "weekly-18"]);
    expect(ids([daily, weekly], 1)).toEqual(["daily-24"]);
    expect(ids([daily, weekly], 10)).toEqual(["daily-24", "daily-23", "daily-22", "daily-21", "weekly-18", "weekly-11"]);
  });

  it("moves on to the next one when a stream is already dealt with", () => {
    expect(ids([daily, weekly], 2, ["daily-24", "weekly-18"])).toEqual(["daily-23", "weekly-11"]);
  });

  it("leaves out what is live, older than two weeks or undated", () => {
    expect(ids([{ channel: channel("a"), streams: [stream("live", "24", { live: true }), stream("old", "09"), stream("undated", null), stream("fine", "12")] }], 5)).toEqual(["fine"]);
  });
});
