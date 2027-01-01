/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { AssetLibrary } from "@plan.video/assets";

import { importFiles } from "@/engine/asset-actions";
import { KILLFEED_FOLDER } from "@/engine/killfeed-picture";
import { generateProjectName } from "@/lib/db";
import { t } from "@/lib/i18n";
import { POST_CAMERA, buildPost, type HookSounds, type PostCaptions, type PostImage, type PostMovedCaptions, type PostClip, type PostFraming, type PostHook, type KillPlace, type PostKill, type PostKillMotion, type PostLines, type PostMusic, type PostEffect, type PostNode, type PostTag, type PostText, type PictureMotion } from "@/lib/post-builder";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, type Box, type CamSpots, type Crops } from "@/lib/stream-layouts";

import hookInUrl from "../../../../assets/sounds/hook-in.wav?url";
import hookOutUrl from "../../../../assets/sounds/hook-out.wav?url";

import { writeBrowserComposition, type SavedNode } from "./composition";
import { createBrowserProjectFS } from "./browser";
import { createProject, ensureProjectsRoot, type ProjectMaker } from "./host";

import type { Transcript, TranscriptWord } from "@plan.video/assets";
import type { GradeValues } from "@plan.video/runtime";
import type { TextOnPost } from "@/lib/clip-texts";
import type { PostVisual } from "@/lib/clip-visual-effects";
import type { ProjectInfo } from "./types";

export type PostOptions = {
  /** The project's name; one is made up when left out. */
  name?: string;
  madeIn?: ProjectMaker;
  draft?: boolean;
  layoutId: string;
  captions: PostCaptions | null;
  /** A line shown big over the first seconds. */
  hook?: PostHook | null;
  /** Per file: the stretch of it to use, in seconds, or several played one after another. */
  trims?: (Trim | Trim[] | undefined)[];
  /** What's said, timed on the finished post, so the captions need no transcribing. */
  transcript?: Transcript;
  /** Words of voices switched off, out of `transcript` but kept so they can be switched back on. */
  aside?: TranscriptWord[];
  /** Captions moved on their own, out of `transcript`: each place gets its own caption layer, `y` a share of the height. */
  movedCaptions?: { y: number; transcript: Transcript }[];
  /** Crops found for the clips, as fractions of the source. */
  crops?: Crops;
  /** The source's picture inside its black bars, as fractions of it. */
  picture?: Box;
  camSpots?: CamSpots;
  /** Killfeed pictures, each up from `start` to `end` seconds into the post. */
  kills?: { file: File; start: number; end: number }[];
  killMotion?: PostKillMotion;
  killPlace?: KillPlace;
  lines?: PostLines | null;
  /** Pictures riding the hook, or up over the captions from `start` to `end` seconds into the post. */
  images?: ({ file: File; on: "hook" } | ({ file: File; on: "captions"; start: number; end: number; moving?: MovingFiles; row?: string } & PictureMotion) | ({ file: File } & PostTag))[];
  /** The clips' own sound, as a share of how loud they are. */
  sound?: number;
  /** A sound file of the person's own under the clips, from `start` seconds into the post (0 when left out). */
  music?: { file: File; volume: number; start?: number };
  /** The clips' own sound, cleaned up, on the post's clock; played in place of the videos' sound. */
  soundTrack?: File;
  /** Sound effects, each from `start` to `end` seconds into the post. */
  effects?: { file: File; start: number; end: number; volume: number; name?: string; sourceIn?: number }[];
  /** Zooms, shakes and flashes on the picture. */
  visuals?: PostVisual[];
  /** The colour grade on the picture, as `<grade>` takes it. */
  grade?: Partial<GradeValues>;
  /** Text put anywhere on the post. */
  texts?: TextOnPost[];
};

/** `layoutId` and `framed`: shown that way in place of the post's own. */
type Trim = { start: number; duration: number; layoutId?: string; framed?: PostFraming };

/** A GIF as its numbered `frames` at `frameRate`, or a video as the picture's own file; shown `width` × `height` px. */
type MovingFiles = { frames?: File[]; frameRate?: number; muted?: boolean; width: number; height: number };

const CLIPS_FOLDER = "clips";
const SOUNDS_FOLDER = "sounds";
const PICTURES_FOLDER = "pictures";
const CAPTIONS_FOLDER = "captions";

function toSaved(entry: PostNode, next: () => string): SavedNode {
  return {
    tag: entry.tag,
    props: entry.props,
    ...(entry.text !== undefined ? { text: entry.text } : {}),
    source: next(),
    children: entry.children.map((child) => toSaved(child, next)),
  };
}

/** Clips import one at a time to keep their order; non-video files are left out. Null with no projects folder. */
export async function createPostProject(files: ReadonlyArray<File>, options: PostOptions): Promise<ProjectInfo | null> {
  if (!(await ensureProjectsRoot())) return null;

  const name = options.name?.trim() || generateProjectName();
  const project = await createProject(name, options.madeIn, options.draft);

  const library = new AssetLibrary(createBrowserProjectFS(project.dir));
  const clips: PostClip[] = [];
  let captionsSrc: string | undefined;
  const movedCaptions: PostMovedCaptions[] = [];
  const kills: PostKill[] = [];
  let hookSounds: HookSounds | undefined;
  const images: PostImage[] = [];
  let music: PostMusic | undefined;
  let soundTrack: { src: string } | undefined;
  const effects: PostEffect[] = [];
  const texts: PostText[] = [];
  try {
    await library.load();
    for (const [index, file] of files.entries()) {
      const [asset] = await importFiles(library, [file], CLIPS_FOLDER);
      if (asset?.type !== "VIDEO") continue;
      const trim = options.trims?.[index];
      for (const piece of Array.isArray(trim) ? trim : [trim]) {
        const sourceIn = piece ? Math.min(Math.max(0, piece.start), asset.duration) : 0;
        const duration = piece ? Math.min(piece.duration, asset.duration - sourceIn) : asset.duration;
        if (duration > 0) clips.push({ src: asset.path, width: asset.width, height: asset.height, duration, ...(sourceIn ? { sourceIn } : {}), ...(piece?.layoutId ? { layoutId: piece.layoutId } : {}), ...(piece?.framed ? { framed: piece.framed } : {}) });
      }
    }
    if ((options.transcript?.length || options.aside?.length) && clips.length) {
      const file = new File([JSON.stringify(options.transcript ?? [])], `${name}.json`, { type: "application/json" });
      const [asset] = await importFiles(library, [file], CAPTIONS_FOLDER);
      if (asset?.type === "TRANSCRIPT") {
        captionsSrc = asset.path;
        if (options.aside?.length) library.update(asset, { aside: options.aside });
      }
    }
    for (const [index, moved] of (clips.length ? (options.movedCaptions ?? []) : []).entries()) {
      const file = new File([JSON.stringify(moved.transcript)], `${name} ${index + 2}.json`, { type: "application/json" });
      const [asset] = await importFiles(library, [file], CAPTIONS_FOLDER);
      if (asset?.type === "TRANSCRIPT") movedCaptions.push({ y: moved.y, src: asset.path, starts: moved.transcript.flatMap((segment) => segment.words.map((word) => word.start)) });
    }
    // One at a time: two of the same kill share a file name.
    for (const kill of clips.length ? (options.kills ?? []) : []) {
      const [asset] = await importFiles(library, [kill.file], KILLFEED_FOLDER);
      if (asset?.type === "IMAGE") kills.push({ src: asset.path, width: asset.width, height: asset.height, start: kill.start, end: kill.end });
    }
    if (clips.length && options.hook?.motion === "drop" && options.hook.sounds) hookSounds = await importHookSounds(library);
    // One at a time, as the kills.
    for (const [index, image] of (clips.length ? (options.images ?? []) : []).entries()) {
      if (image.on === "captions" && image.moving) {
        const { width, height, frameRate, muted } = image.moving;
        const src = await importMoving(library, image.file, image.moving, index + 1);
        if (src) images.push({ src, width, height, on: "captions", start: image.start, end: image.end, x: image.x, y: image.y, in: image.in, out: image.out, loop: image.loop, moving: { ...(frameRate ? { frameRate } : {}), ...(muted ? { muted } : {}) } });
        continue;
      }
      const [asset] = await importFiles(library, [image.file], PICTURES_FOLDER);
      if (asset?.type !== "IMAGE") continue;
      const picture = { src: asset.path, width: asset.width, height: asset.height };
      if (image.on === "hook") images.push({ ...picture, on: "hook" });
      else if (image.on === "tag") images.push({ ...picture, on: "tag", x: image.x, y: image.y, in: image.in, start: image.start, end: image.end, out: image.out });
      else images.push({ ...picture, on: "captions", start: image.start, end: image.end, x: image.x, y: image.y, in: image.in, out: image.out, loop: image.loop, ...(image.row ? { row: image.row } : {}) });
    }
    if (clips.length && options.soundTrack) {
      const [asset] = await importFiles(library, [options.soundTrack], SOUNDS_FOLDER);
      if (asset?.type !== "AUDIO") throw new Error(t("The clip's sound couldn't be cleaned up. Turn off Reduce noise and Even out loudness, then try again."));
      soundTrack = { src: asset.path };
    }
    if (clips.length && options.music) {
      const [asset] = await importFiles(library, [options.music.file], SOUNDS_FOLDER);
      if (asset?.type !== "AUDIO") throw new Error(t("The music couldn't be read. Try another file."));
      music = { src: asset.path, seconds: asset.duration, volume: options.music.volume, ...(options.music.start ? { start: options.music.start } : {}) };
    }
    // One import per file, however often it plays.
    const imported = new Map<File, string>();
    for (const effect of clips.length ? (options.effects ?? []) : []) {
      let src = imported.get(effect.file);
      if (!src) {
        const [asset] = await importFiles(library, [effect.file], SOUNDS_FOLDER);
        if (asset?.type !== "AUDIO") throw new Error(t("A sound effect couldn't be read. Remove it and add it again."));
        imported.set(effect.file, (src = asset.path));
      }
      effects.push({ src, start: effect.start, end: effect.end, volume: effect.volume, ...(effect.name ? { name: effect.name } : {}), ...(effect.sourceIn ? { sourceIn: effect.sourceIn } : {}) });
    }
    for (const [index, { picture, ...text }] of (clips.length ? (options.texts ?? []) : []).entries()) {
      const file = picture && new File([picture], `text-${index + 1}.${picture.type.split("/")[1]?.replace("jpeg", "jpg") || "png"}`, { type: picture.type });
      const [asset] = file ? await importFiles(library, [file], PICTURES_FOLDER) : [];
      texts.push(asset?.type === "IMAGE" ? { ...text, picture: asset.path } : text);
    }
  } finally {
    await library.dispose();
  }
  if (!clips.length) throw new Error(t("None of the files could be read as video."));

  const scene = buildPost({ name, clips, layoutId: options.layoutId, captions: options.captions, captionsSrc, movedCaptions, crops: options.crops, picture: options.picture, camSpots: options.camSpots, hook: options.hook, kills, killMotion: options.killMotion, killPlace: options.killPlace, lines: options.lines, hookSounds, images, sound: options.sound, soundTrack, music, effects, visuals: options.visuals, grade: options.grade, texts });

  let stamp = 0;
  await writeBrowserComposition(project.dir, {
    version: 1,
    camera: [...POST_CAMERA],
    children: [toSaved(scene, () => `index.tsx:s${++stamp}`)],
  });
  return project;
}

/** A portrait video with nothing in it yet. Null with no projects folder. */
export async function createEmptyPost(options: Pick<PostOptions, "name" | "madeIn" | "draft">): Promise<ProjectInfo | null> {
  if (!(await ensureProjectsRoot())) return null;
  const name = options.name?.trim() || generateProjectName();
  const project = await createProject(name, options.madeIn, options.draft);
  const scene: PostNode = { tag: "scene", props: { name, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT, fill: "#000000", active: true }, children: [] };
  await writeBrowserComposition(project.dir, { version: 1, camera: [...POST_CAMERA], children: [toSaved(scene, () => "index.tsx:s1")] });
  return project;
}

/** A portrait video with a song on it, and nothing to see yet. Null with no projects folder. */
export async function createSongProject(file: File, name: string): Promise<ProjectInfo | null> {
  if (!(await ensureProjectsRoot())) return null;
  const project = await createProject(name.trim() || generateProjectName());
  const library = new AssetLibrary(createBrowserProjectFS(project.dir));
  try {
    await library.load();
    const [asset] = await importFiles(library, [file], SOUNDS_FOLDER);
    if (asset?.type !== "AUDIO") throw new Error(t("The music couldn't be read. Try another file."));
    const song: PostNode = { tag: "audio", props: { name, src: asset.path, start: 0, end: Math.round(asset.duration * 1000) / 1000 }, children: [] };
    const scene: PostNode = { tag: "scene", props: { name, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT, fill: "#000000", active: true }, children: [song] };
    let stamp = 0;
    await writeBrowserComposition(project.dir, { version: 1, camera: [...POST_CAMERA], children: [toSaved(scene, () => `index.tsx:s${++stamp}`)] });
  } finally {
    await library.dispose();
  }
  return project;
}

/** A GIF's frames go in as one image sequence, a video as itself; null when it can't be read. */
async function importMoving(library: AssetLibrary, file: File, moving: MovingFiles, n: number): Promise<string | null> {
  if (!moving.frames) {
    const [asset] = await importFiles(library, [file], PICTURES_FOLDER);
    return asset?.type === "VIDEO" ? asset.path : null;
  }
  const folder = `assets/${PICTURES_FOLDER}/gif-${n}`;
  for (const frame of moving.frames) await library.fs.write(`${folder}/${frame.name}`, frame);
  const { assets } = await library.import([folder], { folder: PICTURES_FOLDER });
  if (assets[0]?.type !== "SEQUENCE") throw new Error(t("A GIF on this clip couldn't be added to its project. Remove it and add it again."));
  return assets[0].path;
}

/** The hook's sounds as files of the project's own, so it plays them offline and when moved; none when one can't be read. */
export async function importHookSounds(library: AssetLibrary): Promise<HookSounds | undefined> {
  const files = await Promise.all(
    [hookInUrl, hookOutUrl].map(async (url, i) => {
      const response = await fetch(url);
      if (!response.ok) return null;
      return new File([await response.blob()], i ? "hook-out.wav" : "hook-in.wav", { type: "audio/wav" });
    }),
  ).catch(() => []);
  const [comeIn, leave] = files;
  if (!comeIn || !leave) return;
  // One at a time, so each lands where it's asked for.
  const [first] = await importFiles(library, [comeIn], SOUNDS_FOLDER);
  const [second] = await importFiles(library, [leave], SOUNDS_FOLDER);
  if (first?.type !== "AUDIO" || second?.type !== "AUDIO") return;
  return { in: first.path, out: second.path };
}
