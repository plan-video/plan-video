/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { loadPace, secondsLeft, stepShare } from "@/lib/scan-pace";
import { clock } from "@/lib/clip-studio";
import { queuedScans, unqueueScan, type QueuedScan, type Scan } from "./background-scan";

const STEPS = [
  { id: "open", label: msg("Opening the stream"), waiting: msg("Waiting for a free spot") },
  { id: "listening", label: msg("Listening and reading chat"), sound: msg("Downloading the stream’s sound"), loudness: msg("Chat was quiet, so listening to the whole stream") },
  { id: "transcribing", label: msg("Writing down the best parts"), whole: msg("Writing down everything said"), kills: msg("Finding your highlights in the killfeed") },
  { id: "picking", label: msg("Picking the best moments") },
] as const;

/** A scan's steps, how far along it is and the guess at what's left, for the scan screen and the strip over Clip Studio. */
export function scanProgress(scan: () => Scan) {
  // Highlights alone are read off the killfeed: nothing is listened to, written down or picked.
  const highlights = () => scan().find === "highlights";
  const steps = () =>
    highlights()
      ? [t(STEPS[0].label), t(STEPS[2].kills)]
      : [t(STEPS[0].label), t(STEPS[1].label), t(scan().whole ? STEPS[2].whole : STEPS[2].label), t(STEPS[3].label)];
  const current = () => {
    const step = scan().step?.step;
    if (highlights()) return step === "kills" ? 1 : 0;
    return step === "listening" ? 1 : step === "transcribing" || step === "kills" ? 2 : step === "picking" ? 3 : 0;
  };
  /** What the step under way is busy with, where its name doesn't say. */
  const detail = () => {
    const now = scan().step;
    if (now?.step === "waiting") return [t(STEPS[0].waiting), now.ahead ? t("{count} ahead", { count: now.ahead }) : ""].filter(Boolean).join(" · ");
    if (now?.step === "listening" && (now.part === "sound" || now.part === "loudness")) return t(STEPS[1][now.part]);
    if (now?.step === "kills" && !highlights()) return t(STEPS[2].kills);
    return "";
  };

  const pace = loadPace();
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(timer));
  // Rounded, and not ticking back up by a few seconds while the guess settles.
  const left = createMemo<number | null>((shown) => {
    const guess = secondsLeft(pace, { step: scan().step, ranFor: (now() - scan().since) / 1000, whole: scan().whole, seconds: scan().video?.seconds ?? 0 });
    if (guess === null) return null;
    const rounded = guess < 60 ? Math.ceil(guess / 5) * 5 : Math.round(guess / 60) * 60;
    return shown == null || rounded < shown || rounded > shown + 10 ? rounded : shown;
  }, null);
  const leftText = () => {
    const seconds = left();
    if (scan().step?.step === "waiting" || seconds === null) return "";
    if (seconds <= 5) return t("Almost done");
    if (seconds < 60) return t("About {count, plural, one {# second} other {# seconds}} left", { count: seconds });
    return t("About {count, plural, one {# minute} other {# minutes}} left", { count: Math.round(seconds / 60) });
  };

  // Listening's parts each report from zero, so the bar keeps what it has shown until the step changes.
  const share = createMemo<{ step: number; share: number }>(
    (shown) => {
      const next = stepShare(pace, { step: scan().step, ranFor: (now() - scan().since) / 1000 });
      return { step: current(), share: shown.step === current() ? Math.max(shown.share, next) : next };
    },
    { step: -1, share: 0 },
  );
  const fill = (index: number) => (index < current() ? 1 : index > current() ? 0 : share().share);
  const whole = () => (current() + share().share) / steps().length;

  return { steps, current, detail, leftText, fill, whole };
}

/** How much taller the scan screen is with the queue under it, so its picture shrinks to fit: three streams show without scrolling. */
export const upNextHeight = () => `${queuedScans().length ? 4 + Math.min(queuedScans().length, 3) * 4.1 : 0}rem`;

const Thumb = (props: { src?: string | null }) => (
  <span class="block aspect-video w-20 shrink-0 overflow-hidden rounded-lg bg-(--plane-layer-2) bg-cover bg-center" style={props.src ? { "background-image": `url("${props.src}")` } : undefined} aria-hidden="true" />
);

/** A queued stream's channel, game and length, as the scan card says them. */
const factsOf = (entry: QueuedScan) => [entry.shown?.channel, entry.shown?.game, entry.shown?.seconds ? clock(entry.shown.seconds) : ""].filter(Boolean).join(" · ");

/** The streams waiting behind the running scan, under the scan screen and as wide as its card (`class`). */
export function UpNext(props: { class: string }) {
  return (
    <Show when={queuedScans().length}>
      <div class={cx(props.class, "text-left")}>
        <p class="px-3 pb-1 text-[13px] font-medium text-muted-foreground max-sm:px-2">
          {t("Up next")} <span class="ml-1 text-muted-foreground/70 tabular-nums">{queuedScans().length}</span>
        </p>
        <ol class="flex flex-col px-3 max-sm:px-2">
          <For each={queuedScans()}>
            {(entry) => (
              <li class="group flex min-w-0 items-center gap-3 py-2.5">
                <Thumb src={entry.shown?.poster} />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[14px] font-medium text-foreground">{entry.shown?.title ?? entry.link.replace(/^https?:\/\/(www\.)?/, "")}</p>
                  <Show when={factsOf(entry)}>
                    <p class="mt-0.5 truncate text-[13px] text-muted-foreground tabular-nums">{factsOf(entry)}</p>
                  </Show>
                </div>
                <button
                  type="button"
                  aria-label={t("Remove from queue")}
                  title={t("Remove from queue")}
                  onClick={() => void unqueueScan(entry.id)}
                  class="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground opacity-0 transition-colors group-hover:opacity-100 hover:bg-(--plane-border-subtle) hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-100"
                >
                  <Icon name="close-remove" class="size-5" />
                </button>
              </li>
            )}
          </For>
        </ol>
      </div>
    </Show>
  );
}

/** The running scan, over Clip Studio's start while the person looks around, with the way back to it. */
export function ScanStrip(props: { scan: Scan; onOpen(): void }) {
  const progress = scanProgress(() => props.scan);
  const title = () => props.scan.video?.title || props.scan.shown?.title || props.scan.link.replace(/^https?:\/\/(www\.)?/, "");
  const line = () => [progress.detail() || progress.leftText(), queuedScans().length ? t("{count} up next", { count: queuedScans().length }) : ""].filter(Boolean).join(" · ");
  return (
    <div class="mx-auto mt-6 w-full max-w-[600px] px-6 max-md:px-4">
      <div class="relative flex items-center gap-3 overflow-hidden rounded-2xl bg-(--plane-layer-2) p-2 pr-2.5 inset-ring inset-ring-(--plane-border-subtle-1)">
        <Thumb src={(props.scan.video ?? props.scan.shown)?.poster} />
        <div class="min-w-0 flex-1">
          <p class="truncate text-[14px] font-medium text-foreground">
            {t("Finding clips")} · {title()}
          </p>
          <p class="min-h-[1.25em] truncate text-[13px] text-muted-foreground tabular-nums">{line()}</p>
        </div>
        <Button variant="secondary" class="h-8 rounded-full px-3.5 text-[13px]" onClick={props.onOpen}>
          {t("Open")}
        </Button>
        <span class="absolute inset-x-0 bottom-0 h-0.5 bg-foreground/5">
          <span class="block h-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${progress.whole() * 100}%` }} />
        </span>
      </div>
    </div>
  );
}
