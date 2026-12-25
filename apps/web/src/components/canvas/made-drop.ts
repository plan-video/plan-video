/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { BAR_KILLFEED_DRAG_TYPE } from "@/components/sidebar-left/bar-killfeed-panel";
import { CHAT_DRAG_TYPE } from "@/components/sidebar-left/chat-panel";
import { CS2_KILLFEED_DRAG_TYPE } from "@/components/sidebar-left/cs2-killfeed-panel";
import { KILLFEED_DRAG_TYPE } from "@/components/sidebar-left/killfeed-panel";
import { insertBarKillfeeds, insertCs2Killfeeds, insertKillfeeds, parseBarKillfeedDrag, parseCs2KillfeedDrag, parseKillfeedDrag } from "@/engine/killfeed";
import { draggedLibraryPicture, insertLibraryPicture, libraryPictureAsset } from "@/engine/library-picture";
import { insertChat, type ChatDrag } from "@/engine/live-chat";
import { openScene } from "@/engine/new-scene";
import { Library } from "@plan.video/runtime";

import type { Entity, World } from "koota";

/** A killfeed or chat dragged out of its maker, or a picture out of the library. False when the drag carries something else. */
export async function dropMade(world: World, transfer: DataTransfer | null, at: { parent?: Entity; center?: { x: number; y: number } } = {}): Promise<boolean> {
  const killfeed = transfer?.getData(KILLFEED_DRAG_TYPE);
  if (killfeed) {
    const { specs, placement, spacing } = parseKillfeedDrag(killfeed);
    await insertKillfeeds(world, specs, { ...at, placement, spacing });
    return true;
  }
  const cs2 = transfer?.getData(CS2_KILLFEED_DRAG_TYPE);
  if (cs2) {
    const { specs, placement, spacing } = parseCs2KillfeedDrag(cs2);
    await insertCs2Killfeeds(world, specs, { ...at, placement, spacing });
    return true;
  }
  const bar = transfer?.getData(BAR_KILLFEED_DRAG_TYPE);
  if (bar) {
    const { id, specs, placement, spacing } = parseBarKillfeedDrag(bar);
    await insertBarKillfeeds(world, id, specs, { ...at, placement, spacing });
    return true;
  }
  const chat = transfer?.getData(CHAT_DRAG_TYPE);
  if (chat) {
    await insertChat(world, JSON.parse(chat) as ChatDrag, at);
    return true;
  }
  const picture = draggedLibraryPicture(transfer);
  const library = world.get(Library);
  if (picture && library) {
    const asset = await libraryPictureAsset(library, picture);
    const scene = at.parent?.isAlive() ? at.parent : openScene(world);
    if (scene) insertLibraryPicture(world, picture, asset, { scene, center: at.center });
    return true;
  }
  return false;
}
