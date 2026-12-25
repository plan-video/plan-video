/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, it, vi } from "vitest";
import { createRuntimeDocument } from "@plan.video/reconciler";
import { AnimationPhase, AnimationType, createRuntimeWorld } from "@plan.video/runtime";

import { createWordProxy, motionOf, moveWord, readLook, setWordText } from "./caption-word-style";

import type { TranscriptWordStyle } from "@plan.video/assets";

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ["Element", "HTMLElement", "HTMLCanvasElement", "HTMLImageElement", "HTMLVideoElement"]) vi.stubGlobal(name, class {});

it("swaps how a word comes in and keeps how it goes out", () => {
  const world = createRuntimeWorld("word-motion");
  const document = createRuntimeDocument(world);
  const caption = document.createElement("Text").entity;
  const out = { eid: 1, ChildOf: 0, Animation: { type: AnimationType.FADE, phase: AnimationPhase.OUT, duration: 9, delay: 0 } };
  const start = { color: 0xff0000, animations: [out] } as unknown as TranscriptWordStyle;

  const popped = moveWord(world, caption, "pop", 0.3)(start)!;
  expect(motionOf(popped)).toBe("pop");
  const bounced = moveWord(world, caption, "bounce", 0.3)(popped)!;
  expect(motionOf(bounced)).toBe("bounce");
  expect(bounced.animations).toHaveLength(2);

  // What is saved is what the runtime builds the word from.
  const built = readLook(world, createWordProxy(world, caption, bounced, "hi")).animations as unknown as (typeof out)[];
  expect(built.map((layer) => [layer.Animation.type, layer.Animation.phase, layer.Animation.duration])).toEqual([
    [AnimationType.FADE, AnimationPhase.OUT, 9],
    [AnimationType.BOUNCE, AnimationPhase.IN, 9],
  ]);

  expect(moveWord(world, caption, null, 0)(bounced)).toEqual(start);
  expect(moveWord(world, caption, null, 0)(moveWord(world, caption, "pop", 0.3)(undefined))).toBeUndefined();
});

it("drops a word's text setting that goes back to the caption's own", () => {
  const large = setWordText({ color: 1, text: { fontFamily: "Anton" } }, { fontSize: 80 });
  expect(large).toEqual({ color: 1, text: { fontFamily: "Anton", fontSize: 80 } });
  expect(setWordText(setWordText(large, { fontSize: undefined }), { fontFamily: undefined })).toEqual({ color: 1 });
  expect(setWordText({ text: { fontSize: 80 } }, { fontSize: undefined })).toBeUndefined();
});
