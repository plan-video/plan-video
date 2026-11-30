/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/account-sync-bus", () => ({ queueAccountSync: () => {} }));
const stored = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) });

const { addChatCommand, chatCommands, chatCommandsKey, isChatCommand, loadClipWords, removeChatCommand } = await import("./clip-words");

describe("chat commands", () => {
  it("start as !clip, keep it when the first own one is added, and come back to it when all are removed", () => {
    loadClipWords("u1");
    expect(chatCommands().map((command) => command.text)).toEqual(["!clip"]);
    expect(addChatCommand("!clip this")).toBe(false);
    expect(addChatCommand("!CLIP")).toBe(false);
    expect(addChatCommand(" !clipThis ")).toBe(true);
    expect(chatCommands().map((command) => command.text)).toEqual(["!clip", "!clipThis"]);
    expect(addChatCommand("!clipthis")).toBe(false);
    removeChatCommand("!clip");
    expect(chatCommands().map((command) => command.text)).toEqual(["!clipThis"]);
    // What's saved is what syncs to the account.
    expect(JSON.parse(stored.get(chatCommandsKey("u1"))!).every(isChatCommand)).toBe(true);
    removeChatCommand("!clipthis");
    expect(chatCommands().map((command) => command.text)).toEqual(["!clip"]);
  });

  it("stop at five", () => {
    loadClipWords("u2");
    for (const name of ["a", "b", "c", "d"]) expect(addChatCommand(`!${name}`)).toBe(true);
    expect(chatCommands()).toHaveLength(5);
    expect(addChatCommand("!e")).toBe(false);
  });
});
