// Cut clips kept a few minutes after they're sent, so the page's player can read them by byte range and start
// playing long before the whole file has reached the page.

import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { rm } from "node:fs/promises";

const KEEP_MS = 10 * 60_000;
const MOST_BYTES = 2 * 1024 ** 3;
// A read under way keeps its open file: removing it only takes the name.
const removeDir = (dir) => void rm(dir, { recursive: true, force: true }).catch(() => {});

export class Played {
  /** @type {Map<string, { dir: string; file: string; size: number; timer: ReturnType<typeof setTimeout> }>} */
  #kept = new Map();
  #keepMs;
  #mostBytes;
  #remove;

  constructor({ keepMs = KEEP_MS, mostBytes = MOST_BYTES, remove = removeDir } = {}) {
    this.#keepMs = keepMs;
    this.#mostBytes = mostBytes;
    this.#remove = remove;
  }

  /** Takes over `dir`, which holds `file`, and returns the id it's read by; the oldest go when they don't all fit. */
  keep(dir, file, size) {
    const id = randomBytes(16).toString("base64url");
    this.#kept.set(id, { dir, file, size, timer: this.#expire(id) });
    let total = 0;
    for (const entry of this.#kept.values()) total += entry.size;
    for (const old of this.#kept.keys()) {
      if (total <= this.#mostBytes || old === id) break;
      total -= this.#kept.get(old).size;
      this.drop(old);
    }
    return id;
  }

  /** The kept clip, its time starting again: an open clip keeps playing for as long as it's read. */
  get(id) {
    const entry = this.#kept.get(id);
    if (!entry) return null;
    clearTimeout(entry.timer);
    entry.timer = this.#expire(id);
    // Most recently read last, so it's the last to go for room.
    this.#kept.delete(id);
    this.#kept.set(id, entry);
    return entry;
  }

  drop(id) {
    const entry = this.#kept.get(id);
    if (!entry) return;
    this.#kept.delete(id);
    clearTimeout(entry.timer);
    this.#remove(entry.dir);
  }

  #expire(id) {
    const timer = setTimeout(() => this.drop(id), this.#keepMs);
    timer.unref?.();
    return timer;
  }
}

/** [start, end] of a `Range: bytes=` header within `size`; null for the whole file, "unsatisfiable" past its end. */
export function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header ?? "").trim());
  // Several ranges, or none: the whole file is a fine answer to either.
  if (!match || (!match[1] && !match[2])) return null;
  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!suffix) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (start >= size || start > end) return "unsatisfiable";
  return [start, end];
}

/** Sends a kept clip, or the part of it `Range` asks for. */
export function sendPlayed(req, res, entry) {
  const range = byteRange(req.headers.range, entry.size);
  const headers = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (range === "unsatisfiable") {
    res.writeHead(416, { ...headers, "Content-Range": `bytes */${entry.size}` });
    res.end();
    return Promise.resolve();
  }
  const [start, end] = range ?? [0, entry.size - 1];
  res.writeHead(range ? 206 : 200, {
    ...headers,
    "Content-Length": end - start + 1,
    ...(range ? { "Content-Range": `bytes ${start}-${end}/${entry.size}` } : {}),
  });
  if (req.method === "HEAD") {
    res.end();
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const read = createReadStream(entry.file, { start, end });
    // A player jumping elsewhere closes its request: that's the end of this read, not a failure.
    res.on("close", () => {
      read.destroy();
      resolve();
    });
    read.on("error", reject).on("end", resolve).pipe(res);
  });
}
