// A window of a broadcast as one small picture, so the model picking moments can see what happened on screen.

import { spawn } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { writeStretch } from "./sources.mjs";

const FRAMES = 12;
const COLUMNS = 4;
/** The broadcast's smallest picture is plenty for a frame 256 wide, and the quickest to fetch. */
const LINES = 160;
const WIDTH = 256;
const TIMEOUT_MS = 60_000;

function run(ffmpeg, args, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "ignore", "pipe"], timeout: TIMEOUT_MS, signal });
    let stderr = "";
    child.stderr.on("data", (data) => (stderr = (stderr + data).slice(-1000)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg couldn't make the frames: ${stderr.trim().split("\n").at(-1) ?? code}`))));
  });
}

/**
 * [start, end) of broadcast `id` as twelve frames in rows of four: `{ image, every }`, the JPEG in base64
 * and the seconds between frames, the first at `start`.
 */
export async function contactSheet(id, start, end, { dir, env = {}, fetchImpl, signal, remux }) {
  const every = (end - start) / FRAMES;
  const file = join(dir, `frames-${Math.round(start)}-${Math.round(end)}.mp4`);
  const out = `${file}.jpg`;
  try {
    const offset = await writeStretch(id, start, end, LINES, file, { fetchImpl, env, signal, remux });
    // Six of these run at once per scan, so each keeps to one core.
    await run(
      env.ffmpeg || "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-y", "-threads", "1", "-filter_threads", "1", "-ss", offset.toFixed(3), "-t", String(end - start), "-i", file, "-vf", `fps=1/${every.toFixed(3)},scale=${WIDTH}:-2,tile=${COLUMNS}x${FRAMES / COLUMNS}`, "-frames:v", "1", "-q:v", "5", out],
      signal,
    );
    return { image: (await readFile(out)).toString("base64"), every: Math.round(every * 100) / 100 };
  } finally {
    await Promise.all([rm(file, { force: true }), rm(out, { force: true })]).catch(() => {});
  }
}
