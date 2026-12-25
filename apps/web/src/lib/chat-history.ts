/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The Assistant's saved chats, the dashboard's and the editor's: kept in this browser, and on the account
// when the agent_chats table is there.

import { openDB, type IDBPDatabase } from "idb";

import { t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

import type { ApiMessage } from "@/lib/agent-stream";

export type Rating = "up" | "down";

/** The same in this browser and in the table. */
export type SavedChat = {
  id: string;
  user_id: string;
  /** Where it belongs: a workspace's id for the dashboard's chats, `project:` and a project's id for the editor's. */
  workspace: string;
  title: string;
  messages: ApiMessage[];
  feedback: Record<string, Rating>;
  updated_at: string;
};
export type ChatHead = Pick<SavedChat, "id" | "workspace" | "title" | "updated_at">;

const TABLE = "agent_chats";
const STORE = "chats";
const HEAD = "id, workspace, title, updated_at";
const MOST_LISTED = 50;
/** A chat can be 300 KB. */
const FETCHED_AT_ONCE = 10;

/** Once the table turns out to be missing, chats are kept in this browser only. */
let remoteOff = false;
const remote = () => (remoteOff ? null : supabase);

function failed(error: { code?: string; message?: string }) {
  if (error.code === "42P01" || error.code === "PGRST205") remoteOff = true;
  console.warn("[agent] chat history:", error.message);
}

const at = (chat: { updated_at: string }) => Date.parse(chat.updated_at);

function newer<T extends { updated_at: string }>(a: T | undefined, b: T | undefined): T | undefined {
  if (!a || !b) return a ?? b;
  return at(b) > at(a) ? b : a;
}

export function chatTitle(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line || t("New chat");
}

/** `database` names the one in this browser, which can change with the open workspace. */
export function chatHistory(database: () => string) {
  const databases = new Map<string, Promise<IDBPDatabase | null>>();
  /** Writes run in order, so an older copy never lands last. */
  let writing: Promise<void> = Promise.resolve();

  /** Null where IndexedDB is refused, such as some private windows. */
  function open(): Promise<IDBPDatabase | null> {
    const name = database();
    let opened = databases.get(name);
    if (!opened) {
      opened = openDB(name, 1, {
        upgrade(db) {
          db.createObjectStore(STORE, { keyPath: "id" });
        },
      }).catch((error: unknown) => {
        console.warn("[agent] chats in this browser:", error);
        return null;
      });
      databases.set(name, opened);
    }
    return opened;
  }

  function write(change: () => Promise<void>): Promise<void> {
    writing = writing.then(change).catch((error: unknown) => console.warn("[agent] chat history:", error));
    return writing;
  }

  const localCopy = async (db: IDBPDatabase | null, id: string) => (await db?.get(STORE, id).catch(() => undefined)) as SavedChat | undefined;

  async function local(userId: string): Promise<SavedChat[]> {
    const rows = ((await (await open())?.getAll(STORE).catch(() => [])) ?? []) as SavedChat[];
    return rows.filter((row) => row.user_id === userId);
  }

  return {
    /** This browser's copies. */
    local,

    /** Newest first, from both. `within` is a workspace, or with `*` at its end everything that starts so. */
    async list(userId: string, within: string, keep: (row: SavedChat) => boolean = () => true): Promise<ChatHead[]> {
      const byId = new Map<string, ChatHead>();
      for (const row of await local(userId)) {
        if (keep(row)) byId.set(row.id, { id: row.id, workspace: row.workspace, title: row.title, updated_at: row.updated_at });
      }
      const account = remote();
      if (account) {
        const mine = account.from(TABLE).select(HEAD).eq("user_id", userId);
        const { data, error } = await (within.endsWith("*") ? mine.like("workspace", `${within.slice(0, -1)}%`) : mine.eq("workspace", within))
          .order("updated_at", { ascending: false })
          .limit(MOST_LISTED);
        if (error) failed(error);
        for (const row of (data ?? []) as ChatHead[]) byId.set(row.id, newer(byId.get(row.id), row)!);
      }
      return [...byId.values()].sort((a, b) => at(b) - at(a));
    },

    /** The newest copy there is. */
    async read(id: string): Promise<SavedChat | undefined> {
      // Whatever is still being written lands first.
      const db = open();
      await writing;
      const row = await localCopy(await db, id);
      const account = remote();
      if (!account) return row;
      const { data, error } = await account.from(TABLE).select("*").eq("id", id).maybeSingle();
      if (error) failed(error);
      return newer(row, (data as SavedChat | null) ?? undefined);
    },

    /** Whole chats, in the order given. Those this browser lacks are fetched, and kept for the next time. */
    async readAll(userId: string, heads: readonly ChatHead[]): Promise<SavedChat[]> {
      const db = open();
      const found = new Map((await local(userId)).map((row) => [row.id, row]));
      const missing = heads.filter((head) => !found.has(head.id) || at(head) > at(found.get(head.id)!)).map((head) => head.id);
      const account = remote();
      for (let index = 0; account && index < missing.length; index += FETCHED_AT_ONCE) {
        const { data, error } = await account.from(TABLE).select("*").in("id", missing.slice(index, index + FETCHED_AT_ONCE));
        if (error) {
          failed(error);
          break;
        }
        for (const row of (data ?? []) as SavedChat[]) {
          found.set(row.id, row);
          void write(async () => {
            const kept = await localCopy(await db, row.id);
            if (newer(kept, row) === row) await (await db)?.put(STORE, row);
          });
        }
      }
      return heads.flatMap((head) => found.get(head.id) ?? []);
    },

    save(row: SavedChat): Promise<void> {
      const db = open();
      return write(async () => {
        await (await db)?.put(STORE, row).catch((error: unknown) => console.warn("[agent] couldn't keep the chat in this browser:", error));
        const { error } = (await remote()?.from(TABLE).upsert(row)) ?? {};
        if (error) failed(error);
      });
    },

    /** Only this browser's copy, unless `everywhere`. */
    remove(id: string, everywhere: boolean): Promise<void> {
      const db = open();
      return write(async () => {
        await (await db)?.delete(STORE, id).catch(() => undefined);
        if (!everywhere) return;
        const { error } = (await remote()?.from(TABLE).delete().eq("id", id)) ?? {};
        if (error) failed(error);
      });
    },
  };
}
