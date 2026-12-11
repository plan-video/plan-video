/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/stream-clips", () => ({ ClipsRefused: Error, refusal: vi.fn(), token: vi.fn() }));

import { CHAT_DELAY, chatStretch, chatTimes, filterStreamChat, hasChatReplay } from "./stream-chat";

describe("stream chat", () => {
  it("reads a stretch that covers the clip, holds still through small trims, and stays within what the service reads", () => {
    expect(chatStretch(1012.4, 1040)).toEqual({ from: 990, to: 1065 });
    expect(chatStretch(1008, 1046)).toEqual({ from: 990, to: 1065 });
    expect(chatStretch(5, 30)).toEqual({ from: 0, to: 45 });
    const long = chatStretch(1000, 1200);
    expect(long.to - long.from).toBe(180);
  });

  it("finds messages by what they say or who wrote them, and leaves out bots, commands and links", () => {
    const chat = [
      { name: "Viewer", text: "NO WAY he hit that" },
      { name: "Nightbot", text: "Follow on X" },
      { name: "my_clip_bot", text: "clipped!" },
      { name: "fan", text: "!clip" },
      { name: "fan", text: "check www.example.com" },
      { name: "hiro", text: "no shot" },
      { name: "daarius25", text: "daarius25 watched 7 consecutive streams and sparked a watch streak!" },
      { name: "fan", text: "fan subscribed at Tier 1. They've subscribed for 3 months!" },
    ];
    expect(filterStreamChat(chat, { search: "", hideNoise: true }).map((message) => message.text)).toEqual(["NO WAY he hit that", "no shot"]);
    expect(filterStreamChat(chat, { search: "clip", hideNoise: false })).toHaveLength(2);
    expect(filterStreamChat(chat, { search: "clip", hideNoise: true })).toHaveLength(0);
    expect(filterStreamChat(chat, { search: "  hiro  shot ", hideNoise: true })).toEqual([{ name: "hiro", text: "no shot" }]);
  });

  it("shows each message as long before it was typed as chat takes to react, spreading those Twitch puts in one second", () => {
    expect(CHAT_DELAY).toBe(6);
    expect(chatTimes([{ t: 100 }, { t: 100 }, { t: 101 }, { t: 102.5 }, { t: 102.75 }])).toEqual([94, 94.5, 95, 96.5, 96.75]);
  });

  it("reads chat only for past broadcasts, not viewers' clips or uploads", () => {
    expect(["2953997525", `kick:adinross-${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}`, "yt:abcdefghijk"].every(hasChatReplay)).toBe(true);
    expect(["twclip:Slug", "kickclip:clip_1", "chat", "uploads"].some(hasChatReplay)).toBe(false);
  });
});
