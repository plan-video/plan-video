/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The look a template keeps from a project in the editor. Kept on the account, so it's checked as it's read,
// and clear of the editor's engine: every dashboard page loads it.

import { isLayer, type CaptionLook } from "@/lib/caption-brand";
import { readLayout, type WorkflowLayout } from "@/lib/workflows";

import type { HookMotion } from "@/lib/post-builder";

export type StickerLook = { id: string; name: string; networks: string[]; still: boolean; start: number; x: number; y: number; width: number; height: number };

/** Lengths are in px of `size`. */
export type ProjectLook = {
  size: { width: number; height: number };
  /** Without the boxes that differ from video to video: the cameras and the game. */
  layout?: WorkflowLayout;
  captions?: CaptionLook;
  hook?: CaptionLook & { text: string; seconds: number; motion: HookMotion | null; sounds: boolean };
  /** How the camera moves under the hook. */
  camera?: string;
  sticker?: StickerLook;
};

const MOST_SIDE = 8192;
const MOTIONS = ["snap", "drop", "pop", "slide", "words", "fade", "none"] satisfies HookMotion[];

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isSide = (value: unknown): value is number => isNumber(value) && value > 0 && value <= MOST_SIDE;

const isLook = (value: unknown): boolean => isRecord(value) && isRecord(value.props) && Array.isArray(value.children) && value.children.every(isLayer);

export function isProjectLook(value: unknown): value is ProjectLook {
  if (!isRecord(value) || !isRecord(value.size) || !isSide(value.size.width) || !isSide(value.size.height)) return false;
  const { layout, captions, hook, camera, sticker } = value;
  return (
    (layout === undefined || readLayout(layout) !== undefined) &&
    (captions === undefined || isLook(captions)) &&
    (hook === undefined ||
      (isRecord(hook) &&
        isLook(hook) &&
        typeof hook.text === "string" &&
        isNumber(hook.seconds) &&
        hook.seconds > 0 &&
        (hook.motion === null || MOTIONS.includes(hook.motion as HookMotion)) &&
        typeof hook.sounds === "boolean")) &&
    (camera === undefined || typeof camera === "string") &&
    (sticker === undefined ||
      (isRecord(sticker) &&
        typeof sticker.id === "string" &&
        typeof sticker.name === "string" &&
        Array.isArray(sticker.networks) &&
        sticker.networks.every((network) => typeof network === "string") &&
        typeof sticker.still === "boolean" &&
        [sticker.start, sticker.x, sticker.y].every(isNumber) &&
        isSide(sticker.width) &&
        isSide(sticker.height)))
  );
}
