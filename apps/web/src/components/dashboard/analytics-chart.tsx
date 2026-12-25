/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Index, Show, batch, createComputed, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";

import { PlatformLogo } from "@/components/publish/controls";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { compactNumber, type AnalyticsPlatform, type AnalyticsPost, type Span } from "@/lib/social-analytics";

import { FACTS, NAME, PostThumb, ROW, ago } from "./analytics-parts";

export type ChartRow = { platform: AnalyticsPlatform; values: readonly number[] };

const PAD = { top: 16, right: 20, left: 52 };
/** The widest digit at the axis' text size. */
const DIGIT = 7;
const AXIS = 28;
const POSTS_LANE = 50;
const THUMB = { width: 26, height: 35 };

/** Monotone cubic interpolation (Fritsch–Carlson): never overshoots a point. */
function tangents(xs: readonly number[], ys: readonly number[]) {
  const n = ys.length;
  const slopes = Array.from({ length: n - 1 }, (_, i) => (ys[i + 1]! - ys[i]!) / (xs[i + 1]! - xs[i]!));
  const m = ys.map((_, i) => (i === 0 ? slopes[0]! : i === n - 1 ? slopes[n - 2]! : slopes[i - 1]! * slopes[i]! <= 0 ? 0 : (slopes[i - 1]! + slopes[i]!) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / slopes[i]!;
    const b = m[i + 1]! / slopes[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      m[i] = tau * a * slopes[i]!;
      m[i + 1] = tau * b * slopes[i]!;
    }
  }
  return m;
}

function curve(xs: readonly number[], ys: readonly number[]) {
  const m = tangents(xs, ys);
  const f = (value: number) => value.toFixed(1);
  const parts = [`M${f(xs[0]!)} ${f(ys[0]!)}`];
  for (let i = 0; i < xs.length - 1; i++) {
    const dx = (xs[i + 1]! - xs[i]!) / 3;
    parts.push(`C${f(xs[i]! + dx)} ${f(ys[i]! + m[i]! * dx)} ${f(xs[i + 1]! - dx)} ${f(ys[i + 1]! - m[i + 1]! * dx)} ${f(xs[i + 1]!)} ${f(ys[i + 1]!)}`);
  }
  return parts.join(" ");
}

function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const fraction = raw / power;
  const nice = [1, 2, 2.5, 5, 10].find((step) => step >= fraction) ?? 10;
  return nice * power;
}

/** Under this at its peak, a day is a handful, and a line between days would make up the rest. */
const FEW = 20;

/** Whether the chart draws bars rather than a line: for small counts, and when most days have nothing. */
export function drawsBars(values: readonly number[], fractions = false) {
  const busy = values.filter((value) => value).length;
  return values.some((value) => value < 0) || busy <= values.length / 2 || (!fractions && Math.max(...values) < FEW);
}

/** Rounded at the end away from zero. */
function barPath(x: number, width: number, zero: number, end: number) {
  const f = (value: number) => value.toFixed(1);
  const r = Math.min(3, width / 2, Math.abs(end - zero));
  const back = end < zero ? r : -r;
  return `M${f(x)} ${f(zero)} L${f(x)} ${f(end + back)} Q${f(x)} ${f(end)} ${f(x + r)} ${f(end)} L${f(x + width - r)} ${f(end)} Q${f(x + width)} ${f(end)} ${f(x + width)} ${f(end + back)} L${f(x + width)} ${f(zero)} Z`;
}

/** Fills the box it's in, which gives it its height. */
export function TrendChart(props: {
  label: string;
  buckets: readonly Span[];
  /** The last bucket is still filling up. */
  live: boolean;
  values: readonly number[];
  /** The period before: dotted, or as grey bars. */
  earlier?: readonly number[];
  /** What the hovered point is made of. */
  rows?: readonly ChartRow[];
  posts?: readonly AnalyticsPost[];
  onOpen?(post: AnalyticsPost): void;
  format?(value: number): string;
  /** Percentages have steps under 1; counts don't. */
  fractions?: boolean;
  empty?: string;
  axisLabel(bucket: Span, before: Span | undefined): string;
  tooltipLabel(bucket: Span, last: boolean): string;
}) {
  let plot: SVGGElement | undefined;
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const [hover, setHover] = createSignal<number | null>(null);
  /** New numbers glide to their place; a new size doesn't, or the line would trail behind its axis. */
  const [glide, setGlide] = createSignal(true);
  createComputed(on([() => props.values, () => props.earlier], () => setGlide(true)));
  const observer = new ResizeObserver(([entry]) =>
    batch(() => {
      setGlide(false);
      setSize({ width: entry!.contentRect.width, height: entry!.contentRect.height });
    }),
  );
  onCleanup(() => observer.disconnect());

  const format = (value: number) => (props.format ?? compactNumber)(value);
  const width = () => size().width;
  const lane = () => (props.posts?.length ? POSTS_LANE : 0);
  const n = () => Math.max(bars() ? 1 : 2, props.buckets.length);
  const bucketAt = (index: number) => Math.min(index, props.buckets.length - 1);
  const earlier = () => (props.earlier?.some((value) => value) ? props.earlier : undefined);
  const scale = createMemo(() => {
    const peak = Math.max(...props.values, ...(earlier() ?? []), props.fractions ? 0.01 : 1);
    const low = Math.min(0, ...props.values, ...(earlier() ?? []));
    const step = props.fractions ? niceStep((peak - low) / 4) : Math.max(1, Math.ceil(niceStep((peak - low) / 4)));
    return { step, min: step * Math.floor(low / step + 1e-9), max: step * Math.ceil(peak / step - 1e-9) };
  });
  const ticks = createMemo(() => Array.from({ length: Math.round((scale().max - scale().min) / scale().step) + 1 }, (_, i) => scale().min + i * scale().step));
  const bars = createMemo(() => drawsBars(props.values, props.fractions));
  /** Some languages write 800K out in full. */
  const padLeft = createMemo(() => Math.max(PAD.left, 16 + DIGIT * Math.max(...ticks().map((tick) => format(tick).length))));
  const innerWidth = () => Math.max(1, width() - padLeft() - PAD.right);
  const innerHeight = () => Math.max(1, size().height - PAD.top - AXIS - lane());
  const base = () => PAD.top + innerHeight();
  /** Bars stand in the middle of their day; a line runs from edge to edge. */
  const stride = () => innerWidth() / (bars() ? n() : n() - 1);
  const x = (index: number) => padLeft() + (bars() ? index + 0.5 : index) * stride();
  /** Dashed on its own, so a half day doesn't read as a fall. */
  const fading = () => props.live && props.buckets.length > 1;
  const id = `analytics-${Math.random().toString(36).slice(2)}`;

  const blank = () => props.values.every((value) => !value);
  const y = (value: number) => PAD.top + innerHeight() * (1 - (value - scale().min) / (scale().max - scale().min));

  const lineOf = (values: readonly number[]) =>
    curve(
      Array.from({ length: n() }, (_, index) => x(index)),
      Array.from({ length: n() }, (_, index) => y(values[bucketAt(index)] ?? 0)),
    );
  const line = createMemo(() => lineOf(props.values));
  /** Side by side on a day with both, and alone in the middle otherwise. */
  const barOf = (index: number, from: "now" | "before") => {
    const value = props.values[index] ?? 0;
    const before = earlier()?.[index] ?? 0;
    const paired = !!value && !!before;
    const width = Math.max(1, Math.min(18, stride() * (paired ? 0.36 : 0.6)));
    const left = paired ? (from === "now" ? x(index) + 1 : x(index) - width - 1) : x(index) - width / 2;
    return barPath(left, width, y(0), y(from === "now" ? value : before));
  };
  const area = () => `${line()} L${x(n() - 1).toFixed(1)} ${base().toFixed(1)} L${x(0).toFixed(1)} ${base().toFixed(1)} Z`;
  const earlierLine = createMemo(() => (earlier() ? lineOf(earlier()!) : undefined));

  const labels = createMemo(() => {
    const count = props.buckets.length;
    if (count <= 1) return [0];
    const wanted = Math.min(count, Math.max(2, Math.floor(innerWidth() / 90)));
    const step = Math.max(1, Math.round((count - 1) / (wanted - 1)));
    const indexes: number[] = [];
    for (let i = count - 1; i >= 0; i -= step) indexes.unshift(i);
    return indexes;
  });

  /** Posts by the day they went out; neighbouring days share a picture where they'd overlap. */
  const groups = createMemo(() => {
    const list = props.posts;
    if (!list?.length || !width()) return [];
    const days = Math.max(1, Math.ceil((THUMB.width + 6) / stride()));
    // Counted from the latest day, and the earliest group takes what's left over, so none ends up narrow.
    const last = Math.max(0, Math.floor(props.buckets.length / days) - 1);
    const found = new Map<number, AnalyticsPost[]>();
    for (const post of list) {
      const bucket = props.buckets.findIndex((span) => post.postedAt >= span.start && post.postedAt < span.end);
      if (bucket < 0) continue;
      const group = Math.min(last, Math.floor((props.buckets.length - 1 - bucket) / days));
      found.set(group, [...(found.get(group) ?? []), post]);
    }
    return [...found].map(([group, posts]) => ({
      left: x(Math.max(0, props.buckets.length - 1 - group * days - (days - 1) / 2)),
      posts: posts.sort((a, b) => b.views - a.views),
    }));
  });

  createEffect(
    on(
      () => `${props.buckets[0]?.start}:${props.buckets.length}`,
      () => {
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        plot?.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 900, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
      },
    ),
  );

  const move = (event: PointerEvent) => {
    const rect = (event.currentTarget as SVGElement).getBoundingClientRect();
    if (event.clientY - rect.top > base() + AXIS) return setHover(null);
    const position = (event.clientX - rect.left - padLeft()) / stride();
    setHover(Math.max(0, Math.min(n() - 1, bars() ? Math.floor(position) : Math.round(position))));
  };

  const Line = () => (
    <>
      <Show when={earlierLine()}>
        {(d) => <path d={d()} style={morph(d())} fill="none" stroke="var(--plane-chart-muted)" stroke-width="1.5" stroke-dasharray="2 4" stroke-linecap="round" />}
      </Show>
      <g clip-path={`url(#${id}-done)`}>
        <path d={area()} style={morph(area())} fill={`url(#${id}-fill)`} />
        <path d={line()} style={morph(line())} fill="none" stroke="var(--plane-accent-primary)" stroke-width="2" stroke-linejoin="round" />
      </g>
      <Show when={fading()}>
        <path
          clip-path={`url(#${id}-live)`}
          d={line()}
          style={morph(line())}
          fill="none"
          stroke="var(--plane-accent-primary)"
          stroke-width="2"
          stroke-dasharray="4 4"
          opacity="0.75"
        />
      </Show>
    </>
  );

  const morph = (d: string) => `d: path("${d}"); transition: ${glide() ? "d 500ms cubic-bezier(0.22, 1, 0.36, 1)" : "none"};`;

  return (
    <div ref={(element) => observer.observe(element)} class="relative size-full select-none">
      <Show when={!blank() || !props.empty} fallback={<p class="absolute inset-0 grid place-items-center px-4 text-center text-xs text-(--plane-text-tertiary)">{props.empty}</p>}>
        <Show when={width() > 0}>
          <svg
            width={width()}
            height={size().height}
            class="absolute inset-0 block"
            onPointerMove={move}
            onPointerLeave={() => setHover(null)}
            aria-label={props.label}
            role="img"
          >
            <defs>
              <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stop-color="var(--plane-accent-primary)" stop-opacity="0.2" />
                <stop offset="100%" stop-color="var(--plane-accent-primary)" stop-opacity="0" />
              </linearGradient>
              <clipPath id={`${id}-done`}>
                <rect x="0" y="0" width={fading() ? x(n() - 2) : width()} height={size().height} />
              </clipPath>
              <clipPath id={`${id}-live`}>
                <rect x={x(n() - 2)} y="0" width={Math.max(0, width() - x(n() - 2))} height={size().height} />
              </clipPath>
            </defs>

            <For each={ticks()}>
              {(tick) => (
                <g>
                  <line x1={padLeft()} x2={width() - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--plane-border-subtle)" />
                  <text x={padLeft() - 10} y={y(tick)} dy="0.32em" text-anchor="end" class="fill-(--plane-text-tertiary) text-[11px] tabular-nums">
                    {format(tick)}
                  </text>
                </g>
              )}
            </For>

            <Show when={bars() && hover() !== null}>
              <rect x={x(hover()!) - stride() / 2} y={PAD.top} width={stride()} height={innerHeight()} fill="var(--plane-layer-transparent-hover)" />
            </Show>
            <g ref={plot}>
              <Show when={bars()} fallback={<Line />}>
                <For each={props.buckets.map((_, index) => index)}>
                  {(index) => (
                    <>
                      <Show when={earlier()?.[index]}>
                        <path d={barOf(index, "before")} style={morph(barOf(index, "before"))} fill="color-mix(in srgb, var(--plane-chart-muted) 60%, var(--plane-surface-1))" />
                      </Show>
                      <Show when={props.values[index]}>
                        <path
                          d={barOf(index, "now")}
                          style={morph(barOf(index, "now"))}
                          fill="var(--plane-accent-primary)"
                          opacity={fading() && index === props.buckets.length - 1 ? 0.6 : 1}
                        />
                      </Show>
                    </>
                  )}
                </For>
              </Show>
            </g>

            <For each={labels()}>
              {(index, position) => (
                <text
                  x={x(index)}
                  y={base() + 19}
                  text-anchor={bars() ? "middle" : index === 0 ? "start" : index === props.buckets.length - 1 ? "end" : "middle"}
                  class="fill-(--plane-text-tertiary) text-[11px]"
                >
                  {props.axisLabel(props.buckets[index]!, position() ? props.buckets[labels()[position() - 1]!] : undefined)}
                </text>
              )}
            </For>

            <Show when={!bars() && hover() !== null}>
              <line x1={x(hover()!)} x2={x(hover()!)} y1={PAD.top} y2={base()} stroke="var(--plane-border-strong-1)" />
              <circle cx={x(hover()!)} cy={y(props.values[bucketAt(hover()!)] ?? 0)} r="4" fill="var(--plane-accent-primary)" stroke="var(--plane-surface-1)" stroke-width="2" />
            </Show>
          </svg>
        </Show>

        <Index each={groups()}>
          {(group) => <PostMark posts={group().posts} left={group().left} top={base() + AXIS + 2} onOpen={(post) => props.onOpen?.(post)} />}
        </Index>

        <Show when={hover() !== null && hover()! < n() ? { index: hover()! } : null}>
          {(tip) => {
            const at = () => bucketAt(tip().index);
            const left = () => x(tip().index);
            const flip = () => left() > width() - 210;
            const rows = () =>
              (props.rows ?? [])
                .map((row) => ({ platform: row.platform, value: row.values[at()] ?? 0 }))
                .filter((row) => row.value)
                .sort((a, b) => b.value - a.value);
            return (
              <div
                class={cx(CHART_TIP, "top-3 w-46")}
                style={{ left: `${flip() ? left() - 196 : left() + 12}px` }}
              >
                <p class="text-(--plane-text-tertiary)">{props.tooltipLabel(props.buckets[at()]!, at() === props.buckets.length - 1)}</p>
                <TipRow mark={<span class="h-0.5 w-3 rounded-full bg-(--plane-accent-primary)" />} label={props.label} value={format(props.values[at()] ?? 0)} strong />
                <Show when={earlier()}>
                  <TipRow
                    mark={<span class="h-0.5 w-3 bg-[repeating-linear-gradient(90deg,var(--plane-chart-muted)_0_2px,transparent_2px_5px)]" />}
                    label={t("The period before")}
                    value={format(earlier()![at()] ?? 0)}
                  />
                </Show>
                <Show when={rows().length > 1}>
                  <div class="mt-0.5 flex flex-col gap-1.5 border-t border-(--plane-border-subtle) pt-2">
                    <For each={rows()}>
                      {(row) => <TipRow mark={<PlatformLogo id={row.platform.id} class="size-3 rounded-[3px]" />} label={row.platform.name} value={format(row.value)} />}
                    </For>
                  </div>
                </Show>
              </div>
            );
          }}
        </Show>
      </Show>
    </div>
  );
}

export const CHART_TIP = "pointer-events-none absolute z-10 flex flex-col gap-1.5 rounded-lg border border-(--plane-border-strong) bg-popover p-2.5 text-xs shadow-lg";

export function TipRow(props: { mark?: JSX.Element; label: string; value: string; strong?: boolean }) {
  return (
    <span class="flex items-center gap-2">
      <Show when={props.mark}>{(mark) => <span class="grid w-3 shrink-0 place-items-center">{mark()}</span>}</Show>
      <span class="min-w-0 flex-1 truncate text-(--plane-text-tertiary)">{props.label}</span>
      <span class={cx("tabular-nums text-(--plane-text-primary)", props.strong && "font-medium")}>{props.value}</span>
    </span>
  );
}

const MARK = "absolute rounded-[5px] outline-none transition-transform hover:-translate-y-0.5 focus-ring motion-reduce:transition-none";

function PostMark(props: { posts: readonly AnalyticsPost[]; left: number; top: number; onOpen(post: AnalyticsPost): void }) {
  const [open, setOpen] = createSignal(false);
  const place = () => ({ left: `${props.left - THUMB.width / 2}px`, top: `${props.top}px` });
  const first = () => props.posts[0]!;
  const thumb = () => (
    <Show when={first()} keyed>
      {(post) => <PostThumb post={post} class="h-[35px] w-[26px] rounded-[5px] [&_svg]:size-3" />}
    </Show>
  );
  return (
    <Show
      when={props.posts.length > 1}
      fallback={
        <button type="button" class={MARK} style={place()} title={`${first().title}\n${t("{views} views", { views: compactNumber(first().views) })}`} onClick={() => props.onOpen(first())}>
          {thumb()}
        </button>
      }
    >
      <Popover open={open()} onOpenChange={setOpen} placement="top">
        <PopoverTrigger as="button" type="button" class={MARK} style={place()} aria-label={t("{count, plural, one {# post} other {# posts}}", { count: props.posts.length })}>
          {thumb()}
          <span class="absolute -top-1.5 -right-1.5 grid h-[15px] min-w-[15px] place-items-center rounded-full bg-(--plane-layer-3) px-0.5 text-[10px] leading-none text-(--plane-text-primary) tabular-nums ring-2 ring-(--plane-surface-1)">
            {props.posts.length}
          </span>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent class="flex max-h-80 w-72 flex-col overflow-y-auto p-1">
            <For each={props.posts}>
              {(post) => (
                <button
                  type="button"
                  class={ROW}
                  onClick={() => {
                    setOpen(false);
                    props.onOpen(post);
                  }}
                >
                  <PostThumb post={post} />
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class={NAME}>{post.title}</span>
                    <span class={cx(FACTS, "flex items-center gap-1.5")}>
                      <PlatformLogo id={post.platform} class="size-3 rounded-[3px]" />
                      {ago(post.postedAt)}
                    </span>
                  </span>
                  <span class="text-sm tabular-nums text-(--plane-text-primary)">{compactNumber(post.views)}</span>
                </button>
              )}
            </For>
          </PopoverContent>
        </PopoverPortal>
      </Popover>
    </Show>
  );
}
