/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";

import { FOUND_LABELS, clockOf, foundBy, searchedFor, stayMarks, type Audience, type Found, type StayMark } from "@/lib/analytics-audience";
import { t } from "@/lib/i18n";
import { compactNumber, percent } from "@/lib/social-analytics";

import { PanelTitle, ShareRow } from "./analytics-parts";

const FOUND_SHOWN = 6;

export function FoundBy(props: { title: string; found: readonly Found[]; shown?: number }) {
  const rows = createMemo(() => foundBy(props.found));
  const total = () => rows().reduce((sum, row) => sum + row.views, 0);
  const top = () => Math.max(1, ...rows().map((row) => row.views));
  return (
    <div class="flex flex-col pb-3">
      <PanelTitle title={props.title}>
        <span class="shrink-0 pr-2 text-xs text-(--plane-text-tertiary)">YouTube</span>
      </PanelTitle>
      <For each={rows().slice(0, props.shown ?? FOUND_SHOWN)}>{(row) => <ShareRow name={t(FOUND_LABELS[row.id])} views={row.views} top={top()} total={total()} />}</For>
    </div>
  );
}

export function SearchedFor(props: { found: readonly Found[]; shown: number }) {
  return (
    <div class="flex flex-col pb-3">
      <PanelTitle title={t("What they searched")} />
      <For each={searchedFor(props.found).slice(0, props.shown)}>
        {(row) => (
          <div class="flex h-8 items-center gap-3 px-4 text-xs max-md:px-3">
            <span class="min-w-0 flex-1 truncate font-medium text-(--plane-text-primary)" title={row.words}>
              {row.words}
            </span>
            <span class="shrink-0 text-(--plane-text-tertiary) tabular-nums">{t("{views} views", { views: compactNumber(row.views) })}</span>
          </div>
        )}
      </For>
    </div>
  );
}

const PAD = { top: 16, right: 20, bottom: 28, left: 52 };
const TIME_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
/** The usual letter at the marks' text size. */
const LETTER = 6.4;
/** Room for the hovered moment's words, or they go on its other side. */
const TIP = 170;

/** How many are still watching at each moment. Fills the box it's in. */
export function WatchCurve(props: { audience: Pick<Audience, "curve" | "seconds"> }) {
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const [hover, setHover] = createSignal<number | null>(null);
  const observer = new ResizeObserver(([entry]) => setSize({ width: entry!.contentRect.width, height: entry!.contentRect.height }));
  onCleanup(() => observer.disconnect());
  const id = `watch-${Math.random().toString(36).slice(2)}`;

  const curve = () => props.audience.curve;
  const marks = createMemo(() => stayMarks(props.audience));
  const innerWidth = () => Math.max(1, size().width - PAD.left - PAD.right);
  const base = () => Math.max(PAD.top + 1, size().height - PAD.bottom);
  /** Past 100% where people watch a part again. */
  const max = createMemo(() => Math.max(1, ...curve().map((point) => point.left)));
  const ticks = () => {
    const step = max() > 2 ? 0.5 : 0.25;
    return Array.from({ length: Math.floor(max() / step + 1e-9) + 1 }, (_, index) => index * step);
  };
  const x = (at: number) => PAD.left + at * innerWidth();
  const y = (left: number) => base() - (left / max()) * (base() - PAD.top);
  const line = createMemo(() => curve().map((point, index) => `${index ? "L" : "M"}${x(index ? point.at : 0).toFixed(1)} ${y(point.left).toFixed(1)}`).join(" "));
  /** As parts of the video, at round times. */
  const times = () => {
    const { seconds } = props.audience;
    if (!seconds) return [0, 0.25, 0.5, 0.75, 1];
    const most = Math.max(2, Math.floor(innerWidth() / 90));
    const step = TIME_STEPS.find((item) => seconds / item <= most) ?? Math.ceil(seconds / most / 3600) * 3600;
    return Array.from({ length: Math.floor(seconds / step) + 1 }, (_, index) => (index * step) / seconds);
  };
  const share = (left: number) => percent(left, 0);
  const move = (event: PointerEvent) => {
    const rect = (event.currentTarget as SVGElement).getBoundingClientRect();
    const at = (event.clientX - rect.left - PAD.left) / innerWidth();
    setHover(Math.max(0, Math.min(curve().length - 1, Math.round(at * curve().length) - 1)));
  };

  const Mark = (mark: { point: StayMark; title: string; line: string }) => {
    // Without room on its right, below the line on its left: the curve only falls.
    const flip = () => x(mark.point.at) + 14 + LETTER * Math.max(mark.title.length, mark.line.length) > size().width;
    const words = () => ({ x: x(mark.point.at) + (flip() ? -10 : 10), "text-anchor": flip() ? ("end" as const) : ("start" as const) });
    const top = () => y(mark.point.left) + (flip() ? 22 : -20);
    return (
      <g class="transition-opacity" opacity={hover() === null ? 1 : 0.35}>
        <line x1={x(mark.point.at)} x2={x(mark.point.at)} y1={y(mark.point.left)} y2={base()} stroke="var(--plane-border-strong-1)" stroke-dasharray="2 4" />
        <circle cx={x(mark.point.at)} cy={y(mark.point.left)} r="4.5" fill="var(--plane-accent-primary)" stroke="var(--plane-surface-1)" stroke-width="2" />
        <text {...words()} y={top()} class="fill-(--plane-text-primary) text-xs font-medium">
          {mark.title}
        </text>
        <text {...words()} y={top() + 15} class="fill-(--plane-text-tertiary) text-xs">
          {mark.line}
        </text>
      </g>
    );
  };

  return (
    <div ref={(element) => observer.observe(element)} class="relative size-full select-none">
      <Show when={size().width > 0}>
        <svg
          width={size().width}
          height={size().height}
          class="absolute inset-0 block"
          role="img"
          aria-label={t("Where people stop watching")}
          onPointerMove={move}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stop-color="var(--plane-accent-primary)" stop-opacity="0.2" />
              <stop offset="100%" stop-color="var(--plane-accent-primary)" stop-opacity="0" />
            </linearGradient>
          </defs>
          <For each={ticks()}>
            {(tick) => (
              <>
                <line x1={PAD.left} x2={size().width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--plane-border-subtle)" />
                <text x={PAD.left - 10} y={y(tick)} dy="0.32em" text-anchor="end" class="fill-(--plane-text-tertiary) text-[11px] tabular-nums">
                  {share(tick)}
                </text>
              </>
            )}
          </For>
          <path d={`${line()} L${x(1).toFixed(1)} ${base()} L${x(0).toFixed(1)} ${base()} Z`} fill={`url(#${id})`} />
          <path d={line()} fill="none" stroke="var(--plane-accent-primary)" stroke-width="2" stroke-linejoin="round" />
          <For each={times()}>
            {(at) => (
              <text x={x(at)} y={base() + 19} text-anchor={at === 0 ? "start" : at > 0.98 ? "end" : "middle"} class="fill-(--plane-text-tertiary) text-[11px] tabular-nums">
                {props.audience.seconds ? clockOf(at * props.audience.seconds) : share(at)}
              </text>
            )}
          </For>
          <Show when={marks().hook}>
            {(hook) => (
              <Mark
                point={hook()}
                title={t("{percent} still watching", { percent: share(Math.min(1, hook().left)) })}
                line={t("after {count, plural, one {# second} other {# seconds}}", { count: hook().seconds })}
              />
            )}
          </Show>
          <Show when={marks().drop}>
            {(drop) => <Mark point={drop()} title={t("The next big drop")} line={t("starts at {time}", { time: clockOf(drop().at * props.audience.seconds) })} />}
          </Show>
          <Show when={hover() !== null && curve()[hover()!]}>
            {(point) => (
              <>
                <line x1={x(point().at)} x2={x(point().at)} y1={PAD.top} y2={base()} stroke="var(--plane-border-strong-1)" />
                <circle cx={x(point().at)} cy={y(point().left)} r="4" fill="var(--plane-accent-primary)" stroke="var(--plane-surface-1)" stroke-width="2" />
              </>
            )}
          </Show>
        </svg>
      </Show>
      <Show when={hover() !== null && curve()[hover()!]}>
        {(point) => (
          <p
            class="pointer-events-none absolute top-3 z-10 rounded-lg border border-(--plane-border-strong) bg-popover px-2.5 py-2 text-xs whitespace-nowrap text-(--plane-text-tertiary) shadow-lg"
            style={{ transform: x(point().at) > size().width - TIP ? "translateX(calc(-100% - 12px))" : "translateX(12px)", left: `${x(point().at)}px` }}
          >
            {props.audience.seconds ? `${clockOf(point().at * props.audience.seconds)} · ` : ""}
            <span class="font-medium text-(--plane-text-primary) tabular-nums">{t("{percent} still watching", { percent: share(point().left) })}</span>
          </p>
        )}
      </Show>
    </div>
  );
}
