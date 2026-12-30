/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createMemo, createSignal, onCleanup } from "solid-js";

import { CardAction, DashboardCardButton, DashboardCardPreview } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { loadPace, secondsLeft, stepShare } from "@/lib/scan-pace";
import { quietTitle, streamPicture } from "@/lib/stream-clips";
import { queuedScans, runningScan, type Scan } from "./background-scan";
import { LIT, PICTURE_CARD, PictureWords } from "./channels";
import { SourceMark } from "./source-mark";
import { linkSource } from "./sources";

const STEPS = [
  { id: "open", label: msg("Opening the stream"), waiting: msg("Waiting for a free spot") },
  { id: "listening", label: msg("Listening and reading chat"), sound: msg("Downloading the stream’s sound"), loudness: msg("Chat was quiet, so listening to the whole stream") },
  { id: "transcribing", label: msg("Writing down the best parts"), whole: msg("Writing down everything said"), kills: msg("Finding your highlights in the killfeed") },
  { id: "picking", label: msg("Picking the best moments") },
] as const;

/** A scan's steps, how far along it is and the guess at what's left, for the stream's page and wherever else it shows. */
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
  const whole = () => (current() + share().share) / steps().length;

  return { steps, current, detail, leftText, whole };
}

const Thumb = (props: { src?: string | null }) => (
  <span class="block aspect-video w-20 shrink-0 overflow-hidden rounded-lg bg-(--plane-layer-2) bg-cover bg-center" style={props.src ? { "background-image": `url("${props.src}")` } : undefined} aria-hidden="true" />
);

const scanTitle = (scan: Scan) => quietTitle(scan.video?.title || scan.shown?.title || "") || scan.link.replace(/^https?:\/\/(www\.)?/, "");
const upNext = () => (queuedScans().length ? t("{count} up next", { count: queuedScans().length }) : "");

const Bar = (props: { share: number; class: string }) => (
  <span class={cx("absolute inset-x-0 bottom-0", props.class)}>
    <span class="block h-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${props.share * 100}%` }} />
  </span>
);

/** The running scan, over Clip Studio's start on phones, with the way back to it. */
export function ScanStrip(props: { scan: Scan; onOpen(): void }) {
  const progress = scanProgress(() => props.scan);
  return (
    <div class="mx-auto mt-6 w-full max-w-[600px] px-6 max-md:px-4">
      <div class="relative flex items-center gap-3 overflow-hidden rounded-2xl bg-(--plane-layer-2) p-2 pr-2.5 inset-ring inset-ring-(--plane-border-subtle-1)">
        <Thumb src={(props.scan.video ?? props.scan.shown)?.poster} />
        <div class="min-w-0 flex-1">
          <p class="truncate text-[14px] font-medium text-foreground">
            {t("Finding clips")} · {scanTitle(props.scan)}
          </p>
          <p class="min-h-[1.25em] truncate text-[13px] text-muted-foreground tabular-nums">{[progress.detail() || progress.leftText(), upNext()].filter(Boolean).join(" · ")}</p>
        </div>
        <Button variant="secondary" class="h-8 px-3 text-[13px]" onClick={props.onOpen}>
          {t("Open")}
        </Button>
        <Bar share={progress.whole()} class="h-0.5 bg-foreground/5" />
      </div>
    </div>
  );
}

/** The running scan among the streams, in the shape of the card it turns into. */
/** `picture`: all picture with its words on it, as one of the three on top of Streams. */
export function ScanCard(props: { scan: Scan; list: boolean; picture?: boolean; onOpen(): void }) {
  const progress = scanProgress(() => props.scan);
  const poster = () => streamPicture((props.scan.video ?? props.scan.shown)?.poster, props.list ? 320 : 1280);
  const source = () => props.scan.video?.source ?? linkSource(props.scan.link) ?? "twitch";
  const line = () => [(props.scan.video ?? props.scan.shown)?.channel, progress.leftText() || progress.detail(), upNext()].filter(Boolean).join(" · ");
  const picture = () => (
    <>
      <Show when={poster()} fallback={<SourceMark id={source()} class={cx("absolute top-1/2 left-1/2 -translate-1/2 rounded-lg", props.list ? "size-6" : "size-9")} />}>
        {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-cover" />}
      </Show>
      <CardAction small={props.list} label={t("Open")} />
      <Bar share={progress.whole()} class={cx("bg-black/60", props.list ? "h-0.5" : "h-1")} />
    </>
  );
  const words = () => (
    <>
      <p class="truncate text-sm font-medium text-foreground">{scanTitle(props.scan)}</p>
      <p class="min-h-[1lh] truncate text-xs text-muted-foreground tabular-nums">{line()}</p>
    </>
  );
  return (
    <Show
      when={!props.picture}
      fallback={
        <DashboardCardButton class={cx(PICTURE_CARD, "size-full")} onClick={props.onOpen}>
          <Show when={poster()} fallback={<SourceMark id={source()} class="absolute top-1/2 left-1/2 size-9 -translate-1/2 rounded-lg" />}>
            {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-cover" />}
          </Show>
          <CardAction label={t("Open")} />
          <span class="absolute top-2.5 left-2.5 rounded-md bg-primary px-1.5 py-0.5 text-[11px] leading-4 font-medium text-white">{t("Finding clips")}</span>
          <PictureWords big title={scanTitle(props.scan)} detail={[line()]} />
          <Bar share={progress.whole()} class="h-1 bg-black/60" />
          <span class={LIT} />
        </DashboardCardButton>
      }
    >
    <Show
      when={props.list}
      fallback={
        <DashboardCardButton onClick={props.onOpen}>
          <DashboardCardPreview>
            {picture()}
            <span class="absolute top-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">{t("Finding clips")}</span>
          </DashboardCardPreview>
          <div class="flex min-w-0 flex-col gap-0.5 px-2">{words()}</div>
        </DashboardCardButton>
      }
    >
      <DashboardCardButton class="flex-row items-center gap-4 py-2" onClick={props.onOpen}>
        <DashboardCardPreview class="w-28 shrink-0">{picture()}</DashboardCardPreview>
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">{words()}</div>
        <span class="shrink-0 pr-2 text-xs text-muted-foreground">{t("Finding clips")}</span>
      </DashboardCardButton>
    </Show>
    </Show>
  );
}

const RING = 2 * Math.PI * 6;

/** The running scan in the header of a page that doesn't list it, with the way back to it. */
export function RunningScan(props: { onOpen(): void }) {
  return (
    <Show when={runningScan()}>
      {(scan) => {
        const progress = scanProgress(scan);
        return (
          <Button variant="ghost" class="h-7 min-w-0 gap-1.5 px-2 text-xs text-muted-foreground" title={scanTitle(scan())} onClick={props.onOpen}>
            <svg viewBox="0 0 16 16" class="size-4 shrink-0 -rotate-90" fill="none" stroke-width="2" aria-hidden="true">
              <circle cx="8" cy="8" r="6" class="stroke-foreground/15" />
              <circle cx="8" cy="8" r="6" class="stroke-primary transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none" stroke-linecap="round" stroke-dasharray={`${RING}`} stroke-dashoffset={RING * (1 - progress.whole())} />
            </svg>
            <span class="text-foreground">{t("Finding clips")}</span>
            <span class="truncate tabular-nums max-md:hidden">{progress.leftText()}</span>
          </Button>
        );
      }}
    </Show>
  );
}
