/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { clipLength } from "@/lib/clip-cuts";
import { isVoiceover } from "@/lib/clip-sound-effects";
import { hookLookOf, hookMotionOf, type ClipEdit } from "@/lib/clip-studio";

/** How a clip was made, flat enough for Umami and PostHog to break events down by. Never its words or names. */
export function clipLook(clip: ClipEdit) {
  const effects = clip.effects ?? [];
  const voiceovers = effects.filter(isVoiceover).length;
  return {
    source: clip.viewer ? "viewer" : clip.file ? "upload" : clip.typed && clip.video ? "chat" : clip.from,
    length: Math.round(clipLength(clip)),
    layout: clip.layout,
    captions: clip.captions.on ? clip.captions.style : "off",
    caption_voice: clip.captions.on && clip.captions.voice ? clip.captions.voice.voice : undefined,
    hook: clip.hook.on ? hookLookOf(clip.hook) : "off",
    hook_motion: clip.hook.on ? hookMotionOf(clip.hook) : undefined,
    hook_voice: clip.hook.on && clip.hook.voice ? clip.hook.voice.voice : undefined,
    killfeed: !!clip.killfeed?.on,
    music: !!clip.music,
    tag: clip.tag?.on ? clip.tag.look : "off",
    sound_effects: effects.length - voiceovers,
    voiceovers,
    visual_effects: clip.visuals?.length ?? 0,
    grade: !!clip.grade && Object.keys(clip.grade).length > 0,
    chats: clip.chats?.length ?? 0,
    texts: clip.texts?.length ?? 0,
    pictures: clip.images?.length ?? 0,
    cuts: clip.cuts?.length ?? 0,
    score: clip.score ?? undefined,
  };
}
