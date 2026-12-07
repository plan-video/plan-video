/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Zooms, shakes and flashes to drag onto the timeline or add at the playhead, and the ones on the clip, in order.

import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import { Portal } from "solid-js/web";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Segmented } from "@/components/publish/controls";
import { SliderRow } from "@/components/ui/slider-row";
import { clock, newImageId, type ClipEdit } from "@/lib/clip-studio";
import { VISUAL_EFFECTS, VISUAL_SECONDS, hasStrength, visualEffectInfo, type ClipVisualEffect, type VisualKind, type VisualStrength } from "@/lib/clip-visual-effects";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

import { Section } from "./inspector-parts";

type EffectsProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at: number;
  onSeek(at: number): void;
};

const STRENGTHS: { id: VisualStrength; label: string }[] = [
  { id: "subtle", label: msg("Subtle") },
  { id: "medium", label: msg("Medium") },
  { id: "strong", label: msg("Strong") },
];

const [open, setOpen] = createSignal<string | null>(null);

/** Opens one effect's settings, as a click on it in the timeline does. */
export const openVisualEffect = setOpen;

/** An effect being dragged from its tile, and the pointer carrying it. */
export type CarriedEffect = { kind: VisualKind; event: PointerEvent };
const [carried, setCarried] = createSignal<CarriedEffect | null>(null);
/** Broadcast seconds the timeline would drop it at, or null when it's not over the timeline. */
const [dropAt, setDropAt] = createSignal<number | null>(null);
export { carried as carriedEffect, dropAt as effectDropAt, setDropAt as setEffectDropAt };

/** Pixels a press on a tile moves before it carries the effect instead of adding it at the playhead. */
const CARRY_MOVE = 4;

export function VisualEffectsTab(props: EffectsProps) {
  const effects = createMemo(() => [...(props.clip.visuals ?? [])].sort((a, b) => a.at - b.at));
  const inClip = (seconds: number) => Math.round(Math.min(props.clip.end - 0.05, Math.max(props.clip.start, seconds)) * 100) / 100;

  const add = (kind: VisualKind, where = props.at) => {
    const id = newImageId();
    const at = inClip(where);
    props.update((clip) => {
      // Last strength picked, so a run of punch-ins all hit the same.
      const strength = clip.visuals?.findLast((effect) => effect.kind === kind)?.strength ?? "medium";
      const seconds = Math.min(visualEffectInfo(kind).seconds, Math.max(VISUAL_SECONDS.least, clip.end - at));
      clip.visuals = [...(clip.visuals ?? []), { id, kind, at, seconds: Math.round(seconds * 100) / 100, strength }];
    });
    setOpen(id);
  };

  /** A drag from a tile carries the effect to the timeline and drops it where it's let go; a click adds it at the playhead. */
  let carriedOff = false;
  let stop: (() => void) | undefined;
  const carry = (kind: VisualKind) => (event: PointerEvent) => {
    if (event.button !== 0) return;
    const x = event.clientX;
    const y = event.clientY;
    carriedOff = false;
    const move = (next: PointerEvent) => {
      if (!carriedOff && Math.hypot(next.clientX - x, next.clientY - y) < CARRY_MOVE) return;
      if (!carriedOff) document.body.style.cursor = "grabbing";
      carriedOff = true;
      next.preventDefault();
      setCarried({ kind, event: next });
    };
    const done = (last: PointerEvent) => {
      stop?.();
      const where = last.type === "pointerup" ? dropAt() : null;
      setCarried(null);
      if (carriedOff && where !== null) add(kind, where);
    };
    stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
      document.body.style.cursor = "";
      stop = undefined;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
  };
  onCleanup(() => {
    stop?.();
    setCarried(null);
  });

  const change = (id: string, next: Partial<ClipVisualEffect>) =>
    props.update((clip) => {
      clip.visuals = clip.visuals?.map((effect) => (effect.id === id ? { ...effect, ...next } : effect));
    });

  const remove = (id: string) =>
    props.update((clip) => {
      clip.visuals = clip.visuals?.filter((effect) => effect.id !== id);
      if (!clip.visuals?.length) delete clip.visuals;
    });

  const tile =
    "flex h-9 min-w-0 items-center justify-center rounded-md border border-(--plane-border-subtle) bg-input px-2 text-xs text-foreground outline-none transition-colors hover:border-(--plane-border-strong) hover:bg-(--plane-layer-transparent-hover) focus-ring";
  const iconButton = "grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring";

  return (
    <Section title={t("Effects")}>
      <div class="grid grid-cols-2 gap-1.5">
        <For each={VISUAL_EFFECTS}>
          {(entry) => (
            <button
              type="button"
              class={cx(tile, "cursor-grab select-none")}
              title={`${t(entry.summary)}\n${t("Drag it onto the timeline, or click to add it at the playhead.")}`}
              onPointerDown={carry(entry.kind)}
              onClick={() => {
                if (carriedOff) carriedOff = false;
                else add(entry.kind);
              }}
            >
              <span class="truncate">{t(entry.label)}</span>
            </button>
          )}
        </For>
      </div>
      <Show when={carried() && dropAt() === null ? carried() : null}>
        {(shown) => (
          <Portal>
            <span
              class="pointer-events-none fixed z-[100] rounded-md bg-(--plane-surface-1) px-2 py-1 text-xs text-foreground shadow-md ring-1 ring-(--plane-border-subtle)"
              style={{ left: `${shown().event.clientX + 12}px`, top: `${shown().event.clientY + 12}px` }}
            >
              {t(visualEffectInfo(shown().kind).label)}
            </span>
          </Portal>
        )}
      </Show>
      <Show when={effects().length}>
        <ul class="flex flex-col gap-1">
          <For each={effects()}>
            {(effect) => {
              const shown = () => open() === effect.id;
              return (
                <li class={cx("flex flex-col rounded-md bg-accent", shown() && "pb-3")}>
                  <div class="flex h-8 items-center gap-2 px-1">
                    <button
                      type="button"
                      class="h-6 shrink-0 rounded px-1.5 text-xs tabular-nums text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                      title={t("Go to it")}
                      onClick={() => props.onSeek(effect.at)}
                    >
                      {clock(Math.max(0, effect.at - props.clip.start), true)}
                    </button>
                    <button
                      type="button"
                      class="flex h-6 min-w-0 flex-1 items-center gap-1 rounded px-1 text-left text-xs text-foreground outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring"
                      aria-expanded={shown()}
                      onClick={() => setOpen(shown() ? null : effect.id)}
                    >
                      <span class="min-w-0 truncate">{t(visualEffectInfo(effect.kind).label)}</span>
                      <span class="shrink-0 tabular-nums text-muted-foreground">{t("{seconds} s", { seconds: Math.round(effect.seconds * 100) / 100 })}</span>
                      <Icon name="chevron-down" class={cx("ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform", shown() && "rotate-180")} />
                    </button>
                    <button type="button" class={iconButton} aria-label={t("Remove")} title={t("Remove")} onClick={() => remove(effect.id)}>
                      <Icon name="trash" class="size-3.5" />
                    </button>
                  </div>
                  <Show when={shown()}>
                    <div class="flex flex-col gap-3 px-3 pt-1">
                      <Show when={hasStrength(effect.kind)}>
                        <Segmented label={t("Strength")} options={STRENGTHS.map((entry) => ({ id: entry.id, label: t(entry.label) }))} value={effect.strength} onChange={(strength) => change(effect.id, { strength })} />
                      </Show>
                      <SliderRow
                        label={t("Length")}
                        value={effect.seconds}
                        min={VISUAL_SECONDS.least}
                        max={VISUAL_SECONDS.most}
                        step={0.1}
                        values={<span class="text-xs tabular-nums text-foreground">{t("{seconds} s", { seconds: Math.round(effect.seconds * 100) / 100 })}</span>}
                        onChange={(next) => change(effect.id, { seconds: Math.round(next * 10) / 10 })}
                      />
                    </div>
                  </Show>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </Section>
  );
}
