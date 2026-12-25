/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createResource } from "solid-js";

import { cloudEnabled, cloudUsage } from "@/lib/cloud-storage";
import { cx } from "@/lib/cva";
import { intlLocale, t } from "@/lib/i18n";
import { formatBytes } from "@/lib/social-media";

function size(bytes: number) {
  const locale = intlLocale();
  const unit = (value: number, name: string) => new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "short" }).format(value);
  if (bytes <= 0) return locale ? unit(0, "megabyte") : "0 MB";
  const gigabytes = Number((bytes / 1e9).toFixed(1));
  if (bytes >= 1e9) return locale ? unit(gigabytes, "gigabyte") : `${gigabytes} GB`;
  return formatBytes(bytes);
}

function Meter(props: { value: number; of: number; alert: boolean }) {
  const share = () => (props.of > 0 ? Math.min(100, (props.value / props.of) * 100) : 0);
  return (
    <div class="h-1 w-full overflow-hidden rounded-full bg-(--plane-layer-3)">
      <div
        class={cx("h-full rounded-full", props.alert ? "bg-(--plane-danger-text)" : "bg-(--plane-accent-primary)")}
        style={{ width: `${share()}%` }}
      />
    </div>
  );
}

export function LibraryStorageMeter(props: { onOpen(): void }) {
  const [usage] = createResource(() => cloudEnabled || undefined, () => cloudUsage().catch(() => null));
  return (
    <Show when={usage.latest}>
      {(current) => (
        <button
          type="button"
          title={t("Cloud storage for media, posts and projects")}
          class="group mb-2 flex w-full shrink-0 flex-col gap-2 rounded-md px-2 py-2.5 text-left outline-none focus-ring"
          onClick={() => props.onOpen()}
        >
          <span class="flex items-baseline justify-between gap-2 text-xs">
            <span class="font-medium text-(--plane-text-secondary) group-hover:text-(--plane-text-primary)">{t("Storage")}</span>
            <span class="tabular-nums text-(--plane-text-tertiary)">
              {t("{used} of {limit}", { used: size(current().used), limit: size(current().limit) })}
            </span>
          </span>
          <Meter value={current().used} of={current().limit} alert={current().used >= current().limit * 0.9} />
        </button>
      )}
    </Show>
  );
}
