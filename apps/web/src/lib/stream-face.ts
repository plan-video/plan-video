/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Finds the streamer's best moment on camera in a stream, for its thumbnail: the camera is found in a few frames,
// the face in each of many is judged for its expression, and the person is cut out of the best one. All of it runs
// on this device; only the finished cut-out is uploaded.

import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";

import { removeImageBackground } from "@/lib/background-removal";
import { cameraIsTheStream, findLookIn } from "@/lib/facecam-find";
import { frameBlob, uploadPicture } from "@/lib/vod-studio";

import type { Box } from "./vod-thumbnail";

const MOMENTS = 48;
/** The camera is found in this many of them. */
const FOR_CAMERA = 6;
const AT_ONCE = 3;
/** A face this good ends the search. */
const GREAT = 1.2;
const LEAST = -0.3;
/** Cut-outs tried, best face first, before giving up on the stream. */
const TRIES = 4;
const MOST_MISSED = 6;
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** Moments across a stretch, clear of its waiting and ending screens, in an order that covers all of it early on. */
export const momentsOf = (start: number, end: number): number[] =>
  Array.from({ length: MOMENTS }, (_, index) => Math.round(start + (end - start) * (0.06 + (0.88 * ((index * 19) % MOMENTS)) / MOMENTS)));

/** What a face is doing, each 0 to 1, and which way it's turned, in degrees. */
export type Expression = { jaw: number; smile: number; brow: number; blink: number; down: number; yaw: number; pitch: number };

/** How well a face does on a thumbnail: smiling or shouting, eyes open, looking out of it. */
export const scoreOf = (face: Expression): number =>
  Math.min(face.jaw, 0.6) * 1.6 +
  face.smile * 1.3 +
  face.brow * 0.4 -
  face.blink * 1.4 -
  Math.max(0, face.down - 0.35) * 0.8 -
  Math.max(0, Math.abs(face.yaw) - 12) / 35 -
  Math.max(0, Math.abs(face.pitch) - 14) / 40;

/** The part of `camera` to cut a person out of: around their face and down to the camera's edge, all in the frame's pixels. */
export function aroundFace(face: Box, camera: Box): Box {
  const middle = face.x + face.w / 2;
  const left = Math.max(camera.x, middle - face.h * 2.1);
  const right = Math.min(camera.x + camera.w, middle + face.h * 2.1);
  const top = Math.max(camera.y, face.y - face.h * 1.1);
  const foot = Math.min(camera.y + camera.h, face.y + face.h * 3.4);
  return { x: left, y: top, w: right - left, h: foot - top };
}

/** Whether a cut-out is a whole person: standing on the picture's bottom edge, big enough in it, with the face at `face` kept. */
export function isPerson({ data, width, height }: Pick<ImageData, "data" | "width" | "height">, face: { x: number; y: number }): boolean {
  let [area, top, bottom] = [0, height, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 60) {
        area++;
        if (y < top) top = y;
        bottom = y;
      }
  const middle = data[(Math.round(face.y) * width + Math.round(face.x)) * 4 + 3];
  return middle > 200 && bottom >= height * 0.985 - 1 && area > width * height * 0.12 && bottom - top > height * 0.5;
}

let landmarker: Promise<FaceLandmarker> | null = null;
function faces(): Promise<FaceLandmarker> {
  landmarker ??= import("@mediapipe/tasks-vision").then(({ FaceLandmarker }) =>
    FaceLandmarker.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      { baseOptions: { modelAssetPath: MODEL }, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true, numFaces: 1, runningMode: "IMAGE", minFaceDetectionConfidence: 0.3 },
    ),
  );
  landmarker.catch(() => (landmarker = null));
  return landmarker;
}

function canvasOf(width: number, height: number) {
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  return { canvas, context };
}

type Judged = { at: number; score: number; face: Box };

/** The face in `camera` of a frame, judged; null when there's none. */
function judge(finder: FaceLandmarker, frame: ImageBitmap, camera: Box, at: number): Judged | null {
  // A camera is a few hundred pixels of the stream: the finder does better on it enlarged.
  const scale = Math.min(2, 1600 / camera.w);
  const { canvas, context } = canvasOf(camera.w * scale, camera.h * scale);
  context.drawImage(frame, camera.x, camera.y, camera.w, camera.h, 0, 0, canvas.width, canvas.height);
  const { faceLandmarks, faceBlendshapes, facialTransformationMatrixes } = finder.detect(canvas);
  const [points, matrix] = [faceLandmarks[0], facialTransformationMatrixes[0]?.data];
  if (!points || !matrix) return null;
  const shape = Object.fromEntries((faceBlendshapes[0]?.categories ?? []).map((one) => [one.categoryName, one.score]));
  const both = (name: string) => ((shape[`${name}Left`] ?? 0) + (shape[`${name}Right`] ?? 0)) / 2;
  const degrees = 180 / Math.PI;
  const [xs, ys] = [points.map((one) => one.x), points.map((one) => one.y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return {
    at,
    score: scoreOf({ jaw: shape.jawOpen ?? 0, smile: both("mouthSmile"), brow: shape.browInnerUp ?? 0, blink: both("eyeBlink"), down: both("eyeLookDown"), yaw: Math.asin(-matrix[2]) * degrees, pitch: Math.atan2(matrix[6], matrix[10]) * degrees }),
    face: { x: camera.x + x * camera.w, y: camera.y + y * camera.h, w: (Math.max(...xs) - x) * camera.w, h: (Math.max(...ys) - y) * camera.h },
  };
}

/** `values` averaged over the pixels around each, `reach` to every side. */
function averaged(values: Float32Array, width: number, height: number, reach: number): Float32Array {
  const pass = (from: Float32Array, step: number, along: number, lines: number, next: number) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line++) {
      const start = line * next;
      const read = (at: number) => from[start + Math.min(along - 1, Math.max(0, at)) * step];
      let sum = 0;
      for (let at = -reach; at <= reach; at++) sum += read(at);
      for (let at = 0; at < along; at++) {
        to[start + at * step] = sum / (reach * 2 + 1);
        sum += read(at + reach + 1) - read(at - reach);
      }
    }
    return to;
  };
  return pass(pass(values, 1, width, height, width), width, height, width, 1);
}

/** A webcam's cut-out made fit for a thumbnail: shadows lifted, a little sharper and richer, its edge drawn in and softened. */
function polish(picture: ImageData): void {
  const { data, width, height } = picture;
  const count = width * height;
  const plane = () => new Float32Array(count);
  const colours = [plane(), plane(), plane()];
  const edge = plane();
  for (let at = 0; at < count; at++) {
    for (let one = 0; one < 3; one++) colours[one][at] = 255 * 1.03 * (data[at * 4 + one] / 255) ** 0.86;
    const [x, y] = [at % width, Math.floor(at / width)];
    let least = data[at * 4 + 3];
    // The picture's own edges aren't the person's.
    if (x > 0) least = Math.min(least, data[at * 4 - 1]);
    if (x < width - 1) least = Math.min(least, data[at * 4 + 7]);
    if (y > 0) least = Math.min(least, data[(at - width) * 4 + 3]);
    if (y < height - 1) least = Math.min(least, data[(at + width) * 4 + 3]);
    edge[at] = least;
  }
  const soft = colours.map((one) => averaged(averaged(one, width, height, 2), width, height, 2));
  const alpha = averaged(edge, width, height, 1);
  for (let at = 0; at < count; at++) {
    const [r, g, b] = colours.map((one, index) => ((one[at] * 1.5 - soft[index][at] * 0.5) - 127.5) * 1.07 + 127.5);
    const grey = 0.213 * r + 0.715 * g + 0.072 * b;
    data[at * 4] = grey + (r - grey) * 1.2;
    data[at * 4 + 1] = grey + (g - grey) * 1.2;
    data[at * 4 + 2] = grey + (b - grey) * 1.2;
    data[at * 4 + 3] = alpha[at];
  }
}

const pngOf = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The cut-out couldn't be saved."))), "image/png"));

/** The person in `frame` cut out around `face`, ready to upload, or null when the cut-out isn't a whole person. */
async function cutOut(frame: ImageBitmap, face: Box, camera: Box): Promise<Blob | null> {
  const from = aroundFace(face, camera);
  const scale = Math.min(3, 960 / from.h);
  const { canvas, context } = canvasOf(from.w * scale, from.h * scale);
  context.drawImage(frame, from.x, from.y, from.w, from.h, 0, 0, canvas.width, canvas.height);
  const cut = await createImageBitmap((await removeImageBackground(await pngOf(canvas))).blob);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(cut, 0, 0, canvas.width, canvas.height);
  cut.close();
  const picture = context.getImageData(0, 0, canvas.width, canvas.height);
  if (!isPerson(picture, { x: (face.x + face.w / 2 - from.x) * scale, y: (face.y + face.h / 2 - from.y) * scale })) return null;
  polish(picture);
  context.putImageData(picture, 0, 0);
  return pngOf(canvas);
}

async function look(vod: string, stretch: { start: number; end: number }, category: string): Promise<string | null> {
  const moments = momentsOf(stretch.start, stretch.end);
  let missed = 0;
  const frameAt = async (at: number) => {
    try {
      return await createImageBitmap(await frameBlob(vod, at, true));
    } catch (error) {
      if (++missed > MOST_MISSED) throw error;
      return null;
    }
  };
  const first = (await Promise.all(moments.slice(0, FOR_CAMERA).map(async (at) => ({ at, frame: await frameAt(at) })))).flatMap(({ at, frame }) => (frame ? [{ at, frame }] : []));
  if (first.length < 3) throw new Error("The stream's frames couldn't be loaded.");
  const { width, height } = first[0].frame;
  const found = (await findLookIn(first.map((one) => one.frame), category)).crops.facecam;
  if (!found && !cameraIsTheStream(category)) {
    first.forEach((one) => one.frame.close());
    return null;
  }
  const camera = found ? { x: found.x * width, y: found.y * height, w: found.width * width, h: found.height * height } : { x: 0, y: 0, w: width, h: height };
  const finder = await faces();
  const judged: Judged[] = [];
  const see = (at: number, frame: ImageBitmap) => {
    const one = judge(finder, frame, camera, at);
    frame.close();
    if (one) judged.push(one);
  };
  first.forEach((one) => see(one.at, one.frame));
  const rest = moments.slice(FOR_CAMERA);
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (rest.length && !judged.some((one) => one.score >= GREAT)) {
        const at = rest.shift()!;
        const frame = await frameAt(at);
        if (frame) see(at, frame);
      }
    }),
  );
  const best = judged.filter((one) => one.score >= LEAST).sort((a, b) => b.score - a.score).slice(0, TRIES);
  for (const one of best) {
    const frame = await frameAt(one.at);
    if (!frame) continue;
    const cut = await cutOut(frame, one.face, camera);
    frame.close();
    if (cut) return uploadPicture(cut);
  }
  return null;
}

let queue: Promise<unknown> = Promise.resolve();
/** The streamer at their best moment of `stretch` (in seconds) of a stream, as a picture id, or null when it has none. One stream at a time. */
export function findStreamFace(vod: string, stretch: { start: number; end: number }, category: string): Promise<string | null> {
  const run = queue.then(() => look(vod, stretch, category));
  queue = run.catch(() => undefined);
  return run;
}
