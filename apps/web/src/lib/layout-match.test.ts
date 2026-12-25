/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { matchLayout, type LaidPiece } from "./layout-match";
import { postLayout } from "./post-builder";
import { GAME_LAYOUTS, STREAM_LAYOUTS, slotView, type CamSpots, type Crops } from "./stream-layouts";

const source = { width: 1920, height: 1080 };
const facecam = { x: 0.02, y: 0.6, width: 0.22, height: 0.3 };

/** The layers Clip Studio makes of a clip in that layout. */
function layers(id: string, { found = { facecam }, spots, sound = true }: { found?: Crops; spots?: CamSpots; sound?: boolean } = {}): LaidPiece[] {
  const { slots, crops } = postLayout(id, source, found, undefined, spots);
  // The sound goes with the game, else with the first person.
  const main = slots.find((slot) => slot.crop === "gameplay" && !slot.blur) ?? slots[0];
  return slots.map((slot) => {
    const shown = slotView(slot, crops[slot.crop]!);
    return {
      crop: { x: shown.x / source.width, y: shown.y / source.height, width: shown.width / source.width, height: shown.height / source.height },
      box: slot.box,
      ...(slot.blur ? { blur: true } : {}),
      ...(sound && slot === main ? { sound: true } : {}),
    };
  });
}

describe("matchLayout", () => {
  it("draws every layout again just as its layers sit", () => {
    for (const { id } of [...STREAM_LAYOUTS, ...GAME_LAYOUTS]) {
      const pieces = layers(id);
      const match = matchLayout(pieces, source);
      expect(match, id).not.toBeNull();
      match!.slots.forEach((slot, i) => {
        for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(slot.box[side] - pieces[i]!.box[side]), `${id} ${side}`).toBeLessThanOrEqual(2);
        if (!slot.blur) expect(match!.crops[slot.crop], id).toEqual(pieces[i]!.crop);
      });
    }
  });

  it("tells the camera from the game when the sound is a file of its own", () => {
    for (const id of ["split", "basecam", "half", "small-facecam"]) expect(matchLayout(layers(id, { sound: false }), source)?.id).toBe(id);
  });

  it("tells a camera on its own from the game on its own", () => {
    for (const id of ["facecam-only", "fullscreen", "podcast", "corner-facecam", "corner-circle", "whole-game", "reaction"]) expect(matchLayout(layers(id), source)?.id, id).toBe(id);
    expect(matchLayout(layers("facecam-only"), source)!.crops.gameplay).toBeUndefined();
  });

  it("goes by the layout it was put in when two sit the same", () => {
    const zoomed = layers("fullscreen", { found: { gameplay: { x: 0.4, y: 0.3, width: 0.1266, height: 0.4 } } });
    expect(matchLayout(zoomed, source, "fullscreen")?.id).toBe("fullscreen");
    expect(matchLayout(zoomed, source, "split")?.id).toBe("facecam-only");
  });

  it("keeps a floating camera where it was dragged", () => {
    const spots = { facecam: { x: 0.3, y: 0.8 } };
    const match = matchLayout(layers("circle-facecam", { spots }), source);
    expect(match?.id).toBe("circle-facecam");
    expect(match?.spots.facecam?.x).toBeCloseTo(0.3, 2);
    expect(match?.spots.facecam?.y).toBeCloseTo(0.8, 2);
  });

  it("claims no layout for layers put somewhere else by hand", () => {
    expect(matchLayout([{ crop: { x: 0, y: 0, width: 1, height: 1 }, box: { x: -420, y: 420, width: 1920, height: 1080 }, sound: true }], source)).toBeNull();
    const [camera, game] = layers("split");
    expect(matchLayout([{ ...camera!, box: { x: 200, y: 900, width: 300, height: 300 } }, game!], source)).toBeNull();
  });
});
