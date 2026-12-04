/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The person detector runs here: on the page it holds the main thread for seconds per clip.

import { RawImage, env, pipeline } from "@huggingface/transformers";

import { detectorSize, type FoundPerson } from "./facecam-find";

export type FacecamFrame = { data: Uint8ClampedArray; width: number; height: number };
export type FacecamRequest = { id: number; frames: FacecamFrame[] };
export type FacecamAnswer = { id: number; people?: FoundPerson[][]; error?: string };

type Detection = { score: number; label: string; box: { xmin: number; ymin: number; xmax: number; ymax: number } };
type Detector = ((image: RawImage, options: object) => Promise<Detection[]>) & { processor: { image_processor: { size: object } } };

// transformers.js points ONNX Runtime at a CDN our CSP blocks; the build ships the files itself.
if (import.meta.env.PROD && env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = undefined as never;
  // Bundled, ONNX Runtime starts its threads from this worker's own file, and they never come up: one thread, no hang.
  env.backends.onnx.wasm.numThreads = 1;
}

const MODEL = "Xenova/yolos-tiny";
let detector: Promise<Detector> | null = null;
let onGpu = false;
let gpuFailed = false;

/** On the graphics card when the browser offers one (about ten times faster), else on the processor. */
async function load(): Promise<Detector> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpuFailed && gpu && (await gpu.requestAdapter().catch(() => null))) {
    try {
      const made = (await pipeline("object-detection", MODEL, { device: "webgpu", dtype: "fp16" })) as unknown as Detector;
      onGpu = true;
      return made;
    } catch {
      gpuFailed = true;
    }
  }
  onGpu = false;
  return (await pipeline("object-detection", MODEL, { dtype: "q8" })) as unknown as Detector;
}

async function peopleIn(frames: FacecamFrame[]): Promise<FoundPerson[][]> {
  detector ??= load();
  const run = await detector;
  const people: FoundPerson[][] = [];
  for (const frame of frames) {
    run.processor.image_processor.size = detectorSize(frame.width, frame.height);
    const found = await run(new RawImage(frame.data, frame.width, frame.height, 4), { threshold: 0.5, percentage: true });
    people.push(found.filter((entry) => entry.label === "person").map(({ score, box }) => ({ score, x: box.xmin, y: box.ymin, width: box.xmax - box.xmin, height: box.ymax - box.ymin })));
  }
  return people;
}

self.onmessage = async (event: MessageEvent<FacecamRequest>) => {
  const { id, frames } = event.data;
  try {
    let people: FoundPerson[][];
    try {
      people = await peopleIn(frames);
    } catch (error) {
      detector = null;
      if (!onGpu) throw error;
      gpuFailed = true;
      people = await peopleIn(frames);
    }
    self.postMessage({ id, people } satisfies FacecamAnswer);
  } catch (error) {
    detector = null;
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies FacecamAnswer);
  }
};
