/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Tool calls run here (./agent-tools); services/agent holds the model. ./chat-history keeps the chats.

import { createSignal } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { toast } from "somoto";

import { track } from "@/lib/analytics";
import { addPersonTurn, addToolResult, askAgent, CONTEXT_OPEN, isText, quoted, toolCalls, type ApiMessage, type TextBlock, type ToolResultBlock, type ToolUseBlock } from "@/lib/agent-stream";
import { CHANGING_TOOLS, mediaReference, runAgentTool } from "@/lib/agent-tools";
import { chatHistory, chatTitle, type Rating, type SavedChat } from "@/lib/chat-history";
import { t } from "@/lib/i18n";
import { formatDuration, PLATFORM_IDS, socialPlatform, type PlatformId } from "@/lib/social";
import { socialConnections } from "@/lib/social-connections";
import { timeZone } from "@/lib/time-zone";
import { secondsOf } from "@/lib/vod-rules";
import { hearingStates } from "@/lib/vod-studio";
import { activeWorkspaceId, onWorkspaceChange, workspaceDatabase, workspaceKey, workspaceOwner } from "@/lib/workspaces";

import { toldByAssistant } from "@/components/vods/vod-news";

import type { User } from "@supabase/supabase-js";
import type { ConfirmRequest } from "@/lib/agent-confirm";
import type { MediaItem } from "@/lib/media-library";

export type ChatSummary = { id: string; title: string; updatedAt: string };

export type ChatItem =
  | { kind: "user"; text: string; media: string[] }
  | { kind: "answer"; key: string; parts: AnswerPart[]; changed: boolean; moments: MomentList[] }
  /** plan.video's word that a stream the Assistant started hearing is heard, which the Assistant answers by itself. */
  | { kind: "heard"; title: string; failed: boolean };

export type MomentCard = { id: string; title: string; start: number; end: number; watch: string };
/** What vod_moments found in one stream, drawn under the answer that asked, to play and make parts of. */
export type MomentList = { vod: string; title: string; moments: MomentCard[] };

export type AnswerPart =
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; status: "running" | "done" | "error" };

export type Confirmation = ConfirmRequest;

type State = {
  list: ChatSummary[];
  listLoaded: boolean;
  /** Null until the first message: a new chat isn't saved empty. */
  id: string | null;
  title: string;
  messages: ApiMessage[];
  feedback: Record<string, Rating>;
  busy: boolean;
  opening: boolean;
  live: { text: string; tool: string | null };
  confirm: Confirmation | null;
  error: string | null;
};

/** Stops a runaway turn: plenty for a month of posts, not enough to loop for long. */
const MAX_STEPS = 30;

const [state, setState] = createStore<State>({
  list: [],
  listLoaded: false,
  id: null,
  title: "",
  messages: [],
  feedback: {},
  busy: false,
  opening: false,
  live: { text: "", tool: null },
  confirm: null,
  error: null,
});

export { state as agentChat };

let user: User | null = null;
let loadedFor: string | undefined;
let controller: AbortController | null = null;
const history = chatHistory(() => workspaceDatabase("plan-video-agent-chats"));

/** By its English name. Null on the Assistant page. */
let openPage: string | null = null;

/** So "this" and "here" in a message can be read against the page. */
export function setAssistantPage(page: string | null) {
  openPage = page;
}

/** Kept here, not in the box, so the panel and the page share one draft. */
const [draftText, setDraftText] = createSignal("");
const [draftMedia, setDraftMedia] = createSignal<MediaItem[]>([]);

export { draftMedia, draftText, setDraftMedia, setDraftText };

const [picked, setPicked] = createSignal<string[]>([]);
let pickedKey: string | undefined;

export function pickedChannels(): string[] {
  const connected = new Set(socialConnections().map((account) => account.id));
  return picked().filter((id) => connected.has(id));
}

export function toggleChannel(id: string) {
  setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  if (!pickedKey) return;
  try {
    localStorage.setItem(pickedKey, JSON.stringify(picked()));
  } catch {
    // Kept for this visit.
  }
}

function loadPicked(userId: string) {
  pickedKey = workspaceKey("plan.video.agent-channels", userId);
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(pickedKey) ?? "[]");
    setPicked(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    setPicked([]);
  }
}

/**
 * YouTube's terms allow keeping its data 30 days: a chat holding YouTube Analytics is deleted 30 days after
 * its last message, here and on the account (services/publisher).
 */
export const YOUTUBE_CHAT_DAYS = 30;

export function chatHoldsYouTube(messages: readonly ApiMessage[]): boolean {
  const analytics = new Set<string>();
  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === "tool_use" && (block as ToolUseBlock).name === "analytics") analytics.add((block as ToolUseBlock).id);
      if (block.type === "tool_result" && analytics.has((block as ToolResultBlock).tool_use_id) && /"platform":\s*"youtube"/.test(String((block as ToolResultBlock).content))) return true;
    }
  }
  return false;
}

const expired = (row: SavedChat) => Date.now() - Date.parse(row.updated_at) > YOUTUBE_CHAT_DAYS * 24 * 60 * 60 * 1000 && chatHoldsYouTube(row.messages ?? []);

function freshChat() {
  setState({ id: null, title: "", messages: [], feedback: {}, live: { text: "", tool: null }, confirm: null, error: null });
}

/** Reads the workspace, so an effect reloads after a switch. */
export function loadAgentChats(current: User | null | undefined) {
  user = current ?? null;
  const key = user ? `${user.id}:${activeWorkspaceId()}` : undefined;
  if (key === loadedFor) return;
  loadedFor = key;
  controller?.abort();
  stopFollowing();
  freshChat();
  // Media comes from the workspace's own library, so a draft doesn't follow to another one.
  setDraftText("");
  setDraftMedia([]);
  setState({ list: [], listLoaded: false });
  if (!user) return;
  loadPicked(user.id);
  void fetchList(key!);
}

onWorkspaceChange(() => {
  // Another person signed in: these chats go, and theirs load when the agent opens for them.
  if (user && user.id !== workspaceOwner()) {
    loadAgentChats(null);
    return;
  }
  loadedFor = undefined;
  loadAgentChats(user);
});

/** Newest first. */
async function fetchList(key: string) {
  if (!user) return;
  const userId = user.id;
  const workspace = activeWorkspaceId();
  const heads = await history.list(userId, workspace, (row) => {
    const keep = !expired(row);
    if (!keep) void history.remove(row.id, false);
    return keep;
  });
  if (key !== loadedFor) return;

  const list = heads.map((row) => ({ id: row.id, title: row.title, updatedAt: row.updated_at }));
  // A chat saved while the list loaded is already on it, and stays.
  setState("list", (current) => [...current, ...list.filter((row) => !current.some((chat) => chat.id === row.id))]);
  setState("listLoaded", true);
}

function save() {
  const id = state.id;
  if (!id || !user) return;
  const row: SavedChat = {
    id,
    user_id: user.id,
    workspace: activeWorkspaceId(),
    title: state.title,
    messages: JSON.parse(JSON.stringify(state.messages)) as ApiMessage[],
    feedback: { ...state.feedback },
    updated_at: new Date().toISOString(),
  };
  void history.save(row);
  setState("list", (list) => [{ id, title: row.title, updatedAt: row.updated_at }, ...list.filter((chat) => chat.id !== id)]);
}

export function newAgentChat() {
  if (state.busy) return;
  freshChat();
}

export async function openAgentChat(id: string) {
  if (state.busy || state.id === id || !user) return;
  setState({ opening: true, error: null });
  const row = await history.read(id);
  setState("opening", false);
  if (!row) {
    setState("error", t("That chat couldn't be opened."));
    return;
  }
  setState({
    id: row.id,
    title: row.title,
    messages: row.messages ?? [],
    feedback: row.feedback ?? {},
    live: { text: "", tool: null },
    error: null,
  });
}

export async function deleteAgentChat(id: string) {
  if (state.busy && state.id === id) return;
  setState("list", (list) => list.filter((chat) => chat.id !== id));
  if (state.id === id) freshChat();
  await history.remove(id, true);
}

export function rateAnswer(key: string, rating: Rating) {
  const next = state.feedback[key] === rating ? undefined : rating;
  setState("feedback", produce((feedback) => {
    if (next) feedback[key] = next;
    else delete feedback[key];
  }));
  if (next) track("agent_feedback", { rating: next });
  save();
}

const isContext = (block: TextBlock) => block.text.startsWith(CONTEXT_OPEN);
const MEDIA_ID = /^media:(\S+)/gm;
const HEARD = /^(Heard|Couldn't hear) stream \d+: (".*")$/m;

export function chatItems(): ChatItem[] {
  const items: ChatItem[] = [];
  const outcome = new Map<string, boolean>();
  const results = new Map<string, string>();
  for (const message of state.messages) {
    if (message.role !== "user") continue;
    for (const block of message.content) {
      if (block.type !== "tool_result") continue;
      const result = block as ToolResultBlock;
      outcome.set(result.tool_use_id, !!result.is_error);
      if (!result.is_error) results.set(result.tool_use_id, String(result.content));
    }
  }

  let media: string[] = [];
  state.messages.forEach((message, index) => {
    if (message.role === "user") {
      for (const block of message.content) {
        if (!isText(block)) continue;
        if (isContext(block)) {
          media = [...block.text.matchAll(MEDIA_ID)].map((match) => match[1]!);
          const heard = HEARD.exec(block.text);
          if (heard) items.push({ kind: "heard", title: JSON.parse(heard[2]!) as string, failed: heard[1] !== "Heard" });
        } else {
          items.push({ kind: "user", text: block.text, media });
          media = [];
        }
      }
      return;
    }
    let answer = items[items.length - 1];
    if (answer?.kind !== "answer") {
      answer = { kind: "answer", key: String(index), parts: [], changed: false, moments: [] };
      items.push(answer);
    }
    for (const block of message.content) {
      if (isText(block) && block.text.trim()) answer.parts.push({ kind: "text", text: block.text });
      else if (block.type === "tool_use") {
        const call = block as ToolUseBlock;
        const failed = outcome.get(call.id);
        answer.parts.push({ kind: "tool", name: call.name, status: failed === undefined ? "running" : failed ? "error" : "done" });
        if (failed === false && CHANGING_TOOLS.has(call.name)) answer.changed = true;
        const found = call.name === "vod_moments" ? momentsOf(call.input, results.get(call.id)) : null;
        if (found) answer.moments = [...answer.moments.filter((list) => list.vod !== found.vod), found];
      }
    }
  });
  return items;
}

/** A heard stream's moments, or only those found for what was asked. */
function momentsOf(input: unknown, output: string | undefined): MomentList | null {
  const result = output ? readJson<{ stream?: { id?: string; title?: string }; moments?: { id: string; title: string; start: string; end: string; watch: string; asked: string | null }[] }>(output) : null;
  if (!result?.stream?.id || !Array.isArray(result.moments)) return null;
  const ask = typeof (input as { ask?: unknown } | null)?.ask === "string" ? (input as { ask: string }).ask.replace(/\s+/g, " ").trim() : "";
  const moments = result.moments
    .filter((moment) => !ask || moment.asked === ask)
    .flatMap((moment) => {
      const start = secondsOf(moment.start);
      const end = secondsOf(moment.end);
      return start === null || end === null || end <= start ? [] : [{ id: moment.id, title: moment.title, start, end, watch: moment.watch }];
    });
  return moments.length ? { vod: result.stream.id, title: result.stream.title ?? "", moments } : null;
}

function channelLine(): string {
  const chosen = pickedChannels()
    .map((id) => socialConnections().find((account) => account.id === id))
    .flatMap((account) => {
      if (!account) return [];
      const platform = (PLATFORM_IDS as readonly string[]).includes(account.platform) ? socialPlatform(account.platform as PlatformId).name : account.platform;
      return [`${platform} ${quoted(account.handle)} (account id ${account.id})`];
    });
  return `Picked channels: ${chosen.length ? chosen.join("; ") : "none"}`;
}

function contextBlock(media: readonly MediaItem[], news: readonly string[] = []): string {
  const zone = timeZone();
  const now = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
  const lines = [`Now: ${now} (${zone})`, channelLine()];
  if (openPage) lines.push(`Open page: ${openPage} (they wrote from the Assistant panel over it)`);
  for (const item of media) {
    const length = item.kind === "video" ? `, ${formatDuration(item.duration)}` : "";
    lines.push(`${mediaReference(item.id)} ${item.kind}${length}, ${item.width}x${item.height}, ${quoted(item.name)}`);
  }
  lines.push(...news);
  return `${CONTEXT_OPEN}\n${lines.join("\n")}\n</context>`;
}

function pushResult(result: ToolResultBlock, first: boolean) {
  setState("messages", produce((messages) => addToolResult(messages, result, first)));
}

let answerConfirm: ((yes: boolean) => void) | null = null;

export function confirmAgentAction(yes: boolean) {
  answerConfirm?.(yes);
}

/** Stopping the turn is a no. */
async function confirmInChat(request: ConfirmRequest, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return false;
  setState("confirm", request);
  try {
    return await new Promise<boolean>((resolve) => {
      answerConfirm = resolve;
      signal.addEventListener("abort", () => resolve(false), { once: true });
    });
  } finally {
    answerConfirm = null;
    setState("confirm", null);
  }
}

async function run() {
  const running = new AbortController();
  controller = running;
  const { signal } = running;
  const chat = state.id;
  setState({ busy: true, error: null, live: { text: "", tool: null } });
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const reply = await askAgent("/api/agent", state.messages, {
        signal,
        onText: (text) => setState("live", "text", (said) => said + text),
        onTool: (name) => setState("live", "tool", name),
      });
      // Another workspace was opened meanwhile, and this chat closed with it.
      if (state.id !== chat) return;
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
        const output = await runAgentTool(call.name, call.input, { user: () => user, signal, confirm: (request) => confirmInChat(request, signal) });
        if (state.id !== chat) return;
        if (call.name === "vod_moments" && !output.error && chat) followHearing(output.text, chat);
        pushResult({ type: "tool_result", tool_use_id: call.id, content: output.text, ...(output.error ? { is_error: true } : {}) }, index === 0);
      }
      save();
      if (cutOff) {
        setState("error", t("The answer ran too long and stopped. Ask for fewer posts at once."));
        break;
      }
      if (signal.aborted) break;
      if (step === MAX_STEPS - 1) setState("error", t("This took too many steps, so it stopped. Ask again to carry on."));
    }
  } catch (error) {
    if (!signal.aborted) setState("error", (error as Error).message || t("Something went wrong."));
  } finally {
    if (controller === running) controller = null;
    setState({ busy: false, live: { text: "", tool: null } });
    save();
  }
}

export async function sendToAgent(text: string, media: readonly MediaItem[] = []) {
  const prompt = text.trim() || (media.length ? "Use the attached media." : "");
  if (!prompt || state.busy || !user) return;
  const content: TextBlock[] = [
    { type: "text", text: contextBlock(media) },
    { type: "text", text: prompt },
  ];
  appendTurn(content, prompt);
  track("agent_message", { media: media.length });
  await run();
}

function appendTurn(content: TextBlock[], title: string) {
  setState(produce((draft) => {
    addPersonTurn(draft.messages, content);
    if (!draft.id) {
      draft.id = crypto.randomUUID();
      draft.title = chatTitle(title);
    }
  }));
}

/** Streams the Assistant started hearing, by broadcast, with the chat that asked: it carries on by itself once each is heard. */
const hearing = new Map<string, { chat: string; since: number }>();
let hearingTimer: ReturnType<typeof setInterval> | undefined;
const HEARING_EVERY_MS = 30_000;
/** Longer than hearing a 12-hour stream takes. */
const HEARING_GIVE_UP_MS = 3 * 60 * 60 * 1000;

/** The Assistant page and the panel, while each shows the chat; the panel also says how to bring it up. */
const showing = new Set<() => boolean>();
let bringUp: (() => void) | null = null;

export function chatShownBy(visible: () => boolean): () => void {
  showing.add(visible);
  return () => void showing.delete(visible);
}

export function setBringUpChat(open: (() => void) | null) {
  bringUp = open;
}

function readJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function followHearing(output: string, chat: string) {
  const result = readJson<{ stream?: { id?: unknown }; status?: unknown }>(output);
  const vod = result?.stream?.id;
  if (result?.status !== "listening" || typeof vod !== "string") return;
  hearing.set(vod, { chat, since: Date.now() });
  toldByAssistant(vod);
  hearingTimer ??= setInterval(() => void checkHearing(), HEARING_EVERY_MS);
}

function stopFollowing() {
  hearing.clear();
  clearInterval(hearingTimer);
  hearingTimer = undefined;
}

async function checkHearing() {
  for (const [vod, watch] of hearing) if (Date.now() - watch.since > HEARING_GIVE_UP_MS) hearing.delete(vod);
  if (!hearing.size) return stopFollowing();
  // Told once the turn under way ends, so the two answers don't cross.
  if (state.busy || !user) return;
  const rows = await hearingStates([...hearing.keys()]).catch(() => []);
  const done = rows.find((row) => hearing.has(row.vod) && (row.state === "ready" || row.state === "failed"));
  if (!done || state.busy) return;
  const { chat } = hearing.get(done.vod)!;
  hearing.delete(done.vod);
  if (!hearing.size) stopFollowing();

  const failed = done.state === "failed";
  const title = done.title || done.vod;
  const said = failed ? t("Couldn't listen to {title}", { title }) : t("Finished listening to {title}", { title });
  const news = `${failed ? "Couldn't hear" : "Heard"} stream ${done.vod}: ${quoted(done.title)}`;
  const carryOn = () => {
    if (state.id !== chat || state.busy) return;
    appendTurn([{ type: "text", text: contextBlock([], [news]) }], done.title);
    void run();
  };
  if (state.id === chat) carryOn();
  const shown = state.id === chat && [...showing].some((visible) => visible());
  if (!shown) {
    toast(said, {
      action: {
        label: t("Show"),
        onClick: () => {
          bringUp?.();
          if (state.id !== chat) void openAgentChat(chat).then(carryOn);
        },
      },
    });
  }
}

export async function retryAgent() {
  if (state.busy || state.messages[state.messages.length - 1]?.role !== "user") return;
  await run();
}

/** Only offered when that answer changed nothing on the calendar. */
export async function regenerateLast() {
  if (state.busy) return;
  const items = chatItems();
  const last = items[items.length - 1];
  if (last?.kind !== "answer" || last.changed) return;
  const from = Number(last.key);
  setState(produce((draft) => {
    draft.messages.splice(from);
    for (const key of Object.keys(draft.feedback)) if (Number(key) >= from) delete draft.feedback[key];
  }));
  await run();
}

export function stopAgent() {
  controller?.abort();
}
