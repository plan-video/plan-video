/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate, useSearchParams } from "@solidjs/router";
import { Match, Show, Switch, createResource, createSignal, untrack, type JSX } from "solid-js";
import { toast } from "somoto";

import { EventPopover } from "@/components/calendar/event-popover";
import { statusOf as postStatusOf } from "@/components/calendar/post-hover-card";
import { allPosts, postAsEvent } from "@/components/calendar/store";
import type { SelectedEvent, StoredEvent } from "@/components/calendar/types";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { momentOf, zonedFormat } from "@/lib/time-zone";
import { clockOf, daysLeft, deletePart, dismissParts, downloadPart, frameIfFetched, frameOf, lengthOf, type VodPart } from "@/lib/vod-studio";

import { dayOf, factsOf, publishRoute, stateOf, useVods } from "./vod-shared";

/** The dashboard's buttons, as Clip Studio sizes them: the page's own (36px), and a smaller one for cards and rows. */
const PAGE = "h-9 gap-1.5 px-3.5 text-[14px]";
export const PILL_PRIMARY = buttonVariants({ class: PAGE });
export const PILL_MUTED = buttonVariants({ variant: "secondary", class: PAGE });
export const PILL_QUIET = buttonVariants({ variant: "ghost", class: PAGE });
export const SMALL = "h-8 gap-1.5 px-3 text-[13px]";
export const SMALL_PRIMARY = buttonVariants({ class: SMALL });
export const SMALL_MUTED = buttonVariants({ variant: "secondary", class: SMALL });
export const SMALL_ICON = buttonVariants({ variant: "ghost", size: "icon-square", class: "size-8" });

/** As Find clips names its fields: bright names, quiet hints. */
export const FIELD_LABEL = "text-[13px] font-medium text-(--plane-text-primary)";
export const FIELD_HINT = "text-[13px] text-pretty text-muted-foreground";

export function streamLine(part: Pick<VodPart, "stream">): string {
  const left = daysLeft(part.stream.expiresAt);
  return [
    dayOf(part.stream.createdAt),
    part.stream.seconds ? lengthOf(part.stream.seconds) : "",
    left !== null && left <= 0 ? t("Gone from Twitch") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

const WHEN = zonedFormat({ weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** When the part's video goes public, as it was asked. */
function whenOf(part: VodPart): string {
  const at = part.post?.at;
  if (!at) return t("as soon as it's ready");
  const moment = momentOf(at.day, at.start, at.timeZone);
  return moment ? WHEN.format(moment) : `${at.day} ${at.start}`;
}

/** The stream's length isn't kept for a part made while it was live, when no part is the whole of it. */
const titleOf = (part: VodPart, facts: { part: string }) => part.post?.title || [facts.part, part.label].filter(Boolean).join(" · ") || (part.stream.seconds ? t("Whole stream") : t("Part of the stream"));

/** The post a cut part became, while it's still on the calendar. */
const postOf = (part: VodPart): StoredEvent | undefined => (part.state === "done" && part.post_id ? allPosts().find((post) => post.id === part.post_id) : undefined);

/** How it's getting on, with when it goes out once that's set. Once cut, the post on the calendar says. */
function statusOf(part: VodPart): { text: string; failed: boolean } {
  const post = postOf(part);
  if (post) {
    const status = postStatusOf(postAsEvent(post));
    const moment = momentOf(post.day, post.start, post.timeZone);
    return { text: [status.label, moment ? WHEN.format(moment) : ""].filter(Boolean).join(" · "), failed: status.tone === "failed" };
  }
  const text = [stateOf(part), (part.state === "waiting" || (part.state === "done" && !part.cleared_at)) && part.post ? whenOf(part) : ""].filter(Boolean).join(" · ");
  return { text, failed: part.state === "failed" };
}

/** Over a stream that's still live: how far it has got, and reading on from there. Asked for by hand, as what's open would change under the person. */
export function LiveLine(props: { says: string; onLatest(): Promise<void> }) {
  const [busy, setBusy] = createSignal(false);
  const latest = async () => {
    setBusy(true);
    try {
      await props.onLatest();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="flex items-center gap-3 rounded-xl bg-(--plane-layer-1) py-2 pr-2 pl-3 inset-ring inset-ring-(--plane-border-subtle)">
      <span class="shrink-0 rounded-md bg-destructive px-1.5 py-0.5 text-xs font-medium text-white">{t("Live")}</span>
      <p class="min-w-0 flex-1 text-sm text-muted-foreground tabular-nums">{props.says}</p>
      <button type="button" class={cx(SMALL_MUTED, "shrink-0")} disabled={busy()} onClick={() => void latest()}>
        {t("Get the latest")}
      </button>
    </div>
  );
}

/** A frame from the middle of a stretch of the broadcast, or the stream's own picture if Twitch has none. */
export function StretchFrame(props: { vod: string; start: number; end: number; fallback: string | null; dim?: boolean }) {
  const at = () => Math.round((props.start + props.end) / 2);
  const fetched = () => frameIfFetched(props.vod, at());
  const waited = untrack(fetched) === undefined;
  const [frame] = createResource(
    () => fetched() === undefined && { vod: props.vod, at: at() },
    ({ vod, at }) => frameOf(vod, at).catch(() => null),
  );
  const src = () => {
    const known = fetched();
    if (known !== undefined) return known ?? props.fallback;
    return frame.state === "ready" ? (frame() ?? props.fallback) : null;
  };
  return (
    <Show
      when={src()}
      fallback={
        <Show when={frame.loading}>
          <span class="frame-sweep absolute inset-0 grid place-items-center overflow-hidden bg-(--plane-fill-subtle)">
            <Icon name="spinner-loader" class="size-5 animate-spin text-muted-foreground motion-reduce:animate-none" aria-label={t("Loading…")} />
          </span>
        </Show>
      }
    >
      {(url) => <img src={url()} alt="" referrerpolicy="no-referrer" class={cx("absolute inset-0 size-full object-cover", waited && "frame-in", props.dim && "opacity-50")} />}
    </Show>
  );
}

function PartFrame(props: { part: VodPart }) {
  return <StretchFrame vod={props.part.vod} start={props.part.start_s} end={props.part.end_s} fallback={props.part.stream.thumb ?? null} dim={props.part.state === "dismissed"} />;
}

/** The badges over a card's picture: where in the stream, and how long. */
/** A stretch's length on its picture, as video sites mark a video's; where it sits in the stream goes under it, in words. */
export function LengthBadge(props: { start: number; end: number }) {
  return <span class="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1 py-px text-[11px] font-medium text-white tabular-nums">{lengthOf(props.end - props.start)}</span>;
}

export const stretchOf = (start: number, end: number) => `${clockOf(start)} – ${clockOf(end)}`;

/** A card's other actions, kept behind "…" so its one button you'd press next stands alone. */
export function MoreMenu(props: { children: JSX.Element }) {
  return (
    <DropdownMenu placement="bottom-end">
      <DropdownMenuTrigger as="button" type="button" class={SMALL_ICON} aria-label={t("More")} title={t("More")}>
        <Icon name="more-three-dots-small-horizontal" class="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="min-w-44">{props.children}</DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

/** What can be done with a part, as it stands. */
function useActions(part: () => VodPart) {
  const vods = useVods();
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const [busy, setBusy] = createSignal(false);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      await vods.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    sendable: () => part().state === "suggested" || part().state === "failed",
    publish: () => navigate(publishRoute(part())),
    dismiss: (dismissed: boolean) => void act(() => dismissParts([part().id], dismissed)),
    stop: () =>
      void act(async () => {
        await deletePart(part().id);
        toast(t("Stopped. The stream still counts this month."));
      }),
    calendar: () => setParams({ dashboard: "calendar", tab: undefined, stream: undefined, channel: undefined }),
    download: () => void downloadPart(part().id).catch((error) => toast.error(error instanceof Error ? error.message : String(error))),
  };
}

function Actions(props: { part: VodPart; onEdit?: () => void; onOpenPost?: (anchor: HTMLElement) => void }) {
  const actions = useActions(() => props.part);
  return (
    <Switch>
      <Match when={props.part.state === "dismissed"}>
        <button type="button" class={SMALL_MUTED} disabled={actions.busy()} onClick={() => actions.dismiss(false)}>
          {t("Bring back")}
        </button>
      </Match>
      <Match when={actions.sendable()}>
        <button type="button" class={SMALL_PRIMARY} disabled={actions.busy()} onClick={actions.publish}>
          {props.part.state === "failed" ? t("Try again") : t("Publish")}
        </button>
        <MoreMenu>
          <Show when={props.onEdit}>
            {(edit) => (
              <>
                <DropdownMenuItem tone="neutral" onSelect={() => edit()()}>
                  {t("Change its start and end")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
          </Show>
          <DropdownMenuItem tone="neutral" disabled={actions.busy()} onSelect={() => actions.dismiss(true)}>
            {t("Dismiss")}
          </DropdownMenuItem>
        </MoreMenu>
      </Match>
      <Match when={props.part.state === "waiting"}>
        <button type="button" class={SMALL_MUTED} disabled={actions.busy()} onClick={actions.stop}>
          {t("Stop")}
        </button>
      </Match>
      <Match when={props.part.state === "done"}>
        <Show
          when={props.onOpenPost}
          fallback={
            <button type="button" class={SMALL_MUTED} onClick={actions.calendar}>
              {t("Calendar")}
            </button>
          }
        >
          {(open) => (
            <button type="button" class={SMALL_MUTED} onClick={(event) => open()(event.currentTarget)}>
              {t("Open post")}
            </button>
          )}
        </Show>
        <Show when={!props.part.cleared_at}>
          <MoreMenu>
            <DropdownMenuItem tone="neutral" onSelect={actions.download}>
              {t("Download")}
            </DropdownMenuItem>
          </MoreMenu>
        </Show>
      </Match>
    </Switch>
  );
}

function Progress(props: { part: VodPart; class?: string }) {
  return (
    <span class={cx("block h-1 overflow-hidden rounded-full bg-foreground/10", props.class)}>
      <span class="block h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${Math.max(2, Math.round((props.part.progress ?? 0) * 100))}%` }} />
    </span>
  );
}

/** One video of a stream as a card: its frame, its stretch, how it's getting on, and what can be done with it. */
/** A video's picture; with `onOpen`, pressing it opens the video to watch, cut and put chat on. */
export function VideoFrame(props: { onOpen?: () => void; label?: string; actions?: () => JSX.Element; children: JSX.Element }) {
  // Buttons on the picture show on hover or focus, and always where there's no hover to find them.
  const shown = "opacity-0 transition-opacity duration-150 group-hover/card:opacity-100 group-focus-within/card:opacity-100 pointer-coarse:opacity-100";
  return (
    <Switch fallback={<div class="relative aspect-video overflow-hidden rounded-xl bg-(--plane-layer-3)">{props.children}</div>}>
      <Match when={props.actions}>
        {(actions) => (
          <div class="group/card relative">
            <button type="button" class="relative block aspect-video w-full cursor-pointer overflow-hidden rounded-xl bg-(--plane-layer-3) text-left outline-none focus-ring" aria-label={t("Edit")} onClick={() => props.onOpen?.()}>
              {props.children}
              <span class={cx("pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-linear-to-t from-black/70 to-transparent", shown)} />
            </button>
            <div class={cx("absolute bottom-2 left-2 flex items-center gap-1.5", shown)}>{actions()()}</div>
          </div>
        )}
      </Match>
      <Match when={props.onOpen}>
        {(open) => (
          <button type="button" class="group/frame relative aspect-video cursor-pointer overflow-hidden rounded-xl bg-(--plane-layer-3) text-left outline-none focus-ring" aria-label={props.label ?? t("Edit")} onClick={() => open()()}>
            {props.children}
            <span class="pointer-events-none absolute inset-0 grid place-items-center bg-black/30 opacity-0 transition-opacity duration-150 group-hover/frame:opacity-100 group-focus-visible/frame:opacity-100">
              <span class="rounded-md bg-black/60 px-2.5 py-1 text-xs font-medium text-white">{props.label ?? t("Edit")}</span>
            </span>
          </button>
        )}
      </Match>
    </Switch>
  );
}

export function VodPartCard(props: { part: VodPart; onEdit?: () => void }) {
  const vods = useVods();
  const facts = () => factsOf(props.part, vods.channel(), vods.parts());
  // The same parts the cutting view can still change.
  const editable = () => props.part.state === "suggested" || props.part.state === "failed";
  const post = () => postOf(props.part);
  const [opened, setOpened] = createSignal<SelectedEvent | null>(null);
  const openPost = (anchor: HTMLElement) => {
    const found = post();
    if (found) setOpened({ anchor: anchor.getBoundingClientRect(), event: postAsEvent(found) });
  };
  let frame: HTMLElement | undefined;
  const status = () => statusOf(props.part);
  return (
    <article ref={frame} class="flex min-w-0 flex-col gap-3">
      <VideoFrame onOpen={editable() ? props.onEdit : post() ? () => frame && openPost(frame) : undefined} label={editable() ? undefined : t("Open post")}>
        <PartFrame part={props.part} />
        <LengthBadge start={props.part.start_s} end={props.part.end_s} />
        <Show when={props.part.state === "cutting"}>
          <Progress part={props.part} class="absolute inset-x-2 bottom-2 mr-14" />
        </Show>
      </VideoFrame>
      <div class="flex min-w-0 items-start gap-3 px-0.5">
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium text-foreground" title={titleOf(props.part, facts())}>
            {titleOf(props.part, facts())}
          </p>
          <p class="mt-0.5 truncate text-xs text-muted-foreground tabular-nums" title={props.part.state !== "suggested" ? status().text : undefined}>
            {stretchOf(props.part.start_s, props.part.end_s)}
            <Show when={props.part.state !== "suggested"}>
              {" · "}
              <span class={cx(status().failed && "text-destructive")}>{status().text}</span>
            </Show>
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-0.5">
          <Actions part={props.part} onEdit={props.onEdit} onOpenPost={post() ? openPost : undefined} />
        </div>
      </div>
      <Show when={opened()} keyed>
        {(current) => <EventPopover selected={current} onClose={() => setOpened(null)} />}
      </Show>
    </article>
  );
}
