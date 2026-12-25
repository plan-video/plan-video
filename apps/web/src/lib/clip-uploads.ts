/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Projects: clips edited on their own rather than in a stream, listed together as one "stream". Each is read from its own
// file kept on this device, or from the stream its clip was found in; a new one has neither until a video is picked.

import { openDB, type IDBPDatabase } from "idb";

import { effectFiles } from "@/lib/clip-sound-effects";
import { addedClip, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

import type { Crops } from "@/lib/stream-layouts";
import type { StreamVideo } from "@/lib/stream-clips";

export const UPLOADS_ID = "uploads";
export const isUploads = (id: string | undefined) => id === UPLOADS_ID;

/** TikTok's longest upload; captions for longer ones would outgrow one transcription. */
export const MOST_UPLOAD_SECONDS = 10 * 60;

const THUMB_WIDTH = 320;

const round = (value: number) => Math.round(value * 100) / 100;

export function uploadsStream(): ClipStream {
  const video: StreamVideo = { id: UPLOADS_ID, title: "", seconds: 0, channel: "", login: "", game: "", storyboard: null };
  const now = Date.now();
  return { video, clips: [], createdAt: now, updatedAt: now };
}

/** Set up like any clip before it has a video, on a clock of this many seconds. */
const EMPTY_SECONDS = 15;

export const emptyProject = (): ClipEdit => addedClip(0, EMPTY_SECONDS, { ...uploadsStream().video, seconds: EMPTY_SECONDS }, "");

/** Whether a clip is a project still without its video; `video` is what it's read from, as `videoOf` tells it. */
export const needsVideo = (video: Pick<StreamVideo, "id">, clip: ClipEdit): boolean => isUploads(video.id) && !clip.file;

/** What `now` holds that `was` doesn't. */
function chosen<T extends object>(now: T, was: T): Partial<T> {
  return Object.fromEntries(Object.entries(now).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(was[key as keyof T]))) as Partial<T>;
}

/** Puts `source`, an upload or a copy of a found clip, in a project without a video, under everything already set up in it. */
export function filledProject(project: ClipEdit, source: ClipEdit): ClipEdit {
  const blank = emptyProject();
  const set = chosen(project, blank);
  const moved = <T extends { at: number }>(list: T[] | undefined): T[] => (list ?? []).map((item) => ({ ...item, at: round(item.at + source.start - project.start) }));
  const timed = {
    texts: [...(source.texts ?? []), ...moved(project.texts)],
    images: [...(source.images ?? []), ...moved(project.images)],
    effects: [...(source.effects ?? []), ...moved(project.effects)],
    visuals: [...(source.visuals ?? []), ...moved(project.visuals)],
    chats: [...(source.chats ?? []), ...moved(project.chats)],
  };
  // An upload already framed is a portrait one, which only fits filling the frame.
  const layout = !(source.file && source.looked) && set.layout;
  const { sound, music, reduceNoise, evenLoudness, tag, grade, chatLook, pictureStyle, lines, caption, edited } = set;
  const kept = Object.fromEntries(Object.entries({ sound, music, reduceNoise, evenLoudness, tag, grade, chatLook, pictureStyle, lines, caption, edited }).filter(([, value]) => value !== undefined));
  return {
    ...source,
    ...kept,
    ...Object.fromEntries(Object.entries(timed).filter(([, list]) => list.length)),
    ...(layout ? { layout } : {}),
    id: project.id,
    title: project.title || source.title,
    captions: { ...source.captions, ...chosen(project.captions, blank.captions) },
    hook: { ...source.hook, ...chosen(project.hook, blank.hook) },
  };
}

/** A song in the person's music, its file kept under `id` like an upload's. */
export type SavedMusic = { id: string; name: string; seconds: number; addedAt: number; link?: string; shape?: number[] };

// Files stay out of the clips' own store: that one is written again on every edit, and a video would be copied each time.
type FilesDB = IDBPDatabase<{ files: { key: string; value: { id: string; file: File } }; music: { key: string; value: SavedMusic } }>;
const databases = new Map<string, Promise<FilesDB>>();
/** This visit's files, and a guest's only copy. */
const held = new Map<string, File>();

async function owner(): Promise<string | undefined> {
  return supabase ? (await supabase.auth.getSession()).data.session?.user.id : undefined;
}

function database(userId: string): Promise<FilesDB> {
  let open = databases.get(userId);
  if (!open) {
    open = openDB(`plan-video-clip-files.${userId}`, 2, {
      upgrade(db, from) {
        if (from < 1) db.createObjectStore("files", { keyPath: "id" });
        if (from < 2) db.createObjectStore("music", { keyPath: "id" });
      },
    }) as Promise<FilesDB>;
    databases.set(userId, open);
  }
  return open;
}

export async function keepFile(id: string, file: File): Promise<void> {
  held.set(id, file);
  const userId = await owner();
  if (userId) await (await database(userId)).put("files", { id, file });
}

export class UploadGone extends Error {}

export async function uploadedFile(id: string): Promise<File> {
  const kept = held.get(id);
  if (kept) return kept;
  const userId = await owner();
  const row = userId ? await (await database(userId)).get("files", id) : undefined;
  if (!row) throw new UploadGone(t("This clip's video isn't on this device any more. Upload it again."));
  held.set(id, row.file);
  return row.file;
}

/** A guest's music, for this visit only. */
const heldMusic = new Map<string, SavedMusic>();

export async function musicList(): Promise<SavedMusic[]> {
  const userId = await owner();
  const rows = userId ? await (await database(userId)).getAll("music") : [...heldMusic.values()];
  return rows.sort((a, b) => b.addedAt - a.addedAt);
}

export async function keepMusic(music: SavedMusic, file: File): Promise<void> {
  await keepFile(music.id, file);
  heldMusic.set(music.id, music);
  const userId = await owner();
  if (userId) await (await database(userId)).put("music", music);
}

const SHAPE_BARS = 48;
let reading: Promise<unknown> = Promise.resolve();

/** The song's waveform, read once and kept with it. One song at a time; empty when it can't be read. */
export function musicShape(id: string): Promise<number[]> {
  const read = reading.then(async () => {
    const userId = await owner();
    const db = userId ? await database(userId) : null;
    const find = async () => (db ? await db.get("music", id) : heldMusic.get(id));
    const known = (await find())?.shape;
    if (known) return known;
    const { soundShape } = await import("@/lib/clip-audio");
    const shape = (await soundShape(await uploadedFile(id), SHAPE_BARS)) ?? [];
    // Read again: it may have been removed meanwhile.
    const song = await find();
    if (song) {
      heldMusic.set(id, { ...song, shape });
      if (db) await db.put("music", { ...song, shape });
    }
    return shape;
  });
  reading = read.catch(() => {});
  return read;
}

/** Off the list; its file goes once no clip uses it either. */
export async function forgetMusic(id: string): Promise<void> {
  heldMusic.delete(id);
  const userId = await owner();
  if (userId) await (await database(userId)).delete("music", id);
}

/** Drops files no saved clip or saved music uses: run as the page opens, so a deletion can still be undone until then. */
export async function forgetUnusedFiles(userId: string | undefined, streams: ClipStream[]): Promise<void> {
  if (!userId) return;
  const db = await database(userId);
  const used = new Set([
    ...streams.flatMap((stream) => stream.clips.flatMap((clip) => [clip.file, clip.music?.file, ...effectFiles(clip), ...(clip.images ?? []).map((image) => image.moving?.video)].filter((id): id is string => !!id))),
    ...(await db.getAllKeys("music")),
  ]);
  for (const id of await db.getAllKeys("files")) if (!used.has(id)) await db.delete("files", id);
}

export type UploadInfo = { seconds: number; width: number; height: number; thumb: string | undefined };

/** The video's length, size and a still for the list; null when it isn't a video this browser can play. */
export async function readUpload(file: File): Promise<UploadInfo | null> {
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return null;
    const seconds = await input.computeDuration();
    if (!(seconds > 0)) return null;
    const width = track.displayWidth;
    const height = track.displayHeight;
    let thumb: string | undefined;
    try {
      const sink = new CanvasSink(track, { width: THUMB_WIDTH, height: Math.round((THUMB_WIDTH * height) / width), fit: "fill", poolSize: 1 });
      const frame = await sink.getCanvas(Math.min(1, seconds / 2));
      if (frame) thumb = await stillOf(frame.canvas);
    } catch {
      // A clip without a still still opens.
    }
    return { seconds, width, height, thumb };
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

async function stillOf(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<string> {
  const blob = "convertToBlob" in canvas ? await canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 }) : await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
  if (!blob) throw new Error("no still");
  return await new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The largest 9:16 box in the middle of the picture, as shares of it. */
function portraitCrop(width: number, height: number): Crops {
  const aspect = width / height;
  const tall = 9 / 16;
  const box = aspect > tall ? { width: tall / aspect, height: 1 } : { width: 1, height: aspect / tall };
  return { gameplay: { x: (1 - box.width) / 2, y: (1 - box.height) / 2, ...box } };
}

/** The whole upload as a clip. A portrait video already fits the post, so it fills the frame instead of looking for a facecam. */
export function clipOfUpload(fileId: string, info: UploadInfo, title: string): ClipEdit {
  const seconds = round(info.seconds);
  const clip = addedClip(0, seconds, { ...uploadsStream().video, seconds }, title);
  const portrait = info.height > info.width;
  return {
    ...clip,
    end: seconds,
    range: { start: 0, end: seconds },
    file: fileId,
    ...(portrait ? { layout: "fullscreen", crops: portraitCrop(info.width, info.height), looked: true } : {}),
    ...(info.thumb ? { thumb: info.thumb } : {}),
  };
}

/** The file's name without its extension, as the clip's first title. */
export const uploadTitle = (file: File) => file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
