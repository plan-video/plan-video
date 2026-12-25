/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { styledLook, usesFacecam } from "@/lib/clip-templates";
import { emptyProject } from "@/lib/clip-uploads";
import { findStreamLook } from "@/lib/facecam-find";

import type { ClipEdit } from "@/lib/clip-studio";
import type { StreamVideo } from "@/lib/stream-clips";

import { templateForNewClips } from "./clip-templates";

import type { ClipPlay } from "./clip-media";

/**
 * The change that frames a clip opened for the first time: its facecam found, in the new clips' template's layout.
 * Per clip, not per stream, as streamers move their camera mid-stream.
 */
export async function firstLook(video: StreamVideo, clip: ClipEdit, loaded: ClipPlay & { file?: File }): Promise<(clip: ClipEdit) => void> {
  try {
    const found = await findStreamLook(loaded.file ?? loaded.url, loaded.at(clip.start), loaded.at(clip.end), { category: video.game });
    const template = templateForNewClips();
    // Picked while its project was still empty.
    const picked = clip.layout !== emptyProject().layout ? clip.layout : null;
    const look = picked ? styledLook(found, picked, clip.crops) : styledLook(found, template?.layout, template?.crops);
    return (edit) => {
      edit.layout = picked && !usesFacecam(picked) ? picked : look.layout;
      edit.crops = look.crops;
      if (look.picture) edit.picture = look.picture;
      else delete edit.picture;
      edit.looked = true;
    };
  } catch (error) {
    console.warn("[clips] facecam not found", error);
    return (edit) => void (edit.looked = true);
  }
}
