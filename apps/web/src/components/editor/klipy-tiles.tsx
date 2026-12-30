/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";

import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { klipyPage, type KlipyItem, type KlipyKind } from "@/lib/klipy";

import { NearEnd } from "./near-end";

const TYPING_MS = 350;
const GAP = 6;
/** The narrowest a column gets. */
const COLUMN = { gifs: 104, memes: 104, stickers: 72 } satisfies Record<KlipyKind, number>;

/** What's popular, or what matches `search`, a page more each time the end comes near. */
export function KlipyTiles(props: { kind: KlipyKind; search: string; column?: number; onAdd(item: KlipyItem): Promise<void> }) {
  let list!: HTMLDivElement;
  const [width, setWidth] = createSignal(0);
  const [items, setItems] = createSignal<KlipyItem[]>([]);
  const [page, setPage] = createSignal(0);
  const [state, setState] = createSignal<"loading" | "more" | "end" | "failed">("loading");
  let asked = 0;

  const load = async (next: number) => {
    const { kind, search } = props;
    const ask = ++asked;
    setState("loading");
    try {
      const found = await klipyPage(kind, search, next);
      if (ask !== asked) return;
      const before = next === 1 ? [] : items();
      const seen = new Set(before.map((item) => item.slug));
      setItems([...before, ...found.items.filter((item) => !seen.has(item.slug))]);
      setPage(next);
      setState(found.more ? "more" : "end");
    } catch {
      if (ask === asked) setState("failed");
    }
  };

  createEffect(
    on([() => props.kind, () => props.search.trim()], ([kind, search], before) => {
      asked++;
      setState("loading");
      if (!before || kind !== before[0] || !search) {
        setItems([]);
        void load(1);
        return;
      }
      const timer = setTimeout(() => void load(1), TYPING_MS);
      onCleanup(() => clearTimeout(timer));
    }),
  );
  onCleanup(() => asked++);

  onMount(() => {
    const observer = new ResizeObserver(() => setWidth(list.clientWidth));
    observer.observe(list);
    onCleanup(() => observer.disconnect());
  });

  const count = createMemo(() => Math.max(2, Math.floor((width() + GAP) / ((props.column ?? COLUMN[props.kind]) + GAP))));
  const columns = createMemo(() => {
    const made = Array.from({ length: count() }, () => ({ items: [] as KlipyItem[], height: 0 }));
    for (const item of items()) {
      const shortest = made.reduce((a, b) => (b.height < a.height ? b : a));
      shortest.items.push(item);
      shortest.height += item.height / item.width + 0.05;
    }
    return made.map((column) => column.items);
  });

  return (
    <div ref={list} aria-busy={state() === "loading"}>
      <div class="flex items-start gap-1.5 transition-opacity duration-150" classList={{ "opacity-50": state() === "loading" && page() > 0 && !!items().length }}>
        <For each={Array.from({ length: count() }, (_, i) => i)}>
          {(column) => (
            <div class="flex min-w-0 flex-1 flex-col gap-1.5">
              <For each={columns()[column]}>{(item) => <MovingTile item={{ ...item, crossOrigin: "anonymous" }} onAdd={() => props.onAdd(item)} />}</For>
              <Show when={state() === "loading" && !items().length}>
                <For each={[1, 1.4, 0.8, 1.2]}>{(_, i) => <div class="rounded-md bg-accent" style={{ "aspect-ratio": String([1, 1.4, 0.8, 1.2][(i() + column) % 4]) }} />}</For>
              </Show>
            </div>
          )}
        </For>
      </div>
      <Show when={state() === "more" && page()} keyed>
        {(at) => <NearEnd onReach={() => void load(at + 1)} />}
      </Show>
      <Show when={state() === "end" && !items().length}>
        <p class="py-8 text-center text-muted-foreground">{t("Nothing matches that.")}</p>
      </Show>
      <Show when={state() === "failed"}>
        <div class="flex flex-col items-center gap-2 py-8 text-muted-foreground">
          <p>{t("These couldn't be loaded.")}</p>
          <Button variant="secondary" size="small" class="text-xs" onClick={() => void load(items().length ? page() + 1 : 1)}>
            {t("Try again")}
          </Button>
        </div>
      </Show>
    </div>
  );
}

/** Still until it's pointed at, so a page of them doesn't keep repainting. */
export function MovingTile(props: { item: Pick<KlipyItem, "kind" | "title" | "width" | "height" | "still" | "moving"> & { crossOrigin?: "anonymous" }; onAdd(): Promise<void> }) {
  const [ready, setReady] = createSignal(false);
  const [playing, setPlaying] = createSignal(false);
  const [moving, setMoving] = createSignal(false);
  const [adding, setAdding] = createSignal(false);
  const sticker = () => props.item.kind === "stickers";
  const play = (on: boolean) => {
    if (!on) setMoving(false);
    setPlaying(on);
  };
  const add = async () => {
    if (adding()) return;
    setAdding(true);
    try {
      await props.onAdd();
    } finally {
      setAdding(false);
    }
  };

  return (
    <button
      type="button"
      aria-label={props.item.title}
      title={props.item.title}
      aria-busy={adding()}
      class="relative block w-full overflow-hidden rounded-md outline-none transition-[background-color,opacity] focus-ring"
      classList={{ "bg-accent": !sticker(), "hover:bg-secondary": sticker(), "opacity-50": adding() }}
      style={{ "aspect-ratio": `${props.item.width} / ${props.item.height}` }}
      onPointerEnter={() => play(true)}
      onPointerLeave={() => play(false)}
      onFocus={(event) => event.currentTarget.matches(":focus-visible") && play(true)}
      onBlur={() => play(false)}
      onClick={() => void add()}
    >
      <img
        crossOrigin={props.item.crossOrigin}
        src={props.item.still}
        alt=""
        decoding="async"
        draggable={false}
        class="absolute inset-0 size-full object-contain transition-opacity duration-200 motion-reduce:transition-none"
        classList={{ "p-1": sticker(), "opacity-0": !ready() || (sticker() && moving()) }}
        onLoad={() => setReady(true)}
      />
      <Show when={playing() && props.item.moving}>
        {(src) => <img crossOrigin={props.item.crossOrigin} src={src()} alt="" draggable={false} class="absolute inset-0 size-full object-contain" classList={{ "p-1": sticker(), "opacity-0": !moving() }} onLoad={() => setMoving(true)} />}
      </Show>
    </button>
  );
}
