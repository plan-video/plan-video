/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@supabase/supabase-js";

const shared = vi.hoisted(() => ({
  states: [] as { vod: string; state: string; title: string }[],
  checked: 0,
  toasts: [] as string[],
  tool: null as object | null,
}));

vi.mock("idb", () => ({ openDB: () => Promise.reject(new Error("no IndexedDB here")) }));
vi.mock("somoto", () => ({ toast: (said: string) => void shared.toasts.push(said) }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));
vi.mock("@/lib/i18n", () => ({ t: (text: string, values: Record<string, string> = {}) => text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "") }));
vi.mock("@/lib/social", () => ({ formatDuration: () => "", PLATFORM_IDS: [], socialPlatform: () => ({ name: "" }) }));
vi.mock("@/lib/social-connections", () => ({ socialConnections: () => [] }));
vi.mock("@/lib/time-zone", () => ({ timeZone: () => "UTC" }));
vi.mock("@/lib/workspaces", () => ({
  activeWorkspaceId: () => "w1",
  onWorkspaceChange: () => {},
  workspaceDatabase: (name: string) => name,
  workspaceKey: (key: string) => key,
  workspaceOwner: () => "u1",
}));
vi.mock("@/lib/agent-tools", () => ({
  CHANGING_TOOLS: new Set(["vod_moments"]),
  mediaReference: (id: string) => `media:${id}`,
  runAgentTool: async () => ({ text: JSON.stringify(shared.tool ?? { stream: { id: "111", title: "Demon mode" }, status: "listening", moments: [] }), error: false }),
}));
vi.mock("@/lib/vod-studio", () => ({
  hearingStates: async () => {
    shared.checked++;
    return shared.states;
  },
}));
vi.mock("@/lib/supabase", () => {
  // Every query answers "nothing", so chats stay in memory.
  const query: Record<string, unknown> = new Proxy({}, {
    get: (_, key) => (key === "then" ? (done: (value: unknown) => void) => done({ data: null, error: null }) : () => query),
  });
  return { supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) }, from: () => query } };
});

const { agentChat, chatItems, loadAgentChats, newAgentChat, sendToAgent } = await import("./agent-chat");

const listen = { type: "tool_use", id: "call1", name: "vod_moments", input: { stream: "111", listen: true } };
const said = (text: string) => ({ type: "text", text });

/** The model's turns, in order; a turn can wait on a promise the test holds. */
let turns: (object[] | Promise<object[]>)[] = [];
let asked: { messages: { role: string; content: { type: string; text?: string }[] }[] }[] = [];

function answer(content: object[]) {
  const done = { type: "done", content, stop_reason: content.some((block) => (block as { type: string }).type === "tool_use") ? "tool_use" : "end_turn" };
  return new Response(`${JSON.stringify(done)}\n`);
}

beforeEach(() => {
  vi.useFakeTimers();
  shared.states = [{ vod: "111", state: "hearing", title: "Demon mode" }];
  shared.checked = 0;
  shared.toasts = [];
  shared.tool = null;
  asked = [];
  turns = [];
  vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
    asked.push(JSON.parse(init.body) as (typeof asked)[number]);
    const next = turns.shift();
    if (!next) throw new Error("The model was asked more often than the test expected.");
    return answer(await next);
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  loadAgentChats({ id: "u1" } as User);
});

afterEach(() => {
  loadAgentChats(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const lastAsked = () => asked[asked.length - 1]!.messages.at(-1)!.content.map((block) => block.text ?? "").join("\n");

describe("a stream the Assistant started hearing", () => {
  it("carries the chat on by itself once the stream is heard", async () => {
    turns = [[listen], [said("I'll come back with its moments.")]];
    await sendToAgent("Scan the 9 Dec stream for moments");
    expect(asked).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(shared.checked).toBe(1);
    expect(asked).toHaveLength(2);

    shared.states = [{ vod: "111", state: "ready", title: "Demon mode" }];
    turns = [[said("It's heard. Here are its moments.")]];
    await vi.advanceTimersByTimeAsync(30_000);
    expect(asked).toHaveLength(3);
    expect(lastAsked()).toContain('Heard stream 111: "Demon mode"');
    expect(chatItems().map((item) => item.kind)).toEqual(["user", "answer", "heard", "answer"]);
    // Nobody is looking at the chat in this test, so a toast says so.
    expect(shared.toasts).toEqual(["Finished listening to Demon mode"]);

    // Told once.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(asked).toHaveLength(3);
  });

  it("waits for an answer under way to end before carrying on", async () => {
    turns = [[listen], [said("I'll come back with its moments.")]];
    await sendToAgent("Scan it");
    shared.states = [{ vod: "111", state: "ready", title: "Demon mode" }];

    let finish!: (content: object[]) => void;
    turns = [new Promise((resolve) => (finish = resolve))];
    const asking = sendToAgent("Meanwhile, what's on my calendar?");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(agentChat.busy).toBe(true);
    expect(asked).toHaveLength(3);

    finish([said("Nothing this week.")]);
    await asking;
    turns = [[said("It's heard.")]];
    await vi.advanceTimersByTimeAsync(30_000);
    expect(asked).toHaveLength(4);
    expect(lastAsked()).toContain("Heard stream 111");
  });

  it("only says so when another chat is open", async () => {
    turns = [[listen], [said("I'll come back with its moments.")]];
    await sendToAgent("Scan it");
    newAgentChat();
    shared.states = [{ vod: "111", state: "failed", title: "Demon mode" }];
    await vi.advanceTimersByTimeAsync(30_000);
    expect(asked).toHaveLength(2);
    expect(agentChat.messages).toEqual([]);
    expect(shared.toasts).toEqual(["Couldn't listen to Demon mode"]);
  });
});

describe("moments in the chat", () => {
  const found = (id: string, start: string, end: string, asked: string | null = null) => ({ id, title: `Moment ${id}`, start, end, watch: `https://www.twitch.tv/videos/111?t=${id}`, asked });

  it("draws the moments a heard stream has under the answer, or only those found for a question", async () => {
    shared.tool = {
      stream: { id: "111", title: "Demon mode" },
      status: "ready",
      moments: [found("m1", "0:16:02", "0:20:00"), found("m2", "1:00:00", "1:05:30", "the referees"), found("bad", "0:30:00", "0:29:00")],
    };
    turns = [[{ ...listen, input: { stream: "111" } }], [said("Two moments.")]];
    await sendToAgent("Show me its moments");
    const answer = chatItems().find((item) => item.kind === "answer");
    expect(answer?.kind === "answer" && answer.moments).toEqual([
      {
        vod: "111",
        title: "Demon mode",
        moments: [
          { id: "m1", title: "Moment m1", start: 962, end: 1200, watch: "https://www.twitch.tv/videos/111?t=m1" },
          { id: "m2", title: "Moment m2", start: 3600, end: 3930, watch: "https://www.twitch.tv/videos/111?t=m2" },
        ],
      },
    ]);

    turns = [[{ ...listen, id: "call2", input: { stream: "111", ask: "  the   referees" } }], [said("Found it.")]];
    await sendToAgent("When does he talk about the referees?");
    const second = chatItems().filter((item) => item.kind === "answer")[1];
    expect(second?.kind === "answer" && second.moments[0]!.moments.map((moment) => moment.id)).toEqual(["m2"]);
  });

  it("draws nothing while the stream is still being heard", async () => {
    turns = [[listen], [said("I'll come back.")]];
    await sendToAgent("Scan it");
    const answer = chatItems().find((item) => item.kind === "answer");
    expect(answer?.kind === "answer" && answer.moments).toEqual([]);
  });
});
