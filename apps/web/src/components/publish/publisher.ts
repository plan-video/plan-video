/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";
import { toast } from "somoto";

import { allPosts, ensurePostInCloud, hydrateCalendar, isUploading, postFileIds, postFileStates, setDelivery, setEventStatus, setPostCaptions, timeIsUp, uploadProblem } from "@/components/calendar/store";
import type { Delivery, StoredEvent } from "@/components/calendar/types";
import { deliveryRows, rememberRows, settled, type DeliveryRow } from "@/components/publish/deliveries";
import { flushAccountSync } from "@/lib/account-sync";
import { flushPostSync, postSyncProblem, refusedPosts, unsyncedPosts } from "@/lib/post-sync";
import { TOO_MANY_POSTS } from "@/lib/post-sync-core";
import { msg, t } from "@/lib/i18n";
import { requestSend } from "@/lib/publishing";
import { flushTeamSync } from "@/lib/team-sync";
import { activeScope } from "@/lib/workspaces";

import { PUBLISHING_PLATFORMS } from "@/lib/social";
import { failureFix, type FailureFix } from "@/lib/failure-fix";

export { PUBLISHING_PLATFORMS };

const WAIT_MS = 5 * 60_000;

const [running, setRunning] = createSignal<ReadonlySet<string>>(new Set());

export const canPublish = (post: Pick<StoredEvent, "platforms">) =>
  post.platforms.some((id) => PUBLISHING_PLATFORMS.includes(id));

export function deliveriesOf(post: StoredEvent): { platform: string; delivery: Delivery }[] {
  return Object.entries(post.deliveries ?? {}).flatMap(([platform, delivery]) => (delivery ? [{ platform, delivery }] : []));
}

export const hasFailed = (post: StoredEvent) =>
  post.status !== "posted" && deliveriesOf(post).some(({ delivery }) => delivery.state === "failed");
export const isGoingOut = (post: StoredEvent) => deliveriesOf(post).some(({ delivery }) => delivery.state === "sending");

export type HeldBack = { label: string; detail: string };

export function heldBack(post: Pick<StoredEvent, "id" | "status">): HeldBack | null {
  // A draft too: none of these reach the account until there's room.
  if (refusedPosts().get(post.id) === TOO_MANY_POSTS) return { label: t("Not synced"), detail: t(TOO_MANY_POSTS) };
  if (post.status !== "scheduled") return null;
  if ((postSyncProblem() || refusedPosts().has(post.id)) && unsyncedPosts().has(post.id)) {
    return { label: t("Not synced"), detail: t("Your account doesn't have this version yet, so it won't go out as it shows. plan.video keeps trying.") };
  }
  const upload = uploadProblem(post.id);
  if (upload) return { label: t("Not uploaded"), detail: t("Its file hasn't uploaded, so it can't go out with it. {problem}", { problem: t(upload) }) };
  if (isUploading(post.id)) return { label: t("Uploading"), detail: t("Keep this tab open until it's uploaded. The post can't go out without its files.") };
  return null;
}

export const retryLabel = (delivery: Delivery) => (delivery.publishId ? t("Check again") : t("Retry"));

export { OVER_PLAN, overPlan, failureFix, type FailureFix } from "@/lib/failure-fix";

const FIX_ORDER: FailureFix[] = ["reconnect", "edit", "retry"];

/** The failed delivery to act on first: one only a reconnect or a change can fix comes before a plain retry. */
export function failedDelivery(post: StoredEvent): Delivery | undefined {
  const failed = deliveriesOf(post).flatMap(({ delivery }) => (delivery.state === "failed" ? [delivery] : []));
  return failed.sort((a, b) => FIX_ORDER.indexOf(failureFix(a)) - FIX_ORDER.indexOf(failureFix(b)))[0];
}

export const fixLabel = (delivery: Delivery) => ({ reconnect: t("Reconnect"), edit: t("Fix & retry"), retry: retryLabel(delivery) })[failureFix(delivery)];

export type SendResult = "sent" | "failed" | "needs-media" | "busy";

export type PostTexts = { bluesky?: string; linkedin?: string; x?: string; instagram?: string; facebook?: string; threads?: string };

async function lacksMedia(post: StoredEvent, platform: string) {
  if ((platform !== "tiktok" && platform !== "youtube" && platform !== "instagram") || post.deliveries?.[platform]?.publishId) return false;
  const files = await postFileStates(post, platform);
  if (post.files && files.length < postFileIds(post, platform).length) return false;
  return platform === "youtube" ? !files.some((file) => file.kind === "video") : !files.length;
}

export async function sendPost(postId: string, userId: string | undefined, caption?: string, texts: PostTexts = {}): Promise<SendResult> {
  if (running().has(postId)) return "busy";
  await hydrateCalendar();
  const post = allPosts().find((item) => item.id === postId);
  if (!post) return "failed";
  const targets = post.platforms.filter((id) => PUBLISHING_PLATFORMS.includes(id) && post.deliveries?.[id]?.state !== "sent");
  if (!targets.length) return post.platforms.some((id) => PUBLISHING_PLATFORMS.includes(id)) ? "sent" : "failed";
  for (const platform of targets) if (await lacksMedia(post, platform)) return "needs-media";

  setRunning((ids) => new Set(ids).add(postId));
  // In a shared workspace the post is its owner's, and goes out from their accounts.
  const team = activeScope();
  try {
    if (!userId) throw new Error(msg("Sign in before posting."));
    const words = { tiktok: caption, ...texts };
    if (Object.values(words).some((text) => text !== undefined)) setPostCaptions(postId, words);
    for (const platform of targets) {
      const before = post.deliveries?.[platform];
      setDelivery(postId, platform, { state: "sending", attempts: (before?.attempts ?? 0) + 1, at: new Date().toISOString(), publishId: before?.publishId });
    }
    // The publisher reads the post, accounts and file from the server, so they must be synced first.
    if (!(await (team ? flushTeamSync() : flushAccountSync())) || !(await flushPostSync(postId))) {
      if (refusedPosts().get(postId) === TOO_MANY_POSTS) throw new Error(TOO_MANY_POSTS);
      throw new Error(msg("This post isn't saved to your account yet, so plan.video can't send it. Check the connection and try again."));
    }
    if (!(await ensurePostInCloud(postId))) throw new Error(msg("The post's media didn't reach plan.video's storage. Check the connection and try again."));
    const handed = await requestSend<DeliveryRow>(postId, team);
    rememberRows(handed);
    const going = handed.filter((row) => targets.includes(row.platform) && row.state !== "sent" && row.connection_id !== "none");
    const outcome = await settled(going.map((row) => row.id), WAIT_MS);
    const missing = handed.filter((row) => targets.includes(row.platform) && row.connection_id === "none");
    if (!outcome) return missing.length ? "failed" : "sent";
    return missing.length || outcome.some((row) => row.state === "failed") ? "failed" : "sent";
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : msg("plan.video couldn't send it.");
    for (const platform of targets) {
      const before = allPosts().find((item) => item.id === postId)?.deliveries?.[platform];
      setDelivery(postId, platform, { state: "failed", error: message, attempts: before?.attempts ?? 1, at: new Date().toISOString(), publishId: before?.publishId });
    }
    // Scheduled with its time gone by, the publisher would send it once it syncs, after this said it failed. Asking still sends a draft.
    const now = allPosts().find((item) => item.id === postId);
    const stopped = !!now && now.status === "scheduled" && timeIsUp(now) && !deliveryRows(postId).length && !Object.values(now.deliveries ?? {}).some((delivery) => delivery?.state === "sent");
    if (stopped) setEventStatus(postId, "draft");
    toast.error(t("Didn't post it"), {
      description: stopped ? `${t(message)} ${t("It's saved as a draft, so it won't go out by itself.")}` : t(message),
      action: { label: t("Retry"), onClick: () => void sendPost(postId, userId) },
    });
    return "failed";
  } finally {
    setRunning((ids) => {
      const next = new Set(ids);
      next.delete(postId);
      return next;
    });
  }
}
