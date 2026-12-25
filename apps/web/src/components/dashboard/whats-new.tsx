/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal } from "solid-js";

import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { recentChangelog } from "@/lib/changelog-seen";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import type { ChangelogDay, ChangelogNote } from "@/lib/site";
import { CHANGELOG_URL } from "@/lib/site-links";

const KINDS: { id: ChangelogNote["kind"]; label: string }[] = [
  { id: "new", label: msg({ message: "New", context: "changelog tag: a new feature" }) },
  { id: "improved", label: msg({ message: "Improved", context: "changelog tag: an existing feature got better" }) },
  { id: "fixed", label: msg({ message: "Fixed", context: "changelog tag: a bug fix" }) },
];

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

const HEADING = "text-xs leading-4 font-medium text-(--plane-text-tertiary)";

function Release(props: { date: string; release: NonNullable<ChangelogDay["release"]> }) {
  const picture = (theme: "dark" | "light", visibility: string) => (
    <Show when={props.release.image}>
      {(image) => (
        <img
          src={`/site/changelog/${image().name}-${theme}.webp`}
          alt=""
          width={image().width}
          height={image().height}
          loading="lazy"
          decoding="async"
          class={cx("mb-3 h-auto w-full rounded-lg border border-(--plane-border-subtle)", visibility)}
        />
      )}
    </Show>
  );
  return (
    <a
      href={`${CHANGELOG_URL}#release-${props.date}`}
      target="_blank"
      rel="noopener"
      class="mx-1.5 block rounded-lg p-2.5 outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) focus-visible:bg-(--plane-layer-transparent-hover)"
    >
      {picture("dark", "[html[data-dashboard-theme=light]_&]:hidden")}
      {picture("light", "hidden [html[data-dashboard-theme=light]_&]:block")}
      <p class="text-[15px] leading-5 font-medium text-pretty text-(--plane-text-primary)">{props.release.title}</p>
      <p class="mt-1 text-xs leading-[18px] text-pretty text-(--plane-text-secondary)">{props.release.summary}</p>
    </a>
  );
}

function Update(props: { entry: ChangelogNote; unread: boolean; open: boolean; onToggle(): void }) {
  const text = () => `changelog-${props.entry.id}`;
  return (
    <li class={cx("mx-1.5 rounded-lg transition-colors", props.open ? "bg-(--plane-layer-transparent-hover)" : "hover:bg-(--plane-layer-transparent-hover)")}>
      <button
        type="button"
        aria-expanded={props.open}
        aria-controls={text()}
        onClick={props.onToggle}
        class="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-[7px] text-left focus-ring"
      >
        <span
          class={cx(
            "min-w-0 flex-1 text-[13px] leading-[18px] text-pretty",
            props.unread || props.open ? "text-(--plane-text-primary)" : "text-(--plane-text-secondary)",
            props.unread && "font-medium",
          )}
        >
          {props.entry.title}
          <Show when={props.unread}>
            <span class="sr-only"> ({t("Unread")})</span>
          </Show>
        </span>
        <PlaneIcon
          name="chevron-down"
          class={cx("mt-0.5 size-3.5 shrink-0 text-(--plane-text-tertiary) transition-transform duration-200 motion-reduce:transition-none", props.open && "rotate-180")}
        />
      </button>
      <div
        id={text()}
        inert={!props.open}
        class={cx("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", props.open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
      >
        <div class="min-h-0 overflow-hidden">
          <div class="space-y-1.5 pr-8 pb-3 pl-2.5 text-xs leading-[18px] text-pretty text-(--plane-text-secondary)">
            <For each={props.entry.body}>{(paragraph) => <p>{paragraph}</p>}</For>
            <Show when={props.entry.href}>
              {(href) => (
                <a href={href()} target="_blank" rel="noopener" class="inline-block rounded-sm font-medium text-(--plane-text-primary) hover:underline focus-ring">
                  {t("How it works")}
                </a>
              )}
            </Show>
          </div>
        </div>
      </div>
    </li>
  );
}

/** `seenBefore`: the entry this browser had seen when the list opened, so the ones after it stay bright. */
export function WhatsNewList(props: { seenBefore: string | null }) {
  const days = () => recentChangelog() ?? [];
  const [open, setOpen] = createSignal<string>();
  const unread = createMemo(() => {
    if (props.seenBefore === null) return new Set<string>();
    const ids = days().flatMap((day) => day.entries.map((entry) => entry.id));
    const seenAt = ids.indexOf(props.seenBefore);
    return new Set(seenAt === -1 ? ids : ids.slice(0, seenAt));
  });

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      {/* `relative` keeps the sr-only words inside this scroller; without it they stretch the panel. */}
      <div class="relative min-h-0 flex-1 overflow-y-auto pb-3">
        <For each={days()}>
          {(day) => (
            <section class="not-first:mt-3 not-first:border-t not-first:border-(--plane-border-subtle)">
              <h3 class={cx(HEADING, "px-4 pt-3.5 pb-1")}>
                <time datetime={day.date}>{dayLabel(day.date)}</time>
              </h3>
              <Show when={day.release}>{(release) => <Release date={day.date} release={release()} />}</Show>
              <For each={KINDS}>
                {(kind) => {
                  const entries = day.entries.filter((entry) => entry.kind === kind.id);
                  return (
                    <Show when={entries.length}>
                      <h4 class={cx(HEADING, "px-4 pt-3 pb-1.5")}>{t(kind.label)}</h4>
                      <ul>
                        <For each={entries}>
                          {(entry) => (
                            <Update
                              entry={entry}
                              unread={unread().has(entry.id)}
                              open={open() === entry.id}
                              onToggle={() => setOpen(open() === entry.id ? undefined : entry.id)}
                            />
                          )}
                        </For>
                      </ul>
                    </Show>
                  );
                }}
              </For>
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
