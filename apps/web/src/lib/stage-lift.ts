/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

/** The open project's picture, lent to something shown over the editor. */
export type Stage = {
  /** The video's own size. */
  width: number;
  height: number;
  /** Where it is on the screen, or null when only part of it shows. */
  place(): DOMRect | null;
  /** The whole picture as it looks now, stretched over the given box. */
  draw(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): void;
  /** Leaves a still in its place in the editor, and takes the handles off the picture from the next frame. */
  lend(): Loan;
};

export type Loan = {
  /** On from the playhead, once and without sound. */
  play(seconds: number): void;
  playing(): boolean;
  /** Puts everything back. */
  back(): void;
};

const [stage, setStage] = createSignal<Stage | null>(null);

/** Null outside the editor, and while the project is empty. */
export { stage, setStage };
