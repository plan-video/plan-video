/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { World } from "koota";

const editor = vi.hoisted(() => ({
  steps: [] as object[],
  ran: [] as string[],
  tool: (_name: string, _ctx: { pastChats(query: { chat?: string; search?: string }): Promise<string> }): Promise<{ text: string; images?: object[]; error: boolean }> => Promise.resolve({ text: "Done.", error: false }),
}));
type Row = { id: string; user_id: string; workspace: string; title: string; messages: { content: { content?: unknown }[]; sig?: string }[]; updated_at: string };
const kept = vi.hoisted(() => ({ here: new Map<string, Map<string, Row>>(), account: new Map<string, Row>(), slow: null as Promise<void> | null }));

vi.mock("@/lib/analytics", () => ({ track: () => {} }));
vi.mock("@/lib/i18n", () => ({ t: (text: string) => text }));
vi.mock("somoto", () => ({ toast: { error: () => {} } }));
vi.mock("idb", () => ({
  openDB: async (name: string) => {
    const rows = kept.here.get(name) ?? new Map<string, Row>();
    kept.here.set(name, rows);
    return {
      getAll: async () => [...rows.values()],
      get: async (_: string, id: string) => rows.get(id),
      put: async (_: string, row: Row) => void rows.set(row.id, row),
      delete: async (_: string, id: string) => void rows.delete(id),
    };
  },
}));
vi.mock("@/lib/supabase", () => {
  const from = () => {
    const tests: ((row: Row) => boolean)[] = [];
    let one = false;
    let removing = false;
    const query = {
      select: () => query,
      order: () => query,
      limit: () => query,
      eq: (column: keyof Row, value: string) => (tests.push((row) => row[column] === value), query),
      like: (column: keyof Row, pattern: string) => (tests.push((row) => String(row[column]).startsWith(pattern.slice(0, -1))), query),
      in: (column: keyof Row, values: string[]) => (tests.push((row) => values.includes(String(row[column]))), query),
      maybeSingle: () => ((one = true), query),
      delete: () => ((removing = true), query),
      upsert: async (row: Row) => (kept.account.set(row.id, row), { error: null }),
      then: async (done: (value: object) => void) => {
        await kept.slow;
        const rows = [...kept.account.values()].filter((row) => tests.every((test) => test(row)));
        if (removing) for (const row of rows) kept.account.delete(row.id);
        done({ data: one ? (rows[0] ?? null) : rows, error: null });
      },
    };
    return query;
  };
  return { supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) }, from } };
});
vi.mock("@/ai-editor/assistant-tools", () => ({
  stateForContext: () => "Video: 1080x1920",
  runAssistantTool: (ctx: Parameters<typeof editor.tool>[1], name: string) => {
    editor.ran.push(name);
    return editor.tool(name, ctx);
  },
}));
vi.mock("@/engine/history", () => ({
  getEditHistory: () => ({
    lastStep: () => editor.steps.at(-1) ?? null,
    undoTo: (step: object | null) => void editor.steps.splice(step ? editor.steps.indexOf(step) + 1 : 0),
  }),
}));

const { canTakeBack, deleteSavedChat, editorChat, editorChatItems, loadEditorChats, newEditorChat, openEditorChat, openSavedChat, retryEditorChat, sendToEditorChat, stopEditorChat, takeBack } = await import("./editor-chat");

type Sent = { role: string; sig?: string; content: { type: string; text?: string; content?: unknown; is_error?: boolean }[] }[];
let sent: Sent[] = [];
let replies: (object | (() => Promise<Response>))[] = [];

const said = (text: string) => ({ content: [{ type: "text", text }], stop_reason: "end_turn", sig: "s" });
const calls = (...names: string[]) => ({ content: names.map((name, index) => ({ type: "tool_use", id: `${name}${index}`, name, input: {} })), stop_reason: "tool_use", sig: "s" });

let close: () => void;

beforeEach(() => {
  editor.steps = [];
  editor.ran = [];
  editor.tool = async () => ({ text: "Done.", error: false });
  sent = [];
  for (const rows of kept.here.values()) rows.clear();
  kept.account.clear();
  kept.slow = null;
  replies = [];
  vi.stubGlobal("fetch", async (url: string, init: { body: string; signal: AbortSignal }) => {
    expect(url).toBe("/api/agent/editor");
    sent.push((JSON.parse(init.body) as { messages: Sent }).messages);
    const reply = replies.shift()!;
    return typeof reply === "function" ? reply() : new Response(`${JSON.stringify({ type: "done", ...reply })}\n`);
  });
  close = openEditorChat({ world: {} as World, dir: "p", projectId: "p", projectName: () => "My <b>video</b>", captionScene: async () => true, emoteChannel: async () => null });
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

describe("the editor's chat", () => {
  it("runs the calls, answers, and takes the whole answer back at once", async () => {
    const mine = {};
    editor.steps = [mine];
    editor.tool = async (name) => {
      editor.steps.push({ name });
      return { text: "Done.", error: false };
    };
    replies = [calls("cut_video", "add_effect"), said("Cut it.")];
    await sendToEditorChat("Cut this");

    expect(editor.ran).toEqual(["cut_video", "add_effect"]);
    expect(sent[1]!.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(sent[1]![1]!.sig).toBe("s");
    expect(sent[0]![0]!.content[0]!.text).not.toContain("<b>");
    const [, answer] = editorChatItems();
    expect(answer).toMatchObject({ kind: "answer", parts: [{ status: "done" }, { status: "done" }, { text: "Cut it." }] });

    const { key } = answer as { key: string };
    expect(canTakeBack(key)).toBe(true);
    // Something done by hand since would be lost with it.
    editor.steps.push({});
    expect(canTakeBack(key)).toBe(false);
    editor.steps.pop();
    takeBack(key);
    expect(editor.steps).toEqual([mine]);
    replies = [said("Sure.")];
    await sendToEditorChat("Something else");
    expect(sent[2]!.at(-1)!.content[0]!.text).toContain("undid");
  });

  it("offers nothing to take back for an answer that changed nothing", async () => {
    replies = [calls("get_editor_state"), said("It's 0:19 long.")];
    await sendToEditorChat("How long is it?");
    expect(canTakeBack((editorChatItems()[1] as { key: string }).key)).toBe(false);
  });

  it("runs no call of a reply that was cut off", async () => {
    replies = [{ ...calls("delete_elements"), stop_reason: "max_tokens" }];
    await sendToEditorChat("Tidy up");
    expect(editor.ran).toEqual([]);
    expect(editorChat.error).toContain("too long");
  });

  it("stops between calls, and the next message still answers every call", async () => {
    editor.tool = async () => {
      stopEditorChat();
      return { text: "Done.", error: false };
    };
    replies = [calls("cut_video", "delete_elements")];
    await sendToEditorChat("Cut it all");
    expect(editor.ran).toEqual(["cut_video"]);
    expect(editorChat).toMatchObject({ busy: false, error: null });
    replies = [said("Okay.")];
    await sendToEditorChat("Never mind");
    expect(sent[1]!.at(-1)!.content.map((block) => block.type)).toEqual(["tool_result", "tool_result", "text", "text"]);
  });

  it("drops an answer that lands after the project closed", async () => {
    let land!: (response: Response) => void;
    const asked = new Promise<void>((resolve) => {
      replies = [() => new Promise<Response>((done) => {
        land = done;
        resolve();
      })];
    });
    const turn = sendToEditorChat("Cut it");
    await asked;
    close();
    const other = openEditorChat({ world: {} as World, dir: "q", projectId: "q", projectName: () => "Other", captionScene: async () => true, emoteChannel: async () => null });
    land(new Response(`${JSON.stringify({ type: "done", ...calls("delete_elements") })}\n`));
    await turn;
    expect(editor.ran).toEqual([]);
    expect(editorChat).toMatchObject({ messages: [], busy: false, error: null });
    other();
  });

  it("asks again after an error without repeating the message", async () => {
    replies = [async () => new Response(JSON.stringify({ error: "Busy." }), { status: 503 })];
    await sendToEditorChat("Add captions");
    expect(editorChat.error).toBe("Busy.");
    replies = [said("Done.")];
    await retryEditorChat();
    expect(sent[1]).toEqual(sent[0]);
    expect(editorChat.error).toBeNull();
  });
});

const openProject = (id: string, name = id) => openEditorChat({ world: {} as World, dir: id, projectId: id, projectName: () => name, captionScene: async () => true, emoteChannel: async () => null });
const firstContext = (messages: Sent) => messages[0]!.content[0]!.text!;

describe("chats kept", () => {
  it("opens the project's last chat again, without its pictures, and carries it on", async () => {
    await loadEditorChats("me");
    editor.tool = async () => ({ text: "The video at 1 s.", images: [{ type: "image", source: {} }], error: false });
    replies = [calls("look_at_frames"), said("A cat.")];
    await sendToEditorChat("What's in it?");
    close();
    expect(editorChat).toMatchObject({ messages: [], list: [], id: null });

    close = openProject("p");
    await loadEditorChats("me");
    expect(editorChatItems()).toMatchObject([{ text: "What's in it?" }, { parts: [{ name: "look_at_frames", status: "done" }, { text: "A cat." }] }]);
    expect(editorChat.list).toMatchObject([{ title: "What's in it?", here: true }]);
    replies = [said("Black.")];
    await sendToEditorChat("What colour?");
    expect(JSON.stringify(sent[2])).not.toContain('"image"');
    expect(sent[2]![1]!.sig).toBe("s");
    expect(kept.account.size).toBe(1);
  });

  it("starts a chat in another project knowing the earlier ones, and reads them in full when asked", async () => {
    await loadEditorChats("me");
    replies = [calls("add_styled_text"), said("Added it.")];
    await sendToEditorChat("My titles are always yellow");
    const { id } = editorChat;
    close();

    close = openProject("q");
    await loadEditorChats("me");
    expect(editorChat.messages).toEqual([]);
    let read = "";
    editor.tool = async (_, ctx) => {
      read = await ctx.pastChats({ search: "YELLOW" });
      read += await ctx.pastChats({ chat: id! });
      return { text: read, error: false };
    };
    replies = [calls("past_chats"), said("Done."), said("Sure.")];
    await sendToEditorChat("Add a title");
    expect(firstContext(sent[2]!)).toContain("My titles are always yellow");
    // What someone's file or project is called can't pass for the end of the context.
    expect(firstContext(sent[2]!)).not.toContain("<b>");
    expect(read).toContain(`Chat ${id}`);
    expect(read).toContain("You did add_styled_text");
    // The open chat isn't an earlier one, and is told of them once.
    expect(read).not.toContain("Add a title");
    await sendToEditorChat("And a sticker");
    expect(sent[4]!.at(-1)!.content.map((block) => block.text).join()).not.toContain("yellow");
  });

  it("takes the account's copy when it's newer, and forgets a deleted chat everywhere", async () => {
    await loadEditorChats("me");
    replies = [said("Hi.")];
    await sendToEditorChat("Hello");
    const id = editorChat.id!;
    close();
    await vi.waitFor(() => expect(kept.account.get(id)?.messages).toHaveLength(2));
    const row = kept.account.get(id)!;
    kept.account.set(id, { ...row, title: "Carried on elsewhere", messages: [...row.messages, row.messages[0]!], updated_at: new Date(Date.now() + 1000).toISOString() });

    close = openProject("p");
    await loadEditorChats("me");
    expect(editorChat).toMatchObject({ title: "Carried on elsewhere", messages: { length: 3 } });
    await deleteSavedChat(id);
    expect(editorChat).toMatchObject({ id: null, messages: [], list: [] });
    expect(kept.account.size + kept.here.get("plan-video-editor-chats.me")!.size).toBe(0);
    replies = [said("Hi.")];
    await sendToEditorChat("Hello again");
    expect(firstContext(sent.at(-1)!)).not.toContain("Earlier chats");
  });

  it("leaves a chat they began while the last one was loading", async () => {
    await loadEditorChats("me");
    replies = [said("Hi.")];
    await sendToEditorChat("The old one");
    const old = editorChat.id!;
    close();
    let land!: () => void;
    kept.slow = new Promise((resolve) => (land = resolve));
    close = openProject("p");
    const loading = loadEditorChats("me");
    replies = [said("Hi.")];
    await sendToEditorChat("The new one");
    land();
    await loading;
    expect(editorChat.title).toBe("The new one");
    expect(editorChat.list.map((chat) => chat.title)).toEqual(["The new one", "The old one"]);
    await openSavedChat(old);
    expect(editorChat.title).toBe("The old one");
    newEditorChat();
    expect(editorChat).toMatchObject({ id: null, messages: [] });
  });

  it("shows nobody another person's chats", async () => {
    await loadEditorChats("me");
    replies = [said("Hi."), said("Hi.")];
    await sendToEditorChat("Mine");
    await loadEditorChats("them");
    expect(editorChat).toMatchObject({ id: null, messages: [], list: [] });
    await sendToEditorChat("Theirs");
    expect(firstContext(sent[1]!)).not.toContain("Mine");
  });
});
