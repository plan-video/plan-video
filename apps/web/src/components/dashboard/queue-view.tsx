/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Index, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { toast } from "somoto";

import { SquirrelAsleep } from "@/components/brand/mascot";
import "@/components/calendar/calendar.css";
import { chipClass } from "@/components/calendar/post-chip";
import { dateFromKey, minutesToTime, placeTimes, shiftDay } from "@/components/calendar/utils";
import { formPanel } from "@/components/publish/controls";
import { TimeList } from "@/components/publish/date-time-picker";
import { nextQueueTimes } from "@/components/publish/queue";
import { QUEUE_RETURN_LABELS, useQueueSlots } from "@/components/publish/queue-slots";
import { timeZoneName } from "@/components/publish/save";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import { localized, msg, t } from "@/lib/i18n";
import { MAX_QUEUE_SLOTS, QUEUE_WEEKDAYS, addQueueSlots, clearQueueSlots, firstOpenBySlot, listWeekdays, queueSlots, removeQueueSlot, type QueueSlot } from "@/lib/queue-slots";
import { clockAt, dayKeyAt, zonedParts } from "@/lib/time-zone";

import { Icon } from "./dashboard-icon";
import { isPhone } from "@/lib/phone";
import { DashboardPageHeader } from "./page-header";
import { PageToggle } from "./page-toggle";
import { PlaneButton } from "./plane-button";
import { PlaneIcon } from "./plane-icons";
import { SectionHeader } from "./posts-view";
import type { DashboardView } from "./types";

const SHORT_DATE = localized((locale) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }), "en-GB");

const DAY_DATE = localized((locale) => new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), "en-GB");

const VIEWS = [
  { value: "week", label: msg("Week") },
  { value: "list", label: msg("List") },
] as const;

type SlotProps = { slot: QueueSlot; dayName: string; at?: Date; next: boolean };

function slotDate(at: Date) {
  return SHORT_DATE().format(dateFromKey(dayKeyAt(at)));
}

function useAddSlots() {
  const auth = useAuth();
  return (weekdays: readonly number[], time: string) => {
    const userId = auth.ownerId();
    if (!userId || !weekdays.length) return;
    const added = addQueueSlots(userId, weekdays, time);
    if (added < weekdays.length && queueSlots().length >= MAX_QUEUE_SLOTS) toast(t("You can add up to {count} times", { count: MAX_QUEUE_SLOTS }));
    else if (!added) toast(t("Those times are already added"));
  };
}

function useSlotActions() {
  const auth = useAuth();
  const [, setParams] = useSearchParams();
  return {
    open(props: SlotProps) {
      const at = props.at;
      if (at) return setParams({ dashboard: "new-post", date: dayKeyAt(at), time: clockAt(at), view: undefined, back: undefined });
      const today = new Date();
      setParams({ dashboard: "calendar", date: shiftDay(dayKeyAt(today), (props.slot.weekday - zonedParts(today).weekday + 7) % 7), view: undefined, back: undefined });
    },
    remove(id: string) {
      const userId = auth.ownerId();
      if (userId) removeQueueSlot(userId, id);
    },
  };
}

const slotTitle = (props: SlotProps) => (props.at ? t("Write a post for this time") : t("Posts hold this time for the next 2 months. Click to see them in the calendar."));

function AddForm(props: { onAdded?(): void }) {
  const addSlots = useAddSlots();
  const [weekdays, setWeekdays] = createSignal<number[]>([1, 3, 5]);
  const [time, setTime] = createSignal("18:00");

  const toggleDay = (weekday: number) =>
    setWeekdays((current) => (current.includes(weekday) ? current.filter((day) => day !== weekday) : [...current, weekday]));

  const label = () => {
    const days = weekdays();
    if (!days.length) return t("Add");
    return days.length === 7 ? t("Add every day at {time}", { time: time() }) : t("Add {days} at {time}", { days: listWeekdays(days), time: time() });
  };

  return (
    <div class="flex flex-col gap-2">
      <div class="grid grid-cols-7 gap-1">
        <For each={QUEUE_WEEKDAYS}>
          {(day) => {
            const on = () => weekdays().includes(day.weekday);
            return (
              <button
                type="button"
                aria-pressed={on()}
                aria-label={t(day.name)}
                class={cx(
                  "grid h-8 min-w-0 place-items-center rounded-md text-xs font-medium transition-colors focus-ring",
                  on() ? "bg-foreground/18 text-foreground" : "bg-foreground/5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
                )}
                onClick={() => toggleDay(day.weekday)}
              >
                {t(day.short)}
              </button>
            );
          }}
        </For>
      </div>
      <TimeTile value={time()} onChange={setTime} />
      <Button
        class="h-9 w-full"
        disabled={!weekdays().length}
        onClick={() => {
          addSlots(weekdays(), time());
          props.onAdded?.();
        }}
      >
        {label()}
      </Button>
    </div>
  );
}

function TimeTile(props: { value: string; onChange(time: string): void }) {
  const [open, setOpen] = createSignal(false);
  let show: (() => void) | undefined;

  return (
    <Popover placement="bottom-end" open={open()} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        class="flex h-9 w-full items-center justify-between rounded-md bg-foreground/5 pr-1.5 pl-3 text-xs transition-colors hover:bg-foreground/10 focus-ring data-[expanded]:bg-foreground/10"
      >
        <span class="text-muted-foreground">{t("Time")}</span>
        <span class="flex items-center font-medium tabular-nums text-foreground">
          {props.value}
          <Icon name="chevron-down" class="size-6 text-muted-foreground" />
        </span>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          class="z-[10000] w-auto rounded-xl border-white/10 p-0"
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            show?.();
          }}
        >
          <TimeList
            ref={(fn) => (show = fn)}
            class="max-h-72"
            value={props.value}
            onPick={(time) => {
              props.onChange(time);
              setOpen(false);
            }}
          />
          <p class="border-t border-border-strong px-3 py-2 text-xs text-muted-foreground">{t("{zone} time", { zone: timeZoneName() })}</p>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

function AddTimes(props: { class?: string }) {
  const [open, setOpen] = createSignal(false);
  return (
    <Popover placement="bottom-end" open={open()} onOpenChange={setOpen}>
      <PopoverTrigger as={PlaneButton} variant="secondary" size="lg" aria-label={t("Add times")} class={cx("pl-1.5 max-lg:pr-1.5", props.class)}>
        <PlaneIcon name="plus" class="size-3.5" />
        <span class="max-lg:hidden">{t("Add times")}</span>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent class="z-[10000] w-80 rounded-xl border-white/10 p-3">
          <h2 class="pb-3 text-sm font-semibold text-foreground">{t("When do you want to post?")}</h2>
          <AddForm onAdded={() => setOpen(false)} />
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

function AddToDay(props: { weekday: number; name: string }) {
  const addSlots = useAddSlots();
  const [open, setOpen] = createSignal(false);
  let show: (() => void) | undefined;

  return (
    <Popover placement="bottom" open={open()} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        aria-label={t("Add a time on {day}", { day: props.name })}
        class="ml-auto grid size-6 shrink-0 place-items-center rounded-md text-(--plane-text-placeholder) press hover:bg-accent hover:text-foreground focus-ring data-[expanded]:bg-accent data-[expanded]:text-foreground"
      >
        <Icon name="plus-add-small" class="size-5" />
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          class="z-[10000] w-auto rounded-xl border-white/10 p-0"
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            show?.();
          }}
        >
          <TimeList
            ref={(fn) => (show = fn)}
            class="max-h-72"
            value="18:00"
            onPick={(time) => {
              addSlots([props.weekday], time);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

function SlotChip(props: SlotProps) {
  const actions = useSlotActions();
  return (
    <div class="group/slot @container relative h-full min-w-0">
      <button
        type="button"
        title={slotTitle(props)}
        class={cx(chipClass, "relative size-full")}
        style={{ "--cal-color": props.next ? "var(--plane-accent-primary)" : "var(--plane-border-strong-1)" }}
        onClick={() => actions.open(props)}
      >
        <span aria-hidden="true" class="cal-chip-bar @max-[3.25rem]:hidden" />
        <span class={cx("cal-chip-text flex min-w-0 flex-1 flex-col justify-center pr-1 pl-3 @max-[3.25rem]:items-center @max-[3.25rem]:px-0", !props.at && "opacity-60")}>
          <span class="cal-chip-title tabular-nums @max-[3.25rem]:text-[10px]!">{props.slot.time}</span>
          <span class="cal-chip-meta truncate @max-[3.25rem]:hidden">{props.at ? slotDate(props.at) : t("Taken")}</span>
        </span>
      </button>
      <button
        type="button"
        aria-label={t("Remove {day} {time}", { day: props.dayName, time: props.slot.time })}
        class="absolute top-1 right-1 grid size-5 place-items-center rounded bg-(--plane-layer-3) text-muted-foreground opacity-0 press hover:bg-secondary hover:text-foreground focus-ring focus-visible:opacity-100 group-hover/slot:opacity-100 [@media(hover:none)]:opacity-100"
        onClick={() => actions.remove(props.slot.id)}
      >
        <Icon name="close-remove" class="size-4" />
      </button>
    </div>
  );
}

function SlotRow(props: SlotProps) {
  const actions = useSlotActions();
  return (
    <div class="group relative flex h-11 items-center gap-3 rounded-md px-3 transition-colors hover:bg-accent">
      <button type="button" class="absolute inset-0 rounded-md focus-ring" aria-label={slotTitle(props)} title={slotTitle(props)} onClick={() => actions.open(props)} />
      <span class="pointer-events-none w-14 shrink-0 text-sm tabular-nums text-foreground">{props.slot.time}</span>
      <span class="pointer-events-none min-w-0 truncate text-sm text-muted-foreground">{props.at ? slotDate(props.at) : t("Taken")}</span>
      <Show when={props.next}>
        <span class="pointer-events-none shrink-0 text-xs font-medium text-(--plane-accent-primary)">{t("Next up")}</span>
      </Show>
      <button
        type="button"
        aria-label={t("Remove {day} {time}", { day: props.dayName, time: props.slot.time })}
        class="relative ml-auto grid size-6 shrink-0 place-items-center rounded text-muted-foreground opacity-0 press hover:bg-secondary hover:text-foreground focus-ring focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        onClick={() => actions.remove(props.slot.id)}
      >
        <Icon name="close-remove" class="size-4" />
      </button>
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const DAY_MINUTES = 24 * 60;
/** The whole day fits when the panel is tall enough, and scrolls when an hour would get shorter than a chip. */
const HOUR = "max(42px, calc((100cqh - 41px) / 24))";
const CHIP_MINUTES = 57;
const STEP_MINUTES = 30;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const across = (minutes: number) => `${(minutes / DAY_MINUTES) * 100}%`;

type WeekProps = { today: number; onDay(weekday: number): QueueSlot[]; slotProps(slot: QueueSlot, name: string): SlotProps };

function QueueWeek(props: WeekProps) {
  const addSlots = useAddSlots();
  const [pointed, setPointed] = createSignal<{ weekday: number; at: number } | null>(null, { equals: (a, b) => a?.weekday === b?.weekday && a?.at === b?.at });
  let scroller!: HTMLElement;
  onMount(() => (scroller.scrollTop = (scroller.scrollHeight * 7) / 24));

  const columns = "3.25rem repeat(7, minmax(5.5rem, 1fr))";
  const timeAt = (event: MouseEvent & { currentTarget: HTMLElement }) => {
    if ((event.target as HTMLElement).closest("[data-slot-chip]")) return null;
    const box = event.currentTarget.getBoundingClientRect();
    const minutes = ((event.clientY - box.top) / box.height) * DAY_MINUTES;
    return Math.max(0, Math.min(DAY_MINUTES - STEP_MINUTES, Math.floor(minutes / STEP_MINUTES) * STEP_MINUTES));
  };

  return (
    <section ref={scroller} class={cx(formPanel, "min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain [container-type:size]")}>
      <div class="min-w-fit select-none" style={{ "--hour": HOUR }}>
        <div class="sticky top-0 z-20 grid h-10 border-b border-(--plane-border-subtle) bg-(--plane-layer-1)" style={{ "grid-template-columns": columns }}>
          <span />
          <For each={QUEUE_WEEKDAYS}>
            {(day) => (
              <div class="@container flex min-w-0 items-center border-l border-(--plane-border-subtle) pr-1.5 pl-2.5 text-xs font-medium" classList={{ "text-foreground": props.today === day.weekday, "text-(--plane-text-tertiary)": props.today !== day.weekday }}>
                <span class="whitespace-nowrap @[6.5rem]:hidden">{t(day.short)}</span>
                <span class="hidden truncate @[6.5rem]:inline">{t(day.name)}</span>
                <AddToDay weekday={day.weekday} name={t(day.name)} />
              </div>
            )}
          </For>
        </div>
        <div class="grid h-[calc(var(--hour)*24)]" style={{ "grid-template-columns": columns }}>
          <div class="relative">
            <Index each={HOURS}>
              {(hour) => (
                <span class="absolute right-2 text-xxs tabular-nums text-(--plane-text-placeholder)" style={{ top: `calc(${across(hour() * 60)} + 4px)` }}>
                  {minutesToTime(hour() * 60)}
                </span>
              )}
            </Index>
          </div>
          <For each={QUEUE_WEEKDAYS}>
            {(day) => {
              const slots = () => props.onDay(day.weekday);
              const places = createMemo(() => placeTimes(slots(), CHIP_MINUTES));
              const ghost = () => {
                const point = pointed();
                if (point?.weekday !== day.weekday) return null;
                return slots().some((slot) => minutesOf(slot.time) < point.at + STEP_MINUTES && minutesOf(slot.time) + CHIP_MINUTES > point.at) ? null : { at: point.at };
              };
              return (
                <div
                  class="relative min-w-0 cursor-pointer border-l border-(--plane-border-subtle)"
                  onPointerMove={(event) => {
                    const at = event.pointerType === "touch" ? null : timeAt(event);
                    setPointed(at === null ? null : { weekday: day.weekday, at });
                  }}
                  onPointerLeave={() => setPointed(null)}
                  onClick={(event) => {
                    const at = timeAt(event);
                    if (at !== null) addSlots([day.weekday], minutesToTime(at));
                  }}
                >
                  <Index each={HOURS.slice(1)}>
                    {(hour) => <span aria-hidden="true" class="pointer-events-none absolute inset-x-0 h-px bg-(--plane-fill-faint)" style={{ top: across(hour() * 60) }} />}
                  </Index>
                  <Show when={ghost()}>
                    {(at) => (
                      <span
                        aria-hidden="true"
                        class="pointer-events-none absolute inset-x-0.5 flex items-center gap-0.5 rounded-md bg-(--plane-layer-transparent-hover) pl-1 text-xxs leading-none text-(--plane-text-secondary)"
                        style={{ top: `calc(${across(at().at)} + 1px)`, height: `calc(${across(STEP_MINUTES)} - 1px)` }}
                      >
                        <Icon name="plus-add-small" class="size-3.5" />
                        <span class="tabular-nums">{minutesToTime(at().at)}</span>
                      </span>
                    )}
                  </Show>
                  <For each={slots()}>
                    {(slot) => {
                      const place = () => places().get(slot.id) ?? { column: 0, columns: 1 };
                      return (
                        <div
                          data-slot-chip
                          class="absolute h-10 hover:z-10"
                          style={{
                            top: `min(calc(${across(minutesOf(slot.time))} + 1px), calc(100% - 41px))`,
                            left: `calc(${(place().column * 100) / place().columns}% + 2px)`,
                            width: `calc(${100 / place().columns}% - 4px)`,
                          }}
                        >
                          <SlotChip {...props.slotProps(slot, day.name)} />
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
    </section>
  );
}

const NEXT_SHOWN = 12;

function NextTimes(props: { times: readonly Date[] }) {
  const [, setParams] = useSearchParams();
  return (
    <section class={cx(formPanel, "flex min-h-0 flex-1 flex-col")}>
      <h2 class="flex h-10 shrink-0 items-center px-3 text-sm font-semibold text-foreground">{t("Next up")}</h2>
      <div class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 pb-1">
        <For each={props.times.slice(0, NEXT_SHOWN)} fallback={<p class="px-2 text-xs text-muted-foreground">{queueSlots().length ? t("Taken") : t("No times yet")}</p>}>
          {(at, index) => (
            <button
              type="button"
              title={t("Write a post for this time")}
              class="group flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-ring"
              onClick={() => setParams({ dashboard: "new-post", date: dayKeyAt(at), time: clockAt(at), view: undefined, back: undefined })}
            >
              <span class={cx("size-1.5 shrink-0 rounded-full", index() === 0 ? "bg-(--plane-accent-primary)" : "bg-(--plane-border-strong-1)")} />
              <span class="min-w-0 flex-1 truncate text-foreground">{DAY_DATE().format(dateFromKey(dayKeyAt(at)))}</span>
              <span class="shrink-0 tabular-nums text-muted-foreground group-hover:hidden">{clockAt(at)}</span>
              <Icon name="plus-add-small" class="hidden size-5 shrink-0 text-muted-foreground group-hover:block" />
            </button>
          )}
        </For>
      </div>
    </section>
  );
}

export function DashboardQueueView() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  useQueueSlots();

  const back = () => (typeof params.back === "string" ? QUEUE_RETURN_LABELS[params.back as DashboardView] : undefined);
  const listed = () => isPhone() || params.view === "list";

  // Re-read each minute, so a slot that has passed moves on to its next date.
  const [now, setNow] = createSignal(Date.now());
  const ticker = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(ticker));

  const open = createMemo(() => {
    now();
    return nextQueueTimes(Infinity);
  });
  const firstOpen = createMemo(() => firstOpenBySlot(open()));
  const today = () => zonedParts(now()).weekday;
  const onDay = (weekday: number) => queueSlots().filter((slot) => slot.weekday === weekday);
  const slotProps = (slot: QueueSlot, name: string): SlotProps => ({
    slot,
    dayName: t(name),
    get at() {
      return firstOpen().get(slot.id);
    },
    get next() {
      return !!this.at && this.at.getTime() === open()[0]?.getTime();
    },
  });

  const clear = () => {
    const userId = auth.ownerId();
    if (userId) toast(t("Times cleared"), { action: { label: t("Undo"), onClick: clearQueueSlots(userId) } });
  };

  return (
    <div class="@container flex min-h-0 flex-1 flex-col">
      <DashboardPageHeader>
        <Show when={queueSlots().length}>
          <PlaneButton variant="ghost" size="lg" aria-label={t("Clear all")} class={cx("max-lg:px-1", back() && "max-lg:hidden")} onClick={clear}>
            <Icon name="trash" class="size-5 lg:hidden" />
            <span class="max-lg:hidden">{t("Clear all")}</span>
          </PlaneButton>
        </Show>
        <AddTimes class="@4xl:hidden" />
        <Show when={back()}>
          {(label) => (
            <PlaneButton
              variant="secondary"
              size="lg"
              aria-label={t("Back to {label}", { label: t(label()) })}
              class="min-w-0 shrink max-lg:px-1"
              onClick={() => setParams({ dashboard: params.back as string, back: undefined, view: undefined })}
            >
              <PlaneIcon name="chevron-left" class="size-5 lg:hidden" />
              <span class="truncate max-lg:hidden">{t("Back to {label}", { label: t(label()) })}</span>
            </PlaneButton>
          )}
        </Show>
        <div class="contents max-md:hidden">
          <PageToggle plain label={t("Auto-schedule view")} options={VIEWS} value={listed() ? "list" : "week"} onChange={(view) => setParams({ view: view === "list" ? "list" : undefined }, { replace: true })} />
        </div>
      </DashboardPageHeader>

      <div class="flex min-h-0 flex-1 gap-2 px-2 pb-2">
        <aside class="hidden w-[300px] shrink-0 flex-col gap-2 @4xl:flex">
          <section class={cx(formPanel, "flex shrink-0 flex-col")}>
            <h2 class="flex h-10 items-center px-3 text-sm font-semibold text-foreground">{t("When do you want to post?")}</h2>
            <div class="px-3 pb-3">
              <AddForm />
            </div>
          </section>
          <NextTimes times={open()} />
        </aside>

        <Show when={listed()} fallback={<QueueWeek today={today()} onDay={onDay} slotProps={slotProps} />}>
          <section class={cx(formPanel, "min-h-0 min-w-0 flex-1 overflow-y-auto [--plane-surface-1:var(--plane-layer-1)]")}>
            <Show
              when={queueSlots().length}
              fallback={
                <div class="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
                  <SquirrelAsleep width={72} class="text-(--plane-text-tertiary) opacity-70" />
                  <span class="text-sm text-(--plane-text-tertiary) @max-4xl:hidden">{t("No times yet")}</span>
                  <h2 class="text-sm font-semibold text-foreground @4xl:hidden">{t("When do you want to post?")}</h2>
                  <div class="w-full max-w-80 @4xl:hidden">
                    <AddForm />
                  </div>
                </div>
              }
            >
              <div class="flex flex-col px-1 pb-3">
                <For each={QUEUE_WEEKDAYS}>
                  {(day) => (
                    <Show when={onDay(day.weekday).length}>
                      <section class="flex flex-col">
                        <SectionHeader id={day.name} label={t(day.name)} />
                        <For each={onDay(day.weekday)}>{(slot) => <SlotRow {...slotProps(slot, day.name)} />}</For>
                      </section>
                    </Show>
                  )}
                </For>
              </div>
            </Show>
          </section>
        </Show>
      </div>
    </div>
  );
}
