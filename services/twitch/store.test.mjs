import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { createStore } from "./store.mjs";

const KEY = randomBytes(32).toString("base64");

/** One twitch_channels row, read and patched the way PostgREST would. */
function fakeRest(row) {
  return async (method, path, body) => {
    if (method === "PATCH") Object.assign(row, body);
    if (method !== "GET") return null;
    const id = decodeURIComponent(/broadcaster_id=eq\.([^&]+)/.exec(path)?.[1] ?? "");
    return id === row.broadcaster_id ? [{ ...row }] : [];
  };
}

function setup(key = KEY) {
  const row = { user_id: "u1", broadcaster_id: "1001", login: "lirik", name: "LIRIK", picture: null, commands: ["!clip"], hotkey: null };
  const rest = fakeRest(row);
  const store = createStore({ rest, key });
  return { row, store, rest };
}

/** With a sealed login, as saveChannel leaves it, so the row can be opened. */
async function connected(key = KEY) {
  const made = setup(key);
  await made.store.saveSession({ userId: "u1", broadcasterId: "1001" }, { access: "a", refresh: "r", expiresAt: 0 });
  return made;
}

test("a hotkey link opens only its own channel, and stops working once reset or turned off", async () => {
  const { store } = await connected();
  assert.equal(store.hotkeyLink(await store.channelOfBroadcaster("1001")), null);

  await store.saveHotkey("u1", true);
  const first = store.hotkeyLink(await store.channelOfBroadcaster("1001"));
  assert.match(first, /^1001\.[\w-]{43}$/);
  assert.equal((await store.channelOfHotkey(first))?.userId, "u1");

  const [id, mac] = first.split(".");
  for (const forged of [`${id}.${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`, `${id}.`, `1002.${mac}`, mac, "", "1001.1001.1001", `${first}x`]) assert.equal(await store.channelOfHotkey(forged), null, forged);

  await store.saveHotkey("u1", true);
  const second = store.hotkeyLink(await store.channelOfBroadcaster("1001"));
  assert.notEqual(second, first);
  assert.equal(await store.channelOfHotkey(first), null);
  assert.equal((await store.channelOfHotkey(second))?.userId, "u1");

  await store.saveHotkey("u1", false);
  assert.equal(store.hotkeyLink(await store.channelOfBroadcaster("1001")), null);
  assert.equal(await store.channelOfHotkey(second), null);
});

test("a hotkey link made with another server's key doesn't open the channel", async () => {
  const { store, row } = await connected();
  await store.saveHotkey("u1", true);
  const link = store.hotkeyLink(await store.channelOfBroadcaster("1001"));
  const other = createStore({ rest: fakeRest(row), key: randomBytes(32).toString("base64") });
  assert.equal(await other.channelOfHotkey(link), null);
});
