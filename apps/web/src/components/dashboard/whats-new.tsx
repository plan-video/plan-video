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

const CARD = "mx-2 rounded-xl bg-(--plane-layer-1)";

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
          class={cx("h-auto w-full rounded-lg", visibility)}
        />
      )}
    </Show>
  );
  return (
    <a
      href={`${CHANGELOG_URL}#release-${props.date}`}
      target="_blank"
      rel="noopener"
      class={cx(CARD, "mt-0.5 mb-3 block p-1 transition-colors hover:bg-(--plane-layer-1-hover) focus-ring")}
    >
      {picture("dark", "[html[data-dashboard-theme=light]_&]:hidden")}
      {picture("light", "hidden [html[data-dashboard-theme=light]_&]:block")}
      <div class="px-2 pt-3 pb-2.5">
        <p class="text-[15px] leading-5 font-semibold text-pretty text-(--plane-text-primary)">{props.release.title}</p>
        <p class="mt-1.5 text-[14px] leading-[21px] text-pretty text-(--plane-text-secondary)">{props.release.summary}</p>
      </div>
    </a>
  );
}

function Update(props: { entry: ChangelogNote; unread: boolean; open: boolean; onToggle(): void }) {
  const text = () => `changelog-${props.entry.id}`;
  return (
    <li>
      <button
        type="button"
        aria-expanded={props.open}
        aria-controls={text()}
        onClick={props.onToggle}
        class="flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-(--plane-layer-transparent-hover) focus-ring"
      >
        <span class="min-w-0 flex-1 text-[14px] leading-5 font-medium text-pretty text-(--plane-text-primary)">{props.entry.title}</span>
        <Show when={props.unread}>
          <span role="img" aria-label={t("Unread")} class="mt-[7px] size-1.5 shrink-0 rounded-full bg-(--plane-accent-primary)" />
        </Show>
        <PlaneIcon
          name="chevron-down"
          class={cx("mt-[3px] size-3.5 shrink-0 text-(--plane-text-tertiary) transition-transform duration-200 motion-reduce:transition-none", props.open && "rotate-180")}
        />
      </button>
      <div
        id={text()}
        inert={!props.open}
        class={cx("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", props.open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
      >
        <div class="min-h-0 overflow-hidden">
          <div class="space-y-2.5 px-2 pt-0.5 pb-4 text-[14px] leading-[21px] text-pretty text-(--plane-text-secondary)">
            <For each={props.entry.body}>{(paragraph) => <p>{paragraph}</p>}</For>
            <Show when={props.entry.href}>
              {(href) => (
                <a
                  href={href()}
                  target="_blank"
                  rel="noopener"
                  class="inline-flex items-center gap-1 rounded-sm font-medium text-(--plane-accent-secondary) hover:underline focus-ring"
                >
                  {t("How it works")}
                  <PlaneIcon name="external" class="size-3.5" />
                </a>
              )}
            </Show>
          </div>
        </div>
      </div>
    </li>
  );
}

/** `seenBefore`: the entry this browser had seen when the list opened, so the ones after it keep their dot. */
export function WhatsNewList(props: { seenBefore: string | null }) {
  const days = () => recentChangelog() ?? [];
  const ids = createMemo(() => days().flatMap((day) => day.entries.map((entry) => entry.id)));
  const unread = createMemo(() => {
    if (props.seenBefore === null) return new Set<string>();
    const seenAt = ids().indexOf(props.seenBefore);
    return new Set(seenAt === -1 ? ids() : ids().slice(0, seenAt));
  });
  /** Undefined until a row is pressed, null once the open one is closed. */
  const [picked, setPicked] = createSignal<string | null>();
  const open = () => {
    const id = picked();
    return id === undefined ? ids().find((entry) => unread().has(entry)) : id;
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      {/* `relative` keeps anything placed inside from stretching the panel. */}
      <div class="relative min-h-0 flex-1 scroll-pt-14 overflow-y-auto">
        <For each={days()}>
          {(day) => (
            <section class="not-first:mt-3">
              <h3 class="sticky top-0 z-10 bg-(--plane-surface-1) px-5 pt-4 pb-1.5 text-[16px] leading-6 font-semibold text-(--plane-text-primary)">
                <time datetime={day.date}>{dayLabel(day.date)}</time>
              </h3>
              <Show when={day.release}>{(release) => <Release date={day.date} release={release()} />}</Show>
              <For each={KINDS}>
                {(kind) => {
                  const entries = day.entries.filter((entry) => entry.kind === kind.id);
                  return (
                    <Show when={entries.length}>
                      <h4 class="px-5 pb-1.5 text-[13px] leading-5 font-medium text-(--plane-text-secondary)">{t(kind.label)}</h4>
                      <ul class={cx(CARD, "mb-3 p-1")}>
                        <For each={entries}>
                          {(entry) => (
                            <Update
                              entry={entry}
                              unread={unread().has(entry.id)}
                              open={open() === entry.id}
                              onToggle={() => setPicked(open() === entry.id ? null : entry.id)}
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
        class="flex h-10 shrink-0 items-center justify-between border-t border-(--plane-border-subtle) px-5 text-[13px] text-(--plane-text-secondary) outline-none transition-colors hover:text-(--plane-text-primary) focus-visible:bg-(--plane-layer-transparent-hover)"
      >
        {t("See all updates")}
        <PlaneIcon name="external" class="size-3.5" />
      </a>
    </div>
  );
}
