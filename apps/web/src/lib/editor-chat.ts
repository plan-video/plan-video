/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The Assistant's chat over the open project. ./chat-history keeps the chats, and ./editor-chat-memory is what a new one knows of them.

import { createSignal } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { toast } from "somoto";

import { runAssistantTool, stateForContext, type AssistantToolContext } from "@/ai-editor/assistant-tools";
import { getEditHistory } from "@/engine/history";
import { addPersonTurn, addToolResult, askAgent, CONTEXT_OPEN, isText, quoted, toolCalls, type ApiMessage, type Block, type ImageBlock, type ToolResultBlock } from "@/lib/agent-stream";
import { track } from "@/lib/analytics";
import { chatHistory, chatTitle, type ChatHead } from "@/lib/chat-history";
import { pastChats, remembered, REMEMBERED } from "@/lib/editor-chat-memory";
import { t } from "@/lib/i18n";

export type EditorChatHost = Omit<AssistantToolContext, "signal" | "picturesLeft" | "pastChats"> & { projectId: string; projectName(): string };
export type EditorChatSummary = { id: string; title: string; updatedAt: number; here: boolean };

export type EditorChatPart = { kind: "text"; text: string } | { kind: "tool"; name: string; status: "running" | "done" | "error" };
export type EditorChatItem = { kind: "user"; text: string } | { kind: "answer"; key: string; parts: EditorChatPart[] };

type State = {
  /** Newest first, from every project. */
  list: EditorChatSummary[];
  /** Null until the first message: a new chat isn't saved empty. */
  id: string | null;
  title: string;
  /** Where it's filed: the project it was started in, wherever it's carried on. */
  place: string;
  messages: ApiMessage[];
  busy: boolean;
  live: { text: string; tool: string | null };
  error: string | null;
};

const MAX_STEPS = 30;
/** The server's own limit for a chat. */
const MAX_PICTURES = 40;
const PLACE = "project:";

const empty = (): Omit<State, "list"> => ({ id: null, title: "", place: "", messages: [], busy: false, live: { text: "", tool: null }, error: null });

const [state, setState] = createStore<State>({ list: [], ...empty() });
export { state as editorChat };

const [open, setOpen] = createSignal(false);
export { open as editorChatOpen, setOpen as setEditorChatOpen };

const [draft, setDraft] = createSignal("");
export { draft as editorChatDraft, setDraft as setEditorChatDraft };

/** The history's step before and after each answer's edits, by the answer's key. Kept out of the store: a proxied step is no longer the same object. */
const [edits, setEdits] = createSignal<ReadonlyMap<string, { before: object | null; after: object | null }>>(new Map());

let host: EditorChatHost | null = null;
let person: string | undefined;
const chats = chatHistory(() => `plan-video-editor-chats.${person}`);
let controller: AbortController | null = null;
let tookBack = false;

function fresh() {
  controller?.abort();
  controller = null;
  tookBack = false;
  setState(empty());
  setEdits(new Map());
}

/** Ends with the function it returns, when the project closes. */
export function openEditorChat(next: EditorChatHost): () => void {
  fresh();
  setDraft("");
  setOpen(false);
  host = next;
  return () => {
    if (host !== next) return;
    host = null;
    person = undefined;
    fresh();
    setState("list", []);
    setOpen(false);
  };
}

const placeOf = (video: EditorChatHost) => `${PLACE}${video.projectId}`;
const headsOf = (video: EditorChatHost, user: string) => chats.list(user, `${PLACE}*`).then((heads) => (host === video && person === user ? heads : null));

/** Lists their chats, and opens the project's last one again. */
export async function loadEditorChats(user: string | undefined) {
  if (user === person) return;
  const video = host;
  // Another person signed in: this chat isn't theirs.
  if (person) fresh();
  person = user;
  setState("list", []);
  if (!user || !video) return;
  const heads = await headsOf(video, user);
  if (!heads) return;
  const summary = (chat: ChatHead) => ({ id: chat.id, title: chat.title, updatedAt: Date.parse(chat.updated_at), here: chat.workspace === placeOf(video) });
  // A chat saved while the list loaded is already on it, and stays.
  setState("list", (list) => [...list, ...heads.filter((chat) => !list.some((known) => known.id === chat.id)).map(summary)]);
  const last = heads.find((chat) => chat.workspace === placeOf(video));
  if (last && !state.messages.length) await openSavedChat(last.id);
  // Here in time for the first message of a new chat.
  if (host === video && person === user) await chats.readAll(user, heads.slice(0, REMEMBERED));
}

export async function openSavedChat(id: string) {
  if (state.busy || state.id === id) return;
  const [video, open] = [host, state.id];
  const chat = await chats.read(id);
  // They wrote or went elsewhere meanwhile.
  if (host !== video || state.busy || state.id !== open) return;
  if (!chat) {
    toast.error(t("That chat couldn't be opened."));
    return;
  }
  fresh();
  setState({ id: chat.id, title: chat.title, place: chat.workspace, messages: chat.messages });
}

export async function deleteSavedChat(id: string) {
  if (state.busy && state.id === id) return;
  setState("list", (list) => list.filter((chat) => chat.id !== id));
  if (state.id === id) fresh();
  await chats.remove(id, true);
}

/** Pictures are looked at once: they'd fill the browser, and the video has moved on by the time a chat is opened again. */
function withoutPictures(messages: readonly ApiMessage[]): ApiMessage[] {
  const copy = JSON.parse(JSON.stringify(messages)) as ApiMessage[];
  for (const { content } of copy) {
    for (const block of content) {
      if (block.type !== "tool_result" || !Array.isArray(block.content)) continue;
      block.content = `${(block as ToolResultBlock & { content: Block[] }).content.filter(isText).map((part) => part.text).join("\n")} (The pictures weren't kept. Look again if you need them.)`;
    }
  }
  return copy;
}

function save() {
  const { id, title, place } = state;
  if (!id || !person || !host) return;
  const now = new Date();
  void chats.save({ id, user_id: person, workspace: place, title, messages: withoutPictures(state.messages), feedback: {}, updated_at: now.toISOString() });
  const here = place === placeOf(host);
  setState("list", (list) => [{ id, title, updatedAt: now.getTime(), here }, ...list.filter((chat) => chat.id !== id)]);
}

async function lookBack(query: { chat?: string; search?: string }): Promise<string> {
  if (!host || !person) return pastChats([], query);
  const [user, open] = [person, state.id];
  const heads = (await headsOf(host, user)) ?? [];
  return pastChats(heads.length ? await chats.readAll(user, heads.filter((chat) => chat.id !== open)) : [], query);
}

export function newEditorChat() {
  if (!state.busy) fresh();
}

export function editorChatItems(): EditorChatItem[] {
  const failed = new Map<string, boolean>();
  for (const message of state.messages) {
    if (message.role !== "user") continue;
    for (const block of message.content) {
      if (block.type === "tool_result") failed.set((block as ToolResultBlock).tool_use_id, !!(block as ToolResultBlock).is_error);
    }
  }
  const items: EditorChatItem[] = [];
  state.messages.forEach((message, index) => {
    if (message.role === "user") {
      for (const block of message.content) if (isText(block) && !block.text.startsWith(CONTEXT_OPEN)) items.push({ kind: "user", text: block.text });
      return;
    }
    let answer = items[items.length - 1];
    if (answer?.kind !== "answer") {
      answer = { kind: "answer", key: String(index), parts: [] };
      items.push(answer);
    }
    for (const block of message.content) {
      if (isText(block)) {
        if (block.text.trim()) answer.parts.push({ kind: "text", text: block.text });
      } else if (block.type === "tool_use") {
        const { id, name } = toolCalls([block])[0]!;
        const error = failed.get(id);
        answer.parts.push({ kind: "tool", name, status: error === undefined ? "running" : error ? "error" : "done" });
      }
    }
  });
  return items;
}

function contextBlock({ world, projectName }: EditorChatHost, memory: string): string {
  let video: string;
  try {
    video = stateForContext(world);
  } catch (error) {
    video = (error as Error).message;
  }
  const lines = [`Project: ${quoted(projectName())}`, video];
  if (tookBack) lines.push("They undid what you changed last.");
  tookBack = false;
  if (memory) lines.push(memory);
  return `${CONTEXT_OPEN}\n${lines.join("\n")}\n</context>`;
}

const pictures = () =>
  state.messages.reduce(
    (sum, message) =>
      sum +
      message.content.reduce((count, block) => {
        const content = block.type === "tool_result" ? (block as ToolResultBlock).content : "";
        return count + (Array.isArray(content) ? content.filter((part): part is ImageBlock => part.type === "image").length : 0);
      }, 0),
    0,
  );

async function run(video: EditorChatHost) {
  const running = new AbortController();
  controller = running;
  const { signal } = running;
  const closed = () => controller !== running;
  const pushResult = (result: ToolResultBlock, first: boolean) => setState("messages", produce((messages) => addToolResult(messages, result, first)));

  const history = getEditHistory(video.world);
  const before = history.lastStep();
  setState({ busy: true, error: null, live: { text: "", tool: null } });
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const reply = await askAgent("/api/agent/editor", state.messages, {
        signal,
        onText: (text) => setState("live", "text", (said) => said + text),
        onTool: (name) => setState("live", "tool", name),
      });
      if (closed()) return;
      setState("live", { text: "", tool: null });
      if (reply.stop_reason === "refusal") {
        setState("error", t("The Assistant can't help with that one. Try asking another way."));
        break;
      }
      if (!reply.content.length) break;
      setState("messages", (messages) => [...messages, { role: "assistant", content: reply.content, sig: reply.sig }]);

      const calls = toolCalls(reply.content);
      if (!calls.length) break;
      // A call cut off by the length limit may be missing arguments: none of them run.
      const cutOff = reply.stop_reason === "max_tokens";
      for (const [index, call] of calls.entries()) {
        if (cutOff || signal.aborted) {
          const text = cutOff ? "The reply was cut off before this call was complete. It didn't run." : "Stopped by the person before it ran.";
          pushResult({ type: "tool_result", tool_use_id: call.id, content: text, is_error: true }, index === 0);
          continue;
        }
        const output = await runAssistantTool({ ...video, signal, picturesLeft: MAX_PICTURES - pictures(), pastChats: lookBack }, call.name, call.input);
        if (closed()) return;
        const content = output.images?.length ? [{ type: "text" as const, text: output.text }, ...output.images] : output.text;
        pushResult({ type: "tool_result", tool_use_id: call.id, content, ...(output.error ? { is_error: true } : {}) }, index === 0);
      }
      save();
      if (cutOff) {
        setState("error", t("The answer ran too long and stopped. Ask for less at once."));
        break;
      }
      if (signal.aborted) break;
      if (step === MAX_STEPS - 1) setState("error", t("This took too many steps, so it stopped. Ask again to carry on."));
    }
  } catch (error) {
    if (!signal.aborted) setState("error", (error as Error).message || t("Something went wrong."));
  } finally {
    if (!closed()) {
      controller = null;
      const after = history.lastStep();
      const answer = editorChatItems().at(-1);
      if (answer?.kind === "answer" && after !== before) setEdits((known) => new Map(known).set(answer.key, { before, after }));
      setState({ busy: false, live: { text: "", tool: null } });
      save();
    }
  }
}

export async function sendToEditorChat(text: string) {
  const prompt = text.trim();
  const video = host;
  if (!prompt || state.busy || !video) return;
  setState("busy", true);
  // This browser's copies only, so nothing waits for the network.
  const earlier = !state.messages.length && person ? await chats.local(person) : [];
  // The project closed meanwhile.
  if (host !== video || !state.busy) return;
  const content = [contextBlock(video, remembered(earlier.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)))), prompt].map((part) => ({ type: "text" as const, text: part }));
  setState("messages", produce((messages) => addPersonTurn(messages, content)));
  if (!state.id) setState({ id: crypto.randomUUID(), title: chatTitle(prompt), place: placeOf(video) });
  save();
  track("editor_agent_message");
  await run(video);
}

export async function retryEditorChat() {
  if (state.busy || !host || state.messages.at(-1)?.role !== "user") return;
  await run(host);
}

export function stopEditorChat() {
  controller?.abort();
}

/** Whether the answer's edits are the latest there are, so taking them back undoes nothing else. */
export function canTakeBack(key: string): boolean {
  const made = edits().get(key);
  return !!made && !!host && !state.busy && getEditHistory(host.world).lastStep() === made.after;
}

export function takeBack(key: string) {
  if (!canTakeBack(key)) return;
  getEditHistory(host!.world).undoTo(edits().get(key)!.before);
  tookBack = true;
}
