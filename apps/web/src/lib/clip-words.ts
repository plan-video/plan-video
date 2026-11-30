/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Stream Clipper's clip words: what a streamer says on stream ("clip that") to ask for a clip of that moment,
// and the chat commands ("!clip") anyone can type in chat to do the same. Both sync with the account;
// whether to listen for clip words is chosen per device, since it costs captions.

import { createSignal } from "solid-js";

import { queueAccountSync } from "@/lib/account-sync-bus";

export type ClipWord = {
  /** The words as compared, so "Clip that!" and "clip that" are one. */
  id: string;
  text: string;
  createdAt: string;
};

/** services/clips/said.mjs keeps the same limits. */
export const MOST_CLIP_WORDS = 10;
export const MOST_CLIP_WORD_LETTERS = 60;
export const FIRST_CLIP_WORD = "clip that";
/** services/clips/said.mjs keeps the same limits and the same default. */
export const CHAT_COMMAND = "!clip";
export const MOST_CHAT_COMMANDS = 5;
export const MOST_CHAT_COMMAND_LETTERS = 30;

/** Lower case, without accents or punctuation; services/clips/said.mjs compares the same way. */
export const clipWordId = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const clipWordsKey = (userId: string) => `plan.video.clip-words.${userId}`;
const listenKey = (userId: string) => `plan.video.clip-words-listen.${userId}`;
export const chatCommandsKey = (userId: string) => `plan.video.chat-commands.${userId}`;

const [words, setWords] = createSignal<ClipWord[]>([]);
const [commands, setCommands] = createSignal<ClipWord[]>([]);
const [listening, setListening] = createSignal(false);
let loadedFor: string | undefined;

const inOrder = (list: ClipWord[]) => [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
/** In the order they were added. */
export const clipWords = () => inOrder(words());
/** What a scan looks for in chat: "!clip" until the person adds their own. Removing the last brings "!clip" back. */
export const chatCommands = (): ClipWord[] => (commands().length ? inOrder(commands()) : [{ id: CHAT_COMMAND, text: CHAT_COMMAND, createdAt: "" }]);
/** Voice is shelved: its button is gone, so scans never listen, whatever was saved. */
const VOICE_SHELVED = true;
/** What a scan listens for: nothing unless listening is on. */
export const listenedFor = () => (listening() && !VOICE_SHELVED ? clipWords().map((word) => word.text) : []);
export const listeningForClipWords = () => !VOICE_SHELVED && listening() && words().length > 0;

export function isClipWord(value: unknown): value is ClipWord {
  if (!value || typeof value !== "object") return false;
  const row = value as ClipWord;
  return typeof row.text === "string" && row.text.length <= MOST_CLIP_WORD_LETTERS && typeof row.id === "string" && !!row.id && row.id === clipWordId(row.text) && typeof row.createdAt === "string";
}

/** A chat command is one word, compared without regard to capitals. */
export function isChatCommand(value: unknown): value is ClipWord {
  if (!value || typeof value !== "object") return false;
  const row = value as ClipWord;
  return typeof row.text === "string" && !!row.text && row.text.length <= MOST_CHAT_COMMAND_LETTERS && !/\s/.test(row.text) && row.id === row.text.toLowerCase() && typeof row.createdAt === "string";
}

/** `loadClipWords` does nothing when this person's are already loaded. */
export function reloadClipWords(userId: string | undefined) {
  loadedFor = undefined;
  loadClipWords(userId);
}

export function loadClipWords(userId: string | undefined) {
  if (!userId) {
    loadedFor = undefined;
    setWords([]);
    setCommands([]);
    setListening(false);
    return;
  }
  if (loadedFor === userId) return;
  loadedFor = userId;
  const read = (key: string, valid: (value: unknown) => value is ClipWord) => {
    try {
      const raw = localStorage.getItem(key);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(valid) : [];
    } catch {
      return [];
    }
  };
  setWords(read(clipWordsKey(userId), isClipWord));
  setCommands(read(chatCommandsKey(userId), isChatCommand));
  try {
    setListening(localStorage.getItem(listenKey(userId)) === "on");
  } catch {
    setListening(false);
  }
}

function write(update: (current: ClipWord[]) => ClipWord[], list: "words" | "commands" = "words") {
  if (!loadedFor) return;
  const [get, set, key] = list === "words" ? [words, setWords, clipWordsKey] : [commands, setCommands, chatCommandsKey];
  set(update);
  try {
    localStorage.setItem(key(loadedFor), JSON.stringify(get()));
  } catch {
    // Storage full or blocked: the change holds until the page reloads.
    return;
  }
  queueAccountSync();
}

/** False when it's empty, already there, or there are ten already. */
export function addClipWord(text: string): boolean {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, MOST_CLIP_WORD_LETTERS);
  const id = clipWordId(clean);
  if (!loadedFor || !id || words().some((word) => word.id === id) || words().length >= MOST_CLIP_WORDS) return false;
  write((current) => [...current, { id, text: clean, createdAt: new Date().toISOString() }]);
  return true;
}

export function removeClipWord(id: string) {
  write((current) => current.filter((word) => word.id !== id));
}

/** False when it's empty, has a space, is already there, or there are five already. Adding the first keeps "!clip". */
export function addChatCommand(text: string): boolean {
  const clean = text.trim().slice(0, MOST_CHAT_COMMAND_LETTERS);
  const id = clean.toLowerCase();
  const current = chatCommands();
  if (!loadedFor || !clean || /\s/.test(clean) || current.some((command) => command.id === id) || current.length >= MOST_CHAT_COMMANDS) return false;
  const now = new Date();
  const kept = commands().length ? [] : [{ ...current[0], createdAt: new Date(now.getTime() - 1).toISOString() }];
  write((list) => [...list, ...kept, { id, text: clean, createdAt: now.toISOString() }], "commands");
  return true;
}

export function removeChatCommand(id: string) {
  write((list) => list.filter((command) => command.id !== id), "commands");
}

/** Turning it on with no words yet starts with "clip that". */
export function listenForClipWords(on: boolean) {
  if (!loadedFor) return;
  if (on && !words().length) addClipWord(FIRST_CLIP_WORD);
  setListening(on);
  try {
    localStorage.setItem(listenKey(loadedFor), on ? "on" : "off");
  } catch {
    // Private windows can refuse storage; the choice still holds for now.
  }
}
