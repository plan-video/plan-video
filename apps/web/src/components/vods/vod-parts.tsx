/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate, useSearchParams } from "@solidjs/router";
import { Match, Show, Switch, createResource, createSignal } from "solid-js";
import { toast } from "somoto";

import { SCAN_PILL } from "@/components/clips/find-clips";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { momentOf, zonedFormat } from "@/lib/time-zone";
import { clockOf, daysLeft, deletePart, dismissParts, downloadPart, frameOf, lengthOf, type VodPart } from "@/lib/vod-studio";
import { designOf, photosOf, turnOf } from "@/lib/vod-thumbnail";

import { ThumbnailPreview } from "./thumbnail-editor";
import { dayOf, factsOf, publishRoute, settingsOf, sourcesOf, stateOf, useVods } from "./vod-shared";

/** Clip Studio's pill buttons: the page's own (40px), and a smaller one for cards and rows. */
export const PILL_PRIMARY = cx(SCAN_PILL, "bg-primary text-primary-foreground hover:bg-primary/90");
export const PILL_MUTED = cx(SCAN_PILL, "bg-muted text-foreground inset-ring inset-ring-(--plane-border-subtle) hover:bg-(--plane-border-subtle)");
export const PILL_QUIET = cx(SCAN_PILL, "px-3 text-muted-foreground hover:text-foreground");
export const SMALL = "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium outline-none transition-colors focus-ring disabled:pointer-events-none disabled:opacity-50";
export const SMALL_PRIMARY = cx(SMALL, "bg-primary text-primary-foreground hover:bg-primary/90");
export const SMALL_MUTED = cx(SMALL, "bg-muted text-foreground inset-ring inset-ring-(--plane-border-subtle) hover:bg-(--plane-border-subtle)");
export const SMALL_ICON = "grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50";

/** As Find clips names its fields: bright names, quiet hints. */
export const FIELD_LABEL = "text-[13px] font-medium text-(--plane-text-primary)";
export const FIELD_HINT = "text-[13px] text-pretty text-muted-foreground";

export function streamLine(part: Pick<VodPart, "stream">): string {
  const left = daysLeft(part.stream.expiresAt);
  return [
    dayOf(part.stream.createdAt),
    part.stream.seconds ? lengthOf(part.stream.seconds) : "",
    left === null ? "" : left <= 0 ? t("Gone from Twitch") : t("{count, plural, one {Twitch deletes it tomorrow} other {Twitch deletes it in # days}}", { count: left }),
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

const titleOf = (part: VodPart, facts: { part: string }) => part.post?.title || [facts.part, part.label].filter(Boolean).join(" · ") || t("Whole stream");

/** How it's getting on, with when it goes out once that's set. */
const statusOf = (part: VodPart) =>
  [stateOf(part), (part.state === "waiting" || (part.state === "done" && !part.cleared_at)) && part.post ? whenOf(part) : ""].filter(Boolean).join(" · ");

/** A frame from the middle of a stretch of the broadcast, the stream's own picture until it comes. */
export function StretchFrame(props: { vod: string; start: number; end: number; fallback: string | null; dim?: boolean }) {
  const [frame] = createResource(
    () => ({ vod: props.vod, at: Math.round((props.start + props.end) / 2) }),
    ({ vod, at }) => frameOf(vod, at).catch(() => null),
  );
  const src = () => (frame.state === "ready" ? frame() : null) ?? props.fallback;
  return (
    <Show when={src()}>
      {(url) => <img src={url()} alt="" referrerpolicy="no-referrer" class={cx("absolute inset-0 size-full object-cover", props.dim && "opacity-50")} />}
    </Show>
  );
}

/** A part still to publish shows the thumbnail it would go out with; the rest show their stretch's frame. */
function PartFrame(props: { part: VodPart }) {
  const vods = useVods();
  const settings = () => settingsOf(vods.channel());
  const drawn = () => (props.part.state === "suggested" || props.part.state === "failed") && settings().thumbnail !== null;
  return (
    <>
      <StretchFrame vod={props.part.vod} start={props.part.start_s} end={props.part.end_s} fallback={props.part.stream.thumb ?? null} dim={props.part.state === "dismissed"} />
      <Show when={drawn()}>
        <ThumbnailPreview
          design={designOf(settings().thumbnail)}
          input={{
            facts: factsOf(props.part, vods.channel(), vods.parts()),
            sources: sourcesOf(props.part.vod, props.part.start_s, props.part.end_s),
            photos: photosOf(settings().pictures).map((one) => one.id),
            turn: turnOf(props.part, vods.parts()),
          }}
          class="absolute inset-0 size-full rounded-none bg-transparent"
        />
      </Show>
    </>
  );
}

/** The badges over a card's picture: where in the stream, and how long. */
export function StretchBadges(props: { start: number; end: number }) {
  return (
    <>
      <span class="absolute top-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
        {clockOf(props.start)} – {clockOf(props.end)}
      </span>
      <span class="absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">{lengthOf(props.end - props.start)}</span>
    </>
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

function Actions(props: { part: VodPart; onEdit?: () => void }) {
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
        <Show when={props.onEdit}>
          {(edit) => (
            <button type="button" class={SMALL_ICON} aria-label={t("Change its start and end")} title={t("Change its start and end")} onClick={() => edit()()}>
              <Icon name="edit-video" class="size-4" />
            </button>
          )}
        </Show>
        <button type="button" class={SMALL_ICON} disabled={actions.busy()} aria-label={t("Dismiss")} title={t("Dismiss")} onClick={() => actions.dismiss(true)}>
          <Icon name="close-remove-small" class="size-4" />
        </button>
      </Match>
      <Match when={props.part.state === "waiting"}>
        <button type="button" class={SMALL_MUTED} disabled={actions.busy()} onClick={actions.stop}>
          {t("Stop")}
        </button>
      </Match>
      <Match when={props.part.state === "done"}>
        <button type="button" class={SMALL_MUTED} onClick={actions.calendar}>
          {t("Calendar")}
        </button>
        <Show when={!props.part.cleared_at}>
          <button type="button" class={SMALL_ICON} aria-label={t("Download")} title={t("Download")} onClick={actions.download}>
            <Icon name="download" class="size-4" />
          </button>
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
export function VodPartCard(props: { part: VodPart; onEdit?: () => void }) {
  const vods = useVods();
  const facts = () => factsOf(props.part, vods.channel(), vods.parts());
  return (
    <article class="flex min-w-0 flex-col gap-3">
      <div class="relative aspect-video overflow-hidden rounded-xl bg-(--plane-layer-3)">
        <PartFrame part={props.part} />
        <StretchBadges start={props.part.start_s} end={props.part.end_s} />
        <Show when={props.part.state === "cutting"}>
          <Progress part={props.part} class="absolute inset-x-2 bottom-2 mr-14" />
        </Show>
      </div>
      <div class="flex min-w-0 items-start gap-3 px-0.5">
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium text-foreground" title={titleOf(props.part, facts())}>
            {titleOf(props.part, facts())}
          </p>
          <p class={cx("mt-0.5 truncate text-xs tabular-nums", props.part.state === "failed" ? "text-destructive" : "text-muted-foreground")}>{statusOf(props.part)}</p>
        </div>
        <div class="flex shrink-0 items-center gap-0.5">
          <Actions part={props.part} onEdit={props.onEdit} />
        </div>
      </div>
    </article>
  );
}
