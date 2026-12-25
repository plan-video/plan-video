/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// GIFs and videos put on a clip: read as they're picked, played in the preview in step with the clip,
// and handed to its project, a GIF as numbered frames and a video as it is.

import { createEffect, createSignal, onCleanup } from "solid-js";

import { gifFrameAt, gifFrames, gifRate, gifTiming, type GifTiming } from "@/lib/clip-moving";
import { clipPictures, imageStyle, newImageId, type ClipEdit, type ClipImage } from "@/lib/clip-studio";
import { keepFile, uploadedFile } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";

export type PickedMoving = Pick<ClipImage, "blob" | "width" | "height" | "moving">;

/** A picture's size in px on the 1080-wide frame, its longer side at its style's size. */
export function movingSize(image: ClipImage): { width: number; height: number } {
  const { size } = imageStyle(image);
  const longer = Math.max(image.width, image.height, 1);
  return { width: Math.max(1, Math.round((image.width * size) / longer)), height: Math.max(1, Math.round((image.height * size) / longer)) };
}

type Decoded = { timing: GifTiming; frames: ImageBitmap[] };

/**
 * A moving picture's frames, fully drawn, each scaled by `fit` from its own size (none drawn without one).
 * Null for one with a single frame, or a browser that can't take them apart.
 */
async function decodeGif(blob: Blob, fit?: (width: number, height: number, count: number) => { width: number; height: number }): Promise<Decoded | null> {
  if (typeof ImageDecoder === "undefined" || !blob.type || !(await ImageDecoder.isTypeSupported(blob.type).catch(() => false))) return null;
  const decoder = new ImageDecoder({ data: blob.stream(), type: blob.type });
  const frames: ImageBitmap[] = [];
  try {
    await decoder.completed;
    const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (count < 2) return null;
    const delays: (number | null)[] = [];
    for (let frameIndex = 0; frameIndex < count; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex });
      try {
        delays.push(image.duration === null ? null : image.duration / 1e6);
        if (fit) {
          const size = fit(image.displayWidth, image.displayHeight, count);
          frames.push(await createImageBitmap(image, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high" }));
        }
      } finally {
        image.close();
      }
    }
    return { timing: gifTiming(delays), frames };
  } catch {
    for (const frame of frames) frame.close();
    return null;
  } finally {
    decoder.close();
  }
}

/** The most bytes of frames one GIF holds in the preview; a long one is drawn smaller rather than outgrow it. */
const PREVIEW_PIXELS = 24_000_000;
/** The preview never draws a picture wider than this. */
const PREVIEW_SIDE = 540;

/** The biggest video file put on a clip. */
const MOST_VIDEO_BYTES = 300 * 1024 * 1024;
/** The biggest GIF; one bigger is a long video saved the wrong way. */
const MOST_GIF_BYTES = 25 * 1024 * 1024;

/**
 * A GIF or video picked from the computer, ready to put on the clip, or null when it isn't one:
 * a still picture is left to be read as one. Throws a message to show when it is one that can't be used.
 */
export async function readMoving(file: File): Promise<PickedMoving | null> {
  if (file.type.startsWith("video/")) return readVideo(file);
  if (!/^image\/(gif|webp|png|avif)$/.test(file.type)) return null;
  const decoded = await decodeGif(file);
  if (!decoded) return null;
  if (file.size > MOST_GIF_BYTES) throw new Error(t("That GIF is too big. Pick one under 25 MB."));
  const size = await createImageBitmap(file).then((bitmap) => {
    const read = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return read;
  });
  return { blob: file, ...size, moving: { seconds: Math.round(decoded.timing.seconds * 1000) / 1000 } };
}

async function readVideo(file: File): Promise<PickedMoving> {
  if (file.size > MOST_VIDEO_BYTES) throw new Error(t("That video is too big. Pick one under 300 MB."));
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    const seconds = track && (await track.canDecode()) ? await input.computeDuration() : 0;
    if (!track || !(seconds > 0)) throw new Error(t("That video can't be played here. Try an MP4."));
    const audio = await input.getPrimaryAudioTrack();
    const sound = !!audio && (await audio.canDecode());
    const width = track.displayWidth;
    const height = track.displayHeight;
    const fit = Math.min(1, PREVIEW_SIDE / Math.max(width, height));
    const sink = new CanvasSink(track, { width: Math.round(width * fit), height: Math.round(height * fit), fit: "fill", poolSize: 1 });
    const first = await sink.getCanvas(await track.getFirstTimestamp());
    if (!first) throw new Error(t("That video can't be played here. Try an MP4."));
    const canvas = first.canvas;
    const still = "convertToBlob" in canvas ? await canvas.convertToBlob({ type: "image/png" }) : await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!still) throw new Error(t("That video can't be played here. Try an MP4."));
    const video = newImageId();
    await keepFile(video, file);
    return { blob: still, width, height, moving: { seconds: Math.round(seconds * 1000) / 1000, video, ...(sound ? { sound: true } : {}) } };
  } finally {
    input.dispose();
  }
}

/** A moving picture in the preview: its frame `age` seconds after it came up, at its size on the frame. */
export type MovingDrawn = { width: number; height: number; frame(age: number): CanvasImageSource | null };

// A GIF's file never changes under its picture's id, so it's taken apart once.
const gifs = new Map<string, { blob: Blob; pending: Promise<Decoded | null> }>();

/** Videos playing in the preview, by picture id. */
const videos = new Map<string, HTMLVideoElement>();

/** The moving picture as the preview draws it, or null when its frames can't be read. */
export async function movingDrawn(image: ClipImage): Promise<MovingDrawn | null> {
  const size = movingSize(image);
  if (image.moving?.video) {
    const id = image.id;
    // Its first frame stands in until the video can show the playhead's.
    const still = await createImageBitmap(image.blob).catch(() => null);
    return { ...size, frame: () => ((videos.get(id)?.readyState ?? 0) >= HTMLMediaElement.HAVE_CURRENT_DATA ? videos.get(id)! : still) };
  }
  let pending = gifs.get(image.id)?.blob === image.blob ? gifs.get(image.id)!.pending : undefined;
  if (!pending) {
    forgetGifs(new Set(), image.id);
    pending = decodeGif(image.blob, (width, height, count) => {
      const budget = Math.sqrt(PREVIEW_PIXELS / count / (width * height));
      const fit = Math.min(1, PREVIEW_SIDE / Math.max(width, height), budget);
      return { width: Math.max(1, Math.round(width * fit)), height: Math.max(1, Math.round(height * fit)) };
    });
    gifs.set(image.id, { blob: image.blob, pending });
  }
  const decoded = await pending;
  if (!decoded) return null;
  return { ...size, frame: (age) => decoded.frames[gifFrameAt(decoded.timing, age)] ?? null };
}

/** Lets go of GIFs no picture on the clip uses any more, or just picture `only`'s. */
export function forgetGifs(keep: Set<string>, only?: string): void {
  for (const [id, { pending }] of gifs) {
    if (keep.has(id) || (only !== undefined && id !== only)) continue;
    gifs.delete(id);
    void pending.then((decoded) => decoded?.frames.forEach((frame) => frame.close()));
  }
}

/** A frame's worth of drift the video is let run before it's put back in step. */
const DRIFT = 0.25;

/**
 * Plays each video on the clip in step with the preview: from its start as the playhead reaches it, at the
 * preview's speed and loudness, still on the playhead's frame while paused. Changes as a new frame is there to draw.
 */
export function useMovingVideos(props: { clip(): ClipEdit; time(): number; playing(): boolean; speed(): number; volume(): number }): () => number {
  const [drawn, setDrawn] = createSignal(0);
  const loading = new Map<string, () => void>();

  createEffect(() => {
    const wanted = new Map((props.clip().images ?? []).flatMap((image) => (image.moving?.video ? [[image.id, image.moving.video] as const] : [])));
    for (const [id, video] of videos) {
      if (wanted.get(id) === video.dataset.file) continue;
      video.pause();
      video.removeAttribute("src");
      loading.get(id)?.();
      loading.delete(id);
      videos.delete(id);
    }
    for (const [id, file] of wanted) {
      if (videos.has(id)) continue;
      const video = document.createElement("video");
      video.dataset.file = file;
      video.playsInline = true;
      video.preload = "auto";
      const shown = () => setDrawn((count) => count + 1);
      video.addEventListener("loadeddata", shown);
      video.addEventListener("seeked", shown);
      videos.set(id, video);
      let url: string | null = null;
      let gone = false;
      loading.set(id, () => {
        gone = true;
        if (url) URL.revokeObjectURL(url);
      });
      void uploadedFile(file)
        .then((found) => {
          if (gone) return;
          url = URL.createObjectURL(found);
          video.src = url;
        })
        .catch(() => {});
    }
  });

  createEffect(() => {
    const now = props.time();
    const playing = props.playing();
    const speed = props.speed();
    const volume = Math.max(0, Math.min(1, props.volume()));
    drawn();
    const shown = new Map(clipPictures(props.clip()).flatMap((entry) => (entry.image.moving?.video ? [[entry.image.id, entry] as const] : [])));
    for (const [id, video] of videos) {
      const entry = shown.get(id);
      if (!entry || now < entry.start || now >= entry.end) {
        if (!video.paused) video.pause();
        continue;
      }
      const age = now - entry.start;
      video.muted = !entry.image.moving?.sound || volume === 0;
      video.volume = volume;
      video.defaultPlaybackRate = video.playbackRate = speed;
      if (playing) {
        if (Math.abs(video.currentTime - age) > DRIFT) video.currentTime = age;
        if (video.paused) void video.play().catch(() => {});
      } else {
        if (!video.paused) video.pause();
        if (Math.abs(video.currentTime - age) > 0.02 && !video.seeking) video.currentTime = age;
      }
    }
  });

  onCleanup(() => {
    for (const [id, video] of videos) {
      video.pause();
      video.removeAttribute("src");
      loading.get(id)?.();
      videos.delete(id);
    }
  });
  return drawn;
}

/** The moving picture for the clip's project, `seconds` of it shown, at its size on the frame. */
export async function movingFiles(image: ClipImage, seconds: number): Promise<{ file: File; moving: { frames?: File[]; frameRate?: number; muted?: boolean; width: number; height: number } }> {
  const size = movingSize(image);
  if (image.moving?.video) {
    const file = await uploadedFile(image.moving.video).catch(() => {
      throw new Error(t("A video on this clip isn't on this device any more. Add it again in the Media tab."));
    });
    return { file, moving: { ...size, ...(image.moving.sound ? {} : { muted: true }) } };
  }
  const made = await gifSequence(image.blob, size, { seconds: () => seconds });
  if (!made) throw new Error(t("A GIF on this clip couldn't be read. Remove it and add it again."));
  return { file: made.frames[0]!, moving: { ...size, ...made } };
}

/** A GIF as numbered PNG frames, playing over for as long as `seconds` says from one pass's length. Null for a still, or a browser that can't take it apart. */
export async function gifSequence(blob: Blob, size: { width: number; height: number }, options: { seconds(pass: number): number; rate?: number }): Promise<{ frames: File[]; frameRate: number } | null> {
  const decoded = await decodeGif(blob, () => size);
  if (!decoded) return null;
  try {
    const rate = options.rate ?? gifRate(decoded.timing);
    const shows = gifFrames(decoded.timing, options.seconds(decoded.timing.seconds), rate);
    const pngs = new Map<number, Promise<Blob>>();
    const png = (frame: number) => {
      let made = pngs.get(frame);
      if (!made) {
        const canvas = new OffscreenCanvas(size.width, size.height);
        canvas.getContext("2d")!.drawImage(decoded.frames[frame]!, 0, 0);
        pngs.set(frame, (made = canvas.convertToBlob({ type: "image/png" })));
      }
      return made;
    };
    const digits = String(shows.length).length;
    const frames = await Promise.all(shows.map(async (frame, i) => new File([await png(frame)], `frame-${String(i + 1).padStart(digits, "0")}.png`, { type: "image/png" })));
    return { frames, frameRate: rate };
  } finally {
    decoded.frames.forEach((frame) => frame.close());
  }
}
