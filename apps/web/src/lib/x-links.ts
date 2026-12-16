/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// X bills a post with a link far more, so plans post only a few a month. The publisher has the last word;
// this tells the composer early, so a post isn't scheduled only to fail on X.

import type { PublisherUsage } from "@/lib/publishing";
import { MONTH_MS } from "@/lib/monthly-posts";

// As services/publisher/networks/x.mjs counts them; x-links.test.ts checks the two agree.
const NOT_DOMAINS = new Set(["js", "jsx", "ts", "tsx", "mjs", "cjs", "py", "rb", "rs", "go", "md", "txt", "json", "yml", "yaml", "toml", "css", "html", "htm", "php", "sh", "exe", "zip", "png", "jpg", "jpeg", "gif", "webp", "svg", "mp3", "mp4", "mov", "wav", "pdf", "doc", "docx", "csv"]);
const ADDRESS = /(?:^|[^\p{L}\p{N}_@#$.-])((?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+(\p{L}{2,24}|xn--[a-z0-9-]+))(?=$|[/?#:]|[^\p{L}\p{N}_-])/gu;

export function hasLink(text: string): boolean {
  if (/(?:https?:\/\/|\bwww\.)\S/iu.test(text)) return true;
  for (const [, , ending] of text.matchAll(ADDRESS)) if (!NOT_DOMAINS.has(ending!.toLowerCase())) return true;
  return false;
}

/**
 * When a post with a link going to X at `at` would find the plan's X posts with a link used up: the time
 * they free up, else null. `ahead` are the other X sends with a link already scheduled, which go first.
 */
export function xLinksUsedUntil(usage: Pick<PublisherUsage, "x" | "trial" | "trialUntil">, at: number, ahead: readonly number[]): number | null {
  const { used, most, freesAt } = usage.x.links;
  if (!most) return null;
  const first = ahead.filter((time) => time <= at).sort((a, b) => a - b);
  if (used + first.length < most) return null;
  let until = Math.min(freesAt ? Date.parse(freesAt) : Infinity, first.length ? first[0]! + MONTH_MS : Infinity);
  if (usage.trial) {
    // The plan's full number starts when the trial ends.
    const end = Date.parse(usage.trialUntil ?? "");
    if (!Number.isFinite(end)) return null;
    until = Math.min(until, end);
  }
  return at < until ? until : null;
}
