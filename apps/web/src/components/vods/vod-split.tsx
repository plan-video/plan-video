/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Index, Show, createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { clockOf, lengthOf, playsGames, type VodRange } from "@/lib/vod-studio";

import { PickRow, SwitchRow } from "./vod-card";
import { isReady, type Desk } from "./vod-desk";

const SPLITS = [
  { value: "whole" as const, label: msg("Whole") },
  { value: "category" as const, label: msg("By category") },
  { value: "hours" as const, label: msg("Every few hours") },
];
/** 0 is Custom: a length for each video. */
const HOURS = [1, 2, 3, 4, 6, 8, 12, 0] as const;
const LENGTHS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600, 720].map((minutes) => minutes * 60);
const MOST_LENGTHS = 20;
const LINE = "flex h-7 items-center gap-2 text-[11px]";
const STEP = "grid h-full w-6 place-items-center rounded-md text-[13px] text-muted-foreground outline-none hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";

/** The videos a split makes, drawn along the stream. */
function SplitBar(props: { seconds: number; ranges: VodRange[]; picked: boolean }) {
  return (
    <span aria-hidden="true" class="relative h-2 w-16 shrink-0">
      <For each={props.ranges}>
        {(range) => (
          <span
            class={cx("absolute inset-y-0 min-w-0.5 rounded-xs", props.picked ? "bg-primary" : "bg-foreground/20")}
            style={{ left: `${(range.start / Math.max(1, props.seconds)) * 100}%`, width: `calc(${((range.end - range.start) / Math.max(1, props.seconds)) * 100}% - 1.5px)` }}
          />
        )}
      </For>
    </span>
  );
}

/** How the stream becomes videos, in the place its videos take once they're made. */
export function SplitForm(props: { desk: Desk }) {
  const desk = props.desk;
  const [listen, setListen] = createSignal(false);
  const replaced = () => desk.saved().filter(isReady).length;
  const videos = (count: number) => t("{count, plural, one {# video} other {# videos}}", { count });
  const step = (index: number, by: number) => {
    const now = desk.lengths()[index]!;
    const at = LENGTHS.findIndex((one) => one >= now);
    const next = LENGTHS[Math.max(0, Math.min(LENGTHS.length - 1, (at < 0 ? LENGTHS.length - 1 : at) + by))]!;
    desk.setLengths(desk.lengths().map((one, place) => (place === index ? next : one)));
  };
  const rest = () => desk.draftsFor("hours").slice(desk.lengths().length);

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <h2 class="flex h-9.5 shrink-0 items-center px-3 text-[11px] font-semibold text-foreground">{desk.again() ? t("Split again") : t("Split this stream")}</h2>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2">
        <div role="radiogroup" aria-label={t("Split this stream")} class="flex flex-col gap-0.5 px-1.5">
          <For each={SPLITS}>
            {(option) => {
              const picked = () => desk.kind() === option.value;
              const ranges = () => desk.willMake(option.value);
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={picked()}
                  // Every stretch it would make is taken by a video already on its way.
                  disabled={!ranges().length}
                  class={cx("flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[11px] outline-none transition-colors focus-ring disabled:opacity-50", picked() ? "bg-accent" : "enabled:hover:bg-accent/60")}
                  onClick={() => desk.setKind(option.value)}
                >
                  <span class={cx("size-3.5 shrink-0 rounded-full", picked() ? "border-4 border-primary bg-white" : "border-[1.5px] border-(--plane-text-placeholder)")} />
                  <span class="min-w-0 flex-1 truncate font-medium text-foreground">{t(option.label)}</span>
                  <span class="shrink-0 text-muted-foreground tabular-nums">{videos(ranges().length)}</span>
                  <SplitBar seconds={desk.seconds()} ranges={ranges()} picked={picked()} />
                </button>
              );
            }}
          </For>
        </div>

        <Show when={desk.kind() === "hours" || desk.waitingEnds() !== null}>
          <div class="mt-2 flex flex-col gap-1 border-t border-(--plane-border-subtle) px-3 pt-2">
            <Show when={desk.kind() === "hours"}>
              <PickRow
                label={t("Length")}
                options={HOURS}
                value={(desk.custom() ? 0 : desk.hours()) as (typeof HOURS)[number]}
                name={(count) => (count ? t("{count, plural, one {# hour} other {# hours}}", { count }) : t("Custom"))}
                onChange={(count) => {
                  desk.setCustom(count === 0);
                  if (count) desk.setHours(count);
                }}
              />
              <Show when={desk.custom()}>
                <ol class="flex flex-col gap-1 pt-1">
                  <Index each={desk.lengths()}>
                    {(length, index) => {
                      const range = () => desk.draftsFor("hours")[index];
                      return (
                        <li class={cx(LINE, "group", !range() && "opacity-50")}>
                          <span class="shrink-0 text-foreground">{t("Part {n}", { n: index + 1 })}</span>
                          <span class="min-w-0 flex-1 truncate text-[10px] text-muted-foreground tabular-nums">{range() ? clockOf(range()!.start) : "–"}</span>
                          <button
                            type="button"
                            class="grid size-5 shrink-0 place-items-center rounded text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:text-foreground focus-ring focus-visible:opacity-100 disabled:invisible pointer-coarse:opacity-100"
                            aria-label={t("Remove {name}", { name: t("Part {n}", { n: index + 1 }) })}
                            title={t("Remove")}
                            disabled={desk.lengths().length === 1}
                            onClick={() => desk.setLengths(desk.lengths().filter((_, place) => place !== index))}
                          >
                            <Icon name="close-remove-small" class="size-3.5" />
                          </button>
                          <span role="group" aria-label={t("Part {n}", { n: index + 1 })} class="flex h-7 shrink-0 items-center rounded-md bg-foreground/6">
                            <button type="button" class={STEP} aria-label={t("Shorter")} disabled={length() <= LENGTHS[0]!} onClick={() => step(index, -1)}>
                              −
                            </button>
                            <span class="min-w-11 text-center font-medium text-foreground tabular-nums">{lengthOf(length())}</span>
                            <button type="button" class={STEP} aria-label={t("Longer")} disabled={length() >= LENGTHS.at(-1)!} onClick={() => step(index, 1)}>
                              +
                            </button>
                          </span>
                        </li>
                      );
                    }}
                  </Index>
                  <For each={rest()}>
                    {(range) => (
                      <li class={cx(LINE, "text-muted-foreground")}>
                        <span class="min-w-0 flex-1 truncate">{t("The rest of the stream")}</span>
                        <span class="shrink-0 tabular-nums">{lengthOf(range.end - range.start)}</span>
                      </li>
                    )}
                  </For>
                </ol>
                <Button variant="ghost" class="h-7 gap-1.5 self-start px-2 text-[11px]!" disabled={!rest().length || desk.lengths().length >= MOST_LENGTHS} onClick={() => desk.setLengths([...desk.lengths(), 3600])}>
                  <Icon name="plus-add-small" class="size-3.5" />
                  {t("Add a part")}
                </Button>
              </Show>
            </Show>
            <Show when={desk.waitingEnds()}>
              {(from) => (
                <SwitchRow
                  label={t("Cut the waiting screen")}
                  hint={t("You start talking at {at}, so the first video starts there.", { at: clockOf(from()) })}
                  checked={desk.cutsWaiting()}
                  disabled={desk.busy()}
                  onChange={(on) => desk.setWaiting(on ? "cut" : "keep")}
                />
              )}
            </Show>
          </div>
        </Show>

        <Show when={!desk.heard()}>
          <div class="mt-2 border-t border-(--plane-border-subtle) px-3 pt-2">
            <SwitchRow label={playsGames(desk.chapters()) ? t("Find moments and games too") : t("Find moments too")} checked={listen()} onChange={setListen} />
            <p class="mt-0.5 pr-10 text-[10px] leading-4 text-pretty text-muted-foreground">{t("Listens to the stream for the parts worth a video of their own. Counts as one of this month's streams.")}</p>
          </div>
        </Show>
      </div>
      {/* With no videos left, this is where dismissed ones come back from. */}
      <Show when={!desk.saved().length && desk.dismissed().length}>
        <div class="flex shrink-0 items-center gap-2 border-t border-(--plane-border-subtle) py-1.5 pr-2 pl-3 text-[11px] text-muted-foreground">
          <span class="min-w-0 flex-1 truncate">{t("Dismissed ({count})", { count: desk.dismissed().length })}</span>
          <Button variant="ghost" class="h-7 px-2 text-[11px]!" disabled={desk.busy()} onClick={() => void desk.bringBack(desk.dismissed())}>
            {t("Bring back")}
          </Button>
        </div>
      </Show>
      <div class="flex shrink-0 flex-col gap-2 border-t border-(--plane-border-subtle) p-2">
        <Show when={replaced()}>{(count) => <p class="px-1 text-[10px] leading-4 text-pretty text-muted-foreground">{t("{count, plural, one {Replaces the video you haven't sent.} other {Replaces the # videos you haven't sent.}}", { count: count() })}</p>}</Show>
        <div class="flex gap-1.5">
          <Show when={desk.again()}>
            <Button variant="secondary" class="h-7 px-3 text-[11px]! pointer-coarse:h-9" disabled={desk.busy()} onClick={() => desk.setAgain(false)}>
              {t("Cancel")}
            </Button>
          </Show>
          <Button class="h-7 min-w-0 flex-1 px-2 text-[11px]! pointer-coarse:h-9" disabled={desk.busy() || !desk.drafts().length} onClick={() => void desk.make(listen())}>
            {desk.drafts().length ? t("Make {count, plural, one {# video} other {# videos}}", { count: desk.drafts().length }) : t("Make videos")}
          </Button>
        </div>
      </div>
    </div>
  );
}
