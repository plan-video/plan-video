/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { Match, Show, Switch, createSignal } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { momentOf, zonedFormat } from "@/lib/time-zone";
import { clockOf, daysLeft, deletePart, dismissParts, downloadPart, lengthOf, type VodPart } from "@/lib/vod-studio";

import { VodPublishDialog } from "./vod-publish";
import { dayOf, factsOf, stateOf, useVods } from "./vod-shared";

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

/** One video of a stream: its stretch, how it's getting on, and what can be done with it. */
export function VodPartRow(props: { part: VodPart; onEdit?: () => void }) {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  const [publishing, setPublishing] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const facts = () => factsOf(props.part, vods.channel(), vods.parts());
  const title = () => props.part.post?.title || [facts().part, props.part.label].filter(Boolean).join(" · ") || t("Whole stream");
  const sendable = () => props.part.state === "suggested" || props.part.state === "failed";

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

  return (
    <div class="flex min-h-14 items-center gap-3 px-3 py-2 max-sm:flex-wrap">
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <p class="truncate text-sm text-foreground">{title()}</p>
        <p class="truncate text-xs text-muted-foreground tabular-nums">
          {clockOf(props.part.start_s)} – {clockOf(props.part.end_s)} · {lengthOf(props.part.end_s - props.part.start_s)}
          <Show when={props.part.label && props.part.post?.title}> · {props.part.label}</Show>
        </p>
      </div>

      <div class="flex min-w-0 shrink-0 flex-col items-end gap-1 text-xs max-sm:order-last max-sm:w-full max-sm:items-start">
        <span class={cx("truncate", props.part.state === "failed" ? "text-destructive" : props.part.state === "suggested" ? "text-muted-foreground" : "text-foreground")}>
          {stateOf(props.part)}
          <Show when={props.part.state === "done" && !props.part.cleared_at}> · {whenOf(props.part)}</Show>
          <Show when={props.part.state === "waiting"}> · {whenOf(props.part)}</Show>
        </span>
        <Show when={props.part.state === "cutting"}>
          <span class="h-1 w-32 overflow-hidden rounded-full bg-(--plane-layer-3)">
            <span class="block h-full rounded-full bg-(--plane-accent-primary) transition-[width]" style={{ width: `${Math.round((props.part.progress ?? 0.02) * 100)}%` }} />
          </span>
        </Show>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <Switch>
          <Match when={props.part.state === "dismissed"}>
            <Button variant="secondary" disabled={busy()} onClick={() => void act(() => dismissParts([props.part.id], false))}>
              {t("Bring back")}
            </Button>
          </Match>
          <Match when={sendable()}>
            <Show when={props.onEdit}>
              {(edit) => (
                <Button variant="ghost" size="icon-square" aria-label={t("Change its start and end")} title={t("Change its start and end")} onClick={() => edit()()}>
                  <Icon name="edit-video" class="size-4" />
                </Button>
              )}
            </Show>
            <Button class="px-3" disabled={busy()} onClick={() => setPublishing(true)}>
              {props.part.state === "failed" ? t("Try again") : t("Publish")}
            </Button>
            <Button variant="ghost" size="icon-square" disabled={busy()} aria-label={t("Dismiss")} title={t("Dismiss")} onClick={() => void act(() => dismissParts([props.part.id], true))}>
              <Icon name="close-remove-small" class="size-4" />
            </Button>
          </Match>
          <Match when={props.part.state === "waiting"}>
            <Button
              variant="ghost"
              disabled={busy()}
              onClick={() =>
                void act(async () => {
                  await deletePart(props.part.id);
                  toast(t("Stopped. The stream still counts this month."));
                })
              }
            >
              {t("Stop")}
            </Button>
          </Match>
          <Match when={props.part.state === "done"}>
            <Button variant="ghost" onClick={() => setParams({ dashboard: "calendar", tab: undefined, stream: undefined, channel: undefined })}>
              {t("Calendar")}
            </Button>
            <Show when={!props.part.cleared_at}>
              <Button variant="ghost" size="icon-square" aria-label={t("Download")} title={t("Download")} onClick={() => void downloadPart(props.part.id).catch((error) => toast.error(error instanceof Error ? error.message : String(error)))}>
                <Icon name="download" class="size-4" />
              </Button>
            </Show>
          </Match>
        </Switch>
      </div>

      <Show when={publishing()}>
        <VodPublishDialog part={props.part} onClose={() => setPublishing(false)} />
      </Show>
    </div>
  );
}
