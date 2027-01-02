/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What the Auto-edit window is built from: sections with a switch, cards with a control, and grids of tiles.

import PlusIcon from "lucide-solid/icons/plus";
import { For, Show, createMemo, untrack, type JSX } from "solid-js";

import { Segmented, SwitchRow } from "@/components/publish/controls";
import { Switch, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

import type { ShortPart } from "@/lib/clip-short";

export function Section(props: { title: string; on?: boolean; note?: string; locked?: boolean; onTurn?(to: boolean): void; trailing?: JSX.Element; children?: JSX.Element }) {
  return (
    <section class="flex flex-col gap-2.5" aria-label={props.title}>
      <Show
        when={props.onTurn}
        fallback={
          <div class="flex h-5 items-center justify-between gap-4">
            <h3 class="text-sm font-medium">{props.title}</h3>
            {props.trailing}
          </div>
        }
      >
        <Switch checked={props.on} disabled={props.locked} onChange={(to) => props.onTurn!(to)} class="flex h-5 items-center gap-4">
          <SwitchLabel class="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 text-sm font-medium data-[disabled]:cursor-not-allowed">
            {props.title}
            <Show when={props.note}>
              <span class="text-xs font-normal text-muted-foreground">{props.note}</span>
            </Show>
          </SwitchLabel>
          {props.trailing}
          <SwitchInput />
          <SwitchControl variant="compact" class="cursor-pointer">
            <SwitchThumb variant="compact" />
          </SwitchControl>
        </Switch>
      </Show>
      <Show when={props.children}>
        <div class={cx("flex flex-col gap-2 transition-opacity", props.onTurn && !props.on && "opacity-40")} inert={(props.onTurn && !props.on) || undefined}>
          {props.children}
        </div>
      </Show>
    </section>
  );
}

/** Side by side; one without a neighbour takes the whole row. */
export const Cards = (props: { children: JSX.Element }) => <div class="grid grid-cols-2 gap-2 empty:hidden max-sm:grid-cols-1 [&>:last-child:nth-child(odd)]:col-span-full">{props.children}</div>;

export const Card = (props: { children: JSX.Element }) => <div class="flex min-h-12 items-center gap-3 rounded-lg bg-foreground/5 px-3.5 py-2">{props.children}</div>;

const PART_NAMES = {
  opening: msg("Opening zoom"),
  cuts: msg("Cut quiet parts"),
  captions: msg("Captions"),
  shake: msg("Caption shake"),
  title: msg("Hook title"),
  kills: msg("Killfeed"),
  zoom: msg("Kill zoom and glow"),
  teammates: msg("Teammate names"),
} satisfies Partial<Record<ShortPart, string>>;
export type NamedPart = keyof typeof PART_NAMES;

/** One part, on or off. */
export function PartCard(props: { part: NamedPart; on: boolean; possible: boolean; locked: boolean; onTurn(to: boolean): void }) {
  return (
    <Card>
      <div class="flex min-w-0 flex-1 flex-col">
        <SwitchRow label={t(PART_NAMES[props.part])} checked={props.on} disabled={!props.possible} onChange={props.onTurn} />
        {/* Not in the row, which fades with its switch. */}
        <Show when={props.locked}>
          <span class="text-xs text-muted-foreground">{t("Needs a free account")}</span>
        </Show>
      </div>
    </Card>
  );
}

/** A name, and the ways it can be. */
export function Choice<T extends string>(props: { label: string; options: readonly { id: T; label: string }[]; value: T; onChange(value: T): void; class?: string }) {
  return (
    <Card>
      <span class="min-w-0 flex-1 truncate text-sm">{props.label}</span>
      <Segmented class={cx("shrink-0", props.class ?? "w-52")} label={props.label} options={props.options} value={props.value} onChange={props.onChange} />
    </Card>
  );
}

const YELLOW = "#FFE14D";
const COLORS: { color: string; label: string }[] = [
  { color: "#FFFFFF", label: msg("White") },
  { color: YELLOW, label: msg("Yellow") },
  { color: "#FF9F1C", label: msg("Orange") },
  { color: "#FF4B4B", label: msg("Red") },
  { color: "#FF2D87", label: msg("Pink") },
  { color: "#9B5CFF", label: msg("Purple") },
  { color: "#3B82F6", label: msg("Blue") },
  { color: "#24D5FF", label: msg("Cyan") },
  { color: "#4ADE80", label: msg("Green") },
];

const SWATCH = "relative size-6 shrink-0 rounded-md outline-none inset-ring-1 inset-ring-foreground/15 ring-offset-2 ring-offset-background focus-ring";

/** `yellow` replaces the row's own, for a slot whose usual color is another yellow. */
export function Colors(props: { label: string; value: string; yellow?: string; onChange(color: string): void }) {
  const colors = () => COLORS.map((row) => (props.yellow && row.color === YELLOW ? { ...row, color: props.yellow } : row));
  const is = (color: string) => color.toLowerCase() === props.value.toLowerCase();
  const own = () => !colors().some(({ color }) => is(color));
  return (
    <Card>
      <span class="min-w-0 flex-1 truncate text-sm">{props.label}</span>
      <div role="radiogroup" aria-label={props.label} class="flex shrink-0 gap-2">
        <For each={colors()}>
          {({ color, label }) => <button type="button" role="radio" aria-checked={is(color)} aria-label={t(label)} title={t(label)} class={SWATCH} classList={{ "ring-2 ring-primary": is(color) }} style={{ "background-color": color }} onClick={() => props.onChange(color)} />}
        </For>
        <label title={t("Custom color")} class={cx(SWATCH, "grid cursor-pointer place-items-center bg-foreground/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary")} classList={{ "ring-2 ring-primary": own() }} style={own() ? { "background-color": props.value } : {}}>
          <input type="color" aria-label={t("Custom color")} class="absolute inset-0 size-full cursor-pointer opacity-0" value={props.value.toLowerCase()} onInput={(event) => props.onChange(event.currentTarget.value.toUpperCase())} />
          <Show when={!own()}>
            <PlusIcon class="pointer-events-none size-3.5 text-muted-foreground" />
          </Show>
        </label>
      </div>
    </Card>
  );
}

export function MoreButton(props: { open: boolean; more: string; fewer: string; onOpen(open: boolean): void }) {
  return (
    <button type="button" class="shrink-0 rounded text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring" aria-expanded={props.open} onClick={() => props.onOpen(!props.open)}>
      {props.open ? props.fewer : props.more}
    </button>
  );
}

const ACROSS: Record<number, string> = { 4: "grid-cols-4", 5: "grid-cols-5", 6: "grid-cols-6" };

/** The first `first` of them, the picked one always among them, or `all`. */
export function Tiles<T extends { id: string }>(props: { label: string; items: readonly T[]; picked: string | undefined; across: 4 | 5 | 6; first?: number; all?: boolean; /** What `picked` still waited for. */ late?: unknown; /** Each has its name under it. */ named?: boolean; children(item: T): JSX.Element }) {
  // Worked out as the grid is opened or closed: a tile that moved when it was picked would be lost.
  const few = createMemo(() => {
    void props.late;
    if (props.all || !props.first) return props.items;
    const first = props.items.slice(0, props.first);
    const now = untrack(() => props.items.find((item) => item.id === props.picked));
    return !now || first.includes(now) ? first : [...first.slice(0, -1), now];
  });
  return (
    <div role="group" aria-label={props.label} class={cx("grid w-full", props.named ? "mb-2 gap-x-2 gap-y-3" : "gap-2", ACROSS[props.across])}>
      <For each={few()}>{(item) => props.children(item)}</For>
    </div>
  );
}
