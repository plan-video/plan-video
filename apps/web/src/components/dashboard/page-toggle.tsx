/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For } from "solid-js";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

export type PageToggleOption<T extends string> = { value: T; label: string; key?: string };

export function PageToggle<T extends string>(props: {
  label: string;
  options: readonly PageToggleOption<T>[];
  value: T;
  onChange(value: T): void;
  /** Spans its column, the options sharing it equally. */
  even?: boolean;
  /** Tabs with only the open one filled, as in the editor. */
  plain?: boolean;
}) {
  return (
    <div role="group" aria-label={props.label} class={cx("flex h-7 shrink-0 items-center gap-0.5 rounded-md", !props.plain && "bg-(--plane-layer-3) p-[3px]", props.even && "w-full")}>
      <For each={props.options}>
        {(option) => {
          const active = () => props.value === option.value;
          return (
            <button
              type="button"
              aria-pressed={active()}
              aria-keyshortcuts={option.key}
              class={cx(
                "cap-trim h-full px-2 text-sm font-medium outline-none press focus-ring",
                props.plain ? "rounded-md" : "rounded-sm",
                props.even && "min-w-0 flex-1 truncate",
                active()
                  ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)"
                  : "text-(--plane-text-secondary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary)",
              )}
              onClick={() => props.onChange(option.value)}
            >
              {t(option.label)}
            </button>
          );
        }}
      </For>
    </div>
  );
}
