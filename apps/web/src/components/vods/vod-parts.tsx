/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { statusOf as postStatusOf } from "@/components/calendar/post-hover-card";
import { allPosts, postAsEvent } from "@/components/calendar/store";
import type { StoredEvent } from "@/components/calendar/types";
import { buttonVariants } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { momentOf, zonedFormat } from "@/lib/time-zone";
import { clockOf, type VodPart } from "@/lib/vod-studio";

import { stateOf } from "./vod-shared";

/** The dashboard's buttons, as Clip Studio sizes them. */
const PAGE = "h-9 gap-1.5 px-3.5 text-[14px]";
export const PILL_MUTED = buttonVariants({ variant: "secondary", class: PAGE });
export const PILL_QUIET = buttonVariants({ variant: "ghost", class: PAGE });

export const stretchOf = (start: number, end: number) => `${clockOf(start)} – ${clockOf(end)}`;

const WHEN = zonedFormat({ weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** When the part's video goes public, as it was asked. */
function whenOf(part: VodPart): string {
  const at = part.post?.at;
  if (!at) return t("as soon as it's ready");
  const moment = momentOf(at.day, at.start, at.timeZone);
  return moment ? WHEN.format(moment) : `${at.day} ${at.start}`;
}

/** What a video is called beside its number. The stream's length isn't kept for one made while it was live, when none is the whole of it. */
export const nameOf = (part: Pick<VodPart, "post" | "label" | "stream">, number: number, count: number) =>
  part.post?.title || part.label || (count > 1 ? t("Part {n}", { n: number }) : part.stream.seconds ? t("Whole stream") : t("Part of the stream"));

/** The post a cut part became, while it's still on the calendar. */
export const postOf = (part: VodPart): StoredEvent | undefined => (part.state === "done" && part.post_id ? allPosts().find((post) => post.id === part.post_id) : undefined);

/** How it's getting on: `short` for its card, with a clock when it's the time it goes out, and `long` in full. */
export function statusOf(part: VodPart): { short: string; long: string; clock: boolean; failed: boolean } {
  const post = postOf(part);
  if (post) {
    const status = postStatusOf(postAsEvent(post));
    const moment = momentOf(post.day, post.start, post.timeZone);
    const when = moment ? WHEN.format(moment) : "";
    const failed = status.tone === "failed";
    const ahead = !failed && !!moment && moment.getTime() > Date.now();
    return { short: ahead ? when : status.label, long: [status.label, when].filter(Boolean).join(" · "), clock: ahead, failed };
  }
  const when = (part.state === "waiting" || part.state === "cutting" || (part.state === "done" && !part.cleared_at)) && part.post ? whenOf(part) : "";
  const unsent = part.state === "suggested" && !part.auto && !!part.error;
  return {
    short: part.state === "failed" ? t("Couldn't be cut") : unsent ? t("Couldn't publish by itself") : part.state === "waiting" && when ? when : stateOf(part),
    long: [stateOf(part), when].filter(Boolean).join(" · "),
    clock: part.state === "waiting" && !!part.post?.at,
    failed: part.state === "failed" || unsent,
  };
}
