/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A clip becomes an ordinary editor project, which New post, the editor and downloads all use.

import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from "mediabunny";
import { toast } from "somoto";

import { findProject } from "@/components/publish/project-picker";
import { clipExportSettings } from "@/components/sidebar-right/inspector/export-templates";
import { bakedPng, pictureMotion, pictureStyleOf } from "@/lib/clip-pictures";
import { soundStretch } from "@/lib/clip-audio";
import { clipEffects, isSpoken } from "@/lib/clip-sound-effects";
import { soundFxFile, type SoundFxId } from "@/lib/sound-fx";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH } from "@/lib/stream-layouts";
import { chatBoxBand, chatLookOf, chatMotion, chatPlaces, chatStackSpans, clipChats, drawChat, paintChatBox, type ClipChatLook } from "@/lib/clip-chat-messages";
import { clipLength } from "@/lib/clip-cuts";
import { clipPictures, clipMade, duplicateClip, madeStill, clipPostOptions, hookImages, joinedPostOptions, killMotion, killPlace, musicFade, musicSeconds, type ClipEdit, type ClipImage } from "@/lib/clip-studio";
import { clipTagOf, tagIn, tagPng, tagWindow } from "@/lib/clip-tag";
import { emptyProject, needsVideo, uploadedFile } from "@/lib/clip-uploads";
import { frameRateOf } from "@/lib/facecam-find";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import type { StreamVideo } from "@/lib/stream-clips";
import { duplicateProject, keepDraft, projectKey, renameProject, setProjectMaker, type MarkSide, type ProjectInfo } from "@/projects";
import { carryEditorAdditions, compositionSources } from "@/projects/carry-over";
import { createEmptyPost, createPostProject, type PostOptions } from "@/projects/post";
import { exportProjectVideo } from "@/projects/post-export";

import { cleanSoundFile } from "./clean-sound";
import { drawClipTag } from "./clip-canvas";
import { clipKillFiles } from "./clip-killfeed";
import { clipMedia } from "./clip-media";
import { madeCaptionVoice, madeHookVoice, madeTextVoices } from "./clip-voice";
import { movingFiles } from "./moving-pictures";

/** Seconds. */
const CAPTIONED_UNASKED = 180;

export type ClipProject = { project: ProjectInfo; key: string; fps: number | null };

/**
 * The clip's project: the one made before while the clip hasn't changed since, or a new one from the
 * video the editor plays, trimmed to the clip. `remember` keeps which project the clip made; `draft`, that it's
 * only being looked at so far.
 */
export async function clipProject(
  video: StreamVideo,
  clip: ClipEdit,
  remember: (made: NonNullable<ClipEdit["project"]>) => void,
  signal?: AbortSignal,
  markSide: MarkSide = "right",
  draft = false,
): Promise<ClipProject> {
  const made = clipMade(clip);
  const last = clip.project ? await findProject(clip.project.key) : null;
  if (last && clip.project && madeStill(clip)) {
    // Older projects never named their maker, and the mark's corner follows what the preview showed last.
    await setProjectMaker(last.dir, "clip-studio", markSide);
    if (!draft) await keepDraft(last.dir);
    return { project: last, key: clip.project.key, fps: clip.project.fps ?? null };
  }
  if (needsVideo(video, clip)) {
    const project = await createEmptyPost({ name: clip.title, madeIn: "clip-studio", draft });
    if (!project) throw new Error(t("Your projects folder couldn't be opened."));
    remember({ key: projectKey(project), made, title: clip.title, sources: await compositionSources(project.dir) });
    return { project, key: projectKey(project), fps: null };
  }
  const loaded = await clipMedia(video, clip);
  signal?.throwIfAborted();
  const { file } = loaded;
  const offset = loaded.at(clip.start);
  const fps = await frameRateOf(file);
  const kills = await clipKillFiles(clip);
  signal?.throwIfAborted();
  const music = await clipMusicFile(clip);
  signal?.throwIfAborted();
  const soundTrack = await cleanSoundFile(clip, loaded);
  signal?.throwIfAborted();
  // Words changed since the hook's voice was made: it's made again for them, rather than left silent.
  const hookVoice = await madeHookVoice(clip);
  signal?.throwIfAborted();
  const texts = await madeTextVoices(clip);
  signal?.throwIfAborted();
  const captionVoice = await madeCaptionVoice(clip);
  signal?.throwIfAborted();
  const voiced = { ...clip, ...(hookVoice ? { hook: { ...clip.hook, voice: hookVoice } } : {}), ...(texts ? { texts } : {}), ...(captionVoice ? { captions: { ...clip.captions, voice: captionVoice } } : {}) };
  // Making them uses caption time, so a long video only being looked at waits to be asked. A guest would be asked for an account.
  const uncaptioned = draft && !clip.heard && (inGuestMode() || clipLength(clip) > CAPTIONED_UNASKED);
  const project = await createPostProject([file], { ...clipPostOptions(clip, offset), ...(uncaptioned ? { captions: null } : {}), madeIn: "clip-studio", draft: draft && (!last || !!last.draft), kills, killMotion: killMotion(clip), killPlace: killPlace(clip), images: [...(await clipImageFiles(clip)), ...(await clipTagFile(clip, video)), ...(await clipChatFiles(clip))], effects: await clipEffectFiles(voiced), ...(music ? { music } : {}), ...(soundTrack ? { soundTrack } : {}) });
  if (!project) throw new Error(t("Your projects folder couldn't be opened."));
  await setProjectMaker(project.dir, "clip-studio", markSide);
  const key = projectKey(project);
  const sources = await compositionSources(project.dir);
  // What was added to the last one in the editor comes along; Clip Studio's own layers are made fresh.
  if (last && clip.project?.sources) {
    const carried = await carryEditorAdditions(last.dir, project.dir, new Set(clip.project.sources)).catch(() => -1);
    if (carried > 0) toast(t("Kept what you added in the editor"), { description: t("Your last version is still in Projects.") });
    else if (carried < 0) toast.error(t("What you added in the editor couldn't be brought over"), { description: t("Your last version is still in Projects.") });
  }
  remember({ key, made, title: clip.title, fps, sources });
  return { project, key, fps };
}

/** A project of several clips, one after another, and the Clip Studio project it shows as. */
export async function joinClips(clips: { video: StreamVideo; clip: ClipEdit }[], signal?: AbortSignal): Promise<{ made: ClipProject; clip: ClipEdit }> {
  const files: File[] = [];
  const placed: { clip: ClipEdit; offset: number }[] = [];
  let fps: number | null = null;
  // One at a time: each can be a hundred megabytes.
  for (const { video, clip } of clips) {
    const loaded = await clipMedia(video, clip, signal);
    signal?.throwIfAborted();
    files.push(loaded.file);
    placed.push({ clip, offset: loaded.at(clip.start) });
    fps = Math.max(fps ?? 0, (await frameRateOf(loaded.file)) ?? 0) || null;
  }
  signal?.throwIfAborted();
  const project = await createPostProject(files, { ...joinedPostOptions(placed), madeIn: "clip-studio" });
  if (!project) throw new Error(t("Your projects folder couldn't be opened."));
  const clip: ClipEdit = { ...emptyProject(), title: clips[0]!.clip.title, caption: clips[0]!.clip.caption, edited: true };
  const key = projectKey(project);
  clip.project = { key, made: clipMade(clip), title: clip.title, fps, sources: await compositionSources(project.dir) };
  return { made: { project, key, fps }, clip };
}

/** Names the clip's project as the clip. */
export async function renameClipProject(clip: ClipEdit, title: string): Promise<void> {
  const project = clip.project && (await findProject(clip.project.key));
  if (project) await renameProject(project.dir, title);
}

/** The clip again, with a copy of its project when it was worked on in the editor. */
export async function copyClip(clip: ClipEdit, title: string): Promise<ClipEdit> {
  const copy: ClipEdit = { ...duplicateClip(clip), title, edited: true };
  const project = clip.project && madeStill(clip) ? await findProject(clip.project.key) : null;
  if (!project || project.draft) return copy;
  const { dir } = await duplicateProject(project.dir);
  const named = await renameProject(dir, title);
  return { ...copy, project: { ...clip.project!, key: projectKey(named), title: clip.project!.title ?? clip.title } };
}

/** The stretch of the music the clip plays, its fades already in it. */
async function clipMusicFile(clip: ClipEdit): Promise<PostOptions["music"]> {
  const { music } = clip;
  if (!music) return undefined;
  const length = clipLength(clip);
  const seconds = musicSeconds(music, length);
  if (seconds <= 0 || music.volume <= 0) return undefined;
  const found = await uploadedFile(music.file).catch(() => {
    throw new Error(t("This clip's music isn't on this device any more. Add it again in the Audio tab."));
  });
  const stretch = await soundStretch(found, music.from, seconds, (at) => musicFade(music, at, length));
  if (!stretch) throw new Error(t("The music couldn't be read. Try another file."));
  return { file: new File([stretch], "music.wav", { type: "audio/wav" }), volume: music.volume, ...(music.at ? { start: music.at } : {}) };
}

const imageFile = (image: ClipImage, name: string) => new File([image.blob], `${name}.${image.blob.type.split("/")[1]?.replace("jpeg", "jpg") || "png"}`, { type: image.blob.type });

/** The clip's pictures as files for its project, on the post's clock; caption ones drawn in their style. */
async function clipImageFiles(clip: ClipEdit): Promise<NonNullable<PostOptions["images"]>> {
  const hook = hookImages(clip).map((image, i) => ({ file: imageFile(image, `hook-${i + 1}`), on: "hook" as const }));
  const captions = await Promise.all(
    clipPictures(clip).map(async ({ image, start, end, x }, i) => {
      const style = pictureStyleOf(image.style);
      if (image.moving) return { ...(await movingFiles(image, end - start)), on: "captions" as const, start, end, ...pictureMotion(style), ...(x !== undefined ? { x } : {}) };
      const file = new File([await bakedPng(image.blob, style)], `picture-${i + 1}.png`, { type: "image/png" });
      return { file, on: "captions" as const, start, end, ...pictureMotion(style), ...(x !== undefined ? { x } : {}) };
    }),
  );
  return [...hook, ...captions];
}

/** The clip's sound effects as files for its project, on the post's clock; one file per sound. */
async function clipEffectFiles(clip: ClipEdit): Promise<NonNullable<PostOptions["effects"]>> {
  const files = new Map<string, Promise<File>>();
  const made = (sound: SoundFxId) => Promise.resolve(soundFxFile(sound));
  const own = (id: string, voice: boolean) =>
    uploadedFile(id).catch(() => {
      throw new Error(voice ? t("A voiceover on this clip isn't on this device any more. Make it again in the Audio tab.") : t("A sound effect on this clip isn't on this device any more. Add it again in the Audio tab."));
    });
  const fileOf = (key: string, read: () => Promise<File>) => files.get(key) ?? (files.set(key, read()), files.get(key)!);
  return Promise.all(
    clipEffects(clip).map(async ({ effect, start, end }) => {
      const voice = isSpoken(effect) || effect.id === "hook-voice" || /^(text|caption)-voice:/.test(effect.id);
      const file = await ("sound" in effect ? fileOf(`fx:${effect.sound}`, () => made(effect.sound)) : fileOf(effect.file, () => own(effect.file, voice)));
      return { file, start, end, volume: effect.volume, ...(voice ? { name: t("Voiceover") } : {}), ...(effect.from ? { sourceIn: effect.from } : {}) };
    }),
  );
}

/** The clip's chat messages as pictures for its project, on the post's clock, where they were put. */
async function clipChatFiles(clip: ClipEdit): Promise<NonNullable<PostOptions["images"]>> {
  const look = chatLookOf(clip);
  const shown = await Promise.all(clipChats(clip).map(async (entry) => ({ ...entry, canvas: await drawChat(look, entry.chat) })));
  if (look.style === "box") return chatBoxFiles(shown.map((entry) => ({ ...entry, height: entry.canvas.height })), look);
  const places = chatPlaces(shown.map((entry) => ({ ...entry, height: entry.canvas.height })));
  return Promise.all(
    shown
      .map((entry, i) => ({ ...entry, ...places[i]!, i }))
      .filter((entry) => entry.end > entry.start)
      .map(async ({ canvas, start, end, x, y, i }) => {
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
        if (!blob) throw new Error(t("A chat message couldn't be drawn."));
        return { file: new File([blob], `chat-${i + 1}.png`, { type: "image/png" }), on: "captions" as const, start, end, x, y, ...chatMotion(look) };
      }),
  );
}

/** Frames a second while a chat box moves. */
const CHAT_BOX_RATE = 30;

/**
 * The chat box for its project, a picture for each stretch it holds still and numbered frames while it moves,
 * so a long clip with a busy chat stays light. Each is the box's band of the frame, full width.
 */
async function chatBoxFiles(shown: { start: number; end: number; height: number; canvas: HTMLCanvasElement }[], look: ClipChatLook): Promise<NonNullable<PostOptions["images"]>> {
  const band = chatBoxBand(shown, look);
  const height = Math.max(1, band.bottom - band.top);
  const placed = { on: "captions" as const, x: 0.5, y: (band.top + height / 2) / LAYOUT_HEIGHT, in: "none" as const, out: "none" as const, loop: "none" as const };
  const pictures = shown.map((entry) => entry.canvas);
  const paint = async (time: number, name: string) => {
    const canvas = new OffscreenCanvas(LAYOUT_WIDTH, height);
    paintChatBox(canvas.getContext("2d")!, shown, pictures, look, time, 1, band.top);
    return new File([await canvas.convertToBlob({ type: "image/png" })], name, { type: "image/png" });
  };
  return Promise.all(
    chatStackSpans(shown).map(async ({ start, end, moving }, i) => {
      if (!moving) return { file: await paint((start + end) / 2, `chat-box-${i + 1}.png`), start, end, ...placed };
      const count = Math.max(1, Math.ceil((end - start) * CHAT_BOX_RATE - 1e-6));
      const digits = String(count).length;
      const frames = await Promise.all(Array.from({ length: count }, (_, frame) => paint(start + frame / CHAT_BOX_RATE, `frame-${String(frame + 1).padStart(digits, "0")}.png`)));
      return { file: frames[0]!, moving: { frames, frameRate: CHAT_BOX_RATE, width: LAYOUT_WIDTH, height }, start, end, ...placed };
    }),
  );
}

/** The channel tag, drawn, for its project; none when the clip shows none. */
async function clipTagFile(clip: ClipEdit, video: StreamVideo): Promise<NonNullable<PostOptions["images"]>> {
  const drawn = await drawClipTag(clip, video);
  if (!drawn) return [];
  const tag = clipTagOf(clip.tag);
  const file = new File([await tagPng(drawn)], "channel-tag.png", { type: "image/png" });
  const { start, end, leaves } = tagWindow(tag, clipLength(clip));
  return [{ file, on: "tag", x: tag.x, y: tag.y, in: tagIn(tag.animation), start, end, ...(leaves ? { out: "fade" as const } : {}) }];
}

/** Renders the clip's project to an MP4 and hands it to the browser to save. */
export async function downloadClip(made: ClipProject, name: string, onProgress: (percent: number) => void, signal?: AbortSignal): Promise<void> {
  const { file } = await exportProjectVideo(made.project, { settings: clipExportSettings(made.fps), onProgress, signal, download: true });
  saveFile(file, name);
}

/**
 * The clip from its start to its end as the stream showed it: the stream's own picture and sound, with nothing
 * added. Copied rather than re-encoded, so it keeps the stream's size and quality and needs no video encoder.
 */
export async function downloadOriginal(video: StreamVideo, clip: ClipEdit, name: string, signal?: AbortSignal): Promise<void> {
  const loaded = await clipMedia(video, clip, signal);
  signal?.throwIfAborted();
  const target = new BufferTarget();
  const conversion = await Conversion.init({
    input: new Input({ source: new BlobSource(loaded.file), formats: ALL_FORMATS }),
    output: new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target }),
    trim: { start: Math.max(0, loaded.at(clip.start)), end: loaded.at(clip.end) },
    showWarnings: false,
  });
  if (!conversion.isValid) throw new Error(t("This clip's video couldn't be read."));
  const cancel = () => void conversion.cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    await conversion.execute();
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  signal?.throwIfAborted();
  saveFile(new File([target.buffer!], "clip.mp4", { type: "video/mp4" }), t("{name} (original)", { name: name.trim() || t("Untitled clip") }));
}

function saveFile(file: File, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "clip"}.mp4`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
