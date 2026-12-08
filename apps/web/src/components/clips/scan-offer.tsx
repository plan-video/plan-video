/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal, onMount, type JSX } from "solid-js";
import CheckLucide from "lucide-solid/icons/check";
import MinusLucide from "lucide-solid/icons/minus";

import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics";
import { startCheckout } from "@/lib/billing";
import { clipLength } from "@/lib/clip-cuts";
import { clock, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { intlLocale, t } from "@/lib/i18n";
import { PLANS, TRIAL_CAPTION_HOURS, TRIAL_CLIP_SCANS, formatPrice } from "@/lib/plans";

import { StoryboardThumb } from "./clip-list";

const CREATOR = PLANS.find((plan) => plan.id === "creator")!;
const SEEN_KEY = "clips-offer-seen:";
const EASE_OUT = "cubic-bezier(0.2, 0, 0, 1)";
/** Where each of the three clips rests in the fan, best in the middle. */
const FAN = ["translate(16%, 6%) rotate(-6deg)", "none", "translate(-16%, 6%) rotate(6deg)"];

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
export function ScanOffer(props: { stream: ClipStream; trialDays: number; preview?: boolean; onFree(): void }) {
  const [opening, setOpening] = createSignal(false);
  const best = [...props.stream.clips].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 3);
  // The best clip sits in the middle of the fan.
  const fanned = best.length === 3 ? [best[1]!, best[0]!, best[2]!] : best;
  const ends = () => new Intl.DateTimeFormat(intlLocale(), { month: "long", day: "numeric" }).format(new Date(Date.now() + props.trialDays * 86_400_000));
  const hours = () => new Intl.NumberFormat(intlLocale(), { style: "unit", unit: "hour", unitDisplay: "long" }).format(TRIAL_CAPTION_HOURS);

  const free = () => {
    if (!props.preview) track("clips_offer_chosen", { choice: "free" });
    props.onFree();
  };
  const trial = async () => {
    if (props.preview) return props.onFree();
    track("clips_offer_chosen", { choice: "trial" });
    setOpening(true);
    await startCheckout("creator", "monthly", undefined, "clips_offer");
    setOpening(false);
  };

  const cards: HTMLElement[] = [];
  let heading!: HTMLDivElement;
  let plans!: HTMLDivElement;
  onMount(() => {
    if (typeof heading.animate !== "function" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    cards.forEach((card, index) => {
      const rest = fanned.length === 3 ? FAN[index]! : "none";
      card.animate(
        [
          { opacity: 0, transform: "translateY(18%) scale(0.92)" },
          { opacity: 1, transform: rest },
        ],
        { duration: 640, delay: 40 + Math.abs(index - 1) * 90, easing: EASE_OUT, fill: "backwards" },
      );
    });
    const rise = (element: Element, delay: number) =>
      element.animate(
        [
          { opacity: 0, transform: "translateY(10px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 480, delay, easing: EASE_OUT, fill: "backwards" },
      );
    rise(heading, 200);
    rise(plans, 300);
  });

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-8 max-md:py-6">
      <div class="m-auto flex w-full max-w-[720px] flex-col items-center">
        <div class="flex items-end justify-center" aria-hidden="true">
          <For each={fanned}>
            {(clip, index) => (
              <ClipCard
                ref={(card) => cards.push(card)}
                clip={clip}
                board={props.stream.video.storyboard}
                front={index() === 1 || fanned.length < 3}
                right={fanned.length === 3 && index() === 2}
                style={{ transform: fanned.length === 3 ? FAN[index()] : undefined }}
              />
            )}
          </For>
        </div>

        <div ref={heading} class="mt-7 flex max-w-[560px] flex-col items-center text-center max-md:mt-6">
          <h2 class="text-[28px] leading-9 font-semibold tracking-[-0.02em] text-balance text-foreground max-md:text-2xl">{t("Your clips are ready")}</h2>
          <p class="mt-2 line-clamp-2 text-[15px] leading-[22px] text-pretty text-muted-foreground">
            {t("{count, plural, one {# clip} other {# clips}} from {title}", { count: props.stream.clips.length, title: props.stream.video.title })}
          </p>
        </div>

        <div ref={plans} class="mt-7 grid w-full grid-cols-2 gap-3 max-md:mt-6 max-md:grid-cols-1">
          <Plan
            name={t("Free")}
            price={formatPrice(0)}
            note={t("Free forever, no card needed")}
            lines={[
              { text: t("Edit and post these clips"), on: true },
              { text: t("Downloads carry a small plan.video mark") },
              { text: t("Your free stream is used") },
            ]}
          >
            <Button variant="secondary" class="h-10 w-full text-sm" onClick={free}>
              {t("Continue with Free")}
            </Button>
          </Plan>
          <Plan
            name={t(CREATOR.name)}
            badge={t("{days} days free", { days: props.trialDays })}
            price={formatPrice(0)}
            per={t("today")}
            note={t("Then {price} a month. Cancel before {date} and you pay nothing.", { price: formatPrice(CREATOR.price.monthly), date: ends() })}
            picked
            class="max-md:order-first"
            lines={[
              { text: t("Find clips in {count} more streams", { count: TRIAL_CLIP_SCANS }), on: true },
              { text: t("Download without the mark"), on: true },
              { text: t("{hours} of auto-captions", { hours: hours() }), on: true },
            ]}
          >
            <Button class="h-10 w-full text-sm" disabled={opening()} onClick={() => void trial()}>
              {t("Start free trial")}
            </Button>
          </Plan>
        </div>
      </div>
    </div>
  );
}

/** A found clip as it'll be posted: upright, cropped to the middle of the frame. */
function ClipCard(props: { ref: (card: HTMLElement) => void; clip: ClipEdit; board: ClipStream["video"]["storyboard"]; front: boolean; right?: boolean; style: JSX.CSSProperties }) {
  return (
    <div
      ref={props.ref}
      class={cx(
        "relative aspect-[9/16] shrink-0 overflow-hidden rounded-xl bg-(--plane-layer-2) ring-1 ring-white/10",
        props.front ? "z-10 w-[136px] max-md:w-[112px]" : "w-[118px] max-md:w-[96px]",
      )}
      style={{ ...props.style, "box-shadow": "0 24px 48px -20px rgb(0 0 0 / 0.55), 0 2px 6px rgb(0 0 0 / 0.18)" }}
    >
      <StoryboardThumb board={props.board} seconds={(props.clip.start + props.clip.end) / 2} still={props.clip.thumb} class="absolute inset-y-0 left-1/2 h-full w-auto max-w-none -translate-x-1/2 rounded-none" />
      <span class="absolute inset-x-0 bottom-0 h-3/5 bg-linear-to-t from-black/85 via-black/40 to-transparent" />
      <span class="absolute top-2 right-2 rounded-md bg-black/55 px-1.5 py-px text-[11px] font-medium text-white tabular-nums backdrop-blur-sm">{clock(clipLength(props.clip))}</span>
      {/* The right card's left edge sits under the front one, so its words keep to the right. */}
      <div class={cx("absolute inset-x-2.5 bottom-2.5", props.right ? "pl-[18%] text-right" : "text-left")}>
        <p class="line-clamp-2 text-[11px] leading-[15px] font-semibold text-white">{props.clip.title}</p>
        <Show when={props.clip.score !== null}>
          <p class="mt-0.5 text-[10px] leading-[14px] font-medium text-white/70">{t("Virality {score}", { score: props.clip.score ?? 0 })}</p>
        </Show>
      </div>
    </div>
  );
}

function Plan(props: { class?: string; name: string; badge?: string; price: string; per?: string; note: string; lines: { text: string; on?: boolean }[]; picked?: boolean; children: JSX.Element }) {
  return (
    <section
      class={cx(
        "flex flex-col rounded-2xl border p-5",
        props.class,
        props.picked
          ? "border-primary/45 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-primary)_7%,var(--plane-surface-1)),var(--plane-surface-1)_55%)]"
          : "border-(--plane-border-subtle) bg-(--plane-surface-1)",
      )}
      style={{ "box-shadow": "var(--depth-card)" }}
    >
      <div class="flex h-6 items-center justify-between gap-2">
        <h3 class="text-sm font-medium text-foreground">{props.name}</h3>
        <Show when={props.badge}>
          <span class="rounded-full bg-primary/12 px-2.5 py-0.5 text-xs font-medium text-primary">{props.badge}</span>
        </Show>
      </div>
      <p class="mt-2 flex items-baseline gap-1.5">
        <span class="text-[32px] leading-10 font-semibold tracking-[-0.02em] text-foreground tabular-nums">{props.price}</span>
        <Show when={props.per}>
          <span class="text-sm text-muted-foreground">{props.per}</span>
        </Show>
      </p>
      <p class="mt-1 min-h-10 text-[13px] leading-5 text-pretty text-muted-foreground">{props.note}</p>
      <div class="mt-4">{props.children}</div>
      <ul class="mt-4 flex flex-col gap-2.5 border-t border-(--plane-border-subtle) pt-4">
        <For each={props.lines}>
          {(line) => (
            <li class="flex items-start gap-2.5 text-[13px] leading-5">
              <span
                class={cx("mt-px grid size-[18px] shrink-0 place-items-center rounded-full", line.on ? "bg-primary/15 text-primary" : "bg-muted-foreground/12 text-muted-foreground")}
                aria-hidden="true"
              >
                <Show when={line.on} fallback={<MinusLucide class="size-3" stroke-width={2.5} />}>
                  <CheckLucide class="size-3" stroke-width={2.75} />
                </Show>
              </span>
              <span class={line.on ? "text-foreground" : "text-muted-foreground"}>{line.text}</span>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
