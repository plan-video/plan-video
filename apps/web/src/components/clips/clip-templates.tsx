/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { captionStyle, clipFromMoment } from "@/lib/clip-studio";
import { lookOf, myClipTemplates, newClipsTemplate, type ClipLook } from "@/lib/clip-templates";
import { msg } from "@/lib/i18n";
import { HOOK_SECONDS, HOOK_SIZE, type HookMotion } from "@/lib/post-builder";

import type { TextLookName } from "@plan.video/jsx";

type Template = ClipLook & { id: string; name: string };

function builtIn(id: string, name: string, captions: string, hook: TextLookName | null, motion: HookMotion, layout: string | null = null): Template {
  const style = captionStyle(captions);
  return {
    id: `plan:${id}`,
    name,
    layout,
    crops: {},
    captions: { on: true, style: style.id, size: style.size, color: null, words: style.words, y: null },
    hook: { on: hook !== null, seconds: HOOK_SECONDS, size: HOOK_SIZE, y: null, look: hook ?? "hook", color: null, motion },
    killfeed: { names: "players", animation: "slide", vibrate: false, shine: false },
  };
}

/** Exactly how a found clip starts when no template is picked, whatever that is today. */
const STANDARD: Template = {
  id: "plan:standard",
  name: msg("Standard"),
  ...lookOf(clipFromMoment({ start: 0, end: 30, score: 0, title: "", caption: "", reason: "", words: [] }, { id: "", title: "", seconds: 60, channel: "", login: "", game: "" })),
};

/** plan.video's own; Standard is how clips start when no other is picked. */
export const BUILT_IN_TEMPLATES: Template[] = [
  STANDARD,
  builtIn("gaming", msg("Gaming"), "gaming", "hook", "pop"),
  builtIn("podcast", msg("Podcast"), "green", "white-box", "words"),
  builtIn("chatting", msg("Just chatting"), "white-box", "black-box", "words"),
  builtIn("purple", msg("Purple"), "purple", "heavy", "pop"),
  builtIn("pink", msg("Pink"), "pink", "black-box", "pop"),
  builtIn("yellow", msg("Yellow"), "yellow", "yellow-box", "slide"),
  builtIn("comic", msg("Comic"), "comic", "comic", "pop"),
  builtIn("clean", msg("Clean"), "bold", "commentary", "fade"),
  builtIn("subtitles", msg("Subtitles"), "black-box", "white-box", "fade"),
  builtIn("cinema", msg("Cinema"), "cinema", "cinema", "fade"),
  builtIn("circle", msg("Circle cam"), "box", "cinema", "pop", "circle-facecam"),
  builtIn("corner", msg("Corner cam"), "highlight", "punch", "slide", "small-facecam"),
  builtIn("subtle", msg("Subtle"), "subtle", null, "fade"),
];

/** The template new clips start with: the one picked, or none, which leaves plan.video's own start. */
export function templateForNewClips(): Template | undefined {
  const id = newClipsTemplate();
  if (!id) return undefined;
  return myClipTemplates().find((template) => template.id === id) ?? BUILT_IN_TEMPLATES.find((template) => template.id === id);
}
