/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { loadStyleFonts, subtleFamilyName, SUBTLE_STYLES, type SubtleStyleName, type TextLook } from "@plan.video/runtime";
import { unwrap } from "solid-js/store";

import { findTalksInFile } from "@/engine/voice-scan";
import { makeShort, shortNeeds, TALKER_TAGS, titleStyle, undoShort, type ShortParts, type ShortRead, type TalkerPicture, type TalkerTag } from "@/lib/clip-short";
import { captionStyleOf, type ClipEdit, type ClipKill } from "@/lib/clip-studio";
import { isUploads } from "@/lib/clip-uploads";
import { cameraIsTheStream } from "@/lib/facecam-find";
import { inGuestMode } from "@/lib/guest";
import { lastStyles } from "@/lib/short-choice";
import { findsHighlights, type StreamVideo } from "@/lib/stream-clips";
import { talkerTag } from "@/lib/talker-tag";

import type { CaptionTemplate } from "@/lib/caption-templates";
import type { VoiceRead } from "@/lib/voice-read";

import { fontReady, styleLook } from "./clip-canvas";
import { readClipKills } from "./clip-killfeed-tab";
import { listenToClip } from "./clip-listen";
import { clipMedia } from "./clip-media";
import { templateForNewClips } from "./clip-templates";

/** How a name over captions like `wear` is written, its font loaded. */
async function tagLook(wear: Pick<CaptionTemplate, "look" | "preset">): Promise<TextLook> {
  const look = styleLook(wear);
  const drawn = !wear.look && wear.preset in SUBTLE_STYLES ? SUBTLE_STYLES[wear.preset as SubtleStyleName] : null;
  if (!drawn) {
    await fontReady(look);
    return look;
  }
  await loadStyleFonts(drawn);
  const { font, case: letters } = drawn.style;
  return { ...look, font: subtleFamilyName(font.family), weight: font.weight, italic: font.italic, textCase: letters === "sentence" ? undefined : letters };
}

/** The name tag of everyone who talks, in the font of the captions, which look like `wear`. */
export async function talkerPictures(talks: Pick<ShortRead["talks"][number], "agent">[], wear: Pick<CaptionTemplate, "look" | "preset">, tag: TalkerTag = TALKER_TAGS[0]): Promise<Map<string, TalkerPicture>> {
  const agents = [...new Set(talks.map((talk) => talk.agent))];
  const look = await tagLook(wear);
  const tags = await Promise.all(agents.map((agent) => talkerTag(agent, tag, look)));
  return new Map(agents.flatMap((agent, i) => (tags[i] ? [[agent, tags[i]] as const] : [])));
}

/** Nobody says what an upload shows (null), and YouTube calls every game "Gaming": those are looked through to find out. */
export const mayBeValorant = (source: StreamVideo | null): boolean => !source || findsHighlights(source) || /^(gaming)?$/i.test(source.game?.trim() ?? "");

/** The voice list shows your agent bigger and steadier than the killfeed, whose own yellow edge gets read into your name. */
export const ownKills = (kills: ClipKill[], me: string | null): ClipKill[] =>
  kills.map((kill) => ({ ...kill, killer: { ...kill.killer, ...(me ? { agent: me } : {}), ...(/^\S{1,3} Me$/.test(kill.killer.name) ? { name: "Me" } : {}) } }));

/**
 * Listens to and looks through the clip, and gives the change that makes it a finished short. What can't be read is left
 * out: the short is made from the rest. The clip's facecam has been looked for by now.
 */
export async function shortOf(video: StreamVideo, clip: ClipEdit, parts: ShortParts, onProgress: (share: number) => void, signal: AbortSignal): Promise<(clip: ClipEdit) => void> {
  // Made again, it's read as it was before.
  const whole = structuredClone(unwrap(clip));
  undoShort(whole);
  const loaded = await clipMedia(video, whole, signal);
  const source = whole.video ?? video;
  const needs = shortNeeds(parts);
  const valorant = mayBeValorant(isUploads(video.id) ? null : source);
  const shares = { kills: 0, talks: 0 };
  const at = (part: keyof typeof shares) => (share: number) => {
    signal.throwIfAborted();
    shares[part] = share;
    onProgress(needs.kills && needs.talks ? (shares.kills + shares.talks) / 2 : shares[part]);
  };
  const without = <T>(what: string, fallback: T) => (error: unknown) => {
    signal.throwIfAborted();
    console.warn(`[clips] short made without ${what}`, error);
    return fallback;
  };
  const nobody: VoiceRead = { talks: [], me: null };
  const added = whole.killfeed?.kills ?? [];
  const [heard, found, { talks, me }] = await Promise.all([
    // A guest would be asked for an account. Refused, the project asks again as it's made, and says why.
    !needs.words || whole.heard || inGuestMode() ? null : listenToClip(video, whole, loaded).catch(without("captions", null)),
    valorant && needs.kills && !added.length ? readClipKills(video, whole, at("kills")).catch(without("kills", [])) : added,
    valorant && needs.talks ? findTalksInFile(loaded.file, loaded.at(whole.start), loaded.at(whole.end), at("talks")).catch(without("talkers", nobody)) : nobody,
  ]);
  const read: ShortRead = {
    kills: added.length ? added : ownKills(found, me),
    talks: talks.map((talk) => ({ ...talk, start: talk.start - loaded.at(0), end: talk.end - loaded.at(0) })),
    camera: cameraIsTheStream(source.game ?? ""),
  };
  const pictures = await talkerPictures(parts.teammates ? talks : [], captionStyleOf(whole.captions), TALKER_TAGS.find((tag) => tag === lastStyles().tag)).catch(without("talkers", new Map<string, TalkerPicture>()));
  signal.throwIfAborted();
  return (edit) => {
    heard?.(edit);
    makeShort(edit, read, pictures, titleStyle(templateForNewClips()?.hook), parts);
  };
}
