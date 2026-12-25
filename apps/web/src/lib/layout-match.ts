/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Which stream layout a scene's layers were laid out in, read back from where they sit: the layers don't say.

import { GAME_LAYOUTS, LAYOUT_HEIGHT, LAYOUT_WIDTH, STREAM_LAYOUTS, placeCams, toPixels, type Box, type CamSpots, type CropId, type Crops, type Slot } from "./stream-layouts";

export type LaidPiece = {
  /** The part of the source it shows, as fractions. */
  crop: Box;
  /** Where it sits on the layout's 1080×1920 frame. */
  box: Box;
  /** A blurred copy behind the others. */
  blur?: boolean;
  /** The one whose sound plays: a layout gives it to the gameplay. */
  sound?: boolean;
};

export type MatchedLayout = { id: string; crops: Crops; spots: CamSpots; slots: Slot[] };

/** Furthest an edge may sit from the layout's own, as a share of the frame. */
const NEAR = 0.02;
/** The most of the source's height a camera takes up: a layout without the game has one where the game would be. */
const MOST_CAMERA = 0.6;
/** Half first: a camera cropped to its fixed half fits Split's band just as well. */
const LAYOUTS = [...STREAM_LAYOUTS.toReversed(), ...GAME_LAYOUTS];

/** `last`: the layout it was last put in, which wins over another that sits just the same. */
export function matchLayout(pieces: LaidPiece[], source: { width: number; height: number }, last?: string): MatchedLayout | null {
  const sharp = pieces.filter((piece) => !piece.blur);
  const blurred = sharp.length < pieces.length;
  if (!sharp.length) return null;
  const area = (piece: LaidPiece) => piece.crop.width * piece.crop.height;
  const game = sharp.find((piece) => piece.sound) ?? sharp.reduce((best, piece) => (area(piece) > area(best) ? piece : best));
  const others = sharp.filter((piece) => piece !== game);
  const people = game.crop.height < MOST_CAMERA;

  let best: MatchedLayout | null = null;
  let least = Infinity;
  for (const layout of LAYOUTS) {
    const all = layout.crops.map((spec) => spec.id);
    if (all.length !== sharp.length) continue;
    const played = all.includes("gameplay");
    const ids = played ? all.filter((id) => id !== "gameplay") : all;
    const likelier = last ? layout.id === last : played !== people;
    for (const order of orders(played ? others : sharp)) {
      const placed = new Map<CropId, LaidPiece>([...(played ? [["gameplay", game] as const] : []), ...ids.map((id, i) => [id, order[i]!] as const)]);
      const crops = Object.fromEntries([...placed].map(([id, piece]) => [id, piece.crop])) as Crops;
      const slots = layout.slots(toPixels(crops, source.width, source.height));
      if (slots.some((slot) => slot.blur) !== blurred) continue;
      const spots: CamSpots = {};
      let worst = 0;
      for (const slot of slots) {
        if (slot.blur) continue;
        const { box } = placed.get(slot.crop)!;
        const moved = Math.max(Math.abs(middle(box).x - middle(slot.box).x), Math.abs(middle(box).y - middle(slot.box).y));
        const resized = Math.max(Math.abs(box.width - slot.box.width) / LAYOUT_WIDTH, Math.abs(box.height - slot.box.height) / LAYOUT_HEIGHT);
        const dragged = slot.float && moved > NEAR && (slot.crop === "facecam" || slot.crop === "facecam2");
        if (dragged) spots[slot.crop as keyof CamSpots] = middle(box);
        // A cam that was dragged still fits, but a layout that already has it there fits better.
        worst = Math.max(worst, resized, dragged ? NEAR / 2 : moved);
      }
      const score = worst + (likelier ? 0 : NEAR);
      if (score >= least || worst > NEAR) continue;
      least = score;
      best = { id: layout.id, crops, spots, slots: placeCams(slots, spots) };
    }
  }
  return best;
}

const middle = (box: Box) => ({ x: (box.x + box.width / 2) / LAYOUT_WIDTH, y: (box.y + box.height / 2) / LAYOUT_HEIGHT });

function orders<T>(items: T[]): T[][] {
  if (items.length < 2) return [items];
  return items.flatMap((item, i) => orders(items.filter((_, other) => other !== i)).map((rest) => [item, ...rest]));
}
