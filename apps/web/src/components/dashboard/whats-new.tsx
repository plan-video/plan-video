/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show } from "solid-js";

import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { recentChangelog } from "@/lib/changelog-seen";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import type { ChangelogNote } from "@/lib/site";
import { CHANGELOG_URL } from "@/lib/site-links";

const KINDS: Record<ChangelogNote["kind"], { label: string; text: string; dot: string }> = {
  new: {
    label: msg({ message: "New", context: "changelog tag: a new feature" }),
    text: "text-(--plane-accent-primary)",
    dot: "bg-(--plane-accent-primary)",
  },
  improved: {
    label: msg({ message: "Improved", context: "changelog tag: an existing feature got better" }),
    text: "text-emerald-400 [html[data-dashboard-theme=light]_&]:text-emerald-600",
    dot: "bg-emerald-500",
  },
  fixed: {
    label: msg({ message: "Fixed", context: "changelog tag: a bug fix" }),
    text: "text-(--plane-text-tertiary)",
    dot: "bg-(--plane-text-tertiary)",
  },
};

const DAY_MS = 86_400_000;

function dayLabel(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const then = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - then.getTime()) / DAY_MS);
  if (days === 0) return t("Today");
  if (days === 1) return t("Yesterday");
  return new Intl.DateTimeFormat(intlLocale(), {
    weekday: days < 7 ? "long" : undefined,
    day: "numeric",
    month: "short",
    year: then.getFullYear() === today.getFullYear() ? undefined : "numeric",
  }).format(then);
}

const firstSentence = (text: string) => /^.+?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;

/** `seenBefore`: the entry this browser had seen when the list opened, so the ones after it keep their dot. */
export function WhatsNewList(props: { seenBefore: string | null }) {
  const entries = () => recentChangelog() ?? [];
  const days = () => {
    const groups: { date: string; entries: ChangelogNote[] }[] = [];
    for (const entry of entries()) {
      const last = groups.at(-1);
      if (last?.date === entry.date) last.entries.push(entry);
      else groups.push({ date: entry.date, entries: [entry] });
    }
    return groups;
  };
  const unread = (id: string) => {
    if (props.seenBefore === null) return false;
    const seenAt = entries().findIndex((entry) => entry.id === props.seenBefore);
    return seenAt === -1 || entries().findIndex((entry) => entry.id === id) < seenAt;
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 flex-1 overflow-y-auto pb-2">
        <For each={days()}>
          {(day) => (
            <section>
              <h3 class="px-4 pt-3.5 pb-1 text-[11.5px] leading-4 font-medium text-(--plane-text-tertiary)">
                <time datetime={day.date}>{dayLabel(day.date)}</time>
              </h3>
              <ul>
                <For each={day.entries}>
                  {(entry) => (
                    <li class="mx-1.5">
                      <a
                        href={`${CHANGELOG_URL}#${entry.id}`}
                        target="_blank"
                        rel="noopener"
                        class="block rounded-lg px-2.5 pt-2 pb-2.5 outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) focus-visible:bg-(--plane-layer-transparent-hover)"
                      >
                        <p class="flex items-baseline gap-2 text-[13.5px] leading-[19px] font-medium text-pretty text-(--plane-text-primary)">
                          <span class="flex-1">{entry.title}</span>
                          <Show when={unread(entry.id)}>
                            <span role="img" aria-label={t("Unread")} class="size-1.5 shrink-0 -translate-y-0.5 rounded-full bg-(--plane-accent-primary)" />
                          </Show>
                        </p>
                        <p class="mt-0.5 line-clamp-3 text-[12.5px] leading-[18px] text-(--plane-text-tertiary)">{firstSentence(entry.body[0] ?? "")}</p>
                        <p class={cx("mt-1.5 flex items-center gap-1.5 text-[11.5px] leading-4 font-medium", KINDS[entry.kind].text)}>
                          <span class={cx("size-1.5 rounded-full", KINDS[entry.kind].dot)} />
                          {t(KINDS[entry.kind].label)}
                        </p>
                      </a>
                    </li>
                  )}
                </For>
              </ul>
            </section>
          )}
        </For>
      </div>
      <a
        href={CHANGELOG_URL}
        target="_blank"
        rel="noopener"
        class="flex h-10 shrink-0 items-center justify-between border-t border-(--plane-border-subtle) px-4 text-xs text-(--plane-text-secondary) outline-none transition-colors hover:text-(--plane-text-primary) focus-visible:bg-(--plane-layer-transparent-hover)"
      >
        {t("See all updates")}
        <PlaneIcon name="external" class="size-3.5" />
      </a>
    </div>
  );
}
