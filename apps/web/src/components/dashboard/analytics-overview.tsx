/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show } from "solid-js";
import { toast } from "somoto";

import { allPosts } from "@/components/calendar/store";
import { PlatformLogo } from "@/components/publish/controls";
import { usePostActions } from "@/components/publish/post-actions";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import type { NextStep } from "@/lib/analytics-next";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { ENOUGH_POSTS, ENOUGH_VIEWS, WEEKDAY_NAMES, postingTimes, tellsTimes } from "@/lib/posting-times";
import { addQueueSlots, loadQueueSlots, queueSlots } from "@/lib/queue-slots";
import { compactNumber, percent, totals, type AnalyticsPlatform, type AnalyticsPost } from "@/lib/social-analytics";

import { FACTS, NAME, PANEL, PanelTitle, PostThumb, ROW, ShareRow, WeekGrid, ago, dayLabel, hourLabel, platform, queueWeekday, times, usualLabel } from "./analytics-parts";
import type { DashboardView } from "./types";

type Slot = { day: number; hour: number };

export function useBestSlots() {
  const auth = useAuth();
  const queued = (slot: Slot) => queueSlots().some((entry) => entry.weekday === queueWeekday(slot.day) && entry.time === hourLabel(slot.hour));
  const add = (slot: Slot) => {
    const userId = auth.ownerId();
    if (!userId) return;
    loadQueueSlots(userId);
    if (addQueueSlots(userId, [queueWeekday(slot.day)], hourLabel(slot.hour))) toast.success(t("Added to Auto-schedule"));
    else toast.error(t("Auto-schedule is full"));
  };
  return { queued, add, canAdd: () => !!auth.ownerId() };
}

/** The slots worth naming: none until there's enough to tell, and never one that drew nothing. */
export function bestSlots(posts: readonly AnalyticsPost[]) {
  return tellsTimes(posts) ? postingTimes(posts).slots.filter((slot) => slot.medianViews > 0) : [];
}

export function tooSoon(posts: readonly AnalyticsPost[]) {
  if (!posts.length) return t("Once you've posted a few times, your best days and hours show here.");
  if (posts.length >= ENOUGH_POSTS) return t("Best times show once your posts reach {enough} views in all. They have {views} so far.", { enough: ENOUGH_VIEWS, views: totals(posts).views });
  return t("With {count, plural, one {# post} other {# posts}} so far, there's not enough to compare. A few more and your best times show here.", { count: posts.length });
}

export function SlotRow(props: { slot: Slot & { medianViews: number; posts: number }; long?: boolean }) {
  const slots = useBestSlots();
  return (
    <div class="flex min-h-9.5 items-center gap-3 px-4 py-1 max-md:px-3">
      <span class="flex min-w-0 flex-1 items-baseline gap-2">
        <span class={cx(NAME, "shrink-0")}>{t("{day} at {time}", { day: t(WEEKDAY_NAMES[props.slot.day]!), time: hourLabel(props.slot.hour) })}</span>
        <span class={cx(FACTS, "tabular-nums")}>
          {props.long
            ? t("{views} views, {count, plural, one {# post} other {# posts}}", { views: compactNumber(props.slot.medianViews), count: props.slot.posts })
            : t("{views} views", { views: compactNumber(props.slot.medianViews) })}
        </span>
      </span>
      <Show
        when={!slots.queued(props.slot)}
        fallback={
          <span class="flex h-7 shrink-0 items-center gap-1 text-xs text-(--plane-text-tertiary)">
            <Icon name="confirm-check" class="size-4" />
            {t("In Auto-schedule")}
          </span>
        }
      >
        <Button variant="secondary" class="px-2.5" disabled={!slots.canAdd()} title={t("Add to Auto-schedule")} onClick={() => slots.add(props.slot)}>
          {t("Add time")}
        </Button>
      </Show>
    </div>
  );
}

export type BestPost = { post: AnalyticsPost; value: number; usual?: number; /** Share of the video a view saw. */ watched?: number | null; /** Posted before the range: `value` is what it drew in it. */ older?: boolean };

export function BestPostRow(props: { row: BestPost; onOpen(post: AnalyticsPost): void; logoless?: boolean }) {
  return (
    <button type="button" class={ROW} onClick={() => props.onOpen(props.row.post)}>
      <PostThumb post={props.row.post} />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class={NAME}>{props.row.post.title}</span>
        <span class="flex min-w-0 items-center gap-1.5">
          <Show when={!props.logoless}>
            <PlatformLogo id={props.row.post.platform} class="size-3 rounded-[3px]" />
          </Show>
          <span class={FACTS}>
            {[props.row.older ? dayLabel(props.row.post.postedAt) : ago(props.row.post.postedAt), props.row.watched && t("{percent} watched", { percent: percent(props.row.watched, 0) })].filter(Boolean).join(" · ")}
          </span>
        </span>
      </span>
      <span class="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
        <span class="text-sm leading-[18px] font-medium text-(--plane-text-primary)">{compactNumber(props.row.value)}</span>
        <Show when={props.row.older} fallback={<Show when={props.row.usual !== undefined}><span class={FACTS}>{usualLabel(props.row.usual!)}</span></Show>}>
          <span class={FACTS} title={t("Posted before these days, and still being watched")}>{t("Older post")}</span>
        </Show>
      </span>
    </button>
  );
}

export function BestPosts(props: { rows: readonly BestPost[]; count: number; shown: number; onOpen(post: AnalyticsPost): void; onSeeAll(): void; class?: string }) {
  return (
    <section class={cx(PANEL, "flex flex-col", props.class)}>
      <PanelTitle title={t("Best posts")} action={props.count > props.shown ? { label: t("See all {count}", { count: props.count }), onClick: () => props.onSeeAll() } : undefined} />
      <Show when={props.rows.length} fallback={<p class="grid flex-1 place-items-center px-4 py-10 text-center text-xs text-(--plane-text-tertiary)">{t("No posts in this range.")}</p>}>
        <div class="flex flex-col px-2 pb-2 max-md:px-1">
          <For each={props.rows.slice(0, props.shown)}>{(row) => <BestPostRow row={row} onOpen={props.onOpen} />}</For>
        </div>
      </Show>
    </section>
  );
}

export function BestTimesPanel(props: { slots: ReturnType<typeof bestSlots>; onOpen(): void }) {
  return (
    <div class="flex flex-col">
      <PanelTitle title={t("Best times")} action={{ label: t("More"), onClick: () => props.onOpen() }} />
      <WeekGrid slots={props.slots} compact />
      <div class="flex flex-col pt-2 pb-2">
        <For each={props.slots.slice(0, 3)}>{(slot) => <SlotRow slot={slot} />}</For>
      </div>
    </div>
  );
}

/** How far off best times still are. */
export function BestTimesAhead(props: { posts: readonly AnalyticsPost[] }) {
  const byPosts = () => props.posts.length < ENOUGH_POSTS;
  const total = () => (byPosts() ? ENOUGH_POSTS : ENOUGH_VIEWS);
  const count = () => (byPosts() ? props.posts.length : Math.min(ENOUGH_VIEWS, totals(props.posts).views));
  return (
    <div class="flex flex-col pb-4">
      <PanelTitle title={t("Best times")} />
      <div class="flex flex-col gap-2 px-4 pt-1 text-xs max-md:px-3">
        <p class="flex gap-3 text-(--plane-text-tertiary)">
          <span class="min-w-0 flex-1">{byPosts() ? t("Shows once you've posted {count} times", { count: total() }) : t("Shows once your posts reach {count} views", { count: total() })}</span>
          <span class="shrink-0 tabular-nums">{t("{count} of {total}", { count: count(), total: total() })}</span>
        </p>
        <span class="h-1.5 overflow-hidden rounded-full bg-(--plane-fill-subtle)">
          <span class="block h-full rounded-full bg-(--plane-accent-primary)" style={{ width: `${(count() / total()) * 100}%` }} />
        </span>
      </div>
    </div>
  );
}

/** The calendar's copy of a post the network reported, when it went out from here. */
function fromCalendar(post: AnalyticsPost) {
  const id = post.networkId;
  if (!id) return undefined;
  return allPosts().find((item) => {
    const sent = item.deliveries?.[post.platform];
    return !!sent && (sent.publishId === id || (!!sent.url && (sent.url === post.url || sent.url.includes(id))));
  });
}

export function NextSteps(props: { steps: readonly NextStep[]; onOpenPost(post: AnalyticsPost): void; onSection(view: DashboardView): void }) {
  const actions = usePostActions();
  const slots = useBestSlots();

  const see = (post: AnalyticsPost) => ({ label: t("See post"), run: () => props.onOpenPost(post) });
  const words = (step: NextStep): { title: string; line: string; action: { label: string; run(): void } } => {
    switch (step.kind) {
      case "again": {
        const saved = fromCalendar(step.post);
        return {
          title: t("Post “{title}” again", { title: step.post.title }),
          line: t("It got {ratio}× your usual views on {network}.", { ratio: times(step.ratio), network: platform(step.post.platform).name }),
          action: saved ? { label: t("Post again"), run: () => actions.edit(saved, false) } : see(step.post),
        };
      }
      case "time":
        return {
          title: t("Post on {day} at {time}", { day: t(WEEKDAY_NAMES[step.slot.day]!), time: hourLabel(step.slot.hour) }),
          line: t("Your best time, with about {views} views a post. It isn't in Auto-schedule yet.", { views: compactNumber(step.slot.medianViews) }),
          action: { label: t("Add time"), run: () => slots.add(step.slot) },
        };
      case "search":
        return {
          title: t("People find you by searching “{words}”", { words: step.words }),
          line: t("{views} of your {total} views. Make another video about it.", { views: compactNumber(step.views), total: compactNumber(step.total) }),
          action: { label: t("New post"), run: () => props.onSection("new-post") },
        };
      case "older":
        return {
          title: t("“{title}” still brings views", { title: step.post.title }),
          line: t("{views} of your {total} views came from this older post.", { views: compactNumber(step.views), total: compactNumber(step.total) }),
          action: see(step.post),
        };
      case "plan":
        return queueSlots().length
          ? { title: t("Nothing is planned for the next 7 days"), line: t("Add a post and it takes your next open time."), action: { label: t("New post"), run: () => props.onSection("new-post") } }
          : { title: t("Nothing is planned for the next 7 days"), line: t("Pick your times once, and new posts fill them."), action: { label: t("Pick times"), run: () => props.onSection("queue") } };
      case "quiet":
        return {
          title: t("{network} is waiting for a post", { network: platform(step.platform).name }),
          line: t("Nothing went out there for {count, plural, one {# day} other {# days}}.", { count: step.days }),
          action: { label: t("New post"), run: () => props.onSection("new-post") },
        };
      case "more":
        return {
          title: t("{count, plural, one {# more post} other {# more posts}} to see your best times", { count: step.left }),
          line: t("That's enough to compare your days and hours."),
          action: { label: t("New post"), run: () => props.onSection("new-post") },
        };
    }
  };

  return (
    <div class="flex flex-col pb-2">
      <PanelTitle title={t("What to do next")} />
      <For each={props.steps}>
        {(step) => (
          <div class="flex items-center gap-3 px-4 py-2 max-md:px-3">
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class={NAME} title={words(step).title}>{words(step).title}</span>
              <span class="text-xs leading-4 text-(--plane-text-tertiary)">{words(step).line}</span>
            </span>
            <Button variant="secondary" class="px-2.5" onClick={() => words(step).action.run()}>
              {words(step).action.label}
            </Button>
          </div>
        )}
      </For>
    </div>
  );
}

export function ViewsByNetwork(props: { rows: readonly { platform: AnalyticsPlatform; views: number }[]; onOpen(): void }) {
  const total = () => props.rows.reduce((sum, row) => sum + row.views, 0);
  const top = () => Math.max(1, ...props.rows.map((row) => row.views));
  return (
    <div class="flex flex-col pb-3">
      <PanelTitle title={t("Where views came from")} action={{ label: t("Platforms"), onClick: () => props.onOpen() }} />
      <For each={props.rows}>
        {(row) => <ShareRow name={row.platform.name} icon={<PlatformLogo id={row.platform.id} class="size-4 rounded-sm" />} views={row.views} top={top()} total={total()} />}
      </For>
    </div>
  );
}
