/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Index, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";

import { PostLogos } from "@/components/calendar/post-logos";
import { eventsInDays } from "@/components/calendar/store";
import { dateFromKey, formatDayParts, localDateKey, localMinutes, minutesToTime, placeTimes, shiftDay, timeToMinutes } from "@/components/calendar/utils";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { formPanel } from "@/components/publish/controls";
import { latestSchedule } from "@/components/publish/save";
import { cx } from "@/lib/cva";
import { localized, t } from "@/lib/i18n";
import { clockAt } from "@/lib/time-zone";

const DAY_MINUTES = 24 * 60;
const STEP_MINUTES = 30;
/** What a chip covers at the shortest an hour is drawn. */
const CHIP_MINUTES = 52;
const FIRST_SEEN = 8 * 60;
const HEAD = 32;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const HOUR = `max(36px, calc((100cqh - ${HEAD}px) / 24))`;
const COLUMNS = "3.25rem repeat(7, minmax(5rem, 1fr))";
const CHIP = "pointer-events-auto absolute flex h-[30px] min-w-0 items-center gap-1.5 overflow-hidden rounded-md border px-1.5 text-xs";
const ARROW = "grid size-7 place-items-center rounded-md text-muted-foreground press hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";

const RANGE = localized((locale) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }), "en-GB");

const across = (minutes: number) => `var(--hour) * ${minutes / 60}`;

type Shown = { id: string; time: string; title: string; platforms: readonly string[]; own: boolean };

/** The week the post lands in, with what else goes out. Clicking a free time moves the post there. */
export function PostWeek(props: { at: Date | null; title: string; platforms: readonly string[]; without: string | null; onPick(day: string, time: string): void }) {
  const [now, setNow] = createSignal(new Date());
  const clock = setInterval(() => setNow(new Date()), 30_000);
  onCleanup(() => clearInterval(clock));
  const today = createMemo(() => localDateKey(now()));
  const last = () => localDateKey(latestSchedule());

  const picked = createMemo(() => (props.at ? localDateKey(props.at) : null));
  const [from, setFrom] = createSignal(today());
  const start = () => (from() < today() ? today() : from());
  const days = createMemo(() => Array.from({ length: 7 }, (_, index) => shiftDay(start(), index)));
  createEffect(
    on(picked, (day) => {
      if (day && day >= today() && !days().includes(day)) setFrom(day);
    }),
  );

  const events = createMemo(() => eventsInDays(days()).filter((event) => !event.allDay && event.sourceId !== props.without));
  const onDay = (day: string): Shown[] => {
    const shown: Shown[] = events()
      .filter((event) => event.day === day)
      .map((event) => ({ id: event.id, time: event.start, title: event.title, platforms: event.platforms, own: false }));
    if (props.at && picked() === day) shown.push({ id: "own", time: clockAt(props.at), title: props.title, platforms: props.platforms, own: true });
    return shown.sort((a, b) => a.time.localeCompare(b.time));
  };

  const [pointed, setPointed] = createSignal<{ day: string; at: number } | null>(null, { equals: (a, b) => a?.day === b?.day && a?.at === b?.at });
  const open = (day: string, at: number) => day <= last() && (day > today() || at > localMinutes(now()));
  const timeAt = (event: MouseEvent & { currentTarget: HTMLElement }) => {
    const box = event.currentTarget.getBoundingClientRect();
    const minutes = ((event.clientY - box.top) / box.height) * DAY_MINUTES;
    return Math.max(0, Math.min(DAY_MINUTES - STEP_MINUTES, Math.floor(minutes / STEP_MINUTES) * STEP_MINUTES));
  };

  let scroller!: HTMLDivElement;
  /** Scrolls only when the post's own time is out of sight. */
  const reveal = (first: boolean) => {
    const hour = (scroller.scrollHeight - HEAD) / 24;
    const at = props.at ? localMinutes(props.at) : FIRST_SEEN;
    const top = first ? (FIRST_SEEN / 60) * hour : scroller.scrollTop;
    const seen = at * (hour / 60) >= top && (at / 60 + 1) * hour <= top + scroller.clientHeight - HEAD;
    scroller.scrollTop = seen ? top : Math.max(0, at / 60 - 2) * hour;
  };
  createEffect(on(() => props.at?.getTime(), (_at, _last, before: boolean | undefined) => {
    reveal(!before);
    return true;
  }));

  return (
    <section class={cx(formPanel, "flex min-h-96 flex-1 flex-col")}>
      <div class="flex h-10 shrink-0 items-center gap-2 pr-1.5 pl-3">
        <h2 class="shrink-0 text-sm font-semibold text-foreground">{t("When")}</h2>
        <span class="min-w-0 flex-1 truncate text-xs text-muted-foreground">{t("Click a time to choose it")}</span>
        <button type="button" class={ARROW} aria-label={t("Previous week")} disabled={start() <= today()} onClick={() => setFrom(shiftDay(start(), -7))}>
          <PlaneIcon name="chevron-left" class="size-4" />
        </button>
        <span class="text-xs text-muted-foreground tabular-nums">{RANGE().formatRange(dateFromKey(days()[0]!), dateFromKey(days()[6]!))}</span>
        <button type="button" class={ARROW} aria-label={t("Next week")} disabled={days()[6]! >= last()} onClick={() => setFrom(shiftDay(start(), 7))}>
          <PlaneIcon name="chevron-right" class="size-4" />
        </button>
      </div>
      <div ref={scroller} class="min-h-0 flex-1 overflow-auto rounded-b-lg [container-type:size]">
        <div class="min-w-fit select-none" style={{ "--hour": HOUR }}>
          <div class="sticky top-0 z-20 grid h-8 border-b border-(--plane-border-subtle) bg-(--plane-layer-1)" style={{ "grid-template-columns": COLUMNS }}>
            <span />
            <For each={days()}>
              {(day) => (
                <span
                  class="flex min-w-0 items-center justify-center border-l border-(--plane-border-subtle) text-xs"
                  classList={{ "font-semibold text-foreground": day === picked(), "text-muted-foreground": day !== picked() }}
                >
                  {formatDayParts(day).weekdayShort} {formatDayParts(day).day}
                </span>
              )}
            </For>
          </div>
          <div class="grid h-[calc(var(--hour)*24)]" style={{ "grid-template-columns": COLUMNS }}>
            <div class="relative">
              <Index each={HOURS}>
                {(hour) => (
                  <Show when={hour() % 2 === 0}>
                    <span class="absolute left-3 text-xxs text-(--plane-text-placeholder) tabular-nums" style={{ top: `calc(${across(hour() * 60)} + 4px)` }}>
                      {minutesToTime(hour() * 60)}
                    </span>
                  </Show>
                )}
              </Index>
            </div>
            <For each={days()}>
              {(day) => {
                const shown = createMemo(() => onDay(day));
                const places = createMemo(() => placeTimes(shown(), CHIP_MINUTES));
                const ghost = () => {
                  const point = pointed();
                  return point?.day === day && open(day, point.at) ? point : null;
                };
                return (
                  <div
                    class="relative min-w-0 border-l border-(--plane-border-subtle)"
                    classList={{ "cursor-pointer": !!ghost() }}
                    onPointerMove={(event) => setPointed(event.pointerType === "touch" ? null : { day, at: timeAt(event) })}
                    onPointerLeave={() => setPointed(null)}
                    onClick={(event) => {
                      const at = timeAt(event);
                      if (open(day, at)) props.onPick(day, minutesToTime(at));
                    }}
                  >
                    <Show when={day === today()}>
                      <span
                        aria-hidden="true"
                        class="pointer-events-none absolute inset-x-0 top-0 bg-(--plane-surface-1)/50"
                        style={{ height: `calc(${across(localMinutes(now()))})` }}
                      />
                    </Show>
                    <Index each={HOURS}>
                      {(hour) => (
                        <Show when={hour() && hour() % 2 === 0}>
                          <span aria-hidden="true" class="pointer-events-none absolute inset-x-0 h-px bg-(--plane-border-subtle)" style={{ top: `calc(${across(hour() * 60)})` }} />
                        </Show>
                      )}
                    </Index>
                    <Show when={ghost()}>
                      {(point) => (
                        <span
                          aria-hidden="true"
                          class="pointer-events-none absolute inset-x-0.5 flex items-center gap-0.5 rounded-md bg-(--plane-layer-transparent-hover) pl-1 text-xxs leading-none text-(--plane-text-secondary)"
                          style={{ top: `calc(${across(point().at)} + 1px)`, height: `calc(${across(STEP_MINUTES)} - 1px)` }}
                        >
                          <Icon name="plus-add-small" class="size-3.5" />
                          <span class="tabular-nums">{minutesToTime(point().at)}</span>
                        </span>
                      )}
                    </Show>
                    <For each={shown()}>
                      {(item) => {
                        const place = () => places().get(item.id) ?? { column: 0, columns: 1 };
                        return (
                          <div
                            title={`${item.time} · ${item.title}`}
                            class={cx(CHIP, "@container", item.own ? "z-10 border-primary bg-(--plane-accent-subtle)" : "border-transparent bg-(--plane-layer-3)")}
                            style={{
                              top: `min(calc(${across(timeToMinutes(item.time))} + 1px), calc(100% - 31px))`,
                              left: `calc(${(place().column * 100) / place().columns}% + 3px)`,
                              width: `calc(${100 / place().columns}% - 6px)`,
                            }}
                          >
                            <PostLogos platforms={item.platforms} max={1} size="sm" class="@max-[3.5rem]:hidden" />
                            <span class="min-w-0 flex-1 truncate text-foreground">{item.title}</span>
                            <span class="shrink-0 text-xxs text-muted-foreground tabular-nums @max-[7rem]:hidden">{item.time}</span>
                          </div>
                        );
                      }}
                    </For>
                  </div>
                );
              }}
            </For>
          </div>
        </div>
      </div>
    </section>
  );
}
