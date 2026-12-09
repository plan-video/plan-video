/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The editor's colour grade on the stream's picture: a look, then the sliders under it.

import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { NEUTRAL_GRADE, fillGradeFilter, gradePrimitives, type GradeValues } from "@plan.video/runtime";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { LOOK_OPTIONS, SLIDER_GROUPS } from "@/components/sidebar-right/inspector/grade-looks";
import { SliderRow } from "@/components/ui/slider-row";
import { type ClipEdit } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

import { Section, Tile, useStill } from "./inspector-parts";

type ColorProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  source: HTMLVideoElement | null;
};

/** Open to start with now Color has a tab of its own; folding it away holds for the visit. */
const [adjusting, setAdjusting] = createSignal(true);

export function ColorSection(props: ColorProps) {
  const values = createMemo((): GradeValues => ({ ...NEUTRAL_GRADE, ...props.clip.grade }));
  const still = useStill(() => props.source);

  /** Neutral values are left out, and a grade with nothing left goes. */
  const set = (change: Partial<GradeValues>) =>
    props.update((clip) => {
      const grade: Partial<GradeValues> = { ...clip.grade, ...change };
      for (const key of Object.keys(change) as (keyof GradeValues)[]) if (grade[key] === NEUTRAL_GRADE[key]) delete grade[key];
      if (Object.keys(grade).length) clip.grade = grade;
      else delete clip.grade;
    });

  // A look picked after none starts at full strength.
  const pickLook = (look: string) => set(look && !values().look ? { look, lookAmount: 100 } : { look });
  const withLook = (look: string): GradeValues => ({ ...values(), look, lookAmount: values().look ? values().lookAmount : 100 });
  const value = (text: string) => <span class="text-xs tabular-nums text-foreground">{text}</span>;

  return (
    <Section
      title={t("Color grade")}
      trailing={
        <Show when={props.clip.grade}>
          <button type="button" class="h-5 rounded px-1 text-xxs text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={() => props.update((clip) => delete clip.grade)}>
            {t("Reset")}
          </button>
        </Show>
      }
    >
      <div role="radiogroup" aria-label={t("Color grade")} class="grid grid-cols-2 gap-x-2 gap-y-3">
        <Tile label={t("No look")} active={!values().look} class="h-16" onPick={() => pickLook("")}>
          <GradedStill still={still()} values={withLook("")} />
        </Tile>
        <For each={LOOK_OPTIONS}>
          {(option) => (
            <Tile label={t(option.label)} active={values().look === option.id} class="h-16" onPick={() => pickLook(option.id)}>
              <GradedStill still={still()} values={withLook(option.id)} />
            </Tile>
          )}
        </For>
      </div>
      <Show when={values().look}>
        <SliderRow label={t("Strength")} value={values().lookAmount} min={0} max={100} values={value(`${Math.round(values().lookAmount)}%`)} onChange={(lookAmount) => set({ lookAmount: Math.round(lookAmount) })} />
      </Show>
      <div class="flex flex-col gap-3">
        <button
          type="button"
          class="-mx-1 flex h-7 items-center gap-1 rounded px-1 text-left text-xs font-medium text-foreground outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring"
          aria-expanded={adjusting()}
          onClick={() => setAdjusting(!adjusting())}
        >
          {t("Adjust")}
          <Icon name="chevron-down" class={cx("ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform", adjusting() && "rotate-180")} />
        </button>
        <Show when={adjusting()}>
          <For each={SLIDER_GROUPS}>
            {(group) => (
              <div class="flex flex-col gap-1">
                <span class="text-xs text-muted-foreground">{t(group.title)}</span>
                <For each={group.sliders}>
                  {(slider) => (
                    <SliderRow
                      label={t(slider.label)}
                      value={values()[slider.key]}
                      min={-100}
                      max={100}
                      values={value(String(Math.round(values()[slider.key])))}
                      onChange={(next) => set({ [slider.key]: Math.round(next) })}
                    />
                  )}
                </For>
              </div>
            )}
          </For>
        </Show>
      </div>
    </Section>
  );
}

let tiles = 0;

/** The clip's own frame through a grade; each tile keeps its own filter, so the preview's cache never takes one from under it. */
function GradedStill(props: { still: string | null; values: GradeValues }) {
  const id = `pv-clip-grade-${tiles++}`;
  let filter!: SVGFilterElement;
  const primitives = createMemo(() => gradePrimitives(props.values), null, {
    equals: (a, b) => a?.matrix === b?.matrix && a?.red === b?.red && a?.green === b?.green && a?.blue === b?.blue,
  });
  createEffect(() => {
    const current = primitives();
    if (current) fillGradeFilter(filter, current);
  });
  const shown = () => (primitives() ? { filter: `url(#${id})` } : {});
  return (
    <span class="relative size-full">
      <svg aria-hidden="true" width="0" height="0" class="absolute">
        <filter ref={filter} id={id} />
      </svg>
      <Show when={props.still} fallback={<span class="block size-full bg-[linear-gradient(160deg,#6b9bd8,#e7b07a_55%,#3b2f2a)]" style={shown()} />}>
        {(still) => <img src={still()} alt="" draggable={false} class="size-full object-cover" style={shown()} />}
      </Show>
    </span>
  );
}
