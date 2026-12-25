/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createMemo, createSignal, onCleanup } from "solid-js";

import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { loadPace, secondsLeft, stepShare } from "@/lib/scan-pace";
import { queuedScans, runningScan, type Scan } from "./background-scan";

const STEPS = [
  { id: "open", label: msg("Opening the stream"), waiting: msg("Waiting for a free spot") },
  { id: "listening", label: msg("Listening and reading chat"), sound: msg("Downloading the stream’s sound"), loudness: msg("Chat was quiet, so listening to the whole stream") },
  { id: "transcribing", label: msg("Writing down the best parts"), whole: msg("Writing down everything said"), kills: msg("Finding your highlights in the killfeed") },
  { id: "picking", label: msg("Picking the best moments") },
] as const;

/** A scan's steps, how far along it is and the guess at what's left, for the stream's page and the strip over Clip Studio. */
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

const Thumb = (props: { src?: string | null }) => (
  <span class="block aspect-video w-20 shrink-0 overflow-hidden rounded-lg bg-(--plane-layer-2) bg-cover bg-center" style={props.src ? { "background-image": `url("${props.src}")` } : undefined} aria-hidden="true" />
);

/** The running scan, over Clip Studio's start while the person looks around, with the way back to it. */
export function ScanStrip(props: { scan: Scan; wide?: boolean; onOpen(): void }) {
  const progress = scanProgress(() => props.scan);
  const title = () => props.scan.video?.title || props.scan.shown?.title || props.scan.link.replace(/^https?:\/\/(www\.)?/, "");
  const line = () => [progress.detail() || progress.leftText(), queuedScans().length ? t("{count} up next", { count: queuedScans().length }) : ""].filter(Boolean).join(" · ");
  return (
    <div class={cx("w-full px-6 max-md:px-4", props.wide ? "pt-3 pb-1" : "mx-auto mt-6 max-w-[600px]")}>
      <div class={cx("relative flex items-center gap-3 overflow-hidden bg-(--plane-layer-2) p-2 pr-2.5 inset-ring inset-ring-(--plane-border-subtle-1)", props.wide ? "rounded-lg" : "rounded-2xl")}>
        <Thumb src={(props.scan.video ?? props.scan.shown)?.poster} />
        <div class="min-w-0 flex-1">
          <p class="truncate text-[14px] font-medium text-foreground">
            {t("Finding clips")} · {title()}
          </p>
          <p class="min-h-[1.25em] truncate text-[13px] text-muted-foreground tabular-nums">{line()}</p>
        </div>
        <Button variant="secondary" class="h-8 px-3 text-[13px]" onClick={props.onOpen}>
          {t("Open")}
        </Button>
        <span class="absolute inset-x-0 bottom-0 h-0.5 bg-foreground/5">
          <span class="block h-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${progress.whole() * 100}%` }} />
        </span>
      </div>
    </div>
  );
}

/** The same strip for the Projects page, which doesn't follow scans itself. */
export function RunningScan(props: { onOpen(): void }) {
  return <Show when={runningScan()}>{(scan) => <ScanStrip scan={scan()} wide onOpen={props.onOpen} />}</Show>;
}
