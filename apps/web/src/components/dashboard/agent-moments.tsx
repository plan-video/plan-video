/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Pause from "lucide-solid/icons/pause";
import Play from "lucide-solid/icons/play";
import { For, Show, createResource, createSignal, type JSX } from "solid-js";

import { PlaneButton } from "@/components/dashboard/plane-button";
import { agentChat, sendToAgent, type MomentCard, type MomentList } from "@/lib/agent-chat";
import { t } from "@/lib/i18n";
import { clockOf } from "@/lib/vod-rules";
import { frameOf, lengthOf, playlistOf, playsStreams } from "@/lib/vod-studio";

/** One moment plays at a time, in every list of the chat. */
const [playing, setPlaying] = createSignal<string | null>(null);

/** The moments vod_moments found, under the answer that asked: each plays here, or becomes a part. */
export function AgentMoments(props: { list: MomentList }) {
  return (
    <ul class="flex flex-col overflow-hidden rounded-xl border border-(--plane-border-subtle)" aria-label={t("Moments in {title}", { title: props.list.title })}>
      <For each={props.list.moments}>{(moment) => <Moment vod={props.list.vod} moment={moment} />}</For>
    </ul>
  );
}

function Moment(props: { vod: string; moment: MomentCard }) {
  const key = () => `${props.vod}:${props.moment.id}`;
  const open = () => playing() === key();
  const [frame] = createResource(
    () => ({ vod: props.vod, at: Math.round((props.moment.start + props.moment.end) / 2) }),
    ({ vod, at }) => frameOf(vod, at).catch(() => null),
  );
  const picture = (): JSX.Element => (
    <>
      <Show when={frame.state === "ready" && frame()}>{(url) => <img src={url()} alt="" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-cover" />}</Show>
      <span class="absolute inset-0 grid place-items-center">
        <span class="grid size-6 place-items-center rounded-full bg-black/55 text-white">
          <Show when={open()} fallback={<Play class="size-3 translate-x-px" fill="currentColor" aria-hidden="true" />}>
            <Pause class="size-3" fill="currentColor" aria-hidden="true" />
          </Show>
        </span>
      </span>
      <span class="absolute right-1 bottom-1 rounded bg-black/60 px-1 text-[10px] leading-4 font-medium text-white tabular-nums">{lengthOf(props.moment.end - props.moment.start)}</span>
    </>
  );
  const thumb = "relative h-[50px] w-[88px] shrink-0 overflow-hidden rounded-lg bg-(--plane-layer-3) outline-none focus-ring";

  return (
    <li class="border-t border-(--plane-border-subtle) first:border-t-0">
      <div class="flex items-center gap-3 p-2">
        {/* Where a stream can't play in the page, Twitch plays it from the moment's start. */}
        <Show
          when={playsStreams()}
          fallback={
            <a href={props.moment.watch} target="_blank" rel="noopener noreferrer" class={thumb} aria-label={t("Watch on Twitch")} title={t("Watch on Twitch")}>
              {picture()}
            </a>
          }
        >
          <button type="button" class={thumb} aria-label={open() ? t("Pause") : t("Play")} aria-expanded={open()} onClick={() => setPlaying(open() ? null : key())}>
            {picture()}
          </button>
        </Show>
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="truncate text-[13px] leading-5 font-medium text-(--plane-text-primary)">{props.moment.title}</span>
          <span class="text-xs leading-4 text-(--plane-text-tertiary) tabular-nums">
            {clockOf(props.moment.start)} – {clockOf(props.moment.end)}
          </span>
        </div>
        <PlaneButton
          variant="tertiary"
          size="lg"
          disabled={agentChat.busy}
          onClick={() => void sendToAgent(t("Make a part from “{title}”, {start} – {end}.", { title: props.moment.title, start: clockOf(props.moment.start), end: clockOf(props.moment.end) }))}
        >
          {t("Make a part")}
        </PlaneButton>
      </div>
      <Show when={open()}>
        <Player vod={props.vod} moment={props.moment} />
      </Show>
    </li>
  );
}

/** Plays the moment's stretch of the broadcast straight from Twitch, as VOD Studio does, and stops at its end. */
function Player(props: { vod: string; moment: MomentCard }) {
  const [url] = createResource(() => props.vod, playlistOf);
  const [now, setNow] = createSignal(props.moment.start);
  const [paused, setPaused] = createSignal(true);
  let video: HTMLVideoElement | undefined;
  const span = () => Math.max(1, props.moment.end - props.moment.start);
  const done = () => Math.min(1, Math.max(0, (now() - props.moment.start) / span()));

  const toggle = () => {
    if (!video) return;
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  };
  const seek = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (!video) return;
    const box = event.currentTarget.getBoundingClientRect();
    const at = props.moment.start + span() * Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    video.currentTime = at;
    setNow(at);
  };

  return (
    <div class="flex flex-col gap-2 px-2 pb-2">
      <div class="relative aspect-video overflow-hidden rounded-lg bg-black">
        <Show
          when={url.state === "ready" && url()}
          fallback={
            <Show when={url.error}>
              <p class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80">
                {url.error instanceof Error ? url.error.message : t("Twitch didn't answer. Try again in a moment.")}
              </p>
            </Show>
          }
        >
          {(src) => (
            <video
              ref={video}
              src={src()}
              autoplay
              playsinline
              preload="metadata"
              class="absolute inset-0 size-full cursor-pointer"
              onLoadedMetadata={() => {
                if (video) video.currentTime = props.moment.start;
              }}
              onPlay={() => setPaused(false)}
              onPause={() => setPaused(true)}
              onTimeUpdate={() => {
                if (!video) return;
                if (video.currentTime >= props.moment.end) {
                  video.pause();
                  video.currentTime = props.moment.start;
                }
                setNow(video.currentTime);
              }}
              onClick={toggle}
            />
          )}
        </Show>
      </div>
      <div class="flex items-center gap-2.5">
        <button
          type="button"
          class="grid size-6 shrink-0 place-items-center rounded-md text-(--plane-text-secondary) outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring disabled:opacity-40"
          aria-label={paused() ? t("Play") : t("Pause")}
          disabled={!url()}
          onClick={toggle}
        >
          <Show when={paused()} fallback={<Pause class="size-3.5" fill="currentColor" aria-hidden="true" />}>
            <Play class="size-3.5" fill="currentColor" aria-hidden="true" />
          </Show>
        </button>
        <div class="relative h-4 flex-1 cursor-pointer" role="presentation" onPointerDown={seek}>
          <span class="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-(--plane-layer-3)" />
          <span class="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full bg-(--plane-text-primary)" style={{ width: `${done() * 100}%` }} />
        </div>
        <span class="shrink-0 text-xs text-(--plane-text-tertiary) tabular-nums">
          {clockOf(now())} / {clockOf(props.moment.end)}
        </span>
      </div>
    </div>
  );
}
