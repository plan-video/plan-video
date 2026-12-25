/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect } from "solid-js";
import { useWorld } from "@plan.video/koota-solid";
import { Grade as GradeElement } from "@plan.video/reconciler";
import { Cache, Grade, Hidden, NEUTRAL_GRADE, Name } from "@plan.video/runtime";

import { isGradable } from "@/components/sidebar-right/inspector/grade";
import { GradeControls, GradeTabs } from "@/components/sidebar-right/inspector/grade-panel";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useAuth } from "@/context/auth";
import { useDerived, useEditor, useSelection } from "@/engine/hooks";
import { clipAtPlayhead } from "@/engine/transitions";
import { loadGradePresets } from "@/lib/grade-presets";
import { t } from "@/lib/i18n";

import type { GradeValues } from "@plan.video/runtime";
import type { Entity } from "koota";

const sameValues = (a: GradeValues, b: GradeValues) => a === b || (Object.keys(a) as (keyof GradeValues)[]).every((key) => a[key] === b[key]);

/** The colours of the selected clip, else of the one at the playhead. */
export function ColorPanel() {
  const world = useWorld();
  const editor = useEditor();
  const auth = useAuth();
  const { nodes } = useSelection();
  createEffect(() => loadGradePresets(auth.user()?.id));

  const target = useDerived(() => {
    const selected = nodes().filter((node) => node.isAlive() && isGradable(node));
    return selected.length === 1 ? selected[0]! : clipAtPlayhead(world);
  });

  // The cache learns of a new grade a frame late, and a dragged slider writes again before that.
  let added: { target: Entity; grade: Entity } | null = null;
  const gradeOf = (node: Entity | null) => {
    if (!node?.isAlive()) return null;
    return node.get(Cache)?.grades?.at(-1) ?? (added?.target === node && added.grade.isAlive() ? added.grade : null);
  };

  const grade = useDerived(() => gradeOf(target()));
  const hidden = useDerived(() => grade()?.isAlive() === true && grade()!.has(Hidden));
  const name = useDerived(() => target()?.get(Name)?.value ?? "");
  const values = useDerived((): GradeValues => {
    const current = grade();
    return { ...NEUTRAL_GRADE, ...(current?.isAlive() ? current.get(Grade) : undefined) };
  }, sameValues);

  const set = (key: keyof GradeValues, value: number | string) => {
    const node = target();
    if (!node?.isAlive()) return;
    const current = gradeOf(node);
    if ((current?.get(Grade)?.[key] ?? NEUTRAL_GRADE[key]) === value) return;
    if (current) return editor.editProperty(current, key, value);
    const [made] = editor.insertElement(node, () => <GradeElement {...{ [key]: value }} />);
    if (made) added = { target: node, grade: made };
  };

  return (
    <Show
      when={target()}
      fallback={<p class="px-6 py-5 text-center text-xs text-balance text-muted-foreground">{t("Select a clip, or move the playhead over one.")}</p>}
    >
      {(node) => (
        <div class="flex min-h-0 flex-1 flex-col text-xs text-foreground">
          <div class="flex h-7 shrink-0 items-center justify-between gap-2 px-2">
            <span class="min-w-0 truncate text-muted-foreground" title={name()}>{name()}</span>
            <Show when={grade()}>
              {(current) => (
                <Button
                  size="icon"
                  variant="ghost"
                  class="shrink-0 text-muted-foreground"
                  aria-label={hidden() ? t("Show grade") : t("Hide grade")}
                  title={hidden() ? t("Show grade") : t("Hide grade")}
                  onClick={() => editor.editProperty(current(), "hidden", !hidden())}
                >
                  <Icon name={hidden() ? "eye-off" : "eye-on"} />
                </Button>
              )}
            </Show>
          </div>
          <GradeTabs class="shrink-0 px-2 pt-1 pb-3" />
          <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pb-3">
            <GradeControls values={values()} target={node()} set={set} />
          </div>
        </div>
      )}
    </Show>
  );
}
