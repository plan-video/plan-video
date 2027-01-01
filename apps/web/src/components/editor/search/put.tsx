/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { toast } from "somoto";
import { ANIMATION_TYPES, Animation as AnimationElement, Grade as GradeElement } from "@plan.video/reconciler";
import { Cache, Grade, getSelection, isAdjustmentLayer, isAudio, isCaption, isScene, isText } from "@plan.video/runtime";

import { LOOP_ANIMATIONS, animationOption } from "@/components/sidebar-right/inspector/animation-types";
import { isGradable } from "@/components/sidebar-right/inspector/grade";
import { getDocumentEditor } from "@/engine/editor";
import { clipAtPlayhead } from "@/engine/transitions";
import { t } from "@/lib/i18n";

import type { AnimationType, GradeLook } from "@plan.video/jsx";
import type { Entity, World } from "koota";

/** The selected layer that takes it, else the clip at the playhead or another layer showing there, which is then selected. */
function targetFor(world: World, showing: Entity[], takes: (entity: Entity) => boolean): Entity | null {
  const selected = getSelection(world).find(takes);
  if (selected) return selected;
  const clip = clipAtPlayhead(world);
  const target = [...(clip ? [clip] : []), ...showing.filter((entity) => !isCaption(entity))].find(takes);
  if (!target) return null;
  getDocumentEditor(world).select(target);
  return target;
}

export function putAnimation(world: World, showing: Entity[], type: AnimationType, onlyText: boolean): Entity | null {
  const target = targetFor(world, showing, (entity) => (onlyText ? isText(entity) : !isScene(entity) && !isAudio(entity) && !isAdjustmentLayer(entity)));
  if (!target) {
    toast(onlyText ? t("Select a text first") : t("No clip here"), onlyText ? undefined : { description: t("Select a clip, or move the playhead over one.") });
    return null;
  }
  getDocumentEditor(world).insertElement(target, () => <AnimationElement type={type} phase={LOOP_ANIMATIONS.has(type) ? "loop" : "in"} duration={animationOption(ANIMATION_TYPES[type]).duration} />);
  return target;
}

export function wearLook(world: World, showing: Entity[], look: GradeLook): boolean {
  const target = targetFor(world, showing, isGradable);
  if (!target) {
    toast(t("No clip here"), { description: t("Select a clip, or move the playhead over one.") });
    return false;
  }
  const editor = getDocumentEditor(world);
  const grade = target.get(Cache)?.grades?.at(-1);
  if (!grade) editor.insertElement(target, () => <GradeElement look={look} lookAmount={100} />);
  else {
    if (!grade.get(Grade)?.look) editor.editProperty(grade, "lookAmount", 100);
    editor.editProperty(grade, "look", look);
  }
  return true;
}
