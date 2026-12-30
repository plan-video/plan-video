/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { clock, mergeHeard } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { findSaid, indexSaid, type SaidAt } from "@/lib/stream-said";

import type { Heard } from "@/lib/stream-clips";
import type { StreamTrack } from "@/lib/stream-track";

/** Typing settles this long before the rest of the stream is listened to. */
const SETTLED_MS = 700;
/** Less of the stream than this left unheard, in seconds, isn't worth listening to: a silence, or a part that failed. */
const LEAST_LEFT = 20;

const heardSeconds = (heard: Heard) => heard.spans.reduce((sum, [from, to]) => sum + to - from, 0);
const MOST_TALL = 360;
/** With less than this under the box, the results open over it. */
const LEAST_ROOM = 140;
/** Its own gap and the page's edge. */
const PAGE_EDGE = 24;

/** Finds where words are said in the stream. The first search has the parts the scan skipped listened to as well. */
export function StreamSearch(props: { seconds: number; heard: Heard; track: StreamTrack; disabled: boolean; onFound(at: number[]): void; onGo(at: number): void }) {
  let box!: HTMLDivElement;
  let input!: HTMLInputElement;
  let list: HTMLUListElement | undefined;
  const [typed, setTyped] = createSignal("");
  const [open, setOpen] = createSignal(false);
  const [at, setAt] = createSignal(-1);
  const looking = createMemo(() => typed().trim().length >= 2);

  const all = createMemo(() => (props.track.words() ? mergeHeard(props.heard, props.track.words()!) : props.heard));
  const index = createMemo(() => (looking() ? indexSaid(all().words) : null));
  const found = createMemo(() => (index() ? findSaid(index()!, typed()) : { matches: [] as SaidAt[], total: 0 }));
  createEffect(() => props.onFound(found().matches.map((match) => match.start)));
  onCleanup(() => props.onFound([]));
  createEffect(on(typed, () => setAt(-1), { defer: true }));

  const left = () => props.seconds - heardSeconds(all());
  const hearRest = () => !props.disabled && left() > LEAST_LEFT && props.track.hearRest(props.heard, props.seconds);
  createEffect(
    on([typed, looking], ([, ready]) => {
      if (!ready || props.track.hearFailed()) return;
      const timer = setTimeout(hearRest, SETTLED_MS);
      onCleanup(() => clearTimeout(timer));
    }),
  );

  const go = (index: number) => {
    const match = found().matches[index];
    if (!match) return;
    setAt(index);
    list?.children[index]?.scrollIntoView({ block: "nearest" });
    props.onGo(match.start);
  };
  const away = (event: PointerEvent) => !box.contains(event.target as Node) && setOpen(false);
  document.addEventListener("pointerdown", away, true);
  onCleanup(() => document.removeEventListener("pointerdown", away, true));

  /** The height left under the box; on a phone, over its keyboard. */
  const room = createMemo(() => {
    typed();
    return open() ? (window.visualViewport?.height ?? window.innerHeight) - box.getBoundingClientRect().bottom - PAGE_EDGE : 0;
  });
  const above = () => room() < LEAST_ROOM;

  const listening = () => {
    const now = props.track.hearing();
    return now ? Math.min(99, Math.floor((now.heard / Math.max(1, now.of)) * 100)) : null;
  };

  return (
    <div ref={box} class="relative w-full min-w-0" title={props.disabled ? t("Search opens once your clips are found") : undefined}>
      <Icon name="search" class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-expanded={open() && looking()}
        aria-controls="stream-said"
        aria-label={t("Search what was said")}
        placeholder={t("Search what was said")}
        disabled={props.disabled}
        maxLength={100}
        autocomplete="off"
        spellcheck={false}
        value={typed()}
        class={cx("h-7 w-full rounded-md bg-foreground/6 pl-7.5 text-[11px] text-ellipsis text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:inset-ring-1 focus:inset-ring-ring enabled:hover:bg-foreground/8 disabled:opacity-60", typed() ? "pr-14" : "pr-2")}
        onInput={(event) => {
          setTyped(event.currentTarget.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") go(Math.min(found().matches.length - 1, at() + 1));
          else if (event.key === "ArrowUp") go(Math.max(0, at() - 1));
          else if (event.key === "Enter") go(at() < 0 ? 0 : (at() + (event.shiftKey ? -1 : 1) + found().matches.length) % Math.max(1, found().matches.length));
          else if (event.key === "Escape") {
            if (typed()) setTyped("");
            else input.blur();
          } else return;
          event.preventDefault();
        }}
      />
      <Show when={typed()}>
        <span class="absolute inset-y-0 right-1.5 flex items-center gap-1">
          <Show when={looking()}>
            <span class="text-[10px] text-muted-foreground tabular-nums" role="status">
              {found().total}
            </span>
          </Show>
          <button
            type="button"
            aria-label={t("Clear")}
            class="grid size-5 place-items-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-ring"
            onClick={() => {
              setTyped("");
              input.focus();
            }}
          >
            <Icon name="close-remove-small" class="size-4" />
          </button>
        </span>
      </Show>
      <Show when={open() && looking() && !props.disabled}>
        <div
          class={cx("absolute left-0 z-40 flex w-[min(40rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-(--plane-border-subtle) bg-popover shadow-lg", above() ? "bottom-full mb-1.5" : "top-full mt-1.5")}
          style={{ "max-height": `${above() ? MOST_TALL : Math.min(MOST_TALL, room())}px` }}
        >
          <Show when={found().matches.length}>
            <ul ref={list} id="stream-said" class="min-h-0 flex-1 overflow-y-auto p-1">
              <For each={found().matches}>
                {(match, index) => (
                  <li>
                    <button
                      type="button"
                      aria-current={at() === index() ? "true" : undefined}
                      class={cx("flex w-full items-baseline gap-3 rounded-md px-2 py-1.5 text-left text-[11px] outline-none focus-ring", at() === index() ? "bg-accent" : "hover:bg-accent/60")}
                      onClick={() => go(index())}
                    >
                      <span class="w-12 shrink-0 font-medium text-primary tabular-nums">{clock(match.start)}</span>
                      <span class="min-w-0 truncate text-muted-foreground">
                        {match.text.slice(0, match.from)}
                        <mark class="rounded-xs bg-primary/25 text-foreground">{match.text.slice(match.from, match.to)}</mark>
                        {match.text.slice(match.to)}
                      </span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={!found().matches.length && listening() === null && !props.track.hearFailed()}>
            <p class="px-3 py-2.5 text-[11px] text-muted-foreground">{t("No one says that in this stream.")}</p>
          </Show>
          <Show when={listening() !== null}>
            <p class={cx("flex items-center gap-2 px-3 py-2 text-[10px] text-muted-foreground tabular-nums", found().matches.length && "border-t border-(--plane-border-subtle)")}>
              <Icon name="spinner-loader" class="size-3.5 animate-spin" />
              {t("Listening to the rest of the stream, {percent}%. More can show up.", { percent: listening()! })}
            </p>
          </Show>
          <Show when={listening() === null && props.track.hearFailed()}>
            {(why) => (
              <p class={cx("flex items-center justify-between gap-3 px-3 py-2 text-[10px] text-muted-foreground", found().matches.length && "border-t border-(--plane-border-subtle)")}>
                {why()}
                <button type="button" class="shrink-0 rounded-sm font-medium text-foreground underline-offset-2 outline-none hover:underline focus-ring" onClick={hearRest}>
                  {t("Try again")}
                </button>
              </p>
            )}
          </Show>
        </div>
      </Show>
    </div>
  );
}
