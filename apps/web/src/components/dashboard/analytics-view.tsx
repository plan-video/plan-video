/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import { Portal } from "solid-js/web";

import { eventsInDays, hydrateCalendar } from "@/components/calendar/store";
import { shiftDay } from "@/components/calendar/utils";
import { PlatformLogo, Segmented } from "@/components/publish/controls";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { AnalyticsArt } from "@/components/dashboard/empty-art";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import { sampleAudience, sampleFound, searchedFor, topSearch, type Audience } from "@/lib/analytics-audience";
import { nextSteps, usualRatio } from "@/lib/analytics-next";
import { countedIn, loadCounted, loadPostDays, syncAnalytics, syncState } from "@/lib/analytics-sync";
import { cx } from "@/lib/cva";
import { msg, rich, t } from "@/lib/i18n";
import { ENOUGH_POSTS, WEEKDAY_NAMES, postingTimes } from "@/lib/posting-times";
import { loadQueueSlots } from "@/lib/queue-slots";
import {
  ANALYTICS_METRICS,
  ANALYTICS_PLATFORMS,
  DAY_MS,
  INTERVALS,
  analyticsReport,
  analyticsSources,
  change,
  compactNumber,
  defaultInterval,
  earlierBuckets,
  earlierSeries,
  engagement,
  engagementChange,
  followersOf,
  fullNumber,
  intervalsFor,
  percent,
  postTimeline,
  postsBetween,
  samplePostDays,
  signedNumber,
  subscribersIn,
  totals,
  type AnalyticsMetric,
  type AnalyticsPlatform,
  type AnalyticsPlatformId,
  type AnalyticsPost,
  type AnalyticsSource,
  type Totals,
} from "@/lib/social-analytics";
import { accountLabel, loadSocialConnections, socialConnections } from "@/lib/social-connections";
import { dayKeyAt, momentOf, zonedFormat } from "@/lib/time-zone";

import { CHART_TIP, TipRow, TrendChart, drawsBars } from "./analytics-chart";
import { BestPostRow, BestPosts, BestTimesAhead, BestTimesPanel, NextSteps, SlotRow, ViewsByNetwork, bestSlots, tooSoon, useBestSlots, type BestPost } from "./analytics-overview";
import { Delta, FACTS, NAME, NumberStrip, PANEL, PANELS, PanelTitle, PostThumb, WeekGrid, ago, axisLabel, hourLabel, platform, shortDate, times, tooltipLabel, usualLabel } from "./analytics-parts";
import { AnalyticsRangePicker, compareLabel, resolveRange } from "./analytics-range";
import {
  analyticsHidden,
  analyticsInterval,
  analyticsMetric,
  analyticsRange,
  movePostColumn,
  POST_COLUMNS,
  postColumns,
  postColumnsMoved,
  setAnalyticsInterval,
  setAnalyticsMetric,
  setAnalyticsRange,
  setPostColumns,
  type ChartMetric,
  type PostColumn,
} from "./analytics-state";
import { FoundBy, SearchedFor, WatchCurve } from "./analytics-watch";
import type { AnalyticsSection, DashboardView } from "./types";

const POST_COLUMN_LABELS: Record<PostColumn, string> = {
  views: msg("Views"),
  likes: msg("Likes"),
  comments: msg("Comments"),
  engagement: msg("Engagement"),
};

const CHART_LABELS: Record<ChartMetric, string> = { ...POST_COLUMN_LABELS, posts: msg("Posts"), subscribers: msg("New subscribers") };

const EMPTY_RANGE: Record<ChartMetric, string> = {
  views: msg("No views in this range"),
  likes: msg("No likes in this range"),
  comments: msg("No comments in this range"),
  engagement: msg("No likes or comments in this range"),
  posts: msg("No posts in this range."),
  subscribers: msg("No new subscribers in this range"),
};

const SINCE_POSTED: Record<AnalyticsMetric, string> = {
  views: msg("Views since it went out"),
  likes: msg("Likes since it went out"),
  comments: msg("Comments since it went out"),
};

const SECTION_LABELS: Record<AnalyticsSection, string> = {
  overview: msg("Overview"),
  posts: msg("Posts"),
  platforms: msg("Platforms"),
  times: msg("Best times"),
};

/** Even rows on wide screens, however many networks there are. */
const PLATFORM_COLUMNS: Record<number, string> = {
  1: "@3xl:grid-cols-1!",
  3: "@7xl:grid-cols-3",
  4: "@7xl:grid-cols-4",
  5: "@7xl:grid-cols-5",
  6: "@7xl:grid-cols-3",
};

const TIMES_DAYS = 182;
const PLANNED_DAYS = 7;

/** Panels one above the other, with a hairline between. */
const SPLIT = "flex flex-col divide-y divide-(--plane-border-subtle)";

const asPercent = (value: number) => percent(value, value && value < 0.1 ? 1 : 0);

export function DashboardAnalyticsView(props: { section: AnalyticsSection; onSection(view: DashboardView): void }) {
  const auth = useAuth();
  const [opened, setOpened] = createSignal<AnalyticsPost | null>(null);
  createEffect(on(() => props.section, () => setOpened(null), { defer: true }));

  createEffect(() => loadSocialConnections(auth.user()?.id));
  createEffect(() => syncAnalytics(auth.user()?.id, socialConnections()));
  createEffect(() => loadQueueSlots(auth.ownerId()));
  const [calendarReady, setCalendarReady] = createSignal(false);
  onMount(() => void Promise.resolve(hydrateCalendar()).then(() => setCalendarReady(true)));

  const range = analyticsRange;
  const metric = analyticsMetric;
  const span = createMemo(() => resolveRange(range()));
  // Networks send whole days, so nothing is shown hour by hour.
  const intervals = createMemo(() => {
    const list = INTERVALS.filter((item) => item.id !== "hour" && intervalsFor(span()).includes(item.id));
    return list.length ? list : INTERVALS.filter((item) => item.id === "day");
  });
  const interval = createMemo(() => {
    const choice = analyticsInterval();
    if (choice && intervals().some((item) => item.id === choice)) return choice;
    const fallback = defaultInterval(span());
    return fallback === "hour" ? "day" : fallback;
  });
  const sources = createMemo(() => analyticsSources(socialConnections(), { sample: auth.isGuest() }));
  const report = createMemo(() => analyticsReport(span(), interval(), sources()));
  const shown = createMemo(() => {
    const list = sources().filter((source) => !analyticsHidden().has(source.key));
    return list.length ? list : sources();
  });
  const shownKeys = createMemo(() => new Set(shown().map((source) => source.key)));
  const active = createMemo(() => ANALYTICS_PLATFORMS.filter((item) => shown().some((source) => source.platform === item.id)));
  const shownOf = (id: AnalyticsPlatformId) => shown().filter((source) => source.platform === id);

  const sumOf = (rows: Record<string, Totals>, list: readonly AnalyticsSource[]) => totals(list.map((source) => rows[source.key] ?? ZERO_TOTALS));
  const seriesOf = (list: readonly AnalyticsSource[]) =>
    report().buckets.map((_, index) => totals(list.map((source) => report().series[source.key]?.[index] ?? ZERO_TOTALS)));
  const current = createMemo(() => sumOf(report().totals, shown()));
  const previous = createMemo(() => sumOf(report().previous, shown()));
  const perPlatform = createMemo(() =>
    active()
      .map((item) => ({
        platform: item,
        totals: sumOf(report().totals, shownOf(item.id)),
        previous: sumOf(report().previous, shownOf(item.id)),
        daily: seriesOf(shownOf(item.id)),
        accounts: shownOf(item.id)
          .filter((source) => source.account)
          .map((source) => ({ source, totals: report().totals[source.key] ?? ZERO_TOTALS, previous: report().previous[source.key] ?? ZERO_TOTALS, daily: seriesOf([source]) }))
          .sort((a, b) => b.totals.views - a.totals.views),
      }))
      .sort((a, b) => b.totals.views - a.totals.views),
  );

  const posts = createMemo(() => report().posts.filter((post) => shownKeys().has(post.source)));
  const history = createMemo(() => {
    const now = Date.now();
    return postsBetween(shown(), { start: now - TIMES_DAYS * DAY_MS, end: now }, now);
  });
  const usual = (post: AnalyticsPost) => usualRatio(post, history());

  // Asked only where older posts show.
  const counting = createMemo(() => (props.section === "overview" || props.section === "platforms" ? shown().filter((source) => source.platform === "youtube" && source.account && !source.sample) : []));
  createEffect(() => {
    for (const source of counting()) loadCounted(auth.user()?.id, source.account!, span());
  });
  const countedOf = (post: AnalyticsPost) => (post.networkId && post.platform === "youtube" ? countedIn(post.source.slice("youtube:".length), span())?.videos.get(post.networkId) : undefined);
  const older = createMemo(() => {
    const list = counting();
    if (!list.length) return [];
    return postsBetween(list, { start: 0, end: span().start }).flatMap((post) => {
      const counted = countedOf(post);
      return counted ? [{ post, counted }] : [];
    });
  });
  const watchedOf = (post: AnalyticsPost) => (post.platform === "youtube" && !post.networkId ? sampleAudience(post).watched : countedOf(post)?.watched);
  const found = createMemo(() => {
    const guest = shown().filter((source) => source.platform === "youtube" && source.sample);
    if (guest.length) return [sampleFound(sumOf(report().totals, guest).views, posts().filter((post) => post.platform === "youtube"))];
    return counting().flatMap((source) => countedIn(source.account!, span())?.found ?? []);
  });

  const loading = createMemo(() => sources().some((source) => syncState(source.key) === "loading"));
  const failures = createMemo(() =>
    sources().flatMap((source) => {
      const state = syncState(source.key);
      return state && state !== "loading" ? [{ source, message: state }] : [];
    }),
  );
  const waiting = () => loading() || counting().some((source) => !countedIn(source.account!, span()));
  const bestBy = (id: AnalyticsMetric): BestPost[] =>
    [
      ...posts().map((post) => ({ post, value: post[id], usual: id === "views" ? usual(post) : undefined, watched: watchedOf(post) })),
      ...older().map(({ post, counted }) => ({ post, value: counted[id], watched: counted.watched, older: true })),
    ]
      .filter((row: BestPost) => !row.older || row.value)
      .sort((a, b) => b.value - a.value || b.post.postedAt - a.post.postedAt);
  const mostViewed = createMemo(() => (props.section === "platforms" ? bestBy("views") : []));
  const timesSection = () => props.section === "times";
  const ranged = () => !opened() && sources().length > 0 && !timesSection();
  const compared = () => compareLabel(range());
  const bucketLabel = (index: number) => {
    const { buckets, live } = report();
    const date = tooltipLabel(buckets[index]!, interval());
    return live && index === buckets.length - 1 ? t("{date}, so far", { date }) : date;
  };

  return (
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <DashboardPageHeader
        crumbs={
          opened()
            ? [
                { label: t(SECTION_LABELS[props.section]), icon: "analytics", onClick: () => setOpened(null) },
                { label: opened()!.title },
              ]
            : undefined
        }
      >
        <Show when={opened() && postLink(opened()!)}>
          {(href) => {
            const label = () => t("Open on {network}", { network: platform(opened()!.platform).name });
            return (
              <a
                href={href()}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label()}
                class="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
              >
                <span class="max-md:hidden">{label()}</span>
                <Icon name="external-link" class="size-3.5" />
              </a>
            );
          }}
        </Show>
        <Show when={loading() && !opened()}>
          <span role="status" class="text-xs text-(--plane-text-placeholder)">
            {t("Loading your numbers…")}
          </span>
        </Show>
        <Show when={ranged() && intervals().length > 1 && props.section === "overview"}>
          <Segmented
            label={t("Interval")}
            options={intervals().map((item) => ({ ...item, label: t(item.label) }))}
            value={interval()}
            onChange={setAnalyticsInterval}
            class="shrink-0"
          />
        </Show>
        <Show when={ranged()}>
          <AnalyticsRangePicker value={range()} onChange={setAnalyticsRange} />
        </Show>
      </DashboardPageHeader>

      <div class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <Show when={opened()}>
          {(post) => <PostAnalytics post={post()} peers={posts()} onOpen={setOpened} />}
        </Show>
        <Show when={!opened()}>
          <div class="@container flex min-h-full w-full flex-col gap-px">
            <For each={failures()}>
              {(failure) => (
                <div class={cx(PANEL, "flex items-center gap-2.5 py-1.5 pr-2 pl-4 text-xs max-md:pl-3")}>
                  <Icon name="alert-warning" class="size-4 shrink-0 text-(--plane-text-tertiary)" />
                  <p class="min-w-0 flex-1 truncate text-(--plane-text-tertiary)" title={t(failure.message)}>
                    <span class="text-(--plane-text-primary)">
                      {platform(failure.source.platform).name}
                      {failure.source.handle ? ` ${accountLabel(failure.source)}` : ""}
                    </span>
                    {" "}
                    {t(failure.message)}
                  </p>
                  <Button variant="ghost" onClick={() => props.onSection("connections")}>
                    {t("Open Connections")}
                  </Button>
                </div>
              )}
            </For>

            <Show when={sources().length > 0 && props.section === "overview"}>
              <Overview />
            </Show>

            <Show when={sources().length > 0 && props.section === "posts"}>
              <PostsTable posts={posts()} usual={usual} onOpen={setOpened} />
            </Show>

            <Show when={sources().length > 0 && props.section === "platforms"}>
              <div class={cx(PANELS, "flex-[1_0_auto] grid-cols-1 border-(--plane-border-subtle) first:border-t @3xl:grid-cols-2 @3xl:[&>:last-child:nth-child(odd)]:col-span-2 @7xl:[&>:last-child:nth-child(odd)]:col-span-1", PLATFORM_COLUMNS[perPlatform().length])}>
                <For each={perPlatform()}>
                  {(row) => (
                    <PlatformCard
                      row={row}
                      share={perPlatform().length > 1 && current().views ? row.totals.views / current().views : undefined}
                      compared={compared()}
                      live={report().live}
                      dayLabel={bucketLabel}
                      best={mostViewed().filter((item) => item.post.platform === row.platform.id)}
                      waiting={waiting()}
                      onOpen={setOpened}
                    />
                  )}
                </For>
              </div>
            </Show>

            <Show when={sources().length > 0 && timesSection()}>
              <BestTimes posts={history()} />
            </Show>

            <Show when={!sources().length}>
              <div class="flex flex-col items-center gap-4 px-4 pt-8 text-center">
                <AnalyticsArt />
                <div class="flex flex-col gap-1">
                  <h2 class="text-sm font-medium text-foreground">{t("No numbers yet")}</h2>
                  <p class="max-w-md text-xs text-muted-foreground">
                    {t(
                      "Connect YouTube, TikTok, Instagram, Facebook or Threads to see its views, likes and comments here. Other networks show up once plan.video can read their numbers.",
                    )}
                  </p>
                </div>
                <Button class="px-3" onClick={() => props.onSection("connections")}>
                  {t("Open Connections")}
                </Button>
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  );

  function Overview() {
    const slots = useBestSlots();
    const daily = createMemo(() => seriesOf(shown()));
    const earlier = createMemo(() => earlierSeries(report().buckets, shown()));
    const length = () => Math.min(span().end, Date.now()) - span().start;
    const earlierPosts = createMemo(() => postsBetween(shown(), { start: span().start - length(), end: span().start }));

    const inBuckets = (list: readonly AnalyticsPost[], back = 0) =>
      report().buckets.map((bucket) => list.filter((post) => post.postedAt >= bucket.start - back && post.postedAt < bucket.end - back).length);
    const joined = createMemo(() => subscribersIn(report().buckets, shown()));
    const joinedBefore = createMemo(() => subscribersIn(earlierBuckets(report().buckets), shown()) ?? []);
    const added = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);
    /** Subscribers go when the accounts shown don't count them, and the chart falls back to views. */
    const drawn = (): ChartMetric => (metric() === "subscribers" && !joined() ? "views" : metric());
    const pick = (rows: readonly Totals[]) => {
      const id = drawn();
      return id === "posts" || id === "subscribers" ? [] : rows.map((row) => (id === "engagement" ? engagement(row) : row[id]));
    };
    const values = () => (drawn() === "posts" ? inBuckets(posts()) : drawn() === "subscribers" ? joined()! : pick(daily()));
    const before = () => (drawn() === "posts" ? inBuckets(earlierPosts(), length()) : drawn() === "subscribers" ? joinedBefore() : pick(earlier()));
    const bars = () => drawsBars(values(), drawn() === "engagement");
    const networks = createMemo(() =>
      active()
        .filter((item) => drawn() !== "subscribers" || item.id === "youtube")
        .map((item) => {
          const list = shownOf(item.id);
          const own = posts().filter((post) => post.platform === item.id);
          const sum = sumOf(report().totals, list);
          const id = drawn();
          const subscribers = id === "subscribers" ? (subscribersIn(report().buckets, list) ?? []) : [];
          return {
            platform: item,
            views: sum.views,
            values: id === "posts" ? inBuckets(own) : id === "subscribers" ? subscribers : pick(seriesOf(list)),
            total: id === "posts" ? own.length : id === "subscribers" ? added(subscribers) : id === "engagement" ? engagement(sum) : sum[id],
          };
        })
        .sort((a, b) => b.views - a.views),
    );
    const format = (value: number) => (drawn() === "engagement" ? asPercent(value) : compactNumber(value));

    const best = createMemo(() => bestBy(metric() === "likes" || metric() === "comments" ? (metric() as AnalyticsMetric) : "views"));

    const planned = createMemo(() => {
      const now = Date.now();
      const today = dayKeyAt(now);
      const days = Array.from({ length: PLANNED_DAYS + 1 }, (_, offset) => shiftDay(today, offset));
      return eventsInDays(days)
        .filter((event) => event.status === "scheduled" && !event.paused && (momentOf(event.day, event.allDay ? "23:59" : event.start)?.getTime() ?? 0) > now)
        .map((event) => event.platforms);
    });
    const bestHours = createMemo(() => bestSlots(history()));
    const searched = createMemo(() => searchedFor(found()).length > 0);
    const foundShown = createMemo(() => found().some((item) => item.sources.length));
    const middle = () => bestHours().length > 0 || foundShown() || waiting();
    // An account whose numbers are missing would read as one nobody posts to.
    const steps = createMemo(() =>
      loading() || failures().length || !calendarReady()
        ? []
        : nextSteps({
            posts: posts(),
            history: history(),
            older: older().map(({ post, counted }) => ({ post, views: counted.views })),
            search: topSearch(searchedFor(found()), shown().map((source) => source.handle ?? "")),
            views: current().views,
            slots: bestHours(),
            queued: slots.queued,
            planned: planned(),
            enoughPosts: ENOUGH_POSTS,
          }),
    );

    return (
      <>
        <NumberStrip
          cells={[
            ...ANALYTICS_METRICS.map((item) => ({
              id: item.id,
              label: t(item.label),
              value: current()[item.id],
              format: compactNumber,
              delta: change(current()[item.id], previous()[item.id]),
            })),
            {
              id: "engagement",
              label: t("Engagement"),
              value: engagement(current()),
              format: (value: number) => percent(value, 1),
              delta: engagementChange(current(), previous()),
              title: t("Likes and comments for every view"),
            },
            {
              id: "posts",
              label: t("Posts"),
              value: posts().length,
              format: (value: number) => fullNumber(Math.round(value)),
              delta: change(posts().length, earlierPosts().length),
            },
            ...(joined()
              ? [
                  {
                    id: "subscribers",
                    label: t("New subscribers"),
                    value: added(joined()!),
                    format: signedNumber,
                    delta: change(added(joined()!), added(joinedBefore())),
                    title: t("On YouTube, less those who left. It counts them a day or two late."),
                  },
                ]
              : []),
          ]}
          selected={drawn()}
          onSelect={(id) => setAnalyticsMetric(id as ChartMetric)}
          compared={compared()}
        />

        <section class={cx(PANEL, "flex min-h-90 flex-[3_1_22.5rem] flex-col pb-3 @5xl:max-h-150")}>
          <div class="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-1.5 px-4 pt-3.5 pb-1 text-xs max-md:px-3">
            <div class="flex items-center gap-4 text-(--plane-text-tertiary)">
              <span class="flex items-center gap-2">
                <span class={cx("bg-(--plane-accent-primary)", bars() ? "size-2 rounded-[2px]" : "h-0.5 w-3.5 rounded-full")} />
                {t("This period")}
              </span>
              <Show when={before().some((value) => value)}>
                <span class="flex items-center gap-2" title={compared()}>
                  <span class={bars() ? "size-2 rounded-[2px] bg-(--plane-chart-muted) opacity-50" : "h-0.5 w-3.5 bg-[repeating-linear-gradient(90deg,var(--plane-chart-muted)_0_2px,transparent_2px_6px)]"} />
                  {t("The period before")}
                </span>
              </Show>
            </div>
            <div class="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">
              <For each={networks()}>
                {(row) => (
                  <span
                    class="flex items-center gap-1.5 tabular-nums"
                    classList={{ "text-(--plane-text-primary)": !!row.total, "text-(--plane-text-tertiary)": !row.total }}
                    title={row.platform.id === "youtube" ? row.platform.name : t("{network} counts each post on the day it went out", { network: row.platform.name })}
                  >
                    <PlatformLogo id={row.platform.id} class="size-3.5 rounded-[3px]" />
                    {format(row.total)}
                  </span>
                )}
              </For>
            </div>
          </div>
          <div class="relative min-h-0 flex-1">
            <div class="absolute inset-0">
              <TrendChart
                label={t(CHART_LABELS[drawn()])}
                buckets={report().buckets}
                live={report().live}
                values={values()}
                earlier={before()}
                rows={networks()}
                posts={posts()}
                onOpen={setOpened}
                format={format}
                fractions={drawn() === "engagement"}
                empty={t(EMPTY_RANGE[drawn()])}
                axisLabel={(bucket, last) => axisLabel(bucket, interval(), last)}
                tooltipLabel={(bucket, last) =>
                  last && report().live ? t("{date}, so far", { date: tooltipLabel(bucket, interval()) }) : tooltipLabel(bucket, interval())
                }
              />
            </div>
          </div>
        </section>

        <div class={cx(PANELS, "flex-[1_0_auto] grid-cols-1 @3xl:grid-cols-2", middle() && "@5xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]")}>
          <BestPosts
            rows={best()}
            count={posts().length}
            shown={bestHours().length && foundShown() ? 8 : 6}
            onOpen={setOpened}
            onSeeAll={() => props.onSection("analytics-posts")}
            class="@max-5xl:order-2"
          />
          <Show when={middle()}>
            <section class={cx(PANEL, SPLIT, "@max-5xl:order-3 md:@max-5xl:pb-12")}>
              <Show when={bestHours().length}>
                <BestTimesPanel slots={bestHours()} onOpen={() => props.onSection("analytics-times")} />
              </Show>
              <Show when={foundShown()}>
                <FoundBy title={t("How people find you")} found={found()} shown={bestHours().length ? 5 : undefined} />
              </Show>
              <Show when={!bestHours().length && searched()}>
                <SearchedFor found={found()} shown={5} />
              </Show>
            </section>
          </Show>
          <section class={cx(PANEL, SPLIT, "@max-5xl:order-1 @5xl:pb-12", middle() && "@3xl:@max-5xl:col-span-2")}>
            <Show when={steps().length}>
              <NextSteps steps={steps()} onOpenPost={setOpened} onSection={props.onSection} />
            </Show>
            <Show when={active().length > 1}>
              <ViewsByNetwork rows={perPlatform().map((row) => ({ platform: row.platform, views: row.totals.views }))} onOpen={() => props.onSection("analytics-platforms")} />
            </Show>
            <Show when={bestHours().length && searched()}>
              <SearchedFor found={found()} shown={4} />
            </Show>
            <Show when={!bestHours().length && !waiting()}>
              <BestTimesAhead posts={history()} />
            </Show>
          </section>
        </div>
      </>
    );
  }
}

const ZERO_TOTALS: Totals = { views: 0, likes: 0, comments: 0 };

const TIP_WIDTH = 184;

/** A line without axes: pointing at it gives the day's numbers. */
function Sparkline(props: {
  label: string;
  values: readonly number[];
  /** The last value is today's, still coming in: dashed, so it doesn't read as a fall. */
  live?: boolean;
  tip(index: number): JSX.Element;
}) {
  const id = `spark-${Math.random().toString(36).slice(2)}`;
  const [hover, setHover] = createSignal<{ index: number; width: number } | null>(null);
  /** A single day is drawn as a level line. */
  const last = () => Math.max(1, props.values.length - 1);
  const points = createMemo(() => {
    const min = Math.min(...props.values);
    const span = Math.max(...props.values) - min || 1;
    return Array.from({ length: last() + 1 }, (_, index) => {
      const value = props.values[Math.min(index, props.values.length - 1)] ?? 0;
      return { x: (index / last()) * 100, y: 28 - ((value - min) / span) * 24 };
    });
  });
  const lineOf = (list: readonly { x: number; y: number }[]) => list.map(({ x, y }, index) => `${index ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
  const fading = () => props.live && props.values.length > 1;
  const done = () => (fading() ? points().slice(0, -1) : points());
  const move = (event: PointerEvent) => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setHover({ index: Math.max(0, Math.min(last(), Math.round(((event.clientX - rect.left) / rect.width) * last()))), width: rect.width });
  };
  const hovered = createMemo(() => {
    const at = hover();
    const point = at && points()[at.index];
    if (!point) return null;
    return { ...point, index: Math.min(at.index, props.values.length - 1), left: Math.max(0, Math.min(at.width - TIP_WIDTH, (point.x / 100) * at.width - TIP_WIDTH / 2)) };
  });

  return (
    <Show when={props.values.some(Boolean)} fallback={<span class="h-14 border-b border-(--plane-border-subtle) max-md:hidden" />}>
      <div class="relative -my-2 touch-pan-y py-2 select-none" onPointerDown={move} onPointerMove={move} onPointerLeave={() => setHover(null)} onPointerCancel={() => setHover(null)}>
        <div class="relative h-14">
          <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="block size-full overflow-visible" role="img" aria-label={props.label}>
            <defs>
              <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stop-color="var(--plane-accent-primary)" stop-opacity="0.16" />
                <stop offset="100%" stop-color="var(--plane-accent-primary)" stop-opacity="0" />
              </linearGradient>
            </defs>
            <path d={`${lineOf(done())} L${done().at(-1)!.x.toFixed(2)} 32 L0 32 Z`} fill={`url(#${id})`} />
            <path d={lineOf(done())} fill="none" stroke="var(--plane-accent-primary)" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
            <Show when={fading()}>
              <path d={lineOf(points().slice(-2))} fill="none" stroke="var(--plane-accent-primary)" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.75" vector-effect="non-scaling-stroke" />
            </Show>
          </svg>
          <Show when={hovered()}>
            {(at) => (
              <>
                <span class="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-(--plane-border-strong-1)" style={{ left: `${at().x}%` }} />
                <span
                  class="pointer-events-none absolute size-2 -translate-1/2 rounded-full bg-(--plane-accent-primary) ring-2 ring-(--plane-surface-1)"
                  style={{ left: `${at().x}%`, top: `${(at().y / 32) * 100}%` }}
                />
                <div class={cx(CHART_TIP, "top-full mt-2")} style={{ left: `${at().left}px`, width: `${TIP_WIDTH}px` }}>
                  {props.tip(at().index)}
                </div>
              </>
            )}
          </Show>
        </div>
      </div>
    </Show>
  );
}

type AccountRow = { source: AnalyticsSource; totals: Totals; previous: Totals; daily: readonly Totals[] };

const COLUMN_DRAG_START_PX = 4;
const COLUMN_GLIDE: KeyframeAnimationOptions = { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)", composite: "add" };

function glideFrom(cell: HTMLElement, shift: number) {
  // "add" stacks on a glide still running, so quick moves in a row never jump.
  cell.animate([{ transform: `translateX(${shift}px)` }, { transform: "translateX(0)" }], COLUMN_GLIDE);
}

function PostsTable(props: {
  posts: readonly AnalyticsPost[];
  usual(post: AnalyticsPost): number | undefined;
  onOpen(post: AnalyticsPost): void;
}) {
  const [sort, setSort] = createSignal<PostColumn>("views");
  const [drag, setDrag] = createSignal<{ id: PostColumn; ghost: number; drop: number; line: number; lineShown: boolean; lineSlides: boolean } | null>(null);
  const draggingId = createMemo(() => drag()?.id);
  const score = (post: AnalyticsPost) => (sort() === "engagement" ? engagement(post) : post[sort() as AnalyticsMetric]);
  const sorted = createMemo(() => [...props.posts].sort((a, b) => score(b) - score(a)));
  const cell = (id: PostColumn) =>
    `w-20 shrink-0 text-right text-sm tabular-nums transition-opacity motion-reduce:transition-none ${sort() === id ? "font-medium text-(--plane-text-primary)" : "text-(--plane-text-tertiary)"} ${draggingId() === id ? "opacity-30" : ""}`;
  const cellText = (post: AnalyticsPost, id: PostColumn) => (id === "engagement" ? percent(engagement(post)) : compactNumber(post[id]));

  let table: HTMLDivElement | undefined;
  let dragged = false;
  const headers = () => [...table!.querySelectorAll<HTMLElement>("button[data-post-column]")];

  const arrange = (next: readonly PostColumn[], ghost?: { id: PostColumn; left: number }) => {
    const before = postColumns();
    if (next.every((id, index) => id === before[index])) return;
    setPostColumns(next);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [first, second] = headers();
    const step = second!.offsetLeft - first!.offsetLeft;
    for (const item of table!.querySelectorAll<HTMLElement>("[data-post-column]")) {
      const id = item.dataset.postColumn as PostColumn;
      const box = item.getBoundingClientRect();
      if (box.bottom < 0 || box.top > innerHeight) continue;
      const shift = ghost?.id === id && item.localName === "button" ? ghost.left - item.offsetLeft : (before.indexOf(id) - next.indexOf(id)) * step;
      if (shift) glideFrom(item, shift);
    }
  };

  let stopDrag: (() => void) | undefined;
  onCleanup(() => stopDrag?.());

  const startDrag = (event: PointerEvent, id: PostColumn) => {
    dragged = false;
    // A finger on the header scrolls the table sideways instead.
    if (event.button !== 0 || event.pointerType === "touch") return;
    const button = event.currentTarget as HTMLElement;
    const startX = event.clientX;
    const grab = startX - button.getBoundingClientRect().left;
    const pointerId = event.pointerId;
    const lefts = headers().map((header) => header.offsetLeft);
    const step = lefts[1]! - lefts[0]!;

    const update = (clientX: number) => {
      const x = clientX - table!.getBoundingClientRect().left;
      const from = postColumns().indexOf(id);
      const drop = Math.max(0, Math.min(lefts.length, Math.round((x - lefts[0]!) / step)));
      const before = drag();
      const lineShown = drop !== from && drop !== from + 1;
      setDrag({
        id,
        ghost: Math.max(lefts[0]!, Math.min(lefts.at(-1)!, x - grab)),
        drop,
        line: lineShown ? lefts[0]! + drop * step : (before?.line ?? lefts[0]!),
        lineShown,
        // Only between two spots it's visible at: otherwise it jumps while hidden, then fades in.
        lineSlides: lineShown && !!before?.lineShown,
      });
    };
    const finish = (commit: boolean) => {
      stopDrag?.();
      const state = drag();
      setDrag(null);
      if (commit && state) arrange(movePostColumn(postColumns(), state.id, state.drop), { id: state.id, left: state.ghost });
    };
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      if (!drag() && Math.abs(move.clientX - startX) < COLUMN_DRAG_START_PX) return;
      dragged = true;
      update(move.clientX);
    };
    const onUp = (up: PointerEvent) => up.pointerId === pointerId && finish(true);
    const onCancel = (cancel: PointerEvent) => cancel.pointerId === pointerId && finish(false);
    const onKey = (key: KeyboardEvent) => {
      if (key.key === "Escape" && drag()) {
        key.preventDefault();
        key.stopPropagation();
        finish(false);
      }
    };
    stopDrag = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      stopDrag = undefined;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
  };

  const nudge = (event: KeyboardEvent, id: PostColumn) => {
    if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    const from = postColumns().indexOf(id);
    const to = event.key === "ArrowLeft" ? from - 1 : from + 2;
    if (to < 0 || to > POST_COLUMNS.length) return;
    const button = event.currentTarget as HTMLElement;
    arrange(movePostColumn(postColumns(), id, to));
    button.focus();
  };

  return (
    <section class={cx(PANEL, "flex flex-1 flex-col")}>
      <Show when={props.posts.length} fallback={<p class="grid flex-1 place-items-center py-12 text-center text-xs text-(--plane-text-tertiary)">{t("No posts in this range.")}</p>}>
        <div class="overflow-x-auto">
          <div ref={table} class="relative flex min-w-[40rem] flex-col">
            <div class="flex items-center gap-3 border-b border-(--plane-border-subtle) px-4 py-2 text-xs text-(--plane-text-tertiary) max-md:px-3">
              <span class="flex min-w-0 flex-1 items-center gap-2">
                {t({ message: "Post", context: "noun" })}
                <Show when={postColumnsMoved(postColumns())}>
                  <button
                    type="button"
                    class="-my-1 h-6 rounded-md px-1.5 hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                    onClick={(event) => {
                      const viaKeyboard = !event.detail;
                      arrange(POST_COLUMNS);
                      if (viaKeyboard) headers()[0]?.focus();
                    }}
                  >
                    {t("Reset columns")}
                  </button>
                </Show>
              </span>
              <For each={postColumns()}>
                {(id) => (
                  <button
                    type="button"
                    data-post-column={id}
                    aria-pressed={sort() === id}
                    aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                    class={`-mx-1.5 -my-1 flex h-6 w-23 shrink-0 cursor-grab items-center justify-end gap-0.5 rounded-md px-1.5 text-right transition-opacity select-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring motion-reduce:transition-none ${sort() === id ? "text-foreground" : ""} ${draggingId() === id ? "opacity-30" : ""}`}
                    onPointerDown={(event) => startDrag(event, id)}
                    onKeyDown={(event) => nudge(event, id)}
                    onClick={(event) => {
                      if (dragged && event.detail) return;
                      setSort(id);
                    }}
                  >
                    <Show when={sort() === id}>
                      <Icon name="arrow-top" class="size-3.5 rotate-180" />
                    </Show>
                    {t(POST_COLUMN_LABELS[id])}
                  </button>
                )}
              </For>
            </div>
            <Show when={drag()}>
              {(state) => (
                <>
                  <span
                    aria-hidden="true"
                    class={`pointer-events-none absolute inset-y-0 left-0 z-10 w-px bg-(--plane-accent-primary) duration-150 ease-out motion-reduce:transition-none ${state().lineSlides ? "transition-[opacity,transform]" : "transition-opacity"}`}
                    style={{ transform: `translateX(${state().line}px)`, opacity: state().lineShown ? 1 : 0 }}
                  />
                  <span
                    aria-hidden="true"
                    class={`pointer-events-none absolute top-1 left-0 z-20 flex w-23 justify-end`}
                    style={{ transform: `translateX(${state().ghost}px)` }}
                  >
                    <span class="flex h-6 items-center gap-0.5 rounded-md bg-popover px-1.5 text-xs whitespace-nowrap text-foreground shadow-lg ring-1 ring-(--plane-border-strong)">
                      <Show when={sort() === state().id}>
                        <Icon name="arrow-top" class="size-3.5 rotate-180" />
                      </Show>
                      {t(POST_COLUMN_LABELS[state().id])}
                    </span>
                  </span>
                  <Portal>
                    <div class="fixed inset-0 z-50 cursor-grabbing" />
                  </Portal>
                </>
              )}
            </Show>
            <For each={sorted()}>
              {(post) => {
                const ratio = () => props.usual(post);
                return (
                  <button
                    type="button"
                    class="flex w-full items-center gap-3 px-4 py-1.5 text-left outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) focus-ring -outline-offset-2 max-md:px-3"
                    onClick={() => props.onOpen(post)}
                  >
                    <div class="flex min-w-0 flex-1 items-center gap-3">
                      <PostThumb post={post} />
                      <span class="flex min-w-0 flex-col gap-0.5">
                        <span class={NAME}>{post.title}</span>
                        <span class="flex min-w-0 items-center gap-1.5">
                          <PlatformLogo id={post.platform} class="size-3 rounded-[3px]" />
                          <span class={FACTS}>
                            {[post.handle && accountLabel(post), ago(post.postedAt), ratio() !== undefined && usualLabel(ratio()!)].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                      </span>
                    </div>
                    <For each={postColumns()}>
                      {(id) => (
                        <span data-post-column={id} class={cell(id)}>
                          {cellText(post, id)}
                        </span>
                      )}
                    </For>
                  </button>
                );
              }}
            </For>
          </div>
        </div>
      </Show>
    </section>
  );
}

const NETWORK_BEST = 3;

function PlatformCard(props: {
  row: { platform: AnalyticsPlatform; totals: Totals; previous: Totals; daily: readonly Totals[]; accounts: readonly AccountRow[] };
  share: number | undefined;
  compared: string;
  live: boolean;
  dayLabel(index: number): string;
  best: readonly BestPost[];
  waiting: boolean;
  onOpen(post: AnalyticsPost): void;
}) {
  const accounts = () => props.row.accounts;
  const handle = () => (accounts().length > 1 ? t("{count, plural, one {# account} other {# accounts}}", { count: accounts().length }) : accounts().map((account) => accountLabel(account.source)).join());
  const quiet = () => !props.row.totals.views && !props.row.totals.likes && !props.row.totals.comments;
  const stats = () => [
    { label: t("Likes"), value: compactNumber(props.row.totals.likes) },
    { label: t("Comments"), value: compactNumber(props.row.totals.comments) },
    { label: t("Engagement"), value: percent(engagement(props.row.totals), 2) },
  ];
  /** Only Instagram, Facebook and Threads report followers. */
  const followers = () => {
    const known = props.row.accounts.map((account) => followersOf(account.source.key)).filter((count): count is number => count !== null);
    return known.length ? known.reduce((sum, count) => sum + count, 0) : null;
  };
  const tip = (index: number) => {
    const day = () => props.row.daily[index] ?? ZERO_TOTALS;
    return (
      <>
        <p class="text-(--plane-text-tertiary)">{props.dayLabel(index)}</p>
        <TipRow label={t("Views")} value={compactNumber(day().views)} strong />
        <TipRow label={t("Likes")} value={compactNumber(day().likes)} />
        <TipRow label={t("Comments")} value={compactNumber(day().comments)} />
        <Show when={accounts().length > 1 && day().views}>
          <div class="mt-0.5 flex flex-col gap-1.5 border-t border-(--plane-border-subtle) pt-2">
            <For each={accounts()}>{(account) => <TipRow label={accountLabel(account.source)} value={compactNumber(account.daily[index]?.views ?? 0)} />}</For>
          </div>
        </Show>
      </>
    );
  };
  const block = "border-t border-(--plane-border-subtle) p-4 max-md:p-3";
  return (
    <section class={cx(PANEL, "@container flex flex-col")}>
      <div class="flex flex-col gap-3 p-4 max-md:p-3">
        <div class="flex min-w-0 items-center gap-2">
          <PlatformLogo id={props.row.platform.id} class="size-5 rounded-md" />
          <h2 class="shrink-0 text-sm font-medium text-foreground">{props.row.platform.name}</h2>
          <span class="min-w-0 flex-1 truncate text-xs text-muted-foreground">{handle()}</span>
          <Show when={followers() !== null}>
            <span class="shrink-0 text-xs tabular-nums text-muted-foreground">{t("{count} followers", { count: compactNumber(followers()!) })}</span>
          </Show>
        </div>
        <div class="flex items-end gap-2">
          <span class={cx("text-[26px] leading-none font-medium tracking-[-0.02em] tabular-nums", quiet() ? "text-muted-foreground" : "text-foreground")}>
            {compactNumber(props.row.totals.views)}
          </span>
          <span class="min-w-0 flex-1 truncate text-xs leading-4 tabular-nums text-muted-foreground">
            {t("views")}
            <Show when={props.share}>
              <span class="@max-[17rem]:hidden"> · {t("{percent} of all", { percent: percent(props.share!, 0) })}</span>
            </Show>
          </span>
          <span title={props.compared}>
            <Delta value={change(props.row.totals.views, props.row.previous.views)} />
          </span>
        </div>
        <Sparkline label={t("Views")} values={props.row.daily.map((day) => day.views)} live={props.live} tip={tip} />
      </div>
      <div class={cx(block, "grid grid-cols-3 gap-3 py-3")}>
        <For each={stats()}>
          {(stat) => (
            <div class="flex min-w-0 flex-col">
              <span class="truncate text-xs text-muted-foreground">{stat.label}</span>
              <span class={cx("text-sm tabular-nums", quiet() ? "text-muted-foreground" : "text-foreground")}>{quiet() ? "–" : stat.value}</span>
            </div>
          )}
        </For>
      </div>
      <Show when={accounts().length > 1}>
        <div class={cx(block, "flex flex-col gap-1.5 py-3")}>
          <For each={accounts()}>
            {(account) => (
              <div class="flex items-center gap-2 text-xs">
                <span class="min-w-0 flex-1 truncate text-foreground">{accountLabel(account.source)}</span>
                <span class="tabular-nums text-muted-foreground">{t("{views} views", { views: compactNumber(account.totals.views) })}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
      <div class="flex flex-col border-t border-(--plane-border-subtle) pb-2">
        <PanelTitle title={t("Best posts")} />
        <Show when={props.best.length} fallback={<p class="px-4 pb-2 text-xs text-muted-foreground max-md:px-3">{props.waiting ? "" : t("No posts in this range.")}</p>}>
          <div class="flex flex-col px-2 max-md:px-1">
            <For each={props.best.slice(0, NETWORK_BEST)}>{(row) => <BestPostRow row={row} onOpen={props.onOpen} logoless />}</For>
          </div>
        </Show>
      </div>
    </section>
  );
}

function postLink(post: AnalyticsPost) {
  if (post.url) return post.url;
  if (!post.networkId) return undefined;
  if (post.platform === "youtube") return `https://www.youtube.com/watch?v=${encodeURIComponent(post.networkId)}`;
  if (post.platform === "tiktok" && post.handle) return `https://www.tiktok.com/@${encodeURIComponent(post.handle)}/video/${encodeURIComponent(post.networkId)}`;
  return undefined;
}

const postedDate = zonedFormat({ weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }, "en");

const POST_BY_POST: Record<AnalyticsMetric, string> = {
  views: msg("Views, post by post"),
  likes: msg("Likes, post by post"),
  comments: msg("Comments, post by post"),
};

const MOST_BARS = 24;

function PostAnalytics(props: { post: AnalyticsPost; peers: readonly AnalyticsPost[]; onOpen(post: AnalyticsPost): void }) {
  const auth = useAuth();
  const [metric, setMetric] = createSignal<AnalyticsMetric>("views");
  const [days, setDays] = createSignal<ReadonlyMap<number, Totals>>(new Map());
  const [audience, setAudience] = createSignal<Audience>();
  const [state, setState] = createSignal<"loading" | "ready" | string>("loading");
  /** TikTok reports a video's totals and nothing per day. */
  const counted = () => props.post.platform === "youtube";
  createEffect(
    on(
      () => props.post,
      (post) => {
        setDays(new Map());
        setAudience(undefined);
        if (!counted()) return;
        if (!post.networkId) {
          setDays(samplePostDays(post));
          setAudience(sampleAudience(post));
          setState("ready");
          return;
        }
        setState("loading");
        loadPostDays(auth.user()?.id, post).then(
          (loaded) => {
            if (props.post !== post) return;
            setDays(loaded.days);
            setAudience(loaded.audience);
            setState("ready");
          },
          (error: unknown) => {
            if (props.post === post) setState(error instanceof Error ? error.message : msg("Couldn't load this post's days."));
          },
        );
      },
    ),
  );
  const timeline = createMemo(() => postTimeline(days(), props.post.postedAt));
  const item = () => platform(props.post.platform);
  const siblings = createMemo(() => {
    const list = props.peers.filter((post) => post.source === props.post.source);
    // An older post opened from the Overview went out before the range its peers are from.
    return (list.some((post) => post.id === props.post.id) ? list : [...list, props.post]).sort((a, b) => a.postedAt - b.postedAt);
  });
  const typical = createMemo(() => {
    const list = props.peers.filter((post) => post.id !== props.post.id && post.platform === props.post.platform);
    if (!list.length) return undefined;
    const row = totals(list);
    const count = list.length;
    return { views: row.views / count, likes: row.likes / count, comments: row.comments / count };
  });
  const note = () => {
    const current = state();
    if (current === "loading") return t("Loading its days from {network}", { network: item().name });
    return t(current);
  };
  const foundShown = () => !!audience()?.sources.length;
  const compared = () => (
    <PostsCompared post={props.post} posts={siblings()} metric={metric()} network={item().name} onOpen={props.onOpen} />
  );

  return (
    <div class="@container flex min-h-full w-full flex-col gap-px">
      <NumberStrip
        cells={[
          ...ANALYTICS_METRICS.map((entry) => ({
            id: entry.id,
            label: t(entry.label),
            value: props.post[entry.id],
            format: compactNumber,
            delta: typical() ? change(props.post[entry.id], typical()![entry.id]) : undefined,
          })),
          {
            id: "engagement",
            label: t("Engagement"),
            value: engagement(props.post),
            still: true,
            format: (value: number) => (props.post.views ? percent(value, 2) : "—"),
            delta: typical() ? engagementChange(props.post, typical()!) : undefined,
            title: t("Likes and comments for every view"),
          },
        ]}
        selected={metric()}
        onSelect={(id) => setMetric(id as AnalyticsMetric)}
        compared={t("Compared with your other {network} posts in this range", { network: item().name })}
      />

      <div class={cx(PANELS, "min-h-90 grid-cols-1 border-t border-(--plane-border-subtle) @4xl:grid-cols-[minmax(0,1fr)_20rem]")}>
        <Show when={counted()} fallback={compared()}>
          <section class={cx(PANEL, "flex flex-col")}>
            <PanelTitle title={t(SINCE_POSTED[metric()])}>
              <Show when={state() !== "ready"}>
                <span class="pr-2 text-xs text-(--plane-text-tertiary)">{note()}</span>
              </Show>
            </PanelTitle>
            <div class="relative min-h-75 flex-1"><div class="absolute inset-0"><TrendChart
              label={t(POST_COLUMN_LABELS[metric()])}
              empty={state() === "ready" ? t("Nothing counted yet") : undefined}
              buckets={timeline().buckets}
              live={timeline().live}
              values={timeline().series.map((row) => row[metric()])}
              axisLabel={(bucket, before) => axisLabel(bucket, timeline().interval, before)}
              tooltipLabel={(bucket, last) =>
                last && timeline().live ? t("{date}, so far", { date: tooltipLabel(bucket, timeline().interval) }) : tooltipLabel(bucket, timeline().interval)
              }
            /></div></div>
          </section>
        </Show>
        <PostCard post={props.post} />
      </div>

      <Show when={counted()}>
        <div class={cx(PANELS, "flex-1 grid-cols-1", foundShown() && "@4xl:grid-cols-[minmax(0,1fr)_28rem]")}>
          <Show when={audience()?.curve.length ? audience() : undefined} fallback={state() === "loading" ? <div class={cx(PANEL, "min-h-75")} /> : compared()}>
            {(watched) => (
              <section class={cx(PANEL, "flex flex-col pb-3")}>
                <PanelTitle title={t("Where people stop watching")}>
                  <Show when={watched().watched}>
                    <span class="shrink-0 pr-2 text-xs text-(--plane-text-tertiary)">
                      {rich("<figure>{percent}</figure> watched on average", { percent: percent(watched().watched!, 0), figure: (text) => <span class="text-(--plane-text-primary)">{text}</span> })}
                    </span>
                  </Show>
                </PanelTitle>
                <div class="relative min-h-75 flex-1"><div class="absolute inset-0"><WatchCurve audience={watched()} /></div></div>
              </section>
            )}
          </Show>
          <Show when={foundShown()}>
            <section class={cx(PANEL, SPLIT, "md:pb-12")}>
              <FoundBy title={t("How people found it")} found={[audience()!]} />
              <Show when={audience()!.searches.length}>
                <SearchedFor found={[audience()!]} shown={8} />
              </Show>
            </section>
          </Show>
        </div>
      </Show>
    </div>
  );
}

function PostCard(props: { post: AnalyticsPost }) {
  const item = () => platform(props.post.platform);
  return (
    <section class={cx(PANEL, "flex flex-col")}>
      <PostThumb post={props.post} class="m-3 mb-0 min-h-56 flex-1 rounded-lg" />
      <div class="flex flex-col gap-3 px-4 pt-3 pb-3.5">
        <p class="line-clamp-3 text-sm text-foreground">{props.post.title}</p>
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-xs">
          <dt class="text-muted-foreground">{t("Account")}</dt>
          <dd class="flex min-w-0 items-center gap-1.5 text-foreground">
            <PlatformLogo id={props.post.platform} class="size-3.5 shrink-0 rounded-sm" />
            <span class="truncate">{accountLabel(props.post) || item().name}</span>
          </dd>
          <dt class="text-muted-foreground">{t("Posted")}</dt>
          <dd class="truncate text-foreground tabular-nums">{postedDate.format(props.post.postedAt)}</dd>
        </dl>
      </div>
    </section>
  );
}

function PostsCompared(props: {
  post: AnalyticsPost;
  posts: readonly AnalyticsPost[];
  metric: AnalyticsMetric;
  network: string;
  onOpen(post: AnalyticsPost): void;
}) {
  const value = (post: AnalyticsPost) => post[props.metric];
  const shown = createMemo(() => {
    const all = props.posts;
    if (all.length <= MOST_BARS) return all;
    const at = Math.max(0, all.findIndex((post) => post.id === props.post.id));
    const start = Math.max(0, Math.min(all.length - MOST_BARS, at - Math.floor(MOST_BARS / 2)));
    return all.slice(start, start + MOST_BARS);
  });
  const others = () => props.posts.filter((post) => post.id !== props.post.id);
  const average = () => (others().length ? others().reduce((sum, post) => sum + value(post), 0) / others().length : 0);
  const top = () => Math.max(1, ...shown().map(value), average());
  const rank = () => 1 + others().filter((post) => value(post) > value(props.post)).length;
  const ratio = () => (average() ? value(props.post) / average() : undefined);
  const height = (amount: number) => `${(amount / top()) * 100}%`;

  return (
    <section class={cx(PANEL, "flex flex-1 flex-col")}>
      <PanelTitle title={t(POST_BY_POST[props.metric])}>
        <Show when={others().length}>
          <span class="shrink-0 pr-2 text-xs text-(--plane-text-tertiary) tabular-nums">
            {t("#{rank} of {count}", { rank: rank(), count: props.posts.length })}
            <Show when={ratio() !== undefined}>
              {" · "}
              {t("{ratio}× your average", { ratio: times(ratio()!) })}
            </Show>
          </span>
        </Show>
      </PanelTitle>
      <Show
        when={others().length}
        fallback={
          <p class="grid flex-1 place-items-center px-4 py-16 text-center text-xs text-muted-foreground">
            {t("Nothing to set it against yet: it's the only {network} post on this account in this range.", { network: props.network })}
          </p>
        }
      >
        <div class="flex flex-1 flex-col px-4 pt-4 pb-3">
          <div class="relative flex min-h-52 flex-1 items-end gap-1.5">
            <div class="pointer-events-none absolute inset-x-0 border-t border-dashed border-muted-foreground/50" style={{ bottom: height(average()) }} />
            <For each={shown()}>
              {(post) => {
                const open = () => post.id === props.post.id;
                return (
                  <button
                    type="button"
                    aria-current={open() ? "true" : undefined}
                    aria-label={`${post.title}: ${fullNumber(value(post))}`}
                    title={`${post.title}\n${fullNumber(value(post))}`}
                    class="group relative flex min-w-1 flex-1 items-end justify-center self-stretch rounded-sm focus-ring"
                    onClick={() => !open() && props.onOpen(post)}
                  >
                    <span
                      class="block min-h-0.5 w-full max-w-12 rounded-t-sm transition-[height,background-color] duration-300"
                      classList={{ "bg-primary": open(), "bg-(--plane-chart-muted) group-hover:bg-muted-foreground": !open() }}
                      style={{ height: height(value(post)) }}
                    />
                  </button>
                );
              }}
            </For>
          </div>
          <div class="mt-2 flex gap-1.5 text-[11px] text-muted-foreground tabular-nums">
            <For each={shown()}>
              {(post, index) => (
                <span class="min-w-1 flex-1 truncate text-center">
                  {index() === 0 || index() === shown().length - 1 || post.id === props.post.id ? shortDate.format(post.postedAt) : ""}
                </span>
              )}
            </For>
          </div>
        </div>
      </Show>
    </section>
  );
}

function BestTimes(props: { posts: readonly AnalyticsPost[] }) {
  const reading = createMemo(() => postingTimes(props.posts));
  const slots = createMemo(() => bestSlots(props.posts));
  const enough = () => slots().length > 0;
  const top = <T extends { posts: number; medianViews: number }>(rows: readonly T[]) => [...rows].filter((row) => row.posts).sort((a, b) => b.medianViews - a.medianViews)[0];
  const bestDay = () => top(reading().weekdays);
  const bestHour = () => top(reading().hours);
  const text = (value: string | undefined) => () => (enough() && value ? value : t("Not yet"));

  return (
    <Show
      when={props.posts.length}
      fallback={
        <div class={cx(PANEL, "grid flex-1 place-items-center px-4 py-12 text-center text-xs text-(--plane-text-tertiary)")}>
          {t("No posts in the last six months yet. Once you've posted a few times, this shows which days and hours do best.")}
        </div>
      }
    >
      <NumberStrip
        cells={[
          { id: "day", label: t("Best day"), value: 0, format: text(bestDay() && t(WEEKDAY_NAMES[bestDay()!.day]!)) },
          { id: "hour", label: t("Best hour"), value: 0, format: text(bestHour() && hourLabel(bestHour()!.hour)) },
          {
            id: "median",
            label: t("Typical views then"),
            value: enough() ? (bestDay()?.medianViews ?? 0) : 0,
            format: (value) => (enough() ? compactNumber(value) : "–"),
            title: t("The middle post's views on your best day: half did better, half did worse"),
          },
          {
            id: "posts",
            label: t("Posts read"),
            value: props.posts.length,
            format: (value) => fullNumber(Math.round(value)),
            title: t("Your posts from the last six months, in your time zone"),
          },
        ]}
      />

      <Show when={enough()} fallback={<p class={cx(PANEL, "grid flex-1 place-items-center px-6 py-12 text-center text-xs text-(--plane-text-tertiary)")}>{tooSoon(props.posts)}</p>}>
        <section class={cx(PANEL, "flex flex-col")}>
          <PanelTitle title={t("Best time to post")} />
          <WeekGrid slots={slots()} />
        </section>

        <section class={cx(PANEL, "flex flex-1 flex-col pb-3 md:pb-14")}>
          <PanelTitle title={t("Your best slots")} />
          <For each={slots().slice(0, 5)}>{(slot) => <SlotRow slot={slot} long />}</For>
        </section>
      </Show>
    </Show>
  );
}
