/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// services/clips draws thumbnails for Auto-publish with this same code (bundled by
// services/clips/scripts/build-vod-thumb-draw.mjs), so canvases, pictures and fonts come from here: the page's own
// unless the server put a Node canvas's in their place.

export type DrawEnv = {
  canvas(): HTMLCanvasElement;
  /** A picture by its URL, or null when it can't be had. Unset: an <img>. */
  image?(url: string): Promise<HTMLImageElement | null>;
  /** Makes each family ready from its font file. Unset: FontFace on the page. */
  fonts?(wanted: readonly { family: string; url: string; weight: number }[]): Promise<void>;
};

let env: DrawEnv = { canvas: () => document.createElement("canvas") };

export const drawEnv = (): DrawEnv => env;
export const newCanvas = (): HTMLCanvasElement => env.canvas();
export function setDrawEnv(next: DrawEnv): void {
  env = next;
}
