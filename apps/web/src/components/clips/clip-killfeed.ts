/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { PICTURE_SCALE } from "@/engine/killfeed-picture";
import { clipKills, type ClipEdit } from "@/lib/clip-studio";
import { KILLFEED_HEIGHT, killfeedFileName, renderKillfeed, USUAL_KILLFEED, type KillfeedSpec } from "@/lib/killfeed";
import { drawEvenFeed } from "@/lib/killfeed-feed";
import { t } from "@/lib/i18n";
import { KILL_HEIGHT } from "@/lib/post-builder";

/** A kill's picture, up from `start` to `end` seconds into the clip. */
export type DrawnKill = { picture: HTMLCanvasElement; start: number; end: number };

let last: { key: string; drawn: Promise<DrawnKill[]> } | null = null;

/** The clip's kills as its post shows them, all one width. The last drawing is kept, so the preview redraws for free. */
export function drawClipKills(clip: ClipEdit): Promise<DrawnKill[]> {
  const kills = clipKills(clip);
  const key = JSON.stringify(kills);
  if (last?.key === key) return last.drawn;
  const scale = (PICTURE_SCALE * KILL_HEIGHT) / KILLFEED_HEIGHT;
  const drawn = drawEvenFeed<KillfeedSpec>(
    kills.map((entry) => entry.kill),
    renderKillfeed,
    USUAL_KILLFEED,
    scale,
  ).then((pictures) => pictures.map((picture, i) => ({ picture, start: kills[i]!.start, end: kills[i]!.end })));
  const mine = { key, drawn };
  last = mine;
  drawn.catch(() => {
    if (last === mine) last = null;
  });
  return drawn;
}

/** The clip's kills as PNG files for its project. */
export async function clipKillFiles(clip: ClipEdit): Promise<{ file: File; start: number; end: number }[]> {
  const kills = clipKills(clip);
  const drawn = await drawClipKills(clip);
  return Promise.all(
    drawn.map(async ({ picture, start, end }, i) => {
      const blob = await new Promise<Blob>((resolve, reject) => picture.toBlob((png) => (png ? resolve(png) : reject(new Error(t("Could not draw the killfeed")))), "image/png"));
      return { file: new File([blob], killfeedFileName(kills[i]!.kill), { type: "image/png" }), start, end };
    }),
  );
}
