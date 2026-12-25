/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createSignal, on, onCleanup, type JSX } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { cx } from "@/lib/cva";
import { intlLocale, rich, t } from "@/lib/i18n";
import { WEEKDAY_NAMES, WEEKDAY_SHORT, type SlotStats } from "@/lib/posting-times";
import {
  ANALYTICS_PLATFORMS,
  DAY_MS,
  compactNumber,
  dayKeyOf,
  percent,
  type AnalyticsPlatformId,
  type AnalyticsPost,
  type Interval,
  type Span,
} from "@/lib/social-analytics";
import { zonedFormat, zonedParts } from "@/lib/time-zone";

/** A panel of the page. Its outline meets its neighbours' in a grid with `gap-px`, so one hairline runs between them. */
export const PANEL = "min-w-0 bg-(--plane-surface-1) shadow-[0_0_0_1px_var(--plane-border-subtle)]";
export const PANELS = "grid gap-px overflow-hidden";
export const NAME = "truncate text-sm leading-[18px] font-medium text-(--plane-text-primary)";
export const FACTS = "truncate text-xs leading-4 text-(--plane-text-tertiary)";
export const ROW = "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) focus-ring";

export const shortDate = zonedFormat({ month: "short", day: "numeric" }, "en");
const shortDateYear = zonedFormat({ month: "short", day: "numeric", year: "numeric" }, "en");
const longDate = zonedFormat({ weekday: "short", month: "short", day: "numeric" }, "en");
const longDateYear = zonedFormat({ weekday: "short", month: "short", day: "numeric", year: "numeric" }, "en");
const monthShort = zonedFormat({ month: "short" }, "en");
const monthYear = zonedFormat({ month: "long", year: "numeric" }, "en");
const monthShortYear = zonedFormat({ month: "short", year: "numeric" }, "en");
const clock = zonedFormat({ hour: "2-digit", minute: "2-digit" }, "en-GB");

const thisYear = (time: number) => zonedParts(time).year === zonedParts(Date.now()).year;

export const dayLabel = (time: number) => (thisYear(time) ? shortDate : shortDateYear).format(time);

export function ago(time: number) {
  const days = Math.round((Date.parse(dayKeyOf(Date.now())) - Date.parse(dayKeyOf(time))) / DAY_MS);
  if (days <= 0) return t("Today, {time}", { time: clock.format(time) });
  if (days === 1) return t("Yesterday, {time}", { time: clock.format(time) });
  if (days < 7) return t("{count, plural, one {# day ago} other {# days ago}}", { count: days });
  return dayLabel(time);
}

export function axisLabel(bucket: Span, interval: Interval, before: Span | undefined) {
  const date = new Date(bucket.start);
  const previous = before && zonedParts(before.start);
  if (interval === "hour") return !previous || previous.date !== zonedParts(date).date ? shortDate.format(date) : clock.format(date);
  if (interval === "month") {
    return !previous || previous.year !== zonedParts(date).year ? monthShortYear.format(date) : monthShort.format(date);
  }
  return dayLabel(bucket.start);
}

export function tooltipLabel(bucket: Span, interval: Interval) {
  const date = new Date(bucket.start);
  const day = (thisYear(bucket.start) ? longDate : longDateYear).format(date);
  if (interval === "hour") return t("{date}, {time}", { date: day, time: clock.format(date) });
  if (interval === "day") return day;
  if (interval === "week") return t("Week of {date}", { date: dayLabel(bucket.start) });
  return monthYear.format(date);
}

export function platform(id: AnalyticsPlatformId) {
  return ANALYTICS_PLATFORMS.find((item) => item.id === id)!;
}

export function usualLabel(ratio: number) {
  if (ratio >= 0.85 && ratio < 1.15) return t("As usual");
  return t("{ratio}× usual", { ratio: times(ratio) });
}

export const times = (ratio: number) => ratio.toLocaleString(intlLocale(), { maximumFractionDigits: ratio < 10 ? 1 : 0 });

const pad = (value: number) => String(value).padStart(2, "0");
export const hourLabel = (hour: number) => `${pad(hour)}:00`;
/** The posting queue counts weekdays from Sunday, like `Date`; Best times counts from Monday. */
export const queueWeekday = (day: number) => (day + 1) % 7;

export function PanelTitle(props: { title: string; action?: { label: string; onClick(): void }; children?: JSX.Element }) {
  return (
    <div class="flex min-h-10 shrink-0 items-center gap-3 pr-2 pl-4 max-md:pl-3">
      <h2 class="min-w-0 flex-1 truncate text-sm font-semibold text-(--plane-text-primary)">{props.title}</h2>
      {props.children}
      <Show when={props.action}>
        {(action) => (
          <button
            type="button"
            class="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md pr-1 pl-2 text-xs text-(--plane-text-tertiary) outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
            onClick={() => action().onClick()}
          >
            {action().label}
            <Icon name="chevron-right" class="size-4" />
          </button>
        )}
      </Show>
    </div>
  );
}

export function PostThumb(props: { post: Pick<AnalyticsPost, "platform" | "cover">; class?: string }) {
  const [failed, setFailed] = createSignal(false);
  const color = () => platform(props.post.platform).color;
  return (
    <span
      class={cx("relative grid shrink-0 place-items-center overflow-hidden", props.class ?? "h-11 w-[33px] rounded-[6px]")}
      style={{ background: `radial-gradient(90% 120% at 30% 0%, color-mix(in srgb, ${color()} 45%, transparent), color-mix(in srgb, ${color()} 10%, #0b0b0b))` }}
    >
      <Icon name="play" class="size-4 text-white/70" />
      <Show when={props.post.cover && !failed()}>
        <img
          src={props.post.cover}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          draggable={false}
          class="absolute inset-0 size-full object-cover"
          onError={() => setFailed(true)}
        />
      </Show>
    </span>
  );
}

function Delta(props: { value: number | undefined }) {
  const up = () => (props.value ?? 0) >= 0;
  return (
    <Show when={props.value !== undefined}>
      <span class="flex shrink-0 items-center gap-0.5 text-xs leading-4 tabular-nums" classList={{ "text-meter-green": up(), "text-meter-red": !up() }}>
        <Icon name="arrow-top" class={up() ? "size-3.5" : "size-3.5 rotate-180"} />
        {props.value! >= 9 ? `${times(props.value! + 1)}×` : percent(Math.abs(props.value!), Math.abs(props.value!) >= 1 ? 0 : 1)}
      </span>
    </Show>
  );
}

export { Delta };

/** One line of a split: what it is, how big beside the biggest, and its number. */
export function ShareRow(props: { name: string; icon?: JSX.Element; views: number; top: number; total: number }) {
  return (
    <div class="flex h-8 items-center gap-3 px-4 text-xs max-md:px-3">
      {props.icon}
      <span class={cx("shrink-0 truncate font-medium text-(--plane-text-primary)", props.icon ? "w-18" : "w-36")} title={props.name}>
        {props.name}
      </span>
      <span class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-(--plane-fill-subtle)">
        <span class="block h-full rounded-full bg-(--plane-accent-primary)" style={{ width: `${(props.views / Math.max(1, props.top)) * 100}%` }} />
      </span>
      <span class="w-12 shrink-0 text-right tabular-nums text-(--plane-text-primary)">{compactNumber(props.views)}</span>
      <span class="w-9 shrink-0 text-right tabular-nums text-(--plane-text-tertiary)">{props.total ? percent(props.views / props.total, 0) : ""}</span>
    </div>
  );
}

const stillMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function tween(target: () => number, duration = 650) {
  const [value, setValue] = createSignal(target());
  let frame = 0;
  createEffect(
    on(target, (next) => {
      cancelAnimationFrame(frame);
      if (stillMotion()) return setValue(next);
      const from = value();
      const start = performance.now();
      const step = (now: number) => {
        const progress = Math.min(1, (now - start) / duration);
        setValue(from + (next - from) * (1 - (1 - progress) ** 3));
        if (progress < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, { defer: true }),
  );
  onCleanup(() => cancelAnimationFrame(frame));
  return value;
}

export type NumberCell = {
  id: string;
  label: string;
  value: number;
  format(value: number): string;
  delta?: number;
  title?: string;
  /** Not a tab: the chart has nothing to draw for it. */
  still?: boolean;
};

const STRIP_COLUMNS: Record<number, string> = { 5: "@3xl:grid-cols-5", 6: "@3xl:grid-cols-6" };

/** The page's headline numbers. With `onSelect` they're the chart's tabs. */
export function NumberStrip(props: { cells: readonly NumberCell[]; selected?: string; onSelect?(id: string): void; compared?: string }) {
  return (
    <section class={cx(PANELS, "shrink-0 grid-cols-2", STRIP_COLUMNS[props.cells.length] ?? "@3xl:grid-cols-4")}>
      <For each={props.cells}>
        {(cell, index) => {
          const shown = tween(() => cell.value);
          const selected = () => !!props.onSelect && props.selected === cell.id;
          const body = (
            <>
              <span class="flex w-full items-center gap-2">
                <span class={cx("min-w-0 flex-1 truncate text-xs", selected() ? "text-(--plane-text-primary)" : "text-(--plane-text-tertiary)")} title={cell.title}>
                  {cell.label}
                </span>
                <span title={props.compared}>
                  <Delta value={cell.delta} />
                </span>
              </span>
              <span class="truncate text-[26px] leading-8 font-medium tracking-[-0.02em] tabular-nums text-(--plane-text-primary)">{cell.format(shown())}</span>
            </>
          );
          const look = () => cx(PANEL, "flex flex-col gap-0.5 px-4 pt-3 pb-3.5 text-left max-md:px-3", props.cells.length === 5 && index() === 0 && "@max-3xl:col-span-2");
          return (
            <Show when={props.onSelect && !cell.still} fallback={<div class={look()}>{body}</div>}>
              <button
                type="button"
                aria-pressed={selected()}
                class={cx(look(), "outline-none transition-colors focus-ring -outline-offset-2", selected() ? "bg-(--plane-layer-1)!" : "hover:bg-(--plane-layer-1)")}
                onClick={() => props.onSelect?.(cell.id)}
              >
                {body}
              </button>
            </Show>
          );
        }}
      </For>
    </section>
  );
}

type Slot = SlotStats & { day: number; hour: number };

/** With `compact`, only the hours posts went out in, and no words under it. */
export function WeekGrid(props: { slots: readonly Slot[]; compact?: boolean }) {
  const [hover, setHover] = createSignal<{ day: number; hour: number } | null>(null);
  const span = () => {
    if (!props.compact || !props.slots.length) return { from: 0, count: 24 };
    const hours = props.slots.map((slot) => slot.hour);
    const count = Math.max(12, Math.max(...hours) - Math.min(...hours) + 1);
    return { from: Math.min(Math.min(...hours), 24 - count), count };
  };
  const at = (day: number, hour: number) => props.slots.find((slot) => slot.day === day && slot.hour === hour);
  const max = () => Math.max(1, ...props.slots.map((slot) => slot.medianViews));
  const words = (slot: Slot) =>
    `${t(WEEKDAY_SHORT[slot.day]!)} ${hourLabel(slot.hour)}: ${t("{views} views, {count, plural, one {# post} other {# posts}}", { views: compactNumber(slot.medianViews), count: slot.posts })}`;
  const labelEvery = () => (props.compact ? 4 : 6);
  const readout = (): JSX.Element => {
    const over = hover();
    const slot = over ? at(over.day, over.hour) : undefined;
    if (over && !slot) return t("{day} {time}: no posts then", { day: t(WEEKDAY_SHORT[over.day]!), time: hourLabel(over.hour) });
    const shown = slot ?? props.slots[0];
    if (!shown) return t("No posts yet");
    const figures = (text: string) => <span class="text-(--plane-text-primary)">{text}</span>;
    const fields = { time: hourLabel(shown.hour), views: compactNumber(shown.medianViews), count: shown.posts, figures };
    return slot
      ? rich("{day} {time}: <figures>{views} typical views from {count, plural, one {# post} other {# posts}}</figures>", { day: t(WEEKDAY_SHORT[shown.day]!), ...fields })
      : rich("Best: <figures>{day} around {time}, {views} typical views from {count, plural, one {# post} other {# posts}}</figures>", { day: t(WEEKDAY_NAMES[shown.day]!), ...fields });
  };

  return (
    <div class="flex flex-col gap-3 px-4 max-md:px-3">
      <div
        class="grid gap-[3px]"
        style={{
          "grid-template-columns": `1.9rem repeat(${span().count}, minmax(0, 1fr))`,
          "grid-template-rows": `repeat(7, ${props.compact ? "1.25rem" : "1.75rem"}) auto`,
        }}
        onPointerLeave={() => setHover(null)}
      >
        <For each={WEEKDAY_SHORT}>
          {(name, day) => (
            <>
              <span class="flex items-center text-[11px] leading-none text-(--plane-text-tertiary)">{t(name)}</span>
              <For each={Array.from({ length: span().count }, (_, index) => span().from + index)}>
                {(hour) => {
                  const slot = () => at(day(), hour);
                  return (
                    <span
                      class="rounded-[3px]"
                      classList={{ "ring-1 ring-(--plane-text-secondary)": !props.compact && hover()?.day === day() && hover()?.hour === hour }}
                      title={props.compact && slot() ? words(slot()!) : undefined}
                      style={{
                        background: slot()
                          ? `color-mix(in srgb, var(--plane-accent-primary) ${Math.round(16 + (slot()!.medianViews / max()) ** 0.8 * 84)}%, var(--plane-fill-faint))`
                          : "var(--plane-fill-faint)",
                      }}
                      onPointerEnter={() => setHover({ day: day(), hour })}
                    />
                  );
                }}
              </For>
            </>
          )}
        </For>
        <span />
        <For each={Array.from({ length: span().count }, (_, index) => index).filter((index) => index % labelEvery() === 0)}>
          {(index) => (
            <span
              class="overflow-visible pt-1 text-[11px] leading-none whitespace-nowrap text-(--plane-text-tertiary)"
              style={{ "grid-column": `${index + 2} / span ${Math.min(labelEvery(), span().count - index)}` }}
            >
              {hourLabel(span().from + index)}
            </span>
          )}
        </For>
      </div>
      <Show when={!props.compact}>
        <div class="flex items-center gap-3 pb-4">
          <p class="min-w-0 flex-1 truncate text-xs text-(--plane-text-tertiary)">{readout()}</p>
          <span class="flex shrink-0 items-center gap-1.5 text-[11px] text-(--plane-text-tertiary)">
            {t("Fewer views")}
            <span
              class="h-1.5 w-14 rounded-full"
              style={{ background: "linear-gradient(90deg, color-mix(in srgb, var(--plane-accent-primary) 16%, var(--plane-fill-faint)), var(--plane-accent-primary))" }}
            />
            {t("More")}
          </span>
        </div>
      </Show>
    </div>
  );
}
