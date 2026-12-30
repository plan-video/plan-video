/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal } from "solid-js";

import { PageToggle } from "@/components/dashboard/page-toggle";
import { CardAction } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { videoOf } from "@/lib/clip-chat";
import { clipLength } from "@/lib/clip-cuts";
import { clock, pictureMoment, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { isUploads } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { shortTitle } from "@/lib/stream-clips";

import { ScoreBadge } from "./score-badge";
import { Still, StoryboardThumb } from "./storyboard-thumb";

const KEY = "plan.video.clip-picker-min";
const STEPS = ["0", "50", "65", "80"] as const;
type Step = (typeof STEPS)[number];

function readMin(): Step {
  try {
    const saved = localStorage.getItem(KEY);
    return STEPS.find((step) => step === saved) ?? "65";
  } catch {
    return "65";
  }
}

const [min, setMinStep] = createSignal<Step>(readMin());
const setMin = (step: Step) => {
  setMinStep(step);
  try {
    localStorage.setItem(KEY, step);
  } catch {
    // Without storage the choice lasts until the page closes.
  }
};

/** Good enough to show at the Virality the picker is set to. A clip without a score, such as an upload, always is. */
export const goodEnough = (clip: Pick<ClipEdit, "score">) => clip.score === null || clip.score >= Number(min());

/** Every stream's clips, best first, to pick one of. */
export function ClipPicker(props: {
  open: boolean;
  title: string;
  /** What picking one does, shown on a clip as it's pointed at. */
  action: string;
  streams: ClipStream[];
  onClose(): void;
  onPick(clip: ClipEdit, stream: ClipStream): void;
}) {
  const all = createMemo(() =>
    props.streams
      .flatMap((stream) => stream.clips.filter((clip) => !clip.hidden).map((clip) => ({ stream, clip })))
      .sort((a, b) => (b.clip.score ?? -1) - (a.clip.score ?? -1)),
  );
  const shown = createMemo(() => all().filter(({ clip }) => goodEnough(clip)));
  const hidden = () => all().length - shown().length;
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent
          // Focusing a button on open draws its ring, since nothing has been clicked yet.
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          class="flex max-h-[min(860px,calc(100dvh-2rem))] w-[min(1080px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 outline-none sm:max-w-none"
        >
          <div class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-3 pt-2.5 pr-13 pb-3 pl-5 max-sm:px-4">
            <DialogTitle class="flex min-w-0 flex-1 items-baseline gap-2 text-[20px] leading-7 font-medium tracking-[-0.025em] max-sm:pr-8">
              {props.title}
              <Show when={shown().length}>
                <span class="text-[13px] font-normal tracking-normal text-muted-foreground tabular-nums">{shown().length}</span>
              </Show>
            </DialogTitle>
            <div class="flex items-center gap-2.5 max-sm:w-full">
              <span class="text-xs text-(--plane-text-secondary)">{t("Virality")}</span>
              <div class="w-48 max-sm:flex-1">
                <PageToggle
                  label={t("Virality")}
                  even
                  options={[
                    { value: "0", label: "All" },
                    { value: "50", label: "50+" },
                    { value: "65", label: "65+" },
                    { value: "80", label: "80+" },
                  ]}
                  value={min()}
                  onChange={setMin}
                />
              </div>
            </div>
          </div>
          <div class="min-h-0 overflow-y-auto pr-2.5 pb-5 pl-5 [scrollbar-gutter:stable] max-sm:px-4 max-sm:pb-4 max-sm:[&::-webkit-scrollbar]:hidden max-sm:[scrollbar-gutter:auto]">
            <Show
              when={shown().length}
              fallback={
                <div class="flex flex-col items-center gap-3 pt-16 pb-20 text-center">
                  <p class="text-sm text-(--plane-text-secondary)">{t("No clips at {score} or over yet.", { score: min() })}</p>
                  <Button variant="secondary" class="h-8 px-3" onClick={() => setMin("0")}>
                    {t("Show all")}
                  </Button>
                </div>
              }
            >
              <ul class="grid grid-cols-3 gap-3 max-lg:grid-cols-2 max-sm:grid-cols-1">
                <For each={shown()}>{({ stream, clip }) => <PickCard clip={clip} stream={stream} action={props.action} onPick={() => props.onPick(clip, stream)} />}</For>
              </ul>
              <Show when={hidden()}>
                <div class="flex justify-center pt-4">
                  <Button variant="secondary" class="h-8 px-3 text-xs!" onClick={() => setMin("0")}>
                    {t("{count, plural, one {Show # more under {score}} other {Show # more under {score}}}", { count: hidden(), score: min() })}
                  </Button>
                </div>
              </Show>
            </Show>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function PickCard(props: { clip: ClipEdit; stream: ClipStream; action: string; onPick(): void }) {
  const video = () => videoOf(props.stream, props.clip);
  const moment = () => pictureMoment(props.clip);
  const from = () => (isUploads(props.stream.video.id) ? t("Projects") : shortTitle(video().title, video().channel) || video().channel);
  return (
    <li class="min-w-0">
      <button type="button" class="group relative block aspect-video w-full overflow-hidden rounded-xl bg-black text-left text-[#fff] outline-none" onClick={() => props.onPick()}>
        <StoryboardThumb board={props.clip.thumb ? null : video().storyboard} seconds={moment()} still={props.clip.thumb} class="absolute inset-0 size-full rounded-none" />
        {/* As on Clip Studio's cards: a viewer's clip has a sharp picture of its own. */}
        <Show when={!isUploads(props.stream.video.id) && (!props.clip.thumb || props.clip.thumb.startsWith("data:"))}>
          <Still vod={video().id} seconds={moment()} />
        </Show>
        <span class="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-linear-to-t from-[#000]/90 via-[#000]/50 to-transparent" />
        <CardAction label={props.action} />
        <span class="pointer-events-none absolute inset-x-0 bottom-0 px-3.5 pb-3">
          <span class="line-clamp-2 text-[14px] leading-[1.3] font-medium">{props.clip.title || t("Untitled clip")}</span>
          <span class="mt-0.5 flex items-baseline gap-3 text-[12px] leading-4">
            <span class="min-w-0 flex-1 truncate text-[#fff]/75">{from()}</span>
            <span class="shrink-0 font-medium tabular-nums">{clock(clipLength(props.clip))}</span>
          </span>
        </span>
        <Show when={props.clip.score !== null}>
          <ScoreBadge score={props.clip.score!} class="top-2.5 left-2.5" />
        </Show>
        <span class="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_1px_0_rgb(255_255_255/0.3),inset_0_0_0_1px_rgb(255_255_255/0.1)] group-focus-visible:shadow-[inset_0_0_0_2px_#fff]" />
      </button>
    </li>
  );
}
