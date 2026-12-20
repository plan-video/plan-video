/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { DEFAULT_CHAT_LOOK, chatBox, chatLookOf, chatPlaceAt, chatShown, layOut, nameColorOf, type ChatLook, type VideoMessage } from "./vod-chat-draw";

/** Every letter 7 px wide, a space 4, as a stand-in for Inter at 14 px. */
const ctx = { font: "", measureText: (text: string) => ({ width: [...text].reduce((sum, letter) => sum + (letter === " " ? 4 : 7), 0) }) };
const pictures = { hasBadge: (id: string) => id !== "unknown/1" };
const message = (over: Partial<VideoMessage> = {}): VideoMessage => ({ id: "m", t: 0, name: "ana", login: "ana", color: "#FF7F50", badges: [], parts: [{ text: "hi" }], ...over });
const lay = (over: Partial<VideoMessage> = {}, look: ChatLook = DEFAULT_CHAT_LOOK) => layOut(ctx, message(over), look, pictures);

describe("chat drawn as Twitch draws it", () => {
  it("puts badges Twitch knows before the name, then a colon, 4 px, and the words", () => {
    const laid = lay({ badges: ["moderator/1", "unknown/1", "subscriber/3"], parts: [{ text: "gg " }, { text: "Kappa", emote: "25" }] });
    expect(laid.placed.map((token) => [token.kind, token.x, "text" in token ? token.text : token.id])).toEqual([
      ["badge", 0, "moderator/1"],
      ["badge", 21, "subscriber/3"],
      ["text", 42, "ana"],
      ["text", 63, ":"],
      ["text", 74, "gg"],
      ["text", 88, " "],
      ["emote", 92, "25"],
    ]);
    expect(laid.height).toBe(30);
    expect(lay({ badges: ["moderator/1"] }, { ...DEFAULT_CHAT_LOOK, badges: false }).placed[0]).toMatchObject({ kind: "text", text: "ana" });
  });

  it("adds the login when the name is in another script, and wraps between words, or inside one too long for a line", () => {
    expect(lay({ name: "林玖_", login: "nin09jer" }).placed.map((token) => ("text" in token ? token.text : "")).slice(0, 2)).toEqual(["林玖_", " (nin09jer)"]);
    const words = lay({ parts: [{ text: "a".repeat(30) + " " + "b".repeat(20) }] });
    expect(words.placed.filter((token) => token.kind === "text" && !token.space).map((token) => [token.line, "text" in token ? token.text.length : 0])).toEqual([
      [0, 3],
      [0, 1],
      [0, 30],
      [1, 20],
    ]);
    const long = lay({ parts: [{ text: "x".repeat(100) }] });
    expect(long.placed.filter((token) => "text" in token && token.text.startsWith("x")).map((token) => token.line)).toEqual([0, 1, 2]);
    expect(long.height).toBe(70);
  });

  it("shows the newest messages of the last 30 seconds that fit the panel, none from ahead", () => {
    const all = Array.from({ length: 12 }, (_, i) => ({ ...message({ id: String(i) }), at: i }));
    const ids = (now: number) => chatShown(all, now, (one) => ({ ...lay(one), message: one })).map((laid) => laid.message.id);
    expect(ids(2.5)).toEqual(["0", "1", "2"]);
    expect(ids(11)).toEqual(["4", "5", "6", "7", "8", "9", "10", "11"]);
    expect(ids(40)).toEqual(["11"]);
    expect(ids(41)).toEqual([]);
  });

  it("keeps the chat where it was put and inside the video, sized by its size, and reads saved looks safely", () => {
    expect(chatBox(DEFAULT_CHAT_LOOK)).toEqual({ x: 32, y: 1080 - 32 - 456, width: 646, height: 456 });
    expect(chatBox({ ...DEFAULT_CHAT_LOOK, x: 1, y: 0, size: "small" })).toEqual({ x: 1920 - 32 - 510, y: 32, width: 510, height: 360 });
    expect(chatBox({ ...DEFAULT_CHAT_LOOK, x: 0.5, y: 0.5, size: "small" })).toEqual({ x: (1920 - 510) / 2, y: (1080 - 360) / 2, width: 510, height: 360 });
    expect(chatLookOf({ badges: false, size: "huge", corner: "top-right" })).toEqual({ ...DEFAULT_CHAT_LOOK, badges: false, x: 1, y: 0 });
    expect(chatLookOf({ x: 0.25, y: 7, corner: "top-left" })).toEqual({ ...DEFAULT_CHAT_LOOK, x: 0.25, y: 1 });
    expect(chatLookOf(null)).toEqual(DEFAULT_CHAT_LOOK);
    // Dragged past the edge, it stops at it; anywhere else, it lands where it was let go.
    expect(chatPlaceAt("small", -400, 5000)).toEqual({ x: 0, y: 1 });
    expect(chatBox({ ...DEFAULT_CHAT_LOOK, size: "small", ...chatPlaceAt("small", 700, 200) })).toMatchObject({ x: 700, y: 200 });
  });

  it("gives names without a colour one of Twitch's own", () => {
    expect(nameColorOf({ color: "#123456", login: "x", name: "x" })).toBe("#123456");
    expect(nameColorOf({ color: "", login: "ana", name: "ana" })).toMatch(/^#[0-9A-F]{6}$/);
  });
});
