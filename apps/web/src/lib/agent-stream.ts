/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What the dashboard's Assistant and the editor's share: one model step from services/agent, and the messages it reads.

import { t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

export type TextBlock = { type: "text"; text: string };
export type ImageBlock = { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } };
export type ToolUseBlock = { type: "tool_use"; id: string; name: string; input: unknown };
export type ToolResultBlock = { type: "tool_result"; tool_use_id: string; content: string | (TextBlock | ImageBlock)[]; is_error?: boolean };
/** Thinking and the rest are sent back exactly as they came. */
type OtherBlock = { type: string; [key: string]: unknown };
export type Block = TextBlock | ToolUseBlock | ToolResultBlock | OtherBlock;
/** `sig` is the server's signature on a model step; the server won't take the step back without it. */
export type ApiMessage = { role: "user" | "assistant"; content: Block[]; sig?: string };

export type Step = { content: Block[]; stop_reason: string | null; sig?: string };
type Line = { type: "text"; text: string } | { type: "tool"; name: string } | ({ type: "done" } & Step) | { type: "error"; error: string };

export const isText = (block: Block): block is TextBlock => block.type === "text" && typeof (block as TextBlock).text === "string";
export const toolCalls = (content: readonly Block[]) => content.filter((block): block is ToolUseBlock => block.type === "tool_use");

/** Starts what plan.video adds to a person's message by itself. */
export const CONTEXT_OPEN = "<context>";

/** Names and captions come from networks, uploads and other people: kept as one quoted value. */
export const quoted = (text: string) => JSON.stringify(text).replace(/</g, "\\u003c");

export async function askAgent(
  endpoint: "/api/agent" | "/api/agent/editor",
  messages: readonly ApiMessage[],
  options: { signal: AbortSignal; onText(text: string): void; onTool(name: string): void },
): Promise<Step> {
  const { signal } = options;
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (!session) throw new Error(t("Sign in to use the Assistant."));

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ messages }),
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(t("The Assistant couldn't be reached. Check your connection and try again."));
  }
  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error || t("The Assistant answered {status}.", { status: response.status }));
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const raw = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
      if (!raw) continue;
      const line = JSON.parse(raw) as Line;
      if (line.type === "text") options.onText(line.text);
      else if (line.type === "tool") options.onTool(line.name);
      else if (line.type === "error") throw new Error(line.error);
      else if (line.type === "done") return { content: line.content, stop_reason: line.stop_reason, sig: line.sig };
    }
  }
  throw new Error(t("The Assistant stopped answering. Try again."));
}

/** Adds the person's side to `messages`, in place. */
export function addPersonTurn(messages: ApiMessage[], content: TextBlock[]): void {
  const last = messages[messages.length - 1];
  // A chat closed while a tool ran has calls without results; the model needs each one answered.
  if (last?.role === "assistant") {
    const open = toolCalls(last.content);
    if (open.length) {
      messages.push({
        role: "user",
        content: open.map((call) => ({ type: "tool_result", tool_use_id: call.id, content: "It didn't run: the chat was closed first.", is_error: true })),
      });
    }
  }
  const end = messages[messages.length - 1];
  // A turn that stopped after its tool results already ends on the person's side.
  if (end?.role === "user") end.content.push(...content);
  else messages.push({ role: "user", content });
}

/** Adds a call's result to `messages`, in place; `first` of its step starts the person's side. */
export function addToolResult(messages: ApiMessage[], result: ToolResultBlock, first: boolean): void {
  if (first) messages.push({ role: "user", content: [result] });
  else messages[messages.length - 1]!.content.push(result);
}
