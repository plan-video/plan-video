/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A file's video over its picture, at the moment the pointer is on: its left edge is the start, its right edge the end.

import { Show, createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { getAssetFile } from "@plan.video/runtime";

import { cx } from "@/lib/cva";

import type { VideoAsset } from "@plan.video/assets";

/** So sweeping across the panel doesn't open every file on the way. */
const REST_MS = 80;

export function VideoSkim(props: { asset: VideoAsset; share: number }) {
  const [url, setUrl] = createSignal<string>();
  const [shown, setShown] = createSignal(false);
  let video: HTMLVideoElement | undefined;
  let gone = false;

  onMount(() => {
    const rest = setTimeout(() => {
      getAssetFile(props.asset).then(
        (file) => !gone && setUrl(URL.createObjectURL(file)),
        () => {},
      );
    }, REST_MS);
    onCleanup(() => {
      gone = true;
      clearTimeout(rest);
      video?.removeAttribute("src");
      video?.load();
      const made = url();
      if (made) URL.revokeObjectURL(made);
    });
  });

  /** One seek at a time: asked for faster than it can draw, a video shows nothing until the pointer stops. */
  const follow = () => {
    if (!video || video.seeking || !Number.isFinite(video.duration)) return;
    const at = Math.min(props.share * video.duration, video.duration - 0.05);
    if (Math.abs(video.currentTime - at) > 0.04) video.currentTime = Math.max(0, at);
  };
  createEffect(() => {
    void props.share;
    follow();
  });

  return (
    <>
      <Show when={url()}>
        {(src) => (
          <video
            ref={video}
            src={src()}
            muted
            playsinline
            preload="auto"
            aria-hidden="true"
            class={cx("pointer-events-none absolute inset-0 size-full", props.asset.height > props.asset.width ? "object-contain" : "object-cover", !shown() && "opacity-0")}
            onLoadedMetadata={follow}
            onSeeked={() => {
              setShown(true);
              follow();
            }}
          />
        )}
      </Show>
      <Show when={shown()}>
        <span class="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-0.75 bg-black/50" aria-hidden="true">
          <span class="block h-full bg-white" style={{ width: `${props.share * 100}%` }} />
        </span>
      </Show>
    </>
  );
}
