/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, beforeEach, expect, test, vi } from "vitest";

class FakeTransaction extends EventTarget {
  error: DOMException | null = null;
}

beforeEach(() => {
  for (const name of ["IDBDatabase", "IDBObjectStore", "IDBIndex", "IDBCursor", "IDBRequest"]) vi.stubGlobal(name, class {});
  vi.stubGlobal("IDBTransaction", FakeTransaction);
});
afterEach(() => vi.unstubAllGlobals());

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

// idb makes `done` for every transaction, read shortcuts like `db.get` included, which never await it.
test("an aborted transaction nobody awaits rejects nothing unhandled, and done still rejects for those who do", async () => {
  const { wrap } = await import("idb");
  const unhandled: unknown[] = [];
  const listen = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", listen);
  try {
    const ignored = new FakeTransaction();
    wrap(ignored as unknown as IDBTransaction);
    ignored.dispatchEvent(new Event("abort"));

    const awaited = new FakeTransaction();
    const done = (wrap(awaited as unknown as IDBTransaction) as unknown as { done: Promise<void> }).done;
    awaited.dispatchEvent(new Event("abort"));
    await expect(done).rejects.toMatchObject({ name: "AbortError" });

    await nextTurn();
    expect(unhandled).toEqual([]);
  } finally {
    process.off("unhandledRejection", listen);
  }
});
