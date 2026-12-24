/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { clockOf, endOn, findWords, startOn, type SaidAt } from "@/lib/vod-studio";

/** Typing settles this long before the words are looked up. */
const SETTLED_MS = 300;
const MOST_TALL = 360;
/** With less than this under the box, the results open over it. */
const LEAST_ROOM = 140;
/** Its own gap and the page's edge. */
const PAGE_EDGE = 24;
const PLACE = "h-6 shrink-0 rounded px-1.5 text-[10px] font-medium text-(--plane-text-secondary) outline-none hover:bg-foreground/10 hover:text-foreground focus-ring pointer-coarse:h-8";

/** Finds where words are said in a stream that's been heard, to play from there or to start or end the open video on them. */
export function VodSearch(props: {
  /** The heard stream; none until it has been listened to. */
  stream: string | null;
  /** A video is open that can start or end there. */
  places: boolean;
  onFound(at: number[]): void;
  onGo(at: number): void;
  onPlace(edge: "start" | "end", at: number): void;
}) {
  let box!: HTMLDivElement;
  let input!: HTMLInputElement;
  let list: HTMLUListElement | undefined;
  const [typed, setTyped] = createSignal("");
  const [open, setOpen] = createSignal(false);
  const [at, setAt] = createSignal(-1);
  const [found, setFound] = createSignal<{ matches: SaidAt[]; more: boolean } | null>(null);
  const [failed, setFailed] = createSignal(false);
  const wanted = createMemo(() => typed().replace(/\s+/g, " ").trim());
  const looking = () => wanted().length >= 2 && !!props.stream;
  const matches = () => found()?.matches ?? [];

  createEffect(
    on([wanted, () => props.stream] as const, ([asked, stream]) => {
      setAt(-1);
      setFailed(false);
      if (asked.length < 2 || !stream) return void setFound(null);
      let gone = false;
      const timer = setTimeout(() => {
        findWords(stream, asked).then(
          (result) => !gone && setFound(result),
          () => !gone && (setFound(null), setFailed(true)),
        );
      }, SETTLED_MS);
      onCleanup(() => {
        gone = true;
        clearTimeout(timer);
      });
    }),
  );
  createEffect(() => props.onFound(matches().map((match) => match.start)));
  onCleanup(() => props.onFound([]));

  const go = (index: number) => {
    const match = matches()[index];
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

  return (
    <div ref={box} class="relative w-full max-w-92 min-w-0">
      <Icon name="search" class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-expanded={open() && looking()}
        aria-controls="vod-said"
        aria-label={t("Search what was said")}
        placeholder={props.stream ? t("Search what was said") : t("Search opens once the stream is heard")}
        title={props.stream ? undefined : t("Find moments has plan.video listen to the stream.")}
        disabled={!props.stream}
        maxLength={200}
        autocomplete="off"
        spellcheck={false}
        value={typed()}
        class={cx("h-7 w-full rounded-md bg-foreground/6 pl-7.5 text-[11px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:inset-ring-1 focus:inset-ring-ring enabled:hover:bg-foreground/8 disabled:opacity-60", typed() ? "pr-14" : "pr-2")}
        onInput={(event) => {
          setTyped(event.currentTarget.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          const count = matches().length;
          if (event.key === "ArrowDown") go(Math.min(count - 1, at() + 1));
          else if (event.key === "ArrowUp") go(Math.max(0, at() - 1));
          else if (event.key === "Enter") go(at() < 0 ? 0 : (at() + (event.shiftKey ? -1 : 1) + count) % Math.max(1, count));
          else if (event.key === "Escape") {
            if (typed()) setTyped("");
            else input.blur();
          } else return;
          event.preventDefault();
        }}
      />
      <Show when={typed()}>
        <span class="absolute inset-y-0 right-1.5 flex items-center gap-1">
          <Show when={looking() && found()}>
            <span class="text-[10px] text-muted-foreground tabular-nums" role="status">
              {matches().length}
              {found()!.more ? "+" : ""}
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
      <Show when={open() && looking() && (found() || failed())}>
        <div
          class={cx("absolute left-0 z-40 flex w-[min(40rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-(--plane-border-subtle) bg-popover shadow-lg", above() ? "bottom-full mb-1.5" : "top-full mt-1.5")}
          style={{ "max-height": `${above() ? MOST_TALL : Math.min(MOST_TALL, room())}px` }}
        >
          <Show
            when={matches().length}
            fallback={<p class="px-3 py-2.5 text-[11px] text-muted-foreground">{failed() ? t("The words couldn't be looked up. Try again in a moment.") : t("No one says that in this stream.")}</p>}
          >
            <ul ref={list} id="vod-said" class="min-h-0 flex-1 overflow-y-auto p-1">
              <For each={matches()}>
                {(match, index) => (
                  <li class={cx("group/said flex items-center gap-1 rounded-md pr-1", at() === index() ? "bg-accent" : "hover:bg-accent/60")}>
                    <button type="button" aria-current={at() === index() ? "true" : undefined} class="flex min-w-0 flex-1 items-baseline gap-3 rounded-md px-2 py-1.5 text-left text-[11px] outline-none focus-ring" onClick={() => go(index())}>
                      <span class="w-12 shrink-0 font-medium text-primary tabular-nums">{clockOf(match.start)}</span>
                      <span class="min-w-0 truncate text-muted-foreground">
                        {match.before} <mark class="rounded-xs bg-primary/25 text-foreground">{match.said}</mark> {match.after}
                      </span>
                    </button>
                    <Show when={props.places}>
                      <button type="button" class={PLACE} title={t("Start the video here")} onClick={() => props.onPlace("start", startOn(match))}>
                        {t("Start")}
                      </button>
                      <button type="button" class={PLACE} title={t("End the video here")} onClick={() => props.onPlace("end", endOn(match))}>
                        {t("End")}
                      </button>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
            <Show when={found()?.more}>
              <p class="border-t border-(--plane-border-subtle) px-3 py-2 text-[10px] text-muted-foreground">{t("Showing the first {count}. Add a word to narrow it down.", { count: matches().length })}</p>
            </Show>
          </Show>
        </div>
      </Show>
    </div>
  );
}
