/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What the editor's Assistant knows of its earlier chats: a short look at the latest with a chat's first
// message, and the past_chats tool for the rest.

import { CONTEXT_OPEN, isText, quoted, toolCalls, type ApiMessage } from "@/lib/agent-stream";

import type { SavedChat } from "@/lib/chat-history";

/** The most chats a new one starts out knowing. */
export const REMEMBERED = 10;
const MAX_REMEMBERED = 6_000;
const MAX_OF_ONE = 900;
const MAX_LINE = 240;
const MAX_CALL = 600;
const MAX_CHAT = 16_000;
const MAX_FOUND = 8;
const DAY = 24 * 60 * 60 * 1000;

const PROJECT = /^Project: (".*")$/m;

const short = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

function linesOf(messages: readonly ApiMessage[], most: number, withCalls: boolean): string[] {
  return messages.flatMap((message) => {
    const lines: string[] = [];
    for (const block of message.content) {
      if (isText(block)) {
        const words = block.text.replace(/\s+/g, " ").trim();
        if (words && !block.text.startsWith(CONTEXT_OPEN)) lines.push(`${message.role === "user" ? "They" : "You"}: ${quoted(short(words, most))}`);
      } else if (withCalls) {
        for (const call of toolCalls([block])) lines.push(`You did ${call.name}: ${short(JSON.stringify(call.input), MAX_CALL)}`);
      }
    }
    return lines;
  });
}

/** The latest that fit, oldest first. */
function lastThatFit(lines: readonly string[], room: number): string[] {
  let from = lines.length;
  let left = room;
  while (from > 0 && (left -= lines[from - 1]!.length + 1) >= 0) from--;
  return lines.slice(from);
}

function projectOf(chat: SavedChat): string {
  for (const message of chat.messages.toReversed()) {
    for (const block of message.content) {
      const named = message.role === "user" && isText(block) && block.text.startsWith(CONTEXT_OPEN) ? PROJECT.exec(block.text) : null;
      if (named) return named[1]!;
    }
  }
  return '""';
}

function heading(chat: SavedChat, now: number): string {
  const days = Math.max(0, Math.floor((now - Date.parse(chat.updated_at)) / DAY));
  return `Chat ${chat.id}, ${days === 0 ? "within the last day" : days === 1 ? "a day ago" : `${days} days ago`}, project ${projectOf(chat)}, titled ${quoted(chat.title)}`;
}

/** For the context of a new chat. Empty when there's nothing to remember. */
export function remembered(chats: readonly SavedChat[], now = Date.now()): string {
  const parts: string[] = [];
  let left = MAX_REMEMBERED;
  for (const chat of chats.slice(0, REMEMBERED)) {
    const lines = lastThatFit(linesOf(chat.messages, MAX_LINE, false), MAX_OF_ONE);
    if (!lines.length) continue;
    const part = [heading(chat, now), ...lines].join("\n");
    left -= part.length + 1;
    if (left < 0) break;
    parts.push(part);
  }
  return parts.length ? `Earlier chats, newest first:\n${parts.join("\n")}` : "";
}

/** What the past_chats tool answers. */
export function pastChats(chats: readonly SavedChat[], query: { chat?: string; search?: string }, now = Date.now()): string {
  if (query.chat) {
    const chat = chats.find((entry) => entry.id === query.chat);
    if (!chat) throw new Error("There is no earlier chat with that id. Leave it out to list them.");
    const all = linesOf(chat.messages, MAX_CHAT / 8, true);
    const lines = lastThatFit(all, MAX_CHAT);
    return [heading(chat, now), ...(lines.length < all.length ? ["(Its start is left out.)"] : []), ...lines].join("\n");
  }
  if (!chats.length) return "There are no earlier chats.";
  const words = [...new Set((query.search ?? "").toLowerCase().split(/\s+/).filter(Boolean))];
  if (!words.length) return chats.map((chat) => heading(chat, now)).join("\n");

  const found = chats
    .map((chat) => {
      const lines = linesOf(chat.messages, MAX_LINE * 2, true).filter((line) => words.some((word) => line.toLowerCase().includes(word)));
      const said = [chat.title, ...lines].join("\n").toLowerCase();
      return { chat, lines, hits: words.filter((word) => said.includes(word)).length };
    })
    .filter(({ hits }) => hits > 0)
    // The sort keeps the newest first among equals.
    .sort((a, b) => b.hits - a.hits)
    .slice(0, MAX_FOUND);
  if (!found.length) return "No earlier chat has those words. Leave search out to list them all.";
  return found.map(({ chat, lines }) => [heading(chat, now), ...lastThatFit(lines, MAX_OF_ONE)].join("\n")).join("\n");
}
