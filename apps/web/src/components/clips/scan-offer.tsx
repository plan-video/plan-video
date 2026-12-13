/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import {
  For,
  Show,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";

import { track } from "@/lib/analytics";
import { startCheckout } from "@/lib/billing";
import {
  CARD_COLORS,
  CARD_DEEP,
  cardColor,
  type CardColor,
} from "@/lib/card-colors";
import { clipLength, toBroadcast } from "@/lib/clip-cuts";
import type { ClipEdit, ClipStream } from "@/lib/clip-studio";
import { styledLook } from "@/lib/clip-templates";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { dashboardRoute } from "@/hooks/use-project-route";
import { cx } from "@/lib/cva";
import { dashboardTheme } from "@/lib/dashboard-theme";
import { findStreamLook } from "@/lib/facecam-find";
import { intlLocale, t } from "@/lib/i18n";
import {
  PLANS,
  formatPrice,
  planPrice,
  TRIAL_CAPTION_HOURS,
  TRIAL_CLIP_SCANS,
} from "@/lib/plans";
import { fetchStretch, type StreamVideo } from "@/lib/stream-clips";

import {
  captionLook,
  drawClip,
  fontReady,
  hookLook,
  textLook,
} from "./clip-canvas";
import { TrialChoice, type TrialPick } from "@/components/trial-choice";

import { StoryboardThumb } from "./clip-list";
import { templateForNewClips } from "./clip-templates";

const FREE = PLANS.find((plan) => plan.id === "free")!;
const CREATOR = PLANS.find((plan) => plan.id === "creator")!;
const SEEN_KEY = "clips-offer-seen:";
const EASE_OUT = "cubic-bezier(0.2, 0, 0, 1)";
/** Seconds into a clip its card shows: the hook is up by then. */
const SHOWN_AT = 1;

/** Once per person on this device: the step comes after their free scan, not every stream after it. */
export function scanOfferSeen(userId: string) {
  try {
    return localStorage.getItem(SEEN_KEY + userId) === "1";
  } catch {
    return false;
  }
}

export function markScanOfferSeen(userId: string) {
  try {
    localStorage.setItem(SEEN_KEY + userId, "1");
  } catch {
    // Private windows can refuse storage; the choice still holds for now.
  }
}

/** After the free scan: what it found, then Free or Creator's trial as two equal choices. */
export function ScanOffer(props: {
  stream: ClipStream;
  trialDays: number;
  preview?: boolean;
  onFree(): void;
}) {
  const [opening, setOpening] = createSignal(false);
  const [pick, setPick] = createSignal<TrialPick>("trial");
  const best = [...props.stream.clips].sort(
    (a, b) => (b.score ?? -1) - (a.score ?? -1),
  )[0];
  const hours = (count: number) =>
    new Intl.NumberFormat(intlLocale(), {
      style: "unit",
      unit: "hour",
      unitDisplay: "long",
    }).format(count);

  const free = () => {
    if (!props.preview) track("clips_offer_chosen", { choice: "free" });
    props.onFree();
  };
  const navigate = useNavigate();
  const allPlans = () => {
    if (!props.preview) track("clips_offer_chosen", { choice: "plans" });
    props.onFree();
    navigate(dashboardRoute("billing"));
  };
  const checkout = async () => {
    const now = pick() === "now";
    if (props.preview) return props.onFree();
    track("clips_offer_chosen", { choice: now ? "now" : "trial" });
    setOpening(true);
    await startCheckout("creator", "monthly", undefined, "clips_offer", undefined, now);
    setOpening(false);
  };

  let heading!: HTMLDivElement;
  let clips: HTMLDivElement | undefined;
  let plans!: HTMLDivElement;
  // A quick draw is waited for, so the step arrives whole; a slow one shows the step with the clip still loading.
  const [shown, setShown] = createSignal(false);
  const show = () => {
    if (shown()) return;
    setShown(true);
    if (
      typeof heading.animate !== "function" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;
    [clips, heading, plans].forEach((element, index) =>
      element?.animate(
        [
          { opacity: 0, transform: "translateY(10px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 480,
          delay: 60 + index * 90,
          easing: EASE_OUT,
          fill: "backwards",
        },
      ),
    );
  };
  onMount(() => {
    if (!best) return show();
    const wait = setTimeout(show, 1000);
    onCleanup(() => clearTimeout(wait));
  });

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-10 max-lg:px-4 max-lg:py-6">
      <div
        classList={{ invisible: !shown() }}
        class="m-auto flex w-full max-w-[1000px] items-center gap-12 min-[1800px]:max-w-[1160px] max-lg:my-0 max-lg:max-w-[720px] max-lg:flex-col max-lg:gap-6">
        <Show when={best}>
          {(clip) => (
            <div
              ref={clips}
              class="w-[260px] shrink-0 max-lg:order-2 max-lg:w-[180px] max-lg:text-center max-md:w-[150px]"
            >
              <FoundClip
                clip={clip()}
                video={props.stream.video}
                onSettled={show}
              />
            </div>
          )}
        </Show>

        <div class="flex w-full min-w-0 flex-1 flex-col max-lg:contents">
          <div
            ref={heading}
            class="flex flex-col max-lg:order-1 max-lg:items-center max-lg:text-center"
          >
            <h2 class="text-[28px] leading-9 font-semibold tracking-[-0.02em] text-balance text-foreground max-md:text-2xl">
              {t("Your clips are ready")}
            </h2>
            <p class="mt-2 line-clamp-2 text-[15px] leading-[22px] text-pretty text-muted-foreground">
              {t("{count, plural, one {# clip} other {# clips}} from {title}", {
                count: props.stream.clips.length,
                title: props.stream.video.title,
              })}
            </p>
          </div>

          <div
            ref={plans}
            class="mt-6 flex w-full flex-col gap-3 max-lg:order-3 max-lg:mt-0"
          >
            {/* As Billing shows the plans, so the choice reads as the same thing. Rows are shared so the buttons and lists line up. */}
            <div class="grid gap-3 md:grid-cols-2">
              <Plan
                color="sky"
                name={t(FREE.name)}
                text={t(FREE.text)}
                price={formatPrice(0)}
                note={t("Free forever, no card needed")}
                heading={t("Includes:")}
                lines={[
                  t("Edit and post these clips"),
                  t("Every editing tool included"),
                  t("10 posts a month"),
                ]}
                label={t("Continue with Free")}
                onChoose={free}
              />
              <Plan
                class="max-md:order-first"
                color="lavender"
                name={t(CREATOR.name)}
                text={t(CREATOR.text)}
                price={formatPrice(planPrice(CREATOR, "monthly"))}
                choice={
                  <TrialChoice
                    tone="card"
                    pick={pick()}
                    onPick={setPick}
                    // Twitch's ids are plain numbers; Kick's and YouTube's carry their name.
                    twitch={!props.stream.video.id.includes(":")}
                  />
                }
                heading={t("Everything in {plan}, plus:", {
                  plan: t(FREE.name),
                })}
                lines={[
                  t("Find clips in {count} streams a month", {
                    count: CREATOR.clipScans,
                  }),
                  t("Download without the mark"),
                  t("{hours} of auto-captions a month", {
                    hours: hours(CREATOR.captionHours),
                  }),
                  t("Unlimited posts per month"),
                ]}
                label={pick() === "now" ? t("Start {plan} now", { plan: t(CREATOR.name) }) : t("Start free trial")}
                filled
                busy={opening()}
                onChoose={() => void checkout()}
              />
            </div>
            <div class="flex items-start justify-between gap-x-6 gap-y-1 max-lg:flex-col max-lg:items-center">
              <p class="text-xs leading-5 text-balance text-muted-foreground max-lg:text-center">
                {t("Free trial: {streams} streams and {hours} of captions.", { streams: TRIAL_CLIP_SCANS, hours: hours(TRIAL_CAPTION_HOURS) })}
              </p>
              <button
                type="button"
                class="shrink-0 rounded-sm text-xs leading-5 font-medium text-foreground underline-offset-4 outline-none hover:underline focus-ring"
                onClick={allPlans}
              >
                {t("See all plans")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const once = (target: EventTarget, name: string, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const failed = () =>
      reject(new Error(`The video couldn't be read (${name}).`));
    target.addEventListener(name, () => resolve(), { once: true });
    target.addEventListener("error", failed, { once: true });
    signal.addEventListener("abort", failed, { once: true });
  });

/**
 * Draws `clip` onto `canvas` as it'll be posted, from two seconds of its own picture: Twitch's
 * storyboard frames are a couple of hundred pixels wide. A clip not opened yet gets its facecam found, as the editor would.
 */
async function drawPosted(
  canvas: HTMLCanvasElement,
  video: StreamVideo,
  clip: ClipEdit,
  signal: AbortSignal,
) {
  const plain: ClipEdit = JSON.parse(JSON.stringify(clip));
  const time = Math.min(SHOWN_AT, clipLength(plain) / 2);
  const at = toBroadcast(plain, time);
  const start = Math.max(0, at - 1);
  const end = at + 1;
  const { file, offset } = await fetchStretch(video, start, end, { signal });
  if (!plain.looked) {
    const template = templateForNewClips();
    const look = styledLook(
      await findStreamLook(file, offset, offset + (end - start), {
        category: video.game,
        signal,
      }),
      template?.layout,
      template?.crops,
    );
    plain.layout = look.layout;
    plain.crops = look.crops;
    if (look.picture) plain.picture = look.picture;
    else delete plain.picture;
  }
  await Promise.all(
    [
      captionLook(plain),
      hookLook(plain),
      ...(plain.texts ?? []).map(textLook),
    ].map(fontReady),
  );
  const url = URL.createObjectURL(file);
  try {
    const source = document.createElement("video");
    source.muted = true;
    source.preload = "auto";
    source.src = url;
    await once(source, "loadeddata", signal);
    source.currentTime = offset + (at - start);
    await once(source, "seeked", signal);
    const width = Math.round(
      canvas.clientWidth * (window.devicePixelRatio || 1),
    );
    canvas.width = width;
    canvas.height = Math.round((width * 16) / 9);
    const ctx = canvas.getContext("2d");
    if (ctx) drawClip(ctx, plain, time, width, source);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A found clip as it'll be posted; its storyboard frame stands in until then, or if its picture can't be fetched. */
function FoundClip(props: {
  clip: ClipEdit;
  video: StreamVideo;
  onSettled(): void;
}) {
  let canvas!: HTMLCanvasElement;
  const [state, setState] = createSignal<"drawing" | "drawn" | "failed">(
    "drawing",
  );
  const work = new AbortController();
  onCleanup(() => work.abort());
  const giveUp = setTimeout(() => {
    if (state() !== "drawing") return;
    work.abort();
    setState("failed");
    props.onSettled();
  }, 20_000);
  onCleanup(() => clearTimeout(giveUp));
  onMount(() => {
    drawPosted(canvas, props.video, props.clip, work.signal).then(
      () => {
        setState("drawn");
        props.onSettled();
      },
      (error) => {
        if (work.signal.aborted) return;
        console.warn("[clips] offer card not drawn", error);
        setState("failed");
        props.onSettled();
      },
    );
  });
  return (
    <div class="flex w-full min-w-0 flex-col gap-3">
      <span
        class="relative aspect-[9/16] overflow-hidden rounded-2xl bg-[#000] ring-1 ring-(--plane-border-subtle-1)"
      >
        <Show when={state() !== "drawn"}>
          <StoryboardThumb
            board={props.video.storyboard}
            seconds={(props.clip.start + props.clip.end) / 2}
            still={props.clip.thumb}
            class={cx(
              "absolute top-0 left-1/2 h-full w-auto max-w-none -translate-x-1/2 rounded-none",
              state() === "drawing" && "scale-110 opacity-50 blur-md",
            )}
          />
        </Show>
        <Show when={state() === "drawing"}>
          <span class="absolute inset-0 grid place-items-center">
            <Icon
              name="spinner-loader"
              class="size-6 animate-spin text-white/70"
            />
          </span>
        </Show>
        <canvas
          ref={canvas}
          class="absolute inset-0 size-full transition-opacity duration-300"
          classList={{ "opacity-0": state() !== "drawn" }}
          aria-hidden="true"
        />
        <span class="absolute top-2.5 right-2.5 rounded-md bg-black/70 px-1.5 py-px text-xs font-medium text-white tabular-nums">
          {Math.round(clipLength(props.clip))}s
        </span>
        <Show when={props.clip.score !== null}>
          <span class="absolute bottom-2.5 left-2.5 flex flex-col rounded-lg bg-black/70 px-2 pt-1 pb-1.5 text-white backdrop-blur-sm max-lg:bottom-2 max-lg:left-2 max-lg:rounded-md max-lg:px-1.5 max-lg:pt-0.5 max-lg:pb-1">
            <span class="text-[10px] leading-3 font-medium tracking-wide text-white/70 uppercase max-lg:text-[8px] max-lg:leading-[10px]">
              {t("Virality")}
            </span>
            <span class="tabular-nums">
              <span class="text-xl leading-6 font-semibold text-[#a3e635] max-lg:text-sm max-lg:leading-4">
                {props.clip.score}
              </span>
              <span class="text-xs text-white/70 max-lg:text-[10px]">/100</span>
            </span>
          </span>
        </Show>
      </span>
      <span class="truncate text-sm leading-5 font-medium text-foreground">
        {props.clip.title || t("Untitled clip")}
      </span>
    </div>
  );
}

function Check(props: { class?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      class={cx("size-3.5 shrink-0", props.class)}
      aria-hidden="true"
    >
      <path
        d="M3.5 8.5 6.5 11.5 12.5 4.5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

/** Billing's plan card (PlanCard in dashboard/plans-view.tsx), with this step's own lines and button. */
function Plan(props: {
  class?: string;
  color: CardColor;
  name: string;
  text: string;
  badge?: string;
  price: string;
  note?: string;
  choice?: JSX.Element;
  heading: string;
  lines: string[];
  label: string;
  filled?: boolean;
  busy?: boolean;
  onChoose(): void;
}) {
  const ink = (): JSX.CSSProperties => ({
    "--plan-ink":
      dashboardTheme() === "light"
        ? CARD_DEEP[props.color]
        : CARD_COLORS[props.color],
  });
  return (
    <article
      class={cx(
        "row-span-2 grid grid-rows-subgrid gap-0 rounded-xl border border-(--plane-border-subtle-1) bg-(--plane-layer-1) p-1.5",
        props.class,
      )}
      style={ink()}
    >
      <div
        class="flex flex-col rounded-lg p-4 text-[#0a0a0a]"
        style={cardColor(props.color)}
      >
        <div class="flex h-6 items-center justify-between gap-3">
          <h3 class="text-[15px] leading-6 font-medium">{props.name}</h3>
          <Show when={props.badge}>
            <span class="rounded-[5px] bg-[#000]/[0.08] px-1.5 text-[11px] leading-5 text-[#000]/70">
              {props.badge}
            </span>
          </Show>
        </div>
        <p class="mt-0.5 text-[13px] leading-5 text-[#000]/65">{props.text}</p>
        <p class="mt-5 flex items-baseline gap-1">
          <span class="text-[36px] leading-none font-normal tracking-[-0.03em] tabular-nums">
            {props.price}
          </span>
          <span class="text-[13px] text-[#000]/55">{t("/mo")}</span>
        </p>
        <Show when={props.note}>
          <p class="mt-2 text-xs leading-4 text-[#000]/55">{props.note}</p>
        </Show>
        <Show when={props.choice}>
          <div class="mt-4">{props.choice}</div>
        </Show>
        <div class="min-h-5 flex-1" />
        <button
          type="button"
          class="press inline-flex h-8 w-full items-center justify-center rounded-md px-2 text-[13px] font-medium transition-colors focus-ring disabled:pointer-events-none"
          classList={{
            "bg-[#0a0a0a] text-[#fff] hover:bg-[#000]/80 disabled:bg-[#000]/45":
              props.filled,
            "bg-[#000]/[0.08] text-[#0a0a0a] hover:bg-[#000]/[0.14]":
              !props.filled,
          }}
          disabled={props.busy}
          aria-busy={props.busy}
          onClick={() => props.onChoose()}
        >
          <span class="truncate">{props.label}</span>
        </button>
      </div>
      <ul class="flex flex-col px-4 pt-4 pb-3">
        <li class="pb-1 text-xs leading-5 text-(--plane-text-tertiary)">
          {props.heading}
        </li>
        <For each={props.lines}>
          {(line) => (
            <li class="flex items-start gap-2 py-1 text-[13px] leading-5 text-pretty text-(--plane-text-secondary)">
              <Check class="mt-[3px] text-(--plan-ink)" />
              {line}
            </li>
          )}
        </For>
      </ul>
    </article>
  );
}
