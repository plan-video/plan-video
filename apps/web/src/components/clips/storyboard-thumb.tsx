/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createSignal, on, onCleanup, onMount } from "solid-js";

import { cx } from "@/lib/cva";
import { streamStill, type Storyboard } from "@/lib/stream-clips";

/** The storyboard frame nearest `seconds`, drawn from its sheet, or `still` when there's no storyboard; else a dark box. */
export function StoryboardThumb(props: { board: Storyboard | null | undefined; seconds: number; still?: string; class?: string }) {
  const style = () => {
    const board = props.board;
    if (!board) return props.still ? { "background-image": `url("${props.still}")`, "background-size": "cover", "background-position": "center" } : undefined;
    const perSheet = board.cols * board.rows;
    const index = Math.min(board.count - 1, Math.max(0, Math.round(props.seconds / board.interval)));
    const sheet = board.images[Math.floor(index / perSheet)];
    if (!sheet) return undefined;
    const within = index % perSheet;
    const col = within % board.cols;
    const row = Math.floor(within / board.cols);
    return {
      "background-image": `url("${sheet}")`,
      "background-size": `${board.cols * 100}% ${board.rows * 100}%`,
      "background-position": `${board.cols > 1 ? (col / (board.cols - 1)) * 100 : 0}% ${board.rows > 1 ? (row / (board.rows - 1)) * 100 : 0}%`,
    };
  };
  return <span class={cx("block aspect-video shrink-0 overflow-hidden rounded-md bg-(--plane-layer-2) bg-no-repeat", props.class)} style={style()} aria-hidden="true" />;
}

/** The stream's own picture at `seconds`, over the small one from its storyboard once it's there; fetched as the card comes into view. */
export function Still(props: { vod: string; seconds: number }) {
  let place!: HTMLSpanElement;
  const [seen, setSeen] = createSignal(false);
  const [url, setUrl] = createSignal<string>();
  onMount(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(place);
    onCleanup(() => observer.disconnect());
  });
  createEffect(
    on([seen, () => props.vod, () => props.seconds], ([seen, vod, seconds]) => {
      if (!seen) return;
      let gone = false;
      onCleanup(() => (gone = true));
      streamStill(vod, seconds).then(
        (still) => !gone && setUrl(still),
        () => {},
      );
    }),
  );
  return (
    <span ref={place} class="absolute inset-0">
      <Show when={url()}>{(src) => <img src={src()} alt="" class="size-full object-cover animate-in fade-in-0 motion-reduce:animate-none" />}</Show>
    </span>
  );
}
